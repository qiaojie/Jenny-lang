# P-06：$2 \times 2$ 字符串与插值字面量、零拷贝构建器 `StringBuf` 及流式 `Display` / `Debug` 格式化协议提案

- **编号**：P-06
- **状态（2026-12-09 `v2` 重构定稿）**：📋 **`v2` 修订稿（2026-12-09），待独立评审与整案拍板**——已按用户 2026-12-09 三项架构裁定（① `"..."` / `` `...` `` × 可选 `f` 前缀的 $2 \times 2$ 字符串与 `{expr}` 零暗语插值体系；② `out: mut dyn FmtWrite` 流式汇聚层解绑堆分配 + 预置 `ptr - 8` RC 头的 $O(1)$ 零拷贝 `StringBuf`；③ 显式 `Display` 与全 `struct` 仅输出 `pub` 字段的自动合成 `Debug` 分离）重构全文，并逐项闭环 [2026-11-02 阶段 2 统一评审](../../../tests/2026-11-02_stage2_proposals_review.md) §3.7 全部遗留问题（对账见[附录 A](#附录-av1--v2-修订对账表2026-12-09)）。**拍板前不修改现行规范卷（`R01`–`R17`）、内建真值源与编译器。**
- **历史状态**：`v1`（2026-10-30 起草；2026-11-02 阶段 2 评审指出码号冲突、解糖非法、`error.format()` 关系未定与 32 位位域写死 64 位，待修订）
- **级别**：A 级语言变更（新增反引号原始/多行字面量 `` `...` `` 与插值字面量 `f"..."` / `` f`...` `` 词法语法、新增内建可变构建器 `StringBuf`、内建错误 `FmtError` 与特征 `FmtWrite` / `Display` / `Debug` 及 `Debug` 自动合成规则；不新增引用构造器或存储域，不适用构造器四微矩阵，视图与独占借用安全性推演见 §3.2–§3.3）
- **优先级**：**P1（`v0.3` `M0.3.1` 核心语言体验底座，`std.str` / `std.fmt` / `std.path` / `std.io` 正式版前置）**
- **建议实施阶段**：**`v0.3` Wave 2B（分 `P06-1`～`P06-3` 三切片推进，详见 §6；与已拍板的 [`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 完全对齐）**
- **关联规范与设计文档**：
  - 正式参考：[`R01` §2](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §3](../reference/02_type_system.md)、[`R03` §1.2、§1.5、§2.1](../reference/03_traits_and_generics.md)、[`R04` §1.1、§2.3](../reference/04_errors_and_effects.md)、[`R05` §7.3](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R08` §2–§3](../reference/08_ownership_and_borrowing.md)、[`R09` §2–§3](../reference/09_views_and_origin.md)、[`R14` §1.6、附录 A](../reference/14_grammar_reference.md)、[`R15`](../reference/15_diagnostics_registry.md)、[`R17`](../reference/17_builtins_registry.md)
  - 协同提案与运行期专卷：[`RT-Vol.1`（分配器与字符串运行期）](../runtime/01_allocator_and_string_rt.md)、[`P-36`（标准库四层架构）](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)、[`P-38`（显式 `mut []T` 与独占视图双轨模型）](../../archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)、[`P-39`（`InlineBuf<T, N>`）](./container_extensibility_and_inline_buf_proposal.md)、[`P-02 v3.2`（`raw(mut) u8` 退役 `ptr<T>`）](./c_ffi_and_domain_boundary_completion_proposal.md)、[`P-16 v2`（`@meta("debug_skip")` 协作）](./compile_time_reflection_and_meta_attributes_proposal.md)

---

## 1. 背景、动机、`v1` 方案病灶与基线实测

### 1.1 现行字符串体系的三项核心能力缺口

在现行规范 [`R02` §3](../reference/02_type_system.md) 与 [`R05` §7.3](../reference/05_modules_blueprints_and_stdlib_surface.md) 中，`String` 被定义为不可变共享字符串（`SharedValue`：`0b00` 静态池字面量态与 `0b01` 原生 RC 堆串态，前置头 `{ rc: u32, hash_cache: u32 }` 恒位于 `ptr - 8`）。这一设计大幅简化了字符串的共享与跨线程传递，但在实际系统与标准库工程中存在三项核心缺口：

1. **高吞吐可变构建与零拷贝冻结缺口**：
   - 循环中通过 `s1 + s2` 或 `s.push_str(...)`（当 `rc > 1` 或反复扩容时）逐步拼接 JSON、SQL、路径或诊断文本会产生多次堆分配与前缀复制；
   - [`P-36` §4.2.4](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 曾尝试在纯 `.jn` 标准库层用 `Vec<u8>` 封装过渡性的 `StringBuilder`，但因纯 `.jn` 无法跨越 `Vec<u8>` 零拷贝借出 `str` 视图，也无法预置 `ptr - 8` RC 头，导致既缺失 `as_str(self) -> str`，又迫使 `into_string(own self)` 发生一次全量 $O(N)$ 二次分配、字节拷贝与 UTF-8 重复校验。
2. **多行文本与免转义字面量缺口（[`R14` §1.6 第 5 条](../reference/14_grammar_reference.md) 挂账项）**：
   - 现行词法仅支持单行转义双引号 `"..."`；书写正则表达式、Windows 路径、多行 SQL / JSON 夹具或代码生成模板时，多层反斜杠与 `\n` 拼接可读性差，且极易触发 AI 模型斜杠计数错误。
3. **统一、无堆友好的类型安全格式化与调试自省缺口**：
   - 现行仅有内建标量上的无参 `.to_string() -> String`，既缺乏进制、补零、小数精度、对齐等格式表达能力，也缺乏用户类型的展示契约与测试排错所需的结构化 `Debug` 自省能力。

### 1.2 `P-06 v1` 旧设计的五处结构性病灶（重构动因）

复盘 `P-06 v1` 原草案（单一 `Format(mut StringBuf)` + `str.fmt("...{:06x}...", ...)` + `"""..."""` + `r#"..."#`），确认其存在五处深层架构缺陷，不宜修补沿用：

1. **输出目标死绑堆构建器（`fn fmt(self, mut buf: StringBuf)`）**：将格式化协议硬绑定在唯一一个 RC 堆构建器上，导致无法零堆分配格式化至定容栈缓冲（[`P-39`](./container_extensibility_and_inline_buf_proposal.md) `InlineBuf<u8, N>`），也无法零中间 `String` 流式直写 `std.io.Write`（终端 / 文件 / 网络 `BufWriter`）。
2. **单一 `Format` 全结构体无条件合成破坏封装并制造语义自相矛盾**：
   - **私有状态泄漏**：对所有 `struct` 无条件打印全部字段，会将容器内部 `SlotBuf` 桶、文件描述符 `fd`、数据库口令/密钥等私有字段静默暴露到业务输出中，且修改私有字段名即破坏下游输出兼容性；
   - **引号二义性**：业务文本 `Hello, {name}` 要求字符串原样无引号输出，而结构体/数组自省 `User { name: "Alice\n" }`、`["a, b", "c"]` 要求带引号与控制符转义，单一特征无法在泛型嵌套下自洽；
   - **未打通 `R04` 错误链**：未界定与 [`R04` §1.1](../reference/04_errors_and_effects.md) 不可覆写 `error.format()` / 可覆写 `error.message()` 的关系。
3. **`str.fmt("...", a, b)` 伪方法变参黑魔法**：Jenny 无用户级可变参数函数，`str.fmt` 在 `library/builtin/string.jni` 中无法写出合法 `.jni` 函数签名（违背单一真值源铁律），且第 1 参暗藏“仅限字面量”特判，极易误导 AI 模型幻觉自定义变参函数。
4. **`{:06x}` 字符串内嵌暗语割裂内建类型与用户类型**：`v1` 将 `{:06x}` 硬编码脱糖为 `buf.push_hex(...)` 绕过 `Format` 特征，导致标准库与用户类型（`Duration`、`IpAddr`、`[]u8`）沦为无法参与格式控制的二等公民，且拼写 JSON 时被迫满屏转义 `{{` / `}}`。
5. **字面量语法碎片化与规范漂移**：同时引入 Python `"""..."""` 与 Rust `r"..."`/`r#"..."#` 两套互不正交的字面量，叠加插值后前缀组合爆炸；此外 `v1` 存在 4 个诊断码（`E0112`/`E0341`–`E0343`）与现行 `R15` 冲突、`own __b.into_string()` 触发 `W0203`、`(is_ascii << 63)` 写死 64 位、长度用 `i64` 而非 `isize` 等漂移。

### 1.3 当前 `develop` 基线（`da467a3a`）实测记录

在当前分支运行 `node compiler/src/jenny.ts check` 对现状基线实测如下：

- **探针 B1（反引号字面量现状）**：`` pub fn f() -> String { return `hello` } ``，`check` 报 2 条 **`E0105_JN_PARSE_ERROR`**（`[词法] 无法识别的字符 "`"`）——证实反引号 `` ` `` 在现行词法中完全空闲、零历史包袱；
- **探针 B2（`f"..."` 插值字面量现状）**：`pub fn demo(x: i64) -> String { return f"hi {x}" }`，`check` 将 `f` 拆为未声明标识符 `Ident("f")` 与紧随的 `StringLit`，报 **`E0347_UNDECLARED_NAME`** 与 **`E0336_MISSING_EXPLICIT_RETURN`**——证实在现行文法中标识符 `f` 紧贴引号从不构成合法程序，零语法歧义；
- **探针 B3（用户名义类型 `.to_string()` 现状）**：`pub struct Point { pub x: i64, pub y: i64 }` 上调用 `p.to_string()`，`check` 报 1 条 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（`` 类型 `Point` 没有方法或字段 `to_string` ``）。

---

## 2. A/B/C 三角取舍

1. **A（编码心智负担）**：**显著降低**。
   - **字面量大一统**：彻底砍掉 `"""..."""`、`r"..."`、`r#"..."#` 三套碎片语法，全语言仅保留 **`"..."`（单行转义）** 与 **`` `...` ``（单行/多行统一免 `\` 转义）** 两种引号，配合可选 **`f` 前缀**构成严整的 $2 \times 2$ 正交表；转义规则统一为极简的**“定界符双写即字面量”**（反引号串内 ```` `` ```` 表示 `` ` ``，插值串内 `{{` / `}}` 表示 `{` / `}`）；
   - **零暗语表达式插值**：`{expr}` 内部 100% 是标准 Jenny 表达式，进制、补零、精度、对齐、流式连接、调试自省全部为 `std.fmt` 普通强类型函数/方法，IDE、`jenny check` 与 `jenny query` 零盲区；
   - **零样板安全调试**：所有 `struct` 在全体 `pub` 字段满足 `Debug` 时零注解自动合成 `Debug`（跳过私有字段），免除到处贴 `#[derive(Debug)]` 的样板噪音。
2. **B（L0 形式化安全、UTF-8 不变式与封装隔离）**：**100% 守恒并增强**。
   - `StringBuf` 所有写入通道均强制合法 UTF-8，`truncate` 强制校验码点边界（非边界返回 `StrError.InvalidUtf8Boundary`），`as_str` / `as_bytes` 标 `ret_view = "selfPlace"` 纳入 [`R09`](./../reference/09_views_and_origin.md) `Origin` 冻结与逃逸检查（`E0202` / `E0207`）；
   - `out: mut dyn FmtWrite` 严格服从 [`R09` §3.1 第 3 条](../reference/09_views_and_origin.md) 独占视图双轨 `Origin` + `Loan` 模型（禁止存入结构体字段，调用期双向锁定宿主）；
   - `Display` 禁止对用户 `struct`/`enum` 静默合成，`Debug` 自动隐藏非 `pub` 字段，从类型层根除私有字段与凭据静默外泄。
3. **C（实现期零成本，性能指标均为目标值待实测）**：
   - 无插值槽的 `"..."`、`` `...` ``（及 0 槽 `f"..."`/`` f`...` ``）全部在编译期完成缩进剥离与哈希预置，产出静态 `.rodata` `literal`（运行期 0 分配）；
   - `StringBuf` 在堆块 `ptr - 8` 预置 `String` RC 头，`into_string(own self) -> String` 原地切换标签冻结（$O(1)$ 零字节拷贝为**目标值（待实测）**）；
   - `f"..."` 编译期静态展开为容量预估 + 顺序写入，零运行期格式串解析；配合 `InlineTextBuf<N>` 与 `fmt.write(mut out, f"...")` 编译期流式下沉，热路径与 I/O 输出可实现 **0 中间 `String` 堆分配**（**目标值（待实测）**）。

---

## 3. 完整词法、语法与语义规范

### 3.1 组件一：$2 \times 2$ 字符串字面量与 `{expr}` 表达式插值

全语言字符串字面量由**两个正交维度**唯一决定：**引号种类（`"` vs `` ` ``）** × **插值前缀（无 vs `f`）**：

| 字面量形态 | 跨行与编译期缩进剥离 | `\` 反斜杠转义 | 字面引号写法 | `{expr}` 插值 | 静态类型 |
| :--- | :---: | :---: | :--- | :---: | :--- |
| **`"..."`** | 禁止裸换行（单行） | 开启（7 种标准转义） | `\"` | 关闭 | `literal` |
| **`` `...` ``** | **单行 + 多行通吃**（多行按闭合 `` ` `` 列剥缩进） | **关闭**（`\` 原样保留） | `"` 直写；`` ` `` 写 **```` `` ````** | 关闭 | `literal` |
| **`f"..."`** | 禁止裸换行（单行） | 开启（7 种标准转义） | `\"` | 开启（`{{`/`}}` 转义花括号） | `String`（0 槽退化为 `literal`） |
| **`` f`...` ``** | **单行 + 多行通吃**（多行按闭合 `` ` `` 列剥缩进） | **关闭**（`\` 原样保留） | `"` 直写；`` ` `` 写 **```` `` ````** | 开启（`{{`/`}}` 转义花括号） | `String`（0 槽退化为 `literal`） |

#### 3.1.1 反引号免转义单/多行统一字面量（`` `...` ``）词法与缩进剥离算法

1. **单字符前瞻词法扫描（LL(1) 无回溯双射）**：
   - 在表达式、模式或属性字面量起始位置遇到 `` ` ``（`0x60`）时进入反引号串扫描；
   - 串内一切反斜杠 `\`、双引号 `"`、单引号 `'` 均为普通字符，**不触发任何反斜杠转义**；
   - 串内遇到 `` ` `` 时前瞻下一字符：
     - 若下一字符仍为 `` ` ``（即连续双反引号 **```` `` ````**），消费这两个字符并向字面量内容追加 **1 个**字面反引号 `` ` ``（`0x60`），继续扫描；
     - 若下一字符不是 `` ` ``，当前反引号串闭合；
     - 若扫描至文件末尾（EOF）仍未闭合，报词法错误 `E0105_PARSE_ERROR`。
   - **完备性推论**：空串写为 ```` `` ````，含单个反引号的字符串 `` "`" `` 写为 ```` ```` ````，`` "a`b" `` 写为 ```` `a``b` ````，首尾含反引号的 `` "`a`" `` 写为 ```` ```a``` ````，全体合法 UTF-8 字符串均可唯一无歧义表达。
2. **换行符跨平台归一化**：
   - 词法器在解码反引号串内容时，先将源码中的 `\r\n`（CRLF）及独立 `\r`（CR）统一归一化为单个 `\n`（`0x0A`），保证同一源码在 Windows 与 Linux 检出下生成的 `.rodata` 字面量字节、长度与预置 32 位哈希 100% 逐位一致。
3. **单行保留与多行公共缩进剥离（Closing-Backtick Baseline Algorithm）**：
   - **单行态**（归一化后串内不含 `\n`）：不做任何空白裁剪，原样保留全部字节；
   - **多行态**（归一化后串内至少含 1 个 `\n`）：将原始串按 `\n` 切分为序列 $[L_0, L_1, \dots, L_m]$（$m \ge 1$）：
     1. **首行定界剥离**：若 $L_0$ 仅含水平空白（空格 `0x20` 或制表符 `0x09`），丢弃 $L_0$（即剥离起始 `` ` `` 后的定界换行）；若 $L_0$ 含非空白字符，保留 $L_0$ 且 $L_0$ 不参与下方前导缩进剥离；
     2. **末行基准缩进确定与剥离**：
        - 若末行 $L_m$ 仅含水平空白，记基准缩进前缀 $P_{\text{base}} = L_m$（字节长度 $K = |P_{\text{base}}|$），并丢弃末行 $L_m$（即剥离闭合 `` ` `` 前的定界换行；若需保留正文末尾的 `\n`，只需在闭合 `` ` `` 前多留一空行）；
        - 若末行 $L_m$ 含非空白字符（即闭合 `` ` `` 紧贴末行正文末尾书写），则取 $P_{\text{base}} = \varepsilon$（$K = 0$，不剥离任何缩进且保留 $L_m$）；
     3. **逐行精确前缀剥离**：对保留的各正文行 $L_i$（不含非空首行 $L_0$）：
        - 若 $L_i$ 仅含水平空白（空白行），归一化为空串 `""`；
        - 若 $L_i$ 含非空白字符，检查 $L_i$ 是否以 $P_{\text{base}}$ 为**精确字节前缀**：若是，剥离前 $K$ 个字节；若否（该行缩进少于闭合 `` ` `` 所在列，或混用了不同的 Space/Tab 前缀），报编译期词法诊断 **`E0119_MULTILINE_STRING_INDENT`**（提示对齐该行缩进或将闭合 `` ` `` 左移；将闭合 `` ` `` 置于行首第 0 列即 $K = 0$，实现零缩进剥离）；
     4. 将处理后的各行以 `\n` 重新连接，计算 `is_ascii` 位与 `ptr - 4` 非零雪崩哈希 `h32`，驻留为编译期 `literal`。
4. **`.jni` 文学化蓝图围栏兼容性**：
   - [`compiler/src/frontend/fence_extractor.ts`](../../../../compiler/src/frontend/fence_extractor.ts) 的围栏闭合条件为 `^\s*(`{3,})\s*$`（整行仅含空白与 `>= 3` 个连续反引号）。普通单行/多行 `` `...` `` 及行内 ```` `` ```` 转义均不会误触发围栏闭合；若 `.jni` 测试块内某行恰好仅由 `>= 2` 个字面反引号组成（转义后 `>= 4` 个反引号独占一行），外层 Markdown 代码围栏按 CommonMark 规范扩写为更多反引号（如 ````` `````jenny_test `````）即可，`.jn` 文件无围栏零限制。

````jenny fragment
// 单行免转义：路径、正则、内含双引号、内含双写反引号转义
val win_path: literal = `C:\Users\QiaoJie\config.json`
val date_re: literal  = `^\d{4}-\d{2}-\d{2}$`
val tip_msg: literal  = `请运行 ``jenny check`` 核验蓝图`

// 多行免转义：闭合 ` 与 val 对齐，编译期自动剥离 2 格代码缩进与首尾定界换行
val query: literal = `
  SELECT id, "name"
  FROM users
  WHERE home = 'C:\data\users'
`
````

#### 3.1.2 零暗语表达式插值字面量（`f"..."` 与 `` f`...` ``）词法、定型与脱糖语义

1. **零新增保留字的词法触发规则**：
   - 词法器按最长匹配扫描出标识符词素 `id` 后，**当且仅当 `id === "f"` 且紧邻下一字符（零空白间隔）为 `"` 或 `` ` `` 时**，识别为插值字符串起始（`f"` 或 `` f` ``）；
   - `f` 与引号之间存在任何空白或运算符（如 `f("a")`、`val f = 1`）时，`f` 仍为普通标识符 `Ident`；全语言 [`R14` §1.2](../reference/14_grammar_reference.md) 49 个保留关键字保持不变。
2. **花括号双写转义与嵌套词法栈**：
   - 在插值串的文本片段中：连续 **`{{`** 产出一个字面 `{`（`0x7B`），连续 **`}}`** 产出一个字面 `}`（`0x7D`）；`f"..."` 的文本片段同时支持标准 `\` 转义，`` f`...` `` 的文本片段免 `\` 转义并以 ```` `` ```` 转义 `` ` ``（多行 `` f`...` `` 按外层闭合 `` ` `` 所在列对静态文本行做与 §3.1.1 相同的缩进剥离）；
   - 遇到非双写的单个 `{` 时，压入词法插值栈进入常规 Jenny 表达式记号扫描（初始花括号深度 `depth = 1`；表达式内嵌套的字符串/字符字面量、注释、块或结构体字面量 `Point { x: 1, y: 2 }` 的 `{` / `}` 按深度配对增减），当 `depth` 归零遇到匹配的 `}` 时弹出插值栈，恢复外层字符串文本扫描；
   - 文本片段中出现落单的单个 `}`、未闭合的 `{`、或空插值槽 `{}`（含仅含空白/注释的 `{ }`），统一报 **`E0105_PARSE_ERROR`**；
   - `InterpStringExpr` 仅允许出现在值表达式 `PrimaryExpr` 位置（不可用作 `match`/`is` 模式字面量或 `import` 路径，除非为下文 0 槽编译期常量退化？为保持语法规则简单一致，**模式与模块导入位置统一只接受无 `f` 的静态 `StringLit`**，写 `f"..."` 报 `E0105`）。
3. **静态定型、约束检查与零槽退化**：
   - 若 `InterpStringExpr` 含有 **0 个**插值表达式槽（如 `f"plain"` 或 `` f`{{json}}` ``），编译期直接退化为等价的静态 `StringLit`，静态类型为 **`literal`**（0 堆分配）；
   - 若含有 $m \ge 1$ 个插值槽 $[e_0, \dots, e_{m-1}]$，整个表达式的静态类型恒为 **`String`**（表面直接可见，故 `val msg = f"hi {name}"` 满足 [`R01` §1](../reference/01_declarations_expressions_and_control_flow.md) 声明处类型可见规则，免写 `: String` 标注）；
   - 对每个插值槽表达式 $e_k$（静态类型 $T_k$），检查器校验 **`T_k: Display`**；若不满足，在 $e_k$ 位置报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（若同时检测到 $T_k: Debug$，诊断修复处方 `fixRecipe` 明确提示：“类型 `T` 未实现业务展示契约 `Display`；若需调试自省输出，请改写为 `{fmt.debug(expr)}`，或为 `T` 显式实现 `impl Display`”）。
4. **左到右独立语句求值与零拷贝脱糖（消除 `W0203` 与跨槽误锁）**：
   - 在一般值位置，`f"s_0{e_0}s_1{e_1}...s_m"` 在 Core 降级层等价展开为如下词法块（其中 `__buf` 为编译器内部卫生绑定，$C_{\text{static}} = \sum_{i=0}^m |s_i|$，$C_{\text{est}}$ 为按各 $T_k$ 静态类别估算的初始字节预算，如整数/布尔 8B、浮点 16B、`char` 4B、其余 16B）：
     ```text
     {
       var __buf: StringBuf = StringBuf.with_capacity(C_static + C_est)
       __buf.push_str(s_0)           // 空片段自动省略
       __buf.write_display(e_0)      // 内部调用 e_0.fmt_display(mut __buf)，内存缓冲不可失败
       __buf.push_str(s_1)
       __buf.write_display(e_1)
       ...
       __buf.push_str(s_m)
       __buf.into_string()           // own self 方法接收者自动移交（R08 §2.5），不写冗余前缀 own
     }
     ```
   - **所有权与效果性质**：
     - 各插值槽 $e_0, \dots, e_{m-1}$ 按严格**从左到右独立语句序**求值：第 $k$ 槽产出的临时借用在该槽写入完成时立即结束，不跨越后续槽位；
     - `StringBuf` 内存扩容永不返回 `FmtError`（内存耗尽按 `R04 §6.5` 触发致命级 `OUT_OF_MEMORY`），因此 `f"..."` 自身**不引入 `! FmtError` 错误通道**；若某槽 $e_k$ 内部使用了 `?` 传播或调用了带效果标签的函数，正常向所属外层函数传播错误与效果集 $\bigcup_k \varepsilon(e_k)$。
5. **流式零分配直写下沉（`std.fmt.write` / `writeln`）**：
   - 当插值字面量直接作为 `std.fmt.write(mut out, f"...")`（或 `std.fmt.writeln(mut out, f"...")`）的第 2 个实参写出时，编译器不构造中间 `StringBuf` / `String`，直接按同一左到右语句序展开为对 `out: mut dyn FmtWrite` 的顺序写入：
     ```text
     {
       val __w: mut dyn FmtWrite = mut out   // 若 out 已是 mut dyn FmtWrite 则按 R09 §3.1 #3 重借
       __w.write_str(s_0)?
       e_0.fmt_display(__w)?
       ...
       __w.write_str(s_m)?
     }
     ```
   - 该路径返回 `void ! FmtError`，对定容栈缓冲 `InlineTextBuf<N>` 与 `std.io.Write` 流适配器实现 **0 堆分配**流式格式化。

---

### 3.2 组件二：`StringBuf` —— 预置 RC 头的 $O(1)$ 零拷贝可变字符串构建器

`StringBuf` 登记于 [`library/builtin/string.jni`](../../../../library/builtin/string.jni)（属主 `builtin`，免 `import`），正式统一取代 [`P-36` §4.2.4](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 中基于 `Vec<u8>` 二次拷贝的 `StringBuilder`（`std.str` 导出 `pub type StringBuilder = StringBuf` 透明类型别名以保持迁移直觉）。

#### 3.2.1 32/64 位参数化物理布局与 $O(1)$ 冻结不变式

设目标平台指针字长 $P \in \{4, 8\}$、位宽 $W = 8P \in \{32, 64\}$（对齐 [`P-01`](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) 与 [`R02` §3](../reference/02_type_system.md)）：

```text
StringBuf 值布局（大小 3P：64 位 24B / 对齐 8B；32 位 12B / 对齐 4B）：
+------------------------------+-------------------------------+--------------------------+
| data: raw(mut) u8 (P bytes)  | len_and_flags: usize (P bytes)| cap: isize (P bytes)     |
+------------------------------+-------------------------------+--------------------------+
                                   ▲
                                   └─ [ is_ascii : 1 | 0 : 1 | byte_len : W-2 ]

堆块布局（当 cap > 0 时，起始地址 data - 8 按 8B 对齐，总分配 8 + cap 字节）：
+-------------------+-----------------------+-----------------------------------------+
| rc: u32 = 1 (4B)  | hash_cache: u32 = 0   | UTF-8 字节载荷 [0 .. byte_len) .. cap   |
+-------------------+-----------------------+-----------------------------------------+
▲                                           ▲
data - 8 (JnStringHeader)                   data
```

1. **零容量空态**：`StringBuf.new()` 初始 `cap == 0, byte_len == 0, is_ascii == 1`，`data` 指向静态空串首址，**不发生堆分配**；
2. **`is_ascii` 增量维护**：初始为 `1`；每次 `push_str(s)` 执行 `self.is_ascii &= s.is_ascii_bit()`，`push_char(c)` 执行 `self.is_ascii &= (c.as<u32>() < 0x80)`，写入纯 ASCII 数字时保持不变；`clear()` 重置 `byte_len = 0, is_ascii = 1`；`truncate(new_len)` 在 `new_len == 0` 时重置 `is_ascii = 1`，其余单向保守保留原 `is_ascii` 位（完全符合 [`R02` §3](../reference/02_type_system.md) 单向保守提示定义，绝不重扫字节）；
3. **`as_str(self) -> str` 的 $O(1)$ 零拷贝视图**：直接返回 `{ ptr: self.data, meta: (is_ascii << (W - 1)) | byte_len }`（`is_rc = 0`），声明 `@builtin(builtin_fn, ret_view = "selfPlace")`；在派生视图存活期内，`self` 进入 `FrozenByView`，任何 `mut self` 追加/清空或 `own self` 消费均被借用检查器静态拦截报 **`E0202_VIEW_INVALIDATION`**，局部 `StringBuf` 派生视图返回逃逸报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
4. **`into_string(own self) -> String` 的 $O(1)$ 零拷贝冻结**：
   - 若 `self.len() == 0`：若 `self.cap > 0` 则释放底层堆块，直接返回静态池空串 `""`（`0b00` 态）；
   - 若 `self.len() > 0`：原地确保 `[data - 8]` 头为 `{ rc: 1u, hash_cache: 0u }`，直接组装 `{ ptr: self.data, meta: (is_ascii << (W - 1)) | (usize(1) << (W - 2)) | usize(byte_len) }`（`0b01` RC 堆串态）返回，原 `StringBuf` 生命周期终结、不调用析构释放（若调用方在冻结前希望回收多余尾部预留内存，可先显式调用 `buf.shrink_to_fit()`）；
5. **自动标记特征满足性**：`StringBuf` 独占持有原生堆字节缓冲（不含视图与域绑定指针），满足 `UniqueMove`、`NeedsDrop`、`NonView`、`Boxable`、`Send`、`Sync`，不满足 `TrivialCopy`、`SharedValue`、`ArenaStorable`。

#### 3.2.2 `StringBuf` 内建蓝图签名（`library/builtin/string.jni`）

```jenny_decl fragment
@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")
pub struct StringBuf {
  data: raw(mut) u8,  // 对齐 P-02 v3.2（FFI-1 退役 ptr<T> 合并 RawMutPtr）
  len_and_flags: usize,
  cap: isize,
}

impl StringBuf {
  pub fn new() -> StringBuf
    ensures result.len() == 0 && result.cap() == 0
  pub fn with_capacity(cap: isize) -> StringBuf
    ensures result.len() == 0 && result.cap() >= cap
  pub fn from_str(s: str) -> StringBuf
    ensures result.len() == s.len()

  pub fn len(self) -> isize
    ensures result >= 0
  pub fn cap(self) -> isize
    ensures result >= self.len()
  pub fn is_empty(self) -> bool
    ensures result == (self.len() == 0)

  @builtin(builtin_fn, ret_view = "selfPlace")
  pub fn as_str(self) -> str
    ensures result.len() == self.len()
  @builtin(builtin_fn, ret_view = "selfPlace")
  pub fn as_bytes(self) -> []u8
    ensures result.len() == self.len()
  pub fn byte_at(self, i: isize) -> u8
    requires 0 <= i && i < self.len()
  pub fn is_char_boundary(self, i: isize) -> bool

  pub fn reserve(mut self, additional: isize)
    ensures self.cap() >= old(self.len()) + additional
  pub fn shrink_to_fit(mut self)
    ensures self.cap() >= self.len() && self.len() == old(self.len())
  pub fn clear(mut self)
    ensures self.len() == 0
  pub fn truncate(mut self, new_len: isize) -> void ! StrError

  pub fn push_str(mut self, s: str)
    ensures self.len() == old(self.len()) + s.len()
  pub fn push_char(mut self, c: char)
    ensures self.len() == old(self.len()) + c.len_utf8()

  pub fn to_string(self) -> String
    ensures result.len() == self.len()
  pub fn into_string(own self) -> String
    ensures result.len() == self.len()
}

impl Default for StringBuf { pub fn default() -> StringBuf }
impl Clone for StringBuf { pub fn clone(self) -> StringBuf }
impl Eq for StringBuf { pub fn eq(self, other: StringBuf) -> bool }
impl Ord for StringBuf { pub fn cmp(self, other: StringBuf) -> Ordering }
impl Hash for StringBuf { pub fn hash(self) -> u32 }
impl FmtWrite for StringBuf {
  pub fn write_str(mut self, s: str) -> void ! FmtError
  pub fn write_char(mut self, c: char) -> void ! FmtError
}
impl Display for StringBuf {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}
impl Debug for StringBuf {
  pub fn fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError
}
```

- **故障与错误边界（严格遵守 `--unchecked` 安全红线）**：
  - `with_capacity(cap)`（`cap < 0` 或超分配上限）与 `reserve(additional)`（`additional < 0` 或溢出上限）始终触发可恢复故障 **`BAD_LENGTH`**（Release 不擦除）；
  - `byte_at(i)` 越界始终触发 **`INDEX_OUT_OF_BOUNDS`**；
  - `truncate(new_len)`：若 `new_len < 0` 触发 **`BAD_LENGTH`**；若 `new_len >= self.len()` 为无操作并返回 `ok`；若 `0 < new_len < self.len()` 且 `!self.is_char_boundary(new_len)`，无条件返回 **`StrError.InvalidUtf8Boundary`**（原缓冲保持不变，死守 UTF-8 编码不变式）。

---

### 3.3 组件三：`FmtWrite` 流式汇聚、`Display` / `pub`-only `Debug` 双特征与 `std.fmt` 包装器

#### 3.3.1 内建核心格式化特征（`library/builtin/marker.jni`）

依据 [`R03` §1.5 `IT-4(d)`](../reference/03_traits_and_generics.md)，同一目标类型同时实现的两个不同 `trait` 若含有同名方法将在包内触发 `E0317_DUPLICATE_NAME`。因此 `Display` 与 `Debug` 的方法名显式错开为 **`fmt_display`** 与 **`fmt_debug`**：

```jenny_decl fragment
@builtin(builtin_error, type_key = "builtin.FmtError")
pub error FmtError {
  CapacityExceeded = "format buffer capacity exceeded",
  SinkFailed = "format output sink failed",
}

impl Clone for FmtError { pub fn clone(self) -> FmtError }

pub trait FmtWrite {
  fn write_str(mut self, s: str) -> void ! FmtError
  fn write_char(mut self, c: char) -> void ! FmtError {
    var tmp = [4]u8 { fill: 0 }
    val n: isize = c.encode_utf8(mut tmp.as_mut_slice())
    // 内建默认实现：c 恒为合法 Unicode 标量值，UTF-8 字节直接写入 write_str
    val s: String = String.from_utf8(tmp[0..n]) catch { return }
    return self.write_str(s.as_str())
  }
}

pub trait Display {
  fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
  fn to_string(self) -> String
}

pub trait Debug {
  fn fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError
}
```

> *注：`FmtWrite.write_char` 的内建默认实现在运行时直接将栈上 1～4 字节合法 UTF-8 视图传给 `self.write_str(...)`，0 堆分配；`Display.to_string(self) -> String` 由内建默认方法体提供（内部构造 `StringBuf`、调用 `self.fmt_display(mut buf)` 并 `buf.into_string()`），使任何编写了 `impl Display for MyType` 的用户类型**无需额外导入即可直接调用 `x.to_string()`**，且保持 `dyn Display` / `dyn Debug` 100% 对象安全。*

- **`out: mut dyn FmtWrite` 的借用安全性（零新规则，100% 复用 `P-38` / `R09`）**：
  - `mut dyn FmtWrite` 为 16B（32 位 8B）栈借用独占胖指针视图（`IsView = true ∧ IsExclusiveView = true`）；
  - 按 [`R09` §3.1](../reference/09_views_and_origin.md)，禁止将 `mut dyn FmtWrite` 存入 `struct`/`enum`/`[N]T` 字段（报 `E0203`）或作泛型实参（报 `E0515`）；
  - 调用 `x.fmt_display(mut buf)` 时，`buf` 在调用点零堆分配擦除为 `mut dyn FmtWrite`，并在本次调用期间对 `buf` 建立独占锁（若同时将 `buf` 或 `buf.as_str()` 作为被格式化对象传入同一调用，如 `buf.fmt_display(mut buf)`，由 `R09 §3.1` 规则 0 静态拦截报 **`E0106_READONLY_PARAM_MUTATION`**，彻底封死自追加扩容悬垂 UAF！）。

#### 3.3.2 `Display` 满足性规则（面向业务/协议文本，零静默结构体合成）

1. **内建实现范围**：
   - 10 个整数标量（`i8`..`i64`、`u8`..`u64`、`isize`、`usize`）：标准十进制无前缀文本；
   - `f32`、`f64`：确定性最短无损往返十进制文本（`NaN` 输出 `"NaN"`，`+Inf`/`-Inf` 输出 `"inf"`/`"-inf"`，`-0.0` 输出 `"-0.0"`，`jrt` 与 C99 统一格式）；
   - `bool`：`"true"` / `"false"`；
   - `char`：单码点原样 UTF-8 字节（无单引号包裹、不转义）；
   - `str`、`String`、`literal`、`StringBuf`：**原样无引号写出字节序列**；
   - **全体具名 `error` 与 `AnyError`（与 `R04` 闭环）**：编译器自动提供 `Display` 实现，按 [`R04` §1.1 / §2.3](../reference/04_errors_and_effects.md) 链式规则依次写出 `cur.message()` 并以 `": "` 连接各层 `parent`（流式等价于不可覆写的 `e.format()`）。**禁止用户在 `error` 类型上手写 `impl Display`（静态报 `E0218_ERROR_PARENT_CHAIN_VIOLATION`）**——用户需要定制单层错误文本时，统一按 `R04 §2.3` 覆写 `pub fn message(self) -> String`，保证 `e.format()`、`f"{e}"` 与 `e.to_any_error()` 永远输出完全一致的文案。
2. **用户名义类型规则**：
   - 用户名义 `struct` 与 `enum` **一律不自动合成 `Display`**（与 `Ord` 同原则）；
   - 仅当类型具有明确对外文本表示（如 `IpAddr`、`Duration`、`Path`、`SemVer`）时，由模块作者显式编写 `impl Display for T`。

#### 3.3.3 `Debug` 满足性与全 `struct` `pub`-only 自动合成规则（2026-12-09 拍板）

1. **内建类型 `Debug` 规范格式（跨 `jrt` 与 C99 确定性对齐）**：
   - 整数、`f32`/`f64`、`bool`：同 `Display`（其中整数/浮点确保 `-0.0` 等边界可辨识）；
   - `char`：单引号包裹并转义 `\'`、`\\`、`\n`、`\r`、`\t`、`\0` 及其他控制码点（`\u{XXXX}`）；
   - `str`、`String`、`literal`、`StringBuf`：**双引号包裹**，并对 `\"`、`\\`、`\n`、`\r`、`\t`、`\0` 及 ASCII 控制字符（`0x01..=0x1F`、`0x7F`，输出 `\xHH`）做确定性转义；
   - `[N]T`、`[]T`、`mut []T`、`Vec<T>`（当 `T: Debug`）：`"[v0, v1, ...]"`（空序列为 `"[]"`）；
   - `(T0, T1, ...)`（当各分量递归满足 `Debug`）：`"(v0, v1, ...)"`；
   - `T?`（当 `T: Debug`）：空值为 `"null"`，非空为 `"some(" + debug(v) + ")"`；
   - `T ! E`（当 `T: Debug` 且 `E: Debug`）：`"ok(" + debug(v) + ")"` 或 `"err(" + debug(e) + ")"`；
   - 内建枚举 `Ordering`、`FaultCode`、`SlotPut<T>`（`T: Debug`）：`"Ordering.Less"`、`"SlotPut.Placed(3)"` 等；
   - 具名 `error` 与 `AnyError`：输出变体标识与错误链消息（如 `"DbError.AuthFailed(\"authentication failed\")"`）；
   - 引用与句柄构造器：`heap T`（当 `T: Debug`）输出内层 `debug(*p)`；弱柄 `handle T` 与 `arena` 族输出非解引用的安全句柄摘要（如 `"handle(idx=2, gen=1)"` / `"handle(null)"`，绝不隐式读取可能失效的表项内存）。
2. **用户名义 `struct S<T1..Tn>` 的 `pub`-only 自动合成算法**：
   - **按实例判定与显式覆写优先（对齐 `R03 §1.5 IT-8`）**：若包内对 `S` 的任一目标模式显式编写了 `impl Debug for S<...>`，编译器即停止为 `S` 的全部实例自动合成 `Debug`；
   - **仅归纳 `pub` 字段（并预留 `P-16 v2` `@meta("debug_skip")` 协作）**：令 $F_{\text{all}}$ 为 `S` 声明的全部字段序列，$F_{\text{pub}} = [f \in F_{\text{all}} \mid \text{vis}(f) = \texttt{pub} \land \neg\text{has\_meta}(f, \texttt{"debug\_skip"})]$，$F_{\text{hidden}} = F_{\text{all}} \setminus F_{\text{pub}}$（含模块私有字段、`pkg` 字段及待 [`P-16 v2`](./compile_time_reflection_and_meta_attributes_proposal.md) 落地后标有 `@meta("debug_skip")` 的 `pub` 字段）：
     - **满足性条件**：实例化后的 `S<A1..An>` 自动满足 `Debug`，**当且仅当未定义自定义 `drop` 钩子？不——`Debug` 只读借用 `self`、不复制不析构（与 `Eq`/`Hash` 怕资源句柄按位判等不同），故即使有 `drop` 钩子也不影响只读打印 `pub` 字段！唯一条件是：$F_{\text{pub}}$ 中每个公开字段实例化后的类型均递归满足 `Debug`**；
     - **工程推论**：若 `DbConn` 含有 `pub host: String` 以及私有的 `password: String`、`on_close: heap fn() -> void`（函数闭包不实现 `Debug`），因为私有字段被自动排除，$F_{\text{pub}} = [\texttt{host}]$ 满足 `Debug`，`DbConn` 依然**零样板自动获得安全的 `Debug` 实现**！
   - **输出格式（含隐藏字段省略标记 `, ..`）**：
     - $|F_{\text{all}}| == 0$（真·空结构体）：`"<DeclName> {}"`（如 `"Unit {}"`）；
     - $|F_{\text{pub}}| > 0 \land |F_{\text{hidden}}| == 0$：按声明顺序输出 `"<DeclName> { f1: <debug(v1)>, f2: <debug(v2)> }"`（如 `"Point { x: 10, y: 20 }"`）；
     - $|F_{\text{pub}}| > 0 \land |F_{\text{hidden}}| > 0$：输出公开字段后尾随 `, ..`——`"<DeclName> { host: \"127.0.0.1\", .. }"`；
     - $|F_{\text{pub}}| == 0 \land |F_{\text{hidden}}| > 0$（全私有不透明结构体）：`"<DeclName> { .. }"`（如 `"SecretToken { .. }"`）。
3. **用户名义 `enum E<T1..Tn>` 的自动合成算法**：
   - 枚举变体载荷无可见性修饰符（[`R14` 附录 A `VariantField`](../reference/14_grammar_reference.md)）；当未显式编写 `impl Debug` 且实例化后全体变体的全部载荷类型递归满足 `Debug` 时自动合成：
     - 无载荷变体：`"<EnumName>.<Variant>"`（如 `"Color.Red"`）；
     - 元组变体：`"<EnumName>.<Variant>(<v0>, <v1>)"`（如 `"Color.Rgb(255, 0, 0)"`）；
     - 记录变体：`"<EnumName>.<Variant> { f1: <v1>, f2: <v2> }"`。

#### 3.3.4 `std.fmt` 标准库强类型零分配格式包装器契约

取代 `v1` 的 `{:06x}` / `{:.2}` 字符串暗语，`library/std/fmt/mod.jni`（纯计算层 $\varepsilon = \emptyset$）提供返回栈上轻量值类型（全部实现 `Display`）的类型安全格式适配器，内建类型与用户类型 100% 平权：

```jenny_decl fragment
module std.fmt

// 1. 便捷驱动与零分配流式写入（f"..." 作第 2 参时编译期直接流式下沉，0 中间 String）
pub fn to_string<T: Display>(v: T) -> String
pub fn to_debug_string<T: Debug>(v: T) -> String
pub fn write(out: mut dyn FmtWrite, text: str) -> void ! FmtError
pub fn writeln(out: mut dyn FmtWrite, text: str) -> void ! FmtError

// 2. Debug -> Display 显式桥接包装器（取代 {:?}，用于 f"val={fmt.debug(x)}"）
pub struct DebugAdapter<T: Debug> {
  pub value: T,
}
pub fn debug<T: Debug>(v: T) -> DebugAdapter<T>
impl<T: Debug> Display for DebugAdapter<T> {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}

// 3. 整数进制与零填充包装器（TrivialCopy 栈值，0 分配；负有符号数按同宽补码无符号位模式输出）
pub struct RadixInt<T: Int> {
  pub value: T,
  pub base: u8,
  pub min_width: isize,
  pub upper: bool,
}
pub fn hex<T: Int>(v: T) -> RadixInt<T>
pub fn hex_upper<T: Int>(v: T) -> RadixInt<T>
pub fn hex0<T: Int>(v: T, min_width: isize) -> RadixInt<T>
pub fn hex0_upper<T: Int>(v: T, min_width: isize) -> RadixInt<T>
pub fn bin<T: Int>(v: T) -> RadixInt<T>
pub fn bin0<T: Int>(v: T, min_width: isize) -> RadixInt<T>
pub fn oct<T: Int>(v: T) -> RadixInt<T>
impl<T: Int> Display for RadixInt<T> {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}

// 4. 浮点定点小数位与科学计数法包装器（TrivialCopy 栈值，0 分配；prec 在函数体内硬钳制于 [0, 100]）
pub struct FloatFmt<T: Float> {
  pub value: T,
  pub prec: isize,
  pub mode: u8,
}
pub fn fixed<T: Float>(v: T, prec: isize) -> FloatFmt<T>
pub fn exp<T: Float>(v: T, prec: isize) -> FloatFmt<T>
pub fn exp_upper<T: Float>(v: T, prec: isize) -> FloatFmt<T>
impl<T: Float> Display for FloatFmt<T> {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}

// 5. 通用宽度填充与流式零分配序列/字节连接器（栈视图，0 中间 Vec/String 分配）
pub struct Padded<T: Display> {
  pub value: T,
  pub width: isize,
  pub fill: char,
  pub right_align: bool,
}
pub fn pad_left<T: Display>(v: T, width: isize, fill: char) -> Padded<T>
pub fn pad_right<T: Display>(v: T, width: isize, fill: char) -> Padded<T>
impl<T: Display> Display for Padded<T> {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}

pub struct JoinedSlice<T: Display> {
  pub items: []T,
  pub sep: str,
}
pub fn join<T: Display>(items: []T, sep: str) -> JoinedSlice<T>
impl<T: Display> Display for JoinedSlice<T> {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}

pub struct HexBytes {
  pub bytes: []u8,
  pub upper: bool,
}
pub fn hex_bytes(bytes: []u8) -> HexBytes
pub fn hex_bytes_upper(bytes: []u8) -> HexBytes
impl Display for HexBytes {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}
```

- **与 `P-39` 定容栈缓冲及 `std.io` 的协同**：
  - 在 [`P-39`](./container_extensibility_and_inline_buf_proposal.md) `InlineBuf<u8, N>` 落地后，`std.fmt` 同步提供 `pub struct InlineTextBuf<const N: isize>`（实现 `FmtWrite`、`as_str(self) -> str`，超 `N` 字节返回 `FmtError.CapacityExceeded`），供嵌入式/高频热路径做 **100% 零堆分配格式化**；
  - `std.io` 的 `BufWriter` / `Stdout` 实现或适配 `FmtWrite`，使 `fmt.writeln(mut out, f"id={fmt.hex0(id, 6)}")?` 直接流式刷入 I/O 缓冲。

---

## 4. 正反例实测对照表（现状 vs 落地后）

| 编号 | 用例代码摘要 | 现行基线实测（`develop @ da467a3a`） | 本提案落地后预期行为（检查器 / `jrt` & C99） |
| :-: | :--- | :--- | :--- |
| **C-01** | `` val s: literal = `C:\dir\"a"\``ok``` `` | ❌ `check` 报 `E0105_JN_PARSE_ERROR`（`无法识别的字符 "`"`） | ✅ 零诊断通过，静态类型为 `literal`，内容为 `` C:\dir\"a"\`ok` ``，0 运行期分配 |
| **C-02** | 多行 `` `...` `` 闭合 `` ` `` 在第 4 列，中间某非空行仅缩进 2 格 | ❌ `check` 报 `E0105` | ❌ `check` 精准报词法诊断 **`E0119_MULTILINE_STRING_INDENT`**，指出缩进不足行号与基准列 |
| **C-03** | `val s = f"User {name} (id={fmt.hex0(42, 6)})"` | ❌ `check` 报 `E0347`（`f` 未声明）+ `E0336` | ✅ 零诊断通过（免 `: String` 标注），双后端运行得 `"User Alice (id=00002a)"` |
| **C-04** | `` f`{{"id": {id}, "path": "C:\tmp"}}` ``（`id = 7`） | ❌ `check` 报 `E0347` + `E0105` | ✅ 零诊断通过，双写 `{{`/`}}` 产出字面 `{`/`}`、`\` 免转义，运行得 `{"id": 7, "path": "C:\tmp"}` |
| **C-05** | `pub struct DbConn { pub host: String, pwd: String }`；调 `f"{conn}"` | ❌ `check` 报 `E0347` | ❌ `check` 静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（`DbConn` 未实现 `Display`，`fixRecipe` 提示改用 `{fmt.debug(conn)}`），阻断业务输出误打内部对象 |
| **C-06** | 同上 `DbConn { host: "db.local", pwd: "s3cr3t" }`（甚至另含私有 `cb: heap fn() -> void`）；调 `f"{fmt.debug(conn)}"` | ❌ `check` 报 `E0347` | ✅ 零诊断自动合成 `pub`-only `Debug`，双后端运行得 **`"DbConn { host: \"db.local\", .. }"`**（`pwd` 绝不泄露，私有不可 `Debug` 字段不阻塞合成） |
| **C-07** | `val e: StrError = StrError.InvalidUtf8`；调 `f"err: {e}"` | ❌ `check` 报 `E0347` | ✅ 零诊断通过，自动委托 `R04` `e.format()` 输出 `"err: byte sequence is not valid UTF-8"`；若手写 `impl Display for StrError` 报 `E0513`/`E0218` |
| **C-08** | `var b = StringBuf.from_str("hi"); val v: str = b.as_str(); b.push_str("!")`（后续仍读 `v`） | ❌ `StringBuf` 未声明（`E0347`） | ❌ `check` 静态报 **`E0202_VIEW_INVALIDATION`**（`v` 借用 `Place(b)` 存活期内冻结 `b`）；不持有活跃视图时 `b.into_string()` $O(1)$ 零拷贝返回 `"hi!"` |
| **C-09** | `var b = StringBuf.from_str("é"); val r = b.truncate(1)` | ❌ `StringBuf` 未声明（`E0347`） | ✅ `check` 通过，运行期 `1` 非 UTF-8 码点边界，返回 **`err(StrError.InvalidUtf8Boundary)`** 且 `b.as_str() == "é"` 完好无损 |
| **C-10** | `var sb: InlineTextBuf<16> = InlineTextBuf.new(); fmt.write(mut sb, f"v={12345}")?` | ❌ 未声明（`E0347`） | ✅ 编译期流式下沉直写栈缓冲，`JrtProfiler` / `--rt-audit=alloc` 实测 **`allocs == 0`**，超 16B 时精确返回 `err(FmtError.CapacityExceeded)` |

---

## 5. 落地触点清单与新增诊断码登记

### 5.1 新增诊断码（[`R15` §2](../reference/15_diagnostics_registry.md)，零现行码号冲突）

已全量核查 `R15` 及全部活跃提案（`E0101`–`E0118` 已占用，`E0119` 空闲），本提案**仅新增 1 个编译期词法诊断码**（其余语法错误复用 `E0105`，`Display` 约束不满足复用 `E0515`，`error` 禁手写 `Display` 复用 `E0218`/`E0513`）：

| 码 | 全名 | 级别 | 状态 | 定义处 | 判定 |
| :--- | :--- | :-: | :--- | :--- | :--- |
| `E0119` | `E0119_MULTILINE_STRING_INDENT` | E | 已分配 *(拍板后登记)* | `R14 §1.6` | 多行反引号字符串（`` `...` `` 或 `` f`...` ``）中某非空正文行的前导空白未以独占一行的闭合 `` ` `` 前导空白为精确前缀（缩进不足或 Space/Tab 混用不一致） |

### 5.2 全链路触点清单

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **正式规范卷** | [`R01` §2](../reference/01_declarations_expressions_and_control_flow.md)<br>[`R02` §3](../reference/02_type_system.md)<br>[`R03` §1.2、§1.5](../reference/03_traits_and_generics.md)<br>[`R04` §1.1、§2.3](../reference/04_errors_and_effects.md)<br>[`R05` §7.3](../reference/05_modules_blueprints_and_stdlib_surface.md)<br>[`R14` §1.6、附录 A](../reference/14_grammar_reference.md)<br>[`R15` §2](../reference/15_diagnostics_registry.md)<br>[`R17`](../reference/17_builtins_registry.md) & [`RT-Vol.1`](../runtime/01_allocator_and_string_rt.md) | 1. `R14` §1.6 与附录 A 补齐反引号串 `RawStringLit`、`InterpStringExpr` 产生式及缩进剥离规则（销项 §1.6 #5），运行 `grammar-sync`；<br>2. `R15` §2 登记 `E0119_MULTILINE_STRING_INDENT`，运行 `diag-sync`；<br>3. `R02 §3` / `R05 §7.3` / `RT-Vol.1` 增补 `StringBuf` $3P$ 布局与 `ptr - 8` 零拷贝冻结契约；<br>4. `R03 §1.2` 增补 `FmtWrite`、`Display`（不自动合成）与 `Debug`（`pub`-only 自动合成算法）矩阵；`R04 §1.1` 增补 `error` / `AnyError` 自动实现 `Display` 与禁覆写条款。 |
| **内建蓝图真值源** | `library/builtin/string.jni`<br>`library/builtin/marker.jni`<br>`library/builtin/scalars.jni`<br>`library/builtin/{vec,slots,domains,arena}.jni` | 1. `marker.jni` 登记 `FmtError`、`FmtWrite`、`Display`、`Debug` 及 `Ordering`/`FaultCode` 的 `Debug`；<br>2. `string.jni` 登记 `StringBuf` 及其方法与 Trait 实现，补 `String`/`str`/`literal` 的 `Display` + `Debug`；<br>3. 其余内建 `.jni` 为各标量、切片、数组、可空、容器、句柄补齐 `impl Display` / `impl Debug` 声明并运行 `builtin-sync`。 |
| **编译器前端与语义层** | `compiler/src/frontend/lexer.ts`<br>`compiler/src/frontend/rd_parser.ts`<br>`compiler/src/core/{ast,lower}.ts`<br>`compiler/src/resolve/resolver.ts`<br>`compiler/src/verify/decl_check/{bounds,check,synth,codes}.ts`<br>`compiler/src/verify/{borrow_cfg/build,ownership_checker,effect_inferencer}.ts` | 1. `lexer.ts` 实现 `` `...` ``（```` `` ```` 转义 + 多行缩进剥离 + `E0119`）与 `f"..."` / `` f`...` `` 嵌套插值词法栈；<br>2. `rd_parser.ts` / `core` 解析并去糖或定型 `InterpStringExpr`（0 槽退化 `literal`、多槽定型 `String`、逐槽校验 `T: Display` 并给 `fmt.debug` 修复处方、`fmt.write(mut out, f"...")` 流式直写识别）；<br>3. `bounds.ts` 实现 `Debug` 的 `pub`-only 结构化自动合成判定（对齐 `IT-8`）；`effect_inferencer.ts` 计入插值槽 `boundCalls: [(T, Display, fmt_display)]`。 |
| **双后端与运行时** | `compiler/runtime/jrt.ts` & `backend/js/gen.ts`<br>`runtime/c99/` & `compiler/src/backend/{lower,c99}/` | 1. `jrt` 与 `libjenny_rt` 实现 `StringBuf`（C99 真实 `ptr - 8` `JnStringHeader` 原地冻结、`jrt` 视图代际冻结对齐 `E0202`/`EXCLUSIVE_VIOLATION`）；<br>2. 双后端发射内建类型与名义 `struct`（`pub`-only + `, ..`）/`enum` 的 `Display` 与 `Debug` 实现，通过 `E50` 32/64 位双后端差分。 |
| **标准库与知识包** | `library/std/fmt/mod.{jni,jn}`<br>`library/std/str/`（`pub type StringBuilder = StringBuf`）<br>`.agents/skills/jenny-coding/` | 冻结 `std.fmt` 蓝图（`RadixInt`/`FloatFmt`/`Padded`/`JoinedSlice`/`HexBytes`/`DebugAdapter` 及 `P-39` 后的 `InlineTextBuf<N>`），同步更新 `P-36` `StringBuilder` 口径与 `jenny-coding` Skill。 |

---

## 6. 分步实施拆分

为控制单切片变更半径并与 `M0.3.1` 其他特性正交推进，拆分为 **3 个递进切片**：

1. **切片 `P06-1`（纯词法/语法静态字面量先行，零运行时与标准库耦合）**：
   - 落地反引号单/多行免转义字面量 `` `...` ``（含 ```` `` ```` 转义、CRLF 归一化、闭合 `` ` `` 列缩进剥离与 `E0119_MULTILINE_STRING_INDENT`），同步更新 `R14`、`R15`、生成物、打印器往返测试与词法/语料正反例；
2. **切片 `P06-2`（内建 `StringBuf`、`FmtWrite`/`Display`/`pub`-only `Debug` 与 `f"..."` / `` f`...` `` 双后端闭环）**：
   - 同批落地 `library/builtin/*.jni`、`R01`–`R05`/`R17`/`RT-Vol.1`、插值词法栈与定型脱糖、`pub`-only `Debug` 自动合成、`jrt` + `C99`（64/32 位）双后端代码生成与 `E50` 黄金差分；
3. **切片 `P06-3`（`std.fmt` 正式版蓝图人工冻结与实现 + `InlineTextBuf<N>` 联动）**：
   - 按 [`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 批次 S2b 人工精雕冻结 `library/std/fmt/mod.jni`（含 `fmt.write` 编译期流式下沉与 `P-39` 合入后的 `InlineTextBuf<N>`），经 `frozen_jni` 双后端 + `max_allocs = 0` 门禁交付 `std.fmt`。

---

## 7. 回测反查（对照 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

- 触及 [`R14`（词法、文法产生式与往返打印）](../reference/14_grammar_reference.md)：必跑 **`E1`（`grammar-check`）、`E4`、`E5`、`E6`（词法与 `fence_extractor`）、`E8`（AST 打印往返）、`E12`、`E13`、`E15`（`spec_audit` 17 章零债门禁）**；
- 触及 [`R15`（新增 `E0119`）](../reference/15_diagnostics_registry.md)：必跑 **`E2`（`diag-check`）、`E11`（计数快照）、`E16`（新增 `E0119-N*`/`P*` 语料）**；
- 触及 [`R09`（`StringBuf.as_str`/`as_bytes` `ret_view = "selfPlace"` 与 `mut dyn FmtWrite` 独占借用封锁）](../reference/09_views_and_origin.md) 及 [`R02` §3（地址稳定与 RC 头同构）](../reference/02_type_system.md)：反查公理 **`A1`、`A3`、`A4`、`A5`、`A6`、`A7`、`A12`、`A16`**，必跑 **`E14`（35 号公理语料）、`E23`（参考执行差分）、`E24`（差分 Fuzz）、`E27`（视图逃逸矩阵）、`E28`（类型矩阵）**；
- 触及 [`library/builtin/*.jni` 与谓词封闭表 `StringBuf` `UniqueMove ∧ NeedsDrop ∧ Send ∧ Sync`](../reference/17_builtins_registry.md)：反查公理 **`A1`、`A12`、`A14`**，必跑 **`E9`、`E25`、`E26`（`builtin-check`）、`E42`（`formal_check.ts`）**；
- 触及 C99 原生运行时与代码生成：必跑 **`E48`（C99 runtime 64/32 位单测）、`E49`（ABI 布局对账）、`E50`（`jrt ↔ C99` 双后端黄金差分）**。

---

## 8. 待裁定项汇总（主轴已按 2026-12-09 用户确认锁定，余 5 项边界细则供评审拍板）

> **2026-12-09 用户已预确认锁定的三大主轴**：
> 1. 调用点采用 **`f"..."` / `` f`...` `` + `{expr}` 零暗语表达式插值**（字面花括号双写 `{{`/`}}`）+ `std.fmt` 强类型包装器 + 链式底层双轨；
> 2. 多行与免转义统一为 **`` `...` `` 反引号字面量**（字面反引号双写 ```` `` ````，取消 `"""..."""` 与 `r"..."`/`r#"..."#`）；
> 3. 拆分 **`Display`（显式）与 `Debug`（全 `struct` 自动合成，仅输出 `pub` 字段，手写 `impl Debug` 可覆写）**。

以下 5 项实施边界细则供独立评审核对与整案拍板：

| 编号 | 边界议题 | 备选方案与推荐建议 |
| :-: | :--- | :--- |
| **`P06-Q1`** | **`struct` 自动合成 `Debug` 跳过非 `pub` 字段时的尾随省略提示** | • **方案 A（推荐）**：当 `struct` 存在至少 1 个未输出的非 `pub` 字段（模块私有或 `pkg`）时，输出尾随 `, ..`（如 `DbConn { host: "db", .. }`；全私有字段输出 `Secret { .. }`；无隐藏字段输出 `Point { x: 1, y: 2 }`），让排错者明确知晓有内部字段被隐藏，不把全私有句柄误读为空结构体。<br>• **方案 B**：不输出 `, ..`，全私有字段直接输出 `Secret {}`。 |
| **`P06-Q2`** | **`Display` 是否内建携带默认方法 `to_string(self) -> String`** | • **方案 A（推荐）**：在 `Display` trait 上声明内建默认方法 `fn to_string(self) -> String`，使任何编写了 `impl Display for MyType` 的类型及 `<T: Display>` 泛型形参**零额外 `import` 直接支持 `x.to_string()`**（且不影响 `dyn Display` 对象安全）。<br>• **方案 B**：`Display` 仅含 `fmt_display`，转 `String` 统一写 `f"{x}"` 或 `std.fmt.to_string(x)`。 |
| **`P06-Q3`** | **`error` 类型与 `Display` 的覆写边界（对齐 `R04 §2.3`）** | • **方案 A（推荐）**：全体 `error` 与 `AnyError` 内建自动实现 `Display`（流式输出 `R04` `self.format()` 错误链 `outer: inner`），**禁止在 `error` 上手写 `impl Display`（报 `E0218`）**，定制单层错误消息继续走唯一入口 `impl MyError { pub fn message(self) -> String }`，确保 `e.format()` 与 `f"{e}"` 100% 一致。<br>• **方案 B**：允许 `error` 单独手写 `impl Display` 偏离 `e.format()`。 |
| **`P06-Q4`** | **`StringBuf` 与 `P-36` `StringBuilder` 的命名与去重** | • **方案 A（推荐）**：内建真值源定名为 `StringBuf`（与 `SlotBuf`、`InlineBuf` 命名家族一致），在 `std.str` 导出透明别名 `pub type StringBuilder = StringBuf`，并废除 `P-36 §4.2.4` 基于 `Vec<u8>` 二次拷贝的独立实现。<br>• **方案 B**：内建类型直接命名为 `StringBuilder`。 |
| **`P06-Q5`** | **有符号负整数在 `fmt.hex` / `fmt.bin` / `fmt.oct` 下的输出语义** | • **方案 A（推荐）**：按该有符号整数**同位宽补码无符号位模式**输出（如 `i8 { -1 }` 的 `fmt.hex` 输出 `"ff"`，对齐 Rust `{:x}` 与系统调试直觉；若需带负号绝对值十六进制可写 `if x < 0 ...` 或 `x.unsigned_abs()`）。<br>• **方案 B**：负有符号数前置 `"-"` 号输出绝对值进制（如 `"-1"`）。 |

---

## 附录 A：`v1 → v2` 修订对账表（2026-12-09）

| 来源编号 | 原问题 / 架构裁定摘要 | `v2` 处置方式与对应章节 |
| :--- | :--- | :--- |
| **评审 `B1` (`X1`)** | `v1` 拟用诊断码 `E0112`、`E0341`、`E0342`、`E0343` 全部与现行 `R15` 已登记码冲突 | **已彻底解决（§5.1）**：废除 `str.fmt` 与 `{:...}` 暗语后无需原 3 个 `E034x` 码；多行缩进违例改配全仓空闲码 **`E0119_MULTILINE_STRING_INDENT`**，`Display` 不满足复用现行 `E0515`。 |
| **评审 `M1`** | `v1` 解糖示例写 `own __b.into_string()` 不合法（触发 `W0203` / 违反接收者移交规则） | **已修正（§3.1.2 第 4 条）**：改为 `__buf.into_string()`（方法签名 `own self` 按 `R08 §2.5` 自动消费具名位置 `__buf`）。 |
| **评审 `M2`** | 未规定与 `R04` 不可覆写 `error.format()` 的关系；`str.fmt` 把原语类型名当宿主未进内建表 | **已彻底解决（§3.1.2、§3.3.2、`P06-Q3`）**：彻底废除伪方法 `str.fmt(...)`；全体 `error` 与 `AnyError` 内建实现 `Display` 并严格桥接 `R04` 错误链 `self.format()`，禁止手写 `impl Display` 分叉（报 `E0218`）。 |
| **评审 `M3` (`X4`)** | `v1` 尺寸参数用 `i64`（未切 `isize`），且 `(is_ascii << 63)` 写死 64 位 | **已修正（§3.2.1–§3.2.2）**：全部长度、容量、宽度、精度统一为 **`isize`**；位域按目标字长位宽 $W = 8P \in \{32, 64\}$ 参数化为 `bit (W - 1)`（`is_ascii`）与 `bit (W - 2)`（`is_rc`）。 |
| **用户裁定 #1** | 废除 `str.fmt` 与 `{:06x}` 暗语，采用 `f` + `{expr}` 零暗语插值 + 强类型包装器 | **已落地（§3.1.2、§3.3.4）**：确立 `f"..."` / `` f`...` `` + `{expr}`（`{{`/`}}` 转义）+ `std.fmt` 栈值包装器 + `fmt.write(mut out, f"...")` 零分配流式下沉。 |
| **用户裁定 #2** | 拆分 `Display` 与 `Debug`；所有 `struct` 自动合成 `Debug`，但仅输出 `pub` 字段，手写 `impl Debug` 可覆写 | **已落地（§3.3.1–§3.3.3）**：方法名错开为 `fmt_display` / `fmt_debug`（防 `R03 IT-4(d)` `E0317`）；`Display` 禁用户结构体自动合成；`Debug` 按 `pub` 字段归纳自动合成并隐藏非 `pub` 字段（尾随 `, ..`）。 |
| **用户裁定 #3** | 统一多行与免转义字符串为反引号 `` `...` ``，内部字面 `` ` `` 用 ```` `` ```` 转义 | **已落地（§3.1.1）**：取消 `"""..."""` 与 `r"..."`/`r#"..."#`，收敛为 `"..."` 与 `` `...` `` × 可选 `f` 的 $2 \times 2$ 矩阵，给出 LL(1) 双反引号扫描、CRLF 归一化与闭合 `` ` `` 列缩进剥离算法。 |
| **架构协同** | 解绑 `Format(mut StringBuf)` 堆锁定，消除与 `P-36` `Vec<u8>` `StringBuilder` 的路线冲突 | **已落地（§3.2、§3.3.1、`P06-Q4`）**：引入 `out: mut dyn FmtWrite` 统一贯通 `StringBuf`（$O(1)$ `as_str` + $O(1)$ `into_string`）、`InlineTextBuf<N>`（0 堆分配）与 `std.io.Write`，在 `std.str` 以 `type StringBuilder = StringBuf` 合流。 |

---

## 附录 B：独立红队评审报告（claude-acceptance，2026-12-11）

> **评审单**：[`T-20261211-p06v2-p23b-proposals-review`](../../../handoff/T-20261211-p06v2-p23b-proposals-review.md)；**评审基线**：`develop @ df7d0c6eb`（本附录之外正文未改动）；**评审方**：`claude-acceptance`（非提案作者）。
> **口径**：按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步分 Blocker / Major / Minor；凡称“实测”者均为本评审在基线上用 `node compiler/src/jenny.ts check` 跑出的结果，探针源码列于 B.5。用户 2026-12-09 预确认的三大主轴（$2\times2$ 字面量、`FmtWrite` 流式 + 零拷贝 `StringBuf`、`Display` / `pub`-only `Debug` 分离）本评审**不复议**，只核验落到细则后的可实现性与一致性。

### B.1 总体结论

**需修订后再拍板。** 共 **Blocker 2 / Major 8 / Minor 9**，另新增待裁定项 `P06-Q6`～`Q11`。

- 主轴方向成立：反引号与 `f` 前缀在现行词法中确实空闲（§1.3 探针 B1/B2/B3 复现一致），`E0119` 全仓空闲，`fmt_display` / `fmt_debug` 错名确实避开 `R03 §1.5 IT-4(d)`。
- 但两处会直接让核心用例跑不起来：**`f"..."` 定型为 `String` 而现行 `String` 不能进 `str` 形参**（`println(f"...")`、`fmt.write` 非下沉路径全部类型错误，B-1）；**`into_string` 在 `cap > len` 时与运行时按 `8 + len` 释放的契约冲突**，审计模式下必然 `abort`（B-2）。插值脱糖每次都按估算容量分配，所以 B-2 是常态，不是边角情形。
- 其余 Major 集中在：`Display.to_string` / `FmtWrite.write_char` 默认体没有承载机制且与现行固有方法交叠；插值槽错误通道未定义；`fmt.write` 下沉语义与普通调用不等价；`std.fmt` 包装器在泛型 `UniqueMove` 上写不出来（实测 `E0211`）；`R01 §1.1` 规则一未放行 `f"..."`；`Debug` 自动合成缺 `gc`/`fn`/`dyn` 等列且 `enum` 载荷绕过私有化；多行插值与缩进剥离的交互未定义。

### B.2 Blocker

#### B-1　`f"..."` 定型为 `String`，但现行语言没有 `String → str` 隐式转换，`println(f"...")` 与 `fmt.write` 非下沉路径均为类型错误

- **证据**：
  - `library/std/io/mod.jni:12-16`：`print(s: str)` / `println(s: str)` / `eprintln(s: str)`；提案 §3.3.4 `std.fmt.write(out: mut dyn FmtWrite, text: str)` / `writeln(..., text: str)`。
  - 实测：`println(w.to_string())` 报 `E0345_TYPE_MISMATCH`“第 1 个实参：`String` 不能进入 `str` 位置”，修复提示要求写 `.as_str()`（MEMORY §3.1 亦记“废除 `String ↔ str` 隐式转换（保留 `literal → str`/`String`）”）。
  - §3.1.2 第 3 条规定 $m \ge 1$ 槽时类型恒为 `String`。
- **后果**：
  1. 最常见的写法 `println(f"id={id}")` 报 `E0345`，只能写 `println(f"id={id}".as_str())`。这依赖 `Temp_stmt` 视图（R09 §3.5），能编译，但 A 维“显著降低心智负担”的主张不成立。
  2. `fmt.write(mut out, f"...")` 能编译**仅仅因为**有 §3.1.2 第 5 条的编译期下沉特判。只要不命中特判（别名导入 `import std.fmt.{write as w}`、先 `val s = f"..."` 再 `fmt.write(mut out, s)`、第 2 参是运行期 `String`），就立刻退化为 `String → str` 类型错误。这等于让一个**普通函数签名**的合法性依赖一条语法特判，违背单一真值源：`.jni` 签名写的是 `str`，实际可接受的实参却由编译器另行决定。
- **修订要求（任选其一写成规范，并列入 `P06-Q6`）**：
  - **方案 ①（推荐）**：规定插值字面量**按期望类型定型**。期望类型为 `str` 时（实参、`val x: str = …`），产出 `Temp_stmt` 来源的 `str` 视图（语句末释放，语义同 `f"…".as_str()`）；其余位置定型为 `String`。这样 `println(f"…")` 与 `fmt.write(out, f"…")` 的普通路径都能编译，下沉只是**不改变语义**的优化。
  - **方案 ②**：`std.io.print*` 与 `std.fmt.write*` 改为接收 `text: dyn Display`（或泛型 `<T: Display>`），把 `f"…"` 当普通 `String` 值传入。
  - 两案都要同步修订 C-03、C-10 与 §3.1.2 第 5 条的识别规则（见 M-4）。

#### B-2　`StringBuf.into_string` 原地冻结与 `String` 释放契约冲突：运行时按 `8 + byte_len` 释放，审计模式比对尺寸后 `abort`

- **证据**：
  - [`RT-Vol.1` §2.2](../runtime/01_allocator_and_string_rt.md) 的 `__jn_str_release` 在 `rc` 归零时调用 `__jn_free(hdr, 8u + byte_len, 8u)`，尺寸取自 `meta` 的 `byte_len`。
  - 提案 §3.2.1 规定堆块“总分配 `8 + cap` 字节”，`into_string` 直接复用该块，不收缩。
  - `runtime/c99/rt_core.c:505-535`：`audit_record_free` 发现释放尺寸与登记尺寸不一致时，打印“free layout mismatch”并 `abort()`。
  - [`RT-Vol.1` §2.3](../runtime/01_allocator_and_string_rt.md) 已收录同一冻结算法，同样没有处理 `cap`。这是现行专卷的既有缺口，本提案原样继承。
- **后果**：§3.1.2 第 4 条的脱糖用 `with_capacity(C_static + C_est)` 估算容量，绝大多数情况下 `cap > len`。因此在 `--rt-audit=alloc` 下（`E48` / `E50` 门禁会用到），**几乎每个 `f"…"` 的结果 `String` 在释放时都会触发 `abort`**。在按尺寸分桶的分配器上则是堆元数据损坏。C-08、C-10 的“0 分配 / `O(1)`”实测预期都建立在这个错误前提上。
- **修订要求**（列入 `P06-Q11`）：
  - **推荐**：`into_string` 在 `cap != len` 时先调用 `__jn_try_realloc(hdr, 8 + cap, 8 + len, 8)` 收缩，再冻结。如实改写 C 维主张：“`cap == len` 时 $O(1)$ 零拷贝；否则一次收缩 `realloc`（通常原地，不保证）”。
  - **备选**：改 `String` 释放契约，让 `rc` 头携带块尺寸。但 `ptr - 8` 头已被 `{ rc, hash_cache }` 占满，必须动 `RT-Vol.1` 布局，代价过大，不推荐。
  - 同批修订 `RT-Vol.1` §2.3 第 2 条。§3.2.1 第 4 条“若调用方希望回收多余尾部预留内存，可先显式调用 `shrink_to_fit()`”应改为**由实现强制完成**，不能交给调用方选择。

### B.3 Major

#### M-1　`Display.to_string` 没有默认体承载机制，且与 20 余处现行固有 `to_string` 交叠

- **证据**：
  - `library/builtin/marker.jni:130-153` 中现行内建 trait（`Eq`/`Ord`/`Hash`/`Default`/`Clone`）都只有无体签名，`.jni` 内建蓝图没有写默认方法体的先例或属性。提案 §3.3.1 的 `pub trait Display { fn fmt_display(...); fn to_string(self) -> String }` 两个成员都**无体**，按 `R03 §1.5 IT-4` 的提供者次序就是“必须实现的方法”，与下方注释“由内建默认方法体提供”矛盾。
  - 现行固有 `to_string(self) -> String` 已覆盖 10 个整数、`f32`/`f64`/`bool`/`char`（`scalars.jni:94-525`），`String`/`str`/`literal`（`string.jni:46/55/72`），`[]T`/`mut []T`（`scalars.jni:540/552`）和 `Vec<T>`（`vec.jni:35`）。提案 §3.2.2 又给 `StringBuf` 写了固有 `to_string`。
  - 实测（探针 q3）：同一类型既有固有 `to_s`，又有 trait 默认体 `to_s` 时，`check` **静默通过**，按 IT-4 提供者次序②取固有方法，不报 `E0317`。
- **后果**：
  1. 不报冲突，但会**静默分叉**：用户可以同时写 `impl Display for P` 和固有 `fn to_string`，两者输出不同，`f"{p}"` 与 `p.to_string()` 就不一致。
  2. `[]T` / `mut []T` / `Vec<T>` 现有固有 `to_string`，但按 §3.3.2 它们**不实现 `Display`**，只实现 `Debug`（带引号、转义）。现行 `to_string` 的输出格式与新 `Debug` 格式是什么关系，提案没有交代。
- **修订要求**（`P06-Q2`）：
  - 明确默认体的承载方式：新增 R16 属性（如 `@builtin(builtin_default)`）并纳入 `builtin-sync`，或规定由编译器合成（类似 `Eq`/`Hash` 的自动合成），把触点写进 §5.2；
  - 增加规范条款：**内建类型的固有 `to_string` 输出必须与其 `fmt_display` 逐字节一致**（由 `E50` 差分覆盖）；**用户类型同时提供固有 `to_string` 与 `impl Display` 时报 `E0317`**，或至少给出警告；
  - 裁定 `[]T` / `mut []T` / `Vec<T>` 现行 `to_string` 的去留：保留为 `Debug` 格式，或退役后改走 `fmt.debug`。

#### M-2　`FmtWrite.write_char` 默认体自相矛盾：堆分配、静默吞错、调用点 `mut` 多写

- **证据**：§3.3.1 代码块写的是 `val s: String = String.from_utf8(tmp[0..n]) catch { return }`。
  - `String.from_utf8` 是堆分配函数（`string.jni:104`，返回 `String ! StrError`），与注释“0 堆分配”矛盾；
  - `catch { return }` 位于返回 `void ! FmtError` 的函数里，等于**静默返回 `ok`**，吞掉了本应不可能发生的错误；
  - `c.encode_utf8(mut tmp.as_mut_slice())`：`as_mut_slice()` 已经产出独占视图 `mut []u8`，再写 `mut` 命中 R15 `E0106` 的“已有独占视图 `mut []T` 传入同类形参多写 `mut`”（`P-38` Q3）。
- **修订要求**：把 `write_char` 改为必须实现的方法，各内建实现在运行时零分配完成；或新增内建零拷贝视图构造（如 `@builtin(builtin_fn, ret_view = "selfPlace")` 的 `char.encode_utf8_str(self, dst: mut []u8) -> str`）。同时去掉 `catch { return }` 与多写的 `mut`。默认体的承载问题与 M-1 一并解决。

#### M-3　插值槽的 `FmtError` 通道未定义，脱糖调用了蓝图中不存在的方法

- **证据**：
  - §3.1.2 第 4 条脱糖用 `__buf.write_display(e_k)`，但 §3.2.2 的 `StringBuf` 蓝图里没有 `write_display`。若它是泛型方法 `write_display<T: Display>`，就要登记进 `string.jni`；若它代表 `e_k.fmt_display(mut __buf)`，后者返回 `void ! FmtError`。
  - 正文只说“内存缓冲不可失败”，但 `Display` 的 trait 契约**不禁止**用户实现返回 `err`：例如在 `fmt_display` 内部先写入一个 `InlineTextBuf<8>` 再转发、透传其 `CapacityExceeded`，或者直接 `return err(FmtError.SinkFailed)`。`Display.to_string` 默认体也有同样的问题。
- **修订要求**（`P06-Q7`）：从下列语义中三选一写成规范：
  - (a) 槽位 `err` 触发可恢复故障（新故障名，或复用 `FAULT_DURING_…` 族）；
  - (b) 截断当前槽、继续拼接，并留下可观测标记；
  - (c) 含槽的 `f"…"` 定型为 `String ! FmtError`，但会伤 A 维。
  - **推荐 (a)**，并在 `R03` 写明“`fmt_display` 写入内存汇聚器时不应返回 `err`”是实现义务。脱糖示意改为对 `e_k.fmt_display(mut __buf)` 的直接调用，并标明错误处置。

#### M-4　`fmt.write` 编译期下沉与普通调用语义不等价，识别规则未定

- **证据**：§3.1.2 第 5 条的下沉块内部写 `__w.write_str(s_0)?`，而 `?` 的作用是**从外层函数**传播错误，不是让 `fmt.write(...)` 表达式取 `err` 值。
- **后果**：
  1. 用户写 `fmt.write(mut out, f"…") catch { … }` 时，下沉块里的 `?` 已经把错误抛出外层函数，`catch` 接不住；外层函数的错误域还必须含 `FmtError`，否则 `?` 本身就是类型错误。
  2. 下沉路径中第 $k$ 段写失败后，后续槽 $e_{k+1..}$ **不再求值**；普通路径（先用 `StringBuf` 拼完）则全部求值。同一源码的副作用取决于是否命中优化。
  3. 识别依据没有定义：按规范路径 `std.fmt.write`？按 `@builtin` 标记？别名导入与成员导入是否生效？
  4. `out` 已是 `mut dyn FmtWrite` 形参时，示例 `fmt.writeln(mut out, …)` 多写了 `mut`，命中 `E0106`（`P-38` Q3）。
- **修订要求**（`P06-Q8`）：
  - 下沉块应写成**值为 `void ! FmtError` 的块表达式**，错误作为块值产出，不用 `?`；
  - 规定在两条路径上，各槽**先全部按左到右求值，再写出**；或者规定下沉路径的短路语义是规范语义，非下沉路径必须与之等价；
  - 识别依据用 R16 属性登记（如 `@builtin(fmt_sink)` 附着在 `std.fmt.write`/`writeln` 上），按名字解析后的声明身份判定，与导入写法无关；
  - 示例中的 `mut` 按 `P-38` Q3 修正。

#### M-5　`std.fmt` 的 `DebugAdapter<T>` / `Padded<T>` 按值存放借用形参，泛型定义处即报 `E0211`，C-06 跑不通

- **证据**：
  - §3.3.4 为 `pub fn debug<T: Debug>(v: T) -> DebugAdapter<T>`（字段 `pub value: T`）和 `pad_left<T: Display>(v: T, …) -> Padded<T>` 两个签名，形参都是默认只读借用。
  - 实测（探针 q2）：`pub fn mk<T>(v: T) -> A<T> { return A<T> { value: v } }` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`。
  - C-06 中的 `DbConn` 含私有 `cb: heap fn() -> void`，属于 `UniqueMove`，`fmt.debug(conn)` 无法按值装入适配器。
- **修订要求**：改为**视图适配器**：`pub struct DebugAdapter { pub value: dyn Debug }` + `pub fn debug(v: dyn Debug) -> DebugAdapter`，`Padded` 同理改用 `dyn Display`。按 `R09 §1.2`，含 `dyn` 字段的结构体自动成为栈视图，返回值的 `Origin` 为 `In(v)`。实测（探针 q4）同形写法 `check` 0 诊断。`RadixInt<T: Int>` / `FloatFmt<T: Float>` 的元素都是 `TrivialCopy`，不受影响。

#### M-6　`val msg = f"hi {name}"` 免标注与 `R01 §1.1` 规则一冲突，触点清单漏列

- **证据**：
  - `R01 §1.1` 规则一把免标注的初始化式**封闭列举为六种名义构造**，并明说“裸字面量……都须标注，违者报 `E0311`”。
  - 实测（探针 q1）：`val s = "abc"` 报 `E0311_DECL_TYPE_NOT_VISIBLE`。
  - §3.1.2 第 3 条却称 `f"…"` “满足 R01 §1 声明处类型可见规则，免写 `: String` 标注”，§5.2 触点清单也只列了 `R01 §2`。
- **后果**：按现行规则，提案的说法不成立。如果要放行，就需要新增第七种形态。而且放行后，`val a = "x"` 要标注、`val b = f"x{y}"` 不用标注，违反同一原则。
- **修订要求**（`P06-Q9`）：
  - **推荐**：保持规则一不变，`f"…"` 照样须标注，并删除免标注的说法；
  - 若坚持放行，就把“插值字面量（$m \ge 1$）”作为第七种形态写进 `R01 §1.1`，同时说明为什么 `"…"` 仍须标注；0 槽 `f"…"` 退化为 `literal` 时也须标注，否则同一行文字的标注要求会随槽数变化。

#### M-7　`Debug` 自动合成矩阵不全，`enum` 载荷绕过私有化，递归与 `gc` 环未处理

- **证据**：§3.3.3 第 1 条的内建矩阵列了 `heap T`、`handle T`、`arena` 族，但**没有** `gc T` / `gc(weak) T`、`shared`、`raw`、`fn(...)` / `heap fn` / `gc fn`、`dyn Trait` / `heap dyn` / `gc dyn`、`borrow T` guard、`handle(own) T`，也没有 `SlotBuf` / `InlineBuf` 等内建容器。
- **后果**：
  1. `gc T` 若照 `heap T` 输出内层，在 `R13` `cyclic` 策略允许的环上会**无限递归直至栈溢出**。即使无环，长 `heap` 链表（$10^6$ 节点）也会让递归式 `Debug` 爆栈。
  2. `enum` 变体载荷没有可见性修饰（§3.3.3 第 3 条），`enum Credential { Password(String) }` 会被自动合成的 `Debug` 原样打出口令，与第 2 条“从类型层根除凭据外泄”的主张矛盾。具名 `error` 的载荷同理。
  3. 自引用类型（`struct Node { pub next: heap Node? }`）的满足性是递归谓词，要写明取最大不动点（共归纳）判定，并与现行 `Eq`/`Hash` 自动合成的递归处理对齐。
- **修订要求**（`P06-Q10`）：
  - 补全矩阵。推荐 `gc` / `raw` / `fn` / `dyn` / `shared` 一律输出**不解引用、不含地址的确定性摘要**，如 `"gc(..)"`、`"fn(..)"`，以保持 `jrt ↔ C99` 黄金差分逐字节一致；
  - 给 `enum` 定一条载荷规则：例如仅当 `enum` 为 `pub` 且在 `.jni` 中公开全部变体时才自动合成，否则输出 `"E.Variant(..)"`；
  - 写明递归深度不设语言上限，但运行期栈耗尽时报致命故障。

#### M-8　多行 `f`-反引号串中的跨行插值、注释与缩进剥离的交互未定义（评审单 §2.1 第 1 点）

- **证据**：§3.1.2 第 2 条只说“按外层闭合反引号所在列对**静态文本行**做与 §3.1.1 相同的缩进剥离”，没有定义以下几点：
  1. 某个 `{expr}` 自身跨行时，其内部各行是否参与 `E0119` 前缀检查；
  2. 以 `{expr}` 开头的行算“空白行”还是“非空白行”；
  3. 剥离与 `{{` / `}}` / 双写反引号的反转义谁先谁后。
  另外，第 2 条允许插值内出现“注释”，但单行 `f"{x // c}"` 中的 `//` 会吞掉其后的 `}"`，整串失去闭合。
- **修订要求**：
  - **推荐**：插值槽 `{…}` 内**禁止裸换行与注释**，违者报 `E0105`（AI 友好，也消除全部歧义）；
  - 规定处理顺序：① 词法切分出文本段与槽；② 换行归一化；③ 每个槽视为一个非空白占位符，在原始文本段上做首末行定界与前缀剥离；④ 对文本段执行 `{{` / `}}` / 双写反引号的反转义。

### B.4 Minor

1. **m-1 `error` 手写 `Display` 的码与文案**：C-07 写“报 `E0513`/`E0218`”，但 `E0513` 是孤儿规则（R15 第 145 行），在同包 `error` 上不适用。`E0218` 现行判定只覆盖“错误类型固有 `impl` 手写合成方法族”（R15 第 71 行），扩到 `impl Display for MyErr` 要同步改 R15 文案并 `diag-sync`。还要写明 `impl Debug for MyErr` 是否同样禁止（建议同禁，保持对称）。
2. **m-2 `.jni` 围栏触发条件写错**：`fence_extractor.ts:63-64, 134-136` 的闭合条件是“纯反引号串，长度 ≥ 开启长度”。在常用的三反引号 `jenny_test` 围栏内，只要某行由空白加“1 个字面反引号（双写）+ 闭合反引号”组成，正好是 **3** 个反引号，就会提前闭合。§3.1.1 第 4 条只考虑了“≥ 2 个字面反引号（≥ 4 个）”。结论（外层围栏加长）不变，但条件应改写，并给 `jenny_test` 书写约定加一句提示。
3. **m-3 属性 / 常量位置**：§3.1.1 第 1 条允许反引号串出现在“属性字面量”位置，需要 `R16` / `attr-sync` 解析器同步支持；同时应明文禁止 `f"…"` 出现在属性实参、`const` 初始化式与模式中。第 2 条只覆盖了模式与 `import`。
4. **m-4 浮点 `Display` 规范形未定死**：“最短无损往返”没有说明 `1.0` 输出 `"1"` 还是 `"1.0"`、指数切换阈值（如 `1e21`），以及 `f32` 要用 `f32` 专用最短算法（JS 原生只有 `f64` 最短往返）。应与现行 `f64.to_string`（`R02 §3.1`）对齐并给出逐字节规范，否则 `E50` 差分无据可依。
5. **m-5 `P06-Q5` 的 `isize` 跨目标差异**：`fmt.hex(isize { -1 })` 在 32 位输出 `ffffffff`，在 64 位输出 `ffffffffffffffff`，`E50` 32/64 位黄金差分会因此出现预期内差异，要写明属于“按目标位宽”的规范差异。
6. **m-6 `Debug` 类型名渲染**：泛型实例输出 `Box<i64> { … }` 还是 `Box { … }`？是否带模块限定？均未定义。
7. **m-7 `StringBuf` 蓝图细节**：
   - `with_capacity` 缺少 `requires cap >= 0` 契约（与 `BAD_LENGTH` 故障并存时，应明确以哪个为准）；
   - `data: raw(mut) u8` 依赖 `FFI-1` 退役 `ptr<T>`，而现行 `String` 仍是 `data: ptr<u8>`（`string.jni:97`），所以 `P06-2` 必须排在 `FFI-1` 之后，§6 应写明；
   - `Hash for StringBuf` 是否与同字节 `String` 的哈希相等，需要写明（影响以 `str` 查表）。
8. **m-8 `StringBuilder` 别名**：同一类型两个名字，与“同一件事只有一种写法”的 AI 友好原则相悖。建议 `P06-Q4` 取 A，但不导出 `pub type StringBuilder`，只在迁移说明里写一句。
9. **m-9 多行闭合反引号紧贴正文**：此时 $K = 0$，代码缩进被静默保留，结果往往出乎意料。建议多行形态要求闭合反引号独占一行（否则报 `E0119` 或给警告）。

### B.5 实测与核对记录（基线 `df7d0c6eb`）

探针源码与复跑脚本见 [`docs/tests/2026-12-11_p06_p23b_review_probes/`](../../../tests/2026-12-11_p06_p23b_review_probes/run_probes.sh)（`bash run_probes.sh <仓库根>`，基线实测 9/9）。

| 探针 | 源码要点 | 结果 | 支撑 |
| :-- | :-- | :-- | :-- |
| B1 | `return` 一个反引号串 | 2 × `E0105_JN_PARSE_ERROR` | 复现 §1.3 |
| B2 | `return f"hi {x}"` | `E0347` + `E0336` | 复现 §1.3 |
| B3 | `Point` 上调 `p.to_string()` | `E0339` | 复现 §1.3 |
| q1 | `val s = "abc"` | `E0311_DECL_TYPE_NOT_VISIBLE` | M-6 |
| q2 | `fn mk<T>(v: T) -> A<T> { return A<T> { value: v } }` | `E0211_IMPLICIT_MOVE_FORBIDDEN` | M-5 |
| q3 | 同名固有方法 + trait 默认体 | 0 诊断（固有优先，无 `E0317`） | M-1 |
| q4 | `struct W { pub v: dyn Sh }` + `fn wrap(v: dyn Sh) -> W` | 0 诊断 | M-5 修订可行 |
| r1 | `take(v.to_string())`，`take(s: str)`；另在 `jrt` 运行探针中 `println(w.to_string())` 同报 | `E0345`：`String` 不能进入 `str` 位置 | B-1 |

静态核对（均与正文一致，不构成问题）：`E0119` 在 R15 与全部活跃提案中空闲；`R14 §1.6` 第 5 条挂账在位；`is_ascii` 位于 bit $W-1$、`is_rc` 位于 bit $W-2$、`ptr - 8` 头 `{ rc: u32, hash_cache: u32 }` 与 `RT-Vol.1` §2.1–§2.3 一致；`{{{x}}}` 按左到右最长匹配唯一切分为“字面 `{`、槽 `x`、字面 `}`”；`buf.fmt_display(mut buf)` 报 `E0106`（“`mut` 命中已借用位置”）、`mut dyn` 作字段报 `E0203`、作泛型实参报 `E0515`，均与 R15 现行判定吻合。

### B.6 待裁定项独立建议与新增项

| 编号 | 评审建议 | 理由 / 附加条件 |
| :-: | :-- | :-- |
| `P06-Q1` | **同意 A**（尾随 `, ..`） | 附加：`pkg` 字段同样计入隐藏；`@meta("debug_skip")` 联动以 `P-16 v2` 拍板为准 |
| `P06-Q2` | **有条件同意 A** | 前提是 M-1 三项全部写进规范：默认体承载机制、内建固有 `to_string` 与 `fmt_display` 逐字节一致、用户类型双提供者报码；并裁定 `[]T`/`Vec` 现行 `to_string` 的去留。前提不满足时退回 B |
| `P06-Q3` | **同意 A** | 码只用 `E0218`（扩展 R15 文案），删去 `E0513`；`impl Debug` 同样禁止手写 |
| `P06-Q4` | **同意 A，但不导出别名** | 见 m-8 |
| `P06-Q5` | **同意 A** | 补写 `isize` / `usize` 按目标位宽（m-5） |
| **`P06-Q6`（新）** | 插值字面量在 `str` 期望位置的定型（B-1）：**推荐方案 ①**（按期望类型产出 `Temp_stmt` 视图） | 决定 `println(f"…")` 是否可写 |
| **`P06-Q7`（新）** | 插值槽 / `to_string` 遇 `FmtError` 的处置（M-3）：**推荐可恢复故障** | 保持 `f"…"` 不引入错误通道 |
| **`P06-Q8`（新）** | `fmt.write` 下沉的识别与语义（M-4）：**推荐 R16 属性识别 + 先求值后写出 + 块值产出错误** | 下沉不得改变可观测语义 |
| **`P06-Q9`（新）** | `f"…"` 是否免 `R01 §1.1` 规则一（M-6）：**推荐不免** | 与裸字面量同规则 |
| **`P06-Q10`（新）** | `Debug` 矩阵补列与 `enum` 载荷私有化（M-7）：**推荐不透明确定性摘要 + `enum` 公开性条件** | 防环、防泄露、保持差分确定 |
| **`P06-Q11`（新）** | `into_string` 在 `cap > len` 时的处置（B-2）：**推荐强制收缩 `realloc`** | 同批修订 `RT-Vol.1` §2.3 |
