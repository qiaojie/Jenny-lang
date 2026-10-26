# B 线独立复验 · W9：本轮新规则交界专项（12 项交界 × 3–4 场景）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**12 项交界全部覆盖，每项 3–4 个场景，合计 42 个场景**（计划下限 40，每项下限 3）
> **缺陷统计**：本包验证出 **3 条跨卷交界缺陷**（均已在对应专包 W1 / W2 / W4 主记：`B-W1/D-1` 🔴、`B-W1/D-2` 🔴、`B-W2/D-1` 🔴、`B-W4/D-1` 🟠，本包标注关联，不重复计入总数）
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 交界 1：`gc` 访问独占 × 取消协议 `(a)–(c)`、故障展开、`fiber.scope` 子任务借用父帧中的 `gc` 字段（S01–S04）

### S01　`fiber.scope` 中多个 `spawn_local` 子任务同时只读借用父帧 `gc` 对象的字段 `g.items`
```jenny fragment
async fn scope_gc_read(g: gc Bag) -> void ! AnyError {
    fiber.scope(fn[g](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[g]() -> void ! AnyError { inspect(g.items) })
        s.spawn_local(fn[g]() -> void ! AnyError { inspect(g.items) })
    }).await?
}
```
* **逐语句状态**：两个同域子任务在各自调用 `inspect(g.items)` 期间对 `g` 叠加登记读访问（侧表读计数 `0 -> 1 -> 2 -> 1 -> 0`），读读共享不冲突；若任一子任务期间试图写 `g.items = ...`，读计数 `> 0` 触发 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1–2 条、`next/02 §4`。
* **结论**：✅。

### S02　持有 `gc` 字段借用的纤程在挂起点被 `ACTION_CANCEL` 取消（关联 `B-W4/D-1` 🟠）
```jenny fragment
async fn cancel_while_gc_borrowed(g: gc Bag) -> i64 {
    if g.opt is some(b) {
        io.tick().await
        return b.len()
    }
    return 0
}
```
* **逐语句状态**：`if g.opt is some(b)` 在 `g` 上登记读访问并跨 `io.tick().await`；当纤程在挂起点被取消时，`next/02 §1.4 (b)` 必须连同非 `NeedsDrop` 的 `gc` 访问登记一并注销（否则同域后续写 `g` 会误报 `RUNTIME_BORROW_VIOLATION`）。
* **适用条文**：`next/03 §8.6`、`next/02 §1.4 (b)`。
* **结论**：关联 **🟠 `B-W4/D-1`**。

### S03　`gc` 方法调用期间发生可恢复故障并触发同域隔离单元拆除
```jenny fragment
// g.touch() 登记读访问后，内部触发 DIVIDE_BY_ZERO，整个 SyncContext 拆除
```
* **逐语句状态**：故障纤程按 `next/02 §11.3` 第 1 步展开栈帧、注销访问登记；整个 `SyncContext` 及其 `JnGcHeapDomain` 随后按 `next/03 §12` 销毁，侧表在第 7 步清空，无残留。
* **适用条文**：`next/03 §8.6`、`next/02 §11.3`。
* **结论**：✅。

### S04　多跳 `gc` 路径 `g.mid.items` 借用期间外层 `h.mid` 被覆写（关联 `B-W2/D-1` 🔴）
```jenny fragment
// victim(g.mid.items, h) 内执行 h.mid = new gc Mid { ... }
```
* **逐语句状态**：见 W2 S20（`B-W2/D-1` 🔴）：访问登记落在 `g.mid` 上而未对投影 `g.mid` 持临时 `rc++`，外层 `h.mid` 覆写使旧 `g.mid` 归零析构。
* **适用条文**：`next/03 §8.6` 第 1、3 条。
* **结论**：关联 **🔴 `B-W2/D-1`**。

---

## 交界 2：`gc` 访问独占 × 闭包借用捕获、`for` 槽位索引脱糖、`gc dyn` 方法调用、泛型字典模式（S05–S08）

### S05　栈闭包借用捕获 `gc` 对象的字段（或经 `for` 借用元素再被闭包捕获）
```jenny fragment
for item in g.vec_of_boxes {
    val cb = fn[item]() -> i64 => item.id
    run_cb(cb, g)
}
```
* **逐语句状态**：`g.vec_of_boxes: Vec<heap Box>` 为非 `gc` 元素容器，`for` 借用遍历在 `g` 上登记读访问（持续整个循环）；`fn[item]` 存所借元素地址，在 `run_cb(cb, g)` 内若试图修改 `g.vec_of_boxes`，命中 `g` 的读访问登记报 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1 条、`next/00 §6.1`、`core/02 §4.3`。
* **结论**：✅。

### S06　`GcTrace` 容器 `for child in g.children` 槽位索引脱糖与循环体内 `g.children.push`
```jenny fragment
for child in g.children {
    if child.id == 1 {
        g.children.push(own new gc Node { id: 2 })
    }
}
```
* **逐语句状态**：`g.children: Vec<gc Node>` 满足 `GcTrace`，按 `next/03 §8.4` 脱糖为每轮白盒重读 `len()` 与 `__get_unchecked`（`child` 持词法根 + `rc++`），不跨循环体登记 `g` 的读访问；因此循环体内执行 `g.children.push(...)` 不会触发 `RUNTIME_BORROW_VIOLATION`，且安全无悬垂。
* **适用条文**：`next/03 §8.4 / §8.6` 第 4 条。
* **结论**：✅。

### S07　`gc dyn Trait` 虚方法调用与向下转型后的访问独占
```jenny fragment
val d: gc dyn Drawable = my_gc_btn
val w: i64 = d.draw(mut canvas)
if d is Button(b) {
    inspect_items(b.items, my_gc_btn)
}
```
* **逐语句状态**：
  1. `d.draw(mut canvas)`：接收者 `d: gc dyn Drawable` 在底层 `my_gc_btn` 对象上登记读访问；
  2. `if d is Button(b)`：`b` 的类型为 `gc Button`（`rc++`）；`inspect_items(b.items, my_gc_btn)` 以 `b.items`（经 `gc` 路径）发起借用，在 `my_gc_btn` 上登记读访问，期间 `my_gc_btn` 若被改写即报 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/01 §2.3`、`next/03 §8.6` 第 1、7 条。
* **结论**：✅。

### S08　泛型字典传递模式：`fn call_draw<T: Drawable>(x: T)` vs 调用点 `call_draw(g.btn)`
```jenny fragment
fn call_draw<T: Drawable>(x: T, h: gc Panel) -> i64 {
    h.btn = Button { width: 0, height: 0 }
    return x.draw()
}
// 调用：call_draw(panel.btn, panel)
```
* **逐语句状态**：`call_draw` 在字典传递模式下只编译一份，它不知道 `x: T` 来自 `gc` 对象；但在**调用点 `call_draw(panel.btn, panel)`**，编译器看到实参 `panel.btn` 经 `gc` 路径借用，由调用点在 `panel` 上登记读访问，进入 `call_draw` 后 `h.btn = ...` 立即命中冲突报 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1–2 条、`next/01 §3.2`。
* **结论**：✅。

---

## 交界 3：`gc` 访问独占 × 析构钩子（钩子中经别名写入正在被借用的对象）、`take()` 与完整性公理次序（S09–S11）

### S09　借用 `g.items` 期间，局部变量的析构钩子经 `@tls` 或捕获的别名 `h` 写入 `h.items`
```jenny fragment
fn borrow_with_hook_guard(g: gc Bag) -> i64 {
    val _guard = HookThatMutatesTlsBag { }
    return read_And_keep_borrowed(g.items)
}
```
* **逐语句状态**：若在 `g` 的读访问登记尚未注销前（如被调函数内部局部变量的 `drop` 钩子运行期间），钩子经 `@tls static` 拿到指向 `g` 的别名 `h` 并执行 `h.items = ...` 或 `h.slot.take()`，写入前检查 `g` 的访问标志发现读访问活跃，触发 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1–2 条。
* **结论**：✅。

### S10　`g.slot.take()` 与完整性公理：读出并置 `null` 期间无安全点、无钩子，有活跃借用时拒绝
```jenny fragment
// 在 g 被只读借用期间调用 g.slot.take() vs 无借用时调用 g.slot.take()
```
* **逐语句状态**：有活跃借用时，`g.slot.take()` 在置空前检测到访问冲突报 `RUNTIME_BORROW_VIOLATION`，`g.slot` 保持原值；无借用时，原子化完成“读出为临时根 + 槽位置 `null`”，任何后续代码或合成析构只看到合法 `null`。
* **适用条文**：`next/03 §8.6` 第 2、8 条、`core/02 §3.2` 完整性公理。
* **结论**：✅。

### S11　覆写 `g.field = make_new_val_that_borrows(g)`：先求值右值、再检查访问独占并写入、最后析构旧值
```jenny fragment
g.field = compute_from(g)
```
* **逐语句状态**：
  1. 按覆写三步第 ① 步，先求值右值 `compute_from(g)`：期间 `g` 登记读访问，`compute_from(g)` 返回后读访问注销（`g` 回到无访问状态）；
  2. 第 ② 步定位左值 `g.field`：此时检查 `g` 无活跃访问登记，将旧值移入 `__old`、新值写入 `g.field`；
  3. 第 ③ 步析构 `__old`：即使 `__old` 的析构钩子再次读取 `g.field`，看到的已是完整新值，且 `g` 无写锁残留。
* **适用条文**：`core/02 §3.1` 第 7 条、`core/02 §3.2`、`next/03 §8.6`。
* **结论**：✅（覆写三步与访问独占完美啮合）。

---

## 交界 4：arena 预取移交 × 品牌证明、多候选域、错误出口、异步函数返回视图、重复域去重（S12–S15）

### S12　品牌化形参 `fn name_of(mut a: BumpArena<'a>, n: arena('a) Node) -> str` 的静态免除 vs 未传 `BumpArena<'a>` 时的预取
```jenny fragment
fn name_with_owner(mut a: BumpArena<'a>, n: arena('a) Node) -> str {
    return n.name
}
```
* **逐语句状态**：调用点传入 `mut a: BumpArena<'a>`，返回视图 `Origin` 包含 `a` 与 `n`，调用方在返回视图 `Live` 期间静态冻结 `a`（`E0202`），故 `a` 在计数区间内不可能被 kill，按 `next/04 §4.5` 静态消去预取与释放计数。
* **适用条文**：`next/04 §4.2 / §4.5`。
* **结论**：✅。

### S13　多候选域含重复 `(idx, gen)` 去重 + 错误出口不预取 + 中途溢出回滚
```jenny fragment
fn choose_str(n1: arena Node, n2: arena Node, fail: bool) -> str ! ArenaError {
    val b1 = n1.get()?
    val b2 = n2.get()?
    if fail { raise ArenaError.Invalid }
    return b1.name
}
// 调用时传入 choose_str(x, x, false)
```
* **逐语句状态**：
  1. 若 `fail == true`：走错误出口，不执行预取，按 LIFO 释放 `b2`、`b1` 自身的读计数（各 1 次）；
  2. 若 `fail == false` 且实参 `n1` 与 `n2` 为同一 `(idx, gen)`：预取去重只递增 1 次读计数，调用方返回视图死亡时也只递减 1 次；
  3. 若 `n1`、`n2` 为不同域且预取 `n2` 时 `BORROW_COUNT_OVERFLOW`，先回滚已对 `n1` 递增的计数再展开。
* **适用条文**：`next/04 §4.2` 交接规则第 2–4 条。
* **结论**：✅。

### S14　`arena str` 参数直通返回 `str` 视图的预取交接
```jenny fragment
fn sub_view(s: arena str) -> str ! ArenaError {
    val v: str = s.get()?
    return v[0..2]
}
```
* **逐语句状态**：`s: arena str`（24B）与 `arena T` 适用同一套预取交接规则，`return v[0..2]` 在局部析构前预取 `s` 所属域读计数并随返回值移交。
* **适用条文**：`next/04 §4.2 / §6.5`。
* **结论**：✅。

### S15　异步函数 `async fn(n: arena Node) -> str` 返回视图（关联 `B-W1/D-2` 🔴）
```jenny fragment
async fn async_name(n: arena Node) -> str ! ArenaError {
    return n.get()?.name
}
```
* **逐语句状态**：见 W1 S31（`B-W1/D-2` 🔴）：因 `arena Node` 为 `TrivialCopy` 被 `core/03 §1.1` 排除出 `Fiber` 借用实参，导致冷 `Fiber` 获零借用豁免脱离调用点 `n`。
* **适用条文**：`core/03 §1.1`、`next/04 §4.2`。
* **结论**：关联 **🔴 `B-W1/D-2`**。

---

## 交界 5：arena 可写借用计数 × `§4.5` 静态消除的前提是否被新规则削弱（S16–S18）

### S16　单条写语句 `p.get_mut()?.x = compute()`：先算右值，从 `get_mut()?` 到写内存零调用，静态消除计数
```jenny fragment
p.get_mut()?.x = compute_may_run_user_code()
```
* **逐语句状态**：
  1. 按 `core/02 §3.1` 第 7 条覆写次序，**先求值右值 `compute_may_run_user_code()` 到临时 `__tmp`**；
  2. 再执行左值 `p.get_mut()?` 校验 `gen` 并立即将 `__tmp` 写入 `.x`；
  3. 从 `get_mut()?` 校验成功到写入完成之间只有纯内存写指令，不跨越任何函数调用或 kill 点，故按 `next/04 §4.5` 静态消除读者计数，100% 安全且零计数开销。（注：`LValue` 文法问题见 `B-W2/D-2`。）
* **适用条文**：`next/04 §4.2 / §4.5`、`core/02 §3.1` 第 7 条。
* **结论**：✅（覆写“先算右值”公理恰好保证了单次写静态消除的前提不被右值调用削弱）。

### S17　`p.get_mut()?.mut_method(own a)`：跨越方法调用，保留运行期读计数
```jenny fragment
p.get_mut()?.mut_method(own a)
```
* **逐语句状态**：可写借用区间跨越 `mut_method` 函数调用，且 `p` 未带与 `a` 绑定的品牌证明，不可静态消除，保留一对非原子读计数增减，防止 `mut_method` 内 `drop a` 提前释放块。
* **适用条文**：`next/04 §4.2 / §4.5`。
* **结论**：✅。

### S18　品牌化可写指针 `p: arena(mut, 'a) Cell` 在品牌作用域内调用 `p.mut_method()`
```jenny fragment
var a: BumpArena<'a> = BumpArena.new(1024)
val p: arena(mut, 'a) Cell = new arena(mut a) Cell { value: 1 }
p.inc()
```
* **逐语句状态**：若 `p.inc()` 未把 `a` 以 `mut` / `own` 传入且 `a` 在当前函数未被重绑定，编译器静态可证 `inc()` 执行期间 `a` 不被 kill，按 `next/04 §4.5` 静态消除代际校验与读计数。
* **适用条文**：`next/04 §4.1 / §4.2 / §4.5`。
* **结论**：✅。

---

## 交界 6：`ContainsGuard` × 泛型擦除、`gc fn` / `heap fn` 捕获、`Option<borrow T>` 在容器中、`SlotPut<borrow T>`（S19–S22）

### S19　`Vec<Option<borrow T>>` 与 `HashMap<i64, Option<borrow T>>` 放入 `gc` 对象或句柄载荷
```jenny fragment
struct Stash { map: HashMap<i64, borrow? Session> }
// new handle Stash { ... }
```
* **逐语句状态**：`ContainsGuard(borrow? Session) == true` $\Rightarrow$ `ContainsGuard(HashMap<i64, borrow? Session>) == true` $\Rightarrow$ `ContainsGuard(Stash) == true`；`new handle Stash` 报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S20　`SlotPut<borrow T>` 放入 `@tls static` 或 `gc` 对象
```jenny fragment
@tls static LAST_PUT: SlotPut<borrow Session>? = null
```
* **逐语句状态**：`SlotPut<borrow Session>` 带类型实参 `borrow Session`，`ContainsGuard` 归纳为真，装入 `@tls static` 报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S21　`heap fn` / `gc fn` 捕获含 `borrow T` 的复合结构体 `Holder { g: borrow T }`
```jenny fragment
// new gc fn[own holder]() -> i64 { ... }
```
* **逐语句状态**：捕获项 `holder` 的类型满足 `ContainsGuard(Holder) == true`，在构造 `gc fn` / `heap fn` 的擦除点直接报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S22　泛型函数将 `T` 擦除为 `heap dyn Trait` 或装入 `gc Box<T>`，在实例化点以含 guard 类型调用
```jenny fragment
fn box_ erase<T: Drawable>(own x: T) -> heap dyn Drawable {
    return new heap own x
}
```
* **逐语句状态**：`ContainsGuard` 列入 `next/01 §4.1 K1` 第 4 条实例化后检查清单，以含 guard 类型实例化时在调用点报 `E0335`。
* **适用条文**：`next/05 §5.3`、`next/01 §4.1 K1` 第 4 条。
* **结论**：✅。

---

## 交界 7：构造事务 × `gc` 分配安全点、`new arena(mut a)` 的预订、`new handle` 在 `Destroying` 中、字面量中的 `?` 提前返回（S23–S26）

### S23　`new gc Node { a: make_gc_1(), b: make_gc_2()? }` 中 `b` 触发 GC 随后 `?` 提前返回
```jenny fragment
fn build_gc() -> gc Node ! AppError {
    return new gc Node { a: make_gc_1(), b: make_gc_2()? }
}
```
* **逐语句状态**：
  1. `make_gc_1()` 返回的 `gc` 引用存入帧内临时影子槽 `__t_a`（`rc = 1`）；
  2. `make_gc_2()` 内部触发 GC 安全点时，`__t_a` 在影子帧根中，被正常标记保活；
  3. `make_gc_2()?` 返回 `Err`，走 `?` 提前返回：尚未分配外层 `Node` 壳，按 LIFO 析构 `__t_a`（`rc: 1 -> 0` 立即析构并清影子槽），无泄漏。
* **适用条文**：`core/02 §3.2` 构造事务、`next/03 §3.1` 第 6–7 条。
* **结论**：✅。

### S24　`new arena(mut a) Pair { x: a.used_bytes(), y: fallible()? }`：`a` 先预订，初始化式只读访问 `a` 合法、修改/销毁 `a` 被拒
```jenny fragment
val p = new arena(mut a) Pair { x: a.used_bytes(), y: kill_arena(own a) }
```
* **逐语句状态**：
  1. `new arena(mut a)` 先求值 `a` 并使其进入**只读预订态**（`core/02 §2.1` / `§3.2`）；
  2. 字段 `x: a.used_bytes()` 为只读访问，在预订态下允许；
  3. 字段 `y: kill_arena(own a)` 试图消费 `a`，命中预订态锁定，编译期报 `E0201`。
* **适用条文**：`core/02 §2.1 / §3.2`、`next/04 §1.3`。
* **结论**：✅。

### S25　域结束句柄表 `Destroying` 期间，析构钩子执行 `new handle T { a: f1(), b: f2() }`
```jenny fragment
// 在 Destroying 期间运行的钩子内执行 new handle Pair { a: make_a(), b: make_b() }
```
* **逐语句状态**：先求值 `a`、`b` 到临时，再尝试分配句柄表项时命中 `Destroying` 状态，触发致命级 `HANDLE_POOL_DESTROYING` 终止进程（或入口即触发致命故障），句柄表工作集不被污染。
* **适用条文**：`next/05 §2.2.1` 第 1 条、`core/02 §3.2`。
* **结论**：✅。

### S26　嵌套复合字面量 `Outer { inner: Inner { x: ok_val(), y: fail()? }, z: 1 }` 的 `?` 提前返回
```jenny fragment
val o = Outer { inner: Inner { x: make_box(), y: may_fail()? }, z: 1 }
```
* **逐语句状态**：`make_box()` 产出的临时 `heap` 对象在 `may_fail()?` 返回错误时按 LIFO 精确析构一次，`Inner` 与 `Outer` 均未成形，无半构造对象。
* **适用条文**：`core/02 §3.2` 构造事务。
* **结论**：✅。

---

## 交界 8：求值即进入 × `|>` 管道注入、`??` / `&&` 短路、方法链临时接收者、`async` 调用、覆写左值中的下标（S27–S30）

### S27　管道注入 `a |> f(mut a, _)` 与 `a |> f(_, mut a)`
```jenny fragment
var a: Vec<i64> = Vec.new()
a |> f(mut a, _)
```
* **逐语句状态**：无论左操作数 `a` 按注入前还是注入后位置求值，同一调用内同时存在对同根 `a` 的 `mut` 借用与只读借用，在求值或入口激活时必报 `E0106`。
* **适用条文**：`core/02 §2.1`。
* **结论**：✅。

### S28　短路运算 `&&` / `||` / `??` 中的求值顺序与模式绑定传递
```jenny fragment
if opt is some(v) && check(v) {
    use_val(v)
}
```
* **逐语句状态**：左操作数 `opt is some(v)` 先求值，成功时 `v`（借用绑定，锁 `opt`）传递至右操作数 `check(v)` 及 `then` 分支体；失败时短路跳过右操作数。
* **适用条文**：`core/02 §2.1` 第 1 条、`next/00 §1.5`。
* **结论**：✅。

### S29　覆写左值含下标与方法调用：`v[calc_idx(mut v)] = calc_rhs(v)`
```jenny fragment
var v: Vec<i64> = Vec.new()
v.push(1)
v[calc_idx(mut v)] = calc_rhs(v)
```
* **逐语句状态**：按 `core/02 §2.1` 第 1 条与 `§3.1` 第 7 条“覆写先求值右值、再定位左值”：
  1. 先求值右值 `calc_rhs(v)`（只读借用 `v`，返回后释放）；
  2. 再定位左值 `v[calc_idx(mut v)]`：接收者 `v`（`mut` 下标写）进入只读预订态，求值下标实参 `calc_idx(mut v)` 时 `mut v` 命中 `v` 的预订态，编译期报 `E0106`（防止下标计算中途清空 `v` 后越界写入）。
* **适用条文**：`core/02 §2.1 / §3.1` 第 7 条。
* **结论**：✅。

### S30　方法链临时接收者的生命期：`make_vec().as_slice()` vs `make_vec().len()`
```jenny fragment
val bad_s: []i64 = make_vec().as_slice()
val ok_n: i64 = make_vec().len()
```
* **逐语句状态**：`make_vec()` 为语句级非视图临时对象（在分号处销毁）：`bad_s` 视图活过本语句报 `E0207`；`ok_n: i64` 非视图，临时 `Vec` 在 `len()` 返回后于分号处正常析构。
* **适用条文**：`core/03 §3.4`。
* **结论**：✅。

---

## 交界 9：`§3.3a` 双侧规则 × 闭包形参、`Fiber` 冷帧中的 `mut` 写回、容器传染、`heap` 内的视图（S31–S33）

### S31　试图把闭包形参 `cb: fn(i64) -> i64` 写入 `mut h: CbHolder`
```jenny fragment
struct CbHolder { f: fn(i64) -> i64 }
fn save_cb(mut h: CbHolder, cb: fn(i64) -> i64) -> void {
    h.f = cb
}
```
* **逐语句状态**：虽然 `IsView(fn(i64)->i64) == true`，但 `core/03 §1.1 (b)`（闭包参数层规则）专门规定：“任何 `fn(A)->B` 形参只覆盖本次调用：被调方不得 `return` 之、不得存入堆/容器/更长寿绑定（违者在被调方报 `E0205`/`E0203`）”；`save_cb` 在被调方被参数层规则拒绝（`E0205` / `E0203`）。
* **适用条文**：`core/03 §1.1 (b) / §3.5`。
* **结论**：✅。

### S32　`Vec<Holder>` 容器整体传染为视图后调用 `v.push(own Holder { s: t.as_str() })`
```jenny fragment
// 视图元素容器回归后：var v: Vec<Holder> = Vec.new()
// v.push(own Holder { s: t.as_str() })
```
* **逐语句状态**：按 `core/03 §1.3`，元素 `Holder` 为视图使 `Vec<Holder>` 整体传染为视图（`IsView(Vec<Holder>) == true`）；调用 `v.push(own ...)` 后，按 `§3.3a` 第 2 条，接收者 `mut self`（`v`）的 `Origin` 并入 `own` 视图实参的 `{t}`。
* **适用条文**：`core/03 §1.3 / §3.3a`。
* **结论**：✅。

### S33　`async fn` 将视图写入 `mut h: Holder`，调用方拿到冷 `Fiber` 后未 `.await` 或在 `.await` 处合并
```jenny fragment
async fn async_stash(mut h: Holder, s: str) -> void {
    h.s = s
}
```
* **逐语句状态**：
  1. 调用 `val fut = async_stash(mut h, t.as_str())` 时：`mut h` 与 `t.as_str()` 均为 `fut` 的借用实参（`core/03 §1.1`），在 `fut` 存活期间 `h` 与 `t` 均被 `fut` 冻结（`E0202`）；
  2. 在 `fut.await` 处，`Origin(h)` 合并入 `{t}`；若 `fut` 未 `.await` 即在首步前被取消/丢弃，冷帧取消写回原 `h` 值（或合并 `{t}`），安全。
* **适用条文**：`core/03 §1.1 / §3.3a`、`next/02 §1.4 (b′)`。
* **结论**：✅。

---

## 交界 10：域结束新顺序 × 防御分支、封闭前追踪中的钩子故障、`@tls` 持 `BumpArena` 与 `gc` 环交叉（S34–S36）

### S34　域结束第 2.2 步（封闭前后备追踪）中，环内对象的非 `gc` 包装字段钩子发生可恢复故障
```jenny fragment
// 正常域结束走到第 2.2 步封闭前后备追踪时，W 中对象的 FileWrap.drop 触发 DIVIDE_BY_ZERO
```
* **逐语句状态**：
  1. 按 `next/03 §12` 序言与 `next/02 §11.3` 第 6 步，正常域结束从该点起转为同一域的**故障拆除**；
  2. 完成当前对象剩余字段析构与第 2.2 步剩余白对象清扫（期间再发生可恢复故障即 `FAULT_DURING_TEARDOWN`）；
  3. 继续执行第 2.3 步（逆序析构并逐项封闭 `@tls static`）及第 3–7 步，最后向监督者报告 `DIVIDE_BY_ZERO`。
* **适用条文**：`next/03 §12`、`next/02 §11.3` 第 4、6 步。
* **结论**：✅。

### S35　`@tls static` 持有 `BumpArena`，同时某不可达 `gc` 环持有指向该 `BumpArena` 的 `arena Node` 胖指针
```jenny fragment
@tls static DOC_ARENA: BumpArena = BumpArena.new(4096)
// 某 gc 环持有从 DOC_ARENA 分配的不带品牌 arena Node
```
* **逐语句状态**：
  1. `gc` 环不含用户 `drop` 钩子（`E0213`），且其非 `gc` 字段的钩子即使在第 2.2 步读取 `arena Node`（调用 `.get()?`），此时第 2.3 步尚未执行，`DOC_ARENA` 仍然存活，`.get()?` 安全成功；
  2. 若该 `gc` 环本身挂在另一个 `@tls static` 上、留到第 5 步最终清扫才回收，此时 `DOC_ARENA` 已在第 2.3 步析构（`table[idx].gen++` 且释放块），但第 7 步前 arena 表仍在，第 5 步中任何对 `arena Node` 的 `.get()` 见到 `gen` 失配安全返回 `Err(ArenaError.Invalid)`！
* **适用条文**：`next/03 §12` 第 2.2、2.3、5、7 步、`next/04 §2 / §4.1`。
* **结论**：✅（第 7 步释放 arena 表的设计在此交叉场景下完全自洽）。

### S36　防御分支：假设阶段 4 FFI 路径导致第 2.1 步句柄表有跳过项，且跳过项载荷持有 `gc` 对象与 `BumpArena`
```jenny fragment
// 防御分支下表项 H (borrow != 0) 被跳过，H 持有 gc Node A 与 BumpArena B
```
* **逐语句状态**：第 2.1 步记录轻微级 `HANDLE_DESTROY_WITH_LIVE_GUARD` 并保留句柄表；第 3 步保留该句柄表的复合根；第 5 步从该复合根标记 `A` 不进 `W`；第 7 步见被保留对象可达 `BumpArena B`，将 arena 表随句柄表一同保留到进程结束，无 UAF。
* **适用条文**：`next/03 §12` 第 2.1、3、5、7 步。
* **结论**：✅。

---

## 交界 11：故障归级新顺序 × 全部 20 个故障名逐个归级核对（S37–S39）

### S37　全部 14 个现行/vNext 生效故障名按 `core/04 §7.3` 三步算法逐项推导与 `next/08 §4` 对照

| # | 故障名 | 步骤 1：运行时不变式可能已破？ | 步骤 2：仅损失资源、存活值语义不受影响？ | 步骤 3：有隔离单元可恢复 / 无则致命 | `next/08 §4` 登记级别 | 一致性 |
| :-: | :--- | :-: | :-: | :-: | :-: | :-: |
| 1 | `OUT_OF_MEMORY` | 是（分配器进程共享，暂定） | — | — | 致命 | ✅ |
| 2 | `STACK_OVERFLOW` | 是（硬件调用栈耗尽，暂定） | — | — | 致命 | ✅ |
| 3 | `FAULT_DURING_TEARDOWN` | 是（拆除中途再故障，无法二次隔离） | — | — | 致命 | ✅ |
| 4 | `DOMAIN_SEALED_ACCESS` | 是（发生在域销毁路径上，无法再隔离） | — | — | 致命 | ✅ |
| 5 | `HANDLE_POOL_DESTROYING` | 是（发生在句柄表销毁路径上） | — | — | 致命 | ✅ |
| 6 | `REFCOUNT_SATURATED` | 否（饱和区不回绕） | **是**（仅对象不经 RC 释放） | — | 轻微 | ✅ |
| 7 | `HANDLE_DESTROY_WITH_LIVE_GUARD` | 否（表与对象保留） | **是**（仅跳过项泄漏） | — | 轻微 | ✅ |
| 8 | `RUNTIME_BORROW_VIOLATION` | 否（破坏前拦截） | 否 | **可恢复** | 可恢复 | ✅ |
| 9 | `BORROW_COUNT_OVERFLOW` | 否（递增前拦截） | 否 | **可恢复** | 可恢复 | ✅ |
| 10 | `INTEGER_OVERFLOW` | 否 | 否 | **可恢复** | 可恢复 | ✅ |
| 11 | `DIVIDE_BY_ZERO` | 否 | 否 | **可恢复** | 可恢复 | ✅ |
| 12 | `INDEX_OUT_OF_BOUNDS` | 否 | 否 | **可恢复** | 可恢复 | ✅ |
| 13 | `CONTRACT_VIOLATION` | 否 | 否 | **可恢复** | 可恢复 | ✅ |
| 14 | `STACK_ALLOC_BAD_LENGTH` | 否（分配前拦截） | 否 | **可恢复** | 可恢复 | ✅ |

* **退役的 6 个故障名**：`HANDLE_BORROW_VIOLATION`、`HANDLE_STALE_RELEASE`、`HANDLE_STALE_INVALIDATE`、`ARENA_STALE_ACCESS`、`ARENA_BORROW_VIOLATION`、`STACK_ALLOC_FAILED` 级别均为 `—`（状态 `退役`），合计 20 个故障名 100% 吻合。
* **适用条文**：`core/04 §7.3–§7.5`、`next/08 §4`。
* **结论**：✅。

### S38　开发配置（`panic = abort`）与生产配置（`panic = contain`）在三种级别下的处置一致性
```jenny fragment
// 对比致命、可恢复、轻微三类故障在 abort 与 contain 下的行为
```
* **逐语句状态**：致命在两配置下均终止进程；轻微在两配置下均只记诊断继续执行；可恢复在 `abort`（及 MVP / 根域）下第一现场终止，在 `contain` 非根单元下拆除单元并报监督者。
* **适用条文**：`core/04 §7.2 / §7.4`。
* **结论**：✅。

### S39　拆除中三类故障并发/先后触发的故障名决议
```jenny fragment
// 拆除中先触发 REFCOUNT_SATURATED（轻微），随后触发 INDEX_OUT_OF_BOUNDS（可恢复 -> FAULT_DURING_TEARDOWN）
```
* **逐语句状态**：`REFCOUNT_SATURATED` 记录诊断事件后继续拆除；随后的 `INDEX_OUT_OF_BOUNDS` 升格为 `FAULT_DURING_TEARDOWN`（附原名 `INDEX_OUT_OF_BOUNDS`）终止进程。
* **适用条文**：`core/04 §7.6`、`next/02 §11.3` 第 4 步。
* **结论**：✅。

---

## 交界 12：`heap dyn` 消费 thunk × 方法内故障（壳已释放、pointee 已移入）、含 `gc` 的 pointee、`own` 向下转型后的 `else` 分支（S40–S42）

### S40　`heap dyn` 的 `own self` 虚调用进入具体方法后发生可恢复故障
```jenny fragment
impl Action {
    fn run_once(own self) -> i64 {
        val _ = 1 / 0
        return 1
    }
}
fn invoke(own a: heap dyn Runnable) -> i64 {
    return a.run_once()
}
```
* **逐语句状态**：
  1. `a.run_once()` 调用消费 thunk：先将 `Action` 按位移入 `run_once` 的按值 `self` 形参，**立即释放 `a` 的原生堆壳**，并将调用方 `a` 置 `Moved`（栈槽置 NULL）；
  2. 进入 `Action.run_once` 后触发 `DIVIDE_BY_ZERO` 故障；
  3. 栈展开：在 `run_once` 帧内按 LIFO 析构按值形参 `self: Action`（析构其内部字段，不涉及外层已释放堆壳）；回到 `invoke` 帧时 `σ(a) == Moved`，跳过 `a`！
  4. 结果：堆壳在 thunk 中释放 1 次，`Action` 内容在 `run_once` 展开中析构 1 次，**零二次释放、零内存泄漏**。
* **适用条文**：`next/01 §2.2`（`heap dyn` 的消费路径第 1 条）、`core/02 §3.2`。
* **结论**：✅。

### S41　`heap dyn` 的 pointee 含强 `gc` 字段（`Link { next: gc Node }`）：调用 `own self` 虚方法或 `is Link(own b)` 向下转型
```jenny fragment
struct Link { next: gc Node }
impl Runnable for Link {
    fn run_once(own self) -> i64 {
        return self.next.id
    } // 函数出口合成析构对 self.next 执行 release (rc--)
}
```
* **逐语句状态**：
  1. `a: heap dyn Runnable` 在栈上登记为复合根；
  2. 调用 `a.run_once()` 时，调用点 `σ(a) = Moved` 并摘除 `a` 的复合根；thunk 将 `Link`（含 8B `next: gc Node` 指针，`rc` 不变）按位移入 `run_once` 的 `self`（`self.next` 由 `run_once` 帧的影子槽接管根登记），释放 `Link` 原生堆壳；
  3. `run_once` 退出时合成析构对 `self.next` 执行恰好一次 `jn_gc_release`。
* **适用条文**：`next/01 §2.2`、`next/03 §3.1 / §4.1`。
* **结论**：✅。

### S42　`if x is Button(own b)`（`x: heap dyn Drawable`）匹配失败走 `else` 分支，且 `else` 分支内发生故障或正常结束
```jenny fragment
fn handle_dyn(own x: heap dyn Drawable) -> i64 {
    if x is Button(own b) {
        return b.width
    } else {
        val y: i64 = may_fault()
        return y
    }
}
```
* **逐语句状态**：
  1. 运行期比较 `x.vtable->type_id != TYPE_ID_Button`，进入 `else` 分支，此时 `x` 未被消费（`σ(x) == Alive`）；
  2. 若 `may_fault()` 正常返回：在 `else` 分支末尾由 φ-Join 补齐的 `drop x` 经 `x.vtable->drop_fn` 析构 pointee 并释放堆壳；
  3. 若 `may_fault()` 触发可恢复故障：栈展开见 `else` 分支内 `σ(x) == Alive`，同样经 `x.vtable->drop_fn` 析构并释放 `x` 恰好一次。
* **适用条文**：`next/01 §2.3` 第 2 条、`core/02 §3.1` 第 6 条。
* **结论**：✅。
