# 分卷 16 评审：词法根句柄与跨堆裸指针 (`Jenny-Immix` Review 1)

> **评审对象**：[`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（2026-10-20 修订，`v2.0-gc-arch`）
> **对照**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md) §6.4–§6.5
> * [`../specs/07_concurrency_and_fiber.md`](../specs/07_concurrency_and_fiber.md) §1
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md) §3.4、§4.3 法则 5、§8 `JnGcHeader` 行
>
> **评审日期**：2026-10-20
> **评审结论**：把“`^A` 不可能拥有的内存”当成根、把“`^A` 能够拥有的 `*B` / `Vec<^A>`”当成可追踪边，这条分界是对的，跨堆环不再靠 `root_rc` 把自己钉活。现行文本还不能按字面实现。复合根被写成 C 栈地址，和无栈可搬迁帧冲突；Arena / `static` 上的 `ContainsManaged` 容器没有追踪登记，却又被同一条写屏障标成 `HEAP_ESCAPED`；疏散排在标记之后，却没有第二次从复合根出发的回写。这三处会漏回收或留下旧地址。本评审不改规范。

---

## 1. 应当保留的分界

旧模型把原生堆 `*T` 和 `Vec<^T>` 都当成外部根，元素槽里放 `JnGcHandle` 并 `root_rc++`。`^A` 一旦拥有这样的容器，容器里的槽又指回 `^A`，`root_rc` 永远降不到 0，环就退不出 `active_head`。

现行分界把根收窄到 `^A` 拥有不了的三类内存：调用栈、`*in(...)` Arena、`static`。`^A` 的字段、`*B` 的字段、能被 `^A` 装进去的 `Vec<^U>` 缓冲区改存 8 字节 Immix 载荷地址，不增减 `root_rc`，由 `trace_fn` 穿透。栈上的 `Vec<^U>` / `*Box` 另挂 `JnGcCompositeRoot`，收集从 `active_head` 和这条链表出发。环上的 `^A` 在栈句柄释放后只剩 `HEAP_ESCAPED`，下次收集标记不到，`finalize_fn` 再 `free` 那块原生缓冲区。这个方向和 §1.3 对 `heap_rc` 的四条否定是一致的：入图之后本来就要做可达性追踪，边上再维护计数不能区分活树内部节点和死环。

以下不变量应原样留下：

* 一个对象最多一个 `handle_idx`。`jn_gc_handle_acquire_raw` 有槽则 `root_rc++`，无槽才新开。疏散只改这一个槽。
* 四个提升点仍是：绑定局部、`if` / `guard` 的 `is some(...)`、`return`、以及 `effects [AllocGC]` 调用的接收者或实参。无 `AllocGC` 的纯函数继续传裸指针。
* `HEAP_ESCAPED` 只置位、不在摘链时清除。
* 借用传参 `foo(x)` / `foo(mut x)` 为 0 次 `root_rc` 加减。含 `AllocGC` 的被调函数收 `JnGcHandle`，纯函数收 `Node* __restrict`。
* 句柄池继续是 `pages[1024] × 4096` 的非搬迁页表，定位走 `jn_gc_slot`。
* 堆是 OS 线程或 `StrandSerial` 域私有的，`root_rc` 非原子。含 `var` 字段的 `^T` 保持 `!Send`（`E0704`）。
* 疏散对存活对象做 `memcpy`。对象内的 `String` 按 16 字节原样搬走，不 `jn_str_retain`，旧地址不跑 `finalize_fn`。`trace_fn` 不把 `String` 的内部指针当成 Immix 边。
* `visit` 的槽位必须是 Immix 对象指针。`*B` 本体在 `malloc` 堆上，前面没有 `JnGcHeader`，不能对 `*B` 这个地址调用 `jn_gc_mark_object`。
* `E0213` 继续禁止带 `IO` / `Fs` / `Net` / `Process` / `Sync` 的 `drop` 进入 `^T`。`E0208` 继续禁止从 `^T` 里 `own` 移出 `*U`。

---

## 2. 按现行条文实现会漏根或用到旧地址的三处

### 2.1 复合根挂在 C 栈上，帧却是可搬迁的无栈状态机

§3.1 操作 1 把登记写成当前 C 栈帧上的内联节点：

```c
JnGcCompositeRoot __root_v = { &v, Vec_gc_ptr_trace, g_handle_pool.composite_roots };
g_handle_pool.composite_roots = &__root_v;
```

`var_addr` 是 `&v`。分卷 07 §1 的异步函数在 `.await` 处把仍活跃的局部变量打包进 `<Fn>_Frame`，并且该帧是免 `Pin` 的可搬迁对象。挂起之后原来的 C 槽不再持有这个 `Vec`，worker 的 C 栈会去跑别的续体。下一次收集若还沿着 `__root_v` 读 `var_addr`，读到的是已经复用的栈内存。

```jenny
pub fn collect(mut sync: SyncContext) -> i64 ! effects [Async, AllocGC] {
    var kids = Vec<^Node>.with_capacity(8)!
    kids.push(^Node { id: 1, next: none })!
    sync.checkpoint().await
    return kids.len()
}
```

`kids` 越过挂起点，必须住在续体帧里。续体帧可以搬家；`StrandSerial` 还允许同一逻辑域在另一条 OS 线程上恢复。复合根若仍串在挂起前那条线程的 `composite_roots` 上，恢复线程的收集看不到这棵 `Vec`，原线程的收集又会追踪一块已失效的栈地址。

直接 `^T` 局部变量没有这个问题：槽里存的是 32 位索引，搬迁对象只改 `slot.obj_ptr`，索引跟着帧走仍然有效。复合根存的是地址，两条路不能混用。

登记节点应满足三条：

1. 节点的存储和 `var_addr` 跟变量的真实宿主走。同步帧用 C 栈；跨 `.await` 的变量改挂在续体帧里，帧搬家时改写 `var_addr`。
2. 挂起时节点留在所属堆域的链表上，恢复到另一线程前必须仍属于同一个 `StrandSerial` 堆域。`WorkStealing` 上不允许携带 `ContainsManaged` 局部变量，和含 `var` 字段的 `^T` 一样视为 `!Send`。
3. `ACTION_CANCEL` 释放该挂起点的帧时，先摘掉帧上的复合根，再 `free` 缓冲区。分卷 07 现在只写了取消路径上的 `*T` 与 `@scoped`。

### 2.2 Arena 与 `static` 被写成根，又被写成不计数的堆边

§1 断言 Arena 与 `static` 是单向根，因为 `E0209` 禁止把 Arena 指针放进 `^A`。操作 2 也写了：存入 `*in(arena)` 要 `jn_gc_handle_retain`。同一份文本的操作 3 又规定一切 `vec.push(child)` 都写裸指针、置 `HEAP_ESCAPED`、不碰 `root_rc`。下面这个对象两边都靠不上：

```jenny
pub fn leak_in_arena() -> void ! MemError {
    var arena = BumpArena.with_capacity(4096)!
    var doc = *in(arena) Doc { tags: Vec<^Node>.in_arena(mut arena, 8)! }
    doc.tags.push(^Node { id: 1, next: none })!
    return
}
```

若 `push` 走操作 3，元素是裸指针且 `HEAP_ESCAPED = 1`。栈句柄在语句末尾 `release` 时因为粘性位不会当场释放。Arena 本身不在 `composite_roots` 上，收集也走不到 `doc.tags`。对象既不会被快路径收掉，也不会被追踪收掉。

`static registry: Vec<^Node>` 同样没有作用域可挂 C 栈节点。操作 2 的 `JN_GC_HANDLE_IMMORTAL` 只覆盖直接 `^T` 静态根。

能被 `^A` 拥有的缓冲区（`^A` 的字段、原生堆 `*B`、全局堆上的 `Vec` / `HashMap`）用裸指针加 `trace_fn`。不可能被 `^A` 拥有的宿主继续用句柄：`*in(arena)` 字段、Arena 内的容器元素、`static` 直接根，`push` / 赋值走 `root_rc++`，宿主销毁时逐槽 `release`。栈上的 `Vec<^U>` 是第三条路：裸指针加复合根，因为它稍后可以被 `own` 进 `^A`。一个 `push` 不能同时表示这三条。

`JN_GC_HANDLE_IMMORTAL` 现在是句柄值上的 `0x80000000`。页表定位是 `h >> 12`。这个位若留在索引里，`jn_gc_slot` 会走到错误的页。永生应当是槽位上的单独标志，索引进 `jn_gc_slot` 之前要掩掉。

### 2.3 标记和搬迁分成两个阶段，第二阶段没有再走复合根

§4 的顺序是：阶段一标记，阶段三再 `memcpy` 到 `new_addr`，然后“通过 `visit` 刷新 `^A` / `*B` / `Vec` 里的裸指针”。阶段一的 `visit` 若只负责把行标成存活，阶段三的 `memcpy` 不会自动改写已经扫过的槽。

直接栈句柄是安全的：搬迁后写 `pages[h].obj_ptr` 即可。新设计把裸指针放进了三处句柄覆盖不到的内存：栈上 `Vec` 的缓冲区、`*B` 的字段、`^A` 字段里的 `Vec` 缓冲区。这三处在标记时已经被读过。搬迁若发生在标记之后，必须从 `active_head` 和 `composite_roots` 再走一遍 `trace_fn`，在 `visit` 里把已转发的槽改成 `new_addr`。

旧对象上要留下转发地址，直到这次回写结束。`JN_GC_FLAG_FORWARDED` 只有标志位，正文没有写旧载荷的哪个字存放 `new_addr`。回写完成前不能把源行重新交给碰撞分配。

`visit` 本身应只做“标记或改写，然后压入 `MarkStack`”。阶段一的示例在种子循环里直接调用 `trace_fn`。若 `trace_fn` 在 C 栈上递归追完整张图，一条长链表会把收集器自己的栈打满。

---

## 3. `vec.push` 已经是入图，快路径条文还在说它不是

操作 3 和 §3.3 把 `vec.push(b)`、`box_b.owner = b` 和 `a.next = b` 定成同一时刻：置粘性位、写裸指针、不增加 `root_rc`。§1.3 第 4 条和 §3.2 的收益段仍写：只用栈变量传给几个函数、没有塞进复杂图的对象，在最后一个栈变量离开时 100% 当场 `finalize` 并释放。

`push` 之后这个承诺不再成立：

```jenny
pub fn batch() -> void {
    var v = Vec<^Node>.with_capacity(1000)!
    for i in 0..1000 {
        val n = ^Node { id: i, buf: *Buffer.with_capacity(1_000_000)! }
        v.push(n)!
        // n 的句柄在本轮迭代结束时 release
        // HEAP_ESCAPED 已是 1，1MB 的 *Buffer 不会在这里 finalize
    }
    v.drop() // 条文要求 O(1) free(buf)，不跑元素的 finalize_fn
}
```

`v.drop()` 之后这些 `^Node` 不可达，但要等下一次水位线收集才跑 `finalize_fn`。水位线最终会因为死对象占着行而被触发，所以这不是无界泄漏。它改变的是释放时机：`*Buffer` 和 `String` 的释放从“容器析构”推迟到“下一次 `jn_immix_collect`”。§3.2 的“完全不产生 GC 垃圾”只对从未执行过操作 3 的直接 `^T` 成立。收益段应按这个边界改写。

`Vec<^T>.drop` 的 $O(1)$ `free(buf)` 可以保留，作为这条推迟的明确代价。环的正确性依赖它：缓冲区里的裸指针没有对应的 `root_rc`，不能在 `drop` 里按句柄逐个 `release`。

还有一个次序要写进操作 3。`v.push(own n)` 或临时对象 `v.push(^Node { ... })!` 会在语句末尾 `release` 源句柄。粘性位必须先于这次 `release` 置上。若先减到 `root_rc == 0` 再置位，快路径会先 `free` 对象，槽里留下悬垂裸指针。

---

## 4. 复合根链表只能按后进先出摘除

操作 1 的摘除是 `composite_roots = __root_v.prev`。这只有在 `__root_v` 仍是链表头时才成立。嵌套作用域的正常退出满足这个次序。下面两种情况不满足：

* 内层还活着时提前 `v.drop()` 外层那个 `ContainsManaged` 变量。按 `prev` 摘外层节点会把内层根一起从链表上剪掉，内层对象在随后的收集里不可达。
* 提前 `drop` 之后、作用域结束之前发生了 `AllocGC`。节点若还指向已经 `free` 的缓冲区，阶段一会沿着失效的 `ptr` 追踪。

同步帧上的协议应写成：

1. 声明时头插。`return`、`?`、`break`、`continue` 和块结束只摘表头，并且只摘属于这条边的那一个节点。
2. 中途 `own` 移走或 `.drop()` 时把栈槽清成空值（`ptr == null`），节点留到作用域出口再按后进先出摘下。`trace_fn` 看见空指针立即返回。
3. 覆写 `v = rhs` 期间，右值求值结束之前复合根仍追踪旧值。右值里的分配因此仍能标记旧缓冲区里的对象。

---

## 5. 追踪闭包还没有盖住所有能形成环的容器

`GcTrace` 的正文把穿透写成 `*B` 与 `Vec<^U>`。下面几种宿主若仍按旧规则在内部 `root_rc++`，`^A` 装进它们之后，环会重新钉在 `active_head` 上；若改成裸指针但又没有对应的 `trace_fn`，收集会把仍被容器指着的对象当成白对象。

| 宿主 | 要补上的行为 |
| :--- | :--- |
| `HashMap<K, ^V>`、`BTree`、任何标准库里存 `^U` 的容器 | 与 `Vec` 同一谓词 `ContainsManaged`。栈上的值挂复合根；被 `^A` 拥有时由外层 `trace_fn` 穿透。 |
| `Vec<Vec<^Node>>`、`struct Bag { items: Vec<^Node> }` | `trace_fn` 按元素类型递归。元素本身是 `^U` 时才 `visit` 那个槽；元素是另一个容器时对元素调用它的 `trace_fn`。把内层 `Vec` 的三个字当成 Immix 对象指针会读错头。 |
| 带标签的 `enum` / 多变体 | 先读判别式，只追踪当前变体里的 `^U`。`^T?` 的空位是 `0x0`，`visit` 跳过空指针。 |
| `*B == null` | `BoxB_trace` 先判断空指针。操作 1 只写了被移走的栈槽。 |

写屏障的位置同样不止 `push`。`set`、下标赋值、`mem::replace` 以及构造字面量里的字段初始化，都要先置 `HEAP_ESCAPED` 再写裸指针。漏一处存储，对象会在源句柄释放时被快路径收掉，容器里留下悬垂地址。

---

## 6. 和分卷 01、形式化规范还不一致的四处

1. **定理 3 的根条件写窄了。** 分卷 01 §6.5 仍写：之后还会被解引用的对象必然 `root_rc >= 1`。只从栈上 `Vec<^Node>` 可达的对象可以是 `root_rc == 0 && HEAP_ESCAPED == 1`，由复合根保住。定理应改成：可达对象要么挂在 `root_rc > 0` 的槽上，要么从 `composite_roots` 或某个这样的槽出发、经 `trace_fn` 可达。
2. **形式化规范 §8 的 `JnGcHeader` 行仍写外部 `*T` 持有 `JnGcHandle`。** 分卷 16 已经让 `*B` 内部的 `^U` 变成裸指针。这一行应改成与 §1 的表相同的三态：直接 `^T` 根是句柄，可被 `^A` 拥有的容器内部是裸指针，Arena / `static` 宿主是句柄。
3. **分卷 01 §5.2.4 仍要求 Arena 里的 `Vec<^Widget>` 在销毁时按 `[0..len)` 逐个 `T_drop`。** 形式化规范 §3.4 的 `NeedsDrop` 注记已经改成“销毁 `Vec<^U>` 时直接释放缓冲区”。Arena 容器若按 §2.2 保持句柄，逐槽 `release` 是对的，那不是裸指针上的 `T_drop`。两句需要合成一句，否则同一容器会被释放两次，或者对裸指针调用句柄释放。
4. **规范性 C 使用了不存在的 `g_handle_pool.slots`。** `jn_gc_handle_release`、`jn_gc_seed_roots_from_pool` 和疏散回写三处都是 `slots[h]`。§2.1 的结构体只有 `pages[]`，合法定位是 `jn_gc_slot(h)`。按示例直译无法编译，页表外的访问会在收集时读错槽。

§4.1 的“阶段一 $< 100\text{ns}$”也和同节代码不符。种子循环对每个复合根调用 `trace_fn`，一个很长的 `Vec<^Node>` 会在这一步走完元素。10,000 个挂起续体若各有一个复合根，链表本身也不是常数时间。复杂度是活跃句柄数加上复合根数，再加上从这些根第一次碰到的边；常数时间只属于“不把元素遍历算进阶段一”的那种写法。

---

## 7. 和 `E0215` 的交界要单独写一句

形式化规范 §4.3 法则 5 禁止从 `GcTrace` 源创建 `IsView`。`Vec<^Node>` 传递性含有 `^U`，因此 `GcTrace` 为真。按字面执行，栈上的 `kids.as_slice()` 和按视图迭代也会被 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN` 拒绝。

这条禁令要挡住的是落在 Immix 对象内部的字节：`gc_obj.items.as_slice()`、`gc_obj.title.as_str()`，以及另一别名 `val b = a` 绕过冻结。栈上容器的元素槽若只是句柄或裸对象指针，切片指的是容器缓冲区，不是 Immix 载荷内部。分卷 16 应写明这种切片是否合法。若合法，`E0215` 的谓词应限定为“视图字节位于 Immix 对象或该对象的 SSO 字段之内”。若有意禁止，就给出不经过 `[]^Node` 的迭代写法，避免标准库容器无法被遍历。

---

## 8. 本评审没有改动的文件

未修改分卷 16、分卷 01、分卷 07 和形式化规范。§1 的分界、1:1 `handle_idx`、四个提升点和 `String` 的按位搬迁可以保持。§2 至 §6 是按现行文字实现之前要先改的条文。
