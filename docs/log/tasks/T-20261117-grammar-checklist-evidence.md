# T-20261117-grammar-checklist-evidence：`GRAMMAR_CHECKLIST.md` 改为按证据生成（台账 `D163`）

- **来源：** 用户 2026-11-17“按建议修订一下 GRAMMAR_CHECKLIST.md”，建议见[规范特性清点](../../tests/2026-11-17_spec_feature_inventory.md) §4。
- **实施：** `claude-acceptance`（按用户指示由验收线实施）。**本线不能验收自己的实现，需另一条线独立验收。**
- **状态：自检通过，待独立验收。**
- **分支和起点：** `S2.2`，起点 `8f9d96f3`；提交 `949a1cc3`（`fix(grammar)`）与本日志所在的 `docs` 提交。

## 1. 短计划（工具切片，按[实施 SOP](../../rules/implementation_sop.md) §3“短计划”）

**目标：**
- 清单每一列都有证据来源，不再有手填或写死的列；
- “部分 deferred”说明不再照抄过时的 next/00 注释。

**不做：**
- 不改规范（`D162` 的 next/00 文字修订另做）；
- 不改门禁（`D161`）；
- 不改检查器、`jrt`。

**改动：**

| 文件 | 改动 |
| :-- | :-- |
| `compiler/src/grammar/production_probes.ts`（新） | 附录 A 142 条产生式 → Surface AST 识别谓词，分三类：`nodes`（[kind, 谓词]）、`union`（选择产生式，如 `Expr` / `Stmt`）、`lexical`（A.8）。另有 `collectProductions(ast)`，凡带 `kind` 的对象都看（`PlaceCall` 段、构造头这类无 span 子节点也算）。产生式识别只在这里定义 |
| `compiler/src/grammar/checklist_evidence.ts`（新） | 三类证据：① **门禁**取 `syntax/*/index.ts` 的 gate 规则；② **检查器**取 `spec_corpus` 的 `mode: run` 正例（P 号、期望码不含 E、不带 `vnext: true`）用到的产生式；③ **jrt** 取其中不带 `// exec:` 豁免的。②、③ 由 E16 保证（正例被接受、无豁免的正例在 `jrt` 上执行干净）。另有识别谓词自检：每条 `nodes` 产生式须在自己的 `coverage_table` 正例里命中 |
| `compiler/src/grammar/ebnf_sync.ts` | 清单列：删掉写死 ⬜ 的 7 列，以及恒为 ✅ 的“EBNF 对齐”“Lexer”，改为 `tier / 门禁 / Parser / 检查器 / jrt / C99`。文末加“门禁明细”和“规范注释与门禁对照”。`grammar-sync` 先写语法表与注册表，再动态导入证据写清单（证据依赖注册表，生成物损坏时仍能先重写）。`grammar-check` 把证据自检问题计为失败 |
| `compiler/src/jenny.ts` | `grammar-sync` 改 `await` |
| `compiler/tests/grammar/run_tests.ts` | 新增 5 项（12 → 17）：识别谓词全覆盖与自检零问题；二元运算符区分；无 span 子节点；清单行抽查（`RcheckStmt` / `YieldStmt` / `RefCtor` / `Expr` / `Ident`）；空证据回落为 ⬜ |
| `compiler/tests/parser/coverage_table.ts` | `TypeList` 的旧片段只有类型实参里的元组，不含 EBNF 里 `TypeList` 唯一的位置（变体的元组载荷），由自检查出；前面补一个 `enum E { A(i64, bool) }` |
| `docs/design/specs/tests/regression_catalog.md` | E1 说明补证据列；E5 基线 12 → 17 |

**验收：** E1 / E5 绿；清单与证据一致；撤回变异 4 刀都要红。

## 2. 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `D163` | 生成器对 Parser 以后各列没有数据输入，写死 ⬜ | 清单全部状态列；“部分 deferred”说明 | 每列接一个证据源：门禁 = gate 规则，检查器 / jrt = E16 守住的 run 正例，C99 = 未开工；说明改为“规范注释 × 门禁规则”逐条对照 | **根本**：清单不再有手填或写死的列，产生式识别只在 `production_probes.ts` 一处定义，并有 coverage_table 自检兜底 | E5 +5 项 | 关闭（待独立验收） |

**偏离：** SOP G2 要求先写用例跑红。本单的用例与实现是同一轮写的，“先红”改用 §4 的撤回变异证明：每刀都让门禁变红。

## 3. 结果（提交态 `949a1cc3` 的导出副本）

| 项 | 结果 |
| :-- | :-- |
| `regress` | **38 / 38**（180.6 秒） |
| `regress --catalog` | 309 = 309 |
| E1 `grammar-check` | 零漂移 |
| E5 | 17 / 17 |
| E19 `tsc` | 0 错误 |
| E37 状态守卫 | 15 项一致（新模块没有引入需登记的可变状态） |
| 证据读取耗时 | 约 0.25 秒（解析 `spec_corpus` 正例与 coverage 片段，不跑检查器和 `jrt`） |

**清单终态：** 142 条产生式。
- 门禁：🚫 3 条、◐ 6 条。
- 检查器列为 ⬜ 的有 15 条，其中 3 条门禁中（`DelegateClause`、`YieldStmt`、`NewHeadRecovery`），其余 12 条：`StaticDecl`、`InvariantClause`、`InvariantBlock`、`VariadicParam`、`MaskClause`、`ArenaArgs`、`SharedArgs`、`SharedMode`、`BitOrExpr`、`NewOption`、`SpinDecl`、`SpinExpr`。意思是 `spec_corpus` 里没有一个被接受的正例用到它们，**不等于没实现**：
  - 它们可能只出现在 seed_10、35 号、反例或 `vnext: true` 用例里；
  - `BitOrExpr`（`|` / `^`）连一个正例都没有，是语料缺口。

  是否把 35 号、seed_10 也纳入证据，留给后续决定（见 §5）。
- jrt 列为 ⬜ 而检查器 ✅ 的 8 条：`AssocTypeDecl`、`AssocTypeBinding`、`ConstGenericParam`、`TypeParamConstraint`、`TraitBounds`、`TypeUnionBound`、`ConstArgExpr`、`Label`。用到它们的正例都带 `exec: driver / skip` 豁免。
- “规范注释与门禁对照”自动标出 `BaseType`、`ScalarType`“没有门禁规则”，分别对应 `D162`（注释过时）与 `D161`（门禁缺口）。

## 4. 撤回变异（导出副本，每刀单独改，跑 `grammar-check` 与 `tests/grammar/run_tests.ts`）

| 刀 | 做法 | 结果 |
| :-- | :-- | :-- |
| K1 | `CompareExpr` 识别谓词写错（运算符集合改成 `===`） | 红：自检报“识别谓词在它自己的 coverage_table 正例里没有命中” |
| K2 | 证据列写死 ⬜（退回旧行为） | 红：`GRAMMAR_CHECKLIST.md` 漂移 |
| K3 | 不排除 `vnext: true` 用例 | 红：清单漂移（放开门禁检查的用例让 `SharedMode` 等被误记 ✅） |
| K4 | 门禁列写死“—” | 红：清单漂移 |

## 5. 交接

- **独立验收：** 由 `claude-acceptance` 以外的线做。建议的复核点：
  - 抽查识别谓词：尤其是 `union` / `lexical` 的划分，以及 `Visibility`、`Label`、`ErrorSpec` 这类跨多种节点的产生式；
  - 新增语料后清单是否按预期漂移：某产生式第一次有正例，E1 应报漂移，跑一次 `grammar-sync` 恢复。
- **已知取舍：**
  - 只用 `spec_corpus`，没纳入 35 号与 seed_10：35 号的运行级条目只有 37 条，seed_10 没有正例 / 执行豁免这类头注，口径对不齐。要不要纳入待用户定；
  - 证据列只记“有没有”，不记条数，避免每加一条语料就漂移。
- **相关未做：** `D161`（`i128` / `u128` / `f16` 门禁）、`D162`（next/00 deferred 注释过时）。清单的“规范注释与门禁对照”会持续标出这两处，直到修掉。
- **语料缺口：** `BitOrExpr` 没有任何正例，建议随下一张语料单补。
