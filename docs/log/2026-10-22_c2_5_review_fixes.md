# C2.5 独立评审修复切片 · 执行日志（2026-10-22）

> **计划**：[`../plan/compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md) §5 C2.5（写死口径 + 实施裁定）
> **依据**：[`../tests/2026-10-22_c2_independent_review.md`](../tests/2026-10-22_c2_independent_review.md)（B1 + M1–M7 + 测试加固，第一二档）
> **实施**：coder 子代理（agent-4），主线独立复验后提交。本片不改规范、不改文法、不改 seed 源，产生式保持 106。

## 1. 修复落点

**`compiler/src/verify/ownership_checker.ts`**
- **B1**：`checkAssign` 判空 `=== undefined` → `=== null`（未声明绑定赋值不再崩溃、不报所有权诊断）；全文件同类判空已审查。
- **M2**：`raise` 与 `return` 完全同构（消费投递值 → 全量 LIFO 析构 → 发散不投票）。
- **M1**：`checkCoalesce` 处理 `?? return/break/continue`——失败边克隆栈独立走（return 则消费+dropAll，break/continue 则 jumpLoop 投递快照），诊断保留、状态还原；成功边不消费右侧。
- **M5**：`LoopExits` 带标号，`jumpLoop` 从内向外匹配目标循环投递快照；无标号取最内层（不变）。
- **M6**：`checkPipe`——被调已知时左侧按首参 mode 消费（own→移交、mut→可变性校验、只读→借用），未知被调只检查不消费。
- **M4**：`inferType` 支持 `call`（自由函数/方法查签名返回类型），未知→null 仍按 TrivialCopy（防误报口径不变）。
- **M7**：`classify` 的 `name` 分支查 `enums` 表递归穿透变体负载，seen 集合防递归死循环。

**`compiler/src/hir/{core_ast,desugar}.ts`**
- `FnSig` 增加 `ret`；`DesugarResult` 增加 `enums` 表；CoreStmt 的 `break`/`continue`/`loop` 带标号，新增 `raise` 节点；CoreExpr 删除半建模的 `ret` 节点，新增 `coalesce` / `pipe`；`&&`/`||` 收成 `branch` 短路模型（复用既有汇合机制，零新节点）。

**解析器侧**：`rd_parser.ts` 新增 `loopLabels` 栈（`control_flow` 的 parseFor/parseWhile try/finally 压栈）；`break`/`continue` 与 `?? break/continue :label` 标号未匹配报语法诊断（归 E0105，不新造码）。

## 2. M3 裁定（评审定性 vs 写死口径）

评审 M3 探针（`if flag && take(own p) {}` 后 `use(p)`）经主线复核**改判：不构成误报**。C2.3 写死汇合规则（任一未发散路径 Moved → 汇合 Moved）下该形态必须报 E0201，与 `if flag { take(own p) }` 同语义（同 Rust 条件 move）；评审的"误报"定性假设了路径敏感存活性，与本语言刻意的保守汇合（soundness 入 L0、completeness 入 L2）冲突。短路分支建模仍按口径落地（正确处理右操作数含发散边的形态），该探针形态照报 E0201 并锁为门禁行为。裁定已回填计划 §5 C2.5 与评审报告"复审裁定"节。

## 3. 测试加固

- `run_tests.ts`：39 → 49（+10 个 C2.5 测试组：岛语义、catch 汇合、M1–M7 正反例）；
- `syntax_tests.ts`：33 → 36（删恒真断言；未配对 E0108 断言 >0；标号反例×2/正例；词法级未闭合字符串归 E0105）；
- `m1_gate.ts`：4 → 6（删恒真断言；B1 不抛负例；jenny_test 不参与 E0104 配对；未配对 E0108 断言 >0）。

## 4. 主线独立复验（非复述子代理报告）

全量套件实测：grammar 11 / lexer 26 / parser 17 / c1_gate 6（往返 34/34）/ sema 49 / syntax 36 / m1_gate 6 全绿；`grammar-check` 退出 0；seed_10 二十文件 `jenny check` 退出 0、30 段配对零诊断、未配对 E0108=12 维持不变。

主线自构探针抽验（临时目录 `/f/temp/c25_probe/`，已清理）：

| 探针 | 修前 | 修后实测 |
| :--- | :--- | :--- |
| B1 `fn f() { x = 1 }` | TypeError 崩溃 | 零诊断不抛 |
| M4 `val p = make()` 后 take/use | 漏报 | E0201 |
| M6 `p \|> take()` 后 use(p) | 漏报 | E0201 |
| M7 `enum Wrap { Box(*Node) }` 复制 | 漏报 | E0211 |
| M3 `if flag && take(own p) {}` 后 use(p) | 误报（评审定性） | 照报 E0201（改判：正确行为） |

## 5. 结论与下一阶段

评审第一二档全部处置完毕：1 Blocker + 6 Major 修复并锁定，1 Major（M3）裁定改判。C2 至此无保留收口。仍挂账：M8/M9 配对键收口与 Minor 体验项 → C3；泛型字段实参替换、字段级 `own` 二次移交 → 已知洞清单（C3 评审时定夺）。下一步 C3（M2：视图与借用绑定）。
