# Trait 约束别名提案（P-32）

> **提案编号**：P-32（`v1`，2026-11-19）
> **状态**：**`v1` 已独立评审（附录 B，2026-11-19：3 Major / 5 Minor），待修订**；原状态：初稿完成，待独立评审（作者 `antigravity`；按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 1 步起草，交验收线独立评审后呈用户拍板；拍板前不改现行规范、编译器、语料与 `library/`）。
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../rules/spec_change_sop.md) §1）：扩充 `TypeAliasDecl` 文法，引入约束别名（`BoundAlias`）语义规则。
> **来源**：[R15 台账](../../../tests/2026-11-06_r15_deferred_issues.md) `D221`（提案候选）、`D220`（`type E = Eq` 声明处不报错）；[`P-31`](./builtin_traits_operators_and_preparsed_ast_proposal.md) 附录 C.3（#18：用户代码不开放超 trait，组合约束写 `+`，由约束别名承接“少写约束名”的需求）。
> **交接**：[`T-20261119-d221-trait-bound-alias-proposal`](../../../handoff/T-20261119-d221-trait-bound-alias-proposal.md)；任务日志 [`T-20261119-d221-trait-bound-alias-proposal`](../../../log/tasks/T-20261119-d221-trait-bound-alias-proposal.md)。
> **影响的规范卷**：[`next/00`](../next/00_syntax_and_control_flow.md) §2.4、附录 A `TypeAliasDecl`；[`next/01`](../next/01_traits_and_generics.md) §1.1、§1.5 IT-1(f)、§3.3；[`surface/02`](../surface/02_modules_and_blueprint.md) §1（配对重述与签名一致）；[`next/08`](../next/08_diagnostics_registry.md)（扩充 `E0343`、`E0511`、`E0515` 判定说明，不新增码号）。
> **影响的编译器**：`syntax/core_decl`、`frontend/rd_parser.ts`、`frontend/surface_ast.ts`、`frontend/ast_printer.ts`、`frontend/blueprint_signature.ts`、`core/ast.ts`、`resolve/resolver.ts`、`verify/decl_check/`（`decl_index.ts`、`ctfe.ts`、`bounds.ts`、`decl_rules.ts`、`operators.ts`、`check.ts`、`member_access.ts`、`context.ts`）、`verify/borrow_cfg/build.ts`、`verify/predicates.ts`、`verify/effect_inferencer.ts`、`backend/js/gen.ts`。
> **实测基线**：分支 `P32` 起点 `678b1b3b`（从交接单所在提交拉出；Node `v26.12.1`）；全量 52 个探针、脚本与实测输出存放在 [`docs/tests/2026-11-19_p32_trait_alias_probes/`](../../../tests/2026-11-19_p32_trait_alias_probes/README.md)（附录 A）。**本提案没有修改任何现行规范卷、编译器、语料、生成物或 `library/`。**

---

## 0. 结论与范围

用户 2026-11-19 拍板 [`P-31`](./builtin_traits_operators_and_preparsed_ast_proposal.md) #18（附录 C.3）：用户代码**长期不开放超 trait**（`trait Sub: Base` 只用于内建蓝图 `Ord: Eq`），组合约束一律写 `+`。由此留下的工程痛点是：当 `Eq + Hash`、`TrivialCopy + Eq + Hash`、`Int + Hash` 等组合约束在多个泛型函数、结构体与 `impl` 签名中反复出现时，逐处手写过于啰嗦。

本提案引入**Trait 约束别名（Bound Alias）**，核心设计如下：

1. **首选语法**：复用顶层 `type` 声明，扩充 `TypeAliasDecl` 右侧支持 `TraitBounds`（`+` 组合）：
   ```jenny fragment
   pub type EH = Eq + Hash
   pub type IntHash = Int + Hash
   pub type PlainKey = TrivialCopy + Eq + Hash
   ```
   不引入新关键字，与现行类型集别名（`pub type Int = SignedInt | UnsignedInt`）完全对称；禁止同一条 `type` 别名内混写 `|` 与 `+`（如 `i32 | i64 + Hash`，解析期报针对性 `E0105` 并提示拆成两条别名）。
2. **纯展开语义**：约束别名**只在约束位置**（泛型形参约束位、trait 关联类型约束位、另一条约束别名右侧）递归原样展开为 `(candSet, traitSet)`。它不引入实现义务、约束传导、菱形继承、动态分发虚表合并，对 `JnTypeDict` / `JnWitnessDict` / `__ts_Tj` ABI 与 `jrt` 运行时值表示**零改动**。
3. **三类 `type` 别名统一递归分类**：`TypeAliasDecl` 声明收集后按依赖 DAG 递归分为 `ValueTypeAlias`（值类型别名）、`TypeSetAlias`（类型集别名）与 `BoundAlias`（约束别名）；循环引用统一报 `E0342`；约束别名与类型集别名均不得用于值类型位置与 `dyn`（复用 `E0343`），不得被 `impl`（报 `E0511`）。
4. **单成员别名与 `D220` 闭环**：推荐允许单成员约束别名（如 `type E = Eq`、`type Key = EH`），使其与单成员类型集别名 `type MyInt = SignedInt` 对称，并由本提案一并关闭台账 `D220`（同时堵住实测发现的 `type E = Eq` 在值位/`dyn`/`impl` 零诊断放行漏洞）。
5. **明确不做**：
   - 不重新讨论用户超 trait（`P-31` #18 已定）；
   - 不扩展到多 trait 对象组合（`dyn A + B` 或 `dyn EH`）；如未来确有需求另案立项（见 §9 项 #10）；
   - 本版不支持带类型形参的约束别名（`type Bad<T> = Eq + Hash` 报 `E0343`，与现行类型集别名一致）。

---

## 1. 动机与现状实测

### 1.1 规范现状

- [`next/00`](../next/00_syntax_and_control_flow.md) 第 576 行：`TypeAliasDecl = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , TypeExpr , { "|" , TypeExpr } ;`——右侧只支持单个 `TypeExpr` 或 `|` 并集，不支持 `+`。
- [`next/00`](../next/00_syntax_and_control_flow.md) 第 595～598 行：`TraitDecl` 的超 trait 子句注明“超 trait 子句只用于内建蓝图；用户代码请用 `+` 组合约束”（`P-31` #18 落地后现状）；`AssocTypeDecl = "type" , Ident , [ ":" , TraitBounds ] ;`。
- [`next/00`](../next/00_syntax_and_control_flow.md) 第 626～629 行：`TypeParamConstraint = TypeUnionBound | TraitBounds ;`、`TraitBounds = TypePath , { "+" , TypePath } ;`、`TypeUnionBound = TypeExpr , "|" , TypeExpr , { "|" , TypeExpr } ;`。
- [`next/01`](../next/01_traits_and_generics.md) §3.3 第 3 条（`P-17 v9` 落地）：顶层 `type` 递归分为 `ValueTypeAlias` 与 `TypeSetAlias`，`TypeSetAlias` 仅允许用于 `<T: ...>` 或另一 `type` 右侧，值位置报 `E0343`，循环报 `E0342`，交集为空报 `E0515`。
- [`surface/02`](../surface/02_modules_and_blueprint.md) §1（第 23、26 行，`D199`、`D211`）：配对 `.jni` / `.jn` 的函数签名与重述 `type` 类型别名须一致（按展开别名后的类型身份比较），不一致报 `E0114`，`.jn` 漏蓝图 `pub` 项报 `E0115`。

### 1.2 现状实测汇总（基线 `678b1b3b`，52 个探针）

使用 [`run_probes.mjs`](../../../tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs) 在基线 `678b1b3b` 上实测 52 个探针（完整输出见 [`results_current.txt`](../../../tests/2026-11-19_p32_trait_alias_probes/results_current.txt)），另对照 `P31-1` 验收留出探针 `a01_trait_alias_plus` / `a02_trait_alias_single`，汇总关键实测事实如下：

| 类别 | 实测探针 | 现状检查器 | 现状 `jrt` | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **`+` 组合别名语法** | `s01`～`s04`、`a01`、全部含 `type X = A + B` 探针 | **`E0105_JN_PARSE_ERROR`**（`.jni` 中报 `E0105_JNI_PARSE_ERROR`）：“期望表达式，得到 `+`” | 跳过 | `parseTypeAliasDecl` 不识别 `+` |
| **内联展开对照组** | `c01`（`Eq + Hash`）、`c05`（`TrivialCopy + Eq`）、`c06`（`Int + Hash`） | **全部 PASS（0 诊断）** | **3/3 通过**（断言成立） | 证明展开后的约束检查、所有权放行与 `jrt` 执行链**现状已经完整可用** |
| **单成员别名 `type E = Eq`**（`D220`） | `r4_01`、`a02` | 声明处 **0 诊断**；调用处报 **`E0515`**（“不满足 `T: E`”）；定义处 `a == b` 未报 `E0339`（被当作未解析 bound 跳过） | 跳过 | `decl_index.ts` 把单目标非 `TypeSetAlias` 的 `type` 全部归入 `typeAliases`，`extractBounds` 未展开 |
| **`type E = Eq` 禁止位置漏放（新发现）** | `r4_03`（`val y: E = x`、`fn(x: E)`）、`r4_04`（`dyn E`、`impl E for S`） | **全部 PASS（0 诊断）** | — | **`D220` 的延伸缺口**：`E` 被当作普通透明别名放进了值位、`dyn` 与 `impl`，无任何诊断 |
| **裸 trait 名值位对照（新发现）** | `c07`（`fn bad(x: Eq)` + `sizeof<Eq>()`） | 仅 `sizeof<Eq>()` 报 `E0340`；**形参 `x: Eq` 0 诊断** | — | 现行 `walkTypes` 未拦直接出现在值位置的裸 trait 名（仅拦 `typeSets`） |
| **现行 `TypeSetAlias` 禁止位置对照** | `c02`（`Int` 用于形参、`dyn Int`、`impl Int for S`、`sizeof<Int>()`、`typeid<Int>()`） | **5 处全报 `E0343`**（不级联 `E0340`） | — | `walkTypes` 在非约束位统一报 `E0343`；`checkTraitImpl` 未单独对 `typeSets` 报 `E0511` |
| **关联类型约束现状（新发现）** | `c03`（`trait Store { type Key: Eq }` + `impl Store for BadStore { type Key = f64 }`） | **PASS（0 诊断）** | — | 现行 `decl_rules.ts:239-245` 只查 `AssocTypeBinding` 是否存在，**尚未校验绑定的具体类型是否满足 `AssocTypeDecl.bounds`** |
| **泛型 trait 现状（新发现）** | `c04`（`trait Tag<U> { fn tag(self) -> U }` + `impl Tag<i64> for Item`） | **`E0511`**：“`impl Tag for Item` 未满足 trait 方法 `tag`（缺失或签名不符）” | 跳过 | 现行 `decl_rules.ts:251` `sigCompat` **尚未代入 trait 级类型形参 `U := i64`** |
| **跨模块私有导入现状** | `r7_03`（`import case.a.{Secret}`） | **`E0504_UNEXPORTED_MODULE`**（“成员 Secret 为模块私有，不可跨模块导入”） | — | 模块可见性基础设施已就绪 |
| **跨模块包解析差异（观察）** | `r7_01`、`r7_02`、`r7_04` | 检 `case.jn` 时不透传依赖 `a.jni` 的 `E0105`，`Key` 被截断解析为单成员 `Tag` 后报 `E0515`；直接检 `r7_04/a.jni` 报 `E0105_JNI_PARSE_ERROR` | — | 仅是现状 `+` 无法解析导致的截断现象，文法落地后消失 |

另外观察到一处现行 EBNF 与解析器的小差异：`next/00` 第 627 行写 `TypeParamConstraint = TypeUnionBound | TraitBounds ;`，而 `rd_parser.ts:972-978` 与语料 [`E0515-P6.jn`](../../../../compiler/tests/spec_corpus/E0515/E0515-P6.jn) 已接受 `<T: W<i64> | i64 + Tr>`（`|` 优先于 `+`）。本提案在 `TypeAliasDecl` 内建议**禁止**混写 `|` 与 `+`，且不破坏现行 `<T: ...>` 的 `E0515-P6` 语料（见 §3.3）。

---

## 2. A / B / C 取舍（[`lessons.md`](../../../rules/lessons.md) 第 1 条）

现行项目铁律是**保 A（低心智负担）与分层的 B（静态硬安全保证），C（全路径零成本）为实现期优化目标**。本提案在三者间的取舍如下：

| 维度 | 取舍与影响 |
| :--- | :--- |
| **A（编码与阅读心智负担）** | **净收益显著**：① 复用 `type` 关键字，不引入新关键字，与 `type Int = SignedInt \| UnsignedInt` 共享“约束专用别名”心智模型；② 消除多处重复抄写 `Eq + Hash + TrivialCopy` 的样板，减少 AI 生成和人类审阅的 token 噪音；③ **刻意不引入**超 trait 传导、实现义务、菱形继承、多 trait 虚表（`dyn A + B`）与带参高阶约束别名，防止心智负担膨胀；④ 禁止同条别名混写 `\|` 与 `+`，消除优先级误读风险；⑤ 诊断同时给出缺失的具体约束与来源别名名，降低自愈（AI Heal）排错步数。 |
| **B（静态形式化安全）** | **零削弱且顺带收紧**：① 约束别名在声明期静态展开为既有约束，不引入新类型构造器、新存储域、新借用规则或新隐式转换，L0 安全公理 A1–A16 100% 不变；② 所有成员与别名按声明身份键 `<pkg_id>::<mod_path>:<名>` 索引（遵循 `lessons.md` 第 13 条），杜绝跨模块同名异源串台；③ 收口 `D220` 实测检出的 `type E = Eq` 在值位/`dyn`/`impl` 零诊断漏放问题；④ 显式禁止 `impl EH for S` 与 `dyn EH`，避免契约归属模糊。 |
| **C（运行期成本与编译开销）** | **运行期零开销**：纯编译期展开；`JnTypeDict` 十元组、`JnWitnessDict` 见证表、`__ts_Tj` 候选序号参数、`VTable` 布局与 `jrt` 值表示**零变动**；编译期仅增加一次顶层 `type` 声明图的拓扑分类与查表展开（与现有 `resolveTypeSet` 同复杂度 $O(|V|+|E|)$）。 |

---

## 3. 语法设计

### 3.1 首选方案（方案 A，推荐）：扩充 `TypeAliasDecl`

直接在 [`next/00`](../next/00_syntax_and_control_flow.md) 附录 A 第 576 行扩充 `TypeAliasDecl` 右侧，复用已有的 `TypeUnionBound`、`TraitBounds` 与 `TypeExpr` 三个非终结符：

```ebnf
(* 现行 next/00 第 576 行：
TypeAliasDecl   = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , TypeExpr , { "|" , TypeExpr } ;
*)

(* 拟改写为： *)
TypeAliasDecl   = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , ( TypeUnionBound | TraitBounds | TypeExpr ) ;
                (* 顶层类型别名（ValueTypeAlias）、类型集别名（TypeSetAlias）与约束别名（BoundAlias），§2.4；
                   同一条声明右侧禁止混写 "|" 与 "+"；TraitBounds 分支的每项须为 trait、类型集别名或约束别名 *)
```

配合 [`next/00`](../next/00_syntax_and_control_flow.md) 既有的第 626～629 行（**无需改动**）：

```ebnf
TypeParam           = Ident , [ ":" , TypeParamConstraint ] ;
TypeParamConstraint = TypeUnionBound | TraitBounds ;
TraitBounds         = TypePath , { "+" , TypePath } ;
TypeUnionBound      = TypeExpr , "|" , TypeExpr , { "|" , TypeExpr } ;
```

合法写法示例：

```jenny fragment
pub type Key = Eq + Hash                   // 多 trait 约束别名
pub type IntHash = Int + Hash              // 类型集别名 + trait 约束别名
pub type OrderedKey = Key + Ord            // 约束别名嵌套组合
pub type PlainKey = TrivialCopy + Key      // 标记 trait + 约束别名
pub type E = Eq                            // 单成员约束别名（待裁定 #3，推荐合法）
pub type ModKey = a.Tag + Eq               // 模块限定 trait + 内建 trait
```

### 3.2 与专门语法（方案 B：`trait EH = Eq + Hash`）对比

| 比较维度 | 方案 A：`type EH = Eq + Hash`（推荐） | 方案 B：`trait EH = Eq + Hash` |
| :--- | :--- | :--- |
| **心智负担** | 极低。用户已经知道 `type` 声明的别名可能是“仅限约束位”的（如 `type Int = SignedInt \| UnsignedInt`），`type` 读作“类型/约束的名字”；不会误以为它声明了一个新的可 `impl`、可 `dyn` 的 trait 实体 | 较高。以 `trait` 开头天然诱导人类与 AI 把 `EH` 当成 trait 实体去写 `impl EH for S` 或 `dyn EH`（二者均被禁止）；遇到 `Int + Hash` 时写 `trait IntHash = Int + Hash` 尤为违和（`Int` 是类型集而非 trait） |
| **与类型集别名的对称性** | **完全对称**。`type` 统一承载三类别名：`ValueTypeAlias`（单类型）、`TypeSetAlias`（`\|` 并集）、`BoundAlias`（`+` 约束组合 / 单 trait），且后二者共用“仅限约束位、禁值位 `E0343`、禁类型形参 `E0343`”规则；`Int + Hash` 自然衔接两类 | **割裂**。`\|` 写 `type`、`+` 写 `trait`，而类型集与 trait 混合的 `Int + Hash` 无合理归属 |
| **解析歧义与命名空间** | 无 LL(1) 语法歧义：`=` 后解析首项 `TypeExpr(allowPipeAfter=true)`，按下一记号 `\|` / `+` / 声明尾分流；`type` 与 `trait` 本就共享 `type` 命名空间（`surface/02 §7`）。唯一的单名形态 `type E = Eq` 在声明收集阶段按依赖图分类（与现行 `type MyInt = SignedInt` 机制相同） | 语法上 `trait Name = ...` 与 `trait Name { ... }` 无 LL(1) 歧义，但**仍需额外处理 `type E = Eq`（`D220`）**，且增加一种顶层声明形态 |

**结论**：推荐 **方案 A**（放入 §9 待裁定项 #1）。

### 3.3 同一条别名内禁止混写 `|` 与 `+`

对于 `type Mix1 = i32 | i64 + Hash` 或 `type Mix2 = Hash + i32 | i64`：

- **规则（推荐 2A）**：**禁止**在同一条 `TypeAliasDecl` 右侧同时出现 `|` 与 `+`。
- **理由**：
  1. 视觉与心智优先级极易误读：`i32 | i64 + Hash` 容易被读成 `i32 | (i64 + Hash)`（而 `i64 + Hash` 本身不合法），而 `Hash + i32 | i64` 更容易产生歧义；
  2. 拆成两行 `type SmallInt = i32 | i64` 后写 `type SmallHash = SmallInt + Hash`，语义零歧义，且 `SmallInt` 本身可复用；
  3. 仅改 `TypeAliasDecl`，不影响现行 `<T: W<i64> | i64 + Tr>`（`E0515-P6` 语料继续绿）。
- **报错方式**：解析器在 `parseTypeAliasDecl` 中专门检测：
  1. 已进入 `|` 分支后若紧跟 `+`，报 **`E0105_PARSE_ERROR`**，提示：“同一条 `type` 别名右侧禁止混写 `|` 与 `+`；请先用独立类型集别名命名并集，再以 `+` 组合（如 `type S = i32 | i64` 后写 `type SH = S + Hash`）”，并消费后续 `+ TypePath` 以恢复解析；
  2. 已进入 `+` 分支后若紧跟 `|`，报同码同构提示并恢复；
  3. 首项为非 `TypeName`（如 `[2]i64`、`i64?`、`heap S`）后紧跟 `+`（如 `s04`），报 **`E0105_PARSE_ERROR`**，提示：“`+` 约束组合的每一项必须是 trait、类型集别名或约束别名名”。
- 备选方案 2B（允许 `A | B + Tr` 且约定 `|` 紧于 `+`，仅禁 `Tr + A | B`）一并列入 §9 待裁定项 #2。

### 3.4 `grammar-sync` 与 AST / Printer 影响

- **产生式总数**：保持 **142 条**不变（不新增非终结符，仅更新 `TypeAliasDecl` 右侧）；关键字保持 **49 个**不变；运算符优先级保持 **14 级**不变。
- **`grammar-sync` 生成物**：`compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`（源文档 sha 更新，`TypeAliasDecl` 仍为 `mvp`）、`compiler/src/syntax/index.gen.ts` 随同批切换自动重生成，**不手改**。
- **AST 与 Printer 往返恒等**：
  - `surface_ast.ts` 与 `core/ast.ts` 的 `TypeAliasDecl` 建议新增可选字段 `readonly boundTargets?: readonly TypeName[] | null;`（当为 `+` 约束组合时存 `boundTargets`，`targets` 为空数组；当为单目标或 `|` 并集时保持 `targets` 不变、`boundTargets` 为 `null`）。
  - `ast_printer.ts` 的 `TypeAliasDecl` 分支：若 `d.boundTargets` 非空，打印 `d.boundTargets.map(printTypeName).join(" + ")`，否则保持 `d.targets.map(printType).join(" | ")`，保证“解析 → 打印 → 再解析”100% AST 等价（守 `E8`）。

---

## 4. 语义规则（9 条完整规范）

### 4.1 规则 1：展开位置、递归展开与循环检测

#### 1) 合法展开位置全集

约束别名**仅在以下 7 类语法位置**合法，且语义上等价于在原位置展开为其规范约束集合：

| # | 位置 | 对应 EBNF 节点 | 写法示例 |
| :-: | :--- | :--- | :--- |
| 1 | 泛型函数 / 方法 / trait 方法的类型形参约束 | `FnHeader → TypeParams → TypeParam` | `fn same<T: EH>(a: T, b: T) -> bool` |
| 2 | 泛型结构体的类型形参约束 | `StructDecl → TypeParams → TypeParam` | `struct BoxKey<K: EH> { val_k: K }` |
| 3 | 泛型枚举的类型形参约束 | `EnumDecl → TypeParams → TypeParam` | `enum Entry<K: EH> { Hit(K), Miss }` |
| 4 | `impl` 块的类型形参约束 | `ImplDecl → TypeParams → TypeParam` | `impl<K: EH> BoxKey<K> { ... }` |
| 5 | 泛型 trait 声明的类型形参约束 | `TraitDecl → TypeParams → TypeParam` | `trait Matcher<K: EH> { ... }` |
| 6 | 泛型**值类型别名**的类型形参约束 | `TypeAliasDecl → TypeParams → TypeParam` | `type KeyPair<K: EH> = (K, K)` |
| 7 | trait 关联类型约束 | `AssocTypeDecl` | `trait Store { type Key: EH }` |
| 8 | 另一条 `type` 约束别名的右侧 | `TypeAliasDecl`（`TraitBounds` 或单目标） | `type EHO = EH + Ord`、`type Key = EH` |

> **显式排除的约束形态**：
> - **`TraitDecl` 超 trait 子句**：`P-31` #18 已裁定用户代码不开放超 trait（解析期已拒）；内建蓝图仅保留 `pub trait Ord: Eq`，不鼓励也不需要内建超 trait 使用约束别名。
> - **`|` 类型并集分支内**：`TypeUnionBound`（`<T: EH | i64>`）或 `TypeSetAlias`（`type Bad = EH | i64`）中**禁止**出现约束别名或 trait——`|` 是有限具体类型集合的并集，而 trait / 约束别名是开放谓词约束。出现时在声明处/约束处报 **`E0343`**（探针 `r1_07`）。

#### 2) 顶层 `type` 三分递归分类与展开算法

声明收集后（`decl_index.ts`），对所有顶层 `TypeAliasDecl` 按依赖有向图执行递归分类与展开（取代现行二分法 `ValueTypeAlias` / `TypeSetAlias`）：

- 任意 `TypeAliasDecl` 归入下列互斥三类之一：
  1. **`BoundAlias`（约束别名）**：
     - 语法上带 `+`（`boundTargets.length >= 2`）；**或**
     - 语法上为单目标 `TypeName`（无 `|`、无 `+`），且该 `TypeName` 解析为 trait（含内建协议 trait、内建标记 trait、用户 trait）或另一个 `BoundAlias`（待裁定 #3 若选 4A）。
  2. **`TypeSetAlias`（类型集别名）**：
     - 语法上带 `|`（`targets.length >= 2`）；**或**
     - 语法上为单目标 `TypeName`，且解析为另一个 `TypeSetAlias`（沿用 P-17 现行规则）。
  3. **`ValueTypeAlias`（普通透明值类型别名）**：
     - 其余所有单目标 `TypeExpr`（递归展开后既非 `TypeSetAlias` 也非 `BoundAlias`）。

- **展开结果规范形 `(candSet, traitSet)`**：
  对任一约束位置或 `BoundAlias`，递归展开每一项：
  - 若项为 **trait** $R$（保留完整 `TypeName`，含声明身份键 `declKey` 与已绑定的类型实参 `segArgs`）：加入 `traitSet`；若 $R$ 为内建 `Ord`，同步将 `Eq` 加入 `traitSet`（与 `next/01 §3.3` 及 `P-31` #18 保持一致）；
  - 若项为 **`TypeSetAlias`** $S$：展开为规范化具体类型候选集 $C(S)$（按 `(PkgModKey, CanonicalTypeKey)` 键存完整 `TypeExpr`，沿用 `D189`）；若当前 `candSet == null` 则置 `candSet = C(S)`，否则置 `candSet = candSet ∩ C(S)`；
  - 若项为 **`BoundAlias`** $B$：递归展开得 $(C_B, T_B)$，将 $T_B$ 并入 `traitSet`，若 $C_B \neq \text{null}$ 则与 `candSet` 求交；
  - 全部项合并完毕后，若 `candSet != null` 且 `traitSet` 非空，则按 `traitSet` 逐候选过滤：`candSet = { τ ∈ candSet | ∀ R ∈ traitSet, satisfiesTrait(τ, R) }`。

- **代数性质与确定性**：
  - **幂等与交换**：`Eq + Eq ≡ Eq`、`Eq + Hash ≡ Hash + Eq`、`(Eq + Hash) + Ord ≡ Ord + Hash`（展开集合完全相等）；
  - **确定性顺序**：`candSet` 按 `(PkgModKey, CanonicalTypeKey)` 字典序排列（沿用 `P-17 §2.4`），`traitSet` 按声明身份键排序，保证 `JnWitnessDict` / `allowedMethods` / 签名比较与书写顺序及别名层次无关。

#### 3) 循环引用检测（`E0342`）

直接循环（`type A = A + Eq`）、间接互循环（`type A = B + Eq; type B = A + Hash`）以及跨类循环（`type A = B + Eq; type B = A | i64`），在 `checkAliasCycles` 中由同一套 DFS 环检测捕获，统一报 **`E0342_CYCLIC_TYPE_OR_CONST`**（探针 `r1_05`、`r1_06`）。跨模块循环已由模块依赖 DAG 检查 `E0502_CIRCULAR_DEPENDENCY` 阻止。

---

### 4.2 规则 2：允许与禁止的成员种类

| 成员种类 | 能否进 `BoundAlias` | 展开与语义说明 |
| :--- | :-: | :--- |
| **用户 trait**（普通 trait、含默认方法、含关联类型、含 `@operator`） | ✅ 允许 | 按声明身份键加入 `traitSet`；泛型体内可调用其声明的方法、关联函数、关联类型投影与 `@operator` 算符（`r2_01`） |
| **内建协议 trait**（`Eq`、`Ord`、`Hash`、`Default`、`Clone`） | ✅ 允许 | 加入 `traitSet`；`Ord` 自动蕴含 `Eq`；实例化点沿用 `next/01 §1.2` 自动合成与成组覆写规则（`s01`、`r1_04`） |
| **内建标记 trait**（`TrivialCopy`、`SharedValue`、`Send`、`Sync`） | ✅ 允许 | 加入 `traitSet`，并**必须透传至 `borrow_cfg/build.ts` 与 `predicates.ts`**：例如 `<T: CopyEq>`（`type CopyEq = TrivialCopy + Eq`）在泛型体内放行隐式按位复制 `val y: T = x`（不报 `E0211`），实例化点对不满足者（如 `String`）报 `E0515`（`r2_02`、`r2_03`）。`Send` / `Sync` 维持与现行 `<T: Send>` / `<T: Sync>` 完全相同的判定与门禁口径 |
| **类型集别名**（内建 `SignedInt`/`UnsignedInt`/`Int`/`Float`/`Numeric` 及用户 `TypeSetAlias`） | ✅ 允许 | 参与 `+` 组合时展开为候选集 `candSet` 并与其他类型集求交、与 `traitSet` 逐候选过滤（`r2_04`、`r6_03`）；**注意**：在 `AssocTypeDecl`（`trait S { type K: IntHash }`）中若展开含 `candSet`，则 `impl` 绑定具体类型须同时落在 `candSet` 内且满足 `traitSet`（`E0515`） |
| **带类型参数的 trait**（已写全实参，如 `Tag<i64>`） | ✅ 允许 | 保留完整 `TypeName` 及其 `segArgs`（展开其中类型别名，不丢实参，`lessons.md` 第 13 条；`r2_05`）。**现状边界说明**：实测 `c04` 显示现行检查器 `sigCompat` 尚未支持泛型 trait 的形参代入，落地时见 §7 与待裁定 #10 |
| **未给实参的裸泛型 trait**（如 `trait Tag<U>` 写 `type Bad = Tag + Eq`） | ❌ 禁止 | 缺少类型实参，报 **`E0346_ARG_COUNT_MISMATCH`**（`r2_07`） |
| **具体值类型 / `ValueTypeAlias`**（标量 `i64`、`struct S`、`enum`、`error`、普通别名 `type Id = i64`） | ❌ 禁止 | 不是 trait 也不是类型集别名，不能参与 `+` 约束组合；在别名声明处报 **`E0343`**（提示具体类型请写 `\|` 类型集别名而非 `+`；`r2_06`） |
| **未声明名字 / 值声明 / 模块名**（`Nope + Eq`、`my_fn + Eq`、`std.io + Eq`） | ❌ 禁止 | 名字解析层按类型位置规则报 **`E0347_UNDECLARED_NAME`**（与现行 `surface/02 §7` 第 7 条一致） |

---

### 4.3 规则 3：禁止位置与诊断码

优先复用现行诊断码，**不新增码号**（在 [`next/08`](../next/08_diagnostics_registry.md) 扩充既有码的触发说明）：

| 禁止位置 | 具体写法示例 | 诊断码 | 文案要点与级联控制 |
| :--- | :--- | :---: | :--- |
| **值类型位置**（全部 15 种子位：局部 `val`/`var`、形参、返回、`struct` 字段、`enum`/`error` 载荷、`[N]T`、`[]T`、`T?`、`heap`/`handle` 等引用构造器、元组分量、`fn(...) -> ...`、泛型类型实参 `Vec<EH>`、`.as<EH>()`/`.try_as<EH>()`、构造头 `EH { ... }`、错误通道 `! EH`、关联调用/常量宿主 `EH.f()`/`EH.K`） | `fn f(x: EH)`、`struct H { k: EH }`、`val v: Vec<EH> = Vec.new()`、`EH.MAX`（`r3_01`、`r4_03`） | **`E0343`** | “约束别名 `EH`（展开为 `Eq + Hash`）仅允许用于泛型约束位 `<T: EH>`，禁止直接用作值类型”；优先由 `walkTypes` / `member_access` 拦截，避免下游级联 `E0348`/`E0339` |
| **特征对象位置**（`dyn` / `mut dyn` / `heap dyn` / `gc dyn`，含单成员约束别名） | `fn f(x: dyn EH)`、`fn g(own x: heap dyn EH)`、`fn h(x: dyn E)`（`r3_02`、`r4_04`） | **`E0343`** | “约束别名 `EH` 不能用于 `dyn` 特征对象位置，Jenny 不支持多 trait 对象组合；请直接写单个 trait 名或改用泛型 `<T: EH>`”。一律禁止（含单成员别名 `type E = Eq`），确保“约束别名只在约束位有效”无例外 |
| **作为 `impl` 的 trait 目标**（含单成员约束别名） | `impl EH for S { ... }`、`impl E for S { ... }`（`r3_03`、`r4_04`） | **`E0511`** | 沿用 `next/08` `E0511` 现行条款“impl 目标解析到非 trait 声明”：“`EH` 是约束别名（展开为 `Eq + Hash`）而非 trait，不能被 `impl`；请分别实现 `impl Eq for S` 与 `impl Hash for S`”。并在 `walkTypes` 对 `ImplDecl.target`（当 `forType !== null`）跳过 `E0343`，避免同处双报（见待裁定 #5） |
| **作为固有 `impl` 目标或 trait `impl` 的 `for` 目标** | `impl EH { ... }`、`impl MyTr for EH { ... }`（`r3_04`） | **`E0343`** | 与 `next/01 §1.5 IT-1(f)`“类型集别名照旧报 `E0343`”完全对齐 |
| **委托目标**（`delegate`，vNext） | `delegate EH to self.f` | **`E0343`** | `delegate` 仅接受单个 trait 名，不接受约束别名 |
| **编译期类型查询算符**（`sizeof` / `alignof` / `typeid`） | `sizeof<EH>()`、`alignof<EH>()`、`typeid<EH>()`（`r3_05`） | **`E0343`** | `walkTypes` 拦截报 `E0343`，`check.ts:581` 经 `!errReportedAt` 抑制 `E0340` 级联（与现状 `c02` 对 `sizeof<Int>()` 的行为完全一致） |

> **附带说明（与 `c02` / `c07` 对照）**：
> - 对 `impl Int for S {}`（类型集别名作 trait 目标），现状 `c02` 报 `E0343`；若待裁定 #5 采纳统一方案（`impl <非trait> for S` 一律报 `E0511`、不叠报 `E0343`），建议 `impl Int for S` 同步归口 `E0511`，或统一归 `E0343`（两种选项均已列在 §9 #5）。
> - `c07` 实测检出裸 trait 名直接写在值位（`fn bad(x: Eq)`）现状漏报；若实施时一并补拦（同报 `E0343`），可一举消除裸 trait 与单成员约束别名行为不一致的问题（见 §9 #10）。

---

### 4.4 规则 4：单成员约束别名（`type E = Eq`）与 `D220` 的关系

这是本提案与台账 `D220` 的直接交汇点。两种可选方案及其对 `D220` 的影响如下：

- **选项 4A（推荐）：允许单成员约束别名**
  - **规则**：`type E = Eq`、`type Key = EH` 合法，分类为 `BoundAlias`，在约束位展开为 `{Eq}` / `{Eq, Hash}`；在值位、`dyn`、`impl`、类型查询位按 §4.3 报 `E0343` / `E0511`（堵住实测 `r4_03`/`r4_04` 的零诊断漏洞）。
  - **优点**：
    1. **与 `TypeSetAlias` 完全对称**：现行 `type MyInt = SignedInt` 是合法的单成员类型集别名（`decl_index.ts:366-374`）；
    2. **演进平滑性与代数封闭性**：库作者将 `pub type Key = Eq` 后续演进为 `pub type Key = Eq + Hash`（或反过来删去一项）时，不会因成员数从 2 变为 1 突然变成语法/语义错误；
    3. **支持门面重命名与带参泛型 trait 缩写**：如 `pub type Cmp = std.cmp.Ord`、`pub type FromI64 = From<i64>`、`pub type Key = EH`。
  - **对 `D220` 的影响**：**`D220` 不必单独提前做“声明处禁止”的临时修复**，直接并入 P-32 实施切片关闭——`a02_trait_alias_single`（同 `r4_01`）由“声明不报、调用报神秘 `E0515`”转为合法通过并可执行；同时 `r4_03`/`r4_04` 的非法误用全部精确报 `E0343`/`E0511`。
- **选项 4B（备选）：禁止单成员约束别名**
  - **规则**：要求约束别名右侧必须含 `+`（至少 2 项）；`type E = Eq` 与 `type Key = EH` 在 `type` 声明处报 `E0343`（提示直接使用 trait 名 `Eq` 或写 `+` 组合）。
  - **优点**：降低用户把 `type E = Eq` 误以为 trait 重命名并尝试 `impl E for S` / `dyn E` 的概率。
  - **缺点**：破坏与 `type MyInt = SignedInt` 的对称性；无法写 `type Key = EH` 做门面转别名；删减一项约束会导致原本合法的别名失效。
  - **对 `D220` 的影响**：`D220` 成为独立于 P-32 的小修，可先于 P-32 单独落地（声明处报 `E0343`）。

**推荐**：选 **4A**（放入 §9 待裁定项 #3）。

---

### 4.5 规则 5：带类型形参的约束别名（`type CmpWith<T> = ...`）

- **规则（推荐 5A）**：**本版不支持带类型形参的约束别名**。
  - 凡分类为 `BoundAlias` 的 `type` 声明，若声明了 `typeParams.length > 0`（如 `type Bad<T> = Eq + Hash` 或 `type Bad<T> = Tag<T>`），在声明处报 **`E0343`**（文案：“约束别名 `type Bad` 不允许带泛型形参”），与现行 `ctfe.ts:694` 对类型集别名 `type BadSet<T> = i32 | i64` 报 `E0343` 完全一致（探针 `r5_01`）。
  - **区分**：**普通泛型值类型别名**（`ValueTypeAlias`）的类型形参**可以**使用无参约束别名作为约束，例如 `type Pair<T: EH> = (T, T)` 合法，实例化 `Pair<i64>` 通过、`Pair<f64>` 报 `E0515`（探针 `r5_02`、`r5_03`）。
- **理由**：带类型形参的约束别名会引入别名形参实参校验、形参约束传递与高阶递归无限展开检测（`type A<T> = A<Vec<T>> + Eq`），而现行 Jenny 代码与标准库尚无泛型 trait 组合别名的实际需求；保持与 `TypeSetAlias` 禁形参口径一致最符合“低心智负担”取舍。
- 备选方案 5B（支持非递归、无约束类型形参的简单代入）列入 §9 待裁定项 #4。

---

### 4.6 规则 6：空集（`E0515`）

沿用 `P-17 v9` 与现行 `bounds.ts:457-463` 规则：

1. **别名声明处空集**：若 `BoundAlias` 展开后 `candSet !== null` 且经类型集求交与 trait 逐候选过滤后 `candSet.size === 0`（如 `type Empty1 = SignedInt + UnsignedInt`、`type Empty2 = Float + Eq`），在 **`type` 声明处直接报 `E0515_TRAIT_BOUND_UNSATISFIED`**（文案点名别名及造成空集的约束项；探针 `r6_01`）。
   - 若某泛型形参使用了声明处已为空集的别名，使用处不再重复级联 `E0515`。
2. **泛型使用处空集**：若别名本身非空（如 `type SE = SignedInt + Eq`），在泛型形参约束位与其他约束叠加后交集为空（如 `fn impossible<T: SE + UnsignedInt>`），在**泛型形参声明处报 `E0515_TRAIT_BOUND_UNSATISFIED`**（探针 `r6_02`）。
3. **非空过滤正例**：`type OrdNum = Numeric + Ord` 过滤掉不满足 `Ord` 的 `f32`/`f64` 后保留 8 个定宽整数，非空合法；对 `<T: OrdNum>` 传入 `i64`/`u8` 通过并执行，传入 `f64` 在调用处报 `E0515`（探针 `r6_03`、`r6_04`）。

（空集“声明处即报 vs 延迟到使用处报”列为 §9 待裁定项 #6，推荐声明处即报。）

---

### 4.7 规则 7：模块、可见性与跨模块同名异源

1. **三级可见性**：与 `struct` / `trait` / `TypeSetAlias` 完全一致（[`surface/02`](../surface/02_modules_and_blueprint.md) §1、§4）：
   - 无修饰符：模块内私有，严禁写入 `.jni`；跨模块导入报 **`E0504_UNEXPORTED_MODULE`**（探针 `r7_03` 已实测现状即报此码）；
   - `pkg`：包内跨模块可见，包外不可导入（`E0504`）；
   - `pub`：包外公开导出，配对模块必须声明在 `.jni` 中（否则报 `E0115`）。
2. **导出、导入与重导出**：
   - 支持成员导入 `import case.a.{Key}`、模块限定 `a.Key`、完整导入路径限定 `case.a.Key`、门面重导出 `pub import sub.{Key}`（探针 `r7_01`）；
   - 命名空间归属 `type` 类（`surface/02 §7` 第 2、3 条），同层重名报 `E0317`，内层值绑定遮蔽报 `E0316`，末段同名两模块只写末段报 `E0350`。
3. **跨模块同名异源（声明身份键铁律）**：
   - 遵循 [`lessons.md`](../../../rules/lessons.md) 第 13 条与 [`surface/02`](../surface/02_modules_and_blueprint.md) §4.3：所有 `BoundAlias` 及其展开出的 trait、类型集成员**一律以声明身份键 `<pkg_id>::<mod_path>:<名>`（内建为 `<builtin>`）索引**，禁止按末段裸名 `lastSeg` 合并或查表；
   - 模块 `a` 的 `pub type B = Foo + Eq` 与模块 `b` 的 `pub type B = Foo + Eq` 展开为互异集合 `{a:Foo, builtin:Eq}` 与 `{b:Foo, builtin:Eq}`：只实现 `a.Foo` 的 `S` 传入 `<T: b.B>` 必报 `E0515`（探针 `r7_02`）；`<T: a.B + b.B>` 保留两份不同的 `Foo` 约束，不误去重。
4. **公开约束别名引用私有成员（可见性守卫）**：
   - 若 `pub type Leak = PrivTr + Eq`（或 `pkg type`）引用了可见性严格低于自身的 trait、类型集别名或约束别名（如模块私有 `PrivTr`）：
     - 在配对模块中，`.jni` 蓝图本身看不到 `.jn` 的私有 `PrivTr`，`resolver` 在 `.jni` 即报 `E0347`（`r7_04`）；
     - 在无 `.jni` 的单文件或同包 `pkg`/`pub` 越级引用场景（`r7_04b`），**推荐（选项 7A）**：约束别名的每个成员可见性不得窄于别名自身（`pub` 别名成员须为 `pub` 或内建，`pkg` 别名成员须为 `pub`/`pkg` 或内建），违者在别名声明处报 **`E0504_UNEXPORTED_MODULE`**（避免导出一个外部调用方永远无法满足的“不可实现约束”；列入 §9 待裁定项 #7）。

---

### 4.8 规则 8：配对 `.jni` / `.jn` 一致性（口径同 `D211`）

遵循 [`surface/02`](../surface/02_modules_and_blueprint.md) §1（`D199`、`D211`）的既有原则，对比两种比较口径（列入 §9 待裁定项 #8）：

- **选项 8A（推荐）：按展开后的规范约束集合比较**
  1. **重述约束别名本身**：`.jn` 可以省略 `.jni` 已声明的 `pub`/`pkg` 约束别名；若重述，则分别展开 `.jni` 与 `.jn` 右侧引用的其他别名（不展开自身，与 `blueprint_signature.ts:464` `selfSeen` 一致），归一化为规范集合 `(candSet, traitSet)`（含 `Ord ⇒ Eq` 闭包、按声明身份键去重排序）后比较：
     - `.jni` 写 `pub type EH = Eq + Hash`，`.jn` 写 `type EH = Hash + Eq`（顺序不同）或 `type EH = E + Hash`（展开相同）→ **一致，零诊断**（`r8_01`）；
     - `.jn` 写 `type EH = Eq + Ord`（展开集合不同）或两侧导入同名异源 trait → 报 **`E0114_BLUEPRINT_SIGNATURE_MISMATCH`**（`r8_02`）；
     - 可见性与声明属性沿用现行规则（`.jn` 可省略，写了须一致且不可新增声明属性）。
  2. **签名中的约束位**（函数、方法、结构体、枚举、`impl`、`trait` 关联类型）：`tpKey` 与 `AssocTypeDecl` 比较同样按**展开后的规范约束集合**比较——`.jni` 写 `pub fn check<T: EH>`、`.jn` 写 `pub fn check<T: Eq + Hash>`（或反过来）算**一致**（`r8_01`）；展开集合不等（如 `.jn` 漏了 `Hash`）报 **`E0114`**（`r8_03`）。
  3. **未在蓝图声明的 `pub` 别名**：配对模块中 `.jn` 出现 `.jni` 未声明的 `pub type EH = Eq + Hash`，报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**（`r8_04`）。
  4. **合并方向**：以 `.jni` 为准（同 `D211`）。
- **选项 8B（备选）：按表面写法比较**
  - 要求 `.jn` 重述别名和函数签名时写出相同的别名名与成员列表（忽略顺序或完全逐项一致）。
  - 缺点：与 `surface/02 §1` 已拍板的普通类型别名（`D199` 展开后按类型身份比较）及类型集别名（`D211` 展开其余别名后按集合比较）口径不一致。

**推荐**：选 **8A**。

---

### 4.9 规则 9：诊断显示

对比三种显示策略（列入 §9 待裁定项 #9）：

- **选项 9A（推荐）：两者都显示（主指缺失/违例的具体约束 + 溯源来源别名）**
  - 实例化点不满足（`E0515`，探针 `r9_01`）：
    > 泛型调用 `put` 的实参类型 `OnlyEq` 不满足形参 `T` 的约束 `Hash`（来自约束别名 `Key = Eq + Hash`）
  - 泛型定义处调用未约束方法/算符（`E0339`，探针 `r9_02`）：
    > 类型形参 `T` 的约束 `EH`（展开为 `Eq + Hash`）未包含 `Ord`，不支持有序比较运算符 `<`
  - 空集（`E0515`，探针 `r6_01`/`r6_02`）：
    > 约束别名 `Empty2`（展开为 `Float + Eq`）的候选类型集与 Trait 约束交集为空
  - 禁止位置（`E0343` / `E0511`，探针 `r3_01`～`r3_05`）：
    > `EH` 是约束别名（展开为 `Eq + Hash`）而非 trait，不能被 `impl`；请分别编写 `impl Eq for S` 与 `impl Hash for S`
  - **优势**：兼顾人类阅读与 AI Heal@1——既直接指出具体缺哪个 trait / 为什么错（避免 `D220` 式的黑盒报错），又给出签名上实际写出的别名名方便定位。
  - **实现代价**：极低——`extractBounds` / `computeCandidateSet` 在展开每个约束时附带一个可选来源映射 `Map<traitKey, aliasDisplay>`（约十余行代码），无来源时退化为现行文案，不改动已有测试的报错文案。
- **选项 9B**：仅显示展开后的具体约束（如“不满足 `T: Hash`”，不提 `Key`）。读者看到函数签名是 `<T: Key>` 时难以追溯 `Hash` 来源。
- **选项 9C**：仅显示别名名（如“不满足 `T: Key`”）。当 `Key` 含 3～4 个约束且只缺其一时，用户和 AI 必须翻定义逐个排查。

**推荐**：选 **9A**。

---

### 4.10 L0 安全公理与推演评估

按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 1 步评估：

1. **不新增类型构造器或存储域**：约束别名不是类型构造器、不产生新值类型、不进入运行期类型系统，故无需提交 SOP §3 的“四张正交微矩阵”。
2. **L0 公理不变性论证（展开等价定理）**：
   - 设程序 $P$ 包含约束别名集合 $\mathcal{A}$（经 `E0342` 检验无环，故展开有限终止），将 $P$ 中所有合法约束位置（§4.1 表 1～8）的约束别名替换为展开后的 `(candSet, traitSet)` 得到等价程序 $P'$；
   - 由规则 3，任何非约束位置的别名均被静态拒绝，故通过前端与 `decl_check` 的程序 $P$ 在展开后**与不含约束别名的合法程序 $P'$ 具有完全相同的核心类型环境、所有权特征绑定（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）、方法/算符分派集合、效果摘要（`boundCalls`/`setCalls`）与后端字典传递参数**；
   - 因此，凡已在 `next/01` 推演（[01 号推演](../tests/01_traits_dry_run.md)）、`P-17` 推演与 `core/00`–`core/04` 证立的 L0 安全公理（A1–A16），在 $P$ 上直接由 $P'$ 继承成立，无新增安全漏洞面。
3. **唯一需严守的工程健全性边界**：所有消费 `TypeParam.bounds` 的编译器子系统**必须无遗漏地消费同一套展开结果**——特别是 `verify/borrow_cfg/build.ts`（所有权复制/移交放行）、`verify/predicates.ts`（特征谓词）、`verify/effect_inferencer.ts`（`boundCalls`/`setCalls`）与 `backend/js/gen.ts`（`allowedMethods` 与 `getTypeParamCandidates`）。若任一子系统漏展开，将造成检查器与所有权/后端视图分裂；§6 触点清单已将上述全部位置逐一列全。

---

## 5. 正反例表（现状实测 vs 落地后）

> 全部 52 个探针存放在 [`docs/tests/2026-11-19_p32_trait_alias_probes/cases/`](../../../tests/2026-11-19_p32_trait_alias_probes/cases/)，现状列均为基线 `678b1b3b` 上 [`run_probes.mjs`](../../../tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs) 的**实测结果**（[`results_current.txt`](../../../tests/2026-11-19_p32_trait_alias_probes/results_current.txt)）；全部正例均采用 `mode: run` 风格，在 `fn good() -> i64` 中使用 `assert(...)` 断言真实计算值并返回非零值。

### 5.1 语法与混写

| 规则 / 场景 | 探针 | 性质 | 现状（检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :--- | :--- | :-: | :--- | :--- |
| 基本 `+` 约束别名 `type EH = Eq + Hash` | `s01_plus_basic` | 正例 | 拒 `E0105`（`+`） / 跳过 | 接受 / 通过（`assert` 成立，返 `1`） |
| 混写 `i32 \| i64 + Hash` | `s02_mix_pipe_plus` | 反例 | 拒 `E0105`（泛化“期望表达式”） / — | 拒 `E0105`（针对性提示禁混写与拆分写法） / — |
| 反向混写 `Hash + i32 \| i64` | `s03_mix_plus_pipe` | 反例 | 拒 `E0105` / — | 拒 `E0105`（针对性提示禁混写） / — |
| `+` 左侧非 `TypePath`（`[2]i64 + Eq`） | `s04_non_path_plus` | 反例 | 拒 `E0105` / — | 拒 `E0105`（提示 `+` 项须为具名约束） / — |
| 对照：内联 `<T: Eq + Hash>` | `c01_ctrl_inline_plus` | 对照 | **接受 / 通过（`good` pass）** | 不变（接受 / 通过） |

### 5.2 规则 1（展开）与规则 2（成员）

| 规则 / 场景 | 探针 | 性质 | 现状（检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :--- | :--- | :-: | :--- | :--- |
| 规则 1：6 类泛型形参位（fn/struct/enum/impl/trait/泛型值别名） | `r1_01_all_positions` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（`assert` 成立，返 `42`） |
| 规则 1：trait 关联类型约束 `type Key: EH` | `r1_02_assoc_type_bound` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（返 `1`） |
| 规则 1：trait 关联类型绑定不满足 `EH`（`type Key = f64`） | `r1_03_assoc_type_bound_neg` | 反例 | 拒 `E0105` / — | 拒 `E0515`（注：须同步补齐 `c03` 关联类型约束校验） / — |
| 规则 1：嵌套展开与幂等去重（`EH` → `EHO` → `Dup`） | `r1_04_nested_alias` | 正例 | 拒 `E0105`（3 处） / 跳过 | 接受 / 通过（`0 / -1 / 1` 全过，返 `1`） |
| 规则 1：直接循环 `type A = A + Eq` | `r1_05_cycle_direct` | 反例 | 拒 `E0105` / — | 拒 `E0342` / — |
| 规则 1：间接互循环 `A = B + Eq; B = A + Hash` | `r1_06_cycle_mutual` | 反例 | 拒 `E0105`（2 处） / — | 拒 `E0342` / — |
| 规则 1：约束别名进 `\|` 并集（`EH \| i64`） | `r1_07_bound_in_union` | 反例 | 拒 `E0105` / — | 拒 `E0343` / — |
| 规则 2：用户 trait + 内建协议 trait（`Measurable + Eq + Hash`） | `r2_01_user_and_builtin_traits` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（`score == 10`） |
| 规则 2：内建标记 trait `TrivialCopy + Eq`（放行隐式复制） | `r2_02_marker_traits` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（`borrow_cfg` 放行，返 `1`） |
| 规则 2：标记 trait 不满足（`String` 进 `TrivialCopy + Eq`） | `r2_03_marker_trait_neg` | 反例 | 拒 `E0105` / — | 拒 `E0515` / — |
| 规则 2：类型集别名 + trait（`Int + Hash`） | `r2_04_typeset_plus_trait` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（`i64`/`u8` 均过，返 `1`） |
| 规则 2：已绑定实参泛型 trait（`Tag<i64> + Eq`） | `r2_05_generic_trait_bound` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（返 `7`；依赖补齐 `c04` 泛型 trait `sigCompat`） |
| 规则 2：具体值类型进 `+`（`i64 + Eq`、`S + Hash`） | `r2_06_concrete_in_plus` | 反例 | 拒 `E0105`（2 处） / — | 拒 `E0343` / — |
| 规则 2：裸泛型 trait 缺实参（`Tag + Eq`） | `r2_07_bare_generic_trait` | 反例 | 拒 `E0105` / — | 拒 `E0346` / — |
| 对照：内联 `TrivialCopy + Eq` / `Int + Hash` | `c05` / `c06` | 对照 | **接受 / 通过** | 不变（接受 / 通过） |
| 对照：现行关联类型约束 `c03` / 泛型 trait `c04` | `c03` / `c04` | 对照 | `c03` **0 诊断**（未检）；`c04` 报 `E0511` | 见 §7 与待裁定 #10 |

### 5.3 规则 3（禁止位置）、规则 4（单成员与 `D220`）、规则 5（带形参）、规则 6（空集）

| 规则 / 场景 | 探针 | 性质 | 现状（检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :--- | :--- | :-: | :--- | :--- |
| 规则 3：值类型位置（字段、形参、返回、`Vec<EH>`） | `r3_01_value_positions` | 反例 | 拒 `E0105` / — | 拒 `E0343`（逐处报出） / — |
| 规则 3：`dyn EH` / `mut dyn EH` / `heap dyn EH` | `r3_02_dyn_position` | 反例 | 拒 `E0105` / — | 拒 `E0343`（3 处） / — |
| 规则 3：`impl EH for S`（别名不可被实现） | `r3_03_impl_alias_for_struct` | 反例 | 拒 `E0105` / — | 拒 `E0511`（不叠报 `E0343`；见待裁定 #5） / — |
| 规则 3：`impl EH` 与 `impl MyTr for EH` | `r3_04_impl_for_alias` | 反例 | 拒 `E0105` / — | 拒 `E0343`（2 处） / — |
| 规则 3：`sizeof<EH>()` / `alignof<EH>()` / `typeid<EH>()` | `r3_05_type_queries` | 反例 | 拒 `E0105` / — | 拒 `E0343`（3 处，不级联 `E0340`） / — |
| 对照：现行 `Int` 禁止位置 / 裸 `Eq` 值位 | `c02` / `c07` | 对照 | `c02` 5 处 `E0343`；`c07` 仅 `sizeof` 报 `E0340` | `c02` 中 `impl Int for S` 随 #5 对齐；`c07` `x: Eq` 随 #10 补拦 |
| 规则 4（4A）：单成员 `type E = Eq` 正例（`D220` 同形） | `r4_01_single_trait_pos` | 正例 | 声明 0 诊断、调用报 **`E0515`**（6 条） / 跳过 | 4A：接受 / 通过（返 `1`）；4B：声明报 `E0343` / — |
| 规则 4（4A）：单成员 `type Key = EH` 链正例 | `r4_02_single_alias_chain` | 正例 | 拒 `E0105` / 跳过 | 4A：接受 / 通过（返 `1`）；4B：`Key` 声明报 `E0343` / — |
| 规则 4：单成员 `type E = Eq` 用在值位 | `r4_03_single_trait_value_neg` | 反例 | **0 诊断（漏放！）** / — | 4A：使用位报 `E0343`；4B：声明位报 `E0343` / — |
| 规则 4：单成员 `type E = Eq` 用在 `dyn E` 与 `impl E for S` | `r4_04_single_trait_dyn_impl_neg` | 反例 | **0 诊断（漏放！）** / — | 4A：`dyn E` 报 `E0343`、`impl E for S` 报 `E0511` / — |
| 规则 5（5A）：约束别名带类型形参（`BadPlus<T>`、`BadSingle<T>`） | `r5_01_generic_bound_alias_neg` | 反例 | 拒 `E0105`（仅 `BadPlus`；`BadSingle` 漏放） / — | 拒 `E0343`（两处均报） / — |
| 规则 5 对照：泛型值别名形参受 `EH` 约束（`Pair<i64>`） | `r5_02_generic_value_alias_with_bound_pos` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（返 `1`） |
| 规则 5 对照：泛型值别名实参不满足 `EH`（`Pair<f64>`） | `r5_03_generic_value_alias_unsat_neg` | 反例 | 拒 `E0105` / — | 拒 `E0515` / — |
| 规则 6：声明处空集（`SignedInt + UnsignedInt`、`Float + Eq`） | `r6_01_empty_at_decl` | 反例 | 拒 `E0105`（2 处） / — | 拒 `E0515`（声明处 2 处） / — |
| 规则 6：非空别名叠加后使用处空集（`SE + UnsignedInt`） | `r6_02_empty_at_use` | 反例 | 拒 `E0105` / — | 拒 `E0515`（泛型形参处） / — |
| 规则 6：过滤后非空（`Numeric + Ord` 传入整数） | `r6_03_nonempty_filtered_pos` | 正例 | 拒 `E0105` / 跳过 | 接受 / 通过（`max2(3, 7) == 7`） |
| 规则 6：过滤后被剔除类型（`Numeric + Ord` 传入 `f64`） | `r6_04_filtered_out_neg` | 反例 | 拒 `E0105` / — | 拒 `E0515` / — |

### 5.4 规则 7（模块与可见性）、规则 8（配对）、规则 9（诊断显示）

| 规则 / 场景 | 探针 | 性质 | 现状（检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :--- | :--- | :-: | :--- | :--- |
| 规则 7：跨模块导出、成员导入 `Key` 与模块限定 `a.Key` | `r7_01_export_import` | 正例 | 检 `case.jn` 报 `E0515`（12 条，依赖 `a.jni` 截断）；检 `a.jni` 报 `E0105` / 跳过 | 接受 / 通过（`21 + 21 == 42`） |
| 规则 7：跨模块同名异源 `a.B` vs `b.B` | `r7_02_same_name_diff_origin` | 反例 | 检 `case.jn` 报 `E0515`（截断导致）；检 `a.jni`/`b.jni` 报 `E0105` / — | 拒 `E0515`（按 `declKey` 区分 `b.Foo` 未实现） / — |
| 规则 7：导入另一模块私有约束别名 `Secret` | `r7_03_private_import` | 反例 | 拒 `E0504_UNEXPORTED_MODULE` / — | 拒 `E0504_UNEXPORTED_MODULE` / — |
| 规则 7：`pub` 别名引用私有 trait（配对 `.jni` / 单文件） | `r7_04` / `r7_04b` | 反例 | `r7_04/a.jni` 报 `E0105`、`case.jn` 0 诊断；`r7_04b` 报 `E0105` / — | `r7_04/a.jni` 报 `E0347`；`r7_04b` 按 7A 报 `E0504` / — |
| 规则 8（8A）：配对重述顺序不同 + 函数签名别名/展开形混写 | `r8_01_paired_equiv` | 正例 | 拒 `E0105`（`.jni` 与 `.jn` 各 1） / 跳过 | 接受（0 诊断） / 通过（返 `1`） |
| 规则 8：配对重述约束别名展开集合不同（`Eq+Ord` vs `Eq+Hash`） | `r8_02_paired_alias_diff` | 反例 | 拒 `E0105`（2 处） / — | 拒 `E0114` / — |
| 规则 8：配对函数签名一侧 `EH` 一侧仅 `Eq` | `r8_03_paired_fn_bound_diff` | 反例 | 拒 `E0105`（`.jni`） / — | 拒 `E0114` / — |
| 规则 8：`.jn` 写未在 `.jni` 声明的 `pub type EH = Eq + Hash` | `r8_04_paired_pub_missing_jni` | 反例 | 拒 `E0105` / — | 拒 `E0115` / — |
| 规则 9（9A）：`OnlyEq` 缺 `Hash` 进 `<T: Key>` | `r9_01_diag_missing_one` | 反例 | 拒 `E0105` / — | 拒 `E0515`（同时指明缺 `Hash` 且来自 `Key = Eq + Hash`） / — |
| 规则 9（9A）：`<T: EH>` 泛型体内误用 `<` | `r9_02_diag_def_site_missing_method` | 反例 | 拒 `E0105` / — | 拒 `E0339`（指明约束 `EH = Eq + Hash` 不含 `Ord`） / — |

---

## 6. 落地触点清单

按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 3 步“先真值源 → 再 sync → 再编译器 → 最后语料与文案”列出全部触点：

### 6.1 规范卷

| 文件 | 修改位置与内容 |
| :--- | :--- |
| [`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) | 1. 附录 A 第 576 行 `TypeAliasDecl` 产生式改写为 `... "=" , ( TypeUnionBound \| TraitBounds \| TypeExpr )` 并更新注释；<br>2. §2.4 第 241 行 `type` 条款补齐 `BoundAlias` 分类、禁止 `\|` 与 `+` 混写、单成员规则与禁泛型形参 |
| [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) | 1. §1.1 或 §3.3 新增“Trait 约束别名（`BoundAlias`）”子款，完整写入规则 1～7、9；<br>2. §1.5 IT-1(f) 补注约束别名作 `impl` 目标同报 `E0343` |
| [`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) | §1 第 23、26 行补注约束别名在签名约束位与配对重述中均按展开后的规范约束集合比较（`E0114` / `E0115`） |
| [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) | 扩充 `E0343`（增约束别名误用为值类型/`dyn`/禁止位与带形参）、`E0511`（增 `impl <约束别名> for S`）、`E0515`（增约束别名声明处空集与展开后不满足）的“判定”列说明；不新增码号 |

### 6.2 真值源与生成物（不手改，命令生成）

| 命令（`cd compiler`） | 重新生成的产物 |
| :--- | :--- |
| `node src/jenny.ts grammar-sync`（校验 `grammar-check`） | `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts` |
| `node src/jenny.ts diag-sync`（校验 `diag-check`） | `compiler/src/diagnostics/registry.gen.ts` |

### 6.3 编译器源码

| 阶段 / 文件 | 改动明细 |
| :--- | :--- |
| `compiler/src/frontend/surface_ast.ts` & `compiler/src/core/ast.ts` | `TypeAliasDecl` 增加 `readonly boundTargets?: readonly TypeName[] | null;` |
| `compiler/src/syntax/core_decl/index.ts` | `parseTypeAliasDecl`：首项 `parseTypeExpr(true)` 后按 `\|` / `+` 分流；检测并报针对性 `E0105`（混写 `\|`+`+`、非 `TypeName` 接 `+`）并错误恢复 |
| `compiler/src/frontend/ast_printer.ts` | `TypeAliasDecl` 打印 `boundTargets.join(" + ")`，确保 `E8` 往返恒等 |
| `compiler/src/resolve/resolver.ts` | `walkTop` 的 `TypeAliasDecl` 分支同步遍历 `d.boundTargets`（确保每个 `TypeName` 均经 `checkTypeName` 盖上 `declKey` / `declSegs`，守 `TypeKeyCoverageError` 防线 FC-5） |
| `compiler/src/frontend/blueprint_signature.ts` | 1. 抽取统一辅助函数 `expandConstraintSet(bounds, unionBounds, aliases, selfSeen)`，递归展开约束别名与类型集别名（含 `Ord ⇒ Eq`）；<br>2. 更新 `tpKey`、`AssocTypeDecl` 比较与 `typeAliasDiffs`（支持 `boundTargets` 与单成员 `BoundAlias` 按展开集合比较） |
| `compiler/src/verify/decl_check/decl_index.ts` | 新增 `boundAliases: Map<string, ResolvedBoundAlias>`（含 `{ cands: readonly TypeExpr[] \| null, traits: readonly ResolvedTraitBound[], display: string }`）；将 `resolveTypeSet` 升级为统一递归三分类 `ValueTypeAlias` / `TypeSetAlias` / `BoundAlias`，保留 `declKey` 与 `segArgs` |
| `compiler/src/verify/decl_check/ctfe.ts` | `checkAliasCycles`：将 `d.boundTargets` 纳入依赖收集（报 `E0342`）；对 `BoundAlias` 校验：① 禁 `typeParams`（`E0343`）、② 成员合法性（禁具体值类型 `E0343`、禁裸泛型 trait `E0346`、禁 `\|` 内含 `BoundAlias`/trait `E0343`）、③ 可见性守卫（`E0504`，若选 7A）、④ 声明处空集（`E0515`，若选 6A） |
| `compiler/src/verify/decl_check/bounds.ts` | 1. `extractBounds` 展开 `boundAliases`（含记录来源别名映射供诊断显示）；<br>2. `computeCandidateSet` 合并来自 `boundAliases` 的 `cands` 与 `traits`（交集过滤，避免对已为空集的别名重复报 `E0515`）；<br>3. `walkTypes`：非约束位置遇 `boundAliases` 报 `E0343`（涵盖值位、`dyn`、`sizeof`/`alignof`/`typeid`、固有 `impl`、`for` 目标、`delegate`；`impl Alias for S` 的 `target` 交 `checkTraitImpl` 报 `E0511`）；泛型实例化处遍历展开后的完整约束并附带来源别名 |
| `compiler/src/verify/decl_check/decl_rules.ts` | 1. `checkTraitImpl`：若 `d.target` 命中 `boundAliases` 报 `E0511` 并给出拆写 `impl` 的修复建议；<br>2. `AssocTypeDecl`：展开 `mem.bounds` 中的约束别名并在 `checkTraitImpl` 核验 `AssocTypeBinding` 满足性（见 §7 说明） |
| `compiler/src/verify/decl_check/operators.ts` & `check.ts` | `instantiateSig`、`CallExpr`、`ConstructExpr` 统一调用同一约束展开辅助函数（不再手写 `(tp.bounds ?? []).filter(...)`），消除多处散落过滤逻辑，并输出带来源别名的 `E0515` 诊断 |
| `compiler/src/verify/decl_check/member_access.ts` | `checkFieldAccess` / 静态调用宿主处对 `boundAliases` 报 `E0343`（与 `typeSets` 同位）；`E0339` 泛型形参缺方法文案支持附注来源约束别名 |
| `compiler/src/verify/decl_check/codes.ts` | 更新 `E0343` / `E0511` / `E0515` 的 `FIX` 提示文案 |
| `compiler/src/verify/borrow_cfg/build.ts` | 收集模块与导入的 `TypeAliasDecl`，在构造 `typeParamBounds`（L1182）时展开约束别名，使 `TrivialCopy` / `SharedValue` 等标记 trait 生效 |
| `compiler/src/verify/predicates.ts` | `typeParams`（L82）消费展开后的约束集合，使 `trivialCopyType` / `sharedValueType` / `sendType` / `syncType` 识别经约束别名传入的标记 trait |
| `compiler/src/verify/effect_inferencer.ts` | 同步展开 `TypeAliasDecl` 中的 `boundAliases`（trait 与类型集两部分），保证泛型 `boundCalls` 与 `setCalls` 效果推导精确 |
| `compiler/src/backend/js/gen.ts` | 1. `classifyTypeAliases` 识别 `boundAliases`（含 `cands` 与 `traits`）；<br>2. `getTypeParamCandidates` 合并并按 `traits` 过滤候选集（对齐 `D193`）；<br>3. `allowedMethodsForTypeParam`（L1674）展开约束别名中的所有 trait 方法（含用户 trait 与 `Eq`/`Ord`/`Hash`），确保 `jrt` 见证分派 `allowedMethods` 完整无误 |

### 6.4 语料与测试

- `compiler/tests/parser/coverage_table.ts` 与 `compiler/tests/parser/run_tests.ts`：补 `TypeAliasDecl` `+` 形态的解析与往返恒等用例；
- `compiler/tests/spec_corpus/`：按 §5 正反例表新增 `E0515`、`E0343`、`E0342`、`E0511`、`E0105`、`E0114`、`E0115`、`E0504`、`E0339`、`E0346` 的 `mode: run` 正反例（含单文件、多模块包与配对目录用例），全部正例断言真实值，同步更新 `docs/design/specs/tests/regression_catalog.md` 基线；
- `compiler/tests/diagnostics/run_tests.ts`：补诊断显示文案断言（验证来源别名同时呈现）。

---

## 7. 实施拆分与排期依赖

### 7.1 切片拆分建议

本特性规则边界清晰、无运行期新结构，**建议合并为一个独立切片 `P32-1` 一次性同批落地**（规范 + 生成物 + 编译器 + 语料）：

- **第 0 步**：同步收口 `decl_check` 内 4 处分散的 `(tp.bounds ?? []).filter(...)`（`bounds.ts`、`operators.ts`、`check.ts` 2 处）到单一展开函数 `expandTypeParamConstraints`，避免补丁式分头修改；
- **第 1 步**：改 `next/00`、`next/01`、`surface/02`、`next/08`，跑 `grammar-sync`、`diag-sync`；
- **第 2 步**：落解析器、AST、打印器、`resolver`、`blueprint_signature`；
- **第 3 步**：落 `decl_check`、`borrow_cfg`、`predicates`、`effect_inferencer`、`backend/js/gen.ts`；
- **第 4 步**：将 §5 全部探针转入 `spec_corpus` 与 `tests/parser`，跑全量 `regress --full --with-cli` 与 `impact_scan`。

### 7.2 与 `P31-2`、`D220` 及现状顺带发现的依赖关系

| 相关项 | 冲突与依赖分析 | 排期建议 |
| :--- | :--- | :--- |
| **`P31-2`（内建蓝图消费与退役 `T11`）** | **无结构冲突**。唯一交汇点是内建超 trait `Ord: Eq` 的闭包展开与 `BASE_BUILTIN_INDEX`：P-31 落地后 `Ord: Eq` 关系从 `builtins_ast.gen.ts` 读取而非硬编码 `if (bn === "Ord") s.add("Eq")`。 | **推荐排在 `P31-2` 之后**（也可在 `P31-2` 之前落地，只需在 `P31-2` 替换超 trait 读取源时顺手更新同一处展开函数） |
| **`D220`（`type E = Eq`）** | 若用户拍板 **#3 取 4A（推荐）**：`D220` **并入 P-32 同批关闭**，无需先写禁止代码再删掉；若拍板 **#3 取 4B**：`D220` 独立先修，与 P-32 解耦。 | 等用户拍板 #3 后确定；4A 下随 `P32-1` 一次性关闭 |
| **`c03`（`AssocTypeDecl` 约束未检）与 `c04`（泛型 trait `sigCompat` 未代入形参）** | 均为基线已存在的检查器能力缺口，并非 P-32 引入。`c03` 修复量很小（`decl_rules.ts:239` 补 `satisfiesTrait` / `candSet` 校验约 15 行），建议**随 `P32-1` 一并补齐**以让规则 1 第 7 项完整可验；`c04` 涉及泛型 trait 全链路实例化（含 `impl` 匹配、字典与 `jrt`），建议**另登记台账单开切片**，`P32-1` 先在类型表示与解析展开层完整保留 `segArgs` 不丢实参（见 §9 待裁定项 #10）。 | `c03` 并入 `P32-1`；`c04` 另立台账 |

---

## 8. 回测反查（按 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

按回测清单 §2 从本提案触及的全部规范位置反查公理与套件：

| 改动规范位置 | 反查到的公理 | 必须回测的套件 |
| :--- | :--- | :--- |
| `next/00`（文法 `TypeAliasDecl`、§2.4） | 按改动的构造（`TypeAliasDecl`） | `E1`（`grammar-check`）、`E4`（C1 门禁）、`E5`（文法自检）、`E6`（词法）、`E8`（解析与往返）、`E12`（表面基线）、`E13`（`seed_10`）、`E14`（35 号语料） |
| `next/01` §1.1 / §1.4 / §1.5 / §3.3 / §4.1（约束展开、trait 校验、标记特征透传） | **A4**（视图来源）、**A12**（受限宿主与谓词封闭）、**A14**（效果推导与跨域边界，含 K5 J9、J14） | `E9`（语义单测）、`E14`（35 号语料）、`E16`（`E0511`/`E0515`/`E0342`/`E0343`/`E0339` 等语料）、`E25`（谓词/封闭）、`E29`（规则矩阵） |
| `surface/02` §1（配对签名与重述别名一致性） | — | `E4`、`E8`、`E12`、`E13`、`E16`（`E0114`/`E0115` 语料） |
| `next/08`（`E0343`/`E0511`/`E0515` 判定说明） | 按诊断归属（K0 §6） | `E2`（`diag-check`）、`E11`（诊断格式与快照）、`E16`（规范语料）、`E29` |
| 全量基础门禁（任何改动必跑） | — | `node compiler/tools/regress.ts --full --with-cli`（含 `E16x` 交叉校验与 `E19` `tsc` 零错误）、`impact_scan`（全仓预期新增拒绝为 `0` 或仅来自 `D220` 类非法 `type E = Eq` 误用） |

---

## 9. 待裁定项（一次列完）

| # | 事项 | 选项 | 建议与理由 |
| :-: | :--- | :--- | :--- |
| **1** | **约束别名语法形式**（§3.1、§3.2） | **1A**：扩充 `TypeAliasDecl`（`type EH = Eq + Hash`、`type IntHash = Int + Hash`）；<br>**1B**：新增专门语法 `trait EH = Eq + Hash` | **推荐 1A**。复用 `type` 零新关键字，与 `type Int = SignedInt \| UnsignedInt` 完全对称，自然承接 `Int + Hash`，且不会诱导用户误写 `impl EH for S` / `dyn EH`。 |
| **2** | **同一条 `type` 别名内能否混写 `\|` 与 `+`**（§3.3） | **2A**：禁止混写（`i32 \| i64 + Hash`、`Hash + i32 \| i64` 均报针对性 `E0105` 并提示拆两条别名）；<br>**2B**：允许 `A \| B + Tr`（约定 `\|` 紧于 `+`，与现行 `rd_parser.ts:972` 对 `<T: ...>` 一致），仍禁 `Tr + A \| B` | **推荐 2A**。消除优先级误读，迫使复杂类型集先具名再组合，代码更清晰；同时保持 `<T: A \| B + Tr>` 现行语料不受影响。 |
| **3** | **单成员约束别名 `type E = Eq` 与 `D220` 处置**（§4.4） | **3A（即 4A）**：合法，归类为单成员 `BoundAlias`；在值位/`dyn`/`impl` 报 `E0343`/`E0511`；`D220` 并入 P-32 关闭；<br>**3B（即 4B）**：禁止，要求约束别名至少 2 项 `+`，`type E = Eq` 声明处报 `E0343`；`D220` 独立先修 | **推荐 3A**。与现行单成员类型集别名 `type MyInt = SignedInt` 对称，保证重构增删约束平滑演进，支持门面转别名与带参泛型 trait 缩写。 |
| **4** | **带类型形参的约束别名 `type CmpWith<T> = ...`**（§4.5） | **4A（即 5A）**：本版不支持，声明处报 `E0343`（与类型集别名一致）；普通泛型值别名形参可受无参约束别名约束；<br>**4B（即 5B）**：允许带无约束类型形参并作非递归简单代入 | **推荐 4A**。避免引入高阶别名展开终止性证明与形参约束传导，与现行 `TypeSetAlias` 规则一致。 |
| **5** | **`impl EH for S` 诊断码与 `E0343` 复用**（§4.3） | **5A**：值位/`dyn`/类型查询/固有 `impl`/`for` 目标统一复用 **`E0343`**（不改全名、扩判定说明），`impl EH for S` 沿用 **`E0511`**（“impl 目标不是 trait”，同时将 `impl Int for S` 统一归口 `E0511`、不叠报 `E0343`）；<br>**5B**：包括 `impl EH for S` 在内全部统一报 `E0343`；<br>**5C**：为约束别名新开独立码 `E0353_BOUND_ALIAS_IN_VALUE_POSITION`（与 `E0343` 分开） | **推荐 5A**。不新增码号；`E0511` 在 `next/08` 已明文覆盖“impl 目标解析到非 trait 声明”，且在 `impl EH for S` 处给出“请分别实现各 trait”的修复建议更贴切。 |
| **6** | **空集报错时机**（§4.6） | **6A**：约束别名展开后即为空集时，在**`type` 声明处即报 `E0515`**（使用处不重复级联）；叠加后变空则在泛型使用处报 `E0515`；<br>**6B**：声明处不报，一律推迟到泛型形参使用处才报 `E0515` | **推荐 6A**。死别名（`Float + Eq`、`SignedInt + UnsignedInt`）在定义处立刻暴露，符合“定义处尽早报错”原则。 |
| **7** | **`pub` / `pkg` 约束别名引用更窄可见性成员**（§4.7） | **7A**：强制可见性一致——`pub` 约束别名成员须为 `pub` 或内建、`pkg` 须为 `pub`/`pkg` 或内建，违者在声明处报 `E0504`（配对 `.jni` 侧由 `resolver` 报 `E0347`）；<br>**7B**：不做声明处检查，仅靠配对 `.jni` 天然隔离（允许无 `.jni` 模块内 `pub type` 包装私有 trait 做“封闭/密封约束”） | **推荐 7A**。Jenny 不以“私有 trait 泄漏进公开签名”充当 sealed trait 机制，保持 `.jni` 蓝图与单文件模块语义一致。 |
| **8** | **配对 `.jni` / `.jn` 一致性比较口径**（§4.8） | **8A**：按**展开后的规范约束集合**比较（忽略顺序、允许一侧写别名一侧写展开形、含 `Ord ⇒ Eq` 闭包），不一致报 `E0114`；<br>**8B**：按表面写法比较 | **推荐 8A**。与 `surface/02 §1` 已拍板的普通别名（`D199`）和类型集别名（`D211`）口径完全一致。 |
| **9** | **诊断显示方式**（§4.9） | **9A**：**两者都显示**（主指缺失/违例的具体约束，并注明来源别名及展开形）；<br>**9B**：只显示展开后的具体约束；<br>**9C**：只显示别名名 | **推荐 9A**。人类与 AI Heal@1 排错成本最低，实现代价极小。 |
| **10** | **范围边界与现状顺带发现的处置**（§0、§1.2、§7.2） | **10A**：确认本提案**不扩到 `dyn A + B` 特征对象组合**（未来如有需求另立提案）；`c03`（`AssocTypeDecl` 约束校验）随 `P32-1` 一并补齐、`c07`（裸 trait 名值位误用）随 `P32-1` 顺带补报 `E0343`、`c04`（泛型 trait `sigCompat` 形参代入）另登记台账不阻塞 `P32-1`；<br>**10B**：`c03`/`c07` 也全部拆出另立台账，`P32-1` 只做纯约束别名 | **推荐 10A**。`c03`（约 15 行）与 `c07`（约 5 行）直接决定规则 1 第 7 项与规则 3/4 的正反例闭环质量，顺带收口收益高、风险低；`c04` 改动面大，应另案处理。 |

---

## 附录 A：现状探针目录与复现说明

- **目录**：[`docs/tests/2026-11-19_p32_trait_alias_probes/`](../../../tests/2026-11-19_p32_trait_alias_probes/README.md)
- **基线**：分支 `P32` 起点 `678b1b3b`（Node `v26.12.1`）
- **规模**：52 个探针（7 个对照组 `c01`～`c07` + 4 个语法探针 `s01`～`s04` + 41 个规则 1～9 正反例 `r1_01`～`r9_02`，含 4 个多模块包目录与 4 个配对 `.jni`/`.jn` 目录）
- **复现命令**（仓库根目录）：
  ```bash
  node docs/tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs
  ```
- **基线实测汇总**（[`results_current.txt`](../../../tests/2026-11-19_p32_trait_alias_probes/results_current.txt)）：`total=52, check_pass=7, jrt_run_pass=3`（7 个 `check_pass` 为 `c01`、`c03`、`c05`、`c06`、`r4_03`、`r4_04`、`r7_04/case.jn`，3 个 `jrt_run_pass` 为内联对照组 `c01`、`c05`、`c06`）。


---

## 附录 B：独立评审（`claude-acceptance`，2026-11-19）

对象：`v1`（提交 `be73e55b`）。评审时实测的编译器为 `7e3317df`，即 `P31-1` 终点，与 `P32` 起点 `678b1b3b` 的编译器相同。

### B.1 复测与核对

- `run_probes.mjs` 复跑：`total=52, check_pass=7, jrt_run_pass=3`，与附录 A 一致。
- 现状断言逐条复测，都属实：
  - `c03`：`trait Store { type Key: Eq }` 的 `impl` 把 `Key` 绑成 `f64`，零诊断；
  - `c04`：`impl Tag<i64> for Item` 误报 `E0511`；
  - `c07`：形参写 `x: Eq` 零诊断，只有 `sizeof<Eq>` 报 `E0340`；
  - `r4_01`：`type E = Eq` 用到约束里时报 6 条 `E0515`；
  - `r4_03` / `r4_04`：`type E = Eq` 用在值位、`dyn`、`impl` 都是零诊断；
  - `c02`：类型集别名的 5 处禁止位置都报 `E0343`；
  - `E0515-P6`：`<T: W<i64> | i64 + Tr>` 被接受。
- 另测出一处既有问题：被导入模块的 `.jni` 有语法错误时，`check` 导入方零诊断，`run` 才报解析错误（[评审探针](../../../tests/2026-11-19_p32_review_probes/) `d226_dep_jni_parse_error`）。`r7_01` / `r7_02` 里的“截断”就是它造成的。登记为台账 `D226`。
- 语义九条、正反例表、触点清单、回测反查齐全。正例都按 `mode: run` 写了断言，落地后可以直接收进语料。

### B.2 Major

**M1：顺带发现的既有缺陷要单独登记，修复不能绑在本提案的拍板上。**

- `c03`、`c04`、`c07` 以及 `r4_03` / `r4_04` 都是起点就有的问题，与约束别名无关：
  - `c03` 让违反关联类型约束的 `impl` 被接受；
  - `c07` 让裸 trait 名出现在值类型位置；
  - `c04` 误拒合法的泛型 trait `impl`。
- 提案只把它们写进 §7.2 和 #10，没有登记台账；#10A 还把 `c03` / `c07` 的修复并进 `P32-1`。如果 `P-32` 晚拍板或被否决，这几个问题就没有着落。
- 要求：
  - 验收线已按本附录登记 `D222`（`c03`）、`D223`（`c04`）、`D224`（`c07`），并把 `r4_03` / `r4_04` 补进 `D220`；
  - 提案 §7.2 和 #10 改为引用这些台账编号；
  - #10 改成两个独立问题：一是这些缺陷在哪里修，二是是否与 `P32-1` 同批。建议 `D222`、`D224` 先作为独立小单修掉，不等本提案。

**M2：`Ord ⇒ Eq` 不能在本提案里再写一份。**

- §4.1 的展开算法（“若 R 为内建 `Ord`，同步将 `Eq` 加入 `traitSet`”）和 §4.8 的配对比较（“含 `Ord ⇒ Eq` 闭包”）都自行实现了这条蕴含。
- `P31-2` 正在把它收到 `BASE_BUILTIN_INDEX.traitSupertraits` 一处（P-31 附录 C.3 #18）。本提案再写一份，就是第二份平行定义。
- 要求：
  - 展开与比较一律读 `P31-2` 提供的超 trait 关系，规则里写成“按内建超 trait 关系闭包（目前只有 `Ord: Eq`）”；
  - §7.2 的排期改为**必须排在 `P31-2` 之后**。两者都改 `bounds.ts` / `satisfiesTrait` / `extractBounds`，`P31-2` 正在实施，删掉“也可在 `P31-2` 之前”。

**M3：#7A 借用 `E0504`，而且只给别名单独加可见性规则，与现行口径不一致。**

- `E0504` 的判定是“导入未导出的内部模块”，不是“公开声明引用了可见性更窄的成员”。
- 普通 `pub fn` / `pub struct` 签名引用私有类型时，现行规范和编译器怎么处理，提案没有查明（next/08 没有对应的码）。只给约束别名加这条规则，会出现“别名比函数签名更严”的不对称。
- 要求：
  - 先查明普通公开签名引用私有类型的现行规则并写进提案；
  - 有现行规则，#7 与它对齐，复用同一个码；
  - 没有现行规则，#7 改推荐 7B（维持现状，依靠 `.jni` 天然隔离），“公开签名引用私有类型”另作一般性问题登记。不要为别名单开先例，也不要借用 `E0504`。

### B.3 Minor

1. **#2 与约束位置不对称。**
   - 提案在别名里禁止混写 `|` 与 `+`（2A），可 `<T: A | B + Tr>` 在约束位置是合法的（`E0515-P6`）。同一种组合，写在别名里报错，写在约束里通过，这本身就是一个误读来源。
   - 更深一层：next/00 的 `TypeParamConstraint = TypeUnionBound | TraitBounds` 不允许这种混写，解析器和语料却已经接受了。这是规范和实现不一致（B 级），验收线已登记为 `D225`，需要用户裁定。
   - 建议 #2 与 `D225` 一并裁定，结论是两处同一规则：都允许（2B，`|` 优先于 `+`），或者都禁止（同时修改约束位置和 `E0515-P6`）。
2. **#5 改动了现有行为。** 推荐把 `impl Int for S` 从 `E0343` 改成 `E0511`，这超出了约束别名的范围。要么只对约束别名用 `E0511`，类型集别名维持 `E0343`；要么列出受影响的既有语料和诊断快照。
3. **§4.1 的表述：** 正文说“仅以下 7 类语法位置”，表里有 8 行，请统一。
4. **§4.4 的对称论据要补实测：** 现行 `type MyInt = SignedInt`（单成员类型集别名）是否合法，请用探针实测一条再作为论据（提案引用的是 `decl_index.ts:366-374`）。
5. **§6.3 触点完整性：** `borrow_cfg`、`predicates`、`effect_inferencer`、`gen.ts` 必须消费同一个展开函数（§4.10 第 3 条已写）。请在 §7.1 第 0 步写明：做一个共享函数，并配一条测试，逐个子系统断言经约束别名传入的 `TrivialCopy` / `Hash` 都生效（`r2_02` 可作基础）。

### B.4 对待裁定项的意见

| # | 意见 |
| :-: | :--- |
| 1 | 同意 1A |
| 2 | 与 `D225` 一并裁定，两处同一规则（见 B.3 第 1 条）；倾向 2B 加修正 next/00 的约束文法，与现行实现和语料一致 |
| 3 | 同意 3A（单成员合法），`D220` 并入本提案关闭；前提是 B.3 第 4 条实测确认对称论据成立 |
| 4 | 同意 4A |
| 5 | 约束别名用 `E0511`、类型集别名维持 `E0343`；要统一就先列影响（B.3 第 2 条） |
| 6 | 同意 6A |
| 7 | 见 M3：除非有现行一般规则可以对齐，否则取 7B |
| 8 | 同意 8A；`Ord ⇒ Eq` 闭包按 M2 读唯一来源 |
| 9 | 同意 9A |
| 10 | 改写为 M1 的口径：缺陷独立登记；`D222`、`D224` 建议先作为独立小单修复；`D223` 另案；`dyn A + B` 不在本提案范围 |

### B.5 结论

- **修订后定点复核，再交用户拍板。** 本提案的方向与主体设计合理。
- M1～M3 改完附对账表，验收线做定点复核。
- 待裁定项建议在复核通过后一次交用户。#2 与台账 `D225` 同时裁定。
