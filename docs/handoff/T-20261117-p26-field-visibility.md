# T-20261117-p26-field-visibility：P-26 结构体字段可见性落地

- **来自 / 交给：** claude-acceptance → claude-code（实施方由用户调度，可以改派）
- **分支和起点：** 由用户定。建议排在 `S2.3` 之后，开工时从 `develop` 的最新提交拉新分支 `P26`，起点写进日志（`S2.2` 已于 2026-11-17 快进合入 `develop`）。
- **开工条件：** P-27、P-28 两单已验收（三单都改 next/00 附录 A 与 next/08，不并行）。如果用户决定提前到 `S2.3` 之前，同样要排在 P-28 之后。
- **规范变更级别：** A（已拍板）。按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步，在一个切片里同批切换规范、生成物、编译器、语料。提案 §8 的“步 0（规范）”与“步 1（编译器 + 语料）”合成本单，中间不留“规范已改、编译器未改”的提交态。
- **依据：**
  - [P-26](../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md) `v2`：§3（`FV-1`～`FV-13`）、§4（`.jni` 配合）、§6（正反例表）、§7（落地触点）、§8（实施拆分）、§10（回测反查）；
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

---

## 派发前基线核对（2026-11-26，`claude-code`；基线 `develop` @ `109a9e4d`）

本节只补起草后的基线变化，正文不改。两项口径待用户在批前审阅时确认（见批次 [`plan.md`](../orchestrator/batches/B-20261126-p26-field-visibility/plan.md) 附 1“开跑前需要你确认”），确认结果另行追加在本节之后。

1. **执行方式：** 改为编排批次 `B-20261126-p26-field-visibility`，`agy-code`（`gemini-4-neon-high`）实施 → `claude-acceptance`（`opus-high`）验收。编排器从最新 `origin/develop` 建 `orch/T-20261117-p26-field-visibility`，不再用“来自 / 交给”一行写的手动分支 `P26`。**带第 0 步**（设计卡 + 正交扫描 + 影响面重测），实施时限 120 分钟、验收 60 分钟。“完成后”第 3 条按编排模式执行：提交到工作分支，由编排器推送，不手动 `git push`。
2. **开工条件已满足：** P-27、P-28 已于 2026-11-19 验收合入。`S2.3` 正在收口（`S2.3-3`），用户 2026-11-26 定本单与 `S2.3-3` 后半段并行；两单可能都改 `docs/design/specs/tests/regression_catalog.md`，后合入的一方手工合并。
3. **站点位置（函数名不变，`decl_check` 已拆成多文件）：**
   - `checkFieldAccess`、`checkMethodOrAssocCall`：`verify/decl_check/member_access.ts`；
   - `lvalueType`、`memberTyOf`：`verify/decl_check/call_sig.ts`；
   - `checkConstruct`、`checkPattern`：`verify/decl_check/patterns.ts`；`bindPattern`：`verify/decl_check/synth.ts`；
   - `memberVisible`：`verify/decl_check/context.ts`；`delegate` 相关：`verify/decl_check/decl_rules.ts`、`bounds.ts`；
   - `mergePairedAst`：`module/package.ts`；配对一致性比较：`frontend/blueprint_signature.ts`；`parseVariant`：`syntax/core_decl/index.ts`；
   - 可见性唯一定义处：`resolve/module_paths.ts` 的 `canSee`。
4. **产生式总数：** P-35 删了 `ArenaArgs` 与 `Brand`，现在是 **141**，加 `VariantField` 后为 **142**（不是 §1 写的 142 → 143）。要改的断言在 `compiler/tests/grammar/run_tests.ts`（第 38～39 行）与 `compiler/tests/parser/run_tests.ts`（第 54～57 行），另加 `grammar/production_probes.ts` 的识别谓词与 `core_decl` 的 `covers`。
5. **码号：** `E0519` 仍空（next/08 最后一个是 `E0518`）。`E0116`、`E0117` 已被 P-29 预定（数字成员访问、用户代码写 `...T`），本单如需新 `E01xx` 码取其后的空号。
6. **Arena 品牌已随 P-35 废除：** “停止条件”第 3 条里“arena 品牌宿主”的担心不再存在。但宿主形态多了几种字段投影，正交扫描要覆盖：`@safe` 下 `arena` 指针直访字段 `p.x`、`borrow` / `borrow(mut)` guard 透明投影 `g.x`、`heap T` 接收者自动脱壳读字段、可空链与别名。
7. **配对 `struct` 现状（实测，待用户确认口径）：** 2026-11-18～19 的配对一致性裁定（台账 `D194`～`D199`、`D211`，提交 `642ba17f`、`73d9ecc5`）已在 surface/02 §1 与 `frontend/blueprint_signature.ts` 落地：
   - `.jn` 重述 `struct` 字段不一致报 `E0114`；
   - `.jn` 多出未声明的 `pub struct` 报 `E0115`；
   - 合并以 `.jni` 为准；
   - 字段可见性两边都写且不同报 `E0114`，`.jn` 不写则沿用 `.jni`。

   这与提案第 12 项“复用 `E0317`”不同，按铁律 1 交用户确认（建议以现行 surface/02 §1 为准）。确认前不动这部分。`D77` ②③ 按现状已经完成。
8. **`D77` ① 现状（实测，待用户确认范围）：** `.jni` 的 `jenny_decl` 里写无修饰符的 `fn`、`struct`、`enum` 都零诊断（surface/02 §1“严禁出现”没有任何检查）。全仓命中：`library/builtin/` 19 处 `@builtin` 内部声明，以及 P-26 自己的 2 个探针件（`probes/same/c.jni`、`v2/fx/app/lib/pj.jni`）。建议对全部顶层声明统一检查、`@builtin` 内建蓝图豁免，新码第 0 步取号。
9. **复现件已不能直接用：** `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/ps.jn` 故意写了与 `.jni` 不一致的 `struct`，在今天的编译器上整个 `lib` 包都报 `E0114` / `E0115`，`run_rows.py` 的 57 行全部被这两条诊断淹没。第 0 步重测影响面与逐行现状时，把夹具复制到本单 `docs/tests/<日期>_p26_step0/` 下，并拆掉 `ps` / `pj` 的干扰；原证据目录不改。影响面数字（提案 §2）以 `impact_scan` 在新基线上重测为准。
10. **门禁分档：** 实施自检跑 `regress` 与 `--catalog`（不跑 `--full` / `--with-cli`）；`--full` 由验收线跑。§3 的两个种子 `fuzz`、`impact_scan` 门禁与 `--allow-vnext` 两遍照旧。
11. **验收流程：** 本批由新起的编排器后台进程运行，验收线在 `orch/T-20261117-p26-field-visibility-acc` worktree 里自己提交（`T-20261126-orch-acceptance-self-commit`，已合入）。

### 用户已定（2026-11-26，批前审阅，按建议拍板）

1. **配对 `struct` 一致性以现行 surface/02 §1 为准**，不改用提案第 12 项的 `E0317`：
   - `.jn` 重述的 `struct` 与 `.jni` 不一致报 `E0114`，`.jn` 多出未声明的 `pub struct` 报 `E0115`，合并以 `.jni` 为准；
   - 字段可见性 `.jn` 可省略、沿用 `.jni`，两边都写须一致，否则报 `E0114`。
   - 本单只补现行比较里还缺的成分（第 0 步核对字段默认值、`invariant`；缺的按 `E0114` 补）。`D77` ②③ 按现状视为已完成，验收时核对后关闭。
   - 规范同批改动：P-26 §4.5 的“复用 `E0317`”不写进现行规范；surface/02 §1 的配对规则不改码，只在“类型体”一条补字段可见性、默认值、`invariant` 的说明（与现行实现一致）。
2. **`D77` ①：** surface/02 §1“`.jni` 严禁出现无修饰符声明”对**全部顶层声明**统一检查（`fn`、`struct`、`enum`、`error`、`trait`、`type`、`const`、`static`），不只 `struct`；`struct` 内的字段不在此限（无修饰符字段即模块内私有，P-26 第 3 项）。
   - `library/builtin/` 的 `@builtin` 内建蓝图豁免。
   - 新登记一个码：第 0 步按 next/08 取 `E0117` 之后的空号，名字建议 `…_PRIVATE_ITEM_IN_BLUEPRINT`，先在注册表登记再用。
   - P-26 自己的两个探针件（`probes/same/c.jni`、`v2/fx/app/lib/pj.jni`）是历史证据，不改；本单在 `docs/tests/<日期>_p26_step0/` 下的副本里按新规则调整。

## 第 0 步核对补充（claude-acceptance，2026-11-26）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 撤回变异第 5 刀（mergePairedAst 退回以 .jn 为准）：E0114 已逼两侧一致，只靠配对单元内的探针，这一刀可能不红。要补一个“下游导入依赖 .jni 独有信息”的跨模块探针，例如 .jn 重述 struct 时省略字段 pub（沿用 .jni 的 pub），或省略 .jni 已写的默认值；下游模块读这个字段、构造时省略这个字段都应零诊断。用这个探针确认这一刀变红。
- §4.2 撤回清单缺 FV-3 第 7 类 delegate：补一刀“ImplDecl 的 DelegateClause 不调 checkFieldVisible”，在 --allow-vnext 下验证变红。decl_rules 给 delegate 目标新增的 E0339 存在性检查，在日志的新增拒绝口径里单列，依据写 FV-3“先判存在、再判可见”，并用 --allow-vnext 的 impact_scan 实测为 0 佐证。
- 设计卡写明使用点模块键的取法：取表达式所在文件的模块键（modKeyIn(当前文件, headKey)）。另补两组探针：① .jni 的 jenny_test 区读写本模块私有字段，在包模式和无包直检（sema/check 中 pkg === null）两个入口都零诊断；② 依赖模块的实现经 checkDeclRulesWithIndex(depImpl, …) 定型时，按依赖自己的模块判可见，不误用入口模块。
- ModulePaths.canSee 改为复用 canSeeInModule 时，顶层声明的可见性必须保持逐字不变。原 canSee 对无修饰符恒返回 false，pkg 按 currentPkg 比较（区分 null 与空串）；canSeeInModule 写的是“pkgId 非空且相等”。实施时逐项核对两者在无清单模式（pkgId 为空串）和未盖章文件上是否等价，不等价就保留原比较式，或在日志写明差异与依据；impact_scan 零意外作为佐证。
- isFieldVisible 先对 pub 字段短路返回 true，再查 structModKeys。缺键时失败关闭（判不可见），只作用于非 pub 字段，避免内建 Range 或将来合成的结构体的 pub 字段被误报。
- regress 若因 E0519 / E0118 让 compiler/tests 下 .ts 测试脚本的内嵌源码变红（impact_scan 不覆盖这些），改写时逐条列进日志的“测试改写”一节，说明属于预期的语义收紧，不是回退。
- surface/02 §1 补写“类型体”条时，invariant 的“.jn 可省略、写出须一致、不可单方面新增”引现行 §1 的“契约免重复”条为依据；字段默认值的同款口径引 P-26 §4.5 12a；字段可见性引用户 2026-11-26 第 1 项。不另起新表述。
- FV-3 第 3 类明列了 new stack 的操作数，探针矩阵补一例 new stack T { … } 命名或省略不可见字段（如在门禁内，就放在 --allow-vnext 下），确认它和 new heap 走同一个 checkConstruct。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent**：`agy-code`（2026-11-26）
- **核心提交**：`67b077a4`（`feat(spec+compiler)`：规范、生成物、编译器实现、75 条新增语料、单测与回测清单）+ 收尾文档提交（见任务日志与 `git log`）
- **完成内容**：
  1. **规范与生成物**：更新 [`surface/02`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)（§1 表与类型体 `struct` 字段可见性/默认值/`invariant` 条款、新增 §1.1 `FV-1`～`FV-13`、§4.3、附录 A）、[`next/00`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)（附录 A 拆分 `VariantField`）、[`next/08`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)（登记 `E0118_PRIVATE_ITEM_IN_BLUEPRINT` 与 `E0519_FIELD_NOT_VISIBLE`，扩展 `E0114` 说明）、[`next/10`](../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)（§0 布局字段可见性注记）；运行 `grammar-sync` 与 `diag-sync`，四项 `*-check` 零漂移；
  2. **编译器实现（全为根本解决，零临时补丁）**：在 `resolve/module_paths.ts` 新增 `canSeeInModule`（保留 `ModulePaths.canSee` 原式逐字等价）；在 `decl_index.ts` / `context.ts` 落地 `structModKeys`、`isFieldVisible`（`pub` 短路、非 `pub` 缺键失败关闭）与 `checkFieldVisible`；打通 `E0519` 七类受控站点（读、写、`FV-5(b)` 构造、`11a` 解构、函数类型字段调用、类型集全候选投影、`delegate` 存在性与可见性）；在 `syntax/core_decl/index.ts` 落地 `parseVariantField`（`E0105`）；在 `blueprint_signature.ts` 补齐配对 `struct` 字段可见性/默认值/`invariant` 一致性（`E0114`）；在 `syntax_checker.ts` / `sema/check.ts` / `check_file.ts` 落地 `E0118` 覆盖 8 类顶层声明并保证直检 `.jni` 单报不偏移；连带修复 `AssignStmt` `heap Alias` 展开（C3）与 `Self` 读展开；
  3. **语料、单测与第 0 步 8 项补充**：新增 75 条规范语料（`E0519-N1`～`N42` / `P1`～`P12`、`E0118-N1`～`N8` / `P1`、`E0114-N36`～`N41` / `P21`、`E0105-N22`～`N25` / `P3`），迁移 `E0513-P1/lib/ty.jn` 补 `pub`，新增 `diagnostics/run_tests.ts` 直检 `.jni` 与 `jenny_test` 包模式/无清单模式单测，逐项落实第 0 步核对全部 8 项补充；
  4. **提交态实测验证（导出副本 `67b077a4`）**：`regress.ts` **41/41 通过**、`--catalog` **309/309 一致**、`spec_corpus` **2288 条（run 2259/2259）**、E23/E24 **0/0 健全性缺陷**、新种子 fuzz `941491000` & `941491001`（各 3000 次）**0/0 健全性缺陷**、`patch_census` **+0 净变化**、默认与 `--allow-vnext` 双遍 `impact_scan` 均为 **8/0/10 零意外**（`library/`、`benchmarks/` 零新增诊断）、**11/11 撤回变异全部变红**；
  5. **台账与提案**：[`docs/ledger/compiler.md`](../ledger/compiler.md) `D61` / `D77` 推进至 `待验收`（轨迹追加“已修，待验收线关闭”；`D76` 保持开放不动）；[`P-26`](../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md) 卷首与 [`proposal/README.md`](../design/specs/proposal/README.md) 同步为实施完成、自检通过待独立验收；详细记录见 [`docs/log/tasks/T-20261117-p26-field-visibility.md`](../log/tasks/T-20261117-p26-field-visibility.md)。
- **未做 / 交接**：`D76`（方法可见性，另案）；`invariant` 全 `pub` 警告（P-26 #10 暂不加）；`regress --full` / `--with-cli` 按交接单第 10 条留验收线执行。

## 验收结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-11-26），验收对象 `9700a7e6`，报告 [`2026-11-26_p26_field_visibility_acceptance.md`](../tests/2026-11-26_p26_field_visibility_acceptance.md)
- **门禁（主控实测）：** `regress --full` 41/41、`--catalog` 一致、`patch_census` 净 0、`impact_scan` 预测外变化 0、新种子 `941491002` 健全性缺陷 0 / 0
- **撤回变异：** 验收线自做 6 刀，W1（`pkg` 同包比较）、W2（FV-5(b) 取代 `E0314`）、W3（配对字段可见性）、W5（类型集全候选）精准变红；W6（`Self` 宿主分支）只有留出探针变红，W4（`@builtin` 豁免）在用户代码里不可达，均记为告知项
- **留出探针：** 五维 50 格，待验提交 50/50 符合；基线上 14 条正例一致，36 条反例全部漏报
- **修法性质：** 全部根本解决，无临时措施
- **台账 / 提案：** `D61`、`D77` 追加“已验收（根本）”；P-26 状态追加“已验收”；新登记 `D284`（`impl` 内 `other: Self` 读字段报 `E0348`，基线既有能力缺口，不阻塞本单）
