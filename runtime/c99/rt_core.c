#if !defined(_WIN32)
#  define _DEFAULT_SOURCE
#  define _POSIX_C_SOURCE 200809L
#endif

#include "rt_core.h"
#if JENNY_RT_ENABLE_FRAME_STACK
#  include "rt_stack.h"
#endif

#include <stdio.h>
#include <stdlib.h>

#if defined(_WIN32)
#  define WIN32_LEAN_AND_MEAN
#  include <malloc.h>
#  include <windows.h>
#else
#  if !JENNY_RT_SINGLE_THREADED
#    include <pthread.h>
#  endif
#endif

/* ============================================================================
 * 跨平台轻量互斥锁（仅在 JENNY_RT_SINGLE_THREADED == 0 时生效）
 * ============================================================================ */

#if !JENNY_RT_SINGLE_THREADED
#  if defined(_WIN32)
typedef SRWLOCK jn_mutex_t;
#    define JN_MUTEX_INIT SRWLOCK_INIT
static inline void jn_mutex_lock(jn_mutex_t* m)   { AcquireSRWLockExclusive(m); }
static inline void jn_mutex_unlock(jn_mutex_t* m) { ReleaseSRWLockExclusive(m); }
#  else
typedef pthread_mutex_t jn_mutex_t;
#    define JN_MUTEX_INIT PTHREAD_MUTEX_INITIALIZER
static inline void jn_mutex_lock(jn_mutex_t* m)   { (void)pthread_mutex_lock(m); }
static inline void jn_mutex_unlock(jn_mutex_t* m) { (void)pthread_mutex_unlock(m); }
#  endif
#endif

/* ============================================================================
 * 1. RT-03b：FaultCode 18 项全集名表、域上下文与故障拆除引擎
 * ============================================================================ */

static const char* const g_fault_names[JN_FAULT_COUNT] = {
    "INTEGER_OVERFLOW",
    "DIVIDE_BY_ZERO",
    "INDEX_OUT_OF_BOUNDS",
    "BAD_LENGTH",
    "CONTRACT_VIOLATION",
    "REFCOUNT_OVERFLOW",
    "OUT_OF_MEMORY",
    "STACK_OVERFLOW",
    "RUNTIME_BORROW_VIOLATION",
    "BORROW_COUNT_OVERFLOW",
    "ARENA_STALE_ACCESS",
    "HANDLE_POOL_DESTROYING",
    "HANDLE_DESTROY_WITH_LIVE_GUARD",
    "FAULT_DURING_TEARDOWN",
    "DOMAIN_SEALED_ACCESS",
    "GC_CYCLE_LEAK_DETECTED",
    "EXCLUSIVE_VIOLATION",
    "FFI_BOUNDARY_FAULT",
    "FORMAT_ERROR_IN_MEMORY",
};

static const jn_fault_level_t g_fault_levels[JN_FAULT_COUNT] = {
    JN_FAULT_LEVEL_RECOVERABLE, /* INTEGER_OVERFLOW */
    JN_FAULT_LEVEL_RECOVERABLE, /* DIVIDE_BY_ZERO */
    JN_FAULT_LEVEL_RECOVERABLE, /* INDEX_OUT_OF_BOUNDS */
    JN_FAULT_LEVEL_RECOVERABLE, /* BAD_LENGTH */
    JN_FAULT_LEVEL_RECOVERABLE, /* CONTRACT_VIOLATION */
    JN_FAULT_LEVEL_RECOVERABLE, /* REFCOUNT_OVERFLOW */
    JN_FAULT_LEVEL_FATAL,       /* OUT_OF_MEMORY */
    JN_FAULT_LEVEL_FATAL,       /* STACK_OVERFLOW */
    JN_FAULT_LEVEL_RECOVERABLE, /* RUNTIME_BORROW_VIOLATION */
    JN_FAULT_LEVEL_RECOVERABLE, /* BORROW_COUNT_OVERFLOW */
    JN_FAULT_LEVEL_RECOVERABLE, /* ARENA_STALE_ACCESS */
    JN_FAULT_LEVEL_FATAL,       /* HANDLE_POOL_DESTROYING */
    JN_FAULT_LEVEL_MINOR,       /* HANDLE_DESTROY_WITH_LIVE_GUARD */
    JN_FAULT_LEVEL_FATAL,       /* FAULT_DURING_TEARDOWN */
    JN_FAULT_LEVEL_FATAL,       /* DOMAIN_SEALED_ACCESS */
    JN_FAULT_LEVEL_MINOR,       /* GC_CYCLE_LEAK_DETECTED */
    JN_FAULT_LEVEL_RECOVERABLE, /* EXCLUSIVE_VIOLATION */
    JN_FAULT_LEVEL_FATAL,       /* FFI_BOUNDARY_FAULT */
    JN_FAULT_LEVEL_RECOVERABLE, /* FORMAT_ERROR_IN_MEMORY */
};

static jn_domain_ctx_t g_domain = {
    .domain_id = 1ULL,
    .cleanup_top = NULL,
    .step_trap_top = NULL,
    .fatal_reset_hook = NULL,
    .in_teardown = 0u,
    .fatal_diag_emitted = false,
    .test_trap_active = false,
    .test_trap_env = NULL,
#ifdef JENNY_RT_TEST_FATAL_TRAP
    .fatal_trap_active = false,
    .fatal_trap_env = NULL,
#endif
    .strict_handles = false,
    .strict_gc_cycles = false,
    .minor_count = 0u,
    .last_minor_code = JN_FAULT_INTEGER_OVERFLOW,
    .last_fault = { JN_FAULT_INTEGER_OVERFLOW, JN_FAULT_INTEGER_OVERFLOW, JN_FAULT_LEVEL_NONE, NULL, NULL },
};

static jn_telemetry_sink_fn g_telemetry_sink = NULL;
static void*                g_telemetry_ctx  = NULL;

const char* __jn_fault_code_name(jn_fault_code_t code) {
    if ((unsigned)code >= (unsigned)JN_FAULT_COUNT) {
        fprintf(stderr, "[jenny_rt] internal error: unknown FaultCode %u\n", (unsigned)code);
        abort();
    }
    return g_fault_names[(unsigned)code];
}

jn_fault_level_t __jn_fault_code_level(jn_fault_code_t code) {
    if ((unsigned)code >= (unsigned)JN_FAULT_COUNT) {
        fprintf(stderr, "[jenny_rt] internal error: unknown FaultCode %u\n", (unsigned)code);
        abort();
    }
    return g_fault_levels[(unsigned)code];
}

jn_domain_ctx_t* __jn_current_domain(void) {
    return &g_domain;
}

void __jn_cleanup_push(jn_cleanup_frame_t* frame) {
    if (frame == NULL) abort();
    frame->prev = g_domain.cleanup_top;
    g_domain.cleanup_top = frame;
}

void __jn_cleanup_pop(jn_cleanup_frame_t* frame) {
    if (frame == NULL || g_domain.cleanup_top != frame) {
        fprintf(stderr, "[jenny_rt] internal error: cleanup frame stack mismatch\n");
        abort();
    }
    g_domain.cleanup_top = frame->prev;
    frame->prev = NULL;
}

void __jn_step_trap_push(jn_step_trap_t* trap) {
    if (trap == NULL) abort();
    trap->prev = g_domain.step_trap_top;
    trap->saved_cleanup_top = g_domain.cleanup_top;
    g_domain.step_trap_top = trap;
}

void __jn_step_trap_pop(jn_step_trap_t* trap) {
    if (trap == NULL || g_domain.step_trap_top != trap) {
        fprintf(stderr, "[jenny_rt] internal error: step trap stack mismatch\n");
        abort();
    }
    g_domain.step_trap_top = trap->prev;
    trap->prev = NULL;
}

void __jn_set_fatal_reset_hook(jn_fatal_reset_hook_fn fn) {
    g_domain.fatal_reset_hook = fn;
}

void __jn_test_trap_begin(jmp_buf* env) {
    g_domain.test_trap_active = (env != NULL);
    g_domain.test_trap_env = env;
}

void __jn_test_trap_end(void) {
    g_domain.test_trap_active = false;
    g_domain.test_trap_env = NULL;
}

void __jn_domain_reset_for_next_test(bool strict_handles, bool strict_gc_cycles) {
    g_domain.domain_id++;
    if (g_domain.domain_id == JN_DOMAIN_UNBOUND) {
        g_domain.domain_id = 1ULL;
    }
    g_domain.cleanup_top = NULL;
    g_domain.step_trap_top = NULL;
    g_domain.in_teardown = 0u;
    g_domain.fatal_diag_emitted = false;
    g_domain.test_trap_active = false;
    g_domain.test_trap_env = NULL;
    g_domain.strict_handles = strict_handles;
    g_domain.strict_gc_cycles = strict_gc_cycles;
    g_domain.minor_count = 0u;
    g_domain.last_minor_code = (jn_fault_code_t)0;
    memset(&g_domain.last_fault, 0, sizeof(g_domain.last_fault));
#if JENNY_RT_ENABLE_FRAME_STACK
    __jn_stack_domain_teardown();
#endif
}

JN_NORETURN void __jn_fault_fatal(jn_fault_code_t code, const char* detail, const char* site) {
    const char* name = ((unsigned)code < (unsigned)JN_FAULT_COUNT) ? g_fault_names[(unsigned)code] : "UNKNOWN_FAULT";
    g_domain.last_fault.code = code;
    g_domain.last_fault.level = JN_FAULT_LEVEL_FATAL;
    g_domain.last_fault.site = site;
    g_domain.last_fault.detail = detail;
    /* 规范 R13 §4.2 第 4 步：经无环回调复位 destroying 等状态，绝不反向 include rt_gc.h */
    if (g_domain.fatal_reset_hook != NULL) {
        g_domain.fatal_reset_hook();
    }
    /* 对齐 jrt commitTeardownFatal：同轮致命拆除仅首次发射 1 条 diag_event(level="fault") */
    if (!g_domain.fatal_diag_emitted) {
        g_domain.fatal_diag_emitted = true;
        __jn_golden_emit_diag(JN_GOLDEN_DIAG_FAULT, name, site != NULL ? site : "<unknown>");
    }
#ifdef JENNY_RT_TEST_FATAL_TRAP
    if (g_domain.fatal_trap_active && g_domain.fatal_trap_env != NULL) {
        g_domain.in_teardown = 0u;
        g_domain.cleanup_top = NULL;
        g_domain.step_trap_top = NULL;
        longjmp(*g_domain.fatal_trap_env, 1);
    }
#endif
    fprintf(stderr, "[jenny_rt FATAL] %s at %s: %s\n",
            name,
            site != NULL ? site : "<unknown>",
            detail != NULL ? detail : "");
    fflush(stderr);
    abort();
}

JN_NORETURN void __jn_fault_recoverable(jn_fault_code_t code, const char* detail, const char* site) {
    if ((unsigned)code >= (unsigned)JN_FAULT_COUNT) {
        fprintf(stderr, "[jenny_rt] internal error: unknown recoverable FaultCode %u\n", (unsigned)code);
        abort();
    }
    /* 设计卡 FC-8（D332 / B3 K7）：拆除期间再触发任何可恢复故障，绝不走 step_trap，立即升格致命级 FAULT_DURING_TEARDOWN */
    if (g_domain.in_teardown > 0u) {
        g_domain.last_fault.escalated_from = code;
        __jn_fault_fatal(JN_FAULT_FAULT_DURING_TEARDOWN, detail, site);
    }

    g_domain.last_fault.code = code;
    g_domain.last_fault.escalated_from = code;
    g_domain.last_fault.level = JN_FAULT_LEVEL_RECOVERABLE;
    g_domain.last_fault.site = site;
    g_domain.last_fault.detail = detail;

    /* 受控单步续点捕获（destroy_queue / sweep / 域退出第 2~5 步）：仅清理到 saved_cleanup_top 后返给续点循环 */
    if (g_domain.step_trap_top != NULL) {
        jn_step_trap_t* trap = g_domain.step_trap_top;
        g_domain.step_trap_top = trap->prev;
        trap->prev = NULL;
        trap->caught = g_domain.last_fault;
        g_domain.in_teardown++;
        while (g_domain.cleanup_top != NULL && g_domain.cleanup_top != trap->saved_cleanup_top) {
            jn_cleanup_frame_t* top = g_domain.cleanup_top;
            g_domain.cleanup_top = top->prev;
            top->prev = NULL;
            if (top->cleanup_fn != NULL) {
                top->cleanup_fn(top->frame_ctx);
            }
        }
        g_domain.in_teardown--;
        longjmp(trap->env, 1);
    }

    /* 生产态（无测试锚点）：按 RT-Vol.2 §2.1 打印零裸地址诊断并以非零码终止 */
    if (!g_domain.test_trap_active || g_domain.test_trap_env == NULL) {
        fprintf(stderr, "[jenny_rt FAULT] %s at %s: %s\n",
                g_fault_names[(unsigned)code],
                site != NULL ? site : "<unknown>",
                detail != NULL ? detail : "");
        fflush(stderr);
        exit(1);
    }

    /* 单测域隔离：沿 cleanup_top LIFO 清理（期间置 in_teardown > 0） */
    g_domain.in_teardown++;
    while (g_domain.cleanup_top != NULL) {
        jn_cleanup_frame_t* top = g_domain.cleanup_top;
        g_domain.cleanup_top = top->prev;
        top->prev = NULL;
        if (top->cleanup_fn != NULL) {
            top->cleanup_fn(top->frame_ctx);
        }
    }
    g_domain.in_teardown--;
    longjmp(*g_domain.test_trap_env, 1);
}

void __jn_fault_minor_record(jn_fault_code_t code, const char* detail, const char* site) {
    (void)detail;
    if ((unsigned)code >= (unsigned)JN_FAULT_COUNT) {
        fprintf(stderr, "[jenny_rt] internal error: unknown minor FaultCode %u\n", (unsigned)code);
        abort();
    }
    g_domain.minor_count++;
    g_domain.last_minor_code = code;
    __jn_golden_emit_diag(JN_GOLDEN_DIAG_MINOR, g_fault_names[(unsigned)code], site != NULL ? site : "<unknown>");
}

void __jn_fault_minor(jn_fault_code_t code, const char* detail, const char* site) {
    __jn_fault_minor_record(code, detail, site);
    if ((code == JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD && g_domain.strict_handles) ||
        (code == JN_FAULT_GC_CYCLE_LEAK_DETECTED && g_domain.strict_gc_cycles)) {
        __jn_fault_recoverable(code, detail, site);
    }
}

JN_NORETURN void __jn_panic_oob(int64_t index, int64_t len, const char* site) {
    (void)index;
    (void)len;
    __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "index out of bounds", site);
}

JN_NORETURN void __jn_panic_bad_length(int64_t len, const char* site) {
    (void)len;
    __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "bad allocation or slice length", site);
}

JN_NORETURN void __jn_panic_arith(jn_fault_code_t code, const char* detail, const char* site) {
    /* 设计卡 FC-9：算术冷路径只接受 INTEGER_OVERFLOW / DIVIDE_BY_ZERO */
    if (code != JN_FAULT_INTEGER_OVERFLOW && code != JN_FAULT_DIVIDE_BY_ZERO) {
        fprintf(stderr, "[jenny_rt] internal error: invalid arith fault code %u\n", (unsigned)code);
        abort();
    }
    __jn_fault_recoverable(code, detail, site);
}

void __jn_set_telemetry_sink(jn_telemetry_sink_fn fn, void* ctx) {
    g_telemetry_sink = fn;
    g_telemetry_ctx = ctx;
}

typedef struct jn_json_buf {
    char*  data;
    size_t len;
    size_t cap;
} jn_json_buf_t;

static void json_buf_push_ch(jn_json_buf_t* b, char c) {
    if (b->len + 1u >= b->cap) {
        size_t ncap = b->cap == 0u ? 256u : b->cap * 2u;
        char* nd = (char*)realloc(b->data, ncap);
        if (nd == NULL) abort();
        b->data = nd;
        b->cap = ncap;
    }
    b->data[b->len++] = c;
    b->data[b->len] = '\0';
}

static void json_buf_push_raw(jn_json_buf_t* b, const char* s) {
    if (s == NULL) return;
    for (size_t i = 0; s[i] != '\0'; i++) json_buf_push_ch(b, s[i]);
}

static void json_buf_push_escaped(jn_json_buf_t* b, const char* s) {
    json_buf_push_ch(b, '"');
    if (s != NULL) {
        for (size_t i = 0; s[i] != '\0'; i++) {
            unsigned char ch = (unsigned char)s[i];
            switch (ch) {
                case '"':  json_buf_push_raw(b, "\\\""); break;
                case '\\': json_buf_push_raw(b, "\\\\"); break;
                case '\n': json_buf_push_raw(b, "\\n");  break;
                case '\r': json_buf_push_raw(b, "\\r");  break;
                case '\t': json_buf_push_raw(b, "\\t");  break;
                default:
                    if (ch < 0x20u) {
                        char esc[7];
                        (void)snprintf(esc, sizeof(esc), "\\u%04x", (unsigned)ch);
                        json_buf_push_raw(b, esc);
                    } else {
                        json_buf_push_ch(b, (char)ch);
                    }
                    break;
            }
        }
    }
    json_buf_push_ch(b, '"');
}

JN_NORETURN void __jn_contract_fail(
    const char* kind,
    const char* module,
    const char* fn_name,
    const char* expr,
    const char* loc,
    const char* fix_recipe) {
    jn_json_buf_t jb = { NULL, 0u, 0u };
    json_buf_push_raw(&jb, "{\"event\":\"CONTRACT_VIOLATION\",\"kind\":");
    json_buf_push_escaped(&jb, kind != NULL ? kind : "requires");
    json_buf_push_raw(&jb, ",\"module\":");
    json_buf_push_escaped(&jb, module != NULL ? module : "");
    json_buf_push_raw(&jb, ",\"fn\":");
    json_buf_push_escaped(&jb, fn_name != NULL ? fn_name : "");
    json_buf_push_raw(&jb, ",\"expr\":");
    json_buf_push_escaped(&jb, expr != NULL ? expr : "");
    json_buf_push_raw(&jb, ",\"loc\":");
    json_buf_push_escaped(&jb, loc != NULL ? loc : "");
    json_buf_push_raw(&jb, ",\"fix_recipe\":");
    json_buf_push_escaped(&jb, fix_recipe != NULL ? fix_recipe : "");
    json_buf_push_ch(&jb, '}');

    if (g_telemetry_sink != NULL) {
        g_telemetry_sink(jb.data, g_telemetry_ctx);
    } else {
        fprintf(stderr, "%s\n", jb.data);
        fflush(stderr);
    }
    free(jb.data);
    __jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, expr, loc);
}

/* ============================================================================
 * 2. RT-01：基础对齐内存分配器与确定性活块审计
 * ============================================================================ */

static inline bool jn_is_pow2(size_t x) {
    return x != 0u && (x & (x - 1u)) == 0u;
}

#if JENNY_RT_AUDIT_ALLOC

typedef struct jn_audit_slot {
    uintptr_t   key;   /* 0 = empty, 1 = tombstone, else real ptr */
    size_t      size;
    size_t      align;
    const char* site;
} jn_audit_slot_t;

static jn_audit_slot_t* g_audit_slots   = NULL;
static size_t           g_audit_cap     = 0u;
static size_t           g_audit_used    = 0u;
static size_t           g_audit_live    = 0u;
static size_t           g_audit_bytes   = 0u;
#  if !JENNY_RT_SINGLE_THREADED
static jn_mutex_t       g_audit_mutex   = JN_MUTEX_INIT;
#  endif

static inline size_t audit_hash(uintptr_t p) {
    uint64_t x = (uint64_t)p;
    x ^= x >> 33;
    x *= 0xff51afd7ed558ccdULL;
    x ^= x >> 33;
    return (size_t)x;
}

static void audit_rehash(size_t new_cap) {
    jn_audit_slot_t* ns = (jn_audit_slot_t*)calloc(new_cap, sizeof(jn_audit_slot_t));
    if (ns == NULL) abort();
    size_t mask = new_cap - 1u;
    for (size_t i = 0; i < g_audit_cap; i++) {
        uintptr_t k = g_audit_slots[i].key;
        if (k > 1u) {
            size_t idx = audit_hash(k) & mask;
            while (ns[idx].key != 0u) idx = (idx + 1u) & mask;
            ns[idx] = g_audit_slots[i];
        }
    }
    free(g_audit_slots);
    g_audit_slots = ns;
    g_audit_cap = new_cap;
    g_audit_used = g_audit_live;
}

static void audit_record_alloc(void* ptr, size_t size, size_t align, const char* site) {
    uintptr_t k = (uintptr_t)ptr;
    if (k <= 1u) abort();
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&g_audit_mutex);
#  endif
    if (g_audit_cap == 0u) {
        audit_rehash(128u);
    } else if ((g_audit_used + 1u) * 10u >= g_audit_cap * 7u) {
        size_t next_cap = (g_audit_live * 2u >= g_audit_cap) ? (g_audit_cap * 2u) : g_audit_cap;
        audit_rehash(next_cap);
    }
    size_t mask = g_audit_cap - 1u;
    size_t idx = audit_hash(k) & mask;
    size_t first_tomb = (size_t)-1;
    for (;;) {
        uintptr_t ek = g_audit_slots[idx].key;
        if (ek == 0u) {
            size_t dst = (first_tomb != (size_t)-1) ? first_tomb : idx;
            if (g_audit_slots[dst].key == 0u) g_audit_used++;
            g_audit_slots[dst].key = k;
            g_audit_slots[dst].size = size;
            g_audit_slots[dst].align = align;
            g_audit_slots[dst].site = site != NULL ? site : "<alloc>";
            g_audit_live++;
            g_audit_bytes += size;
            break;
        }
        if (ek == 1u && first_tomb == (size_t)-1) {
            first_tomb = idx;
        } else if (ek == k) {
            fprintf(stderr, "[jenny_rt AUDIT] duplicate live block recorded at %s (size=%zu)\n",
                    site != NULL ? site : "<alloc>", size);
            abort();
        }
        idx = (idx + 1u) & mask;
    }
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_unlock(&g_audit_mutex);
#  endif
}

static void audit_record_free(uintptr_t k, size_t size, size_t align, const char* site) {
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&g_audit_mutex);
#  endif
    if (g_audit_cap == 0u) {
        fprintf(stderr, "[jenny_rt AUDIT] free of unknown block at %s (size=%zu align=%zu)\n",
                site != NULL ? site : "<free>", size, align);
        abort();
    }
    size_t mask = g_audit_cap - 1u;
    size_t idx = audit_hash(k) & mask;
    for (;;) {
        uintptr_t ek = g_audit_slots[idx].key;
        if (ek == 0u) {
            fprintf(stderr, "[jenny_rt AUDIT] double free or unknown block at %s (size=%zu align=%zu)\n",
                    site != NULL ? site : "<free>", size, align);
            abort();
        }
        if (ek == k) {
            if (g_audit_slots[idx].size != size || g_audit_slots[idx].align != align) {
                fprintf(stderr, "[jenny_rt AUDIT] free layout mismatch at %s: got (%zu,%zu), recorded (%zu,%zu) from %s\n",
                        site != NULL ? site : "<free>", size, align,
                        g_audit_slots[idx].size, g_audit_slots[idx].align, g_audit_slots[idx].site);
                abort();
            }
            g_audit_slots[idx].key = 1u;
            g_audit_live--;
            g_audit_bytes -= size;
            break;
        }
        idx = (idx + 1u) & mask;
    }
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_unlock(&g_audit_mutex);
#  endif
}

size_t __jn_audit_live_allocs(void) {
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&g_audit_mutex);
    size_t n = g_audit_live;
    jn_mutex_unlock(&g_audit_mutex);
    return n;
#  else
    return g_audit_live;
#  endif
}

size_t __jn_audit_live_bytes(void) {
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&g_audit_mutex);
    size_t b = g_audit_bytes;
    jn_mutex_unlock(&g_audit_mutex);
    return b;
#  else
    return g_audit_bytes;
#  endif
}

void __jn_audit_dump_leaks(void) {
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&g_audit_mutex);
#  endif
    size_t seq = 0u;
    for (size_t i = 0; i < g_audit_cap; i++) {
        if (g_audit_slots[i].key > 1u) {
            seq++;
            fprintf(stderr, "  leak #%zu: site=%s size=%zu align=%zu\n",
                    seq, g_audit_slots[i].site, g_audit_slots[i].size, g_audit_slots[i].align);
        }
    }
#  if !JENNY_RT_SINGLE_THREADED
    jn_mutex_unlock(&g_audit_mutex);
#  endif
}

#endif /* JENNY_RT_AUDIT_ALLOC */

static void* raw_aligned_alloc(size_t size, size_t align) {
    if (align <= _Alignof(max_align_t)) {
        return malloc(size);
    }
#if defined(_WIN32)
    return _aligned_malloc(size, align);
#else
    void* p = NULL;
    size_t eff_align = align < sizeof(void*) ? sizeof(void*) : align;
    if (posix_memalign(&p, eff_align, size) != 0) return NULL;
    return p;
#endif
}

static void raw_aligned_free(void* ptr, size_t align) {
    if (align <= _Alignof(max_align_t)) {
        free(ptr);
        return;
    }
#if defined(_WIN32)
    _aligned_free(ptr);
#else
    free(ptr);
#endif
}

void* __jn_try_alloc_at(size_t size, size_t align, const char* site) {
    /* 设计卡 FC-1：align 必须是 2 的幂 */
    if (!jn_is_pow2(align)) {
        fprintf(stderr, "[jenny_rt] internal error: invalid alignment %zu\n", align);
        abort();
    }
    /* 设计卡 FC-2：size == 0 返回非空对齐哨兵 (void*)align */
    if (size == 0u) {
        return (void*)(uintptr_t)align;
    }
    /* C11 对象上限：超过 PTRDIFF_MAX 或与 align 相加回绕的请求直接判 OOM 返回 NULL */
    if (size > (size_t)PTRDIFF_MAX || size > SIZE_MAX - align) {
        return NULL;
    }
    void* p = raw_aligned_alloc(size, align);
    if (p == NULL) return NULL;
#if JENNY_RT_AUDIT_ALLOC
    audit_record_alloc(p, size, align, site);
#else
    (void)site;
#endif
    return p;
}

void* __jn_alloc_at(size_t size, size_t align, const char* site) {
    void* p = __jn_try_alloc_at(size, align, site);
    if (JN_UNLIKELY(p == NULL)) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "native allocation failed", site);
    }
    return p;
}

void __jn_free_at(void* ptr, size_t size, size_t align, const char* site) {
    if (!jn_is_pow2(align)) {
        fprintf(stderr, "[jenny_rt] internal error: invalid free alignment %zu\n", align);
        abort();
    }
    if (size == 0u) return;
    if (ptr == NULL) {
        fprintf(stderr, "[jenny_rt] internal error: free(NULL) with non-zero size %zu\n", size);
        abort();
    }
#if JENNY_RT_AUDIT_ALLOC
    audit_record_free((uintptr_t)ptr, size, align, site);
#else
    (void)site;
#endif
    raw_aligned_free(ptr, align);
}

void* __jn_try_realloc_at(void* ptr, size_t old_size, size_t new_size, size_t align, const char* site) {
    if (!jn_is_pow2(align)) {
        fprintf(stderr, "[jenny_rt] internal error: invalid realloc alignment %zu\n", align);
        abort();
    }
    if (old_size == 0u) {
        return __jn_try_alloc_at(new_size, align, site);
    }
    if (ptr == NULL) {
        fprintf(stderr, "[jenny_rt] internal error: realloc(NULL) with old_size=%zu\n", old_size);
        abort();
    }
    if (new_size == 0u) {
        __jn_free_at(ptr, old_size, align, site);
        return (void*)(uintptr_t)align;
    }
    if (new_size > (size_t)PTRDIFF_MAX || new_size > SIZE_MAX - align) {
        return NULL;
    }
    if (align <= _Alignof(max_align_t)) {
#if JENNY_RT_AUDIT_ALLOC
        uintptr_t old_addr = (uintptr_t)ptr;
#endif
        void* np = realloc(ptr, new_size);
        if (np == NULL) return NULL;
#if JENNY_RT_AUDIT_ALLOC
        audit_record_free(old_addr, old_size, align, site);
        audit_record_alloc(np, new_size, align, site);
#endif
        return np;
    }
#if defined(_WIN32)
#  if JENNY_RT_AUDIT_ALLOC
    uintptr_t old_addr = (uintptr_t)ptr;
#  endif
    void* np = _aligned_realloc(ptr, new_size, align);
    if (np == NULL) return NULL;
#  if JENNY_RT_AUDIT_ALLOC
    audit_record_free(old_addr, old_size, align, site);
    audit_record_alloc(np, new_size, align, site);
#  endif
    return np;
#else
    void* np = __jn_try_alloc_at(new_size, align, site);
    if (np == NULL) return NULL;
    size_t copy_len = old_size < new_size ? old_size : new_size;
    JN_SAFE_MEMCPY(np, ptr, copy_len);
    __jn_free_at(ptr, old_size, align, site);
    return np;
#endif
}

void* __jn_realloc_at(void* ptr, size_t old_size, size_t new_size, size_t align, const char* site) {
    void* p = __jn_try_realloc_at(ptr, old_size, new_size, align, site);
    if (JN_UNLIKELY(p == NULL)) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "native reallocation failed", site);
    }
    return p;
}

void* __jn_alloc(size_t size, size_t align) {
    return __jn_alloc_at(size, align, "<__jn_alloc>");
}

void* __jn_try_alloc(size_t size, size_t align) {
    return __jn_try_alloc_at(size, align, "<__jn_try_alloc>");
}

void* __jn_realloc(void* ptr, size_t old_size, size_t new_size, size_t align) {
    return __jn_realloc_at(ptr, old_size, new_size, align, "<__jn_realloc>");
}

void* __jn_try_realloc(void* ptr, size_t old_size, size_t new_size, size_t align) {
    return __jn_try_realloc_at(ptr, old_size, new_size, align, "<__jn_try_realloc>");
}

void __jn_free(void* ptr, size_t size, size_t align) {
    __jn_free_at(ptr, size, align, "<__jn_free>");
}

/* ============================================================================
 * 3. RT-02：裸 FNV-1a-32、P-40 32 位哈希、字符串 RC、UTF-8 与动态字面量池
 * ============================================================================ */

uint32_t __jn_fnv1a32(const uint8_t* ptr, size_t len) {
    uint32_t h = JN_HASH32_BASIS;
    for (size_t i = 0; i < len; i++) {
        h ^= (uint32_t)ptr[i];
        h *= JN_HASH32_PRIME;
    }
    return h;
}

uint64_t __jn_error_code64(const char* norm_type_key, const char* variant_name) {
    uint32_t hi = __jn_fnv1a32((const uint8_t*)norm_type_key, norm_type_key != NULL ? strlen(norm_type_key) : 0u);
    uint32_t lo = __jn_fnv1a32((const uint8_t*)variant_name, variant_name != NULL ? strlen(variant_name) : 0u);
    return ((uint64_t)hi << 32) | (uint64_t)lo;
}

uint32_t __jn_fmix32(uint32_t h) {
    h ^= h >> 16;
    h *= 0x85ebca6bu;
    h ^= h >> 13;
    h *= 0xc2b2ae35u;
    h ^= h >> 16;
    return h;
}

uint32_t __jn_hash_mix32(uint32_t seed, uint32_t word) {
    return __jn_fmix32(seed ^ (word + 0x9e3779b9u + (seed << 6) + (seed >> 2)));
}

uint32_t __jn_str_hash32_finalize(uint32_t raw_fnv1a) {
    uint32_t h = __jn_fmix32(raw_fnv1a);
    return h == 0u ? 1u : h;
}

uint32_t __jn_str_hash32_nonzero(const uint8_t* ptr, size_t len) {
    return __jn_str_hash32_finalize(__jn_fnv1a32(ptr, len));
}

/* 静态空串块（ptr - 8 强制 8B 对齐，预置 "" 的 P-40 终混非零哈希 0xab3e7c0bu） */
typedef struct jn_static_empty_str {
    jn_str_hdr_t hdr;
    uint8_t      nul;
} jn_static_empty_str_t;

static const jn_static_empty_str_t g_empty_str = {
    .hdr = {
        .rc = JN_STR_RC_IMMORTAL,
        .hash_cache = 0xab3e7c0bu,
    },
    .nul = 0u,
};

jn_str_t __jn_str_empty(void) {
    jn_str_t s;
    s.ptr = &g_empty_str.nul;
    s.meta = JN_STR_IS_ASCII_MASK; /* is_ascii=1, is_rc=0, len=0 */
    return s;
}

jn_str_t __jn_str_alloc(size_t len, bool is_ascii) {
    if (len == 0u) return __jn_str_empty();
    if (len > (size_t)JN_STR_LEN_MASK || len > SIZE_MAX - 8u) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "string length exceeds limit", "rt_core:__jn_str_alloc");
    }
    uint8_t* raw = (uint8_t*)__jn_alloc_at(8u + len, 8u, "rt_core:__jn_str_alloc");
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)raw;
#if JENNY_RT_SINGLE_THREADED
    hdr->rc = 1u;
    hdr->hash_cache = 0u;
#else
    atomic_init(&hdr->rc, 1u);
    atomic_init(&hdr->hash_cache, 0u);
#endif
    jn_str_t s;
    s.ptr = raw + 8u;
    s.meta = (is_ascii ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | JN_STR_IS_RC_MASK | (uintptr_t)len;
    return s;
}

jn_str_t __jn_str_from_bytes_unchecked(const uint8_t* ptr, size_t len, bool is_ascii) {
    if (len == 0u) return __jn_str_empty();
    jn_str_t s = __jn_str_alloc(len, is_ascii);
    JN_SAFE_MEMCPY((uint8_t*)s.ptr, ptr, len);
    return s;
}

void __jn_str_retain(jn_str_t s) {
    if ((s.meta & JN_STR_IS_RC_MASK) == 0u) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8u);
#if JENNY_RT_SINGLE_THREADED
    if (JN_UNLIKELY(hdr->rc >= JN_STR_RC_LIMIT)) {
        __jn_fault_recoverable(JN_FAULT_REFCOUNT_OVERFLOW, "String rc overflow", "rt_core:__jn_str_retain");
    }
    hdr->rc++;
#else
    uint32_t old_rc = atomic_fetch_add_explicit(&hdr->rc, 1u, memory_order_relaxed);
    if (JN_UNLIKELY(old_rc >= JN_STR_RC_LIMIT)) {
        (void)atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_relaxed);
        __jn_fault_recoverable(JN_FAULT_REFCOUNT_OVERFLOW, "String rc overflow", "rt_core:__jn_str_retain");
    }
#endif
}

void __jn_str_release(jn_str_t s) {
    if ((s.meta & JN_STR_IS_RC_MASK) == 0u) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8u);
#if JENNY_RT_SINGLE_THREADED
    if (hdr->rc == 0u) abort();
    if (--hdr->rc == 0u) {
        size_t len = jn_str_len(s);
        __jn_free_at(hdr, 8u + len, 8u, "rt_core:__jn_str_release");
    }
#else
    uint32_t prev = atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_release);
    if (prev == 0u) abort();
    if (prev == 1u) {
        atomic_thread_fence(memory_order_acquire);
        size_t len = jn_str_len(s);
        __jn_free_at(hdr, 8u + len, 8u, "rt_core:__jn_str_release");
    }
#endif
}

uint32_t __jn_lit_hash(jn_str_t lit) {
    const jn_str_hdr_t* hdr = (const jn_str_hdr_t*)(lit.ptr - 8u);
#if JENNY_RT_SINGLE_THREADED
    return hdr->hash_cache;
#else
    return atomic_load_explicit((_Atomic uint32_t*)&hdr->hash_cache, memory_order_relaxed);
#endif
}

uint32_t __jn_string_hash(jn_str_t s) {
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8u);
#if JENNY_RT_SINGLE_THREADED
    if (hdr->hash_cache != 0u) return hdr->hash_cache;
    uint32_t h = __jn_str_hash32_nonzero(s.ptr, jn_str_len(s));
    hdr->hash_cache = h;
    return h;
#else
    uint32_t cached = atomic_load_explicit(&hdr->hash_cache, memory_order_relaxed);
    if (cached != 0u) return cached;
    uint32_t h = __jn_str_hash32_nonzero(s.ptr, jn_str_len(s));
    atomic_store_explicit(&hdr->hash_cache, h, memory_order_relaxed);
    return h;
#endif
}

uint32_t __jn_str_hash(jn_str_t view) {
    /* 设计卡 FC-4：str 借用视图可能指向缓冲中部，严禁读取 ptr - 8 */
    return __jn_str_hash32_nonzero(view.ptr, jn_str_len(view));
}

bool __jn_str_eq(jn_str_t a, jn_str_t b) {
    size_t la = jn_str_len(a);
    size_t lb = jn_str_len(b);
    if (la != lb) return false;
    if (la == 0u || a.ptr == b.ptr) return true;
    return memcmp(a.ptr, b.ptr, la) == 0;
}

jn_str_t __jn_str_concat(jn_str_t a, jn_str_t b) {
    size_t la = jn_str_len(a);
    size_t lb = jn_str_len(b);
    if (la == 0u && lb == 0u) return __jn_str_empty();
    if (la > (size_t)JN_STR_LEN_MASK - lb) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "string concat length overflow", "rt_core:__jn_str_concat");
    }
    jn_str_t out = __jn_str_alloc(la + lb, jn_str_is_ascii(a) && jn_str_is_ascii(b));
    JN_SAFE_MEMCPY((uint8_t*)out.ptr, a.ptr, la);
    JN_SAFE_MEMCPY((uint8_t*)out.ptr + la, b.ptr, lb);
    return out;
}

/* ============================================================================
 * 3.1 P-06 v2.2 §3.3.2：IEEE-754 binary32 精确最短往返十进制渲染（零外部依赖）
 * ============================================================================ */

typedef struct {
    uint32_t w[16];
    int      len;
} jn_bi512_t;

static void jn_bi_set_u32(jn_bi512_t* a, uint32_t v) {
    memset(a->w, 0, sizeof(a->w));
    if (v == 0u) {
        a->len = 0;
    } else {
        a->w[0] = v;
        a->len = 1;
    }
}

static void jn_bi_shl(jn_bi512_t* a, int bits) {
    if (a->len == 0 || bits <= 0) return;
    int word_shift = bits / 32;
    int bit_shift = bits % 32;
    if (word_shift > 0) {
        for (int i = a->len - 1; i >= 0; i--) {
            if (i + word_shift < 16) a->w[i + word_shift] = a->w[i];
        }
        for (int i = 0; i < word_shift && i < 16; i++) a->w[i] = 0u;
        a->len += word_shift;
        if (a->len > 16) a->len = 16;
    }
    if (bit_shift > 0) {
        uint32_t carry = 0u;
        for (int i = word_shift; i < a->len; i++) {
            uint64_t cur = ((uint64_t)a->w[i] << (unsigned)bit_shift) | carry;
            a->w[i] = (uint32_t)cur;
            carry = (uint32_t)(cur >> 32u);
        }
        if (carry != 0u && a->len < 16) {
            a->w[a->len++] = carry;
        }
    }
}

static void jn_bi_mul_u32(jn_bi512_t* a, uint32_t m) {
    if (a->len == 0) return;
    if (m == 0u) { a->len = 0; return; }
    uint64_t carry = 0u;
    for (int i = 0; i < a->len; i++) {
        uint64_t cur = (uint64_t)a->w[i] * (uint64_t)m + carry;
        a->w[i] = (uint32_t)cur;
        carry = cur >> 32u;
    }
    if (carry != 0u && a->len < 16) {
        a->w[a->len++] = (uint32_t)carry;
    }
}

static void jn_bi_add(const jn_bi512_t* a, const jn_bi512_t* b, jn_bi512_t* out) {
    int n = a->len > b->len ? a->len : b->len;
    uint64_t carry = 0u;
    for (int i = 0; i < n; i++) {
        uint64_t av = i < a->len ? (uint64_t)a->w[i] : 0u;
        uint64_t bv = i < b->len ? (uint64_t)b->w[i] : 0u;
        uint64_t sum = av + bv + carry;
        out->w[i] = (uint32_t)sum;
        carry = sum >> 32u;
    }
    if (carry != 0u && n < 16) {
        out->w[n++] = (uint32_t)carry;
    }
    out->len = n;
}

static int jn_bi_cmp(const jn_bi512_t* a, const jn_bi512_t* b) {
    if (a->len != b->len) return a->len < b->len ? -1 : 1;
    for (int i = a->len - 1; i >= 0; i--) {
        if (a->w[i] != b->w[i]) return a->w[i] < b->w[i] ? -1 : 1;
    }
    return 0;
}

static void jn_bi_sub_inplace(jn_bi512_t* a, const jn_bi512_t* b) {
    uint64_t borrow = 0u;
    for (int i = 0; i < a->len; i++) {
        uint64_t av = (uint64_t)a->w[i];
        uint64_t bv = (i < b->len ? (uint64_t)b->w[i] : 0u) + borrow;
        if (av >= bv) {
            a->w[i] = (uint32_t)(av - bv);
            borrow = 0u;
        } else {
            a->w[i] = (uint32_t)((((uint64_t)1u << 32u) + av) - bv);
            borrow = 1u;
        }
    }
    while (a->len > 0 && a->w[a->len - 1] == 0u) a->len--;
}

jn_str_t __jn_str_to_string_f32(float v) {
    uint32_t bits = 0u;
    memcpy(&bits, &v, sizeof(bits));
    bool neg = (bits >> 31u) != 0u;
    uint32_t exp_bits = (bits >> 23u) & 0xFFu;
    uint32_t mant_bits = bits & 0x7FFFFFu;
    if (exp_bits == 0xFFu) {
        if (mant_bits != 0u) return __jn_str_from_bytes_unchecked((const uint8_t*)"NaN", 3u, true);
        if (neg) return __jn_str_from_bytes_unchecked((const uint8_t*)"-Infinity", 9u, true);
        return __jn_str_from_bytes_unchecked((const uint8_t*)"Infinity", 8u, true);
    }
    if (exp_bits == 0u && mant_bits == 0u) {
        return __jn_str_from_bytes_unchecked((const uint8_t*)"0", 1u, true);
    }
    int e2;
    uint32_t m2;
    bool lower_half;
    if (exp_bits == 0u) {
        e2 = -149;
        m2 = mant_bits;
        lower_half = false;
    } else {
        e2 = (int)exp_bits - 127 - 23;
        m2 = (1u << 23u) | mant_bits;
        lower_half = (mant_bits == 0u && exp_bits > 1u);
    }
    bool accept_bounds = ((m2 & 1u) == 0u);
    jn_bi512_t r, s, m_plus, m_minus, tmp;
    jn_bi_set_u32(&r, m2 * 4u);
    jn_bi_set_u32(&m_plus, 2u);
    jn_bi_set_u32(&m_minus, lower_half ? 1u : 2u);
    jn_bi_set_u32(&s, 4u);
    if (e2 >= 0) {
        jn_bi_shl(&r, e2);
        jn_bi_shl(&m_plus, e2);
        jn_bi_shl(&m_minus, e2);
    } else {
        jn_bi_shl(&s, -e2);
    }
    int k = 0;
    for (;;) {
        jn_bi_add(&r, &m_plus, &tmp);
        int c = jn_bi_cmp(&tmp, &s);
        if (accept_bounds ? (c >= 0) : (c > 0)) {
            jn_bi_mul_u32(&s, 10u);
            k++;
        } else {
            break;
        }
    }
    for (;;) {
        jn_bi_add(&r, &m_plus, &tmp);
        jn_bi_mul_u32(&tmp, 10u);
        int c = jn_bi_cmp(&tmp, &s);
        if (accept_bounds ? (c < 0) : (c <= 0)) {
            jn_bi_mul_u32(&r, 10u);
            jn_bi_mul_u32(&m_plus, 10u);
            jn_bi_mul_u32(&m_minus, 10u);
            k--;
        } else {
            break;
        }
    }
    char digs[16];
    int dlen = 0;
    for (;;) {
        jn_bi_mul_u32(&r, 10u);
        jn_bi_mul_u32(&m_plus, 10u);
        jn_bi_mul_u32(&m_minus, 10u);
        int d = 0;
        while (jn_bi_cmp(&r, &s) >= 0) {
            jn_bi_sub_inplace(&r, &s);
            d++;
        }
        int c_low = jn_bi_cmp(&r, &m_minus);
        bool low = accept_bounds ? (c_low <= 0) : (c_low < 0);
        jn_bi_add(&r, &m_plus, &tmp);
        int c_high = jn_bi_cmp(&tmp, &s);
        bool high = accept_bounds ? (c_high >= 0) : (c_high > 0);
        if (!low && !high) {
            digs[dlen++] = (char)('0' + d);
            continue;
        }
        if (low && !high) {
            digs[dlen++] = (char)('0' + d);
            break;
        }
        if (!low && high) {
            digs[dlen++] = (char)('0' + d + 1);
            break;
        }
        jn_bi_add(&r, &r, &tmp);
        int c_mid = jn_bi_cmp(&tmp, &s);
        if (c_mid < 0 || (c_mid == 0 && (d % 2 == 0))) {
            digs[dlen++] = (char)('0' + d);
        } else {
            digs[dlen++] = (char)('0' + d + 1);
        }
        break;
    }
    char out[64];
    size_t pos = 0u;
    if (neg) out[pos++] = '-';
    int n = k;
    int exp10 = k - 1;
    if (dlen <= n && n <= 21) {
        for (int i = 0; i < dlen; i++) out[pos++] = digs[i];
        for (int i = dlen; i < n; i++) out[pos++] = '0';
    } else if (0 < n && n <= 21) {
        for (int i = 0; i < n; i++) out[pos++] = digs[i];
        out[pos++] = '.';
        for (int i = n; i < dlen; i++) out[pos++] = digs[i];
    } else if (-6 < n && n <= 0) {
        out[pos++] = '0';
        out[pos++] = '.';
        for (int i = 0; i < -n; i++) out[pos++] = '0';
        for (int i = 0; i < dlen; i++) out[pos++] = digs[i];
    } else {
        out[pos++] = digs[0];
        if (dlen > 1) {
            out[pos++] = '.';
            for (int i = 1; i < dlen; i++) out[pos++] = digs[i];
        }
        out[pos++] = 'e';
        out[pos++] = exp10 >= 0 ? '+' : '-';
        int aexp = exp10 >= 0 ? exp10 : -exp10;
        int en = snprintf(out + pos, sizeof(out) - pos, "%d", aexp);
        if (en > 0) pos += (size_t)en;
    }
    return __jn_str_from_bytes_unchecked((const uint8_t*)out, pos, true);
}

/* ============================================================================
 * 3.2 P-06 v2.2 §3.2 & RT-Vol.1 §2.3（关 G-62）：StringBuf（3P）可变 UTF-8 缓冲
 * ============================================================================ */

jn_strbuf_t __jn_strbuf_new(void) {
    jn_strbuf_t sb;
    sb.data = NULL;
    sb.len_and_flags = JN_STR_IS_ASCII_MASK;
    sb.cap = 0;
    return sb;
}

jn_strbuf_t __jn_strbuf_with_capacity(int64_t cap) {
    if (cap < 0) {
        __jn_panic_bad_length(cap, "StringBuf.with_capacity");
    }
    if (cap == 0) return __jn_strbuf_new();
    size_t ucap = (size_t)cap;
    if (ucap > (size_t)JN_STR_LEN_MASK || ucap > SIZE_MAX - 8u) {
        __jn_panic_bad_length(cap, "StringBuf.with_capacity");
    }
    uint8_t* raw = (uint8_t*)__jn_alloc_at(8u + ucap, 8u, "StringBuf.with_capacity");
    jn_strbuf_t sb;
    sb.data = raw + 8u;
    sb.len_and_flags = JN_STR_IS_ASCII_MASK;
    sb.cap = (intptr_t)ucap;
    return sb;
}

jn_strbuf_t __jn_strbuf_from_str(jn_str_t s) {
    size_t len = jn_str_len(s);
    if (len == 0u) return __jn_strbuf_new();
    jn_strbuf_t sb = __jn_strbuf_with_capacity((int64_t)len);
    JN_SAFE_MEMCPY(sb.data, s.ptr, len);
    sb.len_and_flags = (jn_str_is_ascii(s) ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)len;
    return sb;
}

int64_t __jn_strbuf_len(const jn_strbuf_t* sb) {
    return (int64_t)(size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
}

int64_t __jn_strbuf_cap(const jn_strbuf_t* sb) {
    return (int64_t)sb->cap;
}

bool __jn_strbuf_is_empty(const jn_strbuf_t* sb) {
    return (sb->len_and_flags & JN_STR_LEN_MASK) == 0u;
}

jn_str_t __jn_strbuf_as_str(const jn_strbuf_t* sb) {
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    if (len == 0u) return __jn_str_empty();
    jn_str_t s;
    s.ptr = sb->data;
    s.meta = sb->len_and_flags & ~JN_STR_IS_RC_MASK;
    return s;
}

uint8_t __jn_strbuf_byte_at(const jn_strbuf_t* sb, int64_t idx, const char* site) {
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    if (idx < 0 || (size_t)idx >= len) {
        __jn_panic_oob(idx, (int64_t)len, site != NULL ? site : "StringBuf.byte_at");
    }
    return sb->data[(size_t)idx];
}

bool __jn_strbuf_is_char_boundary(const jn_strbuf_t* sb, int64_t idx) {
    return __jn_str_is_char_boundary(__jn_strbuf_as_str(sb), idx);
}

void __jn_strbuf_reserve(jn_strbuf_t* sb, int64_t additional) {
    if (additional < 0) {
        __jn_panic_bad_length(additional, "StringBuf.reserve");
    }
    if (additional == 0) return;
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    size_t cap = (size_t)sb->cap;
    size_t add = (size_t)additional;
    if (add > (size_t)JN_STR_LEN_MASK - len || len + add > SIZE_MAX - 8u) {
        __jn_panic_bad_length(additional, "StringBuf.reserve");
    }
    size_t need = len + add;
    if (need <= cap) return;
    size_t new_cap = cap < 8u ? 8u : cap;
    while (new_cap < need) {
        if (new_cap > ((size_t)JN_STR_LEN_MASK) / 2u) {
            new_cap = need;
            break;
        }
        new_cap *= 2u;
    }
    if (new_cap > (size_t)JN_STR_LEN_MASK) new_cap = (size_t)JN_STR_LEN_MASK;
    if (cap == 0u || sb->data == NULL) {
        uint8_t* raw = (uint8_t*)__jn_alloc_at(8u + new_cap, 8u, "StringBuf.reserve");
        sb->data = raw + 8u;
        sb->cap = (intptr_t)new_cap;
    } else {
        uint8_t* raw = (uint8_t*)__jn_realloc_at(sb->data - 8u, 8u + cap, 8u + new_cap, 8u, "StringBuf.reserve");
        sb->data = raw + 8u;
        sb->cap = (intptr_t)new_cap;
    }
}

void __jn_strbuf_shrink_to_fit(jn_strbuf_t* sb) {
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    size_t cap = (size_t)sb->cap;
    if (len == cap || sb->data == NULL) return;
    if (len == 0u) {
        __jn_free_at(sb->data - 8u, 8u + cap, 8u, "StringBuf.shrink_to_fit");
        sb->data = NULL;
        sb->cap = 0;
        return;
    }
    uint8_t* raw = (uint8_t*)__jn_try_realloc_at(sb->data - 8u, 8u + cap, 8u + len, 8u, "StringBuf.shrink_to_fit");
    if (raw != NULL) {
        sb->data = raw + 8u;
        sb->cap = (intptr_t)len;
    }
}

void __jn_strbuf_clear(jn_strbuf_t* sb) {
    sb->len_and_flags = JN_STR_IS_ASCII_MASK;
}

bool __jn_strbuf_truncate(jn_strbuf_t* sb, int64_t new_len) {
    if (new_len < 0) {
        __jn_panic_bad_length(new_len, "StringBuf.truncate");
    }
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    if ((size_t)new_len >= len) return true;
    if (new_len == 0) {
        sb->len_and_flags = JN_STR_IS_ASCII_MASK;
        return true;
    }
    if (!__jn_str_is_char_boundary(__jn_strbuf_as_str(sb), new_len)) {
        return false;
    }
    /* 规范 02 §3：非空截断单调保持 is_ascii，不重扫 */
    sb->len_and_flags = (sb->len_and_flags & JN_STR_IS_ASCII_MASK) | (uintptr_t)(size_t)new_len;
    return true;
}

void __jn_strbuf_push_str(jn_strbuf_t* sb, jn_str_t s) {
    size_t add = jn_str_len(s);
    if (add == 0u) return;
    __jn_strbuf_reserve(sb, (int64_t)add);
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    JN_SAFE_MEMCPY(sb->data + len, s.ptr, add);
    bool ascii = ((sb->len_and_flags & JN_STR_IS_ASCII_MASK) != 0u) && jn_str_is_ascii(s);
    sb->len_and_flags = (ascii ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)(len + add);
}

void __jn_strbuf_push_char(jn_strbuf_t* sb, uint32_t cp) {
    uint8_t buf[4];
    size_t n = 0u;
    if (cp < 0x80u) {
        buf[0] = (uint8_t)cp;
        n = 1u;
    } else if (cp < 0x800u) {
        buf[0] = (uint8_t)(0xC0u | (cp >> 6u));
        buf[1] = (uint8_t)(0x80u | (cp & 0x3Fu));
        n = 2u;
    } else if (cp < 0x10000u) {
        buf[0] = (uint8_t)(0xE0u | (cp >> 12u));
        buf[1] = (uint8_t)(0x80u | ((cp >> 6u) & 0x3Fu));
        buf[2] = (uint8_t)(0x80u | (cp & 0x3Fu));
        n = 3u;
    } else if (cp <= 0x10FFFFu) {
        buf[0] = (uint8_t)(0xF0u | (cp >> 18u));
        buf[1] = (uint8_t)(0x80u | ((cp >> 12u) & 0x3Fu));
        buf[2] = (uint8_t)(0x80u | ((cp >> 6u) & 0x3Fu));
        buf[3] = (uint8_t)(0x80u | (cp & 0x3Fu));
        n = 4u;
    } else {
        buf[0] = 0xEFu; buf[1] = 0xBFu; buf[2] = 0xBDu;
        n = 3u;
    }
    __jn_strbuf_reserve(sb, (int64_t)n);
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    JN_SAFE_MEMCPY(sb->data + len, buf, n);
    bool ascii = ((sb->len_and_flags & JN_STR_IS_ASCII_MASK) != 0u) && (cp < 0x80u);
    sb->len_and_flags = (ascii ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)(len + n);
}

jn_str_t __jn_strbuf_to_string(const jn_strbuf_t* sb) {
    size_t len = (size_t)(sb->len_and_flags & JN_STR_LEN_MASK);
    if (len == 0u) return __jn_str_empty();
    return __jn_str_from_bytes_unchecked(sb->data, len, (sb->len_and_flags & JN_STR_IS_ASCII_MASK) != 0u);
}

jn_str_t __jn_strbuf_into_string(jn_strbuf_t sb) {
    size_t len = (size_t)(sb.len_and_flags & JN_STR_LEN_MASK);
    size_t cap = (size_t)sb.cap;
    bool is_ascii = (sb.len_and_flags & JN_STR_IS_ASCII_MASK) != 0u;
    if (len == 0u) {
        if (cap > 0u && sb.data != NULL) {
            __jn_free_at(sb.data - 8u, 8u + cap, 8u, "StringBuf.into_string");
        }
        return __jn_str_empty();
    }
    uint8_t* old_hdr = sb.data - 8u;
    uint8_t* final_hdr = old_hdr;
    if (cap > len) {
        /* RT-Vol.1 §2.3（关 G-62）：强制精确收缩至 8 + len；try_realloc 返回 NULL 时精确分配并拷贝回退 */
        uint8_t* shrunk = (uint8_t*)__jn_try_realloc_at(old_hdr, 8u + cap, 8u + len, 8u, "StringBuf.into_string");
        if (shrunk != NULL) {
            final_hdr = shrunk;
        } else {
            final_hdr = (uint8_t*)__jn_alloc_at(8u + len, 8u, "StringBuf.into_string_fallback");
            JN_SAFE_MEMCPY(final_hdr + 8u, old_hdr + 8u, len);
            __jn_free_at(old_hdr, 8u + cap, 8u, "StringBuf.into_string_fallback");
        }
    }
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)final_hdr;
#if JENNY_RT_SINGLE_THREADED
    hdr->rc = 1u;
    hdr->hash_cache = 0u;
#else
    atomic_init(&hdr->rc, 1u);
    atomic_init(&hdr->hash_cache, 0u);
#endif
    jn_str_t s;
    s.ptr = final_hdr + 8u;
    s.meta = (is_ascii ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | JN_STR_IS_RC_MASK | (uintptr_t)len;
    return s;
}

jn_strbuf_t __jn_strbuf_clone(const jn_strbuf_t* sb) {
    return __jn_strbuf_from_str(__jn_strbuf_as_str(sb));
}

void __jn_strbuf_drop(jn_strbuf_t* sb) {
    if (sb->cap > 0 && sb->data != NULL) {
        __jn_free_at(sb->data - 8u, 8u + (size_t)sb->cap, 8u, "StringBuf.drop");
    }
    sb->data = NULL;
    sb->len_and_flags = JN_STR_IS_ASCII_MASK;
    sb->cap = 0;
}

/* RFC 3629 严格单码点解码（对齐 compiler/runtime/jrt.ts:decodeUtf8ScalarAt） */
static size_t utf8_decode_scalar_at(const uint8_t* bytes, size_t n, size_t off) {
    if (off >= n) return 0u;
    uint8_t b0 = bytes[off];
    if (b0 < 0x80u) return 1u;
    if (b0 >= 0xC2u && b0 <= 0xDFu) {
        if (off + 1u >= n) return 0u;
        uint8_t b1 = bytes[off + 1u];
        if ((b1 & 0xC0u) != 0x80u) return 0u;
        return 2u;
    }
    if (b0 >= 0xE0u && b0 <= 0xEFu) {
        if (off + 2u >= n) return 0u;
        uint8_t b1 = bytes[off + 1u];
        uint8_t b2 = bytes[off + 2u];
        if ((b1 & 0xC0u) != 0x80u || (b2 & 0xC0u) != 0x80u) return 0u;
        uint32_t cp = (((uint32_t)(b0 & 0x0Fu)) << 12) |
                      (((uint32_t)(b1 & 0x3Fu)) << 6) |
                      (uint32_t)(b2 & 0x3Fu);
        if (cp < 0x800u || (cp >= 0xD800u && cp <= 0xDFFFu)) return 0u;
        return 3u;
    }
    if (b0 >= 0xF0u && b0 <= 0xF4u) {
        if (off + 3u >= n) return 0u;
        uint8_t b1 = bytes[off + 1u];
        uint8_t b2 = bytes[off + 2u];
        uint8_t b3 = bytes[off + 3u];
        if ((b1 & 0xC0u) != 0x80u || (b2 & 0xC0u) != 0x80u || (b3 & 0xC0u) != 0x80u) return 0u;
        uint32_t cp = (((uint32_t)(b0 & 0x07u)) << 18) |
                      (((uint32_t)(b1 & 0x3Fu)) << 12) |
                      (((uint32_t)(b2 & 0x3Fu)) << 6) |
                      (uint32_t)(b3 & 0x3Fu);
        if (cp < 0x10000u || cp > 0x10FFFFu) return 0u;
        return 4u;
    }
    return 0u;
}

static size_t utf8_maximal_ill_formed_len(const uint8_t* bytes, size_t n, size_t off) {
    uint8_t b0 = bytes[off];
    if (b0 == 0xE0u) {
        if (off + 1u < n && bytes[off + 1u] >= 0xA0u && bytes[off + 1u] <= 0xBFu) return 2u;
    } else if ((b0 >= 0xE1u && b0 <= 0xECu) || b0 == 0xEEu || b0 == 0xEFu) {
        if (off + 1u < n && (bytes[off + 1u] & 0xC0u) == 0x80u) return 2u;
    } else if (b0 == 0xEDu) {
        if (off + 1u < n && bytes[off + 1u] >= 0x80u && bytes[off + 1u] <= 0x9Fu) return 2u;
    } else if (b0 == 0xF0u) {
        if (off + 1u < n && bytes[off + 1u] >= 0x90u && bytes[off + 1u] <= 0xBFu) {
            return (off + 2u < n && (bytes[off + 2u] & 0xC0u) == 0x80u) ? 3u : 2u;
        }
    } else if (b0 >= 0xF1u && b0 <= 0xF3u) {
        if (off + 1u < n && (bytes[off + 1u] & 0xC0u) == 0x80u) {
            return (off + 2u < n && (bytes[off + 2u] & 0xC0u) == 0x80u) ? 3u : 2u;
        }
    } else if (b0 == 0xF4u) {
        if (off + 1u < n && bytes[off + 1u] >= 0x80u && bytes[off + 1u] <= 0x8Fu) {
            return (off + 2u < n && (bytes[off + 2u] & 0xC0u) == 0x80u) ? 3u : 2u;
        }
    }
    return 1u;
}

bool __jn_utf8_validate(const uint8_t* ptr, size_t len, bool* out_is_ascii) {
    bool ascii = true;
    size_t off = 0u;
    while (off < len) {
        size_t step = utf8_decode_scalar_at(ptr, len, off);
        if (step == 0u) return false;
        if (step > 1u) ascii = false;
        off += step;
    }
    if (out_is_ascii != NULL) *out_is_ascii = ascii;
    return true;
}

bool __jn_str_from_utf8(const uint8_t* ptr, size_t len, jn_str_t* out_str) {
    bool is_ascii = true;
    if (!__jn_utf8_validate(ptr, len, &is_ascii)) return false;
    *out_str = __jn_str_from_bytes_unchecked(ptr, len, is_ascii);
    return true;
}

jn_str_t __jn_str_from_utf8_lossy(const uint8_t* ptr, size_t len) {
    if (len == 0u) return __jn_str_empty();
    /* 第一遍计算精确输出字节数与 is_ascii */
    size_t out_len = 0u;
    bool is_ascii = true;
    size_t off = 0u;
    while (off < len) {
        size_t step = utf8_decode_scalar_at(ptr, len, off);
        if (step > 0u) {
            if (step > 1u) is_ascii = false;
            out_len += step;
            off += step;
        } else {
            is_ascii = false;
            size_t bad = utf8_maximal_ill_formed_len(ptr, len, off);
            if (out_len > (size_t)JN_STR_LEN_MASK - 3u) {
                __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "lossy utf8 output overflow", "rt_core:__jn_str_from_utf8_lossy");
            }
            out_len += 3u;
            off += bad;
        }
    }
    jn_str_t out = __jn_str_alloc(out_len, is_ascii);
    uint8_t* dst = (uint8_t*)out.ptr;
    size_t w = 0u;
    off = 0u;
    while (off < len) {
        size_t step = utf8_decode_scalar_at(ptr, len, off);
        if (step > 0u) {
            JN_SAFE_MEMCPY(dst + w, ptr + off, step);
            w += step;
            off += step;
        } else {
            size_t bad = utf8_maximal_ill_formed_len(ptr, len, off);
            dst[w++] = 0xEFu;
            dst[w++] = 0xBFu;
            dst[w++] = 0xBDu;
            off += bad;
        }
    }
    return out;
}

bool __jn_str_is_char_boundary(jn_str_t s, int64_t idx) {
    size_t len = jn_str_len(s);
    if (idx < 0 || (uint64_t)idx > (uint64_t)len) return false;
    if (idx == 0 || (size_t)idx == len) return true;
    return (s.ptr[(size_t)idx] & 0xC0u) != 0x80u;
}

/* ---- 动态字面量驻留池（RT-Vol.1 §2.4，默认关闭） ---- */

typedef struct jn_lit_entry {
    const uint8_t* ptr;      /* NULL 表示空槽 */
    uintptr_t      meta;
    uint32_t       hash32;
} jn_lit_entry_t;

typedef struct jn_lit_shard {
#if !JENNY_RT_SINGLE_THREADED
    jn_mutex_t      mu;
#endif
    jn_lit_entry_t* buckets;
    size_t          cap;
    size_t          count;
} jn_lit_shard_t;

#if JENNY_RT_SINGLE_THREADED
#  define JN_LIT_POOL_SHARDS 1u
static bool g_lit_pool_enabled = false;
#else
#  define JN_LIT_POOL_SHARDS 16u
static _Atomic bool g_lit_pool_enabled = false;
#endif

static jn_lit_shard_t g_lit_shards[JN_LIT_POOL_SHARDS] = {
#if !JENNY_RT_SINGLE_THREADED
    { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT },
    { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT },
    { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT },
    { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT }, { .mu = JN_MUTEX_INIT },
#else
    { .buckets = NULL, .cap = 0u, .count = 0u },
#endif
};

void __jn_lit_enable_dynamic_pool(void) {
#if JENNY_RT_SINGLE_THREADED
    g_lit_pool_enabled = true;
#else
    atomic_store_explicit(&g_lit_pool_enabled, true, memory_order_release);
#endif
}

bool __jn_lit_pool_is_enabled(void) {
#if JENNY_RT_SINGLE_THREADED
    return g_lit_pool_enabled;
#else
    return atomic_load_explicit(&g_lit_pool_enabled, memory_order_acquire);
#endif
}

static void lit_shard_grow(jn_lit_shard_t* sh, size_t new_cap) {
    jn_lit_entry_t* nb = (jn_lit_entry_t*)__jn_alloc_at(new_cap * sizeof(jn_lit_entry_t), _Alignof(jn_lit_entry_t), "rt_core:lit_shard");
    memset(nb, 0, new_cap * sizeof(jn_lit_entry_t));
    size_t mask = new_cap - 1u;
    for (size_t i = 0; i < sh->cap; i++) {
        if (sh->buckets[i].ptr != NULL) {
            size_t idx = (size_t)sh->buckets[i].hash32 & mask;
            while (nb[idx].ptr != NULL) idx = (idx + 1u) & mask;
            nb[idx] = sh->buckets[i];
        }
    }
    if (sh->buckets != NULL) {
        __jn_free_at(sh->buckets, sh->cap * sizeof(jn_lit_entry_t), _Alignof(jn_lit_entry_t), "rt_core:lit_shard");
    }
    sh->buckets = nb;
    sh->cap = new_cap;
}

bool __jn_lit_get(const uint8_t* ptr, size_t len, jn_str_t* out_lit) {
    if (!__jn_lit_pool_is_enabled()) return false;
    if (len == 0u) {
        if (out_lit != NULL) *out_lit = __jn_str_empty();
        return true;
    }
    uint32_t h32 = __jn_str_hash32_nonzero(ptr, len);
    jn_lit_shard_t* sh = &g_lit_shards[h32 % JN_LIT_POOL_SHARDS];
#if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&sh->mu);
#endif
    bool found = false;
    if (sh->cap > 0u) {
        size_t mask = sh->cap - 1u;
        size_t idx = (size_t)h32 & mask;
        while (sh->buckets[idx].ptr != NULL) {
            jn_lit_entry_t* e = &sh->buckets[idx];
            size_t elen = (size_t)(e->meta & JN_STR_LEN_MASK);
            if (e->hash32 == h32 && elen == len && memcmp(e->ptr, ptr, len) == 0) {
                if (out_lit != NULL) {
                    out_lit->ptr = e->ptr;
                    out_lit->meta = e->meta;
                }
                found = true;
                break;
            }
            idx = (idx + 1u) & mask;
        }
    }
#if !JENNY_RT_SINGLE_THREADED
    jn_mutex_unlock(&sh->mu);
#endif
    return found;
}

int __jn_lit_create(const uint8_t* ptr, size_t len, jn_str_t* out_lit) {
    if (!__jn_lit_pool_is_enabled()) return -1;
    bool is_ascii = true;
    if (!__jn_utf8_validate(ptr, len, &is_ascii)) return -2;
    if (len == 0u) {
        if (out_lit != NULL) *out_lit = __jn_str_empty();
        return 0;
    }
    if (len > (size_t)JN_STR_LEN_MASK || len > SIZE_MAX - 8u) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "literal length exceeds limit", "rt_core:__jn_lit_create");
    }
    uint32_t h32 = __jn_str_hash32_nonzero(ptr, len);
    jn_lit_shard_t* sh = &g_lit_shards[h32 % JN_LIT_POOL_SHARDS];
#if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&sh->mu);
#endif
    if (sh->cap == 0u) {
        lit_shard_grow(sh, 32u);
    } else if ((sh->count + 1u) * 10u >= sh->cap * 7u) {
        lit_shard_grow(sh, sh->cap * 2u);
    }
    size_t mask = sh->cap - 1u;
    size_t idx = (size_t)h32 & mask;
    while (sh->buckets[idx].ptr != NULL) {
        jn_lit_entry_t* e = &sh->buckets[idx];
        size_t elen = (size_t)(e->meta & JN_STR_LEN_MASK);
        if (e->hash32 == h32 && elen == len && memcmp(e->ptr, ptr, len) == 0) {
            if (out_lit != NULL) {
                out_lit->ptr = e->ptr;
                out_lit->meta = e->meta;
            }
#if !JENNY_RT_SINGLE_THREADED
            jn_mutex_unlock(&sh->mu);
#endif
            return 0;
        }
        idx = (idx + 1u) & mask;
    }
    uint8_t* raw = (uint8_t*)__jn_alloc_at(8u + len, 8u, "rt_core:lit_entry");
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)raw;
#if JENNY_RT_SINGLE_THREADED
    hdr->rc = JN_STR_RC_IMMORTAL;
    hdr->hash_cache = h32;
#else
    atomic_init(&hdr->rc, JN_STR_RC_IMMORTAL);
    atomic_init(&hdr->hash_cache, h32);
#endif
    JN_SAFE_MEMCPY(raw + 8u, ptr, len);
    uintptr_t meta = (is_ascii ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)len; /* is_rc = 0 */
    sh->buckets[idx].ptr = raw + 8u;
    sh->buckets[idx].meta = meta;
    sh->buckets[idx].hash32 = h32;
    sh->count++;
    if (out_lit != NULL) {
        out_lit->ptr = raw + 8u;
        out_lit->meta = meta;
    }
#if !JENNY_RT_SINGLE_THREADED
    jn_mutex_unlock(&sh->mu);
#endif
    return 0;
}

/* ============================================================================
 * 4. RT-03a：错误注册表二分查找、format() 拼接与迭代析构
 * ============================================================================ */

static const jn_error_variant_desc_t* g_err_registry = NULL;
static size_t                         g_err_reg_count = 0u;

void __jn_error_registry_set(const jn_error_variant_desc_t* entries, size_t count) {
    g_err_registry = entries;
    g_err_reg_count = count;
}

const jn_error_variant_desc_t* __jn_err_lookup(uint64_t code) {
    size_t lo = 0u;
    size_t hi = g_err_reg_count;
    while (lo < hi) {
        size_t mid = lo + (hi - lo) / 2u;
        uint64_t mc = g_err_registry[mid].code;
        if (mc == code) return &g_err_registry[mid];
        if (mc < code) lo = mid + 1u;
        else hi = mid;
    }
    return NULL;
}

static jn_str_t err_msg_from_cstr(const char* cstr) {
    if (cstr == NULL || cstr[0] == '\0') return __jn_str_empty();
    size_t len = strlen(cstr);
    bool is_ascii = true;
    (void)__jn_utf8_validate((const uint8_t*)cstr, len, &is_ascii);
    return __jn_str_from_bytes_unchecked((const uint8_t*)cstr, len, is_ascii);
}

jn_str_t __jn_err_message(jn_error_t err) {
    const jn_error_variant_desc_t* d = __jn_err_lookup(err.code);
    if (d == NULL) return err_msg_from_cstr("<unknown error>");
    if (d->custom_message_fn != NULL) return d->custom_message_fn(err);
    if (d->declared_message != NULL && d->declared_message[0] != '\0') {
        return err_msg_from_cstr(d->declared_message);
    }
    return err_msg_from_cstr(d->qualified_name != NULL ? d->qualified_name : "<error>");
}

jn_str_t __jn_err_format(jn_error_t err) {
    /* 显式迭代收集每层消息，以 ": " 拼接并释放中间 String */
    jn_str_t* parts = NULL;
    size_t count = 0u;
    size_t cap = 0u;
    size_t total_bytes = 0u;
    bool all_ascii = true;

    jn_error_t cur = err;
    for (;;) {
        jn_str_t msg = __jn_err_message(cur);
        if (count == cap) {
            size_t ncap = cap == 0u ? 8u : cap * 2u;
            parts = (jn_str_t*)__jn_realloc_at(parts, cap * sizeof(jn_str_t), ncap * sizeof(jn_str_t), _Alignof(jn_str_t), "rt_core:err_fmt");
            cap = ncap;
        }
        parts[count++] = msg;
        total_bytes += jn_str_len(msg);
        if (!jn_str_is_ascii(msg)) all_ascii = false;

        const jn_error_variant_desc_t* d = __jn_err_lookup(cur.code);
        jn_error_t parent = { 0ULL, 0LL };
        if (d == NULL || d->extract_parent_fn == NULL || !d->extract_parent_fn(cur.payload, &parent)) {
            break;
        }
        cur = parent;
    }

    if (count == 1u) {
        jn_str_t single = parts[0];
        __jn_free_at(parts, cap * sizeof(jn_str_t), _Alignof(jn_str_t), "rt_core:err_fmt");
        return single;
    }

    size_t sep_total = (count - 1u) * 2u;
    jn_str_t out = __jn_str_alloc(total_bytes + sep_total, all_ascii);
    uint8_t* dst = (uint8_t*)out.ptr;
    size_t off = 0u;
    for (size_t i = 0; i < count; i++) {
        if (i > 0u) {
            dst[off++] = ':';
            dst[off++] = ' ';
        }
        size_t plen = jn_str_len(parts[i]);
        JN_SAFE_MEMCPY(dst + off, parts[i].ptr, plen);
        off += plen;
        __jn_str_release(parts[i]);
    }
    __jn_free_at(parts, cap * sizeof(jn_str_t), _Alignof(jn_str_t), "rt_core:err_fmt");
    return out;
}

void __jn_err_drop(jn_error_t err) {
    /* 设计卡 FC-7：显式 while 尾循环沿 parent 链迭代释放，防止深层错误链爆栈 */
    jn_error_t cur = err;
    for (;;) {
        const jn_error_variant_desc_t* d = __jn_err_lookup(cur.code);
        if (d == NULL || d->drop_payload_fn == NULL) break;
        jn_error_t next_parent = { 0ULL, 0LL };
        bool has_parent = (d->extract_parent_fn != NULL && d->extract_parent_fn(cur.payload, &next_parent));
        d->drop_payload_fn(cur.payload);
        if (!has_parent) break;
        cur = next_parent;
    }
}

/* ============================================================================
 * 5. 单测专用钩子（默认生产构建完全不可见）
 * ============================================================================ */

#ifdef JENNY_RT_TEST_FATAL_TRAP

void __jn_test_fatal_trap_begin_for_test(jmp_buf* env) {
    g_domain.fatal_trap_active = (env != NULL);
    g_domain.fatal_trap_env = env;
}

void __jn_test_fatal_trap_end_for_test(void) {
    g_domain.fatal_trap_active = false;
    g_domain.fatal_trap_env = NULL;
}

void __jn_rt_core_reset_for_test(void) {
    g_domain.cleanup_top = NULL;
    g_domain.step_trap_top = NULL;
    g_domain.in_teardown = 0u;
    g_domain.fatal_diag_emitted = false;
    g_domain.test_trap_active = false;
    g_domain.test_trap_env = NULL;
    g_domain.fatal_trap_active = false;
    g_domain.fatal_trap_env = NULL;
    g_domain.strict_handles = false;
    g_domain.strict_gc_cycles = false;
    g_domain.minor_count = 0u;
}

void __jn_lit_pool_shutdown_for_test(void) {
    for (size_t s = 0; s < JN_LIT_POOL_SHARDS; s++) {
        jn_lit_shard_t* sh = &g_lit_shards[s];
#  if !JENNY_RT_SINGLE_THREADED
        jn_mutex_lock(&sh->mu);
#  endif
        if (sh->buckets != NULL) {
            for (size_t i = 0; i < sh->cap; i++) {
                if (sh->buckets[i].ptr != NULL) {
                    size_t len = (size_t)(sh->buckets[i].meta & JN_STR_LEN_MASK);
                    __jn_free_at((uint8_t*)sh->buckets[i].ptr - 8u, 8u + len, 8u, "rt_core:lit_shutdown");
                }
            }
            __jn_free_at(sh->buckets, sh->cap * sizeof(jn_lit_entry_t), _Alignof(jn_lit_entry_t), "rt_core:lit_shutdown");
            sh->buckets = NULL;
            sh->cap = 0u;
            sh->count = 0u;
        }
#  if !JENNY_RT_SINGLE_THREADED
        jn_mutex_unlock(&sh->mu);
#  endif
    }
#  if JENNY_RT_SINGLE_THREADED
    g_lit_pool_enabled = false;
#  else
    atomic_store_explicit(&g_lit_pool_enabled, false, memory_order_release);
#  endif
}

#  if JENNY_RT_AUDIT_ALLOC
void __jn_audit_reset_for_test(void) {
#    if !JENNY_RT_SINGLE_THREADED
    jn_mutex_lock(&g_audit_mutex);
#    endif
    free(g_audit_slots);
    g_audit_slots = NULL;
    g_audit_cap = 0u;
    g_audit_used = 0u;
    g_audit_live = 0u;
    g_audit_bytes = 0u;
#    if !JENNY_RT_SINGLE_THREADED
    jn_mutex_unlock(&g_audit_mutex);
#    endif
}
#  endif

#endif /* JENNY_RT_TEST_FATAL_TRAP */
