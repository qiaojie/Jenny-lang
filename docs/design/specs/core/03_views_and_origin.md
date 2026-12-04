# MVP 规范 · core/03：视图与溯源（Views & Origin Calculus）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L0 安全公理层
> **验证状态**：誊写自旧卷已过推演部分 + GAP 修复重写；待 M0 复审
> **旧卷出处**：`archive/v2.0/specs/01_memory_and_ownership.md` §4/§6.1/§6.2；`JENNY_FORMAL_SPEC_v2.0.md` §4.3
> **新裁定落地**：返回视图 Origin 分层规则（0 源禁止 / 1 源直通 / 多源联合）；借用终点词法基线；视图元素容器处置（见 §1.3）
> **F 批次修订**（2026-10-22）：F5（闭包视图谓词两分）、F8（路径级冻结扩展 + 出口时序）；方案见 [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)
> **2026-10-23 Arena 三轮收敛**：§3.1 E0203 从"位置禁令"精化为"寿命比较禁令" + 同域豁免【vNext】（第三轮起 `arena T` 转运行期校验胖指针、离开 `IsView` 家族，豁免的 arena 动机被吸收，原则保留）；附录 A Arena 条款改写——local arena 蒸发为栈动态分配（2026-10-24 定名 `new stack [n]T { fill: v }`，next/07，零新类型构造器），显式 arena = 单所有者批量借用域（`arena T` 16B 胖指针，记号 2026-10-24 随命名提案拍板追认）。
> **公理层落地**（2026-10-28，[落地批次](../../../plan/archive/k5_landing_batches_plan.md) B3）：§1.1 `Fiber` 借用实参改按 `FrameBorrows` 正向定义；§2 来源改为 `In` / `Place` 两种形参令牌与路径规则；§3.3 / §3.3a 改为按合法令牌判定的返回与 `mut` 去向规则；新增 §3.6 两层摘要、§3.7 调用方应用；公理见 [core/00](./00_memory_model.md) §11（A4、A6、A12）。
> **MVP 边界**：无 `gc T`（旧 E0215 托管对象条款整类不适用）、无 Arena（视图元素容器随之 deferred）、无 `dyn`、无 FFI `CStr` 溯源。
> **2026-10-23 第四轮**：附录 B 新增 B.4——`from` 标注获 arena 检查消除第二动机，M4 判据扩展为"误拒频率 + 消除率"二元实测，两动机语法须统一设计。
> **2026-11-24 `P-35` 拍板、`S2.3-1b` 注记**：Arena 品牌系统已整体移除（next/04 第十三轮第 49–51 条），Arena 场景不再设签名级域标注；视图场景的 `from`（§3.3 deferred 逃生舱）维持单一维度判据（误拒频率），与 Arena 彻底脱钩。
> **2026-10-24 第六轮注记（历史）**：arena 场景曾拍板品牌参数，已由上条 `P-35` 取代。

---

## 1. 视图谓词 `IsView`

### 1.1 定义

$$\text{IsView}(\tau) \iff \tau \in \{\texttt{str},\; \texttt{[]T},\; \texttt{fn(A)->B}\} \;\lor\; \exists f \in \text{Fields}(\tau),\; \text{IsView}(\text{Type}(f))$$

视图是**非拥有的栈绑定借用投影**：零堆分配、零 RC、生命周期严格小于源。

**栈胖指针 `dyn Trait` / `mut dyn Trait` 同属视图**（2026-10-25，随 `dyn` 回归生效）：它们是调用处隐式擦除的栈借用（next/01 §2.1），按本节公理处理；`heap dyn` / `gc dyn` 不是视图。

**闭包谓词两分（2026-10-22 F5 修订）**：(a) **类型层**——`fn(A)->B` 一律视为可能含借用捕获，`IsView` 为真：「是否含借用捕获」是值属性，接收方从类型分不出，故谓词保守取真；**零捕获豁免只在构造点判定**（捕获清单为空的闭包值在构造点可静态确证无借用，可直接 `return`/存入）；(b) **参数层**——任何 `fn(A)->B` 形参只覆盖本次调用：被调方不得 `return` 之、不得存入堆/容器/更长寿绑定（违者在被调方报 `E0205`/`E0203`）。**唯一受控例外**（2026-10-25 表面统一 S5，S1 推演 S-1 / S-2）：`FiberScope.spawn_local` 可把栈闭包保存到所属 `fiber.scope` 调用的汇合点——前提是实参为闭包字面量（环境移入作用域持有的子任务帧）、子任务全部捕获项的 Origin 位于 `fiber.scope` 调用之外，借用持续到汇合点；规则与安全论证见 [next/02 §4](../next/02_concurrency_and_fiber.md)。

**`Fiber` 值按闭包谓词两分处理【vNext】**（2026-10-26 裁定 D-1；2026-10-28 B3 改为正向定义，M-K2-01、M-K2-06、M-H1-01、M-K5-05）：调用 `async fn` 得到的冷 `Fiber<T ! E>` 打包了实参，其中可能有对调用方存储的借用，与闭包的借用捕获同构：

- **`FrameBorrows`**：按 [core/02 §2.6](./02_ownership_and_borrowing.md) 形参落点表与形参类型，正向列出调用点对调用方存储的依赖：
  | 形参形态（`async fn`） | 落点 | 对调用方的依赖 |
  | :--- | :--- | :--- |
  | 默认只读、按指针传入（`heap T`、按地址传的 `UniqueMove`、泛型只读形参） | 调用方位置 | `PlaceRoot(a_p)`（§3.7） |
  | 默认只读、按值搬入帧（`String`、> 16B 值；位模式副本，调用方仍是所有者） | 异步帧 | `PlaceRoot(a_p)` |
  | `mut` 形参（含 `mut self`、平凡值） | 调用方位置（原地借用，core/02 §2.1 第 4 条） | `PlaceRoot(a_p)`，独占 |
  | 实参路径最后一条非所有权边是 `gc` 共享边（含 `mut self` 接收者） | 调用方位置 | 调用方为该借用建立的见证锚定根 `{w}`：局部令牌，作用域为包含该调用表达式的最小词法块 |
  | 默认只读、按值复制的 `TrivialCopy` 非视图（`i64`、`[N]u8`、`arena T`） | 被调方副本 | 无 |
  | `own` 非视图形参 | 被调方所有 | 无 |
  | 任意模式的视图类型形参（含视图类型的 `own` 形参、`dyn`、栈闭包） | — | `Origin(a_p)`（即 `In`） |
  | 类型含类型形参者 | 按上述各行取并 | — |

  $\text{FrameBorrows}(\text{调用点}) = \bigcup_p \text{依赖}(a_p) \setminus \{\texttt{Static}\}$。新增传参形态时只在落点表与本表补行。本表与原“除三种外全部算借用实参”的排除法逐行一致；排除法对经 `gc` 路径的非视图实参给出空 `Origin`，本表改由 `{w}` 承接（K5 J5）。
- **(a) 类型层**：$\text{IsView}(\texttt{Fiber<T ! E>})$ 保守取真；**零借用豁免只在构造点判定**——$\text{FrameBorrows} = \varnothing$ 时，所得 `Fiber` 可 `return`、存入、交给非结构化投递入口；
- **(b) 值的 Origin**：有借用时 $\text{Origin}(\text{fut}) = \text{FrameBorrows}(\text{调用点})$，按 §3 公理冻结源直到它被 `.await` 消费或析构（`mut` 实参按 core/02 §2.1 第 4 条独占）。含 `{w}` 时 `Fiber` 的 Live 须落在 `{w}` 的作用域内：返回报 `E0207`，存入更长寿位置报 `E0203`；
- **(c) 参数层**：经形参、返回值、泛型实参、容器或擦除得到的 `Fiber` 无法证明豁免，按视图处理；`.await` 这样一个调用点不可见的 `Fiber`，结果的 Origin 取 $\subseteq \text{Origin}(\text{fut}) \cup \{\texttt{Static}\}$（视图流来源 ⊆ `FrameBorrows`，K2-T1）；
- 直接 `.await` 不受影响（借用在同一语句内用完）；`fiber.scope` 的受控例外不变；非结构化投递入口（`fiber.spawn_local`、`SyncContext.spawn`、`WorkPool.spawn_parallel`）的实参须满足豁免，否则报 `E0205`（next/02 §2.3）。

### 1.2 结构体视图传染（自动推导，零标注）

含 `str` / `[]T` 字段的 `struct` 自动判定为栈绑定视图（无需 `view` 关键字），继承全部视图约束。`enum` 变体载荷同等传染：任一变体载荷含视图类型的 `enum` 判定为视图；`match`/`is` 解构出的视图载荷绑定经宿主枚举变量溯源（core/02 §4.6）。

### 1.3 视图元素容器（MVP 裁定：deferred）

`Vec<str>` 这类"元素为视图的容器"需要 Arena 轨道承载底层缓冲（旧 S1-PATCH-6 方案依赖 Arena），而 Arena 在 MVP deferred。因此：

- **MVP 禁止构造视图元素容器**：具体视图类型直接写出（`Vec<str>`、`Vec<[]T>`、`SlotBuf<str>`、`SlotPut<str>`）报 **`E0203`**（零叠报 `E0515`）；泛型代码中的容器元素位由蓝图约束 `Vec<T: NonView>` / `SlotBuf<T: NonView>` / `SlotPut<T: NonView>` 在泛型定义处与实例化点校验，缺 `NonView` 报 **`E0515`**（`P-33`）；
- `split` 类 API 在 MVP 返回**拥有型元素**（`Vec<String>`）；
- 回归条件：栈动态分配（`new stack`，next/07）或显式 arena（next/04）落地后，按"元素为视图 → 容器整体传染为视图 + Origin 并集传播"规则加回。第三轮注：`arena T` 元素（运行期校验胖指针、非视图）入容器**天然合法**，无需豁免。

## 2. `Origin(e)` 溯源演算

对每个满足 $\text{IsView}$ 的表达式 $e$，编译器静态计算 $\text{Origin}(e)$：一组**来源令牌**（2026-10-28 落地，M-K1-01、M-K1-02、M-K5-01；core/00 §10.1、A4）。

| 令牌 | 含义 | 能否流出函数 |
| :--- | :--- | :--- |
| `Static` | 字符串字面量、`literal` 驻留池 | 能 |
| `In(p)` | 形参 `p`（含 `self`）的值**已经携带**的视图所引用的外部存储；`p` 的类型可能含视图（`IsView`，或含类型形参）时存在 | 能（返回值与 `mut` 去向） |
| `Place(p)` | 形参 `p` **自身的存储位置**——从 `p` 的非视图部分派生视图时借的就是它 | 只在落点为调用方位置时能流向返回值（§3.3） |
| `In(env)` | 闭包或函数值的借用捕获与捕获的视图；`copy` / `own` 捕获存放在闭包环境自身，不产生令牌 | 能 |
| 局部令牌 | 局部变量 `{x}`、语句级临时值 `Temp_stmt`、arena 借用绑定 `{b}`、arena 直接访问的域所有者位置、`gc` 路径借用的见证锚定根 `{w}` | 不能 |

同一形参可以同时提供两种存储，二者寿命不同：`struct Req { path: str, body: heap Buf }` 中，`r.path` 指向调用方的存储（`In(r)`），`own r` 析构时不受影响；`r.body.bytes.as_slice()` 指向 `r` 自己拥有的缓冲（`Place(r)`），`own r` 析构时一并释放。

**路径规则**：视图总从某个位置派生（core/02 §3.5）。位置是从根出发的边序列，边分三种（core/00 §10.1 路径分类）：

| 边 | 例 | 冻结根能否稳住目标 |
| :--- | :--- | :--- |
| **所有权边** | 内联字段、元组组件、`[N]T` 元素、`heap T` 解引用（后缀穿透 `p.f` 与显式前缀 `*p` 是同一条边，`PlaceRoot(*e) = PlaceRoot(e)`，core/02 §2.3.1）、`Vec` / `SlotBuf` 元素、`heap dyn` / `heap fn` 解引用、guard（`borrow T`）解引用（`*g` 同）| 能：目标只有这一条所有者链 |
| **视图边** | 解引用视图值：`str`、`[]T`、视图字段、栈 `dyn` | 目标是外部存储，已有自己的 `Origin` |
| **共享边** | `String` 内容（计数母串，[core/05 §5](./05_storage_classes.md) 第 2 行）、`gc T` / `gc dyn` / `gc fn` 解引用、`arena T` 解引用、`handle(own) T` / `handle T`（主柄与弱柄，只经 guard）、`shared(mode) T`（只经临界区绑定）、`raw T` | 不能：目标另有别名或另有所有者 |

自左向右扫描路径，以**最后一条视图边或共享边**为准：

1. **全是所有权边**：来源是根的位置——根是形参 `x` 时得 `Place(x)`，是局部时得 `{x}`；
2. **最后经过视图边**：来源是该视图值的 `Origin`；从形参出发经所有权边到达的视图字段得 `In(x)`；
3. **最后经过共享边**：按该存储类别的规则——
   - **`String` 内容**：强持有位置本身是保活依据、内容不可变，从持有份额的绑定派生的视图冻结该绑定，来源记到该绑定（形参得 `Place`，局部得 `{x}`），结论与规则 1 相同；
   - **`gc`**：从托管对象派生视图禁止（`E0215`，next/03 §8.1）；调用点一侧见 §3.7；
   - **`arena`，经 `get()` / `get_opt()` / `get_mut()`**：借用绑定 `b` 持有域读者计数，只覆盖 `b` 的存活区间，**`b` 是自己的来源根**，`Origin = {b}`（局部令牌）；
   - **`arena`，直接访问**（L0 同作用域证明，next/04 §4.1；`P-35` 移除品牌）：来源是能证明域存活的域所有者位置，一律为局部令牌（D6-a′：被调方自己派生的 arena 来源不流出，读者计数不跨函数移交）；
   - **`handle` / `shared` / `raw`**：`handle`（主柄 `handle(own) T` 与弱柄 `handle T`）只能经 guard 访问，不自动脱壳（core/02 §2.5 第 7 条），guard 解引用是所有权边；`shared` 只在临界区闭包内可达，闭包返回类型被 `E0709` 限为非视图；`raw` 属用户担保区。

由此：

$$\begin{aligned}
\text{Origin}(\text{字符串字面量}) &= \{\texttt{Static}\} \\
\text{Origin}(\text{借用绑定 } b) &= \text{按宿主路径的路径规则}\quad\text{（core/02 §4.1）} \\
\text{Origin}(f(e_1,\dots,e_n)) &= \text{由 §3.6 摘要与 §3.7 调用方应用确定}
\end{aligned}$$

`r.path` 走视图边得 `In(r)`，`r.name.as_str()` 走所有权边得 `Place(r)`：旧式 $\text{Origin}(x.\text{field}) = \text{Origin}(x)$ 在自有字段上不成立，函数内部同样按路径规则求值。

**下标是位置**（2026-10-26 全量推演 C-18）：下标表达式 `x[i]` 作接收者、字段访问的前缀或视图源时是位置（place），不复制。宿主像借用绑定一样，锁定到该语句结束或所派生视图的 Live 结束。只有绑定到变量或按值传递时，才按 core/01 §2 的元素三分流处理。于是 `fn first(v: Vec<String>) -> str { return v[0].as_str() }` 合法：`v` 是默认只读的 `UniqueMove` 形参，落点为调用方位置，`Origin = {Place(v)}`。

非视图类型的独立局部绑定是自身的数据根（$\text{Origin}(x) = \{x\}$），不因初始化右值借用他变量而被污染（`val sub: String = s.sub_string(...)` 不传染 `s`）。

## 3. 五条静态封锁公理

### 3.1 禁止超寿命驻留（`E0203_VIEW_STRUCT_ESCAPE`）—— 2026-10-23 精化

**基本形（寿命比较禁令）**：视图不得驻留于**比其 Origin 源更长寿的位置**。以下枚举禁令均为该基本形的推论（堆/static/错误载荷恒比栈源长寿）：

- 装箱为 `heap View`；存入非视图结构体字段、错误载荷、全局 `static`；`return` 给比源更长寿的宿主（见 3.3）。

~~**同域豁免【vNext】**（2026-10-23）~~——2026-10-28 撤销（M-K1-12，core/00 §4.1）：arena 对象不承载视图（`literal` 除外，`E0327`），arena 内互指用 `arena T` 胖指针。

**擦除点与 7 类擦除入口位置清单**【vNext】（2026-10-28 落地，M-K4-06；2026-10-31 S1.4b-3 补齐 7 类入口与 `mut dyn` 双向封锁；core/00 A12）：
1. **堆/托管擦除载体**：具体类型擦除为 `heap dyn` / `gc dyn`、闭包擦除为 `heap fn` / `gc fn` 时，`IsView` 为真的内容在擦除点被拒（`E0203`；借用捕获进入 `heap fn` / `gc fn` 报 `E0205`），所以这四种擦除载体都不是视图（谓词封闭表见 next/01）。
2. **栈 `dyn Trait` / `mut dyn Trait` 借用视图的 7 类擦除入口位置与统一来源公式（S1.3 B3 / S1.4b-3；2026-11-06 `P-25` 统一；2026-12-04 裁定 `Q1=A` 补齐 `catch` 与后缀 `?`）**：栈 `dyn Trait` 与 `mut dyn Trait` 满足 `IsView = true`，物理布局为 16B `{ data_ptr: *void, vtable_ptr }`（`data_ptr` 指向被擦除源值的存储位置，next/01 §2.1）。在以下全部 **7 类语法位置**（及包裹在其内层的括号、`if`、`match`、`??`、`catch` 含成功边与恢复臂、以及后缀 `?` 解包具名位置——其中 `catch` 成功边与后缀 `?` 仅在栈 `dyn` 擦除位按就地借用宿主位置处理，与 `??` 同构，普通值/实参位的 `o?` 仍按 [core/01 §6](./01_types.md) 第 4 条消费）均执行 `impl Trait for T` 实例存在性校验（缺失报 `E0512_DYN_ERASURE_WITHOUT_IMPL`；切片与 `str` 的擦除同样校验 `impl`，元素类型不符报 `E0512`；`[N]T`、`Vec<T>`、`String` 按各自原类型查 `impl`，不隐式转为 `[]T` 或 `str`，要用切片或字符串视图的 `impl` 须显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`），并对一切**具体类型源 `x`**（非 `dyn`/`mut dyn`）统一计算栈 `dyn` 的来源令牌：
   $$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$
   即不区分 `x` 是非视图、纯视图（`[]T` / `mut []T` / `str`）、只含视图的记录还是含拥有字段的复合视图，栈 `dyn` 一律同时借宿主位置 `PlaceRoot(x)`（字符串字面量在 `.rodata` 有静态只读头，取 `PlaceRoot(literal) = {Static}`；其他非位置右值临时值取 `Temp_stmt`）并继承 `x` 自身的视图来源 `Origin(x)`（非视图的 `Origin(x) = \varnothing`）。当源表达式 `d` 本身已是只读 `dyn Trait` 时，按值转发其胖指针（$\text{Origin}(d)$ 保持不变，不叠加 `PlaceRoot(d)`）；**当源表达式 `d` 本身已是独占视图 `mut dyn Trait` 时（2026-12-04 `P-38` Q9，关闭 `D369`），转发改为双轨借链独占重借**：存储来源保持 $\text{Origin}(d)$，借链令牌集为 $\text{Loan}(d) \cup \{\texttt{loan:}d\texttt{@seq\#gen}\}$，在接收目标活跃期内双向锁定 `d` 及其祖先借链（禁止读写 `d` 或并发复制 `d`）。`heap dyn` / `gc dyn` 仍拒绝视图，包括 `heap` 壳里装着视图的值，可空去向（`(heap dyn Trait)?`）走同一处判定（`E0203`）：
   1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Reader = b`）；
   2. **赋值语句右值**（`d = b`）；
   3. **函数 / 方法 / 闭包调用位置实参**（`consume(b)`，形参为 `dyn Trait` 或含 `dyn Trait` 的复合类型）；
   4. **`return` 返回表达式**（`return b`，受 §3.3 返回视图溯源约束）；
   5. **结构体构造字面量字段初始化式**（`new Pair { d: b }`）；
   6. **枚举 / 错误变体构造载荷**（`Wrapper.Item(b)`）；
   7. **固定数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。

   **按位复制的只读形参擦除后返回（2026-11-06 用户裁定，台账 D10；`P-25` DO-4 收窄 1；2026-11-22 `G-32` 修订）**：以 [core/02 §1](./02_ownership_and_borrowing.md) 为准，视图与 `TrivialCopy` 正交（视图不属于 `TrivialCopy`）。只读形参 `p` 的 $\text{Place}(p) \in \text{Legal}(\text{ret})$ 当且仅当 `p` 非按位复制值（即既非 `TrivialCopy`，也非纯视图 `[]T` / `str` 或仅由视图字段与 `TrivialCopy` 字段组成的记录，如 `struct Sc { s: []i64, n: i64 }`；§3.3）。上述按位复制只读形参的落点均为被调方帧副本，擦除为栈 `dyn` 后返回报 `E0207`（语料 `E0207-N25`、`E0207-N28`）。

3. **独占视图（`mut []T` 与 `mut dyn Trait`）双轨令牌模型与双向封锁（S1.3 M5 / S1.4b-3；2026-12-04 `P-38` Q4/Q9/Q11/Q12 升级，关闭 `D367`/`D369`）**：
   - **字段禁令（Q4）**：`IsExclusiveView`（`mut []T`、`mut dyn Trait` 及含其的元组/可空/结果）**禁止**作为 `struct` / `enum` / `[N]T` 字段（报 `E0203`），首版仅允许元组 `(mut []T, ...)`（支撑 `split_at_mut` 与包装函数）；
   - **创建前置条件**：构造 `mut []T`（如 `v.as_mut_slice()`、`a.as_mut_slice()`）或从非独占源擦除构造 `mut dyn Trait` 要求源位置 `e` 为可变位置（`var` 或 `mut` 形参，否则报 `E0106_READONLY_PARAM_MUTATION`），且未处于 `Borrowed` / `MutBorrowed` / `FrozenByView` 状态（否则报 `E0202_VIEW_INVALIDATION`）；
   - **双轨令牌（存储 `Origin` + 借链 `Loan`）**：每个含视图的绑定/表达式独立维护两条轨道——① **存储 `Origin`**（沿用现有集合，并新增 `arena_local:m@seq` 供 `arena(mut) []T.get_mut()?` 参与 `E0203`/`E0207`/`E0328` 检查而不加入普通绑定锁）；② **借链 `Loan`**（每个独占视图绑定 `x` 带唯一身份令牌 `loan:x@seq#gen`，其中 `seq` 为绑定全局唯一序号以防内外层同名遮蔽撞牌，`gen` 随常规重赋递增）；
   - **规则 0（统一祖先冲突原则）**：任一表达式/调用中若对同一独占视图或同一宿主存在**独占使用**与**其他任意读/写使用**的 `Loan` 或 `Origin` 祖先相交（或同一位置被二次独占），一律拒绝（调用内报 `E0106`，跨语句活跃期内报 `E0202`；独占借用活跃期内对源/祖先的直接只读访问报 `E0106`）；
   - **16 类流向与后代回写转移（Q9/Q11/Q12）**：独占视图的只读降级、独占重借、元组包装/解构（撤销原 S4a 只读化）、`slice_mut`、`split_at_mut`（`@builtin(..., disjoint_pair = "true")`，满足 `I-Disjoint` 两个兄弟分量仅各自借父 `loan:m@seq#gen` 而互不冲突）、元素借用、`for`、闭包捕获、重赋值（常规重赋三态放行并 `gen++`；后代回写 `cur = t` 要求 **`t` 须 `Alive`** 并置 `Moved`，豁免 `cur` 因同次拆分兄弟持 `loan:cur@seq#old` 的 `MutBorrowed`，关闭 `C-B1`）、跨调用 `FlowImpl`/`FlowContract` `reborrowParams`（`ret`/`dests` 记录所有视图形参的借链流向；无 `FlowImpl` 被调保守把所有视图实参的 `Loan` 并入结果与 `mut` 出参，`IsExclusiveView` 实参另并入自身 `loan:arg`）均由双轨模型统一裁定；完整 16 条流向表见 [`P-38` §3.3](../proposal/explicit_mut_slice_proposal.md)。

### 3.2 活跃区间源冻结（`E0202_VIEW_INVALIDATION`）

- 局部视图 `val v = ...` 的**活跃区间 $\text{Live}(v)$ 基线 = 词法作用域**（从定义点到所在块结束）——这是规范基线（裁定：先紧后松）；
- 编译器实现可将活跃区间放宽至 CFG 末次使用（反向活跃分析），但放宽必须经规范追认后方可放行（防规范/实现漂移）；
- 在 $p \in \text{Live}(v)$ 处，对任意 $s \in \text{Origin}(v)$：禁止 `f(mut s)`、`own s`、`s = ...` 重赋值（违者 `E0202`）；
- **路径级冻结扩展（2026-10-22 F8 修订）**：禁令名单扩到**根之下会释放/覆盖视图所指向存储的位置写入**——`box ∈ Origin(v)` 时，`Live(v)` 内 `box.ptr = null` / `box.ptr = other` / `box.ptr.take()` 等报 `E0202`（core/02 §3.1.7 覆写三步只保证写入前旧值安全析构，不解除本禁令）；
- **~~元素内容冻结（`elemFrozen`）~~（2026-12-04 `P-38` 退役）**：原面向单一 `[]T` 的隐藏标志 `!ro` 与 `!ef`（`elemFrozen`）随显式只读 `[]T` 与独占可变 `mut []T` 分离整体删除；`[]T` 恒只读（写元素在类型层直报 `E0106`），`mut []T` 与 `mut dyn` 统一由 §3.1 第 3 条的双轨 `Origin` + `Loan` 模型管辖——从 `m[i]`、`c[i]` 或 `for` 派生的只读借用绑定/视图携带 `loan:m@seq#gen` 或宿主根冻结，在其活跃期内双向禁止经 `m` 或宿主写元素或并发重借（报 `E0202`）；内联切片单元素下标 `outer.as_slice()[0]` 直接按值读取非 `Copy` 元素仍报 `E0211`。
- **出口时序（2026-10-22 F8 修订）**：块出口**先结束相关视图的 $\text{Live}$，再析构源**——视图与源同点死亡不构成冲突；这一次序要求视图类型没有用户析构钩子，所以满足 `IsView` 的类型禁定义 `drop` 钩子（`E0226`，core/02 §3.4 第 9 条）；
- **块出口局部令牌拦截（2026-11-06 `P-25`）**：当词法块 $B$（含普通块、`if` 分支块、`match` 臂块、`catch` 块、`??` 右支）的块尾值 $v_{\text{tail}}$ 满足 $\text{IsView}$，且 $\text{Origin}(v_{\text{tail}})$ 含有 $B$ 内声明的局部绑定令牌（$\text{Origin}(v_{\text{tail}}) \cap \text{Locals}(B) \neq \varnothing$，含块内 `val`/`var`、拥有存储的模式绑定（`own` 绑定、值拷贝绑定）及块内 `new stack` 帧水位；**只借外层宿主载荷、不拥有存储的借用模式绑定**（core/02 §4.3）不计入，其来源归属被匹配的外层宿主——2026-11-09 用户裁定，R15 台账 D39；宿主是语句级临时值（`match mk() { E.A(x) -> … }`）时没有比臂更长寿的外层宿主，这样的借用绑定仍按块内局部计，§3.4）时，块内宿主在块出口先于块外消费者死亡：若 $v_{\text{tail}}$ 经 `return` 或函数/闭包体尾返回流出，按 §3.3 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；若 $v_{\text{tail}}$ 流入外层绑定、赋值、字段/载荷/数组元组元素或外层调用实参，报 **`E0202_VIEW_INVALIDATION`**。
- 冻结完备性论证（2026-10-28 按路径分类改写，M-S04；core/00 A5）：冻结根只稳住**全所有权路径**上的目标——唯一所有者（栈值 `T` / 独占 `heap T`）按变量名静态冻结即完备。共享路径由该存储类别承担：`String` 不可变且强持有位置保活，别名无法使内容失效；字符位于静态池或 RC 堆块，地址不随 `String` 值移动（2026-10-30 M-S1 删去 SSO 后，原“SSO 内联地址随 `own` / 重赋值移动”的风险不再存在；冻结仍禁 `own` / 重赋值 / `drop`，防止 `rc == 1` 的块被释放）；`gc` 不派生视图（`E0215`）；arena 借用绑定是自己的来源根，读者计数保活（core/05 §6）。

### 3.3 返回视图的溯源规则（`E0207_LOCAL_VIEW_RETURN_ESCAPE`）—— 2026-10-28 按令牌改写

设 $f(p_1,\dots,p_n) \to \tau_{\text{ret}}$ 且 $\text{IsView}(\tau_{\text{ret}})$（M-K1-02、M-K1-04；core/00 A4、A6）。返回值的**合法令牌**：

$$\text{Legal}(\text{ret}) = \{\texttt{Static}\} \cup \{\text{In}(p_i)\} \cup \{\text{In}(\text{env})\} \cup \{\text{Place}(p_i) \mid p_i \text{ 的落点为调用方位置（core/02 §2.6）}\}$$

每个 `return e` 须满足 $\text{Origin}(e) \subseteq \text{Legal}(\text{ret})$，否则报 `E0207`；arena 派生的局部令牌混入时报 `E0328_ARENA_VIEW_ESCAPES_CALL`（next/04 §4.2）。由此：

- 局部变量、局部定长数组 / 容器、语句级临时值、arena 借用绑定、`gc` 路径见证根 `{w}` 一律不得作源；
- `own` 非视图形参的落点为被调方所有，`Place` 非法；视图类型的 `own` 形参仍有 `In`；
- 按值传递的按位复制形参（`TrivialCopy`、纯视图或仅由视图与 `TrivialCopy` 字段组成的记录）落点为被调方副本，`Place` 非法（N1）；
- 默认只读的 `UniqueMove` 形参与泛型默认只读形参落点为调用方位置，`Place` 合法。
- **双轨借链 `reborrowParams` 的跨调用传播（`P-38` Q9，取代旧 `retRo`/`destsRo`/`retEf`/`destsEf`）**：`FlowImpl` 记录所有视图形参到返回值与 `mut` 出参的借链流向边（`reborrowRet`、`reborrowDests`）；调用点按被调摘要将对应实参的 `Loan`（对 `IsExclusiveView` 实参另加其自身 `loan:arg`）并入结果或 `mut` 出参。无 `FlowImpl` 的抽象/函数值/`dyn` 调用按 `FlowContract` 保守将全部视图实参的借链并入结果与 `mut` 出参。
- **自定义下标 `@operator("[]")` 返回视图**（2026-10-31 `S1.4c-2` / `P-15`）：当 `@operator("[]")` 返回类型 `Elem` 满足 `IsView(Elem)` 时，完全遵循本节与 §3.6 的 `FlowContract` + `FlowImpl` 溯源规则——`IsView(Self)` 时传播 `In(self)`；`¬TrivialCopy(Self) ∧ ¬IsView(Self)` 时传播 `Place(self)`（调用点 `c[idx]` 冻结宿主位置 `c`）；`TrivialCopy(Self) ∧ ¬IsView(Self)` 时 `self` 落点为被调方局部副本，`Place(self)` 不属于 `Legal(ret)`，试图返回借用 `self` 字段的内部切片在方法定义处报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。

旧分层规则（0 源禁止 / 1 源直通 / 多源联合）是签名契约 `FlowContract`（§3.6）的特例：调用点使用 `FlowImpl` 时，多源并集变为精确并集。

**异步函数**【vNext】：按值搬入帧的形参落点为异步帧，`Place` 非法；`mut` 形参虽为调用方位置（原地借用），本卷维持保守，不作返回视图源（D-1′，2026-10-26 裁定 IR-B5）。

> **deferred 逃生舱**：签名级 Origin 标注（如 `-> str from haystack`）已预留设计位置，是否启用由 M4 对 `FlowContract` 误拒案例的实测决定（2026-10-21 裁定）。

### 3.3a 写入 `mut` 位置的视图（2026-10-28 按令牌改写）

视图可能经 `mut` 形参或 `mut self` 带出调用（M-K1-03、M-K1-05、M-K1-07；core/00 A4、A6）。

1. **两档去向**：`mut` 去向 $d$ 的合法令牌只收 `In` 与 `Static`——$\text{Legal}(d) = \{\texttt{Static}\} \cup \{\text{In}(p_i)\} \cup \{\text{In}(\text{env})\}$，其中含 $d$ 入口时已有的内容 $\text{In}(d)$；`Place` 一律不得流入 `mut` 去向（同时禁止自引用结构 `x.slice = x.buf.as_slice()`）。要把 `String` / `Vec` 的切片写进 `mut` 去向，在调用点取视图：`set(mut h, s.as_str())`。外部成员（surface/02 §7 第 7 条，蓝图不可用的导入、`import c` 的调用）产出的值带外部不透明令牌 `Ext`（台账 D13 候选 B）：它既不是 `Static` 也不是 `In`，所以不在 $\text{Legal}(d)$ 内，写进 `mut` 去向报 `E0203`（台账 D30，2026-11-09 用户裁定；`h.s = m.name()`，`m` 是 `import c` 别名），同理不在 §3.3 的 $\text{Legal}(\text{ret})$ 内，返回报 `E0207`。
2. **被调方不变式（K1-I0）**：在函数体内**任一程序点**与**每个出口**（正常、错误；`async fn` 另含取消），每个 `mut` 去向满足 $\text{Origin}(d) \subseteq \text{Legal}(d)$，每个返回值满足 §3.3。检查点是一切改变去向 `Origin` 的地方：直接写入（含内部路径）、内层调用后的吸收（§3.7）、模式绑定写回。违反即在**混入点**报错：`mut` 去向报 `E0203`，返回报 `E0207`，arena 局部令牌报 `E0328`；诊断附流动链（经过哪条边、哪次调用）。
3. `mut` 去向不享受 §3.2 的出口时序豁免：它的寿命高于被调方的一切局部，局部令牌一旦混入即违反；也不需要冻结到出口：`In` 与 `Static` 指向调用方存储，被调方无从释放。
4. **泛型体按“必然合法”检查**：泛型体只编译一份，须对一切实例化都成立；类型含类型形参的去向按“可能是视图”参与检查，字典模式只编译一份也成立。
5. **调用方**：调用后按 §3.7 吸收——凡类型满足 $\text{IsView}$（按调用点实例化后的类型，含 §1.2、§1.3 的传染）的 `mut` 实参与 `mut self` 接收者，其 Origin 并入摘要中流向它的令牌的映射。

例：`fn set(mut h: Holder, s: str) { h.s = s }` 合法，调用 `set(mut h, t.as_str())` 后 Origin(h) ∋ t，`t` 先于 `h` 死亡即报 `E0202` / `E0203`；`fn bad(mut h: Holder, s: String) { h.s = s.as_str() }` 在被调方混入点报 `E0203`（`Place(s)` 不得流入 `mut` 去向）。

### 3.4 语句级临时对象封锁

**擦除位置上的 `own`（2026-11-15 用户裁定，台账 D118）：** `own x` 把值移交出来，产出的是语句级临时，`dyn` 借的是这个临时，视图活跃区间超出语句即 `E0207`——这只对 `NeedsDrop` 的 `x` 成立（`val d: dyn Show = own v`，`v` 带 `drop` 钩子或含 `Vec`）。`x` 是 `TrivialCopy` 或视图时 `own` 是空操作（[core/02 §2.1](./02_ownership_and_borrowing.md)，报 `W0203`），来源与不写 `own` 相同：`val d: dyn Show = own g` 与 `= g` 一样，`d` 借 `g` 本身（`PlaceRoot(g)`），合法。

若实参/接收者是未绑定局部变量的非视图右值临时对象（`val r = get_name().as_str()`），其在语句分号处销毁；视图活跃区间超出该语句即报 `E0207`，fix_recipe 引导拆两行（`val n = get_name()` 先绑定）。经调用吸收时同样适用（2026-10-28 落地，M-K1-08）：`Temp_stmt` 经 §3.7 并入寿命超出本语句的位置——新建绑定、已有绑定的 `mut` 去向或返回值——在调用点报 `E0207`。“语句”指脱糖后的完整外层语句（core/02 §4.7）。

`for` 语句头部迭代源表达式求值产生的临时值，其生命周期延伸覆盖整个 `for` 循环，在循环退出时按逆序销毁（P-23，回应 R-m4）：`for x in mk()`、`for i, x in mk().enumerate()` 中 `mk()` 的结果在循环期间一直存活，元素位借用合法。

### 3.5 栈闭包逃逸（`E0205_STACK_CLOSURE_ESCAPE`）

含借用捕获的栈闭包 `fn[v](...)` 是视图（$\text{Origin}(c) = \{v, \dots\}$），服从全部视图封锁公理：不得 `return`、不得存入容器、不得赋给比源长寿的绑定。**零捕获豁免（2026-10-22 F5 修订）**：捕获清单为空的闭包在**构造点**可静态确证无借用，可直接 `return`/存入；离开构造点后按类型层规则保守对待（§1.1 两分）。

### 3.6 两层摘要：`FlowImpl` 与 `FlowContract`（2026-10-28 落地，M-K1-06）

对可调用对象，**视图流摘要**是一组边 `t → d`：令牌 `t` ∈ {`In(p)`、`Place(p)`、`In(env)`}，去向 `d` ∈ {`ret`，某个 `mut` 形参或 `mut self`}，含义是调用返回（含错误返回）后 `d` 处的视图**可能**引用 `t` 代表的存储。摘要分两层：

- **`FlowImpl(f)`**：从 `f` 脱糖后的带类型 CoreIR 推导出的实际边集——对每个程序点维护各去向与局部绑定的令牌集合，内层调用按 §3.7 用其摘要更新，取全部出口处去向中出现的形参令牌；递归在调用图强连通分量上求最小不动点（初值空集、单调、格有限，必终止）；泛型体只推导**一次**，实例化时丢弃去向非视图的边与映射为空的 `In`（与 effect 的单态化推导不同：视图流诊断不得随编译模式改变）。`FlowImpl` 是推导事实，随模块编译产物产出，不进 `.jni`、不进签名，产物同时记录“本函数已通过 K1-I0”（core/04 §5.1）；
- **`FlowContract(sig)`**：只由签名决定，等于在某个与签名一致的实例化下合法的全部边——`In(p) → d`（`p` 的类型可能含视图，含 `Self`、类型形参、关联类型）、`Place(p) → ret`（`p` 在某个实例化下落点为调用方位置）、`In(env) → d`（签名是函数值类型时）。

**K1-T1**：对每个已通过 K1-I0（§3.3a）的 Jenny 实现 `f` 及其所实现或所转换到的签名 `sig`，$\text{FlowImpl}(f) \subseteq \text{FlowContract}(sig)$。因此 trait 实现、函数到函数值的转换、具体类型擦除为 `dyn` 都不需要另做摘要包含检查。

**调用点选用**：

| 调用形态 | 使用 |
| :--- | :--- |
| 直接调用具名函数（含跨模块 / `pub import` 重导出函数）、静态解析到具体类型的方法（含跨模块重导出类型的 `impl` 方法） | 目标的 `FlowImpl`（跨模块调用沿包模块图按拓扑序自底向上推导并注入被导入模块的 `FlowImpl`，surface/02 §4.4）；仅无 `.jn` 实现体的外部蓝图声明回退 `FlowContract` |
| 静态解析到未被覆盖的 trait 默认方法 | 默认方法体在 trait 定义处推导的单份 `FlowImpl`；体内经 `self` 调用的其他 trait 方法走 `FlowContract` |
| 经类型形参约束调用（泛型体内 `x.m()`）、`dyn` 方法、函数值（`fn` / `heap fn` / `gc fn`） | `FlowContract`；诊断注明“此处使用签名契约” |
| 未验证的外部目标（FFI 声明、`raw` 函数指针） | `FlowContract` 作为**假设**，属用户担保区（core/00 §2.3），计入审计报告 |

**已接受的后果**：同一个被调函数，直接调用时按 `FlowImpl` 可能被接受，改为经 `dyn`、函数值或类型形参约束调用时按 `FlowContract` 可能被拒。

### 3.7 调用方应用（2026-10-28 落地，M-K1-01、M-K1-07、M-K1-08、M-K5-05）

设调用点选用摘要 `Σ`（§3.6），实参 `a_p` 对应形参 `p`。

**令牌映射**：

- `In(p)` ↦ `Origin(a_p)`；实例化后 $\neg\text{IsView}(\text{Type}(a_p))$ 时为空；`In(env)` ↦ 被调闭包值的 `Origin`；
- `Place(p)` ↦ `PlaceRoot(a_p)`，按 §2 路径规则在调用方一侧求值：
  - `a_p` 只经所有权边到达：其根变量（或调用方自己的形参令牌）；
  - `a_p` 是非视图右值临时值：`Temp_stmt`；
  - `a_p` 的根是 arena 借用绑定或经 arena 直接访问：相应局部令牌；
  - `a_p` 的路径穿过 `gc`：同步调用的 `Σ` 中确有 `Place(p) → d` 边时报 `E0215`（调用点变体），所以 `len(g.items)` 这类不返回视图的调用不受影响；计算 `async` 调用的 `FrameBorrows` 时取调用方的见证锚定根 `{w}`（§1.1）。

**吸收**：

1. 返回值：$\text{Origin}(\text{结果}) = \{\texttt{Static}\} \cup \bigcup_{(t \to \text{ret}) \in \Sigma} \text{map}(t)$；
2. `mut` 去向：对 `Σ` 中每条 `t → d`，若实例化后 $\text{IsView}(\text{Type}(a_d))$，则 $\text{Origin}(a_d) \mathrel{\cup}= \text{map}(t)$（含 `IsView` 的 `mut self` 接收者）；
3. 吸收后立即检查：调用方自己的 K1-I0（`a_d` 是调用方的 `mut` 去向或将被返回时）与本卷寿命公理；`Temp_stmt` 混入寿命超出本语句的位置时报 `E0207`（§3.4）。

**哪些出口要吸收**：`FlowImpl` 汇总被调方全部出口的去向内容；调用方在调用后仍继续执行的每条路径上应用——

| 被调方出口 | 返回值 | `mut` 去向 |
| :--- | :--- | :--- |
| 正常返回 | 吸收 | 吸收 |
| 错误返回（调用方 `catch`、`??`，或以 `?` 继续传播） | 无视图结果 | **吸收**：被调方在错误出口前写入 `mut` 去向的视图仍在其中 |
| `async fn` 取消【vNext】 | 无 | 吸收：`mut` 实参是原地借用，被调方已直接写入调用方位置 |
| 故障（开发配置终止进程；生产配置拆除所在隔离单元） | — | 不需要：该单元之后不再执行 |

## 4. 规范性正反例语料

```jenny fragment
// ✅ 正例 1：单源直通
fn slice_of(s: str, start: i64, len: i64) -> str ! StrError { ... }
val head: str = slice_of(text, 0, 4)?   // Origin(head) = {text}

// ❌ 反例 1：多源联合下的临时对象绑架（按 FlowContract 时的保守误拒，fix_recipe 引导拆行）
val r: str = pick(a, make_temp())        // 经函数值 / dyn / 泛型约束调用时拒：Origin(r) ∋ Temp_stmt
                                         // 直接调用且 FlowImpl(pick) 只含 a → ret 时接受（§3.6）

// ❌ 反例 2：视图活跃期内修改源（E0202）
val s: []Elem = v.as_slice()
v.push(own e)                       // 拒：v 被 s 冻结
print(s[0])

// ❌ 反例 3：视图逃逸入堆（E0203）
val boxed = new heap HeaderView { ... }     // 拒：视图禁堆驻留

// ❌ 反例 4：返回局部源视图（E0207）
fn bad() -> str {
    val local: String = String.from_str(...)
    return local.as_str()           // 拒：Origin ⊆ Locals(f)
}

// ── 2026-10-22 F 批次锚点 ──

// ❌ 反例 5：闭包视图存入堆（E0205/E0203，F5 类型层保守）
save(fn[mut n](x: i64) -> void { n += x })   // 拒：fn(A)->B 类型层一律 IsView

// ✅ 正例 5：零捕获闭包构造点直返（F5 豁免）
fn make_inc() -> fn(i64) -> i64 {
    return fn(x: i64) -> i64 { x + 1 }       // 合法：零捕获，构造点豁免
}

// ❌ 反例 6：路径级冻结（E0202，F8 扩展）
val sv: str = box.ptr.as_str()                    // Origin(sv) = {box}
box.ptr = null                               // 拒：根之下覆盖视图所指向存储

// ❌ 反例 7：字段覆写冻结（E0202，F8）
val nv: str = box.name.as_str()
box.name = String.from_str("x")              // 拒：覆写三步只保证旧值安全析构，不解冻结

// ❌ 反例 8：模式绑定存活期改写宿主（E0202，F8）
match pkt {
    Packet.Data(val payload) -> { pkt = requeue(pkt) }   // 拒：payload 存活期 pkt 锁定
}

// ✅ 正例 6：视图与源同点死亡（F8 出口时序）
fn last_char(s: String) -> char {
    val v: str = s.as_str()
    return v[v.len() - 1]                    // 出口先结束 v 的 Live，再析构 s——合法
}
```

## 5. 与 core/02 的边界

- 冻结状态 `FrozenByView(s)` 的**状态机条目**定义在 02 卷 §3（σ 的取值域）；**何时进入冻结**（Live 计算、冻结触发条件）定义在本卷 §3.2——两卷通过该状态名耦合，修改任一侧须同步复审另一侧；
- 借用绑定（02 卷 §4.6）可作为中转视图源：绑定 $b$ 上产生的视图经 $b$ 溯源至宿主，适用本卷全部公理。

## 附录 A：deferred 特性衔接承诺

- **`gc T` 回归**：旧 E0215"托管对象禁创视图"的多别名条款在 GC vNext 下重新评估（移动条款已随可移动性放弃删除），回归时在本卷新增一节；
- **Arena 回归**：按 2026-10-23 三轮收敛——栈动态分配（原 local arena）蒸发为零新类型的栈分配形态（`new stack [n]T { fill: v }` → `[]T`，`Origin = {LocalFrame}` 栈视图，本卷公理直接覆盖、零新增规则，细则见 [`../../next/specs/07_stack_dynamic_alloc.md`](../next/07_stack_dynamic_alloc.md)）；显式 arena（`arena T`）为单所有者批量借用域，第三轮定为 **16B 运行期校验胖指针**（离开 `IsView` 家族、自引用结构零标注合法、活性由表项代际号校验，第八轮起非平凡对象只读、派生借用持域级读者计数，细则见 [`../../next/specs/04_arena.md`](../next/04_arena.md)）；视图元素容器随之解禁（§1.3）；
- **FFI `CStr`**：`Origin = {Temp_ffi}` 局部临时溯源规则随 FFI 章节回归。

## 附录 B：与 Rust 显式生命周期（`'a`）的能力对照与补救通道

> 定位：M4「是否启用签名级 Origin 标注（`-> str from x`）」的决策依据档案。结论：移除 `'a` **零安全性损失**（五条公理保全），全部是表达力损失且表现为**保守误拒**；补救通道是一架梯子，运行期借用是末位而非唯一。

### B.1 六项能力对照

| Rust `'a` 能力 | Jenny 现状 | 丢失程度 | 补救通道 |
| :--- | :--- | :--- | :--- |
| ① 签名级"返回值借自哪个参数"（`fn first<'a>(x: &'a str, y: &str) -> &'a str`） | §3.3 第 3 层保守并集，y 被无谓冻结 | ❌ 真实损失（规范已自认，M4 待实测） | R2 `from` 标注（预留逃生舱） |
| ② 分离编译下签名即完整契约 | Origin 是流分析，`.jni` 只写 `-> str` 时调用方只能保守并集 | ❌ ①的模块边界投影 | 同 R2 |
| ③ 多字段不同寿命的视图结构体（`Ctx<'a,'b>`） | Origin 根级并集，无逐字段分离，整体冻结到最短源 | ❌ 部分损失（保守误拒） | R3 字段级精度 / R4 Arena 域化 |
| ④ HRTB（`for<'a> Fn(&'a str)`） | F5 参数层规则（只覆盖本次调用）等价覆盖常见用途 | △ 大半保住；高阶"返回可用于任意源的闭包"写不出 | R5 运行期借用 |
| ⑤ outlives / 型变（`'a: 'b`、协变） | 无继承子类型体系，需求≈0；Arena 采用无品牌运行期校验胖指针（next/04 第十三轮 `P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌） | ✅ 基本无损失 | — |
| ⑥ "程序员比检查器懂得多"的显式通道 | 两阶段迭代替代（诊断 → 重构/降级） | △ 换形式；复杂借用图高阶 API 代价真实存在 | R0–R5 阶梯 |

### B.2 补救通道阶梯（收益/代价对照）

两类静态失败必须区分：**I 类 = 客观安全但表达不出**（①②③属此类，Rust 靠 `'a` 静态可证）；**II 类 = 真不可判定**（运行期索引、条件别名、图遍历游标）。**对 I 类付运行期税是本末倒置**；运行期借用的设计本位是 II 类（core/00 §2.3 分层）。

| 通道 | 收益 | 代价 | 适用 |
| :--- | :--- | :--- | :--- |
| **R0 静态轨道内重构**（fix_recipe：拆行/拆函数/调整绑定） | 零运行期成本、零标注、保持全部静态保证 | 代码形态被检查器支配；API 设计者无法要求调用方重构时不可用 | 语句级临时封锁、局部代码 |
| **R1 返回拥有值**（`String` 替代 `str`；`Vec<String>` 替代 `Vec<str>`） | 简单、绝对安全、AI 友好（无借用推理面） | RC retain O(1) / `sub_string` MVP 拷贝 O(n)；语义从"借"变"造"，大对象热路径有真实成本 | 跨模块边界、结果需比源长寿；MVP `split` 已采用 |
| **R2 签名级 Origin 标注**（`-> str from haystack`，deferred） | 精确恢复 ①②；零运行期成本；复用现有 Origin 机制；`.jni` 契约完整化；关键字轨与命名提案同向 | 规范 +1 构造、检查器 +1 规则；**非信任标注**——定义处须校验实现体满足声明（收窄约束），调用处按声明溯源，分离编译闭合 | ①②（多源参数选择性返回） |
| **R3 字段级 Origin 精度** | 治③，零标注零运行期成本 | 编译器/规范复杂度显著上升（路径树、部分冻结），诊断更难解释，边际收益递减 | ③；MVP 不值得，vNext 视实测 |
| **R4 Arena 域化**（vNext） | 把"不同寿命"变"同寿命"——问题类消失而非被解；与 §1.3 视图元素容器回归联动 | 依赖 Arena 落地（deferred）；改变分配策略为批量死亡 | ③的结构性场景（解析器上下文、IR 图） |
| **R5 运行期借用**（`rcheck`/`borrow T`，vNext） | 完全通用，可表达真动态借用图 | 计数槽位/侧表开销、可恢复级故障风险、显式声明负担、`!Send` 传染、逃逸审计（`@safe`） | **II 类专属**；对 I 类是错配 |

### B.3 决策阶梯与 M4 判据

误拒发生时的推荐次序：**R0 → R1 → R2（若启用）→ R5 兜底**；R3/R4 为结构性解，按阶段评估。

M4 启用 R2 的量化判据：统计 seed_10 与真实代码中多源返回误拒的频率与处置去向——若误拒显著迫使代码掉进 R5（付运行期税于静态可证场景）或大范围 R0 扭曲 API，则启用 `from` 标注；反之保持 deferred，I 类由 R0/R1 吸收。

### B.4 第四轮增补：`from` 的第二独立动机与 M4 判据扩展（2026-10-23）

Arena 第三轮收敛后，`from` 标注获得**独立于 R2 误拒修复的第二动机**：`arena T` 运行期校验胖指针（next/04）的**检查消除优化通道**——编译器可静态确证 arena 从属关系时，免去运行期控制块校验：

- **L0 局部 Origin 流推导**：零标注，函数内 `arena.new()` 直接返回的对象天然可证；
- **L1 签名级 `from x`**：跨函数边界的从属声明（如 `fn make_node(a: Arena) -> arena(a) Node`）；
- **L2 字段级锚定**（`arena(self.arena) Node`）：自引用结构体内字段的从属声明。

三条硬性原则：① 标注**必须被校验**——定义处检查实现体满足声明，**虚假标注 = 编译错误**（非信任标注，与 R2 语义一致：收窄约束而非断言信任）；② **回退运行期检查是安全默认**——静态推不出只损失性能、不产生诊断噪音（不报警、不引导；**2026-10-26 next/04 第十一轮改为**：证明不了时直接访问报 `E0329`，由用户写显式 `get()`）；③ **消除率进 `--ai-json`** 指标，供 M 系评审实测。细则见 [`../../next/specs/04_arena.md`](../next/04_arena.md) §4.3。

由此 **M4 判据扩展**为二元实测：误拒频率（原判据，决定是否启用 R2 修复通道）+ arena 检查消除率（新判据，若大量 arena 场景静态可证，标注通道价值独立成立）。两动机合流意味着 `from` 与 `arena(a)` / `arena(self.x)` 的语法**必须统一设计**——禁止出现"返回溯源一套语法、arena 从属另一套语法"的双轨。

> **`P-35` 后续（2026-11-24 拍板、`S2.3-1b` 落地）**：Arena 品牌系统已整体移除（next/04 第十三轮第 49–51 条）；视图场景的 `from`（本卷 §3.3 deferred 维持不变）彻底与 Arena 脱钩，启用判据仅为本卷 §3.3 第 3 层误拒频率实测。

---

## 附录 B（修订版，2026-11-07）：纳入两层视图流摘要（`FlowImpl` / `FlowContract`）后的能力对照与补救通道

> **修订背景**：原附录 B 撰于 2026-10-23～10-24（当时按旧 §3.3 多源一律保守并集评估）；2026-10-28 B3 批次落地 **§3.6 两层视图流摘要（`FlowImpl` 与 `FlowContract`）**、**§3.3a `mut` 去向视图流**及 **跨模块 `FlowImpl` 拓扑传播（[surface/02 §4.4](../surface/02_modules_and_blueprint.md)）** 后，原附录 B 中关于“多参返回必保守并集”与“跨模块调用只能看 `.jni` 保守并集”的判断已过时。本节为对齐现行 §2～§3.7 后的修订版。

### B′.1 与 Rust 显式生命周期（`'a`）的七项能力对照（基于 `FlowImpl` / `FlowContract`）

| Rust `'a` 能力 | Jenny 现行机制（§2 / §3.3 / §3.3a / §3.6 / §3.7） | 实际能力边界与损失程度 | 补救通道 |
| :--- | :--- | :--- | :--- |
| **① 直接调用（含跨模块）的“返回值 / `mut` 去向借自哪个参数”**<br/>（`fn first<'a>(x: &'a str, y: &str) -> &'a str`） | **直接调用具名函数、具体类型方法、未被覆盖的 trait 默认方法（含同包/源码可见的跨模块重导出调用）一律使用 `FlowImpl(f)`**（§3.6）：编译器从实现体自动推导出精确边集 `{ In(x) → ret }`，调用点只吸收 `Origin(x)`，`y` **完全不被冻结**（§4 反例 1 注释） | **✅ 零损失（且零生命周期标注）**：常见直接调用与跨模块源码调用已由 `FlowImpl` 静态精确覆盖 | — |
| **② 抽象分派与纯接口边界的多源选择**<br/>（经 `dyn Trait`、`fn(...)` 函数值、`T: Trait` 泛型约束调用，或无 `.jn` 实现体的外部 `.jni` 声明） | 调用点目标实现体在编译期不唯一或不可见，**回退使用签名契约 `FlowContract(sig)`**（§3.6）：凡签名中可能合法的边（`In(p) → d`、`Place(p) → ret`）全部并入，其余视图形参/借用源会被保守连带冻结 | **△ 仅在抽象/无源码边界有保守误拒**（范围较原附录 B 大幅收窄） | R0 拆行 / R1 拥有值 / R2 `from` 收窄 `FlowContract` |
| **③ 分离编译与 `.jni` 契约完整性** | 实行**两层分离**：表面 `.jni` 保持零生命周期标注；实现层 `FlowImpl` 作为模块编译产物沿包依赖图按拓扑序自底向上推导并注入调用方（§3.6、`surface/02 §4.4`），任何通过 K1-I0 的实现天然满足 $\text{FlowImpl}(f) \subseteq \text{FlowContract}(sig)$（定理 K1-T1） | **✅ 包内/源码依赖零损失**；仅预编译无源码二进制库或动态分派受限于 `FlowContract` | R2 `from` 标注（仅当需在 `.jni` / `trait` 显式收窄 `FlowContract` 时） |
| **④ 写入 `mut` 形参 / `mut self` 的跨参数视图注入**<br/>（`fn set<'a>(h: &mut Holder<'a>, s: &'a str)`） | §3.3a + §3.6 已完整建模 `t → d`（$d \in \{\text{ret}, \text{mut } p_i, \text{mut self}\}$）：`In(s) → h` 经 `FlowImpl` / `FlowContract` 自动把 `Origin(s)` 并入调用方的 `Origin(h)`，且严禁 `Place(p) → mut d`（防自引用悬垂） | **✅ 已内建支持**（原附录 B 未单列；只有多视图形参同时存在且走 `FlowContract` 时才有保守并集） | R2（若未来扩展至 `mut` 去向契约收窄） |
| **⑤ 多视图字段不同寿命的结构体（`Ctx<'a, 'b>`）** | 结构体实例的 `Origin` 为根级并集，无逐字段独立寿命参数，整体冻结到最短源 | **❌ 部分损失（保守误拒）** | R3 字段级 Origin / R4 Arena 域化 |
| **⑥ 高阶生命周期多态 HRTB（`for<'a> Fn(&'a str) -> &'a str`）** | §1.1 F5 参数层规则 + `FlowContract(fn)`（`In(p) → ret`）天然覆盖“传入局部源、返回同源切片”的回调调用；但“返回一个可反复用于不同短寿命源的含捕获闭包”受 `E0205` 限制 | **△ 常见回调用途已覆盖**；极少数高阶工厂模式写不出 | R0 / R5 运行期借用 |
| **⑦ outlives / 型变（`'a: 'b`、协变）** | 视图通过 `Origin` 集合包含关系 $\text{Origin}(e) \subseteq \text{Legal}(d)$ 判定寿命，无需型变演算；Arena 采用无品牌运行期校验胖指针 `arena T`（`next/04`，`P-35` 移除品牌） | **✅ 基本无损失** | — |

### B′.2 补救通道阶梯（对齐 `FlowImpl` / `FlowContract` 后）

静态失败仍严格区分两类：**I 类 = 客观安全但签名契约 `FlowContract` 或根级并集表达不出**（②⑤属此类）；**II 类 = 真运行期动态别名/图结构**。

| 通道 | 收益 | 代价 | 现行适用边界（2026-11 更新） |
| :--- | :--- | :--- | :--- |
| **R0 静态轨道内重构**（`fix_recipe`：拆行绑定临时值、改为直接调用以命中 `FlowImpl`） | 零运行期成本、零新语法、保持全部静态保证 | 调用点需拆行（如将 `pick(a, make_temp())` 拆为两行，或避免不必要地擦除为 `fn` / `dyn`） | 语句级临时封锁（§3.4）、被 `FlowContract` 误拒的局部调用 |
| **R1 返回拥有值**（`String` / `Vec<String>` 替代视图） | 绝对安全、跨任意抽象/线程边界、零借用耦合 | `String` 0b01 态 RC retain $O(1)$，`sub_string` 拷贝 $O(n)$ | 结果需长于源、跨线程/异步投递、MVP `split` |
| **R2 签名级 `from` 契约收窄标注**（`-> str from haystack`，deferred） | **精准收窄 `FlowContract(sig)`**：在 `trait` 方法签名、`fn(...)` 类型、`.jni` 外部接口上显式裁剪掉无关形参的 `In(p) / Place(p) → ret` 边；定义处校验 $\text{FlowImpl}(f) \subseteq \text{FlowContract}_{\text{from}}(sig)$ | 规范與检查器各增 1 条 `FlowContract` 过滤规则 | **仅 ②（`dyn` / 函数值 / 泛型约束 / 纯 `.jni` 边界的多源选择）**；普通直接调用已由 `FlowImpl` 解决，无需标注 |
| **R3 字段级 Origin 精度** | 消除 ⑤ 中同一结构体内长短视图字段互相绑架 | 编译器需把绑定 `Origin` 从 `Set<Token>` 升格为字段路径树，复杂度显著上升 | ⑤；MVP 不启用，视真实语料需求评估 |
| **R4 Arena 域化**（`BumpArena` / `arena T`，vNext `next/04`；`P-35` 移除品牌） | 将节点间不同寿命转为同域批量寿命；运行期代际号校验胖指针离开 `IsView` 家族 | 依赖 `next/04` 落地；分配策略变为整域释放 | ⑤ 的解析器 AST / IR 图等复杂互指结构 |
| **R5 运行期借用**（`rcheck` / `borrow T` / `handle(own) T` / `handle T`，vNext `next/05`） | 可表达静态不可判定的动态图与条件别名 | 运行期计数/代际校验开销、可恢复级故障风险 | **II 类专属**；严禁用来修补 I 类静态契约缺口 |

### B′.3 M4 启用 `R2`（`from` 标注）的修订版判据

1. **为什么 `R2` 的触发门槛比原附录 B 更高：**
   - 原附录 B 假设所有多参返回视图的函数都会误拒；而在 §3.6 落地后，**直接调用与同包跨模块调用已由 `FlowImpl` 自动精确求解**，不需要写任何 `from` 标注。
2. **修订后的 M4 唯一定量判据：**
   - 仅统计在 **必须走 `FlowContract` 的抽象/接口边界**（`trait` 方法、`dyn Trait`、函数值 `fn`、泛型约束调用、无实现体的外部 `.jni`）上，因 `FlowContract` 保守并集导致的真实误拒频率：
     - 若此类误拒在标准库与基准（`seed_10` / `corpus_25`）中罕见，或经 R0（拆行绑局部）即可自然消解，则 `from` 标注继续保持 **deferred**，维持表面语法零生命周期标注；
     - 仅当 `trait` 接口设计（如词法分析器/切片器 trait）因 `FlowContract` 把无关上下文参数并入返回视图而导致大面积无法实现时，才启用 `R2` 作为 `FlowContract` 的显式收窄修饰符。
3. **与 Arena 体系的明确边界（`P-35`，2026-11-24 拍板，`S2.3-1b` 更新）：**
   - **Arena 域内引用**已随 `P-35` 移除品牌系统，完全采用无品牌运行期校验胖指针（[`next/04_arena.md`](../next/04_arena.md) §4.5 L0 局部推导），不复用 `from`；
   - **栈视图 `IsView` 溯源**由 **`FlowImpl` 自动推导 + `FlowContract` 签名契约（及未来可选的 `from` 收窄）** 独立承担；两者职责正交，不混用语法。

