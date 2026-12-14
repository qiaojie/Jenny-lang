# T-20261126-d267-d268-closure-prop-assert · 决策单 Q3：健全性红线 · 第 2 轮验收仍有健全性缺陷（1 个）

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-s2-3-3-arena-closeout
- 任务：T-20261126-d267-d268-closure-prop-assert · 第 2 轮验收仍有健全性缺陷（1 个）
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-d267-d268-closure-prop-assert @ 19d9f9cd

## 2. 完整背景与具体现象

已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 1 个，自主返工））。复核轮仍有本单健全性缺陷 1 个，按健全性红线必须交用户裁定。

## 3. 实测证据与影响面

R1 (soundness, introduced by this task): make the same-file fence-segment pairing in resolve/stamp_package.ts stampInputs one-way. Only a `jenny_test` segment with no module header should take the same-file `jenny_decl` segment as a blueprint; `jenny_decl` / `.jn` segments must not take the test segment as a blueprint (otherwise the module-wide value-key table, including `.jn` private items, stamps declKey on test-region identifiers). Target: probe a5e (`.jn` private `fn assert(x: i64) -> i64`, test region `assert(true)`, `run case.jni`) goes from illtyped back to pass or is rejected by the checker; a5c goes back to pass; a5_paired / a5f / E0317-P9 / the exec_tests D268 cases stay unchanged. Add an a5e-shaped corpus case or exec_tests case and confirm it turns red when the fix is reverted. Probes are in docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/.
R2 (test lock): add a lock for the isBuiltinAssertCall change in verify/decl_check/call_sig.ts / check.ts:1179, e.g. a corpus case shaped like probe c2_unloaded_import (unloaded external member import `assert` followed by `assert(1)` should not get the builtin-signature E0345); confirm it turns red when call_sig.ts is reverted to `c.name === "assert"`.
After the rework, rerun regress --full, --catalog and impact_scan, and record the revert-mutation results in the task log.

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-d267-d268-closure-prop-assert --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续
- 拍板人：human，2026-11-26 12:17:23 +09:00
