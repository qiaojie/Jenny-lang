# B 线独立复验 · W5：泛型与 `dyn`（next/01 × 全域）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**27 个场景**（计划下限 25）
> **缺陷统计**：**0 🔴 / 0 🟠 / 1 🟡**（`B-W5/D-1` 🟡；另有跨卷 🔴 `B-W1/D-1` 在 W1 主记，本卷 S06 关联）
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

| 编号 | 级别 | 位置 | 摘要 |
| :-: | :-: | :--- | :--- |
| **B-W5/D-1** | 🟡 | `next/01 §2.3` 第 2 条（第 209–210 行） | `§2.3` 规定了 `heap dyn` 的消费型向下转型 `if x is Button(own b)` 绑定 `heap Button`、栈 `dyn` 的 `if x is Button(own b)` 报 `E0211`，以及 `gc dyn` 的非 `own` 向下转型 `if d is Button(b)` 绑定 retain 出的 `gc Button`，但漏写了**对 `d: gc dyn Trait` 写 `if d is Button(own b)`（带 `own`）**时的判定（应明确报 `E0211` 绑定变体并提示去掉 `own`，或按零计数移动处理） |

---

## 1. 抽象形参判定层级 K1 与三位一体编译（S01–S13）

### S01　无约束泛型 `T` 的保守假设：复制报 `E0211`、`own` 移交与隐式析构合法
```jenny fragment
fn id_move<T>(own x: T) -> T {
    return x
}
fn bad_copy<T>(x: T) -> (T, T) {
    val y: T = x
    return (x, y)
}
```
* **逐语句状态**：定义处 `T` 按 `UniqueMove ∧ NeedsDrop ∧ ¬Send ∧ ¬Sync` 保守判定：`id_move` 零计数按位移交合法 ✅；`bad_copy` 中 `val y = x` 报 `E0211` ❌。
* **适用条文**：`next/01 §4.1 K1` 第 1 条。
* **结论**：✅。

### S02　无约束泛型 `drop x`：定义处合法，以 `i64` 平凡类型实例化不报 `E0221`
```jenny fragment
fn discard<T>(own x: T) -> void {
    drop x
}
discard(42)
discard(own new heap Node { id: 1 })
```
* **逐语句状态**：
  1. 定义处 `drop x` 作用于类型形参 `T`，表示经类型字典 `drop_fn` 析构，`σ(x) = Moved`；
  2. 以 `i64` 实例化时，`drop_fn == null` 为空操作，实例化点**不报 `E0221`**；以 `heap Node` 实例化时精确析构并释放堆壳。
* **适用条文**：`core/02 §3.4` 第 6 条、`next/01 §4.1 K1` 第 1、4 条。
* **结论**：✅（C-20 已闭合）。

### S03　内建标记约束 `<T: TrivialCopy>` 与 `<T: SharedValue>`
```jenny fragment
fn dup_copy<T: TrivialCopy>(x: T) -> (T, T) {
    val y: T = x
    return (x, y)
}
fn dup_shared<T: SharedValue>(x: T) -> (T, T) {
    val y: T = x
    return (x, y)
}
```
* **逐语句状态**：
  1. `dup_copy` 以 `i64` / `handle U` / `arena U` / `gc(weak) U` 实例化均通过；以 `str`（视图与四特征正交）或 `String` 实例化在实例化点报约束不满足；
  2. `dup_shared` 以 `String` / `gc U` / `shared(mode) U` 实例化通过，赋值织入 `retain_fn`。
* **适用条文**：`next/01 §4.1 K1` 第 2 条、`core/02 §1`。
* **结论**：✅。

### S04　白盒容器 `Vec.push(mut self, own elem: T)` 的 `own` 零计数移动
```jenny fragment
var v: Vec<gc Node> = Vec.new()
val n = new gc Node { id: 1 }
v.push(own n)
```
* **逐语句状态**：`n` 初始 `rc = 1`；`v.push(own n)` 按位搬移 8B 指针入原生堆缓冲区并将 `n` 置 `Moved`（影子槽置 NULL），**不调用 `retain_fn`**，`rc` 保持 `1` 不变；`v` 销毁时对元素调用 `release_fn`（`rc: 1 -> 0`），立即析构。
* **适用条文**：`next/01 §3.2 / §4.2`。
* **结论**：✅（C-37 已闭合）。

### S05　泛型函数将 `own x: T` 写入 `mut dst: Holder<T>`，以 `str` 实例化
```jenny fragment
struct Holder<T> { val: T }
fn stash<T>(mut dst: Holder<T>, own x: T) -> void {
    dst.val = own x
}
```
* **逐语句状态**：
  1. 定义处：`x: T` 直接赋给 `dst.val`，按 `core/03 §3.3a` 第 1 条放行；
  2. 调用点以 `T := str` 调用 `stash(mut h, own t.as_str())`：实例化后 `IsView(Holder<str>) == true` 且 `t.as_str()` 为视图实参，按 `§3.3a` 第 2 条将 `Origin(t.as_str()) = {t}` 并入 `Origin(h)`。
* **适用条文**：`core/03 §3.3a`、`next/01 §4.1 K1` 第 4 条。
* **结论**：✅（C-03 主路径已闭合）。

### S06　泛型形参 `T: AsStr` 经方法借出具体视图写入 `mut` 形参（关联 `B-W1/D-1` 🔴）
```jenny fragment
fn sneaky<T: AsStr>(mut dst: Holder<str>, x: T) -> void {
    dst.val = x.as_str()
}
```
* **逐语句状态**：见 W1 S28（`B-W1/D-1` 🔴）：`x: T` 被当作视图源参数借出 `str`，以 `T := String` 实例化时调用方不并入 `Origin(x)` 导致 UAF。
* **适用条文**：`core/03 §3.3a`、`next/01 §4.1 K1` 第 4 条。
* **结论**：关联 **🔴 `B-W1/D-1`**（已在 W1 计入，本包不重复计数）。

### S07　实例化后良构检查 ①：`ArenaStorable`（`E0327`）
```jenny fragment
fn alloc_in<T>(mut a: BumpArena, own x: T) -> arena T {
    return new arena(mut a) own x
}
// alloc_in(mut a, own String.from_str("bad"))
```
* **逐语句状态**：定义处 `T` 推迟检查 `ArenaStorable`；以 `String` 实例化时在实例化点报 `E0327`。
* **适用条文**：`next/01 §4.1 K1` 第 4 条、`next/04 §6.2`。
* **结论**：✅。

### S08　实例化后良构检查 ②：`ContainsGuard`（`E0335`）
```jenny fragment
struct Cell<T> { item: T }
fn make_gc_cell<T>(own x: T) -> gc Cell<T> {
    return new gc Cell<T> { item: own x }
}
// make_gc_cell(own h.get()?)
```
* **逐语句状态**：定义处 `Cell<T>` 的 `ContainsGuard` 推迟；以 `T := borrow Session` 实例化时，`ContainsGuard(Cell<borrow Session>) == true`，在实例化点报 `E0335_GUARD_IN_NON_TREE_STORAGE`。
* **适用条文**：`next/01 §4.1 K1` 第 4 条、`next/05 §5.3`。
* **结论**：✅。

### S09　实例化后良构检查 ③：构造器组合矩阵（`E0305`）与派生事实传播
```jenny fragment
fn wrap_heap<T>(own x: T) -> heap T { return new heap own x }
fn outer_wrap<U>(own y: U) -> heap U { return wrap_heap(own y) }
// outer_wrap(own new heap Node { id: 1 })
```
* **逐语句状态**：`wrap_heap` 派生事实“`T` 不得为引用构造器类型”，沿调用图不动点传播给 `outer_wrap` 的 `U`；以 `U := heap Node` 实例化时在调用点报 `E0305` 并附实例化链。
* **适用条文**：`next/00 §1.7.1` 第 3–5 条、`next/01 §3` 第 4 条。
* **结论**：✅。

### S10　实例化后良构检查 ④：定义了 `drop` 钩子的泛型类型以 `gc` 实例化（`E0213`）
```jenny fragment
struct AutoClose<T> { val: T }
impl<T> AutoClose<T> { pub fn drop(own self) -> void { } }
// val x = AutoClose<gc Node> { val: g }
```
* **逐语句状态**：定义处 `AutoClose<T>` 合法；以 `T := gc Node` 实例化时 `MayContainStrongGc(AutoClose<gc Node>) == true`，报 `E0213_DROP_HOOK_ON_GC_TYPE`。
* **适用条文**：`next/03 §11` 第 3 条、`next/01 §4.1 K1` 第 4 条。
* **结论**：✅。

### S11　实例化后良构检查 ⑤：`Cell<str>` 视图传染后装入 `heap` / `gc` / `handle`
```jenny fragment
struct Cell<T> { item: T }
// new heap Cell<str> { item: "hi" }
```
* **逐语句状态**：`T := str` 代入后，按 `core/03 §1.2` 结构体视图传染，`IsView(Cell<str>) == true`；`heap Cell<str>` 命中构造器矩阵 `heap × 视图` 拒绝（`E0203` / `E0305`）。
* **适用条文**：`core/03 §1.2`、`next/00 §1.7.1`。
* **结论**：✅。

### S12　字典传递模式 `JnTypeDict` 八元组与单态化双模式逐指令等价
```jenny fragment
// Debug 字典模式与 Release 单态化下运行 Vec<String> 与 Vec<gc Node> 的 push / pop / drop
```
* **逐语句状态**：`JnTypeDict` 携带 `{size, align, copy_fn, drop_fn, retain_fn, release_fn, trace_fn, detach_fn}` 八项；两种模式下 `retain` / `release` / `drop` 的触发次数与先后顺序逐指令等价。
* **适用条文**：`next/01 §3.2`。
* **结论**：✅。

### S13　`Vec<gc User>` 与 `Vec<gc Order>` 同构指针擦除共享机器码
```jenny fragment
var users: Vec<gc User> = Vec.new()
var orders: Vec<gc Order> = Vec.new()
```
* **逐语句状态**：所有 `gc T` 统一为 8B 裸指针，计数操作走对象头 `rc`，追踪、拆边与合成析构走对象头 `type_idx` 查全局表，不依赖容器机器码中的静态元素类型，擦除 100% 类型安全。
* **适用条文**：`next/01 §3` 第 1 条、`next/03 §2.1`。
* **结论**：✅。

---

## 2. 三种 `dyn`、VTable 布局、向下转型与消费路径（S14–S27）

### S14　栈值与 `heap T` 隐式向上擦除为栈借用 `dyn Trait` / `mut dyn Trait`
```jenny fragment
var btn = Button { width: 10, height: 20 }
var hbtn = new heap Button { width: 5, height: 5 }
render(btn)
render(hbtn)
```
* **逐语句状态**：调用期 `btn` 与 `hbtn` 均进入 `Borrowed`，`Origin` 锚定各自词法绑定，无堆分配、无计数，返回后解锁。
* **适用条文**：`next/01 §2.1`、`core/03 §1.1`。
* **结论**：✅。

### S15　`gc T` 直接擦除为栈借用 `dyn Trait` 报 `E0215`；经 `gc` 路径的非 `gc` 字段 `g.btn` 擦除为栈 `dyn Trait` 登记访问
```jenny fragment
val gbtn = new gc Button { width: 1, height: 1 }
render(gbtn)            // ❌ E0215：gc T 只能擦除为 gc dyn Trait

struct Panel { btn: Button }
val panel = new gc Panel { btn: Button { width: 1, height: 1 } }
render(panel.btn)       // ✅ panel.btn 为 Button，擦除为栈 dyn Drawable，在 panel 上登记读访问（next/03 §8.6）
```
* **逐语句状态**：
  1. `render(gbtn)`：`gbtn: gc Button` 试图擦除为栈 `dyn Drawable`，按 `next/01 §2.1` 报 `E0215`（应写 `gc dyn Drawable`）；
  2. `render(panel.btn)`：`panel.btn` 类型为 `Button`，隐式擦除为栈 `dyn Drawable` 借用，按 `next/03 §8.6` 在 `panel` 上登记读访问，调用期间防止别名覆写 `panel.btn`。
* **适用条文**：`next/01 §2.1`、`next/03 §8.6` 第 1 条。
* **结论**：✅。

### S16　`heap dyn Trait` 的 VTable 第 4 槽 `trace_fn` 与第 5 槽 `detach_fn`：白对象经 `heap dyn` 指向存活 `gc` 对象
```jenny fragment
struct EdgeBox { target: gc Node }
impl Drawable for EdgeBox { fn draw(self) -> i64 { return self.target.id } }
struct WhiteHost { poly: heap dyn Drawable }
```
* **逐语句状态**：
  1. `WhiteHost` 不可达进入白集合 `W`，而 `target` 为根可达存活对象（`rc = 2`）；
  2. 后备追踪清扫第 4 步拆边：`WhiteHost_detach` 读取 `poly.vtable->detach_fn`（VTable 头第 5 槽），调用 `EdgeBox_detach` 将 `EdgeBox.target` 置 NULL 并对存活 `target` 执行恰好一次 `rc--`（`2 -> 1`），此步不析构 `EdgeBox`、不释放原生堆壳；
  3. 第 5 步原生 teardown：`WhiteHost` 合成析构调用 `poly.vtable->drop_fn`（第 1 槽 `drop_and_dealloc`），此时 `EdgeBox.target` 已为 NULL（`release(NULL)` 为空操作），正常释放 `EdgeBox` 原生堆壳。
* **适用条文**：`next/01 §2.2`、`next/03 §6.4` 第 4–5 步、`next/03 §7` 规则 7。
* **结论**：✅（C-08 已闭合）。

### S17　`heap fn` 环境盒头部的 `trace_fn` 与 `detach_fn`
```jenny fragment
// 白对象持有 heap fn，该闭包环境持有存活 gc Node
```
* **逐语句状态**：`heap fn` 环境盒头部同样携带 `trace_fn` 与 `detach_fn`，第 4 步拆边清槽并 `rc--`，第 5 步释放环境盒。
* **适用条文**：`next/03 §7` 规则 7。
* **结论**：✅。

### S18　`heap dyn Trait` 的 `own self` 虚调用：消费 thunk 分工
```jenny fragment
trait Finish {
    fn finish(own self) -> i64
}
fn run_finish(own d: heap dyn Finish) -> i64 {
    return d.finish()
}
```
* **逐语句状态**：
  1. `d.finish()` 调用 VTable 第 6+ 方法槽中的编译器合成**消费 thunk**；
  2. thunk 先将 `d.data_ptr` 所指的具体 `T` 按位移入具体方法 `T.finish(own self)` 的栈/寄存器按值形参，随即释放 `d.data_ptr` 原生堆壳（不运行 `T` 的析构），再调用 `T.finish`；
  3. `T` 的 pointee 在 `T.finish` 函数体内按正常 `own self` 规则消费或出口析构；调用方 `d` 置 `Moved`（栈槽置 NULL）。pointee 析构与堆壳释放各恰好一次。
* **适用条文**：`next/01 §2.2`（`heap dyn` 的消费路径第 1 条）。
* **结论**：✅（C-13 前半已闭合）。

### S19　栈 `dyn Trait` 与 `gc dyn Trait` 上调用 `own self` 方法报 `E0211`
```jenny fragment
fn bad_stack_finish(d: dyn Finish) -> i64 { return d.finish() }
fn bad_gc_finish(d: gc dyn Finish) -> i64 { return d.finish() }
```
* **逐语句状态**：栈 `dyn` 为借用视图、无所有权；`gc dyn` 为共享托管引用、不可独占消费 pointee。两处调用 `own self` 方法均在编译期报 `E0211` 绑定变体。
* **适用条文**：`next/01 §2.2` 第 2 条、`next/01 §2.3` 第 2 条。
* **结论**：✅。

### S20　`heap dyn Trait` 的消费型向下转型：`if x is Button(own b)` 复用原堆壳
```jenny fragment
fn try_take_button(own x: heap dyn Drawable) -> i64 {
    if x is Button(own b) {
        return consume_box_btn(own b)
    } else {
        return 0
    }
}
```
* **逐语句状态**：
  1. O(1) 比较 `x.vtable->type_id == TYPE_ID_Button`；
  2. 匹配成功进入 `then` 分支：`b` 的类型为 `heap Button`，直接复用 `x.data_ptr` 原堆壳（零分配、零搬移），`x` 在 `then` 分支内置 `Moved`；
  3. 匹配失败进入 `else` 分支：`x` 仍为 `Alive`，在 `else` 分支末尾由 φ-Join 静态补齐 `drop x`（经 `x.vtable->drop_fn` 释放），无泄漏、无双释。
* **适用条文**：`next/01 §2.3` 第 2 条。
* **结论**：✅（C-13 后半已闭合）。

### S21　`gc dyn Trait` 的向下转型：`if d is Button(b)` 产出独立 `gc Button`（保留 `gc` 构造器）
```jenny fragment
fn inspect_gc_dyn(d: gc dyn Drawable, alias_btn: gc Button) -> i64 {
    if d is Button(b) {
        alias_btn.items = Vec.new()
        return b.width
    }
    return 0
}
```
* **逐语句状态**：
  1. `if d is Button(b)` 匹配成功时，`b` 是 **retain 出的独立 `gc Button` 强引用**（`rc++`，影子槽注册），其静态类型为 `gc Button` 而非裸 `Button`；
  2. 因此在分支内若对 `b.title` 取视图仍被 `E0215` 拦截，若借用 `b.items` 传参则按 `next/03 §8.6` 在该 `Button` 对象上登记读访问，不会因向下转型洗白 `gc` 身份而绕过 `E0215` / `§8.6`。
* **适用条文**：`next/01 §2.3` 第 2 条、`next/03 §8.6` 第 7 条。
* **结论**：✅（附录 A R-3A 已闭合）。

### S22　条文小缺口（🟡 `B-W5/D-1`）：对 `d: gc dyn Trait` 写消费型向下转型 `if d is Button(own b)`
```jenny fragment
fn own_gc_dyn(own d: gc dyn Drawable) -> void {
    if d is Button(own b) {
        use_gc_btn(b)
    }
}
```
* **逐语句状态**：`next/01 §2.3` 第 210 行规定了 `heap dyn` 的 `is Button(own b)` 与栈 `dyn` 的 `is Button(own b)`（报 `E0211`），但未说明 `d: gc dyn Trait` 上写 `is Button(own b)` 是报 `E0211`（因非 `own` 的 `is Button(b)` 已直接产出 `gc Button`）还是按零计数移交处理。
* **适用条文**：`next/01 §2.3` 第 2 条。
* **结论**：**🟡 `B-W5/D-1`**（建议在 `next/01 §2.3` 补半句：“对 `gc dyn Trait` 写 `own` 向下转型同样报 `E0211`，直接写 `if d is Button(b)` 即可得 `gc Button`”）。

### S23　擦除点拦截 `ContainsGuard`：从含 `borrow T` 的具体类型构造 `heap dyn` / `gc dyn` / `heap fn` / `gc fn`
```jenny fragment
struct GuardWidget { g: borrow Session }
impl Drawable for GuardWidget { fn draw(self) -> i64 { return 1 } }

// val d: heap dyn Drawable = new heap GuardWidget { g: own g }
```
* **逐语句状态**：在擦除构造点已知具体类型为 `GuardWidget`，`ContainsGuard(GuardWidget) == true`，编译期报 `E0335_GUARD_IN_NON_TREE_STORAGE`。
* **适用条文**：`next/01 §2.1`、`next/05 §5.3`。
* **结论**：✅。

### S24　持有普通 `heap dyn Trait` 的 `gc` 对象或句柄载荷合法（因擦除点已拦截 guard）
```jenny fragment
struct SceneNode { widget: heap dyn Drawable }
val g = new gc SceneNode { widget: new heap Button { width: 1, height: 1 } }
```
* **逐语句状态**：由于擦除点已拒绝含 guard 的具体类型，`ContainsGuard(heap dyn Drawable) == false` 恒成立，故 `SceneNode` 可合法放入 `gc` 对象与句柄载荷。
* **适用条文**：`next/05 §5.3`、`next/01 §2.1`。
* **结论**：✅。

### S25　持有 `heap dyn Trait` 的 struct 定义 `drop` 钩子：保守 `MayContainStrongGc` 拦截（`E0213`）
```jenny fragment
struct DynHolder { d: heap dyn Drawable }
impl DynHolder { pub fn drop(own self) -> void { } }
```
* **逐语句状态**：类型层 `MayContainStrongGc(heap dyn Drawable)` 保守为真，故 `DynHolder` 定义用户 `drop` 钩子报 `E0213`。
* **适用条文**：`next/01 §2.1`、`next/03 §11` 第 1–2 条。
* **结论**：✅。

### S26　`heap dyn Trait` 跨线程投递：构造点已知具体类型满足 `Send` 时放行
```jenny fragment
// Button 只含标量，满足 Send；在投递入口构造 new heap Button 擦除为 heap dyn Drawable 发送
```
* **逐语句状态**：`next/02 §5.1` 判定表第 9 行规定 `heap dyn` 默认 `¬Send`，但在内建投递入口的构造点若具体类型满足 `Send` 则放行。
* **适用条文**：`next/02 §5.1` 第 9 行。
* **结论**：✅。

### S27　里氏契约子类型三法则：效果上限 `E0506`、前置条件逆变 `E0507`、后置条件协变 `E0508`
```jenny fragment
// impl 方法推导集含 Net，超出 trait 定义包 allow_effects 上限 {FileSystem}
```
* **逐语句状态**：编译期读取 trait 产物元数据校验子集关系，超出上限报 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT`。
* **适用条文**：`next/01 §1.4`。
* **结论**：✅。
