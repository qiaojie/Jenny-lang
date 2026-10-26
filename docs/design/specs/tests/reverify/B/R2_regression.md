# B 线独立复验 · 阶段 R2：C-01–C-57 逐条回归回放

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R2 回归回放（在 R1 全部交付后进行，不回改 R1 结论）
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **对照清单**：[29 号汇总报告](../../29_dry_run_consolidation.md) §2 的 `C-01`–`C-57`（14 🔴 / 31 🟠 / 12 🟡）
> **统计结果**：
> - **已关闭**：**54 条**
> - **部分关闭 / 修复引入新问题**：**3 条**（`C-02` 部分关闭 → 残余路径已在 R1 检出为 `B-W1/D-2` 🔴；`C-03` 部分关闭 / 修复引入新问题 → 已在 R1 检出为 `B-W1/D-1` 🔴 与 `B-W1/D-3` 🟡；`C-04` 部分关闭 → 多跳 `gc` 路径残余已在 R1 检出为 `B-W2/D-1` 🔴；另 `C-09` 的 `a.get_mut()?.succ = b` 语法面已在 R1 检出为 `B-W2/D-2` 🟠）
> - **未关闭**：**0 条**
> - **R2 新发现（R1 未检出）**：**0 条**（R2 检出的残余路径在 R1 阶段已全部检出并登记）

---

## 1. 🔴 级缺陷回归回放（C-01–C-14）

### C-01 🔴：覆写时先原地析构旧值，旧值钩子故障后宿主带着已析构字段进入拆除；白盒容器先析构元素后收缩边界
* **最小反例**：`m.part = Part { id: 2 }`（旧 `m.part` 的 `drop` 钩子内 `1 / 0`）；`v.clear()`（第 1 个元素 `drop` 钩子内 `1 / 0`）。
* **逐语句推演**：
  1. `core/02 §3.1` 第 7 条与 `§3.2` 完整性公理第 1 条：① 求值 `Part { id: 2 }` 到 `__tmp` → ② 旧 `m.part` 按位移入 `__old`、`__tmp` 写入 `m.part` → ③ 析构 `__old` 触发故障，展开仅析构 `__old` 剩余字段；随后宿主 `m` 拆除时 `m.part` 持有完整新值 `Part(2)`，每对象恰好析构一次；
  2. `core/02 §3.2` 完整性公理第 2 条与 `§3.3` 第 3 类：`v.clear()` 先置 `v.len = 0` 使元素脱离容器，再析构元素；故障后 `v` 为空容器，不重复析构；`next/03 §2.2` 第 1 条引用已对齐。
* **结论**：**已关闭**（见 W1 S09、S11）。

### C-02 🔴：`Fiber` 零借用豁免把视图类型的 `own` 实参算作非借用
* **最小反例**：
  - 原反例：`struct ReqView { path: str }`，`async fn serve(own r: ReqView) -> i64`，调用 `fiber.spawn_local(own serve(own r))`；
  - 残余反例：`async fn async_title(n: arena Node) -> str ! ArenaError { return n.get()?.name }`，调用 `val fut = async_title(n); fiber.spawn_local(own fut)`。
* **逐语句推演**：
  1. 原反例：`core/03 §1.1` 第 (1) 类已改为“`own` 形参的实参，且其类型不是视图”；`ReqView` 是视图类型，按 `Origin(r)` 计入借用实参，拒绝 `spawn_local`（`E0205`）✅；
  2. 残余路径：当 `async fn` 返回视图（`-> str`）且形参为 `n: arena Node`（16B `TrivialCopy`）时，`core/03 §1.1` 第 (2) 类“默认只读形参中按位复制进帧的 `TrivialCopy` 值”仍将 `n` 排除出借用实参，使 `fut: Fiber<str ! ArenaError>` 误获零借用豁免（R1 已检出为 **`B-W1/D-2` 🔴**）。
* **结论**：**部分关闭**（视图类型 `own` 实参已关闭；返回视图的 `TrivialCopy` `arena` 视图源形参残余路径见 `B-W1/D-2` 🔴）。

### C-03 🔴：视图经 `mut` 形参带出调用；泛型以视图实例化时两侧都不检查
* **最小反例**：
  - 原反例：`fn set(mut h: Holder, s: str) { h.s = s }`、`fn stash<T>(mut dst: Holder<T>, own x: T) { dst.val = own x }`；
  - 新引入反例：`fn leak<T: AsStr>(mut h: Holder, x: T) { h.s = x.as_str() }`（及 `own x: T` 变体）。
* **逐语句推演**：
  1. 原反例：`core/03 §3.3a` 双侧规则在调用 `set(mut h, t.as_str())` 与 `stash<str>(mut h, own t.as_str())` 后将 `{t}` 并入 `Origin(h)`，且被调方拒绝局部源与具体 `String` 形参 ✅；
  2. 修复引入的缝隙：`§3.3a` 第 1 条把“类型为泛型形参 `T` 的形参”无条件列为合法视图源，使 `leak<T: AsStr>` 定义处放行 `h.s = x.as_str()`；`own x: T` 在出口析构即悬垂，只读 `x: T` 以 `String` 实例化时调用方因 `¬IsView(String)` 不并入 `Origin(x)` 即悬垂（R1 已检出为 **`B-W1/D-1` 🔴**；另 `§3.3a` 第 2 条右端漏写 `self` 见 **`B-W1/D-3` 🟡**）。
* **结论**：**部分关闭 / 修复引入新问题**（见 `B-W1/D-1` 🔴、`B-W1/D-3` 🟡）。

### C-04 🔴：经 `gc` 路径到达的非 `gc` 位置可以被借用，借用期间别名覆写使其悬垂
* **最小反例**：
  - 单跳路径：`touch(g.items, h)` 与 `g.touch(h)`，内部执行 `h.items = Vec.new()`；
  - 多跳路径：`victim(g.mid.items, h)`（`g: gc Outer, mid: gc Mid, items: Vec<i64>`），内部执行 `h.mid = new gc Mid { ... }`。
* **逐语句推演**：
  1. 单跳路径：`next/03 §8.6` 在 `g` 上登记读访问，`h.items = Vec.new()` 写入前检查 `g` 的访问标志，触发 `RUNTIME_BORROW_VIOLATION` ✅；
  2. 多跳路径：`§8.6` 第 1 条规定只对路径上最后一个 `gc` 对象 `g.mid` 登记读访问，外层 `g` 不登记；而 `§2.2` 第 3 条的投影临时计数未覆盖“借用非 `gc` 字段时的中间投影 `gc` 宿主 `g.mid`”，导致 `h.mid = ...` 放行并使旧 `g.mid` 的 `rc` 从 1 归零析构（R1 已检出为 **`B-W2/D-1` 🔴**）。
* **结论**：**部分关闭**（单跳与方法接收者已关闭；多跳 `gc` 路径中间宿主未持临时 `rc++` 见 `B-W2/D-1` 🔴）。

### C-05 🔴：经 `gc` 路径到达的品牌宿主可以被别名整体替换，击穿品牌的静态存活证明
* **最小反例**：`g.doc.find(name)` 中 `h.doc = Document { ... }`；以及 `val r = g.doc.root; h.doc = Document { ... }; r.kind`。
* **逐语句推演**：
  1. 方法调用 `g.doc.find(name)`：按 `next/03 §8.6` 第 1、6 条在 `g` 上登记读访问，期间 `h.doc = ...` 触发 `RUNTIME_BORROW_VIOLATION`（若多跳 `g1.mid.doc` 需配合 `B-W2/D-1` 保活 `mid`）；
  2. 字段读取 `val r = g.doc.root`：按 `next/03 §8.6` 第 6 条与 `next/04 §4.5` 强制展宽为不带品牌的 `arena AstNode`，直接访问 `r.kind` 报 `E0329`，必须调 `r.get()?` 校验代际号。
* **结论**：**已关闭**（见 W3 S03、S04）。

### C-06 🔴：立即析构路径上，已进析构队列的对象弱表项仍有效，可经 `upgrade()` 复活
* **最小反例**：父节点归零析构先释放 `kids`（子节点 `rc -> 0` 入 `destroy_queue`），再析构 `listener`，其钩子对子节点弱引用调 `upgrade()`。
* **逐语句推演**：`next/03 §4.2` 在 `--hdr->rc == 0` 入队前即执行 `jn_gc_weak_table_invalidate(obj)`（`gen++`、`obj_ptr = NULL`）；`listener` 钩子调 `upgrade()` 得 `null`、`is_alive()` 得 `false`。
* **结论**：**已关闭**（见 W2 S27）。

### C-07 🔴：饱和对象在拆边时“真实 `rc--`”，可能退出饱和区后提前析构
* **最小反例**：白集合对象 `w` 持有指向饱和存活对象 `s`（`rc >= JN_GC_RC_SATURATED`）的强引用，后备追踪清扫拆边。
* **逐语句推演**：`next/03 §6.4` 第 4 步已补明“目标对象处于饱和区时除外：只清槽，不修改 `rc`”。
* **结论**：**已关闭**（见 W2 S29）。

### C-08 🔴：`heap dyn` / `heap fn` 的擦除描述符只有 `trace_fn`，没有 `detach_fn`，后备清扫无法拆边
* **最小反例**：不可达白对象 `outer: gc Outer` 持有 `edge: heap dyn Drawable`（具体类型 `Link { next: gc Node }` 指向存活 `root`）。
* **逐语句推演**：`next/01 §2.2` VTable 头第 5 槽与 `next/03 §7` 规则 7 的 `heap fn` 环境盒头均已增补 `detach_fn`；第 4 步拆边经 `detach_fn` 对 `root` 执行恰好一次 `rc--` 并清槽，第 5 步经 `drop_fn` 释放原生壳。
* **结论**：**已关闭**（见 W5 S16、S17）。

### C-09 🔴：平凡 `arena(mut)` 对象的 `mut self` 方法内销毁所属域后继续写 `self`
* **最小反例**：`p.get_mut()?.kill_and_write(own a)`，方法体内 `drop a; self.value = 1`。
* **逐语句推演**：`next/04 §4.2` 已规定 `get_mut()` 产出的可写借用（含 `mut self` 接收者、`mut` 实参、局部可写借用）在存活期一律持域读计数；`drop a` 见 `borrow == 1 > 0` 置 `pending` 延迟释放块，`self.value = 1` 安全写入，方法返回释放计数时才释放块。（注：单次字段写 `a.get_mut()?.succ = b` 的 `LValue` 文法问题另见 `B-W2/D-2` 🟠。）
* **结论**：**已关闭**（见 W2 S49）。

### C-10 🔴：arena 返回视图交接：被调方释放最后一个读者计数即触发待释放块的释放，调用方随后才接计数
* **最小反例**：`fn get_name(n: arena Node, own a: BumpArena) -> str ! ArenaError { val b = n.get()?; return b.name }`。
* **逐语句推演**：`next/04 §4.2` 交接规则第 2–3 条已改为被调方在局部析构之前对返回值 Origin 中全部候选 `arena` 形参域预取读计数（中途溢出回滚），随后析构局部 `a` 并释放被调方原计数，预取计数随返回值移交调用方，全程 `borrow >= 1` 无空窗。
* **结论**：**已关闭**（见 W2 S51、S52）。

### C-11 🔴：`String` 判为 `Sync`，但 `hash()` 对 `hash_cache` 的懒写没有同步，构成跨线程数据竞争
* **最小反例**：两个 `spawn_parallel` 子任务同时对只读借用的同一 `0b01` 态 `String` 首次调用 `hash()`。
* **逐语句推演**：`core/01 §3.2` 已规定 `0b01` 态母串头部的 `hash_cache` 以 relaxed 原子操作读写，幂等写入同一值有定义。
* **结论**：**已关闭**（见 W4 S01）。

### C-12 🔴：`shared` 弱引用 `upgrade()` 与最后一次强引用释放之间缺少线性化协议
* **最小反例**：线程 1 执行最后一次 `drop s`（`strong_rc: 1 -> 0`），线程 2 同时执行 `w.upgrade()`。
* **逐语句推演**：`next/02 §6.5` 已规定 `upgrade()` 为读非零 + CAS 条件递增循环，最后一次释放将 `strong_rc` 减至 0 为死亡线性化点，饱和时恒成功且不递增。
* **结论**：**已关闭**（见 W4 S02）。

### C-13 🔴：`heap dyn` 的 `own self` 虚调用与 `own` 向下转型，没有规定 pointee 析构与堆壳释放的分工
* **最小反例**：`d.finish()`（`d: heap dyn Finish`，`finish(own self)`）与 `if x is Button(own b)`（`x: heap dyn Drawable`）。
* **逐语句推演**：`next/01 §2.2–§2.3` 已规定 `own self` 走 VTable 消费 thunk（按位移入 `self` → 释放堆壳 → 调具体方法），`if x is Button(own b)` 中 `b: heap Button` 复用原堆壳、`else` 分支走 φ-Join。
* **结论**：**已关闭**（见 W5 S18、S20，W9 S40–S42）。

### C-14 🔴：域结束第 2 步：后析构的 `@tls` 钩子访问先析构的 `@tls`，此时第 4 步封闭尚未生效
* **最小反例**：`@tls static FIRST` 与 `SECOND` 依次初始化，域结束逆序先析构 `SECOND`，随后 `FIRST.drop` 访问 `SECOND.buf`。
* **逐语句推演**：`next/03 §12` 第 2.3 步规定析构每一项 `@tls static` 之前先将其标记为“已析构”，此后访问（含首次懒初始化）立即报致命级 `DOMAIN_SEALED_ACCESS`。
* **结论**：**已关闭**（见 W6 S17、S18）。

---

## 2. 🟠 级缺陷回归回放（C-15–C-45）

| 编号 | 原缺陷摘要 | 最小反例与在 `538e391` 上的推演核验 | 判定 |
| :-: | :--- | :--- | :-: |
| **C-15** | 经 `gc` 路径 `take()` 可空字段无裁定与前提 | `g.slot.take()`：`next/03 §8.6` 第 8 条与 `§9` 第 5 行已写明允许、归入写入受访问检查，并列出四条原子性前提（W2 S21） | **已关闭** |
| **C-16** | 无一般求值顺序；实参求值相对借用进入时机未定 | `v.push(v.len())` 合法，`f(p, replace(mut p))` 报 `E0106`：`core/02 §2.1` 已确立从左到右求值 + 求值即进入（只读预订 → 入口激活）（W1 S01–S08） | **已关闭** |
| **C-17** | 模式绑定分流不在 `core/02`；复制绑定是否锁宿主未定 | `if err is IoError.TimedOut(t) { raise err }`：`core/02 §4.1` 已写入四分流表（`UniqueMove` / `TrivialCopy` / `SharedValue` / `IsView`），复制与 retain 绑定不锁宿主、其派生视图 Origin 为绑定自身（W1 S16–S19） | **已关闭** |
| **C-18** | Origin 演算缺下标与切片；`v[0].as_str()` 作接收者未定 | `return v[0].as_str()`：`core/03 §2` 与 `core/01 §2` 已规定 `Origin(x[i]) = Origin(x[i..j]) = Origin(x)`，作接收者/前缀/视图源时是位置（W1 S24–S25） | **已关闭** |
| **C-19** | 对非拥有绑定 `return` / 消费的语义未写 | `fn id(s: String) -> String { return s }`：`core/02 §3.1` 第 4 条已写入非拥有绑定四分流，显式写 `own` 一律报 `E0211`（W1 S20） | **已关闭** |
| **C-20** | 无约束泛型 `drop x` 以 `TrivialCopy` 实例化与 `E0221` 冲突 | `fn discard<T>(own x: T) { drop x }` 以 `i64` 实例化：`core/02 §3.4` 第 6 条与 `next/01 §4.1 K1` 已规定经 `drop_fn` 空操作，实例化处不报 `E0221`（W5 S02） | **已关闭** |
| **C-21** | `new heap` / `new gc` 构造中途故障回滚无规则 | `new gc Pair { a: f1(), b: f2_fault() }`：`core/02 §3.2` 构造事务规定全部初始化式先求值到局部临时，全部成功后再分配壳与移入（W1 S12、W9 S23–S26） | **已关闭** |
| **C-22** | 追踪 / 拆边义务以封闭清单书写，漏 `CompletionFuture` / `LocalChannel` | 分离的 `CompletionFuture<gc Node, E>` 与 `LocalChannel<gc Node>`：`next/03 §7` 已改为按 `MayContainStrongGc` 类型的普遍义务，规则 5 补齐完成槽与通道（W4 S28） | **已关闭** |
| **C-23** | 域结束第 5 步成环垃圾钩子访问 `@tls` 即致命 | 线程结束前已不可达的 `gc` 环：`next/03 §12` 第 2.2 步在句柄表销毁后、`@tls` 析构前执行一次封闭前后备追踪，钩子正常访问 `@tls`（W6 S16） | **已关闭** |
| **C-24** | 域结束时 arena 表释放时机未定，第 5 步 `BumpArena_drop` 访问悬垂 | `gc` 环持 `BumpArena`：`next/03 §12` 第 7 步才释放 arena 表（有保留对象可达时随句柄表保留至进程结束），第 2.2 / 5 步访问始终有效（W3 S05、W6 S23） | **已关闭** |
| **C-25** | `FiberLocal` 销毁次序在 `next/02` 与 `next/03 §12` 不一致 | `next/03 §12` 第 1 步与 `next/02 §7.2` 已统一：`FiberLocal` 在第 1 步随所属纤程终止按初始化逆序析构并逐项封闭（W6 S14） | **已关闭** |
| **C-26** | 最终清扫：被保留句柄表项闭包未种入标记，拆边不知是否计数 | `next/03 §12` 第 3、5 步已规定保留被跳过句柄表的复合根，第 5 步先从保留根标记出存活闭包，拆 `W -> 保留闭包` 的边执行真实 `rc--`（W6 S22） | **已关闭** |
| **C-27** | 句柄表单遍扫描使无环 guard 链顺序依赖泄漏；RISK-1 成因描述有误 | `next/05 §5.3` `ContainsGuard` 结构禁令（`E0335`）禁止句柄载荷、`gc`、`@tls`、`shared` 含 guard，第 2.1 步表项计数必为 0，RISK-1 附注已更新关闭（W7 S01–S18） | **已关闭** |
| **C-28** | guard 能否进入 `@tls static`：`core/00` ❌ 与 `next/05` 冲突 | `core/00 §4.1` 与 `next/05 §5.3` 已统一为 ❌ `E0335`（W7 S03） | **已关闭** |
| **C-29** | 品牌宿主“写一次”与“禁部分解构”无诊断码 | `next/04 §0.1` 第 22、24 条与 `next/08 §2` 已登记 `E0333` 与 `E0334`（W2 S54） | **已关闭** |
| **C-30** | `@tls × arena T` ❌ 理由不适用；`@tls × BumpArena` 无条文 | `core/00 §4.1` 与 `next/04 §6.1` 已放行 `@tls static` 持 `BumpArena` 与 `arena T`（无品牌须 `@safe`）（W3 S13） | **已关闭** |
| **C-31** | `ArenaStorable` 等式与结构归纳对 `gc(weak)` / `raw U` 结论相反 | `next/04 §6.2` 已以结构归纳为准，基例加入 `gc(weak) U`、排除 `raw U`，第 39 条改为单向蕴含（W3 S06） | **已关闭** |
| **C-32** | `next/00` 组合矩阵 `arena × String` ✅ 与 `E0327` 冲突 | `next/00 §1.7.1` `arena` 行已改为“`Vec` ✅ 冻结只读；`String` ❌ `E0327`”（W3 §2） | **已关闭** |
| **C-33** | `next/00` 组合矩阵 `arena × 值类型` 漏写 `ArenaStorable` 前提 | `next/00 §1.7.1` `arena` 行已补“须 `ArenaStorable`，否则 `E0327`”（W3 §2） | **已关闭** |
| **C-34** | WorkStealing worker 上 `rcheck` 无侧表载体 | `next/05 §7` 已规定每个 worker 一张运行期借用侧表，且 WorkStealing 与跨线程只读共享对象固定用载体 (a)（W4 S04、S05） | **已关闭** |
| **C-35** | WorkStealing 中 `FiberScope.spawn_local` 无语义、无错误通道 | `next/02 §2.3 / §4` 已将 `FiberScope.spawn_local` 记入 `AccessDomainLocal`，在 `spawn_parallel` 投递入口报 `E0704`（W4 S06） | **已关闭** |
| **C-36** | `next/00` 捕获表 `fn[own p]` 与 `next/02` `spawn_parallel` 正例冲突 | `next/00 §6.1` 已补直接作为 `FiberScope.spawn_local` / `spawn_parallel` 实参的闭包字面量可 `own` 捕获的受控例外（W4 S08） | **已关闭** |
| **C-37** | `next/01` 白盒 `push(own elem)` 示意写 `retain_fn` + 浅拷贝 | `next/01 §4.2` 已改为 `own` 移入只按位拷贝、不调用 `retain_fn`（W5 S04） | **已关闭** |
| **C-38** | `next/01`、`next/00` “用具名 trait 对象字段包一层”在 arena / `shared` 不合法 | `next/01 §2.1` 与 `next/00 §1.7.1` 已删除该建议，改为用 `enum` / 具体类型 / 对持有 `gc dyn` 的 `gc` 包装取 `weak()`（W3 S26） | **已关闭** |
| **C-39** | `core/00` 持有矩阵缺句柄载荷、`shared` 载荷两行与五列 | `core/00 §4.1` 已补齐两行与补充列五列共 126 格（W3 §1） | **已关闭** |
| **C-40** | 组合矩阵 `raw × fn`、`raw × T?` 为 `🔬`，与门禁 2 冲突 | `next/00 §1.7.1` 已改为“【阶段 4】next/06”指针，计划 §7 门禁 2 已豁免阶段 4 指针（W3 §2） | **已关闭** |
| **C-41** | 组合矩阵 `raw × Vec/String` ❌ 在结构规则第 1 条无依据 | `next/00 §1.7.1` 已在结构规则补明“`raw` 内层限 C 布局值类型，由 next/06 定义”，容器格改为“【阶段 4】next/06”（W3 §2） | **已关闭** |
| **C-42** | 组合矩阵 `borrow × T?` ❌ 与 `handle × T?` ⚠️ 矛盾 | `next/00 §1.7.1` `borrow × T?` 已改为 `⚠️ W0301`（W3 S21） | **已关闭** |
| **C-43** | `core/04 §7.3` 归级顺序使 `REFCOUNT_SATURATED` 在有隔离单元时落入可恢复 | `core/04 §7.3` 第 2、3 步已调换，“轻微”先于“可恢复”判定（W1 S36、W9 S37） | **已关闭** |
| **C-44** | 正常域结束中的可恢复故障归级无条文 | `core/04 §7.3`、`next/02 §11.3` 第 6 步、`next/03 §12` 已规定转为同一域的故障拆除并报监督者（W6 S20） | **已关闭** |
| **C-45** | 拆除中再故障：`FAULT_DURING_TEARDOWN` 与销毁期专用故障名无优先级 | `core/04 §7.6`、`next/02 §11.3` 第 4 步、`next/08 §4` 已规定致命保原名、可恢复升格 `FAULT_DURING_TEARDOWN`、轻微维持轻微（W6 S03） | **已关闭** |

---

## 3. 🟡 级缺陷回归回放（C-46–C-57）

| 编号 | 原缺陷摘要 | 在 `538e391` 上的核验结果 | 判定 |
| :-: | :--- | :--- | :-: |
| **C-46** | `next/04 §4.2` `name_of` 示例对不带品牌形参直接访问 | `next/04_arena.md:364` 已改为 `return n.get()?.name` | **已关闭** |
| **C-47** | `next/04 §5` `Document` 示例用 `String.from` 且漏 `own` | `next/04_arena.md:468–507` 已改为 `String.from_str` 且 `arena` / `index` 字段补齐 `own` | **已关闭** |
| **C-48** | `next/01` 陈旧条文 4 处 | `next/01` 中 `§6.4 -> §6.2`、“追踪/拆边协议”、arena 容器关闭、附录 B 第 3 条关闭均已修复 | **已关闭** |
| **C-49** | 持有矩阵 `static` / `@tls × 视图` 理由与 `literal` 指引 | `core/00 §4.1` 已维持 `❌ E0203` 并注明“静态文本用 `literal`” | **已关闭** |
| **C-50** | 持有矩阵“错误载荷 × `borrow`”未写码 | `core/00 §4.1` 第 111 行已写明 `❌（E0217）` | **已关闭** |
| **C-51** | 组合矩阵其余 ❌ 格未写码 | `next/00 §1.7.1` 全部 ❌ 格均已写入 `E0203` / `E0304` / `E0323` / `E0327` / `E0704` | **已关闭** |
| **C-52** | `W0301` 触发面在 `next/00` 与 `next/08` 不一致 | 两处均已对齐为 `heap T?` / `gc T?` / `gc(weak) T?` / `handle T?` / `arena T?` / `borrow T?` | **已关闭** |
| **C-53** | `core/04 §7.5` 复制了 `next/08` 的故障级别 | `core/04 §7.5` 已删除级别列，只保留故障名、触发与定义处 | **已关闭** |
| **C-54** | `core/04 §7.6` 排在 `§7.5` 之前 | `core/04` 已恢复为 `§7.5` 在前、`§7.6` 在后 | **已关闭** |
| **C-55** | `next/03` 附录 B 第 15 条与附录 D 状态矛盾 | `next/03` 附录 B 第 15 条已更新为“已裁定（GC-15 钩子禁令 + 域结束封闭入口，见 §11、§12 与附录 D）” | **已关闭** |
| **C-56** | `SlotBuf.put` 失败时吞掉已移入的元素 | `surface/03 §3` 已改为 `put(mut self, own x: T) -> SlotPut<T>`（`Placed(i64)` / `Full(T)`） | **已关闭** |
| **C-57** | 原生 `heap` 链的合成析构递归深度无约束 | `core/02 §3.2` 已将长 `heap` 链析构 `STACK_OVERFLOW` 登记为已接受边界并给出 `Vec` / `SlotBuf` / arena 替代方案 | **已关闭** |
