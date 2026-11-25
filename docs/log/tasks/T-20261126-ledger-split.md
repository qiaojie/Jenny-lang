# T-20261126-ledger-split：编译器台账拆成现行与归档

- **Agent：** `claude-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-26：编译器台账太大不便阅读，把还需处理的问题和新问题与历史分开（方案：`compiler.md` 留现行，已关闭移到新建的 `compiler_archive.md`，用户确认）
- **分支和起点：** `develop`（起点 `5cef8fef`），主工作区
- **性质：** 根本解决；无需更新 R15 台账状态（只做整行移动与 3 条补记），无临时补丁

## 做了什么

1. **`tools/preflight.ts` 第 7 项跨文件核对。** 新增导出 `checkLedgerSetAppendOnly(base, head)`：把 `docs/ledger/` 下全部台账（基准与 HEAD 的并集）当一个集合，基准里的每个条目先在同一文件找、再在其他台账找；找到就要求状态列只追加，并记为“整行移到另一份台账”。删除、改写状态原文、复制成两份都拦截。原单文件版 `checkLedgerAppendOnly` 保留（编排器 `syncBackAcceptance` 逐文件回写仍用它，验收线只追加不移动）。
2. **台账拆分。** `docs/ledger/compiler.md` 441 KB / 567 行 → 现行 68 KB / 96 行；新建 `docs/ledger/compiler_archive.md`（377 KB）。
   - 现行留 57 条开放 `D` 条目（含部分关闭、还有余项的 `D41`、`D126`、`D127`；状态只写“否”的 `D170` 按用户 2026-11-17“暂不修，挂账”算开放），在用临时措施 `T12`、`T14`，新的变更记录。
   - 归档 211 条已关闭 `D` 条目、已退役的 `T1`～`T11`、`T13`，以及拆分前完整变更记录。两份文件都保留原卷首（R15 维护分工与登记规则），条目保持原顺序。
   - `D181` 的验收报告已写明关闭（[`2026-11-18_user_op_call_impl_acceptance`](../../tests/2026-11-18_user_op_call_impl_acceptance.md) 结论：`D179`、`D180`、`D181` 等关闭），但状态列停在“已修，待独立验收”；按报告结论在状态列末尾补记“已关闭（据验收报告结论补记）”后归档，没有新做验收判断。
   - 分类方法：状态列最后一段含“已验收 / 已关闭 / 已处理 / 已交付 / 已退役 / 并入 `Dxxx`”算关闭；其余 70 条逐条人工核对（`D122`、`D124` 两行行尾缺 `|`，状态在最后一段，按 `preflight` 的解析核对为已关闭），并用 `git grep` 查验收报告、交接单里有没有关闭结论（`D61`、`D77` 的 P-26 字段可见性单未执行，仍开放）。
3. **文档同步：** `docs/ledger/README.md`（清单加归档行、第 1 条补跨文件规则、新增第 4 条现行与归档）、`docs/rules/archive_sop.md` §4（台账归档做法）、`docs/rules/acceptance_sop.md` §5 第 3 条、`MEMORY.md` 台账行、`docs/design/tools/agent_orchestrator_design.md`（§3.1 第 7 项、修改日志）。

## 验证（实测）

- 先红：`tools/tests/preflight_hooks_tickets_test.ts` 新增 5 条单测（整行移动 + 追加放行、移动时改写、删除、复制成两份、原地新增）与第 7 组 3 条造错用例（真仓库里把 `compiler.md` 最后一条整行移到 `compiler_archive.md`：追加放行 / 改写拦截 / 不删原行拦截）；修前因缺 `checkLedgerSetAppendOnly` 导出整套失败。第 7 组原有用例的 `ledgerRow` 改为在现行与归档两份里找条目（`D1`、`D205`、`D213`、`D225` 拆分后在归档里）。
- 修后：`cd tools && npm run typecheck` 0 错误；`preflight_hooks_tickets_test.ts` 114 / 114；`orchestrator_v1_test.ts` 161 / 161；`orchestrator_v1_1_test.ts` 131 / 131。
- 拆分守恒：拆分前 268 条 `D`、14 条 `T`，拆分后现行 57 + 2、归档 211 + 12；用 `checkLedgerSetAppendOnly` 拿 `HEAD` 的 `compiler.md` 对拆分后两份文件核对，违规 0（`D181` 是末尾追加），整行移动 223 条。

## 需留意事项（告知）

- 以后关闭条目照常只在 `compiler.md` 状态列追加，条目先留在现行；攒多了按归档 SOP §4 单独做一次 `docs(archive)` 整行剪切。
- 并行分支里登记新条目仍写在 `compiler.md` 表尾；拆分保持了开放条目原顺序和表尾，进行中的分支合入时上下文不变。

## 流程摩擦

- 无。
