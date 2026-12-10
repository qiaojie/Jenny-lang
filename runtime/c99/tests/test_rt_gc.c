#include "test_common.h"

#if JENNY_RT_GC_MODE < JN_GC_MODE_RC_ONLY_RELEASE
#error "test_rt_gc.c requires JENNY_RT_GC_MODE >= 1"
#endif

/* ============================================================================
 * 测试用托管对象布局与描述符（覆盖 B1 T01-T20 / B2 GCA / B3 K7-V01..V16）
 * ============================================================================ */

typedef struct gc_node {
    struct gc_node* next;
    struct gc_node* extra;
    int64_t         val;
    int32_t         drop_tag;
    int32_t         fault_on_field; /* 0 = 不故障；1 = 字段0故障；2 = 字段1故障；3 = 字段0与1均故障 */
    bool            has_handle;
    jn_handle_t     owned_handle;
    bool            alloc_gc_in_drop;
    bool            reg_roots_in_drop;
} gc_node_t;

typedef struct gc_outer {
    gc_node_t* child;
    int64_t    tag;
} gc_outer_t;

/* 跨堆原生盒（B2 GCA-07/08/09/10） */
typedef struct native_box {
    gc_node_t* inner_gc;
    struct native_box* nested_box;
} native_box_t;

typedef struct gc_box_holder {
    native_box_t* box;
} gc_box_holder_t;

/* 栈复合根宿主（含双边重复引用 GCA-06） */
typedef struct stack_comp_pair {
    gc_node_t* a;
    gc_node_t* b;
} stack_comp_pair_t;

/* 句柄载荷（含强 gc 形成跨界环 GCA-11/12 & K7） */
typedef struct handle_gc_payload {
    gc_node_t* target;
    int32_t    id;
    int32_t    fault_on_field;
    bool       cascade_drop_handle;
    jn_handle_t cascade_target;
    bool       take_temp_guard;
    jn_handle_t temp_guard_target;
} handle_gc_payload_t;

/* 全局测试观测计数 */
static int g_node_drops = 0;
static int g_field0_drops = 0;
static int g_field1_drops = 0;
static int g_handle_field_drops[8] = { 0 };
static int g_handle_total_drops = 0;
static int g_drop_order[32];
static int g_drop_order_len = 0;
static bool g_bad_trace_omit_extra = false;
static bool g_bad_detach_omit_extra = false;
static bool g_bad_detach_dup_slot = false;

static void reset_test_counters(void) {
    g_node_drops = 0;
    g_field0_drops = 0;
    g_field1_drops = 0;
    memset(g_handle_field_drops, 0, sizeof(g_handle_field_drops));
    g_handle_total_drops = 0;
    g_drop_order_len = 0;
    g_bad_trace_omit_extra = false;
    g_bad_detach_omit_extra = false;
    g_bad_detach_dup_slot = false;
}

static void record_drop_tag(int tag) {
    if (g_drop_order_len < 32) g_drop_order[g_drop_order_len++] = tag;
}

/* 类型表常量下标 */
enum {
    TY_NONE           = 0,
    TY_NODE           = 1, /* 单步 drop_fn */
    TY_NODE_2FIELD    = 2, /* 双字段逐字段 teardown（支撑 B3 K7 / D332 剩余字段续做） */
    TY_OUTER          = 3,
    TY_BOX_HOLDER     = 4,
    TY_STACK_PAIR     = 5,
    TY_HANDLE_PAYLOAD = 6,
    TY_COUNT          = 7
};

/* ---- gc_node 描述符回调 ---- */

static void gc_node_drop_field(void* self, uint32_t field_idx) {
    gc_node_t* n = (gc_node_t*)self;
    if (field_idx == 0u) {
        g_field0_drops++;
        /* 归零路径级联释放强 gc 子边；清扫第 2 遍时 detach_fn 已置 NULL 为空操作 */
        gc_node_t* next = n->next;
        gc_node_t* extra = n->extra;
        n->next = NULL;
        n->extra = NULL;
        if (next != NULL) __jn_gc_release(next, "test:node_f0_next");
        if (extra != NULL) __jn_gc_release(extra, "test:node_f0_extra");
        if (n->alloc_gc_in_drop) {
            /* 清扫期终结器尝试 new gc（验证 in_finalizer 防重入收集，且新分配需立即释放防泄漏） */
            void* tmp = __jn_gc_alloc(0u, sizeof(int64_t), _Alignof(int64_t), "test:alloc_in_drop");
            __jn_gc_release(tmp, "test:alloc_in_drop_rel");
        }
        if (n->has_handle) {
            n->has_handle = false;
            __jn_handle_drop_owner(n->owned_handle, "test:node_drop_handle");
        }
        if (n->fault_on_field == 1 || n->fault_on_field == 3) {
            __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "injected node field 0 fault", "test:node_f0");
        }
    } else if (field_idx == 1u) {
        g_field1_drops++;
        if (n->drop_tag != 0) record_drop_tag(n->drop_tag);
        g_node_drops++;
        if (n->fault_on_field == 2 || n->fault_on_field == 3) {
            __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "injected node field 1 fault", "test:node_f1");
        }
    }
}

static void gc_node_drop(void* self) {
    gc_node_t* n = (gc_node_t*)self;
    gc_node_t* next = n->next;
    gc_node_t* extra = n->extra;
    n->next = NULL;
    n->extra = NULL;
    if (next != NULL) __jn_gc_release(next, "test:node_drop_next");
    if (extra != NULL) __jn_gc_release(extra, "test:node_drop_extra");
    if (n->has_handle) {
        n->has_handle = false;
        __jn_handle_drop_owner(n->owned_handle, "test:node_drop_handle");
    }
    if (n->drop_tag != 0) record_drop_tag(n->drop_tag);
    g_node_drops++;
    if (n->fault_on_field == 1) {
        __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "injected node drop fault", "test:node_drop");
    }
}

static void gc_node_native_teardown(void* self) {
    gc_node_t* n = (gc_node_t*)self;
    if (n->alloc_gc_in_drop) {
        /* R13 §4.2：终结期（含第 5 步域退出清扫）允许 new gc 后立即释放，不触发收集 */
        void* tmp = __jn_gc_alloc(TY_NONE, sizeof(int64_t), _Alignof(int64_t), "test:alloc_in_native_teardown");
        JN_TEST_ASSERT(tmp != NULL);
        __jn_gc_release(tmp, "test:alloc_in_native_teardown_rel");
    }
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    if (n->reg_roots_in_drop) {
        /* R13 §9 #6 / §10 第 4 步：封闭后、关闭前仍允许影子栈与复合根临时登记 */
        gc_node_t* tmp = (gc_node_t*)__jn_gc_alloc(TY_NONE, sizeof(int64_t), _Alignof(int64_t), "test:sealed_root_alloc");
        void* slots[1] = { NULL };
        jn_gc_shadow_frame_t fr;
        __jn_gc_shadow_push(&fr, "sealed_teardown_fn", slots, 1u, "test:sealed_sh_push");
        __jn_gc_shadow_set(&fr, 0u, tmp, "test:sealed_sh_set");
        stack_comp_pair_t sp = { tmp, NULL };
        jn_gc_comp_root_t cr;
        __jn_gc_comp_link(&cr, &sp, TY_STACK_PAIR, JN_GC_HOST_STACK_LOCAL, "sealed_pair", "test:sealed_comp_link");
        __jn_gc_comp_unlink(&cr, "test:sealed_comp_unlink");
        __jn_gc_shadow_set(&fr, 0u, NULL, "test:sealed_sh_clr");
        __jn_gc_shadow_pop(&fr, "test:sealed_sh_pop");
        __jn_gc_release(tmp, "test:sealed_root_rel");
    }
#endif
    if (n->has_handle) {
        n->has_handle = false;
        __jn_handle_drop_owner(n->owned_handle, "test:node_native_handle");
    }
    if (n->drop_tag != 0) record_drop_tag(n->drop_tag);
    g_node_drops++;
}

static void gc_outer_drop(void* self) {
    gc_outer_t* o = (gc_outer_t*)self;
    gc_node_t* c = o->child;
    o->child = NULL;
    if (c != NULL) __jn_gc_release(c, "test:outer_drop_child");
}

static void gc_box_holder_drop(void* self) {
    gc_box_holder_t* h = (gc_box_holder_t*)self;
    native_box_t* b = h->box;
    h->box = NULL;
    while (b != NULL) {
        native_box_t* nb = b->nested_box;
        if (b->inner_gc != NULL) {
            gc_node_t* g = b->inner_gc;
            b->inner_gc = NULL;
            __jn_gc_release(g, "test:box_drop_inner");
        }
        __jn_free_at(b, sizeof(native_box_t), _Alignof(native_box_t), "test:native_box");
        b = nb;
    }
}

static void gc_box_holder_native_teardown(void* self) {
    gc_box_holder_t* h = (gc_box_holder_t*)self;
    native_box_t* b = h->box;
    h->box = NULL;
    while (b != NULL) {
        native_box_t* nb = b->nested_box;
        __jn_free_at(b, sizeof(native_box_t), _Alignof(native_box_t), "test:native_box");
        b = nb;
    }
}

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
static void gc_node_trace(void* self, jn_gc_visit_fn visit) {
    gc_node_t* n = (gc_node_t*)self;
    if (n->next != NULL) visit(n->next);
    if (!g_bad_trace_omit_extra && n->extra != NULL) visit(n->extra);
}

static void gc_node_detach(void* self, jn_gc_detach_slot_fn detach) {
    gc_node_t* n = (gc_node_t*)self;
    if (n->next != NULL) {
        detach((void**)&n->next);
        if (g_bad_detach_dup_slot && n->next != NULL) {
            detach((void**)&n->next);
        }
    }
    if (!g_bad_detach_omit_extra && n->extra != NULL) {
        detach((void**)&n->extra);
    }
}

static void gc_outer_trace(void* self, jn_gc_visit_fn visit) {
    gc_outer_t* o = (gc_outer_t*)self;
    if (o->child != NULL) visit(o->child);
}

static void gc_outer_detach(void* self, jn_gc_detach_slot_fn detach) {
    gc_outer_t* o = (gc_outer_t*)self;
    if (o->child != NULL) detach((void**)&o->child);
}

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static void native_box_trace(void* self, jn_gc_visit_fn visit) {
    native_box_t* b = (native_box_t*)self;
    if (b->inner_gc != NULL) visit(b->inner_gc);
    if (b->nested_box != NULL) __jn_gc_mark_push_custom(b->nested_box, native_box_trace);
}
#endif

static void gc_box_holder_trace(void* self, jn_gc_visit_fn visit) {
    gc_box_holder_t* h = (gc_box_holder_t*)self;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    (void)visit;
    if (h->box != NULL) __jn_gc_mark_push_custom(h->box, native_box_trace);
#else
    native_box_t* b = h->box;
    while (b != NULL) {
        if (b->inner_gc != NULL) visit(b->inner_gc);
        b = b->nested_box;
    }
#endif
}

static void gc_box_holder_detach(void* self, jn_gc_detach_slot_fn detach) {
    gc_box_holder_t* h = (gc_box_holder_t*)self;
    native_box_t* b = h->box;
    while (b != NULL) {
        if (b->inner_gc != NULL) detach((void**)&b->inner_gc);
        b = b->nested_box;
    }
}

static void stack_comp_pair_trace(void* self, jn_gc_visit_fn visit) {
    stack_comp_pair_t* p = (stack_comp_pair_t*)self;
    if (p->a != NULL) visit(p->a);
    if (p->b != NULL) visit(p->b);
}

static void stack_comp_pair_detach(void* self, jn_gc_detach_slot_fn detach) {
    stack_comp_pair_t* p = (stack_comp_pair_t*)self;
    if (p->a != NULL) detach((void**)&p->a);
    if (p->b != NULL) detach((void**)&p->b);
}

static void handle_gc_payload_trace(void* self, jn_gc_visit_fn visit) {
    handle_gc_payload_t* p = (handle_gc_payload_t*)self;
    if (p->target != NULL) visit(p->target);
}

static void handle_gc_payload_detach(void* self, jn_gc_detach_slot_fn detach) {
    handle_gc_payload_t* p = (handle_gc_payload_t*)self;
    if (p->target != NULL) detach((void**)&p->target);
}
#endif

static const jn_gc_type_desc_t g_test_types[TY_COUNT] = {
    /* 0: none */
    {
        .type_name = "Plain",
        .drop_fn = NULL,
        .native_teardown_fn = NULL,
        .teardown_field_count = 0u,
        .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = NULL,
        .detach_fn = NULL,
#endif
    },
    /* 1: Node */
    {
        .type_name = "Node",
        .drop_fn = gc_node_drop,
        .native_teardown_fn = gc_node_native_teardown,
        .teardown_field_count = 0u,
        .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = gc_node_trace,
        .detach_fn = gc_node_detach,
#endif
    },
    /* 2: Node2Field */
    {
        .type_name = "Node2Field",
        .drop_fn = gc_node_drop,
        .native_teardown_fn = NULL,
        .teardown_field_count = 2u,
        .teardown_field_fn = gc_node_drop_field,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = gc_node_trace,
        .detach_fn = gc_node_detach,
#endif
    },
    /* 3: Outer */
    {
        .type_name = "Outer",
        .drop_fn = gc_outer_drop,
        .native_teardown_fn = NULL,
        .teardown_field_count = 0u,
        .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = gc_outer_trace,
        .detach_fn = gc_outer_detach,
#endif
    },
    /* 4: BoxHolder */
    {
        .type_name = "BoxHolder",
        .drop_fn = gc_box_holder_drop,
        .native_teardown_fn = gc_box_holder_native_teardown,
        .teardown_field_count = 0u,
        .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = gc_box_holder_trace,
        .detach_fn = gc_box_holder_detach,
#endif
    },
    /* 5: StackPair */
    {
        .type_name = "StackPair",
        .drop_fn = NULL,
        .native_teardown_fn = NULL,
        .teardown_field_count = 0u,
        .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = stack_comp_pair_trace,
        .detach_fn = stack_comp_pair_detach,
#endif
    },
    /* 6: HandlePayload */
    {
        .type_name = "HandlePayload",
        .drop_fn = NULL,
        .native_teardown_fn = NULL,
        .teardown_field_count = 0u,
        .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
        .trace_fn = handle_gc_payload_trace,
        .detach_fn = handle_gc_payload_detach,
#endif
    },
};

static void reset_all_domains(void) {
    reset_test_counters();
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_arena_table_shutdown_for_test();
    __jn_rt_core_reset_for_test();
    __jn_gc_register_type_table(g_test_types, TY_COUNT);
}

static gc_node_t* alloc_node(uint16_t ty, int64_t val, const char* site) {
    gc_node_t* n = (gc_node_t*)__jn_gc_alloc(ty, sizeof(gc_node_t), _Alignof(gc_node_t), site);
    memset(n, 0, sizeof(gc_node_t));
    n->val = val;
    return n;
}

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
static void handle_payload_drop(void* raw) {
    handle_gc_payload_t* p = (handle_gc_payload_t*)raw;
    g_handle_total_drops++;
    if (p->take_temp_guard) {
        jn_borrow_guard_t g;
        jn_handle_err_t er = __jn_handle_get(&p->temp_guard_target, false, 100u, &g, "test:h_temp_guard");
        if (er == JN_HANDLE_OK) {
            __jn_borrow_guard_drop(&g);
        }
    }
    if (p->cascade_drop_handle) {
        __jn_handle_drop_owner(p->cascade_target, "test:h_cascade");
    }
    if (p->target != NULL) {
        gc_node_t* t = p->target;
        p->target = NULL;
        __jn_gc_release(t, "test:h_drop_gc");
    }
    if (p->fault_on_field == 1) {
        __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "injected handle drop fault", "test:h_drop");
    }
}
#endif

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static void handle_payload_drop_field(void* raw, uint32_t fidx) {
    handle_gc_payload_t* p = (handle_gc_payload_t*)raw;
    if (p->id >= 0 && p->id < 8) g_handle_field_drops[p->id]++;
    if (fidx == 0u) {
        if (p->take_temp_guard) {
            jn_borrow_guard_t g;
            if (__jn_handle_get(&p->temp_guard_target, false, 100u, &g, "test:hf_temp") == JN_HANDLE_OK) {
                __jn_borrow_guard_drop(&g);
            }
        }
        if (p->cascade_drop_handle) {
            __jn_handle_drop_owner(p->cascade_target, "test:hf_cascade");
        }
        if (p->fault_on_field == 1 || p->fault_on_field == 3) {
            __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "handle field 0 fault", "test:hf0");
        }
    } else if (fidx == 1u) {
        g_handle_total_drops++;
        if (p->target != NULL) {
            gc_node_t* t = p->target;
            p->target = NULL;
            __jn_gc_release(t, "test:hf_drop_gc");
        }
        if (p->fault_on_field == 2 || p->fault_on_field == 3) {
            __jn_fault_recoverable(JN_FAULT_BAD_LENGTH, "handle field 1 fault", "test:hf1");
        }
    }
}
#endif

/* ============================================================================
 * 1. 公共核单测（MODE >= 1）：B1 T01-T20 / 深链归零 / D332 / 弱表 / KA-KB / P-40
 * ============================================================================ */

static void test_gc_common_rc_chain_and_overflow(void) {
    reset_all_domains();

    /* B1 T01/T02/T03：分配、复制、释放、过对齐 64B 与 ZST */
    void* zst1 = __jn_gc_alloc(TY_NONE, 0u, 8u, "test:zst1");
    void* zst2 = __jn_gc_alloc(TY_NONE, 0u, 8u, "test:zst2");
    JN_TEST_ASSERT(zst1 != NULL && zst2 != NULL && zst1 != zst2);
    void* aligned64 = __jn_gc_alloc(TY_NONE, 32u, 64u, "test:align64");
    JN_TEST_ASSERT(((uintptr_t)aligned64 % 64u) == 0u);
    __jn_gc_release(zst1, "test:zst1_rel");
    __jn_gc_release(zst2, "test:zst2_rel");
    __jn_gc_release(aligned64, "test:align64_rel");

    /* B1 T01-T04：rc 计数与级联释放 */
    gc_node_t* a = alloc_node(TY_NODE, 10, "test:t01_a");
    gc_node_t* b = alloc_node(TY_NODE, 20, "test:t01_b");
    a->next = b; /* 移交所有权给 a，b.rc == 1 */
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(a), 1u);
    __jn_gc_retain(a, "test:t02_copy");
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(a), 2u);
    __jn_gc_release(a, "test:t02_rel1");
    JN_TEST_ASSERT(__jn_gc_is_alive(a) && __jn_gc_is_alive(b));
    __jn_gc_release(a, "test:t02_rel2");
    JN_TEST_ASSERT(g_node_drops == 2);

    /* B1 T05/T06/T07：RC_MAX 溢出原子撤回 REFCOUNT_OVERFLOW */
    __jn_gc_set_caps_for_test(3u, JN_GC_GEN_DEFAULT_MAX, JN_GC_KB_READ_DEFAULT_MAX);
    gc_node_t* ov = alloc_node(TY_NODE, 99, "test:ov");
    __jn_gc_retain(ov, "test:ov_2");
    __jn_gc_retain(ov, "test:ov_3");
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(ov), 3u);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_REFCOUNT_OVERFLOW, {
        (void)__jn_gc_retain(ov, "test:ov_4");
    });
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(ov), 3u);
    jn_gc_weak_ref_t wov = __jn_gc_weak_create(ov, "test:wov");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_REFCOUNT_OVERFLOW, {
        (void)__jn_gc_weak_upgrade(&wov, "test:wov_up");
    });
    JN_TEST_ASSERT(__jn_gc_weak_is_alive(&wov, "test:wov_live"));
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(ov), 3u);
    __jn_gc_release(ov, "test:ov_r1");
    __jn_gc_release(ov, "test:ov_r2");
    __jn_gc_release(ov, "test:ov_r3");

    /* 10,000 节点深层链式归零（验证非递归侵入式 destroy_queue 零栈溢出；MODE==3 下 head 驻留影子槽守安全点公理） */
    __jn_gc_set_caps_for_test(JN_GC_RC_DEFAULT_MAX, JN_GC_GEN_DEFAULT_MAX, JN_GC_KB_READ_DEFAULT_MAX);
    reset_test_counters();
    gc_node_t* head = NULL;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    void* chain_slots[1] = { NULL };
    jn_gc_shadow_frame_t chain_fr;
    __jn_gc_shadow_push(&chain_fr, "chain10k", chain_slots, 1u, "test:chain10k_sh");
#endif
    for (int i = 0; i < 10000; i++) {
        gc_node_t* cur = alloc_node(TY_NODE, i, "test:chain10k");
        cur->next = head;
        head = cur;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
        __jn_gc_shadow_set(&chain_fr, 0u, head, "test:chain10k_set");
#endif
    }
    __jn_gc_release(head, "test:chain10k_rel");
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    __jn_gc_shadow_set(&chain_fr, 0u, NULL, "test:chain10k_clr");
    __jn_gc_shadow_pop(&chain_fr, "test:chain10k_pop");
#endif
    JN_TEST_ASSERT(g_node_drops == 10000);
    __jn_gc_drain_pending_free();

    /* P-40 v1.1 身份哈希与判等 */
    gc_node_t* h1 = alloc_node(TY_NODE, 1, "test:h1");
    gc_node_t* h2 = alloc_node(TY_NODE, 1, "test:h2");
    JN_TEST_ASSERT(__jn_gc_ref_eq(h1, h1, "test:eq_same"));
    JN_TEST_ASSERT(!__jn_gc_ref_eq(h1, h2, "test:eq_diff"));
    JN_TEST_ASSERT(__jn_gc_ref_eq(NULL, NULL, "test:eq_null"));
    JN_TEST_ASSERT(!__jn_gc_ref_eq(h1, NULL, "test:eq_null2"));
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_hash(NULL, "test:hash_null"), JN_HASH32_NULL);
    uint32_t hh1 = __jn_gc_ref_hash(h1, "test:hash1");
    uint32_t hh1b = __jn_gc_ref_hash(h1, "test:hash1b");
    JN_TEST_ASSERT_EQ_U32(hh1, hh1b);
    __jn_gc_release(h1, "test:h1_rel");
    __jn_gc_release(h2, "test:h2_rel");

    __jn_gc_domain_teardown("test:common_rc_end", NULL);
    __jn_gc_domain_shutdown_for_test();
}

static void test_gc_common_destroy_queue_d332(void) {
    /* (a) 正常期 destroy_queue 首次可恢复故障：完成 cur 剩余字段（field 1）并继续排空队列其余节点，最后上抛首次故障 */
    reset_all_domains();
    gc_node_t* n1 = alloc_node(TY_NODE_2FIELD, 1, "test:d332_n1");
    gc_node_t* n2 = alloc_node(TY_NODE_2FIELD, 2, "test:d332_n2");
    n1->next = n2;
    n1->fault_on_field = 1; /* field 0 抛首次可恢复故障，field 1 与 n2 仍必须完整执行 */
    n1->drop_tag = 11;
    n2->drop_tag = 22;

    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INDEX_OUT_OF_BOUNDS, {
        __jn_gc_release(n1, "test:d332_single_rel");
    });
    /* R13 §4.2 第 1 步确认：n1 的 field 1 必须完成，且 n2 的两个字段也必须全部排空 */
    JN_TEST_ASSERT(g_field0_drops == 2);
    JN_TEST_ASSERT(g_field1_drops == 2);
    JN_TEST_ASSERT(g_node_drops == 2);
    JN_TEST_ASSERT(g_drop_order_len == 2 && g_drop_order[0] == 11 && g_drop_order[1] == 22);
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
    __jn_gc_drain_pending_free();

    /* (b) D332 二次可恢复故障升格致命 FAULT_DURING_TEARDOWN（覆盖撤回变异 M3b） */
    reset_all_domains();
    gc_node_t* d1 = alloc_node(TY_NODE_2FIELD, 1, "test:d332_d1");
    gc_node_t* d2 = alloc_node(TY_NODE_2FIELD, 2, "test:d332_d2");
    d1->next = d2;
    d1->fault_on_field = 1; /* 首次故障 -> 转入拆除态 */
    d2->fault_on_field = 2; /* 排空 d2 时再次可恢复故障 -> 升格致命 FAULT_DURING_TEARDOWN */

    JN_EXPECT_FATAL_FAULT(JN_FAULT_FAULT_DURING_TEARDOWN, {
        __jn_gc_release(d1, "test:d332_double_rel");
    });
    JN_TEST_ASSERT(__jn_current_domain()->last_fault.escalated_from == JN_FAULT_BAD_LENGTH);
    __jn_gc_domain_shutdown_for_test();
}

static void test_gc_common_weak_c15_and_aba(void) {
    /* B1 T08-T12：1:1 复用、归零即时失效、C15 规范化 Eq、ABA 防护与 gen_cap 永久退役 */
    reset_all_domains();
    __jn_gc_set_caps_for_test(JN_GC_RC_DEFAULT_MAX, 2u, JN_GC_KB_READ_DEFAULT_MAX);

    gc_node_t* o1 = alloc_node(TY_NODE, 100, "test:w_o1");
    jn_gc_weak_ref_t w1 = __jn_gc_weak_create(o1, "test:w1");
    jn_gc_weak_ref_t w2 = __jn_gc_weak_create(o1, "test:w2");
    /* 1:1 复用同一表项，不动 rc */
    JN_TEST_ASSERT_EQ_U32(w1.entry_idx, w2.entry_idx);
    JN_TEST_ASSERT_EQ_U32(w1.gen, w2.gen);
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(o1), 1u);
    JN_TEST_ASSERT(__jn_gc_weak_is_alive(&w1, "test:w1_live"));
    JN_TEST_ASSERT(__jn_gc_weak_eq(&w1, &w2, "test:w_eq_live"));

    void* up = __jn_gc_weak_upgrade(&w1, "test:w1_up");
    JN_TEST_ASSERT(up == o1);
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(o1), 2u);
    __jn_gc_release(up, "test:w1_up_rel");

    /* 销毁 o1 -> gen 从 1 推进到 2，此时 gen >= gen_cap(2) 永久退役 */
    __jn_gc_release(o1, "test:w_o1_rel");
    JN_TEST_ASSERT(!__jn_gc_weak_is_alive(&w1, "test:w1_dead"));
    /* C15 观测规范化：w1 槽位写回 JN_GC_WEAK_NULL */
    JN_TEST_ASSERT_EQ_U32(w1.entry_idx, JN_IDX_NONE);
    JN_TEST_ASSERT_EQ_U32(w1.gen, 0u);
    /* 未规范化的失效 w2 与内建 null 判等为 true，并规范化 w2 */
    jn_gc_weak_ref_t wnull = JN_GC_WEAK_NULL;
    JN_TEST_ASSERT(__jn_gc_weak_eq(&w2, &wnull, "test:w2_eq_null"));
    JN_TEST_ASSERT_EQ_U32(w2.entry_idx, JN_IDX_NONE);
    JN_TEST_ASSERT(__jn_gc_weak_upgrade(&w2, "test:w2_up_null") == NULL);

    /* 分配新对象 o2：因项 0 已永久退役，新弱项必须分配到新下标 1 */
    gc_node_t* o2 = alloc_node(TY_NODE, 200, "test:w_o2");
    jn_gc_weak_ref_t w3 = __jn_gc_weak_create(o2, "test:w3");
    JN_TEST_ASSERT(w3.entry_idx != 0u);
    __jn_gc_release(o2, "test:w_o2_rel");

    /* 验证复用的 ABA 防护（gen_cap = 10） */
    __jn_gc_set_caps_for_test(JN_GC_RC_DEFAULT_MAX, 10u, JN_GC_KB_READ_DEFAULT_MAX);
    gc_node_t* o3 = alloc_node(TY_NODE, 300, "test:aba_o3");
    jn_gc_weak_ref_t stale = __jn_gc_weak_create(o3, "test:aba_stale");
    uint32_t old_idx = stale.entry_idx;
    uint32_t old_gen = stale.gen;
    __jn_gc_release(o3, "test:aba_o3_rel");
    gc_node_t* o4 = alloc_node(TY_NODE, 400, "test:aba_o4");
    jn_gc_weak_ref_t fresh = __jn_gc_weak_create(o4, "test:aba_fresh");
    JN_TEST_ASSERT_EQ_U32(fresh.entry_idx, old_idx);
    JN_TEST_ASSERT(fresh.gen == old_gen + 1u);
    JN_TEST_ASSERT(__jn_gc_weak_upgrade(&stale, "test:aba_check") == NULL);
    JN_TEST_ASSERT_EQ_U32(stale.entry_idx, JN_IDX_NONE);
    __jn_gc_release(o4, "test:aba_o4_rel");

    __jn_gc_domain_teardown("test:weak_end", NULL);
    __jn_gc_domain_shutdown_for_test();
}

static void test_gc_common_ka_kb_guards(void) {
    /* B1 T13/T14/T16/T17/T18/T19/T20：KA 引理 W 保活、KB 读共享/写独占/Reserve 升级/冲突回滚 KA/写检查点 */
    reset_all_domains();
    __jn_gc_set_caps_for_test(4u, JN_GC_GEN_DEFAULT_MAX, 2u);

    /* T13：两跳共享路径 outer -> child，进入守卫后别名断边，凭 KA 保活至退出（覆盖撤回变异 M1） */
    gc_outer_t* outer = (gc_outer_t*)__jn_gc_alloc(TY_OUTER, sizeof(gc_outer_t), _Alignof(gc_outer_t), "test:t13_outer");
    memset(outer, 0, sizeof(gc_outer_t));
    gc_node_t* child = alloc_node(TY_NODE, 777, "test:t13_child");
    outer->child = child; /* child.rc == 1 */

    jn_gc_guard_t g_ka = __jn_gc_guard_enter(child, JN_GC_GUARD_READ, "test:t13_enter");
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(child), 2u);
    /* 别名断中间边 */
    outer->child = NULL;
    __jn_gc_release(child, "test:t13_cut");
    /* 凭 KA 仍存活且可读 */
    JN_TEST_ASSERT(__jn_gc_is_alive(child));
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(child), 1u);
    JN_TEST_ASSERT(child->val == 777);
    /* 退出守卫后归零释放 */
    __jn_gc_guard_exit(&g_ka, "test:t13_exit");
    JN_TEST_ASSERT(g_node_drops == 1);
    __jn_gc_release(outer, "test:t13_outer_rel");

    /* T16/T17/T18/T19：双读叠加、KB_READ_MAX 溢出回滚 KA、读写冲突回滚 KA、写检查点（覆盖 M2） */
    gc_node_t* x = alloc_node(TY_NODE, 42, "test:kb_x");
    jn_gc_guard_t r1 = __jn_gc_guard_enter(x, JN_GC_GUARD_READ, "test:kb_r1");
    jn_gc_guard_t r2 = __jn_gc_guard_enter(x, JN_GC_GUARD_READ, "test:kb_r2");
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(x), 3u);

    /* 第 3 次读触顶 KB_READ_MAX=2 -> BORROW_COUNT_OVERFLOW 且回滚 KA */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_BORROW_COUNT_OVERFLOW, {
        (void)__jn_gc_guard_enter(x, JN_GC_GUARD_READ, "test:kb_r3");
    });
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(x), 3u);

    /* 读期间请求写守卫 -> RUNTIME_BORROW_VIOLATION 且回滚 KA */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        (void)__jn_gc_guard_enter(x, JN_GC_GUARD_WRITE, "test:kb_w_fail");
    });
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(x), 3u);

    /* 读期间外部写检查点 E-1 -> RUNTIME_BORROW_VIOLATION（覆盖撤回变异 M2） */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        __jn_gc_write_check(x, "test:kb_write_chk");
    });

    __jn_gc_guard_exit(&r2, "test:kb_r2_exit");
    __jn_gc_guard_exit(&r1, "test:kb_r1_exit");
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(x), 1u);

    /* 无借用时写检查点放行 */
    __jn_gc_write_check(x, "test:kb_write_ok");

    /* Reserve -> Write 升级：唯一预订可升写，存在并发读时升级失败且零脏改写 */
    jn_gc_guard_t res = __jn_gc_guard_enter(x, JN_GC_GUARD_RESERVE, "test:res_enter");
    jn_gc_guard_t r3 = __jn_gc_guard_enter(x, JN_GC_GUARD_READ, "test:res_r3");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        __jn_gc_guard_upgrade(&res, "test:res_up_fail");
    });
    JN_TEST_ASSERT(res.mode == JN_GC_GUARD_RESERVE);
    __jn_gc_guard_exit(&r3, "test:res_r3_exit");
    __jn_gc_guard_upgrade(&res, "test:res_up_ok");
    JN_TEST_ASSERT(res.mode == JN_GC_GUARD_WRITE);
    /* Write 态禁止新读 */
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_RUNTIME_BORROW_VIOLATION, {
        (void)__jn_gc_guard_enter(x, JN_GC_GUARD_READ, "test:w_r_fail");
    });
    __jn_gc_guard_exit(&res, "test:res_exit");

    /* T14：EnterGuard 首步 KA 触顶 RC_MAX=4，报 REFCOUNT_OVERFLOW 且不登记 KB */
    __jn_gc_retain(x, "test:t14_c2");
    __jn_gc_retain(x, "test:t14_c3");
    __jn_gc_retain(x, "test:t14_c4");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_REFCOUNT_OVERFLOW, {
        (void)__jn_gc_guard_enter(x, JN_GC_GUARD_READ, "test:t14_enter");
    });
    /* 确认未残留 KB：写检查点仍可放行 */
    __jn_gc_write_check(x, "test:t14_write_ok");
    __jn_gc_release(x, "test:t14_r1");
    __jn_gc_release(x, "test:t14_r2");
    __jn_gc_release(x, "test:t14_r3");
    __jn_gc_release(x, "test:t14_r4");

    __jn_gc_domain_teardown("test:ka_kb_end", NULL);
    __jn_gc_domain_shutdown_for_test();
}

/* ============================================================================
 * 2. MODE == 3 (CYCLIC) 专项单测：B2 / 两遍清扫 / A13-R 8 场景 / 安全点审计
 * ============================================================================ */

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC

static void test_gc_cyclic_cycles_and_two_pass_sweep(void) {
    reset_all_domains();

    /* (a) 自环 + 互环 + 三元环 + 指向存活对象的跨边界边（GCA-01/02/03/04） */
    gc_node_t* surv = alloc_node(TY_NODE, 999, "test:surv");
    void* shadow_slots[2] = { NULL, NULL };
    jn_gc_shadow_frame_t frame;
    __jn_gc_shadow_push(&frame, "test_cycles", shadow_slots, 2u, "test:sh_push");
    __jn_gc_shadow_set(&frame, 0u, surv, "test:sh_set_surv");

    /* 自环 s -> s */
    gc_node_t* self_n = alloc_node(TY_NODE, 1, "test:self_loop");
    self_n->next = (gc_node_t*)__jn_gc_retain(self_n, "test:self_edge");
    jn_gc_weak_ref_t w_self = __jn_gc_weak_create(self_n, "test:w_self");
    __jn_gc_release(self_n, "test:self_drop_root");

    /* 互环 c1 <-> c2，且 c2 -> surv（拆边必须将 surv.rc 从 2 降为 1） */
    gc_node_t* c1 = alloc_node(TY_NODE, 2, "test:cyc2_a");
    gc_node_t* c2 = alloc_node(TY_NODE, 3, "test:cyc2_b");
    c1->next = (gc_node_t*)__jn_gc_retain(c2, "test:c1_c2");
    c2->next = (gc_node_t*)__jn_gc_retain(c1, "test:c2_c1");
    c2->extra = (gc_node_t*)__jn_gc_retain(surv, "test:c2_surv");
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(surv), 2u);
    __jn_gc_release(c1, "test:c1_drop");
    __jn_gc_release(c2, "test:c2_drop");

    /* 三元环 t1 -> t2 -> t3 -> t1，且 t1 终结器尝试 new gc（验证 in_finalizer 防重入收集） */
    gc_node_t* t1 = alloc_node(TY_NODE_2FIELD, 4, "test:cyc3_1");
    gc_node_t* t2 = alloc_node(TY_NODE, 5, "test:cyc3_2");
    gc_node_t* t3 = alloc_node(TY_NODE, 6, "test:cyc3_3");
    t1->alloc_gc_in_drop = true;
    t1->next = (gc_node_t*)__jn_gc_retain(t2, "test:t1_t2");
    t2->next = (gc_node_t*)__jn_gc_retain(t3, "test:t2_t3");
    t3->next = (gc_node_t*)__jn_gc_retain(t1, "test:t3_t1");
    __jn_gc_release(t1, "test:t1_drop");
    __jn_gc_release(t2, "test:t2_drop");
    __jn_gc_release(t3, "test:t3_drop");

    /* 跨原生盒环（GCA-07/08）：bh -> box1 -> box2 -> bh */
    gc_box_holder_t* bh = (gc_box_holder_t*)__jn_gc_alloc(TY_BOX_HOLDER, sizeof(gc_box_holder_t), _Alignof(gc_box_holder_t), "test:bh");
    native_box_t* b1 = (native_box_t*)__jn_alloc_at(sizeof(native_box_t), _Alignof(native_box_t), "test:native_box");
    native_box_t* b2 = (native_box_t*)__jn_alloc_at(sizeof(native_box_t), _Alignof(native_box_t), "test:native_box");
    b1->inner_gc = NULL;
    b1->nested_box = b2;
    b2->inner_gc = (gc_node_t*)__jn_gc_retain(bh, "test:box_cycle");
    b2->nested_box = NULL;
    bh->box = b1;
    __jn_gc_release(bh, "test:bh_drop");

    jn_gc_collect_result_t cr = __jn_gc_collect_cycles("test:sweep_all");
    JN_TEST_ASSERT_EQ_SIZE(cr.white_count, 7u); /* self + 2 + 3 + bh */
    JN_TEST_ASSERT_EQ_SIZE(cr.collected_count, 7u);
    JN_TEST_ASSERT_EQ_SIZE(cr.marked_count, 1u);
    JN_TEST_ASSERT(__jn_gc_is_alive(surv));
    JN_TEST_ASSERT_EQ_U32(__jn_gc_ref_count(surv), 1u);
    JN_TEST_ASSERT(!__jn_gc_weak_is_alive(&w_self, "test:w_self_dead"));

    /* (b) 10,000 节点强环（验证非递归标记工作栈与两遍清扫零栈溢出；构造期 first 驻留影子槽抵御分配安全点自动收集） */
    reset_test_counters();
    gc_node_t* first = alloc_node(TY_NODE, 0, "test:ring10k_0");
    __jn_gc_shadow_set(&frame, 1u, first, "test:sh_set_first");
    gc_node_t* prev = first;
    for (int i = 1; i < 10000; i++) {
        gc_node_t* cur = alloc_node(TY_NODE, i, "test:ring10k");
        prev->next = cur; /* 移交所有权，cur.rc == 1 */
        prev = cur;
    }
    prev->next = (gc_node_t*)__jn_gc_retain(first, "test:ring10k_close");
    __jn_gc_release(first, "test:ring10k_drop_root");
    __jn_gc_shadow_set(&frame, 1u, NULL, "test:sh_clear_first");

    jn_gc_collect_result_t cr10k = __jn_gc_collect_cycles("test:sweep_10k");
    JN_TEST_ASSERT_EQ_SIZE(cr10k.white_count, 10000u);
    JN_TEST_ASSERT_EQ_SIZE(cr10k.collected_count, 10000u);
    JN_TEST_ASSERT(g_node_drops == 10000);

    /* (c) 跨 HandleTable 复合根环（GCA-11）：运行期不可回收，域退出第 2.1/2.2 步被动解开回收 */
    gc_node_t* hcyc = alloc_node(TY_NODE, 555, "test:hcyc");
    void* hp_raw = NULL;
    jn_handle_t hown = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &hp_raw, "test:hown");
    __jn_handle_set_gc_info(hown, TY_HANDLE_PAYLOAD, "HandlePayload", false);
    handle_gc_payload_t* hp = (handle_gc_payload_t*)hp_raw;
    memset(hp, 0, sizeof(*hp));
    hp->target = (gc_node_t*)__jn_gc_retain(hcyc, "test:hp_gc");
    hcyc->has_handle = true;
    hcyc->owned_handle = hown;
    __jn_gc_release(hcyc, "test:hcyc_drop_root");

    /* 句柄表作为第 5 类复合根保活 hcyc -> 收集白集为 0 */
    jn_gc_collect_result_t cr_h = __jn_gc_collect_cycles("test:sweep_hcyc");
    JN_TEST_ASSERT_EQ_SIZE(cr_h.white_count, 0u);
    JN_TEST_ASSERT(__jn_gc_is_alive(hcyc));

    /* 清理栈根并走域退出：第 2.1 步销毁句柄表后 hcyc 立即归零释放 */
    __jn_gc_release(surv, "test:surv_rel");
    __jn_gc_shadow_set(&frame, 0u, NULL, "test:sh_clear");
    __jn_gc_shadow_pop(&frame, "test:sh_pop");

    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("test:cyclic_end", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(rep.residual_count == 0u);
    JN_TEST_ASSERT(rep.claimed_full_cleanup);
    __jn_gc_domain_shutdown_for_test();
}

static void test_gc_cyclic_a13r_teardown_scenarios(void) {
    /* A13-R2 (K7-V02)：第 2.1 步句柄表 h1 字段 0 首次故障 -> 续做 h1 字段 1 与 h2 -> Drained -> Done */
    reset_all_domains();
    void* p1r = NULL;
    void* p2r = NULL;
    jn_handle_t h1 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &p1r, "test:r2_h1");
    jn_handle_t h2 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &p2r, "test:r2_h2");
    __jn_handle_set_field_dropper(h1, 2u, handle_payload_drop_field);
    __jn_handle_set_field_dropper(h2, 2u, handle_payload_drop_field);
    handle_gc_payload_t* p1 = (handle_gc_payload_t*)p1r;
    handle_gc_payload_t* p2 = (handle_gc_payload_t*)p2r;
    memset(p1, 0, sizeof(*p1));
    memset(p2, 0, sizeof(*p2));
    p1->id = 1;
    p1->fault_on_field = 1; /* field 0 首次故障 */
    p2->id = 2;

    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("test:a13_r2", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(rep.has_first_fault && rep.first_fault_code == JN_FAULT_INDEX_OUT_OF_BOUNDS);
    JN_TEST_ASSERT(!rep.has_fatal);
    JN_TEST_ASSERT(g_handle_field_drops[1] == 2 && g_handle_field_drops[2] == 2);
    JN_TEST_ASSERT(g_handle_total_drops == 2);

    /* A13-R3 (K7-V03)：第 2.2 步封闭前追踪 g1 原生 teardown 首次故障 -> 续做完成 g1 与 g2 并复位 MARKED/in_finalizer */
    reset_all_domains();
    gc_node_t* g1 = alloc_node(TY_NODE_2FIELD, 1, "test:r3_g1");
    gc_node_t* g2 = alloc_node(TY_NODE_2FIELD, 2, "test:r3_g2");
    g1->fault_on_field = 1;
    g1->next = (gc_node_t*)__jn_gc_retain(g2, "test:r3_e1");
    g2->next = (gc_node_t*)__jn_gc_retain(g1, "test:r3_e2");
    __jn_gc_release(g1, "test:r3_rel1");
    __jn_gc_release(g2, "test:r3_rel2");

    __jn_gc_domain_teardown("test:a13_r3", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(rep.step22_ran);
    JN_TEST_ASSERT(rep.has_first_fault && !rep.has_fatal);
    JN_TEST_ASSERT(g_field0_drops == 2 && g_field1_drops == 2 && g_node_drops == 2);
    JN_TEST_ASSERT(rep.residual_count == 0u);

    /* A13-R5 & A13-R9 & A13-R10 (K7-V04 / K7-V10 / K7-V11)：
     * 第 5 步最终清扫（g3<->g4 挂在栈复合根上避开第 2.2 步，第 3 步摘根后由第 5 步回收；
     * 含 g3->g1 指向防御保留句柄存活闭包，验证存活出边精确 rc-- 一次且拆边故障续做不重复 release） */
    reset_all_domains();
    gc_node_t* live_g1 = alloc_node(TY_NODE, 10, "test:r9_live_g1");
    void* rh_raw = NULL;
    jn_handle_t rh = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &rh_raw, "test:r9_rh");
    __jn_handle_set_gc_info(rh, TY_HANDLE_PAYLOAD, "HandlePayload", false);
    handle_gc_payload_t* rhp = (handle_gc_payload_t*)rh_raw;
    memset(rhp, 0, sizeof(*rhp));
    rhp->target = (gc_node_t*)__jn_gc_retain(live_g1, "test:r9_rh_g1"); /* live_g1.rc = 2 */
    __jn_gc_release(live_g1, "test:r9_g1_drop_local"); /* live_g1.rc = 1 */
    jn_borrow_guard_t leak_hg;
    JN_TEST_ASSERT(__jn_handle_get(&rh, false, 100u, &leak_hg, "test:r9_guard") == JN_HANDLE_OK);

    /* g3 <-> g4，且 g3->extra = live_g1（live_g1.rc = 2）；由栈复合根保活到第 3 步摘根，从而落入第 5 步清扫 */
    gc_node_t* g3 = alloc_node(TY_NODE_2FIELD, 30, "test:r5_g3");
    gc_node_t* g4 = alloc_node(TY_NODE_2FIELD, 40, "test:r5_g4");
    g3->next = (gc_node_t*)__jn_gc_retain(g4, "test:r5_e1");
    g3->extra = (gc_node_t*)__jn_gc_retain(live_g1, "test:r5_cross_live"); /* live_g1.rc = 2 */
    g4->next = (gc_node_t*)__jn_gc_retain(g3, "test:r5_e2");
    g3->fault_on_field = 1; /* 第 5 步 teardown 字段 0 首次故障续做（A13-R5） */
    stack_comp_pair_t comp_pair = { g3, NULL };
    jn_gc_comp_root_t comp_node;
    __jn_gc_comp_link(&comp_node, &comp_pair, TY_STACK_PAIR, JN_GC_HOST_STACK_LOCAL, "keep_to_s5", "test:r5_link");
    __jn_gc_release(g3, "test:r5_rel3");
    __jn_gc_release(g4, "test:r5_rel4");

    __jn_gc_domain_teardown("test:a13_r5_r9_r10", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(rep.has_first_fault && !rep.has_fatal);
    /* g3/g4 在第 5 步完整清理，live_g1 因防御保留句柄存活且 rc 精确从 2 降为 1（未重复 release） */
    JN_TEST_ASSERT(g_field0_drops == 2 && g_field1_drops == 2);
    JN_TEST_ASSERT(!__jn_gc_hdr_is_dead_for_test(live_g1));
    JN_TEST_ASSERT_EQ_U32(__jn_gc_hdr_rc_for_test(live_g1), 1u);
    JN_TEST_ASSERT(!rep.claimed_full_cleanup);
    /* 清理测试借用与防御保留句柄 */
    __jn_borrow_guard_drop(&leak_hg);
    __jn_gc_free_residual_obj_for_test(live_g1);
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();

    /* K7-V11：第 5 步拆边中途注入首次故障，验证已清存活出边绝不重复 release */
    reset_all_domains();
    gc_node_t* v11_live = alloc_node(TY_NODE, 11, "test:v11_live");
    void* v11_hr = NULL;
    jn_handle_t v11_h = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &v11_hr, "test:v11_h");
    __jn_handle_set_gc_info(v11_h, TY_HANDLE_PAYLOAD, "HandlePayload", false);
    handle_gc_payload_t* v11_hp = (handle_gc_payload_t*)v11_hr;
    memset(v11_hp, 0, sizeof(*v11_hp));
    v11_hp->target = (gc_node_t*)__jn_gc_retain(v11_live, "test:v11_hl");
    __jn_gc_release(v11_live, "test:v11_live_rel");
    jn_borrow_guard_t v11_g;
    JN_TEST_ASSERT(__jn_handle_get(&v11_h, false, 100u, &v11_g, "test:v11_guard") == JN_HANDLE_OK);

    gc_node_t* v11_a = alloc_node(TY_NODE, 12, "test:v11_a");
    gc_node_t* v11_b = alloc_node(TY_NODE, 13, "test:v11_b");
    v11_a->next = (gc_node_t*)__jn_gc_retain(v11_b, "test:v11_ab");
    v11_a->extra = (gc_node_t*)__jn_gc_retain(v11_live, "test:v11_al"); /* v11_live.rc = 2 */
    v11_b->next = (gc_node_t*)__jn_gc_retain(v11_a, "test:v11_ba");
    stack_comp_pair_t v11_cp = { v11_a, NULL };
    jn_gc_comp_root_t v11_cr;
    __jn_gc_comp_link(&v11_cr, &v11_cp, TY_STACK_PAIR, JN_GC_HOST_STACK_LOCAL, "v11_keep", "test:v11_link");
    __jn_gc_release(v11_a, "test:v11_rel_a");
    __jn_gc_release(v11_b, "test:v11_rel_b");
    __jn_gc_set_detach_fault_inject_for_test(true);

    __jn_gc_domain_teardown("test:k7_v11", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(rep.has_first_fault && !rep.has_fatal);
    JN_TEST_ASSERT_EQ_U32(__jn_gc_hdr_rc_for_test(v11_live), 1u);
    __jn_borrow_guard_drop(&v11_g);
    __jn_gc_free_residual_obj_for_test(v11_live);
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();

    /* A13-R6 (K7-V05 / K7-V06)：跨阶段与同阶段二次可恢复故障升格致命 FAULT_DURING_TEARDOWN（覆盖撤回变异 M3a） */
    reset_all_domains();
    void* f1r = NULL;
    jn_handle_t fh1 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &f1r, "test:r6_h1");
    (void)fh1;
    handle_gc_payload_t* fp1 = (handle_gc_payload_t*)f1r;
    memset(fp1, 0, sizeof(*fp1));
    fp1->fault_on_field = 1; /* 2.1 步首次故障 */
    gc_node_t* fg1 = alloc_node(TY_NODE_2FIELD, 1, "test:r6_g1");
    gc_node_t* fg2 = alloc_node(TY_NODE_2FIELD, 2, "test:r6_g2");
    fg1->fault_on_field = 2; /* 2.2 步再次可恢复故障 -> FAULT_DURING_TEARDOWN */
    fg1->next = (gc_node_t*)__jn_gc_retain(fg2, "test:r6_e1");
    fg2->next = (gc_node_t*)__jn_gc_retain(fg1, "test:r6_e2");
    __jn_gc_release(fg1, "test:r6_rel1");
    __jn_gc_release(fg2, "test:r6_rel2");

    JN_EXPECT_FATAL_FAULT(JN_FAULT_FAULT_DURING_TEARDOWN, {
        __jn_gc_domain_teardown("test:a13_r6_cross", &rep);
    });
    JN_TEST_ASSERT(__jn_current_domain()->last_fault.escalated_from == JN_FAULT_BAD_LENGTH);
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();

    /* K7-V06 同阶段（第 2.2 步）连续二次故障 */
    reset_all_domains();
    gc_node_t* s2a = alloc_node(TY_NODE_2FIELD, 1, "test:v06_a");
    gc_node_t* s2b = alloc_node(TY_NODE_2FIELD, 2, "test:v06_b");
    s2a->fault_on_field = 3; /* field 0 与 field 1 均故障 -> 第二次立升 FAULT_DURING_TEARDOWN */
    s2a->next = (gc_node_t*)__jn_gc_retain(s2b, "test:v06_e1");
    s2b->next = (gc_node_t*)__jn_gc_retain(s2a, "test:v06_e2");
    __jn_gc_release(s2a, "test:v06_r1");
    __jn_gc_release(s2b, "test:v06_r2");
    JN_EXPECT_FATAL_FAULT(JN_FAULT_FAULT_DURING_TEARDOWN, {
        __jn_gc_domain_teardown("test:a13_r6_same", &rep);
    });
    __jn_gc_domain_shutdown_for_test();

    /* A13-R7 (K7-V07/V08/V09/V14)：第 2.1 步级联析构、Deferred 不重复 gen++、Destroying 期临时 guard 归还不析构 */
    reset_all_domains();
    void* k1r = NULL;
    void* k2r = NULL;
    void* k3r = NULL;
    jn_handle_t kh1 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &k1r, "test:r7_h1");
    jn_handle_t kh2 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &k2r, "test:r7_h2");
    (void)kh2;
    jn_handle_t kh3 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &k3r, "test:r7_h3");
    handle_gc_payload_t* kp1 = (handle_gc_payload_t*)k1r;
    handle_gc_payload_t* kp2 = (handle_gc_payload_t*)k2r;
    handle_gc_payload_t* kp3 = (handle_gc_payload_t*)k3r;
    memset(kp1, 0, sizeof(*kp1));
    memset(kp2, 0, sizeof(*kp2));
    memset(kp3, 0, sizeof(*kp3));
    /* h1 钩子中取/还 h3 临时 guard（V14），并级联析构已处理或未处理项（V07/V09） */
    kp1->take_temp_guard = true;
    kp1->temp_guard_target = kh3;
    kp2->cascade_drop_handle = true;
    kp2->cascade_target = kh1; /* 对已释放 h1 级联析构静默忽略 */
    kp2->fault_on_field = 1;
    __jn_gc_domain_teardown("test:a13_r7", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(g_handle_total_drops == 3); /* 每个表项恰好析构 1 次 */

    /* A13-R11 (K7-V12 / K7-V13)：有防御保留句柄且可达/不可达 Arena 时的第 7 步元数据保留分流 */
    reset_all_domains();
    jn_bump_arena_t ar = __jn_arena_new(64, "test:r11_arena");
    jn_arena_ref_t aref = __jn_arena_alloc_obj(&ar, 8u, 8u, "test:r11_aobj");
    void* hr11 = NULL;
    jn_handle_t h11 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &hr11, "test:r11_h");
    memset(hr11, 0, sizeof(handle_gc_payload_t));
    __jn_handle_set_gc_info(h11, TY_HANDLE_PAYLOAD, "HandlePayload", true /* reaches_arena */);
    jn_borrow_guard_t g11;
    JN_TEST_ASSERT(__jn_handle_get(&h11, false, 100u, &g11, "test:r11_g") == JN_HANDLE_OK);
    __jn_gc_domain_teardown("test:a13_r11_retain_arena", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(!rep.claimed_full_cleanup);
    /* 因防御保留句柄可达 arena，第 7 步必须保留 arena 表项仍有效 */
    JN_TEST_ASSERT(__jn_arena_ref_is_live(aref.idx, aref.gen));
    __jn_borrow_guard_drop(&g11);
    __jn_arena_drop(&ar, "test:r11_arena_cleanup");
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_arena_table_shutdown_for_test();

    /* K7-V13：防御保留句柄不可达 arena -> 第 7 步释放 arena 表项 */
    reset_all_domains();
    jn_bump_arena_t ar2 = __jn_arena_new(64, "test:r11_arena2");
    jn_arena_ref_t aref2 = __jn_arena_alloc_obj(&ar2, 8u, 8u, "test:r11_aobj2");
    void* hr13 = NULL;
    jn_handle_t h13 = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &hr13, "test:r13_h");
    memset(hr13, 0, sizeof(handle_gc_payload_t));
    __jn_handle_set_gc_info(h13, TY_HANDLE_PAYLOAD, "HandlePayload", false /* !reaches_arena */);
    jn_borrow_guard_t g13;
    JN_TEST_ASSERT(__jn_handle_get(&h13, false, 100u, &g13, "test:r13_g") == JN_HANDLE_OK);
    __jn_gc_domain_teardown("test:a13_r11_free_arena", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(!__jn_arena_ref_is_live(aref2.idx, aref2.gen));
    __jn_borrow_guard_drop(&g13);
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_arena_table_shutdown_for_test();
}

#if JENNY_RT_AUDIT_GC
static void test_gc_safepoint_four_audits(void) {
    /* 1) 正例：正常环 + 存活对象 -> 四项审计全部 0 违例 */
    reset_all_domains();
    gc_node_t* s = alloc_node(TY_NODE, 1, "test:aud_s");
    gc_node_t* c1 = alloc_node(TY_NODE, 2, "test:aud_c1");
    gc_node_t* c2 = alloc_node(TY_NODE, 3, "test:aud_c2");
    c1->next = (gc_node_t*)__jn_gc_retain(c2, "test:aud_e1");
    c2->next = (gc_node_t*)__jn_gc_retain(c1, "test:aud_e2");
    __jn_gc_release(c1, "test:aud_rel1");
    __jn_gc_release(c2, "test:aud_rel2");

    void* slots[2] = { NULL, NULL };
    jn_gc_shadow_frame_t fr;
    __jn_gc_shadow_push(&fr, "audit_ok", slots, 2u, "test:aud_push");
    __jn_gc_shadow_set(&fr, 0u, s, "test:aud_set_s");

    jn_gc_audit_report_t ar = __jn_gc_safepoint_audit("test:aud_clean");
    JN_TEST_ASSERT(ar.ok);
    JN_TEST_ASSERT_EQ_SIZE(ar.live_count, 3u);
    JN_TEST_ASSERT_EQ_SIZE(ar.marked_count, 1u);
    JN_TEST_ASSERT_EQ_SIZE(ar.unmarked_count, 2u);
    JN_TEST_ASSERT(ar.missed_roots == 0u && ar.dangling_roots == 0u && ar.missed_traces == 0u && ar.missed_detaches == 0u);

    /* 2) 反例 A：漏根（GCA-14：s 未入影子槽导致 internalInDeg(U, s)=0 < rc=1） */
    __jn_gc_shadow_set(&fr, 0u, NULL, "test:aud_omit_root");
    ar = __jn_gc_safepoint_audit("test:aud_missed_root");
    JN_TEST_ASSERT(!ar.ok && ar.missed_roots > 0u);
    JN_TEST_ASSERT(strcmp(ar.first_violation_code, "GC_AUDIT_MISSED_ROOT") == 0);
    __jn_gc_shadow_set(&fr, 0u, s, "test:aud_restore_root");

    /* 3) 反例 B：漏追踪（trace_fn 故意遗漏 extra 字段，detach_fn 含 extra） */
    gc_node_t* leaf = alloc_node(TY_NODE, 4, "test:aud_leaf");
    s->extra = leaf; /* 移交所有权给 s */
    g_bad_trace_omit_extra = true;
    ar = __jn_gc_safepoint_audit("test:aud_missed_trace");
    JN_TEST_ASSERT(!ar.ok && ar.missed_traces > 0u);
    JN_TEST_ASSERT(strcmp(ar.first_violation_code, "GC_AUDIT_MISSED_TRACE") == 0);
    g_bad_trace_omit_extra = false;

    /* 4) 反例 C：漏拆边（detach_fn 遗漏 extra 或重复访问槽位） */
    g_bad_detach_omit_extra = true;
    ar = __jn_gc_safepoint_audit("test:aud_missed_detach_omit");
    JN_TEST_ASSERT(!ar.ok && ar.missed_detaches > 0u);
    JN_TEST_ASSERT(strcmp(ar.first_violation_code, "GC_AUDIT_MISSED_DETACH") == 0);
    g_bad_detach_omit_extra = false;

    s->next = (gc_node_t*)__jn_gc_retain(leaf, "test:aud_dup_next");
    g_bad_detach_dup_slot = true;
    ar = __jn_gc_safepoint_audit("test:aud_missed_detach_dup");
    JN_TEST_ASSERT(!ar.ok && ar.missed_detaches > 0u);
    JN_TEST_ASSERT(strcmp(ar.first_violation_code, "GC_AUDIT_MISSED_DETACH") == 0);
    g_bad_detach_dup_slot = false;

    /* 5) 反例 D：悬根（影子槽残留已 DEAD 的死指针，最高优先级 GC_AUDIT_DANGLING_ROOT） */
    gc_node_t* dead_obj = alloc_node(TY_NODE, 5, "test:aud_dead");
    __jn_gc_shadow_set(&fr, 1u, dead_obj, "test:aud_set_dead");
    __jn_gc_release(dead_obj, "test:aud_kill_dead"); /* dead_obj 置 DEAD 驻留 pending_free，但影子槽 1 未清 NULL */
    ar = __jn_gc_safepoint_audit("test:aud_dangling");
    JN_TEST_ASSERT(!ar.ok && ar.dangling_roots > 0u);
    JN_TEST_ASSERT(strcmp(ar.first_violation_code, "GC_AUDIT_DANGLING_ROOT") == 0);
    __jn_gc_shadow_set(&fr, 1u, NULL, "test:aud_clear_dead");

    __jn_gc_release(s, "test:aud_rel_s");
    __jn_gc_shadow_set(&fr, 0u, NULL, "test:aud_clear_s");
    __jn_gc_shadow_pop(&fr, "test:aud_pop");
    __jn_gc_domain_teardown("test:aud_end", NULL);
    __jn_gc_domain_shutdown_for_test();
}
#endif /* JENNY_RT_AUDIT_GC */

#endif /* JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC */

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
/* 返工锁定：MODE=3 第 5 步（已 sealed 未 closed）终结器内 new gc / shadow_push / comp_link 均放行 */
static void test_gc_cyclic_step5_sealed_alloc_and_roots(void) {
    reset_all_domains();
    gc_node_t* a = alloc_node(TY_NODE, 1, "src/cyclic_s5_sealed.jn:1:1");
    gc_node_t* b = alloc_node(TY_NODE, 2, "src/cyclic_s5_sealed.jn:2:1");
    a->next = (gc_node_t*)__jn_gc_retain(b, "test:cs5_ab");
    b->next = (gc_node_t*)__jn_gc_retain(a, "test:cs5_ba");
    a->alloc_gc_in_drop = true;
    a->reg_roots_in_drop = true;

    /* 用影子栈槽在第 2.2 步保活强环，直至第 3 步摘根、第 4 步 sealed 后在第 5 步触发原生 teardown */
    void* slots[1] = { NULL };
    jn_gc_shadow_frame_t fr;
    __jn_gc_shadow_push(&fr, "hold_until_s5", slots, 1u, "test:cs5_push");
    __jn_gc_shadow_set(&fr, 0u, a, "test:cs5_set");
    __jn_gc_release(a, "test:cs5_rel_a");
    __jn_gc_release(b, "test:cs5_rel_b");

    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("src/cyclic_s5_sealed.jn:10:1", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_PASS);
    JN_TEST_ASSERT(rep.residual_count == 0u);
    JN_TEST_ASSERT(g_node_drops == 2);
    __jn_gc_domain_shutdown_for_test();
}
#endif /* JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC */

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
/* 返工锁定 (b)：MODE=2/3 域退出第 2.1 步首次可恢复故障在 out_report==NULL 时上抛原故障码（不升格 FAULT_DURING_TEARDOWN），返回后 in_teardown==0 */
static void test_gc_domain_teardown_s21_fault_rethrow_null_report(void) {
    reset_all_domains();
    void* hpr = NULL;
    jn_handle_t h = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &hpr, "test:s21_rethrow_h");
    (void)h;
    handle_gc_payload_t* hp = (handle_gc_payload_t*)hpr;
    memset(hp, 0, sizeof(*hp));
    hp->fault_on_field = 1; /* 第 2.1 步句柄析构抛首次可恢复故障 JN_FAULT_INDEX_OUT_OF_BOUNDS */

    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INDEX_OUT_OF_BOUNDS, {
        __jn_gc_domain_teardown("test:s21_rethrow_end", NULL);
    });
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
    JN_TEST_ASSERT(g_handle_total_drops == 1);
    __jn_gc_domain_shutdown_for_test();
}
#endif /* JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG */

/* ============================================================================
 * 3. MODE == 2 (RC_ONLY_DEBUG) 专项单测：非递归 Tarjan SCC & --strict-gc-cycles
 * ============================================================================ */

#if JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
/* 返工锁定 (a)：MODE=2 第 5 步残余强环成员在原生 teardown 中 new gc 后立即释放，域退出正常完成，残留 0，live_allocs==0 */
static void test_gc_rc_only_debug_alloc_in_step5_teardown(void) {
    reset_all_domains();
    gc_node_t* a = alloc_node(TY_NODE, 1, "src/rc_only_s5_alloc.jn:1:1");
    gc_node_t* b = alloc_node(TY_NODE, 2, "src/rc_only_s5_alloc.jn:2:1");
    a->next = (gc_node_t*)__jn_gc_retain(b, "test:rcd_s5_ab");
    b->next = (gc_node_t*)__jn_gc_retain(a, "test:rcd_s5_ba");
    a->alloc_gc_in_drop = true;
    __jn_gc_release(a, "test:rcd_s5_rel_a");
    __jn_gc_release(b, "test:rcd_s5_rel_b");

    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("src/rc_only_s5_alloc.jn:10:1", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(!rep.step22_ran);
    JN_TEST_ASSERT(rep.cycle_leak_detected);
    JN_TEST_ASSERT(rep.cycle_component_count == 1u);
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_PASS);
    JN_TEST_ASSERT(rep.residual_count == 0u);
    JN_TEST_ASSERT(g_node_drops == 2);
    __jn_gc_domain_shutdown_for_test();
#if JENNY_RT_AUDIT_ALLOC
    JN_TEST_ASSERT_EQ_SIZE(__jn_audit_live_allocs(), 0u);
#endif
}
static void test_gc_rc_only_debug_tarjan_scc(void) {
    /* (a) 自环 + 互环 + 10,000 节点强环（验证跳过第 2.2 步、第 5 步非递归 Tarjan SCC 报 GC_CYCLE_LEAK_DETECTED 后拆边清理零泄漏） */
    reset_all_domains();

    /* 自环 */
    gc_node_t* sl = alloc_node(TY_NODE, 1, "src/rc_only.jn:10:1");
    sl->next = (gc_node_t*)__jn_gc_retain(sl, "test:rcd_sl");
    __jn_gc_release(sl, "test:rcd_sl_rel");

    /* 10,000 节点强环 */
    gc_node_t* first = alloc_node(TY_NODE, 0, "src/rc_only.jn:20:1");
    gc_node_t* prev = first;
    for (int i = 1; i < 10000; i++) {
        gc_node_t* cur = alloc_node(TY_NODE, i, "src/rc_only.jn:21:1");
        prev->next = cur;
        prev = cur;
    }
    prev->next = (gc_node_t*)__jn_gc_retain(first, "test:rcd_10k_close");
    __jn_gc_release(first, "test:rcd_10k_rel");

    /* 跨 HandleTable 环在第 2.1 步被动解开，不误报为第 5 步残余环 */
    gc_node_t* hc = alloc_node(TY_NODE, 88, "src/rc_only.jn:30:1");
    void* hpr = NULL;
    jn_handle_t hh = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &hpr, "test:rcd_hh");
    __jn_handle_set_gc_info(hh, TY_HANDLE_PAYLOAD, "HandlePayload", false);
    handle_gc_payload_t* hp = (handle_gc_payload_t*)hpr;
    memset(hp, 0, sizeof(*hp));
    hp->target = (gc_node_t*)__jn_gc_retain(hc, "test:rcd_hp_gc");
    hc->has_handle = true;
    hc->owned_handle = hh;
    __jn_gc_release(hc, "test:rcd_hc_rel");

    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("src/rc_only.jn:40:1", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(!rep.step22_ran); /* K7-M5: rc_only 必须跳过第 2.2 步 */
    JN_TEST_ASSERT(rep.cycle_leak_detected); /* 覆盖撤回变异 M4 */
    JN_TEST_ASSERT(rep.cycle_component_count == 2u); /* 自环 + 10k 环 */
    JN_TEST_ASSERT(__jn_current_domain()->last_minor_code == JN_FAULT_GC_CYCLE_LEAK_DETECTED);
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_PASS);
    JN_TEST_ASSERT(rep.residual_count == 0u);
    JN_TEST_ASSERT(g_node_drops == 10002); /* 全部拆边清理完成，零泄漏 */

    /* (b) --strict-gc-cycles 延迟拦截：先完整拆边清理并归还内存（live_allocs==0），再拦截失败且 in_teardown==0 */
    reset_all_domains();
    __jn_current_domain()->strict_gc_cycles = true;
    gc_node_t* s1 = alloc_node(TY_NODE, 1, "src/strict.jn:5:1");
    gc_node_t* s2 = alloc_node(TY_NODE, 2, "src/strict.jn:6:1");
    s1->next = (gc_node_t*)__jn_gc_retain(s2, "test:st_e1");
    s2->next = (gc_node_t*)__jn_gc_retain(s1, "test:st_e2");
    __jn_gc_release(s1, "test:st_r1");
    __jn_gc_release(s2, "test:st_r2");

    /* 带 out_report 时返回 outcome == FAIL 且零泄漏 */
    __jn_gc_domain_teardown("src/strict.jn:10:1", &rep);
    JN_TEST_ASSERT(rep.cycle_leak_detected);
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_FAIL);
    JN_TEST_ASSERT(rep.residual_count == 0u);
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);

    /* 不带 out_report（NULL）时，全部清理完毕后触发可恢复 GC_CYCLE_LEAK_DETECTED 拦截（非 FAULT_DURING_TEARDOWN） */
    reset_all_domains();
    __jn_current_domain()->strict_gc_cycles = true;
    gc_node_t* k1 = alloc_node(TY_NODE, 1, "src/strict.jn:15:1");
    k1->next = (gc_node_t*)__jn_gc_retain(k1, "test:st_k1");
    __jn_gc_release(k1, "test:st_k1_r");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_GC_CYCLE_LEAK_DETECTED, {
        __jn_gc_domain_teardown("src/strict.jn:20:1", NULL);
    });
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);

    __jn_gc_domain_shutdown_for_test();
}
#endif

/* ============================================================================
 * 4. MODE == 1 (RC_ONLY_RELEASE) 专项单测：K7-V16 第 5 步空操作 + _for_test 清理
 * ============================================================================ */

#if JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_RELEASE
static void test_gc_rc_only_release_noop_and_cleanup(void) {
    reset_all_domains();
    /* 残余强环按 A10 受控例外永不析构，claimed_full_cleanup == false */
    gc_node_t* a = alloc_node(TY_NODE, 1, "src/rel.jn:1:1");
    gc_node_t* b = alloc_node(TY_NODE, 2, "src/rel.jn:2:1");
    a->next = (gc_node_t*)__jn_gc_retain(b, "test:rel_ab");
    b->next = (gc_node_t*)__jn_gc_retain(a, "test:rel_ba");
    __jn_gc_release(a, "test:rel_drop_a");
    __jn_gc_release(b, "test:rel_drop_b");

    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("src/rel.jn:10:1", &rep);
    JN_TEST_ASSERT(rep.terminal_phase == JN_GC_TD_DONE);
    JN_TEST_ASSERT(!rep.step22_ran);
    JN_TEST_ASSERT(!rep.cycle_leak_detected);
    JN_TEST_ASSERT(rep.residual_count == 2u);
    JN_TEST_ASSERT(!rep.claimed_full_cleanup);
    JN_TEST_ASSERT(g_node_drops == 0);

    /* 核对补充：MODE=1 残余环由测试自身持有指针经 _for_test 专用钩子物理释放，维持全套 live_allocs==0 */
    __jn_gc_free_residual_obj_for_test(a);
    __jn_gc_free_residual_obj_for_test(b);
    __jn_gc_domain_shutdown_for_test();
}
#endif

/* ============================================================================
 * 5. 黄金事件流 13 类全覆盖发射（供 E48 喂入 compiler/runtime/golden_stream.ts 校验）
 * ============================================================================ */

#if JENNY_RT_GOLDEN_STREAM
static int emit_golden_stream_scenario(void) {
    reset_all_domains();
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    __jn_golden_begin("c99_rt_gc_cyclic_all13", "cyclic");

    /* 覆盖 JSON 特殊字符转义（引号、反斜杠、换行、制表符）与零裸地址 */
    gc_node_t* root = alloc_node(TY_NODE, 1, "src/demo\"esc\\path.jn:10:1");
    gc_node_t* cyc1 = alloc_node(TY_NODE, 2, "src/demo.jn:11:1");
    gc_node_t* cyc2 = alloc_node(TY_NODE, 3, "src/demo.jn:12:1");

    void* sh_slots[2] = { NULL, NULL };
    jn_gc_shadow_frame_t frame;
    __jn_gc_shadow_push(&frame, "main_golden", sh_slots, 2u, "src/demo.jn:1:1");
    __jn_gc_shadow_set(&frame, 0u, root, "src/demo.jn:10:1");

    stack_comp_pair_t sp = { root, NULL };
    jn_gc_comp_root_t cr;
    __jn_gc_comp_link(&cr, &sp, TY_STACK_PAIR, JN_GC_HOST_STACK_LOCAL, "pair_root", "src/demo.jn:13:1");

    /* weak create / upgrade ok / invalidate / upgrade fail */
    jn_gc_weak_ref_t w = __jn_gc_weak_create(root, "src/demo.jn:14:1");
    void* up = __jn_gc_weak_upgrade(&w, "src/demo.jn:15:1");
    __jn_gc_release(up, "src/demo.jn:16:1");

    /* guard enter(Reserve) / upgrade(Write) / exit */
    jn_gc_guard_t gd = __jn_gc_guard_enter(root, JN_GC_GUARD_RESERVE, "src/demo.jn:17:1");
    __jn_gc_guard_upgrade(&gd, "src/demo.jn:18:1");
    __jn_gc_guard_exit(&gd, "src/demo.jn:19:1");

    /* 构造不可达环 cyc1 <-> cyc2 并连向 root */
    cyc1->next = (gc_node_t*)__jn_gc_retain(cyc2, "src/demo.jn:20:1");
    cyc2->next = (gc_node_t*)__jn_gc_retain(cyc1, "src/demo.jn:21:1");
    cyc2->extra = (gc_node_t*)__jn_gc_retain(root, "src/demo.jn:22:1");
    __jn_gc_release(cyc1, "src/demo.jn:23:1");
    __jn_gc_release(cyc2, "src/demo.jn:24:1");

#if JENNY_RT_AUDIT_GC
    /* 发射 gc_safepoint_audit */
    (void)__jn_gc_safepoint_audit("src/demo.jn:25:1");
#endif

    /* 发射 gc_sweep(begin/detach/end) + gc_dead(sweep) + drop_event */
    (void)__jn_gc_collect_cycles("src/demo.jn:26:1");

    /* 发射 handle drop_event 与 diag_event(minor) */
    void* hr = NULL;
    jn_handle_t h = __jn_handle_new(sizeof(handle_gc_payload_t), _Alignof(handle_gc_payload_t), 100u, handle_payload_drop, &hr, "src/demo.jn:27:1");
    memset(hr, 0, sizeof(handle_gc_payload_t));
    jn_borrow_guard_t hg;
    if (__jn_handle_get(&h, false, 100u, &hg, "src/demo.jn:28:1") == JN_HANDLE_OK) {
        __jn_handle_drop_owner(h, "src/demo.jn:29:1"); /* 触发 diag_event(minor, HANDLE_DESTROY_WITH_LIVE_GUARD) */
        __jn_borrow_guard_drop(&hg);                  /* 延迟析构触发 handle drop_event */
    }

    /* 释放 root 触发 gc_dead(rc_zero) + weak invalidate + upgrade(ok=false) */
    __jn_gc_comp_unlink(&cr, "src/demo.jn:30:1");
    __jn_gc_release(root, "src/demo.jn:31:1");
    (void)__jn_gc_weak_upgrade(&w, "src/demo.jn:32:1");
    __jn_gc_shadow_set(&frame, 0u, NULL, "src/demo.jn:33:1");
    __jn_gc_shadow_pop(&frame, "src/demo.jn:34:1");

    /* 发射 domain_end */
    __jn_gc_domain_teardown("src/demo.jn:35:1", NULL);
    __jn_golden_end();
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
#elif JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
    __jn_golden_begin("c99_rt_gc_rc_only_debug", "rc_only");
    gc_node_t* c1 = alloc_node(TY_NODE, 1, "src/rc_only_golden.jn:10:1");
    gc_node_t* c2 = alloc_node(TY_NODE, 2, "src/rc_only_golden.jn:11:1");
    c1->next = (gc_node_t*)__jn_gc_retain(c2, "src/rc_only_golden.jn:12:1");
    c2->next = (gc_node_t*)__jn_gc_retain(c1, "src/rc_only_golden.jn:13:1");
    __jn_gc_release(c1, "src/rc_only_golden.jn:14:1");
    __jn_gc_release(c2, "src/rc_only_golden.jn:15:1");
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("src/rc_only_golden.jn:16:1", &rep);
    __jn_golden_end();
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
#else
    __jn_golden_begin("c99_rt_gc_rc_only_release", "rc_only");
    gc_node_t* n = alloc_node(TY_NODE, 1, "src/rel_golden.jn:1:1");
    __jn_gc_release(n, "src/rel_golden.jn:2:1");
    __jn_gc_domain_teardown("src/rel_golden.jn:3:1", NULL);
    __jn_golden_end();
    __jn_gc_domain_shutdown_for_test();
#endif
#if JENNY_RT_AUDIT_ALLOC
    if (__jn_audit_live_allocs() != 0u) {
        __jn_audit_dump_leaks();
        return 1;
    }
#endif
    return 0;
}
#endif

static void test_gc_domain_reopen_protocol(void) {
    __jn_rt_core_reset_for_test();
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_gc_register_type_table(g_test_types, (uint32_t)(sizeof(g_test_types) / sizeof(g_test_types[0])));

    /* 未 closed 直接 reopen 必须触发 fatal */
    JN_EXPECT_FATAL_FAULT(JN_FAULT_CONTRACT_VIOLATION, {
        __jn_gc_domain_reopen("reopen_gc.jn:1:1");
    });

    /* 第一轮分配 -> 拆除 -> reopen -> 第二轮分配 -> 再拆除 */
    gc_node_t* n1 = alloc_node(TY_NODE, 11, "reopen_gc.jn:2:1");
    __jn_gc_release(n1, "reopen_gc.jn:3:1");
    jn_gc_domain_end_report_t rep1;
    __jn_gc_domain_teardown("reopen_gc.jn:4:1", &rep1);
    JN_TEST_ASSERT(rep1.outcome == JN_GOLDEN_OUTCOME_PASS);

    __jn_gc_domain_reopen("reopen_gc.jn:5:1");
    __jn_handle_table_reopen("reopen_gc.jn:5:2");
    __jn_domain_reset_for_next_test(false, false);

    gc_node_t* n2 = alloc_node(TY_NODE, 22, "reopen_gc.jn:6:1");
    JN_TEST_ASSERT(n2->val == 22);
    __jn_gc_release(n2, "reopen_gc.jn:7:1");
    jn_gc_domain_end_report_t rep2;
    __jn_gc_domain_teardown("reopen_gc.jn:8:1", &rep2);
    JN_TEST_ASSERT(rep2.outcome == JN_GOLDEN_OUTCOME_PASS);
    JN_TEST_ASSERT(rep2.residual_count == 0u);

    __jn_gc_domain_reopen("reopen_gc.jn:9:1");
    __jn_handle_table_reopen("reopen_gc.jn:9:2");
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_rt_core_reset_for_test();
}

int main(int argc, char** argv) {
#if JENNY_RT_GOLDEN_STREAM
    if (argc >= 2 && strcmp(argv[1], "--emit-golden") == 0) {
        return emit_golden_stream_scenario();
    }
#else
    (void)argc;
    (void)argv;
#endif

    JN_RUN_TEST(test_gc_common_rc_chain_and_overflow);
    JN_RUN_TEST(test_gc_common_destroy_queue_d332);
    JN_RUN_TEST(test_gc_common_weak_c15_and_aba);
    JN_RUN_TEST(test_gc_common_ka_kb_guards);
    JN_RUN_TEST(test_gc_domain_reopen_protocol);

#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    JN_RUN_TEST(test_gc_cyclic_cycles_and_two_pass_sweep);
    JN_RUN_TEST(test_gc_cyclic_a13r_teardown_scenarios);
    JN_RUN_TEST(test_gc_cyclic_step5_sealed_alloc_and_roots);
    JN_RUN_TEST(test_gc_domain_teardown_s21_fault_rethrow_null_report);
#  if JENNY_RT_AUDIT_GC
    JN_RUN_TEST(test_gc_safepoint_four_audits);
#  endif
#elif JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
    JN_RUN_TEST(test_gc_rc_only_debug_tarjan_scc);
    JN_RUN_TEST(test_gc_rc_only_debug_alloc_in_step5_teardown);
    JN_RUN_TEST(test_gc_domain_teardown_s21_fault_rethrow_null_report);
#elif JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_RELEASE
    JN_RUN_TEST(test_gc_rc_only_release_noop_and_cleanup);
#endif

    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_arena_table_shutdown_for_test();
    __jn_lit_pool_shutdown_for_test();
    return jn_test_finish("test_rt_gc");
}
