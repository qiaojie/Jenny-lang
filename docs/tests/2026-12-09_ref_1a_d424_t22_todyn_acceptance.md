# Ref-1a 独立验收报告：补挂 `heap T -> dyn Trait` `ToDyn` 转换链，关闭 `D424`、退役 `T22`

- **任务：** `T-20261209-ref-1a-d424-t22-todyn`（批次 `B-20261209-ref-wave0` 第 2 单）
- **验收线：** `claude-acceptance`（2026-12-10）
- **验收对象：** `4265055f`（相对 merge-base `49658e9b` 改动 12 个文件；验收 worktree 起点 `f21a94fe` 只多一个主控登记 fuzz 种子的文档提交）
- **交接单：** [`T-20261209-ref-1a-d424-t22-todyn.md`](../handoff/T-20261209-ref-1a-d424-t22-todyn.md)；任务日志：[`T-20261209-ref-1a-d424-t22-todyn.md`](../log/tasks/T-20261209-ref-1a-d424-t22-todyn.md)
- **留出探针：** [`2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/`](./2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/README.md)
- **结论：** **已验收**（`PASS_WITH_NOTES`：本单修复合格；另登记 1 条范围外既有能力缺口 `D438`）

---

## 1. 门禁实测（主控在导出副本上确定性实测，验收线直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（复用 PREFLIGHT 在 `cf3ed7c7` 的实测，其后改动不在回归输入范围；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `97 / 38 / 6 / 215 / 163 / 53 / 13`（与实施方所报 `S=97 F=38 T=6 R=215 W=163 K=53 G=13` 一致） |
| `impact_scan` | 可比文件 8849 个，预测外变化 **0**（预测为全空清单） |
| 新种子 `fuzz` | 种子 `847416003`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `847416004`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |
| `E49` 关键分项 | 验收线在 `/tmp` 导出副本（`f21a94fe`）实跑 `node tests/c99/p1b_codegen_tests.ts`：**47 / 47 通过**（20.7 s，`sanitize=true`） |
| `TEMP(T22)` 残留 | `git grep "TEMP(T22)" compiler/` **0 命中**（验收 worktree 实测） |

## 2. 改动审阅与修法性质（独立判定）

| 改动 | 位置 | 验收线判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `heap T -> dyn Trait` / `mut dyn Trait` 挂 `ToDyn` | `verify/decl_check/compat.ts` `compatCo` 非引用位 `heap` 分支（`D182` 判定之后、`heapUnboxSite` 之前） | **根本** | 规则唯一定义处是 `compatCo`；新增一行与同函数内 `arena`（`isArenaRef(act)`）、`gc`（`isGcRef(act)`）以及末尾“栈值进 dyn 位”三处已有的 `ToDyn` 产出同形，不是平行表或按语法形状特判。`heap dyn Tr -> dyn Tr2` 仍先走 `dynTraitSame`（`D182`），`heap T -> T` 仍走 `HeapUnbox`（`D97` / `E0216`） |
| 删除 `mono.ts` 与 `emit_expr.ts` 的 `// TEMP(T22)` 补偿 | `backend/lower/mono.ts`、`backend/c99/emit_expr.ts` `coerceValToExpected` | **根本（退役临时措施）** | 虚表收集与 `jn_dyn_t` 包装回到唯一入口：`mono.ts` 的 `e.coerce` 扫描与 `applyCoercions` `case "ToDyn"`；`coerceValToExpected` 的 `TypeDyn` 分支收窄为只透传已是 `dyn` / `heap dyn` / `gc dyn` 的值，其余抛 `MISSING_TODYN_COERCION` 失败关闭 |
| `??` / `catch` 延迟 `ToDyn` 改为解包后显式 `applyCoercions` | `emit_expr.ts` `emitBinaryExpr`（`??`）、`emitCatchExpr` | **根本** | 原先这两处把挂在可空 / Result 壳上的 `ToDyn` 推迟，再依赖 `T22` 分支在 `coerceValToExpected` 里兜底（不只兜 `heap`，也兜栈值，`M2` / `M3` 实证 `E0211-P22`、`E0207-P39` 依赖它）；改后直接执行被推迟的那段转换链，与 `T22` 退役同一根因 |
| 栈 `ToDyn` 结果不继承 `tempAliveFlag` | `emit_expr.ts` `applyCoercions` `case "ToDyn"` | **根本** | 栈 `dyn` 是非拥有借用视图，继承临时槽存活标志会被 `consumeValOwnership` 置否导致临时泄漏（`M5` 实证 C99 退出码 99） |
| 视图型臂尾的语句临时槽随视图提升到外层深度 | `emit_stmt.ts` `promoteEscapingArenaViewGuards` | **根本** | 只在臂尾结果是视图类型（`isViewType !== "no"`）时触发、只动 `tailMark` 之后且 `scopeDepth === fromDepth` 的临时槽，落实 `R03 §2` 擦除来源规则“右值临时取 `Temp_stmt`”；绑定到 `val` 的情形由检查器 `E0207` 拦截（探针 `N15`～`N17`）。`M4` 实证撤回后 ASan 告警 |
| 回归锁 | `tests/c99/p1b_codegen_tests.ts` 两个新用例 | 有效锁 | AST 级 `ToDyn` / `ToHeapDyn` / 四壳叶子 / `heap dyn` 直通断言 + 双后端矩阵（消毒器、活块审计、`drop` 计数）；`jrt` 前置 `jenny check` 零诊断校验由 `runJrtFn` 内置（§5 第 5 条） |

**汇总：** 根本 5 项、补丁 0 项、新增临时措施 0 项、退役临时措施 1 项（`T22`）。实施方自报“根本 4 项”是把后端 3 处合并计数，口径不同、结论一致。

## 3. 五维留出探针

全部探针在实施完成后由验收线独立编写，在验收 worktree（新树）与 merge-base 基线副本 `/tmp/jenny_orch_export_IVSnJs` 上对照实跑。正例在 `jrt` 与 C99（`--sanitize=asan,ubsan,lsan --rt-audit=alloc`）上取返回值对拍。

### 3.1 正例

| 编号 | 维度 | 入口 | 新树 `jrt` | 新树 C99 | 基线 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H01 | 本作用域 | `h01_basic` | pass，3612 | 3612，活块 0 | 拒绝：`E0211` ×13（结构体字段、`if` / `match` 叶子等） |
| H01 | 本作用域（四壳） | `h01_shells` | pass，160 | 160，活块 0 | 同上 |
| H01 | 本作用域（闭包 / 方法实参） | `h01_closure_method` | pass，2112222 | 2112222，活块 0 | 同上 |
| H02 | 成员导入 + 类型别名 `type HC = heap Cell` | `member_import` | pass，48 | 48，活块 0 | 拒绝：`E0211` ×1 |
| H03 | 模块限定 `dyn ops.Shape` / `heap ops.Cell` / `impl ops.Shape` | `qualified` | pass，227 | 227，活块 0 | 同上（同文件） |
| H04 | 同名异源（两模块各有 `Shape` / `Cell`），遮蔽名 vs 改名成对 | `same_name` | pass，91410（两版相等） | 91410，活块 0 | 91410（基线也通过） |
| H05 | `.jni` / `.jn` 配对（蓝图 `dyn` / `mut dyn` 形参、`impl` 方法、闭包体、带 `invariant` 结构体） | `paired` | pass，141428 | 141428，活块 0 | `check` 通过，但 C99 **`C_COMPILE_FAILED`**（`T22` 补偿没覆盖到的路径） |

### 3.2 反例（健全性对抗）

| 编号 | 构造 | 新树 | 基线 |
| :--- | :--- | :--- | :--- |
| N1 | `val d: dyn Tr = a` 后 `sink(own a)` 再 `d.get()` | `E0202` | **0 诊断**；`jrt` `STALE_REF`，C99 **ASan heap-use-after-free** |
| N2 | 返回本地 `heap A` 擦除成的 `dyn Tr` | `E0207` | **0 诊断**；C99 **heap-use-after-free** |
| N3 | 返回含本地 `heap A` 视图的 `Holder { d: a }` | `E0207` | `E0211`（码不同，同样拒绝） |
| N4 | 视图存活期间 `a = new heap A { … }` | `E0202` | **0 诊断**；`STALE_REF` / **heap-use-after-free** |
| N5 | 同一调用 `two(a, mut a)`（`dyn` 与 `mut dyn` 别名） | `E0106` | `E0106` |
| N6 | `fn mk(own a: heap A) -> dyn Tr { return a }` | `E0207` | **0 诊断**；C99 **heap-use-after-free** |
| N7 | 无 `impl` 的 `heap Z` 擦除 | `E0512` | `E0512` |
| N8 | `return if flag { p } else { a }`（`a` 为本地） | `E0207` | **0 诊断**；C99 **heap-use-after-free** |
| N9 | `Holder { d: new heap A { … } }` 绑定后使用 | `E0207` | **0 诊断**；C99 **heap-use-after-free** |
| N10 | 只读 `val a` 传 `mut dyn` | `E0106` | `E0106` |
| N11 | `heap dyn Tr -> dyn T2`（`D182`） | `E0345` | `E0345` |
| N12 | `heap A -> A`（`D97`） | `E0216` | `E0216` |
| N13 | 视图存活期间 `a.inc()` | `E0202` | **0 诊断** |
| N14 | `heap ga.Cell` 擦除进同名异源 `dyn gb.Shape` | `E0512` | `E0512` |
| N15～N17 | `val d: dyn Tr = if / match / ?? { new heap A {…} …}` 绑定语句临时 | `E0207` | `E0211` |

**结论：** 新树全部按规范拒绝；正例两后端返回值一致、消毒器与活块审计全绿。基线因 `compatCo` 不挂 `ToDyn`，所有权检查器看不到“借用擦除”这条边，**N1 / N2 / N4 / N6 / N8 / N9 / N13 七类视图失效 / 逃逸在基线零诊断通过，C99 实测 heap-use-after-free**。`D424` 登记时写的“运行违例：否”低估了影响；本单的根因修复把它们一并关闭了（见 §6 告知第 1 条）。

### 3.3 范围外观察（基线一致、与本单根因独立）

| 编号 | 现象 | 新树 / 基线 | 处置 |
| :--- | :--- | :--- | :--- |
| G1 | 泛型体内把 `x: T`（`T: Tr`）或 `x: heap T` 擦除为 `dyn Tr` 报 `E0512`“`T` 未实现 trait `Tr`” | 相同 | `R03 §2` 只写“具体类型值”擦除，泛型形参擦除没有明文；按铁律 1 不臆造，只作告知 |
| G2 | `fn g<T: Boxable>(x: heap T)` 以 `heap A` 实参调用推不出 `T`（`E0345`），显式 `g<A>(h)` 正常 | 相同 | **新登记 [`D438`](../ledger/compiler.md#d438)**（⚪ 能力缺口，非健全性） |

## 4. 撤回变异（`/tmp` 导出副本 `f21a94fe`，逐刀单独撤回、跑完还原，并用 `diff -rq` 确认还原到验收树）

| 刀 | 撤回内容 | `p1b_codegen_tests` | 留出探针 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| M1 | 删 `compat.ts` 新增的 `heap T -> dyn` `ToDyn` 行 | **44 / 47**：`P1F_E0203-P4…` 报 `MISSING_TODYN_COERCION`；AST 锁报“`show(c)` 实参 `e.coerce` 不得为 `undefined`”；矩阵 17 条 `E0211` | N1 / N2 重新零诊断；H01 回到 13 条 `E0211`；H05 C99 `MISSING_TODYN_COERCION` | 精准变红 |
| M2 | `??` 左侧不再执行被推迟的 `ToDyn` | **45 / 47**：`P1F_E0211-P22` 与矩阵报 `MISSING_TODYN_COERCION` | H01 `h01_shells` C99 失败关闭 | 精准变红 |
| M3 | `catch` 成功侧不再执行被推迟的 `ToDyn` | **45 / 47**：`P1F_E0207-P39_all_three_fns` 与矩阵报 `MISSING_TODYN_COERCION` | H01 `h01_shells` C99 失败关闭 | 精准变红 |
| M4 | `promoteEscapingArenaViewGuards` 不提升臂尾临时槽 | **46 / 47**：矩阵消毒器告警 | — | 精准变红 |
| M5 | 栈 `ToDyn` 恢复继承 `tempAliveFlag` | **46 / 47**：矩阵 C99 退出码 99 | — | 精准变红 |

`D182`（`heap dyn T1 -> dyn T2` 报 `E0345`）由新增 AST 锁与 `N11` 双重锁住。

## 5. 五项强制核查

1. **实测核对：** 实施方所报 `p1b_codegen_tests` 47 / 47、`patch_census` 7 列、`regress` 50 / 50、`impact_scan` 0 与主控 / 验收线实测一致；实施方 fuzz 种子 `847416002` 与主控 `847416003` / `847416004` 均为 0 缺陷。
2. **修法性质：** 见 §2，全部根本，无补丁、无新增 `TEMP`。
3. **台账只追加：** `D424` 总览行只改状态列，卡片状态轨迹只追加；`T22` 状态列末尾追加。本次验收追加“已验收”并新增 `D438` 总览行与卡片，未改写既有内容。
4. **健全性底线：** 本单引入或本单范围内的健全性缺陷 **0**；反而关闭了基线 7 类视图失效 / 逃逸漏检（§3.2）。
5. **运行期夹具前置校验：** 新增双后端用例经 `runJrtFn` 内置 `prepareCheckedCoreProgram` 零错误断言，无豁免。

## 6. 需留意事项（告知）

1. **`D424` 实际影响大于登记口径：** 基线（merge-base `49658e9b`）因缺 `ToDyn`，`heap T` 擦除进栈 `dyn` 后视图存活期间的 `own` 移走、重赋值、原地改写，以及返回本地 / `own` 形参 / 语句临时视图（含 `if` 壳与结构体字段），共 7 类均零诊断通过，C99 实测 heap-use-after-free（`N1`/`N2`/`N4`/`N6`/`N8`/`N9`/`N13`）；本单已一并关闭，不需另立条目。
2. **行为变化（新接受）：** 基线对结构体 `dyn` 字段、`if` / `match` / `??` / `catch` 叶子位的 `heap T` 借用擦除误报 `E0211`，本单起按 `R03 §2` 借用擦除放行；全仓 `impact_scan` 0 变化，说明现有语料没覆盖这些位置，留出探针 H01～H05 已补上。
3. **后端失败关闭收紧：** `coerceValToExpected` 不再兜底任何“缺 `ToDyn` 的擦除”，日后前端漏挂 `ToDyn` 会在 C99 直接报 `MISSING_TODYN_COERCION`，而不是静默包装。
4. **新登记 `D438`（范围外、基线既有、非健全性）：** `heap T` 泛型形参推不出类型实参（`E0345`）。
5. **规范空白提示（未登记）：** 泛型体内把受 `Tr` 约束的类型形参擦除为 `dyn Tr` 报 `E0512`（基线相同）；`R03 §2` 只规定具体类型擦除，是否允许需要规范线另定。
6. **`M4` / `M5` 只有一个用例锁住：** 两处 C99 临时生命周期修正目前只由 `Ref1a_D424_heap_to_dyn_dual_backend_matrix` 一例变红，覆盖面偏窄，但足以防回退。
7. **待办总表：** `docs/plan/todo.md` 只有批次级条目（同时覆盖 `Ref-0`～`Ref-4a`），没有本单独立的 `- [ ]` 行，本次不勾选，留波次出口处理。

## 7. 流程摩擦

1. 验收提示词建议单个变异用 `spec_corpus.ts --only=` 加速定位，但本单的核心回归锁在 `compiler/tests/c99/p1b_codegen_tests.ts`，该脚本不支持按用例过滤，每刀只能整套跑（实测约 20～50 秒 / 刀）；照做完成，未受阻。

## 8. 结论

**已验收。** `compat.ts` 在唯一兼容判定入口为 `heap T -> dyn Trait` 补挂 `ToDyn`，后端 `T22` 补偿全部删除并改为失败关闭，相关 C99 临时生命周期一并修正；门禁全绿，撤回 5 刀全部精准变红，五维留出探针全部符合规范，基线 7 类视图失效 / 逃逸漏检被关闭。`D424` → 已验收（根本），`T22` → 已验收（根本，已退役）。另登记范围外 `D438`。
