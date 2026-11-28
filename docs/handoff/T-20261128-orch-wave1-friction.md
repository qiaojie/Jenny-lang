# T-20261128-orch-wave1-friction：Wave 1 出口流程摩擦收口与编排器 / SOP 小修

- **来自 / 交给：** agy-design（起草，依据 [Wave 1 出口核对报告](../tests/2026-11-28_wave1_exit_check.md) §6.2 与用户 2026-11-28 确认）→ 实施方待用户指派（建议 `claude-code` 或 `agy-code`）→ `claude-acceptance`（独立验收）
- **执行模式：** **手动单，不走编排**（与 [`T-20261127-orch-prompt-friction`](./T-20261127-orch-prompt-friction.md)、[`T-20261127-orch-fuzz-baseline-replay`](./T-20261127-orch-fuzz-baseline-replay.md)、[`T-20261127-formal-a2-pipeline-gates`](./T-20261127-formal-a2-pipeline-gates.md) 同一铁律：本单直接改动 `tools/preflight.ts` 与 `tools/orchestrator/`，不用编排器跑自己）。
- **分支和起点：** 从最新 `develop` 建分支 `T-20261128-orch-wave1-friction`。
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261128-orch-wave1-friction`，绝不触碰主工作区。
- **与其他工具单的关系：** [`T-20261127-formal-a2-pipeline-gates`](./T-20261127-formal-a2-pipeline-gates.md)（A2，依赖 A1 合入）也会改动 `tools/preflight.ts`、`tools/orchestrator/` 与 `docs/rules/acceptance_sop.md`；本单**零前置依赖**，建议与 A2 串行（本单可先合入，A2 从合入后的 `develop` 开工；或若 A2 先合入，本单开工前先对齐基准）。
- **合入时机：** 编排器后台进程启动时加载 `tools/`。起草实测（2026-11-28）`node tools/orchestrator.ts status` 无活跃在跑批次（仅 `B-20261127-formal-b1-gc-rc-guard` 为“未运行”）；合入前再次确认并在任务日志记下当前批次状态。
- **结构设计卡：** 不适用（不改 AST / 编译器核心，且编排器状态机改动局限于单点辅助校验、决策单同步与提示词/正则小修）。
- **落地的提案：** 无。

## 背景

[Wave 1 出口核对报告](../tests/2026-11-28_wave1_exit_check.md) §6.2 汇总了 Wave 1 共 10 个批次尚未闭环的 9 项流程摩擦。逐项对照当前 `develop`（`b212b4e6`）代码与 SOP 核实后：

- **已由后续改动实际解决（本单不动）：** §6.2 第 3 项前半（`step0_notes` 禁新增未明写语义，已在 `prompts.ts:133` 落盘）、第 4 项前半（第 2 轮非健全性误拒走 `REWORK_LIMIT` + `NEED_HUMAN`，已在 `acceptance_sop.md:102` 与 `prompts.ts:227` 落盘）、第 5 项前两条（台账废除卷首最大号改用 `ledger_seq`，`accept_rules.ts:29` 已放行 `new-handoff` 且验收线在 worktree 自提交）、第 6 项（`gates.ts:424-427` 已输出全部 `regress` 分项，`gates.ts:292-293` 已按 `merge-base(baseRef, tip)` 算改动文件）、第 7 项实施侧（`implementation_sop.md:146` G2 ③ 已写入 `jrt` / 差分正例夹具须内置 `jenny check` 零诊断前置校验）。
- **暂不改规则（留待 Wave 2 观察）：** §6.2 第 9 项（确定性门禁覆盖面，B2a/B2b 已补 `jrt` 严格族核对）。
- **本单集中解决的剩余 6 项真摩擦 + 3 项搭车小修**（均已由用户 2026-11-28 确认）：§6.2 第 1、2、3 后半、4 后半、5c、7 验收镜像、8，以及 A-fast 遗留的 2 项小毛刺与 A-gate 用例 11(e) 断言过宽。

## 要做什么

### 1. 规则与 SOP 四处补齐（`docs/rules/`）

1. **交接单勘误通道与错漏处置（§6.2 第 1 项）**：
   - 在 [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §4“规则”补充：
     - **开工前勘误**：任务未进入 `IMPLEMENTING` 前（批前审阅、排队或第 0 步期间），若发现交接单引用规范有误、条款自相矛盾或前置决策单已拍板但未回填，允许起草方或用户在交接单末尾追加 `## 交接单勘误（YYYY-MM-DD）`（保留原正文，只追加更正或回填结论），不违反“前文不改写”；
     - **开跑前待用户确认标记**：凡要求开跑前经用户确认才能启动的编排单，必须在交接单中写入显式未确认标记（`<!-- NEED_USER_CONFIRM -->` 或 `## 开跑前待用户确认` / `## 待用户确认` 节内的未勾选 `- [ ]` 项），用户拍板后再移除标记 / 勾选 `[x]` 并在 `## 用户已定` 落盘，供编排器机械拦截（见下方第 3 项）；
     - 在 §4“起草自查清单”补一条提醒：起草交接单时若无本单特有风险，不要重复写覆盖 SOP 的停单条款。
   - 在 [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §6.1 补一句：第 0 步核对发现交接单引用有误或内部条款自相矛盾时，按 **铁律 1（现行规范） > 更具体条文 > 泛泛概括** 裁断，通过 `step0_notes` 追加落盘并放行；仅涉及规范空白/新语义或需改动范围时才挂 `NEED_HUMAN`。

2. **设计卡“待用户裁定项”与“请验收线确认项”分节（§6.2 第 3 项后半）**：
   - 在 [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) §4.2（或 §3/§4.2 设计卡必备项说明）与 [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §6.1 明确区分两节：
     - `## 待用户裁定项`：仅放规范空白/矛盾、范围或方案取舍、交接单要求开跑前确认但尚未记录确认结果的事项（没有写“无”）；**非空一律触发 `NEED_HUMAN`**；
     - `## 请验收线确认项`（可选）：已有现行规范或交接单明确依据，仅请核对线确认理解或工程口径的事项；验收线在 `step0_notes` 直接答复放行，**不为此触发 `NEED_HUMAN`**（若核对线判断实际涉及规范未决或扩大报错，仍转 `NEED_HUMAN`）。

3. **验收 SOP 补三条明确口径（§6.2 第 4 项后半、第 7 项镜像、A-fast 流程摩擦 #1）**：
   - [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §5 第 4 条与 §6.1 补一句优先级：**特例优先于通则**——交接单针对本单明确写出的停单红线，优先于验收 SOP 中“范围外既有问题登记后继续”的一般放行规则；
   - [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §5（与 `implementation_sop.md` §5 G2 ③ 对称镜像）补一条核查要求：凡本单新增 `jrt` / 差分 / 矩阵运行期对抗正例夹具，验收线须核查脚本是否内置 `jenny check` 零诊断前置校验，确需绕过检查器测运行期防御的反例须在显式豁免表逐条注明理由；
   - [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §3 工具类任务盲测注记补一句：需要 `.git` 仓库的真实 CLI 入口（如 `orchestrator.ts status` / `validate`）与 git 钩子实测，改用 `git clone --shared -b <分支>` 临时克隆执行，不用无 `.git` 的 `git archive` 导出副本。

### 2. 编排器提示词三处收口（`tools/orchestrator/prompts.ts`）

1. **`promptStep0Impl()` 3b 与 `promptStep0Review()`**：
   - 对齐设计卡两节分法：要求实施方把需用户拍板的事项写入 `## 待用户裁定项`（无则写“无”），把已有规范依据、仅请核对线确认的口径写入 `## 请验收线确认项`；
   - `promptStep0Review()` 明确：仅 `## 待用户裁定项` 非空（或交接单未确认开跑前事项）时一律 `NEED_HUMAN`；`## 请验收线确认项` 可在 `step0_notes` 直接答复放行（同时保留“严禁借 `step0_notes` 新增未明写语义或扩大报错范围”铁律）；并同步写明发现交接单错漏/自相矛盾时按“铁律 1 > 更具体条文”处置。
2. **`REWORK_BRAKE`（`prompts.ts:86`，落实 A-fast 告知 #1）**：
   - 将“本轮返工的问题与此前任一轮属同一根因类、同类问题连续两轮复发，或上一轮修复引入了新缺陷（修一破一）”收紧为与 `AGENTS.md` 铁律 5、`implementation_sop.md` §4 第 4 条同句的：“**同一根因类连续两轮复发，或上一轮修复引入了新缺陷（修一破一）**”。

### 3. 开跑前“待用户确认”机械拦截（§6.2 第 2 项）

- 在 [`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts)（或零依赖小辅助模块，保持单点定义、不引入循环导入）新增纯函数 `findUnconfirmedPreRunMarkers(handoffText: string): string[]`：
  - 忽略围栏代码块（`` ``` ``）内的示例文字；
  - 检测以下两类显式未确认标记：
    1. 独立注释标记 `<!-- NEED_USER_CONFIRM -->`；
    2. `## 开跑前待用户确认` / `### 开跑前待用户确认` / `## 待用户确认` / `### 待用户确认` 节内（至下一个同级或更高级标题前）未勾选的 `- [ ] ...` 行。
  - **历史兼容性要求**：对仓内全部既有批次的现存交接单跑一次核验，确认 **0 误报**。
- **两处接入同一函数**：
  1. `validateBatchDir()`（[`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts)）：交接单存在未确认标记时，直接加入校验错误列表（写明交接单路径与命中项）；
  2. `doPending()`（[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)）：在 `effBase` 读取交接单之后、进入 `PREPARE` 之前调用同一函数，若非空则 `blockSafe`（`gate: "SPEC_RULING"`, `resume: "PENDING"`）拦截等待用户确认，不再空跑 `STEP0_IMPL`。

### 4. 验收 worktree 补齐 `decisions/` 决策原文与所选方案标签（§6.2 第 5c 项）

- **根因（起草已定位）：** 任务在 `PENDING` / `PREPARE` 阶段挂起时 `t.worktreePath === null`，`block()`（`state_machine.ts:370`）把决策单写入 `.orchestrator/pending/<decisionPath>`，后续 `doPrepare()` 建好 worktree 后从未同步回任务分支，导致 `ACCEPTING` 的验收 worktree 里缺少 `decisions/` 目录，但 `decidedNotesForAccept()` 仍输出 `详见 <x.file>`。
- **根本修法：**
  1. [`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts) 的 `DecisionLogEntry` 新增可选字段 `choiceLabel?: string`；[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts) 的 `applyDecision()` 拍板时将所选 `opt.label` 写入对应 `DecisionLogEntry.choiceLabel`（旧缓存缺该字段时保持兼容）；
  2. `doPrepare()`（`state_machine.ts:962`）建好/复用 `t.worktreePath` 后，遍历 `t.decisionLog`：凡 `join(orchDir(ctx.root), "pending", d.file)` 存在而 `join(t.worktreePath, d.file)` 不存在的，复制到 `t.worktreePath` 并把这些路径一并加入该步 `transition(...)` 的提交文件列表，使任务分支与后续验收 worktree 都能直接读到完整决策原文；
  3. `decidedNotesForAccept(t, wt)` 输出每条已拍板决策时，带上 `choiceLabel`（若存在）；仅当 `wt !== null && existsSync(join(wt, x.file))` 时附 `；详见 <x.file>`，否则注明“（决策单未在工作树内，以上已内联选项结论）”，彻底消除指向不存在路径的断链提示。

### 5. 工具与测试三处搭车小修

1. **`pre-commit` 与 `preflight` 的 `tools` 类型检查修复提示统一（A-fast 流程摩擦 #2）**：
   - 将 [`tools/preflight.ts`](../../tools/preflight.ts) 第 540 行与第 823 行的 `修复：cd tools && npm run typecheck` 统一改为 `修复：node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`（对齐 worktree 无 `tools/node_modules` 的现实）。
2. **`patch_census.py` 的 `R` 列正则精修（§6.2 第 8 项）**：
   - 修改 [`docs/tests/patch_census.py`](../tests/patch_census.py) 第 23–24 行：当注释同一行/子句带有 `设计卡` 前缀且后面以顿号、逗号、括号、波浪号或节号列出多个条款号时（例如 `设计卡 §5.1、R3`、`设计卡 R1～R5`、`设计卡（R1、R2）`、`设计卡 §4.1 R1/R2`），均不计入 `R`；仍准确命中真正的轮次标记（`// R3:`、`// R15-B4`、`// 复验`、`// 验收 B2`、`// 验收修复`、`/* R7 */`）。在任务日志记录修改前后对 `compiler/` 跑 `patch_census.py` 的对照数字。
3. **A-gate 用例 11(e) 断言收紧（Wave 1 出口报告末行、`todo.md` 行 55）**：
   - 修改 [`tools/tests/orchestrator_v1_test.ts`](../../tools/tests/orchestrator_v1_test.ts) 第 1579–1580 行：将过宽的 `(implPrompts(e5)[1] ?? "").includes("不稳定")` 改为不会被计数行“不稳定 0”假满足的精准断言（同时验证 `triage` 结果项归类为 `unstable` 或提示词含 `→ **不稳定**` 与 `不稳定 1`），并做一次撤回确认：若归类不是 `unstable`，该断言必红。

## 不做什么

- 不改 `compiler/`、`library/`、语言规范卷、`AGENTS.md`。
- 不改 `accept_rules.ts` 白名单范围（§6.2 第 5 项前两条已由现有代码解决）。
- 不改 `gates.ts` 的 `regress` 分项与 `merge-base` 改动文件逻辑（§6.2 第 6 项已解决）。
- 不新增或修改 `docs/design/tools/agent_orchestrator_design.md` 之外的设计草案（若改动影响 `agent_orchestrator_design.md` 里的对应条款说明，按卷首维护纪律同步一条简短记录即可，不做大篇幅改写）。

## 需要停下来问

- 仓内既有活跃批次交接单意外命中 `findUnconfirmedPreRunMarkers`、导致 `validate` 失败且需要改写历史交接单；
- 改动 `prompts.ts` / `store.ts` 导致模块导入图出现循环导入风险；
- `doPrepare()` 同步 `.orchestrator/pending/` 决策单时与既有测试夹具或 `plan_sync` 产生未预期冲突。

## 完成标准

1. **类型检查：** `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 退出码 `0`、0 错误。
2. **先红后绿单测：** 补齐并全绿通过 `node tools/tests/orchestrator_v1_test.ts` 与 `node tools/tests/orchestrator_v1_1_test.ts`，新增用例至少覆盖：
   - `findUnconfirmedPreRunMarkers`：`<!-- NEED_USER_CONFIRM -->`、`## 开跑前待用户确认` 未勾选 `- [ ]` 均命中；已勾选 `- [x]`、围栏代码块内示例、普通 `## 用户已定` 均不误报；`validateBatchDir` 与 `doPending` 均正确拦截；
   - `PENDING` 阶段 `block()` 写进 `.orchestrator/pending/` 后经 `decide` 拍板，进入 `doPrepare()` 会把决策单同步提交进任务 worktree，`decidedNotesForAccept()` 包含 `choiceLabel` 且仅在文件存在时输出 `详见 <path>`；
   - `promptStep0Impl()` / `promptStep0Review()` 含 `## 待用户裁定项` 与 `## 请验收线确认项` 分节口径、`REWORK_BRAKE` 不再含“与此前任一轮属同一根因类”；
   - `patch_census.py` 正则正反例自测（`设计卡 §5.1、R3` / `设计卡（R1、R2）` / `设计卡 R1～R5` 不计，`// R3:` / `// R15-B4` / `// 复验` 计入）；
   - A-gate 11(e) 精准断言通过，且撤回变异（模拟归类非 `unstable`）确认变红。
3. **真实 CLI 入口与真实 Git 钩子壳脚本验证（协作规范 §4 起草自查第 5 条）：**
   - 在本分支临时克隆（`git clone --shared`）或 worktree 中经真实 CLI 跑 `node tools/orchestrator.ts status` 与 `node tools/orchestrator.ts validate B-20261127-formal-b1-gc-rc-guard`（正常退出、不挂起，0 误报）；
   - 临时克隆启用 `git config core.hooksPath tools/githooks`，制造一处 `tools/` 类型错误后执行真实 `git commit`，验证 `pre-commit` 拒绝输出含 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 而不再含 `cd tools && npm run typecheck`；恢复后正常提交通过。
4. **全仓文档与门禁核验：**
   - `node compiler/tools/docs_audit.ts` 失效链接 `0`；
   - `node tools/preflight.ts --task T-20261128-orch-wave1-friction --base develop` 退出码 `0`；
   - 导出副本跑 `cd compiler && node tools/regress.ts` 与 `--catalog` 全绿（不要求 `--full` / `--with-cli`）。
5. **收尾闭环：** 补全任务日志 `docs/log/tasks/T-20261128-orch-wave1-friction.md`（含“## 需留意事项（告知）”与“## 流程摩擦”，并记录合入前活跃批次状态与 `patch_census.py` 实测对照），在本文末追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`）。

## 完成后

1. 提交到 `T-20261128-orch-wave1-friction` 分支（主题带 `[<Agent 标识>]`，结尾带 `Agent:`、`Task: T-20261128-orch-wave1-friction`、`Co-Authored-By`），**不推送**。
2. 向用户回报实测结果，移交 `claude-acceptance` 独立验收；验收通过后由用户合入 `develop`，并在 `docs/plan/todo.md` 勾选对应的 Wave 1 流程摩擦与 A-gate 11(e) 小修两项。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-28
- **结果：** “要做什么”1～5 全部完成：三份 SOP 补齐；提示词设计卡两节分法与铁律 5 刹车；交接单开跑前未确认标记在 `validate` 与 `PENDING` 阶段拦截；`PENDING` / `PREPARE` 决策单同步进任务 worktree，验收提示带所选选项标签；`preflight` 修复提示、`patch_census` `R` 列、A-gate 11(e) 三项小修。修法性质：根本 9 / 补丁 0 / 临时措施 0，无需更新台账。
- **提交：** `fb69fdcd`（实现）、`3e46d388`（SOP），随后 `docs(tasks)` 提交任务日志与本汇总。A2 在实施期间先合入、`develop` 经 `pull -r` 重写了开工基点，本单提交已在 `45d42c21` 上线性重放（仅编排设计修改日志一处冲突，两行都保留）。分支未推送。
- **验证（代码终态 `3e46d388` 提交态实测，tree `789d0d63`）：** `tsc` 0 错误；`orchestrator_v1_test` 238/238、`orchestrator_v1_1_test` 202/202、`preflight_hooks_tickets_test` 159/159；`regress` 42/42、`--catalog` 309/309；临时克隆真实 CLI `status` / `validate` 退出码 0；真实钩子带类型错误拒绝（提示新命令）、修好后放行；撤回变异 9 刀变红，11(e) 旧断言对照全绿；`patch_census` 前后一致（`R` 283 → 283）。实现前红格：`v1_1` 30、`preflight` 3。
- **没做 / 遗留：** 交接单范围内无缩减。请验收线确认的实现口径见任务日志“需留意事项”第 2 条。
- **下一步：** 交 `claude-acceptance` 独立验收；通过后由用户合入 `develop` 并勾选 `todo.md` 两项。
- **任务日志：** [`docs/log/tasks/T-20261128-orch-wave1-friction.md`](../log/tasks/T-20261128-orch-wave1-friction.md)

## 验收结论

- **结论：** 已验收
- **验收线和时间：** `claude-acceptance`，2026-11-28；验收对象 `eaad0c72`（代码终态 `3e46d388`，`merge-base` = `develop` @ `45d42c21`）
- **实测：** `tsc` 0 错；单测 238 / 202 / 159 全过；`regress` 42/42、`--catalog` 309/309；`preflight --base develop` 退出码 0；`docs_audit` 失效链接 0；临时克隆真实 CLI `status` / `validate` 退出码 0，`validate` 反向（追加未勾选确认项）退出码 1 并点名；真实钩子带类型错误拒绝且提示新命令、改好后放行；`patch_census` 前后 `R` 283 → 283。
- **撤回变异：** 验收线自选 6 刀（节边界、节标题、决策单提交、`choiceLabel`、列表形态、`REWORK_BRAKE`）全部精准变红。
- **留出探针：** `findUnconfirmedPreRunMarkers` 29 格符合、1 格记录（引用块空框不拦截）；全仓交接单与 32 份批次交接单 0 误报；`patch_census` 正反例 27 例全部符合。
- **修法性质：** 根本 10 / 补丁 0 / 临时措施 0。实施方“请验收线确认”的 4 条口径均同意。
- **告知：** 旧命令提法 3 处残留（范围外）、引用块空框不拦截、旧节名“## 待裁定项”今后不再认。详见报告。
- **下一步：** 由用户合入 `develop`，并在 `docs/plan/todo.md` 勾选 Wave 1 流程摩擦与 A-gate 11(e) 两项。
- **报告：** [`docs/tests/2026-11-28_orch_wave1_friction_acceptance.md`](../tests/2026-11-28_orch_wave1_friction_acceptance.md)
