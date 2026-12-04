# MVP 规范 · core/02：所有权与借用（Ownership & Borrowing）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L0 安全公理层（修改必须伴随纸面推演复审 + 编译器正反例测试）
> **验证状态**：誊写自旧卷已过推演部分 + GAP 修复重写；待 M0 复审
> **旧卷出处**：`archive/v2.0/specs/01_memory_and_ownership.md` §2/§3/§6.3；`JENNY_FORMAL_SPEC_v2.0.md` §4.1/§4.2/§4.5
> **GAP 修复**：S1-PATCH-3（模式绑定所有权）、S1-PATCH-12（`String ∈ SharedValue`）、S1-PATCH-15（UniqueMove 容器遍历范式）——三处致命缺口由本卷 §4.6 统一收口
> **新裁定落地**：own 传参易主语义、死槽置 NULL 时机、for 迭代冻结公理、借用终点词法先行、调用点同形诊断承载（2026-10-21，见 MEMORY.md）
> **F 批次修订**（2026-10-22）：F1（§3.3 位置级立法 + E0214 扩展两档）、F3（消费型模式置 Moved）、F6（字面量字段 `own`）、F7（调用内进入序）、F8（死槽澄清 + 窄化锁）、F9（§2.6 物理层）；方案见 [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)
> **公理层落地**（2026-10-28，[落地批次](../../../plan/archive/k5_landing_batches_plan.md) B2）：§2.1 `async mut` 原地借用与独占范围、§2.6 形参落点表、§3.1 覆写的左值定位与静态绑定只读、§3.2 隐式守卫、§3.4 第 9 条钩子禁令、§3.5 位置的形成、§4.3 `gc` 路径窄化、§4.7 借用区间表；公理见 [core/00](./00_memory_model.md) §11，存储类别细则见 [core/05](./05_storage_classes.md)。
> **MVP 边界**：本卷只覆盖栈值 `T` 与原生独占堆 `heap T`；标【vNext】的条款随对应卷回归生效，不构成 MVP 实现义务。`gc T`/GC、Arena（`arena T`）与栈动态分配（`new stack`）、`shared(mode) T`、`heap fn`/`gc fn` 闭包、`dyn` 均为 deferred，本卷不引用、不预留语法。

---

## 1. 类型特征四分法与视图谓词（全卷判定的词汇表）

编译器对每个类型 $\tau$ 静态推导以下特征，全部可由字段递归判定，零用户标注：

| 特征 | 定义 | 典型成员 |
| :--- | :--- | :--- |
| $\text{TrivialCopy}(\tau)$ | 纯位模式，按位拷贝即语义拷贝，无析构义务（且未定义 `drop` 钩子） | 标量、`bool`、定长数组 `[N]i64`、纯标量 struct |
| $\text{UniqueMove}(\tau)$ | 含唯一所有权资源，**或定义了 `drop` 钩子**（2026-10-25，即使字段全是标量：按位复制会让钩子执行两次），移动必须显式 `own`，赋值即转移 | `heap U`、`Vec<T>`、`StringBuf`、含 `heap U` 字段的 struct |
| $\text{SharedValue}(\tau)$ | 赋值自动 `retain` 共享拷贝（零 `E0211` 报错），`own` 为零计数移动 | **`String`（S1-PATCH-12 裁定归此类）**；`gc T`、`shared(mode) T` deferred |
| $\text{NeedsDrop}(\tau)$ | $\text{UniqueMove}(\tau) \lor \text{SharedValue}(\tau) \lor$ 定义了 `pub fn drop(own self)` | 上两类的并集加自定义 drop |

三特征互斥判定优先级：$\text{NeedsDrop} \supseteq \text{UniqueMove} \cup \text{SharedValue}$；一个类型不可同时满足 $\text{UniqueMove}$ 与 $\text{SharedValue}$。

**泛型形参**（2026-10-26，收口裁定 K1；2026-11-22 `P-33` 扩充）：定义处对没有约束的 `T` 按最保守假设判定（`UniqueMove ∧ NeedsDrop`，且可能是视图），复制报 `E0211`；内建标记约束 `<T: NonView>` / `<T: Boxable>` / `<T: TrivialCopy>` / `<T: SharedValue>` / `<T: UniqueMove>` / `<T: Send>` / `<T: Sync>` 按约束放行对应操作（其中 `Boxable`/`TrivialCopy`/`SharedValue`/`Send`/`Sync` 均自动蕴含 `NonView`）。规则本体见 [next/01 §4.1](../next/01_traits_and_generics.md) “抽象形参判定层级”。

视图谓词 $\text{IsView}(\tau)$（`str`、`[]T`、栈闭包、含视图字段的 struct）的完整规则见 `core/03_views_and_origin.md`；本卷仅在状态机中引用其冻结状态。

**视图与四特征正交**（2026-10-25，[Send / Sync 补全提案](../../../plan/archive/send_sync_completion_proposal.md) Q5）：视图赋值按位复制，得到同源的新视图（`Origin` 不变，core/03 §2），不属于 $\text{TrivialCopy}$ / $\text{UniqueMove}$ / $\text{SharedValue}$；因此 `fn[copy v]` 不接受视图（`E0225_COPY_CAPTURE_NOT_COPYABLE`），捕获视图写借用捕获 `fn[v]`。

---

## 2. 参数传递三态（意图维度）

废除 `&T` / `&mut T` / `<'a>`。函数签名通过参数前缀声明**对实参的意图**；存储类型（`T` / `heap T`）与传递意图正交。

### 2.1 三态语义表

| 声明 | 意图 | 调用处语法 | 对调用方变量的影响 | 前提条件 |
| :--- | :--- | :--- | :--- | :--- |
| `x: T` / `x: heap T`（默认） | 只读借用 | `f(x)` | 无。调用后 `x` 100% 继续有效 | $\sigma(x) \in \{\texttt{Alive}, \texttt{Borrowed}, \texttt{FrozenByView}\}$ |
| `mut x: T` / `mut x: heap T` | 原地修改 | `f(mut x)`（调用处必须显式 `mut`；全语言统一调用点原则 `P-38` Q3：调用点写 `mut` ⇔ 形参声明 `ParamMode mut` 或从非独占位置隐式擦除至 `mut dyn`；已有独占视图值 `mut []T` / `mut dyn` 直接传给同类形参**不写 `mut`**，多写报 `E0106`；调用期独占预约由 `ParamMode == mut || IsExclusiveView(paramTy)` 共同触发） | 调用期间独占借用，返回后恢复；`async` 调用见下文第 4 条 | $\sigma(x) == \texttt{Alive}$（无活跃视图、无其他借用） |
| `own x: T` / `own x: heap T` | 所有权移交 | `f(own x)`。`own` 是移交动词，只作用于**具名位置（绑定、字段、元素）上的 `NeedsDrop` 值**或尚未定下的泛型 `T`（2026-11-05 R3-B）。临时右值（字面量、构造表达式、函数返回值）、`TrivialCopy`、视图（含把视图传给泛型 `own` 形参）不写 `own`，按值传递；判定按实参的存储分类，不按形参类型或语法形状。**多写的 `own`（写在 `TrivialCopy`、视图或临时值上）是空操作**（2026-11-15 用户裁定，台账 D114）：值照常复制或原地构造，具名位置仍是 $\texttt{Alive}$、之后照常可用，报警告 `W0203_REDUNDANT_OWN`（不影响 `check` 退出码）；漏写仍报 `E0211`。擦除为 `dyn` / `heap dyn` 的位置同样适用（2026-11-15 用户裁定，台账 D118；`NeedsDrop` 的值在那里 `own` 才得到语句级临时，core/03 §3.4）。`mut` 实参传给 `own` 形参、`own` 实参传给非 `own` 形参仍是 `E0211` | `x` 置 $\texttt{Moved}$，之后使用报 `E0201` | $\sigma(x) == \texttt{Alive}$ |

**求值顺序与调用内进入序**（2026-10-22 F7；2026-10-26 全量推演 C-16 改为“求值即进入”）：

1. **求值一律从左到右**：
   - 接收者表达式先于实参，实参按书写顺序（具名实参也按书写顺序）；
   - 二元运算先左后右；
   - 复合字面量：书写初始化式按书写顺序先求值，省略字段的默认值随后按声明顺序求值（S1-2 裁定，2026-10-29；§3.2 构造事务）；
   - 覆写先求值右值、再定位左值（§3.1 第 7 条）；
   - `&&` / `||` / `??` 的短路不变。
2. **求值即进入**：接收者与每个实参在**自身求值完成时**立即进入相应状态——
   - 只读借用（含只读 `self`）进入 `Borrowed`；
   - `own` 实参置 `Moved`；
   - `mut` 接收者与 `mut` 实参先进入**只读预订**：冲突规则与 `Borrowed` 相同，允许其后的实参只读访问，拒绝 `mut` / `own` / 覆写。

   实参是可能含视图的值时，其 `Origin` 的根也在求值完成时进入 `Borrowed`，不论这个值是裸视图还是名义类型，也不论带不带用户 `drop`。其后的实参在求值中命中已进入状态的同根绑定时，按对应码拒绝：`own` 命中已借用 / 已移交 → `E0201`；`mut` 命中已借用或预订 → `E0106`；只读借用命中 `MutBorrowed` → `E0106` 变体。结构体字面量、元组字面量、数组字面量的同级字段，以及枚举载荷，按同一条处理（2026-11-05 R13 补充裁定第 1 条）：前面字段求值完成时，其 `Origin` 的根进入本次预约；后面的 `own` 命中报 `E0201`，`mut` 命中报 `E0106`。
3. **入口激活**：全部实参求值完毕后，把预订升级为 `MutBorrowed`。此时同根若仍有其他活跃借用或视图，报 `E0106` / `E0202`。`async` 调用的入口激活发生在调用点（实参打包入帧时）。
4. **`async` 调用的 `mut` 实参**【vNext】（2026-10-28 落地，M-K2-02、M-H1-01；core/00 A3、A7）：原地借用——被调帧只保存调用方位置的地址，不复制入帧，任何出口都没有写回；独占区间从打包入帧起，到持有该借用的 `Fiber`（含经 `own` 移交后的新持有者）被消费或析构为止；目标位于 `async` 帧内时，帧地址恒定（core/00 A7），无需固定（出借帧固定计数随 2026-10-30 M-S1 删除）。区间内调用方对该位置的读、写、移交报 `E0106`（只读命中 `MutBorrowed` 变体）。直接写 `f(mut x).await` 不受影响。

**独占的适用范围**（2026-10-28 落地，M-AX-07；core/00 A3）：σ 的 `MutBorrowed` 独占只在静态根与全所有权路径上成立。共享路径（经 `gc`、arena、句柄）上的独占由该存储类别的见证承担（A9，[core/05](./05_storage_classes.md) 各卡第 7 行）；`arena(mut) T` 多副本交错写平凡对象是 Arena 类别的写规则（core/05 §6 第 7 行），属 core/00 §10.4 登记的已接受策略。

据此：

- `v.push(v.len())` 合法——实参在激活前已求值为 `i64`；
- `f(a, a)` 双只读合法；
- 以下均被拒：
  - `p.extend(own p)`、`f(mut a, mut a)`、`f(mut a, a)`、`v.push_str(v.as_str())`；
  - `f(p, replace(mut p))`、`p.foo(replace(mut p))`——否则左侧已求值的 pointee 指针会被右侧实参释放。

### 2.2 own 传参的易主语义（裁定落地）

`own` 传参是**根的易主**，不是"调用方先释放、被调方再获取"：

1. 不产生"先 `--` 后 `++`"的中间态——`own` 移交前后，被移交根的数量恒定（净零）；
2. 调用点之后，调用方绑定立即置 $\texttt{Moved}$；`heap T` 实参对应栈槽的置 NULL **时机 = 移交点**（不晚于其后第一个分配安全点）——`own` 移交即词法末次使用，满足「不得提前」（提前会破坏"借用调用由调用方根覆盖整个调用期"的前提）；
3. 被调方参数成为新根，在其作用域出口统一析构。

同一规则适用于 `return x` 与 `val y = own x`。

**死槽澄清三句（2026-10-22 F8/I1 修订）**：(a) 置 NULL 仅适用于 $\texttt{Moved}$ 死槽；$\texttt{Alive}$ 绑定只有出口析构一个动作，无置 NULL；(b) 置 NULL 不得早于任何 Origin 含该绑定的视图的 $\text{Live}$（`E0202` 已蕴含，写明备查）；(c) 严禁读成「`Moved` 槽留到出口才置 NULL」——vNext GC 影子帧语义下旧槽残留指针会被追踪，而新主可能已释放对象（追踪已释放指针 = 崩溃）。

### 2.2.1 `new` 接管操作数（2026-10-25 表面统一 S5；第 3 条的 `gc` / `shared` 类型头随 vNext 回归）

`new <类型头> <值>`（[next/00 §3.3](../next/00_syntax_and_control_flow.md)；MVP 只有 `new heap`）把操作数移交给新对象，但**不是普通传参**：普通只读传参对 `SharedValue` 会隐式 retain，`new` 不会。

1. `TrivialCopy` 值按位复制：`new heap i64 { 42 }`、`new heap n`（`n: i64`）；
2. 其余值一律须为**临时值**（记录字面量、类型构造、函数返回值，可原地构造）或显式 **`own`**：`new heap own p`，之后 σ(p) = Moved，漏写报现有的 `own` 缺失诊断；**不做隐式 retain**。这一条覆盖 `UniqueMove`、`SharedValue`（共享值也不能默认复制进新对象），也覆盖有自定义 `drop` 但不含唯一资源的 `NeedsDrop` 类型（按位复制会让钩子执行两次）；
3. **跨存储域移入统一显式拆盒（2026-11-27 Wave 2 排雷 §9.2 `Q11` 拍板，废止旧隐式消费式解壳）**：将 `p: heap T` 盒内内容移入其他存储域时，**不再允许隐式剥离 `heap` 写 `new <非 heap 头> own p`**（不写 `*` 时因 `heap T` 不满足 `Boxable` 报 `E0515_TRAIT_BOUND_UNSATISFIED` 并提示改写为 `own *p`）；跨壳移入一律显式写 **`new <域头> own *p`**（如 `new gc own *raw`、`new handle own *raw`、`new shared own *raw`，其中 `raw: heap AppConfig`），复用 §2.3.1 的消费式拆盒 `own *p`：先分配新对象（此时内容仍在旧壳中，按旧壳既有的根登记可达），再按位移入，最后释放旧壳（移入与释放之间不得有分配点，旧壳恰好释放一次，S1 推演第 4 项）；
4. `new heap own p` 且 `p: heap T` 报 `E0306_NEW_REDUNDANT_HEAP_BOX`（已经在堆上，无需再装盒）；
5. 结果类型按定义处静态类型解释：泛型形参 `T` 不解壳、不判重复装盒（[next/00 §1.7.1](../next/00_syntax_and_control_flow.md) 第 4 条）。

### 2.3 显式参数存储类型铁律（`E0216`）

形参声明为 `T` 还是 `heap T`，实参必须严格匹配对应存储域；**严禁将 `heap T` 隐式脱壳擦除传给 `: T` 形参**（违者报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`）。

**动机审计（2026-10-21 重写）**：本规则的原始动机是 GC 时代的"`^T` 句柄与堆指针擦除后不可区分 + 压缩搬迁导致脱壳借用悬垂"——该动机已随 GC vNext（非移动、全裸指针）消亡。规则保留的依据更换为三条独立于 GC 的理由：

1. **指针与 pointee 是两个语义对象**：`heap T` 有身份（地址）、可重指向、自带所有权事件（壳的分配/释放），pointee 没有；隐式脱壳会让 `f(p)` 在调用点看不出传的是"盒子"还是"内容"；
2. **边界规则防爆**：一旦允许隐式脱壳，就必须逐点定义它在参数/赋值/`return`/容器元素/字段访问各位置是否生效（每位置一条规则）；E0216 用一条"存储跨越永远显式"封死全部位置，仅接收者一个论证过的例外（§2.5）；
3. **`mut x: heap T`（可重指向壳）与 `mut x: T`（原地改内容）是两种不同的 API**：允许隐式脱壳会使 `f(mut p)` 在两种形参并存时产生分派歧义。

**唯一例外：方法接收者**——`p.method()` 允许在调用点自动脱壳一层，规则与论证见 §2.5；普通参数（含自由函数、闭包实参）无任何例外。对 `arena` 族胖指针（`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）：普通值/实参位置隐式脱壳同报 `E0216`（`@safe` 不可豁免，须写 `p.get()?` 或 `@safe` 下的 `*p`）；方法接收者位置优先解析胖指针内建闭集（`get`/`get_opt`/`get_mut`/`set`/`len`/`at`/`eq`/`clone`），非同名方法在 `@safe` 下允许 `p.m(...)` 与 `(*p).m(...)` 等价穿透（无 `@safe` 报 `E0329`），同名冲突报 `E0346`/`E0345` 时附 `(*p).m(...)` 提示。

### 2.3.1 显式顶层解引用 `*e`（2026-11-13 P-28 拍板，附录 C；落地 2026-11-18）

`E0216` 封死了隐式脱壳，正道是在调用点显式写前缀 `*`：`foo(*p)`（只读借出）、`bar(mut *p)`（可变借出）、`sink(own *p)` / `val x: T = own *p`（消费式拆盒）、`*p = rhs` / `*p op= rhs`（原位覆写）。`p.f` 与 `p.m()` 的后缀穿透不变（`(*p).f` 与 `p.f` 等价）。

1. **文法与结合**（next/00 §1.5 第 2 级前缀，附录 A）：`*p.f` 解析为 `*(p.f)`；`*h.get()?` 即 `*(h.get()?)`；`*mut p` 在语法层报 `E0105`（写 `mut *p`）；`*own p` 解析为 `*(own p)`，`own p` 是消费右值而不是位置，报 `E0211`（写 `own *p`）；`drop *p` 语法层报 `E0105`（提前销毁盒子写 `drop p`，提前归还卫兵锁写 `drop g`）。
2. **可解引用的操作数**：`heap T`（含窄化后的 `heap? T`）、`borrow T`、`borrow(mut) T`（含 `heap fn`）、`@safe` 下的 `arena` 族（见 next/04 §4.1），以及【vNext】非空 **`gc T`**（含窄化后的 `gc? T`；2026-11-27 Wave 2 `Q2` 正式纳入），`*e` 的类型是内层 `T`。其余一律报 `E0345`，按操作数种类给定制修复提示：未窄化 `T?`（先窄化）、`handle` / `handle(own)`（写 `*(h.get()?)` / `*(h.get_mut()?)`）、`shared(mode)`（走 `.lock`）、`heap dyn P` / `gc dyn P`（无静态大小，`*gc_dyn` 同 `heap dyn` 报 `E0345`，`Q3`；直接写 `p` / `mut p`，替换对象请重绑）、非指针类型；对 `gc fn` 写 `*f` 试图借出栈 `fn(...)` 报 **`E0215`**（禁止跨 `gc` 产出栈视图载体，`Q3`）。`raw` 随阶段 4 切片复核（P-28 §3.6）。
3. **四种用法的规则**：
   - **只读借出 `foo(*p)`**：对 `heap` / `borrow`，位置就是 `p` 的位置（`PlaceRoot(*e) = PlaceRoot(e)`，来源与冻结沿用 `p` 的）；内联临时卫兵 `*(h.get()?)` 的根是语句级临时，派生视图不得存入局部绑定或返回（`E0207`）；`T` 实现了 trait 时，`use_dyn(*g)` 按 P-25 擦除为栈 `dyn P`。**对非空 `g: gc T`（`Q2`）**：`foo(*g)` 属共享边借用，自动织入 `KA` 保活与 `KB` 读访问登记；若被调摘要从该形参流出视图则调用点报 **`E0215`**，且 `foo(*g)` 不得擦除为栈 `dyn P`（同报 `E0215`，`Q3`）。
   - **可变借出 `bar(mut *p)`**：对 `heap` / `borrow(mut)`，要求根绑定可写（`var` 局部、`mut` / `own` 形参；`val` 与默认只读形参报 `E0106`，同 §2.5 第 3 条矩阵 `mut self` 的前提），且未被存活视图冻结（`E0202`）；`borrow T` 只读卫兵报 `E0106`；同一调用里 `f(mut *p, *p)` 同根冲突报 `E0106`。**对非空 `g: gc T`（`Q1` / `Q2`）**：跨越 `gc` 共享边即具内部写权限（`val g`、默认只读形参、`@tls static` 均合法），自动织入 `KA` 保活与 `KB` 写独占登记（动态别名冲突报 `RUNTIME_BORROW_VIOLATION`；同调用静态同根 `f(mut *g, *g)` 报 `E0106`；被调摘要流出视图报 `E0215`）。
   - **消费式拆盒 `own *p`**：仅对拥有型 `heap T` 绑定（局部 `val` / `var`、`own` 形参、`some(own q)` 解出的 `q`）合法，语义同 §2.5 第 3 条的 `own self` 消费式解壳——内层 `T` 按值交给消费者，堆壳立即释放（不运行内层的析构），`p` 置 $\texttt{Moved}$；之后再用 `p` 报 `E0201`。非拥有绑定（默认只读 / `mut` 形参）与 `borrow` 卫兵（只持借用锁，不拥有表项对象）报 `E0211`；结构性子位置 `own *s.b` 报 `E0214`；内层 `T` 为 `TrivialCopy` 时 `own` 是空操作（`W0203`，按位复制，`p` 仍可用，§2.2）；`heap fn` 上 `own *p` 报 `E0211`。**对 `g: gc T`（`Q2`）**：`own *g`（含 `for own x in own *g`）与模式载荷标 `own` 一律报 **`E0208_MOVE_OUT_OF_SHARED_GC`**（共享宿主不可拆盒移出）。可空盒的拆盒写法是 `if p_opt is some(own q) { sink(own *q) }`。
   - **原位覆写 `*p = rhs`、`*p op= rhs`**：左值可以是 `*p`、`*p.next`、`*arr[i]`、`(*p).f`、`*h.get_mut()?`，以及【vNext】非空 `*g`（`g: gc T`，`Q2`）；严格按 §3.1 第 7 条先写后析构——先求值 `rhs`，再把旧内层按位移入 `__old` 并把新值写进**同一个盒槽 / 表项槽 / 托管对象槽**（壳、表项与托管对象的地址不变），释放写侧临时卫兵，最后析构旧值；`rhs` 或 `get_mut()?` 提前退出时旧值仍在原槽、析构恰好一次。对 `heap` / `borrow(mut)` 写权限与冻结判定同 `mut *p`；对 `gc T` 不要求 `var g`（`Q1`），走 `KB` 写检查点并保持对象地址、`rc` 与弱表项不变（无写屏障，`Q2`）。`heap dyn P` / `gc dyn P` 上写 `*d = …` 报 `E0345`。
4. **一般右值位置**（`val b: T = *e`、`return *e`、字段初值）：不引入局部借用引用——`TrivialCopy` 按位复制，`SharedValue` retain，`UniqueMove` 对 `heap` / `borrow` 报 `E0211`（提示 `own *p` 或直接传 `take(*p)`），**对 `gc T` 报 `E0208`**（`Q2`，不可从共享托管对象按值移出 `UniqueMove`）。借用绑定仍只由 `match` / `if is` / `guard is`、`for`、`h.get()?`、`p.get()?`（直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)`、方法接收者 `p.get()?.m(...)`）与 `val g = p.get_mut()?`（`P-35` Q12 / Q14，2026-11-24 拍板，`S2.3-1d` 落地）等 §4.1–§4.3 的受控入口产生，`match *p { … }`、`if *p is Pat`、`for x in *p` 照该入口处理；其中 `match *g` / `if *g is Pat`（`g: gc T`）产生受 `KA + KB` 保护的借用绑定，载荷标 `own` 报 `E0208`（`Q2`）。
5. **被测位置（台账 `D100`、附录 C `R2`；2026-11-26 台账 `D242` Q1 / Q4a / Q4b 补全）**：匹配存储 / 引用壳内的结构或变体模式须显式解壳或先取借用，且**顶层与嵌套位置（`some(...)`、变体载荷、结构体字段模式内，Q4a）同等适用**：
   - **`heap T`**：内层 `T` 与模式头同型但不写 `*`（`if p is Node { .. }`、`if opt is some(Node { .. })`）属隐式脱壳，报 **`E0216`**（提示写 `*p`，语料 `E0216-N45`）；内层类型与模式头异型（如 `heap Other` 配 `Node { .. }`，Q4b，对齐 `D97`）报 **`E0345`**（`E0345-N341`）；
   - **`arena` 族**：直接以结构 / 变体或非空字面量模式解构报 **`E0216`**（提示先经 `p.get()?` / `p.get_opt()` 取值，next/04 §4.1）；
   - **`borrow T` / `borrow(mut) T`**：不写 `*` 直接匹配内层模式（含嵌套在 `some(...)` / 变体载荷内）报 **`E0345`**（提示写 `*g`，语料 `E0345-N340`）；
   - **`handle(own) T` / `handle T`（含 vNext `gc` / `shared` / `raw` 壳，Q1）**：不自动脱壳，直接匹配结构 / 变体模式报 **`E0345`**（句柄提示先经 `h.get()?` / `h.get_mut()?` 取 guard 再写 `*g` 匹配，语料 `E0345-N338`、`E0345-N339`；[next/05 §2.3](../next/05_handle_and_runtime_borrow.md)）；
   - 匹配外层壳自身的写法不写 `*`：可空解包 `p_opt is some(q)` / `null`（被测类型是 `T?`）与 `dyn` 向下转型 `d is Impl(v)`（next/01 §2.3）。
6. **`heap fn`（附录 C `R3`）**：`call_it(*p)` 向 `f: fn(...) -> R` 只读借出栈闭包视图（`Origin = PlaceRoot(p)`，受 `E0205` 保护）；`mut *p` 报 `E0106`，`own *p` 报 `E0211`，把 `*p` 绑定存储（`val f = *p`）报 `E0205`。
7. **丢弃型 `*e`（附录 C `R1`）**：表达式语句（含没有期望类型的块尾，如语句位 `if c { *p1 } else { *p2 }`）里写出的 `*e` 没有任何效果，多半是上一行的乘法被自动分号截断或漏写了 `= rhs`，报警告 `W0305_UNUSED_VALUE`（`@safe` 不消警）；取值位置的 `*e` 不是丢弃型。
8. **指针 `==` 总则**（next/01 §1.2）：存储 / 引用构造器类型的 `==` 只比较指针，比较内容写 `*a == *b`：`heap T` 的 `==` / `<` 报 `E0216`，guard `borrow T` / `borrow(mut) T` 报 `E0339`（台账 `D168`），主柄 `handle(own) T` 报 `E0339`（与弱柄判等写 `a.weak() == b.weak()`），弱柄 `handle T` 与 `arena` 族维持 C15 规范化身份比较；【vNext】`gc T`（及 `gc? T`、`gc dyn`、`gc fn`）按底层托管指针身份满足 `Eq + Hash`（禁 `Ord`；与 `T` 混写报 `E0345` 提示 `*a == *b`），`gc(weak) T` 按 C15 规范化满足 `Eq`（禁 `Hash`/`Ord`，2026-11-27 Wave 2 `Q4`）。

### 2.4 默认非空与空位优化

- 不带 `?` 的 `T`、`heap T` 编译期强制非空（严禁赋 `null`）；
- `heap? T` 以全零地址 `0x0` 表示 `null`（`sizeof(heap? T) == 8B`，零额外开销），访问前必须经 `guard p != null else {...}` / `if p != null` / `p?.field ?? def` 窄化；
- `T?`（值类型可空）的空位策略见 `core/01_types.md`。

### 2.5 方法接收者：意图标注与存储适配（`E0216` 唯一例外）

1. **接收者只标意图、不标存储域**：方法只声明在值类型 `T` 上（`impl T`），接收者仅写 `self` / `mut self` / `own self`；MVP 禁止 `impl heap T`（为指针本身声明方法），杜绝 `p.foo()` 的分派歧义。旧卷的 `own *self` / `own ^self` 接收者存储语法废止，理由见第 4 条。
2. **调用点自动脱壳一层**：`v.m()`（`v: T`）与 `p.m()`（`p: heap T`）调用同一方法。此例外不触发 §2.3 的三条禁令理由：脱壳位置唯一（接收者），不引发逐位置边界规则；禁止 `impl heap T` 使方法分派零歧义；`own self` 的语义被调用点存储唯一决定（第 4 条），无"盒子还是内容"歧义。
3. **三态 × 存储语义矩阵**（2026-11-27 Wave 2 `Q1` / `Q6` 补齐 `gc T` 列）：

| 接收者 | 实参：栈值 `v: T` | 实参：`p: heap T` | 实参：`g: gc T`【vNext】 |
| :--- | :--- | :--- | :--- |
| `self` | 只读借用栈值 | 只读借用 pointee（传 8B 指针）；调用期 $\sigma(p) = \texttt{Borrowed}$ | 优先匹配内建闭集 `{ weak, clone, eq, hash }`（`g.clone()` 仅 `retain` 返回 `gc T`，同名冲突报 `E0345`/`E0346` 附 `(*g).m(...)` 提示，`Q6`）；未命中则自动脱壳一层只读借用内层 `T`，自动织入 `KA + KB`（读登记）；摘要流出视图报 `E0215` |
| `mut self` | 原地改栈槽（要求 `var` + $\texttt{Alive}$） | 原地改 pointee（**同样要求可变绑定**：`var` 局部、`mut` 或 `own` 形参；默认只读形参与 `val` 上调用报 `E0106`，`heap dyn P` 同判；与同一绑定上写字段同口径，2026-11-13 `P-28` `Q2` 裁定，台账 D99）；调用期 $\sigma(p) = \texttt{MutBorrowed}$；方法体内 `self = ...` 重写 pointee 内容，**壳不可重指向**（需重指向时改用 `mut x: heap T` 形参的自由函数） | **跨越 `gc` 共享边即具内部写权限（`Q1`）**：`val g`、默认只读形参、`@tls static` 均可调 `mut self`（`var` / `mut` 只约束重指向 `g = other`）；自动织入 `KA + KB`（写独占登记），动态别名冲突触发 `RUNTIME_BORROW_VIOLATION`；方法体内 `self = ...` 原位覆写对象槽、不重指向 `g` |
| `own self` | 按值移入，`v` 置 $\texttt{Moved}$ | **消费式解壳**：pointee 按值移入方法体，堆壳随即释放（`jn_free_box`），`p` 置 $\texttt{Moved}$ | **静态禁止，统一报 `E0211_IMPLICIT_MOVE_FORBIDDEN`**（对齐 `gc dyn` 与 `borrow` guard，`Q6`；托管对象由多方共享，不得经接收者消费移出） |

4. **消费式解壳的唯一性论证**（为何不需要 `own heap self`）：`heap T` 堆壳无其他所有者，pointee 被消费后壳必然且只能释放——语义被调用点存储唯一决定，存储标注不携带任何信息，故不设接收者存储语法。
5. **析构闭环同源**：`drop p`（`p: heap T`）即 `own self` 的消费式解壳（析构 pointee + 释放堆壳）；`heap T` 变量在词法作用域出口的自动析构亦为此同一动作（§3.2 的 LIFO 织入对 `heap T` 即"先内后外 + 释放堆块"）。
6. **冻结交互**：宿主处于 $\texttt{FrozenByView}$ 时仅可调用 `self` 方法；`mut self` / `own self` 报 `E0202`。
7. **句柄不参与自动脱壳，guard 透明投射成员**【vNext】（P-20 附录 F，`P20-R4`，2026-11-11 拍板）：
   - 第 2 条的“调用点自动脱壳一层”只对 `heap T`（及本节已列的栈值）成立；**`handle(own) T` 与 `handle T` 不脱壳**，对句柄值直接写 `T` 的字段或方法（`h.id`、`h.m()`）报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**，修复建议提示先调 `h.get()?` / `h.get_mut()?` 取 guard；句柄自身的内建方法（`weak`、`get`、`get_mut`、`is_borrowed`、`take` 等，[next/10](../next/10_builtins_registry.md)）不受此限；
   - **`borrow T`** 透明投射 `T` 的字段读取与 `self` 方法调用（调 `mut self` 方法报可变性错误）；**`borrow(mut) T`** 在绑定自身具 `mut` 或 `own` 权限（[next/05 §4.1](../next/05_handle_and_runtime_borrow.md)）时透明支持字段读写及 `self` / `mut self` 方法调用；
   - 经两种 guard 调用 **`own self` 消费方法一律报 `E0211`**：guard 只持表项借用锁，不得把表内对象移出，这与第 3 条矩阵中 `heap T` 的“消费式解壳”不同（`heap T` 的堆壳有唯一所有者，句柄表项的对象仍归主柄）。

### 2.6 物理层传参约定（2026-10-22 F9 落地）

- `mut x: T`（栈值）：传调用方位置的地址；
- `own x: T`：按值移交（被调方析构）；`own x: heap T`：移交 8B 指针（被调方释放壳）；返回拥有值同规则；
- 默认借用不产生所有者：`UniqueMove` 与「内部地址须在调用期保持有效」的类型传地址；`x: heap T` 传 8B 指针；`TrivialCopy` 可进寄存器；`x: String` 按 16B 值传入（零计数位模式副本，字符由调用方实参保活；2026-10-30 M-S1 前因 SSO 传地址）；
- 不加传参关键字；要副本须显式拷贝/retain。

**形参落点表**（2026-10-28 落地，M-K1-04；单一出处，core/03 §3.3、next/02 §1.3 与 `Fiber` 借用实参的判定引用本表）：形参落点决定被调方从形参非视图部分派生的视图借的是哪块存储（core/03 的 `Place(p)`）。

| 落点 | 形参 | `Place(p)` 指向 |
| :--- | :--- | :--- |
| **调用方位置** | 同步函数：默认只读的 `UniqueMove` 值与须保持地址的类型、`String`（物理按 16B 值传入，逻辑落点不变：视图的字节在调用方实参保活的块上，2026-10-30 M-S1）、`heap T`、`mut` 形参、泛型默认只读形参；`async fn`【vNext】：默认只读、按指针传入者（`heap T` 等）与全部 `mut` 形参（原地借用，§2.1 第 4 条） | 调用方的实参位置 |
| **被调方副本** | 默认只读、按值复制的 `TrivialCopy`（`i64`、`[N]u8`、平凡结构体、`arena T`） | 被调方的副本，出口即失效 |
| **异步帧**【vNext】 | `async fn` 中按值搬入帧的默认只读形参：`String`、> 16B 值（位模式副本，调用方仍是所有者） | 被调帧内的存储，帧随完成释放 |
| **被调方所有** | `own` 形参 | 被调方拥有，出口析构 |

只有落点为“调用方位置”的 `Place(p)` 能流出函数（core/03 §3.3）。

---

## 3. 所有权状态自动机

对任意满足 $\text{NeedsDrop}(\tau)$ 的局部绑定 $x$，编译器在 CFG 每个程序点维护：

$$\sigma(x) \in \{\texttt{Alive},\; \texttt{Borrowed}(k),\; \texttt{MutBorrowed}(k),\; \texttt{FrozenByView}(s),\; \texttt{Moved}\}$$

其中 $k$ 为借用者标识（参数、绑定或闭包），$s$ 为视图变量（见 03 卷）。

**不可达代码不进状态机（2026-11-12 `S2.1c` T6，决策 `R5b`）：** 块内[终止语句](../next/00_syntax_and_control_flow.md)（`return`、`raise`、`break`、`continue`、返回 `never` 的调用）之后的同层语句是静态不可达代码，$\sigma$ 的转移与借用状态机不遍历它们——其中的移动、借用、`own` 不产生 `E0201` / `E0202` / `E0211` 等所有权与借用诊断。名字解析与类型检查照常（见 next/00 §2.2）。

### 3.1 状态转移规则

1. **初始化**：`val x = ...` / `var x = ...` $\Rightarrow \sigma(x) := \texttt{Alive}$；
2. **只读借用传参 `f(x)`**：调用期间 $\texttt{Borrowed}(f.x)$，返回后恢复原状态；
3. **可变借用传参 `f(mut x)`**：要求 $\texttt{Alive}$；调用期间 $\texttt{MutBorrowed}(f.x)$，返回后恢复 $\texttt{Alive}$；`async` 调用的区间见 §2.1 第 4 条；
4. **所有权消费**（`f(own x)` / `val y = own x` / `return x` / **字面量字段初始化 `Pair { a: own p }`**——2026-10-22 F6 修订）：要求 $\texttt{Alive}$ 且绑定拥有其值，之后 $\sigma(x) := \texttt{Moved}$，本作用域出口不再析构。**非拥有绑定**（默认只读形参、`mut` 形参、借用绑定、静态绑定 `static` / `@tls static`）出现在不写 `own` 的消费位置（`return x`、字段初始化 `Pair { a: x }`）时，按特征分流（2026-10-26 全量推演 C-19；2026-11-26 `D245` Q5 补齐静态）：
   - `TrivialCopy` 按位复制；
   - `SharedValue` retain 复制；
   - 视图按位复制，按 core/03 §3.3 检查返回溯源；
   - `UniqueMove` 报 `E0211` 绑定变体，fix_recipe 提示改 `own` 形参或显式 `clone()`。

   对非拥有绑定**显式写** `own x`，一律报 `E0211` 绑定变体；
5. **独占/共享分流（`E0211_IMPLICIT_MOVE_FORBIDDEN`）**：
   - $\text{UniqueMove}(\tau)$：写 `val y = x`（无 `own`）静态拒绝；
   - $\text{SharedValue}(\tau)$：写 `val y = x` 自动织入 `retain` 拷贝，$\sigma(x)$ 保持 $\texttt{Alive}$；
6. **分支汇合（$\phi$-Join）**：若 then 分支末 $\sigma(x) == \texttt{Moved}$ 而 else 分支末为 $\texttt{Alive}$，编译器在 else 块末尾静态补齐 `drop(own x)`，汇合后统一为 $\texttt{Moved}$（零运行期开销）；循环回边上消费循环外变量且未在回边前重赋 $\texttt{Alive}$ 的，报 `E0201_USE_AFTER_OWN`；
7. **覆写三步自赋值安全协议**：对 `var x`（$\text{NeedsDrop}$）执行 `x = rhs`，**及字段/下标左值 `p.a = rhs` / `v[i] = rhs`（2026-10-22 F1 扩展，先决条件见 §3.3）、前缀解引用左值 `*p = rhs` / `*p.next = rhs` / `(*p).f = rhs` / `*h.get_mut()? = rhs`（P-28，§2.3.1：写进同一个盒槽 / 表项槽，壳与表项地址不变）**（2026-10-26 全量推演 C-01 改写：先写入、后析构旧值）：
   - ① 先求值 `val __tmp = rhs`（若 `rhs` 通过 `own x` 消费了左值，此时 $\sigma(x)$ 已为 $\texttt{Moved}$）；右值中借用产生的临时守卫随各子表达式结束；
   - ①′ **定位左值**（2026-10-28 落地，M-K6-01）：求值左值的根、内建 guard 调用、下标与最终地址（§3.5），不含写入；此后到写入完成不运行用户代码、不分配。左值经共享路径时【vNext】，在此获取并检查写侧见证（A9；O 取左值路径最后一条共享边进入的对象），所以右值中对同一对象的读借用已经结束，不会与写检查自冲突；定位或检查失败时只展开 `__tmp` 与已获取的左值临时，不写目标；
   - ② 若 $\sigma(x) == \texttt{Alive}$，把旧值按位移入第二个临时 `__old`，再把 `__tmp` 写入位置；否则直接写入。两次按位移动之间不运行用户代码。之后置 $\texttt{Alive}$；
   - ③ 释放定位左值时产生的写侧临时守卫；若有 `__old`，析构它（`drop(own __old)`）。
   同时保证 `s = s.sub_string(...)`（右值借用左值）零 UAF 与 `s = f(own s)` 零二次释放；`p.a = p.b` 按先算右值安全，`p.a = p.a` 由 `E0211` 拦截。旧值的析构钩子运行时，被覆写的位置已持有完整的新值（§3.2 完整性公理）；钩子中发生故障，只展开 `__old` 这一个临时值。局部变量的覆写外界不可达，实现可以原地析构、不做按位移动（按“如同”规则）。
   **自定义类型复合赋值 `lv op= rhs` 的单位置受控求值与先写后析构协议**（2026-10-31 `S1.4c-2` / `P-15`）：对定义了二元 `@operator("op")`（`op` $\in \{+, -, *, /, \%\}$）的自定义类型 `T`，仅当该算符接收者为默认只读借用 `self` 且返回类型为 `T` 时允许使用 `lv op= rhs`（若接收者声明为 `own self`，在调用点写 `lv op= rhs` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**，须显式写 `lv = (own lv) op rhs`）。作为相对于普通赋值“先右后左”的受控例外，`lv op= rhs` 按三步执行：（1）校验左值根可变（否则报 `E0106`），按从左到右求值 `lv` 的根与下标子表达式**恰好一次**，并对左值建立只读借用 `*p`；（2）求值 `rhs`（允许 `rhs` 只读访问同一对象，如 `v += v`）并调用 `val __new: T = (*p).<op_method>(rhs)`，随后立即结束第 1 步的只读借用（若中途错误或故障退出，`*p` 完好未动）；（3）检查位置 `p` 无其他活跃视图或借用绑定冻结（否则报 `E0202`；共享路径在此获取写侧见证，因读借用已结束无自冲突），**先将 `*p` 旧值按位移入隐藏临时 `__old`、把 `__new` 写入 `*p`（两次按位移动间不运行用户代码、无分配安全点），最后释放写侧临时守卫并析构 `drop(own __old)`**，100% 守恒 §3.2 完整性公理。
8. **视图冻结进出（`FrozenByView`）**：视图创建时其 $\text{Origin}$ 源进入 $\texttt{FrozenByView}$（触发条件与 $\text{Live}$ 计算见 03 卷 §3.2），视图的 $\text{Live}$ 结束时恢复 $\texttt{Alive}$（多视图共源时，全部视图的 $\text{Live}$ 均结束后方恢复）；冻结期允许的转移见 §2.1 前提列（默认借用放行，`mut`/`own`/重赋值拒绝）。
9. **静态绑定只读非拥有**（2026-10-28 落地，M-CD-05；core/05 §9 第 2、7 行；2026-11-26 台账 `D245` Q5 补全）：`static` 与 `@tls static` **统一按只读非拥有绑定处理**，无论经本地名、成员导入还是模块限定（跨包或同包兄弟模块）访问均同判：
   - 整体赋值、字段赋值、调用 `mut self` 方法或作 `mut` 实参 / `mut` 捕获，报 **`E0106`**（变体 `E0106_STATIC_BINDING_MUT_BORROW`；语料 `E0106-N51`～`N59`，只读访问正例见 `E0106-P14`～`P16`）；**`gc` 共享边边界（2026-11-27 Wave 2 `Q1`）**：该 `E0106` 仅拦静态绑定自身（如重赋 `G = ...`）及其全所有权子路径（如 `G.plain_field = ...`），一旦路径穿过 `@tls static G: gc T` 的 `gc` 共享边，对托管对象内部字段赋值、`mut self`、`*G = rhs` 与 `mut *G` 均按 §2.5 / §3.5 的 `gc` 规则放行并由运行期 `KB` 把关；
   - 显式 `own`、`drop`、调用 `own self` 方法、按值移出、`UniqueMove` 静态整体 `return`、以及闭包 `own` 捕获，报 **`E0211`**（语料 `E0211-N64`～`N76`）；
   - 闭包 `copy` 捕获 `UniqueMove` 静态报 **`E0225`**（语料 `E0225-N3`～`N5`，`TrivialCopy` / `SharedValue` 静态正例见 `E0225-P2`）；
   - 可变全局状态只经内部可变的 `shared(mode) T`、`gc` 对象或 `FiberLocal` / `ThreadLocal` 槽表达。

### 3.2 两阶段级联析构（LIFO RAII）

- 词法块退出 `}`、`return`、`?` 分支处，对作用域内所有 $\sigma(x) == \texttt{Alive}$ 的 $\text{NeedsDrop}$ 变量按**声明逆序**织入析构；
- 类型可定义 `pub fn drop(own self) -> void` 定制清理；编译器合成析构分两阶段：（1）执行用户 `drop` 体（**仅允许在 `drop` 体内** `own self.f` 移交字段）；（2）末尾对仍处于 $\texttt{Alive}$ 的 $\text{NeedsDrop}$ 字段按声明逆序自动追加析构；
- **句柄成员**【vNext】（P-20）：`handle(own) T` 是 `UniqueMove ∧ NeedsDrop`，作为字段、元组组件、容器元素或局部绑定出现时，按声明逆序随宿主析构；其析构动作是表项失效（`gen++`）并回收对象——无存活 guard 时同步完成合成析构，否则延迟到最后一个 guard 归还（[next/05 §2.2](../next/05_handle_and_runtime_borrow.md)，P-20 §3.2）；值为 `null` 的 `handle(own)? T` 析构为空操作。弱柄 `handle T`（`TrivialCopy ∧ ¬NeedsDrop`）不参与；
- 在 `drop` 之外的任何位置对结构性活位置（字段/元组组件/`[N]T` 元素）执行 `own x.field` 拆解，报 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**（2026-10-22 落锤：规则从「仅自定义 drop 类型」扩展为全类型，**一码两档文案**——宿主含自定义 `drop` 用原义文案，否则用「禁止留下类型层面不可表示的空洞」文案；判据与豁免见 §3.3）；
- **隐式守卫**【vNext】（2026-10-28 落地，M-K3-01；core/00 A9、A10）：编译器在共享路径（`gc`、arena）借用点生成的不可命名守卫局部（`UniqueMove ∧ NeedsDrop`，不可 `own`、复制、捕获或逃逸），按本节 LIFO 在每个运行析构的出口恰好释放一次；`async fn` 中跨挂起点时是帧字段。声明方式见 core/00 §6 第 4 条“存储类别即声明”，获取、释放与消除细则见 next/03 §8.6、next/04 §4.2。
- 显式 `drop x` 语句提前销毁（2026-10-25 S4 起取代方法调用形态）：执行后 $\sigma(x) := \texttt{Moved}$，作用域出口自动跳过；完整规则见 §3.4。
- **析构深度（已接受边界，2026-10-26 全量推演 C-57）**：合成析构对字段递归。用户自定义的长 `heap` 链（如 `struct Node { next: heap? Node }`）析构深度等于链长，可能触发致命级 `STACK_OVERFLOW`。错误 `parent` 链（core/04 §2.4）与 `gc` 析构队列（next/03 §4.2）已规定迭代；长序列请用 `Vec`、`SlotBuf` 或 arena 表达。
- **完整性公理（L0，2026-10-26 全量推演 C-01 / C-21）**：任何用户代码运行时，每个可达的位置要么持有完整存活的值，要么已经腾空（`Moved`、`null` 或在外置活性边界之外）；正在析构或正在构造的值不得经任何可达位置被观察到。由此导出三条义务：
  1. **覆写**：先写入新值、后析构旧值（§3.1 第 7 条）；
  2. **白盒容器**：析构元素（`clear`、截断、覆写元素、丢弃弹出值）之前，先收缩活性边界或清除占用位，让元素脱离容器，再析构（§3.3 第 3 类）；
  3. **构造事务**：一切 `new <类型头> <构造式>`（`new heap` / `gc` / `handle` / `arena(mut a)` / `shared(mode)`）与一切复合字面量（结构体、枚举变体、元组、定长数组），先把各初始化式求值到临时——书写初始化式按书写顺序先求值、省略字段的默认值随后按声明顺序求值（S1-2 裁定，`new arena(a)` 先求值 `a`），全部成功后才分配壳或表项，再把临时按位移入。分配与移入之间既不运行用户代码，也不出现分配安全点；分配失败是致命级 `OUT_OF_MEMORY`。初始化式中途故障时，只按 LIFO 展开已求值的临时，不存在半初始化的壳。初始化式都不会故障、也不运行用户代码时，实现可以先分配、再就地构造。

### 3.3 位置（place）级所有权规则（2026-10-22 F1 立法）

**判据**：禁止的不是「从活对象移出」，而是「**移出后在类型层面留下不可表示的空洞**」。按活性界定方式，位置分三类：

1. **结构性活位置**（struct 字段、元组组件即内建 `Tuple` 字段 `pN`、`[N]T` 元素）：活性无条件跟随宿主，无哨兵可划，空洞不可表示 → **禁止单独 `own`**，违者报 `E0214`（宿主独占时；`own` 的操作数路径经过 `gc` 引用等共享宿主时改报 `E0208`，2026-10-25 所有权细则提案 D2）（两档文案见 §3.2）。豁免：(a) 宿主正在死亡——`drop` 体内 `own self.f`；(b) 宿主整体 $\texttt{Moved}$ 后的载荷/元素 drain（`for own`、消费型模式按 §4.3）。**本禁令只约束 `UniqueMove` 位置**——`SharedValue` 字段读取是 retain 拷贝，无移出问题（为 vNext `gc T` 衔接预留）。
2. **空位可表示位置**（`heap? T` 字段/元素、`Option`）：`null` 即合法空洞，`.take()` / 写 `null` 合法。
3. **外置活性边界位置**（`Vec` 的 `[0,len)`）：槽位活性由外置哨兵 `len` 界定（`[0,len)` 活 / `[len,cap)` 死区），`pop` 等收缩边界的操作合法腾空；白盒实现运行元素析构之前必须先收缩边界（§3.2 完整性公理第 2 条）——**这不是 `Vec` 的语法豁免，而是分层**：`Vec` 属语言内建（`builtin`，`next/10`）白盒底座，内部用表面层之下的原语（`std.mem` 裸槽位读写 + `mask [Unsafe]` 证明义务）实现，检查器对白盒层不做表面所有权逐行验证（其正确性由契约 + 推演保证）。用户层同等能力通道 = `SlotBuf<T>`（surface/03 §3）：表面层无「从活位置移出」的语法通道，但可用白盒槽位自建内联栈/freelist/对象池。

覆写三步在字段/下标左值上的安全性由本禁令保证：被写位置在写入前总是 $\texttt{Alive}$，§3.1.7 三步永不面对空洞。

### 3.4 `drop x` 语句与析构钩子（2026-10-25 表面统一 S5；第 7 条 `E0222` 编译器待补，台账 `D131`）

> 拍板：用户 2026-10-24（“三条都按你的建议来”）与 2026-10-25（异步析构完全禁止）。来源 [drop 提案](../../../plan/archive/drop_statement_proposal.md) v3.1；S1 推演第 1、2 项（[报告](../../../tests/archive/2026-10-25_surface_unification_l0_dry_run.md)）。

1. **定义**：`drop x` 等于在此处**提前执行 `x` 的作用域出口动作**；之后 σ(x) = Moved，出口不再重复。φ-Join（一支 `drop`、另一支不 `drop`）按 §3.1 第 6 条在另一支末尾补出口动作；循环内 `drop` 循环外绑定按回边规则报 `E0201`；`drop` 后可重新初始化 `var` 绑定（覆写三步第 ② 步对 Moved 跳过）。释放后发生什么由类型决定：

| 类型 | `drop x` 的效果 |
| :--- | :--- |
| 栈值（`NeedsDrop`）、`Vec`、`SlotBuf` | 完整合成析构：先执行用户 `drop` 钩子体，再按声明逆序析构剩余 `NeedsDrop` 字段 / 元素（本节上文两阶段） |
| `heap T` | 同上，并释放堆壳（§2.5 第 5 条） |
| `String` | 按两态：RC 堆串计数减 1、归零释放；字面量态为空操作（[core/01 §3.2](./01_types.md)） |
| `gc T`（vNext） | 放掉这个强引用（`rc--`）；归零即立即析构，否则对象仍被其他引用持有；不可达的环由后备追踪回收（[next/03](../next/03_gc_and_managed_heap.md) §2.2、§4，2026-10-26） |
| `shared(mode) T`（vNext） | `strong_rc--`；归零析构 `T`，`strong_rc` 与 `weak_rc` 皆归零才释放整块（[next/02 §6](../next/02_concurrency_and_fiber.md)） |
| `shared(mode, weak) T`（vNext） | `weak_rc--`（它持有计数；`gc(weak) T` 靠侧表代际号、不计数，`drop` 报 `E0221`） |
| `handle(own) T`（vNext，主柄） | 合法：表项 `gen++`；无存活 guard 时同步完成合成析构并回收对象，有存活 guard 时延迟到最后一个 guard 归还（`Deferred`，轻微级诊断，P-20 §3.2）；`handle(own)? T` 为 `null` 时空操作；主柄位置锁存活期间 `drop` 该路径报 `E0202`（本卷 §4.3） |
| `handle T`（vNext，弱柄） | 无销毁权，报 `E0221`（提示销毁对应的主柄 `drop owner`） |
| guard `borrow T` / `borrow(mut) T`（vNext） | 提前解锁 |
| `BumpArena`（vNext） | 整域销毁（[next/04 §2](../next/04_arena.md)） |

2. **文法与操作数**：`DropStmt = "drop" PostfixExpr`；`drop` 是上下文关键字，只在语句开头、后随标识符或 `self` 时生效。操作数只能是**局部绑定名或 `self`**；字段、元组组件、数组元素是结构性活位置，单独释放报 `E0214`（钩子体内的 `self.f` 例外，见第 5 条）；要提前释放字段，整体释放宿主或改用 `T?` 字段配合 `.take()`。函数调用形态 `drop(x)` 报 `E0111`（名字解析命中用户自定义的 `drop` 函数时按普通调用）。
3. **所有权前提**：只能 `drop` 自己拥有且处于 `Alive` 的绑定。默认只读形参、`mut` 形参、静态绑定（`static` / `@tls static`，无论本地、成员导入或模块限定，2026-11-26 台账 `D245` Q5，语料 `E0211-N65`）不拥有值，报 `E0211`；冻结中的宿主报 `E0202`；已 Moved 报 `E0201`；处于 `rcheck` 围栏借出状态的对象按 [next/05](../next/05_handle_and_runtime_borrow.md) 规则——词法可判的冲突编译报错，动态别名冲突为可恢复级故障 `RUNTIME_BORROW_VIOLATION`（core/04 §7）。
4. **析构钩子不可直接调用**：用户定义的 `fn drop(own self) -> void` 仅作为钩子，由编译器在作用域出口与 `drop x` 处调用；直接写 `x.drop()` 报 `E0220_DIRECT_DROP_HOOK_CALL`（直接调用只执行钩子体，剩余字段不析构且绕过 σ 迁移）。fix_recipe 只在 `drop x` 前提满足时建议“改写 `drop x`”。**什么算钩子（2026-11-05 R5-A；2026-11-15 用户裁定码与范围，台账 D115）**：只有固有 `impl` 上的 `fn drop(own self) -> void` 算钩子，`pub` 不强制，返回类型可省略。其余名为 `drop` 的**成员**一律报 `E0228_DROP_HOOK_ILLEGAL`：固有 `impl` 里形状不对（只读 / `mut self`、带额外参数、返回非 `void` 或带错误通道、没有 `self`、钩子自己带类型形参 `fn drop<U>(own self)`——宿主 `impl<T> Box<T>` 的类型形参不算；2026-11-16 台账 `D121` ②）、`trait` 里的 `drop`（声明与带默认体）、`impl Trait for X` 里的 `drop`。自由函数 `drop` 不是成员，按第 2 条是普通调用，不报。认定只有一处定义（检查器与后端共用），后端不再按名字认；结构体与枚举的钩子由后端同一处装配，枚举固有 `impl` 上的钩子在作用域出口和 `drop e` 处同样执行（台账 `D121` ①，2026-11-16）；`async fn drop(own self)` 仍按钩子认定，违反的是第 7 条（`E0222`）。
5. **钩子体内的 `self`**（S1 推演 S-4、S-8、S-14）：
   - `self` 不得**整体消费或整体覆写**：`drop self`、`own self` 实参、`val y = own self`、调用 `own self` 方法、`self = rhs`，一律报 `E0219_DROP_HOOK_CONSUMES_SELF`——这些写法都会对正在析构的 `self` 再执行一次合成析构，即再次调用钩子；`self` / `mut self` 方法照常可调；
   - 字段释放：可以 `own self.f` 移出再 `drop`，也可以直接 `drop self.f`，二者等价（§3.3 豁免 (a)），第 2 阶段跳过该字段；
   - **移出字段后不得整体使用 `self`**：一旦 `own self.f` / `drop self.f`，此后 `self` 只能按其余字段逐个访问；整体借用（`self` / `mut self` 方法、`f(self)`、`f(mut self)`）报 `E0201` 的部分移出变体——被调方若整体覆写 `self`，会析构已移出字段的残留位，与移出后的新主各释放一次；
   - 未移出字段时，经 `mut self` 被调方**间接**整体覆写 `self` 静态不可见、不报错，行为有界：内层再次运行钩子并析构旧值字段，回到外层后析构新值字段（新值的钩子不运行），每个字段恰好析构一次；无条件覆写则递归至调用栈溢出（致命级故障 `STACK_OVERFLOW`，core/04 §7）。与 Rust 在 `Drop::drop` 内 `*self = …` 同类。
6. **无可释放内容的值**（`E0221` 只在书写处的静态类型是具体的 `TrivialCopy` 或视图时报；泛型代码中对类型形参的 `drop x` 一律表示“经类型字典 `drop_fn` 析构”，平凡类型的 `drop_fn` 为 null 即空操作，实例化处不报——next/01 §4.1 K1，2026-10-26 全量推演 C-20）：对 `TrivialCopy` 值或视图写 `drop` 没有效果，基本都是误以为能释放背后的对象，报 `E0221_DROP_NOTHING_TO_RELEASE` 并指向正确写法：弱柄 `handle T` → 弱柄无所有权，销毁对应的主柄 `drop owner`（`handle(own) T` 的 `drop` 合法，不报 `E0221`；原 `invalidate` 方法 已随 P-20 删除）；`arena T` → 释放拥有它的 `BumpArena`；切片 / 视图 → 不拥有内存（`new stack` 数组在帧出口自动回拨）；`raw T` → 在 `mask [Unsafe]` 内调用 C 侧 free；`gc(weak) T` → 弱引用不持有对象；标量与纯标量 struct → 平凡值无需释放。
7. **同步析构公理（L0）**：所有析构动作同步完成，不含挂起点——作用域出口、`drop x`、取消步进中的 LIFO 析构都不会在 `}` 或 `drop` 处挂起。析构钩子不得为 `async`，钩子体内不得出现 `.await`，违者报 `E0222_ASYNC_DROP_FORBIDDEN`。某类资源的清理确需等待（汇合子任务、刷写远端）时，必须暴露为显式可 `.await` 的 API，由调用方在写出的挂起点完成（如 [next/02 §4](../next/02_concurrency_and_fiber.md) `fiber.scope`）。理由：异步析构会在作用域结束处制造看不见的挂起点，使以 `.await` 为锚点的静态检查（`E0705` 及跨挂起点的借用与视图检查）漏检，并迫使“含异步析构”属性传染所有容器与字段。
8. **取出类方法不属释放**：`opt.take()`、`buf.take(idx)`、`v.pop()` 把值取出交给调用方，取出的值随后按其绑定的作用域规则释放。
9. **钩子与析构序**（2026-10-28 落地，M-K1-11；2026-11-05 用户裁定 R1-D 取代 P-24 §10 第 12 项的可达性四条；core/00 A6、A12）：

   - **定义处**：满足 `IsView` 的类型不得定义用户 `drop` 钩子，报 `E0226_DROP_HOOK_ON_VIEW_TYPE`。`struct V { s: []i64 }`、`impl<T> W<[]T>` 写 `drop` 都算。`impl<T> W<T>` 本身合法（第 10 条），之后实例化成 `W<[]i64>` 不再因实例化报 `E0226`。满足 `MayContainStrongGc` 或 `TreeOnly` 的类型同样不得定义钩子（`E0213`，next/03 §11）。
   - **语句临时值**：类型结构里含用户 `drop`、并且 `Origin` 非空的临时值，在表达式求值出口登记，到语句结束才析构，不按语法形态分叉。同一调用内按 §2 第 2 条报 `E0201` / `E0106`；跨调用、但仍在同一条语句里，才报 `E0202`。`if` 条件里的这种临时值活到整个 `if` 语句结束。`while` 条件里的这种临时值在每一轮条件求值后析构，循环体里修改来源不算冲突；条件本身之内的冲突照常报。写入形参时，`Origin` 指向后声明的形参，并且不是从视图转手来的，报 `E0203`，和局部绑定按声明序比较是同一条规则。
   - **同根写入**：只有类型能证明所写值不含视图才放行；类型算不出也拒绝。写入位置的根与所写值 `Origin` 里的根是同一个绑定时，报 `E0202`。经局部中转、`Vec` 元素或嵌套字段写入同样拒绝，不因源字段写在前面而放过。经视图字段转手的值不算命中这个根：令牌路径的某个前缀是视图时，来源是那份视图，不是宿主里的另一块存储。
10. **钩子的 `impl` 位置限制**（2026-11-04 `P-24` / `S2.1b-3`）：`pub fn drop(own self)` 只能写在非泛型类型的 `impl` 上，或目标的每个实参都是 `impl` 形参且互不相同的 `impl` 上，不要求顺序（`impl<T> W<T>`、`impl<X, Y> Pr<Y, X>`；2026-11-04 P-24 §10 第 10 项）；部分/全部特化目标（`impl W<i32>`、`impl<T> W<Vec<T>>`）与非线性目标（`impl<T> Pr<T, T>`）上写 `drop` 报 **`E0517_DROP_ON_SPECIALIZED_IMPL`**。理由与判定见 [next/01 §1.5 IT-7](../next/01_traits_and_generics.md)：`NeedsDrop` 与泛型体析构须能从定义判定，否则析构次数依赖实例。

### 3.5 位置的形成（2026-10-28 落地，M-K6-01）

**位置**是编译器对一块存储的归一化描述：根、边序列（所有权边 / 视图边 / 共享边，core/00 §10.1）、活性类别、读写与目标存储。能否出现在等号左边只是表层限制，位置的语义以本节为准。

| 形态 | 根与边 | 可写条件 | 活性类别 |
| :--- | :--- | :--- | :--- |
| 局部绑定 `x` / `self` | 词法根 | 绑定可写且有相应权限 | 绑定自身 |
| 字段 `p.f`、元组 `p.pN` | 延长所有权边，或沿用视图 / 共享边分类 | `p` 可写；视图路径默认只读 | 结构性活位置（§3.3） |
| 定长下标 `a[i]` | 所有权边 | `a` 可写，下标检查通过（A8） | 结构性活位置 |
| 容器下标 `v[i]` | 白盒缓冲所有权边 | `v` 可写，下标检查通过 | 外置活性边界（§3.3） |
| `heap` 解引用（`*p`；`p.f` / `p.m()` 自动穿透同一位置） | 所有权边 | `p` 是可写根（`var` 局部、`mut` / `own` 形参，与 `mut self` 同；`val` 与只读形参报 `E0106`）；写 `*p` 是原位覆写，不是重指向壳 | pointee 位置 |
| `gc` 共享边解引用（`*g`；`g.f` / `g.m()` / `g[i]` 自动穿透一层）【vNext】（`Q1`/`Q2`/`Q6`） | 共享边（归 A9，经 `gc` 边进入托管对象） | 跨越 `gc` 边即具内部写权限（不要求 `var g` / `mut g`，`var`/`mut` 仅约束重指向指针槽位）；读写均织入 `KA + KB`（写走 `KB` 写检查点，动态别名冲突报 `RUNTIME_BORROW_VIOLATION`）；`own *g` 与字段单独 `own` 报 `E0208` | 托管对象位置 |
| `borrow T` guard 解引用（`*g`）【vNext】 | guard 之后仍为所有权路径 | 不可写（`E0106`）；`own *g` 报 `E0211`（guard 不拥有表项对象） | guard 覆盖的位置 |
| `borrow(mut)` guard 解引用（`*g`）【vNext】 | guard 之后仍为所有权路径 | guard 绑定为 `var`、`mut` 或 `own` | guard 覆盖的位置 |
| 拥有型临时 `f().f`、`T{...}.f` | `Temp_stmt` 根 + 所有权边 | 只对当前语句内的临时写入 | 临时位置 |
| 内建位置调用 `a.get_mut()?`【vNext】 | guard 临时根，其后可接字段 / 下标 | 仅内建白名单（句柄与 `arena(mut)`），成功才形成可写位置或 `mut self` 接收者 | guard 覆盖的位置 |
| 内建可写切片借用 `v.as_mut_slice()` / `a.as_mut_slice()`（`P-37` Q1=1A） | 穿透至接收者根 + 切片索引边 | 接收者为可写 `Vec<T>` / `[N]T`（需 `mut self`，只读宿主报 `E0106`）；直传 `mut v.as_mut_slice()` 按宿主位置参与调用内 `mut×mut` 与 `read×mut` 排他检查（冲突报 `E0106`）；`as_slice()` 仍为普通视图方法，不作 `mut` 实参位置穿透 | 宿主元素视图 |

**不允许**：任意用户函数、`dyn` / `fn` 调用或普通方法返回可写位置；经只读视图、`borrow T`、只读 `arena T` 或只读绑定（未穿过 `gc` 共享边的全所有权路径）形成可写位置；把 `drop` 的操作数规则外推为一般位置规则（`drop` 仍只收局部绑定或 `self`）。`own`、部分移出与容器 drain 仍受 §3.3 约束。内建位置调用作左值前缀的文法随 next/00 `LValue` 落地（M-K8-02）。

**内建位置调用的白名单与类型规则（2026-11-14 `S2.2-2`；2026-11-26 `G-39` 扩展 `arena(mut)` 与 `mut self` 接收者；2026-12-04 `P-38` Q13 更新 `arena(mut) []T.get_mut()`）**：白名单 = 接收者是 `handle(own) T` / `handle T` 或 `arena(mut) T` / `arena(mut) []T`（切片带单元素下标作左值前缀时，或经 `get_mut()?` 得到一等 `mut []T` 后直接作为 `mut []T` 实参/方法接收者）、方法是内建 `get_mut`；`?` 按 `expr?` 的通道规则（错误类型须被当前函数 / 闭包的错误通道接收，`E0345`）；结果位置是 guard 覆盖的 `T`（或切片单元素 `T`），字段与下标继续往下走，既可作赋值左值前缀（`h.get_mut()?.f = v`、`p.get_mut()?.f = v`），也可作调用作用域可写 `mut self` 方法接收者（`p.get_mut()?.m(...)`、`p.get_mut()?.f.m(...)`、`s.get_mut()?[i].m(...)`、`h.get_mut()?.m(...)`、`h.get_mut()?.f.m(...)`，调用期持运行期借用锁并在出口释放——静态锁定边界对齐 next/04 §4.2、next/05 §3.5 第 6 条与 core/02 §4.3 第 1 条：Arena 侧同函数词法可判的 `own` / `drop` 销毁所属 `BumpArena` 仍报 `E0202`，句柄临时 guard 不加静态主柄位置锁、冲突走运行期 `Deferred`，`mut` 实参交出不静态拦截；不得直接作 `mut` 实参 `f(mut p.get_mut()?)`，报 `E0106`；整段可写切片 `s.get_mut()?` 产出**一等 `mut []T`**，可直接传入 `mut []T` 形参如 `sort(s.get_mut()?)`，原整段 `E0325` 禁令已随 `P-38` Q13 退役）。接收者按 `get_mut` 的默认只读接收者形式求值（next/05 §2.3），所以不要求接收者所在的绑定可变，右值照常按赋值消费。经 `get()` 的只读借用不形成可写位置或 `mut self` 接收者（`E0106`）；经只读 `arena T` / `arena []T` 调 `get_mut()` 报 `E0324`；可空主柄未窄化调用报 `E0339`（与普通方法调用同判）；句柄没有的方法名 `E0339`。句柄上不返回 guard 的内建方法（`weak`、`is_borrowed`），以及既不是句柄、也不是 Arena 的接收者，作位置调用前缀（`.name()?`，如 `h.weak()?.f = v`、`h.is_borrowed()?.f = v`、`s.get_mut()?.f = v`、`s.foo()?.f = v`）统一报 **`E0348_TYPE_NOT_PROVABLE`**（`G-50`，2026-12-02 拍板；不带 `?` 的 `h.weak().f = v` / `s.foo().f = v` 在文法层不构成 `LValue` / `PlaceCall`，按 [next/00](../next/00_syntax_and_control_flow.md) 附录 A 报 `E0105`）。

---

## 4. §4.6 借用绑定演算（Borrow Binding Calculus）—— 新增核心章节

> 本节统一收口旧规范三处致命缺口：模式绑定所有权未定义（S1-GAP-3）、`String` 误归类导致的拷贝歧义（S1-GAP-12）、`UniqueMove` 元素容器无合法遍历范式（S1-GAP-15）。原则：**隐式可以，规则必须写全**——不引入任何用户侧新语法，但绑定的状态语义在此完整定义。

### 4.1 定义

**模式载荷按特征四分流**（2026-10-26 全量推演 C-17，与 core/01 §2 下标三分流一致；2026-11-23 `P-29` 附录 E 第 10 项明确补齐 `val` 解构，关闭 `G-33`）：`val` 解构、`match` / `if is` / `guard is` / `while is` 中不带 `own` 的载荷绑定，以及 `for` 元素绑定，按载荷类型分为四类：

| 载荷类型 | 绑定 | 宿主 | Origin |
| :--- | :--- | :--- | :--- |
| `UniqueMove` | **借用绑定**（下文） | 锁定 | 经 $b$ 追溯到宿主 |
| `TrivialCopy` | 按位复制的独立值 | 不锁 | — |
| `SharedValue` | retain 出的独立值 | 不锁 | 从 $b$ 取出的视图 $\text{Origin} = \{b\}$，不追溯宿主 |
| 视图（`IsView`） | 按位复制只读视图；若 `IsExclusiveView`（如 `mut []T` / `mut dyn` 元组解构）则为**独占重借**（保留写权，撤销原 S4a 只读化，`P-38` Q12） | 只读视图不锁；`IsExclusiveView` 按双轨借链锁源（`loan:host@seq#gen`） | $\text{Origin}(b) = \text{Origin}(\text{host})$（core/03 §1.2、§3.2） |

core/04 §6 的 `if err is IoError.TimedOut(t) { …; raise err }` 因此合法：`t` 是复制绑定，不锁 `err`。

宿主经过 `gc` 路径时（vNext），借用绑定的存活区间同时在该 `gc` 对象上登记访问（[next/03 §8.6](../next/03_gc_and_managed_heap.md)，2026-10-26）：别名的按名冻结不完备，由运行期访问独占补足。

**借用绑定**是从一个已存活宿主中投影出的局部绑定 $b$（受控入口包括 §4.3 的 `match`/`if is`/`guard is`/`for`、句柄 `h.get()?`/`h.get_mut()?`，以及 Arena 的 `val r = p.get()?`、`val g = p.get_mut()?`、调用期临时借用 `foo(p.get()?)` 与 `p.get()?.m(...)`；`P-35` Q12 / Q14，2026-11-24 拍板，`S2.3-1d` 落地）：

- 类型不变：$\text{Type}(b) = \text{Type}(\text{被绑定部分})$，**不引入新类型**；
- 状态标记：$\sigma(b) := \texttt{Borrowed}(\text{host})$，其中 host 为宿主变量（或宿主内的路径）；
- 宿主联动：$b$ 存活期间，宿主被锁定，$\sigma(\text{host}) \in \{\texttt{FrozenByView}, \texttt{Borrowed}\}$ 族，禁止对宿主 `own` / `mut` / 重新赋值。

### 4.2 三禁忌

借用绑定 $b$ 在其存活区间内：

1. **禁 `own`**：`f(own b)` 报 `E0211` 的绑定变体（绑定不持有所有权，无可移交之物）；
2. **禁 `mut`**：`f(mut b)` 报 `E0106` 的绑定变体（只读投影，宿主未被 `mut` 授权）；
3. **禁逃逸**：`b` 不得存入容器、不得赋给比宿主更长寿的绑定、不得 `return`（视图层面的逃逸规则见 03 卷 `E0203`/`E0207`）。

若需要拥有副本，用户显式写出：`val owned = b.clone()`（`SharedValue` 类型也可 `val owned = b`，自动 retain——因为结果是独立新值，不再是借用绑定）。

### 4.3 四个产生点（统一规则，逐一落实）

| 产生点 | 绑定形态 | 宿主锁定范围 |
| :--- | :--- | :--- |
| `val` 解构（结构体 / 元组） | `val (v, n) = t`、`val H { v, n } = h`：不带 `own` 按 §4.1 四分流，`UniqueMove` 载荷为借用绑定 | 绑定存活期间锁定宿主（与局部视图同寿） |
| `match` 解构 | `match x { E.A(val v) -> ... }`：`v` 为负载的借用绑定 | 整个 `match` 表达式求值期间锁定 `x` |
| `if x is P` / `guard x is P else` / `while x is P` | `if x is E.A(v) { ... }`：`v` 借用绑定 | 对应分支体 / 延续体 / 循环体期间锁定 `x` |
| `for` 元素 | `for item in c { ... }`、`for (a, b) in c { ... }`：元素 / 各分量为借用绑定 | 整个循环期间锁定容器 `c`（见 4.4 冻结公理） |
| `dyn` 向下转型（deferred） | `if d is Concrete(v)`：`v` 借用绑定 | 规则相同，随 `dyn` 回归直接适用 |

**主柄位置锁与可空主柄**【vNext】（P-20 §3.1、附录 F `P20-R3`、`P20-R5`；规则全文见 [next/05 §2.3](../next/05_handle_and_runtime_borrow.md)）：

1. **主柄位置锁**（机制同上文窄化锁的路径规则）：经主柄取 guard 并绑定（`val g: borrow T = <路径>.get()?`）后，`g` 持有该路径的锁直到 `g` 死亡；路径限局部绑定、形参及其字段路径，不经动态下标、不经解引用，判定范围是同一函数。锁存活期间对该路径或其持有前缀做 `drop`、`own` 移交、覆写，报 `E0202`。动态下标与容器方法、`mut` 传递、没有绑定的 guard 不加锁，走运行期 `Deferred`（P-20 §3.2）。局部主柄（含窄化后的局部 `handle(own)? T`）派生的 guard（含同块 `o.weak().get()?` 链式可判情形）经词法块尾表达式或 `return` 逃出主柄所在作用域的，同样报 `E0202`；形参、容器元素、结构体字段或 `heap` 间接持有的主柄仍走运行期。
2. **可空主柄 `handle(own)? T`**（与 `heap? T` 同构，`P20-R3`）：不支持 `?.` 方法调用，对 `o` 直接调 `.weak()` / `.get()` / `.get_mut()` / `.is_borrowed()` 报类型错误；经 `if o != null` / `guard o != null else` 窄化为 `handle(own) T` 后可调用这些方法，**窄化区内适用上文窄化锁：对 `o` 的 `own` / `mut` / 重赋值报 `E0202`**。槽位腾空复用泛型内建 `T?.take(mut self) -> T?`（原地留 `null`，返回 `handle(own)? T`）；剥离可空层得到 `handle(own) T` 走 [core/01 §6](./01_types.md) 第 4 条与上节消费型 `own` 模式三通道：`if o is some(own h)` / `match o { some(own h) -> ... }`（字段写 `if s.slot.take() is some(own h)`）、`o ?? fallback`、`o?`。`null` 在作用域出口析构、`drop o`、覆写旧值与 `.take()` 留下的空槽上均为空操作。
3. **弱柄判空不是窄化**（`P20-R10`）：`w != null` / `w == null`（`w: handle T`）只是普通布尔判等，不改变静态类型，也不加窄化锁。

共同推论：借用绑定 $b$ 可作为视图源——对 $b$ 取切片（如 `b.as_str()`）产生的视图，其 $\text{Origin}$ 经 $b$ 追溯到宿主，纳入 03 卷冻结规则。

**~~元素内容冻结（`elemFrozen`）~~（2026-12-04 `P-38` 退役）**：原面向单一 `[]T` 的隐藏标志 `!ef`（`elemFrozen`）已随显式 `[]T`（恒只读共享）与 `mut []T`（独占可变）分离整体废止——只读切片不可写元素，独占切片 `mut []T` 在创建与派生时统一按 [core/03 §3.2](./03_views_and_origin.md) 的**存储 `Origin` + 借链令牌 `loan:x@seq#gen` 双轨模型**锁定宿主与父独占绑定，从 `m[i]`、`c[i]` 或 `for x in m` 派生的只读借用绑定/视图自然携带 `loan:m@seq#gen`（或宿主根冻结），在其活跃期内双向禁止经 `m` 或宿主写入元素或并发重借（报 `E0202`），彻底关闭 `D335`/`D337`/`D367` 与 `D369`。仅读取 `TrivialCopy` 标量值拷贝（如 `val before = v[0]`）不建立借用或视图。

**窄化锁（2026-10-22 F8 修订）**：`if p != null` / `guard p != null else` / `p?.` 在窄化区域（then 分支体 / guard 延续 / `?.` 链内）**锁住被窄化位置**——窄化期内对 `p` 的 `own` / `mut` / 重赋值报 `E0202`，机制与路径宿主锁同一条。被窄化位置的路径经过 `gc` 共享边时【vNext】（2026-10-28 落地，M-K3-06；core/00 A9），窄化区间是借用区间：按名锁对别名不完备，由隐式守卫（KA / KB）覆盖，或按 core/05 §12.2 静态消除。

**`own` 标记的消费型模式绑定**：`val` 解构（结构体与元组，2026-11-23 `P-29` 附录 E 第 10 项，关闭 `G-33` / `D165` / `D167` / `D276`）、`match` / `if is` / `guard is` / `while is` 的载荷绑定可写 `own` 标记（如 `val (own v, n) = t`、`val H { own v, n } = h`、`if msg is Message.Data(own buf)`），使绑定成为消费绑定（获得完整所有权，不受三禁忌约束）；合法前提是该位置的值本身可消费（如本地拥有的值、`own` 形参、`catch` 持有的错误值的 `parent`、`for own` 的消费容器），否则（如只读形参、`mut` 形参、借用绑定、本地 / 成员导入 / 模块限定 `static` 与 `@tls static`）报 `E0211` 的绑定变体（结构体 / 元组字段路径报 `E0214`）。**消费型 `own` 模式使被匹配值整体置 $\texttt{Moved}$**（2026-10-22 F3 修订）：之后再读取宿主字段或再次解构宿主报 `E0201`；`heap? T` 是唯一能「置 `null` 留下合法空槽」的特例（空位优化）；无空位类型（`String?` 宽带标签、含 `SharedValue` 载荷的 enum、结构体与元组）宿主必须整体 $\texttt{Moved}$，未移出的其余 `NeedsDrop` 分量同步析构，出口只析构新根。**同模式 `UniqueMove` 兄弟分量规则（2026-11-26 决策 `Q1` 拍板选 B，四类绑定点 `val` / `match` / `if is` / `guard is` / `while is` 统一适用）**：同一条解构模式中只要存在任一 `own` 绑定，宿主即整体置 $\texttt{Moved}$，此时该模式内其余未写 `own` 的 `UniqueMove` 兄弟分量不得再作为借用绑定引用已移走的宿主，统一报 **`E0201`**（须一并写 `own` 移出，或用 `_` 丢弃）；`TrivialCopy`、`SharedValue` 与视图兄弟分量按 §4.1 产出独立值或视图，不在此限。

**守卫与 `&&` 链里的 `own` 绑定（2026-11-17 用户裁定，台账 `D156` / `D158`）**：`own` 绑定的移出发生在“该臂被选中”之后，不在模式命中之时。① `match` 臂守卫（`P(own v) if 守卫 -> …`）求值期间，该臂的 `own` 绑定按**只读借用**可见：守卫里对它写 `own v` 报 `E0211`，写 `mut v`（含 `mut` 方法、整体覆写）报 `E0106`，与不带 `own` 的借用绑定同判；守卫为真、选中该臂之后才移出，被匹配值这时才整体置 $\texttt{Moved}$；守卫为假时值不动，后续各臂照常匹配。② `if` / `while` / `guard` 条件里的 `&&` 链 `x is P(own v) && 右侧` 同理：右侧只能按只读借用使用 `v`（同报 `E0211` / `E0106`），整个条件为真才移出；条件为假时值不动，其后的 `if x is P(own w)` 照常合法。

**`own` 绑定的位置（2026-11-17 用户裁定，台账 `D159`）**：`own` 绑定只能写在**有作用域的位置**：`match` 臂的模式；`if` / `while` / `guard` 语句条件的顶层，或这些条件里的 `&&` 链（括号只分组，不改变位置）。判据是“从 `is` 到条件顶层只能经过 `&&`”。`is` 写在 `||` 的操作数里（任一侧，含 `(x is P(own v) && c) || f` 这种嵌套）、`!` 下面、值位置（`val b = x is P(own v)`、`return`、调用实参）、`match` 臂守卫里（守卫里 `is` 的绑定在臂体里不可见），绑定没有作用域，`own` 只会消费被测值，报 `E0211`，文案指出“这里的绑定没有作用域，`own` 只会消费被测值”。不带 `own` 的借用绑定不受此限。

### 4.4 for 迭代冻结公理（裁定落地，取代旧 E0215 特判脱糖）

`for item in c` 循环期间，容器 `c` **结构只读**：

- 禁止 `c.push(...)` / `c.remove(...)` / `c.clear()` 等结构修改（报 `E0202` 的迭代变体）；
- 允许通过 `item` 只读访问元素；允许修改与 `c` 无关的任何变量；
- 需要"迭代中修改"的合法范式（诊断 fix_recipe 应引导至）：索引循环 `for i in 0..c.len()`、先收集后修改（collect-then-modify）、双缓冲。

### 4.5 消费式遍历（S1-PATCH-15）

对 `UniqueMove` 元素容器，提供两条合法范式：

```jenny fragment
// 范式 A：借用遍历（默认）—— 只读访问，容器存活
for node in vec_of_boxes {
    inspect(node)          // node: heap Node 的借用绑定，禁 own/mut/逃逸
}

// 范式 B：消费式遍历 —— 容器与元素一并移交，循环内可 own 元素
for own node in own vec_of_boxes {
    sink(own node)         // 合法：node 是消费绑定，非借用绑定
}
// 循环后 vec_of_boxes 为 Moved
```

**两处 `own` 同时出现或同时省略**（2026-10-25，[所有权细则提案](../../../plan/archive/ownership_details_proposal.md) D1）：`for own x in c`（从借用的容器取走元素，调用方之后析构 `c` 即二次释放）与 `for x in own c`（消费容器却借用元素）都报 `E0211`（绑定变体），fix_recipe 给出“两处都写 `own`”与“两处都不写”两种改法；消费式遍历仅限单绑定 `for own x in own c`（`c` 经至多一层 `heap` 解壳后为 `Vec<T>` 或 `[N]T`，P-23 §2.3 第 4 条）；双绑定（`for i, x in c.enumerate()`）任何绑定都不可以带 `own`，下标与元素位均按借用解构。

`for own x in own c` 要求 $\sigma(c) == \texttt{Alive}$，循环后 $c$ 置 $\texttt{Moved}$；元素按槽位顺序逐一移交，提前 `break`/`return` 时剩余元素随容器残骸按 RAII 规则析构。

### 4.6 闭包捕获中的借用（栈闭包 `fn[...]`）

- **零隐式捕获（`E0212`）**：闭包体引用的外层变量必须 100% 显式列在 `fn[...]` 捕获清单中；无清单的 `fn(...)` 强制零捕获；
- **捕获即借用绑定**：`fn[v]` 中 `v` 为只读借用绑定（三禁忌适用）；`fn[mut w]` 为可变借用，要求 $\sigma(w) == \texttt{Alive}$ 且闭包存活期间 `w` 锁定；`fn[copy k]`（含 `fn[copy x = expr]`）要求 $\text{TrivialCopy}(k) \lor \text{SharedValue}(k)$（S1-PATCH-12；不满足——含视图与 `UniqueMove` 静态——报 `E0225`，语料 `E0225-N3`～`N5`、`E0225-P2`），结果是对 `k` 的独立拷贝，**不构成借用绑定**；只读借用捕获的初始化器是右值时（`fn[k = make_config()]`），闭包借用的是语句级临时对象，core/03 §3.4 直接适用：闭包活过本语句即报 `E0207`，改写为 `fn[copy k = …]` 或先绑定（2026-10-25 D6）；
- **`own` 捕获与带初值形态**（2026-11-26 台账 `D245` Q5 / `D277`）：`fn[own x]` 与带初值的 `fn[own x = 位置]` 的初值均按 §3.1 第 4 条的 `own` 显式移交处理——拥有型局部移交后置 `Moved`（再用报 `E0201`），只读形参、借用绑定与静态等非拥有绑定作初值报 `E0211`（语料 `E0211-N74`～`N76`），临时值初值合法；
- **静态绑定与闭包捕获**（2026-11-26 台账 `D245` Q5）：`static` / `@tls static` 属模块或域级只读非拥有绑定，闭包体内直接只读访问静态不构成外层局部隐式捕获（不触发 `E0212`，`E0225-P2`）；若显式列入捕获清单（本地、成员导入、模块限定均同判），`fn[mut ...]` 报 `E0106`、`fn[own ...]` 报 `E0211`、`fn[copy ...]` 作用于 `UniqueMove` 静态报 `E0225`；
- **栈闭包禁逃逸（`E0205`）**：含借用捕获的闭包是栈绑定视图，不得 `return`、不得存入容器（详细规则见 03 卷）；
- **嵌套接力**：内层闭包需要外层变量时，中间层必须在自己的 `[...]` 中显式接力；权限单调不增。

### 4.7 借用区间表（2026-10-28 落地，M-S05、M-K6-01；单一出处）

借用的起止以本表为准；各卷只引用，不另写起止。“结束时动作”即该区间在出口上的义务（core/00 A10、A13）。

| 区间 | 开始 | 结束 | 结束时动作 |
| :--- | :--- | :--- | :--- |
| 调用只读借用 | 实参求值完成（§2.1 第 2 条） | 被调方任一出口 | σ 恢复 |
| `mut` 预订 | 实参位置形成 | 入口激活，或入口前失败 | 升级为独占，或撤销 |
| 同步 `mut` 独占 | 入口激活 | 被调方正常 / 错误 / 故障出口 | σ 恢复 |
| 异步 `mut` 独占【vNext】 | 实参打包入帧 | 持有该借用的 `Fiber` 被消费或析构完成（§2.1 第 4 条） | σ 恢复 |
| 绑定存活 | 绑定点 | 词法出口、`drop`、`own` 移交 | σ 恢复；arena 读者计数释放、guard 解锁【vNext】 |
| 视图 Live | 定义点 | 词法基线（core/03 §3.2） | 源解冻 |
| 循环 / 窄化区域 | 进入 | 离开 | σ 恢复 |
| 临界区【vNext】 | 闭包进入 | 闭包任一出口 | 解锁 |
| 挂起点【vNext】 | `.await` | 恢复 | 区间分段：跨越者须满足 `E0706` / `Send`（`E0712` 随 2026-10-30 M-S1 退役） |
| 闭包存活、汇合点 | 构造 / `spawn_local` | 闭包析构 / `fiber.scope` 汇合 | 捕获源解冻 |
| 左值写侧临时守卫【vNext】 | 内建位置原语成功 | 写入完成或当前提前出口（§3.1 第 7 条） | 释放 |
| `Temp_stmt` | 临时产生 | 当前语句出口（脱糖后的完整外层语句，含右值、左值定位、写入与旧值析构），或更早的显式消费 | 析构临时 |

**出口与汇合**：`return`、`?`、`raise`、`break`、`continue`、块出口逆序清理该点仍存活的临时、隐式守卫与局部；φ-Join 要求每个区间在所有到达边上均已结束或沿存活边显式延续；循环回边先结束本轮的临时与守卫；`.await` 只把允许跨挂起的区间迁为帧字段；取消与故障复用同一展开表；冷 `Fiber` 中尚未执行的函数体不含临时与隐式守卫，调用方为其实参建立的守卫随 `Fiber` 的区间结束。

---

## 5. 规范性正反例语料（M0 复审与 M1 门禁的验收基准）

每条规则的正反例在 M1 落地为编译器测试，此处给出最小锚点：

```jenny fragment
// ✅ 正例：借用绑定只读使用
match pkt {
    Packet.Data(val payload) -> { print(payload.len()) }
}

// ❌ 反例 1：own 借用绑定（E0211 绑定变体）
match pkt {
    Packet.Data(val payload) -> { sink(own payload) }   // 拒：payload 是借用绑定
}

// ❌ 反例 2：迭代期结构修改（E0202 迭代变体）
for item in v {
    v.push(own e)                                       // 拒：冻结公理
}

// ✅ 正例：消费式遍历
for own node in own nodes { sink(own node) }

// ❌ 反例 3：use-after-own（E0201，诊断必须同时指出调用点与签名出处）
consume(own a)
print(a)                                                // 拒：a 已于上一行 own 移走

// ✅ 正例：接收者自动脱壳与消费式解壳（§2.5）
var p = new heap Node { value: 1 }
print(p.len())                                          // self 方法：借 pointee
p.relabel("x")                                          // mut self 方法：原地改 pointee
drop p                                                // own self：析构 pointee + 释放堆壳

// ❌ 反例 4：普通参数隐式脱壳（E0216，接收者以外的位置无例外）
fn take_val(n: Node) -> void { ... }
take_val(p)                                             // 拒：heap Node 不能隐式脱壳传给 : Node

// ❌ 反例 5：为指针类型声明方法（MVP 禁止 impl heap T）
impl heap Node { fn foo(self) -> void { ... } }             // 拒：方法只挂在值类型上

// ── 2026-10-22 F 批次锚点 ──

// ❌ 反例 6：结构性活位置单独移出（E0214 扩展义，F1）
val pa: heap Node = own pair.a                                       // 拒：留下类型层面不可表示的空洞

// ✅ 正例：空位可表示位置取走（F1 第二类）
val n: heap? Node = slot.ptr.take()                                   // slot.ptr: heap? Node，null 即合法空洞

// ✅ 正例：字段覆写三步（F1 配套）
p.a = make_node()                                         // 先算右值 → 析构旧 a → 写入

// ❌ 反例 7：构造右值隐式移交（E0211，F6）
val bad = Pair { a: p }                                   // 拒：UniqueMove 字段必须显式 own
// ✅ 正例：
val good = Pair { a: own p }                              // 此后 p 置 Moved

// ❌ 反例 8：同根进入序（F7）
p.extend(own p)                                           // 拒：接收者先借用，own 实参命中同根（E0201）
f(mut a, mut a)                                           // 拒：第二位置命中 MutBorrowed（E0106）

// ❌ 反例 9：消费解包后读宿主（E0201，F3）
val q: String = s_opt ?? ""                                       // s_opt: String? 无空位 → 宿主整体 Moved
use(s_opt)                                                // 拒

// ✅ 正例：heap? T 空位特例（F3）
val n2: heap Node = p_opt ?? make_node()                             // p_opt: heap? Node → 置 null 留合法空槽，p_opt 仍 Alive（值为 null）

// ❌ 反例 10：窄化期内改写被窄化位置（E0202，F8 窄化锁）
if p_opt != null {
    p_opt = null                                          // 拒：窄化锁
}

// ❌ 反例 11：下标取出独占元素后 own（E0211 绑定变体，F2）
val n: heap Node = v[0]                                   // v: Vec<heap Node> → n 是借用绑定（宿主 = v）
sink(own n)                                               // 拒：借用绑定禁 own

// ✅ 正例：下标借用只读使用（F2）
val n2: heap Node = v[0]
inspect(n2)                                               // 合法：只读，绑定死亡后容器解锁

// ✅ 正例：SharedValue 元素下标 retain（F2）
val s: String = vs.get(i)                                         // vs: Vec<String> → retain 拷贝，独立新值

// ✅ 正例：drop 体内拆字段（F1 豁免 a）
impl Pair {
    pub fn drop(own self) -> void {
        release(own self.a)                               // 合法：宿主正在死亡
    }
}

// ❌ 反例 12：内联数组元素单独移出（E0214，F1）
val x0: heap Node = own arr[0]                                       // arr: [4]heap Node —— 拒：结构性活位置

// ✅ 正例：元组消费型解构（F1 / §4.3：带 own 整体解构无空洞，不带 own 按 §4.1 借用）
val (own fa, own fb) = pair_val                           // 组件各成新根，宿主整体 Moved

// ✅ 正例：Vec 外置边界腾空（F1 第三类）
v.push(own n1)
val m: heap? Node = v.pop()                                           // 合法：pop 收缩 len 边界，腾空槽位入死区

// ❌ 反例 13：用户 struct 内手写数组腾空（E0214，F1 边界）
// struct Pool { slots: [8]heap Node }
val s0: heap Node = own pool.slots[i]                                // 拒：结构性位置无位图——要槽位语义用 SlotBuf（surface/03 §3）

// ❌ 反例 14：构造不完整（F6 配套）
val c = HttpClientConfig { port: 8080 }                   // 拒：api_key 无默认值，必填

// ✅ 正例：空位字段省略（F6 配套）
val s1 = Slot { }                                         // ptr: heap? Node = null，省略即空槽

// ✅ 正例：消费型模式出口只析构新根（F3）
if p_opt is some(own n) {
    sink(own n)
}                                                         // 出口无重复析构；p_opt 置 null（空位特例）

// ❌ 反例 15：只读命中 MutBorrowed（E0106 变体，F7）
f(mut a, a)                                               // 拒：第二位置命中第一位置的独占借用
// ✅ 正例：双只读（F7）
f(a, a)                                                   // 合法
```

---

## 附录 A：本卷已裁定取舍（冻结依据）

| 裁决 | 结论 | 回撤条件 |
| :--- | :--- | :--- |
| 借用终点 | 规范基线 = 词法作用域（保守）；编译器放宽到末次使用须走规范追认 | seed_10 误拒实测 |
| 调用点同形 | 2026-11-05 R3-B：`own` 是移交动词，只对具名位置上的 `NeedsDrop` 和未定泛型 `T` 在调用点写 `own`（§2.1）；多写的 `own` 是空操作，报 `W0203_REDUNDANT_OWN`（2026-11-15 用户裁定，编译器已实施） | E0201 Heal@k 中位数 > 2 时再评估标注面 |
| own 传参 | 易主语义，无中间态 | —（公理，不可回撤） |
| for 迭代 | 冻结公理（结构只读） | 误拒模式实测后评估 |
| 返回视图 Origin | 按合法令牌判定（2026-10-28 B3 改写；旧分层规则为 `FlowContract` 的特例）——细则在 03 卷 §3.3、§3.6 | M4 实测决定签名级逃生舱 |
| 接收者存储适配 | `self` 只标意图不标存储域；E0216 唯一例外；`own self` 作用于 `heap T` = 消费式解壳（§2.5）；禁止 `impl heap T` | M1 实测 pointee 大对象 move-out 拷贝成本不可接受时，再评估恢复 `own heap self` |
| 部分移出（2026-10-22 F1） | 三类位置立法（结构性禁移 / 空位可取 / 外置边界白盒腾空）；`E0214` 一码两档；用户层通道 `SlotBuf<T>` | 白盒分层被实测击穿时 |
| 构造右值（2026-10-22 F6） | 字面量字段初始化强制显式 `own`；非空 `heap T` 字段无合法默认值 | — |
| 调用内进入序（2026-10-22 F7） | 接收者优先，实参从左到右 | — |
| 解包/消费模式（2026-10-22 F3） | 三分流；无空位类型宿主整体 `Moved`；`heap? T` 空位置 `null` 特例 | — |
| `async mut`（2026-10-28 B2，M-H1-01；出借帧固定 2026-10-30 M-S1 删除） | 原地借用，无写回；独占到 `Fiber` 消费或析构 | — |
| 借用区间（2026-10-28 B2，M-S05） | §4.7 为单一出处，各卷引用 | — |
| 形参落点（2026-10-28 B2，M-K1-04） | §2.6 落点表为单一出处 | — |
| 视图类型钩子（2026-10-28 B2，M-K1-11） | `IsView` 类型禁用户 `drop` 钩子（`E0226`） | — |

## 附录 B：与 deferred 特性的接口（回归时的衔接承诺）

- **`dyn` 窄化**：§4.6 产生点第 4 行直接适用，回归时零新增规则；
- **`gc T` / GC（vNext）**：借用绑定只在源是直接、具名、借用期不变的 owning 局部时不计数；源经 `gc` 对象字段、容器元素、`@tls`、闭包环境等投影位置时，借用期间持临时计数（next/03 §2.2 第 3 条，2026-10-26）；死槽置 NULL 时机规则（§2.2）是 GC 影子帧正确性的前提；
- **Arena**：`arena T` 为运行期校验 16B 胖指针（next/04 第三轮），是值而非 `heap T` 的存储适配，与参数三态的衔接以 next/04 为准，回归时补入 §2；原 `*in(local) T` 已蒸发为 `new stack [n]T { fill: v }` → `[]T`（next/07），由 core/03 视图规则覆盖；
- **`shared(mode) T`**：归 `SharedValue`，§3.1 规则 5 的分流自动覆盖。
