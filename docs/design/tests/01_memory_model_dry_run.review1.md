# 纸面推演 01 第一轮评审：现有推演正确性核验与遗漏场景补遗 (`Memory Model Dry-Run Review 1`)

> **评审对象**：[`01_memory_model_dry_run.md`](./01_memory_model_dry_run.md)（下称"推演稿"）
> **对照规范**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 §4.1~§4.5、§9 诊断码目录）
>
> **评审结论速览**：推演稿的主干结论（三态存储 × 三态参数 × 双轨 Arena 自洽）成立，场景 1.1 / 2.1 / 3.2 / 4.1 / 5.1 / 5.2 与规范逐条吻合；但**五个 GAP 中有三个与现行规范大面积重复（GAP-M1/M2/M5-A）、一个性质误判（GAP-M3）、一个错误码撞车（GAP-M4），且场景 6.1 的闭包示例本身违反形式化规范 §4.5**。在修正这些错位后，本文继续推演并**新增 5 个规范与推演稿均未覆盖的深水区场景（GAP-M6 ~ GAP-M10）**。


## 对照现行规范的复审与续推演

初稿的 20 个场景选得对：它们确实打在视图返回、重赋值、Arena 水位、跨区指针和 GC 安全点上。不能沿用的是第 0 节的定性——“这 5 处规范尚未闭合，补上 `E0216`–`E0218` / `W0219` 之后模型就完备”。对照现行三份真值源：

* 分卷 01 §6.1–§6.3 与形式化规范 §4.2–§4.3 已经写下视图溯源 `E0207_LOCAL_VIEW_RETURN_ESCAPE`、活跃区间冻结 `E0202`、存活左值覆写先析构、不对称分支尾块补偿，以及循环动态转移的 1 字节 drop flag。
* 分卷 01 §5.2 与形式化规范 §4.4 已经把 `*in(local)` 的无重置循环累加、`.await` 跨越、以及 `*in(arena)` 伪装成 `*T` 写成硬错误 `E0209`，不是警告。
* 分卷 16 §3.1 操作 4 已经规定 `val cur = parent.next` 走 `jn_gc_handle_acquire_raw`：有 `handle_idx` 则 `root_rc++`，没有则新开槽位。§4.3 的疏散只修补 `slots[hdr->handle_idx]` 这一个槽。

诊断码也不能另起炉灶：`E0203` 是视图装箱逃逸，`E0207` 是局部视图返回，`E0208` 是从 `^T` 里 `own` 移出独占字段，`E0209` 是 Arena 逃逸，`E0213` 是带阻塞 `drop` 的资源进 GC。初稿把视图装箱写成 `E0207`、把 Arena 指针伪装成 `*T` 写成 `E0208`，会把已经占用的码改义。

### 1 初稿逐场景判定

| 场景 | 判定 | 理由 |
| :--- | :--- | :--- |
| 1.1 三态借用视图 | ✅ 成立 | 与“含 `str` / `[]T` 即 `IsView`、默认传参不转移”一致。文中 `inspect_packet(&pkt)` 只是 C 降级，源码层仍然没有 `&`。 |
| 1.2 视图装箱 | ⚠️ 方向对，诊断码和禁区都写宽了 | 装箱应报 `E0203_VIEW_STRUCT_ESCAPE`。形式化规范 §4.3 明确允许词法受限的 `*in(arena) View`，初稿把 `*in(arena)` 和 `*T` / `^T` 一起封死。 |
| 1.3 / GAP-M1 | ⚠️ 例子成立，公理重复且过宽 | 局部数组、局部容器、`*in(local)` 派生视图已被 `E0207` 的 $\text{Origin}(e) \subseteq \{p_1,\dots,p_n\} \cup \{\texttt{Static}\}$ 覆盖。真正没写上的是 **`own` 且 `HasDrop` 的形参**，以及 **语句级临时对象**。把“只能来自借用形参”写成全称，会误伤 `fn id(own s: str) -> str`。 |
| 2.1 字段级拆解 | ❌ 提议的规则不健全 | 现行规则是：用户 `drop(own self)` 先跑，再对仍为 `Alive` 的字段做 LIFO 析构。初稿改为“`into_rx_buf` 里一旦部分移动就不再调用 `DbConn.drop`”。`fd: i64` 不是 `UniqueMove`，跳过用户 `drop` 会漏关描述符。 |
| 2.2 / GAP-M2 | ⚠️ A/B 已在规范里；C 的新定律和规范冲突 | 覆写先析构、汇合点在未移动分支补 `drop`，就是 §6.3 阶段③④。循环回边写成 $\text{State}_{\text{back}}=\text{State}_{\text{in}}$，又在第 0 节写成 $\sqsubseteq$，两式互相矛盾；严格相等还会废掉形式化规范 §4.2 的 drop flag。 |
| 3.1 / GAP-M3 | ⚠️ 风险真实，处置弱于现行规范 | 规范写的是硬错误 `E0209`（无局部重置的循环累加），不是 `W0219`。TLS 帧在分卷 01 §5.2 是 **64MB 按需提交的虚拟地址**，不是 16MB。水位折叠可以作为 `E0209` 的合法“局部重置”实现，但不能把逃出循环的分配降成警告。 |
| 3.2 三阶溢出 | ⚠️ 三阶段与规范一致；清理节点方案没闭合 | “不要把 cleanup 节点指到栈上的 `Vec`”是对的。内嵌在溢出块头部会在下一次 `realloc` 时被搬走，前驱指针悬空。栈上 `Vec` 先析构、`BumpArena_drop` 再沿 `cleanup_head` `free`，同一块会被释放两次。规范只写了“挂上释放钩子”，没有写唯一所有者。 |
| 3.3 / GAP-M4 | ⚠️ 两个事故都该拒，深度不等式不够 | 伪装成 `*T` 已经是 `E0209_ARENA_PTR_ESCAPE`，不能改记成 `E0208`。同深度的兄弟 Arena、以及两个没有 outlives 关系的 Arena 形参，不等式 $\text{Depth}(\text{child}) \le \text{Depth}(\text{parent})$ 都会放行。 |
| 4.1 未逃逸快路径与环 | ✅ 成立 | 与 `root_rc == 0 && !HEAP_ESCAPED` 立即释放、入图后留给追踪 GC 一致。`HEAP_ESCAPED` 是粘性位：短暂入图再摘链也不会回到快路径。这是保守，不是漏洞；不能在摘链时清标志，否则会把仍被堆内边指向的对象立即 `free`。 |
| 4.2 / GAP-M5 | ⚠️ 测试用例该留，补丁不能替换分卷 16 | 情况 A 就是 §3.1 操作 4。操作 4 的正文只写了 `val cur = parent.next`，模式匹配和 `return parent.next` 要显式算进同一种提升。情况 B 在“分配才是安全点”的前提下，已被“纯函数可传裸指针、绝不跨安全点持有裸地址”盖住。另造一套不进池的多句柄，会让 §4.3 只更新 `handle_idx` 的疏散漏改第二枚句柄。 |
| 5.1 `^T` 嵌 `Vec` / `File` | ✅ 成立，禁区少写了一半 | `E0213` 与 `@scoped` 同时禁止进入 `^T` **和** `*in(...)` Arena。初稿只写了 GC 堆。 |
| 5.2 Arena 嵌 `^T` | ✅ 计数成立，须写明析构顺序 | `sym` 先于 `ast_arena` 声明，LIFO 下先 `release` 栈句柄（2→1），再由 `cleanup_head` `release`（1→0）。Arena 是外部根，字段存 `JnGcHandle` 并 `retain`，**不能**走堆内裸指针写屏障，否则会误置 `HEAP_ESCAPED`。 |
| 6.1 嵌套闭包 | ✅ 与形式化规范 §4.5 一致 | `[own logger]` 绑在 L1 上，L2 只按 `[mut logger]` 重借用。本节标题写了 `FiberScope`，正文没有并发场景。 |

### 2 五条补丁里应该留下的，和应该收回的

留下，并写回已有诊断，而不是新编号：

1. **收紧 `E0207` 的形参集**，不要新开 `E0216`。返回视图的 $\text{Origin}$ 只能是 $\texttt{Static}$，或**借用 / `mut` 借用形参**的 $\text{Origin}$。`own` 形参仅当它本身是 `IsView` 且 `drop` 不会释放底座（`own s: str` 这种搬运胖指针）时，把调用方的 $\text{Origin}$ 透传出去。`own buf: StringBuf` 然后 `return buf.as_str()` 必须拒绝。
2. **语句级临时对象**：`val v = view_of(make_owner())` 在 `v` 的活跃区间长于该语句时，若实参是含 `HasDrop` 的右值，直接拒绝，要求写成两行具名局部。同一语句内用完（`println(view_of(make_owner()))`）可以让临时对象活到语句结束。不做 C++ 那种隐式生命期延长。
3. **`E0209` 的“局部重置”**可以落实成循环迭代边界的 `__loop_mark`，但 `continue` / `break` / `return` / `?` 每一条离开迭代的边都要回拨，嵌套循环的 mark 按栈嵌套。分配逃到循环外变量仍然是 `E0209`，不是 `W0219`。
4. **分卷 16 操作 4 的提升点**补全为：绑定局部、`if` / `guard` 的 `is some(child)`、`return`、以及作为 `effects [AllocGC]` 调用的接收者或实参。没有 `AllocGC` 的纯函数继续按操作 2 传裸指针。前提是收集只发生在分配安全点，没有并发标记线程。

收回：

* **GAP-M2 的回边严格相等**。条件消费后不再读取、靠 drop flag 在作用域出口释放，是规范已经接受的形状。真正要补的是下面 §3 的 `PartiallyMoved` 覆写，不是把 drop flag 删掉。
* **GAP-M4 的整数深度律**。区域关系是偏序：同一 `BumpArena` 变量内部互指合法；短命区指向长命区合法；反向、兄弟区、两个形参区之间都非法。诊断继续用 `E0209_ARENA_PTR_ESCAPE`。
* **GAP-M5 的第二枚句柄和栈上伪句柄**。对象头只有一个 `handle_idx`。从裸指针提升时复用该槽并 `root_rc++`；槽已是 `NONE` 才新开。疏散仍只改这一个槽，堆内边仍靠 `trace_fn` 的 `visit` 改写。

### 3 续推演：初稿没有覆盖、而且现行条文会漏的场景

下面 6 个场景是复审后仍然开着的口。每个都给出会失败的代码，以及不与现有诊断码冲突的收法。

#### 场景 3.1：`own` 且会析构的形参被当成合法视图源（`E0207` 的真漏洞）

```jenny
pub fn id_view(own s: str) -> str {
    return s // ✅ own 的是胖指针，底座在调用方，Origin 透传
}

pub fn bad_owned_owner(own buf: StringBuf) -> str {
    return buf.as_str()
    // ❌ 返回槽里已经拷进了指针，随后 own buf 的 drop 释放底座
}
```

现行条文把**全部形参**放进允许集，所以上面第二个函数会通过 $\text{Origin} \subseteq \{buf\} \cup \{\texttt{Static}\}$。这是 GAP-M1 里唯一需要改规范正文的部分。

同一条溯源必须用在**每一条逃逸边**上，不能只查 `return`：

```jenny
pub error ParseError { Slice(str) } // 载荷若允许 str，raise 就是返回

pub fn bad_raise(own buf: StringBuf) -> void ! ParseError {
    raise ParseError.Slice(buf.as_str()) // ❌ 与 bad_owned_owner 同一类悬垂
}

pub fn bad_send(own buf: StringBuf, mut ch: Channel<str>) -> void ! {
    ch.send(buf.as_str())! // ❌ 对端读取时底座已随 buf 析构
}
```

`String`（拥有字节）可以 `raise` / `send`；`str` 只有 $\text{Origin}$ 为 $\texttt{Static}$，或接收方的借用被结构化作用域包住时才可以。错误载荷、通道、`spawn` 捕获与结构体字段写入，都走同一条逃逸律。

#### 场景 3.2：带用户 `drop` 的类型在 `drop` 之外做字段级 `own`

```jenny
pub struct DbConn {
    pub fd: i64 = -1          // 不是 UniqueMove，编译器不会自动 close
    pub rx_buf: RawBuf
    pub tx_buf: RawBuf
}

impl DbConn {
    pub fn drop(own self) -> void {
        if self.fd >= 0 { os_close(self.fd) }
    }

    pub fn into_rx_buf(own self) -> RawBuf {
        return own self.rx_buf
        // 若此处不再调用 DbConn.drop：fd 泄漏
        // 若先部分移动再调用 DbConn.drop：drop 体内若读到 rx_buf 就是 UAF
    }
}
```

编译器看不到用户 `drop` 会不会碰已经被移走的字段，也看不到 `fd: i64` 代表一个 OS 资源。健全的规则是：

* 实现了用户 `drop(own self)` 的类型，**只有 `drop` 函数体内部**可以 `own self.field`。
* 其他方法要拆字段，先在类型里把 OS 资源也做成 `UniqueMove` 字段（例如 `fd: File`），让两阶段析构自然释放；或者提供一个不触碰已移字段的显式拆解，并仍由编译器在出口调用用户 `drop`。初稿“改由 lint 提醒忘记关 fd”留了一个真实泄漏。

另外，规范只写了 $\sigma(x) = \texttt{Alive}$ 时覆写前调用整值 `drop`。下面这个状态没有定义：

```jenny
pub fn overwrite_partial(mut s: DbConn) -> void {
    consume(own s.rx_buf)     // s 进入 PartiallyMoved
    s = DbConn { fd: -1, rx_buf: RawBuf.new(), tx_buf: RawBuf.new() }
    // 旧 s.tx_buf 必须释放，旧 s.rx_buf 不能再释放
    // 用户 drop 若假设两个 buf 都在，也不能整值调用
}
```

收法：`PartiallyMoved` 禁止整值覆写，要求先 `drop` 剩余字段或整值走完 `drop`；分支汇合按**字段**求并，而不是只给整值一个 `Alive | Moved`。两边移走的字段集合不同，就不能在汇合后把整值当成单一状态。

#### 场景 3.3：溢出缓冲的清理节点被 `realloc` 搬走，或和 `Vec.drop` 双释放

```jenny
pub fn spill_then_move(mut arena: BumpArena) -> void ! MemError {
    var bucket = Vec<i64>.in_arena(mut arena, 4)!
    val blocker = *in(arena) u64 { 1 }
    bucket.push(1)! // 尾端被 blocker 挡住，Spill 到全局堆，cleanup 节点挂上 arena
    val moved = own bucket
    // 若 cleanup 节点记录的是 &bucket 的栈地址，这一行之后节点悬空
    drop(moved)
    // 若 Vec.drop 已经 free 了溢出块，而节点仍留在 cleanup_head，
    // 函数出口 BumpArena_drop 会再 free 一次
}
```

唯一所有者只能有一个：溢出块归 `Vec` / `RawBuf`。`Vec.drop` 释放它，并把自己的 cleanup 节点从 `arena.cleanup_head` 摘掉。Arena 销毁时只释放链表上还在的节点（对应“头嵌在 Arena 对象里、没有单独栈析构”的那部分）。

cleanup 节点不要内嵌在会被 `realloc` 的那块数据前面。单独 `malloc` 一个稳定的 16 字节节点，节点里放当前数据指针；`realloc` 只改节点里的指针。这样链表前驱不必在每次扩容时改写。

#### 场景 3.4：同深度兄弟 Arena，以及 `*in(local)` 混进被返回的 Arena 节点

```jenny
pub fn sibling_arenas() -> void ! MemError {
    var a = BumpArena.with_capacity(4096)!
    var b = BumpArena.with_capacity(1024)! // 后声明，先销毁
    val parent = *in(a) Node { child: none }
    val child = *in(b) Node { child: none }
    parent.child = some(child)
    // 深度相等，初稿的不等式放行
    // 作用域结束时 b 先 drop，parent.child 悬空，随后 a 的清理还会沿着这根指针走
}

pub fn local_into_returned(mut arena: BumpArena) -> *in(arena) Node {
    val tmp = *in(local) Node { child: none }
    val out = *in(arena) Node { child: some(tmp) }
    return out // ❌ LocalFrame 随函数回拨，调用方拿到的 child 已死
}
```

区域检查用同一套 $\text{Origin}$，不引入 `ScopeDepth` 整数：

* `*in(a)` 的指针只许写入 $\text{Origin}$ 仍是 `{a}` 的位置，或作为借用传给子函数。
* 写入另一个 Arena 的字段、写入更长寿的栈槽、伪装成 `*T` 返回，一律 `E0209_ARENA_PTR_ESCAPE`。
* 两个形参 `mut a: BumpArena, mut b: BumpArena` 之间没有 outlives 事实，交叉赋值直接拒绝。短命区指向长命区可以，因为短命指针和短命区一起死。

`arena.reset()` 在还有活指针时已被 `E0202_ARENA_INVALIDATION` 冻住。还要补一条运行期义务：即使指针都已结束，`reset` 也必须先跑完 `cleanup_head` 再把 `bump_ptr` 拉回去，否则 Arena 里的 `^T` 句柄和溢出块会漏。

#### 场景 3.5：堆内边没有先绑定成局部，就作为会分配的调用的接收者

```jenny
pub fn bump_child(mut parent: ^GcNode) -> i64 effects [AllocGC] {
    // parent.next 是堆内裸指针，root_rc 可能已经是 0
    return parent.next.realloc_and_count()
    // realloc_and_count 自身 effects [AllocGC]
    // 若调用前不 acquire_raw，函数入口的裸指针跨过收集后失效
}
```

分卷 16 只写了 `val cur = parent.next` 这种绑定。接收者、实参、`return parent.next`、`guard parent.next is some(child)` 必须在任何可能的分配之前完成同一种 `jn_gc_handle_acquire_raw`。纯函数（闭包效应不含 `AllocGC`）仍传裸指针，不进句柄池。

不要为这个场景增加第二枚句柄。对象在外部根已经释放后 `handle_idx == NONE`，此时新开一槽并写回 `handle_idx` 即可；外部根还在，就只对原槽 `root_rc++`。

#### 场景 3.6：结构化并发里的父栈视图、取消路径和线程迁移

第 6 节的标题包含 `FiberScope`，但没有推演挂起。分卷 07 允许子纤程借用父栈切片，条件是 `FiberScope` 离开时 `active_count == 0`。下面三形必须单独成例：

```jenny
pub fn join_ok(data: []i64) -> i64 ! effects [Async] {
    val scope = FiberScope.new()
    val task = scope.spawn(fn[data]() -> i64 { return data[0] })
    return scope.join_all().await? // ✅ join 先于 data 所在帧销毁
}

pub fn escape_fiber(data: []i64) -> Fiber effects [Async] {
    return spawn_detached(fn[data]() -> i64 { return data[0] })
    // ❌ 子纤程捕获了父栈视图，却活过父帧。与 E0205 同一类逃逸
}

pub fn cancel_owns(mut scope: FiberScope) -> void ! effects [Async] {
    val buf = *Scratch.new()
    val task = scope.spawn(fn[own buf]() -> i64 effects [Async] {
        warmup(mut buf)
        park().await?          // 取消落在这个挂起点
        return buf.checksum()  // 若取消发生，buf 尚未被 own 走
    })
    scope.race_first().await?
    // ACTION_CANCEL 必须按帧上的 σ(buf) 释放；已经 Moved 的绑定不能再 drop
}
```

再加上两条现行规范已经有、但本推演没当测试写出来的边界：

* `*in(local)` 跨 `.await` 是 `E0209`。工作窃取恢复时可能换 OS 线程，TLS Arena 不是同一块内存，所以这是硬错误，不是“挂起期间顺便把 mark 保住”。
* 含 `var` 字段的 `^T` 不能进入 `WorkStealing`；`@non_suspendable` 的 OS 锁守卫跨 `.await` 是 `E0705`。这两条不用新公理，但应作为场景组六的反例，避免闭包推演只覆盖同步嵌套。


### 4 复审后的结论

主干可以信任：三态存储 × 三态参数、视图不进 `*T` / `^T`、独占堆的 CFG 析构、句柄池根与堆内裸指针分离，这四块在现行规范里是闭合的，初稿的正面例子也推对了。

还不能宣称“补上 GAP-M1～M5 就完备”。规范正文真正要改的只有四处，且都不需要新的诊断号段：

1. `E0207` 排除会析构的 `own` 形参，并把同一条 $\text{Origin}$ 律用到 `raise`、`send`、`spawn` 和字段存储。
2. 拒绝把 `HasDrop` 临时对象的内部视图绑定到活过该语句的局部。
3. 用户 `drop` 类型禁止在 `drop` 之外部分移动；`PartiallyMoved` 的覆写和字段级汇合要写进状态机。溢出块的 `free` 只有一个所有者，cleanup 节点地址必须稳定。
4. Arena 跨区用 $\text{Origin}$ 身份，不用整数深度。`E0209` 的循环重置必须覆盖全部出边。GC 提升点覆盖模式匹配、返回和会分配的调用接收者，仍然一个对象一个 `handle_idx`。

在这四处落地之前，第 7 节的同步清单不要写进分卷 01 / 16。
