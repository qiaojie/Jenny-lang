# `P-33`：内建存储约束标记特征 `Owned` 与 `Boxable`（泛型定义处全量检查方案）

> **状态**：`v1` 初稿（2026-11-22 起草，待独立评审与用户拍板；拍板前不改现行规范、编译器、内建蓝图与语料）
> **提案编号**：`P-33`（A 级语言变更，按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 走完整流程）
> **作者**：`agy-code`（2026-11-22 `/grill-me` 批前对齐后起草）
> **实测基线**：`develop` = `16ab9c22`；14 个现状探针与实测输出存档于 [`docs/tests/2026-11-22_p33_owned_boxable_probes/`](../../../tests/2026-11-22_p33_owned_boxable_probes/results.txt)
> **取代/关闭台账**：取代原隐式派生方案并一次性关闭 [`docs/ledger/compiler.md`](../../../ledger/compiler.md) 中的 **`D125`、`D127`、`D128`**，同时封堵本次探针实测暴露的泛型 `Box<str>` / `Bag<str>` / `H<str>` 视图逃逸 UAF 漏洞（`p07`、`p08`、`p13`、`p14`）
> **关联规范**：[`next/00 §1.7.1`](../next/00_syntax_and_control_flow.md)、[`next/01 §1.1 / §3.1 / §4.1`](../next/01_traits_and_generics.md)、[`core/01 §8`](../core/01_types.md)、[`core/03 §1.3`](../core/03_views_and_origin.md)、[`core/04 §5.1`](../core/04_errors_and_effects.md)、[`library/builtin/{marker,vec,slots,domains}.jni`](../../../../library/builtin/marker.jni)、[`next/08`](../next/08_diagnostics_registry.md)、[`next/10`](../next/10_builtins_registry.md)

---

## 1. 动机与现状实测（基准 `16ab9c22`）

### 1.1 现状暴露的三重结构问题

在 Wave 0 批前对齐 `D125` + `D127` + `D128` 时，对 `develop`（`16ab9c22`）实跑 14 个探针（见 [`results.txt`](../../../tests/2026-11-22_p33_owned_boxable_probes/results.txt)），暴露出三个紧耦合的结构缺陷：

1. **真实 L0 内存安全漏洞（`check` 零诊断放行、`jrt` 触发 `[UAF]`）**：
   - `struct Box<T> { v: heap T }`、`struct Bag<T> { items: Vec<T> }`、`struct H<T> { h: handle(own) T }` 在定义处均零诊断通过；
   - 以视图类型 `str` 实例化得到 `Box<str>`（`p07`）、`Bag<str>`（`p08`）、`H<str>`（`p13`）时，**`jenny check` 全部零诊断通过**；
   - **`p14_box_str_uaf.jn`** 通过 `Box<str>` 将局部 `String` 的 `s.as_str()` 装入 `heap str` 返回出作用域，`jenny check` 退出码 `0`（零诊断），而 `jenny run` 在 `jrt` 中实测触发真实内存违例：
     ```text
     ✗ uaf：violation  [UAF] 字符串缓冲（分配于 p14_box_str_uaf.jn:3:19）已释放 @p14_box_str_uaf.jn:9:10
     ```
   - 同样，函数体内 `fn f<T>(own x: T) -> i64 { val h: heap T = new heap own x; return 0 }` 以 `heap U` 实例化调用（`p02_boxed_body_leak.jn`）时，`jenny check` 退出码 `0`（零诊断），直接漏报 `heap heap U`。
2. **合法泛型代码与规范原例在定义处被一刀切误拒**：
   - 规范原例 `fn boxed<T>(own x: T) -> heap T { return new heap own x }`（`p01_boxed_def.jn`）与最普通的容器函数 `fn mk<T>() -> Vec<T> { return Vec.new() }`（`p03_vec_generic_def.jn`）均在定义处被 `ownership_checker.ts:2557, 2567` 报 `E0203` 拒绝；
   - 即使写上已排除视图的约束 `fn mk<T: Send>() -> Vec<T>`（`p04_vec_with_send.jn`），当前检查器依然报 `E0203` 拒绝。
3. **原“隐式派生约束（`D125`）+ 实例化点复查函数体（`D127`）”路线破坏 `.jni` 蓝图独立性**：
   - 现行 `next/00 §1.7.1 第 3–5 条` 试图不改泛型签名、改为由编译器从函数体隐式派生约束事实写进 `.jnsum` 并在实例化点钻进函数体复查；
   - 实查 `compiler/src/` 发现全仓尚无 `.jnsum` 磁盘序列化实现；更根本的是，在 Jenny 核心的**“先写 `.jni` 蓝图、再并行实现 `.jn`”**工作流中，调用方若只看 `.jni` 签名（如 `pub fn save<T>(own x: T) -> i64`），既看不出实现体是否偷偷用了 `new heap own x`，也无法在纯 `.jni` 阶段拦截非法实参；后期修改 `.jn` 私有实现（从栈改为 `new heap`）甚至会悄无声息地击穿下游调用方；
   - 同时 `S2.3 Arena`（`ArenaStorable`）与 `S2.4 GC` 即将上线，若继续沿用“部分约束走显式 Trait Bound、部分约束走隐藏派生事实 + 体内二次扫描”的双轨制，编译器复杂度与心智割裂将成倍放大。

### 1.2 根因

**根本原因只有一条**：现行 `library/builtin/marker.jni` 仅登记了 `TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync` 五个自动标记特征，**缺少表达“非视图（可存进容器/长期存储）”和“可直接装入引用构造器（非视图 ∧ 非引用构造器 ∧ 非 `T?`）”的内建自动标记特征**，导致泛型签名写不出契约，被迫退回隐式派生。

---

## 2. A/B/C 三角取舍与方案对比（[`AGENTS.md`](../../../../AGENTS.md) §4）

2026-11-22 `/grill-me` 对比了三条路线，用户拍板采纳**方案 α（全显式 `Owned` + `Boxable: Owned`）**：

| 维度 | **方案 α（本提案）：全显式 `Owned` + `Boxable: Owned`** | 方案 β：泛型默认非视图（`?Owned`）+ 显式 `Boxable` | 现行规范：隐式派生 `D125` + 体内复查 `D127` |
| :--- | :--- | :--- | :--- |
| **A：心智负担与直觉性** | **零黑盒默认、零反向语法**：裸 `<T>` 就是任意类型（包括 `str`/`[]T`），需入容器写 `<T: Owned>`、需入引用构造器写 `<T: Boxable>`；漏写时在定义处立报 `E0515` 并给出确切改写建议，AI 一眼读懂 | 日常 `Vec<T>` 少写 `: Owned`，但引入类 Rust `?Sized` 的反向语法（`?Owned`），违背 Jenny“显式优先、不做黑盒默认”取向 | 签名零标注，但契约藏在 `.jn` 函数体和 `.jnsum` 里，AI 只看 `.jni` 看不出限制，易在多跳调用后才炸 |
| **B：形式化安全与 `.jni` 独立性** | **定义处 100% 静态闭环**：纯 `.jni` 蓝图无需 `.jn` 或 `.jnsum` 即可 100% 独立验真；彻底守住 `next/01 §3`“泛型函数在定义处完成全部类型检查”原则；天然封堵 `p14_box_str_uaf` 类跨泛型视图逃逸与嵌套引用构造器漏洞 | 同方案 α | 必须依赖 `.jn` 实现体或 `.jnsum` 元数据与全调用图不动点，纯 `.jni` 蓝图无法独立保证健全性 |
| **C：编译器与后续存储域成本** | **极低且统一**：直接复用 `P-31` 内建 `.jni` 真值源 + `P-32` `bound_alias.ts` 唯一超 trait 闭包 + 既有 `E0515`；**彻底取消 `D125` 不动点与 `D127` 体内二次扫描**；未来 `S2.3 ArenaStorable` 无缝并入同一套自动标记特征体系 | 需在文法/解析器/约束系统新增 `?Trait` 否定/放宽语义 | 需新建体内类型收集、调用图不动点、`.jnsum` 派生契约与实例化链报错 |

**全仓存量代码影响实测（`16ab9c22`）**：
全仓扫描 `library/std/`、`benchmarks/seed_10/` 与 `compiler/tests/spec_corpus/`（近 2,000 个 `.jn`/`.jni` 文件），在泛型声明内把裸形参 `T` 放入 `Vec`/`SlotBuf`/`SlotPut` 或引用构造器的文件**仅 5 个**（`library/std/` **0 个**、`benchmarks/seed_10/` **0 个**、`spec_corpus` 仅 `E0305-{N1,N2,P1,P2}` 与 `E0517-N4` 共 **5 个**）。历史迁移成本近乎为零。

---

## 3. 核心语义、结构归纳表与 L0 纸面推演

### 3.1 两个内建自动标记特征（`library/builtin/marker.jni`）

在 `library/builtin/marker.jni` 新增两个**编译器自动结构归纳、用户禁止手写 `impl`（`E0513_ORPHAN_IMPL`）且禁止擦除为 `dyn` 特征对象**的内建标记特征（沿用 `P-31` #18：超 trait 仅限内建蓝图）：

```jenny_decl
@builtin(marker_trait, auto_derive = "true")
pub trait Owned {}

@builtin(marker_trait, auto_derive = "true")
pub trait Boxable: Owned {}
```

- **`Owned`**：表示类型值**不是视图**（`¬IsView(T)`），可安全存入容器（`Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` 及后续 `HashMap<K, V>`）和比局部栈帧更长寿的拥有型存储。
- **`Boxable: Owned`**：表示类型值**可直接作为引用构造器的内层载荷**（`¬IsView(T) ∧ ¬IsRefCtor(T) ∧ ¬IsNullable(T)`），自动蕴含 `Owned`（经 [`verify/bound_alias.ts`](../../../../compiler/src/verify/bound_alias.ts) 的 `BASE_BUILTIN_INDEX.traitSupertraits` 唯一入口自动展开，无需写成 `T: Owned + Boxable`）。

### 3.2 全类型构造结构归纳表（单一语义真值）

下表覆盖 Jenny 全部类型构造，与 `predicates.ts` 的 `IsView` 判定保持严格等价：

| 类型构造 $\tau$ | 满足 `Owned`（$\lnot\text{IsView}(\tau)$）？ | 满足 `Boxable`（$\lnot\text{IsView}(\tau) \land \lnot\text{IsRefCtor}(\tau) \land \lnot\text{IsNullable}(\tau)$）？ | 理由 / 依据 |
| :--- | :---: | :---: | :--- |
| 标量（`i8..u64`、`isize`/`usize`、`f32`/`f64`、`bool`、`char`） | ✅ | ✅ | 拥有值、非引用构造器、非可空 |
| `String`、`literal` | ✅ | ✅ | `String` 为共享拥有值；`literal` 指向永生静态池（`IsView(literal) = false`，`core/01 §3.1`） |
| `str`、`[]T`（切片视图） | ❌ | ❌ | 借用视图（`IsView = true`） |
| `[N]T`（定长数组） | 仅当 `T: Owned` | 仅当 `T: Owned` | 数组值本身不是引用构造器也不是可空；含视图元素的 `[N]str` 整体为视图（`IsView([N]T) = IsView(T)`） |
| `(T0, T1, ...)`（元组） | 仅当全分量 `Ti: Owned` | 仅当全分量 `Ti: Owned` | 积类型视图性由分量或归纳；非引用构造器、非可空 |
| `Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` | ✅（构造前提已要求 `T: Owned`） | ✅ | 容器本身为值类型（`next/00 §1.7.1` 矩阵“容器”列全 ✅） |
| 具名 `struct S` / `enum E` | 仅当全部字段/载荷类型满足 `Owned` | 仅当全部字段/载荷类型满足 `Owned` | 含视图字段的 `struct` 整体 `IsView = true`；具名 `struct Slot { v: i64? }` 或 `struct Cell { inner: heap T }` **满足 `Boxable`**（这正是 `next/00 §1.7.1` 推荐的具名包装逃生舱，`E0305-P2`） |
| 具名 `error E`、`AnyError` | ✅ | ✅ | 错误载荷禁止视图（`E0203`/`E0217`），本身非引用构造器、非可空 |
| `T?`（可空包装，含 `heap? U` / `handle(own)? U` / `[]? U`） | 仅当 `T: Owned`（如 `i64?` ✅、`str?` ❌） | ❌ | 顶层为可空包装（`next/00 §1.7.1` 第 1 条：引用构造器直接内层禁 `T?`）；注意 `Vec<i64?>` 合法（满足 `Owned`），`heap (i64?)` 非法（不满足 `Boxable`） |
| 引用构造器：`heap U`、`gc U`、`gc(weak) U`、`handle(own) U`、`handle U`、`borrow U`、`borrow(mut) U`、`arena U`、`arena('a) U`、`shared(m) U`、`raw U` | ✅（`borrow`/`borrow(mut)` 属 `TreeOnly` 非视图；其内层已排除视图） | ❌ | 顶层为引用构造器（`next/00 §1.7.1` 第 1 条：引用构造器不得直接嵌套）；注：`Vec<heap U>`、`Vec<handle U>` 合法（满足 `Owned`），`Vec<borrow U>` 由 `TreeOnly` 规则单独拦截（`E0335`，与 `Owned` 正交） |
| 栈闭包 `fn(...) -> ...`、栈特征对象 `dyn Trait` | ❌ | ❌ | 借用视图（`IsView = true`） |
| 拥有擦除载体 `heap fn(...)`、`heap dyn Trait`、`gc fn(...)`、`gc dyn Trait` | ✅ | ❌ | 顶层为引用构造器 `heap`/`gc`（`IsView = false`，可入 `Vec<heap dyn Tr>`，但不可直接再包 `heap (heap dyn Tr)`） |
| 冷 `Fiber<T ! E>` | ❌（保守：有借用实参时为视图，`next/01 §4.3` 策略 V） | ❌ | 保守非 `Owned`（且 `TreeOnly` 禁入非树宿主 `E0335`） |
| 泛型形参 `T`（无相关约束） | ❌（保守：可能是视图） | ❌ | 定义处不假设 `Owned` 或 `Boxable` |
| 泛型形参 `T`（约束闭包含 `Owned` / `Boxable` / `Send` / `Sync` / `SharedValue` / `TrivialCopy`） | ✅（见 §3.3 蕴含关系） | 仅当约束闭包含 `Boxable` | 见下节 Q1 蕴含规则 |
| 类型集约束形参 `<T: A \| B>` | 仅当候选集全员 $\tau_i$ 满足 `Owned` | 仅当候选集全员 $\tau_i$ 满足 `Boxable` | 与 `P-17` / `D189` / `D209` 逐候选判定完全同构（例如 `<T: Int>` 全员标量，自动同时满足 `Owned` 与 `Boxable`，故 `fn g3<T: Int>(c: Vec<T>)` 零改动通过！） |
| 关联类型投影 `T.Item` | 仅当 trait 中 `type Item: Owned`（或具体实参归一后满足） | 仅当 trait 中 `type Item: Boxable`（或具体实参归一后满足） | 复用 `D222` 关联类型约束检查 |
| 类型别名 `type A = ...` | 展开后按目标类型判定 | 展开后按目标类型判定 | 与现行别名透明展开完全一致 |

### 3.3 内建标记特征间的蕴含关系（对接 `bound_alias.ts`）

现行规范中，视图与四大特征正交（`core/02 §1`、`next/02 §5.1`）：任何视图类型都**既不是** `TrivialCopy`、`SharedValue`，也**不是** `Send`、`Sync`。因此：

- **`Boxable: Owned`**（必须，无异议）；
- **`Send`、`Sync`、`SharedValue`、`TrivialCopy`** 均已从定义上排除了视图，因此在语义上天然蕴含 `Owned`（但不蕴含 `Boxable`，因为 `heap i64` 满足 `Send`、`i64?` 满足 `TrivialCopy + Send`、`String?` 满足 `Send`，均不可直接再套 `heap`）。
- **落地方式（见 §8 Q1）**：推荐直接在 `library/builtin/marker.jni` 中为 `Boxable`、`Send`、`Sync`、`SharedValue`、`TrivialCopy` 声明 `: Owned`（经 `bound_alias.ts` 的 `getBuiltinSupertraits` 唯一入口自动闭合，无需在下游多处手写 `if (bs.has("Send") || ...)`，顺手解决 `p04_vec_with_send.jn` 的误拒！）。

### 3.4 规则落点与诊断码统一（核心简化）

1. **内建容器直接以蓝图约束表达（替代硬编码特判）**：
   - `library/builtin/vec.jni`：`pub struct Vec<T: Owned>`、`impl<T: Owned> Vec<T>`；
   - `library/builtin/slots.jni`：`pub enum SlotPut<T: Owned>`、`pub struct SlotBuf<T: Owned>`、`impl<T: Owned> SlotBuf<T>`；
   - 后续标准库容器（如 `v0.3` `HashMap<K: Owned + Eq + Hash, V: Owned>`）一律沿用同一写法。
2. **引用构造器对泛型形参内层检查 `Boxable`**：
   - `library/builtin/domains.jni`：`struct OwnedHandle<T: Boxable>`、`struct WeakHandle<T: Boxable>`、`struct BorrowGuard<T: Boxable>`、`struct BorrowMutGuard<T: Boxable>`（以及 `S2.3`/`S2.4` 的 `Arena` / `Gc`）；
   - `decl_check/bounds.ts` 的 `walkTypes`（所有 `RefType` 节点，覆盖 `heap`/`heap?`/`handle(own)`/`handle(own)?`/`handle`/`borrow`/`borrow(mut)` 及未来放开的 `gc`/`arena`）：
     - **具体类型内层**（非泛型形参）：完全维持现行规则与诊断码不变——直接嵌套引用构造器或直接内层 `T?` 报 **`E0304`**；内层为具体视图（如 `heap str`、`handle(own) []u8`）报 **`E0203`**；
     - **泛型形参内层**（如 `heap T`、`new heap own x`（`x: T`）、`handle(own) T`、`borrow T`）：在**泛型定义处**检查 `satisfiesTrait(dc, T, "Boxable", ...)`——满足则直接放行（`ownership_checker.ts:2567` 对已具 `Owned`/`Boxable` 约束的泛型形参不再误报 `E0203`），不满足则在**定义处直接报 `E0515_TRAIT_BOUND_UNSATISFIED`**，消息点名缺失 `Boxable` 约束并给出改写（例如“给形参 `T` 加上 `Boxable` 约束：`<T: Boxable>`”）；
     - **特例说明 `shared(mode) T`**：按 `next/00 §1.7.1`，`shared(mode) T?` 是合法的锁保护可空槽位（允许 `T?`，但仍禁视图与另一引用构造器）；`shared` 当前在 `E0109` 门禁内，随 `v0.4` 放开时按 `Send`/`Sync` + 非引用构造器单列（见 §8 Q3）。
3. **诊断码口径统一（用户 2026-11-22 确认）**：
   - **泛型约束缺失（定义处）与实参不满足 `Owned` / `Boxable`（实例化点）**：统一报 **`E0515_TRAIT_BOUND_UNSATISFIED`**，诊断消息针对内建标记特征定制人话原因（区分“视图类型 `str` 不满足 `Owned`（视图不得存入容器）”、“引用构造器 `heap U` 不满足 `Boxable`（引用构造器不得直接嵌套）”、“可空类型 `U?` 不满足 `Boxable`（可空值请经具名 struct 包装）”）；
   - **具体类型直接写出非法容器/引用**：`Vec<str>`（实参 `str` 不满足 `Vec<T: Owned>`）——需明确是报 `E0515` 还是保留 `E0203`（见 §8 Q2，推荐：具体 `Vec<str>` / `SlotBuf<str>` 仍保留 `E0203` 兼容既有语料，或统一改为 `E0515` 同批迁移语料）；
   - **`E0305_NESTED_REF_CTOR_IN_INSTANTIATION` 定位收窄**：保留不退役，专职**不带约束的泛型类型别名展开**（`type Opt<T> = T?` 配 `Opt<borrow S>` → `borrow? S`；`type HB<T> = heap T` 配 `HB<S?>` → `heap S?`；以及泛型别名代入视图 `HB<str>`，见 §8 Q4）；
   - **废除 `D125` 隐式派生与 `D127` 函数体二次复查**：`next/00 §1.7.1 第 3–5 条`、`next/01 §3.1 第 4 条`、`core/04 §5.1` 删去“隐式派生约束事实进 `.jnsum`/`--ai-json`”与“实例化后复查函数体”两条规则，改为引用 `Owned` / `Boxable` 定义处全检。

### 3.5 L0 纸面推演（健全性证明）

需证目标：**不存在任何通过 `jenny check` 的程序，能够经泛型结构体、泛型函数、泛型 `impl`、泛型类型别名或跨模块纯 `.jni` 蓝图，在运行期构造出 `heap <view>`、`handle <view>`、`Vec<view>`、`heap heap U`、`heap U?` 或 `borrow? U`。**

按所有可能引入泛型实例化的路径穷举：

1. **路径 1：泛型结构体/枚举字段（如 `struct Box<T: ...> { v: heap T }`、`struct Bag<T: ...> { items: Vec<T> }`）**
   - 定义处 `walkTypes` 检查字段 `heap T` 要求 `T: Boxable`，字段 `Vec<T>` 要求 `T: Owned`；缺约束即在定义处拒（`E0515`）；
   - 实例化点（任意模块，哪怕仅有 `.jni` 蓝图）构造或引用 `Box<A>` / `Bag<A>` 时，`checkGenericTypeArgs` 校验实参 `A` 满足 `Boxable` / `Owned`；
   - 由 §3.2 归纳表，任何视图、引用构造器、`U?` 均不满足 `Boxable`，任何视图均不满足 `Owned`；代入后不可能产生非法组合。**直接关闭 `p07`、`p08`、`p13`、`p14_box_str_uaf`。**
2. **路径 2：泛型函数/方法/trait 默认体（含体内局部绑定与 `new` 表达式，如 `p02_boxed_body_leak`）**
   - 定义处检查函数签名与函数体内全部类型位置（`val h: heap T = new heap own x`、`Vec<T>.new()`、`new handle own x`），要求 `T: Boxable` 或 `T: Owned`；缺约束即在定义处拒（`E0515`）；
   - 调用方（含跨模块纯 `.jni` 蓝图调用与多跳泛型转发 `f<T> → g<T> → boxed<T>`）在每一跳调用点均按被调签名检查实参满足 `Boxable` / `Owned`；
   - 因此调用图上的传递约束由显式签名逐跳传递闭合，无需隐式不动点，也不可能经纯 `.jni` 漏检。**直接关闭 `p02`、`D125`、`D127`、`D128`。**
3. **路径 3：泛型 `impl` 与关联类型投影（如 `impl<T: Boxable> MyTrait for Box<T>`、`A.Out`）**
   - `impl` 目标与方法体同样在定义处校验 `Boxable`/`Owned`；
   - 关联类型投影 `A.Out` 出现在 `heap A.Out` 时，要求 trait 声明 `type Out: Boxable`（否则定义处报 `E0515`）；实现方写 `impl Tk for S { type Out = heap U }` 时由 `D222` 关联类型约束检查立即报 `E0515`（`heap U` 不满足 `Boxable`）。**直接关闭 `a8_assoc.jn` 绕过路径。**
4. **路径 4：泛型类型别名（无约束位，如 `type Opt<T> = T?`、`type HB<T> = heap T`）**
   - 别名体仅做局部替换、不承载函数体或外部不透明实现；展开点由 `walkTypes` 复查组合矩阵与视图规则（`E0305` / `E0203`），覆盖 `Opt<borrow S>`、`HB<S?>`、`HB<heap U>`、`HB<str>`。
5. **路径 5：`fn` 泛型函数名作值（`next/01 §3.4`）**
   - 作值点按期望 `fn` 类型绑定类型实参后照常校验约束（`E0515`），不会绕过 `Owned`/`Boxable`。
6. **结论**：五条路径全部封闭，**0 🔴**；`A4`（视图溯源）、`A6`（视图寿命）、`A12`（边界守恒）在泛型实例化与跨模块纯 `.jni` 边界下严格成立。

---

## 4. 正反例表（现状实测 vs 落地后期望）

现状均实测于 `develop`（`16ab9c22`），探针与完整输出见 [`docs/tests/2026-11-22_p33_owned_boxable_probes/`](../../../tests/2026-11-22_p33_owned_boxable_probes/results.txt)。

| # | 探针 / 场景 | 代码摘要 | 现状（`16ab9c22` 实测） | 落地后期望（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `p01_boxed_def` | `fn boxed<T>(own x: T) -> heap T { return new heap own x }` | ❌ 检查器误报 `E0203`（规范原例被拒） | 定义处缺 `Boxable` 报 `E0515`（提示补 `<T: Boxable>`）；改写 `fn boxed<T: Boxable>` 后零诊断通过，且 `boxed(42)` 在 `jrt` 真执行通过 |
| 2 | `p02_boxed_body_leak` | `fn f<T>(own x: T) -> i64 { val h: heap T = new heap own x; return 0 }; f(own u)`（`u: heap U`） | 🔴 检查器 **0 诊断放行**（漏报 `heap heap U`） | 定义处缺 `Boxable` 报 `E0515`；补 `<T: Boxable>` 后调用 `f(own u)` 在调用点报 `E0515`（`heap U` 不满足 `Boxable`） |
| 3 | `p03_vec_generic_def` | `fn mk<T>() -> Vec<T> { return Vec.new() }` | ❌ 检查器报 `E0203`（即使加任何现有约束也写不出） | 定义处缺 `Owned` 报 `E0515`；改写 `fn mk<T: Owned>() -> Vec<T>` 后零诊断通过，且 `mk<i64>()` / `mk<heap U>()` / `mk<i64?>()` 全通并在 `jrt` 真执行 |
| 4 | `p04_vec_with_send` | `fn mk<T: Send>() -> Vec<T> { return Vec.new() }` | ❌ 检查器仍误报 `E0203` | 若采纳 Q1 推荐（`Send: Owned`），零诊断通过 |
| 5 | `p05` / `p13` | `struct H<T> { h: handle(own) T }; fn f(x: H<str>) {}` | 🔴 检查器 **0 诊断放行**（漏报 `handle(own) str`） | 定义处缺 `Boxable` 报 `E0515`；补 `<T: Boxable>` 后 `H<str>` / `H<heap U>` / `H<i64?>` 均报 `E0515` |
| 6 | `p06_struct_box_heap` | `struct Box<T> { v: heap T }; fn f(b: Box<heap U>) {}` | 报 `E0305` | 改为 `struct Box<T: Boxable>` 后，`Box<heap U>` / `Box<U?>` 报 `E0515`；`Box<Slot>`（具名包装 `i64?`）零诊断通过 |
| 7 | `p07_struct_box_view` | `struct Box<T> { v: heap T }; fn f(b: Box<str>) {}` | 🔴 检查器 **0 诊断放行**（健全性漏洞） | 定义处缺 `Boxable` 报 `E0515`；补 `<T: Boxable>` 后 `Box<str>` 报 `E0515` |
| 8 | `p08_struct_vec_view` | `struct Bag<T> { items: Vec<T> }; fn f(b: Bag<str>) {}` | 🔴 检查器 **0 诊断放行**（健全性漏洞） | 定义处缺 `Owned` 报 `E0515`；补 `<T: Owned>` 后 `Bag<str>` 报 `E0515` |
| 9 | `p14_box_str_uaf` | 经 `Box<str>` 返回悬垂 `heap str` 并读 `(*b.v).len()` | 🔴 检查器 **0 诊断放行**；`jrt` 实测触发 **`[UAF]`** | 检查器报 `E0515` 拒绝（绕过检查器送 `jrt` 仍稳定触发 `[UAF]`，完成反例运行级验证） |
| 10 | `p09_alias_opt_borrow` | `type Opt<T> = T?; fn f(x: Opt<borrow S>)` | 报 `E0305` | 保持报 `E0305`（不退化） |
| 11 | `p10_owned_not_registered` | `fn f<T: Owned>(x: T) -> i64 { return 0 }` | 报 `E0347`（未声明） | 零诊断通过；调用 `f(1)`、`f(new heap 1)` 通；调用 `f("hi")` 报 `E0515` |
| 12 | `p11_concrete_heap_str` | `fn f(x: heap str) -> i64` | 报 `E0203` | 保持报 `E0203`（具体类型诊断不变） |
| 13 | `p12_concrete_vec_str` | `val v: Vec<str> = Vec.new()` | 报 `E0203` | 按 Q2 裁定：保持 `E0203`（推荐）或统一 `E0515` |
| 14 | 裸泛型接视图（正例） | `fn same<T: Eq>(a: T, b: T) -> bool { return a == b }; same("a", "b")` | 零诊断通过 | 零诊断通过（裸 `<T>` 不隐含 `Owned`，`str` 无障碍） |
| 15 | 类型集自动满足（正例） | `fn g3<T: Int>(c: Vec<T>) -> i64`（`E0349-P5`） | 零诊断通过 | 零诊断通过（`Int` 全员满足 `Owned` 与 `Boxable`） |
| 16 | 手写 `impl` 拒绝（反例） | `impl Owned for S {}` / `impl Boxable for S {}` | 报 `E0347` | 报 `E0513_ORPHAN_IMPL`（自动标记特征禁手写 `impl`） |
| 17 | 纯 `.jni` 蓝图独立校验 | 仅给 `repo.jni`（`pub fn save<T: Boxable>(own x: T) -> i64`）无 `.jn`，调用方传 `str`/`heap U` | 现行隐式派生方案无法校验 | 纯 `.jni` 下即在调用点精准报 `E0515` |
| 18 | 约束别名组合（正例） | `type Key = Boxable + Eq + Hash` | — | 与 `P-32` 无缝组合，`bound_alias.ts` 自动展开 `Boxable => Owned`、`Ord => Eq` |

---

## 5. 落地触点清单

拍板后同批切换以下触点，不留中间态：

### 5.1 规范与真值源
- **`library/builtin/marker.jni`**（真值源）：新增 `Owned` 与 `Boxable: Owned`（及 Q1 拍板后的 `: Owned` 超 trait）；
- **`library/builtin/vec.jni`**、**`library/builtin/slots.jni`**、**`library/builtin/domains.jni`**：为 `Vec<T: Owned>`、`SlotBuf<T: Owned>`、`SlotPut<T: Owned>`、`OwnedHandle<T: Boxable>`、`WeakHandle<T: Boxable>`、`BorrowGuard<T: Boxable>`、`BorrowMutGuard<T: Boxable>` 加上泛型约束；
- **运行 `node compiler/src/jenny.ts builtin-sync`**：重新生成 `compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts` 与 `docs/design/specs/next/10_builtins_registry.md` 汇总表；
- **`docs/design/specs/next/00_syntax_and_control_flow.md` §1.7.1**：改写第 3–5 条（泛型定义处对引用构造器内层检查 `Boxable`、废除隐式派生事实 `D125` 与函数体二次复查 `D127`、`E0305` 收窄至泛型类型别名展开）；
- **`docs/design/specs/next/01_traits_and_generics.md`**：§1.2 / §3.1 第 4 条 / §4.1 补入 `Owned` 与 `Boxable` 标记特征与归纳表，将规范示例 `fn boxed<T: Boxable>` 对齐；
- **`docs/design/specs/core/01_types.md` §8**、**`core/03 §1.3`**、**`core/04 §5.1`**（移除派生约束事实进 `.jnsum` 条目）；
- **`docs/design/specs/next/08_diagnostics_registry.md`**：更新 `E0515`、`E0305`、`E0513` 触发说明，运行 `diag-sync`。

### 5.2 编译器
- **`compiler/src/verify/predicates.ts`**：新增/暴露 `isOwnedType`（`¬isView`）与 `isBoxableType`（`¬isView ∧ ¬isRefCtor ∧ ¬isNullable`），与 `IsView` 共用同一套结构递归（不建平行判定）；
- **`compiler/src/verify/decl_check/bounds.ts`**：
  - `satisfiesTrait` 增加 `Owned` 与 `Boxable` 分支（含类型形参闭包、类型集逐候选、结构体/枚举/元组/数组/可空/引用构造器归纳）；
  - `walkTypes` 检查 `RefType`（`heap`/`handle`/`borrow` 等）的泛型形参内层要求 `Boxable`（否则报 `E0515`）；同时检查具名泛型类型（`Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` 及用户 `struct Box<T: Boxable>`）的类型实参满足其声明约束；
  - 泛型类型别名展开（`expandTypeAlias`）保留 `E0305`（及 `HB<str>` 视图检查，见 Q4）；
- **`compiler/src/verify/ownership_checker.ts`**：`checkViewContainer`（`:2546`–`:2575`）对已通过 `Owned`/`Boxable` 约束的类型形参放行，不再一刀切按 `viewParams` 误报 `E0203`；
- **`compiler/src/verify/decl_check/decl_rules.ts`** / **`codes.ts`**：确认 `E0513` 自动拦截 `impl Owned` / `impl Boxable`（由 `AUTO_MARKER_TRAITS` 自动生效），补充 `E0515` 针对 `Owned`/`Boxable` 的定制错误文案与修复建议；
- **`compiler/src/verify/decl_check/check.ts`**（`new heap own x` 等 `NewExpr`）：确保表达式层无显式类型标注的 `new heap own x`（`x: T`）同样检查 `T: Boxable`。

### 5.3 存量语料迁移与新增语料
- **存量迁移（仅 5 个文件）**：
  - `compiler/tests/spec_corpus/E0305/E0305-N1.jn`、`N2.jn`、`P1.jn`、`P2.jn`：按 `E0305` 新定位迁为泛型类型别名形态（或改为 `struct Box<T: Boxable>` 对应新增到 `E0515/`，确保 `E0305` 仍有完整正反例）；
  - `compiler/tests/spec_corpus/E0517/E0517-N4.jn`：`impl<T> W<Vec<T>>` → `impl<T: Owned> W<Vec<T>>`；
- **新增语料**：覆盖 §4 表 1～18 全部正反例 + 五维探针（本地、成员导入、模块限定、跨包同名、纯 `.jni` 蓝图）+ `p14_box_str_uaf` 绕检运行级验证。
- **台账关闭**：在 [`docs/ledger/compiler.md`](../../../ledger/compiler.md) 关闭 `D125`、`D127`、`D128`（标明由 `P-33` 根本解决）。

---

## 6. 实施拆分与排期

本提案改动边界极度收敛（零文法变动、零新诊断码、复用 `P-31`/`P-32` 现成基础设施），**无需拆多片**，拍板后开**单个编排切片 `T-YYYYMMDD-p33-owned-boxable`**（`step0_required: true`，放进 Wave 0 第 2 编码单，排在 `S2.3 Arena` 之前）：
- 第 0 步：核对全仓 `satisfiesTrait` / `walkTypes` / `checkViewContainer` / `builtin-sync` 触点与 `impact-predict`；
- 实施：真值源 `.jni` + `builtin-sync` + `diag-sync` + 编译器 + 5 处存量迁移 + 新增正反例与撤回变异；
- 验收：`regress --full`（40/40）、`--catalog`、留出五维探针与新种子 Fuzz。

---

## 7. 回测清单反查（[`regression_catalog.md`](../tests/regression_catalog.md) §2）

| 触及规范位置 | 须回测公理 | 须回测套件 |
| :--- | :--- | :--- |
| `next/00 §1.7.1`（构造器组合矩阵） | `A4`、`A6`、`A12` | `E1`、`E14`、`E15`、`E16`（`E0304`/`E0305`/`E0515`）、`E27`、`E28` |
| `next/01 §1.2 / §3.1 / §4.1`（标记特征与泛型约束） | `A4`、`A12`、`A14`（含 K5 J9、J14） | `E9`、`E14`、`E16`（`E0513`/`E0515`）、`E25`、`E29`、`E40` |
| `core/03 §1.3`（容器视图禁令） | `A4`、`A6` | `E14`、`E16`（`E0203`）、`E27`、`E32` |
| `core/04 §5.1`（删隐式派生事实条目） | `A14` | `E14`、`E15`、`E25` |
| `next/08`、`next/10`（诊断与内建真值源） | `A1`、`A4`、`A12` | `E2`、`E11`、`E26` |

---

## 8. 待裁定项（拍板后即可启动实施）

| # | 问题 | 候选方案 | 推荐 |
| :-: | :--- | :--- | :---: |
| **Q1** | **`Send` / `Sync` / `SharedValue` / `TrivialCopy` 是否自动蕴含 `Owned`？** | **A（推荐）**：在 `library/builtin/marker.jni` 中为这四个内建标记特征声明 `: Owned` 超 trait（经 `bound_alias.ts` 唯一入口自动闭合，故 `fn f<T: Send>() -> Vec<T>` 与 `fn g<T: TrivialCopy>() -> Vec<T>` 无需重复写 `+ Owned`，顺手修掉 `p04` 误拒）。<br>**B**：不设超 trait，只有 `Boxable: Owned`，写 `Send` 还需另写 `Send + Owned`。 | **A** |
| **Q2** | **具体类型写成 `Vec<str>` / `SlotBuf<str>`（无泛型形参）时报什么码？** | **A（推荐）**：保留 `E0203_VIEW_STRUCT_ESCAPE`（与 `heap str` 报 `E0203` 对称，且零改动既有 `E0203` 语料与三维矩阵 `E27`/`E28`）；仅当涉及泛型形参（`Vec<T>` 缺 `Owned` 或调用 `f<str>()` 不满足 `T: Owned`）时报 `E0515`。<br>**B**：`Vec<str>` 也改为报 `E0515`，同步改写既有 `E0203` 语料与矩阵预期。 | **A** |
| **Q3** | **`shared(mode) T`（`v0.4` 延迟特性）在 `next/00 §1.7.1` 中允许 `T?`（锁保护可空槽），如何与 `Boxable` 衔接？** | **A（推荐）**：本提案锁定 `Boxable` 服务 `heap` / `handle(own)` / `handle` / `borrow` / `gc` / `arena` 六族；`shared(mode) T` 继续受 `E0109` 门禁保护，待 `v0.4` 放开时单独按 `Send`/`Sync` + 非引用构造器校验（不硬套 `Boxable`，保留 `shared(mutex) i64?` 表达力）。<br>**B**：顺便把 `shared(mode) T?` 也改禁止，全引用构造器统一要求 `Boxable`。 | **A** |
| **Q4** | **泛型类型别名展开撞上视图（如 `type HB<T> = heap T; fn f(x: HB<str>)`）报什么码？** | **A（推荐）**：与 `type HB<T> = heap T` 配 `HB<S?>` / `HB<heap U>` 保持一致，在别名展开点统一报 `E0305`（或视图专项报 `E0203`，但 `E0305` 更清晰体现“泛型别名实例化触发构造器矩阵违例”；两者皆可，二选一锁定即可；推荐 **A1：`E0305`**，全部别名实例化矩阵违例一码收口）。<br>**B**：别名展开成 `heap str` 报 `E0203`，展开成 `heap S?` / `heap heap U` 报 `E0305`。 | **A1（统一 `E0305`）** |
| **Q5** | **是否允许对内建标记特征写 `dyn Owned` / `dyn Boxable`？** | **A（推荐）**：禁止（与现行 `TrivialCopy`/`Send`/`Sync` 相同，自动标记特征无方法表、不可作 `dyn` 特征对象；若现行检查器尚未统一拦截全部 `AUTO_MARKER_TRAITS` 进 `dyn`，随本单补齐防线）。<br>**B**：允许。 | **A** |

---

## 附录 A：独立评审（`claude-acceptance`，2026-11-22）

对象：`v1`（提交 `a6591e58`）。实测编译器为 `a6591e58`，与提案基线 `16ab9c22` 的编译器相同。评审探针与输出见 [`docs/tests/2026-11-22_p33_review_probes/`](../../../tests/2026-11-22_p33_review_probes/results.txt)。

### A.1 复测与核对

- 提案的 14 个探针全部复跑，诊断码、退出码与 `results.txt` 一致；`p14_box_str_uaf` 的 `run` 仍报 `[UAF]`。§1.1 第 1、2 条现状属实。
- `.jnsum`：`compiler/src/` 里只有 `module/package.ts` 第 14 行的注释提到它，没有读写实现。§1.1 第 3 条属实。
- 路线 α 依赖的基础设施确实存在。现行 `E0515` 在定义处已覆盖以下位置：泛型结构体字段（`r03`）、函数体局部类型标注（`r04`）、推断出的方法调用实参（`r05`）、泛型调用转发（`r11`）。关联类型约束 `type Out: Eq` 也能解析（`r09`）。“定义处检查 + 逐跳按签名传递”在机制上可行。
- 方向认可：把“不得为视图 / 不得作为引用构造器内层”写进签名，比 `D125` 的隐式派生更符合 `.jni` 先行的工作流。下面的问题都是**覆盖面与断言准确性**的问题，不否定方向。

### A.2 Blocker

**B1：`T?` 这一维没有任何约束承接，收窄 `E0305` 后会重新漏报；§3.5 “不可能构造出 `borrow? U`” 不成立。**

- `Owned` / `Boxable` 只管 `Vec<T>` 和 `heap T` 这类“引用构造器 / 容器的内层”，管不到“`T` 出现在 `?` 下面”。`T := borrow S` 时，`T?` 代入后是 `borrow? S`（next/00 §1.7.1 第 1 条 `P20-R6` 明令禁止）。同理，`T := handle S` 时代入后是 `handle? S`（应报 `E0301`）。
- 现行语料靠实例化点的 `E0305` 拦截这类情况，而且它们**都不是别名**：`E0305-N3`（结构体字段 `T?`）、`N12`（显式实参）、`N13`（推断实参，返回 `T?`）、`N14`（方法显式实参）。§3.4 第 3 条把 `E0305` “收窄至泛型类型别名展开”，§5.3 也只迁移 `N1`/`N2`/`P1`/`P2`，这四条会失去规则依据。
- 函数体里的同类问题现状就漏报，提案没有覆盖：`r06` 中 `fn g<T>(own x: T) { val y: T? = null }` 以 `g<borrow S>` 调用，结果零错误（只有 `W0201`）。它与 `p02` 同属 `D127` 这一类，但 `Boxable` 关不掉。
- 涉及面不小：std 的 `mem.take<T>(mut dest: T?) -> T?`，以及 `W0304-P6`、`E0345-P42`、`E0345-P44` 等正例都写了泛型 `T?`。
- 要求：给出 `T?` 位置的方案，并说明它与“定义处全检”的关系。候选方案：
  - (a) 再加一个标记特征（如“可空可包”，排除 `borrow`、弱柄 `handle` 等），写 `T?` 时要求这个约束；
  - (b) 规定 `T?` 的外层 `?` 对 `borrow` / `handle` 实参在实例化点照报 `E0305`，并承认这一类仍需实例化后复查（函数体也要复查）；
  - (c) 别的方案。

  无论选哪种，都要同步修改 §3.4 第 3 条、§3.5 的目标陈述、§5.3 的迁移清单，以及 `D127` 的关闭口径。

**B2：“彻底废除 `D127` 体内二次复查 / 纯 `.jni` 即可 100% 验真”与 next/01 §4.1 现行的两阶段规则冲突，提案没有处理。**

- next/01 §4.1 “抽象形参判定层级”第 4 条明确规定以下类型良构谓词“涉及形参的部分推迟到实例化后检查”：`ArenaStorable`、`TreeOnly` 非树宿主禁令、`DomainBound`、构造器组合矩阵、`E0213`、`Send` / `Sync`、`typeid<T>` 的 `¬IsView`。本提案只把其中“组合矩阵 + 视图”这一项改成了定义处约束，其余各项仍然需要实例化后复查，函数体也不例外。
- 实测反例：`r12` 中 `struct H<T> { h: handle(own) T }` 以 `H<G>` 实例化，`G` 含 `borrow S` 字段，结果零诊断。句柄载荷是非树宿主（next/05 §5.3），按规范应报 `E0335`。
  - 按 §3.2，`G` 不是视图、不是引用构造器、也不可空，所以满足 `Boxable`。提案落地后 `struct H<T: Boxable>` 照样放行 `H<G>`；写成 `fn save<T: Boxable>(own x: T)`，在体内对 `x` 做 `new handle` 也一样。
  - 这类问题仍然需要“实例化后复查，含函数体”这套机制，而这正是 `D127` 要建的。
- 要求（二选一，写清楚）：
  - **方案 1：缩小目标。** 本提案只关闭“视图 + 引用构造器嵌套”两类；`D127` 改写为“其余良构谓词的实例化后函数体复查”继续开放，不关闭；§3.5 的结论和 §1.1 第 3 条的“纯 `.jni` 100% 验真”相应降级。
  - **方案 2：扩大范围。** 同批给 `TreeOnly` / `ArenaStorable` / `DomainBound` 也设计签名级约束（例如 `OwnedHandle<T: Boxable + ¬TreeOnly>` 一类的表达），并改写 next/01 §4.1 第 4 条。
- 不论选哪个，§5.1 都要把 **next/01 §4.1 第 4 条**（构造器组合矩阵从“推迟到实例化”名单中移出）列为触点。§2 表中 `S2.3 ArenaStorable` “无缝并入”目前也没有设计，应改为待办。

### A.3 Major

**M1：Q1 推荐的 `TrivialCopy: Owned` 踩在一处现行规范矛盾上，须先登记、请用户裁定。**

- core/02 §1 第 32 行规定“视图与四特征正交”：视图不属于 `TrivialCopy`。core/03 §3.3 第 131 行（D10 / `P-25`）却写着“纯视图 `[]T` / `str`……都是 `TrivialCopy`”。
- 编译器按 core/02 实现：`r01` 中 `str` 不满足 `T: TrivialCopy`，报 `E0515`。但 `predicates.ts` 的 `paramAnswer` 有意**没有**让 `TrivialCopy` 排除视图（`arenaStorable` 分支的注释写着“TrivialCopy 仍可实例化为视图”）。
- §3.3 “任何视图都不是 `TrivialCopy`”的断言，以及 Q1-A 对 `TrivialCopy` 的处理，都依赖这处矛盾怎么裁定。
- 要求：
  - 按铁律 1 把这处矛盾登记为 B 级规范缺陷（台账），请用户裁定；
  - 在裁定前，Q1-A 只覆盖 `Send` / `Sync` / `SharedValue`。这三项与 `paramAnswer("isView")` 现有的判定一致。

**M2：用户 trait 写不出 `Self: Owned`，现有合法的 trait 签名会被误拒。**

- `r08`：`trait Rep { fn all(self) -> Vec<Self> }` 现在零诊断。提案落地后，`Self` 没有 `Owned` 约束，会在定义处报 `E0515`。而 P-31 `#18` 不允许用户代码声明超 trait，作者没有办法补上这个约束。
- 要求：给出 `Self` 的处理方案（例如允许用户 trait 以内建标记作超 trait，或规定 `Self` 在签名里出现于 `Vec<Self>` / `heap Self` 时，视为 `impl` 侧的义务，在 `impl` 处检查）。同时把 next/01 §1.1 / P-31 `#18` 列为触点，并加入待裁定项。

**M3：存量影响统计不准，泛型别名的处理没有写清。**

- 用宽口径重扫（`library/std`、`benchmarks/seed_10`、`spec_corpus` 中的泛型声明，形参落在 `Vec` / `SlotBuf` / `SlotPut` / 引用构造器 / `?` / `Self` 下），受影响的远不止 5 个文件：
  - `E0305-N3`、`N10`～`N14`（`T?` 与别名）；
  - `E0345-N81`～`N85`、`E0345-P31`～`P33` 的跨模块 `pub type V<T> = Vec<T>`（共 16 个文件）；
  - std 的 `mem.take`（`T?`，见 B1）。
- 别名是否受 §3.4 / §5.2 “`walkTypes` 检查具名泛型类型实参满足声明约束”的约束，提案没有写明：
  - 如果受约束，`type V<T> = Vec<T>` 会在定义处报 `E0515`，16 个正例被破坏；
  - 如果不受约束（按路径 4 只在展开点检查），要在规则里写明“别名体豁免定义处约束检查”，并说明别名形参能不能写 `<T: Owned>`。
- 要求：重做影响清单（列出文件和处置方式），补上别名规则。§2 “历史迁移成本近乎为零”也要相应修正。

**M4：内建蓝图触点漏了条件实现，没有讨论“签名良构蕴含约束”。**

- 提案只改 `impl<T: Owned> Vec<T>`。但 `vec.jni` 还有 `impl<T> Default for Vec<T>`、`impl<T: Clone> Clone for Vec<T>`；`slots.jni` 还有 `impl<T: Eq> Eq for SlotPut<T>`、`Hash`、`Clone`；`domains.jni` 还有 `WeakHandle<T>` 的 `Eq`、`Default`、`Clone`。这些在新规则下也都要加 `Owned` / `Boxable`，否则内建蓝图自己就会违反规则。
- 更一般地，`fn sum<T: Add>(v: Vec<T>)` 之类的签名今后都要写成 `T: Owned + Add`。可选的减负方案是“签名良构蕴含约束”：形参类型 `Vec<T>` 出现在签名里，就视为声明了 `T: Owned`。这仍然只依赖签名，不破坏 `.jni` 独立性。是否采纳涉及 A 维度的取舍，建议作为新增待裁定项 Q6，交用户裁定。

### A.4 Minor

1. **`Owned` 的语义描述过宽。** §3.1 写的是“可安全存入……比局部栈帧更长寿的拥有型存储”，但 `borrow U`（guard）、锁守卫、`arena('a) U`、弱柄 `handle U` 都满足 `Owned`，它们的长寿存储另由 `TreeOnly`、`E0709` 等规则管。建议改为“非视图（`¬IsView`）；能否长期持有另由 …… 谓词裁定”。这个名字本身也容易和 `own` 形参模式、`OwnedHandle`、`UniqueMove` 混淆（`borrow U` 满足 `Owned` 尤其反直觉），建议在待裁定项里加一个命名选项（如 `NonView` / `Storable`）。
2. **§3.2 引用构造器行的说法与实测不符。** 该行说“`Vec<borrow U>` 由 `TreeOnly` 规则单独拦截（`E0335`）”，但 `r02` 的 `Vec<borrow S>` 零诊断。next/05 §5.3 列出的非树宿主不含 `Vec`，帧内局部容器本来就合法。请删掉这句或改为与规范一致。
3. **Q5 的前提与实测不符。** Q5 说“与现行 `TrivialCopy` / `Send` / `Sync` 相同，禁止 `dyn`”，但 `r10` 中 `fn f(x: dyn Send)` 零诊断，规范也没有找到对应条文。请改为“现行未拦截，本提案新增此规则”，并列出码和语料；或者把它另行登记为台账项。
4. **`p04` 的误拒是独立缺陷，不依赖 Q1。** `paramAnswer("isView")` 已经把 `Send` / `Sync` / `SharedValue` 视为排除视图；误报出在 `ownership_checker.checkViewContainer` 用 `viewParams` 一刀切，没有读约束。建议在正反例表第 4 行注明这一点。
5. **§3.2 自称“覆盖 Jenny 全部类型构造”，但漏了若干项：** `T ! E`、`Range<T>`、`void` / `never`、锁守卫 / 互斥体 / 通道端点 / `BumpArena` / `FiberScope`、`Self`。建议补行，或在表末写明“其余按 `predicates.ts` `isView` 判定”。
6. **Q2-A 要写明去重规则。** `vec.jni` 写成 `Vec<T: Owned>` 后，具体的 `Vec<str>` 会同时触发 `checkGenericTypeArgs` 的 `E0515` 和 `checkViewContainer` 的 `E0203`。请写明保留哪一个、由哪一处去重。
7. **推翻既有用户裁定要写明。** `D128` 在 2026-11-16 已由用户裁定取 A（“未约束 `T` 的 `heap T` 定义处放行，实例化点报 `E0305`”）。本提案的方向与它相反。拍板结论里应明确写“取代 2026-11-16 `D128` 裁定 A”，台账关闭理由也要对应。
8. **§5.1 的规范触点不全。** 除 B2 提到的 next/01 §4.1 第 4 条外，next/01 §3.1 第 4 条（第 409 行）、core/02 §1 第 28 行（泛型形参“实例化后复检”）都要随之改写；next/00 §1.7.1 的标题行“编译器待补，台账 `D126`”也要核对是否受影响。

### A.5 对待裁定项的意见

| # | 意见 |
| :-: | :--- |
| Q1 | `Send` / `Sync` / `SharedValue: Owned` 同意 A；`TrivialCopy` 等 M1 的矛盾裁定后再定 |
| Q2 | 同意 A，补上去重规则（A.4 第 6 条） |
| Q3 | 同意 A |
| Q4 | 同意 A1，但前提是 B1 先给出“非别名的 `T?`”方案；否则 `E0305` 的定位还没确定 |
| Q5 | 同意禁止，但前提改写为“新增规则”（A.4 第 3 条） |
| 新增 | Q6：是否采纳“签名良构蕴含约束”（M4）；Q7：用户 trait 中 `Self` 的约束方式（M2）；Q8：`Owned` 是否改名（A.4 第 1 条） |

### A.6 结论

- **本轮不通过，修订后复核。** 方向（签名显式约束，取代隐式派生）合理，可行性有实测支撑。
- 但 B1（`T?` 无承接）与 B2（其余两阶段谓词仍需体内复查）说明“一次性关闭 `D125` / `D127` / `D128`”和“纯 `.jni` 100% 验真”这两个核心承诺目前不成立。
- B1、B2、M1～M4 修订后附对账表，由验收线做定点复核，再把待裁定项一次交用户。
