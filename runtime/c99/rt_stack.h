#ifndef JENNY_RT_STACK_H
#define JENNY_RT_STACK_H

/* ============================================================================
 * runtime/c99/rt_stack.h —— RT-05 旁路可扩容帧栈（local_arena）
 *
 * 依据：R10、RT-Vol.1 §3、G-37（BAD_LENGTH vs OUT_OF_MEMORY 严格分流）
 * ============================================================================ */

#include "rt_core.h"

#if JENNY_RT_ENABLE_FRAME_STACK

uintptr_t __jn_stack_save(void);
void*     __jn_stack_alloc(int64_t count, size_t elem_size, size_t align, const char* site);
void      __jn_stack_restore(uintptr_t mark);
void      __jn_stack_domain_teardown(void);

#ifdef JENNY_RT_TEST_FATAL_TRAP
void __jn_stack_set_limits_for_test(size_t max_single_bytes, size_t max_total_bytes);
void __jn_stack_shutdown_for_test(void);
#endif

#endif /* JENNY_RT_ENABLE_FRAME_STACK */

#endif /* JENNY_RT_STACK_H */
