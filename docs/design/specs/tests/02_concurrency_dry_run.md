# vNext 规范推演 · next/02：协程（Fiber）与线程模型 纸面推演报告

> **推演对象**：[`../specs/02_concurrency_and_fiber.md`](../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)（490 行全量，下称「本卷」）
> **推演日期**：2026-10-22
> **推演方法**：与既往 dry-run 一致——通读推演对象 → 通读接口卷 → 设计具体代码场景纸面执行（逐条走规范规则求确定结论）→ 记录发现与核验通过项。交叉核对卷：MVP 公理层 [`../../mvp/specs/core/01_types.md`](../../archive/v0.2-working-specs/specs/core/01_types.md)（类型四分法、String 三态、F2 元素三分流）、[`../../mvp/specs/core/02_ownership_and_borrowing.md`](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（σ 状态机、§4.6 借用绑定、F5/F7/F8）、[`../../mvp/specs/core/03_views_and_origin.md`](../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md)（IsView/Origin/Live、F5 闭包谓词两分）、[`../../mvp/specs/core/04_errors_and_effects.md`](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（§5 effect 推导制）；vNext 侧 [`../specs/01_traits_and_generics.md`](../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（trait 约束文法）、[`../specs/03_gc_and_managed_heap.md`](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)（§2.4 无条件 `!Send`）；修复方案 [`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)（§7 `Handle<T>`、§8.4 第 3 条 `!Send` 落锤）；旧推演 [`../../archive/v2.0/tests/07_concurrency_and_fiber_dry_run.md`](../../archive/v2.0/tests/07_concurrency_and_fiber_dry_run.md)（S3-GAP/PATCH 与 §3.2 四层攻击基线）。
> **覆盖要求**：本卷附录 C 第 3 条四项（① `SyncContext` × §5.1 矩阵、② §1.4 两阶段取消逐状态、③ §8.1 四层攻击闭环、④ §6.2 × core/02 §4.6 合并）+ 任务专项（三层诊断层间衔接、`mask [Sync]` 零逃逸、E0704 `static` 分流、Send/Sync L0 硬保证、挂起点分析、`Handle`/`BorrowGuard` `!Send` 承载）。
> **严重度约定**：🔴 内存安全破坏/语义矛盾；🟠 规则缺失/歧义/无法判定；🟡 措辞/小问题。

---

## 0. 结论先行

**有条件通过** —— 计数：🔴 1 / 🟠 7 / 🟡 8。

主体架构闭环成立：三层诊断的层间职责划分清晰且四层攻击全部闭合（旧推演的两个 ❌ 与一个 ⚠️ 均被本卷规则修复）、两阶段取消逐状态可推、`E0704` 域边界与 `static` 分流逐场景可判定、`mask [Sync]` 的诚实防火墙定位自洽。但按附录 C 准出标准（0 个 🔴），本卷**尚不能登记准出**：

- **F-01（🔴）**：§5.1 结构归纳未覆盖视图类型 `str`/`[]T`，`Send` 判定悬空——而 §1.1 自己的首个示例就是 `async fn fetch(url: str)`，该洞直接开在规范自带语料上；
- **F-02（🟠，Handle 落地前置缺口）**：§5.1 无「显式否定标记」基例，2026-10-22 落锤的 `Handle<T>` / `BorrowGuard`（物理形态均为标量聚合）按结构归纳会被误判 `Send ∧ Sync`，本卷 `!Send` 机制**不能自然承载**这两个新类型，必须增设否定标记基例方可承载（详见 §2 F-02）。

修复 F-01/F-02 及全部 🟠 后，对受影响场景复跑即可，无需推翻任何架构性设计。

---

## 1. 核验通过项（确认闭环，勿误报）

### V1 §8.1 四层攻击拦截闭环重跑（附录 C 项 ③）——全部闭合

对照旧推演 §3.2 的四个攻击向量逐行重跑：

| 攻击（持锁区间内） | 本卷防线 | 结论 |
| :--- | :--- | :--- |
| ① 临界区闭包体内 `.await` | `E0705` ②：`lock`/`read`/`write` 形参类型为非 async `fn` 种类，async 闭包**类型层面进不了形参**，函数种类判定无歧义（本卷 §8.1 表行 1） | ✅ 旧 ❌（S3-GAP-17 空洞 A）闭合 |
| ② 重入同一锁对象 | 静态可判别同一对象 → `E0707`；别名情形 → §8.4 等待图第 1 步 `owner == Self` 自闭合返回 `SyncError.DeadlockCycleDetected`（前提：重入必使快路径 CAS 失败进慢路径，成立） | ✅ 闭环 |
| ③ 嵌套加锁未走全序 | `W0708` 结构化警告（裁定 2 降级）+ `LockLevel` 运行期 `LockOrderViolation` + 等待图兜底 | ✅ 旧 ⚠️（`E0708` 码号悬空）实体化为 `W0708`，三层各有职责 |
| ④ 临界区借用/守卫逃逸 | §6.2 第 1 条：闭包返回 `R` 必须 `¬IsView(R)`，违者 `E0709` | ✅ 旧 ❌（S3-GAP-16）闭合，见 V8 补充推演 |

### V2 §1.4 两阶段取消逐状态推演（附录 C 项 ②）——状态机走通

场景：

```jenny
async fn parent(ctx: SyncContext) -> i64 ! TaskError {
    var scope = FiberScope.new(ctx)
    val (tx, rx) = completion_channel<i64 ! AnyError>()
    scope.spawn_local(fn[rx]() -> void {      // 子任务 C，同域，挂起于 rx.await
        val v = rx.await catch { return }
        consume(v)
        return
    })
    val s = String.from("header")              // NeedsDrop 局部
    val v = slow_io().await                    // ← 父帧在此挂起点收到 ACTION_CANCEL
    return v
}
```

逐步推演（父帧 `__state == 1` 处收到 `ACTION_CANCEL`）：

1. **(a) 递归取消 + 注销**：先对子任务槽递归下达取消——C 挂起于 `rx.await`，属「挂起中的子任务」，下一次调度以 `ACTION_CANCEL` 步进；C 的取消步进先 **CAS 注销**其在 `CompletionFuture` 的 waiter 登记（§3 契约 4），再析构、置 `-2`。父帧同步注销自身在 `slow_io` 完成信源的登记。✔ 顺序明确（内层先于外层）。
2. **竞态**：若 `tx.complete_ok` 与 CAS 注销并发——代际号帧槽位保证最多一方生效（§3 契约 4「代际不匹配静默丢弃」），不会产生「唤醒已释放帧」UAF。✔（竞态输家的恢复路径文字未写全，记 F-13 🟡，不构成安全洞。）
3. **(b) LIFO 析构**：父帧对 `σ = Alive` 的 `NeedsDrop` 局部按声明逆序析构——`s`（后声明）先于 `scope`（先声明）。但 `scope` 的析构必须等 `active_count == 0`（§1.4 第 3 条），而 C 借了父帧数据（本例经 `fn[rx]` 借 `rx`）——**汇合阶段挂起父帧析构**，C 完成后 `active_count` 归零，父帧才继续析构 `rx` 等被借局部。✔ 与「隐式 `return` 复用 core/02 §3.2 LIFO」兼容：汇合是析构序列中的一个可挂起等待点，不另立析构表。
4. **(c) 收尾**：置 `-2`、摘影子槽、释放帧。影子槽在整个取消步进期间保持注册（GC vNext 下根随帧存活），无旧「先摘根再析构」窗口。✔
5. **WorkStealing 变体**：若 C 是正在其他 OS 线程运行的 `spawn_parallel` 子任务——§1.4 第 1 条明示不可同步停止，C 在下一挂起点/`check_alive` 自进取消分支；汇合阶段保证父帧等其终止。配合 §4「WorkStealing 子任务禁止借用捕获父帧数据」的保守底线，父帧被借局部的析构在 C 终止前不可发生，旧 S3-GAP-10 的跨线程 UAF 无从发生。✔
6. **附录 B-2 交互**：父帧取消是多步进过程（异步析构），汇合期间父帧挂起、由域调度器驱动，**不触发** `block_on` 重入（§2.2 禁令只约束 Continuation 步进期内调 `block_on`）。二选一的张力在「异步析构」取向下自洽。✔

### V3 `E0704` × `static` 分流 × §5.1 合法性矩阵（附录 C 项 ①）——逐场景可判定

```jenny
static cfg: Shared<AppConfig, ReadOnly>     // ✅ 全局 static 唯一合法非常量形态（T: Send ∧ ¬ContainsManaged）
static k_max: i64 = 64                      // ✅ 编译期常量
static cache: HashMap<i64, i64>             // ❌ E0704：可变非 Shared（§5.2 表行 1 + §10 反例 4）
@tls static pool: Vec<^Node>                // ✅ 域局部，GC 根置 JN_GC_RC_IMMORTAL
```

四种 `SyncContext` × 帧类型矩阵（依 §2.3 类型化入口 + §5.1 归纳）：

| 帧内容 ↓ / 入口 → | `spawn_local`（同域） | `spawn_parallel`（WorkStealing） |
| :--- | :--- | :--- |
| 含 `^Node` 捕获 | ✅ 同域不变式满足 | ❌ `E0704`（`^U ⇒ ¬Send`，§5.1 基例 3） |
| 仅 `own *Packet` + 标量 | ✅ | ✅（`Send(*U) ⇔ Send(U)`，聚合同为标量） |
| `String` 捕获（`fn[copy]`） | ✅ | ✅（`String` 基例 Send+Sync，`copy` retain 出独立值） |
| 含 `str` 视图 | ✅ 同域 | **无法判定**——见 F-01 🔴 |

矩阵中唯一无法得出确定结论的格子正是 F-01。

### V4 `mask [Sync]` 诚实防火墙闭环

```jenny
impl Engine {
    pub fn get(mut self, key: i64) -> i64 {     // trait 接口侧零 effect 面
        mask [Sync] {
            val g = self.mtx.lock()              // OsMutexGuard，@non_suspendable
            return self.table[key]               // g 在 mask 作用域出口析构——合法
        }
    }
}
```

- 持锁动态区间在函数内闭合 → 推导集**不含** `Sync`（§8.2 推导规则），trait 抽象接口永远无需为同步实现细节标注（§8.2 末条）。✔ 与 core/04 §5 推导制衔接一致（签名无 `effects [...]` 子句）。
- 逃逸面：`return g`（守卫出 mask 作用域）→ `E0709` 拦截；mask 场景进 `spindle audit` 的 `effect_mask_audit_signals`。✔ 与 AGENTS.md 铁律（`E0709_MASKED_LOCK_ESCAPE` 零逃逸 + 审计汇总）逐字吻合。

### V5 挂起点分析：`E0712` + 活跃变量打包 + `E0705`/`E0706` 的判定机制

- `E0705` ② 经函数种类判定（async 闭包与非 async 形参类型不同类），**无歧义**——这是把旧 GAP-17 从「扫守卫变量」改为「种类判定」的直接收益。✔
- `E0706` 按 §7.2「可能迁移的上下文 × TLS 种类」矩阵逐格可判定（`ThreadLocal` 在 `WorkStealing`/`StrandSerial` 禁跨 `.await`；`@tls static` 仅 `StrandSerial` 允许；`FiberLocal` 恒允许）。✔
- §1.2 活跃变量打包把 `NeedsDrop` 隐式析构点计入活跃区间，与 §1.4 取消路径的 LIFO 析构共用同一份帧布局——取消路径与同步路径析构一致性由构造保证。✔
- `E0712` 的自帧视图案例（§10 反例 3 形态）机制方向正确：帧按值搬移时自引用视图悬垂必须静态拒。但其**判定依据**有缺口，见 F-07 🟠（核验其机制、质疑其判定规则，不矛盾）。

### V6 `DeterministicSim` 的「争用即报死锁」建模在 `E0705` 前提下成立

§6.3 保证 `Shared` 锁只阻塞 OS 线程、持锁方永不为挂起中的 Fiber；`E0705` 保证持锁区间无挂起点。推论：在单线程枚举的 sim 中，持锁 Fiber 必是**当前正在运行**的 Fiber，锁的获取-释放在同一调度步内完成，正常程序**不存在争用窗口**；sim 中一旦出现争用，只剩同锁重入或真死锁两种可能——「争用即确定性报 `DeadlockCycleDetected`」是可靠建模而非近似。✔（该论证只覆盖 `Shared` 锁与 OS 锁，不覆盖 `AsyncMutex`，见 F-05。）

### V7 Send/Sync L0 硬保证与 core/02 所有权交互的正例面

- `own` 移交跨线程：§10 正例 1 `*fn[own pkt]`（`pkt: *Packet`）——`own` 移交使源绑定置 `Moved`（core/02 §3.1.4），捕获清单显式（`E0212`），`Send(*Packet)` 按 §5.1 递归成立。✔
- `Shared<T, Mode>` 归 `SharedValue`，core/02 §3.1 规则 5 分流自动覆盖（core/02 附录 B 衔接承诺兑现）；`val worker_cfg = cfg` 自动 retain，跨线程共享只读载荷的原子性前提见 F-15 🟡（前提需补强，规则本身闭环）。
- `lock_pair` 按地址全序 + 同层豁免（§6.4），`transfer` 示例（§6.1）在 `fn[copy amount]`（`i64` 为 `TrivialCopy`，core/02 §4.6 合法）下走通。✔

### V8 §6.2 临界区借用 × core/02 §4.6 合并推演（附录 C 项 ④）——逃逸通道全部封堵

除返回通道（`R` 须 `¬IsView`，V1-④）外，补推**捕获通道**：

```jenny
var stolen: str = ""
acct.lock(fn[mut stolen](a: Account) -> void {
    stolen = a.name.as_str()       // 拒：a 为临界区借用绑定（宿主=锁载荷），
    return                         // 视图赋给比宿主长寿的绑定 → 三禁忌第 3 条（core/02 §4.6）
})
```

`a` 的借用生命期被临界区出口截断（§6.2 将其定义为借用绑定演算的新场景，生命期边界 = 词法作用域 ∪ 挂起点 ∪ 临界区出口），视图经 `a` 溯源后赋值给外层 `stolen` 命中「禁逃逸」禁忌。✔ 返回、捕获两条通道均闭合。

---

## 2. 发现清单（按严重度排序）

### F-01 🔴 §5.1 结构归纳未覆盖视图类型，`Send(str)`/`Send([]T)` 判定悬空

**场景**：

```jenny
async fn fetch(url: str) -> String ! NetError {     // 本卷 §1.1 自带示例签名
    val resp = http::get(url).await?
    return resp.body
}

fn drive(ctx: SyncContext, page: String) -> void {
    val f = fetch(page.as_str())                     // 冷的 Fiber，帧内含 str 字段
    ctx.spawn_parallel(own f)                        // §2.3：要求 Send(<Fn>_Frame)
    return
}
```

**涉及条款**：本卷 §5.1（归纳规则）、§2.3（`spawn_parallel` 以 `Send(<Fn>_Frame)` 为检查）、§1.1（示例即含 `str` 形参）；core/03 §1.1（`IsView(str)`）。

**分析**：§5.1 的归纳只有五路——基例（标量/`literal`/`String`/`Shared`/`WeakShared`）、`*U`、`^U`/`weak ^U`、聚合、擦除类型。`str` 与 `[]T` 是内建视图类型（16B `{ptr, len}`），**不在任何一路**：不是标量、不在基例名单、不是 `*U`、无命名字段故「聚合」不适用、也不是擦除类型。`Send(str)` 在规则下**无定义**。若实现按位宽把它读成「两个标量的聚合」，则误判 `Send` → 上述代码放行，WorkStealing worker 持有一条指向父域（可能已析构/已迁移）的视图——跨线程 UAF。这与旧 S3-GAP-1（`Send`/`Sync` 无合成规则）同类，是合成规则的残留缺格；且它开在规范自己的示例签名上（`fetch(url: str)` 的帧恰好含 `str`），不是边缘案例。

连带缺口：视图的**特征四分归属**（core/01 §1 表未列 `str`/`[]T`）未定义，进而 `fn[copy s]`（`s: str`）是否合法也随之悬空（`copy` 捕获要求 `TrivialCopy ∨ SharedValue`，core/02 §4.6）——若误判 `TrivialCopy`，视图可经 `copy` 捕获绕过借用检查进入 `*fn`。

**修复建议**：§5.1 增设基例 `IsView(τ) ⇒ ¬Send ∧ ¬Sync`（视图无 retain，跨域发送即悬垂；同域内视图本就可借 `spawn_local`/汇合协议使用，无表达力损失）；core/01 §1 四分法表补注「视图类型不属 `TrivialCopy`」（或单列视图谓词与四特征正交），`copy` 捕获对视图报 `E0205` 变体。

### F-02 🟠 §5.1 无「显式否定标记」基例——`Handle<T>`/`BorrowGuard` 的 `!Send` 落锤无法自然承载（Handle 落地前置缺口）

**场景**（依修复方案 §7：`Handle<T>` 物理形态 `{ idx: i32, gen: i32 }`，索引**域级**对象池）：

```jenny
async fn leak_handle(ctx: SyncContext, h: Handle<Session>) -> void {
    ctx.spawn_parallel(*fn[copy h]() -> void {   // h 纯标量位模式
        use_handle(h)                             // worker 无线程私有域 → 跨域访问池
        return
    })
    return
}
```

**涉及条款**：本卷 §5.1；[`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md) §8.4 第 3 条（2026-10-22 落锤：`BorrowGuard` 为 UniqueMove、`!Copy`、**`!Send`**，`Handle<T>` 同理 `!Send`）；next/03 §2.4（`weak ^T` 无条件 `!Send` 的先例）。

**分析**：`Handle<T>` 与 `BorrowGuard` 的物理形态都是标量聚合（`{i32, i32}` 或索引+计数指针），按 §5.1 结构归纳只能落在「聚合 ⇒ ∧字段」一路，**误判 `Send ∧ Sync`**——与落锤裁定直接矛盾。其 `!Send` 的理由（绑定域级池、借用计数非原子）是**域亲和性**而非结构性质，与 `weak ^T` 完全同构：next/03 §2.4 当年也踩过「`weak ^T` 结构上是 `TrivialCopy` 故结构归纳误判」的坑（R2-§2.1），修法是**点名列入无条件 `!Send` 基例**。本卷 §5.1 只有 `^U`/`weak ^U` 的点名基例，没有一般的「声明级否定标记优先于结构归纳」条款，因此 `!Send` 机制**不能自然承载**这两个新类型——必须立法后方可承载，承载后全部既有执行点（`spawn_parallel`/通道/`complete_ok`/`static` 分流）自动生效，无需新增检查点。

**修复建议**：§5.1 增设基例：「类型声明携带 `!Send`/`!Sync` 否定标注（或编译器内建否定名单）时优先于一切结构归纳」，并将 `Handle<U>`、`BorrowGuard<U>` 列入内建名单；同时补一条 `¬Sync`——落锤只写了 `!Send`，但跨线程**只读共享** `Handle` 同样会经 `get()` 触及域私有池，`Sync` 必须同否（建议与修复方案 §8.4 第 3 条同步补记）。

### F-03 🟠 `spawn_parallel` 的 `Send` 约束无文法落点

**涉及条款**：本卷 §2.3/§4（签名 `own fiber: Fiber<...>` / `own f: *fn() -> void`，约束只写在注释里）、§5.1 擦除类型放行条件（「仅当接收方签名显式声明 `Send` 约束」）；next/01 §1.1（约束文法只见 `<T: Trait>` 与 `type Frame: Send`）。

**分析**：§5.1 的放行条件要求「接收方签名显式声明 `Send` 约束」，但 Jenny 现有约束文法只能把 trait 界限写在**泛型参数**上；`spawn_parallel(mut self, own f: *fn() -> void)` 的形参是具体类型 `*fn`，无任何语法位置可挂 `Send` 约束。同样，`SyncContext.spawn_parallel(own fiber: Fiber<void ! AnyError>)` 的「帧须 `Send`」也无签名表达。规范依赖一个还不存在的文法。

**修复建议**：二选一——(a) 入口泛型化 `pub fn spawn_parallel<F: Send>(mut self, own f: F)`（`Fiber`/`*fn` 均可用具体类型实参代入，构造点检查自然落在单态化/字典描述符上，与 next/01 §3 双模式兼容）；(b) 为 `*fn`/`Fiber` 形参定义约束后缀文法。倾向 (a)，零新文法。

### F-04 🟠 `FiberScope.spawn_local` 签名与 core/03 §1.1 F5(b) 参数层规则冲突，缺豁免落点

**涉及条款**：本卷 §4（`spawn_local(mut self, f: fn() -> void)`，注释「接受栈借用闭包」）；core/03 §1.1（2026-10-22 F5 修订：任何 `fn(A)->B` 形参**只覆盖本次调用**——被调方不得存入更长寿结构）；core/03 §3.5（`E0205`）。

**分析**：`spawn_local` 把闭包**入队**——存入 `FiberScope` 的队列并在调用返回后执行，这正是 F5(b) 禁止的「存入比调用更长寿的结构」。旧 S3-PATCH-13 的修法是「在控制流卷增设『结构化作用域入队』一行」，但现行 core/03（F5 修订后）并无此行，`E0205` 实现时会把 `spawn_local` 自己的白盒实现连同用户调用一起拒掉；编译器也无从识别哪个库函数享有豁免（无标注机制）。

**修复建议**：在 core/03 §1.1(b) 或 §3.5 增设「结构化作用域入队」豁免条款：接受栈借用闭包入队的函数须以 `ensures` 汇合契约担保（本卷 §1.4 已提供语义），并约定编译器识别方式（内建白名单或属性标注）；本卷 §4 引用该条款。属文本增补，不动架构。

### F-05 🟠 `AsyncMutex` 混合环的覆盖论证不成立（§8.4 第 4 条免责理由错误）

**场景**：

```jenny
async fn cycle(m: AsyncMutex, n: AsyncMutex) -> void {
    val g1 = m.lock().await        // 合法：AsyncMutex 守卫专为跨 .await 设计（非 @non_suspendable）
    val g2 = n.lock().await        // 另一 Fiber 以反序持有 n 等 m → 环
    return
}
```

**涉及条款**：本卷 §6.3（Fiber 感知锁走 `AsyncMutex`、显式 `.await`）、§8.1（`E0705` 只管 `@non_suspendable` 守卫与非 async 临界区闭包）、§8.4 第 4 条（非锁等待不在检测范围，理由：「持锁区间内禁止挂起使此类环无从发生」）、§2.1（sim 中仅写了 `Shared` 锁退化建模）。

**分析**：§8.4.4 的免责理由依赖 `E0705`——但 `E0705` **有意不覆盖** `AsyncMutex` 守卫（否则异步临界区整体不存在）。于是「`AsyncMutex` 等待 + `.await` 等待」的混合环：第一层不拦（守卫可挂起）、第三层不测（非 OS 阻塞锁、非 `Mutex` 类）、第二层**未定义**（§2.1 只说 `Shared` 锁在 sim 退化，`AsyncMutex` 的 sim 建模未写）。环并非「无从发生」，而是三层均无明确归属。

**修复建议**：修正 §8.4.4 措辞（把「无从发生」改为对 `Mutex` 类锁成立、对 `AsyncMutex` 明确归属层）；在 §8.3 补 `AsyncMutex` 的 sim 建模（单线程枚举下其争用同样可确定性报环，与 V6 同一论证），或明示 `AsyncMutex` 等待进等待图节点。

### F-06 🟠 `Sync` 推导项的产生条件与残留处置未定义（core/04 衔接缺口）

**涉及条款**：本卷 §8.2（`Sync` 为第 7 个可消解标签；「闭合即不产生推导项」）；core/04 §5.2（标签表 6 个，`Sync` deferred 注记）、§5.1（grant 边界 `E0204`）；next/01 §1.4.3（`mask [Sync]` 经里氏子集律引用）。

**分析**：§8.2 只定义了**不产生**的条件。正面问「什么产生 `Sync` 推导项」：唯一候选是持锁区间逸出函数（如返回 `OsMutexGuard` 的函数）。此时残留 `Sync` 推导项：(a) 是否要求模块 `allow_effects` 授予（像 `Unsafe` 一样走 `E0204`）？(b) 还是纯审计事实（像 `AllocNative`）？规范未写。任务书预设的「`Sync` 不进推导集而走三层诊断」与文本也不完全一致——文本实际让 `Sync` 进推导集但截断闭合区间；二者需要对齐为一句明确的话。

**修复建议**：§8.2 补两句——`Sync` 推导项的产生条件（锁/守卫/信号量许可的动态区间未在函数内闭合）；残留 `Sync` 一律按推导诊断事实处理（不进 grant、不触发 `E0204`），或反之授予化。按三层诊断架构的哲学，倾向前者。

### F-07 🟠 `E0712` 判定依据「0b10 SSO 态」是运行期物理状态，编译期判定规则未定义；§10 反例 3 理由不成立

**场景**（§10 反例 3 原文）：

```jenny
async fn bad_view() -> i64 {
    val tag: String = "abc"          // 注释称「≤15B → SSO 内联态」
    val v: str = tag.as_str()
    io::tick().await
    return v.len()                   // 拒：E0712
}
```

**涉及条款**：本卷 §1.3（`E0712`）、§10 反例 3；core/01 §3.2（String 三态：字面量赋值得 `0b00` 字面量态，字节驻留 `.rodata` 而非帧内）。

**分析**：两点。(1) 反例 3 的理由与 core/01 矛盾——字面量初始化的 `String` 是 `0b00` 态，其字节在 `.rodata`，**不驻留帧内**，跨 `.await` 物理上安全；要得到 `0b10` 需运行期构造（如 `String.from(...)`）。示例结论（拒）可保留，理由与构造方式需改。(2) 更根本的：`E0712` 的触发条件「`Origin(v)` 含 0b10 SSO 态 String」依赖**运行期位域状态**，而编译期判定需要的是静态规则——对来源不明的 `String` 局部，保守化策略只能是「`String` 局部派生视图跨 `.await` 一律拒」（误拒 `0b00`/`0b01` 两类物理安全情形），规范未写明该保守化规则，实现自由度大到可以各走各的。

**修复建议**：§1.3 把判定规则写死为静态可判形式，例如：「`String` 局部派生的视图跨 `.await` 一律报 `E0712`，编译期可证 `0b00`（字面量初始化且全程零拷贝传递链）者豁免」；修正反例 3 的构造（改用 `String.from("abc")` 类运行期短串）与注释。

### F-08 🟠 等待图节点身份未定义：裸 OS 线程持锁时 `waiting_for` 无处登记

**涉及条款**：本卷 §8.4 第 1–2 条（快路径写 `owner_actor_id`、慢路径设 `self.waiting_for`）；§7.1（`std::thread::sync` 守卫全集供裸 OS 线程使用）；§6.4（层级栈明确放在 **Fiber 控制块**，「非 OS 线程，避免迁移串台」——同一问题在 §8.4 未做对应交代）。

**分析**：`std::thread::sync` 的 `OsMutex`/`SpinLock` 可被**无 Fiber 的裸 OS 线程**持有。§6.4 的层级栈明确选址 Fiber 控制块，但 §8.4 的 `owner_actor_id` 之「actor」与 `waiting_for` 指针的存放位置未定义：若也在 Fiber 控制块，裸线程持锁/等锁时无登记处，等待图对 `std::thread` 锁整类失明（与其「生产兜底」定位不符）；若在 OS 线程局部，则 Fiber 迁移时 `waiting_for` 链遍历跨两种节点，规则未写。

**修复建议**：§8.4 补节点定义——等待图节点 = OS 线程（每线程一个登记槽，`waiting_for` 存线程局部），持锁 Fiber 的归属经其当前宿主线程表示；或明示等待图仅覆盖 Fiber 持锁、`std::thread` 锁出范围。前者与「`Shared` 锁只阻塞 OS 线程」的语义更自洽。

### F-09 🟡 §4 `spawn_local` 注释病句，汇合保证的表述歧义

§4 签名注释「被借用源驻留父帧，子任务不早于 FiberScope 汇合完成前访问之」是双重否定病句，可读出两种相反含义。建议改为「子任务对被借用源的访问全部早于 FiberScope 汇合完成；汇合完成后父帧方得析构被借局部（§1.4 第 3 条）」。

### F-10 🟡 §10 正例 1 两处表面瑕疵

```jenny
async fn process_all(scope: FiberScope, own pkt: *Packet) -> void ! TaskError {
    scope.spawn_parallel(*fn[own pkt]() -> void { handle(own pkt); return })
    return
}
```

(1) §4 的 `spawn_parallel` 是 `mut self` 方法，而 `scope` 是默认只读借用形参——按 core/02 §2.1 前提（`mut` 要求 `Alive`），应写 `mut scope: FiberScope`；(2) `spawn_parallel` 返回 `void ! TaskError`，示例丢弃错误值未写 `?`/`catch`。正例语料是门禁锚点，需修正。

### F-11 🟡 `@non_suspendable` 的声明点未点名

§8.1 的 `E0705` 以「`@non_suspendable` 守卫的活跃区间」为对象，§7.1 列出了守卫全集（`SpinLockGuard`/`OsMutexGuard`/…），但**哪些类型携带 `@non_suspendable` 标注**全卷未写（`AsyncMutex` 守卫的反面清单同样依赖此信息）。建议在 §7.1 表或 §8.1 补一句「§7.1 守卫全集除 `AsyncMutex` 守卫外一律 `@non_suspendable`」。

### F-12 🟡 `DeterministicSim` 的投递入口与禁止清单不全

§2.1 未点名 `DeterministicSim` 走哪个类型化入口（逻辑上是 `spawn_local` 等价物，但含托管状态的帧在 sim 中如何建模未写）；静态禁止的推导集清单列了 `IO`/`Net`/`FileSystem`/`Env`/`Process`，未含 `Unsafe`（解引用裸 C 指针的函数进确定性沙箱同样破坏可回放性）。

### F-13 🟡 CAS 注销与并发 `complete` 的竞态输家路径未逐字规定

§3 契约 4 规定了「代际不匹配静默丢弃」，但「注销 CAS 失败（完成已投递）→ 帧按已完成恢复一次 → 取消标志在下一挂起点/`check_alive` 生效」这条衔接链未写（§1.4 第 1 条只覆盖「正在运行」的子任务，未覆盖「恰好被完成唤醒」的挂起子任务）。语义可推（V2 第 2 步），但准出级规范应写死。

### F-14 🟡 通道 `send` 一刀切要求 `Send`，对同域通道过严

§7.1 规定 `BoundedChannel.send` 载荷一律要求 `Send`（§5.2 执行点），但 `E0704` 的触发条件是「**跨** `JnGcHeapDomain` 传递」——同一 `ThreadPinned`/`StrandSerial` 域内两 Fiber 经通道传 `^T` 物理上安全，被一并拒绝。若是保守裁定（通道可跨上下文移动、类型层面无法区分），建议注明「有意过严」及理由；否则需通道类型分流。

### F-15 🟡 `String` 的 `Send + Sync` 前提（0b01 RC 原子增减）未在 core/01 写明

§5.1 基例称「`String` 为 `Send + Sync`（不可变 + 原生 RC 原子增减）」，但 core/01 §3.2 只写 `{ rc: u32, hash_cache: u32 }` 头布局，**未写原子性**。MVP 单线程下无影响；本卷回归时须同步修订 core/01（或在本卷注明该修订为回归前置），否则 `retain`/`release` 跨线程是数据竞争。

### F-16 🟡 `async fn` `mut` 形参「返回时写回」在取消路径的语义未定义

§1.3 保障二：`mut x: T` 形参在被调方帧内建副本、**返回时写回**。取消路径（§1.4 隐式 `return`）下被调帧中道销毁——调用方绑定是保持原值（写回不发生）还是获得部分修改？语义未写。鉴于取消 = 隐式 `return`，建议明示「取消路径不执行写回，调用方绑定保持进入调用时的值」，并与 core/02 §2.1 的 `MutBorrowed` 恢复语义对齐。

### F-17 🟡 §7.2 矩阵只覆盖「跨 `.await` 借用」，普通访问情形未写

`WorkStealing` worker 无 `JnGcHeapDomain`，`@tls static` 在其上**根本无实例**——但 §7.2 表只规定了「跨 `.await` 借用禁止」，对 `WorkStealing` 中**普通访问** `@tls static`（不跨挂起点）的处置（编译错误？）未写。

---

## 3. 修复建议优先级

| 优先级 | 发现 | 动作 | 理由 |
| :--- | :--- | :--- | :--- |
| P0 | F-01 🔴 | §5.1 补 `IsView(τ) ⇒ ¬Send ∧ ¬Sync` 基例 + core/01 注明视图非 `TrivialCopy` | 准出标准 0 🔴；开在规范自带示例上 |
| P0 | F-02 🟠 | §5.1 补「显式否定标记优先于结构归纳」基例，`Handle`/`BorrowGuard` 入内建名单，补 `¬Sync` | 2026-10-22 落锤的承载前提；Handle 写入 vNext 规范前必须就绪 |
| P1 | F-03、F-04 🟠 | 入口泛型化（或约束文法）；core/03 补「结构化作用域入队」豁免条款 | 两处「规范依赖不存在的文法/条款」，阻塞编译器承接 |
| P1 | F-05 🟠 | 修正 §8.4.4 免责论证；`AsyncMutex` 归层（建议入 §8.3 sim 建模） | 三层架构的完整性论证有断点 |
| P2 | F-06、F-07、F-08 🟠 | `Sync` 残留处置一句话；`E0712` 静态判定规则 + 反例修正；等待图节点定义 | 歧义类，不改架构 |
| P3 | F-09 ~ F-17 🟡 | 措辞与示例修订、边角条款补写 | 随下一轮修订批处理 |

**复跑范围**（修复后）：F-01/F-02 影响 §2 V3 矩阵与 §2 F-02 场景；F-05 影响 §1 V6 论证边界；其余为定点修订，复跑对应场景即可。

---

## 4. 与任务书前提的一处校正

任务书称「`Sync` 不进推导集而走三层诊断」。文本实际是：**`Sync` 是第 7 个可消解推导标签**（§0、§8.2），只是「持锁区间函数内闭合即不产生推导项」使正常代码的推导集不含 `Sync`；三层诊断是与推导并行的**检查架构**，不是推导的替代。二者的精确衔接（残留 `Sync` 的处置）即 F-06。此校正不改变任何结论，仅供后续引用本报告时对齐术语。
