# B 线独立复验 · W2：单域生命周期（全存储域）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**64 个场景**（计划下限 60）
> **缺陷统计**：**1 🔴 / 1 🟠 / 0 🟡**（`B-W2/D-1` 🔴、`B-W2/D-2` 🟠）
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

| 编号 | 级别 | 位置 | 摘要 |
| :-: | :-: | :--- | :--- |
| **B-W2/D-1** | 🔴 | `next/03 §8.6` 第 1、3 条、`next/03 §2.2` 第 3 条、`next/03 §4.1` | 多跳 `gc` 路径借用非 `gc` 位置（如 `victim(g.mid.items, h)`，其中 `g: gc Outer`、`mid: gc Mid`、`items: Vec<i64>`）时，`§8.6` 第 1 条规定“访问独占只登记在路径上的最后一个 `gc` 对象（`g.mid`）”而外层 `g` 不登记访问；但 `§2.2` 第 3 条与 `§4.1` 的投影临时计数 `rc++` 只针对“被借用的值是 `gc T`”书写，未规定借用非 `gc` 字段时路径上承载访问登记的投影 `gc` 宿主（`g.mid`）也必须同时持临时强计数 `rc++`。导致被调方执行 `h.mid = new gc Mid { ... }` 时因外层 `g` 无访问登记而放行，旧 `g.mid` 的 `rc` 从 1 归零当场析构并释放 `items`，造成 `v[0]` UAF 以及返回注销时访问已 `DEAD` 对象 |
| **B-W2/D-2** | 🟠 | `next/04 §4.1–§4.2`、`next/00` 附录 A `LValue`（第 581 行）、`core/02 §4.1–§4.2` | 不带品牌的 `arena(mut) T` 字段写入存在跨卷语法与语义断层：① 直接写 `a.succ = b` 报 `E0329`；② 写 `next/04 §4.2` 正例 `a.get_mut()?.succ = b` 被 `next/00` 的 `LValue = ("self" \| Ident), { "." Ident \| "[" Expr "]" }` 文法拒绝（`spec_audit` D3 实测报解析错误）；③ 拆行写 `var m = a.get_mut()?; m.succ = b` 与 `next/04 §4.2` 表“平凡对象不允许取借用（`E0325`）”及 `core/02 §4.2`“借用绑定禁 `mut`”冲突 |

---

## 1. `heap` / `String` / `Vec` / `SlotBuf`（S01–S14）

### S01　`new heap` 创建、借用、`mut` 方法与消费式解壳
```jenny fragment
var p = new heap Packet { id: 1, ttl: 64 }
val id: i64 = p.get_id()
p.set_ttl(32)
drop p
```
* **逐语句状态**：`new heap` 后 `σ(p) = Alive`；`p.get_id()` 期间 `Borrowed`；`p.set_ttl(32)` 期间 `MutBorrowed`；`drop p` 执行合成析构并释放堆壳，`σ(p) = Moved`、栈槽置 NULL，作用域出口跳过。
* **适用条文**：`surface/03 §1.1–§1.3`、`core/02 §2.5 / §3.4`。
* **结论**：✅。

### S02　`new heap own val_pkt` 与重复装盒 `new heap own box_pkt`
```jenny fragment
val raw = Packet { id: 1, ttl: 64 }
val p: heap Packet = new heap own raw
val bad: heap Packet = new heap own p
```
* **逐语句状态**：`new heap own raw` 按值移入堆壳，`σ(raw) = Moved` ✅；`new heap own p` 因 `p` 已是 `heap Packet`，报 `E0306` ❌。
* **适用条文**：`core/02 §2.2.1` 第 2、4 条。
* **结论**：✅。

### S03　`String` 三态：`literal` 退化、SSO 内联与 `0b01` RC 堆母串复制/释放
```jenny fragment
val lit: literal = "hello"
val s1: String = lit
val s2: String = String.from_str("a_very_long_heap_allocated_string")
val s3: String = s2
drop s2
```
* **逐语句状态**：`lit -> s1` 为 `0b00` 态零指令退化，释放为空操作；`s2` 为 `0b01` 态 `rc = 1`；`val s3 = s2` 原子 `rc++` 为 `2`；`drop s2` 使 `rc = 1`、`σ(s2) = Moved`；出口 `s3` 释放 `rc -> 0` 归还母串。
* **适用条文**：`core/01 §3.1–§3.2`、`core/02 §3.4`。
* **结论**：✅。

### S04　`String` RC 饱和后 `retain` 与 `drop`
```jenny fragment
// 设 s 的 0b01 态母串 rc 已达饱和阈值
val s_copy: String = s
drop s
```
* **逐语句状态**：进入饱和区时记录一次轻微级 `REFCOUNT_SATURATED`；此后 `retain` 与 `drop` 均不改变 `rc`，母串永不释放、不回绕，无 UAF。
* **适用条文**：`core/01 §3.2`、`core/04 §7.3`。
* **结论**：✅。

### S05　`String` SSO 态有活跃视图时禁止 `own` 移动或重赋值
```jenny fragment
var s: String = String.from_str("short")
val v: str = s.as_str()
val s2: String = own s
print(v)
```
* **逐语句状态**：`v` 令 `s` 进入 `FrozenByView(v)`；`own s` 命中冻结报 `E0202`，防止 SSO 内联字节随栈槽搬移而使 `v` 悬垂。
* **适用条文**：`core/03 §3.2`。
* **结论**：✅。

### S06　`Vec<heap Node>` 的 `push`、`pop` 与下标借用锁定
```jenny fragment
var v: Vec<heap Node> = Vec.new()
v.push(own new heap Node { id: 1 })
val r: heap Node = v[0]
v.push(own new heap Node { id: 2 })
print(r.id)
```
* **逐语句状态**：`v[0]` 对 `UniqueMove` 元素产生借用绑定 `σ(r) = Borrowed(v)`，锁定容器 `v`；随后 `v.push(...)` 要求 `σ(v) == Alive`，在 `r` 的词法 `Live` 内报 `E0202`。
* **适用条文**：`surface/03 §2`、`core/02 §4.1`、`core/03 §3.2`。
* **结论**：✅。

### S07　`for x in v` 迭代冻结 vs `for own x in own v` 提前 `break`
```jenny fragment
for own x in own v {
    if x.id == 0 { break }
    sink(own x)
}
```
* **逐语句状态**：进入循环时 `σ(v) = Moved`；当轮 `x.id == 0` 触发 `break` 时，先按内层作用域析构当前未消费的 `x`，再析构容器残骸中剩余未取出的活槽元素，每个元素恰好析构一次。
* **适用条文**：`core/02 §4.4–§4.5`。
* **结论**：✅。

### S08　`SlotBuf<T>.put` 成功返回 `SlotPut.Placed(idx)` 与 `take(idx)`
```jenny fragment
var buf: SlotBuf<heap Node> = SlotBuf.new(2)
match buf.put(own new heap Node { id: 10 }) {
    SlotPut.Placed(idx) -> {
        val taken: heap? Node = buf.take(idx)
        val again: heap? Node = buf.take(idx)
    }
    SlotPut.Full(own leftover) -> {
        drop leftover
    }
}
```
* **逐语句状态**：容量充足时占用空槽返回 `SlotPut.Placed(idx)`；首次 `take(idx)` 清占用位并移出元素，二次 `take(idx)` 见占用位为 0 返回 `null`。
* **适用条文**：`surface/03 §3`。
* **结论**：✅。

### S09　`SlotBuf<T>.put` 满槽返回 `SlotPut.Full(x)` 原样交回元素
```jenny fragment
var buf: SlotBuf<heap Node> = SlotBuf.new(1)
val r1 = buf.put(own new heap Node { id: 1 })
val r2 = buf.put(own new heap Node { id: 2 })
if r2 is SlotPut.Full(own rejected) {
    sink(own rejected)
}
```
* **逐语句状态**：第二次 `put` 时满槽，不丢弃已移入的 `Node(2)`，而是装入 `SlotPut.Full` 返回给调用方，调用方经 `SlotPut.Full(own rejected)` 接管所有权，无静默吞元素。
* **适用条文**：`surface/03 §3`、`surface/02 §7`。
* **结论**：✅（C-56 已闭合）。

### S10　`SlotBuf<T>` 消费遍历与非空销毁
```jenny fragment
var buf: SlotBuf<heap Node> = SlotBuf.new(4)
val _ = buf.put(own new heap Node { id: 1 })
drop buf
```
* **逐语句状态**：`drop buf` 遍历占用位为 1 的活槽逐一析构 `heap Node`，忽略空槽，最后释放位图与槽位缓冲。
* **适用条文**：`surface/03 §3`、`core/02 §3.4`。
* **结论**：✅。

### S11　`drop` 作用于平凡值或视图报 `E0221`
```jenny fragment
val n: i64 = 42
drop n
```
* **逐语句状态**：静态类型 `i64` 为具体 `TrivialCopy` 类型，`drop n` 报 `E0221_DROP_NOTHING_TO_RELEASE`。
* **适用条文**：`core/02 §3.4` 第 6 条。
* **结论**：✅。

### S12　直接调用 `x.drop()` 报 `E0220`
```jenny fragment
var p = new heap Node { id: 1 }
p.drop()
```
* **逐语句状态**：用户析构钩子禁止直接方法调用，报 `E0220_DIRECT_DROP_HOOK_CALL`，提示改写 `drop p`。
* **适用条文**：`core/02 §3.4` 第 4 条。
* **结论**：✅。

### S13　函数风格 `drop(p)` 报 `E0111`
```jenny fragment
var p = new heap Node { id: 1 }
drop(p)
```
* **逐语句状态**：名字解析未命中自定义 `drop` 函数时，报 `E0111_FORBIDDEN_FN_STYLE_DROP`。
* **适用条文**：`core/02 §3.4` 第 2 条、`next/00 §1.3`。
* **结论**：✅。

### S14　`drop x` 后对 `var x` 重新初始化
```jenny fragment
var v: Vec<i64> = Vec.with_capacity(64)
drop v
v = Vec.with_capacity(8)
```
* **逐语句状态**：`drop v` 后 `σ(v) = Moved`；`v = ...` 覆写三步第 ② 步见 `Moved` 跳过旧值析构，直接写入新 `Vec` 并恢复 `Alive`。
* **适用条文**：`core/02 §3.1` 第 7 条、`core/02 §3.4` 第 1 条。
* **结论**：✅。

---

## 2. `gc` / `gc(weak)` 与 `§8.6` 访问独占（S15–S32）

### S15　`new gc`、复制 `rc++`、`drop` 与无环立即析构
```jenny fragment
val a = new gc Node { id: 1, next: null }
val b: gc Node = a
drop a
drop b
```
* **逐语句状态**：`new gc` 后 `rc = 1`；`val b = a` 后 `rc = 2`；`drop a` 后 `rc = 1`、`a` 死槽置 NULL；`drop b` 后 `rc -> 0`，立即失效弱项、入 `destroy_queue`、置 `DEAD`、合成析构、入 `pending_free`。
* **适用条文**：`next/03 §2.2 / §4.1–§4.3`。
* **结论**：✅。

### S16　直接具名不变局部 `g` 借用 `gc` 值零计数 vs 投影位置 `g.child` 借用临时计数
```jenny fragment
fn inspect_node(n: gc Node, h: gc Node) -> i64 {
    h.next = null
    return n.id
}
val g = new gc Node { id: 1, next: new gc Node { id: 2, next: null } }
val h = g
val r1: i64 = inspect_node(g, h)
val r2: i64 = inspect_node(g.next ?? g, h)
```
* **逐语句状态**：
  1. `inspect_node(g, h)`：`g` 是直接具名不变 owning 局部，调用期零 `rc` 增减，由 `g` 的影子槽保活；
  2. `g.next` 是投影位置，借用开始 `retain`（`rc: 1 -> 2`）、结束 `release`；即使 `inspect_node` 内执行 `h.next = null` 使原引用 `rc--`（`2 -> 1`），子节点在调用期内仍存活，返回后释放临时计数才归零析构。
* **适用条文**：`next/03 §2.2` 第 3 条、`next/03 §4.1`。
* **结论**：✅。

### S17　`§8.6` 访问独占：借用 `g.items` 传参期间经别名 `h` 覆写 `h.items`
```jenny fragment
struct Bag { items: Vec<i64> }
fn touch(v: Vec<i64>, h: gc Bag) -> i64 {
    h.items = Vec.new()
    return v[0]
}
val g = new gc Bag { items: Vec.new() }
val h = g
val x: i64 = touch(g.items, h)
```
* **逐语句状态**：
  1. 调用点 `touch(g.items, h)`：实参 `g.items` 是经 `gc` 路径到达的位置借用，调用点在 `g` 上登记读访问（`JN_GC_FLAG_ACCESSED` 置位，侧表读计数 `= 1`）；
  2. 进入 `touch` 后执行 `h.items = Vec.new()`：经 `gc` 引用 `h` 写字段前检查 `h`（即 `g`）的访问标志，发现已有读访问（`1 > 0`），**在破坏旧 `items` 之前**立即报可恢复级故障 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1–2 条。
* **结论**：✅（C-04 已闭合）。

### S18　`§8.6` 访问独占：方法接收者 `g.touch()` 内部借用 `self.items` 期间经别名修改
```jenny fragment
impl Bag {
    fn touch(self, h: gc Bag) -> i64 {
        return read_first(self.items, h)
    }
}
```
* **逐语句状态**：
  1. 调用 `g.touch(h)`：接收者 `g` 经 `gc` 路径借用 pointee 整体，调用点在 `g` 上登记读访问（计数 `= 1`）；
  2. `touch` 内部无需知道 `self` 是否在 `gc` 堆上；当 `read_first` 内经别名 `h` 试图写 `h.items = ...` 或调 `h.mut_method()` 时，在 `h` 的解引用入口撞上 `g` 的读访问登记，触发 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1–2 条。
* **结论**：✅（附录 C.1 场景已闭合）。

### S19　`§8.6` 访问独占：`mut self` 方法内通过 `self` 写字段不与自身冲突，经别名 `h` 读/写则冲突
```jenny fragment
impl Bag {
    fn reset_and_add(mut self, x: i64) -> void {
        self.items = Vec.new()
        self.items.push(x)
    }
}
```
* **逐语句状态**：
  1. 调用 `g.reset_and_add(1)`：在 `g` 上登记写访问（独占）；
  2. 方法体内 `self.items = ...` 经自身 `mut self` 借用写入，不经过 `gc` 引用解引用入口，不触发冲突；
  3. 若方法体内回调经外部 `gc` 别名 `h` 发起只读借用或字段写入，则在 `h` 处检测到 `g` 处于写访问独占，报 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 1–3 条。
* **结论**：✅。

### S20　对抗反例（🔴 `B-W2/D-1`）：多跳 `gc` 路径借用 `g.mid.items`，外层 `h.mid` 被覆写致内层 `Mid` 归零析构
```jenny fragment
struct Mid { items: Vec<i64> }
struct Outer { mid: gc Mid }

fn victim(v: Vec<i64>, h: gc Outer) -> i64 {
    h.mid = new gc Mid { items: Vec.new() }
    return v[0]
}

fn run() -> i64 {
    var init_vec: Vec<i64> = Vec.new()
    init_vec.push(42)
    val g = new gc Outer { mid: new gc Mid { items: own init_vec } }
    val h: gc Outer = g
    return victim(g.mid.items, h)
}
```
* **逐语句状态**：
  1. 初始：`g` 与 `h` 同指 `Outer_1`（`rc = 2`）；`Outer_1.mid` 指向唯一持有的 `Mid_1`（`rc = 1`）；
  2. 调用 `victim(g.mid.items, h)`：被借用的位置是 `g.mid.items`（类型为 `Vec<i64>`，非 `gc` 引用）。
     - 按 `next/03 §8.6` 第 1 条第 3 项原文：“借用路径上经过多个 `gc` 对象时，登记的是**最后一个**，即直接包含被借位置的那个对象”——因此只对 **`Mid_1`（`g.mid`）登记读访问**，而**不对 `Outer_1`（`g`）登记访问**；
     - 按 `next/03 §2.2` 第 3 条与 `§4.1`：投影借用临时计数 `rc++` 仅针对被借用的值是 `gc T` 书写（此处的实参 `v` 是 `Vec<i64>` 而非 `gc Mid`），`§8.6` 未规定对承载访问登记的中间投影 `gc` 对象 `Mid_1` 额外执行 `rc++`；
  3. 进入 `victim` 执行 `h.mid = new gc Mid { items: Vec.new() }`：
     - 写入目标是 `h`（`Outer_1`）的字段 `mid`；检查 `Outer_1` 的访问标志，因第 2 步未在 `Outer_1` 上登记访问，**检查放行**！
     - 覆写三步将新 `Mid_2` 写入 `Outer_1.mid`，并对旧值 `Mid_1` 执行 `jn_gc_release(Mid_1)`；
     - `Mid_1.rc` 从 `1` 减至 `0`！`Mid_1` 立即进入析构队列并执行 `jn_gc_synth_destroy(Mid_1)`，**当场释放 `Mid_1.items` 的原生堆缓冲区**，并将 `Mid_1` 置 `DEAD` 送入 `pending_free`；
  4. 下一行 `return v[0]`：读取已释放的 `Mid_1.items` 缓冲区（**UAF**）；且 `victim` 返回时注销 `Mid_1` 的访问登记还会操作已 `DEAD` 的尸体。
* **违反公理**：`core/02 §2.1`（只读借用实参在调用期保持有效）、`next/03 §8.6`（借用期间被借位置不被销毁）。
* **适用条文**：`next/03 §8.6` 第 1、3 条、`next/03 §2.2` 第 3 条。
* **结论**：**🔴 `B-W2/D-1`**。修复只须在 `next/03 §8.6` 第 1、3 条写明：在目标 `gc` 对象上登记访问时，若该 `gc` 对象本身不是直接具名不变 owning 局部（如经前序 `gc` 字段 `g.mid`、容器元素、`@tls` 或 `var` 绑定到达），登记访问期间**必须同时对该目标 `gc` 对象持临时强引用计数（开始 `rc++`、结束 `rc--`）**。

### S21　`g.slot.take()`（`slot: heap? Buf`）：四条安全前提与访问检查
```jenny fragment
struct HolderGc { slot: heap? Buf }
val g = new gc HolderGc { slot: new heap Buf { len: 8 } }
val extracted: heap? Buf = g.slot.take()
```
* **逐语句状态**：
  1. `g.slot.take()` 属于写入操作，先检查 `g` 无活跃访问登记；
  2. 读出旧指针成为唯一临时根、立即将 `g.slot` 置 `null`（其间无分配安全点、无用户钩子）；
  3. 若在 `g` 被借用期间（如 `g.inspect()` 内）经别名调 `h.slot.take()`，则在步骤 1 命中访问冲突报 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/03 §8.6` 第 2、8 条、`next/03 §9` 第 5 行。
* **结论**：✅（C-15 已闭合）。

### S22　白盒原语免登记 vs 自定义 `@operator("==")` 触发登记
```jenny fragment
val n: i64 = g.items.len()
```
* **逐语句状态**：`Vec<i64>.len()` 在具体类型 `i64` 下不运行任何用户代码，静态消除访问登记；若 `Vec<CustomEq>` 调用含用户 `@operator("==")` 的方法，则不属白盒，照常登记访问。
* **适用条文**：`next/03 §8.6` 第 4 条。
* **结论**：✅。

### S23　`for child in g.children` 槽位索引脱糖与循环体内修改容器
```jenny fragment
for child in g.children {
    g.children.push(own new gc DomNode { id: 9 })
}
```
* **逐语句状态**：脱糖为每轮重读 `g.children.len()` 并以白盒 `__get_unchecked(__idx)` 提取 `child`（`rc++` 绑定影子槽），不在循环整期持有 `g` 的借用登记；循环体内 `g.children.push(...)` 在单步白盒操作内完成，不悬垂。
* **适用条文**：`next/03 §8.4 / §8.6` 第 4 条。
* **结论**：✅。

### S24　从 `gc` 对象取视图报 `E0215`
```jenny fragment
val s: str = g.title.as_str()
val sl: []i64 = g.items.as_slice()
```
* **逐语句状态**：无论直接从 `g` 还是经 `gc` 路径到达的 `String` / `Vec` 字段创建视图，均在编译期报 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`。
* **适用条文**：`next/03 §8.1 / §8.6` 第 9 条。
* **结论**：✅。

### S25　单独 `own g.field` 报 `E0208`
```jenny fragment
val v: Vec<i64> = own g.items
```
* **逐语句状态**：`own` 路径经过共享宿主 `gc`，编译期报 `E0208_MOVE_OUT_OF_SHARED_GC`。
* **适用条文**：`next/03 §9` 第 5 行、`core/02 §3.3`。
* **结论**：✅。

### S26　含强 `gc` 的类型定义用户 `drop` 钩子报 `E0213`（含 `gc(weak)` 不禁）
```jenny fragment
struct BadGcDrop { child: gc Node }
impl BadGcDrop { pub fn drop(own self) -> void { } }

struct OkWeakDrop { parent: gc(weak)? Node }
impl OkWeakDrop { pub fn drop(own self) -> void { } }
```
* **逐语句状态**：`MayContainStrongGc(BadGcDrop) == true`，报 `E0213` ❌；`OkWeakDrop` 只含弱引用，`MayContainStrongGc == false`，允许定义钩子 ✅。
* **适用条文**：`next/03 §11` 第 1–2 条。
* **结论**：✅。

### S27　立即析构路径上 `rc` 归零入队即失效弱项，阻断兄弟字段钩子复活
```jenny fragment
struct Node {
    listener: Listener
    kids: Vec<gc Node>
}
// Listener 不含强 gc，有 drop 钩子，持有指向 kids[0] 的 gc(weak) Node
```
* **逐语句状态**：
  1. 父节点 `rc -> 0`，弹出析构时先析构 `kids`（逆序），子节点 `kids[0]` 的 `rc -> 0`；
  2. 在 `jn_gc_release` 中，`--hdr->rc == 0` **压入 `destroy_queue` 之前**立即执行 `jn_gc_weak_table_invalidate(kids[0])`（`entry.gen++`、`obj_ptr = NULL`）；
  3. 随后析构父节点的 `listener` 字段，其 `drop` 钩子对 `kids[0]` 的弱引用调用 `upgrade()` 与 `is_alive()`，因 `gen` 已失配，得到 `null` / `false`，无法复活待析构子节点。
* **适用条文**：`next/03 §4.2 / §5.2`。
* **结论**：✅（C-06 已闭合）。

### S28　后备追踪清扫：冻结白集合 `W`、先失效弱项、再拆边、再原生 teardown
```jenny fragment
var a = new gc CycleNode { peer: null, file: new heap FileWrap { } }
var b = new gc CycleNode { peer: a, file: new heap FileWrap { } }
a.peer = b
val w: gc(weak) CycleNode = b.weak()
drop a
drop b
```
* **逐语句状态**：`a`、`b` 局部释放后各自 `rc = 1`；后备追踪标记阶段不可达，`W = {a, b}`；第 3 步先使 `w` 失效；第 4 步拆边清槽；第 5 步运行 `FileWrap.drop`（此时 `w.upgrade()` 得 `null`，看不到 `W` 中对象）；第 6 步置 `DEAD` 入 `pending_free`。
* **适用条文**：`next/03 §6.4 / §11` 第 5 条。
* **结论**：✅。

### S29　后备追踪拆边：白对象指向已标记存活对象 vs 指向饱和存活对象
```jenny fragment
// W 中对象 white 持有强引用指向存活对象 live_normal (rc=2) 与 live_sat (rc>=SATURATED)
```
* **逐语句状态**：
  1. 拆 `white -> live_normal`：目标已标记存活且未饱和，执行真实 `rc--` 恰好一次（`2 -> 1`），槽位置 NULL；
  2. 拆 `white -> live_sat`：目标处于饱和区，**只将槽位置 NULL，不执行 `rc--`**，防止饱和对象退出饱和区后提前归零析构。
* **适用条文**：`next/03 §6.4` 第 4 步、`next/03 §2.2` 第 5 条。
* **结论**：✅（C-07 已闭合）。

### S30　不可达的饱和 `gc` 对象由后备追踪回收
```jenny fragment
// obj 的 rc 已进入饱和区，随后所有指向 obj 的根与强引用全部消失
```
* **逐语句状态**：普通 `release` 因饱和不再递减 `rc`；下次后备追踪不看 `rc`、只看根可达性，`obj` 未被标记且未 `DEAD`，进入白集合 `W` 被正常拆边、析构并归还。
* **适用条文**：`next/03 §2.2` 第 5 条、`next/03 §6.4`。
* **结论**：✅。

### S31　`new gc` 构造事务中途跨分配安全点与中途故障
```jenny fragment
val g = new gc PairNode { first: make_gc_a(), second: make_gc_b_may_gc_or_fault() }
```
* **逐语句状态**：
  1. 先求值 `first` 得到临时 `gc` 引用 `__t1`（`rc = 1`，登记在当前帧临时影子槽，跨越 `make_gc_b` 内部的 GC 安全点不会漏标）；
  2. 若 `make_gc_b` 故障，尚未分配 `PairNode` 壳，栈展开释放 `__t1`（`rc--`）；若成功，再分配 `PairNode` 壳并按位移入（分配与移入间无安全点）。
* **适用条文**：`core/02 §3.2` 完整性公理第 3 条、`next/03 §3.1` 第 6 条、`next/03 §4.1`。
* **结论**：✅（C-21 已闭合）。

### S32　`in_finalizer` 期间分配 `gc` 对象与 `pending_free` 排空兜底
```jenny fragment
// 析构钩子内执行 new gc TempLog { ... }
```
* **逐语句状态**：`in_finalizer == 1` 期间分配不触发 mark-sweep 收集；若空闲空间不足，分配器在报 `OUT_OF_MEMORY` 之前必须先排空 `pending_free` 待归还队列回收物理内存。
* **适用条文**：`next/03 §4.3` 第 3 条、`next/03 §6.1` 第 2 条。
* **结论**：✅。

---

## 3. `handle` / `borrow` / `rcheck`（S33–S44）

### S33　`new handle`、复制、读共享 `get()` 与写独占 `get_mut()`
```jenny fragment
val h1: handle Session = new handle Session { user_id: 1 }
val h2: handle Session = h1
val r1: borrow Session = h1.get()?
val r2: borrow Session = h2.get()?
val w_res = h1.get_mut()
```
* **逐语句状态**：`r1`、`r2` 使表项 `borrow` 计数 `0 -> 1 -> 2`；此时 `h1.get_mut()` 校验见 `borrow == 2 != 0`，返回 `Err(HandleError.Borrowed)`，表项状态不变。
* **适用条文**：`next/05 §2.1 / §2.3 / §3.1`。
* **结论**：✅。

### S34　活 guard 期间 `invalidate()` 返回 `HandleError.Borrowed`；guard 释放后 `invalidate()` 即时回收
```jenny fragment
val g: borrow Session = h1.get()?
val bad_inv = h2.invalidate()
drop g
h2.invalidate()?
```
* **逐语句状态**：`bad_inv` 得 `Err(HandleError.Borrowed)`；`drop g` 使 `borrow: 1 -> 0`；第二次 `h2.invalidate()?` 先 `gen++`，再合成析构 `Session`、释放对象内存、表项入 freelist。
* **适用条文**：`next/05 §2.2`。
* **结论**：✅。

### S35　载荷析构钩子内对自身句柄副本调用 `invalidate()` 或 `get()`
```jenny fragment
impl SelfRefSession {
    pub fn drop(own self) -> void {
        val _ = self.my_handle.invalidate() catch e { return }
    }
}
```
* **逐语句状态**：外层 `invalidate` 在运行钩子前已完成 `gen++`，钩子内 `self.my_handle.invalidate()` 校验 `gen` 失配，返回 `Err(HandleError.Invalid)`，不会重入二次析构。
* **适用条文**：`next/05 §2.2` 第 2、5 条。
* **结论**：✅。

### S36　表项跨类型复用：`type_id` 拦截陈旧句柄代际回绕碰撞
```jenny fragment
h_sess.invalidate()?
val h_cfg: handle Config = new handle Config { port: 80 }
val res = h_sess.get()
```
* **逐语句状态**：即便表项复用且经历 $2^{32}$ 次回绕使 `gen` 巧合相等，`entry.type_id == TYPE_ID_Config != TYPE_ID_Session`，`h_sess.get()` 返回 `Err(HandleError.Invalid)` 并将 `h_sess` 槽位规范化为 `null`。
* **适用条文**：`next/05 §1.2 / §2.1.1 / §2.2`。
* **结论**：✅。

### S37　空值与失效句柄的观测规范化：`h == null` 与 `h.get()`
```jenny fragment
val h2: handle Session = h1
h1.invalidate()?
val is_empty: bool = h1 == null
val res = h2.get()
```
* **逐语句状态**：`h1 == null` 观测发现 `gen` 失配，内部写回 `h1.idx = u32::MAX` 并返回 `true`；`h2.get()` 同样发现失配，写回 `h2.idx = u32::MAX` 并返回 `Err(HandleError.Invalid)`；空句柄与失效句柄对用户完全不可区分。
* **适用条文**：`next/05 §1.2` C15。
* **结论**：✅。

### S38　读者计数上限 `u32::MAX - 1` 溢出报 `BORROW_COUNT_OVERFLOW`
```jenny fragment
// 表项 borrow 已达 u32::MAX - 1，再次调用 h.get()
```
* **逐语句状态**：递增前检测到上限，触发可恢复级故障 `BORROW_COUNT_OVERFLOW`，不回绕到 `-1`（写锁）或 `0`（无锁）。
* **适用条文**：`next/05 §3.1 / §9`、`next/08 §4`。
* **结论**：✅。

### S39　`borrow(mut) T` 写权限候选 A：改写 `T` 须对 guard 持 `mut` 或 `var`
```jenny fragment
val gw: borrow(mut) Session = h.get_mut()?
var gw_mut: borrow(mut) Session = own gw
gw_mut.user_id = 42
```
* **逐语句状态**：`borrow(mut) T` 为 `UniqueMove`，只读绑定 `val gw` 不能直接发起可变写入，转移到 `var gw_mut`（或传 `mut gw`）后可修改载荷。
* **适用条文**：`core/00 §3.2`、`next/05 §4.1`。
* **结论**：✅。

### S40　普通对象 `rcheck(v)` 围栏：只产生读借用（写 `borrow(mut)` 报 `E0326`）
```jenny fragment
rcheck(v) {
    val g: borrow(mut) Session = v[0]
}
```
* **逐语句状态**：`rcheck` 围栏只产生只读 `borrow T`，声明 `borrow(mut) T` 报 `E0326_RCHECK_MUT_BORROW`。
* **适用条文**：`next/05 §5.1`、`next/08 §2`。
* **结论**：✅。

### S41　`rcheck(v)` 词法可判冲突编译期报 `E0202`（层间相干性 A-12）
```jenny fragment
rcheck(v) {
    val g: borrow Session = v[0]
    v.push(own s)
    print(g.user_id)
}
```
* **逐语句状态**：`g` 与 `v.push` 在同一函数词法范围内冲突，静态可判，直接报编译期错误 `E0202`，不推迟到运行期。
* **适用条文**：`next/05 §6` 条件 5 与 A-12。
* **结论**：✅。

### S42　`rcheck` guard 经 `@safe` 函数返回逃逸后，调用方 `drop` 或 `mut` 根对象触发 `RUNTIME_BORROW_VIOLATION`
```jenny fragment
@safe("调用方在修改 v 前先释放返回的 guard")
fn pick_guard(v: Vec<Session>, i: i64) -> borrow Session {
    rcheck(v) {
        val g: borrow Session = v[i]
        return g
    }
}

fn caller(mut v: Vec<Session>) -> void {
    val g: borrow Session = pick_guard(v, 0)
    v.clear()
    print(g.user_id)
}
```
* **逐语句状态**：`pick_guard` 返回的 `borrow Session` 类型不带 Origin 标注，调用方静态检查看不见 `g` 借自 `v`；但 `Vec<Session>` 已记入跨模块“运行期借用类型集”，`v.clear()`（`mut` 操作）在运行期检查 `v` 的借用计数，见计数 `== 1 != 0`，在释放缓冲区前触发可恢复级故障 `RUNTIME_BORROW_VIOLATION`。
* **适用条文**：`next/05 §5.2 / §7`。
* **结论**：✅。

### S43　`@safe` 空标注无说明文字报 `E0112`
```jenny fragment
@safe
fn bad_safe(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?
}
```
* **逐语句状态**：`@safe` 缺少必填字符串参数，按 `next/09` 参数形态不符报 `E0112_UNKNOWN_ATTRIBUTE`。
* **适用条文**：`next/05 §5.2`、`next/09`。
* **结论**：✅。

### S44　句柄表 `Destroying` 期间析构钩子调用 `new handle` 触发致命 `HANDLE_POOL_DESTROYING`
```jenny fragment
// 域结束第 2.1 步句柄表处于 Destroying，某载荷 drop 钩子执行 new handle Session { ... }
```
* **逐语句状态**：`Destroying` 期间禁止新增表项，立即报致命级故障 `HANDLE_POOL_DESTROYING` 终止进程。
* **适用条文**：`next/05 §2.2.1` 第 1 条、`next/08 §4`。
* **结论**：✅。

---

## 4. `arena` / `BumpArena` / 品牌与 `arena str`（S45–S56）

### S45　不带品牌的 `arena T`：创建、复制、域销毁后 `get()` 得 `ArenaError.Invalid`
```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val n: arena Node = new arena(mut a) Node { kind: 1 }
drop a
val res = n.get()
```
* **逐语句状态**：`drop a` 使表项 `gen++` 且 `borrow == 0`，释放全部底层块；`n.get()` 比较 `table[n.idx].gen != n.gen`，返回 `Err(ArenaError.Invalid)`，不解引用 `n.obj`。
* **适用条文**：`next/04 §2 / §4.1`。
* **结论**：✅。

### S46　不带品牌的 `arena T` 直接访问字段报 `E0329`
```jenny fragment
fn bad_direct(n: arena Node) -> i64 {
    return n.kind
}
```
* **逐语句状态**：形参 `n` 无品牌且无法证明域存活与非空，直接访问 `n.kind` 报 `E0329_ARENA_ACCESS_UNPROVEN`。
* **适用条文**：`next/04 §4.1`。
* **结论**：✅（C-46 已闭合）。

### S47　局部域所有者在出口必然销毁时返回 `arena T` 报 `E0322`（`@safe` 不豁免）
```jenny fragment
@safe("试图强行返回局部 arena 产物")
fn bad_ret() -> arena Node {
    var a: BumpArena = BumpArena.new(4096)
    return new arena(mut a) Node { kind: 1 }
}
```
* **逐语句状态**：`a` 是当前函数局部绑定且在出口必然销毁，返回其分配产物报 `E0322_ARENA_REF_OUTLIVES_DOMAIN`，`@safe` 不豁免。
* **适用条文**：`next/04 §4.7`。
* **结论**：✅。

### S48　非平凡对象派生借用存活期间跨函数销毁 `BumpArena`：延迟释放块
```jenny fragment
fn read_while_drop(n: arena Node, own a: BumpArena) -> i64 ! ArenaError {
    val b = n.get()?
    drop a
    return b.kind
}
```
* **逐语句状态**：`n.get()?` 使表项 `borrow = 1`；`drop a` 使 `gen++`、见 `borrow == 1 > 0`，置 `pending = true` 保留底层块；`b.kind` 安全读取；函数出口 `b` 死亡释放读者计数 `1 -> 0`，见 `pending == true` 随即释放底层块并将表项归入 freelist。
* **适用条文**：`next/04 §2 / §4.2`。
* **结论**：✅。

### S49　平凡对象 `arena(mut) Cell` 调用 `mut self` 方法内销毁 `BumpArena`（C-09 修复验证）
```jenny fragment
impl Cell {
    fn kill_and_write(mut self, own a: BumpArena) -> void {
        drop a
        self.value = 99
    }
}
// 调用：p.get_mut()?.kill_and_write(own a)
```
* **逐语句状态**：
  1. `p.get_mut()?` 产出的可写借用作为 `mut self` 接收者进入 `kill_and_write`，在调用期间**持域读计数 `borrow = 1`**（`next/04 §4.2`）；
  2. 方法体内 `drop a` 使 `gen++`，因 `borrow == 1 != 0` 置 `pending = true`，**不释放块**；
  3. `self.value = 99` 写入的仍是有效内存；方法返回后释放读计数 `1 -> 0`，此时释放块。
* **适用条文**：`next/04 §4.2`。
* **结论**：✅（C-09 已闭合）。

### S50　文法与跨卷冲突（🟠 `B-W2/D-2`）：不带品牌的 `arena(mut) T` 字段写入 `a.get_mut()?.succ = b`
```jenny fragment
fn link(a: arena(mut) Block, b: arena(mut) Block) -> void ! ArenaError {
    a.get_mut()?.succ = b
}
```
* **逐语句状态**：
  1. 规范 `next/04 §4.2` 第 350 行将 `a.get_mut()?.succ = b` 作为不带品牌 `arena(mut) Block` 字段写入的标准正例；
  2. 但核对文法真值源 `next/00` 附录 A 第 581 行：`AssignStmt = LValue , AssignOp , Expr ;`、`LValue = ( "self" | Ident ) , { "." , Ident | "[" , Expr , "]" } ;`——赋值号左侧 `LValue` 根本不允许出现方法调用 `get_mut()` 与传播算符 `?`！运行 `spec_audit.ts` 实测 D3 报错：`specs/next/04_arena.md:343 :: L350: 赋值目标必须是标识符 / self / 字段 / 下标链（LValue）`；
  3. 若用户改为直接写 `a.succ = b`，因形参 `a` 不带品牌，按 `next/04 §4.1` 报 `E0329_ARENA_ACCESS_UNPROVEN`；
  4. 若用户改为拆成两行 `var m = a.get_mut()?; m.succ = b`，则撞上两处冲突：① `next/04 §4.2` 第 331 行表格写“平凡对象：取视图 / 借用：不允许，读字段一律复制（`E0325`）”；② `core/02 §4.1–§4.2` 仅定义了只读借用绑定（三禁忌之二：禁 `mut` 修改），未定义可写借用绑定 `var m` 的字段赋值规则。
* **适用条文**：`next/04 §4.1–§4.2`、`next/00` 附录 A 第 581 行、`core/02 §4.2`。
* **结论**：**🟠 `B-W2/D-2`**（需放宽 `next/00` 的 `LValue` 产生式允许后缀链尾随 `.Ident` / `[Expr]`，或正式定义 `var m = a.get_mut()?` 可写借用绑定并豁免 `E0325`）。

### S51　返回视图计数交接：被调方在局部析构前预取，阻断局部析构空窗
```jenny fragment
fn get_name_and_drop(n: arena Node, own a: BumpArena) -> str ! ArenaError {
    val b = n.get()?
    return b.name
} // 局部 a 在函数出口析构
```
* **逐语句状态**：
  1. `val b = n.get()?` 持域读计数 `borrow = 1`；
  2. 执行到 `return b.name`：**在析构局部 `a` 与释放 `b` 的读计数之前**，被调方先对返回值 Origin 中的候选形参 `n` 预取一次读计数（`table[n.idx].gen == n.gen` 成立，`borrow: 1 -> 2`）；
  3. 随后按 LIFO 析构局部 `a`（`gen++`，见 `borrow == 2 > 0` 置 `pending = true`），被调方再释放 `b` 原有的读计数（`borrow: 2 -> 1`，块仍由预取计数保活）；
  4. 预取的读计数随返回视图移交给调用方，全过程 `borrow >= 1` 无空窗。
* **适用条文**：`next/04 §4.2` 交接规则第 2–3 条。
* **结论**：✅（C-10 已闭合）。

### S52　返回视图多候选域预取：第 2 个候选域计数溢出时回滚第 1 个
```jenny fragment
fn pick_name(n1: arena Node, n2: arena Node, c: bool) -> str ! ArenaError {
    if c { return n1.get()?.name }
    return n2.get()?.name
}
```
* **逐语句状态**：
  1. 返回值 Origin 包含候选形参 `{n1, n2}`；
  2. `return` 处局部析构前，先对 `n1` 预取读计数成功（`n1.borrow++`），再对 `n2` 预取时发现 `n2.borrow == u32::MAX` 溢出；
  3. 按回滚规则，**先将 `n1.borrow--` 回滚**，再抛出可恢复级故障 `BORROW_COUNT_OVERFLOW` 展开本帧（局部随后按正常展开析构），不泄漏 `n1` 的读者计数。
* **适用条文**：`next/04 §4.2` 交接规则第 2 条。
* **结论**：✅。

### S53　经非直接形参或他品牌字段返回 arena 派生视图报 `E0328`
```jenny fragment
fn bad_indirect(doc: heap Document) -> str ! ArenaError {
    return doc.root.get()?.name
}
```
* **逐语句状态**：`doc.root` 是结构体字段中的 `arena` 指针而非直接 `arena` 形参，编译期报 `E0328_ARENA_RETURN_UNMAPPED_DOMAIN`。
* **适用条文**：`next/04 §4.2` 交接规则第 1 条。
* **结论**：✅。

### S54　品牌参数 `BumpArena<'a>`：同寿免检、kill 点失效、写一次 `E0333` 与禁部分解构 `E0334`
```jenny fragment
pub struct Document {
    arena: BumpArena<'a>
    root: arena('a) AstNode
}
```
* **逐语句状态**：
  1. 在 `Document` 存活且未重绑定期间，`doc.root.kind` 免检直接访问；
  2. 若执行 `doc.arena = BumpArena.new(64)` 单独覆写品牌宿主的 arena 字段，报 `E0333_BRAND_HOST_ARENA_FIELD_WRITE`；
  3. 若执行 `val Document { arena, root } = own doc` 部分解构品牌宿主，报 `E0334_BRAND_HOST_PARTIAL_DESTRUCTURE`。
* **适用条文**：`next/04 §0.1` 第 22、24 条、`next/04 §4.5`、`next/08 §2`。
* **结论**：✅（C-29 已闭合）。

### S55　显式品牌收窄 `narrow_to(doc)?` 与漏写报 `E0330`
```jenny fragment
doc.root = ext_ptr.narrow_to(doc)?
```
* **逐语句状态**：不带品牌的 `ext_ptr: arena AstNode` 赋给品牌瘦字段 `doc.root: arena('a) AstNode` 时，不写 `narrow_to` 报 `E0330`；写出 `ext_ptr.narrow_to(doc)?` 后在运行期先校验 `ext_ptr` 有效且 `(idx, gen)` 等于 `doc.arena`，失配返回 `ArenaError.Invalid` 或 `BrandMismatch`，字段原值保持不变。
* **适用条文**：`next/04 附录 D.9`、`next/08 §2`。
* **结论**：✅。

### S56　`arena str` 创建、零拷贝子串 `s[i..j]` 与 `get()?` 读者计数
```jenny fragment
val s: arena('a) str = new arena(mut a) str { "hello world" }
val sub: arena('a) str = s[0..5]
```
* **逐语句状态**：`new arena(mut a) str` 复制字节进 arena 一次；`s[0..5]` 只计算长度与偏移（越界报 `INDEX_OUT_OF_BOUNDS`），产出同域 `arena('a) str`；不带品牌时 `sub.get()?` 产出 `str` 视图并持域读者计数。
* **适用条文**：`next/04 §6.5`。
* **结论**：✅。

---

## 5. `new stack` 与 `shared(mode) T`（S57–S64）

### S57　`new stack [n]u8 { fill: 0 }` 正常分配、帧出口回拨与循环迭代折叠
```jenny fragment
fn work(n: i64) -> u8 {
    val buf: []u8 = new stack [n]u8 { fill: 0 }
    return buf[0]
}
```
* **逐语句状态**：先求值 `n`、再求值 `0`、检查 `0 <= n <= 上限`；在 TLS `local_arena` 上推指针并返回 `Origin = {LocalFrame}` 的 `[]u8` 视图；函数返回时回拨水位标记。
* **适用条文**：`next/07 §2 / §3 / §4`。
* **结论**：✅。

### S58　`new stack` 负数或超上限长度触发 `STACK_ALLOC_BAD_LENGTH`，非平凡或视图元素报 `E0310`
```jenny fragment
val bad1 = new stack [-1]u8 { fill: 0 }
val bad2 = new stack [n]String { fill: s }
```
* **逐语句状态**：`bad1` 在运行期触发可恢复级故障 `STACK_ALLOC_BAD_LENGTH`；`bad2` 元素 `String` 需要析构，编译期报 `E0310_NEW_STACK_ELEMENT_NOT_PLAIN`。
* **适用条文**：`next/07 §2` 第 4–5 条。
* **结论**：✅。

### S59　`new stack` 视图跨 `.await` 报 `E0203` 且挂起点前回拨标记
```jenny fragment
async fn bad_async_stack(n: i64) -> u8 {
    val buf: []u8 = new stack [n]u8 { fill: 0 }
    io.tick().await
    return buf[0]
}
```
* **逐语句状态**：`Origin(buf) = {LocalFrame}` 跨越 `.await` 直接违反 `next/07 §5.1`，报 `E0203`。
* **适用条文**：`next/07 §3.1` 第 4 条、`next/07 §5.1`。
* **结论**：✅。

### S60　`shared T`（只读）创建、自动 `retain`、禁止修改字段（`E0106`）
```jenny fragment
val cfg: shared AppConfig = new shared AppConfig { host: "localhost" }
val cfg2: shared AppConfig = cfg
```
* **逐语句状态**：`cfg` 初始 `strong_rc = 1, weak_rc = 1`；`val cfg2 = cfg` 原子 `strong_rc++`；只读访问字段免锁，写字段或调 `mut self` 报 `E0106`。
* **适用条文**：`next/02 §6.1 / §6.4.1`。
* **结论**：✅。

### S61　`shared(mutex) T` 与 `shared(rwlock) T` 闭包临界区禁逃逸（`E0709`）与禁 `.await`（`E0705`）
```jenny fragment
acct.lock(fn(mut a: Account) -> void {
    a.balance += 10
})?
```
* **逐语句状态**：闭包临界区内 `a` 为借用绑定，禁止返回视图或逃逸（`E0709`），闭包体内禁止 `.await`（`E0705`）；同线程重入同一锁返回 `SyncError.AliasedSameLock`（或静态可证时报 `E0707`）。
* **适用条文**：`next/02 §6.2–§6.3 / §8.1`。
* **结论**：✅。

### S62　`shared(mode, weak) T` 降级、`upgrade()` CAS 线性化与双计数归零释放块
```jenny fragment
val s: shared(mutex) Account = new shared(mutex) Account { id: 1, balance: 0 }
val w: shared(mutex, weak) Account = s.weak()
drop s
val up: shared(mutex)? Account = w.upgrade()
drop w
```
* **逐语句状态**：
  1. `s.weak()` 使 `weak_rc: 1 -> 2`（隐式弱计数占 1，`w` 占 1）；
  2. `drop s` 使 `strong_rc: 1 -> 0`（死亡线性化点），立即析构载荷 `Account`，并将隐式弱计数减一（`weak_rc: 2 -> 1`），控制块保留供 `w` 读取；
  3. `w.upgrade()` 读到 `strong_rc == 0` 返回 `null`；
  4. `drop w` 使 `weak_rc: 1 -> 0`，释放控制块内存。
* **适用条文**：`next/02 §6.4.1 / §6.5`。
* **结论**：✅（C-12 已闭合）。

### S63　`shared` 的 `strong_rc` 饱和后 `upgrade()` 恒成功且不再递增计数
```jenny fragment
// 设 s 的 strong_rc 已进入饱和区
val w = s.weak()
val up = w.upgrade()
```
* **逐语句状态**：饱和的 `strong_rc` 永不减至 0，`w.upgrade()` 直接成功返回非空强引用，且不再递增 `strong_rc`（避免越过 `u32::MAX` 回绕）。
* **适用条文**：`next/02 §6.4.1 / §6.5`。
* **结论**：✅。

### S64　`shared(atomic) T` 标量原子读写
```jenny fragment
val counter: shared(atomic) i64 = new shared(atomic) i64 { 0 }
```
* **逐语句状态**：内层限定原子可用标量（`next/00 §1.7.1`），满足 `Send ∧ Sync`，无锁原子操作，故障展开时不发生锁中毒。
* **适用条文**：`next/02 §5.1 / §6.4 / §11.4`。
* **结论**：✅。
