# W7 独立推演：RISK-1 逃逸 guard 的计数环与域结束泄漏

> **规范基线**：提交 `80e2b03`。
> **范围**：按 [全量纸面推演计划](../../../../plan/archive/full_dry_run_plan.md) W7，推演逃逸 guard 进入句柄对象、`gc` 对象、`shared` 载荷、`@tls static` 的成环与域结束路径；对比现行轻微级泄漏与“guard 不得进入非树存储”的结构性候选修复。只产出裁定材料，不修改规范。
> **边界假设**：采用计划 §2.2：跨域只能经 `Send` 值的 `own` 移交；不推演 FFI / 跨域迁移；`raw T`、动态库共享运行时均不在范围内；`dyn` 分派与类型字典按已正确实现处理；GC 为统一 RC + 整堆后备追踪。guard 布局、分配器、阈值与性能均不判定。片段均为 `jenny fragment` 纸面模型，未宣称解析或运行。
> **结论**：现行协议在所推演路径上未发现 UAF、双重释放或跨域数据竞争；保留句柄表与被保留对象的措施能封住 guard 晚期解锁的 UAF。**实际可构造的永久泄漏不需要自环**：目标表项先于 guard 宿主处理就会泄漏；`gc ↔ handle` 跨存储环则使整组对象被保留。`shared` 载荷已被 `Send` 规则排除，直接句柄自/互环也被读写锁阻挡，RISK-1 附注对这两类的成因描述不准确。`@tls` 持有 guard 在 core/00 与 next/05 附注间存在冲突；即使按允许解读，现行“先析构 `@tls`、后处理句柄表”也能使直接 TLS guard 先解锁。
> **裁定建议**：若目标是“正常域结束不残留 guard、句柄表必然可回收”，应采用**递归、跨包装、实例化后复检的非树存储禁令**；仅禁止四个外层类型直接写 `borrow` 字段不够。若优先保留在非树图中长期保存 guard 的表达力，可保留现行轻微级泄漏，但须接受每次上下文销毁都可能累积进程期泄漏，并修正风险描述与持有矩阵。
> **缺陷统计**：**0 🔴 / 3 🟠 / 0 🟡**。另列结构性修复的裁定前置条件，不把未采纳方案本身计作现行缺陷。
> **覆盖**：12 个场景，4 张矩阵。

## 0. 缺陷汇总与判定口径

| 编号 | 级别 | 位置 | 结论 |
| :- | :-: | :- | :- |
| IW7/D-1 | 🟠 | core/00 §4.1 与 next/05 附录 A RISK-1 | `@tls static × guard` 一格为 ❌，附注却说规范没有限制；卷间冲突，须裁定 |
| IW7/D-2 | 🟠 | next/05 附录 A RISK-1 | “可构造句柄自环/互环”及“guard 可进入 `shared` 载荷”的前提与现行操作/类型规则不符；真实的跨存储环仍成立，风险注记会误导修复范围 |
| IW7/D-3 | 🟠 | core/00 §4.1 | 持有矩阵缺少“句柄对象字段”和“`shared` 载荷”两个引用者行，无法作为本包四类宿主的完整真值源 |

**没有计为缺陷的事项**：现行泄漏是 next/05 §2.2.1 明确选择的轻微级资源损失，不是新发现的内存安全缺陷；候选修复需要新增谓词、诊断与擦除规则，属于裁定工作量，不把“候选尚未展开”另计一项现行缺陷。性能与实现载体不作判断。

## 1. 记号、状态与共同条文

- `E[i].borrow`：句柄表第 `i` 项的读写借用计数；`E[i].gen` 为代际号。
- `rc(X)`：托管对象 `X` 的全部强引用数；`R` 为 GC 根集合；`W` 为后备追踪冻结的白集合。
- `σ(g)=Alive/Moved`：guard 绑定的所有权状态；`g` 死亡时目标计数恰好减一。
- “保留”专指 next/03 §12 第 5 步：被跳过的句柄表项对象及其可达对象不进入最终清扫。
- `H ->gc N` 表示句柄载荷持有强 `gc` 边；`N ->borrow H` 表示 `N` 内 guard 令 `H` 的表项借用计数非零。后者是资源依赖边，不是 GC 强引用边。

共同依据：

1. guard 为 `UniqueMove`、`NeedsDrop`，移动净零、析构恰好解锁一次（[next/05 §4.1–4.2](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)，`next/05_handle_and_runtime_borrow.md:224-255`；[core/02 §2.2、§3.1–3.4](../../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)，`core/02_ownership_and_borrowing.md:49-59,114-181`）。
2. handle 的 `get/get_mut/invalidate` 先校验再改状态；读共享、写独占（[next/05 §2.2–3.1](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)，`next/05_handle_and_runtime_borrow.md:128-140,160-200`）。
3. 句柄表是 GC 复合根，载荷里的 `gc` 边照常计数（[next/03 §3.2、§4.1](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)，`next/03_gc_and_managed_heap.md:197-220,259-275`）。
4. 域结束先终止纤程，再析构 `@tls static` / FiberLocal / 句柄表，再撤根、封闭入口、最终清扫；被保留句柄对象及其可达对象不清扫（[next/03 §12](../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)，`next/03_gc_and_managed_heap.md:583-593`）。
5. 非零借用表项在句柄表处理时 `gen++`、跳过、不析构、不补做；有跳过项则整表保留到进程结束（[next/05 §2.2.1](../../../archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)，`next/05_handle_and_runtime_borrow.md:142-156`）。
6. 轻微级的定义是只损失资源、不影响任何存活值语义（[core/04 §7.2–7.3](../../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)，`core/04_errors_and_effects.md:358-374`）。

## 2. 场景推演

### S1　局部 guard：词法出口先解锁，随后可失效（正例）

```jenny fragment
fn local_checkout(h: handle Session) -> void ! HandleError {
    val g: borrow Session = h.get()?
    print(g.user_id)
    drop g
    h.invalidate()?
    return
}
```

逐语句状态：

1. `h.get()?`：成功则 `E[h.idx].borrow: 0 -> 1`，`σ(g)=Alive`；`gen` 不变。
2. 只读使用不改变自己的所有权；读锁仍为一。
3. `drop g`：`σ(g)=Moved`，`borrow: 1 -> 0`，出口不再二次解锁。
4. `invalidate()` 看到计数零，`gen++`，完整析构并释放对象；此后旧副本只能得 `Invalid`。

适用条文：next/05 §2.2、§2.3、§4.2（`next/05_handle_and_runtime_borrow.md:128-140,160-176,231-255`）；core/02 §3.4（`core/02_ownership_and_borrowing.md:156-181`）。

结论：✅。这是 guard 所有权确定性的基线；RISK-1 不来自词法内 guard。

### S2　guard 进入独占 `heap` 树：宿主死亡带动解锁（正例）

```jenny fragment
struct SessionSlot {
    saved: borrow Session? = null
}

@safe("saved 只在 heap 树内保存，drop box 时先归还 guard")
fn tree_slot(v: Vec<Session>, i: i64) -> void {
    var box: heap SessionSlot = new heap SessionSlot { saved: null }
    rcheck(v) {
        val g: borrow Session = v[i]
        box.saved = some(own g)
    }
    drop box
    return
}
```

逐语句状态（设 `v` 的运行期借用计数为 `b(v)`）：

1. `box` 是独占树节点，`σ(box)=Alive`，`saved=null`，`b(v)=0`。
2. 围栏内取下标：`σ(g)=Alive`，`b(v)=1`。
3. `own g` 移入字段：旧绑定 `σ(g)=Moved`，所有权转到 `box.saved`，计数仍为一；`box` 仍在同一独占树内。
4. 离开围栏不额外解锁，因为 guard 已作为 owning 字段存活；逃逸由 `@safe` 申明。
5. `drop box` 合成析构 `saved`，`b(v):1->0`；随后释放堆壳，`σ(box)=Moved`。

适用条文：next/05 C17、§4.2、§5.2（`next/05_handle_and_runtime_borrow.md:42,231-255,291-309`）；core/00 §4.1 原生堆对象持 guard 为 ⚠️（`core/00_memory_model.md:103-108`）；core/02 §3.2（`core/02_ownership_and_borrowing.md:139-154`）。

结论：✅。结构禁令不必、也不应误伤这种有唯一析构根的树内保存。

### S3　句柄对象持另一对象 guard，目标先处理：无需成环也泄漏

```jenny fragment
struct Target { id: i64 }
struct Holder { saved: borrow Target? = null }

@safe("saved 的寿命由 Holder 管理")
fn acyclic_handle_leak() -> void ! HandleError {
    val target: handle Target = new handle Target { id: 1 }       // idx 0
    val holder: handle Holder = new handle Holder { saved: null } // idx 1
    val g: borrow Target = target.get()?
    var dst: borrow(mut) Holder = holder.get_mut()?
    dst.saved = some(own g)
    drop dst
    return
}
```

逐语句状态：

1. 两个表项均占用，`E[0].borrow=E[1].borrow=0`；`target` 与 `holder` 只是可拷贝句柄，不拥有表项。
2. `target.get()`：`E[0].borrow=1`，`σ(g)=Alive`。
3. `holder.get_mut()`：目标不同，允许，`E[1].borrow=-1`。
4. 移入 `dst.saved`：`g` 的所有权转入 Holder 对象，`E[0].borrow` 仍为一；`drop dst` 只把 `E[1]` 复位为零，不触碰 `E[0]`。
5. 函数出口没有 owning guard 局部；`E[0]` 永远至少为一，直到 Holder 被析构。图中只有 `Holder ->borrow Target`，没有回边。
6. 域结束第 2 步按序号升序：先处理 `E[0]`，计数非零，`gen++`、跳过并记录 `HANDLE_DESTROY_WITH_LIVE_GUARD`；再处理 `E[1]`，析构 Holder 使 `E[0].borrow:1->0`。
7. 协议明确“不补做”：即使 `E[0]` 已归零也不回头；工作集清空后保留整表与 Target 对象。

适用条文：next/05 §2.1–2.3、§2.2.1（`next/05_handle_and_runtime_borrow.md:98-114,128-176,142-156`）；next/03 §12（`next/03_gc_and_managed_heap.md:583-593`）。

结论：**现行轻微级泄漏成立，且成因不要求环**。安全依据是表未释放、Target 未析构，guard 若析构仍能访问有效表项；代价是 Target、表项及整表进程期保留。该场景是 IW7/D-2 所述“风险注记成因过窄”的直接证据。

### S4　同一路径反向建表，宿主先处理：可完整回收（正例）

```jenny fragment
@safe("saved 的寿命由 Holder 管理")
fn acyclic_handle_reclaim() -> void ! HandleError {
    val holder: handle Holder = new handle Holder { saved: null } // idx 0
    val target: handle Target = new handle Target { id: 1 }       // idx 1
    val g: borrow Target = target.get()?
    var dst: borrow(mut) Holder = holder.get_mut()?
    dst.saved = some(own g)
    drop dst
    return
}
```

逐语句状态：构造期与 S3 相同，只是 `Holder` 在 `E[0]`、`Target` 在 `E[1]`。域结束时：

1. 处理 `E[0]`：Holder 自身无 guard，计数零，析构其 `saved`，于是 `E[1].borrow:1->0`，Holder 内存释放。
2. 处理 `E[1]`：此时计数已经为零，正常 `gen++`、析构 Target、释放对象。
3. 无跳过项，释放句柄表。

适用条文：next/05 §2.2.1 第 2、6 条（`next/05_handle_and_runtime_borrow.md:147-155`）。

结论：✅ 回收完整，但与 S3 对照证明现行结果具有**表项顺序依赖性**。这不是 UAF，也不是“环 unavoidable”的证据；延后一趟可修复此类无环残留，却不能修复 S6 的真正环。

### S5　直接句柄自环 / 互环：现行读写锁阻止第二条安装边

最小自环尝试：

```jenny fragment
struct Selfish { saved: borrow Selfish? = null }

fn direct_self_cycle(h: handle Selfish) -> void ! HandleError {
    val read: borrow Selfish = h.get()?
    var write: borrow(mut) Selfish = h.get_mut()? // Borrowed：read 已存活
    write.saved = some(own read)                  // 不可到达
    drop write
    return
}
```

逐语句状态与可构造性：

1. 要把 `borrow Selfish` 存进自身字段，必须同时持有待存 read guard 与同一对象的写 guard。
2. 先 `get()` 后 `get_mut()`：读计数非零，写获取返回 `Borrowed`；先 `get_mut()` 后 `get()` 同样失败。失败不新增计数、不产生 guard。
3. 若尝试 `write.saved = some(own write)`，覆写三步先求值 RHS，`own write` 后 `σ(write)=Moved`，随后不能再用它作写入接收者；也不存在第二个写 guard 的合法取得路径。
4. 两个句柄 A/B 的互环同理：安装 `A ->borrow B` 后，B 的读计数非零；再取 B 的写 guard 来安装 `B ->borrow A` 必得 `Borrowed`。

适用条文：next/05 §3.1 读写分离与失败不改状态、§4.1 UniqueMove、§6 条件 2/4（`next/05_handle_and_runtime_borrow.md:193-200,224-229,313-323`）；core/02 §3.1.7（`core/02_ownership_and_borrowing.md:132-136`）。

结论：✅ 失败路径内存安全；但 **RISK-1 附注声称的直接句柄自环/互环在现行 API 下不是已证成的合法路径**。真正可构造的环见 S6。此结果不构成对风险本身的否定，而是 IW7/D-2 的成因修正依据。

### S6　`gc ↔ handle` 跨存储环：整组保留（核心反例）

```jenny fragment
struct GNode {
    saved: borrow Box? = null
}
struct Box {
    node: gc GNode
}

@safe("GNode 与 Box 互相保活，需显式拆除")
fn gc_handle_cycle() -> void ! HandleError {
    val n: gc GNode = new gc GNode { saved: null } // rc(n)=1
    val h: handle Box = new handle Box { node: n } // rc(n)=2
    val g: borrow Box = h.get()?                   // E[h].borrow=1
    n.saved = some(own g)                          // guard 移入 gc 对象
    drop n                                         // rc(n):2->1，h 载荷仍持 n
    return
}
```

逐语句状态：

1. `new gc` 后 `R∋n`、`rc(n)=1`，`saved=null`。
2. `new handle Box { node:n }`：强 `gc` 引用复制进句柄载荷，`rc(n)=2`；句柄表作为复合根可从 `h` 的占用项追踪到 `n`。
3. `h.get()`：`E[h].borrow=1`，`σ(g)=Alive`。
4. `n.saved=some(own g)`：`σ(g)=Moved`，guard 所有权进入 `n`；形成 `H ->gc N ->borrow H`。
5. `drop n` 只释放局部根，`rc(n)=1`，不会立即析构。常态 GC 也不能回收 `n`：句柄表是根，`H ->gc N` 将其标记。
6. 域结束第 2 步处理 `h`：计数非零，`gen++`、跳过、不析构 Box；因此不会 release `H ->gc N`，也不会析构 `N.saved`。
7. 撤根、封闭入口后，最终清扫明确排除“被保留的句柄表项对象及其可达对象”。`H` 被保留，`N` 经强边可达，故二者都不进 `W`；整表、Box、GNode 均保留到进程结束。

适用条文：next/03 §2.2、§3.2 第 5 类、§4.1、§12（`next/03_gc_and_managed_heap.md:98-110,197-220,259-275,583-593`）；next/05 §2.2.1、A-14、RISK-1（`next/05_handle_and_runtime_borrow.md:142-156,403-406`）；core/00 §4.1 允许 `gc` 字段持 guard（⚠️）（`core/00_memory_model.md:103-110`）。

结论：**已证实现行轻微级泄漏，非内存不安全**。最小环只有两种对象各一个：`H ->gc N ->borrow H`。违反的不是 UAF 公理，而是“正常域结束能释放全部资源”的期望；现行规范并未承诺该期望，明确选择泄漏。结构性禁令在 `N` 接收 guard 时即可截断此环。

### S7　独立 `gc` 环持 guard、句柄不回指：GC 可回收，句柄仍泄漏

```jenny fragment
struct GOnly {
    self_ref: gc? GOnly = null
    saved: borrow Target? = null
}

@safe("self_ref 为 gc 环，saved 指向独立句柄")
fn gc_cycle_with_external_guard() -> void ! HandleError {
    val h: handle Target = new handle Target { id: 1 }
    val n: gc GOnly = new gc GOnly { self_ref: null, saved: null }
    n.self_ref = n                                  // rc(n):1->2
    val g: borrow Target = h.get()?                 // E[h].borrow=1
    n.saved = some(own g)
    drop n                                          // rc(n):2->1；n 只在 gc 环内
    return
}
```

逐语句状态：

1. `n.self_ref=n` 形成强 `gc` 自环；`h` 不持有 `n`，二者没有跨存储回边。
2. `n.saved` 持 guard 后，局部 `n` 死亡仍留下 `rc(n)=1`，常态后备追踪可在无其他根时把 `n` 判为白对象。
3. 域结束先处理 `h`：计数非零，跳过并保留表。
4. 最终清扫时 `n` 不属于“被保留句柄对象的可达对象”，故进 `W`；拆 `self_ref` 边，原生 teardown 析构 `saved`，使 `E[h].borrow:1->0`。
5. `n` 置 `DEAD` 并归还，但 `h` 已在第 2 步跳过且“不补做”，所以 Target 与表仍保留。

适用条文：next/03 §6.4、§12（`next/03_gc_and_managed_heap.md:433-446,583-593`）；next/05 §2.2.1（`next/05_handle_and_runtime_borrow.md:142-156`）。

结论：GC 的后备追踪与 guard 晚期析构本身安全、有效；泄漏来自**句柄表先扫描且不可复查**，不是 GC 无法拆环。该场景也说明“最终清扫会释放一切非保留对象”和“表项稍后归零仍保留”两条文是相容的。

### S8　`shared` 载荷：guard 在类型边界即被拒绝（正例 / 成因反证）

```jenny fragment
struct SharedPayload {
    saved: borrow Target? = null
}

fn reject_shared(own g: borrow Target) -> void {
    val p: SharedPayload = SharedPayload { saved: own g }
    val s: shared(mutex) SharedPayload = new shared(mutex) own p
    return
}
```

逐语句状态与静态判定：

1. `borrow Target` 为 `¬Send ∧ ¬Sync`，该否定先于结构归纳。
2. `SharedPayload` 含 guard，因而也不满足 `Send`。
3. `shared(mutex) U` 要求 `Send(U)`；`shared(readonly)/shared(rwlock) U` 更要求 `Send(U) ∧ Sync(U)`；`shared(atomic)` 只允许原子标量。四种模式都不能接收此载荷。
4. 因此 `s` 不诞生，`strong_rc` 不变，也不存在由 `shared` RC 环或全局 `static` 永不析构造成的 guard 残留。`@safe` 只消逃逸警告，不能授予 `Send`。

适用条文：next/02 §5.1 判定表第 3、6、7、7′、7″ 行及否定来源优先级（`next/02_concurrency_and_fiber.md:302-324`）；next/05 §4.1、§8（`next/05_handle_and_runtime_borrow.md:224-229,349-356`）。

结论：✅ 静态封死，报 `E0704` 的约束不满足路径。**“规范没有限制 guard 进入 `shared` 载荷”不成立**，计入 IW7/D-2。若将来专门放宽 `borrow` 的域内 `Send`，才需重新推演假想中的 shared RC 环；本包不擅自改变该公理。

### S9　`@tls static` 直接持 guard：条文冲突；按允许解读也会先解锁

```jenny fragment
@tls static SAVED: Vec<borrow Target> = Vec.new()

@safe("SAVED 在域结束的 @tls 析构阶段统一清空")
fn save_in_tls(h: handle Target) -> void ! HandleError {
    val g: borrow Target = h.get()?
    SAVED.push(own g)
    return
}
```

逐语句状态（先按 next/05 附注“允许”解读）：

1. `h.get()`：`E[h].borrow=1`，guard 移入域局部 TLS 容器后计数不变。
2. 函数出口不清空 TLS，guard 仍存活。
3. 域结束第 2 步先按初始化逆序析构 `@tls static`：`SAVED` 的元素析构使 `E[h].borrow:1->0`。
4. 同一步随后处理句柄表，计数已归零，可正常析构 Target 并释放表；无需最终清扫兜底。

适用条文：next/03 §3.2 第 4 类、§12 第 2 步（`next/03_gc_and_managed_heap.md:213-220,583-590`）；next/02 §5.2、§7.2（`next/02_concurrency_and_fiber.md:342-352,479-485`）；core/02 §3.2 容器元素级联析构（`core/02_ownership_and_borrowing.md:139-144`）。

结论：运行期顺序 ✅，但合法性 **⚠️ 无法由两卷一致推出**：core/00 §4.1 的 `@tls static` 行 × guard 列明确为 ❌（`core/00_memory_model.md:103-111`），next/05 附录 A 却说“没有限制它进入……`@tls static`”（`next/05_handle_and_runtime_borrow.md:406`）。这是 **IW7/D-1 🟠**。无论裁定保留哪边，都不能再把 TLS 析构顺序称为未定义。

### S10　`@tls` 根持有 `gc ↔ handle` 环：TLS 先死仍不能破环

```jenny fragment
@tls static ROOT: gc GNode = new gc GNode { saved: null }

@safe("ROOT 只是额外根；环仍由 GNode 与 Box 相互保活")
fn tls_rooted_cycle() -> void ! HandleError {
    val n: gc GNode = ROOT                    // rc(n):1->2
    val h: handle Box = new handle Box { node: n } // rc(n)=3
    val g: borrow Box = h.get()?
    n.saved = some(own g)
    drop n                                    // rc(n):3->2
    return
}
```

逐语句状态：

1. 在 S6 的 `H ->gc N ->borrow H` 之外，增加 TLS 强根 `ROOT ->gc N`。
2. 域结束析构 `ROOT`，`rc(n)` 减一，但 `H ->gc N` 仍存在，`N.saved` 也不是 TLS 的直接字段，不会随 `ROOT` 解绑而析构。
3. 随后处理 `h`，计数仍非零，跳过并保留；最终状态与 S6 相同。

适用条文：next/03 §2.2、§12（`next/03_gc_and_managed_heap.md:98-110,583-593`）；next/05 §2.2.1（`next/05_handle_and_runtime_borrow.md:142-156`）。

结论：**泄漏的真实必要结构是 S6 的跨存储相互保活，不是 TLS 根**。仅禁止 TLS 直接含 guard 不能修复此场景；递归禁止 `gc` 载荷含 guard 才能截断。

### S11　`heap` / 泛型包装穿透：只查直接字段的修复可绕过

```jenny fragment
struct Cell<T> { value: T }
struct Outer {
    cell: heap Cell<borrow Target>
}

@safe("guard 经 heap Cell 包装进入 gc Outer")
fn wrapped_guard(h: handle Target) -> void ! HandleError {
    val g: borrow Target = h.get()?
    val cell: heap Cell<borrow Target> = new heap Cell<borrow Target> { value: own g }
    val outer: gc Outer = new gc Outer { cell: cell }
    return
}
```

逐语句状态与规则判定：

1. guard 先进入独占 `heap Cell`，与 S2 一样合法；`σ(g)=Moved`，计数不变。
2. `Cell<borrow Target>` 经泛型实例化后仍含 guard；`heap` 包装不改变这一点。
3. `Outer` 的直接字段写的是 `heap Cell<...>`，没有直接写 `borrow`。若修复只检查“`gc` 对象直接字段不得为 `borrow T`”，此例被放行。
4. `Outer` 死亡时本可经合成析构递归释放 guard；但若再把 `outer` 放进 S6 的 `Box.node` 位置，就会形成同样的跨存储环并永久保留。
5. `heap dyn` / `heap fn` 还可用擦除隐藏具体载荷；因此谓词不能只覆盖具名字段，须与现有 `MayContainStrongGc` 一样对擦除保守，并在泛型实例化后复检。

适用条文：core/02 特征按字段递归（`core/02_ownership_and_borrowing.md:14-27`）；next/00 §1.7.1 两次检查（`next/00_syntax_and_control_flow.md:125-151`）；next/01 §3.2、§4.1（`next/01_traits_and_generics.md:229-250,258-281`）；next/03 §11 对擦除保守、泛型两查的同类结构归纳（`next/03_gc_and_managed_heap.md:569-581`）。

结论：现行规则下该包装路径成立；它不是新内存安全缺陷，而是**结构修复的裁定反例**。修复必须作用于“传递性含 guard 的载荷”，不能只做表面字段匹配。

### S12　域结束前显式拆环：恢复即时回收（正例）

```jenny fragment
@safe("关闭前先清 saved，再 invalidate")
fn explicit_break() -> void ! HandleError {
    val n: gc GNode = new gc GNode { saved: null }
    val h: handle Box = new handle Box { node: n }
    val g: borrow Box = h.get()?
    n.saved = some(own g)
    drop n

    n.saved = null       // 纸面展开见下：此处应保留一个局部 n；见状态说明
    h.invalidate()?
    return
}
```

上例最后一组操作需要一个仍存活的局部 `n`，所以严格的最小状态序列应在 `drop n` **之前**执行拆除；为避免片段顺序歧义，规范形态如下：

```jenny fragment
@safe("关闭前先清 saved，再 invalidate")
fn explicit_break_ordered() -> void ! HandleError {
    val n: gc GNode = new gc GNode { saved: null }
    val h: handle Box = new handle Box { node: n }
    val g: borrow Box = h.get()?
    n.saved = some(own g)

    n.saved = null
    h.invalidate()?
    drop n
    return
}
```

逐语句状态（以第二段为准）：

1. 建立 S6 环后，`rc(n)=2`、`E[h].borrow=1`。
2. `n.saved=null` 按覆写三步先求值 RHS，再析构旧 `some(g)`：`E[h].borrow:1->0`；写入空槽，环的 guard 边消失。
3. `h.invalidate()` 校验通过，`gen++`，析构 Box 的 `node` 强边，`rc(n):2->1`；释放 Box 与表项。
4. `drop n` 使 `rc(n):1->0`，立即析构 GNode；无域结束残留。

适用条文：core/02 §3.1.7、§3.4（`core/02_ownership_and_borrowing.md:132-136,156-181`）；next/05 §2.2（`next/05_handle_and_runtime_borrow.md:128-140`）；next/03 §4.1–4.2（`next/03_gc_and_managed_heap.md:259-302`）。

结论：✅ 现行语义提供人工破环通道；`@safe` 申明应承载这种关闭纪律，但规范不强制证明调用方履行。第一段仅作错误顺序反例：已 `drop n` 后继续使用会是 `E0201`，不计入场景结果。

## 3. 矩阵 M1：四类宿主的真实可达路径与现行结果

| 宿主 | guard 能否进入 | 最小相关图 | 域结束结果 | 判定 |
| :- | :- | :- | :- | :- |
| 句柄对象 | 可进入另一对象的 guard；直接自/互环被锁阻止 | S3：`Holder ->borrow Target` | 目标先扫描则泄漏；宿主先扫描则回收 | 泄漏不需环 |
| 句柄对象 + `gc` | 可，句柄载荷强持 `gc`，`gc` 持 guard | S6：`H ->gc N ->borrow H` | 整表与整组对象保留 | 已证实跨存储环 |
| `gc` 对象 | 可，含 `heap` / 泛型包装也可 | S6、S7、S10、S11 | 无句柄回指时 GC 可拆 `gc` 环，但已跳过的句柄仍泄漏 | 两类结果要区分 |
| `shared` 载荷 | 不可：`borrow` 及其聚合 `!Send` | S8 | 无合法运行态 | RISK 附注成因错误 |
| `@tls static` 直接含 guard | core/00 禁止；next/05 附注称未限制 | S9 | 若允许，TLS 先析构，计数先归零 | 卷间冲突，非泄漏证据 |
| `@tls` 根下的 `gc` 环 | TLS 可持 `gc`，环内 guard 由 `gc` 持 | S10 | TLS 根死亡不破环，仍泄漏 | 根因是 `gc ↔ handle` |
| arena 对象 | 不可：`ArenaStorable` 排除 `borrow` | next/04 §6.2 | 无 guard 解锁义务 | 已有同族结构禁令 |
| 全局 `static` | 不可：guard 非常量且非 `shared` | next/02 §5.2 | 无合法运行态 | 不属缺口 |

依据：场景 S3–S11；arena 见 [next/04 §6.2](../../../archive/v0.2-working-specs/specs/next/04_arena.md)（`next/04_arena.md:531-546`）；全局 static 见 [next/02 §5.2](../../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)（`next/02_concurrency_and_fiber.md:342-352`）。

## 4. 矩阵 M2：现行轻微级泄漏与结构修复对照

| 存储 / 路径 | 现行规则 | 现行域结束 | “guard 不得进入非树存储”候选 | 表达力影响 |
| :- | :- | :- | :- | :- |
| 局部 / 续体帧 | 允许，逃逸须 `@safe` | 终止纤程时 LIFO 解锁 | 保留 | 无 |
| 独占 `heap` 树 | 允许 | 唯一宿主析构解锁 | 保留 | 无 |
| `heap` / `Vec` / `Option` 包装 | 允许并可继续进入其他宿主 | 由最终宿主决定 | 必须递归携带 `ContainsGuard`，到非树入口拒绝 | 包装不再能洗白 |
| 句柄载荷 | next/05 附注按允许推演 | S3 可泄漏，S4 可回收 | 禁止传递性含 guard 的载荷 | 不能长期缓存 guard；改显式 checkout |
| `gc` 载荷 | core/00 ⚠️ 允许 | 可形成 S6 永久环 | 禁止传递性含 guard 的载荷 | 不能在 GC 图节点存 guard |
| `shared` 载荷 | 已由 `Send/Sync` 禁止 | 不适用 | 与现行一致，重申即可 | 无新增损失 |
| `@tls static` | **冲突：core/00 禁止，附注称未限制** | 若允许，直接 guard 会先解锁 | 建议与 core/00 一致禁止，简化不变式 | 失去跨域寿命 guard 缓存；S9 本就不泄漏 |
| arena 对象 | `E0327` 已禁止 | 不适用 | 复用结构归纳先例，不复用其诊断码 | 无 |
| 全局 `static` | 已禁止 | 不适用 | 不变 | 无 |

**核心取舍**：

- 现行方案的优点是保留 C17 的完整表达力，并以表保留换取内存安全；缺点是一次申明失误可把整表及可达 `gc` 图留到进程结束，反复创建 / 销毁上下文会累积资源损失。
- 结构禁令的优点是把“句柄表处理时计数必为零”变成类型不变式，S3、S6、S7、S10 整类消失，诊断 `HANDLE_DESTROY_WITH_LIVE_GUARD` 成为防御性不可达分支；代价是 GC 缓存 / 图节点不能拥有长期 guard。
- 仅做“延后 / 再扫一遍”只能处理 S3 这种后来归零的无环情形；S6 的保留对象互为可达前提，无法靠固定次数重扫收敛。要保留 S6 又回收它，必须新增对 guard 资源边的追踪 / 环收集语义，超出当前候选修复。

## 5. 矩阵 M3：域结束七步对反例的作用

| 步骤 | S3 无环顺序泄漏 | S6 跨存储环 | S7 独立 GC 环 | S9 直接 TLS guard |
| :- | :- | :- | :- | :- |
| 1 终止纤程 | 无局部 guard 可析构 | 局部 `n` 已死，环保留 | `gc` 环保留 | TLS 容器不动 |
| 2a 析构 `@tls` / FiberLocal | 不相关 | 不相关；S10 仅移去额外根 | 不相关 | guard 解锁 |
| 2b 处理句柄表 | Target 先跳过，Holder 后析构 | H 跳过，Box 不析构 | H 跳过 | 计数已零，正常释放 |
| 3 撤根 | — | 句柄根撤销 | GC 词法根撤销 | TLS 根撤销 |
| 4 封闭入口 | 防晚期访问 | 防晚期复活 / 访问 | 同左 | 同左 |
| 5 最终清扫 | 保留 Target | 保留 H 及可达 N | N 进 W，guard 解锁 | 无相关白对象 |
| 6 排空尸体 | Holder 可归还，Target 保留 | 无环对象尸体可归还，H/N 保留 | N 归还，H 保留 | Target 可归还 |
| 7 清元数据 | 有跳过项，表保留 | 表保留 | 表保留 | 无跳过项，表可释放 |

安全闭环：第 4 步之后没有合法用户代码再访问该域；被保留对象不再被存活值观察。因此把资源损失归为轻微级与 core/04 §7 的定义一致。若缺少第 2b 步的整表保留或第 4 步封闭，结论会不同，但现行两条均存在。

## 6. 矩阵 M4：结构修复必须覆盖的判定层

| 判定层 | 必须满足的规则 | 对应反例 | 可复用先例 |
| :- | :- | :- | :- |
| 基例 | `borrow T` / `borrow(mut) T` 使 `ContainsGuard=true` | S1 类型基例 | `MayContainStrongGc` |
| 聚合 | struct / enum / tuple / array / `T?` 按成员递归 | `borrow Target?` | next/03 §11 |
| 独占与容器包装 | `heap U`、`Vec<U>`、SlotBuf 等传递内部谓词 | S11 | next/01 特征归纳 |
| 非树入口 | `new handle` / `new gc` / `shared` / `@tls` 的完整载荷须 `¬ContainsGuard` | S3、S6、S10 | `ArenaStorable` 检查点 |
| 泛型 | 具体定义处检查，实例化后再次检查并附实例化链 | `Cell<borrow Target>` | next/00 §1.7.1、next/03 §11 |
| 擦除 | `heap dyn` / `heap fn` 保守视为可能含 guard，或在构造点证明不含 | S11 推论 | next/03 §7、§11 |
| 诊断 | 新禁令须先登记专用诊断；不得挪用 `E0327` / `E0704` | 本包不编号 | next/08 维护规则 |
| `@safe` | 只消警告，不得豁免类型禁令 | S6 / S11 | `@safe` 当前仅是申明协议 |

这组要求是**裁定前置条件，不是新增缺陷编号**。若不愿承担上述全链路规则成本，就不应把一句“直接字段禁 guard”当成结构性修复。

## 7. 缺陷详述

### IW7/D-1 🟠　`@tls static × guard` 的合法性互相冲突

- **证据 A**：core/00 §4.1 持有矩阵的 `@tls static` 行、guard 列为 ❌（`core/00_memory_model.md:103-111`）。
- **证据 B**：next/05 附录 A RISK-1 明确说“规范没有限制它进入……`@tls static`”（`next/05_handle_and_runtime_borrow.md:406`）。
- **为何不是 🔴**：未构造出由该冲突直接导致的 UAF；专卷优先的仲裁规则存在，且 S9 证明两种解读下域结束顺序都安全。但实现者无法得到唯一的静态准入结论，符合 🟠 卷间冲突。
- **裁定选项**：保留 core/00 的 ❌，与结构禁令同向；或明确允许并删除矩阵禁令，同时接受 `@safe` 审计。S9 表明允许本身不会在当前顺序下造成句柄残留，因此选择应以一致性和未来不变式为准，而不是谎称它必然成环。

### IW7/D-2 🟠　RISK-1 附注把不可构造路径列为成因，并漏掉无环顺序泄漏

- **直接自 / 互环**：S5 证明读 guard 与写 guard 不能在同一目标上共存，第二条安装边不可达；附注的“句柄对象持有指向自身的 guard”没有给出可成立的合法构造。
- **`shared`**：S8 证明 guard 及其聚合因 `¬Send` 被四种 `shared` 模式排除，不是“没有限制”。
- **漏报的真实路径**：S3 无需环就泄漏；S6 才给出最小的真实跨存储环。附注若继续以“自环、互环、`shared`”为主，会把修复导向不存在的入口，同时低估普通无环泄漏。
- **级别理由**：不改变内存安全结论，但属于会把实现者与修复评审引向错误对象的条文问题，计 🟠。
- **建议修正方向**：风险描述改为“逃逸 guard 可使任意句柄表项在扫描时非零；无环时结果依赖表项顺序，含 `gc` 回边时可形成永久保留组；`shared` 当前不可达”。

### IW7/D-3 🟠　持有矩阵缺两个本包必需的引用者行

- core/00 §4.1 声称矩阵按“引用者 × 被引用者”裁定字段 / 容器组合（`core/00_memory_model.md:99-103`），但行集合只有栈、原生堆、`gc`、arena、全局 static、TLS、错误载荷（`core/00_memory_model.md:103-111`）。
- 本包最关键的“句柄对象字段持 guard / `gc`”与“`shared` 载荷持 guard”没有行。虽然 next/05 A-14、next/02 §5.1 分别提供部分专卷规则，总纲矩阵自身并不完整，也不能直观呈现 IW7/D-2 的纠正。
- **级别理由**：这是本包规则空白，须补矩阵或明确由专卷表替代；不计 🔴，因为专卷规则仍能分别推出 S6 与 S8。

## 8. 裁定材料：推荐不变式与备选处置

### 方案 A：采用递归非树禁令（推荐用于“域结束零 guard 残留”）

建议不变式：

> 任何 `handle` / `gc` / `shared` 载荷及任何 `@tls static` 的完整类型，均不得传递性包含 `borrow T` 或 `borrow(mut) T`；`@safe` 不豁免。guard 仍可返回、进入独占树容器 / 字段、被闭包捕获或跨 `.await`，其最终 owning 根必须属于词法可拆除的树形存储。

论证：纤程终止会析构所有帧内树形根；独占 `heap` 树随唯一根析构；非树入口全部拒绝含 guard 后，句柄表处理前不存在由这些宿主保活的 guard。因此计数非零只剩运行时内部错误，而非合法程序状态。S1、S2 表达力保留，S3 / S6 / S7 / S10 在构造点拒绝。

注意：该结论依赖 M4 全表，尤其 `heap` 包装和泛型 / 擦除；仅改 core/00 四格不够。

### 方案 B：保留现行轻微级泄漏

若用户把 C17 的图存储表达力置于资源确定性之上，现行协议可选，且本包未发现内存安全反例。需要明确接受：

1. `HANDLE_DESTROY_WITH_LIVE_GUARD` 是合法程序可触发的轻微故障，不只是内部防御；
2. 泄漏单位可以是整表及被保留对象可达的整个 `gc` 图；
3. 无环也会泄漏，且与表项序号有关；
4. 每销毁一个含此类图的上下文都可能新增永久驻留，长稳服务是否可接受属资源策略与实测，不宣称性能数字；
5. 修正 IW7/D-1–D-3，文档不得再用不可构造的 shared / 直接自环作为主要理据。

### 不推荐把“多重扫描”当作完整替代

S3 可在 Holder 析构后重扫 Target 解决，但 S6 中 `H` 的保留使 `N` 不清扫，`N` 的 guard 又使 `H` 不能释放，重扫不会改变任何状态。除非新增对 guard 资源边的图收集与拆边规则，否则多重扫描不是结构修复；那已是另一套回收设计。

## 9. 复核清单

- 场景数：S1–S12，共 12；其中正例 / 静态拒绝 / 安全失败路径 S1、S2、S4、S5、S8、S9（运行期部分）、S12，泄漏反例 S3、S6、S7、S10，修复绕过反例 S11。
- 矩阵数：M1–M4，共 4；覆盖四类指定宿主、现行与修复对照、域结束顺序、结构判定层。
- 缺陷编号：IW7/D-1、IW7/D-2、IW7/D-3，页首与正文统计一致：**0 🔴 / 3 🟠 / 0 🟡**。
- 条文核对：guard 所有权与解锁、handle 双窗口、GC 根 / 拆边 / 域结束、`Send` 否定优先级、TLS 顺序、轻微级定义均已回到原文；未把 RISK-1 附注当作高于正文的规则。
- 结论一致性：未把泄漏夸大为内存不安全；未把不可构造的 shared / 直接自环当成合法反例；未虚构诊断码、解析结果、运行结果或性能数字。
