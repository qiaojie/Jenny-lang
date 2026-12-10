#if !defined(_WIN32)
#  define _DEFAULT_SOURCE
#  define _POSIX_C_SOURCE 200809L
#endif

#include "rt_gc.h"

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE

#include <stdio.h>
#include <stdlib.h>

#if JENNY_RT_ENABLE_HANDLE
#  include "rt_handle.h"
#endif
#if JENNY_RT_ENABLE_ARENA
#  include "rt_arena.h"
#endif

/* ============================================================================
 * 内部辅助结构：按需弱侧表、KB 稀疏访问侧表、活跃守卫 LIFO 栈、工作栈
 * ============================================================================ */

typedef struct jn_gc_weak_entry {
    void*    obj_ptr;
    uint32_t gen;
    uint32_t next_free;
    bool     retired;
} jn_gc_weak_entry_t;

typedef struct jn_gc_weak_table {
    jn_gc_weak_entry_t* entries;
    uint32_t            len;
    uint32_t            cap;
    uint32_t            free_head;
    uint32_t            gen_max;
} jn_gc_weak_table_t;

typedef struct jn_gc_access_slot {
    uintptr_t   key; /* 0 表示空桶 */
    uint32_t    reads;
    bool        write;
    const char* last_site;
} jn_gc_access_slot_t;

typedef struct jn_gc_access_table {
    jn_gc_access_slot_t* slots;
    size_t               cap;
    size_t               count;
} jn_gc_access_table_t;

typedef struct jn_gc_guard_stack {
    jn_gc_guard_t** items;
    size_t          len;
    size_t          cap;
} jn_gc_guard_stack_t;

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
typedef struct jn_gc_mark_item {
    bool  is_custom;
    void* ptr;
    void (*custom_trace_fn)(void*, jn_gc_visit_fn);
} jn_gc_mark_item_t;

typedef struct jn_gc_mark_stack {
    jn_gc_mark_item_t* items;
    size_t             len;
    size_t             cap;
} jn_gc_mark_stack_t;
#endif

typedef struct jn_gc_domain_state {
    const jn_gc_type_desc_t* type_table;
    uint32_t                 type_table_len;
    jn_gc_weak_table_t       weak_table;
    jn_gc_access_table_t     access_table;
    jn_gc_guard_stack_t      active_guards;
    jn_gc_hdr_t*             destroy_head;
    jn_gc_hdr_t*             destroy_tail;
    jn_gc_hdr_t*             inflight_destroy;
    jn_gc_hdr_t*             pending_head;
    jn_gc_hdr_t*             pending_tail;
    bool                     destroying;
    bool                     in_finalizer;
    bool                     sealed;
    bool                     closed;
    uint32_t                 rc_max;
    uint32_t                 kb_read_max;
    size_t                   alloc_count;
    size_t                   live_count;
    jn_gc_teardown_phase_t   td_phase;
    bool                     hook_registered;
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    jn_gc_hdr_t*             debug_live_head;
    jn_gc_hdr_t*             debug_live_tail;
    jn_gc_hdr_t**            inflight_whites;
    size_t                   inflight_whites_len;
    jn_gc_mark_stack_t       mark_stack;
    size_t                   traceable_live_count;
#endif
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    jn_gc_shadow_frame_t*    shadow_top;
    jn_gc_comp_root_t*       comp_roots_head;
    uint32_t                 collect_threshold;
    uint32_t                 collect_growth_factor;
    uint32_t                 allocs_since_collect;
#  ifdef JENNY_RT_TEST_FATAL_TRAP
    bool                     inject_detach_fault;
#  endif
#endif
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    uint64_t                 next_obj_id;
    uint64_t                 next_guard_id;
    uint64_t                 next_frame_id;
    uint64_t                 next_root_id;
#else
    uint64_t                 next_guard_id;
#endif
} jn_gc_domain_state_t;

static jn_gc_domain_state_t g_gc = {
    .type_table = NULL,
    .type_table_len = 0u,
    .weak_table = { NULL, 0u, 0u, JN_IDX_NONE, JN_GC_GEN_DEFAULT_MAX },
    .access_table = { NULL, 0u, 0u },
    .active_guards = { NULL, 0u, 0u },
    .destroy_head = NULL,
    .destroy_tail = NULL,
    .inflight_destroy = NULL,
    .pending_head = NULL,
    .pending_tail = NULL,
    .destroying = false,
    .in_finalizer = false,
    .sealed = false,
    .closed = false,
    .rc_max = JN_GC_RC_DEFAULT_MAX,
    .kb_read_max = JN_GC_KB_READ_DEFAULT_MAX,
    .alloc_count = 0u,
    .live_count = 0u,
    .td_phase = JN_GC_TD_IDLE,
    .hook_registered = false,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    .debug_live_head = NULL,
    .debug_live_tail = NULL,
    .inflight_whites = NULL,
    .inflight_whites_len = 0u,
    .mark_stack = { NULL, 0u, 0u },
    .traceable_live_count = 0u,
#endif
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    .shadow_top = NULL,
    .comp_roots_head = NULL,
    .collect_threshold = 64u,
    .collect_growth_factor = 2u,
    .allocs_since_collect = 0u,
#  ifdef JENNY_RT_TEST_FATAL_TRAP
    .inject_detach_fault = false,
#  endif
#endif
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    .next_obj_id = 1ULL,
    .next_guard_id = 1ULL,
    .next_frame_id = 1ULL,
    .next_root_id = 1ULL,
#else
    .next_guard_id = 1ULL,
#endif
};

/* ============================================================================
 * 公共内联与基础工具
 * ============================================================================ */

static inline jn_gc_hdr_t* gc_hdr_from_payload(void* obj) {
    return (jn_gc_hdr_t*)((uint8_t*)obj - sizeof(jn_gc_hdr_t));
}

static inline const jn_gc_hdr_t* gc_hdr_from_payload_const(const void* obj) {
    return (const jn_gc_hdr_t*)((const uint8_t*)obj - sizeof(jn_gc_hdr_t));
}

static inline void* gc_payload_from_hdr(jn_gc_hdr_t* hdr) {
    return (void*)((uint8_t*)hdr + sizeof(jn_gc_hdr_t));
}

static inline uint64_t gc_obj_golden_id(const jn_gc_hdr_t* hdr) {
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    return hdr->golden_id;
#else
    (void)hdr;
    return 0ULL;
#endif
}

static const jn_gc_type_desc_t* gc_lookup_desc(uint16_t type_idx) {
    if (g_gc.type_table == NULL || (uint32_t)type_idx >= g_gc.type_table_len) {
        fprintf(stderr, "[jenny_rt] internal error: gc type_idx %u out of range (len=%u)\n",
                (unsigned)type_idx, (unsigned)g_gc.type_table_len);
        abort();
    }
    return &g_gc.type_table[type_idx];
}

static const char* gc_type_name(uint16_t type_idx) {
    if (g_gc.type_table == NULL || (uint32_t)type_idx >= g_gc.type_table_len) return "<unknown>";
    const char* n = g_gc.type_table[type_idx].type_name;
    return n != NULL ? n : "<anon>";
}

static bool gc_is_pow2(size_t a) {
    return a != 0u && (a & (a - 1u)) == 0u;
}

static void gc_fatal_reset_callback(void) {
    /* 规范 R13 §4.2 第 4 步：致命中止路径必复位 destroying，绝不反向 include rt_gc.h */
    g_gc.destroying = false;
    g_gc.in_finalizer = false;
    g_gc.td_phase = JN_GC_TD_FATAL;
}

static void gc_ensure_fatal_hook(void) {
    if (!g_gc.hook_registered) {
        __jn_set_fatal_reset_hook(gc_fatal_reset_callback);
        g_gc.hook_registered = true;
    }
}

static jn_gc_hdr_t* gc_check_alive(void* obj, const char* site) {
    if (obj == NULL || g_gc.closed) {
        fprintf(stderr, "[jenny_rt] internal error: gc UAF/null access at %s\n", site != NULL ? site : "<unknown>");
        abort();
    }
    jn_gc_hdr_t* hdr = gc_hdr_from_payload(obj);
    if ((hdr->flags & JN_GC_FLAG_DEAD) != 0u || hdr->rc == 0u) {
        fprintf(stderr, "[jenny_rt] internal error: gc UAF on DEAD object at %s\n", site != NULL ? site : "<unknown>");
        abort();
    }
    return hdr;
}

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
static void debug_live_insert(jn_gc_hdr_t* hdr) {
    hdr->debug_prev = g_gc.debug_live_tail;
    hdr->debug_next = NULL;
    if (g_gc.debug_live_tail != NULL) {
        g_gc.debug_live_tail->debug_next = hdr;
    } else {
        g_gc.debug_live_head = hdr;
    }
    g_gc.debug_live_tail = hdr;
    if (hdr->type_idx > 0u) g_gc.traceable_live_count++;
}

static void debug_live_remove(jn_gc_hdr_t* hdr) {
    if (hdr->debug_prev != NULL) {
        hdr->debug_prev->debug_next = hdr->debug_next;
    } else if (g_gc.debug_live_head == hdr) {
        g_gc.debug_live_head = hdr->debug_next;
    }
    if (hdr->debug_next != NULL) {
        hdr->debug_next->debug_prev = hdr->debug_prev;
    } else if (g_gc.debug_live_tail == hdr) {
        g_gc.debug_live_tail = hdr->debug_prev;
    }
    hdr->debug_prev = NULL;
    hdr->debug_next = NULL;
    if (hdr->type_idx > 0u && g_gc.traceable_live_count > 0u) {
        g_gc.traceable_live_count--;
    }
}
#endif

/* ============================================================================
 * 侵入式队列：destroy_queue 与 pending_free（零额外分配、零栈递归）
 * ============================================================================ */

static void destroy_queue_push(jn_gc_hdr_t* hdr) {
    hdr->queue_next = NULL;
    if (g_gc.destroy_tail != NULL) {
        g_gc.destroy_tail->queue_next = hdr;
    } else {
        g_gc.destroy_head = hdr;
    }
    g_gc.destroy_tail = hdr;
}

static jn_gc_hdr_t* destroy_queue_pop(void) {
    jn_gc_hdr_t* h = g_gc.destroy_head;
    if (h == NULL) return NULL;
    g_gc.destroy_head = h->queue_next;
    if (g_gc.destroy_head == NULL) g_gc.destroy_tail = NULL;
    h->queue_next = NULL;
    return h;
}

static void pending_free_push(jn_gc_hdr_t* hdr) {
    hdr->queue_next = NULL;
    if (g_gc.pending_tail != NULL) {
        g_gc.pending_tail->queue_next = hdr;
    } else {
        g_gc.pending_head = hdr;
    }
    g_gc.pending_tail = hdr;
}

void __jn_gc_drain_pending_free(void) {
    while (g_gc.pending_head != NULL) {
        jn_gc_hdr_t* hdr = g_gc.pending_head;
        g_gc.pending_head = hdr->queue_next;
        if (g_gc.pending_head == NULL) g_gc.pending_tail = NULL;
        hdr->queue_next = NULL;
        void* payload = gc_payload_from_hdr(hdr);
        void* base = (uint8_t*)payload - hdr->payload_offset;
        size_t sz = hdr->total_alloc_size;
        size_t al = hdr->total_alloc_align;
        __jn_free_at(base, sz, al, "rt_gc:obj");
    }
}

/* ============================================================================
 * KB 稀疏访问侧表（开放寻址 + 后向移位删除）与活跃守卫栈
 * ============================================================================ */

static size_t ptr_hash_idx(uintptr_t key, size_t mask) {
    uint64_t x = (uint64_t)key;
    x ^= x >> 30;
    x *= 0xbf58476d1ce4e5b9ULL;
    x ^= x >> 27;
    x *= 0x94d049bb133111ebULL;
    x ^= x >> 31;
    return (size_t)x & mask;
}

static void access_table_rehash(size_t ncap) {
    jn_gc_access_slot_t* ns = (jn_gc_access_slot_t*)__jn_alloc_at(
        ncap * sizeof(jn_gc_access_slot_t), _Alignof(jn_gc_access_slot_t), "rt_gc:access_table");
    memset(ns, 0, ncap * sizeof(jn_gc_access_slot_t));
    size_t mask = ncap - 1u;
    if (g_gc.access_table.slots != NULL) {
        for (size_t i = 0; i < g_gc.access_table.cap; i++) {
            if (g_gc.access_table.slots[i].key != 0u) {
                size_t pos = ptr_hash_idx(g_gc.access_table.slots[i].key, mask);
                while (ns[pos].key != 0u) pos = (pos + 1u) & mask;
                ns[pos] = g_gc.access_table.slots[i];
            }
        }
        __jn_free_at(
            g_gc.access_table.slots,
            g_gc.access_table.cap * sizeof(jn_gc_access_slot_t),
            _Alignof(jn_gc_access_slot_t),
            "rt_gc:access_table");
    }
    g_gc.access_table.slots = ns;
    g_gc.access_table.cap = ncap;
}

static jn_gc_access_slot_t* access_table_find(void* obj) {
    if (g_gc.access_table.count == 0u || g_gc.access_table.slots == NULL) return NULL;
    uintptr_t key = (uintptr_t)obj;
    size_t mask = g_gc.access_table.cap - 1u;
    size_t pos = ptr_hash_idx(key, mask);
    for (;;) {
        jn_gc_access_slot_t* s = &g_gc.access_table.slots[pos];
        if (s->key == 0u) return NULL;
        if (s->key == key) return s;
        pos = (pos + 1u) & mask;
    }
}

static jn_gc_access_slot_t* access_table_insert(void* obj) {
    if (g_gc.access_table.cap == 0u || (g_gc.access_table.count + 1u) * 10u >= g_gc.access_table.cap * 7u) {
        size_t ncap = g_gc.access_table.cap == 0u ? 16u : g_gc.access_table.cap * 2u;
        access_table_rehash(ncap);
    }
    uintptr_t key = (uintptr_t)obj;
    size_t mask = g_gc.access_table.cap - 1u;
    size_t pos = ptr_hash_idx(key, mask);
    while (g_gc.access_table.slots[pos].key != 0u) {
        if (g_gc.access_table.slots[pos].key == key) return &g_gc.access_table.slots[pos];
        pos = (pos + 1u) & mask;
    }
    g_gc.access_table.slots[pos].key = key;
    g_gc.access_table.slots[pos].reads = 0u;
    g_gc.access_table.slots[pos].write = false;
    g_gc.access_table.slots[pos].last_site = NULL;
    g_gc.access_table.count++;
    return &g_gc.access_table.slots[pos];
}

static void access_table_delete(void* obj) {
    if (g_gc.access_table.count == 0u || g_gc.access_table.slots == NULL) return;
    uintptr_t key = (uintptr_t)obj;
    size_t mask = g_gc.access_table.cap - 1u;
    size_t pos = ptr_hash_idx(key, mask);
    while (g_gc.access_table.slots[pos].key != 0u) {
        if (g_gc.access_table.slots[pos].key == key) {
            /* 后向移位删除，零墓碑退化 */
            size_t hole = pos;
            size_t cur = (hole + 1u) & mask;
            while (g_gc.access_table.slots[cur].key != 0u) {
                size_t ideal = ptr_hash_idx(g_gc.access_table.slots[cur].key, mask);
                bool wraps = (cur >= ideal) ? (hole >= ideal && hole < cur) : (hole >= ideal || hole < cur);
                if (wraps) {
                    g_gc.access_table.slots[hole] = g_gc.access_table.slots[cur];
                    hole = cur;
                }
                cur = (cur + 1u) & mask;
            }
            g_gc.access_table.slots[hole].key = 0u;
            g_gc.access_table.count--;
            return;
        }
        pos = (pos + 1u) & mask;
    }
}

static void guard_stack_push(jn_gc_guard_t* g) {
    if (g_gc.active_guards.len == g_gc.active_guards.cap) {
        size_t ncap = g_gc.active_guards.cap == 0u ? 16u : g_gc.active_guards.cap * 2u;
        g_gc.active_guards.items = (jn_gc_guard_t**)__jn_realloc_at(
            g_gc.active_guards.items,
            g_gc.active_guards.cap * sizeof(jn_gc_guard_t*),
            ncap * sizeof(jn_gc_guard_t*),
            _Alignof(jn_gc_guard_t*),
            "rt_gc:guard_stack");
        g_gc.active_guards.cap = ncap;
    }
    g_gc.active_guards.items[g_gc.active_guards.len++] = g;
}

/* ============================================================================
 * 按需弱侧表（R13 §5、C15 规范化、gen_max 饱和退役）
 * ============================================================================ */

static void gc_weak_invalidate_hdr(jn_gc_hdr_t* hdr, const char* site) {
    uint32_t idx = hdr->weak_entry_idx;
    if (idx == JN_IDX_NONE) return;
    if (idx >= g_gc.weak_table.len) abort();
    jn_gc_weak_entry_t* e = &g_gc.weak_table.entries[idx];
    uint32_t prev_gen = e->gen;
    e->obj_ptr = NULL;
    hdr->weak_entry_idx = JN_IDX_NONE;
    /* 先增后判：触顶 gen_max 即永久退役不入 freelist */
    if (e->gen < g_gc.weak_table.gen_max) {
        e->gen++;
    }
    if (e->gen >= g_gc.weak_table.gen_max) {
        e->retired = true;
        e->next_free = JN_IDX_NONE;
    } else {
        e->next_free = g_gc.weak_table.free_head;
        g_gc.weak_table.free_head = idx;
    }
    __jn_golden_emit_gc_weak(
        JN_GOLDEN_WEAK_INVALIDATE,
        gc_obj_golden_id(hdr),
        idx,
        prev_gen,
        false,
        false,
        site);
}

/* ============================================================================
 * 公共核 API（JENNY_RT_GC_MODE >= 1）
 * ============================================================================ */

void __jn_gc_register_type_table(const jn_gc_type_desc_t* table, uint32_t len) {
    if (table == NULL || len == 0u) {
        fprintf(stderr, "[jenny_rt] internal error: invalid gc type table\n");
        abort();
    }
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    if (table[0].trace_fn != NULL || table[0].detach_fn != NULL) {
        fprintf(stderr, "[jenny_rt] internal error: type_table[0] must be none/non-traceable\n");
        abort();
    }
#endif
    g_gc.type_table = table;
    g_gc.type_table_len = len;
}

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static bool gc_is_quiescent(void) {
    return !g_gc.closed && !g_gc.destroying && !g_gc.in_finalizer &&
           g_gc.destroy_head == NULL && g_gc.td_phase == JN_GC_TD_IDLE;
}
#endif

static void* gc_alloc_impl(uint16_t type_idx, size_t payload_size, size_t payload_align, bool is_fn, const char* site) {
    gc_ensure_fatal_hook();
    /* 设计卡 FC-1：已关闭域禁止分配（R13 §4.2 终结期/已封闭但未关闭域允许托管分配，仅不触发收集），非法对齐或越界 type_idx 立即失败关闭 */
    if (g_gc.closed) {
        fprintf(stderr, "[jenny_rt] internal error: gc alloc on closed domain at %s\n", site != NULL ? site : "<unknown>");
        abort();
    }
    (void)gc_lookup_desc(type_idx);
    if (!gc_is_pow2(payload_align)) {
        fprintf(stderr, "[jenny_rt] internal error: gc alloc align %zu not power of two\n", payload_align);
        abort();
    }

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    /* 分配安全点确定性触发后备追踪（in_finalizer / destroying 期间不重入） */
    if (gc_is_quiescent() && g_gc.traceable_live_count > 0u &&
        g_gc.collect_threshold > 0u && g_gc.allocs_since_collect >= g_gc.collect_threshold) {
        (void)__jn_gc_collect_cycles(site);
    }
#endif

    size_t align = payload_align < _Alignof(jn_gc_hdr_t) ? _Alignof(jn_gc_hdr_t) : payload_align;
    size_t hsz = sizeof(jn_gc_hdr_t);
    if (hsz > SIZE_MAX - (align - 1u)) {
        __jn_panic_bad_length((int64_t)payload_size, site);
    }
    size_t payload_off = (hsz + align - 1u) & ~(align - 1u);
    if (payload_size > SIZE_MAX - payload_off || payload_off > (size_t)UINT32_MAX) {
        __jn_panic_bad_length((int64_t)payload_size, site);
    }
    size_t total_size = payload_off + payload_size;

    /* R13 §4.3 #3：分配失败前必先排空 pending_free，仍失败报致命 OUT_OF_MEMORY */
    void* base = __jn_try_alloc_at(total_size, align, "rt_gc:obj");
    if (base == NULL) {
        __jn_gc_drain_pending_free();
        base = __jn_try_alloc_at(total_size, align, "rt_gc:obj");
        if (base == NULL) {
            __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "gc heap allocation failed after draining pending_free", site);
        }
    }

    uint8_t* payload = (uint8_t*)base + payload_off;
    jn_gc_hdr_t* hdr = (jn_gc_hdr_t*)(payload - sizeof(jn_gc_hdr_t));
    memset(hdr, 0, sizeof(jn_gc_hdr_t));
    hdr->rc = 1u;
    hdr->type_idx = type_idx;
    hdr->alloc_info = is_fn ? JN_GC_ALLOC_INFO_IS_FN : 0u;
    hdr->flags = 0u;
    hdr->weak_entry_idx = JN_IDX_NONE;
    hdr->payload_offset = (uint32_t)payload_off;
    hdr->total_alloc_size = total_size;
    hdr->total_alloc_align = align;
    hdr->queue_next = NULL;

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    hdr->alloc_site = site != NULL ? site : "<unknown>";
    debug_live_insert(hdr);
#endif
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    hdr->golden_id = g_gc.next_obj_id++;
#endif

    g_gc.alloc_count++;
    g_gc.live_count++;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    g_gc.allocs_since_collect++;
#endif

    __jn_golden_emit_gc_alloc(gc_obj_golden_id(hdr), gc_type_name(type_idx), (uint32_t)type_idx, site);
    return (void*)payload;
}

void* __jn_gc_alloc(uint16_t type_idx, size_t payload_size, size_t payload_align, const char* site) {
    return gc_alloc_impl(type_idx, payload_size, payload_align, false, site);
}

void* __jn_gc_alloc_fn(uint16_t type_idx, size_t payload_size, size_t payload_align, const char* site) {
    return gc_alloc_impl(type_idx, payload_size, payload_align, true, site);
}

void* __jn_gc_retain_reason(void* obj, jn_golden_retain_reason_t reason, const char* site) {
    if (obj == NULL) return NULL;
    jn_gc_hdr_t* hdr = gc_check_alive(obj, site);
    /* 设计卡 FC-2：先判后增，触达 rc_max 原子撤回并抛可恢复 REFCOUNT_OVERFLOW */
    if (hdr->rc >= g_gc.rc_max) {
        __jn_fault_recoverable(JN_FAULT_REFCOUNT_OVERFLOW, "gc refcount overflow", site);
    }
    hdr->rc++;
    __jn_golden_emit_gc_retain(gc_obj_golden_id(hdr), hdr->rc, reason, site);
    return obj;
}

void* __jn_gc_retain(void* obj, const char* site) {
    return __jn_gc_retain_reason(obj, JN_GOLDEN_RETAIN_COPY, site);
}

static void gc_run_destroy_object(
    jn_gc_hdr_t* cur,
    const char* site,
    bool* io_has_first,
    jn_fault_record_t* io_first,
    bool* io_raised_teardown) {
    const jn_gc_type_desc_t* desc = gc_lookup_desc(cur->type_idx);
    void* payload = gc_payload_from_hdr(cur);
    if (desc->teardown_field_count > 0u && desc->teardown_field_fn != NULL) {
        /* 规范 R13 §4.2 第 1 步（核对补充 1a）：逐字段执行，首次可恢复故障转拆除态后完成 cur 剩余字段 */
        for (volatile uint32_t f = 0u; f < desc->teardown_field_count; f++) {
            jn_step_trap_t trap;
            __jn_step_trap_push(&trap);
            if (setjmp(trap.env) == 0) {
                desc->teardown_field_fn(payload, f);
                __jn_step_trap_pop(&trap);
            } else {
                if (!(*io_has_first)) {
                    *io_has_first = true;
                    *io_first = trap.caught;
                    __jn_current_domain()->in_teardown++;
                    *io_raised_teardown = true;
                }
            }
        }
    } else if (desc->drop_fn != NULL) {
        jn_step_trap_t trap;
        __jn_step_trap_push(&trap);
        if (setjmp(trap.env) == 0) {
            desc->drop_fn(payload);
            __jn_step_trap_pop(&trap);
        } else {
            if (!(*io_has_first)) {
                *io_has_first = true;
                *io_first = trap.caught;
                __jn_current_domain()->in_teardown++;
                *io_raised_teardown = true;
            }
        }
    }
    (void)site;
}

void __jn_gc_release(void* obj, const char* site) {
    if (obj == NULL) return;
    if (g_gc.closed) {
        fprintf(stderr, "[jenny_rt] internal error: gc_release on closed domain at %s\n", site != NULL ? site : "<unknown>");
        abort();
    }
    jn_gc_hdr_t* hdr = gc_hdr_from_payload(obj);
    if ((hdr->flags & JN_GC_FLAG_DEAD) != 0u || hdr->rc == 0u) {
        fprintf(stderr, "[jenny_rt] internal error: gc double release on DEAD object at %s\n", site != NULL ? site : "<unknown>");
        abort();
    }
    hdr->rc--;
    __jn_golden_emit_gc_release(gc_obj_golden_id(hdr), hdr->rc, site);
    if (hdr->rc > 0u) return;

    /* 核对补充 2（RT-Vol.4 §2.2 第 1 条）：rc 归零时若存在活跃 KB 登记，立即报 RUNTIME_BORROW_VIOLATION */
    if ((hdr->flags & JN_GC_FLAG_ACCESSED) != 0u && access_table_find(obj) != NULL) {
        __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, "gc rc reached zero with active KB access guard", site);
    }

    /* 规范 R13 §4.2：归零瞬间先失效弱表项，防析构钩子经 upgrade() 复活 */
    if ((hdr->flags & JN_GC_FLAG_HAS_WEAK) != 0u) {
        gc_weak_invalidate_hdr(hdr, site);
    }

    destroy_queue_push(hdr);
    if (g_gc.destroying) return;

    g_gc.destroying = true;
    bool prev_in_finalizer = g_gc.in_finalizer;
    g_gc.in_finalizer = true;

    bool has_first = false;
    bool raised_teardown = false;
    jn_fault_record_t first_fault;
    memset(&first_fault, 0, sizeof(first_fault));

    while (g_gc.destroy_head != NULL) {
        jn_gc_hdr_t* cur = destroy_queue_pop();
        g_gc.inflight_destroy = cur;
        cur->flags |= JN_GC_FLAG_DEAD;
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        debug_live_remove(cur);
#endif
        if (g_gc.live_count > 0u) g_gc.live_count--;
        const char* tname = gc_type_name(cur->type_idx);
        __jn_golden_emit_gc_dead(gc_obj_golden_id(cur), tname, JN_GOLDEN_DEAD_RC_ZERO, site);
        __jn_golden_emit_drop("gc", tname, site);

        gc_run_destroy_object(cur, site, &has_first, &first_fault, &raised_teardown);
        g_gc.inflight_destroy = NULL;
        pending_free_push(cur);
    }

    g_gc.destroying = false;
    g_gc.in_finalizer = prev_in_finalizer;

    if (raised_teardown && __jn_current_domain()->in_teardown > 0u) {
        __jn_current_domain()->in_teardown--;
    }
    if (has_first) {
        __jn_fault_recoverable(first_fault.code, first_fault.detail, first_fault.site);
    }
}

bool __jn_gc_is_alive(const void* obj) {
    if (obj == NULL || g_gc.closed) return false;
    const jn_gc_hdr_t* hdr = gc_hdr_from_payload_const(obj);
    return (hdr->flags & JN_GC_FLAG_DEAD) == 0u && hdr->rc > 0u;
}

uint32_t __jn_gc_ref_count(const void* obj) {
    if (obj == NULL || g_gc.closed) return 0u;
    const jn_gc_hdr_t* hdr = gc_hdr_from_payload_const(obj);
    return hdr->rc;
}

bool __jn_gc_ref_eq(const void* a, const void* b, const char* site) {
    if (a != NULL) (void)gc_check_alive((void*)a, site);
    if (b != NULL) (void)gc_check_alive((void*)b, site);
    return a == b;
}

uint32_t __jn_gc_ref_hash(const void* obj, const char* site) {
    if (obj == NULL) return JN_HASH32_NULL;
    (void)gc_check_alive((void*)obj, site);
    /* P-40 v1.1 §3.2 #2 & #5：将 (uint64_t)(uintptr_t)obj 折叠为全雪崩 u32 */
    uint64_t bits = (uint64_t)(uintptr_t)obj;
    uint32_t lo = (uint32_t)bits;
    uint32_t hi = (uint32_t)(bits >> 32);
    uint32_t h = __jn_fmix32(lo ^ JN_HASH32_BASIS);
    if (hi == 0u) return h;
    return __jn_fmix32(h ^ (hi + 0x9e3779b9u));
}

/* ============================================================================
 * 弱引用 API（MODE >= 1）
 * ============================================================================ */

jn_gc_weak_ref_t __jn_gc_weak_create(void* obj, const char* site) {
    jn_gc_hdr_t* hdr = gc_check_alive(obj, site);
    if ((hdr->alloc_info & JN_GC_ALLOC_INFO_IS_FN) != 0u) {
        fprintf(stderr, "[jenny_rt] internal error: gc fn does not support .weak() at %s\n", site != NULL ? site : "<unknown>");
        abort();
    }
    if (hdr->weak_entry_idx != JN_IDX_NONE) {
        uint32_t idx = hdr->weak_entry_idx;
        jn_gc_weak_entry_t* e = &g_gc.weak_table.entries[idx];
        __jn_golden_emit_gc_weak(JN_GOLDEN_WEAK_CREATE, gc_obj_golden_id(hdr), idx, e->gen, false, false, site);
        jn_gc_weak_ref_t out = { idx, e->gen };
        return out;
    }

    uint32_t idx = JN_IDX_NONE;
    if (g_gc.weak_table.free_head != JN_IDX_NONE) {
        idx = g_gc.weak_table.free_head;
        jn_gc_weak_entry_t* reused = &g_gc.weak_table.entries[idx];
        if (reused->retired || reused->obj_ptr != NULL) abort();
        g_gc.weak_table.free_head = reused->next_free;
        reused->next_free = JN_IDX_NONE;
        reused->obj_ptr = obj;
    } else {
        if (g_gc.weak_table.len >= JN_IDX_NONE) {
            __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "gc weak table capacity exhausted", site);
        }
        if (g_gc.weak_table.len == g_gc.weak_table.cap) {
            uint32_t ncap = g_gc.weak_table.cap == 0u ? 16u : g_gc.weak_table.cap * 2u;
            g_gc.weak_table.entries = (jn_gc_weak_entry_t*)__jn_realloc_at(
                g_gc.weak_table.entries,
                (size_t)g_gc.weak_table.cap * sizeof(jn_gc_weak_entry_t),
                (size_t)ncap * sizeof(jn_gc_weak_entry_t),
                _Alignof(jn_gc_weak_entry_t),
                "rt_gc:weak_table");
            g_gc.weak_table.cap = ncap;
        }
        idx = g_gc.weak_table.len++;
        g_gc.weak_table.entries[idx].obj_ptr = obj;
        g_gc.weak_table.entries[idx].gen = 1u;
        g_gc.weak_table.entries[idx].next_free = JN_IDX_NONE;
        g_gc.weak_table.entries[idx].retired = false;
    }

    hdr->weak_entry_idx = idx;
    hdr->flags |= JN_GC_FLAG_HAS_WEAK;
    uint32_t gen = g_gc.weak_table.entries[idx].gen;
    __jn_golden_emit_gc_weak(JN_GOLDEN_WEAK_CREATE, gc_obj_golden_id(hdr), idx, gen, false, false, site);
    jn_gc_weak_ref_t out = { idx, gen };
    return out;
}

static bool gc_weak_entry_live(const jn_gc_weak_ref_t* w) {
    if (w == NULL || w->entry_idx == JN_IDX_NONE || g_gc.closed) return false;
    if (w->entry_idx >= g_gc.weak_table.len) return false;
    const jn_gc_weak_entry_t* e = &g_gc.weak_table.entries[w->entry_idx];
    if (e->obj_ptr == NULL || e->gen != w->gen) return false;
    const jn_gc_hdr_t* hdr = gc_hdr_from_payload_const(e->obj_ptr);
    return (hdr->flags & JN_GC_FLAG_DEAD) == 0u && hdr->rc > 0u;
}

void* __jn_gc_weak_upgrade(jn_gc_weak_ref_t* w, const char* site) {
    if (w == NULL || w->entry_idx == JN_IDX_NONE) return NULL;
    uint32_t entry_idx = w->entry_idx;
    uint32_t gen = w->gen;
    if (!gc_weak_entry_live(w)) {
        *w = JN_GC_WEAK_NULL;
        __jn_golden_emit_gc_weak(JN_GOLDEN_WEAK_UPGRADE, 0ULL, entry_idx, gen, true, false, site);
        return NULL;
    }
    void* obj = g_gc.weak_table.entries[entry_idx].obj_ptr;
    (void)__jn_gc_retain_reason(obj, JN_GOLDEN_RETAIN_UPGRADE, site);
    jn_gc_hdr_t* hdr = gc_hdr_from_payload(obj);
    __jn_golden_emit_gc_weak(JN_GOLDEN_WEAK_UPGRADE, gc_obj_golden_id(hdr), entry_idx, gen, true, true, site);
    return obj;
}

bool __jn_gc_weak_is_alive(jn_gc_weak_ref_t* w, const char* site) {
    (void)site;
    if (w == NULL || w->entry_idx == JN_IDX_NONE) return false;
    if (!gc_weak_entry_live(w)) {
        *w = JN_GC_WEAK_NULL;
        return false;
    }
    return true;
}

bool __jn_gc_weak_eq(jn_gc_weak_ref_t* a, jn_gc_weak_ref_t* b, const char* site) {
    bool la = __jn_gc_weak_is_alive(a, site);
    bool lb = __jn_gc_weak_is_alive(b, site);
    if (!la && !lb) return true;
    if (!la || !lb) return false;
    return a->entry_idx == b->entry_idx && a->gen == b->gen;
}

/* ============================================================================
 * KA / KB 隐式守卫与全写路径检查点（B1 GcRcGuard，MODE >= 1）
 * ============================================================================ */

static jn_golden_guard_mode_t to_golden_guard_mode(jn_gc_guard_mode_t m) {
    switch (m) {
        case JN_GC_GUARD_READ:    return JN_GOLDEN_GMODE_READ;
        case JN_GC_GUARD_RESERVE: return JN_GOLDEN_GMODE_RESERVE;
        case JN_GC_GUARD_WRITE:   return JN_GOLDEN_GMODE_WRITE;
        default: abort();
    }
}

jn_gc_guard_t __jn_gc_guard_enter(void* obj, jn_gc_guard_mode_t mode, const char* site) {
    jn_gc_hdr_t* hdr = gc_check_alive(obj, site);
    /* 先 KA：v0.2 恒执行 retain（触顶报 REFCOUNT_OVERFLOW 且不动 KB） */
    (void)__jn_gc_retain_reason(obj, JN_GOLDEN_RETAIN_KA, site);

    jn_gc_access_slot_t* entry = access_table_find(obj);
    if (mode == JN_GC_GUARD_READ || mode == JN_GC_GUARD_RESERVE) {
        if (entry != NULL && entry->write) {
            hdr->rc--; /* 同步回滚 KA */
            __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, "gc object already has active write guard", site);
        }
        uint32_t cur_reads = entry != NULL ? entry->reads : 0u;
        if (cur_reads >= g_gc.kb_read_max) {
            hdr->rc--; /* 同步回滚 KA */
            __jn_fault_recoverable(JN_FAULT_BORROW_COUNT_OVERFLOW, "gc KB read guard count overflow", site);
        }
        if (entry == NULL) {
            entry = access_table_insert(obj);
            entry->reads = 1u;
            entry->write = false;
            entry->last_site = site;
            hdr->flags |= JN_GC_FLAG_ACCESSED;
        } else {
            entry->reads++;
            entry->last_site = site;
        }
    } else {
        if (entry != NULL) {
            hdr->rc--; /* 同步回滚 KA */
            __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, "gc object already has active guard, write denied", site);
        }
        entry = access_table_insert(obj);
        entry->reads = 0u;
        entry->write = true;
        entry->last_site = site;
        hdr->flags |= JN_GC_FLAG_ACCESSED;
    }

    jn_gc_guard_t g;
    g.obj = obj;
    g.mode = mode;
    g.has_ka = true;
    g.released = false;
    g.site = site;
    g.guard_id = g_gc.next_guard_id++;
    /* 压入活跃守卫 ID 记录（返回按值结构，外部传址退出；用 guard_id 校验严格 LIFO） */
    guard_stack_push((jn_gc_guard_t*)(uintptr_t)g.guard_id);
    __jn_golden_emit_gc_guard(
        JN_GOLDEN_GUARD_ENTER,
        g.guard_id,
        gc_obj_golden_id(hdr),
        to_golden_guard_mode(mode),
        site);
    return g;
}

void __jn_gc_guard_upgrade(jn_gc_guard_t* guard, const char* site) {
    if (guard == NULL || guard->released) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_upgrade on null/released guard at %s\n", site ? site : "<unknown>");
        abort();
    }
    jn_gc_hdr_t* hdr = gc_check_alive(guard->obj, site);
    if (guard->mode != JN_GC_GUARD_RESERVE) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_upgrade expects Reserve mode\n");
        abort();
    }
    jn_gc_access_slot_t* entry = access_table_find(guard->obj);
    if (entry == NULL || entry->reads == 0u) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_upgrade missing KB entry\n");
        abort();
    }
    if (entry->write || entry->reads != 1u) {
        /* 升级冲突：零脏改写，保持 Reserve 与 KA/KB 完好交由外层 LIFO 退出 */
        __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, "gc Reserve->Write upgrade conflicted with active guard", site);
    }
    entry->reads = 0u;
    entry->write = true;
    entry->last_site = site;
    guard->mode = JN_GC_GUARD_WRITE;
    __jn_golden_emit_gc_guard(
        JN_GOLDEN_GUARD_UPGRADE,
        guard->guard_id,
        gc_obj_golden_id(hdr),
        JN_GOLDEN_GMODE_WRITE,
        site);
}

void __jn_gc_guard_exit(jn_gc_guard_t* guard, const char* site) {
    if (guard == NULL || guard->released) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_exit double release at %s\n", site ? site : "<unknown>");
        abort();
    }
    if (g_gc.closed) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_exit on closed domain\n");
        abort();
    }
    if (g_gc.active_guards.len == 0u ||
        (uint64_t)(uintptr_t)g_gc.active_guards.items[g_gc.active_guards.len - 1u] != guard->guard_id) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_exit LIFO order violation\n");
        abort();
    }
    g_gc.active_guards.len--;
    guard->released = true;

    jn_gc_hdr_t* hdr = gc_hdr_from_payload(guard->obj);
    jn_gc_access_slot_t* entry = access_table_find(guard->obj);
    if (entry == NULL) {
        fprintf(stderr, "[jenny_rt] internal error: gc_guard_exit missing KB entry\n");
        abort();
    }
    if (guard->mode == JN_GC_GUARD_WRITE) {
        if (!entry->write || entry->reads != 0u) abort();
        access_table_delete(guard->obj);
        hdr->flags &= (uint8_t)~JN_GC_FLAG_ACCESSED;
    } else {
        if (entry->write || entry->reads == 0u) abort();
        entry->reads--;
        if (entry->reads == 0u) {
            access_table_delete(guard->obj);
            hdr->flags &= (uint8_t)~JN_GC_FLAG_ACCESSED;
        }
    }
    __jn_golden_emit_gc_guard(
        JN_GOLDEN_GUARD_EXIT,
        guard->guard_id,
        gc_obj_golden_id(hdr),
        to_golden_guard_mode(guard->mode),
        site);

    /* 先销 KB 再释 KA（允许此处归零触发级联析构） */
    if (guard->has_ka) {
        __jn_gc_release(guard->obj, site);
    }
}

void __jn_gc_write_check(void* obj, const char* site) {
    if (obj == NULL) return;
    jn_gc_hdr_t* hdr = gc_check_alive(obj, site);
    /* E-1 永不消除快路径 */
    if ((hdr->flags & JN_GC_FLAG_ACCESSED) == 0u) return;
    jn_gc_access_slot_t* entry = access_table_find(obj);
    if (entry == NULL) {
        fprintf(stderr, "[jenny_rt] internal error: ACCESSED bit set without KB entry\n");
        abort();
    }
    __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, "gc write conflicts with active KB borrow", site);
}

/* ============================================================================
 * MODE >= 2 共享：显式迭代工作栈标记 & 两遍清扫（MODE == 1 物理裁除）
 * ============================================================================ */

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG

static void mark_stack_push_item(jn_gc_mark_item_t it) {
    if (g_gc.mark_stack.len == g_gc.mark_stack.cap) {
        size_t ncap = g_gc.mark_stack.cap == 0u ? 64u : g_gc.mark_stack.cap * 2u;
        g_gc.mark_stack.items = (jn_gc_mark_item_t*)__jn_realloc_at(
            g_gc.mark_stack.items,
            g_gc.mark_stack.cap * sizeof(jn_gc_mark_item_t),
            ncap * sizeof(jn_gc_mark_item_t),
            _Alignof(jn_gc_mark_item_t),
            "rt_gc:mark_stack");
        g_gc.mark_stack.cap = ncap;
    }
    g_gc.mark_stack.items[g_gc.mark_stack.len++] = it;
}

static size_t g_mark_active_count = 0u;

static void gc_visit_mark_cb(void* obj) {
    if (obj == NULL) return;
    jn_gc_hdr_t* hdr = gc_hdr_from_payload(obj);
    if ((hdr->flags & JN_GC_FLAG_DEAD) != 0u || hdr->rc == 0u) return;
    if ((hdr->flags & JN_GC_FLAG_MARKED) != 0u) return;
    hdr->flags |= JN_GC_FLAG_MARKED;
    g_mark_active_count++;
    jn_gc_mark_item_t it = { false, obj, NULL };
    mark_stack_push_item(it);
}

static void gc_drain_mark_stack(void) {
    while (g_gc.mark_stack.len > 0u) {
        jn_gc_mark_item_t it = g_gc.mark_stack.items[--g_gc.mark_stack.len];
        if (it.is_custom) {
            if (it.ptr != NULL && it.custom_trace_fn != NULL) {
                it.custom_trace_fn(it.ptr, gc_visit_mark_cb);
            }
        } else {
            jn_gc_hdr_t* hdr = gc_hdr_from_payload(it.ptr);
            if (hdr->type_idx == 0u) continue;
            const jn_gc_type_desc_t* desc = gc_lookup_desc(hdr->type_idx);
            if (desc->trace_fn != NULL) {
                desc->trace_fn(it.ptr, gc_visit_mark_cb);
            }
        }
    }
}

#if JENNY_RT_ENABLE_HANDLE
static void gc_handle_root_seed_cb(void* payload_ptr, uint16_t gc_type_idx, void* ctx) {
    (void)ctx;
    if (payload_ptr == NULL || gc_type_idx == 0u) return;
    const jn_gc_type_desc_t* desc = gc_lookup_desc(gc_type_idx);
    if (desc->trace_fn != NULL) {
        jn_gc_mark_item_t it = { true, payload_ptr, desc->trace_fn };
        mark_stack_push_item(it);
    }
}
#endif

static size_t gc_mark_roots_internal(bool retained_only_handles) {
    g_gc.mark_stack.len = 0u;
    g_mark_active_count = 0u;

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    if (!retained_only_handles) {
        /* 1) 影子帧链 */
        for (jn_gc_shadow_frame_t* f = g_gc.shadow_top; f != NULL; f = f->prev) {
            for (uint32_t i = 0u; i < f->count; i++) {
                if (f->slots[i] != NULL) gc_visit_mark_cb(f->slots[i]);
            }
        }
        /* 2) 普通复合根双链表 */
        for (jn_gc_comp_root_t* r = g_gc.comp_roots_head; r != NULL; r = r->next) {
            if (r->host_kind == JN_GC_HOST_HANDLE_TABLE) continue;
            if (r->host_ptr != NULL && r->type_idx > 0) {
                const jn_gc_type_desc_t* desc = gc_lookup_desc((uint16_t)r->type_idx);
                if (desc->trace_fn != NULL) {
                    jn_gc_mark_item_t it = { true, r->host_ptr, desc->trace_fn };
                    mark_stack_push_item(it);
                }
            }
        }
    }
#endif

    /* 3) 句柄表根（MODE==3 正常或保留；MODE==2 仅用于第 5 步排除防御保留闭包，不编常规复合根链表） */
#if JENNY_RT_ENABLE_HANDLE
    __jn_handle_table_foreach_root(retained_only_handles, gc_handle_root_seed_cb, NULL);
#else
    (void)retained_only_handles;
#endif

    gc_drain_mark_stack();
    return g_mark_active_count;
}

static void gc_clear_all_marks(void) {
    for (jn_gc_hdr_t* h = g_gc.debug_live_head; h != NULL; h = h->debug_next) {
        h->flags &= (uint8_t)~JN_GC_FLAG_MARKED;
    }
}

/* ---- 两遍清扫拆边回调上下文 ---- */
typedef struct gc_detach_ctx {
    jn_gc_hdr_t* cur_white;
    const char*  site;
    bool         inject_once;
    bool         injected_now;
} gc_detach_ctx_t;

static gc_detach_ctx_t g_detach_ctx = { NULL, NULL, false, false };

static void gc_sweep_detach_slot_cb(void** slot) {
    if (slot == NULL || *slot == NULL) return;
    void* target_ptr = *slot;
    jn_gc_hdr_t* thdr = gc_hdr_from_payload(target_ptr);
    if ((thdr->flags & JN_GC_FLAG_MARKED) != 0u) {
        /* 指向存活对象：精确 rc-- 一次并断言 rc > 0，随后立即清槽（K7-D7） */
        if ((thdr->flags & JN_GC_FLAG_DEAD) != 0u || thdr->rc == 0u) {
            fprintf(stderr, "[jenny_rt] internal error: detach live edge on DEAD/zero-rc object\n");
            abort();
        }
        thdr->rc--;
        if (thdr->rc == 0u) {
            fprintf(stderr, "[jenny_rt] internal error: surviving marked object rc dropped to 0 during detach\n");
            abort();
        }
        __jn_golden_emit_gc_release(gc_obj_golden_id(thdr), thdr->rc, g_detach_ctx.site);
        __jn_golden_emit_gc_sweep(
            JN_GOLDEN_SWEEP_DETACH,
            false, 0u,
            true, gc_obj_golden_id(g_detach_ctx.cur_white),
            true, gc_obj_golden_id(thdr),
            g_detach_ctx.site);
        /* 先清槽再处理可选故障注入，保证续做绝不重复 release（K7-V11） */
        *slot = NULL;
        if (g_detach_ctx.inject_once && !g_detach_ctx.injected_now) {
            g_detach_ctx.injected_now = true;
            __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "injected detach fault after clearing live edge", g_detach_ctx.site);
        }
    } else {
        /* 指向 W 内白对象：只清槽、绝不动 rc（K7-M8） */
        __jn_golden_emit_gc_sweep(
            JN_GOLDEN_SWEEP_DETACH,
            false, 0u,
            true, gc_obj_golden_id(g_detach_ctx.cur_white),
            true, gc_obj_golden_id(thdr),
            g_detach_ctx.site);
        *slot = NULL;
    }
}

/* 对白集合 white[0..white_len) 执行完整两遍清扫（冻结弱项失效 -> 拆边遍 -> 原生 teardown 遍逐对象提交 DEAD -> 复位 MARKED） */
static size_t gc_run_two_pass_sweep_on_whites(
    jn_gc_hdr_t** whites,
    size_t white_len,
    const char* site,
    bool* io_has_first_fault,
    jn_fault_record_t* io_first_fault,
    bool* io_raised_teardown) {
    if (white_len == 0u) return 0u;

    __jn_golden_emit_gc_sweep(JN_GOLDEN_SWEEP_BEGIN, true, white_len, false, 0ULL, false, 0ULL, site);

    /* 第 1 阶段：先失效 W 全部弱表项（绝不提前置 DEAD，G-48） */
    for (size_t i = 0u; i < white_len; i++) {
        if ((whites[i]->flags & JN_GC_FLAG_HAS_WEAK) != 0u) {
            gc_weak_invalidate_hdr(whites[i], site);
        }
    }

    /* 第 2 阶段（第 1 遍：拆边遍）：逐对象拆解强 gc 槽，支持拆边中途故障续做且已清边绝不重复 release */
    bool want_detach_fault = false;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
#  ifdef JENNY_RT_TEST_FATAL_TRAP
    want_detach_fault = g_gc.inject_detach_fault;
    g_gc.inject_detach_fault = false;
#  endif
#endif
    for (volatile size_t i = 0u; i < white_len; i++) {
        jn_gc_hdr_t* wh = whites[i];
        if (wh->type_idx == 0u) continue;
        const jn_gc_type_desc_t* desc = gc_lookup_desc(wh->type_idx);
        if (desc->detach_fn == NULL) continue;
        g_detach_ctx.cur_white = wh;
        g_detach_ctx.site = site;
        g_detach_ctx.inject_once = want_detach_fault;
        g_detach_ctx.injected_now = false;
        /* 若中途抛首次可恢复故障，因已清槽，继续对该白对象剩余槽位重跑 detach_fn 安全幂等 */
        for (;;) {
            jn_step_trap_t trap;
            __jn_step_trap_push(&trap);
            if (setjmp(trap.env) == 0) {
                desc->detach_fn(gc_payload_from_hdr(wh), gc_sweep_detach_slot_cb);
                __jn_step_trap_pop(&trap);
                break;
            } else {
                if (io_has_first_fault != NULL && !(*io_has_first_fault)) {
                    *io_has_first_fault = true;
                    if (io_first_fault != NULL) *io_first_fault = trap.caught;
                    __jn_current_domain()->in_teardown++;
                    if (io_raised_teardown != NULL) *io_raised_teardown = true;
                }
                want_detach_fault = false;
                g_detach_ctx.inject_once = false;
            }
        }
    }

    /* 第 3 阶段（第 2 遍：原生 teardown 遍与逐对象提交置 DEAD） */
    size_t collected = 0u;
    for (volatile size_t i = 0u; i < white_len; i++) {
        jn_gc_hdr_t* wh = whites[i];
        const jn_gc_type_desc_t* desc = gc_lookup_desc(wh->type_idx);
        void* payload = gc_payload_from_hdr(wh);

        if (desc->teardown_field_count > 0u && desc->teardown_field_fn != NULL) {
            for (volatile uint32_t f = 0u; f < desc->teardown_field_count; f++) {
                jn_step_trap_t trap;
                __jn_step_trap_push(&trap);
                if (setjmp(trap.env) == 0) {
                    desc->teardown_field_fn(payload, f);
                    __jn_step_trap_pop(&trap);
                } else {
                    if (io_has_first_fault != NULL && !(*io_has_first_fault)) {
                        *io_has_first_fault = true;
                        if (io_first_fault != NULL) *io_first_fault = trap.caught;
                        __jn_current_domain()->in_teardown++;
                        if (io_raised_teardown != NULL) *io_raised_teardown = true;
                    }
                }
            }
        } else {
            jn_gc_drop_fn fn = desc->native_teardown_fn != NULL ? desc->native_teardown_fn : desc->drop_fn;
            if (fn != NULL) {
                jn_step_trap_t trap;
                __jn_step_trap_push(&trap);
                if (setjmp(trap.env) == 0) {
                    fn(payload);
                    __jn_step_trap_pop(&trap);
                } else {
                    if (io_has_first_fault != NULL && !(*io_has_first_fault)) {
                        *io_has_first_fault = true;
                        if (io_first_fault != NULL) *io_first_fault = trap.caught;
                        __jn_current_domain()->in_teardown++;
                        if (io_raised_teardown != NULL) *io_raised_teardown = true;
                    }
                }
            }
        }

        /* 逐对象提交：仅在末字段完成时置 DEAD、移出活跃链、推入 pending_free */
        wh->flags |= JN_GC_FLAG_DEAD;
        debug_live_remove(wh);
        if (g_gc.live_count > 0u) g_gc.live_count--;
        pending_free_push(wh);
        collected++;

        const char* tname = gc_type_name(wh->type_idx);
        __jn_golden_emit_gc_dead(gc_obj_golden_id(wh), tname, JN_GOLDEN_DEAD_SWEEP, site);
        __jn_golden_emit_drop("gc", tname, site);
    }

    __jn_golden_emit_gc_sweep(JN_GOLDEN_SWEEP_END, true, white_len, false, 0ULL, false, 0ULL, site);
    return collected;
}

static jn_gc_hdr_t** gc_collect_unmarked_whites(size_t* out_len) {
    size_t count = 0u;
    for (jn_gc_hdr_t* h = g_gc.debug_live_head; h != NULL; h = h->debug_next) {
        if ((h->flags & JN_GC_FLAG_DEAD) == 0u && (h->flags & JN_GC_FLAG_MARKED) == 0u) {
            count++;
        }
    }
    *out_len = count;
    if (count == 0u) return NULL;
    jn_gc_hdr_t** arr = (jn_gc_hdr_t**)__jn_alloc_at(count * sizeof(jn_gc_hdr_t*), _Alignof(jn_gc_hdr_t*), "rt_gc:white_list");
    size_t k = 0u;
    for (jn_gc_hdr_t* h = g_gc.debug_live_head; h != NULL; h = h->debug_next) {
        if ((h->flags & JN_GC_FLAG_DEAD) == 0u && (h->flags & JN_GC_FLAG_MARKED) == 0u) {
            arr[k++] = h;
        }
    }
    g_gc.inflight_whites = arr;
    g_gc.inflight_whites_len = count;
    return arr;
}

static void gc_free_white_list(jn_gc_hdr_t** whites, size_t white_len) {
    if (whites == NULL) return;
    if (g_gc.inflight_whites == whites) {
        g_gc.inflight_whites = NULL;
        g_gc.inflight_whites_len = 0u;
    }
    __jn_free_at(whites, white_len * sizeof(jn_gc_hdr_t*), _Alignof(jn_gc_hdr_t*), "rt_gc:white_list");
}

#endif /* JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG */

/* ============================================================================
 * MODE == 2 (RC_ONLY_DEBUG) 专属：非递归 Tarjan SCC 强环检出（零 C 栈递归）
 * ============================================================================ */

#if JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG

typedef struct hdr_idx_entry {
    uintptr_t key; /* 0 = 空 */
    uint32_t  val;
} hdr_idx_entry_t;

typedef struct tarjan_graph_ctx {
    hdr_idx_entry_t* map;
    size_t           map_mask;
    uint32_t*        edges;
    size_t           edge_len;
    size_t           edge_cap;
    bool             count_only;
    size_t           cur_deg;
} tarjan_graph_ctx_t;

static tarjan_graph_ctx_t g_tj_ctx = { NULL, 0u, NULL, 0u, 0u, false, 0u };

static bool hdr_map_lookup(const hdr_idx_entry_t* map, size_t mask, const void* hdr_ptr, uint32_t* out_idx) {
    uintptr_t key = (uintptr_t)hdr_ptr;
    size_t pos = ptr_hash_idx(key, mask);
    while (map[pos].key != 0u) {
        if (map[pos].key == key) {
            *out_idx = map[pos].val;
            return true;
        }
        pos = (pos + 1u) & mask;
    }
    return false;
}

/* 只读 detach_fn 回调：绝不改写 *slot、绝不修改 rc（FC-S272-1） */
static void tarjan_readonly_edge_cb(void** slot) {
    if (slot == NULL || *slot == NULL) return;
    jn_gc_hdr_t* thdr = gc_hdr_from_payload(*slot);
    uint32_t to_idx = 0u;
    if (!hdr_map_lookup(g_tj_ctx.map, g_tj_ctx.map_mask, thdr, &to_idx)) return;
    if (g_tj_ctx.count_only) {
        g_tj_ctx.cur_deg++;
    } else {
        g_tj_ctx.edges[g_tj_ctx.edge_len++] = to_idx;
    }
}

typedef struct tarjan_frame {
    uint32_t v;
    size_t   edge_pos;
} tarjan_frame_t;

static size_t gc_rc_only_detect_and_report_cycles(jn_gc_hdr_t** whites, size_t n, const char* site) {
    if (n == 0u) return 0u;

    /* 1) 建立 hdr* -> 0..n-1 哈希表并快照 rc 校验只读不变式 */
    size_t map_cap = 16u;
    while (map_cap < n * 2u) map_cap *= 2u;
    hdr_idx_entry_t* map = (hdr_idx_entry_t*)__jn_alloc_at(map_cap * sizeof(hdr_idx_entry_t), _Alignof(hdr_idx_entry_t), "rt_gc:tj_map");
    memset(map, 0, map_cap * sizeof(hdr_idx_entry_t));
    size_t mask = map_cap - 1u;

    uint32_t* rc_snap = (uint32_t*)__jn_alloc_at(n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_rcsnap");
    for (size_t i = 0u; i < n; i++) {
        rc_snap[i] = whites[i]->rc;
        uintptr_t key = (uintptr_t)whites[i];
        size_t pos = ptr_hash_idx(key, mask);
        while (map[pos].key != 0u) pos = (pos + 1u) & mask;
        map[pos].key = key;
        map[pos].val = (uint32_t)i;
    }

    /* 2) 两趟只读 detach_fn 构建 CSR 邻接表 */
    size_t* adj_head = (size_t*)__jn_alloc_at((n + 1u) * sizeof(size_t), _Alignof(size_t), "rt_gc:tj_head");
    g_tj_ctx.map = map;
    g_tj_ctx.map_mask = mask;
    g_tj_ctx.count_only = true;
    size_t total_edges = 0u;
    for (size_t i = 0u; i < n; i++) {
        adj_head[i] = total_edges;
        g_tj_ctx.cur_deg = 0u;
        if (whites[i]->type_idx > 0u) {
            const jn_gc_type_desc_t* desc = gc_lookup_desc(whites[i]->type_idx);
            if (desc->detach_fn != NULL) desc->detach_fn(gc_payload_from_hdr(whites[i]), tarjan_readonly_edge_cb);
        }
        total_edges += g_tj_ctx.cur_deg;
    }
    adj_head[n] = total_edges;

    uint32_t* adj_to = total_edges > 0u
        ? (uint32_t*)__jn_alloc_at(total_edges * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_edges")
        : NULL;
    g_tj_ctx.edges = adj_to;
    g_tj_ctx.edge_len = 0u;
    g_tj_ctx.edge_cap = total_edges;
    g_tj_ctx.count_only = false;
    for (size_t i = 0u; i < n; i++) {
        if (whites[i]->type_idx > 0u) {
            const jn_gc_type_desc_t* desc = gc_lookup_desc(whites[i]->type_idx);
            if (desc->detach_fn != NULL) desc->detach_fn(gc_payload_from_hdr(whites[i]), tarjan_readonly_edge_cb);
        }
    }

    /* FC-S272-1：校验只读构图前后全对象 rc 零变动 */
    for (size_t i = 0u; i < n; i++) {
        if (whites[i]->rc != rc_snap[i]) {
            fprintf(stderr, "[jenny_rt] internal error: Tarjan readonly graph mutated rc\n");
            abort();
        }
    }

    /* 3) 完全非递归迭代 Tarjan SCC（C 栈深度严格 O(1)，支持 10,000+ 节点强环） */
    uint32_t* dfn = (uint32_t*)__jn_alloc_at(n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_dfn");
    uint32_t* low = (uint32_t*)__jn_alloc_at(n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_low");
    uint8_t*  on_st = (uint8_t*)__jn_alloc_at(n * sizeof(uint8_t), _Alignof(uint8_t), "rt_gc:tj_onst");
    uint32_t* scc_st = (uint32_t*)__jn_alloc_at(n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_sccst");
    tarjan_frame_t* call_st = (tarjan_frame_t*)__jn_alloc_at(n * sizeof(tarjan_frame_t), _Alignof(tarjan_frame_t), "rt_gc:tj_callst");
    memset(dfn, 0, n * sizeof(uint32_t));
    memset(on_st, 0, n * sizeof(uint8_t));

    uint32_t timer = 0u;
    size_t scc_sp = 0u;
    size_t cycle_components = 0u;

    for (size_t start = 0u; start < n; start++) {
        if (dfn[start] != 0u) continue;
        size_t call_sp = 0u;
        timer++;
        dfn[start] = timer;
        low[start] = timer;
        scc_st[scc_sp++] = (uint32_t)start;
        on_st[start] = 1u;
        call_st[call_sp].v = (uint32_t)start;
        call_st[call_sp].edge_pos = adj_head[start];
        call_sp++;

        while (call_sp > 0u) {
            tarjan_frame_t* fr = &call_st[call_sp - 1u];
            uint32_t v = fr->v;
            size_t end_e = adj_head[v + 1u];
            if (fr->edge_pos < end_e) {
                uint32_t w = adj_to[fr->edge_pos++];
                if (dfn[w] == 0u) {
                    timer++;
                    dfn[w] = timer;
                    low[w] = timer;
                    scc_st[scc_sp++] = w;
                    on_st[w] = 1u;
                    call_st[call_sp].v = w;
                    call_st[call_sp].edge_pos = adj_head[w];
                    call_sp++;
                } else if (on_st[w] != 0u) {
                    if (dfn[w] < low[v]) low[v] = dfn[w];
                }
            } else {
                call_sp--;
                if (call_sp > 0u) {
                    uint32_t parent = call_st[call_sp - 1u].v;
                    if (low[v] < low[parent]) low[parent] = low[v];
                }
                if (low[v] == dfn[v]) {
                    size_t comp_size = 0u;
                    uint32_t first_node = v;
                    for (;;) {
                        uint32_t w = scc_st[--scc_sp];
                        on_st[w] = 0u;
                        comp_size++;
                        if (w < first_node) first_node = w;
                        if (w == v) break;
                    }
                    bool is_cycle = (comp_size > 1u);
                    if (!is_cycle) {
                        for (size_t e = adj_head[v]; e < adj_head[v + 1u]; e++) {
                            if (adj_to[e] == v) { is_cycle = true; break; }
                        }
                    }
                    if (is_cycle) {
                        cycle_components++;
                        const char* rep_site = whites[first_node]->alloc_site != NULL ? whites[first_node]->alloc_site : site;
                        /* 延迟拦截：此处只记录轻微级诊断并发射 diag_event(minor)，绝不中断后续拆边清理 */
                        __jn_fault_minor_record(JN_FAULT_GC_CYCLE_LEAK_DETECTED, "rc_only debug detected strong gc reference cycle", rep_site);
                    }
                }
            }
        }
    }

    /* 兜底：若 W 非空但无闭合强环边，仍至少报 1 条诊断确保零漏报 */
    if (cycle_components == 0u) {
        const char* rep_site = whites[0]->alloc_site != NULL ? whites[0]->alloc_site : site;
        __jn_fault_minor_record(JN_FAULT_GC_CYCLE_LEAK_DETECTED, "rc_only debug detected residual leaked gc objects", rep_site);
    }

    __jn_free_at(call_st, n * sizeof(tarjan_frame_t), _Alignof(tarjan_frame_t), "rt_gc:tj_callst");
    __jn_free_at(scc_st, n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_sccst");
    __jn_free_at(on_st, n * sizeof(uint8_t), _Alignof(uint8_t), "rt_gc:tj_onst");
    __jn_free_at(low, n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_low");
    __jn_free_at(dfn, n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_dfn");
    if (adj_to != NULL) __jn_free_at(adj_to, total_edges * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_edges");
    __jn_free_at(adj_head, (n + 1u) * sizeof(size_t), _Alignof(size_t), "rt_gc:tj_head");
    __jn_free_at(rc_snap, n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:tj_rcsnap");
    __jn_free_at(map, map_cap * sizeof(hdr_idx_entry_t), _Alignof(hdr_idx_entry_t), "rt_gc:tj_map");
    return cycle_components;
}

#endif /* JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG */

/* ============================================================================
 * MODE == 3 (CYCLIC) 专属：影子栈、五类复合根、工作栈收集与四项安全点审计
 * ============================================================================ */

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC

void __jn_gc_shadow_push(jn_gc_shadow_frame_t* frame, const char* fn_name, void** slots, uint32_t count, const char* site) {
    if (frame == NULL || (count > 0u && slots == NULL)) abort();
    if (g_gc.closed) {
        fprintf(stderr, "[jenny_rt] internal error: gc_shadow_push on closed domain\n");
        abort();
    }
    frame->prev = g_gc.shadow_top;
    frame->count = count;
    frame->slots = slots;
    frame->fn_name = fn_name != NULL ? fn_name : "<fn>";
    frame->site = site != NULL ? site : "<unknown>";
    frame->popped = false;
    for (uint32_t i = 0u; i < count; i++) slots[i] = NULL;
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    frame->frame_id = g_gc.next_frame_id++;
#endif
    g_gc.shadow_top = frame;
#if JENNY_RT_GOLDEN_STREAM
    __jn_golden_emit_gc_shadow(JN_GOLDEN_SHADOW_PUSH, frame->frame_id, frame->fn_name, false, 0u, false, false, 0ULL, frame->site);
#endif
}

void __jn_gc_shadow_set(jn_gc_shadow_frame_t* frame, uint32_t slot_idx, void* obj, const char* site) {
    if (frame == NULL || frame->popped || slot_idx >= frame->count) {
        fprintf(stderr, "[jenny_rt] internal error: gc_shadow_set invalid frame or slot %u\n", (unsigned)slot_idx);
        abort();
    }
    frame->slots[slot_idx] = obj;
#if JENNY_RT_GOLDEN_STREAM
    uint64_t oid = (obj != NULL) ? gc_obj_golden_id(gc_hdr_from_payload(obj)) : 0ULL;
    __jn_golden_emit_gc_shadow(
        JN_GOLDEN_SHADOW_SET,
        frame->frame_id,
        NULL,
        true,
        slot_idx,
        true,
        obj == NULL,
        oid,
        site);
#else
    (void)site;
#endif
}

void __jn_gc_shadow_pop(jn_gc_shadow_frame_t* frame, const char* site) {
    if (frame == NULL || frame->popped || g_gc.shadow_top != frame) {
        fprintf(stderr, "[jenny_rt] internal error: gc_shadow_pop LIFO mismatch\n");
        abort();
    }
    g_gc.shadow_top = frame->prev;
    frame->prev = NULL;
    frame->popped = true;
#if JENNY_RT_GOLDEN_STREAM
    __jn_golden_emit_gc_shadow(JN_GOLDEN_SHADOW_POP, frame->frame_id, frame->fn_name, false, 0u, false, false, 0ULL, site);
#else
    (void)site;
#endif
}

static jn_golden_comp_host_t to_golden_host_kind(jn_gc_comp_host_kind_t k) {
    switch (k) {
        case JN_GC_HOST_STACK_LOCAL:       return JN_GOLDEN_HOST_STACK_LOCAL;
        case JN_GC_HOST_STACK_PARAM:       return JN_GOLDEN_HOST_STACK_PARAM;
        case JN_GC_HOST_STACK_TEMP:        return JN_GOLDEN_HOST_STACK_TEMP;
        case JN_GC_HOST_STACK_CLOSURE_ENV: return JN_GOLDEN_HOST_STACK_CLOSURE_ENV;
        case JN_GC_HOST_HANDLE_TABLE:      return JN_GOLDEN_HOST_HANDLE_TABLE;
        default: abort();
    }
}

void __jn_gc_comp_link(
    jn_gc_comp_root_t* root,
    void* host_ptr,
    int32_t type_idx,
    jn_gc_comp_host_kind_t kind,
    const char* host_name,
    const char* site) {
    if (root == NULL) abort();
    if (g_gc.closed) {
        fprintf(stderr, "[jenny_rt] internal error: gc_comp_link on closed domain\n");
        abort();
    }
    root->prev = NULL;
    root->next = g_gc.comp_roots_head;
    root->host_ptr = host_ptr;
    root->type_idx = type_idx;
    root->host_kind = kind;
    root->host_name = host_name != NULL ? host_name : "<host>";
    root->site = site != NULL ? site : "<unknown>";
    root->unlinked = false;
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    root->root_id = g_gc.next_root_id++;
#endif
    if (g_gc.comp_roots_head != NULL) g_gc.comp_roots_head->prev = root;
    g_gc.comp_roots_head = root;
#if JENNY_RT_GOLDEN_STREAM
    __jn_golden_emit_gc_comp_root(
        JN_GOLDEN_COMP_LINK,
        root->root_id,
        to_golden_host_kind(kind),
        root->host_name,
        type_idx,
        root->site);
#else
    (void)to_golden_host_kind;
#endif
}

void __jn_gc_comp_unlink(jn_gc_comp_root_t* root, const char* site) {
    if (root == NULL || root->unlinked) return;
    if (root->prev != NULL) {
        root->prev->next = root->next;
    } else if (g_gc.comp_roots_head == root) {
        g_gc.comp_roots_head = root->next;
    }
    if (root->next != NULL) {
        root->next->prev = root->prev;
    }
    root->prev = NULL;
    root->next = NULL;
    root->unlinked = true;
#if JENNY_RT_GOLDEN_STREAM
    __jn_golden_emit_gc_comp_root(
        JN_GOLDEN_COMP_UNLINK,
        root->root_id,
        to_golden_host_kind(root->host_kind),
        root->host_name,
        root->type_idx,
        site);
#else
    (void)site;
#endif
}

void __jn_gc_mark_push_custom(void* ptr, void (*trace_fn)(void*, jn_gc_visit_fn)) {
    if (ptr == NULL || trace_fn == NULL) return;
    jn_gc_mark_item_t it = { true, ptr, trace_fn };
    mark_stack_push_item(it);
}

jn_gc_collect_result_t __jn_gc_collect_cycles(const char* site) {
    jn_gc_collect_result_t res = { 0u, 0u, 0u };
    if (g_gc.closed || g_gc.destroying || g_gc.in_finalizer || g_gc.destroy_head != NULL) {
        return res;
    }

    bool prev_in_finalizer = g_gc.in_finalizer;
    g_gc.in_finalizer = true;

    res.marked_count = gc_mark_roots_internal(false);
    size_t white_len = 0u;
    jn_gc_hdr_t** whites = gc_collect_unmarked_whites(&white_len);
    res.white_count = white_len;

    bool has_first = false;
    bool raised_teardown = false;
    jn_fault_record_t first_fault;
    memset(&first_fault, 0, sizeof(first_fault));

    if (white_len > 0u) {
        res.collected_count = gc_run_two_pass_sweep_on_whites(
            whites, white_len, site, &has_first, &first_fault, &raised_teardown);
        gc_free_white_list(whites, white_len);
    }

    gc_clear_all_marks();
    g_gc.in_finalizer = prev_in_finalizer;
    g_gc.allocs_since_collect = 0u;
    if (g_gc.collect_threshold > 0u && g_gc.collect_growth_factor >= 1u) {
        uint64_t next_base = (white_len == 0u)
            ? (uint64_t)g_gc.collect_threshold * (uint64_t)g_gc.collect_growth_factor
            : (uint64_t)g_gc.live_count * (uint64_t)g_gc.collect_growth_factor;
        if (next_base < 64ULL) next_base = 64ULL;
        if (next_base > 65536ULL) next_base = 65536ULL;
        g_gc.collect_threshold = (uint32_t)next_base;
    }

    if (raised_teardown && __jn_current_domain()->in_teardown > 0u) {
        __jn_current_domain()->in_teardown--;
    }
    if (has_first) {
        __jn_fault_recoverable(first_fault.code, first_fault.detail, first_fault.site);
    }
    return res;
}

/* ---- 安全点四项独立真值审计（JENNY_RT_AUDIT_GC == 1 && MODE == 3） ---- */
#  if JENNY_RT_AUDIT_GC

typedef struct audit_obj_slot {
    uintptr_t key; /* payload 地址，0=空 */
    uint32_t  idx;
} audit_obj_slot_t;

typedef struct audit_vec {
    void** items;
    size_t len;
    size_t cap;
} audit_vec_t;

static void audit_vec_push(audit_vec_t* v, void* p) {
    if (v->len == v->cap) {
        size_t ncap = v->cap == 0u ? 16u : v->cap * 2u;
        v->items = (void**)__jn_realloc_at(
            v->items,
            v->cap * sizeof(void*),
            ncap * sizeof(void*),
            _Alignof(void*),
            "rt_gc:audit_vec");
        v->cap = ncap;
    }
    v->items[v->len++] = p;
}

static void audit_vec_free(audit_vec_t* v) {
    if (v->items != NULL) {
        __jn_free_at(v->items, v->cap * sizeof(void*), _Alignof(void*), "rt_gc:audit_vec");
        v->items = NULL;
        v->len = 0u;
        v->cap = 0u;
    }
}

static audit_vec_t g_aud_trace_targets = { NULL, 0u, 0u };
static audit_vec_t g_aud_detach_targets = { NULL, 0u, 0u };
static audit_vec_t g_aud_detach_slots = { NULL, 0u, 0u };

static void audit_collect_trace_cb(void* obj) {
    if (obj != NULL) audit_vec_push(&g_aud_trace_targets, obj);
}

static void audit_collect_detach_cb(void** slot) {
    if (slot == NULL || *slot == NULL) return;
    audit_vec_push(&g_aud_detach_slots, (void*)slot);
    audit_vec_push(&g_aud_detach_targets, *slot);
}

static bool audit_map_lookup(const audit_obj_slot_t* map, size_t mask, const void* payload, uint32_t* out_idx) {
    uintptr_t key = (uintptr_t)payload;
    size_t pos = ptr_hash_idx(key, mask);
    while (map[pos].key != 0u) {
        if (map[pos].key == key) {
            if (out_idx != NULL) *out_idx = map[pos].idx;
            return true;
        }
        pos = (pos + 1u) & mask;
    }
    return false;
}

static int cmp_ptr_val(const void* a, const void* b) {
    uintptr_t pa = (uintptr_t)(*(void* const*)a);
    uintptr_t pb = (uintptr_t)(*(void* const*)b);
    return (pa < pb) ? -1 : (pa > pb ? 1 : 0);
}

static void audit_collect_obj_trace_via_workstack(void* obj, uint16_t type_idx) {
    g_aud_trace_targets.len = 0u;
    if (type_idx == 0u) return;
    const jn_gc_type_desc_t* desc = gc_lookup_desc(type_idx);
    if (desc->trace_fn == NULL) return;
    g_gc.mark_stack.len = 0u;
    desc->trace_fn(obj, audit_collect_trace_cb);
    while (g_gc.mark_stack.len > 0u) {
        jn_gc_mark_item_t it = g_gc.mark_stack.items[--g_gc.mark_stack.len];
        if (it.is_custom && it.ptr != NULL && it.custom_trace_fn != NULL) {
            it.custom_trace_fn(it.ptr, audit_collect_trace_cb);
        }
    }
}

static bool audit_check_dangling_target(const audit_obj_slot_t* map, size_t mask, void* target) {
    uint32_t idx = 0u;
    if (!audit_map_lookup(map, mask, target, &idx)) return true;
    const jn_gc_hdr_t* h = gc_hdr_from_payload_const(target);
    return (h->flags & JN_GC_FLAG_DEAD) != 0u || h->rc == 0u;
}

#if JENNY_RT_ENABLE_HANDLE
typedef struct audit_handle_ctx {
    const audit_obj_slot_t* map;
    size_t                  mask;
    bool                    dangling_found;
    bool                    trace_mismatch;
} audit_handle_ctx_t;

static void audit_handle_entry_cb(void* payload_ptr, uint16_t gc_type_idx, void* raw_ctx) {
    audit_handle_ctx_t* ctx = (audit_handle_ctx_t*)raw_ctx;
    if (payload_ptr == NULL || gc_type_idx == 0u) return;
    audit_collect_obj_trace_via_workstack(payload_ptr, gc_type_idx);
    for (size_t i = 0u; i < g_aud_trace_targets.len; i++) {
        if (audit_check_dangling_target(ctx->map, ctx->mask, g_aud_trace_targets.items[i])) {
            ctx->dangling_found = true;
        }
    }
}
#endif

jn_gc_audit_report_t __jn_gc_safepoint_audit(const char* site) {
    jn_gc_audit_report_t rep;
    memset(&rep, 0, sizeof(rep));
    rep.ok = true;
    if (!gc_is_quiescent()) return rep;

    /* 建立当前域活对象数组与 O(1) 哈希集合 */
    size_t live_n = 0u;
    for (jn_gc_hdr_t* h = g_gc.debug_live_head; h != NULL; h = h->debug_next) live_n++;
    rep.live_count = live_n;

    size_t map_cap = 16u;
    while (map_cap < (live_n + 1u) * 2u) map_cap *= 2u;
    audit_obj_slot_t* live_map = (audit_obj_slot_t*)__jn_alloc_at(
        map_cap * sizeof(audit_obj_slot_t), _Alignof(audit_obj_slot_t), "rt_gc:aud_map");
    memset(live_map, 0, map_cap * sizeof(audit_obj_slot_t));
    size_t mask = map_cap - 1u;

    jn_gc_hdr_t** live_arr = live_n > 0u
        ? (jn_gc_hdr_t**)__jn_alloc_at(live_n * sizeof(jn_gc_hdr_t*), _Alignof(jn_gc_hdr_t*), "rt_gc:aud_arr")
        : NULL;
    size_t li = 0u;
    for (jn_gc_hdr_t* h = g_gc.debug_live_head; h != NULL; h = h->debug_next) {
        live_arr[li] = h;
        uintptr_t key = (uintptr_t)gc_payload_from_hdr(h);
        size_t pos = ptr_hash_idx(key, mask);
        while (live_map[pos].key != 0u) pos = (pos + 1u) & mask;
        live_map[pos].key = key;
        live_map[pos].idx = (uint32_t)li;
        li++;
    }

    /* 1) 审计：悬根（GC_AUDIT_DANGLING_ROOT） */
    bool dangling_err = false;
    for (jn_gc_shadow_frame_t* f = g_gc.shadow_top; f != NULL && !dangling_err; f = f->prev) {
        if (f->popped) { dangling_err = true; break; }
        for (uint32_t i = 0u; i < f->count; i++) {
            if (f->slots[i] != NULL && audit_check_dangling_target(live_map, mask, f->slots[i])) {
                dangling_err = true;
                break;
            }
        }
    }
    for (jn_gc_comp_root_t* r = g_gc.comp_roots_head; r != NULL && !dangling_err; r = r->next) {
        if (r->unlinked) { dangling_err = true; break; }
        if (r->host_kind != JN_GC_HOST_HANDLE_TABLE && r->host_ptr != NULL && r->type_idx > 0) {
            audit_collect_obj_trace_via_workstack(r->host_ptr, (uint16_t)r->type_idx);
            for (size_t i = 0u; i < g_aud_trace_targets.len; i++) {
                if (audit_check_dangling_target(live_map, mask, g_aud_trace_targets.items[i])) {
                    dangling_err = true;
                    break;
                }
            }
        }
    }
#if JENNY_RT_ENABLE_HANDLE
    if (!dangling_err) {
        audit_handle_ctx_t hctx = { live_map, mask, false, false };
        __jn_handle_table_foreach_root(false, audit_handle_entry_cb, &hctx);
        if (hctx.dangling_found) dangling_err = true;
    }
#endif

    /* 2) 执行只读标记（不改 rc），获取 marked_count 与未标记集 U */
    size_t marked_n = gc_mark_roots_internal(false);
    rep.marked_count = marked_n;
    rep.unmarked_count = (live_n >= marked_n) ? (live_n - marked_n) : 0u;

    /* 3) 审计：漏追踪（trace_fn vs detach_fn 多重集）& 漏拆边（槽位去重与对称性）& 计算 U 内部入度 */
    bool missed_trace_err = false;
    bool missed_detach_err = false;
    uint32_t* internal_in_deg = live_n > 0u
        ? (uint32_t*)__jn_alloc_at(live_n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:aud_indeg")
        : NULL;
    if (internal_in_deg != NULL) memset(internal_in_deg, 0, live_n * sizeof(uint32_t));

    for (size_t i = 0u; i < live_n; i++) {
        jn_gc_hdr_t* h = live_arr[i];
        void* payload = gc_payload_from_hdr(h);
        audit_collect_obj_trace_via_workstack(payload, h->type_idx);

        g_aud_detach_targets.len = 0u;
        g_aud_detach_slots.len = 0u;
        if (h->type_idx > 0u) {
            const jn_gc_type_desc_t* desc = gc_lookup_desc(h->type_idx);
            if (desc->detach_fn != NULL) desc->detach_fn(payload, audit_collect_detach_cb);
        }

        /* 漏拆边判定 A：同一物理槽位指针重复访问 */
        bool obj_dup_detach = false;
        if (g_aud_detach_slots.len > 1u) {
            qsort(g_aud_detach_slots.items, g_aud_detach_slots.len, sizeof(void*), cmp_ptr_val);
            for (size_t k = 1u; k < g_aud_detach_slots.len; k++) {
                if (g_aud_detach_slots.items[k] == g_aud_detach_slots.items[k - 1u]) {
                    obj_dup_detach = true;
                    missed_detach_err = true;
                    break;
                }
            }
        }

        /* 漏追踪 & 漏拆边判定 B：无槽位重复时精确比对 trace_fn 与 detach_fn 产出的目标多重集 */
        if (!obj_dup_detach) {
            if (g_aud_trace_targets.len > 1u) {
                qsort(g_aud_trace_targets.items, g_aud_trace_targets.len, sizeof(void*), cmp_ptr_val);
            }
            if (g_aud_detach_targets.len > 1u) {
                qsort(g_aud_detach_targets.items, g_aud_detach_targets.len, sizeof(void*), cmp_ptr_val);
            }
            size_t ti = 0u, di = 0u;
            while (ti < g_aud_trace_targets.len || di < g_aud_detach_targets.len) {
                if (ti < g_aud_trace_targets.len && di < g_aud_detach_targets.len &&
                    g_aud_trace_targets.items[ti] == g_aud_detach_targets.items[di]) {
                    ti++;
                    di++;
                } else if (di >= g_aud_detach_targets.len ||
                           (ti < g_aud_trace_targets.len &&
                            (uintptr_t)g_aud_trace_targets.items[ti] < (uintptr_t)g_aud_detach_targets.items[di])) {
                    /* trace 有而 detach 缺失 -> 漏拆边 */
                    missed_detach_err = true;
                    ti++;
                } else {
                    /* detach 有而 trace 缺失 -> 漏追踪 */
                    missed_trace_err = true;
                    di++;
                }
            }
        }

        /* 累加未标记集合 U 对目标的内部入度（B2 GcCycleAudit 守恒定理） */
        if ((h->flags & JN_GC_FLAG_MARKED) == 0u) {
            for (size_t k = 0u; k < g_aud_detach_targets.len; k++) {
                uint32_t tidx = 0u;
                if (audit_map_lookup(live_map, mask, g_aud_detach_targets.items[k], &tidx)) {
                    internal_in_deg[tidx]++;
                }
            }
        }
    }

    /* 4) 审计：漏根（GC_AUDIT_MISSED_ROOT，B2 守恒式：∀ o ∈ U, internalInDeg(U, o) == o->rc） */
    bool missed_root_err = false;
    if (!missed_trace_err && !missed_detach_err) {
        for (size_t i = 0u; i < live_n; i++) {
            jn_gc_hdr_t* h = live_arr[i];
            if ((h->flags & JN_GC_FLAG_MARKED) == 0u && internal_in_deg[i] != h->rc) {
                missed_root_err = true;
                break;
            }
        }
    }

    gc_clear_all_marks();

    rep.dangling_roots = dangling_err ? 1u : 0u;
    rep.missed_traces = missed_trace_err ? 1u : 0u;
    rep.missed_roots = missed_root_err ? 1u : 0u;
    rep.missed_detaches = missed_detach_err ? 1u : 0u;

    __jn_golden_emit_gc_safepoint_audit(
        rep.live_count,
        rep.marked_count,
        rep.unmarked_count,
        rep.missed_roots,
        rep.dangling_roots,
        rep.missed_traces,
        rep.missed_detaches,
        site);

    /* 按固定优先级报违例：dangling -> missed_trace -> missed_root -> missed_detach */
    if (dangling_err) {
        rep.first_violation_code = "GC_AUDIT_DANGLING_ROOT";
        rep.ok = false;
    } else if (missed_trace_err) {
        rep.first_violation_code = "GC_AUDIT_MISSED_TRACE";
        rep.ok = false;
    } else if (missed_root_err) {
        rep.first_violation_code = "GC_AUDIT_MISSED_ROOT";
        rep.ok = false;
    } else if (missed_detach_err) {
        rep.first_violation_code = "GC_AUDIT_MISSED_DETACH";
        rep.ok = false;
    }
    if (!rep.ok) {
        __jn_golden_emit_diag(JN_GOLDEN_DIAG_VIOLATION, rep.first_violation_code, site);
    }

    audit_vec_free(&g_aud_trace_targets);
    audit_vec_free(&g_aud_detach_targets);
    audit_vec_free(&g_aud_detach_slots);
    if (internal_in_deg != NULL) __jn_free_at(internal_in_deg, live_n * sizeof(uint32_t), _Alignof(uint32_t), "rt_gc:aud_indeg");
    if (live_arr != NULL) __jn_free_at(live_arr, live_n * sizeof(jn_gc_hdr_t*), _Alignof(jn_gc_hdr_t*), "rt_gc:aud_arr");
    __jn_free_at(live_map, map_cap * sizeof(audit_obj_slot_t), _Alignof(audit_obj_slot_t), "rt_gc:aud_map");
    return rep;
}

#  endif /* JENNY_RT_AUDIT_GC */

#endif /* JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC */

/* ============================================================================
 * 域退出 7 步三层续点协议（R13 §10、RT-Vol.4 §4、B3 K7-V01..V16）
 * ============================================================================ */

static void gc_release_domain_metadata(bool keep_retained_handles, bool keep_arena_meta, const char* site) {
    /* 第 7 步清空元数据（零用户代码） */
    if (g_gc.access_table.slots != NULL) {
        __jn_free_at(
            g_gc.access_table.slots,
            g_gc.access_table.cap * sizeof(jn_gc_access_slot_t),
            _Alignof(jn_gc_access_slot_t),
            "rt_gc:access_table");
        g_gc.access_table.slots = NULL;
        g_gc.access_table.cap = 0u;
        g_gc.access_table.count = 0u;
    }
    if (g_gc.active_guards.items != NULL) {
        __jn_free_at(
            g_gc.active_guards.items,
            g_gc.active_guards.cap * sizeof(jn_gc_guard_t*),
            _Alignof(jn_gc_guard_t*),
            "rt_gc:guard_stack");
        g_gc.active_guards.items = NULL;
        g_gc.active_guards.len = 0u;
        g_gc.active_guards.cap = 0u;
    }
    if (g_gc.weak_table.entries != NULL) {
        __jn_free_at(
            g_gc.weak_table.entries,
            (size_t)g_gc.weak_table.cap * sizeof(jn_gc_weak_entry_t),
            _Alignof(jn_gc_weak_entry_t),
            "rt_gc:weak_table");
        g_gc.weak_table.entries = NULL;
        g_gc.weak_table.len = 0u;
        g_gc.weak_table.cap = 0u;
        g_gc.weak_table.free_head = JN_IDX_NONE;
    }
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    if (g_gc.mark_stack.items != NULL) {
        __jn_free_at(
            g_gc.mark_stack.items,
            g_gc.mark_stack.cap * sizeof(jn_gc_mark_item_t),
            _Alignof(jn_gc_mark_item_t),
            "rt_gc:mark_stack");
        g_gc.mark_stack.items = NULL;
        g_gc.mark_stack.len = 0u;
        g_gc.mark_stack.cap = 0u;
    }
#endif
#if JENNY_RT_ENABLE_HANDLE
    if (!keep_retained_handles) {
        __jn_handle_table_release_meta();
    }
#else
    (void)keep_retained_handles;
#endif
#if JENNY_RT_ENABLE_ARENA
    if (!keep_arena_meta) {
        __jn_arena_domain_teardown(site);
    }
#else
    (void)keep_arena_meta;
    (void)site;
#endif
}

void __jn_gc_domain_teardown(const char* site, jn_gc_domain_end_report_t* out_report) {
    gc_ensure_fatal_hook();
    jn_gc_domain_end_report_t rep;
    memset(&rep, 0, sizeof(rep));
    rep.terminal_phase = JN_GC_TD_DONE;
    rep.outcome = JN_GOLDEN_OUTCOME_PASS;

    if (g_gc.closed) {
        if (out_report != NULL) *out_report = rep;
        return;
    }

    /* 前置检查（第 1 步借用计数归零不变式）：存在泄漏守卫时不运行用户钩子，直接干净关域判 fail */
    size_t leaked_guards = g_gc.active_guards.len;
    size_t residual_access = g_gc.access_table.count;
    if (leaked_guards > 0u || residual_access > 0u) {
        __jn_gc_drain_pending_free();
        gc_release_domain_metadata(false, false, site);
        g_gc.sealed = true;
        g_gc.closed = true;
        g_gc.td_phase = JN_GC_TD_DONE;
        rep.residual_count = g_gc.live_count;
        rep.leaked_guard_count = leaked_guards;
        rep.residual_access_count = residual_access;
        rep.claimed_full_cleanup = false;
        rep.outcome = JN_GOLDEN_OUTCOME_FAIL;
        __jn_golden_emit_domain_end(rep.residual_count, rep.leaked_guard_count, rep.outcome);
        if (out_report != NULL) *out_report = rep;
        return;
    }

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC && JENNY_RT_AUDIT_GC
    if (gc_is_quiescent() && g_gc.alloc_count > 0u) {
        (void)__jn_gc_safepoint_audit("<endGcDomain>");
    }
#endif

    bool has_first_fault = false;
    bool raised_teardown = false;
    jn_fault_record_t first_fault;
    memset(&first_fault, 0, sizeof(first_fault));
    uint32_t teardown_before = __jn_current_domain()->in_teardown;

    /* 第 2.1 步：句柄表 Destroying -> Drained（表头保留至第 7 步） */
    g_gc.td_phase = JN_GC_TD_S2_1;
#if JENNY_RT_ENABLE_HANDLE
    if (__jn_handle_table_is_open()) {
        __jn_handle_table_begin_destroy();
        uint32_t hlen = __jn_handle_table_len();
        for (uint32_t i = 0u; i < hlen; i++) {
            bool prev_ff = has_first_fault;
            (void)__jn_handle_table_destroy_item_step(i, site, &has_first_fault, &first_fault);
            if (!prev_ff && has_first_fault) raised_teardown = true;
        }
        __jn_handle_table_finish_destroy();
    }
#endif

    /* 第 2.2 步：封闭前后备追踪（仅 MODE == 3 CYCLIC 执行；rc_only Debug/Release 均跳过，K7-M5） */
    g_gc.td_phase = JN_GC_TD_S2_2;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    if (g_gc.alloc_count > 0u && g_gc.live_count > 0u) {
        rep.step22_ran = true;
        bool prev_fin = g_gc.in_finalizer;
        g_gc.in_finalizer = true;
        (void)gc_mark_roots_internal(false);
        size_t wlen = 0u;
        jn_gc_hdr_t** whites = gc_collect_unmarked_whites(&wlen);
        if (wlen > 0u) {
            (void)gc_run_two_pass_sweep_on_whites(
                whites, wlen, site, &has_first_fault, &first_fault, &raised_teardown);
            gc_free_white_list(whites, wlen);
        }
        gc_clear_all_marks();
        g_gc.in_finalizer = prev_fin;
    }
#endif

    /* 第 2.3 步：@tls static（v0.2 为空操作） */
    g_gc.td_phase = JN_GC_TD_S2_3;

    /* 第 3 步：撤销根登记（零用户代码；防御保留句柄表复合根按 K7-D9 保留） */
    g_gc.td_phase = JN_GC_TD_S3;
    bool has_retained = false;
    bool retained_arena = false;
#if JENNY_RT_ENABLE_HANDLE
    has_retained = __jn_handle_table_has_retained();
    retained_arena = __jn_handle_table_retained_reaches_arena();
#endif
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    g_gc.shadow_top = NULL;
    jn_gc_comp_root_t* r = g_gc.comp_roots_head;
    while (r != NULL) {
        jn_gc_comp_root_t* nxt = r->next;
        if (!(r->host_kind == JN_GC_HOST_HANDLE_TABLE && has_retained)) {
            if (r->prev != NULL) r->prev->next = r->next;
            else if (g_gc.comp_roots_head == r) g_gc.comp_roots_head = r->next;
            if (r->next != NULL) r->next->prev = r->prev;
            r->prev = NULL;
            r->next = NULL;
            r->unlinked = true;
        }
        r = nxt;
    }
#endif

    /* 第 4 步：不可逆封闭 GC 域入口（零用户代码；句柄 Drained 由 rt_handle 单一真值源门控） */
    g_gc.td_phase = JN_GC_TD_S4;
    g_gc.sealed = true;

    /* 第 5 步：最终清扫（按 MODE 1/2/3 精确三分流） */
    g_gc.td_phase = JN_GC_TD_S5;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    if (g_gc.live_count > 0u) {
        bool prev_fin = g_gc.in_finalizer;
        g_gc.in_finalizer = true;
        (void)gc_mark_roots_internal(true /* 仅扫防御保留句柄闭包 */);
        size_t wlen = 0u;
        jn_gc_hdr_t** whites = gc_collect_unmarked_whites(&wlen);
        if (wlen > 0u) {
            (void)gc_run_two_pass_sweep_on_whites(
                whites, wlen, site, &has_first_fault, &first_fault, &raised_teardown);
            gc_free_white_list(whites, wlen);
        }
        gc_clear_all_marks();
        g_gc.in_finalizer = prev_fin;
    }
#elif JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
    if (g_gc.live_count > 0u) {
        bool prev_fin = g_gc.in_finalizer;
        g_gc.in_finalizer = true;
        /* 核对补充 5：MODE=2 仅经 rt_handle 只读遍历 Retained 项排除保留闭包 M，不编常规复合根链表 */
        (void)gc_mark_roots_internal(true);
        size_t wlen = 0u;
        jn_gc_hdr_t** whites = gc_collect_unmarked_whites(&wlen);
        if (wlen > 0u) {
            rep.cycle_leak_detected = true;
            rep.cycle_component_count = gc_rc_only_detect_and_report_cycles(whites, wlen, site);
            (void)gc_run_two_pass_sweep_on_whites(
                whites, wlen, site, &has_first_fault, &first_fault, &raised_teardown);
            gc_free_white_list(whites, wlen);
        }
        gc_clear_all_marks();
        g_gc.in_finalizer = prev_fin;
    }
#else
    /* MODE == 1 (RC_ONLY_RELEASE)：第 5 步物理空操作（R13 §11.5 A10 受控例外） */
#endif

    /* 第 6 步：排空 pending_free（零用户代码） */
    g_gc.td_phase = JN_GC_TD_S6;
    __jn_gc_drain_pending_free();

    /* 第 7 步：清空元数据（零用户代码；按 has_retained & retained_arena 精确分流，K7-D9） */
    g_gc.td_phase = JN_GC_TD_S7;
    gc_release_domain_metadata(has_retained, has_retained && retained_arena, site);

    /* 恢复本轮抬升的 in_teardown（核对补充 3：确保延迟拦截时 in_teardown 已恢复为 0） */
    if (raised_teardown && __jn_current_domain()->in_teardown > teardown_before) {
        __jn_current_domain()->in_teardown = teardown_before;
    }

    g_gc.closed = true;
    g_gc.td_phase = JN_GC_TD_DONE;

    rep.residual_count = g_gc.live_count;
    rep.leaked_guard_count = 0u;
    rep.residual_access_count = 0u;
    rep.terminal_phase = JN_GC_TD_DONE;
    rep.has_first_fault = has_first_fault;
    if (has_first_fault) rep.first_fault_code = first_fault.code;
    rep.claimed_full_cleanup = (!has_retained && rep.residual_count == 0u);

    bool strict_fail = (__jn_current_domain()->strict_gc_cycles && rep.cycle_leak_detected);
    if (has_first_fault) {
        rep.outcome = JN_GOLDEN_OUTCOME_FAULT;
    } else if (strict_fail) {
        rep.outcome = JN_GOLDEN_OUTCOME_FAIL;
    } else {
        rep.outcome = JN_GOLDEN_OUTCOME_PASS;
    }

    __jn_golden_emit_domain_end(rep.residual_count, rep.leaked_guard_count, rep.outcome);

    if (out_report != NULL) {
        *out_report = rep;
        return;
    }

    /* 调用方未传 out_report 时，按规范对首次故障或 --strict-gc-cycles 做可恢复拦截 */
    if (has_first_fault) {
        __jn_fault_recoverable(first_fault.code, first_fault.detail, first_fault.site);
    }
    if (strict_fail) {
        __jn_fault_recoverable(JN_FAULT_GC_CYCLE_LEAK_DETECTED, "strict gc cycles failed on domain end", site);
    }
}

/* 多用例测试驱动域重开原语：仅当 GC 域已 closed 时复原为干净空白域，否则 fatal */
void __jn_gc_domain_reopen(const char* site) {
    if (!g_gc.closed) {
        __jn_fault_fatal(
            JN_FAULT_CONTRACT_VIOLATION,
            "gc domain reopen called before closed",
            site != NULL ? site : "rt_gc:reopen");
    }
    if (g_gc.inflight_destroy != NULL) {
        jn_gc_hdr_t* h = g_gc.inflight_destroy;
        g_gc.inflight_destroy = NULL;
        pending_free_push(h);
    }
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    if (g_gc.inflight_whites != NULL) {
        gc_free_white_list(g_gc.inflight_whites, g_gc.inflight_whites_len);
    }
#endif
    while (g_gc.destroy_head != NULL) {
        jn_gc_hdr_t* h = destroy_queue_pop();
        if ((h->flags & JN_GC_FLAG_DEAD) == 0u) {
            h->flags |= JN_GC_FLAG_DEAD;
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
            debug_live_remove(h);
#endif
        }
        pending_free_push(h);
    }
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    while (g_gc.debug_live_head != NULL) {
        jn_gc_hdr_t* h = g_gc.debug_live_head;
        debug_live_remove(h);
        h->flags |= JN_GC_FLAG_DEAD;
        pending_free_push(h);
    }
    g_gc.traceable_live_count = 0u;
#endif
    __jn_gc_drain_pending_free();
    gc_release_domain_metadata(false, false, site != NULL ? site : "rt_gc:reopen");
    g_gc.destroying = false;
    g_gc.in_finalizer = false;
    g_gc.sealed = false;
    g_gc.closed = false;
    g_gc.rc_max = JN_GC_RC_DEFAULT_MAX;
    g_gc.weak_table.gen_max = JN_GC_GEN_DEFAULT_MAX;
    g_gc.kb_read_max = JN_GC_KB_READ_DEFAULT_MAX;
    g_gc.alloc_count = 0u;
    g_gc.live_count = 0u;
    g_gc.td_phase = JN_GC_TD_IDLE;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    g_gc.shadow_top = NULL;
    g_gc.comp_roots_head = NULL;
    g_gc.collect_threshold = 64u;
    g_gc.collect_growth_factor = 2u;
    g_gc.allocs_since_collect = 0u;
#ifdef JENNY_RT_TEST_FATAL_TRAP
    g_gc.inject_detach_fault = false;
#endif
#endif
#if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    g_gc.next_obj_id = 1ULL;
    g_gc.next_guard_id = 1ULL;
    g_gc.next_frame_id = 1ULL;
    g_gc.next_root_id = 1ULL;
#else
    g_gc.next_guard_id = 1ULL;
#endif
}

/* ============================================================================
 * 单测专用钩子（严格 #ifdef JENNY_RT_TEST_FATAL_TRAP，生产构建 0 符号）
 * ============================================================================ */

#ifdef JENNY_RT_TEST_FATAL_TRAP

void __jn_gc_set_caps_for_test(uint32_t rc_max, uint32_t gen_max, uint32_t kb_read_max) {
    g_gc.rc_max = rc_max;
    g_gc.weak_table.gen_max = gen_max;
    g_gc.kb_read_max = kb_read_max;
}

#  if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
void __jn_gc_set_collect_policy_for_test(uint32_t threshold, uint32_t growth_factor) {
    g_gc.collect_threshold = threshold;
    g_gc.collect_growth_factor = growth_factor;
}

void __jn_gc_set_detach_fault_inject_for_test(bool enable) {
    g_gc.inject_detach_fault = enable;
}
#  endif

void __jn_gc_free_residual_obj_for_test(void* obj) {
    if (obj == NULL) return;
    jn_gc_hdr_t* hdr = gc_hdr_from_payload(obj);
    if ((hdr->flags & JN_GC_FLAG_DEAD) != 0u) return;
    hdr->flags |= JN_GC_FLAG_DEAD;
#  if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    debug_live_remove(hdr);
#  endif
    if (g_gc.live_count > 0u) g_gc.live_count--;
    void* base = (uint8_t*)obj - hdr->payload_offset;
    __jn_free_at(base, hdr->total_alloc_size, hdr->total_alloc_align, "rt_gc:obj");
}

bool __jn_gc_hdr_is_dead_for_test(const void* obj) {
    if (obj == NULL) return true;
    const jn_gc_hdr_t* hdr = gc_hdr_from_payload_const(obj);
    return (hdr->flags & JN_GC_FLAG_DEAD) != 0u;
}

uint32_t __jn_gc_hdr_rc_for_test(const void* obj) {
    if (obj == NULL) return 0u;
    return gc_hdr_from_payload_const(obj)->rc;
}

void __jn_gc_domain_shutdown_for_test(void) {
    /* 清理因致命 longjmp 中止滞留于 inflight_destroy / inflight_whites / destroy_queue / pending_free / debug_live_list 的对象，保 live_allocs==0 */
    if (g_gc.inflight_destroy != NULL) {
        jn_gc_hdr_t* h = g_gc.inflight_destroy;
        g_gc.inflight_destroy = NULL;
        pending_free_push(h);
    }
#  if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    if (g_gc.inflight_whites != NULL) {
        gc_free_white_list(g_gc.inflight_whites, g_gc.inflight_whites_len);
    }
#  endif
    while (g_gc.destroy_head != NULL) {
        jn_gc_hdr_t* h = destroy_queue_pop();
        if ((h->flags & JN_GC_FLAG_DEAD) == 0u) {
            h->flags |= JN_GC_FLAG_DEAD;
#  if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
            debug_live_remove(h);
#  endif
        }
        pending_free_push(h);
    }
#  if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    while (g_gc.debug_live_head != NULL) {
        jn_gc_hdr_t* h = g_gc.debug_live_head;
        debug_live_remove(h);
        h->flags |= JN_GC_FLAG_DEAD;
        pending_free_push(h);
    }
    g_gc.traceable_live_count = 0u;
#  endif
    __jn_gc_drain_pending_free();
    gc_release_domain_metadata(true, true, "test:shutdown");
    g_gc.destroying = false;
    g_gc.in_finalizer = false;
    g_gc.sealed = false;
    g_gc.closed = false;
    g_gc.rc_max = JN_GC_RC_DEFAULT_MAX;
    g_gc.weak_table.gen_max = JN_GC_GEN_DEFAULT_MAX;
    g_gc.kb_read_max = JN_GC_KB_READ_DEFAULT_MAX;
    g_gc.alloc_count = 0u;
    g_gc.live_count = 0u;
    g_gc.td_phase = JN_GC_TD_IDLE;
#  if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    g_gc.shadow_top = NULL;
    g_gc.comp_roots_head = NULL;
    g_gc.collect_threshold = 64u;
    g_gc.collect_growth_factor = 2u;
    g_gc.allocs_since_collect = 0u;
    g_gc.inject_detach_fault = false;
#  endif
#  if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
    g_gc.next_obj_id = 1ULL;
    g_gc.next_guard_id = 1ULL;
    g_gc.next_frame_id = 1ULL;
    g_gc.next_root_id = 1ULL;
#  else
    g_gc.next_guard_id = 1ULL;
#  endif
}

#endif /* JENNY_RT_TEST_FATAL_TRAP */

#else

typedef int jn_rt_gc_pruned_unit_t;

#endif /* JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE */
