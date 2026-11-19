# T-20261119-d221-trait-bound-alias-proposal：起草 P-32 trait 约束别名提案（台账 `D221`）

- **来自 / 交给：** claude-acceptance → antigravity（用户 2026-11-19 指定）
- **分支和起点：**
  - 从本交接单所在的提交拉新分支 `P32`，起点写进日志。
  - 只改 `docs/design/specs/proposal/` 与新建的探针目录，不改 `compiler/`、`library/`、现行规范卷、语料和生成物。
  - `P31-1` 分支上 `antigravity-noen` 的返工还在进行，不要碰。
- **规范变更级别：** A（新语法、新语义）。本单只做[规范变更 SOP](../rules/spec_change_sop.md) §3 第 1 步“提案”。写完交验收线独立评审（第 2 步），再交用户拍板。
- **依据：**
  - 台账 `D221`（提案候选）、`D220`（`type E = Eq` 声明处不报错）；
  - P-31 附录 C.3（#18：用户代码不开放超 trait，组合约束写 `+`；约束别名承接“少写约束名”的需求）；
  - next/00 第 576 行 `TypeAliasDecl`、第 626～628 行 `TypeParamConstraint` / `TypeUnionBound` / `TraitBounds`；
  - next/01 §1.1（类型集别名，用在值位置报 `E0343`）；
  - P-17 `v9`（类型集与 `+` 交集、空集报 `E0515`）；
  - surface/02 §1（配对 `.jni` / `.jn` 重述类型别名须一致，`D211`）。
- **现状探针：** `docs/tests/2026-11-19_p31_1_acceptance_probes/` 的 `a01_trait_alias_plus`（报 `E0105`）、`a02_trait_alias_single`（声明处不报错，用时报 `E0515`）。

## 背景

- 用户代码不开放超 trait 后，组合约束要写成 `T: Eq + Hash`，多处重复时比较啰嗦。
- 约束别名让 `type EH = Eq + Hash` 之后可以写 `T: EH`，语义是在约束位置原样展开。
- 它不带实现义务、约束传导、循环 / 菱形继承和 `dyn` 虚表问题，规则量远小于超 trait。

## 要做什么

写提案 `P-32`（文件名自定，放在 `docs/design/specs/proposal/`），并在该目录的总表登记。按 SOP §3 第 1 步的 8 项写全，下面是必须覆盖的内容。

### 1. 语法

- 首选方案：扩充 `TypeAliasDecl`，右边允许写约束组合（`Eq + Hash`、`Int + Hash`）。
- 与 `trait EH = Eq + Hash` 这类专门语法对比优劣（对心智负担、与类型集别名的对称性、解析歧义），放进待裁定项并给出建议。
- 同一条别名里能否同时出现 `|` 与 `+`（如 `i32 | i64 + Hash`）。若允许，优先级怎么定；建议禁止混写，并给出报错方式。
- next/00 产生式改法写成可直接落地的 EBNF，说明 `grammar-sync` 的影响。

### 2. 语义（规则写全）

1. **展开：** 别名只在约束位置（`<T: …>`、`impl<T: …>`、trait 关联类型约束等，逐一列出）原样展开；别名套别名逐层展开；循环引用报错。
2. **成员：** 允许哪些名字（用户 trait、内建 trait、标记 trait、类型集别名、带类型参数的 trait），每类说明。
3. **禁止位置：** 用在值类型位置（变量、参数、返回、字段等）、`dyn EH`、`impl EH for S`（别名不能被实现）、`sizeof` / `typeid` 等，各报什么诊断。优先复用现有码（如 `E0343`），新码要说明理由并按 next/08 登记。
4. **单成员别名：** `type E = Eq` 在新规则下是否合法（是单成员约束别名，还是报错）。这直接决定 `D220` 怎么修，两种结论都写清对 `D220` 的影响，给出建议。
5. **带类型形参的别名**（`type CmpWith<T> = …`）：是否支持；不支持就写明报错。
6. **空集：** 展开后与类型集求交为空时，沿用 P-17 的 `E0515`。
7. **模块与可见性：** 导出、导入、跨模块同名的处理。
8. **配对：** `.jni` 声明、`.jn` 重述时须一致，口径同 `D211`（按展开后的约束集合比较，还是按写法比较，二选一给出建议）。
9. **诊断显示：** 报错时显示别名还是展开后的约束，或两者都显示。

### 3. 正反例表

每行写“现状（检查器 / `jrt`）”与“落地后（检查器 / `jrt`）”，现状要实测。至少覆盖上面 9 条，每条有正例和反例；正例用 `mode: run` 写法并断言值。探针放在新建目录 `docs/tests/2026-11-19_p32_trait_alias_probes/`，附 README 和复现命令。

### 4. 其余必写项

- A / B / C 取舍（[`lessons.md`](../rules/lessons.md) 第 1 条）；
- 落地触点清单：规范卷、真值源与生成物、编译器（解析器、名字解析、`decl_check` 约束检查）、语料、诊断文案，逐项列出；
- 实施拆分与排期依赖：与 `P31-2` 是否冲突；`D220` 是并入还是先修；
- 回测反查（回测清单 §2）；
- 待裁定项一次列完，每项给出建议。

## 不做什么

- 不重新讨论用户超 trait（P-31 #18 已定）。
- 不改编译器、现行规范卷、语料、`library/`。
- 不扩到“trait 对象组合”（`dyn A + B`）。如果认为有必要，只在待裁定项里提一句，不展开设计。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261119-d221-trait-bound-alias-proposal.md`，在本文末写“完成情况汇总”。
2. 台账 `D221` 的状态补记“提案 `P-32` 初稿已完成，待独立评审”。
3. 提交带 `[antigravity]` 前缀和 `Agent: antigravity`、`Task: T-20261119-d221-trait-bound-alias-proposal` 标记，不推送。
4. 状态写到“初稿完成，待独立评审”。日志、交接汇总、台账三样都更新后再报完成。

---

## 完成情况汇总

- **状态**：**初稿完成，待独立评审**（`antigravity`，2026-11-19）
- **分支与起点**：分支 `P32`，起点提交 `678b1b3b`（未碰 `P31-1` 分支及 `compiler/`、`library/`、现行规范卷、语料、生成物）
- **交付物**：
  1. 提案 [`docs/design/specs/proposal/trait_bound_alias_proposal.md`](../design/specs/proposal/trait_bound_alias_proposal.md)（`P-32 v1`），已登记到 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md) 总表（总数 32 份）；
  2. 探针目录 [`docs/tests/2026-11-19_p32_trait_alias_probes/`](../tests/2026-11-19_p32_trait_alias_probes/README.md)（52 个探针、`run_probes.mjs`、基线实测 `results_current.txt` 与复现说明）；
  3. 任务日志 [`docs/log/tasks/T-20261119-d221-trait-bound-alias-proposal.md`](../log/tasks/T-20261119-d221-trait-bound-alias-proposal.md)；
  4. 台账 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md) `D221` 已更新为“提案 `P-32` 初稿已完成，待独立评审”。
- **要点**：
  - 语法首选扩充 `TypeAliasDecl`（`type EH = Eq + Hash`、`type IntHash = Int + Hash`），对比 `trait EH = ...`，推荐禁止同条混写 `|` 与 `+`（针对性 `E0105`），保持 142 产生式 / 49 关键字不变；
  - 语义 9 条与正反例表逐条覆齐（含 `mode: run` 断言值正例、跨模块同名异源与配对 `.jni`/`.jn` 探针），优先复用 `E0342`/`E0343`/`E0504`/`E0511`/`E0515`/`E0339`/`E0346`/`E0114`/`E0115`，不新增诊断码；
  - 实测基线检出 `D220` 在值位/`dyn`/`impl` 零诊断漏放（`r4_03`/`r4_04`）、`AssocTypeDecl` 约束未检（`c03`）、泛型 trait `sigCompat` 未代入形参（`c04`）与裸 trait 值位漏报（`c07`），连同全部 10 项待裁定项一并呈报评审与用户拍板。
