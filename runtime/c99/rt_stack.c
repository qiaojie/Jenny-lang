#if !defined(_WIN32)
#  define _DEFAULT_SOURCE
#  define _POSIX_C_SOURCE 200809L
#endif

#include "rt_stack.h"

#if JENNY_RT_ENABLE_FRAME_STACK

#include <stdio.h>
#include <stdlib.h>

#if defined(_WIN32)
#  define WIN32_LEAN_AND_MEAN
#  include <windows.h>
#else
#  include <sys/mman.h>
#endif

#define JN_STACK_DEFAULT_MAX_SINGLE ((size_t)(4u * 1024u * 1024u))   /* 4 MiB 单次安全上限 */
#define JN_STACK_DEFAULT_MAX_TOTAL  ((size_t)(16u * 1024u * 1024u))  /* 16 MiB 帧栈总配额 */
#define JN_STACK_COMMIT_STEP        ((size_t)(64u * 1024u))          /* 64 KiB 虚存提交步长 / 分块默认大小 */

static size_t g_stack_max_single = JN_STACK_DEFAULT_MAX_SINGLE;
static size_t g_stack_max_total  = JN_STACK_DEFAULT_MAX_TOTAL;

static inline bool stack_align_up(size_t val, size_t align, size_t* out) {
    size_t mask = align - 1u;
    if (val > SIZE_MAX - mask) return false;
    *out = (val + mask) & ~mask;
    return true;
}

static size_t stack_validate_and_bytes(int64_t count, size_t elem_size, size_t align, const char* site) {
    if (align == 0u || (align & (align - 1u)) != 0u) {
        fprintf(stderr, "[jenny_rt] internal error: invalid stack align %zu\n", align);
        abort();
    }
    /* 设计卡 FC-11（G-37）：负长度、溢出或超单次上限均报可恢复级 BAD_LENGTH */
    if (count < 0) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "new stack negative length", site);
    }
    if (count == 0 || elem_size == 0u) return 0u;
    uint64_t ucount = (uint64_t)count;
    uint64_t max_bytes = (uint64_t)g_stack_max_single;
    if (ucount > max_bytes / (uint64_t)elem_size) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "new stack length exceeds single allocation limit", site);
    }
    return (size_t)(ucount * (uint64_t)elem_size);
}

#if (JN_PTR_BITS == 64) && !defined(JENNY_RT_FORCE_CHUNKED_FRAME_STACK)

/* ============================================================================
 * 64 位实现：连续虚拟地址预留（VirtualAlloc / mmap）+ 按 64 KiB 步长按需提交
 * ============================================================================ */

typedef struct jn_frame_stack_vm {
    uint8_t* base;
    size_t   reserved;
    size_t   committed;
    size_t   used;
} jn_frame_stack_vm_t;

static jn_frame_stack_vm_t g_fstack = { NULL, 0u, 0u, 0u };

static bool vm_reserve(size_t bytes) {
#if defined(_WIN32)
    void* p = VirtualAlloc(NULL, bytes, MEM_RESERVE, PAGE_NOACCESS);
    if (p == NULL) return false;
    g_fstack.base = (uint8_t*)p;
#else
    void* p = mmap(NULL, bytes, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (p == MAP_FAILED) return false;
    g_fstack.base = (uint8_t*)p;
#endif
    g_fstack.reserved = bytes;
    g_fstack.committed = 0u;
    g_fstack.used = 0u;
    return true;
}

static bool vm_commit_to(size_t target) {
    if (target <= g_fstack.committed) return true;
    if (target > g_fstack.reserved) return false;
    size_t step_aligned = 0u;
    if (!stack_align_up(target, JN_STACK_COMMIT_STEP, &step_aligned)) step_aligned = g_fstack.reserved;
    if (step_aligned > g_fstack.reserved) step_aligned = g_fstack.reserved;
    size_t delta = step_aligned - g_fstack.committed;
#if defined(_WIN32)
    if (VirtualAlloc(g_fstack.base + g_fstack.committed, delta, MEM_COMMIT, PAGE_READWRITE) == NULL) {
        return false;
    }
#else
    if (mprotect(g_fstack.base + g_fstack.committed, delta, PROT_READ | PROT_WRITE) != 0) {
        return false;
    }
#endif
    g_fstack.committed = step_aligned;
    return true;
}

uintptr_t __jn_stack_save(void) {
    return (uintptr_t)g_fstack.used;
}

void* __jn_stack_alloc(int64_t count, size_t elem_size, size_t align, const char* site) {
    size_t bytes = stack_validate_and_bytes(count, elem_size, align, site);
    if (bytes == 0u) return (void*)(uintptr_t)align;

    if (g_fstack.base == NULL) {
        if (!vm_reserve(g_stack_max_total)) {
            __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "frame stack virtual reserve failed", site);
        }
    }
    size_t start = 0u;
    if (!stack_align_up(g_fstack.used, align, &start) || bytes > g_fstack.reserved - start) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "frame stack capacity exceeded", site);
    }
    size_t end = start + bytes;
    if (!vm_commit_to(end)) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "frame stack page commit failed", site);
    }
    g_fstack.used = end;
    return g_fstack.base + start;
}

void __jn_stack_restore(uintptr_t mark) {
    size_t m = (size_t)mark;
    if (m > g_fstack.used) {
        fprintf(stderr, "[jenny_rt] internal error: invalid frame stack restore mark\n");
        abort();
    }
    g_fstack.used = m;
}

static void vm_release(void) {
    if (g_fstack.base == NULL) return;
#if defined(_WIN32)
    (void)VirtualFree(g_fstack.base, 0, MEM_RELEASE);
#else
    (void)munmap(g_fstack.base, g_fstack.reserved);
#endif
    g_fstack.base = NULL;
    g_fstack.reserved = 0u;
    g_fstack.committed = 0u;
    g_fstack.used = 0u;
}

void __jn_stack_domain_teardown(void) {
    vm_release();
}

#ifdef JENNY_RT_TEST_FATAL_TRAP
void __jn_stack_set_limits_for_test(size_t max_single_bytes, size_t max_total_bytes) {
    __jn_stack_domain_teardown();
    g_stack_max_single = max_single_bytes;
    g_stack_max_total = max_total_bytes;
}

void __jn_stack_shutdown_for_test(void) {
    __jn_stack_domain_teardown();
    g_stack_max_single = JN_STACK_DEFAULT_MAX_SINGLE;
    g_stack_max_total = JN_STACK_DEFAULT_MAX_TOTAL;
}
#endif

#else /* 32 位实现（或强制分块测试模式）：按需分块链表 + 1 块备用页 */

typedef struct jn_stack_chunk {
    struct jn_stack_chunk* prev;
    size_t                 base_offset;
    size_t                 cap;
    size_t                 used;
    size_t                 alloc_bytes;
    size_t                 alloc_align;
    uint8_t*               data;
} jn_stack_chunk_t;

typedef struct jn_frame_stack_chunked {
    jn_stack_chunk_t* cur;
    jn_stack_chunk_t* spare;
    size_t            total_allocated;
} jn_frame_stack_chunked_t;

static jn_frame_stack_chunked_t g_cstack = { NULL, NULL, 0u };

static jn_stack_chunk_t* chunk_alloc(size_t min_cap, size_t data_align) {
    size_t cap = min_cap > JN_STACK_COMMIT_STEP ? min_cap : JN_STACK_COMMIT_STEP;
    size_t align = data_align < 16u ? 16u : data_align;
    size_t hdr_size = 0u;
    if (!stack_align_up(sizeof(jn_stack_chunk_t), align, &hdr_size)) return NULL;
    if (cap > SIZE_MAX - hdr_size) return NULL;
    size_t total = hdr_size + cap;
    uint8_t* raw = (uint8_t*)__jn_try_alloc_at(total, align, "rt_stack:chunk");
    if (raw == NULL) return NULL;
    jn_stack_chunk_t* ch = (jn_stack_chunk_t*)raw;
    ch->prev = NULL;
    ch->base_offset = 0u;
    ch->cap = cap;
    ch->used = 0u;
    ch->alloc_bytes = total;
    ch->alloc_align = align;
    ch->data = raw + hdr_size;
    return ch;
}

static void chunk_free(jn_stack_chunk_t* ch) {
    if (ch == NULL) return;
    __jn_free_at(ch, ch->alloc_bytes, ch->alloc_align, "rt_stack:chunk");
}

static size_t chunked_current_pos(void) {
    return g_cstack.cur != NULL ? (g_cstack.cur->base_offset + g_cstack.cur->used) : 0u;
}

uintptr_t __jn_stack_save(void) {
    return (uintptr_t)chunked_current_pos();
}

void* __jn_stack_alloc(int64_t count, size_t elem_size, size_t align, const char* site) {
    size_t bytes = stack_validate_and_bytes(count, elem_size, align, site);
    if (bytes == 0u) return (void*)(uintptr_t)align;

    if (g_cstack.cur != NULL) {
        size_t start = 0u;
        uintptr_t base_addr = (uintptr_t)g_cstack.cur->data;
        uintptr_t cur_addr = base_addr + g_cstack.cur->used;
        size_t aligned_addr = 0u;
        if (stack_align_up((size_t)cur_addr, align, &aligned_addr)) {
            start = aligned_addr - (size_t)base_addr;
            if (start <= g_cstack.cur->cap && bytes <= g_cstack.cur->cap - start) {
                g_cstack.cur->used = start + bytes;
                return g_cstack.cur->data + start;
            }
        }
    }

    size_t cur_pos = chunked_current_pos();
    if (bytes > g_stack_max_total || cur_pos > g_stack_max_total - bytes) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "chunked frame stack quota exceeded", site);
    }

    jn_stack_chunk_t* next = NULL;
    if (g_cstack.spare != NULL && g_cstack.spare->cap >= bytes && g_cstack.spare->alloc_align >= align) {
        next = g_cstack.spare;
        g_cstack.spare = NULL;
        next->used = 0u;
    } else {
        next = chunk_alloc(bytes, align);
        if (next == NULL) {
            __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "chunked frame stack alloc failed", site);
        }
    }
    next->prev = g_cstack.cur;
    next->base_offset = cur_pos;
    next->used = bytes;
    g_cstack.cur = next;
    return next->data;
}

void __jn_stack_restore(uintptr_t mark) {
    size_t m = (size_t)mark;
    if (m > chunked_current_pos()) {
        fprintf(stderr, "[jenny_rt] internal error: invalid chunked stack restore mark\n");
        abort();
    }
    while (g_cstack.cur != NULL && g_cstack.cur->base_offset > m) {
        jn_stack_chunk_t* pop = g_cstack.cur;
        g_cstack.cur = pop->prev;
        pop->prev = NULL;
        pop->used = 0u;
        if (g_cstack.spare == NULL) {
            g_cstack.spare = pop;
        } else {
            chunk_free(pop);
        }
    }
    if (g_cstack.cur != NULL) {
        g_cstack.cur->used = m - g_cstack.cur->base_offset;
        if (m == 0u && g_cstack.cur->prev == NULL) {
            jn_stack_chunk_t* pop = g_cstack.cur;
            g_cstack.cur = NULL;
            if (g_cstack.spare == NULL) {
                g_cstack.spare = pop;
            } else {
                chunk_free(pop);
            }
        }
    }
}

static void chunked_shutdown(void) {
    while (g_cstack.cur != NULL) {
        jn_stack_chunk_t* pop = g_cstack.cur;
        g_cstack.cur = pop->prev;
        chunk_free(pop);
    }
    chunk_free(g_cstack.spare);
    g_cstack.spare = NULL;
    g_cstack.total_allocated = 0u;
}

void __jn_stack_domain_teardown(void) {
    chunked_shutdown();
}

#ifdef JENNY_RT_TEST_FATAL_TRAP
void __jn_stack_set_limits_for_test(size_t max_single_bytes, size_t max_total_bytes) {
    __jn_stack_domain_teardown();
    g_stack_max_single = max_single_bytes;
    g_stack_max_total = max_total_bytes;
}

void __jn_stack_shutdown_for_test(void) {
    __jn_stack_domain_teardown();
    g_stack_max_single = JN_STACK_DEFAULT_MAX_SINGLE;
    g_stack_max_total = JN_STACK_DEFAULT_MAX_TOTAL;
}
#endif

#endif /* 64-bit VM vs 32-bit chunked */

#endif /* JENNY_RT_ENABLE_FRAME_STACK */
