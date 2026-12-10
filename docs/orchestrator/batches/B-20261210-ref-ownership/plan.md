# 批次 `B-20261210-ref-ownership` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261210-ref-2-ownership-dag-and-cfg | Ref-2：verify/ownership_checker.ts 按读写矩阵拆无环 DAG 并消除 borrow_cfg/build.ts 7 个全局变量 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261210-ref-2-ownership-dag-and-cfg | [交接单](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md) · [流水](runs/T-20261210-ref-2-ownership-dag-and-cfg.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261210-ref-2-ownership-dag-and-cfg | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单自身口径冲突：一边写“不修改 ir.ts 语义结构，仅在 build.ts 内部消 | 低 | 已处理 | [issues/T-20261210-ref-2-ownership-dag-and-cfg.md](issues/T-20261210-ref-2-ownership-dag-and-cfg.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：`Ref-0`～`Ref-4a`（批 A）已全部验收合入 `develop`。本批次（**批 B′**）对应定案重构计划（[`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.6）的 **`Ref-2`**，抢在 `M0.3.1` 的 `FFI-2`（`FfiLoan` / `ffiLoanRet`）与 `P39-2`（`yield own`）之前把 5.8K 行的单石所有权检查器按职责拆成无环 DAG，并清零 `borrow_cfg/build.ts` 的 7 个模块级全局变量。**本批次仅触碰 `verify/ownership*`、`verify/borrow_cfg/build.ts`、`state_reset.ts` 与 `patch_census.py`，与并行批 B（`B-20261210-std-found-2`）零源码文件冲突，可完全并行启动。**
- **核心交付（纯结构重构，严格 0 行为变化）**：
  1. **第 0 步设计卡先过硬核对**：实测 `class Checker` 22 个可变字段的拆前/拆后读写矩阵（落实附录 A.3-5：严禁把 22 个字段原样塞进单一可变大对象凑 `K = 0`）、给出 `verify/ownership/` 6～7 个子模块的严格无环 DAG 拓扑，并明确 `origin.ts`（`FFI-2`）与 `move.ts`（`P39-2`）的预留扩展 Seam；
  2. **按职责拆层**：拆出 `context.ts` / `origin.ts` / `freeze.ts` / `move.ts` / `call.ts` / `flow.ts`，`ownership_checker.ts` 瘦身为稳定对外入口（所有上游调用方零破坏），TS AST 核验 `verify/ownership/` 0 值循环；
  3. **清零 `borrow_cfg/build.ts` 7 个全局变量**：收敛为显式 `BorrowCfgBuildCtx`，删除 `resetBorrowCfgState` 并从 `state_reset.ts` 净减 7 项登记（`E37` 守卫实测通过）；
  4. **监控与图纸同步**：`patch_census.py` `DYNAMIC_DIRS` 补入 `"verify/ownership"`；同步刷新 `compiler_architecture_guide.md` 对应章节。
- **明确不做什么**：严禁夹带任何诊断/借用规则行为改动；严禁触碰 `sema/`、`verify/decl_check/`、`backend/`、`library/`、`runtime/` 与 `docs/ledger/`。
- **开跑前置**：请审阅本节并推送 `develop`，随后即可与 `B-20261210-std-found-2` 并行启动 `node tools/orchestrator.ts run B-20261210-ref-ownership`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 13:32:49 +09:00）

- **做了什么**：已完成所有权检查器拆层与借用构造器去全局变量的施工图纸，并经脚本实测核对。图纸把原本耦合在同一大类里的 33 个成员字段逐个摸清读写权限，彻底消掉了 5 个多余状态、把 14 个收敛成单模块独享写入，并按 7 个子模块排成零循环依赖的有向层次，同时把借用构造器里的 7 个模块全局变量收进单次调用上下文。排查中还提前发现了三处会受拆层影响的既有守卫和调用点，已一并写进防线清单等待核对线放行，当前没有需要负责人拍板的争议项。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m21s · 测试耗时 0s · Token 342.7k（in 274.2k / out 68.5k / think 32.3k / cache 5.24M） · 1 轮
- **相关产出**：提交 `4d8245a6` · [docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md](../../../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-10 13:36:58 +09:00）

- **做了什么**：实施方计划把 5,700 多行的所有权检查器拆成 7 个分层的小文件，同时把借用图构造里 7 个全局变量改成显式传参，前提是不改变任何行为。我自己写脚本复核了关键判断：178 个方法都分到了层；跨层只剩一类往上的调用，就是调用表达式检查入口（13 个函数、36 处），按计划改成参数传入后整张依赖图不会成环。原先每个字段谁都能改，拆后 22 个可变字段里有 18 个只剩一个模块写或被彻底去掉，不是把字段原样搬进一个大对象凑数。结构方向正确，予以放行。另外提醒了几处细节：一个守卫测试漏列；两个递归状态改成参数后要保持原先“整段调用期间都生效”的语义；一个运行期测试过去会读到上一次构造残留的别名表，需要实测确认结果不变。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m5s · 测试耗时 0s · Token 2.49M（in 56 / out 26.1k / think 13.2k / cache 2.34M） · $1.95 · 32 轮
- **相关产出**：提交 `7180c284` · [docs/handoff/T-20261210-ref-2-ownership-dag-and-cfg.md](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md)

#### 步骤 3：编码与自检（2026-12-10 13:57:18 +09:00）

- **做了什么**：已把 5,761 行的所有权检查器拆成 7 层零循环依赖的子模块，并彻底清掉了借用构造器里的 7 个模块全局变量，整个重构严格做到零行为变化。拆完后把原本混在一个大类里的 33 个成员字段消掉了 5 个、用类型系统锁死了 8 个函数级字段单处可写、并把预约栈收回单一模块封装，为后续 FFI 和容器新特性留出了清晰插槽。全套 50 项回归、5 遍语料交叉校验、全仓诊断零差异比对、3,000 次新种子模糊测试以及 4 刀撤回变异验证均已通过，且完全没有碰触并行批次的禁区文件，现提交给独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m7s · 测试耗时 5m11s · Token 259.5k（in 186.2k / out 73.3k / think 19.0k / cache 17.03M） · 2 轮
- **相关产出**：提交 `b66815b2` · [docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md](../../../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md) · [docs/handoff/T-20261210-ref-2-ownership-dag-and-cfg.md](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-10 13:57:39 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 23cb7b69 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261210-ref-2-ownership-dag-and-cfg。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `57aba69e`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-10 14:13:51 +09:00）

- **做了什么**：这一单把 5,800 行的所有权检查器拆成 7 个单向依赖的小文件，并去掉了借用图构造里 7 个全局变量，目标是语言行为一点不变。我把拆前 178 个方法和拆后的函数逐个对照：141 个逐字相同，其余 37 个只是写法上的等价改动；我另写的 5 组测试程序，在新旧编译器上的输出逐字节一致，所以判通过。有一点要提醒：有几处内部传值路径，现有测试在拆分前后都覆盖不到（我在旧代码上做同样的破坏，测试同样全绿）。这些是老缺口，不是这一单引入的。后续 FFI-2 要改这块之前，建议先补上测试。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 15m3s · 测试耗时 1m6s · Token 14.74M（in 176 / out 53.7k / think 15.6k / cache 14.45M） · $5.89 · 90 轮
- **相关产出**：提交 `64140795` · [docs/tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance.md](../../../tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance.md) · [docs/tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/README.md](../../../tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/README.md)（共 20 个探针文件） · [docs/handoff/T-20261210-ref-2-ownership-dag-and-cfg.md](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-10 14:13:54 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（9087dc65，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `9087dc65`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261210-ref-2-ownership-dag-and-cfg · Ref-2：verify/ownership_checker.ts 按读写矩阵拆无环 DAG 并消除 borrow_cfg/build.ts 7 个全局变量

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 51m11s（Agent 44m37s + 测试 6m33s）
- **累计 Token 与费用**：agy 602.2k · claude 17.23M ($7.83)
- **详细文档**：[任务日志](../../../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md) · [交接单](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md) · [详细流水](runs/T-20261210-ref-2-ownership-dag-and-cfg.md)
- **需你留意的任务事项（共 10 项）**：
  - verify/borrow_cfg/ir.ts 在 BcModule 上新增了 1 个可选只读元数据字段 typeEnv?: BcTypeEnv（未改任何 IR 语义节点或 borrow_cfg/types.ts），系交接单“禁触 sema/check.ts、清零 build.ts 全局状态、不改 IR 语义结构”约束交汇下的工程裁断（已获第 0 步核对补充 #1 放行）。
  - callApply 与 calleeKey 因与 originOfCore / loanOf 构成 8 方法互递归 SCC，按无环要求归入 verify/ownership/origin.ts（偏离计划 §4.6 原列于 call.ts），理由已同步记入任务日志与 compiler_architecture_guide.md。
  - 同步更新了 4 处受拆层影响的既有测试与守卫（run_tests.ts FC-10 迁至扫描 27 字段并加下限断言、lower_import_guard.ts 40/40 与 jrt_tests.ts:1984 覆盖 verify/ownership/、tools/tests/ref0_guards_test.ts 27/27 扩扫 verify/ownership/*.ts、type_tests.ts:97 透传 model.typeEnv），并行禁区改动为 0。
  - 已更正第 0 步中关于 jrt_tests.ts Arena 一致性用例调用前未跑 buildBorrowCfg 的描述，并在导出副本实测确认 BASE 与 CUR 的 checkedFiles=265、totalMatchedBorrowGets=18 完全一致。
  - 门禁覆盖面提醒（基线既有，非本单引入）：所有权检查器里有 4 类路径在拆分前后都不被现有语料或单测观测到——originSet 内 erasing 的延续、嵌套 originSet 合并契约令牌、erasedOrigin 向下传契约累积集、检查器经 BcModule.typeEnv 读类型别名与声明索引。撤回变异 W1/W2/W3/W5/W6/W8 与基线等价变异 BW1/BW2/BW3/BW8 都全绿；后续 FFI-2 改 origin.ts 前建议先补能观测这些路径的用例。
  - jrt_tests.ts:2115–2173、:2315 直接把 expandSurfaceTypeAlias 当 1 参回调传入：原来隐式读到同进程前一次构造留下的全局别名表，现在读只读空表。Arena 一致性两侧实测都是 265 / 18，结果不变，但这几个用例今后不再间接覆盖别名展开。
  - expandSurfaceTypeAlias 第 2 形参由 seenAliases 改为 typeAliases（seenAliases 移到第 3 位）；现有调用方都是 1 参调用，不受影响，后续按位置传第 2 实参的新调用方需注意。
  - borrow_cfg/ir.ts 的 BcModule 新增可选只读字段 typeEnv?: BcTypeEnv（第 0 步核对已放行的口径裁断），IR 语义节点与 borrow_cfg/types.ts 未改。
  - build.ts 构造期 toCoreType(t, bctx) 按结构把 BorrowCfgBuildCtx 当 BcTypeEnv 传入，selfAlias 是隐式带进去的；行为等价，但后续改 BcTypeEnv / CoreTypeLookupCtx 时要留意。
  - 本单未关闭或推进任何台账条目，验收中也未新增台账；docs/plan/todo.md 批 B′ 一行已勾选。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单自身口径冲突：一边写“不修改 ir.ts 语义结构，仅在 build.ts 内部消除全局状态”，一边禁止改 sema/check.ts，又要求 build.ts 零模块级可变状态。三条同时满足就只能经 BcModule 挂元数据、改动 ir.ts，实施方只好列成请验收线确认项，本轮在 step0_notes 裁断放行。
<!-- ORCH:END:human_summary -->
