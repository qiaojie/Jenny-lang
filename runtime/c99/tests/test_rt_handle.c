#include "test_common.h"

_Static_assert(sizeof(jn_handle_t) == 8, "jn_handle_t size");
_Static_assert(_Alignof(jn_handle_t) == 4, "jn_handle_t align");
_Static_assert(sizeof(jn_borrow_guard_t) == 2 * sizeof(void*), "jn_borrow_guard_t size");

static int g_drop_count = 0;
static int g_last_dropped_val = 0;

static void sample_drop(void* p) {
    g_drop_count++;
    g_last_dropped_val = *(int*)p;
}

static void test_rt07_handle_lifecycle_deferred_and_c15(void) {
    g_drop_count = 0;
    g_last_dropped_val = 0;

    void* obj_ptr = NULL;
    jn_handle_t owner = __jn_handle_new(sizeof(int), _Alignof(int), 101u, sample_drop, &obj_ptr, "h.jn:1:1");
    *(int*)obj_ptr = 1234;
    jn_handle_t weak = __jn_handle_weak(owner);
    jn_handle_t weak2 = __jn_handle_weak(owner);

    JN_TEST_ASSERT(__jn_handle_eq_weak(&weak, &weak2, 101u));
    JN_TEST_ASSERT(!__jn_handle_is_borrowed(&owner, false, 101u));

    /* 读共享 + 写冲突 */
    jn_borrow_guard_t g1, g2, gw;
    JN_TEST_ASSERT(__jn_handle_get(&weak, true, 101u, &g1, "h.jn:2:1") == JN_HANDLE_OK);
    JN_TEST_ASSERT(__jn_handle_get(&owner, false, 101u, &g2, "h.jn:3:1") == JN_HANDLE_OK);
    JN_TEST_ASSERT(*(int*)g1.ptr == 1234);
    JN_TEST_ASSERT(__jn_handle_is_borrowed(&weak, true, 101u));
    JN_TEST_ASSERT(__jn_handle_get_mut(&weak, true, 101u, &gw, "h.jn:4:1") == JN_HANDLE_ERR_BORROWED);

    /* 主柄在活 guard 期间析构 -> Deferred + 轻微事件（覆盖撤回变异 M4） */
    size_t minor_before = __jn_current_domain()->minor_count;
    __jn_handle_drop_owner(owner, "h.jn:5:1");
    JN_TEST_ASSERT(g_drop_count == 0);
    JN_TEST_ASSERT(__jn_handle_entry_is_deferred_for_test(owner.idx));
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor_before + 1u);

    /* 存量弱柄观测立即 C15 规范化为 null 并返回 Invalid */
    jn_borrow_guard_t g_bad;
    JN_TEST_ASSERT(__jn_handle_get(&weak, true, 101u, &g_bad, "h.jn:6:1") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(weak.idx == JN_IDX_NONE);
    jn_handle_t null_h = JN_HANDLE_NULL;
    JN_TEST_ASSERT(__jn_handle_eq_weak(&weak2, &null_h, 101u));
    JN_TEST_ASSERT(weak2.idx == JN_IDX_NONE);

    /* 归还第一个 guard 不析构，归还最后一个 guard 同步恰好析构一次 */
    __jn_borrow_guard_drop(&g1);
    JN_TEST_ASSERT(g_drop_count == 0);
    JN_TEST_ASSERT(*(int*)g2.ptr == 1234);
    __jn_borrow_guard_drop(&g2);
    JN_TEST_ASSERT(g_drop_count == 1);
    JN_TEST_ASSERT(g_last_dropped_val == 1234);

    /* 跨类型槽位复用 type_id 校验 */
    void* p2 = NULL;
    jn_handle_t o2 = __jn_handle_new(sizeof(int), _Alignof(int), 202u, NULL, &p2, "h.jn:7:1");
    *(int*)p2 = 99;
    jn_handle_t w_wrong_ty = __jn_handle_weak(o2);
    JN_TEST_ASSERT(__jn_handle_get(&w_wrong_ty, true, 101u, &g_bad, "h.jn:8:1") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(w_wrong_ty.idx == JN_IDX_NONE);

    /* 写守卫 */
    JN_TEST_ASSERT(__jn_handle_get_mut(&o2, false, 202u, &gw, "h.jn:9:1") == JN_HANDLE_OK);
    *(int*)gw.ptr = 555;
    JN_TEST_ASSERT(__jn_handle_get(&o2, false, 202u, &g_bad, "h.jn:10:1") == JN_HANDLE_ERR_BORROWED);
    __jn_borrow_guard_drop(&gw);
    __jn_handle_drop_owner(o2, "h.jn:11:1");

    __jn_handle_and_rcheck_shutdown_for_test();
}

static void drop_that_tries_new_handle(void* p) {
    (void)p;
    void* out = NULL;
    (void)__jn_handle_new(sizeof(int), _Alignof(int), 303u, NULL, &out, "h_d.jn:1:1");
}

static void test_rt07_handle_caps_destroying_and_drained(void) {
    /* 测试 borrow_read_cap 溢出、gen_cap 饱和退役与 FC-15 索引上限 */
    __jn_handle_set_caps_for_test(2u, 2u, 3u);
    void* p0 = NULL;
    jn_handle_t h0 = __jn_handle_new(sizeof(int), _Alignof(int), 1u, NULL, &p0, "hc.jn:1:1");
    jn_borrow_guard_t g1, g2, g3;
    JN_TEST_ASSERT(__jn_handle_get(&h0, false, 1u, &g1, "hc.jn:2:1") == JN_HANDLE_OK);
    JN_TEST_ASSERT(__jn_handle_get(&h0, false, 1u, &g2, "hc.jn:3:1") == JN_HANDLE_OK);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, {
        (void)__jn_handle_get(&h0, false, 1u, &g3, "hc.jn:4:1");
    });
    __jn_borrow_guard_drop(&g2);
    __jn_borrow_guard_drop(&g1);
    uint32_t idx0 = h0.idx;
    __jn_handle_drop_owner(h0, "hc.jn:5:1");

    /* 复用一次后再析构 -> gen 达 2 永久退役 */
    jn_handle_t h1 = __jn_handle_new(sizeof(int), _Alignof(int), 1u, NULL, &p0, "hc.jn:6:1");
    JN_TEST_ASSERT(h1.idx == idx0);
    __jn_handle_drop_owner(h1, "hc.jn:7:1");
    JN_TEST_ASSERT(__jn_handle_entry_is_retired_for_test(idx0));

    /* FC-15 索引上限（cap=3，已有 1 个退役槽，再建 2 个后第 3 个应报致命 OUT_OF_MEMORY 绝不截断） */
    jn_handle_t ha = __jn_handle_new(sizeof(int), _Alignof(int), 1u, NULL, &p0, "hc.jn:8:1");
    jn_handle_t hb = __jn_handle_new(sizeof(int), _Alignof(int), 1u, NULL, &p0, "hc.jn:9:1");
    JN_EXPECT_FATAL_FAULT(JN_FAULT_OUT_OF_MEMORY, {
        (void)__jn_handle_new(sizeof(int), _Alignof(int), 1u, NULL, &p0, "hc.jn:10:1");
    });
    __jn_handle_drop_owner(hb, "hc.jn:11:1");
    __jn_handle_drop_owner(ha, "hc.jn:12:1");
    __jn_handle_and_rcheck_shutdown_for_test();

    /* Destroying 期间 new handle -> 致命 HANDLE_POOL_DESTROYING；Drained 后操作返回 Invalid */
    void* pd = NULL;
    jn_handle_t hd = __jn_handle_new(sizeof(int), _Alignof(int), 9u, drop_that_tries_new_handle, &pd, "hd.jn:1:1");
    jn_handle_t wd = __jn_handle_weak(hd);
    JN_EXPECT_FATAL_FAULT(JN_FAULT_HANDLE_POOL_DESTROYING, {
        __jn_handle_table_destroy("hd.jn:2:1");
    });
    /* 正常 Destroying -> Drained */
    __jn_handle_and_rcheck_shutdown_for_test();
    g_drop_count = 0;
    jn_handle_t h_ok = __jn_handle_new(sizeof(int), _Alignof(int), 10u, sample_drop, &pd, "hd.jn:3:1");
    *(int*)pd = 88;
    wd = __jn_handle_weak(h_ok);
    __jn_handle_table_destroy("hd.jn:4:1");
    JN_TEST_ASSERT(g_drop_count == 1);
    jn_borrow_guard_t gx;
    JN_TEST_ASSERT(__jn_handle_get(&wd, true, 10u, &gx, "hd.jn:5:1") == JN_HANDLE_ERR_INVALID);
    jn_handle_t w_other = { 999u, 7u };
    JN_TEST_ASSERT(__jn_handle_eq_weak(&wd, &w_other, 10u));
    __jn_handle_table_release_meta();
    __jn_handle_and_rcheck_shutdown_for_test();
}

static void test_rt07_stack_guard_and_rcheck_rehash(void) {
    /* 0b00 栈槽通道守卫 */
    int local_val = 7;
    uint32_t stack_cnt = 0;
    jn_borrow_guard_t sg = __jn_borrow_guard_from_stack(&local_val, &stack_cnt);
    JN_TEST_ASSERT(stack_cnt == 1u);
    JN_TEST_ASSERT(*(int*)sg.ptr == 7);
    __jn_borrow_guard_drop(&sg);
    JN_TEST_ASSERT(stack_cnt == 0u);
    __jn_borrow_guard_drop(&sg); /* 幂等 */
    JN_TEST_ASSERT(stack_cnt == 0u);

    /* 0b01 rcheck 稀疏侧表：插入 64 个不同根触发多次 Rehash，旧 slot_idx 解锁不受影响 */
    int roots[64];
    jn_borrow_guard_t guards[64];
    for (int i = 0; i < 64; i++) {
        roots[i] = i;
        guards[i] = __jn_rcheck_acquire(&roots[i], (uintptr_t)&roots[i], "rc.jn:1:1");
    }
    JN_TEST_ASSERT(__jn_rcheck_active_entries() == 64u);
    JN_TEST_ASSERT(__jn_rcheck_bucket_cap_for_test() >= 128u);

    /* 对活跃根执行写检查点 -> RUNTIME_BORROW_VIOLATION */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        __jn_rcheck_assert_unborrowed((uintptr_t)&roots[0], "rc.jn:2:1");
    });

    /* 同根多读者与读者溢出 */
    __jn_rcheck_set_caps_for_test(2u, 1024u);
    jn_borrow_guard_t dup = __jn_rcheck_acquire(&roots[0], (uintptr_t)&roots[0], "rc.jn:3:1");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, {
        (void)__jn_rcheck_acquire(&roots[0], (uintptr_t)&roots[0], "rc.jn:4:1");
    });
    __jn_borrow_guard_drop(&dup);

    /* 乱序解锁全部 64 个守卫，active_entries 应精确归零 */
    for (int i = 0; i < 64; i += 2) __jn_borrow_guard_drop(&guards[i]);
    for (int i = 1; i < 64; i += 2) __jn_borrow_guard_drop(&guards[i]);
    JN_TEST_ASSERT(__jn_rcheck_active_entries() == 0u);

    /* 归零后快路径通过 */
    __jn_rcheck_assert_unborrowed((uintptr_t)&roots[0], "rc.jn:5:1");

    /* FC-15 槽池索引上限（先清空前序 64 个空闲槽池，再从 0 测 slot_len 触顶） */
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_rcheck_set_caps_for_test(JN_HANDLE_BORROW_READ_MAX, 2u);
    int rA = 1, rB = 2, rC = 3;
    jn_borrow_guard_t gA = __jn_rcheck_acquire(&rA, (uintptr_t)&rA, "rc.jn:6:1");
    jn_borrow_guard_t gB = __jn_rcheck_acquire(&rB, (uintptr_t)&rB, "rc.jn:7:1");
    JN_EXPECT_FATAL_FAULT(JN_FAULT_OUT_OF_MEMORY, {
        (void)__jn_rcheck_acquire(&rC, (uintptr_t)&rC, "rc.jn:8:1");
    });
    __jn_borrow_guard_drop(&gB);
    __jn_borrow_guard_drop(&gA);

    __jn_handle_and_rcheck_shutdown_for_test();
}

static void test_rt07_destroying_deferred_and_live_guard_protocol(void) {
    /* R12 §2.2.1 协议锁 (a)：主柄析构时有活 guard 转 Deferred -> __jn_handle_table_destroy 跳过
     * -> 轻微事件计数 +1、gen 不重复递增 -> 归还 guard 后不得触发析构（覆盖撤回变异 W3） */
    g_drop_count = 0;
    g_last_dropped_val = 0;

    void* p_def = NULL;
    jn_handle_t h_def = __jn_handle_new(sizeof(int), _Alignof(int), 401u, sample_drop, &p_def, "hd2.jn:1:1");
    *(int*)p_def = 4010;
    uint32_t gen_def_init = h_def.gen;
    jn_borrow_guard_t g_def;
    JN_TEST_ASSERT(__jn_handle_get(&h_def, false, 401u, &g_def, "hd2.jn:2:1") == JN_HANDLE_OK);

    size_t minor0 = __jn_current_domain()->minor_count;
    __jn_handle_drop_owner(h_def, "hd2.jn:3:1");
    JN_TEST_ASSERT(g_drop_count == 0);
    JN_TEST_ASSERT(__jn_handle_entry_is_deferred_for_test(h_def.idx));
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor0 + 1u);
    uint32_t gen_def_after_drop = __jn_handle_entry_gen_for_test(h_def.idx);
    JN_TEST_ASSERT(gen_def_after_drop == gen_def_init + 1u);

    /* 同表再建一 Live 表项带活 guard，测试协议锁 (b) */
    void* p_live = NULL;
    jn_handle_t h_live = __jn_handle_new(sizeof(int), _Alignof(int), 402u, sample_drop, &p_live, "hd2.jn:4:1");
    *(int*)p_live = 4020;
    uint32_t gen_live_init = h_live.gen;
    jn_handle_t w_live = __jn_handle_weak(h_live);
    jn_borrow_guard_t g_live;
    JN_TEST_ASSERT(__jn_handle_get_mut(&h_live, false, 402u, &g_live, "hd2.jn:5:1") == JN_HANDLE_OK);

    /* 执行域销毁：Deferred 与带活 guard 的 Live 表项均须被防御跳过 */
    size_t minor_before_destroy = __jn_current_domain()->minor_count;
    __jn_handle_table_destroy("hd2.jn:6:1");
    JN_TEST_ASSERT(g_drop_count == 0);
    /* Deferred 与 Live 各跳过一次，轻微事件共 +2 */
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor_before_destroy + 2u);
    /* Deferred 的 gen 不得重复递增；Live 的 gen 推进一次 */
    JN_TEST_ASSERT(__jn_handle_entry_gen_for_test(h_def.idx) == gen_def_after_drop);
    JN_TEST_ASSERT(__jn_handle_entry_gen_for_test(h_live.idx) == gen_live_init + 1u);

    /* Drained 后 get 返回 Invalid 且弱柄按 C15 规范化为 null */
    jn_borrow_guard_t g_bad;
    JN_TEST_ASSERT(__jn_handle_get(&w_live, true, 402u, &g_bad, "hd2.jn:7:1") == JN_HANDLE_ERR_INVALID);
    JN_TEST_ASSERT(w_live.idx == JN_IDX_NONE);
    JN_TEST_ASSERT(__jn_handle_get(&h_live, false, 402u, &g_bad, "hd2.jn:8:1") == JN_HANDLE_ERR_INVALID);

    /* 归还两个活 guard：表已非 Open，均只减计数，绝不触发析构 */
    __jn_borrow_guard_drop(&g_def);
    JN_TEST_ASSERT(g_drop_count == 0);
    __jn_borrow_guard_drop(&g_live);
    JN_TEST_ASSERT(g_drop_count == 0);

    /* 仅测单表 Deferred 单独跳过时轻微事件精确 +1 */
    __jn_handle_and_rcheck_shutdown_for_test();
    void* p_solo = NULL;
    jn_handle_t h_solo = __jn_handle_new(sizeof(int), _Alignof(int), 403u, sample_drop, &p_solo, "hd2.jn:9:1");
    *(int*)p_solo = 4030;
    uint32_t gen_solo_init = h_solo.gen;
    jn_borrow_guard_t g_solo;
    JN_TEST_ASSERT(__jn_handle_get(&h_solo, false, 403u, &g_solo, "hd2.jn:10:1") == JN_HANDLE_OK);
    __jn_handle_drop_owner(h_solo, "hd2.jn:11:1");
    uint32_t gen_solo_after_drop = __jn_handle_entry_gen_for_test(h_solo.idx);
    JN_TEST_ASSERT(gen_solo_after_drop == gen_solo_init + 1u);
    size_t minor_solo = __jn_current_domain()->minor_count;
    __jn_handle_table_destroy("hd2.jn:12:1");
    JN_TEST_ASSERT(__jn_current_domain()->minor_count == minor_solo + 1u);
    JN_TEST_ASSERT(__jn_handle_entry_gen_for_test(h_solo.idx) == gen_solo_after_drop);
    __jn_borrow_guard_drop(&g_solo);
    JN_TEST_ASSERT(g_drop_count == 0);

    __jn_handle_and_rcheck_shutdown_for_test();
}

static void test_rt07_strict_handles_regression(void) {
    /* 核对补充 3：确认 __jn_fault_minor 委托 __jn_fault_minor_record 后 strict_handles 行为保持不变 */
    __jn_rt_core_reset_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_current_domain()->strict_handles = true;

    void* p = NULL;
    jn_handle_t h = __jn_handle_new(sizeof(int), _Alignof(int), 450u, sample_drop, &p, "strict_h.jn:1:1");
    *(int*)p = 450;
    jn_borrow_guard_t g;
    JN_TEST_ASSERT(__jn_handle_get(&h, false, 450u, &g, "strict_h.jn:2:1") == JN_HANDLE_OK);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD, {
        __jn_handle_drop_owner(h, "strict_h.jn:3:1");
    });
    __jn_borrow_guard_drop(&g);
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_rt_core_reset_for_test();
}

static void test_rt07_handle_table_reopen_protocol(void) {
    __jn_rt_core_reset_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();

    /* 未 Drained 直接 reopen 必须触发 fatal */
    JN_EXPECT_FATAL_FAULT(JN_FAULT_CONTRACT_VIOLATION, {
        __jn_handle_table_reopen("reopen_h.jn:1:1");
    });

    /* 第一轮分配 -> 拆除 -> reopen -> 第二轮再分配 -> 再拆除 */
    void* p1 = NULL;
    jn_handle_t h1 = __jn_handle_new(sizeof(int), _Alignof(int), 501u, sample_drop, &p1, "reopen_h.jn:2:1");
    *(int*)p1 = 111;
    int rroot = 42;
    jn_borrow_guard_t rg = __jn_rcheck_acquire(&rroot, (uintptr_t)&rroot, "reopen_h.jn:3:1");
    __jn_borrow_guard_drop(&rg);
    __jn_handle_drop_owner(h1, "reopen_h.jn:4:1");
    __jn_handle_table_destroy("reopen_h.jn:5:1");
    __jn_handle_table_release_meta();

    __jn_handle_table_reopen("reopen_h.jn:6:1");
    __jn_domain_reset_for_next_test(false, false);

    void* p2 = NULL;
    jn_handle_t h2 = __jn_handle_new(sizeof(int), _Alignof(int), 501u, sample_drop, &p2, "reopen_h.jn:7:1");
    *(int*)p2 = 222;
    jn_borrow_guard_t g2;
    JN_TEST_ASSERT(__jn_handle_get(&h2, false, 501u, &g2, "reopen_h.jn:8:1") == JN_HANDLE_OK);
    JN_TEST_ASSERT(*(int*)g2.ptr == 222);
    __jn_borrow_guard_drop(&g2);
    __jn_handle_drop_owner(h2, "reopen_h.jn:9:1");
    __jn_handle_table_destroy("reopen_h.jn:10:1");
    __jn_handle_table_release_meta();
    __jn_handle_table_reopen("reopen_h.jn:11:1");
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_rt_core_reset_for_test();
}

int main(void) {
    JN_RUN_TEST(test_rt07_handle_lifecycle_deferred_and_c15);
    JN_RUN_TEST(test_rt07_handle_caps_destroying_and_drained);
    JN_RUN_TEST(test_rt07_stack_guard_and_rcheck_rehash);
    JN_RUN_TEST(test_rt07_destroying_deferred_and_live_guard_protocol);
    JN_RUN_TEST(test_rt07_strict_handles_regression);
    JN_RUN_TEST(test_rt07_handle_table_reopen_protocol);
    return jn_test_finish("test_rt_handle");
}
