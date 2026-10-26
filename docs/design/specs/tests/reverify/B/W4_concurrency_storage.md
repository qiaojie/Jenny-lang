# B 线独立复验 · W4：并发 × 存储（next/02 × 各域）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**32 个场景**（计划下限 30）+ `Send` / `Sync` 判定表 19 行逐行复核
> **缺陷统计**：**0 🔴 / 1 🟠 / 0 🟡**（`B-W4/D-1` 🟠；另有跨卷 🔴 `B-W1/D-2` 在 W1 主记，本卷 S28 关联）
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

| 编号 | 级别 | 位置 | 摘要 |
| :-: | :-: | :--- | :--- |
| **B-W4/D-1** | 🟠 | `next/02 §1.4 (b)`、`next/02 §11.3` 第 1 步、`next/03 §8.6`、`core/03 §1.1` | 纤程取消步进 `§1.4 (b)` 与故障展开 `§11.3` 第 1 步只规定“析构 `NeedsDrop` 局部；guard 析构照常解锁计数”，未规定跨挂起点或冷 `Fiber` 实参持有的**非 `NeedsDrop` 动态借用登记**（`arena` 派生视图/借用绑定的域读者计数、`gc` 访问独占登记、投影 `gc` 借用的 GC-6 临时计数）在纤程取消、故障展开或未启动冷 `Fiber` 丢弃时的释放职责。若漏释放，同域存活的 `gc` 对象将残留永久读锁（后续写入误触发 `RUNTIME_BORROW_VIOLATION`），或 `arena` 待释放块永久泄漏 |

---

## 1. `Send` / `Sync` 封闭判定表逐行复核

| 行 | 类型构造 | `Send` | `Sync` | 复核结论 |
| :-: | :--- | :-: | :-: | :--- |
| 1 | 标量、`bool`、`char`、`literal`、`String`（`rc` 原子，`hash_cache` relaxed 原子） | ✅ | ✅ | ✅ C-11 已闭合 |
| 2 | 视图：`str`、`[]T`、`fn(A)->B`、栈 `dyn`、含视图聚合 | ❌ | ❌ | ✅ |
| 3 | 域绑定：`gc` 族、`handle`、`borrow`、`arena` 族、`BumpArena` | ❌ | ❌ | ✅ |
| 4 | `raw U` | ❌ | ❌ | ✅ |
| 5 | `heap U` / `heap? U` | `Send(U)` | `Sync(U)` | ✅ |
| 6 | 聚合与和类型：`struct`/`enum`/元组/`[N]T`/`T?`/`T!E`/`error` | 全成员 `Send` | 全成员 `Sync` | ✅ |
| 7 | `shared(readonly)` / `shared(rwlock)` 及 `weak` | `Send(U) ∧ Sync(U)` | 同左 | ✅ |
| 7′ | `shared(mutex)` 及 `weak` | `Send(U)` | 同左 | ✅ |
| 7″ | `shared(atomic)` 及 `weak` | ✅ | ✅ | ✅ |
| 8 | 标准库白盒容器：`Vec` / `SlotBuf` / `VecDeque` / `HashMap` / `LruCache` | 按类型实参 `Send` | 按类型实参 `Sync` | ✅ |
| 9 | 擦除类型：`heap fn` / `heap dyn` | 默认 ❌，内建入口构造点逐项查 `Send` | ❌ | ✅ |
| 10 | `Fiber<T ! E>` | 零借用豁免时 `Send(Frame)` | ❌ | ⚠️ 见 `B-W1/D-2`（返回视图的 `arena` 形参漏计） |
| 11 | `AnyError` | ✅ | ✅ | ✅ |
| 12 | 泛型形参 `T` | 仅声明 `T: Send` | 仅声明 `T: Sync` | ✅ |
| 13 | `FiberScope` | 不可持有 | — | ✅ |
| 14 | `CompletionSender` / `CompletionFuture` / `Sender` / `Receiver` | 按类型实参 `Send` | ❌ | ⚠️ `CompletionFuture` 经 `spawn_local` 创建时未禁视图 `T`（见 `B-W1/D-2`） |
| 14′ | `LocalSender` / `LocalReceiver` | ❌ | ❌ | ✅ |
| 15 | `SyncContext` / `WorkPool` | ✅ | ✅ | ✅ |

---

## 2. 投递入口、跨线程同步与存储域交互场景（S01–S32）

### S01　`String` 跨线程只读共享：两个 `spawn_parallel` 子任务并发首次调用 `s.hash()`
```jenny fragment
async fn hash_both(s: String) -> void ! AnyError {
    fiber.scope(fn[s](mut scope: FiberScope) -> void ! AnyError {
        scope.spawn_parallel(fn[s]() -> void ! AnyError { val _ = s.hash() })?
        scope.spawn_parallel(fn[s]() -> void ! AnyError { val _ = s.hash() })?
    }).await?
}
```
* **逐语句状态**：`s: String` 满足 `Sync`；两个并行子任务在 `0b01` 态母串头部的 `hash_cache` 上以 relaxed 原子操作读取和幂等写入同一非零哈希值，无语言级数据竞争。
* **适用条文**：`core/01 §3.2`、`next/02 §4 / §5.1`。
* **结论**：✅（C-11 已闭合）。

### S02　`shared(mutex, weak)` 的 `upgrade()` 与最后一次强引用释放并发竞态
```jenny fragment
// 线程 1 执行 drop s（strong_rc: 1 -> 0）；线程 2 同时执行 w.upgrade()
```
* **逐语句状态**：
  1. `drop s` 将 `strong_rc` 原子减至 `0` 为对象死亡线性化点；
  2. `w.upgrade()` 执行 CAS 条件递增：若在线性化点之前 CAS 成功（`1 -> 2`），则线程 1 随后减至 `1` 不析构；若在线性化点之后读到 `0` 或 CAS 失败重读到 `0`，则 `upgrade()` 返回 `null`，绝不复活已开始析构的载荷。
* **适用条文**：`next/02 §6.5`。
* **结论**：✅（C-12 已闭合）。

### S03　`shared` 的 `is_alive()` 探测结果不作后续 `upgrade()` 保证
```jenny fragment
if w.is_alive() {
    if w.upgrade() is some(s) {
        use_shared(s)
    }
}
```
* **逐语句状态**：`is_alive()` 仅做瞬时探测，返回类型 `shared(m)? T` 强制调用方对 `w.upgrade()` 做可空窄化，无 TOCTOU 漏洞。
* **适用条文**：`next/02 §6.5`。
* **结论**：✅。

### S04　WorkStealing 任务内使用 `rcheck(v)`：每 worker 一张侧表
```jenny fragment
async fn worker_job(own v: Vec<Session>) -> i64 {
    rcheck(v) {
        val g: borrow Session = v[0]
        return g.user_id
    }
}
```
* **逐语句状态**：`worker_job` 无 `AllocGC` / `AllocHandle` / `AccessDomainLocal`，可投递至 `WorkPool.spawn_parallel`；`g: borrow Session` 为 `¬Send`，不跨 `.await`，在当前 worker 的运行期借用侧表（载体 a）上登记与注销，任务结束时侧表条目必为空。
* **适用条文**：`next/05 §7`、`next/02 §2.3`。
* **结论**：✅（C-34 已闭合）。

### S05　两个 `spawn_parallel` 子任务同时对只读借用的同一 `Vec<Session>` 执行 `rcheck(v)`
```jenny fragment
async fn par_rcheck(v: Vec<Session>) -> void ! AnyError {
    fiber.scope(fn[v](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[v]() -> void ! AnyError {
            rcheck(v) { val g = v[0]; print(g.user_id) }
        })?
        s.spawn_parallel(fn[v]() -> void ! AnyError {
            rcheck(v) { val g = v[0]; print(g.user_id) }
        })?
    }).await?
}
```
* **逐语句状态**：跨线程只读共享对象固定采用载体 (a) 每 worker 私有侧表（不使用非原子对象头计数字载体 b），两个 worker 各自在自己的侧表中非原子增减，无跨线程数据竞争；且 `v` 在 `fiber.scope` 期间被父帧只读锁定，无写端冲突。
* **适用条文**：`next/05 §7`（WorkStealing 与跨线程只读共享）。
* **结论**：✅。

### S06　WorkStealing 任务内调用 `FiberScope.spawn_local` 被 `AccessDomainLocal` 静态拦截
```jenny fragment
async fn bad_worker() -> void ! AnyError {
    fiber.scope(fn(mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn() -> void ! AnyError { })
    }).await?
}
// pool.spawn_parallel(own bad_worker())
```
* **逐语句状态**：`s.spawn_local` 产生推导事实 `AccessDomainLocal`；在 `pool.spawn_parallel(own bad_worker())` 投递入口处命中 `WorkStealing` 禁令，编译期报 `E0704`。
* **适用条文**：`next/02 §2.1 / §2.3 / §4`。
* **结论**：✅（C-35 已闭合）。

### S07　WorkStealing 任务内直接调用 `fiber.spawn_local` 或 `fiber.current_context()`
```jenny fragment
// 在 WorkStealing worker 上调用 fiber.current_context()
```
* **逐语句状态**：非结构化入口有 `! TaskError` 错误通道，在无堆域的 worker 上运行期返回 `Err(TaskError.NoContext)`。
* **适用条文**：`next/02 §2.3`。
* **结论**：✅。

### S08　`FiberScope.spawn_parallel` 与 `spawn_local` 的 `fn[own p]` 捕获受控例外
```jenny fragment
async fn move_into_subtask(own pkt: heap Packet) -> void ! AnyError {
    var slot: heap? Packet = own pkt
    fiber.scope(fn[mut slot](mut s: FiberScope) -> void ! AnyError {
        if slot.take() is some(own p) {
            s.spawn_parallel(fn[own p]() -> void ! AnyError { consume(own p) })?
        }
    }).await?
}
```
* **逐语句状态**：`fn[own p]` 直接作为 `s.spawn_parallel` 的闭包字面量实参，命中 `next/00 §6.1` 受控例外；`p: heap Packet` 满足 `Send`，环境随投递移入子任务帧，`σ(p) = Moved`。
* **适用条文**：`next/00 §6.1`、`next/02 §4` 规则 4.3 / 规则 5。
* **结论**：✅（C-36 已闭合）。

### S09　普通栈闭包写 `fn[own p]` 仍被门禁拦截
```jenny fragment
val c = fn[own pkt]() -> void { consume(own pkt) }
```
* **逐语句状态**：不处于 `FiberScope.spawn_local` / `spawn_parallel` 直接实参位置，维持 deferred（`E0109`）。
* **适用条文**：`next/00 §6.1`。
* **结论**：✅。

### S10　`FiberScope.spawn_parallel` 试图 `own` 捕获 `gc Node` 或只读捕获 `¬Sync` 类型
```jenny fragment
s.spawn_parallel(fn[own gc_node]() -> void ! AnyError { })?
```
* **逐语句状态**：`gc Node` 为 `¬Send`，`spawn_parallel` 检查 `own` 捕获项 `Send` 失败，报 `E0704`。
* **适用条文**：`next/02 §4` 规则 5、`next/02 §5.1`。
* **结论**：✅。

### S11　`FiberScope.spawn_parallel` 试图 `mut` 捕获外层变量
```jenny fragment
var total: i64 = 0
fiber.scope(fn[mut total](mut s: FiberScope) -> void ! AnyError {
    s.spawn_parallel(fn[mut total]() -> void ! AnyError { total += 1 })?
}).await?
```
* **逐语句状态**：`spawn_parallel` 禁止 `mut` 捕获，报 `E0704`。
* **适用条文**：`next/02 §4` 规则 5。
* **结论**：✅。

### S12　`FiberScope.spawn_local` 实参非闭包字面量报 `E0224`
```jenny fragment
fn register(mut s: FiberScope, cb: fn() -> void ! AnyError) -> void {
    s.spawn_local(cb)
}
```
* **逐语句状态**：`cb` 为函数接口形参而非闭包字面量，无法静态验证其捕获项的 Origin 是否在 `fiber.scope` 之外，报 `E0224_SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL`。
* **适用条文**：`next/02 §4` 规则 4.3。
* **结论**：✅。

### S13　`FiberScope.spawn_local` 捕获 `fiber.scope` 内部短命局部变量报 `E0203` / `E0205`
```jenny fragment
fiber.scope(fn(mut s: FiberScope) -> void ! AnyError {
    val inner_str: String = String.from_str("temp")
    s.spawn_local(fn[inner_str]() -> void ! AnyError { print(inner_str) })
}).await?
```
* **逐语句状态**：`inner_str` 声明在 `fiber.scope` 的 `body` 闭包内（在 `body` 同步返回时即先于子任务汇合点析构），违反“捕获项 Origin 须位于 `fiber.scope` 调用之外”，编译期拒绝。
* **适用条文**：`core/03 §1.1`、`next/02 §4` 规则 4.2。
* **结论**：✅。

### S14　持有活跃 `fiber.scope` 的父帧在调用期间固定不搬移，子任务安全借用父帧局部
```jenny fragment
async fn parent() -> void ! AnyError {
    val data: Vec<i64> = Vec.new()
    fiber.scope(fn[data](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[data]() -> void ! AnyError { print(data.len()) })
    }).await?
}
```
* **逐语句状态**：`parent` 的帧在 `fiber.scope(...).await` 期间被运行时固定不搬移，且若 `parent` 被取消或故障展开，必先在 `(a′)` 等待子任务全部终止后才进入 `(b)` 析构 `data`。
* **适用条文**：`next/02 §1.3 / §1.4 (a′) / §4`。
* **结论**：✅。

### S15　`async fn` 内局部 `String` / 定长数组 / >16B 值结构体的视图跨 `.await` 报 `E0712`
```jenny fragment
async fn bad_frame_view() -> i64 {
    val s: String = String.from_str("abc")
    val v: str = s.as_str()
    io.tick().await
    return v.len()
}
```
* **逐语句状态**：`v` 的 `Origin` 含本帧内的 `String` 局部 `s` 且 `Live(v)` 跨越 `.await`，不论 `s` 运行期是否为字面量或堆态，一律静态报 `E0712_FRAME_VIEW_ACROSS_AWAIT`。
* **适用条文**：`next/02 §1.3` 保障一。
* **结论**：✅。

### S16　`async fn` 中按值搬入帧的形参（`String`、>16B 值、`mut` 形参）派生视图禁止返回（`E0207`）
```jenny fragment
async fn bad_ret_view(mut buf: Vec<u8>) -> []u8 {
    io.tick().await
    return buf.as_slice()
}
```
* **逐语句状态**：`async fn` 的 `mut` 形参按值搬入被调帧、在出口写回调用方；不计入 `core/03 §3.3` 的视图源参数，返回 `buf.as_slice()` 报 `E0207`。
* **适用条文**：`core/03 §3.3`（异步函数的视图源参数）、`next/02 §1.3` 保障二。
* **结论**：✅。

### S17　`async fn` 的 `mut` 形参在正常、错误、取消三类出口均写回（本域故障拆除除外）
```jenny fragment
async fn step_mut(mut count: i64) -> void ! AnyError {
    count += 1
    io.tick().await?
    count += 1
}
```
* **逐语句状态**：
  1. 在 `io.tick().await?` 处若收到错误或被 `ACTION_CANCEL` 取消，先完成帧局部析构 `(b)`，再执行 `(b′)` 将 `count`（已 `+1`）写回调用方位置；
  2. 首步前即被取消的冷帧原样写回初始值，每个 `mut` 形参恰好写回一次；
  3. 仅当整个所属堆域因故障被拆除时跳过写回（调用方位置随同域一起丢弃）。
* **适用条文**：`next/02 §1.3` 保障二、`next/02 §1.4 (b′)`、`next/02 §11.3` 第 2 步。
* **结论**：✅。

### S18　`async fn` 的 `mut` 形参携带视图跨 `.await`：在 `.await` 处合并 Origin（`core/03 §3.3a`）
```jenny fragment
async fn async_set(mut h: Holder, s: str) -> void ! AnyError {
    io.tick().await
    h.s = s
}
```
* **逐语句状态**：调用方执行 `async_set(mut h, t.as_str()).await?` 时，在 `.await` 表达式处将 `Origin(h)` 并入 `{t}`，同时覆盖成功、错误、取消三个写回出口。
* **适用条文**：`core/03 §3.3a` 第 2 条。
* **结论**：✅。

### S19　协议空白（🟠 `B-W4/D-1`）：跨 `.await` 的非 `NeedsDrop` 动态借用（`arena` 读者计数、`gc` 访问登记）在纤程取消时的释放，以及未启动冷 `Fiber` 丢弃时的实参借用注销
```jenny fragment
async fn hold_arena_view(n: arena Node) -> i64 ! ArenaError {
    val s: str = n.get()?.name
    io.tick().await
    return s.len()
}

async fn hold_gc_borrow(g: gc Bag) -> i64 {
    if g.opt is some(b) {
        io.tick().await
        return b.len()
    }
    return 0
}

async fn cold_drop_demo(g: gc Bag) -> void {
    val fut: Fiber<i64> = hold_gc_borrow(g)
    drop fut
}
```
* **逐语句状态**：
  1. **场景 A（`hold_arena_view` 在 `io.tick().await` 处被 `ACTION_CANCEL` 取消）**：`s: str` 持有 `n` 所属 arena 域的读者计数 `borrow = 1`；但 `str` 是视图，**不满足 `NeedsDrop`**；
  2. **场景 B（`hold_gc_borrow` 在 `io.tick().await` 处被取消）**：模式借用绑定 `b` 在 `g` 上登记了 `next/03 §8.6` 的读访问（`JN_GC_FLAG_ACCESSED` + 侧表读计数 `= 1`）；`b` 是借用绑定，并非 owning `NeedsDrop` 变量；
  3. **场景 C（`val fut = async_take_vec(g.items); drop fut`）**：构造冷 `Fiber` `fut` 时借用了 `g.items`（须在 `fut` 存活期持有 `g` 的读访问登记，否则 `fut.await` 期间无保护），随后 `fut` 未经 `.await` 即被 `drop fut` 销毁；
  4. 核对 `next/02 §1.4 (b)` 与 `§11.3` 第 1 步原文：两处均只写“对当前状态所有 `σ(x) = Alive` 的 **`NeedsDrop` 局部**按声明逆序析构；guard 析构照常解锁计数”，未把非 `NeedsDrop` 的 **`arena` 派生借用读者计数、`gc` 访问独占登记、投影 `gc` 借用的 GC-6 临时计数**列入取消步进 `(b)`、故障展开第 1 步及冷 `Fiber` 帧析构的清理义务。
* **适用条文**：`next/02 §1.4 (b)`、`next/02 §11.3` 第 1 步、`next/03 §8.6`、`next/04 §4.2`。
* **结论**：**🟠 `B-W4/D-1`**（须在 `next/02 §1.4 (b)`、`§11.3` 第 1 步及 `core/03 §1.1` 冷 `Fiber` 析构规则中明确：一切活跃的运行期借用登记——含 `arena` 读者计数、`gc` 访问登记与投影 `gc` 临时强计数——随所属作用域退出、纤程取消、故障展开及冷 `Fiber` 销毁按 LIFO 一并释放）。

### S20　`SyncContext.spawn` 投递到 `DeterministicSim`：运行期入队接纳点检查推导集
```jenny fragment
// ctx 实际指向 DeterministicSim 上下文，io_task() 推导集含 IO / FileSystem
val res = ctx.spawn(own io_task())
```
* **逐语句状态**：在入队与首次步进之前，接纳点读取冷 `Fiber` 附带的传递推导集标记，检出 `IO` / `FileSystem`，不入队、不执行、析构冷 `Fiber`，返回 `Err(TaskError.SimForbiddenEffect)`。
* **适用条文**：`next/02 §2.1 / §2.3`。
* **结论**：✅。

### S21　`SyncContext.spawn` 投递到非 sim 的另一 `StrandSerial` 上下文：帧须 `Send`，但允许目标域内 `AllocGC` / `AllocHandle`
```jenny fragment
async fn actor_job(own msg: String) -> i64 {
    val local_gc = new gc Node { id: msg.len() }
    return local_gc.id
}
// ctx.spawn(own actor_job(own m))
```
* **逐语句状态**：调用点打包进冷 `Fiber` 的只有 `msg: String`（`Send`），`local_gc` 不跨越 `.await`（或在目标域创建后始终在同一 `StrandSerial` 堆域内挂起/恢复）；`ctx.spawn` 只查冷帧 `Send`（通过），不拦截 `AllocGC`，任务在目标上下文私有堆域中安全分配 `gc` 对象。
* **适用条文**：`next/02 §2.1 / §2.3`。
* **结论**：✅。

### S22　`StrandSerial` 纤程跨挂起点持有 `gc`、`handle`、`borrow`、`BumpArena`、`arena T` 随域迁移
```jenny fragment
async fn strand_work() -> i64 ! HandleError {
    val g = new gc Node { id: 1 }
    val h = new handle Session { user_id: 2 }
    val guard_s: borrow Session = h.get()?
    io.tick().await
    return g.id + guard_s.user_id
}
```
* **逐语句状态**：`StrandSerial` 同一时刻 `active_running <= 1`，纤程恢复到另一物理线程时，整个 `JnGcHeapDomain`（含 GC 堆、统一句柄表、arena 表、运行期借用侧表、`@tls static`）随 Strand 整体迁移，帧内全部域绑定值保持有效。
* **适用条文**：`next/02 §2.1`、`next/04 §7`、`next/05 §8`。
* **结论**：✅。

### S23　`@tls static` 借用跨 `.await` 报 `E0706`
```jenny fragment
@tls static BUFFER: Vec<i64> = Vec.new()

async fn bad_tls_borrow() -> i64 {
    val sl: []i64 = BUFFER.as_slice()
    io.tick().await
    return sl.len()
}
```
* **逐语句状态**：借用 `@tls static` 的视图跨越 `.await`（挂起期间同域其他纤程可能修改 `@tls static` 内容），编译期报 `E0706_TLS_BORROW_ACROSS_AWAIT`。
* **适用条文**：`next/02 §7.2 / §9`。
* **结论**：✅。

### S24　`ThreadLocal<T>` 试图持有 `gc`、`gc(weak)`、`handle`、`arena` 报 `E0713`
```jenny fragment
// ThreadLocal<gc Node> 或 ThreadLocal<handle Session>
```
* **逐语句状态**：OS 线程局部 `ThreadLocal<T>` 在 `StrandSerial` 迁移物理线程时会与所属堆域脱节；`DomainBound(T)` 为真时编译期报 `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`。
* **适用条文**：`next/02 §7.2`、`next/03 §11` 第 7 条。
* **结论**：✅。

### S25　持锁跨 `.await` 报 `E0705`
```jenny fragment
async fn bad_lock_await(m: shared(mutex) Account) -> void ! SyncError {
    m.lock(fn(mut a: Account) -> void {
        io.tick().await
    })?
}
```
* **逐语句状态**：闭包体内非 `async` 报 `E0701`；若持守卫跨越 `.await` 报 `E0705_LOCK_ACROSS_AWAIT`。
* **适用条文**：`next/02 §8.1 / §9`。
* **结论**：✅。

### S26　`block_on` 在 `async fn` 内重入报 `E0703`
```jenny fragment
async fn bad_reenter() -> void {
    fiber.block_on(other_task())
}
```
* **逐语句状态**：`async fn` 体内出现 `block_on` 静态报 `E0703_REENTRANT_BLOCK_ON`；经间接调用重入时运行期返回 `TaskError.ReentrantBlockOn`。
* **适用条文**：`next/02 §2.2`。
* **结论**：✅。

### S27　`CompletionSender` / `CompletionFuture`：等待端取消 CAS 注销失败时的单次恢复保证
```jenny fragment
// 等待端帧收到 ACTION_CANCEL 执行 CAS 注销时，生产端恰好已完成 complete_ok(own val)
```
* **逐语句状态**：CAS 注销失败说明完成已投递；帧按正常完成恢复一次、接收并按后续取消点析构结果值 `val`，不丢弃已移交的 `val`，也不唤醒已释放的帧。
* **适用条文**：`next/02 §3` 契约 4、`next/02 §1.4`。
* **结论**：✅。

### S28　`CompletionFuture<gc Node, E>` 与 `LocalChannel<gc Node>` 的后备追踪与拆边
```jenny fragment
// fiber.spawn_local 产出的 CompletionFuture<gc Node, E> 被丢弃分离，子任务完成后将 gc Node 写入结果槽并成环
```
* **逐语句状态**：`CompletionFuture` 结果槽与 `LocalChannel` 环形缓冲均按 `MayContainStrongGc` 规则合成 `trace_fn` / `detach_fn`（`next/03 §7` 规则 5），存活对象被标记、不可达环被拆边回收。（注：若结果为视图 `str` 则触发 W1 的 `B-W1/D-2`。）
* **适用条文**：`next/03 §7` 规则 5、`next/02 §3`。
* **结论**：✅（C-22 已闭合）。

### S29　`CompletionSender` 未完成即析构：自动转 `Abandoned`，等待端得 `TaskError.CompletionAbandoned`
```jenny fragment
val (tx, rx) = fiber.completion_channel<i64, MyError>()
drop tx
val res = rx.await
```
* **逐语句状态**：`drop tx` 在 `Pending` 态将共享状态块置为 `Abandoned` 并唤醒 `rx` 返回 `Err(TaskError.CompletionAbandoned)`，不会死等。
* **适用条文**：`next/02 §3` 契约 5。
* **结论**：✅。

### S30　`fiber.scope` 多个子任务同时返回错误：首个错误胜出、取消其余、次生错误记诊断
```jenny fragment
// 子任务 1 先返回 Err(E1)，子任务 2 随后返回 Err(E2)
```
* **逐语句状态**：子任务 1 报错时立即向其余子任务下达取消并等待全部子任务终止；子任务 2 的次生错误 `E2` 写入诊断事件后析构；`fiber.scope` 最终返回 `E1` 并嫁接子任务 1 的 `ErrorTrace`（`SPAWN_JOIN`）。
* **适用条文**：`next/02 §1.5 / §4` 规则 6。
* **结论**：✅。

### S31　`ErrorTrace` 定长饱和、嵌套 `catch` 分层与存储后再抛重置轨迹
```jenny fragment
// 超过 N=16 帧传播，或将错误存入变量后再 raise stored_err
```
* **逐语句状态**：第 0 帧 `RAISE` 根因帧钉住不覆写；存入变量后再 `raise` 以 `RERAISE_STORED` 开启新轨迹；全程定长无堆分配。
* **适用条文**：`core/04 §2.5`、`next/02 §1.5`。
* **结论**：✅。

### S32　`AsyncMutex` 等待图在纤程取消注销时同步清除 `waiting_for` 边
```jenny fragment
// 纤程 F 在等待 AsyncMutex M 时被取消
```
* **逐语句状态**：`next/02 §1.4` 2(a) 注销 `M` 等待队列的同时清除等待图中的 `F -> M` 边，避免后续其他纤程加锁时在等待图中产生虚假死锁环误报。
* **适用条文**：`next/02 §1.4` 2(a)、`next/02 §8.4`。
* **结论**：✅。
