# P-16：编译期结构自省（`typeinfo<T>()` / `fields_of` / `variants_of`）与 `@meta` 元数据驱动代码生成提案（`v2.2`）

- **提案编号**：`P-16`
- **版本**：`v2.2`（2026-12-11 按[附录 A（独立红队评审报告）](#附录-a独立红队评审报告claude-acceptance2026-12-11)与[附录 C（`v2.1` 定点复核报告）](#附录-cv21-定点复核claude-acceptance2026-12-11)全项闭环，含 R-1～R-7 全部 2 Major / 5 Minor；对账见[附录 B](#附录-bv2--v21-独立红队评审修订对账表2026-12-11)与[附录 D](#附录-dv21--v22-定点复核修订对账表2026-12-11)；基于已拍板 [`P-30 v2`](./spin_metaprogramming_proposal.md) 及附录 F.6.1–F.6.5 共享底座）
- **提案级别**：A 级（扩展属性附着位置、内建非视图反射描述符与 `P-30` `.spun/` 模板迭代源及编译期结构体字面量展开）
- **状态**：✅ **已整案拍板（`v2.2`，2026-12-11；待 `P-30` `S3-Spin-4` 后分 `P16-1`/`P16-2` 两切片在 Wave 2B 落地）**——用户确认 `P16-Q1`～`Q9` 全部按 §6 推荐方案定案，拍板记录见[附录 F](#附录-f整案拍板结论2026-12-11)；复核中观察到的现行缺口登记为 [`D455`](../../../ledger/compiler.md#d455)～[`D457`](../../../ledger/compiler.md#d457)、[`G-63`](../../../ledger/spec_gap_ledger.md#g-63)、[`G-64`](../../../ledger/spec_gap_ledger.md#g-64)（均不阻塞本案）。现行规范卷、内建真值源与编译器在对应切片中同批切换（2026-11-02 `v1` 历史退回对账见 [§1.2](#12-2026-11-02-退回评审逐条闭环对账表)）
- **优先级**：**P0（`v0.3` 元编程三件套核心拼图，直接解锁 `std.json` 端到端试金石与 `@meta("debug_skip")`）**
- **建议实施阶段**：**`v0.3` Wave 2B（紧接 `P-30` `S3-Spin-4` `.spun/` 两阶段管线落地，分 `P16-1`/`P16-2` 两切片，见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**
- **关联规范与提案**：
  - 现行参考：[`R01`](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §4/§6](../reference/02_type_system.md)、[`R03` §1/§2.2/§3.3](../reference/03_traits_and_generics.md)、[`R05` §1.1/§2.2](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R08`](../reference/08_ownership_and_borrowing.md)、[`R09`](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 协同专章与提案：待建 **`R19`**（[`P-30 v2`](./spin_metaprogramming_proposal.md) `@spin` 与 `const fn`，含 2026-12-11 附录 F / F.6.1–F.6.5 校订）、[`P-06 v2`](./string_formatting_builder_and_literals_proposal.md)（`FmtWrite` / `StringBuf` / `Display` / `pub`-only `Debug`）、[`P-18 v3`](./enum_backing_type_and_discriminants_proposal.md)（枚举底层整数与判别值）、[`P-29b v1.2`](./user_variadic_type_params_proposal.md)（用户 `<...T>` 参数包）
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
| **`Major ①`** | Major | `v1` 示例语法不合法：`String` 不可变无 `push_str`，`return buf` 缺 `own` | **彻底修正并双端实测（§4）**：全篇示例严格对齐现行语法 + `P-06` + `P-30`（修正 `mut buf`、拥有型 `key: String`、`T?.take()`、无尾随逗号）；§4.4 `.spun` 手写等价程序 [`p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn) 已在当前编译器 `check` 0 诊断、`jrt` 与 `C99 --rt-audit=alloc`（0 活分配）双端实测通过。 |
| **`Major ②`** | Major | `fields_of<T>()` 暴露外部模块类型的私有字段名与偏移量，与 `R05 §1.1` 模块封装冲突 | **彻底收紧（§3.2 & §3.3）**：严格遵循 `P-26` / `R05 §1.1` 字段可见性——跨模块 `fields_of<T>()` / `fields_of(expr)` **仅展开对模板定义模块可见的字段**（外部模块仅见 `pub` 字段，同包可见 `pub`/`pkg`，本模块可见全部）；运行期 `typeinfo<T>()` 与调用点无关、**一律仅收录 `pub` 字段**（单表单身份，见 `P16-Q1` 改良 A），零私有实现泄露。 |
| **`Major ③`** | Major | `FieldInfo.offset` 依赖当时 `P-01` 尚未定案的字段重排规则（`X5`） | **已闭合（§3.2，修正章号 m3）**：`P-01` 布局规则已合入 [`R02 §4`](../reference/02_type_system.md) 与 `E49`（32/64 位 `evalLayout` 字段偏移完全确定）；`FieldInfo.offset: usize` 直接对接当前目标字长 `evalLayout`，并明文注明非 `@repr(C)`（现 `R16` 为 `vnext`，随 `P-02`/`R18` 生效）类型不承诺跨编译器版本布局不变。 |
| **`Minor`** | Minor | 当时 `P-07` 将 `@spin if` 条件限定为封闭谓词集，未说明 `f_meta.has_meta(...)` 如何合法进入 `@spin if` | **彻底闭合（§3.2，闭环 B1 / m8）**：`FieldInfo`/`VariantInfo`/`TypeInfo` 改由不透明表索引 + 内建 `const fn` 访问器承载，**不含任何切片字段**，真正满足 `TrivialCopy ∧ ¬IsView` 可进入 `P-30` `ConstEval` 值域，`has_meta` / `get_meta` 零特判折叠。 |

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
| `@meta` | 现行 | 声明 | StructDecl、EnumDecl、ErrorDecl、FieldDecl、EnumVariant、ErrorVariant | 1 个必填非空字符串字面量（key），可选第 2 个字符串字面量（value，缺省为 `""`）；允许同一目标重复标注多条 | R19 | 为结构体/枚举/错误类型、结构体字段及枚举/错误变体附加只读编译期键值对元数据，供 `@spin` 模板与 `typeinfo<T>()` 查询（首版不挂 `FnDecl`/`StaticDecl`，闭环 M6） |

3. **属性校验与配对蓝图规则**：
   - 键名非字符串字面量、键名为空串 `""`、参数个数不在 `1..=2` 内或第 2 个参数非字符串字面量，一律报 `E0112_UNKNOWN_ATTRIBUTE`；
   - 同一目标允许多条 `@meta`（包括同键多条，如 `@meta("tag", "a") @meta("tag", "b")`，按源码声明顺序保存，可通过 `meta_count()` / `meta_at(i)` 逐条读取）；
   - 作为**声明属性**，在配对 `.jni` / `.jn` 模块中按 `R05 §1` 参与一致性检查（`.jni` 为对外契约真值源，`.jn` 可省略沿用；若两侧同写则列表须一致，否则报 `E0114`）；
   - 落地时同步将 `R16` 第 8 行与 §3 第 2 条的“九类附着位置”扩展为含 `FieldDecl` / `EnumVariant` / `ErrorVariant` 的十二类位置并更新 `attr-check` 与 `compiler/src/attributes/registry_sync.ts`（闭环 M6）。
4. **与 [`P-06 v2`](./string_formatting_builder_and_literals_proposal.md) `Debug` 自动合成的约定协作**：
   - 约定保留键名 **`@meta("debug_skip")`**（字段级）：对标注了 `@meta("debug_skip")` 的 `pub` 字段，编译器自动合成的 `pub`-only `Debug` 将跳过输出该字段，并按“存在隐藏字段”规则在输出末尾附 `, ..`（显式手写 `impl Debug` 时仍完全由用户代码控制）。

---

### 3.2 内建非视图只读反射描述符与 `typename<T>()` / `typeinfo<T>()`（闭环 B1 / M5 / m1 / m2 / m7）

为严格遵守 [`R09` §1](../reference/09_views_and_origin.md)（含切片字段的 `struct` 必为 `IsView = true`）与 [`P-30 v2`](./spin_metaprogramming_proposal.md) §3.3.2（`ConstEval` 可回填值域为 `TrivialCopy ∧ ¬IsView`），在语言内建层新增 `library/builtin/reflect.jni`（经 `builtin-sync` 回填至 [`R17`](../reference/17_builtins_registry.md)），**所有描述符结构体均只含纯标量与 `literal` 字段（零切片字段），集合类元数据通过不透明表索引 + 内建 `const fn` 访问器提供**。由此五类描述符 **100% 满足 `TrivialCopy ∧ NonView ∧ ArenaStorable ∧ Send ∧ Sync`**，可自由进入 `const`、存入 `Vec` 与调用 `typeid<T>()`，且完全不改动 `R09` 视图公理：

```jenny fragment
// 注：TypeKind 为未来可扩展枚举（v0.4 并发将按需增补 Fiber 等），建议用户 match 保留 `_` 兜底臂（m7）
@builtin(builtin_enum, ownership = "TrivialCopy", layout = "enum")
pub enum TypeKind {
    Scalar,
    Literal,
    Str,
    String,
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
    pub offset: usize,        // 目标平台 R02 §4 evalLayout 确定性字节偏移（非 @repr(C) 不承诺跨版本不变；@repr(C) 当前在 R16 为 vnext，随 P-02/R18 生效）
    pub size: usize,          // sizeof<FieldType>()
    pub align: usize,         // alignof<FieldType>()
    pub is_nullable: bool,    // 字段类型顶层是否为可空 T?（支撑双槽位免嵌套可空展开，闭环 B2 #2）
    pub has_default: bool,    // 字段声明是否提供默认值 `= Expr`
    meta_start: u32,          // 私有不透明表索引（指向只读 .rodata 元数据表区间，¬IsView）
    meta_len: u32,
}

impl FieldInfo {
    pub const fn meta_count(self) -> isize
    pub const fn meta_at(self, i: isize) -> MetaAttr   // 越界触发可恢复故障 INDEX_OUT_OF_BOUNDS
    pub const fn has_meta(self, key: literal) -> bool
    pub const fn get_meta(self, key: literal) -> literal?
}

@builtin(builtin_struct, ownership = "TrivialCopy", layout = "fields")
pub struct VariantInfo {
    pub name: literal,        // 变体名
    pub index: isize,         // 0-based 声明序号（对齐全语言 isize 索引口径）
    pub has_discr: bool,      // 是否有显式/底层整数判别值（闭环 m1，完整容纳 P-18 v3 : u64 与负数判别值）
    pub discr_bits: u64,      // 判别值 64 位无符号位模式（有符号底层类型为符号扩展后的 64 位补码）
    pub discr_signed: bool,   // 底层整数类型是否为有符号类型
    pub has_payload: bool,    // 是否携带元组或记录载荷
    meta_start: u32,
    meta_len: u32,
}

impl VariantInfo {
    pub const fn meta_count(self) -> isize
    pub const fn meta_at(self, i: isize) -> MetaAttr   // 越界触发 INDEX_OUT_OF_BOUNDS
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
    field_start: u32,             // 私有不透明表索引（仅收录 pub 字段，与调用点无关，单表单身份，闭环 M5）
    field_len: u32,
    hidden_fields: u32,           // 非 pub 隐藏字段总数（绝不泄露私有字段名、类型或偏移，闭环 M3/P16-Q7）
    variant_start: u32,
    variant_len: u32,
    meta_start: u32,
    meta_len: u32,
}

impl TypeInfo {
    pub const fn field_count(self) -> isize
    pub const fn field_at(self, i: isize) -> FieldInfo       // 越界触发 INDEX_OUT_OF_BOUNDS
    pub const fn hidden_field_count(self) -> isize           // 非 pub 字段个数（0 表示全 pub）
    pub const fn variant_count(self) -> isize
    pub const fn variant_at(self, i: isize) -> VariantInfo   // 越界触发 INDEX_OUT_OF_BOUNDS
    pub const fn meta_count(self) -> isize
    pub const fn meta_at(self, i: isize) -> MetaAttr         // 越界触发 INDEX_OUT_OF_BOUNDS
    pub const fn has_meta(self, key: literal) -> bool
    pub const fn get_meta(self, key: literal) -> literal?
}
```

*(注：`has_meta(key)` 判断是否存在匹配键；`get_meta(key)` 返回首条匹配键的 `value`（存在 `@meta("k")` 简写时返回 `""`，不存在返回 `null`）；多值键可通过 `for i in 0..info.meta_count()` + `info.meta_at(i)` 逐条读取。)*

配套三个编译期类型查询算符（上下文关键字，登记入 [`R14` §1.2](../reference/14_grammar_reference.md) 与 `TypeQueryExpr`，与 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 同族）：
1. **`typename<T>() -> literal`**：编译期返回 `T` 的规范名称字面量；
2. **`typeinfo<T>() -> TypeInfo`**：返回 `T` 的只读静态描述句柄（编译期常量，可进入 `@spin if` / `const` 计算；运行期求值直接引用按需生成的单份 `.rodata` 只读常量表；**与调用模块无关，一律仅收录 `pub` 字段，单表单身份**，闭环 `P16-Q1` / `P16-Q5`）；
3. **`has_hidden_fields<T>() -> bool`（闭环 M3 / R-5 / `P16-Q7`）**：固定定义为**相对当前模板定义模块，被 `fields_of<T>()` 过滤掉的字段数 `> 0`**（绝不泄露私有字段名/类型/偏移），专供 `std.json` 等模板判定“本次 `fields_of<T>()` 是否漏掉了不可见字段”；
   - **与 `TypeInfo.hidden_field_count()` 的明确区分（闭环 R-5）**：`TypeInfo.hidden_field_count()` 是**与观察者无关的非 `pub` 字段总数**（单表单身份）；跨包调用时二者结论一致（外部模块只见 `pub` 字段），但**同包内**对仅含 `pkg` 字段的类型，`fields_of<T>()` 可见 `pkg` 字段故 `has_hidden_fields<T>() == false`，而 `typeinfo<T>().hidden_field_count() > 0`。
4. **普通泛型约束与上下文关键字迁移口径（闭环 M1）**：
   - 在普通运行期泛型函数 `fn g<T>(...)` 内对未单态化形参 `T` 调用 `typename<T>()` / `typeinfo<T>()` / `has_hidden_fields<T>()` 一律报 **`E0340_INVALID_TYPE_QUERY_TARGET`**（同步扩写 `R15` `E0340` 判定文案并 `diag-sync`，保持 `JnTypeDict` 零膨胀）；在具体类型位置或 `@spin fn<T>` 模板内合法；
   - **迁移兼容性提示**：`typename` / `typeinfo` / `has_hidden_fields` 纳入 `R14 §1.2` 上下文关键字后，现行用户代码中若存在同名泛型自由函数调用如 `typeinfo<i64>()`（探针 `p24`）将被上下文关键字截获，迁移时改名即可。

---

### 3.3 `@spin for` 结构展开、`$` 元变量与字段类型占位（接入 `P-30 v2` `.spun/` 管线）

本节直接挂接 [`P-30 v2`](./spin_metaprogramming_proposal.md) §3.4 与附录 F.4 的 `SpinIterable` 扩展口，**不新建平行展开机制**：

#### 3.3.1 完整 `R14 附录 A` 文法增量（闭环 B2 #3/#4 / M1 / R-1 / R-2 / R-3，与 `P-29b v1.2` 共享 `MetaTypeExpr`）

```ebnf
(* 1. 上下文关键字（R14 §1.2）：新增 typename / typeinfo / has_hidden_fields（TypeQueryExpr 级）
      及 fields_of / variants_of（SpinIterable 级）；零新增全局保留字 *)
TypeQueryExpr      = ( "sizeof" | "alignof" | "typeid" | "typename" | "typeinfo" | "has_hidden_fields" )
                   , "<" , TypeExpr , [ "!" , ErrorSpec ] , ">" , "(" , ")" ;

(* 2. 元类型占位与元变量位置：
      - MetaIdent "." 后特许保留字 "type" 作字段/包类型投影；
      - 可选 ".inner" 仅在 $f.is_nullable == true 时合法，将可空字段类型 U? 静态投影为内层载荷类型 U（违者报 SPIN_EVAL_ERROR，闭环 R-1）；
      - Pattern 补齐 [ "val" | "own" ] , MetaPlace（支撑 guard $slot($f).take() is some(own $val($f))，闭环 R-3） *)
MetaTypeExpr       = MetaIdent , "." , "type" , [ "." , "inner" ]
                   | MetaIdent ;                           (* 供 P-29b pack_types 的 $ty 共用 *)
BaseType           = ... | MetaTypeExpr ;                  (* 仅 @spin 模板内合法，允许 ($f.type)? 与泛型实参 parse_field<$f.type.inner> *)
PathHead           = "Self" | PathSeg | MetaTypeExpr ;     (* 仅非可空名义类型允许作静态路径前缀，可空/统一分派走受约束泛型助手 parse_field<U> *)
MetaPlace          = MetaIdent , [ "(" , MetaIdent , ")" ] ; (* 承载 $v / $slot($f) / $seen($f) / $val($f) *)
LValue             = ... | MetaPlace , { "." , ( Ident | MetaIdent ) | "[" , Expr , "]" | PlaceCall } ;
PrimaryExpr        = ... | MetaPlace ;
Pattern            = ... | [ "val" | "own" ] , MetaPlace ; (* 闭环 R-3：支持模式绑定元槽位，如 some(own $val($f)) *)
PostfixOp          = ... | "." , MetaIdent ;               (* 成员拼接 expr.$f *)

(* 3. @spin for、运行期槽位声明糖与 @spin error（共享 P-30 F.6 #5，闭环 R-2 / R-3） *)
SpinForStmt        = "@spin" , "for" , MetaIdent , [ "," , MetaIdent ] , "in" , SpinIterable , Block ;
SpinIterable       = Expr
                   | "fields_of" , "<" , TypeExpr , ">" , "(" , ")"
                   | "fields_of" , "(" , Expr , ")"
                   | "variants_of" , "<" , TypeExpr , ">" , "(" , ")" ;
SpinFieldVarDecl   = "@spin" , ( "var" | "val" ) , MetaIdent , "(" , MetaIdent , ")" , ":" , TypeExpr , "=" , Expr ;
SpinErrorStmt      = "@spin" , "error" , "(" , StringLit , ")" ; (* 由 P-30 S3-Spin-4 统一落地，命中选中分支报 SPIN_USER_ERROR *)

(* 4. 编译期结构体字面量展开（作为 InitList 的合法分支，标识符位一律写 $f、值位写 $f.name） *)
InitList           = FieldInitItem , { "," , FieldInitItem }
                   | PosInit , { "," , PosInit }
                   | "fill" , ":" , Expr ;
FieldInitItem      = FieldInit
                   | SpinInitItem ;
SpinInitItem       = "@spin" , "for" , MetaIdent , "in" , "fields_of" , "<" , TypeExpr , ">" , "(" , ")" ,
                     "{" , { SpinFieldInitItem } , "}" ;
SpinFieldInitItem  = "@spin" , "if" , Expr , "{" , { SpinFieldInitItem } , "}" ,
                     [ "else" , "{" , { SpinFieldInitItem } , "}" ]
                   | MetaIdent , ":" , Expr , [ "," ] ;    (* 标识符位仅写 $f，展开后由纺纱器按 R14 规范输出无尾随逗号的 FieldInit 列表 *)

(* 5. 可选 CoalesceRhs 扩展（见 P16-Q8）：与 return / break / continue 同列的发散右支 *)
CoalesceRhs        = LogicOrExpr
                   | "return" , [ Expr ] | "raise" , Expr | "break" , [ ":" , Ident ] | "continue" , [ ":" , Ident ] ;
```

*(注：① `MetaIdent` 即 `P-30 v2` 规定的 `$` 前缀编译期元变量。在标识符位置一律写裸元变量 `$f`［如 `T { $f: expr }`、`expr.$f`］，在值位置一律写 `$f.name`［静态类型 `literal`］，彻底杜绝一身二用；`$f` / `$v` 等编译期元符号仅允许出现在编译期可完全折叠的位点［属性读取、`$f.type`/`$f.type.inner`、标识符位、槽族索引 `$slot($f)`、`const fn` 接收者］，单独作为运行期值出现报 `E0344`，需要运行期对象时显式调用 `typeinfo<T>().field_at(i)`。② **`@spin var` / `@spin val` 的运行期绑定本质（闭环 R-3）**：`@spin var $slot($f): U = e` 与 `@spin val $val($f): U = e` 仅为“按编译期字段元符号 `$f` 编号生成一个**运行期** `var` / `val` 局部绑定”的声明糖，展开至 `.spun` 时直接生成 `var __jn_slot$<family>$<field>: U = e` / `val __jn_slot$<family>$<field>: U = e`，并非编译期变量，与 `P-30` “`@spin` 仅管编译期裁代码/纺代码”的口径完全一致。)*

#### 3.3.2 三种静态展开语义、可见性过滤与 L0 安全保证

绑定次序严格遵循 [`P-30 v2` 附录 F.6.4](./spin_metaprogramming_proposal.md#f6-s3-spin-4-与-p-16--p-29b-共享的-5-项统一契约补写-g2--g3-45--i2-12) 统一表：

| 展开形态 | 元变量绑定 | `.spun/` 白盒展开语义与 L0 规则 |
| :--- | :--- | :--- |
| **`@spin for $f in fields_of<T>()`** | `$f`（编译期字段元符号） | 要求 `T` 为已知具体 `struct`（否则报 `E0344`）；按**模板定义模块可见性**过滤字段（本模块全可见、同包见 `pub`/`pkg`、跨包仅见 `pub`），逐字段展开循环体。每轮内部可用 **`$f.type`** 引用该字段的具体类型、用 **`$f`** 填标识符位。 |
| **`@spin for [$f,] $v in fields_of(expr)`** | 单绑定：`$v`（字段位置）<br>双绑定：`$f, $v`（字段元符号, 字段位置） | 要求 `expr` 的静态类型为已知具体 `struct` 且为合法位置表达式（或可借用值）；按同上可见性过滤字段，每轮写入 `.spun/` 时将 `$v` **直接脱糖为静态字段访问 `expr.<field_name>`**：<br>• `expr` 为只读借用时，`$v` 为只读字段位置；<br>• `expr` 为可变位置（`var` 或 `mut` 形参）时，`$v` 可作可变实参或赋值左值；<br>• 展开后的 `.spun` 代码 100% 经过现行 `decl_check`、`ownership_checker`（`UniqueMove`/`FlowImpl`）与 `effect_inferencer`，零安全豁免。 |
| **`@spin for $v in variants_of<E>()`** | `$v`（编译期变体元符号） | 要求 `E` 为已知具体 `enum` 或 `error`（否则报 `E0344`），按声明顺序逐变体展开循环体（支持读 `$v.name`/`$v.index`/`$v.has_discr`/`$v.discr_bits`/`$v.discr_signed`/`$v.has_payload` 及 `has_meta`/`get_meta`）。 |

**硬边界规则（共享 `P-30 v2` 附录 F.6）**：
1. **普通泛型禁用**：在普通 `fn<T>` 中对未实例化形参 `T` 使用 `fields_of<T>()` / `fields_of(x)` / `variants_of<T>()` 报 **`E0344_NON_CONST_EXPR`**（同步扩写 `R15` `E0344` 判定文案并提示改标 `@spin fn<T>`）；
2. **禁止跨界 `break`/`continue`**：`@spin for` 体内严禁指向或跨越 `@spin for` 的 `break`/`continue`（报 `SPIN_EVAL_ERROR`，跳过字段用 `@spin if`，运行期提前退出函数用 `return`/`raise`）；
3. **两类作用域规则与显式透明分类（闭环 B2 #1 / R-4）**：
   - **声明透明的顶层 `@spin for`（显式判定，不静默回退）**：凡位于函数体顶层块、且其体内（含嵌套 `@spin if` 分支内）出现 `@spin var` / `@spin val` 槽族声明或 `MetaPlace` `guard` 绑定的 `@spin for`，一律显式归类为**声明透明**——展开结果直接并入外层函数体作用域（不包裹独立块作用域），且其内部嵌套的 **`@spin if` / `else` 分支同样声明透明**（花括号仅作编译期分支分组，不引入运行期块作用域）；若该透明循环体内混入不允许的运行期语句（如普通 `val tmp = ...`、`while` 等非透明声明/校验/解包语句），**直接在该违禁语句位置报 `SPIN_EVAL_ERROR`**，绝不静默切换回块作用域导致下游批量 `E0347`；
   - **常规语句位 `@spin for`**：不含槽族声明或 `MetaPlace` `guard` 绑定的 `@spin for`，每轮为独立块作用域，本轮末尾按 LIFO 确定性析构；
4. **模板自由名字解析、`.spun` 专用保留前缀与 `W0203` 统一规则（引用 `P-30` F.6.1–F.6.3，闭环 M2 / m4 / m6）**：
   - 模板体内自由名字按**模板定义模块**解析绑定，在 `.spun` 中打印为不依赖调用方 `import` 的编译器内部绝对限定路径（`P16-Q6`）；
   - 展开的暂存槽名与实例名统一采用含 `$` 的 `.spun` 专用编译器保留前缀（如 `__jn_slot$`，仅在 `.spun` 内部解析模式下合法，用户 `.jn` 源码天然无法写出；同一函数内重复声明同槽族报 `E0317`；跨 `@spin for` 引用 `$slot($f)` 要求 `$f` 迭代同一目标类型 `T`，否则报 `SPIN_EVAL_ERROR`）；
   - 模板源层对依赖 `T` 的位置写 `own`（如 `own $val($f)`）按未定泛型判定，展开代入 `TrivialCopy` 后不报 `W0203`；
5. **防膨胀硬上限**：共享 `P-30 v2` 的 `MAX_SPIN_UNROLL = 256`、`MAX_SPIN_INST_DEPTH = 32` 与 `MAX_SPUN_INSTANCES_PER_MOD = 1,024`。

#### 3.3.3 显式注册准入、按形态分派、双槽位免嵌套可空与编译期字面量构造（闭环 B2 / M3 / R-1 / R-2 / R-6 / `P16-Q3` / `P16-Q7`–`Q9`）

为了在**不要求 `T: Default`、不依赖嵌套可空 `(T?)?`、不要求可空或引用构造器类型实现 `FromJson`、不跨模块绕过封装**的前提下支撑双向编解码（如 `std.json`），确立以下四条正交规则：

1. **受约束的显式注册准入与编译期主动拒绝防线（闭环 M3 / R-2 / R-5 / R-6 / `P16-Q7`）**：
   - `std.json` 提供的通用解码模板**必须带 Trait 约束**：`pub @spin fn decode_struct<T: FromJson>(mut p: JsonParser) -> T ! JsonError`——未显式编写 `impl FromJson for MyType` 的类型在调用点即报 **`E0515_TRAIT_BOUND_UNSATISFIED`**，从类型层真正强制显式注册；
   - **三类编译期主动拒绝检查（全部经 [`P-30` F.6 #5](./spin_metaprogramming_proposal.md#f6-s3-spin-4-与-p-16--p-29b-共享的-5-项统一契约补写-g2--g3-45--i2-12) `@spin error("literal")` 报 `SPIN_USER_ERROR` 并附三段式回指）**：
     1. **隐藏字段安全默认拒绝（`P16-Q7` 推荐方案 B）**：按 `R05 §1.1`（`P-26`），跨模块 `StructLit` 省略带默认值的私有字段会静默采用默认值。`decode_struct` 在 `@spin if has_hidden_fields<T>() && !typeinfo<T>().has_meta("json_allow_hidden")` 时经 `@spin error(...)` 直接拒绝（仅类型级显式标注 `@meta("json_allow_hidden")` 才放行带默认值的隐藏字段）；
     2. **`@meta("json_skip")` 缺默认值编译期校验（闭环 R-6）**：在 `@spin if $f.has_meta("json_skip") && !$f.has_default` 时直接经 `@spin error(...)` 报 `SPIN_USER_ERROR`，避免等到 `.spun` 阶段才在 `StructLit` 报晦涩缺字段错；
     3. **引用构造器字段首版编译期拒绝（闭环 R-1）**：按 `R03 §1.5 IT-1(h)`，引用构造器类型（`heap T`、`gc T` 等）禁止作为 Trait `impl` 目标；`decode_struct` 首版在 `@spin if typeinfo<$f.type>().kind == TypeKind.Ref` 时直接经 `@spin error(...)` 拒绝，提示由类型作者手写自定义 `impl FromJson` 显式构造对应堆域对象（首版克制，不引入额外 pointee 投影）；
   - **如实界定 `struct invariant` 的 Debug / Release 边界（闭环 M3）**：展开后的标准 `StructLit` 会自动进入现行 `struct invariant` 校验，但按 [`R05 §2.2`](../reference/05_modules_blueprints_and_stdlib_surface.md) 用户 `invariant` 属于 Debug 断言、Release 构建默认可关闭；因此面向不可信外部输入的生产级业务校验，应在 `impl FromJson` 委托 `decode_struct` 之后显式编写业务检查并返回 `JsonError`，绝不把可关闭的 Debug `invariant` 当作 Release 安全边界；
   - 面向按运行期类型名动态分发的多态场景，在标准库上层另提供可选的显式运行期注册表 **`JsonRegistry`**（`reg.register<User>()`，未注册报 `JsonError.UnregisteredType`）。
2. **按字段类型形态分派 + 统一受约束泛型助手 `parse_field<U: FromJson>`（闭环 R-1）**：
   - 不在 `.spun` 中直接拼接 `$f.type.from_json(mut p)`（否则遇到可空类型会拼出非法的 `String?.from_json`）；统一通过 `std.json` 内部受约束泛型助手 **`fn parse_field<U: FromJson>(mut p: JsonParser) -> U ! JsonError { return U.from_json(mut p) }`** 分派（在 `.spun` 中按 `P-30` F.6.1 绝对限定打印，支持 `i64`/`String` 与任意用户 `impl FromJson` 嵌套结构体，已在双端原型实测验证）；
   - 对**可空字段**（`$f.is_nullable == true`，如 `email: String?`），模板通过 `@spin if $f.is_nullable` 分支显式处理 JSON `null` 与载荷类型投影 `$f.type.inner`：
     `if p.try_null() { $slot($f) = null } else { $slot($f) = parse_field<$f.type.inner>(mut p)? }`——彻底无需 `T?` 自身实现 `FromJson`，绕开 `T?.from_json` 路径难题与 `jrt` 可空关联调用缺口；
   - 对**非可空非引用构造器字段**（如 `i64`、`String`、嵌套 `Address`），直接调用 `parse_field<$f.type>(mut p)?`（全对象图受 `FromJson` 显式注册约束）。
3. **双槽位模式彻底绕开嵌套可空 `(T?)?`（闭环 B2 #2 / `P16-Q9`）**：
   - 现行 `R02 §6` 未定义嵌套可空 `(T?)?`（实测 `jrt` 塌缩、C99 编译失败，属现行独立缺口）；本提案**绝不依赖 `(T?)?`**，改由 `FieldInfo.is_nullable` 驱动的双槽位模式在顶层声明透明 `@spin for` 中展开：
     - 每个未跳过字段声明一个已见标记 **`@spin var $seen($f): bool = false`**；
     - 若 `$f.is_nullable` 为真（如 `email: String?`），载荷槽直接使用单层可空 **`@spin var $slot($f): $f.type = null`**；否则使用单层可空 **`@spin var $slot($f): ($f.type)? = null`**；
   - 由此 JSON 中显式传入 `"email": null` 会置 `$seen(email) = true`、`$slot(email) = null`，与缺失字段（`$seen(email) == false` 报 `JsonError.MissingField`）精确区分，全程只使用单层可空 `T?`！
4. **内建 `T?.take()` + 编译期结构体字面量展开（闭环 B2 #3/#4 / R-3 / `P16-Q8`）**：
   - 构造前在顶层声明透明 `@spin for` 中先校验 `if !$seen($f) { raise JsonError.MissingField { field: ... } }`（`MissingField.field` 为拥有型 `String`，遵守 `E0203` 视图不得进错误载荷规则），再用现行内建方法 **`T?.take()`**（[`R02 §6`](../reference/02_type_system.md)，零 `std.mem` 外部依赖）配 `guard $slot($f).take() is some(own $val($f)) else { raise ... }` 取出每个非可空字段（可空字段直接 `@spin val $val($f): $f.type = $slot($f).take()`），随后经 `T { @spin for $f in fields_of<T>() { $f: own $val($f) } }` 一次性构造 `T`（若 `P16-Q8` 拍板将 `raise` 纳入 `CoalesceRhs`，单层非可空字段亦可简写为 `$slot($f).take() ?? raise ...`，其发散右支对本语句临时量的析构次序与 `return` 完全一致）；
   - **安全收益**：① 零 `Default` 强制要求，兼容任意移动/拥有型嵌套结构体字段；② 零 `(T?)?` 依赖，显式 `null` 与缺字段精确区分；③ 100% 走标准 `StructLit` 构造点（Debug 自动校验 `invariant`，无默认值私有字段由 `E0519` 静态拦截）。

---

## 4. 端到端试金石示例（`std.json` + `.spun` 白盒展开 + 双端实测等价程序）

### 4.1 业务模型标注（`@meta`）与显式注册（`impl FromJson`）

```jenny fragment
import std.json.{FromJson, JsonParser, JsonError, decode_struct}

pub struct Address {
    pub city: String,
    pub zip: i64,
}

impl FromJson for Address {
    pub fn from_json(mut p: JsonParser) -> Address ! JsonError {
        return decode_struct<Address>(mut p)
    }
}

@meta("table", "users")
pub struct User {
    @meta("json", "user_id")
    pub id: i64,

    @meta("json", "user_name")
    pub name: String,

    pub email: String?,

    pub addr: Address,

    @meta("json_skip")
    @meta("debug_skip")
    pub password_hash: String = "",
}

// 显式向 JSON 库注册：decode_struct<T: FromJson> 强制要求已实现 FromJson
impl FromJson for User {
    pub fn from_json(mut p: JsonParser) -> User ! JsonError {
        return decode_struct<User>(mut p)
    }
}
```

### 4.2 零过程宏的 `@spin fn` 通用 JSON 序列化（联动 `P-06` `FmtWrite` / `StringBuf`）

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

调用 `write_json(user, mut buf)`（闭环 M4：非独占 `StringBuf` 擦除至 `mut dyn FmtWrite` 必写 `mut`）时，`sema/spin_weaver.ts` 自动纺出 `.spun/<caller>.spun.jn`（`password_hash` 编译期剔除，键名折叠为字面量，自由函数打印为定义模块绝对限定路径）：

```jenny fragment
// @generated by jenny @spin — DO NOT EDIT
fn __jn_spin$write_json$User(val_in: User, out: mut dyn FmtWrite) -> void ! FmtError {
    out.write_str("{")?
    var first: bool = true
    if true {
        if !first { out.write_str(",")? }
        first = false
        val key: literal = "user_id"
        out.write_str("\"")?
        out.write_str(key)?
        out.write_str("\":")?
        __jn_spin$write_json$i64(val_in.id, out)?
    }
    if true {
        if !first { out.write_str(",")? }
        first = false
        val key: literal = "user_name"
        out.write_str("\"")?
        out.write_str(key)?
        out.write_str("\":")?
        __jn_spin$write_json$String(val_in.name, out)?
    }
    out.write_str("}")?
}
```

### 4.4 通用反序列化展开器（按形态分派 + `@spin error` + 双槽位免嵌套可空 + `T?.take()` + `StructLit`，已双端实测）

```jenny fragment
// std.json 内部受约束泛型分派助手（闭环 R-1）：
// 统一分派任意实现 FromJson 的具体类型（i64 / String / 嵌套结构体 Address 等），
// 在 .spun 中按 P-30 F.6.1 绝对限定打印，不拼出非法的 T?.from_json 路径
fn parse_field<U: FromJson>(mut p: JsonParser) -> U ! JsonError {
    return U.from_json(mut p)
}

// 注：JsonError.MissingField { field: String } 使用拥有型 String（遵守 E0203 视图不得进错误载荷规则；
// 静态字面量在初始化位置隐式构造 String）
pub @spin fn decode_struct<T: FromJson>(mut p: JsonParser) -> T ! JsonError {
    // 0. 编译期前置防线（闭环 R-1 / R-2 / R-5 / R-6，触发 P-30 F.6 #5 SPIN_USER_ERROR 三段式回指）
    @spin if has_hidden_fields<T>() && !typeinfo<T>().has_meta("json_allow_hidden") {
        @spin error("struct has hidden fields; annotate @meta(\"json_allow_hidden\") to allow defaults")
    }
    @spin for $f in fields_of<T>() {
        @spin if $f.has_meta("json_skip") {
            @spin if !$f.has_default {
                @spin error("field marked @meta(\"json_skip\") must provide a default value")
            }
        } else {
            @spin if typeinfo<$f.type>().kind == TypeKind.Ref {
                @spin error("ref-ctor fields are not supported by automatic decode_struct; implement custom FromJson")
            }
        }
    }

    // 1. 显式声明透明的顶层 @spin for：嵌套 @spin if 同为透明，双槽位直接并入函数体作用域（闭环 R-4）
    @spin for $f in fields_of<T>() {
        @spin if !$f.has_meta("json_skip") {
            @spin var $seen($f): bool = false
            @spin if $f.is_nullable {
                @spin var $slot($f): $f.type = null
            } else {
                @spin var $slot($f): ($f.type)? = null
            }
        }
    }

    // 2. 流式解析：read_string_key 返回拥有型 String（不冻结 mut p）；
    //    按字段类型形态分派：可空字段先 try_null 再 parse_field<$f.type.inner>，非可空字段 parse_field<$f.type>（闭环 R-1）
    p.expect_lbrace()?
    while !p.peek_rbrace() {
        val key: String = p.read_string_key()?
        p.expect_colon()?
        var matched: bool = false
        @spin for $f in fields_of<T>() {
            @spin if !$f.has_meta("json_skip") {
                val expected: literal = const { $f.get_meta("json") ?? $f.name }
                if key == expected {
                    @spin if $f.is_nullable {
                        if p.try_null() {
                            $slot($f) = null
                        } else {
                            $slot($f) = parse_field<$f.type.inner>(mut p)?
                        }
                    } else {
                        $slot($f) = parse_field<$f.type>(mut p)?
                    }
                    $seen($f) = true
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

    // 3. 声明透明解包：区分显式 null 与缺字段，用内建 T?.take() 取出拥有值（零 std.mem 依赖，闭环 R-3）
    @spin for $f in fields_of<T>() {
        @spin if !$f.has_meta("json_skip") {
            if !$seen($f) {
                raise JsonError.MissingField { field: const { $f.get_meta("json") ?? $f.name } }
            }
            @spin if $f.is_nullable {
                @spin val $val($f): $f.type = $slot($f).take()
            } else {
                guard $slot($f).take() is some(own $val($f)) else {
                    raise JsonError.MissingField { field: const { $f.get_meta("json") ?? $f.name } }
                }
            }
        }
    }

    // 4. 一次性构造 T（标识符位写 $f，无尾随逗号；模板源层 own 展开代入 TrivialCopy 豁免 W0203）
    return T {
        @spin for $f in fields_of<T>() {
            @spin if !$f.has_meta("json_skip") {
                $f: own $val($f)
            }
        }
    }
}
```

**`.spun` 手写等价程序双端实测记录与等价范围说明（闭环 A.6 / R-1 / R-7）**：
升级后的完整等价程序落盘于 [`docs/tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn)，在当前编译器实测通过：
- `node compiler/src/jenny.ts check`：**0 诊断（0 错误，0 警告）**；
- `node compiler/src/jenny.ts run --fn main`（`jrt`）：**`✓ main：pass`（1/1 通过）**；
- `node compiler/src/jenny.ts run --backend=c99 --rt-audit=alloc --fn main`：**返回 `0`，`JENNY_AUDIT_LIVE_ALLOCS(main)=0`**。

**等价范围透明声明（闭环 R-7）**：
- **已由该原型真实双端实测验证**：① 统一受约束泛型助手 `parse_field<U: FromJson>(mut p)` 对标量 `i64`、`String`、嵌套 `FromJson` 用户结构体 `addr: Address` 及顶层 `User` 的全部关联分派（`jrt` 与 `C99` 均通过）；② 可空字段 `email: String?` 经 `try_null()` + `parse_field<String>`（模拟 `$f.type.inner`）分派，并精确区分显式 `null`（Case 0）、`some("a@b.io")`（Case 1）与缺字段（Case 2）；③ 未知键经 `skip_unknown_value()` 跳过；④ 记录载荷错误 `JsonError.MissingField { field: String }` 正确携带缺失字段名 `"user_name"`；⑤ 双槽位 + 内建 `T?.take()` + `guard` 解包 + 一次性 `StructLit` 构造与 `@meta("json_skip")` 默认值保留（0 活分配）；
- **尚未在原型中实测（随 `S3-Spin-4` + `P16-2` 实施切片验真）**：`@spin for` / `@spin if` / `@spin error` 模板前端展开器本身（原型为手写展开态），以及真实 JSON 词法流解析器（原型以 `MockParser` 替代）。

*(注：若应用需按运行期类型名动态构造，可在 `std.json` 另提供 `JsonRegistry`：`reg.register<User>()` 内部直接登记 `User.from_json` 工厂函数，未注册类型在运行期返回 `JsonError.UnregisteredType`，底层 100% 复用上述同一套白盒 `.spun` 解码器。)*

---

## 5. 正反例矩阵、触点清单与双后端验证方案

### 5.1 核心正反例对照表

| 编号 | 场景 | 期望结果（`check` / `jrt` / `C99`） |
| :-: | :--- | :--- |
| **`P1`** | `@meta("json", "user_id")` + `@meta("json_skip")` 标注 `User` 并经 `write_json(user, mut buf)` 序列化 | `check` 0 诊断；`.spun` 仅含 `id`/`name` 且无 `password_hash`；`jrt` 与 C99 输出 `{"user_id":1,"user_name":"alice"}` 完全一致 |
| **`P2`** | `typeinfo<User>()` 在运行期与 `const` 中读取 `.name`/`.field_count()`/`.field_at(i)`/`.has_meta("table")`，且 `typeid<FieldInfo>()`、`Vec<FieldInfo>` 合法 | `FieldInfo`/`VariantInfo`/`TypeInfo` 为 `TrivialCopy ∧ ¬IsView`，0 诊断通过；`jrt` 与 C99（64/32 位）`offset`/`size`/`align` 与 `R02 §4` `evalLayout` 一致，零堆分配 |
| **`P3`** | `@spin for $v in variants_of<Status>()` 枚举变体名与 `P-18` `: u64` 大判别值（`discr_bits`/`discr_signed`） | 编译期静态展开，无损容纳 `u64` 判别值，`jrt`/`C99` 双端一致 |
| **`P4`** | `@meta("debug_skip")` 标于 `pub` 字段，触发 `P-06` 自动合成 `Debug` | 自动跳过该字段并在末尾输出 `, ..` |
| **`P5`** | 无 `Default`、含 `String?`（测显式 `null` 与 `some`）与嵌套 `addr: Address`（`impl FromJson`）的 `User` 显式 `impl FromJson` 委托 `decode_struct<User>` | 经 `parse_field<U: FromJson>` 与 `$f.type.inner` 分派，显式 `null` 保留 `null`，未知键跳过，缺必填字段返 `JsonError.MissingField { field }`，合法 JSON 构造成功（Debug 校验 `invariant`）；未实现 `FromJson` 报 `E0515` |
| **`N1`** | 在普通运行期泛型 `fn bad<T>(x: T)` 内写 `fields_of(x)` 或 `typeinfo<T>()` / `has_hidden_fields<T>()` | 前者报 **`E0344_NON_CONST_EXPR`**（提示改为 `@spin fn`），后者报 **`E0340_INVALID_TYPE_QUERY_TARGET`** |
| **`N2`** | 外部模块（如 `std.json`）对含私有字段 `secret: String` 的 `Account` 调用 `fields_of(acc)` / `typeinfo<Account>()` | `secret` **不出现在外部模板展开结果与 `typeinfo<Account>()`（永远只含 `pub`）中**；`Account` 自身模块内的 `pub @spin fn` 按 `P-30` 5A 可见本模块私有字段，属作者自愿导出（闭环 m5） |
| **`N3`** | `@meta` 参数非法（`@meta()`、`@meta("")`、`@meta(123)`、`@meta("a", "b", "c")`）或误挂于 `FnDecl`/`StaticDecl` | 静态报 **`E0112_UNKNOWN_ATTRIBUTE`** |
| **`N4`** | `@spin for $f, $v in fields_of(rec)` 内对 `UniqueMove` 字段写两次 `consume(own $v)`，或写 `break`，或把 `$f` 单独作运行期值，或对非可空字段写 `$f.type.inner`，或在透明顶层 `@spin for` 混入违禁运行期语句 | 二次移动报 **`E0201_USE_AFTER_OWN`**（附三段式回指）；`break` / 非法 `.inner` / 透明循环违禁语句报 **`SPIN_EVAL_ERROR`**；裸 `$f` 报 **`E0344`** |
| **`N5`** | 对含未授权隐藏字段、含引用构造器字段（如 `heap i64`）、或标 `@meta("json_skip")` 却无默认值的结构体调用 `decode_struct`（闭环 R-1 / R-2 / R-6） | 均在模板实例化展开期命中 `@spin error(...)` 报 **`SPIN_USER_ERROR`**（三段式回指到模板行与调用点） |

### 5.2 全仓触点清单（闭环 M1 / M6 / R-1 / R-2 / R-3）

| 类别 | 触点文件 | 变更内容 |
| :--- | :--- | :--- |
| **四大真值源与规范** | `R14`（§1.2 上下文关键字 + 附录 A §3.3.1 全部产生式，含 `$f.type.inner`、`Pattern` `MetaPlace`、`@spin val`；`SpinErrorStmt` 由 `P-30` `S3-Spin-4` 先行落地）<br>`R15`（扩写 `E0340`、`E0344`；`SPIN_USER_ERROR` 由 `P-30` `S3-Spin-4` 分配 `E03xx` 空号）<br>`R16`（第 8 行与 §3 #2 扩至 12 类附着位置、登记 `@meta`）<br>`library/builtin/reflect.jni` → `R17`<br>`R19`（`19_comptime_and_spin.md`） | 同步运行 `grammar-sync`、`diag-sync`、`attr-sync`、`builtin-sync`；`reflect.jni` 登记 5 个非视图只读描述符及 `const fn` 访问器；`R19` 补写结构自省、显式声明透明顶层 `@spin for`（含透明嵌套 `@spin if`）与 `@spin error` 专节 |
| **前端与语义** | `rd_parser.ts`、`surface_ast.ts`、`compiler/src/attributes/registry_sync.ts`、`builtin_sync.ts`、`sema/spin_weaver.ts`、`verify/decl_check/` | 解析字段/变体属性、`typename`/`typeinfo`/`has_hidden_fields`、`MetaTypeExpr`（`$f.type`/`$f.type.inner`）、`MetaPlace`（含 `Pattern`）、`@spin var`/`@spin val`、`SpinInitItem`；在 `spin_weaver.ts` 实现可见性过滤、显式顶层声明透明展开与 `P-30` F.6.1–F.6.5 共享契约 |
| **双后端与运行时** | `backend/js/gen.ts`、`runtime/jrt.ts`、`backend/lower/`、`backend/c99/` | 按需为运行期 `typeinfo<T>()` 发射单份只读 `.rodata` 静态描述符表与索引访问原语（`jn_type_info_t` / `jn_field_info_t` / `jn_variant_info_t` / `jn_meta_attr_t`），覆盖 32/64 位对齐与 `E49`/`E50` 双端黄金差分 |

### 5.3 实施拆分（`v0.3` Wave 2B，紧接 `P-30 S3-Spin-4`）

1. **切片 `P16-1`（`@meta` 属性 + `typename<T>()` / `typeinfo<T>()` / `has_hidden_fields<T>()` 非视图只读描述符）**：落地文法/诊断/属性/内建真值源、单份按需 `.rodata` 静态描述符表与 `const fn` 访问器（`jrt` + `C99` 64/32 位）、`@meta("debug_skip")` 联动与 `E49`/`E50` 验证；
2. **切片 `P16-2`（`fields_of` / `variants_of` + `$f.type` + 声明透明顶层 `@spin for` + `StructLit` 展开）**：在 `sema/spin_weaver.ts` 接入三类结构展开源、可见性过滤与三段式诊断回指，随即解锁标准库批次 S2c **`std.json`** 端到端试金石。

---

## 6. 待裁定项（`P16-Q1`～`Q9`，`v2.2` 正文已按推荐方案统一撰写，供用户拍板）

| 编号 | 裁定议题 | 候选方案对比与红队意见 | 推荐方案 |
| :---: | :--- | :--- | :---: |
| **`P16-Q1`** | **运行期 `typeinfo<T>()` 对非 `pub` 字段的收录口径（闭环 M5）** | **改良 A（推荐，红队复核同意）**：`typeinfo<T>()` **与调用模块无关，一律仅收录 `pub` 字段**（单表单身份，与 `Q5` 及 `P-06` `pub`-only `Debug` 完全一致；另提供不泄露名字的 `hidden_field_count()`）；本模块/同包反射全部可见字段走编译期 `fields_of<T>()`；<br>**B**：`typeinfo<T>()` 收录全部字段（会向外部泄露私有字段名与偏移）。 | **选改良 A** |
| **`P16-Q2`** | **内建反射描述符的归属蓝图（闭环 B1）** | **A（推荐，红队复核同意）**：在 `library/builtin/reflect.jni` 登记不含切片字段的 5 个 `TrivialCopy ∧ ¬IsView` 描述符与内建 `const fn` 访问器（免 `import`，零与 `std` 的循环真值源依赖）；<br>**B**：置于标准库 `std.reflect`。 | **选 A** |
| **`P16-Q3`** | **反序列化构造 `struct T` 的底层机制（§3.3.3，闭环 B2 / R-1 / R-3 / R-4 / R-6）** | **方向已确认 + 机制按红队 B2 与 R-1 根本定案**：保留“显式注册（`decode_struct<T: FromJson>` + 可选 `JsonRegistry`）+ 编译期结构体字面量展开”方向；字段分派改用**受约束泛型助手 `parse_field<U: FromJson>` + 可空载荷投影 `$f.type.inner` + `TypeKind.Ref` 首版编译期 `@spin error` 拒绝**；结合显式声明透明顶层 `@spin for`（含透明嵌套 `@spin if`）+ 双槽位 + 内建 `T?.take()` + `@spin var`/`@spin val` + `$f` 标识符位，升级版等价原型已通过 `check` + `jrt` + `C99 --rt-audit=alloc` 双端实测。 | **按 `v2.2` 机制定案** |
| **`P16-Q4`** | **`@meta` 是否与 `P-06` 自动合成 `Debug` 联动（`@meta("debug_skip")`）** | **A（推荐，红队复核同意）**：字段级 `@meta("debug_skip")` 指示自动合成 `Debug` 跳过该 `pub` 字段并尾随 `, ..`；<br>**B**：`@meta` 不设任何内建约定键名。 | **选 A** |
| **`P16-Q5`** | **只读运行期 `TypeInfo` 是否为全程序每个类型生成表** | **A（推荐，红队复核同意，配套 Q1 改良 A）**：**按需单表生成**——仅对实际存在运行期 `typeinfo<T>()` 求值的具体类型发射单份 `.rodata` 表，纯编译期 `fields_of<T>()` 零二进制体积开销；<br>**B**：为全程序全部名义类型生成全局反射表。 | **选 A** |
| **`P16-Q6`** | **模板体自由名字在 `.spun` 中的解析与打印规则（闭环 M2）** | **A（推荐，红队复核同意，已并入 `P-30` 附录 F.6.1）**：模板体非 `$`/非 `T` 依赖的自由名字按**模板定义模块**绑定，落盘 `.spun` 时打印为不依赖调用方 `import` 的编译器内部绝对限定路径，且不被调用方同名声明截获（作为 `S3-Spin-4` 必答前置）；<br>**B**：要求调用方手动导入模板内部依赖的全部符号（不可用）。 | **选 A** |
| **`P16-Q7`** | **不可见字段在编译期字面量展开中的处置（闭环 M3 / R-2 / R-5）** | **B（推荐，已补齐 R-2 执行机制与 R-5 统一口径）**：`has_hidden_fields<T>() -> bool` 固定按**模板定义模块**判定（区别于观察者无关的 `TypeInfo.hidden_field_count()`），由 `std.json` 默认通过 `P-30` F.6 #5 **`@spin error("...")`**（报 `SPIN_USER_ERROR` 并三段式回指）编译期拒绝含未授权隐藏字段的类型，仅类型级显式 `@meta("json_allow_hidden")` 才放行带默认值私有字段；<br>**A**：不提供查询，默认静默接受带默认值私有字段（无默认值由 `E0519` 拦截）。 | **选 B** |
| **`P16-Q8`** | **`?? raise Expr` 是否作为文法变更纳入 `R14` `CoalesceRhs`（闭环 B2 #3）** | **A（推荐，红队复核同意）**：在 `R14` `CoalesceRhs` 增补 `"raise" , Expr`（与 `return` / `break` / `continue` 同属发散右支，按与 `return` 相同规则处理本语句临时量析构次序）；<br>**B**：不改 `CoalesceRhs`，反序列化维持 `v2.2` 已双端实测通过的 `if !$seen` + `guard $slot.take() is some(...) else { raise ... }` 写法。 | **选 A**（B 亦已验证可行） |
| **`P16-Q9`** | **嵌套可空 `(T?)?` 的现行缺口处置（闭环 B2 #2）** | **本提案不依赖 `(T?)?`**（已用双槽位彻底绕开）；现行编译器 `jrt` 塌缩与 C99 编译失败（及附录 C.5 所列其余现行缺口）待用户确认是否另行建档裁定。 | **本案绕开，独立建档裁定** |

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

---

## 附录 B：`v2 → v2.1` 独立红队评审修订对账表（2026-12-11）

> **依据**：[附录 A（`claude-acceptance` 独立红队评审报告）](#附录-a独立红队评审报告claude-acceptance2026-12-11)（共 Blocker 2 / Major 6 / Minor 8；附录 A 原文保留不动）。

| 评审编号 | 级别 | 原问题摘要 | `v2.1` 修订处置与对应章节 | 性质 |
| :-: | :-: | :--- | :--- | :-: |
| **B1** | Blocker | `FieldInfo`/`VariantInfo`/`TypeInfo` 含切片字段，按 `R09 §1` 为 `IsView`，与 `TrivialCopy ∧ ArenaStorable` 及 `P-30` `const` 值域冲突 | **已闭环（§1.2、§3.2、§5.1 `P2`、`P16-Q2`）**：采纳修法 ①——删除全部切片字段，改由不透明表索引 + 内建 `const fn` 访问器（`field_count`/`field_at`/`meta_count`/`meta_at` 等）承载，真正满足 `TrivialCopy ∧ ¬IsView ∧ NonView ∧ ArenaStorable`。 | 直接修订（根本修法） |
| **B2** | Blocker | §3.3.3/§4.4 暂存槽 4 处故障：① 与每轮独立块冲突；② `(T?)?` 嵌套可空 `jrt` 塌缩 / C99 编不过；③ `?? raise` 不合文法；④ `$f.name` 一身二用 | **已闭环（§3.3.1–§3.3.3、§4.4、`P16-Q3`/`Q8`/`Q9`）**：① 明确声明透明顶层 `@spin for`；② 改用 `bool` 已见 + 单层可空双槽位（借 `FieldInfo.is_nullable`），零 `(T?)?` 依赖；③ 用现行内建 `T?.take()` + `if !seen` + `guard`（无 `std.mem` 依赖），并将 `?? raise` 纳入 `P16-Q8`；④ 标识符位一律写 `$f`、值位写 `$f.name`；手写等价原型 [`p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn) 已在 `check`（0 诊断）、`jrt`（pass）与 `c99 --rt-audit=alloc`（0 活分配）实测通过。 | 直接修订 + `Q8`/`Q9` 待裁定 |
| **M1** | Major | 文法增量缺 `MetaTypeExpr`（`$f.type`）、`MetaPlace`（`$slot($f)`）、`SpinInitItem`、上下文关键字；`SpinIterable` 首支二义；`<$f.type>.from_json` 非法 | **已闭环（§3.2、§3.3.1、§4.4、§5.2）**：补齐完整 `R14 附录 A` 增量（与 `P-29b` 共用 `MetaTypeExpr`）；`SpinIterable` 首支改回 `Expr`；改用 `$f.type.from_json(mut p)`；登记上下文关键字并写明 `p24` 迁移口径。 | 直接修订 |
| **M2** | Major | 模板体自由名字落盘 `.spun` 后在调用方模块缺少导入 | **已闭环（§3.3.2 #4、`P16-Q6`、同步 `P-30` 附录 F.6.1）**：明定自由名字按模板定义模块绑定、`.spun` 打印为不依赖调用方 `import` 的内部绝对限定路径，作为 `S3-Spin-4` 必答前置。 | 待裁定（已按推荐入稿） |
| **M3** | Major | `decode_struct` 未加 `FromJson` 约束；`invariant` Release 可关；跨模块省略带默认值私有字段静默跳过 | **已闭环（§3.3.3 #1、§4.4、`P16-Q7`）**：改为 `decode_struct<T: FromJson>` 真正强制注册；如实写明 `invariant` 为 Debug 断言、Release 生产校验须业务显式编写；新增 `has_hidden_fields<T>()` / `hidden_field_count()` 默认拒绝隐藏字段，仅 `@meta("json_allow_hidden")` 放行。 | 待裁定（已按推荐入稿） |
| **M4** | Major | §4 示例多处不合法（`write_json(user, buf)` 漏 `mut`、`key: str` 冻结 `mut p`、`?? raise`、尾随逗号） | **已闭环（§4.3、§4.4）**：修正为 `write_json(user, mut buf)`、`val key: String = p.read_string_key()?`、去掉 `StructLit` 尾随逗号，并以 [`p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn) 双端实测验真。 | 直接修订 |
| **M5** | Major | `P16-Q1` 随调用点变化与 `Q5` 单表常量语义冲突；`$f` 展开表示未定义 | **已闭环（§3.2、§3.3.1、`P16-Q1` 改良 A）**：`typeinfo<T>()` 与调用点无关、一律仅收 `pub` 字段（删恒真 `is_pub`），保证单表单身份；明定 `$f` 仅限编译期可折叠位点，裸作运行期值报 `E0344`。 | 待裁定（已按推荐入稿） |
| **M6** | Major | `R16` 写死 9 类附着位置；`attr_sync.ts` 路径错误；漏 `R15` 触点；`@meta` 挂了无法读取的 `FnDecl`/`StaticDecl` | **已闭环（§3.1、§5.2）**：显式列入 `R16` 扩至 12 类与 `compiler/src/attributes/registry_sync.ts`；补 `R15` `E0340`/`E0344` 触点；从首版 `@meta` 附着位置删去 `FnDecl`/`StaticDecl`。 | 直接修订 |
| **m1–m8** | Minor | `discr: i64?` 装不下 `u64`；`@repr(C)` `vnext`；`R02 §9→§4`；`W0203` 噪音；`N2` 同模块可见；槽名保留前缀；`TypeKind` 补字符串与可扩展说明；`Minor` 表行同步 B1 | **已全部闭环**：`has_discr`/`discr_bits: u64`/`discr_signed`（§3.2）；`@repr(C)` 标注 `vnext`（§1.2/§3.2）；修正 `R02 §4`；引用 `P-30` F.6.2/F.6.3 统一 `W0203` 与保留前缀；`N2` 补明同模块自愿导出；`TypeKind` 增 `Literal`/`Str`/`String` 并标可扩展；同步 §1.2 `Minor`。 | 直接修订 |

---

## 附录 C：`v2.1` 定点复核（claude-acceptance，2026-12-11）

> **复核范围**：本提案 `v2.1`（提交 `de39d1b6e`）正文、附录 B 对账表与等价原型 [`p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn)。附录 A 原文与 `07b38f2c3` 逐字一致（前缀比对），未被改动。复核期间未改本提案正文、现行规范卷、真值源、生成物、编译器或语料。
> **证据口径**：标“实测”的结论来自当前编译器在复核探针上的实际输出，探针见 [`docs/tests/2026-12-11_metaprog_rereview_probes/`](../../../tests/2026-12-11_metaprog_rereview_probes/README.md)；编译器与 `library/` 自 `07b38f2c3` 起无改动，附录 A 的 28 个 `.jn` 探针 `check` 结果逐个复跑，与 A 当时的记录一致。

### C.1 总体结论

**附录 A 的 2 项 Blocker、6 项 Major、8 项 Minor 全部闭环。另有 2 项新 Major、5 项新 Minor，建议定点修订后交用户拍板（不必整轮重审）。**

- 等价原型复跑：`check` 零诊断，`jrt` `✓ main：pass`，`--backend=c99 --rt-audit=alloc` 返回 `0`、`JENNY_AUDIT_LIVE_ALLOCS(main)=0`，与 §4.4 的记录一致。
- 两项新 Major 都落在 `std.json` 试金石上：
  - **R-1**：字段类型分派 `$f.type.from_json(mut p)` 覆盖不了 §5.1 `P5` 自己列出的 `String?` 与 `heap i64` 字段；
  - **R-2**：`P16-Q7` 推荐方案 B 依赖的 `spin_compile_error(...)` 没有定义。
  等价原型用按类型手写的 `parse_opt_string` / `parse_heap_i64` 绕过了分派这一步，所以双端通过证明不了 R-1 这一环。
- 拍板时机：
  - `P16-Q1`、`Q2`、`Q4`～`Q6`、`Q8`、`Q9` 本身已可拍板；
  - `Q3`（反序列化机制）与 `Q7`（隐藏字段拒绝）建议等 R-1、R-2 修订后一并拍板。

### C.2 附录 A 发现逐条闭环核对

| 编号 | 判定 | 核对依据 |
| :-: | :-: | :--- |
| **B1** | ✅ 根本解决 | §3.2 五类描述符只含标量、`literal`、`u32` 索引与 `TypeKind` 字段，零切片字段，按 `R09 §1` 的 `IsView` 定义为非视图；集合信息改由 `const fn` 访问器提供。`Vec`、`typeid`、`const` 三处限制随之解除（属条文推导；描述符尚未登记，无法实测） |
| **B2 #1** | ✅（余 R-4） | 新增“声明透明的顶层 `@spin for`”，展开结果并入外层函数体作用域；分类规则与嵌套 `@spin if` 的作用域还没写清，见 R-4 |
| **B2 #2** | ✅ 根本解决 | 改为“`bool` 已见标记 + 单层可空”两槽位，可空字段直接用 `$f.type`；全程不出现 `(T?)?`。原型的显式 `null` 与缺字段两条路径双端实测区分正确 |
| **B2 #3** | ✅ | 改用 `if !$seen` 加 `guard $slot.take() is some(...) else { raise }`；`?? raise` 单列为 `P16-Q8` 的文法变更。`T?.take()` 是现行内建，去掉了对 `std.mem` 的依赖 |
| **B2 #4** | ✅（余 R-3） | 标识符位一律写 `$f`，值位一律写 `$f.name`；`SpinInitItem` 已并入 `InitList`。模式位的元变量还缺产生式，见 R-3 |
| **M1** | ✅（余 R-3） | §3.3.1 补齐了 `TypeQueryExpr`、`MetaTypeExpr`（特许 `.type`）、`PathHead`、`MetaPlace`、`LValue`、`PostfixOp`、`SpinIterable`（首支恢复为 `Expr`）与上下文关键字；`p24` 的迁移口径已写明 |
| **M2** | ✅ 根本解决 | 规则并入 `P-30` 附录 F.6.1：定义处绑定，`.spun` 打印为绝对限定名，不被调用方截获（即 `P16-Q6`） |
| **M3** | ✅（余 R-2、R-5） | `decode_struct` 加了 `T: FromJson` 约束；`invariant` 只在 Debug 生效的边界已如实写出；新增 `has_hidden_fields<T>()` 及默认拒绝规则 |
| **M4** | ✅ | 文中写法改为 `write_json(user, mut buf)`；`read_string_key` 改为返回拥有型 `String`，原型同构写法零诊断 |
| **M5** | ✅ | `typeinfo<T>()` 与调用点无关，只收 `pub` 字段（单表单身份）；`$f` 单独作运行期值时报 `E0344` |
| **M6** | ✅ | 附着位置扩为 12 类，触点改为 `compiler/src/attributes/registry_sync.ts`（文件确实存在），`R15` 已列入触点，`FnDecl` / `StaticDecl` 附着位置已删除 |
| **m1–m8** | ✅ | `discr_bits: u64` + `discr_signed`；`@repr(C)` 注明 `vnext`；布局章节改指 `R02 §4`（全文已无 `R02 §9`）；`W0203` 改在模板源层判定；`N2` 已写模板所在模块；生成名用保留前缀；`TypeKind` 标注非穷尽并细分 `Literal` / `Str` / `String`；§1.2 表随 B1 改正 |

### C.3 新发现

**R-1（Major）字段类型分派 `$f.type.from_json(mut p)` 覆盖不了可空字段与引用构造器字段（条文 + 实测）**

§4.4 第 2 步对每个字段统一写 `$slot($f) = $f.type.from_json(mut p)?`，§5.1 `P5` 又承诺 `String?` 与 `heap i64` 字段可以正常解码。在现行规范与编译器下，这一步对这两类字段都写不出来：

1. **`heap i64` 字段（条文 + 实测）**：`R03 §1.5 IT-1(h)` 明文禁止引用构造器类型作 trait `impl` 的目标，所以 `heap i64: FromJson` 永远不成立。实测 `impl FromJ for heap i64` 报 `E0516`（`q01`）。
2. **`String?` 等可空字段（实测）**：
   - 单个具体可空类型的 `impl`，在返回类型写 `Self` 时零诊断（`q02b`），写成 `-> i64?` 却报 `E0511`（`q02`）；
   - 通用的 `impl<T: FromJ> FromJ for T?` 报 `E0516`（`q04`）。`IT-1` 的 (d)/(h) 都不禁止这种写法，`E0516` 自带的修复建议也把“可空”列为合法目标，疑为现行缺口，见 C.5；
   - 即使 `impl` 写成了，`.spun` 里也没有合法拼法：`$f.type.from_json` 代入后是 `i64?.make()`，报 `E0347` + `E0348`（`q03a`）；经类型别名 `OptI.make()` 报 `E0348`（`q03b`）；
   - 改走带约束的泛型助手 `g<i64?>()`：`check` 零诊断，C99 返回 `0`、`LIVE_ALLOCS=0`，但 **`jrt` 报 `illtyped`（“未定义的关联函数 `T?.make`”）**（`q03c`）。三端里没有一条路径全部走通。
3. **原型没有验证这一步**：`p16_spun_decode_equiv.jn` 对四个字段分别调用 `parse_i64` / `parse_string` / `parse_opt_string` / `parse_heap_i64`，绕过了 `$f.type.from_json` 的统一分派。

**建议（根本修法）**：

- 在模板里按字段类型形态分派，不要求 `T?` 或 `heap T` 自己实现 `FromJson`：
  - **可空字段**：`@spin if $f.is_nullable` 分支先判 JSON `null`，否则对**载荷类型**调用 `from_json`。为此要给 `MetaTypeExpr` 增加一个载荷投影（例如 `$f.type.inner`，只对 `T?` 合法），并写进 §3.3.1 的产生式；
  - **引用构造器字段**：首版二选一——
    - 编译期拒绝（可用 `typeinfo<$f.type>().kind == TypeKind.Ref` 判定，并配合 R-2 的编译期报错机制）；
    - 增加 pointee 投影，写成 `new heap <pointee> { <pointee>.from_json(mut p)? }`。
    无论选哪一种，都要同步修正 `P5` 的承诺。
- 统一的静态路径调用建议改为带约束的泛型助手（如 `std.json` 内部的 `parse_field<U: FromJson>(mut p)`），不直接拼 `$f.type.from_json`，免得 `.spun` 打印出 `i64?.make()` 这类不合法路径。
- 等价原型要按修订后的分派写法重做，至少覆盖一个可空字段和一个嵌套 `FromJson` 用户类型字段，再跑 `jrt` 与 C99 双端。

**R-2（Major）`spin_compile_error(...)` 未定义，`P16-Q7` 方案 B 缺执行机制（条文）**

- §4.4 用 `spin_compile_error("...")` 在编译期拒绝含未授权隐藏字段的类型。在 `docs/design/specs/` 全量检索，这个名字只出现在本提案 §4.4 一处：`P-30 v2`、`R14`～`R17` 都没有登记，`P-30` 拍板 6A 的 `SPIN_EVAL_ERROR` 也只覆盖纯度、步数与展开上限，不覆盖“模板作者主动报错”。
- 注释说它报 `SPIN_EVAL_ERROR`，但没有写参数形态、出现位置（只在 `@spin if` 的选中分支里才触发？），也没有写诊断回指到哪个调用点。
- **建议**：新增一个编译期报错构造，或并入 `P-30` 附录 F.6 第 5 条由三案共用，例如语句级 `@spin error("literal")`，只在被选中的 `@spin` 分支展开时触发，报一个独立诊断码（合入时由 `R15` 分配），三段式回指到模板行与实例化点；同时列入 §3.3.1 文法与 §5.2 触点。R-1 的“引用构造器字段编译期拒绝”也要用到它。

**R-3（Minor）文法增量仍有两处空白**

- **模式位的元变量**：§4.4 第 3 步写 `guard $slot($f).take() is some(own $val($f)) else { ... }`，但 `R14` 的 `Pattern` 只接受 `[ "val" | "own" ] , Ident`，§3.3.1 只给 `LValue` / `PrimaryExpr` 加了 `MetaPlace` 分支。应补 `Pattern = ... | [ "val" | "own" ] , MetaPlace`。
- **`@spin var` 的运行期语义**：`@spin var` 是本提案新造的写法（`P-30` 没有）。它声明的是**运行期**变量（第 2 步在 `while` 里对它赋值），与 `P-30` “`@spin` 只管编译期裁代码 / 纺代码”的口径容易混淆。应明写：`@spin var $slot($f): U = e` 只是“按字段编号生成一个运行期 `var` 绑定”的声明糖，展开为 `var <保留前缀名>: U = e`。§4.4 第 3 步对可空字段写的 `@spin var $val($f)` 实际只需要不可变绑定，也应说明是否允许 `@spin val`。

**R-4（Minor）声明透明 `@spin for` 的判定是隐式的，嵌套 `@spin if` 的作用域没有定义**

- §3.3.2 第 3 条按“体内只含某些语句”来判定一个顶层 `@spin for` 是否声明透明。这样用户往体内多加一条 `val tmp = ...`，整个循环就会静默退回为“每轮独立块作用域”，后面对槽位的引用全部变成 `E0347`，报错位置远离真正的原因。建议改为显式判定：函数体顶层、且体内含 `@spin var` 的 `@spin for` 一律按透明处理，体内出现不允许的语句时直接报错（指向该语句），不再静默切换。
- `P-30` §3.2.2 第 2 条只规定**模块顶层** `@spin if` 的花括号不引入作用域。§4.4 第 1 步把 `@spin var` 写在 `@spin if $f.is_nullable { ... } else { ... }` 的分支里，语句位 `@spin if` 是否引入块作用域，现行没有定义。应写明：在声明透明的 `@spin for` 内，嵌套 `@spin if` 同样声明透明。

**R-5（Minor）`has_hidden_fields<T>()` 与 `TypeInfo.hidden_field_count()` 口径不一致**

- §3.2 第 3 条说 `has_hidden_fields<T>()` 按“模板定义模块（或调用模块）的可见性”判定，可见性随观察者变化，括号里的“或调用模块”还让判定主体变得二义；
- `TypeInfo.hidden_fields` 的注释却是“非 `pub` 字段总数”，与观察者无关。
- 跨包使用时两者恰好一致，同包模板则不一致。
- 建议：`has_hidden_fields<T>()` 固定为“相对模板定义模块，`fields_of<T>()` 过滤掉的字段数 > 0”，并删去“或调用模块”；`hidden_field_count()` 保持“非 `pub` 计数”，同时写明二者的区别。

**R-6（Minor）`json_skip` 字段缺默认值时没有编译期检查**

`@meta("json_skip")` 的字段在最后一步的 `StructLit` 中被省略。如果它是 `pub` 字段且没有默认值，错误只会在 `.spun` 里以“字段缺失”的形式报出。`FieldInfo.has_default` 已经提供了判定所需的信息。建议模板在 `@spin if $f.has_meta("json_skip") && !$f.has_default` 时直接在编译期报错（用 R-2 的机制），并写入 `P5` / `N` 系列矩阵。

**R-7（Minor）等价原型与模板有 3 处差异，应写明等价范围**

原型与 §4.4 模板的差异：

1. 未知键直接 `raise UnexpectedToken`，模板是 `skip_unknown_value()`；
2. `MissingField` 是单元变体，模板写的是 `MissingField { field: ... }` 记录载荷；
3. 字段分派是按类型手写的（R-1）。

这些差异不影响双槽位与 `take` / `guard` 机制本身的验证结论。§4.4 应写明原型只验证“双槽位 + 解包 + `StructLit` 构造”，不验证分派与错误载荷。

### C.4 对待裁定项的复核意见

| 编号 | 复核意见 |
| :-: | :--- |
| `P16-Q1` | 同意改良 A |
| `P16-Q2` | 同意 A（B1 修法 ① 已落实） |
| `P16-Q3` | 方向不变；机制建议在 R-1 修订（按形态分派与载荷投影）后再定案 |
| `P16-Q4`、`Q5`、`Q6` | 同意 A |
| `P16-Q7` | 同意 B，前提是 R-2 先给出编译期报错构造，并按 R-5 统一口径 |
| `P16-Q8` | 同意 A；B 也可行（原型已实测）。注意选 A 后 `raise` 作为发散右支，应与 `return` 同样按现行规则处理本语句临时量的析构次序（推导） |
| `P16-Q9` | 同意“本案绕开，另行建档”。现行缺口的登记待用户确认（见 C.5） |

### C.5 复核中观察到的现行缺口（不属本提案缺陷，供登记参考）

| 现象 | 实测 | 规范依据 |
| :--- | :--- | :--- |
| 可空目标 `impl` 的方法签名写具体类型时报 `E0511`，写 `Self` 时通过 | `q02`：`E0511`；`q02b`：零诊断 | 两种写法在 `Self = i64?` 下等价 |
| `impl<T: Tr> Tr for T?` 报 `E0516` | `q04`：`E0516` | `IT-1` (d)/(h) 都不禁止；`E0516` 自带的修复建议也把“可空”列为合法目标；内建 `scalars.jni` 已有 `impl<T: Eq + Hash> Hash for Nullable<T>` |
| 泛型助手 `g<i64?>()` 调用可空目标的关联函数：`check` 通过，`jrt` 拒绝运行 | `q03c`：`check` 零诊断；`jrt` `illtyped`（未定义的关联函数 `T?.make`）；C99 返回 `0`、`LIVE_ALLOCS=0` | 检查器与参考执行结论不一致 |

另外附录 A 已提到、尚未登记的两项：

- 嵌套可空 `(T?)?`：`jrt` 塌缩，C99 编译失败；
- 同构变参 `fn f(...xs: i64)`：变参形参被静默丢弃。

这五项是否登记 `spec_gap_ledger` / `compiler.md`，由用户决定。

---

## 附录 D：`v2.1 → v2.2` 定点复核修订对账表（2026-12-11）

> **依据**：[附录 C（`claude-acceptance` 定点复核报告）](#附录-cv21-定点复核claude-acceptance2026-12-11)（共 0 Blocker / 2 Major / 5 Minor；附录 A / B / C 原文均保留不动；附录 C.5 所列 5 项现行独立缺口留待用户裁定是否登记台账，本次不碰 `docs/ledger/`）。

| 复核编号 | 级别 | 原问题摘要 | `v2.2` 修订处置与对应章节 | 性质 |
| :-: | :-: | :--- | :--- | :-: |
| **R-1** | Major | 字段类型分派 `$f.type.from_json(mut p)` 覆盖不了可空字段（`String?`）与引用构造器字段（`heap i64`，`IT-1(h)` 禁作 `impl` 目标）；原型手写分派绕过了此环 | **已闭环（§3.3.1、§3.3.3 #1/#2、§4.1、§4.4、§5.1 `P5`/`N5`、`P16-Q3`）**：① `MetaTypeExpr` 新增可选载荷投影 `$f.type.inner`（仅 `$f.is_nullable == true` 合法）；② 统一改由受约束泛型助手 `parse_field<U: FromJson>(mut p)` 分派，可空字段先 `try_null()` 再 `parse_field<$f.type.inner>`；③ `TypeKind.Ref` 字段首版在编译期经 `@spin error` 主动拒绝（`N5`），§4.1 与 `P5` 更新为嵌套 `addr: Address` + `email: String?`；④ 升级版等价原型 [`p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn) 已在 `check`（0 诊断）、`jrt`（pass）与 `c99 --rt-audit=alloc`（0 活分配）实测通过。 | 直接修订（根本修法） |
| **R-2** | Major | §4.4 使用的 `spin_compile_error(...)` 未在任何规范或 `P-30` 中定义，`P16-Q7` 方案 B 缺执行机制 | **已闭环（§3.3.1、§3.3.3 #1、§4.4、§5.1 `N5`、§5.2、`P16-Q7`，同步 `P-30` F.4 #2 / F.6 #5）**：全文改用 `P-30` `S3-Spin-4` 统一落地的语句级 `@spin error("literal")`（`SpinErrorStmt`），仅命中选中 `@spin` 分支时触发 `SPIN_USER_ERROR` 并附三段式回指；同步补齐 `R14`/`R15`/`R19` 触点。 | 直接修订（根本修法） |
| **R-3** | Minor | `Pattern` 缺 `[ "val" \| "own" ] , MetaPlace` 产生式；`@spin var` 运行期绑定语义及 `@spin val` 未说明 | **已闭环（§3.3.1、§3.3.3 #4、§4.4）**：补齐 `Pattern` 元槽位分支与 `SpinFieldVarDecl` 的 `var`/`val` 双分支；明文说明 `@spin var`/`@spin val` 仅为按字段编号生成运行期 `var`/`val` 绑定的声明糖；§4.4 第 3 步可空字段改用 `@spin val $val($f)`。 | 直接修订 |
| **R-4** | Minor | 声明透明顶层 `@spin for` 按“体内只含特定语句”隐式判定易静默退回块作用域；嵌套 `@spin if` 是否透明未定义 | **已闭环（§3.3.2 #3、§4.4）**：改为显式判定——凡函数体顶层含 `@spin var`/`@spin val` 或 `MetaPlace` `guard` 的 `@spin for` 一律声明透明，嵌套 `@spin if`/`else` 同为透明，体内混入违禁运行期语句直接在该语句报 `SPIN_EVAL_ERROR`，不静默退回。 | 直接修订 |
| **R-5** | Minor | `has_hidden_fields<T>()`（“模板定义模块或调用模块”）与 `TypeInfo.hidden_field_count()`（“非 `pub` 总数”）口径不一 | **已闭环（§3.2 #3、`P16-Q7`）**：`has_hidden_fields<T>()` 固定为“相对模板定义模块被 `fields_of<T>()` 过滤掉的字段数 > 0”（删去“或调用模块”）；显式写明其与观察者无关的 `TypeInfo.hidden_field_count()` 在同包 `pkg` 字段场景下的区别。 | 直接修订 |
| **R-6** | Minor | `@meta("json_skip")` 字段缺默认值未在模板期主动校验 | **已闭环（§3.3.3 #1、§4.4、§5.1 `N5`）**：模板前置循环增加 `@spin if $f.has_meta("json_skip") && !$f.has_default { @spin error(...) }` 校验并纳入 `N5` 反例。 | 直接修订 |
| **R-7** | Minor | 等价原型与模板的差异及等价验证范围未写明 | **已闭环（§4.4 实测与等价范围声明）**：升级原型补齐 `parse_field<U: FromJson>` 统一分派、嵌套 `Address`、`skip_unknown_value()` 与记录载荷 `JsonError.MissingField { field: String }`（遵守 `E0203`），并在 §4.4 透明列明“已实测范围 vs 随 `S3-Spin-4`/`P16-2` 验真范围”。 | 直接修订 |

---

## 附录 E：`v2.2` 第二轮定点复核（claude-acceptance，2026-12-11）

> **复核范围**：本提案 `v2.2`（提交 `67edeecaf`）的附录 D 及其改动的正文（§3.2、§3.3.1～§3.3.3、§4.1、§4.4、§5、§6），升级后的等价原型 [`p16_spun_decode_equiv.jn`](../../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn)，以及同批修改的 `P-30` F.6 第 5 条。附录 A、C 原文与 `80f2f34ad` 逐字一致。复核期间未改本提案正文、现行规范卷、真值源、生成物、编译器或语料。

### E.1 总体结论

**附录 C 的 R-1～R-7 全部闭环，可以交用户拍板。** 另有 2 项 Minor，可留到 `P16-2` 第 0 步校正，不阻塞拍板。

等价原型复跑：`check` 零诊断，`jrt` `✓ main：pass`，`--backend=c99 --rt-audit=alloc` 返回 `0`、`JENNY_AUDIT_LIVE_ALLOCS(main)=0`，与 §4.4 的记录一致。我逐条读了原型的 `MockParser`，三个用例确实走到了各自声称的路径：

| 用例 | 键序列 | 覆盖的路径 |
| :-: | :--- | :--- |
| Case 0 | `user_id` → `user_name` → `email` → `extra_unknown` → `addr` | `email` 走 `try_null` 为真的分支；未知键走 `skip_unknown_value`；`addr` 经 `parse_field<Address>` 进入嵌套解码 |
| Case 1 | `user_id` → `user_name` → `email` → `addr` | `email` 得到 `some("a@b.io")` |
| Case 2 | `user_id` → `email` → `addr` | 缺 `user_name`，返回 `MissingField { field: "user_name" }`，并核对了 `field` 的值 |

上一轮附录 C 中，`q03c` 在 `jrt` 报 `illtyped` 的原因是可空类型的关联调用 `T?.make`。v2.2 的 `parse_field<U: FromJson>` 只会以 `i64`、`String` 与用户名义类型实例化（可空字段改为 `$f.type.inner`），不会触到这个现行缺口，三端实测均通过。

### E.2 附录 C 各条闭环核对

| 编号 | 判定 | 核对依据 |
| :-: | :-: | :--- |
| **R-1** | ✅ 根本解决 | 改由受约束泛型助手 `parse_field<U: FromJson>` 分派；可空字段先 `try_null()`，再对载荷投影 `$f.type.inner` 分派；`TypeKind.Ref` 字段首版在编译期用 `@spin error` 拒绝；`P5` 改为 `String?` 加嵌套 `Address`，不再承诺 `heap i64`。原型实测覆盖了 `i64`、`String`、`String?`、嵌套 `FromJson` 结构体四种分派。余项见 E.3 第 1 条 |
| **R-2** | ✅ 根本解决 | 改用 `P-30` F.6 第 5 条统一提供的 `@spin error("literal")`，配套 `SPIN_USER_ERROR` 诊断码与三段式回指。`error` 是现行全局保留字（`R14 §1.2`；实测把 `error` 用作局部变量名报 `E0105`），所以 `@spin` 之后接 `error` 不会与 `fn` / `if` / `for` 冲突 |
| **R-3** | ✅ | 补了 `Pattern = ... \| [ "val" \| "own" ] , MetaPlace`；`SpinFieldVarDecl` 增加 `val` 分支；写明 `@spin var` / `@spin val` 是“生成运行期绑定”的声明糖 |
| **R-4** | ✅（余 E.3 第 2 条） | 改为显式判定：函数体顶层、体内含槽族声明或 `MetaPlace` `guard` 的 `@spin for` 一律声明透明，嵌套 `@spin if` 同样透明；体内出现违禁语句时直接报 `SPIN_EVAL_ERROR`，不再静默切换 |
| **R-5** | ✅ | `has_hidden_fields<T>()` 固定为相对模板定义模块的判定；与 `hidden_field_count()` 在同包 `pkg` 字段场景下的区别已写明 |
| **R-6** | ✅ | 模板第 0 步增加 `json_skip && !has_default` 时的 `@spin error`，并补入 `N5` |
| **R-7** | ✅ | §4.4 写明了“原型已实测”与“随 `S3-Spin-4` / `P16-2` 验真”的范围。原型改用记录载荷 `MissingField { field: String }`。补测 `r01`：`literal` 类型的绑定放进 `String` 载荷字段，三端均通过（`check` 零诊断，`jrt` pass，C99 返回 `0`、`LIVE_ALLOCS=0`），所以模板里 `field: const { ... }` 的写法成立 |

### E.3 新发现（均为 Minor，不阻塞拍板）

1. **引用构造器检查漏了“可空包引用构造器”字段**：
   - 第 0 步只判 `typeinfo<$f.type>().kind == TypeKind.Ref`。字段类型是 `heap i64?` 这类可空包引用构造器时，`kind` 是 `Nullable`，检查不会触发；
   - 到第 2 步，`$f.type.inner` 投影为 `heap i64`，`parse_field<heap i64>` 在 `.spun` 二阶段报 `E0515`（约束不满足），而不是 `N5` 承诺的 `SPIN_USER_ERROR`。
   - **建议**：第 0 步对可空字段改判 `typeinfo<$f.type.inner>().kind`，或者在描述里写明“可空的引用构造器字段由 `E0515` 兜底”。
2. **声明透明 `@spin for` 允许的语句集只举了反例**：
   - §3.3.2 第 3 条只列了违禁语句的例子（“如普通 `val tmp = ...`、`while` 等”），没有正面列出允许的语句集；
   - §4.4 第 3 步用到了 `if !$seen($f) { raise ... }`、`guard ... else { raise ... }` 与 `@spin val`。
   - **建议**：`R19` 落卷时给出白名单，例如 `@spin if`、`@spin var` / `@spin val`、`@spin error`、其体只含发散语句的 `if`、`guard ... else`。

### E.4 对待裁定项的复核意见

`P16-Q1`～`Q9`：同意全部按推荐（Q1 改良 A、Q2 A、Q3 按 `v2.2` 机制定案、Q4 A、Q5 A、Q6 A、Q7 B、Q8 A、Q9 本案绕开并另行建档）。附录 C.4 中“`Q3`、`Q7` 等 R-1、R-2 修订后再拍”的前提已经满足。

---

## 附录 F：整案拍板结论（2026-12-11）

用户于 2026-12-11 确认 `P16-Q1`～`Q9` 全部按 §6 推荐方案拍板（复核依据：[附录 E](#附录-ev22-第二轮定点复核claude-acceptance2026-12-11)）：

| 编号 | 拍板结论 |
| :-: | :--- |
| `P16-Q1` | 改良 A：`typeinfo<T>()` 与调用模块无关，只收 `pub` 字段（单表单身份），另提供不泄露名字的 `hidden_field_count()`；需要看全部可见字段时走 `fields_of<T>()` |
| `P16-Q2` | A：描述符登记在 `library/builtin/reflect.jni`，5 类均为 `TrivialCopy ∧ ¬IsView`，集合信息经内建 `const fn` 访问器读取 |
| `P16-Q3` | 按 `v2.2` 机制定案：显式注册（`decode_struct<T: FromJson>`，可选 `JsonRegistry`）+ 受约束泛型助手 `parse_field<U: FromJson>` + 可空载荷投影 `$f.type.inner` + 引用构造器字段首版 `@spin error` 拒绝 + 显式声明透明的顶层 `@spin for`（嵌套 `@spin if` 同样透明）+ 双槽位 + 内建 `T?.take()` + `StructLit` 展开 |
| `P16-Q4` | A：字段级 `@meta("debug_skip")` 让自动合成的 `Debug` 跳过该 `pub` 字段并尾随 `, ..` |
| `P16-Q5` | A：运行期 `TypeInfo` 表按需生成，每类型单份 `.rodata` |
| `P16-Q6` | A：模板体自由名字按模板定义模块绑定，`.spun` 打印为绝对限定路径（`P-30` F.6 第 1 条） |
| `P16-Q7` | B：`has_hidden_fields<T>()`（相对模板定义模块）+ `std.json` 默认经 `@spin error` 拒绝含未授权隐藏字段的类型，类型级 `@meta("json_allow_hidden")` 才放行 |
| `P16-Q8` | A：`R14` `CoalesceRhs` 增补 `"raise" , Expr`，临时量析构次序与 `return` 相同 |
| `P16-Q9` | 本案不依赖 `(T?)?`；现行缺口另行建档为 [`G-64`](../../../ledger/spec_gap_ledger.md#g-64) 待裁定 |

**第 0 步待校正（附录 E.3，不改变上述结论）**：

1. 第 0 步的引用构造器检查对可空字段改判 `typeinfo<$f.type.inner>().kind`；
2. `R19` 落卷时给出声明透明 `@spin for` 允许语句的白名单。

**后续**：排在 `P-30` `S3-Spin-4`（含 F.6 五项共享契约与 `@spin error`）之后，分 `P16-1` / `P16-2` 两切片（[`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 车道 2）；`P16-2` 解锁标准库批次 S2c `std.json`。
