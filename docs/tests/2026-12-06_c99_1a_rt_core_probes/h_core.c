/* 验收线留出探针 H01–H06（claude-acceptance，T-20261207-c99-1a-rt-core）
 * 白盒：直接 #include rt_core.c 以访问静态状态；其余运行时 .c 照常链接。
 * 期望值均由验收线独立计算（Node 复算 P-40 §3.2 公式，见 README.md）。 */
#include "../../../runtime/c99/rt_core.c"
#include "test_common.h"

/* ---- H01 RT-01：零尺寸哨兵、全对齐档、realloc 0→N→M→0、超大 try ---- */
static void h01_alloc_zero_and_alignment(void) {
    static const size_t aligns[] = { 1u, 2u, 4u, 8u, 16u, 32u, 64u, 128u, 4096u };
    for (size_t i = 0; i < sizeof(aligns) / sizeof(aligns[0]); i++) {
        size_t a = aligns[i];
        void* z = __jn_alloc(0u, a);
        JN_TEST_ASSERT(z != NULL);
        JN_TEST_ASSERT(((uintptr_t)z % a) == 0u);
        JN_TEST_ASSERT((uintptr_t)z == (uintptr_t)a);
        __jn_free(z, 0u, a);
        void* p = __jn_alloc(3u, a);
        JN_TEST_ASSERT(((uintptr_t)p % a) == 0u);
        memset(p, 0xAB, 3u);
        p = __jn_realloc(p, 3u, 1000u, a);
        JN_TEST_ASSERT(((uintptr_t)p % a) == 0u);
        JN_TEST_ASSERT(((uint8_t*)p)[2] == 0xABu);
        p = __jn_realloc(p, 1000u, 7u, a);
        JN_TEST_ASSERT(((uint8_t*)p)[0] == 0xABu);
        p = __jn_realloc(p, 7u, 0u, a);
        JN_TEST_ASSERT((uintptr_t)p == (uintptr_t)a);
        p = __jn_realloc(p, 0u, 5u, a);
        JN_TEST_ASSERT(p != NULL && ((uintptr_t)p % a) == 0u && (uintptr_t)p != (uintptr_t)a);
        __jn_free(p, 5u, a);
    }
    JN_TEST_ASSERT(__jn_try_alloc(SIZE_MAX, 8u) == NULL);
    JN_TEST_ASSERT(__jn_try_alloc(SIZE_MAX - 7u, 16u) == NULL);
    JN_TEST_ASSERT(__jn_try_alloc((size_t)PTRDIFF_MAX + 1u, 1u) == NULL);
    JN_EXPECT_FATAL_FAULT(JN_FAULT_OUT_OF_MEMORY, (void)__jn_alloc(SIZE_MAX, 8u));
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
}

/* ---- H02 P-40：六向量 + 非 ASCII + 三入口恒等 + mix32 + 裸 fnv/ErrorCode64 分离 ---- */
static void h02_p40_vectors(void) {
    static const struct { const char* s; uint32_t raw; uint32_t mixed; } v[] = {
        { "",       0x811c9dc5u, 0xab3e7c0bu },
        { "a",      0xe40c292cu, 0x1a80b1b3u },
        { "q",      0xf40c425cu, 0x5d088f3au },
        { "xa",     0x40635a12u, 0x11495d2bu },
        { "xq",     0x50637342u, 0x3a75ac03u },
        { "jenny",  0x5860cc77u, 0x61d2e42bu },
        { "\xC3\xA9\xE4\xB8\xAD\xF0\x9F\x98\x80", 0xf1445ee5u, 0x8a184278u },
    };
    __jn_lit_enable_dynamic_pool();
    for (size_t i = 0; i < sizeof(v) / sizeof(v[0]); i++) {
        const uint8_t* p = (const uint8_t*)v[i].s;
        size_t n = strlen(v[i].s);
        JN_TEST_ASSERT_EQ_U32(__jn_fnv1a32(p, n), v[i].raw);
        JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero(p, n), v[i].mixed);
        /* String 形态：首次未命中写缓存，二次命中读缓存 */
        jn_str_t s;
        JN_TEST_ASSERT(__jn_str_from_utf8(p, n, &s));
        JN_TEST_ASSERT_EQ_U32(__jn_string_hash(s), v[i].mixed);
        JN_TEST_ASSERT_EQ_U32(__jn_string_hash(s), v[i].mixed);
        /* literal 形态（动态池预填 hash_cache） */
        jn_str_t lit;
        JN_TEST_ASSERT(__jn_lit_create(p, n, &lit) == 0);
        JN_TEST_ASSERT_EQ_U32(__jn_lit_hash(lit), v[i].mixed);
        /* str 视图：嵌在更大缓冲的中部，ptr-8 处放毒值，必须不读 */
        uint8_t buf[64];
        memset(buf, 0xEE, sizeof(buf));
        JN_SAFE_MEMCPY(buf + 20, p, n);
        jn_str_t view = { buf + 20, (uintptr_t)n };
        JN_TEST_ASSERT_EQ_U32(__jn_str_hash(view), v[i].mixed);
        __jn_str_release(s);
    }
    __jn_lit_pool_shutdown_for_test();
    /* mix32（独立 Node 复算） */
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x811c9dc5u, 0u), 0xa1a0e11eu);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x811c9dc5u, 5u), 0x5fec0f01u);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0u, 0u), 0x92ca2f0eu);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0xffffffffu, 0xffffffffu), 0x29567999u);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x12345678u, 0x9abcdef0u), 0x1301c094u);
    JN_TEST_ASSERT_EQ_U32(__jn_fmix32(0u), 0u);
    JN_TEST_ASSERT_EQ_U32(__jn_fmix32(1u), 0x514e28b7u);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_finalize(0u), 1u);
    /* ErrorCode64：裸 FNV（R04 §1.1），不终混 */
    JN_TEST_ASSERT_EQ_U64(__jn_error_code64("builtin.BoundsError", "a"),
                          ((uint64_t)__jn_fnv1a32((const uint8_t*)"builtin.BoundsError", 19u) << 32) | 0xe40c292cull);
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
}

/* ---- H03 RT-02：rc 0x7FFFFFFF 边界撤回（ST1/ST0 两档各自编译） ---- */
static void set_rc(jn_str_t s, uint32_t v) {
    jn_str_hdr_t* h = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8u);
#if JENNY_RT_SINGLE_THREADED
    h->rc = v;
#else
    atomic_store(&h->rc, v);
#endif
}
static uint32_t get_rc(jn_str_t s) {
    jn_str_hdr_t* h = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8u);
#if JENNY_RT_SINGLE_THREADED
    return h->rc;
#else
    return atomic_load(&h->rc);
#endif
}
static void h03_rc_overflow_boundary(void) {
    jn_str_t s = __jn_str_from_bytes_unchecked((const uint8_t*)"abc", 3u, true);
    JN_TEST_ASSERT(((uintptr_t)(s.ptr - 8u) % 8u) == 0u);
    set_rc(s, 0x7FFFFFFEu);
    __jn_str_retain(s);
    JN_TEST_ASSERT_EQ_U32(get_rc(s), 0x7FFFFFFFu);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_REFCOUNT_OVERFLOW, __jn_str_retain(s));
    JN_TEST_ASSERT_EQ_U32(get_rc(s), 0x7FFFFFFFu);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_REFCOUNT_OVERFLOW, __jn_str_retain(s));
    JN_TEST_ASSERT_EQ_U32(get_rc(s), 0x7FFFFFFFu);
    set_rc(s, 2u);
    __jn_str_release(s);
    JN_TEST_ASSERT_EQ_U32(get_rc(s), 1u);
    __jn_str_release(s);
    /* 字面量 / 静态空串 retain/release 为空操作 */
    jn_str_t e = __jn_str_empty();
    for (int i = 0; i < 3; i++) { __jn_str_retain(e); __jn_str_release(e); }
    JN_TEST_ASSERT_EQ_U32(__jn_lit_hash(e), 0xab3e7c0bu);
    JN_TEST_ASSERT_EQ_U32(__jn_string_hash(e), 0xab3e7c0bu);
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
}

/* ---- H04 RT-03a：100 万层 ErrorNode 迭代释放 + 2 万层 format（配小栈运行） ---- */
typedef struct h04_node { jn_error_t parent; int has_parent; } h04_node_t;
static size_t g_h04_drops = 0u;
static void h04_drop(int64_t payload) {
    h04_node_t* n = (h04_node_t*)(intptr_t)payload;
    g_h04_drops++;
    __jn_free(n, sizeof(*n), _Alignof(h04_node_t));
}
static bool h04_parent(int64_t payload, jn_error_t* out) {
    h04_node_t* n = (h04_node_t*)(intptr_t)payload;
    if (!n->has_parent) return false;
    *out = n->parent;
    return true;
}
static void h04_leaf_drop(int64_t payload) { (void)payload; g_h04_drops++; }
static jn_error_variant_desc_t g_h04_reg[2];
static jn_error_t h04_build(size_t depth) {
    jn_error_t cur = { 2u, 0 };
    for (size_t i = 0; i < depth; i++) {
        h04_node_t* n = (h04_node_t*)__jn_alloc(sizeof(h04_node_t), _Alignof(h04_node_t));
        n->parent = cur;
        n->has_parent = 1;
        jn_error_t e = { 1u, (int64_t)(intptr_t)n };
        cur = e;
    }
    return cur;
}
static void h04_deep_error_chain(void) {
    g_h04_reg[0] = (jn_error_variant_desc_t){ 1u, "pkg.E.Wrap", "w", NULL, h04_drop, h04_parent };
    g_h04_reg[1] = (jn_error_variant_desc_t){ 2u, "pkg.E.Leaf", "leaf", NULL, h04_leaf_drop, NULL };
    __jn_error_registry_set(g_h04_reg, 2u);
    g_h04_drops = 0u;
    jn_error_t top = h04_build(1000000u);
    __jn_err_drop(top);
    JN_TEST_ASSERT_EQ_SIZE(g_h04_drops, 1000001u);
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
    top = h04_build(20000u);
    jn_str_t f = __jn_err_format(top);
    JN_TEST_ASSERT_EQ_SIZE(jn_str_len(f), 20000u * 3u + 4u); /* "w: " ×20000 + "leaf" */
    JN_TEST_ASSERT(memcmp(f.ptr, "w: w: ", 6u) == 0);
    JN_TEST_ASSERT(memcmp(f.ptr + jn_str_len(f) - 4u, "leaf", 4u) == 0);
    __jn_str_release(f);
    g_h04_drops = 0u;
    __jn_err_drop(top);
    JN_TEST_ASSERT_EQ_SIZE(g_h04_drops, 20001u);
    __jn_error_registry_set(NULL, 0u);
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
}

/* ---- H05 RT-03b：拆除期二次可恢复故障升格 + 轻微级不升格 + LIFO 顺序 ---- */
static int g_h05_order[4];
static int g_h05_n = 0;
static void h05_cleanup_rec(void* ctx) { g_h05_order[g_h05_n++] = (int)(intptr_t)ctx; }
static void h05_cleanup_fault(void* ctx) {
    g_h05_order[g_h05_n++] = (int)(intptr_t)ctx;
    __jn_panic_oob(5, 3, "h05:cleanup");
}
static void h05_cleanup_minor(void* ctx) {
    g_h05_order[g_h05_n++] = (int)(intptr_t)ctx;
    __jn_fault_minor(JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD, "minor in teardown", "h05");
}
static void h05_teardown_escalation(void) {
    /* (a) LIFO 顺序 + 轻微级在拆除中不升格 */
    static jn_cleanup_frame_t f1, f2, f3;
    f1 = (jn_cleanup_frame_t){ NULL, h05_cleanup_rec, (void*)(intptr_t)1 };
    f2 = (jn_cleanup_frame_t){ NULL, h05_cleanup_minor, (void*)(intptr_t)2 };
    f3 = (jn_cleanup_frame_t){ NULL, h05_cleanup_rec, (void*)(intptr_t)3 };
    g_h05_n = 0;
    size_t minor0 = __jn_current_domain()->minor_count;
    __jn_cleanup_push(&f1); __jn_cleanup_push(&f2); __jn_cleanup_push(&f3);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_DIVIDE_BY_ZERO, __jn_panic_arith(JN_FAULT_DIVIDE_BY_ZERO, "d", "h05"));
    JN_TEST_ASSERT(g_h05_n == 3 && g_h05_order[0] == 3 && g_h05_order[1] == 2 && g_h05_order[2] == 1);
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor0 + 1u);
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
    JN_TEST_ASSERT(__jn_current_domain()->cleanup_top == NULL);
    /* (b) 清理帧里再触发可恢复故障 → 致命 FAULT_DURING_TEARDOWN，保留原码 */
    static jn_cleanup_frame_t g1, g2;
    g1 = (jn_cleanup_frame_t){ NULL, h05_cleanup_rec, (void*)(intptr_t)7 };
    g2 = (jn_cleanup_frame_t){ NULL, h05_cleanup_fault, (void*)(intptr_t)8 };
    g_h05_n = 0;
    __jn_cleanup_push(&g1); __jn_cleanup_push(&g2);
    {
        jmp_buf renv;
        __jn_test_trap_begin(&renv);
        if (setjmp(renv) == 0) {
            JN_EXPECT_FATAL_FAULT(JN_FAULT_FAULT_DURING_TEARDOWN,
                                  __jn_contract_fail("requires", "m", "f", "x > 0", "h05.jn:1", "fix"));
        }
        __jn_test_trap_end();
    }
    JN_TEST_ASSERT(__jn_current_domain()->last_fault.escalated_from == JN_FAULT_INDEX_OUT_OF_BOUNDS);
    JN_TEST_ASSERT(g_h05_n == 1 && g_h05_order[0] == 8);
    /* (c) 未知码与 arith 非法码在子进程中验证（见 run_probes.sh H05c） */
    __jn_rt_core_reset_for_test();
}

/* ---- H06 RT-02：UTF-8 严格 / lossy（Unicode 最大非法子部分 U+FFFD 替换） ---- */
static size_t count_fffd(jn_str_t s) {
    size_t c = 0u;
    for (size_t i = 0; i + 3u <= jn_str_len(s); i++) {
        if (s.ptr[i] == 0xEFu && s.ptr[i + 1u] == 0xBFu && s.ptr[i + 2u] == 0xBDu) { c++; i += 2u; }
    }
    return c;
}
static void h06_utf8(void) {
    static const struct { const char* b; size_t n; bool ok; size_t fffd; size_t out_len; } v[] = {
        { "\xEF\xBB\xBFhi", 5u, true, 0u, 5u },          /* 前导 BOM 保留 */
        { "\xC0\xAF", 2u, false, 2u, 6u },               /* 过长 2 字节 */
        { "\xE0\x80\xAF", 3u, false, 3u, 9u },           /* 过长 3 字节：E0 后 80 非法 */
        { "\xED\xA0\x80", 3u, false, 3u, 9u },           /* 代理项 */
        { "\xF4\x90\x80\x80", 4u, false, 4u, 12u },      /* > U+10FFFF */
        { "\xF0\x9F\x98", 3u, false, 1u, 3u },           /* 截断 4 字节：最大子部分 1 个 */
        { "\xE4\xB8", 2u, false, 1u, 3u },               /* 截断 3 字节 */
        { "a\x80" "b", 3u, false, 1u, 5u },              /* 孤立续字节 */
        { "\xF5\x80", 2u, false, 2u, 6u },               /* F5 非法首字节 */
        { "\xE0\xA0\x41", 3u, false, 1u, 4u },           /* E0 A0 后接 ASCII：替换 1 个 + 'A' */
        { "\xF1\x80\x80\x41", 4u, false, 1u, 4u },       /* 3 字节最大前缀 → 1 个 */
        { "\xF4\x8F\xBF\xBF", 4u, true, 0u, 4u },        /* U+10FFFF 合法 */
    };
    for (size_t i = 0; i < sizeof(v) / sizeof(v[0]); i++) {
        const uint8_t* p = (const uint8_t*)v[i].b;
        bool ascii = true;
        JN_TEST_ASSERT(__jn_utf8_validate(p, v[i].n, &ascii) == v[i].ok);
        jn_str_t s;
        bool ok = __jn_str_from_utf8(p, v[i].n, &s);
        JN_TEST_ASSERT(ok == v[i].ok);
        if (ok) __jn_str_release(s);
        jn_str_t l = __jn_str_from_utf8_lossy(p, v[i].n);
        if (jn_str_len(l) != v[i].out_len || count_fffd(l) != v[i].fffd) {
            fprintf(stderr, "H06 vector #%zu: out_len=%zu fffd=%zu\n", i, jn_str_len(l), count_fffd(l));
        }
        JN_TEST_ASSERT_EQ_SIZE(jn_str_len(l), v[i].out_len);
        JN_TEST_ASSERT_EQ_SIZE(count_fffd(l), v[i].fffd);
        JN_TEST_ASSERT(__jn_utf8_validate(l.ptr, jn_str_len(l), NULL));
        __jn_str_release(l);
    }
    jn_str_t s;
    JN_TEST_ASSERT(__jn_str_from_utf8((const uint8_t*)"a\xC3\xA9z", 4u, &s));
    JN_TEST_ASSERT(!jn_str_is_ascii(s));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(s, 0) && __jn_str_is_char_boundary(s, 1));
    JN_TEST_ASSERT(!__jn_str_is_char_boundary(s, 2));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(s, 3) && __jn_str_is_char_boundary(s, 4));
    JN_TEST_ASSERT(!__jn_str_is_char_boundary(s, 5) && !__jn_str_is_char_boundary(s, -1));
    __jn_str_release(s);
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
}

int main(void) {
    JN_RUN_TEST(h01_alloc_zero_and_alignment);
    JN_RUN_TEST(h02_p40_vectors);
    JN_RUN_TEST(h03_rc_overflow_boundary);
    JN_RUN_TEST(h04_deep_error_chain);
    JN_RUN_TEST(h05_teardown_escalation);
    JN_RUN_TEST(h06_utf8);
    return jn_test_finish("h_core");
}
