# P-06：$2 \times 2$ 字符串与插值字面量、零拷贝构建器 `StringBuf` 及流式 `Display` / `Debug` 格式化协议提案

- **编号**：P-06
- **状态（2026-12-15 `P06-2` 实施完成）**：🔎 **`P06-2`（`StringBuf` 收缩冻结关 `G-62`、`FmtWrite`/`Display`/`pub`-only `Debug`、`@std_fmt_sink` 与 `f"..."`/`` f`...` `` 插值双后端）实施单 `T-20261215-p06-2-stringbuf-fmt-interp-literals` 自检通过，待独立验收**（`P06-3` 待后续切片落地） → **本单部分已验收（报告 2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md）**
- **状态（2026-12-14 `P06-1` 实施完成）**：🔎 **`P06-1`（反引号单/多行免转义字面量 `` `...` ``、闭合缩进剥离与 `E0119`）实施单 `T-20261214-p06-1-backtick-raw-multiline-string` 自检通过，待独立验收**（`P06-2`～`P06-3` 待后续切片落地） → **本单部分已验收（报告 2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md）**
- **状态**：✅ **已整案拍板（`v2.2`，2026-12-11；待分 `P06-1`～`P06-3` 三切片在 Wave 2B 落地）**——用户确认 `P06-Q1`～`Q11` 全部按 §8 推荐方案定案，拍板记录见[附录 G](#附录-g整案拍板结论2026-12-11)；`RT-Vol.1 §2.3` 的既有尺寸缺口登记为 [`G-62`](../../../ledger/spec_gap_ledger.md#g-62)，随 `P06-2` 同批修订。现行规范卷、内建真值源与编译器在对应切片中同批切换。
- **拍板前状态（2026-12-11 `v2.2` 定点复核闭环修订）**：📋 **`v2.2` 终稿（2026-12-11），已逐项闭环独立红队评审（2 Blocker / 8 Major / 9 Minor）及定点复核遗留（1 Major / 2 Minor），就绪待复核确认与 `P06-Q1`～`Q11` 整案拍板**——完整保留[附录 B（红队评审）](#附录-b独立红队评审报告claude-acceptance2026-12-11)与[附录 D（定点复核）](#附录-dv21-定点复核claude-acceptance2026-12-11)原文，两轮对账见[附录 C](#附录-cv2--v21-独立红队评审修订对账表2026-12-11)与[附录 E](#附录-ev21--v22-定点复核修订对账表2026-12-11)。**拍板前不修改现行规范卷（`R01`–`R17`、`RT-Vol.1`）、内建真值源与编译器。**
- **历史状态**：`v1`（2026-10-30 起草）→ `v2`（2026-12-09 三大主轴重构，[附录 A](#附录-av1--v2-修订对账表2026-12-09)；2026-12-11 红队评审 2/8/9，[附录 B](#附录-b独立红队评审报告claude-acceptance2026-12-11)）→ `v2.1`（2026-12-11 首轮修订，[附录 C](#附录-cv2--v21-独立红队评审修订对账表2026-12-11)；同日定点复核遗留 1 Major / 2 Minor，[附录 D](#附录-dv21-定点复核claude-acceptance2026-12-11)）
- **级别**：A 级语言变更（新增反引号原始/多行字面量 `` `...` `` 与插值字面量 `f"..."` / `` f`...` `` 词法语法、新增内建可变构建器 `StringBuf`、内建错误 `FmtError` 与特征 `FmtWrite` / `Display` / `Debug`、内建默认方法承载标记与流式汇聚属性、运行期故障 `FORMAT_ERROR_IN_MEMORY` 及 `Debug` 自动合成规则；不新增引用构造器或存储域，不适用构造器四微矩阵，视图与独占借用安全性推演见 §3.2–§3.3）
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
   - `StringBuf` 在堆块 `ptr - 8` 预置 `String` RC 头，`into_string(own self) -> String` 在 `cap == len` 时 $O(1)$ 原地零拷贝切换标签冻结，在 `cap > len` 时执行一次强制收缩 `__jn_try_realloc` 以与 `__jn_str_release` 的 `8 + byte_len` 释放契约严格一致（多数分配器原地缩容零拷贝，不作语言保证；均为**目标值（待实测）**）；
   - `f"..."` 编译期静态展开为容量预估 + 顺序写入，零运行期格式串解析；在 `str` 期望位置（如 `println(f"...")`）直接借出 `Temp_stmt` 视图并在语句末按真实 `8 + cap` 释放，无需冻结收缩；配合 `InlineTextBuf<N>` 与 `fmt.write(mut out, f"...")` 编译期流式下沉，热路径与 I/O 输出可实现 **0 中间 `String` 堆分配**（**目标值（待实测）**）。

---

## 3. 完整词法、语法与语义规范

### 3.1 组件一：$2 \times 2$ 字符串字面量与 `{expr}` 表达式插值

全语言字符串字面量由**两个正交维度**唯一决定：**引号种类（`"` vs `` ` ``）** × **插值前缀（无 vs `f`）**：

| 字面量形态 | 跨行与编译期缩进剥离 | `\` 反斜杠转义 | 字面引号写法 | `{expr}` 插值 | 静态类型 |
| :--- | :---: | :---: | :--- | :---: | :--- |
| **`"..."`** | 禁止裸换行（单行） | 开启（7 种标准转义） | `\"` | 关闭 | `literal` |
| **`` `...` ``** | **单行 + 多行通吃**（多行按独占行闭合 `` ` `` 列剥缩进） | **关闭**（`\` 原样保留） | `"` 直写；`` ` `` 写 **```` `` ````** | 关闭 | `literal` |
| **`f"..."`** | 禁止裸换行（单行） | 开启（7 种标准转义） | `\"` | 开启（`{{`/`}}` 转义花括号） | 0 槽为 `literal`；$m \ge 1$ 槽按期望类型：`str` 位产出 `Temp_stmt` `str` 视图，其余为 `String` |
| **`` f`...` ``** | **单行 + 多行通吃**（多行按独占行闭合 `` ` `` 列剥缩进） | **关闭**（`\` 原样保留） | `"` 直写；`` ` `` 写 **```` `` ````** | 开启（`{{`/`}}` 转义花括号） | 0 槽为 `literal`；$m \ge 1$ 槽按期望类型：`str` 位产出 `Temp_stmt` `str` 视图，其余为 `String` |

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
     2. **末行闭合反引号独占行硬约束与基准缩进确定**（消除 $K=0$ 静默保留代码缩进陷阱）：
        - **强制要求末行 $L_m$ 仅含水平空白（闭合 `` ` `` 独占一行）**：记基准缩进前缀 $P_{\text{base}} = L_m$（字节长度 $K = |P_{\text{base}}|$），并丢弃末行 $L_m$（即剥离闭合 `` ` `` 前的定界换行；若需保留正文末尾的 `\n`，在闭合 `` ` `` 前多留一空行；若需零缩进剥离，将闭合 `` ` `` 置于行首第 0 列独占一行即可）；
        - 若末行 $L_m$ 含非空白字符（即闭合 `` ` `` 紧贴末行正文末尾书写），编译期直接报 **`E0119_MULTILINE_STRING_INDENT`**（提示将多行反引号串的闭合 `` ` `` 移至独立新行以明确基准缩进列）；
     3. **逐行精确前缀剥离**：对保留的各正文行 $L_i$（不含非空首行 $L_0$）：
        - 若 $L_i$ 仅含水平空白（空白行），归一化为空串 `""`；
        - 若 $L_i$ 含非空白字符，检查 $L_i$ 是否以 $P_{\text{base}}$ 为**精确字节前缀**：若是，剥离前 $K$ 个字节；若否（该行缩进少于闭合 `` ` `` 所在列，或混用了不同的 Space/Tab 前缀），报编译期词法诊断 **`E0119_MULTILINE_STRING_INDENT`**（提示对齐该行缩进或将闭合 `` ` `` 左移）；
     4. 将处理后的各行以 `\n` 重新连接，计算 `is_ascii` 位与 `ptr - 4` 非零雪崩哈希 `h32`，驻留为编译期 `literal`。
4. **`.jni` 文学化蓝图围栏兼容性与属性位同步**：
   - [`compiler/src/frontend/fence_extractor.ts`](../../../../compiler/src/frontend/fence_extractor.ts) 的围栏闭合条件为“整行仅含空白与连续反引号串，且反引号长度 **$\ge$ 开启围栏长度**”（默认 3 个）。普通单行/多行 `` `...` `` 不会误触发闭合；但在三反引号 `jenny_test` 围栏内，若某行恰好仅由空白加 `>= 1` 个字面反引号（双写后 2 个）紧接闭合反引号（总计 **$\ge 3$ 个连续反引号独占一行**），就会提前闭合围栏！此时外层 Markdown 代码围栏按 CommonMark 规范加长（如用 4 或 5 个反引号 ````` `````jenny_test `````）即可，`.jni` 编写指南应附带此提示；`.jn` 文件无围栏零限制；
   - 反引号字面量 `` `...` `` 允许出现在属性实参位置（如 `@safe(\`...\`)`），同步要求 `R16` / `attr-sync` 属性参数解析器识别 `RawStringLit`。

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
2. **花括号双写转义、单行槽约束与四步确定性多行处理管线**：
   - **严格禁止插值槽 `{...}` 内出现裸换行（`\n` / `\r`）或注释（`//`、`/* ... */`）**，违者直接报 **`E0105_PARSE_ERROR`**（消除单行 `f"{x // c}"` 吞噬闭合 `}` 及跨行插值缩进归属歧义；复杂多行表达式应先提取为局部 `val` 绑定再插入）；
   - **四步确定性处理顺序**（对 `` f`...` `` 与 `f"..."` 均无顺序歧义）：
     1. **词法切分（嵌套插值栈）**：从左到右扫描，按最长匹配将连续 `{{` / `}}` 保留在静态文本段中（如 `{{{x}}}` 唯一切分为文本段 `"{"` + 槽 `x` + 文本段 `"}"`）；遇到非双写的单个 `{` 时压入词法插值栈扫描标准 Jenny 表达式记号（初始 `depth = 1`，内部嵌套字符串/字符字面量、块或结构体构造的 `{` / `}` 按深度配对增减，遇裸换行或注释即报 `E0105`），`depth` 归零遇匹配 `}` 时弹出；产出交替序列 $[T_0, \text{Slot}_0, T_1, \text{Slot}_1, \dots, T_m]$（文本段尚未反转义）；
     2. **换行归一化**：对全部静态文本段 $T_i$ 执行 `\r\n` / `\r` $\to$ `\n` 归一化；
     3. **首末行定界与缩进剥离（仅多行 `` f`...` ``）**：将整段交替序列按静态文本段内的 `\n` 切分为逻辑行，**每个插值槽 $\text{Slot}_k$ 在行空白判定中视作一个非空白原子占位符**（因此以 `{expr}` 开头的行是非空白行，须通过 $P_{\text{base}}$ 精确前缀校验；首行含 `{expr}` 时为非空首行不丢弃；末行闭合 `` ` `` 同样强制独占一行，违者报 `E0119`），对各保留正文行的行首文本段执行 §3.1.1 精确字节前缀 $P_{\text{base}}$ 剥离；
     4. **文本反转义**：最后对各静态文本段执行反转义（`f"..."` 解码 7 种 `\` 转义及 `{{`/`}}` $\to$ `{`/`}`；`` f`...` `` 解码 ```` `` ```` $\to$ `` ` `` 及 `{{`/`}}` $\to$ `{`/`}`）；
   - 文本片段中出现落单的单个 `}`、未闭合的 `{`、或空插值槽 `{}`（含仅含水平空白的 `{ }`），统一报 **`E0105_PARSE_ERROR`**；
   - **禁止位置**：`InterpStringExpr`（`f"..."` / `` f`...` ``，**无论 0 槽还是多槽**）仅允许出现在运行期值表达式 `PrimaryExpr` 位置，**严禁出现在模式字面量、`import` 路径、属性实参（如 `@safe(f"...")`）与 `const` 初始化式**（违者报 **`E0105_PARSE_ERROR`**）。
3. **静态定型（按期望类型定向 `String` / `Temp_stmt` `str`）、`R01 §1.1` 规则一兼容与约束检查**：
   - **0 槽退化**：若 `InterpStringExpr` 含有 **0 个**插值槽（如 `f"plain"` 或 `` f`{{json}}` ``），编译期直接退化为静态 `literal`（0 堆分配，按 `R02 §1.4` 兼容 `literal`、`str` 与 `String`）；
   - **含槽（$m \ge 1$）按期望类型定型（闭环 `P06-Q6` 与复核 R-3）**：
     - **当上下文期望类型为 `str`、`str?` 或 `str ! E` 时**（对齐 [`R02` §1.4](../reference/02_type_system.md) $S \preceq T?$ 与 $S \preceq T\ !\ E$，如 `std.io.println(f"id={id}")`、`log_opt(f"id={id}")`、`std.fmt.write(out, f"...")` 非下沉路径）：静态定型为 **`str`**（随后按常规规则自动完成可空/错误提升），其底层临时 `StringBuf` 归属外层完整语句的 **`Temp_stmt`**（[`R09 §3.5`](../reference/09_views_and_origin.md)，`Origin = { Temp_stmt }`），直接借出 `.as_str()` 并在语句出口按真实 `8 + cap` 释放（无需 `into_string` 收缩，且严禁逃逸出本语句——例如 `val s: str = f"id={id}"` 存活跨语句或 `return f"id={id}"` 返回 `str` / `str?` 由 `R09 §3.5` 静态拦截报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**）；
     - **在其余所有位置**（期望类型为 `String`、`String?`、`String ! E`、`dyn Display`、泛型形参 `T`，或无期望类型上下文）：静态定型为 **`String`**；
   - **保持 [`R01 §1.1`](../reference/01_declarations_expressions_and_control_flow.md) 规则一不变（`P06-Q9` 推荐方案 A）**：`f"..."` / `` f`...` `` 与普通裸字符串字面量一样**不纳入**免标注的六种名义构造，`val` / `var` 声明处须显式标注类型（如 `val msg: String = f"hi {name}"`，省略标注报 `E0311`），既保持规则一简洁统一，又让声明处期望类型明确无歧义；
   - **逐槽 `Display` 约束校验**：对每个插值槽表达式 $e_k$（静态类型 $T_k$），检查器校验 **`T_k: Display`**；若不满足，在 $e_k$ 位置报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（若同时检测到 $T_k: Debug$，诊断修复处方 `fixRecipe` 明确提示：“类型 `T` 未实现业务展示契约 `Display`；若需调试自省输出，请改写为 `{fmt.debug(expr)}`，或为 `T` 显式实现 `impl Display`”）。
4. **先全求值后写出、借用/临时槽语义、内存故障兜底与零冗余 `own` 脱糖（闭环复核 R-1，与第 5 条严格等价）**：
   - **统一的槽求值与绑定语义（非下沉与下沉两条路径 100% 相同）**：对插值字面量 `f"s_0{e_0}s_1{e_1}...s_m"`，首先严格按**从左到右顺序依次求值全部插值槽 $e_0, \dots, e_{m-1}$**，并按常规只读实参传参语义登记槽句柄 `slot_k`（**绝非隐式移动 `val __v = e_k`**，避免对具名 `UniqueMove` 误触发 `E0211`）：
     - 若 $e_k$ 为**具名位置 / 位置表达式**（如 `conn`、`self.buf`、`arr[i]`）：仅对该位置建立**只读借用**（不移动、不复制），借用区间持续至本插值表达式写出完成；
     - 若 $e_k$ 为**右值临时量**（如 `make_user()`、`fmt.debug(conn)`、`sb.len()`）：求值至当前语句 `Temp_stmt` 临时槽位并在写出完成后按 LIFO 析构（其中 `fmt.debug(conn)` 等视图适配器的 `Origin` 同步锁源至写出完成；纯标量调用 `sb.len()` 返回后其接收者借用即刻结束，不滞留锁）；
   - 在期望类型为 `String`（或无期望类型）的一般值位置，全部槽求值完成后再构造 `StringBuf` 并顺序写出（$C_{\text{static}} = \sum_{i=0}^m |s_i|$，$C_{\text{est}}$ 为静态初始字节预算）：
     ```text
     {
       // ① 先按左到右全求值全部插值槽：具名位置建只读借用，右值进 Temp_stmt
       __slot_0 := eval_ro_or_temp(e_0)
       ...
       __slot_{m-1} := eval_ro_or_temp(e_{m-1})
       // ② 顺序写入 StringBuf 并冻结
       var __buf: StringBuf = StringBuf.with_capacity(C_static + C_est)
       __buf.push_str(s_0)                       // 空片段自动省略
       __jn_fmt_check_mem(__slot_0.fmt_display(mut __buf))
       __buf.push_str(s_1)
       ...
       __jn_fmt_check_mem(__slot_{m-1}.fmt_display(mut __buf))
       __buf.push_str(s_m)
       __buf.into_string()                       // own self 自动消费 __buf（R08 §2.5），不写冗余 own
       // ③ 出口按 LIFO 析构 Temp_stmt 临时槽并释放只读借用
     }
     ```
     在期望类型为 `str` / `str?` / `str ! E` 的位置，末行改为直接借出 `__buf.as_str()`（`__buf` 提升为外层完整语句的 `Temp_stmt` 局部，在语句出口按真实 `8 + cap` 释放，跳过 `into_string` 收缩）；
   - **插值槽 `FmtError` 通道处置（闭环 `P06-Q7`）**：
     - `StringBuf` 实现 `FmtWrite` 永不返回 `FmtError`（内存耗尽触发致命级 `OUT_OF_MEMORY`）；规范明确要求用户 `impl Display` 在写入内存汇聚器时不主动返回 `err`；
     - 若某用户手写 `impl Display` 仍在写入 `StringBuf` 时返回 `err(fe)`（例如内部先写入定容 `InlineTextBuf` 并透传 `CapacityExceeded` 或硬编码 `return err(FmtError.SinkFailed)`），`__jn_fmt_check_mem(...)`（以及 `Display.to_string` 默认体）统一触发**可恢复级运行期故障 `FORMAT_ERROR_IN_MEMORY`**（登记于 `R15 §4`，携带错误消息与源位置，不静默吞错、也不在 `f"..."` 签名中强加 `! FmtError`）；
   - **所有权与效果性质**：若某槽 $e_k$ 内部使用 `?` 传播或调用带效果函数，均在“写出阶段之前”按确定从左到右次序发生，向外层函数传播错误与效果集 $\bigcup_k (\varepsilon(e_k) \cup \varepsilon(T_k.\texttt{fmt\_display}))$。
5. **流式零分配直写下沉（`std.fmt.write` / `writeln`，闭环 `P06-Q8` 与复核 R-1）**：
   - **声明身份识别（与导入别名无关）**：在 `library/std/fmt/mod.jni` 中为 `std.fmt.write` / `std.fmt.writeln` 标注仅限 `std` 包可用的内部声明属性 **`@std_fmt_sink("write")`** / **`@std_fmt_sink("writeln")`**（登记于 `R16`，用户包书写报 `E0112`）。编译器按**名字解析后的目标声明身份**判定，因此 `fmt.write(...)`、`std.fmt.write(...)`、`import std.fmt.{write as w}; w(...)` 只要第 2 实参为 `InterpStringExpr` 均精确命中；若第 2 实参为运行期 `str` 变量或别名，则走普通函数调用，与 `B-1` 方案 ① 100% 类型自洽；
   - **`out` 与插值槽别名统一静态检查（下沉前置，两条路径 100% 同判）**：
     - 在借用检查阶段（下沉展开之前），编译器将 `fmt.write(mut out, f"s_0{e_0}...{e_{m-1}}s_m")` 严格视作同一调用中的双实参（`mut out` 与各槽 `e_k` 的只读借用 / 视图，遵循 `R08 §2.1` 与 `R09 §3.1` 规则 0）：
     - **凡任一插值槽 $e_k$ 的位置根 `PlaceRoot(e_k)` 或视图来源 `Origin(e_k)` 与 `out` 的位置祖先相交**（如 `fmt.write(mut sb, f"{sb}")`、`fmt.write(mut sb, f"{sb.as_str()}")`、`fmt.write(mut sb, f"{fmt.debug(sb)}")`），无论是否命中下沉（含非下沉路径与别名导入），均在原调用处统一静态报 **`E0106_READONLY_PARAM_MUTATION`**，彻底封死自追加扩容悬垂 UAF，且保证“是否命中下沉绝不改变程序合法性”；
     - 若某槽仅求值出与 `out` 不共享视图或位置锁的独立值（如 `fmt.write(mut sb, f"len={sb.len()}")`，`sb.len()` 返回 `isize` 后对 `sb` 的只读借用立即结束），则在两条路径下均合法通过；
   - **可观测语义与第 4 条 100% 等价（同为先全求值、后流式写出、块值产出错误）**：
     - 下沉展开为**值为 `void ! FmtError` 的表达式块**（绝不在内部用 `?` 向外层函数返回，从而 `fmt.write(mut sb, f"...") catch { ... }` 与 `val r: void ! FmtError = fmt.write(mut sb, f"...")` 100% 合法）；
     - 严格采用与第 4 条完全相同的两阶段顺序：**① 先按左到右顺序对全部槽 `e_0, ..., e_{m-1}` 执行 `eval_ro_or_temp`（具名位置只读借用，右值进 `Temp_stmt`）；② 再获取 `__w: mut dyn FmtWrite` 并依次将 `s_0`、`__slot_0.fmt_display(__w)`、...、`s_m`（`writeln` 末尾追加 `"\n"`）流式写入 `__w`**，任一步返回 `err(fe)` 时立即短路跳至块出口按 LIFO 析构临时槽位、释放借用并将 `err(fe)` 作为本表达式块的值产出（仅当编译器静态证明后续槽纯无副作用且无故障/错误传播时，才允许后端按 as-if 规则重排为边算边写）：
       ```text
       // 设 out 若为具体类型（如 var sb: InlineTextBuf<16>），调用处写 fmt.write(mut sb, f"...")
       // 若 out 已是 mut dyn FmtWrite 形参，调用处按 P-38 Q3 不多写 mut：fmt.write(out, f"...")
       block_result<void ! FmtError> {
         // ① 与非下沉路径完全一致：先左到右全求值，具名位置只读借用、右值进 Temp_stmt
         __slot_0 := eval_ro_or_temp(e_0)
         ...
         __slot_{m-1} := eval_ro_or_temp(e_{m-1})
         // ② 顺序流式写出
         val __w: mut dyn FmtWrite = <borrow_or_reborrow out>
         if __w.write_str(s_0) is err(fe)              { yield_block err(fe) }
         if __slot_0.fmt_display(__w) is err(fe)       { yield_block err(fe) }
         ...
         if __w.write_str(s_m) is err(fe)              { yield_block err(fe) }
         yield_block ok(void)
       }
       ```
     - 该路径对定容栈缓冲 `InlineTextBuf<N>` 与 `std.io.Write` 流适配器实现 **0 堆分配**流式格式化。

---

### 3.2 组件二：`StringBuf` —— 预置 RC 头的可变字符串构建器

`StringBuf` 登记于 [`library/builtin/string.jni`](../../../../library/builtin/string.jni)（属主 `builtin`，免 `import`），正式统一取代 [`P-36` §4.2.4](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 中基于 `Vec<u8>` 二次拷贝的 `StringBuilder`；按“同一件事只有一种规范写法”的 AI 友好原则，**不在 `std.str` 导出重复别名 `pub type StringBuilder`**（仅在迁移说明中注明由 `StringBuf` 取代，见 `P06-Q4`）。

#### 3.2.1 32/64 位参数化物理布局与强制尺寸对齐冻结不变式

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
4. **`into_string(own self) -> String` 的尺寸对齐冻结（闭环 B-2 / `P06-Q11`，同批修订 `RT-Vol.1 §2.3`）**：
   - 因 [`RT-Vol.1` §2.2](../runtime/01_allocator_and_string_rt.md) 规定 `__jn_str_release` 在 `rc` 归零时严格按 `8 + byte_len` 释放（`rt_core.c` `--rt-audit=alloc` 审计模式与按尺寸分桶分配器均强制要求分配尺寸与释放尺寸逐字节一致），冻结协议规定如下：
   - 若 `self.len() == 0`：若 `self.cap > 0` 则按精确旧尺寸 `8 + cap`（`align = 8`）释放底层堆块，直接返回静态池空串 `""`（`0b00` 态）；
   - 若 `self.len() > 0`：
     - 当 **`self.cap == self.len()`** 时：零分配、零字节拷贝，直接原地确保 `[data - 8]` 头为 `{ rc: 1u, hash_cache: 0u }` 并组装 `{ ptr: self.data, meta: (is_ascii << (W - 1)) | (usize(1) << (W - 2)) | usize(byte_len) }` 返回；
     - 当 **`self.cap > self.len()`** 时：**由实现强制**先将底层堆块收缩至精确尺寸 `8 + byte_len`（调用 `__jn_try_realloc(hdr, 8 + cap, 8 + byte_len, 8)`；若收缩返回 `NULL`，则回退精确分配 `8 + byte_len`、拷贝字节并按 `8 + cap` 释放旧块，分配失败报致命 `OUT_OF_MEMORY`），随后写入 `{ rc: 1u, hash_cache: 0u }` 并返回 `0b01` RC 堆串；原 `StringBuf` 生命周期终结、不调用析构释放。`shrink_to_fit()` 保留供构建期间主动回收内存，但不再把冻结尺寸对齐推给调用方；
5. **自动标记特征与哈希一致性**：`StringBuf` 独占持有原生堆字节缓冲（不含视图与域绑定指针），满足 `UniqueMove`、`NeedsDrop`、`NonView`、`Boxable`、`Send`、`Sync`，不满足 `TrivialCopy`、`SharedValue`、`ArenaStorable`；其 `impl Hash for StringBuf` 须与同 UTF-8 字节序列的 `String` / `str` / `literal` 产出**完全相等**的 32 位非零全雪崩哈希值（`__jn_str_hash32_nonzero`）。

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

- **故障与错误边界（严格遵守 `--unchecked` 与 `G-37` 安全红线）**：
  - `with_capacity(cap)`（`cap < 0` 或超分配上限）与 `reserve(additional)`（`additional < 0` 或溢出上限）按 [`R15` §4](../reference/15_diagnostics_registry.md) `G-37` 统一规则始终触发可恢复故障 **`BAD_LENGTH`**（Release 不擦除，**不写 `requires cap >= 0`** 以免与 `CONTRACT_VIOLATION` 混淆）；
  - `byte_at(i)` 越界始终触发 **`INDEX_OUT_OF_BOUNDS`**；
  - `truncate(new_len)`：若 `new_len < 0` 触发 **`BAD_LENGTH`**；若 `new_len >= self.len()` 为无操作并返回 `ok`；若 `0 < new_len < self.len()` 且 `!self.is_char_boundary(new_len)`，无条件返回 **`StrError.InvalidUtf8Boundary`**（原缓冲保持不变，死守 UTF-8 编码不变式）；
  - `StringBuf.to_string(self)`（固有方法快路径）与 `impl Display for StringBuf` 保证输出逐字节一致（均返回含当前 UTF-8 字节的新 `String`）。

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
  @builtin(builtin_default)
  fn write_char(mut self, c: char) -> void ! FmtError
}

pub trait Display {
  fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
  @builtin(builtin_default)
  fn to_string(self) -> String
}

pub trait Debug {
  fn fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError
}
```

- **内建默认方法体承载机制（`@builtin(builtin_default)`，闭环 M-1 / M-2）**：
  - 现行 `library/builtin/*.jni` 不写函数体；为在不打破蓝图纯声明形态的前提下为内建 trait 提供默认方法体，本提案扩展 `R16` `@builtin` 登记新描述符 **`@builtin(builtin_default)`**（仅限 `ownerPkg === "<builtin>"` 内建 trait 成员声明，同步 `builtin-sync` 产出 `hasBuiltinDefault = true` 元数据）：
    1. **`FmtWrite.write_char(mut self, c: char) -> void ! FmtError`**：由编译器/运行时提供零堆分配默认实现——在 4 字节栈槽 `var tmp = [4]u8 { fill: 0 }` 上编码 UTF-8 得到 1..=4 字节合法 UTF-8 栈视图 `s: str`（无需 `String.from_utf8`，0 堆分配、绝不失败，且编码时对 `tmp.as_mut_slice()` 不重复写 `mut` 以对齐 `P-38` Q3），直接调用 `return self.write_str(s)` 原样透传 `FmtError`（绝不吞错）；具体实现类型（如 `StringBuf`）可显式覆写为更快的直写路径；
    2. **`Display.to_string(self) -> String`**：由编译器/运行时提供内建默认实现——构造 `StringBuf`、调用 `self.fmt_display(mut buf)`（若返回 `err` 则按 §3.1.2 第 4 条触发可恢复故障 `FORMAT_ERROR_IN_MEMORY`）并返回 `buf.into_string()`；任何编写了 `impl Display for MyType` 的类型及 `<T: Display>` 泛型形参**无需额外导入即可直接调用 `x.to_string()`**，且 `dyn Display` / `dyn Debug` 100% 对象安全。
  - **固有方法与 `@builtin(builtin_default)` 成员同名冲突治理（闭环 M-1 / 复核 R-2 / `P06-Q2`）**：
    - **内建类型**：全部实现 `Display` 的现行内建类型（10 整数、`f32`/`f64`、`bool`/`char`、`String`/`str`/`literal`、`StringBuf`）保留其固有 `to_string(self) -> String` 作为零虚表快路径，规范强制要求其输出与 `fmt_display` **逐字节一致**（纳入 `E50` 黄金差分）；对现行已有固有 `to_string` 但不实现 `Display` 的 `[]T` / `mut []T` / `Vec<T>`，默认保持固有 `to_string` 兼容且格式与本提案 `Debug`（`"[v0, v1, ...]"`）对齐（是否退役纳入 `P06-Q2` 由用户一并裁定）；
    - **用户类型通用防遮蔽规则（覆盖 `Display.to_string` 与 `FmtWrite.write_char` 等全部 `@builtin(builtin_default)` 成员）**：用户名义类型若声明了与本类型所实现 trait 的**任一 `@builtin(builtin_default)` 成员同名**的固有方法（**不论参数列表或返回类型签名是否相同**——Jenny 不支持方法重载，如 `to_string(self, radix: u8)` 或固有 `write_char` 同样遮蔽 trait 默认成员），检查器在 `impl` 校验阶段一律静态报 **`E0317_DUPLICATE_NAME`**（提示删除同名固有方法、改名，或将自定义实现写入对应 `impl Trait` 块，彻底消除静默分叉；同步更新 `R03 §1.5` 与 `R15` `E0317` 判定文案）。

- **`out: mut dyn FmtWrite` 的借用安全性（零新规则，100% 复用 `P-38` / `R09`）**：
  - `mut dyn FmtWrite` 为 16B（32 位 8B）栈借用独占胖指针视图（`IsView = true ∧ IsExclusiveView = true`）；
  - 按 [`R09` §3.1](../reference/09_views_and_origin.md)，禁止将 `mut dyn FmtWrite` 存入 `struct`/`enum`/`[N]T` 字段（报 `E0203`）或作泛型实参（报 `E0515`）；
  - 调用 `x.fmt_display(mut buf)` 时，`buf` 在调用点零堆分配擦除为 `mut dyn FmtWrite`，并在本次调用期间对 `buf` 建立独占锁（若同时将 `buf` 或 `buf.as_str()` 作为被格式化对象传入同一调用，如 `buf.fmt_display(mut buf)`，由 `R09 §3.1` 规则 0 静态拦截报 **`E0106_READONLY_PARAM_MUTATION`**，彻底封死自追加扩容悬垂 UAF！）。

#### 3.3.2 `Display` 满足性规则（面向业务/协议文本，零静默结构体合成）

1. **内建实现范围**：
   - 10 个整数标量（`i8`..`i64`、`u8`..`u64`、`isize`、`usize`）：标准十进制无前缀文本；
   - `f32`、`f64`：**逐字节确定性最短无损往返十进制规范形（对齐现行 `to_string` 与 `E50` 双后端基线，闭环 m-4）**：
     - 特殊值：`NaN` $\to$ `"NaN"`，`+Inf` $\to$ `"Infinity"`，`-Inf` $\to$ `"-Infinity"`，`+0.0` 与 `-0.0` $\to$ `"0"`（与现行 `jrt` `String(v)` 及 `C99` `__jn_str_to_string_f64` 逐字节一致）；
     - 有限非零值：采用最短无损往返十进制有效数字序列（**`f64` 按 IEEE-754 binary64 最短往返，`f32` 按 IEEE-754 binary32 专用最短往返**——`jrt` 侧使用 binary32 专用最短算法而非直接以 `f64` 精度格式化，保证 `0.1f32` 输出 `"0.1"` 而非 `"0.10000000149011612"`）；设有效数字串为 $d_0 \dots d_{k-1}$（去除尾部 `'0'`）、十进制指数满足 $n = \text{exp}_{10} + 1$：
       - $k \le n \le 21$：纯整数记法（不强补 `.0`，如 `1.0` $\to$ `"1"`）；
       - $0 < n \le 21$ 且 $k > n$：常规小数记法 `d_0..d_{n-1}.d_n..d_{k-1}`；
       - $-6 < n \le 0$：前导零小数记法 `0.000...d_0..d_{k-1}`；
       - 其余（$n > 21$ 或 $n \le -6$）：科学记法 `d_0[.d_1..d_{k-1}]e[+-]exp`；
   - `bool`：`"true"` / `"false"`；
   - `char`：单码点原样 UTF-8 字节（无单引号包裹、不转义）；
   - `str`、`String`、`literal`、`StringBuf`：**原样无引号写出字节序列**；
   - **全体具名 `error` 与 `AnyError`（与 `R04` 闭环）**：编译器自动提供 `Display` 实现，按 [`R04` §1.1 / §2.3](../reference/04_errors_and_effects.md) 链式规则依次写出 `cur.message()` 并以 `": "` 连接各层 `parent`（流式等价于不可覆写的 `e.format()`）。**禁止用户在 `error` 类型上手写 `impl Display`（静态报 `E0218_ERROR_PARENT_CHAIN_VIOLATION`，同步扩展 `R15` `E0218` 文案并 `diag-sync`，不混用 `E0513`）**——用户需要定制单层错误文本时，统一按 `R04 §2.3` 覆写 `pub fn message(self) -> String`，保证 `e.format()`、`f"{e}"` 与 `e.to_any_error()` 永远输出完全一致的文案。
2. **用户名义类型规则**：
   - 用户名义 `struct` 与 `enum` **一律不自动合成 `Display`**（与 `Ord` 同原则）；
   - 仅当类型具有明确对外文本表示（如 `IpAddr`、`Duration`、`Path`、`SemVer`）时，由模块作者显式编写 `impl Display for T`。

#### 3.3.3 `Debug` 满足性与全 `struct` `pub`-only 自动合成规则（2026-12-09 拍板）

1. **全量内建类型与复合构造器 `Debug` 规范格式矩阵（跨 `jrt` 与 C99 确定性对齐，闭环 M-7 / `P06-Q10`）**：
   - 整数、`f32`/`f64`、`bool`：同 `Display`（浮点采用 §3.3.2 同一确定性规范形）；
   - `char`：单引号包裹并转义 `\'`、`\\`、`\n`、`\r`、`\t`、`\0` 及其他控制码点（`\u{XXXX}`）；
   - `str`、`String`、`literal`、`StringBuf`：**双引号包裹**，并对 `\"`、`\\`、`\n`、`\r`、`\t`、`\0` 及 ASCII 控制字符（`0x01..=0x1F`、`0x7F`，输出 `\xHH`）做确定性转义；
   - `[N]T`、`[]T`、`mut []T`、`Vec<T>`、`InlineBuf<T, N>`（当 `T: Debug`）：`"[v0, v1, ...]"`（空序列为 `"[]"`）；
   - `SlotBuf<T>`：不透明容器摘要 `"SlotBuf(len=<len>, cap=<cap>)"`（不暴露内部空槽位图与散列桶布局，无条件满足 `Debug`）；
   - `(T0, T1, ...)`（当各分量递归满足 `Debug`）：`"(v0, v1, ...)"`；
   - `T?`（当 `T: Debug`）：空值为 `"null"`，非空为 `"some(" + debug(v) + ")"`；
   - `T ! E`（当 `T: Debug` 且 `E: Debug`）：`"ok(" + debug(v) + ")"` 或 `"err(" + debug(e) + ")"`；
   - 内建枚举 `Ordering`、`FaultCode`、`SlotPut<T>`（`T: Debug`）：`"Ordering.Less"`、`"SlotPut.Placed(3)"` 等；
   - 具名 `error` 与 `AnyError`：输出变体标识与 `R04` 错误链消息（如 `"DbError.AuthFailed(\"authentication failed\")"`），不裸转储内部非公开字段；**对称禁止**在 `error` 类型上手写 `impl Debug`（同报 `E0218`，闭环 m-1）；
   - **`heap T`**：当 `T: Debug` 时输出内层 `debug(*p)`；
   - **不透明 / 环安全 / 无地址确定性摘要族**（全部无条件满足 `Debug`，**绝不隐式解引用、绝不打印运行期内存地址或表槽号**，彻底杜绝 `gc` 环爆栈、锁重入死锁与 `jrt ↔ C99` 差分漂移）：
     - `gc T` / `gc? T` / `gc(weak) T`：非空输出 `"gc(..)"`，空 `gc? T` 输出 `"null"`，弱引用输出 `"gc(weak)"`（需打印托管对象内容时用户显式写 `fmt.debug(*g)`）；
     - `handle(own) T` / `handle(own)? T` / `handle T`：分别输出 `"handle(own)"`、`"null"`、`"handle(weak)"`（空弱柄输出 `"handle(null)"`）；
     - `arena T` / `arena(mut) T` / `arena []T` / `arena(mut) []T` / `arena str`：非空输出 `"arena(..)"`，空指针输出 `"arena(null)"`；
     - `borrow T` / `borrow(mut) T` guard：输出 `"borrow(..)"`；
     - `raw T` / `raw(mut) T`：空指针输出 `"raw(null)"`，非空输出 `"raw(..)"`；
     - `shared(mode) T` / `shared(mode, weak) T`（`v0.4`）：输出 `"shared(..)"`（不隐式抢锁）；
     - `fn(...)` / `heap fn(...)` / `gc fn(...)`：输出 `"fn(..)"`；
     - `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` / `gc dyn Trait`：若 `Trait` 为 `Debug` 则转发 `fmt_debug`，其余输出 `"dyn(..)"`。
2. **用户名义 `struct S<T1..Tn>` 的 `pub`-only 自动合成算法（含递归判定与类型名渲染）**：
   - **按实例判定与显式覆写优先（对齐 `R03 §1.5 IT-8`）**：若包内对 `S` 的任一目标模式显式编写了 `impl Debug for S<...>`，编译器即停止为 `S` 的全部实例自动合成 `Debug`；
   - **仅归纳 `pub` 字段（并预留 `P-16 v2` `@meta("debug_skip")` 协作）**：令 $F_{\text{all}}$ 为 `S` 声明的全部字段序列，$F_{\text{pub}} = [f \in F_{\text{all}} \mid \text{vis}(f) = \texttt{pub} \land \neg\text{has\_meta}(f, \texttt{"debug\_skip"})]$，$F_{\text{hidden}} = F_{\text{all}} \setminus F_{\text{pub}}$（含模块私有字段、`pkg` 字段及待 [`P-16 v2`](./compile_time_reflection_and_meta_attributes_proposal.md) 落地后标有 `@meta("debug_skip")` 的 `pub` 字段）：
     - **满足性条件与共归纳递归判定**：`Debug` 只读借用 `self`、不复制不析构，故即使有自定义 `drop` 钩子也不影响只读打印 `pub` 字段。实例化后的 `S<A1..An>` 自动满足 `Debug`，当且仅当 $F_{\text{pub}}$ 中每个公开字段实例化后的类型均递归满足 `Debug`；**对于自引用递归结构体（如 `struct Node { pub next: heap? Node }`），满足性判定采用共归纳最大不动点（coinductive greatest fixed point）**，与现行 `R03 §1.2` `Eq`/`Hash` 自动合成的环判定一致；运行期不对递归深度设语言级截断上限，超长 `heap` 链触发致命级 `STACK_OVERFLOW`（对齐 `R08 §3.2` 合成析构已接受边界；`gc` 环已由上方 `"gc(..)"` 不透明摘要根除）；
     - **工程推论**：若 `DbConn` 含有 `pub host: String` 以及私有的 `password: String`、`secret_key: UnprintableKey`（例如用户未提供 `Debug` 或仅部分可打印的私有类型），因为非 `pub` 字段被自动排除，$F_{\text{pub}} = [\texttt{host}]$ 满足 `Debug`，`DbConn` 依然**零样板自动获得安全的 `Debug` 实现**！
   - **类型名渲染与输出格式（闭环 m-6，含隐藏字段省略标记 `, ..`）**：
     - **`<DeclName>` 渲染规则**：固定输出声明处的**短类型名**，**不带模块路径前缀、不带泛型实参列表**（如 `Box<i64> { value: 1 }` 输出 `"Box { value: 1 }"`，与 Rust `#[derive(Debug)]` 一致，不随模块路径重导出或类型别名波动）；
     - $|F_{\text{all}}| == 0$（真·空结构体）：`"<DeclName> {}"`（如 `"Unit {}"`）；
     - $|F_{\text{pub}}| > 0 \land |F_{\text{hidden}}| == 0$：按声明顺序输出 `"<DeclName> { f1: <debug(v1)>, f2: <debug(v2)> }"`（如 `"Point { x: 10, y: 20 }"`）；
     - $|F_{\text{pub}}| > 0 \land |F_{\text{hidden}}| > 0$：输出公开字段后尾随 `, ..`——`"<DeclName> { host: \"127.0.0.1\", .. }"`；
     - $|F_{\text{pub}}| == 0 \land |F_{\text{hidden}}| > 0$（全私有不透明结构体）：`"<DeclName> { .. }"`（如 `"SecretToken { .. }"`）。
3. **用户名义 `enum E<T1..Tn>` 的自动合成算法与载荷私有化（闭环 M-7 / `P06-Q10`）**：
   - 枚举变体载荷无字段级可见性修饰符（[`R14` 附录 A `VariantField`](../reference/14_grammar_reference.md)）；为避免私有封装枚举（如 `enum Credential { Password(String) }`）绕过私有化策略外泄敏感载荷，按枚举自身可见性分流：
     - **公开枚举（`pub enum E`）**：在 `.jni` 中已公开全部变体；未显式编写 `impl Debug` 且实例化后全体变体载荷递归满足 `Debug`（自引用同按共归纳最大不动点判定）时自动合成：
       - 无载荷变体：`"<EnumName>.<Variant>"`（如 `"Color.Red"`）；
       - 元组变体：`"<EnumName>.<Variant>(<v0>, <v1>)"`（如 `"Color.Rgb(255, 0, 0)"`）；
       - 记录变体：`"<EnumName>.<Variant> { f1: <v1>, f2: <v2> }"`；
     - **非公开枚举（模块私有或 `pkg enum E`）**：未显式编写 `impl Debug` 时自动合成**隐藏载荷版本**（无需载荷类型满足 `Debug`）：无载荷变体输出 `"<EnumName>.<Variant>"`，含载荷变体统一输出 **`"<EnumName>.<Variant>(..)"`**；如需打印私有枚举载荷，显式编写 `impl Debug` 即可。

#### 3.3.4 `std.fmt` 标准库强类型零分配格式包装器契约

取代 `v1` 的 `{:06x}` / `{:.2}` 字符串暗语，`library/std/fmt/mod.jni`（纯计算层 $\varepsilon = \emptyset$）提供返回栈上轻量值类型（全部实现 `Display`）的类型安全格式适配器，内建类型与用户类型 100% 平权：

```jenny_decl fragment
module std.fmt

// 1. 便捷驱动与零分配流式写入（标 @std_fmt_sink，f"..." 作第 2 参时编译期按声明身份流式下沉，0 中间 String）
pub fn to_string<T: Display>(v: T) -> String
pub fn to_debug_string<T: Debug>(v: T) -> String
@std_fmt_sink("write")
pub fn write(out: mut dyn FmtWrite, text: str) -> void ! FmtError
@std_fmt_sink("writeln")
pub fn writeln(out: mut dyn FmtWrite, text: str) -> void ! FmtError

// 2. Debug -> Display 显式桥接栈视图适配器（R09 §1.2：含 dyn 字段自动为只读栈视图，0 复制支持 UniqueMove，闭环 M-5）
pub struct DebugAdapter {
  pub value: dyn Debug,
}
pub fn debug(v: dyn Debug) -> DebugAdapter
impl Display for DebugAdapter {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError
}

// 3. 整数进制与零填充包装器（TrivialCopy 栈值，0 分配；负有符号数按同宽补码无符号位模式输出，isize/usize 按目标字长 W）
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

// 5. 通用宽度填充（栈视图适配器，0 复制支持 UniqueMove，闭环 M-5）与流式零分配序列/字节连接器
pub struct Padded {
  pub value: dyn Display,
  pub width: isize,
  pub fill: char,
  pub right_align: bool,
}
pub fn pad_left(v: dyn Display, width: isize, fill: char) -> Padded
pub fn pad_right(v: dyn Display, width: isize, fill: char) -> Padded
impl Display for Padded {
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
  - `std.io` 的 `BufWriter` / `Stdout` 实现或适配 `FmtWrite`，在拥有具体 `var out: BufWriter` 时调用 `fmt.writeln(mut out, f"id={fmt.hex0(id, 6)}")?`；若在 `fmt_display(self, out: mut dyn FmtWrite)` 内部已持有 `mut dyn FmtWrite` 形参，按 `P-38` Q3 不再重复写 `mut`，直接写 `fmt.writeln(out, f"id={fmt.hex0(id, 6)}")?`。

---

## 4. 正反例实测对照表（现状 vs 落地后）

| 编号 | 用例代码摘要 | 现行基线实测（`develop @ da467a3a`） | 本提案落地后预期行为（检查器 / `jrt` & C99） |
| :-: | :--- | :--- | :--- |
| **C-01** | `` val s: literal = `C:\dir\"a"\``ok``` `` | ❌ `check` 报 `E0105_JN_PARSE_ERROR`（`无法识别的字符 "`"`） | ✅ 零诊断通过，静态类型为 `literal`，内容为 `` C:\dir\"a"\`ok` ``，0 运行期分配 |
| **C-02** | 多行 `` `...` `` 闭合 `` ` `` 在第 4 列，中间某非空行仅缩进 2 格（或闭合 `` ` `` 紧贴末行正文未独占一行） | ❌ `check` 报 `E0105` | ❌ `check` 精准报词法诊断 **`E0119_MULTILINE_STRING_INDENT`**，指出缩进不足行号与基准列（或提示闭合 `` ` `` 独占一行） |
| **C-03** | `val s: String = f"User {name} (id={fmt.hex0(42, 6)})"` | ❌ `check` 报 `E0347`（`f` 未声明）+ `E0336` | ✅ 零诊断通过（遵循 `R01 §1.1` 显式标注；省略标注报 `E0311`），双后端运行得 `"User Alice (id=00002a)"` |
| **C-04** | `` val j: String = f`{{"id": {id}, "path": "C:\tmp"}}` ``（`id = 7`） | ❌ `check` 报 `E0347` + `E0105` | ✅ 零诊断通过，双写 `{{`/`}}` 产出字面 `{`/`}`、`\` 免转义，运行得 `{"id": 7, "path": "C:\tmp"}` |
| **C-05** | `pub struct DbConn { pub host: String, pwd: String }`；调 `f"{conn}"` | ❌ `check` 报 `E0347` | ❌ `check` 静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（`DbConn` 未实现 `Display`，`fixRecipe` 提示改用 `{fmt.debug(conn)}`），阻断业务输出误打内部对象 |
| **C-06** | 同上 `DbConn`（`UniqueMove` 且另含私有不可打印类型字段）；调 `f"{fmt.debug(conn)}"` | ❌ `check` 报 `E0347` | ✅ `fmt.debug` 通过栈视图适配器 `dyn Debug` 零拷贝借用 `UniqueMove` 并自动合成 `pub`-only `Debug`，双后端运行得 **`"DbConn { host: \"db.local\", .. }"`**（`pwd` 绝不泄露） |
| **C-07** | `val e: StrError = StrError.InvalidUtf8`；调 `f"err: {e}"` | ❌ `check` 报 `E0347` | ✅ 零诊断通过，自动委托 `R04` `e.format()` 输出 `"err: byte sequence is not valid UTF-8"`；若手写 `impl Display` 或 `impl Debug` for `MyErr` 统一报 **`E0218`** |
| **C-08** | `var b: StringBuf = StringBuf.from_str("hi"); val v: str = b.as_str(); b.push_str("!")`（后续仍读 `v`） | ❌ `StringBuf` 未声明（`E0347`） | ❌ `check` 静态报 **`E0202_VIEW_INVALIDATION`**（`v` 借用 `Place(b)` 存活期内冻结 `b`）；无活跃视图时 `b.into_string()` 按强制尺寸对齐冻结返回 `"hi!"`（`--rt-audit=alloc` 0 报警） |
| **C-09** | `var b: StringBuf = StringBuf.from_str("é"); val r: void ! StrError = b.truncate(1)` | ❌ `StringBuf` 未声明（`E0347`） | ✅ `check` 通过，运行期 `1` 非 UTF-8 码点边界，返回 **`err(StrError.InvalidUtf8Boundary)`** 且 `b.as_str() == "é"` 完好无损 |
| **C-10** | `var sb: InlineTextBuf<16> = InlineTextBuf.new(); fmt.write(mut sb, f"v={12345}") catch { ... }` | ❌ 未声明（`E0347`） | ✅ 按 `@std_fmt_sink` 声明身份下沉直写栈缓冲，`JrtProfiler` / `--rt-audit=alloc` 实测 **`allocs == 0`**，错误作为块值被 `catch` 正常捕获；超 16B 返回 `err(FmtError.CapacityExceeded)` |
| **C-11** | `println(f"id={id}")`、`log_opt(f"id={id}")`（形参 `str?`）与跨语句 `val s: str = f"id={id}"; println(s)` | ❌ `check` 报 `E0347`（现行 `println(String)` 报 `E0345`） | ✅ 前两者期望类型为 `str` / `str?`，定型为 `Temp_stmt` `str` 视图（并自动可空提升），0 诊断通过；后者试图令 `Temp_stmt` 逃出本语句，静态报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`** |
| **C-12** | `fmt.write(mut sb, f"{sb}")` / `fmt.write(mut sb, f"{sb.as_str()}")` vs `fmt.write(mut sb, f"len={sb.len()}")` | ❌ 未声明（`E0347`） | ❌ 前两者槽位置根/视图来源与 `mut sb` 相交，**无论是否下沉均在原调用处统一静态报 `E0106_READONLY_PARAM_MUTATION`**；✅ 后者 `sb.len()` 返回独立标量后借用即结束，双路径均 0 诊断通过 |

---

## 5. 落地触点清单与新增诊断码登记

### 5.1 新增诊断码、运行期故障名与属性登记（[`R15`](../reference/15_diagnostics_registry.md) / [`R16`](../reference/16_attributes_registry.md)，零现行冲突）

已全量核查 `R15`、`R16` 及全部活跃提案（`E0101`–`E0118` 已占用，`E0119` 空闲），本提案**仅新增 1 个编译期诊断码、1 个可恢复运行期故障名，并扩展 2 项属性描述符**（其余语法错误复用 `E0105`，`Display` 约束不满足复用 `E0515`，用户固有方法与所实现 trait 的 `@builtin(builtin_default)` 成员同名遮蔽扩入 `E0317`，`error` 禁手写 `impl Display` / `impl Debug` 扩入 `E0218`）：

| 类别 | 名称 | 级别 / 归属 | 状态 | 定义处 | 判定 / 作用 |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **诊断码** | `E0119` / `E0119_MULTILINE_STRING_INDENT` | E | 已分配 *(拍板后登记)* | `R14 §1.6` | 多行反引号字符串（`` `...` `` 或 `` f`...` ``）的闭合 `` ` `` 未独占一行，或某非空正文行的前导空白未以闭合 `` ` `` 前导空白为精确前缀（缩进不足或 Space/Tab 混用不一致） |
| **运行期故障** | `FORMAT_ERROR_IN_MEMORY` | 可恢复 | 已分配 *(拍板后登记)* | `R03 §1.2`、`R15 §4` | `f"..."` 插值脱糖或 `Display.to_string` 写入内存 `StringBuf` 时，用户 `impl Display.fmt_display` 返回了 `err(FmtError)` |
| **属性扩展** | `@builtin(builtin_default)` | 声明（`R16`） | 拍板后扩展 | `R16 §2`、`R17 §0` | 仅限 `ownerPkg === "<builtin>"` 内建 trait 成员声明（`FmtWrite.write_char`、`Display.to_string`），标明由编译器/运行时提供默认实现，不要求用户 `impl` 覆写 |
| **属性新增** | `@std_fmt_sink("write" \| "writeln")` | 声明（`R16`） | 拍板后登记 | `R16 §2`、`R01 §2` | 仅限 `ownerPkg === "std"` 的 `FnDecl` 声明属性（用户包使用报 `E0112`），按声明身份标记流式格式化下沉入口（`std.fmt.write` / `writeln`），与导入别名无关 |

### 5.2 全链路触点清单

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **正式规范卷** | [`R01` §1.1、§2](../reference/01_declarations_expressions_and_control_flow.md)<br>[`R02` §3](../reference/02_type_system.md)<br>[`R03` §1.2、§1.5](../reference/03_traits_and_generics.md)<br>[`R04` §1.1、§2.3](../reference/04_errors_and_effects.md)<br>[`R05` §7.3](../reference/05_modules_blueprints_and_stdlib_surface.md)<br>[`R14` §1.6、附录 A](../reference/14_grammar_reference.md)<br>[`R15` §2、§4](../reference/15_diagnostics_registry.md)<br>[`R16` §2](../reference/16_attributes_registry.md)<br>[`R17`](../reference/17_builtins_registry.md) & [`RT-Vol.1` §2.3](../runtime/01_allocator_and_string_rt.md) | 1. `R14` §1.6 与附录 A 补齐反引号串 `RawStringLit`、`InterpStringExpr` 产生式及独占闭合行缩进剥离规则（销项 §1.6 #5），运行 `grammar-sync`；<br>2. `R15` §2 登记 `E0119_MULTILINE_STRING_INDENT`、扩写 `E0218`（覆盖 `impl Display`/`impl Debug` for `error`）与 `E0317`（覆盖用户固有方法与所实现 trait 的 `@builtin(builtin_default)` 成员同名遮蔽，不论签名异同），§4 登记 `FORMAT_ERROR_IN_MEMORY`，运行 `diag-sync`；<br>3. `R16` §2 扩展 `@builtin(builtin_default)`、登记 `@std_fmt_sink` 并支持反引号串作属性实参，运行 `attr-sync`；<br>4. `R02 §3` / `R05 §7.3` / **`RT-Vol.1` §2.3 第 2 条（同步修复既有尺寸对齐缺口）** 增补 `StringBuf` $3P$ 布局与强制 `__jn_try_realloc` 收缩冻结契约；<br>5. `R03 §1.2` / `§1.5` 增补 `FmtWrite`、`Display`（含浮点逐字节规范形与内建 `to_string` 一致性）与 `Debug` 全类型矩阵（含不透明摘要与非 `pub` 枚举隐藏载荷）；`R04 §1.1` 增补 `error`/`AnyError` 自动 `Display`/`Debug` 与禁覆写条款。 |
| **内建蓝图真值源** | `library/builtin/string.jni`<br>`library/builtin/marker.jni`<br>`library/builtin/scalars.jni`<br>`library/builtin/{vec,slots,domains,arena}.jni` | 1. `marker.jni` 登记 `FmtError`、`FmtWrite`（`write_char` 标 `@builtin(builtin_default)`）、`Display`（`to_string` 标 `@builtin(builtin_default)`）、`Debug` 及 `Ordering`/`FaultCode` 的 `Debug`；<br>2. `string.jni` 登记 `StringBuf` 及其方法与 Trait 实现（`with_capacity`/`reserve` 不写 `requires`，按 `G-37` 走 `BAD_LENGTH`），补 `String`/`str`/`literal` 的 `Display` + `Debug`；<br>3. 其余内建 `.jni` 为各标量、切片、数组、可空、容器、句柄补齐 `impl Display` / `impl Debug` 声明并运行 `builtin-sync`（扩展 `builtin_sync.ts` 解析 `@builtin(builtin_default)`）。 |
| **编译器前端与语义层** | `compiler/src/frontend/lexer.ts`<br>`compiler/src/frontend/rd_parser.ts`<br>`compiler/src/core/{ast,lower}.ts`<br>`compiler/src/resolve/resolver.ts`<br>`compiler/src/verify/decl_check/{bounds,check,synth,codes}.ts`<br>`compiler/src/verify/{borrow_cfg/build,ownership_checker,effect_inferencer}.ts` | 1. `lexer.ts` 实现 `` `...` ``（```` `` ```` 转义 + 独占闭合行缩进剥离 + `E0119`）与 `f"..."` / `` f`...` `` 嵌套插值词法栈（禁槽内换行/注释，四步确定性管线）；<br>2. `rd_parser.ts` / `core` 解析并定型 `InterpStringExpr`（0 槽退化 `literal`、多槽按期望类型定型 `Temp_stmt` `str` 或 `String`、逐槽校验 `T: Display` 并给 `fmt.debug` 修复处方、按 `@std_fmt_sink` 声明身份流式下沉并生成先求值后写出的块值表达式）；<br>3. `bounds.ts` 实现 `Debug` 的全矩阵与共归纳 `pub`-only 自动合成判定（对齐 `IT-8`，非 `pub` 枚举隐藏载荷）；`impl` 检查拦用户固有 `to_string` + `impl Display`（`E0317`）与 `error` 手写 `Display`/`Debug`（`E0218`）；`effect_inferencer.ts` 计入插值槽 `boundCalls: [(T, Display, fmt_display)]`。 |
| **双后端与运行时** | `compiler/runtime/jrt.ts` & `backend/js/gen.ts`<br>`runtime/c99/` & `compiler/src/backend/{lower,c99}/` | 1. `jrt` 与 `libjenny_rt` 实现 `StringBuf`（C99 `into_string` 在 `cap > len` 时强制 `__jn_try_realloc` 收缩至 `8 + byte_len`，100% 通过 `--rt-audit=alloc`；`jrt` 视图代际冻结对齐 `E0202`/`EXCLUSIVE_VIOLATION`）；<br>2. 双后端实现 binary32 专用最短往返 `f32` 与 binary64 `f64` 格式化、发射内建类型与名义 `struct`/`enum` 的 `Display` 与 `Debug`，以及 `FORMAT_ERROR_IN_MEMORY` 可恢复故障，通过 `E50` 32/64 位双后端差分。 |
| **标准库与知识包** | `library/std/fmt/mod.{jni,jn}`<br>`.agents/skills/jenny-coding/` | 冻结 `std.fmt` 蓝图（`@std_fmt_sink` `write`/`writeln`、`dyn` 栈视图适配器 `DebugAdapter`/`Padded`、`RadixInt`/`FloatFmt`/`JoinedSlice`/`HexBytes` 及 `P-39` 后的 `InlineTextBuf<N>`）；不在 `std.str` 导出重复别名 `StringBuilder`，同步更新迁移说明与 `jenny-coding` Skill。 |

---

## 6. 分步实施拆分

为控制单切片变更半径并与 `M0.3.1` 其他特性正交推进，拆分为 **3 个递进切片**：

1. **切片 `P06-1`（纯词法/语法静态字面量先行，零运行时与标准库耦合）**：
   - 落地反引号单/多行免转义字面量 `` `...` ``（含 ```` `` ```` 转义、CRLF 归一化、独占闭合 `` ` `` 行缩进剥离与 `E0119_MULTILINE_STRING_INDENT`），同步更新 `R14`、`R15`、`R16`（属性位支持反引号串）、生成物、打印器往返测试与词法/语料正反例；
2. **切片 `P06-2`（内建 `StringBuf`、`FmtWrite`/`Display`/`pub`-only `Debug` 与 `f"..."` / `` f`...` `` 双后端闭环；前置依赖：`FFI-1` `P-02 v3.2` 落地以提供 `raw(mut) u8`）**：
   - 同批落地 `library/builtin/*.jni`、`R01`–`R05`/`R15`–`R17`/**`RT-Vol.1 §2.3`**、`@builtin(builtin_default)` 与 `@std_fmt_sink`、插值词法栈与按期望类型定型脱糖、`FORMAT_ERROR_IN_MEMORY`、全矩阵 `pub`-only `Debug` 自动合成、`jrt` + `C99`（64/32 位，含 `into_string` 强制收缩与 `--rt-audit=alloc` 验真）双后端代码生成与 `E50` 黄金差分；
3. **切片 `P06-3`（`std.fmt` 正式版蓝图人工冻结与实现 + `InlineTextBuf<N>` 联动）**：
   - 按 [`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 批次 S2b 人工精雕冻结 `library/std/fmt/mod.jni`（含 `@std_fmt_sink` `fmt.write`/`writeln`、`dyn` 视图适配器 `DebugAdapter`/`Padded` 及 `P-39` 合入后的 `InlineTextBuf<N>`），经 `frozen_jni` 双后端 + `max_allocs = 0` 门禁交付 `std.fmt`。

---

## 7. 回测反查（对照 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

- 触及 [`R14`（词法、文法产生式与往返打印）](../reference/14_grammar_reference.md)：必跑 **`E1`（`grammar-check`）、`E4`、`E5`、`E6`（词法与 `fence_extractor`）、`E8`（AST 打印往返）、`E12`、`E13`、`E15`（`spec_audit` 17 章零债门禁）**；
- 触及 [`R15`（新增 `E0119`）](../reference/15_diagnostics_registry.md)：必跑 **`E2`（`diag-check`）、`E11`（计数快照）、`E16`（新增 `E0119-N*`/`P*` 语料）**；
- 触及 [`R09`（`StringBuf.as_str`/`as_bytes` `ret_view = "selfPlace"` 与 `mut dyn FmtWrite` 独占借用封锁）](../reference/09_views_and_origin.md) 及 [`R02` §3（地址稳定与 RC 头同构）](../reference/02_type_system.md)：反查公理 **`A1`、`A3`、`A4`、`A5`、`A6`、`A7`、`A12`、`A16`**，必跑 **`E14`（35 号公理语料）、`E23`（参考执行差分）、`E24`（差分 Fuzz）、`E27`（视图逃逸矩阵）、`E28`（类型矩阵）**；
- 触及 [`library/builtin/*.jni` 与谓词封闭表 `StringBuf` `UniqueMove ∧ NeedsDrop ∧ Send ∧ Sync`](../reference/17_builtins_registry.md)：反查公理 **`A1`、`A12`、`A14`**，必跑 **`E9`、`E25`、`E26`（`builtin-check`）、`E42`（`formal_check.ts`）**；
- 触及 C99 原生运行时与代码生成：必跑 **`E48`（C99 runtime 64/32 位单测）、`E49`（ABI 布局对账）、`E50`（`jrt ↔ C99` 双后端黄金差分）**。

---

## 8. 待裁定项汇总（主轴已按 2026-12-09 用户确认锁定，共 11 项边界细则 `P06-Q1`～`Q11` 供整案拍板）

> **2026-12-09 用户已预确认锁定的三大主轴**：
> 1. 调用点采用 **`f"..."` / `` f`...` `` + `{expr}` 零暗语表达式插值**（字面花括号双写 `{{`/`}}`）+ `std.fmt` 强类型包装器 + 链式底层双轨；
> 2. 多行与免转义统一为 **`` `...` `` 反引号字面量**（字面反引号双写 ```` `` ````，取消 `"""..."""` 与 `r"..."`/`r#"..."#`）；
> 3. 拆分 **`Display`（显式）与 `Debug`（全 `struct` 自动合成，仅输出 `pub` 字段，手写 `impl Debug` 可覆写）**。

以下 11 项实施边界细则（原 `Q1`～`Q5` 按红队评审补强，新增 `Q6`～`Q11` 对应独立红队评审 B-1/B-2/M-3/M-4/M-6/M-7；`v2.1` 正文已按全部推荐方案统一撰写）供用户一次拍板：

| 编号 | 边界议题 | 备选方案、红队意见与推荐建议 |
| :-: | :--- | :--- |
| **`P06-Q1`** | **`struct` 自动合成 `Debug` 跳过非 `pub` 字段时的尾随省略提示** | • **方案 A（推荐，红队同意）**：当 `struct` 存在至少 1 个未输出的非 `pub` 字段（含模块私有、`pkg` 字段及 `P-16 v2` 落地后的 `@meta("debug_skip")`）时，输出尾随 `, ..`（如 `DbConn { host: "db", .. }`；全私有输出 `Secret { .. }`；无隐藏输出 `Point { x: 1, y: 2 }`）。<br>• **方案 B**：不输出 `, ..`，全私有字段直接输出 `Secret {}`。 |
| **`P06-Q2`** | **`Display` 是否携内建默认方法 `to_string` 及 `[]T`/`Vec` 现行 `to_string` 处置** | • **方案 A（推荐，满足红队 M-1 与复核 R-2 全部条件）**：① 以 `@builtin(builtin_default)` 登记 `Display.to_string`（与 `FmtWrite.write_char`）；② 内建实现 `Display` 的类型固有 `to_string` 与 `fmt_display` 逐字节一致（`E50` 验真）；③ 用户固有方法与所实现 trait 的任一 `@builtin(builtin_default)` 成员同名（不论签名异同）一律静态报 `E0317`；④ 现行 `[]T`/`mut []T`/`Vec<T>` 固有 `to_string` 默认保留兼容且与 `Debug` 格式对齐（子选项 A2：在 `v0.3` 退役改走 `fmt.debug`）。<br>• **方案 B**：`Display` 仅含 `fmt_display`，转 `String` 统一写 `f"{x}"` 或 `std.fmt.to_string(x)`。 |
| **`P06-Q3`** | **`error` 类型与 `Display`/`Debug` 的覆写边界（对齐 `R04 §2.3`）** | • **方案 A（推荐，红队同意）**：全体 `error` 与 `AnyError` 内建自动实现 `Display`（流式输出 `R04` `self.format()` 错误链）与 `Debug`；**对称禁止**在 `error` 上手写 `impl Display` 与 `impl Debug`，统一报 **`E0218`**（同步扩展 `R15` `E0218` 文案，删去误配 `E0513`），定制单层消息走唯一入口 `pub fn message(self) -> String`。<br>• **方案 B**：允许 `error` 单独手写 `impl Display`/`impl Debug`。 |
| **`P06-Q4`** | **`StringBuf` 与 `P-36` `StringBuilder` 的命名与去重** | • **方案 A（推荐，采纳红队 m-8 精简）**：内建真值源定名为 `StringBuf`（与 `SlotBuf`/`InlineBuf` 家族一致），**不在 `std.str` 导出重复别名 `pub type StringBuilder`**（坚守单一规范写法，仅在迁移文档中注明取代 `P-36 §4.2.4` 旧草案）。<br>• **方案 B**：内建类型定名 `StringBuf` 且在 `std.str` 额外导出 `pub type StringBuilder = StringBuf`。 |
| **`P06-Q5`** | **有符号负整数在 `fmt.hex` / `fmt.bin` / `fmt.oct` 下的输出语义** | • **方案 A（推荐，红队同意）**：按该有符号整数**同位宽补码无符号位模式**输出（`isize`/`usize` 按目标平台字长 $W \in \{32, 64\}$，明确记为 `E50` 32/64 位预期规范差异）。<br>• **方案 B**：负有符号数前置 `"-"` 号输出绝对值进制。 |
| **`P06-Q6`** | **插值字面量在 `str` / `str?` / `str ! E` 期望位置的定型（B-1 / 复核 R-3）** | • **方案 A（推荐，红队方案 ①）**：$m \ge 1$ 槽插值字面量按上下文期望类型定型——期望 `str`、`str?` 或 `str ! E` 时（如 `println(f"...")`、`log_opt(f"...")`、`fmt.write` 非下沉路径）产出 `Temp_stmt` `str` 视图（自动可空/错误提升，语句出口按真实 `8 + cap` 释放，跨语句逃逸报 `E0207`）；其余位置定型为 `String`。<br>• **方案 B**：`f"..."` 恒定型为 `String`，并将 `std.io.print*` / `std.fmt.write*` 形参改为 `dyn Display`（或泛型 `<T: Display>`）。 |
| **`P06-Q7`** | **插值槽与 `Display.to_string` 写入 `StringBuf` 遇 `FmtError` 的处置（M-3）** | • **方案 A（推荐，红队推荐 (a)）**：触发新增可恢复级运行期故障 **`FORMAT_ERROR_IN_MEMORY`**（登记于 `R15 §4`），并在 `R03` 规定用户 `impl Display` 写入内存汇聚器时不应返回 `err`，保持 `f"..."` 零 `! FmtError` 心智负担。<br>• **方案 B**：截断当前槽并继续拼接；**方案 C**：含槽 `f"..."` 改为返回 `String ! FmtError`。 |
| **`P06-Q8`** | **`fmt.write` / `writeln` 下沉的识别依据、求值序与 `out` 别名检查（M-4 / 复核 R-1）** | • **方案 A（推荐，已闭环复核 R-1）**：① 通过仅 `std` 可用的 `@std_fmt_sink` 按声明身份识别；② 下沉与非下沉两条路径**统一先按左到右全求值全部槽（具名位置只读借用、右值进 `Temp_stmt`），再依次写出**，下沉展开为 `void ! FmtError` 块值；③ 槽的 `PlaceRoot`/`Origin` 与 `out` 位置祖先相交时在原调用处（下沉前）统一静态报 `E0106`，保证两条路径 100% 同判等价。<br>• **方案 B**：下沉路径采用边求值边写出短路语义（会令是否命中下沉改变副作用可观测顺序）。 |
| **`P06-Q9`** | **`f"..."` / `` f`...` `` 是否豁免 `R01 §1.1` 规则一声明处类型标注（M-6）** | • **方案 A（推荐，红队推荐）**：**不豁免**——维持 `R01 §1.1` 六种名义构造不变，`val s: String = f"..."` 与裸字面量一样须在声明处显式标注类型（违者报 `E0311`），且与 `P06-Q6` 按期望类型定型天然协同。<br>• **方案 B**：扩展 `R01 §1.1` 新增第 7 种免标注形态（含槽 `f"..."`）。 |
| **`P06-Q10`** | **`Debug` 复合/引用类型矩阵补全与 `enum` 载荷私有化规则（M-7）** | • **方案 A（推荐，红队推荐）**：① `gc`/`handle`/`arena`/`borrow`/`raw`/`shared`/`fn`/`dyn`（非 `Debug`）一律输出不解引用、无地址的确定性摘要（如 `"gc(..)"`、`"fn(..)"`），根除 `gc` 环爆栈并保 `E50` 确定性；② `pub enum` 自动合成输出载荷，非 `pub`（私有/`pkg`）`enum` 自动合成隐藏载荷为 `"<Enum>.<Variant>(..)"`，防内部凭据枚举绕过私有化；③ 递归满足性取共归纳最大不动点。<br>• **方案 B**：非 `pub` 枚举同样默认打印全部载荷。 |
| **`P06-Q11`** | **`StringBuf.into_string` 在 `cap > len` 时与 `__jn_str_release` 尺寸契约冲突（B-2）** | • **方案 A（推荐，红队推荐）**：`cap == len` 时 $O(1)$ 原地零拷贝冻结；`cap > len` 时**由实现强制**执行 `__jn_try_realloc(hdr, 8 + cap, 8 + byte_len, 8)` 收缩至精确尺寸（失败回退精确分配+拷贝），100% 通过 `--rt-audit=alloc`，并**同批修订现行 `RT-Vol.1 §2.3` 第 2 条**。<br>• **方案 B**：修改 `RT-Vol.1` `String` 头部布局额外存储 `cap`（改动面与内存开销大，不推荐）。 |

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

---

## 附录 C：`v2 → v2.1` 独立红队评审修订对账表（2026-12-11）

> **依据**：[附录 B（`claude-acceptance` 独立红队评审报告）](#附录-b独立红队评审报告claude-acceptance2026-12-11)（共 Blocker 2 / Major 8 / Minor 9；附录 B 原文保留不动）。

| 评审编号 | 级别 | 原问题摘要 | `v2.1` 修订处置与对应章节 | 性质 |
| :-: | :-: | :--- | :--- | :-: |
| **B-1** | Blocker | `f"..."` 定型 `String` 不能进 `str` 形参，`println(f"...")` 与 `fmt.write` 非下沉路径报错 | **已闭环（§3.1、§3.1.2 #3、C-11、`P06-Q6`）**：采纳方案 ①——含槽 `InterpStringExpr` 按期望类型定型，期望 `str` 时产出 `Temp_stmt` `str` 视图（语句出口按真实 `8 + cap` 释放，跨语句逃逸报 `E0207`），其余位置定型为 `String`。 | 待裁定（已按推荐入稿） |
| **B-2** | Blocker | `into_string` 在 `cap > len` 时与 `__jn_str_release` 按 `8 + byte_len` 释放冲突，审计模式 `abort` | **已闭环（§2 #3、§3.2.1 #4、§5.2、C-08、`P06-Q11`）**：采纳强制收缩方案——`cap == len` 时 $O(1)$ 原地零拷贝冻结，`cap > len` 时由实现强制 `__jn_try_realloc(hdr, 8 + cap, 8 + byte_len, 8)` 收缩（失败回退精确分配+拷贝），诚实改写 C 维主张，并将 `RT-Vol.1 §2.3` 纳入同批修订触点。 | 待裁定（已按推荐入稿） |
| **M-1** | Major | `Display.to_string` 缺默认体承载机制、与固有 `to_string` 静默分叉、`[]T`/`Vec` `to_string` 去留未定 | **已闭环（§3.3.1、§5.1–§5.2、`P06-Q2`）**：新增 `@builtin(builtin_default)` 登记入 `R16`/`builtin-sync`；规定内建固有 `to_string` 与 `fmt_display` 逐字节一致（`E50` 验真）；用户类型同时提供固有 `to_string` 与 `impl Display` 静态报 `E0317`；`[]T`/`Vec` 现行 `to_string` 明确兼容口径并入 `P06-Q2`。 | 待裁定（已按推荐入稿） |
| **M-2** | Major | `FmtWrite.write_char` 蓝图体堆分配、静默吞错、多写 `mut` | **已闭环（§3.3.1）**：蓝图签名去体并改标 `@builtin(builtin_default)`；正文明文规定 4B 栈缓冲零堆 UTF-8 视图直传 `self.write_str`、原样透传 `FmtError`、移除多写 `mut`。 | 直接修订 |
| **M-3** | Major | 插值槽 `FmtError` 通道未定义、脱糖调用了不存在的 `write_display` | **已闭环（§3.1.2 #4、§5.1、`P06-Q7`）**：脱糖改为直接调用 `e_k.fmt_display(mut __buf)`；用户 `impl Display` 写入内存 `StringBuf` 返回 `err` 时触发新增可恢复级运行期故障 `FORMAT_ERROR_IN_MEMORY`。 | 待裁定（已按推荐入稿） |
| **M-4** | Major | `fmt.write` 下沉用 `?` 穿透外层函数、求值序不等价、识别依据未定、示例多写 `mut` | **已闭环（§3.1.2 #5、§3.3.4、§5.1、C-10、`P06-Q8`）**：登记仅 `std` 可用的 `@std_fmt_sink` 声明属性按声明身份识别；下沉展开为 `void ! FmtError` 块值表达式；规定“先左到右全求值、再流式写出”；按 `P-38` Q3 校准所有 `mut` 示例。 | 待裁定（已按推荐入稿） |
| **M-5** | Major | `DebugAdapter<T>`/`Padded<T>` 按值存借用形参在定义处报 `E0211`，C-06 跑不通 | **已闭环（§3.3.4、C-06）**：改写为含 `dyn Debug` / `dyn Display` 字段的非泛型栈视图适配器 `DebugAdapter` / `Padded`（对齐探针 q4 实测 0 诊断），零拷贝支持 `UniqueMove`。 | 直接修订 |
| **M-6** | Major | `val msg = f"..."` 免标注与 `R01 §1.1` 规则一冲突 | **已闭环（§3.1.2 #3、C-03、`P06-Q9`）**：删除免标注主张，保持 `R01 §1.1` 六种名义构造不变，`val`/`var` 声明处须显式标注类型（违者 `E0311`），同步更新 C-03。 | 待裁定（已按推荐入稿） |
| **M-7** | Major | `Debug` 矩阵缺 `gc`/`raw`/`fn`/`dyn`/`shared`/`borrow`/`SlotBuf`/`InlineBuf`、`enum` 载荷绕过私有化、递归未定义 | **已闭环（§3.3.3、`P06-Q10`）**：补全全部类型族，对 `gc`/`handle`/`arena`/`borrow`/`raw`/`shared`/`fn`/`dyn` 采用无地址不解引用确定性摘要；按 `pub` / 非 `pub` 分流 `enum`（非 `pub` 输出 `"<E>.<V>(..)"`）；明确递归满足性取共归纳最大不动点与 `STACK_OVERFLOW` 边界。 | 待裁定（已按推荐入稿） |
| **M-8** | Major | 多行 `` f`...` `` 跨行插值、注释与缩进剥离顺序未定义 | **已闭环（§3.1.2 #2）**：明文禁止插值槽内裸换行与注释（报 `E0105`），确立“词法切分 → 换行归一化 → 槽作非空白原子占位符做缩进剥离 → 反转义”四步确定性管线。 | 直接修订 |
| **m-1** | Minor | `error` 手写 `Display` 误配 `E0513`，`impl Debug` 未对称说明 | **已闭环（§3.3.2、§3.3.3、§5.1、C-07、`P06-Q3`）**：删去 `E0513`，统一扩入 `E0218` 并对称禁止 `error` 手写 `impl Debug`。 | 直接修订 |
| **m-2** | Minor | `.jni` 围栏触发条件只提 `>= 2` 字面反引号，漏算 1 字面 + 闭合 = 3 反引号 | **已闭环（§3.1.1 #4）**：准确写明 `>= 开启长度`（默认 3）触发条件及 `>= 1` 字面反引号 + 闭合反引号 = 3 的边界，附外层加长围栏提示。 | 直接修订 |
| **m-3** | Minor | 反引号作属性实参缺 `R16` 同步；未明文禁 `f"..."` 进属性与 `const` | **已闭环（§3.1.1 #4、§3.1.2 #2、§5.2）**：将反引号属性实参列入 `R16`/`P06-1` 触点；明文禁止 `f"..."`（含 0 槽）用于属性实参、`const`、模式与 `import`。 | 直接修订 |
| **m-4** | Minor | 浮点 `Display` 未定死 `1.0`、指数阈值、特殊值及 `f32` 专用最短算法 | **已闭环（§3.3.2、§5.2）**：与现行 `emit_decl.ts` / `jrt` 逐字节对齐（`"NaN"`/`"Infinity"`/`"-Infinity"`/`"0"`、`1.0→"1"`、$-6 < n \le 21$ 定点阈值），明文规定 `f32` 采用 binary32 专用最短往返算法。 | 直接修订 |
| **m-5** | Minor | `isize`/`usize` 在 `fmt.hex` 下的 32/64 位差异未说明 | **已闭环（§3.3.4、`P06-Q5`）**：明确按目标字长 $W \in \{32, 64\}$ 输出并标注为 `E50` 32/64 位预期规范差异。 | 直接修订 |
| **m-6** | Minor | `Debug` 类型名是否含泛型实参与模块限定未定义 | **已闭环（§3.3.3 #2）**：锁定为声明处短名 `<DeclName>`，不带模块前缀与泛型实参。 | 直接修订 |
| **m-7** | Minor | `with_capacity` 契约与 `BAD_LENGTH`、`raw(mut)` 依赖 `FFI-1`、`StringBuf` `Hash` 一致性 | **已闭环（§3.2.1 #5、§3.2.2、§6）**：明确不写 `requires` 按 `G-37` 报 `BAD_LENGTH`；`P06-2` 明示前置依赖 `FFI-1`；锁定 `Hash for StringBuf` 与同字节 `String`/`str`/`literal` 相等。 | 直接修订 |
| **m-8** | Minor | `std.str` 导出重复别名 `StringBuilder` 违背单一写法原则 | **已闭环（§3.2、§5.2、`P06-Q4`）**：不在 `std.str` 导出 `pub type StringBuilder`，仅在迁移说明中注明。 | 待裁定（已按推荐入稿） |
| **m-9** | Minor | 多行闭合反引号紧贴正文静默 $K=0$ 易意外保留缩进 | **已闭环（§3.1.1 #3、§5.1、C-02）**：多行形态强制要求闭合 `` ` `` 独占一行，否则报 `E0119`。 | 直接修订 |

---

## 附录 D：`v2.1` 定点复核（claude-acceptance，2026-12-11）

> **复核对象**：`a2a474623`（`agy-design` 修订）。**方法**：对照附录 B 与附录 C 逐条回读正文，核对正文新引用的规范条文与源码，补跑 8 个 `check` 探针（[`docs/tests/2026-12-11_p06_p23b_rereview_probes/`](../../../tests/2026-12-11_p06_p23b_rereview_probes/run_probes.sh)，实测 8/8）。附录 A、附录 B 原文核对未被改动（修订前后该段为逐字节前缀关系）。

### D.1 结论

**2 个 Blocker 已闭环；8 个 Major 中 7 个闭环，M-4 部分闭环，遗留 1 个 Major（D.3 R-1）；9 个 Minor 全部闭环；新增 Minor 2 个。**

建议作者只改 §3.1.2 第 4、5 条（R-1），R-2、R-3 顺手补上。改完由复核方对这两条做定点确认即可交用户拍板 `P06-Q1`～`Q11`，不需要再开整轮评审。

### D.2 逐项复核

| 编号 | 复核结论 | 依据 |
| :-: | :-: | :--- |
| B-1 | 闭环 | 含槽插值按期望类型定型。现行 `val s: str = mk().as_str()` 报 `E0207`（探针 t1），与 §3.1.2 第 3 条所写的 `E0207` 一致；0 槽退化依据 `R02 §1.4`（`literal` 兼容 `str` 与 `String`）成立。期望类型覆盖面见 R-3 |
| B-2 | 闭环 | `__jn_try_realloc(ptr, old_size, new_size, align)` 在 `runtime/c99/rt_core.h:136` 现行存在；`RT-Vol.1 §2.3` 已列入同批触点；§2 的 C 维改为“目标值（待实测）” |
| M-1 | 闭环 | `@builtin(builtin_default)` 承载默认体；内建固有 `to_string` 与 `fmt_display` 逐字节一致纳入 `E50`。规则覆盖面见 R-2 |
| M-2 | 闭环 | `write_char` 改为 4 字节栈缓冲，透传 `FmtError`，去掉多写的 `mut` |
| M-3 | 闭环 | 脱糖改调 `fmt_display`；`FORMAT_ERROR_IN_MEMORY` 登记 `R15 §4` |
| M-4 | **部分闭环** | 识别依据（`@std_fmt_sink` 按声明身份）与块值 `void ! FmtError` 已解决；求值序等价与别名问题遗留，见 R-1 |
| M-5 | 闭环 | `DebugAdapter` / `Padded` 改为 `dyn` 视图字段，与原评审探针 q4（0 诊断）同构 |
| M-6 | 闭环 | 保持 `R01 §1.1` 规则一，声明处须标注 |
| M-7 | 闭环 | 引用 / 擦除类型取无地址不解引用摘要；非 `pub` 枚举隐藏载荷；递归取共归纳 |
| M-8 | 闭环 | 槽内禁裸换行与注释；四步管线顺序确定 |
| m-1～m-9 | 闭环 | m-4：`compiler/src/backend/c99/emit_decl.ts` 中 `__jn_str_to_string_f64` 输出 `NaN` / `Infinity` / `-Infinity` / `0`，定点阈值 `k <= n <= 21`、`-6 < n <= 0`，与 §3.3.2 一致 |

### D.3 遗留与新增问题

#### R-1（Major，M-4 遗留）　下沉路径与非下沉路径仍不等价：求值序不一致、临时槽语义未定、`out` 与槽别名未处理

1. **求值序不一致**：§3.1.2 第 4 条的非下沉脱糖是交错执行的（求 `e_0` → `e_0.fmt_display` → 求 `e_1` → …）；第 5 条的下沉路径先求值全部槽、再依次写出，却写“与非下沉路径完全等价”。槽表达式或用户 `fmt_display` 有可观测效果（如写日志）时，两条路径的效果次序不同，是否命中下沉仍会改变可观测顺序。这正是 M-4 要消除的问题。
2. **临时槽的绑定语义未定**：伪码 `val __v0 = e_0` 按现行语义，对具名 `UniqueMove` 位置是隐式移动，报 `E0211`。探针 t8：`val t: Vec<isize> = v` 报 `E0211`。
3. **`out` 与槽别名**：`fmt.write(mut sb, f"{sb}")`（`StringBuf` 实现 `Display`）下沉后等价于 `sb.fmt_display(mut sb)`。§3.3.1 自己写明这一形态须报 `E0106`，否则自追加扩容会让读视图悬垂。在非下沉路径下，这只是读 `sb` 写入一块新缓冲。
   - 现行检查器对“同一调用里 `mut` 借出 `b`、另一实参经 `b` 取视图”报 `E0106`，即使该实参最终是一个新串（探针 t7、t6）。
   - 同样情形下，只读取标量（`v.len()`）则放行（探针 t5）。
   - 提案没有说明槽读取 `out` 时是报错还是回退。若下沉展开发生在借用检查之后，就会漏检。

**建议**：
- ① 两条路径统一规定为“先按左到右求值全部槽，再依次写出”，非下沉脱糖同步改写。`StringBuf` 写入不会失败，这样改对非下沉路径没有代价。
- ② 写明槽的绑定语义：具名位置按只读借用登记，不移动也不复制；右值临时量归 `Temp_stmt`。
- ③ 任一槽的 `PlaceRoot` / `Origin` 与 `out` 的位置祖先相交时，按 `R09 §3.1` 规则 0 在原调用处统一报 `E0106`，两条路径同判，保证“是否下沉不改变程序是否合法”。§4 对照表补这一反例。

#### R-2（Minor）　固有方法遮蔽 `builtin_default` 成员的拦截只覆盖 `to_string`

§3.3.1 只对“固有 `to_string` + `impl Display`”报 `E0317`。`FmtWrite.write_char` 同样是 `builtin_default` 成员：用户类型若既有固有 `write_char` 又 `impl FmtWrite`，按现行解析序会由固有方法静默优先（原评审探针 q3：0 诊断），同样产生输出分叉。

**建议**：把规则写成“固有方法与本类型所实现 trait 的 `builtin_default` 成员同名即报 `E0317`”，并写明签名不同（如 `to_string(self, radix: u8)`）时是否同样拦截。

#### R-3（Minor）　期望类型 `str?`、`str ! E` 未定义

§3.1.2 第 3 条只列“期望类型为 `str`”。`fn f(s: str?)` 传入 `f"..."` 会落入 `String` 分支，而按 `R02 §1.4`，`String` 不兼容 `str?`，报 `E0345`。

**建议**：明确可空 `str?`（经可空提升）同样定型为 `Temp_stmt` `str`，或在正文列为已知限制并给出写法。

### D.4 待裁定项意见

- `P06-Q1`～`Q7`、`Q9`～`Q11`：同意推荐方案。
- `P06-Q8`：同意方案 A，以 R-1 的修订为前提。
- 本轮无新增待裁定项。

---

## 附录 E：`v2.1 → v2.2` 定点复核修订对账表（2026-12-11）

> **依据**：[附录 D（`claude-acceptance` `v2.1` 定点复核报告）](#附录-dv21-定点复核claude-acceptance2026-12-11)（共 1 Major / 2 Minor；附录 A、B、C、D 原文均保留不动）。

| 复核编号 | 级别 | 原问题摘要 | `v2.2` 修订处置与对应章节 |
| :-: | :-: | :--- | :--- |
| **R-1** | Major（M-4 遗留） | 非下沉交错求值 vs 下沉先全求值不等价；伪码 `val __v0 = e_0` 对独占值触发 `E0211`；`fmt.write(mut sb, f"{sb}")` 别名未统一拦截 | **已闭环（§3.1.2 #4/#5、§4 `C-12`、`P06-Q8`）**：① 两条路径统一改为“先左到右全求值全部槽，再依次写出”；② 废除 `val __v0 = e_0`，明文规定具名位置建只读借用（不移动、不复制）、右值进 `Temp_stmt`；③ 槽 `PlaceRoot`/`Origin` 与 `out` 位置祖先相交时在原调用处（下沉前）统一报 `E0106`，双路径 100% 同判，并补 `C-12` 对照例。 |
| **R-2** | Minor | 固有方法遮蔽 `builtin_default` 的拦截只覆盖 `to_string`，漏掉 `FmtWrite.write_char` 及不同签名同名方法 | **已闭环（§3.3.1、§5.1–§5.2、`P06-Q2`）**：泛化为通则——用户固有方法与所实现 trait 的任一 `@builtin(builtin_default)` 成员同名（不论签名异同）一律静态报 `E0317`。 |
| **R-3** | Minor | 期望类型 `str?` / `str ! E` 落入 `String` 分支导致 `E0345` | **已闭环（§3.1.2 #3、§4 `C-11`、`P06-Q6`）**：明确 `str`、`str?`、`str ! E` 均定型为 `Temp_stmt` `str` 视图并按 `R02 §1.4` 自动完成可空/错误提升，跨语句逃逸同报 `E0207`。 |

---

## 附录 F：`v2.2` 二轮定点复核（claude-acceptance，2026-12-11）

> **复核对象**：`5a1415b08`（`agy-design` 修订）。附录 A～D 原文核对未被改动。

### F.1 结论

**附录 D 的 R-1（Major）、R-2、R-3 全部闭环，无新增问题。可交用户拍板 `P06-Q1`～`Q11`。**

### F.2 逐项复核

| 编号 | 复核结论 | 依据 |
| :-: | :-: | :--- |
| R-1 | 闭环 | §3.1.2 第 4、5 条统一为“先按左到右求值全部槽，再依次写出”，两段伪码的阶段 ① 逐字相同；删去 `val __v = e`，写明具名位置只读借用、右值归 `Temp_stmt`；`out` 与槽相交时在下沉前的原调用处统一报 `E0106`，并补 `C-12`。`C-12` 的判定与现行检查器一致：同一调用中 `mut` 借出后再经同一位置取视图报 `E0106`（探针 t6、t7），只取标量放行（探针 t5） |
| R-2 | 闭环 | `E0317` 泛化为“固有方法与所实现 trait 的任一 `builtin_default` 成员同名，不论签名”，§5.1、§5.2、`P06-Q2` 同步 |
| R-3 | 闭环 | `str` / `str?` / `str ! E` 同按 `Temp_stmt` `str` 定型，`C-11` 补 `str?` 用例 |

### F.3 待裁定项意见

`P06-Q1`～`Q11`：均同意推荐方案。无新增待裁定项。

---

## 附录 G：整案拍板结论（2026-12-11）

用户于 2026-12-11 确认 `P06-Q1`～`Q11` 全部按 §8 推荐方案拍板（复核依据：[附录 F](#附录-fv22-二轮定点复核claude-acceptance2026-12-11)）：

| 编号 | 拍板结论 |
| :-: | :--- |
| `P06-Q1` | A：存在隐藏字段时 `Debug` 输出尾随 `, ..` |
| `P06-Q2` | A：`Display.to_string` / `FmtWrite.write_char` 以 `@builtin(builtin_default)` 承载；内建固有 `to_string` 与 `fmt_display` 逐字节一致；用户固有方法与 `builtin_default` 成员同名报 `E0317`；`[]T` / `mut []T` / `Vec<T>` 现行 `to_string` 默认保留兼容（不取子选项 A2） |
| `P06-Q3` | A：`error` / `AnyError` 自动实现 `Display` 与 `Debug`，手写报 `E0218` |
| `P06-Q4` | A：定名 `StringBuf`，不导出别名 `StringBuilder` |
| `P06-Q5` | A：负有符号数按同位宽补码位模式输出 |
| `P06-Q6` | A：含槽插值在 `str` / `str?` / `str ! E` 期望位置定型为 `Temp_stmt` `str`，其余为 `String` |
| `P06-Q7` | A：写入内存汇聚器遇 `FmtError` 触发可恢复故障 `FORMAT_ERROR_IN_MEMORY` |
| `P06-Q8` | A：`@std_fmt_sink` 按声明身份识别；两条路径统一先全求值后写出；槽与 `out` 相交统一报 `E0106` |
| `P06-Q9` | A：不豁免 `R01 §1.1` 规则一 |
| `P06-Q10` | A：引用 / 擦除类型取无地址摘要；非 `pub` 枚举隐藏载荷；递归取共归纳 |
| `P06-Q11` | A：`cap > len` 时 `into_string` 强制收缩到 `8 + byte_len`，同批修订 `RT-Vol.1 §2.3`（台账 [`G-62`](../../../ledger/spec_gap_ledger.md#g-62)） |

后续：按 §6 拆 `P06-1`～`P06-3`，排在 `P-23b` + `P39-2` 之后（[`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 车道 1）。
