/* ============================================================================
 * C99-1b 留出探针（claude-acceptance，2026-12-07）
 * T-20261207-c99-1b-rt-gc：RT-08 双模式 GC 引擎与 rt_golden 黄金事件流
 *
 * 实施方未公开的独立对抗格（与 runtime/c99/tests/test_rt_gc.c 不共享类型表 / 夹具）：
 *   H01 20 万节点深链归零（小栈 256 KiB 下验证 destroy_queue 非递归）           MODE 1/2/3
 *   H02 20 万节点强环收集 + 20 万节点根可达线性链标记（小栈，显式工作栈）       MODE 3
 *   H03 20 万节点强环 + 2 环挂 20 万下游链于域退出第 5 步 Tarjan（小栈）         MODE 2
 *   H04 清扫期终结器 new gc：运行期收集（未封闭）与域退出第 5 步（已封闭）       MODE 2/3
 *   H05 清扫期 1 次故障续做 / 2 次故障升格 FAULT_DURING_TEARDOWN                 MODE 3
 *   H06 弱引用 C15：null vs 失效、失效 vs 失效、失效 vs 存活                     MODE 1/2/3
 *   H07 HandleTable 持强 gc 跨界环：运行期保活 + 域退出零残留零环报              MODE 2/3
 *   H10 域退出首次故障续做后 out_report==NULL 上抛原故障、in_teardown 复位   MODE 2/3
 *   H08 黄金流转义（引号 / 反斜杠 / 控制字符 / 中文）逐字节对 golden_stream.ts   MODE 3（--emit-golden）
 * 构建：见同目录 run_probes.sh
 * ============================================================================ */
#include "test_common.h"

#if JENNY_RT_GC_MODE < JN_GC_MODE_RC_ONLY_RELEASE
#error "h_gc_holdout.c requires JENNY_RT_GC_MODE >= 1"
#endif

typedef struct hn {
    struct hn* next;
    struct hn* other;
    int32_t    fault_mode;   /* 0 无；1 teardown 抛可恢复故障 */
    bool       alloc_in_fin; /* teardown 中 new gc 再立即释放 */
    bool       has_handle;
    jn_handle_t handle;
} hn_t;

typedef struct hp {
    hn_t* target;
} hp_t;

static long g_drops = 0;
static long g_fin_allocs = 0;

static void hn_teardown_common(hn_t* n) {
    if (n->alloc_in_fin) {
        void* tmp = __jn_gc_alloc(0u, 16u, 8u, "probe:fin_alloc");
        g_fin_allocs++;
        __jn_gc_release(tmp, "probe:fin_alloc_rel");
    }
    if (n->has_handle) {
        n->has_handle = false;
        __jn_handle_drop_owner(n->handle, "probe:hn_drop_handle");
    }
    g_drops++;
    if (n->fault_mode == 1) {
        __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "probe injected teardown fault", "probe:hn_fault");
    }
}

/* rc 归零路径：级联释放强边 */
static void hn_drop(void* self) {
    hn_t* n = (hn_t*)self;
    hn_t* a = n->next;
    hn_t* b = n->other;
    n->next = NULL;
    n->other = NULL;
    if (a != NULL) __jn_gc_release(a, "probe:hn_drop_next");
    if (b != NULL) __jn_gc_release(b, "probe:hn_drop_other");
    hn_teardown_common(n);
}

/* 清扫路径：强槽已被 detach 清零，只做原生 teardown */
static void hn_native(void* self) {
    hn_teardown_common((hn_t*)self);
}

#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
static void hn_trace(void* self, jn_gc_visit_fn visit) {
    hn_t* n = (hn_t*)self;
    if (n->next != NULL) visit(n->next);
    if (n->other != NULL) visit(n->other);
}
static void hn_detach(void* self, jn_gc_detach_slot_fn detach) {
    hn_t* n = (hn_t*)self;
    if (n->next != NULL) detach((void**)&n->next);
    if (n->other != NULL) detach((void**)&n->other);
}
static void hp_trace(void* self, jn_gc_visit_fn visit) {
    hp_t* p = (hp_t*)self;
    if (p->target != NULL) visit(p->target);
}
static void hp_detach(void* self, jn_gc_detach_slot_fn detach) {
    hp_t* p = (hp_t*)self;
    if (p->target != NULL) detach((void**)&p->target);
}
#endif

static void hp_drop(void* raw) {
    hp_t* p = (hp_t*)raw;
    hn_t* t = p->target;
    p->target = NULL;
    if (t != NULL) __jn_gc_release(t, "probe:hp_drop_gc");
}

enum { PT_NONE = 0, PT_NODE = 1, PT_HPAY = 2, PT_COUNT = 3 };

static const jn_gc_type_desc_t g_probe_types[PT_COUNT] = {
    { .type_name = "PPlain", .drop_fn = NULL, .native_teardown_fn = NULL, .teardown_field_count = 0u, .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
      .trace_fn = NULL, .detach_fn = NULL,
#endif
    },
    { .type_name = "PNode", .drop_fn = hn_drop, .native_teardown_fn = hn_native, .teardown_field_count = 0u, .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
      .trace_fn = hn_trace, .detach_fn = hn_detach,
#endif
    },
    { .type_name = "PHandlePayload", .drop_fn = NULL, .native_teardown_fn = NULL, .teardown_field_count = 0u, .teardown_field_fn = NULL,
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
      .trace_fn = hp_trace, .detach_fn = hp_detach,
#endif
    },
};

static void probe_reset(void) {
    g_drops = 0;
    g_fin_allocs = 0;
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_arena_table_shutdown_for_test();
    __jn_rt_core_reset_for_test();
    __jn_gc_register_type_table(g_probe_types, PT_COUNT);
}

static hn_t* pnode(const char* site) {
    hn_t* n = (hn_t*)__jn_gc_alloc(PT_NODE, sizeof(hn_t), _Alignof(hn_t), site);
    memset(n, 0, sizeof(*n));
    return n;
}

#define BIG_N 200000

/* ---------------------------------------------------------------- H01 */
static void h01_deep_chain_release(void) {
    probe_reset();
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    void* slots[1] = { NULL };
    jn_gc_shadow_frame_t fr;
    __jn_gc_shadow_push(&fr, "h01", slots, 1u, "probe:h01_push");
#endif
    hn_t* head = NULL;
    for (int i = 0; i < BIG_N; i++) {
        hn_t* c = pnode("probe:h01_node");
        c->next = head;
        head = c;
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
        __jn_gc_shadow_set(&fr, 0u, head, "probe:h01_set");
#endif
    }
    __jn_gc_release(head, "probe:h01_rel");
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    __jn_gc_shadow_set(&fr, 0u, NULL, "probe:h01_clr");
    __jn_gc_shadow_pop(&fr, "probe:h01_pop");
#endif
    JN_TEST_ASSERT(g_drops == BIG_N);
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h01_end", &rep);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
    JN_TEST_ASSERT(rep.claimed_full_cleanup);
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_PASS);
}

/* ---------------------------------------------------------------- H02 */
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static void h02_big_ring_and_deep_mark(void) {
    probe_reset();
    void* slots[2] = { NULL, NULL };
    jn_gc_shadow_frame_t fr;
    __jn_gc_shadow_push(&fr, "h02", slots, 2u, "probe:h02_push");

    /* 20 万节点根可达线性链：标记深度 20 万，必须走显式工作栈 */
    hn_t* lhead = pnode("probe:h02_lin");
    __jn_gc_shadow_set(&fr, 0u, lhead, "probe:h02_set_lin");
    hn_t* lp = lhead;
    for (int i = 1; i < BIG_N; i++) {
        hn_t* c = pnode("probe:h02_lin");
        lp->next = c;
        lp = c;
    }
    /* 20 万节点强环 */
    hn_t* first = pnode("probe:h02_ring");
    __jn_gc_shadow_set(&fr, 1u, first, "probe:h02_set_ring");
    hn_t* prev = first;
    for (int i = 1; i < BIG_N; i++) {
        hn_t* c = pnode("probe:h02_ring");
        prev->next = c;
        prev = c;
    }
    prev->next = (hn_t*)__jn_gc_retain(first, "probe:h02_close");
    __jn_gc_release(first, "probe:h02_drop_root");
    __jn_gc_shadow_set(&fr, 1u, NULL, "probe:h02_clr_ring");

    long before = g_drops;
    jn_gc_collect_result_t cr = __jn_gc_collect_cycles("probe:h02_collect");
    JN_TEST_ASSERT_EQ_SIZE(cr.white_count, (size_t)BIG_N);
    JN_TEST_ASSERT_EQ_SIZE(cr.collected_count, (size_t)BIG_N);
    JN_TEST_ASSERT_EQ_SIZE(cr.marked_count, (size_t)BIG_N); /* 线性链全部存活 */
    JN_TEST_ASSERT(g_drops - before == BIG_N);
    JN_TEST_ASSERT(__jn_gc_is_alive(lhead) && __jn_gc_is_alive(lp));

    __jn_gc_release(lhead, "probe:h02_lin_rel");
    __jn_gc_shadow_set(&fr, 0u, NULL, "probe:h02_clr_lin");
    __jn_gc_shadow_pop(&fr, "probe:h02_pop");
    JN_TEST_ASSERT(g_drops == 2L * BIG_N);
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h02_end", &rep);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_PASS);
}
#endif

/* ---------------------------------------------------------------- H03 */
#if JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
static void h03_big_ring_tarjan(void) {
    probe_reset();
    /* 20 万节点强环 */
    hn_t* first = pnode("probe:h03_ring");
    hn_t* prev = first;
    for (int i = 1; i < BIG_N; i++) {
        hn_t* c = pnode("probe:h03_ring_n");
        prev->next = c;
        prev = c;
    }
    prev->next = (hn_t*)__jn_gc_retain(first, "probe:h03_close");
    __jn_gc_release(first, "probe:h03_drop_root");

    /* 2 环 a<->b，下游挂 20 万节点非环链 */
    hn_t* a = pnode("probe:h03_a");
    hn_t* b = pnode("probe:h03_b");
    a->next = (hn_t*)__jn_gc_retain(b, "probe:h03_ab");
    b->next = (hn_t*)__jn_gc_retain(a, "probe:h03_ba");
    hn_t* dprev = NULL;
    hn_t* dhead = NULL;
    for (int i = 0; i < BIG_N; i++) {
        hn_t* c = pnode("probe:h03_down");
        if (dprev == NULL) dhead = c; else dprev->next = c;
        dprev = c;
    }
    a->other = dhead;
    __jn_gc_release(a, "probe:h03_a_drop");
    __jn_gc_release(b, "probe:h03_b_drop");

    JN_TEST_ASSERT(g_drops == 0);
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h03_end", &rep);
    JN_TEST_ASSERT(rep.cycle_leak_detected);
    JN_TEST_ASSERT_EQ_SIZE(rep.cycle_component_count, 2u);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
    JN_TEST_ASSERT(!rep.step22_ran);
    JN_TEST_ASSERT(g_drops == 2L * BIG_N + 2L);
    JN_TEST_ASSERT(__jn_current_domain()->last_minor_code == JN_FAULT_GC_CYCLE_LEAK_DETECTED);
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
}
#endif

/* ---------------------------------------------------------------- H04 */
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static void h04a_fin_alloc_runtime_collect(void) {
    probe_reset();
    hn_t* x = pnode("probe:h04_x");
    hn_t* y = pnode("probe:h04_y");
    x->alloc_in_fin = true;
    x->next = (hn_t*)__jn_gc_retain(y, "probe:h04_xy");
    y->next = (hn_t*)__jn_gc_retain(x, "probe:h04_yx");
    __jn_gc_release(x, "probe:h04_x_drop");
    __jn_gc_release(y, "probe:h04_y_drop");
    jn_gc_collect_result_t cr = __jn_gc_collect_cycles("probe:h04_collect");
    JN_TEST_ASSERT_EQ_SIZE(cr.collected_count, 2u);
    JN_TEST_ASSERT(g_fin_allocs == 1);
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h04_end", &rep);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
}
#endif

#if JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
/* R13 §6 / §9 第 6 条：终结期用户钩子允许分配（只是不重入触发收集）；
 * R13 §10 第 4 步封闭清单只列句柄 / @tls / FiberLocal，未禁止 gc 分配；
 * jrt gcAlloc 只拒 closed 不拒 sealed。此格在 MODE=2 第 5 步（已封闭）触发终结期 new gc。 */
static void h04b_fin_alloc_step5_sealed(void) {
    probe_reset();
    hn_t* x = pnode("probe:h04b_x");
    hn_t* y = pnode("probe:h04b_y");
    x->alloc_in_fin = true;
    x->next = (hn_t*)__jn_gc_retain(y, "probe:h04b_xy");
    y->next = (hn_t*)__jn_gc_retain(x, "probe:h04b_yx");
    __jn_gc_release(x, "probe:h04b_x_drop");
    __jn_gc_release(y, "probe:h04b_y_drop");
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h04b_end", &rep);
    JN_TEST_ASSERT(g_fin_allocs == 1);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
}
#endif

/* ---------------------------------------------------------------- H05 */
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static void h05a_sweep_single_fault_continues(void) {
    probe_reset();
    hn_t* x = pnode("probe:h05_x");
    hn_t* y = pnode("probe:h05_y");
    hn_t* z = pnode("probe:h05_z");
    x->fault_mode = 1;
    x->next = (hn_t*)__jn_gc_retain(y, "probe:h05_xy");
    y->next = (hn_t*)__jn_gc_retain(z, "probe:h05_yz");
    z->next = (hn_t*)__jn_gc_retain(x, "probe:h05_zx");
    __jn_gc_release(x, "probe:h05_x_drop");
    __jn_gc_release(y, "probe:h05_y_drop");
    __jn_gc_release(z, "probe:h05_z_drop");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INDEX_OUT_OF_BOUNDS, {
        (void)__jn_gc_collect_cycles("probe:h05_collect");
    });
    /* 首次故障后续做：三个白对象全部完成原生 teardown 并提交 */
    JN_TEST_ASSERT(g_drops == 3);
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h05_end", &rep);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
}

static void h05b_sweep_double_fault_escalates(void) {
    probe_reset();
    hn_t* x = pnode("probe:h05b_x");
    hn_t* y = pnode("probe:h05b_y");
    x->fault_mode = 1;
    y->fault_mode = 1;
    x->next = (hn_t*)__jn_gc_retain(y, "probe:h05b_xy");
    y->next = (hn_t*)__jn_gc_retain(x, "probe:h05b_yx");
    __jn_gc_release(x, "probe:h05b_x_drop");
    __jn_gc_release(y, "probe:h05b_y_drop");
    JN_EXPECT_FATAL_FAULT(JN_FAULT_FAULT_DURING_TEARDOWN, {
        (void)__jn_gc_collect_cycles("probe:h05b_collect");
    });
    JN_TEST_ASSERT(__jn_current_domain()->last_fault.escalated_from == JN_FAULT_INDEX_OUT_OF_BOUNDS);
    __jn_gc_domain_shutdown_for_test();
}
#endif

/* ---------------------------------------------------------------- H06 */
static void h06_weak_c15(void) {
    probe_reset();
    hn_t* a = pnode("probe:h06_a");
    hn_t* b = pnode("probe:h06_b");
    hn_t* c = pnode("probe:h06_c");
    jn_gc_weak_ref_t wa = __jn_gc_weak_create(a, "probe:h06_wa");
    jn_gc_weak_ref_t wb = __jn_gc_weak_create(b, "probe:h06_wb");
    jn_gc_weak_ref_t wc = __jn_gc_weak_create(c, "probe:h06_wc");
    jn_gc_weak_ref_t wnull = JN_GC_WEAK_NULL;
    JN_TEST_ASSERT(!__jn_gc_weak_eq(&wa, &wb, "probe:h06_live_ne"));
    JN_TEST_ASSERT(!__jn_gc_weak_eq(&wa, &wnull, "probe:h06_live_null"));
    __jn_gc_release(a, "probe:h06_a_rel");
    __jn_gc_release(b, "probe:h06_b_rel");
    /* 两个不同对象的失效弱引用：C15 规范化后均为 null，相等 */
    JN_TEST_ASSERT(__jn_gc_weak_eq(&wa, &wb, "probe:h06_dead_dead"));
    JN_TEST_ASSERT_EQ_U32(wa.entry_idx, JN_IDX_NONE);
    JN_TEST_ASSERT_EQ_U32(wb.entry_idx, JN_IDX_NONE);
    /* null vs 已失效（再次对称调用） */
    jn_gc_weak_ref_t wa2 = __jn_gc_weak_create(c, "probe:h06_wc2");
    __jn_gc_release(c, "probe:h06_c_rel");
    JN_TEST_ASSERT(__jn_gc_weak_eq(&wnull, &wc, "probe:h06_null_dead"));
    JN_TEST_ASSERT(__jn_gc_weak_eq(&wa2, &wnull, "probe:h06_dead_null"));
    /* 失效 vs 存活 */
    hn_t* d = pnode("probe:h06_d");
    jn_gc_weak_ref_t wd = __jn_gc_weak_create(d, "probe:h06_wd");
    JN_TEST_ASSERT(!__jn_gc_weak_eq(&wa, &wd, "probe:h06_dead_live"));
    JN_TEST_ASSERT(!__jn_gc_weak_is_alive(&wa, "probe:h06_dead_alive"));
    /* 槽复用后旧弱引用不得复活（ABA）——d 极可能复用 a/b/c 的槽 */
    JN_TEST_ASSERT(__jn_gc_weak_upgrade(&wc, "probe:h06_old_up") == NULL);
    __jn_gc_release(d, "probe:h06_d_rel");
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h06_end", &rep);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
}

/* ---------------------------------------------------------------- H07 */
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
static void h07_handle_cross_cycle(void) {
    probe_reset();
    hn_t* n = pnode("probe:h07_n");
    void* raw = NULL;
    jn_handle_t h = __jn_handle_new(sizeof(hp_t), _Alignof(hp_t), 77u, hp_drop, &raw, "probe:h07_h");
    __jn_handle_set_gc_info(h, PT_HPAY, "PHandlePayload", false);
    hp_t* p = (hp_t*)raw;
    p->target = (hn_t*)__jn_gc_retain(n, "probe:h07_hp_gc");
    n->has_handle = true;
    n->handle = h;
    __jn_gc_release(n, "probe:h07_drop_root");
    JN_TEST_ASSERT(__jn_gc_is_alive(n));
#  if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    jn_gc_collect_result_t cr = __jn_gc_collect_cycles("probe:h07_collect");
    JN_TEST_ASSERT_EQ_SIZE(cr.white_count, 0u); /* 句柄表作复合根保活 */
    JN_TEST_ASSERT(__jn_gc_is_alive(n));
#  endif
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:h07_end", &rep);
    JN_TEST_ASSERT(g_drops == 1);
    JN_TEST_ASSERT_EQ_SIZE(rep.residual_count, 0u);
    JN_TEST_ASSERT(rep.claimed_full_cleanup);
    JN_TEST_ASSERT(!rep.cycle_leak_detected); /* 第 2.1 步已解开跨界环，MODE=2 不得误报 */
    JN_TEST_ASSERT(rep.outcome == JN_GOLDEN_OUTCOME_PASS);
}
#endif


/* ---------------------------------------------------------------- H10 */
/* 第 0 步核对补充 3：域退出中首次可恢复故障续做完成后，out_report==NULL 路径上抛原故障时
 * in_teardown 必须已恢复（否则 __jn_fault_recoverable 误升格 FAULT_DURING_TEARDOWN）。MODE 2/3 */
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
static void hp_drop_fault(void* raw) {
    hp_drop(raw);
    __jn_fault_recoverable(JN_FAULT_INDEX_OUT_OF_BOUNDS, "probe handle drop fault", "probe:h10_hfault");
}
static void h10_domain_end_first_fault_rethrow(void) {
    probe_reset();
    void* raw = NULL;
    jn_handle_t h = __jn_handle_new(sizeof(hp_t), _Alignof(hp_t), 78u, hp_drop_fault, &raw, "probe:h10_h");
    __jn_handle_set_gc_info(h, PT_HPAY, "PHandlePayload", false);
    hp_t* p = (hp_t*)raw;
    p->target = pnode("probe:h10_n");
    JN_EXPECT_RECOVERABLE_FAULT(JN_FAULT_INDEX_OUT_OF_BOUNDS, {
        __jn_gc_domain_teardown("probe:h10_end", NULL);
    });
    JN_TEST_ASSERT(g_drops == 1);
    JN_TEST_ASSERT(__jn_current_domain()->in_teardown == 0u);
    (void)h;
}
#endif

/* ---------------------------------------------------------------- H08 */
#if JENNY_RT_GOLDEN_STREAM && JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
static int h08_emit_golden_escapes(void) {
    probe_reset();
    __jn_golden_begin("probe\"unit\\\x01", "cyclic");
    hn_t* a = pnode("src/\"q\"\\b.jn:1:1\t\n\r\b\f\x1f\x7f");
    hn_t* b = pnode("src/中文路径.jn:2:3");
    a->next = (hn_t*)__jn_gc_retain(b, "probe:\\u0000-literal");
    b->next = (hn_t*)__jn_gc_retain(a, "probe:ba");
    jn_gc_weak_ref_t w = __jn_gc_weak_create(a, "probe:\"weak\"");
    __jn_gc_release(a, "probe:a_rel");
    __jn_gc_release(b, "probe:b_rel");
    (void)__jn_gc_collect_cycles("probe:\x02collect");
    (void)__jn_gc_weak_upgrade(&w, "probe:up_after");
    jn_gc_domain_end_report_t rep;
    __jn_gc_domain_teardown("probe:end", &rep);
    __jn_golden_end();
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    return 0;
}
#endif

int main(int argc, char** argv) {
#if JENNY_RT_GOLDEN_STREAM && JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    if (argc >= 2 && strcmp(argv[1], "--emit-golden") == 0) return h08_emit_golden_escapes();
#endif
    const char* only = argc >= 2 ? argv[1] : "";
#define RUN_IF(tag, fn) do { if (only[0] == '\0' || strcmp(only, tag) == 0) JN_RUN_TEST(fn); } while (0)
    RUN_IF("H01", h01_deep_chain_release);
#if JENNY_RT_GC_MODE == JN_GC_MODE_CYCLIC
    RUN_IF("H02", h02_big_ring_and_deep_mark);
    RUN_IF("H04a", h04a_fin_alloc_runtime_collect);
    RUN_IF("H05a", h05a_sweep_single_fault_continues);
    RUN_IF("H05b", h05b_sweep_double_fault_escalates);
#endif
#if JENNY_RT_GC_MODE == JN_GC_MODE_RC_ONLY_DEBUG
    RUN_IF("H03", h03_big_ring_tarjan);
    RUN_IF("H04b", h04b_fin_alloc_step5_sealed);
#endif
    RUN_IF("H06", h06_weak_c15);
#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
    RUN_IF("H07", h07_handle_cross_cycle);
    RUN_IF("H10", h10_domain_end_first_fault_rethrow);
#endif
    __jn_gc_domain_shutdown_for_test();
    __jn_handle_and_rcheck_shutdown_for_test();
    __jn_arena_table_shutdown_for_test();
    __jn_lit_pool_shutdown_for_test();
    return jn_test_finish("h_gc_holdout");
}
