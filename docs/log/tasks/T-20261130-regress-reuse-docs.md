# T-20261130-regress-reuse-docs：返工只改文档时沿用上一轮回归结果

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30“好的，返工这一项也优化一下”。接 [`T-20261130-skip-regress-switch`](./T-20261130-skip-regress-switch.md) 中提出、当时没做的第 3 项。

## 问题

- 代码单被验收退回后，返工经常只补日志、交接单或报告，但 `PREFLIGHT` 每轮都重跑全量 regress，约 5.5 分钟。`B-20261129-s2-6-lower-design` 第 2、3 轮预检就是这样（5m33s / 5m28s）。
- `ACCEPTING` 复用预检 42 项时，原判据借用 formal 的 `formalCacheUsable`：只允许其间有编排器 `plan.md` 同步提交，不能有合并提交。只要多改一份日志就不能复用。

## 做了什么

1. **`tools/orchestrator/gates.ts`：** 新增 `regressReusable(wt, from, to)`。
   - 判据：`git diff --name-only --no-renames from to` 列出的每个文件都满足 `isRegressNeutralPath`；空差异即同一棵树。
   - 只看树内容。regress 只读工作树文件，所以中间有合并提交也不影响。
   - 改名按“删旧、加新”两条路径分别判定；`git diff` 出错时失败关闭（不复用）。
2. **`runPreflightGate`：** 新参数 `previousRegress`，由 `state_machine` 传入 `t.lastPreflightRegress`。
   - 先判 `skip_regress`，再判沿用，最后才跑全量。
   - 上一轮 42 项全绿且满足 `regressReusable` 时，不跑 `regress.ts`，日志写“♻ regress：复用 <提交> 的全绿结果（其后改动 N 个文件都不在回归输入范围）”。`preflight.ts` 和 `--catalog` 照跑。
   - 返回的 `regressCache.headCommit` 保持原实测提交，不写成当前提交，所以多轮返工都对照最初实测的那棵树。
3. **`computeAcceptanceFacts`：** 42 项复用的判据从 `formalCacheUsable` 改为 `regressReusable`。事实块写新判据。formal 的复用判据（2026-11-28 用户确认）不动。
4. **`state_machine.ts`：** 复用时，步骤标题为“主控预检（复用上一轮回归结果）”；人话记录和状态迁移说明都写明复用来源；`measurements.preflight` 带“（复用 xxxxxxxx）”。
5. **文档：** 设计文档 `PREFLIGHT` 行与修改日志、`gates.ts` 卷首、验收 SOP 编排模式提示同步。

**修法性质：** 根本解决。复用条件由“回归读哪些文件”推出，不是按经验放行。

## 验证

- **先红：** 新增 4 条断言（返工只改文档的整链、日志与步骤记录、验收端中性文档差异复用、事实块新判据文案），在旧实现上 267 通过 / 4 失败。
- **后绿：**
  - `npm --prefix tools run typecheck`：0。
  - `node tools/tests/orchestrator_v1_test.ts`：271 通过 / 0 失败。新增覆盖：
    - 返工只改 `docs/plan`：全程只跑 1 次 regress，复核通过。
    - 返工改了 `lib/`：第 2 轮照常全量，共 2 次。
    - 验收端在 PREFLIGHT 实测之后只改 `docs/log` 和 `docs/tests/*.md`：复用 42 项、只补跑 E16x。
    - 实测之后有 `formal/` 改动：仍然全量。
  - `node tools/tests/orchestrator_v1_1_test.ts`：211 通过 / 0 失败。

## 没做 / 交接

- 本改动从下一次启动编排器起生效。
- 复核轮验收事实的复用（`canReuseFacts`，按 `ACCEPT_RETEST_PREFIXES` 判断）是原有机制，本单没改。

## 流程摩擦

无。
