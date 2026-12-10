# 内建类型禁止外部固有 `impl` 现状评估与方案论证单（`BIxx`）

> **定位：** 记录并论证“内建类型禁止外部包编写固有 `impl`（`E0513` / `E0105`）”对标准库（`library/std/`）接口形态、AI 首稿命中率及用户调用人体工学的影响面与候选解决方案（编号前缀 `BIxx`），由 [`tools/preflight.ts`](../../tools/preflight.ts) 第 7 项自动守卫。
> **当前成熟度：** **已拍板（2026-12-02 用户随 [`P-36` 附录 D](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md#附录-d用户拍板结论2026-12-02) `P36-Q3` 裁定选方案 C：9 个最高频零分配字符串/字符方法下沉 `library/builtin/` 免 `import` 即用 + 其余走 `std` 扩展 Trait + 保留同名模块自由函数双轨；随 `Builtin-Prep-2`/`3` 与 `std` Wave 1A 分步落地）**。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**BI1**](#bi1) | 内建类型禁止外部固有 `impl` 对标准库点调用的影响评估与绕过/演进方案定案 | `std` 架构设计 | 规范（`next/01`、`surface/03`）+ `library/builtin` + `library/std` | 🔴 Major | **已拍板（方案 C）** | `Builtin-Prep-2/3` & `Wave 1A` |

---

## 1. 背景与规则设计初衷

在 Jenny 现行规范 [`01_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md) §1.1（包级孤儿规则与内建属主）与 [`10_builtins_registry.md`](../design/specs/reference/17_builtins_registry.md) 中，所有语言内建类型的属主统一归于虚拟内核包 `ownerPkg = "<builtin>"`，禁止任何外部包（含 `library/std` 与第三方用户包）为内建类型编写无 Trait 的固有实现（`impl BuiltinType { ... }`）。

该禁令承载三项核心工程价值：
1. **全局方法唯一性（Coherence，防菱形冲突）**：若放开任意包对 `String` 或 `Vec<T>` 写固有 `impl`，一旦依赖图中的包 `pkg_a` 与包 `pkg_b` 同时定义了 `impl String { pub fn trim(self) -> str }`，下游工程合入两包时 `s.trim()` 将产生不可消解的二义性爆炸；
2. **编译器内核与标准库解耦**：编译器语义检查器仅依赖 `library/builtin/*.jni` 生成静态索引（`builtin-sync`），无需加载庞大的 `library/std/` 源码即可独立完成核心类型检查与最小单文件编译；
3. **单一真值源可审计性**：内建类型的固有行为边界完全收敛在 `library/builtin/` 的 7 份真值文件中，避免方法定义散落在任意模块导致 AI 阅读代码时难以溯源。

---

## 2. 现行规范与编译器实现核实（基于代码实测）

对 [`compiler/src/verify/decl_check/decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts)、[`decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts)、[`impl_pat.ts`](../../compiler/src/verify/decl_check/impl_pat.ts) 与 [`member_access.ts`](../../compiler/src/verify/decl_check/member_access.ts) 的逐行核查表明，现行编译器的拦截边界与放行通道如下表所示：

| 代码写法 | 目标类型类别 | 现行编译器行为 | 代码位置与规范依据 |
| :--- | :--- | :--- | :--- |
| `impl String { ... }`<br>`impl<T> Vec<T> { ... }` | 内建名义类型（`String`、`Vec<T>`、`SlotBuf<T>`、`Range<T>`、`Ordering`、`AnyError` 等） | ❌ 语义期拦截，报 **`E0513_ORPHAN_IMPL`**（即使写在 `STD_PKG_ID = "std"` 内同样拦截） | [`decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts) L537–L541；`next/01` §1.1 |
| `impl str { ... }`<br>`impl i64 { ... }`<br>`impl<T> []T { ... }` | 原语关键字标量（`i8..u64`、`f32`/`f64`、`bool`、`char`、`str`）与切片构造器 `[]T` / `[N]T` | ❌ 解析期拦截，报 **`E0105_PARSE_ERROR`**（固有 `impl` 头语法只接受名义 `TypeName`） | `frontend/rd_parser.ts`；`next/01` §1.1 第 2 条 |
| `impl BuiltinTrait for BuiltinType` | 内建协议/标记特征 × 内建类型 | ❌ 语义期拦截，报 **`E0513_ORPHAN_IMPL`** | [`decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts) L544–L560 |
| **`impl LocalTrait for str`**<br>**`impl LocalTrait for String`**<br>**`impl<T: NonView> LocalTrait<T> for Vec<T>`**<br>**`impl LocalTrait for char`** | **本包定义的 `Trait` × 名义内建类型、标量与 `str`** | ✅ **现行显式写出方法体时已打通跨模块 `import` 点调用**（注：未覆写 Trait 默认方法存在 `P4b` 查找遗漏） | `next/01` §1.1 第 3 条；[`impl_pat.ts`](../../compiler/src/verify/decl_check/impl_pat.ts) L116–L132；[`decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts) L345–L355；[`member_access.ts`](../../compiler/src/verify/decl_check/member_access.ts) L170–L189、L250–L254 |
| **`impl<T> LocalTrait<T> for []T`**<br>**`impl<T, const N: isize> LocalTrait<T> for [N]T`** | **本包定义的 `Trait` × 切片/定长数组构造器（`TypeSlice` / `TypeArray`）** | ⚠️ **声明端已合法，但调用点分派尚未打通**（2026-12-02 红队评审探针 `R03b`/`R04b` 实测：`check` 报 `E0339`、`gen.ts`/`jrt.ts` 未接通，已登记 [`D341`](./compiler.md#d341) 纳入 `Builtin-Prep-3`） | [`decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts) L242；[`gen.ts`](../../compiler/src/backend/js/gen.ts) L372、L5138 |

> **关键核实结论（2026-12-02 红队复核修正）**：现行编译器只禁止“无 Trait 的外部固有 `impl`”，`next/01 §1.1` 语法与目标模式层已允许本包 `pub trait` 为全体内建类型编写扩展 `impl`。其中 `str`、`String`、`literal`、`Vec<T>` 与标量的显式扩展方法链路已通；`[]T` / `[N]T` 调用分派与 `BUILTIN_HOSTS` 默认方法查找（[`D341`](./compiler.md#d341)）只需在 `Builtin-Prep-3` 小幅补齐即可全族贯通（注意门面模块重导出时须写显式花括号 `pub import sub.{StrExt, ...}`）。

---

## 3. 影响面与真实需求分级评估

评估“是否需要为内建类型提供标准库点号方法（`x.foo()`）”，不能只看个人编码偏好，还必须结合 Jenny 的两条核心设计约束：
- **约束一（LLM 先验分布与首稿 `Pass@1`）**：在 Rust、TypeScript、Python、Kotlin、Swift 等主流语料中，字符串与序列操作（`line.trim().starts_with("#")`、`items.contains(x)`）以点号链式调用占绝对主导；
- **约束二（`String ↛ str` 与 `Vec<T> ↛ []T` 严禁隐式转换）**：按 [`01_types.md`](../design/specs/reference/02_type_system.md) §1.4，`String` 不会隐式退化为 `str`（须显式 `.as_str()`），`Vec<T>` 与 `[N]T` 也不会隐式退化为 `[]T`（须显式 `.as_slice()`）。

这两条约束叠加后，不同标准库领域的真实需求呈现出鲜明的两极分化：

### 3.1 高影响区（强刚需点号调用 `x.method()`）

| 涉及内建类型 | 典型高频操作 | 若无点号方法（仅靠模块自由函数）引发的双重痛点 |
| :--- | :--- | :--- |
| **字符串族**<br>`str` / `String` / `literal` | `trim` / `trim_start` / `trim_end`、`starts_with`、`ends_with`、`contains`、`find` / `rfind`、`split` / `split_once`、`lines`、`replace`、`to_ascii_lowercase` | 1. **首稿必撞 `E0339`**：AI 极易写出 `s.trim()`；<br>2. **`.as_str()` 样板传染**：若自由函数签名为 `str.trim(s: str) -> str`，手头持有 `val line: String` 的调用方写 `str.trim(line)` 会直接触发 **`E0345_TYPE_MISMATCH`**，被迫处处写成 `str.trim(line.as_str())`，链式调用更退化为 `str.starts_with(str.trim(line.as_str()), "#")`！ |
| **切片与序列容器**<br>`[]T` / `Vec<T>` / `[N]T` | `contains`、`binary_search`、`reverse`、`sort` / `sort_by`、`is_sorted`、`first` / `last` | 1. 自由函数 `slice.contains(s: []T, x: T)` 无法直接接收 `Vec<T>` 或 `[N]T`，调用方被迫写 `slice.contains(v.as_slice(), x)`；<br>2. 原地修改函数 `slice.sort(mut s: []T)` 在调用点更需要先借出可写切片变量再传 `mut`（见 [`builtin_gaps.md`](./builtin_gaps.md) `#bg1`），不如 `v.sort()` 直观。 |
| **字符标量**<br>`char` | `is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`、`is_ascii_hexdigit`、`to_digit` | 词法扫描与解析器高频逐字符判定，`ch.is_ascii_digit()` 远比 `char_mod.is_ascii_digit(ch)` 紧凑且贴合所有主流语言习惯。 |

### 3.2 零影响区（天然适合模块自由函数或包内自产类型固有 `impl`）

以下领域**完全没有**在内建类型上挂固有方法的需求，维持模块函数或自产类型 `impl` 反而是最优解：
1. **对称多参纯函数**：`cmp.min(a, b)`、`cmp.max(a, b)`、`cmp.clamp(v, lo, hi)`、`math.atan2(y, x)`、`math.hypot(x, y)`——双操作数地位对称，写成 `cmp.min(a, b)` 比 `a.min(b)` 语义更清晰；
2. **显式所有权/内存槽位操作**：`mem.swap(mut a, mut b)`、`mem.replace(mut dst, own src)`、`mem.take(mut dst)`——前缀函数调用能一眼凸显两个位置的 `mut`/`own` 契约；
3. **编解码与系统 I/O 模块**：`hex.encode(bytes)`、`base64.decode(s)`、`path.join(a, b)`、`fs.read_to_string(path)`、`env.var(key)`；
4. **`std` 自产名义类型**：`HashMap<K, V>`、`HashSet<T>`、`RingDeque<T>`、`BinaryHeap<T>`、`StringBuilder`、`Duration`、`Instant` 等均定义在 `std` 包内部，在 `std` 内直接写固有 `impl HashMap<K, V> { ... }` 本来就 100% 合法，不受 `E0513` 任何影响。

---

## 4. 候选解决方案全维对比与论证

针对 §3.1 高影响区的点号调用需求，梳理出 **4 套候选主方案**（及 1 项通用诊断配套）：

### 4.1 方案 A：纯模块自由函数 + 管道算符 `|>`（零点号扩展）

- **做法**：内建类型只保留最小底层原语（`len`、`as_bytes`、`slice` 等），`std.str` / `std.slice` 全部设计为模块自由函数；多步串联引导成员导入后使用 Jenny 现成的占位符管道算符 `|>`（注：现行解析器管道右侧要求成员导入后的裸函数调用 `|> trim(_)`，写限定名 `|> str.trim(_)` 报 `E0105`）：
  ```jenny
  import std.str.{trim, starts_with}

  fn is_comment_line(line: String) -> bool {
    return line.as_str() |> trim(_) |> starts_with(_, "#")
  }
  ```
- **优势**：编译器与 `builtin` 零改动；函数来源 100% 显式，无任何隐式方法解析成本。
- **劣势**：
  1. 严重逆向对抗主流语言与大模型先验（`s.trim()` 首稿必报 `E0339`）；
  2. 无法消除 `String → str`、`Vec<T> → []T` 的 `.as_str()` / `.as_slice()` 手工拆包噪音。

### 4.2 方案 B：标准库扩展 Trait（Extension Trait + 默认方法复用）

- **做法**：完全利用现行 `next/01` §1.1 第 3 条已放行的孤儿规则正门，在对应 `std` 模块中声明公开扩展 Trait，并为内建族统一实现（通过 Trait 默认方法把逻辑收敛为单份纯 `.jn` 实现，零重复代码）：
  ```jenny
  // library/std/str/mod.jn（转发至同模块自由函数，只写一份核心算法）
  module std.str

  pub trait StrExt {
    fn as_view(self) -> str
    fn trim(self) -> str { return trim(self.as_view()) }
    fn starts_with(self, pat: str) -> bool { return starts_with(self.as_view(), pat) }
    fn find(self, pat: str) -> isize? { return find(self.as_view(), pat) }
  }

  impl StrExt for str     { pub fn as_view(self) -> str { return self } }
  impl StrExt for String  { pub fn as_view(self) -> str { return self.as_str() } }
  impl StrExt for literal { pub fn as_view(self) -> str { return self } }
  ```
  调用方只需写 `import std.str`，即可对 `str`、`String`、`literal` 直接调用 `s.trim()`、`s.starts_with("#")`！同理 `std.slice` 可定义 `SliceExt<T>` 同时覆盖 `[]T`、`Vec<T>`、`[N]T`。
- **优势**：
  1. **零改语法、严格遵守包级孤儿规则**（第三方包也可定义自己的扩展 Trait，若两包扩展方法重名，按导入作用域显式消解，绝不破坏全局一致性；编译器仅需在 `Builtin-Prep-3` 小幅补齐 [`D341`](./compiler.md#d341) 的 `[]T`/`[N]T` 扩展分派与 `BUILTIN_HOSTS` 默认方法查找）；
  2. **100% 纯 `.jn` 实现**：全部算法留在 `library/std/`，可直接交给 `std_factory` 盲测流水线量产与形式化/测试验真，不膨胀编译器 `jrt.ts`；
  3. **彻底消除 `.as_str()` / `.as_slice()` 噪音**：`my_string.trim()` 与 `my_str.trim()` 体验完全一致（注：对 `String` 调用返回视图 `str` 的扩展方法时，需同步核验 `core/03` `FlowImpl` 对 `Place(self) → ret` 冻结源 `my_string` 的溯源精度，确保悬垂视图 `get_string().trim()` 照常被 `E0207` 拦截）。
- **劣势 / 注意事项**：
  1. **需显式 `import` 模块**：未写 `import std.str` 的单文件直接调 `s.trim()` 仍报 `E0339`；
  2. **需核验返回视图的 `FlowImpl` 溯源**：在默认方法经 `self.as_view()` 转发时，必须实测确认 `String` 接收者的 `Place(self)` 令牌未因默认方法签名退化而绕过 `E0207` 或引发误拒（评审必测项）。

### 4.3 方案 C（✅ 2026-12-02 用户拍板选定）：分层混合（封闭 9 项高频零分配方法下沉 `builtin` + 其余走方案 B 扩展 Trait）

- **做法**：按调用频率二八分层，严格封闭第一层名单以避免 `builtin` 蔓延：
  - **第一层（进 `library/builtin/`，零 `import` 即用，严格封闭为以下 9 个零分配确定性方法 + `BG1` 序列 `swap`/`as_mut_slice`）**：
    1. **字符串三族 `String` / `str` / `literal`（`string.jni`，5 项，随 `Builtin-Prep-2` 落地）**：`trim(self) -> str`（剥离首尾 ASCII 空白 `0x09..=0x0D` 与 `0x20`；`String` 标 `ret_view = "selfPlace"`、`str` 标 `ret_view = "selfIn"`、`literal` 标 `ret_view = "static"`）、`starts_with(self, prefix: str) -> bool`、`ends_with(self, suffix: str) -> bool`、`contains(self, pat: str) -> bool`、`find(self, pat: str) -> isize?`（返回首处匹配 UTF-8 字节偏移）；
    2. **`char`（`scalars.jni`，4 项，随 `Builtin-Prep-2` 落地）**：`is_ascii(self) -> bool`、`is_ascii_digit(self) -> bool`、`is_ascii_alphabetic(self) -> bool`、`is_ascii_whitespace(self) -> bool`；
    3. **序列三族 `Vec<T>` / `[]T` / `[N]T`（已由 `P-37` `BG1` 覆盖，随 `Builtin-Prep-3` 落地）**：`swap(mut self, i: isize, j: isize)` 与 `as_mut_slice(mut self) -> []T`；
  - **第二层（进 `library/std/`，按方案 B 扩展 Trait `StrExt` / `SliceExt` / `CharExt` + 模块自由函数双轨提供，需 `import std.<domain>`，且在 `Builtin-Prep-3` 打通 [`D341`](./compiler.md#d341)）**：所有涉及堆分配、多变体切分、数值解析、闭包回调或复杂排序/二分策略的接口（`StrExt` / `CharExt` **不再重复声明已下沉第一层的同名方法**，彻底杜绝固有方法与扩展 Trait 重名冲突；`std.str` 仍导出同名模块自由函数 `pub fn trim(s: str) -> str` 等供成员导入管道 `|> trim(_)` 与高阶传参使用）。
- **优势**：兼顾“单文件免 `import` 零摩擦（覆盖 80%+ AI 直觉点调用）”与“复杂算法纯 `.jn` 留标准库”。
- **劣势**：
  1. 第一层 ~10 个方法需在 `jrt.ts` 与未来 C99/原生后端各实现一份；
  2. “哪些方法在 `builtin` 免导入、哪些在 `std` 需导入”存在一道人为边界，需在文档与诊断处方中写清楚。

### 4.4 方案 D：编译器对官方标准库 `STD_PKG_ID = "std"` 定向豁免固有 `impl`

- **做法**：利用 [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts) L63 已有的物理路径唯一包标识 `STD_PKG_ID = "std"`，仅允许官方 `library/std/` 包为内建类型编写固有 `impl`（同时扩展解析器允许 `std` 内写 `impl str { ... }`、`impl<T> []T { ... }`），一切非 `std` 包仍按 `E0513` 严格拦截（类似 Rust 中 `core`/`alloc` 通过 `#[lang = "slice"]` 挂载固有方法的特权机制）。
- **优势**：方法体仍是 100% 纯 `.jn` 代码，且蓝图中无需暴露 `StrExt` / `SliceExt` 等扩展 Trait 名字。
- **劣势**：
  1. **改动面最大**：需修改语法器（`ImplDecl` 目标放开非名义类型与标量关键字）、修改 `E0513` 检查、修改跨模块固有方法合并规则；
  2. **可见性悖论**：如果 `std` 不默认预导入（Prelude），用户不写 `import std.str` 依然看不到这些固有方法（体验与方案 B 几乎无异，却白白增加了编译器特权复杂度）；如果把整个 `std.str` / `std.slice` 默认塞进每次编译的全局 Prelude，又违背了 §1 第 2 条“编译器内核与 `std` 解耦、按需加载”的初衷；
  3. 仍需为 `str`、`String`、`literal` 分别写三份转发方法体（反而不如方案 B Trait 默认方法简洁）。

### 4.5 通用正交配套：增强 `E0339` 未导入扩展方法的自愈处方（`fixRecipe`）

无论最终选用方案 B 还是方案 C，都可以在编译器 `E0339_UNKNOWN_MEMBER_OR_METHOD` 诊断生成处加一条轻量级静态提示表：当检测到对 `str`/`String` 调用 `trim`/`split` 等标准库方法而当前模块未导入 `std.str` 时，`fixRecipe` 直接给出明确修复指令（如：`提示：方法 trim 由标准库 std.str 提供，请在文件顶部添加 import std.str`），将 AI 与人类漏写 `import` 时的自愈轮次压缩至 1 轮。

### 4.6 四套方案横向对比总表

| 评估维度 | 方案 A：纯模块函数 + `\|>` | 方案 B：标准库扩展 Trait | 方案 C：少量下沉 `builtin` + 扩展 Trait | 方案 D：`STD_PKG_ID` 特权固有 `impl` |
| :--- | :-: | :-: | :-: | :-: |
| **全局一致性（防多包冲突）** | ✅ 极强 | ✅ 极强 | ✅ 极强 | ✅ 强（仅 `std` 特权） |
| **语法与孤儿规则改动** | 零改动 | **零改动（现行已合法）** | 零语法改动（仅扩 `.jni` 表） | ❌ 需改语法器 + 孤儿规则特例 |
| **编译器/`jrt` 实现负担** | 零 | **低（仅补 `D341` 分派，算法 100% 纯 `.jn`）** | 中（~10 个方法进 `jrt`/C99 + `D341`） | 中（前端解析与合并逻辑改造） |
| **消除 `.as_str()` / `.as_slice()` 噪音** | ❌ 不能（处处撞 `E0345`） | ✅ 完全消除 | ✅ 完全消除 | ✅ 完全消除 |
| **未写 `import` 时的首稿表现** | 撞 `E0339` | 撞 `E0339`（可由处方 1 轮自愈） | ✅ 高频操作零 `import` 直过 | 取决于是否全局预加载 `std` |
| **写 `import` 后的点调用体验** | ❌ 不支持点调用 | ✅ 原生支持 `s.trim()` | ✅ 原生支持 `s.trim()` | ✅ 原生支持 `s.trim()` |
| **`std_factory` 流水线量产适配度** | ✅ 高 | ✅ **极高（纯 `.jn` 盲测生成）** | 🟡 部分在编译器、部分在 `std` | 🟡 需先改完编译器才能跑 |

---

## 5. 待评审决策清单与论证步骤

定案前需逐项评审并裁定以下 3 个问题：

### 5.1 决策点一：主干路线选择（A / B / C / D）
- 是否排除 **方案 A**（因 `String ↛ str` / `Vec ↛ []T` 会导致严重 `.as_str()`/`.as_slice()` 噪音）与 **方案 D**（编译器特权改造成本高且收益被方案 B 覆盖）？
- 在 **方案 B（纯标准库扩展 Trait，保持 `builtin` 极简纯正）** 与 **方案 C（约 10 个最高频方法下沉 `builtin` 免导入 + 其余走方案 B）** 之间如何取舍？

### 5.2 决策点二：扩展 Trait 的导入粒度与视图溯源安全核验（若选 B 或 C）
1. **导入可见性（探针 `P4` 已实测确认）**：在提案 [`P-36`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §1.2 基线实测中已验证——现行编译器下，调用方仅写模块级 `import std.str`（无需花括号点名 `StrExt`）即可直接对 `str` 与 `String` 激活点号方法调用并通过 `jenny run`；评审确认维持该模块级导入可见性即可（配合编译器内建 `jenny query` 反查命令，进一步消除找模块负担）。
2. **`FlowImpl` 视图溯源与默认方法细节（探针 `P4b` / `P5` 实测结论）**：
   - ✅ **悬垂拦截已实测健全（`P5`）**：对临时 `String` 调用扩展方法 `make_string().head2()` 返回 `str` 视图时，现行编译器已准确识别 `Place(self) → ret` 并静态拦截报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
   - ⚠️ **默认方法查找细节（`P4b`）**：实测发现当方法仅写在 `Trait` 默认体而未在 `impl StrExt for str` / `String` 块中显式写出时，`member_access.ts` 对 `BUILTIN_HOSTS` 会漏查未覆写默认方法误报 `E0339`（在 `impl` 块内写单行转发则 100% 正常）。若拍板采纳方案 B/C，实施时顺带补齐该处默认方法查找即可。

### 5.3 决策点三：点方法与同名模块自由函数是否双轨并存？
- 在提供扩展 Trait 点方法 `s.trim()` 的同时，`std.str` 是否仍导出模块自由函数（供成员导入后的管道 `s |> trim(_)` 或高阶函数传参 `apply(s, trim)` 使用；模块限定函数值 `str.trim` 发射同步归入 [`D341`](./compiler.md#d341) 补齐），还是遵循“单一正交入口”只保留一种形态？

---

## 条目详情

### BI1

> **内建类型禁止外部固有 `impl` 对标准库点调用的影响评估与绕过/演进方案定案**

- **来源**：2026-12-01 标准库接口与模块划分前置讨论（用户要求先记录现状与候选方案，经评审论证后再定案）
- **归属**：语言规范（[`01_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)、[`03_stdlib_surface.md`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)）与标准库架构（`library/std/`、`library/builtin/`）
- **运行违例**：否（属标准库表面契约与语言人体工学架构议题）
- **现象与核心矛盾**：
  - 现行规则禁止外部包对内建类型写固有 `impl`（名义内建报 `E0513`，标量与切片报 `E0105`），保证了多包全局一致性与编译器解耦；
  - 但在字符串（`str`/`String`/`literal`）、序列（`[]T`/`Vec<T>`/`[N]T`）和字符（`char`）三大高频域，AI 与开发者强依赖点号链式调用，且受 `String ↛ str`、`Vec<T> ↛ []T` 不隐式退化约束影响，纯模块自由函数会迫使调用点遍布 `.as_str()` / `.as_slice()` 拆包噪音；
  - 经源码核实，现行编译器已合法支持本包扩展 Trait（`impl LocalTrait for BuiltinType`）点号调用（方案 B），亦可结合少量高频方法下沉 `builtin`（方案 C）或评估 `STD_PKG_ID` 特权固有 `impl`（方案 D）。
- **关闭条件**：
  1. 完成 §5 三项决策点（主干路线 A/B/C/D、导入粒度与 `FlowImpl` 视图安全探针核验、点方法与模块函数正交关系）的评审与用户拍板；
  2. 若选方案 B / C，跑通 `String` 扩展方法返回 `str` 视图的 `E0207` 安全探针验证；
  3. 将拍板结论同步写入标准库设计规范（若触及 `builtin` 或语言规则，按 [`spec_change_sop.md`](../rules/spec_change_sop.md) 同批落地）。
- **状态轨迹**：
  - 2026-12-01：待裁定（完成代码现状核实、影响面分级与 A/B/C/D 四方案对比立项，待评审论证后拍板）
  - → 2026-12-01：已在标准库提案 [`P-36`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §1.2 完成探针 `P4`/`P4b`/`P5` 基线实测（确认 `Place(self) → ret` `E0207` 拦截健全，并定位 `BUILTIN_HOSTS` 默认方法查找小缺口），并入 `P-36` §8 `Q3` 等待独立评审与定案
  - → 2026-12-02：完成独立红队多模块实测评审（[`P-36` 附录 A](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md#附录-a独立红队评审报告2026-12-02)）：补测发现 `[]T` / `[N]T` 扩展 Trait 分派尚未打通、管道右侧须用成员导入裸名（已登记 [`D341`](./compiler.md#d341) 并修正上文 §2/§4/§5 表述），随 `P-36 v2` 呈请拍板
  - → 2026-12-02：`v2` 独立定点复核通过（[`P-36` 附录 C](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md#附录-c独立红队-v2-定点复核结论2026-12-02)），待用户拍板 `P36-Q3`
  - → 2026-12-02：**用户拍板选定方案 C**（[`P-36` 附录 D](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md#附录-d用户拍板结论2026-12-02) `P36-Q3 = C`：字符串 5 项 `trim`/`starts_with`/`ends_with`/`contains`/`find` + `char` 4 项 `is_ascii*` 下沉 `builtin` 随 `Builtin-Prep-2` 落地；其余方法走 `std` 扩展 Trait + 模块自由函数双轨，在 `Builtin-Prep-3` 打通 `D341`；待随上述切片与 Wave 1A 落地后关闭）
  - → 2026-12-03：第一层 9 项高频方法（`String`/`str`/`literal` `trim`/`starts_with`/`ends_with`/`contains`/`find` + `char` `is_ascii`/`is_ascii_digit`/`is_ascii_alphabetic`/`is_ascii_whitespace`，含 `0x0B` 双口径）已随 `T-20261202-builtin-prep-2`（`Builtin-Prep-2`）落地至 `library/builtin/`、`core/01_types.md`、`surface/03_stdlib_surface.md` 与 `jrt.ts`（🔎 自检通过，待独立验收）；`BI1` 整体留待 `Builtin-Prep-3`（`BG1`/`D341`）与 Wave 1A 落地后关闭
  - → 2026-12-03：第一层 9 项高频方法**已验收（根本，报告 2026-12-03_builtin_prep_2_acceptance.md）**（`claude-acceptance`；`trim` 含 `0x0B` 与 `char.is_ascii_whitespace` 不含 `0x0B` 双口径、`find` 字节偏移闭环经留出探针 `R01` 复核）；`BI1` 整体仍开放，留待 `Builtin-Prep-3`（`BG1`/`D341`）与 Wave 1A
  - → 2026-12-03：第一层序列收尾（`BG1`：`Vec`/`[]T`/`[N]T.swap` 与 `Vec`/`[N]T.as_mut_slice`）及第二层基础设施（`D341`：`[]T`/`[N]T` 扩展 Trait 分派、`BUILTIN_HOSTS` 默认方法 `P4b`、模块限定函数值 `mod.fn`）已随 `T-20261202-builtin-prep-3`（`Builtin-Prep-3`）落地（🔎 自检通过，待独立验收）；`BI1` 整体保持开放，留待 `std` Wave 1A 落地 `StrExt`/`SliceExt`/`CharExt` 后关闭
