/* 验收线留出探针 H15–H20（RT-07 Handle / rcheck）：白盒 #include rt_handle.c 直接触达真实上限。 */
#include "../../../runtime/c99/rt_handle.c"
#include "test_common.h"

#define TY 7u
static int g_drops[64];
static void drop_rec(void* p) { g_drops[*(int*)p]++; }
static jn_handle_t mk(int id, void (*fn)(void*)) {
    void* p = NULL;
    jn_handle_t h = __jn_handle_new(sizeof(int) * 4u, _Alignof(int), TY, fn, &p, "mk");
    *(int*)p = id;
    return h;
}

/* H15：读者真实上限 0xFFFFFFFE、先判冲突后判溢出、零副作用 */
static void h15_reader_cap_real(void) {
    jn_handle_t o = mk(1, drop_rec);
    g_htab.entries[o.idx].borrow = 0xFFFFFFFDu;
    jn_borrow_guard_t g1, g2;
    JN_TEST_ASSERT(__jn_handle_get(&o, false, TY, &g1, "h15") == JN_HANDLE_OK);
    JN_TEST_ASSERT(g_htab.entries[o.idx].borrow == 0xFFFFFFFEu);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, (void)__jn_handle_get(&o, false, TY, &g2, "h15"));
    JN_TEST_ASSERT(g_htab.entries[o.idx].borrow == 0xFFFFFFFEu);
    JN_TEST_ASSERT(__jn_handle_get_mut(&o, false, TY, &g2, "h15") == JN_HANDLE_ERR_BORROWED);
    JN_TEST_ASSERT(g2.unlock_token == 0u);
    __jn_borrow_guard_drop(&g1);
    JN_TEST_ASSERT(g_htab.entries[o.idx].borrow == 0xFFFFFFFDu);
    g_htab.entries[o.idx].borrow = 0u;
    /* 写者存在时读：先判冲突（Borrowed），不报溢出 */
    jn_borrow_guard_t w;
    JN_TEST_ASSERT(__jn_handle_get_mut(&o, false, TY, &w, "h15") == JN_HANDLE_OK);
    JN_TEST_ASSERT(__jn_handle_get(&o, false, TY, &g2, "h15") == JN_HANDLE_ERR_BORROWED);
    __jn_borrow_guard_drop(&w);
    g_drops[1] = 0;
    __jn_handle_drop_owner(o, "h15");
    JN_TEST_ASSERT(g_drops[1] == 1);
}

/* H16：gen 真实上限饱和退役（即时与 Deferred 两条路径） */
static void h16_gen_saturation_real(void) {
    jn_handle_t a = mk(2, drop_rec);
    g_htab.entries[a.idx].gen = 0xFFFFFFFEu; a.gen = 0xFFFFFFFEu;
    jn_handle_t w = __jn_handle_weak(a);
    __jn_handle_drop_owner(a, "h16");
    JN_TEST_ASSERT(__jn_handle_entry_is_retired_for_test(a.idx));
    jn_borrow_guard_t g;
    JN_TEST_ASSERT(__jn_handle_get(&w, true, TY, &g, "h16") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(w.idx == JN_IDX_NONE);
    for (uint32_t i = 0; i < g_htab.free_count; i++) JN_TEST_ASSERT(g_htab.free_q[(g_htab.free_head + i) % g_htab.free_cap] != a.idx);
    jn_handle_t b = mk(3, drop_rec);
    g_htab.entries[b.idx].gen = 0xFFFFFFFEu; b.gen = 0xFFFFFFFEu;
    JN_TEST_ASSERT(__jn_handle_get(&b, false, TY, &g, "h16") == JN_HANDLE_OK);
    g_drops[3] = 0;
    size_t minor0 = __jn_current_domain()->minor_count;
    __jn_handle_drop_owner(b, "h16");
    JN_TEST_ASSERT(__jn_handle_entry_is_deferred_for_test(b.idx) && g_drops[3] == 0);
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor0 + 1u);
    __jn_borrow_guard_drop(&g);
    JN_TEST_ASSERT(g_drops[3] == 1 && __jn_handle_entry_is_retired_for_test(b.idx));
    for (int i = 0; i < 20; i++) {
        jn_handle_t n = mk(4, drop_rec);
        JN_TEST_ASSERT(n.idx != a.idx && n.idx != b.idx);
        __jn_handle_drop_owner(n, "h16");
    }
}

/* H17：析构钩子重入（OPEN 期）：钩子内新建 40 个句柄迫使表扩容搬移 —— ASan 档查悬垂 */
static void drop_spawner(void* p) {
    g_drops[*(int*)p]++;
    jn_handle_t hs[40];
    for (int i = 0; i < 40; i++) hs[i] = mk(9, drop_rec);
    for (int i = 0; i < 40; i++) __jn_handle_drop_owner(hs[i], "spawner");
}
static void h17_reentrant_drop_open(void) {
    g_drops[5] = 0; g_drops[9] = 0;
    jn_handle_t s = mk(5, drop_spawner);
    __jn_handle_drop_owner(s, "h17");
    JN_TEST_ASSERT(g_drops[5] == 1 && g_drops[9] == 40);
    /* Deferred 归还点触发的析构同样可重入 */
    jn_handle_t t = mk(5, drop_spawner);
    jn_borrow_guard_t g;
    JN_TEST_ASSERT(__jn_handle_get_mut(&t, false, TY, &g, "h17") == JN_HANDLE_OK);
    __jn_handle_drop_owner(t, "h17");
    __jn_borrow_guard_drop(&g);
    JN_TEST_ASSERT(g_drops[5] == 2 && g_drops[9] == 80);
}

/* H18：Destroying 协议（升序、重入幂等、防御跳过定局、Drained 语义） */
static jn_handle_t g_c_owner, g_b_weak;
static int g_h18_get_b = -1, g_h18_get_c = -1;
static void drop_a(void* p) {
    g_drops[*(int*)p]++;
    jn_borrow_guard_t gb;
    g_h18_get_b = (int)__jn_handle_get(&g_b_weak, true, TY, &gb, "drop_a"); /* B 未处理：照常工作 */
    if (g_h18_get_b == JN_HANDLE_OK) __jn_borrow_guard_drop(&gb);
    __jn_handle_drop_owner(g_c_owner, "drop_a");                              /* C 在工作集中：立即析构 */
    jn_handle_t cw = g_c_owner;
    g_h18_get_c = (int)__jn_handle_get(&cw, true, TY, &gb, "drop_a");
}
static void h18_destroying_protocol(void) {
    __jn_handle_and_rcheck_shutdown_for_test();
    memset(g_drops, 0, sizeof(g_drops));
    jn_handle_t a = mk(10, drop_a);
    jn_handle_t b = mk(11, drop_rec);
    g_c_owner = mk(12, drop_rec);
    g_b_weak = __jn_handle_weak(b);
    JN_TEST_ASSERT(a.idx < b.idx && b.idx < g_c_owner.idx);
    jn_borrow_guard_t gb2;
    JN_TEST_ASSERT(__jn_handle_get(&b, false, TY, &gb2, "h18") == JN_HANDLE_OK);
    size_t minor0 = __jn_current_domain()->minor_count;
    jn_borrow_guard_t gb3;
    (void)gb3;
    /* 让 B 在 A 的钩子里 get 时仍可读：B 已有 1 读者 */
    __jn_handle_table_destroy("h18");
    JN_TEST_ASSERT(g_drops[10] == 1);
    JN_TEST_ASSERT(g_h18_get_b == JN_HANDLE_OK);
    JN_TEST_ASSERT(g_drops[12] == 1);
    JN_TEST_ASSERT(g_h18_get_c == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(g_drops[11] == 0);                                     /* B 有活 guard：跳过 */
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor0 + 1u);
    __jn_borrow_guard_drop(&gb2);                                         /* 归还后不补做析构 */
    JN_TEST_ASSERT(g_drops[11] == 0);
    jn_borrow_guard_t g;
    jn_handle_t bw = b;
    JN_TEST_ASSERT(__jn_handle_get(&bw, true, TY, &g, "h18") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(!__jn_handle_is_borrowed(&b, false, TY));
    jn_handle_t x = a, y = b;
    JN_TEST_ASSERT(__jn_handle_eq_weak(&x, &y, TY));
    jn_handle_t wn = __jn_handle_weak(a);
    JN_TEST_ASSERT(wn.idx == a.idx && wn.gen == a.gen);
    __jn_handle_drop_owner(a, "h18");                                     /* Drained 后静默 */
    JN_EXPECT_FATAL_FAULT(JN_FAULT_HANDLE_POOL_DESTROYING, (void)mk(13, drop_rec));
    __jn_handle_table_release_meta();                                     /* 有跳过表项：表头保留 */
    JN_TEST_ASSERT(g_htab.entries != NULL);
    __jn_handle_and_rcheck_shutdown_for_test();
}

/* H18b：Deferred 表项（主柄析构时仍有活 guard）在 Destroying 中被防御跳过 → 归还 guard 也不补做析构（R12 §2.2.1 #2/#3） */
static void h18b_deferred_skipped_is_final(void) {
    __jn_handle_and_rcheck_shutdown_for_test();
    memset(g_drops, 0, sizeof(g_drops));
    jn_handle_t d = mk(30, drop_rec);
    jn_borrow_guard_t g;
    JN_TEST_ASSERT(__jn_handle_get(&d, false, TY, &g, "h18b") == JN_HANDLE_OK);
    __jn_handle_drop_owner(d, "h18b");
    JN_TEST_ASSERT(__jn_handle_entry_is_deferred_for_test(d.idx));
    uint32_t gen_after_owner_drop = g_htab.entries[d.idx].gen;
    __jn_handle_table_destroy("h18b");
    JN_TEST_ASSERT(g_htab.entries[d.idx].gen == gen_after_owner_drop); /* Deferred 已递增，不重复 */
    JN_TEST_ASSERT(g_drops[30] == 0);
    __jn_borrow_guard_drop(&g);
    JN_TEST_ASSERT(g_drops[30] == 0);
    __jn_handle_and_rcheck_shutdown_for_test();
}

/* H19：C15（gen 失配 / type_id 失配 / 空弱柄）与弱柄判等 */
static void h19_c15(void) {
    jn_handle_t o = mk(20, drop_rec);
    jn_handle_t w1 = __jn_handle_weak(o), w2 = __jn_handle_weak(o);
    jn_borrow_guard_t g;
    jn_handle_t wt = w1;
    JN_TEST_ASSERT(__jn_handle_get(&wt, true, TY + 1u, &g, "h19") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(__jn_handle_eq_weak(&w1, &w2, TY) && w1.idx == o.idx);
    __jn_handle_drop_owner(o, "h19");
    jn_handle_t reuse = mk(21, drop_rec);
    JN_TEST_ASSERT(reuse.idx == o.idx && reuse.gen == o.gen + 1u);
    JN_TEST_ASSERT(__jn_handle_get(&w1, true, TY, &g, "h19") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(w1.idx == JN_IDX_NONE && w1.gen == 0u);
    jn_handle_t nul = JN_HANDLE_NULL;
    JN_TEST_ASSERT(__jn_handle_eq_weak(&w2, &nul, TY) && w2.idx == JN_IDX_NONE);
    jn_handle_t rw = __jn_handle_weak(reuse);
    JN_TEST_ASSERT(!__jn_handle_eq_weak(&rw, &nul, TY));
    JN_TEST_ASSERT(__jn_handle_get(&nul, true, TY, &g, "h19") == JN_HANDLE_ERR_INVALID);
    __jn_handle_drop_owner(reuse, "h19");
}

/* H20：rcheck 高负载多轮 Rehash + 乱序释放 + 槽位稳定 + 快路径；栈标签；读者上限 */
static void h20_rcheck(void) {
    enum { N = 3000 };
    static jn_borrow_guard_t gs[N];
    static jn_borrow_guard_t gs2[N];
    for (int i = 0; i < N; i++) gs[i] = __jn_rcheck_acquire(NULL, (uintptr_t)(0x1000u + (uintptr_t)i * 16u), "h20");
    for (int i = 0; i < N; i += 3) gs2[i] = __jn_rcheck_acquire(NULL, (uintptr_t)(0x1000u + (uintptr_t)i * 16u), "h20b");
    JN_TEST_ASSERT(__jn_rcheck_active_entries() == (uint32_t)N);
    JN_TEST_ASSERT(__jn_rcheck_bucket_cap_for_test() >= 4096u);
    for (int i = 0; i < N; i += 3) JN_TEST_ASSERT(gs[i].unlock_token == gs2[i].unlock_token);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, __jn_rcheck_assert_unborrowed((uintptr_t)(0x1000u + 77u * 16u), "h20m"));
    __jn_rcheck_assert_unborrowed((uintptr_t)0x999999u, "h20free");
    uint32_t rng = 7u;
    for (int k = N - 1; k >= 0; k--) {
        rng = rng * 1103515245u + 12345u;
        int j = (int)((rng >> 8) % (uint32_t)(k + 1));
        jn_borrow_guard_t t = gs[j]; gs[j] = gs[k]; gs[k] = t;
    }
    for (int i = 0; i < N; i++) {
        __jn_borrow_guard_drop(&gs[i]);
        JN_TEST_ASSERT(gs[i].unlock_token == 0u);
    }
    JN_TEST_ASSERT(__jn_rcheck_active_entries() == (uint32_t)((N + 2) / 3));
    for (int i = 0; i < N; i += 3) {
        JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, __jn_rcheck_assert_unborrowed((uintptr_t)(0x1000u + (uintptr_t)i * 16u), "h20m2"));
        __jn_borrow_guard_drop(&gs2[i]);
        __jn_rcheck_assert_unborrowed((uintptr_t)(0x1000u + (uintptr_t)i * 16u), "h20ok");
    }
    JN_TEST_ASSERT(__jn_rcheck_active_entries() == 0u);
    /* 读者真实上限 */
    jn_borrow_guard_t r1 = __jn_rcheck_acquire(NULL, 0x5550u, "h20c");
    uint32_t si = (uint32_t)(r1.unlock_token >> 2);
    g_rcheck.slots[si].readers = 0xFFFFFFFEu;
    jn_borrow_guard_t r2;
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, r2 = __jn_rcheck_acquire(NULL, 0x5550u, "h20c"));
    (void)r2;
    JN_TEST_ASSERT(g_rcheck.slots[si].readers == 0xFFFFFFFEu);
    g_rcheck.slots[si].readers = 1u;
    __jn_borrow_guard_drop(&r1);
    /* 栈标签 */
    static uint32_t cnt = 0u;
    jn_borrow_guard_t sg = __jn_borrow_guard_from_stack(&cnt, &cnt);
    JN_TEST_ASSERT(cnt == 1u && (sg.unlock_token & 3u) == 0u);
    __jn_borrow_guard_drop(&sg);
    __jn_borrow_guard_drop(&sg);
    JN_TEST_ASSERT(cnt == 0u);
    cnt = 0xFFFFFFFEu;
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, (void)__jn_borrow_guard_from_stack(&cnt, &cnt));
    JN_TEST_ASSERT(cnt == 0xFFFFFFFEu);
    cnt = 0u;
    /* 索引上限：调低后到限致命 OOM，绝不截断（先清空槽池：上限约束的是槽池长度，空闲槽复用不受限） */
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_rcheck_set_caps_for_test(JN_HANDLE_BORROW_READ_MAX, 4u);
    jn_borrow_guard_t q[4];
    for (int i = 0; i < 4; i++) q[i] = __jn_rcheck_acquire(NULL, (uintptr_t)(0x9000u + i * 8), "h20q");
    JN_EXPECT_FATAL_FAULT(JN_FAULT_OUT_OF_MEMORY, (void)__jn_rcheck_acquire(NULL, 0xA000u, "h20q5"));
    for (int i = 0; i < 4; i++) __jn_borrow_guard_drop(&q[i]);
}

int main(void) {
    JN_RUN_TEST(h15_reader_cap_real);
    JN_RUN_TEST(h16_gen_saturation_real);
    JN_RUN_TEST(h17_reentrant_drop_open);
    JN_RUN_TEST(h18_destroying_protocol);
    JN_RUN_TEST(h18b_deferred_skipped_is_final);
    JN_RUN_TEST(h19_c15);
    JN_RUN_TEST(h20_rcheck);
    __jn_handle_and_rcheck_shutdown_for_test();
    return jn_test_finish("h_handle");
}
