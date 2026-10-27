# A-X1：三项待推演结论

> **线 / 阶段**：A / R1（按公理推演）
> **基线**：`ee008a0`
> **主视角**：协议级——计数、见证、取消与故障时序、帧搬移与写回
> **范围**：U1（N2）、U2（N3）、U3（K4 计数环）；每项 5 个场景，共 **15 个场景**。
> **结论统计**：U1 **可构造**（🔴）；U2 **可构造**（🔴）；U3 **只泄漏**（不能构造 UAF，但会使 K3-T1 的无条件表述失效）。
> **阶段声明**：本包未读取 29 号、31 号报告，`reverify/`、`independent/`、其他线本轮产出或 `docs/log/`。K1–K4 论证稿正文所附的既有评审反例属于 R1 许可输入；本包未借历史缺陷清单扩展场景。
> **术语**：`rc` 为 String 母串或 `gc` 强引用计数；`KR` 为 arena 读者，`KA/KB` 为 `gc` 保活/访问能力；`F` 为冷 `Fiber`；`WB` 为 `mut` 写回。片段均为语义纸面模型，不代表本轮已获编译器验证。

---

## 1. 公共前提

1. K2 §3 的 `FrameBorrows` 决定执行期依赖；K2-T1 只说结果视图来源不超出这些依赖，**不代替**对 `mut` 写回目标本身的保护。
2. `async fn` 的 `mut` 形参按位搬入被调帧；正常、错误、取消出口先析构帧局部，再写回；故障拆除不写回（next/02 §1.3、§1.4、§11.3）。
3. 位模式副本不等于所有权副本。对 `String`，帧内副本与调用方位置暂时指向同一母串；帧内覆写会释放旧母串，而调用方位置在写回前仍是旧位模式。
4. `fiber.scope` 的捕获来源须在该调用之外，借用延长至汇合点，父帧固定且取消先等子帧终止。它只能证明源在**汇合前**存活，不能证明源在**汇合后**仍存活。
5. `LocalChannel` 是共享状态块；发送端与接收端是两个不同的值。`send` 的 `In(v) → mut self` 与 `recv` 的 `Origin(recv)` 不构成跨端点来源恒等式。
6. 下文把“现行漏洞”与“拟议修复”分开：**现行**指基线规范，**A3/A12/A10** 指 K0 第 3 版候选公理及已裁定的 K2–K4 方向。

---

## 2. U1：N2——`async` 的 `mut` 实参在 `Fiber` 存活期间仅冻结

### U1-1：两个结构化子任务交错，旧母串释放后仍读旧位模式

```jenny fragment
async fn rename(mut s: String) -> void ! AnyError {
    s = String.from_str("new-long-heap-string")
    io.sleep(10).await?
}

async fn caller() -> void ! AnyError {
    var name: String = String.from_str("old-long-heap-string")
    val fut = rename(mut name)
    fiber.scope(fn[own fut, name](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[own fut]() -> void ! AnyError { fut.await? })
        s.spawn_local(fn[name]() -> void ! AnyError {
            fiber.check_alive(0)?
            print(name.as_str())
        })
    }).await?
}
```

**逐语句状态**：

| 步骤 | 调用方 `name` | 被调帧 | 母串 `old` 的 `rc` | 时序后果 |
| :--- | :--- | :--- | :---: | :--- |
| `rename(mut name)` | 现行仅 `FrozenByView` | `s` 为位模式副本；`WB(name)` 待执行 | 2 个位模式指向，但只有一个 owning 值，语义引用数仍按一个所有权值管理 | 冷 `F` 存活，写回尚未发生 |
| 子任务 A 覆写 `s` | 旧位模式仍在原位置 | 帧内已是新值 | 旧值经覆写三步析构，`rc → 0`，母串释放 | 调用方位置成为悬垂位模式 |
| A 在 `sleep` 挂起 | 仍可被现行只读借用捕获 | 未到达 `WB` | 0 | B 获得执行机会 |
| B `print(name.as_str())` | 读取已释放母串 | A 仍挂起 | 0 | **UAF** |

`fut` 的 `Origin = {name}` 在 `fiber.scope` 调用之外，满足规则 4.1；B 对 `name` 的只读捕获在现行 `FrozenByView` 下也合法。因此两条拦截都没有命中。

- **适用公理与条文**：A2（调用方位置不是“完整存活值”）、A3（独占区间应延至 `F` 结束）、A12（异步边界须守恒）、A13（写回才结束协议）；next/02 §1.3、§4。
- **结论**：**可构造，🔴 UAF**。仅把 `F` 当普通视图并允许源只读，不能保证写回目标有效。

### U1-2：同一交错在取消出口同样成立；冷帧丢弃本身不复现

```jenny fragment
// 在 U1-1 的 A 完成覆写并挂起后，由父作用域取消其余任务；
// B 在取消完成前已被调度，仍执行 print(name.as_str())。
// 另一个函数只创建冷帧再 drop，不驱动：
async fn cold() -> void {
    var name: String = String.from_str("old-long-heap-string")
    val fut = rename(mut name)
    drop fut
    print(name.as_str())
}
```

**状态**：取消走 `(b)` 局部析构 → `(b′) WB`；在 `(b′)` 之前，调用方位置与 U1-1 一样仍是旧位模式。B 的读若发生在此之前，仍是 UAF。冷帧从未执行覆写，K2 §6 的丢弃序列把原值写回，随后解冻；`print` 读到的是有效旧值。

- **适用公理与条文**：A3、A13；next/02 §1.4 (b′)、K2 §6。
- **结论**：可构造路径包括**正常、错误、取消**，不只正常完成；冷帧丢弃不是反例路径。修复不能只改正常写回时点。

### U1-3：直接 `.await` 安全，但不是因为 `FrozenByView` 足够

```jenny fragment
async fn direct() -> void ! AnyError {
    var name: String = String.from_str("old-long-heap-string")
    rename(mut name).await?
    print(name.as_str())
}
```

**状态**：调用点 `name` 进入独占预订；`F` 在同一语句内被消费。被调帧覆写时，调用方已挂起，无法运行其他读取；恢复发生在 `WB` 之后，读到新值。

- **适用公理与条文**：A3 的区间终点可以是消费并写回完成；A13 的恢复次序。
- **结论**：不可构造 UAF。直接 `.await` 是修复后仍应保留的正例；不能用“调用方通常已挂起”推广到先存 `F` 的写法。

### U1-4：尝试非结构化投递与 `own` 逃逸均被其他规则挡住

```jenny fragment
var name: String = String.from_str("old-long-heap-string")
val fut = rename(mut name)
fiber.spawn_local(own fut)                 // 路径甲
val escaped: heap Fiber<void ! AnyError> = new heap own fut  // 路径乙
```

**状态**：`FrameBorrows(fut) = {PlaceRoot(name)}`，非零借用；路径甲在 `E0205` 被拒。路径乙不能靠拥有 `F` 消除其 `Origin`，仍受视图寿命约束，且 `TreeOnly` 不允许把它擦除藏入非树宿主。两条路都不能制造一个比 `name` 更长寿的合法驱动者。

- **适用公理与条文**：A6、A12、A14；K2-I1/I2、K4 `TreeOnly`。
- **结论**：这两条路径不可构造。N2 的最小可行路径是**同一 `fiber.scope` 内的结构化兄弟任务**，不是分离任务。

### U1-5：拟议 `MutBorrowed` 区间对五类操作闭合

```jenny fragment
val fut = rename(mut name)
print(name.as_str())          // 读
name = String.from_str("x")  // 写
other(mut name)              // mut 借用
consume(own name)            // 移交
// drop name                 // 提前析构
rename(mut name).await?
print(name.as_str())          // 写回后恢复
```

**状态**：从实参求值/打包到 `F` 被消费或析构期间，`σ(name) = MutBorrowed`；读、写、二次 `mut`、`own`、`drop` 全被拒。`.await`/取消/冷帧丢弃完成 `WB` 后恢复 `Alive`；故障拆除不写回，但调用方位置也随隔离单元丢弃，之后无合法读取。

- **适用公理与条文**：A3、A12、A13；K2 §5.2。
- **结论**：**U1 总结论：可构造**。A3 必须把 `async mut` 的独占区间定义为整个 `F` 存活区间，而不是仅函数执行期；M-K2-02 为必须项。不能把“读旧值”当成无害陈旧读，因为旧值占有的资源可已被释放。

---

## 3. U2：N3——`LocalChannel<str>` 跨端点丢失 `Origin`

### U2-1：发送作用域结束后释放源，接收作用域再读通道中的视图

```jenny fragment
async fn leak_channel() -> void ! AnyError {
    val (tx, rx) = local_channel<str>(1)
    var name: String = String.from_str("local-heap-string")
    fiber.scope(fn[own tx, name](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[own tx, name]() -> void ! AnyError {
            tx.send(name.as_str()).await?
        })
    }).await?
    drop name
    fiber.scope(fn[own rx](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[own rx]() -> void ! AnyError {
            val text = rx.recv().await?
            print(text)
        })
    }).await?
}
```

**逐语句状态**：

| 步骤 | 通道/来源状态 | 静态结果（现行） | 运行期后果 |
| :--- | :--- | :--- | :--- |
| `send(name.as_str())` | 视图指向 `name` 母串；`send` 只把来源并入 `mut tx` | `Origin(tx) ∋ name`，合法 | 缓冲槽保存 `{ptr,len}`，不 retain |
| 第一作用域汇合 | `tx` 端点析构，共享缓冲仍被 `rx` 持有 | `name` 的借用结束 | 视图仍在缓冲中 |
| `drop name` | `name` 不在接收结果的 `Origin` 中 | 合法 | 母串释放 |
| `recv()` | `Origin(text)` 只能来自 `rx` | 不知道发送端来源 | 返回悬垂视图 |
| `print(text)` | 已释放母串 | 无拦截 | **UAF** |

`recv` 不可能从“接收端 `rx`”推出发送时 `name` 的来源；把来源留在 `tx` 的 `Origin` 中也不能随端点析构自动转移到 `rx`。

- **适用公理与条文**：A4（来源完整）、A6（寿命）、A12（容器/异步边界守恒）；K2 §7.2；next/02 §7.1。
- **结论**：**可构造，🔴 UAF**。这是通道类型的边界漏洞，不是简单“发送端忘记冻结”可修复的问题。

### U2-2：`LocalChannel<String>` 的拥有型载荷不共享该缺陷

```jenny fragment
val (tx, rx) = local_channel<String>(1)
var name: String = String.from_str("local-heap-string")
tx.send(name).await?       // SharedValue 复制，retain；源变量仍有效
// 或 tx.send(own name).await?，所有权进入通道
```

**状态**：`String` 是拥有型 `SharedValue`，进入通道的是独立强引用或移交后的 owning 值；接收结果拥有同一母串的合法计数。发送方局部死亡不减少接收方持有的那份引用。

- **适用公理与条文**：A1、A12；core/02 的特征分流、next/03 §7 的白盒活槽义务。
- **结论**：不可构造 UAF。N3 的最小限制应针对 `IsView(T)`，无需扩大为 `LocalChannel` 全域禁用。

### U2-3：`Channel<str>` 与跨域 `CompletionFuture<str>` 已由 `Send` 拒绝

```jenny fragment
val (tx, rx) = channel<str>(1)       // Channel<T: Send>
// CompletionFuture<str, E> 经 SyncContext.spawn / spawn_parallel 返回时 T: Send
```

**状态**：`IsView(str) ⇒ ¬Send(str) ∧ ¬Sync(str)`；泛型约束在实例化点报 `E0704`。不存在可运行的跨域悬垂场景。

- **适用公理与条文**：A14；next/02 §3、§5.1。
- **结论**：不可构造。方案 B 不把 `¬IsView` 复制到这些端点，避免冗余规则。

### U2-4：零借用 `spawn_local` 返回静态视图仍安全

```jenny fragment
async fn static_text() -> str { return "literal" }
val fut = fiber.spawn_local(static_text())?
val text = fut.await?
print(text)
```

**状态**：`FrameBorrows = ∅`；K2-T1 推出结果与 `mut` 去向的来源只可能为 `Static`。缓冲只保存指向静态区的视图，任务和调用方帧先后死亡都不影响它。

- **适用公理与条文**：A4、A6、A12；K2-I1/K2-T1。
- **结论**：不可构造 UAF。保留此正例可区分“零借用纤维结果”与“任意 `LocalChannel` 载荷”。

### U2-5：`LocalChannel<[]u8>` 的同族路径与拟议拦截

```jenny fragment
val (tx, rx) = local_channel<[]u8>(1)
var bytes: [4]u8 = [1, 2, 3, 4]
// 第一作用域：tx.send(bytes[..]).await?
// 作用域返回后 drop bytes 的等价出口；第二作用域：print(rx.recv().await?[0])
```

**状态**：数组切片没有 RC；`send` 只复制切片描述符。与 U2-1 一样，源在接收前死亡即 UAF。`LocalChannel<T>` 在定义/实例化处要求 `¬IsView(T)`，则 `str`、`[]u8`、含视图字段的结构体都在构造点报 `E0203`，上述路径不能进入运行期。

- **适用公理与条文**：A12 的容器条；K2 Q4 方案 B。
- **结论**：**U2 总结论：可构造**。M-K2-04 为必须项；在通道类型定义处拒绝比试图给共享缓冲附加隐式来源图更符合现有边界，也避免新增一种运行期见证。

---

## 4. U3：计数共享原生状态中的 guard / 冷 `Fiber`

### 4.1 公共计数环模型

以下用两个本地通道构造环，避免假设 `LocalSender` 可复制：

```jenny fragment
struct Cell {
    next: LocalSender<Cell>?
    guard: borrow Session?
    task: Fiber<void ! AnyError>?
}

val (tx_a, rx_a) = local_channel<Cell>(1)
val (tx_b, rx_b) = local_channel<Cell>(1)
// A 发 cell_a{next: tx_b, …}；B 发 cell_b{next: tx_a, …}。
// 两次发送完成后 drop rx_a、drop rx_b；不再保留外部端点。
```

**环状态**：通道 A 的缓冲拥有 `cell_a → sender_b`；通道 B 的缓冲拥有 `cell_b → sender_a`。每个共享状态块都因对端缓冲中的 sender 保持正计数，外部端点全部死亡后计数也不能归零。guard 或冷 `Fiber` 是 `Cell` 的可选字段时随环滞留。

**共同安全判断**：环不可达后，没有任何用户操作能再取得其中的 guard 或 `Fiber` 并访问目标。泄漏不是安全证明；下面逐场景检查是否能经域结束、最终清扫或防御分支重新获得访问。

### U3-1：guard 在环中——只泄漏，但 K3-T1 不再无条件成立

```jenny fragment
// cell_a.guard = h.get()?，cell_a.next = tx_b；
// cell_b.next = tx_a；形成上述环后丢弃全部接收端。
```

**逐语句状态**：

1. `get()` 成功：句柄表项 `borrow = 1`；guard 的所有权移入 `cell_a`。
2. 环闭合且外部端点死亡：guard 没有运行析构的出口，`borrow` 保持 1；对象与 guard 均不可达。
3. 域结束第 1 步终止纤程：环不属任何纤程拥有的树，故没有 LIFO 可释放它。
4. 句柄表 `Destroying`：该项 `borrow != 0`，走 `gen++`、不析构、不释放的防御分支，记录 `HANDLE_DESTROY_WITH_LIVE_GUARD`；表和对象保留到进程结束。

- **适用公理与条文**：A10、A11、A13；next/05 §2.2.1、§5.3；K3 §7.1；K4 §6 F2。
- **结论**：**只泄漏**。不能经 guard 再访问已失效对象；但“第 1 步之后全部计数为零”被直接证伪。K3-T1 须排除不可达计数环，或改为“所有可经树形所有者到达的见证已释放；剩余只能进入已规定的泄漏防御分支”。

### U3-2：冷 `Fiber` 在环中——根登记可能残留，不能推出 UAF

```jenny fragment
// cell_b.task = some_async_fn(own resource)；cell_b.next = tx_a；
// cell_a.next = tx_b；形成环。
```

**状态**：

1. 冷帧创建时自登记直接 `gc` 槽与复合根；`TreeOnly` 为真，但当前规则允许它进入 `LocalChannel`。
2. 环闭合后，冷帧没有 `.await`、投递或丢弃事件，故没有正常、取消或冷帧丢弃出口；帧与实参滞留。
3. 域结束第 1 步找不到这个帧的所有者；第 3 步撤销根登记后，它不再是追踪根。其内部 `gc` 强引用仍是真实计数持有位置；最终清扫可回收没有其他根可达的 `gc` 对象，但不会因此执行或释放这个原生计数环。
4. 没有路径再取得 `Fiber` 并 `.await`，所以写回槽、结果槽或帧内视图不会被后来读取。

- **适用公理与条文**：A10、A11、A12、A13；next/03 §3.3 第 5 条、§12；K4 §4.3。
- **结论**：**只泄漏**（帧、环状态及可能的非 GC 资源）。没有发现由“先摘根”导致的可访问 UAF；不可访问的原生环不是后备追踪可达根。

### U3-3：环中冷 `Fiber` 带 `mut` 写回目标——不写回，目标随域丢弃

```jenny fragment
async fn update(mut x: String) -> void { x = String.from_str("new") }
// cell_b.task = update(mut external)；环永久不可达。
```

**状态**：`external` 的 `MutBorrowed` 区间在词法模型中依赖 `F` 结束；环永不结束使该区间不能正常闭合。域故障拆除/域结束不写回，调用方位置随同一隔离单元丢弃；之后没有合法读取点。

- **适用公理与条文**：A3、A12、A13；next/02 §11.3。
- **结论**：**只泄漏与语义资源滞留**，不能构造释放后访问。修复 N2 时还必须让静态 `MutBorrowed` 不依赖一个可能永不结束的运行期环来避免编译器卡住；其检查可在创建 `LocalChannel<T>` 时拒绝 `TreeOnly(T)`，或把永久滞留登记为已接受边界，不需要新增写回协议。

### U3-4：环中含 `gc` 强边——最终清扫不等于原生环回收

```jenny fragment
struct GCell {
    next: LocalSender<GCell>?
    node: gc Node?
}
// 以 GCell 替代 Cell 构成双通道环，外部根全部消失。
```

**状态**：通道共享状态的原生计数不归零；环中 `node` 的 `rc` 仍大于零，但这些 `rc` 来自不可达环，不能阻止后备追踪。若通道状态没有从根登记可达，最终清扫把 `node` 判为白对象并回收；原生 `GCell` 和 sender 仍泄漏，内部残留位模式不可再访问。

- **适用公理与条文**：A9–A13；next/03 §6.4、§7；next/02 §3 的活槽追踪义务。
- **结论**：**只泄漏**。后备追踪回收的是 `gc` 对象，不会把原生计数环变成可访问对象，也不会运行其 guard/Fiber 的用户级清理。

### U3-5：打破环与永久环分岔；处置边界

```jenny fragment
// 在丢弃 rx_a 之前，先 let cell_a = rx_a.recv().await?：
// 取出 cell_a 后，A 缓冲变空；随 cell_a / rx_b 的正常析构，两个状态块可依次归零。
```

**状态**：只要环在域结束前被外部接收端打破，guard 与冷 `Fiber` 重新进入树形所有权路径，按 A10/A13 正常析构、写回和摘根。永久环则无此路径。

- **适用公理与条文**：A1、A10、A13；K4 F2 的 (a)/(b) 选项。
- **结论**：**U3 总结论：只泄漏**，但不能保留 K3-T1 的无例外原句。按已裁定条件，K4 F2 可采用 (b) 登记已接受边界，无需把 `LocalChannel` 和完成信源对全部列为 `TreeOnly` 禁宿主；配套必须：
  1. K3-T1 改成排除“不可达原生计数环中滞留的见证”，不再声称绝对全零；
  2. 保留句柄表 `Destroying` 的泄漏防御分支，不能把它改成不可达内部错误；
  3. 在 A10/A13 或 K4 中明确：该边界仅损失回收确定性，不提供任何重新访问通道，域结束不得等待这些环；
  4. 不违反 K3-T1 之外的不变式：A11 的失效检出仍先于访问，A12 的 `Send`/零借用检查不被绕过，A13 的正常出口仍恰好一次。

---

## 5. 对公理修订的直接输入

| 项 | 结论 | 必须进入公理体系的语义 |
| :--- | :--- | :--- |
| U1 / N2 | 可构造 UAF | A3：`async mut` 从实参打包至 `F` 消费/析构完成均为 `MutBorrowed`；A13：正常、错误、取消在写回后才结束，故障拆除目标同域丢弃 |
| U2 / N3 | 可构造 UAF | A12：`LocalChannel<T>` 要求 `¬IsView(T)`；不以通道两端的 `Origin` 冒充跨端点守恒；静态视图结果仍可由零借用 `Fiber` 经 `spawn_local` 返回 |
| U3 / K4 F2 | 只泄漏 | A10：树形宿主规则不蕴含“原生计数环不存在”；A13/K3-T1 对不可达环的见证采用泄漏边界，域结束防御分支保留；若未来新增从环恢复访问的 API，本结论须重推 |
