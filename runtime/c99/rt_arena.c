#if !defined(_WIN32)
#  define _DEFAULT_SOURCE
#  define _POSIX_C_SOURCE 200809L
#endif

#include "rt_arena.h"

#if JENNY_RT_ENABLE_ARENA

#include <stdio.h>
#include <stdlib.h>

#if !JENNY_RT_SINGLE_THREADED
#  if defined(_WIN32)
#    define WIN32_LEAN_AND_MEAN
#    include <windows.h>
typedef SRWLOCK jn_arena_mutex_t;
#    define JN_ARENA_MUTEX_INIT SRWLOCK_INIT
static inline void arena_lock(jn_arena_mutex_t* m)   { AcquireSRWLockExclusive(m); }
static inline void arena_unlock(jn_arena_mutex_t* m) { ReleaseSRWLockExclusive(m); }
#  else
#    include <pthread.h>
typedef pthread_mutex_t jn_arena_mutex_t;
#    define JN_ARENA_MUTEX_INIT PTHREAD_MUTEX_INITIALIZER
static inline void arena_lock(jn_arena_mutex_t* m)   { (void)pthread_mutex_lock(m); }
static inline void arena_unlock(jn_arena_mutex_t* m) { (void)pthread_mutex_unlock(m); }
#  endif
#endif

#define JN_ARENA_SEG_SHIFT       12u
#define JN_ARENA_SEG_SIZE        (1u << JN_ARENA_SEG_SHIFT) /* 4096 表项/段 */
#define JN_ARENA_SEG_MASK        (JN_ARENA_SEG_SIZE - 1u)
#define JN_ARENA_MAX_SEGS        256u
#define JN_ARENA_MAX_CAP_BYTES   ((size_t)(256u * 1024u * 1024u))
#define JN_ARENA_MIN_CHUNK_BYTES ((size_t)4096u)

typedef struct jn_arena_interval {
    uintptr_t lo;
    uintptr_t hi;
} jn_arena_interval_t;

typedef struct jn_arena_vec {
    jn_arena_interval_t* heap_items;
    uint32_t             heap_cap;
    uint32_t             count;
} jn_arena_vec_t;

typedef struct jn_arena_chunk {
    struct jn_arena_chunk* prev;
    size_t                 alloc_bytes;
    size_t                 alloc_align;
    uint8_t*               data;
    size_t                 cap;
} jn_arena_chunk_t;

struct jn_arena_header {
    uint8_t*            bump_ptr;
    uint8_t*            bump_limit;
    jn_arena_chunk_t*   tail_chunk;
    size_t              first_chunk_bytes;
    /* 四张非原子活跃借用表（小容量内联，超阈值动态外扩，释放块时一并释放） */
    jn_arena_vec_t      active_muts;
    jn_arena_interval_t mut_inline[4];
    jn_arena_vec_t      active_reads;
    jn_arena_interval_t read_inline[16];
    jn_arena_vec_t      active_slice_reads;
    jn_arena_interval_t slice_read_inline[4];
    jn_arena_vec_t      active_slice_muts;
    jn_arena_interval_t slice_mut_inline[4];
};

typedef enum jn_arena_entry_state {
    JN_ARENA_STATE_FREE    = 0,
    JN_ARENA_STATE_LIVE    = 1,
    JN_ARENA_STATE_PENDING = 2,
    JN_ARENA_STATE_RETIRED = 3
} jn_arena_entry_state_t;

typedef struct jn_arena_entry {
    uint64_t               owner_domain;
    uint32_t               gen;
    uint32_t               borrow;
    uint32_t               pending;
    uint32_t               prev_owned;
    uint32_t               next_owned;
    jn_arena_header_t*     head;
    jn_arena_header_t*     pending_head;
    jn_arena_entry_state_t state;
} jn_arena_entry_t;

typedef struct jn_arena_global_table {
#if !JENNY_RT_SINGLE_THREADED
    jn_arena_mutex_t  mu;
#endif
    jn_arena_entry_t* segs[JN_ARENA_MAX_SEGS];
    uint32_t          seg_count;
    uint32_t          next_new_idx;
    uint32_t*         freelist;
    uint32_t          free_len;
    uint32_t          free_cap;
    uint32_t          owned_head;
    uint32_t          gen_cap;
    uint32_t          borrow_cap;
} jn_arena_global_table_t;

static jn_arena_global_table_t g_atab = {
#if !JENNY_RT_SINGLE_THREADED
    .mu = JN_ARENA_MUTEX_INIT,
#endif
    .segs = { NULL },
    .seg_count = 0u,
    .next_new_idx = 0u,
    .freelist = NULL,
    .free_len = 0u,
    .free_cap = 0u,
    .owned_head = JN_IDX_NONE,
    .gen_cap = JN_ARENA_GEN_SATURATED,
    .borrow_cap = 0xFFFFFFFFu,
};

static inline jn_arena_entry_t* atab_get(uint32_t idx) {
    if (idx == JN_IDX_NONE || idx >= g_atab.next_new_idx) return NULL;
    uint32_t seg = idx >> JN_ARENA_SEG_SHIFT;
    if (seg >= g_atab.seg_count || g_atab.segs[seg] == NULL) return NULL;
    return &g_atab.segs[seg][idx & JN_ARENA_SEG_MASK];
}

static void atab_push_free_locked(uint32_t idx) {
    if (g_atab.free_len == g_atab.free_cap) {
        uint32_t ncap = g_atab.free_cap == 0u ? 32u : g_atab.free_cap * 2u;
        g_atab.freelist = (uint32_t*)__jn_realloc_at(
            g_atab.freelist,
            (size_t)g_atab.free_cap * sizeof(uint32_t),
            (size_t)ncap * sizeof(uint32_t),
            _Alignof(uint32_t),
            "rt_arena:freelist");
        g_atab.free_cap = ncap;
    }
    g_atab.freelist[g_atab.free_len++] = idx;
}

static uint32_t atab_alloc_slot(const char* site) {
#if !JENNY_RT_SINGLE_THREADED
    arena_lock(&g_atab.mu);
#endif
    uint32_t idx = JN_IDX_NONE;
    if (g_atab.free_len > 0u) {
        idx = g_atab.freelist[--g_atab.free_len];
    } else {
        uint32_t seg = g_atab.next_new_idx >> JN_ARENA_SEG_SHIFT;
        if (seg >= JN_ARENA_MAX_SEGS) {
#if !JENNY_RT_SINGLE_THREADED
            arena_unlock(&g_atab.mu);
#endif
            __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "global arena table exhausted", site);
        }
        if (seg >= g_atab.seg_count) {
            jn_arena_entry_t* page = (jn_arena_entry_t*)__jn_alloc_at(
                (size_t)JN_ARENA_SEG_SIZE * sizeof(jn_arena_entry_t),
                _Alignof(jn_arena_entry_t),
                "rt_arena:seg");
            memset(page, 0, (size_t)JN_ARENA_SEG_SIZE * sizeof(jn_arena_entry_t));
            g_atab.segs[seg] = page;
            g_atab.seg_count = seg + 1u;
        }
        idx = g_atab.next_new_idx++;
        jn_arena_entry_t* e = &g_atab.segs[seg][idx & JN_ARENA_SEG_MASK];
        e->owner_domain = JN_DOMAIN_UNBOUND;
        e->gen = 0u;
        e->borrow = 0u;
        e->pending = 0u;
        e->prev_owned = JN_IDX_NONE;
        e->next_owned = JN_IDX_NONE;
        e->head = NULL;
        e->pending_head = NULL;
        e->state = JN_ARENA_STATE_FREE;
    }
#if !JENNY_RT_SINGLE_THREADED
    arena_unlock(&g_atab.mu);
#endif
    return idx;
}

static void atab_return_slot(uint32_t idx) {
#if !JENNY_RT_SINGLE_THREADED
    arena_lock(&g_atab.mu);
#endif
    atab_push_free_locked(idx);
#if !JENNY_RT_SINGLE_THREADED
    arena_unlock(&g_atab.mu);
#endif
}

/* ---- 四张活跃借用表操作（内联 + 外扩，零泄漏） ---- */

static inline bool interval_overlaps(jn_arena_interval_t a, jn_arena_interval_t b) {
    /* 空区间 lo >= hi 不与任何区间求交 */
    return a.lo < a.hi && b.lo < b.hi && a.lo < b.hi && b.lo < a.hi;
}

static void vec_push(jn_arena_vec_t* v, jn_arena_interval_t* inl, uint32_t inl_cap, jn_arena_interval_t iv) {
    if (v->count < inl_cap) {
        inl[v->count++] = iv;
        return;
    }
    uint32_t hidx = v->count - inl_cap;
    if (hidx == v->heap_cap) {
        uint32_t ncap = v->heap_cap == 0u ? 16u : v->heap_cap * 2u;
        v->heap_items = (jn_arena_interval_t*)__jn_realloc_at(
            v->heap_items,
            (size_t)v->heap_cap * sizeof(jn_arena_interval_t),
            (size_t)ncap * sizeof(jn_arena_interval_t),
            _Alignof(jn_arena_interval_t),
            "rt_arena:side_vec");
        v->heap_cap = ncap;
    }
    v->heap_items[hidx] = iv;
    v->count++;
}

static bool vec_overlaps(const jn_arena_vec_t* v, const jn_arena_interval_t* inl, uint32_t inl_cap, jn_arena_interval_t target) {
    if (v->count == 0u || target.lo >= target.hi) return false;
    uint32_t inl_n = v->count < inl_cap ? v->count : inl_cap;
    for (uint32_t i = 0; i < inl_n; i++) {
        if (interval_overlaps(inl[i], target)) return true;
    }
    for (uint32_t i = inl_cap; i < v->count; i++) {
        if (interval_overlaps(v->heap_items[i - inl_cap], target)) return true;
    }
    return false;
}

static bool vec_remove_lifo(jn_arena_vec_t* v, jn_arena_interval_t* inl, uint32_t inl_cap, jn_arena_interval_t target) {
    for (uint32_t k = v->count; k > 0u; k--) {
        uint32_t i = k - 1u;
        jn_arena_interval_t cur = (i < inl_cap) ? inl[i] : v->heap_items[i - inl_cap];
        if (cur.lo == target.lo && cur.hi == target.hi) {
            uint32_t last = v->count - 1u;
            if (i != last) {
                jn_arena_interval_t tail = (last < inl_cap) ? inl[last] : v->heap_items[last - inl_cap];
                if (i < inl_cap) inl[i] = tail;
                else v->heap_items[i - inl_cap] = tail;
            }
            v->count--;
            return true;
        }
    }
    return false;
}

static void vec_free(jn_arena_vec_t* v) {
    if (v->heap_items != NULL) {
        __jn_free_at(v->heap_items, (size_t)v->heap_cap * sizeof(jn_arena_interval_t), _Alignof(jn_arena_interval_t), "rt_arena:side_vec");
        v->heap_items = NULL;
        v->heap_cap = 0u;
    }
    v->count = 0u;
}

static void free_arena_chunks(jn_arena_header_t* h) {
    if (h == NULL) return;
    vec_free(&h->active_muts);
    vec_free(&h->active_reads);
    vec_free(&h->active_slice_reads);
    vec_free(&h->active_slice_muts);

    jn_arena_chunk_t* ch = h->tail_chunk;
    while (ch != NULL) {
        jn_arena_chunk_t* prev = ch->prev;
        __jn_free_at(ch, ch->alloc_bytes, ch->alloc_align, "rt_arena:chunk");
        ch = prev;
    }
    __jn_free_at(h, h->first_chunk_bytes, 16u, "rt_arena:first_chunk");
}

static void unlink_owned(uint32_t idx, jn_arena_entry_t* e) {
    if (e->prev_owned != JN_IDX_NONE) {
        jn_arena_entry_t* prev = atab_get(e->prev_owned);
        if (prev != NULL) prev->next_owned = e->next_owned;
    } else if (g_atab.owned_head == idx) {
        g_atab.owned_head = e->next_owned;
    }
    if (e->next_owned != JN_IDX_NONE) {
        jn_arena_entry_t* next = atab_get(e->next_owned);
        if (next != NULL) next->prev_owned = e->prev_owned;
    }
    e->prev_owned = JN_IDX_NONE;
    e->next_owned = JN_IDX_NONE;
}

static inline bool align_up_size(size_t val, size_t align, size_t* out) {
    size_t mask = align - 1u;
    if (val > SIZE_MAX - mask) return false;
    *out = (val + mask) & ~mask;
    return true;
}

/* ---- BumpArena 生命周期与分配 ---- */

jn_bump_arena_t __jn_arena_new(int64_t cap, const char* site) {
    if (cap < 0 || (uint64_t)cap > (uint64_t)JN_ARENA_MAX_CAP_BYTES) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "BumpArena.new invalid capacity", site);
    }
    size_t data_cap = (size_t)cap < JN_ARENA_MIN_CHUNK_BYTES ? JN_ARENA_MIN_CHUNK_BYTES : (size_t)cap;
    size_t hdr_aligned = 0u;
    if (!align_up_size(sizeof(jn_arena_header_t), 16u, &hdr_aligned) || data_cap > SIZE_MAX - hdr_aligned) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "BumpArena.new size overflow", site);
    }
    size_t total = hdr_aligned + data_cap;
    uint8_t* raw = (uint8_t*)__jn_alloc_at(total, 16u, "rt_arena:first_chunk");
    jn_arena_header_t* h = (jn_arena_header_t*)raw;
    memset(h, 0, sizeof(jn_arena_header_t));
    h->bump_ptr = raw + hdr_aligned;
    h->bump_limit = raw + total;
    h->tail_chunk = NULL;
    h->first_chunk_bytes = total;

    uint32_t idx = atab_alloc_slot(site);
    jn_arena_entry_t* e = atab_get(idx);
    if (e == NULL || e->state != JN_ARENA_STATE_FREE || e->gen >= g_atab.gen_cap) {
        fprintf(stderr, "[jenny_rt] internal error: arena freelist corrupted\n");
        abort();
    }
    e->owner_domain = __jn_current_domain()->domain_id;
    e->borrow = 0u;
    e->pending = 0u;
    e->head = h;
    e->pending_head = NULL;
    e->state = JN_ARENA_STATE_LIVE;

    /* 头插至本域活跃双向链表 */
    e->prev_owned = JN_IDX_NONE;
    e->next_owned = g_atab.owned_head;
    if (g_atab.owned_head != JN_IDX_NONE) {
        jn_arena_entry_t* old_h = atab_get(g_atab.owned_head);
        if (old_h != NULL) old_h->prev_owned = idx;
    }
    g_atab.owned_head = idx;

    jn_bump_arena_t out = { h, idx, e->gen };
    return out;
}

void __jn_arena_drop(jn_bump_arena_t* arena, const char* site) {
    (void)site;
    if (arena == NULL || arena->head == NULL || arena->idx == JN_IDX_NONE) return;
    jn_arena_entry_t* e = atab_get(arena->idx);
    if (e == NULL || e->state != JN_ARENA_STATE_LIVE || e->gen != arena->gen || e->gen >= g_atab.gen_cap) {
        fprintf(stderr, "[jenny_rt] internal error: BumpArena drop invariant broken\n");
        abort();
    }
    jn_arena_header_t* h = arena->head;
    arena->head = NULL;
    unlink_owned(arena->idx, e);

    /* 设计卡 R1 / FC-13：先 gen++，递增后达 gen_cap 永久退役（不回绕、不回 freelist） */
    if (e->gen < g_atab.gen_cap) e->gen++;
    bool retired = (e->gen >= g_atab.gen_cap);

    if (e->borrow == 0u) {
        free_arena_chunks(h);
        e->head = NULL;
        e->owner_domain = JN_DOMAIN_UNBOUND;
        if (retired) {
            e->state = JN_ARENA_STATE_RETIRED;
        } else {
            e->state = JN_ARENA_STATE_FREE;
            atab_return_slot(arena->idx);
        }
    } else {
        /* 延迟释放：绝不抛已退役的 ARENA_BORROW_VIOLATION */
        e->pending = 1u;
        e->pending_head = h;
        e->head = NULL;
        e->state = JN_ARENA_STATE_PENDING;
    }
    arena->idx = JN_IDX_NONE;
}

static void* arena_bump_alloc(jn_arena_header_t* h, size_t size, size_t align, const char* site) {
    if (align == 0u || (align & (align - 1u)) != 0u) abort();
    if (size == 0u) return (void*)(uintptr_t)align;

    uintptr_t cur = (uintptr_t)h->bump_ptr;
    uintptr_t limit = (uintptr_t)h->bump_limit;
    size_t aligned = 0u;
    if (align_up_size((size_t)cur, align, &aligned) && aligned <= (size_t)limit && size <= (size_t)limit - aligned) {
        h->bump_ptr = (uint8_t*)(uintptr_t)(aligned + size);
        return (void*)(uintptr_t)aligned;
    }

    /* 追加新块 */
    size_t ch_align = align < 16u ? 16u : align;
    size_t hdr_sz = 0u;
    if (!align_up_size(sizeof(jn_arena_chunk_t), ch_align, &hdr_sz)) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "arena chunk overflow", site);
    }
    size_t next_cap = h->first_chunk_bytes > JN_ARENA_MIN_CHUNK_BYTES ? h->first_chunk_bytes : JN_ARENA_MIN_CHUNK_BYTES;
    if (next_cap < size) next_cap = size;
    if (next_cap > SIZE_MAX - hdr_sz) {
        __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "arena chunk size overflow", site);
    }
    size_t total = hdr_sz + next_cap;
    uint8_t* raw = (uint8_t*)__jn_alloc_at(total, ch_align, "rt_arena:chunk");
    jn_arena_chunk_t* ch = (jn_arena_chunk_t*)raw;
    ch->prev = h->tail_chunk;
    ch->alloc_bytes = total;
    ch->alloc_align = ch_align;
    ch->data = raw + hdr_sz;
    ch->cap = next_cap;
    h->tail_chunk = ch;
    h->bump_ptr = ch->data + size;
    h->bump_limit = ch->data + next_cap;
    return ch->data;
}

jn_arena_ref_t __jn_arena_alloc_obj(const jn_bump_arena_t* arena, size_t size, size_t align, const char* site) {
    if (arena == NULL || arena->head == NULL) abort();
    /* P-01 §3.1 + 方案 A：零尺寸单对象在 Arena 内最小步进 1B 分配唯一地址，与 jrt 身份及借用冲突零分叉 */
    size_t eff_size = (size == 0u) ? 1u : size;
    void* obj = arena_bump_alloc(arena->head, eff_size, align, site);
    jn_arena_ref_t ref = { arena->idx, arena->gen, obj };
    return ref;
}

jn_arena_slice_ref_t __jn_arena_alloc_slice(const jn_bump_arena_t* arena, int64_t count, size_t elem_size, size_t align, const char* site) {
    if (arena == NULL || arena->head == NULL) abort();
    if (count < 0) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "arena slice negative length", site);
    }
    if (count == 0) {
        jn_arena_slice_ref_t empty = { arena->idx, arena->gen, (void*)(uintptr_t)align, 0u };
        return empty;
    }
    /* 非空零尺寸元素切片按 P-01 §3.1 最小 1B 元素步长分配，与 jrt 逐槽位借用冲突一致；空切片（count == 0）仍不分配 */
    size_t eff_elem = (elem_size == 0u) ? 1u : elem_size;
    if ((uint64_t)count > (uint64_t)JN_ARENA_MAX_CAP_BYTES / (uint64_t)eff_elem) {
        __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "arena slice length overflow", site);
    }
    size_t total = (size_t)((uint64_t)count * (uint64_t)eff_elem);
    void* ptr = arena_bump_alloc(arena->head, total, align, site);
    jn_arena_slice_ref_t ref = { arena->idx, arena->gen, ptr, (size_t)count };
    return ref;
}

jn_arena_slice_ref_t __jn_arena_alloc_str(const jn_bump_arena_t* arena, const uint8_t* bytes, size_t len, const char* site) {
    if (arena == NULL || arena->head == NULL) abort();
    if (len == 0u) {
        jn_arena_slice_ref_t empty = { arena->idx, arena->gen, (void*)(uintptr_t)1u, 0u };
        return empty;
    }
    void* ptr = arena_bump_alloc(arena->head, len, 1u, site);
    JN_SAFE_MEMCPY(ptr, bytes, len);
    jn_arena_slice_ref_t ref = { arena->idx, arena->gen, ptr, len };
    return ref;
}

bool __jn_arena_ref_is_live(uint32_t idx, uint32_t gen) {
    jn_arena_entry_t* e = atab_get(idx);
    if (e == NULL) return false;
    return e->owner_domain == __jn_current_domain()->domain_id && e->gen == gen && e->head != NULL;
}

bool __jn_arena_ref_eq(jn_arena_ref_t a, jn_arena_ref_t b) {
    bool la = __jn_arena_ref_is_live(a.idx, a.gen);
    bool lb = __jn_arena_ref_is_live(b.idx, b.gen);
    if (!la || !lb) return la == lb;
    return a.idx == b.idx && a.gen == b.gen && a.obj == b.obj;
}

bool __jn_arena_slice_eq(jn_arena_slice_ref_t a, jn_arena_slice_ref_t b) {
    bool la = __jn_arena_ref_is_live(a.idx, a.gen);
    bool lb = __jn_arena_ref_is_live(b.idx, b.gen);
    if (!la || !lb) return la == lb;
    return a.idx == b.idx && a.gen == b.gen && a.ptr == b.ptr && a.len == b.len;
}

/* ---- 三轨有效性、四表冲突检查与 KR 守卫 ---- */

static jn_arena_err_t handle_stale(jn_arena_track_t track, const char* site, const char* safe_site, const char* safe_reason) {
    (void)safe_site;
    (void)safe_reason;
    if (track == JN_ARENA_TRACK_SAFE_DIRECT) {
        __jn_fault_recoverable(JN_FAULT_ARENA_STALE_ACCESS, "arena stale access under @safe", site);
    }
    return JN_ARENA_ERR_INVALID;
}

static jn_arena_err_t handle_conflict(jn_arena_track_t track, const char* detail, const char* site) {
    if (track == JN_ARENA_TRACK_SAFE_DIRECT) {
        __jn_fault_recoverable(JN_FAULT_RUNTIME_BORROW_VIOLATION, detail, site);
    }
    return JN_ARENA_ERR_BORROWED;
}

static jn_arena_entry_t* validate_ptr(uint32_t idx, uint32_t gen) {
    jn_arena_entry_t* e = atab_get(idx);
    if (e == NULL) return NULL;
    if (e->owner_domain != __jn_current_domain()->domain_id || e->gen != gen) return NULL;
    /* 设计卡 FC-12：三条规范谓词通过后状态必须为 LIVE 且 head != NULL */
    if (e->state != JN_ARENA_STATE_LIVE || e->head == NULL) {
        fprintf(stderr, "[jenny_rt] internal error: arena three-condition predicate invariant broken\n");
        abort();
    }
    return e;
}

static bool has_read_conflict(const jn_arena_header_t* h, jn_arena_interval_t iv) {
    return vec_overlaps(&h->active_muts, h->mut_inline, 4u, iv) ||
           vec_overlaps(&h->active_slice_muts, h->slice_mut_inline, 4u, iv);
}

static bool has_write_conflict(const jn_arena_header_t* h, jn_arena_interval_t iv) {
    return vec_overlaps(&h->active_muts, h->mut_inline, 4u, iv) ||
           vec_overlaps(&h->active_reads, h->read_inline, 16u, iv) ||
           vec_overlaps(&h->active_slice_reads, h->slice_read_inline, 4u, iv) ||
           vec_overlaps(&h->active_slice_muts, h->slice_mut_inline, 4u, iv);
}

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
    jn_arena_guard_t* out_guard) {
    if (out_guard != NULL) out_guard->active = false;
    jn_arena_entry_t* e = validate_ptr(idx, gen);
    if (e == NULL) return handle_stale(track, site, safe_site, safe_reason);

    if (e->borrow >= g_atab.borrow_cap) {
        __jn_fault_recoverable(JN_FAULT_BORROW_COUNT_OVERFLOW, "arena KR borrow count overflow", site);
    }

    jn_arena_header_t* h = e->head;
    /* 单对象零尺寸防御归一化：对非零对象地址传入 [lo, lo) 自动归一化为 [lo, lo + 1)，
     * 与 __jn_arena_alloc_obj 最小 1B 步进及 jrt 槽位冲突语义一致；空切片（SLICE_READ / SLICE_MUT）仍保持空区间不冲突。 */
    if ((kind == JN_ARENA_GUARD_OBJ_READ || kind == JN_ARENA_GUARD_OBJ_MUT) && lo != 0u && hi == lo) {
        hi = lo + 1u;
    }
    jn_arena_interval_t iv = { lo, hi };
    bool is_mut = (kind == JN_ARENA_GUARD_OBJ_MUT || kind == JN_ARENA_GUARD_SLICE_MUT);
    if (is_mut ? has_write_conflict(h, iv) : has_read_conflict(h, iv)) {
        return handle_conflict(track, is_mut ? "arena write borrow conflict" : "arena read borrow conflict", site);
    }

    e->borrow++;
    switch (kind) {
        case JN_ARENA_GUARD_OBJ_READ:
            vec_push(&h->active_reads, h->read_inline, 16u, iv);
            break;
        case JN_ARENA_GUARD_OBJ_MUT:
            vec_push(&h->active_muts, h->mut_inline, 4u, iv);
            break;
        case JN_ARENA_GUARD_SLICE_READ:
            vec_push(&h->active_slice_reads, h->slice_read_inline, 4u, iv);
            break;
        case JN_ARENA_GUARD_SLICE_MUT:
            vec_push(&h->active_slice_muts, h->slice_mut_inline, 4u, iv);
            break;
    }

    if (out_guard != NULL) {
        out_guard->idx = idx;
        out_guard->gen0 = gen;
        out_guard->header = h;
        out_guard->kind = kind;
        out_guard->lo = lo;
        out_guard->hi = hi;
        out_guard->active = true;
    }
    return JN_ARENA_OK;
}

void __jn_arena_exit_borrow(jn_arena_guard_t* guard, const char* site) {
    (void)site;
    if (guard == NULL || !guard->active) return;
    guard->active = false;
    jn_arena_entry_t* e = atab_get(guard->idx);
    if (e == NULL) {
        fprintf(stderr, "[jenny_rt] internal error: arena guard exit missing entry\n");
        abort();
    }
    jn_arena_header_t* h = guard->header;
    jn_arena_interval_t iv = { guard->lo, guard->hi };
    bool removed = false;
    switch (guard->kind) {
        case JN_ARENA_GUARD_OBJ_READ:
            removed = vec_remove_lifo(&h->active_reads, h->read_inline, 16u, iv);
            break;
        case JN_ARENA_GUARD_OBJ_MUT:
            removed = vec_remove_lifo(&h->active_muts, h->mut_inline, 4u, iv);
            break;
        case JN_ARENA_GUARD_SLICE_READ:
            removed = vec_remove_lifo(&h->active_slice_reads, h->slice_read_inline, 4u, iv);
            break;
        case JN_ARENA_GUARD_SLICE_MUT:
            removed = vec_remove_lifo(&h->active_slice_muts, h->slice_mut_inline, 4u, iv);
            break;
    }
    if (!removed) {
        fprintf(stderr, "[jenny_rt] internal error: arena side-table remove miss (FC-12)\n");
        abort();
    }
    if (e->borrow == 0u) {
        fprintf(stderr, "[jenny_rt] internal error: arena KR borrow underflow (FC-12)\n");
        abort();
    }
    e->borrow--;
    if (e->borrow == 0u && e->pending != 0u) {
        jn_arena_header_t* ph = e->pending_head;
        e->pending = 0u;
        e->pending_head = NULL;
        e->owner_domain = JN_DOMAIN_UNBOUND;
        free_arena_chunks(ph);
        if (e->gen >= g_atab.gen_cap) {
            e->state = JN_ARENA_STATE_RETIRED;
        } else {
            e->state = JN_ARENA_STATE_FREE;
            atab_return_slot(guard->idx);
        }
    }
}

jn_arena_err_t __jn_arena_check_read_field(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason) {
    jn_arena_entry_t* e = validate_ptr(idx, gen);
    if (e == NULL) return handle_stale(track, site, safe_site, safe_reason);
    jn_arena_header_t* h = e->head;
    if (h->active_slice_muts.count > 0u) {
        jn_arena_interval_t iv = { lo, hi };
        if (vec_overlaps(&h->active_slice_muts, h->slice_mut_inline, 4u, iv)) {
            return handle_conflict(track, "arena field read conflicts with active mut slice", site);
        }
    }
    return JN_ARENA_OK;
}

jn_arena_err_t __jn_arena_check_read_copy(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason) {
    jn_arena_entry_t* e = validate_ptr(idx, gen);
    if (e == NULL) return handle_stale(track, site, safe_site, safe_reason);
    jn_arena_interval_t iv = { lo, hi };
    if (has_read_conflict(e->head, iv)) {
        return handle_conflict(track, "arena read copy conflicts with active mut borrow", site);
    }
    return JN_ARENA_OK;
}

jn_arena_err_t __jn_arena_check_write_single(
    uint32_t idx,
    uint32_t gen,
    uintptr_t lo,
    uintptr_t hi,
    jn_arena_track_t track,
    const char* site,
    const char* safe_site,
    const char* safe_reason) {
    jn_arena_entry_t* e = validate_ptr(idx, gen);
    if (e == NULL) return handle_stale(track, site, safe_site, safe_reason);
    jn_arena_interval_t iv = { lo, hi };
    if (has_write_conflict(e->head, iv)) {
        return handle_conflict(track, "arena write conflicts with active borrow", site);
    }
    return JN_ARENA_OK;
}

void __jn_arena_domain_teardown(const char* site) {
    while (g_atab.owned_head != JN_IDX_NONE) {
        uint32_t idx = g_atab.owned_head;
        jn_arena_entry_t* e = atab_get(idx);
        if (e == NULL) break;
        jn_bump_arena_t tmp = { e->head, idx, e->gen };
        __jn_arena_drop(&tmp, site);
    }
    /* 若已无残留 pending 域，归还全局段表与空闲栈元数据（与 rt_handle 域末归还对称，保 live_allocs==0） */
    bool has_pending = false;
    for (uint32_t s = 0; s < g_atab.seg_count && !has_pending; s++) {
        jn_arena_entry_t* page = g_atab.segs[s];
        if (page == NULL) continue;
        for (uint32_t i = 0; i < JN_ARENA_SEG_SIZE; i++) {
            uint32_t idx = (s << JN_ARENA_SEG_SHIFT) + i;
            if (idx >= g_atab.next_new_idx) break;
            if (page[i].state == JN_ARENA_STATE_PENDING && page[i].pending != 0u) {
                has_pending = true;
                break;
            }
        }
    }
    if (!has_pending) {
        for (uint32_t s = 0; s < g_atab.seg_count; s++) {
            jn_arena_entry_t* page = g_atab.segs[s];
            if (page != NULL) {
                __jn_free_at(page, (size_t)JN_ARENA_SEG_SIZE * sizeof(jn_arena_entry_t), _Alignof(jn_arena_entry_t), "rt_arena:seg");
                g_atab.segs[s] = NULL;
            }
        }
        if (g_atab.freelist != NULL) {
            __jn_free_at(g_atab.freelist, (size_t)g_atab.free_cap * sizeof(uint32_t), _Alignof(uint32_t), "rt_arena:freelist");
            g_atab.freelist = NULL;
        }
        g_atab.seg_count = 0u;
        g_atab.next_new_idx = 0u;
        g_atab.free_len = 0u;
        g_atab.free_cap = 0u;
    }
}

#ifdef JENNY_RT_TEST_FATAL_TRAP

void __jn_arena_set_caps_for_test(uint32_t gen_cap, uint32_t borrow_cap) {
    g_atab.gen_cap = gen_cap;
    g_atab.borrow_cap = borrow_cap;
}

void __jn_arena_set_entry_owner_for_test(uint32_t idx, uint64_t owner_domain) {
    jn_arena_entry_t* e = atab_get(idx);
    if (e != NULL) e->owner_domain = owner_domain;
}

bool __jn_arena_entry_is_retired_for_test(uint32_t idx) {
    jn_arena_entry_t* e = atab_get(idx);
    return e != NULL && e->state == JN_ARENA_STATE_RETIRED;
}

bool __jn_arena_entry_is_pending_for_test(uint32_t idx) {
    jn_arena_entry_t* e = atab_get(idx);
    return e != NULL && e->state == JN_ARENA_STATE_PENDING && e->pending != 0u;
}

void __jn_arena_table_shutdown_for_test(void) {
    for (uint32_t s = 0; s < g_atab.seg_count; s++) {
        jn_arena_entry_t* page = g_atab.segs[s];
        if (page != NULL) {
            for (uint32_t i = 0; i < JN_ARENA_SEG_SIZE; i++) {
                uint32_t idx = (s << JN_ARENA_SEG_SHIFT) + i;
                if (idx >= g_atab.next_new_idx) break;
                if (page[i].head != NULL) free_arena_chunks(page[i].head);
                if (page[i].pending_head != NULL) free_arena_chunks(page[i].pending_head);
            }
            __jn_free_at(page, (size_t)JN_ARENA_SEG_SIZE * sizeof(jn_arena_entry_t), _Alignof(jn_arena_entry_t), "rt_arena:seg");
            g_atab.segs[s] = NULL;
        }
    }
    if (g_atab.freelist != NULL) {
        __jn_free_at(g_atab.freelist, (size_t)g_atab.free_cap * sizeof(uint32_t), _Alignof(uint32_t), "rt_arena:freelist");
        g_atab.freelist = NULL;
    }
    g_atab.seg_count = 0u;
    g_atab.next_new_idx = 0u;
    g_atab.free_len = 0u;
    g_atab.free_cap = 0u;
    g_atab.owned_head = JN_IDX_NONE;
    g_atab.gen_cap = JN_ARENA_GEN_SATURATED;
    g_atab.borrow_cap = 0xFFFFFFFFu;
}

#endif /* JENNY_RT_TEST_FATAL_TRAP */

#endif /* JENNY_RT_ENABLE_ARENA */
