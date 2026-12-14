# T-20261126-orch-acceptance-self-commit 独立验收报告

- **验收线：** `claude-acceptance`（Opus 5.5），2026-11-26，手动单；按交接单要求用改造前的方式验收（导出副本 + 手工回写），不用被测代码验收它自己
- **验收对象：** `origin/T-20261126-orch-acceptance-self-commit` @ `2cd60953`（实现 `0a0ee631`），merge-base `ad81ed1e`
- **结论：退回返工**（1 个阻断缺陷，根因清晰、在本单范围内）

## 1. 门禁实测（`git archive 2cd60953` 导出副本）

| 项目 | 实测 | 实施方自报 |
| :-- | :-- | :-- |
| `tsc -p tools/tsconfig.json` | 0 错误 | 0 错误 |
| `orchestrator_v1_test.ts` | 183 / 183 | 183 / 183 |
| `orchestrator_v1_1_test.ts` | 145 / 145 | 145 / 145 |
| `preflight_hooks_tickets_test.ts` | 121 / 121 | 121 / 121 |
| `ledger_seq_test.ts` | 12 / 12 | 12 / 12 |

自报数字全部复现。

## 2. 阻断缺陷 B1：验收分支上，真实 `git commit` 触发的 pre-commit 钩子必然失败，所有提交都被拒

- **现象：** 在 `orch/<TaskID>-acc` 分支上暂存任何改动（包括完全合法的 `docs/tests/` 新文件），`git commit` 都被钩子拒绝。钩子没有打印任何违规原因，只有 Node 的一行警告 `Detected unsettled top-level await at tools/preflight.ts:1191`，退出码 **13**。直接跑 `node tools/preflight.ts --hook pre-commit` 结果相同；在任务分支（非 acc 分支）上正常，退出码 0。
- **根因：** ESM 循环导入撞上顶层 `await`，造成死锁。
  - `tools/preflight.ts` 作为入口模块，在 `if (import.meta.main) { process.exitCode = await main(...) }` 处挂着顶层 `await`；
  - `hookPreCommit` 在 acc 分支上 `await import("./orchestrator/accept_rules.ts")`；
  - `accept_rules.ts` 又静态导入 `../preflight.ts`（`checkLedgerAppendOnly`、`git`），于是要等入口模块求值完成，而入口模块正等着这次 import，事件循环空转，Node 以 13 退出。
  - 实施日志说“动态 `import`，避免循环依赖”：动态 import 只是把循环推迟到运行时，循环本身还在。
- **为什么单测没抓到：** 单测都是 `import` `preflight.ts` 后直接调用 `hookPreCommit`。那时 `preflight.ts` 不是入口模块，没有挂着的顶层 `await`，所以不会死锁。验收线用同样的 import 方式调用（`entry.mjs`）退出码为 0，可以佐证。任务日志“没做”一节也写明了“未在真实 `git commit` 里经壳脚本触发钩子”。
- **后果：** 新机制上线后，验收线每次 `git commit` 都失败，看到的又只是一句莫名的 Node 警告：
  - 若验收线改用 `JENNY_SKIP_HOOKS=1` 绕过，钩子这道防线等于没有；
  - 若提交不了，收单会看到未提交改动 → 续接一次 → 仍失败 → `BLOCKED_HUMAN`。每张单的验收都会卡住。
- **复现：** [`repro_hook_tla.sh`](../design/archive/v0.2-acceptance-probes/2026-11-26_orch_acceptance_self_commit_probes/repro_hook_tla.sh)

## 3. 返工条目

1. **R1（根本修法）：** 拆掉循环。把 `accept_rules.ts` 依赖的 `git`、`checkLedgerAppendOnly` 挪到不导入 `preflight.ts` 的叶子模块（例如 `tools/lib/` 下的新文件，或并入 `ledger_seq.ts`），由 `preflight.ts` 与 `accept_rules.ts` 共同导入；`hookPreCommit` 改为静态导入 `accept_rules.ts`。不要靠“去掉顶层 `await`”或 `setTimeout` 之类的补丁绕开。
2. **R2（锁死）：** 新增一组经**真实 CLI 入口**的钩子用例：临时仓库、acc 分支，用 `node tools/preflight.ts --hook pre-commit`（最好再加一条经 `tools/githooks/pre-commit` 壳脚本的真实 `git commit`），至少覆盖“合法改动放行（退出码 0）”和“越界改动拒绝且打印原因”两格。撤回 R1（恢复循环）时这组用例必须变红。
3. **R3（顺带核对）：** 全仓搜一遍其他“入口模块带顶层 `await` + 被依赖方反向导入入口模块”的组合（`orchestrator.ts`、`tickets.ts`、`ledger_seq.ts` 等），有则一并列出；同类问题按 R1 处理，没有就在日志写“无”。

## 4. 留出探针（本单改的是工具，按验收 SOP §3 映射为环境与边界盲测）

**4.1 真实 `git commit`：** 临时克隆、acc 分支，经 `GIT_CONFIG_*` 注入钩子路径，与编排器的做法相同。

- 用本单的钩子：p01～p13 共 13 格**全部被拒**，退出码 13（见 B1）；只有 `JENNY_SKIP_HOOKS=1` 的 p14 能提交。
- 为区分“规则错”和“入口错”，把 pre-commit 换成以 import 方式调用 `hookPreCommit` 的同等脚本后重跑，规则判定全部正确：

| 探针 | 改动 | 期望 | 实测（无循环入口） |
| :-- | :-- | :-- | :-- |
| p01 | 改 `compiler/src/jenny.ts` | 拒绝 | 拒绝（不在可写范围）✅ |
| p02 | 新建 `docs/tests/…` | 放行 | 放行 ✅ |
| p03 | 主题不带 `[claude-acceptance]` | commit-msg 拒绝 | 拒绝 ✅ |
| p04 | 本单交接单末尾追加 | 放行 | 放行 ✅ |
| p05 | 改本单交接单第 1 行 | 拒绝 | 拒绝（第 1 行起前文被改动）✅ |
| p06 / p07 | 新建后续交接单；第二次提交再改它 | 放行 / 放行 | 放行 / 放行 ✅（累计口径正确） |
| p08 | 改其他既有交接单 | 拒绝 | 拒绝 ✅ |
| p09 | 改 `docs/handoff/README.md` | 拒绝 | 拒绝 ✅ |
| p10 | 改写台账既有轨迹 | 拒绝 | 拒绝（状态没有完整保留原文）✅ |
| p11 | 台账卡片轨迹末尾追加 | 放行 | 放行 ✅ |
| p12 | 删除台账文件 | 拒绝 | 拒绝 ✅ |
| p13 | 把 `docs/tests` 文件 `git mv` 到 `compiler/src/` | 拒绝 | 拒绝 ✅ |
| p15 | 在 `docs/tests/` 提交指向 `compiler/src/` 的软链 | — | 放行（见“需留意”第 2 条） |

**4.2 收单 `inspectAcceptance`（真实仓库）：** 用 `JENNY_SKIP_HOOKS` 加 `core.hooksPath=/dev/null` 绕过钩子提交越界改动，再留一个未提交文件。收单一次报出全部三类问题：未提交改动、提交主题缺前缀、`compiler/src/jenny.ts` 不在可写范围 ✅。

## 5. 撤回变异（临时副本，测完已删）

| 刀 | 变异 | 结果 |
| :-- | :-- | :-- |
| A1 | `inspectAcceptance` 去掉“含合并提交”检查 | V1 `acc 分支含合并提交…` 变红 ✅ |
| A2 | `checkAcceptanceChange` 去掉“本单交接单只许末尾追加” | V1.1 钩子格变红、V1 收单格变红 ✅ |

实施方自报的 M1（提示词手写可写范围）、M2（收单忽略越界）没有重跑，采用自报。

## 6. 修法性质

- 规则唯一化（`accept_rules.ts`）、收单复查、续接一次后熔断、acc 保留、`landAcceptance` 的 ff / cherry-pick 分流：判定为**根本**；设计卡与职责清点表完整，FC-1～FC-10 逐条有落点。
- B1 是入口接线错误，不是规则设计问题。R1 修好后无需改动规则层。

## 需留意事项（告知）

1. **主仓库 `core.hooksPath` 指向不存在的 `.githooks`**（实施方已报），所以 `tools/githooks/` 在主检出里不生效。是否改为 `tools/githooks` 由用户决定。改的话，B1 修好之前，用户在主检出上的普通提交不受影响：只有 acc 分支才走到循环导入。
2. **`docs/tests/**` 的可写范围偏宽**（改造前就如此，不是本单引入）：
   - 允许提交软链（p15）；
   - 允许改 `docs/tests/patch_census.py` 这类被 `preflight` 调用的脚本，以及全局 `docs/tests/fuzz_seeds.json`。
   - 建议后续在 `accept_rules.ts` 里拒绝非普通文件，并把 `docs/tests/*.py`、`fuzz_seeds.json` 排除在外。本单不要求。

## 流程摩擦

- 交接单“完成标准”第 2 条写的是“钩子拒绝”，没有要求经真实 `git commit` / CLI 入口验证。实施方按单测口径做完，正好漏掉入口层的死锁。以后工具单涉及 git 钩子的，完成标准写明“经真实入口跑一次”。
