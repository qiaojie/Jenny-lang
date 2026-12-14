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
- **现状探针：** `docs/design/archive/v0.2-acceptance-probes/2026-11-19_p31_1_acceptance_probes/` 的 `a01_trait_alias_plus`（报 `E0105`）、`a02_trait_alias_single`（声明处不报错，用时报 `E0515`）。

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

每行写“现状（检查器 / `jrt`）”与“落地后（检查器 / `jrt`）”，现状要实测。至少覆盖上面 9 条，每条有正例和反例；正例用 `mode: run` 写法并断言值。探针放在新建目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/`，附 README 和复现命令。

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

- **状态**：**`v2` 已按附录 B 修订闭环，待验收线定点复核**（`antigravity`，2026-11-19；`v1` 初稿同日提交 `be73e55b`，`claude-acceptance` 独立评审提交 `85314a12` 记入附录 B）
- **分支与起点**：分支 `P32`，起点提交 `678b1b3b`、`v2` 基于 `85314a12` 修订（未碰 `P31-1` 分支及 `compiler/`、`library/`、现行规范卷、语料、生成物）
- **交付物**：
  1. 提案 [`docs/design/archive/v0.2-working-specs/proposals/trait_bound_alias_proposal.md`](../design/archive/v0.2-working-specs/proposals/trait_bound_alias_proposal.md)（`P-32 v2`，保留附录 B 原文不动，新增附录 C 对账表），已同步更新 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md) 总表；
  2. 探针目录 [`docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/README.md)（共 55 个探针：`v1` 52 个 + `v2` 增补 `c08`/`c09`/`c09b` 3 个、`run_probes.mjs`、基线实测 `results_current.txt` 与复现说明）；
  3. 任务日志 [`docs/log/tasks/T-20261119-d221-trait-bound-alias-proposal.md`](../log/tasks/T-20261119-d221-trait-bound-alias-proposal.md)；
  4. 台账 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md) `D221` 已更新为“提案 `P-32 v2` 已按附录 B 修订，待验收线定点复核”，并新登记 `D227`（无 `.jni` 公开声明引用私有类型的一般性议题）。
- **`v2` 修订要点（逐项闭环附录 B 3 Major / 5 Minor）**：
  - **M1**：全部既有缺陷改引台账编号 `D222`（`c03`）、`D223`（`c04`）、`D224`（`c07`）、`D226`（`r7_01`/`r7_02` 截断）与 `D220` 补登（`r4_03`/`r4_04`）；#10 拆为 #10a（与 P-32 解耦，推荐 `D222`+`D224` 独立小单先修，`D223` 另案）与 #10b（不扩到 `dyn A + B`）；
  - **M2**：删除所有平行 `Ord ⇒ Eq` 硬编码，统一改为读取 `P31-2` 的 `BASE_BUILTIN_INDEX.traitSupertraits`；§7.2 排期改为**必须排在 `P31-2` 之后**；
  - **M3**：核查现行规范与编译器并增补探针 `c08_ctrl_pub_sig_priv_type.jn` 实测单文件 `pub struct`/`pub type`/`pub fn`/`pub fn<T: PrivTr>` 引用私有声明零诊断通过，确认无一般性规则且 `E0504` 仅管跨模块导入；#7 改推荐 **7B**（靠 `.jni` 隔离，不为别名单开特例、不借用 `E0504`），一般性议题另登 `D227`；
  - **Minor 1～5**：#2 与 `D225` 合并裁定使约束位与别名位同口径（推荐 **2B** `TypeUnionBound + TraitBounds` 保留 `E0515-P6`，备选 2A 两处同禁）；#5 5A 维持 `impl Int for S` 为 `E0343`、仅约束别名 `impl EH for S` 用 `E0511`（附 5A′ 既有语料/快照零影响实查）；§4.1 统一“8 类语法位置”；增补 `c09`/`c09b` 实测 `type MyInt = SignedInt` 端到端通过作为 3A 对称依据；§6.3 与 §7.1 第 0 步明确新建共享模块 `compiler/src/verify/bound_alias.ts` 及跨子系统集成单测。

---

## 定点复核结论（claude-acceptance，2026-11-19）

- **结论：** `v2` 定点复核通过（提案附录 D），待用户拍板。
- **编号更正：** `v2` 新登记的“公开声明引用更窄可见性类型”与 `P31-2` 分支上已用的 `D227` 撞号，改为 **`D228`**。本文和任务日志里写的 `D227` 指的就是 `D228`。
