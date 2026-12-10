#include "test_common.h"

_Static_assert(sizeof(jn_arena_ref_t) == 8 + sizeof(void*), "jn_arena_ref_t size");
_Static_assert(sizeof(jn_arena_slice_ref_t) == 8 + 2 * sizeof(void*), "jn_arena_slice_ref_t size");

static void test_rt06_arena_basic_borrows_and_intervals(void) {
    /* 负容量 -> BAD_LENGTH */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_arena_new(-1, "arena.jn:1:1"));

    jn_bump_arena_t a = __jn_arena_new(256, "arena.jn:2:1");
    jn_arena_ref_t r1 = __jn_arena_alloc_obj(&a, sizeof(int64_t), 8, "arena.jn:3:1");
    *(int64_t*)r1.obj = 42;
    JN_TEST_ASSERT(__jn_arena_ref_is_live(r1.idx, r1.gen));

    /* 分配切片：4 个 i64（32 字节） */
    jn_arena_slice_ref_t sl = __jn_arena_alloc_slice(&a, 4, sizeof(int64_t), 8, "arena.jn:4:1");
    JN_TEST_ASSERT_EQ_SIZE(sl.len, 4u);
    int64_t* elems = (int64_t*)sl.ptr;
    for (int i = 0; i < 4; i++) elems[i] = i + 10;

    uintptr_t lo0 = (uintptr_t)&elems[0];
    uintptr_t lo1 = (uintptr_t)&elems[1];
    uintptr_t lo2 = (uintptr_t)&elems[2];
    uintptr_t lo3 = (uintptr_t)&elems[3];
    uintptr_t lo4 = lo3 + sizeof(int64_t);

    /* 切片 [0, 2) 可写借用与相邻 [2, 4) 不冲突，与重叠 [1, 3) 冲突 */
    jn_arena_guard_t g_smut;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(sl.idx, sl.gen, lo0, lo2,
        JN_ARENA_GUARD_SLICE_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena.jn:5:1", NULL, NULL, &g_smut) == JN_ARENA_OK);

    jn_arena_guard_t g_adj;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(sl.idx, sl.gen, lo2, lo4,
        JN_ARENA_GUARD_SLICE_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena.jn:6:1", NULL, NULL, &g_adj) == JN_ARENA_OK);

    jn_arena_guard_t g_ov;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(sl.idx, sl.gen, lo1, lo3,
        JN_ARENA_GUARD_SLICE_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena.jn:7:1", NULL, NULL, &g_ov) == JN_ARENA_ERR_BORROWED);

    /* read_field 撞 active_slice_muts：@safe 抛 RUNTIME_BORROW_VIOLATION */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        (void)__jn_arena_check_read_field(sl.idx, sl.gen, lo1, lo2,
            JN_ARENA_TRACK_SAFE_DIRECT, "arena.jn:8:1", "arena.jn:8:1", "hot");
    });

    /* 超过内联数组容量（4 项）测试堆外扩与释放 */
    jn_arena_guard_t extra_reads[20];
    for (int i = 0; i < 20; i++) {
        JN_TEST_ASSERT(__jn_arena_enter_borrow(r1.idx, r1.gen, (uintptr_t)r1.obj, (uintptr_t)r1.obj + 8u,
            JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena.jn:9:1", NULL, NULL, &extra_reads[i]) == JN_ARENA_OK);
    }
    /* 有活跃读借用时单次写冲突 */
    JN_TEST_ASSERT(__jn_arena_check_write_single(r1.idx, r1.gen, (uintptr_t)r1.obj, (uintptr_t)r1.obj + 8u,
        JN_ARENA_TRACK_DEFAULT_ERR, "arena.jn:10:1", NULL, NULL) == JN_ARENA_ERR_BORROWED);

    for (int i = 19; i >= 0; i--) __jn_arena_exit_borrow(&extra_reads[i], "arena.jn:11:1");
    __jn_arena_exit_borrow(&g_adj, "arena.jn:12:1");
    __jn_arena_exit_borrow(&g_smut, "arena.jn:13:1");

    /* 全部借用退出后写入成功 */
    JN_TEST_ASSERT(__jn_arena_check_write_single(r1.idx, r1.gen, (uintptr_t)r1.obj, (uintptr_t)r1.obj + 8u,
        JN_ARENA_TRACK_DEFAULT_ERR, "arena.jn:14:1", NULL, NULL) == JN_ARENA_OK);

    /* 分配字符串触发多块扩容 */
    const uint8_t big_str[512] = { 'x' };
    jn_arena_slice_ref_t astr = __jn_arena_alloc_str(&a, big_str, sizeof(big_str), "arena.jn:15:1");
    JN_TEST_ASSERT_EQ_SIZE(astr.len, sizeof(big_str));
    JN_TEST_ASSERT(((const uint8_t*)astr.ptr)[0] == 'x');

    __jn_arena_drop(&a, "arena.jn:16:1");
    JN_TEST_ASSERT(!__jn_arena_ref_is_live(r1.idx, r1.gen));

    /* 销毁后 @safe 直访 -> ARENA_STALE_ACCESS */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_ARENA_STALE_ACCESS, {
        (void)__jn_arena_check_read_copy(r1.idx, r1.gen, (uintptr_t)r1.obj, (uintptr_t)r1.obj + 8u,
            JN_ARENA_TRACK_SAFE_DIRECT, "arena.jn:17:1", "arena.jn:17:1", "assume live");
    });

    __jn_arena_table_shutdown_for_test();
}

static void test_rt06_arena_pending_deferred_and_retirement(void) {
    /* 借用期销毁：置 pending = 1 延迟释放（覆盖撤回变异 M3） */
    jn_bump_arena_t a = __jn_arena_new(128, "arena_p.jn:1:1");
    jn_arena_ref_t r = __jn_arena_alloc_obj(&a, sizeof(int64_t), 8, "arena_p.jn:2:1");
    *(int64_t*)r.obj = 777;

    jn_arena_guard_t g;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(r.idx, r.gen, (uintptr_t)r.obj, (uintptr_t)r.obj + 8u,
        JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena_p.jn:3:1", NULL, NULL, &g) == JN_ARENA_OK);

    /* 销毁 Arena 不抛错，新访问立即按 gen 失配返回 Invalid，但旧借用仍可读有效内存 */
    __jn_arena_drop(&a, "arena_p.jn:4:1");
    JN_TEST_ASSERT(__jn_arena_entry_is_pending_for_test(r.idx));
    JN_TEST_ASSERT(__jn_arena_check_read_copy(r.idx, r.gen, (uintptr_t)r.obj, (uintptr_t)r.obj + 8u,
        JN_ARENA_TRACK_DEFAULT_ERR, "arena_p.jn:5:1", NULL, NULL) == JN_ARENA_ERR_INVALID);
    JN_TEST_ASSERT(*(int64_t*)r.obj == 777);

    /* 最后一个借用退出时补释块 */
    __jn_arena_exit_borrow(&g, "arena_p.jn:6:1");
    JN_TEST_ASSERT(!__jn_arena_entry_is_pending_for_test(r.idx));

    /* gen 饱和永久退役（设计卡 R1：先增后判）与 borrow_cap 溢出 */
    __jn_arena_set_caps_for_test(2u, 3u);
    jn_bump_arena_t a1 = __jn_arena_new(64, "arena_p.jn:7:1");
    uint32_t idx0 = a1.idx;
    /* 测试 borrow_cap = 3 溢出 */
    jn_arena_ref_t ro = __jn_arena_alloc_obj(&a1, 8, 8, "arena_p.jn:8:1");
    jn_arena_guard_t gs[3];
    for (int i = 0; i < 3; i++) {
        JN_TEST_ASSERT(__jn_arena_enter_borrow(ro.idx, ro.gen, (uintptr_t)ro.obj, (uintptr_t)ro.obj + 8u,
            JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena_p.jn:9:1", NULL, NULL, &gs[i]) == JN_ARENA_OK);
    }
    jn_arena_guard_t g_over;
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, {
        (void)__jn_arena_enter_borrow(ro.idx, ro.gen, (uintptr_t)ro.obj, (uintptr_t)ro.obj + 8u,
            JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena_p.jn:10:1", NULL, NULL, &g_over);
    });
    for (int i = 2; i >= 0; i--) __jn_arena_exit_borrow(&gs[i], "arena_p.jn:11:1");

    /* a1 gen 原本为 1（复用了上面的 idx0），drop 后 gen=2 == gen_cap 应永久退役 */
    __jn_arena_drop(&a1, "arena_p.jn:12:1");
    JN_TEST_ASSERT(__jn_arena_entry_is_retired_for_test(idx0));
    jn_bump_arena_t a2 = __jn_arena_new(64, "arena_p.jn:13:1");
    JN_TEST_ASSERT(a2.idx != idx0);
    __jn_arena_drop(&a2, "arena_p.jn:14:1");

    __jn_arena_table_shutdown_for_test();
}

static void test_rt06_arena_zero_size_identity_and_borrow(void) {
    /* P-01 §3.1 + 方案 A：Arena 内零尺寸单对象与非空零尺寸元素切片最小步进 1B，与 jrt 身份及借用冲突零分叉 */
    jn_bump_arena_t a = __jn_arena_new(64, "arena_zst.jn:1:1");

    jn_arena_ref_t z1 = __jn_arena_alloc_obj(&a, 0u, 1u, "arena_zst.jn:2:1");
    jn_arena_ref_t z2 = __jn_arena_alloc_obj(&a, 0u, 1u, "arena_zst.jn:3:1");
    JN_TEST_ASSERT(z1.obj != NULL && z2.obj != NULL);
    JN_TEST_ASSERT(z1.obj != z2.obj);
    JN_TEST_ASSERT(__jn_arena_ref_eq(z1, z1));
    JN_TEST_ASSERT(!__jn_arena_ref_eq(z1, z2));

    uintptr_t p1 = (uintptr_t)z1.obj;
    uintptr_t p2 = (uintptr_t)z2.obj;

    /* 同一零尺寸对象：传入 [p1, p1) 或 [p1, p1 + 1) 的 OBJ_MUT 均须归一化为 1B 区间并拦截二次写/读 */
    jn_arena_guard_t gm1, gm1_dup, gr1, gm2;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(z1.idx, z1.gen, p1, p1,
        JN_ARENA_GUARD_OBJ_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:4:1", NULL, NULL, &gm1) == JN_ARENA_OK);
    JN_TEST_ASSERT(__jn_arena_enter_borrow(z1.idx, z1.gen, p1, p1,
        JN_ARENA_GUARD_OBJ_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:5:1", NULL, NULL, &gm1_dup) == JN_ARENA_ERR_BORROWED);
    JN_TEST_ASSERT(!gm1_dup.active);
    JN_TEST_ASSERT(__jn_arena_enter_borrow(z1.idx, z1.gen, p1, p1 + 1u,
        JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:6:1", NULL, NULL, &gr1) == JN_ARENA_ERR_BORROWED);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        (void)__jn_arena_enter_borrow(z1.idx, z1.gen, p1, p1,
            JN_ARENA_GUARD_OBJ_MUT, JN_ARENA_TRACK_SAFE_DIRECT, "arena_zst.jn:7:1", "arena_zst.jn:7:1", "zst_safe", &gm1_dup);
    });
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        (void)__jn_arena_check_write_single(z1.idx, z1.gen, p1, p1 + 1u,
            JN_ARENA_TRACK_SAFE_DIRECT, "arena_zst.jn:8:1", "arena_zst.jn:8:1", "zst_write");
    });

    /* 不同零尺寸对象 z2 并发 OBJ_MUT 不冲突 */
    JN_TEST_ASSERT(__jn_arena_enter_borrow(z2.idx, z2.gen, p2, p2,
        JN_ARENA_GUARD_OBJ_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:9:1", NULL, NULL, &gm2) == JN_ARENA_OK);

    __jn_arena_exit_borrow(&gm2, "arena_zst.jn:10:1");
    __jn_arena_exit_borrow(&gm1, "arena_zst.jn:11:1");

    /* 退出后重新只读/单次写均放行 */
    JN_TEST_ASSERT(__jn_arena_check_write_single(z1.idx, z1.gen, p1, p1 + 1u,
        JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:12:1", NULL, NULL) == JN_ARENA_OK);

    /* 非空零尺寸元素切片（count=4, elem_size=0）：按 1B 步长分配 4 字节，与 jrt 槽位冲突语义一致 */
    jn_arena_slice_ref_t zsl1 = __jn_arena_alloc_slice(&a, 4, 0u, 1u, "arena_zst.jn:13:1");
    jn_arena_slice_ref_t zsl2 = __jn_arena_alloc_slice(&a, 4, 0u, 1u, "arena_zst.jn:14:1");
    JN_TEST_ASSERT_EQ_SIZE(zsl1.len, 4u);
    JN_TEST_ASSERT(zsl1.ptr != zsl2.ptr);
    uintptr_t zlo = (uintptr_t)zsl1.ptr;
    jn_arena_guard_t g_zsm, g_zs_adj, g_zs_ov;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(zsl1.idx, zsl1.gen, zlo, zlo + 2u,
        JN_ARENA_GUARD_SLICE_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:15:1", NULL, NULL, &g_zsm) == JN_ARENA_OK);
    JN_TEST_ASSERT(__jn_arena_enter_borrow(zsl1.idx, zsl1.gen, zlo + 2u, zlo + 4u,
        JN_ARENA_GUARD_SLICE_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:16:1", NULL, NULL, &g_zs_adj) == JN_ARENA_OK);
    JN_TEST_ASSERT(__jn_arena_enter_borrow(zsl1.idx, zsl1.gen, zlo + 1u, zlo + 2u,
        JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:17:1", NULL, NULL, &g_zs_ov) == JN_ARENA_ERR_BORROWED);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        (void)__jn_arena_check_read_field(zsl1.idx, zsl1.gen, zlo + 1u, zlo + 2u,
            JN_ARENA_TRACK_SAFE_DIRECT, "arena_zst.jn:18:1", "arena_zst.jn:18:1", "zst_elem");
    });
    __jn_arena_exit_borrow(&g_zs_adj, "arena_zst.jn:19:1");
    __jn_arena_exit_borrow(&g_zsm, "arena_zst.jn:20:1");

    /* 空切片（count=0）与空串（len=0）维持 R11 §6.6：不分配块内存、空区间永不冲突 */
    jn_arena_slice_ref_t empty_sl = __jn_arena_alloc_slice(&a, 0, 8u, 8u, "arena_zst.jn:21:1");
    jn_arena_slice_ref_t empty_str = __jn_arena_alloc_str(&a, NULL, 0u, "arena_zst.jn:22:1");
    JN_TEST_ASSERT_EQ_SIZE(empty_sl.len, 0u);
    JN_TEST_ASSERT_EQ_SIZE(empty_str.len, 0u);
    jn_arena_guard_t g_es1, g_es2;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(empty_sl.idx, empty_sl.gen, (uintptr_t)empty_sl.ptr, (uintptr_t)empty_sl.ptr,
        JN_ARENA_GUARD_SLICE_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:23:1", NULL, NULL, &g_es1) == JN_ARENA_OK);
    JN_TEST_ASSERT(__jn_arena_enter_borrow(empty_sl.idx, empty_sl.gen, (uintptr_t)empty_sl.ptr, (uintptr_t)empty_sl.ptr,
        JN_ARENA_GUARD_SLICE_MUT, JN_ARENA_TRACK_DEFAULT_ERR, "arena_zst.jn:24:1", NULL, NULL, &g_es2) == JN_ARENA_OK);
    __jn_arena_exit_borrow(&g_es2, "arena_zst.jn:25:1");
    __jn_arena_exit_borrow(&g_es1, "arena_zst.jn:26:1");

    __jn_arena_drop(&a, "arena_zst.jn:27:1");
    /* 销毁后 C15 规范化：两失效胖指针判等为 true */
    JN_TEST_ASSERT(__jn_arena_ref_eq(z1, z2));

    __jn_arena_table_shutdown_for_test();
}

int main(void) {
    JN_RUN_TEST(test_rt06_arena_basic_borrows_and_intervals);
    JN_RUN_TEST(test_rt06_arena_pending_deferred_and_retirement);
    JN_RUN_TEST(test_rt06_arena_zero_size_identity_and_borrow);
    return jn_test_finish("test_rt_arena");
}
