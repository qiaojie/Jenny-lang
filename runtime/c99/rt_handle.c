#if !defined(_WIN32)
#  define _DEFAULT_SOURCE
#  define _POSIX_C_SOURCE 200809L
#endif

#include "rt_handle.h"

#if JENNY_RT_ENABLE_HANDLE

#include <stdio.h>
#include <stdlib.h>

/* 设计卡 FC-15：32 位下 idx << 2 须严守索引上限 < (1u << 30)，防止截断高 2 位 */
#define JN_GUARD_MAX_INDEX_HARD ((uint32_t)(1u << 30))

/* ============================================================================
 * 1. 每域统一无锁 HandleTable（R12 §2.1-§2.2）
 * ============================================================================ */

typedef enum jn_handle_entry_state {
    JN_HANDLE_STATE_FREE            = 0,
    JN_HANDLE_STATE_LIVE            = 1,
    JN_HANDLE_STATE_DEFERRED        = 2,
    JN_HANDLE_STATE_RETIRED         = 3,
    JN_HANDLE_STATE_DESTROYING_ITEM = 4,
    JN_HANDLE_STATE_RETAINED        = 5
} jn_handle_entry_state_t;

typedef enum jn_htab_state {
    JN_HTAB_OPEN       = 0,
    JN_HTAB_DESTROYING = 1,
    JN_HTAB_DRAINED    = 2
} jn_htab_state_t;

typedef struct jn_handle_entry {
    void*                   ptr;
    void                  (*drop_fn)(void*);
    void                  (*drop_field_fn)(void*, uint32_t);
    size_t                  obj_size;
    size_t                  obj_align;
    uint32_t                gen;
    uint32_t                type_id;
    uint32_t                borrow;
    uint32_t                drop_field_count;
    uint16_t                gc_type_idx;
    bool                    reaches_arena;
    const char*             type_name;
    const char*             alloc_site;
    jn_handle_entry_state_t state;
} jn_handle_entry_t;

typedef struct jn_handle_table {
    jn_handle_entry_t* entries;
    uint32_t           len;
    uint32_t           cap;
    /* 确定性 FIFO 空闲索引环形队列（对齐 jrt.ts free.shift()） */
    uint32_t*          free_q;
    uint32_t           free_head;
    uint32_t           free_count;
    uint32_t           free_cap;
    jn_htab_state_t    state;
    uint32_t           skipped_live_guards;
    uint32_t           gen_cap;
    uint32_t           borrow_read_cap;
    uint32_t           max_index_cap;
    /* 正在执行的析构中对象快照（供单测捕获致命故障后零泄漏清理） */
    void*              inflight_ptr;
    size_t             inflight_size;
    size_t             inflight_align;
} jn_handle_table_t;

static jn_handle_table_t g_htab = {
    .entries = NULL,
    .len = 0u,
    .cap = 0u,
    .free_q = NULL,
    .free_head = 0u,
    .free_count = 0u,
    .free_cap = 0u,
    .state = JN_HTAB_OPEN,
    .skipped_live_guards = 0u,
    .gen_cap = JN_HANDLE_GEN_SATURATED,
    .borrow_read_cap = JN_HANDLE_BORROW_READ_MAX,
    .max_index_cap = JN_GUARD_MAX_INDEX_HARD,
    .inflight_ptr = NULL,
    .inflight_size = 0u,
    .inflight_align = 0u,
};

static void htab_free_push(uint32_t idx) {
    if (g_htab.free_count == g_htab.free_cap) {
        uint32_t ncap = g_htab.free_cap == 0u ? 16u : g_htab.free_cap * 2u;
        uint32_t* nq = (uint32_t*)__jn_alloc_at((size_t)ncap * sizeof(uint32_t), _Alignof(uint32_t), "rt_handle:free_q");
        for (uint32_t i = 0; i < g_htab.free_count; i++) {
            nq[i] = g_htab.free_q[(g_htab.free_head + i) % g_htab.free_cap];
        }
        if (g_htab.free_q != NULL) {
            __jn_free_at(g_htab.free_q, (size_t)g_htab.free_cap * sizeof(uint32_t), _Alignof(uint32_t), "rt_handle:free_q");
        }
        g_htab.free_q = nq;
        g_htab.free_head = 0u;
        g_htab.free_cap = ncap;
    }
    uint32_t tail = (g_htab.free_head + g_htab.free_count) % g_htab.free_cap;
    g_htab.free_q[tail] = idx;
    g_htab.free_count++;
}

static bool htab_free_pop(uint32_t* out_idx) {
    if (g_htab.free_count == 0u) return false;
    *out_idx = g_htab.free_q[g_htab.free_head];
    g_htab.free_head = (g_htab.free_head + 1u) % g_htab.free_cap;
    g_htab.free_count--;
    return true;
}

static void htab_drop_object(void* p, void (*drop_fn)(void*), size_t sz, size_t al, const char* type_name, const char* site) {
    g_htab.inflight_ptr = p;
    g_htab.inflight_size = sz;
    g_htab.inflight_align = al;
    __jn_golden_emit_drop("handle", type_name != NULL ? type_name : "handle", site != NULL ? site : "<handle>");
    if (drop_fn != NULL) drop_fn(p);
    g_htab.inflight_ptr = NULL;
    g_htab.inflight_size = 0u;
    g_htab.inflight_align = 0u;
    __jn_free_at(p, sz, al, "rt_handle:obj");
}

jn_handle_t __jn_handle_new(
    size_t obj_size,
    size_t obj_align,
    uint32_t type_id,
    void (*drop_fn)(void*),
    void** out_ptr,
    const char* site) {
    /* R12 §2.2.1：Destroying / Drained 期间禁止 new handle */
    if (g_htab.state != JN_HTAB_OPEN) {
        __jn_fault_fatal(JN_FAULT_HANDLE_POOL_DESTROYING, "new handle while handle table is destroying", site);
    }

    uint32_t idx = 0u;
    if (!htab_free_pop(&idx)) {
        /* 设计卡 FC-15：索引达上限沿用表扩容失败的致命 OOM，严禁截断进 idx << 2 */
        if (g_htab.len >= g_htab.max_index_cap || g_htab.len >= JN_GUARD_MAX_INDEX_HARD) {
            __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "handle table index limit reached", site);
        }
        if (g_htab.len == g_htab.cap) {
            uint32_t ncap = g_htab.cap == 0u ? 16u : g_htab.cap * 2u;
            if (ncap > g_htab.max_index_cap) ncap = g_htab.max_index_cap;
            g_htab.entries = (jn_handle_entry_t*)__jn_realloc_at(
                g_htab.entries,
                (size_t)g_htab.cap * sizeof(jn_handle_entry_t),
                (size_t)ncap * sizeof(jn_handle_entry_t),
                _Alignof(jn_handle_entry_t),
                "rt_handle:entries");
            g_htab.cap = ncap;
        }
        idx = g_htab.len++;
        memset(&g_htab.entries[idx], 0, sizeof(jn_handle_entry_t));
        g_htab.entries[idx].state = JN_HANDLE_STATE_FREE;
    }

    void* obj = __jn_alloc_at(obj_size, obj_align, "rt_handle:obj");
    jn_handle_entry_t* e = &g_htab.entries[idx];
    e->ptr = obj;
    e->drop_fn = drop_fn;
    e->drop_field_fn = NULL;
    e->obj_size = obj_size;
    e->obj_align = obj_align;
    e->type_id = type_id;
    e->borrow = 0u;
    e->drop_field_count = 0u;
    e->gc_type_idx = 0u;
    e->reaches_arena = false;
    e->type_name = "handle";
    e->alloc_site = site != NULL ? site : "<handle>";
    e->state = JN_HANDLE_STATE_LIVE;

    if (out_ptr != NULL) *out_ptr = obj;
    jn_handle_t h = { idx, e->gen };
    return h;
}

jn_handle_t __jn_handle_weak(jn_handle_t owner) {
    return owner;
}

static bool handle_entry_valid(jn_handle_t h, uint32_t expected_type_id) {
    if (g_htab.state == JN_HTAB_DRAINED) return false;
    if (h.idx == JN_IDX_NONE || h.idx >= g_htab.len) return false;
    jn_handle_entry_t* e = &g_htab.entries[h.idx];
    return e->state == JN_HANDLE_STATE_LIVE &&
           e->gen == h.gen &&
           e->ptr != NULL &&
           e->type_id == expected_type_id;
}

static void handle_normalize_weak(jn_handle_t* h_slot, bool is_weak) {
    if (is_weak && h_slot != NULL) {
        *h_slot = JN_HANDLE_NULL;
    }
}

static jn_handle_err_t handle_acquire(
    jn_handle_t* h_slot,
    bool is_weak,
    bool is_mut,
    uint32_t expected_type_id,
    jn_borrow_guard_t* out_guard,
    const char* site) {
    if (out_guard != NULL) {
        out_guard->ptr = NULL;
        out_guard->unlock_token = 0u;
    }
    if (h_slot == NULL || h_slot->idx == JN_IDX_NONE) {
        return JN_HANDLE_ERR_INVALID;
    }
    jn_handle_t h = *h_slot;
    if (!handle_entry_valid(h, expected_type_id)) {
        handle_normalize_weak(h_slot, is_weak);
        return JN_HANDLE_ERR_INVALID;
    }
    jn_handle_entry_t* e = &g_htab.entries[h.idx];
    if (is_mut) {
        if (e->borrow != 0u) return JN_HANDLE_ERR_BORROWED;
        e->borrow = JN_HANDLE_BORROW_WRITER;
        if (out_guard != NULL) {
            out_guard->ptr = e->ptr;
            out_guard->unlock_token = ((uintptr_t)h.idx << 2) | JN_GUARD_TAG_HANDLE_WR;
        }
    } else {
        if (e->borrow == JN_HANDLE_BORROW_WRITER) return JN_HANDLE_ERR_BORROWED;
        if (e->borrow >= g_htab.borrow_read_cap) {
            __jn_fault_recoverable(JN_FAULT_BORROW_COUNT_OVERFLOW, "handle reader count overflow", site);
        }
        e->borrow++;
        if (out_guard != NULL) {
            out_guard->ptr = e->ptr;
            out_guard->unlock_token = ((uintptr_t)h.idx << 2) | JN_GUARD_TAG_HANDLE_RD;
        }
    }
    return JN_HANDLE_OK;
}

jn_handle_err_t __jn_handle_get(
    jn_handle_t* h_slot,
    bool is_weak,
    uint32_t expected_type_id,
    jn_borrow_guard_t* out_guard,
    const char* site) {
    return handle_acquire(h_slot, is_weak, false, expected_type_id, out_guard, site);
}

jn_handle_err_t __jn_handle_get_mut(
    jn_handle_t* h_slot,
    bool is_weak,
    uint32_t expected_type_id,
    jn_borrow_guard_t* out_guard,
    const char* site) {
    return handle_acquire(h_slot, is_weak, true, expected_type_id, out_guard, site);
}

bool __jn_handle_is_borrowed(jn_handle_t* h_slot, bool is_weak, uint32_t expected_type_id) {
    if (h_slot == NULL || h_slot->idx == JN_IDX_NONE) return false;
    if (!handle_entry_valid(*h_slot, expected_type_id)) {
        handle_normalize_weak(h_slot, is_weak);
        return false;
    }
    return g_htab.entries[h_slot->idx].borrow != 0u;
}

bool __jn_handle_eq_weak(jn_handle_t* a, jn_handle_t* b, uint32_t expected_type_id) {
    if (g_htab.state == JN_HTAB_DRAINED) {
        if (a != NULL) *a = JN_HANDLE_NULL;
        if (b != NULL) *b = JN_HANDLE_NULL;
        return true;
    }
    bool va = (a != NULL && a->idx != JN_IDX_NONE && handle_entry_valid(*a, expected_type_id));
    bool vb = (b != NULL && b->idx != JN_IDX_NONE && handle_entry_valid(*b, expected_type_id));
    if (!va && a != NULL) *a = JN_HANDLE_NULL;
    if (!vb && b != NULL) *b = JN_HANDLE_NULL;
    if (!va || !vb) return va == vb;
    return a->idx == b->idx && a->gen == b->gen;
}

void __jn_handle_drop_owner(jn_handle_t owner, const char* site) {
    if (owner.idx == JN_IDX_NONE || g_htab.state == JN_HTAB_DRAINED) return;
    if (owner.idx >= g_htab.len) return;
    jn_handle_entry_t* e = &g_htab.entries[owner.idx];
    if (e->state != JN_HANDLE_STATE_LIVE || e->gen != owner.gen) return;

    /* 先推进 gen（达 gen_cap 饱和永久退役） */
    if (e->gen < g_htab.gen_cap) e->gen++;
    bool retired = (e->gen >= g_htab.gen_cap);

    if (e->borrow == 0u) {
        void* p = e->ptr;
        void (*drop_fn)(void*) = e->drop_fn;
        size_t sz = e->obj_size;
        size_t al = e->obj_align;
        const char* tname = e->type_name;
        e->ptr = NULL;
        e->drop_fn = NULL;
        e->drop_field_fn = NULL;
        e->drop_field_count = 0u;
        e->gc_type_idx = 0u;
        e->state = retired ? JN_HANDLE_STATE_RETIRED : JN_HANDLE_STATE_FREE;
        if (!retired && g_htab.state == JN_HTAB_OPEN) {
            htab_free_push(owner.idx);
        }
        htab_drop_object(p, drop_fn, sz, al, tname, site);
    } else {
        /* P-20：存活 guard 期间主柄析构转 Deferred，记轻微事件 */
        e->state = JN_HANDLE_STATE_DEFERRED;
        __jn_fault_minor(JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD, "handle owner dropped with live guard", site);
    }
}

static void handle_finish_deferred_if_ready(uint32_t handle_idx) {
    jn_handle_entry_t* e = &g_htab.entries[handle_idx];
    /* R12 §2.2.1 #3：Destroying 期间 guard 归还仅减计数，不触发析构 */
    if (e->borrow == 0u && e->state == JN_HANDLE_STATE_DEFERRED && g_htab.state == JN_HTAB_OPEN) {
        void* p = e->ptr;
        void (*drop_fn)(void*) = e->drop_fn;
        size_t sz = e->obj_size;
        size_t al = e->obj_align;
        const char* tname = e->type_name;
        const char* asite = e->alloc_site;
        bool retired = (e->gen >= g_htab.gen_cap);
        e->ptr = NULL;
        e->drop_fn = NULL;
        e->drop_field_fn = NULL;
        e->drop_field_count = 0u;
        e->gc_type_idx = 0u;
        e->state = retired ? JN_HANDLE_STATE_RETIRED : JN_HANDLE_STATE_FREE;
        if (!retired) htab_free_push(handle_idx);
        htab_drop_object(p, drop_fn, sz, al, tname, asite);
    }
}

void __jn_handle_unlock_read(uint32_t handle_idx) {
    if (handle_idx >= g_htab.len) abort();
    jn_handle_entry_t* e = &g_htab.entries[handle_idx];
    if (e->borrow == 0u || e->borrow == JN_HANDLE_BORROW_WRITER) abort();
    e->borrow--;
    handle_finish_deferred_if_ready(handle_idx);
}

void __jn_handle_unlock_write(uint32_t handle_idx) {
    if (handle_idx >= g_htab.len) abort();
    jn_handle_entry_t* e = &g_htab.entries[handle_idx];
    if (e->borrow != JN_HANDLE_BORROW_WRITER) abort();
    e->borrow = 0u;
    handle_finish_deferred_if_ready(handle_idx);
}

void __jn_handle_set_gc_info(jn_handle_t h, uint16_t gc_type_idx, const char* type_name, bool reaches_arena) {
    if (h.idx == JN_IDX_NONE || h.idx >= g_htab.len) return;
    jn_handle_entry_t* e = &g_htab.entries[h.idx];
    if (e->state != JN_HANDLE_STATE_LIVE || e->gen != h.gen) return;
    e->gc_type_idx = gc_type_idx;
    if (type_name != NULL) e->type_name = type_name;
    e->reaches_arena = reaches_arena;
}

void __jn_handle_set_field_dropper(jn_handle_t h, uint32_t field_count, void (*field_fn)(void*, uint32_t)) {
    if (h.idx == JN_IDX_NONE || h.idx >= g_htab.len) return;
    jn_handle_entry_t* e = &g_htab.entries[h.idx];
    if (e->state != JN_HANDLE_STATE_LIVE || e->gen != h.gen) return;
    e->drop_field_count = field_count;
    e->drop_field_fn = field_fn;
}

void __jn_handle_table_foreach_root(bool retained_only, jn_handle_root_visit_fn cb, void* ctx) {
    if (cb == NULL || g_htab.entries == NULL) return;
    for (uint32_t i = 0; i < g_htab.len; i++) {
        jn_handle_entry_t* e = &g_htab.entries[i];
        if (e->ptr == NULL || e->gc_type_idx == 0u) continue;
        if (retained_only) {
            if (e->state != JN_HANDLE_STATE_RETAINED) continue;
        } else {
            if (e->state != JN_HANDLE_STATE_LIVE &&
                e->state != JN_HANDLE_STATE_DEFERRED &&
                e->state != JN_HANDLE_STATE_DESTROYING_ITEM &&
                e->state != JN_HANDLE_STATE_RETAINED) {
                continue;
            }
        }
        cb(e->ptr, e->gc_type_idx, ctx);
    }
}

bool __jn_handle_table_is_open(void) {
    return g_htab.state == JN_HTAB_OPEN;
}

bool __jn_handle_table_has_retained(void) {
    return g_htab.skipped_live_guards > 0u;
}

bool __jn_handle_table_retained_reaches_arena(void) {
    if (g_htab.entries == NULL || g_htab.skipped_live_guards == 0u) return false;
    for (uint32_t i = 0; i < g_htab.len; i++) {
        if (g_htab.entries[i].state == JN_HANDLE_STATE_RETAINED && g_htab.entries[i].reaches_arena) {
            return true;
        }
    }
    return false;
}

void __jn_handle_table_begin_destroy(void) {
    if (g_htab.state != JN_HTAB_OPEN) return;
    g_htab.state = JN_HTAB_DESTROYING;
}

uint32_t __jn_handle_table_len(void) {
    return g_htab.len;
}

bool __jn_handle_table_destroy_item_step(
    uint32_t idx,
    const char* site,
    bool* io_has_first_fault,
    jn_fault_record_t* io_first_fault) {
    if (g_htab.state != JN_HTAB_DESTROYING || idx >= g_htab.len) return false;
    jn_handle_entry_t* e = &g_htab.entries[idx];
    if (e->state != JN_HANDLE_STATE_LIVE && e->state != JN_HANDLE_STATE_DEFERRED) return false;

    /* B3 K7-D5：Live 唯一一次 gen++，Deferred 不重复 gen++ */
    if (e->state == JN_HANDLE_STATE_LIVE && e->gen < g_htab.gen_cap) {
        e->gen++;
    }
    if (e->borrow != 0u) {
        /* 防御分支：保留表项供第 3/5/7 步，发射轻微级 HANDLE_DESTROY_WITH_LIVE_GUARD */
        e->state = JN_HANDLE_STATE_RETAINED;
        g_htab.skipped_live_guards++;
        if (__jn_current_domain()->strict_handles) {
            jn_step_trap_t trap;
            __jn_step_trap_push(&trap);
            if (setjmp(trap.env) == 0) {
                __jn_fault_minor(JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD, "domain destroy skipped handle with live guard", site);
                __jn_step_trap_pop(&trap);
            } else {
                if (io_has_first_fault != NULL && !(*io_has_first_fault)) {
                    *io_has_first_fault = true;
                    if (io_first_fault != NULL) *io_first_fault = trap.caught;
                    __jn_current_domain()->in_teardown++;
                }
            }
        } else {
            __jn_fault_minor_record(JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD, "domain destroy skipped handle with live guard", site);
        }
        return true;
    }

    void* p = e->ptr;
    void (*drop_fn)(void*) = e->drop_fn;
    void (*drop_field_fn)(void*, uint32_t) = e->drop_field_fn;
    uint32_t fcount = e->drop_field_count;
    size_t sz = e->obj_size;
    size_t al = e->obj_align;
    const char* tname = e->type_name;

    e->state = JN_HANDLE_STATE_DESTROYING_ITEM;
    g_htab.inflight_ptr = p;
    g_htab.inflight_size = sz;
    g_htab.inflight_align = al;
    __jn_golden_emit_drop("handle", tname != NULL ? tname : "handle", site != NULL ? site : "<handle>");

    if (fcount > 0u && drop_field_fn != NULL) {
        for (volatile uint32_t f = 0u; f < fcount; f++) {
            jn_step_trap_t trap;
            __jn_step_trap_push(&trap);
            if (setjmp(trap.env) == 0) {
                drop_field_fn(p, f);
                __jn_step_trap_pop(&trap);
            } else {
                /* A13-R2 / K7-D1：首次可恢复故障记录并转拆除态，继续当前对象剩余字段 */
                if (io_has_first_fault != NULL && !(*io_has_first_fault)) {
                    *io_has_first_fault = true;
                    if (io_first_fault != NULL) *io_first_fault = trap.caught;
                    __jn_current_domain()->in_teardown++;
                }
            }
        }
    } else if (drop_fn != NULL) {
        jn_step_trap_t trap;
        __jn_step_trap_push(&trap);
        if (setjmp(trap.env) == 0) {
            drop_fn(p);
            __jn_step_trap_pop(&trap);
        } else {
            if (io_has_first_fault != NULL && !(*io_has_first_fault)) {
                *io_has_first_fault = true;
                if (io_first_fault != NULL) *io_first_fault = trap.caught;
                __jn_current_domain()->in_teardown++;
            }
        }
    }

    g_htab.inflight_ptr = NULL;
    g_htab.inflight_size = 0u;
    g_htab.inflight_align = 0u;
    e->ptr = NULL;
    e->drop_fn = NULL;
    e->drop_field_fn = NULL;
    e->drop_field_count = 0u;
    e->gc_type_idx = 0u;
    e->state = JN_HANDLE_STATE_FREE;
    __jn_free_at(p, sz, al, "rt_handle:obj");
    return true;
}

void __jn_handle_table_finish_destroy(void) {
    if (g_htab.state == JN_HTAB_DESTROYING) {
        g_htab.state = JN_HTAB_DRAINED;
    }
}

void __jn_handle_table_destroy(const char* site) {
    if (g_htab.state != JN_HTAB_OPEN) return;
    bool has_first = false;
    jn_fault_record_t first_fault;
    memset(&first_fault, 0, sizeof(first_fault));
    __jn_handle_table_begin_destroy();
    uint32_t total = __jn_handle_table_len();
    for (uint32_t i = 0; i < total; i++) {
        (void)__jn_handle_table_destroy_item_step(i, site, &has_first, &first_fault);
    }
    __jn_handle_table_finish_destroy();
    if (has_first) {
        if (__jn_current_domain()->in_teardown > 0u) {
            __jn_current_domain()->in_teardown--;
        }
        __jn_fault_recoverable(first_fault.code, first_fault.detail, first_fault.site);
    }
}

static void rcheck_release_meta(void);

void __jn_handle_table_release_meta(void) {
    if (g_htab.skipped_live_guards == 0u) {
        if (g_htab.entries != NULL) {
            __jn_free_at(g_htab.entries, (size_t)g_htab.cap * sizeof(jn_handle_entry_t), _Alignof(jn_handle_entry_t), "rt_handle:entries");
            g_htab.entries = NULL;
        }
        if (g_htab.free_q != NULL) {
            __jn_free_at(g_htab.free_q, (size_t)g_htab.free_cap * sizeof(uint32_t), _Alignof(uint32_t), "rt_handle:free_q");
            g_htab.free_q = NULL;
        }
        g_htab.len = 0u;
        g_htab.cap = 0u;
        g_htab.free_head = 0u;
        g_htab.free_count = 0u;
        g_htab.free_cap = 0u;
    }
    rcheck_release_meta();
}

/* ============================================================================
 * 2. rcheck 稀疏侧表（稳定槽池 + Robin-Hood 哈希索引，Rehash 零 slot_idx 移动）
 * ============================================================================ */

typedef struct jn_rcheck_slot {
    uintptr_t   root_addr;
    uint32_t    readers;
    uint32_t    next_free;
    const char* first_loc;
    bool        in_use;
} jn_rcheck_slot_t;

typedef struct jn_rcheck_bucket {
    uintptr_t root_addr; /* 0 = 空桶 */
    uint32_t  slot_idx;
    uint32_t  psl;
} jn_rcheck_bucket_t;

typedef struct jn_rcheck_table {
    uint32_t            active_entries;
    jn_rcheck_slot_t*   slots;
    uint32_t            slot_len;
    uint32_t            slot_cap;
    uint32_t            free_head;
    jn_rcheck_bucket_t* buckets;
    uint32_t            bucket_cap;
    uint32_t            borrow_read_cap;
    uint32_t            max_index_cap;
} jn_rcheck_table_t;

static jn_rcheck_table_t g_rcheck = {
    .active_entries = 0u,
    .slots = NULL,
    .slot_len = 0u,
    .slot_cap = 0u,
    .free_head = JN_IDX_NONE,
    .buckets = NULL,
    .bucket_cap = 0u,
    .borrow_read_cap = JN_HANDLE_BORROW_READ_MAX,
    .max_index_cap = JN_GUARD_MAX_INDEX_HARD,
};

static void rcheck_release_meta(void) {
    if (g_rcheck.active_entries > 0u) return;
    if (g_rcheck.slots != NULL) {
        __jn_free_at(g_rcheck.slots, (size_t)g_rcheck.slot_cap * sizeof(jn_rcheck_slot_t), _Alignof(jn_rcheck_slot_t), "rt_handle:rcheck_slots");
        g_rcheck.slots = NULL;
    }
    if (g_rcheck.buckets != NULL) {
        __jn_free_at(g_rcheck.buckets, (size_t)g_rcheck.bucket_cap * sizeof(jn_rcheck_bucket_t), _Alignof(jn_rcheck_bucket_t), "rt_handle:rcheck_buckets");
        g_rcheck.buckets = NULL;
    }
    g_rcheck.slot_len = 0u;
    g_rcheck.slot_cap = 0u;
    g_rcheck.free_head = JN_IDX_NONE;
    g_rcheck.bucket_cap = 0u;
}

static inline uint32_t rcheck_hash(uintptr_t addr) {
    uint64_t x = (uint64_t)addr;
    x ^= x >> 33;
    x *= 0xff51afd7ed558ccdULL;
    x ^= x >> 33;
    return (uint32_t)x;
}

static void rcheck_bucket_insert(jn_rcheck_bucket_t* buckets, uint32_t cap, uintptr_t root_addr, uint32_t slot_idx) {
    uint32_t mask = cap - 1u;
    uint32_t idx = rcheck_hash(root_addr) & mask;
    jn_rcheck_bucket_t cur = { root_addr, slot_idx, 0u };
    for (;;) {
        if (buckets[idx].root_addr == 0u) {
            buckets[idx] = cur;
            return;
        }
        if (buckets[idx].psl < cur.psl) {
            jn_rcheck_bucket_t tmp = buckets[idx];
            buckets[idx] = cur;
            cur = tmp;
        }
        cur.psl++;
        idx = (idx + 1u) & mask;
    }
}

static void rcheck_rehash(uint32_t new_cap) {
    jn_rcheck_bucket_t* nb = (jn_rcheck_bucket_t*)__jn_alloc_at(
        (size_t)new_cap * sizeof(jn_rcheck_bucket_t),
        _Alignof(jn_rcheck_bucket_t),
        "rt_handle:rcheck_buckets");
    memset(nb, 0, (size_t)new_cap * sizeof(jn_rcheck_bucket_t));
    for (uint32_t i = 0; i < g_rcheck.bucket_cap; i++) {
        if (g_rcheck.buckets[i].root_addr != 0u) {
            rcheck_bucket_insert(nb, new_cap, g_rcheck.buckets[i].root_addr, g_rcheck.buckets[i].slot_idx);
        }
    }
    if (g_rcheck.buckets != NULL) {
        __jn_free_at(g_rcheck.buckets, (size_t)g_rcheck.bucket_cap * sizeof(jn_rcheck_bucket_t), _Alignof(jn_rcheck_bucket_t), "rt_handle:rcheck_buckets");
    }
    g_rcheck.buckets = nb;
    g_rcheck.bucket_cap = new_cap;
}

static uint32_t rcheck_find_slot(uintptr_t root_addr) {
    if (g_rcheck.bucket_cap == 0u || root_addr == 0u) return JN_IDX_NONE;
    uint32_t mask = g_rcheck.bucket_cap - 1u;
    uint32_t idx = rcheck_hash(root_addr) & mask;
    uint32_t dist = 0u;
    for (;;) {
        jn_rcheck_bucket_t* b = &g_rcheck.buckets[idx];
        if (b->root_addr == 0u || b->psl < dist) return JN_IDX_NONE;
        if (b->root_addr == root_addr) return b->slot_idx;
        dist++;
        idx = (idx + 1u) & mask;
    }
}

static void rcheck_bucket_remove(uintptr_t root_addr) {
    uint32_t mask = g_rcheck.bucket_cap - 1u;
    uint32_t idx = rcheck_hash(root_addr) & mask;
    uint32_t dist = 0u;
    for (;;) {
        jn_rcheck_bucket_t* b = &g_rcheck.buckets[idx];
        if (b->root_addr == 0u || b->psl < dist) {
            fprintf(stderr, "[jenny_rt] internal error: rcheck remove miss\n");
            abort();
        }
        if (b->root_addr == root_addr) break;
        dist++;
        idx = (idx + 1u) & mask;
    }
    /* Robin-Hood 后向移位删除（零墓碑退化） */
    for (;;) {
        uint32_t next = (idx + 1u) & mask;
        if (g_rcheck.buckets[next].root_addr == 0u || g_rcheck.buckets[next].psl == 0u) {
            g_rcheck.buckets[idx].root_addr = 0u;
            g_rcheck.buckets[idx].slot_idx = 0u;
            g_rcheck.buckets[idx].psl = 0u;
            return;
        }
        g_rcheck.buckets[idx] = g_rcheck.buckets[next];
        g_rcheck.buckets[idx].psl--;
        idx = next;
    }
}

static uint32_t rcheck_alloc_slot(const char* loc) {
    if (g_rcheck.free_head != JN_IDX_NONE) {
        uint32_t s = g_rcheck.free_head;
        g_rcheck.free_head = g_rcheck.slots[s].next_free;
        return s;
    }
    /* 设计卡 FC-15：槽池索引达上限触发致命 OOM，严禁截断进 slot_idx << 2 */
    if (g_rcheck.slot_len >= g_rcheck.max_index_cap || g_rcheck.slot_len >= JN_GUARD_MAX_INDEX_HARD) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "rcheck side-table slot limit reached", loc);
    }
    if (g_rcheck.slot_len == g_rcheck.slot_cap) {
        uint32_t ncap = g_rcheck.slot_cap == 0u ? 16u : g_rcheck.slot_cap * 2u;
        if (ncap > g_rcheck.max_index_cap) ncap = g_rcheck.max_index_cap;
        g_rcheck.slots = (jn_rcheck_slot_t*)__jn_realloc_at(
            g_rcheck.slots,
            (size_t)g_rcheck.slot_cap * sizeof(jn_rcheck_slot_t),
            (size_t)ncap * sizeof(jn_rcheck_slot_t),
            _Alignof(jn_rcheck_slot_t),
            "rt_handle:rcheck_slots");
        g_rcheck.slot_cap = ncap;
    }
    return g_rcheck.slot_len++;
}

jn_borrow_guard_t __jn_borrow_guard_from_stack(void* ptr, uint32_t* cnt_slot) {
    uintptr_t tok = (uintptr_t)cnt_slot;
    /* 设计卡 FC-15：栈计数槽指针低 2 位必须为 0b00 */
    if (cnt_slot == NULL || (tok & 0x3u) != JN_GUARD_TAG_STACK) {
        fprintf(stderr, "[jenny_rt] internal error: unaligned stack guard counter\n");
        abort();
    }
    if (*cnt_slot >= JN_HANDLE_BORROW_READ_MAX) {
        __jn_fault_recoverable(JN_FAULT_BORROW_COUNT_OVERFLOW, "stack rcheck reader count overflow", "rt_handle:stack_guard");
    }
    (*cnt_slot)++;
    jn_borrow_guard_t g = { ptr, tok | JN_GUARD_TAG_STACK };
    return g;
}

jn_borrow_guard_t __jn_rcheck_acquire(void* obj_ptr, uintptr_t root_addr, const char* loc) {
    if (root_addr == 0u) abort();
    uint32_t slot_idx = rcheck_find_slot(root_addr);
    if (slot_idx != JN_IDX_NONE) {
        jn_rcheck_slot_t* s = &g_rcheck.slots[slot_idx];
        if (s->readers >= g_rcheck.borrow_read_cap) {
            __jn_fault_recoverable(JN_FAULT_BORROW_COUNT_OVERFLOW, "rcheck reader count overflow", loc);
        }
        s->readers++;
    } else {
        slot_idx = rcheck_alloc_slot(loc);
        if (g_rcheck.bucket_cap == 0u) {
            rcheck_rehash(16u);
        } else if ((uint64_t)(g_rcheck.active_entries + 1u) * 10u >= (uint64_t)g_rcheck.bucket_cap * 7u) {
            rcheck_rehash(g_rcheck.bucket_cap * 2u);
        }
        jn_rcheck_slot_t* s = &g_rcheck.slots[slot_idx];
        s->root_addr = root_addr;
        s->readers = 1u;
        s->next_free = JN_IDX_NONE;
        s->first_loc = loc != NULL ? loc : "<rcheck>";
        s->in_use = true;
        rcheck_bucket_insert(g_rcheck.buckets, g_rcheck.bucket_cap, root_addr, slot_idx);
        g_rcheck.active_entries++;
    }
    jn_borrow_guard_t g = { obj_ptr, ((uintptr_t)slot_idx << 2) | JN_GUARD_TAG_SIDETABLE };
    return g;
}

void __jn_rcheck_assert_unborrowed(uintptr_t root_addr, const char* op_loc) {
    /* 二级零全民税快路径：无活跃 rcheck 守卫直接返回 */
    if (JN_LIKELY(g_rcheck.active_entries == 0u)) return;
    uint32_t slot_idx = rcheck_find_slot(root_addr);
    if (JN_UNLIKELY(slot_idx != JN_IDX_NONE && g_rcheck.slots[slot_idx].readers > 0u)) {
        __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, "root object mutated/moved/dropped while rcheck guard is live", op_loc);
    }
}

void __jn_rcheck_sidetable_dec_slot(uint32_t slot_idx) {
    if (slot_idx >= g_rcheck.slot_len || !g_rcheck.slots[slot_idx].in_use) abort();
    jn_rcheck_slot_t* s = &g_rcheck.slots[slot_idx];
    if (s->readers == 0u) abort();
    s->readers--;
    if (s->readers == 0u) {
        rcheck_bucket_remove(s->root_addr);
        s->root_addr = 0u;
        s->in_use = false;
        s->next_free = g_rcheck.free_head;
        g_rcheck.free_head = slot_idx;
        g_rcheck.active_entries--;
    }
}

void __jn_borrow_guard_drop(jn_borrow_guard_t* g) {
    if (g == NULL) return;
    uintptr_t tok = g->unlock_token;
    if (tok == 0u) return;
    g->unlock_token = 0u;
    switch (tok & 0x3u) {
        case JN_GUARD_TAG_STACK: {
            uint32_t* cnt_ptr = (uint32_t*)tok;
            if (*cnt_ptr == 0u) abort();
            (*cnt_ptr)--;
            break;
        }
        case JN_GUARD_TAG_SIDETABLE:
            __jn_rcheck_sidetable_dec_slot((uint32_t)(tok >> 2));
            break;
        case JN_GUARD_TAG_HANDLE_RD:
            __jn_handle_unlock_read((uint32_t)(tok >> 2));
            break;
        case JN_GUARD_TAG_HANDLE_WR:
            __jn_handle_unlock_write((uint32_t)(tok >> 2));
            break;
    }
}

uint32_t __jn_rcheck_active_entries(void) {
    return g_rcheck.active_entries;
}

/* 多用例测试驱动域重开原语：仅当句柄表已 Drained 时允许重置为 OPEN 并清空 rcheck 侧表，否则 fatal */
void __jn_handle_table_reopen(const char* site) {
    if (g_htab.state != JN_HTAB_DRAINED) {
        __jn_fault_fatal(
            JN_FAULT_CONTRACT_VIOLATION,
            "handle table reopen called before drained",
            site != NULL ? site : "rt_handle:reopen");
    }
    void* freed_inflight = g_htab.inflight_ptr;
    if (freed_inflight != NULL) {
        __jn_free_at(freed_inflight, g_htab.inflight_size, g_htab.inflight_align, "rt_handle:obj");
        g_htab.inflight_ptr = NULL;
    }
    for (uint32_t i = 0; i < g_htab.len; i++) {
        if (g_htab.entries[i].ptr != NULL) {
            if (g_htab.entries[i].ptr != freed_inflight) {
                __jn_free_at(g_htab.entries[i].ptr, g_htab.entries[i].obj_size, g_htab.entries[i].obj_align, "rt_handle:obj");
            }
            g_htab.entries[i].ptr = NULL;
        }
    }
    g_htab.skipped_live_guards = 0u;
    __jn_handle_table_release_meta();
    g_htab.state = JN_HTAB_OPEN;
    g_htab.gen_cap = JN_HANDLE_GEN_SATURATED;
    g_htab.borrow_read_cap = JN_HANDLE_BORROW_READ_MAX;
    g_htab.max_index_cap = JN_GUARD_MAX_INDEX_HARD;

    if (g_rcheck.slots != NULL) {
        __jn_free_at(g_rcheck.slots, (size_t)g_rcheck.slot_cap * sizeof(jn_rcheck_slot_t), _Alignof(jn_rcheck_slot_t), "rt_handle:rcheck_slots");
        g_rcheck.slots = NULL;
    }
    if (g_rcheck.buckets != NULL) {
        __jn_free_at(g_rcheck.buckets, (size_t)g_rcheck.bucket_cap * sizeof(jn_rcheck_bucket_t), _Alignof(jn_rcheck_bucket_t), "rt_handle:rcheck_buckets");
        g_rcheck.buckets = NULL;
    }
    g_rcheck.active_entries = 0u;
    g_rcheck.slot_len = 0u;
    g_rcheck.slot_cap = 0u;
    g_rcheck.free_head = JN_IDX_NONE;
    g_rcheck.bucket_cap = 0u;
    g_rcheck.borrow_read_cap = JN_HANDLE_BORROW_READ_MAX;
    g_rcheck.max_index_cap = JN_GUARD_MAX_INDEX_HARD;
}

/* ============================================================================
 * 3. 单测专用钩子（默认生产构建绝不导出）
 * ============================================================================ */

#ifdef JENNY_RT_TEST_FATAL_TRAP

void __jn_handle_set_caps_for_test(uint32_t gen_cap, uint32_t borrow_read_cap, uint32_t max_index_cap) {
    g_htab.gen_cap = gen_cap;
    g_htab.borrow_read_cap = borrow_read_cap;
    g_htab.max_index_cap = max_index_cap;
}

void __jn_rcheck_set_caps_for_test(uint32_t borrow_read_cap, uint32_t max_index_cap) {
    g_rcheck.borrow_read_cap = borrow_read_cap;
    g_rcheck.max_index_cap = max_index_cap;
}

bool __jn_handle_entry_is_deferred_for_test(uint32_t idx) {
    return idx < g_htab.len && g_htab.entries[idx].state == JN_HANDLE_STATE_DEFERRED;
}

bool __jn_handle_entry_is_retired_for_test(uint32_t idx) {
    return idx < g_htab.len && g_htab.entries[idx].state == JN_HANDLE_STATE_RETIRED;
}

uint32_t __jn_handle_entry_gen_for_test(uint32_t idx) {
    return idx < g_htab.len ? g_htab.entries[idx].gen : 0u;
}

uint32_t __jn_rcheck_bucket_cap_for_test(void) {
    return g_rcheck.bucket_cap;
}

void __jn_handle_and_rcheck_shutdown_for_test(void) {
    void* freed_inflight = g_htab.inflight_ptr;
    if (freed_inflight != NULL) {
        __jn_free_at(freed_inflight, g_htab.inflight_size, g_htab.inflight_align, "rt_handle:obj");
        g_htab.inflight_ptr = NULL;
    }
    for (uint32_t i = 0; i < g_htab.len; i++) {
        if (g_htab.entries[i].ptr != NULL) {
            if (g_htab.entries[i].ptr != freed_inflight) {
                __jn_free_at(g_htab.entries[i].ptr, g_htab.entries[i].obj_size, g_htab.entries[i].obj_align, "rt_handle:obj");
            }
            g_htab.entries[i].ptr = NULL;
        }
    }
    g_htab.skipped_live_guards = 0u;
    __jn_handle_table_release_meta();
    g_htab.state = JN_HTAB_OPEN;
    g_htab.gen_cap = JN_HANDLE_GEN_SATURATED;
    g_htab.borrow_read_cap = JN_HANDLE_BORROW_READ_MAX;
    g_htab.max_index_cap = JN_GUARD_MAX_INDEX_HARD;

    if (g_rcheck.slots != NULL) {
        __jn_free_at(g_rcheck.slots, (size_t)g_rcheck.slot_cap * sizeof(jn_rcheck_slot_t), _Alignof(jn_rcheck_slot_t), "rt_handle:rcheck_slots");
        g_rcheck.slots = NULL;
    }
    if (g_rcheck.buckets != NULL) {
        __jn_free_at(g_rcheck.buckets, (size_t)g_rcheck.bucket_cap * sizeof(jn_rcheck_bucket_t), _Alignof(jn_rcheck_bucket_t), "rt_handle:rcheck_buckets");
        g_rcheck.buckets = NULL;
    }
    g_rcheck.active_entries = 0u;
    g_rcheck.slot_len = 0u;
    g_rcheck.slot_cap = 0u;
    g_rcheck.free_head = JN_IDX_NONE;
    g_rcheck.bucket_cap = 0u;
    g_rcheck.borrow_read_cap = JN_HANDLE_BORROW_READ_MAX;
    g_rcheck.max_index_cap = JN_GUARD_MAX_INDEX_HARD;
}

#endif /* JENNY_RT_TEST_FATAL_TRAP */

#endif /* JENNY_RT_ENABLE_HANDLE */
