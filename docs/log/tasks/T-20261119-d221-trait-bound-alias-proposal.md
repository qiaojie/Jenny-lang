# T-20261119-d221-trait-bound-alias-proposal：`P-32` Trait 约束别名提案 任务日志

- **来自 / 交给：** claude-acceptance → antigravity（用户 2026-11-19 指定）；**状态：初稿完成，待独立评审**（评审由验收线独立完成，评审通过后交用户拍板；拍板前不改现行规范、编译器、语料与 `library/`）
- **分支和起点：** 分支 `P32`，从交接单所在提交 `678b1b3b` 拉出（不触碰 `P31-1` 分支及工作区未跟踪改动 `jenny.code-workspace`）
- **交接单：** [`T-20261119-d221-trait-bound-alias-proposal`](../../handoff/T-20261119-d221-trait-bound-alias-proposal.md)
- **产出：**
  - 提案 [`trait_bound_alias_proposal.md`](../../design/specs/proposal/trait_bound_alias_proposal.md)（`P-32` `v1`，SOP §3 第 1 步 8 项与交接单语法/语义 9 条齐全）；
  - 提案总表 [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) 登记 `P-32`（总数更新为 32 份）；
  - 探针与实测目录 [`docs/tests/2026-11-19_p32_trait_alias_probes/`](../../tests/2026-11-19_p32_trait_alias_probes/README.md)（52 个探针、`run_probes.mjs`、`results_current.txt`、`README.md`）；
  - 台账 [`2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md) `D221` 补记“提案 `P-32` 初稿已完成，待独立评审”。

## 1. 对照交接单与 SOP §3 第 1 步覆盖核对

| 要求 | 提案落点 | 覆盖说明 |
| :--- | :--- | :--- |
| 1. 语法（首选 `TypeAliasDecl`、对比 `trait EH = ...`、混写 `\|` 与 `+`、EBNF 与 `grammar-sync`） | §3（§3.1～§3.4） | 给出可直接落地的 ISO EBNF（保持 142 产生式 / 49 关键字 / 14 级优先级不变），三维对比 `type` vs `trait` 方案，推荐禁止混写 `\|` 与 `+`（针对性 `E0105`），说明 `TypeAliasDecl.boundTargets` 与 `ast_printer` 往返恒等 |
| 2. 语义 9 条（展开、成员、禁止位置、单成员与 `D220`、带形参、空集、模块可见性、配对、诊断显示） | §4（§4.1～§4.10） | 9 条逐项写全：8 类合法约束位与 2 类排除位、三类递归分类算法、5 类允许成员 + 3 类非法成员、禁止位置诊断码复用（`E0343`/`E0511`）、单成员 4A/4B 及其对 `D220` 影响、禁带形参（5A）、声明处/使用处空集 `E0515`、声明身份键防同名异源与可见性守卫、配对展开集合比较（8A/8B）、诊断双显（9A/9B/9C）及 L0 展开等价论证 |
| 3. 正反例表 + 现状实测探针 | §5（§5.1～§5.4）+ 附录 A | 52 个探针（7 对照 + 4 语法 + 41 规则 1～9 正反例），全部正例采用 `mode: run` 风格并断言计算值；现状列与 `results_current.txt` 逐行一致 |
| 4. A / B / C 取舍 | §2 | 明确对低心智负担、分层静态安全与零运行期成本的取舍 |
| 5. 落地触点清单 | §6（§6.1～§6.4） | 逐文件列出 4 本规范卷、2 组 sync 生成物、编译器 18 处源码模块（含易遗漏的 `borrow_cfg/build.ts`、`predicates.ts`、`effect_inferencer.ts`、`backend/js/gen.ts`、`blueprint_signature.ts`）与语料/单测 |
| 6. 实施拆分与排期依赖 | §7 | 建议单切片 `P32-1` 一次性落地；说明与 `P31-2`（仅 `Ord: Eq` 闭包读取源交汇，建议排其后）和 `D220`（4A 下并入关闭）的依赖关系 |
| 7. 回测反查 | §8 | 按 `regression_catalog.md` §2 逐行反查公理（A4、A12、A14）与必跑套件 |
| 8. 待裁定项 | §9 | 一次列出全部 10 项待裁定项，每项给出选项与推荐理由（含明确不扩到 `dyn A + B`） |

## 2. 实测关键发现（基线 `678b1b3b`，Node `v26.12.1`）

运行 `node docs/tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs`：`total=52, check_pass=7, jrt_run_pass=3`。实测检出的 5 项重要事实已写入提案 §1.2 与 §9：

1. **内联展开对照组全绿（`c01`、`c05`、`c06`）**：`<T: Eq + Hash>`、`<T: TrivialCopy + Eq>`、`<T: Int + Hash>` 检查器零诊断且 `jrt` 运行通过，证实约束别名只需前端与检查器展开，不需改动 `jrt` 运行时值表示。
2. **`D220` 存在延伸漏洞（`r4_03`、`r4_04`）**：`type E = Eq` 不仅在约束位报错不准，用在值位置（`fn(x: E)`、`val y: E = x`）、`dyn E` 和 `impl E for S` 时**现状均零诊断放行**。
3. **关联类型约束现状未校验（`c03`）**：`trait Store { type Key: Eq }` 后 `impl Store for BadStore { type Key = f64 }` 现状零诊断（`decl_rules.ts:239` 只查绑定存在性，不查约束满足性）。提案 §7 与待裁定 #10 建议随 `P32-1` 顺带补齐。
4. **泛型 trait `sigCompat` 现状未代入 trait 形参（`c04`）**：`trait Tag<U> { fn tag(self) -> U }` 后 `impl Tag<i64> for Item` 现状报 `E0511`。提案 §7 与待裁定 #10 建议另立台账，不阻塞 `P32-1`。
5. **裸 trait 名直接用在值位现状漏报（`c07`）**：`fn bad(x: Eq)` 零诊断（仅 `sizeof<Eq>()` 报 `E0340`），提案建议在 `P32-1` 中一并补拦（#10）。

## 3. 自检

| 自检项 | 实测结果 |
| :--- | :--- |
| `node docs/tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs` | 退出码 0；`total=52, check_pass=7, jrt_run_pass=3`，与提案 §5 逐行一致 |
| `cd compiler && node src/jenny.ts grammar-check` | 通过（142 产生式 / 49 关键字 / 14 级优先级，零漂移） |
| `cd compiler && node src/jenny.ts diag-check` | 通过（134 码 / 20 别名 / 23 panic 名，零漂移） |
| `cd compiler && node src/jenny.ts attr-check` | 通过（11 属性，零漂移） |
| `cd compiler && node src/jenny.ts builtin-check` | 通过（54 类 / 3 错误 / 50 常量 / 352 方法，零漂移） |
| `cd compiler && node tools/regress.ts --catalog` | 通过（出处 309 个 ID = 清单 309 个 ID，一致） |
| `cd compiler && node tools/docs_links.ts` | 本任务新增文档断链 **0** 处（全仓基线 110 个 / 44 种文件名） |
| 只改提案/探针/日志/交接/台账，未动 `compiler/`、`library/`、现行规范、语料、生成物 | 是（`git status` 核验） |

## 4. 没做 / 交接

- 按交接单要求，未修改任何现行规范卷、编译器源码、语料、生成物与 `library/`；未讨论用户超 trait（`P-31` #18 已定）；未展开 `dyn A + B` 特征对象组合设计。
- 请验收线重点复核：① 52 个探针在 `678b1b3b` 上的实测结论；② §4.3 禁止位置诊断码分工（特别是 #5 `impl EH for S` 报 `E0511` vs `E0343`）；③ §4.4 单成员别名（4A）关闭 `D220` 的方案与 §6 全链路触点（尤其 `borrow_cfg`、`predicates`、`effect_inferencer`、`gen.ts`）；④ §9 全部 10 项待裁定项是否齐备。
