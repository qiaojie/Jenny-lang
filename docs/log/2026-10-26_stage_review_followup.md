# 开发日志：阶段 0–3 独立评审处置 · 无需拍板项（2026-10-26）

> 计划：[独立评审处置计划](../plan/archive/stage_report_review_followup.md)（`b2a1b18`）；评审：[独立评审](../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md)（`54c0f4a`）；台账 [§A.15](../design/specs/tests/defect_ledger.md)。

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

---

## 6. 裁定单复审与落地（`e8ce4da`）

### 6.1 过程

- 用户复审裁定单（处置计划 §4，`b5a3f0b`）：§3 不宜原样拍板；D-1、D-2、D-4 未闭合，其余补细则后可采纳。复审新发现 `async fn` 返回搬入帧形参的视图（登记为 IR-B5）。
- 主线核对复审的新发现，全部成立，出修订版裁定单（§5，`6ddb5e6`）：D-1 改为复用闭包谓词两分；D-2 推荐 `AccessGC`、D-4 推荐限制返回路径，各附备选。
- 用户拍板（§6，`27dbff9`）：D-2 暂缓并记入规范附录；D-4 按推荐；其余按 §5 建议。

### 6.2 交付

| 裁定 | 落点 |
| :--- | :--- |
| D-1 | core/03 §1.1 新段：借用实参分类、类型层保守为视图、构造点零借用豁免、值的 Origin、参数层；next/02 §1.1、§2.3 三入口共同前提（`E0205` 先于 `E0704`）、§5.1 第 2 / 10 行 |
| D-1′ | core/03 §3.3 异步函数视图源参数；next/02 §1.3 保障二末句 |
| D-2 | next/03 §6.4 加注 🔬；附录 B 第 15 条；新附录 D（问题两条路径、候选 A / B、论证要求） |
| D-3 | next/05 §2.2.1 入口扫描与逐项复查，abort `HANDLE_DESTROY_WITH_LIVE_GUARD`；删除泄漏分支；附录 A-9 行 |
| D-4 | next/04 §4.2 交接改为五条（返回路径映射 `E0328`、全部 arena 形参取计数并去重、局部析构后释放、只在成功返回时接手、误 abort 边界） |
| D-5 | next/04 §4.2 计数上限；next/05 §3.1 第 1、2 条与 §9；panic `BORROW_COUNT_OVERFLOW` |
| D-6 | next/05 §2.1.1；next/06 §B.5 与附录 A 第 13 条 |
| D-7 | next/02 §2.1 sim 行、§2.3 接纳点检查；`TaskError.SimForbiddenEffect` |
| D-8 | core/04 §2.5 第 4 条改为到达定义七条 |
| D-9 | next/02 §1.3 写回时序、§1.4 (b′) |
| D-10 | next/02 §1.4 第 3 条（协作式取消）；next/04 §4.2 浅层复制与误 abort 边界；`default_pool() -> WorkPool ! TaskError`、`TaskError.NoPool` |
| 登记 | next/08：`E0328`；panic `HANDLE_DESTROY_WITH_LIVE_GUARD`、`BORROW_COUNT_OVERFLOW`；`diag-sync` 生成物与 diagnostics 测试计数（90 码 / 10 panic 名） |
| 推演 | [15 号](../design/specs/tests/15_review_decisions_delta_dry_run.md)：0 🔴 / 1 🟠 / 2 🟡；台账 §A.15 状态更新、新增 §A.16 |

### 6.3 摩擦点

- **15/D-1**：D-1 初稿沿用 next/02 §1.3 的“按值搬入帧”，把 `String` 与 > 16B 值算作非借用实参。推演场景 5 发现：只读的非平凡值按位搬入，并不转移它拥有的资源，分离后调用方析构，帧内副本悬垂。改为“除 `own`、`TrivialCopy`、Static 视图外全部算借用”。保障二对只读非平凡 > 16B 值“按位搬入、谁负责析构”本身也写得含糊，留给 next/02 全卷复审。
- 用 Python 改含 LaTeX 的条文时，普通字符串里的 `\t`、`\n` 被转义成制表符和换行；已修复，之后的脚本一律改用原始字符串。

### 6.4 验收实测

- 编译器测试 8 套件全过（diagnostics 13 项，计数断言更新为 90 码 / 10 panic 名）；`grammar-check` 通过；`diag-check` 90 码 / 8 别名 / 10 panic 名；`attr-check` 10 属性；seed_10 20/20。
- `spec_audit`：D1 8（与基线相同）/ D2 0 / D3 3 / D3f 24 / D4 68 / D5 108。

### 6.5 未完成

- D-2 等进一步论证（next/03 附录 D）。
- 15/D-3（`std.fiber.parallel` 无池失败通道）未修。
- 处置计划要求的 next/02–05 全卷复审尚未进行；完成前 next/04、05、07 不升现行。
