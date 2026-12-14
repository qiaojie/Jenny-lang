/* 验收线留出探针 H09–H14（RT-06 Arena）：白盒 #include rt_arena.c 直接改 gen/borrow 触达真实上限。 */
#include "../../../runtime/c99/rt_arena.c"
#include "test_common.h"

#define D JN_ARENA_TRACK_DEFAULT_ERR
#define S JN_ARENA_TRACK_SAFE_DIRECT

static jn_arena_entry_t* ent(uint32_t idx) { return atab_get(idx); }

/* H09：字节区间相邻/重叠边界、四表矩阵、内联→堆外扩、非 LIFO 退出 */
static void h09_interval_matrix(void) {
    jn_bump_arena_t a = __jn_arena_new(0, "h09");
    jn_arena_slice_ref_t s = __jn_arena_alloc_slice(&a, 100, 4u, 4u, "h09s");
    uintptr_t lo = (uintptr_t)s.ptr, mid = lo + 200u, hi = lo + 400u;
    jn_arena_guard_t gm, gr, gx;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(a.idx, a.gen, lo, mid, JN_ARENA_GUARD_SLICE_MUT, D, "h09", NULL, NULL, &gm) == JN_ARENA_OK);
    /* 相邻 [mid,hi) 读：不冲突 */
    JN_TEST_ASSERT(__jn_arena_enter_borrow(a.idx, a.gen, mid, hi, JN_ARENA_GUARD_SLICE_READ, D, "h09", NULL, NULL, &gr) == JN_ARENA_OK);
    /* 重叠 1 字节 [mid-1, hi)：读遇 slice_mut 冲突 */
    JN_TEST_ASSERT(__jn_arena_enter_borrow(a.idx, a.gen, mid - 1u, hi, JN_ARENA_GUARD_SLICE_READ, D, "h09", NULL, NULL, &gx) == JN_ARENA_ERR_BORROWED);
    JN_TEST_ASSERT(!gx.active);
    /* 字段读：落在 slice_mut 内冲突，落在外不冲突；落在 slice_read 内不冲突 */
    JN_TEST_ASSERT(__jn_arena_check_read_field(a.idx, a.gen, lo + 4u, lo + 8u, D, "h09", NULL, NULL) == JN_ARENA_ERR_BORROWED);
    JN_TEST_ASSERT(__jn_arena_check_read_field(a.idx, a.gen, mid, mid + 4u, D, "h09", NULL, NULL) == JN_ARENA_OK);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION,
        (void)__jn_arena_check_read_field(a.idx, a.gen, mid - 4u, mid, S, "h09", "h09.jn:1", "r"));
    /* 写检查点：与 slice_read 重叠冲突（反向求交） */
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, hi - 4u, hi, D, "h09", NULL, NULL) == JN_ARENA_ERR_BORROWED);
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, hi, hi + 4u, D, "h09", NULL, NULL) == JN_ARENA_OK);
    /* 包含关系：大区间 mut 撞内部小 read（双向） */
    JN_TEST_ASSERT(__jn_arena_enter_borrow(a.idx, a.gen, lo - 0u, hi + 0u, JN_ARENA_GUARD_SLICE_MUT, D, "h09", NULL, NULL, &gx) == JN_ARENA_ERR_BORROWED);
    /* 空区间不与任何区间求交 */
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, lo + 8u, lo + 8u, D, "h09", NULL, NULL) == JN_ARENA_OK);
    uint32_t kr = ent(a.idx)->borrow;
    JN_TEST_ASSERT(kr == 2u);
    __jn_arena_exit_borrow(&gm, "h09");
    __jn_arena_exit_borrow(&gr, "h09");
    __jn_arena_exit_borrow(&gr, "h09"); /* 二次退出幂等 */
    JN_TEST_ASSERT(ent(a.idx)->borrow == 0u);
    /* 40 个读守卫越过 16 内联 → 堆外扩；乱序退出 */
    static jn_arena_guard_t rs[40];
    for (int i = 0; i < 40; i++) {
        JN_TEST_ASSERT(__jn_arena_enter_borrow(a.idx, a.gen, lo + (uintptr_t)i * 4u, lo + (uintptr_t)i * 4u + 4u,
                                               JN_ARENA_GUARD_OBJ_READ, D, "h09r", NULL, NULL, &rs[i]) == JN_ARENA_OK);
    }
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, lo + 39u * 4u, lo + 40u * 4u, D, "h09", NULL, NULL) == JN_ARENA_ERR_BORROWED);
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, lo + 40u * 4u, lo + 41u * 4u, D, "h09", NULL, NULL) == JN_ARENA_OK);
    for (int i = 0; i < 40; i += 2) __jn_arena_exit_borrow(&rs[i], "h09r");
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, lo, lo + 4u, D, "h09", NULL, NULL) == JN_ARENA_OK);
    JN_TEST_ASSERT(__jn_arena_check_write_single(a.idx, a.gen, lo + 4u, lo + 8u, D, "h09", NULL, NULL) == JN_ARENA_ERR_BORROWED);
    for (int i = 39; i >= 1; i -= 2) __jn_arena_exit_borrow(&rs[i], "h09r");
    JN_TEST_ASSERT(ent(a.idx)->borrow == 0u);
    __jn_arena_drop(&a, "h09");
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 2u); /* 仅剩全局表段页 + freelist（由 shutdown 回收） */
}

/* H10：借用期销毁 → pending 延迟释放；三轨分流；pending 期间槽位不被复用 */
static void h10_pending_and_tracks(void) {
    jn_bump_arena_t a = __jn_arena_new(64, "h10");
    jn_arena_ref_t r = __jn_arena_alloc_obj(&a, 16u, 8u, "h10o");
    uint32_t idx0 = a.idx, gen0 = a.gen;
    jn_arena_guard_t g;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(r.idx, r.gen, (uintptr_t)r.obj, (uintptr_t)r.obj + 16u, JN_ARENA_GUARD_OBJ_READ, D, "h10", NULL, NULL, &g) == JN_ARENA_OK);
    memset(r.obj, 0x5A, 16u);
    __jn_arena_drop(&a, "h10");
    JN_TEST_ASSERT(ent(idx0)->state == JN_ARENA_STATE_PENDING && ent(idx0)->pending == 1u);
    JN_TEST_ASSERT(((uint8_t*)r.obj)[15] == 0x5Au); /* 守卫存活期间对象内存仍有效（ASan 档可见） */
    JN_TEST_ASSERT(__jn_arena_check_read_copy(r.idx, r.gen, (uintptr_t)r.obj, (uintptr_t)r.obj + 16u, D, "h10", NULL, NULL) == JN_ARENA_ERR_INVALID);
    JN_TEST_ASSERT(!__jn_arena_ref_is_live(r.idx, r.gen));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_ARENA_STALE_ACCESS,
        (void)__jn_arena_check_read_field(r.idx, r.gen, 0u, 8u, S, "h10", "h10.jn:2", "x"));
    jn_bump_arena_t b = __jn_arena_new(0, "h10b");
    JN_TEST_ASSERT(b.idx != idx0);
    __jn_arena_exit_borrow(&g, "h10");
    JN_TEST_ASSERT(ent(idx0)->state == JN_ARENA_STATE_FREE && ent(idx0)->pending == 0u && ent(idx0)->pending_head == NULL);
    jn_bump_arena_t c = __jn_arena_new(0, "h10c");
    JN_TEST_ASSERT(c.idx == idx0 && c.gen == gen0 + 1u);
    JN_TEST_ASSERT(!__jn_arena_ref_is_live(r.idx, r.gen));
    JN_TEST_ASSERT(__jn_arena_check_read_copy(r.idx, r.gen, 0u, 8u, D, "h10", NULL, NULL) == JN_ARENA_ERR_INVALID);
    /* 跨域：owner_domain 不符视为陈旧 */
    ent(c.idx)->owner_domain = 99u;
    JN_TEST_ASSERT(!__jn_arena_ref_is_live(c.idx, c.gen));
    JN_TEST_ASSERT(__jn_arena_check_read_copy(c.idx, c.gen, 0u, 8u, D, "h10", NULL, NULL) == JN_ARENA_ERR_INVALID);
    ent(c.idx)->owner_domain = __jn_current_domain()->domain_id;
    __jn_arena_drop(&c, "h10");
    __jn_arena_drop(&b, "h10");
}

/* H11：gen 真实上限 UINT32_MAX 饱和退役（直接置 gen=0xFFFFFFFE，默认 gen_cap） */
static void h11_gen_saturation_real_cap(void) {
    JN_TEST_ASSERT(g_atab.gen_cap == 0xFFFFFFFFu);
    jn_bump_arena_t a = __jn_arena_new(0, "h11");
    uint32_t idx = a.idx;
    ent(idx)->gen = 0xFFFFFFFEu;
    a.gen = 0xFFFFFFFEu;
    jn_arena_ref_t r = __jn_arena_alloc_obj(&a, 8u, 8u, "h11o");
    JN_TEST_ASSERT(r.gen == 0xFFFFFFFEu);
    __jn_arena_drop(&a, "h11");
    JN_TEST_ASSERT(ent(idx)->state == JN_ARENA_STATE_RETIRED && ent(idx)->gen == 0xFFFFFFFFu);
    for (int i = 0; i < 5; i++) {
        jn_bump_arena_t n = __jn_arena_new(0, "h11n");
        JN_TEST_ASSERT(n.idx != idx);
        __jn_arena_drop(&n, "h11n");
    }
    /* pending 路径同样退役 */
    jn_bump_arena_t b = __jn_arena_new(0, "h11b");
    uint32_t bidx = b.idx;
    ent(bidx)->gen = 0xFFFFFFFEu;
    b.gen = 0xFFFFFFFEu;
    jn_arena_guard_t g;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(bidx, b.gen, 0u, 0u, JN_ARENA_GUARD_OBJ_READ, D, "h11", NULL, NULL, &g) == JN_ARENA_OK);
    __jn_arena_drop(&b, "h11b");
    JN_TEST_ASSERT(ent(bidx)->state == JN_ARENA_STATE_PENDING);
    __jn_arena_exit_borrow(&g, "h11");
    JN_TEST_ASSERT(ent(bidx)->state == JN_ARENA_STATE_RETIRED);
    for (uint32_t i = 0; i < g_atab.free_len; i++) JN_TEST_ASSERT(g_atab.freelist[i] != idx && g_atab.freelist[i] != bidx);
}

/* H12：KR 真实上限 UINT32_MAX（直接置 borrow），溢出零副作用 */
static void h12_kr_overflow_real_cap(void) {
    jn_bump_arena_t a = __jn_arena_new(0, "h12");
    jn_arena_ref_t r = __jn_arena_alloc_obj(&a, 8u, 8u, "h12o");
    uintptr_t lo = (uintptr_t)r.obj;
    ent(a.idx)->borrow = 0xFFFFFFFEu;
    jn_arena_guard_t g1, g2;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(a.idx, a.gen, lo, lo + 8u, JN_ARENA_GUARD_OBJ_READ, D, "h12", NULL, NULL, &g1) == JN_ARENA_OK);
    JN_TEST_ASSERT(ent(a.idx)->borrow == 0xFFFFFFFFu);
    uint32_t reads_before = a.head->active_reads.count;
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW,
        (void)__jn_arena_enter_borrow(a.idx, a.gen, lo, lo + 8u, JN_ARENA_GUARD_OBJ_READ, D, "h12", NULL, NULL, &g2));
    JN_TEST_ASSERT(ent(a.idx)->borrow == 0xFFFFFFFFu);
    JN_TEST_ASSERT(a.head->active_reads.count == reads_before);
    __jn_arena_exit_borrow(&g1, "h12");
    JN_TEST_ASSERT(ent(a.idx)->borrow == 0xFFFFFFFEu);
    ent(a.idx)->borrow = 0u;
    __jn_arena_drop(&a, "h12");
}

/* H13：域拆除带存活借用 → 全部 pending，退出后零泄漏；负容量 / 负长度 BAD_LENGTH */
static void h13_domain_teardown_and_bad_length(void) {
    jn_bump_arena_t a = __jn_arena_new(0, "h13a");
    jn_bump_arena_t b = __jn_arena_new(0, "h13b");
    jn_arena_slice_ref_t s = __jn_arena_alloc_str(&b, (const uint8_t*)"hello", 5u, "h13s");
    JN_TEST_ASSERT(memcmp(s.ptr, "hello", 5u) == 0);
    jn_arena_guard_t g;
    JN_TEST_ASSERT(__jn_arena_enter_borrow(b.idx, b.gen, (uintptr_t)s.ptr, (uintptr_t)s.ptr + 5u, JN_ARENA_GUARD_SLICE_READ, D, "h13", NULL, NULL, &g) == JN_ARENA_OK);
    uint32_t bidx = b.idx;
    __jn_arena_domain_teardown("h13");
    JN_TEST_ASSERT(g_atab.owned_head == JN_IDX_NONE);
    JN_TEST_ASSERT(ent(bidx)->state == JN_ARENA_STATE_PENDING);
    JN_TEST_ASSERT(memcmp(s.ptr, "hello", 5u) == 0);
    __jn_arena_exit_borrow(&g, "h13");
    JN_TEST_ASSERT(ent(bidx)->state == JN_ARENA_STATE_FREE);
    (void)a;
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_arena_new(-1, "h13neg"));
    jn_bump_arena_t c = __jn_arena_new(0, "h13c");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_arena_alloc_slice(&c, -3, 4u, 4u, "h13negs"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_arena_alloc_slice(&c, INT64_MAX, 8u, 8u, "h13ovf"));
    /* 大于块尺寸的分配走追加块，跨块后旧对象仍有效 */
    jn_arena_ref_t o1 = __jn_arena_alloc_obj(&c, 64u, 64u, "h13o1");
    memset(o1.obj, 7, 64u);
    jn_arena_slice_ref_t big = __jn_arena_alloc_slice(&c, 100000, 1u, 1u, "h13big");
    memset(big.ptr, 9, 100000u);
    JN_TEST_ASSERT(((uintptr_t)o1.obj % 64u) == 0u && ((uint8_t*)o1.obj)[63] == 7u);
    __jn_arena_drop(&c, "h13c");
}

/* H14（观察项，非判定）：零尺寸对象的借用登记为空区间，C 端永不冲突 */
static void h14_zst_observation(void) {
    jn_bump_arena_t a = __jn_arena_new(0, "h14");
    jn_arena_ref_t z1 = __jn_arena_alloc_obj(&a, 0u, 1u, "h14z1");
    jn_arena_ref_t z2 = __jn_arena_alloc_obj(&a, 0u, 1u, "h14z2");
    jn_arena_guard_t g1, g2;
    jn_arena_err_t e1 = __jn_arena_enter_borrow(a.idx, a.gen, (uintptr_t)z1.obj, (uintptr_t)z1.obj, JN_ARENA_GUARD_OBJ_MUT, D, "h14", NULL, NULL, &g1);
    jn_arena_err_t e2 = __jn_arena_enter_borrow(a.idx, a.gen, (uintptr_t)z1.obj, (uintptr_t)z1.obj, JN_ARENA_GUARD_OBJ_MUT, D, "h14", NULL, NULL, &g2);
    printf("H14 observe: zst same-address=%d, double-mut on same ZST -> %d,%d (0=OK)\n", z1.obj == z2.obj, (int)e1, (int)e2);
    if (g1.active) __jn_arena_exit_borrow(&g1, "h14");
    if (g2.active) __jn_arena_exit_borrow(&g2, "h14");
    __jn_arena_drop(&a, "h14");
}

int main(void) {
    JN_RUN_TEST(h09_interval_matrix);
    JN_RUN_TEST(h10_pending_and_tracks);
    JN_RUN_TEST(h11_gen_saturation_real_cap);
    JN_RUN_TEST(h12_kr_overflow_real_cap);
    JN_RUN_TEST(h13_domain_teardown_and_bad_length);
    JN_RUN_TEST(h14_zst_observation);
    __jn_arena_table_shutdown_for_test();
    return jn_test_finish("h_arena");
}
