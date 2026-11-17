# 内建类型 Trait 与运算符蓝图全量显式化及预解析 AST 单一真值源提案（P-31）

> **提案编号**：P-31（`v1`，2026-11-17）
> **状态**：**自检通过，待独立评审**（起草者 `antigravity`；待独立评审通过后交用户对 [§9](#9-待用户裁定项一次列完) 的 8 项拍板。拍板前不改现行规范、编译器和语料）
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../rules/spec_change_sop.md) §1）：扩充 `@builtin` 封闭 Schema、在 `library/builtin/*.jni` 全量声明内建类型支持的 Trait 与运算符、将 `builtin-sync` 升级为预解析 TS AST 单一消费管线，并收口现行检查器与规范的多处能力缺口及健全性漏检。
> **前置与协同提案**：建立在 [`P-14`](./builtin_types_jni_blueprint_proposal.md)（`next/10` 与 `builtin-sync`）、[`P-15`](./operators_and_overloading_proposal.md)（`@operator` 14 项白名单）、[`P-17`](./const_and_executable_builtin_jni_proposal.md)（可执行 `@builtin` 蓝图与透明别名）、[`P-20`](./handle_unique_ownership_and_weak_split_proposal.md)（主柄/弱柄分离）之上；元组 `Tuple<...T>` 声明协同 [`P-29`](./variadic_type_params_and_tuple_declaration_proposal.md)；指针判等总原则协同 [`P-07` 附录 B.6](./compile_time_spin_and_syntax_tail_proposal.md) 与 [`P-28`](./explicit_deref_place_proposal.md)。
> **影响的规范卷**：[`next/10`](../next/10_builtins_registry.md)（真值源管线与总表）、[`next/09`](../next/09_attributes_registry.md)（`@builtin` 封闭键值扩充）、[`next/01`](../next/01_traits_and_generics.md) §1.2（指向内建蓝图真值源）、[`core/01`](../core/01_types.md) §1.3 / §2 / §3（算符与下标真值源对齐）。不改 L0 内存安全公理。
> **影响的编译器与生成物**：`sema/builtin_sync.ts`、新增生成物 `sema/builtins_ast.gen.ts`（及精简后的 `sema/builtins.gen.ts`）、`library/builtin/*.jni`、`frontend/rd_parser.ts`（`validateBuiltinAttrSchema`）、`verify/decl_check.ts`（删除手拼内建伪 AST 与 6 处散落硬编码算符/Trait 白名单，统一消费预解析 AST 基底索引）、`backend/js/gen.ts` 与 `runtime/jrt.ts`（补齐 `Default.default` / `Clone.clone` 内建执行分支）。
> **实测基线**：`S2.2` 分支 `459480b6`（2026-11-17）；23 个现状探针与 AST 预解析体积/耗时测量脚本见 [`docs/tests/2026-11-17_p31_builtin_probes/`](../../../tests/2026-11-17_p31_builtin_probes/README.md)（[附录 A](#附录-a测量方法与复现件)）。

---

## 0. 结论摘要

今天 `library/builtin/{marker,scalars,string,vec,slots}.jni` 只写出了内建类型声明、原语关联常量与普通具名方法——**内建类型支持的 Trait（`impl Trait for ...`）在 `.jni` 中为 `0` 处，支持的运算符（`@operator(...)` 及下标/区间切片）也为 `0` 处**；同时编译器在 `jenny check` 时并不消费 `.jni` 的 AST，而是在 [`decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 里一边手拼伪 AST（`mkRangeStruct`、`mkBuiltinTrait`、`ordDecl`），一边用 6 处散落的手写白名单硬编码内建 Trait 与算符判定。

在基线 `459480b6` 上的 23 个探针实测表明，这种“蓝图不写、检查器硬编码”的双轨分裂不仅让开发者与编码 AI 无法从 `.jni` 读全类型能力，更直接造成了 **4 处现行 L0 类型健全性漏检**（`Vec + Vec`、`String - String`、`char + char`、`bool + bool` 均 `jenny check` 零诊断放行、`jrt` 报 `illtyped`）、**2 个核心内建 Trait 失效**（`Default` 与 `Clone` 对 `i64`、`Vec<i64>` 等报 `E0515` / `E0339`）以及 **3 处规范与实现漂移**（`SlotBuf` 被误入下标白名单致报 `E0348`、`str[0]` 违背 `core/01 §3` 放行单字符下标、`SlotPut<T>` 被误禁自动 `Eq`）。

本提案给出完整收口方案：

1. **在 `library/builtin/*.jni` 中全量显式写出内建类型支持的 Trait 与运算符**：
   - 补齐 `pub trait Ord: Eq` 超特征继承，为全体内建类型（含哨兵构造器 `Slice<T>`、`Array<T, const N: isize>`、`Nullable<T>`、`Result<T, E>`、`WeakHandle<T>`，及 `P-29` 的 `Tuple<...T>`）显式写出无条件或条件 `impl Eq / Ord / Hash / Default / Clone` 块；
   - 为定宽标量、`bool`、`String` 显式写出 `@operator("+" | "-" | "*" | "/" | "%" | "&" | "|" | "^" | "~" | "<<" | ">>")` 声明（其中移位写成泛型 `<S: Int>` 精确表达任意整数移位量）；
   - 针对普通用户语法覆盖不到的 **3 类内建专属能力**（浮点数不实现 `Eq`/`Ord` 但支持 IEEE 754 比较、序列左值位置下标 `seq[i]` 与区间切片 `seq[a..b]` 并存且支持 `UniqueMove` 元素位置投影、结构化所有权格），在封闭 `@builtin(...)` Schema 中新增最小受控键值（`ieee_cmp = "true"` 与 `@builtin(builtin_op, op = "index_place" | "index_mut_place" | "slice_range")`），不污染用户层语法。
2. **工具链升级：构建期将 `library/builtin/*.jni` 预解析为只读 AST 写入 TS（`builtins_ast.gen.ts`）**：
   - `jenny builtin-sync` 在构建期直接调用标准解析器 `rd_parser.ts`（`allowBuiltinAttr: true`）解析内建蓝图，剥离冗余位置字段后输出纯常量 TS AST 模块 `compiler/src/sema/builtins_ast.gen.ts`（基线 5 文件 80 个顶层声明、2,734 个节点，去 `span` 后紧凑 JSON 仅约 `190.7 KB`；补全 Trait 与算符后预计约 `3,800`～`4,400` 节点）；
   - 编译用户代码时 **0 磁盘 I/O、0 解析耗时、单二进制自包含且不可被外部篡改**；`decl_check.ts` 直接基于 `BUILTIN_AST_MODULES` 构建只读基底索引 `BASE_BUILTIN_INDEX`（`ownerPkg = "<builtin>"`，遵守 `E31` / `E37` 纯常量零残留状态约束），使内建类型的方法、常量、`impl Trait` 与 `@operator` 全部汇入与普通 `.jni` 同一套声明索引管线，彻底删除手拼伪 AST 与 6 处散落白名单。

---

## 1. 动机与现状实测

### 1.1 蓝图缺口盘点

检视当前 `library/builtin/*.jni`（由 [`builtin_sync.ts`](../../../../compiler/src/sema/builtin_sync.ts) 生成），各文件对 Trait 与运算符的覆盖现状如下：

| 蓝图文件 | 当前已写出的内容 | 当前缺失的 Trait 与运算符声明 |
| :--- | :--- | :--- |
| [`marker.jni`](../../../../library/builtin/marker.jni) | 5 个标记特征、5 个内建特征（`Ord` 漏写 `: Eq`）、`Ordering`、`FaultCode`、`AnyError`、`Result<T, E>`、`DynObject<Trait>` | `Ord: Eq` 超特征声明；`Ordering` / `FaultCode` / `Result<T, E>` 的 `Eq` / `Ord` / `Hash` / `Clone` 实现 |
| [`scalars.jni`](../../../../library/builtin/scalars.jni) | 12 个定宽标量结构体与 44 个常量、固有算术变体方法、`Slice<T>`、`Array<T, N>`、`Nullable<T>`、`HeapBox<T>`、`Range<T>`、`RangeInclusive<T>` | • 标量的 `Eq` / `Ord` / `Hash` / `Default` / `Clone` 实现（`0` 处）<br>• 标量与 `bool` 的全部 `@operator` 算术/位运算/移位声明（`0` 处）<br>• `f32` / `f64` 表达式层 IEEE 754 比较标记（`0` 处）<br>• `Slice<T>` / `Array<T, N>` / `Nullable<T>` / `Range<T>` 的条件 Trait 实现与下标/切片声明（`0` 处）<br>• `Range<T>.iterate` 误放在 `impl<T: Ord>` 块内（规范要求 `T: Int`） |
| [`string.jni`](../../../../library/builtin/string.jni) | `StrError`、`String`、`str`、`literal` 及其固有方法 | • 无任何 `impl Eq / Ord / Hash / Default / Clone`（仅在 `String`/`str` 固有块散写了 `eq`/`hash`，`literal` 连 `eq` 都未写，三者均缺 `cmp`/`default`/`clone`）<br>• 缺 `String` 的 `@operator("+")` 拼接与三者的区间切片 `[a..b]` 声明 |
| [`vec.jni`](../../../../library/builtin/vec.jni) | `Vec<T>` 及 18 个固有方法 | 缺 `impl<T> Default for Vec<T>`、`impl<T: Clone> Clone for Vec<T>`，以及左值下标 `[]` / `[]=` 与区间切片 `[a..b]` 声明 |
| [`slots.jni`](../../../../library/builtin/slots.jni) | `SlotPut<T>`、`SlotBuf<T>` 及 6 个固有方法 | 缺 `SlotPut<T>` 的条件 `Eq` / `Hash` / `Clone` 声明 |

### 1.2 编译器双轨硬编码导致的实测缺陷与漂移（基线 `459480b6`）

在 `459480b6` 上对 23 个探针执行 `jenny check` 与 `jenny run --fn main`（复现脚本 [`run_probes.mjs`](../../../tests/2026-11-17_p31_builtin_probes/run_probes.mjs)，原始输出 [`results_current.txt`](../../../tests/2026-11-17_p31_builtin_probes/results_current.txt)），检出四类实质问题：

| 类别 | 探针 | 测试代码要点 | 现状 `jenny check` | 现状 `jenny run` | 根因定位 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **① L0 类型健全性漏检**<br>*(检查器放过非法算符，`jrt` 崩溃)* | `t11_vec_plus_vec` | `Vec<i64> + Vec<i64>` | **零诊断通过** | **`illtyped`**：`不支持的运算 vec + vec` | [`decl_check.ts:7693`](../../../../compiler/src/verify/decl_check.ts#L7693) 二元算符拦截只查 `idx.structs` / `idx.enums`，漏判内建名义类型与非数值标量 |
| 同上 | `t12_string_minus_string` | `String - String` | **零诊断通过** | **`illtyped`**：`不支持的运算 str - str` | 同上（`checkBinaryCompat` 仅拦字面量操作数，具名变量两侧同型即放行） |
| 同上 | `t19_char_plus_char` | `'a'` 绑定后 `a + b` (`char + char`) | **零诊断通过** | **`illtyped`**：`不支持的运算 char + char` | 同上 |
| 同上 | `t20_bool_plus_bool` | `true` 绑定后 `a + b` (`bool + bool`) | **零诊断通过** | **`illtyped`**：`不支持的运算 boolean + boolean` | 同上 |
| **② 规范已定 Trait 完全失效** | `t01`、`t02`、`t03` | `i64` 传给 `<T: Default>` / `<T: Clone>`；`Vec<i64>` 传给 `<T: Clone>` | **`E0515`**（报不满足约束） | — | [`next/01` §1.2](../next/01_traits_and_generics.md#L86-L88) 明文规定满足，但 [`satisfiesTrait`](../../../../compiler/src/verify/decl_check.ts#L2298-L2322) 只写了 `Eq`/`Ord`/`Hash` |
| 同上 | `t04`、`t05` | `i64.default()`、`a.clone()`、`v.clone()` (`Vec<i64>`) | **`E0339`**（报没有该关联函数/方法） | — | `next/10` 与 `.jni` 未声明内建类型的 `Default` / `Clone` 方法 |
| **③ 规范与检查器白名单漂移** | `t07_slotput_eq` | `SlotPut.Placed(0) == SlotPut.Placed(0)` | **`E0339`**（报不满足 `Eq`） | — | `SlotPut<T>` 为 `Structural(T)` 无钩子枚举，但 [`decl_check.ts:2319`](../../../../compiler/src/verify/decl_check.ts#L2319) 将其与 `Vec`/`SlotBuf` 并列封死自动 `Eq` |
| 同上 | `t08`、`t09` | `sb[0]`、`sb[0] = 99` (`sb: SlotBuf<i64>`) | **`E0348`**（报“检查器能力缺口”） | — | [`decl_check.ts:8259,8676`](../../../../compiler/src/verify/decl_check.ts#L8259) 将不支持下标的 `SlotBuf` 误列入 `builtinIndexable` / `builtinIndexAssignable`，跳过 `E0339` 后因 `elemOf` 返回 `null` 跌落 `E0348` |
| 同上 | `t10b_str_single_index_char` | `val s: str = "hello"; val x: char = s[0]` | **零诊断通过** | `pass` | [`core/01` §3](../core/01_types.md#L163) 明文规定“不提供字符下标方法”（UTF-8 下仅支持字节区间切片 `s[i..j]`），但 `builtinIndexable` 与 `elemOf` 放行了单点下标 |
| **④ 蓝图与注册表约束失真** | `t21_range_char_iterate` | `for ch in 'a'..'c'` (`Range<char>`) | `E0515`（要求 `T: Int`，正确） | — | 检查器按 `T: Int` 判，但 `scalars.jni:563` 把 `iterate` 生成在 `impl<T: Ord> Range<T>` 内，蓝图签名失真 |

### 1.3 预解析 AST 规模基线实测

`run_probes.mjs` 对当前 5 份 `library/builtin/*.jni` 执行 `extractSegments` + `lex` + `parseTokens(..., { allowBuiltinAttr: true })` 的实测数据：
- **顶层声明数**：`80` 个；**AST 节点总数**：`2,734` 个；
- **序列化尺寸**：含 `span` JSON 为 `448,613 B`，剥离 `span`（统一引用单例 `BUILTIN_SPAN`）后紧凑 JSON 为 **`190,657 B`**（约 `186 KB`）；
- **单次解析耗时**：冷启动约 `17.7`～`33.2 ms`。若在 `builtin-sync` 阶段离线预解析为 TS AST 常量模块，每次 `jenny check` 的磁盘读取与语法解析开销直接降为 **`0`**。

---

## 2. A / B / C 三角取舍评估

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（编码心智负担）** | **显著降低**：开发者与编码 LLM 打开 `library/builtin/*.jni` 即可一站式查清每个内建类型的字段布局、常量、固有方法、实现的全部 Trait（含泛型约束条件，如 `Nullable<T>` 有 `Eq`/`Hash` 无 `Ord`）以及支持的全部运算符，不再需要去翻多卷散文或猜隐式特例。用户侧零新关键字、零新语法负担。 |
| **B（形式化安全与单一真值源）** | **根本性收口**：将分散在 `decl_check.ts` 6 处的手写算符/Trait 分支统一收敛至预解析的 `BUILTIN_AST_MODULES` 基底索引，一次性堵死 `Vec + Vec`、`String - String`、`char + char`、`bool + bool` 四处 `illtyped` 健全性漏洞，并兑现 `next/01` §1.2 早已承诺的 `Default` / `Clone` 契约。 |
| **C（运行期零成本与编译性能）** | **运行期语义与布局零变化；编译期零 I/O、零重解析**：预解析 AST 在 `builtin-sync` 构建期生成进 `builtins_ast.gen.ts`，编译器进程加载模块时直接持有只读常量结构（未来 `v0.2` C99 编译器同理生成静态常量表），单二进制自包含，编译耗时变化为目标值（待实测，受 E38 门禁守卫）。 |

---

## 3. 语言声明设计：全量内建 Trait 与运算符如何写进 `.jni`

### 3.1 总体原则：最大化复用现行语法，最小化封闭 `@builtin` 扩展

1. **凡现行语法能准确表达的，一律用标准 `impl` 与 `@operator` 写出**：
   - 值级内建契约（`Eq`、`Ord: Eq`、`Hash`、`Default`、`Clone`）统一写标准 `impl Trait for Type` 或带约束的 `impl<T: ...> Trait for Type<T>`；
   - 算术、位运算、移位、一元取负/按位取反、字符串拼接统一写 `@operator("...")`；
   - 相等比较 `==` / `!=` 与全序比较 `<` / `<=` / `>` / `>=` 按 [`next/01` §1.2](../next/01_traits_and_generics.md) 由 `impl Eq` 与 `impl Ord` 自动驱动，复合赋值 `+=` / `-=` / `*=` / `/=` / `%=` 由只读 `self` 二元 `@operator` 自动脱糖，**不在 `.jni` 重复声明**；
   - 第一类语言结构/控制流算符（逻辑非 `!`、短路 `&&` / `||`、区间构造 `..` / `..=`、错误/空传播 `?` / `?.` / `??`、类型测试 `is`、`P-28` 解引用 `*expr`）属语法结构而非类型成员，不写 `@operator`。
2. **仅对普通用户语法无法表达的 2 类内建原语能力，在封闭 `@builtin` Schema 中增加受控描述符**（用户代码写 `@builtin` 仍报 `E0112`）：
   - **浮点 IEEE 754 表达式层比较**：在 `@builtin(scalar, ...)` 新增可选键值 **`ieee_cmp = "true"`**（仅用于 `f32`、`f64`），显式声明“不实现 `Eq` / `Ord` 契约，但表达式层直接允许 `==` / `!=` / `<` / `<=` / `>` / `>=`（按 IEEE 754 `NaN` 语义求值）”；
   - **内建容器左值位置下标与区间切片**：在 `FnDecl` 的 `@builtin` 新增子类别 **`@builtin(builtin_op, op = "index_place" | "index_mut_place" | "slice_range"[, ret_view = "selfIn" | "selfPlace"])`**，解决用户级 `@operator("[]")`“每类型限一个签名（不能同时声明 `isize` 单点下标与 `Range` 切片）”以及“禁止返回 `UniqueMove`（用户算符按值返回，而内建 `seq[i]` 是左值位置投影 `Place`，遵守 `core/01 §2` 三分流）”两项限制。
3. **所有权四分类保持 `@builtin(..., ownership = "...")` 格规则**：
   - `Structural(T1, T2)` 上的 `UniqueMove` 是析取关系（任一分量为 `UniqueMove` 即成立），无法用合取泛型约束 `impl<T: UniqueMove, E: UniqueMove>` 表达；因此 `TrivialCopy` / `SharedValue` / `UniqueMove` / `View` 继续由类型头 `ownership` 属性驱动 [`predicates.ts`](../../../../compiler/src/verify/predicates.ts) 归纳，`Send` / `Sync` 按裁定项 `#4` 决定是否在 `.jni` 同步写出。

### 3.2 全量内建类型 × Trait × 运算符覆盖矩阵

下表列出阶段 1 现行及 `S2.2` 已落地内建类型在 `.jni` 中写出的完整契约与算符（`isize` / `usize` 经 `@builtin(target_alias)` 自动继承 `i64` / `u64` 或 32 位下 `i32` / `u32` 的全部声明）：

| 内建类型（及内部哨兵名） | 蓝图文件 | 写出的 `impl Trait` 块 | 写出的 `@operator` / `@builtin(builtin_op)` | 关键边界说明 |
| :--- | :---: | :--- | :--- | :--- |
| `i8`, `i16`, `i32`, `i64` | `scalars.jni` | `Eq`, `Ord`, `Hash`, `Default` (`0`), `Clone` | 二元 `"+"`, `"-"`, `"*"`, `"/"`, `"%"`, `"&"`, `"\|"`, `"^"`（同型 `(self, rhs: Self) -> Self`）；<br>移位 `"<<"`, `">>"`（泛型 `<S: Int>(self, rhs: S) -> Self`）；<br>一元 `"-"`, `"~"` | 跨位宽 `i8 + i16` 先按 `core/01 §1.1` 对称无损拓宽到 `i16`，再匹配 `i16` 的同型算符 |
| `u8`, `u16`, `u32`, `u64` | `scalars.jni` | `Eq`, `Ord`, `Hash`, `Default` (`0`), `Clone` | 同有符号整数，但**不含一元 `"-"`** | `-u` 报 `E0339`（与现状 `t18` 一致） |
| `f32`, `f64` | `scalars.jni` | `Default` (`0.0`), `Clone`<br>*(无 `Eq` / `Ord` / `Hash`)* | 二元 `"+"`, `"-"`, `"*"`, `"/"`, `"%"`；一元 `"-"`；<br>类型头标 `ieee_cmp = "true"` | `f64 < f64` 表达式合法；传 `<T: Eq>` 或 `[2]f64 == [2]f64` 静态拒（`D144`、`D150`） |
| `bool` | `scalars.jni` | `Eq`, `Ord` (`false < true`), `Hash`, `Default` (`false`), `Clone` | 二元 `"&"`, `"\|"`, `"^"`（非短路布尔位运算） | `bool + bool` 静态拒 `E0339`（堵死 `t20`）；前缀 `!` 与短路 `&&`/`\|\|` 为语法算符 |
| `char` | `scalars.jni` | `Eq`, `Ord`, `Hash`, `Default` (`'\0'`), `Clone` | *无算术/位运算符* | `char + char` 静态拒 `E0339`（堵死 `t19`；码点算术经 `.as<u32>()`） |
| `String` | `string.jni` | `Eq`, `Ord`, `Hash`, `Default` (`""`), `Clone` | `@operator("+") pub fn add(self, rhs: String) -> String`；<br>`slice_range`（`s[a..b] -> str`，`ret_view = "selfPlace"`） | `String - String` 静态拒 `E0339`（堵死 `t12`）；原散装 `eq`/`hash` 收归 `impl Eq`/`Hash`（接收者调用 `s.eq(t)`、`s.hash()` 完全兼容） |
| `str` | `string.jni` | `Eq`, `Ord`, `Hash`, `Default` (`""`), `Clone` | `slice_range`（`s[a..b] -> str`，`ret_view = "selfIn"`） | 按 `core/01 §3` 禁单点字符下标 `s[i]`（见裁定项 `#5`） |
| `literal` | `string.jni` | `Eq`, `Ord`, `Hash`, `Default` (`""`), `Clone` | `slice_range`（`s[a..b] -> str`，静态池 `Origin = ∅`） | 补齐此前 `string.jni` 遗漏的 `literal.eq` / `cmp` |
| `[]T` (`Slice<T>`) | `scalars.jni` | `impl<T: Eq> Eq`、`impl<T: Eq + Ord> Ord`、`impl<T: Eq + Hash> Hash`、`impl<T> Default` (空切片)、`impl<T> Clone` (复制描述符) | `index_place`（`s[i: isize] -> T`）；<br>`slice_range`（`s[r] -> []T`，`ret_view = "selfIn"`） | 切片是只读借用视图，无 `index_mut_place`（`s[i] = v` 拒） |
| `[N]T` (`Array<T, const N: isize>`) | `scalars.jni` | `impl<T: Eq, const N: isize> Eq`、`Ord` (`T: Eq + Ord`)、`Hash` (`T: Eq + Hash`)、`Default` (`T: Default`)、`Clone` (`T: Clone`) | `index_place`、`index_mut_place`（`a[i] = v`）；<br>`slice_range`（`a[r] -> []T`，`ret_view = "selfPlace"`） | 对齐 `next/01 §1.2` 与 `core/01 §2` |
| `T?` (`Nullable<T>`) | `scalars.jni` | `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T> Default` (`null`)、`impl<T: Clone> Clone`<br>*(无 `Ord`，`D142`)* | *无算术/下标算符*（`?.` / `??` / `?` 为语法结构） | `T?` 与 `T` 混写 `==` 保持 `D142` 兼容规则 |
| `T ! E` (`Result<T, E>`) | `marker.jni` | `impl<T: Clone, E: Clone> Clone`<br>*(无 `Eq` / `Ord` / `Hash` / `Default`)* | *无*（`?` / `catch` 为语法结构） | 对齐 `next/01 §1.2` 第 88 行 |
| `Range<T>`, `RangeInclusive<T>` | `scalars.jni` | `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T: Clone> Clone`<br>*(无 `Ord`)* | *无*；固有 `impl` 拆为 `impl<T: Ord>`（`is_empty`, `contains`）与 `impl<T: Int>`（`iterate`） | 修复 `scalars.jni` 中 `iterate` 约束与 `next/10` 不一致的缺陷 |
| `Vec<T>` | `vec.jni` | `impl<T> Default` (`Vec.new()`)、`impl<T: Clone> Clone`<br>*(无 `Eq` / `Ord` / `Hash`)* | `index_place`、`index_mut_place`；<br>`slice_range`（`v[r] -> []T`，`ret_view = "selfPlace"`） | `Vec + Vec` 静态拒 `E0339`（堵死 `t11`） |
| `SlotBuf<T>` | `slots.jni` | *无*（非空容量构造，无 `Default`/`Clone`/`Eq`/`Ord`/`Hash`） | *无*（移除 `decl_check` 误加的下标白名单） | `sb[0]` 从误报 `E0348` 收正为 `E0339`（修 `t08`、`t09`） |
| `SlotPut<T>` | `slots.jni` | `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T: Clone> Clone` | *无* | `SlotPut<T>` 是无钩子值枚举，恢复与其他名义 `enum` 一致的条件 `Eq`/`Hash`（见裁定项 `#6`） |
| `Ordering` | `marker.jni` | `Eq`, `Ord` (`Less < Equal < Greater`), `Hash`, `Clone` | *无* | 对齐现行行为 |
| `FaultCode` | `marker.jni` | `Eq`, `Hash`, `Clone` | *无* | 标准无载荷枚举能力 |
| `BoundsError`, `CastError`, `StrError`, `HandleError` | `marker.jni` / `string.jni` / `domains.jni` | `ErrorValue`, `Clone` *(Tier-1 `TrivialCopy` 错误)*；**无 `Eq`/`Ord`/`Hash`**（`D73`） | *无* | 保持具名 `error` 禁用 `==` / `<`（用 `is` 匹配变体） |
| `AnyError` | `marker.jni` | *无*（`UniqueMove ∧ NeedsDrop`，无 `Eq`/`Clone`） | *无* | 对齐 `core/04 §2.3` |
| `heap T` (`HeapBox<T>`) | `scalars.jni` | *无* `Eq`/`Ord`/`Hash`/`Default`；`impl<T: Clone> Clone`（见裁定项 `#7`） | *无*（解引用 `*p` 归 `P-28` 语法结构） | 对齐“唯一所有者指针不提供 `==`”（`P-07` 附录 B.6） |
| `handle(own) T` (`OwnerHandle<T>`) | `domains.jni` | *无* `Eq`/`Ord`/`Hash`/`Default`/`Clone` | *无* | 唯一所有权主柄（`P-20`） |
| `handle T` (`WeakHandle<T>`) | `domains.jni` | `impl<T> Eq`（C15 规范化判等，**不要求 `T: Eq`**）、`impl<T> Default` (`null`)、`impl<T> Clone` | *无* | 对齐 `P-20`、`D149` 与 `P-07` 附录 B.6 |
| `borrow T`, `borrow(mut) T` | `domains.jni` | *无* `Eq`/`Ord`/`Hash`/`Default`/`Clone` | *无* | 对齐 `D168`（guard 不提供 `==`，内容比较写 `*g == *h`） |
| `(T0, T1, ...)` (`Tuple<...T>`) | `scalars.jni` | 随 `P-29` 落地 `impl<...T: Eq> Eq`、`Ord`、`Hash`、`Default`、`Clone` | 字段 `.p0`/`.p1` 随 `P-29` | 若本案先于 `P-29` 落地，元组暂保留 `TypeTuple` 递归分支，`P-29` 合入时切换 |

### 3.3 `.jni` 形式化声明范例

以 `marker.jni`、`scalars.jni`（`i64`、`f64`、`Slice<T>`、`Range<T>`）和 `vec.jni` 为例，生成/手维护的声明形态完全是合法 Jenny 蓝图代码：

```jenny
// --- marker.jni 节选 ---
@builtin(builtin_trait, auto_derive = "true")
pub trait Eq {
  fn eq(self, other: Self) -> bool
}

@builtin(builtin_trait, auto_derive = "false")
pub trait Ord: Eq {
  fn cmp(self, other: Self) -> Ordering
}

// --- scalars.jni 节选 ---
@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(8)")
pub struct i64 {
  pub const MIN: i64 = -9223372036854775807 - 1
  pub const MAX: i64 = 9223372036854775807
  pub const BITS: u32 = 64
}

impl i64 {
  @operator("+") pub fn add(self, rhs: i64) -> i64
  @operator("-") pub fn sub(self, rhs: i64) -> i64
  @operator("*") pub fn mul(self, rhs: i64) -> i64
  @operator("/") pub fn div(self, rhs: i64) -> i64
  @operator("%") pub fn rem(self, rhs: i64) -> i64
  @operator("&") pub fn bitand(self, rhs: i64) -> i64
  @operator("|") pub fn bitor(self, rhs: i64) -> i64
  @operator("^") pub fn bitxor(self, rhs: i64) -> i64
  @operator("<<") pub fn shl<S: Int>(self, rhs: S) -> i64
  @operator(">>") pub fn shr<S: Int>(self, rhs: S) -> i64
  @operator("-") pub fn neg(self) -> i64
  @operator("~") pub fn bitnot(self) -> i64
  pub fn to_string(self) -> String
  // ...其余 wrapping_* / saturating_* / checked_* / 端序方法同现行...
}

impl Eq for i64 { pub fn eq(self, other: i64) -> bool }
impl Ord for i64 { pub fn cmp(self, other: i64) -> Ordering }
impl Hash for i64 { pub fn hash(self) -> u64 }
impl Default for i64 { pub fn default() -> i64 }
impl Clone for i64 { pub fn clone(self) -> i64 }

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(8)", ieee_cmp = "true")
pub struct f64 {
  // ...8 个常量同现行...
}

impl f64 {
  @operator("+") pub fn add(self, rhs: f64) -> f64
  @operator("-") pub fn sub(self, rhs: f64) -> f64
  @operator("*") pub fn mul(self, rhs: f64) -> f64
  @operator("/") pub fn div(self, rhs: f64) -> f64
  @operator("%") pub fn rem(self, rhs: f64) -> f64
  @operator("-") pub fn neg(self) -> f64
  // ...其余方法同现行...
}

impl Default for f64 { pub fn default() -> f64 }
impl Clone for f64 { pub fn clone(self) -> f64 }

// 切片视图哨兵类
@builtin(type_ctor, syntax = "[]T", ownership = "View", layout = "fields")
struct Slice<T> {
  data: ptr<T>,
  len_and_tag: usize,
}

impl<T> Slice<T> {
  @builtin(builtin_op, op = "index_place")
  pub fn index(self, i: isize) -> T
  @builtin(builtin_op, op = "slice_range", ret_view = "selfIn")
  pub fn slice_range<R: Range<isize> | RangeInclusive<isize>>(self, r: R) -> []T
  // ...len / is_empty / slice / get / get_opt / to_string / iterate / enumerate...
}

impl<T: Eq> Eq for Slice<T> { pub fn eq(self, other: []T) -> bool }
impl<T: Eq + Ord> Ord for Slice<T> { pub fn cmp(self, other: []T) -> Ordering }
impl<T: Eq + Hash> Hash for Slice<T> { pub fn hash(self) -> u64 }
impl<T> Default for Slice<T> { pub fn default() -> []T }
impl<T> Clone for Slice<T> { pub fn clone(self) -> []T }

// Range<T> 固有 impl 按真实约束拆分
impl<T: Ord> Range<T> {
  pub fn is_empty(self) -> bool
  pub fn contains(self, item: T) -> bool
}

impl<T: Int> Range<T> {
  pub iter fn iterate(self) -> T
}

impl<T: Eq> Eq for Range<T> { pub fn eq(self, other: Range<T>) -> bool }
impl<T: Eq + Hash> Hash for Range<T> { pub fn hash(self) -> u64 }
impl<T: Clone> Clone for Range<T> { pub fn clone(self) -> Range<T> }
```

> **方法名说明**：`impl i64` 内的 `@operator("+") pub fn add(...)` 等算符绑定方法，是否同时作为普通具名方法对外暴露（如允许 `x.add(y)`）还是仅绑定运算符语法（不污染值成员命名空间）？推荐在 `@operator` 方法上搭配 `@builtin(builtin_op, op = "operator_only")` 或约定 `ownerPkg === "<builtin>"` 的 `@operator` 函数不注册为普通点号方法（`i64` 已有 `wrapping_add` / `checked_add` / `saturating_add`，避免 `x.add(y)` 与显式变体混淆；见 §9 裁定项 `#3`）。而 `Eq.eq`、`Ord.cmp`、`Hash.hash`、`Default.default`、`Clone.clone` 是正式 Trait 方法，天然支持 `a.eq(b)`、`a.cmp(b)`、`a.hash()`、`T.default()`、`a.clone()` 调用。

### 3.4 纸面推演：L0 安全公理不变性

1. **所有权与析构（A1、A2、A13）**：
   - `Default.default()` 为无参构造返回新拥有值；
   - `Clone.clone(self)` 接收者为默认只读借用 `self`（调用期冻结源，不消费源），返回全新拥有值（对 `TrivialCopy` 按位复制，对 `String` 递增原子引用计数 `rc++` 遵守 A16，对 `Vec<T>` 分配新缓冲区并对 `[0..len)` 逐元素递归调 `clone()`，中途故障按构造事务逆序析构已克隆前缀，无泄漏无双释）；
   - `index_place` / `index_mut_place` 仅在类型检查阶段替代原手写 `builtinIndexable` / `builtinIndexAssignable` 白名单，位置形成、借用冻结与 `core/01 §2` 元素所有权三分流（`UniqueMove` 元素禁按值拷出 `E0211`/`E0214`）在 `ownership_checker` 与 `borrow_cfg` 中**原封不动**。
2. **视图来源与逃逸（A4、A5、A6）**：
   - `Slice<T>`、`Array<T, N>`、`Vec<T>`、`String`、`str` 的 `slice_range` 均显式标明 `ret_view = "selfIn"`（视图再切片传递原来源令牌）或 `ret_view = "selfPlace"`（拥有容器切片借用容器自身位置），与 `core/03` 现行区间下标溯源规则 100% 同构；`literal` 的 `slice_range` 无 `ret_view`（静态池 `Origin = ∅`）。
3. **默认拒绝（A15）**：
   - 移除 `decl_check.ts` 散落放行分支后，凡未在 `BUILTIN_AST_MODULES` 或用户 `impl` 中声明 `@operator(op)` 的类型，使用二元或一元算符一律静态报 `E0339`，关闭 `t11`、`t12`、`t19`、`t20` 四处类型洞。

---

## 4. 工具链与编译器架构：预解析 TS AST 单一真值源

### 4.1 生成管线设计（`jenny builtin-sync` / `builtin-check`）

```mermaid
flowchart LR
    SRC["唯一维护入口（见裁定项 #1）<br/>方案 1A：library/builtin/*.jni<br/>（含 domains.jni）"] --> SYNC["jenny builtin-sync<br/>1. rd_parser(allowBuiltinAttr: true)<br/>2. 封闭 @builtin Schema 校验<br/>3. 完整性与 drops(...) 校验"]
    SYNC --> AST_GEN["compiler/src/sema/builtins_ast.gen.ts<br/>预解析只读 ModuleFile[] AST<br/>（剥离逐节点 span，0 运行期解析）"]
    SYNC --> META_GEN["compiler/src/sema/builtins.gen.ts<br/>精简派生元数据表<br/>（错误码键值、布局/所有权速查）"]
    SYNC --> DOC_SYNC["docs/design/specs/next/10_builtins_registry.md<br/>自动同步四/六张汇总速查表"]
    AST_GEN --> CHECK["decl_check / ModulePaths<br/>只读 BASE_BUILTIN_INDEX 底座"]
```

- **真值源方向（§9 裁定项 `#1` 推荐 1A）**：
  - 将手改入口从“在 `next/10` 手搓数百行 12 列 Markdown 宽表”升级为**直接维护 `library/builtin/{marker,scalars,string,vec,slots,domains}.jni` 的 `jenny_decl` 代码块**；
  - 运行 `node src/jenny.ts builtin-sync` 时，工具用 `rd_parser.ts`（`allowBuiltinAttr: true`）解析全部 `.jni`，校验 `@builtin` 封闭 Schema、`drops(...)` 标注（以属性或契约子句承载）及 `FaultCode` 与 `next/08` 对账后，**自动生成**：
    1. **`compiler/src/sema/builtins_ast.gen.ts`**：预解析好的紧凑 `ModuleFile[]` AST 常量；
    2. **`compiler/src/sema/builtins.gen.ts`**：供 `predicates.ts`、`type_id.ts`、`jrt.ts` 直接索引的派生常量表；
    3. **`docs/design/specs/next/10_builtins_registry.md`**（及各 `.jni` 顶部说明表）：自动回填汇总表格。
  - `node src/jenny.ts builtin-check`（回归套件 `E26`）校验磁盘上的 `builtins_ast.gen.ts`、`builtins.gen.ts` 与 `next/10` 表格同 `.jni` 重新派生的结果字节级一致，零手工漂移。

### 4.2 预解析 AST 表示与压缩策略

直接在 TS 中展开 4,000 个带完整 `{ startLine, startCol, endLine, endCol, startOffset, endOffset, file }` 的 AST 字面量会产生大量重复样板。`builtins_ast.gen.ts` 采用两项无损精简：

1. **共享冻结虚位 `BUILTIN_SPAN`**：文件顶部只定义一个 `const S: SourceSpan = Object.freeze({ file: "<builtin>", startLine: 0, startCol: 0, endLine: 0, endCol: 0, startOffset: 0, endOffset: 0 })`，生成代码中所有节点的 `span` 字段统一写短引用 `S`（体积较完整 JSON 再降约 45%～55%，且 TS `tsc -p .` 类型检查 100% 匹配 `ModuleFile` 类型，无需 `any` 强转）；
2. **阶段标记保留**：`domains.jni`（`handle(own) T`、`handle T`、`borrow T`、`borrow(mut) T`、`HandleError`，已在 `S2.2-1` 放开；未来 `S2.3` `arena`、`S2.4` `gc` 按 `@builtin(..., stage = "vnext")` 区分门禁状态）一并预解析入库，门禁判断与声明签名同源。

### 4.3 `E31`（带类型 Core）与 `E37`（模块级状态守卫）不变式保护

这是预解析 AST 接入检查器时最关键的防坑要求：

1. **只作蓝图签名索引，绝不原地写脏节点（守 `E31` 与 `E16x` 交叉校验）**：
   - `decl_check.ts` 在检查被检源文件的值表达式时，会原地写入 `(expr as { ty?: TypeExpr }).ty = ...`，`stamp_package.ts` 会在类型节点上盖章。
   - `BUILTIN_AST_MODULES` 中的节点（含标量 `ConstDecl` 的初值表达式如 `-128`、`1.0 / 0.0`）**严禁送入 `checkRules` 语句体检查器原地改写**；构建基底索引时对全树执行 `Object.freeze`（开发期断言防误写），当需要将内建方法返回类型或常量类型代入用户表达式时，经 `substTypeParams` 构造带调用点 `span` 的新 `TypeExpr` 节点。
2. **纯常量导出，零模块级可变容器（守 `E37` `state_guard.ts`）**：
   - `builtins_ast.gen.ts` 仅导出 `export const BUILTIN_AST_MODULES: readonly BuiltinAstEntry[] = [...]` 纯字面量常量；
   - 若在 `sema/builtin_index.ts` 中预构建派生查找结构，要么在模块顶层以纯不可变结构初始化（不产生运行期被写的 `Map`/`Set` 或按 `state_scan.ts` 规则登记），确保进程内乱序交叉校验（`spec_corpus --cross-check`）结果恒定一致。

### 4.4 `decl_check.ts` 删减与收口清单

接入 `BUILTIN_AST_MODULES` 后，从 [`decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 删除或收口以下硬编码块：

1. **删除手拼伪 AST（第 548～590 行）**：删除 `mkRangeStruct`、`mkBuiltinTrait`、手造 `ordDecl` 与 `faultCodeDecl`，直接从预解析 `marker.jni` / `scalars.jni` 装入；
2. **收口 `satisfiesTrait`（第 2275～2438 行）**：
   - 构造器类型（`TypeSlice` → `Slice<T>`、`TypeArray` → `Array<T, N>`、`TypeNullable` → `Nullable<T>`、`TypeResult` → `Result<T, E>`、`TypeRef("heap")` → `HeapBox<T>`、`TypeRef("handle", ["own"])` → `OwnerHandle<T>`、`TypeRef("handle", [])` → `WeakHandle<T>`、`TypeRef("borrow")` → `BorrowGuard<T>`）统一映射到对应哨兵类型后，与具名内建类型一起走统一的 `traitImplFor` 实例匹配（`next/01` §1.5 `IT-2`）；
   - 仅用户名义 `struct` / `enum`（即 `ownerPkg !== "<builtin>"`）保留字段级 `Eq` / `Hash` 自动合成逻辑，内建类型不再靠 `if (n === "Vec" || n === "SlotBuf" || ...)` 黑名单排除；
   - 超特征传导：读 `TraitDecl.supertraits`（`Ord: Eq`），当类型形参有 `T: Ord` 约束时自动蕴含 `T: Eq`；
3. **收口一元与二元运算符检查（第 7560～7586、7644～7725、5906～5930 行）**：
   - 二元算术/位/移位算符：先对两侧标量执行 `core/01 §1.1` 对称无损拓宽求公共类型，再统一查询目标类型的 `@operator(op)` 提供者（含 `<S: Int>` 泛型移位形参匹配）；任何无对应 `@operator(op)` 的类型（包括 `Vec`、`String` 的 `-`、`char`、`bool` 的 `+`、`SlotBuf`、`Ordering`）一律报 `E0339`；
   - 比较算符 `==` / `!=` / `<` / `<=` / `>` / `>=`：统一判 `satisfiesTrait(T, "Eq" | "Ord")`，唯一例外改为读取标量声明上的 `ieee_cmp === "true"`（替代硬编码 `FLOATS.has(tname)`）；
   - 类型集候选检查 `candidateSupportsUnaryOp` / `candidateSupportsBinaryOp` 复用同一套查询，删除重复的 `INT_RANGES` / `FLOATS` 分支；
4. **收口下标与区间切片检查（第 5151～5180、8241～8278、8650～8690 行）**：
   - 删除硬编码的 `builtinIndexable` 与 `builtinIndexAssignable`；
   - 单点下标读查 `@builtin(builtin_op, op = "index_place")` 或用户 `@operator("[]")`，单点下标写查 `op = "index_mut_place"` 或用户 `@operator("[]=")`，区间下标查 `op = "slice_range"`。

---

## 5. 正反例验收表

下表中“现状”列全部为基线 `459480b6` 上的实测结果（探针编号对应 `docs/tests/2026-11-17_p31_builtin_probes/cases/`）；“落地后”列按 §9 推荐选项填写，均为目标值（待实测）。

| # | 用例要点 | 探针 | 现状（检查器 / `jrt` 实测） | 落地后（检查器 / `jrt`，目标值，待实测） |
| :-: | :--- | :---: | :--- | :--- |
| 1 | `i64` 作为 `<T: Default>` 实参 | `t01` | `E0515` / — | 接受 / `pass` |
| 2 | `i64` 作为 `<T: Clone>` 实参 | `t02` | `E0515` / — | 接受 / `pass` |
| 3 | `Vec<i64>` 作为 `<T: Clone>` 实参 | `t03` | `E0515` / — | 接受 / `pass` |
| 4 | 直接调 `i64.default()` 与 `(0).clone()` | `t04` | `E0339` / — | 接受 / 返回 `0` |
| 5 | 直接调 `v.clone()`（`v: Vec<i64>`，深拷贝独立缓冲区） | `t05` | `E0339` / — | 接受 / 返回新 `Vec`，改原 `v` 不影响副本，零泄漏 |
| 6 | `Vec<SlotBuf<i64>>`（元素不满足 `Clone`）传 `<T: Clone>` 或调 `.clone()` | — | `E0515`、`E0339` | `E0515`（条件 `impl<T: Clone> Clone for Vec<T>` 不满足） |
| 7 | `String.default()`、`str.default()`、`(i64?).default()`、`Vec<i64>.default()` | — | `E0339` | 接受 / 分别得 `""`、`""`、`null`、空 `Vec` |
| 8 | `<T: Ord>` 函数体内直接写 `a == b`（`Ord: Eq` 超特征蕴含） | `t06` | 接受 / `pass` | 接受 / `pass`（由 `pub trait Ord: Eq` 正式保证） |
| 9 | `Vec<i64> + Vec<i64>` | `t11` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 10 | `String - String` | `t12` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 11 | `String + String` | `t13` | 接受 / `pass` | 接受 / `pass` |
| 12 | `char + char`（具名绑定） | `t19` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 13 | `bool + bool`（具名绑定） | `t20` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 14 | `bool` 的 `&`、`\|`、`^` 位运算 | `t17` | 接受 / `pass` | 接受 / `pass` |
| 15 | 无符号 `-u`（`u: u64`） | `t18` | 拒绝 `E0339` / — | 拒绝 `E0339` / — |
| 16 | 移位 `x << s_u32` 与 `x << s_i64`（`<S: Int>`） | `t22` | 接受 / `pass` | 接受 / `pass`；`x << 1.5` 或 `x << true` 拒 `E0345` / `E0515` |
| 17 | `"abc".eq("abc")`（`literal.eq`）与 `a.eq(b)` / `a.cmp(b)` / `a.hash()`（`i64`） | `t14`, `t15` | 接受 / `pass` | 接受 / `pass`（统一走 `impl Eq / Ord / Hash`） |
| 18 | `f64 < f64` 表达式比较 vs `f64` 传 `<T: Ord>` vs `[2]f64 == [2]f64` | — | 接受 / `E0515` / `E0339` | 不变（由 `ieee_cmp = "true"` + 无 `impl Eq/Ord` 精确表达） |
| 19 | `SlotBuf` 下标读 `sb[0]` 与写 `sb[0] = 99` | `t08`, `t09` | 误报 `E0348`（能力缺口） | **拒绝 `E0339`**（未实现下标运算符） |
| 20 | `str` / `String` 单点下标 `s[0]` vs 区间切片 `s[0..2]` | `t10b` | `s[0]` **零诊断 / `pass`**（违背 `core/01 §3`） | 按裁定 `#5`：`s[0]` **拒绝 `E0339`**（提示用 `.slice` / `s[i..j]` / `.iterate()`），`s[0..2]` 接受 |
| 21 | `Vec<Vec<i64>>` 的 `outer[0].len()`（`UniqueMove` 元素位置投影）与 `outer[0..1]` | `t16` | 接受 / `pass` | 接受 / `pass`（`index_place` + `slice_range`） |
| 22 | `SlotPut.Placed(0) == SlotPut.Placed(0)` | `t07` | 拒绝 `E0339` | 按裁定 `#6`：接受 / `pass`（条件 `impl<T: Eq> Eq for SlotPut<T>`） |
| 23 | `for ch in 'a'..'c'`（`Range<char>`，`char: Ord` 但非 `Int`） | `t21` | 拒绝 `E0515` | 拒绝 `E0515`（且 `scalars.jni` 中 `iterate` 准确归入 `impl<T: Int>`） |
| 24 | 用户在源码手写 `@builtin(builtin_op, ...)` | — | `E0112` | `E0112`（仅 `ownerPkg === "<builtin>"` 允许） |

---

## 6. 落地触点清单

按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 3 步顺序：

| # | 类别 | 文件 / 触点 | 改动内容 |
| :-: | :--- | :--- | :--- |
| 1 | 属性真值源 | [`docs/design/specs/next/09_attributes_registry.md`](../next/09_attributes_registry.md) | 更新 `@builtin` 参数说明（纳入 `StructDecl` 的 `ieee_cmp` 与 `FnDecl` 的 `builtin_op`），跑 `attr-sync` / `attr-check`（`E3`） |
| 2 | 内建蓝图与登记卷 | `library/builtin/{marker,scalars,string,vec,slots,domains}.jni`、[`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md) | 补全全部内建 Trait `impl`、`Ord: Eq`、`@operator`、`@builtin(builtin_op)`、`ieee_cmp = "true"`、拆分 `Range.iterate` 的 `impl<T: Int>`；更新 `next/10` 管线说明与自动汇总表 |
| 3 | 关联规范卷 | [`next/01`](../next/01_traits_and_generics.md) §1.2、[`core/01`](../core/01_types.md) §1.3 / §2 / §3 | 注明内建类型 Trait 实现与内建运算符均以 `library/builtin/*.jni` 与 `next/10` 为唯一真值源 |
| 4 | 解析器 Schema | [`compiler/src/frontend/rd_parser.ts`](../../../../compiler/src/frontend/rd_parser.ts) | `validateBuiltinAttrSchema` 纳入 `ieee_cmp: "true" \| "false"`、`kind = "builtin_op"`（`op: "index_place" \| "index_mut_place" \| "slice_range" \| "operator_only"`）与可选 `stage: "mvp" \| "vnext"` |
| 5 | 预解析生成器 | [`compiler/src/sema/builtin_sync.ts`](../../../../compiler/src/sema/builtin_sync.ts)、新增 `compiler/src/sema/builtins_ast.gen.ts`、`compiler/src/sema/builtins.gen.ts` | `builtin-sync` 解析 `.jni` 输出共享 `BUILTIN_SPAN` 的只读 `BUILTIN_AST_MODULES` TS 代码与派生表；`builtin-check`（`E26`）校验三方字节级一致与完整性 |
| 6 | 检查器收口 | [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts)（及新建只读底座 `sema/builtin_index.ts`） | 装载只读 `BASE_BUILTIN_INDEX`，删除手拼伪 AST 与 6 处散落硬编码白名单，统一 `satisfiesTrait`、一元/二元算符、比较 `ieee_cmp`、下标与区间切片判定；确保 `E31` / `E37` 零写脏、零未登记可变状态 |
| 7 | 后端与运行时 | [`compiler/src/backend/js/gen.ts`](../../../../compiler/src/backend/js/gen.ts)、[`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts) | 补齐标量、`String`/`str`/`literal`、`T?`、`[N]T`、`Vec<T>`、`Range<T>`、`SlotPut<T>` 等内建类型的 `Default.default()` 与 `Clone.clone()` 生成与 `jrt` 执行语义 |
| 8 | 测试与语料 | `compiler/tests/spec_corpus/{E0339,E0515}/`、`compiler/tests/builtins/run_tests.ts`、`compiler/tests/runtime/exec_tests.ts`、[`regression_catalog.md`](../tests/regression_catalog.md) | §5 正反例全部入库（含 `Vec.clone` 深拷贝隔离性断言、4 处非法二元算符拒绝反例、`SlotBuf`/`str` 下标反例），更新 `E9`、`E16`、`E20`、`E26` 基线并跑 `regress --catalog` |

---

## 7. 实施拆分与排期衔接

为降低单次改动半径、遵循“连环补丁要停”与小步可验纪律，建议拆为 **3 个原子子切片**（或将第 0 步紧急健全性修复先行独立派单，见裁定项 `#8`）：

1. **前置独立小修复（可选先行，见裁定项 `#8`）**：
   - 针对 §1.2 实测检出的 4 处现行 `illtyped` 类型健全性漏洞（`Vec + Vec`、`String - String`、`char + char`、`bool + bool`），可登记台账后先行用 10 行守卫堵上，不等待本提案排期。
2. **切片 `P31-1`（蓝图补全 + `builtins_ast.gen.ts` 预解析管线 + 只读底座测试）**：
   - 完成触点 1、2、4、5：补全 `.jni` 的全部 Trait 与运算符声明，升级 `builtin-sync` / `builtin-check` 生成 `builtins_ast.gen.ts` 并冻结 `BASE_BUILTIN_INDEX`，单测验证 AST 节点、方法/Trait/算符查询表与 `E37` 状态守卫全绿（此步不切 `decl_check` 主路径，零行为风险）。
3. **切片 `P31-2`（`decl_check` 切换统一底座 + `Default`/`Clone` 运行期闭环 + 语料）**：
   - 完成触点 3、6、7、8：切换 `decl_check.ts` 到 `BASE_BUILTIN_INDEX`，删除手拼伪 AST 与 6 处散落硬编码，补齐 `gen.ts` / `jrt.ts` 的 `Default` / `Clone` 执行，跑 `impact_scan.ts` 对全仓语料、`library/`、`benchmarks/` 逐条核对差异并补齐正反例。
   - **与 `P-27` / `P-28` / `P-29` 的顺序**：建议排在 `P-27`、`P-28` 之后；与 `P-29`（`Tuple<...T>`）互不阻塞（谁后落地谁把 `Tuple<...T>` 的 5 个 `impl` 块并入 `scalars.jni`）。

---

## 8. 回测反查

按 [`regression_catalog.md`](../tests/regression_catalog.md) §2 反查：

| 改动位置 | 清单 §2 对应行 | 关联公理 | 必跑套件与重点核查项 |
| :--- | :--- | :--- | :--- |
| `next/10`、`library/builtin/*.jni`、`builtins_ast.gen.ts` | `next/10（内建登记）` | A1、A4、A12 | E9、E16、E25、E26（`builtin-check` 三方一致） |
| `next/09`（`@builtin` Schema） | `next/09（属性登记）` | — | E3（`attr-check`） |
| `next/01` §1.2（Trait 与算符收口） | `next/01 §1.4、§2.1、§4.1、§4.3` | A4、A12、A14 | E14、E16（`E0339` / `E0515`）、E25、E28、E29 |
| `core/01` §1.3 / §2 / §3（下标与区间切片） | `core/01 §1.4`、`core/01 §2` | A4、A8 | E9、E14、E16（`E0345`）、E27（切片 `ret_view` 逃逸矩阵）、E28 |
| `Default` / `Clone` 运行期生成与 `jrt` | `core/02 §2.2、§3.2`、`core/00` A16 | A1、A2、A13、A16 | E18、E20、E21、E23（`ref_exec` 健全性 0/0）、E24（`fuzz`） |
| 编译器模块级常量与类型覆盖 | — | — | E19（`tsc`）、E31（`typed_core_tests` 不写脏预解析 AST）、E34（`skip_gate` 0 capability）、E36（`ty_audit --gate`）、E37（`state_guard`）、E38（耗时守卫） |

---

## 9. 待用户裁定项（一次列完）

| # | 事项 | 候选选项 | 推荐选项与理由 |
| :-: | :--- | :--- | :--- |
| **1** | **手改真值源入口方向** | **1A**：以 `library/builtin/*.jni` 的形式化代码为唯一手改真值源，`builtin-sync` 解析 `.jni` 生成 `builtins_ast.gen.ts`、`builtins.gen.ts` 并自动同步 `next/10` 汇总表；<br>**1B**：维持手改 `next/10` Markdown 表格（新增表 5 Trait 实现表、表 6 运算符表），`builtin-sync` 生成 `.jni` 再预解析为 `builtins_ast.gen.ts` | **推荐 `1A`**。加入 60+ 个条件 `impl` 块与 100+ 条算符签名后，`next/10` 若继续手维护宽表会膨胀至 800+ 行且难以阅读泛型约束；直接写合法的 `.jni` 代码最直观，`next/10` 汇总表由工具自动同步同样满足单一真值源零漂移。 |
| **2** | **预解析 AST 的落盘形态** | **2A**：生成独立文件 `compiler/src/sema/builtins_ast.gen.ts`（共享冻结 `BUILTIN_SPAN`，纯 TS 类型化 `ModuleFile[]` 常量），`builtins.gen.ts` 仅保留轻量派生速查表；<br>**2B**：合并塞入同一个 `builtins.gen.ts` | **推荐 `2A`**。职责清晰：`predicates.ts` / `jrt.ts` 只按需引轻量 `builtins.gen.ts`，`decl_check` 引 `builtins_ast.gen.ts`，避免无关模块加载整棵语法树。 |
| **3** | **内建 `@operator("+")` 等算符绑定函数的普通方法名可见性** | **3A**：内建 `@operator` 函数仅注册运算符绑定，**不**作为普通点号方法（如 `i64.add`）对外暴露（`Eq.eq`、`Ord.cmp`、`Hash.hash`、`Default.default`、`Clone.clone` 属正式 Trait 方法，照常可点号调用）；<br>**3B**：同时暴露 `x.add(y)` / `x.sub(y)` 等点号方法 | **推荐 `3A`**。标量已有显式语义的 `wrapping_add` / `saturating_add` / `checked_add`，若再暴露会故障溢出的 `x.add(y)` 容易让 AI 混淆它与 `wrapping_add` 的溢出语义，且这批名字此前从未在规范中作为公开方法承诺。 |
| **4** | **`Send` 与 `Sync` 是否同步在 `.jni` 写出 `impl` 块** | **4A**：不在 `.jni` 重复写 `impl Send` / `impl Sync`，保持 `next/02` §5.1 判定表与 `predicates.ts` 单一职责（`.jni` 只写值级契约 `Eq`/`Ord`/`Hash`/`Default`/`Clone`）；<br>**4B**：在 `.jni` 中一并写出全部 `impl Send` / `impl Sync` | **推荐 `4A`**。`Send` / `Sync` 与存储域/并发模型深度耦合（如 `P-21` Arena 跨线程迁移、`shared(atomic)` 内层限制 `D95`），集中在 `predicates.ts` 封闭表维护更不易分裂；若后续阶段 3 需要再评估。 |
| **5** | **字符串单点下标 `s[i]`（现状探针 `t10b`）的处置** | **5A**：按现行规范 [`core/01` §3](../core/01_types.md#L163)（“不提供字符下标方法”）收紧——`String` / `str` / `literal` 在 `.jni` 只声明 `slice_range`（`s[a..b] -> str`），单点 `s[i]` 静态报 `E0339` 并提示用 `s[i..j]`、`.slice(...)` 或 `for ch in s`（实施前先跑 `impact_scan` 核查现有语料/基准）；<br>**5B**：修改 `core/01` §3 追认 `s[i] -> char` 合法 | **推荐 `5A`**。UTF-8 变长编码下按码点下标是 $O(N)$ 操作，按字节下标又不能返回 `char`，`core/01` §3 禁止字符下标的设计理由充分；现状能过纯粹是 `builtinIndexable` 硬编码误放。 |
| **6** | **`SlotPut<T>` 是否支持条件 `Eq` / `Hash` / `Clone`（探针 `t07`）** | **6A**：支持——在 `slots.jni` 写出 `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T: Clone> Clone`（与 `Range<T>` 及普通无钩子 `enum` 规则一致）；<br>**6B**：维持现状禁止 `SlotPut<T>` 判等 | **推荐 `6A`**。`SlotPut<T>` 只是 `Placed(isize) \| Full(T)` 返回值枚举（非持有缓冲区的容器 `SlotBuf<T>`），当 `T: Eq`（如 `SlotPut<i64>`）时允许判等完全符合直觉与 `next/01` §1.2 枚举规则。 |
| **7** | **`heap T`（`HeapBox<T>`）是否提供条件 `Clone`** | **7A**：提供 `impl<T: Clone> Clone for HeapBox<T>`（深拷贝盒内值并分配新 `heap T`，对齐 `Vec<T>` 的条件深拷贝 `Clone`）；<br>**7B**：暂不提供（需写 `new heap (*p).clone()`） | **推荐 `7A`**。`next/01` §1.2 第 88 行已规定“`UniqueMove` 类型严禁隐式按位复制，须显式调用 `x.clone()` 执行深拷贝”，当外层 `struct` 含 `heap Node` 字段或 `Vec<heap Node>` 需要 `.clone()` 时，`HeapBox<T>` 条件满足 `Clone` 可自然闭合递归深拷贝。 |
| **8** | **§1.2 检出的 4 处现行 `illtyped` 健全性漏检（`Vec + Vec`、`String - String`、`char + char`、`bool + bool`）的修复时点** | **8A**：立即登记 R15 台账并作为独立小缺陷先行修复（不等待本提案排期）；<br>**8B**：随本提案落地切片一并修复 | **推荐 `8A`**（若本提案近期即落地也可取 `8B`）。这 4 处今天就能让 `jenny check` 放过运行期 `illtyped` 的错型程序，与本提案是否立项无关，先行修补可立即消除主线类型健全性缺口。 |

---

## 附录 A：测量方法与复现件

复现脚本、23 个探针源码与完整输出存档于 [`docs/tests/2026-11-17_p31_builtin_probes/`](../../../tests/2026-11-17_p31_builtin_probes/README.md)：

- `cases/t01_*.jn`～`t22_*.jn`（共 23 个探针文件）：逐项对应 §1.2 与 §5 各行；
- `run_probes.mjs`：跨平台 Node 实测脚本，对每个探针运行 `jenny check` 与 `jenny run --fn main`，并对 `library/builtin/{marker,scalars,string,vec,slots}.jni` 运行 `rd_parser`（`allowBuiltinAttr: true`）统计顶层声明数、AST 节点数、去 `span` JSON 字节数与单次解析耗时；
- `results_current.txt`：基线 `459480b6` 上的实测输出快照。

---

## 附录 B：独立评审意见

- **评审：** `claude-acceptance`，2026-11-17；评审基线 `a504baff`。
- **结论：须修订到 `v2`，现稿不能交用户拍板。** 方向成立：把内建类型的 Trait 和运算符写进蓝图，删掉 `decl_check` 里散落的白名单。§1.2 检出的缺陷全部属实。问题出在三处：
  - 覆盖矩阵里夹带了现行规范没有的新语义；
  - 裁定 1 实际是推翻已拍板的真值源方向，提案没有这样写；
  - `builtin_op` 声明的签名与真实语义不符。

  共 3 项 Major、6 项 Minor。

### B.1 复测与核对

- **探针：** 在评审基线上重跑 `run_probes.mjs`，23 个探针的诊断码和 `jrt` 结果与 `results_current.txt` 一致。AST 规模也一致：80 个顶层声明、2,734 个节点、190,657 B。单次解析耗时本线复测为 57.46 ms，提案写 17.7～33.2 ms，属于机器差异。
- **代码行号：** `decl_check.ts` 第 548、590、2298、2319、7693、8259、8676 行与提案描述相符。
- **蓝图：** `marker.jni` 第 97 行 `pub trait Ord` 确实没写 `: Eq`；`scalars.jni` 中 `iterate` 确实在 `impl<T: Ord> Range<T>` 里。
- **文法：** `R: Range<isize> | RangeInclusive<isize>` 有文法依据（next/00 第 623、625 行 `TypeUnionBound`）。
- **引用的台账和状态：** P-14、P-15、P-17 的状态，以及 D73、D142、D144、D149、D150、D168，引用无误。
- **台账登记：** §1.2 的 4 处健全性漏检此前不在台账里，本线已登记为 **`D169`**。修复时点按裁定项 8，由用户定。

### B.2 Major

**M1　§3.2 覆盖矩阵夹带现行规范没有的新语义，提案却把它表述为“显式化 / 对齐规范”。**

对照 next/01 §1.2 第 66～88 行（`Default` / `Clone` 清单在第 86～87 行），下列条目没有现行依据：

| 条目 | 现行规范的情况 |
| :--- | :--- |
| `impl<T> Default for Slice<T>`（空切片） | `Default` 清单只列整数、浮点、`bool`、`char`、字符串族、`T?`、`[N]T`、元组、`Vec<T>`，不含 `[]T` |
| `impl<T> Clone for Slice<T>`（复制描述符） | `Clone` 清单只列 `TrivialCopy`、`SharedValue`、`Vec`、`T?`、`T ! E`、`[N]T`、元组；`[]T` 是 `View`，不在其中 |
| `impl<T> Default for WeakHandle<T>`（`null`）、`impl<T> Clone for WeakHandle<T>` | 两份清单都没有弱柄 |
| `str` / `literal` 的 `Clone` | 清单只点名 `String`（`SharedValue`） |
| `Range<T>` 的 `Clone` | 清单没有 |

裁定项 6（`SlotPut`）和 7（`heap T` 的 `Clone`）已经列为待裁定，其余条目没有列。“拍板前不改现行规范”（`AGENTS.md` 铁律 3）要求新语义逐条进入裁定。

**要求：**
- 矩阵每个 `impl` 加一列“现行依据”，写到规范行号；
- 没有依据的条目，移入 §9 作为新裁定项，或者从矩阵中删除。

**M2　裁定项 1 的 1A 推翻了已拍板并合入的真值源方向，提案没有这样写，也没有列出连带改动。**
- next/10 卷首规定本卷是“第四真值源”，`builtin-sync` 从本卷“双路生成” `.jni` 与 `builtins.gen.ts`（P-14 `v5` / S1.4c-1，P-17 `v9`，均已拍板并合入）。1A 把方向倒过来：手改 `.jni`，由它生成 next/10。
- 提案只写了“升级”，没有写明推翻的是哪项裁定，也没有列出连带改动：
  - next/10 卷首四条与表 Schema（`状态` / `实施阶段` 列）怎么改；
  - 阶段过滤改由 `@builtin(..., stage = ...)` 承载。这个新键只出现在 §6 触点第 4 条，§3 没有讨论；
  - `drops(...)` 写成“以属性或契约子句承载”，没有定下来；
  - next/10 散文部分（规则说明、`FaultCode` 对账）谁维护；
  - `spec_change_sop` 里内建登记的步骤怎么改。

**要求：**
- 写成“建议推翻 P-14 / P-17 的真值源方向”；
- 列出上述连带改动；
- 把 `stage` 键和 `drops` 的承载形式写进 §3。

**M3　`builtin_op` 声明的签名与真实语义不符，与本案“读 `.jni` 即可查清能力”的目标冲突。**
- `Slice<T>.index(self, i: isize) -> T` 写的是按值返回 `T`。按 core/01 §2（第 135 行），`UniqueMove` 元素经下标得到的是借用绑定（宿主为容器），**禁止按值取出**。§3.4 第 1 条也承认，三分流仍由 `ownership_checker` 处理，与声明无关。
- 同样没有声明的还有：
  - 下标越界的 `INDEX_OUT_OF_BOUNDS`（core/01 第 126 行）；
  - `str` 区间切片落在非字符边界时的故障。

  读蓝图的人和编码 AI 会按 `-> T` 理解。

**要求：**
- 二选一：
  - 在 `builtin_op` 上用 `ret_view` 一类的键把三分流和故障写出来；
  - 在蓝图注释和 next/10 中写明“`builtin_op` 签名只是名义签名，语义以 core/01 §2 为准”，并删去 §2 中“一站式查清”的说法。
- 写明所选方案对 `builtin-check` 的完整性校验意味着什么。

### B.3 Minor

1. **引文范围比原文宽，裁定项 5 少了一个选项。** core/01 第 163 行原文是“不提供‘ASCII 时 $O(1)$、否则静默 $O(N)$’的字符下标方法”，禁的是这一种。提案引成“不提供字符下标方法”。
   - 原文并不排除按字节下标 `s[i] -> u8`（$O(1)$）。裁定项 5 应补选项 5C“按字节下标返回 `u8`”。
   - 现状检查器把 `s[i]` 判为 `char`（`t10`：`char` 不能进入 `u8` 位置）。
   - 5A 自己要求的 `impact_scan` 还没跑，请补上数字。
2. **§1.3 的“0 磁盘 I/O、0 解析耗时”与一个不存在的基线比较。** 现行 `jenny check` 根本不解析 `.jni`。真正的替代方案是启动时解析 `.jni`（实测 18～57 ms），代价是每次检查多出这段时间。预生成的代价是：
   - 仓库里多一个约 190 KB、补全后估计 270～300 KB 的生成文件；
   - 每次改蓝图都产生大段 diff。

   裁定项 2 请补选项 2C“启动时解析”，用 E38 耗时守卫的实测结果来取舍。
3. **§5 的“现状”列宣称全部实测，但第 6、7、18、24 行没有探针。** 请补探针，或改标“推导”（铁律 7）。
4. **`@operator("<<") pub fn shl<S: Int>(...)` 是带类型参数的算符方法。** next/01 §1.2 第 3 条规定了用户 `@operator` 的签名良构规则，但没说算符方法能不能带类型参数。请写明这是内建专属，还是用户层同样放开。
5. **`impl<T: Eq + Ord> Ord for Slice<T>`：** 有了 `Ord: Eq` 之后，`T: Ord` 就够了。全表请统一写法。
6. **vnext 的行没有列。** `gc T`、`arena` 族、`shared(mode) T` 等 vnext 行没有列出。2026-11-17 用户定的指针 `==` 总则（P-07 附录 B.6）要求：
   - `gc T` 和带品牌 `arena` 族满足 `Eq` + `Hash`；
   - 无品牌 `arena` 族只满足 `Eq`。

   而 next/01 第 77 行现在还把 `gc T` 列在“严禁自动合成 `Eq`”里。请写明这几行等 P-28、P-07 §3.3 合入后补，并在 §7 的顺序里注明这一点。

### B.4 对 §9 待裁定项的意见

- **裁定项 8：** 同意 8A。漏洞已登记 `D169`，可以独立先修，与本案是否立项无关。
- **裁定项 3、4、6：** 推荐项合理。
- **裁定项 1、2、5：** 按 M2、B.3 第 1、2 条补齐选项后再给意见。
- **裁定项 7：** 依赖 M1 的“现行依据”列。

---

## 附录 C：拍板结论

（待用户拍板后填写。）
