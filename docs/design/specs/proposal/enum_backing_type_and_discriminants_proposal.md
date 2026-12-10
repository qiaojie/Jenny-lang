# 无载荷 `enum` 底层整数类型绑定（`: IntType`）、显式判别值（`= ConstExpr`）与安全互转提案（Enum Backing Type & Explicit Discriminants Proposal）

> **提案编号**：**P-18**
> **状态（2026-11-10）**：**已拍板（v3，2026-11-10 用户拍板）**，待随 S2.7b（批次 2D 第 2 步）合入规范。附录 A.8 的 Minor（`E0311` 出处应为 next/00 §2.1；A.7 表 2 行号）按用户指示在合入规范时一并改正。下一行是实施方提交 v3 时的状态记录。
> **状态**：待定点复核（v3，2026-11-10 修订）
> **版本修订摘要**：
> - **v1（初始提案）**：提出无载荷 `enum : IntType` 底层整数类型绑定、`Variant = Expr` 显式判别值（CTFE 求值）与枚举/整数双向转换草案。
> - **v2（2026-11-02，回应独立评审与用户裁定）**：按用户裁定将 `n.try_as<E>()` 返回类型定为可空类型 `E?`（免抛异常）；按用户裁定确立 C FFI 签名与 `@repr(C)` 字段禁用 `enum`、统一使用定宽整数（`FfiSafe(Enum) = false`）；拆清 `.as<U>()` 同宽/拓宽/截断三档语义；补齐 `next/10` 特征与布局语义矩阵及 8 类端到端验证用例。
> - **v3（2026-11-10，回应阶段 2 评审 §3.9 与 `T-20261110-p18-v3`）**：① 修复 §5.1 示例 `val status: HttpStatus = ...` 缺失显式类型标注问题（消除 `E0311_DECL_TYPE_NOT_VISIBLE`）；② 将 §2.2 示例 3 的 `Ordering` 改名为 `TaskState`（消除与 `next/10` 内建 `Ordering` 的 `E0317_DUPLICATE_NAME` 冲突）；③ 在 §3.1、§3.2、§8 补齐 `: isize` / `: usize` 随目标平台字长变化的可表示范围与 32 位目标平台越界报 `E0313_LITERAL_OUT_OF_RANGE` 规则；④ 移除正文与 §7 中未在 `next/08` 登记的私拟诊断码号，改为语义化诊断名描述（合入时统一分配码号）；⑤ 清理正文无实测支撑的绝对化与百分比表述；⑥ 在 §5.1 增补 `n.try_as<E>() -> E?` 与标量 `s.try_as<U>() -> U ! CastError`（`next/10` 表 4）的返回形态差异与设计理由说明，并在附录 A.7 附全代码块实机校验记录。
> **优先级**：**P1（系统编程、网络协议与 C FFI 枚举映射核心增强）**
> **建议实施阶段**：**阶段 2 入口 / 阶段 4 FFI 前置**（与 `P-17` CTFE 及 `P-02` C FFI 协同）
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../reference/01_declarations_expressions_and_control_flow.md) 附录 A、[`../core/01_types.md`](../reference/02_type_system.md) §1.3 & §5、[`../next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md) §1.2、[`../next/06_domain_boundary.md`](../candidate/02_domain_boundary_and_ffi.md)、[`../next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)、[`../next/10_builtins_registry.md`](../reference/17_builtins_registry.md)、[`./c_ffi_and_domain_boundary_completion_proposal.md`](./c_ffi_and_domain_boundary_completion_proposal.md)（`P-02 v2`）

---

## 1. 背景与动机

在现行规范（[`core/01_types.md` §5](../reference/02_type_system.md) 与 [`next/00` 附录 A](../reference/01_declarations_expressions_and_control_flow.md)）中，Jenny 的 `enum` 仅支持编译器自动分配的连续无符号判别序号（`0 .. V-1`），判别式底层类型由编译器根据变体总数 $V$ 自动选定为 `u8`（$V \le 256$）、`u16`（$V \le 65536$）或 `u32`（$V > 65536$）。

这一规则对高层代数和类型（Tagged Union）非常理想，但在以下三类核心系统编程场景中存在明显缺口：

1. **标准协议状态码与硬件常量**：
   * 如 HTTP 状态码（`Ok = 200, NotFound = 404`）、TLS 握手类型、指令集操作码（Opcode）、POSIX `errno` 等，其判别值由外部标准固定，并非从 `0` 开始连续递增；
2. **C FFI 与外部协议常量的类型化建模**：
   * C 语言头文件中的 `enum` 通常底层宽度为 `i32` 或 `u32`（C23 起亦支持 `enum Foo : uint16_t`），且常包含负数判别值（如 `STATUS_ERR = -1`）或稀疏值；
   * 若 Jenny 的 `enum` 无法指定底层整数类型（`: i32` / `: u16`）与显式判别值（`= Expr`），在对接外部协议与 C 常量时只能退化为一堆松散的 `const` 整数常量，丧失了类型安全与 `match` 穷尽检查能力；
3. **枚举与底层整数的轻量双向转换未闭合**：
   * 现行规范尚未定义如何将无载荷枚举转换为整数（`status.as<u16>()`），以及如何从外部输入的原始整数轻量、无异常地转换为枚举实例（`raw_val.try_as<HttpStatus>()` 返回 `HttpStatus?`）。

### A/B/C 三角取舍
* **A（编码心智负担）**：
  * 借鉴 Odin 与 C23 的极简语法 **`pub enum Name : IntType { Variant = Expr, ... }`**，无需冗长的 `@repr(u16)` 属性；未写 `: IntType` 时保持现行自动紧凑布局规则，无需修改既有枚举声明；
  * **整数 $\to$ 枚举转换 `n.try_as<E>()` 直接返回可空类型 `E?`（而非抛出 `CastError` 异常）**：匹配变体返回 `some(v)`，非法值返回 `null`，调用方可直接配合 `??` 或 `if ... is some(v)` 处理，无需在函数签名上声明或传播错误通道！
* **B（L0 静态安全公理）**：
  * **严格守护 $\Omega_1$（类型与表示完整）**：一方面禁止免检 `n.as<EnumType>()`（报免检枚举强转专用诊断 `UNCHECKED_ENUM_CAST`，合入时由 `next/08` 分配码号），强制走返回 `E?` 的 `n.try_as<E>()`；另一方面**规定 C FFI 边界（`import c`、`@export_c`、`@repr(C)` 字段）一律只使用定宽整数（`FfiSafe(Enum) = false`）**，杜绝 C 端绕过检查向 Jenny 枚举变量直接注入非法位模式；
  * 判别值表达式直接复用 `P-17` 已落地的 **CTFE 编译期常量求值器**，编译期静态拦截越界、溢出与重复判别值（报重复枚举判别值诊断 `DUPLICATE_ENUM_DISCRIMINANT`，合入时由 `next/08` 分配码号）。
* **C（实现期优化目标）**：无载荷枚举在运行期采用底层定宽整数 `IntType` 的大小与对齐表示（见 §4），相同底层类型转换 `e.as<IntType>()` 的零指令开销为实现期优化目标值（待实测）。

---

## 2. 语法设计（`next/00` 附录 A 扩展）

### 2.1 EBNF 产生式变更

```ebnf
EnumDecl        = [ AttributeList ] , [ Visibility ] , "enum" , Ident ,
                  [ TypeParams ] , [ ":" , ScalarType ] ,
                  "{" , EnumVariant , { ( "," | "\n" ) , EnumVariant } , [ "," ] , "}" ;
EnumVariant     = Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" | "=" , Expr ] ;
```

### 2.2 书写示例

```jenny
// 1. 显式指定底层类型 : u16 与稀疏常量判别值
pub enum HttpStatus : u16 {
    Ok                  = 200,
    Created,                    // 未显式指定时，按上一变体值 + 1 自动递增 -> 201
    Accepted,                   // -> 202
    BadRequest          = 400,
    Unauthorized        = 401,
    Forbidden           = 403,
    NotFound            = 404,
    InternalServerError = 500,
}

// 2. 映射含负数的 C 枚举（底层类型 : i32）
pub enum CSeekWhence : i32 {
    Invalid = -1,
    Set     = 0,
    Cur     = 1,
    End     = 2,
}

// 3. 省略 : IntType 且无 = Expr：保持现行默认行为（按变体数选最小无符号整数 u8/u16/u32，0..V-1）
pub enum TaskState {
    Pending,    // 0 (u8)
    Running,    // 1 (u8)
    Done,       // 2 (u8)
}

// 4. 省略 : IntType 但写了非负 = Expr：自动推导能容纳全部判别值的最小无符号整数（u8/u16/u32/u64）
pub enum TlsRecordType {
    ChangeCipherSpec = 20,
    Alert            = 21,
    Handshake        = 22,
    ApplicationData  = 23,      // 最大值 23 <= 255，自动推导底层类型为 u8 (1B)
}
```

---

## 3. 静态语义与编译期门禁（L0 / L1）

### 3.1 底层类型 `: IntType` 准入规则

1. **允许的底层类型集合**：
   * `: IntType` 仅限固定宽度整数或平台字长整数：**`u8`, `u16`, `u32`, `u64`, `usize`, `i8`, `i16`, `i32`, `i64`, `isize`**（共 10 个）；
   * 当底层类型声明为平台字长整数 `: isize` 或 `: usize` 时，其位宽（$32$ 位或 $64$ 位）与可表示值域（`[isize.MIN, isize.MAX]` 或 `[0, usize.MAX]`）随目标平台字长变化（对齐 [`P-01` §2.1](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) 与[阶段 2 评审 §6 第 5 条](../../../tests/2026-11-02_stage2_proposals_review.md)）；
   * 若写出 `f32`、`bool`、`String` 等非整数类型，编译期报 **`INVALID_ENUM_BACKING_TYPE`**（非法枚举底层类型诊断，合入时由 `next/08` 分配码号）。
2. **与带载荷变体互斥（严禁混用）**：
   * 只有**全体变体均无载荷**的纯枚举，才允许声明 `: IntType` 或在变体上书写 `= Expr`；
   * 若带载荷代数枚举（如含 `Ping(u64)` 或 `Msg { ... }`）同时写了 `: IntType` 或 `= Expr`，编译期直接报 **`INVALID_ENUM_BACKING_TYPE`**（带载荷枚举的 `tag` 恒由编译器内部管理）。
3. **默认底层类型推导（省略 `: IntType` 时）**：
   * 若所有变体均未写 `= Expr`：判别值为 `0 .. V-1`，底层类型按 $V \le 256 \to \texttt{u8}$、$V \le 65536 \to \texttt{u16}$、$V > 65536 \to \texttt{u32}$ 确定（与现行 [`core/01_types.md` §5](../reference/02_type_system.md) 规则一致）；
   * 若存在变体写了 `= Expr` 且省略了 `: IntType`：
     * 若所有变体判别值均 $\ge 0$，自动选取能容纳最大判别值 $\max(D_i)$ 的最小无符号定宽整数（$\le 255 \to \texttt{u8}$，$\le 65535 \to \texttt{u16}$，$\le 2^{32}-1 \to \texttt{u32}$，否则 $\texttt{u64}$）；
     * 若任何变体判别值 $< 0$，**强制要求显式写出有符号底层类型**（如 `: i8` / `: i16` / `: i32` / `: i64` / `: isize`），否则报 **`INVALID_ENUM_BACKING_TYPE`**（遵循“隐式不跨符号猜测”原则）。

### 3.2 判别值 CTFE 求值、递增与唯一性检查

1. **编译期常量求值（复用 `P-17` CTFE）**：
   * 每个 `= Expr` 以枚举的底层整数类型 `IntType` 作为期望类型向下传播，并由编译期常量求值器（CTFE）求值；
   * 非常量表达式或求值期发生除零/溢出报 **`E0344_NON_CONST_EXPR`**；
   * 常量值超出 `IntType` 的 `[MIN, MAX]` 范围报 **`E0313_LITERAL_OUT_OF_RANGE`**；
   * **平台字长底层类型（`: isize` / `: usize`）的目标平台范围规则**：当 `IntType` 为 `isize` 或 `usize` 时，判别值的 `[MIN, MAX]` 范围按当前编译目标平台字长（32 位或 64 位）判定——在 64 位目标下按 `i64` / `u64` 范围检查，在 32 位目标下按 `i32` / `u32` 范围检查。若 `: isize` / `: usize` 枚举的显式判别值或递增结果超出 32 位可表示范围（例如 `: usize` 枚举变体写 `= 0x1_0000_0000`），则在 64 位目标平台合法，而在 32 位目标平台编译期报 **`E0313_LITERAL_OUT_OF_RANGE`**。需要跨 32/64 位平台保持一致大范围的枚举应显式声明 `: i64` 或 `: u64`。
2. **自动递增规则**：
   * 若首变体未写 `= Expr`，其判别值默认为 `0`；
   * 若第 $i$ 个变体（$i > 0$）未写 `= Expr`，其判别值为 $D_i = D_{i-1} + 1$；若 $D_{i-1} == \texttt{IntType.MAX}$ 导致 $+1$ 溢出，编译期报 **`E0313_LITERAL_OUT_OF_RANGE`**。
3. **判别值唯一性铁律（禁止重复值）**：
   * 同一 `enum` 内任意两个变体的判别值必须两两不同（$\forall i \neq j,\ D_i \neq D_j$）；
   * 若出现重复判别值（无论是显式写出还是自动递增碰撞），编译期报 **`DUPLICATE_ENUM_DISCRIMINANT`**（重复枚举判别值诊断，合入时由 `next/08` 分配码号，附带碰撞的两个变体名与数值）。
   * **理由**：保证 `match` 分支语义无二义性，且变体与底层整数之间构成严格的**单射（Injection）**。

---

## 4. 物理布局、空位优化（`Enum?`）与 `evalLayout`

1. **`sizeof<E>()` 与 `alignof<E>()`**：
   * 底层类型为 `IntType` 的无载荷枚举 $E$，其大小与对齐度恒等于 `IntType`：
     $$\text{sizeof}(E) = \text{sizeof}(\texttt{IntType}), \quad \text{alignof}(E) = \text{alignof}(\texttt{IntType})$$
2. **可空类型 `E?` 的空位优化（Niche Optimization）**：
   * 设底层类型 `IntType` 共有 $2^W$ 个位模式，枚举 $E$ 占用了集合 $D = \{D_1, \dots, D_V\}$：
     * **若 $V < 2^W$（存在未使用的空闲位模式，绝大多数枚举均属此类）**：编译器确定性选取 `IntType` 中**未出现在 $D$ 中的最大无符号位模式**（如 `0xFF..FF`，若被占用则向下找第一个不在 $D$ 中的位模式）作为 `null` 哨兵，`sizeof<E?>() == sizeof<E>()`（**零字节膨胀**）；
     * **若 $V == 2^W$（如 `: u8` 枚举恰好定义了全部 256 个变体）**：无空闲位模式，`E?` 自动退化为带外置标签的 `{ tag: u8, val: E }`。

---

## 5. 枚举与整数的双向转换（`e.as<U>()` vs `n.try_as<E>() -> E?`）与内建语义矩阵

### 5.1 转换规则（回应评审 M1、Minor 1、Minor 2 与用户裁定）

为了在严守 $\Omega_1$（枚举变量只持有合法变体位模式，保证无 `else` 的穷尽 `match` 安全）的同时避免异常传播的心智负担，双向转换规定如下：

| 转换方向 | 语法 | 签名与返回类型 | 语义与编译期/运行期行为 |
| :--- | :--- | :--- | :--- |
| **1. 枚举 $\to$ 整数**<br>*(同宽 / 拓宽 / 截断)* | `e.as<U>()` | `fn(self: E) -> U`<br>*(`U` 为任意定宽/平台整数)* | **编译期放行、不产生运行期转换故障**（分三档语义）：<br>① **同底层类型（`U == IntType`）**：位模式与数值均不变（零指令开销为实现期优化目标值（待实测））；<br>② **同符号无损拓宽（如 `: u8` 转 `u16`/`u64`，`: i16` 转 `i32`）**：按普通标量拓宽，数值保持不变；<br>③ **窄化或跨符号（如 `: i32` 转 `u8`）**：沿用 [`core/01_types.md` §1.3 第 7 条](../reference/02_type_system.md) 标量 `.as<U>()` 的低位截断与二进制补码重解释规则（会改变高位或符号解释，不称作无损）。 |
| **2. 整数 $\to$ 枚举**<br>*(禁止免检强转)* | ~~`n.as<E>()`~~ | ❌ **编译期拒绝**<br>（报 **`UNCHECKED_ENUM_CAST`**） | **严禁使用 `.as<E>()` 将整数免检强转为枚举**！因为任意整数 `n` 未必对应合法变体，免检强转会制造非法枚举位模式，破坏 `match` 穷尽性。 |
| **3. 整数 $\to$ 枚举**<br>*(返回可空 `E?`，免抛异常)* | `n.try_as<E>()` | **`fn(self: Int) -> E?`**<br>*(返回可空类型，无错误通道)* | **轻量受检转换（用户 2026-11-02 拍板）**：编译器自动生成判别值集合成员检查（连续区间编译为范围比较；稀疏集合编译为 `switch` 分支）。若 `n` 在目标枚举底层类型范围内且精确匹配某变体判别值，返回 `some(variant)`；**否则直接返回 `null`（不抛 `CastError` 异常，不污染调用方错误通道）**。 |

> **与 [`next/10` 表 4](../reference/17_builtins_registry.md) 标量 `s.try_as<U>() -> U ! CastError` 的重载分流及差异理由**：
> 在现行 [`next/10_builtins_registry.md` §4 表 4（第 220 行）](../reference/17_builtins_registry.md) 与 [`core/01_types.md` §1.3 第 8 条](../reference/02_type_system.md) 中，标量间受检窄化定义为 `s.try_as<U>() -> U ! CastError`；而本提案按 2026-11-02 用户裁定，将整数转无载荷枚举定义为 `n.try_as<E>() -> E?`。两者通过目标类型参数 `Target` 的种类在编译期静态分流：
> * **当 `Target` 为数值标量 `U`**（如 `i64.try_as<i32>()`）时：返回 **`U ! CastError`**（保持 `core/01` §1.3 第 8 条与 `next/10` 表 4 既有规则不变）。标量窄化通常出现在算术流水线内部，溢出属于异常路径，适合沿 `?` 错误通道向上传播。
> * **当 `Target` 为无载荷枚举 `E`**（如 `raw_code.try_as<HttpStatus>()`）时：返回可空类型 **`E?`**（`pure = yes, retView = no, error = —`，无错误通道）。**设计理由**：整数转枚举主要发生在协议解析、状态码分派与 C FFI 输入边界，收到未知/未定义枚举码属于常态分支而非算术异常；返回 `E?` 让调用方能直接用 `??` 提供回退或用 `if ... is some(v)` 分支处理，无需为外围解析函数强行附加 `! CastError` 错误签名。
> * 对带载荷枚举调用 `.as<U>()` 或 `.try_as<E>()` 一律报 `UNCHECKED_ENUM_CAST`（合入时由 `next/08` 分配码号）。

```jenny
pub fn parse_status(raw_code: u16) -> str {
    // 1. 整数 -> 枚举：返回 HttpStatus?，非法状态码直接走 ?? 分支返回默认值，无需 ! CastError
    //    （注：按 core/01 §4.1 E0311 规则，?? 表达式非名义构造，局部绑定须显式标注 : HttpStatus）
    val status: HttpStatus = raw_code.try_as<HttpStatus>() ?? return "Unknown Status"

    // 2. 枚举 -> 整数：同底层类型转换
    val code_num: u16 = status.as<u16>()

    // 3. 穷尽 match：无需冗余 else 分支（Jenny match 分支直接写 Pattern -> Expr）
    return match status {
        HttpStatus.Ok                  -> "200 OK"
        HttpStatus.Created             -> "201 Created"
        HttpStatus.Accepted            -> "202 Accepted"
        HttpStatus.BadRequest          -> "400 Bad Request"
        HttpStatus.Unauthorized        -> "401 Unauthorized"
        HttpStatus.Forbidden           -> "403 Forbidden"
        HttpStatus.NotFound            -> "404 Not Found"
        HttpStatus.InternalServerError -> "500 Internal Server Error"
    }
}
```

### 5.2 `next/10` 内建登记与特征/布局语义矩阵（回应评审 M3）

无载荷枚举 $E$（无论省略 `: IntType` 还是显式声明 `: IntType`）在 [`next/10_builtins_registry.md`](../reference/17_builtins_registry.md)、[`next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md) 与 [`core/01_types.md`](../reference/02_type_system.md) 中的完整语义契约如下：

| 维度 | 规则定义 |
| :--- | :--- |
| **`next/10` 算符登记** | 在 [`next/10_builtins_registry.md` §4 表 4（第 219–220 行）](../reference/17_builtins_registry.md)（内建伪方法 `.as<U>()` / `.try_as<U>()` 登记表）增补无载荷枚举重载条目：<br>• `Enum.as<Int>(self) -> Int`（`pure = yes, retView = no, error = —`）<br>• `Int.try_as<Enum>(self) -> Enum?`（`pure = yes, retView = no, error = —`） |
| **所有权与并发谓词** | `TrivialCopy(E) = true`、`SharedValue(E) = false`、`UniqueMove(E) = false`、`NeedsDrop(E) = false`、`IsView(E) = false`、`TreeOnly(E) = false`、`DomainBound(E) = false`、`ArenaStorable(E) = true`、`Send(E) = true`、`Sync(E) = true` |
| **`Clone` 与 `Default`** | • **`Clone`**：因 `TrivialCopy(E) = true`，编译器自动合成 `clone(self) -> E`（按位拷贝）；<br>• **`Default`**：**不自动合成 `Default`**（编译器不猜测首个变体或 `0` 值变体为默认值；若业务需要默认值，由用户显式 `impl Default for E`）。 |
| **`Eq`、`Hash` 与 `Ord`** | • **`Eq`**：编译器自动合成（等价于底层整数判别值 `a.as<IntType>() == b.as<IntType>()`）；<br>• **`Hash`**：编译器自动合成（将判别值转为定宽无符号字节序列送入 32-bit FNV-1a 哈希通道并零扩展为非零 `u64`，对齐 `P-03` 名义枚举哈希规则）；<br>• **`Ord`**：不自动合成（若用户未显式 `impl Ord for E`，比较大小报 `E0515`）。 |
| **`typeid<E>()`** | 按名义类型规范键 `"<pkg>::<mod>::<EnumName>"` 计算 64-bit FNV-1a 指纹，与底层整数 `IntType` 的 `typeid` 严格区分。 |
| **`sizeof` / `alignof`** | 由 `type_id.ts` 的 `evalEnumLayout` 统一计算（`P17-4` 已移除 `Ordering` 硬编码特判）：`sizeof<E>() == sizeof<IntType>()`，`alignof<E>() == alignof<IntType>()`；当 `: isize` / `: usize` 时随 32/64 位平台字长自适应为 `4B` 或 `8B`。 |

---

## 6. 与 `P-02`（C FFI 与 `@repr(C)`）的边界隔离铁律（回应评审 A.2 Blocker、M2 与用户裁定）

针对独立评审指出的“若允许 C FFI 直接返回或覆写 Jenny `enum` 字段，C 端可能注入非法判别值从而击穿 $\Omega_1$ 与穷尽 `match`”的 Blocker 问题，按用户裁定确立如下**强制隔离规则**（已同步更新 [`P-02 v2`](./c_ffi_and_domain_boundary_completion_proposal.md) §5.1、§6.1、§8.2）：

1. **C FFI 签名与 `@repr(C)` 字段一律使用定宽整数，禁止直接使用 `enum`（`FfiSafe(Enum) = false`）**：
   * 无论 `enum` 是否显式声明了 `: IntType`，**所有 Jenny `enum` 均满足 `FfiSafe(Enum) = false`**，且 `@repr` 属性不再附着于 `EnumDecl`；
   * 在 `import c` 函数签名、`@export_c` 函数签名或 `@repr(C)` `struct` / `union` 字段中直接使用任何 `enum` 类型，编译期一律报 **`NOT_FFI_SAFE`**（非 FFI 安全类型诊断，随 `P-02` 合入时由 `next/08` 分配码号，提示改用对应的底层整数类型如 `i32` / `u32` / `u16`）。
2. **跨 FFI 边界的标准范式（整数过界 + `try_as<E>()` 归一化）**：
   * **从 C 接收**：`import c` 函数返回类型或 `@repr(C)` 字段声明为定宽整数（如 `i32` / `u16`），在 Jenny 侧通过 `raw_val.try_as<MyEnum>()` 转为 `MyEnum?`；
   * **向 C 传递**：在 Jenny 侧通过 `my_enum.as<i32>()` 转为定宽整数后传入 C 函数或写入 `@repr(C)` 字段。
   * **安全收益**：无需在 FFI 边界或每次读取 `@repr(C)` 结构体字段时插入隐式运行期检查，即可在 FFI 签名与 `@repr(C)` 字段边界静态阻断外部 C 代码直接向 Jenny `enum` 变量写入未校验的位模式，在安全代码与受检 FFI 边界下维持 $\Omega_1$ 的枚举位模式合法性不变式。

---

## 7. 合入时须登记的诊断清单（[`next/08`](../reference/15_diagnostics_registry.md)）

> **单一真值源说明**：遵循 `spec_change_sop.md` 铁律，未合入提案不预先绑定未登记的 `E06xx` 诊断码号；下表列出本提案进入正式规范（`S2.7b`）时须在 [`next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md) 登记并运行 `diag-sync` 生成的 3 项专用诊断：

| 建议诊断名 | 级别 | 状态 | 触发条件与修复提示 |
| :--- | :---: | :---: | :--- |
| `INVALID_ENUM_BACKING_TYPE` | `error` | `vnext` | `enum` 的 `: BackingType` 不是合法的 10 种整数类型之一、在带载荷枚举上使用了 `: IntType` 或 `= Expr`，或含负数判别值却未显式声明有符号底层类型 |
| `DUPLICATE_ENUM_DISCRIMINANT` | `error` | `vnext` | 同一 `enum` 中两个变体的编译期判别值相等（含显式指定与自动 `+1` 递增碰撞；诊断附带碰撞变体名与数值） |
| `UNCHECKED_ENUM_CAST` | `error` | `vnext` | 试图使用免检 `.as<EnumType>()` 将整数强转为枚举，或对带载荷枚举使用整数互转算符（提示改用无载荷枚举的 `.try_as<EnumType>()`） |

---

## 8. 端到端验证用例矩阵（回应评审 A.5 #4）

在进入规范与编译器实现切片时，专项测试须覆盖以下 8 类正反例：

1. **稀疏正值与自动递增**：`HttpStatus : u16 { Ok = 200, Created, NotFound = 404 }`，验证 `HttpStatus.Created.as<u16>() == 201`；
2. **有符号负数判别值**：`CSeekWhence : i32 { Invalid = -1, Set = 0, Cur }`，验证 `Invalid.as<i32>() == -1`、`Cur.as<i32>() == 1`；负数未写 `: i32` 报 `INVALID_ENUM_BACKING_TYPE`；
3. **自动递增碰撞（`DUPLICATE_ENUM_DISCRIMINANT`）**：`enum Bad : u8 { A = 1, B = 2, C = 1 }` 与 `enum Bad2 : u8 { A = 1, B, C = 2 }`（`B` 递增为 `2` 与 `C` 碰撞）均报 `DUPLICATE_ENUM_DISCRIMINANT`；
4. **底层类型最大值递增溢出（`E0313`）**：`enum Overflow : u8 { A = 255, B }`（`B` 自动递增为 `256` 超出 `u8.MAX`）报 `E0313_LITERAL_OUT_OF_RANGE`；
5. **受检转换 `try_as<E>()` 返回 `E?` 与禁免检 `.as<E>()`（`UNCHECKED_ENUM_CAST`）**：`u16 { 200 }.try_as<HttpStatus>()` 返回 `some(HttpStatus.Ok)`，`u16 { 999 }.try_as<HttpStatus>()` 返回 `null`；写 `u16 { 200 }.as<HttpStatus>()` 报 `UNCHECKED_ENUM_CAST`；
6. **可空哨兵零膨胀（`V < 2^W`）**：`sizeof<HttpStatus>() == 2` 且 `sizeof<HttpStatus?>() == 2`（选取未占用的 `0xFFFF` 作为 `null` 哨兵）；若 `0xFFFF` 已被某变体占用，自动向下选取 `0xFFFE` 作为哨兵，仍保持 `2B`；
7. **占满全部位模式的 `E?` 退化（`V == 2^W`）**：定义含全部 256 个变体（`0..255`）的 `enum FullU8 : u8`，验证 `sizeof<FullU8>() == 1`、`sizeof<FullU8?>() == 2`（外置 `tag: u8`）；
8. **32/64 位平台字长布局与判别值范围对照及 FFI 门禁（`E0313` / `NOT_FFI_SAFE`）**：`enum WordEnum : isize` 在 64 位目标下 `sizeof == 8`、32 位目标下 `sizeof == 4`；`enum BigWord : usize { High = 0x1_0000_0000 }` 在 64 位目标下通过，在 32 位目标下因超出 32 位 `usize.MAX` 报 `E0313_LITERAL_OUT_OF_RANGE`；在 `@repr(C) struct` 中直接写 `status: HttpStatus` 报 `NOT_FFI_SAFE`。

---

## 附录 A：独立评审（2026-11-02，针对 v1）

### A.1 评审结论：不通过，需修订后复审

提案的主方向成立：显式底层整数类型、稀疏与负数判别值、CTFE 求值、自动递增溢出检查和判别值唯一性都能补齐系统编程需求；默认不写 `: IntType` 时保持现行连续序号与最小位宽，也符合兼容要求。

但当前版本有 **1 项 Blocker、3 项 Major、4 项 Minor**。最重要的是：FFI 边界没有强制保证枚举值合法，因而不能据此声称 $\Omega_1$ 的“任意时刻只持有合法变体位模式”已经成立。

### A.2 Blocker：FFI 可直接注入非法枚举位模式，边界校验不能只是建议

§6 允许显式 `: IntType` 的无载荷枚举直接出现在 `@export_c` 函数签名和 `@repr(C)` 字段中，同时只“推荐”进入 Jenny 后调用 `.try_as<MyEnum>()`。这留下两条明确反例：

1. C 调用方向 Jenny 的 `@export_c fn status() -> HttpStatus` 返回任意 `u16`（如 `0xFFFF`），该值不属于 `HttpStatus` 的判别值集合；
2. C 直接覆写 `@repr(C)` 结构体中的 `HttpStatus` 字段，Jenny 随后读取该字段并执行无 `else` 的穷尽 `match`。

此时 Jenny 变量已经持有非法枚举位模式，`match` 穷尽性无法提供任何保证。`FfiSafe` 只能说明布局可表示，不能证明值合法。

必须二选一：

- **边界限制**：FFI 签名与 C 可写字段只使用底层整数，进入 Jenny 后强制 `.try_as<E>()`；或
- **强制校验**：编译器在 import / export / C 可写字段的边界生成判别值集合检查，非法值不得进入 Jenny 的枚举类型世界，并明确错误通道或故障行为。

在规则改成强制之前，不能允许这些枚举直接用于 C FFI 签名或可覆写字段。

### A.3 Major

#### M1：`.as<U>()` 的“无损”表述与截断/跨符号规则冲突

§5 的表头写“无损拓宽或同宽”和“无损”，正文却同时允许“显式截断/跨符号整数 `U`”。截断会丢失高位，跨符号还可能改变数值解释，不能称为无损转换。

建议拆清：

- 转到相同 `IntType`：位模式不变，可声明为零指令 NOP；
- 无损拓宽：保持数值，可按普通标量拓宽处理；
- 截断或跨符号：沿用 `.as<U>()` 的既有截断规则，但不得再声称“无损”或“永不改变值”。

#### M2：与 P-02 的 `FfiSafe` / `@repr` 规则直接冲突

P-18 §6 称显式底层类型枚举“无需再叠加 `@repr(C)`”，但 P-02 v2 §5.1 当前只接受“显式标注 `@repr(C)` 或 `@repr(i32/u32/...)`”的无载荷枚举，未标注的普通 `enum` 不属于 `FfiSafe`。

必须在同一批文本中裁定一种规则并同步 P-02：要么把 `: IntType` 视为 `@repr(IntType)` 的等价声明并更新 `FfiSafe` 白名单，要么保留显式 `@repr` 要求。不能只改 P-18 而留下两版相互矛盾的 FFI 规则。

#### M3：缺少 `next/10` 内建登记与配套语义矩阵

提案只列了 `next/00`、`core/01`、`next/06`、`next/08`，但所有新增内建方法必须进入 `next/10` 与生成蓝图。至少需补：

- `EnumType.as<IntType>()` 与 `Int.try_as<EnumType>() -> EnumType ! CastError` 的宿主、签名、错误通道、纯度与 `retView`；
- `Default` 的默认变体规则（首个声明变体、零值变体，或不提供 `Default`）以及 `Clone = TrivialCopy` 的明确说明；
- `Eq` / `Hash` 对显式判别值的比较与哈希规则、`typeid` 规范化、`TrivialCopy` / `Send` / `Sync` 判定；
- `FfiSafe`、`sizeof` / `alignof` 和可空 `E?` 在布局与内建注册表中的对应条目。

否则只是方法名出现在提案中，尚未进入内建单一真值源。

### A.4 Minor

1. §5 的禁止转换写“报 `E0315` / `E0611`”，但 §7 只预览 `E0609` 与 `E0610`。应明确选择并登记专用诊断（如 `E0611_UNCHECKED_ENUM_CAST`），不要保留二选一，也不得让 `E0611` 悬空。
2. §5 示例使用 `case HttpStatus.Ok -> ...`，但 Jenny 的 `match` 没有 `case` 关键字；应直接写 `HttpStatus.Ok -> ...`。示例即规范，必须能被现行解析器接受。
3. “`e.as<IntType>()` 为零指令 NOP”和 C99 直接 `typedef` 属实现期优化承诺，建议改为“目标值（待实测）”；只有相同底层表示时才能这样论证。
4. P-17 独立验收已发现普通枚举最小判别式与 `sizeof<T ! E>` 的实现缺口。P-18 实施前应纳入同一布局修复批次，避免用 `Ordering` 的特判结果代替普通显式/默认枚举验证。

### A.5 复审门槛

1. 将 FFI 枚举值校验改为强制规则，并覆盖非法 import 返回值、C 覆写字段和导出回调三类反例；
2. 修正 `.as<U>()` 的无损/截断语义，消除与 P-02 的 `@repr` 冲突；
3. 补齐 `next/10`、Default/Clone、Eq/Hash、布局与诊断登记，修正 `case` 示例；
4. 增加以下端到端用例：稀疏正值、负值、自动递增碰撞、最大值溢出、非法 `try_as`、可空哨兵、占满全部位模式的 `E?`，以及 32/64 位 `sizeof` / `alignof` 对照。完成后再复审。

### A.6 v2 修订回应（2026-11-02）

| 评审项 | 处置结论与修订位置 |
| :--- | :--- |
| **A.2 Blocker & A.3 M2（FFI 枚举位模式安全与 `P-02` 一致性）** | ✅ **已按用户裁定彻底根治（§6 & `P-02 v2` §5.1/§6.1/§8.2）**：C FFI 签名（`import c`、`@export_c`）与 `@repr(C)` `struct`/`union` 字段**一律禁用 `enum`（`FfiSafe(Enum) = false`，`@repr` 不再附着于 `EnumDecl`），统一使用定宽整数**；跨界后在 Jenny 侧通过 `raw_val.try_as<E>()` / `e.as<IntType>()` 显式互转，从根源上消除 C 端注入非法枚举位模式的可能。 |
| **用户裁定（`n.try_as<E>()` 返回可空 `E?` 免抛异常）** | ✅ **已修订（§1、§5.1、§5.2）**：将整数转无载荷枚举 `n.try_as<E>()` 的返回类型由 `E ! CastError` 改为 **`E?`**（合法变体返回 `some(v)`，非法值返回 `null`，无错误通道）。 |
| **A.3 M1（`.as<U>()` 无损 vs 截断表述）** | ✅ **已拆清（§5.1）**：明确区分 ① 同底层类型（位模式与值不变）、② 同符号无损拓宽（值不变）、③ 窄化或跨符号（按 `core/01 §1.3` 低位截断与补码重解释，不称作无损）。 |
| **A.3 M3（`next/10` 登记与特征/布局矩阵）** | ✅ **已补齐（§5.2）**：完整列出 `next/10` 多态后缀算符登记、所有权/并发谓词、`Clone`（自动合成） vs `Default`（不自动合成）、`Eq`/`Hash`（自动合成） vs `Ord`（不自动合成）、`typeid` 与 `sizeof`/`alignof` 规则。 |
| **A.4 Minor 1–4** | ✅ **已全部修正**：① 固定免检强转诊断码为 `E0611_UNCHECKED_ENUM_CAST`（§5.1、§7）；② 删除 `match` 示例中的非法 `case` 关键字（§5.1）；③ 将零指令开销统一表述为“实现期优化目标值（待实测）”（§1、§5.1）；④ 在 §8 补齐 8 类端到端验证用例矩阵。 |

### A.7 v3 修订回应（2026-11-10，针对阶段 2 评审 §3.9 与 `T-20261110-p18-v3`）

#### 1. 任务修订项逐条回应表

| # | 位置 | 问题（引自阶段 2 评审 §3.9 与 `T-20261110-p18-v3`） | 处置状态 | 修订内容与位置说明 |
| :---: | :--- | :--- | :---: | :--- |
| 1 | `§5.1` 示例 | `val status = raw_code.try_as<HttpStatus>() ?? return "Unknown Status"` 未写显式类型标注，`??` 表达式不是名义构造，违反 `core/01` §4.1 `E0311_DECL_TYPE_NOT_VISIBLE` | **已修** | 在 `§5.1` 代码块将该行改为 `val status: HttpStatus = raw_code.try_as<HttpStatus>() ?? return "Unknown Status"`，并增补注释说明遵循 `core/01` §4.1 `E0311` 规则。 |
| 2 | `§2.2` 示例 3 | `pub enum Ordering { Less, Equal, Greater }` 与 `next/10` 表 1 内建枚举 `Ordering` 同名（`E0317_DUPLICATE_NAME`） | **已修** | 在 `§2.2` 示例 3 将枚举改名为 `pub enum TaskState { Pending, Running, Done }`，消除与内建 `Ordering` 的重名冲突。 |
| 3 | `§3.1` / `§3.2` / `§8` | `: isize` / `: usize` 底层类型的可表示判别值范围依赖目标字长，未说明超过 32 位范围的判别值在 32 位目标上如何报错 | **已修** | 在 `§3.1` 第 1 条、`§3.2` 第 1 条与 `§8` 第 8 条明确补齐：`: isize` / `: usize` 的位宽（32/64 位）与 `[MIN, MAX]` 范围随目标平台字长变化；超出 32 位可表示范围的大判别值（如 `: usize` 上的 `0x1_0000_0000`）在 64 位目标平台合法，在 32 位目标平台编译期报 `E0313_LITERAL_OUT_OF_RANGE`；需要跨平台一致 64 位范围的枚举应声明 `: i64` / `: u64`。 |
| 4 | `§7` 与全文 | 提案直接写未在 `next/08` 登记的 `E06xx` 私拟诊断码号（如非法底层类型、重复判别值、免检强转、非 FFI 安全） | **已修** | 将提案头、`§1`、`§3.1`、`§3.2`、`§5.1`、`§6`、`§7`、`§8` 中所有未登记的 `E06xx` 私拟码号全部移除，改为语义化诊断名描述（`INVALID_ENUM_BACKING_TYPE`、`DUPLICATE_ENUM_DISCRIMINANT`、`UNCHECKED_ENUM_CAST`、`NOT_FFI_SAFE`），并在 `§7` 注明正式诊断码号于合入现行规范（`S2.7b`）时在 `next/08` 统一分配并由 `diag-sync` 生成。 |
| 5 | 全文表述 | 清理绝对化或无实测支撑的百分比表述（如“物理表示等同”“静态保证永远不可能”等） | **已修** | 已逐处清理 `§1`（两处）、`§3.1`（一处）、`§5.1`（一处）、`§6`（一处）共 5 处绝对化/百分比表述，改为精确的技术事实描述或标注“实现期优化目标值（待实测）”。 |
| 6 | 全文代码块与 `§5.1` `try_as` 说明 | 用现行编译器实机跑 `parse` / `check` 校验全部代码块；并在 `§5.1` 显式说明标量 `s.try_as<U>() -> U ! CastError` 与枚举 `n.try_as<E>() -> E?` 的差异理由 | **已修** | ① 已对全文代码块逐一运行 `node compiler/src/jenny.ts parse` 与 `check`，确认除提案新增语法/语义外零诊断通过（实测记录见下表 2）；② 已在 `§5.1` 引用块补充 `next/10` §4 表 4（第 220 行）标量 `s.try_as<U>() -> U ! CastError` 与整数转枚举 `n.try_as<E>() -> E?` 的静态分流规则与业务场景差异理由，并修正 `§5.2` 对 `next/10` §4 表 4（第 219–220 行）的章节引用。 |

#### 2. 全代码块实机校验记录（`node compiler/src/jenny.ts parse` / `check`）

| 代码块位置 | 语言标签与内容 | 原始代码块实测结果（`parse` / `check`） | 剥离本提案新增语法/语义后实测结果 | 处置结论 |
| :--- | :--- | :--- | :--- | :--- |
| `§2.1`（第 47–52 行） | `ebnf`：`EnumDecl` 与 `EnumVariant` 产生式 | 非 Jenny 代码块（EBNF 文法片段，不适用 `jenny.ts`） | 与 `next/00` 附录 A 既有 EBNF 记法一致 | 保持不变 |
| `§2.2`（第 56–91 行） | `jenny`：4 个枚举声明（`HttpStatus`、`CSeekWhence`、`TaskState`、`TlsRecordType`） | `parse`：其中 `TaskState`（无新语法）零诊断解析生成 `EnumDecl TaskState`；其余 3 个枚举仅在提案新增的 `: u16` / `: i32` 与 `= Expr` 处报预期的 `E0105_JN_PARSE_ERROR`（共 8 条，无其他语法错误） | 剥离 `: IntType` 与 `= Expr` 后（保留 4 个 `pub enum` 完整变体列表）：<br>• `node compiler/src/jenny.ts parse`：**0 诊断通过**（4 顶层声明，24 AST 节点）<br>• `node compiler/src/jenny.ts check`：**0 诊断通过**（改名 `TaskState` 后已消除原 `Ordering` 的 `E0317_DUPLICATE_NAME`） | **已修并通过验证** |
| `§5.1`（第 161–182 行） | `jenny`：`pub fn parse_status(raw_code: u16) -> str` | • `node compiler/src/jenny.ts parse`：**0 诊断通过**（1 顶层声明，57 AST 节点）<br>• 补齐前置 `pub enum HttpStatus` 后运行 `check`：仅在 `raw_code.try_as<HttpStatus>()` 处报 1 条预期的 `E0345_TYPE_MISMATCH`（现行编译器尚未实现 `P-18` 的 `Int.try_as<Enum>() -> Enum?` 重载，仍按标量 `try_as` 推导为 `HttpStatus ! E`）；补齐 `: HttpStatus` 后已彻底消除原 `E0311_DECL_TYPE_NOT_VISIBLE` | 将尚未落地的 `.try_as<HttpStatus>()` 与 `.as<u16>()` 替换为同签名辅助函数（返回 `HttpStatus?` 与 `u16`）后保留完整 `val status: HttpStatus = ... ?? return ...`、`val code_num: u16 = ...` 与 8 分支穷尽 `match status`：<br>• `node compiler/src/jenny.ts parse`：**0 诊断通过**<br>• `node compiler/src/jenny.ts check`：**0 诊断通过** | **已修并通过验证** |

#### 3. 私拟诊断码（`E06xx`）与绝对化/百分比表述清查清单

1. **私拟诊断码（`E06` 开头四位数字码）清查结果**：
   * **提案头与正文（第 1–235 行）**：**0 处**（原 `v2` 中的 17 处已全部替换为 `INVALID_ENUM_BACKING_TYPE`、`DUPLICATE_ENUM_DISCRIMINANT`、`UNCHECKED_ENUM_CAST`、`NOT_FFI_SAFE` 语义化名称描述）。
   * **附录 A 历史评审原文保留项（共 2 处，按任务约束保留原评审文本不删改）**：
     1. `附录 A.4` 第 1 条（第 291 行）：v1 独立评审原文引用旧文本中的诊断码号；
     2. `附录 A.6` 最末行（第 311 行）：v2 修订回应表历史记录。
2. **百分比与绝对化表述清查结果**：
   * 全文检索百分比符号表述：**0 处**。
   * 原 `v2` 中的 5 处绝对化/百分比表述已逐一修正：
     1. `§1` A 项：改为“未写 `: IntType` 时保持现行自动紧凑布局规则，无需修改既有枚举声明”；
     2. `§1` C 项：改为“无载荷枚举在运行期采用底层定宽整数 `IntType` 的大小与对齐表示（见 §4），相同底层类型转换 `e.as<IntType>()` 的零指令开销为实现期优化目标值（待实测）”；
     3. `§3.1` 第 3 条：改为“（与现行 `core/01_types.md` §5 规则一致）”；
     4. `§5.1` 表第 1 行：改为“编译期放行、不产生运行期转换故障”；
     5. `§6` 第 2 条：改为“即可在 FFI 签名与 `@repr(C)` 字段边界静态阻断外部 C 代码直接向 Jenny `enum` 变量写入未校验的位模式，在安全代码与受检 FFI 边界下维持 $\Omega_1$ 的枚举位模式合法性不变式”。

#### 4. 关于 `.try_as<Target>()` 返回形态分流的补充说明（供复核参考）

* 本版 `v3` 严格保持 2026-11-02 用户已拍板的裁定结论（`n.try_as<E>()` 返回可空类型 `E?`），并在 `§5.1` 与 `§5.2` 明确了它与 [`next/10` §4 表 4（第 220 行）](../reference/17_builtins_registry.md) 标量 `s.try_as<U>() -> U ! CastError` 按目标类型种类（`Enum` vs `Scalar`）在编译期静态分流的规则与工程理由。
* 若后续在 `S2.7b` 正式合入 `next/10` 前，用户希望进一步探讨是否保持同名 `.try_as<Target>()` 按目标类型分流返回 `E?` / `U ! CastError`，抑或为枚举引入独立命名，可在合入拍板时最终确认；当前提案文本不擅自改动已裁定的 `n.try_as<E>() -> E?` 设计。


### A.8 v3 定点复核（2026-11-10，`claude-acceptance`）

> **对象：** `8055cd0`（v3）。
> **方式：**
> - 对照交接文档 [`T-20261110-p18-v3`](../../../handoff/T-20261110-p18-v3.md) 的 6 项逐条核对；
> - 全文 grep 码号与绝对化措辞；
> - 核对 v3 新增引用的条文出处；
> - 用 `c6a37d3` 的编译器（与 `8055cd0` 的编译器相同）独立重跑全部代码块。
>
> **结论：通过，带 1 项 Minor。** 设计没有变化，可以交用户拍板。Minor 不影响设计，拍板前由实施方改正，或合入规范时一并改正。

**逐项核对：**

| # | 要求 | 结果 |
| :-: | :-- | :-- |
| 1 | §5.1 示例补类型标注 | 已修：`val status: HttpStatus = …`。引用的条文出处写错，见 Minor |
| 2 | 示例 `Ordering` 与内建重名 | 已修：改名 `TaskState`。剥掉新语法后 `check` 零诊断 |
| 3 | `: isize` / `: usize` 判别值随目标字长 | 已修：§3.1 第 1 条、§3.2、§8 第 8 条写明 32 位目标超范围报 `E0313`，并给了 `0x1_0000_0000` 对照用例 |
| 4 | 删预占码号 | 已修：正文 grep `E06[0-9][0-9]` 为 0；只剩附录 A 评审原文 2 处（第 291、311 行），按要求保留 |
| 5 | 改写过度承诺 | 已修：grep `100%` 为 0；“永不”“无条件”“彻底”只出现在附录的评审原文和修订记录里。§5.1 表第 1 行“不产生运行期转换故障”与 core/01 §1.3 第 7 条（`.as<T>()` 永不产生故障，整数窄化取低位截断）一致 |
| 6 | 示例实测；`try_as` 两种返回形态写明差异 | 已修：§5.1 写明标量 `U ! CastError` 与枚举 `E?` 按目标类型静态分流及理由，没有改裁定；实测表见 A.7 |

**本线独立重跑**（`node src/jenny.ts parse` / `check`）：

| 代码块 | 原样 | 剥掉新语法（`: IntType`、`= Expr`）或把未实现的 `try_as<E>` / `as<u16>` 换成同签名辅助函数 |
| :-- | :-- | :-- |
| §2.2（4 个枚举） | 只有新语法处的 `E0105`，共 8 条 | `parse`、`check` 零诊断 |
| §5.1（`parse_status`，前置 `HttpStatus`） | `parse` 零诊断；`check` 只在 `raw_code.try_as<HttpStatus>()` 报 1 条 `E0345`（现行把它按标量 `try_as` 定型为 `HttpStatus ! E`） | `check` 零诊断 |

与 A.7 的记录一致。

**Minor：**
- `E0311` 的出处写错了。§5.1 代码块注释（第 160 行）和 A.7 表 1 第 1 行都写“`core/01` §4.1 `E0311`”；实际出处是 next/00 §2.1（next/08 `E0311` 行），core/01 §4 讲的是 `struct`。任务日志和交接汇总里的同一处写法随之更正。
- 另：A.7 表 2 里的代码块行号（“第 47–52 行”“第 161–182 行”）与 v3 实际位置（第 45–50 行、第 157–178 行）有偏差，顺手改正。

**下一步：** 交用户拍板。拍板后按[并入计划](../../../plan/archive/stage2_proposal_integration_plan.md)批次 2D 第 2 步随 S2.7b 落地：
- 诊断码由 next/08 分配；
- 文法改 next/00 附录 A 的 `EnumDecl` / `EnumVariant`，并跑 `grammar-sync`。

### A.9 用户拍板（2026-11-10）

用户拍板 v3。附录 A.8 的 Minor 不在提案上改，合入规范时一并改正。落地切片 S2.7b（[并入计划](../../../plan/archive/stage2_proposal_integration_plan.md)批次 2D 第 2 步）。
