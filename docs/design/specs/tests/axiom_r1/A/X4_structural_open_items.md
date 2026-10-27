# A-X4：结构未决项推演

> **线 / 阶段**：A / R1
> **基线**：`ee008a0`
> **范围**：U4、U5、U10，各 3 个场景，共 **9 个场景**。
> **发现统计**：`G` 1（🔴）；`K` 0；`L` 0；`P` 1（不计缺陷）。
> **阶段声明**：未读取 29 号、31 号报告，`reverify/`、`independent/`、其他线本轮产出或 `docs/log/`。本包只使用 R1 许可的公理稿、K0–K4 论证稿、存储域梳理、修改清单与现行规范。
> **结论速览**：A7 的方向成立，但不能把现行 `E0712` 原样当作其完备推论；A4/A5 的循环可经独立的“路径分类”概念消除；A14 可支撑数据竞争自由，但 `Send`/`Sync` 表是其必要实现规则，不是从一句话自动长出的定理。

---

## 1. U4：A7 地址稳定的覆盖面与副作用

### U4-1：四条目标规则的推导，及 `E0712` 的尺寸漏洞

```jenny fragment
// (a) SSO：val v = s.as_str(); consume(own s); print(v)
// (b) D-1′：async fn f(s: String) -> str { return s.as_str() }
// (c) N1：fn f(a: [4]u8) -> []u8 { return a[..] }
// (d) 小型包装结构体：
struct One { words: [1]i64 }
async fn small() -> i64 {
    var x: One = One { words: [7] }
    val v: []i64 = x.words[..]
    io.tick().await
    return v[0]
}
```

**逐语句状态**：

| 场景 | 视图实际目标 | 搬移/失效点 | A7 判定 |
| :--- | :--- | :--- | :--- |
| SSO | `String` 值内联字节，而非必然在 RC 母串 | `own`/覆写可搬动 String 值 | 禁跨越；A5 同时禁改写源 |
| D-1′ | 按值入帧的形参 | 完成出口释放帧 | 不得返回；A6 同时比较寿命 |
| N1 | 同步被调方副本 | 被调方出口副本失效 | 不得返回 |
| 小型 `One` | `x.words` 在异步帧内联存储 | `.await` 后帧可 `memcpy` 搬移 | **禁跨挂起** |

现行 `E0712` 只列“帧内 `String` / 局部 `[N]T` / >16B 值结构体”。`One` 总大小可不超过 16B，`Origin(v)` 的变量根是 `x: One`，不是直接声明的数组局部，因此按字面清单可能放行。帧搬移后 `v.ptr` 仍指旧帧地址，`v[0]` 构成 UAF。

- **推导结论**：
  - **SSO**：A7 可推出，但不能单独替代 A5 的内容稳定与寿命冻结。
  - **D-1′**：A7 + A6 可推出；“返回时结果槽已物化”不改变帧内目标已失效的事实。
  - **N1**：A7 + A6 可推出，与 `TrivialCopy` 本身无关，关键是“被调方副本”落点。
  - **`E0712`**：A7 可推出其意图，但**现行清单不是完备实现**。`A-X4/G-1`（🔴）：凡帧内可寻址位置派生的视图跨可能搬移点均须受限，不能按 `String`/数组/>16B 三个表面类型列举。
- **建议方向**：静态检查应以“目标的存储位置是否为可搬移帧内联位置”为准；尺寸与 `String` 状态只属后端布局，不进入安全判定。寄存器临时若其 Live 不跨挂起，不受影响。

### U4-2：`fiber.scope` 固定是区间属性，不是全局 Pin

```jenny fragment
async fn scoped(data: Vec<i64>) -> i64 ! AnyError {
    val view: []i64 = data.as_slice()
    fiber.scope(fn[data](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[data]() -> void ! AnyError { consume(data) })
    }).await?
    return view.len()
}
```

**状态**：`fiber.scope` 活跃期间，父帧地址固定；子借用延续至汇合点，A7 的前提满足。汇合后所有子借用结束，帧才可再次搬移。若 `view` 在汇合后继续存活，其来源是帧内 `data` 的内联头部还是外部原生缓冲须分别判断：`data.as_slice()` 指向 `Vec` 的原生缓冲，移动 `Vec` 头并不移动缓冲，所以可合法；若视图指向帧内数组，则仍受 U4-1 限制。

- **适用公理与条文**：A7、A12、A13；next/02 §1.3、§4。
- **结论**：固定只覆盖活跃 `fiber.scope` 调用区间。它不允许把“曾固定过”当作永久地址稳定，也不要求所有帧都 Pin。

### U4-3：A7 不错误禁止拥有者移动、堆缓冲与无视图搬移

```jenny fragment
var s: String = String.from_str("heap-long-string")
val t: String = own s                 // 无 Live 视图
var v: Vec<i64> = Vec.new()
val sv: []i64 = v.as_slice()
val moved: Vec<i64> = own v           // 有视图，拒；与缓冲是否搬移无关
```

**状态**：没有 Live 视图时，A7 不启动，拥有者可自由 `own`。`heap T`、`Vec` 缓冲、RC 母串、非移动 `gc` 对象、arena 已分配块和 handle 对象的位置不因移动其句柄/头部而移动；但 SSO 与帧内联位置会移动。若有视图指向 `Vec` 缓冲，A5/A6 仍禁止 `own v`，不是 A7 误把缓冲当成帧内位置。

- **结论**：A7 不推出“一切值不可移动”“所有 `String` 不可 `own`”“一切跨 `.await` 视图都禁止”。其必要限定是**视图目标的实际存储位置**与**Live 是否跨搬移/失效点**。
- **过度限制输入**：`A-X4/P-1`——若实现简单改成“含任何帧源的视图一律 `E0712`”，会误拒指向 `Vec`/堆缓冲的合法跨挂起视图；实现不得用变量根的类型替代目标位置分类。

**U4 总结论**：四条能统一，但须同时修订 `E0712` 的判定对象；A7 的例外通道与无副作用边界成立。

---

## 2. U5：消除 A4/A5 循环依赖

### U5-1：把路径分类抽成独立基本关系

**定义（不调用 A4 或 A5）**：

\[
EdgeKind(e)\in\{Own,View,Shared\},\qquad
PathClass(\pi)=Scan(EdgeKind(e_1),\ldots,EdgeKind(e_n)).
\]

- `Own`：内联字段、独占 `heap` 解引用、白盒容器元素、guard 解引用等；
- `View`：解引用已有视图；
- `Shared`：`gc`、arena、`shared`、`raw` 等进入另有别名/所有者的位置；
- `PathClass` 只保留“最后一条 `View`/`Shared` 边及其后全为 `Own`”的扫描结果，不读取 `Origin`，也不判断冻结。

**新依赖**：`PathClass ← 类型/载体封闭表`；`A4 ← PathClass + 已有视图 Origin`；`A5 ← PathClass + A1/A3`；`A6/A9/A12 ← A4/A5/A7`。A5 不再依赖 A4，A4 也不依赖 A5。

- **结论**：循环可消除，不需要把两条公理合并成一条更庞大的公理。

### U5-2：三种路径分别计算，验证定义无回指

```jenny fragment
// 甲：r.name.as_str()，r: Req，name: String
// 乙：r.path，path: str
// 丙：g.mid.items，g/mid 经 gc 边
```

**逐路径状态**：

| 路径 | `PathClass` | A4 的来源 | A5/A9 的处置 |
| :--- | :--- | :--- | :--- |
| 甲 | 全 `Own` | `Place(r)`（局部则 `{r}`） | A5 可冻结根 |
| 乙 | 最后为 `View` | 该字段已有的 `Origin`，即 `In(r)` | 递归处理该视图来源；不把 `Place(r)` 当唯一源 |
| 丙 | 最后为 `Shared` | `gc` 类别规则；视图流出另被 `E0215` 拒绝 | A5 不适用；A9 护最后的 `gc` 对象 `mid` |

- **结论**：三类都能在不调用对方公理的情况下计算；A4 的递归是针对已有视图的值来源，不是公理定义循环。

### U5-3：反证旧依赖表的虚假必要性与一个真实边界

```jenny fragment
// 对全 Own 路径，即使尚未给该表达式算出 Origin，仍可检查：
val v = r.name.as_str()
r = replacement   // A5 + A1/A3 已知 r 被冻结，拒绝
```

**状态**：A5 的合法性不需要先知道 `Origin(v)` 的具体集合，只需知道路径全 `Own`、根为 `r`、存在借用区间。反之，A4 计算 `r.name.as_str()` 的 `Place(r)` 也不需要证明冻结已经成立。

**真实边界**：若某载体的边种类依赖构造点信息，封闭表必须先提供保守答案；例如 `heap dyn` 是 `Own`，`gc dyn` 是 `Shared`，栈 `dyn` 是 `View`。不能在 A4/A5 内临时按名字猜。K4 的载体登记义务因此是 `PathClass` 的上游，而不是循环的第三部分。

- **结论**：**U5 已闭合**。修改 K0 §3.4 依赖表：删除 `A4 ↔ A5`，新增独立基本概念 `PathClass`；A5 对 `Origin` 的文字提及改为对根/路径的引用。

---

## 3. U10：A14、`Send`/`Sync` 表与数据竞争自由

### U10-1：可变独占值跨线程只读共享

```jenny fragment
var doc: heap Document = new heap Document { ... }
fiber.scope(fn[doc](mut s: FiberScope) -> void ! AnyError {
    s.spawn_parallel(fn[doc]() -> void ! AnyError { inspect(doc) })?
    s.spawn_parallel(fn[doc]() -> void ! AnyError { inspect(doc) })?
}).await?
```

**状态**：只读借用捕获不复制 owning 值；`heap Document` 仍只有一个所有者，父帧固定且等待汇合。两个线程同时只读要求 `Sync(Document)`；若其字段含可变共享但非同步的类型，结构归纳判否。任何 `mut` 捕获均被拒绝，故没有并发写者。

- **推导**：A14 + `Sync` 定义 + 结构化汇合 ⇒ 无数据竞争，且源在汇合前不死亡。
- **结论**：`heap U: Sync ⇔ U: Sync` 成立的前提是 `Sync` 只用于只读借用场景；不能把它解释为允许多个 owning 副本并发 `mut`。

### U10-2：四态 `shared`、String 与原子计数

```jenny fragment
val cfg: shared AppConfig = new shared own raw
val a: shared(mutex) Account = new shared(mutex) Account { ... }
val text: String = String.from_str("immutable")
// 多线程复制句柄/字符串；cfg 只读；a 经 lock 读写；text 只读。
```

**状态**：

- `String`：内容不可变，跨线程只读无数据竞争；`0b01` RC 原子增减避免计数竞争。SSO/字面量无共享计数写。
- `shared(readonly) U`：构造后不可写；跨线程读要求 `Sync(U)`，跨域值还要求 `Send(U)`。
- `shared(rwlock) U`：读锁下可并发读，写锁独占；载荷须 `Send ∧ Sync`。
- `shared(mutex) U`：所有访问互斥，载荷只须 `Send`；`Sync` 针对共享句柄本身的只读复制，不是无锁读载荷。
- `shared(atomic) U`：仅限原子可用标量，非原子复合载荷不能借此放行。
- `weak`：计数原子，`upgrade()` 条件递增，不复活已死对象。

- **结论**：这些行不是从“域隔离”单独演绎出的逻辑必然，而是各同步原语对 A14 的机制实现。公理须允许把已证明同步能力的内建类型登记为满足条件；否则会把所有同步原语都误判为额外公理缺口。

### U10-3：封闭否定、擦除、通道与数据竞争自由归纳

```jenny fragment
// 反例族：gc、handle、arena、borrow、raw、栈视图、LocalSender、
// 含上述字段的 heap/struct/Vec，以及 heap dyn / heap fn。
```

**逐类状态与推导**：

1. 视图、`raw` 与域绑定值先否定；聚合/容器按成员归纳，故不能靠包装绕过。
2. `heap dyn` / `heap fn` 的内容不由类型实参决定，类型层默认否；只在内建投递构造点逐项证明后放行，离开后重新保守。
3. `Fiber` 仅在零借用且整个帧 `Send` 时可跨域；`Send` 不替代生命期检查。`LocalSender/LocalReceiver` 域绑定且 `¬Send`，共享缓冲不能跨域。
4. `Completion*` 与 `Channel` 端点靠原子共享状态和 `Send(T)` 约束；端点本身 `¬Sync`，不承诺并发只读使用同一 owning 端点。
5. 全局 `static` 只收常量或合格 `shared`；`@tls` 随执行域，不是另一条隐式跨域通道。

**数据竞争自由归纳**：对每次跨域执行，只有四类位置可被两个线程接触：① `Send` 的独占移交，发送后只有一个写/读者；② `Sync` 的只读借用，无并发可变访问；③ `String` 的不可变共享母串与原子计数；④ `shared`/通道/同步原语，其内部协议定义互斥或原子访问。域绑定非原子结构与 `raw` 被排除。故任意读-写或写-写并发对只能落在③/④的受同步操作上，不构成未同步数据竞争。

- **结论**：**U10 可闭合**，前提是 A14 附三项不变式：封闭类型构造表、内建同步原语的协议义务、擦除/帧的构造点证明。`DomainBound` 的结构归纳属于必要前置，不可仍靠名单默认放行。
- **额外 P 输入**：`heap dyn`/`heap fn` 离开构造点后即使实际内容 `Send` 也会被拒，是已选的保守代价，不是安全缺陷；本包不另编号，与 K4 P 策略一致。

---

## 4. 未决项处置建议汇总

| 项 | 状态 | 建议 |
| :--- | :--- | :--- |
| U4 | 部分闭合，新增 1 个 🔴 | A7 保留；以“实际目标位置”重写 `E0712`，覆盖小型聚合与嵌套内联位置；不得把尺寸清单当公理 |
| U5 | 闭合 | 新增独立 `PathClass`；解除 A4/A5 双向依赖 |
| U10 | 可闭合 | A14 附封闭表 + 内建同步协议 + 构造点证明；按位置类别归纳数据竞争自由 |
