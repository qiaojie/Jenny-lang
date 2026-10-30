# W2 独立纸面推演：单域生命周期

> **基线**：`80e2b03`。
> **范围**：按 [全量纸面推演计划](../../../../plan/archive/full_dry_run_plan.md) W2，覆盖 `heap` / `String` / `Vec` / `SlotBuf` 的创建—复制/移交—借用—覆写—析构，`gc` 统一 RC 与 D-a，`handle` / `borrow`，arena 可空、品牌、延迟释放、返回交接与收窄，`new stack`，以及 `shared` 四模式、弱引用和饱和。承接 [W8 报告](../20_w8_full_volume_review.md) 的 20/D-5。
> **边界假设**：采用计划 §2.2：跨域只经 `Send` 值的 `own` 移交；不推演 next/06、`raw T` 可空表示、动态库共享表、D-b、监督 API、跨线程 `upgrade()` 竞态和 L2 性能。分配器、阈值、寄存器分配、guard 物理布局按任一合法实现候选；动态分派按已正确实现。RISK-1 归 W7，故障展开与域结束的全局组合归 W6，本包只验其单域安全接口。
> **方法**：70 个场景 + 4 张补充矩阵（32 格）。所有代码均为纸面 `fragment`，**未宣称解析或运行，未产生测试数字**。σ、`rc`、`gen`、根集合和借用计数只记录规范要求的抽象状态。
> **结论**：**不通过；3 🔴 / 1 🟠 / 2 🟡**。20/D-5 确认为规则空白 `IW2/D-1`。三条 🔴 分别是平凡 `arena(mut)` 方法内杀域后的写入、arena 返回视图交接的最后读者窗口、饱和 GC 对象在拆边时继续减计数。

## 缺陷汇总

| 编号 | 级别 | 位置 | 结论 |
| :--- | :-: | :--- | :--- |
| IW2/D-1 | 🟠 | next/03 §9 第 5 行；core/02 §3.3 | 承接 20/D-5：经 `gc` 路径对 `heap? U` 字段 `take()` 无裁定；允许的安全前提与拒绝的语义边界均未写全 |
| IW2/D-2 | 🔴 | next/04 §4.2 | 平凡对象的可写借用不持读者计数；`mut self` 方法可销毁所属域后继续写 `self`，形成 UAF |
| IW2/D-3 | 🔴 | next/04 §4.2 返回交接第 2–3 条 | 被调方先把最后读者计数降到 0 会释放待释放块，调用方随后才接计数，返回视图悬垂 |
| IW2/D-4 | 🔴 | next/03 §2.2 第 5 条、§6.4 第 4 条 | “饱和后不再增减”与对白对象到存活对象的边“真实 `rc--`”冲突；反复拆边可使饱和计数退出饱和区，随后提前析构仍有引用的对象 |
| IW2/D-5 | 🟡 | next/01 §4.2 末段 | 仍称 arena 容器缓冲区归属“未闭合（🔬）”，与 next/04 §8.2 已拍板条文冲突 |
| IW2/D-6 | 🟡 | next/04 §5 两个 Document 示例 | 示例用未登记的 `String.from`（现行 API 为 `String.from_str`），且 `UniqueMove` 的 `arena` / `index` 字段初始化漏写 `own` |

**实现待定（不算缺陷）**：GC 分配器、弱表反向定位、水位线、影子槽寄存器分配、guard 布局、堆对象计数载体、arena 块增长与缓存、帧栈页策略。**性能实测项（不算通过依据）**：碎片率、计数/检查消除率、分配与暂停开销；本报告不引用任何目标值为实测结果。

---

# 一、原生值与容器（S01–S14，14 场景）

## S01　`heap` 创建、只读借用、提前析构

```jenny fragment
var p = new heap Node { value: 1 }
inspect(p)
drop p
```

- **逐语句状态**：创建后 `p: heap Node` 为唯一根，σ=Alive；`inspect(p)` 期间 σ=Borrowed，pointee 所有权不变，返回恢复 Alive；`drop p` 先析构 `Node` 残余字段，再释放堆壳，σ=Moved，出口跳过。
- **条文**：`docs/design/specs/surface/03_stdlib_surface.md:16-29`；`docs/design/specs/core/02_ownership_and_borrowing.md:95-103,139-144`。
- **结论**：✅ 唯一所有者与两阶段析构使 pointee 和堆壳各释放一次。

## S02　`heap` 的 `own` 易主与死槽

```jenny fragment
val p = new heap Node { value: 1 }
val q: heap Node = own p
return q
```

- **逐语句状态**：`p` 初始 Alive；`own p` 只移交 8B 指针，不析构、不分配，根数恒为 1；移交点 σ(p)=Moved 且旧槽置 NULL，`q` 成为 Alive 根；`return q` 再易主，函数内不析构。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:49-59,124-131`；`docs/design/specs/core/00_memory_model.md:45-49`。
- **结论**：✅ 无“先 release 后 acquire”窗口；死槽不会残留旧根。

## S03　`own self` 消费式解壳

```jenny fragment
val p = new heap Node { value: 1 }
val n: Node = p.into_value()
```

- **逐语句状态**：调用接收者按 `own self` 消费；`Node` 内容按值移入方法，`p` 立即 Moved，旧堆壳恰好释放一次；返回的 `n` 是独立栈值根，之后按 `Node` 的规则析构。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:89-103`。
- **结论**：✅ 内容所有权与堆壳所有权同时闭合，不存在空壳再次析构。

## S04　`heap?` 字段 `take()` 留下合法空槽

```jenny fragment
var slot = Slot { ptr: new heap Node { value: 1 } }
val n: heap? Node = slot.ptr.take()
```

- **逐语句状态**：初始 `slot.ptr` 非空且拥有节点；`take()` 把指针移给 `n`，原位置写 `null`，σ(slot) 仍 Alive；`n` 取得唯一所有权，两个位置不会重复析构。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:146-154,183`；`docs/design/specs/core/01_types.md:167-180`。
- **结论**：✅ 空位可表示位置与结构性活位置区分有效。

## S05　`heap` 自赋值安全的覆写三步

```jenny fragment
var p = new heap Node { value: 1 }
p = replace(own p)
p = new heap Node { value: 2 }
```

- **逐语句状态**：每次先完整求值右值临时值；若 `replace` 消费了 `p`，旧位置已 Moved，跳过旧值析构；否则先析构旧 `p`；最后写入新指针并恢复 Alive。第二次创建的旧节点只由旧 `p` 持有。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:132-137,156-160`。
- **结论**：✅ 右值求值期间旧值保活，Moved 分支不双释。

## S06　`new heap` 接管 `String`，不隐式 retain

```jenny fragment
val s: String = String.from_str("a long string allocated on the native heap")
val boxed: heap String = new heap own s
```

- **逐语句状态**：`s` 初始为 RC 堆母串的一个强引用；`new heap own s` 移交这 16B 值，rc 不变，σ(s)=Moved；`boxed` 析构时先释放该 `String` 引用，再释放堆壳。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:61-69`；`docs/design/specs/core/01_types.md:107-124`。
- **结论**：✅ `new` 与普通只读传参不同，不产生额外计数或隐含副本。

## S07　`String` 三态复制与归零

```jenny fragment
val lit: String = "abc"
val sso: String = String.from_str("abc")
val heap_s: String = String.from_str("0123456789abcdef")
val alias: String = heap_s
drop heap_s
drop alias
drop sso
drop lit
```

- **逐语句状态**：`lit` 为字面量态，复制/drop 均不计数；`sso` 为 SSO 态，无堆块；`heap_s` 与 `alias` 共享母串，rc 1→2；第一次 drop rc→1 不释放，第二次 rc→0 释放；SSO 与字面量 drop 为空操作。
- **条文**：`docs/design/specs/core/01_types.md:107-125`；`docs/design/specs/core/02_ownership_and_borrowing.md:162-169`。
- **结论**：✅ 三态释放语义互不相同但绑定状态统一，未发生提前或重复释放。

## S08　`String` 右值借用左值的覆写

```jenny fragment
var s: String = String.from_str("0123456789abcdef")
s = s.sub_string(0, 4)?
```

- **逐语句状态**：右值先在旧母串仍存活时复制出新 `String`；随后 drop 旧绑定（rc--，必要时释放）；最后写入新值并置 Alive。若新值 SSO，无额外 RC。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:132-136`；`docs/design/specs/surface/03_stdlib_surface.md:75-84`。
- **结论**：✅ 覆写顺序直接排除“先释放母串再复制”的 UAF。

## S09　`String` RC 饱和

```jenny fragment
val a: String = String.from_str("0123456789abcdef")
val b: String = a
drop a
drop b
```

- **逐语句状态**：抽象地把上述复制/销毁重复到 `rc` 进入饱和区；此后 retain/release 均不改计数，记录一次轻微级 `REFCOUNT_SATURATED`；两个绑定死亡后母串保留，不回绕、不提前释放。
- **条文**：`docs/design/specs/core/01_types.md:117-119`；`docs/design/specs/next/08_diagnostics_registry.md:171-174`。
- **结论**：✅ 以确定性泄漏换内存安全；未声称达到阈值所需的实际复制次数。

## S10　`Vec<heap T>` 的 `push` / `pop` / drop

```jenny fragment
var v: Vec<heap Node> = Vec.new()
v.push(own new_node)
val n: heap? Node = v.pop()
drop v
```

- **逐语句状态**：`push` 将 `new_node` 的所有权移入活槽，源 Moved；`pop` 收缩 `len`，把槽位移交给 `n`，槽位进入死区；`drop v` 只析构 `[0,len)` 残余元素并释放缓冲，`n` 独立存活。
- **条文**：`docs/design/specs/surface/03_stdlib_surface.md:47-58`；`docs/design/specs/core/02_ownership_and_borrowing.md:146-154`。
- **结论**：✅ 外置活性边界避免弹出元素与容器残骸双重析构。

## S11　`Vec` 借用遍历冻结

```jenny fragment
for n in nodes {
    inspect(n)
    nodes.push(own extra)
}
```

- **逐语句状态**：进入循环时 `nodes` 结构冻结，`n` 是元素的借用绑定；`inspect(n)` 只读合法；`push` 试图修改同一容器结构，在语句点报 `E0202`，不产生重分配后的悬垂绑定。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:191-207,224-230`。
- **结论**：✅ 反例由迭代冻结公理静态拒绝；不是依赖运行期检查。

## S12　`for own` 提前 `break` 的剩余元素

```jenny fragment
for own n in own nodes {
    if stop(n) { break }
    sink(own n)
}
```

- **逐语句状态**：双 `own` 使容器与当前元素同步消费；已 `sink` 的元素归接收方；`break` 时当前 `n` 若仍 Alive 则按局部规则析构，容器残骸中未迭代元素也按 RAII 析构；循环后 `nodes` Moved。
- **条文**：`docs/design/specs/core/02_ownership_and_borrowing.md:232-251`。
- **结论**：✅ 当前元素、已消费元素、未消费元素三种归属互斥。

## S13　`SlotBuf` 占用位与重复 `take`

```jenny fragment
var buf: SlotBuf<heap Node> = SlotBuf.new(2)
val i: i64 = buf.put(own node)?
val a: heap? Node = buf.take(i)
val b: heap? Node = buf.take(i)
```

- **逐语句状态**：`put` 将占用位 0→1；第一次 `take` 位移给 `a` 并清位；第二次看到空槽返回 `null`，不读取旧槽位；`a` 与 `b` 的所有权清晰。
- **条文**：`docs/design/specs/surface/03_stdlib_surface.md:60-73`。
- **结论**：✅ 空槽/越界均为 `null`，占用位阻止双取双释。

## S14　`SlotBuf` 错误出口只析构活槽

```jenny fragment
var buf: SlotBuf<heap Node> = SlotBuf.new(4)
buf.put(own n1)?
buf.put(own n2)?
load_more()?
```

- **逐语句状态**：两次填入后只有对应占用位为 1；错误传播时按 LIFO 析构 `buf`，仅遍历活槽释放 `n1/n2`，死槽内容不参与析构，位图与缓冲区随后释放。
- **条文**：`docs/design/specs/surface/03_stdlib_surface.md:68-73`；`docs/design/specs/core/04_errors_and_effects.md:176-185`；`docs/design/specs/next/03_gc_and_managed_heap.md:471-480`（活槽追踪同口径）。
- **结论**：✅ 错误出口与普通出口共享活槽集合，无空洞误判。

---

# 二、`gc` 统一 RC 与 D-a（S15–S30，16 场景）

## S15　复制、两个 `drop`、立即析构与尸体

```jenny fragment
val a = new gc Node { value: 1 }
val b: gc Node = a
drop a
drop b
```

- **逐语句状态**：创建 rc=1；复制 rc=2，根={a,b}；`drop a` 后 rc=1、根={b}；`drop b` 后 rc=0，立即置 DEAD、失效弱项、合成析构并进入 `pending_free`；物理归还可延后，但不会再次析构。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:98-110,259-299,304-328`。
- **结论**：✅ 无环对象在最后一个强引用消失时立即析构，尸体与待归还队列隔离物理复用。

## S16　`own` 移交保持 rc 不变

```jenny fragment
val a = new gc Node { value: 1 }
val b: gc Node = own a
return b
```

- **逐语句状态**：移交前后 rc=1；a 槽在移交点置 NULL，b 成为影子根；返回时 b 槽清除、调用方结果根建立，净计数仍为 1。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:65-71,259-275`；`docs/design/specs/core/02_ownership_and_borrowing.md:49-59`。
- **结论**：✅ 引用易主而非销毁重建，无归零假窗口。

## S17　直接具名局部借用零计数

```jenny fragment
fn inspect(n: gc Node) -> void {
    allocate_another_gc()
}
inspect(a)
```

- **逐语句状态**：`a` 是 owning 局部且调用期不被消费/覆写；调用前后 rc 不变，被调方不新增计数；`allocate_another_gc()` 内即使收集，调用方 a 的影子槽仍使对象可达。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:65-71,102-110,189-195`。
- **结论**：✅ 零计数借用由已计数调用方根覆盖；W8 观察项“借用形参豁免”在这一正例成立。

## S18　投影位置借用持临时计数

```jenny fragment
inspect(holder.next)
```

- **逐语句状态**：`holder.next` 是 `gc` 对象字段投影；求值时建立临时根并 rc++，调用期间即使另一个别名覆写 `holder.next`，旧对象仍有临时强引用；调用结束临时根清除并 rc--。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:102-110,261-270`。
- **结论**：✅ 与 S17 的豁免边界互补，按名冻结未被错误套用到共享投影。

## S19　`gc` 字段覆写先 retain 新值

```jenny fragment
a.next = b
```

- **逐语句状态**：先对右值 b 形成新引用并 rc(b)++；再写 `a.next`；最后 release 旧字段值。若旧值与 b 相同，新增引用覆盖释放前的对象；若旧值 rc 归零，其析构发生在新值已就位之后。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:102-105,261-269`；`docs/design/specs/core/02_ownership_and_borrowing.md:132-136`。
- **结论**：✅ 自赋值与别名覆写均无提前析构。

## S20　经 `gc` 路径单独 `own` 字段

```jenny fragment
val stolen: heap Native = own shared_gc.native
```

- **逐语句状态**：`shared_gc` 可有任意别名；若移出字段，其他别名仍看到含空洞的同一对象，之后合成析构无法判定字段活性；规范在进入任何运行状态前以 `E0208` 拒绝。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:540-547`；`docs/design/specs/core/02_ownership_and_borrowing.md:146-152`。
- **结论**：✅ 反例最小形态由共享宿主禁令覆盖，独占宿主才适用 `E0214`。

## S21　承接 20/D-5：经 `gc` 路径 `take()` 可空字段

```jenny fragment
val taken: heap? Native = shared_gc.slot.take()
```

- **逐语句状态**：若允许，必须把旧 `heap Native` 移入返回临时值并把字段置 null，之后别名观察到 null、合成析构不再释放旧值；若拒绝，则与 core/02“空位可表示位置可取”形成明确的 `gc` 特例。现行 next/03 只写“待阶段 2a”，没有选定任一状态机，也没有规定求值/置空顺序。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:540-547`；`docs/design/specs/core/02_ownership_and_borrowing.md:146-154`；W8 `20/D-5`。
- **结论**：**IW2/D-1（🟠）**。规则空白而非已证实 UAF；需裁定是否允许，并写清唯一所有权转移、无中途分配点及别名可观察的 null 状态。

## S22　`Vec<gc T>` 整体移交时复合根接力

```jenny fragment
val v: Vec<gc Node> = make_nodes()
val w: Vec<gc Node> = own v
```

- **逐语句状态**：元素 rc 不变；v 的复合根节点保留但其内部缓冲清零，`trace_fn` 见空；w 的复合根接管同一批元素；v Moved，不释放元素，w 之后按普通容器规则管理。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:197-222`。
- **结论**：✅ 旧宿主空追踪与新宿主登记并存，无漏根、无双计数。

## S23　无名临时值跨第二个分配安全点

```jenny fragment
pair(new gc Node { value: 1 }, new gc Node { value: 2 })
```

- **逐语句状态**：第一个参数产生 rc=1 的无名临时值；在第二个 `new` 前，编译器必须把第一个值放入已登记临时槽；第二个分配触发追踪时它仍可达；进入 `pair` 后按参数模式移交或计数，临时槽在末次使用后清除。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:168-195`。
- **结论**：✅ 安全点活跃集覆盖“没有名字但还活着”的值，地址稳定本身不是保活依据。

## S24　作用域退出逐变量析构再摘根

```jenny fragment
val a = new gc Node { value: 1 }
val b = new gc Node { value: 2 }
return
```

- **逐语句状态**：出口按声明逆序处理 b、a；每个变量先 release 并运行可能的合成析构，再立即将其影子槽置 NULL，两步间无分配点；析构 b 时 a 仍登记，原生字段钩子若分配也不会漏根。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:189-195,277-302,569-581`。
- **结论**：✅ 未采用“先整体摘根再析构”；含 `gc` 类型无用户钩子，运行代码只来自不含 `gc` 的字段包装。

## S25　`gc(weak)` 降级、升级与失效

```jenny fragment
val a = new gc Node { value: 1 }
val w: gc(weak) Node = a.weak()
val b: gc? Node = w.upgrade()
drop a
drop b
```

- **逐语句状态**：weak 创建只置 HAS_WEAK、登记 `{entry,gen}`，rc=1；upgrade 校验后 rc=2；drop a rc=1，w 仍不保活；drop b rc=0，对象 DEAD，表项 gen++、obj_ptr=NULL；此后 upgrade/is_alive 均失败。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:332-381`。
- **结论**：✅ 弱引用不参与 RC，强引用归零后所有同 gen 副本统一失效。

## S26　弱父指针使双向树不成环

```jenny fragment
val root = new gc DomNode { id: 1, parent: null, children: Vec.new() }
val child = new gc DomNode { id: 2, parent: root.weak(), children: Vec.new() }
root.children.push(own child)
drop root
```

- **逐语句状态**：child 移入 children 时 rc=1 不变，parent 弱边不计数；root drop 后 root rc=0，析构容器 release child，child rc=0；两者按队列立即析构，parent 弱表项随对象销毁失效。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:360-399`。
- **结论**：✅ 无需等待后备追踪，弱回指确实切断强环。

## S27　不可达强环的 D-a 拆边

```jenny fragment
a.next = b
b.next = a
drop a
drop b
```

- **逐语句状态**：两个局部根消失后，a/b 因互持而 rc>0；收集时根不可达，a,b 同属白集合 W；先失效 W 弱项，W 内部强边只清槽不减计数，再做原生 teardown，全部置 DEAD 并入待归还队列。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:311-319,433-446`。
- **结论**：✅ 不在拆边过程中级联析构白对象，避免半拆图上的重入。

## S28　`gc A → heap B → gc A` 跨原生盒环

```jenny fragment
val a2: gc A = a
b.a = a2
a.b = own b
drop a
```

- **逐语句状态**：局部根消失后，A 与原生 B 构成环；追踪从根不到 A，A 入 W；`detach_fn` 穿透 `heap B`，清除 B.a 和 A.b；随后 B 的原生缓冲/字段正常释放，A 置 DEAD。对原生 B 本体不会误调用托管 `visit`。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:433-446,461-480`。
- **结论**：✅ 原生盒以显式工作项穿透，托管头只作用于真正的 `gc` 对象。

## S29　不可达饱和对象由追踪回收

```jenny fragment
val a = new gc Node { value: 1 }
drop a
```

- **逐语句状态**：设对象此前已进入饱和区；drop 不再修改 rc，但根槽仍按规则清空；若不存在其他可达路径，下次整堆追踪不依赖 rc，将对象列入 W 并按 S27 回收。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:108-110,321-328,433-446`。
- **结论**：✅ “不可达饱和对象”本身不会永久泄漏；与 S30 的存活对象拆边问题须区分。

## S30　饱和存活对象的出边拆减

```jenny fragment
white.child = saturated_live
drop_white_roots()
```

- **逐语句状态**：设 `saturated_live.rc >= SAT`，且仍有已计数根；§2.2 要求饱和后不再增减，§6.4 却要求拆除 white→live 边时真实 rc--。重复“白对象入边—清扫”可使其退出饱和区；饱和期间新增/删除的引用未准确计数，随后普通 release 可在仍有强引用时到 0 并析构。
- **条文**：`docs/design/specs/next/03_gc_and_managed_heap.md:108-110,279-285,433-440`。
- **结论**：**IW2/D-4（🔴）**。条文直接冲突且存在提前析构路径；安全方向应是饱和对象在拆边时同样不减计数，由其不可达时的追踪回收兜底，但本报告不自行改规范。

---

# 三、`handle` / `borrow`（S31–S42，12 场景）

## S31　句柄复制无所有权，`drop h` 不失效对象

```jenny fragment
val h = new handle Session { user_id: 7 }
val h2: handle Session = h
drop h
```

- **逐语句状态**：创建时表拥有对象，表项 `{ptr,gen,type_id,borrow=0}`；复制 h2 只复制 `{idx,gen}`；`drop h` 对 TrivialCopy 报 `E0221`，不会使表项失效；真正死亡只由 `invalidate` 或域协议触发。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:59-78,98-114,158`。
- **结论**：✅ 反例诊断阻止把“释放句柄值”误当“释放对象”。

## S32　多个读 guard 共享

```jenny fragment
val g1: borrow Session = h.get()?
val g2: borrow Session = h2.get()?
drop g1
drop g2
```

- **逐语句状态**：两次校验同一 gen/type；borrow 0→1→2，两个 guard 只读共存；drop g1 后 2→1，drop g2 后 1→0，对象始终由表持有。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:160-185,224-251`。
- **结论**：✅ 读共享、guard 易主/析构决定解锁点。

## S33　读写与写写冲突不留半改状态

```jenny fragment
val g: borrow Session = h.get()?
val w: borrow(mut) Session ! HandleError = h2.get_mut()
```

- **逐语句状态**：读锁存在时 `get_mut` 返回 `HandleError.Borrowed`，borrow 保持 1，未产生 w guard；g 死亡后 `get_mut` 可置 borrow=-1，此时其他 get/get_mut 均失败且不改变 -1。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:168-176,189-200`。
- **结论**：✅ 失败先校验后改状态，catch 后继续也无伪造 guard。

## S34　活 guard 期间 `invalidate` 失败

```jenny fragment
val g: borrow Session = h.get()?
h2.invalidate() catch e { }
drop g
h2.invalidate()?
```

- **逐语句状态**：首次 invalidate 见 borrow=1，返回 Borrowed，gen/ptr/对象均不变；drop g 后 borrow=0；第二次 gen++，随后完整析构并释放对象，旧 h/h2 之后均为 Invalid。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:128-140,178-185`。
- **结论**：✅ 锁管活 guard、gen 管死亡后的陈旧副本，两个窗口不重叠。

## S35　析构钩子重入 invalidate 本对象

```jenny fragment
impl Session {
    pub fn drop(own self) -> void {
        self.alias.invalidate() catch e { return }
    }
}
h.invalidate()?
```

- **逐语句状态**：外层 invalidate 先完成 gen++，再调用 `Session.drop`；钩子内 alias 已失效，返回 `HandleError.Invalid`，不会递归析构本对象；外层继续字段析构和对象释放。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:128-140`。
- **结论**：✅ gen 在钩子前推进，阻断递归双释。

## S36　guard 的 `own`、`?` 与提前 drop

```jenny fragment
val g: borrow Session = h.get()?
val g2: borrow Session = own g
load(g2)?
drop g2
```

- **逐语句状态**：own 后 g Moved、g2 Alive，计数仍 1；`load?` 若失败，LIFO 自动析构 g2 解锁；若成功，显式 drop 提前解锁且出口跳过。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:231-255`；`docs/design/specs/core/04_errors_and_effects.md:176-185`。
- **结论**：✅ 全出口只解锁一次，义务跟随 owning guard。

## S37　表项跨类型复用与 gen 回绕边界

```jenny fragment
h.invalidate()?
val other = new handle Config { }
val stale_result: borrow Session ! HandleError = h.get()
```

- **逐语句状态**：复用后即使 gen 巧合匹配，type_id(Session)≠type_id(Config)，h.get 返回 Invalid 并规范化 h，不会把 Config 当 Session；同类型且完整 2³² 回绕后是已接受的逻辑串台，不是指针绕过。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:98-140`。
- **结论**：✅ 类型检查覆盖跨类型 ABA；理论同型回绕被明确接受，未伪称完全消除。

## S38　空值与失效副本的观测规范化

```jenny fragment
val h2: handle Session = h
h.invalidate()?
val is_null: bool = h == null
val result: borrow Session ! HandleError = h2.get()
```

- **逐语句状态**：失效后 h 首次比较先写回 idx=MAX，再得 true；h2 仍可保留旧位模式，但 get 必须先校验，得 Invalid 后只规范化 h2；两个副本对用户都归为 null，其他副本无需同步写回。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:68-78,160-176`。
- **结论**：✅ 内部可变性不改变 val 语义，也不允许按原始位模式区分失效与空值。

## S39　读者计数上限

```jenny fragment
val another: borrow Session = h.get()?
```

- **逐语句状态**：设 borrow 已为 `u32::MAX-1`；再次取读 guard 先判冲突、再判上限，触发可恢复级 `BORROW_COUNT_OVERFLOW`，计数保持上限且不返回新 guard；展开时既有 guards 正常析构。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:189-201`；`docs/design/specs/next/08_diagnostics_registry.md:155-166`。
- **结论**：✅ 不回绕到写者哨兵或 0；故障先于状态破坏。

## S40　普通对象词法可判冲突

```jenny fragment
rcheck(v) {
    val g: borrow Session = v[i]
    drop v
}
```

- **逐语句状态**：g 对根对象 v 持读计数；同一词法范围内 drop v 与活 guard 冲突，编译器直接报 `E0202`，不进入运行期；若无此拒绝，v 的缓冲区会在 g 前释放。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:248-250,313-323`。
- **结论**：✅ 层间相干性要求静态知识存在处不走 fallback。

## S41　逃逸 guard 与根对象销毁

```jenny fragment
@safe("调用方保证 guard 先于 v 死亡")
fn checkout(v: Vec<Session>, i: i64) -> borrow Session {
    rcheck(v) {
        val g: borrow Session = v[i]
        return g
    }
}
drop v
```

- **逐语句状态**：返回后 g 仍持根对象读计数；若调用方在 g 前 drop v，词法来源已不可判，运行期在销毁点发现计数非零，触发 `RUNTIME_BORROW_VIOLATION`；生产隔离拆除按 LIFO 解锁，不能把 v 先释放。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:291-309,327-345`。
- **结论**：✅ 冲突在破坏前检测；`@safe` 只消警，不关闭检查。

## S42　`Destroying` 遇活 guard 与销毁期分配

```jenny fragment
new handle Session { user_id: 9 }
```

- **逐语句状态**：域销毁时若该 `new` 在钩子中发生，报致命 `HANDLE_POOL_DESTROYING`，工作集不增长；对既有表项，borrow≠0 时 gen++、跳过析构并保留表和对象、记录轻微事件，guard 稍后仍能经 idx 解锁；无跳过项才可释放表。
- **条文**：`docs/design/specs/next/05_handle_and_runtime_borrow.md:142-156,193-201`。
- **结论**：✅ 以有诊断的泄漏避免 guard 解锁访问已释放表；每个被处理对象至多析构一次。

---

# 四、Arena（S43–S58，16 场景）

## S43　不带品牌指针的创建、复制、失效

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val n = new arena(mut a) Node { kind: 1 }
val m: arena Node = n
drop a
val result: Node ! ArenaError = m.get()
```

- **逐语句状态**：new 得到非空 `{idx,gen,obj}`；n/m 是 TrivialCopy 副本，不计数；drop a 先 gen++，borrow=0 故释放全部块；m.get 比较新旧 gen 失败并返回 `ArenaError.Invalid`，不读取 obj。
- **条文**：`docs/design/specs/next/04_arena.md:150-168,195-209,276-322`。
- **结论**：✅ 失效检测只读留存表项，不访问已释放对象。

## S44　内建 null 与冗余可空

```jenny fragment
var n: arena Node = null
val result: Node ! ArenaError = n.get()
var bad: arena? Node = n
```

- **逐语句状态**：n 的 idx=MAX，get 不触碰表项而返回 Invalid；`arena? Node` 在类型检查时报 `E0331`，不会引入第二层 Option 状态。
- **条文**：`docs/design/specs/next/04_arena.md:276-298`；`docs/design/specs/next/00_syntax_and_control_flow.md:113-120`。
- **结论**：✅ null 与域销毁对用户同归 Invalid，空位无额外宽度。

## S45　非平凡对象派生借用的延迟释放

```jenny fragment
fn read(n: arena Node, own a: BumpArena) -> i64 ! ArenaError {
    val r: Node = n.get()?
    drop a
    return r.kind
}
```

- **逐语句状态**：get 后域 borrow=1；drop a 使 gen++ 并置 pending，因 borrow≠0 块保留；r.kind 仍读有效内存；r 在全部局部析构后释放计数，0 且 pending 时释放块，表项才可复用。
- **条文**：`docs/design/specs/next/04_arena.md:195-209,355-372`。
- **结论**：✅ 这是延迟释放要承接的运行期别名场景；新 get 在 gen 改变后均 Invalid，既有 r 则受计数保护。

## S46　词法可判的域 kill

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val n = new arena(mut a) Node { kind: 1 }
val r: Node = n.get()?
drop a
```

- **逐语句状态**：编译器从 new 知道 n 派生自当前 a，且 r 存活到 drop 之后；drop a 在编译期报 `E0202`，不进入运行期 pending 状态。
- **条文**：`docs/design/specs/next/04_arena.md:355-363,405-412`。
- **结论**：✅ 能静态确定的冲突仍静态拒绝，延迟释放不是放宽词法规则。

## S47　平凡对象单次字段写入

```jenny fragment
p.get_mut()?.value = 1
```

- **逐语句状态**：p 为 `arena(mut) Cell`；get_mut 校验 gen 后直接形成可写位置，写入不持读者计数；本语句没有分配、回调或域 kill 点，写完后对象仍由域持有。
- **条文**：`docs/design/specs/next/04_arena.md:324-339`。
- **结论**：✅ 单次写不释放内存，免计数在该边界内成立；不能推广到 S48 的方法动态区间。

## S48　平凡 `mut self` 方法内销毁域

```jenny fragment
impl Cell {
    fn kill_and_write(mut self, own a: BumpArena) -> void {
        drop a
        self.value = 1
    }
}
p.get_mut()?.kill_and_write(own a)
```

- **逐语句状态**：get_mut 后 self 直接指向域内 Cell，平凡可写借用按规则不计数；方法 drop a 时 borrow=0，故 gen++ 并立即释放全部块；下一行仍经 self 写 value，访问已释放内存。
- **条文**：`docs/design/specs/next/04_arena.md:324-339`（mut self 直接作用对象、写不查计数）；`:355-363`（读者只覆盖非平凡派生借用）；`:195-209`（0 计数立即释放）。
- **结论**：**IW2/D-2（🔴）**。最小反例违反“检查之后、绑定死亡之前块不会释放”的访问安全意图；需对可写动态区间也计借期，或禁止其间杀域，现规则二者都未保证。

## S49　平凡只读方法使用快照而非原对象

```jenny fragment
fn read_cell(p: arena Cell, own a: BumpArena) -> i64 ! ArenaError {
    val copy: Cell = p.get()?
    drop a
    return copy.value
}
```

- **逐语句状态**：平凡 get 按位复制内联字段，不形成持续借用；drop a 可立即释放域；copy 位于调用帧，返回读取的是快照，不访问域内存。
- **条文**：`docs/design/specs/next/04_arena.md:324-338`。
- **结论**：✅ 浅复制语义明确；其中的 arena/handle 字段只复制引用值，不能误认为深拷贝。

## S50　品牌直接访问与写一次三件套

```jenny fragment
val kind: i64 = doc.root.kind
doc.arena = BumpArena.new(4096)
```

- **逐语句状态**：doc Alive 且 arena 字段未被 kill 时，品牌证明 root 同域、非空，直接读取无运行期检查；第二行试图单独覆写品牌 arena 字段，违反写一次规则而拒绝，不会使瘦字段失去 ctrl 来源。
- **条文**：`docs/design/specs/next/04_arena.md:58-73,276-320,405-412`。
- **结论**：✅ 反例由品牌宿主不变量拦截，直接访问以同寿为前提。

## S51　跨品牌赋值与多品牌宿主

```jenny fragment
val wrong: arena('b) Node = node_a

struct BadDocument {
    a: BumpArena<'a>
    b: BumpArena<'b>
}
```

- **逐语句状态**：每个 arena 求值铸造不同名义品牌，node_a 不能赋给 'b，报 `E0321`；BadDocument 在声明处报 `E0332`，不会张开两个宿主品牌域。
- **条文**：`docs/design/specs/next/04_arena.md:65-73,111-113,414-420`。
- **结论**：✅ 品牌精确相等且 struct 单品牌，避免同名不同实例被误判同域。

## S52　显式 `narrow_to()` 成功与失败

```jenny fragment
doc.root = external.narrow_to(doc)?
```

- **逐语句状态**：先检查 external 非空/有效，再比较其 `(idx,gen)` 与 doc 域；成功才写瘦 root，失败返回 Invalid 或 BrandMismatch 且字段保持原值；未写 narrow_to 且品牌不可证时直接报 `E0330`。
- **条文**：`docs/design/specs/next/04_arena.md:772-793`；`docs/design/specs/next/08_diagnostics_registry.md:100-104`。
- **结论**：✅ 收窄是先校验后写入，没有失败半赋值。

## S53　品牌宿主整体移动与禁止部分解构

```jenny fragment
val moved: Document = own doc
val Document { arena: da, root: dr, index: di } = other_doc
```

- **逐语句状态**：整体 own 时 arena、root、index 一起移动，首块头部和品牌不变，moved.root 仍可直接访问；部分解构会拆断同寿证明，规则拒绝第二行，不存在只剩瘦指针而没有品牌所有者的值。
- **条文**：`docs/design/specs/next/04_arena.md:65-73,486-510,787-802`。
- **结论**：✅ 品牌跟随值，移动不销毁域，瘦字段不脱离宿主。

## S54　普通返回视图的计数交接

```jenny fragment
fn name_of(n: arena Node) -> str {
    return n.name
}
val s: str = name_of(n)
```

- **逐语句状态**：被调方从直接 arena 形参派生返回视图，持 n 域读者计数；成功返回后调用方对该 `(idx,gen)` 取一次计数；本场景调用期间域未销毁，故即使被调方计数先归零，块仍由存活所有者保留，调用方接计数后再杀域也会延迟。
- **条文**：`docs/design/specs/next/04_arena.md:364-369`；`docs/design/specs/core/03_views_and_origin.md:80-90`。
- **结论**：✅ 在“调用中不杀域”前提下成立；不能据此覆盖 S55。

## S55　返回交接前的最后读者释放

```jenny fragment
fn bad_name(n: arena Node, own a: BumpArena) -> str {
    return n.name
}
val s: str = bad_name(n, own a)
```

- **逐语句状态**：n 与 a 属于同一未品牌域；return 时 a 被析构，gen++、pending，被调方仍有返回视图计数；被调方在全部局部析构后释放该计数，若为最后读者，§2 立即释放块；随后调用方才执行“成功返回后的第一条指令”接计数，此时 pending/块可能已不存在，s 指向已释放内存。
- **条文**：`docs/design/specs/next/04_arena.md:201-209,364-369`。
- **结论**：**IW2/D-3（🔴）**。第 2 条调用方接计数与第 3 条被调方释放计数之间没有保活桥；需要移交既有计数或在被调方最后释放前预接，而非仅在返回后递增。

## S56　返回视图无法映射到直接形参域

```jenny fragment
fn bad_return(x: arena Node) -> str {
    return x.child.name
}
```

- **逐语句状态**：x.child 可属于另一域；调用方只对直接形参 x 的域接计数不足以保护返回值；规范报 `E0328`，可改返回自带 gen 的 `arena str`。
- **条文**：`docs/design/specs/next/04_arena.md:364-369`。
- **结论**：✅ 静态映射拦截跨域返回，不能把 Origin(x) 错当 Origin(x.child) 的实际域。

## S57　`arena str` 子串与冻结 `Vec`

```jenny fragment
val s: arena('a) str = new arena(mut a) str { raw }
val sub: arena('a) str = s[0..len]
val frozen: arena('a) Vec<arena('a) Node> = new arena(mut a) own v
```

- **逐语句状态**：创建 s 复制一次字节，sub 只改 ptr/len、同 idx/gen；域销毁后 sub 与 s 同样 Invalid。v 冻结时元素搬入 arena 缓冲区并释放原堆缓冲，此后只读，无 push；元素满足 ArenaStorable，域销毁不逐元素析构。
- **条文**：`docs/design/specs/next/04_arena.md:556-581,596-612`。
- **结论**：✅ 文本与容器均不引入 String/Vec 的堆所有权残留；越界仍按 `INDEX_OUT_OF_BOUNDS`。

## S58　不带品牌逃逸申明与必然先死

```jenny fragment
fn make() -> arena Node {
    var a: BumpArena = BumpArena.new(4096)
    return new arena(mut a) Node { kind: 1 }
}
```

- **逐语句状态**：返回时 a 必然销毁，返回值一出生即 Invalid，故直接报 `E0322`，`@safe` 不放行；若域由调用方或更长寿宿主拥有，返回/外存不带品牌指针合法但须 `@safe`，之后仍经 get 检查。
- **条文**：`docs/design/specs/next/04_arena.md:422-446`。
- **结论**：✅ 申明只要求审计可能失效的引用，不会把必然悬垂洗成合法。

---

# 五、`new stack`（S59–S64，6 场景）

## S59　动态长度创建与求值次序

```jenny fragment
val scratch: []u8 = new stack [n]u8 { fill: byte }
```

- **逐语句状态**：n 只求值一次，再求值 byte 一次；检查长度后在线性帧栈分配并逐元素按位复制；scratch={ptr,len=n}、Origin={LocalFrame}，元素无析构义务。
- **条文**：`docs/design/specs/next/07_stack_dynamic_alloc.md:50-65`。
- **结论**：✅ 结果是定长普通切片，不产生隐藏拥有者或扩容能力。

## S60　负长度、超上限与 OOM 分级

```jenny fragment
val scratch: []u8 = new stack [n]u8 { fill: 0 }
```

- **逐语句状态**：n<0 或数学乘积 n×size(u8) 超单次上限时，在填充前触发可恢复 `STACK_ALLOC_BAD_LENGTH`，无部分初始化切片；合法长度但内存耗尽为致命 `OUT_OF_MEMORY`。
- **条文**：`docs/design/specs/next/07_stack_dynamic_alloc.md:54-64`；`docs/design/specs/next/08_diagnostics_registry.md:166-175`。
- **结论**：✅ 实参错误与环境耗尽分开；上限检查必须先于分配/填充，不能把溢出后的乘积当长度。

## S61　需要析构或含视图的元素

```jenny fragment
val a: []String = new stack [n]String { fill: s }
val b: [][]u8 = new stack [n][]u8 { fill: s }
```

- **逐语句状态**：String 非 TrivialCopy，[]u8 自身是视图；两者均报 `E0310`，不会留下需要逐元素析构的帧栈，也不会把 fill 的外部 Origin 错写成只有 LocalFrame。
- **条文**：`docs/design/specs/next/07_stack_dynamic_alloc.md:58-64,81-85`。
- **结论**：✅ 反例由元素限定整类封死，帧出口恒零逐对象析构。

## S62　返回、外层驻留与提前 drop

```jenny fragment
return scratch
drop scratch
outer = scratch
```

- **逐语句状态**：return 给更长寿宿主报 `E0207`；drop 对不拥有内存的视图报 `E0221`；赋给寿命更长的 outer 报 `E0203`。帧出口仍统一 restore，不依赖用户释放。
- **条文**：`docs/design/specs/next/07_stack_dynamic_alloc.md:64,97-114`；`docs/design/specs/core/03_views_and_origin.md:63-96`。
- **结论**：✅ 三种误用分别被现有公理覆盖，无隐藏提前回拨。

## S63　循环级回拨

```jenny fragment
while has_work() {
    val tmp: []u8 = new stack [n]u8 { fill: 0 }
    consume(tmp)?
}
```

- **逐语句状态**：tmp 未逃出迭代，入口保存 loop_mark；正常迭代、continue、break、return、? 均恢复该标记；下一迭代复用区间，峰值为单迭代而非累计。
- **条文**：`docs/design/specs/next/07_stack_dynamic_alloc.md:89-94`。
- **结论**：✅ 视图不可出循环是折叠前提；所有出边都有 restore。

## S64　跨 `.await` 的栈切片

```jenny fragment
val tmp: []u8 = new stack [n]u8 { fill: 0 }
io.tick().await
consume(tmp)
```

- **逐语句状态**：tmp 的 Live 跨 await，直接报 `E0203`；合法函数在 await 前恢复本函数标记，恢复后另取标记，因此其他纤程/线程不会共享旧水位。
- **条文**：`docs/design/specs/next/07_stack_dynamic_alloc.md:73-80,110-114`。
- **结论**：✅ 静态禁令与回拨织入配套，不依赖恢复仍在原 OS 线程。

---

# 六、`shared` 四模式、弱引用与饱和（S65–S70，6 场景）

## S65　四模式创建、复制与最后强引用

```jenny fragment
val ro: shared AppConfig = new shared own raw_cfg
val rw: shared(rwlock) Account = new shared(rwlock) own raw_rw
val mx: shared(mutex) Account = new shared(mutex) own raw_mx
val at: shared(atomic) i64 = new shared(atomic) i64 { 0 }
val ro2: shared AppConfig = ro
drop ro
drop ro2
```

- **逐语句状态**：各块创建 strong=1、weak=0；ro2 复制使 strong++，own 移交则不变；drop ro 只减计数，drop ro2 到 0 时析构 AppConfig，weak=0 故释放块。其他模式同一强计数生命周期，载荷访问规则不同。
- **条文**：`docs/design/specs/next/02_concurrency_and_fiber.md:357-413,437-457`；`docs/design/specs/core/02_ownership_and_borrowing.md:162-169`。
- **结论**：✅ 四模式共享统一的 strong/weak 块生命周期，不在复制时深拷贝载荷。

## S66　锁闭包错误出口与拥有型返回

```jenny fragment
return acct.lock(fn(a: Account) -> i64 ! LoadError {
    return load_balance(a)?
})
```

- **逐语句状态**：闭包内 a 是临界区借用绑定；load_balance 失败时错误先物化，锁实现仍执行解锁，再把 `LoadError | SyncError` 返回；返回 i64 是拥有型值，不把 a 或视图带出临界区。
- **条文**：`docs/design/specs/next/02_concurrency_and_fiber.md:417-428`。
- **结论**：✅ 错误路径不遗留写锁，临界区借用不会成为逃逸指针。

## S67　只读、原子与锁访问边界

```jenny fragment
ro.port = 1
at.fetch_add(1, MemoryOrder.Relaxed)
```

- **逐语句状态**：shared 默认 readonly，写字段/调用 mut self 报 `E0106`；atomic 内层限原子标量，操作不经过锁闭包；mutex/rwlock 的载荷读写只在闭包内，返回视图报 `E0709`。
- **条文**：`docs/design/specs/next/02_concurrency_and_fiber.md:375-428`；`docs/design/specs/next/00_syntax_and_control_flow.md:132-145`。
- **结论**：✅ 单域语义层面访问权限完整；跨线程锁竞争与内存序留 W4/实现，不在此宣称已验证。

## S68　强引用先零、弱引用后零

```jenny fragment
val s: shared(mutex) Account = new shared(mutex) own raw
val w: shared(mutex, weak) Account = s.weak()
drop s
val revived: shared(mutex)? Account = w.upgrade()
drop w
```

- **逐语句状态**：weak() 后 strong=1、weak=1；drop s 使 strong=0，立即析构 Account 但保留块；upgrade 单域观察到 strong=0，返回 null；drop w 使 weak=0，两个计数均零后释放块。
- **条文**：`docs/design/specs/next/02_concurrency_and_fiber.md:437-457`。
- **结论**：✅ T 的生命与块的生命分离，弱引用不复活已析构载荷。

## S69　弱引用复制、`own` 与成功升级

```jenny fragment
val w2: shared(mutex, weak) Account = w
val w3: shared(mutex, weak) Account = own w2
val s2: shared(mutex)? Account = w3.upgrade()
```

- **逐语句状态**：w2 复制 weak_rc++，own 到 w3 计数不变；若原强引用仍存活，upgrade 原子 strong_rc++ 并产生新强引用；随后各绑定分别 release，只有全部强/弱位置都归零才释放块。
- **条文**：`docs/design/specs/next/02_concurrency_and_fiber.md:437-457`；`docs/design/specs/core/02_ownership_and_borrowing.md:128-131`。
- **结论**：✅ weak 也是 SharedValue，与 `gc(weak)` 的 TrivialCopy/零计数语义明确区分。

## S70　`shared` 强/弱计数饱和

```jenny fragment
val copy: shared(mutex) Account = s
val weak_copy: shared(mutex, weak) Account = w
drop s
drop w
```

- **逐语句状态**：strong 饱和后增减冻结，T 与块不再因计数释放；weak 饱和而 strong 正常到 0 时，T 仍立即析构，但块因 weak 不回零而保留；两者均只记录轻微 `REFCOUNT_SATURATED`，不回绕。
- **条文**：`docs/design/specs/next/02_concurrency_and_fiber.md:437-442`；`docs/design/specs/next/08_diagnostics_registry.md:171-174`。
- **结论**：✅ 饱和导致资源泄漏而非提前析构；与 GC 有后备追踪回收不同，shared 明确永久保留饱和块。

---

# 七、补充矩阵（4 张，32 格）

## M1　`gc` 路径可空字段操作（2×4=8 格）

| 操作 | 字段写入后 | 旧值归属 | 现行结论 |
| :--- | :--- | :--- | :--- |
| `own g.slot`（非空 `heap U`） | 无合法空洞 | 若允许会与别名/析构冲突 | ❌ `E0208` |
| `g.slot.take()`（`heap? U`） | null（若允许） | 返回临时值唯一持有 | ⚠️ IW2/D-1，待裁定及顺序规则 |

| 操作 | 新值计数 | 旧字段析构 | 现行结论 |
| :--- | :--- | :--- | :--- |
| `g.slot = own p` | 按 `heap` 唯一移交 | 覆写三步释放旧值 | ✅ core/02 §3.1.7 |
| `g.slot = null` | 无 | 释放旧值，别名见 null | ✅ 空位可表示位置覆写 |

## M2　Handle 操作失败原子性（4×2=8 格）

| 操作 / 前置 | 返回或故障 | 状态是否改变 |
| :--- | :--- | :--- |
| get / gen 或 type 失配 | `HandleError.Invalid` | 仅当前句柄规范化 null；表项不变 |
| get_mut / borrow≠0 | `HandleError.Borrowed` | borrow、gen、对象均不变 |
| invalidate / borrow≠0 | `HandleError.Borrowed` | 不 gen++、不析构 |
| get / 读者已满 | `BORROW_COUNT_OVERFLOW` | 计数保持，故障展开释放既有 guards |

## M3　`shared` 计数状态（4×2=8 格）

| strong / weak 状态 | upgrade | 析构与块释放 |
| :--- | :--- | :--- |
| strong>0 / weak≥0 | 成功，strong++ | strong 未零，T 存活 |
| strong=0 / weak>0 | null | T 已析构，块保留 |
| strong=0 / weak=0 | 无弱值可调用 | T 已析构，块可释放 |
| 任一计数饱和 | 按另一侧当前状态 | 对应释放义务冻结，只泄漏不回绕 |

## M4　`new stack` 出口（4×2=8 格）

| 出口 | 切片状态要求 | 帧栈动作 |
| :--- | :--- | :--- |
| 正常 return | 返回值不得含该视图 | restore(frame_mark) |
| `?` 错误 | 错误值不得含该视图 | restore(frame_mark) |
| 循环 continue/break | 视图未出迭代 | restore(loop_mark) |
| `.await` | Live 不得跨挂起点，否则 E0203 | await 前 restore，恢复后重新 save |

---

# 八、缺陷证据收敛与裁定材料

## IW2/D-1（🟠）：20/D-5 确为规则空白

core/02 将 `heap? T` 字段列为可 `take()` 的空位位置，next/03 又禁止经共享 `gc` 宿主单独 `own` 字段；`take()` 同时包含“置 null 的覆写”和“返回旧值的移出”，现行文本没有决定归入哪一类。S21 表明，若允许，安全证明必须至少包含：旧值立即成为唯一 owning 临时根、字段在别名可观察前进入合法 null、返回与置空之间无使用旧字段的分配/钩子、后续合成析构只看到 null。拒绝也可形成一致语义，但必须明确诊断及与 core/02 的例外关系。**本包不替用户选择允许或拒绝。**

## IW2/D-2（🔴）：平凡可写借用未覆盖完整动态区间

next/04 用“写入不释放内存”证明无需计数，只对单条字段写成立；`mut self` 方法却是任意用户代码区间。S48 中 drop a 是合法显式域死亡，borrow=0 使块立即释放，之后的 self.value 写入没有 gen 再检。此路径不需要并发、FFI 或 unsafe，故是实际规范级 UAF。

## IW2/D-3（🔴）：返回计数交接存在先后空窗

S54 的常规情形因所有者仍存活而安全；S55 则让所有者在被调返回路径死亡。按 §4.2 第 3 条，被调方最后释放其计数会执行 pending 释放；按第 2 条，调用方只能在返回后接计数。两条顺序组合不能保证返回视图存活，必须引入“计数所有权随返回值移交”或等价的预接协议，并同时规定重复域去重、错误出口和 overflow 出口。

## IW2/D-4（🔴）：饱和计数不能按普通入度继续减

S29 证明不可达饱和对象的追踪回收成立；S30 暴露的是另一类对象：仍可达、rc 已饱和。若拆边仍 rc--，就违反“之后递增与递减都不再改变计数”。一旦退出饱和区，饱和期间未记录的位置增减无法重建，普通 release 可提前归零。应按饱和分支单独裁定拆边动作，不能复用普通“真实 rc-- 恰好一次”。

## IW2/D-5（🟡）：关联卷陈旧标记

`docs/design/specs/next/01_traits_and_generics.md:296` 仍写 arena 缓冲区归属“未闭合（🔬）”，而 `docs/design/specs/next/04_arena.md:604-608` 已明确搬入 arena、释放原堆缓冲、此后只读。属于陈旧指针，可能误导容器实现者。

## IW2/D-6（🟡）：Document 示例未遵守现行表面与 own 规则

`docs/design/specs/next/04_arena.md:463-469,501-506` 使用 `String.from`，但 `docs/design/specs/surface/03_stdlib_surface.md:75-84` 登记的是 `String.from_str`；`arena` 与 `index` 是 UniqueMove，示例 `Document { arena: arena, root: root, index: index }` 也违反 `docs/design/specs/core/02_ownership_and_borrowing.md:124-131` 的字段显式 own。示例需整体修订后才可作为正例。

---

# 九、覆盖核对

| 主题 | 场景 | 覆盖结果 |
| :--- | :--- | :--- |
| heap / String / Vec / SlotBuf | S01–S14（14） | 创建、三态、复制/own、借用、覆写、取出、错误出口、析构、饱和 |
| gc | S15–S30（16） | 全位置计数、直接与投影借用、根、尸体、weak、环、D-a、饱和、20/D-5 |
| handle / borrow | S31–S42（12） | 失效、读写冲突、重入、全出口、复用、规范化、溢出、逃逸、Destroying |
| arena | S43–S58（16） | 可空、品牌、mut、延迟释放、返回交接、收窄、str、冻结 Vec、逃逸 |
| new stack | S59–S64（6） | 初始化、长度失败、元素限制、逃逸、循环、await |
| shared | S65–S70（6） | 四模式、锁错误、weak、计数移交、饱和 |
| 补充矩阵 | M1–M4（32 格） | gc take 邻接规则、handle 原子失败、shared 状态、stack 出口 |

**最终统计**：70 场景，4 张矩阵 32 格；**3 🔴 / 1 🟠 / 2 🟡**。除上述六项外，本包场景均只在所列条文前提下判 ✅；实现候选与 L2 目标没有被当作已验证事实。
