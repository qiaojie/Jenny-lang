# 第 08 章：所有权、参数三态、σ 状态机与借用绑定演算（Ownership & Borrowing）

> **短代号**：`R08` ｜ **所属篇**：第二篇 · 所有权与内存模型 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：类型所有权特征四分法、参数传递三态、显式存储边界与顶层解引用 `*e`、方法接收者适配、形参落点表、σ 所有权状态机、LIFO 两阶段析构、位置级规则、`drop x` 与析构钩子、位置的形成、借用绑定演算与借用区间表的唯一权威正文；异步并发衔接条目随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：内存模型公理层见 [`R06`](./06_memory_model_and_axioms.md) 与 [`R07`](./07_storage_classes.md)，视图与 `Origin` 溯源见 [`R09`](./09_views_and_origin.md)，动态存储域与托管堆见 `R10`–`R13`，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 类型特征四分法与视图谓词

编译器对每个类型 $\tau$ 静态推导以下特征，全部按字段结构递归判定，零用户标注：

| 特征 | 定义 | 典型成员 |
| :--- | :--- | :--- |
| $\text{TrivialCopy}(\tau)$ | 纯位模式，按位拷贝即语义拷贝，无析构义务（且未定义用户 `drop` 钩子） | 标量、`bool`、`char`、定长数组 `[N]i64`、纯标量 `struct`、弱柄 `handle T`、`gc(weak) T`、`arena` 族胖指针 |
| $\text{UniqueMove}(\tau)$ | 含唯一所有权资源，**或定义了用户 `drop` 钩子**（即使字段全是标量，按位复制会让钩子执行两次）；移动必须显式写 `own`，赋值即转移 | `heap U`、`Vec<T>`、`SlotBuf<T>`、`handle(own) T`、`borrow T`、`borrow(mut) T`、`BumpArena`、含 `heap U` 字段的 `struct` |
| $\text{SharedValue}(\tau)$ | 赋值自动 `retain` 共享拷贝（不触发 `E0211`），`own` 为零计数移动 | `String`、`gc T`、`shared(mode) T`、`shared(mode, weak) T` |
| $\text{NeedsDrop}(\tau)$ | $\text{UniqueMove}(\tau) \lor \text{SharedValue}(\tau) \lor$ 定义了用户 `drop` 钩子 | 上两类的并集加自定义 `drop` |

三特征互斥判定：$\text{NeedsDrop} \supseteq \text{UniqueMove} \cup \text{SharedValue}$；一个类型不可同时满足 $\text{UniqueMove}$ 与 $\text{SharedValue}$。

**泛型形参判定**：在泛型定义处，对无约束的类型形参 `T` 按最保守假设判定（`UniqueMove ∧ NeedsDrop`，且可能是视图），复制报 `E0211`；内建标记约束 `<T: NonView>` / `<T: Boxable>` / `<T: TrivialCopy>` / `<T: SharedValue>` / `<T: UniqueMove>` / `<T: ArenaStorable>` / `<T: Send>` / `<T: Sync>` 按约束放行对应操作（其中 `Boxable`、`TrivialCopy`、`SharedValue`、`ArenaStorable`、`Send`、`Sync` 均自动蕴含 `NonView`）。完整规则见 `R03 §4`。

**视图与四特征正交**：视图谓词 $\text{IsView}(\tau)$（`str`、`[]T`、`mut []T`、栈 `dyn` / `mut dyn`、栈闭包、含视图字段的聚合类型）完整规则见 [`R09 §1`](./09_views_and_origin.md)。只读视图赋值按位复制得到同源新视图（`Origin` 不变），**视图不属于 $\text{TrivialCopy}$ / $\text{UniqueMove}$ / $\text{SharedValue}$**；因此 `fn[copy v]` 不接受视图（报 `E0225_COPY_CAPTURE_NOT_COPYABLE`），捕获视图须写借用捕获 `fn[v]`。独占视图（`IsExclusiveView`）遵循 [`R09 §3.1`](./09_views_and_origin.md) 的 `Origin` + `Loan` 双轨模型。

---

## 2. 参数传递三态（意图维度）

Jenny 不设 `&T` / `&mut T` / `<'a>` 引用类型。函数签名通过参数模式声明**对实参的借用意图**；存储类型（`T` / `heap T` 等）与传递意图正交。

### 2.1 三态语义表与调用内求值进入序

| 声明 | 意图 | 调用处语法 | 对调用方变量的影响 | 前提条件 |
| :--- | :--- | :--- | :--- | :--- |
| `x: T` / `x: heap T`（默认） | 只读借用 | `f(x)` | 无。调用后 `x` 继续有效 | $\sigma(x) \in \{\texttt{Alive}, \texttt{Borrowed}, \texttt{FrozenByView}\}$ |
| `mut x: T` / `mut x: heap T` | 原地修改 | `f(mut x)`。全语言统一调用点原则：调用点写 `mut` 当且仅当形参声明为 `mut` 模式或从非独占位置隐式擦除至 `mut dyn`；已有独占视图值 `mut []T` / `mut dyn` 直接传给同类形参**不写 `mut`**，多写报 `E0106`；调用期独占预约由 `ParamMode == mut \|\| IsExclusiveView(paramTy)` 共同触发 | 调用期间独占借用，返回后恢复；`async` 调用见下文第 4 条 | $\sigma(x) == \texttt{Alive}$（无活跃视图、无其他借用） |
| `own x: T` / `own x: heap T` | 所有权移交 | `f(own x)`。`own` 是移交动词，只作用于**具名位置（绑定、字段、元素）上的 `NeedsDrop` 值**或未定泛型 `T`。临时右值（字面量、构造表达式、函数返回值）、`TrivialCopy`、视图（含把视图传给泛型 `own` 形参）不写 `own`，按值传递；判定按实参的存储分类，不按形参类型或语法形状。**多写的 `own`（写在 `TrivialCopy`、视图或临时值上）是空操作**：值照常复制或原地构造，具名位置仍是 $\texttt{Alive}$、之后照常可用，报警告 `W0203_REDUNDANT_OWN`；漏写仍报 `E0211`。擦除为 `dyn` / `heap dyn` 的位置同样适用（`NeedsDrop` 的值写 `own` 才产出语句级临时，[`R09 §3.5`](./09_views_and_origin.md)）。`mut` 实参传给 `own` 形参、`own` 实参传给非 `own` 形参报 `E0211` | `x` 置 $\texttt{Moved}$，之后使用报 `E0201` | $\sigma(x) == \texttt{Alive}$ |

> **调用点标注策略注记**：只读借用调用点不附加额外标注，仅 `mut` 与 `own` 显式书写；若后续实测 `E0201` 修复轮次（Heal@k）中位数超过 2，再重新评估调用点标注面。

**求值顺序与调用内进入序**：

1. **求值一律从左到右**：
   - 接收者表达式先于实参，实参按书写顺序求值（具名实参同样按书写顺序）；
   - 二元运算先左后右；
   - 复合字面量：书写初始化式按书写顺序先求值，省略字段的默认值随后按声明顺序求值（§3.2 构造事务）；
   - 覆写先求值右值、再定位左值（§3.1 第 7 条）；
   - `&&` / `||` / `??` 的短路语义不变。
2. **求值即进入**：接收者与每个实参在**自身求值完成时**立即进入相应状态——
   - 只读借用（含只读 `self`）进入 `Borrowed`；
   - `own` 实参置 `Moved`；
   - `mut` 接收者与 `mut` 实参先进入**只读预订**：冲突规则与 `Borrowed` 相同，允许其后的实参只读访问，拒绝 `mut` / `own` / 覆写。

   实参是可能含视图的值时，其 `Origin` 的根也在求值完成时进入 `Borrowed`，不论该值是裸视图还是名义类型，也不论是否带有用户 `drop` 钩子。其后的实参在求值中命中已进入状态的同根绑定时，按对应码拒绝：`own` 命中已借用或已移交报 `E0201`；`mut` 命中已借用或预订报 `E0106`；只读借用命中 `MutBorrowed` 报 `E0106` 变体。结构体字面量、元组字面量、数组字面量的同级字段以及枚举载荷按同一条处理：前面字段求值完成时，其 `Origin` 的根进入本次预约；后面的 `own` 命中报 `E0201`，`mut` 命中报 `E0106`。
3. **入口激活**：全部实参求值完毕后，把预订升级为 `MutBorrowed`。此时同根若仍有其他活跃借用或视图，报 `E0106` / `E0202`。`async` 调用的入口激活发生在调用点（实参打包入帧时）。
4. **`async` 调用的 `mut` 实参**（*随 `v0.4` [`C01 §1.3`](../candidate/01_concurrency_and_fiber.md) 生效*；[`R06 §9.1`](./06_memory_model_and_axioms.md) `A3`、`A7`）：原地借用——被调帧只保存调用方位置的地址，不复制入帧，任何出口都没有写回；独占区间从打包入帧起，到持有该借用的 `Fiber`（含经 `own` 移交后的新持有者）被消费或析构为止；目标位于 `async` 帧内时，帧地址恒定（`A7`）。区间内调用方对该位置的读、写、移交报 `E0106`。

**独占的适用范围**（`A3`）：σ 的 `MutBorrowed` 独占只在静态根与全所有权路径上成立。共享路径（经 `gc`、Arena、句柄）上的独占由对应存储类别的见证承担（`A9`，[`R07`](./07_storage_classes.md) 各卡第 7 行）。

据此：`v.push(v.len())`（实参在激活前已求值为 `isize` / `i64`）与 `f(a, a)`（双只读）合法；而 `p.extend(own p)`、`f(mut a, mut a)`、`f(mut a, a)`、`v.push_str(v.as_str())`、`f(p, replace(mut p))` 与 `p.foo(replace(mut p))` 一律拒绝。

### 2.2 `own` 传参的易主语义

`own` 传参是**根的易主**，不是“调用方先释放、被调方再获取”：

1. 不产生“先 `--` 后 `++`”的中间态——`own` 移交前后，被移交根的数量恒定（净零）；
2. 调用点之后，调用方绑定立即置 $\texttt{Moved}$；`heap T` 与托管引用实参对应栈槽的置 NULL **时机等于移交点**（不晚于其后第一个分配安全点）——`own` 移交即词法末次使用，满足不得提前置空的要求；
3. 被调方参数成为新根，在其作用域出口统一析构。

同一规则适用于 `return x` 与 `val y = own x`。

**死槽纪律**：

- (a) 置 NULL 仅适用于 $\texttt{Moved}$ 死槽；$\texttt{Alive}$ 绑定只有出口析构动作，不做置 NULL；
- (b) 置 NULL 不得早于任何 `Origin` 含该绑定的视图的 $\text{Live}$（`E0202` 已蕴含）；
- (c) 严禁把 `Moved` 槽推迟到块出口才置 NULL——在托管堆影子帧语义下，旧槽残留指针会被 GC 追踪，而新主可能已释放对象。

### 2.2.1 `new` 接管操作数

`new <类型头> <值>`（`R05 §6`）把操作数移交给新对象，但**不是普通传参**：普通只读传参对 `SharedValue` 会隐式 retain，`new` 不会。

1. `TrivialCopy` 值按位复制：`new heap i64 { 42 }`、`new heap n`（`n: i64`）；
2. 其余值一律须为**临时值**（记录字面量、类型构造、函数返回值，可原地构造）或显式 **`own`**：`new heap own p`，之后 $\sigma(p) := \texttt{Moved}$，漏写报 `E0211`；**不做隐式 retain**。本条覆盖 `UniqueMove`、`SharedValue`（共享值不能默认复制进新对象），也覆盖带自定义 `drop` 但不含唯一资源的 `NeedsDrop` 类型；
3. **跨存储域移入统一显式拆盒**：将 `p: heap T` 盒内内容移入其他存储域时，禁止隐式剥离 `heap` 写 `new <非 heap 头> own p`（不写 `*` 时因 `heap T` 不满足 `Boxable` 报 `E0515_TRAIT_BOUND_UNSATISFIED` 并提示改写为 `own *p`）；跨壳移入一律显式写 **`new <域头> own *p`**（如 `new gc own *raw`、`new handle own *raw`、`new shared own *raw`），复用 §2.3.1 的消费式拆盒 `own *p`：先分配新对象（此时内容仍在旧壳中，按旧壳既有根登记可达），再按位移入，最后释放旧壳（移入与释放之间不得有分配安全点，旧壳恰好释放一次）；
4. `new heap own p` 且 `p: heap T` 报 `E0306_NEW_REDUNDANT_HEAP_BOX`（已在堆上，无需重复装盒）；
5. 结果类型按定义处静态类型解释：泛型形参 `T` 不拆盒、不判重复装盒（`R02 §8`）。

### 2.3 显式参数存储类型铁律（`E0216`）

形参声明为 `T` 还是 `heap T`，实参必须严格匹配对应存储域；**严禁将 `heap T` 隐式脱壳擦除传给 `: T` 形参**（违者报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`）。

规则依据如下：

1. **指针与 pointee 是两个语义对象**：`heap T` 有身份（地址）、可重指向、自带壳的分配 / 释放事件，pointee 没有；隐式脱壳会使调用点无法分辨传入的是盒子还是内容；
2. **防止逐位置边界规则爆炸**：以“存储跨越永远显式”一条规则封死参数、赋值、`return`、容器元素、字段访问等全部位置，仅保留方法接收者一个受控例外（§2.5）；
3. **消除 `mut` 形参分派歧义**：`mut x: heap T`（可重指向壳）与 `mut x: T`（原地改内容）是两种不同 API，禁止隐式脱壳可杜绝二义性。

**唯一例外**：方法接收者 `p.method()` 允许在调用点自动脱壳一层（§2.5）；普通参数（含自由函数、闭包实参）无任何例外。对 `arena` 族胖指针：普通值 / 实参位置隐式脱壳同报 `E0216`（`@safe` 永不豁免，须写 `p.get()?` 或 `@safe` 下的 `*p`）；方法接收者位置优先解析胖指针内建闭集（`get`、`get_opt`、`get_mut`、`set`、`len`、`at`、`eq`、`clone`），非同名方法在 `@safe` 下允许 `p.m(...)` 与 `(*p).m(...)` 等价穿透（无 `@safe` 报 `E0329`），同名冲突报 `E0346` / `E0345` 时附 `(*p).m(...)` 提示。

### 2.3.1 显式顶层解引用 `*e`

跨壳显式访问整值使用前缀 `*`：`foo(*p)`（只读借出）、`bar(mut *p)`（可变借出）、`sink(own *p)` / `val x: T = own *p`（消费式拆盒）、`*p = rhs` / `*p op= rhs`（原位覆写）。`p.f` 与 `p.m()` 的后缀穿透不变（`(*p).f` 与 `p.f` 等价）。

1. **文法与结合**（[`R14 §1.5`](./14_grammar_reference.md) 第 2 级前缀、[`R14 附录 A`](./14_grammar_reference.md)）：`*p.f` 解析为 `*(p.f)`；`*h.get()?` 解析为 `*(h.get()?)`；`*mut p` 在语法层报 `E0105`（应写 `mut *p`）；`*own p` 解析为 `*(own p)`，`own p` 是消费右值而非位置，报 `E0211`（应写 `own *p`）；`drop *p` 语法层报 `E0105`（销毁盒子写 `drop p`，归还卫兵锁写 `drop g`）。
2. **可解引用的操作数**：`heap T`（含窄化后的 `heap? T`）、`borrow T`、`borrow(mut) T`（含 `heap fn`）、`@safe` 下的 `arena` 族（`R11 §4`），以及非空 **`gc T`**（含窄化后的 `gc? T`），`*e` 的类型是内层 `T`。其余一律报 `E0345` 并附定制修复提示：未窄化 `T?`（先窄化）、`handle` / `handle(own)`（写 `*(h.get()?)` / `*(h.get_mut()?)`）、`shared(mode)`（走 `.lock`）、`heap dyn P` / `gc dyn P`（无静态大小，直接写 `p` / `mut p`，替换对象请重绑）、非指针类型；对 `gc fn` 写 `*f` 试图借出栈 `fn(...)` 报 **`E0215`**（禁止跨 `gc` 产出栈视图载体）。`raw` 细则随 [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)。
3. **四种用法的规则**：
   - **只读借出 `foo(*p)`**：对 `heap` / `borrow`，位置即 `p` 的位置（`PlaceRoot(*e) = PlaceRoot(e)`，来源与冻结沿用 `p`）；内联临时卫兵 `*(h.get()?)` 的根是语句级临时，派生视图不得存入局部绑定或返回（`E0207`）；`T` 实现了 trait 时，`use_dyn(*g)` 可擦除为栈 `dyn P`。**对非空 `g: gc T`**：`foo(*g)` 属共享边借用，自动织入 `KA` 保活与 `KB` 读访问登记；若被调摘要从该形参流出视图则调用点报 **`E0215`**，且 `foo(*g)` 不得擦除为栈 `dyn P`（同报 `E0215`）。
   - **可变借出 `bar(mut *p)`**：对 `heap` / `borrow(mut)`，要求根绑定可写（`var` 局部、`mut` / `own` 形参；`val` 与默认只读形参报 `E0106`，同 §2.5 第 3 条矩阵 `mut self` 前提），且未被存活视图冻结（`E0202`）；`borrow T` 只读卫兵报 `E0106`；同一调用里 `f(mut *p, *p)` 同根冲突报 `E0106`。**对非空 `g: gc T`**：跨越 `gc` 共享边即具内部写权限（`val g`、默认只读形参、`@tls static` 均合法），自动织入 `KA` 保活与 `KB` 写独占登记（动态别名冲突报 `RUNTIME_BORROW_VIOLATION`；同调用静态同根 `f(mut *g, *g)` 报 `E0106`；被调摘要流出视图报 `E0215`）。
   - **消费式拆盒 `own *p`**：仅对拥有型 `heap T` 绑定（局部 `val` / `var`、`own` 形参、`some(own q)` 解出的 `q`）合法，语义同 §2.5 第 3 条的 `own self` 消费式解壳——内层 `T` 按值交给消费者，堆壳立即释放（不运行内层析构），`p` 置 $\texttt{Moved}$；之后再用 `p` 报 `E0201`。非拥有绑定（默认只读 / `mut` 形参）与 `borrow` 卫兵（只持借用锁，不拥有表项对象）报 `E0211`；结构性子位置 `own *s.b` 报 `E0214`；内层 `T` 为 `TrivialCopy` 时 `own` 是空操作（报 `W0203`，按位复制，`p` 仍可用）；`heap fn` 上 `own *p` 报 `E0211`。**对 `g: gc T`**：`own *g`（含 `for own x in own *g`）与模式载荷标 `own` 一律报 **`E0208_MOVE_OUT_OF_SHARED_GC`**（共享宿主不可拆盒移出）。可空盒拆盒写 `if p_opt is some(own q) { sink(own *q) }`。
   - **原位覆写 `*p = rhs`、`*p op= rhs`**：左值可以是 `*p`、`*p.next`、`*arr[i]`、`(*p).f`、`*h.get_mut()?` 与非空 `*g`（`g: gc T`）；严格按 §3.1 第 7 条先写后析构——先求值 `rhs`，再把旧内层按位移入 `__old` 并把新值写进**同一个盒槽 / 表项槽 / 托管对象槽**（壳、表项与托管对象地址不变），释放写侧临时卫兵，最后析构旧值；`rhs` 或 `get_mut()?` 提前退出时旧值仍在原槽、析构恰好一次。对 `heap` / `borrow(mut)` 写权限与冻结判定同 `mut *p`；对 `gc T` 不要求 `var g`，走 `KB` 写检查点并保持对象地址、`rc` 与弱表项不变。`heap dyn P` / `gc dyn P` 上写 `*d = …` 报 `E0345`。
4. **一般右值位置**（`val b: T = *e`、`return *e`、字段初值）：不引入局部借用引用——`TrivialCopy` 按位复制，`SharedValue` retain，`UniqueMove` 对 `heap` / `borrow` 报 `E0211`（提示 `own *p` 或直接传 `take(*p)`），**对 `gc T` 报 `E0208`**。借用绑定只由 §4.1–§4.3 的受控入口产生，`match *p { … }`、`if *p is Pat`、`for x in *p` 按对应入口处理；其中 `match *g` / `if *g is Pat`（`g: gc T`）产生受 `KA + KB` 保护的借用绑定，载荷标 `own` 报 `E0208`。
5. **模式被测位置**（顶层与嵌套位置——`some(...)`、变体载荷、结构体字段模式内——同等适用）：匹配存储 / 引用壳内的结构或变体模式须显式解壳或先取借用：
   - **`heap T`**：内层 `T` 与模式头同型但不写 `*`（`if p is Node { .. }`、`if opt is some(Node { .. })`）属隐式脱壳，报 **`E0216`**（提示写 `*p`）；内层类型与模式头异型（如 `heap Other` 配 `Node { .. }`）报 **`E0345`**；
   - **`arena` 族**：直接以结构 / 变体或非空字面量模式解构报 **`E0216`**（提示先经 `p.get()?` / `p.get_opt()` 取值，`R11 §4`）；
   - **`borrow T` / `borrow(mut) T`**：不写 `*` 直接匹配内层模式（含嵌套位置）报 **`E0345`**（提示写 `*g`）；
   - **`handle(own) T` / `handle T`（及 `gc` / `shared` / `raw` 壳）**：不自动脱壳，直接匹配结构 / 变体模式报 **`E0345`**（句柄提示先经 `h.get()?` / `h.get_mut()?` 取 guard 再写 `*g` 匹配，`R12 §2`）；
   - 匹配外层壳自身的写法不写 `*`：可空解包 `p_opt is some(q)` / `null`（被测类型是 `T?`）与 `dyn` 向下转型 `d is Impl(v)`（`R03 §2`）。
6. **`heap fn`**：`call_it(*p)` 向 `f: fn(...) -> R` 只读借出栈闭包视图（`Origin = PlaceRoot(p)`，受 `E0205` 保护）；`mut *p` 报 `E0106`，`own *p` 报 `E0211`，把 `*p` 绑定存储（`val f = *p`）报 `E0205`。
7. **丢弃型 `*e`**：表达式语句（含无期望类型的块尾，如语句位 `if c { *p1 } else { *p2 }`）中写出的 `*e` 无副作用，报警告 **`W0305_UNUSED_VALUE`**（`@safe` 不消警）；取值位置的 `*e` 不是丢弃型。
8. **指针 `==` 总则**（`R03 §1`）：存储 / 引用构造器类型的 `==` 只比较指针身份，比较内容写 `*a == *b`：`heap T` 的 `==` / `<` 报 `E0216`，guard `borrow T` / `borrow(mut) T` 报 `E0339`，主柄 `handle(own) T` 报 `E0339`（与弱柄判等写 `a.weak() == b.weak()`），弱柄 `handle T` 与 `arena` 族维持 C15 规范化身份比较；`gc T`（及 `gc? T`、`gc dyn`、`gc fn`）按底层托管指针身份满足 `Eq + Hash`（禁 `Ord`；与 `T` 混写报 `E0345` 提示 `*a == *b`），`gc(weak) T` 按 C15 规范化满足 `Eq`（禁 `Hash` / `Ord`）。

### 2.4 默认非空与空位优化

- 除弱柄 `handle T`、`gc(weak) T` 与 `arena` 族胖指针三类内建可空例外（[`R06 §7`](./06_memory_model_and_axioms.md)）外，不带 `?` 的 `T`、`heap T` 编译期强制非空（严禁赋 `null`）；
- `heap? T` 以全零地址 `0x0` 表示 `null`（`sizeof(heap? T) == 8B`，零额外开销），访问前必须经 `guard p != null else { … }` / `if p != null` / `p?.field ?? def` / `is some(...)` 窄化；
- 各类 `T?` 的空位编码策略统一见 `R02 §6` 与 [`R06 §7`](./06_memory_model_and_axioms.md)。

### 2.5 方法接收者：意图标注与存储适配（`E0216` 唯一例外）

1. **接收者只标意图、不标存储域**：方法只声明在值类型 `T` 上（`impl T`），接收者仅写 `self` / `mut self` / `own self`；禁止 `impl heap T`（为指针本身声明方法），杜绝 `p.foo()` 的分派歧义。不设接收者存储语法。
2. **调用点自动脱壳一层**：`v.m()`（`v: T`）与 `p.m()`（`p: heap T`）调用同一方法。脱壳位置唯一（接收者），且禁止 `impl heap T` 使方法分派零歧义，`own self` 语义由调用点存储唯一决定。
3. **三态 × 存储语义矩阵**：

| 接收者 | 实参：栈值 `v: T` | 实参：`p: heap T` | 实参：`g: gc T` |
| :--- | :--- | :--- | :--- |
| `self` | 只读借用栈值 | 只读借用 pointee（传 8B 指针）；调用期 $\sigma(p) = \texttt{Borrowed}$ | 优先匹配内建闭集 `{ weak, clone, eq, hash }`（`g.clone()` 仅 `retain` 返回 `gc T`，同名冲突报 `E0345` / `E0346` 附 `(*g).m(...)` 提示）；未命中则自动脱壳一层只读借用内层 `T`，自动织入 `KA + KB`（读登记）；摘要流出视图报 `E0215` |
| `mut self` | 原地改栈槽（要求 `var` + $\texttt{Alive}$） | 原地改 pointee（**同样要求可变绑定**：`var` 局部、`mut` 或 `own` 形参；默认只读形参与 `val` 上调用报 `E0106`，`heap dyn P` 同判；与同一绑定上写字段同口径）；调用期 $\sigma(p) = \texttt{MutBorrowed}$；方法体内 `self = ...` 重写 pointee 内容，**壳不可重指向**（需重指向时改用 `mut x: heap T` 形参的自由函数） | **跨越 `gc` 共享边即具内部写权限**：`val g`、默认只读形参、`@tls static` 均可调 `mut self`（`var` / `mut` 只约束重指向 `g = other`）；自动织入 `KA + KB`（写独占登记），动态别名冲突触发 `RUNTIME_BORROW_VIOLATION`；方法体内 `self = ...` 原位覆写对象槽、不重指向 `g` |
| `own self` | 按值移入，`v` 置 $\texttt{Moved}$ | **消费式解壳**：pointee 按值移入方法体，堆壳随即释放（`jn_free_box`），`p` 置 $\texttt{Moved}$ | **静态禁止，统一报 `E0211_IMPLICIT_MOVE_FORBIDDEN`**（对齐 `gc dyn` 与 `borrow` guard；托管对象由多方共享，不得经接收者消费移出） |

4. **消费式解壳的唯一性**：`heap T` 堆壳无其他所有者，pointee 被消费后壳必然且只能释放，语义被调用点存储唯一决定，因此无需接收者存储标注（若后续后端实测大对象拆盒移动拷贝成本不可接受，再另行评估扩展）。
5. **析构闭环同源**：`drop p`（`p: heap T`）即 `own self` 的消费式解壳（析构 pointee + 释放堆壳）；`heap T` 变量在词法作用域出口的自动析构亦为此同一动作（§3.2 LIFO 织入）。
6. **冻结交互**：宿主处于 $\texttt{FrozenByView}$ 时仅可调用 `self` 方法；`mut self` / `own self` 报 `E0202`。
7. **句柄与原生指针 `raw` 不参与自动脱壳，guard 透明投射成员**：
   - 第 2 条的自动脱壳只对 `heap T`（及托管引用 `gc T`）成立；**`handle(own) T`、`handle T` 与 `raw T` / `raw(mut) T`（含 `raw?` / `raw(mut)?`）均不脱壳**——对句柄值或原生指针直接写 `T` 的字段或非闭集方法（`h.id`、`h.m()`、`p.x`、`p.foo()`、`p?.x`）一律报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（句柄提示先调 `h.get()?` / `h.get_mut()?` 取 guard；原生指针提示在 `mask [Unsafe]` 内显式调用 `.read()` / `.write()`，禁止前缀 `*p` 报 `E0345`）；句柄自身的内建方法（`weak`、`get`、`get_mut`、`is_borrowed`、`take` 等）与 `raw` / `raw(mut)` 的封闭内建方法集（`addr`、`cast`、`as_const`、`offset`、`byte_offset`、`read`、`write`、`eq`、`hash`、`clone`，见 [`R17`](./17_builtins_registry.md)）不受此限；
   - **`borrow T`** 透明投射 `T` 的字段读取与 `self` 方法调用（调 `mut self` 报 `E0106`）；**`borrow(mut) T`** 在绑定自身具 `var` / `mut` / `own` 权限（`R12 §4`）时透明支持字段读写及 `self` / `mut self` 方法调用；
   - 经两种 guard 调用 **`own self` 消费方法一律报 `E0211`**：guard 只持表项借用锁，不得把表内对象移出。

### 2.6 物理层传参约定与形参落点表

**物理层传参约定**：

- `mut x: T`（栈值）：传调用方位置的地址；
- `own x: T`：按值移交（被调方析构）；`own x: heap T`：移交 8B 指针（被调方释放壳）；返回拥有值同规则；
- 默认借用不产生所有者：`UniqueMove` 与“内部地址须在调用期保持有效”的类型（含 `String` / `String?`，按 `const jn_str_t*` 只读指针传入，零计数，字符与栈槽均由调用方实参保活，使 `String` 擦除为 `dyn Trait` 后返回视图不会悬垂）传地址；`x: heap T` / `x: gc T` 传指针；`TrivialCopy` 可进寄存器；
- 不设额外传参关键字；要副本须显式拷贝或 retain。

**形参落点表（单一出处）**：形参落点决定被调方从形参非视图部分派生的视图借的是哪块存储（[`R09 §2`](./09_views_and_origin.md) 的 `Place(p)`），[`R09 §3.3`](./09_views_and_origin.md)、[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md) 与 `Fiber` 借用实参的判定均引用本表：

| 落点 | 形参 | `Place(p)` 指向 |
| :--- | :--- | :--- |
| **调用方位置** | 同步函数：默认只读的 `UniqueMove` 值与须保持地址的类型（含 `String` / `String?`，按只读地址 `const jn_str_t*` 传入，字符与调用方实参槽均在调用期保活，支持擦除为 `dyn Trait` 后安全返回视图）、`heap T`、`gc T`、`mut` 形参、泛型默认只读形参；`async fn`（`v0.4`）：默认只读、按指针传入者（`heap T` 等）与全部 `mut` 形参（原地借用，§2.1 第 4 条） | 调用方的实参位置 |
| **被调方副本** | 默认只读、按位复制的 `TrivialCopy`（`i64`、`[N]u8`、平凡结构体、`arena T`）以及纯视图或仅由视图与 `TrivialCopy` 字段组成的记录（[`R09 §3.1`](./09_views_and_origin.md)） | 被调方的副本，出口即失效 |
| **异步帧**（`v0.4`） | `async fn` 中按值搬入帧的默认只读形参：`String`、> 16B 值（位模式副本，调用方仍是所有者） | 被调帧内的存储，帧随完成释放 |
| **被调方所有** | `own` 形参 | 被调方拥有，出口析构 |

只有落点为“调用方位置”的 `Place(p)` 能流出函数（[`R09 §3.3`](./09_views_and_origin.md)）。

---

## 3. 所有权状态自动机与析构

对任意满足 $\text{NeedsDrop}(\tau)$ 的局部绑定 $x$，编译器在 CFG 每个程序点维护：

$$\sigma(x) \in \{\texttt{Alive},\; \texttt{Borrowed}(k),\; \texttt{MutBorrowed}(k),\; \texttt{FrozenByView}(s),\; \texttt{Moved}\}$$

其中 $k$ 为借用者标识（参数、绑定或闭包），$s$ 为视图变量（[`R09`](./09_views_and_origin.md)）。

**不可达代码不进状态机**：块内终止语句（`return`、`raise`、`break`、`continue`、返回 `never` 的调用，`R01 §1`）之后的同层语句是静态不可达代码，$\sigma$ 的转移与借用状态机不遍历它们——其中的移动、借用、`own` 不产生 `E0201` / `E0202` / `E0211` 等所有权与借用诊断；名字解析与类型检查照常执行。

### 3.1 状态转移规则

1. **初始化**：`val x = ...` / `var x = ...` $\Rightarrow \sigma(x) := \texttt{Alive}$；
2. **只读借用传参 `f(x)`**：调用期间 $\texttt{Borrowed}(f.x)$，返回后恢复原状态；
3. **可变借用传参 `f(mut x)`**：要求 $\texttt{Alive}$；调用期间 $\texttt{MutBorrowed}(f.x)$，返回后恢复 $\texttt{Alive}$；`async` 调用的区间见 §2.1 第 4 条；
4. **所有权消费**（`f(own x)` / `val y = own x` / `return x` / 字面量字段初始化 `Pair { a: own p }`）：要求 $\texttt{Alive}$ 且绑定拥有其值，之后 $\sigma(x) := \texttt{Moved}$，本作用域出口不再析构。**非拥有绑定**（默认只读形参、`mut` 形参、借用绑定、静态绑定 `static` / `@tls static`）出现在不写 `own` 的消费位置（`return x`、字段初始化 `Pair { a: x }`）时，按特征分流：
   - `TrivialCopy` 按位复制；
   - `SharedValue` retain 复制；
   - 视图按位复制，按 [`R09 §3.3`](./09_views_and_origin.md) 检查返回溯源；
   - `UniqueMove` 报 `E0211` 绑定变体，修复建议提示改 `own` 形参或显式 `clone()`。

   对非拥有绑定**显式写** `own x`，一律报 `E0211` 绑定变体；
5. **独占 / 共享分流（`E0211_IMPLICIT_MOVE_FORBIDDEN`）**：
   - $\text{UniqueMove}(\tau)$：写 `val y = x`（无 `own`）静态拒绝；
   - $\text{SharedValue}(\tau)$：写 `val y = x` 自动织入 `retain` 拷贝，$\sigma(x)$ 保持 $\texttt{Alive}$；
6. **分支汇合（φ-Join）**：若 then 分支末 $\sigma(x) == \texttt{Moved}$ 而 else 分支末为 $\texttt{Alive}$，编译器在 else 块末尾静态补齐 `drop(own x)`，汇合后统一为 $\texttt{Moved}$（零运行期 drop flag）；循环回边上消费循环外变量且未在回边前重赋 $\texttt{Alive}$ 的，报 `E0201_USE_AFTER_OWN`；
7. **覆写三步自赋值安全协议**：对 `var x`（$\text{NeedsDrop}$）执行 `x = rhs`，以及字段 / 下标左值 `p.a = rhs` / `v[i] = rhs`（先决条件见 §3.3）、前缀解引用左值 `*p = rhs` / `*p.next = rhs` / `(*p).f = rhs` / `*h.get_mut()? = rhs` / `*g = rhs`（§2.3.1：写进同一个盒槽 / 表项槽 / 托管对象槽，壳、表项与托管对象地址不变），严格按先写后析构执行：
   - ① 先求值 `val __tmp = rhs`（若 `rhs` 通过 `own x` 消费了左值，此时 $\sigma(x)$ 已为 $\texttt{Moved}$）；右值中借用产生的临时守卫随各子表达式结束；
   - ①′ **定位左值**：求值左值的根、内建 guard 调用、下标与最终地址（§3.5），不含写入；此后到写入完成不运行用户代码、不分配。左值经共享路径时，在此获取并检查写侧见证（`A9`；O 取左值路径最后一条共享边进入的对象），右值中对同一对象的读借用已经结束，不会与写检查自冲突；定位或检查失败时只展开 `__tmp` 与已获取的左值临时，不写目标；
   - ② 若 $\sigma(x) == \texttt{Alive}$，把旧值按位移入第二个临时 `__old`，再把 `__tmp` 写入位置；否则直接写入。两次按位移动之间不运行用户代码。之后置 $\texttt{Alive}$；
   - ③ 释放定位左值时产生的写侧临时守卫；若有 `__old`，析构它（`drop(own __old)`）。

   上述协议同时保证 `s = s.sub_string(...)`（右值借用左值）零 UAF 与 `s = f(own s)` 零二次释放；`p.a = p.b` 按先算右值安全，`p.a = p.a` 由 `E0211` 拦截。旧值的析构钩子运行时，被覆写的位置已持有完整新值（§3.2 完整性公理）；钩子中发生故障，只展开 `__old`。局部变量的覆写外界不可达，实现可按“如同”规则原地析构。

   **自定义类型复合赋值 `lv op= rhs` 的单位置受控求值与先写后析构协议**：对定义了二元 `@operator("op")`（`op` $\in \{+, -, *, /, \%\}$）的自定义类型 `T`，仅当该算符接收者为默认只读借用 `self` 且返回类型为 `T` 时允许使用 `lv op= rhs`（若接收者声明为 `own self`，调用点写 `lv op= rhs` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**，须显式写 `lv = (own lv) op rhs`）。作为相对于普通赋值“先右后左”的受控例外，`lv op= rhs` 按三步执行：（1）校验左值根可变（否则报 `E0106`），从左到右求值 `lv` 的根与下标子表达式**恰好一次**，并对左值建立只读借用 `*p`；（2）求值 `rhs`（允许 `rhs` 只读访问同一对象，如 `v += v`）并调用 `val __new: T = (*p).<op_method>(rhs)`，随后立即结束第 1 步的只读借用（若中途错误或故障退出，`*p` 完好未动）；（3）检查位置 `p` 无其他活跃视图或借用绑定冻结（否则报 `E0202`；共享路径在此获取写侧见证，因读借用已结束无自冲突），**先将 `*p` 旧值按位移入隐藏临时 `__old`、把 `__new` 写入 `*p`（两次按位移动间不运行用户代码、无分配安全点），最后释放写侧临时守卫并析构 `drop(own __old)`**，完整守恒 §3.2 完整性公理。
8. **视图冻结进出（`FrozenByView`）**：视图创建时其 $\text{Origin}$ 源进入 $\texttt{FrozenByView}$（触发条件与 $\text{Live}$ 计算见 [`R09 §3.2`](./09_views_and_origin.md)），视图的 $\text{Live}$ 结束时恢复 $\texttt{Alive}$（多视图共源时，全部视图的 $\text{Live}$ 均结束后方恢复）；冻结期允许默认只读借用，拒绝 `mut` / `own` / 重赋值（`E0202`）。
9. **静态绑定只读非拥有**（[`R07 §9`](./07_storage_classes.md) 第 2、7 行）：`static` 与 `@tls static` **统一按只读非拥有绑定处理**，无论经本地名、成员导入还是模块限定（跨包或同包兄弟模块）访问均同判：
   - 整体赋值、字段赋值、调用 `mut self` 方法或作 `mut` 实参 / `mut` 捕获，报 **`E0106`**（变体 `E0106_STATIC_BINDING_MUT_BORROW`）；**`gc` 共享边边界**：该 `E0106` 仅拦静态绑定自身（如重赋 `G = ...`）及其全所有权子路径（如 `G.plain_field = ...`），一旦路径穿过 `@tls static G: gc T` 的 `gc` 共享边，对托管对象内部字段赋值、`mut self`、`*G = rhs` 与 `mut *G` 均按 §2.5 / §3.5 的 `gc` 规则放行并由运行期 `KB` 把关；
   - 显式 `own`、`drop`、调用 `own self` 方法、按值移出、`UniqueMove` 静态整体 `return` 以及闭包 `own` 捕获，报 **`E0211`**；
   - 闭包 `copy` 捕获 `UniqueMove` 静态报 **`E0225`**；
   - 可变全局状态只经内部可变的 `shared(mode) T`、`gc` 对象或 `FiberLocal` / `ThreadLocal` 槽表达。

### 3.2 两阶段级联析构（LIFO RAII）

- 词法块退出 `}`、`return`、`?` 分支处，对作用域内所有 $\sigma(x) == \texttt{Alive}$ 的 $\text{NeedsDrop}$ 变量按**声明逆序**织入析构；
- 类型可定义 `pub fn drop(own self) -> void` 定制清理；编译器合成析构分两阶段：（1）执行用户 `drop` 体（**仅允许在 `drop` 体内** `own self.f` 移交字段）；（2）末尾对仍处于 $\texttt{Alive}$ 的 $\text{NeedsDrop}$ 字段按声明逆序自动追加析构；
- **句柄成员**：`handle(own) T` 是 `UniqueMove ∧ NeedsDrop`，作为字段、元组组件、容器元素或局部绑定出现时，按声明逆序随宿主析构；其析构动作是表项失效（`gen++`）并回收对象——无存活 guard 时同步完成合成析构，否则延迟到最后一个 guard 归还（`R12 §2`）；值为 `null` 的 `handle(own)? T` 析构为空操作。弱柄 `handle T`（`TrivialCopy ∧ ¬NeedsDrop`）不参与析构；
- 在 `drop` 之外的任何位置对结构性活位置（字段 / 元组组件 / `[N]T` 元素）执行 `own x.field` 拆解，报 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**（**一码两档文案**：宿主含自定义 `drop` 用自定义钩子文案，否则用“禁止留下类型层面不可表示的空洞”文案；判据与豁免见 §3.3）；
- **隐式守卫**（[`R06 §9.2`](./06_memory_model_and_axioms.md) `A9`、`A10`）：编译器在共享路径（`gc`、Arena）借用点生成的不可命名守卫局部（`UniqueMove ∧ NeedsDrop`，不可 `own`、复制、捕获或逃逸），按本节 LIFO 在每个运行析构的出口恰好释放一次；`async fn` 中跨挂起点时是帧字段。声明方式见 [`R06 §5.2`](./06_memory_model_and_axioms.md) 第 5 条，获取、释放与消除细则见 `R13 §8.5`、`R11 §4`；
- 显式 `drop x` 语句提前销毁：执行后 $\sigma(x) := \texttt{Moved}$，作用域出口自动跳过；完整规则见 §3.4；
- **析构深度（已接受边界）**：合成析构对字段递归。用户自定义的长 `heap` 链（如 `struct Node { next: heap? Node }`）析构深度等于链长，可能触发致命级 `STACK_OVERFLOW`。错误 `parent` 链（`R04 §2.4`）与托管堆析构队列（`R13 §4`）规定迭代；长序列应使用 `Vec`、`SlotBuf` 或 Arena；
- **完整性公理（[`R06 §9.1`](./06_memory_model_and_axioms.md) `A2`）**：任何用户代码运行时，每个可达的位置要么持有完整存活的值，要么已经腾空（`Moved`、`null` 或在外置活性边界之外）；正在析构或正在构造的值不得经任何可达位置被观察到。由此导出三条义务：
  1. **覆写**：先写入新值、后析构旧值（§3.1 第 7 条）；
  2. **白盒容器**：析构元素（`clear`、截断、覆写元素、丢弃弹出值）之前，先收缩活性边界或清除占用位，让元素脱离容器，再析构（§3.3 第 3 类）；
  3. **构造事务**：一切 `new <类型头> <构造式>`（`new heap` / `gc` / `handle` / `arena(a)` / `shared(mode)`）与一切复合字面量（结构体、枚举变体、元组、定长数组），先把各初始化式求值到临时——书写初始化式按书写顺序先求值、省略字段的默认值随后按声明顺序求值（`new arena(a)` 先求值 `a`），全部成功后才分配壳或表项，再把临时按位移入。分配与移入之间既不运行用户代码，也不出现分配安全点；分配失败是致命级 `OUT_OF_MEMORY`。初始化式中途故障时，只按 LIFO 展开已求值的临时，不存在半初始化的壳。初始化式都不会故障、也不运行用户代码时，实现可以先分配、再就地构造。

### 3.3 位置（place）级所有权规则

**判据**：禁止的不是“从活对象移出”，而是“**移出后在类型层面留下不可表示的空洞**”。按活性界定方式，位置分三类：

1. **结构性活位置**（`struct` 字段、元组组件即内建 `Tuple` 字段 `pN`、`[N]T` 元素）：活性无条件跟随宿主，无哨兵可划，空洞不可表示 → **禁止单独 `own`**，违者报 `E0214`（宿主独占时；`own` 的操作数路径经过 `gc` 引用等共享宿主时改报 `E0208`）。豁免：(a) 宿主正在死亡——`drop` 体内 `own self.f`；(b) 宿主整体 $\texttt{Moved}$ 后的载荷 / 元素 drain（`for own`、消费型模式按 §4.3）。**本禁令只约束 `UniqueMove` 位置**——`SharedValue` 字段读取是 retain 拷贝，无移出问题；
2. **空位可表示位置**（`heap? T` / `handle(own)? T` / `T?` 字段或元素）：`null` 即合法空洞，`.take()` / 写 `null` 合法；
3. **外置活性边界位置**（`Vec` 的 `[0, len)`）：槽位活性由外置哨兵 `len` 界定（`[0, len)` 活 / `[len, cap)` 死区），`pop` 等收缩边界的操作合法腾空；白盒实现运行元素析构之前必须先收缩边界（§3.2 完整性公理第 2 条）。`Vec` 属内建白盒底座（[`R17`](./17_builtins_registry.md)），用户层同等能力通道是 `SlotBuf<T>`（`R05 §7.2`），可用以自建内联栈、freelist 或对象池。

覆写三步在字段 / 下标左值上的安全性由本规则保证：被写位置在写入前总是 $\texttt{Alive}$，§3.1 第 7 条三步永不面对空洞。

### 3.4 `drop x` 语句与析构钩子

1. **定义**：`drop x` 等于在此处**提前执行 `x` 的作用域出口动作**；之后 $\sigma(x) := \texttt{Moved}$，出口不再重复。φ-Join（一支 `drop`、另一支不 `drop`）按 §3.1 第 6 条在另一支末尾补出口动作；循环内 `drop` 循环外绑定按回边规则报 `E0201`；`drop` 后可重新初始化 `var` 绑定（覆写三步第 ② 步对 `Moved` 跳过）。释放后效果由类型决定：

| 类型 | `drop x` 的效果 |
| :--- | :--- |
| 栈值（`NeedsDrop`）、`Vec`、`SlotBuf` | 完整合成析构：先执行用户 `drop` 钩子体，再按声明逆序析构剩余 `NeedsDrop` 字段 / 元素（§3.2 两阶段） |
| `heap T` | 同上，并释放堆壳（§2.5 第 5 条） |
| `String` | 按两态：RC 堆串计数减 1、归零释放；字面量态为空操作（`R02 §3`） |
| `gc T` | 放掉该强引用（`rc--`）；归零即立即析构，否则对象仍被其他引用持有；不可达环由后备追踪回收（`R13 §2.2`、`§4`） |
| `shared(mode) T`（`v0.4`） | `strong_rc--`；归零析构 `T`，`strong_rc` 与 `weak_rc` 皆归零才释放整块（[`C01 §6.4`](../candidate/01_concurrency_and_fiber.md)） |
| `shared(mode, weak) T`（`v0.4`） | `weak_rc--`（它持有计数；`gc(weak) T` 靠侧表代际号、不计数，`drop` 报 `E0221`） |
| `handle(own) T`（主柄） | 合法：表项 `gen++`；无存活 guard 时同步完成合成析构并回收对象，有存活 guard 时延迟到最后一个 guard 归还（`Deferred`，轻微级诊断 `HANDLE_DESTROY_WITH_LIVE_GUARD`）；`handle(own)? T` 为 `null` 时空操作；主柄位置锁存活期间 `drop` 该路径报 `E0202`（§4.3） |
| `handle T`（弱柄） | 无销毁权，报 `E0221`（提示销毁对应的主柄 `drop owner`） |
| guard `borrow T` / `borrow(mut) T` | 提前解锁 |
| `BumpArena` | 整域销毁（`R11 §2`） |

2. **文法与操作数**：`DropStmt = "drop" PostfixExpr`；`drop` 是上下文关键字，只在语句开头、后随表达式起始记号且不是 `(` 时生效（[`R14 §1.2`](./14_grammar_reference.md)）。操作数只能是**局部绑定名或 `self`**；字段、元组组件、数组元素是结构性活位置，单独释放报 `E0214`（钩子体内的 `self.f` 例外，见第 5 条）；要提前释放字段，整体释放宿主或改用 `T?` 字段配合 `.take()`。函数调用形态 `drop(x)` 报 `E0111`（名字解析命中用户自定义的自由函数 `drop` 时按普通调用处理）。
3. **所有权前提**：只能 `drop` 自己拥有且处于 `Alive` 的绑定。默认只读形参、`mut` 形参、静态绑定（`static` / `@tls static`，无论本地、成员导入或模块限定）不拥有值，报 `E0211`；冻结中的宿主报 `E0202`；已 `Moved` 报 `E0201`；处于 `rcheck` 围栏借出状态的对象按 `R12 §5` 规则——词法可判冲突编译报错，动态别名冲突为可恢复级故障 `RUNTIME_BORROW_VIOLATION`。
4. **析构钩子不可直接调用与唯一认定**：用户定义的 `fn drop(own self) -> void` 仅作为钩子，由编译器在作用域出口与 `drop x` 处调用；直接写 `x.drop()` 报 **`E0220_DIRECT_DROP_HOOK_CALL`**。修复建议仅在 `drop x` 前提满足时提示改写为 `drop x`。**什么算钩子**：只有固有 `impl` 上的 `fn drop(own self) -> void` 算钩子（`pub` 不强制，返回类型可省略）。其余名为 `drop` 的**成员**一律报 **`E0228_DROP_HOOK_ILLEGAL`**：固有 `impl` 中签名形态不对（只读 / `mut self`、带额外参数、返回非 `void` 或带错误通道、没有 `self`、钩子自身带类型形参 `fn drop<U>(own self)`——宿主 `impl<T> Box<T>` 的类型形参不算）、`trait` 中的 `drop`（声明与带默认体）、`impl Trait for X` 中的 `drop`。自由函数 `drop` 不是成员，按第 2 条为普通调用。结构体与枚举的固有 `impl` 钩子均在作用域出口和 `drop e` 处执行；`async fn drop(own self)` 仍按钩子认定，违反第 7 条报 `E0222`。
5. **钩子体内的 `self`**：
   - `self` 不得**整体消费或整体覆写**：`drop self`、`own self` 实参、`val y = own self`、调用 `own self` 方法、`self = rhs`，一律报 **`E0219_DROP_HOOK_CONSUMES_SELF`**（避免对正在析构的 `self` 再次触发合成析构）；`self` / `mut self` 方法照常可调；
   - 字段释放：可以 `own self.f` 移出再 `drop`，也可以直接 `drop self.f`，二者等价（§3.3 豁免 (a)），第 2 阶段自动跳过该字段；
   - **移出字段后不得整体使用 `self`**：一旦 `own self.f` / `drop self.f`，此后 `self` 只能按其余字段逐个访问；整体借用（`self` / `mut self` 方法、`f(self)`、`f(mut self)`）报 `E0201` 的部分移出变体（防止被调方整体覆写 `self` 析构残留位导致二次释放）；
   - 未移出字段时，经 `mut self` 被调方**间接**整体覆写 `self` 静态不可见、不报错，行为有界：内层再次运行钩子并析构旧值字段，回到外层后析构新值字段（新值钩子不重复运行），每个字段恰好析构一次；无条件递归覆写触发致命级 `STACK_OVERFLOW`。
6. **无可释放内容的值**：当书写处的静态类型是具体的 `TrivialCopy` 或视图时，写 `drop x` 报 **`E0221_DROP_NOTHING_TO_RELEASE`** 并指向正确写法：弱柄 `handle T` → 销毁对应主柄 `drop owner`（主柄 `handle(own) T` 的 `drop` 合法）；`arena T` → 释放拥有它的 `BumpArena`；切片 / 视图 → 不拥有内存（`new stack` 数组在帧出口自动回拨）；`raw T` → 在 `mask [Unsafe]` 内调用 C 侧释放函数；`gc(weak) T` → 弱引用不持有对象；标量与纯标量 `struct` → 平凡值无需释放。泛型代码中对类型形参的 `drop x` 一律表示“经类型字典 `drop_fn` 析构”，平凡类型的 `drop_fn` 为空即空操作，实例化处不报 `E0221`。
7. **同步析构公理（`A13`）**：所有析构动作同步完成，不含挂起点——作用域出口、`drop x`、取消步进中的 LIFO 析构都不会挂起。析构钩子不得为 `async`，钩子体内不得出现 `.await`，违者报 **`E0222_ASYNC_DROP_FORBIDDEN`**。需要等待的清理必须暴露为显式可 `.await` 的 API（如 [`C01 §4`](../candidate/01_concurrency_and_fiber.md) `fiber.scope`）。
8. **取出类方法不属释放**：`opt.take()`、`buf.take(idx)`、`v.pop()` 把值取出交给调用方，取出的值随后按其绑定作用域规则释放。
9. **钩子与析构序**（`A6`、`A12`）：
   - **定义处**：定义处静态满足 `IsView` 的类型不得定义用户 `drop` 钩子，报 **`E0226_DROP_HOOK_ON_VIEW_TYPE`**（`struct V { s: []i64 }`、`impl<T> W<[]T>` 写 `drop` 均报；`impl<T> W<T>` 本身合法，见第 10 条，后续实例化为 `W<[]i64>` 不再因实例化报 `E0226`）。满足 `MayContainStrongGc` 或 `TreeOnly` 的类型同样不得定义钩子（`E0213`，`R13 §9`）；
   - **语句临时值**：类型结构里含用户 `drop` 且 `Origin` 非空的临时值，在表达式求值出口登记，到语句结束才析构，不按语法形态分叉。同一调用内按 §2.1 第 2 条报 `E0201` / `E0106`；跨调用但仍在同一条语句内报 `E0202`。`if` 条件里的此类临时值活到整个 `if` 语句结束；`while` 条件里的此类临时值在每轮条件求值后析构，循环体修改来源不算冲突，条件内部冲突照常报。写入形参时，若 `Origin` 指向后声明的形参且不是从视图转手来的，报 `E0203`（与局部绑定按声明序比较同一规则）；
   - **同根写入**：只有类型能证明所写值不含视图才放行，类型算不出也拒绝。写入位置的根与所写值 `Origin` 里的根是同一个绑定时，报 `E0202`；经局部中转、`Vec` 元素或嵌套字段写入同样拒绝，不因源字段声明在前而放过。经视图字段转手的值不算命中该根：令牌路径某个前缀是视图时，来源是那份视图，而非宿主内的另一块存储。
10. **钩子的 `impl` 位置限制**：`fn drop(own self)` 只能写在非泛型类型的固有 `impl` 上，或目标的每个实参都是互不相同的 `impl` 形参的 `impl` 上（不要求顺序，如 `impl<T> W<T>`、`impl<X, Y> Pr<Y, X>` 合法）；部分 / 全部特化目标（`impl W<i32>`、`impl<T> W<Vec<T>>`）与非线性目标（`impl<T> Pr<T, T>`）上写 `drop` 报 **`E0517_DROP_ON_SPECIALIZED_IMPL`**（`R03 §1`）。

### 3.5 位置的形成

**位置（place）**是编译器对一块存储的归一化描述：根、边序列（所有权边 / 视图边 / 共享边，[`R06 §8.1`](./06_memory_model_and_axioms.md)）、活性类别、读写权限与目标存储。

| 形态 | 根与边 | 可写条件 | 活性类别 |
| :--- | :--- | :--- | :--- |
| 局部绑定 `x` / `self` | 词法根 | 绑定可写且有相应权限 | 绑定自身 |
| 字段 `p.f`、元组 `p.pN` | 延长所有权边，或沿用视图 / 共享边分类 | `p` 可写；视图路径默认只读 | 结构性活位置（§3.3） |
| 定长下标 `a[i]` | 所有权边 | `a` 可写，下标检查通过（`A8`） | 结构性活位置 |
| 容器下标 `v[i]` | 白盒缓冲所有权边 | `v` 可写，下标检查通过 | 外置活性边界（§3.3） |
| `heap` 解引用（`*p`；`p.f` / `p.m()` 自动穿透同一位置） | 所有权边 | `p` 是可写根（`var` 局部、`mut` / `own` 形参，与 `mut self` 同；`val` 与只读形参报 `E0106`）；写 `*p` 是原位覆写，不是重指向壳 | pointee 位置 |
| `gc` 共享边解引用（`*g`；`g.f` / `g.m()` / `g[i]` 自动穿透一层） | 共享边（归 `A9`，经 `gc` 边进入托管对象） | 跨越 `gc` 边即具内部写权限（不要求 `var g` / `mut g`，`var` / `mut` 仅约束重指向指针槽位）；读写均织入 `KA + KB`（写走 `KB` 写检查点，动态别名冲突报 `RUNTIME_BORROW_VIOLATION`）；`own *g` 与字段单独 `own` 报 `E0208` | 托管对象位置 |
| `borrow T` guard 解引用（`*g`） | guard 之后为所有权路径 | 不可写（`E0106`）；`own *g` 报 `E0211`（guard 不拥有表项对象） | guard 覆盖的位置 |
| `borrow(mut) T` guard 解引用（`*g`） | guard 之后为所有权路径 | guard 绑定为 `var`、`mut` 或 `own` | guard 覆盖的位置 |
| 拥有型临时 `f().f`、`T { … }.f` | `Temp_stmt` 根 + 所有权边 | 只对当前语句内的临时写入 | 临时位置 |
| 内建位置调用 `a.get_mut()?` | guard 临时根，其后可接字段 / 下标 | 仅内建白名单（句柄与 `arena(mut)`），成功才形成可写位置或 `mut self` 接收者 | guard 覆盖的位置 |
| 内建可写切片借用 `v.as_mut_slice()` / `a.as_mut_slice()` | 穿透至接收者根 + 切片索引边 | 接收者为可写 `Vec<T>` / `[N]T`（需 `mut self`，只读宿主报 `E0106`）；直传参与调用内 `mut × mut` 与 `read × mut` 排他检查（冲突报 `E0106`）；`as_slice()` 为只读视图方法，不作 `mut` 实参位置穿透 | 宿主元素视图 |

**禁止形成可写位置的情形**：任意用户函数、`dyn` / `fn` 调用或普通方法返回可写位置；经只读视图、`borrow T`、只读 `arena T` 或只读绑定（未穿过 `gc` 共享边的全所有权路径）形成可写位置；将 `drop` 的操作数规则外推为一般位置规则（`drop` 仍只收局部绑定或 `self`）。

**内建位置调用的白名单与类型规则**：

1. **白名单**：接收者是 `handle(own) T` / `handle T` 或 `arena(mut) T` / `arena(mut) []T`（切片带单元素下标作左值前缀，或经 `get_mut()?` 得到一等 `mut []T` 后直接作为 `mut []T` 实参 / 方法接收者），方法为内建 `get_mut`；`?` 按 `expr?` 的错误通道规则检查（错误类型须被当前函数 / 闭包错误通道接收，否则报 `E0345`）；
2. **结果与用途**：结果位置是 guard 覆盖的 `T`（或切片单元素 `T`），字段与下标继续往下延展——既可作赋值左值前缀（`h.get_mut()?.f = v`、`p.get_mut()?.f = v`），也可作调用作用域可写 `mut self` 方法接收者（`p.get_mut()?.m(...)`、`p.get_mut()?.f.m(...)`、`s.get_mut()?[i].m(...)`、`h.get_mut()?.m(...)`、`h.get_mut()?.f.m(...)`，调用期持运行期借用锁并在出口释放）。静态锁定边界：Arena 侧同函数词法可判的 `own` / `drop` 销毁所属 `BumpArena` 仍报 `E0202`；句柄临时 guard 不加静态主柄位置锁、冲突走运行期 `Deferred`。不得直接作 `mut` 实参 `f(mut p.get_mut()?)`（报 `E0106`）；整段可写切片 `s.get_mut()?` 产出一等 `mut []T`，可直接传入 `mut []T` 形参（如 `sort(s.get_mut()?)`）；
3. **接收者可变性与非白名单报错**：接收者按 `get_mut` 的默认只读接收者求值，不要求接收者所在绑定可变；句柄侧经 `h.get()?` 的只读借用不形成可写位置或 `mut self` 接收者（报 `E0106`）；Arena 侧经 `p.get()?.m()` 调用 `mut self` 方法同样报 `E0106`（见 [`R11 §4.2`](./11_arena_domain.md) 第 1 条），`arena str` 恒只读、任意位置调 `get_mut()` 一律报 **`E0323_ARENA_MUT_NON_TRIVIAL`**，经只读 `arena T` / `arena []T` 调 `get_mut()` 或经任意 Arena 指针的 `.get()?` 作位置调用左值前缀（`p.get()?.f = v`）统一报 **`E0324_ARENA_WRITE_THROUGH_READONLY`**，Arena 指针上其余非白名单位置调用（如 `p.get_opt()?.f = v`）报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**；可空主柄未窄化调用报 `E0339`；句柄不存在的方法报 `E0339`。句柄上不返回 guard 的内建方法（`weak`、`is_borrowed`）以及既不是句柄也不是 Arena 的接收者作位置调用前缀（`.name()?`，如 `h.weak()?.f = v`、`s.foo()?.f = v`），统一报 **`E0348_TYPE_NOT_PROVABLE`**；不带 `?` 的 `h.weak().f = v` / `s.foo().f = v` 在文法层不构成 `LValue` / `PlaceCall`，报 `E0105`（[`R14 附录 A`](./14_grammar_reference.md)）。

---

## 4. 借用绑定演算（Borrow Binding Calculus）

### 4.1 定义与模式载荷四分流

**模式载荷按特征四分流**：`val` 解构、`match` / `if is` / `guard is` / `while is` 中不带 `own` 的载荷绑定以及 `for` 元素绑定，按载荷类型分为四类（与 `R02 §2` 下标三分流一致）：

| 载荷类型 | 绑定 | 宿主 | `Origin` |
| :--- | :--- | :--- | :--- |
| `UniqueMove` | **借用绑定**（下文） | 锁定 | 经 $b$ 追溯到宿主 |
| `TrivialCopy` | 按位复制的独立值 | 不锁 | — |
| `SharedValue` | retain 出的独立值 | 不锁 | 从 $b$ 取出的视图 $\text{Origin} = \{b\}$，不追溯宿主 |
| 视图（`IsView`） | 只读视图按位复制；独占视图 `IsExclusiveView`（`mut []T` / `mut dyn` 元组解构）为**独占重借**（保留写权） | 只读视图不锁；`IsExclusiveView` 按双轨借链锁源（`loan:host@seq#gen`） | $\text{Origin}(b) = \text{Origin}(\text{host})$（[`R09 §1.2`](./09_views_and_origin.md)、[`§3.2`](./09_views_and_origin.md)） |

因此 `if err is IoError.TimedOut(t) { …; raise err }` 合法：`t` 为 `TrivialCopy` 复制绑定，不锁定 `err`。

宿主经过 `gc` 路径时，借用绑定的存活区间同时在该 `gc` 对象上登记 `KB` 访问（`R13 §8.5`）：别名的按名冻结不完备，由运行期访问独占补足。

**借用绑定**是从已存活宿主中投影出的局部绑定 $b$（受控入口包括 §4.3 的 `val` 解构 / `match` / `if is` / `guard is` / `while is` / `for`、句柄 `h.get()?` / `h.get_mut()?`，以及 Arena 的 `val r = p.get()?`、`val g = p.get_mut()?`、调用期临时借用 `foo(p.get()?)` 与 `p.get()?.m(...)`）：

- 类型不变：$\text{Type}(b) = \text{Type}(\text{被绑定部分})$，不引入新类型；
- 状态标记：$\sigma(b) := \texttt{Borrowed}(\text{host})$；
- 宿主联动：$b$ 存活期间宿主被锁定，$\sigma(\text{host}) \in \{\texttt{FrozenByView}, \texttt{Borrowed}\}$ 族，禁止对宿主 `own` / `mut` / 重赋值。

### 4.2 三禁忌

借用绑定 $b$ 在其存活区间内：

1. **禁 `own`**：`f(own b)` 报 `E0211` 的绑定变体（绑定不持有所有权）；
2. **禁 `mut`**：`f(mut b)` 报 `E0106` 的绑定变体（只读投影，宿主未被 `mut` 授权）；
3. **禁逃逸**：`b` 不得存入容器、不得赋给比宿主更长寿的绑定、不得 `return`（视图层逃逸规则见 [`R09 §3`](./09_views_and_origin.md) `E0203` / `E0207`）。

若需要拥有副本，显式写 `val owned = b.clone()`（`SharedValue` 类型可直接 `val owned = b` 自动 retain 为独立新值）。

### 4.3 四个产生点、窄化锁与消费型模式绑定

| 产生点 | 绑定形态 | 宿主锁定范围 |
| :--- | :--- | :--- |
| `val` 解构（结构体 / 元组） | `val (v, n) = t`、`val H { v, n } = h`：不带 `own` 按 §4.1 四分流，`UniqueMove` 载荷为借用绑定 | 绑定存活期间锁定宿主（与局部视图同寿） |
| `match` 解构 | `match x { E.A(val v) -> ... }`：`v` 为负载的借用绑定 | 整个 `match` 表达式求值期间锁定 `x` |
| `if x is P` / `guard x is P else` / `while x is P` | `if x is E.A(v) { ... }`：`v` 借用绑定 | 对应分支体 / 延续体 / 循环体期间锁定 `x` |
| `for` 元素 | `for item in c { ... }`、`for (a, b) in c { ... }`：元素 / 各分量为借用绑定 | 整个循环期间锁定容器 `c`（§4.4 冻结公理） |
| `dyn` 向下转型 | `if d is Concrete(v)`：`v` 借用绑定 | 对应分支体期间锁定 `d` |

共同推论：借用绑定 $b$ 可作为视图源——对 $b$ 取切片（如 `b.as_str()`）产生的视图，其 $\text{Origin}$ 经 $b$ 追溯到宿主，纳入 [`R09`](./09_views_and_origin.md) 冻结规则。

**切片元素借用锁源**：只读切片 `[]T` 恒只读（写元素直报 `E0106`）；独占可变切片 `mut []T` 统一按 [`R09 §3.1`](./09_views_and_origin.md) 的**存储 `Origin` + 借链令牌 `loan:x@seq#gen` 双轨模型**锁定宿主与父独占绑定——从 `m[i]`、`c[i]` 或 `for x in m` 派生的只读借用绑定 / 视图携带 `loan:m@seq#gen` 或宿主根冻结，在其活跃期内双向禁止经 `m` 或宿主写元素或并发重借（报 `E0202`）。仅读取 `TrivialCopy` 标量拷贝（如 `val before = v[0]`）不建立借用或视图。

**主柄位置锁与可空主柄**（规则全文见 `R12 §1`–`§3`）：

1. **主柄位置锁**：经主柄取 guard 并绑定（`val g: borrow T = <路径>.get()?`）后，`g` 持有该路径的锁直到 `g` 死亡；路径限局部绑定、形参及其字段路径，不经动态下标、不经解引用，判定范围是同一函数。锁存活期间对该路径或其持有前缀做 `drop`、`own` 移交、覆写，报 `E0202`。动态下标与容器方法、`mut` 传递、没有绑定的 guard 不加锁，走运行期 `Deferred`。局部主柄（含窄化后的局部 `handle(own)? T`）派生的 guard（含同块 `o.weak().get()?` 链式可判情形）经词法块尾表达式或 `return` 逃出主柄所在作用域的，同样报 `E0202`；形参、容器元素、结构体字段或 `heap` 间接持有的主柄仍走运行期；
2. **可空主柄 `handle(own)? T`**（与 `heap? T` 同构）：不支持 `?.` 方法调用，对未窄化 `o` 直接调 `.weak()` / `.get()` / `.get_mut()` / `.is_borrowed()` 报类型错误；经 `if o != null` / `guard o != null else` 窄化为 `handle(own) T` 后可调用这些方法，**窄化区内适用窄化锁：对 `o` 的 `own` / `mut` / 重赋值报 `E0202`**。槽位腾空复用 `T?.take(mut self) -> T?`（原地留 `null`，返回 `handle(own)? T`）；剥离可空层走 `if o is some(own h)` / `match o { some(own h) -> ... }`（字段写 `if s.slot.take() is some(own h)`）、`o ?? fallback`、`o?`。`null` 在出口析构、`drop o`、覆写旧值与 `.take()` 空槽上均为空操作；
3. **弱柄判空不是窄化**：`w != null` / `w == null`（`w: handle T`）只是普通布尔判等，不改变静态类型，也不加窄化锁。

**窄化锁**：`if p != null` / `guard p != null else` / `p?.` 在窄化区域（then 分支体 / guard 延续 / `?.` 链内）**锁住被窄化位置**——窄化期内对 `p` 的 `own` / `mut` / 重赋值报 `E0202`。被窄化位置的路径经过 `gc` 共享边时（`A9`），窄化区间是借用区间，由隐式守卫（`KA` / `KB`）覆盖，或按 [`R07 §12.2`](./07_storage_classes.md) 静态消除。

**`own` 标记的消费型模式绑定**：

1. **适用入口与合法前提**：`val` 解构（结构体与元组）、`match` / `if is` / `guard is` / `while is` 的载荷绑定可写 `own` 标记（如 `val (own v, n) = t`、`val H { own v, n } = h`、`if msg is Message.Data(own buf)`），使绑定成为消费绑定（获得完整所有权，不受三禁忌约束）。合法前提是被匹配位置的值本身可消费（如本地拥有的值、`own` 形参、`catch` 持有的错误值、`for own` 消费元素），否则（只读形参、`mut` 形参、借用绑定、本地 / 成员导入 / 模块限定 `static` 与 `@tls static`）报 `E0211` 绑定变体（结构体 / 元组字段路径报 `E0214`）；
2. **整体置 `Moved` 与空位特例**：消费型 `own` 模式使被匹配值整体置 $\texttt{Moved}$，之后再读取宿主字段或再次解构宿主报 `E0201`；`heap? T` 与 `handle(own)? T` 是能置 `null` 留下合法空槽的特例；无空位类型（`String?` 宽带标签、含 `SharedValue` 载荷的 `enum`、结构体与元组）宿主必须整体 $\texttt{Moved}$，未移出的其余 `NeedsDrop` 分量同步析构，出口只析构新根；
3. **同模式 `UniqueMove` 兄弟分量规则**（`val` / `match` / `if is` / `guard is` / `while is` 统一适用）：同一条解构模式中只要存在任一 `own` 绑定，宿主即整体置 $\texttt{Moved}$，此时该模式内其余未写 `own` 的 `UniqueMove` 兄弟分量不得再作为借用绑定引用已移走的宿主，统一报 **`E0201`**（须一并写 `own` 移出，或用 `_` 丢弃）；`TrivialCopy`、`SharedValue` 与视图兄弟分量按 §4.1 产出独立值或视图，不在此限；
4. **守卫与 `&&` 链里的 `own` 绑定**：`own` 绑定的移出发生在“该臂 / 条件被选中”之后，不在模式命中之时——
   - ① `match` 臂守卫（`P(own v) if 守卫 -> …`）求值期间，该臂的 `own` 绑定按**只读借用**可见：守卫里写 `own v` 报 `E0211`，写 `mut v`（含 `mut` 方法、整体覆写）报 `E0106`；守卫为真、选中该臂之后才移出并置宿主 $\texttt{Moved}$；守卫为假时值不动，后续各臂照常匹配；
   - ② `if` / `while` / `guard` 条件里的 `&&` 链 `x is P(own v) && 右侧` 同理：右侧只能按只读借用使用 `v`（同报 `E0211` / `E0106`），整个条件为真才移出；条件为假时值不动，后续分支照常使用 `x`；
5. **`own` 绑定的有作用域位置**：`own` 绑定只能写在有作用域的位置——`match` 臂模式，或 `if` / `while` / `guard` 语句条件的顶层及该条件里的 `&&` 链（括号只分组，不改变位置；判据为从 `is` 到条件顶层只经过 `&&`）。`is` 写在 `||` 任一侧（含 `(x is P(own v) && c) || f`）、`!` 下面、值位置（`val b = x is P(own v)`、`return`、调用实参）或 `match` 臂守卫里时，绑定没有作用域，报 **`E0211`**。不带 `own` 的借用绑定不受此限。

### 4.4 `for` 迭代冻结公理

`for item in c` 与借用用户 `iter fn` 调用 `for item in recv.iter_m(args...)` / `for item in free_iter(args...)` 循环期间，宿主 `c`（`recv`）与全部只读借用实参**结构只读**：

- 对本地 / 独占路径建立迭代冻结锁：禁止 `c.push(...)` / `c.remove(...)` / `c.clear()` 等结构修改或 `own` 移交（报 `E0202` 迭代变体或 `E0106`）；
- 对经 `gc` 共享边到达的用户 `iter fn` 接收者或借用实参：产出视图且 `YieldOrigin` 含该形参时静态报 [`R13 §8.1`](./13_gc_and_managed_heap.md) `E0215`；产出非视图元素时在整段 `for` 寿命内于路径上最后一条共享边进入的托管对象 $O$ 登记 [`R13 §8.5`](./13_gc_and_managed_heap.md) 读访问 `KB` 隐式守卫（循环体内词法可判的同绑定写 $O$ 任一字段静检报 `E0202`/`E0106`，经别名写触发可恢复故障 `RUNTIME_BORROW_VIOLATION`）；
- 允许通过 `item` 只读访问元素；允许修改与被冻结宿主无关的任何变量；
- 需要“迭代中修改”时应使用索引循环 `for i in 0..c.len()`、先收集后修改（collect-then-modify）或双缓冲。

### 4.5 消费式遍历（`into_iterate(own self)` 协议）

对拥有型容器与消费生成器，提供借用遍历与消费式遍历两条合法范式：

```jenny
struct Node {
    id: i64,
}

fn inspect(n: heap Node) -> i64 {
    return n.id
}

fn sink(own n: heap Node) -> void {
    drop n
}

fn demo_iter(own nodes: Vec<heap Node>) -> i64 {
    var total: i64 = 0
    // 范式 A：借用遍历（默认）——只读访问，容器存活
    for node in nodes {
        total += inspect(node)
    }
    // 范式 B：消费式遍历——容器与元素一并移交，循环内可 own 元素
    for own node in own nodes {
        sink(own node)
    }
    // 循环后 nodes 为 Moved
    return total
}
```

**协议与两处 `own` 配对**：

- **两处 `own` 同时出现或同时省略**：`for own x in c`（从借用容器取走元素会造成二次释放）与 `for x in own c`（消费容器却借用元素）均报 **`E0211`** 绑定变体；双绑定（`for k, v in ...`）专用于借用二元迭代，任何绑定均不得带 `own`（违者报 `E0211`）；
- **消费式遍历协议与模式**：消费式遍历支持两种合法来源：(a) 协议隐式 `for own pat in own c`，经至多一层 `heap` 解壳（§2.5）后的目标类型必须提供 `iter fn into_iterate(own self) -> Elem`（内建覆盖 `Vec<T>`、`[N]T`、`InlineBuf<T, const N>`，任意用户固有 `impl` 亦可实现；借用视图源报 `E0211`，其余未提供 `into_iterate(own self)` 的类型报 `E0345`）；(b) 显式消费生成器调用 `for own pat in own <iter-call>`（针对 `own self` 的具名 `iter fn`，如 `map.drain_entries()`）。绑定位置 `pat` 支持单绑定 `for own x` 及任意不可反驳模式（含消费式二元元组解构 `for own (k, v) in own c`，可反驳模式报 `E0320`）；
- **`yield` / `yield own` 与残余析构**：`for own pat in own c` 要求 $\sigma(c) == \texttt{Alive}$，循环入口将 $c$ 置 $\texttt{Moved}$ 并移入内联拥有绑定 `__iter_self`（经 `gc` 路径消费报 `E0208`，经 `borrow T` guard 消费报 `E0211`）；提前 `break` / `break :outer` / `return` / `?` / 可恢复故障退出时，未产出残余元素随 `__iter_self` 按严格 LIFO 规则精确析构一次，且 `DropEff` 自动计入调用方。

### 4.6 闭包捕获中的借用（栈闭包 `fn[...]`）

- **零隐式捕获（`E0212`）**：闭包体引用的外层局部必须 100% 显式列在 `fn[...]` 捕获清单中；无清单的 `fn(...)` 强制零捕获；
- **捕获即借用绑定**：`fn[v]` 中 `v` 为只读借用绑定（§4.2 三禁忌适用）；`fn[mut w]` 为可变借用，要求 $\sigma(w) == \texttt{Alive}$ 且闭包存活期间 `w` 锁定；`fn[copy k]`（含 `fn[copy x = expr]`）要求 $\text{TrivialCopy}(k) \lor \text{SharedValue}(k)$（不满足——含视图与 `UniqueMove` 静态——报 `E0225`），结果是独立拷贝，不构成借用绑定；只读借用捕获的初始化器是右值时（`fn[k = make_config()]`），闭包借用的是语句级临时对象，[`R09 §3.5`](./09_views_and_origin.md) 直接适用——闭包活过本语句即报 `E0207`；
- **`own` 捕获与带初值形态**：`fn[own x]` 与带初值的 `fn[own x = 位置]` 的初值均按 §3.1 第 4 条的 `own` 显式移交处理——拥有型局部移交后置 `Moved`（再用报 `E0201`），只读形参、借用绑定与静态等非拥有绑定作初值报 `E0211`，临时值初值合法；
- **静态绑定与闭包捕获**：`static` / `@tls static` 属模块或域级只读非拥有绑定，闭包体内直接只读访问静态不构成外层局部隐式捕获（不触发 `E0212`）；若显式列入捕获清单（本地、成员导入、模块限定均同判），`fn[mut ...]` 报 `E0106`、`fn[own ...]` 报 `E0211`、`fn[copy ...]` 作用于 `UniqueMove` 静态报 `E0225`；
- **栈闭包禁逃逸（`E0205`）**：含借用捕获的闭包是栈绑定视图，不得 `return`、不得存入容器（[`R09 §3.6`](./09_views_and_origin.md)）；
- **嵌套接力**：内层闭包需要外层变量时，中间层必须在自己的 `[...]` 中显式接力；权限单调不增。

### 4.7 借用区间表（单一出处）

全语言各类借用的起止以本表为唯一出处；“结束时动作”即该区间在出口上的清理义务（[`R06 §9.2`](./06_memory_model_and_axioms.md) `A10`、[`§9.3`](./06_memory_model_and_axioms.md) `A13`）。

| 区间 | 开始 | 结束 | 结束时动作 |
| :--- | :--- | :--- | :--- |
| 调用只读借用 | 实参求值完成（§2.1 第 2 条） | 被调方任一出口 | σ 恢复 |
| `mut` 预订 | 实参位置形成 | 入口激活，或入口前失败 | 升级为独占，或撤销 |
| 同步 `mut` 独占 | 入口激活 | 被调方正常 / 错误 / 故障出口 | σ 恢复 |
| 异步 `mut` 独占（`v0.4`） | 实参打包入帧 | 持有该借用的 `Fiber` 被消费或析构完成（§2.1 第 4 条） | σ 恢复 |
| 绑定存活 | 绑定点 | 词法出口、`drop`、`own` 移交 | σ 恢复；Arena 读者计数释放、guard 解锁 |
| 视图 Live | 定义点 | 词法基线（[`R09 §3.2`](./09_views_and_origin.md)） | 源解冻 |
| 循环 / 窄化区域 | 进入 | 离开 | σ 恢复 |
| 临界区（`v0.4`） | 闭包进入 | 闭包任一出口 | 解锁 |
| 挂起点（`v0.4`） | `.await` | 恢复 | 区间分段：跨越者须满足 `Send` 与非挂起约束（[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)、[`§8`](../candidate/01_concurrency_and_fiber.md)） |
| 闭包存活、汇合点 | 构造 / `spawn_local` | 闭包析构 / `fiber.scope` 汇合 | 捕获源解冻 |
| 左值写侧临时守卫 | 内建位置原语成功 | 写入完成或当前提前出口（§3.1 第 7 条） | 释放 |
| `Temp_stmt` | 临时产生 | 当前语句出口（脱糖后的完整外层语句，含右值、左值定位、写入与旧值析构），或更早的显式消费 | 析构临时 |

**出口与汇合**：`return`、`?`、`raise`、`break`、`continue` 与块出口按声明逆序清理该点仍存活的临时、隐式守卫与局部；φ-Join 要求每个区间在所有到达边上均已结束或沿存活边显式延续；循环回边先结束本轮临时与守卫；`.await` 只把允许跨挂起的区间迁为帧字段；取消与故障复用同一展开表；冷 `Fiber` 中尚未执行的函数体不含临时与隐式守卫，调用方为其实参建立的守卫随 `Fiber` 区间结束。

---

## 5. 规范性正反例语料

以下全部示例均为可独立机检的完整模块：正例必须零诊断通过，反例块以 `expect=CODE` 锁定精确诊断码。

### 5.1 正例：借用绑定、消费式遍历、接收者脱壳、三类位置与覆写

```jenny
struct Node {
    value: i64,
    label: String,
}

impl Node {
    fn score(self) -> i64 {
        return self.value
    }

    fn relabel(mut self, s: String) -> void {
        self.label = s
    }
}

struct Pair {
    a: heap Node,
    b: heap Node,
}

impl Pair {
    pub fn drop(own self) -> void {
        // 豁免 (a)：drop 钩子体内允许移出字段
        val moved_a: heap Node = own self.a
        drop moved_a
    }
}

struct Slot {
    ptr: heap? Node = null,
}

enum Packet {
    Data(heap Node),
    Empty,
}

fn make_node(v: i64) -> heap Node {
    return new heap Node { value: v, label: "ok" }
}

fn inspect_box(n: heap Node) -> i64 {
    return n.score()
}

fn sink_box(own n: heap Node) -> void {
    drop n
}

fn read_both(a: heap Node, b: heap Node) -> i64 {
    return a.value + b.value
}

fn demo_positive() -> i64 {
    // 1. match 借用绑定只读使用
    val pkt: Packet = Packet.Data(make_node(10))
    var acc: i64 = 0
    match pkt {
        Packet.Data(payload) -> { acc += payload.score() }
        Packet.Empty -> {}
    }

    // 2. 接收者自动脱壳与消费式解壳（§2.5）
    var p: heap Node = make_node(1)
    acc += p.score()
    p.relabel("x")
    drop p

    // 3. 构造显式 own 与字段覆写三步
    val n1: heap Node = make_node(2)
    val n2: heap Node = make_node(3)
    var pair: Pair = Pair { a: own n1, b: own n2 }
    pair.a = make_node(4)

    // 4. 空位字段省略、take 腾空、heap? 空位特例与消费型模式
    var slot: Slot = Slot {}
    val taken: heap? Node = slot.ptr.take()
    drop taken
    var p_opt: heap? Node = make_node(5)
    val fallback_node: heap Node = p_opt.take() ?? make_node(6)
    acc += fallback_node.value
    var p_opt2: heap? Node = make_node(7)
    if p_opt2 is some(own unwrapped) {
        sink_box(own unwrapped)
    }

    // 5. 元组消费型解构（§4.3）
    val tup: (heap Node, heap Node) = (make_node(8), make_node(9))
    val (own fa, own fb) = tup
    acc += read_both(fa, fb)
    sink_box(own fa)
    sink_box(own fb)

    // 6. Vec 外置边界腾空、下标借用、SharedValue 元素 retain 与消费式遍历
    var v: Vec<heap Node> = Vec.new()
    v.push(make_node(11))
    v.push(make_node(12))
    acc += inspect_box(v[0])
    val popped: heap? Node = v.pop()
    drop popped
    for own item in own v {
        sink_box(own item)
    }

    var vs: Vec<String> = Vec.new()
    vs.push("alpha")
    val copied: String = vs[0]
    acc += copied.len()

    // 7. 双只读传参合法
    val shared_read: heap Node = make_node(13)
    acc += read_both(shared_read, shared_read)
    return acc
}
```

### 5.2 反例：借用绑定禁 `own`（`E0211`）

```jenny expect=E0211
struct Node {
    value: i64,
}

enum Packet {
    Data(heap Node),
}

fn sink(own n: heap Node) -> void {
    drop n
}

fn bad_own_borrowed_binding(pkt: Packet) -> void {
    match pkt {
        Packet.Data(payload) -> { sink(own payload) }
    }
}
```

### 5.3 反例：下标借用独占元素后 `own`（`E0211`）

```jenny expect=E0211
struct Node {
    value: i64,
}

fn sink(own n: heap Node) -> void {
    drop n
}

fn bad_own_indexed_element() -> void {
    var v: Vec<heap Node> = Vec.new()
    v.push(new heap Node { value: 1 })
    val n: heap Node = v[0]
    sink(own n)
}
```

### 5.4 反例：构造右值隐式移交 `UniqueMove` 字段（`E0211`）

```jenny expect=E0211
struct Node {
    value: i64,
}

struct Pair {
    a: heap Node,
}

fn bad_implicit_field_move() -> Pair {
    val p: heap Node = new heap Node { value: 1 }
    return Pair { a: p }
}
```

### 5.5 反例：`for` 迭代期结构修改（`E0202`）

```jenny expect=E0202
struct Node {
    value: i64,
}

fn bad_push_during_for() -> void {
    var v: Vec<heap Node> = Vec.new()
    v.push(new heap Node { value: 1 })
    for item in v {
        v.push(new heap Node { value: item.value })
    }
}
```

### 5.6 反例：窄化期内改写被窄化位置（`E0202`）

```jenny expect=E0202
struct Node {
    value: i64,
}

fn bad_mutate_narrowed() -> void {
    var p_opt: heap? Node = new heap Node { value: 1 }
    if p_opt != null {
        p_opt = new heap Node { value: 2 }
    }
}
```

### 5.7 反例：use-after-own（`E0201`）

```jenny expect=E0201
struct Node {
    value: i64,
}

fn consume(own n: heap Node) -> void {
    drop n
}

fn read(n: heap Node) -> i64 {
    return n.value
}

fn bad_use_after_own() -> i64 {
    val a: heap Node = new heap Node { value: 1 }
    consume(own a)
    return read(a)
}
```

### 5.8 反例：同根进入序 `p.extend(own p)`（`E0201`）

```jenny expect=E0201
struct Node {
    value: i64,
}

impl Node {
    fn extend(mut self, own other: heap Node) -> void {
        self.value += other.value
    }
}

fn bad_same_root_own() -> void {
    var p: heap Node = new heap Node { value: 1 }
    p.extend(own p)
}
```

### 5.9 反例：消费型解包后继续读取无空位宿主（`E0201`）

```jenny expect=E0201
struct Boxed {
    value: i64,
}

enum OptBox {
    Some(heap Boxed),
    None,
}

fn inspect(o: OptBox) -> i64 {
    match o {
        OptBox.Some(b) -> { return b.value }
        OptBox.None -> { return 0 }
    }
}

fn bad_read_after_own_pattern() -> i64 {
    val opt: OptBox = OptBox.Some(new heap Boxed { value: 1 })
    if opt is OptBox.Some(own inner) {
        drop inner
    }
    return inspect(opt)
}
```

### 5.10 反例：同根双 `mut` 实参（`E0106`）

```jenny expect=E0106
fn bump(mut a: i64, mut b: i64) -> void {
    a += 1
    b += 1
}

fn bad_double_mut() -> void {
    var x: i64 = 0
    bump(mut x, mut x)
}
```

### 5.11 反例：只读实参命中同调用 `MutBorrowed`（`E0106`）

```jenny expect=E0106
fn add_to(mut a: i64, b: i64) -> void {
    a += b
}

fn bad_mut_and_read() -> void {
    var x: i64 = 1
    add_to(mut x, x)
}
```

### 5.12 反例：普通参数隐式脱壳（`E0216`）

```jenny expect=E0216
struct Node {
    value: i64,
}

fn take_val(n: Node) -> i64 {
    return n.value
}

fn bad_implicit_deref() -> i64 {
    val p: heap Node = new heap Node { value: 1 }
    return take_val(p)
}
```

### 5.13 反例：禁止为指针类型声明方法（`E0105`）

```jenny expect=E0105
struct Node {
    value: i64,
}

impl heap Node {
    fn foo(self) -> void {}
}
```

### 5.14 反例：结构体字段单独移出（`E0214`）

```jenny expect=E0214
struct Node {
    value: i64,
}

struct Pair {
    a: heap Node,
    b: heap Node,
}

fn bad_partial_move_field(own pair: Pair) -> heap Node {
    val pa: heap Node = own pair.a
    return pa
}
```

### 5.15 反例：定长数组元素单独移出（`E0214`）

```jenny expect=E0214
struct Node {
    value: i64,
}

fn bad_partial_move_array(own arr: [2]heap Node) -> heap Node {
    val x0: heap Node = own arr[0]
    return x0
}
```

### 5.16 反例：结构体定长数组字段元素单独移出（`E0214`）

```jenny expect=E0214
struct Node {
    value: i64,
}

struct Pool {
    slots: [2]heap Node,
}

fn bad_partial_move_struct_array(own pool: Pool, i: isize) -> heap Node {
    val s0: heap Node = own pool.slots[i]
    return s0
}
```

### 5.17 反例：结构体构造缺少必填字段（`E0314`）

```jenny expect=E0314
struct HttpClientConfig {
    port: i64 = 8080,
    api_key: String,
}

fn bad_incomplete_construct() -> HttpClientConfig {
    return HttpClientConfig { port: 8080 }
}
```
