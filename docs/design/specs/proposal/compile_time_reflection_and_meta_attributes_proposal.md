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
