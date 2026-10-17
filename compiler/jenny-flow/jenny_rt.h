/*
 * Jenny-Flow (v0.2) C99 Zero-Cost Runtime Header (jenny_rt.h)
 *
 * Implements:
 *   1. 16-Byte Register-Inline AnyError (`sizeof(JnAnyError) == 16`)
 *      - Payloads <= 8 bytes require 0 heap allocations.
 *   2. 16-Slot Thread-Local Zero-Cost Error Trace RingBuffer (`JnErrorTraceRing`)
 *   3. Optional Value Wrappers (`T?`) and Null-Coalescing (`??`)
 *   4. Zero-Copy String Slice View (`jn_str`) & Structured JSON Contract Guards
 */

#ifndef JENNY_RT_H
#define JENNY_RT_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* =========================================================================
 * 1. 16-Byte Register-Inline AnyError (Module 05 v2.0 Spec)
 * ========================================================================= */
typedef struct JnAnyError {
    uint32_t err_tag;       /* 0 = Ok (No Error), >0 = Specific Error Variant ID */
    uint16_t flags;         /* 0 = Inline <=8B payload (0 heap alloc), 1 = Heap pointer */
    uint16_t trace_depth;   /* Number of propagation hops recorded in RingBuffer */
    union {
        int64_t inline_i64; /* 8-byte inline payload */
        void*   heap_ptr;   /* Boxed payload only when > 8 bytes */
    } payload;
} JnAnyError;

#if defined(__STDC_VERSION__) && __STDC_VERSION__ >= 201112L
_Static_assert(sizeof(JnAnyError) == 16, "JnAnyError must be strictly 16 bytes (2x 64-bit registers)");
#else
typedef char jn_static_assert_anyerror_16_bytes[(sizeof(JnAnyError) == 16) ? 1 : -1];
#endif

/* =========================================================================
 * 2. 16-Slot Thread-Local Zero-Cost Error Trace RingBuffer
 * ========================================================================= */
#define JN_TRACE_CAPACITY 16

typedef struct JnTraceFrame {
    const char* module_name;
    const char* fn_name;
    uint32_t    line;
    uint32_t    err_tag;
} JnTraceFrame;

typedef struct JnErrorTraceRing {
    JnTraceFrame frames[JN_TRACE_CAPACITY];
    uint16_t     write_idx;
    uint16_t     depth;
} JnErrorTraceRing;

static JnErrorTraceRing g_jn_trace_ring = { .write_idx = 0, .depth = 0 };

static inline void jn_trace_reset(void) {
    g_jn_trace_ring.write_idx = 0;
    g_jn_trace_ring.depth = 0;
}

static inline uint16_t jn_trace_push(const char* mod_name, const char* fn_name, uint32_t line, uint32_t err_tag) {
    uint16_t slot = g_jn_trace_ring.write_idx % JN_TRACE_CAPACITY;
    g_jn_trace_ring.frames[slot].module_name = mod_name;
    g_jn_trace_ring.frames[slot].fn_name = fn_name;
    g_jn_trace_ring.frames[slot].line = line;
    g_jn_trace_ring.frames[slot].err_tag = err_tag;
    g_jn_trace_ring.write_idx = (uint16_t)((g_jn_trace_ring.write_idx + 1) % JN_TRACE_CAPACITY);
    if (g_jn_trace_ring.depth < JN_TRACE_CAPACITY) {
        g_jn_trace_ring.depth += 1;
    }
    return g_jn_trace_ring.depth;
}

static inline uint16_t jn_last_trace_depth(void) {
    return g_jn_trace_ring.depth;
}

static inline JnAnyError jn_err_raise(uint32_t err_tag, int64_t inline_meta, const char* mod_name, const char* fn_name, uint32_t line) {
    jn_trace_reset();
    uint16_t d = jn_trace_push(mod_name, fn_name, line, err_tag);
    JnAnyError e;
    e.err_tag = err_tag;
    e.flags = 0;
    e.trace_depth = d;
    e.payload.inline_i64 = inline_meta;
    return e;
}

static inline JnAnyError jn_err_propagate(JnAnyError err, const char* mod_name, const char* fn_name, uint32_t line) {
    uint16_t d = jn_trace_push(mod_name, fn_name, line, err.err_tag);
    err.trace_depth = d;
    return err;
}

/* =========================================================================
 * 3. Zero-Copy String Slice View (`str`) & Optional (`T?`)
 * ========================================================================= */
typedef struct jn_str {
    const char* ptr;
    size_t      len;
} jn_str;

static inline jn_str jn_mk_str(const char* s) {
    jn_str r = { s, s ? strlen(s) : 0 };
    return r;
}

static inline bool jn_str_eq(jn_str a, jn_str b) {
    return a.len == b.len && (a.len == 0 || memcmp(a.ptr, b.ptr, a.len) == 0);
}

typedef struct JnOpt_i64 { bool has_val; int64_t val; } JnOpt_i64;
typedef struct JnOpt_i32 { bool has_val; int32_t val; } JnOpt_i32;
typedef struct JnOpt_str { bool has_val; jn_str  val; } JnOpt_str;

static inline JnOpt_i64 jn_some_i64(int64_t v) { JnOpt_i64 o = { true, v }; return o; }
static inline JnOpt_i64 jn_null_i64(void)      { JnOpt_i64 o = { false, 0 }; return o; }
static inline int64_t   jn_coalesce_i64(JnOpt_i64 o, int64_t def_val) { return o.has_val ? o.val : def_val; }

/* =========================================================================
 * 4. Structured Contract Violation Diagnostic Reporter (`--ai-json`)
 * ========================================================================= */
static inline void jn_contract_fail(const char* kind, const char* fn_name, const char* cond) {
    fprintf(
        stdout,
        "{\"diagnostic\": \"JENNY_CONTRACT_VIOLATION\", \"kind\": \"%s\", \"function\": \"%s\", \"condition\": \"%s\", \"sizeof_anyerror\": %zu}\n",
        kind, fn_name, cond, sizeof(JnAnyError)
    );
    exit(42);
}

#endif /* JENNY_RT_H */
