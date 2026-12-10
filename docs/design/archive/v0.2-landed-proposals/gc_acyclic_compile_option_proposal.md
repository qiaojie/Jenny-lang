# `gc` 纯引用计数编译选项（`gc_policy = "rc_only"`）提案：编译期成环警告 + 调试期域退出环检出 + 发布期关闭后备追踪

> **状态（2026-12-09 实施完成）**：**第 3 步（`rc_only` Release `JENNY_RT_GC_MODE=1` 物理裁剪与符号表门禁验证）已随 `M0.2.3` 实施完成，实施单 [`T-20261209-c99-3-diff-exit`](../../../handoff/T-20261209-c99-3-diff-exit.md) 自检通过，待独立验收**。下一行是此前的状态记录。 → **已验收（报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**
> **状态（2026-12-02 Wave 2 出口核对）**：**第 1、2 步已落地并验收，第 3 步随 `M0.2.3`**。第 2 步（运行期环检出）随 `S2.7-2`（`T-20261201-s2-7-2-domain-end`）落地：`rc_only` 域结束跳过第 2.2 步、第 5 步精确环检测报 `GC_CYCLE_LEAK_DETECTED`、`--strict-gc-cycles` 判测试失败；已验收（报告 `2026-12-01_s2_7_2_domain_end_acceptance_rework.md`）。第 3 步 Release 物理裁剪仍随 `M0.2.3`（`C99-1` / `C99-3`）。下一行是此前的状态记录。
> **状态（2026-11-28 实施完成）**：**第 1 步实施完成（`S2.4-1` + `S2.4-2`），待独立验收**（实施单 `T-20261128-s2-4-2-gc-policy` 自检通过，待独立验收；第 2 步运行期环检出随 `S2.7`，第 3 步 Release 物理裁剪随 `M0.2.3`）。下一行是此前的状态记录。 → **已验收（报告 2026-11-28_s2_4_2_gc_policy_acceptance_rework.md）**
> **状态（2026-11-27 实施完成）**：**第 1 步规范已落卷（`S2.4-0`），实现随 `S2.4`**（实施单 `T-20261127-s2-4-0-gc-spec` 自检通过，待独立验收）。下一行是此前的状态记录。 → **已验收（报告 2026-11-26_s2_4_0_gc_spec_acceptance.md）**
> **状态（2026-11-23 已拍板）**：**已拍板（见[附录 C](#附录-c拍板结论)：Q1～Q7 按推荐，Q8 取“所有档位对 `gc ↔ handle(own)` 跨界环报警告”）**，待随 Wave 2 `S2.4` 开实施单；落地时须按附录 C 两项补写正文。下一行是此前的状态记录。
> **状态（2026-11-23 独立复审通过）**：**`v4` 独立复审通过（[附录 B](#附录-bv4-独立复审claude-acceptance2026-11-23)），待用户拍板 §5.2 Q1～Q7 及附录 B.3 建议新增的 Q8**；通过后作为 Wave 2 `S2.4` 前置，第 1 步随 `S2.4`、第 2 步随 `S2.7`、第 3 步随 `M0.2.3`。下一行是此前的状态记录。
> **状态（2026-11-23 `v4` 修订）**：**`v4` 修订完成，待独立复审（`claude-acceptance`）与用户拍板**。已按[阶段 2 评审](../../../tests/2026-11-02_stage2_proposals_review.md) §2（X1、X3、X6）、§3.4（B1、M1～M3、Minor ①②）及新基线 `develop` `d77dd415` 完成修订与现状实测核对（逐项对账见[附录 A](#附录-av4-修订对账表)）。2026-11-02 裁定 4（`rc_only` 发布版强环泄漏登记为 `core/00` A10 受控例外）与裁定 8 / X1（提案不预占具体码号）已定；§5.2 所列待裁定项待复审通过后交用户拍板。归批次 2C：第 1 步随 `S2.4`、第 2 步随 `S2.7`、第 3 步随 `M0.2.3`（`C99-1` / `C99-3`）。
> **历史状态**：草案 v3（2026-10-30 方向重构）；2026-11-10 核对标为未拍板待修订至 `v4`；交接单 [`T-20261122-p04-v4-revision`](../../../handoff/T-20261122-p04-v4-revision.md)。
> **规范变更级别**：A（含 L0 `core/00` A10 受控例外登记）。**本轮为提案修订阶段**：不修改 `compiler/`、现行规范卷、语料与生成物。
> **现状核对基线**：`develop` `d77dd415`（2026-11-23）。下文严格区分**实测**与**推导**：`gc` 构造器仍在 `E0109` 门禁内，凡清单解析、属性校验、门禁与名字解析类断言均给出基线实测命令与输出；`gc` 运行期语义与未实现机制均标明“推导”。
> **遵循规则**：[`AGENTS.md`](../../../../AGENTS.md) §3 铁律 1–4、7、[`spec_change_sop.md`](../../../rules/spec_change_sop.md)、[`lessons.md`](../../../rules/lessons.md)（先取舍再设计、不做过度承诺）。
> **关联规范**：[`core/00_memory_model.md`](../../specs/reference/06_memory_model_and_axioms.md) §1 / §2.2 / §11.2（A10、A16）/ §11.3（A13）、[`core/04_errors_and_effects.md`](../../specs/reference/04_errors_and_effects.md) §7.2 / §7.5、[`core/05_storage_classes.md`](../../specs/reference/07_storage_classes.md) §7、[`next/03_gc_and_managed_heap.md`](../../specs/reference/13_gc_and_managed_heap.md) §2 / §3 / §4 / §6 / §7 / §11 / §12、[`next/05_handle_and_runtime_borrow.md`](../../specs/reference/12_handle_and_runtime_borrow.md) §2.2.1 / §5.3、[`surface/02_modules_and_blueprint.md`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md) §4、[`next/08_diagnostics_registry.md`](../../specs/reference/15_diagnostics_registry.md) §2 / §4、[`next/09_attributes_registry.md`](../../specs/reference/16_attributes_registry.md) §2、[`library/builtin/marker.jni`](../../../../library/builtin/marker.jni)（[`next/10`](../../specs/reference/17_builtins_registry.md)）、[`runtime/04_gc_dual_mode_engine_rt.md`](../../specs/runtime/04_gc_dual_mode_engine_rt.md)

---

## 1. 背景、核心思路与现状实测

### 1.1 动机与两类托管堆场景

在系统编程与应用开发中，开发者对 `gc T` 托管堆的需求分为两类典型场景：

1. **高生产力业务 / 复杂图开发（对标 Go / TypeScript / C#）**：
   - 允许任意构建双向关联与强引用环，由 [`next/03`](../../specs/reference/13_gc_and_managed_heap.md) 的“**统一引用计数（无环立即析构）+ 后备标记-清扫回收环**”自动兜底。
2. **底层系统 / 游戏引擎 / 实时控制开发（对标 Swift ARC / Rust `Rc`）**：
   - 希望在生产发布版中**彻底关闭后备追踪收集器、影子栈根枚举与复合根链表（0 Tracing GC）**，只保留确定性的引用计数（无环对象在 `rc == 0` 时当场析构）；
   - 同时希望工具链在编译期与开发测试期协助发现强引用环，降低发布版发生静默强环泄漏的风险。

### 1.2 为什么不采用“编译期一刀切硬拒”与三步闭环总览

在 v1 与 v2 的推演与独立评审（历史记录见 §6）中，已验证“编译期硬性报错禁止成环”的代价：
- 若采用**纯类型图严格无环（方案 A）**，会一刀切误杀所有同构自递归结构（如 `ExprAst` 共享语法树、`ListNode` 双向链表、`SceneNode` 同构场景树），导致表达力严重受限；
- 若采用**类型图 SCC + 写检查点封锁（方案 B）**，虽然保住了只读同构 DAG，但会连坐封杀自递归类型上的所有 `mut self` 方法、侵入泛型单态化后的函数体语句检查，并在多卷规范间引入复杂的交叉规则。

因此本提案将 `gc_policy = "rc_only"` 设计为清晰的**编译期 + 调试运行期 + 发布运行期**三步闭环：
1. **编译期（静态强引用类型图扫描 $\rightarrow$ 非阻断警告 `W_GC_POTENTIAL_STRONG_CYCLE`）**：在强引用类型有向图 $G_S = (V, E_{\text{gc}} \cup E_{\text{own}})$（含 `handle(own)` / `handle(own)?` 强所有权边与四类擦除载体）上做静态 SCC 检查，对潜在成环写法给出分级**编译期警告**（不阻断编译），既提醒开发者改用 `gc(weak)` 或显式拆边，又**不误杀同构树/链表/DAG 与 `mut self` 方法**；
2. **开发调试期（Debug / `spindle test` $\rightarrow$ 域结束第 5 步残余强环检出）**：利用 [`next/03 §4.2`](../../specs/reference/13_gc_and_managed_heap.md)“无环对象必在 `rc == 0` 立即析构”的性质，在调试版域结束走完第 1–4 步（且跳过第 2.2 步封闭前后备追踪）后，对残余 $\neg\texttt{DEAD}(o) \land \text{rc}(o) > 0$ 对象子图运行 SCC 分析，输出包含类型名、引用链与分配位置的运行期诊断事件 **`GC_CYCLE_LEAK_DETECTED`**（严格模式可升级为测试失败）；
3. **生产发布期（Release $\rightarrow$ 关闭后备追踪与成环检测）**：发布版完全关闭运行期成环检测、后备标记-清扫收集器、影子栈帧登记、`composite_roots` 链表与 `trace_fn`/`detach_fn` 生成，只保留确定性 RC、按需弱表与 `KA`/`KB` 访问守卫；若运行期仍残留强引用环，其对象永不析构（登记为 `core/00` A10 受控例外，见 §2.2）。

### 1.3 基线现状实测与推导界定（`develop` `d77dd415`）

在 `develop` 提交 `d77dd415`（2026-11-23）下，对当前编译器（`cd compiler && node src/jenny.ts ...`）执行 8 组只读探针，核实 `v3`（2026-10-30）至今的新基线现状：

| 探针 | 输入与命令 | 实测结果（`d77dd415`） | 来源性质 |
| :--- | :--- | :--- | :---: |
| **P1** | `Tapestry.toml` 写 `[build]` 与 `gc_policy = "rc_only"`；`jenny check mod.jn` | 退出码 `1`，报 `E0514_INVALID_PACKAGE_MANIFEST`：`未知清单表 [build]（仅支持 [package]、[modules]、[dependencies]、[ffi]）`（对应 `compiler/src/module/package.ts:238` `ALLOWED_SECTIONS`） | **实测** |
| **P2** | `Tapestry.toml` 在 `[package]` 下写 `gc_policy = "rc_only"`；`jenny check mod.jn` | 退出码 `1`，报 `E0514_INVALID_PACKAGE_MANIFEST`：`[package] 含未知键 gc_policy`（对应 `package.ts:237` `ALLOWED_PKG_KEYS`） | **实测** |
| **P3a / P3b** | 源码含 `gc? fn() -> void`、`gc Controller`、`new gc fn[c]()`；分别跑 `jenny check` 与 `jenny parse --allow-vnext` | `jenny check` 退出码 `1`，三处分别报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`（`RefCtor` 于 `syntax/types/index.ts:24`、`NewHead` 于 `syntax/new_expr/index.ts:122`）；`jenny parse --allow-vnext` 退出码 `0`（零诊断通过，文法与 AST 已就绪） | **实测** |
| **P4** | 函数体内调用 `gc.debug_check_cycles()`；`jenny check` | 退出码 `1`，报 `E0347_UNDECLARED_NAME`（`名字 gc 未声明`）。实证 `gc` 按 [`next/00 §1.2`](../../specs/reference/01_declarations_expressions_and_control_flow.md) 与 [`surface/02 §7`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md) 第 8 条是**类型上下文关键字**而非全局保留字，值位置按普通标识符解析 | **实测** |
| **P5** | `import std.gc`；`jenny check` | 退出码 `1`，报 `E0347_UNDECLARED_NAME`（`包 std 里没有模块 gc`）。当前 `library/std/` 仅含 `env`、`fs`、`io`、`math`、`mem`、`net`、`process` 七个子模块 | **实测** |
| **P6** | 在 `pub struct Node` 上标注 `@safe("unidirectional tree")`；`jenny check` | 退出码 `1`，报 `E0112_UNKNOWN_ATTRIBUTE`（`属性 @safe 不能附着在此处（登记位置：FnDecl）`）。同时按 [`next/09 §2`](../../specs/reference/16_attributes_registry.md) 与 2026-11-19 U1 裁定，`@safe` 属“实现”类属性，禁止写入 `.jni` 蓝图 | **实测** |
| **P7** | `jenny check --gc-policy=rc_only mod.jn` | CLI 未解析 `--gc-policy` 参数（`compiler/src/jenny.ts:99-103` 仅消费 `--ai-json` 与 `--allow-vnext`，未知 `--*` 参数被过滤忽略） | **实测** |
| **P8 / P8b** | `struct Boxed { pub back: gc? Node }` 与 `struct Node { pub h: handle(own) Boxed }`；`jenny check` 与 `jenny parse --allow-vnext` | `jenny check` 仅对 `gc? Node` 报 `E0109`（`handle(own) Boxed` 已于 `S2.2` 放开门禁并正常解析检查）；`jenny parse --allow-vnext` 零诊断通过。另核对 `compiler/src/verify/predicates.ts:443` 确认 `MayContainStrongGc(handle(own) T) = NO` | **实测** |
| **其余** | `gc` 运行期 `rc`、后备追踪、域结束第 1–7 步与 `rc_only` 裁剪行为 | `gc` 尚未进入 `S2.4`–`S2.7` 实现与 `jrt` 建模，相关分析基于现行 `core/00`、`core/05`、`next/03`、`next/05` 规范条文 | **推导** |

同时核对诊断码与内建真值源（`d77dd415` 源码核实）：
- **`W0301` 已退役永不复用**：[`next/08`](../../specs/reference/15_diagnostics_registry.md) §2 第 160 行显示 `W0301`（原 `W0301_BOXED_OPTION_SUSPECT`）已于 2026-11-09 随 R15 台账 `D25` 退役；`W03xx` 现行已分配至 `W0305_UNUSED_VALUE`。
- **`FaultCode` 与 `next/08 §4` 1:1 映射**：[`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) 第 98–113 行（`P-31` 手改真值源）登记 14 个非退役故障名，经 `builtin-check` 校验一致。

---

## 2. A/B/C 三角取舍分析与 L0 受控例外推演

### 2.1 A/B/C 三角取舍（[`lessons.md`](../../../rules/lessons.md) 第 1 条）

- **A（编码心智负担低，表达力无损）**：
  - 开发者无需学习新的字段只读修饰符或受限所有权变体；
  - 同构可变树（`SceneNode`）、双向链表（`ListNode`）、共享 AST（`ExprAst`）、`mut self` 方法与泛型代码正常编写；
  - 编译期警告捕获显式强环（包括闭包强捕获宿主、`gc ↔ handle(own)` 跨界环），调试期域退出检测捕获测试路径上存活至域结束的真实强环。
- **B（形式化安全与显式 L0 边界——关闭评审 B1、M1）**：
  - **语法与静态规则正交**：不修改 `FieldDecl` 文法、不修改 `core/05 §7` 写检查点封闭集、不侵入 `next/01` 泛型定义处检查机制（与 `P-33` `NonView`/`Boxable` 完全正交）；
  - **显式 L0 受控例外（非“L0 公理零侵入”）**：按**2026-11-02 用户裁定 4**，`rc_only` 发布版因关闭后备追踪与域结束第 2.2 / 5 步清扫，导致运行期残留强引用环对象（及其持有的 `heap`/`Vec`/`String` RC 份额/`handle(own)`/`BumpArena`/非 `gc` 资源钩子）永不析构，**正式登记为 [`core/00`](../../specs/reference/06_memory_model_and_axioms.md) §11.2 `A10` 的受控例外**（完整推演见 §2.2）；核心内存安全（无 UAF / 无双重释放 / 无数据竞争，$\Omega_1 \sim \Omega_4$）不受破坏；
  - **调试期环检出边界（修正原“100% 精确 / 零漏报”口径）**：仅对**执行路径已触达、且所属堆域完整走完 `next/03 §12` 第 1–4 步**（且在 `rc_only` 调试模式下跳过第 2.2 步封闭前后备追踪、排除防御分支保留句柄表闭包）后的残余强环对象**无假阳性**；对**未覆盖代码路径**、**长期运行不结束的域**以及**已被第 2.1 步句柄表拆除顺手解开的 `gc ↔ handle(own)` 环**，域结束检出无法捕获（不承诺零漏报，详见 §3.4.1）。
- **C（实现期优化目标，遵循实测纪律）**：
  - 在 `rc_only` 的 Release 构建中，物理裁除影子栈帧压栈/出栈、`composite_roots` 双链表插拔、`trace_fn` / `detach_fn` 描述符生成与后备标记-清扫收集器；
  - 仍保留 `rc` 计数、按需弱表（`JnGcWeakTable`）与 `KA`/`KB` 隐式守卫（[`next/03 §8.6`](../../specs/reference/13_gc_and_managed_heap.md)）；
  - 具体吞吐提升、暂停消除与二进制体积收益均为**目标值（待实测，随 `M0.2.3` `C99-3` 回填）**。

### 2.2 L0 受控例外与根公理纸面推演（`spec_change_sop.md` §3 第 1 步，推导）

> **用户已定（2026-11-02 裁定 4）**：`gc_policy = "rc_only"` 发布版因关闭第 5 步追踪而产生的强引用环对象不析构，登记为 `core/00` A10 受控例外。

本节按 [`core/00 §10–§11`](../../specs/reference/06_memory_model_and_axioms.md) 逐条核对受影响的公理与根公理（均为基于现行规范条文的**纸面推导**）：

| 公理 | 常规 `cyclic` 要求 | `rc_only` 发布版影响与守恒结论 | 回填触点 |
| :--- | :--- | :--- | :--- |
| **`A10`（见证持有）** | 见证由 σ 跟踪的树形持有者持有，在持有者每个运行析构的出口恰好释放一次 | **登记为显式受控例外**：处于不可达强引用环中（或被其下游保活）的 `gc` 对象在 `rc_only` 发布版下永不进入析构出口，其内部持有的 `heap` / `Vec` / `String` 计数份额 / `handle(own)` / `BumpArena` 及非 `gc` 包装字段随之滞留至进程结束。注：按 `A12` / `E0335`，`TreeOnly` 显式 guard（`borrow T`）与冷 `Fiber` 仍被静态禁止存入 `gc` 对象或句柄载荷，隐式守卫 `KA`/`KB` 仅位于帧局部并在第 1 步随纤程终止全部释放，因此**绝不会滞留活跃借用锁或造成悬垂见证**，例外仅限于资源释放义务 | [`core/00 §11.2`](../../specs/reference/06_memory_model_and_axioms.md) `A10`、[`core/05 §7`](../../specs/reference/07_storage_classes.md) 第 17 行 |
| **`A13`（出口）** | 域结束按 `next/03 §12` 七步推进，第 2.2 步与第 5 步回收不可达环 | 同步域结束第 1、2.1、2.3、3、4、6、7 步照常执行；**第 2.2 步（封闭前后备追踪）与第 5 步（最终清扫）在 `rc_only` 发布版置为空操作**；环对象及其下游按“生命期未结束”保留（与 `A13` 推论中致命终止保留未完成项的语义同口径，不伪称已清理） | [`core/00 §11.3`](../../specs/reference/06_memory_model_and_axioms.md) `A13`、[`next/03 §12`](../../specs/reference/13_gc_and_managed_heap.md)、[`core/05 §7`](../../specs/reference/07_storage_classes.md) 第 14 行 |
| **`A16`（强共享边守恒）** | 活对象的 `rc` 精确等于存活强持有位置数；追踪兜底的存储须保证跨安全点根可达 | `rc` 精确增减、溢出报 `REFCOUNT_OVERFLOW` 与 `rc == 0` 立即析构全部保持不变；因关闭后备追踪，不再需要影子帧与 `composite_roots` 根枚举义务；不可达强环对象永不拆边，`rc > 0` 维持不变，不破坏任何存活对象的等式 | [`core/00 §11.2`](../../specs/reference/06_memory_model_and_axioms.md) `A16`、[`core/05 §7`](../../specs/reference/07_storage_classes.md) 第 10 行 |
| **$\Omega_1$（生命周期完整）** | 无 UAF、无双重释放、类型完整 | **成立**：无环对象由精确 `rc` 保证回收不早于最后强引用；环对象永不析构、永不入 `pending_free`、地址永不复用；若仍有外部弱引用指向环对象，`upgrade()` 返回的是尚未析构的完整存活对象，无 UAF | [`core/05 §7`](../../specs/reference/07_storage_classes.md) 第 17 行 |
| **$\Omega_2$（内容稳定）** | 借用期间内容不被别名破坏 | **成立**：`KA`/`KB` 隐式守卫、写检查点 E-1 与 `RUNTIME_BORROW_VIOLATION` 原样保留，不因 `rc_only` 裁剪 | 同上 |
| **$\Omega_3$（地址与视图）** | 地址稳定、视图有效 | **成立**：非移动地址恒定与 `E0215` 禁创视图均不变 | 同上 |
| **$\Omega_4$（数据竞争自由）** | 域绑定不跨线程 | **成立**：`gc` 一族仍无条件 `¬Send ∧ ¬Sync`（`E0704`），域隔离不变 | 同上 |

**推演结论（成立，带显式受控例外）**：`rc_only` 发布版的全部风险严格收敛为**确定性内存/资源泄漏与残余环中非 `gc` 字段用户钩子不运行**，不引入任何 UAF、双重释放、类型混淆或数据竞争。

---

## 3. 核心设计

### 3.1 三档 `gc_policy` 策略与 `Tapestry.toml` `[build]` Schema

#### 3.1.1 三档策略矩阵

在包清单 `Tapestry.toml` 的 `[build]` 表及编译器 CLI（`--gc-policy=<mode>`）提供三档规范策略，**全规范与运行时统一使用 `"cyclic" | "rc_only" | "forbid"`**（不再使用历史草案中出现过的 `"acyclic"` 或 `"tracing"`）：

| 策略档位 | 编译期静态行为 | 调试版运行期（Debug / `spindle test`） | 发布版运行期（Release） | 对标场景 |
| :--- | :--- | :--- | :--- | :--- |
| **`cyclic`**（默认） | 常规 `next/03` 检查；**对 `gc ↔ handle(own)` 跨界强环仍报 `W0308_GC_POTENTIAL_STRONG_CYCLE`**（附录 C Q8 拍板补正） | `rc == 0` 立释 + 后备追踪回收环（按 `next/03 §6` / `§12`） | `rc == 0` 立释 + 影子栈/复合根 + 后备追踪自动回收环 | Go / 业务应用 / 复杂图快速开发 |
| **`rc_only`** | **开启 §3.3 强引用类型图 $G_S$ 静态检查，对纯 `gc` 强环与跨界强环均报非阻断警告 `W0308_GC_POTENTIAL_STRONG_CYCLE`**（级别 2 同构自递归可用 `warn_gc_self_cycles = false` 静默） | `rc == 0` 立释 + **关闭第 2.2 步与运行期后备追踪** + **域结束第 5 步环检出，报轻微级运行期诊断事件 `GC_CYCLE_LEAK_DETECTED`（§3.4）** | **完全关闭成环检测与后备追踪（0 Tracing GC）**：裁除影子栈、复合根、`trace_fn`/`detach_fn`、标记-清扫器与 `debug_live_list`；第 2.2 步与第 5 步为空操作（§3.5，登记为 `A10` 受控例外） | Swift ARC / Rust `Rc` / 游戏与系统开发 |
| **`forbid`** | **任何 `gc` 构造器类型（`gc T` / `gc? T` / `gc(weak) T` / `gc dyn` / `gc fn`）或 `new gc` 表达式直接报编译错误 `E0520_GC_FORBIDDEN_BY_POLICY`** | 无 `gc` 运行时 | **0 Managed Heap**：裁除全部 `gc` 运行时（含 `rc`、弱表、`KA`/`KB`） | Rust `no_std` / 硬实时 / 内核模块 |

> **术语与生命周期边界说明**：
> 1. **`rc_only` 发布版是“0 Tracing GC”，而非“0 GC 域运行时开销”**：`rc_only` 发布版仍保留 `gc T` 的引用计数 `rc`、按需弱引用侧表（`JnGcWeakTable`）以及经 `gc` 路径借用时的隐式守卫 `KA`/`KB`（[`next/03 §8.6`](../../specs/reference/13_gc_and_managed_heap.md)）；若需将上述开销全部清零，须使用 `forbid`；
> 2. **立即析构 vs 物理内存归还时机**：`rc_only` 下所有无环对象在最后一个强引用消失（`rc == 0`）时**当场确定性析构**（置 `DEAD`、失效弱表项、运行合成析构、推入 `pending_free` 待归还队列，[`next/03 §4.2`](../../specs/reference/13_gc_and_managed_heap.md)）；物理内存归还时机仍遵循 [`next/03 §4.3`](../../specs/reference/13_gc_and_managed_heap.md)（分配失败前与域结束第 6 步必排空）。

#### 3.1.2 `Tapestry.toml` `[build]` 表 Schema 与 `E0514` 校验（回填 [`surface/02 §4.3`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md)）

现行 `surface/02 §4.3` 仅定义 `[package]`、`[modules]`、`[dependencies]`、`[ffi]` 四张表（实测 P1 显示写 `[build]` 当前报 `E0514`）。本提案在 `surface/02 §4.3` 增补可选顶层表 **`[build]`**：

```toml
[build]
# 托管堆收集策略：缺省 "cyclic"；合法取值封闭为 "cyclic" | "rc_only" | "forbid"
gc_policy = "rc_only"
```

校验规则（违者一律报现行错误码 **`E0514_INVALID_PACKAGE_MANIFEST`**，由 `compiler/src/module/package.ts` 解析期拦截）：
1. **封闭键集合**：`[build]` 表首版允许的键为 `gc_policy`（以及若 §5.2 Q4 采纳推荐方案 A 时的同构自环提示开关，如 `warn_gc_self_cycles: bool`）；出现未知键报 `E0514`；
2. **类型与取值校验**：`gc_policy` 必须为字符串字面量，且取值严格属于 `{"cyclic", "rc_only", "forbid"}`；非法类型（整数/布尔/数组）或非法字符串（如 `"tracing"`、`"acyclic"`、空串）报 `E0514`；
3. **重复声明拦截**：同一 `Tapestry.toml` 内重复出现 `[build]` 表或重复键 `gc_policy` 报 `E0514`；
4. **CLI 覆盖与无清单单文件模式**：
   - CLI 提供 `--gc-policy=<cyclic|rc_only|forbid>`，优先级高于根包 `Tapestry.toml` 的 `[build].gc_policy`；CLI 传入非法值直接报命令行参数错误并退出码非零；
   - 无清单单文件模式（`surface/02 §4.1`）缺省有效策略为 `"cyclic"`，可通过 CLI `--gc-policy` 切换。

---

### 3.2 跨包有效策略、编译缓存键与二进制 ABI 一致性铁律

由于 `rc_only`（Release）不生成函数入口/出口的影子栈帧登记指令（`shadow_top`）与复合根链表插拔指令，而 `cyclic` 依赖影子栈和复合根进行后备标记-清扫（推导）：
> **⚠️ 二进制安全禁令**：若在 `cyclic` 目标中混链了以 `rc_only` 编译的目标文件（其函数栈帧未把局部 `gc` 变量登记到 `shadow_top`），当 `cyclic` 运行时触发后备追踪时，那些函数栈上的存活 `gc` 对象会因漏根而被误判为白对象回收，导致 **UAF**。

因此强制规定：
1. **全目标统一有效策略（Target-Wide Effective Policy）**：最终构建目标的有效 `gc_policy` 由根包（或 CLI `--gc-policy`）唯一决定，被链接的全部可达依赖包与泛型单态化实例均按该有效策略生成代码；
2. **根包与依赖包策略交互矩阵**：

| 根包有效策略 | 依赖包自身 `[build].gc_policy` | 编译与代码生成行为 |
| :--- | :--- | :--- |
| `cyclic` | 省略 / `cyclic` / `rc_only` | 按 `cyclic` 生成（含影子栈与复合根，确保 ABI 安全）；若依赖包自身声明 `rc_only`，对该依赖包独立 `jenny check` 时照常发出 `W_GC_POTENTIAL_STRONG_CYCLE` |
| `cyclic` / `rc_only` | `forbid` | 额外维持对该依赖包自身源码的 `E_GC_FORBIDDEN_BY_POLICY` 禁用约束（守卫库作者“零 GC”承诺），链接仍按根包有效策略 |
| `rc_only` | 省略 / `cyclic` / `rc_only` | 全目标（含依赖包及其泛型单态化实例）按 `rc_only` 生成并纳入 $G_S$ 跨包强引用类型图扫描 |
| `forbid` | 任意 | **全目标禁 `gc`**：不仅根包，凡被根包可达依赖的模块/单态化实例中出现 `gc` 类型或 `new gc` 均报 **`E_GC_FORBIDDEN_BY_POLICY`**（避免“根包号称 0 Managed Heap 却隐式链入整套 GC 运行时”；此项入 §5.2 Q7 待拍板） |

3. **缓存键强制纳入 `(gc_policy, build_profile)`**：编译缓存（`.jncache`）、泛型单态化缓存、模块派生摘要（`.jnsum`）与目标码 ABI 指纹必须将 `(gc_policy, build_profile)` 纳入主键；切换策略或调试/发布档位时自动失效旧产物，禁止混链不同策略的目标码。

---

### 3.3 编译期机制：`rc_only` 强引用类型图 $G_S$ 与 `W_GC_POTENTIAL_STRONG_CYCLE`

#### 3.3.1 强引用类型有向图 $G_S = (V, E_{\text{gc}} \cup E_{\text{own}})$（关闭评审 M3 / X3）

> **为什么不能复用 `MayContainStrongGc(T)` 代替 $G_S$ 建边？**
> 按已落地的 `P-20`（`next/03 §3.2` 第 5 类与 `compiler/src/verify/predicates.ts:443` 实测），整张句柄表是域级复合根，因此 `MayContainStrongGc(handle(own) U) = false`（`trace_fn` 不穿透主柄）。但主柄 `handle(own) U` 仍是 `UniqueMove ∧ NeedsDrop` 的**唯一所有权强边**——只有主柄析构时，`U` 才被销毁并释放其持有的 `gc` 强引用。因此 `gc O → handle(own) T → T → gc O` 是真实的运行期强引用环（详见 §3.3.3），必须纳入 $G_S$ 的强边集！

编译器在单态化后构造有向图 $G_S = (V, E_{\text{gc}} \cup E_{\text{own}})$（注：按附录 C Q8 拍板，含 `gc ↔ handle(own)` 跨界强环的检查在**全部 `gc_policy` 档位**均执行，纯 `gc` 强环检查在有效策略为 `rc_only` 时执行）：

- **顶点集 $V$**：
  - 全部具名复合类型实例（单态化后的 `struct`、`enum`）；
  - 四类堆/托管擦除载体：`gc fn(Sig)`、`heap fn(Sig)`、`gc dyn Trait`、`heap dyn Trait`（同签名/同 Trait 实体合并为一个载体顶点；按 `P-33`，内建自动标记特征不可作 `dyn`，不形成载体顶点）。
- **两类有向强边 $E = E_{\text{gc}} \cup E_{\text{own}}$**：
  1. **强托管边 $E_{\text{gc}}$**（涉及托管堆 `rc` 计数的强边）：
     - 若类型 $T$ 直接持有字段/变体载荷 `gc U` 或 `gc? U`（或经元组、`[N]X`、`X?`、`X ! E`、白盒容器 `Vec`/`SlotBuf`/`VecDeque`/`HashMap`/`LruCache` 直接包含 `gc U`/`gc? U`），添加边 $T \xrightarrow{\text{gc}} U$；
     - 若类型 $T$ 持有 `gc fn(Sig)` / `gc? fn(Sig)` 或 `gc dyn Trait` / `gc? dyn Trait`（含经容器/包装持有），添加边 $T \xrightarrow{\text{gc}} \text{Carrier}$；
     - 对每处 `new gc fn[caps](...)` 捕获点：对每个被捕获变量的类型 $C_i$，按其字段/包装展开，若强持有目标 $U$ 则添加 $\text{gc fn}(Sig) \xrightarrow{\text{gc/own}} U$；对每处具体类型 $C$ 擦除为 `gc dyn Trait` 的擦除点，添加 $\text{gc dyn Trait} \xrightarrow{\text{own}} C$。
  2. **强拥有穿透边 $E_{\text{own}}$**（本身不计 `rc`，但控制目标析构与子边释放的强所有权边）：
     - 若类型 $T$ 经内联结构体/枚举载荷、元组、`[N]X`、`X?`、`X ! E`、`heap U` / `heap? U`、**主柄 `handle(own) U` / `handle(own)? U`（X3 补齐）**、或白盒容器（`Vec`/`SlotBuf`/`VecDeque`/`HashMap`/`LruCache`）持有 $U$，添加边 $T \xrightarrow{\text{own}} U$；
     - 对 `heap fn(Sig)` / `heap dyn Trait`：若 $T$ 持有它们则添加 $T \xrightarrow{\text{own}} \text{Carrier}$；在捕获点/擦除点同样添加从载体到具体捕获/被擦除类型的边。
- **明确不进入 $E$ 的非强边**：
  - **`gc(weak) U`**（弱引用不计 `rc`，不阻碍析构；2026-11-27 Wave 2 `Q5` 拍板已内建 `null`、禁写 `gc(weak)? U`）；
  - **弱柄 `handle U`**（`TrivialCopy`，无销毁权，不控制对象寿命）；
  - **`arena U` / `arena(mut) U` / `arena str` / `arena []U` / `BumpArena`**（`ArenaStorable` 禁止含 `gc` 与 `NeedsDrop`，arena 与 gc 完全解耦）；
  - **`raw U`**（外源裸指针，无所有权）；
  - **`shared(mode, weak) U`**（弱共享引用；注：`shared(mode) U` 要求 `Send`，而 `gc` 族无条件 `¬Send`，静态不可含 `gc`）。

#### 3.3.2 Tarjan SCC 判定条件与两级诊断提示

编译器在 $G_S = (V, E_{\text{gc}} \cup E_{\text{own}})$ 上运行 Tarjan 强连通分量（SCC）算法。**仅当一个强连通分量 $C$（或单节点自环 $T \to T$）内部包含至少一条强托管边 $e \in E_{\text{gc}}$ 时**，发出编译期非阻断警告 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（2026-11-27 `S2.4-0` 于 `next/08` 按 `W03xx` 下一空号分配，**未复用已退役的 `W0301`**；按附录 C Q8：含 `handle(own)` 边的跨界强环在全部 `gc_policy` 档位均报，纯 `gc` 强环仅在 `rc_only` 档位报）。

> **为什么要求环内至少含一条 $E_{\text{gc}}$ 边？**
> 仅由 $E_{\text{own}}$ 构成的递归类型（如 `struct Tree { left: heap? Tree }` 或 `struct HNode { next: handle(own)? HNode }`）完全不涉及托管堆 `rc`，由词法所有权或句柄表第 2.1 步处理，不应被 `rc_only` 误报。

命中后按形态分为两级提示文案（均归属同一警告码 `W_GC_POTENTIAL_STRONG_CYCLE`）：

1. **级别 1（高置信度强环：跨类型环 / 闭包强捕获宿主环 / `gc ↔ handle(own)` 跨界环）**：
   - **情形 A（闭包强捕获宿主）**：如 `Controller` 持有 `on_event: gc? fn() -> void`，且某处 `new gc fn[copy c]() -> void { ... }` 强捕获了 `c: gc Controller`（环路 `Controller --gc--> gc fn() -> void --gc--> Controller`；按 Wave 2 Q10 显式写 `copy c`）；
   - **情形 B（异构父子互持强引用）**：如 `Document` 持有 `Vec<gc Page>`，而 `Page` 持有强引用 `doc: gc Document`；
   - **情形 C（`gc ↔ handle(own)` 跨界强环，X3 新增；Q8 全档位均报）**：如 `gc Node` 持有 `handle(own) Boxed`，而 `Boxed` 持有 `gc? Node`（环路 `Node --own(handle(own))--> Boxed --gc--> Node`）；
   - **文案与修复建议**：打印最短代表性环路链条及每条边的字段/捕获点位置，提示将回边改为 `gc(weak)`（或句柄侧改为弱柄 `handle` / 显式置 `null` 拆边）。
2. **级别 2（同构自递归注意提示：仅由单节点自环 $T \xrightarrow{\text{gc}} T$ 构成，且 $T$ 不属于任何含其他顶点的 SCC；仅 `rc_only` 报）**：
   - **情形 D（同构自递归类型）**：如 `ListNode { prev: gc(weak) ListNode, next: gc? ListNode }`、`SceneNode { parent: gc(weak) SceneNode, children: Vec<gc SceneNode> }`、`ExprAst { left: gc? ExprAst, right: gc? ExprAst }`（按 Wave 2 Q5，`gc(weak)` 已内建 `null`）；
   - **文案定位**：提示该类型存在自递归强 `gc` 边（若运行期将父/祖先节点写入子孙字段将形成强引用环），调试版将在域结束第 5 步自动检出存活残余环。

#### 3.3.3 示例与 `gc ↔ handle(own)` 跨界泄漏边界（关闭评审 X3）

**示例 1：闭包强捕获宿主环（编译期触发 `W_GC_POTENTIAL_STRONG_CYCLE` 级别 1）**

```jenny fragment
pub struct Controller {
    pub on_event: gc? fn() -> void,
}

pub fn bind_leaky(c: gc Controller) -> void {
    // ⚠️ 编译期警告 W_GC_POTENTIAL_STRONG_CYCLE（级别 1）：
    // 闭包 `gc fn() -> void` 强捕获了 `c: gc Controller`，与 `Controller.on_event` 构成潜在强引用环：
    //   Controller --(on_event: gc?)--> gc fn() -> void --(capture c: gc)--> Controller
    // 建议：改为 `val weak_c: gc(weak) Controller = c.weak()` 再以 `new gc fn[copy weak_c]() -> void { ... }` 捕获（Wave 2 Q10）。
    c.on_event = new gc fn[copy c]() -> void {
        return
    }
}
```

**示例 2：`gc ↔ handle(own)` 跨界强环与泄漏边界（X3 新增）**

```jenny fragment
pub struct Boxed {
    pub back: gc? Node,                // 强托管边：Boxed --(gc)--> Node
}

pub struct Node {
    pub owned: handle(own)? Boxed,     // 强拥有穿透边：Node --(own: handle(own))--> Boxed
}

pub fn make_cross_domain_cycle() -> void ! HandleError {
    // ⚠️ 编译期警告 W_GC_POTENTIAL_STRONG_CYCLE（级别 1）：
    //   Node --(owned: handle(own)?)--> Boxed --(back: gc?)--> Node
    // 建议：将 `Boxed.back` 改为 `gc(weak) Node`（内建 null，Q5），或将 `Node.owned` 改为弱柄 `handle Boxed`（主柄留在外部容器）。
    val n: gc Node = new gc Node { owned: null }
    val h: handle(own) Boxed = new handle Boxed { back: n }
    n.owned = own h
} // 函数退出：局部 `n` 离开，但句柄表中的 `Boxed` 仍持有 `n` 的强引用（n.rc == 1），
  // 而 `Boxed` 的主柄 `h` 藏在 `n.owned` 中，唯有 `n` 析构才会释放 `h` —— 双方互锁！
```

**`gc ↔ handle(own)` 跨界环的泄漏边界说明（须同步回填 [`next/05`](../../specs/reference/12_handle_and_runtime_borrow.md) 与 [`next/03`](../../specs/reference/13_gc_and_managed_heap.md)，推导）**：
1. **域存续期间（`cyclic` 与 `rc_only` 均无法自动回收）**：按 [`next/03 §3.2`](../../specs/reference/13_gc_and_managed_heap.md) 第 5 类，整张句柄表在域存续期间作为复合根，因此即使在默认 `cyclic` 模式下，常规运行期后备追踪也会将 `Boxed` 视为根、继而标记 `n` 为存活，该环在域存续期间永不被回收；在 `rc_only` 下同样持续泄漏；
2. **域结束阶段（第 2.1 步意外拆开）**：域进入 [`next/03 §12`](../../specs/reference/13_gc_and_managed_heap.md) 第 2.1 步时，句柄表进入 `Destroying` 并按表项序号析构 `Boxed`，从而执行 `Boxed.back` 的 `release`，使 `n.rc` 归零并当场析构（其合成析构再触碰 `n.owned` 时因该表项已处理而静默忽略，见 `next/05 §2.2.1` 第 4 条）；
3. **关键推论**：因为 `gc ↔ handle(own)` 环已在第 2.1 步被句柄表拆除顺手打破，它**不会残留在第 5 步的 `debug_live_list` 中**，调试期第 5 步域退出检测抓不到它！这正是静态图 $G_S$ 必须把 `handle(own) U` / `handle(own)? U` 纳入 $E_{\text{own}}$ 并由编译期 `W_GC_POTENTIAL_STRONG_CYCLE` 提前拦截的根本原因。

#### 3.3.4 同构自递归提示的抑制方式（对齐 [`next/09`](../../specs/reference/16_attributes_registry.md) 单一真值源，关闭评审 Minor ②）

`v3` 曾含糊提到“可在结构体上标注属性静默同构自环提示”，但经 `d77dd415` 核对存在两项硬约束：
- **实测（P6）**：现行 [`next/09 §2`](../../specs/reference/16_attributes_registry.md) 中 `@safe` 的登记位置仅限 `FnDecl`（`P-07 §3.4` 拍板后扩至 `Stmt`，仍不含 `StructDecl`/`EnumDecl`），标注在 `struct` 上直接报 `E0112_UNKNOWN_ATTRIBUTE`；
- **规范约束（2026-11-19 U1 裁定，[`surface/02 §1`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`next/09 §3`](../../specs/reference/16_attributes_registry.md) 第 6 条）**：`@safe` 属于**实现属性**，禁止出现在 `.jni` 蓝图上（报 `E0112`），而 `pub struct` 的权威声明恰恰位于 `.jni` 蓝图。

因此本版给出明确方案（入 §5.2 Q4 待拍板）：
- **方案 A（推荐：不新增属性、不修改 `next/09`，零源码侵入）**：
  - 首版**不新增任何属性**，也**不将 `@safe` 扩展到 `StructDecl`/`EnumDecl`**（避免打破 U1“实现属性不入 `.jni`”的边界）；
  - 对级别 2（纯同构自递归 `T -> T`）提示，通过 `[build]` 可选布尔键 `warn_gc_self_cycles = false`（缺省 `true`）或 CLI `--allow-gc-self-cycles` 统一静默，而不影响级别 1（跨类型环、闭包环、`gc ↔ handle(own)` 环）的高置信度警告；
  - 若 `S2.4` 实测后发现工程上确有按单个类型精确豁免的需求，再另案设计专用于类型声明的**声明属性**并走 `next/09` 单一真值源登记。
- **方案 B（备选：扩展 `@safe("理由")` 附着位置至 `StructDecl`/`EnumDecl`）**：
  - 在 `next/09` 扩增 `@safe` 的附着位置，并将 `W_GC_POTENTIAL_STRONG_CYCLE`（仅限级别 2 同构自递归）并入 `P-07 §3.4` 的可消除警告封闭集合；
  - **代价**：须同步修订 `next/09` 与 `surface/02 §1` 的 U1 分类规则（允许 `StructDecl` 上的 `@safe` 出现在 `.jni` 或仅在 `.jn` 重述），复杂度与配对检查 `E0114` 耦合度较高。

---

### 3.4 调试版运行期机制：域退出第 5 步环检出与 `GC_CYCLE_LEAK_DETECTED`（关闭评审 M1、Minor ①②）

在 `gc_policy = "rc_only"` 的**开发调试构建（Debug Build / `spindle test` / `jrt`）**下，运行时保留轻量残余环检出器；在**生产发布构建（Release Build）**下完全裁除。

#### 3.4.1 域退出第 5 步无假阳性的前提与盲区边界（关闭评审 M1、X6，推导）

根据 [`next/03 §4.2`](../../specs/reference/13_gc_and_managed_heap.md) 与 [`core/00 A16`](../../specs/reference/06_memory_model_and_axioms.md)：
- 凡未参与强引用环的 `gc` 对象，在最后一个外部强持有位置消失时 `rc` 立即归零并当场执行析构（置 `JN_GC_FLAG_DEAD`、从 `debug_live_list` 摘除、进入 `pending_free`）；
- 在 `rc_only` 调试模式下，堆域按 [`next/03 §12`](../../specs/reference/13_gc_and_managed_heap.md) 执行域结束协议时，**必须跳过第 2.2 步（封闭前后备追踪）**（否则第 2.2 步会提前回收常规强环，导致第 5 步漏检）；
- 当且仅当域完整跑完第 1 步（终止全部纤程与 `FiberLocal`）、第 2.1 步（句柄表进入 `Drained`）、第 2.3 步（析构 `@tls static`）、第 3 步（撤销根登记）、第 4 步（封闭域入口）进入**第 5 步**，且排除第 2.1 步极罕见防御分支可能保留的句柄表复合根闭包 $R_{\text{kept}}$（合法程序中 $R_{\text{kept}} = \emptyset$）之后：
  $$\forall o \notin R_{\text{kept}}:\quad \neg\texttt{DEAD}(o) \land \text{rc}(o) > 0 \;\Longleftrightarrow\; o \text{ 属于本次运行中存活至域结束的不可达强引用环（或其强引用下游）}$$
  在此前提下，第 5 步的检出结果**无假阳性**。

**必须明示的三类边界（不承诺“100% 精确”或“零漏报”）**：
1. **未覆盖执行路径**：开发测试未执行到的分支中若隐藏成环逻辑，域结束检测无法发现；
2. **长生命周期不结束的域**：常驻主线程或长期不退出的 `StrandSerial` 域，在域结束之前不会触发第 5 步检出（须通过单元测试的短生命周期域或可优雅退出的压测环境覆盖）；
3. **域结束前已被拆开的环**：包括用户代码手动置 `null` 拆开的临时环，以及在第 2.1 步被句柄表销毁顺手拆开的 `gc ↔ handle(own)` 跨界环（§3.3.3，由编译期 `W_GC_POTENTIAL_STRONG_CYCLE` 兜底）。

#### 3.4.2 调试元数据、诊断事件规范与严格模式（关闭评审 Minor ①）

原 `v3` 使用的 `W_RT_GC_CYCLE` 不符合 [`next/08`](../../specs/reference/15_diagnostics_registry.md) 的码名体系（`W0xxx` 仅限编译期警告；运行期故障与诊断事件统一登记在 `next/08 §4`，采用无前缀的大写蛇形名，如 `HANDLE_DESTROY_WITH_LIVE_GUARD`，级别按 [`core/04 §7.2`](../../specs/reference/04_errors_and_effects.md) 分为致命 / 可恢复 / **轻微**）。

本版将其规范化为 **`GC_CYCLE_LEAK_DETECTED`**：

| 字段 | 登记内容（方案 A，推荐；入 §5.2 Q5 待拍板） |
| :--- | :--- |
| **运行期名** | `GC_CYCLE_LEAK_DETECTED`（登记于 [`next/08 §4`](../../specs/reference/15_diagnostics_registry.md)，取代原 `W_RT_GC_CYCLE`） |
| **级别** | **`轻微`**（对齐 [`core/04 §7.2`](../../specs/reference/04_errors_and_effects.md)：“只损失资源，不影响任何存活值的语义”；与 `HANDLE_DESTROY_WITH_LIVE_GUARD` 完全同级） |
| **状态 / 定义处** | `vnext`（随 `S2.7` 落地）/ `next/03 §12`（及新增 `gc_policy` 节） |
| **`FaultCode` 联动（`P-31`）** | 按 [`core/04 §7.5`](../../specs/reference/04_errors_and_effects.md) 第 490 行，`FaultCode` 与 `next/08 §4` 非退役故障名 1:1 对应；若采用方案 A，须在 [`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) `pub enum FaultCode` 同步新增 `GcCycleLeakDetected` 并跑 `builtin-sync` |
| **触发条件** | `gc_policy = "rc_only"` 的 Debug / 测试运行期，域结束第 5 步（跳过第 2.2 步且排除防御分支保留闭包后）`debug_live_list` 非空 |

**调试期检测流程与输出格式（推导）**：
1. **调试分配元数据（仅 Debug / `jrt` 存在，Release 构建 0 字节）**：每个存活 `gc` 对象关联 `{ alloc_file, alloc_line, alloc_col, debug_next, debug_prev }`，挂入 `JnGcHeapDomain` 的 `debug_live_list` 双链表；`rc == 0` 置 `DEAD` 时 O(1) 摘除；Debug 构建保留类型只读 `trace_fn` 与 `detach_fn` 供诊断与干净退出；
2. **第 5 步成环分析与输出**：若排除防御分支保留闭包后 `debug_live_list` 非空，运行时在该子图上沿 `trace_fn` 运行 Tarjan SCC，找出所有核心环分量（$|\text{SCC}| \ge 2$ 或带自环 $|\text{SCC}| = 1$）及其保活下游数量，按 [`core/04 §7.2`](../../specs/reference/04_errors_and_effects.md) 要求只输出逻辑源码点位（不使用裸地址）：
   ```text
   fault[minor: GC_CYCLE_LEAK_DETECTED]: runtime strong reference cycle remained at domain exit in `rc_only` debug mode (2 objects in 1 cycle, 0 downstream):
     cycle #1:
       [1] gc SceneNode (rc = 1, allocated at src/scene_tree.jn:48:16)
           |  strong reference via `SceneNode` ->
       [2] gc SceneNode (rc = 1, allocated at src/scene_tree.jn:49:16)
           +- strong reference via `SceneNode` -> back to [1] (src/scene_tree.jn:48:16)
     = note: in `rc_only` release builds, backup cycle collection is disabled (core/00 A10 controlled exception) and these objects will never be freed.
     = help: use `gc(weak)` for back references or break cyclic links before dropping.
   ```
3. **测试严格模式联动**：对齐现行 `jenny run --strict-handles`（`compiler/src/jenny.ts:45`）与 `core/04 §7.2`“轻微级可选严格模式按可恢复处理”的机制，在 `spindle test` / `jenny run` 中默认记录 `GC_CYCLE_LEAK_DETECTED` 诊断事件并继续执行，开启 **`--strict-gc-cycles`**（或 `spindle test --deny-runtime-cycles`）时按可恢复级/测试失败拦截，供 CI 门禁使用；
4. **报告后清理动作（见 §3.5 差异契约与 §5.2 Q3）**：推荐报告完毕后，调试运行时按 `next/03 §12` 第 5 步执行拆边与原生 teardown，以保证测试进程与 ASan/LSan 干净退出（该步骤带来的与发布版的可观察差异见 §3.5 明文契约）。

#### 3.4.3 关于原 `gc.debug_check_cycles()` 的处置（关闭评审 Minor ②）

`v3` §3.4.2 曾提及“按需调用 `gc.debug_check_cycles()`”，经核对存在两项根本问题：
1. **语法与模块归属问题（实测 P4、P5）**：`gc` 是类型上下文关键字（`next/00 §1.2`），值位置按普通标识符解析，裸写 `gc.debug_check_cycles()` 实测报 `E0347_UNDECLARED_NAME`；且 `surface/02 §7` 第 8 条明确构造器词不在值命名空间保留（可作局部变量名），不应将其做成全局免导入模块名；当前 `library/std/` 也不存在 `std.gc` 模块（实测 P5 报 `E0347`）；
2. **算法前提矛盾（推导）**：域退出第 5 步能**无需影子栈**直接扫描 `debug_live_list`，依赖的是“第 1–4 步已释放全部外部根”。而在**程序运行中途**任意点调用手动查环函数时，所有正常存活的无环对象同样驻留在 `debug_live_list` 中且 `rc > 0`——若无影子栈与复合根，根本无法区分“仍从栈可达的活对象/活环”与“已不可达的泄漏环”，除非在调试运行时额外实现试删除（trial-deletion，而 `next/03 §4.4` 明确将该算法排除在 `next/03` 首版之外）或保留全套影子栈/复合根！

因此本版明确处置（入 §5.2 Q6 待拍板）：
- **方案 A（推荐）：将运行中途手动查环 API 移出 `v0.2`（`S2.7`）首版**。`S2.7` 只实现域退出第 5 步自动检出（不新增任何内建或 `std.gc` 模块，不引入试删除算法）；待 `v0.3` 建设 `library/std v1` 时，若长生命周期服务的在线诊断成为真实痛点，再按 `library/std/gc/mod.jni`（`import std.gc` → `gc.debug_check_cycles()` 或 `std.gc.debug_check_cycles()`，显式说明其试删除或调试根枚举前提）独立提案；
- **方案 B（备选）**：在 `S2.7` 中新增 `library/std/gc/mod.jni` 导出 `pub fn debug_check_cycles() -> i64`（受 `import std.gc` 引入，并在 `gc_policy = "forbid"` 下报错），调试运行时对 `debug_live_list` 实现离线试删除查环器（仅在 Debug 生效，Release 恒为空操作返回 `0`）。

---

### 3.5 发布版运行期（Release Build）裁剪与调试/发布可观察行为差异契约（关闭评审 B1、M2）

#### 3.5.1 Release 裁剪清单（推导，落地于 `M0.2.3` `C99-1` / `C99-3`）

当 `gc_policy = "rc_only"` 以 Release 模式编译时，编译器与 `libjenny_rt` 执行以下裁除：
1. **编译期完全关闭生成**：
   - 不生成任何函数栈帧的影子栈推入/弹出代码（`shadow_top`）；
   - 不生成任何复合根双链表插拔代码（`composite_roots`）；
   - 不生成任何类型的 `trace_fn` 与 `detach_fn` 函数体；
   - 不附加任何 Debug 分配源码位置元数据或 `debug_live_list` 链表操作。
2. **运行期完全关闭**：
   - 分配路径（`new gc T`）永不触发整堆标记-清扫收集（无 GC 追踪停顿）；
   - 域结束第 2.2 步（封闭前后备追踪）与第 5 步（最终清扫）均为空操作；
   - 运行期只执行纯粹的 `rc++` / `rc--`（归零立即析构）、按需弱表查询与 `KA`/`KB` 访问守卫。

#### 3.5.2 调试版 vs 发布版可观察行为差异契约（关闭评审 M2）

以下行为差异必须写入 [`next/03`](../../specs/reference/13_gc_and_managed_heap.md) 作为启用 `gc_policy = "rc_only"` 时的**显式接受契约**：

| 运行期情形 | `rc_only` 调试版（Debug / `spindle test`） | `rc_only` 发布版（Release） | 差异定性 |
| :--- | :--- | :--- | :--- |
| **无环对象（含弱回指树/DAG 与已手动拆开的环）** | `rc == 0` 当场确定性析构，按 LIFO/迭代队列执行非 `gc` 字段钩子 | **与调试版完全一致** | **零差异** |
| **`gc ↔ handle(own)` 跨界环（无附加纯 `gc` 环）** | 域存续期持续泄漏；域结束第 2.1 步句柄表销毁 `Boxed` 时使 `gc` 归零当场析构 | **与调试版完全一致**（第 2.1 步仍执行） | **零差异**（但域存续期均泄漏，靠编译期警告提前拦截） |
| **存活至域结束的纯 `gc` 强引用环（或其强引用下游）** | 第 5 步先输出 `GC_CYCLE_LEAK_DETECTED` 诊断事件，随后按 `next/03 §12` 第 5 步拆边并执行原生 teardown——**会运行环上非 `gc` 字段（如文件/连接包装）的用户 `drop` 钩子并释放原生资源**（若 §5.2 Q3 采纳推荐方案） | 第 5 步为空操作——**环对象永不析构，其持有的 `heap` / `Vec` / `String` 份额 / `handle(own)` / `BumpArena` 永不释放，且非 `gc` 字段的用户 `drop` 钩子永不运行**（`core/00` A10 受控例外） | **显式接受的可观察行为差异（M2）** |

> **工程红线**：启用 `rc_only` 的项目不得依赖调试版第 5 步拆边期间触发的任何用户 `drop` 副作用（如刷盘、关闭套接字、写审计日志）；所有必须在域结束前运行的清理逻辑，须确保对象无环（由 `rc == 0` 触发）或经显式 `close()` 执行。

---

## 4. 正反例对照、实施拆分、触点清单与回测反查

### 4.1 规范性正反例对照表（`spec_change_sop.md` §3 第 1 步）

| # | 场景 | 现状（`d77dd415` 检查器 / `jrt`） | 落地后（检查器 / `jrt` / C99） | 对应步骤 |
| :-: | :--- | :--- | :--- | :-: |
| 1 | `Tapestry.toml` 写 `[build]` + `gc_policy = "rc_only"` | **实测（P1）**：检查器报 `E0514_INVALID_PACKAGE_MANIFEST`（未知表 `[build]`） | 检查器接受并启用 `rc_only` 策略 | `S2.4` |
| 2 | `Tapestry.toml` 写 `[build]` + `gc_policy = "tracing"` 或未知键 | **实测（P1）**：报 `E0514`（未知表 `[build]`） | 检查器报 `E0514_INVALID_PACKAGE_MANIFEST`（非法取值或未知键） | `S2.4` |
| 3 | `gc_policy = "forbid"` 下源码出现 `gc T` / `gc(weak) T` / `new gc`（含可达依赖包） | **实测（P3a）**：当前被 `E0109` 门禁拦截；`jrt` 不适用 | 检查器报 **`E_GC_FORBIDDEN_BY_POLICY`**；Release 零 GC 运行时 | `S2.4` / `C99-1` |
| 4 | `rc_only` 下 `Controller` 持 `gc? fn() -> void` 且闭包 `new gc fn[copy c]()` 强捕获 `c`（Wave 2 Q10） | **实测（P3a）**：当前 `E0109` 拦截；`jrt` 未建模 | 检查器报非阻断警告 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（级别 1）；`jrt` 调试域退出第 5 步报 **`GC_CYCLE_LEAK_DETECTED`** | `S2.4` / `S2.7` |
| 5 | **任意 `gc_policy` 档位（Q8）**下 `gc Node` 持 `handle(own)? Boxed` 且 `Boxed` 持 `gc? Node`（X3） | **实测（P8）**：`handle(own)` 已放开、`gc?` 报 `E0109`；`jrt` 未建模（推导） | 检查器在全部策略档位均报 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（级别 1，点出 `handle(own)` 强边）；`jrt` 验证域存续期持续占用、第 2.1 步句柄表销毁时连带释放 | `S2.4` / `S2.7` |
| 6 | `rc_only` 下纯非托管自递归 `struct Tree { left: heap? Tree }` 或 `struct H { next: handle(own)? H }` | 合法代码零诊断（`heap` 与 `handle(own)` 均已放开，推导） | **正例（零误报）**：SCC 不含 $E_{\text{gc}}$ 边，不触发 `W0308_GC_POTENTIAL_STRONG_CYCLE` | `S2.4` |
| 7 | `rc_only` 下 `DomNode { parent: gc(weak) DomNode, children: Vec<gc DomNode> }` 仅构造单向父子无环树（Q5） | **推导**：当前 `gc` 报 `E0109` | 编译期报级别 2 自递归提示（可按 Q4-A 方案静默）；`jrt` 运行时 `rc == 0` 立即析构，域结束第 5 步 `debug_live_list` 为空，零 `GC_CYCLE_LEAK_DETECTED` | `S2.4` / `S2.7` |
| 8 | `rc_only` 下同构 `SceneNode` 运行期误将 `root` 赋入 `child.children` 形成真环 | **推导**：当前 `gc` 报 `E0109` | `jrt` 调试版第 5 步报 **`GC_CYCLE_LEAK_DETECTED`**（列环链与源码行号）；开启 `--strict-gc-cycles` 退出码非零；C99 Release 第 5 步空操作（环对象永不析构，A10 受控例外） | `S2.7` / `C99-1` |
| 9 | `rc_only` 调试版残余环对象持非 `gc` 带 `drop` 钩子字段 vs Release 版 | **推导**：当前未实现 | Debug 第 5 步报 `GC_CYCLE_LEAK_DETECTED` 后执行拆边并运行钩子；Release 钩子永不运行（§3.5.2 显式契约） | `S2.7` / `C99-3` |
| 10 | `StructDecl` 标注 `@safe("...")` 或裸写 `gc.debug_check_cycles()` | **实测（P6、P4）**：分别报 `E0112_UNKNOWN_ATTRIBUTE` 与 `E0347_UNDECLARED_NAME` | 按推荐方案 Q4-A / Q6-A 维持现状（均继续报错，不引入属性与裸关键字接收者污染） | `S2.4` |

### 4.2 新增诊断名预览（遵守 2026-11-02 X1 / 裁定 8：不预占具体码号）

| 临时符号名 | 种类 / 级别 | 建议归属码族 / 登记表 | 触发条件 | 分配时机 |
| :--- | :---: | :--- | :--- | :---: |
| **`E0520_GC_FORBIDDEN_BY_POLICY`**（提案暂定名 `E_GC_FORBIDDEN_BY_POLICY`） | 编译期错误（`E`） | `next/08 §2`（`S2.4-0` 已分配 `E0520`，状态 `已分配`） | 有效策略为 `forbid`（全目标传染，含可达依赖模块，Q7；或依赖包自身声明 `forbid`）的范围内出现任何 `gc` 构造器类型或 `new gc` 表达式 | `S2.4-0` 登记 / `S2.4` 落地 |
| **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（提案暂定名 `W_GC_POTENTIAL_STRONG_CYCLE`） | 编译期警告（`W`） | `next/08 §2`（`S2.4-0` 已分配 `W0308`，状态 `已分配`；**未复用退役 `W0301`**） | 单态化强引用类型图 $G_S$ 中存在包含至少一条 $E_{\text{gc}}$ 边的强连通分量：`gc ↔ handle(own)` 跨界强环在**全部 `gc_policy` 档位**均触发（Q8），纯 `gc` 强环仅在 `rc_only` 下触发；不可用 `@safe` 消警（Q4-A） | `S2.4-0` 登记 / `S2.4` 落地 |
| **`GC_CYCLE_LEAK_DETECTED`** | 运行期故障 / 诊断事件（`轻微`） | `next/08 §4`（与 `library/builtin/marker.jni` `FaultCode.GcCycleLeakDetected`，Q5-A，`S2.4-0` 已登记） | `rc_only` Debug / 测试运行期，域结束第 5 步（跳过第 2.2 步且排除防御分支保留闭包后）检测到残余 $\neg\texttt{DEAD}(o) \land \text{rc}(o) > 0$ 对象；严格模式 `--strict-gc-cycles` 按可恢复级 / 测试失败处置 | `S2.4-0` 登记 / `S2.7` 落地 |

### 4.3 实施拆分（对齐 [`next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) §4）

按 2026-11-15 路线图重整后的三步落地（批次 2C，前两步为阶段 `S2` 准出要求，第三步随 `v0.2` 首版 C99 后端紧接落地）：

| 步骤 | 所属切片 | 交付内容 | 前置依赖 |
| :---: | :--- | :--- | :--- |
| **第 1 步** | **Wave 2 `S2.4`**（GC 统一引用计数与弱引用） | 1. 落卷 `core/00`、`core/05`、`next/03`、`next/05`、`surface/02`、`next/08 §2`（分配码号并 `diag-sync`）；<br>2. `compiler/src/module/package.ts` 解析 `[build].gc_policy` 与 `E0514` 校验、`jenny.ts` 接入 `--gc-policy`；<br>3. 实现 `forbid` 禁令（`E_GC_FORBIDDEN_BY_POLICY`）与 `rc_only` 类型图 $G_S$（含 `handle(own)` 与四类擦除载体）Tarjan SCC 检查及 `W_GC_POTENTIAL_STRONG_CYCLE`；<br>4. 补齐 `spec_corpus` 正反例与 `regression_catalog.md` 登记 | 本提案 `v4` 独立复审通过并经用户拍板；`S2.3` 完成 |
| **第 2 步** | **Wave 2 `S2.7`**（后备追踪、同步域结束与 `rc_only`） | 1. `next/08 §4` 登记 `GC_CYCLE_LEAK_DETECTED`（按 Q5 同步 `library/builtin/marker.jni` `FaultCode` 与 `builtin-sync`）；<br>2. `jrt` 审计运行时在 `rc_only` 调试/测试模式下维护 `debug_live_list` 逻辑源码位置，域结束跳过第 2.2 步，第 5 步运行 Tarjan SCC 输出 `GC_CYCLE_LEAK_DETECTED`，支持 `--strict-gc-cycles` 升格失败；<br>3. 补齐环检出、弱回指无环、跨 `handle(own)` 环与非 `gc` 钩子行为差分语料 | 第 1 步 `S2.4`、`S2.5`、`S2.6` |
| **第 3 步** | **`M0.2.3` `C99-1` / `C99-3`**（首版 C99 后端与 `libjenny_rt v1`；原旧版规划 S4.2） | 1. 更新 `runtime/04_gc_dual_mode_engine_rt.md` 对齐规范术语（`tracing` → `cyclic`、`W_RT_GC_CYCLE` → `GC_CYCLE_LEAK_DETECTED`、域结束步序对齐 `next/03 §12`）；<br>2. `C99-1` 实现 `rc_only` Debug/Release 双路径：Release 物理裁剪影子栈、`composite_roots`、`trace_fn`/`detach_fn`、后备追踪器与 `debug_live_list`，第 2.2 / 5 步空操作；`(gc_policy, build_profile)` 入缓存键与 ABI 指纹；<br>3. `C99-3` 验证 `jrt` ↔ C99 无环黄金差分 0 偏差、ASan/UBSan/LSan 0 报错、Release 符号表零追踪器，实测回填 L2 性能与体积指标 | `S2.8` 准出与 `C99-0` |

### 4.4 落地触点清单

| 类别 | 文件 | 修改内容 | 落地步骤 |
| :--- | :--- | :--- | :---: |
| **L0 内存模型总纲** | [`docs/design/specs/core/00_memory_model.md`](../../specs/reference/06_memory_model_and_axioms.md) | §11.2 `A10` 增补 `rc_only` 发布版强环不析构受控例外（2026-11-02 裁定 4）；§11.3 `A13`、§1 域表与 §2.2 衔接域结束第 2.2 / 5 步空操作说明 | `S2.4` |
| **存储类别卡片** | [`docs/design/specs/core/05_storage_classes.md`](../../specs/reference/07_storage_classes.md) | §7 托管堆卡片第 4、5、14、17 行（第 17 行“豁免与策略”登记 `rc_only` 发布版 `A10` 受控例外） | `S2.4` |
| **vNext 托管堆规范** | [`docs/design/specs/next/03_gc_and_managed_heap.md`](../../specs/reference/13_gc_and_managed_heap.md) | 新增 `gc_policy` 专节（三档策略、跨包 ABI 与缓存键铁律、$G_S$ 类型图含 `handle(own)`、Debug 第 5 步环检出、Release 裁剪与调试/发布可观察差异契约）；更新 §12 第 2.2 步与第 5 步衔接 | `S2.4` / `S2.7` |
| **Handle 规范** | [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../specs/reference/12_handle_and_runtime_borrow.md) | §2.2.1 / §5.3 补充 `gc O → handle(own) T → T → gc O` 跨界强环的域存续期泄漏边界与第 2.1 步兜底说明（X3 联动） | `S2.4` |
| **模块与包配置** | [`docs/design/specs/surface/02_modules_and_blueprint.md`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md) | §4.3 增补 `[build]` 表 Schema（`gc_policy`）、非法配置报 `E0514` 与跨包生效规则；附录 A 更新 `E0514` 触发说明 | `S2.4` |
| **故障分级规范** | [`docs/design/specs/core/04_errors_and_effects.md`](../../specs/reference/04_errors_and_effects.md) | §7.5（若 Q5 取方案 A）在 `FaultCode` 枚举列举中同步加入 `GcCycleLeakDetected` | `S2.7` |
| **诊断码真值源** | [`docs/design/specs/next/08_diagnostics_registry.md`](../../specs/reference/15_diagnostics_registry.md) + `diag-sync` | `S2.4` 分配并登记 `E_GC_FORBIDDEN_BY_POLICY`、`W_GC_POTENTIAL_STRONG_CYCLE`（不复用 `W0301`）与 `E0514` 扩触发；`S2.7` §4 登记 `GC_CYCLE_LEAK_DETECTED`（`轻微`） | `S2.4` / `S2.7` |
| **内建蓝图真值源** | [`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) + `builtin-sync` | （若 Q5 取方案 A）`pub enum FaultCode` 新增 `GcCycleLeakDetected` 并同步生成 `builtins.gen.ts`、`builtins_ast.gen.ts` 与 [`next/10`](../../specs/reference/17_builtins_registry.md) | `S2.7` |
| **属性真值源** | [`docs/design/specs/next/09_attributes_registry.md`](../../specs/reference/16_attributes_registry.md) | 若 Q4 取推荐方案 A：**零改动**；若 Q4 取方案 B：扩 `@safe` 附着位置、修订 U1 规则并跑 `attr-sync` | 条件触发 |
| **运行期专卷** | [`docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`](../../specs/runtime/04_gc_dual_mode_engine_rt.md) | 修正历史漂移：`gc_policy = "tracing"` → `"cyclic"`、`W_RT_GC_CYCLE` → `GC_CYCLE_LEAK_DETECTED`、§4 域退出七步序对齐 `next/03 §12` | `C99-1` |
| **编译器与运行时** | `compiler/src/module/package.ts`、`jenny.ts`、`verify/`、`backend/lower/`、`runtime/jrt.ts` | `[build]` 解析与 `E0514`、`--gc-policy`、`forbid` 拦截、$G_S$ Tarjan SCC 警告；`jrt` `debug_live_list` 与第 5 步检出 + `--strict-gc-cycles` | `S2.4` / `S2.7` |
| **语料与回测清单** | `compiler/tests/spec_corpus/`、[`docs/design/specs/tests/regression_catalog.md`](../../specs/tests/regression_catalog.md) | 补齐 §4.1 全部正反例并纳入 `spec_corpus --strict` 与 `regress.ts --catalog` | `S2.4` / `S2.7` |

### 4.5 回测反查（对照 [`regression_catalog.md`](../../specs/tests/regression_catalog.md) §2–§3）

按回测清单 §2，本提案在 `S2.4` / `S2.7` 落卷时触及 `core/00 §11`、`core/05 §7`、`next/03 §12`、`next/05 §2`、`surface/02 §4` 与 `next/08`，须回测以下公理、套件与代表性用例：

| 反查到的公理 | 对应套件 | 须复核的代表性用例（[`regression_catalog.md`](../../specs/tests/regression_catalog.md) §3） |
| :--- | :--- | :--- |
| **`A10`（见证持有）** | `E14`、`E15` | [`35 号`](../../specs/tests/35_k0_axiom_examples.md) `A10-N1`、`A10-N2`、`A10-P1`；`C-27`、`C-28`、`C-62`、`C-64`、`C-70`、`C-82`；`34-C1`–`C5`、`RV3-2`；K5 `J1`、`J5`、`J8`、`J12`、`J13` |
| **`A11`（两段死亡）** | `E14`、`E25` | `35 号` `A11-N1`、`A11-N2`、`A11-P1`；`C-06`、`C-07`、`C-12`、`C-22`、`C-26`、`C-31`；`34-F1`–`F5` |
| **`A13`（出口与域结束）** | `E14` | `35 号` `A13-N1`、`A13-P1`、`A13-R1`–`R13`；`C-14`、`C-23`–`C-26`、`C-67`、`C-70`、`C-81`、`C-82`；`34-D1`–`D4`、`34-E1`–`E2`、`RV3-5` |
| **`A16`（强共享边守恒）** | `E14`、`E25` | `35 号` `A16-N1`、`A16-P1`；`34-A1`–`A6`、`RV3-3`、`RV3-4`；K5 `J7`、`J10` |
| **真值源与语料门禁** | `E2`、`E3`、`E11`、`E16`、`E26` | `diag-check`、`attr-check`、`builtin-check`、`spec_corpus --strict`、`regress.ts --catalog` |

---

## 5. 已定裁定与待用户拍板清单（v4）

### 5.1 用户已定（2026-11-02，不可更改）

1. **裁定 4（L0 受控例外）**：`gc_policy = "rc_only"` 发布版因关闭第 5 步追踪而产生的强引用环对象不析构，**登记为 `core/00` A10 受控例外**，不再宣称“L0 公理零侵入”（[阶段 2 评审 §6 第 4 项](../../../tests/2026-11-02_stage2_proposals_review.md)）。
2. **裁定 8 / X1（码号分配原则）**：提案**不预占具体码号**，仅定义新增诊断名与触发条件，合入 `next/08` 时按当时空号分配；退役码号（如 `W0301`）永不复用（[阶段 2 评审 §6 第 8 项](../../../tests/2026-11-02_stage2_proposals_review.md)）。

### 5.2 待用户拍板的决策项（v4，均待独立复审后交用户确认）

| 编号 | 决策点 | 推荐方案（本稿正文主述） | 备选方案 |
| :-: | :--- | :--- | :--- |
| **Q1** | **`gc_policy` 三档命名与 `Tapestry.toml` 位置** | 三档定名为 **`cyclic` \| `rc_only` \| `forbid`**（废弃历史草案中的 `acyclic` / `tracing`）；配置项置于 `Tapestry.toml` 新增顶层表 **`[build]`**（非法表键与非法取值报 `E0514`），并支持 CLI `--gc-policy=<mode>` 覆盖 | 备选：将 `gc_policy` 直接放入 `[package]` 表而不新增 `[build]` 表（代价：混淆包元信息与构建策略，偏离 `P-13` 包配置与构建配置分离原则） |
| **Q2** | **跨包统一编译与缓存键隔离** | 全目标统一按根包有效 `gc_policy` 生成代码，`(gc_policy, build_profile)` 强制纳入 `.jncache`、单态化缓存、`.jnsum` 与目标码 ABI 指纹，禁止 `cyclic` 与 `rc_only` 目标码混链 | 无安全备选（混链会导致 `cyclic` 后备追踪漏根 UAF） |
| **Q3** | **调试版第 5 步检出残余环后的清理动作（M2）** | 调试版第 5 步先输出 `GC_CYCLE_LEAK_DETECTED` 诊断事件，随后按 `next/03 §12` 第 5 步拆边并执行原生 teardown（保证测试进程与 ASan/LSan 干净退出），并在规范中明文将“调试版运行残余环内非 `gc` 钩子、发布版不运行”登记为启用 `rc_only` 时显式接受的可观察行为差异 | 备选：调试版第 5 步仅输出诊断事件、跳过拆边清理（与发布版钩子行为一致，但会使含环用例直接泄漏内存，干扰 LSan 门禁） |
| **Q4** | **同构自递归提示（级别 2）的抑制方式（Minor ②）** | **方案 A（推荐）**：首版**不新增属性**、不将实现属性 `@safe` 扩至 `StructDecl`/`EnumDecl`（保持 `next/09` 与 U1 边界零侵入），仅提供 `[build] warn_gc_self_cycles = false` / CLI `--allow-gc-self-cycles` 静默同构自递归提示；待 `S2.4` 实测噪音后再评估是否单设声明属性 | **方案 B**：扩展 `@safe("理由")` 附着位置至 `StructDecl`/`EnumDecl`，同步修订 `next/09` 与 `surface/02 §1` 的 U1 分类及 `E0114` 配对规则 |
| **Q5** | **运行期环检出事件命名、级别与 `FaultCode` 归属（Minor ①）** | **方案 A（推荐）**：将原 `W_RT_GC_CYCLE` 更名为 **`GC_CYCLE_LEAK_DETECTED`**，按 **`轻微`** 级登记入 `next/08 §4`，并按 `core/04 §7.5` 与 `P-31` 同步在 `library/builtin/marker.jni` `FaultCode` 新增 `GcCycleLeakDetected`；默认记录事件并继续，开启 `--strict-gc-cycles`（与 `--strict-handles` 同构）升级为可恢复/测试失败 | **方案 B**：不进 `next/08 §4` 与 `FaultCode`，仅作为调试器/测试运行器的专用诊断事件输出（缺点：脱离 `next/08` 单一真值源与 `core/04 §7.2` 统一轻微级框架） |
| **Q6** | **原 `gc.debug_check_cycles()` 的处置（Minor ②）** | **方案 A（推荐）**：移出 `v0.2`（`S2.7`）首版——因运行中途无影子栈无法区分活对象与泄漏环且 `gc` 不宜作全局裸模块名；待 `v0.3` 建设 `library/std` 时再按 `std.gc` 独立评估 | **方案 B**：在 `S2.7` 中新增 `library/std/gc/mod.jni` 提供 `std.gc.debug_check_cycles()`，并在调试运行时补建离线试删除查环器（增加 `S2.7` 复杂度） |
| **Q7** | **`forbid` 策略对依赖包的传染范围** | **全目标传染（推荐）**：根包有效策略为 `forbid` 时，凡根包可达依赖模块或单态化实例中出现 `gc` 构造器或 `new gc`，均报 `E_GC_FORBIDDEN_BY_POLICY`，确保真正“0 Managed Heap” | 备选：仅约束根包自身源码，允许依赖包继续使用 `gc`（缺点：根包名义上 `forbid` 却仍须链接整套 GC 运行时，与“0 Managed Heap”定位矛盾） |

---

## 6. 历史独立评审与演进记录（2026-10-30）

> **历史记录注记（2026-11-27 `W2-11` 补注）**：本节为历史记录，其中“零侵入”“100% 捕获”等早期口径已由正文 §2.2（`core/00` A10 受控例外）与 §3.4.1（域结束无假阳性前提与三类盲区）取代。
> 本节保留首轮对 v1 初稿的独立评审记录及 v1 $\to$ v2 $\to$ v3 的演进脉络以备溯源。

### 6.1 演进轨迹总结
- **v1 初稿**：试图借 `val`/`var` 字段区分构造期边与可变边并在编译期硬性报错（`E0339`），被首轮独立评审指出 `FieldDecl` 无 `val`/`var` 且 `gc` 字段均可经别名改写；
- **v2 推演**：对比了纯类型 DAG（方案 A，会误杀同构树/DAG）与类型图 SCC + 写检查点封锁（方案 B，会封杀自递归类型的 `mut self` 方法并侵入泛型单态化语句检查）；
- **v3 定稿（当前方案）**：采纳用户拍板方向，改走“**打开 `rc_only` 后编译期静态检查给警告 `W0301` + 调试版运行期精确检测成环 + 发布版完全关闭成环检测与后备追踪**”，实现 **0 表达力误杀、0 L0 跨卷规则侵入、100% 调试期真实环捕获、Release 版 0 Tracing GC**。

### 6.2 首轮独立评审意见原文（针对 v1 初稿）

#### 6.2.1 结论
**配置方向可以保留，但核心静态判据不成立，现稿不能拍板。**

#### 6.2.2 阻断问题：不可变边分类不符合 Jenny 语义（已在 v3 通过改为非阻断编译警告 + 调试运行期检测彻底消除）
提案以 `val` 字段不可变、`var` 字段可变为基础构造类型图，但现行 [next/00](../../specs/reference/14_grammar_reference.md) §附录 A 的 `FieldDecl` 没有 `val` / `var` 修饰，示例中的 `pub var children` 不是合法字段声明。

更重要的是，`gc` 对象是可变共享对象，字段可以经其他别名改写（[next/03](../../specs/reference/13_gc_and_managed_heap.md) §2.2、§8.2）。构造事务只能证明构造完成前没有半初始化对象，不能证明构造后字段永不改变。因此，“只读类型边 ⇒ 目标对象必然更老”的推导不成立，“SCC 中含一条 `var` 边才拒绝”也不是健全判据。

按现行规则，类型级保守方案只能把可改写的 `gc` 字段都视为可变边；若要保留不可变 AST / DAG 快路径，必须另行定义真正的构造后不可变存储或值级冻结证明。

#### 6.2.3 其他问题（已在 v3 §2、§3.1、§3.2 全部修正）
1. §4 的“`rc == 0` 当场析构并归还内存”强于现行承诺。现行规范只保证立即析构，**不承诺物理内存归还时机**（next/03 §4.3）。
2. “0 Tracing GC”可以成立，但不等于“0 GC 运行时开销”：RC、弱表、KA / KB 守卫仍然存在。
3. 根包切换 `acyclic` 后，依赖包的编译缓存、泛型实例化产物和发布摘要都必须把 `gc_policy` 纳入依赖键，否则可能复用 `cyclic` 模式下生成的未检查产物。

---

## 附录 A：v4 修订对账表

> **修订说明**：本附录按交接单 [`T-20261122-p04-v4-revision`](../../../handoff/T-20261122-p04-v4-revision.md) 逐条对账[阶段 2 评审](../../../tests/2026-11-02_stage2_proposals_review.md) §2、§3.4、§6 全部意见，并单列自 `v3`（2026-10-30）至当前基线 `develop` `d77dd415`（2026-11-23）的新基线变化。历史记录 §6 原文逐字节未改动。

### A.1 阶段 2 评审意见逐项对账

| 来源编号 | 原评审意见要点 | `v4` 处理方式 | 落点章节 | 状态 |
| :--- | :--- | :--- | :--- | :-: |
| **§3.4 B1 + §6 裁定 4** | “L0 公理零侵入”不成立：发布版第 5 步空操作导致强环对象（及其 `heap`/`Vec`/`String`/`handle(own)`）永不析构，违反 A10；须按裁定 4 登记为 `core/00` A10 受控例外 | 删除“L0 公理零侵入”表述；新增 §2.2 L0 受控例外与根公理 $\Omega_1 \sim \Omega_4$ 纸面推演，明文将 `rc_only` 发布版强环对象不析构（含内部 `heap`/`Vec`/`String`/`handle(own)`/`BumpArena`/非 `gc` 钩子）登记为 `core/00` A10 受控例外，补齐 `core/00` §11.2 / §11.3、`core/05` §7 与 `next/03` §12 回填触点 | §2.1、§2.2、§4.4、§5.1 | ✅ 已关闭 |
| **§3.4 M1 + §2 X6** | “100% 精确 / 零漏报”言过其实：只能抓活到域结束的环；长生命周期不结束的域与未覆盖路径查不到；“充要等价”仅在完整跑完第 1–4 步时成立 | 删除标题与正文（§1–§5）全部“100% 精确”“零漏报”等过度承诺；§3.4.1 精确写出无假阳性的全部前提（跳过第 2.2 步、完整走完第 1–4 步、排除防御分支保留句柄表闭包 $R_{\text{kept}}$），并明示未覆盖路径、长生命周期不结束的域与第 2.1 步已拆开的 `gc ↔ handle(own)` 环三类盲区 | 标题、§1.2、§2.1、§3.4.1 | ✅ 已关闭 |
| **§3.4 M2** | 调试版第 5 步拆边析构会运行非 `gc` 字段的用户 `drop` 钩子，发布版不运行，存在可观察行为差异 | 新增 §3.5.2“调试版 vs 发布版可观察行为差异契约”对照表，明确无环程序零差异、仅存在残余强环时调试版运行非 `gc` 字段用户钩子而发布版不运行，登记为启用 `rc_only` 时显式接受的契约（并列 Q3 供拍板确认是否保留调试版第 5 步拆边） | §3.5.2、§4.1 #9、§5.2 Q3 | ✅ 已关闭 |
| **§3.4 M3 + §2 X1 + §6 裁定 8** | 预占 `W0301` 撞车；提案不得预占码号（且 `W0301` 已于 2026-11-09 随 `D25` 退役、永不复用） | 全文（§1–§5）移除 `W0301`，统一改用无预占码号的新警告名 `W_GC_POTENTIAL_STRONG_CYCLE`（同步补齐 `forbid` 策略遗漏的编译期错误名 `E_GC_FORBIDDEN_BY_POLICY`），在 §4.2 声明码号于 `S2.4` 合入 `next/08` 时由下一空号分配 | §1.2、§3.1、§3.3.2、§4.2、§5.1 | ✅ 已关闭 |
| **§3.4 M3 + §2 X3** | `P-20` 落地后 `handle(own) U` 是强所有权边，`gc O → handle(own) T → T → gc O` 成环但 `W0301` 漏边 | §3.3.1 将强边集形式化拆分为 $E = E_{\text{gc}} \cup E_{\text{own}}$，正式将 `handle(own) U` / `handle(own)? U` 加入 $E_{\text{own}}$（明确其与 `MayContainStrongGc(handle(own) U) = false` 的区别；弱柄 `handle U` 仍不入 $E$），仅对含至少一条 $E_{\text{gc}}$ 边的 SCC 报警告以防误报纯 `heap`/`handle(own)` 自递归；§3.3.3 补齐 `gc Node ↔ handle(own) Boxed` 示例与域存续期泄漏 / 第 2.1 步拆开边界，并增列 `next/05` 回填触点 | §3.3.1–§3.3.3、§4.1 #5/#6、§4.4 | ✅ 已关闭 |
| **§3.4 Minor ①** | `W_RT_GC_CYCLE` 不符合 `next/08` 格式且未登记 | 更名为 `GC_CYCLE_LEAK_DETECTED`，对齐 `next/08 §4` 运行期故障名命名与 `core/04 §7.2` **`轻微`** 级定义（与 `HANDLE_DESTROY_WITH_LIVE_GUARD` 同构），说明与 `library/builtin/marker.jni` `FaultCode` 1:1 映射及 `--strict-gc-cycles` 严格模式，方案 A/B 入 §5.2 Q5 待拍板 | §3.4.2、§4.2、§4.4、§5.2 Q5 | ✅ 已关闭 |
| **§3.4 Minor ②（子项 1：自环抑制属性）** | 抑制同构自环提示的属性未定义 | 实测 P6 确认 `@safe` 附着于 `StructDecl` 报 `E0112`，并核对 2026-11-19 U1 裁定（`@safe` 为实现属性禁入 `.jni`）与 `P-07 §3.4` 封闭表；§3.3.4 给出推荐方案 A（不新增属性、不改 `next/09`，通过 `[build] warn_gc_self_cycles = false` / CLI 控制）与备选方案 B，入 §5.2 Q4 待拍板 | §1.3 P6、§3.3.4、§5.2 Q4 | ✅ 已关闭 |
| **§3.4 Minor ②（子项 2：`gc.debug_check_cycles()`）** | 未进 `next/10`，且 `gc` 写法非法 | 实测 P4/P5 确认 `gc` 为类型上下文关键字而非全局保留字（裸写报 `E0347`、`import std.gc` 报 `E0347`）；进一步指出运行中途查环与无影子栈前提的算法矛盾；§3.4.3 推荐将按需查环 API 移出 `v0.2` 首版（备选进 `library/std/gc/mod.jni` + 试删除），入 §5.2 Q6 待拍板 | §1.3 P4/P5、§3.4.3、§5.2 Q6 | ✅ 已关闭 |
| **§3.4 Minor ②（子项 3：`[build]` 表触点）** | `[build]` 表未进 `surface/02` | 实测 P1/P2 确认现行 `package.ts` 仅允许 `[package]`/`[modules]`/`[dependencies]`/`[ffi]`；§3.1.2 与 §4.4 补齐 `surface/02 §4.3` 的 `[build]` 表 Schema、封闭键集、非法取值与重复声明统一报 `E0514_INVALID_PACKAGE_MANIFEST` 的规则及无清单模式规则 | §1.3 P1/P2、§3.1.2、§4.1 #1/#2、§4.4、§5.2 Q1 | ✅ 已关闭 |
| **交接单第 6 项** | 对照 `next_full_implementation_plan.md` §4 重写落地拆分与触点清单 | §4.3–§4.5 完整对齐 2026-11-22 新版总计划三步拆分（`S2.4` → `S2.7` → `M0.2.3` `C99-1`/`C99-3`），并按 `spec_change_sop.md` 补齐正反例对照表（§4.1）、诊断名预览（§4.2）与回测反查（§4.5） | §4.1–§4.5 | ✅ 已关闭 |

### A.2 新基线带来的变化（2026-10-30 `v3` $\rightarrow$ 2026-11-23 `develop` `d77dd415`）

| 变更项 | 基线事实（`d77dd415` 核对） | 对本提案 `v4` 的具体影响 |
| :--- | :--- | :--- |
| **`P-20` 落地（`S2.2`）** | `handle(own) T`（`UniqueMove ∧ NeedsDrop`）与 `handle T`（`TrivialCopy`）已分离落地（`next/05`、`library/builtin/domains.jni`、`verify/predicates.ts`）；实测 P8 `handle(own)` 已放开门禁且 `MayContainStrongGc(handle(own) T) = NO` | 直接支撑 X3：$G_S$ 须显式将 `handle(own) U` / `handle(own)? U` 纳入强拥有边 $E_{\text{own}}$，不得直接复用 `MayContainStrongGc`；`gc ↔ handle(own)` 环在域结束第 2.1 步被句柄表拆开、不入第 5 步 `debug_live_list` |
| **`D25` 退役 `W0301`** | `next/08 §2` 第 160 行确认 `W0301` 已于 2026-11-09 退役永不复用；`W03xx` 现已用到 `W0305` | 彻底清零 `v3` 中的 `W0301` 引用，改为不预占码号的 `W_GC_POTENTIAL_STRONG_CYCLE` |
| **`P-31` 内建真值源倒转** | `library/builtin/*.jni` 为唯一手改源，经 `builtin-sync` 生成 `builtins.gen.ts`、`builtins_ast.gen.ts` 与 `next/10` 表；`marker.jni:98-113` `FaultCode` 与 `next/08 §4` 14 个非退役故障名 1:1 对应 | 明确若 `GC_CYCLE_LEAK_DETECTED` 登记入 `next/08 §4`（Q5-A），必须同步在 `library/builtin/marker.jni` 增 `FaultCode.GcCycleLeakDetected` 并跑 `builtin-sync`；若未来新增 `std.gc`，须归 `library/std/gc/mod.jni` 而非伪内建 |
| **`P-33` 自动标记特征** | `NonView` / `Boxable` 等 7 项自动标记已落地（`core/04 §5.1` 原派生约束事实废除）；`Boxable` 已作引用构造器内层约束，自动标记禁作 `dyn`（`E0343`） | $G_S$ 顶点集中的 `gc dyn` / `heap dyn` 不含自动标记特征；本提案不依赖原已废除的派生约束事实，与 `P-33`（含 §9 `ArenaStorable`）完全正交 |
| **U1 属性分类与 `P-07 §3.4`** | 2026-11-19 U1 规定 `@safe` 为“实现”类属性，禁写于 `.jni` 蓝图（`E0112`）；实测 P6 `@safe` 标于 `StructDecl` 报 `E0112`；`P-07 §3.4` 仅将 `@safe` 扩至 `Stmt` | 否决“直接把 `@safe` 贴在 `pub struct` 上消警”的简单假设，改由 Q4-A 推荐零属性改动方案，避免与 U1 / `E0114` 冲突 |
| **`G-04` 退役 `E0706` 与 `D233`** | `next/08` 已退役 `E0706`、`next/03 §2.4` 已更新；`D233` 已修复只读视图可写 | 核对确认 `next/03` §2.4 / §12 与本提案引用的条文均对齐最新 `develop`，无过时码号引用 |
| **2026-11-15 路线图重整** | `next_full_implementation_plan.md` v2 将首版 C99 后端与 `libjenny_rt v1` 前移至 `v0.2` `M0.2.3`（紧接 `S2.8` 后） | 原 `v3` / 评审报告写“阶段 4 S4.2 发布版裁剪”已更新为第 3 步 **`M0.2.3` `C99-1` / `C99-3`** |
| **`runtime/04` 草案漂移** | 核对 `runtime/04_gc_dual_mode_engine_rt.md`（2026-10-30 草案 v1）发现其仍写 `gc_policy = "tracing"`、`W_RT_GC_CYCLE` 且 §4 域退出步序与 `next/03 §12` 不一致 | 已登记至 §4.4 落地触点清单，明确随 `C99-1` 同步修正对齐 |
| **CLI 严格模式既有惯例** | `compiler/src/jenny.ts:45` 已落地 `jenny run --strict-handles`（将轻微级 `HANDLE_DESTROY_WITH_LIVE_GUARD` 按可恢复级处置） | 本提案严格模式开关命名与语义对齐 `--strict-handles`，提出 `--strict-gc-cycles`（§3.4.2、§5.2 Q5） |

---

## 附录 B：`v4` 独立复审（`claude-acceptance`，2026-11-23）

- **对象：** `v4`（提交 `ddc00394`、`ef160c64`，修订人 `agy-design`）。复审开始时，用户已把 `P04-v4` 合入 `develop`（`766d4e3c`）；本提案仍未拍板，合入的只是提案文本，不影响复审。
- **方式：** 对照 [阶段 2 评审](../../../tests/2026-11-02_stage2_proposals_review.md) §2（X1、X3、X6）、§3.4（B1、M1～M3、Minor ①②）与附录 A 逐项核对；在 `develop` = `766d4e3c` 上复跑 §1.3 的 P1、P2、P4、P6、P8、P8b，并用 `parse --allow-vnext` 解析 §3.3.3 的两段示例。复测探针与输出存档于 [`docs/tests/2026-11-23_p04_v4_review_probes/`](../../../tests/2026-11-23_p04_v4_review_probes/results.md)。
- **结论：通过。** 评审意见全部关闭，现状断言属实，没有 Blocker、Major；3 项 Minor（B.2）不影响拍板。§5.2 的 Q1～Q7 可以交用户拍板；B.3 另建议增列一项 Q8。

### B.1 核对

| 评审意见 | 结论 | 核对要点 |
| :-- | :-: | :-- |
| B1（L0 受控例外） | 关闭 | §2.2 把 `rc_only` 发布版强环对象不析构登记为 A10 受控例外，逐条推演 A10、A13、A16 与 $\Omega_1$～$\Omega_4$，结论“只泄漏资源、不跑非 `gc` 钩子，不产生 UAF / 双重释放 / 类型混淆 / 数据竞争”；“`TreeOnly` guard 与冷 `Fiber` 不会滞留在环里”的论证引用了 `A12` / `E0335`，成立 |
| M1、X6（过度承诺） | 关闭 | 正文 §1～§5 已没有“100% 精确”“零漏报”；§3.4.1 写明“无假阳性”的全部前提（跳过第 2.2 步、完整走完第 1～4 步、排除防御分支保留的句柄表闭包）和三类盲区（未覆盖路径、长期不结束的域、第 2.1 步已拆开的 `gc ↔ handle(own)` 环） |
| M2（调试 / 发布差异） | 关闭 | §3.5.2 用对照表写清三类情形的差异，只有“存活到域结束的纯 `gc` 强环”有可观察差异，并给出工程红线；是否保留调试版第 5 步拆边列为 Q3 |
| M3、X1（码号） | 关闭 | 全文不再出现 `W0301` 作现行码；新诊断只写名字，码号留到合入时分配；补了 `forbid` 档遗漏的编译期错误名 |
| M3、X3（`handle(own)` 强边） | 关闭 | §3.3.1 把强边分成 $E_{\text{gc}}$ 与 $E_{\text{own}}$，`handle(own)` 进 $E_{\text{own}}$，并说明为什么不能复用 `MayContainStrongGc`（实测 `predicates.ts` 对 `handle` 返回“否”，属实）；只对含 $E_{\text{gc}}$ 边的 SCC 报警告，纯 `heap` / `handle(own)` 自递归不误报；§3.3.3 的跨界环示例与“第 2.1 步拆开、第 5 步抓不到”的推论成立 |
| Minor ① | 关闭 | `W_RT_GC_CYCLE` 改为 next/08 §4 格式的 `GC_CYCLE_LEAK_DETECTED`（轻微级），与 `FaultCode` 1:1 联动写清；严格模式对齐现行 `--strict-handles` |
| Minor ②（自环抑制） | 关闭 | 实测 `@safe` 不能附着在 `struct` 上（P6 复跑属实），并核对 U1“实现属性不入 `.jni`”；推荐用 `[build]` 开关，不扩属性（Q4） |
| Minor ②（`gc.debug_check_cycles()`） | 关闭 | 实测 `gc` 在值位置是普通标识符、`std.gc` 不存在（P4 复跑属实）；进一步指出运行中途查环在没有影子栈时无法区分活对象与泄漏环，推荐移出 `v0.2`（Q6）。这一条是 `v3` 评审没指出的问题，修订稿补得好 |
| Minor ②（`[build]` 表） | 关闭 | §3.1.2 给出 `[build]` 的封闭键集、取值、重复声明与 CLI 覆盖规则，非法一律 `E0514`（P1、P2 复跑属实） |
| 新基线核对 | 通过 | 附录 A.2 列出 P-20、`D25`、P-31、P-33、U1、G-04、`D233`、路线图重整、`runtime/04` 漂移、`--strict-handles` 惯例，逐项说明影响 |
| 示例可解析 | 通过 | §3.3.3 两段示例在 `parse --allow-vnext` 下零诊断（lessons 第 9 条） |

### B.2 Minor

1. **§6.1 历史段仍有被推翻的口径。** “`v3` 定稿”一行写着“0 L0 跨卷规则侵入、100% 调试期真实环捕获”。§6 是历史记录、按要求原文不改，这样做是对的；但读者容易把它当成现行承诺。建议在 §6 标题下加一行说明：“本节为历史记录，其中‘零侵入’‘100% 捕获’等口径已由 §2.2、§3.4.1 取代”。可在拍板时或落卷时顺手补。
2. **§1.3 的探针没有入库。** 表里写了命令和输出，但没有探针文件，复跑要自己重建。本次复审已把 P1、P2、P4、P6、P8 与两段示例存档到 [`2026-11-23_p04_v4_review_probes/`](../../../tests/2026-11-23_p04_v4_review_probes/results.md)，以后的修订可直接引用。
3. **默认 `cyclic` 档下的 `gc ↔ handle(own)` 环也没有提示。** §3.3.3 已指出：句柄表在域存续期间是复合根，所以即使默认 `cyclic` 档开着后备追踪，这类环在域存续期间也回收不了。但 $G_S$ 检查和 `W_GC_POTENTIAL_STRONG_CYCLE` 只在 `rc_only` 档开启，默认档的用户会静默泄漏到域结束。见 B.3 建议的 Q8。

### B.3 对待裁定项的意见

| # | 意见 |
| :-: | :-- |
| Q1 | 同意推荐（三档定名 `cyclic` / `rc_only` / `forbid`，新增 `[build]` 表，CLI 可覆盖） |
| Q2 | 同意（没有安全的备选） |
| Q3 | 同意推荐（调试版第 5 步报告后拆边清理，差异写成显式契约） |
| Q4 | 同意方案 A |
| Q5 | 同意方案 A |
| Q6 | 同意方案 A |
| Q7 | 同意推荐（全目标传染） |
| **Q8（建议新增）** | **默认 `cyclic` 档是否也对 `gc ↔ handle(own)` 跨界环给编译期提示。** A：只对这一类环（SCC 里同时含 `handle(own)` 边与 `gc` 边），在所有档位都报 `W_GC_POTENTIAL_STRONG_CYCLE`；B：维持只在 `rc_only` 档检查。验收线倾向 A：后备追踪也回收不了这类环，默认档用户最需要提示；检查算法与 `rc_only` 共用，只是触发范围不同，成本小。若采纳，§3.3.2、§4.1 第 5 行与 §4.4 的 next/05 触点相应补写 |

---

## 附录 C：拍板结论

**2026-11-23，用户拍板。** 用户回复：“Q8 所有档位都应该给与警告，其余按推荐”。

| # | 事项 | 拍板 |
| :-: | :-- | :-- |
| Q1 | 策略命名与配置位置 | 按推荐：三档定名 `cyclic` / `rc_only` / `forbid`；新增 `Tapestry.toml` 顶层表 `[build]`（非法表键与取值报 `E0514`）；CLI `--gc-policy=<mode>` 可覆盖 |
| Q2 | 跨包统一编译与缓存键 | 按推荐：全目标按根包有效策略生成代码，`(gc_policy, build_profile)` 纳入缓存键与 ABI 指纹，禁止混链 |
| Q3 | 调试版第 5 步检出残余环后的清理 | 按推荐：先报 `GC_CYCLE_LEAK_DETECTED`，再按 next/03 §12 第 5 步拆边清理；调试版与发布版在残余环上的钩子差异写成显式契约（§3.5.2） |
| Q4 | 同构自递归提示的抑制方式 | 按推荐方案 A：不新增属性、不扩 `@safe`；用 `[build] warn_gc_self_cycles = false` / CLI `--allow-gc-self-cycles` 静默 |
| Q5 | 运行期环检出事件 | 按推荐方案 A：`GC_CYCLE_LEAK_DETECTED`，轻微级，登记 next/08 §4，`FaultCode` 新增 `GcCycleLeakDetected`；`--strict-gc-cycles` 升级处置 |
| Q6 | `gc.debug_check_cycles()` | 按推荐方案 A：移出 `v0.2`，`v0.3` 建设 `std` 时另行评估 |
| Q7 | `forbid` 对依赖包的范围 | 按推荐：全目标传染 |
| **Q8** | 默认 `cyclic` 档是否也对 `gc ↔ handle(own)` 跨界环给编译期提示 | **A：所有档位都报警告**。对 SCC 中同时含 `handle(own)` 边与 `gc` 边的跨界环，`cyclic` / `rc_only` 档都报 `W_GC_POTENTIAL_STRONG_CYCLE`（`forbid` 档没有 `gc`，不会出现）；纯 `gc` 强环的检查仍只在 `rc_only` 档开启 |

**落地时须一并处理（正文尚未改写，随第 1 步 `S2.4` 落卷时写入规范，并在 `S2.4` 交接单中列出）：**
1. Q8：§3.3.1～§3.3.2 的检查范围改为“跨界环在所有档位检查、纯 `gc` 环只在 `rc_only` 检查”；§3.1.1 三档矩阵的 `cyclic` 行、§4.1 第 5 行、§4.2 `W_GC_POTENTIAL_STRONG_CYCLE` 的触发条件、§4.4 next/03 与 next/05 触点同步改；
2. 附录 B.2 第 1 条：§6 标题下加注“本节为历史记录，其中‘零侵入’‘100% 捕获’等口径已由 §2.2、§3.4.1 取代”。

**落地：** 批次 2C 三步——第 1 步随 Wave 2 `S2.4`、第 2 步随 `S2.7`、第 3 步随 `M0.2.3`（`C99-1` / `C99-3`）。交接单由验收线起草。
