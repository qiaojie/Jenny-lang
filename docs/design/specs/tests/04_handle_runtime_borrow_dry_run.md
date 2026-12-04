# vNext 纸面推演 04：`Handle<T>` 共享句柄与运行期借用 fallback（BorrowGuard）

> **推演对象**：[`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md) §7（`Handle<T>`，含 §7.1 借用锁机制）与 §8（运行期借用，含 §8.1 关键分岔、§8.2 五条健全性条件、§8.5 panic 确定性诊断定位、§8.6 显式声明 + 逃逸警告 + 强制安全性申明）。两份设计文本不在 next/ 卷内，本推演是其写入 vNext 规范前的纸面前置。
> **交叉检验基准**：MVP [`../../mvp/specs/core/01_types.md`](../../archive/v0.2-working-specs/specs/core/01_types.md)（特征四分法、下标三分流）、[`../../mvp/specs/core/02_ownership_and_borrowing.md`](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（σ 状态机、借用绑定演算）、[`../../mvp/specs/core/03_views_and_origin.md`](../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md)（视图公理）、[`../../mvp/specs/core/04_errors_and_effects.md`](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（`catch`/`?` 出口析构、Tier-1 载荷）；vNext [`../specs/00_syntax_and_control_flow.md`](../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)（关键字与文法）、[`../specs/02_concurrency_and_fiber.md`](../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)（`Send`/`Sync`、`E0704`、static 分流）、[`../specs/03_gc_and_managed_heap.md`](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)（`JnGcHeapDomain`、weak 侧表、`GcTrace`）。
> **日期**：2026-10-22。**方法**：场景构造后对照条文纸面执行（与 [`../../mvp/tests/mvp_lifetime_exclusive_borrow_dry_run.md`](./archive/mvp_lifetime_exclusive_borrow_dry_run.md) 同一纪律）。本文件不改规范、不改方案，发现只登记。

---

## 0. 结论

**有条件通过。** 0 个 🔴，4 个 🟠，7 个 🟡。

两项提案的核心机制在纸面上闭环：gen 与借用锁的双窗口互补无重叠无空隙（§2.4）；abort 级 trap 与错误系统的隔离成立（§2.1）；guard 作为 UniqueMove 一等值并入 σ 状态机**不需要新增任何状态**（§2.6）——§8.1「fallback 的实质 = 把借用不确定性转化为 guard 的所有权确定性」的论断经验证成立；`!Send` 裁定与 next/02 §5.1 结构归纳、next/03 §2.4 域亲和先例完全同构（§2.7）。

4 个 🟠 均为**规则未写全 / 边界未分清**，无一需要机制返工，全部可在规范撰写期以文本补丁闭合：陈旧句柄二次 release 语义未定（F-1）；§8.2 第 3 条「堆壳头加一字」与分离编译冲突（F-2）；条件 4/5 的「编译错误 vs 运行期 trap」边界未按通道划清（F-3）；§8.5 的 release 裁剪分叉必须按通道拆分，普通对象通道裁剪即 UAF（F-4）。

对全部遗留裁定点的建议（推演证据见 §4）：Handle 裁定点 1 **采纳并写死**，但须补写两段论证（gen 回绕兜底、可裁剪性前提）；裁定点 2 **裁定域级每类型一池**；§8.5 分叉**按通道拆分**（Handle 通道可裁剪、普通对象通道强制常开）；标记定名**建议 `rcheck(x, ...) { ... }` 带显式对象清单的围栏**，不建议 `dyn val`。

---

## 1. 场景公共前提

以下类型与 API 形态为全篇公共前提（按 §7 物理形态：`Handle<T>` = `{ idx: i32, gen: i32 }` 8B，TrivialCopy；池为域级隐式上下文）：

```jenny
pub struct Session {
    pub user_id: i64,
    pub quota: i64,
    pub name: String,
}

// Handle<T> 固有操作（白盒底座，推导自提案文本）：
//   Handle<T>.alloc(own v: T) -> Handle<T>     池槽位分配，建立 gen
//   h.get() -> BorrowGuard<T>?                读借用：gen 校验 + 读锁（计数 +1），失配得 null
//   h.get_mut() -> MutBorrowGuard<T>?         写借用：gen 校验 + 写锁（计数 = -1）
//   h.release() -> void                       逻辑失效：gen++，槽位入同类型 freelist
// BorrowGuard<T>：UniqueMove、!Copy、!Send；析构即解锁（计数对称回退）
```

句柄副本 `val h2 = h` 合法（TrivialCopy，无 retain、无 E0211）；guard 拷贝 `val g2 = g` 由 core/02 §3.1.5 `E0211` 拦截。

---

## 2. 核验通过项（机制闭环确认）

### 2.1 §8.2 条件 1：锁违约 trap 不可 catch ✅

**条款**：方案 §8.2-1（abort 级、不可 catch、不走 `T!`）；core/04 §4（`catch` 仅拦截 `T ! E` / `T!`）。

```jenny
fn buggy(h: Handle<Session>) -> void {
    val g = h.get() ?? return          // g 持有读锁
    val h2 = h                          // TrivialCopy 副本
    h2.release()                        // 撞锁 → panic(abort)，进程终止
    // 不存在可书写的外层 catch：release() 返回 void 而非 void ! HandleError，
    // catch 语法在类型层面无附着点
}
```

**纸面执行**：若 trap 可捕获，catch 之后 `g` 仍 Alive 而其指向的槽位已逻辑失效 → UAF/串台；方案以「panic 独立于错误系统」从语法层面封死——`release()` 的签名是 `-> void`，没有 `! E` 就没有 `catch` 附着点，`?` 亦无传播对象。与越界 trap、OOM trap 同一哲学位（core/01 §1「Debug 默认溢出 Trap」、surface/03 OOM trap 现状）。**闭环成立。**

### 2.2 §8.2 条件 2：读写分离收口 mut-mut 词法盲区 ✅

**条款**：方案 §7.1 推论 2、§8.2-2。

```jenny
fn alias_blind(h: Handle<Session>) -> void {
    val h2 = h                          // 词法规则看不见副本间别名
    val g1 = h.get_mut() ?? return      // 计数 := -1（写者独占）
    val g2 = h2.get_mut() ?? return     // 运行期：计数非 0 → panic
}
```

**纸面执行**：句柄可拷贝 ⟹ 任何静态规则（含 core/02 §3 全部状态）都无法阻止两个副本同时 `get_mut()`——这是句柄方案**固有**的词法盲区，RefCell 式计数（正数 = 读者数，-1 = 写者）是唯一收口。方案「这不是可选项」的论断经场景验证为真。冲突检测是确定性的（单域内无交错），panic 消息可携两个加锁点位。**闭环成立。**

### 2.3 §8.2 条件 5：层间相干性（静态知识存在处禁 fallback）✅

**条款**：方案 §8.2-5、§8.5（该条件同时是免误报条件）。

```jenny
fn coherence(v: Vec<Session>, i: i64) -> void {
    val s = v.as_slice()                // σ(v) := FrozenByView(s)（core/03 §3.2）
    // 此处对 v[i] 申请冲突的运行期写借用（普通对象通道）：
    // rcheck(v) { val g = borrow_mut(v[i]) ... }
    // → 编译错误，非运行期 trap：v 的 FrozenByView 是静态知识，条件 5 直接拒绝
    print(s.len())
}
```

**纸面执行**：Frozen/MutBorrowed 状态下的冲突运行期借用申请在编译期可判定 ⟹ 报编译错误；运行期借用只在静态知识缺席处（动态下标、擦除载荷、词法外逃逸）启用。误报面检查：正确程序不会在静态冻结期申请冲突借用，故「正确程序永不触发」不误伤。**闭环成立。**（其互补边界——什么留给运行期 trap——见发现 F-3。）

### 2.4 gen 与锁的双窗口互补 ✅（本推演最核心的正向结论）

**条款**：方案 §7.1 推论 3、§7 裁定点 1。

**窗口 A（锁管活视图）**：

```jenny
fn window_lock(h: Handle<Session>) -> void {
    val g = h.get() ?? return           // 读锁持有中
    val h2 = h
    h2.release()                        // gen 仍匹配，但计数 ≠ 0 → panic（锁窗口拦截）
    print(g.user_id)
}
```

**窗口 B（gen 管释放后陈旧句柄）**：

```jenny
fn window_gen(h: Handle<Session>) -> void {
    val h2 = h
    h.release()                         // 无活 guard：合法，gen++，槽位入 freelist
    val h3 = Handle<Session>.alloc(own Session { user_id: 9, quota: 0, name: "new" })
    // 运行时恰复用同一槽位（idx 相同，gen 已不同）
    val g = h2.get()                    // gen 失配 → null，绝不可达新对象
    if g is some(_) { print("unreachable") }
}
```

**纸面执行**：两窗口在时间上**严格不重叠**——槽位生命周期被 `release` 切成「有主期」（锁有效，gen 不变）与「腾空/复用期」（gen 已递增，锁归零）；release 撞锁被窗口 A trap ⟹ 不存在「释放与活视图并存」的第三态。gen 失配的 `get()` 恒得 `null` 是**可空返回类型承载的确定性结果**，不是 trap（正常控制流）。两机制缺一不可的论证经场景成立：只有锁则陈旧句柄 get 到新对象（逻辑串台）；只有 gen 则活视图窗口内 release 无法拦截。**互补闭环成立。**

### 2.5 §8.2 条件 3：计数位置编译期可知（栈/池侧）✅（堆壳侧见 F-2）

Handle 通道：计数与槽位元数据合包，随 `Handle<T>` 类型的引入而分配——无 `Handle` 的程序零成本，「无全民税」成立。普通对象通道的栈绑定侧：「栈绑定加隐式计数槽」是函数内部分配决策，无跨模块可见性，成立。堆壳侧不成立，见发现 F-2。

### 2.6 guard 并入 σ 状态机零扩展 + 全部出口路径解锁（含 `?`）✅

**条款**：方案 §8.1（具现为首等值）、§7.1 推论 4（解锁视同合成析构）、§8.4-3（UniqueMove/!Copy）；core/02 §3.1/§3.2、core/04 §4。

```jenny
fn all_exits(h: Handle<Session>, flag: bool) -> i64 ! DbError {
    val g = h.get() ?? return 0                  // 出口 1：?? 提前 return，g 未诞生或已解锁
    if flag {
        return g.user_id                          // 出口 2：return —— LIFO 析构 g → 解锁
    }
    val q = load_quota(g)?                        // 出口 3：? 传播 —— core/04 §4 明示
                                                  // 「? 在词法块出口同样触发 LIFO 级联析构」
    val g2 = own g                                // own 易主：σ(g) := Moved，解锁义务随 g2
    return g2.quota                               // 出口 4：g2 析构 → 解锁（恰好一次）
}
```

**纸面执行**：
1. **状态机零扩展**：guard 是普通 `NeedsDrop`/`UniqueMove` 绑定，σ 五态（Alive/Borrowed/MutBorrowed/FrozenByView/Moved）全够用；解锁挂在其合成析构上，与自定义 `drop` 类型同一条织入通道（core/02 §3.2）。§8.1「不破坏状态机」的论断成立。
2. **出口完备性**：core/04 §4 明文「`?` 与 `catch` 在词法块出口同样触发 core/02 §3.2 的 LIFO 级联析构」——`?` 提前传播路径的解锁义务**已有明文承接**，推论 4 只需引用、不需新机制。`break`/`continue`/`raise` 同为词法块出口，同一条覆盖。
3. **无双解**：`own g` 移交净零（core/02 §2.2 易主公理），旧主 Moved 出口跳过、新主析构一次；分支汇合由 §3.1.6 φ-join 统一为 Moved，不会两侧各解一次。panic 路径无需解锁（进程终止，池随进程消失）。
4. **先例**：next/02 §6.3「闭包以错误退出时同样织入解锁」是同一义务在锁守卫上的既有先例。**闭环成立。**

### 2.7 `!Send` 裁定与现有类型域规则同构 ✅

**条款**：方案 §8.4-3；next/02 §5.1（结构归纳）、§5.2（`E0704` 触发条件）、§2.1（`static` 分流）；next/03 §2.4（域亲和性论证）。

```jenny
// ❌ 反例 1：跨域投递 guard（E0704）
async fn leak(h: Handle<Session>) -> void {
    val g = h.get() ?? return
    ctx.spawn_parallel(*fn[own g]() -> void {      // 拒：BorrowGuard !Send，帧类型归纳失败
        print(g.user_id)
    })
}

// ❌ 反例 2：全局 static 持有 Handle（E0704 static 分流）
static SESSION: Handle<Session>                    // 拒：全局 static 仅允许常量或 Shared<T, Mode>
```

**纸面执行**：裁定后果逐条核对——
1. next/02 §5.1 归纳规则的基例表新增一行即可承载（`Handle<T>`、`BorrowGuard<T>` ⇒ ¬Send ∧ ¬Sync），与 `^T`/`weak ^T` 的「域亲和性，非移动性」论证逐字同构：借用计数非原子 + 池索引绑定私有域 ⟹ 跨线程发送即跨域 UAF。
2. **StrandSerial 迁移一致性**：`@tls static` 为域局部、随域迁移（next/02 §2.1）；Handle 池同为域级 ⟹ 域随 Strand 迁移时池一并走，挂起帧内的 Handle/guard 不失效。WorkStealing 无线程私有域，由 `spawn_parallel` 的 Send 约束在入口静态拦截。
3. **错误载荷**：Handle 8B TrivialCopy 可入 Tier-1 载荷，但跨域错误汇聚点（`SPAWN_JOIN` 嫁接等）对 `!Send` 载荷报 `E0704`（next/02 §1.5-4/§3-3）——通道齐全。
4. **跨线程共享的合法出路**有明示：Shared 通道（§8.4-3），与 next/03 §2.4「跨线程唯一合法路径」清单兼容。**闭环成立**，无悬空后果。

### 2.8 §8.6 逃逸警告 + `@safe` 强制申明协议 ✅

**条款**：方案 §8.6-3/4。

```jenny
struct SessionTable { active: Vec<BorrowGuard<Session>> }   // 形态示意

fn checkout(h: Handle<Session>) -> BorrowGuard<Session> {
    val g = h.get() ?? unreachable_empty_pool()   // return guard：默认警告 W_xxx_GUARD_ESCAPE
    return g
}

@safe("guard 寿命受 session 表约束：连接关闭时先归还全部 guard 再 release 句柄")
fn checkout_ok(h: Handle<Session>) -> BorrowGuard<Session> {
    return h.get() ?? unreachable_empty_pool()     // 标注带必填申明文字 → 消警
}

@safe                                            // ❌ 空标注：不消警（协议明文）
fn checkout_bad(h: Handle<Session>) -> BorrowGuard<Session> { ... }
```

**纸面执行**：逃逸从 `E0203`/`E0207` 的硬错误降级为「默认警告 + 标注消警」是**有意的表达力红利**（§8.3），安全性由 trap 兜底、可审计性由「申明文字必填 + 审计聚合」兜底——警告可压、责任不可隐。guard 逃逸后 `h2.release()` 撞锁 panic（§2.4 窗口 A）正是「申明被违反」的确定性兑现点：诊断定位 = panic，归责文本 = `@safe` 字符串。**闭环成立。**（改进建议见 F-10。）

### 2.9 panic 确定性诊断定位 ✅

**条款**：方案 §8.5（逻辑点位与逻辑值、池分配复用顺序须确定）。

**纸面执行**：消息载体 `{ idx, gen }` + 加锁点位 + 对象逻辑标识，无地址无分配序；池复用走 freelist（LIFO 顺序由代码路径唯一决定），单域内无调度交错 ⟹ 同一程序同一输入恒得同一诊断。与 next/02 §8.3 `DeterministicSim` 的可回放性要求兼容。**闭环成立。** 附注：「误报不可接受」推论经 §2.3/§2.4 场景复核——正确程序（不撞锁、不用陈旧句柄）无任何计数路径可触发 panic，无误报面。

### 2.10 与 weak `^T` / `SlotBuf` / 域级侧表的三合一同构 ✅

**条款**：方案 §7「机制同构」；next/03 §5.1（`JnWeakGcRef { entry_idx, gen }`）；方案 §5 I3（SlotBuf 登记）。

逐条对照：

| 性质 | weak `^T`（next/03 §5） | `Handle<T>`（方案 §7） | 判定 |
| :--- | :--- | :--- | :--- |
| 表示 | 8B `{ entry_idx: u32, gen: u32 }`，TrivialCopy | 8B `{ idx: i32, gen: i32 }`，TrivialCopy | 同构（位宽见 F-6） |
| ABA 校验 | `entry.gen == w.gen && obj_ptr != NULL` | `slot.gen == h.gen` | 同构 |
| 失效 | 对象销毁 gen++、O(1)、0% 扫描 | release gen++、O(1) | 同构 |
| 域私有 | 域弱侧表、!Send | 域级池、!Send | 同构 |
| 差异 | 需强根持有者 | 无强根、显式 release | 提案已自述 |

池底座 = SlotBuf + 一列 gen 数组 + 一列借用计数，侧表合并承载 weak 与 Handle 的收敛方向在纸面无矛盾。**闭环成立**（GC 注册的衍生义务见 F-11）。

---

## 3. 发现清单（按严重度排序）

### F-1 🟠 陈旧句柄二次 release 语义未定；release 的校验次序须写死

**场景**：

```jenny
fn double_release(h: Handle<Session>) -> void {
    val h2 = h
    h.release()              // 第一次：合法，gen++
    // …槽位被同类型新对象复用，h3 存活中…
    h2.release()             // 第二次：gen 失配。trap？静默？
}
```

**涉及条款**：方案 §7.1 子决策（「trap（建议，等价 use-after-free 检测）还是静默返回」未定）；§8.5（漏报 = 静默损坏）。

**分析**：若静默返回，「释放错了句柄」这一编程缺陷完全无诊断，直接违反 §8.5 自己立下的「漏报 = 静默损坏」原则——且该场景的真实危害不是内存安全（gen 兜底），而是**业务层面的所有权错乱**（调用方以为对象已释放，实际释放的是别人的句柄或什么都没释放）。trap 的边际成本为零：release 本就必须读槽位做 gen 校验（否则无法区分「第一次合法 release」与「陈旧 release」），失配即 panic 只是校验失败分支的走向选择。另有一条方案完全未写的次序问题：release 需**先 gen 校验、后锁校验**——顺序反了会对「陈旧句柄 + 槽位被复用且正被借用」报出误导性的锁违约（指向新主的 guard 点位），违反 §8.5 诊断可信性。

**修复建议**：裁定 trap；规范写明 release 的校验次序（gen → 锁）与两档诊断文案（`HANDLE_STALE_RELEASE` / `HANDLE_BORROW_VIOLATION` 或等效定名）。

### F-2 🟠 §8.2 条件 3「堆壳头加一字」与分离编译冲突

**场景**：

```jenny
// 模块 A（库作者）：从未想过运行期借用
pub struct Doc { pub pages: Vec<Page> }
pub fn load(path: str) -> *Doc ! IoError { ... }

// 模块 B（应用层）：对 *Doc 走 rcheck 运行期借用
rcheck(doc) {
    val g = borrow_mut(doc)   // 计数在哪？堆壳头要有字——但 A 编译时不知道
}
```

**涉及条款**：方案 §8.2-3（「栈绑定加隐式计数槽、堆壳头加一字」「无全民税」）。

**分析**：「堆壳头加一字」使 `*T` 的堆布局依赖**全程序**知识（是否存在任何对该类型的运行期借用点）——模块 A 单独编译时无法确定 `*Doc` 的头布局；要么全民加字（违背「无全民税」自身条款），要么跨模块布局漂移（二进制产物不一致）。这是计数位置规则里唯一跨编译单元的部分，栈侧与池侧（F-2.5 ✅）都无此问题。

**修复建议**：二选一——(a) 计数入**域级侧表**（对象地址 → 计数，与 weak 表同构，正是方案 §7「域级槽位侧表一处实现三处受益」的第四次受益），布局零侵入、按借用点付费，天然满足条件 3；(b) 类型声明处 opt-in（如 `struct Doc` 加标记使壳头带字），把「会被运行期借用」提升为类型的编译期可见属性，模块边界稳定。倾向 (a)，与收敛方向一致。

### F-3 🟠 条件 4/5 的「编译错误 vs 运行期 trap」边界未按通道划清

**场景**：

```jenny
fn boundary(x: *Doc) -> void {
    rcheck(x) {
        val g = borrow(x)            // g 词法可见
        x.drop()                     // 条件 4 说「锁定期禁销毁」——编译错误还是 panic？
        f(own x)                     // 条件 4 说「禁 own 移动」——同上
    }
}
// 对照：guard 经 @safe 逃逸入 session 表后，另一模块 f(own x)
// → 词法不可判，只能运行期 trap
```

**涉及条款**：方案 §8.2-4（禁销毁/禁 own/禁 mut 列为锁义务）、§8.2-5（静态知识存在处报编译错误）、§8.5（锁违约 = panic）。

**分析**：条件 5 说「静态知识存在处不许 fallback（编译错误）」，条件 4 + §8.5 说「锁定期违禁 = panic」——对**词法可判**的同一场景（guard Live 内 `own x`），两条文都声称管辖：一个要编译错、一个要运行期 panic。冲突尚未爆雷只是因为方案没写判定优先级。且方案混写了两个通道而未分述：Handle 通道的池对象**无词法根**（访问全经 guard），条件 5 永不触发、全部归运行期；普通对象通道（rcheck）才存在静态/运行期的分野。

**修复建议**：立法一句优先级规则——「guard 的 Live 词法可判的冲突（同函数内对同源绑定 `own`/`mut`/`drop`）一律编译错误；仅别名不确定或 guard 逃逸出词法可判范围的冲突归运行期 trap」；并在规范中把 Handle 通道与普通对象通道分节书写，条件 5 标注为仅适用后者。

### F-4 🟠 §8.5 可裁剪分叉必须按通道拆分：普通对象通道裁剪即 UAF

**场景**：

```jenny
// release 构建裁剪了借用计数（分叉 b）之后：
fn channel_handle(h: Handle<Session>) -> void {
    val g = h.get() ?? return
    val h2 = h
    h2.release()             // 无计数 → 放行；槽位腾空入 freelist
    print(g.user_id)         // g 读已腾空槽位 → 若被同类型复用则逻辑串台
                             // 但裁定点 1 保证：内存不释放、类型不混淆 → 内存安全，仅逻辑错
}

fn channel_plain(x: *Doc) -> void {
    rcheck(x) {
        val g = borrow(x)
        x.drop()             // 无计数 → 放行；堆壳物理释放
        print(g.pages.len()) // g 悬垂 → UAF（无裁定点 1 兜底：普通对象释放即还内存）
    }
}
```

**涉及条款**：方案 §8.5 遗留分叉（(a) 常开 vs (b) release 裁剪）；§7 裁定点 1；§7.1 子决策（uncheck 围栏豁免借用计数）。

**分析**：这是本次推演发现的**裁定点间隐藏耦合**：(b) 方案的安全可行性完全由裁定点 1 担保——「逻辑失效 + 物理回收延迟到池销毁 + 同类型复用」使得 Handle 通道摘掉计数后最坏退化为逻辑串台，不构成内存不安全；普通对象通道无任何等效兜底（`drop`/作用域出口立即物理释放），裁剪计数 = 摘掉唯一的 UAF 防线。同理，§7.1 的 `uncheck` 豁免围栏子决策继承同一拆分：对 Handle 通道豁免 = 用户担保无冲突别名（同 @safe 哲学）；对普通对象通道豁免 = UAF 通道。**方案按现状把 (b) 写成全局构建选项是不安全的。**

**修复建议**：裁定拆分——Handle 通道允许 (b)（显式 opt-out，语义 = 退化为纯逻辑诊断缺失，内存安全由裁定点 1 保底）；普通对象通道强制 (a) 常开。若不愿接受通道分裂，则整体 (a)。此裁定反过来强化了裁定点 1「必须写死」的地位（见 §4）。

### F-5 🟡 裁定点 1「同类型复用」的必要性论证未写全

**涉及条款**：方案 §7 裁定点 1。

**分析**：方案只写「旧句柄 gen 失配，get() 恒得 null」——但这是 gen 的功劳，不是同类型复用的功劳，读者会问为什么还要限制复用类型。推演补全的真正论证有两条：(a) **gen 回绕兜底**——32 位 gen 的 2³² 回绕是已接受理论边界（next/03 §5.3 同例），回绕后陈旧句柄 gen 恰好匹配新对象：若允许跨类型复用，此刻 `get()` 返回**类型混淆的对象指针 = 内存不安全**；同类型复用把该边界从「内存安全破坏」降级为「逻辑串台」；(b) **可裁剪性前提**——同 F-4，裁定点 1 是 §8.5(b) 对 Handle 通道开放的担保。建议把这两条推理随裁定点写入规范，否则「必须写死」的强制性缺乏依据。

### F-6 🟡 gen/counter 位宽未对齐；计数回绕边界未声明

**涉及条款**：方案 §7（`{ idx: i32, gen: i32 }`）；next/03 §5.1（`entry_idx: u32, gen: u32`）。

**分析**：weak 侧表用 u32 并明文声明 2³² 回绕边界；Handle 写 i32 且未声明回绕语义，三合一实现时必撞此差异。另借用计数（读者数）的位宽与溢出边界方案未提——2³¹ 个并发读者不可达，属理论边界，但规范应像 weak 表一样写一句「已接受边界」。

**修复建议**：统一为 u32，补一行回绕边界声明（引用 next/03 §5.3 先例）。

### F-7 🟡 §7.1 推论 1「锁区间恒为栈区间」的措辞与 §8.3 逃逸红利不自洽

**涉及条款**：方案 §7.1 推论 1（「MVP 视图栈绑定不逃逸，锁区间恒为栈区间」）vs §8.3/§8.6（guard 可 return、可存容器）。

**分析**：`h.get()` 的返回既已被 §8.3 裁定为 `BorrowGuard`（可逃逸的 owning 值），「锁区间恒为栈区间」字面上不再成立——guard 存进 session 表时锁区间跨函数。结论本身**仍然成立**，但依据要从「Live/Origin 分析」换成「guard 析构点由 RAII 织入静态确定（含容器元素随容器析构）」。措辞不更新，规范撰写者会按旧依据设计检查器，漏掉逃逸 guard 的解锁织入点（容器析构路径）。

**修复建议**：推论 1 改写为「解锁点 = guard 的析构点，由 σ 跟踪 + LIFO 织入静态确定；逃逸不改变确定性（容器/宿主析构即解锁），只改变区间长度」。

### F-8 🟡 guard 物理布局未定，牵连 Tier-1 错误载荷能力

**涉及条款**：方案 §7（仅定了 Handle 8B）；core/04 §2.2（Tier-1 ≤ 8B 载荷）。

**分析**：guard 需要寻址槽位（idx 足够，池隐式）+ 可选自校验（携带 gen 快照可在析构时校验「我解的是不是我加的那把锁」，防御槽位被 release+复用后计数恰好归零的边角）。8B（仅 idx）则 guard 可入错误载荷跨栈传播（catch 析构即解锁，语义自洽）；16B（idx+gen）则撞 `E0217`。方案未定，规范撰写前需定稿。

**修复建议**：规范修订时定稿布局；若取 8B，需在 core/04 附录 B 补一句 guard 载荷的出口解锁织入点。

### F-9 🟡 池销毁协议未写：域拆解时的借用计数不变式

**场景**：

```jenny
@tls static LEAKED: Vec<BorrowGuard<Session>>    // 域局部长存结构持有未归还 guard
// 域（Strand/线程）寿终拆解 → 池物理回收 → 残留计数 ≠ 0
```

**涉及条款**：方案 §7 裁定点 1（「物理回收延迟到池销毁」——池销毁本身无条文）；next/02 §2.1（@tls static 随域）。

**分析**：「延迟到池销毁」把池销毁变成了唯一的物理释放点，却没写销毁前提。域拆解时若存在未归零计数（逃逸 guard 滞留于域局部存储），物理回收后无人再解引用（域代码已停），实际无 UAF；但这是**泄漏类缺陷**的最后一个可诊断点，静默丢弃违背 §8.5 精神。

**修复建议**：补一条池销毁不变式——「域拆解时逐池校验全部计数为零、残留句柄 gen 全失效；非零计数产出确定性泄漏诊断（不 panic，域已在拆除）」。

### F-10 🟡 `@safe` 申明文字未接入诊断输出

**涉及条款**：方案 §8.6-3/4、§8.5。

**分析**：逃逸 guard 撞锁 panic 时，消息携带加锁点位与对象逻辑标识，但**不回显**该 guard 注册过的 `@safe` 申明文字——而申明文字恰恰写着被违反的那条假设（「release 前全部归还」）。接入成本为零（审计聚合已收集全部申明），收益是诊断闭环：报错现场直接呈现「谁承诺了什么、哪条被打破」。

**修复建议**：panic 消息与审计报告的 guard 条目各加一栏「最近关联的 @safe 申明」。

### F-11 🟡 Handle 池（T 含 `^U` 时）的 `GcTrace` 登记缺口

**涉及条款**：next/03 §7 规则 5（白盒容器清单）；方案 §5 I3（SlotBuf 已登记）。

**分析**：`Handle<^U>` 的池槽位含托管指针——池是白盒容器，与 I3 登记的 `SlotBuf<^U>` 完全同例，但方案 §7 与 I3 均未把 Handle 池列入 `GcTrace` 复合体清单。推演确认语义无新难（trace_fn 遍历占用槽位，占用性由 gen/位图判定），属登记遗漏而非设计缺陷。

**修复建议**：Handle 池写入 next/03 §7 规则 5 白盒清单，与 SlotBuf 同一条款；释放槽位的 ^U 内容随 release 走堆内边覆写规则（§4.2 移除族对称协议）。

---

## 4. 遗留裁定点建议（基于推演证据）

### 4.1 Handle 裁定点 1（逻辑失效 + 同类型槽位复用）：建议采纳并写死

推演未发现任何推翻该基石的场景；相反，F-4/F-5 给出两条此前未写明的**正面**论证：它是 gen 回绕边界的内存安全兜底，也是 §8.5(b) 裁剪对 Handle 通道开放的前提。建议落规范时：(a) 补写 F-5 的两条论证；(b) 补 F-9 的池销毁不变式；(c) 补 F-1 的 release 校验次序（gen → 锁）。

### 4.2 Handle 裁定点 2（域级每类型池 vs 全局池）：建议裁定域级每类型一池

推演证据：

1. **全局池与已落锤裁定直接冲突**：§8.4-3 裁定 Handle `!Send`、§8.2-3 裁定计数非原子。全局每类型一池被多线程触及时，计数必须原子化（推翻成本裁定）或加锁（更贵）；若规定全局池仍线程亲和，那它就是域级池的别名。
2. **同构性全部偏向域级**：`JnGcHeapDomain.weak_table`（next/03 §2.4/§5）即域级侧表；`@tls static` 域局部随 Strand 迁移（next/02 §2.1）提供现成的域生命周期语义，Handle 池挂同一锚点零新增概念。
3. **全局方案的隐式全局状态张力为真**：与 next/02 §5.2 的 static 分流裁定（全局 static 仅常量或 Shared）哲学相悖——全局池实质是一个不经 static 分流审查的隐式全局可变状态。
4. **裁决后果须随附写明**：Handle 的创建（`alloc`）以当前域为隐式上下文；`Handle<T>` 值不含池标识（8B 装不下）正是域级方案的自洽点——句柄跨域流动已被 `!Send` 封死（§2.7），不存在「拿着句柄找不到池」的合法程序态。

### 4.3 §8.5 可裁剪分叉（常开 vs release 裁剪）：建议按通道拆分

推演证据见 F-4：**Handle 通道**允许 (b)（显式 opt-out；裁定点 1 保底内存安全，裁剪语义 = 放弃逻辑串台诊断）；**普通对象通道**（rcheck 围栏）强制 (a) 常开（裁剪即 UAF 通道，无可裁性）。§7.1 的 `uncheck` 豁免围栏子决策继承同一拆分。若规范作者不愿维护通道分裂语义，整体 (a) 是安全的保守默认，(b) 降级为 Handle 专属构建开关。

### 4.4 标记定名（`dyn val` vs `rcheck` 围栏）：建议 `rcheck(x, ...) { ... }`

推演证据：

1. **`dyn` 已被占用且语义不同**：next/00 关键字表（54 个）中 `dyn` 为 trait 对象擦除（TypeExpr 产生式 `[ "*" | "^" | "mut" ] "dyn" TypePath`，[../specs/00_syntax_and_control_flow.md](../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) A.4）。`dyn val` 在文法上无冲突（Stmt 产生式不以 `dyn` 开头，LL 可分流），但「动态派发」与「动态检查」共用一个关键字是持续的语义误导。
2. **前缀形式标错位置**（实质理由）：§8.2-3 要求**被借对象**携带计数槽，而 `dyn val g = ...` 标记的是 **guard 绑定**——计数位置与标记位置分离，编译器需从右值反推目标对象集合，多对象借用（`borrow(a) + borrow(b)`）还需另立规则。围栏形式 `rcheck(a, b) { ... }` 直接列出目标对象集合，与 `uncheck(seq1, ..., seqN)` 的「列出集合 = 义务全集」（core/04 §5.3）精确对偶——这正是方案自己追求的「反向对偶」。
3. **代价**：`rcheck` 需新增保留字（54→55）或按上下文关键字处理；`uncheck` 是先例，成本已验证可接受。

---

## 5. 修复建议优先级

只登记，本推演不改任何文件。

1. **F-4（🟠）**：§8.5 分叉按通道拆分——这是唯一「按字面全局落地会开出 UAF 通道」的发现，阻塞 vNext 规范撰写。
2. **F-2（🟠）**：计数位置改域级侧表（或类型 opt-in）——涉及堆布局与模块 ABI，越晚改代价越大。
3. **F-1（🟠）**：陈旧 release = trap + 校验次序（gen → 锁）。
4. **F-3（🟠）**：条件 4/5 的编译错误 / 运行期 trap 优先级规则 + 两通道分节书写。
5. **F-5/F-6（🟡）**：裁定点 1 论证补全；gen 位宽对齐 u32 + 回绕边界声明。
6. **F-7/F-8（🟡）**：推论 1 措辞更新；guard 布局定稿（8B vs 16B，牵连 Tier-1 载荷）。
7. **F-9/F-10/F-11（🟡）**：池销毁不变式；`@safe` 文字接入诊断；Handle 池入 `GcTrace` 白盒清单。

以上全部落实后，§7/§8 可进入 vNext 规范撰写（落点建议：Handle 与 BorrowGuard 单立 next/ 新卷或并入 next/03 堆卷，文法改动仅 `rcheck` 一处）。
