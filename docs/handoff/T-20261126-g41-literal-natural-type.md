# T-20261126-g41-literal-natural-type：`G-41` 字面量定型统一——约束求解后仍无约束的数值字面量取自然型（整数 `i64`、浮点 `f64`），元组、数组、嵌套与标量同一规则

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261126-wave1-tail` 第 3 单，**依赖第 2 单 `T-20261126-p29-tuple-step1`（P-29 第一步）合入**：两单都改 `decl_check` 的元组 / 字面量定型，P-29 还把元组改成有声明的 `Tuple<...T>`，本单在它之上做。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261126-g41-literal-natural-type`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），交结构设计卡、现状矩阵重测、正反例表与影响面预测，验收线核对后再动代码（见 §5）。
- **规范变更级别：** 改的是 core/01 §1.1“不设默认类型”这条现行规则，按[规范变更 SOP](../rules/spec_change_sop.md) §1 属 **A 级（放宽规则）**。用户 2026-11-26 在批前审阅时确认的口径记在文末“用户已定”，以它作为拍板依据；SOP §3 第 1 步提案要求的正反例表与回测反查并入本单第 0 步，由验收线核对。规范、生成物、编译器、语料按 §3 第 3～5 步同批切换（铁律 3）。
- **结构设计卡：** 必需（要把散在 4 处以上的“字面量默认类型”收成一个入口）。
- **落地的提案：** 无（拍板依据见上一条）。
- **起点台账：** [`G-41`](../ledger/spec_gap_ledger.md)（本单关闭）、[`D288`](../ledger/compiler.md#d288)、[`D295`](../ledger/compiler.md#d295)（本单关闭）。

## 1. 为什么要做

现行 core/01 §1.1 与 next/00 §2.1 规则二写的是：表达式里的整数 / 浮点字面量按上下文约束求解，**没有任何约束时报 `E0312`，不默认 `i64` / `f64`**。但编译器在多处早已不是这样，规则在不同写法之间是割裂的。起草时在 `develop` @ `b41639ca` 实测（[探针与结果表](../design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/README.md)）：

| 写法 | 实测 | 和现行规范的关系 |
| :-- | :-- | :-- |
| 标量 `1 == 2`、`1 < 2`、`1.0 == 2.0` | `E0312` | 一致 |
| 元组 `(1, 2) == (1, 2)`、`(1, 2) < (1, 3)` | 零诊断（取 `i64`） | 不一致：`D164` 决策 Q1 用户选 B，规范未回填（`G-41`） |
| 数组 `[1, 2] == [1, 2]`、`[1, 2] < [1, 3]` | 零诊断（取 `i64`） | 不一致：`ArrayLitExpr` 历来无条件默认 `i64` |
| `for x in [1, 2, 3]`（不标注） | 零诊断（取 `i64`） | 不一致 |
| 纯字面量区间 `for i in 0..10`（不标注循环变量） | 零诊断（取 `i64`） | 不一致：core/01 §1.1 第 ⑬ 条要求标注 |
| 全字面量分支合流再比较 `(if c { 1 } else { 2 }) == 3` | 零诊断 | 不一致：分支合流与比较都没有约束 |
| 泛型全字面量实参 `eqq(1, 2)`、`mx(3, 5)`、`eqq([1, 2], [1, 2])` | 零诊断（`T = i64` 等） | 不一致：core/01 §1.1“全部实参都是未定型字面量 → `E0312`” |
| 泛型全字面量元组实参 `eqq((1, 2), (1, 2))` | `E0345`（“泛型实参无法推出”） | 和数组、标量的做法又不一样 |
| `a == [1, 2]`（`a: [2]u8`）、`a == [(1, 2)]`（`a: [1](u8, i16)`） | 误报 `E0345` | 对侧有类型却没有按对侧定向（`D288`） |
| `a == [1, 300]`（`a: [2]u8`） | `E0313` + 多一条 `E0345` | 应只报 `E0313` |
| `[(1, 2)] == [(1, 2)]`、`match (1, 2) { … }`、`[] == []` | **`TyCoverageError` 崩溃** | `D295` |
| `(null, 1) == (null, 1)` | `E0312` | 一致（`null` 没有自然型） |

`val t = (1, 2)`、`val a = [1, 2]` 报 `E0311` 是 next/00 §2.1 规则一（声明处类型可见），**与本单无关，保持不变**。

## 2. 目标规则（用户 2026-11-26 确认的口径，见文末“用户已定”）

1. **先约束、后自然型：** 字面量照旧按 core/01 §1.1 的 13 种约束来源与求解规则定型（期望类型向下传播、同一运算联合定型、分支合流、泛型实参联合定型、对侧定向）。**约束求解结束后仍没有约束的数值字面量取自然型：整数 `i64`，浮点 `f64`。** 自然型只作兜底，不参与联合定型的排序，求解结果仍不随操作数、实参、分支的排列改变。
2. **所有字面量形态同一规则：** 标量、元组、数组及其任意嵌套逐元素适用第 1 条——先按期望类型 / 对侧类型 / 元素位置定向，仍无约束的元素取自然型。不再在比较运算符、数组字面量、泛型调用处各写一份默认。
3. **对侧定向优先于自然型（`D288`）：** 比较、算术等同一运算里，对侧（或对侧对应分量 / 元素）已定型时，字面量按对侧定型；超出对侧类型范围报 `E0313`，不再多报 `E0345`。
4. **没有自然型的仍报 `E0312`：** `null`、空数组字面量 `[]` 等没有自然型的字面量，无约束时照旧报 `E0312`。第 0 步列全这一类，写进规范。
5. **声明处规则不变：** next/00 §2.1 规则一（`val` / `var` 绑定的结果类型本行可见，否则 `E0311`）不变；`val t = (1, 2)` 仍须标注。
6. **纯字面量区间：** `for i in 0..10` 不标注循环变量时两端取 `i64`，next/00 §2.1 第 208 行与 core/01 §1.1 第 ⑬ 条“纯字面量区间须标注”一句随之删去。
7. **浮点与 trait 照旧：** `(1.0, 2.0) == (1.0, 2.0)` 取 `(f64, f64)` 后按 next/01 §1.2 报 `E0339`（浮点不满足 `Eq`），不因本单改变。

## 3. 要做什么

### 3.1 规范（同批，用户口径落地）

- **core/01 §1.1：** 标题与首段改为“按上下文约束求解，无约束时取自然型”；第 2 条求解规则补“自然型兜底”一款；“比较运算”一款删“两侧均为未定型字面量报 `E0312`”，改写为按第 2 节目标规则；“泛型实参”一款同改；第 ⑩ 条补“仍无约束的元素取自然型”；第 ⑬ 条删“纯字面量区间须标注”。注明来源：`G-41`、`D164` 决策 Q1、用户 2026-11-26 确认。
- **next/00 §2.1：** 规则二改写为同一口径；第 208 行“纯字面量区间必须标注（规则二）”删去。规则一不改。
- **next/08：** `E0312` 一行说明收窄为“没有自然型的字面量（`null`、空数组字面量等）无任何类型约束”；`diag-sync`，四个 `*-check` 零漂移。不新增、不退役诊断码。
- **其他规范：** 第 0 步 `grep` 规范卷里依赖“不设默认类型 / 报 `E0312`”的条文与示例（含 surface/、next/ 各卷示例块和 `docs/design/specs/tests/` 推演），逐处改或注明不受影响。
- **台账：** `G-41` 状态改“已落地，待独立验收”。

### 3.2 编译器

- **唯一入口：** 设计卡指定一个“约束求解后自然型兜底”的位置，标量、元组、数组、嵌套、泛型实参、区间、`match` 被匹配值、`for` 遍历源都经它定型。删除现有分散的默认：`verify/decl_check/synth.ts` `ArrayLitExpr` 无条件 `inferLiteralTargetType`（`D288` 的根因）、`D164` 落地时在比较运算处加的元组特判、泛型调用里的隐式默认（第 0 步定位）。
- **对侧定向：** 比较与同质运算里，容器字面量按对侧对应分量 / 元素逐层定向（`D288`、嵌套写法）；越界只报 `E0313`。
- **`D295`：** 无约束字面量元组在数组字面量里、作 `match` 被匹配值时不再崩溃，按目标规则定型；空数组字面量 `[] == []` 报 `E0312`，不崩溃。
- **`jrt`：** 值表示不变；新接受的写法都要 `jrt` 真跑，返回值正确。

### 3.3 语料与测试

- **翻转：** `E0312-N1`（`1 > 2`）改为正例（移到合适的近邻正例目录并保留来源说明）；`E0311-N20` 期望去掉 `E0312`，只留 `E0311`（规则一不变）；`compiler/tests/sema/syntax_tests.ts` 等内嵌源码里依赖 `E0312` 的断言第 0 步 `grep` 后逐条列出。`E0312-N2`（`null` 分量）保持反例。
- **新增正例（`jrt` 真跑，断言返回值）：** 起草探针表里每一行“不一致”的写法按目标规则各一条：标量比较、元组 / 数组比较、嵌套、`for x in [1, 2, 3]`、`match (1, 2)`、泛型全字面量实参（标量 / 元组 / 数组）、`for i in 0..10` 不标注、窄整型对侧定向（`D288` 三种写法）。
- **新增反例：** 窄整型对侧越界只报 `E0313`；`null` / 空数组字面量无约束报 `E0312`；浮点元组 / 数组比较 `E0339` 保持。
- **矩阵：** E28 `CMP/` 字面量操作数格按目标规则改期望并补嵌套格；E39（算符 / 方法成对同构矩阵）若有字面量格一并核对。

## 4. 撤回变异（每刀单独，在导出副本上）

1. 去掉自然型兜底：所有新正例回到 `E0312`（或崩溃）；
2. `ArrayLitExpr` 恢复无条件默认 `i64`：`D288` 三条对侧定向正例转红；
3. 比较运算恢复元组特判、绕开唯一入口：嵌套与 `match` 正例（`D295`）转红；
4. 自然型参与联合定型的排序（先锁定再求解）：`mx(i64 { 3 }, 5)` 与 `mx(3, i64 { 5 })`、`u8` 对侧比较等顺序无关用例转红；
5. `null` 也给自然型：`E0312-N2` 转红。

## 5. 第 0 步（`STEP0_IMPL`）要交的东西

1. **现状矩阵重测：** 在 P-29 合入后的基线上重跑[起草探针](../design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/README.md)全部写法，再按“字面量形态（整数 / 浮点 / `null` / 空数组 / 元组 / 数组 / 两层嵌套）× 位置（比较两侧无约束 / 对侧有类型 / 算术 / `if` 合流 / `match` 被匹配值 / `for` 遍历源 / 区间端点 / 泛型实参 / 实参有期望 / 返回值）”补全，逐格写“现状 → 落地后”。这张表就是 SOP §3 第 1 步要求的正反例表。
2. **结构设计卡：** 唯一入口放在哪；现有分散默认的完整清单（文件、函数、行号）与逐处删除方案；P-29 之后 `Tuple<...T>` 字面量走哪条路径；必做防线清单。
3. **影响面预测：** `impact_scan` 门禁与 `--allow-vnext` 各一遍的预测（任务日志 `impact-predict` 代码块）；规范卷里受影响的条文与示例清单；`E0312` 相关测试的改写清单。
4. **回测反查：** 按[回测清单](../design/specs/tests/regression_catalog.md) §2 列出受影响的公理与套件（至少 E2、E11、E16、E23、E24、E28、E39）。

## 必读

- [`G-41`](../ledger/spec_gap_ledger.md) 行、`D164` 决策单 [`Q1`](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md)、[`D287` / `D164` 验收报告](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md)；台账卡片 `D288`、`D295`；
- core/01 §1.1、§1.4、§7；next/00 §2.1（规则一、规则二）；next/01 §1.2；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[规范变更 SOP](../rules/spec_change_sop.md) §1、§3。

## 不做什么

- 不改 next/00 §2.1 规则一（声明处类型可见，`E0311`）；不放开无标注绑定。
- 不改 `[]T` / `Vec<T>` 与数组字面量之间能否比较（探针 `slice_cmp`、`vec_cmp`，属 core/01 §1.4 类型兼容）；第 0 步核对现行条文，有缺口另登台账。
- 不改浮点的 `Eq` / `Ord` 规则；不新增、不退役诊断码。
- 扫描里根因不同的问题登记台账，不顺手修。

## 需要停下来问（`NEED_HUMAN`）

- 规范卷里有示例或条文明确依赖“无约束报 `E0312`”且不只是措辞（例如推演结论、K0 公理语料）；
- 第 0 步发现自然型会改变已有程序的类型（不只是把 `E0312` 变成接受），例如某处今天按别的规则定型、改成自然型后结果不同；
- `impact_scan` 出现预测之外的差异，或 `library/` / `benchmarks/` 出现任何差异；
- 唯一入口的方案需要重构定型主流程。

## 完成标准

1. 第 0 步矩阵各格的落地后结论全部成立，逐格对照写进日志；起草探针表每一行按目标规则成立。
2. 撤回变异 5 刀各自转红，结果写进日志。
3. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261126-g41-literal-natural-type --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json` 号段取一个未用种子跑 `fuzz --n 3000`，健全性缺陷 0 / 0，并追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。
4. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明；`impact_scan` 新增接受只来自目标规则放宽的写法，新增拒绝只来自 `D288` 越界时改报 `E0313` 的写法（若有），逐条说明。
5. 台账：`D288`、`D295` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行改“待验收”；`G-41` 改“已落地，待独立验收”；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
6. 按 SOP 更新回测清单与 `regression_catalog.md`。
7. 文档闭环：任务日志 `docs/log/tasks/T-20261126-g41-literal-natural-type.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261126-g41-literal-natural-type`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261126-g41-literal-natural-type` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 用户已定（2026-11-26，批前审阅）

1. **口径选 (a) 全部统一：** 约束求解后仍无约束的数值字面量一律取自然型（整数 `i64`、浮点 `f64`），标量、元组、数组与任意嵌套同一规则，`1 < 2` 合法；`null`、空数组字面量等没有自然型的仍报 `E0312`；next/00 §2.1 规则一（声明处类型可见，`E0311`）不变。即本单 §2 目标规则全文。
2. **不另写提案：** 以本次确认作为拍板依据，SOP §3 第 1 步要求的正反例表与回测反查并入第 0 步（§5），由验收线核对。规范回填时在 core/01 §1.1 与 next/00 §2.1 注明来源“`G-41`，用户 2026-11-26 裁定”。

---

## 人工决策记录（Q1：第 0 步设计卡的结构基本到位：只有一个入口 resolveExprType，11 处分散的默认值都列了删除方案，12 ）

- **选择：** A（接受按规范收口：上述位置改成取已定型对侧的类型（i32 等），承认这是今天能通过的程序的行为变化，带着补充要求直接进入编码）；动作：resume（→ IMPLEMENTING）
- **拍板人与时间：** human，2026-11-27 10:49:47 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **分支与提交：** `orch/T-20261126-g41-literal-natural-type`（第 0 步 `574f26fd`、`6b9baa9f`；规范+编译器+语料+台账落地 `4d72d0e6`；`E0339` 语料防撞号顺延 `f471857c`；文档收口提交）
- **核心改动：**
  - **规范与生成物（同批切换）：** 修订 `core/01_types.md`（§1.1、§1.4 第 3 条）、`next/00_syntax_and_control_flow.md`（§2.1 规则二）、`next/08_diagnostics_registry.md`（`E0312`）、`surface/01_syntax_control_flow.md`、`surface/02_modules_and_blueprint.md` 并同步生成物（`grammar-sync`、`diag-sync`）；四套 `*-check` 零漂移。规则一（`E0311`）、`[]T`/`Vec<T>` 兼容与浮点 `Eq`/`Ord` 均保持不变。
  - **编译器唯一入口（根治 `G-41`、`D288`、`D295`）：** 在 `verify/decl_check/synth.ts`（第 4 层，零新增上行边、零新增状态表）新增纯读唯一兜底入口 `resolveExprType`；删 `resolveCmpTupleOperand`、`literalNaturalType` 与 11 处散落默认；`operators.ts` `instantiateSig` 升级为两阶段合一（纯约束优先、自然型兜底其次），`call_sig.ts` 收口为 `callArgTys`；`check.ts` 统一 `LiteralExpr` / `NullExpr` / `UnaryExpr` / `IsTestExpr` / `BinaryExpr` / `CallExpr` / `ConstructExpr` / `IndexExpr` / `FieldExpr` / `TupleExpr` / `ArrayLitExpr` / `checkShellRules` / `ForStmt`，并修齐无约束 `null` / `[]` 报 `E0312` 与越界单报 `E0313`。
  - **语料、矩阵与 Q1 补充项：** 翻转 `E0312-N1` → `E0312-P5`，更新 `E0311-N20`，补齐单分支反例 `E0312-N3..N10`、`E0313-N15..N18`、`E0339-N188..N190` 及 `jrt` 真跑正例 `E0312-P6..P9`；新增 `exec_tests.ts` #99（Q1 补充 #2 成对 `i32` 溢出/求值验证）；扩充 E28 `CMP/lit_*`（+18 → 3340 格）与 E39（+2 → 73 格）；同步 `regression_catalog.md`、台账 `G-41` / `D288` / `D295` 与批次 fuzz 种子 `311762007`。
- **实测验证（提交态 `f471857c`）：**
  - `cd compiler && node tools/regress.ts`：**41 / 41 通过**（E1–E41 全绿；E16 2445 条 run 2416/2416；E19 `tsc` 0 错；E20 99；E23/E24 健全性缺陷 0/0；E28 3340 格 0 异常；E33 1145/1145；E34 2529 单元 0 capability 跳过；E36 7030 单元 0 冲突；E37 15/15；E39 73/73）；`--catalog` **309 / 309 一致**。
  - `node tools/fuzz.ts --n 3000 --seed 311762007 --show 0`：接受 351（干净 254、未验证 97），**健全性缺陷 0 / 0**。
  - 第 0 步 127 格矩阵（`run_matrix.mjs`）：**127 / 127** 全部符合锁定目标；撤回变异 **M1–M5 全部各自转红**（M4 同时击中 `E0312-P9` 与 `exec_tests.ts` #99）。
  - Q1 补充 #4 `jrt` 前后差分：全仓 688 个双接受单元 / 7,097 次执行对比，**0 分歧**。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261126-g41-literal-natural-type.md`](../log/tasks/T-20261126-g41-literal-natural-type.md)（含 Q1 四项补充核验、FC-1..FC-12 落位表、M1–M5 变异记录、`patch_census`、`impact_scan`、需留意事项与流程摩擦）。

---

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-27（由编排器按回执补写）
- **依据：** 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 311762008 的差分模糊在导出副本上发现健全性缺陷：内存 2 / 类型 0。请先定位根因并自主判断：根因清晰且属本单可修就直接修复并自检重验；若属规范空白、既有缺陷或需调整架构，请返回 NEED_HUMAN 并附完整 human_gate 交用户裁定。
验收对象提交：267bf30a（相对 merge-base ec2eff7e，改动 56 个文件）
- regress --full --with-cli：通过 41/41
- regress --catalog：一致
- patch_census：| 合计 | 52（+1） | 22（+1） | 7 | 288（-10） | 112（+1） | 38 | 9 |
- impact_scan：可比文件 5727 个；预测清单之外的变化 0 处（预测来源：任务日志 impact-predict 代码块）
- 新种子 fuzz：种子 311762008，退出码 1，健全性缺陷 2（内存）/ 0（类型），R5b 不可达语句变多 0
- probes_script：无
- fuzz 缺陷详情（种子 311762008，--show 3，含最小化程序）：
```
❌ 内存健全性缺陷 #1：种子 E0325/E0325-P2.jn，变异「分支内新绑定（只在分支内用）」：[DOUBLE_DROP] guard（arena_slice_mut，分配于 E0325-P2.jn:6:20）被重复析构 @E0325-P2.jn:5:51
--- 最小化后 ---
fn bump(mut x: i64) -> void {}

fn good(s: arena(mut) []i64) -> void ! ArenaError {
    val m: []i64 = s.get_mut()?
    if true {
        val __bv822431: []i64 = m
    }
    bump(mut m[0])
}


❌ 内存健全性缺陷 #2：种子 E0201/E0201-N72.jn，变异「删除实参」：[READ_UNINIT] 槽 x 未初始化 @E0201-N72.jn:7:16
--- 最小化后 ---
fn eat(own a: [1]heap fn(i64) -> i64) -> i64 {
    return 1
}

fn bad(k: i64) -> i64 {
    val a: [1]heap fn(i64) -> i64 = [new heap fn[copy k](x: i64) -> i64 {
        return x + k
    }]
    return a[0]()
}
```
- regress --full --with-cli 分项（主控实测，核对实施方单项数字时直接采用）：
  · E1 文法真值源 ✅ grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。
  · E2 诊断登记 ✅ diag-check：注册表 144 码 / 28 别名 / 26 panic 名，生成物、编译器与规范引用一致。
  · E3 属性登记 ✅ attr-check：登记表 11 个属性，生成物与规范引用一致。
  · E4 C1 门禁 ✅ 8 个准出用例全部通过。
  · E5 文法自检 ✅ 17 个自检用例全部通过。
  · E6 词法 ✅ 28 个自检用例全部通过。
  · E7 命名基线 ✅ 7 个自检用例全部通过。
  · E8 解析 ✅ 33 个自检用例全部通过。
  · E9 语义 ✅ ok 52 - FC-10 Checker 可变成员字段都已归入“回滚点覆盖 / 明确无需回滚”
  · E10 M1 准出门禁 ✅ 6 passed
  · E11 诊断格式 ✅ 23 项全部通过
  · E12 表面基线 ✅ 24 个自检用例全部通过。
  · E13 seed_10 ✅ 20 / 20 退出码 0
  · E14 K0 公理语料 ✅ 共 74 条：run 41/41 通过；gap 3 条（待组件 3，已命中 0，误报 0）；parse 30 条（解析通过 30）。
  · E15 规范审计 ✅ 220 条（D1 22、D2 0、D3 20、D3f 35、D4 68、D5 75）
  · E16 规范语料 ✅ 共 2445 条：run 2416/2416 通过；gap 25 条（待实现 25，已命中 0，误报 0）；known 4 条（未修 4，已修 0）。
  · E17 M2 准出门禁 ✅ 5 passed
  · E18 参考执行运行时 ✅ 97 passed
  · E19 类型检查 ✅ tsc 0 错误
  · E20 参考执行 ✅ 99 passed
  · E21 参考执行·所有权 ✅ 15 passed
  · E22 参考执行·视图与闭包 ✅ 17 passed
  · E23 参考执行·差分 ✅ 差分：接受且干净 491；接受但未验证 194；健全性缺陷 0（内存）/ 0（类型）；已知缺口 0；拒绝且违例 279；拒绝且 illtyped 255（类型层，单列）；疑似误拒 167（内存规则）；内存规则拒绝但未验证 96；非内存规则拒绝 882（不参与差分）。
  · E24 差分模糊 ✅ 差分：接受 122（干净 88，未验证 34，健全性缺陷 0（内存）/ 0（类型））；拒绝 580（违例 82，illtyped 155，内存规则拒绝且无违例 43，内存规则拒绝但未验证 41，非内存规则 259）；疑似误拒率 38.1%（43 / 113）。
  · E25 谓词封闭表 ✅ 22 个测试全部通过
  · E26 内建登记 ✅ builtin-check：真值蓝图 56 类 / 3 错误 / 50 常量 / 352 方法，builtins.gen.ts、builtins_ast.gen.ts 与 next/10 汇总表全部一致。
  · E27 健全性矩阵·视图逃逸 ✅ E27 视图逃逸矩阵：1206 组合（接受 386、拒绝但码不符 0、显式跳过 0）；异常 0，其中已登记 0、新发现 0、名单内已修 0
  · E28 健全性矩阵·类型 ✅ r14/Z7 parse
  · E29 健全性矩阵·规则 ✅ E29 规则矩阵：960 组合（接受 371、拒绝但码不符 0、显式跳过 0）；异常 0，其中已登记 0、新发现 0、名单内已修 0
  · E30 Core 去糖 ✅ 8 passed
  · E31 带类型 Core ✅ 21 passed
  · E32 转换网格 v2 ✅ 3143 格：正向 2483/2483，负向 660/660
  · E33 R15 探针按期望打分 ✅ 探针 14 个文件，计分 1145 条：符合 1145（含豁免 16），不符 0；未计 48 条
  · E34 能力缺口门禁 ✅ 能力缺口门禁：2529 个单元，接受 685；被接受单元里的 capability 跳过 0 次；登记 0 条，新发现 0，名单内已修 0；门禁内跳过按归属切片 S3.4 31，缺归属 0。
  · E35 语法自检（禁用写法与结构良构） ✅ 65 passed
  · E36 typeOf 写入冲突 ✅ typeOf 写入冲突门禁：7030 个单元，typeOf 求值 622196 次；同一节点非空结果互不相同（冲突）0 个；时而推不出、时而推得出 4528 个（只公开不设门禁：IdentExpr 4425、CallExpr 55、FieldExpr 47、IndexExpr 1）。
  · E37 模块级状态登记守卫 ✅ 状态登记守卫：扫描 15 项模块级状态，登记 15 项（复位 12、豁免 3），一致；扫描规则自检通过。
  · E38 检查耗时守卫 ✅ 检查耗时守卫：3 个探针全部在阈值内
  · E39 算符 / 方法成对同构矩阵 ✅ 算符 / 方法成对同构矩阵：73 格（同构 70、预期分歧 3）；已登记差异 0 格；不符 0
  · E40 约束展开唯一入口守卫 ✅ bound_entry_guard：扫描 46 个文件，0 处未登记绕过（豁免 3 项，命中 6 行）。
  · E41 Arena 检查消除差分对抗 ✅ 通过：74 例（对抗 52 [check 过检 52 / 例外 0] + 语料正例 22）分歧 0，访问点 141，消除 ① 30 / ② 12，站点碰撞 0；变异自验 E-M1 抓 8 例、E-M2 抓 17 例、E-M3 抓 13 例、E-M4 抓 4 例；CLI 开关通过
  · E16x 语料交叉校验（--full --with-cli） ✅ cross-check：2445 条 × 6 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7 / 逐条起进程）差异 0，耗时 163.7 秒。含逐条起进程，并发 2。

---

## 人工决策记录（Q2：定位并证实主控 fuzz 种子 311762008 报出的 2 处内存健全性缺陷（Arena 切片守卫重绑定 DOUBL）

- **选择：** A（（推荐）确认两条为 origin/develop 既有缺陷，另登台账分单修复，直接放行本单进入独立验收）；动作：resume（→ ACCEPTING）
- **拍板人与时间：** human，2026-11-27 12:15:25 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md`

---

## 复核结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-27
- **验收对象：** `77716d88`（merge-base `ec2eff7e`）；报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md)
- **合格部分：** 门禁全绿（`regress --full --with-cli` 41 / 41、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `311762009` 健全性缺陷 0 / 0）；唯一入口 `resolveExprType`、`D288`、`D295` 的修法判为根本；Q1 选 A 已落实；五个维度的留出探针 H01–H05 全部符合期望；撤回变异 A、B、D 转红。
- **Q2 落实：** 两处基线既有缺陷已由验收线登记为 `D304`、`D305`（开放），不计入本单；返工时**不要重复登记**。
- **必改清单：**
  1. **F1（本单引入，顺序相关定型）：** 整数字面量与浮点字面量都无约束时，比较（`1 < 2.5` 报 `E0313`，`2.5 > 1` 接受）、算术（`1 * 2.5` 与 `2.5 * 1`、`(1 + 2) * 2.5` 与 `2.5 * (1 + 2)`）、泛型实参（`id2(1, 2.5)` 与 `id2(2.5, 1)`）、泛型构造字段（`P { a: 1, b: 2.5 }` 与反序）的结论随顺序变化，违反 core/01 §1.1 第 2 条末款。四处都要改为收集候选后统一求解，并按 core/01 §1.1 第 2、4 条与已有的 `if` 合流 / 数组路径对齐（浮点族取 `f64`）；若认为规范未定此口径，返回 `NEED_HUMAN`，不要自行择一。
  2. 把留出探针 `H06_mixed_int_float_order/` 的 6 对写法改写为成对语料（`jrt` 真跑并断言值）。
  3. **F2（漏测）：** 把 `H07_generic_partial_tuple_order.jn`（`eqq((2, 3), (1, x))` 与 `eqq((1, x), (2, 3))`）改写为成对正例，确认撤回 `instantiateSig` 第 3b 步的 `argLitOnly` 分轮后会转红。
  4. 重跑 `regress`、`--catalog`、`preflight`，在任务日志补 F1 / F2 的修法性质与撤回变异结果。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **返工提交：** `02d8fdfa`（F1 根治 + F1/F2 语料 + `regression_catalog.md`）及本轮返工文档提交
- **返工内容（全部根本解决，零临时补丁，未重复登记 `D304` / `D305`）：**
  1. **F1 根治：** 在 `verify/decl_check/compat.ts`（第 3 层，零新增上行边）提取对称兜底合并入口 `joinCompatTy` 与 `joinLitFallbackTy`（无约束 `i64` 与 `f64` 自然型混合按 `core/01 §1.1` 第 2、4 条收口为 `f64`，元组/数组递归）；统一改造 `check.ts` `resolveBinaryOperands`、`synth.ts` `resolveExprTypeInner`（算术/位/区间/`if` Pass 2/`ArrayLitExpr` Pass 2）、`check.ts` `BinaryExpr`/`ForStmt` 区间端点、`operators.ts` `instantiateSig` 第 3b 步以及 `synth.ts` `inferCtorFieldArg`（结构体/记录变体构造与 `check.ts` `ctorArgs` 共用），全部改为收集候选后统一合并，消除自左向右先锁左侧的顺序依赖。
  2. **F1 语料：** 将 `H06_mixed_int_float_order/` 6 对改写为 `jrt` 真跑断言正例 `E0312-P10.jn`（`cmp`/`ar`/`nest`/`if` 及独立 `if == 1`）与 `E0312-P11.jn`（`gen`/`con`/混合数组泛型），另补反例 `E0339-N191.jn`（`[1, 2.5] == [2.5, 1]` 单报 `E0339` 不崩溃）。
  3. **F2 语料：** 将 `H07_generic_partial_tuple_order.jn` 改写为成对真跑正例 `E0312-P12.jn`（`eqq((2, 3), (1, x))` 与 `eqq((1, x), (2, 3))`，`x: u8`），锁定 `instantiateSig` 第 3b 步 `argLitOnly` 分轮。
- **实测验证（提交态 `02d8fdfa`）：**
  - `cd compiler && node tools/regress.ts`：**41 / 41 通过**（E16 2449 条 run 2420/2420；E19 `tsc` 0 错；E23/E24 健全性缺陷 0/0；E28 3340 格 0 异常；E34 2533 单元 0 capability 跳过；E36 7034 单元 622,577 次求值 0 冲突；E37 15/15；E39 73/73）；`--catalog` **309 / 309 一致**。
  - 导出副本 5 刀撤回变异（`F1-M1`～`F1-M4`、`F2-M1`）**全部各自转红**（其中 `F2-M1` 撤回 `argLitOnly` 分轮后 `E0312-P12` 报 `E0345` 转红）；`H06` 12 支与 `H07` 全部 `accepted []`；127 格矩阵保持全过。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261126-g41-literal-natural-type.md`](../log/tasks/T-20261126-g41-literal-natural-type.md) §5。

---

## 复核结论

- **结论：** 不通过（待用户裁定）
- **Agent 和时间：** claude-acceptance，2026-11-27（返工复核轮 2）
- **验收对象：** `4cca4d69`（merge-base `ec2eff7e`）；报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework2.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework2.md)
- **已修好：** 上一轮 F1（整浮混合顺序相关）与 F2（漏测）均已修好并锁住；门禁全绿，新种子 `311762010` 0 / 0；`D304`、`D305` 仍开放（Q2 选 A，不计入本单）。
- **新发现（本单引入）：**
  1. **S1 类型健全性：** `(if c { 1 } else { true }) == true`、`(if c { 1 } else { "s" }) == "s"` 等比较操作数里的 `if` 壳，不同族字面量臂不校验，零诊断放行（基线 `E0345`；上一轮已存在）。
  2. **S2 类型健全性（本轮 F1 修法引入）：** `[(x, 1), (2.5, 2)][0].p0`、`(if c { (x, 1) } else { (2.5, 2) }).p0`（`x: i64`）把已定型 `i64` 值静默并成 `f64`（上一轮 `E0348`，基线 `E0313`）。
  3. **C1 崩溃：** `[1, true] == [1, true]`、`[(1, 2.5), (true, 1)] == …` 检查器抛 `TyCoverageError`（基线报 `E0345` / `E0313`；上一轮已存在）。
- **为何交用户：** 复核轮仍有本单健全性缺陷（SOP §5 第 4 条硬熔断），且 S2 是上一轮修法新带出的问题（铁律 5“修一处破一处”），需用户决定是再返工一轮还是先写结构方案。

---

## 人工决策记录（Q3：Rework review 2 of G-41 at 4cca4d69: F1 and F2 are fixed, al）

- **选择：** A（Send it back to the implementer for one more round to fix S1, S2 and C1 together (recommended)）；动作：resume（→ IMPLEMENTING）
- **拍板人与时间：** human，2026-11-27 13:24:20 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q3.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **返工 2 提交（Q3 = A）：** `b13d56a8`（来源感知格 `FlexMask` + 壳与容器失败关闭 + 12 条单分支反例 `E0345-N370`～`N381` + `regression_catalog.md`）及本轮返工文档提交
- **返工内容（全部根本解决，先写一页结构说明后编码，未重复登记 `D304` / `D305`）：**
  1. **S2 根治（来源感知兜底格）：** 在 `compat.ts`（第 3 层，零上行边）定义 `FlexMask`（`flexInt` / `flexFloat` / `fixed` / `tuple` / `array`）与对称合并 `joinFlexFallbackTy`，在 `synth.ts` 提供 `resolveExprTypeFlex` 同步产出类型与递归来源掩码（`resolveExprType` 为单行薄包装）；`flexFloat` 绝不与 `fixed` 整型合并，从根上杜绝已定型 `i64` 分量被静默并入 `f64`，并以同一机制吸收 F1/F2 取代 `instantiateSig` 3b 原有的冗余 `argLitOnly` 双轮。
  2. **S1 根治（壳与容器兼容闭合）：** 收紧 `literals.ts` `literalCompatCo` 中 `float` 仅兼容数值标量；`checkShellRules` 非 unified 路径在有明确期望时对值臂改走 `checkNode`，`checkLitContainer` 对容器元素在有明确目标时改走 `checkNode`，关闭比较位异族字面量/复合臂/容器臂逃检（含 `a == [1, 2]`、`t == (1, true)` 与 S2 纵深防线）。
  3. **C1 根治（兜底失败归责）：** `checkLitContainer` 与 `checkShellRules` 在元素/臂各自可定型但合并失败时直接报 `E0345`，彻底消除异族数组比较的 `TyCoverageError` 崩溃。
  4. **单分支反例补齐：** 新增 12 条单分支反例 `E0345-N370`～`N381` 覆盖 H10、H11（含反序）、H12 及孪生/复合臂形态。
- **实测验证（提交态 `b13d56a8`）：**
  - `cd compiler && node tools/regress.ts`：**41 / 41 通过**（E16 2461 条 run 2432/2432；E19 `tsc` 0 错；E23/E24 健全性缺陷 0/0；E28 3340 格 0 异常；E34 2545 单元 0 capability 跳过；E36 7046 单元 622,925 次求值 0 冲突；E37 15/15；E39 73/73）；`--catalog` **309 / 309 一致**。
  - H10（5 支）、H11（3 支）、H12（2 支）全部单报 `E0345`；H06（12 支）与 H07 全部 `accepted []`；6 刀撤回变异 `Q3-M1`～`Q3-M6` 全部验证有效。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261126-g41-literal-natural-type.md`](../log/tasks/T-20261126-g41-literal-natural-type.md) §6。

---

## 复核结论

- **结论：** 不通过（待用户裁定）
- **Agent 和时间：** claude-acceptance，2026-11-27（返工复核轮 3）
- **验收对象：** `0283d1a7`（含基准 `827ffb44` 合并；merge-base `827ffb44`）；报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework3.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework3.md)
- **已修好：** 复核轮 2 的 S1、S2、C1 均按期望被拒（H10、H11、H12）；`FlexMask` 来源感知合并判为根本，撤一层仍有第二层拦住；门禁全绿，新种子 `311762011` 0 / 0；`D304`、`D305` 仍开放（Q2 选 A，不计入本单）。
- **新发现（本单引入，S3 类型健全性）：** `if` / `match` 一臂是已定型元组 / 数组、另一臂是字面量元组 / 数组，壳作字段访问或下标的目标时，字面量臂的分量不按合流类型校验：`(if c { t } else { (1, 2) }).p1`（`t: (i64, bool)`）零诊断，`jrt` 报 `illtyped`；`(if c { t } else { (2.5, 2) }).p0`（`t: (i64, i64)`）零诊断，`i64` 变量运行时等于 `2.5`；`(if c { a } else { [300, 2] })[0]`（`a: [2]u8`）零诊断，到运行期才 `INTEGER_OVERFLOW`。基线 `827ffb44` 全部拒绝；上一轮 `4cca4d69` 已存在。探针 `H13_shell_container_arm/`。
- **为何交用户：** 复核轮仍有本单健全性缺陷（SOP §5 第 4 条硬熔断）；S3 与 S1 同根因（壳里延后定型的字面量臂没有按合流类型完整复核），属铁律 5“同类问题连续复发”。

---

## 人工决策记录（Q4：Rework review 3 of G-41 at merge commit 0283d1a7: S1, S2 and）

- **选择：** A（One more targeted round with a fixed fix direction (recommended): once an if/match has a merged type, check every branch against it with checkRules wherever the expression sits, and lock the 7 H13 forms as paired negative corpus cases）；动作：resume（→ IMPLEMENTING）
- **拍板人与时间：** human，2026-11-27 16:29:15 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q4.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **返工 3 提交（Q4 = A）：** `5da4e6c5`（S3 根治与 `catch` 同源补齐 + 10 条语料 `E0313-N19`～`N25`/`P5`、`E0345-N382`～`N383` + `regression_catalog.md`）及本轮返工文档提交
- **返工内容（全部根本解决，零临时补丁，未重复登记 `D304` / `D305`）：**
  1. **S3 根治（`check.ts` `checkShellRules`）：** 按 Q4 选 A 方向，当 `!unified && expected === null` 的 `if` / `match` 壳经 `resolveExprTypeFlex(..., { allowFallback: true })` 合流出非 `void`/`never` 类型 `merged.ty` 时，直接将 `armWant = merged.ty`，并经统一的非 unified `checkNode` 路径对全部值臂递归校验元组/数组/嵌套字面量分量的类型族（`E0345`）与范围（`E0313`）；仅当 `merged === null` 时走既有臂不兼容报 `E0345` 分支；保留 `W0305` 丢弃型 `*e` 告警口径。
  2. **同源排查与补齐（`catch` / `??`）：** `??` 已有 `armWant` 下推且实测全部拒绝；无期望非语句位（`where !== "表达式语句"`）的 `catch` 壳存在同源漏检，已在 `checkShellRules` 按被检式成功类型 `okTy` 置 `armWant` 并纳入 `checkNode` 下推（语句位保持丢弃语义，守住 `E0345-P29`）。
  3. **语料锁死：** 一分支一文件新增 10 条语料：`E0313-N19`～`N24` 与 `E0345-N382` 覆盖全部 7 支 H13 形态（`s3a`～`s3g`），`E0313-N25` 与 `E0345-N383` 覆盖 `catch` 同源形态，`E0313-P5` 为成对 `jrt` 断言对照正例。
- **实测验证（提交态 `5da4e6c5`）：**
  - `cd compiler && node tools/regress.ts`：**41 / 41 通过**（E16 2510 条 run 2481/2481；E19 `tsc` 0 错；E20 101 passed；E23/E24 健全性缺陷 0/0；E34 2594 单元 0 capability 跳过；E36 7095 单元 623,696 次求值 0 冲突；E37 15/15；E39 73/73）；`--catalog` **309 / 309 一致**。
  - 留出探针 `run_probes.sh`：**H13 全部 7 支（`s3a`–`s3g`）精准单报 `E0313` / `E0345`**，H01–H07、H10–H12 全绿；`Q4-M1a` / `Q4-M1b` 撤回变异分别令 7/7 条 H13 反例与 2/2 条 `catch` 反例全部转红。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261126-g41-literal-natural-type.md`](../log/tasks/T-20261126-g41-literal-natural-type.md) §7。

---

## 复核结论

- **结论：** 待用户裁定
- **Agent 和时间：** claude-acceptance，2026-11-27（返工复核轮 4）
- **验收对象：** `a02ba412`（merge-base `827ffb44`）；报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework4.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework4.md)
- **已修好：** 复核轮 3 的 S3 已修好（H13 七个写法全部被拒；撤回修法后 `E0313-N19`～`N24`、`E0345-N382` 转红）；S1、S2、C1、F1、F2 仍成立；门禁全绿，新种子 `311762012` 0 / 0；**本单健全性缺陷 0**。`D304`、`D305` 仍开放（Q2 选 A，不计入本单）。
- **剩余问题 R1（本单引入，保守误拒，非健全性）：** 语句位（值被丢弃）的 `if` / `match` 各臂块尾类型不同（如 `if c { fi() } else { fb() }`，`i64` / `bool`）报 `E0345`；基线零诊断，next/00 §3.2 也没有这条限制。来自 Q3 返工的失败关闭没排除语句位。仓内无受影响文件。探针 `H14_stmt_shell_discard/`。
- **为何交用户：** 本单返工已 4 轮，超过默认上限 3 轮；R1 是登记台账后本单收尾（选项 A），还是再改一小轮（选项 B），由用户决定。

---

## 人工决策记录（Q5：Rework review 4 of G-41 at a02ba412. S3 is fixed and locked:）

- **选择：** A（File R1 as a new D entry in the compiler ledger and close this task as accepted (G-41, D288 and D295 close; R1 goes to a follow-up task)）；动作：resume（→ ACCEPTING）
- **说明：** 全部健全性问题已清零，R1为0命中边缘误拒，登记台账后立即收口
- **拍板人与时间：** human，2026-11-27 17:07:51 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q5.md`

---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** claude-acceptance，2026-11-27（返工复核轮 5，收尾）
- **验收对象：** `ba85bf72`（merge-base `827ffb44`；相对上一轮 `a02ba412` 编译器、语料、库、规范零改动）；报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework5.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework5.md)
- **门禁：** `regress --full --with-cli` 41 / 41、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `311762013` 健全性缺陷 0 / 0；留出探针 H01～H13 全部符合期望。
- **修法性质：** `G-41`、`D288`、`D295` 及返工中的 F1、F2、S1、S2、S3、C1 均为根本解决；无 `TEMP`、无平行状态表。
- **台账：** `D288`、`D295`、`G-41` 追加“已验收（根本，报告 2026-11-27_g41_literal_natural_type_acceptance_rework5.md）”；按用户 `Q5` 选 A 新登记 `D306`（语句位 `if` / `match` 各臂块尾异型误报 `E0345`，开放，留后续单）；`D304`、`D305`（Q2）仍开放。
