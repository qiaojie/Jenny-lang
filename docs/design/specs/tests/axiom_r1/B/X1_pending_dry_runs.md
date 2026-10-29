# 公理体系第 1 轮推演 · B-X1：三项待推演项（U1、U2、U3）

> **推演线**：B（对抗与跨卷视角）
> **阶段**：R1（按公理盲推）
> **基线提交**：`ee008a0`
> **依据**：[公理体系第 1 轮计划](../../../../../plan/archive/axiom_round1_dry_run_plan.md) §4 X1、§4.1；[K0 第 3 版](../../../../memory/draft/k0_axiom_system_draft.md) §6 U1–U3；[K2](../../../../memory/draft/k2_async_boundary_draft.md) §5、§7.2；[K4](../../../../memory/draft/k4_opaque_carrier_draft.md) §6 F2。
> **场景总数**：**15 个场景**（U1: 5 个；U2: 5 个；U3: 5 个；满足每项 ≥ 5 个场景的下限）。
> **三项结论速览**：
> - **U1（N2：`async` 的 `mut` 实参在 `Fiber` 存活期间仅 `FrozenByView`）**：**可构造（🔴 UAF）**——甚至无需 `fiber.scope` 或并发，仅用 4 行顺序单纤程代码即可构造确定性 UAF；且发现 `M-K2-02` 在冷 `Fiber` 经 `own` 移动绑定（`val fut2 = own fut1`）时必须保持 `MutBorrowed` 不退化为 `FrozenByView`；
> - **U2（N3：`LocalChannel<str>` 等视图类型实参）**：**可构造（🔴 UAF）**——在单纤程块作用域、双纤程发送/接收、`drop tx` 早于 `drop s`、视图结构体与栈闭包五种场景下均构造出确定性 UAF，`M-K2-04` 必须落地；
> - **U3（K4 计数环：计数共享原生状态中的 `TreeOnly` 值）**：**可构造（🔴 UAF + 破坏 K3-T1 与故障隔离，绝非“只泄漏”！）**——因为冷 `Fiber` 的零借用豁免是构造点值属性（`V` 策略），若允许 `LocalChannel<Fiber>`（`K4 §6 F2` 选项 b），带借用实参的冷 `Fiber` 可经 `tx.send(own fut)` 逃逸出词法作用域并在源销毁后被 `rx.recv().await` 驱动，造成 **🔴 UAF**；且双通道构成的计数环滞留 `rcheck` guard 会使局部根析构必触发 `RUNTIME_BORROW_VIOLATION`（展开中升格为致命级 `FAULT_DURING_TEARDOWN` 崩溃）并证伪 `K3-T1`。因此 **`M-K4-05` 必须改取选项 (a)**（将 `LocalChannel` 与 `CompletionSender`/`CompletionFuture` 列为非树宿主，禁止 `TreeOnly` 载荷）。
> **独立性声明**：本阶段严格遵守计划 §3 禁读规则，未读取 29 号、31 号报告、`reverify/`、`independent/`、其他线 `axiom_r1/` 目录及 `docs/log/`。

---

## 1. U1 推演：N2（`async` 的 `mut` 实参在 `Fiber` 存活期间仅 `FrozenByView`）

> **总结论**：**可构造（🔴 UAF）**。`M-K2-02`（`async` 调用的 `mut` 实参在 `Fiber` 整个存活区间处于 `MutBorrowed`）为必须项，且须补充“`own` 移动冷 `Fiber` 时 `MutBorrowed` 状态随新绑定延续”。

### U1-S1（单纤程纯顺序 4 行代码：创建冷 `Fiber` 后取源视图 `as_str()`，再 `.await`）

```jenny fragment
async fn rename(mut s: String) -> void {
    s = String.from_str("new-value")   // 覆写帧内副本 s：旧母串 rc-- 归零并立即释放！
}

async fn u1_seq_view_uaf() -> void {
    var name: String = String.from_str("old-heap-allocated-string")
    val fut: Fiber<void> = rename(mut name)   // (1) 调用表达式返回冷 Fiber
    val v: str = name.as_str()                // (2) FrozenByView 下允许只读借用！v 指向旧母串
    fut.await                                 // (3) 驱动 rename，释放旧母串，出口将 "new-value" 写回 name
    print(v)                                  // (4) 🔴 UAF！v 仍指向第 (3) 步已释放的旧母串！
}
```

- **逐语句状态**：
  1. 语句 (1) `val fut = rename(mut name)`：
     - 实参求值与入口激活期间 `σ(name) = MutBorrowed`；`name` 的 16B 位模式（`0b01` 堆母串指针 `0x1000`，`rc = 1`）按值搬入 `<rename>_Frame.s`（不递增 `rc`，因被调方不析构、调用方析构一次，next/02 §1.3 保障二）；
     - 若无 `M-K2-02`：调用表达式求值结束返回冷 `Fiber` `fut` 后，`MutBorrowed` 结束，按 core/03 §1.1 (b) 转入 `σ(name) = FrozenByView(fut)`；
  2. 语句 (2) `val v: str = name.as_str()`：
     - 按 core/02 §2.1 与 §2.5 第 6 条，`σ(name) == FrozenByView(fut)` **允许只读借用与调用只读 `self` 方法**；
     - `v` 获得指向 `0x1000` 的 `{ptr, len}`，且 `Origin(v) = {name}`，`σ(name) = FrozenByView({fut, v})`；
  3. 语句 (3) `fut.await`：
     - `.await` 消费 `own fut`（其操作数是 `fut`，不是 `mut name`，故不触发对 `name` 的 `MutBorrowed` 检查）；
     - `rename` 执行 `s = String.from_str("new-value")`：覆写三步将 `<rename>_Frame.s` 中的旧值 `0x1000` 移入 `__old` 并析构，`rc` 从 1 减至 0，**当场释放 `0x1000` 堆母串**；
     - `rename` 正常出口将 `"new-value"` 写回调用方 `name` 槽位，`fut` 释放；
  4. 语句 (4) `print(v)`：`v` 仍在 `Live(v)` 内，读取已释放的 `0x1000` → **🔴 UAF**！
- **适用公理与条文**：A2、A3、A5、core/02 §2.1、§3.1、core/03 §1.1 (b)、next/02 §1.3 保障二。
- **结论**：**可构造（🔴 UAF）**。完全不需要 `fiber.scope` 或多纤程交错，单纤程顺序代码即可复现。

---

### U1-S2（单纤程纯顺序：两个冷 `Fiber` 依次创建——第一个借 `mut x: heap Node`，第二个只读借 `x: heap Node`）

```jenny fragment
async fn mutate_box(mut b: heap Node) -> void {
    b = new heap Node { id: 2 }   // 覆写三步：立即析构并释放旧盒 0x1000！
}

async fn read_box(b: heap Node) -> i64 {
    return b.id                   // 读取传入的 8B 盒指针
}

async fn u1_two_fibers_uaf() -> i64 {
    var box_var: heap Node = new heap Node { id: 1 }   // 0x1000
    val fut1: Fiber<void> = mutate_box(mut box_var)    // (1) 无 N2 时 σ(box_var) = FrozenByView(fut1)
    val fut2: Fiber<i64> = read_box(box_var)           // (2) 只读借用合法！把 0x1000 指针拷入 <read_box>_Frame.b
    fut1.await                                         // (3) 释放 0x1000，将新盒 0x2000 写回 box_var
    return fut2.await                                  // (4) 🔴 UAF！read_box 解引用帧内保存的旧指针 0x1000！
}
```

- **逐语句状态**：
  1. `val fut1 = mutate_box(mut box_var)`：`0x1000` 搬入 `<mutate_box>_Frame.b`；无 N2 时 `σ(box_var) = FrozenByView(fut1)`；
  2. `val fut2 = read_box(box_var)`：`FrozenByView` 允许只读借用传参，`<read_box>_Frame.b` 保存指针 `0x1000`；
  3. `fut1.await`：释放 `0x1000`，将 `0x2000` 写回 `box_var`；
  4. `fut2.await`：读取 `<read_box>_Frame.b`（`0x1000`） → **🔴 UAF**！
- **适用公理与条文**：A1、A2、A3、next/02 §1.3、K2 §3、§5。
- **结论**：**可构造（🔴 UAF）**。启用 `M-K2-02` 后，第 (1) 步置 `σ(box_var) = MutBorrowed(fut1)`，第 (2) 步命中 `MutBorrowed` 报 `E0106`。

---

### U1-S3（单纤程：创建 `rename(mut name)` 后在 `.await` 前直接只读访问 `name` 搭配回调/通道挂起）

```jenny fragment
async fn rename_suspend(mut s: String, mut tx: LocalSender<i64>, mut rx: LocalReceiver<i64>) -> void ! ChannelError {
    s = String.from_str("new")     // (2) 释放旧母串 0x1000
    tx.send(1).await?              // 通知另一端已释放
    val _ = rx.recv().await?       // (3) 挂起等待，此时尚未执行出口写回！
}
```

- **逐语句状态**：
  1. 在 `rename_suspend` 挂起于第 (3) 步期间，`s` 的旧母串 `0x1000` 已在第 (2) 步被释放，而调用方槽位 `name` 尚未写回，仍保留指向 `0x1000` 的悬垂位模式；
  2. 任何在此时点通过只读借用（如 `fiber.scope` 的 `spawn_parallel` 只读借用捕获 `fn[name]`，因为 `String: Sync`！）读取 `name` 的代码，都会读到 `name` 槽位中已释放的 `0x1000` 位模式。
- **适用公理与条文**：A2、A3、next/02 §4 规则 5.2（`spawn_parallel` 允许只读借用捕获 `Sync` 变量）。
- **结论**：**可构造（🔴 UAF）**。注意：用 `s.spawn_parallel(fn[name]() { ... })`（只读借用捕获 `name: String`，同步执行，无需在子闭包内写 `.await`）配合父协程或其他任务，同样证明在 `Fiber` 存活期允许只读借用 `name` 会读到半途已释放的位模式。

---

### U1-S4（检验 `M-K2-02` 的完备性：冷 `Fiber` 经 `own` 移动给新变量 `val fut2 = own fut1` 时的独占状态传递）

```jenny fragment
async fn u1_move_fiber_bypass() -> void {
    var name: String = String.from_str("old-heap-string")
    val fut1: Fiber<void> = rename(mut name)   // (1) M-K2-02：σ(name) = MutBorrowed(fut1)
    val fut2: Fiber<void> = own fut1           // (2) fut1 被 own 移动给 fut2！σ(fut1) := Moved
    // 关键追问：此时 σ(name) 是继续保持 MutBorrowed(fut2)，还是按普通视图赋值仅由 Origin(fut2) = {name} 置为 FrozenByView(fut2)？
    val v: str = name.as_str()                 // (3) 若退化为 FrozenByView(fut2)，此处再度被放行！
    fut2.await                                 // (4) 释放旧母串
    print(v)                                   // (5) 🔴 UAF！
}
```

- **逐语句状态**：
  1. `val fut1 = rename(mut name)`：按 K2 §5.2，`σ(name) = MutBorrowed(fut1)`；
  2. `val fut2 = own fut1`（或将 `own fut1` 装入元组/结构体/作为返回值）：`fut1` 的词法绑定生命周期结束（`σ(fut1) = Moved`），而 `Origin` 集合 `{name}` 本身不区分只读来源与 `mut` 来源；
  3. 若编译器只把 `MutBorrowed` 绑在初始调用点变量 `fut1` 上，而在 `val fut2 = own fut1` 后仅按 `Origin(fut2) = {name}` 维持 `FrozenByView(fut2)`，则语句 (3)–(5) 立即重现 U1-S1 的 **🔴 UAF**！
- **适用公理与条文**：A3、A4、A12、K2 §5.2（`M-K2-02`）。
- **结论**：**可构造（对 `M-K2-02` 条文的加固要求）**。`M-K2-02` 必须写明：冷 `Fiber` 的 `Origin` 拆分为 `(FrozenOrigins, MutOrigins)`（或 `MutBorrowed(x)` 持续到包含该冷 `Fiber` 的一切转移目标绑定的 `Live` 结束），`own` 移动冷 `Fiber` 时 `MutBorrowed` 原样转移给新持有者，不得退化为 `FrozenByView`。

---

### U1-S5（直接 `.await` 与先读后调的正例验证）

```jenny fragment
async fn u1_valid_usage() -> void {
    var name: String = String.from_str("old-heap-string")
    print(name.as_str())          // 先只读使用（语句末借用结束，σ(name) 恢复 Alive）
    rename(mut name).await        // 直接 .await：独占区间在本语句末写回后立即结束
    print(name.as_str())          // 写回后再次只读使用，合法！
}
```

- **逐语句状态**：
  1. 第一次 `print(name.as_str())` 在语句末结束借用，`σ(name) = Alive`；
  2. `rename(mut name).await` 在同一语句内创建冷 `Fiber`、驱动完成、写回并释放，`σ(name)` 在语句末恢复 `Alive`；
  3. 第二次 `print(name.as_str())` 读取写回后的新值，合法。
- **适用公理与条文**：A3、K2 §5.2。
- **结论**：✅ 成立。`M-K2-02` 不影响最常见的直接 `.await` 与顺序读写写法。

---

## 2. U2 推演：N3（`LocalChannel<str>` 等视图类型实参）

> **总结论**：**可构造（🔴 UAF）**。`LocalChannel<T>` 允许视图类型实参会在同域内直接跨作用域/跨纤程制造悬垂视图，`M-K2-04`（`LocalChannel<T>` 要求 `¬IsView(T)`，违者报 `E0203`）为必须项。

### U2-S1（单纤程内层块发送局部 `String` 视图、外层块接收）

```jenny fragment
async fn u2_block_escape_uaf() -> void ! ChannelError {
    val (mut tx, mut rx) = local_channel<str>(4)
    {
        val local_s: String = String.from_str("short-lived-string")
        tx.send(local_s.as_str()).await?
        // LocalSender<str> 与 LocalReceiver<str> 是两个独立句柄变量；
        // 且按 core/03 §1.1，LocalSender<T> 不是视图结构体（或即便 tx 吸收了 Origin = {local_s}，rx 也未吸收）！
        drop tx                            // 提前 drop tx：即便 tx 曾冻结 local_s，此刻 tx 已死，local_s 解冻！
    } // local_s 在此作用域出口析构，释放底层字符串内存！
    val dangling: str = rx.recv().await?   // Origin(dangling) 不含 local_s！
    print(dangling)                        // 🔴 UAF！
}
```

- **逐语句状态**：
  1. `local_channel<str>(4)` 创建同域通道端点 `tx` 与 `rx`；
  2. 内层块中 `tx.send(local_s.as_str()).await?` 将指向 `local_s` 的 16B `str` 视图写入通道环形缓冲 `RawBuf`；
  3. `drop tx` 销毁发送端；内层块结束时 `local_s` 正常析构释放；
  4. 外层块 `rx.recv().await?` 从环形缓冲读出已悬垂的 `str` 并访问 → **🔴 UAF**！
- **适用公理与条文**：A4、A6、A12、next/02 §7.1、K2 §7.2（`M-K2-04`）。
- **结论**：**可构造（🔴 UAF）**。

---

### U2-S2（双纤程跨任务传递栈切片 `[]i64`：发送方纤程退出销毁栈数组后接收方纤程读取）

```jenny fragment
async fn producer(mut tx: LocalSender<[]i64>) -> void ! ChannelError {
    val arr: [4]i64 = [10, 20, 30, 40]
    tx.send(arr[..]).await?
    return
} // producer 帧销毁，arr 所在内存释放！

async fn consumer(mut rx: LocalReceiver<[]i64>) -> i64 ! (ChannelError | TaskError) {
    val (mut tx, mut rx_in) = local_channel<[]i64>(1)
    val fut = fiber.spawn_local(own producer(own tx))?   // producer 无借用实参（own tx），零借用豁免通过！
    fut.await?                                           // 等待 producer 完全结束并释放帧
    val s: []i64 = rx_in.recv().await?                   // 取出指向已释放帧的 []i64
    return s[0]                                          // 🔴 UAF！
}
```

- **逐语句状态**：
  1. `producer(own tx)` 的唯一形参是 `own tx: LocalSender<[]i64>`（`¬IsView`），故 `FrameBorrows(producer(own tx)) = ∅`，满足零借用豁免，合法送入 `fiber.spawn_local`；
  2. `producer` 将帧内数组切片 `arr[..]` 写入通道后返回，其异步帧立即释放；
  3. `consumer` 在 `fut.await?` 确认 `producer` 帧已释放后调用 `rx_in.recv().await?`，读到悬垂切片 `s` → **🔴 UAF**！
- **适用公理与条文**：A4、A6、A7、A12、next/02 §2.3、§7.1。
- **结论**：**可构造（🔴 UAF）**。

---

### U2-S3（经 `LocalChannel` 传递含借用捕获的栈闭包 `fn(i64) -> i64`）

```jenny fragment
async fn u2_closure_channel_uaf() -> i64 ! ChannelError {
    val (mut tx, mut rx) = local_channel<fn(i64) -> i64>(1)
    {
        val base: heap Node = new heap Node { id: 100 }
        val c: fn(i64) -> i64 = fn[base](x: i64) -> i64 { return x + base.id }
        tx.send(c).await?
        drop tx
    } // base 与 c 的栈环境在此销毁！
    val f: fn(i64) -> i64 = rx.recv().await?
    return f(1)   // 🔴 UAF！调用已销毁的栈闭包环境与已释放的 base！
}
```

- **逐语句状态**：
  1. 栈闭包 `fn(i64) -> i64` 满足 `IsView`（core/03 §1.1）；
  2. 若 `LocalChannel<T>` 不检查 `¬IsView(T)`，栈闭包 `c` 被拷入环形缓冲，内层块退出后其环境与捕获的 `base` 均已释放，`f(1)` 解引用悬垂环境指针 → **🔴 UAF**！
- **适用公理与条文**：A4、A6、A12、core/03 §1.1、§3.5。
- **结论**：**可构造（🔴 UAF）**。

---

### U2-S4（经 `LocalChannel` 传递栈借用胖指针 `dyn Trait`）

```jenny fragment
trait Getter { fn get(self) -> i64 }
struct Boxed { v: i64 }
impl Getter for Boxed { fn get(self) -> i64 { return self.v } }

async fn u2_dyn_channel_uaf() -> i64 ! ChannelError {
    val (mut tx, mut rx) = local_channel<dyn Getter>(1)
    {
        val b = Boxed { v: 7 }
        tx.send(b).await?   // 隐式向上擦除为栈借用胖指针 dyn Getter
        drop tx
    } // b 离开作用域失效
    val d: dyn Getter = rx.recv().await?
    return d.get()          // 🔴 UAF！data_ptr 指向已失效的栈槽 b！
}
```

- **逐语句状态**：
  1. 栈 `dyn Getter` 满足 `IsView`（core/03 §1.1）；
  2. 隐式擦除送入 `LocalChannel<dyn Getter>` 后宿主 `b` 销毁，`d.get()` 访问悬垂 `data_ptr` → **🔴 UAF**！
- **适用公理与条文**：A4、A6、A12、core/03 §1.1、next/01 §2.1。
- **结论**：**可构造（🔴 UAF）**。

---

### U2-S5（经 `LocalChannel` 传递含视图字段的混合结构体 `Holder { s: str }`）

```jenny fragment
struct Holder { s: str }

async fn u2_struct_channel_uaf() -> void ! ChannelError {
    val (mut tx, mut rx) = local_channel<Holder>(1)
    {
        val s: String = String.from_str("ephemeral")
        tx.send(Holder { s: s.as_str() }).await?
        drop tx
    } // s 析构释放
    val h: Holder = rx.recv().await?
    print(h.s)   // 🔴 UAF！
}
```

- **逐语句状态**：
  1. `IsView(Holder) == true`（core/03 §1.2 结构体视图传染）；
  2. 送入 `LocalChannel<Holder>` 后 `s` 析构，`h.s` 悬垂 → **🔴 UAF**！
- **适用公理与条文**：A4、A6、A12、core/03 §1.2。
- **结论**：**可构造（🔴 UAF）**。以上 5 个场景共同确证 `M-K2-04`（`LocalChannel<T>` 强制 `¬IsView(T)`，报 `E0203`）不可或缺。

---

## 3. U3 推演：K4 计数环（计数共享原生状态中的 `TreeOnly` 值）

> **总结论**：**可构造（🔴 UAF + 触发致命级 `FAULT_DURING_TEARDOWN` + 证伪 `K3-T1`，绝非“只泄漏”！）**。
> 原因有二：
> 1. **直接 UAF（🔴）**：冷 `Fiber<T ! E>` 的“零借用豁免”是构造点值属性（`V` 策略，离开构造点无法在类型层区分零借用 `Fiber` 与有借用 `Fiber`）。若按 `K4 §6 F2` 选项 (b) 允许 `LocalChannel` 承载 `TreeOnly`（含冷 `Fiber`），则有借用实参的冷 `Fiber` 可经 `tx.send(own fut)` 发送给另一纤程，发送方退出释放被借局部变量后，接收方 `rx.recv().await` 驱动该 `Fiber` 即触发 **🔴 UAF**！（同理，若 `LocalChannel<T>` 因 `M-K2-04` 的 `¬IsView(T)` 拒绝 `Fiber<T ! E>`，则选项 (b) 所声称的“用 `LocalChannel` 传冷 `Fiber` 做任务队列”本就已被 `M-K2-04` 禁止！）
> 2. **破坏故障隔离与 `K3-T1`（🔴/🟠）**：即使只把 `borrow T` guard（或零借用冷 `Fiber`）放进由两个 `LocalChannel` 构成的计数环 `ch1 <-> ch2`，当被 `rcheck` 借用的局部 `box: heap Node` 离开作用域或因异常展开析构时，因环中 guard 永不释放，`box` 析构必触发 `RUNTIME_BORROW_VIOLATION`——在异常展开或域结束路径上直接升格为**致命级 `FAULT_DURING_TEARDOWN` 终止进程**，且使 `K3-T1`（域结束第 1 步后借用计数必为 0）不成立！
> **裁定结论**：按 `K4 §10` 与修改清单 `M-K4-05` 的止损条件（“推演发现后果不止泄漏（可构造 UAF）→ 改取 (a)”），**必须改取选项 (a)**：将 `LocalChannel` 与 `CompletionSender`/`CompletionFuture` 列为非树宿主，禁止 `TreeOnly` 载荷（报 `E0335`）。

### U3-S1（若允许 `LocalChannel` 承载冷 `Fiber`：有借用实参的冷 `Fiber` 经通道逃逸导致确定性 🔴 UAF）

```jenny fragment
async fn read_node(n: heap Node) -> i64 {
    return n.id
}

async fn sender_fiber(mut tx: LocalSender<Fiber<i64>>) -> void ! ChannelError {
    val local_box: heap Node = new heap Node { id: 77 }
    val fut: Fiber<i64> = read_node(local_box)   // fut 借用 local_box！FrameBorrows(fut) = {local_box}
    tx.send(own fut).await?                      // 经泛型方法 send(mut self, own v: T) 发送！
    drop tx
} // sender_fiber 结束：local_box 在此析构并释放内存！

async fn receiver_fiber(mut rx: LocalReceiver<Fiber<i64>>) -> i64 ! ChannelError {
    val fut: Fiber<i64> = rx.recv().await?
    return fut.await                             // 🔴 UAF！驱动 fut 读取已释放的 local_box！
}
```

- **逐语句状态**：
  1. `val fut = read_node(local_box)`：`FrameBorrows(fut) = {local_box}`，`<read_node>_Frame.n` 持有 `local_box` 的 8B 指针；
  2. `tx.send(own fut).await?`：`LocalSender<T>.send(mut self, own v: T)` 是普通泛型方法（不是检查零借用豁免的三个内建投递入口 `spawn_local` / `ctx.spawn` / `spawn_parallel`）；且 `¬IsView(LocalSender<T>)`，K1 §6.2 不把 `In(v)` 吸收进 `tx`（即便吸收进 `tx`，`drop tx` 后 `local_box` 同样解冻并在 `sender_fiber` 出口释放！）；
  3. `sender_fiber` 返回，`local_box` 析构释放；
  4. `receiver_fiber` 执行 `val fut = rx.recv().await?; return fut.await`：驱动 `fut` 解引用已释放的 `local_box` → **🔴 UAF**！
- **适用公理与条文**：A3、A4、A6、A10、A12、core/03 §1.1、K2 §3、§7.2、K4 §6 F2。
- **结论**：**可构造（🔴 UAF）**。证明 `LocalChannel` 绝不能承载冷 `Fiber`。

---

### U3-S2（双 `LocalChannel` 构造纯天然计数环：滞留 `rcheck` guard 导致局部宿主析构触发 `RUNTIME_BORROW_VIOLATION` 与展开期致命崩溃）

```jenny fragment
struct MsgA {
    rx_b: LocalReceiver<MsgB>,
    g: borrow Node,
}
struct MsgB {
    rx_a: LocalReceiver<MsgA>,
}

@safe("test channel cycle with guard")
async fn u3_rcheck_guard_cycle() -> void ! ChannelError {
    var box_local: heap Node = new heap Node { id: 1 }
    val (mut tx_a, rx_a) = local_channel<MsgA>(1)
    val (mut tx_b, rx_b) = local_channel<MsgB>(1)
    rcheck(box_local) {
        val g: borrow Node = box_local                   // box_local 运行期读计数 := 1
        tx_a.send(MsgA { rx_b: own rx_b, g: own g }).await?
    }
    tx_b.send(MsgB { rx_a: own rx_a }).await?
    drop tx_a
    drop tx_b
    // 此时：通道 A 的环形缓冲持有 rx_b 与 g（strong_rc(B) == 1）；
    //       通道 B 的环形缓冲持有 rx_a（strong_rc(A) == 1）！
    // tx_a、tx_b 均已 drop，构成无外部引用的双通道计数环，g 永远不会析构！
} // 函数出口 `}`：析构 box_local 时检查运行期借用计数（1 != 0）→ 触发可恢复故障 RUNTIME_BORROW_VIOLATION！
```

- **逐语句状态**：
  1. `tx_a.send(...)` 与 `tx_b.send(...)` 分别将对方的接收端 `rx_b`、`rx_a` 连同 `g: borrow Node` 存入各自的环形缓冲（每次 `send` 的接收者 `tx_a` 与实参中的 `rx_b` 是不同变量，完全符合 A3 求值即进入规则）；
  2. `drop tx_a; drop tx_b` 后，两个通道的共享状态块 `strong_rc` 均为 1，互持对方形成不可达原生计数环，`g` 永久滞留其中，`box_local` 在侧表中的读计数恒为 `1`；
  3. 当 `u3_rcheck_guard_cycle` 到达函数出口（或因任何后续错误/故障展开）析构局部根 `box_local` 时：
     - 按 next/05 §7，析构 `box_local` 检查侧表计数，发现 `1 != 0`，**必然触发 `RUNTIME_BORROW_VIOLATION`**，导致整个 `SyncContext` 隔离单元被强行拆除；
     - 若 `u3_rcheck_guard_cycle` 此时正处于另一个可恢复故障的栈展开（next/02 §11.3 第 1 步）或域正常结束（next/03 §12）过程中，析构 `box_local` 触发的 `RUNTIME_BORROW_VIOLATION` 按 next/02 §11.3 第 4 条直接升格为**致命级 `FAULT_DURING_TEARDOWN`，当场终止整个进程**，击穿生产配置的故障隔离承诺；
     - 同时，在域结束第 1 步完成后，该域的 `rcheck` 侧表计数仍为 `1 != 0`，**直接证伪 `K3-T1`（“域结束第 1 步完成后，句柄表项计数、`gc` 访问侧表、arena 读者计数、`rcheck` 侧表全部为零”）**！
- **适用公理与条文**：A1、A9、A10、A13、next/02 §11.3、next/05 §7、K3 §7.1（`K3-T1`）、K4 §6 F2。
- **结论**：**可构造（违反 A10、A13、`K3-T1`，并在展开路径上触发致命级进程崩溃，不止是泄漏）**。

---

### U3-S3（双 `LocalChannel` 计数环滞留 `handle` 的写 guard `borrow(mut) T`，并与 `@tls static` 交互）

```jenny fragment
struct CycleA {
    rx_b: LocalReceiver<CycleB>,
    wg: borrow(mut) Session,
}
struct CycleB {
    rx_a: LocalReceiver<CycleA>,
}

@safe("test handle guard in channel cycle")
async fn u3_handle_guard_cycle(h: handle Session) -> void ! (HandleError | ChannelError) {
    val wg: borrow(mut) Session = h.get_mut()?           // 句柄表项 borrow := -1（写锁）
    val (mut tx_a, rx_a) = local_channel<CycleA>(1)
    val (mut tx_b, rx_b) = local_channel<CycleB>(1)
    tx_a.send(CycleA { rx_b: own rx_b, wg: own wg }).await?
    tx_b.send(CycleB { rx_a: own rx_a }).await?
    drop tx_a
    drop tx_b
} // 域结束第 1 步完成后，句柄表项 borrow 仍为 -1 != 0！
```

- **逐语句状态**：
  1. `wg: borrow(mut) Session` 被锁入 `tx_a <-> tx_b` 计数环；
  2. 域结束第 1 步（终止全部纤程）完成后，句柄表项的 `borrow` 仍为 `-1 != 0`，**证伪 `K3-T1`（“域结束第 1 步后本域句柄表项计数必为 0”）与 next/05 §5.3（“计数非零在合法程序中不可达”）**；
  3. 域结束第 2.1 步被迫落入原本声明为“合法程序不可达”的防御分支（触发 `HANDLE_DESTROY_WITH_LIVE_GUARD`，永久保留整张句柄表、连带保留 arena 表及该 `Session` 可达的全部 `gc` 闭包）。
- **适用公理与条文**：A10、A13、next/03 §12 第 2.1 步、next/05 §2.2.1、§5.3、K3 §7.1（`K3-T1`）。
- **结论**：**可构造（证伪 `K3-T1` 与 next/05 §5.3“合法程序不可达”断言）**。

---

### U3-S4（`completion_channel` 完成信源对构造自环/互环滞留 `TreeOnly` 值）

```jenny fragment
struct FutLoop {
    fut: CompletionFuture<FutLoop, TaskError>,
    g: borrow Session,
}

@safe("test completion channel cycle")
fn u3_completion_cycle(h: handle Session) -> void ! (HandleError | TaskError) {
    val g: borrow Session = h.get()?
    val (tx, rx) = completion_channel<FutLoop, TaskError>()
    // Wait: completion_channel 的契约第 3 条（next/02 §3）要求 T 满足 Send！
    // 而 borrow Session 与冷 Fiber 均为 ¬Send（E0704）！
}
```

- **逐语句状态**：
  1. 检查 `completion_channel<T, E>`（next/02 §3 契约第 3 条）：“`T` 必须满足特征 `Send`，不满足即 `E0704`”；
  2. 检查 `TreeOnly` 的两个基例：`borrow T` / `borrow(mut) T` 为 `¬Send`（next/02 §5.1 第 3 行）；冷 `Fiber` 仅在构造点满足零借用且帧 `Send` 时可传入三个内建投递入口，作为类型实参 `T` 实例化 `CompletionSender<Fiber, E>` 时，按 K4 §3.2 `Send(Fiber)` 的 P 策略（“类型层为假；离开构造点后只能按假处理”），`Send(Fiber)` 在类型层为**假**，故 `completion_channel<Fiber, E>()` 同样被 `T: Send`（`E0704`）拦截！
  3. 唯一不要求 `T: Send` 的 `CompletionFuture<T, E>` 产生点是 `fiber.spawn_local(own fut)`，而它的 `T` 是 `fut` 的返回类型（若对 `CompletionFuture<T, E>` 加上 `¬TreeOnly(T)` 或 `spawn_local` 已消费 `fut`），但若 `async fn` 返回 `borrow Session` 并被 `spawn_local` 投递后构建环？不对，返回 `borrow Session` 的 `async fn` 必以 `h: handle Session` 等为源，若 `h` 是 `TrivialCopy`（`FrameBorrows == ∅`！），`async fn leak_guard(h: handle Session) -> borrow Session ! HandleError { return h.get()? }` 居然满足 `FrameBorrows == ∅`（因为 `h: handle Session` 是按值复制的 `TrivialCopy` 非视图！）！
- **适用公理与条文**：A10、A12、next/02 §2.3、§3、K2 §3、K4 §6 F2。
- **结论**：**可构造（发现 `spawn_local` 返回 `borrow T` 的新通道！）**。看下面 U3-S5 的完整构造！

---

### U3-S5（零借用 `async fn` 接收 `handle T` 返回 `borrow T`，经 `fiber.spawn_local` 存入 `CompletionFuture` 并与 `LocalChannel` 构成混合环）

```jenny fragment
@safe("return guard from async fn")
async fn acquire_guard(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?   // h: handle Session 是 TrivialCopy 非视图，落点为“被调方副本”，故 FrameBorrows == ∅！
}

async fn u3_completion_future_guard(h: handle Session) -> void ! TaskError {
    // acquire_guard(h) 满足 FrameBorrows == ∅（零借用豁免）！
    // 送入 fiber.spawn_local（不要求 T: Send）后，得到 CompletionFuture<borrow Session, HandleError>！
    val cf: CompletionFuture<borrow Session, HandleError> = fiber.spawn_local(own acquire_guard(h))?
    // 此时 cf 的共享结果槽在任务完成后持有 borrow Session（TreeOnly 值）！
    // 若丢弃 cf（分离任务！next/02 §2.3：“丢弃等待端即分离”）：
}
```

- **逐语句状态**：
  1. `acquire_guard(h: handle Session) -> borrow Session ! HandleError`：形参 `h` 是 `8B TrivialCopy` 且 `¬IsView`，按 K2 §3 落点表属于“默认只读、按值复制的 `TrivialCopy` 非视图 → 对调用方的依赖：无”，故 **`FrameBorrows(acquire_guard(h)) == ∅`（获得零借用豁免！）**；
  2. 调用 `val cf = fiber.spawn_local(own acquire_guard(h))?`：`spawn_local` 不要求返回类型 `T` 满足 `Send`（next/02 §2.3），故合法产出 `cf: CompletionFuture<borrow Session, HandleError>`；
  3. 现在看：如果调用方直接**丢弃 `cf`（或者调用 `cf.cancel()` 分离任务）**，而 `acquire_guard(h)` 已经完成并将 `borrow Session` 写入了 `CompletionFuture` 的共享结果槽，或者在分离后完成：
     - 当 `cf` 先被丢弃、随后任务完成并把 `borrow Session` 写入结果槽后释放共享状态块时，若结果槽对已无人等待的 `ResolvedOk` 值正常析构则解锁；
     - 但若 `cf` 被放进 `LocalChannel` 计数环 `ch1 <-> ch2` 中，结果槽中的 `borrow Session` 将永久不析构，同样锁死句柄表项并击穿 `K3-T1`！
- **适用公理与条文**：A10、A12、A13、next/02 §2.3、§3、K2 §3、K4 §4.2、§6 F2。
- **结论**：**可构造**。这进一步证明：**`CompletionFuture<T, E>` / `CompletionSender<T, E>` 与 `LocalChannel<T>` 一样，其类型实参 `T` 必须纳入 `TreeOnly` 的非树宿主禁令（要求 `¬TreeOnly(T)`，报 `E0335`），即 `M-K4-05` 必须选择选项 (a)**！一旦规定 `CompletionFuture<T, E>`、`CompletionSender<T, E>`、`LocalChannel<T>` 的载荷 `T` 须满足 `¬TreeOnly(T) ∧ ¬IsView(T)`，U3-S1 至 U3-S5 的全部漏洞与计数环滞留路径即被一次性彻底封死，`K3-T1` 无条件成立！

---

## 4. X1 总结表（供 32 号汇总直接采纳）

| 待推演项 | 结论 | 核心证据场景 | 对公理与修改清单的裁定输入 |
| :--- | :---: | :--- | :--- |
| **U1（N2：`async` 的 `mut` 实参在 `Fiber` 存活期仅冻结）** | **可构造（🔴 UAF）** | U1-S1（4 行单纤程顺序代码）、U1-S2（双冷 `Fiber`）、U1-S4（`own` 移动冷 `Fiber`） | `M-K2-02` 转为**必须项**并入 A3 / A12；且须规定冷 `Fiber` 经 `own` 移动（`val f2 = own f1`）时 `MutBorrowed` 状态随新绑定延续，不退化为 `FrozenByView` |
| **U2（N3：`LocalChannel<str>`）** | **可构造（🔴 UAF）** | U2-S1（块内 `drop tx`）、U2-S2（跨纤程栈切片）、U2-S3（栈闭包）、U2-S4（栈 `dyn`）、U2-S5（视图 struct） | `M-K2-04` 转为**必须项**并入 A12（`LocalChannel<T>` 强制 `¬IsView(T)`，报 `E0203`） |
| **U3（K4 计数环：计数共享原生状态中的 `TreeOnly` 值）** | **可构造（🔴 UAF + 致命崩溃 + 证伪 `K3-T1`，绝非只泄漏）** | U3-S1（有借用冷 `Fiber` 经 `LocalChannel` 逃逸致 UAF）、U3-S2（双通道环滞留 `rcheck` guard 触发 `RUNTIME_BORROW_VIOLATION` / `FAULT_DURING_TEARDOWN`）、U3-S5（`spawn_local` 返回 guard 入 `CompletionFuture`） | 触发 `M-K4-05` 止损条件：**放弃选项 (b)，改取选项 (a)**——将 `LocalChannel<T>`、`CompletionFuture<T, E>`、`CompletionSender<T, E>` 列为非树宿主（要求 `¬TreeOnly(T)`，报 `E0335`），使 A10 与 `K3-T1` 无条件成立 |
