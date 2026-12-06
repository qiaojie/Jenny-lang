#ifndef JENNY_RT_GOLDEN_H
#define JENNY_RT_GOLDEN_H

/* ============================================================================
 * runtime/c99/rt_golden.h —— schema_version: 1 黄金事件流发射器（13 类封闭事件）
 *
 * 依据：P-12 v2.1 §5、RT-Vol.4 §5、compiler/runtime/golden_stream.ts
 * 依赖边界：仅依赖 rt_config.h（无环 DAG 底座）；JENNY_RT_GOLDEN_STREAM == 0 时
 *          全部接口编译为 static inline 空操作，0 外部符号、0 运行期开销。
 * ============================================================================ */

#include "rt_config.h"

typedef enum jn_golden_retain_reason {
    JN_GOLDEN_RETAIN_COPY    = 0,
    JN_GOLDEN_RETAIN_UPGRADE = 1,
    JN_GOLDEN_RETAIN_KA      = 2,
    JN_GOLDEN_RETAIN_OTHER   = 3
} jn_golden_retain_reason_t;

typedef enum jn_golden_dead_cause {
    JN_GOLDEN_DEAD_RC_ZERO = 0,
    JN_GOLDEN_DEAD_SWEEP   = 1
} jn_golden_dead_cause_t;

typedef enum jn_golden_weak_op {
    JN_GOLDEN_WEAK_CREATE     = 0,
    JN_GOLDEN_WEAK_INVALIDATE = 1,
    JN_GOLDEN_WEAK_UPGRADE    = 2
} jn_golden_weak_op_t;

typedef enum jn_golden_guard_op {
    JN_GOLDEN_GUARD_ENTER   = 0,
    JN_GOLDEN_GUARD_UPGRADE = 1,
    JN_GOLDEN_GUARD_EXIT    = 2
} jn_golden_guard_op_t;

typedef enum jn_golden_guard_mode {
    JN_GOLDEN_GMODE_READ    = 0,
    JN_GOLDEN_GMODE_RESERVE = 1,
    JN_GOLDEN_GMODE_WRITE   = 2
} jn_golden_guard_mode_t;

typedef enum jn_golden_shadow_op {
    JN_GOLDEN_SHADOW_PUSH = 0,
    JN_GOLDEN_SHADOW_SET  = 1,
    JN_GOLDEN_SHADOW_POP  = 2
} jn_golden_shadow_op_t;

typedef enum jn_golden_comp_op {
    JN_GOLDEN_COMP_LINK   = 0,
    JN_GOLDEN_COMP_UNLINK = 1
} jn_golden_comp_op_t;

typedef enum jn_golden_comp_host {
    JN_GOLDEN_HOST_STACK_LOCAL       = 0,
    JN_GOLDEN_HOST_STACK_PARAM       = 1,
    JN_GOLDEN_HOST_STACK_TEMP        = 2,
    JN_GOLDEN_HOST_STACK_CLOSURE_ENV = 3,
    JN_GOLDEN_HOST_HANDLE_TABLE      = 4
} jn_golden_comp_host_t;

typedef enum jn_golden_sweep_phase {
    JN_GOLDEN_SWEEP_BEGIN  = 0,
    JN_GOLDEN_SWEEP_DETACH = 1,
    JN_GOLDEN_SWEEP_END    = 2
} jn_golden_sweep_phase_t;

typedef enum jn_golden_diag_level {
    JN_GOLDEN_DIAG_MINOR     = 0,
    JN_GOLDEN_DIAG_FAULT     = 1,
    JN_GOLDEN_DIAG_VIOLATION = 2
} jn_golden_diag_level_t;

typedef enum jn_golden_outcome {
    JN_GOLDEN_OUTCOME_PASS      = 0,
    JN_GOLDEN_OUTCOME_FAIL      = 1,
    JN_GOLDEN_OUTCOME_FAULT     = 2,
    JN_GOLDEN_OUTCOME_VIOLATION = 3
} jn_golden_outcome_t;

typedef void (*jn_golden_sink_fn)(const char* line_with_nl, void* ctx);

#if JENNY_RT_GOLDEN_STREAM

void __jn_golden_set_sink(jn_golden_sink_fn fn, void* ctx);
void __jn_golden_begin(const char* unit, const char* gc_policy);
void __jn_golden_end(void);
bool __jn_golden_is_enabled(void);

void __jn_golden_emit_gc_alloc(uint64_t obj_id, const char* type_name, uint32_t type_idx, const char* site);
void __jn_golden_emit_gc_retain(uint64_t obj_id, uint32_t rc_after, jn_golden_retain_reason_t reason, const char* site);
void __jn_golden_emit_gc_release(uint64_t obj_id, uint32_t rc_after, const char* site);
void __jn_golden_emit_gc_dead(uint64_t obj_id, const char* type_name, jn_golden_dead_cause_t cause, const char* site);
void __jn_golden_emit_gc_weak(
    jn_golden_weak_op_t op,
    uint64_t obj_id,
    uint32_t entry_idx,
    uint32_t gen,
    bool has_ok,
    bool ok,
    const char* site);
void __jn_golden_emit_gc_guard(
    jn_golden_guard_op_t op,
    uint64_t guard_id,
    uint64_t obj_id,
    jn_golden_guard_mode_t mode,
    const char* site);
void __jn_golden_emit_gc_shadow(
    jn_golden_shadow_op_t op,
    uint64_t frame_id,
    const char* fn_name,
    bool has_slot_idx,
    uint32_t slot_idx,
    bool has_obj_id,
    bool obj_id_is_null,
    uint64_t obj_id,
    const char* site);
void __jn_golden_emit_gc_comp_root(
    jn_golden_comp_op_t op,
    uint64_t root_id,
    jn_golden_comp_host_t host_kind,
    const char* host_name,
    int32_t type_idx,
    const char* site);
void __jn_golden_emit_gc_safepoint_audit(
    size_t live_count,
    size_t marked_count,
    size_t unmarked_count,
    size_t missed_roots,
    size_t dangling_roots,
    size_t missed_traces,
    size_t missed_detaches,
    const char* site);
void __jn_golden_emit_gc_sweep(
    jn_golden_sweep_phase_t phase,
    bool has_white_count,
    size_t white_count,
    bool has_obj_id,
    uint64_t obj_id,
    bool has_target_id,
    uint64_t target_id,
    const char* site);
void __jn_golden_emit_drop(const char* what, const char* type_name, const char* site);
void __jn_golden_emit_diag(jn_golden_diag_level_t level, const char* code, const char* site);
void __jn_golden_emit_domain_end(size_t residual_count, size_t leaked_guard_count, jn_golden_outcome_t outcome);

#else /* JENNY_RT_GOLDEN_STREAM == 0：全空操作物理裁剪 */

static inline void __jn_golden_set_sink(jn_golden_sink_fn fn, void* ctx) { (void)fn; (void)ctx; }
static inline void __jn_golden_begin(const char* unit, const char* gc_policy) { (void)unit; (void)gc_policy; }
static inline void __jn_golden_end(void) {}
static inline bool __jn_golden_is_enabled(void) { return false; }

static inline void __jn_golden_emit_gc_alloc(uint64_t a, const char* b, uint32_t c, const char* d) {
    (void)a; (void)b; (void)c; (void)d;
}
static inline void __jn_golden_emit_gc_retain(uint64_t a, uint32_t b, jn_golden_retain_reason_t c, const char* d) {
    (void)a; (void)b; (void)c; (void)d;
}
static inline void __jn_golden_emit_gc_release(uint64_t a, uint32_t b, const char* c) {
    (void)a; (void)b; (void)c;
}
static inline void __jn_golden_emit_gc_dead(uint64_t a, const char* b, jn_golden_dead_cause_t c, const char* d) {
    (void)a; (void)b; (void)c; (void)d;
}
static inline void __jn_golden_emit_gc_weak(
    jn_golden_weak_op_t a, uint64_t b, uint32_t c, uint32_t d, bool e, bool f, const char* g) {
    (void)a; (void)b; (void)c; (void)d; (void)e; (void)f; (void)g;
}
static inline void __jn_golden_emit_gc_guard(
    jn_golden_guard_op_t a, uint64_t b, uint64_t c, jn_golden_guard_mode_t d, const char* e) {
    (void)a; (void)b; (void)c; (void)d; (void)e;
}
static inline void __jn_golden_emit_gc_shadow(
    jn_golden_shadow_op_t a, uint64_t b, const char* c, bool d, uint32_t e, bool f, bool g, uint64_t h, const char* i) {
    (void)a; (void)b; (void)c; (void)d; (void)e; (void)f; (void)g; (void)h; (void)i;
}
static inline void __jn_golden_emit_gc_comp_root(
    jn_golden_comp_op_t a, uint64_t b, jn_golden_comp_host_t c, const char* d, int32_t e, const char* f) {
    (void)a; (void)b; (void)c; (void)d; (void)e; (void)f;
}
static inline void __jn_golden_emit_gc_safepoint_audit(
    size_t a, size_t b, size_t c, size_t d, size_t e, size_t f, size_t g, const char* h) {
    (void)a; (void)b; (void)c; (void)d; (void)e; (void)f; (void)g; (void)h;
}
static inline void __jn_golden_emit_gc_sweep(
    jn_golden_sweep_phase_t a, bool b, size_t c, bool d, uint64_t e, bool f, uint64_t g, const char* h) {
    (void)a; (void)b; (void)c; (void)d; (void)e; (void)f; (void)g; (void)h;
}
static inline void __jn_golden_emit_drop(const char* a, const char* b, const char* c) {
    (void)a; (void)b; (void)c;
}
static inline void __jn_golden_emit_diag(jn_golden_diag_level_t a, const char* b, const char* c) {
    (void)a; (void)b; (void)c;
}
static inline void __jn_golden_emit_domain_end(size_t a, size_t b, jn_golden_outcome_t c) {
    (void)a; (void)b; (void)c;
}

#endif /* JENNY_RT_GOLDEN_STREAM */

#endif /* JENNY_RT_GOLDEN_H */
