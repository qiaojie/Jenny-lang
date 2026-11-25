# T-20261126-ledger-format-redesign：编译器台账改为“精简总览表 + 详情卡片”格式

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-26 要求优化 `docs/ledger/compiler.md` 可读性，拍板采用“7 列精简总览表（按编号顺序）+ 下方每条独立详情卡片”，同步微调 `tools/preflight.ts` 与文件卷首/工程规则文档
- **分支和起点：** `develop`（起点 `3ae67217`），主工作区
- **性质：** 根本解决；无临时补丁

## 做了什么

1. **台账格式重构（[`docs/ledger/compiler.md`](../../ledger/compiler.md)）**：
   - 重写卷首说明与维护规则，清理过时的 R15 时期规则，明确 7 列总览表、卡片模板、优先级/短状态口径、状态轨迹只追加与归档方式；
   - 建立 `## 总览`（7 列：`ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期`），按编号顺序覆盖全部 57 条现行 `D` 条目，`ID` 以 `[**Dxxx**](#dxxx)` 锚点跳转下方卡片；
   - 建立 `## 条目详情`，全部 57 条转为 `### Dxxx` 卡片（`> **标题**` + 来源 / 归属 / 运行违例 / 现象 / 复现 / 修法与关闭条件 / 状态轨迹）；
   - 清理历史坏点：展开 8 处归档拆行后失效的“同上”来源（`D138`、`D139`、`D147`、`D162`、`D223`、`D249`、`D251`、`D252`）及 `D268` 的“同 `D267`”，将 `D242` 复现的 `<br>` 改为代码块，补全 `D170` 历史缺列截断（原行仅 4 列停在“否”）；
   - `## 临时措施`（`T12`、`T14`）保持原表与原状态文本。

2. **工具守卫同步（[`tools/preflight.ts`](../../../tools/preflight.ts)、[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts)）**：
   - `parseLedgerRows` / `checkLedgerAppendOnly` / `checkLedgerSetAppendOnly` 扩展支持卡片模式：识别 `## 总览` + `## 条目详情` 下的 `### <ID>` 卡片，以 `- **状态轨迹**：` 下的列表项作为只追加真值源（总览表短状态/排期可自由刷新），忽略代码块围栏内的假标题/假表格行，并在 `normStatus` 中统一 `→` 两侧空白；
   - 新增 `checkLedgerStructure`：校验卡片式台账的总览表与条目详情编号一一对应、无重复编号、每张卡片含非空 `- **状态轨迹**：`；
   - 保持对传统表格台账（`compiler_archive.md`、`spec_gap_ledger.md`、`## 临时措施`）100% 向后兼容，`registeredTemps` 同时兼容 `[**Txx**](#...)` 与 `### Txx`；
   - 同步更新编排器实施/验收提示词 [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts)。

3. **关联文档与规则同步**：
   - [`docs/ledger/README.md`](../../ledger/README.md)（§2 补充卡片模式只追加、结构一致性与整卡归档规则）；
   - [`docs/rules/acceptance_sop.md`](../../rules/acceptance_sop.md)（§5 第 3 条）、[`docs/rules/archive_sop.md`](../../rules/archive_sop.md)（§4）；
   - [`docs/design/tools/agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)（§3.1 第 7 项与修改日志）、[`tools/README.md`](../../../tools/README.md)（第 7 项）。

## 验证（实测）

- **先红**：在 [`tools/tests/preflight_hooks_tickets_test.ts`](../../../tools/tests/preflight_hooks_tickets_test.ts) 新增 6 条卡片台账单测、[`tools/tests/orchestrator_v1_1_test.ts`](../../../tools/tests/orchestrator_v1_1_test.ts) 新增 2 条卡片回写单测；改 `preflight.ts` 前运行，`preflight_hooks_tickets_test.ts` 失败 6 条（114/120）、`orchestrator_v1_1_test.ts` 失败 1 条（132/133）。
- **修后**：
  - `npm --prefix tools run typecheck`：0 错误；
  - `node tools/tests/orchestrator_v1_test.ts`：**161 / 161** 通过（0 失败）；
  - `node tools/tests/orchestrator_v1_1_test.ts`：**133 / 133** 通过（0 失败）；
  - `node tools/tests/preflight_hooks_tickets_test.ts`：**121 / 121** 通过（0 失败；含现行卡片台账原位改总览短状态 + 追加轨迹、整卡归档至 `compiler_archive.md` 放行/改写拦截/重复拦截）；
  - **条目守恒与只追加核对**：现行 `compiler.md` 共 59 条（57 `D` + 2 `T`，`structErrs=0`）、归档 `compiler_archive.md` 共 223 条（211 `D` + 12 `T`，`structErrs=0`），合计 282 条守恒；相对起点 `3ae67217` 核对 `checkLedgerSetAppendOnly`，58 / 59 条零差异通过，唯一差异为刻意修复缺列截断的 `D170`（原行末列误截为“否”）；
  - `node compiler/tools/docs_audit.ts`：退出码 0，无核心文档失效链接。

## 需留意事项

- 历史缺列条目 `D170` 原末列被截断为“否”，本次补全为开放挂账轨迹；因此若在当前未提交态直接对 `3ae67217` 跑 `preflight` 第 7 项会仅提示 `D170` 这一处前缀变更（合入后后续分支即全部正常）。
- 按 `AGENTS.md` 铁律 10，本次未自行提交或推送，待用户审阅确认后再提交。
