# 任务日志：T-20261207-spec-gap-ledger-archive

> **任务**：将 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 升级为与 `compiler.md` 一致的新版卡片模式（7 列总览表 + `### G-xx` 详情卡片），扩展 `tools/lib/ledger_rules.ts` 正式纳入 `preflight` 第 7 项守卫，并将已回填/已验收/已关闭的 55 条规范缺口归档至 [`docs/ledger/spec_gap_ledger_archive.md`](../../ledger/spec_gap_ledger_archive.md)
> **分支与提交**：`develop`
> - `08ec704e`：`feat(tools)` 扩展 `ledger_rules.ts` 支持带连字符编号 `G-xx`、新增单测并更新台账总索引与归档 SOP
> - `d2689acf`：`docs(archive)` `spec_gap_ledger.md` 卡片化与首次归档（现行 4 条待裁定 + 归档 55 条已关闭）
> **性质**：根本解决；无临时补丁；`docs/design/archive/` 零触碰
> **状态**：✅ 自检通过（格式升级 + 守卫纳管 + 归档 + 单测与链接全绿）

---

## 1. 做了什么

1. **台账守卫补全（`08ec704e`）**：
   - 修复 [`tools/lib/ledger_rules.ts`](../../../tools/lib/ledger_rules.ts) `TABLE_ID_RE` / `CARD_HEAD_RE` 原正则 `([A-Z]{1,3}\d+)` 无法匹配带连字符编号 `G-xx` 的缺口（升级为 `([A-Z]{1,3}-?\d+)`），使规范缺口台账首次真正纳入 `preflight.ts` 第 7 项只追加与结构一致性守卫（此前 `parseLedgerRows` 对旧 `spec_gap_ledger.md` 解析出 0 条）。
   - 在 [`tools/tests/preflight_hooks_tickets_test.ts`](../../../tools/tests/preflight_hooks_tickets_test.ts) 新增 2 条 `G-xx` 卡片整卡归档放行与改写轨迹拦截单测。
   - 同步更新 [`docs/ledger/README.md`](../../ledger/README.md)（登记 `spec_gap_ledger_archive.md`）与 [`docs/rules/archive_sop.md`](../../rules/archive_sop.md) §4。
2. **规范缺口台账卡片化与首次归档（`d2689acf`）**：
   - 统一升级为“7 列精简总览表（`## 总览`）+ `### G-xx` 自包含详情卡片（`## 条目详情`）”格式；
   - 修复 `G-03` 历史因 `T ! (E | TaskError)` 未转义 `|` 导致的列错位；
   - 为已于 2026-12-06 `P-12 v2.1` 整案拍板及 2026-12-07 `C99-1` 收口对齐至 [`runtime/03_arena_and_handle_rt.md`](../../design/specs/runtime/03_arena_and_handle_rt.md) v2.2 的 **`G-35`** 追加已回填轨迹并一并归档；
   - 将全部 **55 条**已回填 / 已验收 / 已关闭条目（`G-01`–`G-37`、`G-39`–`G-46`、`G-48`–`G-52`、`G-55`–`G-59`）归档至 [`spec_gap_ledger_archive.md`](../../ledger/spec_gap_ledger_archive.md)；
   - 现行 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 仅保留 **4 条开放待裁定缺口**（`G-38`、`G-47`、`G-53`、`G-54`，补充现行净版 `Rxx` 卷号对照，并将 `G-47` 引用的 `D323` 链接同步至 `compiler_archive.md#d323`），同时将过期的 `## 统计`（原合计 37）刷新为全口径 59 条并追加变更记录。

---

## 2. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 体积变化 | `git show 6c8cd984:...` vs 现态 | `spec_gap_ledger.md`：**69.3 KB → 10.6 KB**（减少 58.7 KB / 84.7%）；`spec_gap_ledger_archive.md`：**85.3 KB** |
| 结构与条目守恒 | `checkLedgerStructure` + `parseLedgerRows` + `scanLocalMaxIds` | 两份台账结构错误 **0**；`parseLedgerRows` 纳管 `4 + 55 = 59` 条；`scanLocalMaxIds` 准确返回 `G = 59` |
| `tools` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | **退出码 `0`**（0 错误） |
| 发号器单测 | `node tools/tests/ledger_seq_test.ts` | **14 / 14** 断言通过 |
| 台账守卫单测 | `JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts` | **30 / 30** 断言通过（含 2 条新增 `G-xx` 单测） |
| 核心文档与链接审计 | `node compiler/tools/docs_audit.ts` & `docs_links.ts` | **退出码 `0`**，失效链接 **0 个**（243 个文件），`spec_gap_ledger` 0 断链，`docs/design/archive/` 0 改动 |
