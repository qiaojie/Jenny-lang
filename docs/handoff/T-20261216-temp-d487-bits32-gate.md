# 任务交接单：`T-20261216-temp-d487-bits32-gate`

- **任务 ID**：`T-20261216-temp-d487-bits32-gate`
- **发起与执行**：用户当面派发手动单（短版） / `agy-code`
- **基准分支**：`develop`（`0976e91ca`）
- **关联台账**：开放缺陷 `D488`、新登记临时措施 **`T25`**（`docs/ledger/compiler.md`）

## 1. 来源与用户原话

- **背景**：`T-20261215-d487-mono-isize-headkey`（`d04848f0c`）在 `aarch64`（`has32 === false`）验收合入 `develop`，其新增的 `E50` 用例 `G5:D487-isize-usize-headkey` 设置了 `alsoBits32Native: has32`。在支持 32 位原生编链的 `x86_64` 宿主上触发 32 位 `jrt` 运行时，命中开放台账 `D488`（32 位 `jrt` 将 `isize`/`usize` 固定按 64 位建模，报 `kind=illtyped: jrt：整数 isize 不能隐式进入 i32`），导致 `develop` 在 `x86_64` 宿主的 `E50` 基线红灯并阻塞 `B-20261215-s3-spin-4` 预检。
- **用户原话（2026-12-16）**：“好的，先用临时措施让任务继续”

## 2. 要做什么

1. 通过 `node tools/ledger_seq.ts alloc T 1 --task T-20261216-temp-d487-bits32-gate` 领出正式临时措施号 **`T25`**。
2. 在 `docs/ledger/compiler.md` 的 `## 临时措施` 表末尾登记 `T25` 及其退役计划（待 `D488` 修复后恢复 `alsoBits32Native: has32`）。
3. 在 `compiler/tools/c99_diff.ts` 将 `G5:D487-isize-usize-headkey` 的 `alsoBits32Native: has32` 暂改为 `alsoBits32Native: false`，并标注 `// TEMP(T25)`。
4. 在本地 `develop` 验证并提交后，将本地 `develop` 合并进 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` worktree，再执行 `node tools/orchestrator.ts retry T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 恢复 `B-20261215-s3-spin-4` 运行。

## 3. 不做什么

- 不修改 `compiler/runtime/jrt.ts` 或 `compiler/src/`（不在此单内提前修复 `D488`）。
- 不修改 `S3-Spin-4` 的业务逻辑代码或任何规范卷正文。
- 不推送本地 `develop`（推送一律等用户要求）。

## 4. 完成标准

1. `cd compiler && node tools/c99_diff.ts --filter D487` 在当前 `x86_64` 宿主退出码 `0`（64 位双端差分通过）。
2. `cd compiler && npm run typecheck` 退出码 `0`（0 错误）。
3. `node tools/preflight.ts --task T-20261216-temp-d487-bits32-gate --base origin/develop --skip-impact` 退出码 `0`（第 1、2、3、4、5、7、8、9 项全绿，`T25` 标记与台账一致）。
4. `B-20261215-s3-spin-4` 任务分支已干净合并本临时措施，并经 `orchestrator.ts retry` 恢复后台运行。

---

## 完成情况汇总

- **状态**：✅ 自检通过（手动临时措施单，待后续 `D488` 根治时同步退役 `T25`）
- **修复性质**：临时补丁（台账编号 **`T25`**，已登记于 `docs/ledger/compiler.md` `## 临时措施`，退役触发条件：`D488` 修复单合入时将 `compiler/tools/c99_diff.ts` `G5:D487-isize-usize-headkey` 的 `alsoBits32Native` 恢复为 `has32` 并删除 `// TEMP(T25)`）
- **提交**：`5f4cd05cb`（短版交接单）、`c6dba801c`（临时措施 `T25` 与台账登记）
- **实测验证**：
  - 改前复现：`cd compiler && node tools/c99_diff.ts --filter D487` 退出码 `1`（`kind=illtyped: jrt：整数 isize 不能隐式进入 i32`）；
  - 改后验证：`cd compiler && node tools/c99_diff.ts --filter D487` 退出码 `0`（`runtimeDiffPassed=1, failed=0`，`1.14s`）；`cd compiler && npm run typecheck` 退出码 `0`（0 错误）；
- **任务日志**：`docs/log/tasks/T-20261216-temp-d487-bits32-gate.md`
- **未做与交接**：未修 `D488` 本体；未推送本地 `develop`（留待用户决定何时推送）。

