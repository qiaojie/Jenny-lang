# T-20261121-preflight-hooks-tickets：编排地基工具（单 1）——`preflight.ts`、仓库内 Git 钩子与 `tickets.ts`

- **来自 / 交给：** agy-acceptance → 待用户指派（建议实施线 `agy-code` 或 `claude-code`）
- **分支和起点：** 分支 `preflight-hooks-tickets`，从 `develop` `4877007d` 拉出；本交接单为该分支第一个提交，在此分支上继续，起点写进日志。
- **工作位置：** 独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/preflight-hooks-tickets`（按 [`agent_collaboration.md`](../rules/agent_collaboration.md) §6“并行的小任务另建工作树”，不触碰主工作区 `/home/ubuntu/workspace/jenny` 及其未提交改动 `jenny.code-workspace`）。
- **必读：**
  - [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) §2.2、§2.3、**§3（§3.1～§3.3）**、§6.2（单 1 验收）、§7（单 1 范围，原拟名 `T-20261120-preflight-hooks-tickets`）与附录 A.2 #4、A.3 #3；
  - [`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md) 坑 6 与 §7.2、§7.3 第一层；
  - [`agent_collaboration.md`](../rules/agent_collaboration.md) §1～§6（重点注意 `2ecbcd44` 新登记的现行 Agent 标识表与 `lark-webhook` 说明）；
  - [`compiler/tools/impact_scan.ts`](../../compiler/tools/impact_scan.ts) 文件头用法说明与 [`docs/tests/patch_census.py`](../tests/patch_census.py) 文件头用法说明。
- **结构设计卡：** 不适用（纯工具脚本，不触碰编译器源码与语言规范）。
- **停点：** 无第 0 步停点。遇到设计文档未覆盖的分歧先停下报告。

---

## 要做什么

按 [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) §3 落地编排系统第一层地基（零新增第三方 npm 依赖，全部使用 Node `v26` 原生 API 与现有 Python3）：

### 1. 提交前与验收前查漏脚本：`compiler/tools/preflight.ts`

支持在仓库根目录或 `compiler/` 目录下运行：

```bash
node compiler/tools/preflight.ts --task <TaskID> [--base <ref>] [--predict <path>] [--skip-impact] [--skip-census] [--json <out>]
```

- 默认 `--base develop`。开始检查前，若当前工作树存在已追踪文件的未提交改动（`git status --porcelain` 中除允许忽略项外非空），直接报红提示先提交，确保测的是**提交态**。
- 依次执行以下 **8 项确定性检查**（第 1～5、7 项任一失败返回退出码 **`1`**；第 6 项发现预测清单之外的变化返回**专用退出码 `2`**；第 8 项为实测指标输出，工具自身执行失败才判 `1`）：

| # | 检查项 | 具体实现口径与边界要求 |
| :-: | :--- | :--- |
| **1** | **四大真值源零漂移** | 依次运行 `grammar-check`、`diag-check`、`attr-check`、`builtin-check`；任一非 0 即失败并打印对应 `*-sync` 修复命令。 |
| **2** | **三件套闭环核对** | 检查 `<base>..HEAD` 的提交差异：① 必须存在非空的 `docs/log/tasks/<TaskID>.md`；② `docs/handoff/<TaskID>.md` 存在且含非空的 `## 完成情况汇总` 节；③ 若交接单标题或正文中点名了需更新状态的台账编号（`D\d+`），核对 `docs/tests/2026-11-06_r15_deferred_issues.md` 在 `<base>..HEAD` 有改动，或任务日志中显式写明 `无需更新台账`（纯工具单无 `D\d+` 时自动豁免 ③）。 |
| **3** | **工作区洁净与防越界** | 检查 `<base>..HEAD` 改动文件列表与新增行：① 禁止包含 `jenny.code-workspace`、`.orchestrator/`、只读归档目录 `docs/design/archive/`、`library/archive/`；② 扫描新增文本行是否含明显私钥/Secret（如 `BEGIN .* PRIVATE KEY`、`JENNY_LARK_SECRET=` 明文赋值等）。**注意：按用户 2026-11-20 裁定（`2ecbcd44`），Lark Webhook 地址由 IP 白名单保护并登记在 `agent_collaboration.md`，本项不拦截 Lark Webhook URL。** |
| **4** | **`TEMP(` 临时措施登记** | 扫描 `<base>..HEAD` 新增代码行中的 `TEMP(` 标记：① 若出现 `TEMP(D\d+)` 直接报错提示必须编 `T` 号；② 若出现 `TEMP(T\d+)`，校验该 `T\d+` 已登记在 `docs/tests/2026-11-06_r15_deferred_issues.md` 的「临时措施」表中。 |
| **5** | **提交标记格式校验** | 检查 `<base>..HEAD` 的全部非 Merge 提交（跳过 `Author` / 显式标记为 `human` 的手动提交）：① 标题首行以 `[<AgentID>] ` 开头，且 `<AgentID>` 动态解析自 [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §1 现行表格第 1 列（排除 `human`；新提交只认现行新标识，不认已退役旧标识）；② 尾标同时含匹配的 `Agent: <AgentID>` 与 `Task: <TaskID>`。 |
| **6** | **`impact_scan` 预测比对** | 未传 `--skip-impact` 时：若传了 `--predict <path>`，或在 `docs/log/tasks/<TaskID>.md` 中找到 ```` ```json impact-predict ```` 代码块，则用 `git archive` 将 `<base>` 与 `HEAD` 导出到临时目录（`try ... finally` 确保清理），运行 `node compiler/tools/impact_scan.ts <baseDir> <headDir> --report-only --json <tmpJson>`（**注意参数顺序：前者 `<基准树根>`，后者 `<当前树根>`**）。比对 `{ expected_new_reject, expected_new_accept, expected_other_change }`（默认均为空数组）：若出现预测清单之外的任何文件变化，打印逐文件差异并返回**退出码 `2`**。（若既无 `--predict` 又无 `impact-predict` 代码块，且 `<base>..HEAD` 未触碰 `compiler/src/`、`library/`、`docs/design/specs/`，可跳过 `impact_scan` 并打印说明；触碰了上述目录却未提供预测清单则默认按全空预测清单比对。） |
| **7** | **R15 台账状态列只追加** | 若 `<base>..HEAD` 修改了 `docs/tests/2026-11-06_r15_deferred_issues.md`：逐行解析 `<base>` 与 `HEAD` 共有的 `\| **D\d+** \|` 与 `\| **T\d+** \|` 行（**必须正确处理单元格内的转义竖线 `\\|`，不可简单 `split("\|")`**）。取最后一列（状态列），将两边文本去掉 Markdown 粗体符号 `**` 并压缩多余空白后比对：要求 `<base>` 原状态文本作为前缀完整保留在 `HEAD` 状态列中（允许把旧状态的粗体移到新追加的末尾状态，但严禁删改既有历史事件、提交号或报告链接）。违者报出具体 `Dxxx`/`Txx` 行号并返回退出码 `1`。 |
| **8** | **`patch_census` 自动实跑** | 未传 `--skip-census` 且 `<base>..HEAD` 触碰了 `compiler/` 时：复用（或按需导出）`<baseDir>` 与 `<headDir>`，运行 `python3 docs/tests/patch_census.py <headDir>/compiler <baseDir>/compiler`（**特别注意参数顺序与 `impact_scan` 相反：第一个参数是 `<当前树>/compiler`，第二个参数是 `<基准树>/compiler`！**），将实测输出原样打印到终端与可选 `--json` 报告中。 |

- **非阻断一致性提示（附录 A.2 #4）**：若仓库中存在 `docs/orchestrator/batches/*/plan.md`，顺带调用 `tickets.ts` 的一致性检查函数；发现不一致时打印 `[WARN]` 提示，**不改变退出码**。

### 2. 仓库内 Git 钩子：`tools/githooks/pre-commit` 与 `tools/githooks/commit-msg`

- 两个脚本均赋予可执行权限（`100755`），使用 `#!/usr/bin/env bash`（内部可调 `node` 脚本复用 `preflight.ts` 的公共检查函数，避免同一套规则写两遍！）。**不要在本单脚本中偷偷改写全局或主工作区的 `.git/config`**，在文件头与日志写明启用命令：`git config core.hooksPath tools/githooks`。
- **`pre-commit`**（目标常规耗时 < 3 秒）：
  - 支持 `JENNY_SKIP_HOOKS=1` 应急跳过（打印一行显式跳过提示）；
  - 拦截暂存区（`git diff --cached --name-only`）中的 `jenny.code-workspace`、`.orchestrator/`、`docs/design/archive/`、`library/archive/` 及暂存新增行中的私钥/Secret（不拦 Lark Webhook）；
  - 若暂存文件触及 `docs/design/specs/`、`library/builtin/`、`compiler/src/` 或 `compiler/tests/spec_corpus/`，依次跑四项 `*-check`，漂移即拒提交。
- **`commit-msg`**：
  - `JENNY_HUMAN_COMMIT=1` 或 `Merge ` 开头的合并提交直接放行；
  - 其余提交校验首行 `[<现行已登记Agent>] ` 前缀（动态读取 `docs/rules/agent_collaboration.md`）及匹配的 `Agent: <AgentID>`、`Task: T-...` 尾标，不合规拒绝提交并打印标准格式示例。

### 3. 任务状态总览工具：`compiler/tools/tickets.ts`

```bash
node compiler/tools/tickets.ts [status] [--active-only] [--json]
```

- 扫描 `docs/handoff/T-*.md`、本地 git 分支（含 `orch/*`）与 `.orchestrator/locks/`（若存在），**100% 向下兼容现有全部交接单（禁止批量回填改写历史交接单）**。
- 解析每份交接单的标题、`- **来自 / 交给：**`、文末 `## 完成情况汇总` 与 `## 验收结论` / `## 复核结论`（按文件中最后出现的结论节为准），归类为：`待指派` / `实施中` / `待验收` / `退回返工` / `已验收待合入` / `已验收/已关闭` / `暂停`，打印清晰对齐的状态表（任务 ID、执行方、关联分支、当前状态、下一步该谁）。
- 若存在 `docs/orchestrator/batches/*/plan.md`，检查其中记录的任务状态与权威来源（交接单 / R15 台账 / git 分支合入情况）是否一致；不一致时打印 `[WARN]` 提示并退出码仍为 **`0`**（只提示、不拦截）。

### 4. 自动化造错单测：`compiler/tests/tools/preflight_hooks_tickets_test.ts`

写一个自包含测试脚本（在 `os.tmpdir()` 下建临时迷你仓库或基于导出副本构造测试场景，跑完自动清理），逐项断言以下用例全部通过：
1. **真值源漂移拦截**：在副本上微调受控文件制造 `*-check` 漂移 → `preflight` 与 `pre-commit` 均以退出码 `1` 拦截；
2. **三件套缺失拦截**：缺任务日志、缺 `## 完成情况汇总`、或交接单点名 `Dxxx` 却未改台账且未注明 → 退出码 `1`；
3. **越界文件拦截与 Webhook 放行**：提交含 `jenny.code-workspace` 或 `docs/design/archive/foo.md` → 拦截（`1`）；包含 `agent_collaboration.md` 同款 Lark Webhook URL → **放行**；
4. **`TEMP(` 拦截**：新增 `// TEMP(T999)`（未登记）或 `// TEMP(D209)` → 拦截（`1`）；新增已登记 `TEMP(T12)` → 放行；
5. **提交标记拦截**：用退役旧名 `[antigravity-noen]`、未登记名 `[foo-agent]`、或缺 `Task:` 尾标 → `preflight` 与 `commit-msg` 均拦截（`1`）；`JENNY_HUMAN_COMMIT=1` 时 `commit-msg` 放行；用现行 `[agy-code]` + 完整尾标 → 放行；
6. **`impact_scan` 预测对比与退出码 `2`**：构造一处不在 `impact-predict` 清单内的诊断变化 → `preflight` 精确返回**退出码 `2`**；加入预测清单后 → 返回 `0`；
7. **台账状态列只追加检查**：在台账既有 `Dxxx` 行把原状态改写/删减 → 拦截（`1`）；把原状态去掉 `**` 后保留原样并在末尾追加 ` → **已修，待独立验收**` → **放行**（含带转义竖线 `\|` 的行，如 `D205`/`D213`/`D225`）；
8. **`patch_census` 双目录实跑**：验证 `preflight` 对改动 `compiler/` 的提交能正确输出 7 列数字（非因参数传错导致异常或假 0）；
9. **`tickets.ts` 全仓实扫与 `plan.md` 偏差提示**：对真实仓库 `docs/handoff/` 全量扫描零异常退出 `0`；在临时目录造一份状态滞后的 `plan.md`，验证打印 `[WARN]` 且退出码仍为 `0`。

---

## 不做什么

- **不实现编排器本体**（`orchestrator.ts`、`plan_sync.ts`、`notifier_lark.ts` 归单 2）。
- **不改任何编译器业务源码**（`compiler/src/`）、`library/`、现行规范卷、语料与生成物。
- **不把本单测试塞进 `compiler/tools/regress.ts`**（保持现行 `regress` 40 项不变、不给每次回归增加额外耗时）。
- **不批量修改历史交接单**，也不改写主工作区或全局 git 配置。

---

## 完成标准

1. **自测全绿**：`node compiler/tests/tools/preflight_hooks_tickets_test.ts` 覆盖上述 9 组正反例且全部通过。
2. **用 `preflight.ts` 自举检查本单自身**：在本工作树提交完成后，直接运行：
   ```bash
   node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop
   ```
   退出码必须为 **`0`**，真实输出写进任务日志。
3. **真实仓库 `tickets.ts` 实跑**：运行 `node compiler/tools/tickets.ts status --active-only`，输出格式清晰、无解析报错，摘要写进任务日志。
4. **门禁（按[实施 SOP](../rules/implementation_sop.md) §5 分档）**：
   - `cd compiler && node tools/regress.ts` 全绿（**40 / 40**）且 `node tools/regress.ts --catalog` 一致（**不要求跑 `--full` 或 `--with-cli`**）；
   - `cd compiler && npm run typecheck` 零错误（确保新增 `.ts` 工具严格通过 `tsc --noEmit` 与 `erasableSyntaxOnly`）；
   - `cd compiler && node tools/docs_links.ts` 本单新增文档断链为 **0**。

---

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261121-preflight-hooks-tickets.md`，在本文档末尾追加 `## 完成情况汇总`（日志中注明本单为纯工具单，无需更新 R15 台账）。
2. 提交带 `[<现行 Agent 标识>]`（如 `[agy-code]` 或 `[claude-code]`）前缀和 `Agent:`、`Task: T-20261121-preflight-hooks-tickets` 标记，**不推送**。
3. 状态只写到 `🔎 自检通过，待独立验收`。日志与交接汇总都提交完并通过 `preflight.ts` 自举检查后再报完成。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-21
- **结果：** `preflight.ts`（8 项检查，预测外退出码 2）、`tools/githooks/pre-commit` 与 `commit-msg`（`100755`，壳脚本复用 preflight 的同一套规则）、`tickets.ts`（七类状态表 + plan.md 一致性只提示）、九组造错单测都已落地；零新增第三方依赖，没有碰编译器源码、规范、台账与任何 git 配置。
- **提交：** `649a22bf`（工具 + 单测）、`7add1736`（日志、汇总、误报修复）、以及最后一个只回填数字的文档提交；不推送。
- **验证：** 提交态实测：造错单测 78 条断言全过；`npm run typecheck` 零错误；`regress` 40 / 40、`--catalog` 309 / 309；`docs_links` 本单新增断链 0；自举 `node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop` 退出码 0（真实输出在任务日志）；`tickets.ts status --active-only` 退出 0，106 张交接单无解析报错。
- **没做 / 遗留：** 没改协作规范 §3“提交钩子已移除”那一段（设计放在单 2 同批）、没改 `.gitignore`（`.orchestrator/` 归单 2）；`tickets.ts` 对历史单有已知误差（20 张汇总在末、无合入记录的显示待验收），详见任务日志。自行定的 10 条口径（merge-base 基准、台账被删行也拦、预测按类别匹配、新增 `--impact-filter` 与 `--base` 等）写在任务日志“做了什么”，请验收线核对。钩子需要用户自己执行 `git config core.hooksPath tools/githooks` 才生效。
- **下一步：** 交 `claude-acceptance` 或 `agy-acceptance` 独立验收（设计 §6.2 第 1 条：导出副本上逐项造错，核对 8/8 精确拦截与 `tickets.ts` 对 plan.md 偏差只提示不拦截）。
- **任务日志：** [`T-20261121-preflight-hooks-tickets`](../log/tasks/T-20261121-preflight-hooks-tickets.md)

---

## 验收结论

- **结论：** 退回返工（同分支小返工）
- **Agent 和时间：** agy-acceptance，2026-11-21
- **依据：** [独立验收报告](../tests/2026-11-21_preflight_hooks_tickets_acceptance.md)，验收对象 `bbdd1bfc`。
  - 主体质量扎实：`regress --full` 40 / 40（含 `E16x` 1773×5 差异 0）、`--catalog` 309 / 309、`typecheck` 零错、自举 `preflight` 退出码 `0`、git 仓内单测 78 / 78 全过、3 组撤回变异全部捕获；任务日志中的 10 条自定口径全部核准。
  - 独立留出探针与纯导出副本实测发现 3 项必改问题：① 尾标与 `Co-Authored-By:` 之间隔空行时（`claude` CLI 真实提交形态），`preflight.ts` 误报缺尾标，`tickets.ts` 在 `develop` 上漏扫 349 个提交 / 43 个任务（导致 19 张已合入历史单被误判为 `待验收`）；② `preflight.ts` 用 `--untracked-files=no` 漏放未追踪新源文件（`H01`），且第 3 项只扫净 diff 漏放中间提交曾引入又删除的密钥/禁入文件（`H02`）；③ `preflight_hooks_tickets_test.ts` 在无 `.git` 的 `git archive` 导出目录中直接退出 `1`（`不在 git 仓库里`）。

## 返工（agy-acceptance，2026-11-21）

仍在独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/preflight-hooks-tickets`（分支 `preflight-hooks-tickets`）上做，按[验收报告](../tests/2026-11-21_preflight_hooks_tickets_acceptance.md) §3 落实 3 项必改（§4 非阻塞小意见可顺手一并处理）：

1. **多段尾标空行兼容**：修 `preflight.ts` `parseTrailers`（向上连续吸收纯尾标段落）与 `tickets.ts` `scanLog`（改为扫描提交消息行首 `Task:` 或复用多段尾标解析，找回 43 个被漏扫的已合入任务），加单测断言并刷新日志中 `tickets.ts` 的统计数字。
2. **未追踪文件与中间提交扫描**：`preflight.ts` 去掉 `--untracked-files=no`；第 3 项对 `mb..HEAD` 各非合并提交的路径与新增行一并扫禁入文件与疑似密钥；补 `H01`、`H02` 单测断言。
3. **纯导出目录可跑单测**：`preflight_hooks_tickets_test.ts` 在无 `.git` 的 `git archive` 导出目录中回退文件系统遍历，确保裸跑退出码为 `0`（并在真实验收姿态——`git archive HEAD` 临时目录中实测验证一次）。
4. 完成后更新任务日志，在本交接单末尾追加 `## 完成情况汇总（返工）`，重跑自举 `node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop` 确认退出码 `0` 后提交（不推送）。


---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-21
- **结果：** 验收报告 §3 的 3 项必改与 §4 的小意见全部做完，修复都是根本解决，无补丁：
  1. **尾标隔空行：** `preflight.ts` 的 `parseTrailers` 从文末向上连续吸收纯尾标段落（首段不算，遇正文段停）；`tickets.ts` 的 `scanLog` 改读完整提交信息的行首 `Task:`，不再用 `%(trailers)`，补回被漏扫的已合入任务（19 张历史单不再误判为待验收）。
  2. **未追踪文件与中间提交：** 去掉 `--untracked-files=no`，没被忽略的未追踪文件报错；第 3 项新增 `scanHistory`，逐个非合并提交扫禁入路径与新增行，报错带短 SHA。
  3. **纯导出目录单测：** 单测按脚本位置定位源码树，无 `.git` 时遍历文件系统，案例 9 在无 `.git` 时扫临时仓库基线；在 `git archive HEAD` 解压的无 `.git` 目录裸跑，退出码 `0`。
  4. **小意见：** 第 2 项认返工汇总，最后汇总之后出现退回 / 返工节而没有新汇总判失败（本单交接单在追加本节前按此规则会失败）。
- **提交：** `5f5ba243`（返工代码与单测）、以及随后只改文档的提交（日志、本节、返工后实测输出）；不推送。
- **验证（提交态实测）：** 造错单测 95 条断言全过（从 78 条增加 17 条：小单测 4 + 第 10 组 13，覆盖 H01、H02、H03 与返工汇总），工作树与无 `.git` 导出目录两种姿态都退出 `0`；4 处撤回变异各自精准变红；`npm run typecheck` 零错误；`regress` 40 / 40、`--catalog` 309 / 309；`docs_links` 本单新增断链 0；自举 `node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop` 退出码 `0`，真实输出与 `tickets.ts` 返工后的实测数字都在任务日志“返工”一节。
- **没做 / 遗留：** 与首轮相同——协作规范 §3 钩子段落与 `.gitignore` 的 `.orchestrator/` 留给单 2；`tickets.ts` 不识别 `## 返工完成情况汇总` 一类变体标题（本单用标准标题）。验收报告 §4 的口径核对结论“10 条全部认可”已固化。
- **下一步：** 交 `agy-acceptance` 复核（在导出副本上复跑 H01～H03 与纯导出目录单测）。
- **任务日志：** [`T-20261121-preflight-hooks-tickets`](../log/tasks/T-20261121-preflight-hooks-tickets.md)（“返工”一节）


---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-11-21
- **依据：** [独立验收报告](../tests/2026-11-21_preflight_hooks_tickets_acceptance.md) §5，复核对象 `25c34224`。
  - 3 项必改与 1 条小意见全部根本解决闭环，无临时补丁。
  - 纯 `git archive` 无 `.git` 导出副本裸跑单测 **95 / 95 全过（退出码 `0`）**；`regress --full --with-cli` **40 / 40 全绿**（含 `E16x` 1773×6 遍零差异）；`--catalog` **309 / 309**；`typecheck` 零错；`docs_links` 本单新增断链 **0**；自举 `preflight.ts` 退出码 **`0`**；新增留出探针 `H08`～`H11` 全部通过；4 组返工撤回变异（`M4`～`M7`）全部精准变红捕获；与最新 `develop`（`2c5f9172`）预演合并零冲突。
- 可以合回 `develop`（合入后如在本机启用仓库钩子，执行一次 `git config core.hooksPath tools/githooks`），随后可派发单 2（编排器 V1）。
