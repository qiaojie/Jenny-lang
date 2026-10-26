# B 线独立复验 · W3：跨域持有与构造器组合矩阵

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**两张矩阵全部 196 格逐格核对**（`core/00 §4.1` 主表 81 格 + 补充列 45 格 = 126 格；`next/00 §1.7.1` 组合矩阵 70 格）+ **28 个跨域场景**（计划下限 25）
> **缺陷统计**：**0 🔴 / 0 🟠 / 1 🟡**（`B-W3/D-1` 🟡；跨包缺陷见 `W1` / `W2` / `W8`）
> **独立性声明**：本报告依据现行规范独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

| 编号 | 级别 | 位置 | 摘要 |
| :-: | :-: | :--- | :--- |
| **B-W3/D-1** | 🟡 | `core/00 §4.1` 主表第 110 行（`static` 行） | `static × handle T`、`static × arena T`、`static × borrow T`、`static × gc U`、`static × heap U` 五格只写了 `❌` 与文字说明，未像补充列（第 123 行 `❌ E0704`）和其余行那样在格内标注诊断码 `E0704` |

---

## 1. `core/00 §4.1` 持有矩阵（引用者 × 被引用者，126 格逐格核对）

### 1.1 主表（9 行 × 9 列 = 81 格）

| 引用者 ↓ \ 被引用者 → | 栈值 `T` | `heap U` | `String`/`Vec` | 视图 | `gc U` | `handle T` | `arena T` | `shared(m) T` | `borrow T` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **栈绑定** | ✅ | ✅ | ✅ | ✅ 同帧 | ✅ `rc` + 影子/复合根 | ✅ | ✅ 16B | ✅ | ✅ |
| **`heap T` 字段** | ✅ | ✅ | ✅ | ❌ `E0203` | ✅ `rc` + `MarkStack` | ✅ | ⚠️ 无品牌须 `@safe` | ✅ | ⚠️ `@safe` |
| **`gc T` 字段** | ✅ | ✅ | ✅ | ❌ `E0215`/`E0203` | ✅ `rc` | ✅ | ⚠️ 无品牌须 `@safe` | ✅ | ❌ `E0335` |
| **Arena 对象字段** | ✅ 须 `ArenaStorable`（否则 `E0327`） | ❌ `E0327` | `Vec` ✅ 冻结；`String` ❌ `E0327` | ✅ 源比域长寿（否则 `E0203`） | ❌ `E0327` | ✅ | ✅ | ❌ `E0327` | ❌ `E0327` |
| **`static`** | ✅ 仅常量（否则 `E0704`） | ❌ `E0704` | 仅常量 | ❌ `E0203` | ❌ `E0704` | ❌ `E0704` | ❌ `E0704` | ✅ | ❌ `E0704`/`E0335` |
| **`@tls static`** | ✅ | ✅ | ✅ | ❌ `E0203` | ✅ | ✅ | ⚠️ 无品牌须 `@safe` | ✅ | ❌ `E0335` |
| **错误载荷** | ✅ 仅 `TrivialCopy ∧ Send` ≤8B（否则 `E0217`） | ❌ `E0217` | `String` ✅ 节点；`Vec` ❌ `E0217` | ❌ `E0203` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` |
| **句柄载荷** | ✅ | ✅ | ✅ | ❌ `E0203` | ✅ 整表复合根 | ✅ | ⚠️ 无品牌须 `@safe` | ✅ | ❌ `E0335` |
| **`shared` 载荷** | ✅ 须 `Send`(/`Sync`) | ✅ 须 `Send(U)` | ✅ 按元素 | ❌ `E0704` | ❌ `E0704` | ❌ `E0704` | ❌ `E0704` | ✅ | ❌ `E0704`（`E0335`） |

* **核对结论**：81 格与 `core/01–04`、`next/02–05` 专卷结论 100% 一致；唯 `static` 行在 `core/00 §4.1` 主表中未写出 `E0704` 码号（记 `B-W3/D-1` 🟡）。

### 1.2 补充列（9 行 × 5 列 = 45 格）

| 引用者 ↓ \ 被引用者 → | `gc(weak) U` | `BumpArena` | `shared(m, weak) T` | `arena str` | `raw U` |
| :--- | :-: | :-: | :-: | :-: | :-: |
| **栈绑定** | ✅ | ✅ | ✅ | ✅ | 【阶段 4】next/06 |
| **`heap T` 字段** | ✅ | ✅ | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| **`gc T` 字段** | ✅ 不入 `trace_fn` | ✅ 第 7 步释表 | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| **Arena 对象字段** | ✅ `ArenaStorable` 基例 | ❌ `E0327` | ❌ `E0327` | ✅ `next/04 §6.5` | 【阶段 4】 |
| **`static`** | ❌ `E0704` | ❌ `E0704` | ❌ `E0704` | ❌ `E0704` | 【阶段 4】 |
| **`@tls static`** | ✅ | ✅ `next/04 §6.1` | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| **错误载荷** | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` |
| **句柄载荷** | ✅ | ✅ | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| **`shared` 载荷** | ❌ `E0704` | ❌ `E0704` | ✅ | ❌ `E0704` | ❌ `E0704` |

* **核对结论**：45 格与各专卷一致，除阶段 4 指针外无 `🔬`。

---

## 2. `next/00 §1.7.1` 构造器组合矩阵（10 行 × 7 列 = 70 格逐格核对）

| 外层 ↓ \ 直接内层 → | 值类型 | 容器 `Vec` / `String` | 视图 `str` / `[]T` | `dyn P` | `fn` | 另一引用构造器 | `T?` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **`heap` / `heap?`** | ✅ | ✅ | ❌ `E0203` | ✅ | ✅ | ❌ `E0304` | ⚠️ `W0301` |
| **`gc` / `gc?`** | ✅ | ✅ | ❌ `E0203` | ✅ | ✅ | ❌ `E0304` | ⚠️ `W0301` |
| **`gc(weak)`** | ✅ | ✅ | ❌ `E0203` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ⚠️ `W0301` |
| **`raw`** | ✅（C 布局） | 【阶段 4】 | ❌ `E0203` | ❌ `E0304` | 【阶段 4】 | ❌ `E0304` | 【阶段 4】 |
| **`arena` / `arena('a)`** | ✅ 须 `ArenaStorable`（`E0327`） | `Vec` ✅ 冻结；`String` ❌ `E0327` | 仅 `arena str` ✅；其余 ❌ `E0203` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ⚠️ `W0301`（`arena? T` 报 `E0331`） |
| **`arena(mut)` / `arena(mut, 'a)`** | ✅ 仅平凡（`E0323`） | ❌ `E0323` | ❌ `E0323` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ⚠️ `W0301` |
| **`handle`** | ✅ | ✅ | ❌ `E0203` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ⚠️ `W0301`（`handle? T` 报 `E0301`） |
| **`borrow` / `borrow(mut)`** | ✅ | ✅ | ❌ `E0203` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ⚠️ `W0301` |
| **`shared(m)`** | ✅ 须 `Send`(/`Sync`) | ✅ 同左 | ❌ `E0704` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ✅ |
| **`shared(m, weak)`** | ✅ | ✅ | ❌ `E0704` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ✅ |

* **核对结论**：70 格全部有明确判定与诊断码（或阶段 4 指针），与持有矩阵无冲突（直接嵌套走 `E0304`/`E0305`，经具名字段组合走持有矩阵）。

---

## 3. 跨域组合场景推演（S01–S28）

### S01　`heap` 对象持有 `gc` 引用：复合根登记与 `MarkStack` 穿透
```jenny fragment
struct NativeBox { g: gc Node }
val b = new heap NativeBox { g: new gc Node { id: 1 } }
```
* **逐语句状态**：`Node` 初始 `rc = 1`；`b` 满足 `MayContainStrongGc`，栈绑定 `b` 在 `composite_roots` 登记；后备追踪时 `NativeBox_trace` 经 `MarkStack` 追踪 `b.g`；`drop b` 时 `NativeBox` 合成析构执行 `release(b.g)`（`rc: 1 -> 0` 立即析构），再释放 `NativeBox` 堆壳。
* **适用条文**：`core/00 §4.1`、`next/03 §3.2 / §4.1 / §7`。
* **结论**：✅。

### S02　`gc` 对象持有 `heap` 独占子树：跨堆环回收
```jenny fragment
struct GcHolder { native: heap? NativeLink }
struct NativeLink { back: gc GcHolder }
```
* **逐语句状态**：局部根释放后，`GcHolder` `rc = 1` 不归零；后备追踪从根不可达，进入白集合 `W`；第 4 步 `GcHolder_detach` 经 `NativeLink_detach` 将 `back` 置空（目标在 `W` 内不改 `rc`）；第 5 步原生 teardown 释放 `NativeLink` 堆壳；第 6 步 `GcHolder` 置 `DEAD` 入 `pending_free`。
* **适用条文**：`next/03 §6.4 / §7`。
* **结论**：✅。

### S03　`gc` 对象持有品牌宿主 `Document`：方法调用登记访问 vs 读取品牌字段展宽
```jenny fragment
struct Outer { doc: Document }

fn test_brand_in_gc(g: gc Outer, h: gc Outer) -> i64 ! ArenaError {
    val r: arena AstNode = g.doc.root
    return r.get()?.kind
}
```
* **逐语句状态**：
  1. `g.doc.root` 在 `Document` 内声明为 `arena('a) AstNode`（8B 瘦指针）；
  2. 经 `gc` 路径 `g.doc.root` 读取时，按 `next/03 §8.6` 第 6 条与 `next/04 §4.5` 强制展宽为 16B 不带品牌的 `arena AstNode`；
  3. 若直接写 `r.kind` 则报 `E0329`；必须写 `r.get()?.kind` 走表项代际号检查与读者计数，哪怕其间 `h.doc = other_doc` 替换了宿主也不会 UAF。
* **适用条文**：`next/03 §8.6` 第 6 条、`next/04 §4.5`。
* **结论**：✅（C-05 已闭合）。

### S04　`gc` 对象上调用品牌宿主方法 `g.doc.find(name)` 期问别名覆写 `h.doc`
```jenny fragment
// g 与 h 指向同一 gc Outer；find 内部回调试图执行 h.doc = new_doc
```
* **逐语句状态**：
  1. `g.doc.find(name)` 以经 `gc` 路径到达的 `g.doc` 为接收者借用，调用点在 `g` 上登记读访问（`JN_GC_FLAG_ACCESSED` + 侧表计数 `= 1`）；
  2. `find` 体内对 `self` 的品牌字段免检访问安全，因为任何别名执行 `h.doc = new_doc` 都属于对同一 `gc` 对象的字段写入，在写入前检测到 `g` 有活跃读访问，立即报 `RUNTIME_BORROW_VIOLATION` 可恢复故障，旧 `Document` 不会被销毁。
* **适用条文**：`next/03 §8.6` 第 1、2、6 条。
* **结论**：✅。

### S05　`gc` 对象持有 `BumpArena` 且成环，在域结束时回收
```jenny fragment
struct CycleWithArena {
    arena: BumpArena
    peer: gc? CycleWithArena
}
```
* **逐语句状态**：
  1. 两个 `CycleWithArena` 互指成环后局部引用消失；
  2. 线程正常结束：第 2.2 步封闭前后备追踪（或若挂在 `@tls` 上则为第 5 步最终清扫）运行 `CycleWithArena` 的原生 teardown，调用 `BumpArena_drop`；
  3. 堆域的 arena 表在第 7 步才随元数据释放，因此第 2.2 步与第 5 步中 `BumpArena_drop` 访问 `table[idx]` 始终有效。
* **适用条文**：`next/03 §12` 第 2.2、5、7 步。
* **结论**：✅（C-24 已闭合）。

### S06　Arena 对象持有 `gc(weak) U`、`handle U`、`arena U`、`arena str`
```jenny fragment
struct IrNode {
    weak_sym: gc(weak) Symbol
    sess: handle Session
    next: arena IrNode
    label: arena str
}
```
* **逐语句状态**：
  1. `gc(weak) Symbol`、`handle Session`、`arena IrNode`、`arena str` 均为 `ArenaStorable` 结构归纳的基例（`next/04 §6.2`）；
  2. `new arena(mut a) IrNode { ... }` 编译通过；域销毁时直接释放块，不触及弱表与句柄表。
* **适用条文**：`core/00 §4.1`、`next/04 §6.2`。
* **结论**：✅（C-31 已闭合）。

### S07　Arena 对象试图持有 `String`、`heap U`、`gc U`、`BumpArena`、`shared`、`borrow`
```jenny fragment
struct BadArenaNode {
    name: String
}
// new arena(mut a) BadArenaNode { ... }
```
* **逐语句状态**：`String`、`heap U`、`gc U`、`BumpArena`、`shared`、`borrow` 均不在 `ArenaStorable` 结构归纳基例中，定义处（或泛型实例化点）一律报 `E0327_ARENA_TYPE_NOT_STORABLE`。
* **适用条文**：`next/04 §6.2`、`next/00 §1.7.1`。
* **结论**：✅（C-32、C-33 已闭合）。

### S08　Arena 对象持有冻结 `Vec<arena('a) IrNode>`
```jenny fragment
var tmp: Vec<arena('a) IrNode> = Vec.new()
tmp.push(n1)
val frozen: arena('a) Vec<arena('a) IrNode> = new arena(mut a) own tmp
```
* **逐语句状态**：
  1. `arena('a) IrNode` 满足 `ArenaStorable`，故 `Vec<arena('a) IrNode>` 满足 `ArenaStorable`；
  2. `new arena(mut a) own tmp` 将元素搬入 `a` 内的连续块并释放 `tmp` 原生堆缓冲，`σ(tmp) = Moved`；结果 `frozen` 只读，不可 `push`。
* **适用条文**：`next/04 §6.2 / §8.2`。
* **结论**：✅。

### S09　句柄载荷持有 `gc U`：复合根追踪与 `invalidate` 释放
```jenny fragment
struct SessionPayload { user: gc User }
val h: handle SessionPayload = new handle SessionPayload { user: u }
h.invalidate()?
```
* **逐语句状态**：
  1. `new handle` 时 `u` 的 `rc++`；统一句柄表作为第 5 类复合根宿主（`next/03 §3.2`）供后备追踪遍历占用表项；
  2. `h.invalidate()?` 校验通过后 `gen++`，合成析构 `SessionPayload` 对 `user` 执行 `release`（`rc--`），释放载荷内存并回收表项。
* **适用条文**：`core/00 §4.1`、`next/05 §2.2 / A-14`、`next/03 §3.2`。
* **结论**：✅。

### S10　句柄载荷持有 `BumpArena`：`invalidate` 时仍有存活派生视图
```jenny fragment
struct DocSession { arena: BumpArena, root: arena Node }
```
* **逐语句状态**：
  1. 调用方经 `val g = h.get()?` 取得 `g.root.get()?.name` 视图 `s: str`（持 `arena` 域读者计数 `= 1`），随后 `drop g`（句柄表项 `borrow` 归零，但 `s` 仍持 arena 域读者计数 `= 1`）；
  2. 调用 `h.invalidate()?`：句柄表项 `borrow == 0`，正常析构 `DocSession` 并运行 `BumpArena_drop`；
  3. `BumpArena_drop` 见 arena 表项读者计数 `== 1 != 0`，将表项置 `pending` 延迟释放底层块；`s` 继续安全读取，待 `s` 结束作用域释放读者计数时才真正释放块。
* **适用条文**：`next/05 §2.2`、`next/04 §2 / §4.2`。
* **结论**：✅。

### S11　句柄载荷、`gc` 对象、`@tls static`、`shared` 载荷试图持有 `borrow T`（`E0335`）
```jenny fragment
struct BadHandlePayload { g: borrow Session }
struct BadGcNode { g: Vec<borrow Session> }
@tls static BAD_TLS: borrow? Session = null
```
* **逐语句状态**：
  1. `ContainsGuard` 对 `BadHandlePayload`、`BadGcNode`、`borrow? Session` 均为真；
  2. 三处非树宿主在定义/构造点一律报 `E0335_GUARD_IN_NON_TREE_STORAGE`，`@safe` 不豁免。
* **适用条文**：`next/05 §5.3`、`core/00 §4.1`。
* **结论**：✅（C-27、C-28 已闭合）。

### S12　`heap` 对象持有 `borrow T` 与不带品牌的 `arena T`（须 `@safe`）
```jenny fragment
struct TempCursor {
    guard_ref: borrow Session
    node_ref: arena Node
}
```
* **逐语句状态**：
  1. `heap TempCursor` 是帧拥有的独占树（非 `gc` / 句柄载荷 / `@tls` / `shared`），`ContainsGuard` 不禁止；
  2. 但 `borrow Session` 与不带品牌的 `arena Node` 存入 `heap` 字段均属逃逸，触发逃逸警告，须 `@safe("...")` 必填文字消警；
  3. 若被借根对象是同一函数内的局部栈值且在出口必然销毁，仍按词法冲突报 `E0202` / `E0322`。
* **适用条文**：`core/00 §4.1`、`next/05 §5.2–§5.3`、`next/04 §4.7`。
* **结论**：✅。

### S13　`@tls static` 持有 `BumpArena` 与 `arena T`
```jenny fragment
@tls static SCRATCH_ARENA: BumpArena = BumpArena.new(4096)
```
* **逐语句状态**：
  1. `@tls static` 与 arena 表同属当前堆域，随 `StrandSerial` 一并迁移；
  2. 域结束时，`SCRATCH_ARENA` 在 `next/03 §12` 第 2.3 步析构，而 arena 表在第 7 步才释放，顺序自洽。
* **适用条文**：`core/00 §4.1`、`next/04 §6.1`、`next/03 §12`。
* **结论**：✅（C-30 已闭合）。

### S14　`static` 与 `@tls static` 试图持有 `str` 视图 vs 持有 `literal`
```jenny fragment
static BAD_GREETING: str = "hello"
static GOOD_GREETING: literal = "hello"
```
* **逐语句状态**：
  1. `BAD_GREETING: str` 报 `E0203`（fix_recipe 指向 `literal`）；
  2. `GOOD_GREETING: literal` 为 16B `TrivialCopy ∧ Send ∧ Sync` 编译期常量，合法。
* **适用条文**：`core/00 §4.1`、`core/01 §3.1`。
* **结论**：✅（C-49 已闭合）。

### S15　`static` 试图持有 `shared(mutex, weak) T`
```jenny fragment
static WEAK_GLOBAL: shared(mutex, weak) Account = ...
```
* **逐语句状态**：
  1. 全局 `static` 只允许编译期常量或强 `shared(mode) T`（`next/02 §5.2`）；
  2. `shared(m, weak) T` 只能经运行期 `.weak()` 降级产生，非常量且非 `shared(mode) T`，报 `E0704`。
* **适用条文**：`core/00 §4.1` 补充列、`next/02 §5.2`。
* **结论**：✅。

### S16　`shared(mutex) T` 持有 `heap U`、`String`、`Vec<U>`、`shared(rwlock) V`、`shared(m, weak) W`
```jenny fragment
struct SharedState {
    buf: heap RawBuf
    name: String
    items: Vec<i64>
    sub: shared(rwlock) SubState
    weak_peer: shared(mutex, weak) SharedState
}
```
* **逐语句状态**：当 `Send(RawBuf)` 与 `Send(SubState) ∧ Sync(SubState)` 成立时，全部字段满足 `Send`，`shared(mutex) SharedState` 合法；若任一字段含 `gc`、`handle`、`arena`、`BumpArena`、`borrow`、视图或 `raw`，则 `Send` 否定，报 `E0704`。
* **适用条文**：`core/00 §4.1`、`next/02 §5.1`。
* **结论**：✅。

### S17　`shared(readonly) T` 持有 `shared(mutex) U`：满足 `Send ∧ Sync`
```jenny fragment
struct Config {
    counter: shared(mutex) i64
}
// val c: shared Config = new shared Config { counter: ... }
```
* **逐语句状态**：`shared(mutex) i64` 满足 `Send ∧ Sync`（`next/02 §5.1` 判定表第 7′ 行），故 `Config` 满足 `Send ∧ Sync`，可装入 `shared(readonly) Config`。
* **适用条文**：`next/02 §5.1` 第 6、7、7′ 行。
* **结论**：✅。

### S18　错误载荷试图持有 `handle T`、`gc(weak) T`、`raw T`、`borrow T`、`arena T`
```jenny fragment
pub error BadErr {
    WithHandle(handle Session)
    WithGuard(borrow Session)
}
```
* **逐语句状态**：`handle T`、`gc(weak) T`、`raw T` 虽为 8B `TrivialCopy`，但均为 `¬Send`；`borrow T` 为 `UniqueMove ∧ ¬Send`；`arena T` 为 16B `¬Send`。全部违反 `core/04 §2.2–§2.3`，一律报 `E0217_PAYLOAD_NOT_PLAIN`。
* **适用条文**：`core/00 §4.1`、`core/04 §2.2–§2.3`。
* **结论**：✅（C-50 已闭合）。

### S19　直接嵌套引用构造器：`heap gc Node`、`handle heap Node`、`shared arena Node`
```jenny fragment
val a: heap gc Node = ...
val b: handle heap Node = ...
```
* **逐语句状态**：源码直接写出的构造器直接嵌套，定义处报 `E0304_NESTED_REF_CTOR`。
* **适用条文**：`next/00 §1.7.1` 第 1–3 条。
* **结论**：✅。

### S20　泛型实例化后产生构造器直接嵌套：`Box<T>` 中 `field: heap T` 以 `T := gc Node` 实例化
```jenny fragment
struct Boxed<T> { ptr: heap T }
val x: Boxed<gc Node> = ...
```
* **逐语句状态**：定义处 `heap T` 合法（派生事实“`T` 不得为引用构造器类型”）；实例化点 `T := gc Node` 产生 `heap gc Node`，在实例化点报 `E0305_NESTED_REF_CTOR_IN_INSTANTIATION`。
* **适用条文**：`next/00 §1.7.1` 第 3、5 条。
* **结论**：✅。

### S21　`W0301` 触发面一致性：`heap T?` / `gc T?` / `gc(weak) T?` / `handle T?` / `arena T?` / `borrow T?`
```jenny fragment
fn check_warn(a: borrow i64?, b: arena i64?, c: gc(weak) i64?) -> void { }
```
* **逐语句状态**：六种形态均触发结构化警告 `W0301_BOXED_OPTION_SUSPECT`（不计退出码）；显式加括号 `borrow (i64?)`、`handle (i64?)`、`arena (i64?)` 消警且语义明确为指向 `Option<i64>`。
* **适用条文**：`next/00 §1.7 / §1.7.1`、`next/08 §2`。
* **结论**：✅（C-42、C-52 已闭合）。

### S22　冗余可空错误：`handle? T`（`E0301`）与不带品牌的 `arena? T`（`E0331`）vs 带品牌的 `arena('a)? T`
```jenny fragment
fn test_null(a: handle? Node, b: arena? Node, c: arena('a)? Node) -> void { }
```
* **逐语句状态**：
  1. `handle? Node` 报 `E0301_REDUNDANT_HANDLE_NULLABLE`；
  2. `arena? Node` 报 `E0331_REDUNDANT_ARENA_NULLABLE`；
  3. `arena('a)? Node`（带品牌指针本身非空，叠加 `?` 表示可空品牌指针）在 `BumpArena<'a>` 作用域内合法。
* **适用条文**：`next/00 §1.7`、`next/04 §4.1`。
* **结论**：✅。

### S23　`new shared own raw_box` 消费式解壳的 GC / 分配安全点顺序
```jenny fragment
var raw_box: heap AppConfig = new heap AppConfig { host: "0.0.0.0" }
val cfg: shared AppConfig = new shared own raw_box
```
* **逐语句状态**：
  1. 先分配 `shared AppConfig` 控制块与载荷空间（若触发分配安全点，内容仍在 `raw_box` 中）；
  2. 将 `AppConfig` 按位移入新块，随即释放 `raw_box` 旧堆壳（移入与释放之间无分配点），`σ(raw_box) = Moved`；
  3. 旧壳恰好释放一次，结果类型为 `shared AppConfig`（去掉一层 `heap`）。
* **适用条文**：`core/02 §2.2.1` 第 3 条。
* **结论**：✅。

### S24　`new heap own raw_box` 重复装盒拦截（`E0306`）
```jenny fragment
var raw_box: heap AppConfig = new heap AppConfig { host: "0.0.0.0" }
val bad: heap AppConfig = new heap own raw_box
```
* **逐语句状态**：操作数已是 `heap AppConfig`，再写 `new heap own raw_box` 报 `E0306_NEW_REDUNDANT_HEAP_BOX`。
* **适用条文**：`core/02 §2.2.1` 第 4 条。
* **结论**：✅。

### S25　`new gc(weak) ...`、`new borrow ...`、`new raw ...` 不可构造拦截（`E0307`）
```jenny fragment
val w = new gc(weak) Node { id: 1 }
```
* **逐语句状态**：语法恢复产生式 `NewHeadRecovery` 捕获后，语义层报 `E0307_NEW_NOT_CONSTRUCTIBLE`。
* **适用条文**：`next/00 §3.3 / 附录 A`、`next/08 §2`。
* **结论**：✅。

### S26　不提供的四种 `dyn`：`gc(weak) dyn`、`arena dyn`、`shared dyn`、`shared(weak) dyn`
```jenny fragment
val a: arena dyn Drawable = ...
val b: shared(mutex) dyn Drawable = ...
```
* **逐语句状态**：全部报 `E0304`；若写成 `struct DynWrap { d: heap dyn Drawable }` 再放入 `arena` 或 `shared`，分别因 `NeedsDrop(heap dyn)` 报 `E0327`、因 `¬Send(heap dyn)` 报 `E0704`，无绕过漏洞。
* **适用条文**：`next/00 §1.7.1`、`next/01 §2.1`。
* **结论**：✅（C-38 已闭合）。

### S27　`gc` 对象持有 `shared(mutex) T`，`shared(mutex) T` 内部无法反向持有 `gc`
```jenny fragment
struct GcNode { shared_counter: shared(mutex) i64 }
```
* **逐语句状态**：`GcNode` 持有 `shared(mutex) i64` 合法（`trace_fn` 不穿透 `shared`，`GcNode` 析构时 `strong_rc--`）；反向因 `Send` 否定被 `E0704` 静态封死，故不可能形成跨 `gc ↔ shared` 的不可回收强引用环。
* **适用条文**：`core/00 §4.1`、`next/02 §5.1`。
* **结论**：✅。

### S28　`raw U` 在阶段 1–3 中的边界：矩阵阶段 4 指针与 `Send` / 错误载荷拦截
```jenny fragment
pub error BadFfiErr { Ptr(raw u8) }
```
* **逐语句状态**：`raw u8` 为 `¬Send ∧ ¬Sync`（`next/02 §5.1` 第 4 行），进入错误载荷报 `E0217`，进入 `shared` 载荷报 `E0704`；组合矩阵中 `raw × 容器 / fn / T?` 明确标为 `【阶段 4】next/06`，与门禁 2 豁免条款一致。
* **适用条文**：`core/00 §4.1`、`next/00 §1.7.1`、`next/02 §5.1`。
* **结论**：✅（C-40、C-41 已闭合）。
