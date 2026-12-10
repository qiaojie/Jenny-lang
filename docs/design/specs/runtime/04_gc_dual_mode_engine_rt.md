# 运行期设计 · 04：双模式托管堆 GC 引擎（`cyclic` vs `rc_only`）运行时

> **所属分卷**：`RT-Vol.4`（覆盖 `RT-08` 托管堆 GC 引擎与黄金事件流输出）
> **状态**：✅ 已拍板冻结（v2.2，2026-12-06 随 [`P-12 v2.1`](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#81-拍板结论2026-12-06) 整案拍板，作为 `M0.2.3` `C99` 实施基准；本版修订与复核见 `P-12` 附录 B～D）
> **适用里程碑**：`v0.2` `M0.2.3`（`C99-1` 单线程同步双模式 GC 与 `C99-3` 双后端黄金事件流差分）
> **关联语言规范**：[`R13`](./../reference/13_gc_and_managed_heap.md)、[`R07`](./../reference/07_storage_classes.md) §7、[`R15` §4](../reference/15_diagnostics_registry.md)、[`P-04`](../../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)、[`S2.6` 共用降级层设计卡](../../../plan/archive/s2_6_lower_layer_design.md)

---

## 1. 设计总览与编译期 `JENNY_RT_GC_MODE` 四档裁剪

托管堆 `gc T` 属于**执行域局部（Domain-Local，`!Send`）**存储。根据 [`R13`](./../reference/13_gc_and_managed_heap.md)（统一引用计数 + 后备追踪）与提案 [`P-04`](../../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)（`gc_policy = "cyclic" | "rc_only" | "forbid"`，见 `R13 §11`），运行期 `RT-08` 统一由 `jenny_build_cfg.h` 中的单一宏 **`JENNY_RT_GC_MODE`**（与 `P-12` §4 及 `RT-Vol.2` §3.1 同口径，不依赖 `NDEBUG` 隐式组合）控制四档物理裁剪：

- `JENNY_RT_GC_MODE == 0`（`NONE` / `gc_policy = "forbid"`）：整块裁除 `RT-08` 编译单元；
- `JENNY_RT_GC_MODE == 1`（`RC_ONLY_RELEASE`）：物理裁除影子栈、复合根双链、`trace_fn`/`detach_fn`、后备收集器与 `debug_live_list`；
- `JENNY_RT_GC_MODE == 2`（`RC_ONLY_DEBUG`）：裁除影子栈与运行期后备收集，仅保留 `debug_live_list` 与只读 `trace_fn`/`detach_fn` 供第 5 步 SCC 环检出后清理；
- `JENNY_RT_GC_MODE == 3`（`CYCLIC`）：启用完整影子栈 + 复合根双链 + 后备标记两遍清扫。

| 运行期子机制 | `MODE == 3`（`cyclic` 默认） | `MODE == 2`（`rc_only` Debug/Test） | `MODE == 1`（`rc_only` Release） |
| :--- | :---: | :---: | :---: |
| **`rc` 即时递减与级联释放** | ✅ 启用 | ✅ 启用 | ✅ 启用 |
| **`gc(weak)` 按需弱侧表与 ABA 代际退役** | ✅ 启用 | ✅ 启用 | ✅ 启用 |
| **隐式守卫 `KA`（借用保活 `rc`）/ `KB`（访问登记与写检查点）** | ✅ 启用 | ✅ 启用 | ✅ 启用 |
| **域内活跃对象调试链表（`debug_live_list`）** | ✅ 启用（或由堆页遍历） | ✅ 启用（供第 5 步查环与源码点位报告） | ❌ **物理裁剪（0 字节）** |
| **影子栈 (`JnGcShadowFrame`) 与五类 `composite_roots`** | ✅ 启用 | ❌ 裁剪 | ❌ **物理裁剪** |
| **后备标记-两遍清扫收集器 (`trace_fn`/`detach_fn`)** | ✅ 启用 | ❌ 裁剪收集器（保留 `trace_fn`/`detach_fn` 供第 5 步报环后清理） | ❌ **物理裁剪** |

---

## 2. `gc T` 对象头布局与即时回收路径

### 2.1 对象头逻辑与物理结构（对齐 [`R13` §2.1](../reference/13_gc_and_managed_heap.md)）

```c
/* 对象头标志位（对齐 R13 §2.1） */
enum {
    JN_GC_FLAG_MARKED   = 1u << 0, // 后备追踪可达标记位（仅 cyclic 模式使用）
    JN_GC_FLAG_HAS_WEAK = 1u << 1, // 已分配按需弱侧表项（JnGcWeakTable）
    JN_GC_FLAG_DEAD     = 1u << 2, // 已进入归零析构或已在清扫第 6 步逐对象提交置 DEAD：退出追踪与计数（弱项失效由归零即失效或清扫第 3 步先期完成）
    JN_GC_FLAG_ACCESSED = 1u << 3, // KB 访问登记快路径标志位（未置位时写检查点仅一次位读）
};

typedef struct jn_gc_hdr {
    uint32_t rc;                     // 统一强引用计数（含所有强持有位置 + KA 借用保活计数；溢出报 REFCOUNT_OVERFLOW）
    uint16_t type_idx;               // 域类型表下标（指向 jn_gc_type_desc_t：drop_fn / trace_fn / detach_fn）
    uint8_t  alloc_info;             // 分配器元信息（如 LOS / 尺寸分级）
    uint8_t  flags;                  // JN_GC_FLAG_{MARKED, HAS_WEAK, DEAD, ACCESSED}
    /* KB 访问登记计数可内嵌或挂域侧访问表（由 JN_GC_FLAG_ACCESSED 快路径门控，对齐 R07 §7 第 7 行） */
#if JENNY_RT_GC_MODE >= 2
    struct jn_gc_hdr* debug_prev;    // 域内活跃对象链表（JENNY_RT_GC_MODE == 1 rc_only Release 下物理裁剪）
    struct jn_gc_hdr* debug_next;
#endif
} jn_gc_hdr_t;
```

> **口径对齐（`G-42` / `W2-8`）**：① **`KA`** 负责借用期**保活**（计入对象头 `rc`；v0.2 一律执行 `retain` / `release`，不做 `E-3` 静态消除）；**`KB`** 负责借用期**访问登记与内容稳定**（读共享、写独占，经 `JN_GC_FLAG_ACCESSED` 快路径与写检查点 E-1 检出 `RUNTIME_BORROW_VIOLATION`），与 [`R07` §7](../reference/07_storage_classes.md) 第 6、7 行一致；② 弱引用采用按需侧表 `JnGcWeakTable`（[`R13` §5](../reference/13_gc_and_managed_heap.md)），不占用未调 `.weak()` 对象的头空间，代际号 `gen` 饱和即永久退役。

### 2.2 无环对象的确定性即时回收路径（`rc` 归零）

由于满足 `MayContainStrongGc` 的类型禁止定义用户自定义 `drop` 钩子（`E0213`），当 `rc` 在运行期递减至 `0` 时（[`R13` §4.2](../reference/13_gc_and_managed_heap.md)）：
1. 若对象存在活跃 `KB` 访问登记（`JN_GC_FLAG_ACCESSED` 置位且访问侧表非空），触发可恢复故障 `RUNTIME_BORROW_VIOLATION`；
2. 置 `hdr->flags |= JN_GC_FLAG_DEAD`；若 `JN_GC_FLAG_HAS_WEAK` 置位，立即对弱侧表项执行 `entry->gen++`、`entry->obj_ptr = NULL`（饱和则永久退役，使一切 `gc(weak) T` 的 `.upgrade()` / `.is_alive()` 立即按 C15 规范化失效）；
3. 推入域析构队列 `destroy_queue`，在置位 `domain->in_teardown++` 保护下由外层迭代循环沿 `desc->drop_fn` 释放内部非托管资源（`String`、`Vec`、`heap`、`handle(own)`、`BumpArena` 等）并对内部强 `gc` 子字段递减 `rc`（显式队列迭代防爆栈；**`D332` 硬护栏**：排空 `destroy_queue` 期间若内部非托管字段的自定义 `drop` 触发任何可恢复级故障，因 `in_teardown > 0` 立即升格为致命级 **`FAULT_DURING_TEARDOWN`** 并中止进程！）；
4. 从 `debug_live_list`（若有）摘除，移交至待归还队列 `pending_free`（尸体的唯一所有者；分配失败前与域结束第 6 步必排空归还）。

---

## 3. `cyclic` 模式：影子栈、五类复合根与两遍清扫

### 3.1 根枚举体系（对应 [`R13` §3](../reference/13_gc_and_managed_heap.md) 与 06 号推演 R1–R7）

每个包含 `gc` 堆域的执行上下文（`ThreadPinned` 线程或 `StrandSerial` 串行域；`v0.2` 为单线程主域或 `jrt` 单测试域）维护 `JnGcHeapDomain`：
1. **影子栈（`JnGcShadowFrame`）**：每个持有 `gc` 局部变量的栈帧将 `{ prev, count, slots[] }` 链入域顶 `shadow_top`；`Moved` 死槽与离开词法生命期的槽位不晚于其后首个分配安全点置 `NULL`，`v0.2`（`S2.6` 首版）借用形参一律入本帧影子槽（`W2-4`）；
2. **五类复合根双链表（`composite_roots`）**：栈复合变量（含栈闭包环境与无名复合值）、异步帧、`@tls static`、句柄表（`HandleTable`）、纤程局部区（`FiberLocal`）中满足 `GcTrace` 的宿主注册至域复合根链表（`BumpArena` 不含 `gc`，不是复合根）；
3. **分配安全点收集**：分配器无可用空间或达到收集触发条件时，在分配安全点同步执行后备标记-清扫（`in_finalizer` 置位期间分配不触发收集）。

### 3.2 标记、白集合冻结与两遍清扫（阻断终结期复活与悬垂访问；`G-48` 对齐 [`R13` §6.4](../reference/13_gc_and_managed_heap.md)）

在标记阶段从影子栈与五类 `composite_roots` 出发，通过 `desc->trace_fn` 置位所有可达对象的 `JN_GC_FLAG_MARKED` 后，对全部不可达且未 `DEAD` 的成环孤岛对象构成白集合 `W` 严格按两遍清扫与逐对象提交执行（[`R13` §6.4](../reference/13_gc_and_managed_heap.md)）：
* **第 1 阶段（冻结 `W` 与弱项失效，不置 `DEAD`）**：置 `in_finalizer = 1`、冻结白集合 `W`，并立即失效 `W` 中全部对象的弱侧表项（保证此后对 `W` 中对象的任何弱引用 `upgrade()` / `is_alive()` 均按 C15 规范化看到 `null` / `false`；此阶段**不置 `JN_GC_FLAG_DEAD`**）；
* **第 2 阶段（第 1 遍：拆边遍，`detach_fn`）**：对 `W` 逐对象逐边经 `desc->detach_fn` 拆解强 `gc` 槽位（不释放原生壳、不运行用户钩子）：指向存活（已标记）对象的边精确 `rc--` 一次并立即清槽（归零即运行期内部不变式破坏，致命）；指向 `W` 内其他白对象的边仅清槽、不动 `rc`；
* **第 3 阶段（第 2 遍：原生 teardown 遍与逐对象提交置 `DEAD`）**：在 `W` 全部强 `gc` 槽清空后，逐对象运行合成析构的剩余部分（原生字段、容器缓冲区与不含 `gc` 的字段类型钩子）；单个对象的原生 teardown 全部完成即提交——置 `JN_GC_FLAG_DEAD`、移出活跃集合并推入 `pending_free`；
* **第 4 阶段（复位与排空）**：复位存活对象的 `JN_GC_FLAG_MARKED` 与域 `in_finalizer`，按回收策略或在域结束第 6 步排空 `pending_free` 归还物理内存。

---

## 4. 域退出 7 步协议与 `rc_only` 第 5 步精确环检测

当执行域结束（含 `v0.2` 单线程下 `main` 正常/错误返回、顶层未捕获故障拆除与 `jrt` per-test 域销毁，见 `R13 §10` `W2-1`）时，**严格按 [`R13` §10](../reference/13_gc_and_managed_heap.md) 7 步顺序与三层续点执行**：

1. **第 1 步（终止纤程与 `FiberLocal`）**：按结构化父子次序 LIFO 析构全部纤程帧局部与 `FiberLocal`（逐项封闭；`v0.2` 单线程退化为主帧 LIFO 析构）。完成后本域全部运行期借用计数（`KA`/`KB`、句柄表项计数、arena 读者计数、`rcheck`）归零；
2. **第 2 步（析构域局部存储，三小步依次执行）**：
   - **2.1 句柄表**：进入 `Destroying`，按表项序号升序析构（含 `Deferred` 项），完成后进入 `Drained` 并**保留表头至第 7 步**；
   - **2.2 封闭前后备追踪**：`cyclic` 模式（`JENNY_RT_GC_MODE == 3`）下执行一次常规后备追踪回收此时已不可达的环（含因句柄表销毁释放的环）；**`rc_only`（`MODE == 1` 与 `MODE == 2` 均）跳过本小步**；
   - **2.3 析构 `@tls static`** *(随 `v0.4` `C01` 生效)*：按初始化逆序逐项封闭并析构（此后访问或首次懒初始化报致命级 `DOMAIN_SEALED_ACCESS`）；
3. **第 3 步（撤销根登记）**：撤销全部影子帧与复合根登记（仅保留防御分支中计数非零被保留句柄表的复合根）；
4. **第 4 步（封闭域入口）**：此后句柄操作返回 `HandleError.Invalid`（`new handle` 报 `HANDLE_POOL_DESTROYING`），`v0.4` 下访问 `@tls static` / `FiberLocal` 触发致命级 `DOMAIN_SEALED_ACCESS`；
5. **第 5 步（最终清扫 / `rc_only` 环检出）**：
   - **`cyclic` 模式（`MODE == 3`）**：从第 3 步保留复合根（合法程序为空）标记后，对未标记且未 `DEAD` 的残余对象执行 §3.2 拆边清扫；
   - **`rc_only` Debug/Test 模式（`MODE == 2`）**：排除第 3 步防御分支保留闭包后，因第 1–4 步已释放全部外部根且跳过第 2.2 步，`debug_live_list` 上剩余对象 100% 属于存活至域结束的强引用环或其强引用下游（在完整走完第 1–4 步前提下无假阳性；边界见 [`R13` §11.4](../reference/13_gc_and_managed_heap.md)）。运行时在残余子图上运行 Tarjan SCC，经 `diag_event`（`level: "minor"`）向诊断通道输出轻微级故障 **`GC_CYCLE_LEAK_DETECTED`**（逻辑源码点位，传 `--strict-gc-cycles` 时由测试运行器按失败拦截），报告后执行拆边与原生 teardown 保证进程干净退出；
   - **`rc_only` Release 模式（`MODE == 1`）**：**置为空操作（0 指令开销）**，残余强环对象永不析构（登记为 [`R06` §9.2](../reference/06_memory_model_and_axioms.md) `A10` 受控例外，见 [`R13` §11.5](../reference/13_gc_and_managed_heap.md)）；
6. **第 6 步（排空 `pending_free`）**：归还待归还队列中全部尸体内存；
7. **第 7 步（清空元数据）**：释放工作栈、弱侧表、页元数据、**句柄表表头**（第 2.1 步保留至此）与本域 **arena 侵入式链表残留项**（若防御分支保留句柄表则连同可达 arena 表项保留至进程结束）。此后不得再访问该域。

> **拆除续点与二次故障升格铁律（对齐形式化 `B3` `GcTeardownK7.tla`）**：在单测隔离模式下，若进入域退出前尚未发生故障，第 2～7 步中首次发生的可恢复故障记录在案并从三层续点（步骤号 + 句柄表项下标 / 清扫对象游标）恢复继续清理后续独立资源，保证零双释零重做；但一旦处于故障拆除态（`in_teardown > 0`）再次遭遇第二次可恢复故障，立即升格为致命级 **`FAULT_DURING_TEARDOWN`** 终止进程！

---

## 5. 共用降级层对接（`S2.6` `backend/lower/`）与 `C99-3` 黄金事件流协议

1. **单一 GC 降级真值源（`E43` 守卫）**：
   - C99 代码生成器直接消费 [`compiler/src/backend/lower/`](../../../../compiler/src/backend/lower/) 产出的 `GcTypeDesc`（生成 `.rodata` 的 `g_jn_gc_type_table[]`）与函数级 `FnShadowPlan`（生成栈上 `JnGcShadowFrame` 结构体，含借用形参槽、6 类跨安全点无名临时槽、`KA` 守卫槽、返回中值保护槽 `__ret_slot`、首个安全点前死槽置 `NULL` 指令，以及逐变量**先执行 `drop` 再从影子帧/复合根双链表摘除**的严格次序）；
   - 复合根节点 `JnGcCompositeRoot { prev, next, host_ptr, type_idx, host_kind }` 采用双向链表组织，支持任意作用域/临时析构次序下的 $O(1)$ 摘除。
2. **双后端同构黄金事件流（`JENNY_RT_GOLDEN_STREAM`）**：
   - 严格对齐 [`compiler/runtime/golden_stream.ts`](../../../../compiler/runtime/golden_stream.ts) 冻结的 `schema_version: 1` NDJSON 规范：测试构建开启 `--golden-events` 时，为每个托管对象、影子帧、复合根与守卫分配从 `1` 起单调递增的逻辑序号（**严禁输出任何十六进制裸指针地址**），按序发射 `stream_header` 与 `GOLDEN_EVENT_KINDS` 规定的 **13 类**封闭事件：
     - 10 类托管堆事件：`gc_alloc`、`gc_retain`、`gc_release`、`gc_dead`、`gc_weak`、`gc_guard`、`gc_shadow`、`gc_comp_root`、`gc_safepoint_audit`、`gc_sweep`；
     - 3 类跨组件析构/诊断/域终结事件：**`drop_event`**（`{ seq, kind: "drop_event", what, type, site }`，记录非 `gc` 自定义 `drop` 清理）、**`diag_event`**（`{ seq, kind: "diag_event", level: "minor" | "fault" | "violation", code, site }`，统一承载 `GC_CYCLE_LEAK_DETECTED`、`HANDLE_DESTROY_WITH_LIVE_GUARD`、`FAULT_DURING_TEARDOWN` 等诊断与故障，由 `RT-03`/`RT-07`/`RT-08` 共用发射）与 **`domain_end`**（`{ seq, kind: "domain_end", residualCount, leakedGuardCount, outcome }`），供 `C99-3` 与 `jrt` 做端到端逐事件零差异对账。
