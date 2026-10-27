# A-X5：对抗推演——缺口、冲突与过度限制

> **线 / 阶段**：A / R1
> **基线**：`ee008a0`
> **范围**：32 个场景；A1–A14 每条至少 2 个。三类：(a) 满足公理仍不安全；(b) 公理结论冲突；(c) 安全常见写法被拒。
> **统计**：`G` 5 组（其中 4 组与 X1/X2/X4 同根，汇总须去重）；`K` 2（🟠 1 / 🔴 1）；`P` 6；`D` 0。场景“通过/拒绝”指按候选公理及已裁定方向推演，不是编译器实测。
> **阶段声明**：未读取 29 号、31 号报告，`reverify/`、`independent/`、其他线本轮产出或 `docs/log/`。

---

## A1：所有权树

### X5-01（规则反例）：`own` 后使用不能靠另一公理放行

```jenny fragment
val p = new heap Node { value: 1 }
consume(own p)
print(p.value)
```

**状态**：`own` 使原槽 `Moved`，新根唯一；若允许读取，A2 的“腾空位置不可当活值”也被违反。**适用**：A1/A2。**结论**：拒绝；未发现缺口。

### X5-02（交界反例）：共享对象字段不能按独占树规则部分移出

```jenny fragment
val h: heap Node = own g.node   // g: gc Box，另有别名 g2
print(g2.node.value)
```

**状态**：若只看 A1 的“字段有所有者链”，会误以为可移动；但共享宿主的其他别名仍看到被挖空字段。**适用**：A1/A2/A9。**结论**：`E0208`；A2 是必要补充，A9 不能单独决定所有权移出。无新缺口。

## A2：完整性

### X5-03（故障交错）：构造事务中途失败

```jenny fragment
val p = new heap Pair { a: make_a(), b: fail_b() }
```

**状态**：`a` 已求值为临时，`b` 故障；若壳提前分配且可被钩子等路径观察，就有半构造值。**适用**：A2/A13。**结论**：只展开 `a` 临时，壳不可达；规则闭合。

### X5-04（写回交错）：帧覆写后、写回前的调用方位置

```jenny fragment
val fut = rename(mut name)  // name: String
// 另一子任务在 rename 覆写后读取 name
```

**状态**：调用方位置保留旧位模式，旧母串已释放，既不是完整活值也不是合法腾空值。**适用**：A2/A3/A13。**结论**：与 X1-U1 同根的 **A-X5/G-1（🔴，去重）**；N2 独占区间修复覆盖。

## A3：借用状态

### X5-05（求值次序）：同根 `mut` 与只读实参

```jenny fragment
f(mut a, a)
```

**状态**：第一实参先预订，第二只读求值可完成；入口激活时仍存在同根借用，必须拒绝。**适用**：A3 + K6 求值前提。**结论**：`E0106`；没有“先全部求值再检查”的窗口。

### X5-06（冲突）：`arena(mut)` 的别名写与绝对 `mut` 独占

```jenny fragment
fn bump(mut x: Counter) { x.n += 1 }
val a: arena(mut) Counter = new arena(mut ar) Counter { n: 0 }
val b: arena(mut) Counter = a
a.get_mut()?.bump()
b.get_mut()?.n = 9
```

**状态**：两个 `TrivialCopy` 指针副本可在同一用户调用交错期间指向同一对象；A3 写“`mut` 借用独占”，next/04 却明确接受这种别名写“不造成内存不安全”。KR 只保活，不互斥。**适用**：A3/A9。**结论**：**A-X5/K-1（🟠）**：不是 UAF，而是公理文字冲突。A3 应把“独占”限定为静态根/所有权路径的权限与内存安全，不断言所有共享存储的 `mut self` 都没有其他别名写；平凡 arena 的快照/浅复制与可交错写应显式列为例外或独立类别规则。

## A4：来源

### X5-07（混合视图结构体）：已有视图字段与自有字段不能同源

```jenny fragment
struct Req { path: str, name: String }
fn name_view(r: Req) -> str { return r.name.as_str() }
```

**状态**：`path` 的来源是 `In(r)`，`name` 的目标来自 `Place(r)`；合并成 `Origin(r)` 会漏冻 `r`。**适用**：A4/A5/A6。**结论**：双令牌与 `PathClass` 拦截；无新增缺口。

### X5-08（容器边界）：通道两端来源不守恒

```jenny fragment
tx.send(name.as_str()).await?
drop name
val text = rx.recv().await?
```

**状态**：发送端的 `Origin` 不会成为接收端的 `Origin`；A4 若只在函数调用内传播，缓冲中的实际存储已漏记。**适用**：A4/A6/A12。**结论**：与 X1-U2 同根的 **A-X5/G-2（🔴，去重）**；`¬IsView(T)` 关闭。

## A5：冻结

### X5-09（共享边）：冻结一个 `gc` 别名不够

```jenny fragment
val s = borrow_items(g1)
g2.items.clear()
use(s)
```

**状态**：`g1/g2` 同指；冻结 `g1` 不能阻止 `g2` 写入。**适用**：A5/A9。**结论**：A5 只适用于全所有权路径，本例必须由 A9 的 O 上访问登记承接；无缺口。

### X5-10（过度限制）：RC 母串地址稳定时仍禁 `own String`

```jenny fragment
var s = String.from_str("a-long-heap-backed-string")
val v = s.as_str()
val t = own s
print(v)
```

**状态**：若已知是 RC 母串，移动 16B String 头不移动母串，且 `t` 保持计数；此程序实际安全。静态规则不看运行态，统一禁止。**适用**：A5/A7。**结论**：**A-X5/P-1**。保留保守策略；除非未来引入可证明的表示状态，不为它放宽。

## A6：寿命

### X5-11（语句临时）：吸收进长寿位置

```jenny fragment
set(mut h, read_line().as_str())
```

**状态**：`Temp_stmt` 在分号死亡，`h` 继续存活。**适用**：A4/A6/A12。**结论**：调用点 `E0207`；规则闭合。

### X5-12（冲突）：视图宿主的析构钩子使“视图已结束”失真

```jenny fragment
var g: Holder = Holder.new()  // Holder 含 str，且有用户 drop 钩子
val t: String = String.from_str("text")
set(mut g, t.as_str())
// 块出口：LIFO 先析构 t，再运行 g.drop()；钩子读取 g.s
```

**状态**：按 core/03，块出口先结束局部视图 Live；按 A13，逆序析构先 `t` 后 `g`。钩子在 `g.s` 表面 Live 已结束后仍实际读取它，源已死亡。**适用**：A6/A10/A13。**结论**：**A-X5/K-2（🔴）**。Q6 必须在落地前裁定：禁视图类型用户钩子，或规定所有源先于宿主析构并验证；不能用“Live 在块末结束”掩盖析构中的实际访问。

## A7：地址稳定

### X5-13（尺寸边界）：小型聚合跨帧搬移

```jenny fragment
struct One { a: [1]i64 }
// val v = x.a[..]; io.tick().await; return v[0]
```

**状态**：`x: One <=16B`，现行清单可能放行；帧 `memcpy` 后旧指针失效。**适用**：A7/A12。**结论**：与 X4/G-1 同根的 **A-X5/G-3（🔴，去重）**；按实际目标位置拦截。

### X5-14（过度限制风险）：堆缓冲不是帧内位置

```jenny fragment
val v: Vec<i64> = make_vec()
val s: []i64 = v.as_slice()
io.tick().await
print(s[0])
```

**状态**：`v` 头可入帧并搬移，元素缓冲仍在原生堆且地址稳定；冻结阻止扩容/析构。**适用**：A5/A7。**结论**：合法；**A-X5/P-2** 记录“按根类型一律禁跨挂起”的实现误伤风险，而非要求改规范。

## A8：空间安全

### X5-15（下标）：先证明或先检查

```jenny fragment
print(s[i])
```

**状态**：`i<0` 或 `i>=len` 时不能先读再报错。**适用**：A8。**结论**：运行期检查或静态证明；`uncheck` 未证明报 `E0711`，无缺口。

### X5-16（可空/失效）：arena 访问的先后次序

```jenny fragment
val n = ptr.get()?
print(n.name)
```

**状态**：空或 gen 失配不得读取 `ptr.obj`；成功后 KR 防块提前释放。**适用**：A8/A9/A11。**结论**：`get` 先校验再取计数/借用，错误可处理；无缺口。

## A9：共享边见证

### X5-17（多跳路径）：只护最外对象不够

```jenny fragment
val items = borrow(g.mid.items)
g.mid = other
use(items)
```

**状态**：最后被借位置在 `mid` 内；只保 `g` 不保 `mid` 会使 `mid` 释放。**适用**：A4/A9。**结论**：KA/KB 都锚定最后的 `gc` 对象 `mid`；无新增缺口。

### X5-18（能力混淆）：`clear()` 可消除 KB，不必然消除 KA

```jenny fragment
borrow(o.items)
o.items.clear()  // 白盒操作，但释放元素中的 gc 强引用
```

**状态**：区间没有用户代码不代表没有强引用释放；KA 与 KB 的消除条件不同。**适用**：A9/A10。**结论**：KB 可消除，KA 只有另有强根覆盖才能消除；三能力分别证明成立。

### X5-19（非借用值）：普通 `gc` 局部跨安全点

```jenny fragment
val g: gc Node = existing
make_gc()
use(g)
```

**状态**：即使没有任何“从 g 内部派生的借用”，后备追踪仍须知道 `g` 是根；A9 的借用文字未要求。**适用**：A9/A10/A11。**结论**：与 X2/G-1 同根的 **A-X5/G-4（🔴，去重）**；需强共享边守恒公理。

## A10：见证持有

### X5-20（正常逃逸）：guard 在帧拥有的树中

```jenny fragment
val g = h.get()?
val boxed = new heap GuardBox { guard: own g }
drop boxed
```

**状态**：`boxed` 是帧拥有的独占树，析构沿树到达 guard 并解锁。**适用**：A1/A10/A13。**结论**：合法，恰好一次；无缺口。

### X5-21（非树之外）：原生计数环中的 guard

```jenny fragment
// LocalChannel 双通道环，Cell 内含 guard；外部端点全丢
```

**状态**：guard 不在 `gc/shared/@tls` 等非树宿主，却也不在任何可析构树中；计数不归零。**适用**：A10/A11/A13。**结论**：与 X1-U3 同根的 **A-X5/G-5（🟠，去重）**：只泄漏但推翻绝对 K3-T1。不是 UAF；保留域销毁防御分支。

### X5-22（擦除绕过）：把冷 `Fiber` 包进 `heap dyn` 再入 `gc`

```jenny fragment
struct Runner { f: Fiber<void ! AnyError> }
val d: heap dyn Run = new heap own Runner { f: fut }
g.runner = own d
```

**状态**：若只检查直接 `new gc Runner`，`TreeOnly` 被擦除绕过；冷帧同时自登记根又被 `gc` 拥有。**适用**：A10/A12/A13。**结论**：擦除点 `E0335`；无新增缺口。

## A11：两段死亡与失效检出

### X5-23（两个窗口）：活 guard 与陈旧句柄

```jenny fragment
val g = h.get()?
h.invalidate()       // 应得 Borrowed
// g 死亡后 h.invalidate() 成功；之后 h.get() 得 Invalid
```

**状态**：窗口 A 由计数阻释放，窗口 B 由 gen/type_id 阻访问。**适用**：A9/A10/A11。**结论**：闭合；同型 gen 回绕仍是已声明逻辑边界，非内存安全反例。

### X5-24（延迟回收）：域先死、读者后死

```jenny fragment
val b = n.get()?
drop arena
print(b.name)
// b 死亡后块才释放
```

**状态**：`gen++` 使新访问失效，KR>0 保留旧块；既有 `b` 可读。**适用**：A9/A10/A11/A13。**结论**：闭合；逻辑死亡不等于立即回收，不能把 `drop arena` 直接当 UAF。

## A12：边界守恒

### X5-25（零借用判定）：无返回视图也会借用执行期实参

```jenny fragment
async fn inspect(p: heap Node, s: str) -> i64 { ... }
val fut = inspect(p, text)
drop p
fut.await
```

**状态**：`Flow=∅` 但执行期仍读 `p/s`。**适用**：A3/A6/A12。**结论**：`FrameBorrows` 由落点正向定义，`drop` 拒绝；无缺口。

### X5-26（谓词差异）：`MayContainStrongGc` 与 `TreeOnly` 不能用同一策略

```jenny fragment
val f: heap fn() -> void = new heap fn[own node]() { use(node) }
val t: Fiber<void ! AnyError> = make_task()
```

**状态**：闭包内容未知，追踪须保守+描述符；冷帧则自登记根且须限制宿主。统一“都保守可能含”会重复追踪/二次拆除。**适用**：A10/A12。**结论**：逐谓词 F/R/D/P/V/E 封闭；无缺口。

### X5-27（过度限制候选）：静态视图经零借用 `spawn_local`

```jenny fragment
val future = fiber.spawn_local(static_text())?
val s = future.await?
```

**状态**：`FrameBorrows=∅`，结果只可能 `Static`。**适用**：A4/A6/A12。**结论**：合法；若采用四类端点一律 `¬IsView`，会构成 **A-X5/P-3**。已选方案 B 避免此代价。

## A13：出口

### X5-28（取消）：守卫释放与 `mut` 写回次序

```jenny fragment
// async 帧持 KA/KB/KR，收到 ACTION_CANCEL
```

**状态**：(b) LIFO 先释放守卫，(b′) 再写回；写回目标若是帧内 `mut` 副本，不依赖已释放的 gc/arena 守卫。**适用**：A9/A10/A13。**结论**：次序闭合；若写回目标在调用方经 `gc` 路径，则非结构化/直接规则须另证，但 `mut` 落点是异步帧副本，调用方既有冻结/守卫覆盖整个 Fiber 区间。

### X5-29（冷帧）：只读 String 副本不得二次析构

```jenny fragment
val fut = readonly_async(name)  // name: String 按位搬入帧
drop fut
```

**状态**：帧含位模式副本但调用方仍是所有者；own 实参须析构，`mut` 写回原值，只读 String 副本不析构。**适用**：A1/A3/A13。**结论**：K2 冷帧序列恰好一次；无缺口。

### X5-30（拆除续点）：最终清扫中故障后的恢复位置

```jenny fragment
// 域结束：纤程已终止，句柄表已处理，最终清扫的某字段钩子发生可恢复故障
```

**状态**：不能从头再处理句柄表，也不能跳过剩余白对象直接清元数据；当前 A13 只有大序，未给每步状态与幂等条件。**适用**：A2/A10/A11/A13。**结论**：**K7 前提缺口**（登记到 X7，不另造 G 编号）；A13 尚不能宣称全部出口闭合。

## A14：域隔离

### X5-31（worker 资源宿主）：无执行域不等于无表

```jenny fragment
// WorkStealing 任务内 new arena、rcheck；随后 .await
```

**状态**：worker 各有 arena/借用侧表；若相关值跨 `.await`，恢复可换 worker，表项错位。`!Send` 帧要求使这些值静态不能跨挂起。**适用**：A7/A12/A14。**结论**：同一次 step 内获取/释放，闭合；`DomainBound` 与 `Send` 必须覆盖全部跨挂起局部。

### X5-32（擦除域绑定）：`ThreadLocal<heap dyn P>`

```jenny fragment
// 具体类型含 gc，先擦除为 heap dyn P，再放入 ThreadLocal
```

**状态**：若 `DomainBound` 只按外层名字判否，OS TLS 会持与迁移域不对应的 `gc`。**适用**：A12/A14。**结论**：擦除载体保守真，构造点证明不含才可豁免；`E0713` 拦截，无新增缺口。

---

## 5. 对抗结论

1. **真正的新公理冲突是 K-1/K-2**：K-1 不是要求加强运行期检查，而是要求收窄 A3 的“独占”语义；K-2 说明 Q6 不是单纯诊断登记问题，而是 A6/A13 的时序冲突。
2. **G 类多与专项包互证**：N2、N3、A7 尺寸漏洞、普通强根、计数环分别与 X1/X2/X4 汇合；32 号汇总应合并而非重复计数。
3. **P 类不阻塞安全完备**：String 移动、堆缓冲跨挂起、全端点禁视图、只读 `gc` 视图、擦除后的实际 Send、`LocalChannel` 任务队列均可留作表达力实测，不为降低误拒而先放松公理。
4. **本轮未发现需要新增运行期见证的场景**：所有安全缺口都能由静态限制、已有 KA/KB/KR、已有防御分支或公理文字修正承接。
