#include "test_common.h"

#include <stddef.h>

/* ---- RT-04 32/64 位布局与逐槽 offsetof 静态断言 ---- */
_Static_assert(sizeof(jn_str_hdr_t) == 8, "jn_str_hdr_t size");
_Static_assert(_Alignof(jn_str_hdr_t) == 8, "jn_str_hdr_t align");
_Static_assert(sizeof(jn_str_t) == 2 * sizeof(void*), "jn_str_t size");
_Static_assert(sizeof(jn_error_t) == 16, "jn_error_t size");
_Static_assert(_Alignof(jn_error_t) == 8, "jn_error_t align");
_Static_assert(sizeof(jn_dyn_t) == 2 * sizeof(void*), "jn_dyn_t size");
_Static_assert(_Alignof(jn_vtable_hdr_t) == 8, "jn_vtable_hdr_t align");
_Static_assert(_Alignof(jn_type_dict_t) == 8, "jn_type_dict_t align");

#if JN_PTR_BITS == 64
_Static_assert(sizeof(jn_vtable_hdr_t) == 48, "vtable64 size");
_Static_assert(offsetof(jn_vtable_hdr_t, type_id) == 0, "vtable64.type_id");
_Static_assert(offsetof(jn_vtable_hdr_t, drop_fn) == 8, "vtable64.drop_fn");
_Static_assert(offsetof(jn_vtable_hdr_t, size) == 16, "vtable64.size");
_Static_assert(offsetof(jn_vtable_hdr_t, align) == 24, "vtable64.align");
_Static_assert(offsetof(jn_vtable_hdr_t, trace_fn) == 32, "vtable64.trace_fn");
_Static_assert(offsetof(jn_vtable_hdr_t, detach_fn) == 40, "vtable64.detach_fn");

_Static_assert(sizeof(jn_type_dict_t) == 80, "typedict64 size");
_Static_assert(offsetof(jn_type_dict_t, type_id) == 0, "td64.type_id");
_Static_assert(offsetof(jn_type_dict_t, size) == 8, "td64.size");
_Static_assert(offsetof(jn_type_dict_t, align) == 16, "td64.align");
_Static_assert(offsetof(jn_type_dict_t, copy_fn) == 24, "td64.copy_fn");
_Static_assert(offsetof(jn_type_dict_t, drop_fn) == 32, "td64.drop_fn");
_Static_assert(offsetof(jn_type_dict_t, retain_fn) == 40, "td64.retain_fn");
_Static_assert(offsetof(jn_type_dict_t, release_fn) == 48, "td64.release_fn");
_Static_assert(offsetof(jn_type_dict_t, trace_fn) == 56, "td64.trace_fn");
_Static_assert(offsetof(jn_type_dict_t, detach_fn) == 64, "td64.detach_fn");
_Static_assert(offsetof(jn_type_dict_t, is_direct_gc) == 72, "td64.is_direct_gc");
_Static_assert(offsetof(jn_type_dict_t, pred_mask) == 76, "td64.pred_mask");
#else
_Static_assert(sizeof(jn_vtable_hdr_t) == 40, "vtable32 size");
_Static_assert(offsetof(jn_vtable_hdr_t, type_id) == 0, "vtable32.type_id");
_Static_assert(offsetof(jn_vtable_hdr_t, drop_fn) == 8, "vtable32.drop_fn");
_Static_assert(offsetof(jn_vtable_hdr_t, size) == 16, "vtable32.size");
_Static_assert(offsetof(jn_vtable_hdr_t, align) == 24, "vtable32.align");
_Static_assert(offsetof(jn_vtable_hdr_t, trace_fn) == 32, "vtable32.trace_fn");
_Static_assert(offsetof(jn_vtable_hdr_t, detach_fn) == 36, "vtable32.detach_fn");

_Static_assert(sizeof(jn_type_dict_t) == 56, "typedict32 size");
_Static_assert(offsetof(jn_type_dict_t, type_id) == 0, "td32.type_id");
_Static_assert(offsetof(jn_type_dict_t, size) == 8, "td32.size");
_Static_assert(offsetof(jn_type_dict_t, align) == 16, "td32.align");
_Static_assert(offsetof(jn_type_dict_t, copy_fn) == 24, "td32.copy_fn");
_Static_assert(offsetof(jn_type_dict_t, drop_fn) == 28, "td32.drop_fn");
_Static_assert(offsetof(jn_type_dict_t, retain_fn) == 32, "td32.retain_fn");
_Static_assert(offsetof(jn_type_dict_t, release_fn) == 36, "td32.release_fn");
_Static_assert(offsetof(jn_type_dict_t, trace_fn) == 40, "td32.trace_fn");
_Static_assert(offsetof(jn_type_dict_t, detach_fn) == 44, "td32.detach_fn");
_Static_assert(offsetof(jn_type_dict_t, is_direct_gc) == 48, "td32.is_direct_gc");
_Static_assert(offsetof(jn_type_dict_t, pred_mask) == 52, "td32.pred_mask");
#endif

static void test_rt01_alloc_and_zero_size(void) {
    const size_t aligns[4] = { 8u, 16u, 32u, 64u };
    for (size_t i = 0; i < 4; i++) {
        size_t a = aligns[i];
        void* z = __jn_alloc(0, a);
        JN_TEST_ASSERT(z != NULL);
        JN_TEST_ASSERT(((uintptr_t)z % a) == 0);
        JN_TEST_ASSERT((uintptr_t)z == (uintptr_t)a);
        __jn_free(z, 0, a);

        void* p = __jn_alloc(128, a);
        JN_TEST_ASSERT(p != NULL);
        JN_TEST_ASSERT(((uintptr_t)p % a) == 0);
        memset(p, 0x5A, 128);

        void* p2 = __jn_realloc(p, 128, 256, a);
        JN_TEST_ASSERT(p2 != NULL);
        JN_TEST_ASSERT(((uintptr_t)p2 % a) == 0);
        JN_TEST_ASSERT(((uint8_t*)p2)[0] == 0x5A);
        JN_TEST_ASSERT(((uint8_t*)p2)[127] == 0x5A);

        void* z2 = __jn_realloc(p2, 256, 0, a);
        JN_TEST_ASSERT((uintptr_t)z2 == (uintptr_t)a);

        void* p3 = __jn_realloc(z2, 0, 64, a);
        JN_TEST_ASSERT(p3 != NULL);
        JN_TEST_ASSERT(((uintptr_t)p3 % a) == 0);
        __jn_free(p3, 64, a);
    }

    /* __jn_try_alloc 极大尺寸返回 NULL */
    void* huge = __jn_try_alloc((size_t)-1 - 4096u, 16u);
    JN_TEST_ASSERT(huge == NULL);

    /* 冷路径故障桩 */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INDEX_OUT_OF_BOUNDS, __jn_panic_oob(5, 3, "test.jn:10:1"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, __jn_panic_bad_length(-1, "test.jn:11:1"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INTEGER_OVERFLOW, __jn_panic_arith(JN_FAULT_INTEGER_OVERFLOW, "add overflow", "test.jn:12:1"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_DIVIDE_BY_ZERO, __jn_panic_arith(JN_FAULT_DIVIDE_BY_ZERO, "div by zero", "test.jn:13:1"));
}

static void test_rt02_p40_hash_and_bare_fnv1a(void) {
    /* 裸 FNV-1a-32（不终混，仅用于 typeid / ErrorCode64） */
    JN_TEST_ASSERT_EQ_U32(__jn_fnv1a32((const uint8_t*)"", 0), 0x811c9dc5u);
    JN_TEST_ASSERT_EQ_U32(__jn_fnv1a32((const uint8_t*)"builtin.BoundsError", 19), 0xc89b1623u);
    JN_TEST_ASSERT_EQ_U32(__jn_fnv1a32((const uint8_t*)"OutOfBounds", 11), 0xc0a03533u);
    JN_TEST_ASSERT_EQ_U32(__jn_fnv1a32((const uint8_t*)"a", 1), 0xe40c292cu);
    JN_TEST_ASSERT_EQ_U32(__jn_fnv1a32((const uint8_t*)"jenny", 5), 0x5860cc77u);
    JN_TEST_ASSERT_EQ_U64(__jn_error_code64("builtin.BoundsError", "OutOfBounds"),
                          ((uint64_t)0xc89b1623u << 32) | (uint64_t)0xc0a03533u);

    /* fmix32(0) == 0 与 0 -> 1u 归一化（覆盖撤回变异 M1b） */
    JN_TEST_ASSERT_EQ_U32(__jn_fmix32(0u), 0x00000000u);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_finalize(0u), 1u);

    /* P-40 v1.1 §3.2 六条字符串向量（覆盖撤回变异 M1a） */
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero((const uint8_t*)"", 0), 0xab3e7c0bu);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero((const uint8_t*)"a", 1), 0x1a80b1b3u);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero((const uint8_t*)"q", 1), 0x5d088f3au);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero((const uint8_t*)"xa", 2), 0x11495d2bu);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero((const uint8_t*)"xq", 2), 0x3a75ac03u);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash32_nonzero((const uint8_t*)"jenny", 5), 0x61d2e42bu);

    /* 低 4 位雪崩分离 */
    JN_TEST_ASSERT((__jn_str_hash32_nonzero((const uint8_t*)"a", 1) & 0xFu) == 3u);
    JN_TEST_ASSERT((__jn_str_hash32_nonzero((const uint8_t*)"q", 1) & 0xFu) == 10u);
    JN_TEST_ASSERT((__jn_str_hash32_nonzero((const uint8_t*)"xa", 2) & 0xFu) == 11u);
    JN_TEST_ASSERT((__jn_str_hash32_nonzero((const uint8_t*)"xq", 2) & 0xFu) == 3u);

    /* __jn_hash_mix32 独立复算向量 */
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x811c9dc5u, 0x00000000u), 0xa1a0e11eu);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x811c9dc5u, 0x00000001u), 0x9addb656u);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x811c9dc5u, 0x0000002au), 0x0eba57b0u);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0x12345678u, 0x9abcdef0u), 0x1301c094u);
    JN_TEST_ASSERT_EQ_U32(__jn_hash_mix32(0xffffffffu, 0xffffffffu), 0x29567999u);
}

static void test_rt02_string_rc_utf8_and_litpool(void) {
    /* 静态空串零分配 */
    jn_str_t empty = __jn_str_empty();
    JN_TEST_ASSERT(empty.ptr != NULL);
    JN_TEST_ASSERT_EQ_SIZE(jn_str_len(empty), 0);
    JN_TEST_ASSERT(jn_str_is_ascii(empty));
    JN_TEST_ASSERT(!jn_str_is_rc(empty));
    JN_TEST_ASSERT_EQ_U32(__jn_lit_hash(empty), 0xab3e7c0bu);
    JN_TEST_ASSERT_EQ_U32(__jn_string_hash(empty), 0xab3e7c0bu);
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash(empty), 0xab3e7c0bu);
    __jn_str_retain(empty);
    __jn_str_release(empty);

    /* RC 堆串 + 子切片 str（严禁读取 ptr-8） */
    jn_str_t s = __jn_str_from_bytes_unchecked((const uint8_t*)"hello_jenny", 11, true);
    JN_TEST_ASSERT(jn_str_is_rc(s));
    JN_TEST_ASSERT(((uintptr_t)s.ptr % 8u) == 0u);
    jn_str_t sub = { s.ptr + 6, (uintptr_t)5u | JN_STR_IS_ASCII_MASK };
    JN_TEST_ASSERT(!jn_str_is_rc(sub));
    JN_TEST_ASSERT_EQ_U32(__jn_str_hash(sub), 0x61d2e42bu);

    /* RC 溢出边界撤回（0x7FFFFFFFu） */
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8);
#if JENNY_RT_SINGLE_THREADED
    hdr->rc = JN_STR_RC_LIMIT;
#else
    atomic_store_explicit(&hdr->rc, JN_STR_RC_LIMIT, memory_order_relaxed);
#endif
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_REFCOUNT_OVERFLOW, __jn_str_retain(s));
#if JENNY_RT_SINGLE_THREADED
    JN_TEST_ASSERT_EQ_U32(hdr->rc, JN_STR_RC_LIMIT);
    hdr->rc = 1u;
#else
    JN_TEST_ASSERT_EQ_U32(atomic_load_explicit(&hdr->rc, memory_order_relaxed), JN_STR_RC_LIMIT);
    atomic_store_explicit(&hdr->rc, 1u, memory_order_relaxed);
#endif
    __jn_str_release(s);

    /* RFC 3629 严格 UTF-8 与保留 BOM */
    const uint8_t bom_ok[] = { 0xEF, 0xBB, 0xBF, 'A', 0xE4, 0xB8, 0xAD, 0xF0, 0x9F, 0x98, 0x80 };
    jn_str_t u_ok;
    JN_TEST_ASSERT(__jn_str_from_utf8(bom_ok, sizeof(bom_ok), &u_ok));
    JN_TEST_ASSERT_EQ_SIZE(jn_str_len(u_ok), sizeof(bom_ok));
    JN_TEST_ASSERT(!jn_str_is_ascii(u_ok));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(u_ok, 0));
    JN_TEST_ASSERT(!__jn_str_is_char_boundary(u_ok, 1));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(u_ok, 3));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(u_ok, 4));
    JN_TEST_ASSERT(!__jn_str_is_char_boundary(u_ok, 5));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(u_ok, 7));
    JN_TEST_ASSERT(__jn_str_is_char_boundary(u_ok, (int64_t)sizeof(bom_ok)));
    JN_TEST_ASSERT(!__jn_str_is_char_boundary(u_ok, -1));
    JN_TEST_ASSERT(!__jn_str_is_char_boundary(u_ok, (int64_t)sizeof(bom_ok) + 1));
    __jn_str_release(u_ok);

    /* 过长编码、代理项 U+D800、超 U+10FFFF、孤立续字节、截断 */
    const uint8_t overlong[] = { 0xC0, 0xAF };
    const uint8_t surrogate[] = { 0xED, 0xA0, 0x80 };
    const uint8_t too_high[] = { 0xF4, 0x90, 0x80, 0x80 };
    const uint8_t lone_cont[] = { 0x80 };
    const uint8_t trunc3[] = { 0xE4, 0xB8 };
    JN_TEST_ASSERT(!__jn_str_from_utf8(overlong, sizeof(overlong), &u_ok));
    JN_TEST_ASSERT(!__jn_str_from_utf8(surrogate, sizeof(surrogate), &u_ok));
    JN_TEST_ASSERT(!__jn_str_from_utf8(too_high, sizeof(too_high), &u_ok));
    JN_TEST_ASSERT(!__jn_str_from_utf8(lone_cont, sizeof(lone_cont), &u_ok));
    JN_TEST_ASSERT(!__jn_str_from_utf8(trunc3, sizeof(trunc3), &u_ok));

    /* from_utf8_lossy：最大非法前缀替换为单个 U+FFFD */
    const uint8_t lossy_in[] = { 'a', 0xE0, 0xA0, 'b', 0xF0, 0x90, 0x80, 'c' };
    jn_str_t lossy = __jn_str_from_utf8_lossy(lossy_in, sizeof(lossy_in));
    /* 'a' + FFFD(3B) + 'b' + FFFD(3B) + 'c' = 9B */
    JN_TEST_ASSERT_EQ_SIZE(jn_str_len(lossy), 9u);
    JN_TEST_ASSERT(lossy.ptr[0] == 'a');
    JN_TEST_ASSERT(lossy.ptr[1] == 0xEF && lossy.ptr[2] == 0xBF && lossy.ptr[3] == 0xBD);
    JN_TEST_ASSERT(lossy.ptr[4] == 'b');
    JN_TEST_ASSERT(lossy.ptr[5] == 0xEF && lossy.ptr[6] == 0xBF && lossy.ptr[7] == 0xBD);
    JN_TEST_ASSERT(lossy.ptr[8] == 'c');
    __jn_str_release(lossy);

    /* 动态字面量池：默认关闭，开启后驻留去重且哈希为 P-40 终混非零值 */
    jn_str_t lit1, lit2;
    JN_TEST_ASSERT(!__jn_lit_pool_is_enabled());
    JN_TEST_ASSERT(!__jn_lit_get((const uint8_t*)"jenny", 5, &lit1));
    JN_TEST_ASSERT(__jn_lit_create((const uint8_t*)"jenny", 5, &lit1) == -1);
    __jn_lit_enable_dynamic_pool();
    JN_TEST_ASSERT(__jn_lit_create((const uint8_t*)"jenny", 5, &lit1) == 0);
    JN_TEST_ASSERT(__jn_lit_create((const uint8_t*)"jenny", 5, &lit2) == 0);
    JN_TEST_ASSERT(lit1.ptr == lit2.ptr);
    JN_TEST_ASSERT(!jn_str_is_rc(lit1));
    JN_TEST_ASSERT_EQ_U32(__jn_lit_hash(lit1), 0x61d2e42bu);
    JN_TEST_ASSERT(__jn_lit_get((const uint8_t*)"jenny", 5, &lit2));
    JN_TEST_ASSERT(lit1.ptr == lit2.ptr);
    __jn_lit_pool_shutdown_for_test();
}

/* ---- RT-03 深层 ErrorNode 链、清理帧 LIFO 与 in_teardown 升格 ---- */
typedef struct test_err_node {
    jn_str_t   tag;
    bool       has_parent;
    jn_error_t parent;
} test_err_node_t;

static jn_str_t test_node_custom_msg(jn_error_t err) {
    test_err_node_t* n = (test_err_node_t*)(uintptr_t)(uint64_t)err.payload;
    __jn_str_retain(n->tag);
    return n->tag;
}

static void test_node_drop_single(int64_t payload) {
    test_err_node_t* n = (test_err_node_t*)(uintptr_t)(uint64_t)payload;
    __jn_str_release(n->tag);
    __jn_free(n, sizeof(test_err_node_t), _Alignof(test_err_node_t));
}

static bool test_node_extract_parent(int64_t payload, jn_error_t* out_parent) {
    test_err_node_t* n = (test_err_node_t*)(uintptr_t)(uint64_t)payload;
    if (!n->has_parent) return false;
    *out_parent = n->parent;
    return true;
}

static int g_cleanup_order[4];
static int g_cleanup_idx = 0;

static void record_cleanup(void* ctx) {
    int id = *(int*)ctx;
    if (g_cleanup_idx < 4) g_cleanup_order[g_cleanup_idx++] = id;
}

static void fault_during_cleanup(void* ctx) {
    (void)ctx;
    __jn_fault_recoverable(JN_FAULT_DIVIDE_BY_ZERO, "drop div0", "drop.jn:9:1");
}

static char g_telemetry_buf[512];

static void capture_telemetry(const char* line, void* ctx) {
    (void)ctx;
    size_t n = strlen(line);
    if (n >= sizeof(g_telemetry_buf)) n = sizeof(g_telemetry_buf) - 1;
    if (n > 0) memcpy(g_telemetry_buf, line, n);
    g_telemetry_buf[n] = '\0';
}

static void test_rt03_errors_faults_and_telemetry(void) {
    /* 18 项 FaultCode 全集名表 */
    const char* expected_names[JN_FAULT_COUNT] = {
        "INTEGER_OVERFLOW",
        "DIVIDE_BY_ZERO",
        "INDEX_OUT_OF_BOUNDS",
        "BAD_LENGTH",
        "CONTRACT_VIOLATION",
        "REFCOUNT_OVERFLOW",
        "OUT_OF_MEMORY",
        "STACK_OVERFLOW",
        "RUNTIME_BORROW_VIOLATION",
        "BORROW_COUNT_OVERFLOW",
        "ARENA_STALE_ACCESS",
        "HANDLE_POOL_DESTROYING",
        "HANDLE_DESTROY_WITH_LIVE_GUARD",
        "FAULT_DURING_TEARDOWN",
        "DOMAIN_SEALED_ACCESS",
        "GC_CYCLE_LEAK_DETECTED",
        "EXCLUSIVE_VIOLATION",
        "FFI_BOUNDARY_FAULT",
        "FORMAT_ERROR_IN_MEMORY",
    };
    for (int i = 0; i < JN_FAULT_COUNT; i++) {
        JN_TEST_ASSERT(strcmp(__jn_fault_code_name((jn_fault_code_t)i), expected_names[i]) == 0);
    }
    JN_TEST_ASSERT(__jn_fault_code_level(JN_FAULT_FFI_BOUNDARY_FAULT) == JN_FAULT_LEVEL_FATAL);
    JN_TEST_ASSERT(__jn_fault_code_level(JN_FAULT_FORMAT_ERROR_IN_MEMORY) == JN_FAULT_LEVEL_RECOVERABLE);

    /* 注册表升序二分查找 + format() ": " 拼接 + 深层 20000 节点迭代释放 */
    uint64_t c_leaf = 0x1000000000000001ULL;
    uint64_t c_wrap = 0x2000000000000002ULL;
    jn_error_variant_desc_t reg[2] = {
        { c_leaf, "StoreError.Disconnected", "disconnected", NULL, NULL, NULL },
        { c_wrap, "OrderError.Wrapped", "wrapped", test_node_custom_msg, test_node_drop_single, test_node_extract_parent },
    };
    __jn_error_registry_set(reg, 2);

    jn_error_t leaf = { c_leaf, 0 };
    test_err_node_t* n1 = (test_err_node_t*)__jn_alloc(sizeof(test_err_node_t), _Alignof(test_err_node_t));
    n1->tag = __jn_str_from_bytes_unchecked((const uint8_t*)"mid", 3, true);
    n1->has_parent = true;
    n1->parent = leaf;
    jn_error_t e1 = { c_wrap, (int64_t)(uint64_t)(uintptr_t)n1 };

    test_err_node_t* n2 = (test_err_node_t*)__jn_alloc(sizeof(test_err_node_t), _Alignof(test_err_node_t));
    n2->tag = __jn_str_from_bytes_unchecked((const uint8_t*)"top", 3, true);
    n2->has_parent = true;
    n2->parent = e1;
    jn_error_t e2 = { c_wrap, (int64_t)(uint64_t)(uintptr_t)n2 };

    jn_str_t fmt = __jn_err_format(e2);
    const char* want = "top: mid: disconnected";
    JN_TEST_ASSERT_EQ_SIZE(jn_str_len(fmt), strlen(want));
    JN_TEST_ASSERT(memcmp(fmt.ptr, want, strlen(want)) == 0);
    __jn_str_release(fmt);
    __jn_err_drop(e2);

    /* 20000 层深链迭代释放（不爆栈、零泄漏） */
    jn_error_t chain = leaf;
    for (int i = 0; i < 20000; i++) {
        test_err_node_t* node = (test_err_node_t*)__jn_alloc(sizeof(test_err_node_t), _Alignof(test_err_node_t));
        node->tag = __jn_str_empty();
        node->has_parent = true;
        node->parent = chain;
        chain.code = c_wrap;
        chain.payload = (int64_t)(uint64_t)(uintptr_t)node;
    }
    __jn_err_drop(chain);
    __jn_error_registry_set(NULL, 0);

    /* LIFO 清理帧链 */
    g_cleanup_idx = 0;
    int id1 = 1, id2 = 2;
    jn_cleanup_frame_t f1 = { NULL, record_cleanup, &id1 };
    jn_cleanup_frame_t f2 = { NULL, record_cleanup, &id2 };
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INDEX_OUT_OF_BOUNDS, {
        __jn_cleanup_push(&f1);
        __jn_cleanup_push(&f2);
        __jn_panic_oob(9, 2, "lifo.jn:3:1");
    });
    JN_TEST_ASSERT(g_cleanup_idx == 2);
    JN_TEST_ASSERT(g_cleanup_order[0] == 2 && g_cleanup_order[1] == 1);

    /* in_teardown > 0 二次可恢复故障升格致命 FAULT_DURING_TEARDOWN（覆盖撤回变异 M2） */
    jn_cleanup_frame_t f_bad = { NULL, fault_during_cleanup, NULL };
    jmp_buf r_env;
    volatile int r_caught = 0;
    __jn_test_trap_begin(&r_env);
    JN_EXPECT_FATAL_FAULT(JN_FAULT_FAULT_DURING_TEARDOWN, {
        if (setjmp(r_env) == 0) {
            __jn_cleanup_push(&f_bad);
            __jn_panic_oob(1, 0, "outer.jn:4:1");
        } else {
            r_caught = 1;
        }
    });
    __jn_test_trap_end();
    JN_TEST_ASSERT(r_caught == 0);
    JN_TEST_ASSERT(__jn_current_domain()->last_fault.escalated_from == JN_FAULT_DIVIDE_BY_ZERO);
    __jn_rt_core_reset_for_test();

    /* RT-12a 单行 JSON 契约遥测（零裸地址） */
    g_telemetry_buf[0] = '\0';
    __jn_set_telemetry_sink(capture_telemetry, NULL);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_CONTRACT_VIOLATION, {
        __jn_contract_fail("requires", "std.slice", "subslice", "0 <= start && start <= end", "slice.jni:42:5", "Clamp indices \"first\"");
    });
    __jn_set_telemetry_sink(NULL, NULL);
    JN_TEST_ASSERT(strstr(g_telemetry_buf, "\"event\":\"CONTRACT_VIOLATION\"") != NULL);
    JN_TEST_ASSERT(strstr(g_telemetry_buf, "\"kind\":\"requires\"") != NULL);
    JN_TEST_ASSERT(strstr(g_telemetry_buf, "\"module\":\"std.slice\"") != NULL);
    JN_TEST_ASSERT(strstr(g_telemetry_buf, "\"fn\":\"subslice\"") != NULL);
    JN_TEST_ASSERT(strstr(g_telemetry_buf, "\\\"first\\\"") != NULL);
    JN_TEST_ASSERT(strchr(g_telemetry_buf, '\n') == NULL);
    JN_TEST_ASSERT(strstr(g_telemetry_buf, "0x") == NULL);
}

static void test_rt_arith_p42(void) {
    /* 1. popcount32 / popcount64 */
    JN_TEST_ASSERT(__jn_popcount32(0u) == 0u);
    JN_TEST_ASSERT(__jn_popcount32(1u) == 1u);
    JN_TEST_ASSERT(__jn_popcount32(0x55555555u) == 16u);
    JN_TEST_ASSERT(__jn_popcount32(0xFFFFFFFFu) == 32u);
    JN_TEST_ASSERT(__jn_popcount64(0ULL) == 0u);
    JN_TEST_ASSERT(__jn_popcount64(0x5555555555555555ULL) == 32u);
    JN_TEST_ASSERT(__jn_popcount64(0xFFFFFFFFFFFFFFFFULL) == 64u);

    /* 2. clz / ctz：v == 0 强制返回位宽且零 UB */
    JN_TEST_ASSERT(__jn_clz8(0u) == 8u && __jn_clz8(1u) == 7u && __jn_clz8(0x80u) == 0u && __jn_clz8(0xFFu) == 0u);
    JN_TEST_ASSERT(__jn_clz16(0u) == 16u && __jn_clz16(1u) == 15u && __jn_clz16(0x8000u) == 0u);
    JN_TEST_ASSERT(__jn_clz32(0u) == 32u && __jn_clz32(1u) == 31u && __jn_clz32(0x80000000u) == 0u);
    JN_TEST_ASSERT(__jn_clz64(0ULL) == 64u && __jn_clz64(1ULL) == 63u && __jn_clz64(0x8000000000000000ULL) == 0u);
    JN_TEST_ASSERT(__jn_clz64(0x0000000100000000ULL) == 31u);

    JN_TEST_ASSERT(__jn_ctz8(0u) == 8u && __jn_ctz8(1u) == 0u && __jn_ctz8(0x80u) == 7u);
    JN_TEST_ASSERT(__jn_ctz16(0u) == 16u && __jn_ctz16(1u) == 0u && __jn_ctz16(0x8000u) == 15u);
    JN_TEST_ASSERT(__jn_ctz32(0u) == 32u && __jn_ctz32(1u) == 0u && __jn_ctz32(0x80000000u) == 31u);
    JN_TEST_ASSERT(__jn_ctz64(0ULL) == 64u && __jn_ctz64(1ULL) == 0u && __jn_ctz64(0x8000000000000000ULL) == 63u);
    JN_TEST_ASSERT(__jn_ctz64(0x0000000100000000ULL) == 32u);

    /* 3. bswap / rotate / bitreverse */
    JN_TEST_ASSERT(__jn_bswap16(0x1234u) == 0x3412u);
    JN_TEST_ASSERT(__jn_bswap32(0x12345678u) == 0x78563412u);
    JN_TEST_ASSERT(__jn_bswap64(0x0123456789ABCDEFULL) == 0xEFCDAB8967452301ULL);

    JN_TEST_ASSERT(__jn_rotl8(0x81u, 0u) == 0x81u && __jn_rotl8(0x81u, 1u) == 0x03u && __jn_rotl8(0x81u, 9u) == 0x03u);
    JN_TEST_ASSERT(__jn_rotr8(0x81u, 0u) == 0x81u && __jn_rotr8(0x81u, 1u) == 0xC0u && __jn_rotr8(0x81u, 25u) == 0xC0u);
    JN_TEST_ASSERT(__jn_rotl16(0x8001u, 1u) == 0x0003u && __jn_rotr16(0x8001u, 1u) == 0xC000u);
    JN_TEST_ASSERT(__jn_rotl32(0x80000001u, 1u) == 0x00000003u && __jn_rotr32(0x80000001u, 1u) == 0xC0000000u);
    JN_TEST_ASSERT(__jn_rotl32(0x12345678u, 0u) == 0x12345678u && __jn_rotr32(0x12345678u, 32u) == 0x12345678u);
    JN_TEST_ASSERT(__jn_rotl64(0x8000000000000001ULL, 1u) == 0x0000000000000003ULL);
    JN_TEST_ASSERT(__jn_rotr64(0x8000000000000001ULL, 1u) == 0xC000000000000000ULL);
    JN_TEST_ASSERT(__jn_rotl64(0x0123456789ABCDEFULL, 64u) == 0x0123456789ABCDEFULL);

    JN_TEST_ASSERT(__jn_bitreverse8(0x00u) == 0x00u && __jn_bitreverse8(0xB1u) == 0x8Du && __jn_bitreverse8(0x8Du) == 0xB1u);
    JN_TEST_ASSERT(__jn_bitreverse16(0x8001u) == 0x8001u && __jn_bitreverse16(0x1234u) == 0x2C48u);
    JN_TEST_ASSERT(__jn_bitreverse32(0x12345678u) == 0x1E6A2C48u && __jn_bitreverse32(0x1E6A2C48u) == 0x12345678u);
    JN_TEST_ASSERT(__jn_bitreverse64(0x0123456789ABCDEFULL) == 0xF7B3D591E6A2C480ULL);
    JN_TEST_ASSERT(__jn_bitreverse64(0xF7B3D591E6A2C480ULL) == 0x0123456789ABCDEFULL);

    /* 4. u64 widening_mul（__int128 与 32×32→64 四乘拼装完全一致） */
    uint64_t hi = 0u;
    uint64_t lo = __jn_u64_widening_mul(0ULL, 0ULL, &hi);
    JN_TEST_ASSERT(lo == 0ULL && hi == 0ULL);
    lo = __jn_u64_widening_mul(UINT64_MAX, 2ULL, &hi);
    JN_TEST_ASSERT(lo == UINT64_MAX - 1ULL && hi == 1ULL);
    lo = __jn_u64_widening_mul(UINT64_MAX, UINT64_MAX, &hi);
    JN_TEST_ASSERT(lo == 1ULL && hi == UINT64_MAX - 1ULL);
    lo = __jn_u64_widening_mul(0x123456789ABCDEF0ULL, 0xFEDCBA9876543210ULL, &hi);
    JN_TEST_ASSERT(lo == 0x236D88FE5618CF00ULL && hi == 0x121FA00AD77D7422ULL);

    /* 5. overflowing add/sub/mul（有符号 + 无符号全宽边界） */
    uint8_t u8r = 0u;
    JN_TEST_ASSERT(__jn_ovf_add_u8(200u, 100u, &u8r) && u8r == 44u);
    JN_TEST_ASSERT(!__jn_ovf_add_u8(200u, 55u, &u8r) && u8r == 255u);
    JN_TEST_ASSERT(__jn_ovf_sub_u8(0u, 1u, &u8r) && u8r == 255u);
    JN_TEST_ASSERT(__jn_ovf_mul_u8(20u, 20u, &u8r) && u8r == 144u);

    int8_t i8r = 0;
    JN_TEST_ASSERT(__jn_ovf_add_i8(100, 50, &i8r) && i8r == -106);
    JN_TEST_ASSERT(__jn_ovf_add_i8(-128, -1, &i8r) && i8r == 127);
    JN_TEST_ASSERT(__jn_ovf_sub_i8(-128, 1, &i8r) && i8r == 127);
    JN_TEST_ASSERT(__jn_ovf_mul_i8(-128, -1, &i8r) && i8r == -128);
    JN_TEST_ASSERT(!__jn_ovf_mul_i8(-128, 1, &i8r) && i8r == -128);

    int16_t i16r = 0;
    JN_TEST_ASSERT(__jn_ovf_add_i16(INT16_MAX, 1, &i16r) && i16r == INT16_MIN);
    JN_TEST_ASSERT(__jn_ovf_sub_i16(INT16_MIN, 1, &i16r) && i16r == INT16_MAX);
    JN_TEST_ASSERT(__jn_ovf_mul_i16(INT16_MIN, -1, &i16r) && i16r == INT16_MIN);

    int32_t i32r = 0;
    JN_TEST_ASSERT(__jn_ovf_add_i32(INT32_MAX, 1, &i32r) && i32r == INT32_MIN);
    JN_TEST_ASSERT(__jn_ovf_sub_i32(INT32_MIN, 1, &i32r) && i32r == INT32_MAX);
    JN_TEST_ASSERT(__jn_ovf_mul_i32(INT32_MIN, -1, &i32r) && i32r == INT32_MIN);

    int64_t i64r = 0;
    JN_TEST_ASSERT(__jn_ovf_add_i64(INT64_MAX, 1, &i64r) && i64r == INT64_MIN);
    JN_TEST_ASSERT(__jn_ovf_sub_i64(INT64_MIN, 1, &i64r) && i64r == INT64_MAX);
    JN_TEST_ASSERT(__jn_ovf_mul_i64(INT64_MIN, -1, &i64r) && i64r == INT64_MIN);
    JN_TEST_ASSERT(!__jn_ovf_mul_i64(INT64_MIN, 1, &i64r) && i64r == INT64_MIN);
    JN_TEST_ASSERT(__jn_ovf_mul_i64(INT64_MIN, 2, &i64r) && i64r == 0);
    JN_TEST_ASSERT(!__jn_ovf_mul_i64(INT64_MIN, 0, &i64r) && i64r == 0);
    JN_TEST_ASSERT(__jn_ovf_mul_i64(-3037000500LL, 3037000500LL, &i64r));

    uint64_t u64r = 0u;
    JN_TEST_ASSERT(__jn_ovf_add_u64(UINT64_MAX, 1ULL, &u64r) && u64r == 0ULL);
    JN_TEST_ASSERT(__jn_ovf_sub_u64(0ULL, 1ULL, &u64r) && u64r == UINT64_MAX);
    JN_TEST_ASSERT(__jn_ovf_mul_u64(UINT64_MAX, 2ULL, &u64r) && u64r == UINT64_MAX - 1ULL);
    JN_TEST_ASSERT(!__jn_ovf_mul_u64(UINT64_MAX, 1ULL, &u64r) && u64r == UINT64_MAX);

    /* 6. carrying_add / borrowing_sub（无符号全宽） */
    JN_TEST_ASSERT(__jn_carrying_add_u8(255u, 255u, true, &u8r) && u8r == 255u);
    JN_TEST_ASSERT(__jn_carrying_add_u8(255u, 0u, true, &u8r) && u8r == 0u);
    JN_TEST_ASSERT(!__jn_carrying_add_u8(100u, 50u, true, &u8r) && u8r == 151u);
    JN_TEST_ASSERT(__jn_borrowing_sub_u8(0u, 0u, true, &u8r) && u8r == 255u);
    JN_TEST_ASSERT(__jn_borrowing_sub_u8(0u, 255u, true, &u8r) && u8r == 0u);
    JN_TEST_ASSERT(!__jn_borrowing_sub_u8(10u, 5u, true, &u8r) && u8r == 4u);

    JN_TEST_ASSERT(__jn_carrying_add_u64(UINT64_MAX, UINT64_MAX, true, &u64r) && u64r == UINT64_MAX);
    JN_TEST_ASSERT(__jn_carrying_add_u64(UINT64_MAX, 0ULL, true, &u64r) && u64r == 0ULL);
    JN_TEST_ASSERT(__jn_borrowing_sub_u64(0ULL, 0ULL, true, &u64r) && u64r == UINT64_MAX);
    JN_TEST_ASSERT(__jn_borrowing_sub_u64(0ULL, UINT64_MAX, true, &u64r) && u64r == 0ULL);
    uint16_t u16r = 0u;
    JN_TEST_ASSERT(__jn_carrying_add_u16(UINT16_MAX, 0u, true, &u16r) && u16r == 0u);
    JN_TEST_ASSERT(__jn_borrowing_sub_u16(0u, 0u, true, &u16r) && u16r == UINT16_MAX);
    uint32_t u32r = 0u;
    JN_TEST_ASSERT(__jn_carrying_add_u32(UINT32_MAX, 0u, true, &u32r) && u32r == 0u);
    JN_TEST_ASSERT(__jn_borrowing_sub_u32(0u, 0u, true, &u32r) && u32r == UINT32_MAX);
}

static void test_rt04_pred_mask_constants(void) {
    JN_TEST_ASSERT(JN_PRED_MASK_TRIVIAL_COPY == (1u << 0));
    JN_TEST_ASSERT(JN_PRED_MASK_UNIQUE_MOVE == (1u << 1));
    JN_TEST_ASSERT(JN_PRED_MASK_SHARED_VALUE == (1u << 2));
    JN_TEST_ASSERT(JN_PRED_MASK_NEEDS_DROP == (1u << 3));
    JN_TEST_ASSERT(JN_PRED_MASK_GC_TRACE == (1u << 4));
    JN_TEST_ASSERT(JN_PRED_MASK_SEND == (1u << 5));
    JN_TEST_ASSERT(JN_PRED_MASK_SYNC == (1u << 6));
    JN_TEST_ASSERT(JN_PRED_MASK_ARENA_STORABLE == (1u << 7));
    JN_TEST_ASSERT(JN_PRED_MASK_TREE_ONLY == (1u << 8));
    JN_TEST_ASSERT(JN_PRED_MASK_DOMAIN_BOUND == (1u << 9));
    uint32_t all = JN_PRED_MASK_TRIVIAL_COPY | JN_PRED_MASK_UNIQUE_MOVE | JN_PRED_MASK_SHARED_VALUE
                 | JN_PRED_MASK_NEEDS_DROP | JN_PRED_MASK_GC_TRACE | JN_PRED_MASK_SEND
                 | JN_PRED_MASK_SYNC | JN_PRED_MASK_ARENA_STORABLE | JN_PRED_MASK_TREE_ONLY
                 | JN_PRED_MASK_DOMAIN_BOUND;
    JN_TEST_ASSERT(all == 0x3FFu);
    jn_type_dict_t td;
    memset(&td, 0, sizeof(td));
    td.is_direct_gc = true;
    td.pred_mask = JN_PRED_MASK_SHARED_VALUE | JN_PRED_MASK_NEEDS_DROP | JN_PRED_MASK_GC_TRACE;
    JN_TEST_ASSERT(td.is_direct_gc == true);
    JN_TEST_ASSERT(td.pred_mask == 0x1Cu);
}

static void test_p06_strbuf_and_f32_shortest(void) {
    /* 1. f32 binary32 精确最短往返（P-06 v2.2 §3.3.2） */
    jn_str_t s01 = __jn_str_to_string_f32(0.1f);
    JN_TEST_ASSERT(jn_str_len(s01) == 3u && memcmp(s01.ptr, "0.1", 3u) == 0);
    __jn_str_release(s01);

    jn_str_t s03 = __jn_str_to_string_f32(0.3f);
    JN_TEST_ASSERT(jn_str_len(s03) == 3u && memcmp(s03.ptr, "0.3", 3u) == 0);
    __jn_str_release(s03);

    jn_str_t s1 = __jn_str_to_string_f32(1.0f);
    JN_TEST_ASSERT(jn_str_len(s1) == 1u && memcmp(s1.ptr, "1", 1u) == 0);
    __jn_str_release(s1);

    jn_str_t smz = __jn_str_to_string_f32(-0.0f);
    JN_TEST_ASSERT(jn_str_len(smz) == 1u && memcmp(smz.ptr, "0", 1u) == 0);
    __jn_str_release(smz);

    jn_str_t snan = __jn_str_to_string_f32(0.0f / 0.0f);
    JN_TEST_ASSERT(jn_str_len(snan) == 3u && memcmp(snan.ptr, "NaN", 3u) == 0);
    __jn_str_release(snan);

    jn_str_t sinf = __jn_str_to_string_f32(1.0f / 0.0f);
    JN_TEST_ASSERT(jn_str_len(sinf) == 8u && memcmp(sinf.ptr, "Infinity", 8u) == 0);
    __jn_str_release(sinf);

    jn_str_t sminf = __jn_str_to_string_f32(-1.0f / 0.0f);
    JN_TEST_ASSERT(jn_str_len(sminf) == 9u && memcmp(sminf.ptr, "-Infinity", 9u) == 0);
    __jn_str_release(sminf);

    /* 2. StringBuf 收缩冻结（关 G-62）：cap > len 强制缩至 8+len，经 __jn_str_release 通过 JENNY_RT_AUDIT_ALLOC */
    jn_strbuf_t sb = __jn_strbuf_with_capacity(64);
    JN_TEST_ASSERT(__jn_strbuf_len(&sb) == 0 && __jn_strbuf_cap(&sb) == 64 && __jn_strbuf_is_empty(&sb));
    jn_str_t hi = __jn_str_from_bytes_unchecked((const uint8_t*)"hi", 2u, true);
    __jn_strbuf_push_str(&sb, hi);
    __jn_str_release(hi);
    __jn_strbuf_push_char(&sb, 0x4E2Du); /* '中' */
    JN_TEST_ASSERT(__jn_strbuf_len(&sb) == 5);
    JN_TEST_ASSERT(!jn_str_is_ascii(__jn_strbuf_as_str(&sb)));
    /* 非法 UTF-8 边界 truncate 返回 false 且保持内容不变 */
    JN_TEST_ASSERT(!__jn_strbuf_truncate(&sb, 3));
    JN_TEST_ASSERT(__jn_strbuf_len(&sb) == 5);
    /* 合法截断单调保持 is_ascii=false */
    JN_TEST_ASSERT(__jn_strbuf_truncate(&sb, 2));
    JN_TEST_ASSERT(__jn_strbuf_len(&sb) == 2 && !jn_str_is_ascii(__jn_strbuf_as_str(&sb)));
    jn_str_t frozen = __jn_strbuf_into_string(sb);
    JN_TEST_ASSERT(jn_str_len(frozen) == 2u && memcmp(frozen.ptr, "hi", 2u) == 0);
    JN_TEST_ASSERT(jn_str_is_rc(frozen));
    __jn_str_release(frozen);

    /* 3. len == 0 && cap > 0 走 into_string 释放原块返回静态空串 */
    jn_strbuf_t sb_empty = __jn_strbuf_with_capacity(32);
    jn_str_t empty_s = __jn_strbuf_into_string(sb_empty);
    JN_TEST_ASSERT(jn_str_len(empty_s) == 0u && !jn_str_is_rc(empty_s));
    __jn_str_release(empty_s);

    /* 4. clear 重置 is_ascii=1 且保留容量 */
    jn_strbuf_t sb2 = __jn_strbuf_new();
    __jn_strbuf_push_char(&sb2, 0x4E2Du);
    JN_TEST_ASSERT(!jn_str_is_ascii(__jn_strbuf_as_str(&sb2)));
    int64_t saved_cap = __jn_strbuf_cap(&sb2);
    __jn_strbuf_clear(&sb2);
    JN_TEST_ASSERT(__jn_strbuf_len(&sb2) == 0 && __jn_strbuf_cap(&sb2) == saved_cap);
    JN_TEST_ASSERT((sb2.len_and_flags & JN_STR_IS_ASCII_MASK) != 0u);
    __jn_strbuf_drop(&sb2);
}

int main(void) {
    JN_RUN_TEST(test_rt01_alloc_and_zero_size);
    JN_RUN_TEST(test_rt02_p40_hash_and_bare_fnv1a);
    JN_RUN_TEST(test_rt02_string_rc_utf8_and_litpool);
    JN_RUN_TEST(test_rt03_errors_faults_and_telemetry);
    JN_RUN_TEST(test_rt_arith_p42);
    JN_RUN_TEST(test_rt04_pred_mask_constants);
    JN_RUN_TEST(test_p06_strbuf_and_f32_shortest);
    return jn_test_finish("test_rt_core");
}
