/* 验收线留出探针 H07–H08（RT-05 帧栈）：白盒 #include rt_stack.c；
 * 以 -m32 或 -DJENNY_RT_FORCE_CHUNKED_FRAME_STACK=1 编译时走分块栈链，否则走 64 位虚存路径。 */
#include "../../../runtime/c99/rt_stack.c"
#include "test_common.h"

static uint32_t g_rng = 12345u;
static uint32_t rnd(void) { g_rng = g_rng * 1103515245u + 12345u; return g_rng >> 8; }

typedef struct h07_blk { uint8_t* p; size_t n; uint8_t tag; uintptr_t mark_before; } h07_blk_t;

/* H07：跨块随机嵌套分配 + 数据完整性 + LIFO 回拨 + 对齐 */
static void h07_cross_chunk_integrity(void) {
    static h07_blk_t blks[400];
    size_t depth = 0u;
    uintptr_t base = __jn_stack_save();
    JN_TEST_ASSERT(base == 0u);
    for (int round = 0; round < 3000; round++) {
        bool push = depth == 0u || (depth < 400u && (rnd() % 3u) != 0u);
        if (push) {
            size_t n = (rnd() % 8u == 0u) ? (size_t)(70000u + rnd() % 90000u) : (size_t)(1u + rnd() % 3000u);
            size_t al = (size_t)1u << (rnd() % 7u); /* 1..64 */
            uintptr_t mk = __jn_stack_save();
            uint8_t* p = (uint8_t*)__jn_stack_alloc((int64_t)n, 1u, al, "h07");
            JN_TEST_ASSERT(((uintptr_t)p % al) == 0u);
            uint8_t tag = (uint8_t)(round & 0xFF);
            memset(p, tag, n);
            blks[depth++] = (h07_blk_t){ p, n, tag, mk };
            JN_TEST_ASSERT(__jn_stack_save() > mk);
        } else {
            h07_blk_t b = blks[--depth];
            for (size_t i = 0; i < b.n; i += 97u) JN_TEST_ASSERT(b.p[i] == b.tag);
            JN_TEST_ASSERT(b.p[b.n - 1u] == b.tag);
            __jn_stack_restore(b.mark_before);
            JN_TEST_ASSERT(__jn_stack_save() == b.mark_before);
        }
    }
    while (depth > 0u) {
        h07_blk_t b = blks[--depth];
        for (size_t i = 0; i < b.n; i += 97u) JN_TEST_ASSERT(b.p[i] == b.tag);
        __jn_stack_restore(b.mark_before);
    }
    JN_TEST_ASSERT(__jn_stack_save() == 0u);
    /* 回拨到中间标记后复用：前序块数据不被覆盖 */
    uint8_t* a = (uint8_t*)__jn_stack_alloc(100, 1u, 8u, "h07a");
    memset(a, 0x11, 100u);
    uintptr_t m1 = __jn_stack_save();
    uint8_t* big = (uint8_t*)__jn_stack_alloc(200000, 1u, 16u, "h07big");
    memset(big, 0x22, 200000u);
    uintptr_t m2 = __jn_stack_save();
    (void)__jn_stack_alloc(1000, 8u, 8u, "h07c");
    __jn_stack_restore(m2);
    uint8_t* d = (uint8_t*)__jn_stack_alloc(10, 1u, 1u, "h07d");
    memset(d, 0x33, 10u);
    JN_TEST_ASSERT(big[0] == 0x22u && big[199999] == 0x22u && a[99] == 0x11u);
    __jn_stack_restore(m1);
    uint8_t* e = (uint8_t*)__jn_stack_alloc(50, 1u, 1u, "h07e");
    memset(e, 0x44, 50u);
    JN_TEST_ASSERT(a[0] == 0x11u && a[99] == 0x11u);
    __jn_stack_restore(0u);
    /* 零长度：对齐哨兵、不推进 */
    void* z = __jn_stack_alloc(0, 8u, 32u, "h07z");
    JN_TEST_ASSERT((uintptr_t)z == 32u && __jn_stack_save() == 0u);
    void* z2 = __jn_stack_alloc(5, 0u, 4u, "h07z2");
    JN_TEST_ASSERT((uintptr_t)z2 == 4u && __jn_stack_save() == 0u);
}

/* H08：BAD_LENGTH 与 OUT_OF_MEMORY 分流（G-37） */
static void h08_bad_length_vs_oom(void) {
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc(-1, 4u, 4u, "h08neg"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc(INT64_MAX, 8u, 8u, "h08ovf"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc((int64_t)0x4000000000000001LL, 4u, 4u, "h08ovf2"));
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BAD_LENGTH, (void)__jn_stack_alloc((int64_t)(4u * 1024u * 1024u) + 1, 1u, 1u, "h08single"));
    JN_TEST_ASSERT(__jn_stack_save() == 0u);
    /* 单次上限恰好 4 MiB 合法 */
    void* ok = __jn_stack_alloc((int64_t)(1024u * 1024u), 4u, 4u, "h08max");
    JN_TEST_ASSERT(ok != NULL);
    __jn_stack_restore(0u);
    /* 总配额：单次 256K 合法但第 5 次越 1 MiB 总量 → 致命 OOM */
    __jn_stack_set_limits_for_test(256u * 1024u, 1024u * 1024u);
    for (int i = 0; i < 4; i++) (void)__jn_stack_alloc(200 * 1024, 1u, 1u, "h08q");
    JN_EXPECT_FATAL_FAULT(JN_FAULT_OUT_OF_MEMORY, (void)__jn_stack_alloc(250 * 1024, 1u, 1u, "h08q5"));
    __jn_stack_restore(0u);
    __jn_stack_shutdown_for_test();
}

int main(void) {
    JN_RUN_TEST(h07_cross_chunk_integrity);
    JN_RUN_TEST(h08_bad_length_vs_oom);
    __jn_stack_shutdown_for_test();
    return jn_test_finish("h_stack");
}
