# 任务日志：T-20261207-compiler-archive-migrate-and-archive

> **任务**：先将 [`docs/ledger/compiler_archive.md`](../../ledger/compiler_archive.md) 从旧版 8 列表格无损迁移至与 [`compiler.md`](../../ledger/compiler.md) 统一的新版卡片格式（7 列总览表 + `### Dxxx` 详情卡片），同步规则文档与台账守卫单测，再将 `compiler.md` 中全部已验收关闭的 `D` 条目与已退役临时措施归档至 `compiler_archive.md`
> **分支与提交**：`develop`
> - `f8bd0802`：`fix(tools)` 顺手补齐 `tools/tests/orch_gc_fault_fuzz_test.ts` mock `WorkerRunner` 缺省 4 个方法（消除 `tsc -p tools/tsconfig.json --noEmit` 的 `TS2739`）
> - `6b69e6ba`：`docs(ledger)` 将 `compiler_archive.md` 迁移至新版卡片格式并同步文档与 `preflight_hooks_tickets_test.ts` 单测
> - `58263251`：`docs(archive)` 正式归档 98 条已验收 `D` 条目与 7 条已退役临时措施（`T12`、`T14`–`T19`）
> **性质**：根本解决；无临时补丁；`docs/design/archive/` 零触碰
> **状态**：✅ 自检通过（格式迁移 + 正式归档 + 单测与链接全绿）

---

## 1. 第一步：`compiler_archive.md` 格式迁移（提交 `6b69e6ba`）

1. **新版卡片结构落地（[`docs/ledger/compiler_archive.md`](../../ledger/compiler_archive.md)）**：
   - 更新卷首说明为卡片模式（与 `compiler.md` 统一），将原 R15 时期历史卷首收进 `<details>` 折叠保留。
   - 建立 `## 总览`（7 列：`ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期`，211 行，严格 7 列、0 未闭合反引号），`ID` 经 `[**Dxxx**](#dxxx)` 链向下方卡片。
   - 建立 `## 条目详情（已关闭）`，将原有 211 条 `D` 表格行无损迁为自包含 `### Dxxx` 卡片：
     - 核对合表后展开全部 **27 条“同上”来源**（含跨文件承接现行台账前驱的 `D124` ← `D123`、`D163` ← `D162`、`D171` ← `D170`）；
     - 修复 **3 条历史多列行**（`D122`、`D124`、`D134` 原 9 列）；
     - 完整恢复 **3 条因状态列含未转义 `||` / `|` 被表格截断的条目**（`D159`、`D183`、`D189`）；其余 208 条 `D` + 12 条 `T`（共 403 / 406 条）相对迁移前 `checkLedgerSetAppendOnly` 100% 零差异。
   - 保留 `## 临时措施（已退役）`（12 条表格行）与 `## 变更记录（拆分前）` 原文。
2. **规则文档与单测同步**：
   - 同步更新 [`docs/ledger/README.md`](../../ledger/README.md)、[`docs/rules/archive_sop.md`](../../rules/archive_sop.md)、[`docs/ledger/compiler.md`](../../ledger/compiler.md) 卷首、[`tools/lib/ledger_rules.ts`](../../../tools/lib/ledger_rules.ts) 注释：明确归档台账同为卡片模式，归档时一并剪切总览行与详情卡片。
   - 更新 [`tools/tests/preflight_hooks_tickets_test.ts`](../../../tools/tests/preflight_hooks_tickets_test.ts) `case7`：保留 `T11`（含转义竖线 `\|`）表格行只追加测试，同时对归档卡片 `D205` / `D213` / `D225`、`D1` 整卡删除及跨文件移动（同步归档 `## 总览` 行与 `## 条目详情（已关闭）` 卡片）做完整覆盖。

---

## 2. 第二步：正式归档（提交 `58263251`）

- **已验收 `D` 条目归档（98 条）**：将现行 `compiler.md` 中总览状态为 `已验收`（93 条）与 `**已验收**`（5 条：`D335`、`D336`、`D337`、`D338`、`D341`，均核实卡片轨迹含独立验收线“已验收”记录）的 98 条整卡（总览行 + `### Dxxx` 卡片，状态轨迹原样保留）按编号升序归并入 `compiler_archive.md`（归档 `D` 条目 `211 → 309` 条）。
- **已退役临时措施归档（7 条）**：确认全仓代码 `TEMP(T12|14|15|16|17|18|19)` 0 命中且 7 条状态列尾部均为已验收退役后，整行按编号升序归并入 `compiler_archive.md` `## 临时措施（已退役）`（`T1`–`T19` 共 19 条连号完整）。
- **现行 `compiler.md` 留存与修缮**：
  - 保留 **78 条未完全关闭的 `D` 条目**（含部分关闭的 `D126`、`D147` 与暂缓的 `D46`）与空表头 `## 临时措施`（当前 0 条在用）；
  - 顺手转义 `D382` 总览摘要中的 `T ! (E1 \| AnyError)`，消除原 8 列偏位；
  - 在 `## 变更记录` 末尾追加 2026-12-07 归档记录。

---

## 3. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 台账体积变化 | `git show 93833df4:...` vs 现态 | `compiler.md`：**465.3 KB → 150.7 KB**（减少 314.6 KB / 67.6%）；`compiler_archive.md`：**369.3 KB → 769.3 KB** |
| 条目守恒与结构校验 | `checkLedgerStructure` + `checkLedgerSetAppendOnly`（`6b69e6ba` → `58263251`） | 两份台账结构错误 **0**；总条目 **406 条完全守恒**（现行 `78 D + 0 T = 78`，归档 `309 D + 19 T = 328`）；移动 **105 条**，违规 **0** |
| 残留临时措施标记扫描 | `git grep -E "TEMP\(T(12\|14\|15\|16\|17\|18\|19)\)" -- compiler/ tools/ runtime/ library/` | **0 命中** |
| `tools` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | **退出码 `0`**（0 错误） |
| `orch_gc_fault_fuzz_test` | `node tools/tests/orch_gc_fault_fuzz_test.ts` | **17 / 17** 通过 |
| `preflight_hooks_tickets_test`（迁移态 & 最终归档态） | `JENNY_PHT_ONLY=u,7 node tools/tests/preflight_hooks_tickets_test.ts` | 两次均 **52 / 52** 断言通过（0 失败） |
| 核心文档与链接审计 | `node compiler/tools/docs_audit.ts` | **退出码 `0`**，失效链接 **0 个**（243 个文件），`docs/design/archive/` **0 改动** |
