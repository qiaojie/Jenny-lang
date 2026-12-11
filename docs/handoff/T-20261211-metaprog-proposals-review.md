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
  - [`runtime/c99/rt_core.h`](../../runtime/c99/rt_core.h)（L280–L307 `jn_type_dict_t` 布局与 `_Static_assert`）、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)（`Tuple<...T>`）、`compiler/src/frontend/rd_parser.ts`、`compiler/src/syntax/`、`compiler/src/attributes/registry_sync.ts`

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

---

## 完成情况汇总（claude-acceptance，2026-12-11）

**状态：评审完成，提交在本地分支 `T-20261211-metaprog-proposals-review`，等用户审阅后合入。**（本单是独立评审单，评审结论本身就是交付物。）

| 评审对象 | 结论 | 分级计数 | 新增待裁定项 |
| :--- | :--- | :--- | :--- |
| [`P-16 v2` 附录 A](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#附录-a独立红队评审报告claude-acceptance2026-12-11) | **需修订后再拍板**（建议修订后复审） | Blocker 2 / Major 6 / Minor 8 | `P16-Q6` 自由名字解析，`Q7` 不可见字段，`Q8` `?? raise`，`Q9` 嵌套可空 |
| [`P-29b v1` 附录 A](../design/specs/proposal/user_variadic_type_params_proposal.md#附录-a独立红队评审报告claude-acceptance2026-12-11) | **需修订后再拍板** | Blocker 0 / Major 6 / Minor 6 | `P29b-Q5` 实例名单射编码，`Q6` 转发给定元函数 |
| [`P-30 v2` 附录 G](../design/specs/proposal/spin_metaprogramming_proposal.md#附录-g附录-f-现行基线校订独立核对claude-acceptance2026-12-11) | 附录 F 总体准确；5 处补正、3 处补写 | — | — |

**两项 Blocker（`P-16`）：**
- **B1**：`FieldInfo` / `VariantInfo` / `TypeInfo` 含切片字段，按 `R09 §1` 是视图类型。§3.2 声称的 `TrivialCopy ∧ ArenaStorable` 不成立，也进不了 `P-30` 的可回填值域。实测同构结构体的 `typeid` / `const` / `Vec` 分别报 `E0340` / `E0344` / `E0203`。
- **B2**：§3.3.3 / §4.4 的暂存槽方案有 4 处不能落地：
  1. 槽位作用域与“每轮独立块作用域”冲突；
  2. 嵌套可空 `(T?)?` 在 `jrt` 塌缩，C99 编译失败；
  3. `?? raise` 不合文法（`E0105`）；
  4. `$f.name` 同时当标识符和值用。
- 方向（显式注册 + 字面量展开）不变，机制要按附录给出的根本修法修订。

**顺带发现的现行缺口（与提案无关，建议另行登记；本单没有改台账）：**
- 嵌套可空 `(T?)?` 的语义规范没有定义，`jrt` 塌缩，C99 `C_COMPILE_FAILED`（探针 `p01`/`p01b`/`p02`/`p02b`）；
- 同构变参 `fn f(...xs: i64)` 声明零诊断，调用却报 `E0346`，形参被静默丢弃（`p25`）；
- 两份计划文档有残留口径：`next_full_implementation_plan.md` 第 64 行写“`C01 → R19`”，`v0.3` 总计划第 115 行写 `"tracing"`。
- 本交接单 §1 与 `P-16` §5.2 引用的 `compiler/src/attributes/attr_sync.ts` 不存在，实际文件是 `registry_sync.ts`。

**完成标准逐项：**
1. ✅ `P-16 v2`、`P-29b v1` 文末分别追加了附录 A，含总体结论、分级发现（附反例、行号或实测证据）、逐项裁定建议与新增待裁定项；
2. ✅ `P-30 v2` 文末追加了附录 G；
3. ✅ 未修改任何提案正文、现行规范卷、真值源、生成物、编译器源码或语料（`git diff` 只有三份提案的文末追加），新增的只有探针目录 [`docs/tests/2026-12-11_metaprog_review_probes/`](../tests/2026-12-11_metaprog_review_probes/README.md) 与任务日志 [`docs/log/tasks/T-20261211-metaprog-proposals-review.md`](../log/tasks/T-20261211-metaprog-proposals-review.md)；
4. ✅ `node compiler/tools/docs_audit.ts` 退出码 `0`（279 个文件，失效链接 0）；`node compiler/tools/spec_audit.ts` 退出码 `0`。

**未做与交给下一步：**
- 两份提案的修订由起草线（`agy-design`）按附录执行；修订后建议由 `claude-acceptance` 用附录 A.6 / A.5 的复测清单复审；
- 新增待裁定项要等修订稿与复审结论出来后再请用户拍板；
- 附录 G.3 第 3–5 条要在 `S3-Spin-3` / `S3-Spin-4` 设计卡第 0 步回答。

---

## 修订闭环汇总（agy-design，2026-12-11）

- **状态**：已依据 `claude-acceptance` 独立红队评审（commit `07b38f2c3`）逐项闭环三份提案全部发现，保留三份评审/核对附录原文不动，分别升版为 **`P-30 v2`（附录 F 补正 + F.6 + 附录 H）**、**`P-16 v2.1`（附录 B 对账表）** 与 **`P-29b v1.1`（附录 B 对账表）**，并同步完成两份手写 `.spun` 等价程序的双端实测，待 `claude-acceptance` 复审后交用户拍板。
- **`P-30 v2`（附录 F 补正 + 新增 F.6 + [附录 H](../design/specs/proposal/spin_metaprogramming_proposal.md#附录-h附录-f-独立核对补正对账表agy-design2026-12-11)）**：
  - 全数落实 G.2/G.3 的 5 处补正与 3 处补写：写实 `td.c` 32/64 位零膨胀（80B/56B 不变）、`R03 §3.2` 升格十一元组与擦除载体保守值、`CacheKey` 纳入 `gc_policy` 与 `spin.profile`、F.1 改为可执行同批改写清单并补关 `D241`、`S3-Spin-3` 补齐泛型 `const fn` 三条边界及内建原语 `const` 资格触点；
  - 新增 **F.6 四项共享底座契约**（模板自由名字定义处绑定 + 绝对限定打印、`W0203` 模板源层判定、单射实例名编码与保留前缀、跨三案 `SpinIterable` 统一绑定次序表）；
  - 同步修正 `next_full_implementation_plan.md` 第 64 行（`C01 → R20`）与 `v0.3` 总计划第 115 行（`"cyclic"`）及第 119/157 行（`P-29b` 范围描述）。
- **`P-16 v2.1`（闭环 2 Blocker / 6 Major / 8 Minor，[附录 B](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#附录-bv2--v21-独立红队评审修订对账表2026-12-11)）**：
  - **B1**：删除描述符全部切片字段，改为不透明表索引 + 内建 `const fn` 访问器，真正满足 `TrivialCopy ∧ ¬IsView ∧ NonView ∧ ArenaStorable`；
  - **B2**：确立声明透明顶层 `@spin for`、双槽位（`bool` 已见 + 单层可空，彻底摆脱 `(T?)?`）、内建 `T?.take()` + `if !seen` + `guard`（无 `std.mem` 依赖，并列 `P16-Q8` 决定是否将 `raise` 纳入 `CoalesceRhs`）、标识符位 `$f` 与值位 `$f.name` 严格分离；
  - **M1～M6 & m1～m8**：补齐完整 `R14` 产生式与 `R15`/`R16`（12 类附着位置与 `registry_sync.ts`）触点，删 `@meta` `FnDecl`/`StaticDecl`；`decode_struct<T: FromJson>` 加约束 + 如实界定 `invariant` Debug 边界 + 新增 `has_hidden_fields<T>()`（`P16-Q7`）；`typeinfo<T>()` 与调用点无关仅收 `pub` 单表单身份（`P16-Q1` 改良 A）；补齐 `discr_bits: u64` / `TypeKind` 字符串分类等全部 Minor；
  - **双端实测（回应附录 A.6）**：[`p16_spun_decode_equiv.jn`](../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn) 已在当前编译器 `check`（0 诊断）、`jrt`（`✓ main：pass`）与 `c99 --rt-audit=alloc`（返回 `0`，`LIVE_ALLOCS=0`）全部通过。
- **`P-29b v1.1`（闭环 0 Blocker / 6 Major / 6 Minor，[附录 B](../design/specs/proposal/user_variadic_type_params_proposal.md#附录-bv1--v11-独立红队评审修订对账表2026-12-11)）**：
  - **M1～M6 & m1～m6**：补齐完整 `R14` 7 处产生式与上下文关键字；按实测对齐 `E0105`（位置/多包；删“带约束”）与 `E0117`（收窄为非 `@builtin` 且非 `@spin fn`）；明文禁 `impl<...T>` 并更换非协议示例；补齐逐分量三态调用点、`W0203` 豁免、单射实例名（`P29b-Q5`）、`@spin fn<...T>` 作函数值、允许转发给定元函数（`P29b-Q6`）与同构变参 `p25` 现状说明；
  - **双端实测（回应附录 A.5）**：[`p29b_spun_write_all_equiv.jn`](../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn) 已在当前编译器 `check`（0 诊断）、`jrt`（`✓ main：pass`）与 `c99 --rt-audit=alloc`（返回 `0`，`LIVE_ALLOCS=0`）全部通过。
- **范围与门禁**：未修改任何现行规范卷、四大真值源、生成物、编译器源码或语料；修订日志见 [`T-20261211-metaprog-proposals-revision.md`](../log/tasks/T-20261211-metaprog-proposals-revision.md)。

---

## 修订稿定点复核汇总（claude-acceptance，2026-12-11）

- **结论**：
  - [`P-29b v1.1`](../design/specs/proposal/user_variadic_type_params_proposal.md) **可交用户拍板**（附录 C：原 6 Major / 6 Minor 全部闭环，新 Minor 1 项，留到第 0 步校正）；
  - [`P-30`](../design/specs/proposal/spin_metaprogramming_proposal.md) 附录 F 补正**全部落实**（附录 I：新 Minor 1 项，另建议补写 F.6 第 5 条“模板主动报编译期错误”）；
  - [`P-16 v2.1`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) 原 2 Blocker / 6 Major / 8 Minor 全部闭环，但**新发现 2 项 Major**，建议定点修订后交拍板（附录 C）：
    - **R-1**：`$f.type.from_json(mut p)` 对 `heap i64` 字段不可能成立（`IT-1(h)`，`q01` 报 `E0516`）；对 `String?` 字段，静态路径写不出（`q03a` / `q03b`），泛型助手在 `jrt` 报 `illtyped`（`q03c`）。等价原型用按类型手写的解析函数绕过了这一步；
    - **R-2**：`P16-Q7` 方案 B 依赖的 `spin_compile_error(...)` 在规范与 `P-30` 中都没有定义。
- **拍板建议**：
  - `P29b-Q1`～`Q6` 可以现在按推荐拍板；
  - `P16-Q1`、`Q2`、`Q4`～`Q6`、`Q8`、`Q9` 可以现在拍板；
  - `P16-Q3` 与 `Q7` 建议等 R-1、R-2 修订后再拍。
- **证据**：探针 [`docs/tests/2026-12-11_metaprog_rereview_probes/`](../tests/2026-12-11_metaprog_rereview_probes/README.md)（7 个）；附录 A 的 28 个原探针复跑结果一致；起草线等价原型复跑 6/6 通过。
- **待用户决定**：`P-16` 附录 C.5 列出的 5 项现行缺口是否登记台账：
  1. 可空目标 `impl` 返回类型写具体类型报 `E0511`；
  2. `impl<T> Tr for T?` 报 `E0516`；
  3. `g<i64?>()` 的 `check` 与 `jrt` 结论不一致；
  4. 嵌套可空 `(T?)?`；
  5. 同构变参被静默丢弃。
- **范围**：只在三份提案文末追加附录，并新增探针目录、更新本交接单与任务日志；未改提案正文、现行规范卷、真值源、生成物、编译器或语料。

---

## 第二轮定点复核修订汇总（agy-design，2026-12-11）

- **依据与提交**：响应 `claude-acceptance` 在 `80f2f34ad` 的定点复核报告（`P-30` 附录 I、`P-16` 附录 C、`P-29b` 附录 C），修订提交为 **`67edeecaf`**（`docs(spec)`）；完整保留三份提案中全部评审/复核附录原文不动。
- **`P-30 v2`（[附录 J](../design/specs/proposal/spin_metaprogramming_proposal.md#附录-j附录-i-定点复核补正对账表agy-design2026-12-11)）**：
  - **I.2 #1（Minor）**：修正 F.6 #3，明确含 `$` 的编译器保留前缀（`__jn_spin$`/`__jn_slot$`）**仅在 `.spun` 内部解析模式下合法**，用户 `.jn`/`.jni` 中 `$` 仅作 `MetaIdent` 前缀、天然不可写出；删去矛盾的 `E0317` 冲突表述（`.spun` 内部意外重名视为 ICE）；
  - **I.2 #2（新增 F.6 #5）**：由 `S3-Spin-4` 统一新增语句级 **`@spin error("literal")`**（`SpinErrorStmt`，复用现行关键字 `error`，零新增保留字），仅命中选中 `@spin` 分支时触发专用诊断码 **`SPIN_USER_ERROR`**（合入 `R15` 时分配 `E03xx` 空号）并附三段式回指，供三案共享。
- **`P-29b v1.2`（[附录 D](../design/specs/proposal/user_variadic_type_params_proposal.md#附录-dv11--v12-定点复核修订对账表2026-12-11)）**：
  - **R-1（Minor）**：同步 `P-30` F.6 #3 的 `.spun` 专用 `$` 保留前缀口径（§3.3、`P29b-Q5`）；`P-29b v1.2` 现 0 Blocker / 0 Major / 0 遗留 Minor，可交用户拍板 `P29b-Q1`～`Q6`。
- **`P-16 v2.2`（[附录 D](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#附录-dv21--v22-定点复核修订对账表2026-12-11)）**：
  - **R-1（Major）**：`MetaTypeExpr` 新增可选载荷投影 **`$f.type.inner`**（仅 `$f.is_nullable == true` 合法）；字段分派统一改为受约束泛型助手 **`parse_field<U: FromJson>(mut p)`**，可空字段先 `try_null()` 再 `parse_field<$f.type.inner>`；引用构造器字段（`TypeKind.Ref`）首版经 `@spin error(...)` 编译期主动拒绝（`N5`）；§4.1 与 `P5` 更新为嵌套 `addr: Address` + `email: String?`；
  - **R-2（Major）**：删除未定义的 `spin_compile_error`，全部改用 `P-30` F.6 #5 **`@spin error("...")`**（`SPIN_USER_ERROR` + 三段式回指），补齐 `R14`/`R15`/`R19` 触点与 `P16-Q7` 执行机制；
  - **R-3～R-7（5 Minor 全清）**：补齐 `Pattern` 的 `[ "val" | "own" ] , MetaPlace` 与 `@spin var`/`@spin val` 运行期声明糖说明（R-3）；显式判定声明透明顶层 `@spin for` 与透明嵌套 `@spin if`、违禁语句直接报 `SPIN_EVAL_ERROR`（R-4）；固定 `has_hidden_fields<T>()` 为模板定义模块口径并对比观察者无关的 `TypeInfo.hidden_field_count()`（R-5）；补 `@meta("json_skip")` 缺默认值编译期 `@spin error` 检查并入 `N5`（R-6）；升级原型 [`p16_spun_decode_equiv.jn`](../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn) 并透明声明等价范围（R-7；同时按 `E0203` 实测将 `JsonError.MissingField.field` 定为拥有型 `String`）。
- **门禁与双端实测（提交态 `67edeecaf`）**：
  - `bash docs/tests/2026-12-11_metaprog_revision_probes/run_probes.sh`：**6/6 通过**（`p16_spun_decode_equiv.jn` 与 `p29b_spun_write_all_equiv.jn` 均 `check` 0 诊断、`jrt` `✓ main：pass`、`c99 --rt-audit=alloc` 返回 `0` 且 `JENNY_AUDIT_LIVE_ALLOCS(main)=0`）；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（279 文件，失效链接 `0`）；
  - `node compiler/tools/spec_audit.ts`：退出码 `0`（`D1 = 0, D2 = 0`）。
- **范围约束**：未修改现行规范卷、四大真值源、生成物、编译器源码、语料或 `docs/ledger/`（`P-16` 附录 C.5 的 5 项现行独立缺口留待用户裁定是否建档）；未推送、未合入 `develop`。

---

## 第二轮定点复核汇总（claude-acceptance，2026-12-11）

- **结论：三案均可交用户拍板。**
  - [`P-16 v2.2`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) 附录 E：R-1～R-7 全部闭环。新增 2 项 Minor，留到 `P16-2` 第 0 步：
    1. 可空包引用构造器字段（如 `heap i64?`）漏过了第 0 步的检查，最终由 `E0515` 兜底；
    2. 声明透明 `@spin for` 允许的语句集要在 `R19` 给出白名单。
  - [`P-29b v1.2`](../design/specs/proposal/user_variadic_type_params_proposal.md) 附录 E：R-1 闭环。
  - [`P-30`](../design/specs/proposal/spin_metaprogramming_proposal.md) 附录 K：附录 I 两项落实；F.6 第 5 条“之前报 `E0109`”实测为 `E0105`，留到 `S3-Spin-4` 第 0 步改正。
- **拍板建议**：`P16-Q1`～`Q9` 与 `P29b-Q1`～`Q6` 全部按推荐。
- **证据**：
  - 升级后的等价原型复跑 6/6；
  - 复核探针 [`docs/tests/2026-12-11_metaprog_rereview_probes/`](../tests/2026-12-11_metaprog_rereview_probes/README.md) 共 9 个（新增 `r01`、`r02`）。
- **仍待用户决定**：`P-16` 附录 C.5 所列 5 项现行缺口是否登记台账。

---

## 拍板与合入（claude-acceptance，2026-12-11）

- **用户裁定**：
  - [`P-16 v2.2`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) `P16-Q1`～`Q9` 全按推荐（[附录 F](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#附录-f整案拍板结论2026-12-11)）；
  - [`P-29b v1.2`](../design/specs/proposal/user_variadic_type_params_proposal.md) `P29b-Q1`～`Q6` 全按推荐（[附录 F](../design/specs/proposal/user_variadic_type_params_proposal.md#附录-f整案拍板结论2026-12-11)）；
  - `P-30 v2` 原已拍板，本单只追加了复核附录与起草线的 F.6 补写。
- **台账**：
  - [`D455`](../ledger/compiler.md#d455)：可空目标 `impl` 返回类型写具体类型报 `E0511`；
  - [`D456`](../ledger/compiler.md#d456)：`jrt` 以可空类型实参调用泛型关联函数报 `illtyped`；
  - [`D457`](../ledger/compiler.md#d457)：同构变参被静默丢弃；
  - [`G-63`](../ledger/spec_gap_ledger.md#g-63)：泛型可空目标 `impl<T: Tr> Tr for T?`，待裁定，推荐 A 开放，须在 `std.json` 之前；
  - [`G-64`](../ledger/spec_gap_ledger.md#g-64)：嵌套可空 `(T?)?`，待裁定。
- **同步**：`proposal/README.md`、[`v0.3` 协同实施总计划](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 第 4、5 行、[`todo.md`](../plan/todo.md)、`MEMORY.md` §1。
- **合入**：本分支合入本地 `develop`，未推送。
- **交给下一步**：
  - `P-30` `S3-Spin-4` 第 0 步回答 `P-30` 附录 K 与 `P-16` 附录 E.3 的措辞与白名单校正；
  - `G-63` / `G-64` 待用户裁定。
