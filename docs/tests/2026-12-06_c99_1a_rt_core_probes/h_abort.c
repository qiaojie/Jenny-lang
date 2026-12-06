/* 验收线留出探针 H21：失败关闭内部断言（子进程，期望非零/信号终止且 stderr 无 0x 裸地址）。
 * 生产构建（不定义 JENNY_RT_TEST_FATAL_TRAP）。 */
#include <stdio.h>
#include <string.h>
#include "jn_rt.h"

int main(int argc, char** argv) {
    const char* m = argc > 1 ? argv[1] : "";
    if (strcmp(m, "align") == 0) { (void)__jn_alloc(8u, 3u); }
    else if (strcmp(m, "arith") == 0) { __jn_panic_arith(JN_FAULT_BAD_LENGTH, "x", "h21"); }
    else if (strcmp(m, "unknown") == 0) { __jn_fault_recoverable((jn_fault_code_t)99, "x", "h21"); }
    else if (strcmp(m, "freenull") == 0) { __jn_free(NULL, 8u, 8u); }
    else if (strcmp(m, "cleanup_mismatch") == 0) {
        jn_cleanup_frame_t a = { NULL, NULL, NULL }, b = { NULL, NULL, NULL };
        __jn_cleanup_push(&a); __jn_cleanup_push(&b); __jn_cleanup_pop(&a);
    }
    else if (strcmp(m, "stack_restore") == 0) { (void)__jn_stack_alloc(4, 1u, 1u, "h21"); __jn_stack_restore(1000u); }
    else if (strcmp(m, "arena_exit_twice_entry") == 0) {
        jn_bump_arena_t a = __jn_arena_new(0, "h21");
        jn_arena_guard_t g; (void)__jn_arena_enter_borrow(a.idx, a.gen, 0u, 4u, JN_ARENA_GUARD_OBJ_READ, JN_ARENA_TRACK_DEFAULT_ERR, "h21", NULL, NULL, &g);
        jn_arena_guard_t g2 = g; __jn_arena_exit_borrow(&g, "h21"); __jn_arena_exit_borrow(&g2, "h21");
    }
    else if (strcmp(m, "handle_unlock_underflow") == 0) {
        void* p; jn_handle_t h = __jn_handle_new(8u, 8u, 1u, NULL, &p, "h21"); (void)h; __jn_handle_unlock_read(h.idx);
    }
    else if (strcmp(m, "stale_safe_prod") == 0) {
        jn_bump_arena_t a = __jn_arena_new(0, "h21"); uint32_t i = a.idx, g = a.gen; __jn_arena_drop(&a, "h21");
        (void)__jn_arena_check_read_copy(i, g, 0u, 4u, JN_ARENA_TRACK_SAFE_DIRECT, "h21.jn:9", "h21.jn:9", "r");
    }
    else { printf("unknown mode\n"); return 0; }
    printf("REACHED_END\n");
    return 0;
}
