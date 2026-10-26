# 开发日志：阶段 0–3 独立评审处置 · 无需拍板项（2026-10-26）

> 计划：[独立评审处置计划](../plan/stage_report_review_followup.md)（`b2a1b18`）；评审：[独立评审](../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md)（`54c0f4a`）；台账 [§A.15](../design/specs/tests/defect_ledger.md)。

## 1. 复核

逐条对照规范原文核实评审的 20 项。B1–B4、M1–M9、N1–N6 成立。B1 的根因比评审写的更基础：`Fiber` 值没有 Origin，`fiber.spawn_local` 不做任何检查，传入调用方局部 `String` 的 `str` 视图即可构造悬垂。M10 的现象成立、诊断不成立，见 §2。

## 2. F1 扫描路径（`6fc54fa`）

- 现象：评审环境 diagnostics 第 4 项 `88 !== 25`；Linux 上 13/13 通过。
- 根因：`loadCompilerSources` 用 `relative()` 得到路径，再与正斜杠常量 `REGISTRY_GEN_REL` 比较。Windows 上 `relative()` 返回反斜杠，`registry.gen.ts` 未被排除，扫描混入生成表的 86 个名字（并集 88，Linux 上复现）。`loadSpecDocs` 排除 `REGISTRY_DOC_REL` 有同样问题；属性登记扫描的 `loadSpecDocs` 一并统一。
- 修复：三处 `relative(root, p)` 后统一转为正斜杠，与 `tests/{surface,naming}/corpus.ts` 写法一致。测试补断言“路径无反斜杠、生成物不参与扫描”。硬编码 25 不改，它是正确的。

## 3. F2–F8 规范同步（`b371021`）

| 项 | 改动 |
| :--- | :--- |
| core/04 | §2.5 约束句改为“16B 双寄存器布局”，特征归属引 §2.3；§4 `raise` 行改为寄存器载荷按位、节点错误 `own` 移交；附录 A 的 F4 划去 |
| next/02 | §0 新增标签 `Sync` → `Lock`；§5.1 第 4 点补 `FiberScope.spawn_parallel` 只读借用捕获；第 3 行补 `arena(mut) U`、`arena(mut, 'a) U`、`arena str`、`arena('a) str`；第 7″ 行补 weak；§9 `TaskError` 补 `ContextClosed` / `NoContext` |
| next/04 | 第 39 条加勘误（等式只描述原值类型，形式定义以 §6.4 结构归纳为准）；§1.3、§4.3、§4.5 表与附录 D.9 补 `arena str` 档（边界 24B / 品牌字段 16B） |
| 页首 | next/04、05、07 的“验证状态：全卷草案”加注为历史记录，指向评审与处置计划 |
| core/00 | “四类复合根”→ 五类；`borrow(mut)` 行 A-8 🔬 改为移入实测档 |
| next/03 | §1.1 表示清单划去错误载荷；§10 改写验证状态，场景 5 作废 |
| 台账 | 新增 §A.15（20 项：已修 10、待拍板 10）；GC-R6、08/D-2 重开为待拍板；§A.14 标题加注 |
| 成熟化计划 | 页首阶段改为“主体完成，独立验收未通过” |

补行的结论都来自已有条文：`arena(mut)` 与 `arena str` 的 `!Send` 见 next/04 §6.5、§7；weak 的 `Send + Sync` 见 next/02 §6.5。没有新增规则。

07 号推演 S14 按旧 `rcheck` 写借用推演。推演报告是历史证据，不改，只在台账注明。

## 4. 未做（等拍板）

处置计划 §3 的 D-1–D-10。拍板后另起落地切片：同批改规范、新号对抗例推演、next/02–05 全卷复审。

## 5. 验收实测

- 编译器测试 8 套件全过（c1_gate 6、diagnostics 13、grammar 12、lexer 28、naming 6、parser 30、sema 50、surface 24），Linux。
- `grammar-check` 通过；`diag-check` 89 码 / 8 别名 / 8 panic 名；`attr-check` 10 属性。
- `spec_audit`：D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 106。D1 的 8 条与基线相同，没有新增失效链接。
- Windows 上的实测未在本机进行。修复依据是在 Linux 上复现 88 这个数字。
