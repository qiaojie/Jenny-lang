# 编译期结构自省（`typeinfo<T>()` / `@spin for`）与 `@meta` 元数据驱动代码生成提案（P-16）

> **状态**：**退回（2026-11-02 用户裁定移出阶段 2）**：`@spin for` 在无约束 `T` 上展开字段，与 next/01 定义处检查和字典传递模式冲突，阶段 3 末重新设计后复审（[评审报告 §3.3](../../../tests/2026-11-02_stage2_proposals_review.md)）
> **优先级**：**P1（模板元编程与零样板代码生成底座）**
> **建议实施阶段**：**阶段 2（随 `P-07` `@spin` 元编程与 `next/01` 泛型系统协同落地）**
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../reference/01_declarations_expressions_and_control_flow.md) §2.4 / §3.6 / 附录 A.2 & A.7、[`../next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md)、[`../next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../reference/16_attributes_registry.md)、[`../next/10_builtins_registry.md`](../reference/17_builtins_registry.md)（关联 [`P-07`](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)、[`P-14`](../../archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md)、[`P-15`](../../archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md)）

---

## 1. 背景与核心设计定位

在序列化（JSON / Protobuf / 二进制协议）、ORM 表映射、CLI 参数解析、ECS 组件注册与运行期反射检查器等场景中，开发者需要在 `struct`、`enum` 及其字段/变体上附加额外的领域描述信息（如字段别名、跳过标记、主键标记、范围约束），并在泛型/模板元编程阶段读取这些描述信息，按需特化生成零开销代码或运行期反射表。

为彻底避免 Rust 过程宏（`syn`/`quote` 外部 TokenStream 变形导致编译缓慢与 AI 幻觉）以及 C++ SFINAE 模板黑魔法，Jenny 采用 **“编译期结构化内省 + `@meta` 编译期元数据 + `@spin for` 静态展开”** 的正交架构：

1. **用户属性（`@meta`）的核心职责是为模板元编程提供编译期额外描述信息**：
   * 允许在 `struct`、`enum`、`error`、`fn` 及**结构体字段（`FieldDecl`）**、**枚举/错误变体（`EnumVariant` / `ErrorVariant`）**上标注一个或多个 `@meta(key)` / `@meta(key, value)`；
   * 保持 [`next/09_attributes_registry.md`](../reference/16_attributes_registry.md) 封闭门禁不变（任何未登记的裸 `@foo` 仍报 `E0112_UNKNOWN_ATTRIBUTE`，杜绝 LLM 幻觉出 `@derive`/`@serde`/`@inline`）。
2. **`typeinfo<T>()` 与 `@spin for` 提供编译期透明的结构自省与静态展开**：
   * 在编译期展开循环 `@spin for` 中，每个字段的元信息（字段名、类型 ID、偏移量、`@meta` 列表）均为**编译期常量**，可直接送入 `@spin if` 在编译期裁剪分支、折叠字符串键名，生成与手写代码完全等价的零开销机器码；
   * 同时，`typeinfo<T>()` 也可在运行期直接返回驻留于 `.rodata` 只读段的静态反射表，供运行期动态自省使用。

---

## 2. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：无需学习独立的宏语言或 AST API；用统一的 `@meta("key", "val")` 标注声明，用普通的 `@spin for` + `@spin if` 编写模板代码，100% 保持 Jenny 标准语法。 |
| **B（静态形式化安全与单一真值源）** | **100% 守恒 L0 公理**：`@spin for` 展开后的字段访问等价于普通静态字段访问 `v.field_i`，完整经过类型检查器、借用检查器（`self` / `mut self` / `own`）与模块可见性检查，绝不绕过 `UniqueMove` / `SharedValue` 所有权规则。 |
| **C（运行期零成本与编译性能）** | **零运行期开销 + 按需生成**：`@spin for` 与 `@spin if` 在编译期全部折叠消除（无运行期循环、无运行期字符串比对）；`.rodata` 中的 `TypeInfo` 仅对显式调用了 `typeinfo<T>()` 的类型按需生成，未反射类型零体积膨胀。 |

---

## 3. 核心规范设计

### 3.1 `@meta` 属性语法与附着位置扩展（`next/00` & `next/09`）

1. **扩展 `AttributeList` 附着产生式（[`next/00` 附录 A.2](../reference/14_grammar_reference.md)）**：
   在原有 `StructDecl`、`FnDecl`、`StaticDecl` 基础上，将 `[ AttributeList ]` 扩展至枚举、错误、结构体字段与变体：
   ```ebnf
   ErrorDecl    = [ AttributeList ] , [ Visibility ] , "error" , Ident , "{" , ErrorVariant , { ( "," | "\n" ) , ErrorVariant } , [ "," ] , "}" ;
   ErrorVariant = [ AttributeList ] , Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] , [ "=" , StringLit ] ;
   EnumDecl     = [ AttributeList ] , [ Visibility ] , "enum" , Ident , [ TypeParams ] , "{" , EnumVariant , { ( "," | "\n" ) , EnumVariant } , [ "," ] , "}" ;
   EnumVariant  = [ AttributeList ] , Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] ;
   FieldDecl    = [ AttributeList ] , [ Visibility ] , Ident , ":" , TypeExpr , [ "=" , Expr ] ;
   ```
2. **在 [`next/09_attributes_registry.md`](../reference/16_attributes_registry.md) 中登记 `@meta`**：
   * **属性名**：`@meta`
   * **附着位置**：`StructDecl`, `EnumDecl`, `ErrorDecl`, `FnDecl`, `FieldDecl`, `EnumVariant`, `ErrorVariant`, `StaticDecl`
   * **参数形态**：1 个或 2 个字符串字面量（`@meta("key")` 等价于 `@meta("key", "")`；`@meta("key", "value")`），允许在同一目标上重复标注多条 `@meta`；参数非字符串字面量或个数不在 `1..=2` 内报 `E0112_UNKNOWN_ATTRIBUTE`。

```jenny
@meta("table", "users")
pub struct User {
    @meta("json", "user_id")
    @meta("orm", "primary_key")
    pub id: i64,

    @meta("json", "user_name")
    pub name: String,

    @meta("json_skip")
    pub password_hash: String,
}
```

---

### 3.2 内建反射元数据结构与 `typename<T>()` / `typeinfo<T>()`（纳入 `P-14` `library/builtin/marker.jni`）

在语言内建层（`builtin`）定义以下四个 100% `TrivialCopy` 的只读反射描述符类型（所有字符串均为 `literal`，所有切片均指向编译期 `.rodata` 静态常量表，零堆分配）：

```jenny
pub enum TypeKind {
    Scalar, Struct, Enum, Error, Slice, Array, Tuple, Nullable, Result, Pointer, Trait
}

pub struct MetaAttr {
    pub key: literal,
    pub value: literal,
}

pub struct FieldInfo {
    pub name: literal,        // 字段源码标识符，如 "id"
    pub type_name: literal,   // 字段类型名，如 "i64"
    pub type_id: u64,         // 字段类型的 64 位指纹 typeid<FieldType>()
    pub offset: usize,        // 字段在宿主 struct 中的字节偏移量
    pub size: usize,          // sizeof<FieldType>()
    pub align: usize,         // alignof<FieldType>()
    pub is_pub: bool,         // 是否声明为 pub
    pub metas: []MetaAttr,    // 该字段上标注的全部 @meta 属性（按源码声明序）
}

impl FieldInfo {
    pub fn has_meta(self, key: literal) -> bool
    pub fn get_meta(self, key: literal) -> literal?
}

pub struct VariantInfo {
    pub name: literal,        // 变体名
    pub discr: u64,           // 枚举序号或 64 位复合错误码
    pub metas: []MetaAttr,    // 该变体上标注的全部 @meta 属性
}

impl VariantInfo {
    pub fn has_meta(self, key: literal) -> bool
    pub fn get_meta(self, key: literal) -> literal?
}

pub struct TypeInfo {
    pub name: literal,            // 类型完整限定名，如 "app.models.User"
    pub type_id: u64,             // typeid<T>()
    pub kind: TypeKind,
    pub size: usize,              // sizeof<T>()
    pub align: usize,             // alignof<T>()
    pub fields: []FieldInfo,      // struct 字段列表（非 struct 为空切片）
    pub variants: []VariantInfo,  // enum/error 变体列表（非 enum/error 为空切片）
    pub metas: []MetaAttr,        // 类型声明上标注的全部 @meta 属性
}

impl TypeInfo {
    pub fn has_meta(self, key: literal) -> bool
    pub fn get_meta(self, key: literal) -> literal?
}
```

配套两个内建编译期类型查询算符（与 `sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 同族，上下文关键字）：
* **`typename<T>() -> literal`**：编译期返回类型 `T` 的规范名称字面量；
* **`typeinfo<T>() -> TypeInfo`**：编译期常量描述符（在 `@spin if` / `@spin expr` 中可直接读取其字段与 `has_meta` / `get_meta`；在运行期求值时直接引用 `.rodata` 静态描述符表）。

---

### 3.3 `@spin for` 编译期结构展开与 `@spin if` 元数据条件裁剪（扩展 `P-07`）

在 [`next/00` §3.6 与附录 A.7](../reference/01_declarations_expressions_and_control_flow.md) 中新增编译期展开循环 **`@spin for`**：

#### 1. 语法产生式
```ebnf
SpinForStmt  = "@spin" , "for" , Ident , [ "," , Ident ] , "in" , SpinIterable , Block ;
SpinIterable = "fields_of" , "<" , TypeExpr , ">" , "(" , ")"
             | "fields_of" , "(" , Expr , ")"
             | "variants_of" , "<" , TypeExpr , ">" , "(" , ")" ;
```

#### 2. 三种编译期展开模式与 L0 安全保证

| 展开形态 | 绑定变量 | 编译期展开语义与 L0 借用/可见性规则 |
| :--- | :--- | :--- |
| **`@spin for f_meta in fields_of<T>()`** | `f_meta: FieldInfo`（编译期常量） | 不依赖实例值，在编译期按 `struct T` 的字段顺序逐一展开循环体（用于生成 SQL DDL、OpenAPI Schema 或注册运行期反射表） |
| **`@spin for f_meta, f_val in fields_of(expr)`** | `f_meta: FieldInfo`（编译期常量）<br>`f_val: FieldType_i`（具体字段位置绑定） | 在编译期对 `expr` 的每个字段展开一次循环体，其中对 `f_val` 的访问**直接脱糖为静态字段访问 `expr.<field_name>`**：<br>• 若 `expr` 为只读借用，`f_val` 为只读借用；<br>• 若 `expr` 为可变位置，允许对 `f_val` 原地修改（前提是不违反 `struct invariant`）；<br>• **100% 经过标准类型检查与借用检查器，绝不破坏 `UniqueMove` / `SharedValue` 安全公理** |
| **`@spin for v_meta in variants_of<E>()`** | `v_meta: VariantInfo`（编译期常量） | 在编译期按 `enum E` 或 `error E` 的变体顺序逐一展开循环体 |

> **跨模块私有字段封装保护**：当 `T` 定义在外部模块且含有非 `pub` 私有字段时，模块外部调用 `fields_of(expr)` 仅能访问 `is_pub == true` 的公开字段；若尝试通过 `fields_of(expr)` 绑定访问外部模块类型的私有字段，编译期报可见性错误。

#### 3. 与 `@spin if` 联动实现零开销编译期代码生成（完整示例）

在 `@spin for` 循环体内，`f_meta`（`FieldInfo`）与 `typeinfo<T>()`（`TypeInfo`）的所有属性及 `has_meta(...)` / `get_meta(...)` 均为**编译期已知常量**，可直接作为 `@spin if` 的条件：

```jenny
pub fn serialize_json<T>(record: T) -> String {
    var buf = String.from_str("{")
    var first: bool = true

    @spin for f_meta, f_val in fields_of(record) {
        // 1. 编译期读取字段上的 @meta("json_skip")：
        //    对标有 @meta("json_skip") 的字段（如 password_hash），整段代码在编译期直接剔除！
        @spin if !f_meta.has_meta("json_skip") {
            if !first {
                buf.push_str(",")
            }
            first = false

            // 2. 编译期读取 @meta("json", "...") 别名，未标则回退为字段原名 f_meta.name
            val json_key: literal = f_meta.get_meta("json") ?? f_meta.name
            buf.push_str("\"")
            buf.push_str(json_key)
            buf.push_str("\":")
            buf.push_str(f_val.to_string().as_str())
        }
    }

    buf.push_str("}")
    return buf
}
```

---

## 4. 受影响的规范卷与编译器触点清单

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **文法与属性真值源** | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../reference/14_grammar_reference.md) 附录 A.2 / A.6 / A.7<br>[`docs/design/specs/next/09_attributes_registry.md`](../reference/16_attributes_registry.md) | 1. `next/00`：扩展 `AttributeList` 至 `FieldDecl`/`EnumDecl`/`ErrorDecl`/`EnumVariant`/`ErrorVariant`；`TypeQueryExpr` 增补 `typename<T>()` / `typeinfo<T>()`；附录 A.7 增补 `SpinForStmt`；<br>2. `next/09`：登记 `@meta` 属性（1～2 个字符串字面量参数）。 |
| **内建类型真值源** | [`docs/design/specs/next/10_builtins_registry.md`](../reference/17_builtins_registry.md)（`P-14`）<br>`library/builtin/marker.jni` | 登记 `TypeKind`、`MetaAttr`、`FieldInfo`、`VariantInfo`、`TypeInfo` 及其 `has_meta` / `get_meta` 方法，以及 `typename<T>()` / `typeinfo<T>()` 算符。 |
| **关联提案协同** | [`P-07`（`@spin` 元编程提案）](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)<br>[`P-14`（`builtin` 真值源提案）](../../archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md)<br>[`P-15`（运算符提案）](../../archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md) | 在 `P-07` 中合入 `@spin for` 与 `@spin if` 元数据谓词；在 `P-14`/`P-15` 中合入 `typename<T>()`、`typeinfo<T>()` 与反射描述符类型。 |
| **编译器触点** | `compiler/src/frontend/rd_parser.ts`<br>`compiler/src/attributes/attr_sync.ts`<br>`compiler/src/verify/decl_check.ts`<br>`compiler/src/hir/desugar.ts` | 1. 解析字段/变体上的 `@meta` 属性与 `@spin for` / `typeinfo<T>()` / `typename<T>()`；<br>2. 单态化/降级阶段静态展开 `@spin for` 与 `@spin if` 元数据分支，并按需为调用 `typeinfo<T>()` 的类型生成静态描述符表。 |
