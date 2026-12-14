# 第 09 章：视图、Origin 溯源演算与两层视图流摘要（Views & Origin Calculus）

> **短代号**：`R09` ｜ **所属篇**：第二篇 · 所有权与内存模型 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：静态借用轨道的唯一权威正文——定义视图谓词 `IsView` / `IsExclusiveView`、`Origin(e)` 溯源演算、独占视图 `Origin` + `Loan` 双轨封锁、静态封锁公理以及两层视图流摘要 `FlowImpl` / `FlowContract` 与调用方应用；`Fiber` 异步借用表条目随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：内存模型公理层见 [`R06`](./06_memory_model_and_axioms.md) 与 [`R07`](./07_storage_classes.md)，所有权与借用绑定见 [`R08`](./08_ownership_and_borrowing.md)，动态存储域与托管堆见 `R10`–`R13`，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 视图谓词 `IsView`

### 1.1 定义、闭包两分与 `Fiber` 借用表

$$\text{IsView}(\tau) \iff \tau \in \{\texttt{str},\; \texttt{[]T},\; \texttt{mut []T},\; \texttt{dyn Trait},\; \texttt{mut dyn Trait},\; \texttt{fn(A)->B}\} \;\lor\; \exists f \in \text{Fields}(\tau),\; \text{IsView}(\text{Type}(f))$$

视图是**非拥有的栈绑定借用投影**：零堆分配、零引用计数、生命周期严格小于源。其中 **`mut []T`**、**`mut dyn Trait`** 以及含其的元组 / 可空 / 结果类型同时满足**独占视图谓词 `IsExclusiveView`**（§3.1 第 3 条）。

栈胖指针 `dyn Trait` / `mut dyn Trait` 为调用或绑定处隐式擦除的栈借用（`R03 §2`），满足 `IsView = true`；堆 / 托管擦除载体 `heap dyn Trait`、`gc dyn Trait`、`heap fn`、`gc fn` 不是视图。

**闭包谓词两分**：

- **(a) 类型层**：`fn(A) -> B` 一律视为可能含借用捕获，`IsView` 为真（“是否含借用捕获”是值属性，接收方仅从接口类型无法分辨，故保守取真）；**零捕获豁免只在构造点判定**——捕获清单为空的闭包值在构造点可静态确证无借用，可直接 `return` 或存入宿主；
- **(b) 参数层**：任何 `fn(A) -> B` 形参只覆盖本次调用——被调方不得 `return` 该形参，也不得将其存入堆、容器或更长寿绑定（违者在被调方报 `E0205` / `E0203`）。**唯一受控例外**（随 `v0.4` [`C01 §4`](../candidate/01_concurrency_and_fiber.md) 生效）：`FiberScope.spawn_local` 可把栈闭包保存到所属 `fiber.scope` 调用的汇合点，前提是实参为闭包字面量、子任务全部捕获项的 `Origin` 位于 `fiber.scope` 调用之外，借用持续到汇合点。

**`Fiber` 值按闭包谓词两分处理**（*随 `v0.4` [`C01 §1`](../candidate/01_concurrency_and_fiber.md) 生效*）：调用 `async fn` 得到的冷 `Fiber<T ! E>` 打包了实参，其中可能包含对调用方存储的借用，与闭包捕获同构：

- **`FrameBorrows` 正向表**（依据 [`R08 §2.6`](./08_ownership_and_borrowing.md) 形参落点表与形参类型）：

  | 形参形态（`async fn`） | 落点 | 对调用方的依赖 |
  | :--- | :--- | :--- |
  | 默认只读、按指针传入（`heap T`、按地址传的 `UniqueMove`、泛型只读形参） | 调用方位置 | `PlaceRoot(a_p)`（§4.2） |
  | 默认只读、按值搬入帧（`String`、> 16B 值；位模式副本，调用方仍是所有者） | 异步帧 | `PlaceRoot(a_p)` |
  | `mut` 形参（含 `mut self`、平凡值） | 调用方位置（原地借用，[`R08 §2.1`](./08_ownership_and_borrowing.md) 第 4 条） | `PlaceRoot(a_p)`，独占 |
  | 实参路径最后一条非所有权边是 `gc` 共享边（含 `mut self` 接收者） | 调用方位置 | 调用方为该借用建立的见证锚定根 `{w}`：局部令牌，作用域为包含该调用表达式的最小词法块 |
  | 默认只读、按值复制的 `TrivialCopy` 非视图（`i64`、`[N]u8`、`arena T`） | 被调方副本 | 无 |
  | `own` 非视图形参 | 被调方所有 | 无 |
  | 任意模式的视图类型形参（含视图类型的 `own` 形参、`dyn`、栈闭包） | — | `Origin(a_p)`（即 `In`） |
  | 类型含类型形参者 | 按上述各行取并 | — |

  $$\text{FrameBorrows}(\text{调用点}) = \bigcup_p \text{依赖}(a_p) \setminus \{\texttt{Static}\}$$

- **(a) 类型层**：$\text{IsView}(\texttt{Fiber<T ! E>})$ 保守取真；**零借用豁免只在构造点判定**——$\text{FrameBorrows} = \varnothing$ 时，所得 `Fiber` 可 `return`、存入或交给非结构化投递入口；
- **(b) 值的 `Origin`**：有借用时 $\text{Origin}(\text{fut}) = \text{FrameBorrows}(\text{调用点})$，按 §3 公理冻结源直到它被 `.await` 消费或析构（`mut` 实参按 [`R08 §2.1`](./08_ownership_and_borrowing.md) 第 4 条独占）。含 `{w}` 时 `Fiber` 的 Live 须落在 `{w}` 作用域内：返回报 `E0207`，存入更长寿位置报 `E0203`；
- **(c) 参数层**：经形参、返回值、泛型实参、容器或擦除得到的 `Fiber` 无法证明豁免，按视图处理；`.await` 一个调用点不可见的 `Fiber` 时，结果的 `Origin` 满足 $\subseteq \text{Origin}(\text{fut}) \cup \{\texttt{Static}\}$（`K2-T1`：视图流来源 $\subseteq \text{FrameBorrows}$）；直接 `.await` 不受影响；非结构化投递入口（`fiber.spawn_local`、`SyncContext.spawn`、`WorkPool.spawn_parallel`）实参须满足豁免，否则报 `E0205`（[`C01 §2.3`](../candidate/01_concurrency_and_fiber.md)）。

### 1.2 结构体与枚举视图传染

含只读视图字段（`str`、`[]T`、`dyn Trait`、`fn(...)` 或其他视图结构体）的 `struct` 自动判定为栈绑定视图，无需任何关键字标注，继承全部视图约束。`enum` 变体载荷同等传染：任一变体载荷含视图类型的 `enum` 判定为视图；`match` / `is` 解构出的视图载荷绑定经宿主枚举变量溯源（[`R08 §4.1`](./08_ownership_and_borrowing.md)）。独占视图 `IsExclusiveView` 的字段禁令见 §3.1 第 3 条。

### 1.3 视图元素容器禁令

具体视图类型不得直接作为堆容器元素写出：

- `Vec<str>`、`Vec<[]T>`、`SlotBuf<str>`、`SlotPut<str>` 等具体视图元素容器在类型检查处直接报 **`E0203_VIEW_STRUCT_ESCAPE`**（不叠加 `E0515`）；
- 泛型代码中的容器元素位由蓝图约束 `Vec<T: NonView>` / `SlotBuf<T: NonView>` / `SlotPut<T: NonView>`（[`R17`](./17_builtins_registry.md)）在泛型定义处与实例化点校验，缺少 `NonView` 约束报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；
- `split` 类标准库 API 返回拥有型元素（`Vec<String>`）或使用迭代适配器；
- `arena T` / `arena str` / `arena []T` 胖指针不属于 `IsView`（运行期校验胖指针），存入 `Vec` / `SlotBuf` 天然合法。

---

## 2. `Origin(e)` 溯源演算

对每个满足 $\text{IsView}$ 的表达式 $e$，编译器静态计算 $\text{Origin}(e)$：一组**来源令牌**（[`R06 §8.1`](./06_memory_model_and_axioms.md)、[`R06 §9.1`](./06_memory_model_and_axioms.md) `A4`）。

| 令牌 | 含义 | 能否流出函数 |
| :--- | :--- | :--- |
| `Static` | 字符串字面量、`literal` 驻留池 | 能 |
| `In(p)` | 形参 `p`（含 `self`）的值**已经携带**的视图所引用的外部存储；`p` 的类型可能含视图（`IsView`，或含类型形参）时存在 | 能（返回值与 `mut` 去向） |
| `Place(p)` | 形参 `p` **自身的存储位置**——从 `p` 的非视图部分派生视图时借的就是它 | 只在落点为调用方位置时能流向返回值（§3.3） |
| `In(env)` | 闭包或函数值的借用捕获与捕获的视图；`copy` / `own` 捕获存放在闭包环境自身，不产生令牌 | 能 |
| 局部令牌 | 局部变量 `{x}`、语句级临时值 `Temp_stmt`、栈动态分配帧水位 `LocalFrame`（`R10 §5`）、Arena 借用绑定 `{b}`、Arena 独占切片局部根 `arena_local:m@seq`、`gc` 路径借用的见证锚定根 `{w}` | 不能 |

同一形参可以同时提供两种寿命不同的存储：例如 `struct Req { path: str, body: heap Buf }` 中，`r.path` 指向调用方外部存储（`In(r)`），`own r` 析构时不受影响；`r.body.bytes.as_slice()` 指向 `r` 自身拥有的缓冲（`Place(r)`），`own r` 析构时一并释放。

**路径规则**：视图总从某个位置派生（[`R08 §3.5`](./08_ownership_and_borrowing.md)）。位置是从根出发的边序列，边分三种（[`R06 §8.1`](./06_memory_model_and_axioms.md) 路径分类）：

| 边 | 例 | 冻结根能否稳住目标 |
| :--- | :--- | :--- |
| **所有权边** | 内联字段、元组组件、`[N]T` 元素、`heap T` 解引用（后缀穿透 `p.f` 与显式前缀 `*p` 是同一条边，`PlaceRoot(*e) = PlaceRoot(e)`，[`R08 §2.3.1`](./08_ownership_and_borrowing.md)）、`Vec` / `SlotBuf` 元素、`heap dyn` / `heap fn` 解引用、guard（`borrow T` / `borrow(mut) T`）解引用（`*g` 同） | 能：目标只有这一条所有者链 |
| **视图边** | 解引用视图值：`str`、`[]T`、`mut []T`、视图字段、栈 `dyn` / `mut dyn` | 目标是外部存储，已有自己的 `Origin` |
| **共享边** | `String` 内容（计数母串，[`R07 §5`](./07_storage_classes.md) 第 2 行）、`gc T` / `gc dyn` / `gc fn` 解引用、`arena` 族胖指针解引用、`handle(own) T` / `handle T`（主柄与弱柄，只经 guard）、`shared(mode) T`（只经临界区绑定）、`raw T` | 不能：目标另有别名或另有所有者 |

自左向右扫描路径，以**最后一条视图边或共享边**为准：

1. **全是所有权边**：来源是根的位置——根是形参 `x` 时得 `Place(x)`，是局部时得 `{x}`；
2. **最后经过视图边**：来源是该视图值的 `Origin`；从形参出发经所有权边到达的视图字段得 `In(x)`；
3. **最后经过共享边**：按对应存储类别卡片的规则——
   - **`String` 内容**：强持有位置本身是保活依据且内容不可变，从持有份额的绑定派生的视图冻结该绑定，来源记到该绑定（形参得 `Place`，局部得 `{x}`），结论与规则 1 相同；
   - **`gc`**：从托管对象派生视图禁止（`E0215`，`R13 §8.1`）；调用点一侧见 §4.2；
   - **`arena`（经 `get()` / `get_opt()` / `get_mut()` 或 `@safe` 直访）**：借用绑定 `b` 持有域读者计数 `KR`，只覆盖 `b` 的存活区间，**`b` 是自己的来源根**，`Origin = {b}`（`arena(mut) []T.get_mut()?` 记 `arena_local:m@seq`），一律为局部令牌，不得流出所在函数（逃出报 `E0328_ARENA_VIEW_ESCAPES_CALL`，读者计数不跨函数移交）；
   - **`handle` / `shared` / `raw`**：`handle(own) T` 与 `handle T` 只能经 guard 访问，不自动脱壳（[`R08 §2.5`](./08_ownership_and_borrowing.md) 第 7 条），guard 解引用是所有权边；`shared` 只在临界区闭包内可达，闭包返回类型由 `E0709` 限为非视图；`raw` 属用户担保区（[`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)）。

由此给出核心归纳方程：

$$\begin{aligned}
\text{Origin}(\text{字符串字面量}) &= \{\texttt{Static}\} \\
\text{Origin}(\text{借用绑定 } b) &= \text{按宿主路径的路径规则}\quad\text{（R08 §4.1）} \\
\text{Origin}(f(e_1,\dots,e_n)) &= \text{由 §4.1 摘要与 §4.2 调用方应用确定}
\end{aligned}$$

`r.path` 走视图边得 `In(r)`，`r.name.as_str()` 走所有权边得 `Place(r)`：函数内外部统一按路径规则求值。

**下标是位置**：下标表达式 `x[i]` 作接收者、字段访问前缀或视图源时是位置（place），不复制。宿主像借用绑定一样，锁定到该语句结束或所派生视图的 Live 结束；只有绑定到变量或按值传递时，才按 `R02 §2` 的元素三分流处理。因此 `fn first(v: Vec<String>) -> str { return v[0].as_str() }` 合法：`v` 为默认只读 `UniqueMove` 形参，落点为调用方位置，`Origin = {Place(v)}`。

非视图类型的独立局部绑定是自身的数据根（$\text{Origin}(x) = \{x\}$），不因初始化右值借用他变量而被污染（例如 `val sub: String = s.sub_string(...)` 不传染 `s`）。

---

## 3. 静态封锁公理

### 3.1 禁止超寿命驻留（`E0203_VIEW_STRUCT_ESCAPE`）

**基本形（寿命比较禁令）**：视图不得驻留于**比其 `Origin` 源更长寿的位置**。堆装箱 `heap View`、存入非视图结构体字段、错误载荷、全局 `static`、`return` 给更长寿宿主（§3.3）均为本基本形的推论。Arena 对象同样不承载视图（`literal` 除外，报 `E0327`，`R11 §6`）。

**擦除点、7 类栈 `dyn` 擦除入口与独占视图双轨封锁**：

1. **堆 / 托管擦除载体**：具体类型擦除为 `heap dyn` / `gc dyn`（含可空 `(heap dyn Trait)?`）、闭包擦除为 `heap fn` / `gc fn` 时，`IsView` 为真的内容（含 `heap` 壳内装有视图的值）在擦除点被拒（`E0203`；含借用捕获闭包进入 `heap fn` / `gc fn` 报 `E0205`），因此这四种擦除载体均满足 `IsView = false`（谓词封闭表见 `R03 §4`）。
2. **栈 `dyn Trait` / `mut dyn Trait` 的 7 类擦除入口与统一来源公式**：栈 `dyn Trait` 与 `mut dyn Trait` 满足 `IsView = true`，物理布局为 16B `{ data_ptr: *void, vtable_ptr }`（`R03 §2`）。在以下全部 **7 类语法位置**（及包裹在其内层的括号、`if`、`match`、`??`、`catch` 含成功边与恢复臂、以及后缀 `?` 解包具名位置——其中 `catch` 成功边与后缀 `?` 仅在栈 `dyn` 擦除位按就地借用宿主位置处理，普通值 / 实参位的 `o?` 仍按 `R02 §6` 消费）均执行 `impl Trait for T` 存在性校验（缺失或切片元素类型不符报 `E0512_DYN_ERASURE_WITHOUT_IMPL`；`[N]T`、`Vec<T>`、`String` 按各自原类型查 `impl`，不隐式转为 `[]T` 或 `str`，需要切片 / 字符串视图的 `impl` 须显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`），并对一切**具体类型源 `x`**（非 `dyn` / `mut dyn`）统一计算来源令牌：
   $$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$
   不论 `x` 是非视图、纯视图（`[]T` / `mut []T` / `str`）、只含视图的记录还是含拥有字段的复合视图，栈 `dyn` 一律同时借宿主位置 `PlaceRoot(x)`（字符串字面量取 `PlaceRoot(literal) = {Static}`；其他非位置右值临时值取 `Temp_stmt`）并继承 `x` 自身的视图来源 `Origin(x)`（非视图的 `Origin(x) = \varnothing`）。当源表达式 `d` 本身已是只读 `dyn Trait` 时，按值转发其胖指针（$\text{Origin}(d)$ 保持不变，不叠加 `PlaceRoot(d)`）；当源表达式 `d` 本身已是独占视图 `mut dyn Trait` 时，转发按第 3 条执行双轨借链独占重借。
   七类擦除入口位置为：
   1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Reader = b`）；
   2. **赋值语句右值**（`d = b`）；
   3. **函数 / 方法 / 闭包调用位置实参**（`consume(b)`，形参为 `dyn Trait` 或含 `dyn Trait` 的复合类型）；
   4. **`return` 返回表达式**（`return b`，受 §3.3 返回视图溯源约束）；
   5. **结构体构造字面量字段初始化式**（`Pair { d: b }`）；
   6. **枚举 / 错误变体构造载荷**（`Wrapper.Item(b)`）；
   7. **定长数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。

   **按位复制只读形参擦除后返回禁令**：视图与 `TrivialCopy` 正交（[`R08 §1`](./08_ownership_and_borrowing.md)）。只读形参 `p` 满足 $\text{Place}(p) \in \text{Legal}(\text{ret})$ 当且仅当 `p` 非按位复制值（即既非 `TrivialCopy`，也非纯视图 `[]T` / `str` 或仅由视图字段与 `TrivialCopy` 字段组成的记录，如 `struct Sc { s: []i64, n: i64 }`）。上述按位复制只读形参落点均为被调方帧副本，擦除为栈 `dyn` 后返回报 `E0207`。
3. **独占视图（`mut []T` 与 `mut dyn Trait`）双轨令牌模型与双向封锁**：
   - **字段禁令**：`IsExclusiveView`（`mut []T`、`mut dyn Trait` 及含其的元组 / 可空 / 结果）**禁止**作为 `struct` / `enum` / `[N]T` 字段（报 `E0203`）；首版仅允许元组 `(mut []T, ...)`（支撑 `split_at_mut` 与包装函数）；
   - **创建前置条件**：构造 `mut []T`（如 `v.as_mut_slice()`、`a.as_mut_slice()`）或从非独占源擦除构造 `mut dyn Trait` 要求源位置 `e` 为可变位置（`var` 或 `mut` 形参，否则报 `E0106_READONLY_PARAM_MUTATION`），且未处于 `Borrowed` / `MutBorrowed` / `FrozenByView` 状态（否则报 `E0202_VIEW_INVALIDATION`）；
   - **双轨令牌（存储 `Origin` + 借链 `Loan`）**：每个含视图的绑定 / 表达式独立维护两条轨道——① **存储 `Origin`**（沿用现有集合，并包含 `arena_local:m@seq` 供 `arena(mut) []T.get_mut()?` 参与 `E0203` / `E0207` / `E0328` 检查而不加入普通绑定锁）；② **借链 `Loan`**（每个独占视图绑定 `x` 带唯一身份令牌 `loan:x@seq#gen`，其中 `seq` 为绑定全局唯一序号以防内外层同名遮蔽撞牌，`gen` 随常规重赋递增）；当源表达式 `d` 已是 `mut dyn Trait` 或 `mut []T` 时，独占重借转发保持存储来源 $\text{Origin}(d)$，借链令牌集为 $\text{Loan}(d) \cup \{\texttt{loan:}d\texttt{@seq\#gen}\}$，在接收目标活跃期内双向锁定 `d` 及其祖先借链；
   - **规则 0（统一祖先冲突原则）**：任一表达式或调用中，若对同一独占视图或同一宿主存在**独占使用**与**其他任意读 / 写使用**的 `Loan` 或 `Origin` 祖先相交（或同一位置被二次独占），一律拒绝——调用内报 `E0106`，跨语句活跃期内报 `E0202`；独占借用活跃期内对源或祖先的直接只读访问报 `E0106`；
   - **流向与后代回写转移**：独占视图的只读降级、独占重借、元组包装与解构（解构保留写权）、`slice_mut`、`split_at_mut`（`@builtin(..., disjoint_pair = "true")`，满足不相交兄弟分量仅各自借父 `loan:m@seq#gen` 而互不冲突）、元素借用、`for`、闭包捕获、重赋值（常规重赋三态放行并 `gen++`；后代回写 `cur = t` 要求 **`t` 须 `Alive`** 并置 `Moved`，豁免 `cur` 因同次拆分兄弟持 `loan:cur@seq#old` 的 `MutBorrowed`）以及跨调用 `FlowImpl` / `FlowContract` `reborrowParams` 均由双轨模型统一裁定。

### 3.2 活跃区间源冻结（`E0202_VIEW_INVALIDATION`）

- 局部视图 `val v = ...` 的**活跃区间 $\text{Live}(v)$ 规范基线为词法作用域**（从定义点到所在块结束）；
- 编译器实现若将活跃区间放宽至 CFG 末次使用（反向活跃分析），必须经规范追认后方可启用；
- 在 $p \in \text{Live}(v)$ 处，对任意 $s \in \text{Origin}(v)$：禁止 `f(mut s)`、`own s`、`s = ...` 重赋值（违者报 `E0202`）；
- **路径级冻结扩展**：禁令扩展到**根之下会释放或覆盖视图所指向存储的位置写入**——`box ∈ Origin(v)` 时，`Live(v)` 内 `box.ptr = null` / `box.ptr = other` / `box.ptr.take()` 等报 `E0202`（[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条覆写三步只保证旧值安全析构，不解除本禁令）；
- **切片元素写入与借用冻结**：只读切片 `[]T` 恒只读（写元素在类型层直报 `E0106`）；独占切片 `mut []T` 与 `mut dyn` 统一由 §3.1 第 3 条双轨 `Origin` + `Loan` 模型管辖——从 `m[i]`、`c[i]` 或 `for` 派生的只读借用绑定 / 视图携带 `loan:m@seq#gen` 或宿主根冻结，在其活跃期内双向禁止经 `m` 或宿主写元素或并发重借（报 `E0202`）；内联切片单元素下标 `outer.as_slice()[0]` 直接按值读取非 `Copy` 元素报 `E0211`；
- **出口时序**：块出口**先结束相关视图的 $\text{Live}$，再析构源**——视图与源同点死亡不构成冲突；该次序以视图无用户析构钩子为前提，因此满足 `IsView` 的类型禁止定义用户 `drop` 钩子（`E0226`，[`R08 §3.4`](./08_ownership_and_borrowing.md) 第 9 条）；
- **块出口局部令牌拦截**：当词法块 $B$（含普通块、`if` 分支块、`match` 臂块、`catch` 块、`??` 右支）的块尾值 $v_{\text{tail}}$ 满足 $\text{IsView}$，且 $\text{Origin}(v_{\text{tail}})$ 含有 $B$ 内声明的局部绑定令牌（$\text{Origin}(v_{\text{tail}}) \cap \text{Locals}(B) \neq \varnothing$，含块内 `val` / `var`、拥有存储的模式绑定——如 `own` 绑定与值拷贝绑定——以及块内 `new stack` 帧水位；**只借外层宿主载荷、不拥有存储的借用模式绑定**不计入，其来源归属外层宿主；但宿主是语句级临时值如 `match mk() { E.A(x) -> … }` 时，无更长寿外层宿主，该借用绑定仍按块内局部计，见 §3.5）时，块内宿主在块出口先于块外消费者死亡：
  - 若 $v_{\text{tail}}$ 经 `return` 或函数 / 闭包体尾返回流出，按 §3.3 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
  - 若 $v_{\text{tail}}$ 流入外层绑定、赋值、字段 / 载荷 / 数组元组元素或外层调用实参，报 **`E0202_VIEW_INVALIDATION`**；
- **冻结完备性论证**（[`R06 §9.1`](./06_memory_model_and_axioms.md) `A5`）：冻结根只稳住**全所有权路径**上的目标——唯一所有者（栈值 `T` / 独占 `heap T`）按变量名静态冻结即完备。共享路径由对应存储类别承担：`String` 不可变且强持有位置保活，字符位于静态池或 RC 堆块、地址不随值移动（冻结仍禁 `own` / 重赋值 / `drop`，防止 `rc == 1` 的块被释放）；`gc` 不派生视图（`E0215`）；Arena 借用绑定是自己的来源根，由读者计数 `KR` 保活（[`R07 §6`](./07_storage_classes.md)）。

### 3.3 返回视图的溯源规则（`E0207_LOCAL_VIEW_RETURN_ESCAPE`）

设 $f(p_1,\dots,p_n) \to \tau_{\text{ret}}$ 且 $\text{IsView}(\tau_{\text{ret}})$（[`R06 §9.1`](./06_memory_model_and_axioms.md) `A4`、`A6`）。返回值的**合法令牌集合**为：

$$\text{Legal}(\text{ret}) = \{\texttt{Static}\} \cup \{\text{In}(p_i)\} \cup \{\text{In}(\text{env})\} \cup \{\text{Place}(p_i) \mid p_i \text{ 的落点为调用方位置（R08 §2.6）}\}$$

每个 `return e`（及函数 / 闭包体尾返回表达式）须满足 $\text{Origin}(e) \subseteq \text{Legal}(\text{ret})$，否则报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；混入 Arena 派生局部令牌时报 **`E0328_ARENA_VIEW_ESCAPES_CALL`**（`R11 §4`）。由此直接导出：

1. 局部变量、局部定长数组 / 容器、语句级临时值、Arena 借用绑定、`gc` 路径见证根 `{w}` 一律不得作为返回视图源；
2. `own` 非视图形参落点为被调方所有，`Place` 非法；视图类型的 `own` 形参仍保留 `In`；
3. 按值传递的按位复制形参（`TrivialCopy`、纯视图或仅由视图与 `TrivialCopy` 字段组成的记录）落点为被调方副本，`Place` 非法；
4. 默认只读的 `UniqueMove` 形参与泛型默认只读形参落点为调用方位置，`Place` 合法；
5. **双轨借链 `reborrowParams` 的跨调用传播**：`FlowImpl` 记录所有视图形参到返回值与 `mut` 出参的借链流向边（`reborrowRet`、`reborrowDests`）；调用点按被调摘要将对应实参的 `Loan`（对 `IsExclusiveView` 实参另加自身 `loan:arg`）并入结果或 `mut` 出参。无 `FlowImpl` 的抽象 / 函数值 / `dyn` 调用按 `FlowContract` 保守将全部视图实参的借链并入结果与 `mut` 出参；
6. **自定义下标 `@operator("[]")` 返回视图**：当 `@operator("[]")` 返回类型 `Elem` 满足 `IsView(Elem)` 时，完全遵循本节与 §4.1 的 `FlowContract` + `FlowImpl` 溯源规则——`IsView(Self)` 时传播 `In(self)`；`¬TrivialCopy(Self) ∧ ¬IsView(Self)` 时传播 `Place(self)`（调用点 `c[idx]` 冻结宿主位置 `c`）；`TrivialCopy(Self) ∧ ¬IsView(Self)` 时 `self` 落点为被调方局部副本，`Place(self)` 不属于 `Legal(ret)`，试图返回借用 `self` 字段的内部切片在方法定义处报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
7. **异步函数**（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）：按值搬入帧的形参落点为异步帧，`Place` 非法；`mut` 形参虽为调用方位置（原地借用），本规范维持保守，不作返回视图源。

> **预留逃生舱**：签名级 `Origin` 标注（如 `-> str from haystack`）作为预留扩展机制未在现行版本启用，启用判据见附录 A §A.3。

### 3.4 写入 `mut` 位置的视图

视图可能经 `mut` 形参或 `mut self` 带出调用：

1. **两档去向**：`mut` 去向 $d$ 的合法令牌只收 `In` 与 `Static`——
   $$\text{Legal}(d) = \{\texttt{Static}\} \cup \{\text{In}(p_i)\} \cup \{\text{In}(\text{env})\}$$
   其中包含 $d$ 入口时已有的内容 $\text{In}(d)$；`Place` 一律不得流入 `mut` 去向（同时禁止自引用结构 `x.slice = x.buf.as_slice()`）。要把 `String` / `Vec` 的切片写进 `mut` 去向，须在调用点先取视图（如 `set(mut h, s.as_str())`）。外部不可用蓝图成员或 `import c` 外部调用产出的值带外部不透明令牌 `Ext`：既非 `Static` 也非 `In`，写进 `mut` 去向报 **`E0203`**，返回报 **`E0207`**；
2. **被调方不变式（`K1-I0`）**：在函数体内**任一程序点**与**每个出口**（正常、错误；`async fn` 另含取消），每个 `mut` 去向满足 $\text{Origin}(d) \subseteq \text{Legal}(d)$，每个返回值满足 §3.3。检查点涵盖一切改变去向 `Origin` 的操作：直接写入（含内部路径）、内层调用后的吸收（§4.2）、模式绑定写回。违反即在**混入点**报错：`mut` 去向报 `E0203`，返回报 `E0207`，Arena 局部令牌报 `E0328`，诊断附流动链；
3. `mut` 去向不享受 §3.2 的出口时序豁免：其寿命高于被调方一切局部，局部令牌一旦混入即违例；也不需要冻结到出口：`In` 与 `Static` 指向调用方存储，被调方无从释放；
4. **泛型体按“必然合法”检查**：泛型体只编译一份，须对一切实例化都成立；类型含类型形参的去向按“可能是视图”参与检查，字典模式只编译一份同样成立；
5. **调用方吸收**：调用后按 §4.2 吸收——凡实例化后类型满足 $\text{IsView}$ 的 `mut` 实参与 `mut self` 接收者，其 `Origin` 并入摘要中流向它的令牌映射。

例如 `fn set(mut h: Holder, s: str) { h.s = s }` 合法，调用 `set(mut h, t.as_str())` 后 `Origin(h) ∋ t`，若 `t` 先于 `h` 死亡即报 `E0202` / `E0203`；而 `fn bad(mut h: Holder, s: String) { h.s = s.as_str() }` 在被调方混入点即报 `E0203`（`Place(s)` 不得流入 `mut` 去向）。

### 3.5 语句级临时对象封锁

1. **非视图右值临时对象**：若实参或接收者是未绑定局部变量的非视图右值临时对象（如 `val r = get_name().as_str()`），该临时对象在当前语句出口（脱糖后的完整外层语句，[`R08 §4.7`](./08_ownership_and_borrowing.md)）销毁；所派生视图活跃区间超出该语句即报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（引导先绑定局部再取视图）。经函数调用吸收时同样适用：`Temp_stmt` 经 §4.2 并入寿命超出本语句的位置（新建绑定、已有绑定的 `mut` 去向或返回值）在调用点报 `E0207`。
2. **擦除位置上的 `own`**：对 `NeedsDrop` 的 `x` 写 `own x` 把值移交为语句级临时，`dyn` 借的是该临时，视图活跃区间超出语句报 `E0207`（如 `val d: dyn Show = own v`）；对 `TrivialCopy` 或视图写 `own` 是空操作（报 `W0203_REDUNDANT_OWN`，[`R08 §2.1`](./08_ownership_and_borrowing.md)），来源与不写 `own` 相同（`val d: dyn Show = own g` 仍借 `g` 本身 `PlaceRoot(g)`，合法）。
3. **`for` 头部迭代源临时值豁免**：`for` 语句头部迭代源表达式求值产生的临时值，其生命周期延伸覆盖整个 `for` 循环，在循环退出时按逆序销毁：`for x in mk()`、`for i, x in mk().enumerate()` 中 `mk()` 的结果在循环期间存活，元素位借用合法。

### 3.6 栈闭包逃逸（`E0205_STACK_CLOSURE_ESCAPE`）

含借用捕获的栈闭包 `fn[v](...)` 是视图（$\text{Origin}(c) = \{v, \dots\}$），服从全部视图封锁公理：不得 `return`、不得存入容器、不得赋给比源更长寿的绑定，违者报 **`E0205_STACK_CLOSURE_ESCAPE`**。

**零捕获豁免**：捕获清单为空的闭包在**构造点**可静态确证无借用，可直接 `return` 或存入宿主；离开构造点后按 §1.1 类型层规则保守对待。

---

## 4. 两层视图流摘要与调用方应用

### 4.1 两层摘要：`FlowImpl` 与 `FlowContract`

对可调用对象，**视图流摘要**是一组边 `t → d`：令牌 `t` $\in \{\texttt{In}(p),\; \texttt{Place}(p),\; \texttt{In}(\text{env})\}$，去向 `d` $\in \{\texttt{ret},\; \text{某个 } \texttt{mut} \text{ 形参或 } \texttt{mut self}\}$，含义是调用返回（含错误返回）后 `d` 处的视图**可能**引用 `t` 代表的存储。摘要分两层：

- **`FlowImpl(f)`**：从 `f` 脱糖后的带类型核心表示推导出的实际边集——对每个程序点维护各去向与局部绑定的令牌集合，内层调用按 §4.2 用其摘要更新，取全部出口处去向中出现的形参令牌；递归在调用图强连通分量上求最小不动点（初值空集、单调、格有限，必然终止）；泛型体只推导**一次**，实例化时丢弃去向非视图的边与映射为空的 `In`（保证视图流诊断不随泛型编译策略变化）。`FlowImpl` 是推导事实，随模块编译产物（`.jnsum`，`R05 §3`）产出，不回写 `.jni`、不进签名，产物同时记录“本函数已通过 `K1-I0`”；
- **`FlowContract(sig)`**：仅由签名决定，等于在某个与签名一致的实例化下合法的全部边——`In(p) → d`（`p` 类型可能含视图，含 `Self`、类型形参、关联类型）、`Place(p) → ret`（`p` 在某个实例化下落点为调用方位置）、`In(env) → d`（签名是函数值类型时）。

**定理 `K1-T1`**：对每个已通过 `K1-I0`（§3.4）的 Jenny 实现 `f` 及其所实现或转换到的签名 `sig`，恒有 $\text{FlowImpl}(f) \subseteq \text{FlowContract}(sig)$。因此 trait 实现、函数到函数值的转换以及具体类型擦除为 `dyn` 均无需另做摘要包含检查。

**调用点摘要选用规则**：

| 调用形态 | 选用摘要 |
| :--- | :--- |
| 直接调用具名函数（含跨模块 / `pub import` 重导出函数）、静态解析到具体类型的方法（含跨模块重导出类型的 `impl` 方法） | 目标的 `FlowImpl`（跨模块调用沿包模块图按拓扑序自底向上推导并注入被导入模块的 `FlowImpl`，`R05 §3`）；仅无 `.jn` 实现体的外部蓝图声明回退 `FlowContract` |
| 静态解析到未被覆盖的 trait 默认方法 | 默认方法体在 trait 定义处推导的单份 `FlowImpl`；体内经 `self` 调用的其他 trait 方法走 `FlowContract` |
| 经类型形参约束调用（泛型体内 `x.m()`）、`dyn` 方法、函数值（`fn` / `heap fn` / `gc fn`） | `FlowContract`；诊断注明“此处使用签名契约” |
| 未验证的外部目标（FFI 声明、`raw` 函数指针） | `FlowContract` 作为假设，属用户担保区（[`R06 §2.3`](./06_memory_model_and_axioms.md)），计入审计报告 |

**已接受后果**：同一被调函数直接调用时按 `FlowImpl` 可能被接受，改为经 `dyn`、函数值或类型形参约束调用时按 `FlowContract` 可能被保守拒绝。

### 4.2 调用方应用

设调用点选用摘要 $\Sigma$（§4.1），实参 $a_p$ 对应形参 $p$。

**令牌映射**：

- `In(p)` $\mapsto \text{Origin}(a_p)$；实例化后 $\neg\text{IsView}(\text{Type}(a_p))$ 时为空；`In(env)` $\mapsto$ 被调闭包值的 `Origin`；
- `Place(p)` $\mapsto \text{PlaceRoot}(a_p)$，按 §2 路径规则在调用方一侧求值：
  - $a_p$ 只经所有权边到达：取其根变量（或调用方自己的形参令牌）；
  - $a_p$ 是非视图右值临时值：取 `Temp_stmt`；
  - $a_p$ 的根是 Arena 借用绑定或经 Arena 直接访问：取相应局部令牌；
  - $a_p$ 的路径穿过 `gc`：同步调用的 $\Sigma$ 中确有 `Place(p) → d` 边时报 **`E0215`**（调用点变体），因此 `len(g.items)` 等不流出视图的调用不受影响；计算 `async` 调用的 `FrameBorrows` 时取调用方见证锚定根 `{w}`（§1.1）。

**吸收**：

1. 返回值：$\text{Origin}(\text{结果}) = \{\texttt{Static}\} \cup \bigcup_{(t \to \text{ret}) \in \Sigma} \text{map}(t)$；
2. `mut` 去向：对 $\Sigma$ 中每条 `t → d`，若实例化后 $\text{IsView}(\text{Type}(a_d))$，则 $\text{Origin}(a_d) \mathrel{\cup}= \text{map}(t)$（含 `IsView` 的 `mut self` 接收者）；
3. 吸收后立即检查调用方自身的 `K1-I0`（当 $a_d$ 是调用方的 `mut` 去向或将被返回时）与 §3 寿命公理；`Temp_stmt` 混入寿命超出本语句的位置时报 `E0207`（§3.5）。

**哪些出口需要吸收**：`FlowImpl` 汇总被调方全部出口的去向内容，调用方在调用后仍继续执行的每条路径上应用：

| 被调方出口 | 返回值 | `mut` 去向 |
| :--- | :--- | :--- |
| 正常返回 | 吸收 | 吸收 |
| 错误返回（调用方 `catch`、`??`，或以 `?` 继续传播） | 无视图结果 | **吸收**：被调方在错误出口前写入 `mut` 去向的视图仍在其中 |
| `async fn` 取消（`v0.4`） | 无 | 吸收：`mut` 实参是原地借用，被调方已直接写入调用方位置 |
| 故障（开发配置终止进程；生产配置拆除所在隔离单元） | — | 不需要：该单元之后不再执行 |

### 4.3 生成器 `YieldOrigin(iter_fn)` 并集与 `LocalFrame(iter_fn)` 逃逸分工

对用户 `iter fn`（[`R01 §6.2`](./01_declarations_expressions_and_control_flow.md)），视图流引擎在定义体汇总全部 `yield` 站点的来源并集，记入 `FlowImpl` 的 `ret` 通道作为 **`YieldOrigin(iter_fn)`**（跨模块沿 `.jnsum` / 依赖闭包拓扑序传递）：

- **源自形参或静态（`In(p)` / `Place(p)` / `Static`）**：调用点按 §4.2 映射到调用方实参（例如 `pub iter fn split_byte(s: str, sep: u8) -> str` 推导 `YieldOrigin = { In(s) }`，则 `for seg in split_byte(line, 44u8) { return seg }` 在 `line` 为入参时合法通过，在 `line` 源自局部 `String` 时精确报 `E0207`）；若 `YieldOrigin` 含 `In(p)` 或 `Place(p)` 且对应实参路径穿过 `gc` 共享边，调用点按 [`R13 §8.1`](./13_gc_and_managed_heap.md) 静态报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**；
- **源自 `iter fn` 自身局部帧（`LocalFrame(iter_fn)`）**：允许在 `iter fn` 定义体内 `yield` 局部视图，并在调用方 `for` 循环体内只读消费；但严禁逃出当次 `for` 块寿命，逃逸时按 §3 精确分流：
  1. 赋给块外更长寿变量、存入结构体字段或容器：按 §3.1 报 **`E0203_VIEW_STRUCT_ESCAPE`**；
  2. 经块尾表达式含块内局部令牌流入外层绑定：按 §3.2 报 **`E0202_VIEW_INVALIDATION`**；
  3. 经 `return` 或函数尾返回：按 §3.3 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。

---

## 5. 与 `R08` 的边界及规范性正反例语料

### 5.1 与 [`R08`](./08_ownership_and_borrowing.md) 的边界

- 冻结状态 `FrozenByView(s)` 的**状态机条目**定义在 [`R08 §3`](./08_ownership_and_borrowing.md)（σ 的取值域）；**何时进入冻结**（$\text{Live}$ 计算、冻结触发条件与块出口拦截）定义在本章 §3.2——两章通过该状态名耦合，修改任一侧须同步复审另一侧；
- 借用绑定（[`R08 §4`](./08_ownership_and_borrowing.md)）可作为中转视图源：绑定 $b$ 上派生的视图经 $b$ 溯源至宿主，适用本章全部封锁公理。

### 5.2 规范性正反例语料

以下全部示例均为可独立机检的完整模块：正例零诊断通过，反例块以 `expect=CODE` 锁定精确诊断码。

#### 5.2.1 正例：单源直通、精准 `FlowImpl`、零捕获闭包直返与出口同点死亡

```jenny
fn slice_head(s: str) -> str {
    return s
}

fn pick_first(a: str, _b: str) -> str {
    return a
}

fn make_temp() -> String {
    return String.from_str("temp")
}

// 1. 零捕获闭包在构造点豁免，可直接返回（§1.1 / §3.6）
fn make_inc() -> fn(i64) -> i64 {
    return fn(x: i64) -> i64 {
        return x + 1
    }
}

// 2. 视图与源同点死亡（§3.2 出口时序：先结束 v 的 Live，再析构 s）
fn first_byte(s: String) -> u8 {
    val v: str = s.as_str()
    return v.byte_at(0)
}

fn demo_views_positive() -> i64 {
    val text: String = String.from_str("hello")
    // 3. 单源直通：Origin(head) = {text}
    val head: str = slice_head(text.as_str())
    // 4. 直接调用使用 FlowImpl(pick_first) = { In(a) -> ret }，不绑架无关临时实参
    val kept: str = pick_first(text.as_str(), make_temp().as_str())
    val inc: fn(i64) -> i64 = make_inc()
    val b: u8 = first_byte(String.from_str("abc"))
    return head.len() + kept.len() + inc(b.as<i64>())
}
```

#### 5.2.2 反例：经函数值按 `FlowContract` 保守并入 `Temp_stmt`（`E0207`）

```jenny expect=E0207
fn pick_first(a: str, _b: str) -> str {
    return a
}

fn make_temp() -> String {
    return String.from_str("temp")
}

fn bad_contract_temp(f: fn(str, str) -> str, a: str) -> i64 {
    val r: str = f(a, make_temp().as_str())
    return r.len()
}
```

#### 5.2.3 反例：视图活跃期内修改源容器（`E0202`）

```jenny expect=E0202
fn bad_mutate_frozen_vec() -> i64 {
    var v: Vec<i64> = Vec.new()
    v.push(1)
    val s: []i64 = v.as_slice()
    v.push(2)
    return s[0]
}
```

#### 5.2.4 反例：视图逃逸入堆（`E0203`）

```jenny expect=E0203
struct HeaderView {
    name: str,
}

fn bad_view_in_heap(s: str) -> heap HeaderView {
    return new heap HeaderView { name: s }
}
```

#### 5.2.5 反例：返回局部源视图（`E0207`）

```jenny expect=E0207
fn bad_return_local_view() -> str {
    val local: String = String.from_str("local")
    return local.as_str()
}
```

#### 5.2.6 反例：含借用捕获的栈闭包逃逸（`E0205`）

```jenny expect=E0205
fn bad_closure_escape() -> fn(i64) -> i64 {
    var n: i64 = 1
    return fn[mut n](x: i64) -> i64 {
        n += x
        return n
    }
}
```

#### 5.2.7 反例：路径级冻结——覆盖根之下视图指向存储（`E0202`）

```jenny expect=E0202
struct BoxHolder {
    ptr: heap String,
}

fn bad_path_freeze() -> i64 {
    var holder: BoxHolder = BoxHolder { ptr: new heap String.from_str("hi") }
    val sv: str = holder.ptr.as_str()
    holder.ptr = new heap String.from_str("x")
    return sv.len()
}
```

#### 5.2.8 反例：字段覆写不解除视图冻结（`E0202`）

```jenny expect=E0202
struct NamedBox {
    name: String,
}

fn bad_field_overwrite_freeze() -> i64 {
    var box_val: NamedBox = NamedBox { name: String.from_str("old") }
    val nv: str = box_val.name.as_str()
    box_val.name = String.from_str("new")
    return nv.len()
}
```

#### 5.2.9 反例：模式借用绑定存活期改写宿主（`E0202`）

```jenny expect=E0202
struct Payload {
    size: i64,
}

enum Packet {
    Data(heap Payload),
    Empty,
}

fn bad_mutate_matched_host() -> i64 {
    var pkt: Packet = Packet.Data(new heap Payload { size: 4 })
    var out: i64 = 0
    match pkt {
        Packet.Data(payload) -> {
            pkt = Packet.Empty
            out = payload.size
        }
        Packet.Empty -> { out = 0 }
    }
    return out
}
```

---

## 附录 A：能力对照与补救通道阶梯

> **定位**：评估无显式生命周期参数（`'a`）的表达力边界，以及未来是否启用签名级 `from` 契约收窄标注（`-> str from haystack`）的决策参考档案。移除 `'a` **零安全性损失**（§3 五条公理完全保全），所有差异仅表现为抽象边界上的保守误拒；补救通道是一架分层阶梯，运行期借用是针对真动态别名的末位通道而非修补静态契约缺口的首选。

### A.1 与 Rust 显式生命周期（`'a`）的七项能力对照

| Rust `'a` 能力 | Jenny 现行机制（§2、§3.3、§3.4、§4.1、§4.2） | 实际能力边界与损失程度 | 补救通道 |
| :--- | :--- | :--- | :--- |
| **① 直接调用（含跨模块）的“返回值 / `mut` 去向借自哪个参数”**（`fn first<'a>(x: &'a str, y: &str) -> &'a str`） | 直接调用具名函数、具体类型方法、未被覆盖的 trait 默认方法（含同包 / 源码可见跨模块重导出调用）一律使用 **`FlowImpl(f)`**（§4.1）：编译器自动推导精确边集 `{ In(x) → ret }`，调用点仅吸收 `Origin(x)`，`y` 不被冻结 | **✅ 零损失（且零生命周期标注）** | — |
| **② 抽象分派与纯接口边界的多源选择**（经 `dyn Trait`、`fn(...)` 函数值、`T: Trait` 泛型约束调用，或无 `.jn` 实现体的外部 `.jni` 声明） | 目标实现体编译期不唯一或不可见，回退使用签名契约 **`FlowContract(sig)`**（§4.1）：签名中所有合法边（`In(p) → d`、`Place(p) → ret`）保守并入，无关视图形参 / 借用源连带冻结 | **△ 仅在抽象 / 无源码边界有保守误拒** | R0 拆行 / R1 拥有值 / R2 `from` 收窄 `FlowContract` |
| **③ 分离编译与 `.jni` 契约完整性** | 两层分离：表面 `.jni` 保持零生命周期标注；`FlowImpl` 随模块编译产物 `.jnsum` 沿包依赖图按拓扑序自底向上推导并注入调用方（§4.1、`R05 §3`），任意通过 `K1-I0` 的实现满足 $\text{FlowImpl}(f) \subseteq \text{FlowContract}(sig)$（定理 `K1-T1`） | **✅ 包内 / 源码依赖零损失**；仅预编译无源码二进制库或动态分派受限于 `FlowContract` | R2 `from` 标注（仅当需在 `.jni` / `trait` 显式收窄 `FlowContract` 时） |
| **④ 写入 `mut` 形参 / `mut self` 的跨参数视图注入**（`fn set<'a>(h: &mut Holder<'a>, s: &'a str)`） | §3.4 + §4.1 完整建模 `t → d`（$d \in \{\text{ret}, \text{mut } p_i, \text{mut self}\}$）：`In(s) → h` 经 `FlowImpl` / `FlowContract` 自动并入调用方 `Origin(h)`，且严禁 `Place(p) → mut d`（防自引用悬垂） | **✅ 已内建支持**（仅多视图形参走 `FlowContract` 时保守并集） | R2（若未来扩展至 `mut` 去向契约收窄） |
| **⑤ 多视图字段不同寿命的结构体（`Ctx<'a, 'b>`）** | 结构体实例的 `Origin` 为根级并集，无逐字段独立寿命参数，整体冻结到最短源 | **❌ 部分损失（保守误拒）** | R3 字段级 Origin / R4 Arena 域化 |
| **⑥ 高阶生命周期多态 HRTB（`for<'a> Fn(&'a str) -> &'a str`）** | §1.1 参数层规则 + `FlowContract(fn)`（`In(p) → ret`）覆盖“传入局部源、返回同源切片”的常见回调；“返回可反复用于不同短寿命源的含捕获闭包”受 `E0205` 限制 | **△ 常见回调用途已覆盖**；极少数高阶工厂模式受限 | R0 / R5 运行期借用 |
| **⑦ outlives / 型变（`'a: 'b`、协变）** | 视图通过 `Origin` 集合包含关系 $\text{Origin}(e) \subseteq \text{Legal}(d)$ 判定寿命，无需型变演算；Arena 采用无品牌运行期校验胖指针（`R11`） | **✅ 基本无损失** | — |

### A.2 补救通道阶梯

静态失败必须严格区分两类：**I 类 = 客观安全但签名契约 `FlowContract` 或根级并集表达不出**（②⑤属此类）；**II 类 = 真运行期动态别名 / 图结构**（运行期索引、条件别名、图遍历游标）。对 I 类付运行期税是错配，运行期借用的设计本位是 II 类（[`R06 §2.3`](./06_memory_model_and_axioms.md)）。

| 通道 | 收益 | 代价 | 适用边界 |
| :--- | :--- | :--- | :--- |
| **R0 静态轨道内重构**（拆行绑定临时值、改为直接调用以命中 `FlowImpl`） | 零运行期成本、零新语法、保持全部静态保证 | 调用点需拆行或避免不必要擦除为 `fn` / `dyn` | 语句级临时封锁（§3.5）、被 `FlowContract` 误拒的局部调用 |
| **R1 返回拥有值**（`String` / `Vec<String>` 替代视图） | 绝对安全、跨任意抽象 / 线程边界、零借用耦合 | `String` `0b01` 态 RC retain $O(1)$，`sub_string` 拷贝 $O(n)$ | 结果需长于源、跨线程 / 异步投递、`split` 类 API |
| **R2 签名级 `from` 契约收窄标注**（`-> str from haystack`，预留未启用） | **精准收窄 `FlowContract(sig)`**：在 `trait` 方法签名、`fn(...)` 类型、`.jni` 外部接口上显式裁剪无关形参的 `In(p) / Place(p) → ret` 边；非信任标注，定义处须校验 $\text{FlowImpl}(f) \subseteq \text{FlowContract}_{\text{from}}(sig)$ | 规范与检查器各增一条 `FlowContract` 过滤与校验规则 | **仅 ②（`dyn` / 函数值 / 泛型约束 / 纯 `.jni` 边界的多源选择）**；普通直接调用已由 `FlowImpl` 解决 |
| **R3 字段级 `Origin` 精度** | 消除 ⑤ 中同一结构体内长短视图字段互相绑架 | 编译器须将绑定 `Origin` 从集合升格为字段路径树，复杂度显著上升 | ⑤；暂不启用，视真实语料需求评估 |
| **R4 Arena 域化**（`BumpArena` / `arena` 族，`R11`） | 将节点间不同寿命转为同域批量寿命；运行期代际校验胖指针离开 `IsView` 家族 | 分配策略变为整域释放 | ⑤ 的解析器 AST / IR 图等复杂互指结构 |
| **R5 运行期借用**（`rcheck` / `borrow T` / `handle(own) T` / `handle T`，`R12`） | 可表达静态不可判定的动态图与条件别名 | 运行期计数 / 代际校验开销、可恢复级故障风险 | **II 类专属**；严禁用于修补 I 类静态契约缺口 |

误拒发生时的推荐处置次序：**R0 → R1 → R2（若未来启用）→ R5 兜底**；R3 / R4 为结构性解。

### A.3 启用 `R2`（`from` 标注）的定量判据与 Arena 边界注记

1. **唯一定量判据**：因直接调用与同包跨模块调用已由 §4.1 的 `FlowImpl` 自动精确求解，仅统计**必须走 `FlowContract` 的抽象 / 接口边界**（`trait` 方法、`dyn Trait`、函数值 `fn`、泛型约束调用、无实现体的外部 `.jni`）上因 `FlowContract` 保守并集导致的真实误拒频率：
   - 若此类误拒在标准库与基准语料中罕见，或经 R0（拆行绑局部）即可自然消解，则 `from` 标注继续保持预留未启用状态，维持表面语法零生命周期标注；
   - 仅当 `trait` 接口设计（如词法分析器 / 切片器 trait）因 `FlowContract` 将无关上下文参数并入返回视图而大面积无法实现时，才启用 `R2` 作为 `FlowContract` 的显式收窄修饰符。
2. **关于 `from` 标注“第二动机”的演进边界与非信任原则**：早期设计曾探讨将 `from` 同时用作 Arena 运行期校验消除的跨函数从属标注（L0 局部推导 / L1 签名级从属 / L2 字段级锚定），并确立了三条通用标注设计原则——① **非信任校验**（定义处必校验实现体满足声明，虚假标注即编译错误）；② **安全默认回退**（静态推不出时走安全显式轨或报错 `E0329`，不静默跳过检查）；③ **消除率须实测进 `--ai-json` 指标**。随着现行 Arena 体系确定采用**无品牌运行期校验胖指针 + 后端纯优化消除**（`R11 §4`），Arena 域内引用不再设立签名级域标注，与栈视图的 `from` 彻底脱钩；上述非信任校验原则仍在未来若启用 `R2` 视图 `from` 收窄时继续适用。
