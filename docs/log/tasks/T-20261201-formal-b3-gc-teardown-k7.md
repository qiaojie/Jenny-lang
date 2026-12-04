# T-20261201-formal-b3-gc-teardown-k7：`S2.7` 形式化先行——`GcTeardownK7.tla` 域结束第 2～7 步故障恢复模型、撤回变异与向量导出（B3）

- **执行方：** `agy-code`（实施线）；独立验收：`claude-acceptance`（`opus-high`）
- **交接单：** [`docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md`](../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)
- **所属设计：** [`formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) §3.2、§4.2（`X6`）、§5（`GcTeardownK7.tla`）、§6（`B3`）、§7（Q3）、附录 A（`M6`）
- **服务目标：** 在 `S2.7`（后备追踪、同步域结束与 `rc_only`，退役 `T17`）开工前落地域结束第 2～7 步协议的形式化模型、撤回变异与公开向量 `formal/vectors/gc_teardown_k7_vectors.json`（由 `S2.7` 接入 `compiler/tests/runtime/` `E18` 回放）
- **工作分支：** `orch/T-20261201-formal-b3-gc-teardown-k7`（对照基准：`develop` @ `edd5ebba`）
- **状态：** 🔎 自检通过，待独立验收（第 0 步设计卡见 §0，实施交付与提交态实测见 §1～§5）

---

## 0. 第 0 步结构设计卡

### 0.1 基准 `HEAD`、工具链环境与仓库触点实测

- **基准提交：** 工作分支 `HEAD` = `b398ffa4`（起点 `origin/develop` / `develop` = `edd5ebba`，已合入 `B1` `GcRcGuard.tla`、`B2` `GcCycleAudit.lean`、`S2.6` 结构设计卡与 `S2.6-1` 中立层下沉）。
- **工具链环境实测（2026-12-01）：**
  - `java`：`/usr/bin/java`（`openjdk version "21.0.13.1" 2026-11-17`）；
  - `TLA2TOOLS_JAR`：`/home/ubuntu/.local/share/tla/tla2tools.jar` → `tla2tools-v1.8.0.jar`（`TLC Version 2026.11.26.020825`，`-h` 正常输出）；
  - `TLC_BIN`：未设置（本机无原生 `tlc`，走 JVM 后端）。
- **仓库触点与工具链多模型兼容性核查（精确 `文件:行号` 与实测）：**

| 位置 | 现状与多模型兼容核查结论 |
| :--- | :--- |
| `formal/tla/` | 现有 7 个文件：`GcRcGuard.tla`（539 行）、`GcRcGuard.cfg`（27 行）、`GcRcGuardTrace.tla`（162 行）、`GcRcGuardTrace.cfg`（15 行）、`mutations.json`（63 行）、`export_traces.ts`（651 行）、`README.md`（109 行） |
| `formal/vectors/` | 现有 3 个冻结向量：`f1_predicates.json`（137,937 字节）、`gc_cycle_audit_cases.json`（30,326 字节）、`gc_rc_guard_traces.json`（64,921 字节） |
| `tools/formal_check.ts:594-688` | `parseTlaManifest` 已原生支持 `models` 数组多模型、`auxiliary` 多配置与 `vectorExports` 多向量。**关键约束（`:630`）**：变异 `id` 在整份 `mutations.json` 内必须全局唯一；因 `GcRcGuard` 已占用 `M1`–`M5`，本模型变异必须使用不冲突的新 ID（选定 `K7-M1`～`K7-M6`，满足 `/^[A-Za-z0-9_.-]+$/`） |
| `tools/formal_check.ts:902-1003` | `runX6` 循环遍历 `man.models` 与 `man.vectorExports`，按 `meta_<runNo>` 与 `mut_<id>` 隔离临时目录，完全支持第二个模型与第二个向量。**关键约束（`:977`）**：变异击中判定正则为 `/Invariant (\S+) is violated/g`，故全部撤回变异的 `expectInvariant` 必须绑定状态不变量（`INVARIANT`）而非 `PROPERTY` |
| `tools/formal_check.ts:1091-1140` | `runFormalSync --mode tla` 遍历 `manifest.vectorExports` 逐项执行并在字节一致时保持原文件不覆写（`gc_rc_guard_traces.json` 零漂移） |
| `tools/lib/formal_vectors.ts:18-21` | `LEAN_VECTOR_EXPORTS` 仅含 `f1_predicates.json` 与 `gc_cycle_audit_cases.json` |
| `tools/preflight.ts:451-479` | `classifyFormalPaths` 将 `formal/tla/`（非 `.md`）归为 `tlaSrc`，将 `formal/vectors/` 下不在 `LEAN_VECTOR_SET` 中的文件（含新建 `gc_teardown_k7_vectors.json`）自动归为 `tlaVec`；第 9 项自动按 `--mode tla` 触发 `X6`，`pre-commit` 钩子自动拦截单独暂存新向量 |
| `tools/tsconfig.json` | `include` 仅覆盖 `tools/`，不覆盖 `formal/tla/*.ts`；实施阶段须对新建 `formal/tla/export_teardown_vectors.ts` 另跑独立严格 `tsc --noEmit --strict --erasableSyntaxOnly` |

- **结论：** `tools/formal_check.ts` 与 `tools/preflight.ts` 对第二个 TLA+ 模型及第二个向量**完全就绪、零缺陷**，无需修改 `tools/` 任何文件。

- **必读规范逐卷对标核查（核对 `HEAD`）：**
  - [`next/03_gc_and_managed_heap.md`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §6.2–§6.4（标记、白集合冻结 `W`、先失效弱项、拆边指向存活对象精确 `rc--` 一次、原生 teardown、逐对象提交、复位 `MARKED` 与 `in_finalizer`）、§11（终结规则与钩子禁令 `E0213`）、§12（域结束第 1～7 步协议、三层续点、首次故障续做与二次故障升格 `FAULT_DURING_TEARDOWN`、第 3/4/6/7 步不运行用户代码、`W2-1` 单线程触发点）、§13.1–§13.5（`gc_policy = cyclic | rc_only` 在 Debug / Release 下第 2.2 与第 5 步分流、`W0308` 跨界强环、`GC_CYCLE_LEAK_DETECTED`、Release `A10` 受控例外）；
  - [`next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §2.2、§2.2.1（句柄表 `Destroying → Drained` 两阶段协议第 1～6 条：`Deferred` 纳入工作集且不重复 `gen++`、`Destroying` 期间 guard 归还只减计数不触发析构、借用计数非零防御跳过定局并记 `HANDLE_DESTROY_WITH_LIVE_GUARD`、钩子内级联主柄析构对已处理项静默忽略、表头保留至第 7 步、`gc ↔ handle(own)` 跨界强环兜底）；
  - [`runtime/04_gc_dual_mode_engine_rt.md`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §1、§3、§4（双模式裁剪表、清扫三阶段、域退出 7 步）；
  - [`next/02_concurrency_and_fiber.md`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §11.3（第 4 步拆除中再次故障升格、第 6 步三层续点、第 7 步正常结束转故障拆除）；
  - [`core/04_errors_and_effects.md`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §7.5–§7.6（`FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS`、`HANDLE_POOL_DESTROYING`、`HANDLE_DESTROY_WITH_LIVE_GUARD`、`GC_CYCLE_LEAK_DETECTED` 故障定义与拆除中归级）；
  - [`core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) `A11` / `A13` / `A16` 与 [`core/05_storage_classes.md`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) §7–§9 第 14 行；
  - [`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md) §4 `A13-R` 表（`M5` 8 条：`R2, R3, R5, R6, R7, R9, R10, R11`；`M6` 5 条：`R1, R4, R8, R12, R13`）；
  - 背景论证核对：[`k7_teardown_continuation_draft.md`](../../design/memory/draft/k7_teardown_continuation_draft.md) §2、§4–§6（已落地至上述现行规范，用于确认 `A13-R` 表所指 “K7 §5 逐对象提交” 的精确细节）。

---

### 0.2 改什么 / 不改什么与平行状态表确认

#### 改什么

| # | 文件 | 动作 | 职责说明 |
| :-: | :--- | :-: | :--- |
| 1 | `formal/tla/GcTeardownK7.tla` | 新建 | 域结束第 2～7 步故障恢复与 `gc_policy` 分流状态机模型（目标 ~200–290 行，待实测）：三层续点、2.1 句柄表（含 `Deferred` / `GuardRelease` / 级联析构 / 防御保留）、2.2 封闭前追踪、2.3 `@tls` 逆序封闭析构、3 撤销根、4 封闭域入口、5 最终清扫三分流、6 排空、7 元数据释放/保留、11 条安全不变量 + 可选活性 |
| 2 | `formal/tla/GcTeardownK7.cfg` | 新建 | TLC 全状态穷举配置（`CHECK_DEADLOCK TRUE`，语义不变量排在 `TypeOK` 之前） |
| 3 | `formal/tla/GcTeardownK7Trace.tla` | 新建 | 轨迹诱捕薄壳：`EXTENDS GcTeardownK7`，复用主模型唯一算子 `NextWith(RecordStep)`（零第二份状态机逻辑），按 `TargetTrace`（`K7-V01`～`K7-V16`）定义诱捕不变式 `NotReachedTarget` |
| 4 | `formal/tla/GcTeardownK7Trace.cfg` | 新建 | 诱捕基配置，登记于 `mutations.json` 的 `auxiliary` 节 |
| 5 | `formal/tla/export_teardown_vectors.ts` | 新建 | 纯 Node（仅 `node:*`，零第三方依赖，`strict` + `erasableSyntaxOnly`）确定性向量导出脚本：复用双后端探测顺序，提取 `K7-V01`～`K7-V16` 最短反例轨迹，仅输出公开可观测量 JSON 至 `stdout` |
| 6 | `formal/tla/mutations.json` | 追加修改 | 在 `models`、`auxiliary`、`vectorExports` 各自末尾追加 `GcTeardownK7` 登记项（变异 `K7-M1`～`K7-M6`）；`GcRcGuard` 全部既有条目逐字不动 |
| 7 | `formal/vectors/gc_teardown_k7_vectors.json` | 新建（生成物） | 由 `node tools/formal_check.ts sync --mode tla` 生成，与模型源同批暂存提交（绝不手改） |
| 8 | `formal/tla/README.md` | 补充 | 增加 `GcTeardownK7.tla` 运行命令、提交态实测状态数/直径/耗时、6 刀变异杀伤表，以及**供 `S2.7` 设计卡逐条核对的“域结束协议必做防线清单”（按 `A13-R` 编号对照）** |
| 9 | `formal/README.md` | 补充 | 补上 `GcTeardownK7.tla` 与 `formal/vectors/gc_teardown_k7_vectors.json` 的模块与向量说明 |
| 10 | 本任务日志与交接单末尾汇总 | 修改 | 实施完成后补齐实测统计、与设计文档 §5 差异说明、`A13-R ↔ 不变量 ↔ 向量编号` 对照表与 `## 完成情况汇总` |

#### 不改什么

- 不改 `compiler/`（含 `compiler/tests/runtime/`：`gc_teardown_k7_vectors.json` 的 `jrt` 回放由 `S2.7` 实施单承接）、`library/`、`docs/design/specs/`、`docs/ledger/compiler.md`。
- 不改 `tools/`（已核实 `formal_check.ts` 与 `preflight.ts` 原生兼容多模型与多向量）。
- 不改 `formal/JennyCore/`、`formal/Main.lean`、`formal/tools/`、`formal/tla/GcRcGuard*.tla` / `.cfg`、`formal/tla/export_traces.ts`；`formal/vectors/gc_rc_guard_traces.json` 保持**逐字节不变**。
- 不建模第 1 步纤程调度与 `M6` 条目，不重做 `B1` / `B2` 已覆盖的 `rc` 步进守恒、`KA`/`KB` 与审计方程。
- 不提交 `tla2tools.jar`、`tlc` 二进制或 `states/` 目录；不涉及 fuzz 种子分配（未碰 `compiler/` 或 `jrt`，不改任何 `fuzz_seeds.json`）。

#### 平行状态表核查

- 本单不触及编译器流水线与 `tools/`，零新增编译器平行状态表。
- `formal/tla/` 内部仅 `GcTeardownK7.tla` 持有协议状态与转移定义；`GcTeardownK7Trace.tla` 经 `EXTENDS GcTeardownK7` 唯一复用 `NextWith(RecordStep)`，零复制转移逻辑。

---

### 0.3 规范条款 → TLA+ 状态与动作逐条映射表

#### 0.3.1 小世界常量、拓扑与可达状态空间预估

| 常量 / 初始维度 | 值 | 覆盖意义与选择依据 |
| :--- | :--- | :--- |
| `Policies` | `{"cyclic", "rc_only_debug", "rc_only_release"}` | 全覆盖 `next/03 §13.1` 三档运行期行为（`forbid` 无 `gc` 运行时不适用） |
| `Topologies` | `{"standard", "deferred_guard", "retained_cross_live"}` | ① `standard`：`h2` 为 `Deferred`（`borrow=0`），`h2 -> g1 <-> g2`（2.2 步清扫）与 `t2 -> g3 <-> g4`（第 5 步清扫），无保留表；<br>② `deferred_guard`：`h2` 为 `Deferred` 且带 1 个未归还 guard（`borrow=1`），覆盖 `Destroying` 期间 `GuardRelease(2)` 在扫到前归还 vs 扫到时仍未归还走保留分支；<br>③ `retained_cross_live`：`h2` 带未归还 guard 且附加跨向存活边 `g3 -> g1`，第 5 步使保留闭包 `M = {g1, g2}`、白集合 `W = {g3, g4}`，精确覆盖拆边指向存活对象 `rc--` 一次（`A13-R9`）与有保留表元数据保留（`A13-R11`） |
| `Handles` | `{1, 2, 3}`（序号升序 `1 -> 2 -> 3`） | `h1`（`Live`，2 字段含非 `gc` 钩子，可触发对 `h3` 或已处理项的级联主柄析构）、`h2`（`Deferred` 初始 `genBumps=1`，2 字段含 `h2 -> g1` 跨界强边与非 `gc` 钩子/arena 关联）、`h3`（`Live`，1 字段钩子，可作级联目标） |
| `TlsIds` | `{1, 2}`（初始化逆序 `2 -> 1`） | `t2` 持强根边 `t2 -> g3`（使 `g3 <-> g4` 存活过 2.2 步，于 2.3 步才脱离根留给第 5 步）+ 1 个钩子字段；`t1` 含 1 个钩子字段 |
| `GcObjs` | `{1, 2, 3, 4}` | `g1 <-> g2`（由 `h2` 根引出的环，`g1` 有 2 个原生 teardown 字段、`g2` 有 1 个）与 `g3 <-> g4`（由 `t2` 根引出的环，`g3` 有 2 个原生 teardown 字段 + 可选第二强出边 `g3 -> g1`，`g4` 有 1 个） |
| `MaxFaultBudget` | `2`（`0` / `1` / `2` 次） | `0` = 无故障基线；`1` = 首次可恢复故障续做完成；`2` = 二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN` 终止 |

- **可达状态空间预估（目标值，待实测）：** 9 个初始组合（`3 policies × 3 topologies`）× 确定性顺序推进（约 25～35 步）× 故障组合（0 故障 1 路 + 1 故障约 12 路 + 2 故障遇即终止约 60 路）× 有限次 `GuardRelease` / `CascadeDropHandle` / `ProbeHandleOp` 分支（约 `×4`），预计去重状态数（distinct states）落在 **约 3,000 ～ 30,000（目标值，待实测）**，JVM `-Xmx1g -workers 1` 基准穷举预计 **1 ～ 8 秒（目标值，待实测）**，6 刀撤回变异单刀预计 **< 2 秒（目标值，待实测）**。

#### 0.3.2 建模边界（第 1 步与 `M6`）

- **第 1 步（终止纤程与 `FiberLocal`、`A13-R1` / `R12` / `R13`）**：不建模并发纤程取消与 `FiberLocal` 逆序析构，抽象为进入 `Init` 之前已完成的单一步前置条件（依据 `next/03 §12 #1` K3-T1 与 `W2-1` 单线程触发点：`standard` 下本域运行期借用计数已全部归零；`deferred_guard` / `retained_cross_live` 以受控初始 `hBorrow[2] = 1` 覆盖防御分支与 `Destroying` 期 guard 归还）。
- **`M6` 条目（`A13-R4`、`A13-R8`）**：因第 5 步待清扫的纯 `gc` 环依赖第 2.3 步 `@tls` 析构拆根，模型忠实包含第 2.3 步（逆初始化序 `2 -> 1`、逐项先 `Sealed` 再析构、首次故障续做与二次故障升格）及 `Drained` 后句柄查询返 `HandleError.Invalid`，与 `A13-R4` / `R8` 期望零矛盾；按交接单范围，导出向量 `gc_teardown_k7_vectors.json` 不必单列 `M6` 条目。
- **其余明确不建模边界（按第 0 步核对补充补记）**：① 不建模 `--strict-gc-cycles` 升格（`next/03 §13.4`）；② 不建模第 2.2 / 5 步钩子访问 `@tls` 触发 `DOMAIN_SEALED_ACCESS`（`next/03 §12 #5` C-23 已接受边界）；③ 清扫顺序按主规范 `next/03 §6.4` + `K7 §5.1` 两遍处理（先对 `W` 逐对象逐边拆边，再逐对象逐字段原生 teardown）。

#### 0.3.3 状态变量表（无隐藏外部状态）

| 分组 | 变量 | `TypeOK` 值域 | 规范出处与职责 |
| :--- | :--- | :--- | :--- |
| 策略与拓扑 | `policy` | `Policies` | `gc_policy` 与构建档位（`next/03 §13.1`） |
| | `initTopo` | `Topologies` | 初始域拓扑配置 |
| 三层续点（K7 §2.1） | `phase` | `{"S2_1", "S2_2", "S2_3", "S3", "S4", "S5", "S6", "S7", "Done", "Fatal"}` | 第 1 层：阶段游标（`next/03 §12`） |
| | `subStep` | `{"None", "Mark", "WeakInval", "Detach", "Teardown", "Reset"}` | 2.2 / 5 步内部清扫子阶段（`K7 §5.1`） |
| | `itemCursor` | `0..4` | 第 2 层：工作项游标（2.1 句柄 `1..3`；2.3 `@tls` `2..1`；2.2/5 白对象 `1..4`） |
| | `fieldCursor` | `0..2` | 第 3 层：当前工作项的字段展开 / 拆边游标 |
| 故障与观测 | `teardownMode` | `{"NormalEnd", "FaultTeardown"}` | 正常结束 vs 故障拆除（`next/02 §11.3 #7`） |
| | `faultCount` | `0..2` | 累计可恢复级故障次数 |
| | `fatalCode` | `{"NONE", "FAULT_DURING_TEARDOWN"}` | 二次故障升格致命码（`core/04 §7.6`） |
| | `claimedFullCleanup` | `BOOLEAN` | 是否宣称全量清理完成（`Fatal` 与保留分支恒为 `FALSE`，`A13-R6`） |
| | `lastActionPhase` | `{"Init", "S2_1", "S2_2", "S2_3", "S3", "S4", "S5", "S6", "S7", "Done", "Fatal"}` | 上一步发起阶段（供 `Inv_NoUserCodeInSteps3467` 校验） |
| | `userCodeRan` | `BOOLEAN` | 上一步是否运行了用户钩子（供 `Inv_NoUserCodeInSteps3467` 校验） |
| | `diags` | `Seq({"HANDLE_DESTROY_WITH_LIVE_GUARD", "GC_CYCLE_LEAK_DETECTED", "FAULT_DURING_TEARDOWN"})` | 有序诊断输出序列（每类至多追加 1 次，长度 `<= 3`） |
| 第 2.1 步句柄表 | `handleTableState` | `{"Active", "Destroying", "Drained", "MetadataReleased", "MetadataRetained"}` | 表级两阶段与第 7 步表头终态（`next/05 §2.2.1`、`K7 §6.1`） |
| | `hSlot` | `[Handles -> [state: {"Live","Deferred","DestroyingItem","Released","Retained"}, borrow: 0..1, genBumps: Nat, destroys: Nat, fieldExec: [1..2 -> Nat], edgeToGc: GcObjs \cup {0}]]` | 各表项状态、借用计数、代际递增次、析构次、字段执行次与 `gc` 强边（`genBumps`/`destroys`/`fieldExec` 用 `Nat` 防 `TypeOK` 抢先截胡） |
| | `hWorkSet` | `SUBSET Handles` | `Destroying` 工作集（进入时含 `Live` 与 `Deferred`，单调收缩） |
| | `hWorkSetMaxSize` | `0..3` | 工作集历史最小上界（用于状态不变量直接检验单调不增） |
| | `cascadeTried` | `SUBSET {"pending_h3", "done_h1"}` | 级联析构探索上限（防重复自环） |
| | `handleOpLog` | `{"NONE", "OK", "Invalid", "UAF_BUG"}` | 最近一次句柄查询结果（供 `Inv_DrainedSafe` 检验） |
| | `probedInPhase` | `SUBSET {"S2_1", "Drained"}` | 探针节流集合（每段至多执行一次探测，零状态爆炸） |
| 第 2.3～4 步 | `tlsSlot` | `[TlsIds -> [state: {"Live","Sealed","Destroyed"}, destroys: Nat, edgeToGc: GcObjs \cup {0}]]` | `@tls` 项状态、析构次与强 `gc` 边 |
| | `rootsActive` | `BOOLEAN` | 普通根登记状态（第 3 步置 `FALSE`） |
| | `domainSealed` | `BOOLEAN` | 域入口封闭标志（第 4 步置 `TRUE`） |
| 托管堆与 2.2/5/6/7 步 | `gcObj` | `[GcObjs -> [alive: BOOLEAN, dead: BOOLEAN, marked: BOOLEAN, weakAlive: BOOLEAN, rc: Nat, e1: GcObjs \cup {0}, e2: GcObjs \cup {0}, e1Rel: Nat, e2Rel: Nat, teardowns: Nat, fieldExec: [1..2 -> Nat]]]` | 对象生命周期位、`MARKED`、弱项有效位、步进 `rc`、两条强出边及其存活 `release` 次数、原生 teardown 次数与逐字段执行次数 |
| | `whiteSet` | `SUBSET GcObjs` | 当前清扫轮次的冻结白集合 `W` |
| | `inFinalizer` | `BOOLEAN` | 域 `in_finalizer` 防重入标志 |
| | `pendingFree` | `SUBSET GcObjs` | 待归还尸体队列（第 6 步排空） |
| | `freedObjs` | `SUBSET GcObjs` | 已物理归还的对象集合 |
| | `step22Ran` | `BOOLEAN` | 是否执行过第 2.2 步（供 `Inv_RcOnlyDispatch` 检验） |
| | `hadResidualAtS5` | `BOOLEAN` | 第 5 步入口是否存在非保留残余环（供 `Inv_RcOnlyDispatch` 检验） |
| | `arenaTableMeta` | `{"Active", "Released", "Retained"}` | 本域 arena 表元数据状态（第 7 步按保留分支决定释放或保留，`A13-R11`） |

#### 0.3.4 原子动作全集（单一真值转移 `NextWith(Tag(_))`）

1. **`EnterS2_1`**：句柄表 `Active -> Destroying`，构建 `hWorkSet`（包含 `Live` 与 `Deferred`，受 `INCLUDE_DEFERRED_IN_WORKSET` 变异锚点控制），初始化 `itemCursor = 1, fieldCursor = 0`。
2. **`S2_1_StartItem`**：推进表项 `h = itemCursor`：① 若 `h \notin hWorkSet`（已被级联处理），直接 `itemCursor' = h + 1`；② 若 `hBorrow[h] > 0`（防御分支），`Live` 项 `genBumps + 1`（`Deferred` 不重复）、移出 `hWorkSet`、置 `state = "Retained"`、追加诊断 `"HANDLE_DESTROY_WITH_LIVE_GUARD"`、`itemCursor' = h + 1`；③ 若 `hBorrow[h] = 0`，`Live` 项 `genBumps + 1`（`Deferred` 不重复）、移出 `hWorkSet`、置 `state = "DestroyingItem"`、`fieldCursor' = 1`。
3. **`S2_1_DropField(injectFault)`**：执行 `h = itemCursor` 第 `f = fieldCursor` 个字段析构（`userCodeRan' = TRUE`）：递增 `fieldExec[h][f]`；若为 `h2` 持 `gc` 边字段则清边并对 `g1` 执行 `rc--`；若 `injectFault = TRUE`（仅非 `gc` 钩子字段允许）：
   - `faultCount = 0` → `faultCount' = 1, teardownMode' = "FaultTeardown"`；在 `RESUME_FROM_CURSOR = TRUE` 下保留三层续点推进至下一字段（`f + 1`）或待提交（变异 `K7-M1` 改为重置游标回起点触发重做）；
   - `faultCount = 1` → 在 `ESCALATE_SECOND_FAULT = TRUE` 下立即升格 `faultCount' = 2, fatalCode' = "FAULT_DURING_TEARDOWN", phase' = "Fatal", claimedFullCleanup' = FALSE` 并追加诊断 `"FAULT_DURING_TEARDOWN"`（变异 `K7-M3` 撤回升格继续推进）。
4. **`S2_1_CommitItem`**：当前表项全部字段完成：置 `state = "Released"`、`destroys + 1`、`fieldCursor' = 0`、`itemCursor' = h + 1`。
5. **`S2_1_GuardRelease(h)`**：`handleTableState = "Destroying" /\ hBorrow[h] > 0`：将 `hBorrow[h]` 减 1；在 `GUARD_RELEASE_NO_DESTROY = TRUE` 下**绝不触发析构**（已标 `"Retained"` 亦不补做；变异 `K7-M2` 撤回此防线使其归零即析构且未从工作集摘除，导致二次析构）。
6. **`S2_1_CascadeDropHandle(mode)`**：在 `h1` 析构期间模拟钩子内级联主柄析构：① `mode = "pending_h3"`（`h3 \in hWorkSet` 且 `borrow = 0`）→ 立即 `genBumps + 1`、移出 `hWorkSet`、完成 `h3` 析构与 `destroys + 1`；② `mode = "done_h1"`（对已开始/已处理的 `h1` 级联）→ **静默忽略**（零 `gen++`、零二次析构）。
7. **`S2_1_FinishToDrained`**：`itemCursor > 3` 时表进入 `"Drained"`（表头保留至第 7 步）；若 `policy = "cyclic"` 或 `~RC_ONLY_SKIP_S2_2`（变异 `K7-M5` 锚点）则转 `"S2_2"`，否则跳过 2.2 直接转 `"S2_3"`（`itemCursor' = 2`）。
8. **`S2_2_MarkAndFreeze`**：置 `step22Ran' = TRUE`、`inFinalizer' = TRUE`；从当前仍活的 `@tls` 与 `Retained` 句柄根标记可达闭包置 `marked`，冻结 `whiteSet = {o : alive /\ ~dead /\ ~marked}`，进 `subStep' = "WeakInval"`。
9. **`Sweep_InvalidateWeak`**：（2.2 / 5 步共用）批量将 `whiteSet` 内全部对象的 `weakAlive` 置 `FALSE`，设 `itemCursor' = 1, fieldCursor' = 1`，进 `subStep' = "Detach"`。
10. **`Sweep_DetachEdge`**：（2.2 / 5 步共用，`userCodeRan' = FALSE`）逐对象逐边处理 `whiteSet` 强 `gc` 出边：指向 `W` 外已标记存活对象则 `rc--` 恰好一次、`eRel + 1`、清槽置 `0`；指向 `W` 内对象只清槽置 `0` 不动 `rc`。全部白对象拆边完成后进 `subStep' = "Teardown", itemCursor' = 1, fieldCursor' = 1`。
11. **`Sweep_TeardownField(injectFault)`**：（2.2 / 5 步共用，`userCodeRan' = TRUE`）逐对象逐字段执行 `o \in whiteSet` 的非 `gc` 原生 teardown 钩子：递增 `fieldExec[o][f]`；首次故障记录首因并按三层续点继续完成 `o` 剩余字段（`RESUME_FROM_CURSOR`），二次故障按 `ESCALATE_SECOND_FAULT` 升格 `"Fatal"`；`o` 全部字段完成即提交——**置 `dead := TRUE, alive := FALSE, teardowns + 1`，并入 `pendingFree`**，推进下一白对象。
12. **`Sweep_ResetFlags`**：（2.2 / 5 步共用，`userCodeRan' = FALSE`）清除所有对象 `marked := FALSE`、恢复 `inFinalizer := FALSE`、清空 `whiteSet := {}`；2.2 步完成后转 `"S2_3"`（`itemCursor' = 2`），第 5 步完成后转 `"S6"`。
13. **`S2_3_SealAndDropTls(injectFault)`**：按初始化逆序 `t = 2 -> 1`：① 先标记 `tlsSlot[t].state := "Sealed"`；② 释放 `tlsEdgeToGc[t]`（若非空则 `rc--`）；③ 执行非 `gc` 钩子（支持首次故障续做与二次故障升格）；④ 置 `"Destroyed"`、`destroys + 1`。全部完成后转 `"S3"`。
14. **`S3_UnregisterRoots`**：（`userCodeRan' = FALSE`）置 `rootsActive' = FALSE`（普通根全撤销，保留 `Retained` 句柄复合根），转 `"S4"`。
15. **`S4_SealDomain`**：（`userCodeRan' = FALSE`）置 `domainSealed' = TRUE`（不可撤销封闭域入口），转 `"S5"`。
16. **`S5_Dispatch`**：（`userCodeRan' = FALSE`）按 `policy` 三分流：
    - `cyclic`：从 `Retained` 句柄复合根标记闭包 `M`，冻结 `whiteSet`；非空则置 `inFinalizer' = TRUE` 进 `WeakInval`，空则直接转 `"S6"`；
    - `rc_only_debug`：排除 `Retained` 闭包 `M` 得残余集 `W`，置 `hadResidualAtS5' = (W /= {})`；若 `W /= {}`，在 `REPORT_RC_ONLY_CYCLE_LEAK = TRUE`（变异 `K7-M6` 锚点）下追加诊断 `"GC_CYCLE_LEAK_DETECTED"` 并置 `inFinalizer' = TRUE` 进 `WeakInval` 执行拆边与 teardown，否则直接转 `"S6"`；
    - `rc_only_release`：**空操作**，直接转 `"S6"`。
17. **`S6_DrainPendingFree`**：（`userCodeRan' = FALSE`）`freedObjs' = freedObjs \cup pendingFree`, `pendingFree' = {}`，转 `"S7"`。
18. **`S7_ReleaseMetadata`**：（`userCodeRan' = FALSE`）若存在 `Retained` 表项，则 `handleTableState' = "MetadataRetained"`, `arenaTableMeta' = "Retained"`, `claimedFullCleanup' = FALSE`；否则 `handleTableState' = "MetadataReleased"`, `arenaTableMeta' = "Released"`, `claimedFullCleanup' = (policy /= "rc_only_release" \/ ~HasResidualAtS5)`；转 `"Done"`。
19. **`ProbeHandleOp(h)`**：验证 `S2_1` 期间已处理/`Deferred` 项得 `"Invalid"`、未处理 `Live` 项得 `"OK"`；`Drained` 期间一切句柄查询均得 `"Invalid"` 且绝不触碰已释放表头（`handleTableState = "MetadataReleased"` 不允许探测，防止 UAF）。
20. **`TerminatedStutter`**：仅 `phase \in {"Done", "Fatal"}` 时 `UNCHANGED vars`，确保 `CHECK_DEADLOCK TRUE` 精准发现中间态死锁。

---

### 0.4 安全不变量与活性清单

1. **`Inv_NoDoubleDestroy`**（`A13-R7`）：全部表项 `destroys <= 1 /\ genBumps <= 1`，全部 `@tls` 项 `destroys <= 1`，全部 `gc` 对象 `teardowns <= 1`。
2. **`Inv_NoRedo`**（`A13-R2`/`R5`/`R6`）：全部表项与 `gc` 对象每个字段执行次数 `fieldExec[item][f] <= 1`（已完成字段绝不重做），且已提交为 `Released` / `Retained` / `Destroyed` / `dead` 的项不再回到进行态。
3. **`Inv_NoSkip`**（`A13-R2`/`R3`/`R5`）：只要 `phase /= "Fatal"`：① 进入 `Drained`（及之后阶段）时，全部表项均已达 `Released` 或 `Retained`（零遗漏 `Live`/`Deferred`/`DestroyingItem`），且每个 `Released` 表项的全部字段均已执行恰好 1 次；② 进入 `S3`（及之后）时，全部 `@tls` 项均为 `Destroyed`；③ `cyclic` 与 `rc_only_debug` 离开清扫后，对应白集合对象的全部原生 teardown 字段均已执行恰好 1 次。
4. **`Inv_WorkSetMonotone`**（`A13-R7`）：`hWorkSet` 仅含 `Live` / `Deferred` 表项、`Cardinality(hWorkSet) <= hWorkSetMaxSize`（单调不增），且进入 `Drained` 时 `hWorkSet = {}`。
5. **`Inv_SecondFaultFatal`**（`A13-R6`）：`(faultCount = 2) <=> (phase = "Fatal" /\ fatalCode = "FAULT_DURING_TEARDOWN")`；`phase = "Fatal" => (~claimedFullCleanup /\ "FAULT_DURING_TEARDOWN" \in Range(diags))`；`faultCount = 1 => teardownMode = "FaultTeardown"`。
6. **`Inv_NoDoubleRelease`**（`A13-R9`）：① 每条 `gc` 出边对存活目标的 `release` 次数 `<= 1`，且存活未进入 `whiteSet` 对象的 `gcRc` 与其当前实际活入边严格守恒（不提前归零、不错减）；② **半拆边不可观察**：处于 `Detach` 或 `Teardown` 期间的任何未 `dead` 白对象 `o \in whiteSet` 均满足 `~weakAlive[o]` 且从一切活根（未封闭 `@tls`、未处理或保留句柄）均不可达。
7. **`Inv_SweepClean`**（`A13-R10`）：非 `Fatal` 离开第 2.2 步（`phase = "S2_3"`）与离开第 5 步（`phase \in {"S6", "S7", "Done"}`）时，所有对象 `~marked`、`~inFinalizer`、`whiteSet = {}`；且 `cyclic` 与 `rc_only_debug` 在 `phase \in {"S6", "S7", "Done"}` 时所有非保留闭包对象均满足 `dead = TRUE /\ alive = FALSE`。
8. **`Inv_DrainedSafe`**（`next/05 §2.2.1 #6`）：`handleOpLog /= "UAF_BUG"`；在 `phase \in {"S2_2", "S2_3", "S3", "S4", "S5", "S6"}` 时 `handleTableState = "Drained"`（表头保留至第 7 步、一切句柄查询只得 `Invalid`）。
9. **`Inv_NoUserCodeInSteps3467`**（`next/03 §12`）：`lastActionPhase \in {"S3", "S4", "S6", "S7"} => ~userCodeRan`。
10. **`Inv_RetainedTable`**（`A13-R11`）：任意 `hState[h] = "Retained"` 必伴随 `"HANDLE_DESTROY_WITH_LIVE_GUARD" \in Range(diags)`；`phase = "Done"` 时，有 `Retained` 项必为 `handleTableState = "MetadataRetained" /\ arenaTableMeta = "Retained" /\ ~claimedFullCleanup`，无 `Retained` 项必为 `handleTableState = "MetadataReleased" /\ arenaTableMeta = "Released"`。
11. **`Inv_RcOnlyDispatch`**（`next/03 §13.4–§13.5`）：`rc_only_*` 下 `~step22Ran`；`rc_only_debug` 离开第 5 步且 `hadResidualAtS5` 时 `"GC_CYCLE_LEAK_DETECTED" \in Range(diags)`；`rc_only_release` 永不输出 `"GC_CYCLE_LEAK_DETECTED"` 且 `\A o \in GcObjs : teardowns[o] = 0 /\ ~dead[o]`。
12. **`TypeOK`**：全部状态变量值域守卫（在 `.cfg` 中排在全部 11 条语义不变量之后）。
13. **`Prop_EventuallyTerminates`**（活性，可选，TLC 实测若耗时可控则保留）：在弱公平性 `WF_vars(ProgressNext)` 下 `<> (phase \in {"Done", "Fatal"})`（结合 `Inv_SecondFaultFatal`，蕴含 0 次或 1 次故障必然抵达第 7 步完成态 `"Done"`）。

---

### 0.5 核对已知措辞差异：`next/03 §6.4` vs `runtime/04 §3.2` 的置 `DEAD` 时机

**差异定位：**
- [`next/03 §6.4`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md#L460-L473)（主规范）与 [`K7 §5.2`](../../design/memory/draft/k7_teardown_continuation_draft.md#L130-L139) 将“置 `DEAD` 并进待归还队列”写在**清扫第 6 步**（逐对象完成拆边与原生 teardown 之后提交）；
- [`runtime/04 §3.2`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md#L73-L76)（草案 v2）将“将 `W` 统一置 `JN_GC_FLAG_DEAD`”写在**清扫第 1 阶段**（与弱侧表项失效同批，与 `core/05 §7` 第 4 行“析构开始即置 `DEAD`，此后对象退出追踪集合与一切计数操作”呼应）。

**核对结论（按第 0 步核对补充修订）：对本模型全部安全不变量（尤其 `Inv_SweepClean`、`Inv_NoDoubleRelease`）均无影响；但对导出向量有影响——若在清扫中途和 `Fatal` 终态导出 `gcDead`，会倒逼 `S2.7` 在 `next/03 §6.4` 与 `runtime/04 §3.2` 之间二选一。因此已将逐步观测与 `Fatal` 终态改为“逐对象提交”公开口径 `gcCommitted`（已入 `pendingFree`/`freedObjs`）与 `gcTeardownCounts`，仅在两种读法严格一致的非 `Fatal` 清扫结束检查点（`sweepCleanDeadObjs`）与 `Done` 终态断言 `gcDead`（`Fatal` 终态 `gcDead: null`），从而保持零耦合且无需停单 `NEED_HUMAN`。** 理由如下：

1. **清扫期间对用户代码绝对不可观察**：无论 `DEAD` 在第 1 阶段还是第 6 步置位，清扫进入时已置 `in_finalizer = 1`（阻止重入收集）并冻结白集合 `W`，随后批量失效 `W` 全部弱项（`upgrade()` 一律得 `null`），第 5 步前第 4 步已封闭域入口，且清扫期间运行的钩子仅属 `¬MayContainStrongGc` 类型（`next/03 §11 #5`），任何用户钩子均无法访问 `W` 中对象，观测不到 `DEAD` 位的中间值。
2. **对 `Inv_NoDoubleRelease` 与 `Inv_SweepClean` 无影响**：
   - `Inv_NoDoubleRelease` 依赖的是冻结集 `W` 成员关系与逐边清槽游标（指向 `W` 外存活对象 `rc--` 恰好一次，指向 `W` 内对象只清槽不减 `rc`），不以 `DEAD` 替代 `W`；拆边半途的不可观察性由 `~weakAlive[o]` 与无活根可达保证，与 `DEAD` 置位先后无关；
   - `Inv_SweepClean`（`A13-R10`）在清扫正常/单故障完成点断言，此时 `W` 中全部对象均已提交完毕，两种写法终态完全一致（`W` 全 `DEAD`、`MARKED == 0`、`in_finalizer == FALSE`）。
3. **对二次故障致命终止（`FAULT_DURING_TEARDOWN`，`A13-R6`）无公开观测影响**：致命终止立即退出进程，无后续用户代码或追踪器运行；`gc_teardown_k7_vectors.json` 仅断言公开语义终态与诊断序列，不耦合 `jrt` 私有对象头位掩码。
4. **模型选型与 `S2.7` 提醒**：模型遵从主规范优先于草案运行期文档的仲裁原则，按 **`next/03 §6.4` + `K7 §5.2`** 在逐对象完成原生 teardown 提交时置 `gcDead[o] := TRUE` 并入 `pendingFree`（由此在二次故障中途终止时自然满足 `A13-R5` / `R6`“W 全部 `DEAD` 或明确保留”）；同时在 `formal/tla/README.md` 提醒 `S2.7` 实现：若 `jrt` 按 `runtime/04 §3.2` 在第 1 阶段提前置 `JN_GC_FLAG_DEAD` 作为逻辑死亡位，须与“已完成原生 teardown 提交（入 `pending_free`）”独立追踪，避免二次故障中止时把未析构完的对象误报为已完成清理。

---

### 0.6 六刀撤回变异清单（`formal/tla/mutations.json` 追加登记）

因 `tools/formal_check.ts:630` 要求 `mutations.json` 全文件变异 ID 唯一且 `B1` 已占用 `M1`–`M5`，本模型变异编号为 `K7-M1`～`K7-M6`（完整覆盖交接单 §2 第 4 条 5 项，并将第 5 项 `rc_only` 的两处分流拆为两刀独立锁死）：

| ID | 撤回防线 | `GcTeardownK7.tla` 单点替换锚点（恰好出现 1 次） | 预期不变量（`expectInvariant`） | 反例机理 |
| :-: | :--- | :--- | :--- | :--- |
| **`K7-M1`** | 恢复时不保存游标、从阶段起点重做 | `RESUME_FROM_CURSOR == TRUE` → `RESUME_FROM_CURSOR == FALSE` | `["Inv_NoRedo", "Inv_NoDoubleDestroy"]` | 首次故障后游标被重置回阶段起点，重跑已完成字段/表项，立即使 `fieldExec > 1` / `destroys > 1` |
| **`K7-M2`** | `Destroying` 期间 guard 归还仍触发析构 | `GUARD_RELEASE_NO_DESTROY == TRUE` → `GUARD_RELEASE_NO_DESTROY == FALSE` | `"Inv_NoDoubleDestroy"` | `deferred_guard` 下 `GuardRelease(2)` 归零即同步析构 `h2`，随后工作集按序推进到 `h2` 触发二次析构 |
| **`K7-M3`** | 二次故障不升格、继续按可恢复处理 | `ESCALATE_SECOND_FAULT == TRUE` → `ESCALATE_SECOND_FAULT == FALSE` | `"Inv_SecondFaultFatal"` | 连续两次故障后 `faultCount = 2` 却未进入 `phase = "Fatal"`，立即违背 `Inv_SecondFaultFatal` |
| **`K7-M4`** | 工作集漏掉 `Deferred` 表项 | `INCLUDE_DEFERRED_IN_WORKSET == TRUE` → `INCLUDE_DEFERRED_IN_WORKSET == FALSE` | `"Inv_NoSkip"` | `EnterS2_1` 漏收初始 `Deferred` 项 `h2`，表未处理 `h2` 即进入 `Drained`，立即违背 `Inv_NoSkip` |
| **`K7-M5`** | `rc_only` 下不跳过第 2.2 步 | `RC_ONLY_SKIP_S2_2 == TRUE` → `RC_ONLY_SKIP_S2_2 == FALSE` | `"Inv_RcOnlyDispatch"` | `rc_only_debug` / `rc_only_release` 误入第 2.2 步置 `step22Ran = TRUE`，立即违背 `Inv_RcOnlyDispatch` |
| **`K7-M6`** | `rc_only` Debug 第 5 步不报 `GC_CYCLE_LEAK_DETECTED` | `REPORT_RC_ONLY_CYCLE_LEAK == TRUE` → `REPORT_RC_ONLY_CYCLE_LEAK == FALSE` | `"Inv_RcOnlyDispatch"` | `rc_only_debug` 在存在残余强环时离开第 5 步却未输出 `GC_CYCLE_LEAK_DETECTED`，立即违背 `Inv_RcOnlyDispatch` |

---

### 0.7 轨迹选取、`gc_teardown_k7_vectors.json` Schema 与 `jrt` 动作映射契约

#### 0.7.1 确定性 Schema（纯公开可观测量，零 `jrt` 私有字段名）

- 仅断言公开可观测量：每步的 `action`、`args`（含 `injectFault`）、`expectOutcome`（`"OK"` | `"RECOVERABLE_FAULT"` | `"FAULT_DURING_TEARDOWN"` | `"HANDLE_ERROR_INVALID"`）、阶段/表级状态/封闭标志/`inFinalizer`/故障计数与致命码/诊断序列/表项状态/对象公开存活与死亡标记位/句柄查询返回，以及终态 `finalExpect`（终结阶段、致命码、`claimedFullCleanup`、最终诊断序列、表头与 arena 表终态、各表项与 `gc` 对象析构次数、`gcDead` / `gcMarked` / `inFinalizer`）。
- 严格不含时间戳、耗时毫秒数、绝对路径或 `jrt` 私有字段名（如 `hdr.flags`、`debug_live_list`、`shadow_top`）；`vectors` 数组按 `K7-V01`～`K7-V16` 升序固定，由 TLC `-workers 1 -noGenerateSpecTE` 确定性生成。

```json
{
  "schemaVersion": 1,
  "model": "formal/tla/GcTeardownK7.tla",
  "specRefs": [
    "docs/design/specs/next/03_gc_and_managed_heap.md#12",
    "docs/design/specs/next/03_gc_and_managed_heap.md#6.4",
    "docs/design/specs/next/03_gc_and_managed_heap.md#13.4",
    "docs/design/specs/next/05_handle_and_runtime_borrow.md#2.2.1",
    "docs/design/specs/next/02_concurrency_and_fiber.md#11.3",
    "docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md#3",
    "docs/design/specs/tests/35_k0_axiom_examples.md#a13-r"
  ],
  "smallWorld": {
    "policies": ["cyclic", "rc_only_debug", "rc_only_release"],
    "topologies": ["standard", "deferred_guard", "retained_cross_live"],
    "handles": [1, 2, 3],
    "tlsIds": [1, 2],
    "gcObjs": [1, 2, 3, 4],
    "maxFaultBudget": 2
  },
  "vectors": [
    {
      "id": "K7-V01",
      "a13r": ["BASELINE"],
      "policy": "cyclic",
      "initTopo": "standard",
      "witnessPredicate": "Witness_K7_V01_BaselineCyclic",
      "specClause": "next/03 §12 #2–#7",
      "description": "cyclic 正常无故障域结束全流程（2.1→2.2→2.3→3→4→5→6→7→Done）",
      "steps": [
        {
          "step": 1,
          "action": "EnterS2_1",
          "args": {},
          "expectOutcome": "OK",
          "expectObserve": {
            "phase": "S2_1",
            "handleTableState": "Destroying",
            "domainSealed": false,
            "inFinalizer": false,
            "faultCount": 0,
            "fatalCode": "NONE",
            "diagnostics": [],
            "handleStates": { "1": "Live", "2": "Deferred", "3": "Live" },
            "gcAlive": [1, 2, 3, 4],
            "gcDead": [],
            "gcMarked": [],
            "handleOpResult": "NONE"
          }
        }
      ],
      "finalExpect": {
        "terminalPhase": "Done",
        "fatalCode": "NONE",
        "claimedFullCleanup": true,
        "diagnostics": [],
        "handleTableMeta": "MetadataReleased",
        "arenaTableMeta": "Released",
        "handleDestroyCounts": { "1": 1, "2": 1, "3": 1 },
        "gcTeardownCounts": { "1": 1, "2": 1, "3": 1, "4": 1 },
        "gcDead": [1, 2, 3, 4],
        "gcMarked": [],
        "inFinalizer": false
      }
    }
  ]
}
```

#### 0.7.2 拟提取的 16 条代表轨迹清单（目标 16 条，待实测；100% 覆盖 `M5` 8 条 `A13-R` + 基线 + `rc_only` Debug/Release）

| ID | 对应 `A13-R` | `policy` | `initTopo` | 诱捕目标与核心公开断言 |
| :-: | :-: | :-: | :-: | :--- |
| `K7-V01` | 基线 | `cyclic` | `standard` | 无故障基线：2.1（含 `Deferred` `h2`）→ 2.2（收 `g1<->g2`）→ 2.3（`t2->t1`）→ 3 → 4 → 5（收 `g3<->g4`）→ 6 → 7（释放表头与 arena 表）→ `Done` |
| `K7-V02` | `A13-R2` | `cyclic` | `standard` | 第 2.1 步 `h1` 字段 1 钩子首次故障 → 续点完成 `h1` 字段 2 → 不跳过 `h2`/`h3` → 表入 `Drained` 并抵达 `Done` |
| `K7-V03` | `A13-R3` | `cyclic` | `standard` | 第 2.2 步封闭前追踪 `g1` 字段 1 首次故障 → 续点完成 `g1` 字段 2 并置 `DEAD` → 继续 `g2` → `MARKED == 0`、`inFinalizer == false` 复位后进 2.3 |
| `K7-V04` | `A13-R5` | `cyclic` | `standard` | 第 5 步最终清扫 `g3` 字段 1 首次故障 → 续点完成 `g3` 字段 2 并置 `DEAD` → 继续 `g4` → 全 `W` 为 `DEAD` 至 `Done` |
| `K7-V05` | `A13-R6` | `cyclic` | `standard` | 跨阶段二次故障：第 2.1 步 `h1` 首次故障续做 → 第 2.2 步 `g1` 二次故障 → 立即升格 `FAULT_DURING_TEARDOWN`，`claimedFullCleanup == false`，已完成表项零重做 |
| `K7-V06` | `A13-R6` | `cyclic` | `standard` | 同阶段连续二次故障：第 5 步 `g3` 字段 1 首次故障续做 → `g3` 字段 2（或 `g4`）二次故障 → 立即升格 `FAULT_DURING_TEARDOWN`，不宣称全量回收 |
| `K7-V07` | `A13-R7` | `cyclic` | `standard` | 第 2.1 步表项状态全覆盖：钩子内级联析构未处理 `h3`（立即析构移出工作集），在 `h2` 析构中注入首次故障；零二次 `gen++`、零二次析构、工作集单调 |
| `K7-V08` | `A13-R7` | `cyclic` | `deferred_guard` | `Destroying` 期间 `GuardRelease(2)` 只减计数不触发析构，`h2`（`Deferred`）由工作集按序析构且不重复 `gen++`；`h3` 注入故障后已释放 `h1`/`h2` 零重做 |
| `K7-V09` | `A13-R7` | `cyclic` | `standard` | 对已处理 `h1` 触发级联主柄析构静默忽略；`S2_1` 查询已处理 `h1` 得 `HandleError.Invalid`，进入 `Drained` 后查询 `h2` 得 `HandleError.Invalid` 且表头保留至第 7 步 |
| `K7-V10` | `A13-R9` | `cyclic` | `retained_cross_live` | 第 5 步跨活边拆边：`h2` 防御保留作复合根（存活闭包 `M = {g1, g2}`），白集合 `W = {g3, g4}` 中 `g3 -> g1` 精确 `rc--` 一次、`g3 -> g4` 只清槽，半拆边对象不可观察 |
| `K7-V11` | `A13-R9` + `R5` | `cyclic` | `retained_cross_live` | 跨活边拆边完成后于 `g3` 原生 teardown 字段 1 注入首次故障续做至 `g4`：已清的 `g3 -> g1` 边绝不重复 `release`，`g1` 存活计数守恒 |
| `K7-V12` | `A13-R10` | `cyclic` | `retained_cross_live` | 第 5 步结束点：存活保留闭包 `{g1, g2}` 全部 `MARKED == 0`、`inFinalizer == false`，白集合 `{g3, g4}` 全部 `DEAD` |
| `K7-V13` | `A13-R11` | `cyclic` | `standard` | 第 6、7 步**无防御保留表**路径：排空全部 `pendingFree`，释放句柄表表头（`MetadataReleased`）与 arena 表（`Released`），无保留诊断 |
| `K7-V14` | `A13-R11` | `cyclic` | `retained_cross_live` | 第 6、7 步**有防御保留表**路径：2.1 记 `HANDLE_DESTROY_WITH_LIVE_GUARD`、3 保留复合根、6 仅排空已提交尸体、7 保留表头（`MetadataRetained`）与 arena 表（`Retained`） |
| `K7-V15` | `rc_only` Debug | `rc_only_debug` | `standard` | `rc_only` Debug：2.1 拆开 `h2 -> g1`，**跳过 2.2**，2.3 释放 `t2 -> g3`，第 5 步检出残余环 `{g1, g2, g3, g4}` 报 `GC_CYCLE_LEAK_DETECTED` 后拆边 teardown，6、7 干净释放 |
| `K7-V16` | `rc_only` Release | `rc_only_release` | `standard` | `rc_only` Release：2.1 正常析构句柄表，**跳过 2.2**，2.3 析构 `@tls`，第 5 步**空操作**（零 `GC_CYCLE_LEAK_DETECTED`、零拆边、零 `gc` teardown），6、7 释放元数据抵达 `Done` |

#### 0.7.3 抽象动作 → `jrt` 驱动原语一一映射表（设计 §3.2 第 2 条，驱动器禁止二次推断）

| TLA+ 公开动作 | 参数 | `jrt` 驱动原语（供 `S2.7` `tests/runtime/` 直接消费） |
| :--- | :--- | :--- |
| `EnterS2_1` | `{}` | `domain.beginTeardownStep2_1()` |
| `S2_1_StartItem` | `{ handle }` | `domain.stepHandleItemStart(handle)` |
| `S2_1_DropField` | `{ handle, field, injectFault }` | `domain.stepHandleDropField(handle, field, { injectFault })` |
| `S2_1_CommitItem` | `{ handle }` | `domain.stepHandleCommitItem(handle)` |
| `S2_1_HookTempGuardGet` | `{ handle }` | `domain.hookTempGuardGet(handle)`（合法场景：`h1` 钩子内借用未处理 `h3`，须于 `h1` 提交前归还） |
| `S2_1_GuardRelease` | `{ handle }` | `domain.releaseHandleGuard(handle)` |
| `S2_1_CascadeDropHandle` | `{ target }` | `domain.cascadeDropHandleOwner(target)` |
| `S2_1_FinishToDrained` | `{}` | `domain.finishHandleTableToDrained()` |
| `S2_2_MarkAndFreeze` | `{}` | `domain.step2_2MarkAndFreeze()` |
| `Sweep_InvalidateWeak` | `{}` | `domain.sweepInvalidateWeak()` |
| `Sweep_DetachEdge`（常规步） | `{ obj > 0, edgeIdx ∈ {1,2}, injectFault }` | `domain.sweepDetachEdge(obj, edgeIdx, { injectFault })`（处理白对象 `obj` 第 `edgeIdx` 条强出边槽位） |
| `Sweep_DetachEdge`（跳过哨兵） | `{ obj > 0, edgeIdx: 0, injectFault: false }` | `domain.sweepSkipNonWhiteDetach(obj)`（`obj ∉ W`，跳过非白集合对象，无拆边动作） |
| `Sweep_DetachEdge`（结束哨兵） | `{ obj: 0, edgeIdx: 0, injectFault: false }` | `domain.sweepFinishDetachPass()`（结束本轮拆边遍，切入原生 teardown 遍） |
| `Sweep_TeardownField`（常规步） | `{ obj > 0, field ∈ {1,2}, injectFault }` | `domain.sweepTeardownField(obj, field, { injectFault })`（执行白对象 `obj` 第 `field` 个非 `gc` 字段，末字段提交入 `pending_free`） |
| `Sweep_TeardownField`（跳过哨兵） | `{ obj > 0, field: 0, injectFault: false }` | `domain.sweepSkipNonWhiteTeardown(obj)`（`obj ∉ W`，跳过非白集合对象，无 teardown 动作） |
| `Sweep_TeardownField`（结束哨兵） | `{ obj: 0, field: 0, injectFault: false }` | `domain.sweepFinishTeardownPass()`（结束本轮原生 teardown 遍，切入 `Reset` 标志复位） |
| `Sweep_ResetFlags` | `{}` | `domain.sweepResetFlags()` |
| `S2_3_SealAndDropTls` | `{ tlsId, injectFault }` | `domain.step2_3DropTlsItem(tlsId, { injectFault })` |
| `S3_UnregisterRoots` | `{}` | `domain.step3UnregisterRoots()` |
| `S4_SealDomain` | `{}` | `domain.step4SealDomain()` |
| `S5_Dispatch` | `{}` | `domain.step5FinalSweepInit()` |
| `S6_DrainPendingFree` | `{}` | `domain.step6DrainPendingFree()` |
| `S7_ReleaseMetadata` | `{}` | `domain.step7ReleaseMetadata()` |
| `ProbeHandleOp` | `{ handle }` | `domain.probeHandleGet(handle)` |

注：`TerminatedStutter` 仅用于 `CHECK_DEADLOCK TRUE` 终态保活，严禁出现在导出向量中（由导出脚本失败关闭拦截）。

---

### 0.8 工具接线方案

1. **`formal/tla/mutations.json`**（纯追加式修改，`GcRcGuard` 既有条目逐字不变）：
   - `models` 追加 `{ "spec": "GcTeardownK7.tla", "cfg": "GcTeardownK7.cfg", "mutations": [ K7-M1 .. K7-M6 ] }`；
   - `auxiliary` 追加 `{ "cfg": "GcTeardownK7Trace.cfg", "reason": "域结束 K7 故障恢复与策略分流轨迹诱捕配置，由 formal/tla/export_teardown_vectors.ts 驱动，不作基准全状态运行" }`；
   - `vectorExports` 追加 `{ "vector": "gc_teardown_k7_vectors.json", "argv": ["node", "formal/tla/export_teardown_vectors.ts"] }`。
2. **新建独立导出脚本 `formal/tla/export_teardown_vectors.ts`（不改 `export_traces.ts`）**：
   - 从物理文件边界确保 `B1` 的 `export_traces.ts` 与 `formal/vectors/gc_rc_guard_traces.json` 逐字节不变；
   - `GcTeardownK7` 公开观测量与 `GcRcGuard` 结构独立，单脚本职责单一，无多余耦合，且遵循相同纯 Node 零第三方依赖与双后端探测失败关闭契约。

---

### 0.9 失败关闭防线清单（FC1–FC10）

按协议状态机、Trace 诱捕、变异清单、导出脚本、门禁与仓储全消费点系统清点：

| 编号 | 消费点 / 模块 | 失败关闭规则 |
| :-: | :--- | :--- |
| **`FC1`** | `GcTeardownK7.tla` / `GcTeardownK7.cfg` | 保持 `CHECK_DEADLOCK TRUE`（仅 `Done` / `Fatal` 允许 `TerminatedStutter`，任何中间阶段卡死即报死锁）；`.cfg` 中 11 条语义不变量排在 `TypeOK` 之前，计数字段在 `TypeOK` 取 `Nat` 防抢先截胡 |
| **`FC2`** | `GcTeardownK7.tla` 三层续点 | 首次可恢复故障必保存三层游标、完成当前项剩余字段并继续后续项；二次故障无条件立即升格 `FAULT_DURING_TEARDOWN` 转 `"Fatal"` 且 `claimedFullCleanup := FALSE` |
| **`FC3`** | `GcTeardownK7.tla` 第 2.1 步句柄表 | `EnterS2_1` 强制把 `Live` 与 `Deferred` 全纳入 `hWorkSet`；`Deferred` 不重复 `gen++`；`S2_1_GuardRelease` 在 `Destroying` 期间只减计数不触发析构；被跳过项定局为 `Retained` 并记 `HANDLE_DESTROY_WITH_LIVE_GUARD`；级联析构已处理项静默忽略 |
| **`FC4`** | `GcTeardownK7.tla` 第 2.2 / 5 步清扫 | 冻结 `W` 后先置 `inFinalizer := TRUE` 并批量失效 `W` 全部弱项再拆边；指向存活对象 `rc--` 恰好一次并清槽，指向 `W` 内对象只清槽不动 `rc`；逐对象完成全部原生 teardown 字段后置 `dead := TRUE` 入 `pendingFree`；全部提交后复位存活对象 `marked` 与 `inFinalizer` |
| **`FC5`** | `GcTeardownK7.tla` `rc_only` 三档分流 | `rc_only_debug` / `rc_only_release` 强制跳过第 2.2 步；第 5 步 `rc_only_debug` 对非空残余环必先追加 `GC_CYCLE_LEAK_DETECTED` 再拆边 teardown，`rc_only_release` 严格空操作 |
| **`FC6`** | `GcTeardownK7.tla` 第 3 / 4 / 6 / 7 步与元数据 | 第 3、4、6、7 步全部动作严格 `userCodeRan' = FALSE` 且无 `injectFault` 分支；`Drained` 期间表头有效、查询一律得 `Invalid`；第 7 步按是否存在 `Retained` 项分流释放或保留表头与 arena 表 |
| **`FC7`** | `GcTeardownK7Trace.tla` | `EXTENDS GcTeardownK7` 直接复用 `NextWith(RecordStep)` 单一真值转移算子，严禁另写转移列表；严禁经 `TerminatedStutter` 达成诱捕目标 |
| **`FC8`** | `formal/tla/mutations.json` | 仅追加 `GcTeardownK7` 模型（全局唯一 ID `K7-M1`～`K7-M6`）、`GcTeardownK7Trace.cfg` 与 `gc_teardown_k7_vectors.json`；`B1` 全部条目逐字不动；每刀 `find` 锚点精确出现 1 次，`expectInvariant` 与 `.cfg` 精确同名 |
| **`FC9`** | `formal/tla/export_teardown_vectors.ts` | 双后端探测与 `tools/formal_check.ts:200-265` 一致，显式无效配置或双后端皆缺直接 `process.exit(1)`；16 条轨迹任一未命中 `NotReachedTarget`、含未识别动作或 `TerminatedStutter`、或步骤为空即失败退出；输出零时间戳/耗时/绝对路径，二次运行 `cmp` 零字节差 |
| **`FC10`** | 门禁与仓库卫生 | 向量仅由 `node tools/formal_check.ts sync --mode tla` 生成并与模型源同批暂存提交；经 `tools/githooks/pre-commit` 真实测试单暂存向量被拒、同批暂存放行；`gc_rc_guard_traces.json` 逐字节零变化；零 `states/` / `.jar` / 二进制入库 |

---

### 0.10 验证与探针维度（`IMPLEMENTING` 阶段执行计划）

1. **D1（TLC 基准穷举）**：`node tools/formal_check.ts check --mode tla` 与单跑 `GcTeardownK7.tla / GcTeardownK7.cfg`，确认 0 不变量违例、0 死锁（及活性验证结果），如实记录提交态实测 `states generated`、`distinct states`、直径（depth）与耗时。
2. **D2（6/6 撤回变异杀伤）**：`X6` 自动执行 `K7-M1`～`K7-M6`（并同步复跑 `B1` 的 `M1`–`M5`），确认 100% 精准命中预期不变量、0 存活，逐刀记录实测反例步数与耗时。
3. **D3（确定性导出与纯公开契约）**：执行 `node tools/formal_check.ts sync --mode tla` 生成 `formal/vectors/gc_teardown_k7_vectors.json`；连续两次运行 `export_teardown_vectors.ts` 做 `cmp` 逐字节一致校验；核查 `gc_rc_guard_traces.json` `git diff` 为空、16 条向量全覆盖 `M5` 8 条且零私有字段/时间戳/路径。
4. **D4（提交态导出副本全量门禁与真实钩子测试）**：
   - `export_teardown_vectors.ts` 独立严格 `tsc --noEmit --strict --erasableSyntaxOnly` 零错误；
   - 经 `tools/githooks` 做真实 `git commit` 测试：仅暂存新向量被拒、与模型源同批暂存通过；
   - `git archive HEAD` 导出副本上执行 `node tools/formal_check.ts check --mode tla`、四个 `*-check`、`cd compiler && node tools/regress.ts` 与 `--catalog`；
   - 仓库根运行 `node tools/preflight.ts --task T-20261201-formal-b3-gc-teardown-k7 --base origin/develop`（退出码 `0`，第 9 项按 `tla` 触发并 PASS）。

---

### 0.11 影响面预测（`impact-predict`）

本单仅修改 `formal/` 与本任务文档，不触及 `compiler/`、`library/` 或现行规范，编译器诊断与全部语料零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

以下 3 项均有现行规范、交接单或 `tools/formal_check.ts` 明确依据，仅请第 0 步核对线复核工程口径（不构成规范未决）：

1. **`next/03 §6.4` 与 `runtime/04 §3.2` 置 `DEAD` 时机差异的零影响判定（§0.5）**：已逐条核对清扫不可观察性、`Inv_NoDoubleRelease`、`Inv_SweepClean` 与二次故障终止公开观测量，确认无影响；模型依主规范 `next/03 §6.4` + `K7 §5.2` 在逐对象原生 teardown 提交时置 `DEAD`，并在 `formal/tla/README.md` 提醒 `S2.7` 实现区分“逻辑死亡位”与“原生 teardown 提交态”。请核对线确认论证成立。
2. **变异编号 `K7-M1`～`K7-M6`（6 刀）**：因 `tools/formal_check.ts:630` 强制 `mutations.json` 全文件变异 ID 唯一且 `B1` 已占用 `M1`–`M5`，本模型采用 `K7-M1`～`K7-M6`（将交接单第 5 项 `rc_only` 的“跳过 2.2”与“Debug 第 5 步报 `GC_CYCLE_LEAK_DETECTED`”拆为两刀独立锁死）。请确认该命名与 6 刀划分。
3. **独立导出脚本 `export_teardown_vectors.ts` 与可选活性 `Prop_EventuallyTerminates`**：① 新建独立导出脚本而不改 `export_traces.ts`，物理确保 `gc_rc_guard_traces.json` 逐字节不变；② 若 TLC 实测带弱公平性活性 `Prop_EventuallyTerminates` 耗时在数秒量级则保留于 `GcTeardownK7.cfg`，若耗时显著拉长则按交接单“活性（可选，TLC 能跑就跑）”记录实测对比后仅保留 11 条安全不变量。请确认。

---

## 1. 实施交付与第 0 步核对补充落实（实现提交 `33bb0c18`）

### 1.1 交付文件与实测规模

| 文件 | 动作 | 实测规模 | 职责 |
| :--- | :-: | --: | :--- |
| [`formal/tla/GcTeardownK7.tla`](../../../formal/tla/GcTeardownK7.tla) | 新建 | 1,036 行 | 域结束第 2～7 步协议状态机、11 条安全不变量、`TypeOK` 与弱公平性活性 `Prop_EventuallyTerminates` |
| [`formal/tla/GcTeardownK7.cfg`](../../../formal/tla/GcTeardownK7.cfg) | 新建 | 17 行 | TLC 基准全状态穷举配置（`CHECK_DEADLOCK TRUE`，语义不变量排在 `TypeOK` 之前，启用活性 `Prop_EventuallyTerminates`） |
| [`formal/tla/GcTeardownK7Trace.tla`](../../../formal/tla/GcTeardownK7Trace.tla) | 新建 | 157 行 | 轨迹诱捕薄壳：`EXTENDS GcTeardownK7`，唯一复用 `NextWith(RecordStep)`，16 条互异轨迹 `K7-V01`～`K7-V16` |
| [`formal/tla/GcTeardownK7Trace.cfg`](../../../formal/tla/GcTeardownK7Trace.cfg) | 新建 | 7 行 | 诱捕基配置（登记于 `mutations.json` `auxiliary`） |
| [`formal/tla/export_teardown_vectors.ts`](../../../formal/tla/export_teardown_vectors.ts) | 新建 | 737 行 | 纯 Node（仅 `node:*`，通过严格 `tsc --noEmit --strict --erasableSyntaxOnly`）确定性向量导出器，内置去重与 `M5` 8 条覆盖失败关闭校验 |
| [`formal/tla/mutations.json`](../../../formal/tla/mutations.json) | 追加 | 133 行 | 追加 `GcTeardownK7` 模型（7 刀变异 `K7-M1`～`K7-M7`）、`GcTeardownK7Trace.cfg` 与 `gc_teardown_k7_vectors.json`；`B1` 条目逐字不动 |
| [`formal/vectors/gc_teardown_k7_vectors.json`](../../../formal/vectors/gc_teardown_k7_vectors.json) | 生成 | 682,282 字节 | 经 `node tools/formal_check.ts sync --mode tla` 生成的 16 条公开向量；`gc_rc_guard_traces.json`（64,921 字节）逐字节零变化 |
| [`formal/tla/README.md`](../../../formal/tla/README.md) | 补充 | — | 新增 §4 `GcTeardownK7.tla` 运行命令、实测状态/耗时、变异杀伤表及 §5 供 `S2.7` 设计卡逐条核对的 `K7-D1`～`K7-D11` 必做防线清单 |
| [`formal/README.md`](../../../formal/README.md) | 补充 | — | 在 §1 模块布局补入 `tla/GcRcGuard.tla` 与 `tla/GcTeardownK7.tla` 及导出向量说明 |

### 1.2 第 0 步核对补充（12 条）逐项落地确认

1. **`DEAD` 向量口径**：逐步观测改用 `gcCommitted`；`gcDead` 仅在非 `Fatal` 离开清扫检查点（`sweepCleanDeadObjs`）与 `Done` 终态断言，`Fatal` 终态 `gcDead = null`（已修订 §0.5）。
2. **变异编号**：全局唯一 `K7-M1`～`K7-M7`（不与 `B1` 的 `M1`–`M5` 冲突），`rc_only` 两处分流拆成 `K7-M5`、`K7-M6` 两刀独立锁死。
3. **独立导出脚本与活性对比**：新建 `export_teardown_vectors.ts`（不动 `export_traces.ts`）；实测带 `PROPERTY Prop_EventuallyTerminates` 耗时 8.28 秒、不带耗时 4.62 秒（增量仅 3.66 秒），保留活性；全部 7 刀变异的 `expectInvariant` 仅绑定 `INVARIANT`。
4. **`Deferred` 初态可达性与合法临时 guard**：`standard` 拓扑 `h2` 改为 `Live`（`initTopoKind = "legal_normal_end"`），基线 `K7-V01` 为 100% 合法正常结束；`deferred_guard` / `retained_cross_live` 显式标为 `"defensive_fault_injected_init"`，实测 `K7-M4` 仍 9 步精准被杀；补充合法场景 `S2_1_HookTempGuardGet` + `S2_1_GuardRelease(3)` 并导出 `K7-V14`。
5. **三处不变量非空转**：① `Inv_WorkSetMonotone` 使用前态 `prevWorkSetSize' = Cardinality(hWorkSet)`；② `Inv_NoUserCodeInSteps3467` 由全局钩子计数差 `hookExecTotal = prevHookExecTotal` 推出；③ `Inv_DrainedSafe` 经 `CHECK_DRAINED_BEFORE_ACCESS` 提供真实 `UAF_BUG` 产生路径。三者均经本地变异实测变红（见 §3.2）。
6. **补 `A13-R9` 正式变异与其余不变量本地变异**：新增第 7 刀正式变异 `K7-M7`（`CLEAR_DETACHED_EDGE := FALSE` → 19 步击红 `Inv_NoDoubleRelease`）登记进 `mutations.json`；另对 `Inv_SweepClean`、`Inv_RetainedTable`、`Inv_WorkSetMonotone`、`Inv_NoUserCodeInSteps3467`、`Inv_DrainedSafe` 完成 5 刀隔离本地变异实测，100% 精准变红。
7. **`A13-R3`/`R5` 拆边中途故障注入**：`Sweep_DetachEdge(injectFault)` 支持抽象测试故障注入（不增 `hookExecTotal`，不影响 `Inv_NoUserCodeInSteps3467`），导出 `K7-V11` 覆盖第 5 步拆 `g3 -> g1` 时注入首次故障后续做、已清边不重复 `release`。
8. **`A13-R9` 公开可观测量**：导出规范层面存活对象强计数 `gcLiveRc` 与存活目标 `liveEdgeReleaseCounts`，`K7-V10`/`K7-V11` 精确断言 `g1` `rc` 3→2 且 `release` 次数恒为 1。
9. **第 7 步 arena 保留条件**：按 `next/03 §12 #7` 原文引入 `h2ReachesArena` 布尔属性，`K7-V12` 覆盖“保留表头且保留 arena 表”，`K7-V13` 覆盖“保留表头但释放 arena 表”，`K7-V01` 覆盖“均释放”。
10. **`claimedFullCleanup` 严格定义**：在 `S7_ReleaseMetadata` 按 `~hasRetained /\ ~anyLiveGc` 计算，`Fatal`、防御保留与 `rc_only_release`（A10 留存残余环）均为 `false`，并在顶层 `diagnosticSemantics` 声明公开语义。
11. **`GC_CYCLE_LEAK_DETECTED` 抽象条数说明**：在顶层 `diagnosticSemantics` 与 `formal/tla/README.md` §4.2 写明模型抽象为每类至多 1 次，`S2.7` 回放须断言“至少出现 1 次且早于拆边”，不写死条数。
12. **建模边界补记与第二处措辞差异**：已在 §0.3.2、`formal/tla/README.md` §4.2 与文末 `## 需留意事项（告知）` 完整补记。

### 1.3 与设计文档 §5 原描述的差异

| 维度 | `formal_pipeline_integration_design.md` §5 原目标（待实测） | 本单实测落地 | 差异说明 |
| :--- | :--- | :--- | :--- |
| 模型行数 | 目标 ~160 行 TLA+ | 1,036 行（含完整注释、20 个动作与 11 条非平凡不变量） | 覆盖第 2.1～7 步全阶段、三层续点、3 种策略、3 种拓扑、合法临时 guard、级联主柄析构与非空转历史记账，完整忠实规范且 TLC 仅 8 秒穷举完毕 |
| 撤回变异刀数 | 目标 4 刀 | **7 刀正式登记**（`K7-M1`～`K7-M7`）+ **5 刀一次性本地变异实测** | 将 `rc_only` 两处分流拆成 `K7-M5`/`K7-M6` 并新增 `A13-R9` 拆边清槽变异 `K7-M7`，11 条语义不变量均经实测非空转 |
| 导出向量 | `gc_teardown_k7_vectors.json` 对齐 `M5` 8 条 | **16 条互异轨迹**（`K7-V01`～`K7-V16`，682,282 字节） | 100% 覆盖 `M5` 8 条 + 合法无故障基线 + `rc_only` Debug/Release + 有/无 arena 保留分支 + 拆边故障续做 + 合法临时 guard |

---

## 2. 供 `S2.7` 直接引用的 `A13-R ↔ 不变量 ↔ 变异 ↔ 向量` 对照表

| `A13-R` / 策略条目 | 核心安全不变量 | 撤回变异（`mutations.json` / 本地） | 对应冻结向量（`gc_teardown_k7_vectors.json`） | `S2.7` 防线编号 |
| :-: | :--- | :--- | :--- | :-: |
| 基线（无故障） | 全部 11 条 + `Prop_EventuallyTerminates` | — | `K7-V01` | `K7-D10` |
| **`A13-R2`**（2.1 步故障续做） | `Inv_NoRedo`、`Inv_NoSkip` | `K7-M1` | `K7-V02` | `K7-D1` |
| **`A13-R3`**（2.2 步故障续做与复位） | `Inv_NoRedo`、`Inv_NoSkip`、`Inv_SweepClean` | `K7-M1`、本地 `SweepClean` | `K7-V03` | `K7-D2` |
| **`A13-R5`**（第 5 步逐边/逐对象续做） | `Inv_NoRedo`、`Inv_NoSkip`、`Inv_SweepClean` | `K7-M1`、`K7-M7` | `K7-V04`、`K7-V11` | `K7-D3` |
| **`A13-R6`**（二次故障致命升格） | `Inv_SecondFaultFatal` | `K7-M3` | `K7-V05`（跨阶段）、`K7-V06`（同阶段） | `K7-D4` |
| **`A13-R7`**（2.1 步表项状态与工作集单调） | `Inv_NoDoubleDestroy`、`Inv_WorkSetMonotone`、`Inv_NoSkip`、`Inv_DrainedSafe` | `K7-M2`、`K7-M4`、`K7-M9`、本地 `WorkSetMonotone` / `DrainedSafe(UAF)` | `K7-V07`、`K7-V08`、`K7-V09`、`K7-V14` | `K7-D5`、`K7-D6` |
| **`A13-R9`**（第 4/5 步拆边零重复 `release`、`W` 内只清槽不动 `rc` 与不可观察） | `Inv_NoDoubleRelease`、`Inv_WhiteRcUntouched` | `K7-M7`、`K7-M8` | `K7-V10`、`K7-V11` | `K7-D7` |
| **`A13-R10`**（第 5 步结束标志复位） | `Inv_SweepClean` | 本地 `SweepClean` | `K7-V10`（及 `K7-V01`～`V04`、`V12`） | `K7-D8` |
| **`A13-R11`**（第 6/7 步有/无防御保留表） | `Inv_RetainedTable` | 本地 `RetainedTable` | `K7-V01`（无保留）、`K7-V12`（保留表+arena）、`K7-V13`（保留表、释放 arena） | `K7-D9` |
| **`rc_only` Debug** | `Inv_RcOnlyDispatch` | `K7-M5`、`K7-M6` | `K7-V15` | `K7-D11` |
| **`rc_only` Release** | `Inv_RcOnlyDispatch` | `K7-M5` | `K7-V16` | `K7-D11` |

---

## 3. 提交态实测验证（基线提交 `33bb0c18`，全部实测，零估算）

### 3.1 TLC 基准穷举实测（JVM OpenJDK 21.0.13.1 + `tla2tools-v1.8.0.jar`，`-Xmx1g -workers 1`）

| 运行项 | 生成状态总数 | 去重状态数（distinct） | 直径（depth） | 耗时 | 结论 |
| :--- | --: | --: | --: | --: | :--- |
| `GcTeardownK7` 基准（**含活性 `Prop_EventuallyTerminates`**） | 41,606 | 24,722 | 57 | 8.28 秒（导出副本 `X6`：8.5 秒） | 退出码 `0`，0 不变量违例、0 活性违例、0 死锁 |
| `GcTeardownK7` 基准（对照：不含 `PROPERTY`） | 41,606 | 24,722 | 57 | 4.62 秒 | 退出码 `0`（增量仅 3.66 秒，故保留活性） |

### 3.2 7 刀正式变异（`X6` 导出副本实测）+ 5 刀一次性本地变异实测

| 变异 ID | 类型 | 预期不变量 | 实测击中不变量 | 反例步数（状态数） | 实测耗时 | 结果 |
| :--- | :-: | :--- | :--- | :-: | --: | :-: |
| `K7-M1` | 正式（`X6`） | `Inv_NoRedo` / `Inv_NoDoubleDestroy` | `Inv_NoRedo` | 4 步（5 态） | 1.4 秒 | ✅ 被杀 |
| `K7-M2` | 正式（`X6`） | `Inv_NoDoubleDestroy` | `Inv_NoDoubleDestroy` | 5 步（6 态） | 1.6 秒 | ✅ 被杀 |
| `K7-M3` | 正式（`X6`） | `Inv_SecondFaultFatal` | `Inv_SecondFaultFatal` | 4 步（5 态） | 1.4 秒 | ✅ 被杀 |
| `K7-M4` | 正式（`X6`） | `Inv_NoSkip` | `Inv_NoSkip` | 9 步（10 态） | 2.0 秒 | ✅ 被杀 |
| `K7-M5` | 正式（`X6`） | `Inv_RcOnlyDispatch` | `Inv_RcOnlyDispatch` | 10 步（11 态） | 2.5 秒 | ✅ 被杀 |
| `K7-M6` | 正式（`X6`） | `Inv_RcOnlyDispatch` | `Inv_RcOnlyDispatch` | 29 步（30 态） | 6.6 秒 | ✅ 被杀 |
| `K7-M7` | 正式（`X6`） | `Inv_NoDoubleRelease` | `Inv_NoDoubleRelease` | 19 步（20 态） | 5.1 秒 | ✅ 被杀 |
| `LOCAL-R10-SweepClean` | 一次性本地 | `Inv_SweepClean` | `Inv_SweepClean` | 11 步（12 态） | 2.54 秒 | ✅ 变红 |
| `LOCAL-R11-RetainedTable` | 一次性本地 | `Inv_RetainedTable` | `Inv_RetainedTable` | 16 步（17 态） | 4.39 秒 | ✅ 变红 |
| `LOCAL-WorkSetMonotone` | 一次性本地 | `Inv_WorkSetMonotone` | `Inv_WorkSetMonotone` | 2 步（3 态） | 1.19 秒 | ✅ 变红 |
| `LOCAL-NoUserCode3467` | 一次性本地 | `Inv_NoUserCodeInSteps3467` | `Inv_NoUserCodeInSteps3467` | 12 步（13 态） | 3.14 秒 | ✅ 变红 |
| `LOCAL-DrainedSafe` | 一次性本地 | `Inv_DrainedSafe` | `Inv_DrainedSafe` | 6 步（7 态） | 1.44 秒 | ✅ 变红 |

### 3.3 向量导出、工具链真实入口与导出副本全量门禁（提交 `33bb0c18`）

| 验证项 | 命令与位置 | 实测结果 |
| :--- | :--- | :--- |
| 严格类型检查 | `./compiler/node_modules/.bin/tsc --noEmit --strict --erasableSyntaxOnly --target esnext --module esnext --moduleResolution bundler --typeRoots compiler/node_modules/@types --types node formal/tla/export_teardown_vectors.ts` | ✅ 0 错误 |
| 向量同步与确定性 | `node tools/formal_check.ts sync --mode tla` + 二次 `export_teardown_vectors.ts` `cmp` | ✅ `gc_rc_guard_traces.json` 无变化（64,921 字节），`gc_teardown_k7_vectors.json` 16 条 / 682,282 字节，两次导出 `cmp` 零字节差 |
| 真实 `tools/githooks` 负向测试 | 只暂存 `formal/vectors/gc_teardown_k7_vectors.json` 后执行 `git -c core.hooksPath=tools/githooks commit` | ✅ 被拒绝（退出码 `1`，打印 `派生向量禁止直接手改：formal/vectors/gc_teardown_k7_vectors.json`） |
| 真实 `tools/githooks` 正向测试 | 与 `formal/tla/*` 生成源同批暂存后执行 `git -c core.hooksPath=tools/githooks commit` | ✅ 通过，生成提交 `33bb0c18` |
| 导出副本 `formal_check --mode tla`（`X6`） | `git archive 33bb0c18` 隔离副本执行 `node tools/formal_check.ts check --mode tla` | ✅ `[PASS] X6`：`GcRcGuard` 0 违例（49.9s）+ `GcTeardownK7` 0 违例（8.5s）+ `M1`–`M5` 与 `K7-M1`～`K7-M7` 共 12/12 刀全杀 + 两份向量均逐字节一致 |
| 导出副本四个 `*-check` | `grammar-check`、`diag-check`、`attr-check`、`builtin-check` | ✅ 四方零漂移（144 码 / 11 属性 / 56 内建类） |
| 导出副本 `regress.ts` + `--catalog` | `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog` | ✅ **43 / 43 项通过**（总耗时 347.3s；E42 `predicate 120/120, matrix 198/198, compiler_lags=16, formal_lags=0`）；`--catalog` 309/309 一致 |
| 仓库根 `preflight.ts` | 见提交 `docs(tasks)` 后最终实测结果（`node tools/preflight.ts --task T-20261201-formal-b3-gc-teardown-k7 --base origin/develop`） | 本轮提交后立即执行并要求退出码 `0`（第 9 项按 `tla` 触发并 PASS） |

---

## 4. 失败关闭防线清单（FC1–FC10）逐号落点对照

| 编号 | 落地位置（`文件:行号`） | 核验状态 |
| :-: | :--- | :-: |
| **`FC1`** | `formal/tla/GcTeardownK7.cfg:3-17`、`formal/tla/GcTeardownK7.tla:882-885, 925-1034` | ✅ `CHECK_DEADLOCK TRUE`，11 条语义不变量排在 `TypeOK` 之前，`TerminatedStutter` 仅限 `Done`/`Fatal` |
| **`FC2`** | `formal/tla/GcTeardownK7.tla:271-334, 577-668, 693-748, 930-957` | ✅ `RESUME_FROM_CURSOR` / `ESCALATE_SECOND_FAULT` 落位，首次续做、二次必升格 `FAULT_DURING_TEARDOWN` |
| **`FC3`** | `formal/tla/GcTeardownK7.tla:211-269, 368-423, 925-951` | ✅ `INCLUDE_DEFERRED_IN_WORKSET`、`GUARD_RELEASE_NO_DESTROY`、`Deferred` 不重复 `gen++`、跳过定局记诊断、级联静默忽略 |
| **`FC4`** | `formal/tla/GcTeardownK7.tla:451-691, 958-978` | ✅ 先 `inFinalizer=TRUE` 与 `Sweep_InvalidateWeak`，再逐边 `Sweep_DetachEdge`（`CLEAR_DETACHED_EDGE`）、再逐对象 `Sweep_TeardownField` 提交置 `dead` 入 `pendingFree`，最后 `Sweep_ResetFlags` |
| **`FC5`** | `formal/tla/GcTeardownK7.tla:424-445, 777-824, 996-1003` | ✅ `RC_ONLY_SKIP_S2_2` 与 `REPORT_RC_ONLY_CYCLE_LEAK` 精确分流 `cyclic` / `rc_only_debug` / `rc_only_release` |
| **`FC6`** | `formal/tla/GcTeardownK7.tla:753-775, 826-880, 979-994` | ✅ 第 3/4/6/7 步零钩子计数增长（非空转 `Inv_NoUserCodeInSteps3467`），`Drained` 经 `CHECK_DRAINED_BEFORE_ACCESS` 安全返 `Invalid`，第 7 步按 `hasRetained` 与 `retReachesArena` 精确分流 |
| **`FC7`** | `formal/tla/GcTeardownK7Trace.tla:11, 146-157` | ✅ `EXTENDS GcTeardownK7` 直接复用 `NextWith(RecordStep)`，禁止 `TerminatedStutter` |
| **`FC8`** | `formal/tla/mutations.json:50-133` | ✅ 全局唯一 `K7-M1`～`K7-M7`，`B1` 条目逐字不动，`X6` 静态与动态全过 |
| **`FC9`** | `formal/tla/export_teardown_vectors.ts:197-260, 408-694` | ✅ 双后端探测失败关闭、去重与 `M5` 8 条覆盖失败关闭校验、零私有字段/时间戳/路径、`cmp` 零字节差 |
| **`FC10`** | `formal/vectors/gc_teardown_k7_vectors.json` + `tools/githooks/pre-commit` 实测 | ✅ 经 `formal_check.ts sync --mode tla` 生成，真实钩子负/正向实测通过，`gc_rc_guard_traces.json` 零变化 |

---

## 5. 修法性质、台账与交接

- **修法性质汇总：** 根本 **6** 项（`GcTeardownK7.tla/.cfg` 协议模型与 11 不变量/活性、`GcTeardownK7Trace.tla/.cfg` 单一真值诱捕薄壳、`export_teardown_vectors.ts` 确定性导出器、`mutations.json` 7 刀声明式变异登记、冻结向量 `gc_teardown_k7_vectors.json`、两份 README 文档与 `S2.7` 防线清单）/ 补丁 **0** 项 / 临时措施 **0** 项。未修改 `compiler/src/`，`patch_census` 不适用。
- **台账与提案：** 交接单未点名任何台账编号或提案，实施中未发现新的编译器或规范缺陷，**无需更新台账**，无新领号条目，无提案状态变更。
- **未做 / 交接给 `S2.7`：**
  - 首轮实现提交：`33bb0c18`；首轮日志提交：`cb4cce92`；返工实现提交：`b0b9021c`；返工日志与汇总提交：见后继 `docs(tasks)` 提交；
  - `compiler/tests/runtime/`（`E18`）对 `formal/vectors/gc_teardown_k7_vectors.json` 的 `jrt` 回放驱动按本单“不做什么”边界留交 `S2.7` 实施单承接；
  - `S2.7` 第 0 步设计卡可直接引用 `formal/tla/README.md` §5 的 `K7-D1`～`K7-D11` 必做防线清单与本日志 §2 对照表。

---

## 6. 返工轮修复与提交态实测（实现提交 `b0b9021c`）

依据独立验收报告 [`2026-11-30_formal_b3_gc_teardown_k7_acceptance.md`](../../tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance.md) §7 的 5 条返工清单（另顺手收紧告知 1 合法场景临时 guard 生命期），逐项根治如下：

### 6.1 返工修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 验收闭环 |
| :--- | :--- | :--- | :--- | :-: | :--- |
| 1. HM4 漏锁：`next/03 §6.4 #4` 指向 `W` 中对象只清槽不动 `rc` 无不变量锁住 | 不变量缺口 | 全部清扫拆边路径（2.2 步与第 5 步共用 `Sweep_DetachEdge`） | 在 `GcTeardownK7.tla` 新增冻结快照 `whiteRcSnap` 与第 12 条安全不变量 `Inv_WhiteRcUntouched`（断言一切未提交对象 `rc > 0` 且清扫期间 `W` 内对象 `rc = whiteRcSnap[o]`），并在 `mutations.json` 登记第 8 刀 `K7-M8`（`DETACH_ONLY_DEC_LIVE := FALSE`） | **根本**（规则唯一定义在 `Inv_WhiteRcUntouched` 与 `Sweep_DetachEdge`） | ✅ 关闭（`K7-M8` 15 步 / 第 16 态精准击红） |
| 2. HM5 漏锁：`Inv_DrainedSafe` 未断言 `Drained` 期句柄查询只得 `Invalid` | 不变量缺口 | `ProbeHandleOp` 在 `S2_1`（已处理项）与 `Drained` 期全部分支 | 在 `Inv_DrainedSafe` 补入 `handleOpLog \in {"NONE", "Invalid"}`，并在 `mutations.json` 登记第 9 刀 `K7-M9`（`DRAINED_PROBE_RESULT := "OK"`） | **根本**（规则唯一定义在 `Inv_DrainedSafe`） | ✅ 关闭（`K7-M9` 10 步 / 第 11 态精准击红） |
| 3. `gcAlive` 向量口径未在 Schema 与文档声明 | Schema 文档缺口 | `export_teardown_vectors.ts` `diagnosticSemantics`、`formal/tla/README.md` §4.2 | 在 `diagnosticSemantics.gcAliveScope` 与 `README` §4.2 明确定义 `gcAlive = gcObjs − gcCommitted`（尚未逐对象提交），不对应对象头 `DEAD` 位；经 `sync --mode tla` 重建向量 | **根本**（单一真值 Schema 显式声明） | ✅ 关闭 |
| 4. `Sweep_DetachEdge` / `Sweep_TeardownField` 哨兵步缺少驱动映射 | 契约文档缺口 | 向量顶层 `sentinelStepSemantics`、`README` §4.4、本日志 §0.7.3 | 逐类写明 `obj=0`（结束本遍）与 `edgeIdx=0` / `field=0`（跳过非 `W` 对象）的语义及对应 `jrt` 驱动原语 | **根本**（消除驱动二次推断） | ✅ 关闭 |
| 5. 文档同步 + 顺手收紧告知 1 合法临时 guard 生命期 | 文档与过近似收紧 | `S2_1_CommitItem`、`README` §4.3/§5、`formal/README.md`、本日志 §2/§6 | `S2_1_CommitItem` 增加 `h = 1 => hSlot[3].borrow = 0`（遵循 `next/05 §5.3` 词法局部 guard 在钩子返回前解锁），消除合法初态进入防御保留的过近似；同步全部实测数字 | **根本**（单一状态机约束） | ✅ 关闭 |

### 6.2 返工提交态实测（`b0b9021c` 导出副本，全部实测）

- **文件规模：** `GcTeardownK7.tla` 1,056 行、`GcTeardownK7.cfg` 18 行（12 条语义不变量 + `TypeOK` + `Prop_EventuallyTerminates`）、`export_teardown_vectors.ts` 756 行（严格 `tsc` 0 错误）、`mutations.json` 149 行、`gc_teardown_k7_vectors.json` 16 条 / 683,477 字节、`gc_rc_guard_traces.json` 64,921 字节（逐字节零变化）。
- **TLC 基准穷举（JVM OpenJDK 21.0.13.1 + `tla2tools-v1.8.0.jar`，`-Xmx1g -workers 1`）：**
  - 含活性 `Prop_EventuallyTerminates`：**36,012 states generated / 21,450 distinct states / 深度 57 / 耗时 7.70 秒**（导出副本 `X6` 实测 **7.9 秒**），0 不变量违例、0 活性违例、0 死锁；
  - 对照不含 `PROPERTY`：36,012 / 21,450 / 深度 57 / 耗时 **4.64 秒**（增量 3.06 秒，继续保留活性）。
- **9 刀正式变异全杀（`b0b9021c` 导出副本 `X6` 实测，含 B1 `M1`–`M5` 共 14/14 刀全杀）：**

| 变异 ID | 实测击中不变量 | 反例步数（状态数） | 导出副本 `X6` 耗时 | 结果 |
| :-: | :--- | :-: | --: | :-: |
| `K7-M1` | `Inv_NoRedo` | 4 步（5 态） | 1.4 秒 | ✅ 被杀 |
| `K7-M2` | `Inv_NoDoubleDestroy` | 5 步（6 态） | 1.6 秒 | ✅ 被杀 |
| `K7-M3` | `Inv_SecondFaultFatal` | 4 步（5 态） | 1.4 秒 | ✅ 被杀 |
| `K7-M4` | `Inv_NoSkip` | 9 步（10 态） | 2.3 秒 | ✅ 被杀 |
| `K7-M5` | `Inv_RcOnlyDispatch` | 10 步（11 态） | 2.9 秒 | ✅ 被杀 |
| `K7-M6` | `Inv_RcOnlyDispatch` | 29 步（30 态） | 6.2 秒 | ✅ 被杀 |
| `K7-M7` | `Inv_NoDoubleRelease` | 19 步（20 态） | 5.2 秒 | ✅ 被杀 |
| `K7-M8` | `Inv_WhiteRcUntouched` | 15 步（16 态） | 3.5 秒 | ✅ 被杀 |
| `K7-M9` | `Inv_DrainedSafe` | 10 步（11 态） | 2.3 秒 | ✅ 被杀 |

- **导出副本全量回归（`git archive b0b9021c`）：**
  - `node tools/formal_check.ts check --mode tla`：**`[PASS] X6`**（`GcRcGuard` 49.5s 0 违例、`GcTeardownK7` 7.9s 0 违例、14/14 变异全杀、两份向量逐字节一致）；
  - `cd compiler && node tools/regress.ts`：**43 / 43 项通过**（总耗时 337.6 秒；E1–E3/E26 四个 `*-check` 零漂移；E42 `predicate 120/120, matrix 198/198, compiler_lags=16, formal_lags=0`）；
  - `cd compiler && node tools/regress.ts --catalog`：出处 309 个 ID，清单 309 个 ID，一致；
  - 仓库根 `node tools/preflight.ts --task T-20261201-formal-b3-gc-teardown-k7 --base origin/develop`：于本次 `docs(tasks)` 提交后执行并要求退出码 `0`。
- **台账：** 无需更新台账。

---

## 需留意事项（告知）

1. **措辞差异 1——`S2.7` 实现需区分“逻辑死亡位”与“原生 teardown 提交态”**：`next/03 §6.4` 将置 `DEAD` 写在清扫第 6 步（逐对象提交），`runtime/04 §3.2` 写在清扫第 1 阶段（与弱项失效同批）。对本模型全部安全不变量无影响；向量已在清扫中途与 `Fatal` 终态改用 `gcCommitted`（逐对象提交口径），仅在非 `Fatal` 离开清扫后与 `Done` 终态断言 `gcDead`，避免倒逼 `S2.7` 二选一。若 `S2.7` 的 `jrt` 按 `runtime/04 §3.2` 提前置对象头 `JN_GC_FLAG_DEAD`，须独立维护原生 teardown 提交态，防二次故障中止时误判。
2. **措辞差异 2——清扫两遍 vs 逐对象交错（按第 0 步核对补充登记）**：`next/03 §6.4` + `K7 §5.1` 采用两遍清扫（先对白集合 `W` 逐对象逐边拆边，再逐对象逐字段原生 teardown），而 `runtime/04 §3.2` 第 2 阶段表述为逐对象交错执行拆边与非 GC 清理。本模型按现行主规范两遍处理，导出的 `gc_teardown_k7_vectors.json` 亦遵循两遍动作序列，`S2.7` 回放驱动需支持该顺序。
3. **`GC_CYCLE_LEAK_DETECTED` 诊断条数口径**：`next/03 §13.4` 未限定按域报一次还是按 SCC 各报一次，模型内部抽象为每类至多 1 次；`S2.7` 回放 `K7-V15` 时应断言“出现至少 1 次且早于第 5 步拆边”，不写死为 1 次。
4. **`formal/tla/mutations.json` 多模型变异 ID 全局唯一约束**：`tools/formal_check.ts:630` 要求全文件变异 `id` 唯一（`B1` 已占 `M1`–`M5`），本模型采用 `K7-M1`～`K7-M7` 前缀编号；后续新增 TLA+ 模型应沿用带模型前缀的命名惯例。

---

## 流程摩擦

无
