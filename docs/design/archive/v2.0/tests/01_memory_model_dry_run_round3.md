# 纸面推演 01（第三轮）：`HEAP_STATE` 三态入度、`weak ^T` 代际弱引用与四态 `Shared<T, Mode>` 纳入后的内存模型完备性与安全性推演 (`Memory Model Dry-Run Round 3`)

> **推演背景**：分卷 16 经 [`../review/16_immix_gc_architecture.review2.md`](../review/16_immix_gc_architecture.review2.md) 指出的 13 项问题已全部修订（提交 `3d3d051`），并在此基础上引入三大新机制（提交 `a01c64f` ~ `0c5f361`）：
> 1. **2-bit 堆入度状态机**（`HEAP_NONE / HEAP_UNIQUE / HEAP_SHARED`）单父树当场级联释放；
> 2. **8B 代际弱引用 `weak ^T`**（`JnWeakGcRef { handle_idx, gen }`，`TrivialCopy`，0 弱表扫描）；
> 3. **跨线程四态同步共享句柄 `Shared<T, Mode = ReadOnly>`** 与 `WeakShared`（原生堆原子 RC，100% 脱离 Immix GC）。
>
> **同时分卷 01 §6.4、分卷 07 §5.2、形式化规范 §3.4/§4.3/§9 均已同步。本轮对修订后的完整体系做第三轮交叉压力推演：先核验 13 项修复的落地质量（§1），再将新机制放入 8 个高复杂度场景逐行推演（§2 ~ §5），验证通过项与新增盲点（`R3-GAP-1` ~ `R3-GAP-9`）一并记录。**
> **闭环状态（2026-10-20）**：本轮推演识别的 `R3-GAP-1` ~ `R3-GAP-9` 共 9 项盲点已 100% 完成规范修订闭环（其中 `R3-GAP-1` 确立模块级 `static` 显式线程模型分流：全局共享 `static` 强制仅允许编译期常量或 `Shared<T, Mode>`，线程/逻辑堆域私有静态变量显式标为 `@tls static`）。

---

## 0. 推演结论速览

| 类别 | 结果 |
|---|---|
| Review 2 修复核验（13 项） | **13/13 全部落地**，其中 11 项修复质量完好，2 项修复引入了新瑕疵（见 `R3-GAP-2`、`R3-GAP-5`） |
| 新机制正确性推演（场景 2.1 ~ 2.4、3.1 ~ 3.2） | ✅ DOM 双向树级联释放、`upgrade` 与父槽覆写交互、单趟标记-疏散自愈刷新、跨堆环回收等 **6 组场景全部推演通过**，设计自洽 |
| 新增盲点 | 🔴 3 项（`R3-GAP-1` 静态根跨线程域混淆、`R3-GAP-2` 续体帧搬迁断链、`R3-GAP-3` 终结期 `AllocGC` 重入双释放）；🟠 2 项；🟡 4 项 |

| GAP | 问题 | 严重度 | 一句话修复方向 |
|---|---|---|---|
| **`R3-GAP-1`** | `static g: ^T` 与 `static` 复合根绑定单一堆域却可被任意线程环境访问 | 🔴 致命 (Cross-Domain UAF) | 静态托管根必须声明堆域归属（`strand_local` 语义）或静态禁止非 `Send` 类型的全局 `static` |
| **`R3-GAP-2`** | `<Fn>_Frame` 按值搬移只更新 `var_addr`，内嵌复合根节点的地址变化未修补邻居 `prev/next` | 🔴 致命 (Linked-List UAF) | 帧搬迁时执行双向链表邻接指针原地改嫁（`O(1)`），或改为"摘除-重挂" |
| **`R3-GAP-3`** | 级联释放/GC 清扫期间 `finalize_fn` 若触发 `AllocGC`，半销毁子树会被 GC 误扫后再二次销毁 | 🔴 致命 (Double-Free) | `E0213` 禁用副作用集合增加 `AllocGC`（或运行时设 `in_finalizer` 标志延迟 GC 水位线触发） |
| **`R3-GAP-4`** | `pop` / `remove` / `clear` / `truncate` / 构造字面量字段初始化未列入写屏障与回收触发点 | 🟠 中危 (确定性泄漏) | 枚举全部"槽位移除"操作族并规定各自的当场回收/留待 GC 语义 |
| **`R3-GAP-5`** | 索引式 `for` 脱糖对 `HashMap` / `LruCache` 无整数索引语义，且 `get(i)!` 的 `!` 在非 `!` 函数中无错误通道 | 🟠 中危 (脱糖未定义) | 为非线性容器定义快照键数组脱糖；`get` 改用越界不可达的 `get_unchecked` 变体 |
| **`R3-GAP-6`** | 写屏障按"写入次数"而非"相异槽位数"晋升：自赋值、`swap`、移除再插回产生假性 `HEAP_SHARED` | 🟡 低危 (精度损失) | 屏障增加 `new_raw == old_raw` 短路；文档声明该精度损失为已接受取舍 |
| **`R3-GAP-7`** | `JN_GC_RC_IMMORTAL` 根的 `retain` 无守卫，配对的 `release` 提前返回，计数单调漂移 | 🟡 低危 (计数漂移) | `jn_gc_handle_retain` 增加同样的 `>= IMMORTAL` 短路 |
| **`R3-GAP-8`** | 32 位 `gen` 在同槽位 $2^{32}$ 次销毁后回绕，上古弱引用可验证通过 | 🟡 低危 (理论 ABA) | 明文声明为已接受限制（对标 ECS 代际句柄实践） |
| **`R3-GAP-9`** | 纯 `weak` 复合体（`Vec<weak ^T>`）冗余登记复合根；堆内接收者 `.weak()` 的隐式 `acquire` 语义未写明 | 🟡 低危 (规范含糊) | 复合根登记谓词从 `ContainsManaged` 收紧为 `GcTrace`；操作 4 补第 5 提升点 |

---

## 1. Review 2 修复核验（13/13 落地）

| # | Review 2 发现 | 修复落点 | 核验 |
|---|---|---|---|
| 1 | Arena / `static` 宿主元素表示矛盾 | 操作 1 四类复合根宿主协议（`:198-201`）：Arena 内 `ContainsManaged` 对象挂 `arena.gc_trace_head`，元素统一 8B 裸指针；分卷 01 §5.2 `:180` 已改为 `Vec<^Widget>` 挂追踪链而非逐元素 `T_drop`；`IMMORTAL` 移入 `slot->root_rc`（`JN_GC_RC_IMMORTAL`，`:90`） | ✅ 矛盾闭环 |
| 2 | 续体帧复合根归属 | 操作 1.2 + 分卷 07：帧内嵌 `__frame_gc_root`、状态感知 `<Fn>_Frame_trace`、`ACTION_CANCEL` 先摘根后释放 | ✅ 方向正确，但搬迁协议有洞 → `R3-GAP-2` |
| 3 | 疏散回写通道 | 单趟标记-疏散（§4.2 `jn_gc_visit_slot`）：旧载荷首 8B 存转发地址（`:155`）、入边访问时 $O(1)$ 自愈刷新、源块阶段二结束前不复用 | ✅ 比 Review 建议的双遍回写更优 |
| 4 | `!Send` 限定词 | `:54` 无条件 `!Send`（`E0704`），含 `weak ^T` 与 `ContainsManaged` 复合体 | ✅ |
| 5 | 间接调用传参约定 | 操作 2 第 3 条（`:210`）：`fn` 指针 / `dyn Trait` / 热插拔边界一律传 `JnGcHandle` | ✅ |
| 6 | `E0215` 遍历范式 | §3.4.2 索引式 `for` 脱糖（`:365-379`）+ 分卷 01 `:248` 双范式 | ✅ 但非线性容器未覆盖 → `R3-GAP-5` |
| 7 | `g_handle_pool.slots` | 全部改为 `jn_gc_slot()` / `tls_gc_domain` | ✅ |
| 8 | 形式化规范 §8 `JnGcHeader` 行 | 已重写为三态表述并新增 `Shared` / `weak ^T` 两行 | ✅ |
| 9 | 定理 3 根条件 | 分卷 01 `:379` 改写为"双通路根活性"（句柄根 ∨ 复合根经 `trace_fn` 可达） | ✅ |
| 10 | 写屏障触发点补全 | 操作 3 泛化为"结构体字段赋值或容器元素写入"+ 容器 `realloc` 物理平移豁免（`:219`） | 🟡 删除族与字面量构造未枚举 → `R3-GAP-4` |
| 11 | `trace_fn` 全类型覆盖 | §3.4.1 五条归纳规则（嵌套容器、`enum` 活跃变体、空指针判空、`HashMap` 桶位） | ✅ |
| 12 | LOS 与"100% 可移动" | `:156` LOS 不参与疏散；声明修正为"64KB 块内 100% 零锚定"（`:538`） | ✅ |
| 13 | "阶段一 < 100ns" | `:484` 改为诚实复杂度 $O(\lvert active\_head \rvert + \sum \text{DirectSlots}(r))$ | ✅ |
| + | （Round 2 评审遗留）retain-before-publish | 形式化规范 §3.4 `SharedValue` 公理已补"跨线程/跨通道发布序公理"（含 `jn_shared_retain`） | ✅ |
| + | （Round 2 评审遗留）两份旧推演稿加 `E0215` 语义升级按语 | `round2.md` / `remediation.md` 各 +2 行按语 | ✅ |

---

## 2. 场景组一：`HEAP_STATE` 与 `weak ^T` 正确性推演（通过项）

### 场景 2.1：DOM 双向树整树当场级联释放 ✅

```jenny
pub fn build_and_drop_dom() -> i64 effects [AllocGC, AllocNative] {
    val root = ^DomNode { id: 1, parent: none, children: Vec.new() }
    // root: handle #h1, root_rc = 1, HEAP_NONE
    val child = ^DomNode { id: 2, parent: some(root.weak()), children: Vec.new() }
    // root.weak(): 置 root HAS_WEAK，root 保持 HEAP_NONE（不推进状态机 ✓）
    // child: handle #h2, root_rc = 1, HEAP_NONE
    root.children.push(own child)
    // 写屏障：child HEAP_NONE -> HEAP_UNIQUE；child_h 移交 Vec（own，root_rc 不变，栈变量 Moved）
    // root 仍为 HEAP_NONE（children 是 root 的内部容器，不影响 root 自身入度 ✓）
    return root.children.len()
} // 退出：release(#h1) -> root_rc = 0 且 root 为 HEAP_NONE
  //   -> jn_gc_reclaim_unique_cascade(root)：
  //      trace_fn 发现 children 槽位中 child 为 HEAP_UNIQUE 且 root_rc == 0 -> 压栈
  //      销毁 root（slot #h1: obj_ptr=NULL, gen++（因有 weak）, finalize 释放 Vec 缓冲）
  //      销毁 child（HEAP_UNIQUE 级联；其 parent 是 weak 字段，trace_fn 跳过 ✓）
  // 全程 0 GC 介入，child.parent 的弱引用随 gen++ O(1) 失效 ✓
```

**推演结论**：与分卷 16 `:431-437` 的示例一致，逐步核验通过。关键点：`parent: weak ^DomNode?` 被 `trace_fn` 跳过（`:391`），不推进 `HEAP_STATE`，是无环性定理（`:332-333`）成立的前提。

### 场景 2.2：`upgrade` 复活弱引用后再覆写父槽 ✅

```jenny
val w = child.weak()          // child: HEAP_UNIQUE（父 = root.children[0]），HAS_WEAK 驻留槽 #h2 (root_rc = 0)
// ... root 仍存活 ...
val c2 = w.upgrade()          // gen 匹配、obj_ptr 非空 -> #h2 重新链入 active_head，root_rc = 1
if c2 is some(c) {
    root.children.clear()     // 假设 clear 触发槽位移除回收检查（见 R3-GAP-4）：
                              // child 为 HEAP_UNIQUE 但 root_rc == 1（非 0）-> 不当场回收 ✓ 正确！
} // c 离开作用域：release(#h2) -> root_rc = 0，child 为 HEAP_UNIQUE 非 HEAP_NONE
  //   -> 走 HAS_WEAK 驻留分支，对象保留（但此时全宇宙已无引用 -> 留待下次 GC，安全）
```

**推演结论**：`root_rc == 0` 检查（`:288`）精确防止了"弱复活对象被父槽覆写误杀"。覆写回收条件中 `root_rc == 0` 一项必不可少，推演确认其位置正确。

### 场景 2.3：单趟标记-疏散的转发自愈 ✅

设 `a.next = b`、`c.ref = b`（b 因此 `HEAP_SHARED`），b 位于 `EVAC_SOURCE` 块。GC 阶段一/二中：第一条访问 b 的入边（如 `active_head` 根槽或 `a.next`）触发 `jn_gc_visit_slot` 情况 3：`memcpy` b 至 `new_addr`、更新 `slot.obj_ptr`、旧载荷首 8B 写转发地址并置 `FORWARDED`、`*slot_addr = new_addr`、新址压栈。第二条入边 `c.ref` 随后访问旧地址时命中情况 1，$O(1)$ 读转发地址自愈为 `new_addr`。阶段三旧副本带 `FORWARDED` 故不跑 `finalize_fn`（`:537`），源块整块回收。**多条入边、任意访问顺序均收敛**，比 Review 2 设想的"第二遍回写"少一趟遍历，推演通过。

### 场景 2.4：跨堆环 `^A -> *B -> ^A` 脱离词法根 ✅

`a`（`^A`，持有 `*B`，`*B.owner = a_raw`）：`a` 被写入 `*B` 时 `HEAP_STATE` 晋升（若为第二次写入则 `HEAP_SHARED`）；栈变量 `a` 退出后 `root_rc = 0`、句柄归还；下次 GC 从 `active_head` + `composite_roots` 均无法到达 `a`（弱字段不算入边）→ 阶段三 `finalize_fn(a)` 当场 `free(*B)`（`:537`），弱槽位 `gen++`。跨堆死环 0 泄漏 ✓。

---

## 3. 场景组二：发现致命盲点的三个场景

### 场景 3.1：`static` 托管根的跨线程域混淆（`R3-GAP-1` 🔴）

```jenny
static g_router: ^Router = ^Router { ... }        // 模块初始化于主线程堆域 D1：slot #h9, root_rc = IMMORTAL
static g_cache: Vec<^Node> = Vec.new()            // 复合根永久挂入 D1.composite_roots

pub fn worker_fn() -> void {                       // 此函数在 WorkStealing 线程 W2（堆域 D2）上执行
    val r = g_router                              // 💀 jn_gc_slot(#h9) 按 tls_gc_domain == D2 解析！
    g_cache.push(^Node { id: 1 })                 // 💀 向 D2 的 composite_roots 里根本不存在
                                                  //    这个根；push 的裸指针指向 D1 的 Immix 堆！
}
```

**推演**：`E0704` 禁止的是"跨线程**发送** `^T`"，但 `static` 变量是**环境式可达（ambient）**的——任何线程上的代码无需"发送"即可直接读写它。而 `jn_gc_slot()`（`:129-131`）与 `composite_roots` 都经 `tls_gc_domain` 解析：W2 上读 `g_router` 会拿 `#h9` 去索引 **D2 的句柄池**（槽位语义完全错误，可能指向无关对象或空页）；W2 上 `push` 进 `g_cache` 会把 D1 堆的对象裸指针混入 D2 的追踪视野，两个堆域的写屏障、GC 与根链表全面互相污染。**这是比 Review 2 §2.1 的 `!Send` 问题更深的洞：`!Send` 管得住通道，管不住全局环境。**

**修复方向（`R3-PATCH-1`）**：二选一并写死——(a) 静态禁止 `static` 声明任何 `ContainsManaged` 类型（全局 `static` 仅允许 `Send` 类型，含托管根的全局单例改写为 `Shared<T, ReadOnly>` 或 `*T` + 启动时初始化）；(b) 引入 `strand_local static` 存储类，编译器把所有含托管类型的 `static` 自动归属声明时所在堆域，并在所有访问点织入 `tls_gc_domain == owner_domain` 的运行时断言（调试模式）或静态限定其仅能在绑定该域的 `SyncContext` 上调用。建议 (a)——与"`^T` 无条件 `!Send`"铁律对齐，心智成本最低。

### 场景 3.2：续体帧按值搬移导致复合根双链表断链（`R3-GAP-2` 🔴）

```jenny
pub fn collect(mut sync: SyncContext) -> i64 ! effects [Async, AllocGC] {
    var kids = Vec<^Node>.with_capacity(8)!
    kids.push(^Node { id: 1, next: none })!
    sync.checkpoint().await     // 挂起：kids 打包进 <Fn>_Frame，
                                // 帧内嵌 __frame_gc_root 已链入 composite_roots 双链表
    return kids.len()
}
```

**推演**：分卷 07 现行文本规定帧搬迁时"仅需 $O(1)$ 将 `frame.__frame_gc_root.var_addr = &frame` 原地修正"。但 `__frame_gc_root` 是**内嵌在帧体内**的链表节点——帧 `memcpy` 到新地址后，节点本身的地址随之改变，而**链表中前驱节点的 `next` 与后继节点的 `prev` 仍然指向旧帧位置**！只改 `var_addr` 的后果：下次 GC 沿 `composite_roots` 遍历，在旧帧地址处读到已复用内存（`prev`/`next`/`trace_fn` 全部失真）→ 断链、漏根或野指针追踪。纤程在 `StrandSerial` 队列槽位间按值搬移（队列 `realloc`、任务窃取内部转移）是日常操作，此路径必然触发。

**修复方向（`R3-PATCH-2`）**：帧搬迁协议改为两步（双向链表恰好支持 $O(1)$ 原地改嫁，这正是把单链改双链的收益，但规范没写出来）：
```c
/* 帧从 old 搬至 new 后，先复制节点再改嫁邻接指针，最后更新 var_addr */
new_frame->__frame_gc_root = old_frame->__frame_gc_root;
new_frame->__frame_gc_root.prev->next = &new_frame->__frame_gc_root;
new_frame->__frame_gc_root.next->prev = &new_frame->__frame_gc_root;
new_frame->__frame_gc_root.var_addr  = new_frame;
```
（或在搬迁点先 `jn_gc_unlink_composite_root` 再于新址 `link`，语义等价。）分卷 07 与分卷 16 操作 1.2 必须同时写明。

### 场景 3.3：终结期 `AllocGC` 重入导致半销毁子树双释放（`R3-GAP-3` 🔴）

```jenny
impl Node {
    pub fn drop(own self) -> void effects [AllocGC] {   // 现行 E0213 只禁 IO/Fs/Net/Process/Sync，未禁 AllocGC！
        log_alloc(^Audit { ... })   // drop 中分配托管对象
    }
}
```

**推演**：`jn_gc_handle_release` 的快路径先摘除句柄再调 `jn_gc_reclaim_unique_cascade`（`:306-330`）。级联循环"弹出对象 → `trace_fn` 收集子节点 → `destroy_single_obj`"执行到一半时，若某对象的 `finalize_fn`（含用户 `drop`）触发 `AllocGC` 分配并越过水位线，`jn_immix_collect()` 就地启动：此时（1）正在级联的子树已从所有根摘除，GC 视其为白对象，阶段三将其 `finalize` + 回收行；（2）级联工作栈里仍压着这些对象的**原始裸指针**，GC 返回后级联循环继续弹出并**第二次销毁同一对象** → Double-Free / 已回收行上的野写。同理，GC 阶段三清扫循环内若 `finalize_fn` 分配，会重入 `jn_immix_collect` 自身。**经典 GC 工程铁律：finalizer 中禁止分配托管内存**，现行 `E0213`（形式化规范 `:290`）的禁用集合 `IO | FileSystem | Net | Process | Sync` 恰好漏掉了 `AllocGC`。

**修复方向（`R3-PATCH-3`）**：`E0213` 的禁用副作用集合扩充为 `IO | FileSystem | Net | Process | Sync | AllocGC`（对装入 `^T` 的类型的 `drop` 生效）；作为纵深防御，运行时在 `jn_gc_reclaim_unique_cascade` 与阶段三清扫期间置 `tls_gc_domain->in_finalizer = true`，`jn_immix_alloc` 检测到该标志时禁止触发收集（直接扩容或 `panic`）。

---

## 4. 场景组三：删除操作族与 `for` 脱糖边界（中危）

### 场景 4.1：槽位移除操作族的回收语义缺枚举（`R3-GAP-4` 🟠）

操作 3 的写屏障只覆盖"赋值/写入"，生命周期表 `:348` 只列了"父节点销毁、槽位覆写或 `Vec<^T>.drop`"。以下操作移除槽位却不走"覆写"路径，规范未规定其回收行为：

| 操作 | 现状推演 | 后果 |
|---|---|---|
| `v.pop()` 返回值被丢弃 / `v.remove(i)` / `v.swap_remove(i)` / `v.truncate(n)` / `v.clear()` | 元素为 `HEAP_UNIQUE` 且 `root_rc == 0`：规范未要求当场级联 → 元素成为不可达垃圾 | **安全**（下次 GC 回收），但"当场确定性释放"承诺被静默打破，元素持有的 `*B` / `String` 的 `finalize_fn` 延迟到水位线 GC |
| `map.remove(k)` / `map.clear()`（`HashMap<K, ^V>`） | 同上 | 同上 |
| 构造字面量字段初始化 `^Node { next: child }` | `child` 写入新对象字段是堆内写入，但规范字面只写"字段赋值/容器元素写入"，未点名构造初始化 | 若编译器漏织屏障：`child` 保持 `HEAP_NONE`，其栈句柄语句末 `release` 时走快路径**当场释放**，`node.next` 悬垂 🔺（实现陷阱，必须点名） |
| `arena.reset()` / `BumpArena_drop` 整块回拨 | Arena 内对象的 `^U` 子节点（`HEAP_UNIQUE`）随宿主内存一起"消失"，无逐元素级联 | 安全（子树不可达，GC 兜底），但同样延迟 `finalize_fn`——这恰是 Arena $O(1)$ 回拨的固有取舍，应明文声明而非留白 |

**修复方向（`R3-PATCH-4`）**：在操作 3 增加"槽位移除操作族"条款：(1) 点名构造字面量字段初始化与 `mem::replace` 同等触发写屏障；(2) `pop`/`remove`/`truncate`/`clear` 对被移除且满足 `HEAP_UNIQUE && root_rc == 0` 的元素执行 `jn_gc_reclaim_unique_cascade`（`pop` 返回值被绑定时先 `acquire` 再判）；(3) 明文声明 Arena 整块回拨不做元素级级联（延迟至 GC），作为 Arena 语义的既定取舍写入分卷 01 §5。

### 场景 4.2：索引式 `for` 脱糖的两个未定义角（`R3-GAP-5` 🟠）

1. **非线性容器无整数索引**：`for e in gc_obj.table`（`HashMap<i64, ^Node>`）/`LruCache` 没有 `get(i)` 语义，`len()` + 整数索引的脱糖无法直接套用。需要为这些容器定义替代脱糖（如先快照 `keys()` 到临时 `Vec<K>` 再按快照索引取值，或定义内部桶序迭代协议），否则 `E0215` 下哈希表无法遍历。
2. **`get(__idx)!` 的错误通道**：脱糖展开中的 `!` 要求宿主函数返回 `T ! E`，但 `for` 循环按语言语义不应因遍历本身引入可失败性。虽然单堆域串行下 `len()` 与紧随的 `get(__idx)` 之间无挂起点、越界数学上不可达，但脱糖目标必须用**无 `!` 的越界不可达变体**（如内部 `get_unchecked` 或 `get(i) else unreachable`）落地，并在规范中写明该不可达性的证明依据（堆域串行 + 无中途挂起）。

---

## 5. 场景组四：精度与微项（低危）

1. **`R3-GAP-6` 写屏障按写入次数晋升**：`a.next = a.next`（自赋值）、`swap(x.f, y.f)`、`v.push(v.get(0)!)` 中的重复推入都会把实际只有 1 个（或逻辑上正确的 2 个）槽位的对象晋升为粘性 `HEAP_SHARED`。**安全性不受影响**（`HEAP_SHARED` 只是失去当场释放资格），仅损失确定性。建议屏障开头加 `if (new_raw == old_raw) return;` 短路自赋值，并在 `:340` 处明文声明"晋升按写入事件计数、可能假阳性"为已接受取舍。
2. **`R3-GAP-7` `IMMORTAL` 计数漂移**：`jn_gc_handle_release` 对 `root_rc >= IMMORTAL` 提前返回（`:308`），但 `val x = g_static` 的 `retain` 仍会 `+1`——配对的 `release` 不递减，计数单调上漂（理论上 $2^{31}$ 次别名后回绕出灾难）。`jn_gc_handle_retain` 需加同样的 `>= IMMORTAL` 短路。
3. **`R3-GAP-8` 32 位 `gen` 回绕**：同一槽位 $2^{32}$ 次销毁后 `gen` 回绕，一个存活了 $2^{32}$ 代的上古弱引用会对新对象验证通过。对标 Unity DOTS / Flecs 的代际句柄实践，属于工业界已接受的理论极限，但规范应明文声明该限制（以及"对象销毁时 `gen++` 仅在 `HAS_WEAK` 下发生"这一优化的正确性依赖：无弱引用的对象不可能存在待失效的弱引用——推演确认成立 ✓）。
4. **`R3-GAP-9` 两个微项**：(a) 纯弱复合体如 `Vec<weak ^Observer>` 满足 `ContainsManaged` 但 `trace_fn` 无任何可访问槽位，按 `:190` 仍会登记复合根——白付一次链表挂载与阶段一调用，登记谓词应从 `ContainsManaged` 收紧为 `GcTrace`（`!Send` 判定仍用 `ContainsManaged`，两者已在形式化规范 §3.4 分流，此处只需对齐）；(b) `parent.child.weak()`（堆内接收者）底层必须先 `acquire` 拿槽位再快照 `gen`，语句末 `release` 后靠 `HAS_WEAK` 驻留——这一隐式 `acquire/release` 序列未写入操作 4 的提升点清单，应补为第 5 提升点（`.weak()` / `.upgrade()` 接收者）。

---

## 6. 结论

1. **修订质量**：Review 2 的 13 项发现全部落地且大部分修复方案优于评审建议（单趟标记-疏散、双通路定理 3、四态 `Shared` 消除 `Arc<Mutex<T>>` 套娃）。`HEAP_STATE` 无环性定理的数学论证（`:332-333`）经逐行推演成立；`weak ^T` 的 `gen++` 仅在 `HAS_WEAK` 下发生的优化、疏散时 0 弱表扫描、升级复活的 `root_rc == 0` 防护，均推演通过。
2. **三项致命盲点必须在实现前修复**：`R3-GAP-1`（`static` 托管根的跨线程域混淆——`!Send` 管不住全局环境）、`R3-GAP-2`（续体帧搬迁只改 `var_addr` 导致双链表断链）、`R3-GAP-3`（`E0213` 未禁 `AllocGC`，终结期重入双释放）。
3. **两项中危**关乎确定性承诺的可信度（`R3-GAP-4` 删除操作族）与 `E0215` 脱糖的完备性（`R3-GAP-5` 非线性容器与错误通道）。
4. 建议按 §0 的 `R3-PATCH-1` ~ `R3-PATCH-9` 修订后，将本轮场景 2.1 ~ 2.4、3.1 ~ 3.3 转写为 `jenny_test` 白盒验收用例（挂入分卷 16 的测试区），作为 `raii_weaver` 与 GC 运行时的回归基线。
