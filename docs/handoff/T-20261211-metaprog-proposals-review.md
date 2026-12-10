# T-20261211-metaprog-proposals-review：元编程三件套（`P-16 v2`、`P-29b v1` 与 `P-30 v2` 附录 F 现行基线校订）独立红队评审

- **来自 / 交给：** agy-design（提案起草与校订）→ `claude-acceptance`（`opus-high`，独立红队评审，非提案作者）
- **执行模式：** 手动独立评审单（不改现行规范卷、四大真值源生成物、编译器源码或语料；在 `P-16 v2` 与 `P-29b v1` 文末分别追加 `## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）`，对 `P-30 v2` 附录 F 的核对意见一并写入 `P-16` 附录或 `P-30` 附录 G，并补齐本单末尾“完成情况汇总”）。
- **分支和起点：** 从当前 `develop` 创建独立 worktree 分支 `T-20261211-metaprog-proposals-review`，评审完成后本地提交待用户审阅合入。
- **评审对象（共 3 份，按 `v0.3` 协同实施总计划前移为元编程三件套）：**
  1. **[`P-16 v2`（编译期结构自省与 `@meta`）](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)**（全面重写稿，需逐项核验 2026-11-02 退回问题是否真正闭环及 `P16-Q1`～`Q5`）；
  2. **[`P-29b v1`（用户代码受控开放 `<...T>` 参数包）](../design/specs/proposal/user_variadic_type_params_proposal.md)**（首版扩写稿，核验文法/语义/L0 边界及 `P29b-Q1`～`Q4`）；
  3. **[`P-30 v2` 附录 F（2026-12-11 `v0.3` 前移与现行基线校订附记）](../design/specs/proposal/spin_metaprogramming_proposal.md#附录-f2026-12-11-v03-前移与现行基线校订附记)**（只核对附录 F 与已拍板附录 E / 现行 `R01`–`R17` / `runtime/c99/rt_core.h` 的一致性，**不重审已拍板的 `P-30 v2` 主体 9 项结论**）。
- **规范变更 SOP 依据：** [`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 2 步（独立红队评审，按 **Blocker / Major / Minor** 分级，给出每项待裁定问题独立建议并补列任何遗漏的待裁定项）。

---

## 1. 必读

- 评审对象三份提案：
  - [`docs/design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)（`P-16 v2`）
  - [`docs/design/specs/proposal/user_variadic_type_params_proposal.md`](../design/specs/proposal/user_variadic_type_params_proposal.md)（`P-29b v1`）
  - [`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md)（`P-30 v2` 卷首 + 附录 E + 附录 F）
- 历史评审与总排期对照：
  - [`docs/tests/2026-11-02_stage2_proposals_review.md`](../tests/2026-11-02_stage2_proposals_review.md) §3.3（`P-16 v1` 当年退回评审原文）
  - [`docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)（`v0.3` 波次与 `std.json` 试金石定位）
  - [`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（`P-06 v2`，核对 `FmtWrite`/`Debug`/`@meta("debug_skip")` 交界）
- 现行规范与代码只读对照：
  - [`R01`](../design/specs/reference/01_declarations_expressions_and_control_flow.md)、[`R02` §7/§9](../design/specs/reference/02_type_system.md)、[`R03` §1/§2.2/§3.2/§3.3/§4](../design/specs/reference/03_traits_and_generics.md)、[`R05` §1.1/§2.2](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R08`](../design/specs/reference/08_ownership_and_borrowing.md)、[`R13` §11](../design/specs/reference/13_gc_and_managed_heap.md)、[`R14`](../design/specs/reference/14_grammar_reference.md)–[`R17`](../design/specs/reference/17_builtins_registry.md)
  - [`runtime/c99/rt_core.h`](../../runtime/c99/rt_core.h)（L280–L307 `jn_type_dict_t` 布局与 `_Static_assert`）、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)（`Tuple<...T>`）、`compiler/src/frontend/rd_parser.ts`、`compiler/src/syntax/`、`compiler/src/attributes/attr_sync.ts`

---

## 2. 重点红队攻击面（请逐项挑刺、绝不放水）

### 2.1 `P-16 v2` 重点攻击面

1. **历史退回 5 项是否真正闭环（对照 `2026-11-02_stage2_proposals_review.md` §3.3）**：
   - 核验 `B1`（限定 `@spin fn<T>` + `.spun/`）、`Major ①`（示例是否 100% 合法，包括 `std.mem.take(mut $slot($f)) ?? raise ...`、`const { ... }`、`out: mut dyn FmtWrite`、隐式/显式 `own` 等）、`Major ②`（跨模块私有字段零泄露）、`Major ③`（`FieldInfo.offset` 对齐 `P-01` `evalLayout`）、`Minor`（`has_meta`/`get_meta` 走 `const fn`）是否存在漏网之鱼。
2. **新增语法与展开边界攻击（§3.3.1 & §3.3.3，最关键！）**：
   - **`@spin var $slot($f): ($f.type)? = null`** 与 **`T { @spin for $f in fields_of<T>() { $f.name: ... } }`**（2026-12-11 用户确认的“显式注册 + 免 `Default` 编译期结构体字面量展开”方向）：
     - ① `$slot($f)` 声明在 `@spin for $f` 循环体内，但跨出该 `@spin for` 块后在后续 `while` 循环与 `return T { ... }` 仍被引用——这与 `P-30 v2`“每轮 `@spin for` 是独立块作用域（展开成 `if true { ... }`）”是否直接冲突？！请重点红队审查“槽位提升至外层函数体作用域”的精确语义与防重名规则（是否需要明确 `@spin var` 必须置于外层块或专门的声明展开规则）；
     - ② `StructLit` 内 `$f.name: expr` 中，`$f.name` 是 `literal` 字符串还是标识符记号？展开到 `.spun` 时怎样区分“标识符位置 `$f.name`”与“值位置字符串字面量 `$f.name`”，会不会与 `P-30` `$i` 统一替换为字面量的规则冲突？
     - ③ 当结构体某字段自身本来就是可空类型 `email: String?` 时，`($f.type)?` 变成 `(String?)?` 嵌套可空——现行 `R02` 与编译器（`jrt` + `C99`）是否支持嵌套可空 `(T?)?` 及 `std.mem.take(mut slot)`？如果不支持或存在坑，是否应改用两槽位（`var __has_f: bool` + 载体，或 `SlotPut`/专用枚举，或明确嵌套可空支持状态）？
     - ④ 跨模块 `impl FromJson for User { return decode_struct<User>(mut p) }`：按 `P-30 v2` 拍板 5A，`pub @spin fn decode_struct` 展开体按**模板定义模块（`std.json`）**核验实参成员可见性！如果 `User` 含有带默认值的**私有字段** `secret: String = ""`，`std.json` 展开 `User { id: ..., name: ... }` 构造外部模块含私有字段的结构体在现行 `R05 §1.1`（`P-26` `E0519`）下是否允许？！如果 `P-26` 禁止外部模块直接用结构体字面量构造含私有字段的结构体，那么 `User` 含私有字段时 `decode_struct` 如何在模块边界内合法落地（例如要求 `User` 仅含 `pub` 字段，或允许同模块调用点按调用方可见性）？**这是极高价值的红队攻击点，请务必实查 `P-26` / `R05 §1.1` 现行实现！**
3. **反射描述符与 `const fn` / `R16` / `R17` 核查**：
   - `FieldInfo` / `VariantInfo` / `TypeInfo` 内部含 `metas: []MetaAttr` 与 `fields: []FieldInfo` 切片字段——按现行 `R06 §6.1` / `R09 §1`，含切片字段的 `struct` 归纳为 **`IsView = true`**，而提案 §3.2 又写“100% `TrivialCopy ∧ ArenaStorable ∧ Send ∧ Sync`”！请严格核对现行 `R02`/`R06`/`R09` 中“静态 `.rodata` 切片 vs `IsView`”以及 `P-30 v2` §3.3.2“`const fn` 返回值要求 `TrivialCopy ∧ ¬IsView`”是否与 `TypeInfo`/`FieldInfo` 含 `[]MetaAttr` 字段矛盾！若矛盾，请给出根本修法（例如内建只读常量视图/固定元数据算符/或将 `metas` 仅作方法查询而非 `[]MetaAttr` 字段，或为静态只读描述符明文界定 `IsView = false` 与 `R09` 一致性）。
   - 核查 `R16 §3 #2`：当前 `R16` 规定附着位置只取 9 类（不含 `FieldDecl`、`EnumVariant`、`ErrorVariant`），补挂这 3 类后 `attr_sync.ts` 与 `rd_parser.ts` 的连带触点是否遗漏。

### 2.2 `P-29b v1` 重点攻击面

1. **文法与现有 `VariadicParam` / `PackGenericParam` 兼容性**：
   - 核查 `R14` `PackGenericParam = "..." , Ident , [ ":" , TraitBounds ]`、`...args: T`（含 `mut ...args: T`、`own ...args: T`）、调用点转发 `inner(...args)` / `inner(mut ...args)` / `inner(own ...args)` 与现行 `rd_parser.ts` 是否存在 LL(k) 歧义（尤其是 `mut ...args: T` 与 `ParamMode` 组合、以及表达式位 `...args` 转发语法是否在 `R14` 补写产生式——提案 §3.3 提到了 `inner(...args)` 转发，但 §3.1/§5.2 未列出调用实参位 `...` 转发产生式！）；
   - 核查 `(...T)` 元组包类型与现行 `R14` `TupleType` 产生式（是否需要扩 `TupleType` 允许单元素 `"(" , "..." , Ident , ")"`）。
2. **类型推断、空包与 `E0117` 边界**：
   - 0 实参空包 `write_all(mut buf)` 时，`<...T: Display>` 实例化为 0 元包，`.spun` 生成的符号名（如 `write_all__spin_`）与缓存键是否唯一且合法；
   - 形参包 `...args: T` 与显式类型实参调用、函数作值（`@spin fn` 作 `fn(...)` 值）的交互是否清晰；
   - 多态嵌套：`@spin fn` 中 `$a` 在 `own ...args: T` 下如果写 `f(own $a)`，遇到具体分量是 `TrivialCopy` 时会不会触发 `W0203` 误告警（展开到 `.spun` 的模板内 `own __p0` 告警噪音问题）？
   - `Tuple<...T>` 通用 Trait 归纳与现行 `P-29a` 已落地的 `Eq`/`Ord`/`Hash`/`Default`/`Clone`（及 `P-06 v2` 的 `Debug`）的关系是否讲清，不存在双套机制打架。

### 2.3 `P-30 v2` 附录 F 现行基线校订核对

1. 核实 `runtime/c99/rt_core.h` L280–L307 现行 `jn_type_dict_t` 字段排布，确认追加 `uint32_t pred_mask` 后 64 位 `80B` / 32 位实际字节数与对齐，以及 `F.3` 中 `GcTrace ↔ MayContainStrongGc` 映射是否准确；
2. 核实 `F.2` 中 `spin.gc_policy` 三档 `{"cyclic", "rc_only", "forbid"}` 与 `R13 §11` 一致性；
3. 核实 `F.4` 中 `S3-Spin-3` 要求 `ConstEval` 覆盖标量类型集泛型（如 `<T: UnsignedInt>`）是否与 `P-30 v2` §3.3.2 既有“普通泛型内禁引未实例化 `T`”存在口径边界需要写清（例如明确区分“编译期在具体调用点单态求值 `const { ilog2(16u64) }`”与“普通泛型体内对未实例化 `T` 写 `const { sizeof<T>() }`”）。

---

## 3. 交付与完成标准

1. 在 [`compile_time_reflection_and_meta_attributes_proposal.md`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)（`P-16 v2`）与 [`user_variadic_type_params_proposal.md`](../design/specs/proposal/user_variadic_type_params_proposal.md)（`P-29b v1`）文末分别追加 **`## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）`**，包含：
   - 总体结论（可直接拍板 / 需修订后再拍板 / 退回）；
   - 按 **Blocker / Major / Minor** 分级的逐条发现（附具体反例代码或现行规范/源码行号证据）；
   - 对各自待裁定项（`P16-Q1`～`Q5`、`P29b-Q1`～`Q4`）的逐项独立建议及任何新增待裁定项；
2. 在 [`spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md) 文末追加 **`## 附录 G：附录 F 现行基线校订独立核对（claude-acceptance，2026-12-11）`**，确认附录 F 核对结果与须补正之处；
3. 未修改任何现行规范卷、真值源、生成物、编译器源码或语料；
4. 运行 `node compiler/tools/docs_audit.ts` 退出码 `0`；补齐本单末尾“完成情况汇总”。
