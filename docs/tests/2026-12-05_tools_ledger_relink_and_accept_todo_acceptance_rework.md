# 返工复核报告：T-20261205-tools-ledger-relink-and-accept-todo（台账状态列链接路径放行、验收线精准勾选 `todo.md` 与 `orch_std_1_schema` 基线修复）

- **验收方**：`agy-acceptance`（独立验收第 2 轮复核，手动工具单）
- **日期**：2026-12-05
- **复核对象**：分支 `T-20261205-tools-ledger-relink-and-accept-todo`，待验提交 `47340a58`（相对首轮验收提交 `cd2735c9` 新增 2 笔：`8fdc643b` 返工修复、`47340a58` 返工日志与汇总；相对起点 `develop` `b576b511` 共 11 个文件）
- **首轮报告**：[`2026-12-05_tools_ledger_relink_and_accept_todo_acceptance.md`](./2026-12-05_tools_ledger_relink_and_accept_todo_acceptance.md)
- **交接单**：[`docs/handoff/T-20261205-tools-ledger-relink-and-accept-todo.md`](../handoff/T-20261205-tools-ledger-relink-and-accept-todo.md)；任务日志：[`docs/log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md`](../log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md)
- **结论**：**已验收**（`PASS`）。首轮退回的 4 项返工（`R1`–`R4`）已全部根本解决并由测试锁锁定；全部门禁、受影响工具单测、留出边界探针（`H01`–`H21` + `E01`–`E02c`）与 6 刀撤回变异（`M1`–`M6`）在独立临时共享克隆中实测通过（首轮逃逸的 `M2` 现精准变红）。本单已顺手按新规则勾选 [`docs/plan/todo.md`](../plan/todo.md) 中对应的 3 条待办行。

## 1. 返工清单 `R1`–`R4` 逐项复核

| 编号 | 首轮发现 | 返工修法与实测证据 | 修法性质 | 复核结论 |
| :-: | :--- | :--- | :-: | :-: |
| **R1** | `promptStdAccepting` 指导标准库验收线勾选 `docs/plan/todo.md`，但同批 `checkStdFactoryTaskScope` 漏放行，返工或合入冲突重验触发 FC-5 硬红线（`H21`） | [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts#L409) 在 `checkStdFactoryTaskScope` 白名单及注释中同步放行 `p === "docs/plan/todo.md"`（仍拦截无关 `docs/plan/*.md`）；[`tools/tests/orchestrator_std_factory_test.ts`](../../tools/tests/orchestrator_std_factory_test.ts#L1044-L1055) `5.1` 补齐正反例断言；探针 `H21` 翻转 PASS，撤回变异 `M5` 精准变红 | **根本** | ✅ 闭环 |
| **R2** | `preflight_hooks_tickets_test.ts` 外链用例写成裸 URL `https://example.com/a` 而非 Markdown 链接，导致撤回 `M2` 逃逸 | [`tools/tests/preflight_hooks_tickets_test.ts`](../../tools/tests/preflight_hooks_tickets_test.ts#L352-L362) 将 `linkCardBase` 改为真正 Markdown 外链 `[外链](https://example.com/a)` 与 `[§1](#sec-1)`，补齐改外链 URL、相对改外链、纯 `#锚点` 改相对+锚点、协议相对 URL `//...` 4 条断言；`JENNY_PHT_ONLY=u` 28/0 全绿，撤回变异 `M2` 触发 3 条外链/协议相对断言精准变红（退出码 1） | **根本（测试锁）** | ✅ 闭环 |
| **R3** | `normalizeMarkdownLinkPaths` 保护正则漏排协议相对 URL `//...`（`H08`） | [`tools/lib/ledger_rules.ts`](../../tools/lib/ledger_rules.ts#L204) 收紧为 `/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i`；探针 `H08` 翻转 PASS，真实 CLI 探针 `E02c`（`builtin_gaps.md` 改为 `//evil.example/...`）经 `preflight.ts` 第 7 项 FAIL 拦截 | **根本** | ✅ 闭环 |
| **R4** | `todoCheckOnlyViolation` 前缀包含条目反序勾选时贪心误拒（`H18`） | [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts#L93-L119) 按 `removed` 原正文长度降序遍历且优先精确匹配 `newBody === r.body`；[`tools/tests/orchestrator_v1_1_test.ts`](../../tools/tests/orchestrator_v1_1_test.ts#L761-L765) 补齐反序双勾回归断言；探针 `H18` 翻转 PASS，撤回变异 `M6` 精准变红 | **根本** | ✅ 闭环 |

## 2. 门禁与单测实测（临时共享克隆，提交 `47340a58`）

在全新 `git clone --shared -b T-20261205-tools-ledger-relink-and-accept-todo` 临时克隆（`develop` @ `b576b511`，`core.hooksPath=tools/githooks`）中复跑全部门禁与单测，测完已删除临时克隆。

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| `preflight` | `node tools/preflight.ts --task T-20261205-tools-ledger-relink-and-accept-todo --base develop` | **退出码 0**：1～5 项 PASS（本机无 `compiler/node_modules/typescript`，跳过 `tools` 类型检查），6～9 项 SKIP；耗时 40.4s |
| `docs_audit` | `node compiler/tools/docs_audit.ts --all` | **退出码 0**：`AGENTS.md` 5.4 KB、`MEMORY.md` 37.2 KB（§1 4.3 KB），核心文档失效链接 **0 个**（229 个文件） |
| 改动范围核对 | `git diff --name-only b576b511..47340a58` | 11 个文件全在 `tools/` 与 `docs/{rules,handoff,log,tests}`；`compiler/`、`library/`、`docs/design/specs/`、`docs/design/archive/`、`docs/ledger/`、`formal/` 严格为空 |
| `orch_std_1_schema_test` | `node tools/tests/orch_std_1_schema_test.ts` | **通过：49 / 0**（退出码 0） |
| `orchestrator_std_factory_test` | `node tools/tests/orchestrator_std_factory_test.ts` | **通过：13 / 0**（退出码 0，含 `R1` 新增 FC-5 `todo.md` 正反例） |
| `preflight_hooks_tickets_test`（`u` 组） | `JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts` | **通过：28 / 0**（退出码 0，耗时 55s，含 `R2`/`R3` 新增 3 条断言） |
| `tickets_parse_test` | `node tools/tests/tickets_parse_test.ts` | **通过：17 / 0**（退出码 0） |
| `ledger_seq_test` | `node tools/tests/ledger_seq_test.ts` | **通过：14 / 0**（退出码 0） |
| `context_packer_test` | `node tools/tests/context_packer_test.ts` | **通过：64 / 0**（退出码 0） |
| `orch_std_2b_loop_test` | `node tools/tests/orch_std_2b_loop_test.ts` | **通过：77 / 0**（退出码 0） |

未见新增 `TEMP(...)` 标记（`preflight` 第 4 项 PASS）；实施方返工日志自报全部数字逐项复现一致。

## 3. 留出探针与真实入口复核

- **单元与集成边界探针（`H01`–`H21`）**：**19 / 19 预期项全部通过**（`H08`、`H18`、`H21` 全部由首轮失败翻转通过；仅余 2 项首轮已记录的设计取舍边界观察 `H10`、`H19`）；全仓现存 `docs/ledger/*.md` 35 处 `../design/specs/` 模拟重定位继续 0 报错（`H11`）。
- **真实 CLI `preflight.ts` 第 7 项端到端探针（`E01`、`E02a`、`E02b`、`E02c`，4 / 4 通过）**：
  - `E01`：`docs/ledger/builtin_gaps.md` `BG1` 状态轨迹仅改相对链接路径（保留中文锚点）→ `[PASS] 7 台账状态列只追加`（退出码 0）；
  - `E02a` / `E02b` / `E02c`：分别改链接显示文字、改中文 `#锚点`、替换为协议相对 URL `//evil.example/p37.md` → 均触发 `[FAIL] 7 台账状态列只追加` 并精准点名 `BG1` 第 26 行。

## 4. 撤回变异复核（6 / 6 精准变红，临时克隆内执行，每刀测完还原）

| 刀 | 撤回内容 | 测试入口 | 实测结果 | 判定 |
| :-: | :--- | :--- | :--- | :-: |
| M1 | 撤回 `ledger_rules.ts` `normStatus` 调用 `normalizeMarkdownLinkPaths` | `JENNY_PHT_ONLY=u` | 退出码 1，精准 2 条断言变红 | ✅ |
| **M2** | **删掉 `ledger_rules.ts:204` 外链/协议相对/纯锚点保护整行** | **`JENNY_PHT_ONLY=u`** | **退出码 1，精准 3 条外链/协议相对断言变红（首轮逃逸现已彻底封堵）** | ✅ |
| M3 | 撤回 `accept_rules.ts` `todoCheckOnlyViolation` 对 `am[2] !== "x"` 拦截 | 反勾 `- [x]` → `- [ ]` 断言 | 退出码 1，反勾用例变红 | ✅ |
| M4 | 撤回 `orch_std_1_schema_test.ts` 动态 `AF${afMax + 1}` | `orch_std_1_schema_test.ts` | 退出码 1，精准 1 条变红 | ✅ |
| **M5** | **撤回 `accept_rules.ts` `checkStdFactoryTaskScope` 放行 `docs/plan/todo.md`（`R1`）** | **`orchestrator_std_factory_test.ts`** | **退出码 1，精准在 `5.1` 报 `AssertionError: FC-5 应放行 docs/plan/todo.md`** | ✅ |
| **M6** | **撤回 `accept_rules.ts` `todoCheckOnlyViolation` 按长度降序排序（`R4`）** | **反序双勾回归断言** | **退出码 1，反序双勾被贪心误拒变红** | ✅ |

## 需留意事项（告知）

1. **已记录的 2 项设计取舍边界（沿用首轮报告）**：`H10`（链接文字含嵌套方括号时 `[^\]\n]+` 保守跳过不归一化，fail-closed）与 `H19`（`todoCheckOnlyViolation` 与 `proposalStatusOnlyViolation` 一致采用行多重集模型，不检跨分组行序重排）。
2. **`tools` 类型检查与 POSIX 模拟测试环境覆盖**：Windows 本机无 `compiler/node_modules/typescript`，且 4 套含 `/bin/bash` / `tar` 桩的测试在 Windows 下受限；合入后建议在装有 `typescript` 的 Linux / WSL 环境顺手跑一次 `npm --prefix tools run typecheck` 与 `npm --prefix tools test`。
3. **待办总表已按本单新规则顺手勾选**：已在 [`docs/plan/todo.md`](../plan/todo.md) 勾选本单对应的 3 条待办（§1 `Step A`、§3 小工具单、§3 `orch_std_1_schema_test.ts` 基线 2 败），未动标题与顶部 `> **最后更新：**` 行；该改动同时通过了 `checkAcceptanceChange("docs/plan/todo.md", ...)` 自身校验。

## 流程摩擦

- 与首轮一致：Windows 宿主运行依赖 POSIX shell / `tar` 的工具测试套件存在环境假红与较长耗时，且本机缺 `compiler/node_modules/typescript` 导致 `preflight` 第 1 项跳过 `tools` 类型检查；本轮已通过拆分组、临时共享克隆真实 CLI 验证与 6 刀撤回变异充分闭环。
