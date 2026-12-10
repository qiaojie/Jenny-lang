# 验收报告：T-20261205-tools-ledger-relink-and-accept-todo（台账状态列链接路径放行、验收线精准勾选 `todo.md` 与 `orch_std_1_schema` 基线修复）

- **验收方**：`agy-acceptance`（独立验收，手动工具单；交接单原注 `claude-acceptance`，本次由用户显式指派新会话执行独立验收）
- **日期**：2026-12-05
- **验收对象**：分支 `T-20261205-tools-ledger-relink-and-accept-todo`，待验提交 `16128d45`（相对起点 `develop` `b576b511` 共 3 笔：`8db180c9` 实现、`08a04b8b` 任务日志、`16128d45` 交接单与完成情况汇总；改动 9 个文件）
- **交接单**：[`docs/handoff/T-20261205-tools-ledger-relink-and-accept-todo.md`](../handoff/T-20261205-tools-ledger-relink-and-accept-todo.md)；任务日志：[`docs/log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md`](../log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md)
- **结论**：**退回返工**（`REWORK`）。核心主路径（台账相对链接路径归一化、常规验收分支精准勾选 `docs/plan/todo.md`、`orch_std_1_schema_test.ts` 动态 `AF` 号修复）已按单一真值源落地且经真实 `preflight.ts` / `pre-commit` 钩子验证有效；但独立验收的留出探针与撤回变异检出 **2 项必改阻断项**（`R1`：`promptStdAccepting` 指导标准库验收线修改 `docs/plan/todo.md`，却漏放开同一文件 `accept_rules.ts` 的 `checkStdFactoryTaskScope` FC-5 白名单，返工或合入冲突重验时触发硬红线卡死；`R2`：撤回变异 `M2` 逃逸——`preflight_hooks_tickets_test.ts` 外链用例写成裸 URL `https://example.com/a` 而非 Markdown 链接 `[...](https://...)`，未锁住外链/纯锚点保护分支）与 **2 项顺带小修**（`R3`：`normalizeMarkdownLinkPaths` 漏排协议相对 URL `//...`；`R4`：`todoCheckOnlyViolation` 贪心匹配在前缀包含条目反序勾选时误拒）。4 项均在本次小工具单职责内、合计约 15 行改动，建议一次性修齐后复验。

## 1. 门禁与单测实测（临时共享克隆，提交 `16128d45`）

在 `git clone --shared -b T-20261205-tools-ledger-relink-and-accept-todo` 临时共享克隆（设 `develop` @ `b576b511` 与 `core.hooksPath=tools/githooks`）中复跑以下全部门禁与 `tools/tests/*_test.ts`，测完已删除临时克隆。

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| `preflight` | `node tools/preflight.ts --task T-20261205-tools-ledger-relink-and-accept-todo --base develop` | **退出码 0**：1～5 项 PASS（提示本机未安装 `compiler/node_modules/typescript`，跳过 `tools` 类型检查），6～9 项 SKIP；总耗时 34.6s |
| `docs_audit` | `node compiler/tools/docs_audit.ts --all` | **退出码 0**：`AGENTS.md` 5.4 KB、`MEMORY.md` 37.2 KB（§1 4.3 KB），核心文档失效链接 **0 个**（229 个文件） |
| 改动范围核对 | `git diff --name-only b576b511..16128d45` | 9 个文件全在 `tools/` 与 `docs/{rules,handoff,log}`；`compiler/`、`library/`、`docs/design/specs/`、`docs/design/archive/`、`docs/ledger/`、`formal/` 均为空 |
| `orch_std_1_schema_test` | `node tools/tests/orch_std_1_schema_test.ts` | **通过：49 / 0**（退出码 0；原基线 2 败已修复） |
| `tickets_parse_test` | `node tools/tests/tickets_parse_test.ts` | **通过：17 / 0**（退出码 0） |
| `ledger_seq_test` | `node tools/tests/ledger_seq_test.ts` | **通过：14 / 0**（退出码 0） |
| `context_packer_test` | `node tools/tests/context_packer_test.ts` | **通过：64 / 0**（退出码 0） |
| `orch_std_2b_loop_test` | `node tools/tests/orch_std_2b_loop_test.ts` | **通过：77 / 0**（退出码 0） |
| `orchestrator_std_factory_test` | `node tools/tests/orchestrator_std_factory_test.ts` | **通过：13 / 0**（退出码 0） |
| `preflight_hooks_tickets_test` | `JENNY_PHT_ONLY=u`（纯单元含台账链接 6 条）与 `JENNY_PHT_ONLY=1` | `u` 组 **25 / 0 通过**（54s）；`1` 组 **3 / 0 通过**（74s）；全量跑时其余依赖 POSIX `git archive \| tar` / `commit-msg` bash 的用例在 Windows 宿主下报环境失败（见“流程摩擦”） |
| `orchestrator_v1_1_test` | `node tools/tests/orchestrator_v1_1_test.ts` | 第 `[8]` 组（`accept_rules` + `todo.md` 单元、真实 `pre-commit` 钩子、提示词 `ACCEPT_WRITE_RULES` 一致性）**全部 `ok`（0 失败）**；其余依赖 `/bin/bash` 与 Linux `tar` 的模拟用例在 Windows 宿主下受限 |
| `orchestrator_v1_test` / `formal_check_test` | 逐文件运行 | Windows 宿主下受 `/bin/bash`、`chmod +x`、`fakelake` shell 桩限制报环境失败，与本单改动路径无关 |
| `tools` 类型检查 | 检查 `compiler/node_modules/typescript` 与 `tools/node_modules/typescript` | **未跑（环境未安装 `typescript`）**：本机两处 `node_modules` 均不存在且全局无 `tsc`，与实施日志说明一致 |
| 全量编译器回归 `regress --full` | — | **跳过**：本单为纯 `tools/` 与 `docs/rules/` 工具单，`compiler/`、`library/`、`docs/design/specs/`、`formal/` 零改动 |

**实施方自报数字核对**：日志所报 `orch_std_1_schema_test` 49/0、`tickets_parse` 17/0、`ledger_seq` 14/0、`context_packer` 64/0、`orch_std_2b_loop` 77/0、`orchestrator_std_factory` 13/0、`preflight.ts` 与 `docs_audit.ts --all` 退出码 0 全部复现一致。

## 2. 交接单要点逐项核对

| 要点 | 实测 | 结论 |
| :--- | :--- | :-: |
| `ledger_rules.ts` 单一真值源仅归一化相对 Markdown 链接路径、保留显示文字与 `#锚点`，供第 7 项、`pre-commit`、`accept_rules.ts` 共用 | 代码已改在唯一入口 `normStatus` → `normalizeMarkdownLinkPaths`；全仓 `docs/ledger/*.md` 35 处 `../design/specs/` 模拟重定位 0 报错（`H11`）；真实 `preflight.ts` 第 7 项 `E01`/`E02a`/`E02b` 全按预期。**但**存在两处漏洞：① 协议相对 URL `//...` 漏排（`H08`）；② 外链单测写成了裸 URL 导致撤回变异 `M2` 逃逸（`R2`） | ⚠️ |
| `accept_rules.ts` / `prompts.ts` / `acceptance_sop.md` 新增 `todo` 规则（仅限 `docs/plan/todo.md`）并由唯一规则生成提示词 | 常规验收线 + `pre-commit` + `inspectAcceptance` 单一真值源全打通（`E03a`–`E05` 全通过）。**但**本次主动修改 `promptStdAccepting` 指导 `std_factory` 验收线勾选 `docs/plan/todo.md`，却漏放开同一文件 `accept_rules.ts` 的 `checkStdFactoryTaskScope`（`H21` 实测触发 FC-5 硬红线，`R1`）；另 `todoCheckOnlyViolation` 存在前缀包含反序误拒（`H18`，`R4`） | ❌ |
| `orch_std_1_schema_test.ts` 修复基线 2 败（动态 `AF<afMax+1>`） | 49/0 全绿，撤回变异 `M4` 精准变红 | ✅ |
| 不触碰 `compiler/`、`library/`、`docs/design/specs/`、`docs/design/archive/`、`docs/ledger/`、`formal/`；不放开其他 `docs/plan/*.md` | `git diff` 严格为空；`H17`/`E05` 实测修改 `docs/plan/archive/s2_closure_execution_plan.md` 与 `docs/plan/other.md` 均被拒绝 | ✅ |

## 3. 修法性质独立判定

| 改动 | 实施方说法 | 验收判定 | 依据 |
| :--- | :--- | :-: | :--- |
| `normalizeMarkdownLinkPaths` 嵌入 `tools/lib/ledger_rules.ts` 的 `normStatus` | 根本解决（单一真值源） | **根本（需补 1 处正则边界与单测锁）** | `preflight.ts` 第 7 项、`pre-commit`、`accept_rules.ts` 共用同一函数，无平行规则；但正则漏排 `//` 协议相对 URL（`R3`）且外链单测为空心锁（`R2`） |
| `ACCEPT_WRITE_RULES` 新增 `todo` 规则 + `todoCheckOnlyViolation` + `prompts.ts` / `acceptance_sop.md` | 根本解决（单一真值源） | **未闭环（缺 `checkStdFactoryTaskScope` 同步）** | 常规验收路径干净且单一真值源一致，但同文件 `checkStdFactoryTaskScope` 未同步放行 `docs/plan/todo.md`，与同批修改的 `promptStdAccepting` 自相矛盾（`R1`）；贪心匹配需按前缀长度降序防误拒（`R4`） |
| `orch_std_1_schema_test.ts` 动态推导 `AF${afMax + 1}` | 根本解决 | **根本** | 不再假设 `ai_friction.md` 为空表，随后续 `AF2`/`AF3` 递增仍持续有效；`M4` 精准变红 |

未见新增 `TEMP(...)` 临时标记（`preflight` 第 4 项 PASS）。

## 4. 留出边界探针与真实入口验证

所有探针均在临时共享克隆中运行（单元探针 `H01`–`H21` + 真实 CLI / `git commit` 钩子端到端探针 `E01`–`E05`），测完已删除临时克隆。

### 4.1 单元与集成边界探针（`H01`–`H21`）

| 编号 | 场景 | 期望 | 实测 | 结论 |
| :--- | :--- | :-: | :--- | :-: |
| H01 | 表格台账多相对链接 + 中文锚点同时改路径 + 末尾追加 | 放行 | 0 违规 | ✅ |
| H02 | 跨台账归档移动（`compiler.md` → `archive/compiler_closed.md`）+ 相对路径层级加深（`../` → `../../`） | 放行 | 0 违规，记 1 条移动 | ✅ |
| H03 | 加粗链接文字 `[**P-37**](../a.md#s1)` 改相对路径 | 放行 | 0 违规 | ✅ |
| H04 | 改路径同时删掉 `#锚点` | 拦截 | 1 违规（基准保留 `<PATH>#sec1`，HEAD 为 `<PATH>`） | ✅ |
| H05 | 纯 `#锚点`（`[§1](#sec1)`）改为相对路径加锚点（`[§1](../a.md#sec1)`） | 拦截 | 1 违规 | ✅ |
| H06 | 相对路径改为 `https://` 外链 | 拦截 | 1 违规 | ✅ |
| H07 | 大写协议 `HTTPS://` 外链改动 | 拦截 | 1 违规 | ✅ |
| **H08** | **协议相对 URL（`//evil.example/x`）替换相对路径 `../a.md`** | **拦截** | **0 违规（被误归一化为 `<PATH>` 放行）** | ❌（`R3`） |
| H09 | 图片链接 `![图1](../a.png)` 改路径 | 拦截 | 1 违规（`(?<!!)` 生效） | ✅ |
| H10 | 链接文字内含嵌套方括号（如文字 `a[0]` 接目标 `../a.md`）改路径 | 边界观察 | 1 违规（正则 `[^\]\n]+` 保守拒绝，见“需留意事项”） | ℹ️ |
| H11 | 全仓现存 `docs/ledger/*.md` 模拟 `Spec-Clean-Cutover` 批量重定位（实测 35 处 `../design/specs/` 链接） | 0 报错 | **35 处全过，0 报错** | ✅ |
| H12 | `todo.md` 缩进子项勾选 + 既有 `- [x]` 末尾补注 + 新增缩进 `- [ ]` | 放行 | `null`（通过） | ✅ |
| H13 | `todo.md` 改缩进（`  - [ ]` → `- [x]`）同时勾选 | 拦截 | 拒绝（点名原行） | ✅ |
| H14 | `todo.md` 未勾选仅在 `- [ ]` 末尾加文字 | 拦截 | 拒绝 | ✅ |
| H15 | `todo.md` 大写 `- [X]` 勾选 | 拦截 | 拒绝 | ✅ |
| H16 | `todo.md` 新增空行 / 普通文本行 / 空正文 `- [ ] ` | 均拦截 | 3 种均拒绝 | ✅ |
| H17 | `docs/plan/other.md` 修改 / 新建 `docs/plan/todo.md` | 均拦截 | 均拒绝 | ✅ |
| **H18** | **`todo.md` 前缀包含歧义：同时勾选 `- [ ] 切片甲` 与 `- [ ] 切片甲（补充）` 且在 `added` 中反序出现** | **放行** | **误拒（`切片甲` 贪心抢占了 `- [x] 切片甲（补充） ✅`，导致后一条匹配失败）** | ❌（`R4`） |
| H19 | `todo.md` 不同分组间对调两行未改字符的待办（multiset 模型边界） | 边界观察 | `null`（不检行序，与 `proposalStatusOnlyViolation` 同构，见“需留意事项”） | ℹ️ |
| H20 | `todo.md` CRLF 换行下仅勾选待办行 | 放行 | `null`（通过） | ✅ |
| **H21** | **`std_factory` FC-5 `checkStdFactoryTaskScope` 检查含 `docs/plan/todo.md` 的改动列表** | **放行（与 `promptStdAccepting` 一致）** | **拦截：`docs/plan/todo.md：FC-5 拦截——不在 std_factory 任务允许改动范围内`** | ❌（`R1`） |

### 4.2 真实入口端到端探针（`E01`–`E05`，5 / 5 符合预期）

| 编号 | 真实入口与场景 | 期望 | 实测 |
| :--- | :--- | :-: | :--- |
| E01 | 真实 CLI `node tools/preflight.ts --task ... --base develop`：`docs/ledger/builtin_gaps.md` `BG1` 状态轨迹仅改相对链接路径（保留中文 `#附录-d用户拍板结论2026-12-02`） | 退出码 0，第 7 项 PASS | **PASS**（`[PASS] 7 台账状态列只追加 · 0.6s`，整体通过） |
| E02a | 同上入口：`BG1` 状态轨迹改链接显示文字（`附录 D` → `附录 E`） | 非 0，第 7 项 FAIL | **拦截**（`[FAIL] 7 台账状态列只追加`，点名 `BG1` 第 26 行） |
| E02b | 同上入口：`BG1` 状态轨迹改中文 `#锚点` | 非 0，第 7 项 FAIL | **拦截**（`[FAIL] 7 台账状态列只追加`，点名 `BG1` 第 26 行） |
| E03a/b | 真实验收分支 `orch/T-20261205-probe-acc`（`jenny-acceptance.json` + `tools/githooks/pre-commit`）：真实 `git commit` 勾选 `docs/plan/todo.md` `Step A` 待办行并追加结论 | 放行并提交成功 | **放行**（`--hook pre-commit` 与真实 `git commit` 均退出码 0） |
| E04 | 同上真实 `git commit`：修改 `docs/plan/todo.md` 顶部 `> **最后更新：**` 行 | `pre-commit` 拒绝 | **拒绝**（`todo.md 越界：不得改动或删除非待办行`） |
| E05 | 同上真实 `git commit`：修改 `docs/plan/archive/s2_closure_execution_plan.md` | `pre-commit` 拒绝 | **拒绝**（`不在验收线可写范围内`） |

## 5. 撤回变异测试（4 刀，临时克隆内执行，每刀测完还原）

| 刀 | 撤回内容 | 测试入口 | 实测结果 | 判定 |
| :-: | :--- | :--- | :--- | :-: |
| M1 | 撤回 `tools/lib/ledger_rules.ts` `normStatus` 对 `normalizeMarkdownLinkPaths` 的调用 | `JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts` | 退出码 1，精准 2 条断言变红（表格台账与卡片台账仅改相对链接路径用例） | ✅ 精准变红 |
| **M2** | **删掉 `tools/lib/ledger_rules.ts:204` 外链与纯锚点保护整行 `if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(url)) return full;`** | **`JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts`** | **退出码 0，25 / 25 全部通过（0 失败，变异完全逃逸！）** | ❌ **空心锁（`R2`）** |
| M3 | 撤回 `tools/orchestrator/accept_rules.ts` `todoCheckOnlyViolation` 对 `am[2] !== "x"` 的拦截（允许 `- [x]` 改回 `- [ ]`） | `checkAcceptanceChange` 反勾 `- [x]` → `- [ ]` 断言 | 退出码 1，反勾用例精准变红 | ✅ 精准变红 |
| M4 | 撤回 `tools/tests/orch_std_1_schema_test.ts` 动态 `AF${afMax + 1}`（改回硬编码 `AF1`） | `node tools/tests/orch_std_1_schema_test.ts` | 退出码 1，精准 1 条变红（`模拟追加 AF1 通过 checkLedgerStructure...`） | ✅ 精准变红 |

**`M2` 逃逸根因**：[`tools/tests/preflight_hooks_tickets_test.ts`](../../tools/tests/preflight_hooks_tickets_test.ts#L352-L356) 中的 `linkCardBase` 写成了**裸 URL** `https://example.com/a`，根本不是 Markdown 链接 `[外链](https://example.com/a)`，因此从未进入 `normalizeMarkdownLinkPaths` 的 `[text](url)` 正则；同时也没有测纯 `#锚点`（`[§1](#a)` → `[§1](../x.md#a)`）和相对路径改外链（`[x](../a.md)` → `[x](https://evil.example/a)`）。

## 6. 返工清单（需全部修齐后提交复验）

### 必改项（阻断验收）

1. **`R1`（`std_factory` FC-5 与 `promptStdAccepting` 闭环冲突，`H21`）**：
   - **问题**：本次在 [`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts#L339) 的 `promptStdAccepting` 中主动新增指引，要求标准库验收线在“已验收”时顺手勾选 `docs/plan/todo.md`（且通过 `renderAcceptWriteRules` 放开新增 `- [ ]` 待办行），但同一文件 [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts#L392-L402) 的 `checkStdFactoryTaskScope` 白名单未包含 `docs/plan/todo.md`。
   - **真实触发路径**：① `std_factory` 首轮验收退回返工（`REWORK`）若按规则新增了 `- [ ]` 后续待办并经 `landAcceptance` 并入任务分支，下轮 `runStdPreflightGate` / `computeStdAcceptanceFacts` 跑 FC-5 时直接硬阻断；② 首轮验收给出 `PASS` 并按 `promptStdAccepting` 勾选 `docs/plan/todo.md` 后，若 `completeAcceptedTask` 自动合入本地 `develop` 时因并发提交发生冲突退回 `ACCEPTING`（`state_machine.ts:2265`），重跑 `computeStdAcceptanceFacts` 同样触发 FC-5 `hardBlockers` 硬红线卡死。
   - **修复要求**：在 `checkStdFactoryTaskScope` 白名单（与函数注释）同步放行 `p === "docs/plan/todo.md"`（或若有意禁止 `std_factory` 触碰 `todo.md`，则同步撤回 `promptStdAccepting` 该条并在 `std_factory` 验收阶段显式收窄——推荐前者以保持常规/标准库验收规则统一），并在 [`tools/tests/orchestrator_std_factory_test.ts`](../../tools/tests/orchestrator_std_factory_test.ts#L1036) 补正反例断言（`docs/plan/todo.md` 放行、`docs/plan/other.md` 仍拦截）。

2. **`R2`（外链/纯锚点保护分支单测为空心锁，撤回变异 `M2` 逃逸）**：
   - **问题**：[`tools/tests/preflight_hooks_tickets_test.ts`](../../tools/tests/preflight_hooks_tickets_test.ts#L352-L356) 写成裸 URL `https://example.com/a`，未测试 Markdown 链接形式的外链 `[...](https://...)`、相对路径改外链与纯 `#锚点` 保护，导致删掉 `normalizeMarkdownLinkPaths` 第 204 行整条守卫后单测 25/25 照常通过。
   - **修复要求**：将 `linkCardBase` 外链改为真正的 Markdown 链接形式（如 `[外链](https://example.com/a)`），并补齐「改动 Markdown 外链 URL → 拦截」「相对路径改为外链 → 拦截」「纯 `#锚点` 改为相对路径加 `#锚点` → 拦截」「协议相对 URL `//...` 替换相对路径 → 拦截」断言，确保撤回 `normalizeMarkdownLinkPaths` 第 204 行时单测精准变红。

### 顺带小修（低成本、建议同批修齐）

3. **`R3`（协议相对 URL 漏排，`H08`）**：
   - 将 [`tools/lib/ledger_rules.ts`](../../tools/lib/ledger_rules.ts#L204) 的保护正则从 `/^(?:[a-z][a-z0-9+.-]*:|#)/i` 收紧为 `/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i`（排除 `//host/path` 协议相对外链），并由 `R2` 单测锁定。
4. **`R4`（`todoCheckOnlyViolation` 前缀包含歧义误拒，`H18`）**：
   - 在 [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts#L95-L110) 匹配 `removed` 与 `added` 前，优先精确匹配 `newBody === body`、或将待匹配的 `removed` 按 `body.length` 降序遍历，避免短前缀条目（`- [ ] 切片甲`）贪心抢占长条目（`- [x] 切片甲（补充） ✅`），并在 `orchestrator_v1_1_test.ts` 第 `[8]` 组补 1 条反序双勾回归断言。

## 需留意事项（告知）

1. **`normalizeMarkdownLinkPaths` 嵌套方括号边界（`H10`）**：正则 `[^\]\n]+` 对链接文字内含方括号（如显示文字为 `a[0]`、目标为 `../a.md`）会保守跳过不归一化（fail-closed，不会误放，但若未来台账出现此类写法改路径会触发第 7 项提醒）。全仓现存 `docs/ledger/*.md` 35 处 `../design/specs/` 链接已实测 100% 兼容（`H11`），本单无需复杂化正则。
2. **`todoCheckOnlyViolation` 行序重排边界（`H19`）**：与同文件 `proposalStatusOnlyViolation` 一致，采用行多重集（multiset）模型，仅比行频次不比行序，因此单纯把未改字的待办行搬到另一标题下不会被拦截；属于既有设计取舍，后续若需防跨分组移动再另行收紧。
3. **`tools` 类型检查与 POSIX 测试用例环境覆盖**：Windows 本机未安装 `compiler/node_modules/typescript`，且 4 套含 POSIX shell / `tar` 模拟桩的测试在 Windows 下受环境限制；复验合入后建议在装有 `typescript` 的 Linux / WSL 环境补跑一次 `npm --prefix tools run typecheck` 与 `npm --prefix tools test`。

## 流程摩擦

- **Windows 宿主运行 `tools/tests/` 全套耗时与跨平台环境限制**：`preflight_hooks_tickets_test.ts`、`orchestrator_v1_1_test.ts`、`orchestrator_v1_test.ts`、`formal_check_test.ts` 中含 `/bin/bash`、`chmod +x`、`git archive | tar` 等 POSIX 依赖，在 Windows 原生 PowerShell 下既耗时较长（单套 3–10 分钟）又产生大量环境性假红，需拆分组（如 `JENNY_PHT_ONLY=u`）与手工端到端探针交叉核实；另本机缺少 `compiler/node_modules/typescript` 使 `preflight.ts` 第 1 项与 `pre-commit` 的 `tools` 类型检查处于跳过态。
