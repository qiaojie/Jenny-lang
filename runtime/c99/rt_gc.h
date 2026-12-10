#ifndef JENNY_RT_GC_H
#define JENNY_RT_GC_H

/* ============================================================================
 * runtime/c99/rt_gc.h —— RT-08 单线程双模式托管堆 GC 引擎
 *
 * 依据：R13 §1-§11、RT-Vol.4 §1-§5、P-12 v2.1 §3.2/§4/§5、P-04、P-40 v1.1、
 *       formal/tla/{GcRcGuard,GcTeardownK7}、formal/GcCycleAudit
 * 物理裁剪档位：
 *   JENNY_RT_GC_MODE == 0 (NONE):            整块裁除 RT-08
 *   JENNY_RT_GC_MODE == 1 (RC_ONLY_RELEASE): 仅保留 rc / weak / KA-KB / destroy_queue
 *   JENNY_RT_GC_MODE == 2 (RC_ONLY_DEBUG):   + debug_live_list / 第 5 步非递归 Tarjan SCC 环检出后清理
 *   JENNY_RT_GC_MODE == 3 (CYCLIC):          + 影子栈 / 五类复合根 / 显式工作栈标记 / 两遍清扫 / 四项安全点审计
 * ============================================================================ */

#include "rt_core.h"

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE

/* ============================================================================
 * 1. 对象头标志、边界常量与公共结构体（MODE >= 1）
 * ============================================================================ */

enum {
    JN_GC_FLAG_MARKED   = 1u << 0, /* 后备追踪可达标记位 */
    JN_GC_FLAG_HAS_WEAK = 1u << 1, /* 曾分配按需弱侧表项 */
    JN_GC_FLAG_DEAD     = 1u << 2, /* 已归零析构或清扫逐对象提交置 DEAD */
    JN_GC_FLAG_ACCESSED = 1u << 3  /* KB 活跃访问快路径标志位 */
};

#define JN_GC_ALLOC_INFO_IS_FN     ((uint8_t)0x01u)
#define JN_GC_RC_DEFAULT_MAX       ((uint32_t)0xFFFFFFFFu)
#define JN_GC_GEN_DEFAULT_MAX      ((uint32_t)0xFFFFFFFFu)
#define JN_GC_KB_READ_DEFAULT_MAX  ((uint32_t)0xFFFFFFFEu)

typedef struct jn_gc_hdr {
    JN_ALIGN8 uint32_t rc;
    uint16_t           type_idx;
    uint8_t            alloc_info;
    uint8_t            flags;
    uint32_t           weak_entry_idx;
    uint32_t           payload_offset;
    size_t             total_alloc_size;
    size_t             total_alloc_align;
    struct jn_gc_hdr*  queue_next;
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    struct jn_gc_hdr*  debug_prev;
    struct jn_gc_hdr*  debug_next;
    const char*        alloc_site;
#endif
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    JN_ALIGN8 uint64_t golden_id;
#endif
} jn_gc_hdr_t;

_Static_assert(_Alignof(jn_gc_hdr_t) == 8, "jn_gc_hdr_t must be 8-byte aligned");
_Static_assert((sizeof(jn_gc_hdr_t) % 8u) == 0u, "jn_gc_hdr_t size must be a multiple of 8");

typedef void (*jn_gc_drop_fn)(void* self);
typedef void (*jn_gc_drop_field_fn)(void* self, uint32_t field_idx);

typedef struct jn_gc_type_desc {
    const char*         type_name;
    jn_gc_drop_fn       drop_fn;
    jn_gc_drop_fn       native_teardown_fn;
    uint32_t            teardown_field_count;
    jn_gc_drop_field_fn teardown_field_fn;
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    void (*trace_fn)(void* self, jn_gc_visit_fn visit);
    void (*detach_fn)(void* self, jn_gc_detach_slot_fn detach);
#endif
} jn_gc_type_desc_t;

/* R13 §5.1：精确 8B 代际弱引用 */
typedef struct jn_gc_weak_ref {
    uint32_t entry_idx;
    uint32_t gen;
} jn_gc_weak_ref_t;

#define JN_GC_WEAK_NULL ((jn_gc_weak_ref_t){ JN_IDX_NONE, 0u })

_Static_assert(sizeof(jn_gc_weak_ref_t) == 8, "jn_gc_weak_ref_t must be 8 bytes");
_Static_assert(_Alignof(jn_gc_weak_ref_t) == 4, "jn_gc_weak_ref_t must be 4-byte aligned");

typedef enum jn_gc_guard_mode {
    JN_GC_GUARD_READ    = 0,
    JN_GC_GUARD_RESERVE = 1,
    JN_GC_GUARD_WRITE   = 2
} jn_gc_guard_mode_t;

typedef struct jn_gc_guard {
    void*              obj;
    jn_gc_guard_mode_t mode;
    bool               has_ka;
    bool               released;
    const char*        site;
    uint64_t           guard_id;
} jn_gc_guard_t;

typedef enum jn_gc_teardown_phase {
    JN_GC_TD_IDLE  = 0,
    JN_GC_TD_S2_1  = 1,
    JN_GC_TD_S2_2  = 2,
    JN_GC_TD_S2_3  = 3,
    JN_GC_TD_S3    = 4,
    JN_GC_TD_S4    = 5,
    JN_GC_TD_S5    = 6,
    JN_GC_TD_S6    = 7,
    JN_GC_TD_S7    = 8,
    JN_GC_TD_DONE  = 9,
    JN_GC_TD_FATAL = 10
} jn_gc_teardown_phase_t;

typedef struct jn_gc_domain_end_report {
    size_t                 residual_count;
    size_t                 leaked_guard_count;
    size_t                 residual_access_count;
    jn_gc_teardown_phase_t terminal_phase;
    bool                   has_fatal;
    jn_fault_code_t        fatal_code;
    bool                   has_first_fault;
    jn_fault_code_t        first_fault_code;
    bool                   claimed_full_cleanup;
    bool                   step22_ran;
    bool                   cycle_leak_detected;
    size_t                 cycle_component_count;
    jn_golden_outcome_t    outcome;
} jn_gc_domain_end_report_t;

/* 公共核原语（MODE >= 1） */
void     __jn_gc_register_type_table(const jn_gc_type_desc_t* table, uint32_t len);
void*    __jn_gc_alloc(uint16_t type_idx, size_t payload_size, size_t payload_align, const char* site);
void*    __jn_gc_alloc_fn(uint16_t type_idx, size_t payload_size, size_t payload_align, const char* site);
void*    __jn_gc_retain(void* obj, const char* site);
void*    __jn_gc_retain_reason(void* obj, jn_golden_retain_reason_t reason, const char* site);
void     __jn_gc_release(void* obj, const char* site);
bool     __jn_gc_is_alive(const void* obj);
uint32_t __jn_gc_ref_count(const void* obj);
bool     __jn_gc_ref_eq(const void* a, const void* b, const char* site);
uint32_t __jn_gc_ref_hash(const void* obj, const char* site);

jn_gc_weak_ref_t __jn_gc_weak_create(void* obj, const char* site);
void*            __jn_gc_weak_upgrade(jn_gc_weak_ref_t* w, const char* site);
bool             __jn_gc_weak_is_alive(jn_gc_weak_ref_t* w, const char* site);
bool             __jn_gc_weak_eq(jn_gc_weak_ref_t* a, jn_gc_weak_ref_t* b, const char* site);

jn_gc_guard_t __jn_gc_guard_enter(void* obj, jn_gc_guard_mode_t mode, const char* site);
void          __jn_gc_guard_upgrade(jn_gc_guard_t* guard, const char* site);
void          __jn_gc_guard_exit(jn_gc_guard_t* guard, const char* site);
void          __jn_gc_write_check(void* obj, const char* site);

void __jn_gc_drain_pending_free(void);
void __jn_gc_domain_teardown(const char* site, jn_gc_domain_end_report_t* out_report);
void __jn_gc_domain_reopen(const char* site);

/* ============================================================================
 * 2. 完整追踪模式（MODE == 3：影子栈、五类复合根、工作栈标记、两遍清扫）
 * ============================================================================ */

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC

typedef struct jn_gc_shadow_frame {
    struct jn_gc_shadow_frame* prev;
    uint32_t                   count;
    void**                     slots;
    const char*                fn_name;
    const char*                site;
    bool                       popped;
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    uint64_t                   frame_id;
#endif
} jn_gc_shadow_frame_t;

typedef enum jn_gc_comp_host_kind {
    JN_GC_HOST_STACK_LOCAL       = 0,
    JN_GC_HOST_STACK_PARAM       = 1,
    JN_GC_HOST_STACK_TEMP        = 2,
    JN_GC_HOST_STACK_CLOSURE_ENV = 3,
    JN_GC_HOST_HANDLE_TABLE      = 4
} jn_gc_comp_host_kind_t;

typedef struct jn_gc_comp_root {
    struct jn_gc_comp_root* prev;
    struct jn_gc_comp_root* next;
    void*                   host_ptr;
    int32_t                 type_idx;
    jn_gc_comp_host_kind_t  host_kind;
    const char*             host_name;
    const char*             site;
    bool                    unlinked;
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    uint64_t                root_id;
#endif
} jn_gc_comp_root_t;

typedef struct jn_gc_collect_result {
    size_t white_count;
    size_t collected_count;
    size_t marked_count;
} jn_gc_collect_result_t;

void __jn_gc_shadow_push(jn_gc_shadow_frame_t* frame, const char* fn_name, void** slots, uint32_t count, const char* site);
void __jn_gc_shadow_set(jn_gc_shadow_frame_t* frame, uint32_t slot_idx, void* obj, const char* site);
void __jn_gc_shadow_pop(jn_gc_shadow_frame_t* frame, const char* site);

void __jn_gc_comp_link(
    jn_gc_comp_root_t* root,
    void* host_ptr,
    int32_t type_idx,
    jn_gc_comp_host_kind_t kind,
    const char* host_name,
    const char* site);
void __jn_gc_comp_unlink(jn_gc_comp_root_t* root, const char* site);

void __jn_gc_mark_push_custom(void* ptr, void (*trace_fn)(void*, jn_gc_visit_fn));
jn_gc_collect_result_t __jn_gc_collect_cycles(const char* site);

#  if JENNY_RT_AUDIT_GC
typedef struct jn_gc_audit_report {
    size_t      live_count;
    size_t      marked_count;
    size_t      unmarked_count;
    size_t      missed_roots;
    size_t      dangling_roots;
    size_t      missed_traces;
    size_t      missed_detaches;
    const char* first_violation_code;
    bool        ok;
} jn_gc_audit_report_t;

jn_gc_audit_report_t __jn_gc_safepoint_audit(const char* site);
#  endif /* JENNY_RT_AUDIT_GC */

#endif /* JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC */

/* ============================================================================
 * 3. 单测专用钩子（仅在 JENNY_RT_TEST_FATAL_TRAP 下编译，prod_all 零符号）
 * ============================================================================ */

#ifdef JENNY_RT_TEST_FATAL_TRAP
void     __jn_gc_set_caps_for_test(uint32_t rc_max, uint32_t gen_max, uint32_t kb_read_max);
void     __jn_gc_free_residual_obj_for_test(void* obj);
bool     __jn_gc_hdr_is_dead_for_test(const void* obj);
uint32_t __jn_gc_hdr_rc_for_test(const void* obj);
void     __jn_gc_domain_shutdown_for_test(void);
#  if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
void     __jn_gc_set_collect_policy_for_test(uint32_t threshold, uint32_t growth_factor);
void     __jn_gc_set_detach_fault_inject_for_test(bool enable);
#  endif
#endif

#endif /* JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE */

#endif /* JENNY_RT_GC_H */
