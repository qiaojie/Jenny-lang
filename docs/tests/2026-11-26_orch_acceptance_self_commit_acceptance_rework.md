# T-20261126-orch-acceptance-self-commit 返工复核报告

- **验收线：** `claude-acceptance`（Opus 5.5），2026-11-26；仍按改造前的方式复核（导出副本 + 手工回写）
- **复核对象：** `T-20261126-orch-acceptance-self-commit` @ `f3a69ed0`（返工修复 `34638b75`），首轮验收提交 `d108a658`
- **结论：已验收**（B1 已根本修复；R1～R3 全部落实）

## 1. 门禁实测（`git archive f3a69ed0` 导出副本）

| 项目 | 实测 | 实施方自报 |
| :-- | :-- | :-- |
| `tsc -p tools/tsconfig.json` | 0 错误 | 0 错误 |
| `orchestrator_v1_test.ts` | 183 / 183 | 183 / 183 |
| `orchestrator_v1_1_test.ts` | 150 / 150 | 150 / 150 |
| `preflight_hooks_tickets_test.ts` | 121 / 121 | 121 / 121 |
| `ledger_seq_test.ts` | 12 / 12 | 12 / 12 |

## 2. B1 复核

- **复现脚本：** 首轮的 [`repro_hook_tla.sh`](../design/archive/v0.2-acceptance-probes/2026-11-26_orch_acceptance_self_commit_probes/repro_hook_tla.sh) 在 `f3a69ed0` 上，CLI 入口与 import 方式都是退出码 0，不再出现 “unsettled top-level await”。
- **修法（R1）：** `git` / `repoRootOf` / `showAt` 搬到 `tools/lib/git_exec.ts`，台账解析与只追加校验搬到 `tools/lib/ledger_rules.ts`，两者只依赖 Node 内置模块；`preflight.ts` 原样再导出，旧调用方不用改；`accept_rules.ts` 与 `ledger_seq.ts` 改从叶子模块导入；`hookPreCommit` 改为静态导入。判定为**根本**：循环本身被消除，没有靠去掉顶层 `await` 绕开。
- **真实 `git commit` 探针（本单钩子，`GIT_CONFIG_*` 注入，与编排器做法相同）：** 12 格全部符合期望，也都没有出现顶层 `await` 警告。

| 探针 | 改动 | 期望 | 实测 |
| :-- | :-- | :-- | :-- |
| p01 | 改 `compiler/src/jenny.ts` | 拒绝 | 拒绝 ✅ |
| p02 | 新建 `docs/tests/…` | 放行 | 放行 ✅ |
| p03 | 主题不带前缀 | 拒绝 | 拒绝（commit-msg）✅ |
| p04 | 本单交接单末尾追加 | 放行 | 放行 ✅ |
| p05 | 改本单交接单第 1 行 | 拒绝 | 拒绝 ✅ |
| p06 / p07 | 新建后续交接单；再次提交修改它 | 放行 / 放行 | 放行 / 放行 ✅ |
| p08 | 改其他既有交接单 | 拒绝 | 拒绝 ✅ |
| p10 | 改写台账既有轨迹 | 拒绝 | 拒绝 ✅ |
| p12 | 删除台账文件 | 拒绝 | 拒绝 ✅ |
| p13 | `git mv` 到 `compiler/src/` | 拒绝 | 拒绝 ✅ |
| p16（新） | 改 `tools/ledger_seq.ts` | 拒绝 | 拒绝 ✅ |

## 3. R2、R3 与撤回变异

- **R2：** V1.1 用例 8c 共 4 格，经 `node tools/preflight.ts --hook pre-commit` 与壳脚本触发的真实 `git commit`，覆盖放行与拒绝；实施方报撤回 R1（M3）时 5 条转红，采用自报。
- **R3：** 实施方扫描了 `tools/` 与 `compiler/` 下 6 个带顶层 `await` 的模块，修复后都没有成环；并做成常驻守卫 8g。
- **验收线变异 A3：** 换一条路径恢复循环，只把 `ledger_seq.ts` 改回从 `preflight.ts` 导入，形成 `accept_rules → ledger_seq → preflight` 的间接回边。守卫 8g **变红** ✅。
  - 这条间接回边现在全是静态导入，ESM 能正常解开，8c 的四格仍绿；守卫按“不许回边”从严拦截，比只测死锁更早发现问题，口径合理。

## 4. 修法性质

全部为根本：首轮判定的规则唯一化、收单复查、续接后熔断、`landAcceptance` 分流，加上本轮的叶子模块拆分。没有新增 `TEMP`。

## 需留意事项（告知）

1. **合入时机：** 编排器后台进程从主工作区加载 `tools/`。合入 `develop` 时不能有批次停在 `ACCEPTING`；合入后用 `watch` 或重新 `run` 让后台加载新代码。新代码会在下一次进入 `ACCEPTING` 时生效。
2. **在本单之前建的任务分支（如正在跑的 `orch/T-20261126-s2-3-3-arena-closeout`）**：钩子跑的是任务分支里那一版 `preflight.ts`，旧版不认识 acc 分支，所以这些分支上钩子不拦，由收单兜底。实施方已报。
3. **主仓库 `core.hooksPath` 指向不存在的 `.githooks`**，`tools/githooks/` 在主检出不生效，是否改由用户决定（首轮已报）。
4. **`docs/tests/**` 可写范围偏宽**（允许软链、可改 `patch_census.py` 与 `fuzz_seeds.json`）：改造前就如此，留作后续收紧候选（首轮已报）。
5. 还没有用真实 `claude` CLI 端到端跑过一轮新验收流程（实施方已报）。建议合入后，第一张走新流程的单验收时留意编排器日志。

## 流程摩擦

- 无新增。首轮“涉及 git 钩子的工具单，完成标准写明经真实入口跑一次”的建议仍有效，是否写进规则由用户定。
