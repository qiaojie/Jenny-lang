# W6 独立纸面推演：拆除、故障与域结束

> **规范基线**：提交 `80e2b03`。
> **工作包**：[全量纸面推演计划](../../../../plan/archive/full_dry_run_plan.md) W6；独立线报告，未读取其他 independent 报告或主线 W1–W7 报告。
> **范围**：词法出口与 LIFO、错误出口、故障展开、`fiber.scope`、锁中毒、析构中再故障、域结束七步、`@tls` / `FiberLocal` / 句柄表 / arena 表、帧搬移窗口、OOM 与 `pending_free`、计数与代际边界、栈溢出。
> **方法**：通读计划及 core/00–04、next/00–05、next/07–09、surface/02–03 现行原文；next/06 仅采用计划指定边界。以下全部为纸面状态推演；片段是语义锚点，**未宣称经编译器解析或运行**，没有实测数字。
> **边界假设**：采用计划 §2.2：跨域只经 `Send` 值的 `own` 移交；动态库不共享句柄表与运行时域；`dyn` 分派与字典按已正确实现；D-a 整堆后备追踪，分配器、阈值、归还策略为任一实现候选。排除 next/06、FFI、RISK-1 成环专题、监督 API、L2 性能。
> **结论**：**不通过，1 🔴 / 4 🟠 / 2 🟡。** `@tls static` 逐项析构后到统一封闭前的窗口存在已证实的 UAF 路径（IW6/D-1）。另有 FiberLocal 销毁次序空白、最终清扫保留子图规则空白、构造中途故障清理空白、销毁期故障名冲突。
> **覆盖**：**34 个场景，5 张矩阵 / 41 个逐格核对**。缺陷编号独立为 `IW6/D-k`，不表示已修，不代替台账裁定。

## 0. 缺陷汇总

| 编号 | 级别 | 性质 | 最小位置 | 结论 |
| :-: | :-: | :--- | :--- | :--- |
| **IW6/D-1** | 🔴 | 已证实内存不安全 | next/03 §12 第 2、4 步 | 后析构的 `@tls` 钩子可在统一封闭前访问已经析构的早先 `@tls`，读到已释放原生资源；须规定逐项封闭/失效语义，不能只靠第 4 步总封闭。 |
| **IW6/D-2** | 🟠 | 规则空白 | next/03 §12 第 2 步；next/02 §7.2 | `FiberLocal` 只写“再处理”，没有初始化逆序、逐项失效及与句柄表的相对顺序；同类交叉访问无法判定。 |
| **IW6/D-3** | 🟠 | 规则空白 | next/03 §12 第 5 步对 §6.4 第 3–6 步的引用 | 最终清扫排除“保留表项对象及其可达对象”，但未规定如何把它们种入标记/保留闭包，也未说明拆边时“已标记存活对象”的对应集合。 |
| **IW6/D-4** | 🟠 | 规则空白 | `new heap` / `new gc` 部分构造 + 故障 | 已分配壳、已初始化字段、临时值与根登记在后续初始化式故障时如何回滚未定义；普通 LIFO 只覆盖已经形成的绑定。 |
| **IW6/D-5** | 🟠 | 卷间冲突 | next/02 §11.3 第 4 步 vs next/05 §2.2.1、next/03 §12 第 4 步 | “拆除中任何再故障均为 `FAULT_DURING_TEARDOWN`”与销毁期专用 `HANDLE_POOL_DESTROYING` / `DOMAIN_SEALED_ACCESS` / OOM / 栈溢出没有诊断优先级。 |
| **IW6/D-6** | 🟡 | 陈旧措辞 | core/02 §3.4 第 3 条 | 仍写动态别名冲突“运行期 abort”，与现行可恢复故障及生产配置隔离拆除不一致；应按 core/04 §7.4 解释。 |
| **IW6/D-7** | 🟡 | 状态互相矛盾 | next/03 附录 B 第 15 条 vs 附录 D | 同一终结期白对象问题一处写“用户暂缓裁定”，另一处写“已裁定关闭”；本报告以正文 §11、§12 和附录 D 的现行规则为推演依据。 |

---

## 1. 作用域退出与 LIFO

### S01　正常出口、提前 `drop`、逐变量摘根

```jenny fragment
fn normal() -> i64 {
    val a: gc A = new gc A { }
    val b: heap B = new heap B { }
    val c: String = String.from_str("c")
    drop b
    return 1
}
```

- `a/b/c` 初始化后均 `Alive`；`a` 的对象 `rc=1`，根槽 `slot(a)=a`，`b` 独占堆壳，`c` 按实际三态计数。
- `drop b`：完整析构 `B` 并释放壳，`σ(b)=Moved`，出口跳过；无 `gc` 计数变化。
- `return`：先物化返回值；按声明逆序处理 `c → b → a`。`b` 跳过；`a` 是最后处理的活变量，`rc(a):1→0`，进入 `destroy_queue`，对象置 `DEAD`、弱项失效、合成析构、进入 `pending_free`；**该变量析构后立即摘根/清槽**，两步间无分配安全点。不能在析构 `c` 前整体摘根。
- 条文：[`core/02 §3.2`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):139–144、[`core/02 §3.4`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):156–183、[`next/03 §3.1 第7条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):189–195、[`next/03 §4.2–4.3`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):277–309。
- **结论：✅。** 无环对象立即析构，物理归还可延迟；根保留到各变量自身析构完成，无提前回收窗口。

### S02　`?` 错误出口的嵌套 LIFO 与错误链保活

```jenny fragment
fn inner() -> i64 ! AnyError {
    val a: heap A = new heap A { }
    {
        val b: heap B = new heap B { }
        val x: i64 = may_fail()?
        return x
    }
}
```

- `may_fail()` 返回错误时，错误值先成为本次返回的拥有值；`x` 未诞生，`σ(x)` 不存在。
- 内层先析构 `b`，外层再析构 `a`；若错误带 `parent`，错误根仍持有整个 `heap ErrorNode` 独占树，局部析构不能释放它。
- 条文：[`core/04 §4`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):176–185、[`core/04 §2.4`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):90–99、[`core/02 §3.2`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):139–144。
- **结论：✅。** 错误值与帧局部是不同所有者；`?` 不是跳过清理的跳转。

### S03　消费式遍历提前 `break`

```jenny fragment
fn drain(v: Vec<heap Node>) -> void {
    for own n in own v {
        if stop(n) { break }
        consume(own n)
    }
}
```

- 进入循环：`σ(v)=Moved`，容器残骸持有尚未 drain 的元素；每轮 `n:Alive`。
- `consume(own n)` 后 `σ(n)=Moved`，无出口析构；`break` 当轮若 `n` 仍活，先按内层局部析构 `n`，再析构容器残骸中的剩余元素；以后不再重复析构 `v`。
- 条文：[`core/02 §4.5`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):232–251、[`core/02 §3.2`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):139–144。
- **结论：✅。** 当前元素、已消费元素、未消费元素三类所有权互不重迭。

### S04　普通析构钩子故障后第 2 阶段字段清理

```jenny fragment
impl Packet {
    pub fn drop(own self) -> void {
        drop self.a
        risky(self.b)       // 发生可恢复故障
    }
}
```

- 进入钩子：`self.a/b` 均活；`drop self.a` 后 `a` 已完成析构，第 2 阶段不得再做。
- `risky` 首次故障：在 `panic=contain` 且有隔离单元时开始拆除；钩子帧展开，`self.a` 跳过、`self.b` 及其余仍活字段按声明逆序走合成析构第 2 阶段。若某字段正在析构，须以“已开始即不再进入”保证恰好一次。
- 条文：[`core/02 §3.4 第5条`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):176–180、[`core/04 §7.6`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):385–390。
- **结论：✅（以规范明示的恰好一次语义为前提）。** 不是重新调用整对象钩子。

### S05　拆除中二次故障

```jenny fragment
impl A {
    pub fn drop(own self) -> void {
        val x: i64 = 1 / 0
    }
}
```

- 初始故障 `INDEX_OUT_OF_BOUNDS` 或 `INTEGER_OVERFLOW` 已使单元进入“故障拆除”状态；随后局部按 LIFO 析构。
- 钩子中的除零是在**拆除过程中**再次发生故障，立即升级为致命 `FAULT_DURING_TEARDOWN`，不再尝试第二个隔离拆除，也不继续依赖可能半破坏的对象。
- 条文：[`core/04 §7.3`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):368–376、[`core/04 §7.6`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):385–390、[`next/02 §11.3`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):648–654、[`next/08 §4`](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md):171–176。
- **结论：✅；诊断名交叉见 IW6/D-5。** 安全结果是终止进程，无二重释放或继续访问半拆除域。

### S06　故障不能被 `catch` 吞掉

```jenny fragment
val x: i64 = may_overflow() catch e { 0 }
val y: i64 = may_return_error() catch e { 0 }
```

- `may_return_error()` 的普通错误值可由 `catch` 处理，出口按 S02 清理。
- `may_overflow()` 若产生 `INTEGER_OVERFLOW`，不是 `T ! E` 错误通道；`catch` 不拦截。开发配置第一现场终止；生产配置有隔离单元时展开整个单元。
- 条文：[`core/04 §7.1`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):353–356、[`core/04 §7.2–7.4`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):358–383。
- **结论：✅。** 不允许在同域看到“已恢复”的半修改状态。

---

## 2. `fiber.scope` 与故障展开

### S07　父帧故障经过活跃 `fiber.scope`

```jenny fragment
async fn parent(data: Vec<i64>) -> void ! AnyError {
    val owned: heap Buf = new heap Buf { }
    fiber.scope(fn[data](mut s: FiberScope) -> void ! AnyError {
        s.spawn_local(fn[data]() -> void ! AnyError { inspect(data) })
    }).await?
    fail_now()
}
```

- 在 `.await` 挂起点发生父单元故障时，展开遇到活跃 scope：先递归取消其全部子任务，`active_count` 降至 0；父帧在子帧终止前不得析构 `data`、`owned`。
- 子帧先完成自己的 `(a)–(b′)`；本域故障拆除不做 `mut` 写回。随后父帧局部按 LIFO 析构，最后才拆其他域内纤程和域。
- 帧在 scope 活跃期间固定，子闭包环境已移入子帧；不存在“等待时异步析构”，等待仍是已写出的 `.await`。
- 条文：[`next/02 §1.3`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):54–62、[`next/02 §1.4 (a′)–(c)`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):64–76、[`next/02 §4 规则4`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):253–264、[`next/02 §11.3 第1步`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):648–651。
- **结论：✅。** 先等子任务再释放父借用源，封死跨线程读已析构父帧的 UAF。

### S08　同域子纤程故障不能只杀子纤程

```jenny fragment
// 同一 SyncContext 内：fiber_a 持 gc A，fiber_b 可经域内路径看到 A
```

- `fiber_a` 发生可恢复故障时，隔离单元是整个 `SyncContext`，不是 `fiber_a`；`fiber_b` 也须按取消协议拆除。
- 若只展开 `fiber_a` 而让 `fiber_b` 继续，后者可看到故障时修改到一半的共享 `gc` / 句柄状态，违反隔离依据。
- 条文：[`next/02 §11.1`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):635–639、[`next/02 §11.2`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):641–646。
- **结论：✅。** 域边界与 `!Send` 规则共同给出充分隔离单元。

### S09　`spawn_parallel` 子单元故障回传父 scope

```jenny fragment
async fn parent() -> void ! AnyError {
    fiber.scope(fn(mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn() -> void ! AnyError { work() })?
    }).await?
}
```

- WorkStealing 子任务无堆域，是独立隔离单元；其故障只做故障纤程展开，然后等待端得 `TaskError.Faulted`。
- 父 scope 把它纳入“首个错误胜出”；父所在单元不因子单元故障而默认拆除。若父随后收到其他错误，按观察先后和次生错误诊断规则处理。
- 条文：[`next/02 §4 规则6`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):280–288、[`next/02 §11.2 第2项`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):641–645、[`next/02 §11.4`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):656–662。
- **结论：✅。** 与同域 S08 明确区分。

### S10　普通子任务错误与故障展开不同

```jenny fragment
s.spawn_parallel(fn() -> void ! AnyError {
    acct.lock(fn(mut a: Account) -> void ! AnyError {
        raise BizError.Rejected
    })?
})
```

- 闭包返回普通错误：锁实现照常解锁，但不标记中毒；scope 取消其他子任务并等待，最终返回原始 `BizError.Rejected`。
- 只有**故障展开路径**释放写锁/互斥锁才中毒；普通错误不是“对象可能半修改且单元被丢弃”的故障语义。
- 条文：[`next/02 §6.3`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):425–429、[`next/02 §4 规则6`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):280–284、[`next/02 §11.4 锁中毒`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):656–662。
- **结论：✅。** 普通业务失败不错误毒化共享值。

---

## 3. 持锁、守卫与完成通知

### S11　故障在写临界区内发生

```jenny fragment
acct.lock(fn(mut a: Account) -> void {
    a.balance = a.balance - 1
    val x: i64 = 1 / 0
})
```

- 赋值已发生、除零故障在后续破坏前检出；`acct` 的载荷可能不一致。
- 展开临界区时解锁，同时把 `acct` 置 `Poisoned`；其他域的后续获取返回 `SyncError.Poisoned`，只能经显式 `clear_poison()` 恢复。
- 本单元的强引用随后释放；其他域持有的 `shared` 强引用与原子计数仍有效，不能把锁所在块随本域直接释放。
- 条文：[`next/02 §11.1`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):635–639、[`next/02 §11.4 锁中毒`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):656–662、[`next/02 §6.4.1`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):437–442。
- **结论：✅；IW6/D-6 是 core/02 的陈旧“abort”措辞，不改变这里的专卷结论。**

### S12　守卫字段在展开第 2 阶段释放

```jenny fragment
struct Job {
    guard: OsMutexGuard<T>
    payload: heap Buf
}
```

- `Job` 的局部在故障展开中析构；即使没有用户钩子，第 2 阶段按字段声明逆序释放 `payload` 与 `guard`。
- `guard` 是因故障展开而释放：若它是写/互斥守卫，释放时中毒；读守卫不中毒。每个守卫只析构一次。
- 条文：[`core/02 §3.2`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):139–144、[`next/02 §11.4 锁中毒`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):660–661。
- **结论：✅。** 中毒覆盖闭包式与守卫式两类，不以是否存在用户 `drop` 为条件。

### S13　读锁与原子共享不中毒

```jenny fragment
// 故障纤程同时持 rw 的读守卫与一个 shared(atomic) i64 强引用
```

- 展开释放读守卫和原子共享引用；两者保护的操作不被视为故障方写修改，故不置毒。
- `strong_rc` 正常递减；归零仍析构载荷，弱计数仅决定块物理释放。
- 条文：[`next/02 §11.4`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):660–661、[`next/02 §6.5`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):444–457。
- **结论：✅。** 不错误阻塞其他域的后续读取。

### S14　`CompletionFuture` 与 `CompletionSender` 的拆除结果

```jenny fragment
// A：任务投递所得 future；B：completion_channel 所得 future；C：被 .await 的任务
```

- A 所属故障单元拆除：等待端 `TaskError.Faulted`。
- B 的生产端在故障单元内析构：`Pending → Abandoned`，等待端 `TaskError.CompletionAbandoned`，而不是 `Faulted`。
- C 被上下文关闭或取消：等待端 `TaskError.Cancelled`；取消时先 CAS 注销，失败说明完成已投递，则按正常完成恢复一次，不再强行制造取消结果。
- 条文：[`next/02 §3 契约4–5`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):189–195、[`next/02 §11.4`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):656–662、[`next/02 §2.3 上下文关闭`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):149–153。
- **结论：✅。** 三种来源的结果不混淆，等待端不会被已释放帧唤醒。

---

## 4. 域结束七步

### S15　`@tls static` 正常逆序析构

```jenny fragment
@tls static FIRST: Resource = make_first()
@tls static SECOND: Resource = make_second()
```

- 设本域实际初始化次序为 `FIRST → SECOND`（懒初始化按首次访问次序，而非名字排序）；第 1 步全部纤程已终止，其局部已析构。
- 第 2 步先 `SECOND` 后 `FIRST`；各自 `gc` 引用正常 `release`，无环者可立即进入 `destroy_queue` / `pending_free`。
- 第 3 步撤销它们在第 1 次初始化时建立的直接根/复合根；全局非 `@tls` `static` 不参与，仍永不析构。
- 条文：[`next/02 §5.2`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):342–353、[`next/03 §3.2 第4类`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):213–220、[`next/03 §12 第1–3步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):583–590。
- **结论：✅，仅限钩子不访问其他 `@tls` 的路径；交叉访问见 S16。**

### S16　反例：后析构的 `@tls` 读取已析构对象

```jenny fragment
@tls static FIRST: Holder = Holder { buf: new heap Buf { } }
@tls static SECOND: Holder = Holder { buf: new heap Buf { } }

impl Holder {
    pub fn drop(own self) -> void {
        inspect(FIRST.buf)
    }
}
```

- 初始化 `FIRST → SECOND`；第 2 步逆序先析构 `SECOND`。其合成析构释放 `SECOND.buf` 的堆壳，但 `SECOND` 的静态槽位没有条文规定被置为“已析构/不可访问”。
- 随后析构 `FIRST`；若 `SECOND` 的钩子或 `FIRST` 的钩子访问 `SECOND.buf`，域尚未到第 4 步，`DOMAIN_SEALED_ACCESS` 尚未生效。读取的是已释放堆壳，构成 UAF。将 `buf` 换成 `gc` 还会读到已 `DEAD` 对象。
- `E0213` 不救助：`Holder` 只含 `heap` 时可合法定义钩子；域结束第 4 步的总封闭来得太晚。
- 条文：[`next/03 §12 第2、4步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):587–591、[`next/03 §11 第5条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):575–579、[`core/04 §7.5`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):400–405。
- **结论：IW6/D-1 🔴。** 这是完整、合法类型下的 UAF 路径。需要逐项 `@tls` 死亡状态与访问规则（例如在每项析构前封闭该项并保证之后访问确定性失败），并复核初始化逆序与根撤销时序。

### S17　`FiberLocal` 的同类交叉访问无法判定

```jenny fragment
// fl_a / fl_b：两个 FiberLocal<Resource> 实例；现行卷未给创建与逐项销毁语法
```

- 第 2 步仅写“再处理 `FiberLocal` 与句柄表”，没有说各 `FiberLocal` 是否按初始化逆序、何时逐项失效、先 FiberLocal 还是句柄表。
- 若 `fl_a` 先析构而 `fl_b` 的钩子仍能访问 `fl_a`，则与 S16 同构；若 FiberLocal 在第 1 步已随各纤程处理，又与第 2 步“再处理”文字重叠。
- 条文：[`next/02 §7.2`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):479–487、[`next/03 §3.2 第6类`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):218–220、[`next/03 §12 第2步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):587–590。
- **结论：IW6/D-2 🟠。** 不是断言某个未定义 API 已可运行，而是指出现有域结束协议无法判定该合法存储类别的顺序与安全性。

### S18　无存活 guard 的句柄表销毁

```jenny fragment
val h1: handle A = new handle A { }
val h2: handle B = new handle B { }
```

- 第 2 步进入 `Destroying`，工作集为 `{h1.entry, h2.entry}`，按表项序号升序。
- 每项 `borrow=0`：先 `gen++`，再完整合成析构对象、释放对象、清表项。句柄副本随后的 `get/invalidate` 均 `Invalid`，不会读旧 `ptr`。
- 没有跳过项时最后释放句柄表，并摘除其复合根；含 `gc` 的载荷在析构时逐边 `release`。
- 条文：[`next/05 §2.2.1`](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md):142–156、[`next/03 §3.2 第5类`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):218–220、[`next/05 附录 A-14`](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md):385–406。
- **结论：✅。** `gen` 先于用户钩子推进，自 `invalidate` 也得 `Invalid`，无重入双释。

### S19　存活 guard 的表项保留与最终泄漏

```jenny fragment
// h.entry.borrow = 1；guard 经容器/宿主存活至域销毁
```

- 扫描到该项：`gen++`、移出工作集，但不析构、不释放对象，记录轻微 `HANDLE_DESTROY_WITH_LIVE_GUARD`。
- 工作集清空后，因存在跳过项，句柄表也不释放；guard 稍后析构经 `idx` 找到的仍是有效表内存。被跳过项不补做析构，资源保留到进程结束。
- 最终清扫第 5 步不得把该保留对象及其可达对象当白对象回收。
- 条文：[`next/05 §2.2.1 第2、6条`](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md):147–155、[`next/03 §12 第5步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):591–592。
- **结论：✅（内存安全），轻微级资源损失；保留闭包的计算缺口另记 IW6/D-3。** 不重新展开 RISK-1 成环专题。

### S20　句柄销毁钩子的三类重入

```jenny fragment
impl Payload {
    pub fn drop(own self) -> void {
        other.get()
        other.invalidate()
        val h: handle Payload = new handle Payload { }
    }
}
```

- `other.get()`：未处理且校验通过可返回 guard；若 guard 活到该项扫描时，计数非零则按 S19 保留；已处理则 `Invalid`。
- `other.invalidate()`：目标仍在工作集且计数为 0，按普通协议销毁并移出；已处理或已失效得 `Invalid`，不重复析构。
- `new handle`：表已 `Destroying`，触发致命 `HANDLE_POOL_DESTROYING`，工作集不得扩大。
- 条文：[`next/05 §2.2.1 第1、4、5条`](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md):146–153、[`next/05 §2.2`](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md):128–140。
- **结论：✅（对象协议闭环）；与“拆除中再故障”的名称优先级见 IW6/D-5。**

### S21　第 4 步封闭后的入口矩阵

```jenny fragment
other.get()
read_tls()
read_fiber_local()
```

- 第 3 步全部根登记已经撤销；第 4 步后 `handle.get/get_mut/invalidate` 返回 `HandleError.Invalid`，不接触保留对象。
- `@tls static` 与 `FiberLocal` 访问为致命 `DOMAIN_SEALED_ACCESS`；这是防止最终清扫中的无 `gc` 包装钩子经根重新取得白对象的必要封闭。
- 第 5 步中的弱引用若指向 W，已在拆边前统一失效，`upgrade()` 得 `null`。
- 条文：[`next/03 §12 第3–5步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):589–592、[`next/03 §11 第5条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):575–579、[`next/03 §6.4 第3步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):433–444。
- **结论：✅（第 4 步之后）。** S16 证明还必须处理第 2 步内部的逐项窗口。

### S22　保留句柄子图与最终清扫

```jenny fragment
// 保留 handle 对象 H --gc--> A --gc--> B；不可达对象 C --gc--> B
// H.borrow != 0，故 H/A 所在保留子图不能在第 5 步析构
```

- 第 5 步 W 应只含“未 `DEAD`、未析构、非保留闭包”的对象；A/B 必须经保留表项的 `type_id` + `trace_fn` 求闭包，C 可入 W。
- 拆 C→B 边时，§6.4 把出边分为“已标记存活”与“W 内”两类。若最终清扫没有先把保留闭包标记，条文无法判定 C→B 应 `release` 还是只清槽；两种做法影响 B 的最终 `rc`。
- 第 5 步结束后保留闭包仍不析构，W 对象置 `DEAD` 入 `pending_free`；第 6 步只归还 W 与此前尸体，不能归还 A/B。
- 条文：[`next/03 §12 第5–6步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):591–593、[`next/03 §6.4 第2–6步`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):435–444、[`next/03 §3.2 第5类`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):218–220。
- **结论：IW6/D-3 🟠。** 需写明“保留闭包如何枚举、是否等价于标记集合、其出边/入边如何计数”；否则实现者会引向不同的计数语义。附录 B 第 15 条与附录 D 的状态冲突另记 IW6/D-7。

### S23　arena 读者未零时域销毁

```jenny fragment
fn arena_case() -> void {
    var a: BumpArena = BumpArena.new(4096)
    val n: arena Node = new arena(mut a) Node { }
    val view: []i64 = n.items
    drop a
    consume(view)
}
```

- 词法可判的 `drop a` 与活视图冲突在源码中应报 `E0202`；作为运行期对抗模型，若冲突来自别名/交接：`drop a` 先 `gen++`，`borrow>0` 则表项记 `pending`，块保留。
- 延迟期新 `n.get()` 因代际不同得 `ArenaError.Invalid`；已有 `view` 仍读旧块。`view` 死亡时 `borrow--`，到 0 见 `pending` 后释放全部块并回收/退役表项。
- 读者计数若到 `u32::MAX` 后再加，为 `BORROW_COUNT_OVERFLOW`，不得回绕到 0。
- 条文：[`next/04 §2`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):195–213、[`next/04 §3.2`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):243–256、[`next/04 §4.2`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):355–372、[`next/08 §4`](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md):163–166。
- **结论：✅。** 逻辑失效与物理延迟分离，没有存活视图 UAF，也没有析构期用户代码。

### S24　域结束中的 arena 表

```jenny fragment
// 域内曾有 BumpArena；若干表项 borrow=0，若干曾 pending
```

- 第 1–2 步终止纤程与局部宿主后，词法借用随之结束；`BumpArena` 销毁只做 `gen++`、按计数释放/延迟，不运行对象钩子。
- arena 对象满足 `ArenaStorable`，无 `gc` 边、无复合根、无清理链，所以第 3–5 步 GC 根撤销与最终清扫不穿透 arena。
- 若仍有 `pending` 表项，须在最后读者释放时按 S23 释放；载体表元数据只在域不再访问后清理。
- 条文：[`next/04 §0.1 第39–41条`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):93–98、[`next/04 §8.1`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):596–608、[`next/03 §12`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):583–593。
- **结论：✅。** 无隐藏的 arena 析构重入；与 `WorkStealing` 的“不得跨挂起点”限制一致。

### S25　W8 移交：异步帧复合根搬移窗口

```jenny fragment
async fn f() -> void {
    val direct: gc A = new gc A { }
    val nested: Vec<gc A> = Vec.new()
    io.tick().await
}
```

- 搬移前，直接 `gc` 槽由地址稳定登记节点的 `base` 指向；`nested` 的内嵌复合根在旧地址。
- 三步：①旧地址 unlink 全部复合根；②纯 `memcpy`；③更新 `var_addr` 并在新地址 link。①–③无分配安全点，故其间不能发生后备追踪；直接槽只需改登记节点 `base`，计数不变。
- 同域串行恢复排除了窗口内另一个本域任务触发收集；含 `gc` 的帧 `!Send`，不能搬到另一域。取消/故障若到达，只能在窗口完成后的明确边界处理，再逐字段“析构→摘根”。
- 条文：[`next/03 §3.3 第1–5条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):224–232、[`next/03 附录 B 第8条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):615–629、[`next/02 §1.2–1.4`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):44–78。
- **结论：✅。** 规范已把“窗口无分配安全点”写成 L0 前提；具体 memcpy 实现与登记节点存储位置属实现，不是本包缺陷。

---

## 5. OOM、待归还队列与边界

### S26　分配压力先排空 `pending_free`，随后成功

```jenny fragment
val a: gc A = new gc A { }
drop a
val b: gc B = new gc B { }
```

- `drop a` 后 `rc(a)=0`，`a:DEAD` 且在 `pending_free`；其强边已经释放，队列是唯一所有者，地址尚未复用。
- `new gc B` 初次无法满足分配时，不得立即报 OOM；先排空队列并归还 `a`，再次尝试成功则没有故障。
- `b` 初始化后 `rc=1`，根登记按普通规则；`a` 的弱引用早已失效，即使地址复用也不能 `upgrade` 到 B。
- 条文：[`next/03 §4.2–4.3`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):277–309、[`next/03 §5.2–5.3`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):360–382。
- **结论：✅。** 物理归还时序与 OOM 判定顺序明确，未虚构归还延迟或分配性能。

### S27　排空后仍失败与致命 OOM

```jenny fragment
val huge: heap Buf = allocate_huge()
```

- 对 GC，先按 S26 排空；对原生堆、arena、帧栈按各自分配路径尝试。仍失败即 `OUT_OF_MEMORY`。
- 该故障当前登记为**致命**，生产 `contain` 也不拆单元恢复；不能把它当可处理错误或用 `catch` 继续。
- OOM 在拆除路径发生时进程终止，因此不存在要求该进程继续完成归还的语义；诊断优先级仍有 IW6/D-5。
- 条文：[`surface/03 §1.1`](../../../archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md):24–29、[`next/04 §3.4`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):264–268、[`next/07 §2 第4条`](../../../archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md):50–64、[`next/08 §4`](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md):167–175。
- **结论：✅（当前分级下安全）；致命为“暂定”而非性能/策略已永久拍板。**

### S28　构造中途故障：壳与部分字段无回滚规则

```jenny fragment
val p: heap Pair = new heap Pair {
    a: make_a(),
    b: make_b_that_faults(),
}
val g: gc Pair = new gc Pair {
    a: make_gc_a(),
    b: make_b_that_faults(),
}
```

- `make_a()` 成功后，`a` 临时值/已写字段拥有资源；若 `heap` 壳已分配，还存在尚未绑定到 `p` 的壳。`make_b` 故障时 `p/g` 均未成为 `Alive` 绑定，普通“对作用域内 Alive 变量 LIFO”没有覆盖对象。
- `new heap` 没规定分配壳与求值各字段的完整次序、部分对象如何按已初始化前缀析构；`new gc` 还涉及初始 `rc`、安全点临时根、构造失败后的 `DEAD/pending_free` 状态。
- `next/03 §3.1 第6条`只要求构造中已求值字段跨安全点必须登记为根，并没有给故障回滚协议。
- 条文：[`surface/03 §1.1`](../../../archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md):24–29、[`core/02 §2.2.1`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):61–69、[`next/03 §3.1 第6条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):192–195、[`next/03 §4.1`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):259–275。
- **结论：IW6/D-4 🟠。** 必须定义构造事务（求值次序、壳分配点、已初始化字段集合、根摘除、失败释放）后才能证明不泄漏、不双释、不追残根。

### S29　`new stack` 长度故障与 OOM 分流

```jenny fragment
fn scratch(n: i64) -> i64 {
    val before: heap Buf = new heap Buf { }
    val s: []u8 = new stack [n]u8 { fill: 0 }
    return s.len()
}
```

- 求值次序为 `n` 一次、填充值一次，再检查 `n>=0` 与单次上限；`n<0` 或超上限为可恢复 `STACK_ALLOC_BAD_LENGTH`，不是 OOM。
- 故障展开时 `s` 尚未形成，`before` 按 LIFO 析构；函数入口标记对应的 `restore` 仍须在所有出口执行，不能因长度检查失败漏回拨此前的帧栈水位。
- 真正提交页失败为致命 `OUT_OF_MEMORY`，不走隔离恢复。
- 条文：[`next/07 §2 第4–5条`](../../../archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md):50–64、[`next/07 §3.1`](../../../archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md):73–80、[`next/08 §4`](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md):171–175。
- **结论：✅。** 两类失败不共用已退役 `STACK_ALLOC_FAILED`。

### S30　深递归导致调用栈溢出

```jenny fragment
fn recurse(n: i64) -> i64 {
    return recurse(n + 1)
}
```

- 深递归不是 `new stack` 的 `local_arena` 分配；后者不能替代硬件调用栈的递归深度保证。
- 触发 `STACK_OVERFLOW`，当前为致命故障；开发/生产均终止，不能承诺展开可恢复。
- 条文：[`core/04 §7.5`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):400–402、[`next/08 §4`](../../../archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md):171–173、[`next/07 §1`](../../../archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md):29–37。
- **结论：✅。** “恢复依赖平台信号处理、暂定”应保留为实现边界，不能宣称已验证恢复。

### S31　析构递归中的栈溢出

```jenny fragment
impl Node {
    pub fn drop(own self) -> void {
        self.overwrite_indirectly()
    }
}
```

- 若间接整体覆写 `self` 无条件递归触发钩子，最终 `STACK_OVERFLOW`；规范明确把无条件覆写递归列为此类。
- 若此前已在故障拆除中，则适用 IW6/D-5 的名称冲突：专用 `STACK_OVERFLOW` 与 `FAULT_DURING_TEARDOWN` 都是致命，但报告哪一个是第一诊断未写。
- 条文：[`core/02 §3.4 第5条`](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md):176–181、[`core/04 §7.6`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):385–390、[`next/02 §11.3 第4步`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):653–654。
- **结论：安全终止为 ✅；IW6/D-5 🟠。** 不据此推导可继续展开或恢复。

### S32　长链释放的迭代通道与剩余原生递归边界

```jenny fragment
// A：长 parent ErrorNode 链；B：长 gc 无环链；C：用户自定义 heap 链析构
```

- A 的 `drop_payload_fn` 规范要求沿 parent 指针**迭代**逐层释放，防深链爆栈。
- B 的连带 `rc` 归零进入显式 `destroy_queue`，外层循环处理，不递归进入下一对象的 `release`。
- C 若用户钩子/类型布局形成递归调用，没有通用“全部原生链都迭代”的承诺，仍可能按 S30/S31 得致命栈溢出。
- 条文：[`core/04 §2.4 第2条`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):94–96、[`next/03 §4.2`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):277–298、[`core/04 §7.5`](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md):400–402。
- **结论：✅。** 两条已规定的迭代通道有效；不把它们的保证外推到全部用户析构图。

### S33　饱和计数在域结束时的分野

```jenny fragment
// a: gc A（rc 饱和）；s: String（rc 饱和）；w: shared B（strong_rc 饱和）
```

- `a` 饱和后普通 `release` 不减；域结束撤销根后，最终清扫不依赖 `rc`，不可达的 `a` 仍入 W、拆边并析构，不必然泄漏。
- `s/w` 进入饱和区后不再释放，记录轻微 `REFCOUNT_SATURATED`；域结束不会把原生 RC 饱和自动改成可回收 GC 对象。
- 未饱和对象仍走正常归零析构；不能把“饱和”当成跳过最终清扫的理由。
- 条文：[`core/01 §3.2`](../../../archive/v0.2-working-specs/specs/core/01_types.md):107–124、[`next/02 §6.4.1`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):437–442、[`next/03 §2.2 第5条`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):98–110、[`next/03 §6.4`](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md):433–446。
- **结论：✅。** 轻微泄漏与 GC 后备回收是三类计数规则的有意差异。

### S34　销毁期 `gen` 上限

```jenny fragment
// handle.entry.gen = u32::MAX；arena.entry.gen 已到上限
```

- Handle 销毁/失效仍 `gen++`；正常复用的 2³² 回绕只可能产生同类型逻辑串台，属于已接受边界。域结束后入口封闭，不再有新对象复用该域表项。
- Arena 不使用回绕兜底：到上限的表项直接退役，永不复用；因为胖指针自带 `obj`，一旦代际重复就可能直接命中无关/已释放内存。
- 两者不能共享“都允许回绕”的实现假设。
- 条文：[`next/05 §2.2`](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md):128–140、[`next/04 §2 第1步`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):203–207、[`next/04 §3.2`](../../../archive/v0.2-working-specs/specs/next/04_arena.md):243–256。
- **结论：✅。** 边界处置与各自指针表示相匹配。

---

## 6. 矩阵逐格核对

### M1　出口路径 × 清理语义（10 格）

| 出口 | 局部/字段次序 | guard / 根 / 写回 | 结论与条文 |
| :--- | :--- | :--- | :--- |
| 正常 `return` | 物化结果后 LIFO | guard 解锁；逐变量先析构后摘根；`mut` 局部析构后写回 | ✅ core/02 §3.2；next/02 §1.3 |
| `?` | 内外层逐层 LIFO | 错误值独立保活 | ✅ core/04 §4 |
| `raise` | 当前帧 LIFO 后传播 | `ErrorTrace` 按事件追加；不参与故障分级 | ✅ core/04 §2.5、§4 |
| `break` / `continue` | 退出相应词法块；消费容器残骸处理剩余元素 | 不重复析构已 Moved 元素 | ✅ core/02 §4.5 |
| 显式 `drop x` | 当场执行出口动作，`σ=Moved` | 后续出口跳过；guard 提前解锁 | ✅ core/02 §3.4 |
| 分支 φ-Join | 未消费支补齐出口动作 | 汇合统一 Moved，无双释 | ✅ core/02 §3.1 第6条 |
| 协作取消 | 等子帧终止后 LIFO | 注销 waiter；局部析构后 `mut` 写回，再置 `-2`、摘根 | ✅ next/02 §1.4 |
| 故障展开 | 先故障纤程 LIFO，再其他纤程，再域 | guard 解锁；故障单元不做 `mut` 写回 | ✅ next/02 §11.3 |
| 普通错误持写锁 | 临界区错误出口解锁 | 不中毒 | ✅ next/02 §6.3、§11.4 |
| 拆除中再故障 | 不保证继续剩余清理 | 致命终止 | ✅ next/02 §11.3 第4步；名称见 IW6/D-5 |

### M2　锁/共享类型 × 故障展开与普通错误（12 格）

| 类型 | 故障展开 | 普通错误出口 |
| :--- | :--- | :--- |
| `shared(mutex)` | 释放并 `Poisoned` | 解锁，不中毒 |
| `shared(rwlock)` 写 | 释放并 `Poisoned` | 解锁，不中毒 |
| `shared(rwlock)` 读 | 释放，不中毒 | 解锁，不中毒 |
| `AsyncMutex` 写 | 释放并 `Poisoned` | 解锁，不中毒 |
| `OsMutex` / `OsRwLock` / `SpinLock` 写或互斥 | 释放并 `Poisoned` | 解锁，不中毒 |
| `shared(readonly)` / `shared(atomic)` / `Atomic<F>` | 只按计数/守卫释放，不中毒 | 同左，不中毒 |

逐格依据为 [`next/02 §11.4 锁中毒`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):660–661；普通错误解锁依据 [`next/02 §6.3`](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md):425–429。**12/12 语义可判定，无缺陷。**

### M3　域结束七步（7 格）

| 步 | 应有状态与核对结果 | 结论 |
| :-: | :--- | :--- |
| 1 终止纤程 | LIFO；故障先展开再取消其余；scope 先等子任务 | ✅ |
| 2 析构 `@tls`、处理 FiberLocal / 句柄表 / arena 表 | `@tls` 初始化逆序；句柄工作集升序；arena 不跑钩子 | **D-1 / D-2** |
| 3 撤销全部根登记 | 此后不得再依赖根证明白对象不可达 | ✅，但依赖第4步封闭 |
| 4 封闭入口 | handle 返回 Invalid；TLS 访问致命；new handle 仍 Destroying | ✅；IW6/D-5 名称交叉 |
| 5 最终清扫 | W 排除保留闭包；弱项先失效，拆边后原生 teardown | **D-3** |
| 6 排空待归还队列 | 只归还 DEAD 尸体，不跑钩子、不再释放强边 | ✅ |
| 7 清元数据 | 清工作栈/弱表/页元数据，此后禁止访问域 | ✅；保留表与对象按轻微泄漏保留 |

### M4　分配失败与初始化（6 格）

| 场景 | 结果 | 核对 |
| :--- | :--- | :--- |
| GC 初次分配失败但 `pending_free` 可回收 | 先排空再重试 | ✅ S26 |
| GC 排空后仍失败 | 致命 `OUT_OF_MEMORY` | ✅ S27 |
| 原生 `heap` 分配失败 | 致命 `OUT_OF_MEMORY` | ✅ S27 |
| arena 追加块失败 | 致命 `OUT_OF_MEMORY` | ✅ S27 |
| 帧栈长度非法 / 页提交失败 | 分别为可恢复 `STACK_ALLOC_BAD_LENGTH` / 致命 OOM | ✅ S29 |
| 壳或字段已初始化后另一初始化式故障 | 回滚、根与尸体状态未定义 | **D-4** |

### M5　销毁期句柄操作（6 格）

| 操作与目标状态 | 结果 | 依据 |
| :--- | :--- | :--- |
| `get` 未处理表项，校验通过 | 可产生 guard；扫描时按实时计数决定销毁/保留 | next/05 §2.2.1 第2、5条 |
| `get` 已处理表项 | `Invalid` | 同上 |
| `invalidate` 未处理且 `borrow=0` | 普通销毁并移出工作集 | next/05 §2.2.1 第4条 |
| `invalidate` 未处理但 `borrow!=0` | `Borrowed`，不改状态 | next/05 §2.2、§2.3 |
| `invalidate` 已处理/失效 | `Invalid`，不重复析构 | 同上 |
| `new handle`（表已 Destroying） | 致命 `HANDLE_POOL_DESTROYING`，工作集不增 | next/05 §2.2.1 第1条；IW6/D-5 |

---

## 7. 复核与准出意见

- **场景数复核**：S01–S34 编号连续，共 **34** 个编号；其中 S15/S16 是同一机制的正反例，S26–S28 覆盖 OOM 三分支。页首原记“32 个场景”是计数草稿，应以本复核为准：**实际 34 个场景**。为避免页首与正文结论不一致，本报告最终统计按 **34 个场景**计。
- **矩阵数复核**：M1=10、M2=12、M3=7、M4=6、M5=6，共 **5 张 / 41 格**；每格均有 ✅ 或缺陷去向，没有 🔬。
- **缺陷编号复核**：`IW6/D-1` 至 `IW6/D-7` 连续；统计 **1 🔴 / 4 🟠 / 2 🟡**。D-1 是已证实 UAF；D-2–D-5 为规则空白/卷间冲突；D-6–D-7 为文书与状态一致性，不混作实现问题。
- **实现待定与实测项**：帧登记节点位置、具体分配器、归还批次、栈信号恢复、饱和区阈值、性能数字均只按“实现候选/待实测”处理，未作为语义缺陷，也未给测试数字。
- **条文复核**：关键引用落在 core/02 §3.2–3.4、core/04 §7、next/02 §1.3–1.4/§4/§6/§11、next/03 §3–4/§6/§11–12、next/04 §2–4、next/05 §2–4、next/07 §2–3、next/08 §4。
- **准出意见**：W6 不能准出。先裁定并修复 D-1 的逐项 `@tls` 死亡/封闭协议，再复推 S15–S17、S20–S22；D-2–D-5 需同批补齐跨卷规则，D-6–D-7 可作文书修复。修复后至少重跑：两个 `@tls` 交叉析构、FiberLocal × 句柄钩子、保留子图 × 白对象出边、部分构造 × 故障、四种销毁期专用故障名。
