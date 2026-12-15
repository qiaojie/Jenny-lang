# 任务日志：`T-20261216-temp-d487-bits32-gate`

- **任务 ID**：`T-20261216-temp-d487-bits32-gate`
- **执行者**：`agy-code`
- **交接单**：[`docs/handoff/T-20261216-temp-d487-bits32-gate.md`](../../handoff/T-20261216-temp-d487-bits32-gate.md)
- **日期**：2026-12-16
- **修复性质**：临时补丁（已正式登记台账 **`T25`**，退役条件：待 `D488` 修复单合入时将 `alsoBits32Native` 恢复为 `has32` 并移除 `// TEMP(T25)`）

## 1. 做了什么

1. 向远端发号分支申请正式临时措施号 **`T25`**（`node tools/ledger_seq.ts alloc T 1 --task T-20261216-temp-d487-bits32-gate`）。
2. 先行在当前 `x86_64` 宿主（`bits32_native=NATIVE_OK`）的 `develop`（`0976e91ca`）上复现红灯：`cd compiler && node tools/c99_diff.ts --filter D487` 退出码 `1`，报 `FAIL [G5:D487-isize-usize-headkey] jrt 运行 .../g5_d487_isize_usize_headkey.jn::main 异常状态 kind=illtyped: jrt：整数 isize 不能隐式进入 i32 @:50:29`（命中开放台账 `D488`）。
3. 在 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 的 `## 临时措施` 表末尾登记 **`T25`** 及其退役计划，并在 [`compiler/tools/c99_diff.ts`](../../../compiler/tools/c99_diff.ts) 将 `G5:D487-isize-usize-headkey` 的 `alsoBits32Native` 暂改为 `false`，同时标注 `// TEMP(T25)`。
4. 在本地 `develop` 提交后，将该修复合入 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` worktree，解除 `B-20261215-s3-spin-4` 预检阻塞并恢复编排运行。

## 2. 提交

- `5f4cd05cb`：`[agy-code] docs(handoff): T-20261216-temp-d487-bits32-gate 短版交接单——登记临时措施 T25 解除 x86_64 宿主 E50 D488 阻塞`
- `c6dba801c`：`[agy-code] feat(compiler): 临时措施 T25——x86_64 宿主 E50 G5:D487 暂闭 32 位原生双端以避开 D488 阻塞，c99_diff --filter D487 1/1、tsc 0 错`

## 3. 验证实测（提交态 `c6dba801c`）

- `cd compiler && node tools/c99_diff.ts --filter D487`：退出码 `0`（`runtimeDiffPassed=1, compileOnlyDriverLimitPassed=0, exempt=0, failed=0`，耗时 `1.14s`）。
- `cd compiler && npm run typecheck`（`tsc -p .`）：退出码 `0`（0 错误）。
- `node tools/preflight.ts --task T-20261216-temp-d487-bits32-gate --base origin/develop --skip-impact`：于本日志提交后实跑核验（不涉及编译器本体语义/检查改动）。

## 4. 未做 / 交接

- 未修复 `D488`（32 位 `jrt` 的 `isize`/`usize` 字长建模）本身；32 位单态化与代码生成继续由 `E49` T22 7/7 守卫，待 `D488` 修复单落地时同步退役 **`T25`** 恢复 `alsoBits32Native: has32`。
- 未推送本地 `develop`（按铁律 10，推送留待用户执行）。

## 5. 需留意事项（告知）

- 新增在用临时措施 **`T25`**（工具侧 `compiler/tools/c99_diff.ts`，绑定 `D488` 退役）。

## 6. 流程摩擦

无
