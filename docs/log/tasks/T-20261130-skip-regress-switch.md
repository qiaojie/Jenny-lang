# T-20261130-skip-regress-switch：批次开关 skip_regress——文档设计类任务主控不跑回归

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30：“任务批次里是不是可以加一个开关来关闭回归测试，这样文档设计类的任务就不需要跑测试了，如果需要额外测试让验收线自己去测就行了，SOP 里写明白”。
- **起因：** `B-20261129-s2-6-lower-design` 只改了 10 个 `docs/` 文件，主控照样跑了 3 轮全量 regress（5m53s / 5m33s / 5m28s）和一次 26m7s 的 E16x。

## 做了什么

1. **`tools/orchestrator/types.ts`：** `BatchDefaults.skip_regress?: boolean`，默认关。可以写在 `defaults`，也可以写在任务的 `override` 里；`validate` 会校验它必须是布尔值。
2. **`tools/orchestrator/gates.ts`：**
   - `isRegressNeutralPath`：定义回归不读的路径。逐项核对过 `regress.ts`、`spec_corpus.ts` 和各项脚本的读入。
     - 回归会读的 `docs/` 子树：`docs/design/specs/`、`docs/design/memory/`、`docs/ledger/`（E42），以及 `docs/tests/` 下的 `.cases`、`.py`、`.ts` 与 `*_probes/` 目录（E20、E28、E32、E33、E36）。
     - 中性路径：其余 `docs/` 子树、`docs/tests/` 顶层的 `.md`、根目录 `MEMORY.md`。
   - `regressSkipDecision` / `regressSwitchVoidText`：开关打开时，本单改动非空且全部在中性路径内才跳过。否则开关失效（失败关闭），照常跑全量，并在日志和事实块写明触及了哪些回归输入。
   - `runPreflightGate`：开关生效时只跑 `preflight.ts` 和 `--catalog`，日志写“⏭ regress：按批次开关 skip_regress 跳过”。
   - `computeAcceptanceFacts`：开关生效时不跑 `regress --full --with-cli` 和 E16x，`regressFull.skipped`。
   - `renderFacts`：写“未跑（批次开关 skip_regress …）”，并说明需要额外测试由验收线自行判断，要在报告写明跑了什么，不测也要写理由。
3. **`tools/orchestrator/state_machine.ts`：**
   - 两个门禁都传入 `skipRegress`。
   - `measurements` 新增 `skip_regress` 一项，取值为“生效”或“开关失效：…”。
   - 开关生效时，预检的步骤标题、人话记录和状态迁移说明都不再写“全量 regress 全绿”。
4. **SOP 与设计：**
   - `docs/rules/acceptance_sop.md` §2.2 新增“文档设计类任务可关闭主控回归”一段，说明怎么开、跳过什么、失败关闭、验收线自行补测。
   - `docs/rules/agent_collaboration.md` 的批前立项一条加入口指引。
   - `docs/design/tools/agent_orchestrator_design.md` 补 `BatchDefaults` 字段，修改日志加一行。

**修法性质：** 新增按批次显式开启的开关。默认行为不变。开关只在可证明不影响回归的改动上生效，否则失败关闭。

## 验证

- **先红：** 用例组 13 与 `isRegressNeutralPath` 断言先写好。放到 HEAD 导出副本上做 tools 类型检查，报“没有导出 `isRegressNeutralPath`”和“`BatchDefaults` 上没有 `skip_regress`”。
- **后绿：**
  - `npm --prefix tools run typecheck`：0。
  - `node tools/tests/orchestrator_v1_test.ts`：267 通过 / 0 失败（新增 [13] 组 9 条）。覆盖：路径判定正反 21 例；`validate` 正反；任务级 `override` 加纯文档时只跑 preflight 和 `--catalog`，日志、事实块、`measurements`、步骤记录都对；批次级打开但改动触及 `lib/` 时开关失效、照常全量，并点名 `lib/aaa.txt`。
  - `node tools/tests/orchestrator_v1_1_test.ts`：211 通过 / 0 失败。
  - `node compiler/tools/docs_audit.ts`：退出码 0。

## 没做 / 交接

- 本改动从下一次启动编排器起生效。
- 已建批次（如 `B-20261129-s2-6-lower-design`）不会自动开启，要开需在 `batch.json` 里手动加。
- 我之前提的另一项，“代码单返工只改文档时复用上次全绿结果”，用户没有选，本单没做。

## 流程摩擦

无。
