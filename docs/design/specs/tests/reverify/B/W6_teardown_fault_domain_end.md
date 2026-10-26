# B 线独立复验 · W6：拆除、故障与域结束（core/02、04 × next/02、03、04、05）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**32 个场景**（计划下限 30）
> **缺陷统计**：**0 🔴 / 0 🟠 / 0 🟡**（跨包关联缺陷 `B-W4/D-1` 🟠 已在 W4 计入，本卷 S06 标注关联）
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

本包独立新增缺陷 0 条；S06 关联 W4 已登记的 `B-W4/D-1`（🟠）。

---

## 1. 作用域退出、故障展开与 `fiber.scope` / 锁中毒（S01–S13）

### S01　正常作用域出口：先结束视图 `Live`、再按 LIFO 析构局部并逐变量摘除 GC 根
```jenny fragment
fn exit_order() -> char {
    val g = new gc Node { id: 1 }
    val s: String = String.from_str("abc")
    val v: str = s.as_str()
    return v[0]
}
```
* **逐语句状态**：物化返回值 `'a'` 后，先结束 `v` 的 `Live`，再按声明逆序析构 `s`（`rc--`），最后析构 `g`（`rc: 1 -> 0` 立即析构并紧接着将影子槽置 NULL，两步间无分配安全点）。
* **适用条文**：`core/02 §3.2`、`core/03 §3.2`、`next/03 §3.1` 第 7 条。
* **结论**：✅。

### S02　正常作用域出口某个局部钩子发生可恢复故障：第 2 阶段字段补析构 + 单元转入拆除
```jenny fragment
impl PairRes {
    pub fn drop(own self) -> void {
        drop self.first
        val _ = 1 / 0
    }
}
```
* **逐语句状态**：`self.first` 已析构；钩子内除零触发 `DIVIDE_BY_ZERO`，钩子帧展开，合成析构第 2 阶段跳过 `self.first`、仅析构仍为 `Alive` 的 `self.second`（恰好一次）；随后所属隔离单元进入故障拆除，外层帧其余局部按 LIFO 继续析构。
* **适用条文**：`core/02 §3.2 / §3.4`、`core/04 §7.6`、`next/02 §11.3`。
* **结论**：✅。

### S03　拆除过程中再次发生故障：可恢复故障升格 `FAULT_DURING_TEARDOWN` vs 致命故障照报原名 vs 轻微故障不升格
```jenny fragment
// 隔离单元正在拆除中：
// 情形 A：某局部钩子触发 INDEX_OUT_OF_BOUNDS
// 情形 B：某局部钩子递归致 STACK_OVERFLOW 或访问已封闭 @tls 触发 DOMAIN_SEALED_ACCESS
// 情形 C：某局部操作触发 REFCOUNT_SATURATED
```
* **逐语句状态**：
  1. 情形 A：原属可恢复级的 `INDEX_OUT_OF_BOUNDS` 升格为致命级 `FAULT_DURING_TEARDOWN` 终止进程，诊断记录原故障名 `INDEX_OUT_OF_BOUNDS`；
  2. 情形 B：自身已是致命级的 `STACK_OVERFLOW` / `DOMAIN_SEALED_ACCESS` / `HANDLE_POOL_DESTROYING` / `OUT_OF_MEMORY` 仍报自身名字终止进程；
  3. 情形 C：轻微级的 `REFCOUNT_SATURATED` / `HANDLE_DESTROY_WITH_LIVE_GUARD` 只记录诊断事件，继续执行拆除，不升格。
* **适用条文**：`core/04 §7.6`、`next/02 §11.3` 第 4 步、`next/08 §4`。
* **结论**：✅（C-45 已闭合）。

### S04　`jn_gc_release` 立即析构队列中某个不含 `gc` 的字段钩子发生可恢复故障
```jenny fragment
// 父 gc 对象归零触发子对象连带归零入 destroy_queue；当前对象 cur 的非 gc 字段 Wrapper.drop 触发可恢复故障
```
* **逐语句状态**：
  1. 不直接跳出 `jn_gc_release` 循环：先完成 `cur` 剩余字段的合成析构第 2 阶段，将 `cur` 推入 `pending_free`；
  2. 将当前隔离单元标记为转入**故障拆除态**；
  3. 在故障拆除态下继续循环排空 `destroy_queue` 中已入队的其余归零对象（期间若再发生可恢复故障即 `FAULT_DURING_TEARDOWN`）；
  4. 队列排空后复位 `tls_gc_domain->destroying = 0`（及 `in_finalizer`），再向上展开调用栈帧。
* **适用条文**：`next/03 §4.2`（钩子故障四步协议）。
* **结论**：✅（R-8 ① 已闭合）。

### S05　父纤程在 `fiber.scope(...).await` 处被取消或因同域其他纤程故障而展开
```jenny fragment
async fn parent(v: Vec<i64>) -> void ! AnyError {
    fiber.scope(fn[v](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[v]() -> void ! AnyError { inspect(v) })?
    }).await?
}
```
* **逐语句状态**：无论普通取消还是故障拆除第 1 步，经过活跃 `fiber.scope` 时必须先取消全部子任务并等待 `active_count == 0`（子任务全部终止），然后才析构父帧局部 `v`，杜绝其他线程上的 `spawn_parallel` 子任务读到已释放父帧内存。
* **适用条文**：`next/02 §1.4 (a′)`、`next/02 §11.3` 第 1 步。
* **结论**：✅。

### S06　故障纤程展开时释放 `guard` 与其他动态借用计数（关联 `B-W4/D-1`）
```jenny fragment
// WorkStealing 任务或 SyncContext 纤程在持有 borrow guard 与 arena 派生视图期间故障
```
* **逐语句状态**：`borrow` guard 按 `NeedsDrop` 随栈展开自动析构解锁；非 `NeedsDrop` 的 `arena` 读者计数与 `gc` 访问登记需同步释放（关联 `B-W4/D-1` 🟠）。
* **适用条文**：`next/02 §11.3` 第 1 步。
* **结论**：关联 **🟠 `B-W4/D-1`**。

### S07　`shared(mutex)` / `shared(rwlock)` 写临界区内发生故障：解锁并置 `Poisoned`
```jenny fragment
acct.lock(fn(mut a: Account) -> void {
    a.balance -= 100
    val _ = 1 / 0
})?
```
* **逐语句状态**：故障展开释放互斥锁并将 `acct` 标记为 `Poisoned`；其他域后续调用 `acct.lock(...)` 返回 `Err(SyncError.Poisoned)`，须显式 `clear_poison()` 方可恢复。
* **适用条文**：`next/02 §11.4`。
* **结论**：✅。

### S08　`shared(rwlock)` 读临界区内发生故障：正常解锁、不置毒
```jenny fragment
rw_cfg.read(fn(c: Config) -> i64 {
    return 100 / c.divisor
})?
```
* **逐语句状态**：只读借用未修改共享数据，故障展开释放读锁时不置 `Poisoned`。
* **适用条文**：`next/02 §11.4`。
* **结论**：✅。

### S09　`shared(mutex)` 写临界区内通过 `raise` / `?` 返回普通业务错误：正常解锁、不置毒
```jenny fragment
acct.lock(fn(mut a: Account) -> void ! BizError {
    if a.balance < 100 { raise BizError.Insufficient }
    a.balance -= 100
})?
```
* **逐语句状态**：`raise` 走 `T ! E` 普通错误通道，不属于故障展开，解锁后不标记 `Poisoned`。
* **适用条文**：`next/02 §6.3 / §11.4`。
* **结论**：✅。

### S10　故障单元持有的 `CompletionSender` 与 `Channel` 发送端随拆除析构
```jenny fragment
// 单元 A 持有 CompletionSender tx 与 Channel Sender ch_tx，单元 A 因故障被拆除
```
* **逐语句状态**：`tx` 析构将完成槽置为 `Abandoned`，域外等待端得 `TaskError.CompletionAbandoned`；`ch_tx` 析构关闭通道发送端；等待单元 A 自身任务结果的 `CompletionFuture` 得 `TaskError.Faulted`。
* **适用条文**：`next/02 §11.4`。
* **结论**：✅。

### S11　`WorkStealing` 子任务故障：仅拆除该子任务，父 `fiber.scope` 按首个错误胜出接收 `TaskError.Faulted`
```jenny fragment
// spawn_parallel 子任务发生除零故障
```
* **逐语句状态**：`WorkStealing` 任务无堆域，单个任务即独立隔离单元；仅展开该任务帧并释放该任务在 worker 上的 arena / 借用侧表项，向父 `fiber.scope` 返回 `TaskError.Faulted`，不连带拆除父 `SyncContext` 堆域。
* **适用条文**：`next/02 §11.2` 第 2 项、`next/02 §11.3` 第 5 步、`next/02 §11.4`。
* **结论**：✅。

### S12　同域 `SyncContext` 内任一子纤程故障：拆除整个 `SyncContext`
```jenny fragment
// fiber.spawn_local 启动的同域子纤程发生越界故障
```
* **逐语句状态**：同域纤程共享 `!Send` 的 `gc` / 句柄状态，隔离单元为整个 `SyncContext`；先展开故障纤程（第 1 步），再按取消协议拆除同域其余纤程且不做 `mut` 写回（第 2 步），最后执行域结束协议（第 3 步）。
* **适用条文**：`next/02 §11.2` 第 1、3 项、`next/02 §11.3` 第 1–3 步。
* **结论**：✅。

### S13　根域或 MVP 程序发生可恢复级故障：无外层监督单元，按致命处置
```jenny fragment
// main 所在根域发生 INTEGER_OVERFLOW
```
* **逐语句状态**：根域无外层隔离单元，即使在 `panic = contain` 配置下也输出完整诊断后终止进程。
* **适用条文**：`core/04 §7.3–§7.4`、`next/02 §11.2` 第 4 项。
* **结论**：✅。

---

## 2. 域结束七步协议（`next/03 §12` 重写后全流程，S14–S28）

### S14　第 1 步：纤程终止后按初始化逆序析构 `FiberLocal` 并逐项封闭
```jenny fragment
// 同一纤程内 FiberLocal FL_1 先初始化、FL_2 后初始化；FL_1 的析构钩子试图访问已析构的 FL_2
```
* **逐语句状态**：
  1. 纤程帧局部按 LIFO 析构完毕后，按初始化逆序先处理 `FL_2`；
  2. 析构 `FL_2` 之前先将其标记为“已析构”；
  3. 随后析构 `FL_1`，其钩子访问 `FL_2` 立即触发致命级 `DOMAIN_SEALED_ACCESS`，绝不读已释放内存、也不重新初始化。
* **适用条文**：`next/03 §12` 第 1 步。
* **结论**：✅（C-25 已闭合）。

### S15　第 2.1 步：先处理句柄表 `Destroying`，此时 `@tls static` 仍完整可读
```jenny fragment
// 域结束第 2.1 步：句柄表中的 Session 对象析构，其 drop 钩子读取 @tls static LOG_SINK 写日志
```
* **逐语句状态**：
  1. 因 `next/05 §5.3` 已禁止 `@tls static` 持有 `borrow` guard，在第 2.1 步进入句柄表 `Destroying` 时，所有表项的 `borrow` 计数必为 `0`；
  2. 各句柄载荷按序号升序完整合成析构，期间 `@tls static LOG_SINK` 尚未析构且未封闭，载荷钩子正常访问 `LOG_SINK`。
* **适用条文**：`next/03 §12` 第 2.1 步、`next/05 §2.2.1 / §5.3`。
* **结论**：✅（附录 A R-9 ② 已闭合）。

### S16　第 2.2 步：封闭前后备追踪回收成环 `gc` 垃圾，钩子正常访问 `@tls static`
```jenny fragment
// 纤程或句柄表释放后留下一组不可达的 gc 环，环内对象含有带 drop 钩子的非 gc 字段 FileLogger（访问 @tls static）
```
* **逐语句状态**：
  1. 第 2.2 步在第 2.1 步（句柄表销毁）之后、第 2.3 步（`@tls` 析构）之前运行一次普通后备追踪；
  2. 此时 `@tls static` 仍作为有效根且未封闭；所有在纤程结束或句柄表销毁后已不可达的 `gc` 环在此步被标记为白集合 `W` 并清扫；
  3. `FileLogger.drop` 钩子在第 2.2 步清扫中运行，正常访问 `@tls static`，不会误触发 `DOMAIN_SEALED_ACCESS`。
* **适用条文**：`next/03 §12` 第 2.2 步。
* **结论**：✅（C-23 已闭合）。

### S17　第 2.3 步：`@tls static` 按初始化逆序析构并逐项封闭（阻断后析构项读先析构项）
```jenny fragment
@tls static FIRST: BoxHolder = BoxHolder { buf: new heap Buf { } }
@tls static SECOND: BoxHolder = BoxHolder { buf: new heap Buf { } }
// 初始化顺序 FIRST -> SECOND；FIRST.drop 试图访问 SECOND.buf
```
* **逐语句状态**：
  1. 第 2.3 步按初始化逆序先处理 `SECOND`：在运行 `SECOND` 的析构之前先把 `SECOND` 标记为“已析构”；
  2. 随后运行 `FIRST.drop`，其中访问 `SECOND.buf` 命中“已析构”标记，立即触发致命级 `DOMAIN_SEALED_ACCESS` 终止进程，不读已释放堆壳。
* **适用条文**：`next/03 §12` 第 2.3 步。
* **结论**：✅（C-14 已闭合）。

### S18　第 2.3 步：`@tls` 析构钩子首次访问从未初始化过的 `@tls static THIRD`
```jenny fragment
// 在第 2 步开始后，某个析构钩子首次访问本域从未初始化过的 @tls static THIRD
```
* **逐语句状态**：第 2 步开始之后，对从未初始化过的 `@tls static` 的首次懒初始化尝试一律报致命级 `DOMAIN_SEALED_ACCESS`，防止产生漏出逆序析构清单的新实例。
* **适用条文**：`next/03 §12` 第 2.3 步。
* **结论**：✅（附录 B.3.2 已闭合）。

### S19　第 2.3 步：`@tls` 析构钩子调用 `h.get()` 或 `h.invalidate()` 访问已在第 2.1 步销毁的句柄表
```jenny fragment
// @tls static 持有 handle Session，在第 2.3 步析构钩子中调用 self.h.invalidate()
```
* **逐语句状态**：句柄表已在第 2.1 步完成销毁（所有表项 `gen` 已递增且清空），`self.h.invalidate()` / `get()` 经正常错误通道返回 `Err(HandleError.Invalid)`，可由 `catch` 处理，不触发致命故障。
* **适用条文**：`next/03 §12` 第 2.1、2.3 步、`next/05 §2.2`。
* **结论**：✅。

### S20　正常域结束过程中某个析构钩子发生可恢复级故障：转为同一域的故障拆除
```jenny fragment
// 非根 StrandSerial 域正常结束到第 2.3 步时，某个 @tls 钩子发生 INTEGER_OVERFLOW
```
* **逐语句状态**：
  1. 从故障点起，本次正常域结束转为同一域的**故障拆除**（已完成步骤不重做，当前对象剩余字段按 `core/04 §7.6` 完成第 2 阶段析构）；
  2. 后续步骤（剩余 `@tls`、第 3–7 步）按拆除规则继续执行（期间若再发生可恢复故障即升格为 `FAULT_DURING_TEARDOWN`）；
  3. 域销毁完毕后按 `next/02 §11.4` 向外层监督者报告原故障 `INTEGER_OVERFLOW`。
* **适用条文**：`next/03 §12` 序言、`core/04 §7.3`、`next/02 §11.3` 第 6 步。
* **结论**：✅（C-44 已闭合）。

### S21　第 3–5 步：只挂在 `@tls static` 上、第 2.3 步后才不可达的 `gc` 环在最终清扫中回收
```jenny fragment
// @tls static 持有 gc 环，第 2.3 步析构 @tls 后该环不可达，进入第 5 步最终清扫
```
* **逐语句状态**：
  1. 第 3 步撤销根登记；第 4 步封闭域入口；
  2. 第 5 步将该环列入 `W`，失效弱项、拆边、运行原生 teardown；
  3. 若环内不含 `gc` 的字段钩子此时不访问 `@tls`（如仅关闭原生文件描述符），正常完成；若访问 `@tls`，按第 4 步已接受边界报 `DOMAIN_SEALED_ACCESS` 致命。
* **适用条文**：`next/03 §12` 第 3–5 步。
* **结论**：✅。

### S22　第 3、5 步防御分支：假设存在被保留句柄表项闭包 `R`，不可达白对象 `W` 指向 `R`
```jenny fragment
// 防御分支下句柄表有跳过项，第 3 步保留其复合根；不可达环 C 持有指向保留闭包中对象 B 的强引用
```
* **逐语句状态**：
  1. 第 5 步先从第 3 步保留的句柄表复合根出发执行标记，将保留闭包 `{A, B}` 标记为 `MARKED`；
  2. 冻结 `W = 未标记 ∧ 未 DEAD`（即 `{C}`）；
  3. 拆 `C -> B` 的边时，因 `B` 已标记为存活对象（且若未饱和），对 `B` 执行真实 `rc--` 恰好一次并清槽。
* **适用条文**：`next/03 §12` 第 3、5 步。
* **结论**：✅（C-26 已闭合）。

### S23　第 6–7 步：排空 `pending_free` 待归还队列，最后释放 arena 表与堆域元数据
```jenny fragment
// 第 5 步最终清扫运行了 W 中对象持有的 BumpArena_drop，随后进入第 6、7 步
```
* **逐语句状态**：第 5 步中 `BumpArena_drop` 访问的 arena 表仍然有效；第 6 步排空全部尸体；第 7 步统一释放弱表、页元数据与 arena 表（若有防御保留对象持有 `BumpArena`，则 arena 表随句柄表一同保留至进程结束）。
* **适用条文**：`next/03 §12` 第 6–7 步。
* **结论**：✅（C-24 已闭合）。

### S24　全局 `static`（常量与 `shared(mode) T`）在域结束与进程结束时永不析构
```jenny fragment
static GLOBAL_CACHE: shared(mutex) Cache = new shared(mutex) Cache { ... }
```
* **逐语句状态**：`GLOBAL_CACHE` 经 `OsOnce` 懒初始化，不隶属任何单个堆域，在域结束与进程终止时均不调用 `drop`。
* **适用条文**：`next/02 §2.1`、`next/03 §12` 第 2 步。
* **结论**：✅。

### S25　域结束时存在延迟释放（`pending`）的 arena 块
```jenny fragment
// 某纤程内曾使 arena 进入 pending，随后域结束
```
* **逐语句状态**：arena 的所有派生借用均为帧内局部视图或借用绑定；第 1 步全部纤程终止时，帧内借用已释放完毕（结合 `B-W4/D-1` 补齐取消路径），在第 2 步前所有 `pending` 块均已归还。
* **适用条文**：`next/03 §12` 第 1 步、`next/04 §2`。
* **结论**：✅。

### S26　`next/03` 附录 B 第 15 条与附录 D 状态一致性
```jenny fragment
// 核查 next/03 附录 B 第 15 条与附录 D 关于终结期同轮白对象可见性的裁定状态
```
* **逐语句状态**：两处均已统一为“已裁定（GC-15 钩子禁令 + 域结束封闭入口）”，无状态矛盾。
* **适用条文**：`next/03 §11`、附录 B 第 15 条、附录 D。
* **结论**：✅（C-55 已闭合）。

### S27　`next/03` 附录 B 第 8 条：异步帧队列槽位间搬移三步协议窗口无分配安全点
```jenny fragment
// 挂起中的异步帧在调度队列扩容时按值搬移：摘除复合根 -> memcpy -> 重注册复合根与影子槽基址
```
* **逐语句状态**：三步均为运行时内部纯内存指针操作，不调用分配器、不运行用户代码，窗口内绝无 GC 分配安全点。
* **适用条文**：`next/03 §3.3`、附录 B 第 8 条。
* **结论**：✅。

### S28　长原生 `heap` 链表析构的栈深度边界 vs 错误 `parent` 链与 `gc` 析构队列迭代保证
```jenny fragment
struct HeapChain { next: heap? HeapChain }
```
* **逐语句状态**：`core/02 §3.2` 明文登记用户自定义长 `heap` 链递归析构可能触发致命级 `STACK_OVERFLOW` 为已接受边界（引导改用 `Vec` / `SlotBuf` / arena），而内建错误 `parent` 链（`core/04 §2.4`）与 `gc` 析构队列（`next/03 §4.2`）强制迭代析构。
* **适用条文**：`core/02 §3.2`、`core/04 §2.4`、`next/03 §4.2`。
* **结论**：✅（C-57 已闭合）。

---

## 3. OOM、分配安全点与极端边界（S29–S32）

### S29　`new heap` / `new arena` / `new stack` 内存耗尽触发致命 `OUT_OF_MEMORY`
```jenny fragment
// 物理内存耗尽时执行分配
```
* **逐语句状态**：统一触发致命级故障 `OUT_OF_MEMORY` 终止进程；按构造事务规则，已求值的初始化式临时尚未移入壳，无半初始化状态暴露给任何用户代码。
* **适用条文**：`core/04 §7.5`、`core/02 §3.2`、`surface/03 §1.1`。
* **结论**：✅。

### S30　`new gc` 分配触发收集时，当前函数内尚未装入目标对象的已求值字段临时在根中保活
```jenny fragment
val parent = new gc Tree { left: alloc_left(), right: alloc_right_triggers_gc() }
```
* **逐语句状态**：`alloc_left()` 返回的 `gc` 临时值跨越 `alloc_right_triggers_gc()` 内的分配安全点，按安全点活跃集公理登记在当前帧临时影子槽中，GC 期间被精确标记，不会被误回收。
* **适用条文**：`next/03 §3.1` 第 6 条、`core/02 §3.2` 构造事务。
* **结论**：✅。

### S31　`FiberScope` 作用域体闭包内直接发生可恢复故障
```jenny fragment
fiber.scope(fn(mut s: FiberScope) -> void ! AnyError {
    s.spawn_parallel(fn() -> void ! AnyError { work() })?
    val _ = 1 / 0
}).await?
```
* **逐语句状态**：`body` 同步执行中触发除零故障；展开离开 `fiber.scope` 前按 `next/02 §11.3` 第 1 步先取消已入队的 `spawn_parallel` 子任务并等待其终止，再继续展开父帧。
* **适用条文**：`next/02 §4 / §11.3` 第 1 步。
* **结论**：✅。

### S32　协作式取消边界：子任务死循环不挂起且不调 `fiber.check_alive()`
```jenny fragment
// 子任务执行无挂起死循环 while true { }，父任务取消或单元拆除等待该子任务
```
* **逐语句状态**：规范 `next/02 §1.4` 第 3 条已明文登记为已接受边界（协作式取消不强制异步杀死运行中 OS 线程以保内存安全）。
* **适用条文**：`next/02 §1.4` 第 3 条。
* **结论**：✅。
