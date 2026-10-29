# vNext 纸面推演 · 22：W2 单域生命周期（2026-10-26）

> **推演对象**：每个存储域的“创建 → 复制 / 移交 / 借用 → 覆写 → 析构”全链——`heap` / `String` / `Vec` / `SlotBuf`（core/01–02、surface/03）、`gc`（next/03）、`handle` / `borrow`（next/05）、`arena`（next/04）、`new stack`（next/07）、`shared`（next/02 §6）。[全量纸面推演计划](../../../plan/archive/full_dry_run_plan.md) W2。
> **规范基线**：提交 `10b7bd5`。按计划 §5 第 0 条（2026-10-26 用户裁定），本包**只登记、不修复**；结论受未修缺陷影响处注明依赖编号。
> **结论**：**2 🔴 / 4 🟠 / 2 🟡**（含 20/D-5 的推演结论）。
> **更正**（[29 号汇总](./29_dry_run_consolidation.md)，2026-10-26）：第 25 场景的 ✅ 不成立——§2.2 第 5 条与 §6.4 第 4 步相互矛盾，改判 C-07 🔴（独立线 IW2/D-4）。本报告 §4 漏掉的两条 arena 🔴 由独立线发现：平凡对象的 `mut self` 方法内销毁所属域（C-09），返回视图交接的空窗（C-10）。

---

## 1. `heap` / `String` / `Vec` / `SlotBuf`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `new heap own p`（`p: heap T`） | `E0306` | ✅ |
| 2 | `val q: heap AppConfig = new heap own raw`（`raw: AppConfig` 栈值） | 按值移入新壳，σ(raw) = Moved | ✅ |
| 3 | `val v: str = s.as_str(); drop s` | 冻结 → `E0202` | ✅ |
| 4 | `String` RC 饱和后 `drop` | 饱和区不再递减，母串不释放，`REFCOUNT_SATURATED` 轻微级 | ✅ |
| 5 | `Vec<heap Node>.pop()` 的结果类型 | 签名 `-> T?`，`T = heap Node` 代入后语义是 `Option<heap Node>` = `heap? Node`，不是书写形态 `heap Node?`（= `heap Option<Node>`）；core/02 §5 语料已按 `heap? Node` 书写。泛型代入按语义而非文本，next/00 §1.7.1 第 4 条已覆盖 | ✅ |
| 6 | `val n: heap Node = v[0]` 存活期间 `v.push(own m)` | 借用绑定锁容器 → `E0202` | ✅ |
| 7 | `val s: String = v[0]` 后 `v.clear()` | retain 出的独立值，不受影响 | ✅ |
| 8 | `for own x in own v { if c { break } }` | 剩余元素随容器残骸析构 | ✅ |
| 9 | `v[i] = own n` 时旧元素钩子故障 | 依赖 **21/D-1**（覆写先析构旧值） | ⏸ 依赖 21/D-1 |
| 10 | `buf.take(i)` 期间有 `Origin = {buf}` 的视图 | `mut self` 命中冻结 → `E0202` | ✅ |
| 11 | **`buf.put(own x)` 满槽** | 签名 `put(mut self, own x: T) -> i64 ! CapacityError`：失败时 `x` 已移入且无处交回，只能析构。core/04 §2.3 的指导是“可能失败的函数在成功之前不接管所有权，或在返回值中交回”，标准库自身的 API 与之相悖 | **22/D-8 🟡** |
| 12 | `own self` 消费式解壳时 pointee 字段上有视图 | 冻结 → `E0202` | ✅ |

## 2. `gc`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 13 | `val a = new gc Node {…}; val b = a` 后作用域退出 | rc 1 → 2 → LIFO 两次 `release` → 0 → 立即析构 | ✅ |
| 14 | 两节点互指后局部死亡 | rc 各为 1，不归零；后备追踪：冻结 W = {a, b} → 失效弱项 → 拆边（W 内只清槽）→ 原生 teardown → `DEAD` → 待归还 | ✅ |
| 15 | `f(g.child)`，f 内经别名 `h.child = other` | 投影源持临时计数（GC-6），旧 child 在调用期间存活 | ✅ |
| 16 | `f(x)`（x 为局部 `gc`），同时 x 被 `fn[mut x]` 闭包借出 | 只读传参命中 MutBorrowed → `E0106` 变体；零计数的前提（借用期不变）成立 | ✅ |
| 17 | **借用 `gc` 对象内的非 `gc` 字段**：`struct Bag { items: Vec<i64> }`；`fn touch(v: Vec<i64>, h: gc Bag) -> i64 { h.items = Vec.new(); return v[0] }`；调用 `val h = g; touch(g.items, h)` | `g.items` 以默认只读借用传入（传字段地址）。GC-6 的临时计数只针对 `gc` 类型的值（保住 g 本身），不冻结 g 的字段；`E0215` 只禁视图，不禁借用传参、接收者借用与模式借用绑定。被调方经别名 `h` 覆写 `items`（`gc` 对象字段可经任一别名改写，next/03 §8.3），旧缓冲区释放，`v[0]` 读已释放内存。`self` 接收者（`g.items.f(h)`）与 `if g.opt is some(v)` 借用绑定同理。arena 对此用“平凡对象不可借用”（`E0325`）封住，`gc` 侧没有对应规则 | **22/D-2 🔴** |
| 18 | `gc_obj.items.len()` / §8.4 `for` 脱糖 | 单次调用内没有用户代码能经别名改写（`len` 是白盒）；脱糖每轮重读 `len` | ✅（17 的反例需要调用期间运行用户代码） |
| 19 | `own g.items` | `E0208` | ✅ |
| 20 | **20/D-5：`g.opt.take()`（`opt: heap? Buf`）** | `take` 是白盒 `mut self`：读出旧值、写入 `null`，中间不运行用户代码，相当于“覆写为 `null` 并返回旧值”。宿主的其他别名随后看到 `null`，是合法空洞（core/02 §3.3 第 2 类）。与 `E0208` 的理由（移出后共享宿主留下不可表示的空洞）不冲突 | ✅ 可放行（待汇总裁定，同 22/D-2 一并处理 `gc` 路径上的 `mut self` 调用） |
| 21 | `gc` 类型定义钩子 | `E0213` | ✅ |
| 22 | 不含 `gc` 的包装类型（有钩子）持 `handle Payload`，`Payload` 含 `gc` 字段；该包装在后备追踪清扫中析构，钩子经句柄读 `Payload.g` | 句柄表是根，经它到达的对象都已标记、不在 W 中（next/03 §11 第 5 条） | ✅ |
| 23 | **弱引用复活待析构对象**：`struct Node { listener: Listener, kids: Vec<gc Node> }`，`Listener` 不含强 `gc`、有钩子、持 `gc(weak) Node` 指向某个子节点 | 父节点归零 → 析构循环处理父节点：合成析构按逆序先析构 `kids`（子节点 `rc` 归零，**入队但尚未处理**，其弱表项仍有效），再析构 `listener`，钩子 `upgrade()` 子节点：`e.gen == w.gen && obj_ptr != NULL` 成立 → `rc++` 返回强引用。之后队列弹出该子节点，照常置 `DEAD`、析构、交待归还——钩子拿到的强引用（可能已存入 `@tls` 或句柄载荷）指向尸体。`is_alive()` 同样误报。`MayContainStrongGc` 只看强引用，`gc(weak)` 字段不阻止钩子 | **22/D-1 🔴** |
| 24 | 同上，但发生在后备追踪清扫中 | 第 3 步先失效 W 的全部弱项，再拆边与 teardown → 升级得 `null` | ✅（只有立即析构路径有窗口） |
| 25 | 饱和对象被拆边指向 | 拆边对饱和计数是空操作，不会归零 | ✅ |
| 26 | 析构中的钩子分配 `gc` 对象 | `in_finalizer` 期间不触发收集；分配失败前先排空待归还队列，仍失败为 `OUT_OF_MEMORY` | ✅ |
| 27 | `drop x`（`x: gc T`） | `rc--` | ✅ |
| 28 | 只含 `gc` 字段的 struct 复制 | `SharedValue`，逐条 `gc` 子边 `rc++` | ✅ |

## 3. `handle` / `borrow`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 29 | `h2 = h; h.invalidate(); h2.get()` | `Invalid`，规范化 h2 当前槽位 | ✅ |
| 30 | guard 存活时 `invalidate` | `Borrowed`，不改状态 | ✅ |
| 31 | `get_mut()` 存活时 `get()` | `Borrowed` | ✅ |
| 32 | 载荷钩子经句柄副本 `invalidate` 自身 | gen 已递增 → `Invalid` | ✅ |
| 33 | 载荷钩子内 `new handle` 使表扩容搬移 | 被析构表项第 4 步才进 freelist；guard 经 `idx` 重定位 | ✅ |
| 34 | `rcheck(v)` 产生的 guard 经 `@safe` 存入外部字段，之后 `v.push(…)` | `v` 的类型在运行期借用类型集中，`push`（`mut`）检查计数 → 可恢复级故障 | ✅ |
| 35 | 对局部栈值 `rcheck` 后让 guard 经 `return` 逃逸 | guard 与局部销毁在同一函数，词法可判 → 编译错误（A-12） | ✅ |
| 36 | guard 存入 `gc` 对象字段，该对象成环被后备追踪回收 | teardown 析构 guard、解锁；成环泄漏归 RISK-1（W7） | ✅（W7 继续） |
| 37 | `drop h` | `E0221` | ✅ |

## 4. arena

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 38 | `var a: BumpArena<'a> = …; val n: arena('a) Node = new arena(mut a) Node {…}; n.kind` | 品牌非空、域存活 → 直接访问 | ✅ |
| 39 | 不带品牌形参 `n: arena Node` 直接 `n.kind` | `E0329`；`n.get()?.kind` 合法 | ✅ |
| 40 | next/04 §4.2 交接示例 `fn name_of(n: arena Node) -> str { return n.name }` | `n` 不带品牌，直接访问按 §4.1 报 `E0329`；示例应为经 `get()` 的写法（交接规则本身不受影响） | **22/D-7 🟡** |
| 41 | 他函数持派生视图时销毁域 | 延迟释放块 | ✅ |
| 42 | `a = BumpArena.new(64)` 后使用旧品牌值 | kill 点后旧实例的存活证明失效 → 直接访问 `E0329`，`get()` 得 `Invalid` | ✅ |
| 43 | **品牌宿主 `doc.arena = BumpArena.new(64)`；`val Document { arena, root, index } = own doc` 部分解构** | next/04 第 22、24 条禁止单独覆写品牌宿主的 arena 字段与部分解构，但注册表无对应诊断码（`E0321`–`E0332` 均不覆盖），编译器无法报出 | **22/D-5 🟠** |
| 44 | `narrow_to` 失配 | `BrandMismatch` | ✅ |
| 45 | `new arena(mut a) own v`（`v: Vec<i64>`） | 冻结进 arena，σ(v) = Moved | ✅ |
| 46 | 平凡对象取视图 | `E0325` | ✅ |
| 47 | **`gc` 对象持 `Document`（含 `BumpArena`）并成环，线程结束** | 域结束协议第 2 步“arena 表按 next/04 §2”处理，第 5 步最终清扫才对 W 中对象做原生 teardown，其中运行 `BumpArena_drop`（访问 `table[idx]`）。next/04 §2 只规定单个域的销毁，没有规定域结束时 arena 表本身何时释放；若第 2 步释放了表，第 5 步即访问已释放的表。被保留的句柄表项对象若持有 `BumpArena`，同样要求表保留到进程结束 | **22/D-4 🟠** |

## 5. `new stack`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 48 | `n < 0` | `STACK_ALLOC_BAD_LENGTH` 可恢复级 | ✅ |
| 49 | 视图跨 `.await` | `E0203`（直接规则） | ✅ |
| 50 | `g(scratch).await`（scratch 来自 `new stack`） | 视图作为被等待调用的实参，在挂起期间存活 → 跨 `.await` → `E0203`；若放行，§3.1 第 4 条在 `.await` 前回拨水位会让子任务读已回收区间——两条规则一致 | ✅ |
| 51 | 循环内 `new stack` 赋给循环外变量 | `E0203` | ✅ |
| 52 | `drop scratch` | `E0221` | ✅ |

## 6. `shared`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 53 | `shared AppConfig` 改字段 | `E0106` | ✅ |
| 54 | `lock` 闭包返回视图 | `E0709` | ✅ |
| 55 | `strong_rc` 归零后 `upgrade()` | `null`；块在 `weak_rc` 归零后释放 | ✅ |
| 56 | `shared(mutex) T` 的 `T` 含 `gc` 或 `borrow` | `Send` 否定 → 拒绝；RISK-1 的 “`shared` 载荷”路径由此不可达（W7 记入） | ✅ |
| 57 | `shared` 强引用自环 | 无后备追踪，泄漏；规范以 `weak` 破环为既定写法，无检测 | ✅（已知，W7 汇总泄漏面时列入） |

## 7. 域结束

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 58 | **线程正常结束时，成环垃圾中某个不含 `gc` 的字段类型的钩子访问 `@tls static`（如日志计数器）** | 域结束协议：第 2 步析构 `@tls`、第 4 步封闭入口，第 5 步最终清扫才运行 W 中对象的钩子 → `DOMAIN_SEALED_ACCESS` 致命级，进程终止。被保留句柄表项之外，载荷钩子在第 2 步的句柄表 `Destroying` 中 `new handle` 同为致命（`HANDLE_POOL_DESTROYING`）。普通程序在“线程结束时恰有环垃圾”的常见情形下即可因合法钩子而终止，与“致命 = 运行时不变式被破坏”的归级判据（core/04 §7.3）不符 | **22/D-3 🟠** |

## 8. 发现汇总

| 编号 | 级别 | 摘要 | 修复方向（汇总时裁定） |
| :--- | :-: | :--- | :--- |
| 22/D-1 | 🔴 | 立即析构路径上，已入析构队列但未处理的对象弱表项仍有效，钩子可经 `upgrade()` 复活它，随后被析构 → 悬垂强引用 | `upgrade` / `is_alive` 增加 `rc > 0 ∧ ¬DEAD` 条件，或在入队时即失效弱项 |
| 22/D-2 | 🔴 | 经 `gc` 路径到达的非 `gc` 位置可被借用（传参、接收者、模式绑定），借用期间别名覆写使其悬垂；`E0215` 只覆盖视图 | 候选：(a) 把 `E0215` 扩到一切借用，只读访问改为复制或经白盒原语；(b) 经 `gc` 路径的借用期间持字段级锁；(c) `gc` 对象字段只允许经 `mut` 白盒方法整体替换，借用期间禁止覆写（需别名分析，不可行）。与 20/D-5、21/D-5 同批裁定 |
| 22/D-3 | 🟠 | 域结束时，成环垃圾的普通钩子访问 `@tls` / 新建句柄即致命 | 候选：封闭前先做一次后备追踪；或把封闭后的访问改为可恢复 / 轻微并定义返回 |
| 22/D-4 | 🟠 | 域结束时 arena 表的释放时机未定，与第 5 步清扫、被保留句柄表项中的 `BumpArena` 冲突 | 写明 arena 表与句柄表同规则：有被保留对象时保留到进程结束 |
| 22/D-5 | 🟠 | 品牌宿主写一次与禁止部分解构没有诊断码 | 登记新码 |
| 20/D-5 | 🟠 | 经 `gc` 路径 `take()`：推演结论为可放行 | 汇总裁定 |
| 22/D-7 | 🟡 | next/04 §4.2 `name_of` 示例对不带品牌形参直接访问 | 改示例 |
| 22/D-8 | 🟡 | `SlotBuf.put` 失败时吞掉已移入的元素，与 core/04 §2.3 指导相悖 | 改为 `-> i64 ! CapacityError` 之外交回元素（如 `-> SlotPut<T>` 或先 `reserve`） |
| （依赖） | — | 第 9 场景依赖 21/D-1 | — |
