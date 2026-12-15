# P-30：`@spin` 编译期代码纺纱与 `const fn` / `const { ... }` 编译期求值完整提案（`v2`）

- **提案编号**：`P-30`
- **版本**：`v2`
- **提案级别**：A 级（跨核心语义、表面文法、泛型特化、编译期常量求值与 `.spun` 两阶段代码生成架构的语言设计提案）
- **状态（2026-12-15 切片 4 实施完成）**：🔎 切片 4（`S3-Spin-4`：`@spin fn<T>`、`@spin for $k`、`@spin error("literal")`、`.spun/` 五步两阶段管线、F.6 五项共享契约、`E0356`/`E0521`/`W0309` 与 `R19` 专章收口）实施单 `T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 自检通过，待独立验收（`P-30 v2` 全部 4 切片齐备）。
- **状态（2026-12-13 切片 3 实施完成）**：🔎 切片 3（`S3-Spin-3`：`const fn` / `const { ... }` 统一 `ConstEval` 引擎、标量原语 `const` 资格、`E0355_SPIN_EVAL_ERROR` 与 `jrt`/C99 双后端差分 + 闭环 `G-65`）实施单 `T-20261213-s3-spin-3-const-fn-eval-g65` 自检通过，待独立验收；`S3-Spin-4` 待后续切片。 → **本单部分已验收（报告 2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md）**
- **状态（2026-12-13 切片 2 实施完成）**：🔎 切片 2（`S3-Spin-2`：普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>`、声音的德摩根分支所有权精化、`JnTypeDict.pred_mask` 十一元组零膨胀与 `jrt`/C99 双端等价）实施单 `T-20261212-s3-spin-2-generic-pred-mask` 自检通过，待独立验收；`S3-Spin-3`～`4` 待后续切片。 → **本单部分已验收（报告 2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md）**
- **状态（2026-12-12 切片 1 实施完成）**：🔎 切片 1（`S3-Spin-1`：新建现行卷 `R19`、第一类静态/平台 `@spin if`、单源 `TargetConfig`、关闭 `D166`/`D241`）实施单 `T-20261211-s3-spin-1-platform-if-d166-d241` 自检通过，待独立验收；`S3-Spin-2`～`4` 待后续切片。 → **本单部分已验收（报告 2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance_rework.md）**
- **状态（2026-12-11 前移与校订）**：✅ **`v2` 已整案拍板（2026-11-18，9 项全定，见[附录 E](#附录-e拍板结论2026-11-18)）；2026-12-11 按[协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)前移至 `v0.3`（Wave 1 `S3-Spin-1`～`3` → Wave 2B `S3-Spin-4`）并完成现行净版规范与 C99 双后端基线校订，详见[附录 F](#附录-f2026-12-11-v03-前移与现行基线校订附记)**。下一行是此前的状态记录。
- **状态**：`v2` 修订完成，待复审
- **起草与修订日期**：2026-11-17（`v1` 初稿；同日按独立评审[附录 B](#附录-b独立评审claude-acceptance2026-11-17) 及与用户的方案架构讨论修订至 `v2`，对账表见[附录 C](#附录-cv2-修订对账表)）
- **关联任务**：[`docs/handoff/T-20261117-spin-proposal.md`](../../../handoff/T-20261117-spin-proposal.md)、[`docs/handoff/T-20261117-p30-v2-revision.md`](../../../handoff/T-20261117-p30-v2-revision.md)
- **前置与关联文档**：
  - 现行规范：[`next/00_syntax_and_control_flow.md` §1.2、§3.6、附录 A.5、附录 A.7、附录 B.2](../reference/01_declarations_expressions_and_control_flow.md)、[`next/01_traits_and_generics.md` §2.2、§3.1–§3.5、§4.1、§4.2](../reference/03_traits_and_generics.md)、[`next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)、[`next/09_attributes_registry.md` §1–§2](../reference/16_attributes_registry.md)、[`surface/02_modules_and_blueprint.md` §1–§4](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`core/01_types.md` §1–§3](../reference/02_type_system.md)、[`core/02_ownership_and_borrowing.md` §3.1](../reference/08_ownership_and_borrowing.md)、[`core/03_views_and_origin.md` §3.3a、§3.6–§3.7](../reference/09_views_and_origin.md)、[`core/04_errors_and_effects.md` §5](../reference/04_errors_and_effects.md)
  - 关联提案：
    - [`P-07`（`compile_time_spin_and_syntax_tail_proposal.md`）](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)：§2.1、§2.2 及 §5 待裁定项 1–3 由本提案（`P-30`）正式接续并取代；§2.3 中 `@spin dsl` 的范围处置按 2026-11-17 用户讨论确定为现阶段暂缓不做、后续独立开案。
    - [`P-13`（`package_and_module_system_proposal.md`）](../../archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)：§2.3 模块三平面模型（蓝图 `.jni` + 实现 `.jn` + 编译产物第三平面 AST / 摘要元数据）。
    - [`P-16`（`compile_time_reflection_and_meta_attributes_proposal.md`）](./compile_time_reflection_and_meta_attributes_proposal.md) 及评审报告 [`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md)：本提案定死 `@spin fn<T>` 两阶段 `.spun` 纺纱管线与 `$` 元变量语法底座；结构体字段反射 `fields_of<T>()` / `variants_of<T>()` / `@meta` 的具体 API 留给 `P-16` 后续修订接入（2026-11-17 用户讨论选 B）。
    - [`P-17`（`const_and_executable_builtin_jni_proposal.md`）](../../archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)：已拍板并合入标量编译期常量求值（`evalConstVal`）、受控常量泛型 `<T, const N: isize>` 与 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`，本提案将纯值编译期函数合流至 `const fn` 与 `const { ... }`。
    - [`P-29`（`variadic_type_params_and_tuple_declaration_proposal.md`）](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md)：§4.5 预留的变长类型参数包 `...T` 编译期展开接入本提案 `@spin fn` 两阶段 `.spun` 底座。
    - [`P-04`（`gc_acyclic_compile_option_proposal.md`）](../../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)：状态为“未拍板，待修订到 `v4`”，`spin.gc_policy` 候选值集随 `P-04` 最终定稿对齐。
  - 关联台账：[`docs/tests/2026-11-06_r15_deferred_issues.md` 第 187 行 `D166`](../../../tests/2026-11-06_r15_deferred_issues.md#L187)
  - 实测探针与导出副本原型集：[`docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/README.md)（含 26 个探针、[`run_all.ts`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/run_all.ts)、现行基线输出 [`results_current.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_current.txt)、导出副本两阶段 `.spun` 原型补丁 [`proto_two_phase_spun.patch`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/proto_two_phase_spun.patch) 与原型实测输出 [`results_proto_spun.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_proto_spun.txt)）

> **2026-11-17 用户讨论确认的范围边界与职责切分（`v2` 修订依据）**：
> 在 [`T-20261117-p30-v2-revision.md`](../../../handoff/T-20261117-p30-v2-revision.md) 修订前，经与用户从使用场景与能力边界重新推演并完成红队审查，用户确认以下范围调整（其余未决设计细项均作为建议列入 [§8 待裁定项](#8-待裁定项pending-decisions) 供最终拍板）：
> 1. **`@spin dsl` 本版暂缓不做**：用户重新评估后认定 `S2.0` 的永久裁撤不成立，但鉴于[附录 B.7](#b7-spin-dsl-方案评审) 揭示的元语言、调用位置、跨包卫生与 `.jni` 契约分裂复杂度高，当前前四类场景已足够覆盖标准库与工程需求，确定**本版暂不做 `@spin dsl`**，留待后续想透后另案设计。
> 2. **编译期纯值求值归入 `const`（`const fn` + `const { ... }`）**：将原先用于算常量的 `@spin fn` 与 `@spin expr` 改为 **`const fn`** 与内联 **`const { ... }`**（退役 `@spin expr`），彻底消除“编译期算常量的函数”与“编译期纺出 `.spun` 代码并在运行期执行的模板函数”共用 `@spin fn` 造成的语义混淆。
> 3. **普通受约束泛型 `fn<T: Trait>` vs 无约束模板泛型 `@spin fn<T>`**：普通泛型函数必须受 Trait 约束（仅允许闭合内建谓词分流），在定义处完成 100% 静态检查，不生成 `.spun`；标有 `@spin fn` 的泛型模板无需预先写 Trait 约束，按调用实参类型纺出白盒 `.spun/<mod>.spun.jn` 平铺源码后再执行完整类型与所有权检查，使报错直观可读、避免 C++ 式难懂的模板报错。
> 4. **`@spin for` 元变量加 `$` 前缀、禁用跨越边界的 `break`/`continue`、结构反射分案（选 B）**：编译期展开绑定强制带 `$` 前缀（如 `@spin for $i in 0..4`），视觉与作用域均与运行期变量隔离；禁用 `@spin for` 内的 `break` / `continue`；`fields_of<T>()` / `@meta` 选 B 留给 `P-16` 后续单独修订。
> 5. **`.spun/` 纯编译产物属性**：`.spun/` 属于编译器生成的只读编译产物，不入 Git 版本库，禁止人为修改。

---

## 1. 动机与现状实测

### 1.1 规范承诺与演进脉络

Spinning Jenny 在多个现行规范卷中给出了编译期条件裁剪与 `.spun/` 代码生成的顶层约定，但一直缺少统一的语义闭环：

1. **语法卷 [`next/00_syntax_and_control_flow.md` §3.6 第 302–304 行](../reference/01_declarations_expressions_and_control_flow.md#L302-L304)** 原文照录：
   > “`@spin if cond { ... } else { ... }`（编译期条件分支，**取代旧 `#if`**）、`@spin expr { ... }`、`@spin fn` 声明；落盘目录 `.spun/`。文法见附录 A §A.7，语义见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md) 与元编程卷。”
   （注：该处引用的“元编程卷”在现行规范目录中并不存在，见台账 [`D166`](../../../tests/2026-11-06_r15_deferred_issues.md#L187)。）
2. **泛型卷 [`next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md)** 将 `@spin if T is <特征>` 作为通用容器消除双套实现的抓手：
   - [`next/01` §4.1 第 498 行](../reference/03_traits_and_generics.md#L498) 原文照录：“`@spin if T is <特征>` 分支内按收窄后的特征判定（标准库容器的特征分流即依赖此条，§4.2）；”
   - [`next/01` §4.2 第 566–579 行](../reference/03_traits_and_generics.md#L566-L579) 给出了容器 `push` 内部用 `@spin if T is GcTrace` 与 `@spin if T is SharedValue` 分流复合根登记与计数协议的示例。
3. **模块卷 [`surface/02_modules_and_blueprint.md` §4.3 第 69 行](../reference/05_modules_blueprints_and_stdlib_surface.md#L69)** 原文照录：
   > “**永久禁绝图灵完备构建脚本**（`build.rs` / `postinstall` 类）；代码生成 100% 走 `@spin` 内存沙箱落盘 `.spun/`。”
4. **关于 `@spin dsl` 与 `P-16` 历史问题的梳理**：
   - **`@spin dsl` 的重评与暂缓**：2026-11-02 `S2.0`（提交 `a2ef4ca8`）按 [`P-07` §2.3](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#L67-L74) 从 [`next/00` 附录 A.7](../reference/01_declarations_expressions_and_control_flow.md#L775-L780) 及[附录 B.2 第 6 条（第 819 行）](../reference/01_declarations_expressions_and_control_flow.md#L819) 删除了悬空的 `DslRule` 与 `@spin dsl`。2026-11-17 用户重新评估后认定永久裁撤不成立，但在 `v2` 讨论中确认：跨平台裁剪、容器特征分流、编译期常量计算（`const fn` / `const { ... }`）与无约束泛型模板展开（`@spin fn<T>` + `@spin for $k` $\rightarrow$ `.spun/`）四类能力已满足现阶段全部需求；`@spin dsl` 涉及复杂的元语言、卫生与 `.jni` 配对问题，本版暂缓不做，待后续独立立项。
   - **消解 `v1` 中 `@spin fn` 的双重含义与 `P-16` 冲突**：`v1` 将“编译期运行算常量的函数”与“编译期展开 `.spun` 代码、运行期执行的函数”都写成 `@spin fn`，使读者无法判断实参应为编译期常量还是运行期变量。`v2` 将**编译期算值**归入 `const fn` + `const { ... }`（不生 `.spun`），将 **`@spin`** 纯粹收敛于**编译期代码裁剪与 `.spun` 纺纱**，同时解决了 [`P-16`](./compile_time_reflection_and_meta_attributes_proposal.md) 在普通字典传递泛型内无法展开异构代码的根因。

### 1.2 现行编译器（基线 `S2.2`）与导出副本两阶段 `.spun` 原型实测

#### 1.2.1 现行编译器与 `jrt` 现状实测（26 个探针）
在分支 `P30-v2`（起点 `S2.2` @ `22fc9b6e`）上运行 [`docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/run_all.ts`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/run_all.ts)（完整输出见 [`results_current.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_current.txt)），**实测**暴露五处断链：

1. **解析与门禁层**：
   - [`compiler/src/syntax/spin_meta/index.ts:91`](../../../../compiler/src/syntax/spin_meta/index.ts#L91) 设 `tier: "mvp"` 且无门禁规则，`@spin if` / `@spin expr` / 无泛型形参 `@spin fn` 不报 `E0109`（台账 `D166`）；
   - `parseAtDecl`（[`spin_meta/index.ts:22`](../../../../compiler/src/syntax/spin_meta/index.ts#L22)）未接收 `vis` 参数，静默丢弃 `pub` / `pkg`（**实测**：[`p14a_pub_spin_fn_syntax.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)）；
   - 顶层声明位写 `@spin if` 报 `E0105`（`@spin 后期望 fn`）并穿透导致两分支同名函数报 `E0317`（**实测**：[`p07c_spin_if_top_level_decl_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07c_spin_if_top_level_decl_pos.jn)）；`@spin fn<T>` 缺 `[TypeParams]` 报 `E0105`（**实测**：`p18`、`p18b`）；`const fn` 与表达式位 `const { ... }` 报 `E0105`（**实测**：[`p08b_const_fn_and_const_block_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08b_const_fn_and_const_block_pos.jn)）；词法器对 `$` 报 `无法识别的字符 "$"`（**实测**：`p18`、`p19`）。
2. **名字解析层（`resolver.ts`）**：
   - 未登记 `SpinFnDecl` 且未为其建立形参作用域，函数名与形参均报 `E0347_UNDECLARED_NAME`（**实测**：`p09`～`p14`、`p16`）；
   - `@spin if T is TrivialCopy` 将类型参数 `T` 当值位置标识符，报 `[E0347] T 是类型，不是值`（**实测**：`p05`、`p06`）；
   - 未选中的跨平台分支未在 `resolver` 前裁剪，引用另一平台模块报 `[E0347] 名字 posix_only 未声明`（**实测**：[`p07b_spin_if_cross_platform_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07b_spin_if_cross_platform_pos.jn)）。
3. **定型与覆盖门禁层（`decl_check.ts` / `ty_coverage.ts`）**：
   - `synthRaw` 对 `SpinExpr` 返回 `null`：值位置报 `E0348`（**实测**：`p01`、`p03`、`p08`），块尾语句位报 `E0336`（**实测**：`p02`），**非块尾语句位触发 `TyCoverageError` 编译器内部错误（ICE）**（**实测**：[`p02b_spin_if_stmt_ice.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn)、[`p15_spin_if_ownership_sigma_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)）。
4. **借用检查层**：`borrow_cfg/build.ts` 未在 `T is TrivialCopy` 分支内精化 `T` 的复制类别。
5. **后端生成层**：`backend/js/gen.ts` 对 `SpinExpr` 抛 `Unsupported("表达式 SpinExpr")`。

#### 1.2.2 导出副本最小两阶段 `.spun` 原型实测
遵照 [`AGENTS.md` 铁律 9](../../../../AGENTS.md) 在工作区外导出副本上应用 [`proto_two_phase_spun.patch`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/proto_two_phase_spun.patch) 并运行 `run_proto.ts`（完整原始输出见 [`results_proto_spun.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_proto_spun.txt)），**实测**跑通以下闭环：
- **跨平台与顶层 `@spin if` 裁剪**：`p07b` 未选中分支 `posix_only.nonexistent_syscall()` 在 `resolver` 前裁剪，零诊断通过并在 `jrt` 返回 `65001`；`p07c` 顶层 `@spin if` 注入 `platform_sep()` 在 `jrt` 返回 `92`；`p07d` 未选中分支语法错误 `val = ;` 仍在解析阶段被 `E0105` 拦截。
- **两阶段 `.spun` 纺纱与二次解析执行**：`p18` 中 `@spin fn sum4_or_zero<T>(arr: [4]T)` 直接复用 `decl_check` 写入 `CallExpr.inst.call.dictArgs`（[`compiler/src/core/ast.ts:69`](../../../../compiler/src/core/ast.ts#L69)）的类型实参推断结果（`i32` 与 `bool`），通过现行 [`ast_printer.ts`](../../../../compiler/src/frontend/ast_printer.ts#L642) `printModule` 格式化落盘 `.spun/p18_spin_template_two_phase_pos.spun.jn`（将 `@spin for $i in 0..4` 展开为 4 个独立 `if true { ... }` 作用域块，避免局部 `val item` 同层重名 `E0317`），经标准 `lex → parse → checkModule` 零诊断通过（含 `E36` `ty_coverage`），`jrt` 实测返回 `100`。
- **`.spun` 安全检查与三段式回指**：`p18b` 传入 `heap Boxed` 纺出 `bad_double_use__spin_heap_Boxed` 后，现行 `ownership_checker` 零改动在 `.spun/p18b_spin_template_spun_err_neg.spun.jn:5:27` 捕获 `[E0201_USE_AFTER_OWN]`，并同步输出 `.spun` 展开行、模板源位置（`p18b...:12`）与实例化调用点（`p18b...:20`）；`p19` 在 `@spin for` 内写 `break` 被静态屏障在 `p19...:8:17` 拦截。

---

## 2. 三方取舍（`AGENTS.md` §4 第 1 条）与主流语言对比

### 2.1 A / B / C 三角取舍分析

| 维度 | 取舍决策与代价透明化（对照 [`design_principles.md`](../../../rules/design_principles.md) 与 [`lessons.md`](../../../rules/lessons.md)） |
| :--- | :--- |
| **A（低心智负担与 AI 编码友好）** | 1. **概念正交不撞名**：`const fn` / `const { ... }` 专管**编译期算常量值**（不生 `.spun`）；`@spin` 专管**编译期裁代码 / 纺代码**；编译期展开元变量强制写 `$i` 前缀，从词法外观杜绝与运行期局部变量混淆。<br>2. **实例化时检查的代价与缓解（回应评审 `M1`）**：`@spin fn<T>` 不要求预先写 Trait 约束，允许灵活特化与展开，其**明确代价**是：① 定义处无法静态检出依赖具体 `T` 成员/运算符的错误，错误推迟到调用点实例化时才暴露；② 报错主位置落在生成的 `.spun` 代码中，偏离了 [`next/01` §3.3](../reference/03_traits_and_generics.md#L417-L423) 普通泛型的“定义处 100% 检查”原则。本方案通过两项硬措施控制代价：**（a）默认优先用普通受约束泛型 `fn<T: Trait>`**，仅当需要无约束异构特化/展开时才显式标 `@spin fn`（`.jni` 签名一眼可见）；**（b）白盒落盘平铺 `.spun` 源码 + 强制三段式诊断回指**（同时给出 `.spun` 行、模板源行、调用点），让人类与编码 AI 直接阅读展开后的普通代码定位问题，彻底避免 C++ 嵌套模板天书。 |
| **B（L0 静态形式化安全保证）** | **100% 守恒 L0 公理**：① 普通泛型内 `@spin if T is <内建谓词>` 定义处双分支全量检查；② `const fn` / `const { ... }` 定义处全量类型检查，禁止一切外部 Effect 与运行期堆分配，且构造带 `invariant` 的 `struct` 时强制编译期核验 `invariant`；③ `@spin fn<T>` 纺出的 `.spun/*.spun.jn` 在 `decl_check` 后、`checkOwnership` 与 `inferEffects` **之前**并入管线，100% 经过现行类型检查、借用状态机、精确视图流摘要 `FlowImpl`（[`core/03` §3.6](../reference/09_views_and_origin.md#L191-L210)）与效果推导（[`core/04` §5](../reference/04_errors_and_effects.md)），零安全豁免。 |
| **C（运行期性能与编译开销）** | 平台 `@spin if`、`const { ... }` 与 `.spun` 实例函数在运行期无解释开销（L2 目标值，待 C99 后端实测）；普通泛型 `@spin if T is <内建谓词>` 在 Debug 下读 `JnTypeDict.pred_mask` 保持单份代码编译、Release 下单态化静态折叠；`.spun/` 按内容哈希增量写入，不作全量盲目重编。 |

### 2.2 与主流系统语言的对比

| 维度 | Rust（`#[cfg]` + `const fn` + 宏） | Zig（`comptime` 全语言统一解释） | C++20（`if constexpr` + `consteval` + 模板） | Jenny（`P-30 v2`：`const` 算值 + `@spin` 裁剪与 `.spun` 白盒纺纱） |
| :--- | :--- | :--- | :--- | :--- |
| **算值 vs 纺代码** | `const fn` / `const {}` 算值；`macro_rules!` / `proc_macro` 生代码 | 全部混用 `comptime` 关键字 | `constexpr` / `consteval` 算值；`<typename T>` 模板生代码 | **`const fn` / `const {}` 算纯值**；**`@spin if / for / fn` 裁代码与纺代码**（职责严格正交） |
| **泛型与模板边界** | 只有受约束泛型，容器内无法按 `T is Copy` 分支改变移动规则 | 全靠单态化鸭子类型，放弃泛型定义处检查 | 模板实例化时报错，深层展开天书 | **双轨显式分流**：普通 `fn<T: Trait>` 定义处全检 + 闭合内建谓词分流；显式 `@spin fn<T>` 无约束模板落盘白盒 `.spun/` 后全检 |
| **展开可观测性** | 宏展开驻留内存，需外部 `cargo-expand` 查看 | `comptime` 合成匿名类型无源码落盘 | 无展开源码落盘 | `.spun/<mod>.spun.jn` 为格式化标准 Jenny 源码，诊断三段回指 |

---

## 3. 语义与推演（逐项回答十问、评审意见与红队健全性闭环）

### 3.1 范围、正交职责切分与场景分工判定表（问题 1 & 评审 `B.7.2 #6`）

`P-30 v2` 覆盖前四类核心编译期能力，明确后置第 5、6 类（确保同一需求只有唯一推荐写法）：

| 场景类别 | 唯一推荐机制 | 本案状态 | 是否生成 `.spun/` | 理由与边界 |
| :--- | :--- | :---: | :---: | :--- |
| **1. 跨平台 / 构建配置裁剪**（替代 `#if`） | `@spin if <PlatformCond> { ... }`（顶层声明位 + 语句/表达式位） | **纳入（切片 1）** | 否 | `resolver` 前静态裁剪，允许未选中分支引用其他平台专属模块 |
| **2. 普通泛型底层内存特征分流** | 普通 `fn<T: ...>` 内 `@spin if T is <10项内建谓词>` | **纳入（切片 2）** | 否 | 定义处双分支全检，兼容 Debug `JnTypeDict.pred_mask` 单份代码 |
| **3. 编译期纯数据计算与静态查找表** | `const fn` + `const { ... }`（退役原 `@spin expr`） | **纳入（切片 3）** | 否 | 产出 `TrivialCopy` 常量值，进 `const` / `[N]T`，无需生新代码 |
| **4. 无约束异构泛型特化与定界循环展开** | `@spin fn f<T>(...)` + `@spin if`（含具体类型/任意 Trait）+ `@spin for $k in lo..hi` | **纳入（切片 4）** | **是** | 调用点代入具体类型纺出白盒 `.spun/<mod>.spun.jn`，二次解析走全量检查 |
| **5. 结构体字段 / 变体反射与 `@meta` 序列化** | `@spin fn<T>` + `@spin for $f in fields_of<T>()` + `x.$f` + `@meta` | **接口预留，细则归 `P-16 v2`** | 是（复用切片 4 通道） | 底座与 `$` 元变量已在切片 4 定死，`TypeInfo` / `@meta` Schema 留 `P-16` 独立复审 |
| **6. 变长类型包 `...T` 展开 / 自定义领域 `@spin dsl`** | `@spin fn<...T>` / `@spin dsl` | **明确后置** | — | `...T` 待 `P-29` 第一步落地后开放；`@spin dsl` 待元语言、卫生与 `.jni` 配对想透后另案立项（`next/09` 的 `@apply` 维持退役） |

---

### 3.2 `@spin if` 的两类条件分流、短路部分求值与泛型字典对接（问题 2、评审 `M2`、`B.3 #1–#4`、红队盲区 5）

#### 3.2.1 两类原子条件与严格分流规则（回应 `M2`）
`@spin if` 的条件表达式 `cond` 由以下两类原子谓词经 `!`、`&&`、`||` 与括号组合而成，**检查时机按条件种类严格分流**：

1. **第一类：编译期静态布尔与平台/配置谓词（Static & Platform Predicates）**：
   - 布尔常量表达式：`true`、`false`、模块级 `const` 布尔值、`const fn` 调用、以及具体类型 `sizeof<Concrete>()` / `alignof<Concrete>()` / `typeid<Concrete>()` 的关系比较；
   - 编译器内置只读命名空间 `spin`（注意：值命名空间现仅作内建伪模块查询，字符串类型严格对齐 Jenny 静态字面量类型 **`literal`**，可隐式作 `str` 使用，修正 `v1` 误写的 `string`，回应 `B.3 #2`）：
     - `spin.target_os: literal`：`{"linux", "macos", "windows", "wasi", "freestanding"}`；
     - `spin.target_arch: literal`：`{"x86_64", "aarch64", "riscv64", "wasm32"}`；
     - `spin.target_pointer_width: usize`：`{32, 64}`；
     - `spin.target_endian: literal`：`{"little", "big"}`；
     - `spin.profile: literal`：`{"debug", "release", "test"}`；
     - `spin.gc_policy: literal`：候选集对齐 [`P-04`](../../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)（注：`P-04` 当前状态为“未拍板，待修订到 `v4`”，[`P-07` §2.1](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#L44) 曾写 `{"tracing", "rc_only"}`、[`P-04`](../../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md) 讨论 `"rc_only"`，最终枚举值集随 `P-04` 拍板同步锁死，与未知字符串字面量比较时报编译期错误；回应 `B.3 #1`）；
     - `spin.feature(name: literal) -> bool`：`name` 须为字符串字面量且已在当前包 `Tapestry.toml` 的 `[features]` 表中声明（无清单模式下无任何开启的 feature）。
   - **裁剪时机与死分支规则（回应 `M2`）**：
     - **所有分支（含未选中分支）必须 100% 通过词法与语法解析（Parser）**，杜绝 C `#ifdef` 未激活分支语法腐烂（探针 [`p07d`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07d_spin_if_platform_syntax_err_neg.jn)，原型已实测拦截）；
     - **在名字解析（`resolver.ts`）之前完成静态求值与 AST 裁剪**：未选中的平台分支**不进入** `resolver`、`decl_check`、`borrow_cfg` 与 `effect_inferencer`，允许未选中分支合法引用其他平台特有的模块或 FFI 符号（如 Windows 分支调 `win_api`，POSIX 分支调 `posix_only`，探针 [`p07b`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07b_spin_if_cross_platform_pos.jn)，原型已实测通过）；
     - **CI 多目标检查口径**：跨平台库（如 `std`）在 CI 中应按支持的目标三元组矩阵分别执行 `jenny check --target=<triple>`，确保每个平台分支在对应目标配置下均通过完整语义与所有权检查。

2. **第二类：泛型类型谓词测试（`T is <Predicate>`）——严格区分普通泛型 `fn<T>` 与模板 `@spin fn<T>`（回应 `B.3 #3` 与盲区 5C）**：
   - 左操作数必须为当前作用域内的泛型类型形参标识符 `T`；
   - **在普通运行期泛型函数 `fn f<T>(...)` 内（模式 I）**：
     - 右侧 `<Predicate>` **严格限定为 10 项闭合编译器内建属性谓词**：
       - 所有权与析构类（[`core/01` §3](../reference/02_type_system.md)、[`next/01` §4.1](../reference/03_traits_and_generics.md#L478-L498)）：`TrivialCopy`、`UniqueMove`、`SharedValue`、`NeedsDrop`；
       - GC 追踪类（[`next/01` §4.1–§4.2](../reference/03_traits_and_generics.md#L486-L579)）：`GcTrace`；
       - 并发与存储域标记类（[`next/01` §4.3](../reference/03_traits_and_generics.md#L508-L537)）：`Send`、`Sync`、`ArenaStorable`、`TreeOnly`、`DomainBound`。
     - **普通 `fn<T>` 内禁止写具体类型测试 `T is i32` 或用户特征 `T is MyTrait`**（报 `E0344_NON_CONST_EXPR` 并提示改用 `@spin fn` 模板或声明 `T: MyTrait` 约束，探针 [`p06`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)）。理由：普通 `fn<T>` 在 Debug 字典模式下只编译 1 份代码，`x: T` 不能在单份擦除代码内收窄为 `i32` 执行 `x + 1`，也无未声明约束的 `JnWitnessDict` 虚表。
   - **在 `@spin fn f<T>(...)` 模板函数内（模式 II，走 `.spun` 展开）**：
     - 除上述 10 项内建谓词外，**允许写具体类型 `T is ConcreteType`（如 `T is i32`）及任意可见特征 `T is AnyTrait`**：在纺出 `.spun/<mod>.spun.jn` 时，`T` 已被替换为具体实参类型（如 `i32`），选中分支内的 `T` 自然收窄为 `i32`（可直接写 `x + 1` 或调用 `AnyTrait` 方法，探针 [`p18`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18_spin_template_two_phase_pos.jn) 原型已实测验证），未选中分支在写入 `.spun` 前直接裁去！

#### 3.2.2 混合条件短路部分求值、顶层声明位与 `.jni` 边界（红队盲区 5 防御）
1. **混合条件的布尔短路部分求值（Partial Evaluation）**：
   当同一条件混写平台谓词与类型谓词（如 `@spin if spin.target_os == "windows" && T is TrivialCopy`）时，在 `resolver` 之前先代入全部静态已知布尔值执行短路化简（`false && X => false`、`true || X => true`、`true && X => X`、`false || X => X`）：
   - 若化简结果为常量 `true` 或 `false`：直接按平台裁剪规则丢弃未选中分支（未选中分支不跑 `resolver` / `decl_check`）；
   - 若化简后仍剩余 `T is ...` 动态谓词：剩余的两分支**全部进入** `resolver` / `decl_check` / `ownership_checker` 检查。
2. **模块顶层声明位 `@spin if` 与 `.jni` 禁令**：
   - 允许在 `.jn` 模块顶层编写 `@spin if <PlatformCond> { TopDecl* } [ else ... ]`（条件仅限第一类静态/平台谓词）；花括号仅作声明分组，不引入块作用域，选中分支内的 `import` / `import c` / `struct` / `fn` 等透明并入当前模块顶层（探针 [`p07c`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07c_spin_if_top_level_decl_pos.jn)）；
   - **`.jni` 蓝图文件中禁止编写 `@spin if`**（保证模块对外公开契约跨平台 100% 静态一致；平台差异封装在 `.jn` 实现侧，确需平台专属公开 API 的置于如 `std.os.windows` 独立模块中）。
3. **值位置与语句位置完备性**：
   - **值位置 `@spin if` 强制要求携带 `else` 分支**（即使当前平台条件为 `true` 亦不豁免，防止切换到另一平台时表达式缺失右值）；在双检模式下两分支类型须合一为 $\tau$（`never` 底类型自动兼容，否则报 `E0345`，探针 [`p03`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn)）；
   - 语句位置允许省略 `else`；双检模式下：在 `T is TrivialCopy` 的 `then` 分支内精化 `T` 为可平凡复制，在 `T is SharedValue` 的 `then` 分支内精化 `T` 为共享值，汇合点按 $\sigma_{\text{out}} = \sigma_{\text{then}} \sqcup \sigma_{\text{else}}$ 合并（解决 [`next/01` §4.1 第 498 行](../reference/03_traits_and_generics.md#L498)，并消除探针 `p02b`、`p15` 的 `TyCoverageError` ICE）。

#### 3.2.3 与 [`next/01` §3.2](../reference/03_traits_and_generics.md#L396-L415) `JnTypeDict` 布局及 `type_id` 的关系（回应 `B.3 #4`）
- 现行 [`next/01` §3.2](../reference/03_traits_and_generics.md#L396-L412) 的 `JnTypeDict` 经 `S1.4c-2`（扩为九元组，前置槽 0 `type_id: u64`）与 `P-01`（追加槽 9 `is_direct_gc: bool`）后为**十元组**（槽 0..9）。
- 本提案在 `JnTypeDict` 末尾新增槽 10 **`pred_mask: u32`**（按固定位序编码 10 项闭合内建属性谓词：`bit 0 = TrivialCopy`、`bit 1 = UniqueMove`、`bit 2 = SharedValue`、`bit 3 = NeedsDrop`、`bit 4 = GcTrace`、`bit 5 = Send`、`bit 6 = Sync`、`bit 7 = ArenaStorable`、`bit 8 = TreeOnly`、`bit 9 = DomainBound`；亦可将现行槽 9 `is_direct_gc` 并入 `bit 10` 保持十元组，见 §8 裁定 1）：
  - **对 `type_id` 的影响：零影响**。`typeid<T>()` 的计算公式完全由 [`next/01` §2.2 第 345–350 行](../reference/03_traits_and_generics.md#L345-L350) 的 `(PkgModKey, CanonicalTypeKey)` FNV-1a 散列决定，不依赖 `JnTypeDict` 槽数；
  - **双模式等价性**：Debug 字典模式读取 `(__td_T.pred_mask & MASK) != 0` 执行分支，Release 单态化模式直接折叠为布尔常量消除死分支，`retain` / `release` / `drop` 触发序列 100% 等价。

---

### 3.3 `const fn` 与 `const { ... }` 纯确定性编译期求值及与 `P-17` 合流（问题 3、4、5、7，评审 `DM1 #4`，红队盲区 6）

#### 3.3.1 取代 `P-07 §2.2` 条目与撞号诊断码清理（回应 `DM1 #4` & `B.3 #5`）
本节连同 §3.2 **完整接续并取代 [`P-07` §2.1 与 §2.2](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#L33-L65)**：
1. **语法正交化**：用 `[Visibility] const fn name(...) -> RetType { ... }` 取代原用于算常量的 `@spin fn`；用表达式位置的 **`const { ... }`** 内联常量求值块取代原 `@spin expr { ... }`（`const` 为现行 48 个保留字之一，原本不出现在 `PrimaryExpr` 起始位，LL(1) 零语法歧义；原 `@spin expr` 退役）。
2. **废除 `P-07 §2.2` 中的两个撞号诊断码**：`P-07 §2.2` 草案曾写的 `E0344_SPIN_FN_IMPURE`、`E0345_SPIN_EVAL_STEP_LIMIT` 与 [`next/08`](../reference/15_diagnostics_registry.md#L120-L121) 现行已分配码 `E0344_NON_CONST_EXPR`、`E0345_TYPE_MISMATCH` 撞号，予以正式废除；编译期非常量表达式复用现行 `E0344_NON_CONST_EXPR`，纯度违例与步数/展开超限建议新分配 **`SPIN_EVAL_ERROR`**（码号合入时由 `next/08` 在 `E03xx` 码族取下一空号，不预占号）。
3. **统一步数上限**：消除 `P-07 §2.2`（$10^6$ 步）与 `P-30 v1`（$10^5$ 步）的不一致，统一建议默认单次根求值上限 **`MAX_CONST_STEPS = 1,000,000` 步**、最大调用栈深度 **`MAX_CONST_CALL_DEPTH = 128` 层**（见 §8 裁定 6）。

#### 3.3.2 纯度沙箱、可回填值域与红队盲区 6 四条防御
1. **定义处 100% 静态检查与双栖调用**：
   - `const fn` 在定义处走完整的 `resolver`、`decl_check` 与 `ownership_checker`；
   - 在编译期常量位置（`const X: T = ...`、`[N]T` 数组长度、受控常量泛型实参、枚举显式判别值、`@spin if` 条件、`@spin for` 区间端点、`const { ... }` 块内）可直接调用 `const fn`（无需外包块，探针 [`p08b`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08b_const_fn_and_const_block_pos.jn)）；
   - 在普通运行期表达式中调用 `const fn` 时作为普通纯运行期函数执行；若需强制编译期求值并折叠为常量字面量，显式写 `const { f(...) }`。
2. **禁止的副作用与构造（编译期纯度边界，对照 [`core/04` §5](../reference/04_errors_and_effects.md)）**：
   - `const fn` 与 `const { ... }` 体内严禁任何外部能力标签（`Net` / `FileSystem` / `Env` / `Process` / `IO` / `Unsafe`）、严禁调用非 `const fn` 的运行期函数、严禁运行期存储域分配（`new heap` / `new gc` / `new arena` / `new handle` / `new shared` / `new stack`）、严禁读写全局 `static`、严禁并发/挂起原语（`fiber` / `.await`）及动态擦除（`dyn`）（探针 [`p11`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn)）；
   - `const { ... }` 严禁捕获外层运行期函数的形参或局部 `val` / `var` 绑定（报 `E0344_NON_CONST_EXPR`，探针 [`p16`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn)）。
3. **红队盲区 6 防御规则**：
   - **可回填值域（Liftable Types）与 `literal` 类型修正**：`const { ... }` 及顶层 `const` 产出的最终值类型必须满足 **`TrivialCopy ∧ ¬IsView`** 或静态驻留字符串字面量 **`literal`**（含标量、`bool`、`char`、`literal`、定长数组 `[N]T`、元组、以及字段递归满足该条件的纯值 `struct` / `enum`；**严禁返回堆引用计数 `String` 或借用局部栈帧的切片 `[]T`**；函数内部局部计算允许借用局部定长数组切片）；
   - **编译期强制校验 `struct invariant`**：在 `const fn` / `const { ... }` 中构造带有 `invariant` 子句（[`surface/02` §3](../reference/05_modules_blueprints_and_stdlib_surface.md#L43-L47)）的 `struct` 时，编译期求值器 `ConstEval` 必须求值全部 `invariant` 断言，为假则立即报编译期错误，防止构造违反不变式的静态常量绕过运行期检查；
   - **普通泛型内禁引未实例化 `T`**：在普通泛型函数 `fn g<T>(...)` 内的 `const { ... }` 中，禁止对未单态化的外层类型形参 `T` 求 `sizeof<T>()` / `typeid<T>()`（对齐 [`next/01` §2.2 第 342 行](../reference/03_traits_and_generics.md#L342) `E0340`）；在 `@spin fn<T>` 模板内则允许（展开至 `.spun` 时 `T` 已替换为具体类型）；
   - **跨模块装载 `.jn` 函数体与 `trait` 限制**：检查器在求值跨模块 `pub const fn` 时须从已装载依赖模块的 `implFile`（`.jn`）或发布包第三平面 AST 读取函数体（修正现行 [`sema/check.ts:102`](../../../../compiler/src/sema/check.ts#L102) 只读 `.jni` 蓝图的限制；若目标为无实现体的外部声明则失败关闭报错；跨模块常量求值环报 `E0342`）；第一版允许自由函数与固有 `impl` 方法声明为 `const fn`，**禁止在 `trait` 与 `impl Trait` 中声明 `const fn`**。
4. **与 [`P-17`](../../archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) 的统一与确定性保证**：
   - 升级 [`decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 的 `evalConstVal` 为统一的 `ConstEval` 引擎，整数除零/溢出/移位越界编译期静态报错，IEEE 754 binary32/binary64 浮点运算规范化静默正 NaN（`0x7ff8_0000_0000_0000`），跨平台构建比特级确定。

---

### 3.4 `@spin fn<T>` 无约束模板、`$` 元变量（`@spin for $k`）与 `.spun/` 两阶段架构（问题 3、6，评审 `M1`、`DM3`、`B.7.2 #1–#3, #5`，红队盲区 1、3、4）

#### 3.4.1 为什么区分 `fn<T: Trait>` 与 `@spin fn<T>`，以及更小替代方案的对比（回应 `M1`）
在评估“如何支持异构特化与编译期展开”时，本提案对比了三种方案：
1. **推荐方案（`@spin fn<T>` 无约束模板 + 两阶段落盘 `.spun/` 后全量检查）**：
   - 普通泛型 `fn<T: Trait>` 保持定义处 100% 检查；需要无约束类型特化（`T is i32`、`T is AnyTrait`）或编译期循环展开（`@spin for $k`）时显式声明为 `@spin fn<T>`，在实例化点纺出 `.spun/<mod>.spun.jn` 平铺函数再做完整类型、借用、视图与效果检查。
   - **不做此方案的后果**：序列化/反序列化、异构容器桥接、后续 `P-29` 变长参数包格式化等无法在一个函数模板内针对不同具体类型写出差异化代码。
2. **替代方案 A（仅允许带 Trait 约束的参数包展开，定义处仍全量检查）**：
   - 优点：保留定义处 100% 检查，无实例化期类型错误；
   - 局限：无法表达“若 `T` 实现了可选 `FastEncode` 则走快路径、否则走通用路径”的条件特化，也无法衔接后续 `P-16` 的任意结构体字段展开（不同 `struct` 字段名与字段类型各异，无法用单一 Trait Bound 在定义处刻画）。
3. **替代方案 B（完全不引入 `@spin fn<T>`，仅保留模式 I）**：
   - 局限：完全丧失语言内类型驱动代码生成能力，与 [`surface/02` §4.3](../reference/05_modules_blueprints_and_stdlib_surface.md#L69) 禁绝 `build.rs` 后的工程需求矛盾。
（完整对比列入 [§8 裁定 2](#8-待裁定项pending-decisions) 供用户拍板。）

#### 3.4.2 精确流水线卡位：零重入保卫 `FlowImpl` 视图溯源与 Effect 推导（回应 `DM3` & 红队盲区 1）
对照 [`compiler_architecture_guide.md` §1](../../../rules/compiler_architecture_guide.md) 与 [`sema/check.ts:127-155`](../../../../compiler/src/sema/check.ts#L127-L155)，`.spun` 展开**绝不能**晚于 `checkOwnership`（否则调用点拿不到 `.spun` 实例函数的精确 `FlowImpl` 视图流摘要，会漏检悬垂视图 `E0207` 或错误效果 `E0204`），也无需把 `decl_check` 改造成边跑边插 AST 的复杂重入结构。完整五步单向阶段模型如下：

```mermaid
flowchart TD
    S1["第 1 步：词法与语法解析 (lex -> rd_parser)<br>全部分支（含平台死分支与 @spin fn 原体）均须语法良构"]
    S2["第 2 步：平台 @spin if 静态裁剪 & 模板预检<br>1. 在 resolver 前裁去未选中平台分支<br>2. 检查 @spin for 禁 break/continue 屏障及 pub @spin fn 定义处自包含性"]
    S3["第 3 步：主模块 resolve + decl_check（签名先行定型）<br>@spin fn 按签名参与调用点与【函数作值点】类型推断（instantiateSig）<br>ty_coverage 跳过未展开 SpinFnDecl 原体；收集待纺队列 (模板, 具体实参元组)"]
    S4["第 4 步：迭代纺出 .spun/<caller>.spun.jn 并二次解析定型<br>代入具体类型（嵌套调用 @spin fn 迭代至不动点，深度 <= 32）<br>ast_printer 格式化落盘 -> 标准 lex + parse -> resolve + decl_check + ty_coverage<br>将调用点与作值点重绑至具体 .spun 实例函数"]
    S5["第 5 步：全模块统一所有权、视图流与效果检查及后端生成<br>主模块与 .spun 实例函数共同进入：<br>buildBorrowCfg -> checkOwnership (精确推导 FlowImpl) -> inferEffects -> jrt / C99"]
    S1 --> S2 --> S3 --> S4 --> S5
```

- **覆盖两类实例化入口**：除直接调用 `tpl(x)` 外，将 `@spin fn` **作为函数值**赋给期望 `fn` 类型的位置（`val f: fn(Order) -> String = encode`，[`next/01` §3.4](../reference/03_traits_and_generics.md#L436-L445)）同样由 `instantiateSig` 推出具体类型实参并入待纺队列，重绑至生成的具体实例函数；
- **禁止普通泛型转发未知类型形参（具体类型可达律）**：在普通运行期泛型函数 `fn normal<U>(u: U)` 内禁止拿未具体化的 `U` 调用 `@spin fn<T>`（报 `E0344`，提示将外层函数亦声明为 `@spin fn`）；
- **`trait` 与 `impl Trait` 禁令**：`trait` 声明与 `impl Trait for Type` 中**禁止**声明 `@spin fn`（虚表 `VTable` 槽位要求固定函数指针，模板无法入表）；仅允许模块级自由函数与固有 `impl` 方法声明为 `@spin fn`；
- **对 `E31` / `E36` / `E37` 门禁的守恒**：
  - `E36`（`ty_coverage.ts`）：跳过未展开的 `SpinFnDecl` 模板原体，对二次解析并入的所有 `.spun` 具体 `FnDecl` 执行 100% 节点定型单次写入断言（已在导出副本原型实测验证通过）；
  - `E37`（`state_guard.ts`）：待纺队列与实例表全部挂在单次 `checkModuleReport` 局部上下文对象上，**零新增模块级可变全局变量**，天然满足进程内多文件连续检查与 `E31` 交叉校验。

#### 3.4.3 `$` 编译期元变量与 `@spin for $k in lo..hi` 展开规则（红队盲区 3、4 防御）
1. **词法与作用域隔离（`$` 前缀）**：
   - `@spin for` 的循环绑定变量**必须以 `$` 开头**（如 `@spin for $i in 0..4 { ... }`，写普通标识符如 `for i` 在解析期直接报错提示改为 `$i`）；
   - `$ident` 仅允许在外围 `@spin for` 作用域内引用，编译期展开写入 `.spun` 时原地替换为对应编译期常量字面量（不产生任何运行期绑定，视觉与作用域均与运行期变量彻底隔离）；
   - 禁止嵌套 `@spin for` 使用同名 `$i` 遮蔽外层元变量（对齐现行 `R15` `E0316_NAME_SHADOWS_OUTER_NAME` 禁遮蔽规则；注：原稿写作 `E0111` 系旧编号，现行 `E0111` 为 `drop(x)` 形态，2026-12-15 `S3-Spin-4` 订正）；`@spin for` 之外出现悬空 `$ident` 静态报错；区间端点 `lo..hi`（及 `lo..=hi`）须为编译期整型常量。
2. **每轮独立块作用域（防 `E0317` 局部重名，原型实测发现）**：
   - 现行 [`next/00` 附录 A.5 第 661–663 行](../reference/14_grammar_reference.md#L661-L663) 的 `Stmt` 无裸 `{ ... }` 块语句；因此 `@spin for` 每轮展开在 `.spun` 中**规范化包裹为 `if true { ... }` 独立子块**（探针 [`p18`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18_spin_template_two_phase_pos.jn) 原型实测验证：既隔离每轮内部的 `val item` 避免同层重复声明 `E0317`，又严格保持每轮末尾 LIFO 确定性析构时点）。
3. **严禁跨越或指向 `@spin for` 的 `break` / `continue`（2026-11-17 用户确认）**：
   - 在 `@spin for` 体内（除其内部完整嵌套的独立运行期 `while` / `for` 循环自身内部无标签跳出该内层运行期循环外），**一律禁止任何指向或跨越 `@spin for` 边界的 `break` / `continue`（无论是否带 `:label` 标签）**，静态报错提示“编译期跳过某轮请用 `@spin if`，运行期提前退出函数请用 `return`”（探针 [`p19`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p19_spin_for_break_neg.jn) 原型已实测拦截）。
4. **防编译期膨胀的三重硬上限（回应 `B.7.2 #5` & 红队盲区 3）**：
   - **模板实例化链深度上限** `MAX_SPIN_INST_DEPTH = 32`（拦截 `@spin fn bomb<T>(x: T) { bomb((x, x)) }` 无限类型繁殖）；
   - **单次 `@spin for` 展开迭代上限** `MAX_SPIN_UNROLL = 256`；
   - **单模块 `.spun` 最大实例函数数** `MAX_SPUN_INSTANCES_PER_MOD = 1,024`（及单文件产出上限 `65,536` 个 Token）。超限立即中止并打印实例化膨胀链。

#### 3.4.4 `.spun/` 编译产物的生命周期、缓存键与三段式诊断回指（回应 `B.7.2 #2, #3`）
1. **编译产物属性与生命周期（2026-11-17 用户确认）**：
   - **不入版本库**：`.spun/` 列入项目默认 `.gitignore`，属纯编译产物；无模式 II 实例化的模块不创建 `.spun/<mod>.spun.jn`；
   - **确定性排序**：同一模块内多个实例函数按 `(template_decl_order, CanonicalTypeKey_lex_order)` 确定性排序输出，多轮构建字节级稳定；
   - **禁止手改与自动覆盖/清理**：文件首行固定写入 `// @generated by jenny @spin — DO NOT EDIT`；编译器每次构建计算期望内容 SHA-256，若磁盘文件缺失或哈希不符（含被人为修改）则直接原子覆盖重写；当前模块不再产生任何 `.spun` 实例时自动删除陈旧的 `.spun/<mod>.spun.jn`；
   - **增量缓存键组成**：`CacheKey = SHA256(compiler_version, target_triple_and_features, template_ast_hash, transitive_const_fn_hashes, canonical_type_args_key)`。
2. **三段式诊断回指格式（回应 `B.7.2 #3`）**：
   生成的 `.spun/<mod>.spun.jn` 通过源位置映射表记录每个语句节点对应的模板源行与触发实例化的调用点；当二阶段检查器在 `.spun` 内报错时，结构化文本与 `--ai-json` 同时输出**三处位置**（已在探针 [`p18b`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18b_spin_template_spun_err_neg.jn) 原型实测验证）：
   - **主位置**：`.spun/<mod>.spun.jn:<line>:<col>`（展开后的具体平铺代码行，直观展示具体类型与违例点）；
   - **关联位置 1（模板源位置）**：`<template_file>.jn:<line>:<col>`（提示模板作者或 AI 可修改的源码行）；
   - **关联位置 2（实例化调用点）**：`<caller_file>.jn:<line>:<col>`（附具体类型实参绑定表，如 `T = heap Boxed`）。

---

### 3.5 `.jni` 蓝图、包发布第三平面（`P-13` AST）与跨模块可见性守恒（问题 8 & 红队盲区 2）

结合 [`surface/02` §1–§4](../reference/05_modules_blueprints_and_stdlib_surface.md) 与 [`P-13` §2.3](../../archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md#L59-L80)“发布 `.jni` + 编译产物第三平面 AST”的分发模型，严格区分两种跨模块情形：

1. **`.jni` 签名契约规则**：
   - 跨模块公开的 `pub const fn` 与 `pub @spin fn<T>`（及包内 `pkg` 级）必须在 `.jni` 的 `jenny_decl` 区声明**无函数体签名**（含可选 `requires` / `ensures` 契约：契约表达式本身在定义处按签名静态检查，展开时自动织入 `.spun` 实例函数），并在配对 `.jn` 中提供函数体实现（缺实现报 `E0104`）；
   - `.jni` 中严禁直接写 `const fn` / `@spin fn` 的函数体、`const { ... }` 块或 `@spin if`（探针 [`p13`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn)）。
2. **包发布时的两类产物归属（2026-11-17 讨论确认）**：
   - **情况 A（包内部已触发的 `.spun` 实例）**：库包 `lib` 在自身 `.jn` 实现内部调用 `@spin fn` 产生的 `.spun` 实例，在 `lib` 构建打包时已确定具体类型并完成检查，直接作为普通已编译函数封入 `lib` 发布的编译产物与目标库中，下游无需重纺；此时包内私有 `@spin fn` 调用本模块私有函数完全自由。
   - **情况 B（导出 `pub @spin fn<T>` / `pub const fn` 供下游传新类型调用）**：`lib` 发布时，将 `pub @spin fn<T>` 的**未展开模板 AST** 与 `pub const fn` 的**函数体 AST** 纳入模块第三平面产物（`.jnast`）随 `.jni` 一并发布；当下游包 `app` 以自身新定义的 `struct MyOrder` 调用 `lib.encode(my_order)` 时，编译器读取该模板 AST，在**调用方 `app` 的 `.spun/<app_mod>.spun.jn`** 中纺出实例（顺着依赖 DAG 单向流动，绝不反向污染 `lib` 或触发 `E0502` 循环依赖）。
3. **跨模块可见性双向守恒（红队盲区 2 防御）**：
   - **定义处自包含预检**：因 `pub @spin fn` 的实例在下游包生成并链接，其函数体内**禁止引用可见性低于自身的本模块私有函数/私有类型/私有常量**（`pub @spin fn` 仅可引用 `pub` 项，`pkg @spin fn` 仅可引用 `pub`/`pkg` 项），在**模板定义处**直接静态报错拦截，杜绝留到下游发生符号不可见或 C 链接器 `undefined symbol`；
   - **实参成员可见性守恒**：`.spun` 实例函数虽物理落在调用方 `.spun/` 目录，但模板体内部对类型形参 `T` 成员（如字段访问）的可见性判定，严格按**模板定义所在模块**的权限核验（外部包模板无法越权偷读调用方 `MyOrder` 的模块私有字段，违者报 `P-26` 的 `E0519_FIELD_NOT_VISIBLE`）。

---

### 3.6 规范归宿、门禁放开计划与 `jrt` 差分验证机制（补答评审 `M4` 三问）

#### 3.6.1 规范归宿论证：新建专卷 `next/11` vs 并入 `next/00`、`next/01`（`M4 #1`）

| 维度 | 方案 A（推荐）：**新建专卷 `next/11_comptime_and_spin.md`** | 方案 B：拆散并入 `next/00` §3.6 与 `next/01` §4.2 |
| :--- | :--- | :--- |
| **与现行规范承诺的一致性** | **直接兑现 [`next/00` §3.6 第 304 行](../reference/01_declarations_expressions_and_control_flow.md#L304)“语义见……与元编程卷”**，彻底消除 `D166` 悬空引用 | 须删改 `next/00` 对元编程卷的引用 |
| **体量与职责内聚性** | `const fn`/`const {}` 沙箱、平台与泛型 `@spin if`、`.spun` 两阶段流水线、`$` 元变量、跨包第三平面规则及未来 `P-16`/`P-29` 钩子合计逾 350 行，独立成卷结构清晰 | `next/00`（已 839 行，专司基础语法与控制流）与 `next/01`（已 656 行，专司 Trait 与泛型）严重膨胀且跨两卷割裂 `.spun` 规则 |

**推荐方案 A（新建 `next/11_comptime_and_spin.md`）**，配套最小改动：
- `next/00`：§3.6 缩为 5 行导览并指向 `next/11`；附录 A.2/A.4/A.7 更新 `ConstFnDecl`、`ConstBlockExpr`、`SpinDecl`、`SpinExpr` 产生式；附录 B.2 第 6 条（第 819 行）补注 `2026-11-17 P-30 v2` 状态；
- `next/01`：§3.2 `JnTypeDict` 补 `pred_mask: u32`；§4.1 第 498 行与 §4.2 容器示例指向 `next/11`；
- `next/09`：第 35 行 `@spin` 保留名摘要更新为“`@spin if` / `@spin for` / `@spin fn`（原 `@spin expr` 退役改归 `const { ... }`）”；
- `surface/02`：§2 与 §4.3 第 69 行补 `.jni` 签名契约与 `.spun/` 编译产物边界引用。

#### 3.6.2 从 `D166` `E0109` 开始的分切片门禁放开计划（`M4 #2`）

| 阶段节点 | 已放开（正常编译执行）的形态 | 继续由 `feature_gate.ts` / 解析器报 **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**（或语法拒绝）的形态 |
| :--- | :--- | :--- |
| **起点（`D166` 落地后）** | 无 | 全部 `SpinDecl`（`@spin fn`）、全部 `SpinExpr`（`@spin if`、`@spin expr`）均报 `E0109` |
| **切片 1（`S3-Spin-1`）** | 顶层与语句/表达式位**第一类静态/平台条件** `@spin if`（含 `spin.*`） | 普通泛型内 `@spin if T is ...`、`@spin fn`、`@spin for`、`const fn`、`const { ... }` 仍报 `E0109`；`@spin expr` 报退役迁移提示 |
| **切片 2（`S3-Spin-2`）** | 切片 1 + 普通泛型 `fn<T>` 内 **`@spin if T is <10项闭合内建谓词>`** | `@spin fn`、`@spin for`、`const fn`、`const { ... }` 仍报 `E0109` |
| **切片 3（`S3-Spin-3`）** | 切片 1–2 + **`const fn` 与 `const { ... }`**（打通 `const` / `[N]T`） | `@spin fn`、`@spin for` 仍报 `E0109` |
| **切片 4（`S3-Spin-4`）** | 切片 1–3 + **`@spin fn<T>` 模板、`@spin for $k in lo..hi` 与 `.spun/` 两阶段管线** | 未来后置特性（`@spin dsl`、`fields_of<T>()` 结构反射、`...T` 变长包展开）继续保持门禁拦截，直至对应提案拍板落地 |

#### 3.6.3 `jrt` 参考执行如何建模与差分验证结果（`M4 #3`）
`jrt` 从三个正交层面验证编译期求值与 `@spin` 纺纱的正确性，杜绝“编译期求值器自说自话无裁判”：
1. **模式 I 字典传递建模与双模式差分（`TypeDict.predMask`）**：
   - 在 [`compiler/src/backend/js/gen.ts`](../../../../compiler/src/backend/js/gen.ts) 的 `dictTmpl` 与 [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts) 的 `TypeDict` 中增加 `predMask: number`（按具体实参类型静态算出 10 位掩码传入 `__td`）；
   - 普通泛型函数内的 `@spin if T is P` 在 `jrt` 字典传递模式下编译为 `if ((__td_T.predMask & MASK_P) !== 0)`；测试矩阵对同一泛型函数对比“直接读字典运行”与“手动特化折叠版运行”的返回值与析构计数（验证双模式逐指令等价不变式）。
2. **`ConstEval` 编译期求值器的运行期 `jrt` 差分裁判（Differential Oracle）**：
   - 因为每一个 `const fn f(x1, ...)` 同时也是合法的纯运行期 Jenny 函数，`gen.ts` 照常为 `const fn` 生成运行期 JS 函数；
   - 回归套件对每个 `const fn` 测试用例同时生成 `val a = const { f(args) }`（走编译期 `ConstEval` 折叠为常量字面量）与 `val b = f(args)`（走运行期 `jrt` 逐指令执行），在运行期强断言 **`a == b`**（浮点连符号位与 NaN 位模式比对），使 `jrt` 直接充当 `ConstEval` 的独立精确裁判！
3. **模式 II `.spun` 实例的 `jrt` 全量运行期校验**：
   - `.spun/<mod>.spun.jn` 经二次解析后与手写 `FnDecl` 走完全相同的 `gen.ts` 代码生成路径，直接接受 `jrt` 的移动槽位追踪（`READ_MOVED` / `DOUBLE_DROP`）、句柄/围栏运行期借用校验与 `requires`/`ensures` 契约断言检验（已在导出副本原型 `p18` 实测跑通）。

---

### 3.7 与 `P-29` `...T`、`P-16` 结构反射的预留接口（问题 9、10）

本提案（选 B）在切片 4 铺好 `.spun` 两阶段管线与 `$` 元变量底座，只预留以下精确挂载槽位、不在本案展开其内部语义：
1. **对接 [`P-29`](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) §4.5 变长类型包 `...T`**：未来开放用户级 `...T` 时，仅对 `@spin fn f<...T>(...)` 放开 `PackGenericParam`，在 `.spun` 纺纱阶段将 `...T` 按调用点元组实参展开为定长形参列表 `p0: T0, p1: T1, ...`，复用 `$i` 元变量索引；普通 `fn` 继续禁止 `...T`。
2. **对接 [`P-16`](./compile_time_reflection_and_meta_attributes_proposal.md) 结构反射**：未来 `P-16 v2` 只需在 `SpinIterable` 中增补 `fields_of<T>()` / `variants_of<T>()` 并在 `PostfixOp` 增补成员拼接 `expr.$f`（在 `.spun` 中直接打印为普通字段访问 `expr.<field_name>`），即可零冲突复用本案 `.spun` 二阶段类型、可见性（`E0519`）与借用检查。

---

### 3.8 文法、关键字、属性与诊断码真值源影响（问题 10）

#### 3.8.1 表面文法增量（[`next/00` 附录 A](../reference/14_grammar_reference.md#L775-L780)）

```ebnf
(* A.2 / A.4 新增 const fn 声明：与 ConstDecl 共享 [Visibility] "const" 前缀，按第 2 记号 "fn" vs Ident LL(2) 消歧 *)
ConstFnDecl     = [ AttributeList ] , [ Visibility ] , "const" , "fn" , Ident , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , "->" , TypeExpr , [ ContractList ] , Block ;

(* A.3 PrimaryExpr 新增内联常量求值块，退役 @spin expr *)
ConstBlockExpr  = "const" , Block ;

(* A.7 @spin 条件裁剪、模板函数与编译期展开循环 *)
SpinDecl        = [ AttributeList ] , [ Visibility ] , "@spin" , "fn" , Ident , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] , [ ContractList ] , Block
                | "@spin" , "if" , Expr , TopDeclBlock , [ "else" , ( TopDeclBlock | SpinDecl ) ] ;
TopDeclBlock    = "{" , { TopLevelItem } , "}" ;

SpinExpr        = "@spin" , "if" , Expr , Block , [ "else" , ( Block | SpinExpr ) ]
                | "@spin" , "for" , MetaIdent , "in" , Expr , Block ;

(* A.8 词法新增编译期元变量标识符：仅在 @spin for 绑定与体内合法 *)
MetaIdent       = "$" , Ident ;
```

- **`@spin` 后的保留上下文词规则（回应 `DM2`）**：`@spin` 之后紧跟的标识符位置封闭保留给语言元编程引导词（当前有效：`fn`、`if`、`for`；历史退役提示：`expr`；未来预留：`dsl`），不允许将普通标识符紧跟在 `@spin` 后。

#### 3.8.2 属性与诊断码影响
- **[`next/09_attributes_registry.md`](../reference/16_attributes_registry.md#L35)**：`@spin` 保持为“保留名”（元编程语法前缀，不入普通 `Attribute` 表）。
- **[`next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)**：
  - 扩充现行 `E0344_NON_CONST_EXPR`：覆盖 `const { ... }` 捕获运行期变量、`@spin if` 非法条件谓词、普通泛型内误写 `T is ConcreteType / UserTrait` 或转发未知 `U` 给 `@spin fn`；
  - 建议新增 **`SPIN_EVAL_ERROR`**（合入时由 `next/08` 分配 `E03xx` 下一空号，不预占号）：报告 `const fn` 纯度违例（含外部效果、堆分配、违反 `struct invariant`）、`const` 求值超步数/递归深度上限、`@spin fn` / `@spin for` 超展开上限、`@spin for` 内违禁 `break`/`continue`、以及 `pub @spin fn` 定义处引用模块私有项（备选：零新增码，并入 `E0344` / `E0504`）。

---

## 4. 正反例表（26 个探针：现行实测 + 导出副本原型实测 + 目标推导）

全部探针与脚本位于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/README.md)，现行实测见 [`results_current.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_current.txt)，导出副本原型实测见 [`results_proto_spun.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_proto_spun.txt)。

| 编号 | 探针文件与场景 | 核心代码片段 | 现行编译器（`S2.2`）与 `jrt` **实测** | `P-30 v2` 落地后表现（标注**原型实测**或**推导**） |
| :--- | :--- | :--- | :--- | :--- |
| **P01**（正例） | [`p01_spin_if_expr_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p01_spin_if_expr_pos.jn)<br>值位置常量 `@spin if` | `val x: i32 = @spin if true { 10 } else { 20 }` | **实测**：`check` 拒 `[E0348]`；`jrt` 报 `UNSUPPORTED` | **推导**：`resolver` 前折叠为 `10`，`check` 接受，`jrt` 返回 `10` |
| **P02**（正例） | [`p02_spin_if_stmt_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn)<br>块尾语句位 `@spin if` | `@spin if true { return 11 } else { return 22 }` | **实测**：`check` 拒 `[E0336]`；`jrt` 报 `UNSUPPORTED` | **推导**：折叠为 `return 11`，`check` 接受，`jrt` 返回 `11` |
| **P02b**（正例） | [`p02b_spin_if_stmt_ice.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn)<br>非块尾语句位 `@spin if` | `var x: i32 = 0`<br>`@spin if true { x = 11 } else { x = 22 }` | **实测**：触发 **`TyCoverageError` ICE** | **推导**：消除 ICE，`check` 接受，`jrt` 返回 `11` |
| **P03**（反例） | [`p03_spin_if_branch_type_mismatch_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn)<br>双检值位分支类型不符 | `@spin if T is TrivialCopy { 42 } else { "hello" }`（原探针为常量条件对照） | **实测**：`check` 报 `[E0348]` | **推导**：类型谓词双检下报 `[E0345]`；纯静态条件裁剪后按选中分支类型核对去向 |
| **P04**（反例） | [`p04_spin_if_unselected_branch_err_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn)<br>未选中分支含未声明名 | `val x: i32 = @spin if true { 42 } else { undeclared_ident + "bad" }` | **实测**：`check` 拒 `[E0347]` | **推导**：纯静态条件（第一类）在 `resolver` 前裁去死分支故不报 `E0347`（见 `p07b`）；泛型 `T is P`（第二类）两分支全检仍报 `[E0347]` |
| **P05**（正例） | [`p05_spin_if_generic_intrinsic_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn)<br>普通泛型 `@spin if T is TrivialCopy` | `pub fn classify<T>(x: T) -> i32 { @spin if T is TrivialCopy { return 1 } ... }` | **实测**：`check` 拒 `[E0347, E0336]` | **推导**：`check` 接受；`jrt` 读 `TypeDict.predMask` 与单态化均返回 `1` |
| **P06**（反例） | [`p06_spin_if_generic_user_trait_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)<br>普通泛型无约束 `T is MyTrait` | `pub fn bad_dispatch<T>(x: T) -> i32 { @spin if T is MyTrait { return x.tag() } ... }` | **实测**：`check` 拒 `[E0347, E0336]` | **推导**：普通 `fn` 内拒绝报 `[E0344]`（提示加 `T: MyTrait` 约束或改标 `@spin fn`） |
| **P07**（正例） | [`p07_spin_if_platform_cfg_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07_spin_if_platform_cfg_pos.jn)<br>`spin.target_arch` 查询 | `val bits: i32 = @spin if spin.target_arch == "x86_64" { 64 } else { 32 }` | **实测**：`check` 拒 `[E0347] 名字 spin 未声明` | **推导**：x86_64 目标上 `resolver` 前折叠为 `64`，`jrt` 返回 `64` |
| **P07b**（正例） | [`p07b_spin_if_cross_platform_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07b_spin_if_cross_platform_pos.jn)<br>`M2` 跨平台分支引不存在模块 | `@spin if spin.target_os == "windows" { return win_api.current_codepage() } else { return posix_only.nonexistent_syscall() }` | **实测**：`check` 拒 `[E0347]`（报 `spin` 与 `posix_only` 未声明）及 `[E0336]` | **原型实测**：`resolver` 前裁去 `else`，`check` 零诊断通过（含 `E36`），`jrt` 运行返回 `65001` |
| **P07c**（正例） | [`p07c_spin_if_top_level_decl_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07c_spin_if_top_level_decl_pos.jn)<br>顶层声明位 `@spin if` | `@spin if spin.target_os == "windows" { fn platform_sep() -> i32 { return 92 } } else { ... }` | **实测**：`parse` 拒 `[E0105]` 且两分支穿透触发 `[E0317]` 重名 | **原型实测**：顶层透明注入选中分支声明，`check` 零诊断通过，`jrt` 返回 `92` |
| **P07d**（反例） | [`p07d_spin_if_platform_syntax_err_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07d_spin_if_platform_syntax_err_neg.jn)<br>`M2` 跨平台死分支语法错误 | `@spin if spin.target_os == "windows" { return 1 } else { val = ; }` | **实测**：`parse` 拒 `[E0105]` | **原型实测**：死分支仍过 Parser，第 1 阶段直接报 `[E0105]` 拦截语法腐烂 |
| **P08**（退役反例） | [`p08_spin_expr_basic_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08_spin_expr_basic_pos.jn)<br>旧 `@spin expr` 写法 | `val x: i32 = @spin expr { ... }` | **实测**：`check` 拒 `[E0348]` | **推导**：`v2` 退役 `@spin expr`，解析报诊断提示改为 `const { ... }` |
| **P08b**（正例） | [`p08b_const_fn_and_const_block_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08b_const_fn_and_const_block_pos.jn)<br>`const fn` 与 `const { ... }` | `const fn fib(n: i32) -> i32 { ... }`<br>`const BUF_LEN: isize = fib(6).as<isize>()`<br>`val inline_c: i32 = const { fib(10) }` | **实测**：`parse` 拒 `[E0105]`（`期望 const 常量名，得到 fn`；`期望表达式，得到 const`） | **推导**：`BUF_LEN = 8`、`inline_c = 55`，`check` 接受，且 `jrt` 差分验证 `const { fib(10) } == fib(10)` 返回 `56` |
| **P09**（历史对照） | [`p09_spin_fn_pure_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p09_spin_fn_pure_pos.jn)<br>`v1` `@spin fn` 算常量 | `@spin fn fib(n: i32) -> i32` + `@spin expr { fib(10) }` | **实测**：`check` 报 7 处 `[E0347]` | **推导**：`v2` 迁移为 `p08b` 的 `const fn` + `const { ... }` |
| **P10**（反例） | [`p10_spin_fn_recursion_limit_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn)<br>编译期递归超上限 | `const fn inf(n: i64) -> i64 { return inf(n + 1) }`（原探针作 `@spin fn`） | **实测**：`check` 报 `[E0347]` | **推导**：`ConstEval` 达深度上限 `128` 中止并报 `[SPIN_EVAL_ERROR]` |
| **P11**（反例） | [`p11_spin_fn_side_effect_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn)<br>编译期纯函数含 I/O 或堆分配 | 函数体内调 `io.println` 或 `new heap 1` | **实测**：`check` 报 `[E0347, E0312]` | **推导**：定义处纯度检查拒绝并报 `[SPIN_EVAL_ERROR]` |
| **P12**（正例） | [`p12_spin_const_and_array_len_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn)<br>用于 `const` 与 `[N]T` 长度 | `const BUF_LEN: usize = calc_size(2)`，`pub data: [BUF_LEN]i32` | **实测**：`check` 拒 `[E0347, E0344]` | **推导**：`ConstEval` 求得 `BUF_LEN = 8`，`[8]i32` 定型通过 |
| **P13**（反例） | [`p13_spin_in_jni_blueprint_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn)<br>`.jni` 写函数体或求值块 | `.jni` 的 `jenny_decl` 含带体 `@spin fn` | **实测**：`check` 拒 `[E0347, E0344]` | **推导**：蓝图语法检查拒绝 `.jni` 中的函数体、`@spin if` 与 `const { ... }` |
| **P14a**（正例） | [`p14a_pub_spin_fn_syntax.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)<br>`pub @spin fn` 可见性语法 | `pub @spin fn exported_add...` | **实测**：解析器丢弃 `pub`；`check` 报 `[E0347]` | **原型实测（解析）+ 推导**：`parseAtDecl` 保留 `vis: "pub"`，通过检查 |
| **P14b**（反例） | [`p14b_spin_fn_cross_module.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p14b_spin_fn_cross_module.jn)<br>跨模块调私有 `@spin fn` | `util/meta.jn` 私有 `@spin fn helper`，`main.jn` 调 `meta.helper(21)` | **实测**：`check` 拒 `[E0347]` | **推导**：私有 `@spin fn` 跨模块不可见报 `[E0347]`；标 `pub` 并在 `.jni` 声明签名后跨模块可实例化 |
| **P15**（反例） | [`p15_spin_if_ownership_sigma_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)<br>`@spin if` 内移走资源后复用 | `@spin if true { val a = consume(own p) } ... return p.v` | **实测**：触发 **`TyCoverageError` ICE** | **推导**：无 ICE，在 `return p.v` 准确报 `[E0201_USE_AFTER_OWN]` |
| **P16**（反例） | [`p16_spin_fn_non_const_arg_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn)<br>内联求值块捕获运行期形参 | `fn compute(rt_arg: i32) { val y = const { double_it(rt_arg) } }` | **实测**：`check` 报 `[E0347]` | **推导**：捕获屏障拦截 `rt_arg`，报 `[E0344_NON_CONST_EXPR]` |
| **P17**（反例/暂缓） | [`p17_spin_dsl_two_phase.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p17_spin_dsl_two_phase.jn)<br>暂缓项 `@spin dsl` 声明与调用 | `@spin dsl fsm(...)` + `@spin fsm(InvoiceFsm) { ... }` | **实测**：`parse` 拒 `[E0105]` | **原型实测 + 推导**：本版不做 `@spin dsl`，维持解析拒绝（或 `E0109` 门禁） |
| **P18**（正例） | [`p18_spin_template_two_phase_pos.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18_spin_template_two_phase_pos.jn)<br>`@spin fn<T>` + `T is i32` + `@spin for $i` | `@spin fn sum4_or_zero<T>(arr: [4]T) -> i32` 含 `@spin if T is i32` 与 `@spin for $i in 0..4`，以 `[4]i32` 和 `[4]bool` 调用 | **实测**：词法拒 `"$"`，解析拒 `<T>` 与 `@spin for`，报 `[E0105, E0347]` | **原型实测**：纺出 `.spun/p18_spin_template_two_phase_pos.spun.jn` 两个实例函数，二次解析后全量 `check` 零诊断通过（含 `E36`），`jrt` 运行返回 `100` |
| **P18b**（反例） | [`p18b_spin_template_spun_err_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18b_spin_template_spun_err_neg.jn)<br>`.spun` 实例二次移动线性值 | `@spin fn bad_double_use<T>(own x: T)` 以 `heap Boxed` 调用，体内两次 `sink(own x)` | **实测**：解析拒 `<T>`，报 `[E0105, E0347]` | **原型实测**：纺出 `.spun` 后由现行 `ownership_checker` 捕获 `[E0201_USE_AFTER_OWN]`，同时输出 `.spun:5` + 模板行 `:12` + 调用点 `:20` 三段位置 |
| **P19**（反例） | [`p19_spin_for_break_neg.jn`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p19_spin_for_break_neg.jn)<br>`@spin for` 内写 `break` | `while i < 1 { @spin for $k in 0..4 { if i == $k { break } } }` | **实测**：词法拒 `"$"`，报 `[E0105]` | **原型实测**：第 1 阶段静态屏障直接拒绝 `break`（防展开后静默跳出外层 `while`） |

---

## 5. 落地触点清单（Touchpoint Checklist）

### 5.1 规范卷触点
1. **新建 [`docs/design/specs/next/11_comptime_and_spin.md`](../reference/)（待拍板创建）**：承载 `const fn` / `const { ... }`、两类 `@spin if`、`@spin fn<T>` 模板、`$` 元变量与 `@spin for $k`、`.spun/` 生命周期及跨包第三平面规则，并在 [`docs/design/specs/README.md`](../README.md) §2 登记。
2. **[`docs/design/specs/next/00_syntax_and_control_flow.md`](../reference/14_grammar_reference.md)**：
   - **§3.6（第 302–304 行）**：改为导览并指向 `next/11`，注明 `@spin expr` 退役改归 `const { ... }`；
   - **附录 A.2 / A.3 / A.7 / A.8（第 775–790 行）**：更新 `ConstFnDecl`、`ConstBlockExpr`、`SpinDecl`（补 `[Visibility]`、`[TypeParams]`、顶层 `@spin if`）、`SpinExpr`（补 `else @spin if`、`@spin for $k`）与 `MetaIdent`；
   - **附录 B.2 第 6 条（第 819 行）**：补注 `@spin dsl` 经 2026-11-17 用户重评后暂缓留待后续独立提案。
3. **[`docs/design/specs/next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md)**：
   - **§3.2（第 396–415 行）**：在十元组 `JnTypeDict` 登记 `pred_mask: u32`，写明不影响 `type_id`（§2.2）；
   - **§3.3、§4.1（第 498 行）、§4.2（第 566–579 行）**：写明普通泛型 `fn<T>` 仅接 10 项闭合内建谓词（定义处双检），无约束模板走 `next/11` `@spin fn<T>` $\rightarrow$ `.spun/`。
4. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../reference/05_modules_blueprints_and_stdlib_surface.md)**：
   - **§2、§4.3（第 69 行）**：补充 `.jni` 声明无体 `pub const fn` / `pub @spin fn<T>` 签名、禁止在 `.jni` 写 `@spin if` / `const { ... }`、第三平面携带模板 AST、以及 `.spun/` 不入版本库规则。
5. **[`docs/design/specs/next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)** & **[`next/09_attributes_registry.md`](../reference/16_attributes_registry.md#L35)**：
   - `next/08` 更新 `E0344` 说明并按裁定分配 `SPIN_EVAL_ERROR`；`next/09` 第 35 行更新 `@spin` 保留名摘要。
6. **[`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md)**：补齐 `const fn` / `const {}` / `@spin if` / `@spin fn` / `@spin for $k` 正反例条目。

### 5.2 单一真值源与生成物触点
1. `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts`：由 `next/00` 经 `grammar-sync` 生成；
2. `compiler/src/diagnostics/registry.gen.ts`：由 `next/08` 经 `diag-sync` 生成；
3. `compiler/src/attributes/` 生成物：由 `next/09` 经 `attr-sync` 校验。

### 5.3 编译器与 `jrt` 实现触点
1. **词法、解析与门禁（`lexer.ts`、`surface_ast.ts`、`core/ast.ts`、`spin_meta/index.ts`、`core_decl/index.ts`、`expr_core/index.ts`、`feature_gate.ts`）**：支持 `$ident`、`const fn`、`const { ... }`、`SpinDecl`（`vis`、`typeParams`、顶层 `@spin if`）、`@spin for $k`，按 §3.6.2 分片切换 `E0109` 门禁。
2. **阶段 1 平台裁剪与阶段 2 `.spun` 纺纱器（新增 `sema/spin_weaver.ts`，接入 `sema/check.ts`）**：
   - 在 `resolveModule` 前裁剪静态/平台 `@spin if`；
   - 在 `checkDeclRules` 后、`buildBorrowCfg` / `checkOwnership` / `inferEffects` **之前**执行 `.spun` 队列纺纱（复用 `coreCall.inst.call.dictArgs` 与 [`ast_printer.ts`](../../../../compiler/src/frontend/ast_printer.ts) `printModule`），二次解析并重绑调用点与函数作值点；`ty_coverage.ts` 跳过未实例化 `SpinFnDecl` 原体；全部状态挂局部上下文（守 `E37` `state_reset.ts`）。
3. **检查器与 `ConstEval`（`resolver.ts`、`decl_check.ts`、`ownership_checker.ts`）**：
   - `resolver.ts` 识别 `T is <IntrinsicPredicate>`、登记 `SpinFnDecl` / `ConstFnDecl` 作用域、校验 `pub @spin fn` 定义处自包含性与实参成员可见性；
   - `decl_check.ts` 升级 `evalConstVal` 为 `ConstEval`（装入依赖 `.jn` 实现体、强校验 `struct invariant`、深度 128 / 步数 $10^6$）；
   - `ownership_checker.ts` 在普通泛型 `T is TrivialCopy / SharedValue` 分支内精化复制语义。
4. **`jrt` 后端与差分测试（`backend/js/gen.ts`、`runtime/jrt.ts`）**：`TypeDict` 增加 `predMask`；接入 `const { f(x) } == f(x)` 运行期差分套件。

---

## 6. 实施拆分（Implementation Staging & Gate Plan）

前置：`D166` 先为现行未实现的 `SpinDecl` / `SpinExpr` 补齐 `E0109` 门禁。本提案拍板后分 **4 个独立可验收切片** 递进放开：

| 切片 | 目标 | 放开门禁范围（其余保持 `E0109`） | 准出标准 |
| :--- | :--- | :--- | :--- |
| **`S3-Spin-1`** | 平台与静态 `@spin if`（顶层 + 语句/表达式位）及语句位 ICE 修复 | 仅放开第一类静态/平台条件 `@spin if`（含 `spin.*`）；`T is ...`、`@spin fn`、`@spin for`、`const fn`/`const {}` 保持 `E0109` | 消除 `p02b`/`p15` `TyCoverageError` ICE；`.jni` 禁写 `@spin if`；探针 `p01`、`p02`、`p02b`、`p07`、`p07b`、`p07c`、`p07d`、`p15` 全部通过，`regress --full` 全绿 |
| **`S3-Spin-2`** | 普通受约束泛型内 `@spin if T is <内建谓词>` 与 `JnTypeDict.pred_mask` | 增开普通 `fn<T>` 内 10 项闭合内建谓词 `@spin if`；拦截 `T is Concrete / UserTrait` | 定义处双分支全检 + 所有权精化；`gen.ts` / `jrt` `predMask` 双模式等价验证通过；探针 `p03`～`p06` 达标 |
| **`S3-Spin-3`** | `const fn` 与 `const { ... }` 编译期求值引擎及 `jrt` 差分 | 增开 `const fn` 与 `const { ... }`，正式退役 `@spin expr` | `ConstEval`（含跨模块 `.jn` 装载、`struct invariant` 核验、深度 128 / 步数 $10^6$）打通 `const` 与 `[N]T`；`const { f(x) } == f(x)` `jrt` 差分全绿；探针 `p08`、`p08b`、`p10`～`p12`、`p16` 达标 |
| **`S3-Spin-4`** | `@spin fn<T>` 无约束模板、`@spin for $k` 与 `.spun/` 两阶段管线 | 增开 `@spin fn<T>` 与 `@spin for $k in lo..hi`；`@spin dsl`、`fields_of<T>()`、`...T` 继续保持门禁 | 落实 `decl_check → .spun → checkOwnership(FlowImpl) → inferEffects` 五步管线、三重防膨胀上限、跨模块可见性双向守恒与三段式回指；探针 `p13`、`p14a`、`p14b`、`p17`～`p19` 及视图逃逸 `E0207` 联动用例全部通过 |

---

## 7. 回测反查（Regression & Cross-Spec Verification）

按 [`regression_catalog.md`](../tests/regression_catalog.md) §2 从受影响章节反查核心公理：
1. **视图不逃逸公理（`core/03` K1-I0 / `E0203` / `E0207` / `FlowImpl`）**：
   - `const fn` / `const { ... }` 可回填值域严格排除一切 `IsView` 类型；
   - `.spun` 实例函数在 `checkOwnership` 之前并入模块，直接产出精确 `FlowImpl` 参与调用方吸收检验，杜绝借道 `@spin fn` 泄漏局部视图。
2. **唯一所有权与借用冻结公理（`core/02` `E0201` / `E0202` / `E0214`）**：
   - 普通泛型 `T is TrivialCopy` 仅在精化成立的 `then` 分支放行按位复制，`else` 分支维持保守 `UniqueMove ∧ NeedsDrop`；
   - `.spun` 实例代码 100% 经过 `ownership_checker`（原型 `p18b` 已实测拦住 `heap Boxed` 二次移动 `E0201`），`@spin for` 每轮 `if true { ... }` 保持作用域出口析构。
3. **结构体不变式与字段可见性（`surface/02` §3 `invariant`、`P-26` `E0519`）**：
   - `ConstEval` 构造结构体强制核验 `invariant`；跨模块 `@spin fn` 对实参字段按模板定义模块核验可见性。
4. **效果边界授予（`core/04` §5 `E0204`）**：
   - `inferEffects` 在 `.spun` 实例合入后运行，模板展开引入的任何效果均精确计入调用方并受 `Tapestry.toml` `allow_effects` 约束。
5. **现行语料兼容性**：扫描 `compiler/tests/spec_corpus/` 与 `benchmarks/seed_10/`，无任何现行用例使用 `@spin` 或 `$ident`，零存量破坏。

---

## 8. 待裁定项（Pending Decisions）

除卷首已记录的 2026-11-17 用户讨论范围结论（暂不做 `@spin dsl`、编译期算值归 `const fn`/`const {}`、`fields_of` 选 B 留 `P-16`、`.spun` 不入 Git 禁手改、`@spin for` 禁 `break`/`continue`）外，请对以下 **7 项独立设计细项** 裁定（回应评审 `M1` 不捆绑要求）：

| 编号 | 裁定议题 | 关联章节 | 候选方案对比 | 推荐方案 |
| :--- | :--- | :--- | :--- | :--- |
| **裁定 1** | **模式 I：普通泛型 `fn<T>` 内的 `@spin if` 谓词边界与 `JnTypeDict` 槽位** | §3.2.1、§3.2.3 | - **方案 1A（推荐）**：普通 `fn<T>` 内 `@spin if` 仅允许 10 项闭合内建属性谓词（禁止 `T is ConcreteType` 与 `T is UserTrait`），定义处两分支全量检查；`JnTypeDict` 新增槽 10 `pred_mask: u32`（`type_id` 不受影响）。<br>- **方案 1B**：同 1A，但将 `JnTypeDict` 现行槽 9 `is_direct_gc` 并入 `pred_mask` 的 `bit 10`，维持 `JnTypeDict` 十元组总槽数不变。<br>- **方案 1C**：普通 `fn<T>` 内完全禁止 `T is ...`，容器分流也强行走 `.spun` 模板。 | **方案 1A**（或 **1B**） |
| **裁定 2** | **模式 II：`@spin fn<T>` 无约束模板的“实例化时检查”取舍** | §2.1、§3.4.1 | - **方案 2A（推荐：开放无约束 `@spin fn<T>` + 白盒 `.spun` 全量检查 + 三段回指）**：允许 `@spin fn<T>` 不写 Trait 约束，使用 `T is ConcreteType / AnyTrait` 与 `@spin for $k`，在具体实例化点纺出 `.spun/<caller>.spun.jn` 后走全量检查；接受“定义处看不全依赖 `T` 的错误”的代价，以 `.spun` 可读源码 + 三段式回指兜底。<br>- **方案 2B（受约束小模板）**：`@spin fn<T: Bounds>` 仍要求写全 Trait 约束并在定义处完成类型检查，仅用于参数包或常量循环展开（无法支持可选特征分派与后续 `P-16` 任意结构体反射）。<br>- **方案 2C（不做模式 II）**：不引入 `@spin fn<T>` 与 `.spun` 管线。 | **方案 2A** |
| **裁定 3** | **平台/配置 `@spin if` 的位置、混合条件求值与 `.jni` 禁令** | §3.2.1、§3.2.2 | - **方案 3A（推荐）**：允许出现在 `.jn` 顶层声明位与函数内语句/表达式位；在 `resolver` 前按布尔短路部分求值裁剪未选中分支（未选中分支只过 Parser）；值位置强制要求 `else`；`.jni` 蓝图中禁止写 `@spin if`。<br>- **方案 3B**：不允许顶层声明位 `@spin if`，仅限函数体内部。 | **方案 3A** |
| **裁定 4** | **`const fn` 在普通运行期表达式中的调用规则与 `@spin expr` 处置** | §3.3.1、§3.3.2 | - **方案 4A（推荐：双栖 `const fn` + 显式 `const { ... }` 强制折叠 + 退役 `@spin expr`）**：在 `const` / `[N]T` 等常量上下文直接写 `f(x)` 编译期求值；在运行期表达式写 `f(x)` 作普通纯函数运行，写 `const { f(x) }` 强制编译期求值并回填常量；`@spin expr` 退役。<br>- **方案 4B（仅限编译期调用）**：`const fn` 禁止在运行期直接调用，运行期函数内调用必须包 `const { f(x) }`。 | **方案 4A** |
| **裁定 5** | **跨模块 `pub @spin fn<T>` / `pub const fn` 与 `.jni` + 第三平面 AST 配对及可见性** | §3.5 | - **方案 5A（推荐）**：`.jni` 声明无函数体签名，包发布时将 `pub @spin fn` 模板 AST 与 `pub const fn` 体 AST 存入第三平面产物（`.jnast`）；包内已触发实例封入本包产物，下游新类型实例纺入下游 `.spun/`；`pub @spin fn` 定义处禁止引用本模块私有项，展开体按模板定义模块核验实参成员可见性。<br>- **方案 5B**：禁止跨包导出 `pub @spin fn`（模板仅限包内 `pkg` 或模块内私有使用）。 | **方案 5A** |
| **裁定 6** | **编译期资源硬上限与诊断码分配** | §3.3.1、§3.4.3、§3.8.2 | - **方案 6A（推荐）**：`ConstEval` 栈深上限 `128`、单次根求值步数上限 `1,000,000`（对齐 `P-07`）；模板实例化链深度上限 `32`、`@spin for` 单次展开上限 `256`、单模块 `.spun` 实例上限 `1,024`；在 `next/08` 新分配 `SPIN_EVAL_ERROR`（取 `E03xx` 下一空号，不预占号），废除 `P-07 §2.2` 撞号的旧码名。<br>- **方案 6B**：上限参数同 6A，但零新增诊断码，全部并入现行 `E0344_NON_CONST_EXPR`。 | **方案 6A** |
| **裁定 7** | **规范归宿** | §3.6.1、§5.1 | - **方案 7A（推荐）**：新建专卷 `docs/design/specs/next/11_comptime_and_spin.md`（兑现 `next/00 §3.6`“元编程卷”承诺），`next/00`、`next/01`、`surface/02` 只保留语法产生式、字典槽位与导览链接。<br>- **方案 7B**：不建新卷，将 `const fn` / `@spin if` / `.spun` 拆散写入 `next/00` §3.6 与 `next/01` §4.2。 | **方案 7A** |

---

## 附录 B：独立评审（`claude-acceptance`，2026-11-17）

- **评审基线：** `a504baff`（与探针基线之间没有编译器改动）。
- **结论：须修订，现稿不能交用户拍板。** 现状实测可靠；模式 I 的主体思路（闭合内建谓词、定义处两分支都检查、经类型字典分派）成立。主要问题有三：
  1. 把三件性质不同的事捆成一个裁定项；
  2. 两分支都检查与“取代 `#if`”的平台条件编译互相矛盾；
  3. 改写了 P-07 已拍板、已合入的结论。

  共 4 项 Major、5 项 Minor。

### B.1 复测

- **18 个探针：** 在评审基线上重跑 `run_all.ts`，诊断码、内部错误、`jrt` 不支持的构造与 `results_current.txt` 一致，含 `p02b` / `p15` 的 `TyCoverageError` 内部错误。
- **代码事实：** `spin_meta` 无门禁、`parseAtDecl` 丢 `pub`、`resolver` 不登记 `SpinFnDecl`、`synthRaw` 对 `SpinExpr` 返回空、`gen.ts` 不支持，与 D166 和验收线此前实测相符。
- **P-07 删除 `@spin dsl` 的提交：** `a2ef4ca8`（S2.0-1）属实。

### B.2 Major

**M1　三件性质不同的事捆在“裁定 1”一项里，而且没有给出最关键的取舍。** 裁定 1 只有“1A 全做 / 1B 砍 `@spin dsl`”两个选项，实际包含三件事：
1. **模式 I：** 普通泛型函数里的 `@spin if T is <内建谓词>`，两分支都在定义处检查。这与 next/01 §3.3 的“定义处严格约束检查”一致。
2. **模式 II 的 `@spin` 模板函数：** 第一阶段“不对未实例化的模板体跑 `decl_check`”，到实例化点才检查生成的代码。这是 C++ 模板式的“实例化时检查”，**改变了 next/01 §3.3（S1.5 关闭 `01/🟠-3`）定下的“泛型在定义处检查”原则**，错误会出现在生成的 `.spun` 文件里。提案只写了收益（零改动复用检查器、真实行号），没写代价：
   - 定义处看不到错误；
   - 诊断位置在生成代码里；
   - 与 lessons、design_principles 里“对 AI 编码友好、错误靠近写错处”的取舍关系。
3. **`@spin dsl`：** 推翻 S2.0 已拍板并合入的裁撤（见 M3）。

**要求：** 拆成三个独立裁定项，各自写取舍。第 2、3 项各给出“不做”的后果，以及有没有更小的替代（例如模板只允许受约束的参数包展开，定义处仍检查；DSL 先只开放“生成具名声明”的有限形态）。

**M2　“两分支都检查”与“取代 `#if`”的平台条件编译互相矛盾。**
- §3.2.1 把平台谓词 `spin.target_os` 等与类型谓词放在同一套 `@spin if` 里；§3.2.2 规定两分支都完整跑 `resolver` / `decl_check` / `ownership_checker`。
- 条件编译的主要用途恰恰是“另一个平台的分支引用本平台没有的名字”，例如 `@spin if spin.target_os == "windows" { win.CreateFileW(…) } else { posix.open(…) }`。在 Linux 上检查 Windows 分支，`win` 模块或 FFI 头不存在，就会报 `E0347`。按现稿，跨平台代码写不出来。
- **要求：** 区分两类条件：
  - 平台 / 配置条件在名字解析之前裁剪，未选中分支只解析、不检查。必要时再规定“所有目标都要各检查一遍”的 CI 口径；
  - 类型谓词条件两分支都检查。

  写进 §3.2，并补正反例。

**M3　改写了 P-07 §2.3 已拍板的结论。**
- 提交 `157222b9` 把 P-07 §2.3 的小标题“拍板结论”改成“阶段 2（`S2.0`）历史处置记录”，并写“结论过于草率，予以撤回”。§2.3 已于 S2.0 合入 next/00、next/09（`a2ef4ca8`）。
- 是否推翻要用户裁定（`AGENTS.md` 铁律 3）。本单交接也写明“P-07 §2.3、§3 不动”。正文 §1.1 还以“违反铁律 7”定性当时的工作，这一点未经核实，也不属于提案内容。
- **要求：**
  - 撤回对 P-07 §2.3 的改写：恢复“拍板结论”原样，只在卷首或文末追加“P-30 提议推翻，待用户裁定”；
  - P-30 里把重新引入 `@spin dsl` 写成“建议推翻 S2.0 的裁定”，列入待裁定（M1 第 3 项）；
  - 删去对当时工作的定性。

  **若重新引入 `@spin dsl` 是用户另行指示的，请在交接或提案里给出指示出处，验收线据此改判。**

**M4　交接单要求回答的问题有三处没有答到。**
1. **规范归宿**（交接第 7 问：专卷还是并入 next/00、next/01，并给理由）：§5.1 只列了改 next/00 §3.6 与 next/01，没有比较、没有理由。模式 II 加上 DSL 的规模，并入 next/00 一节是否合适，需要论证。
2. **门禁计划**（第 8 问：从 `D166` 落地后的 `E0109` 到逐步放开）：没有写。§6 的四个切片也没写各切片放开哪些形态、其余形态继续门禁。
3. **`jrt` 怎样验证 `@spin` 的结果**（第 9 问）：没有写。
   - 模式 I 在字典模式下要在运行期读 `pred_mask`，`jrt` 必须建模；
   - 编译期求值器 `SpinEval` 的结果需要独立核对。可以用 `jrt` 在运行期执行同一 `@spin fn` 做差分，否则编译期求值器的错误没有裁判。

### B.3 Minor

1. **引用与原文不符**（违反交接单的写作要求）：
   - §1.1 引“next/01 §2.2 第 287–291 行将 `@spin if` / `@spin expr` 列为……配套能力”：该处是 `gc dyn` 的示例代码，与 `@spin` 无关；
   - §1.1 用引号引的 next/01 第 498 行原文是“`@spin if T is <特征>` 分支内按收窄后的特征判定（标准库容器的特征分流即依赖此条，§4.2）”，提案引成了另一句话；
   - §3.2.1 写 `gc_policy` 三档是“P-04 §3.1 已拍板”，P-04 卷首是“未拍板，待修订到 `v4`”。

   请逐处改正：用原文，或改为转述并去掉引号。
2. **类型名：** `spin.target_os: string` 等处的 `string` 不是 Jenny 类型，应为 `str`（编译期字面量）。§3.3、§3.4 的值域列表同。
3. **`T is i32` 的分支精化：** 写成“等价于 `typeid` 比较”，但没说选中分支里 `T` 是否收窄为 `i32`（能否写 `x + 1`）。要写明。
4. **`JnTypeDict` 布局变更**（加 `pred_mask`）要列进 next/01 §3.2 的触点，并写明 `type_id` / 九元组键（S1.4c-2）是否受影响。
5. **`E0355` 的号：** 建议名照写，号在合入时由 next/08 分配，不预写死。

### B.4 对 §8 待裁定项的意见

- **裁定 1：** 按 M1 拆分以后再给意见。
- **裁定 2～5：** 方向可以，但都依赖裁定 1 的拆分结果；建议在 `v2` 里重新编号。

### B.5 用户澄清（2026-11-17）

用户回复评审：“`@spin dsl` 需要重新评估。”据此改判 M3：

1. **范围：** P-30 重新评估 `@spin dsl` 是用户要求的，属于本案范围。M3 中“请给出指示出处”一句销项。
2. **仍须修改的部分：**
   - 重新评估的**结论**（恢复，或维持 S2.0 的裁撤）仍要用户拍板（铁律 3）。
   - P-07 §2.3 的正文仍须恢复原样，包括“拍板结论”小标题。在卷首或 §2.3 末尾追加一句：“用户 2026-11-17 指示重新评估，由 P-30 接续，结论待裁定”。
   - “草率、撤回”的定性和“违反铁律 7”的说法照旧删去。
3. **`v2` 里的重新评估至少要回答：**
   - S2.0 裁撤时的理由（SHR 风险）现在是否仍然成立。要有实测或推演，不能只靠断言。
   - 两阶段 `.spun` 怎样处理以下几件事：
     - 诊断定位到 DSL 源码；
     - 增量编译与缓存失效；
     - 生成代码进不进版本库；
     - 沙箱与步数上限。
   - 最小可行形态，例如只生成具名声明、不生成表达式，以及它与 P-16 `@spin for`、P-29 `...T` 的分工：哪些需求不用 DSL 就能满足。
   - 不做 DSL 的后果：哪些标准库或用户场景写不出来，举出实例。

### B.6 用户裁定更正（2026-11-17，取代 B.5）

用户说明：“`@spin dsl` 重新评估过了，原来的裁撤不成立，所以加回来了。”恢复 `@spin dsl` 是**用户的裁定**，不是起草方自行推翻。据此作以下调整：

1. **M3 销项。** `157222b9` 对 P-07 §2.3 的改写保留，但措辞要改：
   - 把“结论过于草率，予以撤回”和“违反铁律 7”，改为“用户 2026-11-17 重新评估后裁定恢复 `@spin dsl`，S2.0 的裁撤不再成立”；
   - 保留“S2.0 历史处置记录”。

   P-30 §1.1 第 1 条同样改为引用用户裁定。
2. **M1 第 3 项（`@spin dsl` 是否恢复）销项**，不再作为待裁定项。M1 第 1、2 项不变：模式 I，以及 `@spin fn` 泛型模板“实例化时检查”的取舍，仍须拆开写。
3. **B.5 作废。** B.5 第 3 条列的重新评估问题不再要求；其中涉及方案本身的部分并入下面的 B.7。

### B.7 `@spin dsl` 方案评审

- **前提：** 恢复 `@spin dsl` 已定。本节只评方案（§3.1 模式 II、§3.6、§3.8、§3.10.1、§6 S3-Spin-4）。
- **结论：** “两阶段 + `.spun` 落盘 + 二次解析后走现行检查器”这个骨架可行，生成代码不享有安全豁免，这一点成立。但目前只有骨架：
  - DSL 本身用什么语言写、调用点能出现在哪里、展开与名字解析的先后顺序、生成名字的卫生、生成的公开 API 与 `.jni` 怎样配对，五件事都没有定义。
  - p17 探针只有一个空壳声明，没有调用点，§3.6.1“没有任何架构阻碍”的说法没有证据。

  共 5 项 Major、6 项 Minor。

#### B.7.1 Major

**DM1　元语言没有定义。**
- `Ident`、`TokenStream`、`CodeFragment`、`quote { ... }` 在规范里都不存在。§3.6 示例的 DSL 体是 `...`，p17 的体是一个裸标识符。
- 至少要写清：
  1. 这几个类型是什么，提供什么操作：遍历和匹配记号、取记号种类和字面值、前看，以及带位置报错（例如 `spin.error(tok, "…")`）；
  2. `quote` 的插值语法：标识符、表达式、类型、重复展开怎么拼接；输出是记号树还是已解析的 AST，语法错误在哪一步、以什么位置报出；
  3. 与沙箱规则的冲突：
     - P-07 §2.2 要求 `@spin fn` 的参数与返回值满足 `TrivialCopy ∧ ¬IsView`，并禁止动态堆分配；
     - P-30 §3.3 也禁止 `new heap`；
     - 但记号流和代码片段的长度没有上限，需要“编译期解释器内部托管、不进运行期”的明文例外。
  4. 步数上限对不上：P-07 §2.2 是 $10^6$，P-30 是 100,000。P-07 §2.2 的 `E0344_SPIN_FN_IMPURE`、`E0345_SPIN_EVAL_STEP_LIMIT` 与现行 `E0344_NON_CONST_EXPR`、`E0345_TYPE_MISMATCH` 撞号。要写明 P-30 取代哪些条目。

**DM2　调用点能出现在哪里、展开后替换成什么，没有规定。**
- §3.10.1 文法把 `@spin <dsl>(...) { ... }` 放在 `SpinExpr`（表达式）里，但 fsm 示例生成的是 `enum` + `impl`，是声明。§3.6 第 2 条“把原调用点改写为调用该具体实例函数”只适用于模板。
- 要按位置分开规定：
  - 声明位：产出声明，调用点消失；
  - 语句位和表达式位：产出什么？能否引用调用处的局部变量？
- 文法本身有两处矛盾：
  - 产生式写的是 `Block`（按语句解析），注释却说按 `TokenTree` 捕获；
  - `"@spin" , TypePath` 与 `@spin if` / `expr` / `fn` / `dsl`，以及 P-16 的 `@spin for` 共用同一个前缀，DSL 名字不能取这些词，要写明保留字规则。

**DM3　展开顺序和名字解析的先后没有定义，“零改动复用现行检查器”不成立。**
- DSL 生成的声明会被普通代码引用（`InvoiceFsm.Draft`），所以只靠记号输入的 DSL 必须在 `resolver` 之前展开。
- 但 DSL 定义可能在别的模块（要先解析模块图），DSL 体可能调用别的 `@spin fn` 或读类型信息（要先有类型）。
- 模板按“具体类型实参”实例化时，要先对调用处做类型推断，也就是在 `decl_check` 中途注入新声明。
- 要给出阶段模型，例如：
  1. 解析全部文件；
  2. 建模块图，登记 `@spin` 声明；
  3. 展开只依赖记号的 DSL，直到不动点。生成代码里可以再含 `@spin` 调用，因此要有展开深度上限和循环检测；
  4. 名字解析与检查；
  5. 依赖类型的模板实例化，限定只产出不引入新公开名字的实例函数，并写明重入检查器的方式。
- 同时写明 `decl_check` 中途合入声明对 E31、E37（模块级状态）的影响。

**DM4　卫生规则只覆盖了局部变量。**
- `_spin_hyg_<id>` 只给局部变量加前缀。生成代码里的**自由名字**（调用 `Vec`、DSL 所在包的辅助函数、调用方的类型）在哪里解析，没有规定。
- 跨包使用时，生成代码落在调用方模块的 `.spun/<mod>.spun.jn` 里，会出现两种问题：
  - 引用 DSL 包的私有辅助函数，按现行可见性会失败；
  - 被调用方的同名声明截获。
- 建议：
  - `quote` 里写死的名字按 DSL 定义处解析：路径限定，并规定可见性怎么算；
  - 调用方经 `Ident` 实参传入的名字按调用处解析；
  - 生成的公开名字只能来自调用方实参或带卫生前缀；
  - 与手写声明重名报 `E0317`。

  §3.8 的“纯增量铁律”要落到这几条可检查的规则上。

**DM5　DSL 生成的公开 API 怎样与 `.jni` 配对，这是 Jenny 分层的核心，§3.8 和裁定项 4 没有说清。**
- 方案 4A 要求生成的公开类型和方法“在 `.jni` 中声明签名契约”。对 fsm 来说，就是用户要在 `.jni` 里手写整个 `enum` 和 `impl` 签名，DSL 只省掉实现体。这是否就是本意，提案没说。
- 括号里的“或通过 `pub @spin dsl` 在 `.jni` 中声明签名契约”也没有展开：`.jni` 读者怎样不跑编译器就看到生成出来的 API？
- 至少要比较三种做法，作为裁定项：
  1. 手写 `.jni`，DSL 只生成实现；
  2. 工具把生成 API 落成 `.spun/<mod>.spun.jni`，并入蓝图检查。代价是 `.jni` 不再是可直接阅读的唯一契约（surface/02 §2）；
  3. 允许 `.jni` 里出现 DSL 调用。p13 现在是禁止的。

  各自写对 AI 编码可读性的影响。

#### B.7.2 Minor

1. **证据不足。** §3.6.1 说“没有任何架构阻碍”，但 p17 只有一个声明、没有调用点和展开。建议在导出副本上做最小原型：解析器按平衡括号捕获 `TokenTree`，再加一个声明位 DSL 的展开 → 二次解析 → 检查闭环，并附上实测。
2. **`.spun` 文件的生命周期：**
   - 进不进版本库；
   - 同一模块多个调用点写进一个文件时，顺序是否确定；
   - 过期内容怎样清理；
   - 手改 `.spun` 会怎样；
   - 缓存键除了实参，还要包含 DSL 定义及其传递调用的 `@spin fn` 的内容哈希和编译器版本。
3. **诊断回指：** “附带展开源点”要规定格式。诊断里应同时给出 `.spun` 行、调用点、DSL 定义里对应的 `quote` 位置。编码 AI 读诊断时应当能回到它能改的源码。
4. **词法约束：** DSL 块内必须是合法的 Jenny 记号且括号平衡，例如不能出现孤立的 `'`、不能有未闭合的字符串。要写明，并给出反例。
5. **产出规模上限：** 步数之外，还要限制单次展开的记号数或行数，防止一次小调用生成巨量代码。
6. **分工：** 与 P-16 `@spin for` + `@meta`（P-07 §2.3 当年为序列化、ORM 指定的路线）、`@spin fn` 模板、`@apply`（已退役）怎么分工，给出“什么场景用哪个”的判定表，避免同一件事有三种写法。

#### B.7.3 建议

建议裁定项新增“DSL 的第一版形态”：
- **声明式规则（推荐先做）：** “模式 → `quote` 模板”，类似 `macro_rules`。输入文法写在定义里，读者和 AI 看定义就知道能写什么；展开必然终止；不需要 DM1 中命令式的记号流 API。
- **命令式处理：** 按记号流写任意编译期程序。

建议第一版只做声明式，命令式放到后续切片。S3-Spin-4 相应拆成两个切片。

---

## 附录 C：`v2` 修订对账表（`antigravity`，2026-11-17）

> **修订背景说明**：在执行 [`T-20261117-p30-v2-revision.md`](../../../handoff/T-20261117-p30-v2-revision.md) 前，与用户围绕 `@spin` 的真实使用场景、能力边界及红队对抗审查进行了深入讨论，用户确定了卷首所列 5 条范围调整（特别是**本版暂缓不做 `@spin dsl`、将编译期纯值求值归入 `const fn` + `const { ... }`、建立 `@spin fn<T>` 无约束模板 + `$` 元变量两阶段 `.spun` 纺纱管线**）。下表逐项说明附录 B 全部评审条目的处理落点。

| 评审条目 | 评审要求摘要 | `v2` 处理方式与正文落点 |
| :--- | :--- | :--- |
| **`B.2 M1`**（第 1、2 项） | 拆分原“裁定 1”：分开模式 I 与模式 II `@spin fn<T>` 模板，写清“实例化时检查”的三项代价（定义处看不到错、报错在生成代码、与 `next/01 §3.3` 及 AI 友好原则的关系）及更小替代方案 | **已落实**（§2.1、§3.4.1、§8 裁定 1 & 裁定 2）：拆分为独立裁定项；在 §2.1 与 §3.4.1 明确写出三项代价、对比受约束小模板（2B）与不做模式 II（2C），并给出以 `.spun` 平铺源码 + 三段式回指缓解代价的机制。 |
| **`B.2 M2`** | 区分平台/配置条件（`resolver` 前裁剪，死分支只解析不检查，附 CI 口径）与类型谓词条件（两分支全检），补跨平台正反例 | **已落实并经导出副本原型实测**（§3.2.1、§3.2.2、§4 `P07b`～`P07d`）：补齐混合条件布尔短路部分求值规则、顶层声明位透明注入规则及 CI 多目标检查口径；新增跨平台正例 `p07b`、顶层正例 `p07c` 与死分支语法错误反例 `p07d` 并在导出副本跑通实测。 |
| **`B.6`**（取代 `M3` / `B.5`） | 删去 `P-07 §2.3` 与 `P-30 §1.1` 中“草率裁撤 / 违反铁律 7”等定性措辞，改为引用用户重新评估结论并保留 `S2.0` 历史记录 | **已落实**（[`P-07` 卷首第 3 行与 §2.3 第 67–71 行](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)、本提案 §1.1 第 4 条、[`proposal/README.md`](./README.md)）：已全部删去不当定性措辞，如实记录用户 2026-11-17 重评认定永久裁撤不成立、同时确定本版暂缓不做 `@spin dsl`，保留 `S2.0` 历史处置记录。 |
| **`B.2 M4 #1`** | 补答规范归宿：比较新建专卷 vs 并入 `next/00`、`next/01` 并给理由与配套改法 | **已落实**（§3.6.1、§5.1、§8 裁定 7）：对比两方案，推荐新建 `next/11_comptime_and_spin.md`（兑现 `next/00 §3.6` 承诺、避免 `next/00`/`01` 膨胀割裂），并列出四卷精确配套改法。 |
| **`B.2 M4 #2`** | 补答门禁计划：从 `D166` `E0109` 开始，各切片分别放开哪些形态、其余继续门禁 | **已落实**（§3.6.2、§6）：给出从 `D166` 起点经 `S3-Spin-1`～`4` 的逐切片放开矩阵，未到切片及后置项（`@spin dsl`、`fields_of`、`...T`）持续保持门禁。 |
| **`B.2 M4 #3`** | 补答 `jrt` 如何验证结果：字典模式 `pred_mask` 建模与编译期求值器差分裁判 | **已落实**（§3.6.3、§5.3 第 4 条）：① `jrt` `TypeDict.predMask` 建模并验证字典/单态化等价；② 利用双栖 `const fn` 在 `jrt` 运行期执行 `f(x)` 与编译期 `const { f(x) }` 做比特级相等差分裁判；③ `.spun` 实例直接跑 `jrt` 全量检查。 |
| **`B.3 Minor 1`** | 修正 `next/01` 第 287–291 行错误引用、第 498 行失真引文，以及 `P-04` 未拍板状态 | **已落实**（卷首、§1.1 第 2 条、§3.2.1）：删去无关的第 287–291 行引用；逐字照录 `next/01` 第 498 行原文；明确标注 `P-04` 状态为“未拍板，待修订到 `v4`”，`spin.gc_policy` 候选集随 `P-04` 定稿锁死；一并修正台账 `D166` 行号（187 行）与 `next/00` 附录 B.2 #6 行号（819 行）。 |
| **`B.3 Minor 2`** | 将非 Jenny 类型名 `string` 修正为静态字面量类型 | **已落实**（§3.2.1、§3.3.2、§4）：全部修正为 `literal`（可隐式作 `str` 使用），并明确区分 `literal`（`TrivialCopy`，允许编译期回填）与堆 `String`（`SharedValue ∧ NeedsDrop`，禁止回填）。 |
| **`B.3 Minor 3`** | 写明 `T is i32` 是否将选中分支中的 `T` 收窄为 `i32` | **已落实**（§3.2.1 第 2 条）：一刀切划清——普通 `fn<T>` 禁止 `T is i32`（因单份擦除代码无法收窄类型）；`@spin fn<T>` 模板允许 `T is i32`，在 `.spun` 中 `T` 直接代换为 `i32`，选中分支天然收窄为 `i32`（原型 `p18` 已实测验证）。 |
| **`B.3 Minor 4`** | 将 `JnTypeDict.pred_mask` 列入 `next/01 §3.2` 触点，写明对 `type_id` 与十元组的影响 | **已落实**（§3.2.3、§5.1 第 3 条、§8 裁定 1）：核实 `next/01 §3.2` 现行实为十元组（`P-01` 已加槽 9 `is_direct_gc`），给出新增槽 10 `pred_mask: u32`（或并入槽 9）方案，并明文写清不影响 `type_id` 散列。 |
| **`B.3 Minor 5`** | 新诊断码只写建议名，不预占号 | **已落实**（§3.3.1、§3.8.2、§8 裁定 6）：统一改写为建议名 `SPIN_EVAL_ERROR`，码号在合入时由 `next/08` 取 `E03xx` 下一空号。 |
| **`B.7.1 DM1`** | `@spin dsl` 元语言；以及与 `P-07 §2.2` 步数上限（$10^6$ vs $10^5$）和撞号码 `E0344`/`E0345` 的关系 | **部分归档后置 + 通用部分已落实**：用户 2026-11-17 讨论定本版暂不做 `@spin dsl`（`Ident`/`TokenStream`/`quote` 元语言随 `@spin dsl` 后置）；关于 `P-07 §2.2` 的步数上限统一（$10^6$ 步）及撞号码 `E0344_SPIN_FN_IMPURE` / `E0345_SPIN_EVAL_STEP_LIMIT` 废除已在 §3.3.1 完整落实。 |
| **`B.7.1 DM2`** | `@spin dsl` 调用位置、文法矛盾及 `@spin` 后保留词规则 | **通用部分已落实，DSL 部分后置**（§3.8.1）：本版已移除 `@spin dsl` 产生式消除 `Block` vs `TokenTree` 矛盾，并在 §3.8.1 明文规定 `@spin` 后的封闭引导词列表（`fn` / `if` / `for`，退役 `expr`，预留 `dsl`）。 |
| **`B.7.1 DM3`** | 展开顺序与名字解析/检查的阶段模型，以及对 `E31`、`E37` 的影响 | **针对 `@spin fn<T>` 模板已完整落实**（§3.4.2）：给出五步单向阶段模型（`decl_check` 签名先行定型 → 纺出 `.spun` 二次解析定型 → 统一进 `checkOwnership(FlowImpl)` 与 `inferEffects`），写明对 `E31`、`E36`、`E37` 门禁零副作用。 |
| **`B.7.1 DM4`** | 生成代码跨包自由名字与可见性卫生规则 | **针对跨包 `pub @spin fn<T>` 已完整落实**（§3.5 第 3 条）：确立“定义处自包含预检（禁引模块私有项）+ 实参成员按模板定义模块判可见性（`E0519`）”双向守恒规则；DSL `quote` 卫生随 `@spin dsl` 后置。 |
| **`B.7.1 DM5`** | 生成代码与 `.jni` 蓝图配对规则 | **针对 `pub @spin fn<T>` / `pub const fn` 已落实**（§3.5、§8 裁定 5）：结合 `P-13` 第三平面（`.jnast`）区分包内已展开实例与跨包未展开模板 AST；DSL 生成公开类型的 `.jni` 三方案留作未来 `@spin dsl` 提案核心议题。 |
| **`B.7.2 Minor 1`** | 在导出副本上做最小两阶段 `.spun` 原型并补带调用点的真实正反例探针 | **已落实（实测）**（§1.2.2、§4 `P18`/`P18b`/`P19`）：在工作区外导出副本完成 `@spin fn<T>` + `@spin if` + `@spin for $i` $\rightarrow$ `.spun` 落盘 $\rightarrow$ 二次解析 $\rightarrow$ 现行检查器（`E0201` 拦截）与 `jrt` 运行（返回 `100`）闭环，存档补丁 [`proto_two_phase_spun.patch`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/proto_two_phase_spun.patch) 与实测输出 [`results_proto_spun.txt`](../../archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_proto_spun.txt)。 |
| **`B.7.2 Minor 2`** | `.spun` 生命周期（是否入库、多调用点顺序、清理、手改后果、缓存键） | **已落实**（§3.4.4 第 1 条）：不入版本库、确定性字典序输出、哈希比对自动覆盖手改与清理过期文件、五元组完整 SHA-256 缓存键。 |
| **`B.7.2 Minor 3`** | 诊断回指格式（同时给出 `.spun` 行、调用点、模板源位置） | **已落实并经原型实测**（§3.4.4 第 2 条、`p18b`）：同时给出 `.spun` 展开行、模板源位置与实例化调用点三处位置。 |
| **`B.7.2 Minor 4` & `B.7.3`** | DSL 块词法约束与 DSL 第一版声明式 vs 命令式裁定项 | **随 `@spin dsl` 后置归档**：用户 2026-11-17 讨论定本版不做 `@spin dsl`，此两项随未来独立 DSL 提案承接；`p17` 更新为含声明与调用点的暂缓拦截探针。 |
| **`B.7.2 Minor 5`** | 单次展开产出规模上限 | **已落实**（§3.4.3 第 4 条）：设定实例化链深度 `32`、单次 `@spin for` 展开 `256` 次、单模块实例数 `1,024`（及 `65,536` Token）硬上限。 |
| **`B.7.2 Minor 6`** | 与 `P-16` `@spin for`/`@meta`、`@spin fn` 模板、`@apply` 的分工判定表 | **已落实**（§3.1）：给出 6 类场景 × 唯一推荐机制的分工判定表。 |
| **红队对抗审查新增（6 项）** | 2026-11-17 与用户联合对抗审查检出的潜在漏洞 | **已全部补入 `v2`**：① `.spun` 先于 `checkOwnership` 合入保卫 `FlowImpl` 与函数作值入口（§3.4.2）；② 跨包第三平面 AST 分发与可见性双向守恒（§3.5）；③ 递归类型繁殖炸弹深度上限（§3.4.3）；④ `$` 元变量前缀、每轮 `if true { ... }` 作用域隔离与禁 `break`/`continue`（§3.4.3，`p18`/`p19` 实测）；⑤ 混合条件短路部分求值与 `.jni` 禁 `@spin if`（§3.2.2）；⑥ `ConstEval` 跨模块读 `.jn`、强制校验 `struct invariant`、普通泛型内禁引外层 `T`、`trait` 禁 `const fn` 与 `@spin fn`（§3.3.2、§3.4.2）。 |

---

## 附录 D：`v2` 复审（`claude-acceptance`，2026-11-18）

- **复审基线：** 分支 `P30-v2` 的 `74969c34`。
- **范围前提：** 用户 2026-11-18 确认：已与起草方重新界定 `@spin` 的能力边界，`@spin dsl` 暂时不需要。卷首列的 5 条范围调整按用户已定处理；附录 B.7 中只针对 DSL 的条目（DM1 元语言、B.7.2 第 4 条、B.7.3）随 DSL 后置，销项。
- **结论：复审通过，可以交用户拍板。** 附录 B 中其余条目都已落实，附录 C 对账与正文一致，附录 B 正文未改动。复审新发现 2 项 Major。二者都是规则空白，不是方向问题，所以本附录把它们补列为**裁定项 8、9**，与 §8 的 7 项一起拍板，不再退回修订。另有 Minor 5 项。

### D.1 复测与核对

| 项 | 结果 |
| :--- | :--- |
| 26 个探针（`run_all.ts`，导出副本） | 与 `results_current.txt` 逐行一致 |
| 两阶段原型（在导出副本上应用 `proto_two_phase_spun.patch`，运行 `run_proto.ts`） | 与 `results_proto_spun.txt` 一致：`p07b` 返回 65001，`p07c` 返回 92，`p07d` 解析拦截，`p18` 纺出两个实例、全量检查零诊断、返回 100，`p18b` 在 `.spun:5:27` 报 `E0201` 并给出三段位置，`p19` 拦截 `break` |
| 引用核对 | 以下各处与仓库一致：next/01 §3.2 的 `JnTypeDict` 现为十元组，槽 9 为 `is_direct_gc`；next/00 附录 A.5 的 `Stmt` 没有裸块语句（第 661～663 行），`ConstDecl` 只出现在顶层与 `impl` 中，`const {` 放在表达式位、`const fn` 用两个记号区分，都没有歧义；next/01 第 498 行原文照录正确；P-04 状态如实写为“未拍板” |
| P-07 正文改动（`6130d5aa`） | 只改卷首说明与 §2.3 的说明段落，措辞改为引用用户裁定，删去了“草率”等定性，保留了 S2.0 的历史记录；符合 B.6 |
| 裁定表述 | 只把卷首 5 条写成用户已定（本线已向用户核实）；其余 7 项列为待裁定 |

### D.2 Major（补列为裁定项）

**DM-1（裁定项 8）　`@spin fn<T>` 在定义处至少要检查什么，没有规定。**
- 按 §3.4.2，模板原体在定义处只做 `break` 屏障检查和 `pub` 自包含预检，其余都要等到实例化。后果有两个：
  1. 与 `T` 无关的错误（名字拼错、调用非泛型函数时实参个数不对、引用不存在的模块）也要等到有人调用才报。库包里没有内部调用的 `pub @spin fn`，第一次报错会出现在**下游用户**的 `.spun` 里。
  2. 从未被实例化的模板永远不受检查，会悄悄腐烂。这正是 C++ 模板的老问题，与用户“报错直观可读”的要求相悖。
- **自包含预检本身就要解析模板体内的名字**，所以下面的最低要求成本很低。建议作为 2A 的配套规则一起拍板：
  - **8A（推荐）：**
    - 定义处对模板体跑名字解析，`T` 视为不透明，未声明名字照常报 `E0347`；
    - 对**不含 `T` 的语句和表达式**做类型检查；
    - `jenny check` 对整个包中从未实例化过的 `pub @spin fn` 给出警告，提示补一个测试实例。
  - **8B：** 只做名字解析，不做部分类型检查。
  - **8C：** 维持现稿，定义处不做检查。

**DM-2（裁定项 9）　实例的身份、去重与链接规则没有写。**
- 实例纺进**调用方**模块的 `.spun/<caller_mod>.spun.jn`。同一个 `(模板, 类型实参)` 在同一包的两个模块里、或者在两个下游包里各被调用一次，就会出现两份同名实例，比如 `format_with__spin_7f3a9c12`。
- 现稿没有规定：
  - 实例名用什么键：是否含模板所在包与模块的键 `PkgModKey`，而不是只用模板名和类型键；
  - 包内是否去重；
  - C99 后端的链接属性：模块内部链接，还是 COMDAT / 弱符号合并；
  - 取函数值时，两个模块拿到的实例是否被视为同一个函数。

  原型只覆盖了单模块，测不到这个问题。
- 建议拍板为：
  - **9A（推荐）：**
    - 实例名由 `(模板的 PkgModKey, 模板名, CanonicalTypeKey 元组)` 确定性生成；
    - 每个调用方模块各自生成一份，用**内部链接**（C99 中为 `static`），不跨模块合并；
    - 函数值不承诺跨模块相同（Jenny 的函数值本来就不提供 `==`，需要在 next/11 写明）；
    - 包级去重留作 L2 的优化目标。
  - **9B：** 包级去重，每个包只生成一份，放进包级的 `.spun`。代价是实例所在模块与调用方的可见性需要另行规定。

### D.3 Minor

1. **措辞与现行规范矛盾：** 卷首第 3 条和 §3.1 第 2 行写“普通泛型函数**必须**受 Trait 约束”。但 next/01 §4.1 允许无约束的 `T`（按保守假设处理），本案的 `p05`（`classify<T>(x: T)`）也是无约束的。应改为“普通泛型函数可以无约束，但只能用约束里声明的能力，以及 10 项内建谓词的 `@spin if`”。
2. **`spin.feature(name)` 依赖的清单节不存在：** 规范和 P-13 中都没有 `Tapestry.toml` 的 `[features]` 节。要么把 `spin.feature` 列为依赖 P-13 的后置项，要么在本案里补上它的定义。
3. **裁定项 1B 会改动已拍板的布局：** 1B 把 `is_direct_gc` 并入 `pred_mask`，改的是 P-01 已拍板的槽 9 布局。若选 1B，应写明这是在推翻 P-01 的槽位安排。验收线倾向 **1A**。
4. **`@spin for` 的作用域：** 规范只规定“每轮是独立的块作用域、在本轮末尾析构”这一语义即可。展开成 `if true { … }` 是实现手法，next/11 不应把它当成语义；或者另行考虑为 `Stmt` 增加裸块。
5. **`SPIN_EVAL_ERROR` 范围太宽：** 它同时覆盖纯度违例、超出步数、展开超限、`break` 违禁、`pub` 引用私有项五类问题。拍板时如选 6A，建议至少把“`pub @spin fn` 引用私有项”改为复用可见性类的码（建议名照写，号码合入时再分配），以免一个码承担过多含义。

### D.4 对裁定项的意见（供用户参考）

| # | 验收线意见 |
| :-: | :--- |
| 1 | 倾向 **1A**（新增槽 10）；1B 会推翻 P-01 的布局 |
| 2 | 同意 **2A**，**须配套裁定项 8**（倾向 8A） |
| 3 | 同意 **3A** |
| 4 | 同意 **4A** |
| 5 | 同意 **5A**，配套裁定项 9（倾向 9A） |
| 6 | 同意 **6A**，并按 D.3 第 5 条拆出可见性类码 |
| 7 | 同意 **7A**（新建 next/11，兑现 next/00 §3.6 里“元编程卷”的说法，并关闭 `D166` 的悬空引用） |
| 8 | 倾向 **8A** |
| 9 | 倾向 **9A** |

---

## 附录 E：拍板结论（2026-11-18）

**用户拍板：“按建议拍板”**，即 9 项都取验收线复审（[附录 D.4](#d4-对裁定项的意见供用户参考)）的意见。卷首 5 条范围调整为用户 2026-11-17 已定，一并生效：
- 本版不做 `@spin dsl`；
- 编译期算值归 `const fn` / `const { ... }`；
- `fields_of` 选 B，留给 P-16；
- `.spun/` 不入 Git，禁止手改；
- `@spin for` 内禁止 `break` / `continue`。

| # | 事项 | 拍板 |
| :-: | :--- | :--- |
| 1 | 普通泛型 `fn<T>` 内 `@spin if` 的谓词边界与 `JnTypeDict` | **1A**：只允许 10 项闭合内建谓词，定义处两分支都检查；`JnTypeDict` 新增槽 10 `pred_mask: u32`，不影响 `type_id` |
| 2 | `@spin fn<T>` 无约束模板实例化时检查 | **2A**：放开无约束 `@spin fn<T>`；白盒 `.spun` 全量检查，诊断三段回指；配套第 8 项 |
| 3 | 平台 / 配置 `@spin if` | **3A**：可写在顶层声明位与语句 / 表达式位；在 `resolver` 之前按短路部分求值裁剪；值位置必须带 `else`；`.jni` 中禁止 |
| 4 | `const fn` 的调用规则 | **4A**：可在编译期与运行期两用；`const { f(x) }` 强制编译期折叠；`@spin expr` 退役 |
| 5 | 跨模块 `pub @spin fn<T>` / `pub const fn` | **5A**：`.jni` 声明无体签名；第三平面携带模板 AST；定义处禁止引用私有项；实参成员按模板定义模块核验可见性；配套第 9 项 |
| 6 | 编译期资源上限与诊断码 | **6A**：`ConstEval` 深度 128、步数 1,000,000；实例化链 32；`@spin for` 展开 256；单模块实例 1,024。新增 `SPIN_EVAL_ERROR`（合入时分配号码）。另按附录 D.3 第 5 条，“`pub @spin fn` 引用私有项”拆给可见性类的码 |
| 7 | 规范归宿 | **7A**：新建 `next/11_comptime_and_spin.md`，兑现 next/00 §3.6“元编程卷”的说法，并关闭 `D166` 的悬空引用 |
| 8 | `@spin fn<T>` 定义处的最低检查 | **8A**：定义处对模板体跑名字解析（`T` 不透明，未声明报 `E0347`）；不含 `T` 的语句与表达式照常定型；`jenny check` 对整个包中从未实例化的 `pub @spin fn` 给出警告 |
| 9 | 实例身份、去重与链接 | **9A**：实例名由 `(模板的 PkgModKey, 模板名, CanonicalTypeKey 元组)` 确定性生成；每个调用方模块各一份，内部链接（C99 中为 `static`），不跨模块合并；函数值不承诺跨模块相同；包级去重留作 L2 优化目标 |

**落地前要修订的 Minor**（附录 D.3 第 1、2、4 条），随 next/11 落卷时一并改：
1. “普通泛型必须受约束”的措辞；
2. `spin.feature` 列为依赖 P-13 `[features]` 节的后置项；
3. `@spin for` 只规定“每轮独立块作用域”的语义。

第 3 条（1B）因选了 1A 不再适用；第 5 条已并入第 6 项。

**排期：** 阶段 3，按 §6 的 `S3-Spin-1`～`4` 推进。前置是 `D166` 门禁。拍板前不改现行规范的约束随本次拍板解除，按[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 3 步同批切换。

---

## 附录 F：2026-12-11 `v0.3` 前移与现行基线校订附记

> **校订性质**：本附录**不推翻** 2026-11-18 已整案拍板的 9 项核心结论（见[附录 E](#附录-e拍板结论2026-11-18)），仅在将本提案由远期前移至 **`v0.3`**（见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）开工前，将 2026-11-18 拍板以来的四项重大仓库基线演进（`R01`–`R17` 净版切流、`P-04` 落地、`M0.2.3` C99 原生后端 + `runtime/c99/rt_core.h` 落地、`Ref-0`～`Ref-4b` + `Std-Found-1`～`5` 落地）精确对账，作为 `S3-Spin-1`～`4` 实施单的现行基线依据。

### F.1 规范卷映射与专章编号校订（原拍板 7A 对齐净版）

1. **旧卷号 → 现行净版短代号**：正文各处所引 `next/00`、`next/01`、`next/08`、`next/09`、`surface/02`、`core/01`–`04` 均已于 `2026-12-06` 净版切流为 `R01`–`R17`（见 [`docs/design/specs/README.md`](../README.md)）。
2. **专章编号定格为 `R19` 与同批改写清单（补正 G.3 #1/#2）**：
   - 原拍板 7A“新建 `next/11_comptime_and_spin.md`”对齐现行净版参考体系，正式定格为新建 **`R19`（`docs/design/specs/reference/19_comptime_and_spin.md`）**（排在 `P-02 v3.2` `C02 → R18` 之后；`v0.4` 并发卷 `C01` 升格相应顺延为 `R20`，同步修正 [`next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) 第 64 行残留的 `C01 → R19`），并纳入 `ZERO_DEBT_VOLUMES` 硬门禁；
   - `R19` 落卷时，同批将 [`R01` §2.6](../reference/01_declarations_expressions_and_control_flow.md)（L120–122）、`R01 §7`（L425）与 [`R03` §2.2](../reference/03_traits_and_generics.md)（L416）改指 `R19` 并删除已由拍板 4A 退役的 `@spin expr`；
   - `S3-Spin-1` 落地时一并关闭台账 **`D166`** 与同单遗留 **`D241`**（语句位 `@spin if` / `@spin expr` 触发内部异常）。
3. **落卷时同步修正的 3 条历史 Minor（附录 E 文末）**：
   - 将正文中“普通泛型函数必须受约束”修正为“普通泛型函数可无约束，但体内仅可使用已声明约束及 10 项内建谓词的 `@spin if`”；
   - `spin.feature(name)` 维持 `E0109` 门禁后置（当前 `R05 §3.3` `Tapestry.toml` 尚无 `[features]` 节，待后续独立补齐 `[features]` 清单规范后再放开）；
   - `R19` 规范正文对 `@spin for` 仅规定“每轮为独立块作用域、本轮末尾按 LIFO 确定性析构”的语义（展开为 `if true { ... }` 仅作为当前 `.spun` 实现手法，不写入语言语义）。

### F.2 `spin.*` 平台/策略值集与 `P-04` 现行对齐

1. **`spin.gc_policy: literal` 候选值集锁死为 `R13 §11` 现行三档**：`P-04` 已于 `v0.2` 验收合入 [`R13 §11`](../reference/13_gc_and_managed_heap.md#11-编译策略gc_policy与跨界强环)，封闭候选值集正式确定为 **`{"cyclic", "rc_only", "forbid"}`**（取代正文 §3.2.1 残留的 `"tracing"` 与“待定”表述，并同步修正 [`v0.3` 协同总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 第 115 行残留）；与该三档之外的字符串字面量比较直接报编译期错误。
2. **`spin.target_pointer_width: usize` 同源与 `.spun` 缓存指纹补全（补写 G.2）**：
   - `S3-Spin-1` 读取的 `spin.target_pointer_width`（`32` 或 `64`）必须与编译器现行 `--target-bits=32|64`（`E49`、`std_test --c99-bits32`）使用同一目标配置源，确保 32/64 位双字长条件裁剪与 `isize`/`usize` 透明别名 100% 一致；
   - 对齐 `R13 §11`“根包有效策略全域统一”，正文 §3.4.4 的 `.spun` 缓存键 `CacheKey` 必须显式纳入**有效 `gc_policy`** 与 **`spin.profile`**，防止依赖包模板内的 `@spin if spin.gc_policy == ...` 或 `spin.profile` 分支命中过期缓存。

### F.3 `JnTypeDict.pred_mask` 的 C99 物理布局校订（对齐 `runtime/c99/rt_core.h`，32/64 位均已实测）

1. **现行 C99 物理基线实测**：[`runtime/c99/rt_core.h`](../../../../runtime/c99/rt_core.h#L280-L307) 现行 `jn_type_dict_t` 为十元组（对齐 `8B`），槽 9 为 `bool is_direct_gc`，当前以 `_Static_assert` 锁死 64 位 `sizeof == 80B`、32 位 `sizeof == 56B`。
2. **按拍板 1A 追加槽 10 `uint32_t pred_mask` 的双字长零膨胀实测与口径统一（补正 G.2）**：
   - 在 `S3-Spin-2` 中于 `jn_type_dict_t` 末尾紧接 `bool is_direct_gc` 追加 **`uint32_t pred_mask`**（`bit 0..9` 按正文 §3.2.3 固定位序编码 10 项闭合内建谓词，其中 `GcTrace` 对应现行 `R03 §4.1` 谓词 `MayContainStrongGc`；高 22 位预留供后续按需扩展 `NonView`/`Boxable`/`FfiSafe`）；
   - **64 位与 32 位双端零体积膨胀（`td.c` 已实测）**：
     - 64 位：`sizeof == 80B` **不变**，`offsetof(is_direct_gc) == 72`，`offsetof(pred_mask) == 76`；
     - 32 位：`sizeof == 56B` **不变**，`offsetof(is_direct_gc) == 48`，`offsetof(pred_mask) == 52`；
     - `rt_core.h` 两条尺寸 `_Static_assert` 均无需更改，只需追加 `pred_mask` 偏移静态断言；
   - **擦除载体保守值规则**：按 `R03 §4.2`，`Send` / `Sync` / `DomainBound` / `MayContainStrongGc`（`GcTrace`）在擦除载体（`dyn` / `fn`）上为保守真（D）；字典按静态类型发射，`pred_mask` 对擦除类型严格取保守值；
   - **`R03 §3.2` 口径统一**：`S3-Spin-2` 落地时将 `R03 §3.2` 相关“十元组（槽位 0–9）”表述统一升格为**“十一元组（槽位 0–10，其中槽 10 为 `pred_mask: u32`）”**；`type_id`（槽 0）计算公式保持零影响。

### F.4 C99 双后端协同、`const fn` 标准库契约与诊断码拆分

1. **C99 后端全链路纳入 `S3-Spin-1`～`4` 验收**：
   - `S3-Spin-1`（平台 `@spin if`）：在 `resolveModule` 之前静态裁剪，C99 与 `jrt` 后端天然零新增运行时节点，但须通过 `E50` 双后端差分验证跨平台与 32/64 位分支；
   - `S3-Spin-2`（普通泛型 `T is <10谓词>`）：在 C99 单态化路径（`backend/lower/mono.ts`）中直接将具体类型的谓词折叠为编译期布尔常量消除死分支，与 `jrt` 字典 `predMask` 路径跑 `E50` 差分验证 100% 等价；
   - `S3-Spin-3`（`const fn` / `const { ... }`，含泛型 `const fn` 三项口径边界，补正 G.3 #3）：在 `Ref-1d` 已收口的整型 CTFE 引擎基础上升级为统一 `ConstEval`，支持 ① 纯标量函数、② 带 `struct invariant` 构造与方法（服务 `std.time.Duration` 批次 S1）、③ 标量类型集泛型（如 `pub const fn ilog2<T: UnsignedInt>(n: T) -> isize`，服务泛型 `std.math` 批次 S1），并以 `E50`（`jrt ↔ C99`）验证 `const { f(x) } == f(x)` 比特级一致。泛型 `const fn` 严格遵循三条口径：
     - **求值时机**：`ConstEval` 仅在**具体调用点**对代入后的具体类型 `T` 求值（如 `const { ilog2(16u64) }`）；泛型 `const fn` 定义处按现行普通泛型与类型集约束逐候选规则（`R03 §3.3`）检查；
     - **与 §3.3.2 第 3 条的边界**：泛型 `const fn` 体内 `sizeof<T>()` 作普通表达式合法（运行期退化为 `__td.size`，编译期具体调用点折叠）；但体内再对未实例化 `T` 写 `const { sizeof<T>() }` 或 `[sizeof<T>()]u8` 仍报 `E0340`；
     - **内建标量算符与原语的 `const` 资格触点**：`S3-Spin-3` 同步在 `library/builtin/*.jni`、`builtin-sync` 与 `R17` 中为纯标量内建算符与确定性硬件算术原语（如 `leading_zeros`、`wrapping_*`、`rotate_*` 等）标记 `const` 资格（如 `@builtin(..., const_eval = "true")` 与 `R17` 汇总表 `const` 标记），确保 `std.math` / `std.hash` 泛型 `const fn` 通过纯度检查；
   - `S3-Spin-4`（`@spin fn<T>` + `.spun/`）：按拍板 **9A**，`.spun/<caller>.spun.jn` 产出的具体实例函数进入 `backend/lower/` 与 `backend/c99/` 后统一发射为 C99 **`static` 内部链接函数**，确保跨模块实例化零链接符号冲突；同步经 `E50` 双后端差分验收。
2. **诊断码拆分（落实拍板 6A + 附录 D.3 #5 + 附录 I.2 #2）**：合入 `R15` 时不预占号，按功能拆分分配三个清晰诊断码：
   - **`SPIN_EVAL_ERROR`**（`E03xx` 码族下一空号）：编译期纯度违例、求值步数/栈深超限、模板实例化深度/展开数超限、`@spin for` 违禁 `break`/`continue`、编译期 `invariant` 违例；
   - **`SPIN_USER_ERROR`**（`E03xx` 码族下一空号，由 `S3-Spin-4` 落地）：模板选中分支内 `@spin error("literal")` 主动触发的编译期实例化拒绝诊断（见 F.6 #5）；
   - **`SPIN_TEMPLATE_PRIVATE_REF`**（`E05xx` 可见性码族下一空号）：`pub @spin fn` 模板定义处引用本模块私有项。
3. **对 `P-16 v2` 与 `P-29b` 的统一纺纱扩展口**：`S3-Spin-4` 在 `sema/spin_weaver.ts` 中将 `@spin for` 的迭代源抽象为可扩展 `SpinIterable` 接口——`S3-Spin-4` 先落地整型区间 `lo..hi` / `lo..=hi`，后续 [`P-16 v2`](./compile_time_reflection_and_meta_attributes_proposal.md)（`fields_of` / `variants_of`）与 [`P-29b`](./user_variadic_type_params_proposal.md)（`<...T>` 参数包展开）直接复用同一套五步 `.spun/` 管线、三段式诊断回指与防膨胀上限，零平行引擎。

### F.5 `v0.3` 分波落点（对齐协同总计划）

| 切片 | 目标波次 | 核心解锁价值 |
| :--- | :---: | :--- |
| **`S3-Spin-1`**（平台/静态 `@spin if` + 关 `D166` 门禁） | **Wave 1**（与 `FFI-1`/`P39-1` 错峰） | 消除语句位 `TyCoverageError` ICE；为 Wave 3 `FFI-2`～`4` 与 Layer 3 OS 模块提供跨平台 `.jn` 绑定能力 |
| **`S3-Spin-2`**（普通泛型 `T is <10谓词>` + `pred_mask`） | **Wave 1** | 为 `std.collections` / `std.slice` 解锁 `TrivialCopy`/`NeedsDrop`/`GcTrace` 底层分流 |
| **`S3-Spin-3`**（`const fn` + `const { ... }`） | **Wave 1** | 解锁 **标准库批次 S1**（`std.cmp`/`math`/`hash`/`rand`/`Duration`/`codec`）完整 `pub const fn` 终态冻结 |
| **`S3-Spin-4`**（`@spin fn<T>` + `@spin for $k` + `.spun/` + 建 `R19`） | **Wave 2B** | 正式落卷 **`R19`**，落地 F.6 五项共享底座契约（含 `@spin error`），解锁 [`P-16 v2.2`](./compile_time_reflection_and_meta_attributes_proposal.md)（`std.json` 试金石）与 [`P-29b v1.2`](./user_variadic_type_params_proposal.md) |

### F.6 `S3-Spin-4` 与 `P-16` / `P-29b` 共享的 5 项统一契约（补写 G.2 / G.3 #4–#5 / I.2 #1–#2）

以下五项规则由 `S3-Spin-4` 在 `.spun/` 两阶段管线中统一落地，供 `P-30`、`P-16 v2.2` 与 `P-29b v1.2` 共用，避免三案各自重复发明：

1. **模板体自由名字的定义处绑定与绝对限定打印（`S3-Spin-4` 必答前置，补写 G.3 #4）**：
   - 模板体内非 `$`、非依赖类型形参 `T` 的自由名字（含 `parse_field`、`JsonError`、标准库辅助函数等），严格按**模板定义模块**作用域解析绑定（落实拍板 8A）；
   - 打印落盘至调用方 `.spun/<caller>.spun.jn` 时，将其打印为**不依赖调用方 `import` 的编译器内部绝对限定路径**（带包与模块身份前缀），且绝不被调用方同名局部或模块声明截获。
2. **`W0203` 在模板源层判定（补写 G.3 #5）**：
   - 模板体内对类型依赖 `T` 或参数包 `...T` 的位置写 `own`（如 `own $v`、`own $a`），在模板源检查阶段视作“未定泛型”（对齐现行 `R15` `W0203` 豁免未定泛型规则）；展开至 `.spun` 代入具体 `TrivialCopy` 分量时，由纺纱器标记豁免，**不再对展开节点触发用户无法修复的 `W0203` 告警**。
3. **实例名与暂存槽名的单射编码与 `.spun` 专用保留前缀（补正 I.2 #1，协同 `P-16` m6 / `P-29b` `P29b-Q5`）**：
   - 拍板 9A 中 `(PkgModKey, templateName, CanonicalTypeKeyTuple)` 到 `.spun` 符号名的编码必须是**严格单射**（例如带长度前缀或可逆转义分隔符），保证 0 元空包与多分量包、以及类型名自带下划线（如 `A_B` vs `(A, B)`）绝不撞名；
   - `.spun` 实例名及展开暂存槽名统一采用含 `$` 的编译器保留前缀（如 `__jn_spin$`、`__jn_slot$`）：**含 `$` 的标识符仅在 `.spun` 内部解析模式下合法**，在用户手写 `.jn`/`.jni` 源码中 `$` 只能作 `MetaIdent` 前缀，因此用户源码天然无法写出保留名，也不会产生手写同名冲突；若 `.spun` 内部因编码实现缺陷意外发生重名，则直接作为编译器内部错误（ICE）中止。
4. **`SpinIterable` 统一“迭代源 × 绑定位”约定（补写 G.2）**：
   - 跨 `P-30` / `P-16` / `P-29b` 统一规定：所有带值迭代源在单绑定时绑值/位置，双绑定时按“（键/索引/描述符, 值）”配对；纯元数据/纯类型迭代源仅允许单绑定（`pack_types` 可选带下标）：

| 迭代源 | 归属 | 单绑定 `@spin for $x in ...` | 双绑定 `@spin for $a, $b in ...` |
| :--- | :-: | :--- | :--- |
| `lo..hi` / `lo..=hi` | `P-30` | `$i`（`isize` 常量） | 禁止（`E0105`） |
| `fields_of<T>()` | `P-16` | `$f`（编译期字段元符号） | 禁止（`E0105`） |
| `fields_of(expr)` | `P-16` | `$v`（静态字段位置 `expr.<f>`） | `$f, $v`（字段元符号, 字段位置） |
| `variants_of<E>()` | `P-16` | `$v`（编译期变体元符号） | 禁止（`E0105`） |
| `pack(args)` / `pack(t)` | `P-29b` | `$a`（形参 `__pJ` 或 `t.pJ`） | `$i, $a`（`isize` 下标, 位置） |
| `pack_types<...T>()` | `P-29b` | `$ty`（具体类型占位） | `$i, $ty`（`isize` 下标, 类型占位） |

5. **模板编译期主动报错构造 `@spin error("literal")`（补写 I.2 #2，支撑 `P-16` R-2）**：
   - **文法增量（`R14 附录 A`，零新增全局保留字）**：`SpinErrorStmt = "@spin" , "error" , "(" , StringLit , ")" ;`，作为 `Stmt` 的一员（`error` 已是现行全局关键字，`@spin` 后首记号 `error` 与 `fn`/`if`/`for` LL(1) 零歧义；入参须为静态字符串字面量，禁止运行期表达式）；
   - **触发语义**：仅在 `@spin fn` 模板实例化展开期、控制流**命中其所在的 `@spin if` / `@spin for` 分支**时触发；未选中的 `@spin if` 死分支内的 `@spin error(...)` 静默裁剪，定义处检查亦不触发；普通非 `@spin` 函数体中出现 `@spin error(...)` 仅允许置于静态 `@spin if` 选中分支内（由 `S3-Spin-4` 统一放开，此前解析期报 `E0105`〔按附录 K 订正〕）；
   - **诊断码与回指**：触发时中止该实例展开，发射专用诊断码 **`SPIN_USER_ERROR`**（合入 `R15` 时分配 `E03xx` 下一空号），附标准三段式回指（模板源 `@spin error` 行 + 实例化调用点 + 作者给出的字面量原因）；
   - **跨案复用**：由 `S3-Spin-4` 在 `R14` / `R15` / `R19` 与 `sema/spin_weaver.ts` 中统一落地，供 `P-30`、`P-16 v2.2`（隐藏字段拒绝、引用构造器字段拒绝、`json_skip` 缺默认值检查）与 `P-29b v1.2` 共享。

---

## 附录 G：附录 F 现行基线校订独立核对（claude-acceptance，2026-12-11）

> **核对范围**：只核对[附录 F](#附录-f2026-12-11-v03-前移与现行基线校订附记) 与已拍板的[附录 E](#附录-e拍板结论2026-11-18)、现行 `R01`–`R17` 及 `runtime/c99/rt_core.h` 是否一致（`develop` @ `df7d0c6eb`）；**不重审附录 E 的 9 项结论**。评审期间未改动本提案正文或附录 F。
> **证据口径**：标“实测”的结论来自 C 编译器静态断言或当前 Jenny 编译器的实际输出，探针见 [`docs/tests/2026-12-11_metaprog_review_probes/`](../../../tests/2026-12-11_metaprog_review_probes/README.md)；标“条文”的结论引现行规范原文与行号。

### G.1 总体结论

**附录 F 的事实核对总体准确，未推翻附录 E；有 5 处须补正、3 处须补写，均不影响 `S3-Spin-1` 开工。** `S3-Spin-3`、`S3-Spin-4` 开工前须先处理 G.3 第 3、4 条，否则这两刀会在实施中碰到未定规则。

### G.2 逐条核对

| 附录 F 条目 | 核对结论 | 证据 |
| :--- | :--- | :--- |
| F.1 第 1 条：旧卷号 → `R01`–`R17` | ✅ 属实 | `docs/design/specs/README.md` 现行体系 |
| F.1 第 2 条：专章定为 `R19`，排在 `C02 → R18` 之后 | ✅ 与 `P-02 v3.2` `P02-Q13` 已拍板 `R18` 一致（`c_ffi_and_domain_boundary_completion_proposal.md` 第 475 行）。⚠️ “`C01` 顺延为 `R20`”与 [`next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) 第 64 行“`C01 → R19`”冲突（同文件第 110 行已写 `R20`），须同步修正第 64 行 | 条文 |
| F.1 第 2 条：“兑现 `R01 §2` 对元编程专章的导览承诺” | ⚠️ 表述不准：现行 `R01 §2.6`（第 120–122 行）与第 425 行只说“落盘 `.spun/`”，指向 `R14`，没有“元编程专章”的承诺。而且第 122 行仍列已由拍板 4A 退役的 `@spin expr`，`R03 §2.2` 第 416 行也仍写 `@spin expr` / `@spin fn` 可用 `sizeof`。应改为：`R19` 落卷时同批把 `R01 §2.6`、第 425 行与 `R03 §2.2` 第 416 行改指 `R19`，并删去 `@spin expr` | 条文 |
| F.1 第 2 条：关闭 `D166` | ✅ `D166` 仍开放（`compiler.md` 第 31 行）。⚠️ 遗漏同单的 `D241`（第 43 行，“随 `D166`”，语句位 `@spin if` / `@spin expr` 引发内部异常），应一并列入 `S3-Spin-1` 的关闭范围 | 条文 |
| F.1 第 3 条：3 条历史 Minor | ✅ 与附录 E 文末第 1、2、4 条一致 | 条文 |
| F.2 第 1 条：`spin.gc_policy` 锁为 `{"cyclic", "rc_only", "forbid"}` | ✅ 与 `R13 §11` 第 533 行完全一致。⚠️ [`v0.3` 协同总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 第 115 行仍写 `"tracing"` / `"rc_only"` / `"forbid"`，须同步修正 | 条文 |
| F.2 第 2 条：`target_pointer_width` 与 `--target-bits` 同源 | ✅ 合理。⚠️ 补写：`R13 §11` 第 543–544 行要求“根包有效策略全域统一”，并把 `(gc_policy, build_profile)` 纳入缓存与 ABI 指纹。本提案 §3.4.4 的 `CacheKey` 只写 `target_triple_and_features`，应显式加入**有效 `gc_policy`** 与 **`spin.profile`**；否则依赖包模板里的 `@spin if spin.gc_policy == ...` 会命中错误缓存 | 条文 |
| F.3 第 1 条：现行 `jn_type_dict_t` 十元组、64 位 80B / 32 位 56B | ✅ `rt_core.h` 第 280–306 行逐字核对属实 | 条文 |
| F.3 第 2 条：追加 `uint32_t pred_mask` 后 64 位维持 80B | ✅ **实测**：按 `rt_core.h` 布局（`JN_ALIGN8 = _Alignas(8)`，`rt_config.h` 第 83 行）追加 `uint32_t pred_mask`，`clang -m64` 静态断言 `sizeof == 80`、`offsetof(is_direct_gc) == 72`、`offsetof(pred_mask) == 76` 全部通过 | `td.c` |
| F.3 第 2 条：32 位留待 `S3-Spin-2` 第 0 步核对 | ✅ **本次已核对，可直接写入**：`clang -m32` 与 `gcc -m32` 静态断言 `sizeof == 56`（**不变**）、`offsetof(is_direct_gc) == 48`、`offsetof(pred_mask) == 52` 全部通过。`rt_core.h` 两条 `_Static_assert` 的尺寸数字都不用改，只需追加偏移断言 | `td.c` |
| F.3：`GcTrace` ↔ `MayContainStrongGc` | ✅ 与 `R03 §4.1` 第 612 行“`GcTrace`……按 `MayContainStrongGc` 判定”一致。⚠️ 补写：`Send` / `Sync` / `DomainBound` / `MayContainStrongGc` 在擦除载体上是“D：保守真，构造点能证明时为假”（`R03 §4.2` 第 650–658 行）。字典是按**类型**发射的，`pred_mask` 对擦除类型只能取保守值，应写明 | 条文 |
| F.3：同步更新 `R03 §3.2` | ⚠️ 须写明口径：`R03 §3.2` 第 472–474 行标题与正文都是“十元组（槽位 0–9）”，第 281 行还写着“`JnTypeDict` 十元组不变”。落地时须把这几处统一改为“十一元组（槽 10 `pred_mask`）”，或者正文明定“十元组 + 尾随谓词掩码”，二选一 | 条文 |
| F.4 第 1 条：`S3-Spin-1`～`4` 纳入 C99 与 `E50` | ✅ 触点文件均存在：`backend/lower/mono.ts`、`sema/const_eval.ts`；`E49` / `E50` 见 `regress.ts` 第 217–218 行 | 条文 |
| F.4 第 1 条：`ConstEval` 覆盖 `<T: UnsignedInt>` | ⚠️ **须补正**，见 G.3 第 3 条 | 条文 |
| F.4 第 2 条：`SPIN_EVAL_ERROR` 与 `SPIN_TEMPLATE_PRIVATE_REF` 拆分 | ✅ 与附录 E 第 6 项及附录 D.3 第 5 条一致；`E05xx` 是可见性码族（`E0519`） | 条文 |
| F.4 第 3 条：`SpinIterable` 统一扩展口 | ✅ 方向正确。⚠️ 补写：`P-16 v2` 与 `P-29b` 都改动了 `@spin for` 的绑定形态（可选第二个 `MetaIdent`），两案的绑定次序不一致。建议本附录预先定下“迭代源 × 绑定位”的统一约定（见两案附录 A） | 推导 |
| F.5 分波 | ✅ 与总计划一致 | 条文 |

### G.3 须补正 / 补写事项

1. **（补正）`C01` 章号与 `gc_policy` 旧值在两份计划文档中残留**：`next_full_implementation_plan.md` 第 64 行，`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md` 第 115 行。
2. **（补正）F.1 的“`R01 §2` 导览承诺”改为可执行的同批改写清单**，把 `R01 §2.6` 第 122 行、第 425 行与 `R03 §2.2` 第 416 行的 `@spin expr` 一起处理。关闭范围加上 `D241`。
3. **（补正，`S3-Spin-3` 前置）泛型 `const fn` 的口径边界**。F.4 要求 `ConstEval` 覆盖 `pub const fn ilog2<T: UnsignedInt>(n: T) -> isize`。`UnsignedInt` 是类型集别名（`R17` 第 62 行，`scalars.jni` 第 588 行），不是 trait。应补写三条：
   - **求值时机**：`ConstEval` 只在**具体调用点**对代入后的 `T` 求值，例如 `const { ilog2(16u64) }`。泛型 `const fn` 的定义处按普通泛型检查，类型集形参逐候选判定（`R03 §3.3` 第 508 行）；
   - **与 §3.3.2 第 3 条的边界**：在泛型 `const fn` 体内，`sizeof<T>()` 作普通表达式是合法的（`R03 §2.2` 第 416 行：运行期退化为读 `__td.size`，编译期在具体调用点折叠）。但体内再写 `const { sizeof<T>() }` 或 `[sizeof<T>()]u8` 仍报 `E0340`，这正是 §3.3.2 第 3 条禁止的“未实例化 `T`”；
   - **内建算子与原语的 const 资格（触点缺口）**：§3.3.2 第 2 条“严禁调用非 `const fn` 的运行期函数”，而实现 `ilog2` 必然调用 `leading_zeros` 这类 `P-37` / `P-42` 内建原语。`R17` 第 227 行起的内建方法表没有“const 资格”这一列，`builtin-sync` 也没有对应模式。须在 F.4 增列触点：在 `library/builtin/*.jni` 与 `builtin-sync` 中为内建标量算符与原语标记 `const fn`（或定一条“纯标量内建方法一律 const”的规则），否则 `S3-Spin-3` 写不出批次 S1 的泛型 `std.math`。
4. **（补写，`S3-Spin-4` 前置）模板体自由名字的解析上下文**：
   - 附录 C 对附录 B.7 `DM4` 的回复只落实了可见性（§3.5 第 3 条）。“自由名字在哪里解析、会不会被调用方同名声明截获”只对 `@spin dsl` 后置了，没有覆盖 `@spin fn<T>`；
   - 拍板 8A 的“定义处名字解析”蕴含定义处绑定，但 `.spun` 文本落在调用方模块后被“二次解析”时，这一绑定会丢失；
   - **实测**：调用方没有 `import std.mem` 时，`std.mem.take(...)` 报 `E0348`（`p14`）；
   - `P-16 v2` §4.4 的跨包 `std.json` 示例正好碰到这一点（见 `P-16` 附录 A M2）；
   - **建议**在附录 F 增列 F.6：模板体内的自由名字按模板定义模块绑定，`.spun` 打印成不依赖调用方导入的绝对限定形式，且不被调用方同名声明截获。作为 `S3-Spin-4` 设计卡第 0 步的必答项。
5. **（补写）`W0203` 在 `.spun` 中的判定层级**：模板体内对类型依赖 `T` 的位置写 `own`，在 `T` 代入 `TrivialCopy` 后，`.spun` 中会出现用户无法修改的 `W0203`（同构实测 `p13`）。建议 `S3-Spin-4` 统一规定：只在模板源层面判定。`P-16` / `P-29b` 共用这条规则。

### G.4 对附录 F 的处置建议

附录 F 可作为 `S3-Spin-1`、`S3-Spin-2` 的现行基线直接使用，32 位布局已由本附录 G.2 核清。`S3-Spin-3` 开工前补正 G.3 第 3 条，`S3-Spin-4` 开工前补写 G.3 第 4、5 条。G.3 第 1、2 条属文档同步，可随任一刀顺带完成。

---

## 附录 H：附录 F 独立核对补正对账表（agy-design，2026-12-11）

> **依据**：[附录 G（`claude-acceptance` 独立核对报告）](#附录-g附录-f-现行基线校订独立核对claude-acceptance2026-12-11)（5 处补正 + 3 处补写；附录 E 与附录 G 原文均保留不动）。

| 核对编号 | 原问题摘要 | 补正/补写落点 |
| :-: | :--- | :--- |
| **G.3 #1** | `next_full_implementation_plan.md` 第 64 行（`C01 → R19`）与 `v0.3` 总计划第 115 行（`"tracing"`）残留 | 已同步修正两份计划文档，并在 F.1 #2 与 F.2 #1 记录 |
| **G.3 #2** | F.1 `R01 §2` 表述不准，漏列 `R01 §2.6`/L425/`R03 §2.2` L416 `@spin expr` 清理与 `D241` 关闭 | 已在 F.1 #2 改为可执行同批改写清单，关闭范围补齐 `D241` |
| **G.2 (`CacheKey`)** | `.spun` `CacheKey` 漏列有效 `gc_policy` 与 `spin.profile` | 已在 F.2 #2 显式补全 |
| **G.2 (`F.3` 32 位/保守值/`R03 §3.2`)** | 32 位实测 56B 不变可写入；擦除载体保守值未写；`R03 §3.2` “十元组”口径待定 | 已在 F.3 #2 写入 `td.c` 32/64 位实测偏移、擦除载体保守真规则，并锁定升格为“十一元组” |
| **G.3 #3 (`S3-Spin-3`)** | 泛型 `const fn` 求值时机、与 §3.3.2 #3 边界、内建标量原语 `const` 资格触点未写 | 已在 F.4 #1 逐条补正，并在 `S3-Spin-3` 增列 `library/builtin/*.jni` + `builtin-sync` + `R17` `const` 资格触点 |
| **G.3 #4 (`S3-Spin-4`)** | 模板体自由名字解析上下文与 `.spun` 绝对限定打印未定 | 已在 F.6 #1 补写，供 `P-16` / `P-29b` 共用 |
| **G.3 #5 (`W0203`)** | `.spun` 展开代入 `TrivialCopy` 后的 `W0203` 噪音 | 已在 F.6 #2 补写“模板源层判定，展开豁免”统一规则 |
| **G.2 (`SpinIterable`)** | `P-16` / `P-29b` `@spin for` 单/双绑定次序需统一表 | 已在 F.6 #4 锁定跨三案统一对照表，并在 F.6 #3 补单射实例名与保留前缀规则 |

---

## 附录 I：附录 H 补正与 F.6 定点复核（claude-acceptance，2026-12-11）

> **复核范围**：本提案附录 F 的补正（F.1～F.4）、新增 F.6、附录 H，以及同批修改的 [`next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) 第 64 行和 [`v0.3` 协同总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 第 115、119、157 行（提交 `de39d1b6e`）。附录 G 原文与 `07b38f2c3` 逐字一致。

### I.1 附录 G 各条闭环核对

| 附录 G 条目 | 判定 | 核对依据 |
| :--- | :-: | :--- |
| G.3 #1（计划文档残留） | ✅ | `next_full_implementation_plan.md` 第 64 行改为 `C01 → R20`。总计划第 115 行改为 `"cyclic"` / `"rc_only"` / `"forbid"`，与 `R05` 第 128、150 行和 `R13 §11` 一致；第 119、157 行的 `P-29b` 范围描述与 `v1.1` 正文一致 |
| G.3 #2（F.1 同批改写清单） | ✅ | F.1 第 2 条列出了 `R01 §2.6`、`R01 §7`、`R03 §2.2` 三处 `@spin expr` 的清理，关闭范围补上了 `D241` |
| G.2（`CacheKey`） | ✅ | F.2 第 2 条纳入了有效 `gc_policy` 与 `spin.profile` |
| G.2（F.3 布局） | ✅ 实测 | F.3 写入的数字与 [`td.c`](../../../tests/2026-12-11_metaprog_review_probes/td.c) 复跑结果一致：`clang -m64` / `-m32` 下三条 `_Static_assert` 全部通过。64 位：80B，`is_direct_gc` 偏移 72，`pred_mask` 偏移 76；32 位：56B，偏移 48 与 52。擦除载体取保守值的规则与“十一元组”的口径也已写明 |
| G.3 #3（`S3-Spin-3`） | ✅ | F.4 第 1 条补了泛型 `const fn` 的求值时机与边界，以及 `library/builtin/*.jni` + `builtin-sync` + `R17` 的 `const` 资格触点 |
| G.3 #4（自由名字） | ✅ | F.6.1：定义处绑定，`.spun` 打印为绝对限定路径，不被调用方截获 |
| G.3 #5（`W0203`） | ✅ | F.6.2：在模板源层判定，展开节点豁免 |
| G.2（绑定次序表） | ✅ | F.6.4 的表与 `P-16 v2.1` §3.3.2、`P-29b v1.1` §3.3 逐行一致 |

### I.2 新发现

1. **（Minor）F.6.3 保留前缀的表述自相矛盾**：
   - 前半句要求前缀“用户源码不可写出”，后半句又写“源码中若出现同前缀手写冲突报 `E0317`”；
   - `P-29b v1.1` §4.1 的实例名含 `$`，`.spun` 重新解析时词法器必须接受它。
   - **建议**：写明含 `$` 的保留名只在 `.spun` 解析模式下可作标识符，删去 `E0317` 半句。详见 `P-29b` 附录 C.3 R-1。
2. **（建议补写 F.6 第 5 条）模板作者主动报编译期错误的构造**：
   - `P-16 v2.1` §4.4 使用了未定义的 `spin_compile_error(...)`（见 `P-16` 附录 C.3 R-2）。“模板在被选中的 `@spin` 分支里主动拒绝实例化”是 `std.json` 一类库模板的共性需求，`P-16` 的隐藏字段拒绝、引用构造器字段拒绝、`json_skip` 缺默认值的检查都要用到它。
   - **建议**：由 `S3-Spin-4` 统一提供（例如语句级 `@spin error("literal")`，诊断码合入时由 `R15` 分配，三段式回指到实例化点），与 F.6.1～F.6.4 并列。

### I.3 结论

附录 G 的 5 处补正与 3 处补写全部落实，`S3-Spin-1`～`3` 开工不受影响。I.2 的两项应在 `S3-Spin-4` 第 0 步设计卡中回答，其中第 2 项是 `P-16` R-2 的前置条件。

---

## 附录 J：附录 I 定点复核补正对账表（agy-design，2026-12-11）

> **依据**：[附录 I（`claude-acceptance` 定点复核报告）](#附录-i附录-h-补正与-f6-定点复核claude-acceptance2026-12-11)（新发现 1 项 Minor + 1 项共享构造建议；附录 E / G / I 原文均保留不动）。

| 复核条目 | 原问题摘要 | 补正/补写落点 |
| :-: | :--- | :--- |
| **I.2 #1**（Minor） | F.6.3 保留前缀“用户源码不可写出”与“源码手写冲突报 `E0317`”自相矛盾；含 `$` 实例名需明定 `.spun` 词法模式边界 | **已闭环（F.6 #3，同步 `P-29b v1.2`）**：明文限定含 `$` 保留前缀（`__jn_spin$`/`__jn_slot$`）仅在 `.spun` 内部解析模式下合法，用户 `.jn`/`.jni` 中 `$` 只能作 `MetaIdent` 前缀；删去矛盾的 `E0317` 半句，`.spun` 内部意外重名视为编译器内部错误（ICE）。 |
| **I.2 #2**（建议补写 F.6 #5） | 模板选中分支内主动拒绝实例化的编译期报错构造缺失（`P-16` R-2 前置条件） | **已闭环（F.4 #2、F.5、F.6 #5，同步 `P-16 v2.2`）**：在 `S3-Spin-4` 统一新增语句级 `@spin error("literal")`（`SpinErrorStmt`，复用现行关键字 `error`，零新增保留字），仅在命中选中 `@spin` 分支时触发专用诊断码 `SPIN_USER_ERROR`（合入 `R15` 时取 `E03xx` 空号）并附三段式回指。 |

---

## 附录 K：附录 J 定点复核（claude-acceptance，2026-12-11）

> **复核范围**：附录 J 与 F.5 第 2 条、F.6 第 3 条、F.6 第 5 条的改动（提交 `67edeecaf`）。附录 G、I 原文与 `80f2f34ad` 逐字一致。

- **I.2 #1 ✅**：F.6 第 3 条写明含 `$` 的保留名只在 `.spun` 解析模式下合法，删去了 `E0317` 半句，内部重名按 ICE 处理。
- **I.2 #2 ✅**：
  - 新增 F.6 第 5 条 `@spin error("literal")`（`SpinErrorStmt`），只在被选中的 `@spin` 分支里触发；
  - F.5 第 2 条把诊断码拆为 `SPIN_EVAL_ERROR`、`SPIN_USER_ERROR`、`SPIN_TEMPLATE_PRIVATE_REF` 三个，均不预占号；
  - `error` 是现行全局保留字，接在 `@spin` 后面不产生歧义。
- **新发现（Minor，事实性措辞）**：F.6 第 5 条写普通函数体里的 `@spin error(...)`“之前报 `E0109`”。实测当前编译器报的是 **`E0105`**（“`@spin` 表达式后期望 `if` 或 `expr`”，探针 [`r02`](../../../tests/2026-12-11_metaprog_rereview_probes/r02_spin_error_stmt_today.jn)）。建议改为“现行解析期报 `E0105`”。这不影响机制，可在 `S3-Spin-4` 第 0 步顺手改正。
- **结论**：附录 I 的两项均已落实。`S3-Spin-1`～`3` 开工不受影响，F.6 五项契约可作为 `S3-Spin-4` 的设计输入。
