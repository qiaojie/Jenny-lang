# `gc` 纯引用计数编译选项（`gc_policy = "rc_only"`）提案：编译期成环警告 + 调试期运行期精确抓环 + 发布期零追踪开销

> **状态（2026-11-10 核对）**：**未拍板，待修订到 `v4`**：[阶段 2 评审](../../../tests/2026-11-02_stage2_proposals_review.md) §3.4 的 B1、M1～M3 与跨提案 X1、X3 未修；裁定 4（`rc_only` 发布版泄漏登记为 A10 受控例外）已定。归批次 2C：第 1 步随 S2.4、第 2 步随 S2.7，阶段 2 准出（S2.8）要求这两步完成。下一行是此前的状态记录。
> **状态**：草案 v3（2026-10-30 拍板方向重构：遵循两阶段迭代哲学，开启 `rc_only` 后由编译期静态检查给出成环警告、调试版运行期精确检测是否成环、发布版完全关闭成环检测与后备追踪）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.2 第 4 条（两阶段迭代）、§3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-C 不要求先验完美证明、R-D 不做过度承诺）
> **关联规范**：[`next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) §2 / §3 / §4 / §6 / §7 / §12、[`core/05_storage_classes.md`](../core/05_storage_classes.md) §7、[`surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4、[`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)

---

## 1. 背景与核心设计思路由“编译期硬拒”向“两阶段协同”的演进

在系统编程与应用开发中，开发者对 `gc T` 托管堆的需求分为两类典型场景：
1. **高生产力业务 / 复杂图开发（对标 Go / TypeScript / C#）**：
   - 允许任意构建双向关联与强引用环，由 [`next/03`](../next/03_gc_and_managed_heap.md) 的“**统一引用计数（无环立即析构）+ 后备标记-清扫回收环**”自动兜底。
2. **底层系统 / 游戏引擎 / 实时控制开发（对标 Swift ARC / Rust `Rc`）**：
   - 希望在生产发布版中**彻底关闭后备追踪收集器与影子栈根枚举（0 Tracing GC）**，只保留轻量、确定性的引用计数（`rc == 0` 当场析构）；
   - 同时希望工具链能帮开发者提前发现并消灭强引用环，避免像 Rust `Rc<RefCell<T>>` 或 Swift ARC 那样在运行期发生静默内存泄漏。

### 为什么不采用“编译期一刀切硬拒（Error）”？（v1 / v2 推演总结）

在 v1 与 v2 的推演与独立评审中，我们验证了“编译期硬性报错禁止成环”的代价：
- 若采用**纯类型图严格无环（方案 A）**，会一刀切误杀所有同构自递归结构（如 `ExprAst` 共享语法树、`ListNode` 双向链表、`SceneNode` 同构场景树），导致表达力严重受限；
- 若采用**类型图 SCC + 写检查点封锁（方案 B）**，虽然保住了只读同构 DAG，但会连坐封杀自递归类型上的所有 `mut self` 方法、侵入泛型单态化后的函数体语句检查，并在三卷规范间引入复杂的交叉规则。

### v3 终局方案：遵循 [`AGENTS.md §3.2` 第 4 条](../../../../AGENTS.md)“两阶段迭代”

不要求编译期做有误杀或高复杂度的先验完美证明（R-C），而是将 `gc_policy = "rc_only"` 设计为清晰的**编译期 + 调试运行期 + 发布运行期**三步闭环：
1. **编译期（静态启发式检查 $\rightarrow$ 警告 `W0301`）**：对强 `gc` 类型有向图 $G_S$ 做静态扫描，对可能成环的写法给出分级**编译期警告（Warning）**，既提醒开发者改用 `gc(weak)`，又**零误杀放行同构树/链表/DAG 与 `mut self` 方法**；
2. **开发调试期（Debug / `spindle test` $\rightarrow$ 运行期 100% 精确抓环警告）**：利用 Jenny“无环对象必在 `rc == 0` 立即析构”的天然性质，在调试版运行期（尤其是域结束/测试退出点）**零误报、零漏报地抓出所有真实发生的运行期强引用环**，并打印出包含类型名、字段链与分配源码行号（`file:line`）的成环警告；
3. **生产发布期（Release $\rightarrow$ 完全关闭成环检测与后备追踪）**：经过开发测试验证无环后，发布版**完全关闭运行期成环检测、后备标记-清扫收集器、影子栈帧登记、`composite_roots` 链表与 `trace_fn`/`detach_fn` 生成**，实现纯粹的确定性 RC。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担最低，表达力 0 损失）**：
  - 开发者无需学习任何新的类型修饰符或字段只读规则；
  - 同构可变树（`SceneNode`）、双向链表（`ListNode`）、共享 AST（`ExprAst`）、`mut self` 方法与泛型代码 100% 正常编写；
  - 编译期警告抓出明显的“忘了写 `gc(weak)`”（如闭包强捕获 `self`），调试期运行期检测抓出动态形成的环。
- **B（形式化安全与规范正交性）**：
  - **L0 公理零侵入**：不修改 `FieldDecl` 文法、不修改 `core/05 §7` 写检查点规则、不侵入 `next/01` 泛型单态化检查，首轮独立评审指出的 L0 静态判据阻断问题**整类自然消解**；
  - **调试期抓环 100% 精确（Sound & Complete for Leaked Cycles）**：由 [`core/00 A16`](../core/00_memory_model.md)（强共享边精确守恒）与 [`next/03 §4.2`](../next/03_gc_and_managed_heap.md)（归零立即析构），当根全部退出后，任何 `rc > 0` 的未析构对象在数学上**充要等价于**处于不可达强引用环中（或其下游），运行期检测绝无假阳性。
- **C（实现期优化目标，遵循 R-D）**：
  - 在 `rc_only` 的 Release 构建中，彻底省去影子栈帧压栈/出栈、`composite_roots` 双链表插拔、`trace_fn` / `detach_fn` 描述符生成及后备标记-清扫收集器；
  - 保留 `rc` 计数、按需弱表（`JnGcWeakTable`）与 `KA`/`KB` 隐式借用守卫（[`next/03 §8.6`](../next/03_gc_and_managed_heap.md)）；具体吞吐提升幅度为**目标值（待实测，阶段 4 S4.2 C99 后端回填）**。

---

## 3. 核心设计

### 3.1 三档 `gc_policy` 编译与包配置选项

在 `Tapestry.toml` 的 `[build]` 及编译器 CLI（`--gc-policy=<mode>`）提供三档策略：

| 策略档位 | 编译期静态行为 | 调试版运行期（Debug / `spindle test`） | 发布版运行期（Release） | 对标场景 |
| :--- | :--- | :--- | :--- | :--- |
| **`cyclic`**（默认） | 常规 `next/03` 检查 | `rc == 0` 立释 + 后备追踪回收环（可选输出成环调试日志） | `rc == 0` 立释 + 影子栈/复合根 + 后备追踪自动回收环 | Go / 业务应用 / 复杂图快速开发 |
| **`rc_only`** | **开启 §3.3 强 `gc` 类型图静态检查，对潜在成环写法报编译警告 `W0301`** | `rc == 0` 立释 + **运行期成环检测（§3.4，抓出真实强引用环并报运行期警告 `W_RT_GC_CYCLE`）** | **完全关闭成环检测与后备追踪（0 Tracing GC）**：裁除影子栈、复合根、`trace_fn`/`detach_fn` 与标记-清扫器 | Swift ARC / Rust `Rc` / 游戏与系统开发 |
| **`forbid`** | **任何 `new gc` 或 `gc` 类型使用直接报错** | 无 `gc` 运行时 | **0 Managed Heap**：裁除全部 `gc` 运行时（含 `rc`、弱表、`KA`/`KB`） | Rust `no_std` / 硬实时 / 内核模块 |

> **术语与生命周期边界说明（对齐首轮评审 §7.3 第 1、2 条）**：
> 1. **`rc_only` 发布版是“0 Tracing GC”，而非“0 GC 域运行时开销”**：`rc_only` 发布版仍保留 `gc T` 的引用计数 `rc`、按需弱引用侧表（`JnGcWeakTable`）以及经 `gc` 路径借用时的隐式守卫 `KA`/`KB`（[`next/03 §8.6`](../next/03_gc_and_managed_heap.md)）；若需将上述开销也全部清零，应使用 `forbid`；
> 2. **立即析构 vs 物理内存归还时机**：`rc_only` 下所有无环对象 100% 在最后一个强引用消失（`rc == 0`）时**当场确定性析构**（置 `DEAD`、失效弱表项、运行合成析构、推入 `pending_free` 待归还队列，[`next/03 §4.2`](../next/03_gc_and_managed_heap.md)）；物理内存归还时机仍遵循 [`next/03 §4.3`](../next/03_gc_and_managed_heap.md)（分配失败前与域结束时必排空）。

---

### 3.2 跨包编译缓存键与二进制 ABI 一致性铁律（对齐首轮评审 §7.3 第 3 条）

由于 `rc_only`（Release）不生成函数入口/出口的影子栈帧登记指令（`shadow_top`）与复合根链表插拔指令，而 `cyclic` 依赖影子栈和复合根进行后备标记-清扫：
> **⚠️ 二进制安全禁令**：若在 `cyclic` 目标中混链了以 `rc_only` 编译的目标文件（其函数栈帧未把局部 `gc` 变量登记到 `shadow_top`），当 `cyclic` 运行时触发后备追踪时，那些函数栈上的存活 `gc` 对象会因漏根而被误判为白对象回收，导致 **UAF**！

因此强制规定：
1. **全目标统一有效策略（Target-Wide Effective Policy）**：最终构建目标的有效 `gc_policy` 由根包（或 CLI `--gc-policy`）唯一决定；被链接的全部依赖包与单态化实例均按该统一策略执行静态检查与代码生成（若某个依赖包自身显式声明了 `forbid`，则额外維持对该依赖包禁用 `gc` 的检查）；
2. **缓存键强制纳入 `gc_policy`**：编译缓存（`.jncache`）、泛型单态化缓存、包摘要与目标码 ABI 指纹必须将 `(gc_policy, build_profile)` 纳入主键，切换策略时自动重新检查与生成代码。

---

### 3.3 编译期机制：`rc_only` 下的强 `gc` 类型图静态检查与分级警告 `W0301`

当开启 `gc_policy = "rc_only"` 时，编译器在单态化后构造强 `gc` 类型有向图 $G_S = (V, E)$：
- **顶点集 $V$**：所有具名复合类型（`struct`、`enum`）及四类擦除载体（`gc fn(Sig)`、`heap fn(Sig)`、`gc dyn Trait`、`heap dyn Trait`）；
- **强边集 $E$**：当类型 $T$ 直接或经内联结构、元组、`[N]T`、`heap`、白盒容器（`Vec` / `SlotBuf` / `HashMap` 等）持有强引用 `gc U` / `gc? U` 时，添加边 $T \to U$；在每个 `new gc fn[cap](...)` / `new heap fn[cap](...)` 捕获点或 `gc dyn` / `heap dyn` 擦除点，添加从擦除载体到具体捕获/被擦除类型的边（**弱引用 `gc(weak) U`、`arena U`、`handle U` 不进入 $G_S$**）。

编译器在 $G_S$ 上运行 Tarjan 强连通分量（SCC）算法。凡检测到有向环 $T_1 \to \dots \to T_k \to T_1$（$k \ge 1$），发出**编译期警告 `W0301_GC_POTENTIAL_STRONG_CYCLE`**（不阻断编译），并按成环形态分为两级诊断提示：

1. **高置信度成环警告（跨类型强环 / 闭包强捕获宿主环）**：
   - **情形 A（闭包强捕获宿主）**：如 `Controller` 持有 `on_event: gc? fn() -> void`，且某处 `new gc fn[c]() -> void { ... }` 强捕获了 `c: gc Controller`（构成 `Controller <-> gc fn() -> void` 环）；
   - **情形 B（异构父子互持强引用）**：如 `Document` 持有 `Vec<gc Page>`，而 `Page` 持有强引用 `doc: gc Document`（忘了写 `gc(weak) Document`）；
   - **告警文案与修复建议**：直接打印环路链条，提示将回边字段或闭包捕获项改为 `gc(weak)`（如 `val weak_c = c.weak(); new gc fn[weak_c]() { ... }`）。
2. **自递归结构注意提示（同构自环 `T -> T`）**：
   - **情形 C（同构自递归类型）**：如 `ListNode { prev: gc(weak) ListNode, next: gc? ListNode }`、`SceneNode { parent: gc(weak) SceneNode, children: Vec<gc SceneNode> }` 或 `ExprAst { left: gc? ExprAst, right: gc? ExprAst }`；
   - **告警文案与抑制方式**：提示该类型包含自递归强 `gc` 边（若运行期将父/祖先节点赋给子孙节点会形成强引用环），调试版运行期将自动验证是否成环；若开发者确认该结构为单向链/树/只读 DAG，可在结构体上标注属性（或编译选项）静默此类同构自环提示。

```jenny fragment
// 示例：闭包强捕获宿主时，rc_only 编译期触发 W0301 警告（但允许编译进入调试运行期）
pub struct Controller {
    pub on_event: gc? fn() -> void,
}

pub fn bind_leaky(c: gc Controller) -> void {
    // ⚠️ 编译期警告 W0301：闭包 `gc fn() -> void` 强捕获了 `c: gc Controller`，
    // 与 `Controller.on_event` 构成潜在强引用环：Controller -> gc fn() -> void -> Controller
    // 建议：先调用 `val weak_c = c.weak()` 再以 `new gc fn[weak_c]()` 捕获。
    c.on_event = new gc fn[c]() -> void {
        return
    }
}
```

---

### 3.4 调试版运行期机制：100% 精确的运行期成环检测与警告报告

在 `gc_policy = "rc_only"` 的**开发调试构建（Debug Build / `spindle test`）**下，运行时保留轻量成环检测器，而在**生产发布构建（Release Build）**下完全裁除。

#### 3.4.1 为什么调试期成环检测不需要影子栈也能做到 100% 精确？

根据 [`next/03 §4.2`](../next/03_gc_and_managed_heap.md) 与 [`core/00 A16`](../core/00_memory_model.md)：
- 在程序运行过程中，凡是**未成环**的 `gc` 对象，一旦其最后一个外部强持有位置消失，`rc` 立即归零并当场执行析构（置 `JN_GC_FLAG_DEAD`、进入 `pending_free`）；
- 当堆域结束进入 [`next/03 §12`](../next/03_gc_and_managed_heap.md) 拆除协议**第 5 步**时（此时第 1–4 步已将所有纤程栈帧、`FiberLocal`、句柄表、`@tls static` 全部析构完毕，所有根引用均已释放）：
  $$\text{对象 } o \text{ 在第 5 步仍满足 } \neg\texttt{DEAD}(o) \land \text{rc}(o) > 0 \;\Longleftrightarrow\; o \text{ 处于某个不可达强引用环中（或被该环强引用保活）！}$$

#### 3.4.2 调试版运行期检测流程与诊断输出格式

1. **调试分配元数据（仅 Debug 构建存在，Release 构建 0 字节开销）**：
   - Debug 构建下，每个存活 `gc` 对象关联调试记录 `{ alloc_file: const char*, alloc_line: u32, debug_next, debug_prev }`，挂入 `JnGcHeapDomain` 的 `debug_live_list` 双链表（对象 `rc == 0` 析构置 `DEAD` 时从链表摘除）；
   - Debug 构建保留各类型的只读 `trace_fn`（仅用于成环诊断遍历边）。
2. **自动检测时机（域退出第 5 步 + 按需调用 `gc.debug_check_cycles()`）**：
   - 在域结束第 5 步（或单元测试用例结束时），检查 `debug_live_list` 是否为空：
     - **若为空**：证明本次运行中所有 `gc` 对象 100% 已由 `rc == 0` 确定性释放，**零强引用环**！
     - **若非空**：`debug_live_list` 中的所有剩余对象即为运行期真实泄漏的强引用环集合！
   - 运行时立即在 `debug_live_list` 子图上通过 `trace_fn` 执行 Tarjan SCC 算法，找出所有核心强引用环（满足 $|\text{SCC}| \ge 2$ 或带自环 $|\text{SCC}| = 1$ 的源头环分量），向标准错误流（及诊断 JSON 通道）输出 **`W_RT_GC_CYCLE` 运行期成环警告**：
     ```text
     warning[W_RT_GC_CYCLE]: runtime strong reference cycle detected in `rc_only` debug mode (2 objects leaked):
       cycle #1:
         [1] gc SceneNode (rc = 1, allocated at src/scene_tree.jn:48:16)
             │  strong reference via `SceneNode` ->
         [2] gc SceneNode (rc = 1, allocated at src/scene_tree.jn:49:16)
             └─ strong reference via `SceneNode` -> back to [1] (src/scene_tree.jn:48:16)
       = note: in `rc_only` release builds, backup cycle collection is disabled and these objects will never be freed.
       = help: use `gc(weak)` for parent/back references or detach cyclic links before dropping.
     ```
   - 诊断输出完毕后，调试运行时按 `next/03 §12` 第 5 步拆边析构残余对象，确保进程干净退出。
3. **测试门禁联动（`spindle test`）**：
   - 在 `spindle test` 测试运行器中，若被测包配置为 `gc_policy = "rc_only"`，默认将运行期 `W_RT_GC_CYCLE` 视为测试告警（可通过 `--deny-runtime-cycles` 升格为测试失败），确保任何意外引入的运行期强引用环在 CI 阶段即被精准拦截！

---

### 3.5 发布版运行期（Release Build）：完全关闭成环检测与追踪（0 Tracing GC）

当 `gc_policy = "rc_only"` 以 Release 模式编译时，编译器与运行时执行以下裁除：
1. **编译期完全关闭生成**：
   - 不生成任何函数栈帧的影子栈推入/弹出代码（`shadow_top`）；
   - 不生成任何复合根双链表插拔代码（`composite_roots`）；
   - 不生成任何类型的 `trace_fn` 与 `detach_fn` 函数体；
   - 不附加任何 Debug 分配源码位置元数据或 `debug_live_list` 链表操作。
2. **运行期完全关闭**：
   - 分配路径（`new gc T`）永不触发整堆标记-清扫收集（无 GC 安全点暂停）；
   - 域退出第 5 步为空操作；
   - 运行期只执行纯粹的 `rc++` / `rc--`（归零立即析构）、按需弱表查询与 `KA`/`KB` 访问守卫。

---

## 4. 受影响的规范与规划文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **vNext 托管堆规范** | [`docs/design/specs/next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) | 新增一节 `gc_policy` 三档策略（`cyclic` / `rc_only` / `forbid`）：定义跨包缓存键铁律、`rc_only` 编译期类型图警告 `W0301`、Debug 运行期第 5 步精确成环检测警告 `W_RT_GC_CYCLE`、以及 Release 运行期完全关闭成环检测与后备追踪的规则 |
| **模块与包配置** | [`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) | §4 `Tapestry.toml` 补充 `gc_policy = "cyclic" \| "rc_only" \| "forbid"` 配置说明与跨包缓存键规则 |
| **诊断码注册表** | [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) | 登记编译期警告码 `W0301_GC_POTENTIAL_STRONG_CYCLE`（`vnext`，定义处 `next/03`） |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 在阶段 2 S2.4（`next/03` 统一引用计数）加入 `--gc-policy=rc_only`、`W0301` 静态告警与 Debug 域退出成环检测报告 |

---

## 5. 待用户拍板的决策点（v3）

1. **决策点 Q1（`gc_policy` 三档命名与行为：`cyclic` | `rc_only` | `forbid`）**：
   - 将第二档命名为语义更直观的 **`rc_only`**（取代原 `acyclic`）：开启后编译期对潜在成环写法报 `W0301` 警告、调试版运行期精确检测是否成环并告警、发布版完全关闭成环检测与后备追踪收集器——是否同意？
2. **决策点 Q2（跨包统一编译与缓存键隔离）**：
   - 将 `(gc_policy, build_profile)` 纳入编译缓存键、单态化缓存键与 ABI 指纹，全目标统一按根包有效 `gc_policy` 生成代码（防止 `cyclic` 目标混链无影子栈的 `rc_only` 产物）——是否同意？
3. **决策点 Q3（`spindle test` 对运行期成环的处理）**：
   - 在 `rc_only` 模式下运行 `spindle test` 时，若运行期检测到强引用环（`W_RT_GC_CYCLE`），默认打印详细成环链条警告并支持 `--deny-runtime-cycles` 作为 CI 门禁——是否同意？

---

## 6. 历史独立评审与演进记录（2026-10-30）

> 本节保留首轮对 v1 初稿的独立评审记录及 v1 $\to$ v2 $\to$ v3 的演进脉络以备溯源。

### 6.1 演进轨迹总结
- **v1 初稿**：试图借 `val`/`var` 字段区分构造期边与可变边并在编译期硬性报错（`E0339`），被首轮独立评审指出 `FieldDecl` 无 `val`/`var` 且 `gc` 字段均可经别名改写；
- **v2 推演**：对比了纯类型 DAG（方案 A，会误杀同构树/DAG）与类型图 SCC + 写检查点封锁（方案 B，会封杀自递归类型的 `mut self` 方法并侵入泛型单态化语句检查）；
- **v3 定稿（当前方案）**：采纳用户拍板方向，改走“**打开 `rc_only` 后编译期静态检查给警告 `W0301` + 调试版运行期精确检测成环 + 发布版完全关闭成环检测与后备追踪**”，实现 **0 表达力误杀、0 L0 跨卷规则侵入、100% 调试期真实环捕获、Release 版 0 Tracing GC**。

### 6.2 首轮独立评审意见原文（针对 v1 初稿）

#### 6.2.1 结论
**配置方向可以保留，但核心静态判据不成立，现稿不能拍板。**

#### 6.2.2 阻断问题：不可变边分类不符合 Jenny 语义（已在 v3 通过改为非阻断编译警告 + 调试运行期检测彻底消除）
提案以 `val` 字段不可变、`var` 字段可变为基础构造类型图，但现行 [next/00](../next/00_syntax_and_control_flow.md) §附录 A 的 `FieldDecl` 没有 `val` / `var` 修饰，示例中的 `pub var children` 不是合法字段声明。

更重要的是，`gc` 对象是可变共享对象，字段可以经其他别名改写（[next/03](../next/03_gc_and_managed_heap.md) §2.2、§8.2）。构造事务只能证明构造完成前没有半初始化对象，不能证明构造后字段永不改变。因此，“只读类型边 ⇒ 目标对象必然更老”的推导不成立，“SCC 中含一条 `var` 边才拒绝”也不是健全判据。

按现行规则，类型级保守方案只能把可改写的 `gc` 字段都视为可变边；若要保留不可变 AST / DAG 快路径，必须另行定义真正的构造后不可变存储或值级冻结证明。

#### 6.2.3 其他问题（已在 v3 §2、§3.1、§3.2 全部修正）
1. §4 的“`rc == 0` 当场析构并归还内存”强于现行承诺。现行规范只保证立即析构，**不承诺物理内存归还时机**（next/03 §4.3）。
2. “0 Tracing GC”可以成立，但不等于“0 GC 运行时开销”：RC、弱表、KA / KB 守卫仍然存在。
3. 根包切换 `acyclic` 后，依赖包的编译缓存、泛型实例化产物和发布摘要都必须把 `gc_policy` 纳入依赖键，否则可能复用 `cyclic` 模式下生成的未检查产物。
