# M-X1：三项待推演（N2 / N3 / 计数环）

> **线**：M（主线）　**阶段**：R1　**基线**：`ee008a0`
> **对象**：[K0 第 3 版](../../../../memory/draft/k0_axiom_system_draft.md) §6 U1–U3；[推演计划](../../../../../plan/archive/axiom_round1_dry_run_plan.md) §4.1 判定标准
> **场景数**：U1 5、U2 5、U3 5，共 15
> **结论**：U1 **可构造**（🔴）；U2 **可构造**（🔴，条文两读，一读即 UAF）；U3 **只泄漏**（不达 UAF；K3-T1 须加“除计数环外”限定）
> **声明**：未读取计划 §3 列出的禁读材料。

---

## U1　N2：`async` 调用的 `mut` 实参在 `Fiber` 存活期间仅冻结

### 依据条文（现行）

- core/02 §3.1 第 3 条：`f(mut x)` 调用期间 `MutBorrowed`，**返回后恢复**；对 `async fn`，调用表达式产出冷 `Fiber` 即返回；
- core/03 §1.1：全部 `mut` 形参是借用实参，`Fiber` 的 `Origin` 为借用实参来源之并，“按 §3 公理冻结源”——即 `FrozenByView`，允许只读访问（core/02 §3.1 第 8 条、§2.1 前提列）；
- next/02 §1.3 保障二：`mut x: T` 按值搬入被调帧，被调方每个出口写回；“被调方不析构该形参，调用方随后按自己的路径析构一次”；写回“不对调用方的旧位置再做覆写或析构”；
- core/02 §3.1 第 7 条：覆写三步，旧值移入 `__old` 后析构；
- core/01 §3.2：`String` RC 堆态，按位搬移不 retain。

### S1-1　基础构造：经 `fiber.scope` 两个子任务交错

```jenny fragment
async fn rename(mut s: String) -> void ! AnyError {
    s = String.from_str("new")                   // ①
    io.sleep(10).await?                          // ② 覆写之后挂起
}

async fn caller() -> void ! AnyError {
    var name: String = String.from_str("old-name-long-enough-for-rc-heap")
    var slot: Fiber<void ! AnyError>? = rename(mut name)     // ③
    fiber.scope(fn[mut slot, name](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[mut slot]() -> void ! AnyError {     // 子任务 A
            if slot.take() is some(f) { f.await? }            // ④
        })
        s.spawn_local(fn[name]() -> void ! AnyError {         // 子任务 B
            fiber.check_alive(0)?                             // ⑤ 让出
            print(name.as_str())                              // ⑥
        })
    }).await?
}
```

| 点 | 状态 |
| :--- | :--- |
| ③ | 冷帧创建：`name` 的 16B 位模式搬入帧 `s`；母串 `rc = 1`（只有 `name` 计数，帧内副本不计数）。`slot` 为视图（`Fiber` 有借用实参），`Origin(slot) = {name}`；σ(`name`) = `FrozenByView(slot)` |
| 作用域体 | 闭包捕获 `[mut slot, name]`：`slot` 为 `Alive`（视图局部）可 `mut` 借用；`name` 只读借用与 `FrozenByView` 相容。两个子任务的捕获 `Origin` 都在 `fiber.scope` 调用之外（next/02 §4 规则 4.1 ✓）；A 为 `[mut slot]`、B 为 `[name]`，不同变量，无冲突（规则 4.2 ✓） |
| ④ | A 运行：`take()` 取出 `Fiber`（空位可表示位置，core/02 §3.3 第 2 类）；`f.await` 驱动 `rename` |
| ① | 帧内覆写：`__old` ← 旧位模式，写入新值，析构 `__old` → 母串 `rc` 1 → 0，**释放** |
| ② | `rename` 挂起，A 挂起 |
| ⑤⑥ | B 运行：`name` 的位置仍是旧位模式（写回尚未发生），`name.as_str()` 指向已释放母串 → **UAF** |

**结论**：可构造。所需条件全部来自现行条文，无一处被违反。

### S1-2　不经覆写：被调方 `drop` 不可行

`drop s` 对 `mut` 形参报所有权诊断（core/02 §3.4 第 3 条：`mut` 形参不拥有值）。排除；S1-1 的覆写是必要路径。✔ 已核对。

### S1-3　SSO 态

`name` 为 SSO 内联态时，位模式包含字节本身，帧内覆写只析构帧内副本（无堆释放）；B 读到旧字节——值过期但内存安全。**结论**：SSO 态不构成 UAF；RC 堆态是必要条件。

### S1-4　`heap T` 的 `mut` 形参

```jenny fragment
async fn reset(mut b: heap Buf) -> void ! AnyError {
    b = new heap Buf { len: 0 }       // 覆写：旧堆壳析构并释放
    io.sleep(10).await?
}
```

`mut b: heap Buf` 按值搬入帧（`mut` 形参一律搬入，保障二），帧内覆写释放旧壳；调用方位置仍是旧指针。按 S1-1 的交错，子任务 B 读 `buf.len` → **UAF**。**结论**：可构造，且不依赖 `String`，任何 `UniqueMove` / `SharedValue` 的 `mut` 实参都适用。

### S1-5　直接 `.await` 不可构造

`rename(mut name).await`：`Fiber` 是语句级临时值，调用方在 `.await` 处挂起，同一纤程内无代码可读 `name`；其他纤程要借 `name` 只能经 `fiber.scope` 捕获，而本语句不在作用域体内。**结论**：直接 `.await` 路径安全；风险只在“`Fiber` 先存入局部、再交给另一个执行者驱动”。

### U1 小结

- **可构造**（🔴）。最小条件：`mut` 实参为非平凡拥有类型（RC 态 `String`、`heap T` 等）；`Fiber` 存入局部；被调方在覆写后挂起；同一 `fiber.scope` 内另一子任务只读借用该实参；
- 修复方向 M-K2-02（存活期独占）可挡住全部路径：S1-1 中子任务 B 的 `[name]` 捕获命中 `MutBorrowed`，报 `E0106`；
- **待验证**：无（纯规则推演）。

---

## U2　N3：`LocalChannel<str>`

### 依据条文

- next/02 §7.1：`local_channel<T>(cap)` 不要求 `Send(T)`；`send(mut self, own v: T)`、`recv(mut self) -> T`；
- core/03 §1.3：“MVP 禁止构造视图元素容器（`Vec<str>`、`Vec<[]T>` 报 `E0203`）”；回归规则“元素为视图 → 容器整体传染为视图”尚未落地；
- core/03 §3.3a 调用方规则：`IsView` 的 `mut self` 吸收实参来源。

**条文两读**：`LocalChannel<T>` 是否属于 §1.3 的“视图元素容器”？

- **读法甲**：属于 → 构造 `local_channel<str>` 报 `E0203`，安全；
- **读法乙**：§1.3 只列 `Vec`，且标为 MVP 裁定；`LocalChannel` 是 vNext 标准库通道，不在其中 → 允许。

### S2-1　读法乙下的基础构造

```jenny fragment
async fn f() -> void ! AnyError {
    val (tx0, rx0) = local_channel<str>(1)
    var tx = own tx0
    var rx = own rx0
    {
        val s: String = String.from_str("temporary-long-string")
        tx.send(own s.as_str()).await?           // ① 视图入缓冲
        drop tx                                   // ② 发送端释放
    }                                             // ③ s 析构，母串释放
    val v: str = rx.recv().await?                 // ④
    print(v)                                      // ⑤ UAF
}
```

| 点 | 状态 |
| :--- | :--- |
| ① | `own` 视图实参按位复制；`send` 的 `mut self` 为 `tx`。若 `IsView(LocalSender<str>)` 为真，`Origin(tx) ∪= {s}`；若为假，不吸收 |
| ② | `tx` 为 `Alive` 的 `UniqueMove` 局部，`drop` 合法（即使 `Origin(tx) ∋ s`，`drop` 视图本身不受源冻结限制） |
| ③ | `s` 出块析构：此时没有任何存活视图的 `Origin` 含 `s`（`tx` 已释放；`rx` 从未吸收）→ 合法 |
| ④ | `recv` 的结果：`Origin = Origin(rx)`（`mut self` 单源直通）= `∅` 或 `{rx}`，不含 `s` |
| ⑤ | `v` 指向已释放母串 → **UAF** |

**结论**：读法乙下可构造，无论 `IsView(LocalSender<str>)` 取何值。

### S2-2　不经 `drop`：发送端与接收端寿命不同

去掉 ②，改为在块内先声明 `s`、再声明发送端 `t`（把 `tx0` 移入块内的 `t`）。块出口按声明逆序先析构 `t`、再析构 `s`；`s` 析构时已没有存活视图的 `Origin` 含 `s`，合法。之后 `rx.recv()` 同 S2-1 ④⑤。**结论**：可构造，不需要显式 `drop`。

### S2-3　跨纤程

接收端交给 `fiber.scope` 中另一个子任务，发送端在作用域体内发送局部字符串的视图后作用域体返回（局部析构），子任务随后 `recv`。作用域体闭包的局部不得被子任务借用捕获（规则 4.1），但这里子任务捕获的是 `rx`（作用域外），借用的不是局部，规则 4.1 放行。**结论**：可构造，且为跨纤程悬垂。

### S2-4　读法甲下

`local_channel<str>` 报 `E0203`，S2-1–S2-3 全部不可构造。

### S2-5　视图结构体载荷

`local_channel<Req>`，`Req { path: str, id: i64 }`。读法甲须依赖“结构体视图传染 + 容器整体传染”两步才能拒绝；后者未落地。读法乙同 S2-1。

### U2 小结

- **可构造**（🔴，按“条文两读、一读即 UAF”口径，与 31 号 C-60 同类）；
- 修复方向 M-K2-04（`LocalChannel<T>` 要求 `¬IsView(T)`）挡住全部路径，并消除两读；
- **附带发现**：`IsView(LocalSender<T>)`、`IsView(LocalReceiver<T>)` 在 `T` 为视图时的取值没有条文。M-K2-04 落地后该问题不再出现（`T` 不能是视图），登记为 `D` 类 🟡，随 M-K2-04 关闭；
- **待验证**：无。

---

## U3　计数环中的 `TreeOnly` 值

### 依据条文

- next/02 §7.1：`LocalChannel` 共享状态由两端点计数持有，环形缓冲 `RawBuf` 保存 `T`；
- next/05 §5.3：`ContainsGuard` 非树宿主不含 `LocalChannel`；
- next/03 §12：域结束第 2.1 步“表项计数必为 0，非零分支只作防御、保留表”；第 3 步撤销根登记、保留被保留表的复合根；第 5 步最终清扫；第 7 步清空 arena 表；
- next/02 §1.2 / next/03 §3.3 第 5 条：冷帧创建即登记根。

### S3-1　缓冲中滞留 guard

```jenny fragment
struct Msg { g: borrow Session, rx: LocalReceiver<Msg> }

async fn leak(h: handle Session) -> void ! AnyError {
    val (tx, rx) = local_channel<Msg>(1)
    var t = own tx
    val g: borrow Session = h.get()?
    t.send(own Msg { g: own g, rx: own rx }).await?    // ① 接收端进入自己的缓冲
    drop t                                              // ② 发送端释放
}                                                       // ③
```

| 点 | 状态 |
| :--- | :--- |
| ① | 缓冲持有 `Msg`，其中 `rx` 是共享状态的一个端点计数；`g` 持句柄表项读计数 1 |
| ② | 端点计数：`rx`（在缓冲内）= 1 → 共享状态不释放 |
| ③ | 函数返回，无局部持有共享状态 → **计数环**：共享状态 → 缓冲 → `Msg.rx` → 共享状态 |
| 之后 | 表项读计数永为 1：`h.invalidate()` 返回 `HandleError.Borrowed`（next/05 §2.2，先校验后改状态，安全）；`get_mut()` 返回 `Borrowed` |
| 域结束 | 第 2.1 步：表项计数非零 → 防御分支，保留句柄表与其复合根，直到进程结束（next/05 §2.2.1） |

**结论**：只泄漏。所有后续操作均以错误返回或进入防御分支，没有内存访问越界或释放后使用。

### S3-2　缓冲中滞留冷 `Fiber`

把 S3-1 的 `g` 换成冷 `Fiber`（帧含 `gc` 局部实参）。

| 时点 | 状态 |
| :--- | :--- |
| 环形成后 | 冷帧不被驱动、不被释放；帧的影子槽与复合根在创建时已登记，持续存在 → 帧内 `gc` 引用所指对象经根可达，不被后备追踪回收 |
| 域结束第 1 步 | 只终止**纤程**；冷帧不是纤程（未投递、未驱动），不在第 1 步处理范围 |
| 第 3 步 | 撤销全部根登记，含冷帧的登记 |
| 第 5 步 | 冷帧内 `gc` 引用的对象未标记 → 进入 W，按 §6.4 拆边、teardown；冷帧本身是原生内存，不在 W 中，不被拆边 |
| 之后 | 冷帧内的 `gc` 指针悬垂，但冷帧永不执行、永不析构（环中），**无人解引用** |

**结论**：只泄漏。但这里依赖一个**未写明的前提**：“域结束后不再有任何代码析构或执行该冷帧”。环中共享状态的端点计数永不归零，所以前提成立；但若有一个外部路径能在域结束后释放共享状态（例如共享状态被另一个域持有——`LocalChannel` 是域绑定 `¬Send`，不可能），则会二次 teardown。登记为 `L` 类 🟡：域结束协议应写明“计数环中滞留的冷帧永不再执行或析构”，作为第 5 步安全论证的一部分。

### S3-3　缓冲中滞留 `BumpArena`

`Msg { arena: BumpArena, rx: … }` 入环。域结束第 7 步清空 arena 表；`BumpArena` 永不析构，块永不释放（泄漏）；环中的 `BumpArena` 句柄与 arena 表项不再被访问。**结论**：只泄漏。

### S3-4　通过 `CompletionSender` / `CompletionFuture` 成环

`completion_channel<T>` 的结果槽保存 `T`，可在 `T` 中放入 `CompletionFuture<T>` 自身吗？`complete_ok(own self, own val: T)`：`val` 含等待端 `fut`，生产端 `self` 被消费。共享状态端点：生产端已消费（状态转 Resolved），等待端在结果槽内 → 计数环。`T` 须 `Send`（契约第 3 条），guard 与冷 `Fiber`（有借用时）`¬Send`；零借用冷 `Fiber` 若帧 `Send` 则 `Send`。滞留零借用冷 `Fiber`：同 S3-2。**结论**：只泄漏。

### S3-5　对 K3-T1 与其他不变式的影响

- K3-T1“域结束第 1 步后全部运行期借用计数为零”在 S3-1 下不成立，须加“除计数环中滞留的显式 guard 外”；next/05 §2.2.1 的防御分支正是这一情形的承接，所以安全不受影响；
- 隐式守卫不能进入缓冲（不可命名、不可移交，K3 §2.1），不受影响；
- arena 读者计数：只由隐式守卫与借用绑定持有，不能进入缓冲，不受影响；
- A10“持有者只能位于树形存储中”：S3-1 中显式 guard 的持有者是计数环中的缓冲，违反 A10 的字面表述，但不导致不安全。

### U3 小结

- **只泄漏**。与 K4 §6 F2 初判一致，按用户裁定取 **(b)**：登记为已接受边界；
- 须同步修订：
  1. K3-T1 加限定“除计数环中滞留的显式 guard 外”；
  2. A10 的“树形存储”表述改为“树形存储，或计数环中永不再访问的位置”，并在 A13 / next/03 §12 写明计数环中的冷帧与 guard 永不再执行、析构或解锁；
  3. 上述第 2 条为 `L` 类 🟡（落地缺口）；
- **待验证**：无。

---

## 发现汇总

| 编号 | 类 | 严重度 | 摘要 |
| :--- | :-: | :-: | :--- |
| M-X1/结论 U1 | — | 🔴 | N2 可构造（S1-1、S1-4） |
| M-X1/结论 U2 | — | 🔴 | N3 可构造（读法乙），条文两读 |
| M-X1/结论 U3 | — | — | 只泄漏 |
| M-X1/D-1 | D | 🟡 | `IsView(LocalSender<T>)` / `IsView(LocalReceiver<T>)` 在 `T` 为视图时无条文（随 M-K2-04 关闭） |
| M-X1/L-1 | L | 🟡 | 域结束协议未写明计数环中滞留的冷帧、guard 永不再执行或析构；A10 与 K3-T1 须加限定 |
