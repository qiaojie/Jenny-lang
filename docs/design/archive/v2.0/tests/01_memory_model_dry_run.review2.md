# 纸面推演 01 第二轮评审：现有推演正确性核验与遗漏场景补遗 (`Memory Model Dry-Run Review 2`)

> **评审对象**：[`01_memory_model_dry_run.md`](./01_memory_model_dry_run.md)（下称"推演稿"）
> **对照规范**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 §4.1~§4.5、§9 诊断码目录）
>
> **评审结论速览**：推演稿的主干结论（三态存储 × 三态参数 × 双轨 Arena 自洽）成立，场景 1.1 / 2.1 / 3.2 / 4.1 / 5.1 / 5.2 与规范逐条吻合；但**五个 GAP 中有三个与现行规范大面积重复（GAP-M1/M2/M5-A）、一个性质误判（GAP-M3）、一个错误码撞车（GAP-M4），且场景 6.1 的闭包示例本身违反形式化规范 §4.5**。在修正这些错位后，本文继续推演并**新增 5 个规范与推演稿均未覆盖的深水区场景（GAP-M6 ~ GAP-M10）**。

---

## 第一部分：现有推演正确性核验（逐 GAP 对照规范）

### ✅ 核验通过、与规范一致的部分

| 推演稿场景 | 核验结果 |
| :--- | :--- |
| 场景 1.1（三态传参 + 自动视图识别） | ✅ 与分卷 01 §3、§4.1 一致 |
| 场景 1.2（视图禁止装箱/入堆容器的传递性传染） | ✅ 机制正确（与形式化规范 §4.3 法则 1 一致），**但错误码写错，见 R1** |
| 场景 2.1（`own self` 字段级拆解后不再重复调用顶层 `drop`、剩余字段状态感知级联） | ✅ 与形式化规范 §4.2 规则 5（两阶段字段状态感知析构）精确一致 |
| 场景 3.2（Spill 溢出块内嵌 `JnArenaCleanupNode` 头部，与栈上 `Vec` 移动解耦） | ✅ 是对分卷 01 §5.2 / 形式化规范 §4.4 的合理实现层细化，规范未规定清理节点的物理位置，此方案正确且必要 |
| 场景 4.1（未逃逸 `^T` 的 O(1) 即时释放 + 环图留待追踪回收） | ✅ 与分卷 16 §3.2 快路径逐条吻合 |
| 场景 5.1（`E0213` 拦截 `@scoped` 资源进 GC 堆） | ✅ 与形式化规范 §4.2 规则 5 一致 |
| 场景 5.2（Arena 对象内嵌 `^T` 走外部句柄 RC 而非堆内裸指针写屏障） | ✅ 与分卷 16 §1 的内外双态边界划分一致 |

### ❌ R1：GAP-M1 与现有规范大面积重复，且引用章节与错误码均有错位

推演稿声称"原规范 §2.3 仅规定了禁止将视图存入 `*T`/`^T`/`static`，未形式化定义函数返回视图溯源"——**这一前提不成立**：

1. **返回视图溯源律早已存在**：分卷 01 §6.2 与形式化规范 §4.3 法则 3 已明确定义 $\text{Origin}(e) \subseteq \{p_1,\dots,p_n\} \cup \{\texttt{Static}\}$ 与 `E0207_LOCAL_VIEW_RETURN_ESCAPE`，推演稿的"危险情况 A（局部栈数组）"被该规则直接覆盖；GAP-M1 修补公理第 2 条（多借用形参保守交集）也与 §6.2 规则 2 / §4.3 法则 3 的调用处并集规则逐字同义。
2. **GAP-M1 真正的新增贡献只有两条**（应保留，但需重新定位）：
   * **`own` 形参溯源排除**：现行 $\text{Origin}(e) \subseteq \{p_1..p_n\}$ **未区分借用形参与 `own` 形参**——`own` 形参在函数退出时销毁，返回源自它的视图必悬垂。这是真漏洞，建议作为 `E0207` 的子诊断（`E0207b_VIEW_FROM_OWN_PARAM`）补入 §4.3 法则 3，而非另立 `E0216`；
   * **语句级临时对象（情况 D）**：`val r: str = extract_str(make_string_buf())` 的临时对象生命期规则确实在全部三份规范中缺席，`E0216_TEMPORARY_BORROW_DROPPED`（拒绝隐式临时对象延命、强制显式拆两行）值得保留——但错误码应与 `E0207` 同族编号。
3. **错误码撞车**：推演稿场景 1.2 用 `E0207_VIEW_ESCAPE` 表示"视图装箱逃逸"，但 §6.2/§4.3 已把 `E0207` 分配给"局部视图返回逃逸"；视图装箱的正确诊断码是 **`E0203_VIEW_STRUCT_ESCAPE`**（§4.3 法则 1）。推演稿自造的 `E0216_DANGLING_VIEW_RETURN` 与既有 `E0207` 职能重叠，应合并。

### ❌ R2：GAP-M2 约 70% 内容已在规范中，真正新增仅"循环守恒律"

1. **情况 A（`Alive` 态重赋值先析构）**：形式化规范 §4.2 规则 4 已有原文——"对 `var x` 执行覆写赋值且 $\sigma(x)==\texttt{Alive}$ 时，编译器在赋新值前自动织入 `drop(own x_old)`"。**非新发现。**
2. **情况 B 方案 1（else 尾块补齐 `drop` 零开销归一化）**：形式化规范 §4.2 规则 5 与分卷 01 §6.3 阶段 ④ 已有原文（"不对称分支静态尾块补偿"）。**非新发现。** 方案 2 即既有 `E0201`。
3. **真正的新增只有情况 C（循环回边守恒律 $\text{State}_{\text{back\_edge}} = \text{State}_{\text{in}}$）**——但推演稿未处理它与既有机制的冲突：形式化规范 §4.2 规则 5 同时规定了"跨循环迭代的动态条件转移自动合成 1 字节 `bool __drop_flag_x`"。**静态守恒律（报错）与运行期 Drop Flag（放行）是两种矛盾的处置**，必须明确分工。建议修订为：**默认静态守恒律**（`E0201_LOOP_CARRIED_USE_AFTER_MOVE`，AI 友好、零运行期开销）；仅当开发者显式标注 `@allow(dynamic_drop)` 时才降级为 Drop Flag 方案。
4. **命名不一致**：推演稿写 `E0201_USE_AFTER_MOVE`，规范全集统一为 `E0201_USE_AFTER_OWN`；`E0218_BRANCH_OWNERSHIP_ASYMMETRY` 与既有 `E0201` 职能重叠，应删除。

### ⚠️ R3：GAP-M3 性质误判——不是安全漏洞，而是表达力放松；但意外暴露了 `E0209` 的枚举漏洞

1. **性质误判**：分卷 01 §5.2 与形式化规范 §4.4 已规定 `*in(local) T` "**严禁出现在无局部重置的循环体内部**（违者报 `E0209_LOCAL_ARENA_ESCAPE`）"。因此推演稿场景 3.1 的百万次循环代码**在现行规范下会被静态拒绝，根本不存在撑爆 TLS 的安全窗口**。GAP-M3 的"循环体水位线折叠"实质是**表达力增强**（把原本非法的代码变得合法且高效），应改记为 GAP-E（Expressiveness）并明确写出对 `E0209` 条文的修订（循环闭合分配豁免）。
2. **数字不一致**：推演稿称 TLS 帧缓冲为"16MB 默认栈缓冲"，分卷 01 §5.2 写的是"64MB 虚拟地址空间按需提交"，需统一。
3. **意外收获（真漏洞）**：推演稿的 `build_last_valid` 例子（`best = some(cand)`，把 `*in(local) T` 赋给**循环外局部变量**）恰好落在 `E0209` 四种枚举（`return` / `own` 移交外部容器 / 跨 `.await` / 循环内无重置累加）**之外**——现行规范未明文禁止"赋值给外层作用域局部变量"。若以 GAP-M3 的折叠方案放行此类代码，必须先把该情形纳入形式化规则（建议：允许，但该分配的 `__mark` 归属函数级帧，并附 `W0219` 诊断——即推演稿的情况 2，方向正确）。
4. **补充边界**：循环折叠方案需明确 `?` 提前返回路径的处理——循环体内 `?` 触发退出时，须先回退迭代级 `__loop_mark` 再回退函数级 `__fn_mark`（两级嵌套回拨顺序应写入规范）。

### ⚠️ R4：GAP-M4 与既有 `E0209_ARENA_PTR_ESCAPE` 重叠，且 `E0208` 错误码撞车

1. **重叠**：形式化规范 §4.4 已规定"禁止 `*in(arena) T` 逃逸出 `arena` 词法作用域**或伪装成全局 `*T`**（报 `E0209_ARENA_PTR_ESCAPE`）"。推演稿的隐患 B（`*in(arena)` 指针赋给 `*T` 字段）正是"伪装成全局 `*T`"，隐患 A（inner arena 对象挂入 outer arena 字段）也可由"逃逸出词法作用域"推出。**但推演稿的类型层表述（`RegionPtr<T, ArenaId>` 禁止隐式转为 `own *T`）在工程上优于作用域分析**——它把运行期才能暴露的 Invalid Free 提前为类型错误，建议保留该规则但改写为对 `E0209_ARENA_PTR_ESCAPE` 的强化条款；`E0217` 词法深度单调律作为 `E0209` 的判定算法说明纳入。
2. **撞车**：`E0208` 已被分配给 `E0208_MOVE_OUT_OF_SHARED_GC`（禁止从 `^T` 移出 `*U` 字段，形式化规范 §4.2 规则 4 / 分卷 16 §5 规则 4）。推演稿用同一编号表示"Arena 指针禁止转 `own *T`"，必须重新编号（建议 `E0210_ARENA_PTR_TO_OWN_BOX`）。

### ⚠️ R5：GAP-M5 的情况 A 已被分卷 16 覆盖；法则四与规范的 1:1 句柄不变量冲突

1. **情况 A 不是新漏洞**：分卷 16 §3.1 **操作 4** 已明确规定——"若绑定为局部 `^Node` 变量 `val cur = parent.next`：调用 `jn_gc_handle_acquire_raw(...)`，检查 `hdr->handle_idx`，无槽位则从 `free_head` O(1) 分配新槽位并在离开作用域时 `release`"。推演稿"灵魂拷问"中的断链 + GC 场景在该机制下是安全的。**GAP-M5 法则二与操作 4 重复**（且函数名不一致：推演稿 `jn_gc_handle_from_raw` vs 规范 `jn_gc_handle_acquire_raw`，需统一）。
   * 操作 4 真正的残余盲区只有两处表述缺口：`guard parent.next is some(child)` 的**模式匹配解构提取**与 `return parent.next` 的**返回提取**未被明文列举——补充一句"模式匹配绑定与返回位置视同局部变量绑定"即可闭合。
2. **情况 B 是真新增且有价值**：分卷 16 §3.1 操作 2 只说编译器"甚至可以"将裸指针传入"纯计算子函数"，从未明文规定**含 `effects [AllocGC]` 的被调函数必须接收 `JnGcHandle*` 而非裸指针**。GAP-M5 法则一（栈上 `^T` 统一 `JnGcHandle*` ABI + 纯函数 `__restrict` 寄存器缓存优化）与法则三（按 `effects` 分级决定是否包裹临时句柄守卫）把这一隐性规则形式化，**应保留并并入分卷 16 §3.1**。
3. **法则四与现行设计冲突**：分卷 16 §3.1 操作 4 的"先查 `handle_idx` 再复用槽位"协议保证了**对象 ↔ 句柄槽位 1:1 不变量**，这正是 §4.3 压缩移动时"直接更新 `slots[hdr->handle_idx].obj_ptr`"单点回写成立的前提。推演稿法则四假设"同一对象可被两个活跃槽位指向"并提出 Forwarding Fixup 遍历修补——**这会破坏 `handle_idx` 反向指针的唯一性语义**（该指向哪个槽位？）。正确做法：法则二直接采用操作 4 的"检查-复用"协议，1:1 不变量天然成立，**法则四整体删除**。

### ❌ R6：场景 6.1 的闭包示例违反形式化规范 §4.5，自身即不合法代码

推演稿场景 6.1 写出 `fn[data, mut acc, own logger](factor: i64) -> i64`，但形式化规范 §4.5 法则 2 明确规定：

* **栈借用闭包 `fn[...]` 只允许 `[v]` / `[mut w]` / `[copy k]`**——`own` 捕获是 `*fn` / `*in(a) fn` 轨道的专属能力；
* 反过来，`*fn` 轨道"对创建栈帧 100% 零依赖"，**禁止借用捕获**（`data` 是栈切片视图、`mut acc` 是栈变量可变借用）。

因此"同一个闭包既借用 `data`/`mut acc` 又 `own logger`"在三条轨道中**均无合法落点**，场景 6.1 的示例无法通过编译。按 §4.5 法则 3 的正确写法是**拆分两段**：外层栈闭包 `fn[data, mut acc, mut logger]` 仅做借用计算，`own logger` 的消费通过"捕获 `(*AuditLog)?` 并调用 `.take()`"的显式模式完成。推演稿 §6 应重写该示例，否则"消除 `FnOnce` 传染"的结论建立在非法代码之上。

---

## 第二部分：继续推演——规范与推演稿均未覆盖的遗漏场景

以下 5 个新场景组是在核验上述错位的过程中发现的**真正空白区**，三份规范与推演稿均未处理。

### 🔍 GAP-M6：`JnGcHandlePool` 槽位数组增长策略与 `JnGcHandle*` 指针稳定性（🔴 致命）

**问题构造**：推演稿法则一将栈上 `^T` 的 C ABI 统一为 `JnGcHandle*`（8 字节指针），分卷 16 §2.1 却说句柄是"槽位索引/指针"（未二选一）：

```jenny
pub fn grow_pool_hazard() -> i64 effects [AllocGC] {
    var first = ^GcNode { id: 1 }        // 句柄槽位位于 Pool Page #1
    // ... 循环分配 100,000 个活跃 ^T，耗尽当前池容量，触发池扩容 ...
    for i in 0..100000 { keep_alive(^GcNode { id: i }) }
    return first.id  // 🚨 若池扩容用 realloc 整体搬迁 slots 数组，
                     //    法则一下 callee 持有的 JnGcHandle*、以及 first 的句柄指针全部悬垂！
}
```

* **推演诊断**：若 `JnGcHandle` 是**指向 `slots` 数组元素的裸指针**，则池扩容必须**禁用 `realloc`**，改用**分页链接池（Paged Pool，每页 4096 槽位，页永不搬迁，`free_head` 跨页链接）**；若采用**索引**（`uint32_t`），则每次解引用多一次 `slots + idx` 基址加法（可忽略），但 §2.1 的结构体定义与法则一的 ABI 描述都要改写。**规范必须二选一并写明**。建议：分页指针方案（保留法则一的零开销解引用，页表 `g_pool_pages[64]` 静态数组 $O(1)$ 索引）。

### 🔍 GAP-M7：指向 `^T` 托管对象内部的视图（`str`/`[]T`）与 GC 压缩移动（🔴 致命）

**问题构造**：推演稿场景 5.2 自述"`String`（>22B 时指向 Immix GC 堆）"。那么：

```jenny
pub fn view_into_gc_heap(doc: ^GcDocument) -> i64 effects [AllocGC] {
    val s: str = doc.title.as_str()  // s 的底层指针指向 Immix 堆内 doc.title 的长文本载荷
    val dummy = ^GcNode { id: 1 }    // 🚨 触发 jn_immix_collect() 压缩，载荷块被搬迁！
    return s.len()                   // s.ptr 指向旧地址 —— UAF！
}
```

* **推演诊断**：现行视图安全依赖 $\text{Origin}$ 冻结律（§4.3 法则 4），它只能冻结**栈上根变量**的 `mut`/`own`/重赋值，**完全无法阻止 GC 压缩移动堆内数据块**。`Origin(s) = {doc}` 只保证 `doc` 的句柄存活，不保证 `doc` 内部载荷的物理地址稳定。
* **修补公理（建议纳入 §4.3 法则 5）**：**GC 堆内视图安全点约束（`E0220_GC_HEAP_VIEW_ACROSS_SAFEPOINT`）**——若 $\text{IsView}(\tau) \land \text{Origin}(v) \cap \text{GcHeapObjects} \neq \varnothing$，则在 $\text{Live}(v)$ 区间内禁止任何 `effects [AllocGC]` 的操作（分配、调用含 AllocGC 的函数）；违者静态报错。代价是此类视图只能在"无分配纯计算段"内使用——这与分卷 16 法则一的"纯函数 `__restrict` 寄存器缓存"优化天然兼容。
* **连带要求**：若 `String` 长文本载荷确实驻留 Immix 堆，则 `String` 值本身即是 GC 堆外部引用，其 24B 值布局中必须内嵌 `JnGcHandle`（而非裸指针），且 `String` 拷贝须 `retain`——这一层含义在分卷 01/16 中均未写明，需在分卷 02（类型系统）补一条 `String` 存储轨道的明文规定。

### 🔍 GAP-M8：Fiber 跨线程迁移下的 `JnGcHandlePool` 与 `root_rc` 线程安全（🟠 高危）

**问题构造**：形式化规范 §7 允许 Fiber 在 `.await` 后迁移至其他 OS 工作线程（`E0706` 的存在即证明迁移会发生）：

```jenny
pub fn fiber_rc_race(shared: ^GcNode) -> i64 effects [AllocGC, Async] {
    scope = FiberScope.spawn()
    scope.spawn(worker_a(shared))   // worker_a 在线程 1 运行，val alias = shared (root_rc++)
    scope.spawn(worker_b(shared))   // worker_b 在线程 2 运行，返回时 root_rc--
    // 🚨 root_rc 是普通 uint32_t：两个线程并发 ++/-- 产生数据竞争；
    //    且 worker_a 中触发的 jn_immix_collect() 会在 worker_b 正在读写堆内裸指针时移动对象！
    return shared.id
}
```

* **推演诊断**：分卷 16 整体是**单线程 STW（Stop-The-World）假设**，但全文从未明文写出这一前提。一旦进入 Fiber/多线程模型：① `root_rc` 必须为原子操作或句柄池按线程分片；② GC 触发点需要全局安全点协调（所有 mutator 到达安全点）；③ 堆内裸指针写屏障需升级为 SATB 或增量标记屏障。
* **修补建议**：短期（当前原型）在分卷 16 §1 明文写入**单线程不变量**："`JnGcHandlePool` 与 Immix 堆为线程私有（每 OS 线程一份），`^T` 跨线程发送（`Channel.send`）视为 `own` 移交句柄并触发深冻结检查"；中长期（对应论文 Roadmap 的并发 Immix）再引入 TLAB 与全局安全点协议。无论哪条路线，**缺失这一明文前提本身就是规范漏洞**。

### 🔍 GAP-M9：`static` 全局变量持有 `^T` / `*T` 时的根注册与析构缺位（🟠 高危）

**问题构造**：

```jenny
static g_registry: ^HashMap<str, ^Service> = ^HashMap.new()  // 🚨 谁来 retain？谁来 release？
static g_cache: *HugeBuffer? = none                          // 🚨 进程退出时是否 drop？
```

* **推演诊断**：分卷 16 的 `root_rc` 生命周期全部绑定在**词法作用域**（栈变量、Arena、`*T` 字段）上，而 `static` 变量没有词法作用域出口——`raii_weaver` 无处织入 `release`。规范对"`static` 持有托管/独占堆对象"完全无规定。
* **修补建议**：明文规定 **静态根永生公理**：`static` 中的 `^T` 在程序初始化时 `root_rc = 1` 注册进 `JnGcHandlePool` 且**永不 release**（作为 GC 的永生根集合，进程退出时统一随堆销毁）；`static` 中的 `*T` 登记进全局 `atexit` 析构表（或明确规定进程退出不执行 `static` 析构，依赖 OS 回收——但必须写明，否则 AI 会在 `static` 里存 `File` 并期待刷盘关闭）。

### 🔍 GAP-M10：`T ! E` 错误联合的负载所有权与 `AnyError` 16B 内联盲区（🟠 高危）

**问题构造**：`JnAnyError` 的物理布局是 `{type_id, code, union { int64_t inline_payload; void* heap_ptr }}`：

```jenny
pub fn fetch(cfg: ^Config) -> i64 ! FetchError effects [AllocGC] {
    // 情况 A：错误枚举携带 ^T 句柄
    raise FetchError.RetryLater(cfg)   // 🚨 cfg 被拷入错误值一路 ? 冒泡：谁在 retain/release？
    // 情况 B：错误负载 > 8B 走 heap_ptr
    raise FetchError.BadResponse(large_struct)  // 🚨 heap_ptr 指向的堆块归谁所有？
                                                //    AnyError 被丢弃（未匹配的 ? 直透）时谁 free？
}
```

* **推演诊断**：三份规范详述了 `AnyError` 的 16B 布局与轨迹环，但**从未规定错误负载的所有权协议**：① 携带 `^T` 的错误值在每次 `?` 转发时是浅拷句柄（需 `retain`）还是移交（`move`）？错误被 `match` 消费后句柄谁释放？② `heap_ptr` 负载的析构函数指针无处存放（16B 里没有 `drop_fn` 槽位）；③ 16 槽位轨迹环只记 `(__FILE__, __LINE__, __func__)`，不携带负载析构信息。
* **修补建议**：明文规定——错误值采用**移动语义**（`?` 转发 = `own` 移交，0 RC 波动）；负载含 `^T` 时由编译器为该错误类型合成 `__E_drop` 并在错误值被消费/丢弃点织入；`heap_ptr` 负载的类型描述符（含 `drop_fn`）通过 `type_id` 索引全局错误类型表获取，丢弃未匹配错误时统一调用。

### 次要遗漏（记录备查，不展开）

1. **深链递归析构的栈溢出风险**：`*T` 串联的百万节点链表在 `drop` 时按声明逆序递归级联，C 调用栈深度 = 链长（Rust 已知同款问题）。建议规范补一条"长链结构应使用 Arena 或迭代式析构"的工程指引或 `W` 级诊断。
2. **推演稿场景组六标题承诺的 `FiberScope` 生命期交互完全未推演**（6.1 只测了闭包）——结构化并发的 `scope` 退出时对子 Fiber 持有的 `^T`/`own` 资源的接管顺序，应单独补一组场景。
3. **`mut x: ^T` 参数下的字段写屏障**：`x.next = some(h)` 的 `HEAP_ESCAPED` 置位在分卷 16 操作 3 已覆盖，但"删除边"（`x.next = none`）后旧子对象句柄的处置（若该子对象同时持有外部句柄）缺少一句明文说明（实际安全，因为句柄 RC 独立，但规范应写明以消除读者疑虑）。

---

## 第三部分：修订清单汇总

### 对推演稿 `01_memory_model_dry_run.md` 的修订建议

| 编号 | 动作 | 内容 |
| :--- | :--- | :--- |
| C1 | **改写** | GAP-M1：删除与 §6.2/§4.3 重复的部分，仅保留"own 形参溯源排除"与"语句级临时对象"两条真新增，错误码并入 `E0207` 子诊断族；场景 1.2 的错误码改为 `E0203` |
| C2 | **改写** | GAP-M2：删除情况 A/B（已是规范既有规则），仅保留循环守恒律，并明确其与 `__drop_flag` 机制的分工（默认静态拒绝，`@allow(dynamic_drop)` 才降级）；统一 `E0201_USE_AFTER_OWN` 命名，删除 `E0218` |
| C3 | **改写** | GAP-M3 改记为表达力增强（GAP-E），明确写入对 `E0209` 条文的豁免修订 + 两级水位线回拨顺序；统一 16MB/64MB 数字；顺带修补 `E0209` 未枚举"赋值外层局部变量"的漏洞 |
| C4 | **改写** | GAP-M4：重写为对 `E0209_ARENA_PTR_ESCAPE` 的类型层强化条款；Arena→`own *T` 禁令重新编号（建议 `E0210`），消除与 `E0208_MOVE_OUT_OF_SHARED_GC` 的撞车 |
| C5 | **改写** | GAP-M5：删除法则二（与分卷 16 操作 4 重复）与法则四（破坏 1:1 句柄不变量）；保留法则一/三并入分卷 16 §3.1；统一 `jn_gc_handle_acquire_raw` 命名；补"模式匹配/返回位置视同局部绑定"一句 |
| C6 | **重写** | 场景 6.1 示例按 §4.5 法则 2/3 改为合法代码（借用闭包 + `(*T)?.take()` 消费模式），或改用 `*fn` 轨道重新组织 |
| C7 | **新增** | 将本文 GAP-M6 ~ GAP-M10 纳入推演稿场景组七~十一 |

### 对规范文档的同步建议

1. 形式化规范 §4.3 法则 3：`{p_1..p_n}` 细化为 `{借用形参} ∪ {Static}`，显式排除 `own` 形参；
2. 形式化规范 §4.4：补 `E0209` 第 5 枚举（赋值外层局部变量）与循环折叠豁免条款；
3. 分卷 16 §2.1：明文二选一 `JnGcHandle` 表示（建议分页指针池）；§3.1 补 AllocGC 被调函数的句柄传递律；
4. 分卷 16 §1：明文写入单线程不变量与 `^T` 跨线程语义；
5. 分卷 01 §6 或形式化规范 §5：补 `T ! E` 错误负载所有权协议（移动语义 + `type_id` 索引 `drop_fn`）；
6. 形式化规范 §9 诊断码目录：登记 `E0216`（临时对象借用）、`E0210`（Arena→own `*T`）、`E0220`（GC 堆视图跨安全点），消除 `E0208` 撞车。
