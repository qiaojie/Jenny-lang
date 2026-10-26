# 释放写法统一提案：`drop x` 语句

> **状态**：**修订稿 v3.1**（2026-10-25；v2 / v3 处置两轮评审与复审 Round 2，已通过实施闸口；v3.1 处置 S1 L0 推演 [`../tests/2026-10-25_surface_unification_l0_dry_run.md`](../../tests/archive/2026-10-25_surface_unification_l0_dry_run.md)），第 2、5 项复推见该报告 §5。原三条已于 2026-10-24 拍板（§9），修订内容见 §10。实施前不改现行规范与编译器。
> **动因**：释放侧的写法与语义不统一——`drop` 既是用户析构钩子 `pub fn drop(own self)` 又是调用方的 `x.drop()`，定义了钩子后 `x.drop()` 跑完整合成析构还是只跑钩子体未定义；同一个 `drop` 对唯一所有权值是“销毁”、对共享值只能是“放掉一份引用”，规范未写明；`gc T` / `shared` / guard 的显式释放无规定；句柄 `h.release()` 实为“所有副本一起失效”，与引用计数语境下 `release` = “计数减 1”的习惯相反，且失效时池中值何时析构未定义；对无可释放内容的值写 `drop` 的行为未定义；`FiberScope` 依赖“可挂起的异步析构”。
> **关联**：[`./new_expression_proposal.md`](./new_expression_proposal.md)（对称的创建侧）；[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md)。
> **A/B/C 取舍**：偏 A——一条定义覆盖全部可释放类型；B 加强（钩子不可直接调用杜绝二次析构，异步析构禁止消除隐式挂起点）；C 无关。
> **诊断码**：只给诊断名称；码号按修订计划 D10 在注册表建立后分配（`drop` 相关归 `E02xx` 所有权族，`drop(x)` 写法门禁归 `E01xx`）。

---

## 1. 核心定义

**`drop x` 等于在此处提前执行 `x` 的作用域出口动作**；之后 σ(x) = Moved，作用域出口不再重复。

```jenny
val p = new heap Packet { id: 1, ttl: 64 }
...
drop p            // 析构 pointee 并释放堆壳；此后 p 不可再用
```

`drop` 之后可以重新初始化 `var` 绑定（L0 推演 S-12）：覆写三步（core/02 §3.1.7）第 ② 步只在 `Alive` 时析构旧值，此处跳过，不会二次析构：

```jenny
var buf: Vec<u8> = Vec.new()
...
drop buf                       // 提前释放
buf = Vec.with_capacity(4096)  // 重新初始化，σ(buf) 回到 Alive
```

释放后发生什么由类型决定，`drop` 本身只表示“这个值我不要了”（与 Rust `drop` 语义一致，见 §7）：

| 类型 | `drop x` 的效果 |
| :--- | :--- |
| 栈值（`NeedsDrop`）、`Vec`、`SlotBuf` | 完整合成析构：先执行用户 `drop` 钩子体，再按声明逆序析构剩余 `NeedsDrop` 字段 / 元素（core/02 §3.2 两阶段） |
| `heap T` | 同上，并释放堆壳（core/02 §2.5 第 5 条“消费式解壳”） |
| `String` | 按三态（core/01 §3.2）：RC 堆母串态计数减 1、归零释放；字面量态与 SSO 态为空操作 |
| `gc T` | 放掉这个词法根（`root_rc--`）；对象可能当场级联释放（无根且单父树），也可能由其他根 / 父槽位继续持有，或留给 GC |
| `shared(mode) T` | `strong_rc--`；归零析构 `T`，`strong_rc` 与 `weak_rc` 皆归零才释放整块 |
| `shared(mode, weak) T` | `weak_rc--`（它是 `SharedValue`，持有计数；与之相对，`gc(weak) T` 是 `TrivialCopy`，靠侧表代际号、不计数，故 `drop` 报错，见 §4） |
| guard（`borrow T` / `borrow(mut) T`） | 提前解锁（读计数 −1 / 写锁复位） |
| `BumpArena` | 整域销毁：第 0 步存活标志失效，再按三步析构序（next/04 §2） |

## 2. 文法与前提

```ebnf
DropStmt = "drop" , PostfixExpr ;          (* 语义阶段只接受局部绑定名与 self *)
```

- **`drop` 为上下文关键字**：仅在语句开头且后随表达式起始 Token（非 `(`）时生效（与 `new`、`heap`、`weak`、`c` 同理，AGENTS.md §4 第 11 条）；其他位置 `drop` 仍可作普通标识符。`drop(x)` 函数调用形态见 §3。
- **操作数只能是局部绑定名或 `self`**（钩子体内另可为 `self.f`，见下文）：文法接受 `PostfixExpr`，以便对字段给出针对性诊断——字段、元组组件、数组元素是结构性活位置，单独释放会留下空洞，报 `E0214`（core/02 §3.3）；要提前释放字段，在钩子外不允许，需整体释放宿主或改用 `T?` 字段配合 `.take()`。
- **所有权前提沿用 core/02**：只能 `drop` 自己拥有且处于 `Alive` 的绑定。默认只读形参、`mut` 形参不拥有值，报现有所有权诊断；冻结中的宿主报 `E0202`；已 Moved 的绑定报 `E0201`。
- **`self`**：`own self` 方法内允许 `drop self`，之后 `self` 为 Moved。
- **析构钩子体内 `self` 不得整体消费**（L0 推演 S-4）：钩子 `pub fn drop(own self)` 体内，`drop self`、`own self` 实参（`sink(own self)`）、`val y = own self`、调用 `own self` 方法（`self.finish()`，`finish(own self)`）以及整体覆写 `self = rhs`，一律报 `DROP_HOOK_CONSUMES_SELF`（取代 v3 的 `DROP_SELF_IN_DROP_HOOK`）。理由：这些写法都会对正在析构的 `self` 再执行一次合成析构（另一个出口，或覆写三步的第 ② 步），即再次调用钩子。`self` / `mut self` 方法照常可调；core/02 §3.2 同步补此条。
- **钩子体内移出字段后不得整体使用 `self`**（L0 推演 S-14）：一旦 `own self.f`（或 `drop self.f`），此后 `self` 只能按其余字段逐个访问；整体借用（`self` / `mut self` 方法、`f(self)`、`f(mut self)`）报 `E0201` 的部分移出变体。理由：被调方看到的是含已移出字段的整体值，若它整体覆写 `self`，覆写第 ② 步会析构已移出字段的残留位，与移出后的新主各释放一次。
- **经 `mut self` 被调方间接整体覆写**（未移出任何字段时）：静态不可见，不报错；行为有界——内层再次运行钩子并析构旧值，回到外层后析构新值的字段（新值的钩子不运行），无二次析构；无条件覆写则递归至栈溢出 abort。与 Rust 在 `Drop::drop` 内 `*self = …` 的行为同类，在 core/02 §3.2 注明。
- **钩子体内的字段释放**（S-8）：可以 `own self.f` 移出字段再 `drop`，也可以直接写 `drop self.f`，二者等价（core/02 §3.3 豁免 (a)），第 2 阶段跳过该字段。钩子外 `drop self.f` 仍报 `E0214`。
- **`[own]` 捕获项**：`heap fn[own p]` 体内 `p` 视同闭包对象的成员字段（next/00 §6.2 公理 3），`drop p` 与 `own p` 移出同样被禁止（闭包可重入，再次调用时 `p` 已不存在）；单次消费改用 `heap? T` 槽位加 `take()`。
- **运行期借用中的 `drop`**：对处于 `rcheck` 围栏借出状态的对象写 `drop`，按 next/05 已登记规则处理——词法可判的冲突编译报错，动态别名冲突运行期 trap；不只做 σ 迁移。

## 3. 析构钩子不可直接调用；`drop(x)` 写法门禁

- 用户定义的 `pub fn drop(own self) -> void` 仅作为析构钩子，由编译器在作用域出口与 `drop x` 处调用。
- **直接调用 `x.drop()` 报错** `DIRECT_DROP_HOOK_CALL`。理由：直接调用只会执行钩子体，剩余字段不析构（泄漏），且绕过 σ 状态迁移可能导致二次析构（Rust 同类规则 E0040）。
- **fix_recipe 只在 `drop x` 前提满足时给出**“改写 `drop x`”：`x` 是字段时引导整体释放宿主（否则会落入 `E0214`）；`x` 是默认只读或 `mut` 形参时引导调整参数模式为 `own`（否则会落入所有权错误）。
- **`drop(x)` 函数调用形态**（Rust 习惯）报门禁诊断 `FORBIDDEN_FN_STYLE_DROP`（`E01xx`，与 `E0101`–`E0103`、`E0107` 同族；修订计划 D11），提示改写 `drop x`。用户自定义名为 `drop` 的自由函数不在此列（名字解析命中用户函数时按普通调用）。
- 搜 `new ` 可找到全部显式域对象创建，搜 `drop ` 可找到全部提前释放。

## 4. 无可释放内容的值：报错并指向正确写法

`DROP_NOTHING_TO_RELEASE`：对 `TrivialCopy` 值或视图写 `drop` 没有任何效果，基本都是误以为能释放背后的对象，故报错：

| 写法 | 诊断提示 |
| :--- | :--- |
| `drop h`（`handle T`） | 要让句柄指向的对象失效，写 `h.invalidate()` |
| `drop n`（`arena T` / `arena('a) T`） | arena 内对象随整个 arena 释放；要提前释放，`drop` 拥有它的 `BumpArena` |
| `drop s`（`new stack` 产出的切片、其他视图） | 视图不拥有内存；`new stack` 数组在帧出口自动回拨，不能提前释放 |
| `drop p`（`raw T`） | 外来内存由 C 侧释放：在 `mask [Unsafe]` 内调用对应的 free |
| `drop w`（`gc(weak) T`） | 弱引用不持有对象，无需释放 |
| `drop n`（标量、纯标量 struct） | 平凡值无需释放 |

## 5. 句柄：`h.invalidate()` 与池中值的精确一次析构

### 5.1 改名

`h.release()` 改名为 `h.invalidate()`：`release` 在引用计数语境中指“计数减 1”，与“所有副本一起失效”相反；`invalidate` 准确描述逻辑失效且不暗示内存当场归还。保留方法形态而不用 `drop`：它作用于池中对象，而非结束某个绑定；句柄本身是 `TrivialCopy`，`drop h` 按 §4 报错。

### 5.2 池是值的拥有者

`new handle own v` 把 `v` 移入池槽，**池拥有槽中的 `T`**。`invalidate` 的完整协议（写入 next/05 §2.2）：

1. **校验**：先空值 / gen 校验，后锁校验（next/05 §2.2 校验次序，附录 A-3）；空句柄或 gen 失配、锁定期调用分别 panic（诊断名沿 next/05，`HANDLE_STALE_RELEASE` 改为 `HANDLE_STALE_INVALIDATE`）；
2. **进入 `Invalidating`**：gen++，此后任何副本的 `get()` / `get_mut()` 得 `null`，且阻止析构期间重入；
3. **完整合成析构旧 `T`**：执行 `T` 的钩子与字段析构；`T` 含 `gc` 字段时按 next/03 做堆内边移除与写屏障；`T` 含 `heap` 字段时随之释放；
4. **清空槽位**，然后才把槽位放入同类型 freelist；
   - 推论（S-11）：析构钩子内经句柄副本 `invalidate` **本槽**时，gen 已在第 2 步递增，按第 1 步报 `HANDLE_STALE_INVALIDATE` panic。`T` 持有指向自己的句柄时，钩子不应再 `invalidate` 它。
5. **池销毁**：只析构仍 occupied 的槽；freelist 中的槽已在第 3 步析构过，不得再次析构。销毁期协议见 §5.2.1。

由此保证每个池中值**恰好析构一次**。物理内存仍延迟到池销毁时回收（next/05 附录 A-1 不变）；“同类型复用”的论证不变。

#### 5.2.1 池销毁期协议（复审 R9）

池销毁会运行用户钩子，钩子可能再次 `new handle` 或 `invalidate` 其他槽。为此池增加 **`Destroying`** 状态：

1. **进入 `Destroying`**：此后对该池的 `new handle` 确定性 panic（`HANDLE_POOL_DESTROYING`）。销毁期不接受新分配，工作集只减不增，扫描必然终止。
2. **工作集**：进入 `Destroying` 时所有 occupied 槽构成工作集。按**槽号升序**逐槽处理：gen++ → 将该槽移出工作集 → 完整合成析构 → 清空槽位。顺序固定，析构可复现。
   - **借用计数非零的槽不析构**（L0 推演 S-5，衔接 next/05 附录 A-9）：仍有 guard 存活（例如 guard 被存进另一槽的 `T` 或外部容器）时，析构会使 guard 悬垂。此类槽 gen++ 并移出工作集，但不析构、不清槽，产出确定性泄漏诊断（句柄逻辑值 + 加锁点位），不 panic。
3. **钩子内 `invalidate` 其他槽**：
   - 目标槽仍在工作集中：按 §5.2 普通协议（校验 → gen++ → 析构 → 清槽），并移出工作集，之后扫描不再处理它；
   - 目标槽已被处理（已 gen++）：属陈旧句柄，按 §5.2 第 1 步 panic（`HANDLE_STALE_INVALIDATE`）。
4. **钩子内 `get()` / `get_mut()`**：已处理槽返回 `null`；未处理槽照常返回——它仍是活值。
5. **钩子 panic**：panic 为 abort 级（next/05 §3.1），进程终止，池随之消失；abort 路径不承诺析构。
6. 工作集清空后才回收池的物理内存；泄漏槽的物理内存同样回收，但其中的 `T` 不析构。
7. **前提：槽存储地址稳定**（S-6）：扩容不得搬移已占用槽，否则析构中的 `self` 与活 guard 悬垂。next/05 尚未规定，登记为 next/05 附录 A 新条目，S5 回填 §2.1（建议分段存储）。

每个槽在第 2 步或第 3 步中至多进入析构一次，两条路径都先移出工作集再析构；未被析构的只有借用计数非零的泄漏槽，且必有诊断。故销毁期满足“恰好析构一次，或确定性报告泄漏”。

### 5.3 取出类方法不属释放

`opt.take()`、`buf.take(idx)`、`v.pop()` 把值取出交给调用方，取出的值随后按其绑定的作用域规则释放。保留原名，规范中明确划归“取出”。

## 6. 同步析构公理：语言中不存在异步析构（L0）

> 用户 2026-10-25：“异步析构的类型听上去是个危险的特性，是否应该完全禁止？”——裁定完全禁止。

### 6.1 公理

**所有析构动作同步完成，不含挂起点。** 作用域出口、`drop x`、取消步进中的 LIFO 析构（next/02 §1.4 第 2 步）都不会在 `}` 或 `drop` 处挂起。

- 析构钩子不得为 `async`，钩子体内不得出现 `.await`，违者报 `ASYNC_DROP_FORBIDDEN`；
- 某类资源的清理确需等待（汇合子任务、刷写远端）时，必须暴露为**显式可 `.await` 的 API**，由调用方在写出的挂起点完成，不得藏进析构。

理由：异步析构让作用域结束处出现看不见的挂起点——违背“挂起必须写 `.await`”的显式挂起原则，使以 `.await` 为锚点的静态检查（`E0705` 持锁跨挂起、`E0712` 帧视图跨挂起）漏检；值在同步上下文死亡时只能阻塞或拒绝，后者要求“含异步析构”属性传染所有容器与字段；析构等待中再遇取消需要额外中间状态（next/02 附录 B-2）。

### 6.2 `FiberScope` 改为作用域函数形态

现行 next/02 §4 的 `FiberScope` 是可持有的值，离开作用域时“可挂起地”等待子任务（§1.4 第 3 条）。改为：

**借用父帧**（`spawn_local` 的本来用途）：

```jenny
import std.fiber

async fn process_all(pkts: Vec<heap Packet>) -> void ! TaskError {
    val config: Config = load_config()
    fiber.scope(fn[pkts, config](mut s: FiberScope) -> void ! TaskError {
        for p in pkts {                                               // p：借用绑定，Origin = {pkts}
            s.spawn_local(fn[p, config]() -> void { inspect(p, config) })
        }
    }).await?                                                         // 汇合点：显式、看得见
    return
}
```

- `pkts` 为默认只读形参，`config` 为父帧局部；外层闭包以只读借用捕获二者，内层闭包逐层接力捕获 `p` 与 `config`（next/00 §6.2 公理 1）。两层都是栈闭包。

**消费父值**（移交所有权给并行子任务）改用 `spawn_parallel`，走 `heap fn` + `[own]` 轨道（next/00 §6.1）：

```jenny
async fn consume(own pkt: heap Packet) -> void ! TaskError {
    var slot: heap? Packet = own pkt
    fiber.scope(fn[mut slot](mut s: FiberScope) -> void ! TaskError {
        if slot.take() is some(p) {                                   // 单次消费范式（next/00 §6.2 公理 3）
            s.spawn_parallel(new heap fn[own p]() -> void { finish(own p) })?   // heap Packet 需满足 Send
        }
    }).await?
    return
}
```

- 栈闭包不能 `[own]` 捕获，故外层闭包以 `[mut slot]` 借用可空槽位，在体内 `take()` 取出后移入 `heap fn`。

**规则**：

- **汇合点是写出来的 `.await`**：`fiber.scope(...)` 在闭包体执行完、全部子任务结束后才返回；挂起发生在该 `.await`。跨挂起检查（`E0705` 持锁跨挂起等）照常适用；`E0712` 对子任务捕获的例外见下文第 5 条。
- **`FiberScope` 不可持有**：它只以借用形参 `mut s` 出现在作用域函数的闭包里，无公开构造，不能 `own`、存入字段或返回；“`drop` 一个 scope”不再可能。
- **作用域体闭包**：是 `fiber.scope` 的 `fn` 形参，只在本次调用内执行，符合 core/03 §1.1 参数层规则，无需例外。其接口类型写作 `fn(mut s: FiberScope) -> void ! TaskError`；附录 A 的 `fn(TypeList)` 尚不能表达形参模式，与 next/02 §6 `lock` 闭包 `fn(mut t: T)` 是同一既有文法缺口，登记，随 next/02 修订一并补。
- **结构化并发闭包例外**（承接审计 🟠-7）：core/03 §1.1 参数层规则规定 `fn` 形参只覆盖本次调用、不得存入。`FiberScope.spawn_local` 是唯一受控例外——它可以把栈闭包保存到所属 `fiber.scope` 调用的汇合点。前提与后果：
  1. **捕获 Origin 在作用域之外**：子任务闭包全部捕获项（含逐层接力的捕获）的 Origin 必须位于 `fiber.scope` 调用之外的帧。作用域体闭包内声明的局部（含 `s` 本身、循环中新建的值）不得被子任务借用捕获，违者报 `E0205`。示例中 `p` 的 Origin 是 `pkts`（`process_all` 的形参），合法。
  2. **借用延长到汇合点**：子任务闭包的捕获借用从 `spawn_local` 起持续到 `fiber.scope` 调用返回。因此多个子任务可共享只读捕获；两个子任务 `[mut w]` 同一变量，或子任务 `[mut w]` 期间作用域体再访问 `w`，按现有借用冲突规则报错。
  3. **实参必须是闭包字面量**（L0 推演 S-1）：子任务闭包的环境结构体构造在作用域体的调用栈上，作用域体返回在先、子任务运行在后。因此 `spawn_local` 在 spawn 时把环境结构体**移入作用域持有的子任务帧**：借用指针按位复制，`[copy k]` 的 `SharedValue` 拷贝随之移交（原处不再 release）。为保证移交后原处不再被使用，实参只能是闭包字面量（临时值）；传具名闭包值报 `SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL`。
  4. **捕获借用绑定存其所借位置**（L0 推演 S-13）：`fn[p]` 中 `p` 本身是借用绑定（`for` 元素、模式绑定）时，环境存的是 `p` 所借元素的地址（对元素再借用），不是 `p` 这个绑定槽的地址——绑定槽在作用域体栈上且每轮迭代被覆盖。这与 core/02 §4.3 “借用绑定的 Origin 追溯到宿主”一致。本条对所有栈闭包成立，S5 回填 next/00 §6.1。
  5. **父帧在作用域调用期间不搬移**（L0 推演 S-2，用户 2026-10-25 裁定选 (a)）：子任务借用父帧局部（如 `config`），借用跨越父帧在 `fiber.scope(...).await` 处的挂起。next/02 §1.3 允许挂起帧按值搬移，`E0712` 正是为此禁止帧驻留视图跨 `.await`。裁定：**持有活跃 `fiber.scope` 调用的帧，在该调用返回之前不被运行时搬移**（运行时内部固定，不引入用户可见的 `Pin`）；经本例外第 1–4 条校验的子任务捕获不受 `E0712` 约束。固定只需覆盖这一帧：next/02 §1.3 保障二禁止 `async` 帧持有指向调用方帧内部的地址，因此子任务可借用的源要么在持有作用域调用的帧内，要么在帧外存储（原生堆等，如 `p` 所借的 `Vec` 元素），不会落在更外层的帧里。next/02 §1.3 的 L2 目标“帧可任意搬移”对这类帧不成立，S5 回填时如实改写。
  6. **为何安全**：被借用源活得比 `fiber.scope(...)` 调用更久，该调用不早于全部子任务结束返回（取消路径同样，下文）；子任务闭包环境在子任务帧内（第 3 条）；源所在帧不搬移（第 5 条）。
  7. 列入 §8 L0 推演第 5 项。
- `spawn_parallel` 不受此例外影响：仍只收 `own heap fn`，禁止借用捕获父帧（next/02 §4）。
- **汇合策略**：`join_all`（任一失败即取消其余并抛首个错误）、`race_first`、`settle_all` 改为作用域函数的变体（候选 `fiber.scope` / `fiber.scope_race` / `fiber.scope_settle`），具体 API 在修订 next/02 时给出。
- **取消路径**（L0 推演 S-3）：next/02 §1.4 第 2 步增 **(a′)**——帧当前挂起点等待的是子帧（被 `.await` 的 `async` 调用，含 `fiber.scope`）时，本帧在该子帧终止（`__state = -2`）之前**不进入 (b)**。`fiber.scope` 的帧收到取消时先取消全部子任务，待 `active_count == 0` 后再完成自身取消；之后父帧才析构被借用的局部。等待发生在同一个已写出的 `.await` 处，不是析构中的挂起，同步析构公理不受影响。这是运行时取消协议的一部分，不是某个值的析构。next/02 附录 B-2 随之缩小为“被取消的作用域调用如何等待子任务”，不再涉及值的析构与类型传染。原 §1.4 第 3 条（`FiberScope` 异步析构汇合）删除，由 (a′) 取代。
- 不需要新语法：只用现有闭包、借用形参与 `.await`（与 Kotlin `coroutineScope { }`、Swift `withTaskGroup`、Trio nursery 同一模式）。
- 顺带修正 next/02 §10 正例 1：`scope: FiberScope` 为默认只读形参却调用 `mut self` 方法 `spawn_parallel`，属规范缺陷，随本形态消失。

## 7. 命名依据

| 语言 | 动词 | 释放的是什么 | 不采用的原因 |
| :--- | :--- | :--- | :--- |
| C++ | `delete` | 唯一所有者的堆内存（与 `new` 配对） | 暗示内存被释放；对 `gc T` / `shared` / `String` 只是放掉引用，对 guard 是解锁，只对 `heap T` 成立 |
| C# | `Dispose` | GC 之外的非内存资源；对象仍存活（僵尸态） | 暗示“对象还在、只是关闭”，与 Jenny 的 Moved 状态冲突 |
| Rust | `drop` | 所有权：值离开，后果由类型决定（`Box` 释放、`Rc` 减计数、`MutexGuard` 解锁） | 采用。与 Jenny 资源模型一致；钩子不可直接调用的规则也相同；模型对其语义有稳定预期 |

Jenny 与 Rust 的差别只在形态：用语句 `drop x` 而非函数 `drop(x)`，以与 `new` 对称、便于搜索。

## 8. 影响面、L0 推演与实施

| 对象 | 改动 |
| :--- | :--- |
| next/00 | 附录 A 增 `DropStmt`；§1.2 上下文关键字段落增 `drop`；§6.1 捕获借用绑定存其所借位置（S-13）；§6.2 公理 3 补 `[own]` 捕获项不可 `drop` |
| core/03 | §1.1 参数层规则注明 `spawn_local` 受控例外（指向 next/02 §4） |
| core/02 | §2.5 第 5 条、§3.2 末条改为 `drop x`、钩子不可直接调用、钩子内禁止 `drop self`；§3.2 增同步析构公理；示例 `p.drop()` → `drop p` |
| core/00 | §1 域表与 §3.2 矩阵 `take` / `release` 措辞；§6 正文 `release` → `invalidate`；§9 释放写法 |
| core/01 | §3.2 `String` 三态的 `drop` 行为 |
| surface/03 | §1.1 “`p.drop()` 提前销毁” → `drop p`；新增“释放与取出”小节 |
| next/02 | §1.3 L2 目标改写（活跃作用域调用期间帧不搬移）与 `E0712` 例外；§1.4 增 (a′)、删第 3 条“异步析构”；§4 `FiberScope` 改作用域函数形态，`spawn_local` 结构化并发闭包例外（闭包字面量、环境移入子任务帧）；附录 B-2 缩小；`fn` 接口类型形参模式缺口登记；`shared` / 弱引用的 `drop` 语义写入 §6；§10 正例 1 改写 |
| next/03 | `gc T` 的 `drop` 语义写入生命周期章节；池载荷含 `gc` 字段时的边移除 |
| next/04 | §2 `BumpArena` 显式 `drop`；`v.drop()` 容器提前释放措辞 |
| next/05 | `release` → `invalidate`（§2.2、附录 A、诊断名）；§2.2 写入 §5.2 精确一次析构协议与 §5.2.1 池 `Destroying` 协议（含 A-9 衔接）；§2.1 槽存储地址稳定（附录 A 新条目）；guard 的 `drop` 语义写入 §4；`rcheck` 借出中的 `drop` |
| 编译器 | `DropStmt` 解析与 σ 迁移（与作用域出口共用析构织入）；ownership_checker 现有 `.drop()` 处理改为语句；§2–§4、§6.1 诊断；`drop(x)` 门禁 |
| 语料 | 编译器测试语料 5 处 `.drop()`；seed_10 无 |

**L0 纸面推演（落地前必须完成，AGENTS.md §3.2 第 3 条）**：

1. `drop x` 与作用域出口动作的同一性，含 φ-Join（一支 `drop`、另一支不 `drop`）、循环内 `drop`、`?` 出口；
2. 钩子内整体消费 / 覆写 `self` 的拒绝（含 `own self` 方法）、`own self.f` / `drop self.f` 豁免、移出字段后整体使用 `self` 的拒绝与间接覆写的有界行为；
3. 池的 `invalidate` 协议：重入 `get`、析构期 panic、freelist 复用、池销毁，析构恰好一次；池 `Destroying` 期的重入分配、重入 `invalidate`（工作集内 / 已处理）、钩子 panic（§5.2.1）；
4. `new` 消费式解壳（`new shared own raw`）后旧壳恰好释放一次；
5. 同步析构公理与 `FiberScope` 作用域函数形态在取消路径下的行为（next/02 §1.4）；结构化并发闭包例外：捕获 Origin 判定（含逐层接力）、借用延长到汇合点后的冲突检查、取消路径下借用源的存活（§6.2）；
6. `rcheck` 借出期间的 `drop`。

**时序**：与路径分隔符统一、`new` 表达式、声明处类型可见合并为同一迁移切片。

## 9. 拍板结论（2026-10-24，用户裁定）

> 用户原话：“好的，三条都按你的建议来”。

1. **显式释放写成语句 `drop x`**，定义为“提前执行作用域出口动作”；用户 `drop` 钩子不可直接调用，`x.drop()` 报错。
2. **句柄 `h.release()` 改名为 `h.invalidate()`**。
3. **对无可释放内容的值写 `drop` 报错**，提示指向正确写法。

## 10. 修订记录

**v2（2026-10-25）**，依据修订计划（D1–D11 用户 2026-10-25 “其他建议都没有问题”；异步析构完全禁止与 `FiberScope` 作用域函数形态用户 2026-10-25 “同意”）：

- 钩子内禁止 `drop self`（`DROP_SELF_IN_DROP_HOOK`），文法改为 `"drop" , PostfixExpr` 并接受 `self`（评审 B3 / 自评 🔴-2、🟡-2）；
- 新增 §5.2 池中值精确一次析构协议（B4）；
- 新增 §6 同步析构公理与 `FiberScope` 作用域函数形态，取代原“拒绝 `drop` 异步析构类型”的处置（B6，用户 2026-10-25 升级为完全禁止）；
- `String` 的 `drop` 按三态展开（N3）；`DIRECT_DROP_HOOK_CALL` 的 fix_recipe 有条件给出，`rcheck` 借出中的 `drop` 纳入 next/05 冲突规则（N4）；
- `drop(x)` 写法门禁 `FORBIDDEN_FN_STYLE_DROP`（D11）；
- 写明 `shared(mode, weak)` 可 `drop` 而 `gc(weak)` 报错的理由（🟡-7）；
- 新增 L0 推演清单（🟠-7）；影响面补 core/00 §6、core/01、next/02（N6）；
- §2 两条补充规则（操作数限局部绑定名与 `self`；只能 `drop` 拥有且 `Alive` 的绑定）经用户独立评审 §5 第 3 条核验成立，视为确认；
- 诊断只给名称，码号待注册表（D10）。

**v3（2026-10-25）**，依据修订计划 §8（复审 Round 2；E1–E4 用户 2026-10-25 裁定）：

- §6.2 示例重写（R2）：借用父帧范式 `fn[pkts, config]` → `fn[p, config]`，`pkts` 改为只读形参；消费范式另立，用 `[mut slot]` + `take()` + `spawn_parallel(new heap fn[own p])`；
- §6.2 新增结构化并发闭包例外：`spawn_local` 可保存栈闭包至汇合点，前提是子任务全部捕获 Origin 在 `fiber.scope` 调用之外，借用延长到汇合点（R2 / 审计 🟠-7）；登记 `fn` 接口类型不能写形参模式的既有文法缺口；
- 新增 §5.2.1 池 `Destroying` 协议：销毁期 `new handle` panic（`HANDLE_POOL_DESTROYING`），按槽号升序逐槽 gen++ → 移出工作集 → 析构，钩子内 `invalidate` 分工作集内 / 已处理两种情形（R9）；
- L0 推演清单第 3、5 项扩充；影响面补 core/03、next/02、next/05。

**v3.1（2026-10-25）**，依据 S1 L0 推演（S-2 用户 2026-10-25 裁定选 (a)，其余修法唯一）：

- §6.2 结构化并发闭包例外补第 3–5 条：`spawn_local` 实参限闭包字面量、环境移入子任务帧（S-1，`SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL`）；捕获借用绑定存其所借位置（S-13）；持有活跃 `fiber.scope` 调用的帧在调用期间不搬移，子任务捕获不受 `E0712` 约束（S-2 (a)）；
- §6.2 取消路径改为 next/02 §1.4 增 (a′)：等被 `.await` 的子帧终止后才析构局部（S-3）；
- §2 钩子体内 `self` 不得整体消费或整体覆写，`DROP_SELF_IN_DROP_HOOK` 改为 `DROP_HOOK_CONSUMES_SELF`（S-4）；移出字段后不得整体使用 `self`，间接覆写的有界行为注明（S-14，第 2 项复推发现）；钩子内允许 `drop self.f`（S-8）；`[own]` 捕获项不可 `drop`；
- §5.2.1 借用计数非零的槽不析构、按 A-9 报泄漏，钩子 panic 走 abort（S-5）；槽存储地址稳定作为前提登记 next/05（S-6）；§5.2 钩子 `invalidate` 本槽的推论（S-11）；
- §1 补 `drop` 后重新初始化正例（S-12）；影响面与 L0 清单同步。
