# 候选卷 01：并发、纤程、结构化并发与同步共享（Concurrency, Fiber & Synchronized Sharing）

> **短代号**：`C01` ｜ **成熟度**：候选（`v0.4`） ｜ **地位**：评审对象，非现行实现依据
> **边界说明**：`v0.2` 同步世界已落地的 `Send` / `Sync` 基础封闭判定、全局 `static` `E0704` 与 `ThreadLocal<T>` `E0713` 归正式语言参考 `R06 §6`；本卷承接并发与纤程完整候选规范，在 §5 与 §7.2 仅保留并发类型扩展行与三分对比，并在 §1.6 承接异步续体帧的托管堆 GC 根枚举耦合协议。
> **引用纪律**：语法真值见 [`R14`](../reference/14_grammar_reference.md)，诊断码见 [`R15`](../reference/15_diagnostics_registry.md)，属性见 [`R16`](../reference/16_attributes_registry.md)，内建签名见 [`R17`](../reference/17_builtins_registry.md)，域际迁移与 FFI 草案见 [`C02`](./02_domain_boundary_and_ffi.md)；其余正式章按短代号引用（如 `R04 §5`、`R06 §6`、`R08 §4`、`R13 §10`）。

---

## 0. 定位与术语

本卷定义 Jenny 的并发执行模型：**`Fiber`（纤程）** 为轻量协作式并发单元，底层降级为无栈协程 Continuation 状态机；表层由 `std.fiber.task` 三件套（`SyncContext` 同步上下文 + `CompletionSender` / `CompletionFuture` 完成信源对 + `fiber.scope` 结构化作用域）驱动。目标：消灭孤儿协程泄漏、`ConfigureAwait(false)` 式死锁与异步因果栈丢失；跨线程数据竞争由 `Send` / `Sync` 类型域边界在编译期静态拦截（L0，不下沉为运行期检查）。

**术语消歧（全卷适用）**：

- **effect 标签 `Lock`**：可消解类推导标签，标记“持有同步原语的动态区间未在函数内闭合”，推导与消解规则见 §8.2；
- **标记特征 `Sync`**：类型域并发标记（“可跨线程共享只读引用”），基础归纳规则见 `R06 §6.1`，并发类型扩展见 §5.1，trait 化表述见 `R03 §1`；本卷中的 `Sync` 一律指标记特征。

**effect 推导制衔接（全卷前提）**：按 `R04 §5`，函数签名不书写 effect 声明子句；本卷所有 API 签名与示例均不带 effect 声明。effect 标签集在 `R04 §5` 的 6 个标签之上，随本卷回归新增第 7 个可消解标签 `Lock`（§8.2）；`AllocGC`、`AllocNative`、`AllocHandle`、`AccessDomainLocal` 为推导诊断事实。

---

## 1. 异步函数与 Continuation 状态机

### 1.1 `async fn` 函数种类与 `.await` 后缀（L0 语义）

1. **异步性由函数种类承载**：声明异步函数使用上下文关键字前缀 **`async fn`**；异步性不进入 effect 集合。函数种类 `async` 是函数类型的组成部分，普通闭包默认为非 async 种类（`fiber.scope` 子任务闭包体例外见 §4）。
   ```jenny fragment
   async fn fetch(url: str) -> String ! NetError {
       val resp: Response = http.get(url).await?
       return resp.body
   }
   ```
2. **显式挂起点**：调用 `async fn` 得到冷的 `Fiber<T ! E>` 值（owning 句柄，`UniqueMove`；有借用实参时按视图处理，见 `R09 §1`）；以后缀 **`.await`** 在当前 Fiber 内就地驱动至完成。每个让出执行权的挂起点必须显式书写 `.await`，代码审查时肉眼可见；后缀形态可与 `?` 及方法链从左到右串联（`http.get(url).await?.json().await?`）。
3. `.await` 只能出现在 `async fn` 体内（及 §4 规定的结构化子任务闭包体内）；在同步函数中对 `Fiber` 值使用 `.await` 为编译错误（`E0701_AWAIT_OUTSIDE_ASYNC`）。同步入口驱动异步任务走 `SyncContext.block_on`（§2.2）。

### 1.2 状态机降级与活跃变量打包（L0 语义 / L2 布局）

编译器将含 $k$ 个 `.await` 的 `async fn` 降级为 **状态帧结构体 `<Fn>_Frame` + 步进函数 `<Fn>_step(mut frame, action)`**：

1. `__state: i32` 编码：`0` 初始态、`1..k` 挂起恢复点、`-1` 已完成、`-2` 已取消；
2. **活跃变量打包**：仅在单个基本块内使用、未跨越 `.await` 的临时变量保留为寄存器局部；跨越挂起点的参数、局部变量与子任务状态槽打包进帧。**作为跨 `.await` 的视图或借用绑定之来源的局部，以及活跃区间跨越 `.await` 或作为此类来源的无名临时值（语句级临时、实参中间值、方法链临时接收者、构造中已求值的字段临时），同样进帧**：地址引用指向的存储须在帧内固定槽位，不得留在挂起即弹出的调用栈上（例如 `use(make_string().as_str(), other().await?)` 中临时 `String` 分配帧槽，生命期到语句结束；与 `R13 §3.1` 安全点活跃集公理同类）。**`NeedsDrop` 变量的隐式析构点计入活跃区间**：凡词法作用域跨越 `.await` 的 `NeedsDrop` 局部一律进帧，保证取消路径的析构表（§1.4）与同步路径完全一致；`new stack` 数组不在帧内，挂起点前回拨，跨 `.await` 由 `R10 §5` 的 `E0203_VIEW_STRUCT_ESCAPE` 拦截；
3. **子任务状态槽一律以指针形式存放**（子帧独立分配），帧内不内联嵌套子帧；配合 `R13 §3` 影子帧协议，`<Fn>_Frame` 的 `gc T` 字段区整体作为一段影子槽数组在创建时注册一次，详见 §1.6。

### 1.3 帧地址恒定（L0）

- **L0 语义承诺**：`Fiber` 值的所有权语义、取消语义与跨线程投递规则稳定；`<Fn>_Frame` 对外只暴露不透明句柄，其内部布局不进入语言 ABI 契约，编译器可在保持语义的前提下改变打包策略。
- **帧与纤程控制块地址恒定（`R06 §9` `A7`）**：`<Fn>_Frame` 由运行时独立分配（§1.2 第 3 条），自打包创建至释放地址不变；`Fiber`、调度队列与等待队列只传帧指针，不按值搬移帧。纤程控制块（含 `FiberLocal` 槽表）自纤程创建至终止地址不变；纤程迁移执行载体时只迁移调度归属。全语言不引入用户可见的固定（pinning）包装类型。
- **跨挂起点的地址引用**：视图、借用绑定（如 `if n is some(x)` 中的 `x`）与被调帧保存的 `mut` 目标地址可以跨越 `.await`，与同步代码一致；其安全由既有规则承担——来源在借用区间内冻结或独占（`A3`、`A5`，`E0202`、`E0106`），来源不早于引用死亡（`A6`，`E0203`、`E0207`），取消时子帧先于父帧局部析构（§1.4 `(a′)`，`A13`）。`String` 字符在静态池或 RC 堆块上，地址不随帧或值移动（`R02 §3`）。
- **形参入帧**：
  - `async fn` 的 `> 16B` 值形参与 `String` 形参按值搬入被调方帧（位模式副本，调用方仍是所有者，被调方不析构）；
  - **`mut x: T` 形参是对调用方位置的原地借用**（`R08 §2.1`）：打包时帧内只存调用方位置的地址，不复制值；被调方的读、写、覆写直接作用于调用方位置，覆写按 `R08 §3.1` 三步进行；被调方从不析构 `x`，调用方在自己的出口析构一次；**任何出口都没有写回**；
  - 上述形参落点见 `R08 §2.6`；按值搬入帧的形参与 `mut` 形参都不作返回视图的源（`R09 §3.3`，违者 `E0207_LOCAL_VIEW_RETURN_ESCAPE`）。

### 1.4 两阶段取消协议（L0）

`ACTION_CANCEL` 的语义**等价于在当前挂起点插入一个隐式 `return`**，复用 `R08 §3.2` 的 LIFO 级联析构，不另立析构表：

1. **请求阶段**：向子任务置取消标志。挂起中的子任务在下一次被调度时以 `ACTION_CANCEL` 步进；**正在其他 OS 线程上运行的子任务不可被同步停止**，其在下一个挂起点或 `fiber.check_alive` 处自行进入取消分支；
2. **取消步进**（挂起中的帧收到 `ACTION_CANCEL`）：
   - **(a)** 先对当前状态的子任务槽**递归下达取消**（内层先于外层），并注销本帧在 `CompletionFuture` / 通道 / 锁等待队列中的全部登记（§3 的 CAS 注销协议）；在 `AsyncMutex` 等待队列中被注销时一并清除本纤程在等待图中的 `waiting_for` 登记（§8.4），防止残留边造成死锁误报；
   - **(a′) 先等被等待的子帧终止**：当前挂起点等待的是子帧（被 `.await` 的 `async` 调用，含 `fiber.scope`）时，本帧在该子帧终止（`__state = -2`）之前**不进入 (b)**；子帧终止即其持有的借用区间结束。`fiber.scope` 的帧收到取消时先取消全部子任务，待 `active_count == 0` 后再完成自身取消；之后父帧才析构被借用的局部。这段等待发生在同一个已写出的 `.await` 处，不是析构中的挂起；`block_on` 驱动的顶层任务被取消时，`block_on` 继续在调用线程泵本上下文的事件直至该任务帧终止（含 `(a′)` 等待），再返回 `TaskError.Cancelled`；
   - **(b)** 对当前状态所有 $\sigma(x) = \texttt{Alive}$ 的 `NeedsDrop` 局部按**声明逆序**析构，与普通作用域退出逐字一致（冷帧丢弃只析构帧拥有的实参：`own` 形参与按值搬入的副本，不经 `mut` 地址做任何操作）；整个取消步进期间帧的影子槽按 §1.6 规则逐字段先析构后摘根；
   - **(c)** 全部析构完成后置 `__state = -2`、摘除帧影子槽登记节点并释放帧；嵌套取消时内层帧先完成 `(a′)`–`(b)`，再轮到外层；
3. **协作式取消边界**：不挂起、也不调用 `fiber.check_alive` 的任务收不到取消，等待它的父帧取消、`fiber.scope` 汇合、`block_on`、`future.cancel()` 之后的终止等待与上下文关闭都会一直等待。语言不强行中止运行中的任务；长循环须自行插入挂起点或 `fiber.check_alive`；
4. **同步析构**：上述 `(b)` 的析构与普通作用域出口一样同步完成、不含挂起点（`R08 §3.4` 同步析构公理）；需要等待的汇合只出现在显式写出的 `.await`（`fiber.scope(...).await`，§4）与 `(a′)`。

### 1.5 跨协程因果 `ErrorTrace` 与错误载荷跨域拦截（L0）

1. **轨迹规则衔接（`R04 §2.5`）**：每个执行上下文（纤程控制块；纤程外代码使用 OS 线程局部）持有 $K$ 层 × $N$ 帧的定长轨迹存储，不分配；`.await?` 恢复分支追加 `AWAIT_PROP` 帧（带挂起点编号）；`fiber.scope` 返回子任务错误时把子任务轨迹复制进父上下文当前层并追加 `SPAWN_JOIN`（子任务已终止，汇合提供先行发生关系）；`complete_err` 不携带轨迹，等待端以 `COMPLETION` 为根帧开始新轨迹。
2. **挂起点编号**：10 bit（`0..1023`），按 `min(state_idx, 1023)` **饱和存储**，编译期对挂起点超过 1023 个的函数发出诊断。
3. **载荷随值传递**：错误载荷限定为 `≤ 8B` 的平凡值（`R04 §2.2`–`§2.3`），随 16B 错误值按位复制，`SPAWN_JOIN` 嫁接点无载荷槽位需要搬迁；`parent` 链与字符串节点（`heap ErrorNode`）随错误值 `own` 移交。
4. **跨域错误由类型规则保证**：`AnyError` 与具名错误恒满足 `Send`（`R06 §6.1`）；跨域汇聚点（`join` / `.await?` 的 `SPAWN_JOIN` 嫁接、`CompletionSender.complete_err` 跨上下文投递、通道 `send` 携带的错误值）天然满足跨域安全，无需逐载荷运行期拦截。

### 1.6 异步续体帧的 GC 根枚举耦合协议（L0；对接 `R13 §3.3`）

跨越 `.await` 挂起点的局部变量存储在扁平状态机帧 `<Fn>_Frame` 内（绝不指向挂起后即失效的 C 调用栈槽）。帧自创建至释放地址不变（§1.3、`R06 §9` `A7`），其与托管堆 `JnGcHeapDomain` 的根枚举耦合遵循以下五条协议：

1. **直接 `gc T` 字段区 = 一段影子槽数组**：编译器将帧内全部直接 `gc T` 字段连续布局为槽区，帧创建时以 `{ base: 槽区地址, count }` 注册到当前域根集合一次，此后永不改写 `base`（无搬移与改嫁协议）。登记节点可内嵌在帧中或放在域侧注册表，属运行时实现细节。
2. **帧内复合字段（`GcTrace` 的 `Vec` 等）**：其内嵌 `JnGcCompositeRoot` 节点在帧创建时登记、析构时按第 3 条摘除，与同步帧的复合局部相同（`R13 §3.2`）。
3. **正常退出与取消路径（`ACTION_CANCEL`）的逐字段先析构后摘根**：纤程正常结束或取消释放帧时，按 `R13 §3.1` 逐变量纪律对帧内字段**逐个先析构、再摘除其根**，最后摘除帧的影子槽登记节点并释放帧；单个字段析构完成与摘除其根之间不得出现分配安全点，从而防止某个字段的析构钩子触发收集时让尚未析构的其余字段失去根。含 `gc` 的局部变量（`MayContainStrongGc`，`R13 §9`）为 `!Send`，仅允许在 `ThreadPinned` 或同一 `StrandSerial` 域内恢复。
4. **状态感知追踪**：`<Fn>_Frame` 的追踪按 `switch (frame->__state)` 仅追踪当前挂起状态下存活的字段。
5. **冷纤程的登记时机与 `TreeOnly` 约束**：调用 `async fn` 得到冷纤程时，帧在创建（实参打包进帧）时即登记影子槽与复合根，不等首次驱动。冷 `Fiber` 满足 `TreeOnly`，只能留在树形存储中（`R06 §9` `A12`），因此不会被 `gc` 对象拥有、不会被二次拆除，`MayContainStrongGc(Fiber)` 取假；`mut` 实参是对调用方位置的原地借用，帧内只存目标地址，不登记为 GC 根（§1.3）。

---

## 2. `SyncContext`：四种派发模式与类型化投递入口

### 2.1 四种正交 `DispatchMode` 与堆域模型（L0 语义 / L1 API）

`.await` 挂起后“下半段在哪个线程恢复”由 `SyncContext` 的派发模式决定：

| 模式 | 语义 | 堆域（`JnGcHeapDomain`） |
| :--- | :--- | :--- |
| `ThreadPinned` | 严格绑定原宿主线程恢复（UI 主线程、游戏帧循环、Wasm 单线程宿主） | 线程私有域 |
| `StrandSerial` | 逻辑串行队列（Actor/Strand）：可整体迁移物理线程，同一上下文内不变式 `active_running <= 1` | 绑定 Strand 的私有域，迁移时域随 Strand 走（`@tls static` 为**域局部**，随域迁移） |
| `WorkStealing` | 多线程工作窃取池 | **worker 无线程私有托管域**——投递入口静态要求帧 `Send` 且推导集不含 `AllocGC`、`AllocHandle` 与 `AccessDomainLocal`（`AccessDomainLocal` 也由访问承载域绑定值的 `FiberLocal` 槽产生，§7.2；worker 无托管域、无句柄表、无 `@tls static` 实例，见 `R12 §6.3`）；任务内创建 `BumpArena` 不拦截，worker 各有一张分段表引用（`R11 §3`） |
| `DeterministicSim` | 内置虚拟单调时钟的确定性单步仿真队列（`@example` 编译期沙箱与确定性重放测试） | 语义上等价于单个 `ThreadPinned` 域 + 虚拟时钟；`shared(mode) T` 锁退化为无竞争快路径（争用即确定性报 `SyncError.DeadlockCycleDetected`）；推导集含 `IO` / `Net` / `FileSystem` / `Env` / `Process` / `Unsafe` 的函数禁止投递（静态入口静态拦截，`ctx.spawn` 目标模式为运行期值时由入队接纳点检查，§2.3）；在 sim 中运行时 `WorkPool` 由仿真实现替换，`spawn_parallel` 按串行交织执行（仍做 `Send` 与推导集检查），保持可回放 |

**同域不变式（L0）**：域绑定类型（`R06 §6.1`、§5.1）及含有它们的局部状态只允许在**同一个** `JnGcHeapDomain` 内创建、挂起与恢复；跨域传递一律经 `R06 §6` 与 §5 的 `Send` 检查。

**全局 `static shared(mode) T` 初始化**：`static` 的 `shared(mode) T` 经 `OsOnce` 语义懒初始化（首次访问线程安全）；全局 `static` **永不析构**（`T.drop` 不执行）。

### 2.2 `drain_ready` / `block_on` 与重入禁令（L0）

```jenny_decl fragment
impl SyncContext {
    /// 同步入口原地驱动冷 Fiber 至完成；
    /// 接收者取 self（与同类型 spawn 一致，SyncContext 为 Send ∧ Sync 句柄）；
    /// 错误通道并入 TaskError 以承载 ReentrantBlockOn 与 Cancelled
    pub fn block_on<T, E: Error>(self, own fiber: Fiber<T ! E>) -> T ! (E | TaskError)
}
```

- 同步入口等待异步任务时，当前线程化身事件泵调用 `drain_ready()` 原地消费投递回本上下文的 Continuation——从机制上根绝主线程同步等待与子任务投递互等的 Sync-Over-Async 死锁，全语言无需 `ConfigureAwait(false)`；
- **`block_on` 重入禁令**：`block_on` 禁止在任何 Continuation 步进执行期内调用。静态层：`async fn` 体内出现 `block_on` 调用即编译错误（`E0703_REENTRANT_BLOCK_ON`，函数种类判定，无歧义）；运行期兜底：检测到当前线程已处于本上下文步进期间时返回 `TaskError.ReentrantBlockOn`——防止 `active_running` 变为 2 破坏 `StrandSerial` 不变式与栈序死锁。

### 2.3 类型化投递入口（L0 静态执行点）

上下文的派发模式是运行期值，不能作为 `Send` 检查的依据；投递规则由**入口的类型**决定：

```jenny_decl fragment
/// 有堆域的上下文（ThreadPinned / StrandSerial / DeterministicSim）的句柄：Send ∧ Sync
pub struct SyncContext { ... }
/// WorkStealing 线程池（worker 无堆域）的句柄：Send ∧ Sync
pub struct WorkPool { ... }

// std.fiber
/// 当前上下文投递（同域）：接受 !Send 帧，结果留在本域；实参须无借用实参（R09 §1，违者 E0205）；
/// worker 上报 TaskError.NoContext，上下文关闭中报 TaskError.ContextClosed
pub fn spawn_local<T, E: Error>(own fiber: Fiber<T ! E>) -> CompletionFuture<T, E> ! TaskError
/// 当前上下文的句柄；在 WorkStealing worker 上调用报 TaskError.NoContext（无堆域上下文）
pub fn current_context() -> SyncContext ! TaskError
/// 进程默认 WorkStealing 池（FiberScope.spawn_parallel 的投递目标）；宿主无线程池时报 TaskError.NoPool，sim 中返回仿真池
pub fn default_pool() -> WorkPool ! TaskError

impl SyncContext {
    /// 跨上下文投递：帧须 Send；目标有堆域，非 sim 目标不限推导集，sim 目标运行期检查（TaskError.SimForbiddenEffect）；结果回到等待端，T / E 须 Send
    pub fn spawn<T: Send, E: Error>(self, own fiber: Fiber<T ! E>) -> CompletionFuture<T, E> ! TaskError
}

impl WorkPool {
    /// WorkStealing 投递：帧须 Send，且推导集不含 AllocGC、AllocHandle、AccessDomainLocal
    pub fn spawn_parallel<T: Send, E: Error>(self, own fiber: Fiber<T ! E>) -> CompletionFuture<T, E> ! TaskError
}
```

- **三个非结构化入口共同的前提**：实参 `Fiber` 须满足零借用豁免（`R09 §1`：调用表达式没有借用实参），否则报 `E0205_STACK_CLOSURE_ESCAPE`——分离任务（丢弃等待端、`cancel()`、上下文关闭）可活过调用方，借用实参（含 `mut` 实参的出借位置）会先死亡。`Send` 只是跨域许可，不证明生命期，两项检查独立：先查视图（`E0205`），再查 `Send`（`E0704`）。需要借用调用方数据的子任务使用 `fiber.scope`（§4）；
- **`fiber.spawn_local`**：只作用于调用者所在的上下文，帧在同一域恢复由构造保证，无 `Send` 检查；不提供“在任意句柄上同域投递”的入口；
- **`ctx.spawn`**：帧类型 `<Fn>_Frame` 须满足 `Send`（§5.1），不满足报 **`E0704_CROSS_DOMAIN_SEND`**；目标上下文有堆域，帧可在目标域内分配 `gc` 对象、创建句柄，不限推导集；
- **`ctx.spawn` 投到 `DeterministicSim`**：目标模式只在运行期可知，故检查放在入队接纳点：(1) 读取目标上下文的实际模式，在入队与任务体首次步进之前完成；(2) 冷 `Fiber` 携带其函数完整传递推导集的运行期标记（由编译器随帧类型生成，不依赖模块产物中的静态元数据）；(3) 推导集含 `IO` / `Net` / `FileSystem` / `Env` / `Process` / `Unsafe` 时返回 `TaskError.SimForbiddenEffect`：不入队、不执行任务体、不产生等待端，也不触发未观察错误钩子；被消费的冷 `Fiber` 按普通所有权规则析构；
- **`pool.spawn_parallel`**：帧须 `Send`，且推导集不含 `AllocGC` / `AllocHandle` / `AccessDomainLocal`（worker 无堆域），违者 `E0704`。调用 `FiberScope.spawn_local` 同样产生推导事实 `AccessDomainLocal`——结构化同域入队需要当前堆域的就绪队列，而 worker 没有；因此 WorkStealing 任务中的 `fiber.scope` 只能使用 `spawn_parallel`。推导集含经擦除载体间接调用的体的域局部事实：具体函数或闭包转换为 `fn` / `heap fn` / `gc fn`、具体类型擦除为 `dyn` / `heap dyn` / `gc dyn` 时，被擦除体的 `AllocGC`、`AllocHandle`、`AccessDomainLocal` 并入外围函数（`R04 §5`）；从任务外进入的 `heap fn` / `heap dyn` 由 `R06 §6.1` 的构造点证明另查；
- `FiberScope` 的对应入口见 §4（`spawn_parallel` 投递到 `fiber.default_pool()`）；
- **结果中的视图（`R06 §9` `A12`）**：非结构化入口的 `Fiber` 零借用，按 `R09 §1` 其结果的 $\text{Origin} \subseteq \{\texttt{Static}\}$：`spawn_local` 的等待端可以取得 `Static` 视图；`ctx.spawn` / `spawn_parallel` 的结果须 `Send`，视图本就不能通过。

**结果与分离**：投递返回等待端 `CompletionFuture`（§3），`.await` 取得结果或错误；丢弃等待端即分离，任务继续运行，之后若以错误结束，错误交给所属上下文（`SyncContext` 或 `WorkPool`）的**未观察错误钩子**：总是写一条诊断事件（携带任务的轨迹），默认策略为继续运行，用户可改设为 abort。

**取消非结构化任务**：持有等待端者调用 `future.cancel()`（§3）向任务下达取消（§1.4 两阶段取消），并分离——任务结束后结果或错误一律丢弃，不报未观察错误钩子。结构化任务的取消仍沿 `fiber.scope` 任务树隐式传播，不经令牌；跨作用域“一个信号取消一组任务”的需求以标准库令牌类型补充，不进语言规则。

**上下文关闭**：`SyncContext` / `WorkPool` 关闭时，先对其上全部分离任务下达取消，等它们终止后再关闭；关闭开始后的投递返回 `TaskError.ContextClosed`。被 `.await` 中的任务按普通取消结束，等待端得到 `TaskError.Cancelled`。

---

## 3. `CompletionSender` / `CompletionFuture`：完成信源对

完成信源对由生产端与等待端一对句柄构成，共享状态块按原子引用计数管理：

```jenny_decl fragment
pub error TaskError {
    AlreadyCompleted,
    CompletionAbandoned,
    ReentrantBlockOn,
    DeadlineExceeded,
    Cancelled,
    ContextClosed,      // 上下文关闭后投递
    NoContext,          // 在无堆域的 WorkStealing worker 上取当前上下文或同域投递
    SimForbiddenEffect, // ctx.spawn 投到 DeterministicSim，帧推导集含 sim 禁止的标签
    NoPool,             // 宿主没有 WorkStealing 线程池（default_pool）
    Faulted(FaultCode), // 任务所在的隔离单元因可恢复故障被拆除（携 1B 内建枚举 FaultCode）
}

/// 生产端：UniqueMove；析构即 Abandoned（RAII 防死等仅对生产端生效）；Send ⟺ Send(T) ∧ Send(E)（共享状态块原子计数）
pub struct CompletionSender<T, E: Error> { ... }
/// 等待端：UniqueMove；.await 消费；Send ⟺ Send(T) ∧ Send(E)（.await 登记前可移动到其他上下文）
pub struct CompletionFuture<T, E: Error> { ... }

impl<T, E: Error> CompletionFuture<T, E> {
    /// 任务投递得到的等待端——向任务下达取消并分离，结果与错误丢弃；
    /// completion_channel 得到的等待端——等同丢弃（注销登记）
    pub fn cancel(own self) -> void
}

pub fn completion_channel<T, E: Error>() -> (CompletionSender<T, E>, CompletionFuture<T, E>)
```

**追踪义务**：完成信源对的共享结果槽是以原始缓冲保存 `T` / `E` 的白盒存储；`MayContainStrongGc(T)` 时须提供覆盖结果槽的 `trace_fn` / `detach_fn`（`R13 §7`）。等待端被丢弃（分离）而结果已写入时同样适用。`LocalChannel<T>` 的环形缓冲同理（§7.1）。

**承载限制（`R06 §9` `A12` 受限宿主表）**：完成信源对的共享结果槽是计数共享状态，属非树宿主，`T` / `E` 不得满足 `TreeOnly`（guard、冷 `Fiber` 及含它们的类型），违者报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`；视图按 §2.3“结果中的视图”。

**契约（L0）**：

1. **四态终结状态机**：`Pending` → `ResolvedOk` | `ResolvedErr` | `Abandoned`；`complete_ok` / `complete_err` 强制 `requires self.state == Pending else TaskError.AlreadyCompleted`，并提供幂等 `try_complete_ok` 供竞速；
2. **签名定型**：`complete_ok(own self, own val: T)` / `complete_err(own self, own err: E)`——**生产端不传 `SyncContext`**；等待端在 `.await` 登记时记录自己所属的 `SyncContext`，完成时按登记上下文投递，杜绝把 `!Send` 帧投错上下文；`complete_err` 携带完整 16B 错误值，第 0 帧由等待端恢复时补写入其 Fiber `ErrorTrace`；
3. **`Send` 约束**：`T` 必须满足特征 `Send`（事件回调通常运行在 OS 反应器线程，值跨域移动），不满足即 `E0704`；错误值恒满足 `Send`（§1.5 第 4 条）；
4. **等待端注销协议**：等待端帧被取消（§1.4）或析构时，先 **CAS 注销 waiter 登记**再释放帧；生产端投递一律以**带代际号的帧槽位**寻址，代际不匹配静默丢弃——消灭唤醒已释放/复用帧的 UAF 与等待端析构反被唤醒的自相撞。**注销 CAS 失败**（完成已投递）时：帧按已完成恢复**一次**、正常取得结果（结果值按普通流程析构），取消标志在下一个挂起点或 `fiber.check_alive` 处生效；
5. **绝不劫持**：完成回调只做 $O(1)$ 状态转换 + 投递就绪队列，绝不在事件中断栈上同步执行等待方后续代码；生产端句柄在 `Pending` 态析构自动转 `Abandoned` 并唤醒等待方返回 `TaskError.CompletionAbandoned`（防死等保护**仅对生产端析构生效**）。

---

## 4. `fiber.scope` 结构化并发与取消检查（L0）

语言中不存在异步析构（`R08 §3.4` 同步析构公理），因此结构化并发采用**作用域函数**形态，汇合点即显式写出的 `.await`：

```jenny_decl fragment
pub struct FiberScope { ... }          // 无公开构造；只以借用形参 mut s 出现在作用域体闭包里

/// 运行作用域体（同步执行），再等待全部子任务结束后返回；汇合点 = 调用处写出的 .await
pub async fn scope(body: fn(mut FiberScope) -> void ! AnyError) -> void ! AnyError

impl FiberScope {
    /// 结构化同域入队：实参须为闭包字面量，可借用 fiber.scope 调用之外的父帧数据；
    /// 调用产生推导事实 AccessDomainLocal，WorkStealing 任务中不可用（§2.3）
    pub fn spawn_local(mut self, f: fn() -> void ! AnyError) -> void
    /// 结构化 WorkStealing 入队（投递到 fiber.default_pool()，其 TaskError.NoPool 经本方法传播）：
    /// 实参须为闭包字面量；own 捕获满足 Send，只读借用捕获满足 Sync 且 Origin 在 fiber.scope 之外；禁止 mut 捕获（违者 E0704）
    pub fn spawn_parallel(mut self, f: fn() -> void ! AnyError) -> void ! TaskError
}
```

**借用父帧**（`spawn_local` 的典型用法）：

```jenny fragment
import std.fiber

async fn process_all(pkts: Vec<heap Packet>) -> void ! AnyError {
    val config: Config = load_config()
    fiber.scope(fn[pkts, config](mut s: FiberScope) -> void ! AnyError {
        for p in pkts {                                               // p：借用绑定，Origin = {pkts}
            s.spawn_local(fn[p, config]() -> void ! AnyError { inspect(p, config) })
        }
    }).await?                                                         // 汇合点：显式、看得见
    return
}
```

**消费父值**（移交所有权给并行子任务）：

```jenny fragment
import std.fiber

async fn consume(own pkt: heap Packet) -> void ! AnyError {
    var slot: heap? Packet = own pkt
    fiber.scope(fn[mut slot](mut s: FiberScope) -> void ! AnyError {
        if slot.take() is some(own p) {                               // 单次消费范式（R01 §5）；UniqueMove 载荷须 own 移交（R08 §4.3）
            s.spawn_parallel(fn[own p]() -> void ! AnyError { finish(own p) })?   // own 捕获：heap Packet 需满足 Send
        }
    }).await?
    return
}
```

**规则**：

1. **汇合点是写出来的 `.await`**：`fiber.scope(...)` 在作用域体执行完、全部子任务结束后才返回；挂起发生在该 `.await`，现有跨挂起检查（`E0705` 等）直接适用。
2. **`FiberScope` 不可持有**：它只以借用形参 `mut s` 出现在作用域体闭包里，无公开构造，不能 `own`、存入字段或返回。
3. **作用域体闭包**：作为 `fiber.scope` 的 `fn` 形参只在本次调用内执行，符合 `R09 §1` 参数层规则，无需例外。
4. **结构化并发闭包例外**（`R09 §1` 参数层规则的唯一受控例外）：`spawn_local` 可以把栈闭包保存到所属 `fiber.scope` 调用的汇合点。前提与后果：
   1. **捕获 Origin 在作用域之外**：子任务闭包全部捕获项（含逐层接力的捕获）的 Origin 必须位于 `fiber.scope` 调用之外的帧；作用域体闭包内声明的局部（含 `s` 本身、循环中新建的值）不得被子任务借用捕获，违者报 `E0205_STACK_CLOSURE_ESCAPE`。推论：子任务要再派生子任务须自开 `fiber.scope`；
   2. **借用延长到汇合点**：子任务闭包的捕获借用从 `spawn_local` 起持续到 `fiber.scope` 调用返回。多个子任务可共享只读捕获；两个子任务 `[mut w]` 同一变量，或子任务 `[mut w]` 期间作用域体再访问 `w`，按现有借用冲突规则报错；
   3. **实参须为闭包字面量**（子任务闭包体属于异步上下文，可以写 `.await`）：子任务闭包的环境结构体构造在作用域体的调用栈上，作用域体返回在先、子任务运行在后；`spawn_local` 在 spawn 时把环境**移入作用域持有的子任务帧**（借用指针按位复制，`[copy k]` 的 `SharedValue` 拷贝随之移交、原处不再 release）。传具名闭包值报 `E0224_SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL`；
   4. **捕获借用绑定存其所借位置**：`fn[p]` 中 `p` 是借用绑定时，环境存 `p` 所借元素的地址（`R01 §5`）；
   5. **父帧地址不变**：由 §1.3 帧地址恒定保证；
   6. **安全性论证**：被借用源活得比 `fiber.scope(...)` 调用更久，该调用不早于全部子任务结束返回（取消路径同样，§1.4 `(a′)`）；子任务闭包环境在子任务帧内；源所在帧不搬移。
5. **`spawn_parallel` 的捕获**：实参须为闭包字面量（`E0224`；闭包体属于异步上下文），环境在入队时移入子任务帧；捕获分三类：
   1. `own` 捕获：类型须满足 `Send`；
   2. **只读借用捕获**：被借类型须满足 `Sync`，Origin 须在 `fiber.scope` 调用之外（同规则 4.1），借用延长到汇合点（同规则 4.2）——安全性由帧地址恒定（§1.3）与取消等待运行中子任务终止（§1.4 `(a′)`）保证；
   3. `mut` 捕获：禁止（`E0704_CROSS_DOMAIN_SEND`）——多线程可变混叠只能经 `shared(mode) T`。

   ```jenny fragment
   async fn sum_parallel(data: Vec<i64>) -> i64 ! AnyError {
       var total: shared(atomic) i64 = new shared(atomic) 0
       fiber.scope(fn[data, total](mut s: FiberScope) -> void ! AnyError {
           s.spawn_parallel(fn[data, total]() -> void ! AnyError { total.add(sum_range(data, 0, data.len() / 2)) })?
           s.spawn_parallel(fn[data, total]() -> void ! AnyError { total.add(sum_range(data, data.len() / 2, data.len())) })?
       }).await?
       return total.load()
   }
   ```
6. **错误回传：首个错误胜出**：
   1. 作用域体或任一子任务以错误结束时，作用域向其余活跃子任务广播取消（§1.4 两阶段取消）；作用域体同步执行、不可中途取消，`spawn_parallel` 子任务在作用域体执行期间失败时，取消在作用域体返回后生效（作用域体自身的错误仍可与之竞争“首个”）；等全部子任务终止后，`fiber.scope(...)` 返回**该错误本身**（保留原始错误码，可 `is` 还原），并按 §1.5 拼接其轨迹；
   2. “首个”按作用域观察到的先后：`ThreadPinned` / `StrandSerial` / `DeterministicSim` 下确定可复现；`WorkStealing` 下几乎同时失败时取哪个不确定，属并行本身的不确定性，不另作承诺；
   3. **次生错误**：首个错误之后其余子任务的错误不返回，每个记一条诊断事件（携带其轨迹）；因取消而结束（`TaskError.Cancelled`）不算错误；
   4. **结果值**：子任务返回 `void`；需要结果时 `spawn_local` 用 `[mut w]` 捕获写回作用域外的变量（规则 4.2），`spawn_parallel` 用 `shared(mode) T` 或 `Channel`；
   5. 竞速（`race_first`）与全量结算（`settle_all`）不在本卷核心规则内，作为标准库 API 另行设计；
   6. **不失败的子任务**：`spawn_local` / `spawn_parallel` 的实参可以是 `-> void` 的闭包字面量，按永不以错误结束的 `-> void ! AnyError` 处理；只在这两个内建投递入口放宽，不建立一般的函数类型子类型规则。
7. **取消检查**：取消标志内嵌于 Fiber 控制块（不设用户可持有的 `CancelToken` 值），自由函数 `fiber.check_alive(elapsed_ms: i64) -> void ! TaskError` 读取当前纤程的取消信号与超时预算（`TaskError.Cancelled` / `TaskError.DeadlineExceeded`），写作 `fiber.check_alive(budget)?`。
8. **四态计数守恒**：作用域内部维持 `total_spawned == active_count + completed_count + failed_count + cancelled_count`，`fiber.scope` 返回时 `active_count == 0`（经 §1.4 两阶段取消协议达成）。

---

## 5. `Send` / `Sync` 并发类型扩展与 `@tls static` 分流（L0）

同步世界已落地的 `Send` / `Sync` 四项判定原则、全部同步类型构造基例（标量 / `String`、视图、域绑定、`raw U`、`heap U`、聚合与和类型、内建白盒容器 `Vec`/`SlotBuf`、擦除类型 `heap fn`/`heap dyn`、`AnyError`、泛型形参）以及基础 `DomainBound` 定义、全局 `static` `E0704` 与 `ThreadLocal<T>` `E0713` 均归正式语言参考 **`R06 §6`**。本节定义并发候选类型对其封闭判定表的扩展行与并发域分流规则。

### 5.1 并发类型扩展行（衔接 `R06 §6.1`）

在 `R06 §6.1` 同步封闭判定表的基础上，并发构造器与运行时原语补齐以下扩展行：

| 扩展类别 | 类型构造 | `Send` | `Sync` |
| :--- | :--- | :--- | :--- |
| 共享引用（只读 / 读写锁） | `shared(readonly) U`、`shared(rwlock) U` 及其 `weak` | $\iff \text{Send}(U) \land \text{Sync}(U)$ | 同左 |
| 共享引用（互斥锁） | `shared(mutex) U` 及其 `weak` | $\iff \text{Send}(U)$ | 同左 |
| 共享引用（原子） | `shared(atomic) U` 及其 `weak` | 是（`U` 限原子可用标量，`R02 §8`） | 是 |
| 异步任务句柄 | `Fiber<T ! E>` | 零借用豁免（`R09 §1`；否则按视图否定，投递入口报 `E0205`）时 $\iff \text{Send}(\texttt{<Fn>\_Frame})$，帧类型按 `R06 §6.1` 聚合行归纳其活跃变量 | 否 |
| 结构化作用域 | `FiberScope` | 不可持有（§4 规则 2），不出现在跨域位置 | — |
| 跨线程信源与通道端点 | `CompletionSender<T, E>`、`CompletionFuture<T, E>`、`Sender<T>`、`Receiver<T>` | $\iff \text{Send}(T) \land \text{Send}(E)$（通道两端为 $\text{Send}(T)$；共享状态原子计数） | 否（独占端点） |
| 同域通道端点 | `LocalSender<T>`、`LocalReceiver<T>` | 否：域绑定（入 `DomainBound`），只在同一域内使用 | 否 |
| 执行上下文句柄 | `SyncContext`、`WorkPool` | 是（路由句柄，内部队列原子） | 是 |
| 原子与屏障原语 | `Atomic<F>`、`WaitGroup` | 是 | 是 |
| 互斥锁 | `AsyncMutex<T>`、`OsMutex<T>`、`SpinLock<T>` | $\iff \text{Send}(T)$ | $\iff \text{Send}(T)$ |
| 读写锁 | `OsRwLock<T>` | $\iff \text{Send}(T) \land \text{Sync}(T)$ | 同左 |
| 锁守卫 | `AsyncMutexGuard<T>`、`SpinLockGuard<T>`、`OsMutexGuard<T>`、`OsRwLockReadGuard<T>`、`OsRwLockWriteGuard<T>` | 否 | 否 |

**并发 `DomainBound` 扩展（衔接 `R06 §6.1`、`R06 §9` `A14`）**：在 `R06 §6.1` 的域绑定基例之上，并发类型补充 `LocalSender<T>` / `LocalReceiver<T>` 为基例；`Fiber<T ! E>` 保守记为 `DomainBound` 为真。恒有 $\text{DomainBound}(\tau) \Rightarrow \lnot\text{Send}(\tau)$。

**数据竞争自由前提（`R06 §9` `A14`）**：`R06 §6.1` 与本表合并构成封闭判定表；内建同步原语各自满足协议义务并登记在表；擦除点（`heap fn` / `heap dyn` 须同时检查被擦除体推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal`）与帧构造点执行构造点证明。

**并发静态执行点**：

- **内建投递入口**：`SyncContext.spawn`、`WorkPool.spawn_parallel`（§2.3）、`FiberScope.spawn_parallel`（§4）、`Channel` 的 `send`（`LocalChannel` 不检查，§7.1）、`complete_ok` / `complete_err`、跨域错误汇聚点（§1.5）。编译器在这些位置检查实参（及擦除类型的构造点）满足 `Send`，不满足报 **`E0704_CROSS_DOMAIN_SEND`**；`FiberScope.spawn_parallel` 的实参是闭包字面量（视图，本身 `¬Send`），按 §4 规则 5 逐个检查捕获项（`own` 捕获须 `Send`、只读借用捕获须 `Sync`）；
- **泛型约束**：`<T: Send>` / `<T: Sync>` 由编译器按 `R06 §6.1` 与本表推导，用户不得实现或否定（`R03 §1`、`E0513`）；不支持在函数接口类型上直接写 `Send` 约束文法，跨线程派发闭包只经内建入口。

### 5.2 `E0704` 跨域条款与 `@tls static` 并发分流（衔接 `R06 §6.2`）

`E0704_CROSS_DOMAIN_SEND` 在并发世界中的触发条件统一为 **“跨 `JnGcHeapDomain` 传递不满足 `Send` 的数据”**，与目标上下文的派发模式种类无关——`ThreadPinned` A → `ThreadPinned` B 与 → `WorkStealing` 池同为跨域。

模块级 `const`、全局共享 `static` 与 `ThreadLocal<T>` 基础规则见 `R06 §6.2`–`§6.3`；本卷补充并发域局部静态与并发键的规则：

| 声明 | 并发域语义与允许内容 | 违者 |
| :--- | :--- | :--- |
| 全局共享 `static`（并发扩展） | 除 `R06 §6.2` 的 `ThreadLocal<T>` 外，允许满足 §5.1 的 **`shared(mode) T`**（懒初始化与永不析构见 §2.1）与 **`FiberLocal<T>`**（编译期键描述符，§7.2） | `E0704` / `E0713` |
| 域私有 `@tls static` | 允许含 `gc T` 的托管对象——实例随 `JnGcHeapDomain` 一份（**域局部**，非 OS 线程局部，随 `StrandSerial` 迁移）；引用照常计数，域结束时按初始化逆序析构（`R13 §10`）；在 `WorkStealing` 中访问产生推导事实 `AccessDomainLocal`，由 `spawn_parallel` 拦截 | 缺 `@tls` 而含托管或可变非 `shared(mode) T` 状态，或在 `WorkStealing` 访问 → `E0704` |

---

## 6. `shared(mode) T`：跨线程四态同步共享

`shared(mode) T` 将四种同步策略与 8B 原子引用计数头内联于单次原生堆分配，消除双层分配套娃；`shared(mode) T` 归 `SharedValue`（赋值自动 retain，见 `R08 §3.1`、`R07 §5`）。

### 6.1 四种模式与代码示例（L1）

```jenny
import std.sync

pub error SyncError {
    AliasedSameLock,
    LockOrderViolation,
    DeadlockCycleDetected,
    DeadlockSuspected,
    OwnerAbandoned,
    Poisoned,           // 持写锁的单元因故障被拆除（§11.4）
}

// ── 模式 1：只读共享 shared T（默认 ReadOnly，0 锁开销）──
pub struct AppConfig {
    pub host: String,
    pub port: i64 = 8080,
    pub max_workers: i64 = 16,
}

pub fn demo_read_only() -> i64 {
    var raw = new heap AppConfig { host: "0.0.0.0", port: 9000, max_workers: 8 }
    val cfg: shared AppConfig = new shared own *raw  // own *raw 显式拆盒消费独占指针，单向冻结
    val worker_cfg: shared AppConfig = cfg           // SharedValue：自动 retain
    if worker_cfg.port > 0 { return worker_cfg.port }
    // E0106：只读 shared T 严禁改字段或调 mut self 方法
    return 0
}

// ── 模式 2/3：RwLock / Mutex（内联锁字，闭包限定借用作用域）──
pub struct Account {
    pub id: i64,
    pub balance: i64,
}

pub fn transfer(from: shared(mutex) Account, to: shared(mutex) Account, amount: i64) -> bool ! SyncError {
    // 按堆块地址升序加锁，免疫 AB-BA；同地址返回 AliasedSameLock
    return sync.lock_pair(from, to, fn[copy amount](mut a: Account, mut b: Account) -> bool {
        if a.balance < amount { return false }
        a.balance -= amount
        b.balance += amount
        return true
    })?
}

// ── 模式 4：原子共享（shared(atomic) T 语法糖，谱系见 §7.1）──
pub fn demo_atomic() -> i64 {
    val counter: shared(atomic) i64 = new shared(atomic) i64 { 0 }
    counter.fetch_add(1, MemoryOrder.Relaxed)
    return counter.load(MemoryOrder.Acquire)
}
```

### 6.2 临界区借用绑定（L0）

`shared(mode) T` 的 `read` / `write` / `lock` / `lock_pair` 及字段级同步包装器（`RwLock<F>` / `Mutex<F>` 字段）的闭包形参属于**临界区借用绑定**——其生命期被临界区出口截断，扩展 `R08 §4` 借用绑定演算（生命期边界除词法作用域外还包括临界区出口）：

1. 闭包形参**不计入**返回视图分层规则的视图源参数集合（`R09 §3.3`）；闭包返回类型 `R` 必须满足 $\lnot\text{IsView}(R)$，违者报 **`E0709_MASKED_LOCK_ESCAPE`**（锁守卫或临界区借用逃逸）；
2. 需要带数据出临界区时返回**拥有型值**（`String` 拷贝、`T` 克隆、标量）；
3. `lock_pair` 签名统一为闭包式 `sync.lock_pair(a, b, f)`（位于 `std.sync`，须 `import std.sync`）；变参版 `@spin pub fn lock_all` 同规则。

### 6.3 阻塞语义与闭包错误通道（L0）

- `shared(mutex/rwlock) T` 的锁**只阻塞 OS 线程、从不挂起 Fiber**：不存在无 `.await` 的隐式挂起点（坚守 §1.1 显式挂起原则），持锁方永远不会是挂起中的 Fiber，争用等待可被 §8.4 等待图完整观测；Fiber 感知的异步锁一律走 `std.fiber.sync.AsyncMutex`，其守卫获取写为显式 `.await`：`async fn lock(self) -> AsyncMutexGuard<T> ! SyncError`；等待进入 §8.4 等待图（纤程节点），闭合环返回 `SyncError.DeadlockCycleDetected`；
- 闭包错误通道：闭包接口类型为 `fn(mut T) -> R ! E`，`lock` / `write` / `read` 返回 `R ! (E | SyncError)`；闭包以错误退出时**同样织入解锁**（错误路径解锁是 `lock` 实现的语义义务，不进签名）。

### 6.4 `LockLevel` 层级契约与 `drop` 计数（L1 / L0）

- `new shared(mutex)` / `new shared(rwlock)` / `new shared(atomic)` 经运行期选项接受**可选层级参数** `level: u16`，写作 `new(level: 3) shared(mutex) own acct`（见 [`R14 附录 A`](../reference/14_grammar_reference.md) `NewOption`）；
- 每个 **Fiber 控制块**（非 OS 线程，避免迁移串台）维护**层级栈**而非单值最大值：闭包式 API 按 LIFO 保存/恢复，守卫式 API 的守卫记录获取前旧值、析构写回；
- 单锁获取契约 `requires self.level > current_max_held_level() else SyncError.LockOrderViolation`；`lock_pair` / `lock_all` 内部按地址全序获取，对**同层级锁豁免**该契约；
- 未绑定层级的嵌套加锁走 §8.1 的编译期诊断（`W0708`），不构成契约失败。

#### 6.4.1 `drop` 与计数

- `drop s`（`s: shared(mode) T`）：`strong_rc--`；归零时析构 `T`，`strong_rc` 与 `weak_rc` 皆归零才释放整块；
- `drop w`（`w: shared(mode, weak) T`）：`weak_rc--`（弱共享引用持有计数，是 `SharedValue`）；与之相对，`gc(weak) T` 是 `TrivialCopy`、靠侧表代际号不计数，对它写 `drop` 报 `E0221_DROP_NOTHING_TO_RELEASE`；
- **计数溢出（`R06 §9` `A16`）**：`strong_rc` / `weak_rc` 的递增将越过上限时撤回本次递增，报可恢复级故障 `REFCOUNT_OVERFLOW`（`R04 §6`），新的持有位置不产生；并发递增在撤回前可能暂时多出，但只会多、不会少，不导致提前析构或释放；计数永不停止、永不回绕（同 `R02 §3`）；
- `drop` 语句规则本体见 `R08 §3.4`。

### 6.5 `shared(mode, weak) T`：降级与升级（L1 / L0）

```jenny fragment
s.weak()      -> shared(mode, weak) T      // 降级：weak_rc 原子 +1；不改变 strong_rc
w.upgrade()   -> shared(mode)? T           // 升级：条件原子递增（CAS），strong_rc 为 0 即失败返回 null
w.is_alive()  -> bool                      // 只读探测：strong_rc > 0
```

- **线性化（L0）**：
  - `upgrade()` 是**条件原子递增**：读 `strong_rc`，为 0 即失败；否则以 CAS 把它从读到的值加一，CAS 失败就重读。“先检查、再无条件加一”的实现不合规——检查与加一之间若插入最后一次释放，就会复活已析构的 `T`；
  - 最后一次释放把 `strong_rc` 减到 0，这一步是对象死亡的线性化点，此后的 `upgrade()` 一律失败；
  - 条件递增将越过上限时报 `REFCOUNT_OVERFLOW`，不返回 `null`；
  - `is_alive()` 只是探测，其结果不能用来判断随后的 `upgrade()` 是否会成功；
  - 内存序属实现细节，但须保证 `upgrade()` 成功的一方能看到 `T` 构造完成的写入；
- **唯一获得途径**：`shared(mode, weak) T` 只经 `s.weak()` 产生，不提供直接构造（与 `obj.weak() -> gc(weak) T` 同规则）；
- **生命期分离**：`strong_rc` 归零即析构 `T`；`weak_rc` 与 `strong_rc` 均归零才释放整块——破除跨线程环引用的依据；
- **谓词**：`shared(mode, weak) T` 归 `SharedValue`（赋值自动 `weak_rc` retain），`Send`/`Sync` 按 §5.1 判定；与 `gc(weak) T` 不同，跨线程合法、计数原子；
- 升级成功后的 `shared(mode) T` 照常受 Mode 约束（读写须经 `read` / `write` / `lock`）。

---

## 7. `std.fiber` 与 `std.thread` 子域

### 7.1 模块谱系与原子类型统一（L1）

| 模块 | 内容 |
| :--- | :--- |
| `std.fiber.channel` | 有界通道两种，`RawBuf` 环形缓冲，`invariant 0 <= count <= cap`，Closed 禁新 `send`、允许排空：**`Channel<T>`**——`channel<T: Send>(cap: i64) -> (Sender<T>, Receiver<T>)`，`Send(T)` 由泛型约束在实例化处检查（不满足报 `E0704`），两端 `Send`，可跨域；**`LocalChannel<T>`**——`local_channel<T>(cap: i64) -> (LocalSender<T>, LocalReceiver<T>)`，不要求 `Send(T)`，两端为域绑定类型（§5.1），只在同一域内的纤程间使用；**`T` 须 $\lnot\text{IsView}(T)$**（违者 `E0203_VIEW_STRUCT_ESCAPE`，类型实参位置上按值层判定的类型如 `Fiber` 按“可能是视图”处理）；**`T` 须 $\lnot\text{TreeOnly}(T)$**（环形缓冲是计数共享状态，属非树宿主，违者 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`）。两者提供 `async fn send(mut self, own v: T) -> void ! ChannelError`、`async fn recv(mut self) -> T ! ChannelError`、`try_send` / `close` |
| `std.fiber.sync` | `Atomic<F>`（唯一泛型原子原语）、`WaitGroup`（`invariant pending >= 0`）、`AsyncMutex`（Fiber 感知异步锁，§6.3） |
| `std.fiber.parallel` | `par_map` / `par_reduce` / `par_filter_count` 分块并行算子：闭包与元素类型静态要求特征 `Send`，且闭包无未加锁可变混叠（由借用检查承载，无 effect 声明） |
| `std.thread.atomic` | `Atomic<F>` 的类型别名集：`AtomicI64` ≡ `Atomic<i64>` 等；`MemoryOrder`、`CachePadded<T>`、`spin_loop_hint()` |
| `std.thread.os_thread` | `OsThread` / `ThreadBuilder`（栈大小、优先级、`pin_to_core`）/ `ScopedThreadScope` / `ThreadLocal<T>` |
| `std.thread.sync` | `Futex`、`SpinLock<T>`、`OsMutex<T>`（优先级继承）、`OsRwLock<T>`、`OsCondvar`（强制单调时钟）、`OsOnce`、`OsBarrier`；守卫类型全集：`SpinLockGuard<T>` / `OsMutexGuard<T>` / `OsRwLockReadGuard<T>` / `OsRwLockWriteGuard<T>`，**全部标 `@non_suspendable`**；`AsyncMutexGuard<T>` 不标 |
| `std.thread.os_sync` | `OsEvent`（OS 线程 ↔ Fiber Reactor 唤醒桥）、`OsSemaphore` / `NamedSemaphore`、`RobustNamedMutex`（持锁进程崩溃返回 `SyncError.OwnerAbandoned`）、`FileAdvisoryLock` |

**原子类型谱系**：`Atomic<F>` 为唯一泛型原语；`AtomicI64` / `AtomicBool` / `AtomicUsize` 为类型别名；`shared(atomic) T` 为规范形，`shared Atomic<T>` 是其非规范写法（报 `W0302_NONCANONICAL_SHARED`，见 `R02 §8`）。

### 7.2 `FiberLocal<T>` / `@tls static` / `ThreadLocal<T>` 三分对比（L0 / L1；衔接 `R06 §6.3`）

`ThreadLocal<T>` 禁止域绑定类型（`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`）的现行同步基线规则归 **`R06 §6.3`**，存储类别卡片见 `R07 §9` 与 `R07 §11`。本节给出三类局部存储在并发环境中的三分对比与可变全局根访问协议：

| 存储 | 局部性 | 跨 `.await` 借用与并发域限制 |
| :--- | :--- | :--- |
| `ThreadLocal<T>` | OS 线程局部（`__thread` / `FlsAlloc`）；**`T` 不得含任何域绑定类型**（`DomainBound(T)` 为真即报 `E0713`，见 `R06 §6.3`；OS 线程局部与可随 Strand 迁移的堆域不对应） | 仅经非 `async` 闭包 `read` / `write` 访问且返回类型禁视图（`E0709`），借用从结构上无法跨 `.await` |
| `@tls static` | **堆域局部**（随 `JnGcHeapDomain`，`StrandSerial` 迁移时随域走） | `WorkStealing` 中**任何访问**均禁止（worker 无域、无实例）：访问产生推导诊断事实 `AccessDomainLocal`，`spawn_parallel` 投递入口拦截（`E0704`）；`StrandSerial` 中允许 |
| `FiberLocal<T>` | Fiber 控制块内嵌，随纤程迁移执行载体，控制块地址不变（§1.3）；纤程终止时在帧局部之后按初始化逆序析构，逐项封闭（`R13 §10` 第 1 步） | 槽与值跨 `.await` 保持存活，挂起恢复后可重新访问；一次访问内部的借用不能跨 `.await`（访问闭包非 async）。`WorkStealing` 中访问承载 `DomainBound(T)` 的槽产生 `AccessDomainLocal`，`spawn_parallel` 投递入口拦截（变体 `E0704_DOMAIN_LOCAL_SLOT_IN_WORK_STEALING`） |

**可变全局根的访问协议（`R06 §9` `A9`、`A14`、`A15`；存储卡片见 `R07 §9`、`R07 §11`）**：`FiberLocal<T>` 与 `ThreadLocal<T>` 均采用“键 + 每载体一个槽”模式：

```jenny_decl fragment
pub struct FiberLocal<T> {
    // 编译期键描述符，内部表示属实现；可放全局 static。ThreadLocal<T> 同形
}
impl<T> FiberLocal<T> {
    pub fn define(init: fn() -> T) -> FiberLocal<T>         // 不构造 T、不执行 init、不分配槽
    pub fn read<R>(self, f: fn(T) -> R) -> R                // 在当前 Fiber 的槽上只读执行；R 不得为视图
    pub fn write<R>(self, f: fn(mut T) -> R) -> R           // 在当前 Fiber 的槽上独占执行；R 不得为视图
}
```

声明写 `static REQUEST: FiberLocal<RequestContext> = FiberLocal.define(fn() -> RequestContext { … })`（类型实参只写在声明处）。

1. **槽状态**：`Uninitialized → Initializing → Alive → Sealed`。首次访问在当前载体上执行 `init`（非 async、无捕获、无错误通道，`init` 内不得访问任何 `FiberLocal`）；`Sealed` 后的访问报 `DOMAIN_SEALED_ACCESS`；纤程（线程）终止时在帧局部之后按初始化逆序逐项封闭并析构；
2. **访问区间**：一次 `read` / `write` 建立对槽的只读 / 独占借用，闭包正常或错误退出即结束，不留 guard；访问闭包非 async，返回类型 `R` 须 $\lnot\text{IsView}(R)$（违者 `E0709`）；
3. **同键重入**（混合取向，与 `R07 §12` 消除规则同构）：
   - **E-1′** 每次进入 `read` / `write` 都检查槽的访问状态，永不消除；
   - **E-2′** 访问可以不在槽上登记，当且仅当其闭包体内（经摘要传递地）没有间接调用，且没有访问任何可能等于该键的键（静态键按身份比较；以值传入的键只可能等于同类型的键）；
   - **E-3′** 摘要证明存在冲突的同键嵌套（`read` 内 `write`、`write` 内任意访问）时编译期拒绝，报 `E0714_LOCAL_SLOT_SAME_KEY_REENTRY`；判不了的由 E-1′ 在触及槽内值之前报可恢复级故障 `RUNTIME_BORROW_VIOLATION`；
4. **谓词**：键本身满足 `Send ∧ Sync`（发往别处只表示“访问接收方自己的槽”）；`ThreadLocal<T>` 的 `T` 不得 `DomainBound`（`E0713`）；访问闭包为非 `async` 且返回禁视图（`E0709`），借用不能跨 `.await`。

---

## 8. 同步三层诊断架构

死锁与挂起点安全采用三层递进诊断体系（而非全量静态硬拒）；全层输出走 `--ai-json` 结构化格式，供 AI 修复闭环消费（总纲衔接见 `R06 §6`）。

### 8.1 第一层：编译期持锁区间分析（L0）

编译器对每个 `async fn` 做持锁区间（lock-held interval）分析：区间包括 `@non_suspendable` 守卫的活跃区间与 §6.2 的临界区闭包体。`NonSuspendable(τ)` 结构归纳：任一字段或闭包捕获项满足则整体满足（禁止包一层结构体绕过）。

| 诊断码 | 级别 | 规则 |
| :--- | :--- | :--- |
| `E0705_LOCK_ACROSS_AWAIT` | **错误**（静态可确定） | ① `@non_suspendable` 守卫（含 `NonSuspendable` 复合）跨越 `.await`；② 临界区闭包体内出现 `.await`——闭包函数种类必须为非 async，`lock` / `read` / `write` 形参类型静态拒绝 async 闭包（函数种类判定，无歧义）。需要异步临界区改用 `AsyncMutex.lock().await` |
| `E0707_REENTRANT_LOCK_ACQUIRE` | **错误**（静态可证明同一锁对象时） | 同调用链对静态可判别的同一锁对象未释放重入；**含 `RwLock` 读→写升级**（读闭包内对同一 `RwLock` 发起 `write`） |
| `W0708_NESTED_LOCK_WITHOUT_TOTAL_ORDER` | **结构化警告** | 持锁区间内静态可见地获取另一把锁，且未使用 `lock_pair` / `lock_all`、双方均未声明 `LockLevel`；诊断输出挂起点与潜在死锁点的位置、涉及锁对象与建议（绑定层级或改用全序获取） |

别名等静态不可判定的情形不强行报错，转入第二、三层；`E0707` 静态看不到的别名重入由 §8.4 等待图第一步（`owner == Self` 自闭合）兜底为 `SyncError.DeadlockCycleDetected`。

### 8.2 `mask [Lock]`：推导制下的诚实防火墙（L0）

- effect 标签 `Lock`（随本卷回归的第 7 个可消解标签）：
  - **产生**：锁守卫、信号量许可或临界区借用（§6.2）的动态区间**未在函数内闭合**——函数返回或外存了它们；正常“内部加锁、返回前释放”的函数推导集不含 `Lock`，语义上不传染；
  - **残留处置**：残留的 `Lock` 是**推导诊断事实**（同 `AllocNative`，`R04 §5`），不进 grant、不触发 `E0204`；
- **`mask [Lock]` 的用途**：显式圈定“本作用域内部消化了同步操作”并接受两道强制校验：
  1. **`E0709_MASKED_LOCK_ESCAPE`**：任何未释放的锁守卫、信号量许可或**临界区借用**（§6.2）严禁逃逸出 `mask [Lock]` 作用域（函数级或块级）；
  2. **`spindle audit` 审计信号**：全仓 `mask [Lock]` / `mask [Unsafe]` / `mask [AllocNative]` 汇总为结构化审计信号，区分 `SAFE_LEAF_CRITICAL_SECTION` 与持锁调外部接口的 `W0710_EXTERNAL_CALL_UNDER_MASKED_LOCK`；
- 抽象 `trait` 接口因此永远不需要为同步实现细节标注任何 effect 信息，实现方可自由加锁。

### 8.3 第二层：`DeterministicSim` 确定性调度枚举（L1 工具层 / L2 覆盖度目标）

- `DispatchMode.DeterministicSim`（§2.1）在虚拟单调时钟上**枚举交织调度**，搜索死锁/活锁反例；发现反例时输出**可复现可回放的调度序列**（种子 + 决策点轨迹），经 `--ai-json` 输出；
- 锁（含 `AsyncMutex`）在其中退化为无竞争快路径建模，争用即确定性报 `SyncError.DeadlockCycleDetected`；真实宿主副作用静态或入队禁止（§2.1），保证枚举空间有限可控；
- **全体阻塞判据**：枚举中出现“所有纤程都在等待、无就绪任务、无未到期定时器”的状态即报死锁，附各纤程的等待点——覆盖经 `join`、通道、`CompletionFuture` 与锁混合形成的环（生产等待图表示不了这类环，§8.4 第 4 条）；
- 枚举的覆盖率与状态爆炸控制（部分序约减等）为 **L2 目标值（待实测）**，规范只承诺反例的确定性与可回放性。

### 8.4 第三层：生产运行期等待图 + 诊断转储（L1）

快路径零额外开销、慢路径低开销零堆分配的实时死锁环检测兜底。

**节点**：

- **OS 线程节点**：`Mutex` 类阻塞锁（`shared(mutex)`、`OsMutex`、`SpinLock` 等）的持有者与等待者；登记槽在线程局部，锁记录持有线程；
- **纤程节点**：`AsyncMutex` 的持有者与等待者；登记在纤程控制块，锁记录持有纤程；
- **遍历**：纤程节点经所等 `AsyncMutex` 到其持有纤程；持有纤程正在某线程上运行且该线程阻塞于 `Mutex` 类锁时，转入该线程节点；线程节点不会再转回纤程节点（持 `Mutex` 类锁的纤程不能挂起，`E0705`），链形为“纤程* 线程*”，出度仍 $\le 1$。

1. **无争用快路径**：CAS 直接成功并写持有者（线程或纤程），零额外指令；
2. **争用慢路径**（`Mutex` 类锁进入 `Futex.wait` 前、`AsyncMutex` 入等待队列前）：在本节点登记 `waiting_for = target_lock` 后沿指针链遍历至深度 `D = 16`；
3. **检测到闭合环时**：中止等待返回 `SyncError.DeadlockCycleDetected`，环路各节点符号与行号写入 `ErrorTrace` 并产出**诊断转储**（`--ai-json`：节点、持锁栈、等待链）；
4. **能力边界**：
   - 覆盖 `Mutex` 类锁与 `AsyncMutex` 之间的环；`RwLock` 多读者所有者集合不可表示——读→写升级由 `E0707` 静态拦截（§8.1），其余 `RwLock` 环靠 `LockLevel` 预防；
   - 经非锁等待（`CompletionFuture` / 通道 / `join`）形成的环**不在生产层检测范围**（等待多个子任务时出度 $> 1$，不可表示），由 §8.3 仿真层的全体阻塞判据检测；
   - 链长超过 `D = 16`：返回 `SyncError.DeadlockSuspected` 并继续等待（附转储）；遍历使用 `acquire` 读并在报告前二次确认，避免并发遍历误报。

---

## 9. 诊断码与错误总表

以下为本卷涉及的并发专属编译期诊断码与运行期错误索引；码号与全名单一真值源以 [`R15`](../reference/15_diagnostics_registry.md) 为准。

| 码 / 错误 | 层 | 级别 | 含义 |
| :--- | :--- | :--- | :--- |
| `E0701_AWAIT_OUTSIDE_ASYNC` | 编译期 | 错误 | 非 `async fn` 中使用 `.await` |
| `E0703_REENTRANT_BLOCK_ON` | 编译期 / 运行期 | 错误 / `TaskError.ReentrantBlockOn` | Continuation 内重入 `block_on` |
| `E0704_CROSS_DOMAIN_SEND` | 编译期 | 错误 | 跨 `JnGcHeapDomain` 传递 `!Send` 数据；`static` 分流违规；`WorkStealing` 中访问域绑定槽（变体 `E0704_DOMAIN_LOCAL_SLOT_IN_WORK_STEALING`，§7.2）；推导集含经擦除载体并入的域局部事实（§2.3） |
| `E0705_LOCK_ACROSS_AWAIT` | 编译期 | 错误 | `@non_suspendable` 守卫跨 `.await`；临界区闭包体内 `.await` |
| `E0707_REENTRANT_LOCK_ACQUIRE` | 编译期 | 错误 | 静态可证的同锁重入 / `RwLock` 读→写升级 |
| `W0708_NESTED_LOCK_WITHOUT_TOTAL_ORDER` | 编译期 | 结构化警告 | 嵌套加锁未走全序获取且未声明层级 |
| `E0709_MASKED_LOCK_ESCAPE` | 编译期 | 错误 | 锁守卫 / 信号量许可 / 临界区借用逃逸出 `mask [Lock]` 或临界区 |
| `W0710_EXTERNAL_CALL_UNDER_MASKED_LOCK` | 审计 | 结构化警告 | 持锁区间调用外部接口（`spindle audit` 信号） |
| `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL` | 编译期 | 错误 | `ThreadLocal<T>` 含域绑定类型（基础规则见 `R06 §6.3`） |
| `E0714_LOCAL_SLOT_SAME_KEY_REENTRY` | 编译期 | 错误 | 摘要可证的 `FiberLocal` / `ThreadLocal` 同键冲突嵌套访问（§7.2） |
| `SyncError.{AliasedSameLock, LockOrderViolation, DeadlockCycleDetected, DeadlockSuspected, OwnerAbandoned, Poisoned}` | 运行期 | 错误值 | §6 / §8.4 / §11 |
| `TaskError.{AlreadyCompleted, CompletionAbandoned, ReentrantBlockOn, DeadlineExceeded, Cancelled, ContextClosed, NoContext, SimForbiddenEffect, NoPool, Faulted}` | 运行期 | 错误值 | §2.3 / §3 / §4 / §11 |

---

## 10. 规范性正反例语料

```jenny
// 正例 1：结构化并发 + own 移交 + 显式捕获
async fn process_one(own pkt: heap Packet) -> void ! AnyError {
    var slot: heap? Packet = own pkt
    fiber.scope(fn[mut slot](mut s: FiberScope) -> void ! AnyError {
        if slot.take() is some(own p) {      // UniqueMove 载荷须 own 才可移交（R08 §4.3）
            s.spawn_parallel(fn[own p]() -> void ! AnyError { finish(own p) })?
        }
    }).await?
    return
}

// 正例 2：临界区内取拥有型值出锁（§6.2）
pub fn balance_of(acct: shared(mutex) Account) -> i64 ! SyncError {
    return acct.lock(fn(a: Account) -> i64 { return a.balance })?
}

// 反例 1：临界区视图逃逸（E0709）
pub fn peek_name(acct: shared(mutex) Account) -> str ! SyncError {
    return acct.lock(fn(a: Account) -> str {
        return a.name.as_str()      // 拒：临界区借用绑定不计入视图源，R 必须 ¬IsView
    })?
}

// 反例 2：托管对象跨域投递（E0704）
async fn leak(own node: gc Node) -> void ! AnyError {
    var slot: gc? Node = own node
    fiber.scope(fn[mut slot](mut s: FiberScope) -> void ! AnyError {
        if slot.take() is some(n) {
            s.spawn_parallel(fn[own n]() -> void ! AnyError { inspect(n) })?    // 拒：own 捕获 gc Node 为 !Send
        }
    }).await?
    return
}

// 反例 3：视图跨挂起点期间改写来源（E0202；视图跨挂起点本身合法）
async fn bad_view() -> i64 {
    var tag: String = String.from_str("abc") // 帧内的 String 局部，v 存活期间被冻结
    val v: str = tag.as_str()
    io.tick().await                          // v 跨越挂起点：合法（帧与字符地址不变）
    tag = String.from_str("xyz")             // 拒：E0202，v 存活期间改写来源
    return v.len()
}

// 反例 4：模块级可变 static 未分流（E0704）
static cache: HashMap<i64, i64> = HashMap.new() // 拒：全局 static 仅允许 shared(mode) T 或局部键描述符

// 反例 5：静态不可判定的嵌套加锁 → W0708 结构化警告（非错误）
fn nested(a: shared(mutex) Account, b: shared(mutex) Account) -> void ! SyncError {
    a.lock(fn[b](mut x: Account) -> void {
        b.lock(fn(x2: Account) -> void { return }) catch { return }   // W0708：建议 lock_pair 或 LockLevel
    })?
    return
}
```

---

## 11. 故障隔离与监督（L0）

故障分级见 `R04 §6`；本节定义生产配置（`panic = contain`）下可恢复故障的处置。

### 11.1 依据

故障都在破坏之前检测到（`R04 §6`），故障发生时内存完好，不可信的只是故障代码正在修改的数据。堆域独占全部 `!Send` 状态，跨域只经 `Send` 值的 `own` 移交（`R06 §6.1`），因此丢弃整个故障域后，其他域能看到的不一致只剩故障时被它以写方式持有的 `shared` 值——由 §11.4 的锁中毒覆盖。

**不提供函数级捕获**：故障不能在故障域内部被吞掉，只能由域外的监督者观察；捕获者与故障代码同域时会看到不变式已破的数据。

### 11.2 隔离单元

1. **有堆域的上下文**（`ThreadPinned` / `StrandSerial` / `DeterministicSim` 的一个 `SyncContext`）：域内任一纤程发生可恢复故障，整个上下文被拆除；
2. **WorkStealing 任务**：没有堆域，单个任务即一个单元；
3. **不按单个纤程隔离**：同域纤程共享 `gc` 对象、句柄等 `!Send` 状态，一个纤程故障时其他纤程可能看到修改到一半的数据。需要“一个请求故障不影响其他请求”的服务，按请求或会话开 `StrandSerial` 上下文；
4. **根域**（进程入口所在的上下文）与单域程序没有外层单元：可恢复故障按致命处置（`R04 §6`）。

### 11.3 拆除顺序

1. **展开故障纤程**：从故障点起，同步调用链上各帧按 LIFO 运行 `NeedsDrop` 局部的析构，与 `return` 路径逐字一致（`R08 §3.2`）；guard 析构照常解锁计数；**展开经过活跃的 `fiber.scope` 调用时，先取消它的全部子任务并等待其终止，再继续析构父帧局部**——与 §1.4 `(a′)` 同一规则，否则投到其他线程、只读借用父帧的子任务会读到已析构的局部；实现为表驱动展开，正常路径不执行额外指令，展开表的体积代价为**目标值（待实测）**；
2. **拆除域内其余纤程**：按 §1.4 取消协议的 `(a)`–`(c)` 执行，状态记为“故障拆除”，纤程按结构化父子次序终止——子任务先于父帧析构局部（§1.4 `(a′)`）；没有写回步骤（`mut` 实参是原地借用，§1.3）；
3. **销毁域**：按 **`R13 §10` 域结束协议** 执行：处理句柄表 → 封闭前后备追踪 → 逐项封闭并析构 `@tls static` → 撤销根 → **封闭域入口** → 最终清扫 → 排空待归还队列 → 清空元数据（含 `ArenaTable`）；
4. **拆除中再次故障**（如析构中发生故障）：原本属于可恢复级的故障升格为致命级 `FAULT_DURING_TEARDOWN`，终止进程，诊断记录原故障名；自身已是致命级的故障照报原名，轻微级故障仍只记录（`R04 §6`）；
5. **WorkStealing 任务**：只做第 1 步，随后按 §11.4 通知等待端；
6. **续点（`R06 §9` `A13`）**：本节与 `R13 §10` 的清理按三层续点推进——阶段 → 工作项 → 字段展开。首次可恢复级故障完成当前项后继续其余项，已完成的清理项不重做、未完成的不跳过；再次故障按第 4 步升格为致命；致命终止时未完成的项按确定规则保留并记录诊断，不宣称全部完成语义清理或全部归还内存；
7. **正常结束转拆除**：域正常结束（`R13 §10`）的任一步发生可恢复级故障时，从该点起按本节第 2–4 步继续拆除剩余部分（已完成的步骤不重做），并按 §11.4 向监督者报告；根域与单域程序没有外层监督者，按致命处置（§11.2 第 4 条）。

### 11.4 对外可见的结果

- **等待端**：故障单元投递出去或正在等待的 `CompletionFuture` 得到 `TaskError.Faulted`（携带故障名与诊断事件编号）；`fiber.scope` 的子任务（`spawn_parallel` 投到另一单元时）故障按“首个错误胜出”回传父作用域（§4 规则 6），父作用域所在的单元不受影响；
- **通道**：故障单元持有的发送端随拆除析构，接收方按通道关闭处理（§7.1 现行语义）；
- **锁中毒**：写锁或互斥锁在**故障展开路径上**被释放时（闭包式 API 的临界区内发生故障，或守卫在展开中析构），所保护的值置为中毒——覆盖 `shared(rwlock)` / `shared(mutex)`、`AsyncMutex`，以及 `std.thread.sync` 的 `OsMutex` / `OsRwLock` / `SpinLock`。之后的获取返回 `SyncError.Poisoned`（`shared` 经 §6.3 的 `R ! (E | SyncError)`，`AsyncMutex.lock` 经其 `! SyncError`）；`clear_poison()` 显式清除后恢复使用。`shared(readonly)`、读锁、`shared(atomic)` 与 `Atomic<F>` 不中毒（故障方没有修改它们）；
- **完成信源对**：故障单元持有的生产端 `CompletionSender` 随拆除析构，等待端按现行规则得到 `TaskError.CompletionAbandoned`；
- **诊断事件**：与开发配置终止时输出的内容相同（故障名、级别、逻辑点位、`ErrorTrace`、单元标识），交给监督者而不是写到标准错误后退出。

### 11.5 监督策略

创建上下文时可指定故障策略：

| 策略 | 处置 |
| :--- | :--- |
| `Restart` | 拆除后重建上下文，重新投递入口任务 |
| `Escalate`（默认） | 把故障作为可恢复故障上报给创建者所在的单元；层层上报到根域，根域按致命处置 |
| `Abort` | 终止进程 |

API 形态（策略参数的位置、入口任务的定义、重启频率限制）另出提案，见附录 A 第 2 条。

### 11.6 构建配置与生效范围

- `panic = abort`：开发构建默认；可恢复故障第一现场终止进程（最快定位）；
- `panic = contain`：发布构建默认，可在项目配置中改为 `abort`；按本节隔离；
- 单域同步程序只有根域，`contain` 下可恢复故障仍终止进程；编译器先行生成展开表、支持配置开关，并在 `contain` 下输出完整诊断后终止，保证开关与诊断格式先行稳定。

---

## 附录 A：待裁定清单

1. **实测项（`DeterministicSim` 枚举控制）**：`DeterministicSim` 枚举的状态爆炸控制策略（部分序约减、深度上限）与覆盖率指标，留待原型实测（§8.3）。
2. **监督策略 API 形态（§11.5）**：策略参数在上下文创建处的位置、`Restart` 的入口任务定义与重启频率限制，另出提案细化。

---

## 附录 B：升格前置条件（`v0.4`）

1. `v0.2` 同步语言基线、C99 原生后端与 `libjenny_rt` 基础运行期库闭环；
2. 托管堆单线程主体（`R13`）及运行期微原型验证通过——本卷 §1.2 / §1.4 / §1.5 / §1.6 的帧根枚举与取消协议以其为前置；
3. 本卷并发场景复验通过（覆盖四种 `SyncContext` × §5.1 合法性矩阵、§1.4 两阶段取消含 `CompletionFuture` 注销、§8.1 四类同步攻击拦截、§6.2 临界区借用与 `R08 §4` 合并推演，准出 0 个严重缺陷）；
4. `R03` 特征约束与 `JnTypeDict` 静态 `Send`/`Sync` 接口就绪。
