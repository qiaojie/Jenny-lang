# P-16：编译期结构自省（`typeinfo<T>()` / `fields_of` / `variants_of`）与 `@meta` 元数据驱动代码生成提案（`v2`）

- **提案编号**：`P-16`
- **版本**：`v2`（2026-12-11 基于已拍板 [`P-30 v2`](./spin_metaprogramming_proposal.md) 全面重写，彻底消除 2026-11-02 退回根因）
- **提案级别**：A 级（扩展属性附着位置、内建反射描述符与 `P-30` `.spun/` 模板迭代源）
- **状态**：⏳ **`v2` 重写完成，待独立评审与 `P16-Q1`～`Q5` 拍板**（2026-11-02 `v1` 曾因“普通泛型字典传递冲突”被退回，详见 [§1.2 历史退回逐条闭环对账表](#12-2026-11-02-退回评审逐条闭环对账表)）
- **优先级**：**P0（`v0.3` 元编程三件套核心拼图，直接解锁 `std.json` 端到端试金石与 `@meta("debug_skip")`）**
- **建议实施阶段**：**`v0.3` Wave 2B（紧接 `P-30` `S3-Spin-4` `.spun/` 两阶段管线落地，分 `P16-1`/`P16-2` 两切片，见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**
- **关联规范与提案**：
  - 现行参考：[`R01`](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §9](../reference/02_type_system.md)、[`R03` §1/§2.2/§3.3](../reference/03_traits_and_generics.md)、[`R05` §1.1](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R08`](../reference/08_ownership_and_borrowing.md)、[`R09`](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 协同专章与提案：待建 **`R19`**（[`P-30 v2`](./spin_metaprogramming_proposal.md) `@spin` 与 `const fn`，含 2026-12-11 附录 F 校订）、[`P-06 v2`](./string_formatting_builder_and_literals_proposal.md)（`FmtWrite` / `StringBuf` / `Display` / `pub`-only `Debug`）、[`P-18 v3`](./enum_backing_type_and_discriminants_proposal.md)（枚举底层整数与判别值）、[`P-29b`](./user_variadic_type_params_proposal.md)（用户 `<...T>` 参数包）
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[`AGENTS.md`](../../../../AGENTS.md) 铁律 3）。

---

## 1. 动机与历史退回根因彻底闭环

### 1.1 为什么在 `v0.3` 提前落地 `P-16 v2`？

在序列化（JSON / CBOR / TOML / 二进制协议）、CLI 参数解析、ORM 字段映射、测试/诊断裁剪（如 `@meta("debug_skip")` 跳过敏感口令字段）与运行期 Schema 自省等场景中，开发者需要：
1. 在类型、字段或变体上声明受控的领域元数据（`@meta`）；
2. 在编译期遍历任意具名类型的字段或变体，折叠键名与跳过分支，生成与手写代码等价的零开销实现——而**不引入 Rust 过程宏（`syn`/`quote` 外部 TokenStream 变形）或 C++ SFINAE 黑魔法**。

[`P-30 v2`](./spin_metaprogramming_proposal.md) 已整案拍板确立 **“普通受约束泛型 `fn<T>`（定义处 100% 检查 + 字典传递） vs 显式无约束模板 `@spin fn<T>`（白盒落盘 `.spun/` 后全量检查 + 三段式回指）”** 的双轨架构，并定死 **`$` 元变量前缀**与 **`const fn` 编译期求值引擎**。`P-16 v2` 直接挂接在 `P-30 v2` 既定底座之上，零平行引擎即可补齐 Jenny 的编译期结构自省与元数据驱动代码生成闭环，并以标准库 **`std.json`** 作为端到端试金石检验真实工程可用性。

### 1.2 2026-11-02 退回评审逐条闭环对账表

对照旧版 `v1` 的独立退回评审 [`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md#L122-L143)，`v2` 逐条根治全部 5 项缺陷：

| 原评审条目 | 级别 | 2026-11-02 退回原因摘要 | `P-16 v2` 根本解决落点 |
| :--- | :---: | :--- | :--- |
| **`B1`** | **Blocker** | `v1` 在普通无约束 `pub fn serialize_json<T>` 内写 `@spin for f_meta, f_val in fields_of(record)`，与 `R03 §3.3` 定义处检查及 Debug 字典传递模式结构性冲突 | **彻底闭环（§3.3）**：`fields_of<T>()`、`fields_of(expr)` 与 `variants_of<E>()` **严格限定于 `P-30 v2` 的 `@spin fn<T>` 模板（或具体已知类型作用域）内**，随 `.spun/` 纺纱替换为具体类型并平铺展开为标准字段访问后再走全量检查；普通 `fn<T>` 内禁止使用（报 `E0344_NON_CONST_EXPR` 并提示改标 `@spin fn`），100% 守恒普通泛型定义处检查与字典传递公理。 |
| **`Major ①`** | Major | `v1` 示例语法不合法：`String` 不可变无 `push_str`，`return buf` 缺 `own` | **彻底修正（§4）**：全篇示例严格对齐现行语法 + `P-06 v2`（`out: mut dyn FmtWrite` / `StringBuf` / `buf.into_string()`）+ `P-30 v2`（`@spin fn<T>` + `$` 元变量 + 声明处类型可见）。 |
| **`Major ②`** | Major | `fields_of<T>()` 暴露外部模块类型的私有字段名与偏移量，与 `R05 §1.1` 模块封装冲突 | **彻底收紧（§3.2 & §3.3）**：严格遵循 `P-26` / `R05 §1.1` 字段可见性——跨模块 `fields_of<T>()` / `fields_of(expr)` **仅展开对模板定义模块可见的字段**（外部模块仅见 `pub` 字段，同包可见 `pub`/`pkg`，本模块可见全部）；运行期 `typeinfo<T>().fields` 默认仅收录 `pub` 字段（见 `P16-Q1`），零私有实现泄露。 |
| **`Major ③`** | Major | `FieldInfo.offset` 依赖当时 `P-01` 尚未定案的字段重排规则（`X5`） | **已闭合（§3.2）**：`P-01` 已验收合入 `R02 §9` 与 `E49`（32/64 位 `evalLayout` 字段偏移完全确定）；`FieldInfo.offset: usize` 直接对接当前目标字长 `evalLayout`，并明文注明非 `@repr(C)` 类型不承诺跨编译器版本布局不变。 |
| **`Minor`** | Minor | 当时 `P-07` 将 `@spin if` 条件限定为封闭谓词集，未说明 `f_meta.has_meta(...)` 如何合法进入 `@spin if` | **天然闭合（§3.2）**：`FieldInfo`/`VariantInfo`/`TypeInfo` 为 `TrivialCopy` 常量值，其 `has_meta` / `get_meta` 声明为 `P-30 v2` 内建 **`const fn`**，由统一 `ConstEval` 引擎在 `@spin if` 条件位求值折叠，零特判。 |

---

## 2. A / B / C 三角取舍与主流语言对比

| 维度 | 取舍决策与代价透明化 |
| :--- | :--- |
| **A（低心智负担与 AI 编码友好）** | 1. **零独立宏语言**：用封闭的 `@meta("key"[, "val"])` 附加元数据（继续守住 `R16` 封闭属性门禁，杜绝 AI 幻觉出 `@derive`/`@serde`），用标准 `@spin fn<T>` + `@spin for $f` + `@spin if` 编写反射代码，100% 标准 Jenny 语法；<br>2. **白盒可观测**：所有反射展开均按 `P-30 v2` 规则落盘 `.spun/<caller>.spun.jn` 平铺普通字段访问代码，报错附带 `.spun` 行 + 模板源行 + 调用点三段式回指。 |
| **B（L0 静态安全公理与封装边界）** | 1. **100% 守恒所有权、借用、视图与效果公理**：`@spin for $f, $v in fields_of(expr)` 展开后等价于普通静态字段访问 `expr.<field>`，原封不动进入 `checkOwnership`（含 `FlowImpl` 视图溯源与 `UniqueMove` 移动检验）与 `inferEffects`，零安全豁免；<br>2. **严格守恒 `R05 §1.1` 模块封装**：跨模块反射不泄露非 `pub` 私有字段，也无法绕过可见性读写私有字段；<br>3. **守恒 `struct invariant`**：跨模块无法借由反射绕过 `pub` 边界破坏带有 `invariant` 的结构体不变量（见 §3.3.3）。 |
| **C（零运行期开销与按需生成）** | 编译期 `@spin for` 与 `@spin if` 展开后无运行期循环、无运行期字符串键名查表（L2 目标值，待 C99 `-O3` 实测）；`.rodata` 静态 `TypeInfo` 表仅对显式在运行期逃逸或使用 `typeinfo<T>()` 的具体类型按需发射，纯编译期消费的 `fields_of<T>()` 零二进制体积膨胀。 |

| 维度 | Rust（`#[derive(Serialize)]` 过程宏） | Zig（`@typeInfo` + `inline for`） | Jenny（`P-16 v2` + `P-30 v2` `.spun/`） |
| :--- | :--- | :--- | :--- |
| **依赖外部元程序** | 需独立 proc-macro crate + `syn`/`quote`，编译慢 | 语言内置 `comptime` | 语言内置 `@spin fn<T>` + `const fn`，禁 `build.rs` |
| **模块封装边界** | 仅看语法树（无法感知跨模块类型信息） | `@typeInfo` 可读全部字段 | **严格按可见性过滤**（外部模块仅见 `pub` 字段） |
| **展开调试与报错** | 报错常落宏内部，需外部 `cargo-expand` | 匿名展开无源码落盘 | **白盒落盘 `.spun/*.spun.jn` + 三段式诊断回指** |

---

## 3. 核心规范设计

### 3.1 `@meta` 属性语法、附着位置扩展与 `P-06 v2` 协作（`R14` & `R16`）

1. **最小文法扩展（[`R14 附录 A`](../reference/14_grammar_reference.md)）**：
   现行 `R14` 中 `StructDecl`、`EnumDecl`、`ErrorDecl`、`FnDecl`、`StaticDecl` 已带 `[ AttributeList ]`。本提案仅向**字段与变体**补挂可选 `[ AttributeList ]`（LL(1) 零歧义，因 `@` 不出现在可见性修饰符或标识符首集）：
   ```ebnf
   FieldDecl    = [ AttributeList ] , [ Visibility ] , Ident , ":" , TypeExpr , [ "=" , Expr ]
                | [ Visibility ] , "..." , Ident , ":" , Ident ;
   EnumVariant  = [ AttributeList ] , Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] ;
   ErrorVariant = [ AttributeList ] , Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] , [ "=" , StringLit ] ;
   ```
   *(注：内建参数包字段 `...p: T` 与变体记录载荷字段 `VariantField` 首版不挂属性。)*
2. **`R16` 七列标准登记（[`16_attributes_registry.md`](../reference/16_attributes_registry.md)）**：

| 属性 | 状态 | 类别 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `@meta` | 现行 | 声明 | StructDecl、EnumDecl、ErrorDecl、FnDecl、StaticDecl、FieldDecl、EnumVariant、ErrorVariant | 1 个必填非空字符串字面量（key），可选第 2 个字符串字面量（value，缺省为 `""`）；允许同一目标重复标注多条 | R19 | 为类型、函数、静态项、结构体字段及枚举/错误变体附加只读编译期键值对元数据，供 `@spin` 模板与 `typeinfo<T>()` 查询 |

3. **属性校验与配对蓝图规则**：
   - 键名非字符串字面量、键名为空串 `""`、参数个数不在 `1..=2` 内或第 2 个参数非字符串字面量，一律报 `E0112_UNKNOWN_ATTRIBUTE`；
   - 同一目标允许多条 `@meta`（包括同键多条，如 `@meta("tag", "a") @meta("tag", "b")`，按源码声明顺序保存在 `metas: []MetaAttr` 中）；
   - 作为**声明属性**，在配对 `.jni` / `.jn` 模块中按 `R05 §1` 参与一致性检查（`.jni` 为对外契约真值源，`.jn` 可省略沿用；若两侧同写则列表须一致，否则报 `E0114`）。
4. **与 [`P-06 v2`](./string_formatting_builder_and_literals_proposal.md) `Debug` 自动合成的约定协作**：
   - 约定保留键名 **`@meta("debug_skip")`**（字段级）：对标注了 `@meta("debug_skip")` 的 `pub` 字段，编译器自动合成的 `pub`-only `Debug` 将跳过输出该字段，并按“存在隐藏字段”规则在输出末尾附 `, ..`（显式手写 `impl Debug` 时仍完全由用户代码控制）。

---

### 3.2 内建只读反射描述符与 `typename<T>()` / `typeinfo<T>()`（`library/builtin/reflect.jni` → `R17`）

在语言内建层新增蓝图文件 `library/builtin/reflect.jni`（经 `builtin-sync` 自动回填至 [`R17`](../reference/17_builtins_registry.md)），定义以下 **100% `TrivialCopy ∧ ArenaStorable ∧ Send ∧ Sync`** 的只读描述符类型（所有字符串均为静态驻留 `literal`，所有切片均指向 `.rodata` 只读静态常量区，零堆分配）：

```jenny fragment
@builtin(builtin_enum, ownership = "TrivialCopy", layout = "enum")
pub enum TypeKind {
    Scalar,
    Struct,
    Enum,
    Error,
    Slice,
    MutSlice,
    Array,
    Tuple,
    Nullable,
    Result,
    Ref,      // heap / gc / arena / handle / borrow / raw / shared 等引用构造器
    Dyn,
    Fn,
}

@builtin(builtin_struct, ownership = "TrivialCopy", layout = "fields")
pub struct MetaAttr {
    pub key: literal,
    pub value: literal,
}

@builtin(builtin_struct, ownership = "TrivialCopy", layout = "fields")
pub struct FieldInfo {
    pub name: literal,        // 字段源码标识符，如 "id"
    pub type_name: literal,   // 字段规范类型名，如 "i64" / "String"
    pub type_id: u64,         // typeid<FieldType>()（遵循 R03 §2.2）
    pub offset: usize,        // 目标平台 evalLayout 确定性字节偏移（非 @repr(C) 不承诺跨编译器版本不变）
    pub size: usize,          // sizeof<FieldType>()
    pub align: usize,         // alignof<FieldType>()
    pub is_pub: bool,         // 是否声明为 pub
    pub metas: []MetaAttr,    // 该字段标注的全部 @meta（源码声明序）
}

impl FieldInfo {
    pub const fn has_meta(self, key: literal) -> bool
    pub const fn get_meta(self, key: literal) -> literal?
}

@builtin(builtin_struct, ownership = "TrivialCopy", layout = "fields")
pub struct VariantInfo {
    pub name: literal,        // 变体名
    pub index: isize,         // 0-based 声明序号（对齐全语言 isize 索引口径）
    pub discr: i64?,          // 无载荷枚举判别值（对齐 P-18；有载荷或错误变体可按规范填值或 null）
    pub has_payload: bool,    // 是否携带元组或记录载荷
    pub metas: []MetaAttr,    // 该变体标注的全部 @meta
}

impl VariantInfo {
    pub const fn has_meta(self, key: literal) -> bool
    pub const fn get_meta(self, key: literal) -> literal?
}

@builtin(builtin_struct, ownership = "TrivialCopy", layout = "fields")
pub struct TypeInfo {
    pub name: literal,            // 类型规范限定名，如 "app.models.User"
    pub type_id: u64,             // typeid<T>()
    pub kind: TypeKind,
    pub size: usize,              // sizeof<T>()
    pub align: usize,             // alignof<T>()
    pub fields: []FieldInfo,      // struct 可见字段列表（非 struct 为空切片）
    pub variants: []VariantInfo,  // enum/error 变体列表（非 enum/error 为空切片）
    pub metas: []MetaAttr,        // 类型声明上的全部 @meta
}

impl TypeInfo {
    pub const fn has_meta(self, key: literal) -> bool
    pub const fn get_meta(self, key: literal) -> literal?
}
```

*(注：`has_meta(key)` 判断 `metas` 中是否存在匹配键；`get_meta(key)` 返回首条匹配键的 `value`（存在 `@meta("k")` 简写时返回 `""`，不存在返回 `null`）；多值键可通过遍历 `self.metas` 读取。)*

配套两个编译期类型查询算符（上下文关键字，归入 [`R14`](../reference/14_grammar_reference.md) `TypeQueryExpr`，与 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 同族）：
1. **`typename<T>() -> literal`**：编译期返回 `T` 的规范名称字面量；
2. **`typeinfo<T>() -> TypeInfo`**：返回 `T` 的只读静态描述表（编译期常量，可进入 `@spin if` / `const` 计算；运行期求值直接引用按需生成的 `.rodata` 只读常量表）。
3. **普通泛型与视图约束（对齐 `R03 §2.2`）**：
   - 在普通运行期泛型函数 `fn g<T>(...)` 内对未单态化形参 `T` 调用 `typename<T>()` / `typeinfo<T>()` 一律报 **`E0340`**（保持 `JnTypeDict` 零膨胀）；在具体类型位置或 `@spin fn<T>` 模板内（展开至 `.spun` 时 `T` 已替换为具体类型）合法；
   - `typeinfo<T>()` 中 `TypeInfo.fields` 的跨模块可见性规则见 `P16-Q1`（推荐仅收录 `pub` 字段，对模块外零私有实现泄露）。

---

### 3.3 `@spin for` 结构展开、`$` 元变量与字段类型占位（接入 `P-30 v2` `.spun/` 管线）

本节直接挂接 [`P-30 v2`](./spin_metaprogramming_proposal.md) §3.4 与附录 F.4 的 `SpinIterable` 扩展口，**不新建平行展开机制**：

#### 3.3.1 语法产生式扩展（接入 `P-30 v2` `SpinForStmt`）

```ebnf
SpinForStmt      = "@spin" , "for" , MetaIdent , [ "," , MetaIdent ] , "in" , SpinIterable , Block ;
SpinIterable     = Expr , ( ".." | "..=" ) , Expr
                 | "fields_of" , "<" , TypeExpr , ">" , "(" , ")"
                 | "fields_of" , "(" , Expr , ")"
                 | "variants_of" , "<" , TypeExpr , ">" , "(" , ")" ;
SpinFieldVarDecl = "@spin" , "var" , MetaIdent , "(" , MetaIdent , ")" , ":" , TypeExpr , "=" , Expr ;
SpinStructInit   = "@spin" , "for" , MetaIdent , "in" , "fields_of" , "<" , TypeExpr , ">" , "(" , ")" , "{" ,
                   SpinStructFieldItem , "}" ;
```

*(注：`MetaIdent` 即 `P-30 v2` 规定的 `$` 前缀编译期元变量，如 `$f`、`$v`、`$slot`；`fields_of`、`variants_of` 为仅在 `SpinIterable` / `SpinStructInit` 上下文生效的上下文关键字，不新增保留字。)*

#### 3.3.2 三种静态展开语义、可见性过滤与 L0 安全保证

| 展开形态 | 元变量绑定 | `.spun/` 白盒展开语义与 L0 规则 |
| :--- | :--- | :--- |
| **`@spin for $f in fields_of<T>()`** | `$f: FieldInfo`（编译期常量） | 要求 `T` 为已知具体 `struct`（否则报 `E0344`）；按模板定义模块可见性过滤字段（本模块全可见、同包见 `pub`/`pkg`、跨包仅见 `pub`），逐字段展开循环体。每轮内部可用 **`$f.type`** 引用该字段的具体类型。 |
| **`@spin for $f, $v in fields_of(expr)`** | `$f: FieldInfo`（编译期常量）<br>`$v`（静态字段位置绑定） | 要求 `expr` 的静态类型为已知具体 `struct` 且为合法位置表达式（或可借用值）；按同上可见性过滤字段，每轮写入 `.spun/` 时将 `$v` **直接脱糖为静态字段访问 `expr.<field_name>`**：<br>• `expr` 为只读借用时，`$v` 为只读字段位置；<br>• `expr` 为可变位置（`var` 或 `mut` 形参）时，`$v` 可作可变实参或赋值左值（前提是模块边界允许，见 §3.3.3）；<br>• 展开后的 `.spun` 代码 100% 经过现行 `decl_check`、`ownership_checker`（`UniqueMove`/`FlowImpl`）与 `effect_inferencer`，零安全豁免。 |
| **`@spin for $v in variants_of<E>()`** | `$v: VariantInfo`（编译期常量） | 要求 `E` 为已知具体 `enum` 或 `error`（否则报 `E0344`），按声明顺序逐变体展开循环体（支持读 `$v.name`/`$v.index`/`$v.discr`/`$v.has_payload`/`$v.metas`）。 |

**硬边界规则（100% 继承 `P-30 v2`）**：
1. **普通泛型禁用**：在普通 `fn<T>` 中对未实例化形参 `T` 使用 `fields_of<T>()` / `fields_of(x)` / `variants_of<T>()` 报 **`E0344_NON_CONST_EXPR`**（提示将函数改为 `@spin fn<T>`）；
2. **禁止跨界 `break`/`continue`**：`@spin for` 体内严禁指向或跨越 `@spin for` 的 `break`/`continue`（报 `SPIN_EVAL_ERROR`，跳过字段请用 `@spin if`，运行期提前退出函数用 `return`）；
3. **每轮独立块作用域**：每轮展开互不冲突（避免局部 `val` 同名 `E0317`）且在本轮末尾按 LIFO 确定性析构；
4. **防膨胀硬上限**：共享 `P-30 v2` 的 `MAX_SPIN_UNROLL = 256`、`MAX_SPIN_INST_DEPTH = 32` 与 `MAX_SPUN_INSTANCES_PER_MOD = 1,024`。

#### 3.3.3 显式注册准入、`$f.type` 与编译期结构体字面量构造（2026-12-11 用户确认方向）

为了在**不要求 `T: Default`、不绕过 `struct invariant`、不开放未授权任意类型反序列化**的前提下支撑双向编解码（如 `std.json`），确立以下三条正交规则：

1. **显式注册准入边界（安全第一原则）**：
   - 反序列化库（如 `std.json`）**严禁**对任意未登记的 `struct` 开放无条件反射构造，防止不可信外部输入捏造 `AuthToken`、内部句柄或绕过业务约束；
   - 标准范式为 **编译期 Trait 显式注册**（如 `pub trait FromJson { fn from_json(mut p: JsonParser) -> Self ! JsonError }`），用户类型须显式编写 `impl FromJson for MyType` 并在体内 1 行委托通用 `@spin fn` 展开器（如 `return json.decode_struct<MyType>(mut p)`）；嵌套子字段递归调用 `<$f.type>.from_json(mut p)`，天然确保**整个对象图上的每个类型均经过显式注册授权**；
   - 面向按运行期类型名/标签动态分发的多态场景，在标准库上层另提供可选的显式运行期注册表 **`JsonRegistry`**（`reg.register<User>()`，未注册报 `JsonError.UnregisteredType`），底层仍复用编译期 `FromJson` 展开器。
2. **字段类型占位 `$f.type` 与按字段展开的局部暂存槽 `$slot($f)`**：
   - 在 `@spin for $f ...` 作用域内，`$f.type` 在类型位置原地替换为该字段的具体类型（可用于泛型实参、关联调用或局部类型标注）；
   - 允许在 `@spin fn<T>` 函数体顶层通过 **`@spin var $slot($f): ($f.type)? = null`**（或外包 `@spin for $f in fields_of<T>()` 声明作用域提升的每字段槽位）为 `T` 的每个可见字段展开一个独立的局部 `var __spin_slot_<field>: <FieldType>? = null` 变量；在后续解析循环中通过 `$slot($f) = ...` 读写对应字段槽位，彻底免除 `T: Default` 约束。
3. **编译期结构体字面量展开（100% 经过标准构造点与 `struct invariant`）**：
   - 在结构体构造表达式 `T { ... }` 内允许使用 **`@spin for $f in fields_of<T>() { ... }`**（内部可嵌套 `@spin if` 跳过带默认值的 `@meta("json_skip")` 字段），在落盘 `.spun/` 时平铺展开为标准 Jenny 结构体字面量 `T { f0: ..., f1: ... }`；
   - **四大安全收益**：① 零 `Default` 强制要求，兼容任意无默认值与 `UniqueMove` 字段；② 缺失必填字段在构造前即精确返回 `JsonError.MissingField`；③ 100% 走标准 `StructLit` 构造点，**自动触发 `struct invariant` 校验**（`jrt` + `C99` 双端守恒）；④ 若存在未跳过且未提供默认值的私有字段，展开后的 `StructLit` 直接被现行检查器静态拦截（可见性/缺字段错误），无法跨模块绕过封装。

---

## 4. 端到端试金石示例（`std.json` 序列化与反序列化 + `.spun` 白盒展开）

### 4.1 业务模型标注（`@meta`）与显式注册（`impl FromJson`）

```jenny fragment
import std.json.{FromJson, JsonParser, JsonError, decode_struct}

@meta("table", "users")
pub struct User {
    @meta("json", "user_id")
    pub id: i64,

    @meta("json", "user_name")
    pub name: String,

    @meta("json_skip")
    @meta("debug_skip")
    pub password_hash: String = "",
}

// 显式向 JSON 库注册：未实现 FromJson 的结构体无法被外部 JSON 反序列化构造
impl FromJson for User {
    pub fn from_json(mut p: JsonParser) -> User ! JsonError {
        return decode_struct<User>(mut p)
    }
}
```

### 4.2 零过程宏的 `@spin fn` 通用 JSON 序列化（联动 `P-06 v2` `FmtWrite` / `StringBuf`）

```jenny fragment
import std.fmt.{FmtWrite, FmtError}

pub @spin fn write_json<T>(val_in: T, out: mut dyn FmtWrite) -> void ! FmtError {
    @spin if T is i64 {
        val_in.fmt_display(out)?
        return
    } else @spin if T is String {
        write_escaped_json_str(val_in.as_str(), out)?
        return
    } else {
        out.write_str("{")?
        var first: bool = true

        @spin for $f, $v in fields_of(val_in) {
            @spin if !$f.has_meta("json_skip") {
                if !first {
                    out.write_str(",")?
                }
                first = false
                val key: literal = const { $f.get_meta("json") ?? $f.name }
                out.write_str("\"")?
                out.write_str(key)?
                out.write_str("\":")?
                write_json($v, out)?
            }
        }

        out.write_str("}")?
    }
}
```

### 4.3 编译器自动落盘的白盒 `.spun` 展开结果（人眼与 AI 可直接阅读）

调用 `write_json(user, buf)` 时，`sema/spin_weaver.ts` 自动纺出 `.spun/<caller>.spun.jn`（`password_hash` 字段在编译期被整段剔除，键名 `"user_id"`/`"user_name"` 折叠为纯字面量，无运行期反射循环）：

```jenny fragment
// @generated by jenny @spin — DO NOT EDIT
fn write_json__spin_app_models_User(val_in: User, out: mut dyn FmtWrite) -> void ! FmtError {
    out.write_str("{")?
    var first: bool = true
    if true {
        if !first { out.write_str(",")? }
        first = false
        val key: literal = "user_id"
        out.write_str("\"")?
        out.write_str(key)?
        out.write_str("\":")?
        write_json__spin_i64(val_in.id, out)?
    }
    if true {
        if !first { out.write_str(",")? }
        first = false
        val key: literal = "user_name"
        out.write_str("\"")?
        out.write_str(key)?
        out.write_str("\":")?
        write_json__spin_String(val_in.name, out)?
    }
    out.write_str("}")?
}
```

### 4.4 通用反序列化展开器（显式 `FromJson` 注册 + 编译期结构体字面量展开，免 `Default` 且守恒 `invariant`）

```jenny fragment
// std.json 提供的通用结构体解码模板（仅供已显式 impl FromJson 的类型委托调用；
// 嵌套字段递归要求 $f.type: FromJson，未注册子类型编译期直接拒绝）
pub @spin fn decode_struct<T>(mut p: JsonParser) -> T ! JsonError {
    // 1. 为每个未跳过的可见字段声明独立可空暂存槽（免 T: Default）
    @spin for $f in fields_of<T>() {
        @spin if !$f.has_meta("json_skip") {
            @spin var $slot($f): ($f.type)? = null
        }
    }

    // 2. 流式解析 JSON 键值对并填充对应槽位
    p.expect_lbrace()?
    while !p.peek_rbrace() {
        val key: str = p.read_string_key()?
        p.expect_colon()?
        var matched: bool = false
        @spin for $f in fields_of<T>() {
            @spin if !$f.has_meta("json_skip") {
                val expected: literal = const { $f.get_meta("json") ?? $f.name }
                if key == expected {
                    $slot($f) = parse_registered<$f.type>(mut p)?
                    matched = true
                }
            }
        }
        if !matched {
            p.skip_unknown_value()?
        }
        if !p.try_comma() { break }
    }
    p.expect_rbrace()?

    // 3. 校验全部必填字段并一次性构造 T（take 产出临时右值直接移入字段，兼容 UniqueMove/SharedValue/TrivialCopy，自动触发 struct invariant）
    return T {
        @spin for $f in fields_of<T>() {
            @spin if !$f.has_meta("json_skip") {
                $f.name: std.mem.take(mut $slot($f)) ?? raise JsonError.MissingField { field: const { $f.get_meta("json") ?? $f.name } },
            }
        }
    }
}
```

对 `User` 展开后的 `.spun` 白盒代码（`password_hash` 因 `@meta("json_skip")` 省略，自动采用 `User` 声明中的默认值 `""`；若 `User` 带 `invariant` 则在 `return User { ... }` 处由双后端自动核验）：

```jenny fragment
// @generated by jenny @spin — DO NOT EDIT
fn decode_struct__spin_app_models_User(mut p: JsonParser) -> User ! JsonError {
    var __spin_slot_id: i64? = null
    var __spin_slot_name: String? = null
    p.expect_lbrace()?
    while !p.peek_rbrace() {
        val key: str = p.read_string_key()?
        p.expect_colon()?
        var matched: bool = false
        if true {
            if key == "user_id" {
                __spin_slot_id = parse_registered<i64>(mut p)?
                matched = true
            }
        }
        if true {
            if key == "user_name" {
                __spin_slot_name = parse_registered<String>(mut p)?
                matched = true
            }
        }
        if !matched { p.skip_unknown_value()? }
        if !p.try_comma() { break }
    }
    p.expect_rbrace()?
    return User {
        id: std.mem.take(mut __spin_slot_id) ?? raise JsonError.MissingField { field: "user_id" },
        name: std.mem.take(mut __spin_slot_name) ?? raise JsonError.MissingField { field: "user_name" },
    }
}
```

*(注：若应用需按运行期类型名动态构造，可在 `std.json` 另提供 `JsonRegistry`：`reg.register<User>()` 内部直接登记 `User.from_json` 工厂函数，未注册类型在运行期返回 `JsonError.UnregisteredType`，底层 100% 复用上述同一套白盒 `.spun` 解码器。)*

---

## 5. 正反例矩阵、触点清单与双后端验证方案

### 5.1 核心正反例对照表

| 编号 | 场景 | 期望结果（`check` / `jrt` / `C99`） |
| :-: | :--- | :--- |
| **`P1`** | `@meta("json", "user_id")` + `@meta("json_skip")` 标注 `User` 并经 `write_json` 序列化 | `check` 0 诊断；`.spun` 仅含 `id`/`name` 且无 `password_hash`；`jrt` 与 C99 输出 `{"user_id":1,"user_name":"alice"}` 完全一致 |
| **`P2`** | `typeinfo<User>()` 在运行期读取 `.name`/`.fields`/`.has_meta("table")`/`.get_meta("table")` | `jrt` 与 C99（64/32 位）均返回一致只读描述符，`offset`/`size`/`align` 与 `sizeof`/`alignof` 完全吻合，零堆分配 |
| **`P3`** | `@spin for $v in variants_of<Status>()` 枚举所有变体名与 `P-18` 判别值 | 编译期静态展开，生成零分支查表代码，`jrt`/`C99` 双端一致 |
| **`P4`** | `@meta("debug_skip")` 标于 `pub` 字段，触发 `P-06 v2` 自动合成 `Debug` | 自动跳过该字段并在末尾输出 `, ..` |
| **`P5`** | 无 `Default` 且带 `invariant` 的 `Order` 显式 `impl FromJson` 委托 `decode_struct<Order>` | 缺必填字段返 `JsonError.MissingField`；合法 JSON 构造成功且触发 `invariant` 校验；非法值触发 `CONTRACT_VIOLATION`；未实现 `FromJson` 的嵌套子类型静态报 `E0515` |
| **`N1`** | 在普通运行期泛型 `fn bad<T>(x: T)` 内写 `fields_of(x)` 或 `typeinfo<T>()` | 前者报 **`E0344_NON_CONST_EXPR`**（提示改为 `@spin fn`），后者报 **`E0340`** |
| **`N2`** | 外部模块对含私有字段 `secret: String` 的 `Account` 调用 `fields_of(acc)` / `typeinfo<Account>()` | `secret` **不出现在展开结果与 `fields` 切片中**；外部模块零私有字段泄露 |
| **`N3`** | `@meta` 参数非法（`@meta()`、`@meta("")`、`@meta(123)`、`@meta("a", "b", "c")`） | 静态报 **`E0112_UNKNOWN_ATTRIBUTE`** |
| **`N4`** | `@spin for $f, $v in fields_of(rec)` 内对 `UniqueMove` 字段写两次 `consume(own $v)`，或写 `break` | 二次移动在 `.spun` 展开后被现行 `ownership_checker` 报 **`E0201_USE_AFTER_OWN`**（附三段式回指）；`break` 报 **`SPIN_EVAL_ERROR`** |

### 5.2 全仓触点清单

| 类别 | 触点文件 | 变更内容 |
| :--- | :--- | :--- |
| **四大真值源与规范** | `R14`、`R16`、`library/builtin/reflect.jni` → `R17`、`R19`（`19_comptime_and_spin.md`） | `R14` 补字段/变体 `[ AttributeList ]`、`TypeQueryExpr` 增 `typename`/`typeinfo`、`SpinIterable` 增 `fields_of`/`variants_of`；`R16` 登记 `@meta`；`reflect.jni` 登记 5 个只读类型与 `const fn` 辅助方法；`R19` 补写结构自省专节 |
| **前端与语义** | `rd_parser.ts`、`surface_ast.ts`、`attr_sync.ts`、`builtin_sync.ts`、`sema/spin_weaver.ts`、`verify/decl_check/` | 解析字段/变体属性、`typename`/`typeinfo`、`$f.type`、`fields_of`/`variants_of`；在 `spin_weaver.ts` 实现可见性过滤与静态脱糖至 `.spun` |
| **双后端与运行时** | `backend/js/gen.ts`、`runtime/jrt.ts`、`backend/lower/`、`backend/c99/` | 按需为运行期 `typeinfo<T>()` 发射只读 `.rodata` 静态描述符表（`jn_type_info_t` / `jn_field_info_t` / `jn_variant_info_t` / `jn_meta_attr_t`），覆盖 32/64 位对齐与 `E49`/`E50` 双端黄金差分 |

### 5.3 实施拆分（`v0.3` Wave 2B，紧接 `P-30 S3-Spin-4`）

1. **切片 `P16-1`（`@meta` 属性 + `typename<T>()` / `typeinfo<T>()` 只读描述符）**：落地文法/属性/内建真值源、`.rodata` 静态描述符生成（`jrt` + `C99` 64/32 位）、`@meta("debug_skip")` 联动与 `E49`/`E50` 验证；
2. **切片 `P16-2`（`fields_of` / `variants_of` + `$f.type` `.spun/` 展开）**：在 `sema/spin_weaver.ts` 接入三类结构展开源、可见性过滤与三段式诊断回指，随即解锁标准库批次 S2c **`std.json`** 端到端试金石。

---

## 6. 待裁定项（`P16-Q1`～`Q5`，供独立评审与用户拍板）

| 编号 | 裁定议题 | 候选方案对比 | 推荐方案 |
| :---: | :--- | :--- | :---: |
| **`P16-Q1`** | **运行期 `typeinfo<T>().fields` 对非 `pub` 私有字段的收录口径** | **A（推荐）**：跨模块调用 `typeinfo<T>()` **仅收录 `pub` 字段**（零私有实现泄露，与 `P-06 v2` `pub`-only `Debug` 完全一致）；本模块内反射（`fields_of<T>()`）仍可访问本模块全部字段；<br>**B**：`typeinfo<T>().fields` 始终包含所有字段（靠 `is_pub: bool` 区分），但会向外部泄露私有字段名与内存偏移。 | **选 A** |
| **`P16-Q2`** | **内建反射描述符的归属蓝图** | **A（推荐）**：在 `library/builtin/reflect.jni` 中登记 `TypeKind`/`MetaAttr`/`FieldInfo`/`VariantInfo`/`TypeInfo`（与 `sizeof`/`typeid` 同层，无需显式导入即可在 `@spin fn` 与 `const fn` 中使用）；<br>**B**：置于标准库 `std.reflect`，要求显式 `import std.reflect`（会引入编译器与 `std` 的循环真值源依赖）。 | **选 A** |
| **`P16-Q3`** | **反序列化构造 `struct T` 的底层机制（§3.3.3）** | **✅ 已由用户 2026-12-11 确认方向**：采用 **显式注册（`impl FromJson` + 可选运行期 `JsonRegistry`）+ 编译期结构体字面量展开（`@spin var $slot($f)` 暂存槽 + `T { @spin for $f ... }` 一次性构造）**——无需 `T: Default`、自动检必填字段并守恒 `struct invariant` 与模块可见性。 | **已确认（显式注册 + 字面量展开）** |
| **`P16-Q4`** | **`@meta` 是否支持与 `P-06 v2` 自动合成 `Debug` 联动（`@meta("debug_skip")`）** | **A（推荐）**：约定字段级 `@meta("debug_skip")` 指示编译器自动合成 `Debug` 跳过该 `pub` 字段并尾随 `, ..`；<br>**B**：`@meta` 完全对编译器透明，不设任何内建约定键名，跳过字段须用户手写 `impl Debug`。 | **选 A** |
| **`P16-Q5`** | **只读运行期 `TypeInfo` 是否为全程序每个类型生成表** | **A（推荐）**：**按需生成**——仅对实际存在运行期 `typeinfo<T>()` 求值的具体类型发射 `.rodata` 表，纯编译期 `@spin for` 消费 `fields_of<T>()` 零二进制体积开销；<br>**B**：为全程序全部名义类型生成全局反射表（按 `typeid` 运行期动态查找）。 | **选 A** |

---

## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）

> **评审范围**：本提案 `v2` 全文（`develop` @ `df7d0c6eb`）。依据 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步。评审期间未改动本提案正文、任何现行规范卷、真值源、生成物、编译器或语料。
> **证据口径**：标“实测”的结论来自当前编译器（`node compiler/src/jenny.ts check|run`，`jrt` 与 `--backend=c99`）在探针上的实际输出，探针与复现命令见 [`docs/tests/2026-12-11_metaprog_review_probes/`](../../../tests/2026-12-11_metaprog_review_probes/README.md)；标“条文”的结论只引现行规范原文与行号；其余为推导，单独注明。
> **未独立核实的前提**：交接单与 §3.3.3、`P16-Q3` 写“2026-12-11 用户确认方向”。评审线没有看到这次确认的原始记录，本报告按“方向已定”处理，只审机制能否落地，不重议方向。如与用户实际意见不符，请用户指正。

### A.1 总体结论

**需修订后再拍板（建议修订后复审一轮）。**

- 2026-11-02 退回的 `B1`、`Major ②`、`Minor` 在**方向上**已闭环：反射只进 `@spin fn<T>`，普通泛型不受影响；可见性按模板定义模块过滤。`Major ①` 没有闭环，新示例又出现 4 处不合法写法（见 B2、M4）。`Major ③` 的闭环结论成立，但引用的章节号写错（见 m3）。
- 有 2 项 **Blocker**：
  - **B1**：反射描述符含切片字段，按现行 `R09 §1` 属于视图类型。§3.2 的“100% `TrivialCopy ∧ ArenaStorable ∧ Send ∧ Sync`”不成立；
  - **B2**：§3.3.3 / §4.4 的反序列化机制（用户已确认的方向）在现行规范与编译器下有 4 处独立故障，按原文写不出 `std.json` 试金石。
- 另有 **Major** 6 项、**Minor** 8 项。两项 Blocker 都有明确的根本修法，修法见各条。

### A.2 Blocker

**B1　反射描述符是视图类型，与 §3.2 的属性声明及 `P-30` 可回填值域直接矛盾（条文 + 实测）**

- **条文**：`R09 §1` 第 13 行定义 $\text{IsView}(\tau) \iff \tau \in \{\texttt{str}, \texttt{[]T}, \dots\} \lor \exists f \in \text{Fields}(\tau),\ \text{IsView}(\text{Type}(f))$。`FieldInfo.metas: []MetaAttr`、`VariantInfo.metas`、`TypeInfo.fields` / `variants` / `metas` 都是切片字段，所以这三个类型都满足 `IsView = true`。
- **后果**：
  - `R03 §4.1` 第 622 行写明 `TrivialCopy` 蕴含 `NonView`，`ArenaStorable` 同样蕴含 `NonView`，所以 §3.2 声称的属性组合不成立；
  - `P-30 v2` §3.3.2 规定可回填值域为 `TrivialCopy ∧ ¬IsView`，`typeinfo<T>()` 因此不能作 `const` 初值，与 §3.2 第 2 条“编译期常量，可进入 `const` 计算”矛盾；
  - `R09 §2` 第 66 行的 `Static` 令牌只覆盖“字符串字面量、`literal` 驻留池”。“切片指向 `.rodata`”在现行溯源演算里没有对应令牌，返回 `typeinfo<T>().fields` 的函数没有合法的 `Legal(ret)`。
- **实测**：用同构的用户 `struct FI { pub name: literal, pub metas: []Meta }` 做替身——
  - `typeid<FI>()` 报 `E0340`（探针 `p04`）；
  - `const M: FI = ...` 报 `E0344`（“不在编译期常量允许的…集合内”，`p05`）；
  - `Vec<FI>` 报 `E0203`（“`Vec<视图类型>` 在 MVP 不得构造”，`p06`）。
  也就是说，按 §3.2 原样登记后，用户既不能把 `FieldInfo` 放进容器，也不能取它的 `typeid`，还不能写成 `const`。
- **建议根本修法（任选其一，建议 ①）**：
  1. **描述符不持有切片，改用 `const fn` 访问器**：`TypeInfo` / `FieldInfo` / `VariantInfo` 只保留标量与 `literal` 字段，外加一个不透明的 `u32` 表索引。集合类信息改为 `field_count(self) -> isize`、`field_at(self, i: isize) -> FieldInfo`、`meta_count` / `meta_at` 等内建 `const fn`，越界报 `INDEX_OUT_OF_BOUNDS`。这样三类描述符真正满足 `TrivialCopy ∧ ¬IsView`，可以 `const`、可以入 `Vec`、可以取 `typeid`，也不必扩 `R09` 令牌。代价是遍历要写下标循环，`@spin for $f in fields_of<T>()` 不受影响。
  2. **新增“静态只读切片”类别**：在 `R09 §1` / `§2` 为编译器发射的 `.rodata` 切片引入 `Static` 来源，并把仅含 `Static` 切片的内建描述符明文定为 `IsView = false`。这样要改 L0 视图公理、`R06` 与 `formal` 触点，影响面大，不建议为反射单独开这个口。

**B2　§3.3.3 / §4.4 的“暂存槽 + 字面量展开”机制按原文不可落地（实测 + 条文）**

用户确认的方向（显式注册、不要求 `Default`、一次性 `StructLit` 构造）可以保留，但下面 4 处机制缺陷必须先修：

1. **槽位作用域与 `P-30` “每轮独立块作用域”冲突（条文）**：
   - §4.4 第 1 步在 `@spin for $f` 体内、再套一层 `@spin if` 声明 `@spin var $slot($f)`，第 2、3 步却在该循环之外的 `while` 与 `return T { ... }` 里使用这些槽位；
   - `P-30` 附录 E 文末第 3 条与附录 F.1 第 3 条都把“每轮为独立块作用域”定为语言语义，§3.3.2 第 3 条也照抄了这一条，按此规则槽位出了本轮就不可见；
   - §4.4 的 `.spun` 输出却把 `__spin_slot_*` 平铺到函数顶层，与 §3.3.2 第 3 条自相矛盾；
   - §3.3.3 第 2 条“或外包 `@spin for` 声明作用域提升”只有一句话，没有提升规则、防重名规则，也没写跨循环怎样把 `$slot($f)` 绑定到同一字段。
   - **建议**：仿照 `P-30` §3.2.2 第 2 条“顶层 `@spin if` 的花括号只作声明分组、不引入块作用域”，定义一种**声明透明的 `@spin for`**：它只能出现在函数体顶层，体内只允许 `@spin if` 与 `@spin var`，展开结果并入外层块。槽位族按 `(族名, 字段名)` 编号，同一族在同一函数内只能声明一次（重复报 `E0317`）。在其他 `@spin for` 里用 `$slot($f)` 引用时，要求 `$f` 迭代同一个 `T` 的字段，否则报错。生成名用用户标识符写不出的保留前缀（见 m6）。
2. **嵌套可空 `(T?)?` 现行规范未定义，`jrt` 塌缩、C99 编译失败（实测）**：
   - 原文 `@spin var $slot($f): ($f.type)? = null` 遇到 `email: String?` 这类可空字段时得到 `(String?)?`。检查器接受（`p01`、`p02` 零诊断），`R02 §6` 却没有定义嵌套可空的语义；
   - **`jrt` 实测塌缩**：`p01b` 先把 `inner: i64? = null` 赋给 `x: (i64?)?`，再测 `x == null`，结果为真（`r = 11`；不塌缩应为 `101`）。`p02b` 里 `mem.take` 一个外层 `some(null)` 的槽位，返回值同样 `== null`；
   - **C99 实测编译失败**：`p01`、`p02` 在 `--backend=c99` 下报 `C_COMPILE_FAILED`（`assigning to 'jn_opt_8_opt_opt_i64_…' from incompatible type 'jn_opt_8_opt_i64_…'`）；
   - **后果**：JSON 里显式写出的 `"email": null` 会被当成“缺字段”而报 `MissingField`，C99 端则根本编译不过；
   - **建议**：本提案不要依赖嵌套可空。改为“布尔已见标记 + 载荷槽”两槽位，例如 `var __seen_f: bool = false` 加 `var __val_f: ($f.type)? = null`；可空字段则直接用 `($f.type)` 加 `__seen_f`。嵌套可空的语义与 C99 失败属于现行缺口，与本提案无关，建议另行登记（`spec_gap_ledger` + `compiler.md`）。
3. **`?? raise ...` 不合文法（条文 + 实测）**：
   - `R14` 第 285–286 行 `CoalesceRhs = LogicOrExpr | "return" … | "break" … | "continue" …` 不含 `raise`，探针 `p03` 报 `E0105`（“期望表达式，得到 `raise`”）；
   - **建议**：
     - 要么把 `"raise" , Expr` 作为一项文法变更显式列入本提案的触点与待裁定项（它和 `return` / `break` / `continue` 同属发散右支，语义上自然）；
     - 要么改写示例：先用 `if __seen_f == false { raise ... }` 逐字段校验，再构造。
   - 另外 `std.mem.take(mut $slot($f))` 不必要：`R02 §6` 第 313 行已经规定 `x ?? d` 按载荷类型三分流，`UniqueMove` 写 `own x ?? d`，`T?` 也有内建 `.take()`（`R02` 第 384 行）。改用 `own` 或 `.take()` 还能顺带去掉对 `std.mem` 的名字依赖（见 M2）。
4. **`$f.name` 一身二用（推导）**：
   - `const { $f.get_meta("json") ?? $f.name }` 里 `$f.name` 是 `literal` 值，`T { $f.name: ... }` 里却要打印成标识符。`FieldInit = Ident , [ ":" , Expr ]`（`R14` 第 345 行）只接受标识符；
   - `P-30` §3.7 第 2 条原本预留的是成员拼接 `expr.$f`，即元变量直接出现在标识符位；
   - **建议**：标识符位一律写 `$f`（`T { $f: ... }`、`expr.$f`），`$f.name` 永远是 `literal` 值，两者不再混用。`SpinStructInit` 应改为 `InitList` 内的一个 `SpinInitItem` 分支，并补上未定义的 `SpinStructFieldItem`。

### A.3 Major

**M1　文法增量不完整，`R14` 无法据此同步（条文）**

- `$f.type` 要出现在类型位置（`($f.type)?`、`parse_registered<$f.type>`），但 `type` 是保留字（`R14` 第 158 行 `TypeAliasDecl`），`PostfixOp = "." , Ident` 不接受它。`TypeExpr` / `TypePath` 也没有以 `MetaIdent` 开头的产生式。§3.3.1 没有补这两处。
- `$slot($f)` 要作赋值左值（`LValue`，`R14` 第 260 行）、`mut` 实参与值，同样没有产生式。
- `SpinIterable` 的第一支 `Expr , ( ".." | "..=" ) , Expr` 有二义：`Expr` 已经包含 `RangeExpr`（`R14` 第 291 行）。`P-30` 原文是 `"in" , Expr`。
- `<$f.type>.from_json(mut p)`（§3.3.3 第 1 条）不是合法表达式（`PrimaryExpr` 不以 `<` 开头）。按 `R03` 静态路径应写 `$f.type.from_json(mut p)`，前提是上一条的 `TypePath` 产生式补齐。
- `typename` / `typeinfo` 要登记进 `R14 §1.2` 第 34 行的上下文关键字清单（与 `sizeof` 同列）。**兼容性实测**：现行用户代码 `fn typeinfo<T>() -> i64` 加 `typeinfo<i64>()` 调用零诊断通过（`p24`），落地后这种写法会被上下文关键字截走，应写明迁移口径。
- **建议**：§3.3.1 按 `R14 附录 A` 的写法给出完整增量，至少包括 `TypeExpr` / `LValue` / `PrimaryExpr` 的 `MetaIdent` 分支、`SpinInitItem`、上下文关键字。再与 `P-29b` 的 `pack` / `$a.type` 合成同一份增量（见 `P-29b` 附录 A M1）。

**M2　模板体自由名字在 `.spun` 中的解析上下文未定义（`P-30` 缺口，本提案首次在跨包场景触发）（条文 + 实测 + 推导）**

- §4.4 的 `.spun` 输出落在调用方模块 `app.models`，正文却直接写着 `parse_registered<i64>`、`JsonError.MissingField`、`std.mem.take`。`User` 所在模块只导入了 `std.json.{FromJson, JsonParser, JsonError, decode_struct}`，`parse_registered` 与 `std.mem` 都不在作用域里。
- 实测：不导入 `std.mem` 而直接写 `std.mem.take(...)` 报 `E0348`（`p14`）。导入后才通过（`p14b`）。
- `P-30` §3.5 第 3 条只规定了**可见性**（定义处禁引私有项、实参成员按模板定义模块核验），附录 B.7 `DM4` 指出的“自由名字在哪里解析、会不会被调用方同名声明截获”在附录 C 中只对 `@spin dsl` 后置，`@spin fn<T>` 至今没有规则。拍板 8A 要求“定义处对模板体跑名字解析”，这蕴含**定义处绑定**，但 `.spun` 文本在调用方模块里“二次解析”时，这一绑定会丢失。
- **建议**：新增待裁定项 `P16-Q6`（或回填 `P-30` 附录 F 新条），明定：模板体内非 `$`、非 `T` 依赖的自由名字按模板定义模块解析，并在 `.spun` 中打印为不依赖调用方导入的绝对限定形式（例如带包身份前缀的内部路径）。生成名不得被调用方同名声明截获。这是 `S3-Spin-4` 的前置条件。

**M3　安全边界表述过度：“显式注册”不是强制的，`invariant` 在 Release 可关，不可见字段被静默跳过（条文 + 实测）**

- **注册不强制**：`decode_struct` 是 `pub @spin fn<T>`，无约束。任何模块都可以对未 `impl FromJson` 的类型直接写 `decode_struct<AuthToken>(mut p)`，§4.4 只有一行注释声称“仅供已显式 impl FromJson 的类型委托调用”。真正兜底的是可见性：`std.json` 只能构造它能构造的 `StructLit`。“严禁对任意未登记的 struct 开放无条件反射构造”这句话因此不成立。**建议**：给 `decode_struct<T: FromJson>` 加约束（`@spin fn` 不禁止带约束），并改写 §3.3.3 第 1 条的表述。
- **`invariant` 不是 Release 防线**：`R05` 第 81 行写明用户契约（含 `invariant`）是 Debug 运行期断言，“Release 构建可关闭”。§3.3.3 第 3 条“自动触发 `struct invariant` 校验”作为对不可信输入的安全收益，只在 Debug 成立。必须如实写出这一点，或要求 `std.json` 对 `invariant` 类型在 Release 也保留检查。
- **不可见字段被静默跳过（实测）**：
  - 跨模块 `models.User { id: 1, name: "a" }`（`User` 另有私有 `secret: String = ""`）零诊断通过；私有字段无默认值时报 `E0519`（“省略了不可见且无默认值的字段 `secret`”），探针 `xm/`；
  - 因此 `impl FromJson for User` 即使写在 `User` 自己的模块里，委托给 `std.json.decode_struct` 后，带默认值的私有字段会**静默**保持默认值，不读也不报。无默认值的私有字段则在 `.spun` 里报 `E0519`，用户无法用 `decode_struct` 解码该类型。
  - **建议**新增待裁定项 `P16-Q7`：
    - A. 写明这是设计行为；
    - B（推荐）. 提供不泄露名字的编译期查询 `has_hidden_fields<T>() -> bool`（或 `TypeInfo.hidden_field_count`），由 `std.json` 默认对含隐藏字段的类型编译期报错，类型级 `@meta("json_allow_hidden")` 才放行。

**M4　示例仍有不合法写法（`Major ①` 未闭环）（实测）**

- §4.2 正文“调用 `write_json(user, buf)` 时”：把非独占位置擦除为 `mut dyn` 却漏写 `mut`，实测报 `E0106`（“调用 mut 形参 out 必须写 mut”，`p19`）。应写 `write_json(user, mut buf)`。模板体内 `write_json($v, out)` 把已有的 `mut dyn` 原样转传、不写 `mut`，这一处是对的。
- §4.4 `val key: str = p.read_string_key()?`：`read_string_key` 若按零拷贝返回借自 `p` 的 `str`，`key` 存活期间 `p` 被冻结，后续每一轮 `parse_registered(mut p)` 都报 `E0202`（同构探针 `p20`，两处 `E0202`）。必须写明 `read_string_key` 返回拥有值（`String`），或把比较改为解析器内部的键匹配 API。这直接关系到 `std.json` 的 API 设计，不只是示例笔误。
- B2 第 3 条的 `?? raise`，以及 M1 的 `<$f.type>.from_json`。

**M5　`P16-Q1` 推荐的口径随调用点变化，与 `P16-Q5` 的单表与常量语义冲突；元变量 `$f` 的展开表示未定义（推导）**

- Q1-A 写“跨模块调用 `typeinfo<T>()` 仅收录 `pub` 字段”，同时“本模块内反射仍可访问本模块全部字段”。这样同一个 `T` 的 `typeinfo<T>()` 在不同调用模块返回不同的 `fields`，Q5“每类型按需发射一张 `.rodata` 表”就要变成每个“（类型, 观察者可见性）”一张，“编译期常量”的身份也随调用点变化。
- **建议**：`typeinfo<T>()` 与调用点无关，**一律只收 `pub` 字段**（单表、单身份，与 `P-06 v2` `pub`-only `Debug` 同口径）。需要看全部字段的场景走 `fields_of<T>()`，它按模板定义模块可见性过滤。这样 `is_pub` 恒真可删。若确需区分 `pkg`，改为可见性枚举而不是 `bool`。
- `$f` 本身是 `FieldInfo`（B1 修法前还是视图），无法打印成 `.spun` 字面量。须明定：`$f` 只可出现在会被完全折叠的位置，包括 `$f.name` / `$f.index` 等标量与 `literal` 成员、`$f.type` 类型位、标识符拼接位、`const fn` 调用接收者；作为运行期值单独出现时报 `E0344`。

**M6　`R16` 附着位置与触点清单（条文 + 实测）**

- `R16` 第 8 行与 §3 第 2 条把附着位置写死为“文法允许的九类位置”，不含 `FieldDecl` / `EnumVariant` / `ErrorVariant`。本提案除了改 `R14`，还要同改这两处正文和 `attr-check` 的位置枚举。
- §5.2 触点写的 `attr_sync.ts` 不存在，实际是 `compiler/src/attributes/registry_sync.ts`。交接单 §1 也沿用了这个错误路径。
- `R15` 没进触点：`E0340` 要覆盖普通泛型内的 `typename` / `typeinfo`，`E0344` 要覆盖 `fields_of` / `variants_of`，两个码的条文都要扩。
- `@meta` 登记了 `FnDecl` / `StaticDecl` 附着位置，但本提案没有任何读取函数或静态项元数据的 API（`typeinfo` 只覆盖类型）。建议首版删去这两个位置，或补上查询入口，避免登记了却读不到的元数据。

### A.4 Minor

1. **m1**　`VariantInfo.discr: i64?` 装不下 `P-18 v3` 允许的 `: u64` 底层类型的大判别值（`P-18` 第 98、107 行）。建议改为 `discr_bits: u64` 加 `discr_signed: bool`，或按底层类型给两个字段。
2. **m2**　`FieldInfo.offset` 注释引用 `@repr(C)`，该属性在 `R16` 第 32 行仍为 `vnext`（`C02 Part B`）。应注明随 `P-02` / `R18` 生效。
3. **m3**　§1.2 `Major ③` 与卷首“关联规范”把 `P-01` 布局落点写成 `R02 §9`。现行 `R02 §9` 是“语言内建底座映射”，布局在 `R02 §4`（“`struct`：字段默认值、内存布局与三态接收者”）。
4. **m4**　模板里的 `own $v` 或 `own $slot($f)` 遇到 `TrivialCopy` 字段时，展开后的 `.spun` 会产生 `W0203` 噪音（同构探针 `p13`：`own` 形参 `i64` 再 `own` 转传，报 `W0203`）。建议规定：`W0203` 只在模板源层面判定，类型依赖 `T` 的 `own` 在 `.spun` 中不报。
5. **m5**　§5.1 `N2` 应注明模板所在模块：`Account` 自己模块里的 `pub @spin fn` 能看到私有字段，并经调用方 `.spun` 读出。按 5A 这是允许的，相当于作者自愿提供的 getter，但应写明，免得读者以为“外部调用点永远看不到”。
6. **m6**　`__spin_slot_<field>` 等生成名可被用户手写标识符撞上（用户可声明 `__spin_slot_id`）。建议统一使用用户标识符写不出的保留前缀，并给出撞名的诊断（`E0317`）。
7. **m7**　`TypeKind` 未说明 `literal` / `str` / `String` 归哪一类（是否属 `Scalar`），也缺 `Fiber` 等 `v0.4` 类型的扩展策略。建议标为“非穷尽，`match` 须带兜底臂”。
8. **m8**　§1.2 表中 `Minor` 一行写“`FieldInfo`/`VariantInfo`/`TypeInfo` 为 `TrivialCopy` 常量值”，与 B1 冲突，随 B1 一并修正。

### A.5 对待裁定项的独立建议

| 编号 | 评审建议 | 理由与条件 |
| :-: | :--- | :--- |
| `P16-Q1` | **改良 A**：`typeinfo<T>()` 与调用点无关，一律只收 `pub` 字段；`fields_of<T>()` 按模板定义模块可见性过滤 | 见 M5，保证单表单身份，与 Q5、`P-06 v2` 一致 |
| `P16-Q2` | **A**（内建 `reflect.jni`），**以 B1 修法 ① 为前提** | 内建层可零导入，避免 `std` 与编译器循环真值源；但描述符结构必须先改为 `¬IsView` |
| `P16-Q3` | **方向维持（按交接单所述用户已确认）；机制须按 B2 修订** | 不重议方向；B2 四处缺陷不修，`std.json` 写不出来 |
| `P16-Q4` | **A** | 已与 `P-06 v2` 第 349 行 `F_pub` 定义互相引用，口径一致 |
| `P16-Q5` | **A（按需生成）** | 前提是 Q1 改良 A，否则“按需”的单位不清 |
| **新增 `P16-Q6`** | 模板体自由名字的解析与打印规则（M2） | 建议定义处绑定 + `.spun` 打印绝对限定名，作为 `S3-Spin-4` 前置 |
| **新增 `P16-Q7`** | 不可见字段在字面量展开中的处置（M3） | 建议 B：`has_hidden_fields<T>()` + 库侧默认拒绝 |
| **新增 `P16-Q8`** | `?? raise` 是否作为文法变更纳入本案（B2 第 3 条） | 建议纳入 `CoalesceRhs`，与 `return` / `break` / `continue` 同列；否则示例改写 |
| **新增 `P16-Q9`** | 嵌套可空 `(T?)?` 的语义归属（B2 第 2 条） | 本提案改用两槽位，不依赖它；现行缺口另行登记，由用户决定“禁止”还是“定义不塌缩语义” |

### A.6 复测清单（修订稿复审时逐条回放）

`p01`–`p06`、`p13`、`p14`/`p14b`、`p19`、`p20`、`p24`、`xm/`（见 [`docs/tests/2026-12-11_metaprog_review_probes/README.md`](../../../tests/2026-12-11_metaprog_review_probes/README.md)）。修订稿须给出 §4.4 `.spun` 展开结果的**手写等价程序**，并在当前编译器上 `jrt` 与 `--backend=c99` 双端零诊断运行（仿 `P-30` 附录 D 的原型实测口径）。
