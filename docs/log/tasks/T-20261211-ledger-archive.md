# T-20261211-ledger-archive 任务日志

- **任务 ID**：`T-20261211-ledger-archive`
- **执行方**：`agy-code`（用户当面派发手动单）
- **日期**：2026-12-11
- **依据**：[`docs/rules/archive_sop.md`](../../rules/archive_sop.md) §4、[`docs/ledger/README.md`](../../ledger/README.md) §2

## 1. 归档与整理内容

1. **`docs/ledger/compiler.md` → `docs/ledger/compiler_archive.md`**：
   - 将已验收关闭的 **33 条 `D` 条目**（`D79`、`D138`、`D143`、`D343`、`D381`、`D386`、`D387`、`D393`、`D396`、`D397`、`D398`、`D402`～`D407`、`D411`～`D419`、`D421`、`D424`、`D425`、`D436`、`D440`～`D442`）的总览行与整张 `### Dxxx` 详情卡片原样剪切并按编号升序归并入 `compiler_archive.md`，状态轨迹一字不改；
   - 将已退役且已验收的 **3 条临时措施**（`T20`、`T21`、`T22`）整行剪切归并至 `compiler_archive.md` `## 临时措施（已退役）`（与 `T1`–`T19` 连号）；
   - 现行 `compiler.md` 留 **100 条**未完全关闭 `D` 条目（开放 🔴 Major = **0**，含部分关闭 `D126`/`D147` 与暂缓 `D46`）与 **2 条**工具侧在用临时措施（`T23`/`T24`，编译器源码 `TEMP = 0`）；`compiler.md` 体积由 327.2 KB 降至 214.8 KB（-34.3%）；
   - 更新 `compiler.md` 临时措施脚注与变更记录。
2. **`docs/ledger/spec_gap_ledger.md`**：
   - 仅余 `G-60`、`G-61` 2 条待裁定项无需迁移；刷新文末 `## 统计` 表（已回填/关闭 59 + 待裁定 2 = 全口径 61 条 `G-01`～`G-61`）并追加变更记录，卡片与轨迹零改动。
3. **其余台账核查**：`ai_friction.md`（4 条）、`builtin_gaps.md`（7 条）、`builtin_inherent_impl.md`（1 条）、`formal.md`（2 条）体量小，无需拆分归档；同步刷新 `docs/plan/todo.md` 与 `MEMORY.md` §1。

## 2. 实测验证

- `tools/lib/ledger_rules.ts` `checkLedgerStructure`：全部 8 份台账均 **0 错误**；
- `tools/lib/ledger_rules.ts` `checkLedgerSetAppendOnly`：全集 **541 条**完全守恒、精确移动 **36 条**（33 `D` + 3 `T`）、**0 违规**；
- `node compiler/tools/docs_audit.ts`：退出码 **0**（`AGENTS.md` 5.7 KB、`MEMORY.md` 19.0 KB、`MEMORY.md` §1 4.5 KB、核心文档失效链接 0/273）。
