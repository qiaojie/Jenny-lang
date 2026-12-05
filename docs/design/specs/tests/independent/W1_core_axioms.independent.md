# W1 独立纸面推演：核心公理（core/01–04）

> **基线**：`80e2b03`
> **工作包**：W1，依据 [`docs/plan/full_dry_run_plan.md`](../../../../plan/archive/full_dry_run_plan.md) §2、§3、§4、§6。
> **范围**：所有权状态机全部状态及合法/非法转移；借用绑定三禁忌；视图冻结、Origin 并集与返回视图三层规则；`Fiber` 视图判定；`String` 三态与计数边界；算术故障；错误值、字符串节点与 parent 节点链；`ErrorTrace`；故障分级、归级与析构路径。
> **边界假设**：采用总计划 §2.2。跨域只经 `Send` 值的 `own` 移交；不推演 FFI、`raw T` 表示、跨域迁移、分配器/阈值实现及 L2 性能。`Fiber`、跨域错误和故障隔离只推演 core/01–04 直接引用的 vNext 条文；W2–W7 的存储域内部、泛型/`dyn`、并发交错和 RISK-1 不在此展开。W3 两张组合矩阵不在本包重复。
> **方法边界**：以下是静态纸面推演；片段均标为 `jenny fragment`，未宣称经编译器解析或运行，不报告测试通过数。`...` 表示与当前规则无关的省略。引用标签 `core/01` 等分别指 `docs/design/specs/core/` 下对应卷。
> **实际覆盖**：**38 个场景，3 张矩阵、41 个矩阵项**（状态转移 23 项、String 三态操作 9 项、故障名核对 9 项）。
> **结论**：**不满足总计划准出**。所推路径中未证实 UAF、双重释放或跨域数据竞争，但有 2 个跨卷/算法冲突需裁定，另有 2 个文档一致性问题。
> **缺陷统计**：🔴 **0**；🟠 **2**；🟡 **2**；合计 **4**。

## 0. 缺陷首页索引

| 编号 | 级别 | 性质 | 结论 | 场景 |
| :--- | :-: | :--- | :--- | :--- |
| IW1/D-1 | 🟠 | 已证实的卷间冲突 | core/02 把所有模式载荷绑定一律定义为借用绑定；next/00 与 core/04 又规定 `TrivialCopy` 按值复制、`SharedValue` retain 成独立值。所有权、宿主锁与 Origin 无法同时按两种规则判定。 | S09 |
| IW1/D-2 | 🟠 | 已证实的归级算法冲突 | core/04 §7.3 先按“有隔离单元”归可恢复，再判“只损失资源”为轻微；在 vNext 有隔离单元时，`REFCOUNT_SATURATED` 会先落入可恢复，与同卷及注册表的轻微级冲突。 | S25、S37 |
| IW1/D-3 | 🟡 | 单一真值源违例 | core/04 §7.3 禁止正文另写故障级别，§7.5 却完整复制级别表；当前值虽与 next/08 一致，仍违反唯一登记处规则。 | S36–S37、§8 |
| IW1/D-4 | 🟡 | 章节编号/引用顺序陈旧 | core/04 的 §7.6 排在 §7.5 前，且后文引用顺序倒置；不改变语义。 | S38、§8 |

---

## 1. 所有权状态机与借用绑定

### 矩阵 A：σ 状态转移全核对（23 项）

“拒绝”均指编译期拒绝，不进入运行期状态。`Borrowed`/`FrozenByView` 下的只读调用结束后恢复原状态；多借用者/多视图按全部活跃实例守恒理解。

| # | 前态 | 操作 | 后态/结果 | 依据 |
| :-: | :--- | :--- | :--- | :--- |
| A01 | 未绑定 | `val/var x = ...` | `Alive` | [core/02 §3.1.1](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) |
| A02 | `Alive` | 默认只读传参 | 调用期 `Borrowed`，返回 `Alive` | core/02 §2.1、§3.1.2 |
| A03 | `Alive` | `f(mut x)` | 调用期 `MutBorrowed`，返回 `Alive` | core/02 §2.1、§3.1.3 |
| A04 | `Alive` | `f(own x)` | `Moved`，根净数不变 | core/02 §2.2、§3.1.4 |
| A05 | `Alive` | `val y = own x` | `x: Moved`，`y: Alive` | core/02 §2.2、§3.1.4 |
| A06 | `Alive` | `return x` | 调用方槽 `Moved`，返回值成新根 | core/02 §2.2、§3.1.4 |
| A07 | `Alive` | `Pair { a: own x }` | `x: Moved`，字段成新根 | core/02 §3.1.4 |
| A08 | `Alive` | `x = rhs` | rhs 先求值；旧值恰好析构一次；`Alive` | core/02 §3.1.7 |
| A09 | `Alive` | `drop x` | `Moved`，出口跳过 | core/02 §3.4.1–3 |
| A10 | `Alive` | 创建/结束同源视图 | `FrozenByView` / 全部视图 Live 结束后 `Alive` | core/02 §3.1.8；[core/03 §3.2](../../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md) |
| A11 | `FrozenByView` | 默认只读传参 | 临时 `Borrowed`，返回 `FrozenByView` | core/02 §2.1 |
| A12 | `FrozenByView` | `mut` | 拒绝 `E0202` | core/02 §2.1、§3.1.8 |
| A13 | `FrozenByView` | `own` / `drop` | 拒绝 `E0202` | core/02 §2.1、§3.4.3 |
| A14 | `FrozenByView` | 整体/路径覆写 | 拒绝 `E0202` | core/03 §3.2 |
| A15 | `Borrowed` | 再只读借用 | 允许叠加只读借用；全部结束后恢复原态 | core/02 §2.1、§2.1 调用内进入序 |
| A16 | `Borrowed` | `mut` | 拒绝 `E0106` | core/02 §2.1 |
| A17 | `Borrowed` | 对宿主 `own` / `drop` | 拒绝；调用进入序中 `own` 用 `E0201` | core/02 §2.1、§3.4.3 |
| A18 | `MutBorrowed` | 再 `mut`/只读/`own`/`drop` | 全部拒绝；只读/`mut` 冲突用 `E0106`，`own` 用 `E0201` | core/02 §2.1 |
| A19 | `MutBorrowed` | 被调调用返回 | `Alive`；无调用方析构 | core/02 §2.1、§3.1.3 |
| A20 | `Moved` | 任何读取/再次消费 | 拒绝 `E0201` | core/02 §2.1、§3.1.6 |
| A21 | `Moved` | 重新初始化 `var` | 覆写第②步跳过旧值析构，`Alive` | core/02 §3.1.7、§3.4.1 |
| A22 | 一支 `Moved`、一支 `Alive` | CFG φ-Join | 活分支末尾补 `drop`，汇合统一 `Moved` | core/02 §3.1.6 |
| A23 | 循环回边前为 `Moved` | 消费循环外值且未重建 | 拒绝 `E0201` | core/02 §3.1.6、§3.4.1 |

### S01：`own` 易主、死槽与出口析构

```jenny fragment
val p: heap Node = new heap Node { value: 1 }
val q: heap Node = own p
```

- **逐语句状态**：第 1 句后 `σ(p)=Alive`，根 `{p}`；第 2 句是根易主，不做 `rc--/rc++`，随后 `σ(p)=Moved`、`σ(q)=Alive`，根 `{q}`，根数恒为 1；`p` 的死槽在移交点置 NULL。块出口只析构 `q`。
- **条文**：[core/02 §2.2、§3.1.4、§3.2](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)；[core/00 §2.2](../../../archive/v0.2-working-specs/specs/core/00_memory_model.md)。
- **结论**：✅ 无中间无根窗口，旧槽也不会残留可供追踪的指针；不会双重释放。

### S02：只读/可变借用的进入与恢复

```jenny fragment
inspect(p)
relabel(mut p)
inspect(p)
```

- **逐语句状态**：初始 `σ(p)=Alive`。`inspect` 期间为 `Borrowed(inspect.p)`，返回恢复 `Alive`；`relabel` 期间为 `MutBorrowed(relabel.p)`，返回恢复 `Alive`；最后一次只读借用同样可进入。借用参数不是新根，均不令 `rc` 改变。
- **条文**：core/02 §2.1、§2.6、§3.1.2–3。
- **结论**：✅ 可变借用以 `Alive` 为前提，离开后才允许后续使用，满足独占性。

### S03：同根双只读合法

```jenny fragment
inspect_pair(p, p)
```

- **逐语句状态**：接收者/实参按规定次序进入；两个位置均只读，因此同时存在两个非 owning 借用，`p` 保持 borrowed 族，根仍只有 `p`。调用返回两个借用都结束，恢复 `Alive`。
- **条文**：core/02 §2.1“调用内进入序”、§3.1.2。
- **结论**：✅ 只读别名不增加释放义务，也不与任何写借用共存；规范明确允许 `f(a, a)`。

### S04：同根可变别名被进入序拦截

```jenny fragment
update_pair(mut p, p)
update_twice(mut p, mut p)
```

- **逐语句状态**：两个调用的第一实参都先使 `σ(p)=MutBorrowed`；第二位置分别命中只读-独占冲突和独占-独占冲突，静态拒绝，不发生调用或析构。
- **条文**：core/02 §2.1（含 `f(mut a, a)`、`f(mut a, mut a)` 的明确列举）。
- **结论**：✅ 最小反例违反“可变借用期间无其他访问”；两处均应报 `E0106` 变体。

### S05：覆写三步覆盖自赋值与自消费

```jenny fragment
s = s.sub_string(0, 1)
s = rebuild(own s)
```

- **逐语句状态**：第一句先以旧 `s` 为借用计算临时结果，返回时旧值仍 `Alive`；再析构旧值、写入临时结果并恢复 `Alive`。第二句 rhs 先把 `s` 置 `Moved` 并把所有权交给 `rebuild`；结果返回后第②步发现左值已 `Moved`，不得再 drop 旧槽；写入结果后 `Alive`。
- **条文**：core/02 §3.1.7；String 释放见 [core/01 §3.2](../../../archive/v0.2-working-specs/specs/core/01_types.md)。
- **结论**：✅ 第一条避免 rhs 读取已释放母串，第二条避免“rebuild 已消费、覆写又消费”的二次释放。

### S06：分支汇合与循环回边

```jenny fragment
if cond {
    consume(own p)
} else {
    inspect(p)
}
while again {
    consume(own p)
}
```

- **逐语句状态**：`if` then 末 `Moved`、else 末 `Alive`；编译器在 else 末补 `drop(own p)`，汇合为 `Moved`，不需运行期 drop flag。`while` 第一次迭代把循环外 `p` 置 `Moved`，回边没有重赋 `Alive`，故循环本身静态拒绝 `E0201`；不能推演成第二次消费。
- **条文**：core/02 §3.1.6、§3.4.1。
- **结论**：✅ 分支每路径恰好释放一次；循环反例违反 Moved 后使用公理。

### S07：借用绑定第一禁忌——禁 `own`

```jenny fragment
match pkt {
    Packet.Data(val payload) -> { sink(own payload) }
    _ -> { return }
}
```

- **逐语句状态**：进入分支时 `payload` 为从 `pkt` 投影的借用绑定，`σ(payload)=Borrowed(pkt)`，`pkt` 锁定；`own payload` 试图制造第二个 owning 根，必须拒绝 `E0211` 绑定变体。
- **条文**：core/02 §4.1–4.3；[next/00 §5.3](../../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)。
- **结论**：✅ 防止分支结束后 `pkt` 与新根各释放一次。

### S08：借用绑定第二禁忌——禁 `mut`

```jenny fragment
match pkt {
    Packet.Data(val payload) -> { rewrite(mut payload) }
    _ -> { return }
}
```

- **逐语句状态**：`payload` 仍是只读投影，`pkt` 处于借用锁；`mut` 请求未获宿主授权，报 `E0106` 绑定变体。与借用无关的局部仍可修改。
- **条文**：core/02 §4.1–4.3。
- **结论**：✅ 只读投影不能升级权限，避免绕过宿主的只读借用。

### S09：第三禁忌与平凡/共享载荷的跨卷冲突——IW1/D-1

```jenny fragment
match ev {
    NetEvent.Ping(ms) -> { return ms }
    _ -> { return 0 }
}

match msg {
    Message.Text(text) -> { val view: str = text.as_str() }
    _ -> { return }
}
```

- **按 core/02 推演**：§4.1–4.3 不区分载荷特征，`ms`、`text` 都为 `Borrowed(host)`；`ms` 禁逃逸，`Origin(view)` 经 `text` 追溯到宿主。
- **按 next/00 与 core/04 推演**：[next/00 §5.3](../../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 明定 `TrivialCopy` 载荷按值复制、`SharedValue` 载荷 retain 成独立新值；[core/04 §2.3](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 对错误载荷也明确这样规定。因此 `ms` 是独立平凡值，`return ms` 安全；`text` 是独立 String 根，`Origin(text)={text}`，不是宿主。
- **结论**：🟠 **IW1/D-1**。同一模式的 σ、宿主锁和 Origin 有互相排斥的现行答案。需统一 core/02 §4 与 next/00 §5.3/core/04 §2.3；不能把“禁逃逸”机械用于已经复制/retain 的独立绑定，也不能把独立 String 视图误溯源到枚举宿主。

### S10：迭代冻结与整消费 drain

```jenny fragment
for item in nodes {
    nodes.push(own extra)
}

for own node in own nodes {
    if stop { break }
    sink(own node)
}
```

- **逐语句状态**：借用循环期间 `item` 为元素投影，`nodes` 结构冻结，`push` 报 `E0202` 迭代变体。消费循环要求 `σ(nodes)=Alive`，进入后容器整体移交；每轮 `node` 是 owning 绑定，`sink` 合法；`break` 时已迭代元素已各归其新主，剩余元素随容器残骸 RAII 析构，循环后原绑定 `Moved`。
- **条文**：core/02 §4.4–4.5。
- **结论**：✅ 第一形态防止缓冲重分配使元素投影悬垂；第二形态所有槽位恰好消费或析构一次。

---

## 2. 视图、Origin 与返回规则

### S11：多视图冻结与 Origin 并集

```jenny fragment
val r: str = pick(a, b, choose)
val r2: str = a.as_str()
```

- **逐语句状态**：`pick` 有两个视图源参数，故 `Origin(r)={a,b}`；`Origin(r2)={a}`，合并活跃冻结源为 `{a,b}`。`a`、`b` 都进入 `FrozenByView`，禁 `mut`/`own`/重赋值；即使某次运行只返回 `a`，也不能提前解冻 `b`。块出口先结束 `r`、`r2` 的 Live，再析构源。
- **条文**：[core/03 §2、§3.2、§3.3.3](../../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md)；core/02 §3.1.8。
- **结论**：✅ 保守并集可能误拒，但不漏冻结；多视图共源必须全部结束后才恢复 `Alive`。

### S12：路径级冻结与同源同点死亡

```jenny fragment
val sv: str = box.ptr.as_str()
box.ptr = null

fn last_char(s: String) -> char {
    val v: str = s.as_str()
    return v[v.len - 1]
}
```

- **逐语句状态**：`Origin(sv)` 追溯到 `box`，所以不仅 `box = ...`，`box.ptr=null/other/take()` 也在 Live 内拒绝 `E0202`；普通覆写三步不能解除冻结。`last_char` 返回时先结束 `v` 的 Live，再析构 `s`，因此同点死亡合法。
- **条文**：core/03 §3.2 路径级扩展与出口时序。
- **结论**：✅ 防止经根下路径释放/替换底座；出口次序消除“视图尚未死、源先析构”的窗口。

### S13：语句级临时对象封锁与拆行修复

```jenny fragment
val bad: str = make_name().as_str()

val name: String = make_name()
val good: str = name.as_str()
```

- **逐语句状态**：第一形态的临时 String 在分号销毁，而 `bad` 的 Live 超出语句，报 `E0207`。第二形态先建立 `name` 根，`Origin(good)={name}`，`name` 在 good 的 Live 内冻结，块出口先结束视图再析构。
- **条文**：core/03 §3.4、§3.2。
- **结论**：✅ 反例违反临时底座寿命；正例以具名根覆盖完整借用期。

### S14：返回视图第 0 层——无视图源参数

```jenny fragment
fn static_text() -> str {
    return "static"
}

fn local_text() -> str {
    val local: String = String.from_str("x")
    return local.as_str()
}
```

- **逐语句状态**：`static_text` 的返回 Origin 为 `{Static}`，满足唯一豁免。`local_text` 没有可作来源的参数，返回 Origin 为 `{local}`，而 local 在出口析构，报 `E0207`。
- **条文**：core/03 §3.3.1 及公共禁令。
- **结论**：✅ 静态存储不悬垂；局部源反例被定义处直接封锁。

### S15：返回视图第 1 层——恰一个源直通

```jenny fragment
fn head(s: str, own scratch: String) -> str {
    return s
}

fn bad(own scratch: String) -> str {
    return scratch.as_str()
}
```

- **逐语句状态**：`head` 唯一视图源是 `s`，返回 Origin 等于 `Origin(s)`；`scratch` 虽在出口销毁，但返回值不引用它。`bad` 的 `own` 非视图形参不能作源，其视图指向将在出口销毁的形参底座，报 `E0207`。
- **条文**：core/03 §3.3.1–2 与公共禁令。
- **结论**：✅ 直通不错误冻结其他实参；公共禁令封住 own 形参局部化后的悬垂。

### S16：返回视图第 2 层——多源联合与调用端保守性

```jenny fragment
fn pick(a: str, b: str, choose: bool) -> str {
    if choose { return a }
    return b
}

val r: str = pick(a, b, flag)
```

- **逐语句状态**：定义处两个 return 的 Origin 分别是 `{a}`、`{b}`，都属于 `{a,b}∪{Static}`，合法。调用处不能依赖 `flag`，所以 `Origin(r)=Origin(a)∪Origin(b)`；`r` 活跃时两个调用方根都冻结。
- **条文**：core/03 §3.3.3；附录 B.1 对保守误拒的明确记录。
- **结论**：✅ 安全性由定义处子集检查和调用处并集共同保证；精度损失属已声明表达力代价，不是规则空白。

### S17：视图禁入更长寿存储

```jenny fragment
val boxed: heap HeaderView = new heap HeaderView { text: source.as_str() }
```

- **逐语句状态**：`source` 是局部根，`boxed` 所指向的堆对象可活过当前帧；若允许，堆字段会保留指向已析构 source 的地址。构造必须报 `E0203`，不进入 owning 根图。
- **条文**：core/03 §3.1；[core/00 §4.1 铁律 1](../../../archive/v0.2-working-specs/specs/core/00_memory_model.md)。
- **结论**：✅ 违反“视图不拥有且寿命严格小于源”的最小反例。

### S18：闭包构造点豁免与借用捕获逃逸

```jenny fragment
fn make_inc() -> fn(i64) -> i64 {
    return fn(x: i64) -> i64 { x + 1 }
}

fn bad(s: String) -> fn() -> i64 {
    return fn[s]() -> i64 { s.len() }
}
```

- **逐语句状态**：`make_inc` 在构造点可证零捕获，没有 Origin 源，可返回。`bad` 的闭包捕获借用 `s`，Origin 为 `{s}`；返回会使闭包活过源，报 `E0205`。
- **条文**：core/03 §1.1、§3.5；core/02 §4.6。
- **结论**：✅ 类型层保守与构造点精确豁免并存，没有给具名借用闭包留下逃逸通道。

---

## 3. `Fiber` 视图判定【vNext】

### S19：零借用 Fiber 的三类豁免

```jenny fragment
async fn work(own p: heap Node, n: i64, tag: literal) -> i64 ! AnyError { ... }
val f: Fiber<i64 ! AnyError> = work(own p, 7, "tag")
```

- **逐语句状态**：`own p` 把 owning 根移入冷帧，`p` 在调用方 `Moved`；`n` 是 `TrivialCopy` 按位复制；`tag` 的 Origin 仅 `{Static}`。三者均不是借用实参，因此所得 Fiber 虽有 `IsView(Fiber)=true` 的类型层保守标记，却在构造点满足零借用豁免，可返回、存入或投递。
- **条文**：[core/03 §1.1 Fiber (a)–(b)](../../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md)；[next/02 §1.1、§2.3](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。
- **结论**：✅ 帧自含全部会活过调用方的数据，不把 `Send` 误当成生命期证明。

### S20：String、heap 与全部 `mut` 实参形成借用 Origin

```jenny fragment
async fn inspect_async(p: heap Node, s: String, mut n: i64) -> i64 { ... }
val f: Fiber<i64 ! AnyError> = inspect_async(p, s, mut n)
drop f
```

- **逐语句状态**：构造后 `Origin(f)={p,s,n}`：heap 默认只读传指针；String 虽按位搬入帧但调用方仍 owning；`mut n` 即使平凡也须在出口写回调用方位置。三个源冻结至 Fiber 被 `.await` 消费或析构。`drop f` 销毁尚未完成的帧并结束借用，源恢复 `Alive`；冷帧 `mut` 写回不会制造第二次析构。
- **条文**：core/03 §1.1 Fiber 借用实参清单及 (b)；[next/02 §1.3–1.4](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。
- **结论**：✅ 三类实参都不能因“按位复制”而绕过生命期冻结。

### S21：直接 `.await` 与非结构化投递的分界

```jenny fragment
val direct: i64 = inspect_async(p, s, mut n).await
val f: Fiber<i64 ! AnyError> = inspect_async(p, s, mut n)
fiber.spawn_local(own f)
```

- **逐语句状态**：直接 await 在同一语句内消费 Fiber，借用源覆盖整个等待期，之后解冻，不受逃逸禁令影响。第二形态先把借用装入 `f`，再交给可能分离并活过调用方的入口；入口先查零借用豁免，报 `E0205`，此后无需也不能用 `Send` 补救生命期。
- **条文**：core/03 §1.1 Fiber 末段；next/02 §2.3。
- **结论**：✅ 直接等待与分离任务的所有权边界明确；反例可能造成源/`mut` 写回目标先死亡。

### S22：构造点豁免不穿越形参/返回值

```jenny fragment
fn make(own p: heap Node) -> Fiber<i64 ! AnyError> {
    return work(own p, 7, "tag")
}

fn identity(f: Fiber<i64 ! AnyError>) -> Fiber<i64 ! AnyError> {
    return f
}
```

- **逐语句状态**：`make` 的返回表达式自身是零借用构造点，`p` 已移入帧，可以直返。`identity` 只看见 Fiber 形参，无法证明传入值曾满足豁免；按参数层视图规则，`return f` 报 `E0205`，即使某次实际调用传入的是零借用 Fiber 也不放行。
- **条文**：core/03 §1.1 Fiber (a)、(c)。
- **结论**：✅ 保守边界防止“经一个普通函数洗去借用来源”；这是可预见的误拒而非不安全。

### S23：async 返回视图的帧内形参排除

```jenny fragment
async fn bad(s: String, mut n: i64) -> str {
    return s.as_str()
}

async fn good(p: heap Node, s: str) -> str {
    return s
}
```

- **逐语句状态**：`bad` 的 String 与 `mut` 形参存于被调帧，帧完成即释放，均不计入返回视图源；返回派生视图报 `E0207`。`good` 的 `str` 和默认只读 heap 参数仍按指针借用调用方存储，可作为源；返回只含 `s`，满足多源定义处子集规则，调用端仍保守并入 `p`。
- **条文**：core/03 §3.3 异步补充；next/02 §1.3 保障二。
- **结论**：✅ 同步 `mut` 可借调用方位置，异步 `mut` 却是帧内副本，二者区别已由条文闭合。

---

## 4. String、算术与错误值

### 矩阵 B：String 三态 × 复制 / own / drop（9 项）

以下均未进入饱和区；饱和另见 S25。`own` 后源绑定均 `Moved`，`drop` 后目标绑定均 `Moved`。

| 状态 | 赋值复制 `val b = a` | `own` 移交 | `drop` |
| :--- | :--- | :--- | :--- |
| `0b00` 字面量态 | 无计数操作，`a`、`b` 均 Alive | 零计数移动 | 物理空操作，σ 仍置 Moved |
| `0b01` RC 堆母串 | `rc: n→n+1`，两个独立共享根 | `rc` 不变，根易主 | `rc: n→n-1`；仅归零释放 |
| `0b10` SSO | 复制 16B 位模式，无计数/析构义务 | 零计数移动 | 物理空操作，σ 仍置 Moved |

依据：[core/01 §3.2](../../../archive/v0.2-working-specs/specs/core/01_types.md)；core/02 §3.1.5、§3.4。三态均不会把普通赋值解释成隐式失效移动。

### S24：RC 正常复制、移交与归零

```jenny fragment
val a: String = String.from_str(long_text)
val b: String = a
val c: String = own a
drop b
drop c
```

- **逐语句状态**：设初始 `rc=1`。复制 b 后 `rc=2`，`a,b=Alive`；own 给 c 后 `rc=2`，`a=Moved,c=Alive`，根数不变；drop b 后 `rc=1`；drop c 后 `rc=0` 并释放母串。a 已 Moved，出口不再处理。
- **条文**：core/01 §3.2；core/02 §2.2、§3.4。
- **结论**：✅ 每个 owning 根对应一次 release，最后一次才释放，无提前释放或双降。

### S25：RC 饱和只泄漏、不提前释放

```jenny fragment
val b: String = a
// 前置：此次 retain 使 a/b 的母串进入饱和区
drop a
drop b
```

- **逐语句状态**：进入饱和区后记录 `REFCOUNT_SATURATED`；随后 retain/release 都不改计数。两个 drop 不会把计数降至零，母串不再释放，但任何存活 String 的字符内容、tag 与指针语义不变。
- **条文**：core/01 §3.2“计数饱和”；[next/08 §4](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `REFCOUNT_SATURATED`。
- **结论**：✅ 防回绕保证无 UAF；注册级别为轻微。具体饱和阈值与并发余量是实现项，不在此虚构数值。其归级算法冲突另见 S37/IW1/D-2。

### S26：算术检查先于写回，显式变体不改故障通道

```jenny fragment
var x: i8 = 127
x = x + 1
val y: i8? = x.checked_add(1)
val z: i16 = x.as<i16>()
val w: i8? = x.try_as<i8>() catch null
```

- **逐语句状态**：`x+1` 溢出产生 `INTEGER_OVERFLOW`，不是回绕成 -128；故障在结果写回前检测，恢复策略只能丢弃相应隔离单元，不能让调用方继续观察“半次赋值”。`checked_add` 以 `null` 表示失败；`.as` 按规则截断/ reinterpret，不产生故障；`.try_as` 失败走错误值通道。除零、MIN/-1 与非法移位分别按注册故障名处理。
- **条文**：[core/01 §1.3](../../../archive/v0.2-working-specs/specs/core/01_types.md)；[core/04 §7.1–7.3](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)。
- **结论**：✅ 开发/发布检测一致，checked/try/as 的语义边界明确；不把可处理错误与故障混为一谈。

### S27：错误载荷的编译期封锁

```jenny fragment
pub error BadWide { Failed { a: i64, b: i64 } }
pub error BadHeap { Failed(heap Packet) }
pub error BadView { Failed(str) }
pub error BadHandle { Failed(handle Session) }
```

- **逐语句状态**：声明即拒绝，不产生任何错误根或节点。兄弟标量总计 16B 超 Tier-1 限额，报 `E0217`；heap 非平凡，报 `E0217`；str 是视图，优先报 `E0203`；handle 虽 8B 且平凡却 `¬Send`，报 `E0217`。
- **条文**：[core/04 §2.2–2.3](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)；core/00 §4.1 错误载荷行。
- **结论**：✅ 同时封住寄存器 ABI 超限、双重释放、跨帧悬垂与跨域句柄失效路径。

### S28：无节点错误是按位值，传播仍展开普通局部

```jenny fragment
val e: NetError = NetError.TimedOut(5)
val copy: NetError = e
raise copy
```

- **逐语句状态**：NetError 无 parent/字符串节点变体，属 `TrivialCopy`；复制后 `e` 与 `copy` 都是独立 16B 值，无 rc、无节点、无析构义务。`raise copy` 开始错误展开；沿途 `NeedsDrop` 局部仍按 LIFO 析构，平凡错误寄存器载荷无需清理。
- **条文**：core/04 §2.1、§2.3、§4；core/02 §3.2。
- **结论**：✅ 按位复制不会形成双所有者，错误通道不绕过普通 RAII。

### S29：字符串字段节点的 retain 与释放守恒

```jenny fragment
raise ConfigError.Missing { key: key }

res catch err {
    if err is ConfigError.Missing { key } {
        inspect(key)
    }
}
```

- **逐语句状态**：构造节点变体时分配一个 ErrorNode；`key` 是 SharedValue，普通字段初始化 retain，调用方 `key` 仍 Alive，节点持有另一份计数。`err` 是节点错误的 owning 根。模式中的 `key` 按 SharedValue 规则再 retain 成独立值；分支出口释放该副本，错误最终析构时 `drop_payload_fn` 释放节点中的字符串并释放节点壳。
- **条文**：core/04 §2.2、§2.3；next/00 §5.3；core/02 §3.1.5。
- **结论**：✅ 每次 retain 都有对应 release；字符串解包不消耗 err，故可继续使用或再抛。其模式归属与 core/02 的一般措辞冲突已归 IW1/D-1。

### S30：parent 包装形成独占树

```jenny fragment
res catch err {
    raise OrderError.Rejected { reason: 1, parent: own err }
}
```

- **逐语句状态**：包装前 `err` 是原链唯一根；`parent: own err` 后旧绑定 `Moved`，其 16B 值原样进入新节点，新的 Rejected 错误成为唯一根，链长加一。最终释放沿 parent 逐层迭代，释放各节点字符串和节点壳，避免深链递归爆栈。
- **条文**：core/04 §2.4.1–2、§2.4.5；core/00 §4.1 铁律 3。
- **结论**：✅ parent 先于外层存在且链只能独占移交，不能构造环；每个节点只有一个所有者。

### S31：消耗解包与 `into_parent` 都缩短链

```jenny fragment
res catch err {
    if err is OrderError.Rejected { reason: code, own parent } {
        report(parent)
    }
}

res2 catch err2 {
    val cause: AnyError = err2.into_parent()
    report(own cause)
}
```

- **逐语句状态**：第一形态 `own parent` 消耗整枚 err；外层标量随外层析构，parent 成为独立根，不能再用 err。第二形态消费 err2，把 parent 移入返回寄存器并释放外层节点壳；若外层另有 String 字段，作为被消费外层的剩余字段照常 release。cause 成为唯一根。
- **条文**：core/04 §2.4.2–3。
- **结论**：✅ 两条路径都没有“掏空 parent 后活外层仍持指针”的双所有者状态；拆链不需要 GC。

### S32：parent 声明/构造反例与不可成环性

```jenny fragment
pub error BadParent { Failed { parent: str } }
raise OrderError.Rejected { reason: 1, parent: err }
```

- **逐语句状态**：`parent: str` 在声明处报 `E0218`，并有视图逃逸 `E0203`；第二句缺 `own`，报 `E0211`，err 不移交，包装不成立。合法链的新节点只能指向已有错误值，用户无法进入编译器私有节点改写指针，因此无法补出回边。
- **条文**：core/04 §2.4.1–3。
- **结论**：✅ 类型、字段名、 owning 构造与唯一拆链通道共同维护树形公理。

### S33：`format()` 与 WRAP/RERAISE 的节点链、轨迹正交性

```jenny fragment
res catch err {
    if should_wrap {
        raise OrderError.Rejected { reason: 1, parent: own err }
    }
    raise err
}
```

- **逐语句状态**：wrap 分支旧 err `Moved`、新外层成根，轨迹追加 `WRAP`，根因帧不变；`format()` 从外到内读各层 `message()`，只读遍历 parent，不拆链。原样再抛分支移交同一错误值，追加 `RERAISE`，轨迹延续，不新增 parent 节点。
- **条文**：core/04 §1.1.3、§2.4.4、§2.5.2。
- **结论**：✅ 因果轨迹存执行上下文，不进 16B 错误值；包装增加节点而原样再抛不增加，二者不混淆。

### S34：存储后再抛与嵌套 catch 的轨迹分层

```jenny fragment
var saved: AnyError? = null
res catch err {
    saved = own err
}
if saved is some(own e) {
    raise e
}
```

- **逐语句状态**：catch 内 own 移交使 saved 成为唯一错误根，原 err `Moved`；catch 正常结束清空本层轨迹。之后消费解包使 saved `Moved`、e `Alive`；再抛时 catch 已结束且来源经存储/模式切断，开始新轨迹，第 0 帧 `RERAISE_STORED`。若 catch 内嵌另一 catch，内层错误使用下一层，外层轨迹冻结，内层正常结束弹层，不能借外层轨迹续接。
- **条文**：core/04 §2.5.2–4，尤其到达定义规则 4–6。
- **结论**：✅ 轨迹不随 owning 值逃逸，避免把两个不相关因果链拼接；K/N 容量和饱和行为是 vNext 规则，K=2/N=16 仅目标值，不作实测结论。

---

## 5. 故障分级、归级与拆除

### 矩阵 C：core/04 §7.5 与 next/08 §4 逐项核对（9 项）

“生产处置”以存在可用隔离单元的 vNext 为前提；MVP 的可恢复故障一律按致命处置。当前九项登记值均一致，不代表 §7.3 算法无冲突。

| 故障名 | core/04 | next/08 | abort / 无隔离单元 | contain + 可隔离单元 | 核对 |
| :--- | :-: | :-: | :--- | :--- | :-: |
| `INTEGER_OVERFLOW` | 可恢复 | 可恢复 | 终止进程 | 拆除单元、报告监督者 | ✅ |
| `DIVIDE_BY_ZERO` | 可恢复 | 可恢复 | 同上 | 同上 | ✅ |
| `INDEX_OUT_OF_BOUNDS` | 可恢复 | 可恢复 | 同上 | 同上 | ✅ |
| `CONTRACT_VIOLATION` | 可恢复 | 可恢复 | 同上 | 同上 | ✅ |
| `OUT_OF_MEMORY` | 致命（暂定） | 致命（暂定） | 终止 | 终止 | ✅ |
| `STACK_OVERFLOW` | 致命（暂定） | 致命（暂定） | 终止 | 终止 | ✅ |
| `FAULT_DURING_TEARDOWN` | 致命 | 致命 | 终止 | 终止 | ✅ |
| `REFCOUNT_SATURATED` | 轻微 | 轻微 | 记录，继续；可选严格模式升级 | 记录，继续 | ✅（但见 IW1/D-2） |
| `DOMAIN_SEALED_ACCESS` | 致命 | 致命 | 终止 | 终止 | ✅ |

依据：[core/04 §7.2–7.5](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[next/08 §4](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)、[next/02 §11](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

### S35：错误值可 `catch`，故障不可 `catch`

```jenny fragment
val parsed: i64 = parse(text) catch err { return fallback }
val sum: i64 = a + b
```

- **逐语句状态**：parse 的预期失败以错误值进入 catch，err 按其节点/平凡特征所有；sum 溢出则产生故障，不构造 AnyError，也没有可供 catch 的错误根。若溢出发生在 `parse(...)?` 的求值中，同样不能由该表达式的 catch 吞掉。
- **条文**：core/04 §4、§7.1。
- **结论**：✅ 两条通道在类型与运行处置上分离；不能借错误恢复语法在破坏点继续执行。

### S36：同一故障在 MVP、开发与生产隔离中的处置

```jenny fragment
val q: i64 = a / b
```

- **逐语句状态**：当 `b=0`，三种配置的检测都产生 `DIVIDE_BY_ZERO`。开发 `panic=abort` 第一现场终止；MVP 即使 `contain` 也只有根域，按致命终止；vNext 生产且故障位于非根隔离单元时，展开并丢弃该单元，等待端得到 `TaskError.Faulted`，监督者收到同内容诊断。
- **条文**：core/04 §7.2–7.4；next/02 §11.2、§11.4、§11.6。
- **结论**：✅ 配置只改检测后的处置，不改检测语义；根域不会被误当成可丢弃的普通单元。

### S37：归级顺序把轻微泄漏抢先归为可恢复——IW1/D-2

```jenny fragment
val copy: String = shared_text
// 在非根隔离单元内触发 REFCOUNT_SATURATED
```

- **逐条算法推演**：§7.3 第 1 步不满足：饱和不回绕，运行时内部不变式未破坏，检测也未发生在破坏后。第 2 步在 vNext 非根单元中满足“存在拥有全部可能不一致状态的隔离单元”，于是算法在此返回“可恢复”。第 3 步“只是资源不能释放、存活值语义不变”永远到不了；但 §7.2、§7.5 和 next/08 都把它定为轻微。
- **影响**：按算法实现会拆除本来可继续运行的单元，把泄漏从诊断事件升级为任务/上下文失败；按故障表实现则违反规定的判定顺序。不是内存不安全，但属于需要裁定的卷内算法冲突。
- **结论**：🟠 **IW1/D-2**。应明确“纯资源损失”是否优先于隔离单元判断，或给第 2 步排除轻微故障；本报告不自行改语义。

### S38：析构钩子故障与拆除中二次故障

```jenny fragment
impl Resource {
    pub fn drop(own self) -> void {
        may_fault()
    }
}
```

- **逐语句状态**：普通（非拆除中）钩子故障时，先展开钩子帧，再回到正在析构的对象执行合成析构第 2 阶段；已 `own self.f`/`drop self.f` 的字段跳过，其余字段按声明逆序恰好一次。若对象是在隔离拆除路径上析构且再次故障，则升级为 `FAULT_DURING_TEARDOWN` 并终止进程，不继续尝试第二套清理。
- **条文**：core/04 §7.6；core/02 §3.2、§3.4.5；next/02 §11.3。
- **结论**：✅ 正常展开不遗漏剩余字段，拆除中二次故障不冒险沿用已不可信状态。章节位置问题记 IW1/D-4。

---

## 6. 缺陷最小形态与裁定材料

### IW1/D-1（🟠）：模式绑定特征分流冲突

- **最小形态**：`match ev { NetEvent.Ping(ms) -> ms, _ -> 0 }` 中的 `ms: i64`。
- **冲突双方**：core/02:191–205、209–218 把所有 `v` 定为 `Borrowed(host)` 并禁逃逸；next/00:308–314 与 core/04:83–88 规定平凡值复制、SharedValue retain 为独立值。
- **安全判断**：复制 i64 后返回没有借用，不存在 UAF；String retain 后成为独立根，其视图也不应强制追溯到 enum 宿主。按 core/02 实现会过度拒绝并冻结错误对象；按 next/00/core/04 实现则有具体安全依据。
- **需要统一**：core/02 §4.1–4.3 的特征分流、独立绑定的 σ、宿主锁范围、Origin 规则，以及“三禁忌”只适用于真正借用绑定的措辞。

### IW1/D-2（🟠）：轻微级在归级算法中不可达（有隔离单元时）

- **最小形态**：非根隔离单元内一次 String `rc` 饱和。
- **冲突双方**：core/04:368–376 的顺序算法与 core/04:360–365、392–406 及 next/08:151–176 的轻微级登记。
- **安全判断**：饱和策略不回绕，无 UAF；差异是继续执行还是错误拆除单元。
- **需要统一**：判定顺序或第 2 步适用条件。修复后须重推 S25、S36、S37 和 next/02 的监督通知路径。

### IW1/D-3（🟡）：故障级别复制表

core/04:376 写明“各卷正文引用故障名，不在正文另写级别”，同卷 :392–406 却复制全部级别；next/08:151–176 才是唯一登记处。当前九项一致（矩阵 C），所以是维护纪律问题而非现行级别数值冲突。应只保留故障名与定义指针，或明确豁免并消除“唯一”表述；不宜继续双写级别。

### IW1/D-4（🟡）：§7.6/§7.5 倒序

core/04:378–406 先 §7.4，再 §7.6，再 §7.5。纯编号与交叉引用顺序问题，不影响上述语义推演。

---

## 7. 非缺陷边界、实现待定与实测项

1. **保守误拒不是安全缺陷**：多源 Origin 并集（S16）、Fiber 经普通形参后失去零借用豁免（S22）都有明确规则和安全依据；是否启用 `from` 属 M4 实测决策。
2. **实现待定不当成纸面缺陷**：饱和区具体阈值与并发余量、死槽置 NULL 的后端织入、错误描述符表与迭代拆链实现，均已有语义约束；本包未验证编译器实现。
3. **性能/布局实测项**：16B 错误双寄存器常驻是目标；`ErrorTrace` K=2/N=16 是目标；证明器消除率、Fiber 帧位置无关目标及轨迹存储成本均不作数字结论。
4. **vNext 范围**：Fiber 与故障隔离的推演只证明所列 core 接口相互衔接，不替代 W4 的调度/取消交错、W6 的完整域结束或 W7 的 guard 环风险推演。
5. **本包未发现的类别**：除 IW1/D-1、D-2 外，没有另立“规则空白”；没有已证实内存不安全路径；没有把实现未落地或性能未实测误报为规范缺陷。

## 8. 复读核对与最终结论

- **数量复核**：S01–S38 连续，共 38 个场景；矩阵 A01–A23、B 的 3×3=9 项、C 的 9 个故障名，共 41 个矩阵项。
- **编号复核**：仅使用 IW1/D-1 至 IW1/D-4；首页、场景、缺陷详述与统计一致：🔴0 / 🟠2 / 🟡2。
- **引用复核**：语义依据落在 core/01、core/02、core/03、core/04；必要关联核对为 core/00、next/00 §5、next/02 §1/§2/§11、next/08 §4。所有仓库链接均为相对路径。
- **结论一致性**：own 易主、覆写、LIFO、视图冻结/返回三层、Fiber 借用边界、String 计数、错误节点独占树和故障拆除的所列路径均有安全依据；但 IW1/D-1 使模式绑定不能得到唯一状态解释，IW1/D-2 使故障归级不能得到唯一级别，故本基线不满足 W1 准出，不能报告为 0 缺陷或“全绿”。
