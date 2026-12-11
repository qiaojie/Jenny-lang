# P-29b：用户代码受控开放可变个数泛型参数包（`<...T>`）提案（`v1.2`）

- **提案编号**：`P-29b`
- **版本**：`v1.2`（2026-12-11 按[附录 A（独立红队评审报告）](#附录-a独立红队评审报告claude-acceptance2026-12-11)与[附录 C（`v1.1` 定点复核报告）](#附录-cv11-定点复核claude-acceptance2026-12-11)全项闭环，含 R-1 保留前缀口径统一；对账见[附录 B](#附录-bv1--v11-独立红队评审修订对账表2026-12-11)与[附录 D](#附录-dv11--v12-定点复核修订对账表2026-12-11)；承接已归档原案 [`P-29` (`P-29a`)](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) §7 第二步）
- **提案级别**：A 级（向用户 `@spin fn` 模板开放 `<...T>` 类型参数包、异构形参包与编译期展开，补齐完整 `R14` 产生式）
- **状态**：✅ **已整案拍板（`v1.2`，2026-12-11；待 `P-30` `S3-Spin-4` 与 `P-16` 落地后以单切片 `P29b-1` 在 Wave 2B 落地）**——用户确认 `P29b-Q1`～`Q6` 全部按 §6 推荐方案定案，拍板记录见[附录 F](#附录-f整案拍板结论2026-12-11)；同构变参现状登记为 [`D457`](../../../ledger/compiler.md#d457)。现行规范卷、真值源与编译器在该切片中同批切换
- **优先级**：**P1（`v0.3` 元编程三件套收官拼图，与 `P-30 v2`、`P-16 v2.2` 协同落地）**
- **建议实施阶段**：**`v0.3` Wave 2B（紧接 `P-30` `S3-Spin-4` 与 `P-16 v2.2` 落地，单切片 `P29b-1`，见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**
- **关联规范与提案**：
  - 前序已落地（只读归档）：[`P-29` (`P-29a`)](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md)（`@builtin` 专用 `<...T>` / `pub ...p: T`、`Tuple<...T>`、`.pN`、元组模式、`E0116`/`E0117` 与 `T12` 转正均已验收合入 `R01`/`R02`/`R14`/`R15`/`R17`）
  - 现行参考：[`R01`](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §7](../reference/02_type_system.md)、[`R03` §1/§3](../reference/03_traits_and_generics.md)、[`R08`](../reference/08_ownership_and_borrowing.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 协同专章与提案：待建 **`R19`**（[`P-30 v2`](./spin_metaprogramming_proposal.md) `@spin` 与 `const fn`，含 2026-12-11 附录 F / F.6.1–F.6.5 校订）、[`P-16 v2.2`](./compile_time_reflection_and_meta_attributes_proposal.md)（结构自省与 `@meta`）、[`P-06 v2`](./string_formatting_builder_and_literals_proposal.md)（`FmtWrite` / `Display` / `Debug`）
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[`AGENTS.md`](../../../../AGENTS.md) 铁律 3）。

---

## 1. 动机与现状基线

### 1.1 现行基线实况

`P-29a` 已在 `v0.2` 落地了全部元组基础设施（以下行号均按基线 `develop @ df7d0c6eb` 核对，闭环 m5）：
- `R14 附录 A` 已存在 `PackGenericParam = "..." , Ident`（L210），限定同列表至多一个、位于最后、不带约束、不与 `const` 同列表，且仅限 `@builtin` 声明（承载 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) L1633 的 `struct Tuple<...T> { pub ...p: T }`）；
- 现行诊断码实测分工（探针 `p09`–`p12` / `p22` / `p23`，闭环 M2）：参数包不在末尾（`<...T, U>`）、多包（`<...A, ...B>`）、带约束（`<...T: Eq>`）在解析期报 **`E0105_PARSE_ERROR`**；与 `const` 同列表及非 `@builtin` 宿主在语义期报 [`E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`](../reference/15_diagnostics_registry.md)（L55）；
- 元组访问 `.p0`/`.p1`、元组模式解构（`val`/`match`/`is`/`for`）及任意元数元组的协议归纳（`Eq`/`Ord`/`Hash`/`Default`/`Clone`，退役 `T12` 的 8 元上限）均已现行生效；[`P-06`](./string_formatting_builder_and_literals_proposal.md) 另为元组提供内建合成 `Debug`。
- **与内建元组协议的关系（闭环 M3）**：元组的全部内建协议归纳（`Eq`/`Ord`/`Hash`/`Default`/`Clone`/`Debug`）维持由编译器内建提供；本提案**不取代**这些内建归纳，也**不允许**用户编写 `impl<...T: Trait> Trait for (...T)`（归 `E0117` 禁止）。本提案专注解决用户层异构变参函数与任意元数元组工具函数。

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

### 3.1 完整 `R14` 文法增量、诊断码分工与宿主边界（闭环 M1 / M2 / M3）

1. **完整 `R14 附录 A` 文法增量（零新增全局保留字，与 [`P-16 v2.2`](./compile_time_reflection_and_meta_attributes_proposal.md) 共享 `MetaTypeExpr`）**：
   ```ebnf
   (* 1. 上下文关键字（R14 §1.2）：新增 PrimaryExpr 级 pack_len（与 sizeof 同列，可用于 @spin if / const{} / [N]U），
         及 SpinIterable 级 pack / pack_types *)
   PackGenericParam = "..." , Ident , [ ":" , TraitBounds ] ;
   VariadicParam    = [ ParamMode ] , "..." , Ident , ":" , TypeExpr ;   (* 允许 mut/own 修饰，闭环 p07；区分规则见 §3.2 注 *)
   BaseType         = ...
                    | "(" , "..." , Ident , ")"                          (* 元组包类型 (...T)，仅包名 T 作用域内合法 *)
                    | MetaTypeExpr ;                                     (* $a.type / $ty，与 P-16 v2.2 共用 *)
   TypeArg          = TypeExpr , [ "!" , ErrorSpec ]
                    | "..." , Ident                                      (* 承载 pack_len<...T>() 与 pack_types<...T>() *)
                    | ConstArgExpr ;
   Arg              = [ Ident , ":" ] , [ "mut" | "own" ] , Expr
                    | [ "mut" | "own" ] , "..." , Ident ;                (* 形参包转发：限定 Ident 为形参包名，不开放任意表达式展开，闭环 p08 *)
   PrimaryExpr      = ...
                    | "pack_len" , "<" , "..." , Ident , ">" , "(" , ")" ;
   SpinIterable     = ...
                    | "pack" , "(" , Ident , ")"
                    | "pack_types" , "<" , "..." , Ident , ">" , "(" , ")" ;
   ```
   - **严格对齐现行 `R15` / 编译器诊断码分工（闭环 M2 / `P29b-Q4`）**：
     - **维持解析期 `E0105_PARSE_ERROR`**：同一 `TypeParams` 列表中多于一个参数包（`<...A, ...B>`）或参数包不在最后一项（`<...T, U>`）继续在解析期报 **`E0105`**；同步从 `R15` `E0105` 判定文案中**删去“参数包形参带约束”**（因 `<...T: TraitBounds>` 现已合法）；
     - **精确收窄语义期 `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`**：保留“与 `ConstGenericParam` 同列表”不变，将宿主条件由“非 `@builtin` 声明”收窄为**“非 `@builtin` 且非 `@spin fn` 声明”**（普通 `fn`、用户 `struct`/`enum`/`trait`/`impl<...T>` 均维持 `E0117`）；
   - 允许在前置普通类型形参后尾随一个参数包，如 `@spin fn log_with<Ctx, ...T: Display>(ctx: Ctx, ...args: T)`；
   - 可选的 `TraitBounds`（如 `<...T: Display>` 或 `<...T: Eq + Hash>`）语义为**逐分量全称约束**：调用点代入实参类型序列 `(A_0, ..., A_{k-1})` 时，每个 $A_j$ 均须满足所声明的全部 Trait 约束（违者报 `E0515_TRAIT_BOUND_UNSATISFIED` 并指出具体第 $j$ 个分量与实参位置）；包约束不接受类型并集 `|`（`TypeUnionBound`）。
2. **首版允许声明 `<...T>` 的宿主边界（`P29b-Q1`）**：
   - **开放**：顶层自由 `@spin fn` 与固有 `impl` 内的 `@spin fn` 方法；
   - **继续保持 `E0117` 拒绝**：普通非 `@spin` 函数、用户自定义 `struct` / `enum` / `trait`（含包字段 `...p: T`），以及**包化 `impl<...T>`**（如 `impl<...T: Trait> Trait for (...T)`）；
   - **元数与展开硬上限（闭环 m3）**：单次实例化代入的类型参数包长度上限 **`MAX_PACK_ARITY = 32`**（超限报 `SPIN_EVAL_ERROR`）；包展开轮数受 `min(MAX_PACK_ARITY, MAX_SPIN_UNROLL)` 约束（单包至多 32 轮，复合多层 `@spin for` 总展开轮数仍受 `P-30` `MAX_SPIN_UNROLL = 256` 约束）。

### 3.2 形参包（`...args: T`）与元组包类型（`(...T)`）

在声明了 `<..., ...T>` 的 `@spin fn` 签名中，允许以两种正交形态接收参数包值：

| 形态 | 签名示例 | 允许元数 $k$ | `.spun` 展开结果（代入 `i64, String`） | 调用点写法与所有权规则（闭环 M4 / m2） |
| :--- | :--- | :---: | :--- | :--- |
| **1. 异构形参包** | `...args: T`<br>`mut ...args: T`<br>`own ...args: T` | **$0 \le k \le 32$**（允许 0 实参空包与单实参） | 展开为 $k$ 个独立具名形参：<br>`__p0: i64, __p1: String`（带对应 `mut`/`own` 修饰符，无尾随逗号） | `f(1, s)` / `f(mut a, mut b)` / `f(own x, 1)`：**逐分量按常规三态规则判定**——`mut` 实参必写 `mut`（漏写报 `E0106`）；`own ...args: T` 中对 `NeedsDrop` 具名实参必写 `own`（漏写报 `E0211`），对 `TrivialCopy` 具名实参直接传值（多写 `own` 报 `W0203`），右值临时量不写 `own`；形参包必须是函数最后一项形参 |
| **2. 元组包类型** | `t: (...T)`<br>`mut t: (...T)`<br>`own t: (...T)` | **$2 \le k \le 32$**（对齐 `R02 §7` 元组至少 2 分量） | 展开为具体元组类型：<br>`t: (i64, String)` | 传入普通元组值 `f((1, s))`；若代入 $k < 2$ 在实例化点报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（附原因：“元组包 `(...T)` 至少需要 2 个类型分量，当前仅提供 $k$ 个”） |

**关于现行 `R14` 同构值层变参 `...xs: i64` 的现状与名字解析区分（闭环 M6）**：
- **实测现状（探针 `p25`）**：现行 `R14` L196/L200 已有 `VariadicParam` 产生式，但编译器对 `fn f(...xs: i64)` 声明 0 诊断（无 `E0109` 门禁）、调用 `f(1, 2)` 却报 `E0346`（“签名要求 0 个实参”，变参形参被静默丢弃），属与本提案独立的现行缺口；
- **名字解析区分规则（同步写入 `R14` L200 注释）**：在名字解析阶段，若 `VariadicParam` 右侧的 `TypeExpr` 恰好解析为当前函数声明的 `PackGenericParam` 名称 `T`（泛型包名 `T` 按现行作用域规则不得与外层可见类型名重名遮蔽，违者报 `E0316`/`E0317`），则按本提案异构形参包处理；右侧解析为其他具体类型（如 `i64`）时归既有同构值层变参语法。

### 3.3 编译期包查询、`@spin for` 展开、实例名编码与函数作值（闭环 M4 / M5 / m1）

在声明了 `<...T>` 的 `@spin fn` 函数体内，提供三项与 [`P-16 v2.2`](./compile_time_reflection_and_meta_attributes_proposal.md) 共享 [`P-30 v2` 附录 F.6](./spin_metaprogramming_proposal.md#f6-s3-spin-4-与-p-16--p-29b-共享的-5-项统一契约补写-g2--g3-45--i2-12) 底座的编译期原语（绑定次序统一见 `P-30` F.6.4 表）：

1. **`pack_len<...T>() -> isize`（`PrimaryExpr` 级编译期常量表达式）**：
   - 返回当前实例化中参数包 `...T` 的分量个数 $k \in [0, 32]$（静态类型为 `isize`，可直接用于 `@spin if pack_len<...T>() == 0`、`const { ... }` 或 `[N]U` 数组长度）。
2. **`@spin for [$i,] $a in pack(args) { ... }`（展开形参包或元组包值）**：
   - 单绑定 `$a` 直接绑定值/位置；双绑定 `$i, $a` 为 `（isize 下标, 值/位置）`；
   - 当 `args` 为异构形参包名（`...args: T`）时：第 $j$ 轮（$0 \le j < k$）中，`$i` 展开为 `isize` 字面量 `0`, `1`, ..., `k-1`，`$a` 原地脱糖为对应展开形参位置 `__p0`, `__p1`, ...（完整继承只读 / `mut` / `own` 模态）；
   - 当 `t` 为元组包参数（`t: (...T)`）时：第 $j$ 轮中，`$elem` 原地脱糖为标准元组分量位置 **`t.p0`**, **`t.p1`**, ...（完整复用 `P-29a` 已落地的 `.pN` 借用/移动/视图溯源规则）；
   - 每轮内可通过 **`$a.type`**（共享 `P-16` `MetaTypeExpr`）引用当前分量的具体类型。
3. **`@spin for [$i,] $ty in pack_types<...T>() { ... }`（纯类型级包展开）**：
   - 单绑定 `$ty` 为类型占位，双绑定 `$i, $ty` 为 `（isize 下标, 类型占位）`；按顺序将 `$ty` 展开为类型位置的具体类型 `A_0`, `A_1`, ...。

**硬边界与共享底座规则（引用 `P-30 v2` 附录 F.6，闭环 M4 / M5 / `P29b-Q5`–`Q6`）**：
- **禁止跨界 `break`/`continue`**（报 `SPIN_EVAL_ERROR`），每轮独立块作用域并在本轮末尾按 LIFO 析构；
- **禁止包名直接作值**：在 `@spin for` 外部写 `val x = args` 报 `E0344_NON_CONST_EXPR`（提示改用 `@spin for $a in pack(args)`）；
- **`W0203` 模板源层判定（`P-30` F.6.2，闭环 M4）**：模板体内对包元素写 `consume(own $a)` 时，在模板源层面按“未定泛型”判定；展开至 `.spun` 代入 `TrivialCopy` 分量后**不再触发 `W0203`**；
- **形参包转发（闭环 M5 / `P29b-Q6`）**：支持 `callee(...args)` / `callee(mut ...args)` / `callee(own ...args)`，**既允许转发给另一个 `@spin fn` 模板（受实例化深度上限 32 约束），也允许转发给普通定元函数 `g`**（展开为标准调用 `g(__p0, __p1, ...)`，在 `.spun` 二阶段按普通调用校验元数 `E0346`、类型 `E0345` 与模态 `E0106`/`E0211`）；
- **单射实例名编码与 `.spun` 专用保留前缀（`P-30` F.6.3 / `P29b-Q5`，闭环 M5 / R-1）**：0 元空包与多分量包实例名均由 `S3-Spin-4` 统一按**带长度前缀或可逆转义分隔符的单射编码 + 含 `$` 的编译器保留前缀**（如 `__jn_spin$`）生成，且**含 `$` 的标识符仅在 `.spun` 内部解析模式下合法**（用户 `.jn`/`.jni` 中 `$` 只能作 `MetaIdent` 前缀，天然不可写出；0 元空包、`A_B` 与 `(A, B)` 绝不撞名）；
- **`@spin fn<...T>` 作函数值（对齐 `P-30` §3.4.2，闭环 M5）**：当包模板函数名直接用于期望类型为 `fn(P_0, ..., P_{k-1}) -> R` 的函数接口位置时，按期望函数签名反推出包元数 $k$ 与各分量类型，校验每个参数的模态（只读/`mut`/`own`）与形参包模态完全一致（否则报 `E0345`）并逐分量校验 `TraitBounds`（`E0515`），随后展开实例化为目标静态函数。

---

## 4. 完整示例、`.spun` 白盒展开与双端实测原型

### 4.1 零堆分配变参流式写入（联动 `P-06` `FmtWrite` & `Display`）

```jenny fragment
import std.fmt.{FmtWrite, FmtError, Display}

pub @spin fn write_all<...T: Display>(out: mut dyn FmtWrite, ...args: T) -> void ! FmtError {
    @spin for $a in pack(args) {
        $a.fmt_display(out)?
    }
}
```

调用 `write_all(mut buf)`（0 实参空包，展开为空体并按 `void ! FmtError` 隐式返回 `ok(void)`）与 `write_all(mut buf, "count=", 42, ", ok=", true)?` 时，`.spun/<caller>.spun.jn` 白盒展开为（无尾随逗号，实例名采用单射保留前缀编码）：

```jenny fragment
// @generated by jenny @spin — DO NOT EDIT
fn __jn_spin$write_all$0(out: mut dyn FmtWrite) -> void ! FmtError {
}

fn __jn_spin$write_all$4$7literal$3i64$7literal$4bool(
    out: mut dyn FmtWrite,
    __p0: literal,
    __p1: i64,
    __p2: literal,
    __p3: bool
) -> void ! FmtError {
    if true { __p0.fmt_display(out)? }
    if true { __p1.fmt_display(out)? }
    if true { __p2.fmt_display(out)? }
    if true { __p3.fmt_display(out)? }
}
```

**`.spun` 手写等价程序双端实测记录（回应附录 A.5）**：
完整等价程序落盘于 [`docs/tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn)（验证 0 参空包隐式返回 `ok` + 4 参异构展开拼接 `"count=42, ok=true"`；因 `P-06` 尚未落地标量内建 `Display`，原型以 3 个异构名义类型承载），在当前编译器实测通过：
- `node compiler/src/jenny.ts check`：**0 诊断（0 错误，0 警告）**；
- `node compiler/src/jenny.ts run --fn main`（`jrt`）：**`✓ main：pass`（1/1 通过）**；
- `node compiler/src/jenny.ts run --backend=c99 --rt-audit=alloc --fn main`：**返回 `0`，`JENNY_AUDIT_LIVE_ALLOCS(main)=0`**。

### 4.2 非协议用户工具函数示例：任意元数元组 CSV 输出、尺寸汇总与分量哈希（闭环 M3 / m4）

*(注：元组本身的 `Debug` / `Eq` / `Ord` / `Hash` / `Default` / `Clone` 协议归纳均维持编译器内建；以下为面向用户自定义格式/工具函数的典型用法。)*

```jenny fragment
import std.fmt.{FmtWrite, FmtError, Display}

pub @spin fn write_csv_tuple<...T: Display>(t: (...T), out: mut dyn FmtWrite) -> void ! FmtError {
    @spin for $i, $elem in pack(t) {
        @spin if $i > 0 {
            out.write_str(",")?
        }
        $elem.fmt_display(out)?
    }
}

pub @spin fn total_pack_size<...T>() -> usize {
    var total: usize = 0
    @spin for $ty in pack_types<...T>() {
        total += sizeof<$ty>()
    }
    return total
}

// 下例依赖标准库批次 S1 std.hash.Hasher（m4）
import std.hash.Hasher

pub @spin fn feed_tuple_hash<H: Hasher, ...T: Hash>(t: (...T), mut h: H) -> u32 {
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
| **`P1`** | `write_all(mut buf)`（0 实参空包）与 `write_all(mut buf, "count=", 42, ", ok=", true)`（4 实参） | `check` 0 诊断；0 参展开为空体并按 `void ! FmtError` 隐式返回 `ok`（闭环 m6），4 参展开为 4 参体，双端结果一致（已由 `p29b_spun_write_all_equiv.jn` 实测） |
| **`P2`** | `write_csv_tuple((1, "hi", true), mut buf)` 经 `pack(t)` 脱糖为 `.p0`/`.p1`/`.p2` | `check` 0 诊断，`jrt` 与 C99 输出 `1,hi,true` |
| **`P3`** | `@spin fn take_all<...T>(own ...xs: T)` 传入 `own h1, 42`（混排 `heap i64` 与 `i64`）并在体内写 `consume(own $a)` | 调用点逐分量判 `own`（漏写 `own h1` 报 `E0211`，`42` 不写 `own` 零警告）；`.spun` 展开体内 `own __p1` 按 `P-30` F.6.2 豁免 `W0203`，双端 0 泄漏 |
| **`P4`** | `@spin fn total_pack_size<...T>() -> usize` 与 `...args` 转发给普通定元函数 `g(a: i64, b: bool)` | 编译期静态展开，32/64 位双后端一致；转发普通定元函数按展开后普通调用检查通过 |
| **`N1`** | 普通非 `@spin` 函数 `fn bad<...T>(...xs: T)`、用户结构体 `struct Bad<...T> { ...p: T }` 或 `impl<...T: Eq> Eq for (...T)` | 静态报 **`E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED`**（闭环 M3） |
| **`N2`** | `<...T: Display>` 调用点第 2 个实参传入未实现 `Display` 的 `struct Foo {}` | 静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（附三段式定位指向第 2 实参） |
| **`N3`** | 在 `@spin for` 之外直接写 `val x = args`，或传入 `(...T)` 实参个数 `< 2` | 前者报 **`E0344`**；后者在实例化点报 **`E0515`**（元组包至少 2 分量，闭环 m2） |
| **`N4`** | 参数包不在末尾 `<...T, U>` / 双包 `<...A, ...B>`；与 `const` 同列表 `<const N: isize, ...T>`；实参数 `> 32` | 前两者解析期维持报 **`E0105`**（闭环 M2）；与 `const` 同列表报 **`E0117`**；超 32 实参报 **`SPIN_EVAL_ERROR`** |

### 5.2 全仓触点清单与单切片计划（`P29b-1`）

| 类别 | 触点文件 | 变更内容 |
| :--- | :--- | :--- |
| **真值源与规范** | `R14`（§1.2 上下文关键字 `pack_len`/`pack`/`pack_types` + 附录 A §3.1 全部 7 处产生式与 L200 区分注释）<br>`R15`（`E0105` 删“带约束”；`E0117` 宿主条件收窄为“非 `@builtin` 且非 `@spin fn`”）<br>`R19`（新增用户参数包专节） | 同步运行 `grammar-sync` / `diag-sync`，零新增全局保留字 |
| **前端与纺纱器** | `rd_parser.ts`、`surface_ast.ts`、`verify/decl_check/`（收窄 `E0117` 门禁、支持 `@spin fn<...T>` 调用点与函数值推断、逐分量 `TraitBounds` 与 `(...T)` 元数校验）、`sema/spin_weaver.ts`（展开形参包、支持转发给 `@spin fn` 与普通定元函数、`pack_len`/`pack`/`pack_types` 及 `P-30` F.6 单射编码与 `W0203` 豁免） | 完全复用 `P-30 v2` 五步 `.spun/` 管线与 `jrt`/`C99` 既有固定元数后端（零后端新代码生成逻辑） |
| **实施切片** | **`P29b-1`（单切片，排 `v0.3` Wave 2B）** | 紧接 `P-30 S3-Spin-4` 与 `P-16 v2.2` 落地，经 `E1`–`E50` 与 `jrt ↔ C99` 差分验真 |

---

## 6. 待裁定项（`P29b-Q1`～`Q6`，`v1.2` 正文已按推荐方案统一撰写，供用户拍板）

| 编号 | 裁定议题 | 候选方案对比与红队意见 | 推荐方案 |
| :---: | :--- | :--- | :---: |
| **`P29b-Q1`** | **首版参数包的语法开放宿主（闭环 M3）** | **A（推荐，红队复核同意）**：首版**仅向 `@spin fn`（自由函数与固有 `impl` 方法）开放 `<...T>` 与形参包 `...args: T` / 元组包 `(...T)`**；普通 `fn`、用户 `struct`/`enum`/`trait` 与包化 `impl<...T>` 均维持 `E0117`（元组内建协议归纳维持编译器内建）；<br>**B**：同步向用户 `struct` 或 `impl<...T>` 开放。 | **选 A** |
| **`P29b-Q2`** | **包展开语法命名（`pack` / `pack_types` / `pack_len`）** | **A（推荐，红队复核同意）**：采用与 `P-16 v2.2` 风格统一的上下文关键词 `pack(args)`、`pack_types<...T>()` 与 `PrimaryExpr` 级 `pack_len<...T>()`，绑定次序统一遵 `P-30` F.6.4 表；<br>**B**：引入新运算符/符号语法。 | **选 A** |
| **`P29b-Q3`** | **形参包的三态逐分量规则与 `W0203` 处置（闭环 M1 / M4）** | **A（推荐，红队复核同意）**：形参包支持只读 / `mut` / `own`；调用点逐分量按常规三态规则判定（`NeedsDrop` 必写 `own`，`TrivialCopy` 不写），模板体内 `own $a` 展开代入 `TrivialCopy` 豁免 `W0203`；<br>**B**：首版仅开放只读形参包。 | **选 A** |
| **`P29b-Q4`** | **`E0117` 与 `E0105` 诊断码分工（闭环 M2）** | **A（推荐，红队复核同意）**：**保留 `E0117` 不退役**——维持位置不在末尾 / 多包在解析期报 `E0105`，从 `E0105` 删去“带约束”，把 `E0117` 宿主条件收窄为“非 `@builtin` 且非 `@spin fn`”（保留与 `const` 同列表报 `E0117`）；<br>**B**：退役 `E0117` 并另立新码。 | **选 A** |
| **`P29b-Q5`** | **包实例名的单射编码与 `.spun` 专用保留前缀（闭环 M5 / R-1）** | **A（推荐，红队复核同意，已同步 `P-30` 附录 F.6.3）**：由 `P-30` `S3-Spin-4` 统一采用长度前缀/可逆转义单射编码与含 `$` 的 `.spun` 专用保留前缀（仅 `.spun` 解析模式合法，用户 `.jn` 源码不可写出），0 元空包、`A_B` 与 `(A, B)` 绝不撞名，供 `P-30`/`P-16`/`P-29b` 共用；<br>**B**：按简单下划线拼接（存在撞名风险，不可行）。 | **选 A** |
| **`P29b-Q6`** | **是否允许 `...args` 转发给非 `@spin` 普通定元函数（闭环 M5）** | **A（推荐，红队复核同意）**：允许 `g(...args)` / `g(mut ...args)` / `g(own ...args)` 转发给普通定元函数 `g`，展开为普通调用后按元数（`E0346`）、类型（`E0345`）与模态（`E0106`/`E0211`）常规检查；<br>**B**：仅限转发给另一个 `@spin fn`。 | **选 A** |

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

---

## 附录 B：`v1 → v1.1` 独立红队评审修订对账表（2026-12-11）

> **依据**：[附录 A（`claude-acceptance` 独立红队评审报告）](#附录-a独立红队评审报告claude-acceptance2026-12-11)（共 Blocker 0 / Major 6 / Minor 6；附录 A 原文保留不动）。

| 评审编号 | 级别 | 原问题摘要 | `v1.1` 修订处置与对应章节 | 性质 |
| :-: | :-: | :--- | :--- | :-: |
| **M1** | Major | 文法增量缺 5 处产生式（`ParamMode` 修饰 `VariadicParam`、转发实参 `...Ident`、`(...T)`、`TypeArg` `...Ident`、`MetaTypeExpr`）与上下文关键字登记 | **已闭环（§3.1、§5.2）**：补齐完整 `R14 附录 A` 增量（转发限定 `[mut\|own] ...Ident` 且 `Ident` 为形参包名，`MetaTypeExpr` 与 `P-16 v2.1` 共用），登记 `R14 §1.2` 上下文关键字 `pack_len`/`pack`/`pack_types`。 | 直接修订 |
| **M2** | Major | 诊断码分工与现行 `R15`/编译器实测不符（位置/多包报 `E0105`，非 `E0117`） | **已闭环（§1.1、§3.1、§5.1 `N4`、§5.2、`P29b-Q4`）**：维持位置/多包解析期报 `E0105`；从 `E0105` 删“带约束”；`E0117` 宿主条件收窄为“非 `@builtin` 且非 `@spin fn`”（保留与 `const` 同列表）。 | 直接修订 |
| **M3** | Major | 未说明与已落地元组协议归纳、`P-06` 元组 `Debug` 关系；`debug_tuple` 示例易误导；总计划 L157 残留“`Tuple<...T>` 通用 Trait 归纳” | **已闭环（§1.1、§3.1 #2、§4.2、§5.1 `N1`、`P29b-Q1` 及同步修正总计划 L157）**：明文写清内建协议归纳维持内建、禁写 `impl<...T>`（`E0117`）；示例换为 `write_csv_tuple`/`total_pack_size`/`feed_tuple_hash`；同步修正总计划 L157。 | 直接修订 |
| **M4** | Major | `own ...xs: T` 调用点未写明逐分量判定；`.spun` 展开代入 `TrivialCopy` 产生 `W0203` 噪音 | **已闭环（§3.2、§3.3、§5.1 `P3`、`P29b-Q3` 及 `P-30` F.6.2）**：明确调用点逐分量按常规三态判定；模板体内 `own $a` 统一按模板源层判定，展开后豁免 `W0203`。 | 待裁定（已按推荐入稿） |
| **M5** | Major | 空包与多分量实例名未要求单射编码；`@spin fn<...T>` 作函数值与转发给非 `@spin` 定元函数未覆盖 | **已闭环（§3.3、§4.1、`P29b-Q5`/`Q6` 及 `P-30` F.6.3）**：采纳长度前缀/可逆转义单射编码 + 保留前缀；补齐期望 `fn(...)` 反推包元数与模态规则；允许转发给普通定元函数；手写等价原型 [`p29b_spun_write_all_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn) 已双端实测 0 诊断 0 泄漏通过。 | 待裁定（已按推荐入稿） |
| **M6** | Major | 同构值层变参 `...xs: i64` 现状实测（`p25` 声明通过但调用报 `E0346`）与名字解析区分未写明 | **已闭环（§3.2 注、§5.2）**：如实记明 `p25` 现状（独立既有缺口）并在 `R14` L200 补名字解析区分与遮蔽规则（`E0316`/`E0317`）。 | 直接修订 |
| **m1–m6** | Minor | 绑定次序未统一表；`(...T)` $k<2$ 码号；`MAX_PACK_ARITY` 与 `MAX_SPIN_UNROLL` 关系；`Hasher` 依赖批次 S1；行号基线；0 参体隐式返回 | **已全部闭环**：统一表入 `P-30` F.6.4；`(...T)` $k<2$ 改为实例化点 `E0515`；明写 `min(32, 256)` 约束；标明 `std.hash` 依赖；标明基线 `df7d0c6eb`；明写 0 参 `void ! FmtError` 隐式返回 `ok`。 | 直接修订 |

---

## 附录 C：`v1.1` 定点复核（claude-acceptance，2026-12-11）

> **复核范围**：本提案 `v1.1`（提交 `de39d1b6e`）正文、附录 B 与等价原型 [`p29b_spun_write_all_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn)。附录 A 原文与 `07b38f2c3` 逐字一致。复核期间未改本提案正文、现行规范卷、真值源、生成物、编译器或语料。

### C.1 总体结论

**附录 A 的 6 项 Major、6 项 Minor 全部闭环，可以交用户拍板。** 新发现只有 1 项 Minor（与 `P-30` 附录 F.6.3 共有），可留到 `S3-Spin-4` / `P29b-1` 第 0 步校正，不阻塞拍板。

等价原型复跑：`check` 零诊断，`jrt` `✓ main：pass`，`--backend=c99 --rt-audit=alloc` 返回 `0`、`JENNY_AUDIT_LIVE_ALLOCS(main)=0`，与 §4.1 的记录一致。原型用 3 个名义类型代替 `literal` / `i64` / `bool`（标量内建 `Display` 要等 `P-06` 落地），所以它验证的是展开后的形态（0 参空体隐式返回成功、4 参异构逐个调用），不验证标量 `Display`。§4.1 已如实写明这一点。

### C.2 附录 A 发现逐条闭环核对

| 编号 | 判定 | 核对依据 |
| :-: | :-: | :--- |
| **M1** | ✅ | §3.1 补齐了 `PackGenericParam`、带 `ParamMode` 的 `VariadicParam`、`(...T)`、`TypeArg` 的 `"..." Ident` 分支、转发实参 `[mut\|own] ... Ident`（只限形参包名）、`pack_len` 与 `SpinIterable` 两支，`MetaTypeExpr` 与 `P-16 v2.1` 共用。附录 A 的 `p07` / `p08` 现行仍报 `E0105`（复跑结果一致），落地后转正 |
| **M2** | ✅ | 包位置错误与多包维持解析期 `E0105`（`p09` / `p22` 复跑仍是 `E0105`）；`E0105` 判定文案删去“带约束”（`p10` 落地后转正）；`E0117` 宿主条件收窄为“非 `@builtin` 且非 `@spin fn`”，`p11` / `p12` / `p23` 复跑仍是 `E0117`，与 `N1` / `N4` 一致 |
| **M3** | ✅ | 写明元组的内建协议归纳维持编译器内建，`impl<...T>` 继续报 `E0117`；示例换成非协议工具函数；总计划第 119、157 行已同步（核对过 diff） |
| **M4** | ✅ | §3.2 写明调用点逐分量按三态规则判定；`W0203` 改在模板源层判定（`P-30` F.6.2） |
| **M5** | ✅ | 单射实例名编码（F.6.3，`P29b-Q5`）、`@spin fn<...T>` 作函数值时按期望签名反推元数、允许转发给普通定元函数（`P29b-Q6`）都已写入 |
| **M6** | ✅ | 如实写了 `p25` 的现状（复跑仍是调用报 `E0346`），并写了 `...xs: T` 与 `...xs: i64` 的名字解析区分规则（`E0316` / `E0317` 均为现行已登记码） |
| **m1–m6** | ✅ | 绑定次序表并入 `P-30` F.6.4；`(...T)` 在 $k < 2$ 时按 A.3 m2 的建议在实例化点报 `E0515` 并附原因；写明 `min(MAX_PACK_ARITY, MAX_SPIN_UNROLL)`；标注依赖 `std.hash`；写明基线；写明 0 参空体隐式返回 `ok` |

### C.3 新发现

**R-1（Minor）`.spun` 实例名里的 `$` 与“用户源码写不出”的表述要统一口径（与 `P-30` F.6.3 共有）**

- §4.1 `.spun` 示例的实例名是 `__jn_spin$write_all$4$7literal...`。`.spun` 文件要按 `P-30` 两阶段管线重新解析，所以词法器必须接受这种名字；同时 `P-30` F.6.3 要求前缀“用户源码不可写出”。两者要同时成立，就只能让 `$` 进标识符这件事只在 `.spun` 解析模式下生效。
- F.6.3 末句又写“源码中若出现同前缀手写冲突报 `E0317`”：既然写不出，就不会冲突；如果能写出，就不叫保留前缀。
- **建议**：在 F.6.3 写明“保留前缀含 `$`，只在 `.spun` 解析模式下可作标识符；用户 `.jn` 中 `$` 只能作 `MetaIdent` 前缀”，删去 `E0317` 半句（或改为只在 `.spun` 内部撞名时作为编译器内部错误）。见 `P-30` 附录 I.2。

### C.4 对待裁定项的复核意见

`P29b-Q1`～`Q6`：同意全部按推荐（Q1 A、Q2 A、Q3 A、Q4 A、Q5 A、Q6 A）。

---

## 附录 D：`v1.1 → v1.2` 定点复核修订对账表（2026-12-11）

> **依据**：[附录 C（`claude-acceptance` 定点复核报告）](#附录-cv11-定点复核claude-acceptance2026-12-11)（共 0 Blocker / 0 Major / 1 Minor；附录 A / B / C 原文均保留不动）。

| 复核编号 | 级别 | 原问题摘要 | `v1.2` 修订处置与对应章节 | 性质 |
| :-: | :-: | :--- | :--- | :-: |
| **R-1** | Minor | `.spun` 实例名含 `$` 与 `P-30` F.6.3 “用户源码不可写出 / 手写冲突报 `E0317`”表述自相矛盾 | **已闭环（§3.3、`P29b-Q5`，同步 `P-30` 附录 F.6 #3）**：明确含 `$` 的编译器保留前缀（`__jn_spin$`）仅在 `.spun` 内部解析模式下可作标识符，用户 `.jn`/`.jni` 中 `$` 仅作 `MetaIdent` 前缀、天然不可写出；删去矛盾的 `E0317` 冲突表述。 | 直接修订 |

---

## 附录 E：`v1.2` 第二轮定点复核（claude-acceptance，2026-12-11）

> **复核范围**：附录 D 及 `v1.2` 正文改动（提交 `67edeecaf`）。附录 A、C 原文与 `80f2f34ad` 逐字一致。

- **R-1 ✅**：§3.3 与 `P29b-Q5` 写明含 `$` 的保留前缀只在 `.spun` 解析模式下合法，用户 `.jn` / `.jni` 中 `$` 只能作 `MetaIdent` 前缀，矛盾的 `E0317` 半句已删。与 `P-30` F.6 第 3 条口径一致。
- 其余改动都是版本号与交叉引用（`P-16 v2.2`、F.6 锚点）的同步，没有改变语义。新锚点 `#f6-s3-spin-4-与-p-16--p-29b-共享的-5-项统一契约补写-g2--g3-45--i2-12` 与 `P-30` 的 F.6 标题一致，`docs_audit` 失效链接为 0。
- 等价原型 [`p29b_spun_write_all_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn) 复跑三端通过。
- **结论：维持附录 C 的意见，可以交用户拍板。** `P29b-Q1`～`Q6` 同意全部按推荐（均为 A）。

---

## 附录 F：整案拍板结论（2026-12-11）

用户于 2026-12-11 确认 `P29b-Q1`～`Q6` 全部按 §6 推荐方案拍板（复核依据：[附录 C](#附录-cv11-定点复核claude-acceptance2026-12-11)、[附录 E](#附录-ev12-第二轮定点复核claude-acceptance2026-12-11)）：

| 编号 | 拍板结论 |
| :-: | :--- |
| `P29b-Q1` | A：首版只向 `@spin fn`（自由函数与固有 `impl` 方法）开放 `<...T>`、形参包与元组包；普通 `fn`、用户 `struct` / `enum` / `trait` 与 `impl<...T>` 维持 `E0117` |
| `P29b-Q2` | A：上下文关键字 `pack(args)`、`pack_types<...T>()`、`pack_len<...T>()`，绑定次序按 `P-30` F.6 第 4 条 |
| `P29b-Q3` | A：形参包支持只读 / `mut` / `own`，调用点逐分量按三态规则判定，`W0203` 在模板源层判定 |
| `P29b-Q4` | A：保留 `E0117`；位置错误与多包维持解析期 `E0105`，`E0105` 文案删“带约束”，`E0117` 宿主条件收窄为“非 `@builtin` 且非 `@spin fn`” |
| `P29b-Q5` | A：实例名单射编码，含 `$` 的保留前缀只在 `.spun` 解析模式下合法（`P-30` F.6 第 3 条） |
| `P29b-Q6` | A：允许 `...args` 转发给普通定元函数，展开后按普通调用检查 |

**后续**：单切片 `P29b-1`，排在 `P-30` `S3-Spin-4` 与 `P-16` 之后（[`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 车道 2）。同构变参 `...xs: i64` 的现状登记为 [`D457`](../../../ledger/compiler.md#d457)，落地时与 §3.2 的名字解析区分规则衔接。
