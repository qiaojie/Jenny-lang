#include "test_common.h"

static void test_rt05_stack_basic_nested_and_zero(void) {
    uintptr_t m0 = __jn_stack_save();
    /* count == 0 返回对齐哨兵，不推进水位 */
    void* z = __jn_stack_alloc(0, 8, 16, "stack.jn:1:1");
    JN_TEST_ASSERT(z != NULL);
    JN_TEST_ASSERT((uintptr_t)z == 16u);
    JN_TEST_ASSERT(__jn_stack_save() == m0);

    uint64_t* a = (uint64_t*)__jn_stack_alloc(32, sizeof(uint64_t), 8, "stack.jn:2:1");
    JN_TEST_ASSERT(a != NULL && ((uintptr_t)a % 8u) == 0u);
    for (int i = 0; i < 32; i++) a[i] = (uint64_t)(i * 3 + 1);

    uintptr_t m1 = __jn_stack_save();
    JN_TEST_ASSERT(m1 > m0);

    /* 嵌套帧分配并跨块分配（测试 32 位分块栈链与 64 位按需提交） */
    uint8_t* big1 = (uint8_t*)__jn_stack_alloc(70000, 1, 16, "stack.jn:3:1");
    JN_TEST_ASSERT(big1 != NULL && ((uintptr_t)big1 % 16u) == 0u);
    big1[0] = 0xAB;
    big1[69999] = 0xCD;

    uint8_t* big2 = (uint8_t*)__jn_stack_alloc(70000, 1, 32, "stack.jn:4:1");
    JN_TEST_ASSERT(big2 != NULL && ((uintptr_t)big2 % 32u) == 0u);
    big2[0] = 0x11;
    big2[69999] = 0x22;

    __jn_stack_restore(m1);
    /* 父帧数据保持完好 */
    for (int i = 0; i < 32; i++) JN_TEST_ASSERT(a[i] == (uint64_t)(i * 3 + 1));

    /* 循环迭代级折叠：反复分配并回拨不撑爆配额 */
    for (int iter = 0; iter < 50; iter++) {
        uintptr_t lm = __jn_stack_save();
        uint8_t* tmp = (uint8_t*)__jn_stack_alloc(16384, 1, 8, "stack.jn:5:1");
        tmp[0] = (uint8_t)iter;
        tmp[16383] = (uint8_t)(iter ^ 0xFF);
        __jn_stack_restore(lm);
    }

    __jn_stack_restore(m0);
    __jn_stack_shutdown_for_test();
}

static void test_rt05_stack_bad_length_and_oom(void) {
    __jn_stack_set_limits_for_test(65536u, 131072u);

    /* 负长度 -> 可恢复 BAD_LENGTH */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc(-1, 8, 8, "stack.jn:10:1"));
    /* 超过单次上限 -> 可恢复 BAD_LENGTH */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc(10000, 8, 8, "stack.jn:11:1"));
    /* 乘法溢出 -> 可恢复 BAD_LENGTH */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc(INT64_MAX, 16, 8, "stack.jn:12:1"));

    /* 累计超总配额 -> 致命 OUT_OF_MEMORY */
    uintptr_t m = __jn_stack_save();
    void* b1 = __jn_stack_alloc(60000, 1, 8, "stack.jn:13:1");
    void* b2 = __jn_stack_alloc(60000, 1, 8, "stack.jn:14:1");
    JN_TEST_ASSERT(b1 != NULL && b2 != NULL);
    JN_EXPECT_FATAL_FAULT(JN_FAULT_OUT_OF_MEMORY, (void)__jn_stack_alloc(30000, 1, 8, "stack.jn:15:1"));

    __jn_stack_restore(m);
    __jn_stack_shutdown_for_test();
}

static void test_rt05_stack_domain_teardown_idempotent_and_rebuild(void) {
    /* 1. 分配并回拨（32 位/强制分块模式下 spare 块仍驻留），调用非测试态 __jn_stack_domain_teardown() 须清零活块 */
    uintptr_t m0 = __jn_stack_save();
    uint64_t* a = (uint64_t*)__jn_stack_alloc(64, sizeof(uint64_t), 8, "stack.jn:20:1");
    JN_TEST_ASSERT(a != NULL);
    a[0] = 42u;
    a[63] = 99u;
    __jn_stack_restore(m0);

    __jn_stack_domain_teardown();
#if JENNY_RT_AUDIT_ALLOC
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
#endif

    /* 2. 幂等性：连续调用两次 __jn_stack_domain_teardown() 零崩溃、零活块（step0_notes P0-10(b)） */
    __jn_stack_domain_teardown();
#if JENNY_RT_AUDIT_ALLOC
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
#endif

    /* 3. teardown -> 再 alloc -> teardown：64 位须惰性 vm_reserve 重建、32 位须重新分块并再次清零（step0_notes P0-10(c)） */
    uintptr_t m1 = __jn_stack_save();
    uint8_t* b = (uint8_t*)__jn_stack_alloc(70000, 1, 16, "stack.jn:21:1");
    JN_TEST_ASSERT(b != NULL && ((uintptr_t)b % 16u) == 0u);
    b[0] = 0x5Au;
    b[69999] = 0xA5u;
    JN_TEST_ASSERT(b[0] == 0x5Au && b[69999] == 0xA5u);
    __jn_stack_restore(m1);

    __jn_stack_domain_teardown();
#if JENNY_RT_AUDIT_ALLOC
    JN_TEST_ASSERT(__jn_audit_live_allocs() == 0u);
#endif
}

int main(void) {
    JN_RUN_TEST(test_rt05_stack_basic_nested_and_zero);
    JN_RUN_TEST(test_rt05_stack_bad_length_and_oom);
    JN_RUN_TEST(test_rt05_stack_domain_teardown_idempotent_and_rebuild);
    return jn_test_finish("test_rt_stack");
}
