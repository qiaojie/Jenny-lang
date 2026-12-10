#ifndef JENNY_RT_ARENA_H
#define JENNY_RT_ARENA_H

/* ============================================================================
 * runtime/c99/rt_arena.h —— RT-06 全局分段 JnArenaTable 与 BumpArena
 *
 * 依据：R11 §1-§6、RT-Vol.3 §1、compiler/runtime/arena_rt.ts
 * ============================================================================ */

#include "rt_core.h"

#if JENNY_RT_ENABLE_ARENA

#define JN_ARENA_GEN_SATURATED ((uint32_t)0xFFFFFFFFu)

typedef struct jn_arena_header jn_arena_header_t;

/* R02 §1.5 / R11 §1.2：64 位 16B，32 位 12B（8 + P） */
typedef struct jn_arena_ref {
    uint32_t idx;
    uint32_t gen;
    void*    obj;
} jn_arena_ref_t;

/* R02 §1.5 / R11 §1.2：64 位 24B，32 位 16B（8 + 2P） */
typedef struct jn_arena_slice_ref {
    uint32_t idx;
    uint32_t gen;
    void*    ptr;
    size_t   len;
} jn_arena_slice_ref_t;

typedef struct jn_bump_arena {
    jn_arena_header_t* head;
    uint32_t           idx;
    uint32_t           gen;
} jn_bump_arena_t;

_Static_assert(sizeof(jn_arena_ref_t) == 8 + sizeof(void*), "jn_arena_ref_t must be 8+P");
_Static_assert(sizeof(jn_arena_slice_ref_t) == 8 + 2 * sizeof(void*), "jn_arena_slice_ref_t must be 8+2P");

typedef enum jn_arena_err {
    JN_ARENA_OK           = 0,
    JN_ARENA_ERR_INVALID  = 1,
    JN_ARENA_ERR_BORROWED = 2
} jn_arena_err_t;

typedef enum jn_arena_track {
    JN_ARENA_TRACK_DEFAULT_ERR = 0,
    JN_ARENA_TRACK_DEFAULT_OPT = 1,
    JN_ARENA_TRACK_SAFE_DIRECT = 2
} jn_arena_track_t;

typedef enum jn_arena_guard_kind {
    JN_ARENA_GUARD_OBJ_READ   = 0,
    JN_ARENA_GUARD_OBJ_MUT    = 1,
    JN_ARENA_GUARD_SLICE_READ = 2,
    JN_ARENA_GUARD_SLICE_MUT  = 3
} jn_arena_guard_kind_t;

typedef struct jn_arena_guard {
    uint32_t              idx;
    uint32_t              gen0;
    jn_arena_header_t*    header;
    jn_arena_guard_kind_t kind;
    uintptr_t             lo;
    uintptr_t             hi;
    bool                  active;
} jn_arena_guard_t;

/*
 * 零尺寸类型（ZST）身份与借用契约（P-01 §3.1，与 jrt 零分叉）：
 * - __jn_arena_alloc_obj(size == 0) 最小步进 1B 分配唯一地址；
 * - __jn_arena_alloc_slice(count > 0, elem_size == 0) 按 1B 元素步长分配 count 字节；
 * - 空切片（count == 0）与空串（len == 0）按 R11 §6.6 不分配块内存、空区间不冲突；
 * - 单对象借用与读写检查传入 [obj, obj + max(sizeof(T), 1))（OBJ_READ/OBJ_MUT 遇非零 lo==hi 自动归一化为 [lo, lo+1)）。
 */
jn_bump_arena_t      __jn_arena_new(int64_t cap, const char* site);
void                 __jn_arena_drop(jn_bump_arena_t* arena, const char* site);
jn_arena_ref_t       __jn_arena_alloc_obj(const jn_bump_arena_t* arena, size_t size, size_t align, const char* site);
jn_arena_slice_ref_t __jn_arena_alloc_slice(const jn_bump_arena_t* arena, int64_t count, size_t elem_size, size_t align, const char* site);
jn_arena_slice_ref_t __jn_arena_alloc_str(const jn_bump_arena_t* arena, const uint8_t* bytes, size_t len, const char* site);

bool __jn_arena_ref_is_live(uint32_t idx, uint32_t gen);
bool __jn_arena_ref_eq(jn_arena_ref_t a, jn_arena_ref_t b);
bool __jn_arena_slice_eq(jn_arena_slice_ref_t a, jn_arena_slice_ref_t b);

jn_arena_err_t __jn_arena_enter_borrow(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_guard_kind_t kind,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason,
    jn_arena_guard_t* out_guard);

void __jn_arena_exit_borrow(jn_arena_guard_t* guard, const char* site);

jn_arena_err_t __jn_arena_check_read_field(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason);

jn_arena_err_t __jn_arena_check_read_copy(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason);

jn_arena_err_t __jn_arena_check_write_single(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason);

void __jn_arena_domain_teardown(const char* site);

#ifdef JENNY_RT_TEST_FATAL_TRAP
void __jn_arena_set_caps_for_test(uint32_t gen_cap, uint32_t borrow_cap);
void __jn_arena_set_entry_owner_for_test(uint32_t idx, uint64_t owner_domain);
bool __jn_arena_entry_is_retired_for_test(uint32_t idx);
bool __jn_arena_entry_is_pending_for_test(uint32_t idx);
void __jn_arena_table_shutdown_for_test(void);
#endif

#endif /* JENNY_RT_ENABLE_ARENA */

#endif /* JENNY_RT_ARENA_H */
