#ifndef JENNY_RT_HANDLE_H
#define JENNY_RT_HANDLE_H

/* ============================================================================
 * runtime/c99/rt_handle.h —— RT-07 代际 HandleTable 与 rcheck 稀疏侧表
 *
 * 依据：R12 §1-§6、RT-Vol.3 §2、compiler/runtime/jrt.ts
 * ============================================================================ */

#include "rt_core.h"

#if JENNY_RT_ENABLE_HANDLE

#define JN_HANDLE_GEN_SATURATED   ((uint32_t)0xFFFFFFFFu)
#define JN_HANDLE_BORROW_WRITER   ((uint32_t)0xFFFFFFFFu)
#define JN_HANDLE_BORROW_READ_MAX ((uint32_t)0xFFFFFFFEu)

#define JN_GUARD_TAG_STACK     ((uintptr_t)0x0u)
#define JN_GUARD_TAG_SIDETABLE ((uintptr_t)0x1u)
#define JN_GUARD_TAG_HANDLE_RD ((uintptr_t)0x2u)
#define JN_GUARD_TAG_HANDLE_WR ((uintptr_t)0x3u)

/* R12 §1.1：32/64 位固定 8B，对齐 4B */
typedef struct jn_handle {
    uint32_t idx;
    uint32_t gen;
} jn_handle_t;

#define JN_HANDLE_NULL ((jn_handle_t){ JN_IDX_NONE, 0u })

/* RT-Vol.3 §2.2.1：2P 四标签同构守卫 */
typedef struct jn_borrow_guard {
    void*     ptr;
    uintptr_t unlock_token;
} jn_borrow_guard_t;

_Static_assert(sizeof(jn_handle_t) == 8, "jn_handle_t must be 8 bytes");
_Static_assert(_Alignof(jn_handle_t) == 4, "jn_handle_t align must be 4");
_Static_assert(sizeof(jn_borrow_guard_t) == 2 * sizeof(void*), "jn_borrow_guard_t must be 2P");

typedef enum jn_handle_err {
    JN_HANDLE_OK           = 0,
    JN_HANDLE_ERR_INVALID  = 1,
    JN_HANDLE_ERR_BORROWED = 2
} jn_handle_err_t;

jn_handle_t     __jn_handle_new(size_t obj_size, size_t obj_align, uint32_t type_id, void (*drop_fn)(void*), void** out_ptr, const char* site);
jn_handle_t     __jn_handle_weak(jn_handle_t owner);
jn_handle_err_t __jn_handle_get(jn_handle_t* h_slot, bool is_weak, uint32_t expected_type_id, jn_borrow_guard_t* out_guard, const char* site);
jn_handle_err_t __jn_handle_get_mut(jn_handle_t* h_slot, bool is_weak, uint32_t expected_type_id, jn_borrow_guard_t* out_guard, const char* site);
bool            __jn_handle_is_borrowed(jn_handle_t* h_slot, bool is_weak, uint32_t expected_type_id);
bool            __jn_handle_eq_weak(jn_handle_t* a, jn_handle_t* b, uint32_t expected_type_id);
void            __jn_handle_drop_owner(jn_handle_t owner, const char* site);
void            __jn_handle_unlock_read(uint32_t handle_idx);
void            __jn_handle_unlock_write(uint32_t handle_idx);
void            __jn_handle_table_destroy(const char* site);
void            __jn_handle_table_release_meta(void);
void            __jn_handle_table_reopen(const char* site);

/* RT-07 <-> RT-08 协同：GC 复合根元数据、逐项续点第 2.1 步销毁与防御保留查询 */
typedef void (*jn_handle_root_visit_fn)(void* payload_ptr, uint16_t gc_type_idx, void* ctx);
void     __jn_handle_set_gc_info(jn_handle_t h, uint16_t gc_type_idx, const char* type_name, bool reaches_arena);
void     __jn_handle_set_field_dropper(jn_handle_t h, uint32_t field_count, void (*field_fn)(void*, uint32_t));
void     __jn_handle_table_foreach_root(bool retained_only, jn_handle_root_visit_fn cb, void* ctx);
bool     __jn_handle_table_is_open(void);
bool     __jn_handle_table_has_retained(void);
bool     __jn_handle_table_retained_reaches_arena(void);
void     __jn_handle_table_begin_destroy(void);
uint32_t __jn_handle_table_len(void);
bool     __jn_handle_table_destroy_item_step(
    uint32_t idx,
    const char* site,
    bool* io_has_first_fault,
    jn_fault_record_t* io_first_fault);
void     __jn_handle_table_finish_destroy(void);

/* 四标签统一借用守卫与 rcheck 稀疏侧表 */
jn_borrow_guard_t __jn_borrow_guard_from_stack(void* ptr, uint32_t* cnt_slot);
jn_borrow_guard_t __jn_rcheck_acquire(void* obj_ptr, uintptr_t root_addr, const char* loc);
void              __jn_rcheck_assert_unborrowed(uintptr_t root_addr, const char* op_loc);
void              __jn_rcheck_sidetable_dec_slot(uint32_t slot_idx);
void              __jn_borrow_guard_drop(jn_borrow_guard_t* g);
uint32_t          __jn_rcheck_active_entries(void);

#ifdef JENNY_RT_TEST_FATAL_TRAP
void     __jn_handle_set_caps_for_test(uint32_t gen_cap, uint32_t borrow_read_cap, uint32_t max_index_cap);
void     __jn_rcheck_set_caps_for_test(uint32_t borrow_read_cap, uint32_t max_index_cap);
bool     __jn_handle_entry_is_deferred_for_test(uint32_t idx);
bool     __jn_handle_entry_is_retired_for_test(uint32_t idx);
uint32_t __jn_handle_entry_gen_for_test(uint32_t idx);
uint32_t __jn_rcheck_bucket_cap_for_test(void);
void     __jn_handle_and_rcheck_shutdown_for_test(void);
#endif

#endif /* JENNY_RT_ENABLE_HANDLE */

#endif /* JENNY_RT_HANDLE_H */
