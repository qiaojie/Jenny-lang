# B 线独立复验 · W7：`guard` 与非树存储（RISK-1 专项，next/05 §5.3）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**18 个场景**（计划下限 15）
> **缺陷统计**：**0 🔴 / 0 🟠 / 0 🟡**
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

本包未发现新缺陷。`next/05 §5.3` 的 `ContainsGuard(T)` 结构归纳 + 擦除点拦截 + 非树宿主禁令（`E0335`）对所有直接、间接、容器、泛型、通道、擦除、闭包绕过路径均实现了编译期静态封锁。

---

## 1. 直接与嵌套非树宿主拦截（S01–S06）

### S01　句柄载荷直接持有 `borrow T` 或 `borrow(mut) T`（原无环顺序依赖泄漏场景）
```jenny fragment
struct Holder { g: borrow Target }
// val h = new handle Holder { g: own t_handle.get()? }
```
* **逐语句状态**：`ContainsGuard(Holder) == true`；`new handle Holder`（及类型良构检查）命中非树宿主禁令，编译期报 `E0335_GUARD_IN_NON_TREE_STORAGE`，`@safe` 不豁免。
* **适用条文**：`next/05 §5.3`、`core/00 §4.1`。
* **结论**：✅（C-27 无环泄漏路径在构造点静态消除）。

### S02　`gc` 对象直接持有 `borrow T`（原 `handle ↔ gc` 跨存储死锁环场景）
```jenny fragment
struct GcNode { saved: borrow Host }
// val n = new gc GcNode { saved: own h.get()? }
```
* **逐语句状态**：`ContainsGuard(GcNode) == true`；`new gc GcNode` 编译期报 `E0335`，`handle -> gc -> borrow -> handle` 跨存储环无法构造。
* **适用条文**：`next/05 §5.3`、`core/00 §4.1`。
* **结论**：✅。

### S03　`@tls static` 持有 `borrow T` 或 `Option<borrow T>` / `Vec<borrow T>`
```jenny fragment
@tls static STASH: Vec<borrow Target> = Vec.new()
```
* **逐语句状态**：按类型实参归纳，`ContainsGuard(Vec<borrow Target>) == true`；`@tls static` 命中非树宿主禁令，报 `E0335`。
* **适用条文**：`next/05 §5.3`、`core/00 §4.1`。
* **结论**：✅（C-28 已统一闭合）。

### S04　`shared(mutex) T` 持有 `borrow U`：双重拦截（`E0704` + `E0335`）
```jenny fragment
struct SharedBox { g: borrow Target }
// new shared(mutex) SharedBox { g: own g }
```
* **逐语句状态**：`borrow Target` 为 `¬Send`（报 `E0704`），同时 `ContainsGuard(SharedBox) == true`（`next/05 §5.3` 重申 `E0335`）。
* **适用条文**：`next/02 §5.1`、`next/05 §5.3`。
* **结论**：✅。

### S05　经多层独占包装绕过尝试：`gc` 对象持有 `heap Box<Vec<Option<(i64, borrow Target)>>>`
```jenny fragment
struct DeepWrap {
    inner: heap Vec<(i64, borrow? Target)>
}
// new gc DeepWrap { ... }
```
* **逐语句状态**：`ContainsGuard` 对元组、`T?`、`Vec<U>`、`heap V`、`struct` 全链路递归归纳，`ContainsGuard(DeepWrap) == true`，报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S06　经 `SlotBuf<borrow T>` 或 `SlotPut<borrow T>` 绕过尝试
```jenny fragment
struct PoolInGc {
    slots: SlotBuf<borrow Target>
    last_res: SlotPut<borrow Target>
}
// new gc PoolInGc { ... }
```
* **逐语句状态**：`SlotBuf<U>` 与 `SlotPut<U>` 均为带类型实参的类型构造，`ContainsGuard` 按类型实参归纳为真，装入 `gc` 或句柄载荷报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

---

## 2. 通道、完成槽、泛型与擦除绕过尝试（S07–S13）

### S07　对抗尝试：将 `LocalReceiver<borrow Target>` 存入 `gc` 对象或句柄载荷，再经通道把 guard 送入
```jenny fragment
struct ChannelStash {
    rx: LocalReceiver<borrow Target>
}
// val g = new gc ChannelStash { rx: own rx }
```
* **逐语句状态**：`next/05 §5.3` 规定“一切带类型实参的类型按类型实参归纳，例如……`LocalChannel<U>`、`CompletionFuture<U, E>` / `CompletionSender<U, E>`”；故 `ContainsGuard(LocalReceiver<borrow Target>) == true`，`ChannelStash` 进入 `gc` 或句柄载荷直接报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅（通道藏匿绕过路径被封死）。

### S08　对抗尝试：将 `CompletionFuture<borrow Target, E>` 存入 `gc` 对象或句柄载荷
```jenny fragment
struct FutureStash {
    fut: CompletionFuture<borrow Target, AnyError>
}
// new handle FutureStash { fut: own fut }
```
* **逐语句状态**：`ContainsGuard(CompletionFuture<borrow Target, AnyError>) == true`，报 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S09　对抗尝试：经无约束泛型函数 `<T>` 将 `borrow Target` 装入 `gc Wrapper<T>` 或 `handle Wrapper<T>`
```jenny fragment
struct Wrapper<T> { val: T }
fn hide_in_gc<T>(own x: T) -> gc Wrapper<T> {
    return new gc Wrapper<T> { val: own x }
}
// hide_in_gc(own h.get()?)
```
* **逐语句状态**：`ContainsGuard` 列入 `next/01 §4.1 K1` 第 4 条“实例化后检查的类型良构谓词”；无论是单态化还是字典传递模式，在调用点以 `T := borrow Target` 实例化 `hide_in_gc` 时，对 `Wrapper<borrow Target>` 复检 `ContainsGuard` 为真，在实例化点报 `E0335`。
* **适用条文**：`next/05 §5.3`、`next/01 §4.1 K1` 第 4 条。
* **结论**：✅。

### S10　对抗尝试：将含 `borrow Target` 的结构体擦除为 `heap dyn Trait`，再存入 `gc` 对象
```jenny fragment
struct SneakyDrawable { g: borrow Target }
impl Drawable for SneakyDrawable { fn draw(self) -> i64 { return 0 } }

fn erase_and_store(own g: borrow Target) -> gc SceneNode {
    val d: heap dyn Drawable = new heap SneakyDrawable { g: own g }
    return new gc SceneNode { widget: own d }
}
```
* **逐语句状态**：在 `val d: heap dyn Drawable = new heap SneakyDrawable { ... }` 的擦除点，编译器已知具体类型 `SneakyDrawable` 满足 `ContainsGuard(SneakyDrawable) == true`，直接报 `E0335`。
* **适用条文**：`next/05 §5.3`（擦除点拒绝）、`next/01 §2.1`。
* **结论**：✅。

### S11　对抗尝试：将含 `borrow Target` 的结构体擦除为 `gc dyn Trait`
```jenny fragment
// val d: gc dyn Drawable = new gc SneakyDrawable { g: own g }
```
* **逐语句状态**：`new gc SneakyDrawable` 构造点与 `gc dyn` 擦除点双重命中 `E0335`。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S12　对抗尝试：用 `heap fn` 或 `gc fn` 闭包捕获 `borrow Target`，再把闭包存入 `gc` 对象
```jenny fragment
// val cb: heap fn() -> i64 = new heap fn[own g]() -> i64 { return g.id }
```
* **逐语句状态**：构造 `heap fn` / `gc fn` 时，捕获项 `g: borrow Target` 满足 `ContainsGuard`，在闭包擦除构造点直接报 `E0335`。
* **适用条文**：`next/05 §5.3`（擦除点拒绝）。
* **结论**：✅。

### S13　泛型函数内构造 `heap dyn Trait`：定义处与实例化处检查
```jenny fragment
fn to_dyn<T: Drawable>(own x: T) -> heap dyn Drawable {
    return new heap own x
}
// to_dyn(own SneakyDrawable { g: own g })
```
* **逐语句状态**：`ContainsGuard` 在实例化点复检 `T := SneakyDrawable`，报 `E0335`。
* **适用条文**：`next/05 §5.3`、`next/01 §4.1 K1` 第 4 条。
* **结论**：✅。

---

## 3. 合法逃逸路径保留与域结束计数为零不变量验证（S14–S18）

### S14　合法路径 ①：函数返回 `borrow T`（带 `@safe` 申明）
```jenny fragment
@safe("调用方在使用完后立即释放返回的守卫")
fn checkout(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?
}
```
* **逐语句状态**：函数返回值属于帧间树形传递，不在非树宿主之列，带 `@safe("...")` 合法通过。
* **适用条文**：`next/05 §5.2–§5.3`。
* **结论**：✅。

### S15　合法路径 ②：帧拥有的独占 `heap` 树与局部 `Vec<borrow T>` 批量借用（带 `@safe`）
```jenny fragment
@safe("局部批次借用，函数返回前随 Vec 统一析构解锁")
fn batch_checkout(h1: handle Session, h2: handle Session) -> i64 ! HandleError {
    var batch: Vec<borrow Session> = Vec.new()
    batch.push(own h1.get()?)
    batch.push(own h2.get()?)
    return batch.len()
}
```
* **逐语句状态**：`batch` 是栈帧局部独占拥有的 `Vec`，在函数出口按 LIFO 逐元素析构解锁，合法。
* **适用条文**：`next/05 §5.3`。
* **结论**：✅。

### S16　合法路径 ③：栈闭包捕获 `borrow T` 与 `Fiber` 帧内跨 `.await`（带 `@safe`）
```jenny fragment
@safe("守卫随本纤程帧存活，不进入非树宿主")
async fn hold_across_await(h: handle Session) -> i64 ! HandleError {
    val g: borrow Session = h.get()?
    io.tick().await
    return g.user_id
}
```
* **逐语句状态**：`g` 留在异步帧局部中，纤程在第 1 步终止时析构 `g` 解锁，合法。
* **适用条文**：`next/05 §5.2–§5.3`。
* **结论**：✅。

### S17　合法路径 ④：`FiberLocal` 持有 `borrow T` 在域结束第 1 步随纤程析构
```jenny fragment
// 纤程将 guard 存入自身 FiberLocal；域结束第 1 步先终止全部纤程并逆序析构 FiberLocal
```
* **逐语句状态**：`next/03 §12` 第 1 步在进入第 2.1 步句柄表 `Destroying` 之前已析构全部纤程帧局部与 `FiberLocal`，故 `FiberLocal` 中的 guard 在第 1 步即已解锁，不影响第 2.1 步句柄表计数必为 0 的性质。
* **适用条文**：`next/05 §5.3`、`next/03 §12` 第 1–2 步。
* **结论**：✅。

### S18　域结束第 2.1 步句柄表计数恒为 0 的完备性归纳证明
```jenny fragment
// 域结束进入 next/03 §12 第 2.1 步时，任意句柄表项 E 的 borrow 计数必为 0
```
* **逐语句状态**：
  1. 域内所有可能持有值的宿主集合为：{栈帧局部、异步帧局部、`FiberLocal`、句柄载荷、`gc` 对象、`@tls static`、arena 对象、全局 `static`、`shared` 载荷}；
  2. 前三者（栈帧、异步帧、`FiberLocal`）已在第 1 步全部析构完毕；
  3. 后六者中：句柄载荷、`gc` 对象、`@tls static`、`shared` 载荷被 `E0335`（`ContainsGuard`）静态禁止含 guard；arena 对象被 `E0327`（`ArenaStorable`）禁止；全局 `static` 被 `E0704` 禁止；
  4. 且在第 2.1 步句柄表升序析构期间，载荷的 `drop` 钩子即使对尚未处理的表项调用 `get()` 产生临时 guard，由于钩子同步返回（`E0222` 禁挂起）且无法将 guard 存入 `gc` / 句柄载荷 / `@tls`（`E0335`），该临时 guard 必在钩子返回前析构解锁；
  5. 因此，第 2.1 步处理每个表项时其 `borrow` 计数恒为 `0`，`HANDLE_DESTROY_WITH_LIVE_GUARD` 在合法安全代码中确属不可达防御分支。
* **适用条文**：`next/05 §2.2.1 / §5.3`、`next/03 §12`。
* **结论**：✅。
