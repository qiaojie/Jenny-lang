/* 裁剪宏置 0 + 默认生产态（无 JENNY_RT_TEST_FATAL_TRAP）空壳测试 */
#include <stdio.h>
#include <string.h>

#include "jn_rt.h"

#if JENNY_RT_ENABLE_FRAME_STACK != 0 || JENNY_RT_ENABLE_ARENA != 0 || JENNY_RT_ENABLE_HANDLE != 0 || JENNY_RT_GC_MODE != 0
#error "test_rt_prune expects all optional domains pruned to 0"
#endif

int main(void) {
    void* p = __jn_alloc(32, 16);
    if (p == NULL || ((uintptr_t)p % 16u) != 0u) return 1;
    __jn_free(p, 32, 16);

    jn_str_t s = __jn_str_from_bytes_unchecked((const uint8_t*)"jenny", 5, true);
    if (__jn_string_hash(s) != 0x61d2e42bu) return 2;
    __jn_str_release(s);

    if (strcmp(__jn_fault_code_name(JN_FAULT_BAD_LENGTH), "BAD_LENGTH") != 0) return 3;

#if JENNY_RT_AUDIT_ALLOC
    if (__jn_audit_live_allocs() != 0) return 4;
#endif
    printf("test_rt_prune: ok\n");
    return 0;
}
