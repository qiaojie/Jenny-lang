# W4 独立纸面推演：并发 × 存储

> **规范基线**：`80e2b03`。已核对该提交至当前工作树时，本包所读 `core/`、`next/` 规范无差异。
> **范围**：按 [全量纸面推演计划](../../../../plan/archive/full_dry_run_plan.md) §4 W4，覆盖三个非结构化投递入口 × 存储域、`Send` / `Sync` 判定表逐行、`fiber.scope` 借用与帧固定、取消与 `mut` 写回、`shared` 锁与中毒、`String` / `shared` 跨线程 RC。参阅主线 W8 仅用于确认遗留观察：[20_w8_full_volume_review.md](../20_w8_full_volume_review.md) §3。
> **隔离与方法**：未读取其他 independent 报告或主线 W1–W7 报告；未修改规范、台账、计划、日志或其他文件。以下为纸面状态推演，片段未宣称经解析、编译或运行，不含实测数字。
> **边界假设**：跨域仅经 `Send` 值的 `own` 移交；原生对象与托管对象不互转；`raw T` 仅核对其现有否定基例；动态库不共享域；`dyn` 虚调用 effect 与字典分派按已正确实现；环回收为 D-a。FFI、next/06、监督策略 API、D-b 与 L2 性能不在本包内。帧复合根搬移窗口归 W6，`gc` 路径 `heap?` 的 `take()` 归 W2，逃逸 guard 计数环归 W7。
> **结论**：**不通过（存在 2 条内存安全缺口）**。完成 **42 个场景、69 个矩阵格**。缺陷 **2 🔴 / 2 🟠 / 1 🟡**。
> **缺陷统计**：`IW4/D-1`（🔴，`String` 懒哈希写与 `Sync` 冲突）；`IW4/D-2`（🔴，`shared` 弱升级与最后强释放竞态）；`IW4/D-3`（🟠，WorkStealing 中 `FiberScope.spawn_local` 无语义/错误通道）；`IW4/D-4`（🟠，结构化并行闭包 `own` 捕获与 next/00 捕获表冲突）；`IW4/D-5`（🟡，core/02 仍写运行期借用冲突 abort）。

## 0. 记号和判定口径

- `σ` 为 core/02 五态；`rc` 为对象强计数；`strong_rc` / `weak_rc` 为 `shared` 计数；`根` 含影子槽与复合根；`gen` 为表项代际号；`active` 为 `fiber.scope` 活跃子任务数。
- “允许”均包含入口的**零借用豁免**；若片段使用 `own` 形参，调用点也显式 `own`。`ctx.spawn` 与 `pool.spawn_parallel` 另要求帧和结果 `Send`；pool 再排除 `AllocGC` / `AllocHandle` / `AccessDomainLocal`。
- `String` / `shared` 的 `own` 是零计数易主；若发送方保留一份，先由 `SharedValue` 复制原子 `retain`，再 `own` 交出副本。
- 缺陷分级严格按计划 §3：内存不安全路径为 🔴；规则空白、卷间冲突或误导实现为 🟠；陈旧措辞为 🟡。实现候选与性能项不冒充缺陷。

## 1. 矩阵 A：三个投递入口 × 存储域（11 行 × 3 = 33 格）

入口依次是 `fiber.spawn_local`、`SyncContext.spawn`、`WorkPool.spawn_parallel`。本矩阵判断“值随零借用冷帧 `own` 移交，或在任务体内创建”的存储规则；借用实参另受 `E0205`，见 S26。依据为 `docs/design/specs/next/02_concurrency_and_fiber.md:113-153,294-350` 及各域专卷。

| 存储域 / 形态 | `fiber.spawn_local`（同域） | `ctx.spawn`（跨上下文） | `pool.spawn_parallel`（无域 worker） |
| :--- | :--- | :--- | :--- |
| 标量、平凡栈值 | ✅ 按位移入/复制；S01 同规则 | ✅ `Send + Sync` | ✅ 同左 |
| `heap T` / `heap? T` | ✅ `own` 易主 | ✅ iff `Send(T)`；`own` 唯一指针，S02 | ✅ iff `Send(T)`，S03 |
| `String` | ✅ `own` 零 RC 移动；S17 | ✅ 原子 RC，S18 | ✅ 原子 RC，S19；懒哈希另有 D-1 |
| `Vec<T>` / `SlotBuf<T>` | ✅ `own` 整容器 | ✅ iff `Send(T)`，S21 | ✅ iff `Send(T)`，S22 |
| 视图 / `new stack []T` | ❌ 视图作为实参 `E0205`；任务体内创建且不跨 `.await` 可用，S14 | ❌ 视图 `¬Send`；体内临时使用可，S15 | ❌ 视图 `¬Send`；体内临时使用可，S16 |
| `gc` / `gc?` / `gc(weak)` / `gc fn` / `gc dyn` | ✅ 同域 `own`；根随帧，S04 | ❌ `E0704`，S05 | ❌ 值 `¬Send`；分配另有 `AllocGC` 拦截，S06 |
| `handle` / `borrow` / `borrow(mut)` | ✅ 同域，表/guard 随域，S07 | ❌ `E0704`，S08 | ❌ 值 `¬Send`；创建另有 `AllocHandle` 拦截，S09 |
| `arena` / `BumpArena` / `arena str` | ✅ 同域可 `own`，S10 | ❌ `E0704`，S11 | 体内、单次连续执行可用；跨 `.await` 使帧 `¬Send`，S12–S13 |
| `shared(mode)` / `shared(mode, weak)` | ✅ `own` 零计数移动 | ✅ 按 Mode 与载荷约束，S24 | ✅ 同左，S25；weak 竞态另有 D-2 |
| `raw T` | 同域不属于本包推演对象 | ❌ 默认 `¬Send ∧ ¬Sync` | ❌ 同左；豁免机制属阶段 4 |
| `@tls static` / 全局 `static` | 当前域实例可访问；全局仅常量/shared | 任务在目标域访问目标实例可；不能携带源域值 | `@tls` 访问由 `AccessDomainLocal` 拒绝；全局仅常量/shared，S27 |

**矩阵结论**：33 格均有静态允许、静态拒绝或明确的前提；没有以运行期目标模式替代 `Send` 的格子。D-3 不属于此表：它是结构化 `FiberScope.spawn_local` 在 worker 上的额外入口空白。

## 2. 矩阵 B：`Send` / `Sync` 判定表逐行（18 行 × 2 = 36 格）

逐行依据 `docs/design/specs/next/02_concurrency_and_fiber.md:302-340`；“封闭”意味着不得对未列构造默认放行。

| # / 类型构造 | `Send` 核对 | `Sync` 核对 |
| :--- | :--- | :--- |
| 1 标量、bool、char、literal、String | ✅ 是；String `own` 或原子 retain | ⚠️ 表定为是，但懒 `hash_cache` 写未规定原子/同步，S40 / D-1 |
| 2 视图、栈 fn/dyn、含视图聚合 | ✅ 否；优先于结构归纳 | ✅ 否；`spawn_parallel` 只读捕获也拒绝 |
| 3 域绑定全名单 | ✅ 否；含 gc weak、arena mut/str、BumpArena，无漏行 | ✅ 否；非原子域结构与表索引均不可共享 |
| 4 `raw U` | ✅ 默认否；本包不推豁免 | ✅ 默认否 |
| 5 `heap U` / `heap? U` | ✅ iff `Send(U)`；独占 own 可跨域 | ✅ iff `Sync(U)`；并行只读借用成立 |
| 6 聚合、和类型、数组、Option/Result/error | ✅ 全成员 `Send`；否定基例优先 | ✅ 全成员 `Sync` |
| 7 `shared(readonly/rwlock)` 及 weak | ✅ iff `Send(U) ∧ Sync(U)` | ✅ 同左；读共享要求 Sync 合理 |
| 7′ `shared(mutex)` 及 weak | ✅ iff `Send(U)` | ✅ 同左；互斥使载荷无需 Sync |
| 7″ `shared(atomic)` 及 weak | ✅ 是，U 限原子标量 | ✅ 是 |
| 8 白盒容器 | ✅ 按元素/键值 Send，内部裸缓冲不误判 | ✅ 按元素/键值 Sync |
| 9 `heap fn` / `heap dyn` | ✅ 默认否；构造点逐项证捕获/具体类型 Send 才放行 | ✅ 否；独占值不共享 |
| 10 `Fiber<T ! E>` | ✅ 零借用时 iff 帧 Send；活跃变量逐字段归纳 | ✅ 否 |
| 11 `AnyError` | ✅ 是；平凡载荷 + Send，节点字段 Send | ✅ 是；但节点 String 的懒哈希仍受 D-1 影响 |
| 12 泛型形参 | ✅ 定义处须 `T: Send`，实例化复检 | ✅ 定义处须 `T: Sync`，实例化复检 |
| 13 `FiberScope` | ✅ 不可持有，不能进入跨域位置 | ✅ 不适用（表中“—”） |
| 14 Completion/Channel 端点 | ✅ Completion 按 `Send(T) ∧ Send(E)`；Channel 按 `Send(T)` | ✅ 否，独占端点 |
| 14′ LocalChannel 端点 | ✅ 否，域绑定 | ✅ 否 |
| 15 `SyncContext` / `WorkPool` | ✅ 是，原子路由句柄 | ✅ 是 |

**矩阵结论**：封闭表的枚举覆盖完整；D-1 是第 1 行与其所引 core/01 实现前提之间的安全冲突，不是“漏列类型构造”。

## 3. 三个非结构化入口：S01–S27

### S01｜local：独占 `heap` 同域移交

```jenny fragment
async fn consume(own p: heap Packet) -> void { finish(own p) }
val p: heap Packet = new heap Packet { id: 1 }
val f: CompletionFuture<void, AnyError> = fiber.spawn_local(own consume(own p))?
```

- `new` 后：`σ(p)=Alive`，堆壳唯一所有者=p。
- 构造冷帧：`own p` 易主，rc 不适用，`σ(p)=Moved`；冷帧零借用。
- `spawn_local` 同域接收 own 帧，不要求 Send；`finish(own p)` 再易主，最终仅新主析构一次。
- 条文：`next/02_concurrency_and_fiber.md:123-145`；`core/02_ownership_and_borrowing.md:49-59,156-182`。
- **结论**：✅ 无双释放、无借用逃逸。

### S02｜ctx：跨上下文独占 `heap`

```jenny fragment
async fn consume(own p: heap Packet) -> i64 { return p.id }
val p: heap Packet = new heap Packet { id: 7 }
val f: CompletionFuture<i64, AnyError> = ctx.spawn(own consume(own p))?
```

- 构造帧后源槽 Moved/NULL，帧为唯一所有者；`heap Packet` 仅含标量故 Send。
- 入队只移动 8B 所有权指针，对象不复制；目标域取得唯一所有权。
- 返回 `p.id` 为标量 Send；帧出口堆壳在目标侧释放一次。
- 条文：`next/02_concurrency_and_fiber.md:131-145,302-344`；`next/03_gc_and_managed_heap.md:114-117`（原生对象可跨线程释放）。
- **结论**：✅ 跨域的是独占原生对象，不是源域托管状态。

### S03｜pool：原生堆在 worker 消费

```jenny fragment
async fn consume(own p: heap Packet) -> i64 { return p.id }
val p: heap Packet = new heap Packet { id: 9 }
val f: CompletionFuture<i64, AnyError> = pool.spawn_parallel(own consume(own p))?
```

- 同 S02，源槽在投递时 Moved；帧无 `AllocGC/AllocHandle/AccessDomainLocal`。
- worker 只持有原生指针与标量结果，不访问任何堆域表。
- 条文：`next/02_concurrency_and_fiber.md:97-104,136-146`；判定表第 5 行。
- **结论**：✅ 纯原生路径符合 WorkStealing 限制。

### S04｜local：`gc` 与弱引用同域

```jenny fragment
async fn keep(own n: gc Node) -> gc(weak) Node { return n.weak() }
val n: gc Node = new gc Node { id: 1 }
val f: CompletionFuture<gc(weak) Node, AnyError> = fiber.spawn_local(own keep(own n))?
```

- 创建 `rc(n)=1`、根={n}；own 后根={冷帧字段}、rc 仍 1，源死槽 NULL。
- 同域冷帧创建即登记；`.weak()` 只登记侧表/gen，rc 不变。
- 返回 weak 不计数；帧内 strong 析构 rc 1→0 后 weak 失效。
- 条文：`next/02_concurrency_and_fiber.md:123-145`；`next/03_gc_and_managed_heap.md:98-110,224-233,360-380`。
- **结论**：✅ 同域非原子 RC 与弱表有效；返回值能否使用由 gen 校验决定。

### S05｜ctx：`gc` 强/弱跨域均拒绝

```jenny fragment
async fn bad(own n: gc Node) -> void { inspect(n) }
val n: gc Node = new gc Node { id: 1 }
val f = ctx.spawn(own bad(own n))
```

- own 不会把非原子 RC 变成原子，也不会迁移 `JnGcHeapDomain`；帧字段仍含 `gc Node`。
- 第 3 行否定优先于第 6/10 行聚合归纳，报 `E0704`；weak 同判。
- 条文：`next/02_concurrency_and_fiber.md:302-329`；`next/03_gc_and_managed_heap.md:154-158`。
- **结论**：✅ 静态封死跨域 UAF/非原子计数竞争。

### S06｜pool：任务体内 `new gc` 被推导集拦截

```jenny fragment
async fn bad() -> i64 {
    val n: gc Node = new gc Node { id: 1 }
    return n.id
}
val f = pool.spawn_parallel(own bad())
```

- 冷帧实参为空不表示任务体无域操作；传递推导集含 `AllocGC`。
- pool worker 无 `JnGcHeapDomain`，在投递静态点报 `E0704`，而非入队后运行期失败。
- 条文：`next/02_concurrency_and_fiber.md:97-104,136-146`；`core/04_errors_and_effects.md:193-202`。
- **结论**：✅ “体内创建”不能绕过 Send/推导集双层门禁。

### S07｜local：handle/guard 同域全出口解锁

```jenny fragment
async fn read(h: handle Session) -> i64 ! HandleError {
    val g: borrow Session = h.get()?
    return g.user_id
}
val h: handle Session = new handle Session { user_id: 3 }
```

- `new handle`：表项 `{ptr,gen,type_id,borrow=0}`；h 不拥有对象。
- `get` 成功 borrow 0→1，`σ(g)=Alive`；return 先取值再 LIFO 析构 g，borrow 1→0。
- `?`/取消同样解锁；guard 与表不离开当前域。
- 条文：`next/05_handle_and_runtime_borrow.md:98-140,160-185,231-255`；`next/02_concurrency_and_fiber.md:64-76`。
- **结论**：✅ 同域计数与取消析构闭合。core/02 的“abort”旧措辞见 D-5。

### S08｜ctx：handle 与 guard 跨域拒绝

```jenny fragment
async fn bad(h: handle Session) -> i64 ! HandleError {
    val g: borrow Session = h.get()?
    return g.user_id
}
```

- 默认只读 h 先是借用实参，非结构化入口报 `E0205`；即使改 `own h`，帧含域绑定 handle/guard，仍报 `E0704`。
- `gen/idx` 不含域身份，目标域不能解释源表项；非原子 borrow 也不可迁移。
- 条文：`next/02_concurrency_and_fiber.md:142-146,302-329`；`next/05_handle_and_runtime_borrow.md:349-356`。
- **结论**：✅ 两层检查独立，不能用 own 绕过域亲和。

### S09｜pool：worker 无句柄表

```jenny fragment
async fn bad() -> i64 ! HandleError {
    val h: handle Session = new handle Session { user_id: 3 }
    val g: borrow Session = h.get()?
    return g.user_id
}
```

- 帧推导含 `AllocHandle`，pool 静态拒绝；若句柄来自实参，则又因 `¬Send` 拒绝。
- 不存在“运行到 `new handle` 再取当前域”的合法状态。
- 条文：`next/02_concurrency_and_fiber.md:136-146`；`next/05_handle_and_runtime_borrow.md:109-115,349-356`。
- **结论**：✅ 与 S06 同一类入口闭环。

### S10｜local：arena 所有者与指针同域挂起

```jenny fragment
async fn build() -> i64 {
    var a: BumpArena = BumpArena.new(4096)
    val n: arena Node = new arena(mut a) Node { kind: 1 }
    io.tick().await
    return n.get()?.kind
}
```

- 创建表项 `{gen=g,borrow=0}`；n={idx,g,obj}；所有者 a 与 n 同帧。
- 同域 `.await` 后表随 ThreadPinned/Strand 域恢复，gen 未变；`get` 成功并持读者至表达式结束。
- 出口先结束派生借用，再析构 a：gen++，borrow=0，释放块。
- 条文：`next/04_arena.md:195-211,243-256,276-322,585-592`；`next/02_concurrency_and_fiber.md:123-145`。
- **结论**：✅ local 同域恢复保持表与指针一致。

### S11｜ctx：arena 指针与所有者均不可跨域

```jenny fragment
async fn bad(own a: BumpArena) -> void {
    val n: arena Node = new arena(mut a) Node { kind: 1 }
    inspect(n)
}
```

- own 只移动 `BumpArena` 句柄，不移动执行载体上的 arena 表；帧含 `BumpArena` 即为 `¬Send`。
- 单独传 `arena Node` 同样 `¬Send ∧ ¬Sync`；不能经 readonly capture 绕过。
- 条文：`next/04_arena.md:585-592`；`next/02_concurrency_and_fiber.md:314-324`。
- **结论**：✅ 防止在目标域以相同 idx/gen 访问错误表项。

### S12｜pool：arena 仅限 worker 内连续执行

```jenny fragment
async fn local_arena() -> i64 ! ArenaError {
    var a: BumpArena = BumpArena.new(4096)
    val n: arena Node = new arena(mut a) Node { kind: 5 }
    return n.get()?.kind
}
val f = pool.spawn_parallel(own local_arena())
```

- 任务无 gc/handle/@tls 推导，创建前帧不含 arena；pool 接受。
- 整段无 `.await`， arena 创建、get、销毁均落同一 worker 表；结果标量 Send。
- 条文：`next/04_arena.md:243-256,585-592`；`next/02_concurrency_and_fiber.md:97-104`。
- **结论**：✅ worker 有 arena 表但没有托管堆域，两者不能混同。

### S13｜pool：arena 跨 `.await` 在入口即拒绝

```jenny fragment
async fn bad() -> i64 ! ArenaError {
    var a: BumpArena = BumpArena.new(4096)
    val n: arena Node = new arena(mut a) Node { kind: 5 }
    io.tick().await
    return n.get()?.kind
}
val f = pool.spawn_parallel(own bad())
```

- a/n 跨挂起进入 `<Fn>_Frame`，帧按聚合归纳含域绑定类型，`Send=false`。
- 不是允许任务后在恢复点补查；pool 入口报 `E0704`。
- 条文：`next/04_arena.md:589-592`；`next/02_concurrency_and_fiber.md:314-329`。
- **结论**：✅ 防止 worker 切换后表亲和失效。

### S14｜local：`new stack` 不跨挂起

```jenny fragment
async fn scratch(n: i64) -> i64 {
    val s: []u8 = new stack [n]u8 { fill: 0 }
    return checksum(s)
}
val f = fiber.spawn_local(own scratch(8))
```

- n 为 TrivialCopy 实参，零借用豁免成立；s 在任务体内创建，Origin={LocalFrame}。
- checksum 调用内用完；无 `.await`，帧出口 restore，无逐元素析构。
- 条文：`next/07_stack_dynamic_alloc.md:50-65,73-85,97-123`；`core/03_views_and_origin.md:28-34`。
- **结论**：✅ 栈视图未进入投递值，只作帧内临时存储。

### S15｜ctx：`new stack` 体内临时使用

```jenny fragment
async fn scratch() -> i64 {
    val s: []u8 = new stack [16]u8 { fill: 0 }
    return checksum(s)
}
val f = ctx.spawn(own scratch())
```

- 冷帧无视图实参，Send 不受函数局部视图反向污染；局部活跃变量只按跨 await 字段归纳。
- 返回标量；s 不返回、不跨 await，restore 于同一帧。
- 条文：`next/02_concurrency_and_fiber.md:302-329`；`next/07_stack_dynamic_alloc.md:73-123`。
- **结论**：✅ 不能把 s own 到结果或外部容器，E0203/E0207 另拒。

### S16｜pool：`new stack` 跨 `.await` 拒绝

```jenny fragment
async fn bad() -> i64 {
    val s: []u8 = new stack [16]u8 { fill: 0 }
    io.tick().await
    return checksum(s)
}
val f = pool.spawn_parallel(own bad())
```

- s 的 Live 跨 await，直接规则报 `E0203`；编译器须在 await 前 restore、恢复后重取标记。
- 即使入口先看到视图而报 Send 失败，也不存在合法运行态；专卷指定诊断是 E0203。
- 条文：`next/07_stack_dynamic_alloc.md:73-80,108-123`。
- **结论**：✅ TLS 水位与迁移两类悬垂均被静态排除。

### S17｜local：String own 零计数移动

```jenny fragment
async fn length(own s: String) -> i64 { return s.len() }
val s: String = String.from_str("a long string owned by one frame")
val f = fiber.spawn_local(own length(own s))?
```

- 初始 rc=1（0b01）；own 后 rc=1，源 σ=Moved，帧为唯一持有位置。
- 返回长度后帧释放 String，rc 1→0；无中间 `--/++`。
- 条文：`core/01_types.md:107-124`；`core/02_ownership_and_borrowing.md:49-59`。
- **结论**：✅ own 不是复制，不制造双所有者。

### S18｜ctx：保留源副本再发送 String

```jenny fragment
async fn length(own s: String) -> i64 { return s.len() }
val a: String = String.from_str("a long string shared across domains")
val b: String = a
val f = ctx.spawn(own length(own b))?
```

- `val b=a`：rc 1→2，a/b Alive；own b：rc=2，b Moved，持有位置为 a+帧。
- 两域只经 own 共享不可变母串，后续释放均原子。
- 条文：`core/01_types.md:117-121`；`next/02_concurrency_and_fiber.md:302-316`。
- **结论**：✅ RC 路径成立；内容懒哈希写是独立缺口 D-1。

### S19｜pool：String 最后一引用在 worker 释放

```jenny fragment
async fn length(own s: String) -> i64 { return s.len() }
val a: String = String.from_str("another long string for worker")
val b: String = a
val f = pool.spawn_parallel(own length(own b))?
drop a
```

- 投递后 rc=2；`drop a` 原子 rc 2→1，母串仍活。
- worker 结束帧释放 b，原子 rc 1→0，worker 释放原生母串一次。
- 条文同 S18；`core/02_ownership_and_borrowing.md:160-169`。
- **结论**：✅ 与 S39 的相反释放次序共同覆盖跨线程归零。

### S20｜local：Vec/SlotBuf 整体 own

```jenny fragment
async fn consume(own v: Vec<heap Packet>) -> i64 { return v.len() }
val v: Vec<heap Packet> = Vec.new()
val f = fiber.spawn_local(own consume(own v))?
```

- own 移动 `{buf,len,cap}` 与元素所有权，源 Moved，不逐元素复制。
- 帧出口逐元素析构后释放原生缓冲；同一域无并发所有者。
- 条文：`next/01_traits_and_generics.md:284-310`；`core/02_ownership_and_borrowing.md:49-59`。
- **结论**：✅ 容器头部移动即整棵独占对象图易主。

### S21｜ctx：Vec 元素递归 Send

```jenny fragment
async fn consume(own v: Vec<String>) -> i64 { return v.len() }
val v: Vec<String> = Vec.new()
val f = ctx.spawn(own consume(own v))?
```

- `Send(Vec<String>)=Send(String)=true`；原生缓冲指针本身不参与 Send 判断。
- own 后只有目标帧析构元素；每个 String 的 RC 语义不变。
- 条文：`next/02_concurrency_and_fiber.md:320-329`；`next/01_traits_and_generics.md:288-296`。
- **结论**：✅ 若元素换成 gc/handle/视图，实例化后同一行递归拒绝。

### S22｜pool：SlotBuf 纯原生跨域

```jenny fragment
async fn consume(own b: SlotBuf<i64>) -> i64 { return b.len() }
val b: SlotBuf<i64> = SlotBuf.new(8)
val f = pool.spawn_parallel(own consume(own b))?
```

- `SlotBuf<i64>` 的 Send 按 i64 成立，占用位图和槽位随 own 整体移动。
- worker 不接触域表；结果标量 Send。
- 条文：`next/02_concurrency_and_fiber.md:325-329`；`core/00_memory_model.md:73-95`。
- **结论**：✅ 无每槽跨域迁移或位图复制义务。

### S23｜local：shared own 不增减计数

```jenny fragment
async fn read(own s: shared(readonly) AppConfig) -> i64 { return s.port }
val s: shared(readonly) AppConfig = new shared AppConfig { host: "x", port: 80, max_workers: 2 }
val f = fiber.spawn_local(own read(own s))?
```

- 初始 strong_rc=1；own 后仍 1，源 Moved。
- 任务只读载荷，结束 strong_rc 1→0、析构 T；weak_rc=0 后释放块。
- 条文：`next/02_concurrency_and_fiber.md:357-359,437-457`。
- **结论**：✅ SharedValue own 与 String 同易主规则。

### S24｜ctx：shared readonly 保留副本跨域

```jenny fragment
async fn read(own s: shared(readonly) AppConfig) -> i64 { return s.port }
val a: shared(readonly) AppConfig = new shared AppConfig { host: "x", port: 80, max_workers: 2 }
val b: shared(readonly) AppConfig = a
val f = ctx.spawn(own read(own b))?
```

- b=a 原子 strong_rc 1→2；own b 净零。
- 载荷 AppConfig 需 Send∧Sync；String 的只读普通字段访问成立，但并发 hash 受 D-1。
- 条文：`next/02_concurrency_and_fiber.md:314-324,357-359,437-457`。
- **结论**：✅ 句柄 RC 安全前提明确；不能改 readonly 字段。

### S25｜pool：shared mutex 跨 worker

```jenny fragment
async fn add(own s: shared(mutex) Account) -> void ! SyncError {
    s.lock(fn(mut a: Account) -> void { a.balance += 1 })?
    return
}
val a: shared(mutex) Account = new shared(mutex) Account { id: 1, balance: 0 }
val b: shared(mutex) Account = a
val f = pool.spawn_parallel(own add(own b))?
```

- b=a strong_rc 1→2；own b 净零；Account Send 使 mutex shared Send。
- 临界区内独占写，闭包非 async；返回前解锁，锁不跨 await。
- 条文：`next/02_concurrency_and_fiber.md:322-324,417-435,495-506`。
- **结论**：✅ 锁而非 RC 保护载荷；RC 只保护控制块寿命。

### S26｜三入口共同：借用 String 实参先于 Send 拒绝

```jenny fragment
async fn length(s: String) -> i64 { return s.len() }
val s: String = String.from_str("borrowed")
val a = fiber.spawn_local(own length(s))
val b = ctx.spawn(own length(s))
val c = pool.spawn_parallel(own length(s))
```

- 默认只读 String 是借用实参，冷 Fiber Origin={s}；即使 `Send(String)=true`，三入口均先报 `E0205`。
- 合法改写为 S17–S19：先绑定独立 String，再 own 移交；直接 `length(s).await` 不受非结构化禁令影响。
- 条文：`core/03_views_and_origin.md:28-34`；`next/02_concurrency_and_fiber.md:142-146,302-310`。
- **结论**：✅ Send 不证明生命期，三个入口无例外。

### S27｜static / @tls：域实例与推导集分流

```jenny fragment
static cfg: shared(readonly) AppConfig = new shared AppConfig { host: "x", port: 80, max_workers: 2 }
@tls static local_node: gc Node = new gc Node { id: 1 }
async fn use_local() -> i64 { return local_node.id + cfg.port }
```

- local/ctx：访问的是当前/目标域各自 @tls 实例；cfg 是唯一允许的跨域全局共享形态。
- pool：函数推导含 `AccessDomainLocal`，即使不传 local_node 也报 `E0704`。
- 全局普通 `static cache: gc Node` 或可变 HashMap 均报 E0704；全局 static 永不析构。
- 条文：`next/02_concurrency_and_fiber.md:93-106,342-353,479-487`；`next/03_gc_and_managed_heap.md:154-158,583-593`。
- **结论**：✅ 防止经全局环境绕开逐值 Send。

## 4. `fiber.scope`：借用、固定、取消（S28–S33）

### S28｜spawn_local：借 gc 父帧局部，根与地址双固定

```jenny fragment
async fn scoped(own n: gc Node) -> i64 ! AnyError {
    fiber.scope(fn[n](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[n]() -> void ! AnyError { inspect(n) })
    }).await?
    return n.id
}
```

- 进入 scope：n 在调用外父帧，rc=1；捕获为只读借用，父帧 σ(n)=Borrowed/Frozen 至汇合。
- spawn：环境移入子帧，Origin 在 scope 外；active 0→1。父帧在 scope 返回前不搬移；同域无需 Send。
- 正常/取消汇合均先 active→0，再解除借用并恢复父帧可搬移；n 的 owning 根始终在父帧，子借用不额外 RC（直接具名且冻结）。
- 条文：`next/02_concurrency_and_fiber.md:54-76,221-268`；`next/03_gc_and_managed_heap.md:98-110`。
- **结论**：✅ 生命期、根覆盖与地址稳定三者分别闭合。

### S29｜spawn_parallel：只读借 heap/String，Sync + 帧固定

```jenny fragment
async fn scoped(p: heap Packet, text: String) -> i64 ! AnyError {
    fiber.scope(fn[p, text](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[p]() -> void ! AnyError { inspect(p) })?
        s.spawn_parallel(fn[text]() -> void ! AnyError { print(text) })?
    }).await?
    return p.id
}
```

- p/text 为 async 默认借用形参，存储在调用方而非本子帧；其 Origin 在 scope 调用外，允许接力。
- 两个子任务只读捕获：要求 `Sync(heap Packet)` 与 `Sync(String)`；借用延至汇合，持有 scope 的帧固定。
- active 汇合归零前不能析构 p/text；并行只读不产生写混叠。String 若调用 hash 则进入 D-1。
- 条文：`next/02_concurrency_and_fiber.md:54-60,253-268`；`core/03_views_and_origin.md:80-90`。
- **结论**：✅ 在普通只读访问下安全；不是把 `Send` 误用于借用捕获。

### S30｜spawn_parallel：own 原生值，父侧 Moved

```jenny fragment
async fn scoped(own p: heap Packet) -> void ! AnyError {
    var slot: heap? Packet = own p
    fiber.scope(fn[mut slot](mut s: FiberScope) -> void ! AnyError {
        if slot.take() is some(p) {
            s.spawn_parallel(fn[own p]() -> void ! AnyError { finish(own p) })?
        }
    }).await?
    return
}
```

- `take` 后 slot=null/Alive，p=Alive；作用域体的 mut 借用只覆盖 slot。
- own 捕获后 p Moved，环境移入子帧，active=1；堆所有权唯一，Send(Packet) 成立。
- 汇合后 slot 仍 null，无重复析构；子任务 finish 或取消路径各只释放一次。
- 条文：`next/02_concurrency_and_fiber.md:237-268`；`core/02_ownership_and_borrowing.md:146-154`。
- **结论**：✅ 单次消费范式成立；但 next/00 捕获轨道文字冲突见 D-4。

### S31｜scope 反例：并行 mut 捕获与作用域体局部逃逸

```jenny fragment
async fn bad() -> void ! AnyError {
    var total: i64 = 0
    fiber.scope(fn[mut total](mut s: FiberScope) -> void ! AnyError {
        var local: i64 = 1
        s.spawn_parallel(fn[mut total]() -> void ! AnyError { total += 1 })?
        s.spawn_local(fn[local]() -> void ! AnyError { print(local) })
    }).await?
    return
}
```

- 第一个 spawn：`spawn_parallel` 禁 mut 捕获，报 E0704；共享可变必须经 shared。
- 第二个 spawn：local 的 Origin 在 scope 体内，不在调用之外，报 E0205；不能依赖环境复制延长其寿命。
- 条文：`next/02_concurrency_and_fiber.md:253-268`。
- **结论**：✅ 分别封死跨线程写竞争和作用域体先返回造成的 UAF。

### S32｜scope 取消：先终止子任务，再析构父帧借用源

```jenny fragment
async fn scoped(p: heap Packet) -> void ! AnyError {
    fiber.scope(fn[p](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[p]() -> void ! AnyError { inspect(p) })?
        io.never().await
    }).await?
    return
}
```

- 父收到取消：先递归取消子任务并注销等待；若子正在其他 OS 线程运行，不能同步强停。
- 父停留 (a′)，p 仍 Alive、父帧仍固定；直到子到下一挂起点/check_alive 并终止，active=0。
- 随后父才执行局部 LIFO 析构；子若永不协作，父持续等待，这是明文接受的协作取消边界。
- 条文：`next/02_concurrency_and_fiber.md:64-76,253-288,648-654`。
- **结论**：✅ 正常取消无 UAF；不协作任务是活性限制而非内存安全例外。

### S33｜WorkStealing 中 `FiberScope.spawn_local`：规则空白

```jenny fragment
async fn on_worker() -> void ! AnyError {
    var x: i64 = 1
    fiber.scope(fn[x](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[x]() -> void ! AnyError { print(x) })
    }).await?
    return
}
val f = pool.spawn_parallel(own on_worker())
```

- 非结构化 `fiber.spawn_local` 明确规定 worker 上返回 `TaskError.NoContext`；结构化版本却写“同域入队”且返回 `void`，没有 NoContext 通道。
- WorkStealing worker 无堆域。规范未说明此时是内联/同 worker 串行执行、投到哪个载体，还是拒绝；若任意跨 worker 调度，spawn_local 不做 Sync 检查，借用捕获安全性失去依据。
- 条文：`next/02_concurrency_and_fiber.md:97-104,123-129,205-216,221-268`。
- **结论**：**IW4/D-3（🟠，规则空白）**。需裁定 worker 上结构化 spawn_local 的执行语义；若拒绝，签名/错误传播须与 NoContext 一致。不能自行把它解释成非结构化入口的同名规则。

## 5. 取消与 `mut` 写回（S34）

### S34｜正常、错误、首步前取消与注销竞态恰好写回一次

```jenny fragment
async fn child(mut x: Box, fail: bool) -> i64 ! AnyError {
    x.n += 1
    if fail { raise AnyError.Failed }
    io.tick().await
    return x.n
}
async fn parent(mut x: Box) -> void ! AnyError {
    child(mut x, false).await?
    return
}
```

- 入口：x 按值搬入子帧；调用方位置保留给写回，不传子帧指向父帧的绝对地址。局部析构前 x.n=原值+1。
- 正常/错误：先物化并保活结果/错误 → 子帧全部局部 LIFO 析构 → mut 形参按声明序写回 → 发布完成并恢复等待方 → 释放帧。写回不再次析构调用方旧位置。
- 首步前取消：冷帧仍执行局部析构与写回；嵌套取消内层先完成，外层目标因此存活。挂起中取消也先等子帧终止，再析构、写回、state=-2。
- Completion 注销 CAS 失败：按正常完成恢复一次，取消标志留到下一挂起点；不能既走正常写回又走取消写回。
- 非结构化任务不允许 mut 借用实参（E0205），故障拆除同域目标随域丢弃且不写回，均不留下悬空写回地址。
- 条文：`next/02_concurrency_and_fiber.md:54-76,142-153,189-195,648-654`；`core/03_views_and_origin.md:80-90`。
- **结论**：✅ 写回次序覆盖局部析构仍借用形参的情形；每条出口恰一次，且无跨域非结构化 mut 目标。

## 6. `shared` 锁、中毒与弱引用（S35–S38）

### S35｜mutex：普通错误只解锁，故障展开才中毒

```jenny fragment
fn update(s: shared(mutex) Account, fail: bool) -> void ! SyncError {
    s.lock(fn[fail](mut a: Account) -> void ! SyncError {
        a.balance += 1
        if fail { raise SyncError.LockOrderViolation }
        return
    })?
    return
}
```

- 普通错误：闭包以 E 退出，锁实现错误路径仍解锁；不是 core/04 的故障，不置 poison，后续可获取。
- 若临界区发生可恢复故障：故障展开经过写锁释放点，先将该 shared 置 poison，再按单元拆除；后续 lock 返回 `SyncError.Poisoned`。
- `clear_poison()` 是显式恢复点；它不清空或修复载荷不变式，责任由调用方承担。
- 条文：`next/02_concurrency_and_fiber.md:425-428,631-662`；`core/04_errors_and_effects.md:349-390`。
- **结论**：✅ 错误值与故障区分明确；只中毒故障方以写方式持有的共享值。

### S36｜rwlock / AsyncMutex / atomic / readonly 中毒边界

```jenny fragment
async fn locked(m: AsyncMutex<Account>) -> void ! SyncError {
    val g: AsyncMutexGuard<Account> = m.lock().await?
    mutate(g)
    io.tick().await
    drop g
}
```

- rwlock 读锁在故障展开释放不中毒；写锁释放中毒。mutex 与 AsyncMutex 写守卫同样中毒；`lock_pair` 展开时各实际持有的写/互斥锁分别适用。
- `shared(readonly)` 无故障方写入通道，`shared(atomic)`/`Atomic<F>` 不中毒。
- 上例 `.await` 持 AsyncMutexGuard 是允许的（它不标 non_suspendable）；若换成 OsMutexGuard 等则 E0705。普通取消不是故障，析构解锁不因此中毒；故障展开才置 poison。
- 条文：`next/02_concurrency_and_fiber.md:417-428,461-473,495-506,656-662`。
- **结论**：✅ 中毒与锁类型、读写方式、故障路径一一对应，无误扩大到只读/原子。

### S37｜shared weak：无竞态生命周期

```jenny fragment
val s: shared(mutex) Account = new shared(mutex) Account { id: 1, balance: 0 }
val w: shared(mutex, weak) Account = s.weak()
val t: shared(mutex)? Account = w.upgrade()
drop s
```

- 初始 strong=1,weak=0；`s.weak()` 后 strong=1,weak=1。
- 在 s 仍存活时 upgrade：strong 1→2，t 为 some 强引用；drop s strong 2→1，T 不析构。
- t 最终释放 strong 1→0，立即析构 T；w 再 upgrade 得 null。drop w 后 weak=0，整块释放。
- 条文：`next/02_concurrency_and_fiber.md:437-457`。
- **结论**：✅ strong/weak 生命期分离；弱引用不延长 T，只延长块。

### S38｜weak upgrade × 最后 strong release：check-then-increment 可复活已析构对象

```jenny fragment
val w: shared(mutex, weak) Account = make_weak()
val upgraded: shared(mutex)? Account = w.upgrade()
// 另一线程同时 drop 最后一个 shared(mutex) Account
```

- 交错 U：upgrade 读到 `strong_rc=1`，尚未加一。
- 交错 R：另一线程原子 release 1→0，按条文立即析构 T；weak>0 故块尚未释放。
- 交错 U′：upgrade 对 `strong_rc` 原子 +1（0→1）并返回“成功”强引用；其指向的 T 已析构。若释放方选择立即回收/复用相关载荷，即形成 UAF；即便块保留，也已违反“strong=0 即析构”的对象生命期。
- 现行文字只写“`strong_rc > 0` 时原子 +1”，没有规定“检查非零并加一”必须是单次不可 interleave 的 CAS/条件 RMW，也没给释放方与 upgrade 的同步协议。W8 明确把该竞态留给本包。
- 条文：`next/02_concurrency_and_fiber.md:437-457`；`docs/design/specs/tests/20_w8_full_volume_review.md:38`。
- **结论**：**IW4/D-2（🔴，内存不安全路径）**。最小修复方向是规定条件原子增量及与析构的线性化次序，而非仅在 upgrade 前后各做一次原子读；具体内存序属实现。

## 7. String / shared 跨线程 RC 与完成信源（S39–S42）

### S39｜String：两个线程相反次序释放，恰好一次 free

```jenny fragment
val a: String = String.from_str("a reference counted long string")
val b: String = a
val f = pool.spawn_parallel(own length(own b))?
drop a
```

- 复制后 rc=2；own b 净零。路径甲：a 先 release 2→1，worker 后 release 1→0/free。
- 路径乙：worker 先 release 2→1，a 后 release 1→0/free。两路径原子减量全序化，0b01 母串只释放一次。
- 0b00/0b10 无 RC；SSO own 是 16B 值移动，并行只读借用由帧固定保护，不涉及母串。
- 条文：`core/01_types.md:107-124`；`next/02_concurrency_and_fiber.md:302-316`。
- **结论**：✅ RC 本身闭合；饱和时不回绕、只泄漏并记录轻微事件，不提前释放。

### S40｜String `Sync` × 懒 `hash_cache`：只读调用可发生数据竞争

```jenny fragment
async fn hashed(text: String) -> u64 { return text.hash() }
// fiber.scope 的两个 spawn_parallel 子任务同时只读借用捕获同一个 String
```

- `String` 被判定 Send∧Sync，故两个并行子任务可只读借用同一值；`hash()` 表面上属于只读操作。
- core/01 规定 0b01 的 `hash()` 使用 `hash_cache` 且为“幂等写”，但跨线程前提只要求 `rc` 原子增减，没有要求 cache 原子写、一次性初始化或同步。
- 两个线程首次 hash 可同时写同一 `hash_cache`。写相同值不消除语言级数据竞争；因此当前“Sync=可被多线程同时只读访问”与所引实现前提不能同时成立。
- 条文：`core/01_types.md:107-121`；`next/02_concurrency_and_fiber.md:302-316`。
- **结论**：**IW4/D-1（🔴，跨线程数据竞争路径）**。须规定 cache 初始化/原子发布协议，或改变 hash 的懒写策略；只把 RC 改原子不足以免责。

### S41｜CompletionFuture 取消 × 完成投递：代际槽位防唤醒已释放帧

```jenny fragment
async fn wait(f: CompletionFuture<String, AnyError>) -> String ! AnyError {
    return f.await?
}
```

- 等待登记：waiter={frame_slot,gen}，共享完成块 Pending；取消开始 CAS 注销 waiter。
- CAS 成功：生产端之后看到无 waiter/代际失配，只完成状态转换，不触帧；等待帧按取消析构。
- CAS 失败：完成已投递，帧按正常完成恢复一次并取得 String；取消留待下一挂起点。生产端回调不执行等待方代码。
- 代际失配静默丢弃，旧 waiter 不可能唤醒已复用帧；SharedValue 结果仍按 Send/own 规则移动。
- 条文：`next/02_concurrency_and_fiber.md:157-195`。
- **结论**：✅ 取消与完成的竞态有明确单赢者，无重复恢复/UAF。

### S42｜shared strong/weak 饱和与最后释放

```jenny fragment
val s: shared(atomic) i64 = new shared(atomic) i64 { 0 }
val w: shared(atomic, weak) i64 = s.weak()
// 反复 retain 至饱和区后，再执行 drop s / drop w
```

- strong_rc 进入饱和区后增减不再改变计数，记录 `REFCOUNT_SATURATED`；不会回绕到 0 而提前析构。
- weak_rc 同理；饱和造成的后果是块/T 不再释放，属轻微泄漏，不是 UAF。
- 非饱和正常路径仍遵守 strong=0 析构 T、strong=weak=0 才释放块；weak upgrade 的并发缺口不受饱和条款修复，见 D-2。
- 条文：`next/02_concurrency_and_fiber.md:437-457`；`core/04_errors_and_effects.md:392-406`。
- **结论**：✅ 饱和策略本身安全；性能与阈值属实现/实测，不作数字结论。

## 8. 缺陷登记与最小反例

### IW4/D-1｜🔴 `String` 的 `Sync` 许可覆盖不了懒哈希缓存写

- **最小形态**：两个 `spawn_parallel` 子任务只读借用同一 `String`，同时首次调用 `hash()`。
- **违反公理**：`Sync` 被定义为可多线程同时只读访问（next/02:310），但 core/01:120 允许 `hash_cache` 幂等写，core/01:119 只保证 RC 原子。
- **性质**：已证实的规范安全缺口；不是性能项，也不能以“写同值”推导无数据竞争。
- **影响面**：String 本体、含 String 的聚合/heap/shared/AnyError，以及所有并行只读捕获。

### IW4/D-2｜🔴 `shared weak.upgrade()` 与最后强释放缺少单一原子线性化协议

- **最小形态**：upgrade 读到 strong=1 → 另一线程 release 到 0 并析构 → upgrade strong+1 并返回成功。
- **违反公理**：strong=0 即析构（next/02:439,455）与 upgrade 成功返回有效强引用（next/02:448-457）不可在该交错下同时成立。
- **性质**：已证实的竞态反例；原子内存序细节可留实现，但“条件非零加一”与析构的同步语义属于 L0，不能留空。
- **影响面**：四种 Mode 的 weak 全部适用；is_alive 只是探测，不能用来修补 upgrade。

### IW4/D-3｜🟠 WorkStealing 上结构化 `spawn_local` 无定义

- **最小形态**：S33。
- **问题**：非结构化入口有 `NoContext`；结构化同域入口没有 worker 语义，也没有错误返回。
- **性质**：规则空白，需裁定；若允许任意调度会丧失借用安全前提，因此不能由实现者自行选择。

### IW4/D-4｜🟠 `own` 捕获允许轨道与结构化并行规范冲突

- **证据**：next/00 §6.1 捕获表写 `fn[own p]` 只允许 `heap fn / arena fn`（`docs/design/specs/next/00_syntax_and_control_flow.md:334-341`）；next/02 的规范正例和规则 5 却直接要求 `s.spawn_parallel(fn[own p]...)`（`docs/design/specs/next/02_concurrency_and_fiber.md:237-268`）。
- **最小形态**：S30 正是 next/02 的推荐范式，按 next/00 的“允许轨道”却会被拒绝。
- **性质**：卷间冲突，会把实现者引向相反诊断。需在文法/捕获表写明结构化入口的环境移入子帧是例外，或统一为另一合法形态；本报告不自行选择。

### IW4/D-5｜🟡 core/02 仍把普通对象运行期借用冲突写成 abort

- **证据**：`docs/design/specs/core/02_ownership_and_borrowing.md:173-175` 写“动态别名冲突运行期 abort”；现行专卷为可恢复故障 `RUNTIME_BORROW_VIOLATION`（`docs/design/specs/next/05_handle_and_runtime_borrow.md:193-201`），故障级别唯一登记在 next/08。
- **影响**：S07/S32 的取消与故障展开若按旧措辞实现，会跳过生产配置应有的隔离拆除。
- **性质**：陈旧措辞，不改变已拍板语义；按 core/04:383 的 abort 阅读指引可消除歧义，但宜对齐为故障名。

## 9. 覆盖核对与未决项分类

- **投递覆盖**：矩阵 A 33 格，S01–S27 对 native、String、容器、gc、handle、arena、new stack、shared、视图、static/@tls 分别给出同域允许、跨域拒绝或 worker 限制。
- **逐行覆盖**：矩阵 B 36 格覆盖 next/02 §5.1 表第 1–15 行（含 7′、7″、14′），未跳过 weak、FiberScope、LocalChannel 或泛型行。
- **结构化并发**：S28–S33 覆盖同域 gc 借用、并行 Sync 借用、own 消费、mut/Origin 反例、帧固定、取消 (a′) 与 worker 空白。
- **取消/写回**：S32/S34/S41 覆盖首步前、嵌套、正常/错误、注销 CAS 成功/失败与恰好一次写回。
- **锁与中毒**：S25/S35/S36 覆盖 mutex/rwlock/AsyncMutex/readonly/atomic、普通错误与故障、guard 跨 await 门禁。
- **跨线程 RC**：S17–S25、S37–S42 覆盖 String/shared own、retain、两个释放次序、weak 生命周期、饱和、upgrade 竞态与懒哈希竞争。
- **实现待定而非缺陷**：帧登记节点位置、原子内存序、guard 物理布局、分配器、阈值与回收归还策略均按计划边界处理；本报告未给性能结论。
- **转其他包而不重复记缺陷**：`gc` 的 `take()`（W2）、帧复合根搬移无安全点（W6）、逃逸 guard 计数环（W7）、next/06/FFI（阶段 4）。

**最终结论**：现有规则可判定绝大多数并发×存储路径，但 D-1 与 D-2 各给出一条具体内存不安全交错，故 W4 不能记为 0 🔴；D-3/D-4 需裁定后才能形成无歧义实现依据。
