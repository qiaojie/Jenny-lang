# 内建类型 Trait 与运算符蓝图全量显式化及预解析 AST 单一真值源提案（P-31）

> **提案编号**：P-31（`v2`，2026-11-17）
> **状态（2026-12-04 归档核对）**：**已落地并验收**：`P31-1`、`P31-2` 均已验收合入（报告 [`P31-1`](../../../../tests/2026-11-19_p31_1_acceptance.md)、[`P31-2`](../../../../tests/2026-11-19_p31_2_acceptance.md)）。下一行是此前的状态记录。
> **状态（2026-11-17 用户拍板）**：**`v2` 已整案拍板，待合入**（15 项全部按验收线建议，见[附录 C](#附录-c拍板结论)；`D169` 独立先修）。下一行是此前的状态记录。
> **状态**：**v2 修订完成，待复审**（起草者 `antigravity`；2026-11-17 `v1` 经 `claude-acceptance` 独立评审见[附录 B](#附录-b独立评审意见)，本版已按 `M1`～`M3` 与 `Minor 1`～`6` 逐项修订至 `v2`，对账表见[附录 D](#附录-dv2-修订对账表)。本案尚无用户已拍板项，待复审通过后交用户对 [§9](#9-待用户裁定项一次列完) 的 13 项一次拍板；拍板前不改现行规范、编译器和语料）
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §1）：扩充 `@builtin` 封闭 Schema、在 `library/builtin/*.jni` 全量声明内建类型支持的 Trait 与运算符、收口 `builtin-sync` 与检查器的内建 AST 消费管线，并修复现行检查器与规范的多处能力缺口及健全性漏检（其中 4 处二元算符健全性漏检已登记台账 **`D169`**）。
> **前置与协同提案**：建立在 [`P-14`](./builtin_types_jni_blueprint_proposal.md)（`next/10` 与 `builtin-sync`；注：本案 §9 裁定项 `#1` 的 `1A` 选项建议推翻 `P-14 v5` 与 `P-17 v9` 的手改真值源方向）、[`P-15`](./operators_and_overloading_proposal.md)（`@operator` 14 项白名单）、[`P-17`](./const_and_executable_builtin_jni_proposal.md)（可执行 `@builtin` 蓝图与透明别名）、[`P-20`](./handle_unique_ownership_and_weak_split_proposal.md)（主柄/弱柄分离）之上；元组 `Tuple<...T>` 声明协同 [`P-29`](../../../specs/proposal/variadic_type_params_and_tuple_declaration_proposal.md)；指针判等总原则与显式解引用协同 [`P-07` 附录 B.6 / §3.3](./compile_time_spin_and_syntax_tail_proposal.md) 与 [`P-28`](./explicit_deref_place_proposal.md)。
> **影响的规范卷与流程文档**：[`next/10`](../specs/next/10_builtins_registry.md)（真值源管线与总表）、[`next/09`](../specs/next/09_attributes_registry.md)（`@builtin` 封闭键值扩充）、[`next/01`](../specs/next/01_traits_and_generics.md) §1.2（指向内建蓝图真值源及与 `P-28` / `S2.4` 衔接）、[`core/01`](../specs/core/01_types.md) §1.3 / §2 / §3（算符、下标三分流与 UTF-8 切片边界故障真值源对齐）；若选方案 `1A`，同步更新 [`docs/rules/spec_change_sop.md`](../../../../rules/spec_change_sop.md) §2 第 4 行。不改 L0 内存安全公理。
> **影响的编译器与生成物**：`sema/builtin_sync.ts`、生成物 `sema/builtins_ast.gen.ts`（方案 `2A`；或方案 `2C` 下启动时解析缓存 `sema/builtin_index.ts`）与精简后的 `sema/builtins.gen.ts`、`library/builtin/*.jni`、`frontend/rd_parser.ts`（`validateBuiltinAttrSchema`）、`verify/decl_check.ts`（删除手拼内建伪 AST 与 6 处散落硬编码算符/Trait 白名单，统一消费只读基底索引）、`backend/js/gen.ts` 与 `runtime/jrt.ts`（补齐 `Default.default` / `Clone.clone` 内建执行分支）。
> **实测基线**：`S2.2` 分支 `22fc9b6e`（`v1` 初测基线 `459480b6`，2026-11-17）；31 个现状探针、AST 生成体积与 `2A` vs `2C` 解析耗时及 `E38` 耗时守卫对比见 [`docs/tests/2026-11-17_p31_builtin_probes/`](../../../../tests/2026-11-17_p31_builtin_probes/README.md)（[附录 A](#附录-a测量方法与复现件)）。

---

## 0. 结论摘要

今天 `library/builtin/{marker,scalars,string,vec,slots}.jni` 只写出了内建类型声明、原语关联常量与普通具名方法——**内建类型支持的 Trait（`impl Trait for ...`）在 `.jni` 中为 `0` 处，支持的运算符（`@operator(...)` 及下标/区间切片）也为 `0` 处**；同时编译器在 `jenny check` 时并不消费 `.jni` 的 AST，而是在 [`decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) 里一边手拼伪 AST（`mkRangeStruct`、`mkBuiltinTrait`、`ordDecl`），一边用 6 处散落的手写白名单硬编码内建 Trait 与算符判定。

在基线 `22fc9b6e` 上的 31 个探针实测表明，这种“蓝图不写、检查器硬编码”的双轨分裂不仅让开发者与编码 AI 无法从 `.jni` 读全类型能力，更直接造成了 **4 处现行 L0 类型健全性漏检**（已登记台账 **`D169`**：`Vec + Vec`、`String - String`、`char + char`、`bool + bool` 均 `jenny check` 零诊断放行、`jrt` 报 `illtyped`）、**2 个核心内建 Trait 失效**（`Default` 与 `Clone` 对 `i64`、`String`、`i64?`、`Vec<i64>` 等报 `E0515` / `E0339`）以及 **3 处规范与实现漂移**（`SlotBuf` 被误入下标白名单致报 `E0348`、`str[0]` 执行隐式 $O(N)$ 码点扫描违背 `core/01` §3 第 163 行、`SlotPut<T>` 被硬编码封死 `Eq`）。

本提案给出完整收口方案：

1. **在 `library/builtin/*.jni` 中全量显式写出内建类型支持的 Trait 与运算符（严守现行规范边界，新语义逐条交用户裁定）**：
   - 补齐 `pub trait Ord: Eq` 超特征继承；对 [`next/01` §1.2](../specs/next/01_traits_and_generics.md#L63-L88) 已有明文依据的内建类型显式写出无条件或条件 `impl Eq / Ord / Hash / Default / Clone` 块，而现行条文未覆盖的边界项（如视图 `[]T`/`str` 的 `Default`/`Clone`、`Range<T>` 一般 `T: Clone`、`SlotPut<T>`、`heap T` 的 `Clone`、弱柄 `handle T` 的 `Default`/`Clone`、`Ordering`/`FaultCode`）在 §3.2 逐行标明依据缺口并全部收入 [§9](#9-待用户裁定项一次列完) 交用户裁定；
   - 为定宽标量、`bool`、`String` 显式写出 `@operator("+" | "-" | "*" | "/" | "%" | "&" | "|" | "^" | "~" | "<<" | ">>")` 声明（移位采用泛型 `<S: Int>` 表达任意整数移位量，是否仅限内建使用见裁定项 `#13`）；
   - 针对普通用户语法覆盖不到的内建原语语义，在封闭 `@builtin(...)` Schema 中用受控键值显式写出**浮点 IEEE 754 比较**（`ieee_cmp = "true"`）、**下标位置投影的元素三分流与越界/UTF-8 边界故障码**（`@builtin(builtin_op, op = "index_place" | "index_mut_place" | "slice_range", elem_mode = "trifurcate", ret_view = ..., fault = "INDEX_OUT_OF_BOUNDS")`）、**容器可变方法析构责任**（`drops = "T" | "none"`）及**阶段门禁**（`stage = "mvp" | "vnext"`），避免名义签名 `-> T` 误导读者并由 `builtin-check` 执行完整性校验。
2. **工具链与检查器统一消费内建 AST 底座**：
   - 将检查器切换为统一读取 `rd_parser.ts`（`allowBuiltinAttr: true`）产出的只读内建 AST 基底索引 `BASE_BUILTIN_INDEX`（`ownerPkg = "<builtin>"`，遵守 `E31` / `E37` 纯常量零写脏约束），彻底删除 `decl_check.ts` 手拼伪 AST 与 6 处散落硬编码白名单；
   - 对内建 AST 的装载方式，客观对比**构建期预生成 `builtins_ast.gen.ts`**（方案 `2A`：当前 5 文件生成 `183.1 KB`、补全后预计约 `270`～`310 KB`，零额外启动解析耗时，但改蓝图产生生成文件 diff）与**启动时解析 `.jni` 并进程内缓存**（方案 `2C`：零 AST 生成文件、零生成 diff，实测独立子进程冷解析中位数 `27.26 ms`、同进程热态 `4.60 ms`，对照 `E38` 耗时守卫仍有充足余量），交用户于裁定项 `#2` 拍板。

---

## 1. 动机与现状实测

### 1.1 蓝图缺口盘点

检视当前 `library/builtin/*.jni`（现行由 [`builtin_sync.ts`](../../../../../compiler/src/sema/builtin_sync.ts) 从 `next/10` 生成），各文件对 Trait 与运算符的覆盖现状如下：

| 蓝图文件 | 当前已写出的内容 | 当前缺失的 Trait 与运算符声明 |
| :--- | :--- | :--- |
| [`marker.jni`](../../../../../library/builtin/marker.jni) | 5 个标记特征、5 个内建特征（`Ord` 第 97 行漏写 `: Eq`）、`Ordering`、`FaultCode`、`AnyError`、`Result<T, E>`、`DynObject<Trait>` | `Ord: Eq` 超特征声明；`Result<T, E>` 的条件 `Clone` 实现，以及 `Ordering` / `FaultCode` / Tier-1 `error` 的 Trait 实现 |
| [`scalars.jni`](../../../../../library/builtin/scalars.jni) | 12 个定宽标量结构体与 44 个常量、固有算术变体方法、`Slice<T>`、`Array<T, N>`、`Nullable<T>`、`HeapBox<T>`、`Range<T>`、`RangeInclusive<T>` | • 标量的 `Eq` / `Ord` / `Hash` / `Default` / `Clone` 实现（`0` 处）<br>• 标量与 `bool` 的全部 `@operator` 算术/位运算/移位声明（`0` 处）<br>• `f32` / `f64` 表达式层 IEEE 754 比较标记（`0` 处）<br>• `Slice<T>` / `Array<T, N>` / `Nullable<T>` / `Range<T>` 的条件 Trait 实现与下标/切片声明（`0` 处）<br>• `Range<T>.iterate` 误放在 `impl<T: Ord>` 块内（`next/10` 第 214 行要求 `T: Int`） |
| [`string.jni`](../../../../../library/builtin/string.jni) | `StrError`、`String`、`str`、`literal` 及其固有方法 | • 无任何 `impl Eq / Ord / Hash / Default / Clone`（仅在 `String`/`str` 固有块散写了 `eq`/`hash`，`literal` 连 `eq` 都未写，三者均缺 `cmp`/`default`，`String`/`literal` 缺 `clone`）<br>• 缺 `String` 的 `@operator("+")` 拼接与三者的区间切片 `[a..b]` 声明 |
| [`vec.jni`](../../../../../library/builtin/vec.jni) | `Vec<T>` 及 18 个固有方法 | 缺 `impl<T> Default for Vec<T>`、`impl<T: Clone> Clone for Vec<T>`，以及左值下标 `[]` / `[]=` 与区间切片 `[a..b]` 声明 |
| [`slots.jni`](../../../../../library/builtin/slots.jni) | `SlotPut<T>`、`SlotBuf<T>` 及 6 个固有方法 | 缺 `SlotPut<T>` 的条件 Trait 声明（待裁定项 `#6`） |

### 1.2 编译器双轨硬编码导致的实测缺陷与漂移（基线 `22fc9b6e`）

在 `22fc9b6e` 上对 31 个探针执行 `jenny check` 与 `jenny run --fn main`（复现脚本 [`run_probes.mjs`](../../../../tests/2026-11-17_p31_builtin_probes/run_probes.mjs)，原始输出 [`results_current.txt`](../../../../tests/2026-11-17_p31_builtin_probes/results_current.txt)），检出四类实质问题：

| 类别 | 探针 | 测试代码要点 | 现状 `jenny check` | 现状 `jenny run` | 根因定位 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **① L0 类型健全性漏检**<br>*(已登记台账 **`D169`**)* | `t11_vec_plus_vec` | `Vec<i64> + Vec<i64>` | **零诊断通过** | **`illtyped`**：`不支持的运算 vec + vec` | [`decl_check.ts:7693`](../../../../../compiler/src/verify/decl_check.ts#L7693) 二元算符拦截只查 `idx.structs` / `idx.enums`，漏判内建名义类型与非数值标量 |
| 同上（`D169`） | `t12_string_minus_string` | `String - String` | **零诊断通过** | **`illtyped`**：`不支持的运算 str - str` | 同上（`checkBinaryCompat` 仅拦字面量操作数，具名变量两侧同型即放行） |
| 同上（`D169`） | `t19_char_plus_char` | `'a'` 绑定后 `a + b` (`char + char`) | **零诊断通过** | **`illtyped`**：`不支持的运算 char + char` | 同上 |
| 同上（`D169`） | `t20_bool_plus_bool` | `true` 绑定后 `a + b` (`bool + bool`) | **零诊断通过** | **`illtyped`**：`不支持的运算 boolean + boolean` | 同上 |
| **② 规范已定 Trait 完全失效** | `t01`～`t03`, `t23a`, `t24b` | `i64`、`i64?` 传 `<T: Default>`；`i64`、`Vec<i64>` 传 `<T: Clone>` | **`E0515`**（报不满足约束） | — | [`next/01` §1.2](../specs/next/01_traits_and_generics.md#L86-L88) 第 87～88 行明文规定满足，但 [`satisfiesTrait`](../../../../../compiler/src/verify/decl_check.ts#L2298-L2322) 只写了 `Eq`/`Ord`/`Hash` |
| 同上 | `t04`, `t05`, `t23b`, `t24a` | `i64.default()`、`String.default()`、`str.default()`、`Vec.default()`、`a.clone()`、`v.clone()` | **`E0339`**（报没有该关联函数/方法） | — | `next/10` 与 `.jni` 未声明内建类型的 `Default` / `Clone` 方法 |
| **③ 规范与检查器白名单漂移** | `t07_slotput_eq` | `SlotPut.Placed(0) == SlotPut.Placed(0)` | **`E0339`**（报不满足 `Eq`） | — | [`decl_check.ts:2319`](../../../../../compiler/src/verify/decl_check.ts#L2319) 将 `SlotPut` 与 `Vec`/`SlotBuf` 并列排除自动 `Eq`（见裁定项 `#6`） |
| 同上 | `t08`, `t09` | `sb[0]`、`sb[0] = 99` (`sb: SlotBuf<i64>`) | **`E0348`**（报“检查器能力缺口”） | — | [`decl_check.ts:8259,8676`](../../../../../compiler/src/verify/decl_check.ts#L8259) 将不支持下标的 `SlotBuf` 误列入 `builtinIndexable` / `builtinIndexAssignable`，跳过 `E0339` 后因 `elemOf` 返回 `null` 跌落 `E0348` |
| 同上 | `t10`, `t10b` | `val s: str = "hello"` 下 `s[0]` 赋给 `u8` (`t10`) vs `char` (`t10b`) | `t10` 报 `E0345`（`char` 不能进入 `u8`）；`t10b` **零诊断通过** | `t10b` `pass` | [`core/01` §3 第 163 行](../specs/core/01_types.md#L163) 原文规定：“不提供‘ASCII 时 $O(1)$、否则静默 $O(N)$’的字符下标方法”；而现行 `elemOf` 将 `s[i]` 定型为 `char`，且 [`jrt.ts:3109`](../../../../../compiler/runtime/jrt.ts#L3109) 执行 `[...this.text(...)]` 静默 $O(N)$ 码点扫描，直接违反该条文（在导出副本上对全仓 **`2,862`** 个 `.jn`/`.jni` 跑 `impact_scan` 实测：`spec_corpus/`、`library/`、`benchmarks/` 中字符串单点下标为 **`0` 处**，仅本案探针 `t10`/`t10b` 2 个文件受影响；处置见裁定项 `#5`） |
| **④ 蓝图与注册表约束失真** | `t21_range_char_iterate` | `for ch in 'a'..'c'` (`Range<char>`) | `E0515`（要求 `T: Int`，正确） | — | 检查器按 `T: Int` 判，但 `scalars.jni:563` 把 `iterate` 生成在 `impl<T: Ord> Range<T>` 内，蓝图签名失真 |

### 1.3 内建 AST 预生成（`2A`）与启动时解析（`2C`）的实测对标

需明确：**现行 `jenny check` 完全不读取、也不解析 `library/builtin/*.jni`**（只读手写白名单与轻量 `builtins.gen.ts`）。因此把检查器改为消费 `.jni` 的 AST 时，真实的工程权衡在**“构建期预生成 TS AST（`2A`/`2B`）”**与**“编译器启动时解析 `.jni` 并进程内缓存（`2C`）”**之间。`run_probes.mjs` 与 [`check_perf_guard.ts`](../../../../../compiler/tools/check_perf_guard.ts)（套件 `E38`）在 `22fc9b6e` 上的实测数据如下：

- **当前 5 份 `.jni` 的 AST 规模实测**：顶层声明 `80` 个，AST 节点 `2,734` 个；含 `span` JSON 为 `448,613 B`，去 `span` JSON 为 `190,657 B`，输出为共享冻结虚位 `const S: SourceSpan` 的合法 TS 模块 `builtins_ast.gen.ts` 精确尺寸为 **`183,057 B`（`178.8 KB`）**；补全全部内建 `impl` 与算符声明（约 `3,800`～`4,400` 节点）后预计约 **`270`～`310 KB`**。
- **方案 `2C` 启动解析耗时 vs `E38` 耗时守卫实测**：
  - 独立子进程冷解析 5 份 `.jni`（`N = 11` 中位数）：本机 **`27.26 ms`**（范围 `23.98`～`35.20 ms`；评审线机器实测为 `57.46 ms`）；补全后按节点数线性外推冷启动约 `40`～`85 ms`；
  - 同进程热态解析（`N = 21` 中位数）：**`4.60 ms`**（且进程内冻结缓存 `BASE_BUILTIN_INDEX` 后，批处理工具如 `spec_corpus`、`impact_scan`、`check_perf_guard` 全程只解析 **1 次**）；
  - 本机 `E38` 守卫实测：`opt16 = 0.44 s`（阈值 `3.0 s`）、`add500 = 0.70 s`（阈值 `2.0 s`）、`meth400 = 1.48 s`（阈值 `5.0 s`）。即使计入冷启动解析，`E38` 三项探针距阈值仍有 **60%～85% 余量**。
- **核心代价对比**：`2A` 的优势是 CLI 单次 `jenny check` 零额外解析耗时且天然无需嵌入源码文本，代价是仓库常驻一个约 `270`～`310 KB` 的生成 TS 文件且每次改 `.jni` 产生大段 AST diff；`2C` 的优势是零 AST 生成文件、零生成 diff（未来单二进制或 `v0.2` C99 打包只需内嵌约 `35`～`55 KB` 原始 `.jni` 文本），代价是每次新起 CLI 进程多一次约 `40`～`85 ms` 的内建蓝图解析（见 §9 裁定项 `#2`）。

---

## 2. A / B / C 三角取舍评估

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（编码心智负担）** | **显著降低**：开发者与编码 LLM 打开 `library/builtin/*.jni` 即可直接查清每个内建类型的字段布局、常量、固有方法、实现的全部 Trait（含泛型约束条件，如 `Nullable<T>` 有 `Eq`/`Hash` 无 `Ord`）、支持的运算符，以及下标投影三分流（`elem_mode`）、切片来源（`ret_view`）、容器可变方法析构责任（`drops`）与运行期越界/边界故障码（`fault`）标注（底层流敏感借用冻结与区间证明消除规则仍由 `core/02`～`core/04` 规定，蓝图注释明确指回）。用户侧零新关键字、零新语法负担。 |
| **B（形式化安全与单一真值源）** | **根本性收口**：将分散在 `decl_check.ts` 6 处的手写算符/Trait 分支统一收敛至内建 AST 基底索引 `BASE_BUILTIN_INDEX`，从架构上消除 `D169` 四处 `illtyped` 健全性漏洞的滋生土壤，兑现 `next/01` §1.2 已规定的 `Default` / `Clone` 契约，并由 `builtin-check` 对 `elem_mode`、`ret_view`、`drops`、`fault` 做跨表完整性校验。 |
| **C（运行期零成本与编译性能）** | **运行期语义与内存布局零变化**；编译期取决于裁定项 `#2`：选 `2A`（预生成 `builtins_ast.gen.ts`）时运行期解析开销为 `0`、代价为约 `270`～`310 KB` 生成文件体积与 diff；选 `2C`（启动时解析并进程内缓存）时零生成 AST 文件、单进程多约 `40`～`85 ms`（推导）首次解析耗时，仍远低于 `E38` 耗时门禁阈值（最终耗时以落地实测为准）。 |

---

## 3. 语言声明设计：全量内建 Trait 与运算符如何写进 `.jni`

### 3.1 总体原则与封闭 `@builtin` Schema 扩充

1. **凡现行语法能准确表达的，一律用标准 `impl` 与 `@operator` 写出**：
   - 值级内建契约（`Eq`、`Ord: Eq`、`Hash`、`Default`、`Clone`）统一写标准 `impl Trait for Type` 或带约束的 `impl<T: ...> Trait for Type<T>`；有了 `pub trait Ord: Eq` 后，所有 `Ord` 的条件实现统一写 `T: Ord`（不再冗余写 `T: Eq + Ord`），而 `Hash` 无 `: Eq` 超特征，仍按同余公理与现行一致性规则写 `T: Eq + Hash`；
   - 算术、位运算、移位、一元取负/按位取反、字符串拼接统一写 `@operator("...")`；其中整数移位写 `@operator("<<") pub fn shl<S: Int>(self, rhs: S) -> Self`——关于 `@operator` 方法带类型参数是否仅限 `<builtin>` 使用，见下款第 4 条与 §9 裁定项 `#13`；
   - 相等比较 `==` / `!=` 与全序比较 `<` / `<=` / `>` / `>=` 按 [`next/01` §1.2](../specs/next/01_traits_and_generics.md) 由 `impl Eq` 与 `impl Ord` 自动驱动，复合赋值 `+=` / `-=` / `*=` / `/=` / `%=` 由只读 `self` 二元 `@operator` 自动脱糖，**不在 `.jni` 重复声明**；
   - 第一类语言结构/控制流算符（逻辑非 `!`、短路 `&&` / `||`、区间构造 `..` / `..=`、错误/空传播 `?` / `?.` / `??`、类型测试 `is`、`P-28` 解引用 `*expr`）属语法结构而非类型成员，不写 `@operator`。
2. **封闭 `@builtin` Schema 的受控键值扩充**（仅 `ownerPkg === "<builtin>"` 允许，用户代码手写报 `E0112`，探针 `t26` 已实测）：
   - **浮点 IEEE 754 表达式层比较（`ieee_cmp`）**：在 `@builtin(scalar, ...)` 新增可选布尔串键 **`ieee_cmp = "true"`**（仅用于 `f32`、`f64`），显式声明“不实现 `Eq` / `Ord` 契约，但标量表达式层直接允许 `==` / `!=` / `<` / `<=` / `>` / `>=`（按 IEEE 754 `NaN` 语义求值）”；
   - **内建容器位置下标与区间切片（`builtin_op` 显式语义键值，回应评审 `M3` 选定方案一）**：在 `FnDecl` 新增 `@builtin(builtin_op, ...)`，拒绝让读者把名义返回类型 `-> T` 误读为无条件按值取出，而是**强制在属性键值中把所有权三分流、切片来源与运行期故障码完整写出**（同时在 `.jni` 注释与 `next/10` 指回 `core/01` §2 / §3）：
     - `op = "index_place"`（对应 `seq[i]` 读/借用投影）：**必填** `elem_mode = "trifurcate"`（显式代表 [`core/01` §2 第 129～135 行](../specs/core/01_types.md#L129-L135)的元素所有权三分流：`TrivialCopy` 按值拷贝、`SharedValue` 自动 `retain`、`UniqueMove` 产出宿主锚定容器的借用绑定且严禁按值移出 `E0211`/`E0214`；若裁定 `#5` 选 `5C` 按字节返回 `u8` 则标 `elem_mode = "value"`）与 **必填** `fault = "INDEX_OUT_OF_BOUNDS"`（[`core/01` §2 第 126 行](../specs/core/01_types.md#L126)）；
     - `op = "index_mut_place"`（对应可变容器 `seq[i] = val` 原地覆写左值槽位）：**必填** `fault = "INDEX_OUT_OF_BOUNDS"` 与 `drops = "T"`，且仅允许声明在非 `View` 容器上（旧槽位元素在覆写点按 `NeedsDrop` 原地析构）；
     - `op = "slice_range"`（对应 `seq[a..b]` / `seq[a..=b]` 区间切片）：**必填** `ret_view = "selfIn" | "selfPlace" | "static"`（视图再切片标 `"selfIn"`，拥有容器切片标 `"selfPlace"`，`literal` 静态池切片标 `"static"` 代表 `Origin = ∅`）与 **必填** `fault = "INDEX_OUT_OF_BOUNDS"`；在 `String` / `str` / `literal` 的 `slice_range` 上额外**必填** `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`（显式标出端点落在非 UTF-8 码点边界时触发同名可恢复故障，与返回 `! StrError` 的 `.slice(start, len)` 区分，对齐 [`core/01` §3 第 152 行](../specs/core/01_types.md#L152)与 [`jrt.ts:2258`](../../../../../compiler/runtime/jrt.ts#L2258)）；
   - **容器可变方法析构责任（`drops`，回应评审 `M2` 唯一确定承载形式）**：**不使用 `ensures` 契约子句承载**（`ensures` 是运行期/证明期布尔谓词，混写析构说明会污染契约语法），统一确定为在 `FnDecl` 的 `@builtin(method_meta, ...)`（或 `builtin_op`）上使用受控键值 **`drops = "T" | "none"`**（如 `Vec.clear` / `Vec.truncate` 标 `drops = "T"`，`Vec.pop` / `SlotBuf.put` / `SlotBuf.take` / `Nullable.take` 标 `drops = "none"`；只读 `self` 方法缺省等价 `"none"`）；
   - **阶段门禁与文档溯源键（`stage` / `since` / `spec`，回应评审 `M2`）**：在任意内建顶层声明或 `FnDecl` / `ImplDecl` 的 `@builtin(...)` 上支持可选 **`stage = "mvp" | "vnext"`**（缺省为 `"mvp"`）：已随阶段 1 或当前已放开切片（如 `S2.2` 的 `handle(own) T` / `handle T` / `borrow T` / `HandleError`）生效的声明为 `"mvp"`，尚未在默认门禁解锁的声明（如 `S2.3` `arena`、`S2.4` `gc`、`S3` `shared`）标 `stage = "vnext"`，检查器在未开启 `--allow-vnext` 时按该键过滤并走既有 `E0109` 门禁诊断；若裁定项 `#1` 选 `1A`，可选键 `since` 与 `spec` 一并供 `builtin-sync` 无损回填 `next/10` 汇总表的“实施阶段 / 依赖提案”与“定义处”列。
3. **所有权四分类保持 `@builtin(..., ownership = "...")` 格规则**：
   - `Structural(T1, T2)` 上的 `UniqueMove` 是析取关系（任一分量为 `UniqueMove` 即成立），无法用合取泛型约束 `impl<T: UniqueMove, E: UniqueMove>` 表达；因此 `TrivialCopy` / `SharedValue` / `UniqueMove` / `View` 继续由类型头 `ownership` 属性驱动 [`predicates.ts`](../../../../../compiler/src/verify/predicates.ts) 归纳，`Send` / `Sync` 按裁定项 `#4` 决定是否在 `.jni` 同步写出。
4. **`@operator` 泛型类型参数的作用域边界（回应评审 `Minor 4`）**：
   - 现行 [`next/01` §1.2 第 3 条（第 90～96 行）](../specs/next/01_traits_and_generics.md#L90-L96) 规定了用户 `@operator` 的形参个数、`self` 模式与按目标模式可合一的包级唯一性，未定义用户算符方法能否声明方法级泛型类型参数（如 `fn shl<S: Int>(self, rhs: S)`）。本案推荐将带类型参数的 `@operator` **严格限定为内建蓝图专属**（`ownerPkg === "<builtin>"`，用户代码在 `@operator` 方法上写 `<U>` 报 `E0112`），避免在无实际需求时引入用户层多态算符推导与唯一性复杂度；是否同步向用户层放开列入 §9 裁定项 `#13`。

### 3.2 全量内建类型 × Trait × 运算符覆盖矩阵（含逐项现行规范依据）

#### 3.2.1 现行（MVP）及 `S2.2` 已放开内建类型矩阵

下表逐项列出阶段 1 现行及 `S2.2` 已解锁内建类型的声明内容与**精确到行号的现行规范依据**（`isize` / `usize` 经 `@builtin(target_alias)` 自动继承目标定宽整数全部声明）。凡现行规范无明文依据的条目，一律显式标注**“待 §9 裁定项 `#N`”**，拍板前绝不混同为“已有规范对齐”：

| 内建类型（及内部哨兵名） | 蓝图文件 | 写出的 `impl Trait` 块 | 写出的 `@operator` / `@builtin(builtin_op)` | 现行规范依据（精确行号）与待裁定项标注 |
| :--- | :---: | :--- | :--- | :--- |
| `i8`, `i16`, `i32`, `i64` | `scalars.jni` | `Eq`, `Ord`, `Hash`, `Default` (`0`), `Clone` | 二元 `"+"`, `"-"`, `"*"`, `"/"`, `"%"`, `"&"`, `"\|"`, `"^"`；移位 `"<<"`, `">>"`（`<S: Int>`，见**裁定 `#13`**）；一元 `"-"`, `"~"` | • `Eq`/`Ord`/`Hash`：[`next/01` 第 65 行](../specs/next/01_traits_and_generics.md#L65)<br>• `Default`：[`next/01` 第 87 行](../specs/next/01_traits_and_generics.md#L87)<br>• `Clone`：[`next/01` 第 88 行](../specs/next/01_traits_and_generics.md#L88)（`TrivialCopy`）<br>• 算符：[`core/01` §1.3 第 58～60 行](../specs/core/01_types.md#L58-L60)、[§1.4 第 74 行](../specs/core/01_types.md#L74) |
| `u8`, `u16`, `u32`, `u64` | `scalars.jni` | `Eq`, `Ord`, `Hash`, `Default` (`0`), `Clone` | 同有符号整数，但**不含一元 `"-"`** | 同上；无符号不含一元 `"-"` 对齐现行检查器（探针 `t18` 报 `E0339`；落地时同步澄清 `core/01` §1.3 第 58 行措辞） |
| `f32`, `f64` | `scalars.jni` | `Default` (`0.0`), `Clone`<br>*(无 `Eq` / `Ord` / `Hash`)* | 二元 `"+"`, `"-"`, `"*"`, `"/"`, `"%"`；一元 `"-"`；类型头标 `ieee_cmp = "true"` | • 禁 `Eq`/`Ord`/`Hash` + 标量 IEEE 754 比较：[`next/01` 第 67 行](../specs/next/01_traits_and_generics.md#L67)（`D144`, `D150`，探针 `t25a`～`t25c`）<br>• `Default`/`Clone`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• 算符：[`core/01` §1.3 第 63 行](../specs/core/01_types.md#L63) |
| `bool` | `scalars.jni` | `Eq`, `Ord` (`false < true`), `Hash`, `Default` (`false`), `Clone` | 二元 `"&"`, `"\|"`, `"^"`（非短路布尔位运算） | • `Eq`/`Ord`/`Hash`：[`next/01` 第 65 行](../specs/next/01_traits_and_generics.md#L65)<br>• `Default`/`Clone`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• 位运算：[`core/01` §1.4 第 74 行](../specs/core/01_types.md#L74)（`t17`）；`bool + bool` 拒 `E0339`（`D169`） |
| `char` | `scalars.jni` | `Eq`, `Ord`, `Hash`, `Default` (`'\0'`), `Clone` | *无算术/位运算符* | • `Eq`/`Ord`/`Hash`：[`next/01` 第 65 行](../specs/next/01_traits_and_generics.md#L65)<br>• `Default`/`Clone`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• `char + char` 拒 `E0339`（`D169`） |
| `String` | `string.jni` | `Eq`, `Ord`, `Hash`, `Default` (`""`), `Clone` | `@operator("+") (self, rhs: String) -> String`；<br>`slice_range`（`ret_view = "selfPlace"`, `fault = "INDEX_OUT_OF_BOUNDS"`, `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`） | • `Eq`/`Ord`/`Hash`：[`next/01` 第 66 行](../specs/next/01_traits_and_generics.md#L66)<br>• `Default`/`Clone`（`SharedValue`）：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• `"+"`：编译器与 `jrt` 现行行为（`t13`），触点 3 补入 `core/01` §3.2；`"-"` 拒 `E0339`（`D169`）<br>• 切片与单点下标：[`core/01` §3 第 152、163 行](../specs/core/01_types.md#L152)，单点 `s[i]` **待裁定 `#5`** |
| `str` | `string.jni` | `Eq`, `Ord`, `Hash`, `Default` (`""`)；<br>*(无现行依据：`Clone` **待裁定 `#9`**，推荐不加)* | `slice_range`（`ret_view = "selfIn"`, `fault = "INDEX_OUT_OF_BOUNDS"`, `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`） | • `Eq`/`Ord`/`Hash`：[`next/01` 第 66 行](../specs/next/01_traits_and_generics.md#L66)<br>• `Default` (`""`)：[`next/01` 第 87 行](../specs/next/01_traits_and_generics.md#L87)<br>• **`Clone` 无现行依据**（`str` 为 `View`，不在第 88 行清单，归**裁定 `#9`**）<br>• 单点 `s[i]` **待裁定 `#5`** |
| `literal` | `string.jni` | `Eq`, `Ord`, `Hash`, `Default` (`""`)；<br>`Clone`（**待裁定 `#9`** 确认） | `slice_range`（`ret_view = "static"`, `fault = "INDEX_OUT_OF_BOUNDS"`, `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`） | • `Eq`/`Ord`/`Hash`：[`next/01` 第 66 行](../specs/next/01_traits_and_generics.md#L66)<br>• `Default`：[`next/01` 第 87 行](../specs/next/01_traits_and_generics.md#L87)<br>• `Clone`：`literal` 属 `TrivialCopy`（[`core/01` §3.1](../specs/core/01_types.md#L146)、[`next/10` 第 51 行](../specs/next/10_builtins_registry.md#L51)），按 `next/01` 第 88 行满足，但第 88 行括号仅点名 `String`，并入**裁定 `#9`** 显式确认 |
| `[]T` (`Slice<T>`) | `scalars.jni` | `impl<T: Eq> Eq`、`impl<T: Ord> Ord`、`impl<T: Eq + Hash> Hash`；<br>*(无现行依据：`Default` 与 `Clone` **待裁定 `#9`**，推荐均不加)* | `index_place`（`elem_mode = "trifurcate"`, `fault = "INDEX_OUT_OF_BOUNDS"`）；<br>`slice_range`（`ret_view = "selfIn"`, `fault = "INDEX_OUT_OF_BOUNDS"`） | • `Eq`/`Ord`/`Hash`：[`next/01` 第 68、85 行](../specs/next/01_traits_and_generics.md#L68)<br>• **`Default` / `Clone` 无现行依据**（`next/01` 第 87～88 行均不含 `[]T`，归**裁定 `#9`**）<br>• 下标与切片：[`core/01` §2 第 126～135 行](../specs/core/01_types.md#L126-L135) |
| `[N]T` (`Array<T, const N: isize>`) | `scalars.jni` | `impl<T: Eq, const N: isize> Eq`、`Ord` (`T: Ord`)、`Hash` (`T: Eq + Hash`)、`Default` (`T: Default`)、`Clone` (`T: Clone`) | `index_place`（`elem_mode = "trifurcate"`, `fault = "INDEX_OUT_OF_BOUNDS"`）、`index_mut_place`（`fault = "INDEX_OUT_OF_BOUNDS"`, `drops = "T"`）、`slice_range`（`ret_view = "selfPlace"`, `fault = "INDEX_OUT_OF_BOUNDS"`） | • `Eq`/`Ord`/`Hash`：[`next/01` 第 68 行](../specs/next/01_traits_and_generics.md#L68)<br>• `Default`/`Clone`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• 下标与切片：[`core/01` §2 第 126～135 行](../specs/core/01_types.md#L126-L135) |
| `T?` (`Nullable<T>`) | `scalars.jni` | `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T> Default` (`null`)、`impl<T: Clone> Clone` *(无 `Ord`)* | *无算术/下标算符*（`.take` 标 `drops = "none"`） | • `Eq` / 禁 `Ord` / `Hash`：[`next/01` 第 69～72 行](../specs/next/01_traits_and_generics.md#L69-L72)（`D142`）<br>• `Default`/`Clone`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88) |
| `T ! E` (`Result<T, E>`) | `marker.jni` | `impl<T: Clone, E: Clone> Clone`<br>*(无 `Eq` / `Ord` / `Hash` / `Default`)* | *无*（`?` / `catch` 为语法结构） | • `Clone`：[`next/01` 第 88 行](../specs/next/01_traits_and_generics.md#L88) |
| `Range<T>`, `RangeInclusive<T>` | `scalars.jni` | `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash` *(无 `Ord`)*；<br>`Clone` **待裁定 `#10`** | *无*；固有 `impl` 拆为 `impl<T: Ord>`（`is_empty`, `contains`）与 `impl<T: Int>`（`iterate`） | • `Eq`/`Hash`/禁 `Ord`：[`next/01` 第 73 行](../specs/next/01_traits_and_generics.md#L73)<br>• **`Clone` 仅 `T: TrivialCopy` 有现行依据**（`core/01` 第 277 行 `Structural(T)` + `next/01` 第 88 行），扩展为 `T: Clone` **待裁定 `#10`**<br>• `iterate` 约束：[`next/10` 第 214～215 行](../specs/next/10_builtins_registry.md#L214-L215) |
| `Vec<T>` | `vec.jni` | `impl<T> Default` (`Vec.new()`)、`impl<T: Clone> Clone`<br>*(无 `Eq` / `Ord` / `Hash`)* | `index_place`（`elem_mode = "trifurcate"`, `fault = "INDEX_OUT_OF_BOUNDS"`）、`index_mut_place`（`fault = "INDEX_OUT_OF_BOUNDS"`, `drops = "T"`）、`slice_range`（`ret_view = "selfPlace"`, `fault = "INDEX_OUT_OF_BOUNDS"`） | • 禁 `Eq`/`Ord`/`Hash`：[`next/01` 第 79 行](../specs/next/01_traits_and_generics.md#L79)<br>• `Default`/`Clone`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• 下标与切片：[`core/01` §2 第 126～135 行](../specs/core/01_types.md#L126-L135)；`Vec + Vec` 拒 `E0339`（`D169`） |
| `SlotBuf<T>` | `slots.jni` | *无*（无 `Default`/`Clone`/`Eq`/`Ord`/`Hash`） | *无*（移除 `decl_check` 误加的下标白名单；`put`/`take` 标 `drops = "none"`） | • 禁 `Eq`/`Ord`/`Hash`：[`next/01` 第 79 行](../specs/next/01_traits_and_generics.md#L79)<br>• 禁 `Default`：[`next/01` 第 87 行](../specs/next/01_traits_and_generics.md#L87)；`sb[0]` 收正为 `E0339` |
| `SlotPut<T>` | `slots.jni` | **待裁定 `#6`**：`impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T: Clone> Clone` | *无* | • `next/01` 第 74～77 行仅写“用户名义 `enum`”，未点名内建 `SlotPut<T>`（仅 `T: TrivialCopy` 时按第 88 行满足 `Clone`），归**裁定 `#6`** |
| `Ordering` | `marker.jni` | `Clone`；`Eq`, `Ord`, `Hash`（**待裁定 `#11`**） | *无* | • `Clone`：[`next/10` 第 58 行](../specs/next/10_builtins_registry.md#L58) `TrivialCopy` + [`next/01` 第 88 行](../specs/next/01_traits_and_generics.md#L88)<br>• `Eq`/`Ord`/`Hash`：`decl_check.ts:2298` 已实现，`next/01` 第 65～78 行漏单列内建枚举，归**裁定 `#11`** |
| `FaultCode` | `marker.jni` | `Clone`；`Eq`, `Hash`（**待裁定 `#11`**） | *无* | • `Clone`：[`next/10` 第 59 行](../specs/next/10_builtins_registry.md#L59) `TrivialCopy` + [`next/01` 第 88 行](../specs/next/01_traits_and_generics.md#L88)<br>• `Eq`/`Hash`：归**裁定 `#11`** |
| `BoundsError`, `CastError`, `StrError`, `HandleError` | `marker.jni` / `string.jni` / `domains.jni` | `ErrorValue`；**无 `Eq`/`Ord`/`Hash`**；Tier-1 `Clone`（**待裁定 `#11`** 确认） | *无* | • 禁 `Eq`/`Ord`/`Hash`：[`next/01` 第 79 行](../specs/next/01_traits_and_generics.md#L79)（`D73`）<br>• Tier-1 错误为 `TrivialCopy`（[`next/10` 第 61～62 行](../specs/next/10_builtins_registry.md#L61-L62)），是否显式写出 `Clone` 并入**裁定 `#11`** |
| `AnyError` | `marker.jni` | *无*（`UniqueMove ∧ NeedsDrop`，无 `Eq`/`Ord`/`Hash`/`Default`/`Clone`） | *无* | • [`next/01` 第 79 行](../specs/next/01_traits_and_generics.md#L79)、`core/04 §2.3` |
| `heap T` (`HeapBox<T>`) | `scalars.jni` | *无* `Eq`/`Ord`/`Hash`/`Default`；**待裁定 `#7`**：`impl<T: Clone> Clone` | *无*（解引用 `*p` 归 `P-28` 语法结构） | • 禁 `Eq`/`Ord`/`Hash`：[`next/01` 第 79 行](../specs/next/01_traits_and_generics.md#L79)、`P-07` 附录 B.6<br>• 禁 `Default`：[`next/01` 第 87 行](../specs/next/01_traits_and_generics.md#L87)<br>• **`Clone` 无现行依据**（第 88 行清单未列 `heap T`，归**裁定 `#7`**） |
| `handle(own) T` (`OwnerHandle<T>`) | `domains.jni` | *无* `Eq`/`Ord`/`Hash`/`Default`/`Clone` | *无* | • [`next/01` 第 79 行](../specs/next/01_traits_and_generics.md#L79)、[`next/10` 第 46 行](../specs/next/10_builtins_registry.md#L46)、`P-20` |
| `handle T` (`WeakHandle<T>`) | `domains.jni` | `impl<T> Eq`（C15 规范化判等，不要求 `T: Eq`）；<br>`Default` (`null`) 与 `Clone` **待裁定 `#12`** | *无* | • `Eq`（及禁 `Ord`/`Hash`）：[`next/01` 第 80 行](../specs/next/01_traits_and_generics.md#L80)、`P-20 §6.2`、`P-07` 附录 B.6<br>• **`Default` 无现行依据**（第 87 行不含弱柄），`Clone` 虽可由 [`next/10` 第 47 行](../specs/next/10_builtins_registry.md#L47) `TrivialCopy` + 第 88 行推导但未显式点名，一并归**裁定 `#12`** |
| `borrow T`, `borrow(mut) T` | `domains.jni` | *无* `Eq`/`Ord`/`Hash`/`Default`/`Clone` | *无* | • [`next/10` 第 48 行](../specs/next/10_builtins_registry.md#L48)、台账 `D168`、`P-07` 附录 B.6 |
| `(T0, T1, ...)` (`Tuple<...T>`) | `scalars.jni` | 随 `P-29` 落地 `Eq`、`Ord`、`Hash`、`Default`、`Clone` | 字段 `.p0`/`.p1` 随 `P-29` | • 5 项契约均由 [`next/01` 第 68、87、88 行](../specs/next/01_traits_and_generics.md#L68)明文规定；若本案先于 `P-29` 落地，暂保留 `TypeTuple` 递归分支，`P-29` 合入时迁入 `scalars.jni` |

#### 3.2.2 `vnext` 待解锁引用/存储构造器衔接表（回应评审 `Minor 6`）

下列 `vnext` 构造器当前仍受默认门禁（`E0109`）管控，**不在本提案首批切片直接生效，而是等 [`P-28`](./explicit_deref_place_proposal.md)（`S2.2b`）与 [`P-07` §3.3](./compile_time_spin_and_syntax_tail_proposal.md) 合入后，随各自所属切片（`S2.3`、`S2.4`、`S3`、`S4`）带 `@builtin(..., stage = "vnext")` 补入 `domains.jni`**：

| `vnext` 构造器 | 目标切片 | 规划写出的 `impl Trait` 块 | 依据与现行条文衔接冲突说明 |
| :--- | :---: | :--- | :--- |
| `arena T`、`arena []T`、`arena str` *(无品牌，动态代际校验)* | `S2.3` | `impl<T> Eq`（与弱柄同口径，动态规范化身份判等；**无 `Ord` / `Hash`**）；无 `Default`；`Clone`（`TrivialCopy` 胖指针复制） | 2026-11-17 用户已裁定 [`P-07` 附录 B.6](./compile_time_spin_and_syntax_tail_proposal.md) 指针 `==` 总则（等 `P-28` 与 `P-07 §3.3` 合入落卷）；禁 `Default` 见 [`next/01` 第 87 行](../specs/next/01_traits_and_generics.md#L87) |
| `arena('a) T`、`arena('a) []T`、`arena('a) str` *(静态品牌化)* | `S2.3` | `impl<'a, T> Eq` + `impl<'a, T> Hash`（编译期保证存活无跳变，地址身份判等与哈希；**无 `Ord`**）；无 `Default`；`Clone`（`TrivialCopy`） | 2026-11-17 用户已裁定 `P-07` 附录 B.6（带品牌 `arena` 族满足身份 `Eq` + `Hash`）；禁 `Default` 见 `next/01` 第 87 行 |
| `gc T`、`gc dyn Trait`、`gc fn(...)` | `S2.4` | `impl<T> Eq` + `impl<T> Hash`（托管对象地址身份判等与哈希；**无 `Ord`**）；无 `Default`；`impl<T> Clone`（`SharedValue` 复制托管引用） | • `Clone` / 禁 `Default`：[`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)<br>• **冲突说明**：[`next/01` §1.2 第 79 行](../specs/next/01_traits_and_generics.md#L79)（附录 B.3 第 6 条记作第 77 行）现行文字仍将 `gc T` 列在“严禁自动合成 `Eq`、`Ord` 或 `Hash`”中，与 `P-07` 附录 B.6（`gc T` 提供指针身份 `Eq` + `Hash`，内容比较写 `*p == *q`）冲突——由 `P-28` 落卷时在 `next/01` §1.2 写入指针 `==` 总则，并在 `S2.4` 解锁 `next/03` 时将 `gc T` 从第 79 行禁令移出 |
| `gc(weak) T` | `S2.4` | 暂不开放 `Eq` / `Ord` / `Hash`（留 `next/03` 专章裁定）；`Clone`（`TrivialCopy`） | [`next/01` 第 80 行](../specs/next/01_traits_and_generics.md#L80)、`P-07` 附录 B.6 |
| `shared(const\|rwlock\|mutex\|atomic) T` | `S3` | 无 `Default`；`impl<T> Clone`（`SharedValue` 原子 `rc++`）；身份 `Eq` / `Hash` 随 `S3`（`next/02`）按 `P-07` 附录 B.6 落地 | [`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88) |
| `raw T`、`raw(mut) T` | `S4` (FFI) | 地址 `Eq` / `Ord` / `Hash`、`Clone`（`TrivialCopy`）随 `next/06` FFI 切片落地 | `next/06` |

### 3.3 `.jni` 形式化声明范例

以 `marker.jni`、`scalars.jni`（`i64`、`f64`、`Slice<T>`、`Range<T>`）和 `vec.jni` 为例，所有新增属性键值（`ieee_cmp`、`elem_mode`、`ret_view`、`fault`、`drops`）与注释说明均直接在合法 Jenny 蓝图代码中呈现：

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
  // 注意：`-> T` 为左值位置投影的目标元素类型；绑定或传值时按 elem_mode = "trifurcate"（core/01 §2）
  // 分流：UniqueMove 元素产出锚定切片源的借用绑定，禁止按值移出（E0211/E0214）；越界触发 INDEX_OUT_OF_BOUNDS。
  @builtin(builtin_op, op = "index_place", elem_mode = "trifurcate", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn index(self, i: isize) -> T

  @builtin(builtin_op, op = "slice_range", ret_view = "selfIn", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn slice_range<R: Range<isize> | RangeInclusive<isize>>(self, r: R) -> []T
  // ...len / is_empty / slice / get / get_opt / to_string / iterate / enumerate...
}

impl<T: Eq> Eq for Slice<T> { pub fn eq(self, other: []T) -> bool }
impl<T: Ord> Ord for Slice<T> { pub fn cmp(self, other: []T) -> Ordering }
impl<T: Eq + Hash> Hash for Slice<T> { pub fn hash(self) -> u64 }
// 注：Slice<T> 的 Default 与 Clone 现行规范未收录，待 §9 裁定项 #9 拍板（推荐不加）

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
// 注：Range<T> 的 Clone 约束取 T: Clone 还是仅 T: TrivialCopy，待 §9 裁定项 #10 拍板

// --- vec.jni 节选（展示 drops 与可变位置下标标注）---
impl<T> Vec<T> {
  @builtin(builtin_op, op = "index_place", elem_mode = "trifurcate", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn index(self, i: isize) -> T

  @builtin(builtin_op, op = "index_mut_place", fault = "INDEX_OUT_OF_BOUNDS", drops = "T")
  pub fn index_mut(mut self, i: isize, val: T) -> void

  @builtin(builtin_op, op = "slice_range", ret_view = "selfPlace", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn slice_range<R: Range<isize> | RangeInclusive<isize>>(self, r: R) -> []T

  @builtin(method_meta, drops = "none")
  pub fn pop(mut self) -> T?

  @builtin(method_meta, drops = "T")
  pub fn clear(mut self) -> void
}
```

> **方法名可见性说明**：`impl i64` 内的 `@operator("+") pub fn add(...)` 等算符绑定方法，按 §9 裁定项 `#3`（推荐 `3A`）约定 `ownerPkg === "<builtin>"` 的 `@operator` 与 `@builtin(builtin_op)` 函数仅绑定运算符/下标语法，不注册为普通点号方法（避免 `x.add(y)` 与 `wrapping_add` / `checked_add` 混淆）。而 `Eq.eq`、`Ord.cmp`、`Hash.hash`、`Default.default`、`Clone.clone` 是正式 Trait 方法，天然支持 `a.eq(b)`、`a.cmp(b)`、`a.hash()`、`T.default()`、`a.clone()` 调用。

### 3.4 纸面推演：L0 安全公理不变性

1. **所有权与析构（A1、A2、A13）**：
   - `Default.default()` 为无参构造返回新拥有值；
   - `Clone.clone(self)` 接收者为默认只读借用 `self`（调用期冻结源，不消费源），返回全新拥有值（对 `TrivialCopy` 按位复制，对 `String` 递增原子引用计数 `rc++` 遵守 A16，对 `Vec<T>` 分配新缓冲区并对 `[0..len)` 逐元素递归调 `clone()`，中途故障按构造事务逆序析构已克隆前缀，无泄漏无双释）；
   - `index_place`（`elem_mode = "trifurcate"`）与 `index_mut_place`（`drops = "T"`）在声明层显式编码了 [`core/01` §2](../specs/core/01_types.md#L129-L135) 的三分流与旧值析构契约，位置形成、借用冻结与 `UniqueMove` 元素禁按值拷出（`E0211`/`E0214`）在 `ownership_checker` 与 `borrow_cfg` 中保持不变。
2. **视图来源与逃逸（A4、A5、A6）**：
   - 全体 `slice_range` 均必填 `ret_view = "selfIn" | "selfPlace" | "static"`，与 `core/03` 现行区间下标溯源规则 100% 同构，由 `builtin-check` 静态防漏标。
3. **默认拒绝（A15）**：
   - 移除 `decl_check.ts` 散落放行分支后，凡未在 `BASE_BUILTIN_INDEX` 或用户 `impl` 中声明 `@operator(op)` 的类型，使用二元或一元算符一律静态报 `E0339`，从根源上闭合 `D169` 四处类型洞。

---

## 4. 工具链与编译器架构：真值源方向、AST 装载与完整性校验

### 4.1 生成管线、推翻 `P-14`/`P-17` 方向的连带改动（回应评审 `M2`）与 `builtin-check` 校验（回应评审 `M3`）

```mermaid
flowchart LR
    SRC["手改真值源（见裁定项 #1）<br/>1A（推翻 P-14/P-17 方向）：library/builtin/*.jni<br/>1B（维持现行方向）：next/10 表格 → 生成 .jni"] --> SYNC["jenny builtin-sync / builtin-check<br/>1. rd_parser(allowBuiltinAttr: true)<br/>2. 封闭 @builtin Schema 校验<br/>3. elem_mode / ret_view / drops / fault 完整性校验"]
    SYNC --> AST_MODE["内建 AST 装载（见裁定项 #2）<br/>2A：生成 sema/builtins_ast.gen.ts<br/>2C：启动时解析 .jni 并冻结缓存"]
    SYNC --> META_GEN["compiler/src/sema/builtins.gen.ts<br/>精简派生元数据表"]
    SYNC --> DOC_SYNC["docs/design/specs/next/10_builtins_registry.md<br/>1A 下自动回填起止标记内的汇总表"]
    AST_MODE --> CHECK["decl_check / ModulePaths<br/>只读 BASE_BUILTIN_INDEX 底座"]
```

1. **对裁定项 `#1`（`1A` vs `1B`）的准确界定与 `1A` 连带改动清单**：
   - 现行 [`next/10`](../specs/next/10_builtins_registry.md) 卷首与 §0 明确规定 `next/10` 是“第四真值源”，由 `builtin-sync` 从 `next/10` 双路生成 `library/builtin/*.jni` 与 `builtins.gen.ts`——**这是 `P-14 v5`（`S1.4c-1`）与 `P-17 v9` 已由用户拍板并合入主线的架构决定**。
   - **方案 `1A` 实质是建议推翻 `P-14` / `P-17` 的手改真值源方向**，倒转为“手改 `library/builtin/{marker,scalars,string,vec,slots,domains}.jni` 的合法蓝图代码，由 `builtin-sync` 反向回填 `next/10` 汇总表并产出编译器消费物”。若用户拍板选 `1A`，必须同批完成以下 **5 项连带改动**（选 `1B` 则维持 `next/10` 为手改源，在 `next/10` 新增表 5 Trait 实现表与表 6 运算符表生成 `.jni`）：
     1. **`next/10` 卷首四条与表 Schema 改造**：卷首“定位”与 §0 第 1～4 条改为“`library/builtin/*.jni` 为内建声明唯一手改真值源，本卷各节 `<!-- BUILTIN_*_START/END -->` 标记内的表格（表 1～表 4，及新增表 5 内建 Trait 实现表、表 6 内建运算符表）由 `builtin-sync` 自动回填，禁止手改表格行”；现行表中的 `状态`（`现行` / `vnext`）、`实施阶段 / 依赖提案`、`定义处` 三列由 `.jni` 声明上的 `@builtin(..., stage = "mvp" | "vnext", since = "...", spec = "...")` 键值无损派生；
     2. **阶段过滤机制迁移**：原 `builtin_sync.ts` 从 `next/10`“状态”列读取 `现行` / `vnext` 改为读取 `.jni` 声明上的 `stage` 键（缺省 `"mvp"`）；
     3. **`drops(...)` 承载与渲染迁移**：从原 `next/10` 表 4 第 11 列混合文本迁移为 `.jni` `FnDecl` 上的 `@builtin(..., drops = "T" | "none")`，`builtin-sync` 回填 `next/10` 表 4 时自动格式化为 `drops(T)` / `drops(—)`；
     4. **`next/10` 散文段落与 `FaultCode` 对账的维护归属**：`next/10` 在 `<!-- BUILTIN_*_START/END -->` 起止标记**之外**的散文（卷首引言、§0 管线规则、§2 64 位复合错误码公式说明、§3 标量常量与 `std.math` 分工）仍由规范作者直接在 `next/10` 手写维护，`builtin-sync` 仅替换标记区间内的表格；`FaultCode` 与 `next/08` §4 `PANIC_LEVELS` 的 1:1 对账由 `builtin-check` 直接核对 `marker.jni` 中 `pub enum FaultCode` 的变体列表与 `PANIC_LEVELS`；
     5. **[`docs/rules/spec_change_sop.md`](../../../../rules/spec_change_sop.md) §2 第 4 行更新**：“内建类型、错误、常量、方法”行的“真值源”列由 `next/10` 改为 `library/builtin/*.jni`（注明 `next/10` 表格与 `builtins*.gen.ts` 由 `builtin-sync` 生成、`builtin-check` 校验）。
2. **选定 `M3` 方案一后对 `builtin-check`（套件 `E26`）完整性校验的具体要求**：
   - **`builtin_op` 必填语义键校验**：`op = "index_place"` 漏写 `elem_mode` 或 `fault` 直接报错；`op = "index_mut_place"` 漏写 `fault` 或 `drops`、或附着在 `ownership = "View"` / `literal_str` 类型上直接报错；`op = "slice_range"` 漏写 `ret_view`（`"selfIn" | "selfPlace" | "static"`）或 `fault`、或 `View` 类型误标 `"selfPlace"` / 拥有容器误标 `"selfIn"`、或字符串族漏写 `utf8_boundary_fault` 直接报错；
   - **故障码跨卷对账**：所有 `fault` 与 `utf8_boundary_fault` 属性值必须存在于 `FaultCode` 枚举变体（即 `next/08` §4 非退役故障名）中，拼写错误在 `builtin-check` 阶段即刻拦截；
   - **可变容器方法 `drops` 完备性校验**：对 `Vec<T>`、`SlotBuf<T>`、`Nullable<T>` 等含泛型元素 `T` 的内建类型，凡接收者为 `mut self` 或 `own self` 的方法必须显式标注 `drops = "T" | "none"`，漏标报错。

### 4.2 内建 AST 的两种落盘/装载形态（`2A` vs `2C`）

- **方案 `2A`（预生成 `compiler/src/sema/builtins_ast.gen.ts`）**：
  - 文件顶部定义单例 `const S: SourceSpan = Object.freeze({ file: "<builtin>", startLine: 0, startCol: 0, endLine: 0, endCol: 0, startOffset: 0, endOffset: 0 })`，所有 AST 节点的 `span` 字段引用 `S`（当前 5 文件生成尺寸实测 `183,057 B`，补全后预计约 `270`～`310 KB`），100% 通过 `tsc -p .` 类型检查，无需 `any` 强转。
- **方案 `2C`（启动时按需解析 `library/builtin/*.jni` 并冻结缓存，零 AST 生成文件）**：
  - 不生成 `builtins_ast.gen.ts`；`sema/builtin_index.ts` 在首次访问 `getBaseBuiltinIndex()` 时调用 `rd_parser.ts`（`allowBuiltinAttr: true`）解析 `library/builtin/*.jni`（开发态读仓库固定相对路径，打包单二进制时嵌入原始 `.jni` 文本常量约 `35`～`55 KB`）并 `Object.freeze` 缓存（按 `state_scan.ts` 纯惰性不可变缓存规范登记，同进程乱序重用恒定一致）。

### 4.3 `E31`（带类型 Core）与 `E37`（模块级状态守卫）不变式保护

无论选 `2A` 还是 `2C`，内建 AST 接入检查器时均遵守两条硬约束：

1. **只作蓝图签名索引，绝不原地写脏节点（守 `E31` 与 `E16x` 交叉校验）**：
   - `decl_check.ts` 检查用户表达式时会原地写入 `(expr as { ty?: TypeExpr }).ty = ...`，`stamp_package.ts` 会在类型节点上盖章。
   - 内建 AST 节点（含标量 `ConstDecl` 的初值表达式如 `-128`、`1.0 / 0.0`）**严禁送入 `checkRules` 语句体检查器原地改写**；构建基底索引时对全树递归执行 `Object.freeze`（开发期防误写断言），当把内建签名代入用户调用点时经 `substTypeParams` 构造带调用点 `span` 的新 `TypeExpr` 节点。
2. **零未登记可变全局状态（守 `E37` `state_guard.ts`）**：
   - `BASE_BUILTIN_INDEX` 构建完成后整体只读不可变，进程内乱序交叉校验（`spec_corpus --cross-check`）结果恒定一致。

### 4.4 `decl_check.ts` 删减与收口清单

接入 `BASE_BUILTIN_INDEX` 后，从 [`decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) 删除或收口以下硬编码块：

1. **删除手拼伪 AST（第 548～590 行）**：删除 `mkRangeStruct`、`mkBuiltinTrait`、手造 `ordDecl` 与 `faultCodeDecl`，直接从内建蓝图装入；
2. **收口 `satisfiesTrait`（第 2275～2438 行）**：
   - 构造器类型（`TypeSlice` → `Slice<T>`、`TypeArray` → `Array<T, N>`、`TypeNullable` → `Nullable<T>`、`TypeResult` → `Result<T, E>`、`TypeRef("heap")` → `HeapBox<T>`、`TypeRef("handle", ["own"])` → `OwnerHandle<T>`、`TypeRef("handle", [])` → `WeakHandle<T>`、`TypeRef("borrow")` → `BorrowGuard<T>`）统一映射到对应哨兵类型后，与具名内建类型一起走统一的 `traitImplFor` 实例匹配（`next/01` §1.5 `IT-2`，同时尊重 `stage = "vnext"` 门禁）；
   - 仅用户名义 `struct` / `enum`（`ownerPkg !== "<builtin>"`）保留字段级 `Eq` / `Hash` 自动合成逻辑，内建类型不再靠 `if (n === "Vec" || n === "SlotBuf" || ...)` 黑名单排除；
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

下表中“现状”列全部为基线 `22fc9b6e` 上的实测结果（31 个探针源码位于 `docs/tests/2026-11-17_p31_builtin_probes/cases/`，完整输出见 `results_current.txt`）；“落地后”列按 §9 推荐选项填写，均为目标值（待实测）。

| # | 用例要点 | 探针 | 现状（检查器 / `jrt` 实测） | 落地后（检查器 / `jrt`，目标值，待实测） |
| :-: | :--- | :---: | :--- | :--- |
| 1 | `i64` 作为 `<T: Default>` 实参 | `t01` | `E0515` / — | 接受 / `pass` |
| 2 | `i64` 作为 `<T: Clone>` 实参 | `t02` | `E0515` / — | 接受 / `pass` |
| 3 | `Vec<i64>` 作为 `<T: Clone>` 实参 | `t03` | `E0515` / — | 接受 / `pass` |
| 4 | 直接调 `i64.default()` 与 `(0).clone()` | `t04` | `E0339` / — | 接受 / 返回 `0` |
| 5 | 直接调 `v.clone()`（`v: Vec<i64>`，深拷贝独立缓冲区） | `t05` | `E0339` / — | 接受 / 返回新 `Vec`，改原 `v` 不影响副本，零泄漏 |
| 6 | `Vec<SlotBuf<i64>>`（元素不满足 `Clone`）传 `<T: Clone>` vs 直接调 `.clone()` | `t23a`, `t23b` | `t23a` 报 `E0515`；`t23b` 报 `E0339` / — | 均报 `E0515`（条件 `impl<T: Clone> Clone for Vec<T>` 不满足） |
| 7 | `String.default()`、`str.default()`、`Vec.default()`（`t24a`）及 `mk_default<i64?>()`（`t24b`） | `t24a`, `t24b` | `t24a` 报 `E0339`；`t24b` 报 `E0515` / — | 接受 / 分别得 `""`、`""`、空 `Vec`、`null` |
| 8 | `<T: Ord>` 函数体内直接写 `a == b`（`Ord: Eq` 超特征蕴含） | `t06` | 接受 / `pass` | 接受 / `pass`（由 `pub trait Ord: Eq` 正式保证） |
| 9 | `Vec<i64> + Vec<i64>`（`D169`） | `t11` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 10 | `String - String`（`D169`） | `t12` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 11 | `String + String` | `t13` | 接受 / `pass` | 接受 / `pass` |
| 12 | `char + char`（具名绑定，`D169`） | `t19` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 13 | `bool + bool`（具名绑定，`D169`） | `t20` | **零诊断** / **`illtyped`** | **拒绝 `E0339`** / 不进 `jrt` |
| 14 | `bool` 的 `&`、`\|`、`^` 位运算 | `t17` | 接受 / `pass` | 接受 / `pass` |
| 15 | 无符号 `-u`（`u: u64`） | `t18` | 拒绝 `E0339` / — | 拒绝 `E0339` / — |
| 16 | 移位 `x << s_u32` 与 `x << s_i64`（`<S: Int>`） | `t22` | 接受 / `pass` | 接受 / `pass`；`x << 1.5` 或 `x << true` 拒 `E0345` / `E0515` |
| 17 | `"abc".eq("abc")`（`literal.eq`）与 `a.eq(b)` / `a.cmp(b)` / `a.hash()`（`i64`） | `t14`, `t15` | 接受 / `pass` | 接受 / `pass`（统一走 `impl Eq / Ord / Hash`） |
| 18 | `f64 < f64` 表达式比较（`t25a`）vs `f64` 传 `<T: Ord>`（`t25b`）vs `[2]f64 == [2]f64`（`t25c`） | `t25a`, `t25b`, `t25c` | `t25a` 接受 / `pass`；`t25b` `E0515`；`t25c` `E0339` | 不变（由 `ieee_cmp = "true"` + 无 `impl Eq/Ord` 精确表达） |
| 19 | `SlotBuf` 下标读 `sb[0]` 与写 `sb[0] = 99` | `t08`, `t09` | 误报 `E0348`（能力缺口） / — | **拒绝 `E0339`**（未实现下标运算符） |
| 20 | `str` 单点下标赋给 `u8`（`t10`）vs 赋给 `char`（`t10b`）vs 区间切片 `s[0..2]` | `t10`, `t10b` | `t10` `E0345`；`t10b` **零诊断 / `pass`**（违背 `core/01` 第 163 行） | 按裁定 `#5`：选 `5A` 时 `s[0]` 统一拒 `E0339`；选 `5C` 时 `t10` (`u8`) 接受、`t10b` (`char`) 拒 `E0345`；`s[0..2]` 均接受 |
| 21 | `Vec<Vec<i64>>` 的 `outer[0].len()`（`UniqueMove` 元素位置投影）与 `outer[0..1]` | `t16` | 接受 / `pass` | 接受 / `pass`（`index_place` `elem_mode = "trifurcate"` + `slice_range`） |
| 22 | `SlotPut.Placed(0) == SlotPut.Placed(0)` | `t07` | 拒绝 `E0339` / — | 按裁定 `#6`（推荐 `6A`）：接受 / `pass`（条件 `impl<T: Eq> Eq for SlotPut<T>`） |
| 23 | `for ch in 'a'..'c'`（`Range<char>`，`char: Ord` 但非 `Int`） | `t21` | 拒绝 `E0515` / — | 拒绝 `E0515`（且 `scalars.jni` 中 `iterate` 准确归入 `impl<T: Int>`） |
| 24 | 用户在源码手写 `@builtin(builtin_op, op = "index_place")` | `t26` | 拒绝 `E0112` / — | 拒绝 `E0112`（仅 `ownerPkg === "<builtin>"` 允许） |

---

## 6. 落地触点清单

按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §3 第 3 步顺序：

| # | 类别 | 文件 / 触点 | 改动内容 |
| :-: | :--- | :--- | :--- |
| 1 | 属性真值源 | [`docs/design/specs/next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md) | 更新 `@builtin` 参数说明（纳入 `ieee_cmp`、`builtin_op` 的 `elem_mode`/`ret_view`/`fault`/`utf8_boundary_fault`、`method_meta` 的 `drops`、以及 `stage`），跑 `attr-sync` / `attr-check`（`E3`） |
| 2 | 内建蓝图、登记卷与 SOP | `library/builtin/{marker,scalars,string,vec,slots,domains}.jni`、[`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)、（选 `1A` 时）[`docs/rules/spec_change_sop.md`](../../../../rules/spec_change_sop.md) §2 | 按用户对 §9 的拍板补全内建 Trait `impl`、`Ord: Eq`、`@operator`、`@builtin(builtin_op)`、`drops`、`stage`、`ieee_cmp = "true"`、拆分 `Range.iterate` 的 `impl<T: Int>`；更新 `next/10` 卷首四条、表 Schema 与自动汇总表；选 `1A` 时同步更新 `spec_change_sop.md` §2 第 4 行 |
| 3 | 关联规范卷 | [`next/01`](../specs/next/01_traits_and_generics.md) §1.2、[`core/01`](../specs/core/01_types.md) §1.3 / §2 / §3 | 注明内建类型 Trait 实现与内建运算符以蓝图与 `next/10` 为唯一真值源；澄清 `core/01` §1.3 无符号无一元 `"-"`、§3.2 `String + String`、§3 第 152 行 `s[i..j]` 非码点边界触发 `INDEX_OUT_OF_BOUNDS` 故障，以及用户对 §9 `#5`～`#13` 的拍板结论 |
| 4 | 解析器 Schema | [`compiler/src/frontend/rd_parser.ts`](../../../../../compiler/src/frontend/rd_parser.ts) | `validateBuiltinAttrSchema` 纳入 `ieee_cmp`、`kind = "builtin_op"`（`op`、`elem_mode`、`ret_view`、`fault`、`utf8_boundary_fault`、`drops`）、`kind = "method_meta"`（`drops`）与 `stage` / `since` / `spec`；按裁定 `#13` 校验 `@operator` 泛型形参作用域 |
| 5 | 同步与完整性校验器 | [`compiler/src/sema/builtin_sync.ts`](../../../../../compiler/src/sema/builtin_sync.ts)、`compiler/src/sema/builtins.gen.ts`、（选 `2A` 时）新增 `compiler/src/sema/builtins_ast.gen.ts` | 按裁定 `#1` / `#2` 升级 `builtin-sync`；`builtin-check`（`E26`）新增 `elem_mode`、`ret_view`、`drops`、`fault` ↔ `FaultCode` 完整性校验及三方字节级一致校验 |
| 6 | 检查器收口 | [`compiler/src/verify/decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts)（及新建只读底座 `sema/builtin_index.ts`） | 装载只读 `BASE_BUILTIN_INDEX`，删除手拼伪 AST 与 6 处散落硬编码白名单，统一 `satisfiesTrait`、一元/二元算符、比较 `ieee_cmp`、下标与区间切片判定；确保 `E31` / `E37` 零写脏、零未登记可变状态 |
| 7 | 后端与运行时 | [`compiler/src/backend/js/gen.ts`](../../../../../compiler/src/backend/js/gen.ts)、[`compiler/runtime/jrt.ts`](../../../../../compiler/runtime/jrt.ts) | 补齐已拍板内建类型的 `Default.default()` 与 `Clone.clone()` 生成与 `jrt` 执行语义（及裁定 `#5` 选 `5C` 时 `s[i] -> u8` 的 $O(1)$ UTF-8 字节读取） |
| 8 | 测试与语料 | `compiler/tests/spec_corpus/{E0339,E0515}/`、`compiler/tests/builtins/run_tests.ts`、`compiler/tests/runtime/exec_tests.ts`、[`regression_catalog.md`](../../../specs/tests/regression_catalog.md) | §5 全部 24 类正反例入库（含 `Vec.clone` 深拷贝隔离性断言、`D169` 4 处非法二元算符拒绝反例、`SlotBuf`/`str` 下标用例），更新 `E9`、`E16`、`E20`、`E26` 基线并跑 `regress --catalog` |

---

## 7. 实施拆分与排期衔接

为降低单次改动半径、遵循“连环补丁要停”与小步可验纪律，拆分为 **前置独立缺陷修复 + 2 个原子子切片 + 后续 `vnext` 随切片渐进补入**：

1. **第 0 步：台账 `D169` 独立先行修复（见裁定项 `#8`，验收线已建议 `8A`）**：
   - §1.2 实测检出的 4 处现行 `illtyped` 类型健全性漏洞（`Vec + Vec`、`String - String`、`char + char`、`bool + bool`）已由验收线登记为 R15 台账 **`D169`**。建议不等待本提案排期，作为独立小缺陷先行修复闭环（注：本提案修订任务不直接修改编译器修 `D169`）。
2. **切片 `P31-1`（蓝图补全 + `builtin-sync`/`builtin-check` 升级 + 只读 `BASE_BUILTIN_INDEX` 单测）**：
   - 完成触点 1、2、4、5：补全现行及 `S2.2` 内建类型的全部 Trait 与运算符声明，升级 `builtin-sync` / `builtin-check`（含 `elem_mode`、`ret_view`、`drops`、`fault` 完整性校验）并构建冻结的 `BASE_BUILTIN_INDEX`，单测验证查询表与 `E37` 状态守卫全绿（此步不切 `decl_check` 主路径，零行为风险）。
3. **切片 `P31-2`（`decl_check` 切换统一底座 + `Default`/`Clone` 运行期闭环 + 语料）**：
   - 完成触点 3、6、7、8：切换 `decl_check.ts` 到 `BASE_BUILTIN_INDEX`，删除手拼伪 AST 与 6 处散落硬编码，补齐 `gen.ts` / `jrt.ts` 的 `Default` / `Clone` 执行，跑 `impact_scan.ts` 对全仓语料、`library/`、`benchmarks/` 逐条核对差异并补齐正反例。
4. **排期顺序与 `vnext` 衔接（回应评审 `Minor 6`）**：
   - **前置顺序**：排在 `P-27`、[`P-28`](./explicit_deref_place_proposal.md)（`S2.2b` 显式解引用与指针 `==` 总则落卷）及 [`P-07` §3.3](./compile_time_spin_and_syntax_tail_proposal.md) 之后落地，确保 `heap T` 等指针类型的解引用 `*p` 与判等总则先就位；
   - **与 `P-29` 的衔接**：与 `P-29`（`Tuple<...T>`）互不阻塞，谁后落地谁把 `Tuple<...T>` 的 5 个 `impl` 块并入 `scalars.jni`；
   - **与 `S2.3` / `S2.4` / `S3` 的衔接**：§3.2.2 所列的 `arena` 族（无品牌 `Eq`、带品牌 `Eq + Hash`）、`gc T`（身份 `Eq + Hash` + 从 `next/01` 第 79 行禁令移出 + `Clone`）、`gc(weak) T`、`shared(mode) T` 等 `vnext` 行，不在 `P31-1`/`P31-2` 抢跑，而是在 `P-28` 与 `P-07 §3.3` 合入后随各自解锁切片（`S2.3`、`S2.4`、`S3`）补入 `domains.jni`。

---

## 8. 回测反查

按 [`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2 反查：

| 改动位置 | 清单 §2 对应行 | 关联公理 | 必跑套件与重点核查项 |
| :--- | :--- | :--- | :--- |
| `next/10`、`library/builtin/*.jni`、`builtin-sync` | `next/10（内建登记）` | A1、A4、A12 | E9、E16、E25、E26（`builtin-check` 三方一致与 `elem_mode`/`ret_view`/`drops`/`fault` 完整性） |
| `next/09`（`@builtin` Schema） | `next/09（属性登记）` | — | E3（`attr-check`） |
| `next/01` §1.2（Trait 与算符收口） | `next/01 §1.4、§2.1、§4.1、§4.3` | A4、A12、A14 | E14、E16（`E0339` / `E0515`）、E25、E28、E29 |
| `core/01` §1.3 / §2 / §3（下标与区间切片） | `core/01 §1.4`、`core/01 §2` | A4、A8 | E9、E14、E16（`E0345`）、E27（切片 `ret_view` 逃逸矩阵）、E28 |
| `Default` / `Clone` 运行期生成与 `jrt` | `core/02 §2.2、§3.2`、`core/00` A16 | A1、A2、A13、A16 | E18、E20、E21、E23（`ref_exec` 健全性 0/0）、E24（`fuzz`） |
| 编译器模块级常量、类型覆盖与耗时门禁 | — | — | E19（`tsc`）、E31（`typed_core_tests` 不写脏内建 AST）、E34（`skip_gate` 0 capability）、E36（`ty_audit --gate`）、E37（`state_guard`）、E38（`check_perf_guard`） |

---

## 9. 待用户裁定项（一次列完）

> **拍板注（2026-11-19 补）：** 本节全部裁定项已于 2026-11-17 拍板，结论以[附录 C](#附录-c拍板结论) 为准。本节的“推荐”和下文“全 13 项均尚未拍板”都是拍板前的原文，保留不改。#2 现取 **2A**（2026-11-19 改裁，见附录 C 末尾），既不是 2026-11-17 拍板的 2C，与本节当时推荐的 2A 理由也不同。

> 说明：第 `#1`～`#8` 项保持与 `v1` 及附录 B.4、台账 `D169` 相同的编号（其中 `#1`、`#2`、`#5`、`#7`、`#8` 已按评审意见补齐推翻说明、候选选项与实测数据）；第 `#9`～`#13` 项为按评审 `M1` 与 `Minor 4` 从原覆盖矩阵及算符签名中剥离出的全部无现行条文依据的新增语义裁定项。**全 13 项均尚未拍板。**

| # | 事项 | 候选选项 | 推荐选项与理由 |
| :-: | :--- | :--- | :--- |
| **1** | **手改真值源入口方向**<br>*(注意：`1A` 推翻 `P-14 v5` 与 `P-17 v9` 已拍板的真值源方向)* | **1A（推翻 `P-14` / `P-17` 原方向）**：以 `library/builtin/*.jni` 的形式化代码为唯一手改真值源，`builtin-sync` 解析 `.jni` 生成编译器消费物并自动回填 `next/10` 起止标记内的汇总表（连带改 `next/10` 卷首四条、`stage`/`drops` 承载、`FaultCode` 对账与 `spec_change_sop.md` §2 第 4 行，见 §4.1）；<br>**1B（维持 `P-14` / `P-17` 现行方向）**：继续以 `next/10` Markdown 表格为唯一手改真值源（新增表 5 Trait 实现表、表 6 运算符表），`builtin-sync` 从 `next/10` 生成 `.jni` 与编译器消费物 | **推荐 `1A`**。加入 60+ 个条件 `impl` 块与 100+ 条算符签名后，`next/10` 若继续手维护宽表将膨胀至 800+ 行且难以书写和审阅复杂泛型约束；直接手写受 `rd_parser` 与 `builtin-check` 校验的 `.jni` 代码最直观，且 §4.1 已将 5 项连带改动全部闭环，零信息丢失。 |
| **2** | **内建 AST 的落盘/装载形态** | **2A**：构建期生成独立文件 `compiler/src/sema/builtins_ast.gen.ts`（共享冻结 `span`，当前实测 `183.1 KB`，补全后预计约 `270`～`310 KB`），`builtins.gen.ts` 保留轻量派生速查表；<br>**2B**：合并生成到同一个 `builtins.gen.ts`；<br>**2C**：**不生成 AST 文件**，编译器首次需要时直接调用 `rd_parser` 解析 `library/builtin/*.jni` 并进程内 `Object.freeze` 缓存（实测子进程冷解析中位数 `27.26 ms`、评审线 `57.46 ms`，同进程热态 `4.60 ms`；单二进制打包时仅嵌入原始 `.jni` 文本约 `35`～`55 KB`） | **推荐 `2A`（若更看重零生成文件 diff 则 `2C` 亦完全可行）**。`2A` 使每次独立 CLI `jenny check` 省去约 `40`～`85 ms` 的冷启动解析；而 `2C` 消除了仓库内约 `300 KB` 生成 TS 文件及每次改 `.jni` 的大段 diff，且对照 `E38` 实测（`0.44s / 0.70s / 1.48s` vs 阈值 `3s / 2s / 5s`）仍有 60%+ 余量，请用户按工程偏好拍板。 |
| **3** | **内建 `@operator("+")` 等算符绑定函数的普通方法名可见性** | **3A**：内建 `@operator` 函数仅注册运算符绑定，**不**作为普通点号方法（如 `i64.add`）对外暴露（`Eq.eq`、`Ord.cmp`、`Hash.hash`、`Default.default`、`Clone.clone` 属正式 Trait 方法，照常可点号调用）；<br>**3B**：同时暴露 `x.add(y)` / `x.sub(y)` 等点号方法 | **推荐 `3A`**。标量已有显式语义的 `wrapping_add` / `saturating_add` / `checked_add`，若再暴露会故障溢出的 `x.add(y)` 容易让 AI 混淆它与 `wrapping_add` 的溢出语义，且这批名字从未在规范中作为公开方法承诺。 |
| **4** | **`Send` 与 `Sync` 是否同步在 `.jni` 写出 `impl` 块** | **4A**：不在 `.jni` 重复写 `impl Send` / `impl Sync`，保持 `next/02` §5.1 判定表与 `predicates.ts` 单一职责（`.jni` 只写值级契约 `Eq`/`Ord`/`Hash`/`Default`/`Clone`）；<br>**4B**：在 `.jni` 中一并写出全部 `impl Send` / `impl Sync` | **推荐 `4A`**。`Send` / `Sync` 与存储域/并发模型深度耦合（如 `P-21` Arena 跨线程迁移、`shared(atomic)` 内层限制 `D95`），集中在 `predicates.ts` 封闭表维护更不易分裂。 |
| **5** | **字符串单点下标 `s[i]`（探针 `t10`、`t10b`）的处置** | **5A**：禁止字符串单点下标——`String` / `str` / `literal` 只提供区间切片 `s[a..b] -> str`，单点 `s[i]` 静态报 `E0339` 并提示用 `s[i..j]`、`.slice(...)` 或 `for ch in s`（全仓 `2,862` 文件 `impact_scan` 实测：语料、`library/`、`benchmarks/` 受影响数为 **`0`**）；<br>**5B**：修改 [`core/01` §3 第 163 行](../specs/core/01_types.md#L163) 追认现状 `s[i] -> char`（$O(N)$ 码点扫描）；<br>**5C**：提供 **$O(1)$ 按 UTF-8 字节下标 `s[i] -> u8`**（越界触发 `INDEX_OUT_OF_BOUNDS` 故障，不违反 `core/01` 第 163 行对静默 $O(N)$ 字符下标的禁令） | **推荐 `5A`（或 `5C`）**。`5B` 执行静默 $O(N)$ 扫描，直接违背 `core/01` 第 163 行；`5A` 保持字符串运算符层面始终围绕合法 UTF-8 文本（`s[i..j] -> str`），避免用户误把 `s[i]` 当字符取用；若希望直接高效读取原始 UTF-8 字节而不经方法调用，可选 `5C`（`s[i] -> u8`）。 |
| **6** | **`SlotPut<T>` 是否支持条件 `Eq` / `Hash` / `Clone`（探针 `t07`）** | **6A**：支持——在 `slots.jni` 写出 `impl<T: Eq> Eq`、`impl<T: Eq + Hash> Hash`、`impl<T: Clone> Clone`（与普通无钩子 `enum` 规则一致）；<br>**6B**：维持现状禁止 `SlotPut<T>` 判等，仅保留 `T: TrivialCopy` 时的浅拷贝 | **推荐 `6A`**。`SlotPut<T>` 只是 `Placed(isize) \| Full(T)` 返回值枚举（非持有缓冲区的容器 `SlotBuf<T>`），当 `T: Eq`（如 `SlotPut<i64>`）时允许判等符合直觉与枚举合成通则。 |
| **7** | **`heap T`（`HeapBox<T>`）是否新增条件 `Clone`**<br>*(现行 `next/01` 第 88 行未列入)* | **7A**：新增 `impl<T: Clone> Clone for HeapBox<T>`（深拷贝盒内值并分配新 `heap T`，对齐 `Vec<T>` 的条件深拷贝 `Clone`）；<br>**7B**：维持现行 `next/01` 第 88 行清单，不为 `heap T` 提供 `Clone`（需深拷贝时写 `new heap (*p).clone()`） | **推荐 `7A`**。虽现行 `next/01` 第 88 行未将 `heap T` 列入自动满足清单，但当外层递归 `struct` 含 `heap Node` 字段或 `Vec<heap Node>` 需要 `.clone()` 时，`HeapBox<T>` 条件满足 `Clone` 可闭合容器与复合结构的递归深拷贝。 |
| **8** | **台账 `D169`（4 处现行 `illtyped` 二元算符健全性漏检）的修复时点** | **8A**：按 R15 台账 `D169` 作为独立小缺陷立即先行修复（不等待本提案排期；验收线已表示同意 `8A`）；<br>**8B**：随本提案落地切片一并修复 | **推荐 `8A`**。这 4 处今天就能让 `jenny check` 放过运行期 `illtyped` 的错型程序，与本提案是否立项无关，独立先修可立即闭合主线类型健全性缺口。 |
| **9** | **借用视图（`[]T`、`str`）与字符串字面量（`literal`）的 `Default` / `Clone` 边界**<br>*(回应评审 `M1`)* | **9A**：严格守现行 [`next/01` 第 87～88 行](../specs/next/01_traits_and_generics.md#L87-L88)——`literal` 因 `TrivialCopy` 写出 `impl Clone`；**不为借用视图 `[]T` 与 `str` 提供 `Clone`，也不为 `[]T` 提供 `Default`**（`str` 与 `literal` 保留第 87 行已有的 `Default` `""`）；<br>**9B**：在 `9A` 基础上仅增补 `impl<T> Default for Slice<T>`（返回静态空切片，`Origin = ∅`），仍不为 `[]T` / `str` 提供 `Clone`；<br>**9C**：为 `[]T`、`str`、`literal` 全部提供 `Default` 与浅复制视图描述符的 `Clone` | **推荐 `9A`**。视图 `IsView = true` 与所有权四分类正交（`core/02 §1`），若对 `str` / `[]T` 提供 `.clone()` 仅复制胖指针描述符，极易被编码 AI 误当成独立拥有副本（拥有副本应显式写 `.to_string()`）且还会引入 `Clone.clone(self) -> Self` 上的借用溯源特例；不加最清晰安全。 |
| **10** | **`Range<T>` 与 `RangeInclusive<T>` 的 `Clone` 约束范围**<br>*(回应评审 `M1`)* | **10A**：在 `next/01` §1.2 第 88 行与 `scalars.jni` 增补一般条件 `impl<T: Clone> Clone`（对齐 `T?`、`[N]T` 等 `Structural(T)` 类型）；<br>**10B**：严格维持现行第 88 行边界，仅写出 `impl<T: TrivialCopy> Clone` | **推荐 `10A`**。`Range<T>` 只是 `{ pub start: T, pub end: T }` 双字段值结构体（`core/01 §8` 第 277 行 `Structural(T)`），当端点为 `T: Clone` 时允许按字段克隆无任何歧义。 |
| **11** | **内建枚举 `Ordering`、`FaultCode` 与 Tier-1 内建 `error` 的 Trait 实现**<br>*(回应评审 `M1`)* | **11A**：`Ordering` 写出 `Eq + Ord (Less < Equal < Greater) + Hash + Clone`（将 `decl_check.ts:2298` 现行行为补入 `next/01` §1.2），`FaultCode` 写出 `Eq + Hash + Clone`，Tier-1 无载荷内建 `error`（`BoundsError`、`CastError`、`StrError`、`HandleError`）按 `D73` 禁 `Eq`/`Ord`/`Hash`、按 `TrivialCopy` 写出 `Clone`；<br>**11B**：同 `11A`，但具名 `error` 连 `Clone` 也一并禁止（错误值只走移动或按位传参，不暴露 `.clone()` 方法） | **推荐 `11A`**。`Ordering` 与 `FaultCode` 是纯判别值枚举，补入 `next/01` §1.2 可消除规范漏写与现行检查器的脱节；Tier-1 错误本身已是 `TrivialCopy`（`next/10` 第 61～62 行），写出 `Clone` 保持第 88 行“`TrivialCopy` 蕴含 `Clone`”无例外。 |
| **12** | **弱柄 `handle T`（`WeakHandle<T>`）的 `Default` 与 `Clone`**<br>*(回应评审 `M1`)* | **12A**：按其 `ownership = TrivialCopy`（`next/10` 第 47 行）写出 `impl<T> Clone`，**同时新增** `impl<T> Default`（返回空弱柄 `null`，因 `handle T` 内建含空值且不写 `handle? T`）；<br>**12B**：仅按 `TrivialCopy` 写出 `impl<T> Clone`，**不新增** `Default`（保持 `next/01` 第 87 行现状，空弱柄显式写 `null`） | **推荐 `12A`**。与 `heap T` / `handle(own) T` 不同，`handle T` 本身就内建包含 `null` 状态（写 `handle? T` 反而报 `E0301`），当用户 `struct` 含缓存弱柄字段时，`handle T` 满足 `Default`（`null`）与 `T?` 满足 `Default`（`null`）完全同构。 |
| **13** | **`@operator` 方法携带泛型类型参数（如 `shl<S: Int>`）的开放范围**<br>*(回应评审 `Minor 4`)* | **13A**：**仅限内建蓝图（`ownerPkg === "<builtin>"`）允许** `@operator` 方法声明受控类型参数（如移位 `<S: Int>`），用户代码在 `@operator` 方法上声明类型参数报 `E0112`；<br>**13B**：向用户层同步放开二元 `@operator` 方法带右操作数类型参数 `<U: Bound>(self, rhs: U)`，并在 `next/01` §1.2 第 3 条补齐唯一性与类型推导规则 | **推荐 `13A`**。用户层算符重载目前并无泛型右操作数的真实场景，限定 `<builtin>` 专属既能让 `scalars.jni` 精确写出 `shl<S: Int>`，又避免给用户层引入多态算符推导复杂度。 |

---

## 附录 A：测量方法与复现件

复现脚本、31 个探针源码与完整输出存档于 [`docs/tests/2026-11-17_p31_builtin_probes/`](../../../../tests/2026-11-17_p31_builtin_probes/README.md)：

- `cases/t01_*.jn`～`t26_*.jn`（共 31 个探针文件）：逐项对应 §1.2 与 §5 全部 24 行（无未测空行）；
- `run_probes.mjs`：跨平台 Node 实测脚本，对每个探针运行 `jenny check` 与 `jenny run --fn main`，并对 `library/builtin/{marker,scalars,string,vec,slots}.jni` 运行 `rd_parser`（`allowBuiltinAttr: true`）测量顶层声明数、AST 节点数、共享 `span` TS 生成文件（`builtins_ast.gen.ts`）精确字节数、独立子进程冷解析耗时（`N = 11` 中位数）与同进程热态解析耗时（`N = 21` 中位数）；
- `results_current.txt`：基线 `22fc9b6e` 上的实测输出快照；
- 字符串单点下标全仓影响扫描：在导出临时副本上临时移除 `String`/`str`/`literal` 的单点下标放行后运行 `compiler/tools/impact_scan.ts`（扫描全仓 `2,862` 个 `.jn`/`.jni` 文件，默认门禁与 `--allow-vnext` 双模式），实测 `spec_corpus/`、`library/`、`benchmarks/` 差异均为 `0`（仅本案探针 `t10`、`t10b` 2 个文件变化），验证完已清退临时副本。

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

**2026-11-17，用户拍板：“全部按建议拍板”**。“建议”指验收线复审（[附录 E.4](#附录-ev2-复审claude-acceptance2026-11-17)）的意见。其中裁定项 #2 取 **2C**，不是 §9 写的推荐项 2A。

| # | 事项 | 拍板 |
| :-: | :--- | :--- |
| 1 | 手改真值源入口 | **1A**：手改源改为 `library/builtin/*.jni`，由它生成 next/10 起止标记内的表格和编译器的消费物。**推翻 P-14 `v5` / P-17 `v9` 的真值源方向**，§4.1 列出的 5 项连带改动同批完成。 |
| 2 | 内建 AST 的装载方式 | **2C**：不生成 `builtins_ast.gen.ts`，编译器启动时解析 `.jni`，在进程内冻结缓存（登记到 E37）。 |
| 3 | 内建算符方法的点号可见性 | **3A**：内建的 `@operator` / `builtin_op` 函数不注册为点号方法。 |
| 4 | `Send` / `Sync` | **4A**：不在 `.jni` 中写出。 |
| 5 | 字符串单点下标 `s[i]` | **5A**：禁止，报 `E0339`，提示改用 `s[i..j]`、`.slice` 或 `for ch in s`。 |
| 6 | `SlotPut<T>` | **6A**：条件实现 `Eq`、`Hash`、`Clone`。 |
| 7 | `heap T` 的 `Clone` | **7A**：`impl<T: Clone> Clone for HeapBox<T>`。 |
| 8 | `D169` 的修复时点 | **8A**：独立先修，不等本案。 |
| 9 | 视图与 `literal` 的 `Default` / `Clone` | **9A**：`literal` 提供 `Clone`；`[]T`、`str` 不提供 `Clone`；`[]T` 不提供 `Default`。 |
| 10 | `Range` / `RangeInclusive` 的 `Clone` | **10A**：`impl<T: Clone> Clone`，并补进 next/01 第 88 行。 |
| 11 | `Ordering`、`FaultCode`、Tier-1 `error` | **11A**：见 §9 #11。 |
| 12 | 弱柄的 `Default` / `Clone` | **12A**：`Default` 为 `null`，提供 `Clone`。 |
| 13 | `@operator` 方法带类型参数 | **13A**：只有内建可以；用户代码写了报 `E0112`。 |
| 14 | 无符号一元负号（附录 E.2，`D171`） | **14A**：无符号整数没有一元负号。改 core/01 第 58 行，检查器维持 `E0339`。 |
| 15 | `s[i..j]` 落在非码点边界时的故障（附录 E.2） | **15A**：`INDEX_OUT_OF_BOUNDS`，写进 core/01 第 152 行。按字节判定的实测要等 `D170` 修好。 |

**落地顺序：**
1. `D169` 独立先修（#8）。
2. `P31-1`、`P31-2` 排在 P-27、P-28、P-07 §3.3 之后（§7）。
3. #15 的 `jrt` 实测以 `D170` 修复为前提。
4. 拍板前不改现行规范的约束随本次拍板解除，按[规范变更 SOP](../../../../rules/spec_change_sop.md) §3 第 3 步同批切换。

### C.1 改裁与补裁（2026-11-19，用户拍板：“改成 2A，说明文字选 A，都按建议修订”）

| # | 事项 | 拍板 | 取代 |
| :-: | :--- | :--- | :--- |
| 2 | 内建 AST 的装载方式 | **2A**：由 `builtin-sync` 从 `library/builtin/*.jni` 预生成冻结 AST 文件 `compiler/src/sema/builtins_ast.gen.ts`，提交进仓库，随编译器打包。编译器运行时只读这个生成物，**不读**磁盘上的 `library/builtin/`。`builtin-check`（E26）对它做字节级比对；`.gitattributes` 把它标为生成物，评审时默认折叠 | 2026-11-17 的 **2C** 作废 |
| 16 | next/10 表 1“编译器内建约束”列、表 3 常量说明等散文的承载方式 | **A**：散文写在 `.jni` 对应声明上（文档注释，或一个只放说明文字的键，具体形式由实施方定并登记），`builtin-sync` 原样回填 next/10 表格，内容一字不丢 | 新增（来自 [`P31-1` 第 1 步核对](../../../../tests/2026-11-19_p31_1_step1_check.md) §4 第 3 条） |

**#2 改裁理由：** 2C 下编译器运行时要读随包分发的 `library/builtin/*.jni`，文件被人改了就会改变内建语义（`.jni` 可写 `@builtin`，相当于给了特权入口）。开发时，`builtins.gen.ts` 与启动时现场解析出的 AST 也会因为漏跑 `builtin-sync` 而静默不一致。2A 把 AST 编进编译器包内，随包的 `.jni` 只供人看，这两个问题都不存在。

2A 原先的代价及处理：
- 仓库常驻约 270～310 KB 的生成文件、改蓝图产生大段 diff：用 `.gitattributes` 折叠，遇到冲突重跑 `builtin-sync` 解决；
- 多一个可能与源头不一致的生成物：纳入 `builtin-check` 字节比对，与 `builtins.gen.ts` 同一套口径。

**§4.2 的两条硬约束继续有效：** AST 整树冻结、`span` 共享；检查器只读基底索引。

### C.2 文档信息的承载位置（2026-11-19，用户拍板：“确认，按这三条写进附录和交接单”）

取代 §4.1 第 1 款第 1 条中“由 `@builtin(..., stage, since, spec)` 键值无损派生”的写法，也取代 C.1 #16 中“文档注释或说明键”的承载形式。

| # | 事项 | 拍板 |
| :-: | :--- | :--- |
| 17 | 定义处、实施阶段、说明文字放在哪里 | 放在各 `.jni` 文件代码块之外的 **Markdown 表格**里，不写进 `@builtin`，也不另加注释。具体按下面三条 |

1. **分工：表格只放声明里推不出来的列。**
   - 类别、所有权、布局、形参、返回类型、契约、`retView`、`drops` 等能从声明推出的内容，以代码块里的声明为准，`.jni` 表格**不写**。
   - `.jni` 表格只有这几列：键列（类型名、错误名、`宿主.常量名` 或 `宿主.方法名`）、状态、实施阶段 / 依赖提案、编译器内建约束 / 说明、定义处。
   - `stage` 仍是 `@builtin` 的语义键（阶段过滤要用）。表格的“状态”列与它不一致时，`builtin-check` 报错。
   - next/10 起止标记内的完整表格由 `builtin-sync` 合成：语义列取自声明，文档列取自 `.jni` 表格。
2. **一一对应，由 `builtin-check` 强制：**
   - 每个声明（类型、错误、常量、方法）在所属 `.jni` 的表格里有且只有一行；每一行必须对应一个存在的声明。多行、缺行、键写错都报错。
   - 按键匹配，不按顺序。
   - 方法逐个宿主写一行（如 `i8.wrapping_add`），不使用“全体 12 定宽标量”之类的合并写法。
3. **撤掉文档类键：** `spec`、`since`、`doc`、`layout_note` 从 `@builtin` 封闭 Schema 中去掉，`.jni` 里不留；常量行尾的 `///` 说明也移进表格。这些键不在 next/09 登记。

**理由：** `@builtin` 是给编译器看的封闭语义表，混进出处、历史、说明后，声明难读，Schema 也变杂（`scalars.jni` 一个文件就有 267 个 `spec =`）。`.jni` 头部原本就有 Markdown 汇总表，改由它承载文档列以后，这张表也不再是声明的重复副本。

**不变的：** next/10 表格的内容与“无损”标准不变，只是信息的来源从属性键换成了 `.jni` 表格。

### C.3 超 trait 只用于内建（2026-11-19，用户拍板：“都按建议，记进附录和台账”）

| # | 事项 | 拍板 |
| :-: | :--- | :--- |
| 18 | 用户代码能否声明超 trait（`trait Sub: Base`） | **不开放。** `TraitDecl` 的超 trait 子句 `[ ":" , TraitBounds ]` 只用于内建蓝图（`ownerPkg === "<builtin>"`），用户代码写了报错，组合约束一律写 `+`。这是长期规则，不是等 `P31-2` 再开放的临时限制。**2026-11-22 加注（`P-33` 附录 F Q7-B′，用户拍板）：加内建自动标记例外——用户 trait 的超 trait 子句只允许写 `NonView` / `Boxable`（可 `+` 组合），写用户 trait、协议 trait 或约束别名照旧报错；随 `P-33` 实施单生效。2026-11-23 加注（`P-33` 附录 I A4，用户拍板）：白名单扩充加入 `ArenaStorable`（`NonView` / `Boxable` / `ArenaStorable`），随 `S2.3-1a` 实施单生效** |

**理由：**
- 对用户代码，超 trait 的主要好处（少写约束名、在实现处检查）用 `+` 都能做到。
- `+` 做不到的只有两处：trait 默认方法里调用另一个 trait 的方法；一个 `dyn` 对象同时具备两个 trait 的能力。目前都没有需求。
- 开放的代价是约束传导、循环检测、菱形继承、`dyn` 子 trait 转超 trait 与虚表布局一整套规则，和“低心智负担”的取舍冲突。
- 将来标准库或基准程序真出现上述两种需求，再走提案开放，届时把这几条规则一并定下来。

**连带影响：**
- 内建蓝图里只有一处超 trait：`pub trait Ord: Eq`（`marker.jni`）。
- `P31-2` 只需实现它的约束传导（`T: Ord` 蕴含 `T: Eq`），不涉及循环、菱形和 `dyn`。
- next/00 的 `TraitDecl` 产生式旁注明：“超 trait 子句只用于内建蓝图；用户代码请用 `+` 组合约束”。
- 台账 `D219` 按这一条返工。
- 用户层面的“少写约束名”需求，另由 trait 约束别名提案承接，见台账 `D221`。不在 P-31 范围内。


### C.4 内建算符函数不设名字（2026-11-19，用户拍板：“好的，按你的建议”）

| # | 事项 | 拍板 | 取代 |
| :-: | :--- | :--- | :--- |
| 19 | 内建算符函数怎样做到“不能按名字调用” | 内建蓝图里带 `@operator` 的函数和 `@builtin(builtin_op, …)` 函数**省略函数名**，写成 `@operator("+") pub fn (self, rhs: i8) -> i8`、`@builtin(builtin_op, op = "index_place", …) pub fn (self, i: isize) -> T`。没有名字，也就无从点号调用。省略函数名只对内建蓝图放行，用户代码写无名函数照旧是语法错误 | #3A 的实现方式（“有名字但不注册为点号方法”）作废，#3A 的结论（内建算符函数不能按名调用）不变；§3.1、§3.3 中 `pub fn add` 一类写法以本条为准 |

**理由：**
- “内建算符方法不能点号调用、用户算符方法可以”这条特例，读规范和写代码时都容易混淆。
- 内建算符函数没有名字以后，规则统一成一句：**有名字的方法都能按名调用**。用户代码中带 `@operator` 的方法有名字，照常可以 `a.add(b)`。
- 算符已经由 `@operator("…")` 或 `op = "…"` 标明，函数名本来就多余。
- 不采用 `fn @add` 这类带符号的名字：`@` 已经用于属性和 `@spin`，再加一种含义会混淆，在 `.jni` 里也容易和上一行的属性连在一起读错。

**连带改动：**
- `library/builtin/*.jni` 中的内建算符函数去掉名字（`scalars.jni` 约 107 处，`string.jni` 1 处，以及 `builtin_op` 函数）。
- 解析器：`FnHeader` 的 `Ident` 只对内建蓝图可省略。next/00 `FnHeader` 旁加注释，或改成限定写法，跑 `grammar-sync`。
- 内建索引按“算符 + 元数”（`builtin_op` 按 `op` 键）登记。同一 `impl` 中的多个无名函数（如一元 `-` 与二元 `-`）按算符与元数判重，不按名字报 `E0317`。
- next/01 §1.2 第 3 条（台账 `D227`）写成：“带 `@operator` 的方法同时是普通方法，可按方法名调用；内建算符函数没有方法名（P-31 #19）。”

---

## 附录 D：v2 修订对账表

- **修订任务**：[`T-20261117-p31-v2-revision`](../../../../handoff/T-20261117-p31-v2-revision.md)（`antigravity`，2026-11-17，基线 `22fc9b6e`）
- **对照评审**：[附录 B](#附录-b独立评审意见)（`claude-acceptance`，`M1`～`M3`、`Minor 1`～`6` 及 `B.4`）

| 评审条目 | 级别 | 评审指出的问题与要求 | `v2` 处置位置与落实情况 |
| :---: | :---: | :--- | :--- |
| **`M1`** | Major | §3.2 覆盖矩阵夹带现行规范无依据的新语义（`Slice<T>` 的 `Default`/`Clone`、`WeakHandle<T>` 的 `Default`/`Clone`、`str`/`literal` 的 `Clone`、`Range<T>` 的一般 `Clone` 等），要求为每个 `impl` 增加精确到行号的“现行依据”列，并将无依据项移入 §9 裁定或删除 | **已落实**：<br>1. §3.2.1 新增“现行规范依据（精确行号）与待裁定项标注”列，逐行核对 [`next/01` §1.2 第 63～88 行](../specs/next/01_traits_and_generics.md#L63-L88)、[`core/01` §1.3 / §2 / §3 / §8](../specs/core/01_types.md) 与 [`next/10`](../specs/next/10_builtins_registry.md) 行号；<br>2. 将全部无现行条文依据或未显式点名的条目从“默认对齐”中剥离，除原有的裁定 `#6`（`SlotPut<T>`）与 `#7`（`heap T` 的 `Clone`，已修正理由中对第 88 行的引述）外，新增 §9 裁定项 **`#9`**（借用视图 `[]T`/`str` 与 `literal` 的 `Default`/`Clone`，推荐 `9A` 不为视图提供 `Clone` 与 `[]T.default()`）、**`#10`**（`Range<T>`/`RangeInclusive<T>` 一般 `T: Clone` vs 仅 `T: TrivialCopy`）、**`#11`**（`Ordering`、`FaultCode` 与 Tier-1 `error` 的 Trait 实现）、**`#12`**（弱柄 `handle T` 的 `Default` 与 `Clone`）；§3.3 示例同步删除未拍板的 `Slice<T>` `Default`/`Clone` 与 `Range<T>` `Clone` 代码行并改为待裁定注释。 |
| **`M2`** | Major | 裁定项 `#1` 的 `1A` 推翻了 `P-14 v5` / `P-17 v9` 已拍板合入的真值源方向却只写“升级”，未列连带改动；`stage` 键未进 §3，`drops` 承载形式未定 | **已落实**：<br>1. 在卷首、§4.1 第 1 款与 §9 裁定项 `#1` 明确标明 **`1A` 是建议推翻 `P-14 v5` 与 `P-17 v9` 的真值源方向**；<br>2. 在 §4.1 逐条列出选 `1A` 的 **5 项连带改动**：① `next/10` 卷首与 §0 四条及表 Schema（`状态`/`实施阶段`/`定义处` 列由 `stage`/`since`/`spec` 派生）改造；② 阶段过滤迁至 `stage` 键；③ `drops` 渲染迁移；④ `next/10` 起止标记外散文继续手维护、`FaultCode` 改为核对 `marker.jni` 与 `next/08` §4；⑤ 更新 [`docs/rules/spec_change_sop.md`](../../../../rules/spec_change_sop.md) §2 第 4 行（并补入 §6 触点 2）；<br>3. 在 §3.1 第 2 款正式定义 `stage = "mvp" \| "vnext"`，并将 `drops` **唯一确定为 `@builtin` 受控键值 `drops = "T" \| "none"`**（不入 `ensures` 契约子句）。 |
| **`M3`** | Major | `builtin_op` 签名 `-> T` 与 `core/01 §2` `UniqueMove` 借用绑定三分流不符，且缺 `INDEX_OUT_OF_BOUNDS` 及 `str` 非字符边界故障声明；要求二选一并说明对 `builtin-check` 的影响 | **已落实（选定方案一 + 收准 §2 措辞）**：<br>1. 在 §3.1 第 2 款规定 `@builtin(builtin_op)` 必填语义键：`index_place` 必填 `elem_mode = "trifurcate"` 与 `fault = "INDEX_OUT_OF_BOUNDS"`；`index_mut_place` 必填 `fault = "INDEX_OUT_OF_BOUNDS"` 与 `drops = "T"`；`slice_range` 必填 `ret_view = "selfIn" \| "selfPlace" \| "static"` 与 `fault = "INDEX_OUT_OF_BOUNDS"`，且字符串族额外必填 `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`，并在 §3.3 `.jni` 注释写明 `-> T` 为受 `elem_mode` 支配的位置投影目标类型；同时删去 §2“一站式查清”的过满表述；<br>2. 在 §4.1 第 2 款写明 `builtin-check`（`E26`）新增的三类完整性校验（必填键与 `View` 互斥校验、`fault` 与 `FaultCode` 枚举跨表核对、泛型容器可变方法 `drops` 完备性校验）。 |
| **`Minor 1`** | Minor | `core/01` 第 163 行引文范围比原文宽；裁定项 `#5` 缺选项 `5C`（按字节下标 `s[i] -> u8`）；`5A` 要求的 `impact_scan` 未跑 | **已落实**：<br>1. §1.2 原文逐字引述 [`core/01` 第 163 行](../specs/core/01_types.md#L163)：“不提供‘ASCII 时 $O(1)$、否则静默 $O(N)$’的字符下标方法”，并指出 `jrt.ts:3109` 实际做了 $O(N)$ 码点展开及 `t10` 报 `E0345`；<br>2. §9 裁定项 `#5` 补齐选项 **`5C`（$O(1)$ 按 UTF-8 字节下标返回 `u8`）**；<br>3. 在导出临时副本上对全仓 **`2,862`** 个 `.jn`/`.jni` 实测 `impact_scan`（默认与 `--allow-vnext`）：`spec_corpus/`、`library/`、`benchmarks/` 差异均为 **`0`**（仅本案探针 `t10`、`t10b` 2 个文件变化），数据写入 §1.2、§9 `#5` 与附录 A。 |
| **`Minor 2`** | Minor | §1.3 将预解析与不存在的基线对比；要求在裁定项 `#2` 补选项 `2C`（启动时解析），结合 `E38` 耗时守卫实测取舍 | **已落实**：<br>1. 重写 §1.3 与 §2 C 维度，指明现行 `jenny check` 并不解析 `.jni`，客观列出 `2A` 生成文件体积实测（当前 `183,057 B`，补全后预计约 `270`～`310 KB` 及蓝图改动 diff）与 `2C` 启动解析耗时实测（子进程冷解析 `N = 11` 中位数 `27.26 ms`、评审线 `57.46 ms`，同进程热态 `4.60 ms`）；<br>2. 实测本机 `E38`（`check_perf_guard.ts`：`opt16 = 0.44s/3s`、`add500 = 0.70s/2s`、`meth400 = 1.48s/5s`），在 §9 裁定项 `#2` 补入选项 **`2C`** 供用户权衡。 |
| **`Minor 3`** | Minor | §5 宣称全部实测，但第 6、7、18、24 行无探针 | **已落实**：在 `docs/tests/2026-11-17_p31_builtin_probes/cases/` 新增 8 个探针（`t23a`、`t23b`、`t24a`、`t24b`、`t25a`、`t25b`、`t25c`、`t26`，总计 **31 个**），更新 `run_probes.mjs` 与 `results_current.txt`（基线 `22fc9b6e`），§5 全 24 行均有对应实测探针；顺带将第 7 行无法解析的 `(i64?).default()` 修正为合法语法 `mk_default<i64?>()`。 |
| **`Minor 4`** | Minor | `shl<S: Int>` 为带类型参数的 `@operator` 方法，`next/01` §1.2 第 3 条未规定算符方法能否带类型参数 | **已落实**：在 §3.1 第 4 款说明现行 `next/01` §1.2 第 90～96 行规则边界，并新增 §9 裁定项 **`#13`**（推荐 `13A` 仅限 `<builtin>` 使用，用户层写泛型 `@operator` 报 `E0112`；备选 `13B` 用户层同步放开）。 |
| **`Minor 5`** | Minor | 有了 `Ord: Eq` 之后，`impl<T: Eq + Ord> Ord` 写 `T: Ord` 即可，全表统一 | **已落实**：§3.1 第 1 款明确约定，§3.2.1（`Slice<T>`、`Array<T, const N: isize>`）与 §3.3 代码范例已全部统一为 `T: Ord`。 |
| **`Minor 6`** | Minor | 缺 `gc T`、`arena` 族、`shared(mode) T` 等 `vnext` 行；需对齐 `P-07` 附录 B.6 指针 `==` 总则，说明 `next/01` 中 `gc T` 禁自动 `Eq` 的冲突，并在 §7 注明顺序 | **已落实**：新增 **§3.2.2 `vnext` 待解锁引用/存储构造器衔接表**，按 `P-07` 附录 B.6 列出无品牌 `arena` 族（`Eq`）、带品牌 `arena` 族（`Eq + Hash`）、`gc T`（`Eq + Hash + Clone`）、`gc(weak) T`、`shared(mode) T`、`raw T`；指明 [`next/01` §1.2 第 79 行](../specs/next/01_traits_and_generics.md#L79)（评审记作第 77 行）仍禁 `gc T` `Eq` 的冲突在 `P-28` 落卷与 `S2.4` 解锁时消解，并在 §7 第 4 款明确写明等 `P-28` 与 `P-07 §3.3` 合入后再随各切片补入。 |
| **`B.4`** | 裁定意见 | 裁定 `#8` 已登记台账 **`D169`**（验收线同意 `8A`，本单不修 `D169`）；其余裁定项补齐选项与依据 | **已落实**：卷首、§0、§1.2、§5、§7、§9 `#8` 全部关联台账 `D169` 并注明验收线同意 `8A` 且本单不直接改编译器；`#1`～`#8` 保持原编号，`#9`～`#13` 补齐全部新语义裁定项。 |

---

## 附录 E：`v2` 复审（`claude-acceptance`，2026-11-17）

- **复审基线：** 分支 `P31-v2` 的 `d5c1a27b`。
- **结论：复审通过，可交用户拍板。** 附录 B 的 M1～M3 与 Minor 1～6 都已按要求落实，附录 D 对账表与正文一致，附录 B 正文未改动。
  - 新发现 2 处“把现行实现写成澄清”的条目，实际是规范与实现之间的矛盾。按铁律 1，二者都须由用户裁定，所以本附录补列为**裁定项 #14、#15**，与 §9 的 13 项一起拍板，不再退回修订。
  - 另登记 `jrt` 偏差 1 项（`D170`），它影响 #5 选项 5C 与 #15。

### E.1 复测与核对

- **探针：** 在导出副本上重跑 `run_probes.mjs`，31 个探针的诊断码与 `jrt` 结果与 `results_current.txt` 逐行一致。
  - 只有耗时不同：本线冷解析中位数 53.12 ms、热态 5.29 ms，起草方为 27.26 ms / 4.60 ms，属于机器差异。
  - §1.3 对 `2C` 的外推“补全后约 40～85 ms”在本线机器上大约要乘以 2。建议裁定项 #2 按“各机器在 25～110 ms 之间”理解。
- **行号核对：** 以下引文与行号逐一核对无误：
  - next/01 第 65、79、80、87、88、90 行；
  - core/01 第 58、126、152、163、277 行；
  - next/10 第 46～48、51、58、59、61、62、214、215 行；
  - next/05 第 75、86 行（弱柄内建 `null`，`handle? T` 报 `E0301`，支持 #12 的前提）；
  - `jrt.ts` 第 2258 行（`checkStrSliceBoundary`）与第 3109 行（`s[i]` 展开码点）。
- **评审线自己的引文错误：**
  - 附录 B.3 第 6 条的“next/01 第 77 行”应为第 79 行；
  - 附录 B.2 M1 的“第 86～87 行”应为第 87～88 行。

  起草方已按正确行号处理，以本附录为准。
- **裁定状态：** 13 个裁定项都写着“未拍板”，没有虚构裁定。§3.2.2 引用“2026-11-17 用户已裁定 P-07 附录 B.6”，属实。

### E.2 补列裁定项

**#14　无符号整数一元负号**（§3.2.1 `u8`～`u64` 行、触点 3“澄清 core/01 §1.3 第 58 行措辞”）

- **矛盾：** core/01 第 58 行写“整数 `+` `-` `*` 与一元 `-` 的结果超出类型范围（有符号与无符号相同）为可恢复级故障 `INTEGER_OVERFLOW`”。按这句话，`-u` 合法：`u == 0` 时结果为 0，否则故障。检查器却对 `-u` 报 `E0339`（`t18`）。提案把这件事写成“改措辞对齐检查器”，实际是在规范与实现之间二选一。
- **选项：**
  - **14A：** 无符号类型没有一元 `-`，改 core/01 第 58 行，维持 `E0339`；
  - **14B：** 按第 58 行，允许 `-u`，非零时报 `INTEGER_OVERFLOW`，检查器和蓝图都补上。
- **验收线倾向 14A：** 对无符号数取负几乎都是写错了；报静态错误比留一个运行期故障更早发现问题。
- **台账：** 登记 `D171`。

**#15　`s[i..j]` 落在非码点边界时报什么故障**（§3.1 第 2 款 `utf8_boundary_fault`、触点 3）

- **规范没写：** core/01 第 152 行只规定 `slice` / `sub_string` 报 `StrError.InvalidUtf8Boundary`，把 `s[i..j]` 列入“须在码点边界”，却没写它违例时报什么。第 126 行的 `INDEX_OUT_OF_BOUNDS` 讲的是 `0 <= i <= j <= len`。提案依据 `jrt.ts:2258` 选了 `INDEX_OUT_OF_BOUNDS`。
- **选项：**
  - **15A：** `INDEX_OUT_OF_BOUNDS`（沿用 `jrt` 现状）；
  - **15B：** 新增或复用一个专门的 UTF-8 边界故障名，与 `StrError.InvalidUtf8Boundary` 对应。
- **验收线倾向 15A：** 下标运算符没有错误返回值，只能报故障；故障名不必新增。拍板后在 core/01 第 152 行写明。
- **限制：** `jrt` 目前的边界检查本身不按字节判断（`D170`）。无论选哪项，都要等 `D170` 修好后才能实测。

### E.3 新登记的 `jrt` 偏差 `D170`（影响 #5 选项 5C 与 #15）

本线实测（`"éa"` 的 UTF-8 编码为 3 字节）：

- `s.len()` 在 `jrt` 中返回 2。规范 core/01 第 157、185 行规定 `len()` 返回 `byte_len`，应为 3。`jrt.ts:2142` 的注释写的是“Unicode 标量数”。
- `s[0..1]` 在 `jrt` 中通过，结果为 `"é"`。按规范，字节偏移 1 落在 `é` 的编码中间，应当报故障。`checkStrSliceBoundary` 只检查 UTF-16 代理对，偏移按 UTF-16 码元计算。

`jrt` 是抽象机的裁判，以上两点与规范不一致。

**对本案的影响：**
- **5C**（`s[i] -> u8` 按字节下标）和 **#15** 都以字节偏移为前提，须先修 `D170`；
- 现有探针都是 ASCII 串，不受影响。

### E.4 对裁定项的意见（供用户参考）

| # | 验收线意见 |
| :-: | :--- |
| 1 | 倾向 **1A**。条件 `impl` 和带泛型的签名写成 `.jni` 代码，比写在 next/10 的宽表里更易读、更易校验；连带的 5 项改动已列全。这是推翻 P-14 / P-17 的方向，请用户明确确认。 |
| 2 | 2A 与 2C 都可行，差别在“仓库常驻约 300 KB 生成文件、改蓝图产生大段 diff”与“每次启动多 25～110 ms”。倾向 **2C**：E38 的余量足够，且少一个生成物的漂移来源。 |
| 3、4、6、8、11、13 | 同意推荐项。 |
| 5 | 同意 **5A**。全仓 `impact_scan` 实测受影响数为 0。5C 依赖 `D170`。 |
| 7 | 同意 **7A**。 |
| 9 | 同意 **9A**：视图不提供 `Clone`，`[]T` 不提供 `Default`。 |
| 10 | 同意 **10A**。 |
| 12 | 同意 **12A**：弱柄自带 `null`，与 `T?` 的 `Default` 同构。 |
| 14 | 倾向 **14A**。 |
| 15 | 倾向 **15A**，落地前须修 `D170`。 |

