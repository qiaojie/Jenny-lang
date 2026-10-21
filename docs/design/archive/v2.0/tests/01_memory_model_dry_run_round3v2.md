# 纸面推演 01（第三轮）：修正后内存模型的完备性与安全性

> **推演日期**：2026-10-20
> **基线**：`3d3d051`（`docs(spec): resolve all 13 findings from 2-round review of Module 16 Immix GC & hybrid root architecture`）之后的现行正文。
> **对照规范**：
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 §3.4、§4.1、§4.2、§4.4）
> * [`../specs/05_errors_and_effects.md`](../specs/05_errors_and_effects.md)（分卷 05，错误载荷与 `AllocGC`）
> * [`../specs/07_concurrency_and_fiber.md`](../specs/07_concurrency_and_fiber.md)（分卷 07，`E0704`）
>

---

## 0. 结论

| 编号 | 场景 | 严重度 | 现行正文的状态 | 失败形态 |
| :--- | :--- | :---: | :--- | :--- |
| **R3-GAP-1** | `arena.reset()` 上 `cleanup_head` 与 `gc_trace_head` 的次序 | 高 | 三份规范各写一段，次序相反或漏掉其中一条链 | 收集器追踪已 `free` 的缓冲区，或 Spill 出去的原生缓冲泄漏 |
| **R3-GAP-2** | `var v: Vec<^Node>; v = f(own v)` 的复合根 | 高 | `own v` 允许摘除根；三步覆写只保证不二次 `drop`，没有写回后重新挂接 | 写回后的缓冲区不再被追踪，下一次收集把仍在使用的 `^Node` 当成白对象 |
| **R3-GAP-4** | 裸指针穿过 `AllocGC` 安全点 | 高 | 分卷 16 是三档 ABI；形式化 §4.1 与分卷 01 §6.4 写的是「直接调用一律裸指针」；分卷 01 §3 又写「一律 8 字节句柄」 | 跨模块 ABI 对不齐；按形式化那一档实现时，被调函数里的形参在疏散后悬垂。字段方法同样没有「安全点后重装载」 |
| **R3-GAP-6** | `*B` 长链上的 `trace_fn` | 中 | `^U` 边压入 `MarkStack`；`*B` 与嵌套容器仍直接递归调用 `trace_fn`。同节写着「绝不会在 C 栈上无界递归」 | 合法的深 `*Box` 链在收集期间打爆 C 栈 |
| **R3-GAP-7** | 错误载荷里的 `^T` | 高 | 分卷 01 允许载荷携带 `^T` 并由 `drop_payload_fn` 释放；分卷 16 的字段一律降成裸指针；分卷 05 把 Tier-3 句柄写成 8 字节。`ErrorPayloadScratch` 不在四类复合根里 | 按操作 3 降级后，在途错误指向的对象不在任何根上，捕获点读到已回收对象 |

---

## 2. R3-GAP-1：Arena 重置时两条链的次序

### 场景

```jenny
fn spill_and_reset() effects [AllocGC] {
    var arena = BumpArena.new()
    var v = Vec::<^Node>.new_in(arena)
    v.push(own ^Node { id: 1, next: none })
    // 再在同一 Arena 末尾分配别的对象，迫使 v 的缓冲区 Spill 到系统堆
    val blocker = *in(arena) i64 { 0 }
    v.push(own ^Node { id: 2, next: none })
    arena.reset()
}
```

`v` 的头和 `JnArenaGcTraceNode` 在 Arena 里，元素数组在系统堆。元素是裸指针，保活只靠 `gc_trace_head`。Spill 缓冲的 `free` 登记在 `cleanup_head`。

### 三处句子

| 位置 | 写的次序 |
| :--- | :--- |
| 分卷 16 §3.1 宿主 3 | `reset` / `drop` 时先从 `composite_roots` 摘除，再整块回拨。没有提到 `cleanup_head` |
| 形式化 §4.4 | 先逆序执行 `cleanup_head`，再把 `gc_trace_head` 清零并从 `composite_roots` 摘除 |
| 分卷 01 §5.2 与 §6.4 | 清理链负责释放 Spill 缓冲；追踪链在重置时 `$O(1)$` 摘除。两句没有放在同一次操作的时间线上 |

### 推演

按形式化的次序：`cleanup_head` 先 `free(v.buf)`。此时 Arena 的复合根还在。若同一次逆序清理里，更早登记的用户 `drop` 或后续回调进入了带 `AllocGC` 的函数，收集器会顺着 `gc_trace_head` 读取已经 `free` 的数组。

按分卷 16 的句子字面执行：复合根先摘掉，然后整块回拨。Spill 出去的 `malloc` 块不在 Arena 地址范围内，没人 `free`。`^Node` 因为不再可达，下次收集会当白对象终结，原生数组本身泄漏。

安全的单次序是：

1. 先从 `composite_roots` 摘掉 Arena 的复合根，并把 `gc_trace_head` 置 `NULL`。节点本身仍留在 Arena 内存里，只是收集器再也走不到它。
2. 再逆序跑 `cleanup_head`（释放 Spill 缓冲、`String`、`*B`）。这一步不得调用 `jn_immix_collect`，也不得进入 `effects [AllocGC]`。
3. 最后回拨或释放 Arena。追踪节点和清理节点随 Arena 一起消失。

第 1 步之后，只从该 Arena 可达的 `^Node` 变成白对象，由下一次水位线收集终结。这与「`Vec<^U>.drop` 不逐元素释放句柄」一致。`cleanup` 若在摘除之前跑，收集器与 `free(buf)` 会碰到同一块内存。

---

## 3. R3-GAP-2：复合根在 `own` 写回时被摘掉

### 场景

```jenny
fn identity(own v: Vec<^Node>) -> Vec<^Node> {
    return v
}

fn reuse() effects [AllocGC] {
    var v = Vec::<^Node>.new()
    v.push(own ^Node { id: 1, next: none })
    v = identity(own v)
    let _ = v.get(0)!
}
```

`v` 满足 `ContainsManaged`。声明时 `jn_gc_link_composite_root(&__root_v, &v, Vec_trace)`。元素是裸指针，存活取决于这条根还在不在。

### 现行规则

分卷 16 §3.1 对同一个局部变量写了两句：

* `v.drop()` 或 `own v`：把 `v.buf` 清零，**或**调用 `jn_gc_unlink_composite_root`。
* 覆写 `v = rhs`：右值求值结束后才清零并析构旧缓冲，求值期间旧缓冲仍受追踪。

分卷 01 §6.4 把这句收成「`own v` 任意摘除，以及三步安全覆写」。形式化 §4.2 的三步协议只约束 `drop` 是否执行：右值已经把左值标成 `Moved` 时跳过第 2 步，第 3 步把新值写回并标 `Alive`。三步协议没有复合根。

### 推演

`v = identity(own v)` 的第 1 步就是 `own v`。若实现选择「`own` 即摘除」：

1. `__root_v` 离开 `composite_roots`，缓冲所有权进入 `identity` 的形参。形参作为另一个局部复合根，调用期间对象仍可达。
2. 第 2 步看见 `Moved`，不 `drop`。这一步是对的，避免了二次 `free`。
3. 第 3 步把返回的 `Vec` 写回 `v` 的栈槽。没有任何句子要求重新 `jn_gc_link_composite_root`。
4. 此后 `v` 在源码里是 `Alive`，用户可以 `get(0)`。下一次 `jn_immix_collect` 的种子阶段看不到这只缓冲区。元素是 `HEAP_ESCAPED` 的裸指针，被当成白对象终结。`get` 读到已回收的 `^Node`。

`consume(own v)` 这种不再写回的移交，摘除是对的。会写回同一地址的移交，根必须仍绑在这个地址上，或者第 3 步在下一个安全点之前重新挂接。

与「求值期间旧缓冲仍受追踪」也需要划开：右值就是 `own v` 时，调用期间缓冲已经属于形参，调用方的根应当暂时看不到这块缓冲（把 `var_addr` 或 `buf` 置空，根节点留在链表上）。形参自己的复合根负责这段时间。返回后把新 `buf` 写回仍挂接着的那个节点。若调用方的根在整个调用期间继续追踪同一 `buf`，形参里的 `push` 一旦 `realloc`，调用方会追踪已经 `free` 的旧缓冲。

`?`、`break`、`continue` 若走的是与 `v.drop()` 相同的合成析构，摘除已经包含在内。分卷 16 的直接句柄段落点了 `?`，复合根段落只点了 `drop` 与 `own`。写回路径补上之后，把这三条出口边一并写进复合根段落即可。

---

## 5. R3-GAP-4：裸指针穿过安全点

安全点会搬走 Immix 对象，并只更新「收集器看得到的槽」：句柄池里的 `obj_ptr`，以及从根出发 `visit` 到的字段槽。已经装进寄存器或 C 局部变量的裸地址不会被更新。收集结束后阶段三归还源块，这条裸地址变成悬垂指针。

### 5.1 直接调用的三套 ABI

```jenny
fn bump(n: ^Node) -> i64 effects [AllocGC] {
    let _ = ^Node { id: n.id + 1, next: none }   // 可能触发收集并疏散 n
    return n.id
}

fn caller() -> i64 effects [AllocGC] {
    val n = ^Node { id: 1, next: none }
    return bump(n)
}
```

| 文档 | 默认借用 `n: ^Node` 的传递物 |
| :--- | :--- |
| 分卷 16 操作 2 | 直接调用且被调函数含 `AllocGC`：4 字节 `JnGcHandle`，0 次 `root_rc` 加减。直接调用且整个被调子图不含 `AllocGC`：8 字节裸指针。间接调用 / `dyn` / 热更新：4 字节句柄 |
| 形式化 §4.1 第 1 行 | 直接调用一律 8 字节裸对象地址。只有间接调用、`dyn` 与热更新传 4 字节句柄。没有 `AllocGC` 这一档 |
| 分卷 01 §3 参数表 | 一切 `x: ^T` 传「8 字节托管句柄」。`JnGcHandle` 在分卷 16 是 `uint32_t` |
| 分卷 01 §6.4 | 与形式化相同：普通直接借用 0 次 RC，只把间接调用单独收成 4 字节句柄 |

按分卷 16，`caller` 把句柄交给 `bump`。疏散时 `jn_gc_slot(h)->obj_ptr` 被更新，`n.id` 重新装载，场景成立。

按形式化 §4.1，`bump` 收到的是调用点当时的 `Node*`。`caller` 的句柄槽会被收集器更新，`bump` 栈上的那份裸指针不会。`return n.id` 读的是已归还的源块。

按分卷 01 §3，所有调用都传 8 字节句柄。这与分卷 16 的 4 字节句柄、也与一档裸指针都对不上。`.jni` 独立编译时，调用方与被调方若各按一份规范发调用约定，参数槽宽度就不一致。

`mut n: ^Node` 在形式化 §4.1 只写了「原地修改并触发写屏障」，没有写清传的是句柄还是对象地址。含 `AllocGC` 的 `mut` 直接调用与只读直接调用是同一类问题。

建议三份规范改成同一句：采用分卷 16 的三档。句柄宽度固定为 4 字节。一档裸指针的前提是分卷 05 的调用链保证（被调子图没有 `AllocGC` 安全点）。`mut` 与只读共用这三档。

### 5.2 从句柄导出的字段地址

```jenny
fn link(mut a: ^Node) -> void effects [AllocGC] {
    a.next = ^Node { id: 2, next: none }
}
```

右值会分配，也可能收集。若降低时先把 `a` 装成 `Node* a_raw`，再求值右值，存储 `a_raw->next` 写进旧地址。写屏障片段（先置 `HEAP_ESCAPED`，再 `*slot = child_raw`）没有要求这个 `slot` 是在右值求值**之后**从句柄重新装载的。

字段上的方法更直接：

```jenny
pub struct Graph {
    pub kids: Vec<^Node>
}

fn add(mut self: ^Graph, own n: ^Node) -> void effects [AllocGC] {
    self.kids.push(own n)
}
```

`Vec<^Node>` 是 `UniqueMove`。`E0216` 禁止对 `^T` 的字段做 `mut` 借用传参，也禁止把内部 `UniqueMove` 字段借出去。按这句，`self.kids.push` 在类型检查阶段就被拒绝，包括写在 `mut ^self` 方法体内的调用。分卷 16 操作 3 又把 `vec.push` 规定为 `^A` 内部同样要执行的写屏障，索引式 `for` 的例子也写了 `b.items.push(...)`。

两种读法都推不完：

* 若 `E0216` 覆盖一切字段方法，则 `^Node { kids: Vec<^Node> }` 只能在构造时装入容器，之后不能 `push` / `insert`。收集器的跨堆容器边没有对应的合法写操作。
* 若语句内的 `push` 应当合法，则 `push` 不能收下「`Vec` 头的裸指针」再跨过自己内部的安全点。父对象一旦疏散，这个头就跟着搬走。

建议把两件事写成一条不变量，并收窄 `E0216` 的命中范围：

* 从句柄装载出的裸地址，以及从这个地址再导出的字段地址，活跃区间内不得有 `AllocGC` 安全点。安全点之后从句柄或已刷新的父槽重新装载。
* `a.next = child` 与 `self.kids.push(own n)` 是父句柄上的内部写入：调用约定是句柄加字段偏移，`push` 每次分配返回后重算 `Vec` 头的地址。
* `E0216` 继续拒绝把该字段绑定成一个能活过语句的独立 `mut` 局部，或传给会把字段地址存下来的函数。

一档函数内部没有安全点，整次调用持有裸指针仍然成立。这与 §1 第 9 条是同一条不变量的两侧。

---

## 7. R3-GAP-6：`trace_fn` 沿 `*B` 递归

### 场景

```jenny
pub struct BoxNode {
    pub next: *BoxNode?
    pub gc: ^Node?
}

fn chain(n: i64) -> *BoxNode effects [AllocNative, AllocGC] {
    var head = *BoxNode { next: none, gc: ^Node { id: 0, next: none } }
    var i: i64 = 1
    while i < n {
        head = *BoxNode { next: head, gc: ^Node { id: i, next: none } }
        i += 1
    }
    return head
}
```

`head` 是栈上的 `*BoxNode`，满足 `ContainsManaged`，因此有一条复合根。收集开始时种子循环调用 `BoxNode_trace(head, visit)`。

### 现行规则

分卷 16 §3.4：`^U` 槽位交给 `visit`，由 `visit` 压入 `MarkStack` 后返回。`*B` 则是「调用 `B_trace(self->b, visit)`」。嵌套容器是「对元素递归调用 `ElemType_trace`」。

§4.1 又写：待深入追踪的 `^U` 子节点都进 `MarkStack`，阶段一绝不会在 C 调用栈上无界递归。

### 推演

`^U` 那一半与这句一致：`visit` 压栈即返回，真正的 `Node_trace` 在排水循环里执行。

`*B` 那一半不一致。`BoxNode_trace` 在 C 栈上调用 `next` 的 `BoxNode_trace`。链有多深，C 栈就有多深。这只链表是合法的 Jenny 值，深度由输入决定，不是由类型嵌套深度决定。种子阶段与排水阶段都会走到它：排水时一个 `^Node` 的字段若持有这只链，`trace_fn` 同样递归进入。

`Vec<Vec<^Node>>` 的递归深度等于类型嵌套层数，一般很小。数据型风险在 `*B` 链，以及运行期才能知道深度的结构，不在定长的类型嵌套。

`^U` 边已经证明工作栈够用。把 `*B` 与 `ElemType_trace` 也改成压入 `{ptr, type_idx}` 后立即返回，§4.1 那句就与 §3.4 一致。同时写明 `trace_fn` 与 `visit` 不分配本域托管对象、不摘除 `composite_roots`；疏散分配失败时现行代码已经退回原地标记，这条应保持为不重入收集。

---

## 8. R3-GAP-7：错误载荷里的托管引用

### 场景

```jenny
pub error Diag {
    Hold { node: ^Node, note: String }     // ^Node 字段 + 16B String，落入 Tier 2
}

fn raise_it() -> i64 ! Diag effects [AllocGC] {
    val n = ^Node { id: 7, next: none }
    raise Diag.Hold { node: n, note: "boom" }
}

fn catch_it() -> i64 effects [AllocGC] {
    val r = raise_it()
    if r is err(e) {
        let _ = ^Node { id: 0, next: none }   // 捕获之后、读取载荷之前发生收集
        if e is Diag.Hold { node, note } {
            return node.id + note.len()
        }
    }
    return 0
}
```

### 现行规则

* 分卷 01：`raise` / `?` 按 `own` 移动，0 次 RC 波动；捕获且不再 `raise` 时调用 `drop_payload_fn`，释放载荷里的 `UniqueMove`、`String` 或 `^T`。
* 分卷 05：Tier 2 把结构体 `memcpy` 进纤程的 `ErrorPayloadScratch`。Tier 3 分配 `^PayloadStruct`，`payload: i64`「存放 8 字节托管句柄」。
* 分卷 16：结构体字段里的 `^U` 一律是 8 字节裸指针，写入走操作 3（置 `HEAP_ESCAPED`，源句柄在语句末尾 `release`）。四类复合根没有 `ErrorPayloadScratch`，也没有在途的 16 字节错误值。

`String` 这一半可以推完：`own` 移动进暂存槽，源绑定标 `Moved`，`drop_payload_fn` 释放一次。`¬GcTrace(String)`，暂存槽不必参与 Immix 根枚举。

### 推演

`Hold.node` 若按操作 3 降低：字段里只剩裸指针，词法句柄被 `release`。对象 `HEAP_ESCAPED == 1`，不在 `active_head` 上。暂存槽不是复合根，收集器从两条根通路都看不到 `node`。`catch_it` 里下一次分配触发的收集会终结它，随后 `node.id` 悬垂。`drop_payload_fn` 若再按句柄 `release`，句柄已经不在了。

Tier 3 的外层盒子若在分配时 `root_rc = 1` 并留在 `active_head`，直到 `drop_payload_fn` 才 `release`，则外层对象可达，内部裸指针由该对象的 `trace_fn` 追踪。这一条本身成立。分卷 05 写的「8 字节托管句柄」与 4 字节 `JnGcHandle` 仍然对不上，独立编译时 `payload` 槽里的低 4 字节是索引还是指针，没有定论。

建议：

* 错误载荷中的 `^T` 保持直接句柄，不走操作 3。句柄留在 `active_head`（`root_rc >= 1`）直到 `drop_payload_fn`。暂存槽里存放的是 4 字节索引的零扩展，收集器不必扫描 scratch。
* 含多个 `^T` 字段的 Tier-2 载荷，每个字段各是一个这样的句柄。`memcpy` 是 `own` 移动，只有 `drop_payload_fn` 释放它们。
* Tier-3 外层对象同样是一个活到 `drop_payload_fn` 的直接句柄；其内部字段才使用普通裸指针与 `trace_fn`。分卷 05 的「8 字节」改为「4 字节 `JnGcHandle` 零扩展进 `payload: i64`」。

这样不必增加第五类复合根。前提是载荷字段的降低方式与普通结构体字段不同，这个例外要写进分卷 16 操作 3 与分卷 05 的同一段。

---

## 9. 建议落句

只覆盖上面 7 处。不新编号诊断。`E0215`、`E0216`、`E0704`、`E0204` 的现有含义保留，R3-GAP-4 只收窄 `E0216` 的命中范围。

| 编号 | 建议写进规范的句子 |
| :--- | :--- |
| R3-GAP-1 | `arena.reset()` / `BumpArena_drop`：先摘复合根并清空 `gc_trace_head`，再跑 `cleanup_head`，最后回拨。`cleanup_head` 不得进入 `AllocGC`。分卷 16 补上 `cleanup_head`；形式化 §4.4 改成这个次序 |
| R3-GAP-2 | 复合根绑定的是局部变量的地址。`own` 后若该地址还会被第 3 步写回，根保持挂接，只在求值期间让 `trace_fn` 看不到已移走的 `buf`；写回后同一节点追踪新 `buf`。不再写回的 `own` / `drop` 才摘除。`?`、`break`、`continue` 与 `drop` 使用同一摘除 |
| R3-GAP-4 | 三档 ABI 以分卷 16 为准，句柄 4 字节，`mut` 与只读相同。裸地址不得跨安全点。`^T` 字段上的赋值与 `push`/`insert` 是「句柄 + 偏移」的内部写入；`E0216` 只拒绝把 `UniqueMove` 字段借成独立绑定 |
| R3-GAP-6 | `*B` 与嵌套容器的追踪压入显式工作栈后返回。`trace_fn` 不分配本域对象、不摘根、不重入收集 |
| R3-GAP-7 | 错误载荷里的 `^T` 是活到 `drop_payload_fn` 的直接句柄，不按操作 3 降成裸指针。Tier-3 外层盒子同样是 4 字节句柄 |

---

## 10. 规范修订闭环记录（2026-10-20）

本文检出的全部 5 项跨卷不一致与降级边界问题（`R3-GAP-1`、`R3-GAP-2`、`R3-GAP-4`、`R3-GAP-6`、`R3-GAP-7`）已全量合入正式规范（注：`R3-GAP-3` 与 `R3-GAP-5` 已在前序提交 `90f218f` 中随 `round3` 一并收口）：

1. **`R3-GAP-1`（`BumpArena` 重置/销毁三步严格次序）**：已在 [`16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md) §3.1 宿主 3、[`01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md) §5.2 & §6.4 及 [`JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md) §4.4 统一锁定：**① 先从 `composite_roots` 摘除 `arena.__gc_root` 并置 `gc_trace_head = NULL` $\to$ ② 逆序执行 `cleanup_head`（`E0213` + `in_finalizer` 保证零 `AllocGC`） $\to$ ③ 回拨或释放 Arena 内存块**。
2. **`R3-GAP-2`（局部复合根词法槽位全程驻留与 `own` 原地清零 + 写回自动复联）**：已在分卷 16 §3.1 宿主 1、分卷 01 §6.4 及形式化规范 §4.2 明确：`__root_v` 绑定局部槽位 `&v` 的完整词法生命周期，仅在作用域退出边（`}`/`return`/`?`/`break`/`continue`）或无重赋值的终态 `v.drop()` 处摘除；`own v` 时保留 `__root_v` 挂接并将 `v.buf.ptr = NULL; v.len = 0` 原地置零，使第 3 步写回 `v = __rhs_tmp` 时自动恢复追踪保护。
3. **`R3-GAP-4`（`^T` 三档参数 ABI 对齐、跨安全点禁存裸槽位地址、内嵌容器原地方法 `(self_h, offsetof)` 降级与 `E0216` 收窄）**：已在分卷 16 §3.1 操作 2、分卷 01 §3 & §3.1 & §6.4 及形式化规范 §4.1 & §9 全面对齐 4B `JnGcHandle` 三档传参 ABI（只读与 `mut` 共享），确立 `a.next = rhs` 先求值右值再解引用左值槽位铁律，并明确 `gc_obj.kids.push(own n)` 等内嵌容器原地方法合法。
4. **`R3-GAP-6`（`*B` 与嵌套容器压入显式 `MarkStack` 保证 $O(1)$ C 栈深度）**：已在分卷 16 §3.4.1 & §4.1/§4.2 及形式化规范 §3.4 明确：穿透 `*B` 与嵌套容器统一调用 `jn_gc_mark_stack_push_custom(ptr, trace_fn)` 压入显式堆工作栈后立即返回，且 `trace_fn` 与 `visit` 绝不分配托管对象、不摘除复合根、不重入收集。
5. **`R3-GAP-7`（`pub error` 错误载荷内 `^T` 保持 4B 直接句柄 `JnGcHandle`）**：已在分卷 16 §3.1 操作 3、分卷 01 §6.3 #5 及 [`05_errors_and_effects.md`](../specs/05_errors_and_effects.md) §3.2 明确：Tier-1/Tier-2 错误载荷内的 `^T` 字段以及 Tier-3 外层 `^PayloadStruct` 统一保持为活到 `drop_payload_fn` 的 4B 直接句柄 `JnGcHandle`（零扩展存入 8B 槽位，不按操作 3 降为裸指针，无需将 `ErrorPayloadScratch` 纳入复合根）。
