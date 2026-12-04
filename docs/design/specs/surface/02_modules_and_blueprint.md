# MVP 规范 · surface/02：双平面模块系统与蓝图契约（Modules, Blueprint & Contracts）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L1 语义表面层（允许跟随实现迭代，迭代后回填规范）
> **验证状态**：誊写自旧卷已过推演部分 + 新 effect 模型改写；待 M0 准出
> **旧卷出处**：`archive/v2.0/specs/09_literate_blueprint_and_contracts.md`；`archive/v2.0/specs/12_package_management_and_module_system.md` §1–§3/§6
> **GAP 修复**：E0503 并入 E0204（core/04 §5.1）；`effects [...]` 签名子句全卷删除（推导制）；旧示例 `usize` 改 `i64`（S1-PATCH-1）
> **MVP 边界**：无 dylib 热替换、无 `spindle pack/.jnast`、无契约差分 semver-check（`E0509` 已退役下沉至工具侧文档；`E0506`–`E0508` 已随 [`next/01`](../next/01_traits_and_generics.md) 升格现行）；FFI 白盒桥接（`E0505` 已落地，`E0510` 随 FFI 细则回归）。

---

## 1. 双文件配对与三级可见性

每个模块由同目录同名（全小写 `snake_case`）的 `<mod>.jni`（蓝图）+ `<mod>.jn`（实现）配对组成：

| 修饰符 | 可见性 | `.jni`（`jenny_decl`） | `.jn` |
| :--- | :--- | :--- | :--- |
| 无（`fn`/`struct`/`enum`/`error`/`trait`/`type`/`const`/`static`） | 模块内私有 | **严禁出现**（报 **`E0118_PRIVATE_ITEM_IN_BLUEPRINT`**；`@builtin` 内建蓝图项豁免；`struct` 内部私有字段可写在 `.jni` 布局中，见 §1.1） | 直接定义实现（内部符号） |
| `pkg` | 包内跨模块 | 声明于包内共享蓝图 | 实现函数体 |
| `pub` | 公开导出 | **必须声明完整签名与契约** | 实现函数体；`.jn` 出现未在 `.jni` 声明的 `pub` 项（函数、方法、类型等）报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`** |

- **签名与声明一致**（2026-11-18、2026-11-19 用户裁定，台账 `D178`、`D194`～`D197`、`D199`）：`.jn` 的实现与同键 `.jni` 声明必须逐成分一致，任一成分不同报 **`E0114_BLUEPRINT_SIGNATURE_MISMATCH`**：
  - **函数与方法签名**：函数名；类型形参与常量形参（个数、顺序、约束；泛型约束位中的约束别名按展开后的规范约束集合比较，忽略顺序并按内建超 trait 闭包，一侧写别名一侧写展开形算一致，P-32 #8A）；接收者模态（`self` / `mut self` / `own self`）；形参个数与顺序，以及每个形参的**名字**、模态（默认只读 / `mut` / `own`）、类型；返回类型；错误域 `! E`。形参名必须一致，因为 `.jni` 的 `requires` / `ensures` 按名字引用形参，编译器要把契约织入 `.jn` 的函数入口与出口（下一条）。类型相同按**展开别名后解析到的类型身份**比较：`.jni` 写别名（含跨模块导入的别名）、`.jn` 写原类型（或反过来）不算不一致，两侧导入不同模块的同名类型算不一致；模态必须完全相同，`mut` 写成默认只读也算不一致；类型形参与 `impl` 形参按位置对应，改名不算不一致；`impl` 块的方法签名中，`Self` 与 `Self.Name` 关联类型投影按本 `impl` 的目标类型与关联类型绑定展开后再比较；trait `impl` 中省略 `pub`/`pkg` 的方法同样参与签名一致性比较；
  - **属性**（类别以 [next/09 §2](../next/09_attributes_registry.md) 为准，2026-11-19 用户裁定 U1 取 B）：**声明属性**（如 `@operator`、`@repr`、`@non_suspendable`、`@tls`）在 `.jn` 可以省略，自动沿用 `.jni`；两侧都写了就必须相同，`.jni` 未写而 `.jn` 新增也算不一致，报 `E0114`；**实现属性**（如 `@safe`）只写在 `.jn` 实现上，不参与配对比较、合并时保留，写在 `.jni` 蓝图上报 `E0112_UNKNOWN_ATTRIBUTE`；
  - **可见性**：`.jn` 可以省略，以 `.jni` 为准；两侧都写了就必须相同，否则报 `E0114`；
  - **类型体与特征 / 别名**（`struct` 字段、`enum` 变体、`error` 变体、`trait` 成员与签名、`type` 类型别名/类型集别名/约束别名，台账 `D196`、`D197`、`D211`、`P-32` #8A、`D61`/`D77`）：`.jn` 可以重述 `.jni` 已声明的类型、特征与类型别名，但必须与 `.jni` 完全一致（按上述类型身份口径，类型形参按位置归一；约束别名按展开其余别名后的规范约束集合比较，忽略顺序），否则报 `E0114`；配对合并方向统一以 `.jni` 为准（函数与方法保留 `.jn` 上的实现属性）。对重述的 `struct` 特别细化如下：
    - **字段可见性**（2026-11-26 用户裁定 #1）：`.jn` 可省略字段修饰符以沿用 `.jni`；两侧都写须一致；`.jn` 不可在 `.jni` 的无修饰符（私有）字段上单方面加 `pub` / `pkg`，违者报 `E0114`；
    - **字段默认值**（`P-26` §4.5 `12a`）：`.jn` 可省略字段默认值以沿用 `.jni`；两侧都写须一致；`.jn` 不可在 `.jni` 无默认值的字段上单方面新增默认值，违者报 `E0114`；
    - **`invariant`**（沿用本节“契约免重复”条款）：`.jn` 可省略以沿用 `.jni`；两侧都写须一致；`.jn` 不可在 `.jni` 无 `invariant` 时单方面新增，违者报 `E0114`；
  - **`impl` 关联类型绑定**（2026-11-25 澄清，台账 `D258`）：配对 `impl` 实体中，`type Name = Type` 属于该 `impl` 的声明成分；`.jni` 与 `.jn` 两侧都写了同一关联类型绑定时，必须按上述类型身份口径（展开别名、按 `declKey` 区分同名异源、`impl` 形参按位置归一）解析到同一类型，否则在 `.jn` 的 `impl` 处报 `E0114`（`.jn` 省略绑定由 `E0511` 报告，不重复报 `E0114`）；
  - **`const` / `static` 禁重述**（2026-11-26 用户裁定，台账 `D264`）：配对模块中 `.jn` 不得重述 `.jni` 已声明的顶层 `const` / `static` 或 `impl` 关联常量，违者一律在 `.jn` 重述处报 **`E0317_DUPLICATE_NAME`**（不做逐成分一致性比较）；`.jn` 中未在 `.jni` 声明的 `pub const` / `pub static`（含 `impl` 内 `pub const`）仍报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**，私有项留在 `.jn` 不报；
  - **未在蓝图声明的 `pub` 项**（台账 `D198`）：配对模块中 `.jn` 声明了未在 `.jni` 出现的 `pub` 项（`pub fn`、`impl` 中的 `pub fn`、`pub struct` / `enum` / `error` / `trait` / `type` / `const` / `static`）报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**；私有项留在 `.jn` 不报；
- **契约免重复**：`jenny_decl` 中的 `requires`/`ensures`/`invariant` 无需在 `.jn` 重写，编译器自动织入 `.jn` 函数入口与出口；
- **`impl` 配对按实体目标模式**（2026-11-04 `P-24` / `S2.1b-3`）：`.jn` 的 `impl` 块与 `.jni` 声明按完整目标模式配对（trait 维度 + 泛型实参；形参按位置归一），不只按类型头——`impl W<i32>` 与 `impl W<u8>`、固有 `impl` 与 trait `impl` 均为不同 `impl` 实体，不互为配对（匹配与不相交规则见 [next/01 §1.5](../next/01_traits_and_generics.md)）；
- **终结"为测试而 pub"反模式**：私有辅助函数留在 `.jn`；测试全部写在 `.jni` 的 `jenny_test` 区（§3）。

### 1.1 结构体字段可见性（`P-26`，台账 `D61`）

`struct` 字段沿用 §1 的三级可见性，**默认模块内私有**：

- **可见性判定（`FV-1`、`FV-2`、`FV-4`）**：设字段 `f` 声明在结构体 `S` 所属模块 $M_d$（包身份 `pkg_id`$(M_d)$），使用点位于模块 $M_u$（包身份 `pkg_id`$(M_u)$；同模块的 `.jni` 蓝图与 `jenny_test` 区均属于 $M_d$）：
  - `pub`：全包可见（同时仍受 `S` 本身的可见性交集约束）；
  - `pkg`：仅同包可见（$M_d = M_u$ 或 `pkg_id`$(M_d) = \text{pkg\_id}(M_u)$ 且非空；无清单单文件模式下无包容器，跨文件不视为同包）；
  - 无修饰符：仅声明模块 $M_d$ 内部可见（$M_d = M_u$）。
- **七类受控站点与诊断分工（`FV-3`、`FV-5`、`FV-12`）**：字段检查一律**先判存在（`E0339` / `E0319`），再判可见（`E0519_FIELD_NOT_VISIBLE`）**，覆盖全部七类位置：
  1. **读字段**：`s.f`、`s?.f`，以及经 `heap` / `borrow` / `@safe` `arena` / `get()?` 透明解引用后的字段读；
  2. **写字段与可变/所有权消费**：`s.f = v`、`s.f += v`（含 `(*h).f = v`、`g.f = v`、`h.get_mut()?.f = v`、`@safe` `arena(mut)` 写）、`mut s.f`、`own s.f`、`drop s.f`、以及私有唯一所有者字段的覆写或 `.take()`；
  3. **记录字面量与 `new` 构造（`FV-5(b)`）**：`S { … }`、`new heap S { … }`、`new stack` 操作数中的结构体构造。显式指名不可见字段一律报 `E0519`（无论该字段是否有默认值）；省略不可见字段且该字段**无默认值**报 `E0519`（取代 `E0314`）；省略不可见字段且该字段**有默认值**合法；字段名恰好为 `fill` 时按普通字段名受控；
  4. **模式解构（`11a`）**：`match`、`val` 解构、`if ... is`、`guard ... is` 中的结构体记录模式。显式指名不可见字段（含 `f: _`）报 `E0519`；省略不可见字段合法且不破坏穷尽性与不可反驳性；
  5. **函数类型字段调用**：`r.cb(args)` 与 `(r.cb)(args)` 均检查 `cb` 的字段可见性；
  6. **类型集约束字段投影（`FV-6`）**：`<T: S1 | S2>`（含经类型集别名展开）上的字段访问要求**每一个候选 `Si`** 上的该字段均对使用点可见，任一候选不可见即报 `E0519`；
  7. **委托子句（`delegate`）**：`delegate Trait to self.f`（`vnext`）检查字段 `f` 的存在性（`E0339`）与可见性（`E0519`）。
- **无隐式放宽（`FV-6`、`FV-7`、`FV-9`）**：类型别名与泛型实例化不改变定义模块；跨模块 `impl` 块（含同包其他模块对 `S` 的 `impl`）**不获得**访问 `S` 私有字段的特权（同包跨模块需共享字段时使用 `pkg`）；`pub import` 重导出保留源声明模块身份；私有字段仍与 `impl` 方法共享结构体成员命名空间（同名报 `E0317`）。
- **`.jni` 蓝图表示（表示 `(i)`）**：`pub` / `pkg` 结构体的私有字段正常写在 `.jni` 的 `struct` 声明中（无修饰符，不受 `E0118` 限制），以便下游直接确定内存布局、所有权与自动标记特征及 `invariant`；配对 `.jn` 重述规则见 §1。
- **枚举 / 错误变体载荷（`FV-10`）**：`enum` 与 `error` 记录变体字段随变体本身公开，不设可见性修饰符（文法走 `VariantField`，写 `pub` / `pkg` 报 `E0105`）。
- **内建不透明类型与运行期边界（`FV-9`、`FV-11`）**：内建不透明结构体（如 `Vec`、`String`、`SlotBuf` 等）的内部布局字段继续报 `E0339`（`Range` / `RangeInclusive` 的 `pub start` / `pub end` 正常公开）；字段可见性纯属编译期静态规则，不改变已通过检查程序的运行期（`jrt`）语义。

## 2. `.jni` 双区结构：`jenny_decl` 与 `jenny_test`

`.jni` 顶层是原生 Markdown（严禁 `///` 文档注释），形式化内容放两个职责正交的围栏区：

| 围栏 | 内容 | 工具链行为 |
| :--- | :--- | :--- |
| ```` ```jenny_decl ```` | `module`/`import`/`pub import`、`pub error`/`enum`/`struct`、`pub fn` 签名与契约。**严禁函数体与测试语句** | `jni_abi_hash`（SHA-256）仅对本区计算；`spindle context` 默认仅打包本区 |
| ```` ```jenny_test ```` | 单行断言 `<expr> => <expected>` / `<expr> => err(E.Variant)`；多行 `test "<描述>" { ... }`——块体按 `-> void!` 函数体处理，`?` 传播出的错误即该测试失败（2026-10-25；不提供后缀 `!` 解包，[文法缺口提案](../../../plan/archive/grammar_gaps_proposal.md) G8） | 仅测试模式编译执行；不导出符号、不进生产二进制 |

**测试区补充规则**（2026-10-28，[M2b-1 计划](../../../plan/archive/m2b_reference_execution_plan.md) §8 Q1、Q2 裁定）：

- **`assert(c)`** 是测试区内建：`c` 为 `bool`，为假即本测试失败——与 `?` 传播出的错误同属测试失败，不是故障（core/04 §7），也不进生产代码；`jenny_decl` 区与 `.jn` 中没有这个名字；`assert` 不是保留名，测试区若有用户声明的同名 `assert` 可见，按用户声明解析，内建让位（2026-11-26 用户裁定，台账 `D268`）；
- 测试区的绑定同样适用 [next/00 §2.1](../next/00_syntax_and_control_flow.md) 规则一（类型本行可见）与规则二（字面量先按上下文约束定型，无约束的数值字面量取自然型）。

**签名中无 `effects [...]` 子句**（effect 全量推导，见 core/04 §5.1）；副作用能力的唯一声明点是 `Tapestry.toml` 的 `allow_effects`（§4）。

## 3. 契约语法（`jenny_decl` 内）与两阶段验证

- **`requires <cond> [else E.Variant]`**：前置条件；返回类型为 `T ! E` 时可写 `else` 自动映射——编译器在函数入口织入 `if !(cond) { raise E.Variant }`，实现体免写参数校验样板；
- **`ensures <cond>`**：正常返回时的后置承诺；内建 `result`（返回值）与 `old(expr)`（入前快照，供 `mut` 方法）。`old(expr)` 的 `expr` 须为 `TrivialCopy` 或 `SharedValue`（快照即复制或计数加一）；`UniqueMove` 表达式无法快照，需要比较时取其标量投影，如 `old(self.items.len())`（2026-10-28 M2b-1 R0 G7）；
- **`invariant <cond>`**：`struct` 内声明，构造完成时与任何 `pub fn` 调用前后恒成立；
- **MVP 验证方式（两阶段迭代裁定）**：契约在 Debug 构建织入**运行期断言**（违例为可恢复级故障 `CONTRACT_VIOLATION`，core/04 §7，输出结构化诊断，供 AI Heal 闭环）；编译期仅做朴素静态求证（区间代数），证不了不报错；Release 构建可关闭运行期断言（性能层，L2 实测）。**内建尺寸 / 下标前置条件例外（2026-11-26 `G-37`）**：语言内建 `.jni` 蓝图上的尺寸 / 下标 `requires` 保留作前置条件说明与静态证明依据，但其运行期违例按 [core/04 §7.5](../core/04_errors_and_effects.md) 报专用故障（尺寸类报 `BAD_LENGTH`，下标类报 `INDEX_OUT_OF_BOUNDS`）且始终检查（Release 不关，静态可证时可省去），**不报 `CONTRACT_VIOLATION`**；`CONTRACT_VIOLATION` 只留给用户自己写的契约。

## 4. 包管理与能力授予边界（2026-10-31 `P-13` 回填）

> 完整设计依据见 [包管理、模块系统与编译产物三平面契约提案](../../archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)（`P-13`）。

### 4.1 包根判定与无清单单文件模式
- **唯一物理包根标记 = `Tapestry.toml`**：编译器以入口文件 `<entry>` 所在目录为起点，沿父目录向上查找最近的 `Tapestry.toml`；找到的目录即为根包目录 `root_pkg_dir`。`mod.jni` / `pkg.jni` 仅在含 `Tapestry.toml` 的包根目录内充当根模块（Facade）文件，不再单独将子目录提升为独立包。
- **无清单单文件模式（Manifest-less Single-File Mode）**：若向上查找至工作区/文件系统根仍未找到 `Tapestry.toml`，则进入无清单单文件模式——
  - 仅装载 `<entry>` 及其同目录同茎配对的 `.jni` / `.jn` 文件，隐式包名为文件茎名，隐式能力授予集 `allow_effects = []`（纯计算模式）；
  - 语言内建基础类型与契约（`Vec<T>`、`String`、`str`、`literal`、`SlotBuf<T>`、`SlotPut<T>`、`Range<T>`、`RangeInclusive<T>`、`Ordering`、`TrivialCopy`/`SharedValue`/`Send`/`Sync`、`Eq`/`Ord`/`Hash`、`AnyError`、`BoundsError`、`CastError`、`StrError`，见 §4.5 与 [next/10](../next/10_builtins_registry.md)）天然处于全局预置作用域（无需 `import`）；此外允许显式 `import std.*` 中的纯计算子模块（如 `std.math`、`std.mem`），任何跨文件本地模块导入（`import a.b`）因无包清单寻址报 `E0504_UNEXPORTED_MODULE`。

### 4.2 逻辑模块路径、物理文件映射与模块级可见性（`vis`）
设包名为 `<pkg>`（取自 `[package].name`，缺省取包目录名）：
- **显式模块映射表 `[modules]`**：`Tapestry.toml` 可通过 `[modules]` 表显式声明模块逻辑路径、物理相对路径与模块级可见性 `vis = "pub" | "pkg"`（路径不存在、`[modules]` 表内重复键、两个键指向同一个模块文件，或 `vis` 取值非法报 `E0514_INVALID_PACKAGE_MANIFEST`；文件顶部的 `module` 头与 `[modules]` 逻辑名不一致——既不等于 `<键>` 也不等于 `<pkg>.<键>`——报 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`，2026-11-11 `S2.1c T3b`，台账 D60）；
- **缺省约定映射**：未写 `[modules]`（或未列入的模块）按包根目录树扫描 `.jni` / `.jn`——包根下的 `mod.jni` / `pkg.jni` 映射为根模块 `<pkg>`，子路径 `<a>/<b>.jni`（或 `src/<a>/<b>.jni`）映射为 `<pkg>.<a>.<b>`（根包内亦兼容省略 `<pkg>.` 前缀的相对模块名 `<a>.<b>`）；
- **模块级可见性缺省规则**：
  - 根模块 `<pkg>` 缺省为 `vis = "pub"`；
  - 子模块 `<pkg>.<a>.<b>` 缺省为 `vis = "pkg"`（包内跨模块可见，包外不可直接 `import`）。子模块对包外可见仅有两种合法途径：① 在 `[modules]` 中显式声明 `vis = "pub"`；或 ② 由根模块 `mod.jni` / `pkg.jni` 通过 `pub import` 门面重导出。外部包直接导入 `vis = "pkg"` 且未被门面重导出的子模块报 `E0504_UNEXPORTED_MODULE`；
- **模块依赖图禁环**（`E0502_CIRCULAR_DEPENDENCY`）：包内与跨包的模块 `import` 依赖图须为有向无环图（DAG），强连通分量含环即报 `E0502`；禁通配符导入 `import a.*`（`E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`）。

### 4.3 `Tapestry.toml` 清单规范与能力授予边界
- **永久禁绝图灵完备构建脚本**（`build.rs` / `postinstall` 类）；代码生成 100% 走 `@spin` 内存沙箱落盘 `.spun/`。
- **每个包（含根包与依赖包）的 `Tapestry.toml` 均可声明 `[package]`、`[modules]`、`[dependencies]`、`[ffi]` 与可选的 `[build]`（2026-11-27 `P-04` 落卷）**：

```toml
[package]
name = "my_app"
version = "0.1.0"
# 本包自身的能力上限：缺省 = 空集（无授予即无能力，F7）
allow_effects = ["FileSystem", "IO"]

[modules]
"my_app" = { path = "mod.jni", vis = "pub" }
"my_app.internal" = { path = "internal.jni", vis = "pkg" }

[dependencies]
# 依赖条目的 allow_effects 构成调用方对该依赖包的调用点能力配额上限
std = { path = "../std", allow_effects = ["IO"] }

[ffi]
# 源码 import c "<header>" as <alias> 必须在此显式登记 headers 与 effects（否则报 E0505）
libm = { headers = ["math.h"], effects = [] }

[build]
# 托管堆收集策略：缺省 "cyclic"；合法取值封闭为 "cyclic" | "rc_only" | "forbid"（P-04 §3.1）
gc_policy = "cyclic"
# rc_only 下是否输出级别 2 同构自递归提示：缺省 true（P-04 Q4-A）
warn_gc_self_cycles = true
```

- **包唯一标识（`pkg_id`）与可见性隔离**：
  - 本地路径包（根包或 `{ path = "..." }` 依赖）的唯一标识为 `path:<规范化绝对路径>`（真实路径、正斜杠、盘符小写）；版本库依赖（`{ version = "x.y.z" }`）的唯一标识为 `<name>@<version>`；无清单单文件模式没有包容器，标识为空串；
  - 标准库 `std` 是工具链内置包（2026-11-11 `S2.1c T3b` 用户裁定 R4）：标识固定为 `"std"`，任何包 `import std.<submod>` 都不必在 `[dependencies]` 声明；`std` 是保留名——`[dependencies]` 不得把它绑到别的目录，用户包的 `module` 首段不得取 `std`（报 `E0514`）；
  - **包级模块键** `<pkg_id>::<mod_path>`（`next/01 §2.2`）与**声明身份键** `<包级模块键>:<声明名>` 是编译器内部全部类型 / 函数 / 方法表的键：同名的 `module json` 在不同包里是不同的模块，其中同名的类型、函数、错误互不相同；没有 `module` 头的模块取 `<main>`；
  - `typeid<T>()` 与错误码（`core/04 §1.1`）的散列输入里，本地路径包的标识换成**相对本次构建入口包根**的正斜杠路径（入口根包自身为 `path:.`，依赖如 `path:deps/acme`），不把本机绝对路径放进散列；因此同一份工程在不同检出目录下 `typeid` 相同；同一个本地库“独立作为根包构建”与“作为依赖构建”时散列不同，这是预期的（跨构建稳定的发布包标识用 `<name>@<version>`）；
  - `pkg` 级符号与 `vis = "pkg"` 子模块的同包判定、以及 `next/01 §1.4` 包级孤儿规则（`E0513_ORPHAN_IMPL`）严格比较 `pkg_id` 相等性，不同路径的同名包互不穿透。
- **`pub import` 门面重导出的伴随可见性**：
  - 当门面模块通过 `pub import sub.mod.{MyStruct, MyError, my_fn}` 重导出符号时，下游导入 `pkg.{MyStruct, MyError, my_fn}` 同时获得 `my_fn` 的函数签名与 `FlowImpl` 摘要、`MyStruct` 按 §1.1 规则对其可见的字段（保持原声明模块身份，不因重导出放宽）及其在被重导出模块中声明的全部 `pub fn` 固有方法与 `impl Trait for MyStruct` 实例、以及 `MyError` / `enum` 的全部变体构造器。
- **跨包 `Trait impl` 可见性隔离（2026-12-02 裁定 `Q1 = A`，`D340` #2）**：
  - **作用范围**：本规则仅作用于**跨包**声明的 `Trait impl`（`impl` 所在模块的 `pkg_id` 不同于调用方模块所在包的 `pkg_id`）；**同包模块之间**维持传递可见；固有 `impl` 仍随宿主类型可见性决定。
  - **四条放行规则**：跨包模块 `M` 中的 `impl Trait for Target` 对调用方模块可见，当且仅当满足以下任一条件（其余经由依赖包门面 `.jn` 私有 `import` 引入、未公开重导出的子模块 `Trait impl` 一律对外部包不可见）：
    1. `M` 是调用方直接 `import` 的模块，或经直接导入模块沿无花括号 `pub import` 链整模块重导出的公开模块；
    2. `Trait`（按声明身份键）经直接导入模块的花括号 `pub import sub.{Trait}` 重导出链对外可见；
    3. `Target` 为非内建用户类型、其声明身份键经直接导入模块的花括号 `pub import sub.{Target}` 重导出链对外可见，且该 `impl` 声明在 `Target` 的定义或重导出模块中（承接上述伴随可见性）；
    4. `Trait` 为内建标准 Trait（`Eq`/`Ord`/`Hash`/`Default`/`Clone`）且 `Target` 为非内建用户类型（伴随标准协议不中断）。
  - **统一消费面**：上述可见性判定统一作用于跨包方法调用、Trait 约束满足判定、用户算符 `@operator` 解析、关联类型投影与关联常量查找；不可见的跨包 `Trait impl` 成员调用报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**，不可见的 Trait 约束满足判定报 **`E0515_TRAIT_BOUND_UNSATISFIED`**。
- **全包能力上限、跨包双重门禁与 `[ffi]` 强制登记（`E0204` / `E0505` / `E0514`，2026-10-31 `S1.4b-4` 回填）**：
  1. **全包 `[package] allow_effects`**：所有包（应用根包与库包）均通过 `[package] allow_effects` 声明自身能力上限（缺省 `[]`），库包可独立执行 `jenny check`；
  2. **跨包双重门禁**：包 `P` 调用直接依赖包 `D`（含 `std`）的函数时，触及的能力标签既须 $\subseteq P.\text{dependencies}[D].\text{allow\_effects}$（门禁 1），又传递并入 `P` 的调用函数推导集并须 $\subseteq P.\text{package}.\text{allow\_effects}$（门禁 2），任一违反均报 **`E0204_EFFECT_GRANT_VIOLATION`**；传递依赖 `A → B → C` 中 `A` 仅需声明直接依赖 `B`，高阶回调闭包的能力归属闭包构造点所在包；
  3. **`[ffi]` 强制显式登记（`E0505_UNDECLARED_FFI_IMPORT`）**：源码中每条 `import c "<header>" as <alias>` 必须在所属包 `Tapestry.toml` 的 `[ffi]` 表中存在同名 `<alias>` 条目且 `"<header>"` 精确包含于 `[ffi].<alias>.headers`（无 `Tapestry.toml` 的单文件模式、未登记 `<alias>` 或 `"<header>"` 不匹配一律报 **`E0505_UNDECLARED_FFI_IMPORT`**）；`[ffi].<alias>.effects` 注入调用函数推导集且**不可被 `mask [Unsafe]` 消解**；`[ffi]` 表含非法字段、非法效果名、重复别名或未被本包源码 `import c` 使用的悬空别名时报 **`E0514_INVALID_PACKAGE_MANIFEST`**；
  4. **`[build]` 表 Schema 与 `gc_policy` 生效规则（2026-11-27 `P-04` 附录 C 落卷，对应 [next/03 §13](../next/03_gc_and_managed_heap.md)）**：
     - **封闭键集**：`[build]` 仅允许 `gc_policy`（字符串，封闭取值 `"cyclic" | "rc_only" | "forbid"`，缺省 `"cyclic"`）与 `warn_gc_self_cycles`（布尔值，缺省 `true`，仅控制 `rc_only` 下 `W0308` 级别 2 同构自递归提示）；出现未知键、重复键、非法类型或非法取值（如历史名 `"tracing"` / `"acyclic"`）一律报 **`E0514_INVALID_PACKAGE_MANIFEST`**；
     - **CLI 覆盖**：命令行 `--gc-policy=<mode>` 覆盖根包 `[build].gc_policy`，`--allow-gc-self-cycles` 等价于 `warn_gc_self_cycles = false`；无 `Tapestry.toml` 的单文件模式缺省采用 `"cyclic"` 且同样接受 CLI 覆盖；
     - **跨包有效策略与缓存键**：整次目标构建以根包（经 CLI 覆盖后）的有效 `gc_policy` 统一编译根包与全部传递依赖包（`forbid` 全目标传染，违者报 `E0520`；依赖包自身声明 `forbid` 时其源码亦不得使用 `gc`）；`(gc_policy, build_profile)` 强制纳入编译缓存、单态化缓存、`.jnsum` 与目标码 ABI 指纹，严禁跨策略混链。

### 4.4 三平面契约（`.jni` + `.jn` + `.jnsum`）与发布产物
- **三平面职责正交**：
  1. **创作契约平面（`.jni`）**：承载对外类型、函数签名与霍尔契约，绝不写入编译器推导出的 `FlowImpl` 或 `EffectSummary`；
  2. **私有实现平面（`.jn`）**：承载函数体与模块私有辅助定义；
  3. **编译产物派生元数据平面（`.jnsum`）**：按模块拓扑序自底向上编译 `.jn` 时产出，记录每函数的 `FlowImpl` 视图流摘要（core/03 §3.6）、`EffectSummary` 效果推导集（core/04 §5.1）及签名缓存依赖键 `sig_key`。跨模块调用直接注入被调模块的 `FlowImpl` 与 `EffectSummary`；相邻构建对比 `FlowImpl` 边集扩大时报 `W0202_FLOW_IMPL_WIDENED`。
- **包发布与验真**：源码包发布包含 `Tapestry.toml`、全部 `.jni` / `.jn` 与预编译 `.jnsum`；消费或入库时编译器重推 `.jn` 并校验与 `.jnsum` 完全一致且满足 `FlowImpl ⊆ FlowContract` 及 `allow_effects` 上限。
- **Trait 定义包 `allow_effects` 变更的 SemVer Major 与重编义务（`01/🟡-6` 落卷，2026-11-01 `S1.5`）**：由于导出 `pub trait` 的库包以其 `Tapestry.toml` 的 `[package] allow_effects` 作为抽象 Trait 方法的效果上限 $\varepsilon_{\max}(m_{\text{trait}})$（见 [next/01 §1.4.3](../next/01_traits_and_generics.md)），修改该库包的 `[package] allow_effects` 属于**破坏性语义变更（SemVer Major）**——收紧上限可导致下游 `impl Trait for Type` 违反 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT`，放宽上限则扩大下游 `dyn Trait` 虚表调用方的推导效果集并可能触发 `E0204_EFFECT_GRANT_VIOLATION`；`.jnsum` 的缓存依赖键 `sig_key` 必须纳入被依赖 Trait 定义包的 `allow_effects` 指纹，下游包升级版本后必须重跑效果推导与门禁校验。

### 4.5 语言内建层（`builtin`）与标准库包（`std`）正交分层（2026-10-31 `S1.4c-1` / `P-14` 回填）
Jenny 的基础能力严格分为职责正交的两层：

| 维度 | 第 0 层：语言内建层（`builtin`） | 第 1 层：标准库包（`std`） |
| :--- | :--- | :--- |
| **真值源与落盘** | 单一真值表 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md)；通过 `node src/jenny.ts builtin-sync` 双路生成只读展示蓝图 `library/builtin/*.jni` 与编译器表 `compiler/src/sema/builtins.gen.ts` | 独立包 `library/std/`（含 `library/std/Tapestry.toml` 与各子模块 `mod.jni` + `mod.jn`） |
| **包归属与可见性** | 对用户不属于任何包（严禁写 `import builtin.*`），编译器内部保留属主标识 `ownerPkg = "<builtin>"`；在一切 `.jn` / `.jni` 中全局预置免 `import`，顶层同名声明报 **`E0317_DUPLICATE_NAME`** | 独立标准包 `std`，使用前必须显式 `import std.<submod>` |
| **孤儿规则与 `impl` 约束** | 用户包对名义内建类型（`Vec`、`String`、`SlotBuf` 等）编写固有 `impl`、或手写 `impl` 四大自动标记特征（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）报 **`E0513_ORPHAN_IMPL`**；对原语/切片（`i64`、`str`、`[]T`）写固有 `impl` 在解析期报 **`E0105_PARSE_ERROR`**；允许为任何内建类型实现本包自定义 `Trait` | 遵循 [`next/01 §1.4`](../next/01_traits_and_generics.md) 包级孤儿规则（`Trait` 或目标类型至少一方属于当前包，否则报 `E0513_ORPHAN_IMPL`） |
| **效果门禁（`E0204`）** | 纯计算或由存储域专属规则管控，不经 `[dependencies]` 跨包边门禁 | 宿主能力子模块（`io`/`fs`/`net`/`env`/`process`）受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束 |

## 5. 完整范例（MVP 口径）

````markdown
# 定长环形缓冲区（`ring_buffer`）

容量 `cap` 必须大于 0；写满返回 `RingError.BufferFull`，绝不隐式扩容。

```jenny_decl
module ring_buffer

pub error RingError {
    InvalidCapacity,
    BufferFull,
}

pub struct RingBuffer<T: TrivialCopy> {
    buf: heap T,               // 元素存储（cap 个槽位）
    cap: i64,
    len: i64 = 0,
    head: i64 = 0,
    tail: i64 = 0,

    invariant self.cap > 0
    invariant self.len >= 0 && self.len <= self.cap
}

impl<T: TrivialCopy> RingBuffer<T> {
    pub fn with_capacity(cap: i64) -> heap RingBuffer<T> ! RingError
        requires cap > 0 else RingError.InvalidCapacity
        ensures  result.len == 0

    pub fn push(mut self, item: T) -> void ! RingError
        requires self.len < self.cap else RingError.BufferFull
        ensures  self.len == old(self.len) + 1

    pub fn pop(mut self) -> T?
        ensures  if old(self.len) == 0 { result == null } else { self.len == old(self.len) - 1 }
}
```

```jenny_test
RingBuffer.with_capacity(0) => err(RingError.InvalidCapacity)

test "fifo_and_full_guard" {
    var rb: RingBuffer<i64> = RingBuffer.with_capacity(2)?
    rb.push(10)?
    rb.push(20)?
    assert(rb.push(30) is err(RingError.BufferFull))
    assert(rb.pop() == 10 && rb.pop() == 20 && rb.pop() == null)
}
```
````

（实现 `.jn` 中 `requires` 校验、边界检查与 `invariant` 均由编译器织入；`buf` 的分配/释放：surface/03 目前只有单对象 `new heap T{...}`，定长连续缓冲区 API 尚未定义（规范缺口，已登记审计日志）。）

## 6. 零信任盲测隔离（AI 工程纪律）

- **编码模型盲测视角**：向 Code Agent 发起生成时物理剥离 `jenny_test`（仅见 Markdown + `jenny_decl`）；
- **自愈反馈脱敏**：契约违例只报数学契约公式；断言失败隐去测试字面量（`<REDACTED_TEST_LITERAL>`），只给测试意图描述；
- **反硬编码审计（Code Review）**：针对 `.jn` 条件/返回值硬编码测试输入走捷径（Reward Hacking）的行为，原编译期字面量比对诊断 `E0905` 因可被算术拆分或哑分支零成本绕过且易误伤合法协议魔数已退役（2026-10-30 S1.4 第三轮验收裁定），统一移交构建与合入流水线的 Code Review 阶段（结合粗筛模型与架构模型/人工语义审查）；
- **三轮兜底**：`Pass@1` → `Heal@2` → `Heal@3` 均失败则升级架构模型根因审计（RC1 蓝图欠规 / RC2 测试缺陷 / RC3 算法瓶颈），严禁无脑重试。

---

## 7. 路径与名字解析（2026-10-25 表面统一 S4）

> 拍板与论证见 [路径分隔符统一提案](../../../plan/archive/dot_path_unification_proposal.md)；文法见 [next/00 附录 A](../next/00_syntax_and_control_flow.md) `ModulePath` / `ImportDecl` / `TypePath`。

1. **`.` 是唯一路径分隔符**：模块路径、导入（`import std.io.{read, write}`）、模块成员（`http.get(url)`）、类型成员（变体 `RingError.Full`、关联函数 `Vec.new()`、关联常量、关联类型 `T.Item`）、字段与方法一律用 `.`。`::` 已删除，出现即报 `E0110`，解析器按 `.` 恢复后继续报告后续错误。
1a. **导入只在调用方包自己的名字空间里解析**（2026-11-11 `S2.1c T3b`，台账 D60；用户裁定 R2）：包 `P` 里 `import <首段>.…` 的首段只能是三类之一——内置 `std`；`P` 自己 `Tapestry.toml` `[dependencies]` 声明的局部别名（被调包内部 `module` 头怎么写、它自己依赖了谁，调用方都看不见，传递依赖不能直接导入）；`P` 自己的模块。其余一律报 `E0347_UNDECLARED_NAME`，不当作蓝图不可用的外部模块放行；`[dependencies]` 声明了但没有本地 `path` 的外部依赖（如 `ext = "1.0.0"`）保留蓝图不可用的外部成员通道。`[dependencies]` 的别名不得与本包 `<pkg>` 名或本包任一模块的首段同名（`E0514`）。无清单单文件模式没有包，多段导入仍是蓝图不可用的外部模块。同一个包里两个文件声明同一个 `module` 路径、同干 `.jni` 与 `.jn` 的 `module` 头不一致，报 `E0501`。
2. **名字四类**：
   - **值绑定**：局部 `val` / `var`、形参、`self`、闭包捕获项与形参、`for` 绑定、模式绑定（`match` 分支、`if x is P(v)`、`guard … is`、解构）、`catch e`；
   - **值声明**：本模块的自由函数与常量，以及成员导入引入的绑定（`import std.io.{read}` 中的 `read`）；
   - **类型**：本模块声明或导入的类型、泛型形参、`Self`，以及内建名（标量、`str` / `String` / `literal`、`Vec`、`SlotBuf`、`SlotPut`（2026-10-26）、`BumpArena`、`AnyError`）；
   - **模块**：`import` 引入的模块（取路径末段；路径的每一段也可作限定引用的前缀，见第 7 条；**末段相同、路径不同的两个模块可以同时导入**，2026-11-10 台账 D43 用户裁定，引用时的歧义见第 7 条；**导入路径的首段同样按模块名登记**，2026-11-10 台账 D47 用户裁定，见第 3 条）、`import c … as X` 的别名、包根 `std`。
3. **唯一性**（声明处报错）：
   - **跨层**：值绑定不得与任一可见的模块、类型、值声明同名（**导入路径的首段也是可见的模块名**：`import geo.shapes` 之后，`geo` 同样不得作值绑定名，2026-11-10 台账 D47 用户裁定）；泛型形参与嵌套类型声明不得与任一可见的模块、类型同名。违者报 `E0316`。无论外层名字在同一作用域还是外层作用域引入，由此点分路径首段的含义**不随内层声明改变**；值绑定之间**跨作用域**的遮蔽不受限（内层块、函数体对形参、`for` 绑定、不同分支各自的同名绑定都合法）；**同一作用域内**的值绑定重名见下面的同层条文。
   - **同层**：同一作用域内的模块、类型、值声明两两不得同名，报 `E0317`。**同一作用域内的值绑定同样两两不得同名，报 `E0317`**（2026-11-10 台账 D49 ① 用户裁定，取代原“值绑定之间的遮蔽不受限”对同一作用域的覆盖）：`val x` 之后同作用域的 `var x` 报错，后一个放进内层块就是合法遮蔽；函数形参与函数体是两层作用域；同一参数列表里的两个形参、同一模式里的两个绑定同名同判。**导入路径的首段**（`import geo.shapes` 的 `geo`）与末段一样按模块名参加这条唯一性检查，同层的类型或值声明与它同名同样报 `E0317`（2026-11-10 台账 D47 用户裁定）。**例外：** `import` 引入的模块以路径末段为名，末段相同而路径不同的两个模块可以同时导入，不报 `E0317`（同一路径重复导入是同一个模块，不算冲突）；成员导入（`import a.{P}`）引入的名字与同层其他名字重名——包括另一次成员导入的同名项——仍报 `E0317`。同一模块内子模块、类型、函数、常量不得同名；同一类型的变体、关联函数、关联常量、关联类型共享一个成员命名空间；**同一 `struct` 的字段名与方法名（`impl` 与 trait `impl` 里的函数成员）同样共享该命名空间**（2026-11-09 R15 台账 D28 用户裁定），重名在 `impl` 处报 `E0317`（内建 `@builtin` 不透明结构体的布局字段，如 `Vec` 的 `len` / `cap`，是布局描述而不是成员，不在此列）——于是 `s.m(1)` 与 `(s.m)(1)` 不存在“调字段里的函数值还是调方法”的歧义。
4. **逐段解析**：首段按词法作用域由内向外查找，因第 3 条唯一性约束命中的种类唯一：
   - 值绑定 → 后续各段为字段 / 方法链；
   - 值声明 → 自由函数：后随 `(` 为直接调用，否则为函数值引用；常量：同值绑定；
   - 类型 → 下一段为类型成员（变体、关联函数、关联常量、关联类型）；
   - 模块 → 下一段为模块成员（子模块、类型、函数、常量）。
   类型位置的首段只在类型与模块中查找，跳过值绑定与值声明。命名惯例（类型 `UpperCamel`、值与模块 `lower_snake`）只是阅读线索，**不作为解析依据**。
5. **泛型实参的附着位置**：`TypePath` 每段可带泛型实参（`Foo<i64>.Output`、`std.codec.Foo<i64>.Output`），但只能附着在解析为泛型类型或泛型关联类型的段上；附着在模块段（`std<i64>.codec.Foo`）报 `E0318`。多级关联投影 `T.Iter.Item` 逐段按上一段的约束查成员。
6. **解析先于去糖**：名字解析在 desugar 之前完成，把每条点分路径分类为模块成员、变体构造、关联成员、值声明、字段链五类；只有字段链去糖为对值根的字段访问，其余去糖为对应的限定引用。所有权与类型检查只消费解析后的结果。
7. **外部成员**：被导入模块的 `.jni` 蓝图不可用时，成员导入登记为“外部成员”（种类未知）：唯一性检查照常（第 3 条与种类无关），以它为首段的路径按限定引用处理；蓝图可用后精确化。值位置的名字（表达式中的名字、点分路径首段、赋值目标、闭包捕获项）在可见作用域中找不到时报 **`E0347_UNDECLARED_NAME`**（2026-11-02 `S1.6` 拍板）；局部绑定只在其声明语句之后可见，`val a = a` 的初值看不到 `a` 自身。条件中 `x is P(v)` 的绑定在 `&&` 右侧与 then 分支 / 循环体可见。外部成员（种类未知）算已声明。**类型位置与构造位置的名字同样必须在可见作用域中找到**（类型标注、形参 / 返回 / 字段类型、泛型实参、trait 约束、`impl` 目标、构造头 `T { … }`、`new` 头、模式里的类型路径），找不到报 `E0347`（2026-11-09 R15 台账 D29 用户裁定，取代原“类型位置的未声明名字另行规定”）：未导入、未声明的裸名一律报错，没有“当作外部不透明类型”的特例；外部类型须成员导入（`import geo.shapes.{Foo}`），或经已导入的模块限定（`import geo.shapes` 之后写 `shapes.Foo`，也可写导入路径的完整限定 `geo.shapes.Foo`）。`Option` / `Result` 另有专码 `E0107`，`void` / `never` 与特性未放开的延迟域属主名（`E0109`）不报本码。**值位置同样允许导入路径的完整限定**（2026-11-10 台账 D43 用户裁定）：`import geo.shapes` 之后，表达式里的 `geo.shapes.area()` 与 `shapes.area()` 等价，都按外部成员处理（路径首段不是可见的值绑定、值声明、类型或模块时，若导入路径是它的前缀，这条点分路径就是模块限定引用，不报 `E0347`；类型 / 构造位置自 D29 起已是同样的规则）。**末段同名的两个模块同时导入时**（`import geo.shapes` 加 `import ui.shapes`），只写末段的引用（`shapes.area()`、`shapes.Point`）有歧义，报 **`E0350_AMBIGUOUS_MODULE_NAME`**，必须写到能区分为止（`geo.shapes.area()`）；完整路径不受影响。导入别名（`import a.b as x`）不在本条范围。**蓝图可用的模块按蓝图精确判定**（2026-11-10 台账 D48、D55、D51 用户确认）：
   - 外部成员只适用于蓝图不可用的模块；蓝图可用（模块已装载）时，每条 `import` 逐段解析到蓝图里的声明（子模块、类型、函数、常量、错误类型；`pub import` 门面重导出的子模块与成员同样可见），查不到在**导入处**报 `E0347`（`import std.io.{nope}`：模块 `std.io` 没有可见成员 `nope`；`import std.nope`：包 `std` 里没有模块 `nope`）；成员导入登记解析出来的种类（类型 / 值声明），不是“外部成员”。
   - 引用处与成员导入名走同一个解析：值位置、类型位置按种类判，函数当类型用（`x: io.println`）、类型当值用都报 `E0347`；没有导入的路径（只导入了 `std.io` 时的 `std.fs.read`、`std.nope.println`）报 `E0347`；成员之后的段（变体、关联函数、关联常量、字段）与本地类型同判，报 `E0339`（`io.IoError.Nope`、`io.IoError.nope()`、函数没有成员 `std.io.println.nope`）。
   - **模块不是值也不是类型：** 单独的模块名、整条恰好是模块的路径（`return shapes`、`return geo.shapes`）出现在值位置报 `E0347`；出现在类型位置同样报 `E0347`。
   - **首段与末段同名：** 一个导入路径的首段与另一个导入的末段同名（`import shapes.util` 加 `import geo.shapes`）时，只写这个名字开头的引用有歧义，报 `E0350`，写到能区分为止；沿着导入路径往下写（`shapes.util.size`）就是那个导入的完整路径，不算歧义。
8. **构造器词不在值命名空间**：`heap` / `gc` / `shared` / `handle` / `arena` / `raw` / `borrow` / `stack` 只在类型头与 `new` 头生效，可作局部名，不参与第 3 条。

## 附录 A：诊断码对照（MVP 子集）

> 码号、全名与状态以 [诊断码注册表](../next/08_diagnostics_registry.md) 为准；本表只列本卷相关码。

| 码 | 触发 | 出处 |
| :--- | :--- | :--- |
| `E0114` | 配对的 `.jni` 与 `.jn` 签名或声明不一致（函数名、类型形参与约束、接收者模态、形参名 / 模态 / 类型、返回类型、错误域、属性、可见性、重述的类型体含 `struct` 字段可见性/默认值/`invariant`） | §1 |
| `E0115` | 配对模块中 `.jn` 出现未在 `.jni` 声明的 `pub` 项（函数、方法、类型等） | §1 |
| `E0118` | `.jni` 蓝图 `jenny_decl` 区出现无可见性修饰符的顶层声明（`@builtin` 项与 `struct` 内部私有字段豁免） | §1 |
| `E0501` | 通配符导入 / 模块缺配对文件（合并旧两义） | §4 |
| `E0502` | 模块依赖环 | §4 |
| `E0504` | 导入未导出的内部模块或私有/`pkg` 成员 | §4 |
| `E0505` | `import c "<header>" as <alias>` 缺少 `Tapestry.toml`、`[ffi].<alias>` 未登记或 `<header>` 不在 `headers` 中 | §4.3、core/04 §5.2 |
| `E0514` | `Tapestry.toml` 包清单格式、路径映射、`[modules]`、`[ffi]` 或 `[build]`（`gc_policy` / `warn_gc_self_cycles`）配置非法 | §4 |
| `E0519` | 访问、修改、构造、解构指名、调用、类型集投影或委托不可见的 `struct` 字段 | §1.1 |
| `E0204` | 能力越界（合并旧 `E0503`） | core/04 §5.1 |
| `E0110` | 使用已删除的 `::` 路径分隔符 | §7 |
| `E0316` | 内层名字与可见外层名字同名 | §7 |
| `E0317` | 同一作用域内模块 / 类型 / 值声明同名；同一 `struct` 的字段与方法同名 | §7 |
| `E0318` | 泛型实参附着于模块段 | §7 |

## 附录 B：deferred 特性衔接承诺

- **契约差分与热替换**（`spindle semver-check`、`E0506`–`E0509`、`.jnast` 发布、`--diff` 模糊门禁）：随 dyn/热替换章节回归；
- **FFI 白盒桥接**（`E0505`/`E0510`、`bindgen-c`、`@repr(C)`）：条文骨架保留，细则随 FFI 章节回归；
- **纯 `.jni` 蓝图借用（`[blueprints]`）**：后 MVP 范式，不预留语法。
