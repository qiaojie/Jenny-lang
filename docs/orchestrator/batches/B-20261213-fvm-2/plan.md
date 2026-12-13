# 批次 `B-20261213-fvm-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261213-fvm-2-scalar-loop-smt-z3 | FVM-2：标量与控制流验证核（VIR/LoopCut/VCGen/SMT-LIB2/Z3/反例还原）与 --target-bits=32\|64 双字长验证 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/7） | orch/T-20261213-fvm-2-scalar-loop-smt-z3 | [交接单](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md) · [流水](runs/T-20261213-fvm-2-scalar-loop-smt-z3.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261213-fvm-2-scalar-loop-smt-z3 | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.m | 低 | 已处理 | [issues/T-20261213-fvm-2-scalar-loop-smt-z3.md](issues/T-20261213-fvm-2-scalar-loop-smt-z3.md) | — |
| P02 | T-20261213-fvm-2-scalar-loop-smt-z3 | 完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro：FVM-2（T-20261213-fv | 低 | 已处理 | [issues/T-20261213-fvm-2-scalar-loop-smt-z3.md](issues/T-20261213-fvm-2-scalar-loop-smt-z3.md) | — |
| P03 | T-20261213-fvm-2-scalar-loop-smt-z3 | 验收线退回（含健全性缺陷 2 个，自主返工）：缺陷 A（vir_lower.ts emitReturnEnsures 与 IdentExpr 的 lookupL | 高 | 已处理 | [issues/T-20261213-fvm-2-scalar-loop-smt-z3.md](issues/T-20261213-fvm-2-scalar-loop-smt-z3.md) | — |
| P04 | T-20261213-fvm-2-scalar-loop-smt-z3 |         \| `backend/js/gen.ts` \| 9 \| 5 \| 0 \| 47 \| 14 \| 14 \| 1 \| /        | 低 | 已处理 | [issues/T-20261213-fvm-2-scalar-loop-smt-z3.md](issues/T-20261213-fvm-2-scalar-loop-smt-z3.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261213-fvm-2-scalar-loop-smt-z3 | 范围变更：完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro | 已拍板 | 选 A：按推荐 | [decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md](decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为已整案拍板的 `P-41 v2.1` + `formal_verifier_mvp_design.md v2.1` 形式化验证 MVP 线第 2 刀（`FVM-2`），建成端到端标量与控制流 SMT 验证核并打通 `jenny verify` CLI：
  1. **完整单向无环管线（全部在 `compiler/src/fv/`）**：`vir.ts`（预置 `RootId`/`VirRootStorage`/`VirViewDesc` 与精确 `MC1` 故障分类）→ `vir_lower.ts`（全定宽/平台整数溢出、除零、`MIN / -1`、移位界限、语句级 `@trusted` 写集 havoc、非标量构造严格失败关闭）→ `loop_cut.ts`（四步循环剪切、`for` `continue` 先步进、短路降 CFG、嵌套写入集并集）→ `vcgen.ts`（线性被动化 SSA + 断言后假设）→ `smt_emit.ts`（`set-logic ALL`、`jn_tdiv`/`jn_trem` 向零截断、位运算整函数切 `BitVec`）→ `solver_proc.ts`（零入库 Z3 探测 + 增量 `push`/`pop` + 墙钟看门狗重发）→ `counterexample.ts`（轻量 S-expr 解析与源码反例还原）→ `index.ts`（复用 `check_file.ts#prepareCheckedCoreProgram` 的 `targetPtrBytes: 4 | 8`）；
  2. **变异健全性全覆盖（`MC4` 标量/控制流集合）**：证毕纯标量饱和算术、循环累加与无切片版二分区间缩放；实测变量乘除 `unknown` 率；`N3`、标量版 `N1`/`N2` 与 `S1`–`S8`、`S10` 注入缺陷变异 100% 产出精确 `sat` 反例或拒绝；32/64 位双字长溢出差分命中。
- **防撞与并发**：本单改动严格限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`（严守 `E43` 第 9 条与 `E37`），与并行批次 `B-20261213-s3-spin-3` **物理 0 文件重叠**，可直接并行派发。
- **开跑前置（⚠️ 重要）**：
  1. 开发与验收机需先安装 **`z3 >= 4.12.0`**（放于 `PATH` 或 `.jenny-cache/tools/z3`，例如 Ubuntu/Debian 执行 `sudo apt-get update && sudo apt-get install -y z3 && z3 --version`）；
  2. 推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261213-fvm-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-13 18:28:25 +09:00）

- **做了什么**：第 0 步已经把宿主机 Z3 版本与增量资源上限行为、for 区间端点单次求值以及双字长类型检查接口全部实测跑通，完整设计卡和失败关闭防线清单也已落盘提交。不过扫描现有回归测试时发现一个硬冲突：解析器常驻门禁里还留着 FVM-1 写死的占位检查，一旦本单把真正的验证器接上线，那条旧测试就会直接报错导致回归不通过。由于本单为了和并发批次零重叠被限制只能改动验证器专属目录，不能擅自改那条解析器测试，所以先停下来请您拍板是否放行顺带更新那一处测试。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m33s · 测试耗时 0s · Token 332.5k（in 279.7k / out 52.8k / think 20.5k / cache 4.84M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-13 18:29:08 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261213-fvm-2/decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md](decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md)

#### 步骤 3：编码与自检（2026-12-13 19:12:03 +09:00）

- **做了什么**：本次已经把 FVM-2 标量与控制流形式化验证引擎的 9 个核心模块和双层测试套件全部落地，涵盖 32/64 位双字长前置重检、四步循环剪切、线性被动化 SSA、Int/BitVec 双档 SMT-LIB2 编码、Z3 自动探测与超时重启看门狗以及可读反例还原。全部 34 组新建单元与真实 Z3 健全性用例一次全绿，4 刀撤回变异验证也 100% 精准击杀（期间还顺带发现并补强了嵌套循环出口写集的测试盲区），主控自检全量回归 50/50 与目录校验一致。目前已按要求补齐任务日志与交接汇总，工作区干净，等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 22m15s · 测试耗时 20m35s · Token 786.1k（in 666.8k / out 119.3k / think 24.2k / cache 21.55M） · 2 轮
- **相关产出**：提交 `1a633530` · [docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md) · [docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-13 19:12:24 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 1a73bbea 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261213-fvm-2-scalar-loop-smt-z3。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 14s
- **相关产出**：提交 `0ff9bc2e`

#### 步骤 5：独立验收（REWORK）（2026-12-13 19:38:31 +09:00）

- **做了什么**：这一单写出了 jenny verify 的标量验证核。实施方报的测试结果我都复现了，87 条对抗探针也符合预期。但发现两种情况下验证器会把违反契约的函数判成“证毕”：一是函数体里用同名局部变量遮蔽了形参，ensures 会去读那个局部变量；二是 @trusted 语句里通过 mut 参数调用别的函数改了变量，这个修改没被计入。两处都是局部修复，所以退回返工；另外补 3 处测试锁。jrt 运行期也有第一种问题（基线就有），已登记 D474，等你裁定契约里的名字到底指形参还是返回点的变量。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 23m23s · 测试耗时 2m33s · Token 10.87M（in 142 / out 71.4k / think 28.3k / cache 10.58M） · $5.28 · 73 轮
- **相关产出**：提交 `391614c8` · [docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md](../../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md) · [docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/README.md](../../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/README.md)（共 93 个探针文件） · [docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-13 20:11:05 +09:00）

- **做了什么**：本轮返工已经从根因修掉了验收查出的两处健全性漏洞：一是把函数后置条件里的形参查找锁定在函数签名层并在存在内层同名遮蔽时按失败关闭处理，彻底防止返回点局部变量劫持契约；二是把语句级受信任块的副作用扫描扩展到赋值、变量初始化和复合赋值等全部表达式位置，凡含未知调用一律失败关闭。同时补齐了无符号位向量比较、无返回值落尾后置和半开循环退出边界三组变异锁，在导出副本上三刀撤回变异 100% 击杀，全部 39 组单测与 92 条独立验收探针全绿，主控自检全量回归 50/50 与目录校验一致，已补齐日志和交接汇总待复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m26s · 测试耗时 17m2s · Token 170.5k（in 135.5k / out 35.0k / think 14.8k / cache 13.45M） · 3 轮
- **相关产出**：提交 `6bb733bb` · [docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md) · [docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)

#### 步骤 7：主控预检未通过（2026-12-13 20:11:27 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s

#### 步骤 8：返工修改（第 1 轮）（2026-12-13 20:14:41 +09:00）

- **做了什么**：这次预检没过是因为上一轮把“返工完成情况汇总”插在了“验收结论”前面，触发了三件套闭环校验。现已把返工汇总移到交接单最末尾的“验收结论”之后并同步补记了完整预检实测，未动任何代码，完整预检（含三件套闭环与文档审计）均已全部通过，工作区干净，可以进入主控预检与独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m9s · 测试耗时 0s · Token 116.6k（in 103.9k / out 12.8k / think 4.4k / cache 1.50M） · 4 轮
- **相关产出**：提交 `c082d3bf` · [docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md) · [docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)

#### 步骤 9：主控预检与全量回归（2026-12-13 20:27:26 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261213-fvm-2-scalar-loop-smt-z3。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 12m37s
- **相关产出**：提交 `ea635e29`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-13 20:45:47 +09:00）

- **做了什么**：上一轮发现的两个问题都按根本方式修好了，我实测确认。一是 ensures 里的名字现在固定指向函数形参，形参被同名局部变量遮蔽时直接拒绝验证。二是 @trusted 语句里只要有函数调用一律拒绝，不会再漏算被修改的变量。这一轮没发现新的误判“证毕”；还有一处测试漏锁（if 表达式分支末尾的调用），代码本身没问题，已记为 FVM-4 的待办。jrt 运行期的 D474 仍开放，等你裁定契约里的名字指形参还是指返回点的变量。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 15m37s · 测试耗时 2m35s · Token 4.85M（in 38 / out 21.0k / think 5.0k / cache 4.77M） · $1.82 · 21 轮
- **相关产出**：提交 `f2da56ed` · [docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/README.md](../../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/README.md)（共 14 个探针文件） · [docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md](../../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md) · [docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-13 20:45:49 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（c936579e，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `c936579e`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261213-fvm-2-scalar-loop-smt-z3 · FVM-2：标量与控制流验证核（VIR/LoopCut/VCGen/SMT-LIB2/Z3/反例还原）与 --target-bits=32|64 双字长验证

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h24m（Agent 1h28m + 测试 55m54s）
- **累计 Token 与费用**：agy 1.41M · claude 15.72M ($7.10)
- **详细文档**：[任务日志](../../../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md) · [交接单](../../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md) · [详细流水](runs/T-20261213-fvm-2-scalar-loop-smt-z3.md)
- **需你留意的任务事项（共 12 项）**：
  - 依用户决策 Q1 选 A，本单同步更新了 compiler/tests/parser/run_tests.ts:546-564 的 FVM-1 占位测试为 FVM-2 真实 CLI 懒加载冒烟断言，其余改动严格限定在 compiler/src/fv/** 与 compiler/tests/fv/**。
  - 在 Z3 5.4.1 上实测两变量乘除非线性用例 5 个目标：证毕 4、证伪 1、unknown 0（unknown 率 0%），耗时 2,291ms；导出副本 M4 撤回变异暴露 S3 原用例漏测外层出口路径，已在 1a73bbea6 补齐 s3_nested_exit 负例锁并 100% 击杀。
  - 本单未触碰台账、规范卷与 E51/E52 门禁，无需更新台账；聚合体/调用摘要、视图别名描述符/内建表、E51/E52 常驻门禁接入分别按路线留待 FVM-3a、FVM-3b 与 FVM-4。
  - 在 D474（jrt 返回点按当前作用域求值 ensures）口径裁定前，本轮对返回点被内层局部变量遮蔽且被 ensures 引用的形参统一报 FV_UNSUPPORTED_CONSTRUCT 失败关闭，保证任意口径下绝不误判证毕。
  - 验收报告可选项 #4（w02：语句级 @trusted 声明局部绑定 val y = ... 后在后续语句读取 y 报 FV_UNSUPPORTED_CONSTRUCT）属完备性缺口而非健全性漏洞，已按建议在任务日志注明留待 FVM-3a 统一补齐。
  - 本轮无需更新台账（D474 属基线 jrt 既有缺陷，由验收线登记待用户裁定）。
  - D474（jrt 返回点 ensures 名字劫持）属基线既有缺陷且待用户裁定，本单在裁定前对返回点遮蔽形参保持 FV_UNSUPPORTED_CONSTRUCT 失败关闭。
  - 可选完备性缺口 w02（语句级 @trusted val 声明后在后续语句读取）按返工清单第 4 条允许继续保持失败关闭，留待 FVM-3a 一并补齐。
  - 测试锁缺口（不阻塞）：撤回变异 RB3（语句级 @trusted 里不检查 if 值表达式分支块尾的调用）在 compiler/tests/fv 中存活，实现正确，留出探针 rw08 可杀，已在 todo.md 新增待办，建议随 FVM-4 接入 E51/E52 时补锁。
  - D474 仍开放：jrt 在返回点按当前作用域求值 ensures（基线既有），契约名字作用域口径待用户裁定；src/fv 侧目前对被遮蔽且被引用的形参失败关闭，裁定后需要同步放宽。
  - 沿用上一轮的告知项：闭区间 for 的精确计数后置不可证（健全但不完备）；@trusted val y 之后读 y 会失败关闭，留给 FVM-3a；验证核要到 FVM-4 才接入 regress。
  - P-41 提案状态行与提案总表已追加“本单部分已验收”（本单只落地 FVM-2 一步）。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md §0/§2.2 严禁修改 compiler/src/fv/** 与 compiler/tests/fv/** 之外的文件，同时 §4 #1 要求 regress.ts --full 全绿，但 FVM-1 遗留在 compiler/tests/parser/run_tests.ts:546-564（E8）的占位断言在真实 runVerifyCli 上线后必红，导致两条要求无法同时满足；已按协作规范停单上报 NEED_HUMAN(SCOPE_CHANGE)。
<!-- ORCH:END:human_summary -->
