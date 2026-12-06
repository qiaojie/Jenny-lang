#include "rt_golden.h"

#if JENNY_RT_GOLDEN_STREAM

#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>

typedef struct jn_golden_buf {
    char*  data;
    size_t len;
    size_t cap;
} jn_golden_buf_t;

typedef struct jn_golden_state {
    bool              enabled;
    uint64_t          seq;
    jn_golden_sink_fn sink;
    void*             sink_ctx;
    jn_golden_buf_t   buf;
} jn_golden_state_t;

static jn_golden_state_t g_golden = {
    .enabled = false,
    .seq = 0ULL,
    .sink = NULL,
    .sink_ctx = NULL,
    .buf = { NULL, 0u, 0u },
};

static void gbuf_reserve(jn_golden_buf_t* b, size_t extra) {
    if (b->len + extra + 1u <= b->cap) return;
    size_t ncap = b->cap == 0u ? 256u : b->cap;
    while (ncap < b->len + extra + 1u) {
        if (ncap > (SIZE_MAX / 2u)) abort();
        ncap *= 2u;
    }
    char* nd = (char*)realloc(b->data, ncap);
    if (nd == NULL) abort();
    b->data = nd;
    b->cap = ncap;
}

static void gbuf_reset(jn_golden_buf_t* b) {
    b->len = 0u;
    if (b->data != NULL) b->data[0] = '\0';
}

static void gbuf_push_ch(jn_golden_buf_t* b, char c) {
    gbuf_reserve(b, 1u);
    b->data[b->len++] = c;
    b->data[b->len] = '\0';
}

static void gbuf_push_raw(jn_golden_buf_t* b, const char* s) {
    if (s == NULL) return;
    size_t n = strlen(s);
    gbuf_reserve(b, n);
    if (n > 0u) memcpy(b->data + b->len, s, n);
    b->len += n;
    b->data[b->len] = '\0';
}

static void gbuf_push_u64(jn_golden_buf_t* b, uint64_t v) {
    char tmp[32];
    int n = snprintf(tmp, sizeof(tmp), "%" PRIu64, v);
    if (n > 0) gbuf_push_raw(b, tmp);
}

static void gbuf_push_i32(jn_golden_buf_t* b, int32_t v) {
    char tmp[32];
    int n = snprintf(tmp, sizeof(tmp), "%" PRId32, v);
    if (n > 0) gbuf_push_raw(b, tmp);
}

static void gbuf_push_escaped(jn_golden_buf_t* b, const char* s) {
    gbuf_push_ch(b, '"');
    if (s != NULL) {
        for (size_t i = 0; s[i] != '\0'; i++) {
            unsigned char ch = (unsigned char)s[i];
            switch (ch) {
                case '"':  gbuf_push_raw(b, "\\\""); break;
                case '\\': gbuf_push_raw(b, "\\\\"); break;
                case '\b': gbuf_push_raw(b, "\\b");  break;
                case '\f': gbuf_push_raw(b, "\\f");  break;
                case '\n': gbuf_push_raw(b, "\\n");  break;
                case '\r': gbuf_push_raw(b, "\\r");  break;
                case '\t': gbuf_push_raw(b, "\\t");  break;
                default:
                    if (ch < 0x20u) {
                        char esc[7];
                        (void)snprintf(esc, sizeof(esc), "\\u%04x", (unsigned)ch);
                        gbuf_push_raw(b, esc);
                    } else {
                        gbuf_push_ch(b, (char)ch);
                    }
                    break;
            }
        }
    }
    gbuf_push_ch(b, '"');
}

static void gbuf_flush_line(void) {
    gbuf_push_ch(&g_golden.buf, '\n');
    if (g_golden.sink != NULL) {
        g_golden.sink(g_golden.buf.data, g_golden.sink_ctx);
    } else {
        (void)fputs(g_golden.buf.data, stdout);
        (void)fflush(stdout);
    }
}

static const char* safe_str(const char* s, const char* fallback) {
    return (s != NULL) ? s : fallback;
}

static const char* retain_reason_str(jn_golden_retain_reason_t r) {
    switch (r) {
        case JN_GOLDEN_RETAIN_COPY:    return "copy";
        case JN_GOLDEN_RETAIN_UPGRADE: return "upgrade";
        case JN_GOLDEN_RETAIN_KA:      return "ka";
        case JN_GOLDEN_RETAIN_OTHER:   return "other";
        default: abort();
    }
}

static const char* dead_cause_str(jn_golden_dead_cause_t c) {
    switch (c) {
        case JN_GOLDEN_DEAD_RC_ZERO: return "rc_zero";
        case JN_GOLDEN_DEAD_SWEEP:   return "sweep";
        default: abort();
    }
}

static const char* weak_op_str(jn_golden_weak_op_t op) {
    switch (op) {
        case JN_GOLDEN_WEAK_CREATE:     return "create";
        case JN_GOLDEN_WEAK_INVALIDATE: return "invalidate";
        case JN_GOLDEN_WEAK_UPGRADE:    return "upgrade";
        default: abort();
    }
}

static const char* guard_op_str(jn_golden_guard_op_t op) {
    switch (op) {
        case JN_GOLDEN_GUARD_ENTER:   return "enter";
        case JN_GOLDEN_GUARD_UPGRADE: return "upgrade";
        case JN_GOLDEN_GUARD_EXIT:    return "exit";
        default: abort();
    }
}

static const char* guard_mode_str(jn_golden_guard_mode_t m) {
    switch (m) {
        case JN_GOLDEN_GMODE_READ:    return "Read";
        case JN_GOLDEN_GMODE_RESERVE: return "Reserve";
        case JN_GOLDEN_GMODE_WRITE:   return "Write";
        default: abort();
    }
}

static const char* shadow_op_str(jn_golden_shadow_op_t op) {
    switch (op) {
        case JN_GOLDEN_SHADOW_PUSH: return "push";
        case JN_GOLDEN_SHADOW_SET:  return "set";
        case JN_GOLDEN_SHADOW_POP:  return "pop";
        default: abort();
    }
}

static const char* comp_op_str(jn_golden_comp_op_t op) {
    switch (op) {
        case JN_GOLDEN_COMP_LINK:   return "link";
        case JN_GOLDEN_COMP_UNLINK: return "unlink";
        default: abort();
    }
}

static const char* comp_host_str(jn_golden_comp_host_t h) {
    switch (h) {
        case JN_GOLDEN_HOST_STACK_LOCAL:       return "stack_local";
        case JN_GOLDEN_HOST_STACK_PARAM:       return "stack_param";
        case JN_GOLDEN_HOST_STACK_TEMP:        return "stack_temp";
        case JN_GOLDEN_HOST_STACK_CLOSURE_ENV: return "stack_closure_env";
        case JN_GOLDEN_HOST_HANDLE_TABLE:      return "handle_table";
        default: abort();
    }
}

static const char* sweep_phase_str(jn_golden_sweep_phase_t p) {
    switch (p) {
        case JN_GOLDEN_SWEEP_BEGIN:  return "begin";
        case JN_GOLDEN_SWEEP_DETACH: return "detach";
        case JN_GOLDEN_SWEEP_END:    return "end";
        default: abort();
    }
}

static const char* diag_level_str(jn_golden_diag_level_t lv) {
    switch (lv) {
        case JN_GOLDEN_DIAG_MINOR:     return "minor";
        case JN_GOLDEN_DIAG_FAULT:     return "fault";
        case JN_GOLDEN_DIAG_VIOLATION: return "violation";
        default: abort();
    }
}

static const char* outcome_str(jn_golden_outcome_t o) {
    switch (o) {
        case JN_GOLDEN_OUTCOME_PASS:      return "pass";
        case JN_GOLDEN_OUTCOME_FAIL:      return "fail";
        case JN_GOLDEN_OUTCOME_FAULT:     return "fault";
        case JN_GOLDEN_OUTCOME_VIOLATION: return "violation";
        default: abort();
    }
}

void __jn_golden_set_sink(jn_golden_sink_fn fn, void* ctx) {
    g_golden.sink = fn;
    g_golden.sink_ctx = ctx;
}

void __jn_golden_begin(const char* unit, const char* gc_policy) {
    g_golden.enabled = true;
    g_golden.seq = 0ULL;
    gbuf_reset(&g_golden.buf);
    /* 严格键序：schema_version, kind, backend, unit, gc_policy */
    gbuf_push_raw(&g_golden.buf, "{\"schema_version\":1,\"kind\":\"stream_header\",\"backend\":\"c99\",\"unit\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(unit, "<unit>"));
    gbuf_push_raw(&g_golden.buf, ",\"gc_policy\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(gc_policy, "cyclic"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_end(void) {
    g_golden.enabled = false;
    g_golden.seq = 0ULL;
    free(g_golden.buf.data);
    g_golden.buf.data = NULL;
    g_golden.buf.len = 0u;
    g_golden.buf.cap = 0u;
}

bool __jn_golden_is_enabled(void) {
    return g_golden.enabled;
}

static void emit_prefix(const char* kind) {
    g_golden.seq++;
    gbuf_reset(&g_golden.buf);
    gbuf_push_raw(&g_golden.buf, "{\"seq\":");
    gbuf_push_u64(&g_golden.buf, g_golden.seq);
    gbuf_push_raw(&g_golden.buf, ",\"kind\":");
    gbuf_push_escaped(&g_golden.buf, kind);
}

void __jn_golden_emit_gc_alloc(uint64_t obj_id, const char* type_name, uint32_t type_idx, const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_alloc");
    gbuf_push_raw(&g_golden.buf, ",\"objId\":");
    gbuf_push_u64(&g_golden.buf, obj_id);
    gbuf_push_raw(&g_golden.buf, ",\"typeName\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(type_name, "<anon>"));
    gbuf_push_raw(&g_golden.buf, ",\"typeIdx\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)type_idx);
    gbuf_push_raw(&g_golden.buf, ",\"rc\":1,\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_retain(uint64_t obj_id, uint32_t rc_after, jn_golden_retain_reason_t reason, const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_retain");
    gbuf_push_raw(&g_golden.buf, ",\"objId\":");
    gbuf_push_u64(&g_golden.buf, obj_id);
    gbuf_push_raw(&g_golden.buf, ",\"rcAfter\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)rc_after);
    gbuf_push_raw(&g_golden.buf, ",\"reason\":");
    gbuf_push_escaped(&g_golden.buf, retain_reason_str(reason));
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_release(uint64_t obj_id, uint32_t rc_after, const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_release");
    gbuf_push_raw(&g_golden.buf, ",\"objId\":");
    gbuf_push_u64(&g_golden.buf, obj_id);
    gbuf_push_raw(&g_golden.buf, ",\"rcAfter\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)rc_after);
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_dead(uint64_t obj_id, const char* type_name, jn_golden_dead_cause_t cause, const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_dead");
    gbuf_push_raw(&g_golden.buf, ",\"objId\":");
    gbuf_push_u64(&g_golden.buf, obj_id);
    gbuf_push_raw(&g_golden.buf, ",\"typeName\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(type_name, "<anon>"));
    gbuf_push_raw(&g_golden.buf, ",\"cause\":");
    gbuf_push_escaped(&g_golden.buf, dead_cause_str(cause));
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_weak(
    jn_golden_weak_op_t op,
    uint64_t obj_id,
    uint32_t entry_idx,
    uint32_t gen,
    bool has_ok,
    bool ok,
    const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_weak");
    gbuf_push_raw(&g_golden.buf, ",\"op\":");
    gbuf_push_escaped(&g_golden.buf, weak_op_str(op));
    gbuf_push_raw(&g_golden.buf, ",\"objId\":");
    gbuf_push_u64(&g_golden.buf, obj_id);
    gbuf_push_raw(&g_golden.buf, ",\"entryIdx\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)entry_idx);
    gbuf_push_raw(&g_golden.buf, ",\"gen\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)gen);
    if (has_ok) {
        gbuf_push_raw(&g_golden.buf, ok ? ",\"ok\":true" : ",\"ok\":false");
    }
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_guard(
    jn_golden_guard_op_t op,
    uint64_t guard_id,
    uint64_t obj_id,
    jn_golden_guard_mode_t mode,
    const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_guard");
    gbuf_push_raw(&g_golden.buf, ",\"op\":");
    gbuf_push_escaped(&g_golden.buf, guard_op_str(op));
    gbuf_push_raw(&g_golden.buf, ",\"guardId\":");
    gbuf_push_u64(&g_golden.buf, guard_id);
    gbuf_push_raw(&g_golden.buf, ",\"objId\":");
    gbuf_push_u64(&g_golden.buf, obj_id);
    gbuf_push_raw(&g_golden.buf, ",\"mode\":");
    gbuf_push_escaped(&g_golden.buf, guard_mode_str(mode));
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_shadow(
    jn_golden_shadow_op_t op,
    uint64_t frame_id,
    const char* fn_name,
    bool has_slot_idx,
    uint32_t slot_idx,
    bool has_obj_id,
    bool obj_id_is_null,
    uint64_t obj_id,
    const char* site) {
    if (!g_golden.enabled) return;
    /* 严格键序：{ seq, kind, op, frameId, fnName?, slotIdx?, objId?, site } */
    emit_prefix("gc_shadow");
    gbuf_push_raw(&g_golden.buf, ",\"op\":");
    gbuf_push_escaped(&g_golden.buf, shadow_op_str(op));
    gbuf_push_raw(&g_golden.buf, ",\"frameId\":");
    gbuf_push_u64(&g_golden.buf, frame_id);
    if (fn_name != NULL) {
        gbuf_push_raw(&g_golden.buf, ",\"fnName\":");
        gbuf_push_escaped(&g_golden.buf, fn_name);
    }
    if (has_slot_idx) {
        gbuf_push_raw(&g_golden.buf, ",\"slotIdx\":");
        gbuf_push_u64(&g_golden.buf, (uint64_t)slot_idx);
    }
    if (has_obj_id) {
        gbuf_push_raw(&g_golden.buf, ",\"objId\":");
        if (obj_id_is_null) gbuf_push_raw(&g_golden.buf, "null");
        else gbuf_push_u64(&g_golden.buf, obj_id);
    }
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_comp_root(
    jn_golden_comp_op_t op,
    uint64_t root_id,
    jn_golden_comp_host_t host_kind,
    const char* host_name,
    int32_t type_idx,
    const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_comp_root");
    gbuf_push_raw(&g_golden.buf, ",\"op\":");
    gbuf_push_escaped(&g_golden.buf, comp_op_str(op));
    gbuf_push_raw(&g_golden.buf, ",\"rootId\":");
    gbuf_push_u64(&g_golden.buf, root_id);
    gbuf_push_raw(&g_golden.buf, ",\"hostKind\":");
    gbuf_push_escaped(&g_golden.buf, comp_host_str(host_kind));
    gbuf_push_raw(&g_golden.buf, ",\"hostName\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(host_name, "<host>"));
    gbuf_push_raw(&g_golden.buf, ",\"typeIdx\":");
    gbuf_push_i32(&g_golden.buf, type_idx);
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_safepoint_audit(
    size_t live_count,
    size_t marked_count,
    size_t unmarked_count,
    size_t missed_roots,
    size_t dangling_roots,
    size_t missed_traces,
    size_t missed_detaches,
    const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("gc_safepoint_audit");
    gbuf_push_raw(&g_golden.buf, ",\"liveCount\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)live_count);
    gbuf_push_raw(&g_golden.buf, ",\"markedCount\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)marked_count);
    gbuf_push_raw(&g_golden.buf, ",\"unmarkedCount\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)unmarked_count);
    gbuf_push_raw(&g_golden.buf, ",\"missedRoots\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)missed_roots);
    gbuf_push_raw(&g_golden.buf, ",\"danglingRoots\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)dangling_roots);
    gbuf_push_raw(&g_golden.buf, ",\"missedTraces\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)missed_traces);
    gbuf_push_raw(&g_golden.buf, ",\"missedDetaches\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)missed_detaches);
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_gc_sweep(
    jn_golden_sweep_phase_t phase,
    bool has_white_count,
    size_t white_count,
    bool has_obj_id,
    uint64_t obj_id,
    bool has_target_id,
    uint64_t target_id,
    const char* site) {
    if (!g_golden.enabled) return;
    /* 严格键序：{ seq, kind, phase, whiteCount?, objId?, targetId?, site } */
    emit_prefix("gc_sweep");
    gbuf_push_raw(&g_golden.buf, ",\"phase\":");
    gbuf_push_escaped(&g_golden.buf, sweep_phase_str(phase));
    if (has_white_count) {
        gbuf_push_raw(&g_golden.buf, ",\"whiteCount\":");
        gbuf_push_u64(&g_golden.buf, (uint64_t)white_count);
    }
    if (has_obj_id) {
        gbuf_push_raw(&g_golden.buf, ",\"objId\":");
        gbuf_push_u64(&g_golden.buf, obj_id);
    }
    if (has_target_id) {
        gbuf_push_raw(&g_golden.buf, ",\"targetId\":");
        gbuf_push_u64(&g_golden.buf, target_id);
    }
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_drop(const char* what, const char* type_name, const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("drop_event");
    gbuf_push_raw(&g_golden.buf, ",\"what\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(what, "drop"));
    gbuf_push_raw(&g_golden.buf, ",\"type\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(type_name, "<anon>"));
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_diag(jn_golden_diag_level_t level, const char* code, const char* site) {
    if (!g_golden.enabled) return;
    emit_prefix("diag_event");
    gbuf_push_raw(&g_golden.buf, ",\"level\":");
    gbuf_push_escaped(&g_golden.buf, diag_level_str(level));
    gbuf_push_raw(&g_golden.buf, ",\"code\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(code, "UNKNOWN"));
    gbuf_push_raw(&g_golden.buf, ",\"site\":");
    gbuf_push_escaped(&g_golden.buf, safe_str(site, "<unknown>"));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

void __jn_golden_emit_domain_end(size_t residual_count, size_t leaked_guard_count, jn_golden_outcome_t outcome) {
    if (!g_golden.enabled) return;
    emit_prefix("domain_end");
    gbuf_push_raw(&g_golden.buf, ",\"residualCount\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)residual_count);
    gbuf_push_raw(&g_golden.buf, ",\"leakedGuardCount\":");
    gbuf_push_u64(&g_golden.buf, (uint64_t)leaked_guard_count);
    gbuf_push_raw(&g_golden.buf, ",\"outcome\":");
    gbuf_push_escaped(&g_golden.buf, outcome_str(outcome));
    gbuf_push_ch(&g_golden.buf, '}');
    gbuf_flush_line();
}

#else

typedef int jn_rt_golden_pruned_unit_t;

#endif /* JENNY_RT_GOLDEN_STREAM */
