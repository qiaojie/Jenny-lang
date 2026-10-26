# 复验 M 线 · W2：单域生命周期

> **线 / 阶段**：M / R1。**基线**：`538e391`。不盲推，说明见 [W0](./W0_open_markers.md) 页首。
> **范围**：`heap` / `String` / `Vec` / `SlotBuf`、`gc`（含 §8.6 访问独占）、`handle` / `borrow`、arena、`new stack`、`shared`。
> **统计**：60 个场景；**0 🔴 / 0 🟠 / 1 🟡**。另有 3 个场景依赖 W9 的 🔴 / 🟠（M-W9/D-2、M-W9/D-3、M-W9/D-5）。

## 1. 原生值与容器（1–10）

| # | 片段 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `val q: heap Node = own p; drop q` | 易主净零；`drop` 析构 pointee 并释放壳 | ✅ |
| 2 | `new heap own p`（`p: heap T`） | 直接嵌套 | `E0306` ✅ |
| 3 | `val q = new heap Node { a: make(), b: make2() }`，`make2` 故障 | 构造事务：未分配壳；`a` 的临时值 LIFO 析构 | ✅ |
| 4 | `s = s.sub_string(0, 4)?` | ① 先求值（旧母串仍活）；② 旧值移入 `__old` 并写入；③ `__old` 计数减一 | ✅ |
| 5 | 两线程首次 `hash()` 同一 `0b01` 串 | relaxed 原子写同值 | 有定义 ✅ |
| 6 | `v.clear()`（`v: Vec<Res>`，`Res` 有钩子，某钩子故障） | 先置 `len = 0`，元素在容器外析构；故障后容器为空，拆除不重复析构 | ✅ |
| 7 | `v[i] = own n`，旧元素钩子故障 | 旧元素移入 `__old`，新元素就位；只展开 `__old` | ✅ |
| 8 | `for own x in own v { if c { break } }` | 剩余元素随残骸析构 | ✅ |
| 9 | `match buf.put(own x) { SlotPut.Placed(i) -> …, SlotPut.Full(own y) -> keep(own y) }` | 满槽时元素原样交回 | ✅ |
| 10 | `buf.take(i)` 期间存在 Origin 含 `buf` 的视图 | `mut self` 命中冻结 | `E0202` ✅ |

## 2. `gc`（11–30）

| # | 片段 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 11 | `val a = new gc N {…}; val b = a` 后出口 | 计数 1→2→0，立即析构 | ✅ |
| 12 | 两节点互指后局部死亡 | 后备追踪：冻结 W、失效弱项、拆边、teardown | ✅ |
| 13 | `touch(g.items, h)`，被调方 `h.items = Vec.new()` | 调用点在 `g` 上登记读访问；`h` 写字段前检查，冲突 → `RUNTIME_BORROW_VIOLATION`，旧缓冲未释放 | ✅ |
| 14 | `g.touch()`，方法体借用 `self.items` 并调用会改写 `h.items` 的函数 | 接收者登记覆盖整个方法体；冲突同上 | ✅ |
| 15 | `g.inc()`（`mut self`），方法体内 `self.n += 1` | 写访问持有者自身写入，不冲突 | ✅ |
| 16 | `g.inc()` 方法体经别名调用 `h.read()` | 读访问与写访问冲突 | 故障 ✅（预期代价，§8.6 取舍已写明） |
| 17 | `val s: String = g.name` | retain 复制，不是借用，不登记 | ✅ |
| 18 | `inspect(g.count)`（`count: i64`，`inspect(n: i64)`） | `TrivialCopy` 只读传参可按值传递（core/02 §2.6），被调方读到的是快照，别名改写不会造成内存问题；但 §8.6 第 1 条把“默认只读传参”一律列入登记 | 安全 ✅；是否登记没写明 → **M-W2/D-1 🟡** |
| 19 | `g.a.b.touch()`（`a: gc A`，`b: B`） | `g.a` 是 `gc` 引用读取，临时计数保活；登记在 `A`（直接包含 `b` 的对象）；别名改写 `g.a` 只换引用，`A` 仍活 | ✅ |
| 20 | `g.opt.take()`（`opt: heap? Buf`），同时有借用登记 | `take` 是写入，冲突即故障；无登记时按四条前提执行 | ✅ |
| 21 | `for x in g.items { … }`（`items: Vec<i64>`） | 每轮按值提取，不跨用户代码持有借用，不登记 | ✅ |
| 22 | `for x in g.items { h.items.clear() }`（`items: Vec<heap X>`） | `UniqueMove` 元素的每轮绑定是借用，跨越循环体 | **依赖 M-W9/D-2（🔴）** |
| 23 | 父对象析构时，`listener` 钩子 `upgrade()` 已入队的子对象 | 入队即失效弱项 → `null` | ✅ |
| 24 | 白对象指向饱和的存活对象 | 只清槽 | ✅ |
| 25 | 不可达的饱和对象 | 追踪回收 | ✅ |
| 26 | 白对象 `outer` 经 `heap dyn` 指向存活的 `root` | VTable `detach_fn` 穿透，恰好一次 `rc--`；第 5 步释放壳 | ✅ |
| 27 | 连带归零队列中第 2 个对象的钩子故障 | 完成剩余字段 → 待归还 → 拆除态排空 → 复位 | ✅ |
| 28 | `gc` 对象字段持冷 `Fiber`（`Fiber` 实参含 `gc` 引用） | 冷帧创建即登记为根（§3.3 第 5 条），与宿主的追踪关系未定义 | **依赖 M-W9/D-3（🔴）** |
| 29 | `if d is Button(b)`（`d: gc dyn P`） | `b` 是 retain 出的 `gc Button`；借用 `b.items` 时登记 | ✅ |
| 30 | `new gc Pair { a: make(), b: fault() }` | 构造事务：未分配、未置 `rc`、未登记根 | ✅ |

## 3. `handle` / `borrow`（31–40）

| # | 片段 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 31 | `h2 = h; h.invalidate(); h2.get()` | `Invalid` | ✅ |
| 32 | guard 存活时 `invalidate` | `Borrowed` | ✅ |
| 33 | `get_mut` 存活时 `get` | `Borrowed` | ✅ |
| 34 | 载荷钩子经句柄副本 `invalidate` 自身 | `gen` 已递增 → `Invalid` | ✅ |
| 35 | `new handle Holder { saved: some(own g) }`（`g: borrow T`） | `ContainsGuard(Holder)` | `E0335` ✅ |
| 36 | guard 存入帧内 `heap GuardBox` | 树形存储，`@safe` 申明 | ✅ |
| 37 | `rcheck(v)` 产生的 guard 经 `@safe` 返回，调用方 `drop v` | 运行期检查计数 | `RUNTIME_BORROW_VIOLATION` ✅ |
| 38 | `drop h` | | `E0221` ✅ |
| 39 | 读者计数已达上限再 `get` | | `BORROW_COUNT_OVERFLOW` ✅ |
| 40 | 域结束 `Destroying` | 合法程序中计数为 0（§5.3），逐项析构，释放表 | ✅ |

## 4. arena（41–52）

| # | 片段 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 41 | `p.get_mut()?.kill_and_write(own a)` | `mut self` 持读计数；方法内 `drop a` 延迟释放；写入有效内存 | ✅ |
| 42 | `val m = p.get_mut()?; drop a; m.x = 1` | 同一函数内可判，报 `E0202` | ✅ |
| 43 | `p.get_mut()?.x = 1` | 静态消除计数 | ✅ |
| 44 | `bad_name(n, own a)` 返回由 `n` 派生的视图 | 预取（`gen + 1` 且待释放）→ 局部析构 → 移交 | ✅ |
| 45 | 预取两个候选域，第 2 个溢出 | 回滚第 1 个，报 `BORROW_COUNT_OVERFLOW` | ✅ |
| 46 | `fn name_of(n: arena Node) -> str ! ArenaError { return n.get()?.name }` 错误出口 | 不预取 | ✅ |
| 47 | `Document` 品牌宿主 `doc.arena = BumpArena.new(64)` | | `E0333` ✅ |
| 48 | `val Document { arena, root, index } = own doc` | | `E0334` ✅ |
| 49 | arena 对象字段 `w: gc(weak) Node` | 结构归纳基例 | ✅ |
| 50 | `@tls static SCRATCH: BumpArena = BumpArena.new(4096)` | 放行；随域结束第 2.3 步析构 | ✅ |
| 51 | `val r = g.doc.root`（品牌宿主内联在 `gc` 对象中） | 展宽为不带品牌的 `arena Node`，访问须 `get()` | ✅ |
| 52 | `new arena(mut a) Node { child: new arena(mut a) Node {…} }` | 外层 `a` 是否在求值初始化式之前就进入预订，规则有歧义 | **依赖 M-W9/D-5（🟠）** |

## 5. `new stack` 与 `shared`（53–60）

| # | 片段 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 53 | `new stack [n]u8 { fill: 0 }`，`n < 0` | | `STACK_ALLOC_BAD_LENGTH` ✅ |
| 54 | `new stack` 切片跨 `.await` | | `E0203` ✅ |
| 55 | `drop scratch` | | `E0221` ✅ |
| 56 | `shared AppConfig` 写字段 | | `E0106` ✅ |
| 57 | `w.upgrade()` 与最后一次 `drop` 竞态 | CAS 条件递增；先减到 0 则失败 | ✅ |
| 58 | 饱和的 `strong_rc` 上 `upgrade()` | 恒成功、不递增 | ✅ |
| 59 | `shared(mutex) T` 中 `T` 含 guard | `¬Send` → `E0704`；`E0335` 重申 | ✅ |
| 60 | `shared` 强引用自环 | 泄漏，以 `weak` 破环（已接受） | ✅ |

## 6. 缺陷

| 编号 | 级别 | 摘要 | 修复方向（汇总时定） |
| :--- | :-: | :--- | :--- |
| M-W2/D-1 | 🟡 | next/03 §8.6 第 1 条把“默认只读传参”一律列入访问登记，没有区分 `TrivialCopy` 位置——这类位置按值传递，不存在存储悬垂。按字面实现会让别名改写一个计数器字段也引发故障，扩大故障面 | 写明：`TrivialCopy` 位置的只读传参与绑定按值处理，不登记；或者明确保留登记，作为“借用期间值不变”的语义保证，二者择一 |
