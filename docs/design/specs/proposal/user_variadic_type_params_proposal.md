# P-29b：用户代码受控开放可变个数泛型参数包（`<...T>`）提案（`v1`）

- **提案编号**：`P-29b`
- **版本**：`v1`（2026-12-11 从占位草案扩写定稿，承接已归档原案 [`P-29` (`P-29a`)](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) §7 第二步）
- **提案级别**：A 级（向用户 `@spin fn` 模板开放 `<...T>` 类型参数包、异构形参包与编译期展开）
- **状态**：⏳ **`v1` 起草完成，待独立评审与 `P29b-Q1`～`Q4` 拍板**
- **优先级**：**P1（`v0.3` 元编程三件套收官拼图，与 `P-30 v2`、`P-16 v2` 协同落地）**
- **建议实施阶段**：**`v0.3` Wave 2B（紧接 `P-30` `S3-Spin-4` 与 `P-16 v2` 落地，单切片 `P29b-1`，见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**
- **关联规范与提案**：
  - 前序已落地（只读归档）：[`P-29` (`P-29a`)](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md)（`@builtin` 专用 `<...T>` / `pub ...p: T`、`Tuple<...T>`、`.pN`、元组模式、`E0116`/`E0117` 与 `T12` 转正均已验收合入 `R01`/`R02`/`R14`/`R15`/`R17`）
  - 现行参考：[`R01`](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §7](../reference/02_type_system.md)、[`R03` §3](../reference/03_traits_and_generics.md)、[`R08`](../reference/08_ownership_and_borrowing.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 协同专章与提案：待建 **`R19`**（[`P-30 v2`](./spin_metaprogramming_proposal.md) `@spin` 与 `const fn`，含 2026-12-11 附录 F 校订）、[`P-16 v2`](./compile_time_reflection_and_meta_attributes_proposal.md)（结构自省与 `@meta`）、[`P-06 v2`](./string_formatting_builder_and_literals_proposal.md)（`FmtWrite` / `Display` / `Debug`）
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[`AGENTS.md`](../../../../AGENTS.md) 铁律 3）。

---

## 1. 动机与现状基线

### 1.1 现行基线实况

`P-29a` 已在 `v0.2` 落地了全部元组基础设施：
- `R14 附录 A` 已存在 `PackGenericParam = "..." , Ident`（第 210 行），限定同列表至多一个、位于最后、不带约束、不与 `const` 同列表，且仅限 `@builtin` 声明（承载 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni#L1633) 的 `struct Tuple<...T> { pub ...p: T }`）；
- 非 `@builtin` 用户声明中出现 `<...T>` 或包字段 `...p: T` 一律由检查器报 [`E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`](../reference/15_diagnostics_registry.md#L55)；
- 元组访问 `.p0`/`.p1`、元组模式解构（`val`/`match`/`is`/`for`）及任意元数元组的协议归纳（退役 `T12` 的 8 元上限）均已现行生效。

### 1.2 为什么现在随 `P-30 v2` 开放用户参数包？

随着 `P-30 v2`（`@spin fn` + `.spun/`）与 `P-16 v2` 前移至 `v0.3`，用户与标准库面临三类真实且高频的异构多参场景：
1. **任意元数元组的通用处理**：例如流式写入元组 `write_tuple<...T>(t: (...T), out: mut dyn FmtWrite)`、任意元数元组哈希组合或批量转换——没有 `<...T>` 就只能被迫手写 `tuple2`、`tuple3`、…、`tuple8` 样板；
2. **类型安全的异构多参辅助函数**：例如 `fmt.write_all(mut out, "id=", id, ", ok=", ok)`、`log.info(tag, a, b, c)`、测试断言或组合构造辅助，无需装箱成 `[]dyn Display` 即可零堆分配展开；
3. **避免引入 C++ 折叠表达式或递归特化黑魔法**：借助 `P-30 v2` 的白盒 `.spun/` 展开与 `P-16 v2` 同构的 `@spin for` 迭代语法，用极小语法面即可实现 100% 可读、可检的异构参数包展开。

---

## 2. A / B / C 三角取舍与克制边界

| 维度 | 取舍决策与代价透明化 |
| :--- | :--- |
| **A（低心智负担与 AI 编码友好）** | 1. **零 C++ 折叠表达式 / 递归模板黑魔法**：不引入 `(args + ...)` 或 `fn f<H, ...T>(h: H, ...t: T)` 头尾剥离递归；全部参数包遍历统一写作与 `P-16 v2` 同构的 **`@spin for $i, $a in pack(args)`**；<br>2. **白盒展开零隐晦报错**：每个具体调用点（如 3 个实参 `(literal, i64, bool)`）在 `.spun/<caller>.spun.jn` 中展开为固定 3 参普通 Jenny 函数，诊断附三段式回指（`.spun` 行 + 模板源行 + 调用点）。 |
| **B（L0 静态安全与三态守恒）** | 1. **仅限 `@spin fn` 模板（守恒普通泛型定义处检查与字典模式）**：普通运行期 `fn` 禁止声明 `<...T>`（维持 `E0117`），不破坏 `R03 §3.3`；<br>2. **完整保留参数三态与显式 `own` 铁律**：形参包支持只读 `...args: T`、可变 `mut ...args: T` 与移主 `own ...args: T`；调用点对 `own ...args: T` 的非 `TrivialCopy` 实参仍强制显式写 `own x`（漏写报 `E0211`），绝不以变参名义放宽移动可见性；<br>3. **`.spun` 展开体全检**：所有展开后的固定元数函数照常进入 `checkOwnership(FlowImpl)` 与 `inferEffects`，零安全豁免。 |
| **C（零运行期装箱与零 ABI 改动）** | 展开后就是固定元数的普通静态函数，**零 `[]dyn` 装箱、零运行期 `va_list`、零 C99 调用约定改动**（L2 目标值，待 C99 `-O3` 实测）。 |

---

## 3. 核心规范设计

### 3.1 参数包声明与约束规则（扩展 `R14` `PackGenericParam`）

1. **文法扩展（最小化，对齐现行 `R14` 第 210 行）**：
   ```ebnf
   PackGenericParam = "..." , Ident , [ ":" , TraitBounds ] ;
   ```
   - 继承 `P-29a` 既定结构约束：**同一 `TypeParams` 列表中至多一个参数包、必须位于最后一项、禁止与 `ConstGenericParam` 同列表**（违者报 `E0117`）；
   - 允许在前置普通类型形参后尾随一个参数包，如 `@spin fn log_with<Ctx, ...T: Display>(ctx: Ctx, ...args: T)`；
   - 可选的 `TraitBounds`（如 `<...T: Display>` 或 `<...T: Eq + Hash>`）语义为**逐分量全称约束**：调用点代入实参类型序列 `(A_0, ..., A_{k-1})` 时，每个 $A_j$ 均须满足所声明的全部 Trait 约束（违者报 `E0515_TRAIT_BOUND_UNSATISFIED` 并指出具体第 $j$ 个分量与实参位置）；包约束不接受类型并集 `|`（`TypeUnionBound`）。
2. **首版允许声明 `<...T>` 的宿主边界（`P29b-Q1` & `P29b-Q2`）**：
   - **开放**：顶层自由 `@spin fn` 与固有 `impl` 内的 `@spin fn` 方法；
   - **继续保持 `E0117` 拒绝**：普通非 `@spin` 函数、用户自定义 `struct` / `enum` / `trait`（含包字段 `...p: T`，用户多值载体统一使用内建元组 `(...T)`）；
   - **元数硬上限**：单次实例化代入的类型参数包长度上限 **`MAX_PACK_ARITY = 32`**（超限报 `SPIN_EVAL_ERROR`）。

### 3.2 形参包（`...args: T`）与元组包类型（`(...T)`）

在声明了 `<..., ...T>` 的 `@spin fn` 签名中，允许以两种正交形态接收参数包值：

| 形态 | 签名示例 | 允许元数 $k$ | `.spun` 展开结果（代入 `i64, String`） | 调用点写法与所有权规则 |
| :--- | :--- | :---: | :--- | :--- |
| **1. 异构形参包** | `...args: T`<br>`mut ...args: T`<br>`own ...args: T` | **$0 \le k \le 32$**（允许空包与单实参！） | 展开为 $k$ 个独立具名形参：<br>`__p0: i64, __p1: String`（带对应 `mut`/`own` 修饰符） | `f(1, s)` / `f(mut a, mut b)` / `f(own x, own y)`；调用点须与包模态一致（`mut`/`own` 漏写照常报 `E0106`/`E0211`，`TrivialCopy` 写 `own` 报 `W0203`）；形参包必须是函数最后一项形参 |
| **2. 元组包类型** | `t: (...T)`<br>`mut t: (...T)`<br>`own t: (...T)` | **$2 \le k \le 32$**（对齐 `R02 §7` 元组至少 2 分量） | 展开为具体元组类型：<br>`t: (i64, String)` | 传入普通元组值 `f((1, s))`；若代入 $k < 2$ 报 `E0345` 并提示元组至少需 2 个分量 |

*(注：关于现行 `R14` 的同构值层变参 `...xs: i64`——当 `...ident: TypeExpr` 右侧的 `TypeExpr` 恰好是当前声明的 `PackGenericParam` 名称 `T` 时，按本提案异构形参包处理；右侧为其他具体类型如 `i64` 时仍属未实现的同构值层变参，与本提案严格正交互不干扰。)*

### 3.3 编译期包查询与 `@spin for` 展开原语（复用 `P-30 v2` `SpinIterable`）

在声明了 `<...T>` 的 `@spin fn` 函数体内，提供三项与 [`P-16 v2`](./compile_time_reflection_and_meta_attributes_proposal.md) 完全同构的编译期原语（均在 `sema/spin_weaver.ts` 展开进 `.spun/`）：

1. **`pack_len<...T>() -> isize`（编译期常量表达式）**：
   - 返回当前实例化中参数包 `...T` 的分量个数 $k \in [0, 32]$（静态类型为 `isize`，可直接用于 `@spin if pack_len<...T>() == 0`、`const { ... }` 或 `[N]U` 数组长度）。
2. **`@spin for [$i,] $a in pack(args) { ... }`（展开形参包或元组包值）**：
   - 当 `args` 为异构形参包名（`...args: T`）时：第 $j$ 轮（$0 \le j < k$）中，可选 `$i` 展开为 `isize` 字面量 `0`, `1`, ..., `k-1`，`$a` 原地脱糖为对应展开形参位置 `__p0`, `__p1`, ...（完整继承只读 / `mut` / `own` 模态）；
   - 当 `t` 为元组包参数（`t: (...T)`）时：`@spin for $i, $elem in pack(t)` 第 $j$ 轮中，`$elem` 原地脱糖为标准元组分量位置 **`t.p0`**, **`t.p1`**, ...（完整复用 `P-29a` 已落地的 `.pN` 借用/移动/视图溯源规则！）；
   - 每轮内可通过 **`$a.type`**（或经下述 `pack_types<...T>()`）引用当前分量的具体类型。
3. **`@spin for [$i,] $ty in pack_types<...T>() { ... }`（纯类型级包展开）**：
   - 不依赖值实参，按顺序将 `$ty` 展开为类型位置的具体类型 `A_0`, `A_1`, ...（例如在编译期累加 `sizeof<$ty>()` 或逐项调用 `$ty.default()`）。

**硬边界规则（100% 继承 `P-30 v2`）**：
- `@spin for` 体内禁止跨界 `break`/`continue`（报 `SPIN_EVAL_ERROR`），每轮独立块作用域并在本轮末尾按 LIFO 析构；
- 禁止在 `@spin for` 外部直接把形参包名 `args` 当普通值使用（如 `val x = args` 报 `E0344_NON_CONST_EXPR`，提示用 `@spin for $a in pack(args)` 展开）；
- 支持形参包转发给另一个 `@spin fn` 模板（如 `inner(...args)` / `inner(mut ...args)` / `inner(own ...args)`，在 `.spun` 中展开为 `inner__spin_...(a0, a1, ...)`，受 `P-30 v2` 实例化链深度上限 `32` 约束）。

---

## 4. 完整示例与 `.spun` 白盒展开对照

### 4.1 零堆分配变参流式写入（联动 `P-06 v2` `FmtWrite` & `Display`）

```jenny fragment
import std.fmt.{FmtWrite, FmtError, Display}

pub @spin fn write_all<...T: Display>(out: mut dyn FmtWrite, ...args: T) -> void ! FmtError {
    @spin for $a in pack(args) {
        $a.fmt_display(out)?
    }
}
```

调用 `write_all(mut buf, "count=", 42, ", ok=", true)?` 时，`.spun/<caller>.spun.jn` 白盒展开为：

```jenny fragment
// @generated by jenny @spin — DO NOT EDIT
fn write_all__spin_literal_i64_literal_bool(
    out: mut dyn FmtWrite,
    __p0: literal,
    __p1: i64,
    __p2: literal,
    __p3: bool,
) -> void ! FmtError {
    if true { __p0.fmt_display(out)? }
    if true { __p1.fmt_display(out)? }
    if true { __p2.fmt_display(out)? }
    if true { __p3.fmt_display(out)? }
}
```

### 4.2 任意元数元组的通用 `Debug` 格式化与分量哈希

```jenny fragment
import std.fmt.{FmtWrite, FmtError, Debug}
import std.hash.Hasher

pub @spin fn debug_tuple<...T: Debug>(t: (...T), out: mut dyn FmtWrite) -> void ! FmtError {
    out.write_str("(")?
    @spin for $i, $elem in pack(t) {
        @spin if $i > 0 {
            out.write_str(", ")?
        }
        $elem.fmt_debug(out)?
    }
    out.write_str(")")?
}

pub @spin fn hash_tuple<H: Hasher, ...T: Hash>(t: (...T), mut h: H) -> u32 {
    @spin for $elem in pack(t) {
        h.write_u32($elem.hash())
    }
    return h.finish()
}
```

---

## 5. 正反例矩阵、全仓触点与实施拆分

### 5.1 核心正反例对照表

| 编号 | 场景 | 期望结果（`check` / `jrt` / `C99`） |
| :-: | :--- | :--- |
| **`P1`** | `write_all(mut buf)`（0 实参空包）与 `write_all(mut buf, "a", 1, true)`（3 实参） | `check` 0 诊断；`.spun` 分别展开 0 参体与 3 参体，`jrt` 与 C99 结果完全一致 |
| **`P2`** | `debug_tuple((1, "hi", true), mut buf)` 经 `pack(t)` 脱糖为 `.p0`/`.p1`/`.p2` | `check` 0 诊断，`jrt` 与 C99 输出 `(1, "hi", true)` |
| **`P3`** | `@spin fn take_all<...T>(own ...xs: T)` 传入 `own h1, own h2`（`heap i64`）并在每轮消费 | 展开后完整经过 `ownership_checker`，零泄漏零双释；若调用点漏写 `own` 报 **`E0211`** |
| **`P4`** | `@spin fn total_size<...T>() -> usize` 用 `@spin for $ty in pack_types<...T>()` 累加 `sizeof<$ty>()` | 编译期静态展开，32/64 位双后端与手工求和一致 |
| **`N1`** | 普通非 `@spin` 函数 `fn bad<...T>(...xs: T)` 或用户结构体 `struct Bad<...T> { ...p: T }` | 静态报 **`E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`** |
| **`N2`** | `<...T: Display>` 调用点第 2 个实参传入未实现 `Display` 的 `struct Foo {}` | 静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（附三段式定位指向第 2 实参） |
| **`N3`** | 在 `@spin for` 之外直接写 `val x = args`，或传入 `(...T)` 实参个数 `< 2` | 前者报 **`E0344`**；后者报 **`E0345`**（元组至少 2 分量） |
| **`N4`** | 参数包位置不在末尾 `<...T, U>`、双包 `<...A, ...B>`、与 `const` 同列表 `<const N: isize, ...T>`，或实参数 `> 32` | 前三者报 **`E0117`**；超 32 实参报 **`SPIN_EVAL_ERROR`** |

### 5.2 全仓触点清单与单切片计划（`P29b-1`）

| 类别 | 触点文件 | 变更内容 |
| :--- | :--- | :--- |
| **真值源与规范** | `R14`（`PackGenericParam` 扩可选 `: TraitBounds`、`SpinIterable` 增 `pack`/`pack_types`）、`R15`（收窄 `E0117` 文案）、`R19`（新增用户参数包专节） | 同步运行 `grammar-sync` / `diag-sync`，零新增保留字 |
| **前端与纺纱器** | `rd_parser.ts`、`surface_ast.ts`、`verify/decl_check/`（收窄 `E0117` 门禁、支持 `@spin fn<...T>` 调用点不定长实参推断与包约束检查）、`sema/spin_weaver.ts`（展开形参包、转发 `...args`、`pack_len`/`pack`/`pack_types` 至 `.spun`） | 完全复用 `P-30 v2` 五步 `.spun/` 管线与 `jrt`/`C99` 既有固定元数后端（零后端新代码生成逻辑） |
| **实施切片** | **`P29b-1`（单切片，排 `v0.3` Wave 2B）** | 紧接 `P-30 S3-Spin-4` 与 `P-16 v2` 落地，经 `E1`–`E50` 与 `jrt ↔ C99` 差分验真 |

---

## 6. 待裁定项（`P29b-Q1`～`Q4`，供独立评审与用户拍板）

| 编号 | 裁定议题 | 候选方案对比 | 推荐方案 |
| :---: | :--- | :--- | :---: |
| **`P29b-Q1`** | **首版参数包的语法开放宿主** | **A（推荐）**：首版**仅向 `@spin fn`（自由函数与固有 `impl` 方法）开放 `<...T>` 与形参包 `...args: T` / 元组包 `(...T)`**；普通 `fn`、用户 `struct`/`enum`/`trait` 维持 `E0117`；<br>**B**：同步向用户 `struct` 开放 `struct Wrap<...T> { ...p: T }`（会显著增加用户变参结构体单态化与字段可见性复杂度，而 `(...T)` 已覆盖 95% 需求）。 | **选 A** |
| **`P29b-Q2`** | **包展开语法命名（`pack` / `pack_types` / `pack_len`）** | **A（推荐）**：采用与 `P-16 v2`（`fields_of`/`variants_of`）风格统一的上下文关键词 **`pack(args)`**（同时支持形参包与 `(...T)` 元组包）、**`pack_types<...T>()`** 与 **`pack_len<...T>()`**；<br>**B**：引入新运算符/符号语法（如 `@spin for $a in ...args`、`...T.len`）。 | **选 A** |
| **`P29b-Q3`** | **形参包在调用点的三态转发与显式 `own` 规则** | **A（推荐）**：形参包支持默认只读 `...args: T`、`mut ...args: T`、`own ...args: T`；调用点对每个非 `TrivialCopy` 实参仍强制显式写 `mut`/`own`（守恒 `R08` 铁律），支持 `inner(...args)` / `inner(own ...args)` 向另一 `@spin fn` 转发；<br>**B**：首版形参包仅支持默认只读借用 `...args: T`，不支持 `mut`/`own` 形参包。 | **选 A** |
| **`P29b-Q4`** | **`E0117` 诊断码处置** | **A（推荐）**：**保留 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED` 不退役**，将其触发条件精确收窄为“非 `@spin fn` 宿主、非末尾/多包/与 `const` 同列表等非法类型参数包声明”，实现平滑演进零撞号；<br>**B**：退役 `E0117` 并另立新码。 | **选 A** |

---

## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）

> **评审范围**：本提案 `v1` 全文（`develop` @ `df7d0c6eb`）。依据 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步。评审期间未改动本提案正文、任何现行规范卷、真值源、生成物、编译器或语料。
> **证据口径**：标“实测”的结论来自当前编译器（`node compiler/src/jenny.ts check`）在探针上的实际输出，探针与复现命令见 [`docs/tests/2026-12-11_metaprog_review_probes/`](../../../tests/2026-12-11_metaprog_review_probes/README.md)；标“条文”的结论只引现行规范原文与行号；其余为推导，单独注明。

### A.1 总体结论

**需修订后再拍板（无 Blocker；Major 6 项、Minor 6 项）。**

宿主边界（只开放给 `@spin fn`）、逐分量全称约束、三态保留与 `.spun` 全检的设计方向正确，与 `P-30 v2` 拍板 2A / 8A / 9A 一致，也守住了 `R03 §3` 定义处检查与字典模式。问题集中在两处：
- 文法增量缺了 5 处产生式，所以 §3 的写法大多不能按 `R14` 落地；
- 诊断码分工与现行 `R15` / 编译器不一致。

还有 2 处语义边界没写清：与已落地的元组协议归纳的关系，以及展开后 `W0203` 的噪音。

### A.2 Major

**M1　文法增量缺 5 处产生式（实测 + 条文）**

§3.1 只扩了 `PackGenericParam`，§5.2 触点也只写了 `PackGenericParam` 与 `SpinIterable`。正文实际用到下列写法，现行 `R14` 均不支持：

| 写法 | 现行文法 | 实测 |
| :--- | :--- | :--- |
| `mut ...args: T` / `own ...args: T` | `VariadicParam = "..." , Ident , ":" , TypeExpr`（`R14` 第 200 行）不含 `ParamMode` | `fn f(mut ...xs: i64)` 报 `E0105`（“期望形参名，得到 `...`”，`p07`） |
| 调用点转发 `inner(...args)` / `inner(mut ...args)` / `inner(own ...args)` | `Arg = [ Ident , ":" ] , [ "mut" \| "own" ] , Expr`（第 324 行），`PrimaryExpr` 不以 `...` 开头 | `g(...t)` 报 `E0105`（“期望表达式，得到 `...`”，`p08`） |
| 元组包类型 `(...T)` | `BaseType` 的元组分支要求 `"(" , TypeExpr , "," , TypeExpr , …`（第 222 行），单元素圆括号是分组（第 223 行） | 推导：`(...T)` 无产生式 |
| `pack_len<...T>()` / `pack_types<...T>()` | `TypeArg = TypeExpr … \| ConstArgExpr`（第 239 行）不含 `...Ident` | 推导：无产生式 |
| `$a.type` / `$ty` 在类型位 | `type` 是保留字，`TypeExpr` / `TypePath` 无 `MetaIdent` 分支 | 推导：与 `P-16 v2` 附录 A M1 同一缺口 |

此外，`pack_len<...T>()` 要用在 `@spin if`、`const { }` 与 `[N]U` 长度位，它是 `PrimaryExpr` 级的上下文关键字，不只限于 `SpinIterable`。应与 `sizeof` 同列登记进 `R14 §1.2` 第 34 行。“零新增保留字”可以成立，但上下文关键字要登记。

**建议**：§3.1 给出完整的 `R14 附录 A` 增量，并与 `P-16 v2` 的 `MetaIdent` 类型位 / 标识符位增量合成同一份，交由 `S3-Spin-4` 或 `P29b-1` 统一 `grammar-sync`。转发写法建议限定为“实参位整项是 `[mut|own] ...Ident`，且 `Ident` 是形参包名”，不开放任意表达式的展开。

**M2　诊断码分工与现行 `R15` / 编译器不一致，`P29b-Q4` 的“收窄”描述有误（实测 + 条文）**

- §3.1 第 1 条写“同一 `TypeParams` 列表中至多一个参数包、必须位于最后一项、禁止与 `ConstGenericParam` 同列表（违者报 `E0117`）”，§5.1 `N4` 也写“前三者报 `E0117`”。
- 现行事实如下：
  - `R15` 第 43 行把“参数包形参带约束 / 位置不对（`P-29`）”归 `E0105`；
  - 实测 `fn f<...T, U>()` 报 `E0105`（“类型参数包必须是参数列表的最后一项”，`p09`）；
  - `fn f<...A, ...B>()` 报 `E0105`（“同一泛型参数列表至多声明一个类型参数包”，`p22`）；
  - `fn f<...T: Eq>()` 报 `E0105`（“类型参数包不允许写约束”，`p10`）；
  - 只有与 `const` 同列表（`p11`）和非 `@builtin` 宿主（`p12`、`p23`）报 `E0117`。
- **建议**：
  - 维持现行分工：位置与多包仍归 `E0105`（解析期），`E0117` 只管“宿主不允许 + 与 `const` 同列表”；
  - 本提案要做的是从 `R15` `E0105` 条文中**删去“带约束”**（因为约束将被允许），并把 `E0117` 的宿主条件从“非 `@builtin`”改为“非 `@builtin` 且非 `@spin fn`”；
  - 同步修正 §3.1、§5.1 `N4` 与 `P29b-Q4` 的文字。

**M3　与已落地元组协议归纳、`P-06 v2` 元组 `Debug` 的关系没写，总计划的范围描述与本提案不符（条文）**

- `P-29a`（归档）§4.6 与 `R03 §1.2`（第 85 行）已让元组的 `Eq` / `Ord` / `Hash` / `Default` / `Clone` 按分量归纳，没有个数上限（`T12` 已退役）。`P-06 v2` 第 341 行又为元组定义了内建合成 `Debug`。
- 本提案 §4.2 的 `debug_tuple` 示例等于在用户层重写了一遍内建的元组 `Debug`，容易让读者误以为“元组协议要靠 `@spin` 包实现”。
- [`v0.3` 协同总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 第 157 行又把“`Tuple<...T>` 通用 Trait 归纳”列为 `P-29b` 的交付物，本提案正文没有这一项。
- **建议**：
  - 正文明写：元组内建协议归纳维持编译器内建（`P-29a` / `P-06 v2`），本提案不提供也不允许 `impl<...T: X> X for (...T)`。这类 `impl` 属于 `P29b-Q1` 已排除的宿主，应在 `N1` 补一条反例；
  - 把示例换成非协议的用户函数，例如 `write_all`、`total_size`；
  - 同时修正总计划第 157 行的范围描述。

**M4　展开后的 `W0203` 噪音与 `own` 形参包的调用点规则（实测 + 推导）**

- 异构 `own ...xs: T` 混合 `TrivialCopy` 与 `NeedsDrop` 分量时，调用点只对 `NeedsDrop` 实参写 `own`（对 `TrivialCopy` 写 `own` 报 `W0203`）。这是逐分量判定，§3.2 表中“调用点须与包模态一致”的说法容易被读成“每个实参都写 `own`”，应改为逐分量说明。
- 模板体内写 `consume(own $a)`，若某分量是 `i64`，展开后的 `.spun` 就是 `consume(own __p0)`。实测同构写法报 `W0203`（`p13`）。这类警告不可由用户在 `.spun` 中修，也不该要求模板作者按分量写 `@spin if` 去消除。
- **建议**：与 `P-16 v2` 附录 A m4 统一规定：`W0203` 在模板源层面判定，`own` 作用于类型依赖包或 `T` 的表达式时视为“未定泛型”（`R15` 第 165 行本就豁免“未定泛型 `T`”），展开后不再报。

**M5　实例身份与函数作值未覆盖包的特有情形（推导）**

- **空包实例名**：0 元实例的名字（§5.1 `P1` 的 `write_all(mut buf)`）若按 §4.1 示例的拼接法会得到 `write_all__spin_`。拍板 9A 只要求“由 `CanonicalTypeKey` 元组确定性生成”，没规定编码必须**单射**。按下划线拼接的类型名，在类型 `A_B` 与两分量 `A`、`B` 之间会撞名。建议规定长度前缀或分隔符转义的单射编码，并用用户标识符写不出的保留前缀。
- **函数作值**：`P-30` §3.4.2 允许 `@spin fn` 作值，由期望 `fn` 类型推实参。本提案没写包怎样从期望类型 `fn(A, B, C) -> R` 推出（元数取自期望类型，逐分量匹配），也没写 `own` / `mut` 包与 `fn(own A, …)` 的模态对应。
- **转发给非 `@spin` 定元函数**：`inner(...args)` 只写了转发给另一个 `@spin fn`。转发给普通定元函数，例如 `g(a: i64, b: bool)` 接 `g(...args)`，展开后就是普通调用，按元数与类型照常检查。建议明确允许，否则须明确禁止。

**M6　同构值层变参 `...xs: i64` 的现状与二者区分（条文）**

- §3.2 注说同构值层变参“未实现”，现行 `R14` 第 196、200 行已有 `VariadicParam` 产生式。**实测现状比“未实现”更糟**：`fn f(...xs: i64)` 的声明零诊断通过，没有 `E0109` 门禁；调用 `f(1, 2)` 却报 `E0346`（“调用实参 2 个，签名要求 0 个”，`p25`），即变参形参被静默丢弃。这是现行缺口，与本提案无关，建议另行登记，并在本提案里写明这一现状。
- 区分规则是“右侧 `TypeExpr` 恰好是本声明的包名时按异构包处理”，这要到名字解析阶段才能判定（与模块级同名类型 `T` 的遮蔽关系要写明，例如包名遮蔽外层类型名、同层重名报 `E0317`）。
- **建议**：补一行现状实测，并在 `R14` 第 200 行注释中写明这条区分规则。

### A.3 Minor

1. **m1**　`@spin for [$i,] $a in pack(args)` 的双绑定是（下标, 值），`P-16 v2` 的 `@spin for $f, $v in fields_of(expr)` 是（描述符, 值），单绑定时前者绑值、后者绑描述符。建议两案统一写成一张“迭代源 × 绑定位”表，避免 AI 混淆。
2. **m2**　`(...T)` 代入 $k < 2$ 时报 `E0345`（类型不兼容）不太贴切：这是元数约束。建议文案指明“元组包至少 2 个分量”，或由实例化点报 `E0515` 并附原因。
3. **m3**　`MAX_PACK_ARITY = 32` 超限报 `SPIN_EVAL_ERROR`。建议写明它与 `MAX_SPIN_UNROLL = 256` 的关系：包展开轮数受两者中较小者约束。
4. **m4**　§4.2 `hash_tuple` 依赖的 `std.hash.Hasher` 只存在于[标准库接口清单](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md)第 117 行的计划里，尚未落地。示例应标“依赖批次 S1 `std.hash`”。
5. **m5**　§1.1 引用 `scalars.jni#L1633` 与 `R15` `#L55` 时应写明基线提交，行号会漂移。`R14` 第 210 行已核实无误。
6. **m6**　`P1` 期望“`.spun` 分别展开 0 参体与 3 参体”。0 参体中 `@spin for $a in pack(args)` 展开为空，函数体只剩签名，应注明 `void ! FmtError` 空体隐式返回成功。

### A.4 对待裁定项的独立建议

| 编号 | 评审建议 | 理由与条件 |
| :-: | :--- | :--- |
| `P29b-Q1` | **A**，并补写“禁止 `impl<...T>`” | 与 M3 一致；用户结构体包与包化 `impl` 都会把实例化复杂度带进普通泛型 |
| `P29b-Q2` | **A**，条件是登记上下文关键字并补产生式（M1），且与 `P-16` 统一绑定次序（m1） | 命名风格与 `fields_of` / `variants_of` 一致，比新运算符更易被 AI 正确使用 |
| `P29b-Q3` | **A**，条件是补转发产生式（M1）、逐分量写明调用点 `own` / `mut`（M4）、写定 `W0203` 的模板层判定 | 三态是 `R08` 的核心；只开只读包会迫使用户手写 `take2` / `take3` 样板，与动机相悖 |
| `P29b-Q4` | **A（保留 `E0117`）**，但按 M2 改写收窄内容 | 位置 / 多包保持 `E0105`；从 `E0105` 去掉“带约束”；`E0117` 宿主条件改为“非 `@builtin` 且非 `@spin fn`” |
| **新增 `P29b-Q5`** | 包实例名的单射编码与保留前缀（M5） | 建议由 `P-30` `S3-Spin-4` 统一规定，本案与 `P-16` 共用 |
| **新增 `P29b-Q6`** | 是否允许 `...args` 转发给非 `@spin` 定元函数（M5） | 建议允许，展开后按普通调用检查 |

### A.5 复测清单（修订稿复审时逐条回放）

`p07`–`p13`、`p22`、`p23`、`p25`（见 [`docs/tests/2026-12-11_metaprog_review_probes/README.md`](../../../tests/2026-12-11_metaprog_review_probes/README.md)）。修订稿须给出 §4.1 `write_all` 0 元 / 4 元 `.spun` 展开的手写等价程序，并在当前编译器上双端零诊断运行。
