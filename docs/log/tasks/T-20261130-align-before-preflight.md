# T-20261130-align-before-preflight：编排器把“对齐最新基准”提前到预检之前

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30 问“编排器先跑一遍全量回归，到验收线又跑一遍，这是否重复”，确认“好的，改一下”。接 [`T-20261130-regress-speedup`](./T-20261130-regress-speedup.md)。

## 问题

`T-20261130-regress-speedup` 已让 ACCEPTING 在“同一棵树”时复用 PREFLIGHT 的 42 项 regress。但原来的顺序是“预检 → 验收前对齐 develop → 验收”：只要 develop 在实施或预检期间前进过，验收前的对齐就会产生新的合并提交，复用条件不成立，仍要全量重跑。d324 就属于这种情况：预检测的是 `7a4e7c31`，验收时对齐后是 `dc134d5c`。

## 做了什么

1. **`tools/orchestrator/state_machine.ts`**：新增 `alignBaseBeforePreflight`，`doPreflight` 在跑预检之前调用：
   - 先 fetch 基准；任务分支已包含最新基准就跳过；
   - 否则主控做零冲突的 `git merge --no-ff`，说明写“预检前对齐基准”，并记一条步骤日志“预检前自动对齐最新基准（零冲突）”；
   - 有冲突或合并异常就 `merge --abort`，分支保持原样，记日志后照常预检，留给 ACCEPTING 的 `alignBaseBeforeAccept` 按原流程处理（冲突仍交验收线解），不在预检阶段停单。
   - 卷首红线注释同步。
2. 结果：预检实测的就是将要验收、合入的树。只要预检之后基准没再前进，验收前对齐会直接跳过，42 项 regress 与 formal 都能复用。
3. **`docs/design/tools/agent_orchestrator_design.md`**：PREFLIGHT 与 ACCEPTING 两行补上新顺序，以及 regress 复用、impact_scan 缓存的说明。
4. **`tools/tests/orchestrator_v1_test.ts`**：
   - 新增 2 条断言：develop 在实施期间前进时，预检前零冲突合入，验收前不再合并，formal 不在导出副本重跑、事实块写复用；合并提交说明写明“预检前对齐基准”。
   - 原 T-O2 / T-O3a / T-O3b 三个用例要测的是“验收前对齐产生新合并提交”，原来在 IMPLEMENTING 期间推进 develop；改为在预检之后推进（新增场景钩子 `scn.onPreflight`，只推进一次）。断言本身不变。

**修法性质：** 根本解决（调整阶段顺序，让预检与验收测同一棵树），不改任何门禁判定口径；冲突处理路径不变。

## 验证

- `npm --prefix tools run typecheck`：0。
- `node tools/tests/orchestrator_v1_test.ts`：249 通过 / 0 失败（含既有合并冲突用例，冲突仍由验收线解）。
- `node tools/tests/orchestrator_v1_1_test.ts`：211 通过 / 0 失败。

## 没做 / 交接

- 预检之后、验收之前 develop 又前进时，验收前仍会对齐并全量重跑。这是必要的，因为被测树已经变了。
- 本改动从下一次启动编排器起生效。

## 需留意事项（告知）

预检阶段的步骤日志可能多一条“预检前自动对齐最新基准（零冲突）”；工作分支上的合并提交说明从“验收前对齐基准”变为多数情况下是“预检前对齐基准”。

## 流程摩擦

无。
