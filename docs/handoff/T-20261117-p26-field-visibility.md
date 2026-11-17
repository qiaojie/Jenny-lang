# T-20261117-p26-field-visibility：P-26 结构体字段可见性落地

- **来自 / 交给：** claude-acceptance → claude-code（实施方由用户调度，可以改派）
- **分支和起点：** 由用户定。建议排在 `S2.3` 之后，开工时从 `develop` 的最新提交拉新分支 `P26`，起点写进日志（`S2.2` 已于 2026-11-17 快进合入 `develop`）。
- **开工条件：** P-27、P-28 两单已验收（三单都改 next/00 附录 A 与 next/08，不并行）。如果用户决定提前到 `S2.3` 之前，同样要排在 P-28 之后。
- **规范变更级别：** A（已拍板）。按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步，在一个切片里同批切换规范、生成物、编译器、语料。提案 §8 的“步 0（规范）”与“步 1（编译器 + 语料）”合成本单，中间不留“规范已改、编译器未改”的提交态。
- **依据：**
  - [P-26](../design/specs/proposal/struct_field_visibility_proposal.md) `v2`：§3（`FV-1`～`FV-13`）、§4（`.jni` 配合）、§6（正反例表）、§7（落地触点）、§8（实施拆分）、§10（回测反查）；
  - **附录 C（12 项拍板）与 C.2 执行约束**、附录 E.3（`E-N1`～`E-N3` 防坑）；
  - 台账 `D61`（本单关闭）、`D77`（①②③ 同单补齐）；`D76`（方法可见性）**不做**。
- **必读：** [实施 SOP](../rules/implementation_sop.md) §4.1、§5（G2 的成对同构探针）；surface/02 §1、§4.3、§5；next/00 附录 A 的 `ErrorVariant` / `EnumVariant` / `FieldList`。

## 1. 起草后基线的变化（开工前先对一遍）

- 提案 §7 的行号都是 `42a920b` 的，以函数名为准：`checkFieldAccess`、`lvalueType`、`checkConstruct`、`checkMethodOrAssocCall`、`memberTyOf`、`checkPattern` / `bindPattern`、`mergePairedAst`、`parseVariant`。
- `D74`、`D80`、`D82` 已关闭：结构体模式的字段名检查（`FV-12` 的挂载点）与变体默认值都已就位。
- `handle(own) T` 已随 `S2.2` 放开。§6.4 第 37 行（唯一所有者字段的覆写与可空 `.take()`）直接用真实 `handle(own) T` 写正反例（附录 C.2 第 3 条）。
- `E0519` 目前空着（next/08 登记到 `E0518`）。开工时再查一次，被占用就顺延取下一个空号（附录 C 第 4 项）。
- `GRAMMAR_CHECKLIST.md` 已改为按证据生成（`D163`）。新增产生式 `VariantField` 后，产生式总数 142 → 143，要同时改：
  - `production_probes.ts`：登记新产生式的识别谓词，否则 `grammar-check` 自检会报缺；
  - `coverage_table`；
  - `core_decl` 的 `covers`；
  - `tests/parser/run_tests.ts` 与 `tests/grammar/run_tests.ts` 里的产生式总数断言。
- 影响面数字（提案 §2：834 个单元，只有 `E0513-P1` 要补 `pub`）是 `42a920b` 时的，开工时用 `impact_scan` 重测。

## 2. 要做什么

### 2.1 规范与生成物

按 §7“规范卷 / 真值源”两行与附录 C：
- **surface/02：**
  - §1 加字段一行；“无修饰符 `.jni` 严禁出现”限定到顶层声明；
  - 新增字段可见性小节（`FV-1`～`FV-13`）；
  - §4.3 门面重导出补“字段仍按声明模块判”；
  - 配对 `.jni` / `.jn` 的 `struct` 规则（第 12 项）。
- **next/00 附录 A：** 按 `E-N1` 的最简改法，`FieldList` 改引新产生式 `VariantField = Ident , ":" , TypeExpr , [ "=" , Expr ]`，一处同时覆盖枚举与错误两类变体。结构体的 `FieldDecl` 不改，加旁注。
- **next/08：** 登记 `E0519_FIELD_NOT_VISIBLE`。配对声明不一致复用 `E0317`，不另立码。
- **next/10：** 布局栏加一句“无修饰符字段是私有字段”。
- 跑 `grammar-sync`、`diag-sync`，四个 `*-check` 都要过。

### 2.2 编译器

按 §7“编译器”各行，规则唯一定义处是 `resolve/module_paths.ts` 的可见性查询（复用 `canSee`），各站点只调用它：
- **读：** `checkFieldAccess` 的用户结构体分支与类型形参（类型集候选逐个判）分支；
- **写：** 按 `E-N2`，`lvalueType` 保持纯定型，“先判存在（`E0339`）、再判可见（`E0519`）”挂在 `AssignStmt` 的单趟段循环里，一条赋值只报一次；
- **构造：** `checkConstruct`（含 `new` 的操作数、`FillInit`）按 `FV-5(b)`；
- **函数字段调用：** `checkMethodOrAssocCall` 的结构体宿主分支；`memberVisible` 只管存在，不混入可见性；
- **取字段类型：** `memberTyOf` 只定型不报错，被拒节点仍按声明类型定型（保持 E36 全树定型）；
- **模式：** `checkPattern` 结构体分支按 `11a`（省略不可见字段合法且保持穷尽，点名才报）；
- **配对：** `mergePairedAst` 改为以 `.jni` 为准并逐项核对，不一致报 `E0317`（第 12 项）；同时补 `D77` ①②；
- **变体载荷：** `parseVariant` 改用不带可见性的字段解析；变体载荷写 `pub` / `pkg` 报 `E0105`；
- 所有权检查、`jrt` 不改（可见性在它们之前判定，`FV-11`）。

### 2.3 语料与测试

- `spec_corpus/E0519/`：§6 每个“拒绝”行一个反例，每个关键“接受”行一个正例。用多模块、带依赖包的目录单元，覆盖七类站点（读、写、构造、模式、函数字段调用、类型集投影、`delegate`）、`new heap`、`fill` 字段名、私有唯一所有者字段的覆写与 `take`。
- 配对声明（不一致 / 一致 / 只在 `.jni`）与变体载荷写 `pub` 的反例。
- 既有 `E0513-P1` 给 `W.n` 加 `pub`：它测的是孤儿规则，不是字段封装。
- **成对同构探针**（SOP G2）：每个站点一对“可见 / 不可见”，另加一对“同包异模块 `pkg` / 无修饰符”，验证 `FV-7`（`impl` 不带跨模块特权）。

## 3. G4 与验收口径

- **常规：**
  - 提交态导出副本上 `regress`、`--catalog`；
  - 四个 `*-check`；
  - `patch_census` 对本单起点；
  - 两个没用过的种子 `fuzz --n 3000`；
  - `impact_scan` 门禁与 `--allow-vnext` 各一遍。
- **`impact_scan` 判据：**
  - **新增拒绝：** 只能是跨模块访问无修饰符 / `pkg` 字段（`E0519`）、配对声明不一致（`E0317`）、变体载荷写可见性（`E0105`），逐条列出；
  - `library/`、`benchmarks/` 里出现新增拒绝就停下报告：提案 §2.4 实测这两处为 0；
  - **新增接受：** 0；
  - 判据之外的差异都停下。
- **撤回变异（每刀单独）：**
  - 读站点不判；
  - 写站点不判；
  - 构造按 `FV-5(a)`（不可见字段一律禁省略）；
  - 模式点名不可见字段不报；
  - `mergePairedAst` 退回以 `.jn` 为准；
  - `impl` 带跨模块特权；
  - 类型集投影不判。

## 不做什么

- 不做 `D76`（方法 / 关联函数 / 结构体 `const` 的可见性，附录 C 第 6 项另案）；
- 不做 `invariant` 全公开字段警告（第 10 项“后续再定”）；
- 不改 `library/`、`benchmarks/` 源码（§2.4）；
- 不改 `jrt`；
- 不缩小范围，工作量超出预期先问。

## 停止条件

- `impact_scan` 判据之外的差异，或 `library/` / `benchmarks/` 出现新增拒绝；
- 撤回变异有一刀不红；
- 提案条文与开工时的现行规范冲突：`S2.3` 若先落地，留意 arena 品牌宿主等结构体字段规则；
- E36 全树定型或 E34 能力缺口门禁变红。

## 完成后

1. 任务日志 `docs/log/tasks/T-20261117-p26-field-visibility.md`：修复表与修法性质、先红格数、G4、撤回变异、基线变化；按 SOP 更新回测清单与 `regression_catalog.md`。
2. 提案卷首与总表状态改为“已合入，待独立验收”；台账 `D61`、`D77` 改“已修，待验收线关闭”；本文末写“完成情况汇总”。
3. 提交带 `Agent:`、`Task:`，不推送。状态只写到“自检通过，待独立验收”。
