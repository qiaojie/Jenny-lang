# T-20261126-ledger-seq-and-friction-fixes：远端孤儿分支分布式台账发号器与流程摩擦优化第 2 批

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-26 拍板：新建远端孤儿分支 `origin/meta/ledger-seq` 解决多机并行台账撞号、允许验收线新建后续交接单，并一并落地新近 6 项流程摩擦优化
- **分支和起点：** `develop`（起点 `d2ebba3b`），主工作区
- **性质：** 根本解决；无临时补丁，无需更新台账既有条目状态轨迹

## 做了什么

1. **分布式台账发号器（[`tools/ledger_seq.ts`](../../../tools/ledger_seq.ts) + `origin/meta/ledger-seq`）**：
   - 在 `origin` 初始化孤儿分支 `meta/ledger-seq`（根提交 `70a2503b`，`seq.json` 起点 `{"D":271,"T":14,"G":38}`）；
   - 实现 `initLedgerSeq` / `peekLedgerSeq` / `allocLedgerIds` / `scanLocalMaxIds` / `findLedgerPlaceholders` / `applyPlaceholderMap`：全程使用 git plumbing（`hash-object` + `mktree` + `commit-tree`），不切分支、不污染工作区；基于普通 `git push` 的 `non-fast-forward` 拒收机制实现多机并发 CAS 重试，并带本地台账最大号保底防护。
2. **验收回写白名单与占位号原子发号（[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)）**：
   - `syncBackAcceptance` 放行验收线新建后续交接单（`docs/handoff/T-*.md`，仅限工作树不存在的新文件；仍拦截修改其他既有交接单）；
   - 新增占位号两阶段回写：验收线在无 `.git` 导出副本里填写 `D_NEW_1` / `T_NEW_1` / `G_NEW_1`（及锚点 `#d_new_1`），主控先在内存中用干跑编号执行 `checkLedgerAppendOnly` 校验（校验不通过不扣号，零空号浪费），通过后再一次性向 `origin/meta/ledger-seq` 领出连续正式号并跨台账、报告、探针文档与新建交接单原子替换。
3. **复核轮合并基准增量过滤（[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)）**：
   - 导出并增强 `buildDeltaSummary(wt, prevTip, tip, baseRef)`：两轮间若分支合并了 `develop`，按非合并提交过滤出本单实际改动文件并单列“期间合并基准，另含 N 个基准改动已过滤”，同时按全量 diff 判定是否须重跑主控门禁。
4. **流程摩擦文档与提示词收口**：
   - [`docs/ledger/compiler.md`](../../ledger/compiler.md) 卷首：删去静态 `当前 D 至 D271` 计数，改写为 `tools/ledger_seq.ts` 与 `D_NEW_1` 占位号发号规则；
   - [`docs/ledger/README.md`](../../ledger/README.md)：新增第 5 条跨机发号规则；
   - [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) §4：明确统计表仅在阶段准出前刷新；
   - [`docs/rules/implementation_sop.md`](../../rules/implementation_sop.md) §5 G2：新增第 ③ 条——新增 `jrt` / 差分 / 矩阵正例夹具须内置 `jenny check` 零诊断前置校验；
   - [`docs/rules/agent_collaboration.md`](../../rules/agent_collaboration.md) §4：新增交接单起草 4 项自查清单；
   - [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts)、[`tools/README.md`](../../../tools/README.md)、[`docs/design/tools/agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md) 同步更新。

## 验证（实测）

- **先红**：新建 [`tools/tests/ledger_seq_test.ts`](../../../tools/tests/ledger_seq_test.ts)（12 条断言，含本地 bare 远端双机发号与 CAS 并发冲突注入重试），并在 [`tools/tests/orchestrator_v1_1_test.ts`](../../../tools/tests/orchestrator_v1_1_test.ts) 新增 3 条断言（新建交接单放行 + 占位号跨文件替换、校验失败零扣号、`buildDeltaSummary` 过滤合并基准）；实现前运行均失败。
- **修后**：
  - `npm --prefix tools run typecheck`：0 错误；
  - `node tools/tests/ledger_seq_test.ts`：**12 / 12** 通过；
  - `node tools/tests/orchestrator_v1_test.ts`：**161 / 161** 通过；
  - `node tools/tests/orchestrator_v1_1_test.ts`：**137 / 137** 通过；
  - `node compiler/tools/docs_audit.ts`：核心文档失效链接 **0 个**（147 个文件）；
  - 远端实测：`node tools/ledger_seq.ts init --remote origin` 与 `peek` 确认 `origin/meta/ledger-seq` 已建立于 `70a2503b`（`{"D":271,"T":14,"G":38}`）。

## 需留意事项

- `origin/meta/ledger-seq` 已按用户授权推送到 GitHub；`develop` 上的代码与文档改动尚未提交，待用户审阅确认后提交。
- 正在后台运行的旧编排器守护进程需重启后才会加载新的 `syncBackAcceptance` 与 `buildDeltaSummary` 代码。
