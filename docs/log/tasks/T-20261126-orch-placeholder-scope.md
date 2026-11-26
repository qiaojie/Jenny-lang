# T-20261126-orch-placeholder-scope：验收收单的占位号扫描只认新增行

- **执行方：** `claude-code`（用户 2026-11-26 直接指派，手动单，无交接单）
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261126-orch-placeholder-scope`，分支 `T-20261126-orch-placeholder-scope`（基于 `develop` @ `26794597`）
- **状态：** 自检通过，待独立验收

## 1. 问题

`S2.3-3` 收单（`a9994a59`）时验收线没有新登记任何台账条目，但主控的占位号兜底扫描读的是改动文件全文：`docs/ledger/compiler.md` 卷首“编号规则”说明里写着 `D_NEW_1` / `D_NEW_2`（锚点 `#d_new_1`），被当成两条新登记，向 `origin/meta/ledger-seq` 白领了 `D280`、`D281`，并把卷首说明改成了正式号，还记了一条“验收线仍用占位号”的流程摩擦。卷首已在 `develop` `26794597` 手工恢复；`D280`、`D281` 作废不复用。

同一根因还有一处误拒：`accept_rules.ts` 的台账干跑替换也作用于全文，既有条目的状态轨迹里如果原本写着 `D_NEW_1` 字样，会被干跑替换改掉，进而被判为“改写既有轨迹”。

## 2. 改法（根本解决）

占位号只认验收线相对验收起点 `<tip>` **新增（含改写）的行**；原有行里的占位号字样既不算新登记，也不替换。

- `tools/ledger_seq.ts`：新增 `addedLineMask` / `addedLinesText` / `applyPlaceholderMapToAdded`（逐行多重集合对消；新文件整篇算新增）。
- `tools/orchestrator/state_machine.ts` 收单兜底：对每个改动文本取 `<tip>` 版本（`git cat-file`），只扫新增行、只替换新增行。
- `tools/orchestrator/accept_rules.ts`：`ledgerCheckText(oldText, newText)` 只在新增行干跑替换。
- `docs/design/tools/agent_orchestrator_design.md`（状态表 `ACCEPTING` 行、可写范围第 4 条、变更记录）与 `docs/ledger/README.md` 第 5 条同步口径。

## 3. 测试（先补用例，在旧代码上跑红，再看新代码转绿）

| 用例 | 内容 | 旧代码 | 新代码 |
| :-- | :-- | :-- | :-- |
| ledger_seq_test [1] | 只扫新增行；只在新增行替换（卷首说明原样） | — （新函数） | 通过 |
| V1 用例 6(k)-1 | 基准台账卷首写着 `D_NEW_1` / `D_NEW_2` 说明，验收线新登记一条 `D_NEW_1`：只领 1 个号，卷首原样 | FAIL | 通过 |
| V1 用例 6(k)-2 | 同一基准，验收线只追加轨迹：不领号、无替换提交、无占位号摩擦 | FAIL | 通过 |
| V1.1 用例 8 | 既有轨迹原本写着 `D_NEW_1` 字样，追加轨迹放行 | FAIL | 通过 |

旧代码一列：在导出副本里把 `state_machine.ts`、`accept_rules.ts` 换回 `develop` 版本实测，3 条新用例变红（V1 2 条、V1.1 1 条）。

## 4. 实测（提交态）

- `node tools/tests/ledger_seq_test.ts`：14/14
- `node tools/tests/orchestrator_v1_test.ts`：187/187
- `node tools/tests/orchestrator_v1_1_test.ts`：153/153
- `tools/` `tsc --noEmit`：0 错
- 真实入口：`node tools/orchestrator.ts validate B-20261126-p26-field-visibility` 退出码 0；`node tools/ledger_seq.ts peek` 退出码 0（远端当前 `D` 最大号 281）

## 5. 未做 / 留意

- 不追回 `D280`、`D281`：发号器只增不减，两个号作废，台账不登记。
- 本单只改收单逻辑，未动验收提示词（提示词已要求验收线直接用 `ledger_seq.ts alloc` 领号，占位号只是兜底）。
