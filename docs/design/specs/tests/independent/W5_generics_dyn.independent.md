# W5 独立纸面推演：泛型与 `dyn`

> **基线**：`80e2b03`（规范相对该基线的内容无变更）。
> **范围**：按计划 [W5](../../../../plan/archive/full_dry_run_plan.md) 推演保守假设下的容器与算法、内建标记约束、实例化后良构检查（`ArenaStorable`、`E0213`、构造器组合矩阵），以及栈 `dyn` / `heap dyn` / `gc dyn` 的计数、析构与 `Send` / `Sync`。
> **边界假设**：采用计划 §2.2：跨域只经 `Send` 值的 `own` 移交；`raw T` 不展开；动态库不共享运行时域；`dyn` 虚调用的 effect 推导与字典分派载体视为正确实现；环回收采用 D-a 整堆后备追踪。排除 traits / effect 其余专项、FFI、D-b、L2 性能和标准库算子签名评审。
> **方法**：26 个编号场景 + 5 张矩阵（共 74 格）。所有代码仅为纸面 `fragment`，未宣称解析、编译或运行；未产生任何测试数字。σ / `rc` / 根 / 计数状态均按规范符号推演。
> **总结论**：**不通过（2 🔴 / 4 🟠 / 0 🟡）**。保守泛型的主干 `own` 易主、标记约束与三种 `dyn` 的基本计数路径可闭合；但 `heap dyn` 的后备清扫拆边和消费型操作各缺一条必要的类型驱动协议，现有条文不能为合法程序给出内存安全实现。

## 0. 缺陷登记

| 编号 | 级别 | 性质 | 最小结论 |
| :-: | :-: | --- | --- |
| IW5/D-1 | 🟠 | 卷间规则冲突 | 无约束 `discard<T>` 定义处接受 `drop x`，`T := i64` 时 core/02 又强制 `E0221`；与“实例化处不新增诊断”不能同时成立（S03） |
| IW5/D-2 | 🟠 | 规范示例误导实现 | `push(own elem)` 示例写“`retain_fn` + 浅拷贝”，违反 `own` 零计数易主；照做会多计并推迟/泄漏析构（S04） |
| IW5/D-3 | 🟠 | 卷内谓词冲突 | `ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace` 会接受 `gc(weak) T`，同节封闭结构归纳却以“其余类型”拒绝它（S15） |
| IW5/D-4 | 🔴 | L0 拆边通道缺失 | `heap dyn` 可含 `gc` 且必须支持 `detach_fn`，固定 VTable 却只有 `trace_fn`；白对象经它指向存活对象的边无法按规定恰好拆一次（S23） |
| IW5/D-5 | 🔴 | 消费 ABI / 析构协议空白 | `heap dyn` 的 `own self` 虚调用和 `own` 向下转型均合法，但没有 pointee 析构与堆壳释放的分工，直接按现有槽位调用会双释或泄漏（S24） |
| IW5/D-6 | 🟠 | 跨卷修复建议不成立 | 对 `arena dyn` / `shared dyn` 建议“具名字段包一层”，但 `heap dyn` 字段仍分别触发 `E0327` 与 `Send`/`Sync` 失败（S26） |

**分类说明**：D-1、D-2、D-3、D-6 是已证实的规则/文案缺陷；D-4、D-5 是会产生内存不安全路径的 L0 规则空白。泛型三模式的代码生成、具体诊断实现仍属实现待定；本报告不把“编译器待补”当作语义缺陷，也不把任何性能目标当作实测结论。

---

## 1. 保守假设下的容器与算法

### S01 — 无约束泛型复制在定义处拒绝

```jenny fragment
fn duplicate<T>(x: T) -> (T, T) {
    val y: T = x
    return (x, y)
}
```

- 形参进入：`σ(x) = Borrowed(duplicate.x)`；无约束 `T` 在定义处按 `UniqueMove ∧ NeedsDrop ∧ ¬Send ∧ ¬Sync`。
- `val y = x`：按独占值处理，不能用 `own` 复制一个值；在 `E0211` 处停止，`y` 不诞生。
- 该错误属于所有权操作，不能推迟到实例化；即使未来 `T := i64` 也不能回头放行定义。

条文：[next/01 §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L274–281；[core/02 §3.1](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L124–131。
**结论**：✅ 保守假设在定义处覆盖全部实例，诊断时机正确。

### S02 — 无约束泛型的 `own` 恒等移交

```jenny fragment
fn identity<T>(own x: T) -> T {
    val y: T = own x
    return y
}
```

- 入口：`σ(x) = Alive`，`x` 是 owning 根。
- `val y = own x`：`x → Moved`，旧槽按死槽纪律失效；`y = Alive`，所有权净零转移。
- `return y`：`y → Moved`，返回值成为新根；函数出口不再析构 `x/y`。
- `T := String`、`gc Node`、`gc dyn D` 时同样不增减 `rc`；字典模式以 `copy_fn` 搬位模式，源槽由静态所有权失效，不多调 `retain_fn`。

条文：[next/01 §3.2](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L235–250；[core/02 §2.2](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L49–59；[next/03 §4.1](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L261–270。
**结论**：✅ 单态化与字典模式的 `own` 路径可逐指令等价。

### S03 — `discard<T>` 与 `drop` 的实例化诊断冲突（IW5/D-1）

```jenny fragment
fn discard<T>(own x: T) {
    drop x
}

fn concrete() {
    val n: i64 = 1
    drop n
}
```

- 泛型定义处：`T` 保守为 `NeedsDrop`，`x = Alive` 且为自有绑定，因此按现有抽象形参规则可接受 `drop x`；随后 `x = Moved`。
- 具体函数：`i64` 是 `TrivialCopy`，core/02 明确要求 `E0221_DROP_NOTHING_TO_RELEASE`。
- 若 `discard<i64>(own n)` 在实例化点报 `E0221`，违反 next/01“所有权操作实例化处不新增诊断”；若不报，则“定义处已覆盖全部实例”为假，并制造与具体写法不同的 `drop` 语义。

条文：[next/01 §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L274–281；[core/02 §3.4](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L156–181；[next/08 诊断表](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) E0221。
**结论**：🟠 **IW5/D-1**。最小反义形态即上述 `discard<i64>`；需裁定泛型 `drop` 是定义处另加限制、实例化复检，还是对平凡类型规定统一的空操作语义。

### S04 — 容器 `push(own T)` 必须零计数（IW5/D-2）

```jenny fragment
fn append<T>(mut out: Vec<T>, own x: T) {
    out.push(own x)
}

fn append_gc(out: Vec<gc Node>, own x: gc Node) {
    out.push(own x)
}
```

- `out.push`：接收者先进入 `MutBorrowed(out)`；`own x` 再从左到右进入，`σ(x) = Alive → Moved`。
- 元素槽成为新持有位置，旧局部不再是持有者；对 `gc Node` 必须 `rc` 净零，根从 `x` 的影子槽换成容器复合根内的元素槽。
- next/01 的白盒片段却在同一 `push(mut self, own elem: T)` 下写“SharedValue 槽位写入 = `retain_fn` + 浅拷贝”。照此实现会 `rc +1` 且旧主已 `Moved`，容器销毁后仍多出一计数，破坏最后强引用消失时的立即析构。

条文：[next/01 §4.2](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L288–310；[next/03 §2.2](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L98–110；[next/03 §4.1](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L261–270。
**结论**：🟠 **IW5/D-2**。正确泛型分支应区分“自有源复制”（`retain` + 浅拷贝）与“`own` 移入”（只搬位模式，不 `retain`）。

### S05 — 下标返回按约束三分流

```jenny fragment
fn first_open<T>(xs: Vec<T>, i: i64) -> T {
    return xs[i]
}

fn first_copy<T: TrivialCopy>(xs: Vec<T>, i: i64) -> T {
    return xs[i]
}

fn first_shared<T: SharedValue>(xs: Vec<T>, i: i64) -> T {
    return xs[i]
}
```

- `first_open`：无约束 `T` 按 `UniqueMove`，`xs[i]` 是宿主为 `xs` 的借用绑定；`return` 属于禁逃逸，定义处拒绝。
- `first_copy`：`TrivialCopy` 元素按值复制，`rc` 与根均不变；越界仍由统一下标检查处理。
- `first_shared`：返回独立共享值，元素提取 `retain`，如 `gc` 则 `rc +1` 并建立返回根；`own` 返回只移交该新根，不撤销既有 `retain`。

条文：[core/01 §2](../../../archive/v0.2-working-specs/specs/core/01_types.md) L72–86；[core/02 §4.1–4.3](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L191–218；[next/01 §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L274–281。
**结论**：✅ 定义处约束足以决定返回所有权；无约束版本保守误拒但不漏检。

### S06 — 高阶算法只经 `own` 交接值

```jenny fragment
fn transform<T, U>(own x: T, f: fn(own T) -> U) -> U {
    return f(own x)
}
```

- `f` 是仅覆盖本次调用的栈函数接口，不进入容器或返回值；`x = Alive`。
- 调用 `f(own x)`：`x → Moved`，被调帧的 `own` 形参成为根；`f` 本身不计数、不逃逸。
- 返回 `U`：由被调方按普通返回规则移交；无约束 `U` 不需要复制或 `Send`。
- 即使 `U = gc dyn D`，也只是返回根的易主，不新增 `rc`；算法定义无需知道具体析构函数。

条文：[core/02 §2.1–2.2](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L39–57；[core/03 §1.1](../../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md) L20–34；[next/01 §3.2](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L235–250。
**结论**：✅ 保守算法不需要“可复制”或“可发送”假设，函数接口边界闭合。

---

## 2. 内建标记约束与判定矩阵

### S07 — `TrivialCopy` 放行复制，不放行 `Send`

```jenny fragment
fn duplicate_copy<T: TrivialCopy>(x: T) -> (T, T) {
    val y: T = x
    return (x, y)
}

fn post_copy<T: TrivialCopy>(own x: T) {
    channel_send(own x)
}
```

- `duplicate_copy`：`x/y` 均为位模式副本，无析构义务；返回两个值合法。
- `post_copy` 定义处只有 `TrivialCopy`，仍按保守 `¬Send` 处理；`channel_send` 的跨域位置报 `E0704`。
- `T := handle Node`、`arena Node`、`gc(weak) Node` 均可满足 `TrivialCopy`，但全部为域绑定 `¬Send ∧ ¬Sync`，证明不能把两约束合并。

条文：[next/01 §1.1 / §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L20–22、L274–281；[next/02 §5.1](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) L302–338；[next/05 §1.1](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) L59–66。
**结论**：✅ 标记约束正交；`post_copy` 需另写 `T: Send`。

### S08 — `SharedValue` 放行 retain 复制，不放行跨域

```jenny fragment
fn duplicate_shared<T: SharedValue>(x: T) -> (T, T) {
    val y: T = x
    return (x, y)
}
```

- `val y = x`：`x` 保持 `Alive`，`y` 是独立共享持有位置；`String` / `gc` / `gc dyn` / `shared` 分别执行其 `retain`。
- 返回时两个根各自移交，不撤销复制时的 `rc +1`；调用方之后要销毁两个持有位置。
- `T := gc Node` 或 `gc dyn D` 仍 `¬Send`；`T := String` 才可同时满足 `Send ∧ Sync`。

条文：[next/01 §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L262–280；[core/02 §3.1](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L128–131；[next/03 §2.2](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L98–110。
**结论**：✅ 所有权特征与并发特征没有隐含包含关系。

### S09 — `Send` 与 `Sync` 分别约束、实例化复检

```jenny fragment
fn post<T: Send>(own x: T) {
    channel_send(own x)
}

fn read_parallel<T: Sync>(x: T) {
    scoped_parallel_read(x)
}
```

- `post`：`own` 仍按保守所有权移交；`Send` 只开放跨域许可，不使 `val y = x` 合法。
- `read_parallel`：只读共享要求 `Sync`，不推出 `Send`，也不改变 `x` 的只读借用状态。
- `T := heap dyn D`：一般泛型实例化按默认 `¬Send ∧ ¬Sync` 拒绝；只有内建投递入口的擦除构造点可以逐个检查具体类型的 `Send`，不能把该例外传播成 `heap dyn D: Send` 的全局事实。

条文：[next/02 §5.1](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) L302–340；[next/01 §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L274–281。
**结论**：✅ 泛型约束的静态执行点与 `heap dyn` 的局部例外边界清楚。

### S10 — `@spin if` 只收窄分支，字典操作保持等价

```jenny fragment
fn observe_copy<T>(x: T) {
    @spin if T is SharedValue {
        val copy: T = x
        use(copy)
    }
    return
}
```

- 分支外：`T` 仍是保守抽象形参，不能复制。
- `SharedValue` 分支：`copy` 为独立持有位置；进入 `rc +1`，分支出口 `copy` 析构 `rc -1`，`x` 全程不变。
- `TrivialCopy` / 独占实例静态裁掉分支；单态化直接调用与字典模式间接调用都必须保持相同的 `retain/release/drop` 次数和顺序。
- `MayContainStrongGc` 是另一正交维度；不能因走了 `SharedValue` 分支就省略 `trace_fn` / `detach_fn`。

条文：[next/01 §3.2 / §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L235–250、L274–310；[next/03 §7](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L461–480。
**结论**：✅ 分支收窄与八元组字典足以表达该路径。

### 矩阵 M1 — 抽象形参操作（5 × 5 = 25 格）

“复制”指 `val y = x`；“drop”指显式 `drop x`；“Send/Sync 位置”指对应特征被要求的点，不指实际操作必然跨线程。

| 声明 | 复制 | `own` | 显式 `drop` | Send 位置 | Sync 位置 |
| --- | --- | --- | --- | --- | --- |
| `<T>` | ❌ `E0211` | ✅ | ⚠️ 定义处可过，实例冲突 D-1 | ❌ | ❌ |
| `<T: TrivialCopy>` | ✅ 位复制 | ✅ | ❌ `E0221` | ❌ 仍需 `Send` | ❌ 仍需 `Sync` |
| `<T: SharedValue>` | ✅ retain | ✅ 零计数 | ✅ release | ❌ 仍需 `Send` | ❌ 仍需 `Sync` |
| `<T: Send>` | ❌ 仍按保守所有权 | ✅ | ⚠️ 同无约束 D-1 | ✅ | ❌ |
| `<T: Sync>` | ❌ 仍按保守所有权 | ✅ | ⚠️ 同无约束 D-1 | ❌ | ✅ |

**矩阵结论**：除显式 `drop` 的 D-1 冲突外，所有权与并发两轴正交；不存在由 `Send` / `Sync` 反推复制或析构协议的格子。

---

## 3. 实例化后良构检查

### S11 — 直接形参与关联类型投影都要在归一化后复检

```jenny fragment
fn boxed<T>(own x: T) -> heap T {
    return new heap own x
}

fn boxed_frame<C: Codec>(own x: C.Frame) -> heap C.Frame {
    return new heap own x
}
```

- 定义处：`new heap own x` 的结果恒为 `heap T` / `heap C.Frame`；`T` 不解壳、不判重复装盒，派生“内层不得为引用构造器”事实。
- `boxed<heap U>(own p)`：代入为 `heap heap U`，在实例化点报 `E0305`，`p` 的所有权移交不能使病态结果类型变合法。
- 若 `C.Frame` 归一化为 `heap U`，`boxed_frame<C>` 同样在投影归一化后报 `E0305`，附定义、代入与实例化链。
- 单态化、字典传递和指针擦除不得改变结论。

条文：[next/00 §1.7.1](../../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) L125–151；[next/01 §3](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L215–230；[core/02 §2.2.1](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L61–69。
**结论**：✅ 两条实例化路径均封闭，派生事实可进入蓝图摘要而不伪造手写约束。

### S12 — 泛型代入 `dyn` 与引用构造器的组合矩阵

```jenny fragment
fn wrap_heap<T>(own x: T) -> heap T { return new heap own x }
fn wrap_gc<T>(own x: T) -> gc T { return new gc own x }
fn wrap_handle<T>(own x: T) -> handle T { return new handle own x }
```

- 上述定义只建立外层构造器；内层合法性留给实例化后矩阵复检。
- `T := heap U` 时，任何外层都形成直接引用构造器嵌套，统一 `E0305`。
- `T := dyn D` 时，`heap/gc` 两格分别归一为合法的 `heap dyn D` / `gc dyn D`；其余格按直接形态的同种禁止在实例化点报 `E0305`。
- 直接源码写 `arena dyn D` / `shared(m) dyn D` 等仍报 `E0304`；`E0305` 是泛型实例化后的对应诊断，不混用时点。

条文：[next/00 §1.7.1](../../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) L129–150；[next/01 §2.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–175。
**结论**：矩阵本身闭合；但见 M4 与 S26 对“包一层”修复建议的反例。

### 矩阵 M4 — 实例化外层 × 内层（7 × 2 = 14 格）

| 外层（经 `T` 实例化） | `T := heap U` | `T := dyn D` |
| --- | --- | --- |
| `heap` | ❌ `E0305` | ✅ `heap dyn D` |
| `gc` | ❌ `E0305` | ✅ `gc dyn D` |
| `gc(weak)` | ❌ `E0305` | ❌ `E0305`（直接形 `E0304`） |
| `arena` | ❌ `E0305` | ❌ `E0305`（直接形 `E0304`） |
| `handle` | ❌ `E0305` | ❌ `E0305` |
| `borrow` / `borrow(mut)` | ❌ `E0305` | ❌ `E0305` |
| `shared(m)` / `shared(m, weak)` | ❌ `E0305` | ❌ `E0305`（直接形 `E0304`） |

**矩阵结论**：14 格均有唯一类型良构结论；`Send` / `ArenaStorable` 是合法组合之后另行检查的谓词，不得用来提前放行嵌套。

### S13 — 泛型 arena 的合法实例：标量与冻结容器

```jenny fragment
fn arena_put<T>(mut a: BumpArena<'a>, own x: T) -> arena('a) T {
    return new arena(mut a) own x
}
```

- 定义处：`arena('a) T` 的 `ArenaStorable` 部分涉及形参，推迟；`own x` 按保守所有权合法。
- `T := i32`：结果为 `arena(mut, 'a) i32`，可降级到声明的 `arena('a) i32`；无逐对象计数与析构，域销毁只释放块。
- `T := Vec<i32>`：普通堆缓冲区在创建时搬入 arena，原缓冲释放；结果只读，元素 `i32` 满足 `ArenaStorable`，无元素析构。
- 两种实例的域表 `gen/borrow` 规则相同；泛型不改变品牌来源，也不把缓冲区错误留在原生堆。

条文：[next/04 §4.1–4.2](../../../archive/v0.2-working-specs/specs/next/04_arena.md) L276–372；[next/04 §6.2 / §8.2](../../../archive/v0.2-working-specs/specs/next/04_arena.md) L531–546、L604–608。
**结论**：✅ 定义处分流与实例化后谓词检查相容。

### S14 — 泛型 arena 的非法实例：资源与强 `gc`

```jenny fragment
fn arena_string(mut a: BumpArena<'a>, own x: String) -> arena('a) String {
    return new arena(mut a) own x
}

fn arena_nodes<T>(mut a: BumpArena<'a>, own x: Vec<T>) -> arena('a) Vec<T> {
    return new arena(mut a) own x
}
```

- `arena_string`：`String ∈ SharedValue ∧ NeedsDrop`，域销毁不运行 RC 释放；实例化点必须 `E0327`。
- `arena_nodes<gc Node>`：元素含强 `gc`，`Vec<gc Node>` 的冻结形态仍不满足 `ArenaStorable`；实例化点 `E0327`，arena 不登记复合根。
- 同理 `T := heap U`、`shared(m) U` 均有析构义务，不能借“冻结 Vec”绕过元素检查。
- 拒绝发生在类型层；不进入运行期域销毁，因此没有部分释放状态。

条文：[next/04 §0.1 第 39–42 条 / §6.2](../../../archive/v0.2-working-specs/specs/next/04_arena.md) L93–103、L531–546；[next/03 §3.2](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L197–220。
**结论**：✅ `E0213` 与 arena 解耦没有被泛型重新打开。

### S15 — `gc(weak) T` 的 `ArenaStorable` 两个判据相冲突（IW5/D-3）

```jenny fragment
fn arena_weak<T>(mut a: BumpArena<'a>, w: gc(weak) T) -> arena('a) gc(weak) T {
    return new arena(mut a) gc(weak) T { w }
}
```

- 等式判据：`gc(weak) T` 为 `TrivialCopy`、无析构，且不持强 `gc`，故 `¬NeedsDrop ∧ ¬GcTrace = true`。
- 同节封闭结构归纳只列标量、`literal`、arena、`handle`、视图及递归形态，随后写“其余类型构造……不满足”；`gc(weak) T` 因而又得到 `false`。
- 两条规则在同一实例上给出相反结论，无法决定 `arena_weak` 是否应 `E0327`。弱引用失效有侧表代际保护，但本推演不据此自行选择放行。

条文：[next/04 §0.1 第 39 条 / §6.2](../../../archive/v0.2-working-specs/specs/next/04_arena.md) L93–98、L531–546；[next/03 §5.1–5.3](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L336–380；[next/01 §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L262–273。
**结论**：🟠 **IW5/D-3**。这是谓词空白/冲突，不是实现待定；需明确弱 `gc` 与（阶段 4 外的）`raw` 是否属于封闭基例，或收窄等式。

### 矩阵 M2 — `ArenaStorable` 实例化（11 格）

| `T` / 冻结形态 | 结论 | 依据 |
| --- | --- | --- |
| `i32` | ✅ | 标量基例 |
| `handle Node` | ✅ | 显式基例，无析构 |
| `arena Node` | ✅ | 显式基例，代际检查 |
| `str` | ⚠️ 还需源比域长寿，否则 `E0203` | 视图基例 + 寿命比较 |
| `Vec<i32>`（冻结） | ✅ | 元素满足，缓冲区搬入 arena |
| `String` | ❌ `E0327` | `NeedsDrop` |
| `heap Node` | ❌ `E0327` | 独占资源析构 |
| `gc Node` | ❌ `E0327` | 强 `gc` + `NeedsDrop` |
| `Vec<gc Node>`（冻结） | ❌ `E0327` | 元素不满足 |
| `shared(mutex) i64` | ❌ `E0327` | RC 析构义务 |
| `gc(weak) Node` | ⚠️ **D-3：等式 ✅ / 封闭归纳 ❌** | 两判据冲突 |

**矩阵结论**：10 格可判定，1 格被 D-3 阻断；没有把 🔬 留作实现自由选择。

### S16 — 用户泛型钩子的 `E0213` 实例化矩阵

```jenny fragment
struct Hook<T> {
    value: T,
}

impl<T> Hook<T> {
    pub fn drop(own self) {
        // 仅演示钩子存在，不访问任何 gc
    }
}
```

- 定义处：`MayContainStrongGc(T)` 未定，钩子禁令涉及形参，推迟到实例化；合成析构本身不禁止。
- `Hook<i64>` / `Hook<String>` / `Hook<heap i64>`：不含强 `gc`，允许用户钩子；出口先运行钩子，再按字段逆序处理残余字段。
- `Hook<gc Node>` / `Hook<Vec<gc Node>>`：含强 `gc`，实例化点 `E0213` 并指向泛型定义。
- `Hook<heap dyn D>`：类型层保守 `MayContainStrongGc = true`，除非构造点能证明具体类型不含 `gc`；不能在字典模式偷偷改成恒 false。

条文：[next/03 §11](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L569–581；[next/01 §2.1 / §4.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–175、L274–281；[core/02 §3.2](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L139–144。
**结论**：定义/实例化两层时机正确；`heap dyn` 的后续清扫问题另见 D-4。

### 矩阵 M3 — `E0213` 实例化（6 格）

| `Hook<T>` 的 `T` | `MayContainStrongGc` | 用户 `drop` |
| --- | :-: | --- |
| `i64` | false | ✅ |
| `String` | false（原生 RC，非托管边） | ✅ |
| `heap i64` | false | ✅ |
| `gc Node` | true | ❌ `E0213` |
| `Vec<gc Node>` | true | ❌ `E0213` |
| `heap dyn D` | 默认 true；仅构造点可证 false 时收窄 | 默认 ❌ `E0213` |

**矩阵结论**：6 格均按同一谓词判定；合成 teardown 与用户钩子没有混同。

---

## 4. 三种 `dyn`：借用、计数、析构与并发

### S17 — 栈值 / `heap` 值擦除为栈 `dyn`

```jenny fragment
fn render(e: dyn Drawable) {
    e.draw()
}

fn call(btn: Button, heap_btn: heap Button) {
    render(btn)
    render(heap_btn)
}
```

- `render(btn)`：调用期 `σ(btn) = Borrowed(e)`，`Origin(e) = {btn}`；胖指针只借栈值，无分配、无 `rc`。
- 返回后 `btn` 恢复原状态；`e` 不得返回、外存或跨域。
- `render(heap_btn)`：调用期 `σ(heap_btn) = Borrowed(e)`，借用 pointee；调用方堆壳根覆盖整个调用，故无 UAF。
- 两次调用都不运行 `drop_fn`，被调方也不拥有宿主。

条文：[next/01 §2.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L134–165；[core/03 §1.1 / §3](../../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md) L20–26、L61–100；[core/02 §2.5](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L89–103。
**结论**：✅ 栈与原生堆两入口的唯一词法宿主均可追踪。

### S18 — `gc T` 禁止擦除为栈 `dyn`

```jenny fragment
fn render_gc(btn: gc Button) {
    render(btn)
}
```

- 若允许，`e` 只持地址而不持可追踪的词法宿主；`btn` 的别名可在调用期改写内部容器，绕过按名冻结。
- 规范在擦除点直接 `E0215`，所以不进入运行期，也无需临时 `rc` 来“补救”视图寿命。
- 合法替代是 `val d: gc dyn Drawable = btn`，保留强托管引用。

条文：[next/01 §2.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L140–165；[next/03 §8](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L484–532。
**结论**：✅ 禁止理由是多别名绕过冻结，不是已删除的 GC 搬迁。

### S19 — `gc dyn` 复制、移交与最后释放

```jenny fragment
fn gc_dyn_lifecycle() {
    val b = new gc Button { width: 3, height: 4 }
    val d: gc dyn Drawable = b
    drop b
    drop d
}
```

- `new`：`rc(Button) = 1`，`b` 为直接影子根。
- 擦除复制：`b` 仍 `Alive`，`d` 成为新强持有位置，`rc = 2`；VTable 只提供分派，不是新对象。
- `drop b`：`rc = 1`，`b = Moved` 且影子槽清空；对象不析构。
- `drop d`：`rc = 0`，立即置 `DEAD`、弱项失效、经对象头 `type_idx` 找具体合成析构；**不得再经 VTable `drop_fn` 做一次用户/合成析构**。尸体只进待归还队列一次。

条文：[next/01 §2.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–188；[next/03 §2.2 / §4.2–4.3](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L98–110、L277–309。
**结论**：✅ `gc dyn` 的对象生命周期由托管对象头统一负责，VTable 不拥有第二个析构协议。

### S20 — `Vec<gc dyn>` 的根、追踪与拆边

```jenny fragment
fn collect(own d: gc dyn Drawable) {
    var xs: Vec<gc dyn Drawable> = Vec.new()
    xs.push(own d)
}
```

- `push(own d)`：`d → Moved`，`rc` 不变；旧影子槽清空，元素成为新强持有位置。
- `xs` 是 `GcTrace` 复合根；后备追踪遍历活跃元素，以 `data_ptr` 指向的托管对象头 `type_idx` 继续追踪，不把 VTable 或 Vec 头当作托管对象。
- 作用域出口：每个元素 `release`；归零者立即析构。若元素处于白集合，则由具体对象头描述符的 `detach_fn` 清边，不依赖 VTable。
- 此场景与 S04 对照：`own` 推入绝不能额外 `retain`。

条文：[next/01 §2.1 / §4.2](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–175、L284–310；[next/03 §3.2 / §7](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L197–220、L461–480。
**结论**：✅ `gc dyn` 容器路径有完整计数、根与拆边载体。

### S21 — `gc dyn` 向下转型的直接源与投影源计数

```jenny fragment
fn inspect_direct(d: gc dyn Drawable) {
    if d is Button(b) {
        use(b)
    }
}

fn inspect_projection(panel: gc Panel) {
    if panel.current is Button(b) {
        use(b)
    }
}
```

- `inspect_direct`：`d` 是直接具名 owning 局部且分支内被锁定，`b = Borrowed(d)`；借用可零计数，调用方根覆盖整个分支。
- `inspect_projection`：源经过 `gc` 对象字段，别名可覆写该字段；借用开始持临时强计数 `rc +1`，绑定结束 `rc -1`，防止源槽替换后提前析构。
- 两处 `b` 都禁 `own` / `mut` / 逃逸；绑定结束后宿主解锁。该借用绑定不是 `IsView` 视图，不与 `E0215` 的“从 gc 创建视图”混同。

条文：[next/01 §2.3](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L190–211；[next/03 §2.2](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L98–110；[core/02 §4.1–4.3](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L191–222。
**结论**：✅ 两类源的计数区分能封住字段覆写窗口。

### S22 — `heap dyn` 的 `own`、精确析构与正向追踪

```jenny fragment
fn heap_dyn_lifecycle(own d: heap dyn Drawable) {
    val e: heap dyn Drawable = own d
    drop e
}

fn heap_dyn_with_gc(own next: gc Node) {
    val d: heap dyn Drawable = new heap Link { next: own next }
    drop d
}
```

- 第一例：`d → Moved` 且旧槽失效，`e` 接管唯一堆壳；`drop e` 经 VTable `drop_and_dealloc` 精确执行具体类型析构与原生堆释放各一次，无 `rc`。
- 第二例构造后：`Link.next` 是强 `gc` 持有位置；`d` 保守满足 `MayContainStrongGc`，作为复合根经 VTable `trace_fn` 穿透 `Link`。
- `drop d`：具体合成析构释放 `next` 的强引用，再释放 `Link` 堆壳；不能把原生堆地址传给只接受托管对象的 `visit`。
- 正向路径完整，但后备追踪还需要可变拆边，见下一场景。

条文：[next/01 §2.1–2.2](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L132–188；[next/03 §7](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L461–480；[core/02 §3.4](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L156–175。
**结论**：普通移动/析构/追踪 ✅；不能据此推定清扫也闭合。

### S23 — 白对象经 `heap dyn` 指向存活对象：缺 `detach_fn`（IW5/D-4）

```jenny fragment
struct Link {
    next: gc Node,
}

struct Outer {
    edge: heap dyn Drawable,
}

// 设 root: gc Node；另有不可达 outer: gc Outer，
// outer.edge 的具体类型为 Link，且 Link.next === root。
```

逐状态推演：

1. 初始：`root` 有词法根计数 1，`Link.next` 再贡献 1，故 `rc(root) = 2`；`outer` 不可达但经 `heap dyn` 持有 `root`。
2. 后备追踪：根标记 `root`，`outer` 进入白集合 `W`。规范要求对 `outer` 的全部强 `gc` 边调用 `detach_fn`；这条边必须穿透明 `heap dyn` 到 `Link.next`。
3. 正确结果应是：清 `Link.next`，对存活 `root` 做恰好一次真实 `rc--`，得到 `rc = 1`；随后才能对 `outer` 做原生 teardown，不能再释放该边。
4. 现有固定 VTable 头只有 `type_id/drop_fn/size/align/trace_fn`，没有 `detach_fn`，next/03 的擦除类型规则也只给 `trace_fn`。运行时从 `{data_ptr, vtable_ptr}` 没有规范通道找到具体可变拆边器。
5. 若跳过拆边，存活 `root` 计数无法按 §6.4 收敛；若用 `drop_fn` 冒充拆边，则会把“清扫拆边”与“对象析构/释放壳”混为一谈，并可能对其他白对象触发计数析构，破坏冻结白集合与恰好一次 teardown。

条文：[next/01 §2.1–2.2 / §3.2](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–188、L233–250；[next/03 §4.4 / §6.4 / §7 / §11](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L311–319、L433–446、L461–475、L569–574。
**结论**：🔴 **IW5/D-4**。这是合法类型组合下无可遵守实现的 L0 缺口。最小修复方向只能作为裁定材料：`heap dyn` 的擦除描述符必须与 `JnTypeDict` 一样携带具体 `detach_fn`，并明确清扫只拆边、不析构、不释放原生壳；本报告不自行改规范。

### S24 — `heap dyn` 的消费型虚调用与消费向下转型（IW5/D-5）

```jenny fragment
trait Finish {
    fn finish(own self) -> i64
}

fn finish_dyn(x: heap dyn Finish) -> i64 {
    return x.finish()
}

fn consume_dyn(x: heap dyn Drawable) {
    if x is Button(own b) {
        sink(own b)
    }
}
```

- `finish_dyn`：core/02 对具体 `heap T` 的 `own self` 规定“pointee 按值移入方法体、堆壳随即释放”。动态调用却只有 `data_ptr` 和方法槽；具体 `finish(own self)` 的按值接收 ABI、方法体内 pointee 的最终析构、调用方释放壳三者没有包装协议。
- 若方法槽直接调具体函数，签名 ABI 不匹配；若调用后复用 `drop_and_dealloc`，pointee 可能已按 `own self` 析构，造成双析构；若只 `free data_ptr`，又可能漏掉壳释放之外的必要状态，现行文本无法选择。
- `consume_dyn`：next/01 明说 `heap dyn` 的消费绑定“接管堆所有权”，却未规定 `b` 是 `Button` 还是 `heap Button`、壳何时释放、宿主 `x` 的 Moved/空槽形态。它与上一问题共用同一缺失的消费 ABI，而非普通只读窄化可覆盖。

条文：[next/01 §2.2–2.3](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L177–211；[core/02 §2.5 / §4.3](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) L89–103、L209–222；[next/03 §1.2](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L65–71。
**结论**：🔴 **IW5/D-5**。需裁定消费型 `heap dyn` 是否禁止；若允许，必须增加独立消费 thunk，写清 pointee 所有权、恰好一次析构和 `dealloc` 分工，不能用只读 `is` 绑定规则带过。

### S25 — 三种 `dyn` 的特征矩阵

```jenny fragment
fn send_stack(x: dyn D) { channel_send(own x) }
fn send_heap(x: heap dyn D) { channel_send(own x) }
fn send_gc(x: gc dyn D) { channel_send(own x) }
```

- `send_stack`：栈 `dyn` 是视图，`own` 也没有可移交的宿主所有权；在跨域位置由 `¬Send` 拦截。
- `send_heap`：一般泛型/通道约束按默认 `¬Send`；只有内建投递入口的擦除构造点可证明具体类型全 `Send` 后放行，`Sync` 仍恒否。
- `send_gc`：无条件域绑定 `¬Send ∧ ¬Sync`，即使具体类型本身 `Send + Sync` 也不能跨域。

条文：[next/01 §2.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–175；[next/02 §5.1](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) L312–340。
**结论**：见 M5；不存在用 trait 名称代替具体存储域判定的格子。

### 矩阵 M5 — 三种 `dyn` × 六项义务（3 × 6 = 18 格）

| 形态 | 所有权 / 计数 | 析构 | 追踪 / 拆边 | Send | Sync | 跨域结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 栈 `dyn` / `mut dyn` | 非拥有视图；0 RC | 不运行 | 无；宿主词法冻结 | 否 | 否 | `E0704`；且不能 `own` 借用值 |
| `heap dyn` | `UniqueMove`；无 RC | VTable `drop_and_dealloc`；消费路径 D-5 | VTable `trace_fn`；**`detach_fn` 缺失 D-4** | 默认否；内建入口构造点可证具体类型 | 否 | 普通泛型位置拒绝；局部例外不得扩散 |
| `gc dyn` | `SharedValue`；强 `rc` | 对象头 `type_idx` 合成析构，不走 VTable 二次析构 | 对象头描述符 `trace_fn/detach_fn` | 否 | 否 | 无条件 `E0704` |

**矩阵结论**：18 格中 16 格有闭合结论；`heap dyn` 的拆边和消费两格分别由 D-4、D-5 阻断。

### S26 — “具名 trait 对象字段包一层”不能恢复 arena/shared 合法性（IW5/D-6）

```jenny fragment
struct DynBox {
    d: heap dyn D,
}

fn arena_box(mut a: BumpArena<'a>, own b: DynBox) -> arena('a) DynBox {
    return new arena(mut a) own b
}

fn shared_box(own b: DynBox) -> shared(mutex) DynBox {
    return new shared(mutex) own b
}
```

- `arena_box`：`DynBox` 含 `heap dyn`，必有 `NeedsDrop` 且默认 `MayContainStrongGc`；实例化后仍 `E0327`。包装没有让 arena 获得逐对象析构能力。
- `shared_box`：`shared(mutex) U` 要求 `Send(U)`；`heap dyn` 默认 `¬Send`，所以 `DynBox` 也 `¬Send`，`new shared` 不是 next/02 所列“内建投递入口构造点”例外。`readonly/rwlock` 还要求 `Sync`，而 `heap dyn` 恒 `¬Sync`。
- 因而 next/01 对四种不提供的 `dyn` 统一写“需要时用具名 trait 对象字段包一层”，以及 next/00 对 `shared dyn` 的同类提示，会把用户引向仍被其他公理拒绝的类型。具名包装只能改变直接构造器嵌套形态，不能重置特征。

条文：[next/01 §2.1](../../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) L167–175；[next/00 §1.7.1](../../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) L132–150；[next/04 §6.2](../../../archive/v0.2-working-specs/specs/next/04_arena.md) L531–546；[next/02 §5.1](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) L312–340。
**结论**：🟠 **IW5/D-6**。修复提示必须按目标域分别给出可行条件；不能把“绕过直接嵌套诊断”写成“获得合法存储”。

---

## 5. 汇总核对

- **实际场景**：S01–S26，共 **26** 个；其中正例/可判定反例 20 个，含缺陷场景 6 个（S03、S04、S15、S23、S24、S26）。
- **实际矩阵**：M1 25 格、M2 11 格、M3 6 格、M4 14 格、M5 18 格，合计 **5 张 / 74 格**；无 🔬，D-1/D-3/D-4/D-5 阻断格均明确标出。
- **缺陷统计**：**2 🔴 / 4 🟠 / 0 🟡**，编号连续为 IW5/D-1…D-6。
- **已闭合主干**：无约束 `own` 易主；`TrivialCopy` / `SharedValue` / `Send` / `Sync` 正交；下标三分流；关联类型投影归一化后的 `E0305`；常规 `ArenaStorable` 与 `E0213` 实例化检查；栈 `dyn` 借用；`gc dyn` 强计数、对象头析构、容器追踪和向下转型计数；`heap dyn` 普通移动、VTable 精确析构与正向追踪。
- **准出判断**：W5 不满足 0 🔴。D-4、D-5 需先裁定并补 L0 规则，D-1、D-2、D-3、D-6 需同步修订相应规范文本后复推；本报告未修改规范、台账、计划、日志或其他文件。
- **实现与实测边界**：未运行编译器或运行时；字典传递/单态化性能、VTable 开销、GC 暂停与内存归还均不在本包给数。实现待定不等于上述语义缺陷已解除。
