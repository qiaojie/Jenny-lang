# 批次 `B-20261216-d491-c99-const-recv-method` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261216-d491-c99-const-recv-method | D491：根治 C99 emit_call.ts 静态类型头分支劫持常量/无载变体值接收者与实参二次求值漏洞 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261216-d491-c99-const-recv-method | [交接单](../../../handoff/T-20261216-d491-c99-const-recv-method.md) · [流水](runs/T-20261216-d491-c99-const-recv-method.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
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

- **背景与目标**：解除标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 合入 `D487` 后暴露的第二个 C99 后端缺陷（`D491`：`PI.to_degrees().approx_eq(180.0, 1e-12)` 报 `MISSING_SELF_RECV`）。根因为 `compiler/src/backend/c99/emit_call.ts` `2b` 静态类型头分支用 `tryExtractStaticTypePath` 捕获了模块常量/关联常量/枚举与错误无载变体等所有非局部变量值接收者，且未过滤 `isSelf` 实例方法、并在确认命中静态目标前提前求值实参。
- **修法**：在 `emit_call.ts` `2b` 入口排除已定型值接收者（`targetExpr.ty !== undefined`）与模块常量头，叠加 `!isSelf` 过滤并杜绝落空回退前的提前实参求值；同步复核 `emit_agg.ts` L152–246 同类入口；补齐 `E50` 双后端黄金差分回归（含副作用实参单次求值锁与 32 位代码生成校验）并完成撤回变异击杀自证。
- **验收并入后续**：本单验收合入本地 `develop` 并推送后，将 `develop` 合并入 `std/s1-1-cmp-math` 并推送，**同时将 `std/s1-1-cmp-math` 合并入 worktree 分支 `orch/T-20261215-s1-1-math-mod`**，随后执行 `node tools/orchestrator.ts retry T-20261215-s1-1-math-mod` 续跑即可。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-12-16 02:27:01 +09:00）

- **做了什么**：这次把 C99 后端里“把常量和无载荷枚举/错误变体误当成类型名去调静态函数”的根因彻底收口了，同时给方法查找补上了静态与实例的明确区分，并把静态内建调用改成确认命中后再求值实参，杜绝了落空回退时把带副作用的参数算两遍的问题。新增了覆盖常量、跨模块常量、关联常量、无载荷变体、副作用单次求值和常量结构体字段访问的 9 组双端测试及 32 位代码生成检查，先跑红复现问题，修复后主控全量回归 52/52 全绿、补丁指标 0 净增、4 刀撤回变异全部击杀。合并后即可解除标准库数学模块收尾的阻塞，可以进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m41s · 测试耗时 9m37s · Token 632.0k（in 547.4k / out 84.6k / think 32.7k / cache 9.51M） · 1 轮
- **相关产出**：提交 `3cbfb062` · [docs/log/tasks/T-20261216-d491-c99-const-recv-method.md](../../../log/tasks/T-20261216-d491-c99-const-recv-method.md) · [docs/handoff/T-20261216-d491-c99-const-recv-method.md](../../../handoff/T-20261216-d491-c99-const-recv-method.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-16 02:27:11 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 5f8a528a 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d491-c99-const-recv-method。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s
- **相关产出**：提交 `05e1e8a8`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-16 02:41:08 +09:00）

- **做了什么**：以前用常量（比如 PI）或不带数据的枚举值直接调用方法，生成 C 代码时会被误当成类型名，导致编译失败；带副作用的参数还有被算两遍的隐患。这次在入口处把“值”和“类型”分清，两个问题都从根上解决了。我另写了 13 组没公开过的测试，新版全过、旧版全不过；拿卡住的 std.math 数学库实测，旧版报错、新版通过。可以合入，数学库那一单随后就能继续；真正的 32 位机器运行还需要你在 Windows 上补测。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m23s · 测试耗时 1m30s · Token 4.04M（in 52 / out 36.9k / think 6.3k / cache 3.80M） · $3.14 · 38 轮
- **相关产出**：提交 `4cce99d7` · [docs/tests/2026-12-15_d491_c99_const_recv_method_acceptance.md](../../../tests/2026-12-15_d491_c99_const_recv_method_acceptance.md) · [docs/tests/2026-12-15_d491_c99_const_recv_method_acceptance_probes/README.md](../../../tests/2026-12-15_d491_c99_const_recv_method_acceptance_probes/README.md)（共 31 个探针文件） · [docs/handoff/T-20261216-d491-c99-const-recv-method.md](../../../handoff/T-20261216-d491-c99-const-recv-method.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-16 02:41:10 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（be7549c6，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `be7549c6`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261216-d491-c99-const-recv-method · D491：根治 C99 emit_call.ts 静态类型头分支劫持常量/无载变体值接收者与实参二次求值漏洞

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 39m17s（Agent 28m5s + 测试 11m13s）
- **累计 Token 与费用**：agy 632.0k · claude 4.04M ($3.14)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d491-c99-const-recv-method.md) · [交接单](../../../handoff/T-20261216-d491-c99-const-recv-method.md) · [详细流水](runs/T-20261216-d491-c99-const-recv-method.md)
- **需你留意的任务事项（共 7 项）**：
  - 本单未改动前端检查器与 jrt，不涉及新种子 fuzz 登记；D491 合入 develop 后即可解除标准库批次 B-20261215-s1-1 第 4 单 T-20261215-s1-1-math-mod 的阻塞。
  - 当前 Linux aarch64 宿主无 32 位原生 C 工具链，32 位覆盖已通过 targetPtrBytes: 4 单态化与 C99 代码生成验证，真 32 位原生编链运行按交接单由用户在 Windows 宿主补测。
  - std.math（T-20261215-s1-1-math-mod）的 C99 阻塞已实测解除：同一份库代码 std_test preflight 待验树 PASS（C99 蓝图 2/2，带 ASan/UBSan），基线报 MISSING_SELF_RECV；该单需先合入本单再继续。
  - 未定型蓝图契约 AST 的兜底只覆盖模块常量；若以后有流程把未定型契约交给 C99，关联常量和无载变体作接收者仍可能在编译期报错（不会生成错误代码），现有流程走不到，未登记台账。
  - 验收自加的 5 刀单点变异中有 4 刀存活，均为冗余防线：静态过滤与惰性实参在入口判据存在时不触发，模块常量与 const 泛型参数兜底在 4286 次静态头判定中命中 0 次，判为非漏测。
  - E49 T23 第 9 项名为“未挂 e.ty 时的兜底”，但其契约实际已定型，锁住的是契约里的常量接收者，没有锁住兜底分支。
  - 32 位只核对到 C99 代码生成，真 32 位原生编译运行由用户在 Windows 宿主补测。
<!-- ORCH:END:human_summary -->
