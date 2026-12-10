# 可变个数泛型参数 `...T` 与元组声明提案（P-29）

> **提案编号**：P-29（`v2`，2026-11-23；初稿 `v1` 2026-11-17）
> **状态（2026-11-26 实施完成）**：第一步实施完成，实施单 [`T-20261126-p29-tuple-step1`](../../../handoff/T-20261126-p29-tuple-step1.md) 自检通过，待独立验收（含 2026-11-26 决策 `Q1` 拍板选 B：`val` / `match` / `is` 四类绑定点同模式非 `own` `UniqueMove` 兄弟分量统一报 `E0201`）。 → **已验收（报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**
> **状态**：**已拍板（2026-11-23，见附录 E），待开实施单**（第一步排在 Wave 1 末，`S2.3`、`P-26` 之后）。历史：`v1` 作者 `claude-code`，独立评审 `claude-acceptance` 见附录 B；`v2` 由 `agy-design` 修订，对账表见附录 C；定点复核见附录 D；拍板见附录 E。
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../rules/spec_change_sop.md) §1）：新语法（`...T`、元组模式）、新语义（元组有字段 `p0`、`p1`……）、新诊断码。
> **来源**：[编译器台账](../../../ledger/compiler.md) `D134`、`D153`（二者随第一步关闭），关联前置 `D147`、`D165`、`D167` 与在用临时措施 `T12`，顺带发现 `D164`；[决策单](../../../plan/archive/census_rulings_decision_sheet.md)第 3 项（用户 2026-11-16 裁定：3a 选 `t.p0`，3b 选 A，3c 改用 `...T`，3d 选 A，`()` 报错并提示 `void`）；[S2 收官计划](../../../plan/archive/s2_closure_execution_plan.md)（用户 2026-11-22 确认四波次排期，P-29 归入 Wave 1 末）；[清点报告](../../../tests/2026-11-15_spec_pending_markers_census.md) §2.11；[清点验收报告](../../../tests/2026-11-16_spec_pending_markers_census_acceptance.md) §3 第 3 条。
> **交接**：`v1` [`T-20261116-p29-variadic-type-params-proposal`](../../../handoff/T-20261116-p29-variadic-type-params-proposal.md)（[日志](../../../log/tasks/T-20261116-p29-variadic-type-params-proposal.md)）；`v2` [`T-20261123-p29-v2-revision`](../../../handoff/T-20261123-p29-v2-revision.md)（[日志](../../../log/tasks/T-20261123-p29-v2-revision.md)）。
> **影响的规范卷**：[`next/00`](../../specs/reference/01_declarations_expressions_and_control_flow.md) 附录 A（`GenericParam`、`FieldDecl`、`BaseType` 元组产生式、`Pattern`、`ForStmt`）、§2.1（`val` 解构）、§5（模式）；[`core/01`](../../specs/reference/02_type_system.md) §7、§1.4、§3；[`core/02`](../../specs/reference/08_ownership_and_borrowing.md) §3.3、§4.1、§4.3、F1 示例（部分移出、解构）；[`next/01`](../../specs/reference/03_traits_and_generics.md) §1.2；[`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni)（P-31 后内建蓝图为唯一手改真值源，`builtin-sync` 自动回填 [`next/10`](../../specs/reference/17_builtins_registry.md) 表 1）；[`next/08`](../../specs/reference/15_diagnostics_registry.md)（新增 2 个码：`E0116`、`E0117`）。
> **影响的编译器**：`frontend/rd_parser.ts`、`syntax/expr_core`、`frontend/surface_ast.ts` 与 `core/ast.ts`（新 `PatternTuple`）、`sema/builtin_sync.ts`、`verify/decl_check/`（已拆为 18 模块：`member_access.ts`、`patterns.ts`、`bounds.ts` 的 8 元上限与 `TEMP(T12)`、`decl_rules.ts`、`type_utils.ts`、`check.ts`）、`verify/borrow_cfg/build.ts`、`verify/ownership_checker.ts`、`backend/js/gen.ts`、`runtime/jrt.ts`（`val` 解构）、`tools/fuzz.ts`、`tools/soundness_matrix.ts`。
> **实测基线**：`v2` 重测基线 `develop` `ac8d0abe`（工作树分支 `P29-v2`；原 `v1` 基线 `S2.2` `5ca82b00`）；探针与脚本在 [`docs/tests/2026-11-17_p29_probes/`](../../../tests/2026-11-17_p29_probes/README.md)（附录 A），全部 85 个作者探针 + 3 个评审留出探针 + 6 个 `v2` 新增探针的实测输出已完整收拢在 [`results_current.txt`](../../../tests/2026-11-17_p29_probes/results_current.txt) 与 [`messages.txt`](../../../tests/2026-11-17_p29_probes/messages.txt)。**本提案没有改任何现行规范、编译器、语料**；文法层原型只在导出副本上做，补丁入探针目录（§1.6）。

---

## 0. 结论

元组今天能构造、能整体传递、能整体比较和哈希，但**读不出分量**：`t.0`、`val (a, b) = t`、`match` / `is` / `for` 里的元组模式都在解析层报 `E0105`（§1.2 表 B，19 种写法）。用户 2026-11-16 定的写法是 `t.p0`；实测发现 **`t.p0` 今天同样不通**（`E0348`）——不是名字问题，是元组类型根本没有字段声明，检查器没有地方查 `p0`。所以提案的核心不是改一个访问写法，而是**让元组有声明**：

1. 新增“个数可变的泛型参数”（参数包）`<...T>`，**只能用于 `@builtin` 声明**（用户代码里已经不能写 `@builtin`，实测报 `E0112`，所以“内建专用”不需要另造一道门）。
2. 内建蓝图（`library/builtin/scalars.jni`，P-31 落地后已为唯一手改真值源）里用一个声明定义元组：`struct Tuple<...T> { pub ...p: T }`；以 `(T0, …, Tn-1)` 实例化时展开成字段 `p0: T0, …, pn-1: Tn-1`。`(A, B)` 是 `Tuple<A, B>` 的写法，与 `T?` 之于 `Nullable<T>` 同构；**内部名不公开**（实测 `Array` / `Nullable` / `Slice` 已经走“内部哨兵类型”的 `E0339`，`Tuple` 照此办理，不新增码）。
3. `t.pN` 就是普通字段访问：赋值、`mut` 实参、`own` 部分移出（`E0214`）、借用与冻结跟踪、`?.`、`heap` 自动脱壳，以及 `D233` 落地后的视图字段只读规则（S4 选项 a，§4.6a）全部复用结构体字段的规则，**不开元组特例**（§4.3 逐条对照，每条对照项都用结构体做了同形探针）。
4. 元组模式 `(p, q, …)`（至少两项）补进 `Pattern` 与 `ForStmt`，`val` / `match` / `is` / `for` 都能用；`val` 解构的绑定方式（不带 `own` 是按 `core/02 §4.1` 四分流借用还是整体消费，同时覆盖结构体与元组）作为**待裁定第 10 项**单列并推荐与 `match` 同口径；`t.0`、`t.0.1`、`a.0` 由解析器专门识别，报新码 **`E0116`**（建议名 `E0116_NUMERIC_MEMBER_ACCESS`，原 `v1` 预定的 `E0114` / `E0115` 现已被 `D178` / `D198` 占用）并同时给出“元组分量写 `t.p0`；数组 / 切片下标写 `a[0]`”两种改法；元组类型文法改成至少两项，`()` 报错并提示改用 `void`。
5. **布局、所有权分类、P-33 自动标记特征、`type_id`、`Eq` / `Ord` / `Hash`、`jrt` 的值表示都不变**：元组的物理布局和默认布局下的结构体走同一个函数（`type_id.ts` `evalReorderedLayout`，元组与结构体各有一处调用），P-33 的 `NonView` / `Boxable` / `TrivialCopy` 等标记已按分量结构归纳（§4.6a），所以“声明成结构体”对布局与标记谓词都是**按构造零变化**（§4.6）。
6. `...T` 后期开放给 `@spin`，本提案只预留接口位置，不设计 `@spin` 侧（§4.5）。普通泛型函数、结构体、`impl` 里写 `...T` 一律报新码 **`E0117`**（建议名 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`）。

实测要点（§1，新基线 `ac8d0abe` 重测）：

- 读分量 19 种写法全不通；`for i, x in v.enumerate()` 的“两个分量”**不经过元组值**（`for` 语句对二元 `iter fn` 的特殊绑定，§1.3），所以元组模式补上以后它不受影响。
- 值层变参 `fn f(...xs: T)` **只解析与名字绑定、不实现语义**：检查器、`jrt` 都不认形参 `xs`（`e01`）。参数包与它只共享 `...` 这一个词法记号，没有语义依赖。
- 全库元组用量（`ac8d0abe` 重扫）：语料与测试 38 个文件（74 处类型位、40 处表达式位），`library/`、`benchmarks/` 为 0，**没有一处读分量**；规范围栏 5 个文件。真正需要“读分量”的是规范里的 `val (tx, rx) = channel<…>()`（12 处，§1.5）——并发库（`S3`）一落地就要用。
- `v1` 之后新基线暴露 / 确认的前置缺陷：`D164`（字面量元组作比较操作数：`==` 内部错误崩溃、`<` 误报 `E0345`，不在本提案范围，§1.7）；`D165`（`val` 解构 `own` 绑定不判宿主可消费性，`s10` 复现）与 `D167`（结构体 `own` 解构后宿主未置 `Moved`，`r2` / `v05` 复现）列为第一步必须一并修复的前置（§7）。
- 文法层原型（导出副本，`proto_parse.patch`）：`t.0` / `t.0.1` / `t.1.0` 的专用识别、`val` / `match` / `is` 元组模式、`<...T>` 在 17 条片段里按预期通过；**`for` 元组模式与 `pub ...p: T` 字段两处原型没做**，在触点清单里列明（§1.6）。

待裁定 **10 项**（§9），其中 4 项是 `v1` 交接单点名的（元数上限、`()` 的码、参数包能否带约束与对 `Tuple<...T>` 写 `impl`、诊断里元组怎么显示），第 10 项是附录 B M1 新增的“`val` 解构的绑定方式（同时覆盖结构体与元组）”。

---

## 1. 动机与现状实测

### 1.1 规范现状

- [`core/01`](../../specs/reference/02_type_system.md) §7：匿名积类型 `(T1, T2, ...)`，至少两项，单元素圆括号是分组；“`.0` / `.1` 访问，`val (a, b) = pair` 解构，多返回值载体”；所有权按 `Structural(T1, T2, ...)` 归纳，具备 `Eq` / `Ord` / `Hash`。§1.4 第 81 行：元组逐分量兼容。§3 默认布局：“元组与枚举变体载荷同规则”。
- [`next/00`](../../specs/reference/01_declarations_expressions_and_control_flow.md) 附录 A：`BaseType` 的 `"(" , [ TypeExpr , { "," , TypeExpr } ] , ")"`（方括号可省，允许 `()`）；`PostfixOp` 与 `LValue` 只有 `"." , Ident`；`Pattern` 没有元组产生式；`VariadicParam = "..." , Ident , ":" , TypeExpr`（值层变参）；`ForStmt = [ Label ] , "for" , ForBinding , [ "," , ForBinding ] , "in" , [ "own" ] , Expr , Block`。§2.1（第 211、213 行）把“元组解构”列为 `val` 可用的不可反驳模式，并写明“解构出的绑定语义同 §5（借用绑定 / `own` 消费绑定，规则见 `core/02 §4.6`）”。
- [`core/02`](../../specs/reference/08_ownership_and_borrowing.md) §3.3 把“元组组件”列为结构性活位置（禁止单独 `own`，`E0214`）；§4.1（现行第 297 行，原附录 B 引用旧基线第 279 行）“模式载荷按特征四分流”与 §4.3（现行第 326～350 行，原附录 B 引用旧基线第 327 行）“`own` 标记的消费型模式绑定”条文只点名 `match` / `if is` / `guard is` 与 `for`，漏列 `val` 解构；第 503～504 行（原附录 B 引用旧基线第 483～484 行）F1 示例写 `val (fa, fb) = pair_val  // 组件各成新根，宿主整体 Moved`。
- [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) 与 [`next/10`](../../specs/reference/17_builtins_registry.md)（P-31 落地后已倒转为 `library/builtin/*.jni` 手改真值源 → `builtin-sync` 回填 `next/10` 表 1）：`scalars.jni` 类型文档表第 12 行与 `next/10` 表 1 第 35 行有 `(T1, T2, ...)` 一行（`type_ctor`，`Structural(T1, T2, ...)`，布局“栈内联积类型”），但与 `[]T` → `Slice<T>`、`[N]T` → `Array<T, const N: isize>`、`T?` → `Nullable<T>` 不同，**`scalars.jni` 声明蓝图中没有 `StructDecl` 也没有内部关联名**，由 `builtin_sync.ts` 第 1225～1238 行硬编码登记。

所以规范正文写了读法，文法没有；规范说有解构，附录 A 没有，且 `core/02 §4` 对 `val` 解构的所有权规则存在缺口（M1）；元组没有声明，所以检查器也没有“分量”这个概念。

### 1.2 检查器与 `jrt` 现状实测

每行一个探针（`cases/`、`2026-11-17_p29_review_probes/cases/` 与 `v2` 新增 `cases_v2/`），命令与完整输出在 [`results_current.txt`](../../../tests/2026-11-17_p29_probes/results_current.txt)（检查器结论与 `jrt` 运行结果，共 85 + 3 + 6 = 94 个探针，补齐了 `v1` 缺失的 `j03`、`k01`、`s1`～`s11` 共 13 个探针）和 [`messages.txt`](../../../tests/2026-11-17_p29_probes/messages.txt)（诊断文案）。以下均已在 **`develop` `ac8d0abe`** 上重测核实（命令见附录 A / `results_current.txt` 文件头）；85 个 `v1` 探针在新基线上的结论与 `5ca82b00` / `24ab2f28` 逐行一致，并补充了 `r1`～`r3` 与 `v01`～`v06` 实测。

**表 A：能做的（构造、传递、比较、哈希、自动标记）**

| 写法（探针） | 检查器 | `jrt` |
| :-- | :-- | :-- |
| `fn mk() -> (i64, bool) { return (1, true) }`、整体传参、整体返回、嵌套 `((i64, i64), bool)`（`a01`） | 接受 | 通过，值是 `rec`，字段名 `"0"`、`"1"`（与定长数组同一种表示，§1.3） |
| `Vec<(i64, bool)>` 的 `push` / `len`（`a03`）、泛型 `fn id<A, B>(t: (A, B)) -> (A, B)`（`a03`） | 接受 | 通过 |
| 结构体字段是元组 `S { t: (i64, bool), n: i64 }`（`a04`）、`(Vec<i64>, i64)` 整体 `own` 传参（`a05`） | 接受 | 通过，无泄漏 |
| `(i64, i64)?` 取 `null`、`heap (i64, i64)`（`a06`）、`(str, i64)` 返回（`a07`）、`[2](i64, bool)` 填充（`g11`）、元组做 `T ! AnyError` 的 ok 值（`g13`）、元组做枚举载荷（`g12`） | 接受 | 通过 |
| 12 个分量的元组构造并返回（`d05`） | 接受 | 通过（`jrt` 无分量上限） |
| 带类型的 `==` / `!=` / `<` / `>=`（`d07`）、`<K: Eq>` / `<K: Ord>` / `<K: Hash>` 实参（`d10`）、`hash()` 相等（`d11`）；`<T: Default>` / `<T: Clone>` 实参（`v02`） | 接受 | `true`、`true`、`true`、`false`；`hash` 两个相等元组结果相等 |
| 9 个分量的元组作 `<K: Eq>`（`d04`）或 `<T: Default>`（`v02`）实参 | **`E0515`**（`bounds.ts:564` 8 元上限） | — |
| 8 个分量作 `<K: Eq>` 实参（`d04`） | 接受 | — |
| P-33 自动标记特征：`(i64, bool)` 满足 `NonView` / `Boxable` / `TrivialCopy` / `Send` / `Sync`，`(heap i64, i64)` 满足 `Boxable`；`(str, i64)` 均不满足，`(Vec<i64>, i64)` 不满足 `TrivialCopy`，泛型 `(A, B)` 缺 `A: NonView` 不满足 `NonView`（`v01`） | 按分量结构归纳：合法项接受，违例项报 **`E0515`** | — |
| `(i64)` 单元素圆括号类型与表达式（`d06`） | 接受，就是 `i64`（分组） | — |
| 元组整体 `mut` 实参、整体覆写（`g07`、`g08`） | 接受 | — |
| 局部 `String` 的视图装进元组返回 `(s.as_str(), 1)`（`g05`） | `E0207`（视图来源穿过元组字面量，现行规则） | — |
| 不带 `own` 的元组整体移动 `val u = t`（`g04`） | `E0211` | — |
| 分量个数或类型不符：`val t: (i64, i64) = (1, 2, 3)`、`g((1, true))`（`g09`） | `E0345` | — |

**表 B：读分量的 19 种写法（全部不通）**

| 写法（探针） | 检查器 | `jrt` |
| :-- | :-- | :-- |
| `return t.0`（`b01`）、数组 `a.0`（`r3`） | `E0105`：“`.` 后期望字段/方法名，得到 `0`” | — |
| `return t.0.1`（`b03`；词法把 `0.1` 切成一个浮点记号） | `E0105`：“…得到 `0.1`” | — |
| `t.0 = 5`（`b10`）、`(1, 2).0`（`b11`） | `E0105`，同上 | — |
| `return t.p0`（`b02`）、泛型 `(t.p1, t.p0)`（`a02`） | **`E0348`**：“返回值：值的类型在本位置推不出” | — |
| `t.p0 = 5`（`b09`） | **`E0348`**：“赋值目标 `t` 的类型在本位置推不出” | — |
| `bump(mut t.p0)`（`j01`）、`own t.p0`（`g03`）、`t?.p0`（`g01`）、`h.p0`（`g02`，`h: heap (i64, bool)`）、`v[0].p0`（`g06`）、`t.p0` 取视图（`j02`） | 都是 **`E0348`** | — |
| 视图分量写入 `t.p0[0] = 1` 与 `write_slice(mut t.p0)`（`var t: ([]i64, i64)`，`v04`） | `t.p0[0] = 1` 报 **`E0106`**（路径中间段类型推不出保守只读拒绝）+ **`E0348`**；`mut t.p0` 报 **`E0348`** | — |
| `val (a, b) = t`（`b04`）、`val (a, b) = (1, 2)`（`b12`）、`val (own v, n) = t`（`v06`） | `E0105`：“期望类型名，得到 `(`” | — |
| `match t { (a, b) -> … }`（`b05`） | `E0105`，同上 | — |
| `if t is (a, b)`（`b06`） | `E0105`，同上 | — |
| `for (a, b) in v`（`b07`） | `E0105`：“期望迭代变量名，得到 `(`” | — |
| `(1, 2).eq((1, 2))` 方法（`d03`） | `E0348`（方法接收者类型推不出） | — |

对照（`h` / `s` / `r` / `v` 系列，结构体，同形写法，均在 `ac8d0abe` 实测）：
- `s.a = 5`、`bump(mut s)`、`s?.a`（`s: S?`）、`h.a`（`h: heap S`）全部接受且 `jrt` 通过（`h02`）；`s.c`（不存在的字段）报 `E0339`：“类型 `S` 没有字段或成员 `c`”（`h01`）；`own w.v` 报 `E0214`（`h03`）；
- `D233` 视图字段（`v03`）：`struct W { s: []i64 }` 在 `mut w` 与 `var w` 上写 `w.s[0] = 1` 或 `write_slice(mut w.s)` 均报 `E0106`（“不能经复合值 `w` 中的视图字段写入 / 作为 `mut` 交出（视图路径默认只读，core/02 §3.5、S4 选项 a）”），而覆写字段槽本身 `w.s = b` 接受；
- `val` 解构（`h04`、`h05`、`r1`、`r2`、`s8`～`s11`、`v05`）：不带 `own` 的 `val H { v, n } = h` 检查器按借用接受、之后仍可读 `h.n`（`r1`、`s8`）；带 `own` 的 `val H { own v, n } = h` 在只读形参上误被接受（`s10`，台账 `D165`，同形 `match` / `is` 报 `E0211` `s11`），在 `own h` 上解构后再读 `h.v.len()` / `h.n` 或再解构 `val H { v: own v2, n: n2 } = h` 仍零诊断（`r2`、`v05`，台账 `D167`）；`jrt` 对所有 `val` 解构报“val 解构模式”不支持（`h04`、`h05`，台账 `D147`）。

**表 C：`()`**

| 写法（探针） | 检查器 |
| :-- | :-- |
| `fn f(x: ()) -> i64`（`c01`） | **接受，零诊断**（`()` 作类型被文法放过，规范没有定义它是什么类型） |
| `fn f() -> () { }`（`c03`） | 只报 `E0336`（缺显式 `return`）：`()` 作返回类型被接受 |
| `val u: () = ()`（`c02`）、`val u = ()`（`c04`）、`return ()`（`c05`）、`g(())`（`c06`） | `E0105`：“空分组 `()` 不是表达式（元组至少一个元素）”——**这句文案本身不准**：单元素圆括号是分组，元组至少**两个**元素 |

**表 D：`...` 与内部名**

| 写法（探针） | 检查器 |
| :-- | :-- |
| `fn sum(...xs: i64) -> i64 { return xs.len() }`、`sum(1, 2, 3)`（`e01`） | `E0348`（`xs.len()`）与 `E0346`：“调用实参 3 个，签名要求 0 个”；`jrt`：“未定义的名字 xs”。**值层变参只解析与名字绑定，不实现语义** |
| `fn f<...T>(x: i64)`、`struct Tuple<...T> { pub ...p: T }`（`e02`、`e03`） | `E0105`：“期望类型形参名，得到 `...`” |
| `fn f(...xs: i64, y: i64)`（`e06`） | `E0105`：变参不在最后 |
| `for i in 0..3`、`0..=3`（`e04`）、`0...3`（`e05`） | 区间通过；`0...3` 报 `E0105`“期望表达式，得到 `...`”：`...` 是独立记号，与 `..` / `..=` 不混 |
| 用户写 `Tuple<i64, bool>`（`f01`）、`Tuple(1, 2)`（`f06`） | `E0347`：名字 `Tuple` 未声明 |
| 用户写 `Array<i64, 3>`、`Nullable<i64>`、`Slice<i64>`（`f02`～`f04`） | `E0339`：“编译器内部哨兵类型 `Array` 不允许在用户源码中直接引用” |
| 用户写 `Option<i64>`（`f05`） | `E0107` |
| 用户代码写 `@builtin(type_ctor, …) struct Mine<T0, T1> { … }`（`i01`） | `E0112`：“属性 `@builtin` 仅限语言内建声明（ownerPkg === "<builtin>"）使用，用户代码禁止使用”（注：`run_all.ts` 通过 `corpus.checkerVerdict` 归类为解析期拦截，CLI `jenny check` 精确输出 `E0112`，见 `messages.txt`） |

**表 E：`for i, x in v.enumerate()`**

| 写法（探针） | 检查器 | `jrt` |
| :-- | :-- | :-- |
| `for i, x in v.enumerate() { … }`（`b08a`） | 接受 | 通过 |
| `for t in v.enumerate()`（`b08b`） | `E0345`：“`iter fn enumerate` 声明为二元负载，须双绑定” | — |
| `val e = v.enumerate()`（`b08c`） | `E0349`（迭代调用不能当值） | — |

### 1.3 实现层现状（在 `ac8d0abe` 读代码核实的事实）

- **表示：** 类型位是 `TypeTuple`，表达式位是 `TupleExpr`（`surface_ast.ts`、`core/ast.ts`）。`jrt` 里元组值是 `rt.arr([...])`（`gen.ts` 的 `TupleExpr` 分支），即 `{ k: "rec", t: "[]", f: { "0": …, "1": … } }`，与定长数组同一种表示。
- **`enumerate` 的“两个分量”：** `for` 语句的 `s.second`（第二个绑定）由 `decl_check` 对“二元 `iter fn`”特殊处理，`gen.ts` 直接逐元素绑定 `(i, x)`；**整个过程没有元组值**。蓝图里 `enumerate` 写的返回类型 `(isize, T)` 只是声明二元负载的写法（[`P-23`](./builtin_iteration_declaration_proposal.md)）。
- **布局：** `type_id.ts` 里元组走 `evalReorderedLayout`（第 **560** 行，原 `v1` 第 547 行），结构体在没有 `@repr(C)` 时走同一个函数（第 **613** 行，原 `v1` 第 600 行）。`layoutInstKey` 在第 **448** 行，`TypeTuple` 分支在第 **463** 行。
- **谓词与 P-33 自动标记：** `predicates.ts` 的 11 处 `TypeTuple` 分支覆盖 `isView`、`treeOnly`、`domainBound`、`mayContainStrongGc`、`needsDrop`、`arenaStorable`、`send`、`sync`、`classifyStorage` 等，全部按分量归纳；`decl_check/bounds.ts` 第 **423～454** 行对 `AUTO_MARKER_TRAITS`（`NonView`、`Boxable`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`）统一调用 `evalAutoMarker`，**不经过下方的 8 元上限分支**。
- **`Eq` / `Ord` / `Hash` / `Default` / `Clone` 与 `TEMP(T12)`：** `decl_check/bounds.ts` `satisfiesTrait` 第 **561～582** 行的 `TypeTuple` 分支现已标为全仓唯一在用临时措施 **`// TEMP(T12)`**（`P31-2` 新增了 `Default` 与 `Clone` 两条分支），第 **564** 行仍对分量个数 `< 1` 或 `> 8` 一律返回假（`d04`、`v02`：9 个分量 `E0515`，8 个通过）。规范没有写这个上限（next/01 §1.2 第 2 条只写“当且仅当各分量类型递归满足”）。
- **字段查找：** `decl_check/member_access.ts` 的字段访问只查结构体 / 枚举 / 内建结构体（`Range` 的 `start` / `end` 是先例）的字段声明；`TypeTuple` 没有字段声明，所以 `t.p0` 的类型推不出，`E0348`。
- **`TypeTuple` 出现次数（`compiler/src/`，`ac8d0abe` 实扫）：** `decl_check.ts` 已在 `fix-1118` 拆分为 `verify/decl_check/` 18 模块目录（共 **37** 处：`type_utils.ts` 8、`ctfe.ts` 8、`check.ts` 7、`compat.ts` 5、`bounds.ts` 4、`literals.ts` 2、`impl_pat.ts` 2，其余 7 个子模块各 1）；其余文件：`predicates.ts` 11、`gen.ts` 6、`type_id.ts` 5、`surface_ast.ts` 4、`core/ast.ts` 4、`type_terms.ts` 3、`run.ts` 3、`type_wellformed.ts` 2、`borrow_cfg/build.ts` 2、`builtins_ast.gen.ts` 2，其余各 1。

### 1.4 `...` 的词法与值层变参

- `...` 是独立的标点记号：`0...3` 报“期望表达式，得到 `...`”；`..` / `..=` 区间不受影响（`e04`、`e05`）。
- 值层变参 `VariadicParam = "..." , Ident , ":" , TypeExpr` 只出现在前端解析、打印、名字绑定、蓝图签名比对与钩子形态检查（`rd_parser.ts`、`syntax/closures`、`syntax/fn_contract`、`ast_printer.ts`、`resolver.ts`、`blueprint_signature.ts`、`drop_hook.ts`）；`decl_check/`、`ownership_checker.ts`、`gen.ts`、`jrt.ts` 都不引用它（`grep -rn "variadic\|VariadicParam" compiler/src`）。`e01` 的实测结果与此一致。**参数包与值层变参只共享记号 `...`**；本提案不碰值层变参的语义（§4.4）。

### 1.5 全库用量

[`usage_scan.ts`](../../../tests/2026-11-17_p29_probes/usage_scan.ts) 在新基线 `ac8d0abe` 上用项目自己的词法 / 解析器重数 `TypeTuple` / `TupleExpr` 节点（逐处清单见 [`usage_scan_result.txt`](../../../tests/2026-11-17_p29_probes/usage_scan_result.txt)）：

| 范围 | 扫描（`ac8d0abe`；括号内为 `v1` 基线 `5ca82b00`） | 含元组的文件 | 类型位 | 表达式位 |
| :-- | :-- | --: | --: | --: |
| `compiler/tests/`（全在 `spec_corpus/`） | 2176 个文件、2178 段（解析失败 47 段不计；`v1`：1585 / 1588） | **38**（`v1`：27） | **74**（`v1`：49） | **40**（`v1`：36） |
| `library/` | 22 个文件、29 段（`v1`：21 / 28） | 0 | 0 | 0 |
| `benchmarks/` | 50 个文件、60 段 | 0 | 0 | 0 |
| 规范围栏（`docs/design/specs/`，不含 `archive/`） | 180 个文件、964 段（解析失败 517 段不计；`v1`：175 / 957） | 5 | 10 | 8 |

- `compiler/tests/` 含元组文件由 `v1` 的 27 个增至 38 个，仍**没有一处读分量**（全部是构造、整体传递、整体比较、自动标记约束测试或做别的构造器的实参）。
- 规范围栏里**读分量的写法**（解析不了，所以上表数不到）：[`scan_spec_reads.ts`](../../../tests/2026-11-17_p29_probes/scan_spec_reads.ts) 在 `ac8d0abe` 上重扫，`val (a, b) = …` 仍共 **12 处**：`core/02` 第 **504** 行（原第 484 行）1 处；其余 11 处全是推演文档里的通道对 `val (tx, rx) = channel<…>()`（`completion_channel`、`local_channel` 等，`next/02` 并发库的核心写法）。`t.0` 一类访问、`is (…)`、`match` / `for` 元组模式在规范围栏里仍 **0 处**（`scan_spec_reads_result.txt` 里 `t.0 / t.1 访问` 的 6 行都是误匹配，如 `D.9`）。
- 结论不变：现在补读分量的**直接收益很小**（全库零使用），**真正的需求在 `S3` 的并发库**（通道返回一对端点）；而声明形式要先定，否则 `D134` 的第一步只能用“编译器内部的元组表示”先实现，等 `P-29` 落地再换，就是先补丁后根治（决策单第 3 项已写明，`D134` 与 `P-29` 第一步同批）。

### 1.6 文法层原型

在导出副本上给 `rd_parser.ts` 与 `expr_core/index.ts` 打补丁（[`proto_parse.patch`](../../../tests/2026-11-17_p29_probes/proto_parse.patch)，54 行，不进 `compiler/`；基于 `5ca82b00` 制作并验证），用 [`proto_parse.ts`](../../../tests/2026-11-17_p29_probes/proto_parse.ts) 解析 17 条片段（输出 [`results_proto_parse.txt`](../../../tests/2026-11-17_p29_probes/results_proto_parse.txt)）：

| 片段 | 原型结果 |
| :-- | :-- |
| `t.0`、`t.0.1`、`t.1.0`、`t.0 = 5` | 各 1 条专用诊断（`v2` 顺延至 `E0116`，文案扩为同时提示 `.p0` 与 `[0]`，见 §3.3）；**`t.0.1` 的浮点记号 `0.1` 按 `.` 拆成两个分量**，`.p0.p1` 恢复后继续解析，不连环报错 |
| `t.p0.p1` | 0 条诊断 |
| `val (a, b) = t`、`val (a, (b, c)) = t`、`match t { (a, true) -> … }`、`if t is (a, b)`、`if t is (a, b) && b` | 0 条诊断 |
| `val (a) = t` | 0 条（单元素圆括号按分组，得到绑定 `a`） |
| `fn f<...T>`、`fn f<A, ...T>` | 0 条（只解析；“只能用于内建声明”由后面的检查层判） |
| `0..3`、`0..=3` 区间；值层变参 `...xs: i64` | 0 条：不受影响 |
| `for (a, b) in v` | **3 条**：`for` 的绑定位置不认圆括号——原型**没有**改 `ForStmt`，落地要改（§6） |
| `struct Tuple<...T> { pub ...p: T }` | **2 条**：字段位置不认 `...`——原型**没有**改字段声明，落地要改（§6） |

原型只验证文法层可行；**没有改检查器、`jrt`**，所以不验证 `t.pN` 的语义、模式的所有权、内建声明的生成。这些在 §4 里按规则推演，§5 的“落地后”列是推出来的，不是实测。

### 1.7 顺带发现的现存缺陷（不在本提案范围，已登记 `D164`）

- **字面量元组直接比较 `==`：检查器内部错误崩溃**（`d01`、`d08`，在 `ac8d0abe` 上仍复现）。`fn r1() -> bool { return (1, 2) == (1, 2) }` 在 `decl_check` 不报错，随后覆盖断言（`ty_coverage.ts`）抛 `TyCoverageError`：“`decl_check` 未报错，但 2 个值位置的表达式没有类型（`TupleExpr@…`）”；`jenny check` 因此以栈追踪退出。带类型的绑定比较（`d07`）正常。
- **字面量元组 `<`：误报 `E0345`**（`d09`，在 `ac8d0abe` 上仍复现）：“`<` 的操作数须为数值类型，实得 `(i64, i64)`”；同形的带类型绑定 `a < b` 接受（`d07`）。`D144` 的矩阵都用带类型绑定，没有覆盖字面量操作数。
- 两者都是“元组字面量作比较运算符操作数”的类型定向缺口，与读分量无关，P-29 落地后同样存在，所以单独登记，不并入。

---

## 2. 取舍

按 [`lessons.md`](../../../rules/lessons.md) 第 1 条，先取舍：

- **A 心智负担：** 用户面只多两件事——元组分量叫 `p0`、`p1`……（写成 `t.0` 有专用码 `E0116` 同时给出元组 `.p0` 与数组 / 切片 `[0]` 改写提示，先例 `E0103`），以及元组模式 `(a, b)`。**用户代码里看不见 `...T`**（只能用在内建声明）。代价是 AI 和使用者的惯性写法 `t.0` 会被拒一次；用户 2026-11-16 以“避免混淆”为由接受了这个代价（决策单 3a）。
- **B 形式化安全：** 元组变成**有声明的积类型**以后，分量的读、写、`mut` 实参、`own` 部分移出、借用与冻结跟踪、视图来源的字段路径、`D233` 视图字段只读（S4）、`?.`、`heap` 自动脱壳**全部复用结构体字段那一套**，元组不开任何特例——core/02 §3.3 本来就把“元组组件”和“struct 字段”并列为结构性活位置，现在连查找路径也并成一条。参数包限定在内建声明，**不开放给用户代码**，就不需要解决“参数包在表达式里怎么展开、怎么按下标取第 N 个类型、约束怎么写在整个包上、next/01 三种实例化模式怎么处理包”这一串推演债（决策单第 3 项第 3 点所列）。
- **C 零成本：** 布局、所有权分类、P-33 自动标记、`type_id`、`jrt` 的值表示都不变（§4.6、§4.6a）；`...T` 只存在于声明展开那一步，单态化之后没有痕迹。
- **补丁与根治：** `D134` 若先用“编译器内部的元组表示”实现读分量，等 `P-29` 落地还要换成按声明处理，是先补丁后根治（lessons 第 7 条）。所以本提案建议 `D134` 与第一步同批，**不做过渡实现**。
- 其他对照：第 6 条（单一真值源）——元组声明进入唯一手改真值源 `library/builtin/scalars.jni`，由 `builtin-sync` 生成 `builtins.gen.ts`、`builtins_ast.gen.ts` 并回填 `next/10` 表 1，不再靠 `builtin_sync.ts` 硬编码“无 `StructDecl`”；第 9 条（示例即规范）——core/01 §7 的 `.0` / `.1` 要随之改成 `.p0` / `.p1`；第 11 条（新关键字优先上下文化）——`...` 本来就是独立记号，不新增关键字；第 13 条（隐式乘积）——不开放参数包，就不产生“包 × 约束 × 去向”的组合。

本提案**不新增类型构造器或存储域**（元组是 `next/10` 表 1 里已有的 `type_ctor`），所以不要求 [SOP](../../../rules/spec_change_sop.md) §3 第 1 步的四张正交微矩阵；§5 里仍给出“元组 × 参数三态 × 可空 × `heap`”的逐格（§5.2）。

---

## 3. 文法

### 3.1 增量产生式

只列改动处，其余沿用 [`next/00`](../../specs/reference/14_grammar_reference.md) 附录 A：

```text
(* A.4 类型形参：新增参数包形参 *)
GenericParam      = ConstGenericParam | PackGenericParam | TypeParam ;
PackGenericParam  = "..." , Ident ;          (* 新增：`<...T>`；一个列表里至多一个、必须是最后一项；第一步不带约束 *)

(* A.4 结构体字段：新增参数包字段 *)
FieldDecl         = [ Visibility ] , Ident , ":" , TypeExpr , [ "=" , Expr ]
                  | [ Visibility ] , "..." , Ident , ":" , Ident ;   (* 新增：`pub ...p: T`，类型位只能是本声明的参数包名；不带默认值 *)

(* A.4 类型表达式：元组至少两项，`()` 不再是类型 *)
BaseType          = …
                  | "(" , TypeExpr , "," , TypeExpr , { "," , TypeExpr } , ")"   (* 元组 *)
                  | "(" , TypeExpr , ")"                                         (* 分组（与现行一致：单元素圆括号不是一元组）*)
                  | … ;

(* A.6 模式：新增元组模式与分组模式 *)
Pattern           = … | TuplePattern | "(" , Pattern , ")" ;
TuplePattern      = "(" , Pattern , "," , Pattern , { "," , Pattern } , ")" ;

(* A.5 for 绑定：元素是元组时可用元组模式；保留 for i, x in c.enumerate() 的双绑定写法 *)
ForStmt           = [ Label ] , "for" , ( ForBinding , [ "," , ForBinding ] | [ "own" ] , TuplePattern ) , "in" , [ "own" ] , Expr , Block ;
```

`PostfixOp` 与 `LValue` **不改**：`t.p0` 复用 `"." , Ident`。`TuplePattern` 里的子模式可以再是元组模式、变体模式、`_`、绑定（`own` 绑定同现行，core/02 §4.3）。

建议（待裁定第 5 项里一并确认）：

- **参数包形参不带约束**（`...T: Eq` 解析报 `E0105`，若待裁定第 3 项选 3B 则仅对 `@builtin` 蓝图放开包约束）。理由：约束写在整个包上要解决“包里每个类型都满足”的表达与检查，第一步用户面用不到；元组的 `Eq` / `Ord` / `Hash` / `Default` / `Clone` 的去留见待裁定第 3 项。
- **一个列表里至多一个包，且必须是最后一个**；`<A, ...T>` 文法上允许，语义层目前没有需要。`const` 形参与包同列表：第一步不允许（语义层报 `E0117`）。
- **`for` 元组模式不带类型标注**（`for (a, b): (i64, bool) in v` 不收）：类型由被遍历的容器给出。

### 3.2 与现有写法有没有冲突

| 位置 | 结论（原型实测见 §1.6、`results_proto_parse2.txt`） |
| :-- | :-- |
| `...` 与区间 `..` / `..=` | 词法已把 `...` 切成独立记号（`0...3` 报 `E0105`，`e05`）；区间只出现在表达式位，`...` 只出现在类型形参列表里和字段声明开头，位置不重叠 |
| `...T` 与值层变参 `...xs: T` | 值层变参只出现在 `ParamList` 末尾，包形参只出现在 `TypeParams` 里；二者位置不重叠，不共享语义（§4.4） |
| 元组模式与变体模式 `TypePath ( … )` | 元组模式以 `(` 起首，变体模式以标识符起首，无歧义 |
| 元组模式与分组 `(p)` | 单元素圆括号按分组：原型里 `val (a) = t` 得到绑定 `a` |
| `match` 臂以 `(` 起首 | 臂体是表达式（`-> a`、`-> g(a)`）时，**下一行以 `(` 起首的臂不会被当成上一个表达式的调用后缀**（原型实测，0 条诊断；换行按现行 ASI 规则切分） |
| `if t is (a, b) {`、`while t is (a, true) {` | `{` 不被当成记录模式（`is` 后是元组模式，不是 `TypePath`），原型 0 条诊断 |
| `for (a, b) in v` 与 `for i, x in c.enumerate()` | 前者以 `(` 起首、后者以标识符起首，无歧义；二者语义不同（§4.7） |

### 3.3 `t.0` 的识别位置

选**解析层**（`syntax/expr_core` 的 `.` 后缀处理，与现行的 `.await` / `.as<T>()` 并列），不动词法：`.` 之后遇到整数记号 `0`，或词法已经切成浮点的 `0.1`（`t.0.1`）、`1.0`（`t.1.0`），就报新码 **`E0116`**（原 `v1` 预定的 `E0114` 现已被 `D178` 占用，按 `next/08` 顺延至下一空号；码名建议 `E0116_NUMERIC_MEMBER_ACCESS`，见待裁定第 7 项）。

因为触发是纯语法的，解析器在此处并不知道接收者是元组、数组、切片还是结构体（例如 `a.0`，`a: [2]i64`，留出探针 `r3`），**诊断文案同时给出两种改法**：“不支持数字成员访问 `.0`：元组分量写 `t.p0`；数组 / 切片下标写 `a[0]`”（`t.0.1` 提示 `t.p0.p1` / `a[0][1]`）。**原型已验证**：浮点记号按 `.` 拆成两个分量，恢复成 `.p0.p1` 继续解析，同一处只报 1 条，不连环报错；`LValue`（`t.0 = 5`）也走同一处。不选词法层：词法不认识“前面是表达式”，在 `1.5` 这类真浮点字面量上会误判。

---

## 4. 语义

### 4.1 展开规则

`library/builtin/scalars.jni` 登记的元组声明（`builtin-sync` 自动回填 `next/10` 表 1，§4.8）：

```jenny fragment
@builtin(type_ctor, syntax = "(T0, T1, ...)", ownership = "Structural", layout = "fields")
struct Tuple<...T> {
  pub ...p: T,
}
```

- **实例化：** `Tuple<A0, A1, …, An-1>`（`n >= 2`）的字段集合是 `p0: A0, p1: A1, …, pn-1: An-1`，**字段名固定为 `p` 加从 0 起的十进制下标**，**字段顺序就是下标顺序**（声明序）。`n` 由类型实参的个数决定。
- **下限：** 实参个数 `< 2` 不可能出现——`(A)` 是分组、`()` 不是类型（§3.1），内部名又不公开。**上限：** 见待裁定第 1 项（建议不设语言级上限）。
- **字段可见性：** 元组的字段一律是 `pub`（元组是匿名积类型，没有“包内可见”的概念）。`P-26`（结构体字段可见性）落地后，内建声明的 `pub` 标注是这条的依据。
- **不能有默认值、不能有 `invariant`、不能写用户 `impl`**（用户代码里本来就写不了内建声明；内建蓝图里能否对 `Tuple<...T>` 写 `impl` 以及与 `TEMP(T12)` 的关系，见待裁定第 3 项）。

### 4.2 `(A, B)` 与 `Tuple<A, B>` 的关系

- `(T0, …, Tn-1)` 是 `Tuple<T0, …, Tn-1>` 的**写法**（`syntax = "(T0, T1, ...)"`），与 `T?` 之于 `Nullable<T>`、`[N]T` 之于 `Array<T, const N>` 同构。编译器里元组仍是 `TypeTuple` 节点，**AST、`type_id`、类型相等判定不换表示**；声明只负责回答“这个类型有哪些字段、各是什么类型”（字段查找、`own` 部分移出、借用路径）。
- **内部名不公开：** `INTERNAL_BUILTIN_TYPES`（`builtins.gen.ts`）收入 `Tuple`，用户写 `Tuple<i64, bool>` 报 **`E0339`**：“编译器内部哨兵类型 `Tuple` 不允许在用户源码中直接引用”（与今天的 `Array` / `Nullable` / `Slice` 同一条路径，实测 `f02`～`f04`，**不新增码**）。起点 `Tuple` 报 `E0347`（未声明，`f01`、`f06`），落地后改走 `E0339`。
- **名字空间：** 内建名是全局预置免 `import` 的，用户声明同名类型被拒：实测 `struct Array { x: i64 }` 报 `E0317`（“与全局内建类型 / 契约 / 错误重名”，`k01`）。`Tuple` 登记成内建以后同理：用户声明 `struct Tuple` 从今天的“接受”变成 `E0317`。全库（`compiler/tests`、`library`、`benchmarks`）没有用户代码声明 `Tuple`，只有 `library/archive/v2.0_std/core/tuple.jn` 的历史文件（不进检查），所以这是一个无影响的收紧；`impact_scan` 会在实施时核对。

### 4.3 `t.pN` 就是字段访问：逐条对照

下表“结构体对照”列的结果都是 §1.2 里在 `ac8d0abe` 上用同形写法实测的；“元组落地后”列是按“元组有字段声明”推出的，**不是实测**。

| 规则 | 结构体（实测，探针） | 元组落地后 |
| :-- | :-- | :-- |
| 读 `t.p0`，类型是第 N 个分量类型 | 接受（`h02`） | 同 |
| 赋值 `t.p0 = x`（`var t`）、`mut` 形参上赋值 | 接受（`h02` r1、r2） | 同；`val t` / 只读形参上赋值报 `E0106`（只读绑定的现行规则） |
| 视图分量写入 `t.p0[0] = x` 或 `mut t.p0`（`D233` / S4 选项 a，§4.6a） | **`E0106`**（`v03`：`mut w`、`var w` 均报“不能经复合值中的视图字段写入 / 作为 `mut` 交出”；覆写字段槽 `w.s = b` 接受） | 同 **`E0106`**（现状 `v04` 报 `E0106 + E0348`，落地后唯一报 `E0106`）；覆写 `t.p0 = b` 同结构体 |
| `mut t.p0` 作 `mut` 实参（非视图分量） | 整体 `bump(mut s)` 接受（`h02` r2）；非视图字段按同一套位置规则 | 同；元组今天的实测是 `E0348`（`j01`） |
| `own t.p0` 部分移出 | **`E0214`**（`h03`；“结构性活位置禁止单独 `own`”，core/02 §3.3） | 同 `E0214`——core/02 §3.3 本来就把“元组组件”列在结构性活位置里；元组今天报的 `E0348` 只是还没有字段 |
| `val` 解构（不带 `own` 与带 `own`，见待裁定第 10 项） | 结构体不带 `own`：`val H { v, n } = h` 按借用接受、宿主仍可读（`r1`、`s8`）；带 `own`：`val H { own v, n } = h` 在 `own h` 上接受（`s9`），但在只读形参上误接受（`s10`，`D165`）且解构后宿主未置 `Moved`（`r2`、`v05`，`D167`）；`jrt` 不支持（`h04`、`h05`，`D147`） | **按推荐方案 A（与 `match` 同口径）：** 不带 `own` 的 `val (v, n) = t` 按 core/02 §4.1 四分流（`UniqueMove` 为借用绑定，不消耗宿主）；写 `own` 的 `val (own v, n) = t` 要求宿主可消费（否则 `E0211`，修 `D165`）并使宿主整体置 `Moved`（后续用宿主报 `E0201`，修 `D167`）。**若选方案 B（整体消费）：** 结构体与元组的不带 `own` `val` 解构一并改为整体消费。两种方案均须补 `jrt` / `gen.ts` 的 `val` 解构（`D147`，§6、§7） |
| 借用与冻结：`v[0].p0` 取分量期间冻结 `v` | 字段路径规则（core/03 §3.3，规则引用，未单独探测） | 同 |
| 视图来源：`t.p0`（`t: (str, i64)`）带着 `t` 的来源 | 字段路径规则（core/03 §2，规则引用，未单独探测） | 同；`(s.as_str(), 1)` 装视图的现行规则（`E0207`，`g05`）不变 |
| `t?.p0`（`t: (A, B)?`）得到 `A?` | 接受（`h02` r4：`s?.a`） | 同 |
| `h.p0`（`h: heap (A, B)`）自动脱壳 | 接受（`h02` r5：`h.a`） | 同 |
| 越界 `t.p5`（`t: (A, B)`） | **`E0339`**：“类型 `S` 没有字段或成员 `c`”（`h01`） | **`E0339`**：“类型 `(A, B)` 没有字段或成员 `p5`” |
| 方法调用 `t.eq(u)` | 结构体按自动合成的 `Eq` 提供 `eq` | 元组 `.eq()` 今天 `E0348`（`d03`），落地后随字段查找一起得到类型；是否放开作为方法调用见待裁定第 3 项（推荐 3A：保持 `E0339`，元组没有方法，`==` 才是它的入口） |

### 4.4 参数包的界线

- **只用于 `@builtin` 声明：** `<...T>`、`pub ...p: T` 出现在**没有 `@builtin` 属性的声明**里（`fn`、`struct`、`enum`、`impl`、`trait`、`type`、闭包），报 **`E0117`**（原 `v1` 预定的 `E0115` 现已被 `D198` 占用，按 `next/08` 顺延；建议名 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`）：“可变个数泛型参数 `...T` 只能用于内建声明与 `@spin`”。“用户代码写不了 `@builtin`”今天已由 `E0112` 保证（`i01`），所以这条检查**只需要认“声明有没有带 `@builtin`”**，不需要再判 `ownerPkg`。
- **普通泛型不是参数包：** `fn f<A, B>(t: (A, B))` 照常可用（实测 `a03`）。`A`、`B` 是两个普通类型形参，元组类型的个数在**写法里固定为 2**，不依赖包；本提案不改普通泛型对元组类型的任何处理（含 `satisfiesTrait` 对 `TypeTuple` 的按分量归纳）。
- **与值层变参 `...xs: T` 的关系：** 只共享记号 `...`。值层变参今天只解析与名字绑定、不实现语义（§1.4）；它的语义（是不是同质、元素个数怎么传、`xs` 的类型）与本提案无关，**本提案不碰**。将来实现值层变参时，要避免把它与类型层的包混为一谈：包展开发生在声明层，值层变参发生在调用层。
- **错误恢复：** `E0117` 报在 `...` 记号上；报完后按“没有包”继续（忽略该形参或字段），不让后续出现连环的“类型形参未声明”。

### 4.5 `@spin` 预留

- 预留：参数包后期开放给 `@spin`（编译期元编程，[`P-30`](../../specs/proposal/spin_metaprogramming_proposal.md)、[`P-07`](../v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)、[`P-16`](../../specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)）。接口位置：`E0117` 的判据是“不在内建声明、也不在 `@spin` 展开体里”；第一步 `@spin` 不开放，所以这一条只是在文案里写“与 `@spin`”，判据里没有第二个分支。
- **不设计 `@spin` 侧的展开语义**（包长度查询、按下标取类型、遍历包）。现行 `@spin` 文法 A.7 没有引用 `...`；将来 `@spin` 要用包时，由元编程侧的修订回头引用本提案的 `PackGenericParam` 与展开规则（§4.1）。

### 4.6 所有权、布局、`type_id`、`Eq` / `Ord` / `Hash` / `Default` / `Clone`

- **所有权分类：** `Structural(T0, …, Tn-1)` 按分量归纳（core/01 §7、next/10 表 1 已经这样写），`predicates.ts` 的 11 处 `TypeTuple` 分支已按分量归纳，**不变**。
- **布局：** core/01 §3 默认布局对结构体按 $(-\text{alignof}, \text{gcrank}, i)$ 排序，“元组与枚举变体载荷同规则”。`type_id.ts` 里元组（第 **560** 行）和结构体（第 **613** 行，无 `@repr(C)`）都调 `evalReorderedLayout`，所以**声明成“字段按声明序 `p0, p1, …` 的结构体”与今天的元组布局按构造相同**。`layout = "fields"` 的内建声明不能带 `@repr(C)`，元组也没有 `@repr`，不会走 `evalFieldsLayout`。落地时用 `type_id` 差分验证（§8）。
- **`type_id`：** 键仍是 `(A,B)` 形式（`type_id.ts` 第 **448** 行 `layoutInstKey`，`TypeTuple` 分支在第 **463** 行），**零变化**。
- **`Eq` / `Ord` / `Hash` / `Default` / `Clone` 与 `TEMP(T12)`：** 按分量递归合成，Ord 字典序，Hash 先混入个数再按序折叠（next/01 §1.2 第 2 条，已有）。当前 `decl_check/bounds.ts` 第 **561～582** 行标有 `// TEMP(T12)`（`P31-2` 新增了 `Default`、`Clone` 分支）：
  1. 第 **564** 行仍硬编码 8 个分量上限（`d04`、`v02`：9 个分量作 `<K: Eq>` / `<T: Default>` 实参报 `E0515`）。规范没写、实现里有；待裁定第 1 项建议去掉该上限（同批关闭 `D153`）。
  2. `T12` 的台账退役条件写明“待 `P-29` 将 `Tuple<...T>` 的 5 个 `impl` 块并入 `scalars.jni` 后删除本分支”，这与待裁定第 3 项（第一步是否对 `Tuple<...T>` 开放 `<...T: Trait>` 包约束及内建 `impl`）直接联动，见待裁定第 3 项的 3A / 3B 对比。
- **`jrt` 值表示：** `rec` + 字段名 `"0"`、`"1"`（与定长数组同一种表示）不变；`t.pN` 在 `gen.ts` 里按接收者的类型是元组映射到字段 `"N"`。**不把 `jrt` 的字段名改成 `"p0"`**：定长数组的 `drainAt`、`for own` 消费等依赖数字字段名，两者共用同一种表示；这是实现选择，评审可以否决（待裁定第 9 项）。

### 4.6a 与 `P-33`（自动标记特征）及 `D233`（视图字段只读）的关系

`v1` 之后，Wave 0 合入了 **`P-33`**（`NonView`、`Boxable` 与 `G-32`“视图不属于 `TrivialCopy`”，另增补 §9 `ArenaStorable: TrivialCopy` 随 `S2.3-1` 落地）与 **`D233`**（`P-07` 附录 I 的 S4 选项 a：只读视图转存或经结构体转手后不可写，视图字段一律只读）。在 `ac8d0abe` 上逐项核对并实测（`v01`～`v04`）：

1. **`Tuple<...T>` 与 P-33 自动标记特征（按分量结构归纳，与结构体完全一致）：**
   - `decl_check/bounds.ts` 第 423～454 行对全部 `AUTO_MARKER_TRAITS`（当前 7 项：`NonView`、`Boxable`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`；`S2.3-1` 后增 `ArenaStorable`）直接走 `predicates.ts` 的 `evalAutoMarker` 单源结构递归，**不走第 564 行的 8 元上限分支**；
   - `NonView`（`¬IsView`）：`isView` 对 `TypeTuple` 取 `orAny`——当且仅当全部分量非视图时元组满足 `NonView`（实测 `v01`：`(i64, bool)` 通过，`(str, i64)` 报 `E0515`，泛型 `(A, B)` 缺 `A: NonView` 报 `E0515`；`Vec<(str, i64)>` 报 `E0203`）；
   - `Boxable`（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable ∧ ¬TypeResult`）：元组本身不是引用构造器 / 可空 / Result，故 `Boxable((T0, …, Tn-1))` 归约为 `NonView((T0, …, Tn-1))`——分量允许是 `heap U` 或 `U?`（实测 `v01`：`(heap i64, i64)` 满足 `Boxable`，与具名 `struct S { a: heap i64, b: i64 }` 包装同构），仅拒绝含视图分量的元组（`(str, i64)` 报 `E0515`）；
   - `TrivialCopy`（`G-32` 已定视图不属于 `TrivialCopy`，`TrivialCopy: NonView`）：`classifyStorage` 对 `TypeTuple` 取 `combineStorage`，全部分量为 `TrivialCopy` 时满足（实测 `v01`：`(i64, bool)` 通过，`(str, i64)` 与 `(Vec<i64>, i64)` 均报 `E0515`）；
   - `SharedValue` / `UniqueMove` / `Send` / `Sync` 与后续 `ArenaStorable`（`predicates.ts` 第 501 行已有 `case "TypeTuple": return andAll(t.items.map((i) => arenaStorable(ctx, i)))`）：均按分量结构归纳，与“把元组视为字段为 `p0: T0, …, pn-1: Tn-1` 的结构体”完全等价。
2. **`t.pN` 是视图字段时的 `D233`（S4 选项 a）只读规则（与结构体完全一致）：**
   - `D233` 落地后，结构体中存放的视图字段一律只读（`core/02 §3.5`：“视图路径默认只读”）：即使宿主是 `var w: W` 或 `mut w: W`，对视图字段指向的目标写入（`w.s[0] = 1`）或作为 `mut` 交出（`write_slice(mut w.s)`）一律报 **`E0106`**，而覆写字段槽本身（`w.s = b`，满足寿命规则时）仍允许（实测 `v03`）；
   - 元组分量 `t.pN` 复用同一条字段路径规则：当 `t: ([]i64, i64)`（即使 `var t` 或 `mut t`）时，`t.p0[0] = 1` 与 `write_slice(mut t.p0)` 均按 S4 报 **`E0106`**（现状 `v04` 因 `t.p0` 类型推不出，前者同时报保守 `E0106 + E0348`、后者报 `E0348`；落地后唯一报 `E0106`），覆写字段槽 `t.p0 = b` 同结构体规则。
3. **结论：** P-33 与 `D233` 均与“`Tuple<...T>` 声明为结构体、`t.pN` 全部复用结构体字段规则”**完全一致，无冲突**，不需要为此新增待裁定项。

### 4.7 元组模式的语义

- **`val (a, b) = e`（绑定方式见待裁定第 10 项，同时覆盖结构体与元组）：** 不可反驳模式（next/00 §2.1 第 213 行已写）；子模式也须不可反驳，否则 `E0320`。元数不符（`val (a, b, c) = t`，`t` 是二元组）报 `E0319`（“位置模式个数不符”，该码的登记文字已经包含这一类）。
  - **推荐口径 A（与 `match` / `if is` / `for` 及结构体现状同口径，且与 `next/00 §2.1` 第 211 行一致）：**
    - 不带 `own` 的分量（如 `val (v, n) = t`）按 `core/02 §4.1` 四分流：`UniqueMove` 分量（如 `Vec<i64>`）得到**借用绑定**（三禁忌：禁 `own` / `mut` / 逃逸，绑定存活期间锁定宿主 `t`），不移交所有权，宿主 `t` 仍可读；`TrivialCopy` 按位复制、`SharedValue` 自动 `retain`、视图按位复制并继承 `Origin`（均不锁宿主）。
    - 带 `own` 标记的分量（如 `val (own v, n) = t`）为消费型模式绑定，按 `core/02 §4.3`（F3）：前提是宿主 `t` 本身可消费（`own` 形参、`var`/`val` 局部拥有值、临时值等；只读 / `mut` 形参或借用绑定报 **`E0211`**，关闭 `D165`），绑定后**宿主整体置 `Moved`**，此后读宿主（如 `t.p1`）或再解构报 **`E0201`**（关闭 `D167`）。若宿主含多个 `UniqueMove` 分量而同一条 `val` 解构中已有某分量写了 `own`，其余 `UniqueMove` 分量不得再作为借用绑定引用已 `Moved` 的宿主——须一并写 `own` 或用 `_` 丢弃（落地时与结构体 `val H2 { own a, b } = h` 同口径检查）。
  - **备选口径 B（不带 `own` 也整体消费）：** `val (v, n) = t` 与结构体 `val H { v, n } = h` 一并把不带 `own` 的 `val` 解构定义为整体消费（所有分量各成新根、宿主整体置 `Moved`，不可消费宿主报 `E0211`），作为 `E0211` 总规则在 `val` 解构处的显式例外；详细对比与 `core/02` 改法见待裁定第 10 项。
- **`match t { (a, b) -> … }` / `if t is (a, b)` / `while`：** 元组模式按分量对子模式匹配，不带 `own` 按 `core/02 §4.1` 四分流，`own` 绑定按 `core/02 §4.3`（含守卫与 `&&` 链规则及作用域位置限制，`D156` / `D158` / `D159`）。**穷尽性：** next/00 §5.2 现行规则把“切片 / 元组 / 数组……”列为非有限域，要求有 `_` 通配或不可反驳绑定臂；元组模式不改这条——全是不可反驳子模式的元组臂（`(a, b)`、`(_, _)`）算不可反驳臂，带字面量或变体子模式的臂不计入穷尽，缺通配报 `E0337`。更精细的“按分量乘积判穷尽”留给后续（待裁定第 6 项）。
- **`for (a, b) in v`（m4 补齐语义）：** 元素类型是二元组的容器（`Vec<(A, B)>`、`[N](A, B)`、`[](A, B)`）上：
  - **借用遍历 `for (a, b) in v`：** 各分量按 **`core/02 §4.1` 四分流**——`UniqueMove` 分量为借用绑定（禁 `own` / `mut` / 逃逸），`TrivialCopy` 按位复制，`SharedValue` 自动 `retain`，视图按位复制并继承源 `Origin`；整个循环期间按 `core/02 §4.4` 迭代冻结公理锁定容器 `v`（禁止结构修改，报 `E0202`）。
  - **消费遍历 `for own (a, b) in own v`：** 按 **`core/02 §4.5` “两处 `own` 同时出现”**——元素侧与容器源侧的 `own` 必须同时出现或同时省略，只写一处报 `E0211`；消费遍历下整个元组元素从容器移出，`a`、`b` 各成循环体内的拥有新根（支持再 `own` 移交），源容器 `v` 在循环入口置 `Moved`。
- **`for i, x in c.enumerate()` 不变：** 它是 `for` 对“二元负载 `iter fn`”的特殊绑定，**不产生元组值**（§1.3）；`for (i, x) in v.enumerate()` 仍报 `E0345`（单绑定接二元负载，同 `b08b`）。把 `enumerate` 改成真正产出元组、让 `for (i, x)` 成为它的写法，属于 `P-23` 的后续，不在本提案。
- **元数 1 与 0：** `(p)` 是分组；`()` 作模式不收（`E0105`）。

### 4.8 `library/builtin/scalars.jni`、`next/10` 与 `builtin-sync`

P-31 落地后，内建真值源方向已倒转为 **`library/builtin/*.jni` 唯一手改 → `builtin-sync` 生成三件套**（`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`、回填 `docs/design/specs/next/10_builtins_registry.md` 起止标记内的四张汇总表）：

- **`library/builtin/scalars.jni`（唯一手改源）：**
  1. §1 类型文档表第 12 行从 `` `(T1, T2, ...)` `` 改为与 `[]T, Slice<T>` / `T?, Nullable<T>` 同形：`` `(T0, T1, ...)`, `Tuple<...T>` ``，说明写“匿名积类型构造器（内部关联非公开 `Tuple<...T>`，分量名 `p0, p1, …`，个数 `>= 2`，直接引用 `Tuple` 报 `E0339`）”；
  2. §4 声明蓝图第 5 节（`Slice<T>`、`Array<T, const N: isize>`、`Nullable<T>` 并列处）手写：
     ```jenny fragment
     @builtin(type_ctor, syntax = "(T0, T1, ...)", ownership = "Structural", layout = "fields")
     struct Tuple<...T> {
       pub ...p: T,
     }
     ```
     （若待裁定第 3 项选 3B，同处补写 `Tuple<...T>` 的 5 个条件 `impl` 块以退役 `T12`；若选 3A 则不写 `impl` 块。）
- **`builtin_sync.ts` 要改什么（在 `ac8d0abe` 读代码核实）：**
  1. 删去 `builtin_sync.ts` 第 **1225～1238** 行硬编码的匿名元组登记（`const tupleDoc = lookupDocRow(..., "(T1, T2, ...)")`），改为和其他 `type_ctor`（`Slice` / `Array` / `Nullable`）一样，经第 1271 行的 `item.kind === "StructDecl"` 通用分支从 `scalars.jni` 自动收集；
  2. `formatDeclTypeName`、`formatOwnershipLabel` 与 `deriveStructLayout` 支持 `isPack` 参数包形参和 `isPack` 字段，自动渲染出 `` `(T0, T1, ...)`, `Tuple<...T>` ``、`Structural(T0, T1, ...)` 与布局摘要；
  3. `INTERNAL_BUILTIN_TYPES`（第 890 行）按非 `pub` 的 `type_ctor` 自动收入 `Tuple`，同步进 `builtins.gen.ts`；`builtins_ast.gen.ts` 自动收入 `StructDecl Tuple<...T>`；`next/10` 表 1 由 `builtin-sync` 自动回填，禁止手改；
  4. **解析顺序前提：** `rd_parser.ts` 必须先认 `<...T>` 与 `pub ...p: T`，否则 `builtin-check` 对 `scalars.jni` 的无特例解析会失败。
- **`builtin-check` 新增校验：** 除现行的 `.jni` 零诊断解析、`@builtin` 封闭 Schema、三件套字节级一致外，新增一条：带 `...T` 包形参的 `StructDecl` 必须有且只有一个匹配的 `...p: T` 包字段（包名一致）。

### 4.9 诊断里元组怎么显示

现状实测（`ac8d0abe`）：`showType` 把元组显示成 `(i64, i64)`（`d09` 的 `E0345`、`d04` 第 1 条 `E0515`），但部分诊断站点调 `typeHeadName` 显示成 `tuple`（`d04` 第 2、3 条 `E0515`、`v01` 第 2 条 `E0515`：“泛型调用 `eq` 的实参类型 `tuple` 不满足…”）。落地后元组有内部名 `Tuple`，**建议一律显示 `(A, B)`**，不显示 `Tuple<A, B>`，也不显示 `tuple`——用户代码里没有 `Tuple` 这个名字，诊断里出现它会让使用者去搜一个不存在的东西（待裁定第 4 项）。

---

## 5. 正反例表

“现状”列都是 **`ac8d0abe`** 上的实测（探针名在括号里，见 `results_current.txt` 与 `messages.txt`）；“落地后”列是按 §3、§4 推出的，**不是实测**，实施时逐行转成语料 / 矩阵格。其中 `val` 解构相关行按待裁定第 10 项的**推荐口径 A** 书写，并括注选 B 时的变化。

### 5.1 逐行

| # | 写法 | 现状（`ac8d0abe` 实测，检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :-: | :-- | :-- | :-- |
| 1 | `return t.p0`（`t: (i64, bool)`） | `E0348`（`b02`） | 接受；`jrt` 返回第 0 分量 |
| 2 | `t.p1.p0`（`t: (i64, (i64, i64))`）、`v[0].p0`（`v: Vec<(i64, i64)>`） | `E0348`（`g06`） | 接受 |
| 3 | `var t` 上 `t.p0 = x` | `E0348`（`b09`） | 接受 |
| 4 | `val t` 或只读形参上 `t.p0 = x` | **`E0106` 与 `E0348` 同时报**（`j03`：只读绑定的检查先于字段类型推导） | 只剩 `E0106`（`s1`、`s7` 结构体同形） |
| 4a | 视图分量写入 `t.p0[0] = 1` / `write_slice(mut t.p0)`（`var t: ([]i64, i64)`，`D233` / S4） | `t.p0[0] = 1` 报 `E0106 + E0348`、`mut t.p0` 报 `E0348`（`v04`） | 均唯一报 **`E0106`**（视图路径默认只读，S4 选项 a；结构体同形：`v03`） |
| 5 | `bump(mut t.p0)`（非视图分量） | `E0348`（`j01`） | 接受 |
| 6 | `own t.p0`（`own t` 形参） | `E0348`（`g03`） | `E0214`（结构体同形：`h03`） |
| 7 | `own t.p0`（只读 / `mut` 形参） | `E0348` | `E0211`（结构体同形：`s4`、`s5`） |
| 8 | `t?.p0`（`t: (A, B)?`） | `E0348`（`g01`） | 接受，类型 `A?`（结构体同形：`h02` r4） |
| 9 | `h.p0`（`h: heap (A, B)`） | `E0348`（`g02`） | 接受（结构体同形：`h02` r5） |
| 10 | `t.p0`（`t: (str, i64)`）带 `t` 的来源 | `E0348`（`j02`） | 接受；返回形参视图合法，局部 `String` 的视图装进元组再返回仍 `E0207`（`g05`，现状已对） |
| 11 | `t.p5`（`t: (A, B)`）越界 | `E0348` | `E0339`：“类型 `(A, B)` 没有字段或成员 `p5`”（结构体同形：`h01`） |
| 12 | `t.0`；数组 `a.0`（`a: [2]i64`） | `E0105`：“`.` 后期望字段/方法名，得到 `0`”（`b01`、`r3`） | **`E0116`**（建议名 `E0116_NUMERIC_MEMBER_ACCESS`）：“元组分量写 `t.p0`；数组 / 切片下标写 `a[0]`”，报 1 条，恢复后继续 |
| 13 | `t.0.1`、`t.1.0` | `E0105`：“…得到 `0.1`”（`b03`） | **`E0116`**，改写提示 `t.p0.p1` / `t.p1.p0`（原型实测） |
| 14 | `t.0 = 5`、`(1, 2).0` | `E0105`（`b10`、`b11`） | **`E0116`** |
| 15 | `val (a, b) = t`（`t: (i64, bool)`，平凡分量） | `E0105`：“期望类型名，得到 `(`”（`b04`） | 接受；按位复制，`t` 仍可用；`jrt` 绑定 `a`、`b`（依赖 `D147`，§7） |
| 16 | `val (a, (b, c)) = t`（嵌套） | `E0105` | 接受 |
| 17 | `val (v, n) = t`（不带 `own`，`t: (Vec<i64>, i64)`，`own t` 或只读形参） | `E0105` | **按待裁定 #10 推荐 A：** 接受，`v` 为借用绑定（禁 `own`/`mut`/逃逸），宿主 `t` 仍可读（结构体同形：`r1`、`s8`）。（若选 B：`own t` 整体消费 `t` 置 `Moved`，只读形参报 `E0211`） |
| 17a | `val (own v, n) = t`（带 `own`，`own t` 形参） | `E0105`（`v06`） | 接受：`v` 获得所有权、宿主 `t` 整体置 `Moved`（core/02 §4.3 F3；结构体同形：`s9`） |
| 18 | `val (own v, n) = t`（带 `own`，只读 / `mut` 形参） | `E0105` | **`E0211`**（宿主只是借用，没有可移交的所有权；同步修复结构体同形 `val H { own v, n } = h` 当前误接受的漏洞 `s10` / `D165`，对齐 `match` / `is` 的 `E0211` `s11`） |
| 18a | **M2 结构体反例：** `val H { own v, n } = h` 后读 `h.v.len()` / `h.n`，或再解构 `val H { v: own v2, n: n2 } = h` | **零诊断接受**（`r2`、`v05`，台账 `D167`） | **`E0201`**（使用已 `Moved` 的宿主 `h`；修 `D167`，防 `D147` 落地后 `jrt` 触发 `READ_MOVED` / `DOUBLE_DROP`） |
| 18b | **M2 元组反例：** `val (own v, n) = t` 后读 `t.p1`，或再解构 `val (own v2, n2) = t` | `E0105`（`v06`） | **`E0201`**（使用已 `Moved` 的宿主 `t`） |
| 19 | `val (a, b, c) = t`（二元组，元数不符） | `E0105` | `E0319`（位置模式个数不符；该码已覆盖） |
| 20 | `val (1, b) = t`（可反驳子模式） | `E0105` | `E0320` |
| 21 | `val (a) = t`（单元素圆括号） | `E0105` | 分组：绑定 `a`，类型是 `t` 的类型（原型实测） |
| 22 | `match t { (a, b) -> a }` | `E0105`（`b05`） | 接受（不可反驳臂，不需通配） |
| 23 | `match t { (a, true) -> a }`（缺通配） | `E0105` | `E0337`（元组是非有限域，next/00 §5.2） |
| 24 | `match t { (a, true) -> a  _ -> 0 }` | `E0105` | 接受 |
| 25 | `if t is (a, b)`、`if t is (a, b) && b` | `E0105`（`b06`） | 接受；`own` 绑定按 core/02 §4.3 的守卫与 `&&` 链规则 |
| 26 | `for (a, b) in v`、`for own (a, b) in own v`（`v: Vec<(Vec<i64>, bool)>`） | `E0105`：“期望迭代变量名，得到 `(`”（`b07`） | 接受；借用遍历各分量按 core/02 §4.1 四分流且冻结 `v`；消费遍历按 core/02 §4.5 要求两处 `own` 同时出现（单边 `own` 报 `E0211`） |
| 27 | `for (i, x) in v.enumerate()` | `E0105` | `E0345`（单绑定接二元负载，现行规则；同形的 `for t in v.enumerate()` 今天就是 `E0345`，`b08b`） |
| 28 | `for i, x in v.enumerate()` | 接受，`jrt` 通过（`b08a`） | **不变** |
| 29 | `fn f(x: ())`（类型位 `()`） | **零诊断**（`c01`） | `E0105`（建议；待裁定第 2 项） |
| 30 | `fn f() -> ()` | 只报 `E0336`（`c03`），`()` 被接受 | `E0105` |
| 31 | `val u: () = ()`、`return ()` | `E0105`：“空分组 `()` 不是表达式（元组至少一个元素）”（`c02`、`c05`） | `E0105`，**文案改成“`()` 不是类型也不是表达式；无值写 `void`”**（现行文案“至少一个元素”与规范“至少两项”不符） |
| 32 | `(i64)`、`(5)` | 分组（`d06`） | **不变** |
| 33 | 用户 `fn f<...T>(x: i64)` | `E0105`：“期望类型形参名，得到 `...`”（`e02`） | **`E0117`** |
| 34 | 用户 `struct S<...T> { pub ...p: T }`、`impl<...T>`、`trait Tr<...T>`、`fn f<A, ...T>` | `E0105`（`e03`） | **`E0117`**，每个声明 1 条 |
| 35 | `<...T: Eq>`（带约束） | `E0105` | `E0105`（按待裁定 #3 推荐 3A；若选 3B 则仅 `@builtin` 蓝图允许） |
| 36 | `<...T, A>`（包不在最后）、`<...A, ...B>`（两个包） | `E0105` | `E0105` |
| 37 | 值层变参 `fn sum(...xs: i64)` | 解析通过，使用即 `E0348` / `E0346`（`e01`） | **不变**（本提案不碰） |
| 38 | 用户写 `Tuple<i64, bool>` | `E0347`（未声明，`f01`） | **`E0339`**：“编译器内部哨兵类型 `Tuple` 不允许在用户源码中直接引用”（与 `Array` 同，`f02`） |
| 39 | 用户声明 `struct Tuple { x: i64 }` | 接受（`k01`） | `E0317`：与全局内建类型重名（与今天的 `struct Array` 同，`k01`）。全库没有用户代码声明 `Tuple`（只有 `library/archive/v2.0_std/` 的历史文件，不进检查） |
| 40 | 用户写 `@builtin(…) struct Mine<T0, T1>` | `E0112`（`i01`） | **不变** |
| 41 | 9 个分量的元组作 `<K: Eq>`（`d04`）或 `<T: Default>`（`v02`）实参 | `E0515`（`d04`、`v02`） | 接受（若待裁定第 1 项选 A，同批关闭 `D153`） |
| 42 | 12 个分量的元组构造 / 返回 | 接受，`jrt` 通过（`d05`） | **不变** |
| 43 | `val t: (i64, bool) = (1, true)` 与整体传递、`Vec<(i64, bool)>`、`T ! E` 的 ok 值、`[2](i64, bool)`、枚举载荷；P-33 自动标记（`NonView`/`Boxable`/`TrivialCopy`/`Send`/`Sync`） | 接受，违例标记报 `E0515`（`a01`～`a07`、`g11`～`g13`、`v01`） | **不变** |

### 5.2 元组 × 参数三态 × 分量操作

结构体同形的现状实测（`s1`～`s11`、`h02`、`r1`、`r2`、`v03`、`v05`）作为参照；元组落地后与结构体逐格相同，实施时按这张表转成矩阵格（并入 E29 / E28 的元组族）。下表 `val` 解构三列按待裁定第 10 项的**推荐口径 A** 填写（若选 B，则“不带 `own`”一列与“带 `own` 标记”一列合并为整体消费）：

| 宿主形态 | 读 `t.p0` | 写 `t.p0 = x` | `own t.p0`（`Vec` 分量） | `val (a, b) = t`（不带 `own`，`a` 为 `Vec`） | `val (own a, b) = t`（带 `own` 标记） | `val (own a, b) = t` 后读宿主 / 再解构（M2） |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 只读形参 `t: (A, B)` | 接受（`s6`） | `E0106`（`s1`） | `E0211`（`s4`） | 接受：`a` 借用绑定（`s8`） | `E0211`（落地修 `D165`；结构体今天误接受 `s10`） | —（解构本身已报 `E0211`） |
| `mut` 形参 | 接受 | 接受（`s2`） | `E0211`（`s5`） | 接受：`a` 借用绑定 | `E0211`（同上） | —（解构本身已报 `E0211`） |
| `own` 形参 / `var` 局部 | 接受 | 接受（`s3`） | `E0214`（`h03`） | 接受：`a` 借用绑定，宿主仍可读（`r1`） | 接受：`a` 获所有权，宿主整体 `Moved`（`s9`） | **`E0201`**（落地修 `D167`；结构体今天零诊断 `r2`、`v05`） |
| `val` 局部（拥有值） | 接受 | `E0106`（`s7`） | `E0214`（独占宿主） / `E0211`（借用来源） | 接受：`a` 借用绑定 | 随宿主可消费性（拥有值接受置 `Moved`，借用源报 `E0211`） | 拥有值消费后 **`E0201`** |
| `(A, B)?` 可空 | `t?.p0` 接受（`h02` r4） | 先窄化 | 先窄化 | 先窄化 | 先窄化（`some(own t)` 或 `some((own a, b))`） | 消费后 **`E0201`** |
| `heap (A, B)` | `h.p0` 接受（`h02` r5） | 接受（可写根） | `E0216`（`heap` 不隐式解引用移出，需 `own *h` 后整体拆盒） | —（须先 `*h` 显式解引用） | —（须先 `own *h` 消费拆盒） | — |

注：① 视图分量（如 `t: ([]i64, i64)` 的 `t.p0`）在**上述全部宿主形态**下经 `t.p0[0] = x` 写入目标或 `mut t.p0` 交出均按 `D233`（S4 选项 a）报 **`E0106`**（`v03`、`v04`）；② “先窄化”“`E0216`”两格是按现行规则推出，未用元组实测——元组今天没有字段。

---

## 6. 落地触点清单

**规范卷与内建真值源**

| 位置 | 改什么 |
| :-- | :-- |
| `next/00` 附录 A（真值源，`grammar-sync`） | §3.1 的产生式：`GenericParam`、`FieldDecl`、`BaseType` 元组 / 分组、`Pattern`、`ForStmt`；注释里同步“`()` 不再是类型”；`grammar-sync` 重生成 `GRAMMAR_CHECKLIST.md`、`jenny_grammar.spec.ts`、`index.gen.ts`，`grammar-check` 零漂移。**产生式计数同步（m5）：** 当前 `ac8d0abe` 实测 `jenny_grammar.spec.ts` 为 **142** 条，本提案新增 `PackGenericParam`、`TuplePattern` 后为 **142 → 144**（若 `P-26` 先落地新增 `VariantField` 则为 **143 → 145**，实施时以落地前基线为准）；必须同批更新 `compiler/src/grammar/production_probes.ts`、`compiler/tests/parser/run_tests.ts`（总数断言与 `coverage_table`）与 `compiler/tests/grammar/run_tests.ts` 的总数断言 |
| `next/00` §2.1 | 解构说明：元组解构 `val (a, b) = t` 的语义指向 `core/02 §4.1` / `§4.3`（与待裁定 #10 一致）；“元组解构”举例保留 |
| `next/00` §5.1、§5.2 | 模式种类加元组模式；穷尽性：元组是非有限域，全不可反驳子模式的臂算不可反驳臂 |
| `core/01` §7 | `.0` / `.1` 改 `.p0` / `.p1`；补“`Tuple<...T>` 是元组的内建声明、字段 `p0, p1, …`、个数 `>= 2`、上限（待裁定 #1）”；写明 `()` 不是类型 |
| `core/01` §1.4（第 81 行）、§3 默认布局 | §1.4 不变；§3 在“元组与枚举变体载荷同规则”处写明元组按声明序 `p0, p1, …` 的结构体处理 |
| `core/02` §3.3、§4.1、§4.3、F1 示例（第 503～504 行） | §3.3 “元组组件”改为引用 `Tuple` 的字段 `pN`；**按待裁定 #10 补齐 `val` 解构规则**——若选 A：§4.1（第 297 行）与 §4.3（第 328、345 行）补 `val` 解构（不带 `own` 按四分流、带 `own` 要求宿主可消费否则 `E0211` 且宿主整体 `Moved` 否则 `E0201`），第 504 行示例改为 `val (own fa, own fb) = pair_val`（或注明平凡分量不写 `own`）；若选 B：§4.1 注明排除 `val`、§4.3 补 `val` 整体消费特例（同时覆盖结构体与元组），第 504 行示例加注特例说明 |
| `next/01` §1.2 第 2 条 | 若待裁定 #1 选 A：写明元组按分量归纳、无个数上限（同批关闭 `D153`） |
| `library/builtin/scalars.jni`（唯一手改真值源，`builtin-sync`） | §1 类型文档表第 12 行改 `` `(T0, T1, ...)`, `Tuple<...T>` ``；§4 第 5 节新增 `@builtin(type_ctor, syntax = "(T0, T1, ...)", ownership = "Structural", layout = "fields") struct Tuple<...T> { pub ...p: T, }`（选 3B 时同补 5 个 `impl` 块）；跑 `builtin-sync` 自动回填 `next/10` 表 1 并重生成 `builtins.gen.ts`、`builtins_ast.gen.ts` |
| `next/08` | 新增 **`E0116`**（建议名 `E0116_NUMERIC_MEMBER_ACCESS`，待裁定 #7；现行，next/00 附录 A、core/01 §7）、**`E0117`**（建议名 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`，next/00 附录 A、next/10）；`E0105` 一行补“`()` 作类型”“参数包形参带约束 / 位置不对”两类；`diag-sync` 重生成 |
| `proposal/` 其他 | `P-17` 内建登记总表里 `(T1, T2, ...)` 一行（“`.0`/`.1` 投影”）改 `.p0`/`.p1` 并指向本提案；`P-23`（`enumerate` 的 `(isize, T)` 负载）加一句“元组声明见 P-29”；`P-16` 的 `TypeKind.Tuple` 反射元数据不受影响，不改；`README.md` 总表同步本提案状态 |
| 其他规范里的 `.0` / `.1` 元组写法 | `scan_spec_reads.ts` 在 `ac8d0abe` 重扫结果：规范围栏里读分量的写法只有 `val (a, b) =`（12 处，`core/02:504` 按待裁定 #10 改，其余 11 处通道端点按 A 需视通道端点 `UniqueMove` 属性在 S3 时同步写 `own` 或随 B 保留）；没有 `t.0` 需要改写的示例 |

**真值源生成物（只能由 `*-sync` 生成，不手改）**

- `GRAMMAR_CHECKLIST.md`、`src/grammar/jenny_grammar.spec.ts`、`src/syntax/index.gen.ts`（`grammar-sync`）。
- 诊断生成物（`diag-sync`，在 `src/frontend/forbid.ts`、`src/diagnostics/registry.gen.ts`）。
- `src/sema/builtins.gen.ts`（`PRELUDE_BUILTIN_NAMES`、`INTERNAL_BUILTIN_TYPES` 加 `Tuple`）、`src/sema/builtins_ast.gen.ts`、`docs/design/specs/next/10_builtins_registry.md` 起止标记内表格（`builtin-sync` 从 `library/builtin/scalars.jni` 生成）。

**编译器**

| 位置 | 改什么 |
| :-- | :-- |
| `frontend/rd_parser.ts` | `parseTypeParams` 认 `...T`；结构体字段认 `pub ...p: T`；类型文法：元组至少两项、`()` 报 `E0105`；`parsePattern` 加元组 / 分组模式；`for` 绑定位置加元组模式（原型没做）；参数包只能是最后一项、至多一个 |
| `syntax/expr_core/index.ts` | `.` 后缀：整数 / 形如 `0.1` 的浮点记号 → **`E0116`**（文案同时给 `.p0` 与 `[0]` 两种改法）并恢复为 `pN` 字段（原型已验证）；`LValue` 同处 |
| `frontend/surface_ast.ts`、`core/ast.ts`、`frontend/ast_printer.ts`、`core/lower.ts`、`frontend/surface_terms.ts` | 新节点 `PatternTuple`；`TypeParam` 加 `isPack`；字段节点加 `isPack`；打印、降低、术语提取同步。**全仓构造 / 浅拷贝同类节点的 grep 触点清单**（防复制丢键，[SOP](../../../rules/implementation_sop.md) §4.2 第 3 项）实施时逐个列 |
| `verify/decl_check/`（18 模块目录） | ① `member_access.ts`：内建 `Tuple` 的字段查找——`TypeTuple` 的 `pN` 取第 N 个分量类型，越界 `E0339`；② `patterns.ts`：`PatternTuple` 的类型检查、元数 `E0319`、可反驳性 `E0320`、穷尽性 `E0337`；③ `bounds.ts`：去掉第 564 行的 8 个分量上限（待裁定 #1，关闭 `D153`），`TEMP(T12)` 处置随待裁定 #3；④ `decl_rules.ts`：**`E0117`**（包出现在无 `@builtin` 的声明里）、`()` 类型的 `E0105`、`INTERNAL_BUILTIN_TYPES` 命中 `Tuple` 的 `E0339`；⑤ `type_utils.ts` / `check.ts`：`showType` 与诊断实参显示统一为 `(A, B)`（待裁定 #4） |
| `verify/borrow_cfg/build.ts`、`verify/ownership_checker.ts` | `patternBinds` 加 `PatternTuple`（与 `variantIndex` 同类的“元组分量”选择器）；字段路径 `pN` 走现有字段路径（含 `D233` S4 视图字段只读、`E0214` 部分移出），不开特例；**`val` 解构复用 `match` / `is` 的 `own` 绑定消费路径**：校验宿主可消费性（报 `E0211`，关闭 `D165`）并将宿主整体置 `Moved`（后续读宿主或再解构报 `E0201`，关闭 `D167`） |
| `sema/type_id.ts`、`verify/predicates.ts`、`verify/type_wellformed.ts` | **不改**（按构造；P-33 标记与布局均已按分量归纳，落地时 `type_id` 差分验证） |
| `sema/builtin_sync.ts` | §4.8 的四点（删硬编码匿名元组条目、改从 `scalars.jni` `StructDecl` 收集、支持 `isPack`、校验包形参与包字段配对） |
| `backend/js/gen.ts` | `.pN` 在元组类型接收者上映射到字段 `"N"`；`pat()` 加元组模式描述；`val` 解构（`declareMatches` 的 `val` 版本，关闭 `D147`）；`for` 元组模式 |
| `runtime/jrt.ts` | `Pat` 加 `tuple` 种类（按位置匹配 `rec` 的 `"0"`、`"1"`…）；值表示不变 |
| `tools/fuzz.ts` | 算子：元组分量读写、`val` / `match` 元组模式、`own` 部分移出与 `own` 解构后重用；不加就测不到本提案新增的路径 |
| `tools/soundness_matrix.ts`（E28 / E29） | §5.2 的元组族；`CMP/tup/` 的元素维度已有（`D144`） |
| `src/grammar/production_probes.ts`、`tests/parser/run_tests.ts`、`tests/grammar/run_tests.ts` | 补 `PackGenericParam`、`TuplePattern` 识别谓词、`coverage_table` 条目与产生式总数断言（m5） |

**语料与测试**

- 新增：§5.1 的每一行转成 `spec_corpus` 正反例（`E0105` 的 `()` 与参数包位置、`E0116`（含元组与数组 `a.0`）、`E0117`、`E0319`、`E0320`、`E0337`、`E0339`、`E0214`、`E0211`（含结构体与元组 `D165`）、`E0201`（含结构体与元组 `D167`）、`E0106`（含视图分量 S4）各补）；`exec_tests` 补结构体与元组 `val` 解构 / `match` / `for` 的返回值断言与所有权（解构后宿主 `Moved`、不泄漏、不重复析构）；`jrt_tests` 补元组模式匹配。
- 改写：现有 38 个含元组的语料文件不读分量，**不需要改**；`E0105` 语料里把元组读分量当作解析失败的反例（如果有）要翻转，实施时 grep 核对。
- 诊断文案：`E0105` 的 `()` 文案（§5.1 第 31 行）。

---

## 7. 实施拆分

**第一步（一个切片，与 `D134`、`D153` 同批，关闭 `D134`、`D153`、`D165`、`D167`，并解决 `D147` 中 `val` 解构部分）：** `...T` 参数包（解析 + `E0117`）+ `Tuple` 声明（`scalars.jni`、`builtin-sync`、`next/10`）+ `t.pN` 字段访问 + 元组模式（`val` / `match` / `is` / `for`）+ `t.0` / `a.0` 专用码 `E0116` + `()` 报错 + 去掉 `bounds.ts` 8 元上限（`D153`）+ `val` 解构所有权修复（`D165`、`D167`）+ `val` 解构的 `jrt` 支持（`D147` 的 `val` 解构部分；`D147` 另含的栈闭包 `own` 捕获若未同步落地则继续保留开放）。规范、真值源、生成物、编译器、语料同批切换（铁律 3）。

**第二步：** 随 `@spin` 回归开放参数包（不在本提案排期；开放时回头修订本提案的 §4.4、§4.5）。

**排在哪里：**

1. **前置均已满足与当前波次：** `v1` 所列的 `P-27`（`[]? T`）、`P-28`（`*expr`）以及 `P-31`、`P-32`、`P-33`、`D233` 均已验收并合入 `develop`；按用户 2026-11-22 确认的 [`s2_closure_execution_plan.md`](../../../plan/archive/s2_closure_execution_plan.md) 四波次排期，本提案第一步排在 **Wave 1 末**，在 `S2.3`（Arena）与 `P-26`（字段可见性，同样修改 `next/00` 附录 A 与 `next/08`）之后串行执行。
2. **不晚于 `S3.3`**（结构化并发与通道，`next/02`）：通道返回一对端点，`val (tx, rx) = channel<T>()` 是规范里读元组分量唯一成规模的用法（§1.5，11 处推演文档示例）；在 `S3.3` 之前落地，`S3.3` 的语料才能直接写这个形态。
3. **依赖与第一步前置修复清单：**
   - **`D147`（`val` 解构 `jrt` 不支持）：** 元组 `val` 解构要 `gen.ts` / `jrt` 支持；结构体 `val P { x, y } = p` 今天就不能运行（`h04`、`h05`）。把 `D147` 中的 `val` 解构部分并入第一步（同一处 `declareMatches` 的 `val` 版本），不另立先行单。
   - **`D165`（`val` 解构的 `own` 绑定不判宿主可消费性，§5.1 第 18 行；台账当前标“待验收线定级”）：** 结构体与元组 `val` 解构走同一路径，第一步一并修复——在 `borrow_cfg/build.ts` 中让 `val` 解构与 `match` / `is` 复用同一条消费型模式绑定前置消费语句，校验宿主可消费性、不可消费时报 `E0211`，并补结构体与元组 `E0211` 反例语料；供验收线在复核时一并定级。
   - **`D167`（结构体 `own` 解构后宿主没有置 `Moved`，§5.1 第 18a、18b 行，M2）：** 与 `D165` 并列为第一步**必须一并修复的前置**——上述同一条前置消费路径在绑定完成后将宿主整体置 `Moved`，使后续读宿主字段或再解构报 `E0201`。由于第一步同步实现 `D147` 的 `jrt` `val` 解构支持，不修 `D167` 会直接导致检查器放行的程序在 `jrt` 中发生 `READ_MOVED` / `DOUBLE_DROP`。
   - **`D153`（`() == ()` 与 `bounds.ts` 8 元上限，m1）：** 随第一步一并关闭（语法层拒绝 `()` + 去掉 `bounds.ts` 第 564 行 8 元上限）。
   - **`TEMP(T12)`（`bounds.ts` 第 561 行，当前全仓唯一在用临时措施）：** 随待裁定第 3 项处置——若选 3B 则第一步并入 `scalars.jni` 后彻底退役 `T12`；若选 3A 则去掉 8 元上限并将 `T12` 转正为按分量归纳规则或延期至第二步开放包约束时退役。
   - **`D164`（字面量元组作比较操作数崩溃 / 误报）：** 与本提案无依赖，但元组变成“有字段的类型”以后，字面量元组参与运算的路径会多走一条，建议先修（小单）。
   - `grammar-sync` 跟 `next/00` 文法变更串行（上面第 1 条）。
4. **建议的检查点：** 第一步做完后 `regress` / `--full` 全绿、E28 / E29 元组族 0 漏报 0 误报、`impact_scan` 的新增接受 / 拒绝能逐条归到 §5.1 的行（判据：新增拒绝只能来自 `()` 类型、`E0117`、`E0116`、`D165` / `D167` 漏洞收口、`Tuple` 同名五类；新增接受只能来自元组读写、模式与去掉 8 元上限）。

---

## 8. 回测反查

按 [回测清单](../../specs/tests/regression_catalog.md) §2 反查（改动落在左列位置时，回测右列公理的 §3 用例与套件）：

| 规范位置（本提案触及） | 公理 | 套件 |
| :-- | :-- | :-- |
| next/00（文法、关键字、优先级）：`GenericParam` / `FieldDecl` / 元组类型 / `Pattern` / `ForStmt` | 按改动的构造 | E1（`grammar-check`）、E4、E5、E6、E8、E12、E13、E14 |
| core/01 §1.4（类型兼容：元组逐分量） | A4 | E16（`E0345` 语料）、E28（`CMP/tup/`、`HT/`） |
| core/02 §2.1、§3.1、§4（借用状态、借用绑定、所有权）：`val` 解构与元组模式的 `own` 绑定、部分移出 | A1、A3 | E9、E10、E13、E14 |
| core/02 §3.5（位置的形成，含 S4 视图字段只读）、§4.7（借用区间表）：字段路径 `pN` | A2、A3、A9、A10、A13 | E9、E10、E14 |
| core/03 §2、§3.3、§3.3a（来源令牌、字段路径、返回与 `mut` 去向）：元组分量取视图 | A4、A6 | E14、E27、E32、E33 |
| next/08（诊断登记）：`E0116`、`E0117`、`E0105` 补充 | 按诊断归属（K0 §6） | E2（`diag-check`）、E11、E16、E29 |
| `library/builtin/scalars.jni` / `next/10`（内建登记）：`Tuple<...T>` | A1、A4、A12 | E9、E16、E25、E26（`builtin-check`） |
| surface/（蓝图）：`scalars.jni` 真值源与生成物 | — | E4、E8、E12、E13 |

具体要重点看的用例：`E16` 里元组相关的 `E0227` / `E0326` / `W0201`（guard 载体元组）与 `E0339-P12`、`P14`、`P16`、`N57`、`N60`、`N62`（`D144` 比较矩阵）、`E0345-P67`、`P69`、`N105`、`N131`、`N183`、`N213`（元组类型兼容）、`E0352-P2`、`N7`（数组元素是元组）、`E0515` 的 P-33 元组标记用例与 `E0106` 的 `D233` 视图字段用例；E28 `CMP/tup/`；`E23` / `E24` 的健全性缺陷必须仍为 0（元组的 `own` 解构是新的移出路径）。

---

## 9. 待裁定项

一次列完，每项给出建议，不替用户选。

| # | 问题 | 选项 | 建议与理由 |
| :-: | :-- | :-- | :-- |
| 1 | **分量个数上限** | A 不设语言级上限；`decl_check/bounds.ts` 第 564 行 `TypeTuple` 分支的 8 个分量上限（规范没写）去掉。B 设上限 N（例如 64），超过时报错并提示改用具名 `struct` | **建议 A。** core/01 §7 只写“至少两项”；`jrt` 无上限（`d05` 12 个分量通过）；`Eq` / `Ord` / `Hash` / `Default` / `Clone` 按分量归纳，没有理由在 8 处截断（今天是 8 个分量通过、9 个 `E0515`，`d04`、`v02`）。说明：决策单 3c 原先建议过 8 元上限，但那是“固定元数族”方案下的代价，改用 `...T` 后不再需要；台账 `D153` 亦建议随本提案一并去掉该上限。选 B 的话需要新开码或用 `E0105` 加文案，并在 core/01 §7 写明 N；建议 N 取 64，理由是再大的元组应该是具名 `struct` |
| 2 | **`()` 作类型 / 模式的报错码** | A `E0105` + 专门文案（“`()` 不是类型也不是表达式；无值写 `void`”）。B 新开码（如 `E0118`） | **建议 A。** 表达式位的 `()` 今天就是 `E0105`（文案还不准，§5.1 第 31 行，顺带改）；`()` 是解析层问题，不增码。方向（报错、提示改用 `void`）用户 2026-11-16 已定 |
| 3 | **参数包能否带约束；对 `Tuple<...T>` 能否写 `impl`；元组有没有方法（与 `TEMP(T12)` 联动）** | A 第一步都不开：`<...T: Eq>` 解析报 `E0105`；`scalars.jni` 里不对 `Tuple<...T>` 写 `impl`；`Eq` / `Ord` / `Hash` / `Default` / `Clone` 仍由 `bounds.ts` 按分量归纳（去掉 8 元上限关闭 `D153`），`TEMP(T12)` 转为正式按分量归纳规则或延期至第二步开放包约束时退役；`t.eq(u)` 报 `E0339`，`==` 才是入口。B 仅在 `@builtin` 蓝图 `scalars.jni` 中开放 `<...T: Trait>` 包约束与 `Tuple<...T>` 的 5 个条件 `impl` 块并由 `BASE_BUILTIN_INDEX` 消费，当期删除 `bounds.ts` 的 `TEMP(T12)` 分支（用户代码仍禁止 `...T`） | **建议 A。** 3B 为当期退役 `T12` 必须立刻解决包约束展开、`BASE_BUILTIN_INDEX.checkBuiltinTraitImplBounds` 对包 `impl` 的匹配以及 `Tuple` 上 `.eq()` / `.cmp()` 方法是否公开，引入复杂度而用户面无新收益；且 `P-24` 目标模式匹配与 `next/01` 实例化模型如何处理包约束是决策单第 3 项第 3 点列明的推演债，留到第二步随 `@spin` 回归一起定更稳妥。若用户优先在 Wave 1 末清零全仓 `T12`，则选 B |
| 4 | **诊断里元组怎么显示** | A 一律 `(A, B)`。B 某些场合显示 `Tuple<A, B>`。C 维持现状（有的诊断显示 `tuple`） | **建议 A。** 用户代码里没有 `Tuple` 这个名字（§4.2），诊断里出现它会让使用者去搜一个不存在的东西；现状 `tuple`（`d04`、`v01`）是类型头名字，不是类型，一并改 |
| 5 | **文法小项** | ① 参数包形参位置：至多一个且必须最后；与 `const` 形参同列表第一步不允许。② `for` 元组模式不带类型标注。③ 分组模式 `(p)` 收不收 | **建议：** ① 如 §3.1；② 不收（类型由容器给出）；③ 收，按“单元素圆括号仍是分组”的口径与表达式 / 类型一致（原型 `val (a) = t` 得到绑定 `a`，§1.6） |
| 6 | **元组模式的穷尽性精度** | A 第一步保守：沿用 next/00 §5.2 的“元组是非有限域，需要 `_` / 不可反驳臂”。B 按分量乘积判穷尽（`(bool, bool)` 四个臂覆盖） | **建议 A。** B 要把有限域穷尽算法扩到乘积类型，工作量与元组读写无关，且 `E0337` 的实现已经分了 5 个子分支；单独立项 |
| 7 | **新码的号与名（`E0114`/`E0115` 已被占用，顺延至 `E0116`/`E0117`）** | ① 数字成员访问（`t.0`、`a.0`）取 **`E0116`**，文案同时提示“元组分量写 `t.p0`；数组 / 切片下标写 `a[0]`”：码名选 **7A** `E0116_NUMERIC_MEMBER_ACCESS`（不带 `TUPLE`）还是 **7B** `E0116_FORBIDDEN_TUPLE_INDEX_SYNTAX`。② 用户代码写 `...T` 取 **`E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`**（备选：复用 `E0109`） | **建议 7A（`E0116_NUMERIC_MEMBER_ACCESS`）+ `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`。** `next/08` 中 `E0114` 已被 `D178` 占用、`E0115` 已被 `D198` 占用，按码族顺延取 `E0116` / `E0117`；`E0116` 是解析层纯语法触发（数组 `a.0`、`r3` 同样命中），不带 `TUPLE` 的码名更准确；`E0109` 受 `--allow-vnext` 放行，放行后用户代码里的包无语义可跑，不适合替代 `E0117` |
| 8 | **第一步的范围** | A 一次做完（§7）：参数包 + `Tuple` 声明 + `t.pN` + 元组模式（含 `for`）+ `E0116` + `()` + 去掉 8 元上限（`D153`）+ `val` 解构 `jrt` 支持（`D147`）+ `D165` + `D167`。B 拆两步：先“声明 + `t.pN` + `E0116` + `()`”，元组模式与 `D147` / `D165` / `D167` 随后 | **建议 A。** 元组模式、`t.pN` 都用同一个字段查找与同一套所有权规则，拆开会让 `D165` / `D167` 在第一步里没有出口；`D134` 与 `D153` 的关闭条件也是一次性的 |
| 9 | **实现选择（评审可否决）** | A `gen.ts` 把元组类型接收者的 `.pN` 映射到 `jrt` 字段 `"N"`，`jrt` 值表示不变。B `jrt` 把元组的字段名改成 `"pN"`（与定长数组分开表示） | **建议 A。** `drainAt`、`for own` 的消费路径、`rt.arr` 对数组与元组共用同一种表示；改名要同时改这些路径和 `jrt_tests` 里的手写值，收益只是“字段名与源码一致”，没有语义收益 |
| 10 | **`val` 解构的绑定方式（M1 新增，同时覆盖结构体与元组）** | **A（与 `match` 同口径）：** 不带 `own` 的分量按 `core/02 §4.1` 四分流（`UniqueMove` 是借用绑定、锁定宿主，不移交所有权；`TrivialCopy` 复制、`SharedValue` retain、视图复制并继承 `Origin`）；写 `own` 的分量才是消费绑定，宿主整体置 `Moved`（`core/02 §4.3`、F3），宿主不可消费时报 `E0211`（`D165`），消费后再用宿主报 `E0201`（`D167`）。**B（不带 `own` 也整体消费）：** `val (v, n) = t` 与 `val H { v, n } = h` 不写 `own` 也直接整体消费，各分量成新根、宿主整体置 `Moved`（不可消费宿主报 `E0211`） | **建议 A。** 理由：① 元组与结构体、`val` 与 `match` / `if is` / `for` 四者语义完全一致，且与 `next/00 §2.1` 第 211 行现行条文（“`val` 解构出的绑定语义同 §5”）一致；② 守住 `core/02 §3.1`“`UniqueMove` 移交须显式 `own`”（`E0211`）的总规则，避免同一模式在 `val` 和 `match` 里语义相反；③ 不破坏结构体现状（`r1`、`s8` 的借用行为不变，只需修 `D165` / `D167`）。**若选 B 的连带影响：** ① 必须把结构体现状 `val H { v, n } = h` 从借用改为整体消费（`r1` 后读 `h.n` 改报 `E0201`，`s8` 含 `UniqueMove` 字段在只读宿主上从接受改报 `E0211`），并额外规定 `val` 解构里再写 `own` 是报 `W0203` 还是禁止；② 必须在 `core/02 §3.1` / `§4.3` 明文登记为 `E0211` 显式 `own` 铁律的唯一例外。<br>**`core/02` 条文与第 503～504 行（原第 483～484 行）F1 示例改法：** ① **选 A**：`core/02 §4.1`（第 297 行）在覆盖名单前补“`val` 解构、”；`core/02 §4.3`（第 328 行表与第 345 行）补 `val` 解构行（借用绑定锁宿主至绑定死亡；带 `own` 消费则宿主整体置 `Moved`，不可消费报 `E0211`，消费后复用宿主报 `E0201`；同一 `val` 解构中已有 `own` 时其余 `UniqueMove` 分量须同写 `own` 或 `_`）；第 504 行示例改为 `val (own fa, own fb) = pair_val  // 组件各成新根，宿主整体 Moved`（若演示平凡分量则注不写 `own` 按位复制）。② **选 B**：`core/02 §4.1`（第 297 行）注明排除 `val` 解构；`core/02 §4.3` 新增“`val` 解构整体消费特例”（覆盖结构体与元组，显式声明为 `E0211` 显式 `own` 例外）；第 504 行示例保留 `val (fa, fb) = pair_val`，注释补注“特例：`val` 解构整消费无需逐分量写 `own`，结构体同口径” |

---

## 附录 A　探针、脚本与数据

全部在 [`docs/tests/2026-11-17_p29_probes/`](../../../tests/2026-11-17_p29_probes/README.md)（说明见其 `README.md`）：

- `cases/`：85 个 `.jn` 探针（`a` 构造与传递、`b` 读分量、`c` `()`、`d` 比较与约束、`e` `...`、`f` 内部名、`g` 所有权与来源、`h` / `s` 结构体对照、`i` 用户 `@builtin`、`j` 补充、`k` 同名声明）。
- `run_all.ts`：对目录里每个 `.jn` 打印检查器结论与 `jrt` 运行结果；`results_current.txt`、`messages.txt` 是起点输出。
- `usage_scan.ts`、`usage_scan_result.txt`：全库元组用量（§1.5）；`scan_spec_reads.ts`、`scan_spec_reads_result.txt`：规范围栏里读分量的写法。
- `proto_parse.patch`、`proto_parse.ts`、`proto_parse2.ts`、`results_proto_parse*.txt`：文法层原型（§1.6、§3.2）。

## 附录 B　评审意见

### B.0 概要

- **评审人 / 日期：** `claude-acceptance`，2026-11-17；评审基线 `24ab2f28`（与 `5ca82b00` 之间没有编译器改动）。
- **留出探针：** [`docs/tests/2026-11-17_p29_review_probes/`](../../../tests/2026-11-17_p29_review_probes/README.md)。
- **结论：须修订到 `v2`。** 2 项 Major、6 项 Minor，没有 Blocker。主体设计（`Tuple<...T>` 声明、`t.pN` 复用结构体字段、参数包只用于内建声明、布局与 `type_id` 零变化）成立。两项 Major 都集中在 `val` 解构的所有权语义上：规范在这里本来就有缺口，提案选了一种写法，但没有登记为待裁定，而且与它自己“全部复用结构体”的原则不一致。

### B.1 现状断言复测

| 项 | 结果 |
| :-- | :-- |
| 作者 85 个探针 | 在评审基线上重跑（`rerun_author_probes.txt`）：`results_current.txt` 里有的 72 个逐行一致；文件缺 `j03`、`k01`、`s1`～`s11` 共 13 个，重跑结果与正文引用一致（见 B.3 m3） |
| 用户裁定引文 | 决策单第 3 项逐字核对：3a `t.p0`、3b A、3c `...T` 只用于内建声明并后期开放 `@spin`、3d A 专用码、`()` 报错并提示 `void`，与卷首、§0、§2 一致；“`()` 用 `E0105` 还是新码由 P-29 提出建议”也照实写进了待裁定第 2 项 |
| 代码事实 | 均属实，行号与本基线一致：`type_id.ts` 第 547 行（元组）与第 600 行（结构体无 `@repr(C)`）都调 `evalReorderedLayout`；`layoutInstKey` 在第 445 行；`predicates.ts` 有 11 处 `TypeTuple`；`satisfiesTrait` 对 `< 1` 或 `> 8` 个分量返回假；`builtin_sync.ts` 的 `type_ctor` 文本在第 1186 行起、`IMPL_HOST_REMAP` 在第 1391 行；`layout = "fields"` 已用于 `Slice` |
| 登记表 | `E0114`、`E0115` 空闲（next/08 第 51 行到 `E0113`）；`E0319` 登记文字含“位置模式个数不符”（第 95 行）；next/00 §5.2 第 371 行把元组列为非有限域 |
| `D164`、`D165` | `d01` / `d08` 的内部错误、`d09` 的 `E0345`、`s10` 接受、`s11` 报 `E0211`，均复现 |

### B.2 Major

#### M1　`val` 解构的绑定方式规范没写，提案默认选了“整体消费”，与结构体现状和 core/02 §4.1 不一致，应登记为待裁定

- **规范现状：**
  - core/02 §4.1“模式载荷按特征四分流”（第 279 行）与 §4.3“`own` 标记的消费型模式绑定”（第 327 行）只覆盖 `match` / `if is` / `guard is` 与 `for` 元素，**没有覆盖 `val` 解构**；
  - 唯一涉及的是 core/02 第 483～484 行的正例 `val (fa, fb) = pair_val  // 组件各成新根，宿主整体 Moved`（F1，“元组解构整消费”）。
- **提案写法：** §5.1 第 17 行 `val (v, n) = t`（`own t` 形参、`Vec` 分量）**不带 `own`** 就“接受，`t` 整体 Moved”，即按 F1 示例把不带 `own` 的 `val` 解构当成消费。
- **三处冲突：**
  1. **与结构体现状不一致：** 结构体 `val H { v, n } = h`（不带 `own`）之后 `h.n` 照样能读，检查器按借用处理（留出 `r1`）；结构体要消费分量写的是 `val H { own v, n } = h`（`s9`、`D165` 的探针都是这种写法）。提案 §2、§4.3 的原则是“元组全部复用结构体”，§5.1 第 17 行却让元组走另一条路。
  2. **与“`UniqueMove` 需要显式 `own`”的总规则不一致：** `val (v, n) = t` 不写 `own` 就把 `Vec` 移走，正是 `E0211` 禁止的隐式移动；`match t { (v, n) -> … }` 按 §4.1 又是借用，同一个模式在 `val` 和 `match` 里语义相反。
  3. **§5.2 表头“`val (a, b) = t`（`own` 分量）”有歧义：** 读不出是“分量是 `own` 类型”还是“写了 `own` 标记”。
- **要求：**
  - 把“`val` 解构的绑定方式”列为待裁定项，同时覆盖结构体与元组；
  - 给出建议，并写清 core/02 要补的条文与第 484 行示例的改法。
- **验收线建议：** 与 `match` 同口径。不带 `own` 的分量按 §4.1 四分流（`UniqueMove` 是借用）；写 `own` 的分量是消费，被匹配值整体置 Moved（§4.3、F3），宿主不可消费时报 `E0211`（`D165`）。第 484 行示例改为 `val (own fa, own fb) = pair_val`，或注明分量是平凡类型。这样元组与结构体、`val` 与 `match` 四者一致。若选“整体消费”，结构体的现状也要一起改，并说明它与 `E0211` 总规则的关系。

#### M2　结构体 `own` 解构后宿主没有置 Moved（新登记 `D167`），第一步要实现 `val` 解构的 `jrt` 支持，必须一并修

- **实测（留出 `r2`）：** `fn f(own h: H) -> i64 { val H { own v, n } = h; return h.v.len() }` 检查器零诊断。`v` 已经把 `h.v` 移走，再读 `h.v` 是使用已移交的值，按 §4.3 F3 宿主应整体 Moved，报 `E0201`。
- **为什么现在看不出来：** `jrt` 不支持 `val` 解构（`D147`），这类程序跑不起来。
- **为什么第一步必须处理：** 提案 §7 第 3 条把 `D147` 并进第一步（“同一处 `declareMatches` 的 `val` 版本”）。`jrt` 一旦能跑 `val` 解构，这个漏洞就会变成被检查器接受的程序在 `jrt` 里 `READ_MOVED` / `DOUBLE_DROP`。元组 `val (own v, n) = t` 走同一条路径（M1 采纳验收线建议时）。
- **要求：**
  - 在 §7 依赖里与 `D165` 并列写上 `D167`，第一步一并修；
  - §5.1、§5.2 补对应的反例行（`own` 解构后读宿主 / 再解构 → `E0201`），结构体与元组各一。

### B.3 Minor

- **m1　漏了 `D153`：** `D153` 是“`() == ()` 被 `E0339` 拒绝，规范没写 0 元组和分量上限”。本提案同时定了 `()` 不是类型（待裁定第 2 项）和分量上限（待裁定第 1 项），`D153` 应随第一步关闭。请在卷首“来源”和 §7 写明。
- **m2　`E0114` 的触发是纯语法的，文案只讲元组：** `.` 后跟整数记号时，解析器不知道接收者类型。`a.0`（`a: [2]i64`，留出 `r3`，今天报 `E0105`）、结构体 `s.0` 落地后都会收到“元组分量写 `t.p0`”，对数组是误导（应写 `a[0]`）。建议文案同时给两种改法：“元组分量写 `t.p0`；数组 / 切片下标写 `a[0]`”。码名也可以考虑不带 `TUPLE`，如 `E0114_NUMERIC_MEMBER_ACCESS`，由用户定。
- **m3　`results_current.txt` 不完整：** 缺 `j03`、`k01`、`s1`～`s11` 共 13 个探针的输出，正文 §1.2、§4.2、§5.1、§5.2 引用了它们。补进去。重跑结果与正文一致，不影响结论。
- **m4　`for` 元组模式的非 `own` 绑定没写语义：** §4.7 只写“按分量解开”。core/02 §4.1 对 `for` 元素绑定已有四分流，建议写明“各分量按 §4.1 四分流”，`own` 版本按 §4.5 的“两处 `own` 同时出现”。
- **m5　产生式个数：** 本提案新增 `PackGenericParam`、`TuplePattern` 两条（142 → 144）；P-26 若先落地还会多 `VariantField`。§6 已提醒同步识别谓词与计数断言，建议写出具体要改的文件：`src/grammar/production_probes.ts`、`tests/parser/run_tests.ts`、`tests/grammar/run_tests.ts` 的总数断言，以及 `coverage_table`。
- **m6　§5.1 第 18 行与 M1 绑定：** “只读形参上 `val (v, n) = t` 报 `E0211`”只有在“不带 `own` 也是消费”的口径下成立。按验收线建议的口径，不带 `own` 是借用，应当接受；写 `own` 才报 `E0211`。随 M1 的裁定改。

### B.4 对 §9 待裁定项的意见

| # | 意见 |
| :-: | :-- |
| 1 | 同意 A（不设上限、去掉 `satisfiesTrait` 的 8 元上限）。决策单 3c 原先建议过 8 元上限，但那是“固定元数族”方案下的代价，换成 `...T` 后不再需要；提案应在理由里点明这一点，免得读者以为推翻了已定的东西 |
| 2 | 同意 A |
| 3 | 同意 A |
| 4 | 同意 A |
| 5 | 同意 |
| 6 | 同意 A |
| 7 | 同意新开两个码；文案见 m2 |
| 8 | 同意 A，并把 `D167`、`D153` 列进第一步（M2、m1） |
| 9 | 同意 A |
| **新增** | **“`val` 解构的绑定方式”**（M1），覆盖结构体与元组，建议见 M1 |

### B.5 修订要求汇总

修订到 `v2`：
- M1：新增待裁定项，并改写 §4.3 “整体解构”一行、§4.7、§5.1 第 17、18 行、§5.2 表头；
- M2：§7 依赖加 `D167`，§5 补反例；
- m1～m6 逐项处理。

每项写进修订对账表（附录 C），修订后由验收线做定点复核。

---

## 附录 C　`v2` 修订对账表

- **修订人 / 日期：** `agy-design`，2026-11-23（交接单 [`T-20261123-p29-v2-revision`](../../../handoff/T-20261123-p29-v2-revision.md)）；
- **重测基线：** `develop` `ac8d0abe`（分支 `P29-v2`，独立工作树）；附录 A、B 正文逐字节未动。

### C.1 附录 B 评审意见处置对账

| 编号 | 级别 | 附录 B 意见要点 | `v2` 处置 | 正文落点 |
| :-: | :-: | :-- | :-- | :-- |
| **M1** | Major | `val` 解构的绑定方式规范没写，提案默认整体消费与结构体现状和 `core/02 §4.1` 不一致，应登记为待裁定 | 新增待裁定第 10 项，同时覆盖结构体与元组，列明候选 A（推荐，与 `match` 同口径按 `core/02 §4.1` 四分流，写 `own` 才消费）与候选 B（整体消费，列出对结构体现状 `r1`/`s8` 的连带改动及与 `E0211` 总规则的关系），给出 `core/02 §4.1`/`§4.3` 与第 503～504 行（原第 483～484 行）F1 示例在 A / B 下各自改法；按推荐口径 A 同步改写正文四处并消除表头歧义 | §0、§1.1、§4.3、§4.7、§5.1（#17、#17a、#18）、§5.2、§6、§9（#10） |
| **M2** | Major | 结构体 `own` 解构后宿主没有置 `Moved`（`D167`），第一步并入 `D147` 必须一并修 | §7 依赖表与 `D165` 并列写入 `D167`（明确不修会在 `jrt` 触发 `READ_MOVED` / `DOUBLE_DROP`）；明确写明 `D165` 在第一步的处置供验收线定级；§5.1（#18a、#18b）与 §5.2 补齐结构体（`r2`、`v05` 实测零诊断）与元组（`v06` 实测 `E0105`）的 `own` 解构后读宿主 / 再解构反例（落地后均报 `E0201`） | §0、§1.2、§4.3、§5.1（#18a、#18b）、§5.2、§6、§7、§9（#8、#10） |
| **m1** | Minor | 漏了 `D153`（`() == ()` 与 8 元上限），应随第一步关闭 | 卷首“来源”与 §7 第一步范围及依赖明确写明 `D153` 随第一步关闭；§9 #1 理由按 B.4 点明决策单 3c 原先 8 元上限是固定元数族代价、换用 `...T` 后不再需要 | 卷首、§4.6、§6、§7、§9（#1、#8） |
| **m2** | Minor | `E0114` 纯语法触发，文案只讲元组误导数组；`E0114`/`E0115` 现已被占用 | 按 `next/08` 顺延取下一空号 **`E0116`** 与 **`E0117`**（注明 `E0114`/`E0115` 已被 `D178`/`D198` 占用）；`E0116` 文案同时给“元组分量写 `t.p0`；数组 / 切片下标写 `a[0]`”两种改法；码名选 `E0116_NUMERIC_MEMBER_ACCESS`（推荐 7A）还是 `E0116_FORBIDDEN_TUPLE_INDEX_SYNTAX`（7B）列入待裁定 #7 | 卷首、§0、§1.2、§3.3、§4.4、§4.5、§5.1（#12～#14、#33～#34）、§6、§7、§8、§9（#7） |
| **m3** | Minor | `results_current.txt` 缺 `j03`、`k01`、`s1`～`s11` 共 13 个探针输出 | 在新基线 `ac8d0abe` 重跑全部 85 个作者探针 + 3 个评审留出探针 + 6 个 `v2` 新增探针，完整写入 `results_current.txt` 与 `messages.txt` 并更新探针目录 `README.md` | 卷首、§1.2、`docs/tests/2026-11-17_p29_probes/` |
| **m4** | Minor | `for` 元组模式的非 `own` 绑定没写语义 | §4.7 补齐 `for (a, b) in v` 各分量按 `core/02 §4.1` 四分流且循环期按 §4.4 冻结容器，`for own (a, b) in own v` 按 `core/02 §4.5` “两处 `own` 同时出现”；§5.1 #26 同步 | §4.7、§5.1（#26） |
| **m5** | Minor | §6 写出产生式计数具体要改的文件并核对当前总数 | 实测 `ac8d0abe` 当前 `jenny_grammar.spec.ts` 仍为 142 条（本提案新增 `PackGenericParam`、`TuplePattern` 后为 142 → 144；若 `P-26` 先落地新增 `VariantField` 则为 143 → 145）；§6 明确列出 `src/grammar/production_probes.ts`、`tests/parser/run_tests.ts`、`tests/grammar/run_tests.ts` 的总数断言与 `coverage_table` | §6 |
| **m6** | Minor | §5.1 第 18 行与 M1 绑定 | 随 M1 改写 §5.1 第 17、17a、18 行：按推荐口径 A，不带 `own` 的 `val (v, n) = t` 在只读/`own` 宿主上均为借用接受，写 `own` 才在只读/`mut` 宿主上报 `E0211`（`D165`） | §5.1（#17、#17a、#18）、§5.2 |
| **B.4** | 意见 | 对 §9 #1/#7/#8 与新增 M1 的意见 | #1 补明决策单 3c 8 元上限背景；#7 同步顺延码号与 m2 文案/码名；#8 纳入 `D153` 与 `D167`；新增 #10（M1） | §9（#1、#7、#8、#10） |

### C.2 新基线（`ac8d0abe` vs `5ca82b00`）重测带来的变化

| 维度 | `v1` 基线（`5ca82b00`） | `v2` 基线（`ac8d0abe`）实测变化 | 正文落点 |
| :-- | :-- | :-- | :-- |
| **85 个作者探针 + 3 个评审探针** | 85 探针结果文件缺 13 个；`r1`～`r3` 在评审目录 | 全部 85 + 3 个探针在 `ac8d0abe` 重跑：**检查器与 `jrt` 结论逐行不变**，补齐缺失 13 个并新增 6 个 `v2` 探针（`v01`～`v06`）共 94 个完整入 `results_current.txt` / `messages.txt` | §1.2、`results_current.txt`、`messages.txt` |
| **全库元组用量** | `compiler/tests/` 1585 文件、27 含元组（49 类型位、36 表达式位）；`library/` 21 文件 | `compiler/tests/` 增至 **2176 文件、38 含元组（74 类型位、40 表达式位）**，`library/` 22 文件（0 元组）；规范围栏 180 文件（仍 5 文件 10/8），读分量仍 12 处 `val (a, b) =`（`core/02` 移至第 **504** 行） | §0、§1.5、`usage_scan_result.txt`、`scan_spec_reads_result.txt` |
| **`P-31` 内建真值源倒转** | `next/10` 手改 → `builtin-sync` 生成 `scalars.jni`（第 1186 行起、`IMPL_HOST_REMAP` 第 1392 行） | `library/builtin/*.jni` 已成唯一手改真值源，`builtin-sync` 生成 `builtins.gen.ts`、`builtins_ast.gen.ts` 并回填 `next/10` 表 1；匿名元组现由 `builtin_sync.ts` 第 1225～1238 行硬编码登记 | 卷首、§0、§1.1、§2、§4.1、§4.8、§6 |
| **`fix-1118` 拆分 + `P31-2` `TEMP(T12)`** | 单文件 `decl_check.ts`（41 处 `TypeTuple`）；`satisfiesTrait` 只有 `Eq`/`Ord`/`Hash` 且硬编码 8 元上限 | 拆为 `verify/decl_check/` 18 模块（37 处 `TypeTuple`）；`bounds.ts` 第 561～582 行挂牌 **`// TEMP(T12)`**，新增 `Default`/`Clone` 分支，**第 564 行 8 元上限仍在**（`d04`、`v02` 复现）；#3 增补与 `T12` 退役的 3A / 3B 联动 | 卷首、§1.2、§1.3、§4.6、§6、§7、§9（#1、#3） |
| **`P-33` 自动标记与 `D233` 视图字段只读** | `v1` 时均尚未落地 | 已合入 `develop`：新增 **§4.6a** 与探针 `v01`～`v04`，实测确认 `Tuple<...T>` 在 `NonView`/`Boxable`/`TrivialCopy`/`Send`/`Sync`/`ArenaStorable` 按分量结构归纳（不经 8 元上限）及 `t.pN` 视图字段按 S4 一律只读（`E0106`），与复用结构体规则完全一致、无冲突 | §0、§1.2、§1.3、§4.3、§4.6a、§5.1（#4a、#43）、§5.2 |
| **`next/08` 码号占位** | `E0114`、`E0115` 空闲 | `E0114`（`D178`）与 `E0115`（`D198`）均已占用；本提案两码顺延至 **`E0116`** 与 **`E0117`**，待裁定 #2 备选顺延至 `E0118` | 全文、§6、§9（#2、#7） |
| **代码与规范行号更新** | `type_id.ts` 547 / 600 / 450；`core/02` 279 / 327 / 483～484 | `type_id.ts` 变为 **560 / 613 / 448（463）**；`core/02` 变为 **297 / 326～350 / 503～504**；`VariadicParam` 另新增 `resolver.ts`、`blueprint_signature.ts` 等引用（检查器与 `jrt` 仍不引用） | §1.1、§1.3、§1.4、§1.5、§4.6、§6、§9（#10） |
| **前置排期更新** | 排在 `P-27` → `P-28` → `S2.3` → `P-26` 后 | `P-27`、`P-28`、`P-31`、`P-32`、`P-33`、`D233` 均已验收合入；按 `s2_closure_execution_plan.md` 归入 **Wave 1 末**（`S2.3` → `P-26` → `P-29` 第一步） | 卷首、§7 |

---

## 附录 D　`v2` 定点复核（`claude-acceptance`，2026-11-23）

- **对象：** `v2`（分支 `P29-v2`，提交 `d937ade0`、`643fbdf0`；修订人 `agy-design`）。
- **方式：** 对照附录 B、附录 C 逐项核对正文；在 `P29-v2` 的导出副本上用 `run_all.ts` 重跑全部 94 个探针（作者 85、评审 3、`v2` 新增 6）；抽查正文引用的行号与条文。
- **结论：通过。** 附录 B 的 M1、M2、m1～m6 均已处理，新基线重测带来的变化在附录 C.2 写清。另有 1 项 Minor（D.2），由验收线在本次复核中一并处理，不需要再修订。§9 共 10 项待裁定，可以一次交用户拍板。

### D.1 核对

| 项 | 结论 | 说明 |
| :-- | :-: | :-- |
| 探针可复现 | 通过 | 导出副本重跑 94 个探针，规范化路径后与 `results_current.txt` 逐行一致（128 行，0 差异） |
| M1 | 通过 | 新增 §9 第 10 项，覆盖结构体与元组；A、B 两个候选各写了对 core/02 条文与第 504 行示例的改法，以及对结构体现状（`r1`、`s8`）和 `E0211` 总规则的影响；推荐 A |
| M2 | 通过 | §7 把 `D167` 与 `D165` 列为第一步必须一并修复的前置；`v05`（结构体，零诊断）与 `v06`（元组，现状 `E0105`）补了反例，落地后均应报 `E0201` |
| m1～m6 | 通过 | `D153` 写入来源与 §7；新码顺延为 `E0116` / `E0117`（`E0114` 被 `D178`、`E0115` 被 `D198` 占用，核实属实）；`for` 元组模式写明四分流；产生式计数文件写全（当前 142 条，核实属实）；§5.1 第 17、18 行随 M1 改 |
| 新基线说明 | 通过 | §4.6a 说明元组与 P-33 标记特征、`D233` 视图字段只读完全一致；实测 `v01`、`v03`、`v04` 与正文一致；`bounds.ts` 第 561～564 行 `TEMP(T12)` 与 8 元上限仍在，核实属实 |
| 引用核对 | 通过 | core/02 第 297 行（四分流）、第 503～504 行（F1 示例）、next/00 第 211 行，与正文引用一致 |
| 裁定表述 | 符合 | 只把 2026-11-16 决策单第 3 项与 2026-11-22 波次排期写成已定，新取舍都在 §9 |

### D.2 Minor：第 10 项实质上是现行规范之间的矛盾，应登记为规范缺口

- next/00 §2.1 第 211 行现行条文：“`val` 右侧模式（解构绑定）……解构出的绑定语义同 §5（借用绑定 / `own` 消费绑定）”，即候选 A 的口径；
- core/02 第 503～504 行 F1 示例：`val (fa, fb) = pair_val  // 组件各成新根，宿主整体 Moved`，即候选 B 的口径；
- 两处现行规范说法相反，按铁律 1 是“规范之间矛盾”，不只是“规范没写”。验收线已在 [`spec_gap_ledger.md`](../../../ledger/spec_gap_ledger.md) 登记 **`G-33`**（待裁定），由用户裁定第 10 项时一并关闭；正文第 10 项的理由 ① 已引用第 211 行，内容无需改动。

### D.3 `D165` 定级

- **定级：Major（潜在健全性缺陷）。** 检查器放行“在只读 / `mut` 宿主上 `val` 解构时写 `own` 移出分量”，按规范应报 `E0211`。今天 `jrt` 不支持 `val` 解构（`D147`），这类程序跑不起来，所以运行期不可达；P-29 第一步实现 `D147` 后会变成被检查器接受、运行期 `DOUBLE_DROP` / `READ_MOVED` 的程序。
- **处置：** 按 §7，随 P-29 第一步作为前置一并修复，与 `D167` 同一条消费路径。台账 `D165` 状态列已追加定级。

### D.4 对 §9 待裁定项的意见

| # | 意见 |
| :-: | :-- |
| 1 | 同意 A（不设上限，去掉 8 元上限，关闭 `D153`） |
| 2 | 同意 A |
| 3 | 同意 A。`T12` 的去向（转正为按分量归纳的正式规则，还是延期到第二步退役）请用户在拍板时一并明确；验收线倾向“转正”：按分量归纳本身就是元组满足 `Eq` 等 trait 的正确定义，不是补丁 |
| 4 | 同意 A |
| 5 | 同意 |
| 6 | 同意 A |
| 7 | 同意 7A（`E0116_NUMERIC_MEMBER_ACCESS`）与 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED` |
| 8 | 同意 A |
| 9 | 同意 A |
| 10 | 同意 A。它与 next/00 §2.1 第 211 行现行条文一致，只需改 core/02 第 504 行的示例并补 §4.1、§4.3 的覆盖名单，同时关闭 `G-33` |

---

## 附录 E　拍板结论

**2026-11-23，用户拍板。** 用户对附录 D 列出的 §9 共 10 项回复 “好的，转为正式规则”：§9 第 1～10 项全部按推荐（与验收线附录 D.4 意见一致），第 3 项中 `TEMP(T12)` 的去向取“转为正式规则”。

| # | 事项 | 拍板 |
| :-: | :-- | :-- |
| 1 | 分量个数上限 | **A**：不设语言级上限，去掉 `bounds.ts` 的 8 元上限，关闭 `D153` 的这一部分 |
| 2 | `()` 作类型 / 模式的报错码 | **A**：`E0105` 加专门文案（“`()` 不是类型也不是表达式；无值写 `void`”） |
| 3 | 参数包约束、`Tuple<...T>` 的 `impl`、元组方法 | **A**：第一步都不开；元组满足 `Eq` / `Ord` / `Hash` / `Default` / `Clone` 仍按分量归纳。**`TEMP(T12)` 转为正式规则**：按分量归纳写进规范（next/01 §1.2）作为元组满足这些 trait 的定义，去掉 `TEMP(T12)` 标记与台账临时措施登记，不再等第二步 |
| 4 | 诊断里元组的显示 | **A**：一律 `(A, B)` |
| 5 | 文法小项 | 按建议：参数包至多一个且必须最后、第一步不与 `const` 形参同列表；`for` 元组模式不带类型标注；收分组模式 `(p)` |
| 6 | 元组模式穷尽性 | **A**：第一步保守，沿用“元组是非有限域，需要 `_` / 不可反驳臂” |
| 7 | 新码 | **7A**：`E0116_NUMERIC_MEMBER_ACCESS`（文案同时给 `t.p0` 与 `a[0]` 两种改法）与 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED` |
| 8 | 第一步范围 | **A**：一次做完，含 `D147` 的 `val` 解构部分、`D153`、`D165`、`D167` |
| 9 | `jrt` 字段名 | **A**：`gen.ts` 把 `.pN` 映射到 `jrt` 字段 `"N"`，值表示不变 |
| 10 | `val` 解构的绑定方式 | **A**：与 `match` 同口径——不带 `own` 的分量按 core/02 §4.1 四分流，写 `own` 才消费并置宿主 `Moved`；以 next/00 §2.1 第 211 行为准，改 core/02 第 504 行示例并补 §4.1、§4.3 覆盖名单；规范缺口 `G-33` 随之裁定 |

**落地：** P-29 第一步单个实施单，排在 Wave 1 末（`S2.3`、`P-26` 之后）、不晚于 `S3.3`；规范、真值源、生成物、编译器、语料同批切换。关闭 `D134`、`D153`、`D165`、`D167`、`G-33`，退役 `T12`（转正）。交接单由验收线起草。
