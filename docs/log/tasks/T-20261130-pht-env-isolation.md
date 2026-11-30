# T-20261130-pht-env-isolation：preflight_hooks_tickets_test 隔离继承的 GIT_CONFIG_*，修第 6 组注入锚点失配

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30 让看 [`B-20261130-formal-b2-gc-cycle-audit`](../../orchestrator/batches/B-20261130-formal-b2-gc-cycle-audit/plan.md) 的流程摩擦，确认“好的，修复一下”。

## 问题

1. **流程摩擦（B2 验收线登记）：** 编排器给验收子进程注入 `GIT_CONFIG_COUNT/KEY_0/VALUE_0`（`core.hooksPath` 指向验收 worktree 的 `tools/githooks`，见 `tools/orchestrator/state_machine.ts` 的 `acceptHookEnv`）。这组变量对任何仓库都生效。验收线在验收子进程里跑 `tools/tests/preflight_hooks_tickets_test.ts` 时，变量传进了临时迷你仓库：准备阶段的首笔提交本来故意不启用钩子（里面有 `docs/design/archive/` 等禁提路径），这时被钩子拒绝，测试在 `setup()` 里直接抛异常。B2 验收线只能 `env -u` 去掉这三个变量后再复核。
   - 实测影响面：带上同样的注入变量跑 4 个会建临时仓库的测试，只有本文件崩溃；`ledger_seq_test` 14/14、`orchestrator_v1_1_test` 211/211、`orchestrator_v1_test` 249/249 都不受影响。
   - git 2.43 实测：命令行 `-c core.hooksPath=…` 的优先级高于 `GIT_CONFIG_COUNT`，所以显式带 `-c` 的提交不受影响。出问题的是不带 `-c` 的提交。
2. **既有失败（第 6 组 2 条断言）：** 注入锚点写死了 `checkFile(file: string, allowVnext: boolean)` 的完整签名。`compiler/src/check_file.ts` 的 `checkFile` 后来新增了 `gcOpts?: GcPolicyOptions` 参数，锚点对不上，`replace` 什么都没改，于是“预测外变化”没注入，后面两条预期退出码 2 的断言失败。B2 实施方在任务告知里也查到了同一个根因。

## 做了什么（只改 `tools/tests/preflight_hooks_tickets_test.ts`）

1. **根本解决：** 文件加载时清掉继承来的 `GIT_CONFIG_COUNT`、`GIT_CONFIG_PARAMETERS`、`GIT_CONFIG_KEY_<n>`、`GIT_CONFIG_VALUE_<n>`。之后本进程（含经 `preflight.ts` 的 `git()`）和它拉起的子进程都看不到这些变量。需要钩子的用例本来就按命令显式传 `-c core.hooksPath=…`，不受影响。
   - 编排器的注入是设计好的行为，不改。
   - 不在 SOP 或提示词里教验收线 `env -u`，由测试自己隔离。
2. **新增第 13 组：** 造一个“一律拒绝”的钩子目录，按 `acceptHookEnv` 同形注入 `GIT_CONFIG_*`，在子进程里重跑本文件的第 0 组。断言子进程全绿，并且注入的钩子从未被调用。子进程只跑第 0 组，不会递归。
3. **根本解决（第 6 组）：** 锚点改成只匹配函数头的正则 `/export function checkFile\([^)]*\): FrontendResult \{/`，不写死参数表。再加一条断言“注入锚点命中”：以后签名再变、锚点找不到时，会直接判失败并点名锚点，不会再悄悄不注入。

## 验证

- **先红：** 按交接顺序，先写第 13 组和“锚点命中”断言，代码保持原样。`JENNY_PHT_ONLY=6,13` 跑出 0 通过、2 失败：子进程的 `setup` 首笔提交报“注入的钩子被调用了”，锚点断言也失败。
- **后绿：** 改完后 `JENNY_PHT_ONLY=6,13` 7/7。
- `npm --prefix tools run typecheck`：0。
- 全量 `node tools/tests/preflight_hooks_tickets_test.ts`：161 通过 / 0 失败，耗时 390 秒。
- 全量、带注入 `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=<仓库>/tools/githooks`：161 通过 / 0 失败，耗时 533 秒。这模拟的是验收子进程的环境。

**修法性质：** 两项都是根本解决，没有新增临时措施。

## 没做 / 交接

- `orch/T-20261130-formal-b2-gc-cycle-audit` 也改了本文件（第 12 组）。合入时如有冲突，以两边都保留为准，第 13 组接在第 12 组之后。
- B2 的“任务告知”里记的“第 6 组既有失败”，合入本提交后已不存在。

## 流程摩擦

无。
