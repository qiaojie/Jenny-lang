/* 生产态（无 JENNY_RT_TEST_FATAL_TRAP）真实子进程故障终止检验 */
#include <string.h>

#include "jn_rt.h"

#ifdef JENNY_RT_TEST_FATAL_TRAP
#error "test_fatal_abort must be compiled without JENNY_RT_TEST_FATAL_TRAP"
#endif

int main(int argc, char** argv) {
    if (argc > 1 && strcmp(argv[1], "recoverable") == 0) {
        __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "index 9 out of bounds 3", "prod.jn:12:5");
    }
    __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "heap exhausted", "prod.jn:8:1");
    return 0;
}
