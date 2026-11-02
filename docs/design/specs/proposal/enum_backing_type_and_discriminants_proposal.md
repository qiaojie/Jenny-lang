# 无载荷 `enum` 底层整数类型绑定（`: IntType`）、显式判别值（`= ConstExpr`）与安全互转提案（Enum Backing Type & Explicit Discriminants Proposal）

> **提案编号**：**P-18**
> **状态**：待评审（v1，2026-11-02 起草）
> **优先级**：**P1（系统编程、网络协议与 C FFI 枚举映射核心增强）**
> **建议实施阶段**：**阶段 2 入口 / 阶段 4 FFI 前置**（与 `P-17` CTFE 及 `P-02` C FFI 协同）
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) 附录 A、[`../core/01_types.md`](../core/01_types.md) §1.3 & §5、[`../next/06_domain_boundary.md`](../next/06_domain_boundary.md)、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)、[`./c_ffi_and_domain_boundary_completion_proposal.md`](./c_ffi_and_domain_boundary_completion_proposal.md)（`P-02 v2`）

---

## 1. 背景与动机

在现行规范（[`core/01_types.md` §5](../core/01_types.md) 与 [`next/00` 附录 A](../next/00_syntax_and_control_flow.md)）中，Jenny 的 `enum` 仅支持编译器自动分配的连续无符号判别序号（`0 .. V-1`），判别式底层类型由编译器根据变体总数 $V$ 自动选定为 `u8`（$V \le 256$）、`u16`（$V \le 65536$）或 `u32`（$V > 65536$）。

这一规则对高层代数和类型（Tagged Union）非常理想，但在以下三类核心系统编程场景中存在明显缺口：

1. **标准协议状态码与硬件常量**：
   * 如 HTTP 状态码（`Ok = 200, NotFound = 404`）、TLS 握手类型、指令集操作码（Opcode）、POSIX `errno` 等，其判别值由外部标准固定，并非从 `0` 开始连续递增；
2. **C FFI 枚举 1:1 映射**：
   * C 语言头文件中的 `enum` 通常底层宽度为 `i32` 或 `u32`（C23 起亦支持 `enum Foo : uint16_t`），且常包含负数判别值（如 `STATUS_ERR = -1`）或稀疏值；
   * 若 Jenny 的 `enum` 无法指定底层整数类型（`: i32` / `: u16`）与显式判别值（`= Expr`），在与 C 交互时只能退化为一堆松散的 `const` 整数常量，丧失了类型安全与 `match` 穷尽检查能力；
3. **枚举与底层整数的安全双向转换未闭合**：
   * 现行规范尚未定义如何将无载荷枚举零成本转换为整数（`status.as<u16>()`），以及如何从外部输入的原始整数安全解析为枚举实例（`raw_val.try_as<HttpStatus>()?`）。

### A/B/C 三角取舍
* **A（编码心智负担）**：借鉴 Odin 与 C23 的极简语法 **`pub enum Name : IntType { Variant = Expr, ... }`**，无需冗长的 `@repr(u16)` 属性；未写 `: IntType` 时 100% 保持现有自动紧凑布局，零迁移负担。
* **B（L0 静态安全公理）**：
  * 严格区分**枚举 $\to$ 整数**（无损，`.as<IntType>()` 永不失败）与**整数 $\to$ 枚举**（受检，强制走 `.try_as<EnumType>() -> EnumType ! CastError`，禁止免检 `.as<EnumType>()` 构造非法枚举位模式，严格守护 $\Omega_1$ 类型与表示完整性）；
  * 判别值表达式直接复用 `P-17` 已落地的 **CTFE 编译期常量求值器**，编译期静态拦截越界、溢出与重复判别值。
* **C（实现期零成本）**：无载荷枚举在运行期与底层定宽整数 `IntType` 物理表示 100% 等同，C99 后端直接发射 `typedef IntType EnumName;`，`e.as<IntType>()` 为零指令 NOP。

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
pub enum Ordering {
    Less,       // 0 (u8)
    Equal,      // 1 (u8)
    Greater,    // 2 (u8)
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
   * 若写出 `f32`、`bool`、`String` 等非整数类型，编译期报 **`E0609_INVALID_ENUM_BACKING_TYPE`**。
2. **与带载荷变体互斥（严禁混用）**：
   * 只有**全体变体均无载荷**的纯枚举，才允许声明 `: IntType` 或在变体上书写 `= Expr`；
   * 若带载荷代数枚举（如含 `Ping(u64)` 或 `Msg { ... }`）同时写了 `: IntType` 或 `= Expr`，编译期直接报 **`E0609_INVALID_ENUM_BACKING_TYPE`**（带载荷枚举的 `tag` 恒由编译器内部管理）。
3. **默认底层类型推导（省略 `: IntType` 时）**：
   * 若所有变体均未写 `= Expr`：判别值为 `0 .. V-1`，底层类型按 $V \le 256 \to \texttt{u8}$、$V \le 65536 \to \texttt{u16}$、$V > 65536 \to \texttt{u32}$ 确定（与现行规则 100% 兼容）；
   * 若存在变体写了 `= Expr` 且省略了 `: IntType`：
     * 若所有变体判别值均 $\ge 0$，自动选取能容纳最大判别值 $\max(D_i)$ 的最小无符号定宽整数（$\le 255 \to \texttt{u8}$，$\le 65535 \to \texttt{u16}$，$\le 2^{32}-1 \to \texttt{u32}$，否则 $\texttt{u64}$）；
     * 若任何变体判别值 $< 0$，**强制要求显式写出有符号底层类型**（如 `: i8` / `: i16` / `: i32` / `: i64`），否则报 **`E0609_INVALID_ENUM_BACKING_TYPE`**（遵循“隐式不跨符号猜测”原则）。

### 3.2 判别值 CTFE 求值、递增与唯一性检查

1. **编译期常量求值（复用 `P-17` CTFE）**：
   * 每个 `= Expr` 以枚举的底层整数类型 `IntType` 作为期望类型向下传播，并由编译期常量求值器（CTFE）求值；
   * 非常量表达式或求值期发生除零/溢出报 **`E0344_NON_CONST_EXPR`**；
   * 常量值超出 `IntType` 的 `[MIN, MAX]` 范围报 **`E0313_LITERAL_OUT_OF_RANGE`**。
2. **自动递增规则**：
   * 若首变体未写 `= Expr`，其判别值默认为 `0`；
   * 若第 $i$ 个变体（$i > 0$）未写 `= Expr`，其判别值为 $D_i = D_{i-1} + 1$；若 $D_{i-1} == \texttt{IntType.MAX}$ 导致 $+1$ 溢出，编译期报 **`E0313_LITERAL_OUT_OF_RANGE`**。
3. **判别值唯一性铁律（禁止重复值）**：
   * 同一 `enum` 内任意两个变体的判别值必须两两不同（$\forall i \neq j,\ D_i \neq D_j$）；
   * 若出现重复判别值（无论是显式写出还是自动递增碰撞），编译期报 **`E0610_DUPLICATE_ENUM_DISCRIMINANT`**（附带碰撞的两个变体名与数值）。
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

## 5. 枚举与整数的安全双向转换（`.as<U>()` vs `.try_as<E>()`）

为了严守 $\Omega_1$（枚举变量在任何时刻只持有合法定义的变体位模式，保证无 `else` 的穷尽 `match` 绝不落入未定义分支），双向转换采用**非对称安全门禁**：

| 转换方向 | 语法 | 签名与返回类型 | 语义与编译期/运行期行为 |
| :--- | :--- | :--- | :--- |
| **1. 枚举 $\to$ 整数**<br>*(无损拓宽或同宽)* | `e.as<U>()` | `fn(self: E) -> U` | **编译期放行、运行期零开销**：允许将无载荷枚举 `e` 转为其底层整数类型 `IntType`，或 `IntType` 可无损拓宽到的目标整数类型 `U`（以及显式截断/跨符号整数 `U`）。在机器码层直接读取判别值。 |
| **2. 整数 $\to$ 枚举**<br>*(禁止免检强转)* | ~~`n.as<E>()`~~ | ❌ **编译期拒绝**（报 `E0315` / `E0611`） | **严禁使用免检 `.as<E>()` 将整数强转为枚举**！因为任意整数 `n` 未必对应合法变体，免检强转会直接制造非法枚举位模式，击穿 `match` 穷尽性。 |
| **3. 整数 $\to$ 枚举**<br>*(受检转换)* | `n.try_as<E>()` | `fn(self: Int) -> E ! CastError` | **100% 受检转换**：编译器自动生成判别值集合成员检查（连续区间编译为单条无符号范围比较 `(u - min) <= (max - min)`；稀疏集合编译为 `switch` 分支或位图查表）。若 `n` 匹配某变体判别值则返回该变体，否则返回 **`CastError.OutOfRange`**。 |

```jenny
pub fn parse_status(raw_code: u16) -> str ! CastError {
    // 1. 整数 -> 枚举：受检转换，非法状态码自动经 ? 返回 CastError.OutOfRange
    val status = raw_code.try_as<HttpStatus>()?

    // 2. 枚举 -> 整数：零开销无损转换
    val code_num: u16 = status.as<u16>()

    // 3. 穷尽 match：无需冗余 default 分支
    return match status {
        case HttpStatus.Ok                  -> "200 OK"
        case HttpStatus.Created             -> "201 Created"
        case HttpStatus.Accepted            -> "202 Accepted"
        case HttpStatus.BadRequest          -> "400 Bad Request"
        case HttpStatus.Unauthorized        -> "401 Unauthorized"
        case HttpStatus.Forbidden           -> "403 Forbidden"
        case HttpStatus.NotFound            -> "404 Not Found"
        case HttpStatus.InternalServerError -> "500 Internal Server Error"
    }
}
```

---

## 6. 与 `P-02`（C FFI 与 `@repr(C)`）的无缝衔接

1. **显式 `: IntType` 的无载荷枚举天然满足 `FfiSafe`**：
   * 凡显式声明了底层整数类型（如 `pub enum CSeekWhence : i32` 或 `pub enum EpollOp : u32`）的无载荷枚举，其 ABI 与 `IntType` 100% 相同；
   * 该枚举无需再叠加 `@repr(C)` 属性，即可直接作为 `@repr(C) struct` / `union` 的字段类型，或出现在 `@export_c` 函数签名中。
2. **跨 C FFI 边界的输入防护**：
   * 在 `@export_c` 或 `import c` 返回枚举值时，若外部 C 代码可能传入未定义的枚举整数值，推荐在 C FFI 签名层声明为底层整数 `i32` / `u32`，进入 Jenny 后第一时间调用 `.try_as<MyEnum>()?` 完成合法性归一化。

---

## 7. 新增诊断码预览（[`next/08`](../next/08_diagnostics_registry.md)）

| 诊断码 | 名称 | 状态 | 触发条件 |
| :--- | :--- | :---: | :--- |
| `E0609` | `E0609_INVALID_ENUM_BACKING_TYPE` | `vnext` | `enum` 的 `: BackingType` 不是合法的定宽整数类型、在带载荷枚举上使用了 `: IntType` 或 `= Expr`，或含负数判别值却未显式声明有符号底层类型 |
| `E0610` | `E0610_DUPLICATE_ENUM_DISCRIMINANT` | `vnext` | 同一 `enum` 中两个变体的编译期判别值相等 |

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
