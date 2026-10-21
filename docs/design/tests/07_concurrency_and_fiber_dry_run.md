# 全量语言规范推演 · Step 3：并发模型、免 `Pin` 异步状态机、`Shared<T, Mode>` 与防死锁（分卷 07 + 形式化规范 §7）纸面推演报告

> **推演方法**：同 Step 1 / Step 2，按“场景构造 → 逐语句降级推演 → 跨卷规则碰撞 → 缺陷收敛闭环”四步走。
> **推演基线**：HEAD = `3fca840`，外加 Step 1 报告（[`02_03_types_and_control_flow_dry_run.md`](./02_03_types_and_control_flow_dry_run.md)）与 Step 2 报告（[`04_05_traits_errors_effects_dry_run.md`](./04_05_traits_errors_effects_dry_run.md)）。其中 S1-GAP-3（借用绑定）、S2-GAP-2（`ErrorPayloadScratch` 槽位协议）、S2-GAP-8（错误载荷跨堆域）三项的裁定会直接影响本步的若干结论，见 §4。
> **覆盖范围**：[分卷 07](../design/specs/07_concurrency_and_fiber.md)（281 行全量）、[形式化规范](../design/specs/JENNY_FORMAL_SPEC_v2.0.md) §7（兼及 §3.4 五态特征、§4.1–§4.5、§5.2、§8 ABI、§9 Stage 7 诊断码）。跨卷碰撞查了 [分卷 01](../design/specs/01_memory_and_ownership.md) §5.4 / §6.3.6 / §6.4、[分卷 16](../design/specs/16_immix_gc_and_managed_heap_architecture.md) §1.2 / 操作 1–3 / §4.3、[分卷 03](../design/specs/03_syntax_and_control_flow.md) §4.3、[分卷 05](../design/specs/05_errors_and_effects.md) §3.2 / §4 / §6，另对 [分卷 00](../design/specs/00_index_and_overview.md) 与 [分卷 14](../design/specs/14_compiler_architecture_and_design.md) 做了诊断码级清扫。
> **严重度约定**：🔴 致命 / 🟠 高危 / 🟡 中低危，含义同 Step 1。凡规范未写、本报告也不替它裁定的地方，一律标为“**待决问题**”。

---

## 0. 核验通过项与旧版残留清扫

| 核验点 | 方法 | 结果 |
| :--- | :--- | :--- |
| `__state` 编码（`0` 初始 / `1..k` 挂起点 / `-1` 完成 / `-2` 取消） | 07 §1.2.1 ↔ 形式化 §7.1 `state_idx = 1..K` | ✅ 一致 |
| 帧内复合根改嫁协议 `jn_gc_relocate_composite_root` | 07 §1.2.2 ↔ 形式化 §7.1 ↔ 16 操作 1 第 2 类 ↔ 01 §6.4 第 2 类，四卷逐句比对；并核对 16 §2.1 C 代码中 `prev == NULL` 时改写链表头的分支 | ✅ 四卷一致，C 代码对“节点是链表头”的情形处理正确；`StrandSerial` 迁移线程时 `tls_gc_domain` 已随域切换（16 §1.2），改嫁写入的是正确的域 |
| `E0704` 静态规则文本 | 07 §3 表第 4 行 ↔ 16 §1.2 ↔ 01 §6.4 末条 ↔ 形式化 §3.4 第 5 条 / §9 | ✅ 规则文本四卷一致：`^T`、`weak ^T`、`ContainsManaged(T)` 一律 `!Send`；全局 `static` 只许常量或 `Shared<T, Mode>`；托管静态根必须 `@tls static`。（规则能不能执行是另一回事，见 S3-GAP-1） |
| `weak ^T` 的 `!Send` | 形式化 §3.4 第 1 条注 ↔ 16 §1.2 | ✅ 一致：虽属 `TrivialCopy`，但 `{handle_idx, gen}` 索引的是当前域的句柄池 |
| `Shared<T, Mode>` 物理布局与前置条件 | 07 §3 / §5.2 ↔ 01 §6.3.6 ↔ 形式化 §3.4 第 2 条 / §8 | ✅ 一致：8B 句柄，原生堆单次分配 `[strong_rc:u32 \| weak_rc:u32 \| sync_word \| T]`，`Shared<T,M>?` 用 `0x0` 空位，要求 `¬ContainsManaged(T)`，满足 `SharedValue + Send + Sync` |
| Retain-Before-Publish 发布序 | 形式化 §3.4 第 2 条 ↔ 02 §2.2 | ✅ 一致（Step 1 已核） |
| `*in(local) T` 禁止跨 `.await` | 形式化 §4.4 `E0209` ↔ 01 §5.3 `W0210`（“不跨 `.await`”） | ✅ 一致 |
| `@tls static` 永生根的对称短路 | 16 操作 2 第 3 条 ↔ 16 §2.1 `jn_gc_handle_retain` ↔ 01 §6.4 | ✅ 一致 |
| 同锁重入的运行期兜底 | 07 §6.3 等待图：自身 → 锁 → `owner == Self`，第 1 步即闭环 | ✅ 静态 `E0707` 看不到别名（例如 `val b = acct` 之后再锁 `b`）时，运行期返回 `SyncError.DeadlockCycleDetected`，不会永久挂起。前提是同一把锁的重入必定走慢路径，见 §3.2 |
| `async fn` / `Pin<&mut Self>` / `&mut` / `let` 残留 | 在 07、形式化、16 中检索 | ✅ 全部只出现在 Rust 对照段（07 §1.2.2）或禁用清单（形式化 §1.2 / §9 `E0101`/`E0102`）里，是否定语境 |
| `Option<T>` / `Result<T, E>` 残留 | 同上 | ⚠️ 16 §3（第 408 行）的追踪描述仍写“`pub enum` / `Option<T>` / `Result<T, E>`”，按 `E0107` 应改为 `T?` / `T ! E`，见 **S3-GAP-25** |
| 诊断码段的完整性 | 07 §6.1 标题、形式化 §9 Stage 7、14 `deadlock_checker.ts`、路线图 Step 3 | ❌ 不自洽：路线图写 `E0705`–`E0709`，14 写 `E0705-E0708`，07 与形式化 §9 都**没有 `E0708`**，`E0708` 在全部规范里只在 14 第 129 行出现过一次（码号挂着，规则没有），见 **S3-GAP-18** |

---

## 1. 场景一：四种 `SyncContext` 下的 `Send`/`Sync` 与堆域边界（`E0704`）

### 1.1 合法性矩阵（逐格推演）

依据：07 §2.1 / §3 表、16 §1.2、形式化 §3.4 / §9。✅ 表示规范明文允许，❌ 表示明文禁止（括号内为诊断码），❓ 表示规范没写。

| 实体 \ 上下文 | `ThreadPinned` | `StrandSerial` | `WorkStealing` | `DeterministicSim` | 跨域传递（通道 / `spawn` 捕获 / `post`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `^T` | ✅ 本线程私有域 | ✅ Strand 私有域，换 OS 线程时 `tls_gc_domain` 跟着切换（16 §1.2） | ❌ 禁止捕获（07 §2.1，`E0704`）；fiber 体内**临时分配** ❓（S3-GAP-2） | ❓（S3-GAP-5） | ❌ `E0704`，但条文只写了“跨 `WorkStealing` 线程发送”；`ThreadPinned` → 另一个 `ThreadPinned`/`StrandSerial` 的跨域传递 ❓（S3-GAP-1） |
| `weak ^T` | ✅ | ✅ | ❌ `E0704` | ❓ | ❌ `E0704` |
| `*T`（`¬ContainsManaged`） | ✅ | ✅ | ✅ `Send`，经 `own` 移交（07 §3） | ❓ | ✅ `own` 移交 |
| `*T`（`ContainsManaged`，如 `*BoxWithGc`） | ✅ | ✅ | ❌ `E0704` | ❓ | ❌ |
| `Shared<T, Mode>` | ✅ | ✅ | ✅ `Send + Sync` | ❓（单步仿真里锁的语义） | ✅（Retain-Before-Publish） |
| `String` | ✅ | ✅ | ✅（02 §2.2 `Send + Sync`） | ✅（不依赖堆域） | ✅ |
| `@tls static`（含 `^T`） | ✅ 每线程一份 | ✅ **每个域一份**：按 16 §1.2，实例跟 `JnGcHeapDomain` 走，不跟 OS 线程走 | ❓ worker 线程有没有域，规范没写（S3-GAP-2）；跨 `.await` 借用 ❌ `E0706` | ❓ | 不适用 |
| 全局 `static` | 只许常量或 `Shared<T,M>`；`^T` / `weak ^T` / `ContainsManaged` / 裸 `*T` / 未包装的可变容器 ❌ `E0704`（16 §1.2，四种上下文都一样） | 同左 | 同左 | 同左 | — |
| `ThreadLocal<T>`（OS 级 TLS，07 §5.1） | ✅ | ⚠️ Strand 会换 OS 线程，但 `E0706` 只管 `WorkStealing`（S3-GAP-3） | ❌ `E0706`（跨 `.await`） | ❓ | — |
| 捕获了 `^T` 的 `*fn` / 擦除成 `*dyn Trait` 的 `ContainsManaged` 值 | ✅ | ✅ | ❓ 擦除之后无从判定；而形式化 §4.5.2 明文写 `*fn`“允许……跨线程移交”（S3-GAP-1） | ❓ | ❌（E0704 的本意）/ ✅（§4.5.2 的字面），两卷冲突 |

**推演结论**：从 16 §1.2 可以推出，“合法”与否其实不取决于上下文的**种类**，而取决于**发出方堆域与接收方堆域是否同一个**：`ThreadPinned` 线程 A 里的 `^T` 交给 `ThreadPinned` 线程 B，和交给 `WorkStealing` 池同样是跨域 UAF。现行条文却按种类写成“禁止跨 `WorkStealing`”。另外，矩阵中有 12 格是 ❓（其中 `DeterministicSim` 一列占 8 格）。

### 1.2 🔴 致命发现：`Send`/`Sync` 没有合成规则，`E0704` 也没有静态执行点（S3-GAP-1）

**碰撞点一：`Send`/`Sync` 不在五态特征里，擦除类型无法判定**
- 形式化 §3.4 自称“编译器内建内存**五态**合成特征”，列出的是 `TrivialCopy` / `SharedValue` / `UniqueMove` / `NeedsDrop` / `GcTrace`。`Send`/`Sync` 只以结论形式散见于第 1、2、5 条的注释（“一律推导为 `!Send` 且 `!Sync`”），**没有结构归纳规则**。07 §3 说“编译器通过自动合成的并发标记特征（`Send` / `Sync`）”，可合成规则本身并不存在；
- 形式化 §4.5.2 原文：“**独占堆/区域闭包 `*fn[own p, copy k](A) -> B`** ……允许包含 `own p`（将 $\text{NeedsDrop}$ 所有权零拷贝移入闭包环境……），对创建栈帧 100% 零依赖，**允许 `return` 逃逸或跨线程移交**”。`^T` 满足 `SharedValue`，因此满足 `NeedsDrop`。按字面推演：

```jenny
pub fn leak_across_domain(own node: ^Node) -> void
    effects [Parallel]
{
    val cb = *fn[own node]() -> void {
        node.hits += 1          // 在另一条 OS 线程上解引用 4B JnGcHandle
        return
    }
    thread::spawn(own cb)       // 03 §4.3：thread::spawn 形参为 own f: *fn
    return
}
```

  `cb` 的静态类型是 `*fn() -> void`（24B `{env, call, drop_fn}`，形式化 §8），捕获内容已被擦除。`thread::spawn` 的形参签名里看不到 `^Node`，`E0704` 的判定条件“`ContainsManaged(T)`”对 `*fn` 没有定义。新线程上 `jn_gc_slot(h)` 查的是**新线程的 `tls_gc_domain`**（16 §2.1），也就是拿别人的句柄号查自己的池，结果是跨域 UAF；`node` 的 `root_rc--` 还会写到错误的池里；
- `*dyn Trait` 有同样的问题：`ContainsManaged` 的具体类型擦除成 `*dyn Trait` 以后，`Send` 判定无从下手。Step 2 的 S2-GAP-6（Debug 字典传递）还会把这个问题带进泛型：同一份机器码里，`T` 的 `Send` 性只能作为静态约束来检查，不能放进字典在运行期判断。

**碰撞点二：`SyncContext` 是运行期枚举值，静态检查不知道 fiber 会被投到哪个上下文**
- 07 §2.1 用 `DispatchMode` 枚举区分四种模式，不变式写的是 `invariant (self.mode == DispatchMode.WorkStealing) || (...)`，模式是**运行期字段**；
- `E0704` 的触发条件是“跨 `WorkStealing` 线程发送”（形式化 §9），而 07 §2.1 又允许 `ThreadPinned` / `StrandSerial` 运行 `!Send` 协程。于是同一个 `effects [Async]` 函数降级成 `<Fn>_Frame` 时，编译器并不知道它将来会被 `post` 到哪个上下文；
- 全规范没有给出 `spawn` / `post_continuation` / `FiberScope.spawn` 的类型签名（07 §3 只有一句 `s.spawn(fn[own ptr] ...)`）。没有签名，“`WorkStealing` 只收 `Send` 协程”就落不到任何一个静态检查点上；
- 16 操作 1 第 2 类的括注“`ContainsManaged` 局部变量作为 `!Send` 仅允许在 `ThreadPinned` 或**同一** `StrandSerial` 堆域内恢复”说明作者意识到了“同域”约束，但这句话只出现在 GC 卷的括注里，07 / 形式化 §7 / §9 都没有。

**后果**：数据竞争自由（07 §3 标题自称“100% 静态拦截一切数据竞争”）在最核心的一环上无规可依；擦除通道（`*fn` / `*dyn`）还是规范**明文放行**的。

**修复（S3-PATCH-1）**：
1. 形式化 §3.4 增设第 6、7 条合成特征 $\text{Send}(\tau)$ / $\text{Sync}(\tau)$ 的结构归纳规则：标量、`literal`、`String`、`Shared<U,M>`、`WeakShared<U,M>` 为 `Send + Sync`；`*U` 当且仅当 `Send(U)`；`^U`、`weak ^U`、`^fn` 恒为 `!Send`；聚合类型当且仅当所有字段都满足。**擦除类型（`*fn`、`*dyn Trait`、`fn`、`dyn Trait`）默认 `!Send`**，只有接收方签名显式声明 `Send` 约束、并且构造点静态验证了全部捕获项 / 具体类型都满足 `Send` 时才放行（约束的具体语法随 04 卷泛型约束文法定，属于**待决问题**）；
2. 形式化 §4.5.2 把“允许 `return` 逃逸或跨线程移交”改为“允许 `return` 逃逸；当且仅当全部捕获项满足 `Send` 时允许跨线程移交（否则报 `E0704`）”；
3. 07 §2 给出类型化的投递入口，例如 `spawn_local`（同域，接受 `!Send`）与 `spawn_parallel`（`WorkStealing`，形参要求 `Send`）两类签名（名称仅为示意），让 `E0704` 在**调用点**按形参约束静态触发，而不是依赖运行期的 `mode` 字段；
4. 形式化 §9 把 `E0704` 的触发条件从“跨 `WorkStealing` 线程发送”改为“**跨 `JnGcHeapDomain` 传递**（含 `ThreadPinned` ↔ `ThreadPinned`、`ThreadPinned` ↔ `StrandSerial`）”，并把 16 操作 1 的“同域恢复”括注提升为 07 §2.1 的正文不变式。

### 1.3 🟠 发现：`WorkStealing` worker 线程有没有 `JnGcHeapDomain`，规范没写（S3-GAP-2）

- 16 §1.2 说域“为单个 **`ThreadPinned` OS 线程**或单个 **`SyncContext.StrandSerial` 逻辑串行域**私有”，没有 `WorkStealing` worker；
- 07 §2.1 只禁止 `WorkStealing` fiber **捕获** `^T`，没有禁止它在体内**分配**。看下面的写法：

```jenny
pub fn ws_task(own data: *Packet) -> i64 ! AnyError
    effects [Async, AllocGC, Net]
{
    val tmp = ^Scratch { size: data.len }   // 不跨 .await 的临时托管对象：分配进哪个域？
    val n = tmp.size
    val sent = net::send(data).await?        // tmp 已死，不进帧
    return n + sent
}
```

  `tmp` 不跨 `.await`，帧依然是 `Send`，所以 `E0704` 不会触发。但 `^Scratch {}` 调用 `jn_immix_alloc` 时 `tls_gc_domain` 指向谁，规范没写。如果 worker 线程没有域，这里就是空指针；如果有，那么 `@tls static` 在 worker 上也会各自懒初始化一份，这又和 16 §1.2“每个 `JnGcHeapDomain` 一份”的表述相连，同样没写。
- **修复（S3-PATCH-2）**：在 16 §1.2 与 07 §2.1 二选一并写死：(a) 每个 `WorkStealing` worker OS 线程持有一个 `ThreadPinned` 式的私有域，fiber 体内允许不跨 `.await` 的 `^T` 临时对象，`@tls static` 按 worker 实例化；(b) 静态禁止 `WorkStealing` 投递的函数在传递闭包中含 `effects [AllocGC]`（借副作用系统实现，零运行期成本）。推荐 (b)，它和“`WorkStealing` 只跑纯原生数据”的设计意图一致。

### 1.4 🟠 发现：`E0706` 的覆盖面三卷不一致，`@tls static` 与 `ThreadLocal<T>` 被混为一谈（S3-GAP-3）

| 出处 | 原文要点 | 覆盖范围 |
| :--- | :--- | :--- |
| 07 §6.1.2 | “禁止在 **`WorkStealing` 纤程**中跨 `.await` 借用 **`ThreadLocal`**” | 只管 `WorkStealing` × OS TLS |
| 16 §1.2 第 2 条 | “禁止在 `WorkStealing` 纤程中持有 **`@tls static`** 借用跨越 `.await`” | 只管 `WorkStealing` × 堆域 TLS |
| 形式化 §7.2.2 | “Fiber 恢复时可能迁移至其他 OS 工作线程，严禁局部 TLS 借用跨越 `.await`” | 所有可能迁移的 fiber × 泛指 TLS |

碰撞推演：
1. 07 §2.1 明写 `StrandSerial`“**可在不同物理线程间整体迁移执行**”。对 `StrandSerial` fiber 来说，`@tls static` 是**域局部**的，随域迁移，跨 `.await` 借用其实安全；而 `ThreadLocal<T>`（07 §5.1，映射到 `__thread` / `FlsAlloc`）是 **OS 线程局部**的，迁移之后借用就指向了别的线程的槽位。按 07 / 16 的文本，后一种情况**不报 `E0706`**；
2. 同一个名字 “TLS” 指着两种语义不同的存储（`@tls static` 是域局部，`ThreadLocal<T>` 是 OS 线程局部），`@tls` 这个修饰符本身也有误导性；
3. 07 §6.1.2 建议的替代品 `FiberLocal<T>` 在全规范只出现这一次，没有任何定义。

**修复（S3-PATCH-3）**：(a) 形式化 §7.2.2 与 07 §6.1.2 统一为：“`ThreadLocal<T>` 的借用禁止在**任何可能迁移 OS 线程的上下文**（`WorkStealing` 与 `StrandSerial`）里跨越 `.await`；`@tls static` 的借用只在 `WorkStealing` 中禁止跨 `.await`（是否随 S3-PATCH-2 方案 (b) 一并取消，待决）”；(b) 16 §1.2 加一句注明 `@tls static` 是“堆域局部”而不是“OS 线程局部”；(c) 在 07 §4 补上 `FiberLocal<T>` 的定义（存储位置：Fiber 控制块；随 `<Fn>_Frame` 迁移）。

### 1.5 🟠 发现：`block_on` / `drain_ready` 的重入破坏 `active_running <= 1`（S3-GAP-4）

07 §2.1.2：“同步入口等待异步任务时，当前线程直接化身事件泵调用 `drain_ready()` 原地消费投递回本上下文的 Continuation”。
- `block_on` 是同步函数，不带 `Async`，所以在任何地方都能调用，**包括正在执行的某个 continuation 的 step 函数内部**；
- 设 `StrandSerial` 上下文 S 中 continuation A 正在运行（`active_running == 1`），A 同步调用了一个内部使用 `block_on` 的库函数，后者等待一个投递到 S 的任务。按原文“原地消费投递回本上下文的 Continuation”，`drain_ready()` 会在 A 的 C 栈之上运行 S 的另一个 continuation B，此时 `active_running == 2`，**直接违反 07 §2.1.2 自己声明的强制不变式**。A 持有的 `^T` 词法根与 B 共享同一个域，没有数据竞争，但“Strand 内串行”的语义没了；如果 B 反过来等待 A 的结果，A 的栈帧压在 B 下面，就形成永久死锁，等待图（只看锁）也察觉不到；
- **修复（S3-PATCH-4）**：07 §2.1.2 增补“`block_on` 禁止在任何 continuation 的执行期内调用：静态上，调用方传递闭包含 `Async` 时拒绝；运行期，检测到当前线程已处于本上下文的 step 期间时返回 `TaskError.ReentrantBlockOn`”。静态部分需要一个“可能阻塞”的副作用标记还是复用 `Sync`，属于**待决问题**。

### 1.6 🟡 发现：`DeterministicSim` 一列几乎全空，全局 `static` 的生命周期没有规定（S3-GAP-5、S3-GAP-6）

- **S3-GAP-5（`DeterministicSim`）**：07 §2.1 只有一句“内置虚拟单调时钟 `virtual_clock_ms` 的确定性单步仿真队列（专用于 `@example` 编译期沙箱与确定性重放测试）”。它有没有 `JnGcHeapDomain`，允不允许 `AllocGC`，在编译期 Meta-VM 里 `Shared<T, Mutex>` 的锁和等待图怎么建模，真实 `IO`/`Net` 被调用时怎么办，都没写（矩阵里该列 8 格全是 ❓）。**修复**：07 §2.1 增补一行规定：`DeterministicSim` 等价于单个 `ThreadPinned` 域加虚拟时钟；`Shared` 锁在其中退化为无竞争快路径（争用即确定性报错 `SyncError.DeadlockCycleDetected`）；真实宿主副作用 `IO | Net | FileSystem | Env | Process` 静态禁止（或者必须经桩替换，待决）。
- **S3-GAP-6（全局 `static Shared<T, M>`）**：16 §1.2 规定全局 `static` 只许常量或 `Shared<T, Mode>`，但 `Shared.new(own *T)` 必须在运行期做原生堆分配。(a) 首次访问时的懒初始化如何保证线程安全（`OsOnce` 语义？），没写；(b) 形式化 §4.2 `E0213` 禁止 `drop` 含 `Sync | IO | ...` 的类型“声明为模块级 `static`”，那么 `static` 里的 `Shared<T, M>`，当 `T` 的 `drop` 带 `IO` 时是否传递性地受 `E0213` 限制，没写；(c) 进程退出时 `static` 是否析构、按什么顺序析构，没写。**修复**：16 §1.2 第 1 条补上这三点（推荐：`OsOnce` 懒初始化；`static` 永不析构，因此 `E0213` 不必传递；文档里显式说明“全局 `Shared` 的 `T::drop` 永不执行”）。

---
## 2. 场景二：`<Fn>_Frame` 跨 `.await` 降级与取消（`ACTION_CANCEL`）

### 2.1 场景构造

构造一个同时持有路线图点名的四类资源的协程：局部 `*T`、`Vec<^Node>`（复合根）、`Shared<T, Mutex>`、`CompletionCell` 等待，外加一个 `String` 和一个 SSO 视图，然后让它在 `fiber::race` 中落败被取消：

```jenny
pub fn sync_account(own acct: Shared<Account, Mutex>, own cell: CompletionCell<i64 ! NetError>) -> i64 ! AnyError
    effects [Async, Sync, Net, AllocNative, AllocGC]
{
    val buf: *Buffer = Buffer.with_capacity(4096)?          // L1：UniqueMove
    var nodes: Vec<^Node> = Vec.new()                         // L2：GcTrace 复合根
    nodes.push(^Node { id: 1 })
    val tag: String = "acct"                                  // L3：SSO（≤15B，0b10 内联态）
    val tag_view: str = tag.as_str()                          // L4：视图，Origin = {tag}
    val n1 = net::fill(mut buf).await?                        // ── 挂起点 1
    val remote = cell.wait().await?                           // ── 挂起点 2（等待端 API 规范未定义，此处为假设）
    val total = acct.lock(fn[copy remote](mut a: Account) -> i64 {
        a.balance += remote
        return a.balance
    })?
    return total + n1 + nodes.len() + tag_view.len()
}

pub fn caller(own acct: Shared<Account, Mutex>, own cell: CompletionCell<i64 ! NetError>) -> i64 ! AnyError
    effects [Async, Sync, Net, AllocNative, AllocGC]
{
    return fiber::race(fast_path(), sync_account(own acct, own cell)).await?
}
```

### 2.2 帧布局降级

按 07 §1.2.1 的活跃变量打包规则和 16 操作 1 第 2 类的复合根规则：

```c
typedef struct sync_account_Frame {
    int32_t            __state;          /* 0 / 1 / 2 / -1 / -2 */
    JnGcCompositeRoot  __frame_gc_root;  /* nodes ∈ GcTrace → 帧内联根节点 */
    JnShared*          acct;             /* own 形参，跨 1、2：SharedValue */
    JnCompletionCell*  cell;             /* own 形参：所有权模型规范未定义（S3-GAP-9） */
    Buffer*            buf;              /* *T；挂起点 1 时正被子帧 mut 借用 */
    JnVec              nodes;            /* Vec<^Node>：元素为 8B 裸指针，root_rc == 0 */
    JnString           tag;              /* 16B；SSO 字节内联在帧内 */
    JnStr              tag_view;         /* {ptr, len}：ptr 指向 &frame->tag.inline_bytes */
    int64_t            n1;               /* 跨挂起点 2 */
    union { net_fill_Frame f1; cell_wait_Frame f2; } __sub;   /* 子任务状态槽：内联还是指针？待决 */
} sync_account_Frame;
```

### 2.3 逐状态取消推演

`fast_path()` 胜出后，`race` 向 `sync_account` 下达 `ACTION_CANCEL`。下表逐状态对比两种析构顺序：一列是形式化 §7.1 的原文顺序（“首先将 `frame.__frame_gc_root` 从 `composite_roots` 摘除并释放活跃直接 `^T` 句柄，随后逆序精确调用活跃局部 `*T` 变量的 `drop(own self)`”），另一列是形式化 §4.2.5 普通作用域退出时的 LIFO 顺序：

| 取消时所处状态 | 活跃的 `NeedsDrop` 槽位 | 按 §7.1 原文实际执行的析构 | 按 §4.2.5 LIFO 应执行的析构 | 差异 |
| :--- | :--- | :--- | :--- | :--- |
| `__state == 1`（在 `net::fill` 挂起） | `__sub.f1`（持有 `mut buf` 借用）、`tag`、`nodes`、`buf`、`cell`、`acct` | ① 摘除根 → ② 直接 `^T`：无 → ③ `buf.drop()` | 先取消子帧 `f1` → `tag` → `nodes`（含元素级联释放）→ `buf` → `cell` → `acct` → 最后摘除根 | 漏了子帧、`tag`、`nodes`、`cell`、`acct`；`buf` 在子帧还借着它的时候就被释放 |
| `__state == 2`（在 `cell` 上挂起） | `__sub.f2`（在 `cell` 上登记了 waiter）、`n1`、`tag`、`nodes`、`buf`、`cell`、`acct` | 同上 | 先注销 waiter / 取消子帧 → …… → `cell` → `acct` | 外加 `cell` 中残留 `waiter_frame_id`（S3-GAP-9） |
| 在 `acct.lock(...)` 闭包内 | — | 闭包同步执行，不是挂起点，取消无法插入 | — | ✅ 前提是闭包不含 `.await`、`lock` 争用时不隐式挂起 fiber（见 S3-GAP-17、S3-GAP-19） |

### 2.4 🔴 致命发现：帧内视图与隐式借用地址打破“免 `Pin` 位置无关”定理（S3-GAP-7）

**定理原文**：形式化 §7.1“得益于第 4 节禁止局部栈变量取址 `&x` 的公理，任何标有 `effects [Async]` 的函数 $f$ 其挂起栈帧 `<f>_Frame` 内部**不包含任何自引用指针（100% 位置无关）**”；07 §1.2.2 的论据是“跨 `.await` 存活的变量要么是纯值……要么是堆指针……要么是**基于相对偏移的视图（`StrSliceView`）**”。

**三条反例，均为现行规则下合法的代码**：
1. **SSO 视图**：上例 L3/L4 中 `tag` 处于 `0b10` 内联态，字节就在帧里（形式化 §8 `String` 行：`inline_bytes[15]`）。`tag.as_str()` 产生的 `str` 按形式化 §8 是 `{ptr: *const u8, len}` 的**绝对指针**，指向 `&frame->tag.inline_bytes`。形式化 §4.3 的五条视图公理里没有一条禁止视图跨 `.await`（`E0209` 只管 `*in(local) T`，`E0706` 只管 TLS）。帧被“队列扩容或槽位间按值 `memcpy` 搬迁”（16 操作 1 第 2 类原文）之后，`tag_view.ptr` 指向已释放的旧帧，这就是 UAF；
2. **局部定长数组切片**：`val arr: [8]i64 = ...; val s: []i64 = arr[0..4]; x.await; s[0]`，情况相同；
3. **隐式取址 ABI**：形式化 §4.1 表规定“$> 16\text{B}$ 栈结构体/`String` 自动传栈槽只读地址 `const T*`”，`mut x: T`“自动传入栈变量可变地址 `T*`”；§8 `String` 行还要求“保证 SSO 栈内地址在调用期与返回期指向调用方原栈槽”。当被调方是 `effects [Async]` 函数时（如上例 `net::fill(mut buf)`：按 §4.1，`mut x: *T` 允许“重指向新堆块”，所以传的是 `buf` 槽位本身的地址；`buf` 换成 `>16B` 的值结构体也一样），被调方子帧里存着一个**指向调用方帧内部的绝对地址**。“语法上禁止 `&x`”并不等于“没有取址”，编译器自己的 ABI 就在隐式取址。另外 07 §1.2.2 引用的 `StrSliceView` 在全部规范中只出现这一次，没有任何定义；
4. 附带的**待决问题**：07 §1.2.1 提到“子任务状态槽”也会打包进帧。如果被 `.await` 的子帧**内联**在父帧里（如上 `__sub`），而子帧自己又含 `__frame_gc_root`，那么父帧搬迁时就要递归改嫁所有嵌套的根节点。16 §2.1 的 `jn_gc_relocate_composite_root` 只修补 `new_frame->__frame_gc_root` 这一个节点，嵌套节点的 `prev/next` 会变成悬垂指针，`composite_roots` 链表因此损坏。

**修复（S3-PATCH-7）**，三选一（推荐 (a)）：
- (a) **视图跨挂起点禁令**：在形式化 §4.3 增加第 6 条公理：凡 $\text{Origin}(v)$ 含帧驻留存储（SSO `String`、`[N]T`、`>16B` 值结构体）的视图 $v$，若 $\text{Live}(v)$ 跨越 `.await`，静态报错（建议新码 `E0712_FRAME_VIEW_ACROSS_AWAIT`）；同时规定 `effects [Async]` 函数的 `T` 形参（`>16B` 或 `String`）与 `mut x: T` 形参一律按值或 `own` 搬进子帧，不传调用方帧地址；
- (b) 规定帧一经首次挂起就固定地址、永不搬迁（这实际上等于承认需要 `Pin`，与 07 的核心卖点冲突）；
- (c) 让视图在帧内使用相对偏移（`StrSliceView`）表示，跨挂起点时自动转换。这样 `str` 就有两种 ABI，形式化 §8 需要拆行。

同时在 16 §2.1 写明：子任务槽要么一律以指针形式存放（子帧独立分配），要么由改嫁函数递归遍历嵌套根。

### 2.5 🔴 致命发现：`ACTION_CANCEL` 析构表不完备，顺序也不是 LIFO，且“先摘根”打开了 GC 窗口（S3-GAP-8）

**缺陷 A：不完备**。三卷对取消时释放什么写法各不相同，交集只有“直接 `^T` + `*T`”：

| 出处 | 列出的取消释放对象 |
| :--- | :--- |
| 07 §1.2.3 | 直接 `^T` 句柄、`*T`、`@scoped` 资源 |
| 形式化 §7.1 | 直接 `^T` 句柄、`*T`（**没有 `@scoped`**） |
| 16 操作 1 第 2 类 / 01 §6.4 第 2 类 | “先摘除根节点，再 `free` 内部缓冲区与续体帧” |

按形式化 §3.4 第 4 条，`NeedsDrop = SharedValue ∨ UniqueMove`。被漏掉的有：`String`（`jn_str_release`）、`Shared<T, M>`（`jn_shared_release`）、`Vec<^Node>` / `Vec<String>` / `Vec<*T>` 等容器（缓冲区释放加元素级联）、含 `NeedsDrop` 字段的值结构体、被 `.await` 的子任务帧（需要**先向内层递归下达 `ACTION_CANCEL`**），以及 `CompletionCell` 的 waiter 登记。按字面实现，每次取消都会泄漏 `Shared` 引用计数（相应的 `T::drop` 永远不执行）、`String` 母块和 `Vec` 缓冲区。注意：如果按 S1-GAP-12 指出的 03/04 卷错误把 `String` 归为 `TrivialCopy`，这里漏掉 `String` 反而“显得正确”，所以本项修复依赖 S1-PATCH-12 先落地。

**缺陷 B：顺序和同步路径不一致**。形式化 §4.2.5 规定作用域退出按“声明逆序（LIFO）”析构。§7.1 却是按种类分组（先根，再 `^T`，再 `*T`）。同一个函数，经 `CancelToken.check_alive(...)?` 走 `?` 错误路径退出时按 LIFO，被 `race` 下达 `ACTION_CANCEL` 时按分组。只要两个局部变量的自定义 `drop(own self)` 带有可观察副作用（比如两个 `File` 的 flush 顺序），程序语义就取决于“它是怎么被取消的”，与 Jenny“确定性、可观察 RAII”的铁律冲突。

**缺陷 C：先摘根再析构，中间存在 GC 窗口**。逐步推演 `__state == 1`：
1. 按原文第一步，`jn_gc_unlink_composite_root(&frame->__frame_gc_root)`。从这一刻起，`nodes` 缓冲区中 `root_rc == 0`、`HEAP_UNIQUE` 的 `^Node` 不再被任何根覆盖；
2. 接着执行 `*T` 的 `drop(own self)`。形式化 §4.2 的 `E0213` 只禁止 `drop` 含 `AllocGC` 的类型“分配为 `^T`、存入 `^T` 字段、分配在 Arena 或声明为模块级 `static`”，**没有禁止把它作为 `<Fn>_Frame` 的局部变量**；
3. 如果这个 `drop` 内部分配了托管对象，`jn_immix_alloc` 就会触发收集。这时 `in_finalizer` 只在 `jn_gc_reclaim_unique_cascade` 与阶段三清扫期间置位（16 §2.2 / §4.3），取消路径上没有置位；
4. 收集器把 `nodes` 中的元素当作白对象清扫掉；之后 `nodes` 析构（如果它会被析构的话）对已回收对象执行级联释放，造成双重释放 / UAF。

Arena 的“先摘根”之所以安全，16 操作 1 第 3 类说得很清楚：“因 `E0213` 静态禁止 Arena 内的 `drop` 含 `effects [AllocGC]` 且运行时处于 `in_finalizer` 守卫下，清理期间绝不触发 GC”。帧**两个前提都不满足**，照抄 Arena 的顺序是错的。

**修复（S3-PATCH-8）**：重写形式化 §7.1 第 2 条与 07 §1.2.3，并同步 16 操作 1 第 2 类与 01 §6.4 第 2 类：
> `ACTION_CANCEL` 的语义等价于在当前挂起点插入一个隐式 `return`：（1）先对当前状态的子任务槽递归下达 `ACTION_CANCEL`（内层先于外层），并注销本帧在 `CompletionCell` / 通道 / 锁等待队列中的全部登记；（2）对当前状态所有 $\sigma(x) = \texttt{Alive}$ 的 $\text{NeedsDrop}$ 局部变量按**声明逆序**析构，与普通作用域退出完全相同，析构 `GcTrace` 容器时沿用 16 操作 1 第 1 类的“缓冲区指针先原地清零再释放”协议，期间 `__frame_gc_root` **保持挂接**；（3）全部析构完成后才摘除 `__frame_gc_root`、置 `__state = -2`、释放帧。整个取消 step 期间置位 `in_finalizer`（或者静态禁止含 `drop: AllocGC` 的类型跨 `.await` 驻留帧内，二选一）。

### 2.6 🔴 致命发现：被取消的 waiter 残留在 `CompletionCell` 中，RAII 破死等保护还会反过来唤醒正在销毁的帧（S3-GAP-9）

07 §2.2 只规定了生产端：`complete_ok(mut sync_ctx, val)` 会“自动调用 `sync_ctx.post_continuation(waiter_frame_id)`”，析构时如仍为 `Pending` 则“自动切换为 `CompletionState.Abandoned` 并唤醒等待协程”。推演 `__state == 2` 时被取消：
1. 等待端（`sync_account` 帧）已在 `cell` 中登记了 `waiter_frame_id`。取消时，按 §7.1 原文没有注销这一步（缺陷 A）。帧释放之后，事件回调调用 `complete_ok`，`post_continuation` 恢复的是**已释放或已被复用的帧**，形成 UAF 或恢复错帧；
2. 更隐蔽的自相撞：上例中 `cell` 是被取消帧自己 `own` 的局部变量。按 S3-PATCH-8 把 `cell` 正常析构时，它仍是 `Pending`，于是 RAII 破死等保护会“唤醒等待协程”，被唤醒的正是**正在执行取消、马上要被释放的这个帧**。这条保护本来是给“事件源崩溃”设计的，它没有区分“生产端析构”和“等待端析构”；
3. 根本原因：`CompletionCell` 的**所有权模型**没有定义。生产端（可能在 OS 回调线程）与等待端（fiber）同时引用同一个 cell，它是 `SharedValue`、`UniqueMove` 还是一对拆开的 `(Promise, Future)`，规范没写；等待端如何 `.await` 它的接口也没写（07 §2.2 只列了 `complete_ok` / `complete_err` / `try_complete_ok` / `abandon`，本报告的 `cell.wait()` 是假设出来的）；`waiter_frame_id` 是帧指针还是带代际号的槽位索引，规范也没写（帧搬迁后它是否仍然有效，取决于这一点）。

**修复（S3-PATCH-9）**：07 §2.2 增补：(a) 把 `CompletionCell<T ! E>` 拆成生产端 `CompletionSender<T ! E>`（`UniqueMove`，析构即 `Abandoned`）与等待端 `CompletionFuture<T ! E>`（`UniqueMove`，`.await` 消费），共享状态块按原子引用计数（名称仅为示意）；(b) 等待端析构或被取消时，先 CAS 注销 waiter，再释放帧；生产端的 `post_continuation` 必须以“带代际号的帧槽位”寻址，代际号不匹配时静默丢弃；(c) 析构即 `Abandoned` 的保护只对**生产端**析构生效。

### 2.7 🔴 致命发现：同步的 `ACTION_CANCEL` 停不下正在其他线程上运行的子任务，父帧释放了子任务借用的数据源（S3-GAP-10）

- 07 §2.3：`FiberScope`“在离开作用域时强制 `ensures self.active_count == 0`（因此子协程可**零拷贝直接借用父函数栈上的只读切片视图 `[]T`**）”；07 §3 表第 3 行允许多个 `WorkStealing` 子任务并发只读借用父栈的 `[]T` / `str` / `*T` 树；
- 形式化 §7.1 的取消动作是“直接以 `action = ACTION_CANCEL` 跳入当前 `state_idx`”，这是**同步的一次 step 调用**，隐含的前提是目标帧正处于挂起状态；
- 推演：父协程 P（`ThreadPinned`）在 `FiberScope` 里向 `WorkStealing` 池派出子任务 C1、C2，二者借用 P 帧内 `Vec<i64>` 的切片。P 自己在祖父级的 `race` 中落败，收到 `ACTION_CANCEL`。P 的 `FiberScope` 局部变量析构时，C1 恰好**正在另一条 OS 线程上运行**，不在挂起点，无法对它同步执行 `ACTION_CANCEL`。取消 step 本身又不能 `.await`，`ensures active_count == 0` 无法满足，而规范对契约失败后怎么办只字未提。如果实现选择“标记取消后继续往下走”，P 接着析构 `Vec`，C1 读到已释放的缓冲区，形成跨线程 UAF。
- `race_first`（07 §2.3.2“第一个子任务成功完成时立即自动取消其余慢速兄弟任务”）也有同样的问题：胜者完成的那一刻，`WorkStealing` 上的败者可能正在运行。（`!Send` 子任务与父任务同域、同线程串行执行，此时不可能并发运行，所以这个问题只出现在 `WorkStealing` 子任务上。）

**修复（S3-PATCH-10）**：07 §2.3 与形式化 §7.1 增补**两阶段取消协议**：(1) 请求阶段：给子任务置取消标志；挂起中的子任务立即执行 `ACTION_CANCEL`，运行中的子任务在下一个挂起点或 `check_alive` 处自行进入取消分支；(2) 汇合阶段：`FiberScope` 的析构**必须等待** `active_count == 0` 之后，才允许父帧继续析构那些被子任务借用的局部变量。由于取消 step 不能 `.await`，`FiberScope` 析构只能在当前线程上阻塞式地泵事件（这又和 S3-GAP-4 的 `block_on` 重入纠缠在一起），或者把父帧的取消本身也定义为可挂起的多 step 过程（即“异步析构”），需要裁定（**待决问题**）。在裁定之前，最低限度应静态禁止 `WorkStealing` 子任务借用父帧数据（只允许 `own` 移交或 `Shared`）。

### 2.8 🔴 致命发现：跨纤程汇聚时 Tier-2 错误载荷指向子纤程的暂存槽，子纤程释放后载荷悬垂（S3-GAP-11，S2-GAP-2 的跨纤程变种）

- 05 §3.2（第 84 行）：“每个 `Fiber` 控制块……内嵌固定 **256B `ErrorPayloadScratch` 环形槽**；`raise` 时将参数结构体 `memcpy` 至**当前 Fiber** 暂存槽，`payload: i64` 存放槽位指针”。形式化 §8 与 00 卷说的也是“纤程预置 / 纤程局部”；但 16 操作 3 写的是“**线程本地** `ErrorPayloadScratch` 槽位”，**两种说法互相矛盾**；
- 推演（按 Fiber 局部的读法）：子纤程 C `raise KeyError { key: String, line: i64 }`（24B，Tier-2），`payload` 指向 **C 的控制块**里的槽。父纤程在 `handle.join().await?` 处收到这个 16B 错误值。05 §4 的 `stitch_from_child` 只复制了“失败子协程的**根因帧**”（`TraceFrame`），**没有复制载荷**。C 结束后，它的控制块被释放或复用，父纤程中 `err.payload` 悬垂；`catch` 分支末尾的 `drop_payload_fn` 对悬垂地址上的 `String` 执行 `jn_str_release`，造成双重释放或任意内存写；
- 按线程本地的读法：错误在 `WorkStealing` fiber 中产生，`.await?` 之后 fiber 在另一条 OS 线程上恢复，`payload` 指向原线程的槽，可能已被那条线程上别的错误覆写（S2-GAP-2 的覆写问题在跨线程场景下变得更糟）；
- S2-PATCH-2 推荐的方案 (a)“满槽溢出到 Tier-3 `^PayloadStruct`”在这里也行不通：Tier-3 是托管句柄，对 `WorkStealing` 子任务属于 `!Send`（S2-GAP-8）。

**修复（S3-PATCH-11）**：(a) 16 操作 3 的“线程本地”改为“Fiber 局部”，与 05 / 形式化 / 00 对齐；(b) 05 §4 的 `SPAWN_JOIN` 嫁接点增补“**载荷搬迁**”步骤：把 Tier-2 载荷从子纤程槽 `memcpy` 到父纤程的空闲槽（按 S2-PATCH-2 的占用登记协议），并改写 `payload` 指针；含 `^T` 的载荷按 S2-PATCH-8 在跨域汇聚点静态拒绝（`E0704`）；(c) 07 §2.3 规定子纤程控制块在其错误被父纤程消费（或完成搬迁）之前不得释放。

### 2.9 🟠 发现：`complete_ok(mut sync_ctx, ...)` 的显式上下文参数与“所属上下文”自相矛盾，结果值缺少 `Send` 约束（S3-GAP-12）

- 07 §2.2 的签名把 `sync_ctx` 作为**调用方传入的参数**，正文却说“排入其所属 `SyncContext` 的就绪队列”。如果调用方传入的不是 waiter 所属的上下文（比如 OS 回调线程手边只有全局的 `WorkStealing` 池），一个 `!Send` 的帧（含 `Vec<^Node>`）就会被投到 `WorkStealing` worker 上恢复，造成跨域 UAF（S3-GAP-1 的又一个入口）；
- 事件回调通常运行在 OS 反应器线程上，`val: T` 从那里写进 cell，再由 waiter 在另一个上下文中读出，所以 `T` 必须满足 `Send`。规范没有这条约束；
- `complete_err(mut sync_ctx, err_code64)` 只传 64 位错误码，16B 错误值的 `payload` 槽（Tier-1/2/3）**丢了**；05 §4 说 `complete_err` 会“重置轨迹环并写入第 0 帧”，可回调线程不在任何 Fiber 里，写进的是谁的 `ErrorTrace`，也没写。

**修复（S3-PATCH-12）**：07 §2.2 改为 `complete_ok(own self, own val: T)`：waiter 登记时记录自己的 `SyncContext`，生产端不传上下文；`T` 要求满足 `Send`；`complete_err(own self, own err: E)` 传递完整的 16B 错误值（载荷必须满足 `Send`），第 0 帧写入 waiter 的 Fiber `ErrorTrace`，并在恢复时由 waiter 一侧补写。

### 2.10 🟠 发现：`FiberScope.spawn` 的闭包轨道与借用捕获规则三方矛盾（S3-GAP-13）

| 出处 | 原文 | 推论 |
| :--- | :--- | :--- |
| 07 §2.3 / §3 表第 3 行 | 子协程可“零拷贝直接借用父函数栈上的只读切片视图 `[]T`” | `spawn` 必须接受**栈借用闭包** `fn[slice](...)` |
| 03 §4.3 表 | `own f: *fn(A) -> B`“（如 `thread::spawn`、**异步任务入队**）……❌ **严禁传入栈借用 `fn[a](...)`**（报 `E0205`）” | 异步任务入队只收 `*fn`，借用捕获被禁止 |
| 07 §3 表第 1 行 | `s.spawn(fn[own ptr] ...)` | 形式化 §4.5.2 的栈闭包 `fn[v, mut w, copy k]` **不允许 `own` 捕获**，`own` 只属于 `*fn`，所以这个写法本身不合法 |

**修复（S3-PATCH-13）**：在 07 §2.3 给出 `FiberScope.spawn` 的正式签名，并在 03 §4.3 表里单列一行“结构化作用域入队”：作用域内的 `spawn` 接受 `fn[...]` 栈借用闭包（因为 `FiberScope` 保证汇合），环境与被借用的源必须驻留在**不会搬迁**的存储中（与 S3-PATCH-7 联动），且不得早于 `FiberScope` 析构（与 S3-PATCH-10 联动）；`thread::spawn` 与非结构化入队仍只收 `*fn`。07 §3 的示例改为 `*fn[own ptr]`。

### 2.11 🟡 发现：活跃变量打包规则没有计入隐式 `drop` 使用；`await_state` 位宽与 `__state` 不匹配（S3-GAP-14、S3-GAP-15）

- **S3-GAP-14**：07 §1.2.1 写“仅在单个基本块内使用、未跨越任何 `.await` 边界的临时变量直接保留为 CPU 寄存器……只有跨越了 `.await` 挂起点的……才会被打包”。上例的 `tag` 在挂起点 1 之后不再被显式使用，但它的 `drop` 位于作用域末尾（形式化 §4.2.5）。如果活跃性分析不把隐式 `drop` 算作一次使用，`tag` 就不会进帧，结果要么提前析构（析构时点可观察地变了），要么根本不析构。**修复**：07 §1.2.1 增补“$\text{NeedsDrop}$ 变量的隐式析构点计入活跃区间；凡作用域跨越 `.await` 的 $\text{NeedsDrop}$ 局部变量一律进帧”。这也决定了 S3-PATCH-8 的取消表包含哪些变量。
- **S3-GAP-15**：`__state: i32` 允许 `1..k` 任意多个挂起点，而 `TraceFrame.await_state` 只有 10 位（`0..1,023`，05 §4 / 形式化 §8）。`@spin for` 展开出超过 1023 个 `.await` 时，轨迹会截断或回绕。**修复**：形式化 §8 注明 `await_state` 按 `min(state_idx, 1023)` 饱和存储，或者编译期对挂起点超过 1023 个的函数发出诊断。

---
## 3. 场景三：`Shared<T, Mode>` 四态与四道防死锁协同（`E0705`–`E0709`）

### 3.1 `Shared<T, Mutex>.lock(...)` 逐语句降级

签名依据 01 §6.3.6 第 3 条：`.lock(self, fn(mut t: T) -> R) -> R ! SyncError`。

```c
/* val total = acct.lock(fn[copy remote](mut a: Account) -> i64 { ... })? */
JnSharedHdr* h = jn_shared_hdr(acct.ptr);               /* [strong_rc|weak_rc|sync_word|T] */
JnSyncErr e = jn_mutex_acquire(h, cur_actor_id());       /* 快路径：CAS owner_actor_id（07 §6.3.1）*/
                                                         /* LockLevel：requires level > max_held_level（07 §6.2.2）*/
                                                         /* 慢路径：waiting_for = h; 沿链最多 16 步（07 §6.3.2）*/
if (e != 0) goto propagate_sync_error;                   /* ? 传播 SyncError */
int64_t r = closure.call(closure.env, (Account*)h->payload);   /* mut a：指向原生堆载荷的借用 */
jn_mutex_release(h);                                     /* 闭包返回后释放；闭包内部出错时怎么办，见 S3-GAP-19 */
```

### 3.2 四类攻击的拦截闭环推演

| 攻击（在 `lock` 闭包内） | 静态防线 | 运行期防线 | 结论 |
| :--- | :--- | :--- | :--- |
| ① 调用 `async` 函数并 `.await` | `E0705` 只扫“`@non_suspendable` 守卫”局部变量，闭包式 `lock` 没有守卫对象，所以**不触发**；05 §6.2 规定高阶函数“自动透传闭包实参的副作用集合” | 持锁的 fiber 挂起时不在等待任何锁，等待链 `B → L → A → (null)` 不闭合，**检测不到** | ❌ 拦不住，见 S3-GAP-17 |
| ② 重入同一把锁（`acct.lock(fn[acct](...) { acct.lock(...) })`） | `E0707`：07 写的是“同一接收者的同一锁字段（`self.<mtx>`）”，形式化写的是“同一锁对象”。别名（`val b = acct`）无法静态识别 | 等待图第 1 步 `owner == Self` 闭合，返回 `DeadlockCycleDetected` | ✅ 由运行期兜底闭环（前提：快路径 CAS 失败后必定进入慢路径。`RwLock` 的读→写升级例外，见 S3-GAP-20） |
| ③ 跨层级加锁（在 `a.lock` 内调 `b.lock`，不用 `lock_pair`） | 形式化 §7.2.4 写“**必须**使用……`lock_pair`”，但**没有诊断码**；`E0708` 码号悬空 | `LockLevel` 只有在锁绑定了层级时才生效，而 `Shared.new_mutex` 没有层级参数；等待图要等真正撞上 AB-BA 才报 | ⚠️ 只能在运行期碰运气，见 S3-GAP-18 |
| ④ 锁守卫逃逸 | `E0709` 只覆盖 `mask [Sync]` 下的**守卫值**逃逸；闭包式 API 不产生守卫值 | 无 | ❌ 守卫本身逃不出去，但**被保护数据的视图**可以逃逸，见 S3-GAP-16 |

### 3.3 🔴 致命发现：`lock` / `read` / `write` 闭包返回被保护载荷的视图，临界区借用随之逃逸（S3-GAP-16）

```jenny
pub struct Account {
    pub id: i64,
    pub name: String,
    pub balance: i64
}

pub fn peek_name(acct: Shared<Account, Mutex>) -> str ! SyncError
    effects [Sync]
{
    // 闭包形参 a 是默认只读借用；返回 a.name 的 str 视图
    return acct.lock(fn(a: Account) -> str {
        return a.name.as_str()
    })?
}
```

逐条对照现行规则：
1. **闭包体内**：形式化 §4.3 第 3 条，$\text{AllowedParams}(f) = \{ p_i \mid \text{Mode}(p_i) \in \{\texttt{Borrow}, \texttt{MutBorrow}\} \lor \dots \}$。`a` 是 `Borrow` 形参，$\text{Origin}(\texttt{a.name.as\_str()}) = \{a\} \subseteq \text{AllowedParams}$，**合法**；
2. **`lock` 返回处**：`R = str`，`lock` 自身返回视图的 Origin 落在它的借用形参 `self` 上，**合法**；
3. **调用点**：$\text{Origin}(r) = \text{Origin}(\texttt{acct})$。`acct` 是 `SharedValue` 句柄，`peek_name` 把视图继续返回给上层，Origin 仍是借用形参 `acct`，**合法**；
4. `E0709` 只在 `mask [Sync]` 下查**守卫值**逃逸（形式化 §5.2 第 1 条），这里没有守卫值，**不触发**；`E0205` 只拦截栈闭包本身逃逸，这里返回的是 `str`，也**不触发**；`E0215` 只针对 `GcTrace` 源，`Shared` 载荷位于原生堆，**不触发**。

**后果**：锁在 `lock` 返回时已经释放，调用方拿到的 `str` 却仍指向 `Account.name` 的堆块。另一条线程通过它自己的 `Shared` 句柄执行 `acct.lock(fn(mut a: Account) -> void { a.name = "renamed-account-xx"; return })`，覆写触发旧 `name` 的 `jn_str_release`，调用方的视图悬垂。这既是**数据竞争**（读未持锁），也是 **UAF**。`Shared<T, RwLock>.read`、`write`，以及 `Shared<ServerEngine>` 内嵌字段 `RwLock<F>.read` / `Mutex<F>.lock`（07 §5.2 模式 5）都有同样的通道。只返回 `String` 拷贝（在锁内 `retain`）则是安全的。

**根因**：闭包形参 `a` 的借用生命期应当等于**临界区**，现行的视图演算却把它当作一个普通的、“活得比调用更久”的借用形参。这就是 Step 1 所说的“借用绑定”（S1-GAP-3，建议形式化新增 §4.6）在锁 API 上的又一次暴露。

**修复（S3-PATCH-16）**：(a) 形式化 §4.3 第 3 条增补：`Shared<T, M>` 的 `read` / `write` / `lock` / `lock_pair` 以及字段级同步包装器的闭包形参属于**临界区借用绑定**，不计入 $\text{AllowedParams}$；闭包返回类型 `R` 必须满足 $\neg\text{IsView}(R)$，违者报错（建议把 `E0709` 扩展为“锁守卫**或临界区借用**逃逸”，或者新增专用码）；(b) 01 §6.3.6 与 07 §5.2 的签名注明 `R` 的这一约束；(c) 本项与 S1-PATCH-3（§4.6 借用绑定演算）合并落地。

### 3.4 🟠 发现：`E0705` 的覆盖面有两处空洞（S3-GAP-17）

**空洞 A：闭包式锁 API**
- 07 §6.1.1 规定 `E0705` 的对象是“`std::thread::sync` 中的所有阻塞型锁守卫（`SpinLockGuard<T>`、`OsMutexGuard<T>`、`OsRwLockReadGuard<T>`、`OsRwLockWriteGuard<T>`）”，检查方式是“静态扫描每个 `.await` 切点处的**活跃局部变量**”；
- 而 07 §5.2 遗留系统对照表声称 `Shared<T, RwLock>`“闭包限定读/写借用作用域，**静态禁止跨 `.await` 持锁（`E0705`）**”，01 §6.3.6 也说 `Shared<T, Mutex>`“全自动接入……`E0705` 跨 `.await` 持锁拦截”。可 `Shared` 的锁住在 `sync_word` 里，**不存在守卫局部变量**，`E0705` 的规则文本覆盖不到；
- 05 §6.2 规定高阶函数自动透传闭包的副作用。闭包体含 `.await` 时，按字面推导，闭包就是 `Async`，于是 `lock` 也变成 `Async`，调用处需要写 `acct.lock(...).await?`，结果是**锁跨越闭包内部的挂起点**。在 `ThreadPinned` 单线程上，另一个 fiber 争用这把锁，会让 OS 线程阻塞在 `Futex.wait` 上；持锁的 fiber 永远轮不到恢复，形成永久死锁，等待图也检测不到（持锁方并没有在等锁）。在 `WorkStealing` 上，fiber 恢复后可能换了 OS 线程，在另一条线程上释放 OS 互斥量（`pthread_mutex_t` / `SRWLOCK`，07 §5.1 第 3 行），这在宿主层面是**未定义行为**；
- 另外，“`effects` 是否属于 `fn(A) -> B` 类型的一部分”在形式化 §2 / §5 中都没有定义（参见 S2-GAP-7），所以 `lock` 签名中的 `fn(mut t: T) -> R` 是否隐含 `ε = ∅`，无从判断。

**空洞 B：`@non_suspendable` 是否沿包含关系传递，没写**
- `struct Holder { g: OsMutexGuard<Cfg> }`、`Vec<OsMutexGuard<X>>`，以及 `*fn[own g]` 捕获了守卫的闭包，作为局部变量跨 `.await` 时，规则只说“守卫类型带有 `@non_suspendable` 属性”，没说包含守卫的复合类型是否继承该属性。按字面，包一层结构体就能绕过 `E0705`。

**修复（S3-PATCH-17）**：(a) 形式化 §7.2.1 改写为：“`.await` 不得出现在任何**持锁区间**内：持锁区间包括 `@non_suspendable` 守卫的活跃区间，以及 `Shared` / 字段级同步包装器的闭包体”；同时规定这些闭包形参的类型隐含 `ε ∌ Async`（`effects` 进入函数类型的文法随 S2-PATCH-7 补全）；需要异步临界区时改用 `AsyncMutex`，并要求其守卫跨 `.await` 时满足显式可挂起的约定；(b) 形式化 §3.4 增设 `NonSuspendable(τ)` 的结构归纳：任一字段或捕获项满足，则整体满足；`E0705` 按这个谓词检查。

### 3.5 🟠 发现：跨层级加锁的“必须用 `lock_pair`”没有执行手段，`E0708` 码号悬空，`LockLevel` 机制本身也不自洽（S3-GAP-18）

1. **规则没有诊断码**：形式化 §7.2.4 写“同时获取两把同类型锁**必须**使用……`sync::lock_pair(mut a, mut b)`”，但 §9 没有对应的码；14 的 `deadlock_checker.ts` 标注“(E0705-E0708)”，路线图写 `E0705`–`E0709`，而 `E0708` 在 07 / 形式化中都不存在；
2. **`Shared` 绑定不了层级**：01 §6.3.6 说 `Shared<T, Mutex>`“内嵌互斥锁字与锁层级元数据”，但 `Shared.new_mutex(own box_ptr)` 没有层级参数，07 §6.2.2 的 `level: u16` 也就无从指定；
3. **`lock_pair` 与 `LockLevel` 互斥**：两个 `Account` 处在同一层级（例如都是 `10`）。`lock_pair` 先拿 `a`，`max_held_level` 变成 10；再拿 `b`，前置契约 `requires self.level > current_max_held_level()` 要求 `10 > 10`，结果为假，返回 `LockOrderViolation`。07 自己的 `transfer` 示例在启用层级之后会**必然失败**；
4. **单个 `u16` 无法恢复**：07 §6.2.2 的“每个线程/Fiber 控制块头用 2 字节维护当前已持有的最大锁层级”只记录了一个最大值。持有 {10, 20} 时先释放 20，`max_held_level` 应当回落到 10，可单值无法恢复；如果直接清零，就会漏报后续的逆序加锁。闭包式 API 释放顺序严格 LIFO，可以在闭包栈帧里保存旧值；守卫式 API 可以提前调用 `x.drop()`（形式化 §4.2.5），顺序不保证；“线程/Fiber”二选一也没定，fiber 迁移线程后，用线程级计数会串台。

**修复（S3-PATCH-18）**：(a) 在形式化 §9 / 07 §6.1 中正式定义 **`E0708_NESTED_LOCK_WITHOUT_TOTAL_ORDER`**：在一个锁的持锁区间内（含闭包体）静态可见地获取另一把锁，且没有使用 `lock_pair` / `lock_all`、两把锁也都没有声明 `LockLevel` 时报错；同步修正 14 第 72 / 129 行的码段；(b) `Shared.new_mutex` / `new_rw` 增加可选层级参数；(c) 契约改为：`lock_pair` / `lock_all` 内部对同层锁豁免，而单锁获取要求 `level > max_held_level`；(d) `max_held_level` 改为存放在 **Fiber 控制块**中的“层级栈”（闭包式 API 按 LIFO 保存/恢复；守卫式 API 的守卫记录获取前的旧值，析构时写回）。

### 3.6 🟠 发现：`Shared.lock` 争用时到底阻塞 OS 线程还是隐式挂起 fiber，没写；闭包的错误通道也没写（S3-GAP-19）

- 07 §6.3.2 的慢路径原文是“即将进入 `Futex.wait` **或 Fiber 挂起前**”。如果 `lock()` 在争用时**隐式挂起 fiber**，它就是一个没有 `.await` 的挂起点，违反 07 §1.1.2“调用任何带有 `Async` 副作用的函数时，**必须显式书写后缀 `.await`**，使每个让出执行权的挂起点在代码审查时 100% 肉眼可见”。这个挂起点也不在 `<Fn>_Frame` 的 `1..k` 编号里，`ACTION_CANCEL` 无法在这里执行；fiber 停在锁的等待队列里时被取消，出队协议也没有规定；
- 如果 `lock()` 阻塞 OS 线程，`ThreadPinned` 的 UI 线程或 `StrandSerial` 的 worker 就会被整个卡住；在只有 1 个 worker 的配置下，持锁方若恰好是同一线程上的另一个 fiber（只有空洞 A 成立时才会出现），就是永久死锁；
- 闭包能否 `raise`？`lock` 的返回类型 `R ! SyncError` 没给闭包的错误留位置；07 §5.2 示例在闭包内写了 `cache.put(route_id, port)!`，后缀 `!` 的语义在形式化 §1.4 优先级表里**并不存在**（Level 1 后缀只有 `?` 和 `.await`）。闭包以错误退出时是否保证 `jn_mutex_release`，没写。

**修复（S3-PATCH-19）**：07 §5.2 / §6.3 写死：`Shared<T, Mutex/RwLock>` 的锁**只阻塞 OS 线程、从不挂起 fiber**（与 S3-PATCH-17 的“闭包隐含 `ε ∌ Async`”配套，持锁方绝不会是挂起中的 fiber）；fiber 感知的锁一律通过 `AsyncMutex.lock().await` 显式挂起。闭包签名扩展为 `fn(mut t: T) -> R ! E`，`lock` 返回 `R ! (E | SyncError)`，并规定错误路径同样织入解锁。后缀 `!` 的语义随 S1-PATCH-14 / S2-PATCH-7 补全文法时一并定义。

### 3.7 🟠 发现：等待图检测器宣称覆盖“动态环路等待”，实际有三类盲区（S3-GAP-20）

07 §6 开头列出要根除的第四类死锁根源是“跨线程/纤程动态环路等待”，§6.3 声称“一旦指针链回到 `Self`：立即确认发生 100% 闭合死锁环”。推演发现三类盲区：
1. **`RwLock` 的所有者是一个集合**：§6.3.1 只在快路径设置单个 `owner_actor_id`。`RwLock` 被多个读者持有时，“`Lock → owner`”这条边无法表示。读者 A 在 `read` 闭包内对同一 `RwLock` 发起 `write`（读→写升级）时，A 等待自己；写者优先的实现里，读者 A、写者 W 与第二个读者也会互等。这些情况全部**检测不到**，`E0707`（原文限定“互斥锁”）也不覆盖；
2. **非锁等待**：持锁方在等 `CompletionCell` / 通道 `recv` / `join`（在 S3-PATCH-17 落地之前，这是合法的），或持有 `AsyncMutexGuard` 的 fiber 跨 `.await` 挂起时，“出度 ≤ 1 的锁等待链”在这里断开，形成的环检测不到；
3. **深度截断与并发遍历**：环长超过 `D = 16` 时会继续等待，规范没说之后怎么办；遍历时读取的是其他线程正在修改的 `waiting_for` / `owner` 字段，链条在遍历途中变化会导致**误报**，与“100% 闭合”的措辞不符。

**修复（S3-PATCH-20）**：07 §6.3 显式声明检测器的能力边界：(a) 只覆盖 `Mutex` 类锁之间的环；`RwLock` 的读→写升级由 `E0707` 静态拦截（扩展 `E0707` 的文本），其余 `RwLock` 环靠 `LockLevel` 预防；(b) 非锁等待不在检测范围内（配合 S3-PATCH-17，持锁区间内禁止挂起，使问题无从发生）；(c) 规定超过 `D` 时返回 `SyncError.DeadlockSuspected`（或继续等待，需要裁定），遍历使用 `acquire` 读并在报告前做二次确认，措辞改为“检测到闭合环时”而非“100%”。

### 3.8 🟡 发现：文档级不一致与示例违约（S3-GAP-21 ~ S3-GAP-24）

- **S3-GAP-21（`lock_pair` 有三种签名）**：07 §5.2 示例 `Shared.lock_pair(from, to, fn(mut a, mut b) -> bool ...)`（闭包式）、07 §6.2.1 `sync::lock_pair(mut a.mtx, mut b.mtx)`（字段式）、形式化 §7.2.4 `sync::lock_pair(mut a, mut b)`（对象式），三者互不相同；07 §6.2.1 提到的 `@spin pub fn lock_all` 没有定义；形式化“同类型”这一限定（不同 `T` 的两把 `Shared` 锁能否配对）也没有说明理由。**修复**：以 01 §6.3.6 的闭包式 `Shared.lock_pair(a, b, f)` 为准，统一 07 §6.2.1 与形式化 §7.2.4，补上 `lock_all` 的变参签名。
- **S3-GAP-22（守卫名称、`E0707` / `E0709` 适用范围、`Sync` 重名）**：形式化 §5.2 写 `MutexGuard` / `RwLockGuard`，05 §6.3 写 `OsMutexGuard` / `AsyncMutexGuard` / `SemaphorePermit`，07 §6.1.1 写 `SpinLockGuard` / `OsMutexGuard` / `OsRwLockReadGuard` / `OsRwLockWriteGuard`，01 §5.4 写 `MutexGuard`，一共四套名称；`AsyncMutex` / `AsyncMutexGuard` 只出现在 05 和 07 的提示语里，07 §4 / §5 的模块表都没有列出。`E0709` 的范围，形式化 §9 写“逃逸出**函数边界**”，05 / 07 写“逃逸出 `mask [Sync]` **作用域**”（05 还支持块级 `mask`）。`E0707` 的范围，07 写 `self.<mtx>` 字段，形式化写“同一锁对象”。另外，副作用标签 `Sync`（形式化 §5.1）与并发标记特征 `Sync`（07 §3、形式化 §3.4）同名，`mask [Sync]` 读起来像是在屏蔽一个 trait。**修复**：在 07 §5.1 表统一列出守卫类型全集，形式化 §5.2 / §9 与 05 / 01 同步；`E0709` 统一为“`mask [Sync]` 作用域（函数级或块级）”；`E0707` 统一为“同一锁对象（静态可判定别名）”；特征重命名为 `SyncShare` 或在文档中显式消歧（待决）。
- **S3-GAP-23（规范示例违约）**：07 §5.2 的 `transfer` 闭包使用了外层的 `amount`，`handle_request` 的闭包使用了外层的 `route_id` / `port`，**都没有捕获列表**，违反形式化 §4.5.1 的 `E0212`（应写作 `fn[copy amount](...)` 等）；`demo_read_only` 没有声明任何 `effects`，却执行了 `*AppConfig {...}` 与 `Shared.new`（属于 `AllocNative`），`demo_rw_shared` 只声明了 `effects [Sync]`，这两处与 S1-GAP-2 同类；07 §3 的 `s.spawn(fn[own ptr] ...)` 不合法（见 S3-GAP-13）。**修复**：随 S1-PATCH-2 / S1-PATCH-5 统一修订 07 §5.2 的全部示例。
- **S3-GAP-24（原子类型过多）**：`Shared<T, Atomic>`（07 §5.2 模式 4）、字段包装器 `Atomic<F>`（模式 5）、`AtomicI64` / `AtomicBool` / `AtomicUsize`（07 §5.1 `std::thread::atomic`）、`AtomicCounter`（07 §4.2 `std::fiber::sync`）四套并存。01 §6.3.6 写成“`Atomic<F>` / `AtomicI64`”，暗示两者是同一个东西，可没有任何地方规定它们之间的关系与转换。**修复**：07 §4 / §5 增补原子类型谱系表（推荐：`Atomic<F>` 为唯一的泛型原语，`AtomicI64` 等作为类型别名，`AtomicCounter` 并入 `Atomic<i64>`，`Shared<T, Atomic>` = `Shared<Atomic<T>>` 的语法糖或直接删除）。
- **S3-GAP-25（残留与码段）**：16 第 408 行的 `Option<T>` / `Result<T, E>` 改为 `T?` / `T ! E`；07 §6.1 标题“`E0705` ~ `E0707`”随 S3-PATCH-18 改为“`E0705` ~ `E0708`”；路线图中“`E0705`–`E0709`”的写法同步。

---

## 4. 与 Step 1 / Step 2 缺陷的依赖关系

| 本步缺陷 | 依赖的前序缺陷 | 依赖性质 |
| :--- | :--- | :--- |
| S3-GAP-16（临界区视图逃逸） | **S1-GAP-3**（借用绑定演算，形式化 §4.6） | 闭包形参的“临界区借用绑定”是 §4.6 的一个实例，两者应合并落地 |
| S3-GAP-8（取消析构表） | **S1-GAP-12**（`String` 被误归为 `TrivialCopy`）、S1-GAP-15（`Vec<*T>` 元素语义） | 取消表必须按 `NeedsDrop` 枚举，而 `NeedsDrop` 的成员取决于 S1-PATCH-12 的裁定 |
| S3-GAP-11（跨纤程 Tier-2 载荷悬垂） | **S2-GAP-2**（`ErrorPayloadScratch` 槽位协议）、**S2-GAP-8**（错误载荷跨堆域） | S2-PATCH-2 的“溢出到 Tier-3”在跨域时不可用，本步需要补上“汇聚点载荷搬迁” |
| S3-GAP-1（`Send` / `E0704`） | S2-GAP-6（字典传递描述符）、S2-GAP-3（`^dyn` ABI）、S2-GAP-8 | 泛型 `T` 的 `Send` 必须作为静态约束而不能放进字典；`*dyn` / `^dyn` 的 `Send` 判定依赖擦除规则 |
| S3-GAP-12（`complete_err` 丢失载荷） | S2-GAP-8 | 完整 16B 错误值跨线程投递时，载荷必须满足 `Send` |
| S3-GAP-17（`E0705` 空洞 A） | **S2-GAP-7**（`effects` / `.await` / 块级 `mask` 没有文法） | “闭包类型是否携带 `effects`”取决于文法补全 |
| S3-GAP-19（后缀 `!`、闭包错误通道） | S1-GAP-14、S2-GAP-7 | 文法补全时一并定义后缀 `!` |
| S3-GAP-13（`spawn` 闭包轨道） | S1-GAP-5（`^fn` 裸标识符捕获记法） | 捕获表要一起重排 |
| S3-GAP-23（示例违约） | S1-GAP-2（`AllocNative` 归类）、S2-GAP-5（副作用标签集） | 示例修订随这两项的统一裁定进行 |

---

## 5. 缺陷汇总表（S3-GAP-1 ~ S3-GAP-25）

| 编号 | 严重度 | 位置 | 缺陷 | 修复建议（S3-PATCH） |
| :--- | :---: | :--- | :--- | :--- |
| S3-GAP-1 | 🔴 | 形式化 §3.4 / §4.5.2 / §9；07 §2.1 / §3 | `Send`/`Sync` 没有合成规则；`*fn` / `*dyn` 擦除后可携带 `^T` 跨线程（§4.5.2 明文放行）；`SyncContext` 是运行期枚举，`E0704` 没有静态执行点；“同域”约束只出现在 16 的括注里 | PATCH-1：§3.4 增设 `Send`/`Sync` 归纳规则，擦除类型默认 `!Send`；§4.5.2 加 `Send` 前提；类型化的 `spawn_local` / `spawn_parallel` 入口；`E0704` 改为“跨堆域” |
| S3-GAP-7 | 🔴 | 形式化 §7.1 / §4.1 / §4.3 / §8；07 §1.2.2；16 §2.1 | 帧内 SSO 视图、`[N]T` 切片、`>16B` / `mut` 形参的隐式取址 ABI，使帧内存在自引用指针，“免 `Pin`”定理不成立；`StrSliceView` 没有定义；内联子帧的嵌套根不会被改嫁 | PATCH-7：新增视图跨挂起点禁令（建议 `E0712`）；`Async` 函数形参不传调用方帧地址；子帧指针化或递归改嫁 |
| S3-GAP-8 | 🔴 | 形式化 §7.1；07 §1.2.3；16 操作 1；01 §6.4 | 取消析构表只列直接 `^T` / `*T`（各卷还不一致），漏掉 `String` / `Shared` / 容器 / 子帧 / waiter；按种类分组而非 LIFO；先摘根，而帧局部 `drop: AllocGC` 未被 `E0213` 禁止，`in_finalizer` 也未置位，形成 GC 窗口 | PATCH-8：取消 = 在挂起点插入隐式 `return`；内层子帧先取消；所有 `NeedsDrop` 按 LIFO 析构；最后摘根；整个过程置 `in_finalizer` |
| S3-GAP-9 | 🔴 | 07 §2.2 | 被取消的 waiter 残留在 `CompletionCell` 中，导致 UAF / 恢复错帧；等待端自己析构 `Pending` cell 时，RAII 保护会唤醒正在销毁的帧；cell 的所有权模型与等待端 API 都没有定义 | PATCH-9：拆分为 Sender / Future 两端；取消时先 CAS 注销 waiter；按带代际号的帧槽位投递；`Abandoned` 只在生产端析构时触发 |
| S3-GAP-10 | 🔴 | 07 §2.3 / §3；形式化 §7.1 | 同步的 `ACTION_CANCEL` 停不下正在其他线程上运行的 `WorkStealing` 子任务；`ensures active_count == 0` 在取消路径上无法满足；父帧释放了子任务借用的数据源 | PATCH-10：两阶段取消（请求 + 汇合）；父帧析构被借用的局部变量之前必须等待汇合；在裁定之前禁止 `WorkStealing` 子任务借用父帧数据 |
| S3-GAP-11 | 🔴 | 05 §3.2 / §4；16 操作 3；形式化 §8 | Tier-2 载荷位于子纤程槽中，`stitch_from_child` 只复制轨迹不复制载荷，子纤程释放后载荷悬垂、`drop_payload_fn` 双重释放；16 写“线程本地”，与其他卷的“Fiber 局部”矛盾 | PATCH-11：统一为 Fiber 局部；`SPAWN_JOIN` 嫁接点做载荷搬迁；子纤程控制块在错误被消费前不得释放 |
| S3-GAP-16 | 🔴 | 形式化 §4.3 第 3 条 / §5.2；01 §6.3.6；07 §5.2 | `lock` / `read` / `write` 闭包可返回被保护载荷的 `str` / `[]T` / `dyn` 视图，`E0207` / `E0709` / `E0205` / `E0215` 都不拦截，锁释放后形成数据竞争与 UAF | PATCH-16：闭包形参作为临界区借用绑定，不计入 `AllowedParams`；`R` 必须满足 `¬IsView`；扩展 `E0709`；与 S1-PATCH-3 合并 |
| S3-GAP-2 | 🟠 | 16 §1.2；07 §2.1 | `WorkStealing` worker 有没有 `JnGcHeapDomain` 未定义：fiber 体内的 `^T` 临时对象分配到哪里、`@tls static` 是否实例化，都没写 | PATCH-2：推荐静态禁止 `WorkStealing` 投递函数的传递闭包含 `AllocGC` |
| S3-GAP-3 | 🟠 | 07 §6.1.2；16 §1.2；形式化 §7.2.2 | `E0706` 的覆盖面三卷不一致；`StrandSerial` 迁移线程时 `ThreadLocal<T>` 跨 `.await` 不报错；`@tls static`（域局部）与 OS TLS 被混为一谈；`FiberLocal<T>` 没有定义 | PATCH-3：按“可能迁移的上下文 × TLS 种类”重写 `E0706`；定义 `FiberLocal<T>` |
| S3-GAP-4 | 🟠 | 07 §2.1.2 | `block_on` / `drain_ready` 在 continuation 内部重入，使 `active_running` 变为 2，违反强制不变式，并可能形成栈序死锁 | PATCH-4：continuation 内禁止 `block_on`（静态 + 运行期 `ReentrantBlockOn`） |
| S3-GAP-12 | 🟠 | 07 §2.2；05 §4 | `complete_ok(mut sync_ctx, ...)` 的显式上下文参数可以把 `!Send` 帧投错上下文；`T` 缺少 `Send` 约束；`complete_err` 只传 64 位错误码，载荷丢失，第 0 帧写进谁的轨迹也没写 | PATCH-12：waiter 登记时记录自己的上下文；`T: Send`；`complete_err` 传完整 16B 错误值 |
| S3-GAP-13 | 🟠 | 07 §2.3 / §3；03 §4.3；形式化 §4.5.2 | `FiberScope` 零拷贝借用 ↔ “异步入队只收 `*fn`，禁止栈借用（`E0205`）” ↔ `fn[own ptr]` 不合法，三方矛盾 | PATCH-13：给出 `FiberScope.spawn` 正式签名，03 §4.3 增设“结构化作用域入队”行 |
| S3-GAP-17 | 🟠 | 07 §6.1.1 / §5.2；01 §6.3.6；05 §6.2；形式化 §7.2.1 | `E0705` 只扫守卫局部变量：`Shared` 闭包内 `.await`（副作用自动透传）会跨挂起点持锁，导致死锁 / 异线程解锁 UB；`@non_suspendable` 不沿包含关系传递 | PATCH-17：持锁区间（含闭包体）内禁止 `.await`；闭包隐含 `ε ∌ Async`；新增 `NonSuspendable(τ)` 归纳 |
| S3-GAP-18 | 🟠 | 形式化 §7.2.4 / §9；07 §6.1 / §6.2；14 | “必须用 `lock_pair`”没有诊断码，`E0708` 码号悬空；`Shared` 无法绑定层级；`lock_pair` 拿同层锁时违反 `level > max_held`；单个 `u16` 无法在非 LIFO 释放后恢复 | PATCH-18：定义 `E0708_NESTED_LOCK_WITHOUT_TOTAL_ORDER`；增加层级参数；`lock_pair` 对同层豁免；Fiber 级层级栈 |
| S3-GAP-19 | 🟠 | 07 §6.3.2 / §1.1.2 / §5.2；形式化 §1.4 | `lock` 争用时隐式挂起 fiber，与“显式 `.await`”原则冲突，也不是帧状态，取消无法执行；闭包错误通道未定义；后缀 `!` 没有语义 | PATCH-19：`Shared` 锁只阻塞 OS 线程；fiber 感知的锁一律走 `AsyncMutex.lock().await`；闭包为 `-> R ! E`，错误路径也解锁 |
| S3-GAP-20 | 🟠 | 07 §6 / §6.3 | 等待图无法表示 `RwLock` 的多读者所有者（读→写升级检测不到）；非锁等待成环检测不到；`D = 16` 截断与并发遍历误报，与“100% 闭合”的措辞不符 | PATCH-20：声明检测器的能力边界；扩展 `E0707` 覆盖读→写升级；规定超深与误报的处理 |
| S3-GAP-5 | 🟡 | 07 §2.1 | `DeterministicSim` 的堆域、`AllocGC`、锁、真实宿主副作用语义均未定义 | 规定为“单 `ThreadPinned` 域 + 虚拟时钟”，禁止真实宿主副作用 |
| S3-GAP-6 | 🟡 | 16 §1.2；形式化 §4.2 `E0213` | 全局 `static Shared` 的懒初始化线程安全、`E0213` 是否传递、析构时机均未定义 | `OsOnce` 懒初始化 + `static` 永不析构 |
| S3-GAP-14 | 🟡 | 07 §1.2.1 | 活跃变量打包没有把隐式 `drop` 算作一次使用，作用域跨挂起点的 `NeedsDrop` 变量可能不进帧 | 隐式析构点计入活跃区间 |
| S3-GAP-15 | 🟡 | 05 §4；形式化 §8 | `await_state` 只有 10 位，而 `__state` 的挂起点数量不设上限 | 饱和存储或编译期诊断 |
| S3-GAP-21 | 🟡 | 07 §5.2 / §6.2.1；形式化 §7.2.4 | `lock_pair` 有三种签名；`lock_all` 没有定义 | 以闭包式 `Shared.lock_pair` 为准统一 |
| S3-GAP-22 | 🟡 | 01 §5.4；05 §6.3；07 §6.1；形式化 §5.2 / §9 | 守卫名称有四套；`E0709` / `E0707` 的范围各卷表述不同；`Sync` 副作用与 `Sync` 特征同名 | 统一守卫全集与码义；`Sync` 消歧 |
| S3-GAP-23 | 🟡 | 07 §5.2 / §3 | 示例闭包未写捕获列表（违反 `E0212`）、缺少 `AllocNative`、`fn[own ptr]` 不合法 | 随 S1-PATCH-2/5 修订示例 |
| S3-GAP-24 | 🟡 | 07 §4 / §5；01 §6.3.6 | 四套原子类型并存，相互关系未定义 | 增补原子类型谱系表 |
| S3-GAP-25 | 🟡 | 16 第 408 行；07 §6.1 标题；路线图 | `Option<T>` / `Result<T, E>` 残留；码段标注不一致 | 随 PATCH-18 统一 |

**统计**：🔴 7 项（S3-GAP-1 / 7 / 8 / 9 / 10 / 11 / 16），🟠 9 项（S3-GAP-2 / 3 / 4 / 12 / 13 / 17 / 18 / 19 / 20），🟡 9 项（S3-GAP-5 / 6 / 14 / 15 / 21 / 22 / 23 / 24 / 25），合计 25 项。

---

## 6. 结论

1. **主干通过的部分**：`__state` 编码、帧内复合根的 $O(1)$ 改嫁协议、`E0704` 的规则文本、`Shared<T, Mode>` 的单次分配布局与 `¬ContainsManaged` 前提、Retain-Before-Publish、`*in(local)` 禁止跨 `.await`、同锁重入的等待图兜底，在 07 / 01 / 16 / 形式化四卷之间是一致的。GC 卷经过三轮推演之后，与并发卷的接口（帧根、`@tls static`、域切换）基本对齐。
2. **七项致命缺陷可以归到三个尚未形式化的概念上**：
   - **“堆域”还不是一个类型层面的概念**（S3-GAP-1、S3-GAP-11）：`Send` 没有归纳规则，`SyncContext` 只是运行期枚举，擦除类型可以把 `^T` 夹带过去，结果 `E0704` 写得很硬却没有执行点。
   - **“取消”被当作一次同步 step，而它本应是一种控制流退出**（S3-GAP-8、S3-GAP-9、S3-GAP-10）：只要把 `ACTION_CANCEL` 定义为“在挂起点插入隐式 `return`”，再加上两阶段汇合，析构顺序、waiter 注销、子任务借用这三个问题就能一并收口，并直接复用形式化 §4.2 已有的 LIFO 与覆写协议，不必另立一套析构表。
   - **“借用绑定”在帧和临界区两个场景下又出现了**（S3-GAP-7、S3-GAP-16）：帧内视图（以及隐式取址形参）和临界区闭包形参，本质都是“类型仍是 `T`，生命期却被某个外部事件（挂起 / 解锁）截断”的绑定。这正是 Step 1 §7 建议的形式化 §4.6 借用绑定演算需要覆盖的两个新场景：生命期边界除了词法作用域，还应包括**挂起点**与**临界区出口**。
3. **四道防线目前只真正闭合了“同锁重入”一条**：跨 `.await` 持锁（S3-GAP-17）与跨层级加锁（S3-GAP-18）都存在可构造的绕过路径；锁守卫逃逸的检查只针对守卫值，真正能逃逸的是被保护数据的视图（S3-GAP-16）；等待图有三类盲区（S3-GAP-20）。
4. **建议修复次序**：S3-PATCH-1 / 8 / 16（随 S1-PATCH-3 一起落地借用绑定演算，随 S1-PATCH-12 确定 `NeedsDrop` 成员）→ S3-PATCH-7 / 9 / 10 / 11（帧位置无关性、两阶段取消、跨纤程载荷搬迁，与 S2-PATCH-2 / 8 联动）→ 🟠 九项 → 🟡 九项。
5. 按路线图的约定，本报告**未修改任何规范分卷**。用户确认裁定之后，修复应落在 07 §1.2 / §2 / §6、形式化 §3.4 / §4.3 / §7 / §9、16 §1.2 / 操作 1 / 操作 3、05 §4、01 §6.3.6、03 §4.3 与 14 第 72 / 129 行。完成复审后即可进入 **Step 4（分卷 06 / 09 / 11：`@spin` 元编程、`.jni` 契约与五级 AOP）**。注意 Step 4 场景 3（变参中含 `own *T` 时的展开）会用到本步 S3-PATCH-1 的 `Send` 归纳规则：变参展开后，每个实参的 `Send` 性都需要逐项判定。
