# 纸面推演 01 修复方案：第一轮内存模型推演评审决议与规范条文修补定稿 (`Memory Model Round-1 Remediation Plan`)

> **文档状态**：第一轮推演闭环定稿 (`Round-1 Locked`)  
> **日期**：2026-10-20  
> **输入文档**：
> 1. 初稿推演：[`01_memory_model_dry_run.md`](./01_memory_model_dry_run.md)
> 2. 独立评审一：[`01_memory_model_dry_run.review1.md`](./01_memory_model_dry_run.review1.md)
> 3. 独立评审二：[`01_memory_model_dry_run.review2.md`](./01_memory_model_dry_run.review2.md)
>
> **目标规范文档**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 v2.0）
>
> **演进修订说明（v2.0 Final Sync）**：本文档中的早期过渡诊断名 `E0215_GC_VIEW_ACROSS_SAFEPOINT` 已在最终规范（分卷 01 §6.1、分卷 16 §5、形式化规范 §4.3）中升级为无条件静态封锁公理 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**（对 `GcTrace` 容器的 `for` 循环统一按索引脱糖）；同时结构体字段与容器内部的 `^T` 统一存储零 `root_rc` 的 8B 裸指针并由四类宿主的双链表 `JnGcCompositeRoot`（含 `arena.gc_trace_head`）追踪。

---

## 1. 第一轮推演与双盲评审综合裁定表 (Adjudication Matrix)

经过对初稿及两份独立评审意见的交叉核验，我们对初稿中的 6 大场景组与 `GAP-M1` ~ `GAP-M5` 做出如下最终裁定，去伪存真并统一诊断码体系：

| 初稿条目 | 双盲评审指出的问题 | 最终裁定与处置方案 | 规范诊断码（零冲突对齐） |
| :--- | :--- | :--- | :--- |
| **场景 1.2**<br>视图装箱逃逸 | 初稿误用 `E0207_VIEW_ESCAPE`，且把词法受限的 `*in(arena) View` 一并封死 | **纠偏**：视图装入 `*T` / `^T` 统一使用既有诊断码 **`E0203_VIEW_STRUCT_ESCAPE`**；保留词法受限 `*in(arena) View` 的合法性（受 `E0209` 作用域包裹）。 | `E0203_VIEW_STRUCT_ESCAPE` |
| **GAP-M1**<br>函数返回视图溯源 | 局部数组/容器返回已在规范 §6.2 / §4.3 `E0207` 中定义；真正遗漏的是 **`own` 且销毁底座的形参**、**非 `return` 逃逸边**与**语句级临时对象** | **去重留真（形成 `PATCH-01`）**：不新建 `E0216`，直接在 `E0207` 的允许溯源集中排除 `UniqueMove` 的 `own` 形参（保留 `own s: str` 胖指针透传），补齐语句级 `UniqueMove` 临时对象借用禁令与 `raise`/`send` 逃逸检查。 | `E0207_LOCAL_VIEW_RETURN_ESCAPE` |
| **场景 2.1**<br>自定义 `drop` 字段拆解 | 初稿允许在 `into_rx_buf(own self)` 中移走字段并跳过 `DbConn.drop`，Review 1 指出这会导致标量 `fd: i64` 泄漏或 `drop` 内 UAF | **采纳 Review 1（形成 `PATCH-02`）**：含自定义 `pub fn drop(own self)` 的类型，**仅允许在 `drop` 函数体内部**移动成员字段；外部或其他方法移动字段静态拒绝（`E0214`）。无自定义 `drop` 的结构体支持字段粒度 `PartiallyMoved` 覆写与汇合。 | `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP` |
| **GAP-M2**<br>重赋值与循环转移 | `Alive` 覆写先析构、分支尾块补 `drop` 已在 §4.2 规则 4/5 中；循环回边守恒律与 1B `__drop_flag` 冲突 | **去重理顺（形成 `PATCH-03`）**：删除重复项，统一命名为 `E0201_USE_AFTER_OWN`。明确：**跨回边读取已移动变量一律静态报 `E0201`**；1B `__drop_flag` 仅用于循环内条件提前退出或显式 `@allow(dynamic_drop)` 仅在循环出口统一清扫的场景。 | `E0201_USE_AFTER_OWN` |
| **GAP-M3**<br>循环内 `*in(local) T` | 规范 §4.4 已将“无局部重置的循环内 `*in(local)`”定为 `E0209` 硬错误（TLS 为 64MB）；初稿漏判了“赋给循环外局部变量” | **修正定性（形成 `PATCH-04`）**：将循环内闭合的 `*in(local) T` 定义为编译期自动织入迭代级 `__loop_mark`（覆盖 `continue`/`break`/`return`/`?` 全部出边）；若赋给循环外声明的变量则无法在迭代末尾重置，一律报硬错误 **`E0209_LOCAL_ARENA_ESCAPE`**。 | `E0209_LOCAL_ARENA_ESCAPE` |
| **场景 3.2 & GAP-M4**<br>Arena 溢出节点与跨区引用 | Review 1 证伪了：① 清理节点内嵌在 `realloc` 块头会导致前驱悬垂且与 `Vec.drop` 双重释放；② 整数 `ScopeDepth` 无法拦截同级后声明的兄弟 Arena | **采纳 Review 1（形成 `PATCH-05` & `PATCH-06`）**：<br>① `JnArenaCleanupNode` 分配在 `BumpArena` 固定块内，存二级指针 `void* heap_data_ptr`（`realloc` 原地改指针，`Vec.drop` 置 `NULL` 防双释），`arena.reset()` 先跑 `cleanup_head`；<br>② 跨 Arena 引用改用 **$\text{Origin}$ 身份与严格声明先序偏序 ($b \prec_{\text{decl}} a$)**，违者报 `E0209_ARENA_PTR_ESCAPE`（不占用 `E0208`）。 | `E0209_ARENA_PTR_ESCAPE` |
| **GAP-M5**<br>GC 句柄池与堆内裸指针 | 操作 4 已覆盖 `val cur = parent.next`；初稿“法则四（多句柄 Forwarding 修补）”会破坏 `hdr->handle_idx` 1:1 唯一槽位不变量 | **砍除法则四、补全提升点（形成 `PATCH-07`）**：严格保持 **对象 $\leftrightarrow$ `handle_idx` 1:1 不变量**；将 `jn_gc_handle_acquire_raw` 提升点扩充至局部绑定、`is some(child)` 模式匹配、`return`、以及含 `effects [AllocGC]` 调用的接收者/实参。 | 归入分卷 16 §3.1 |
| **场景 6.1**<br>闭包与并发 | Review 2 指出 `fn[data, mut acc, own logger]` 违反 §4.5 法则 2；Review 1 补齐了 `FiberScope` 与 `ACTION_CANCEL` 推演 | **采纳双审（形成 `PATCH-09`）**：修正场景 6.1 为合法栈借用闭包，并正式纳入 `FiberScope` 借用父栈视图、`spawn_detached` 逃逸拦截（`E0205`）与 `ACTION_CANCEL` 按帧状态释放规范。 | `E0205_STACK_CLOSURE_ESCAPE` |

---

## 2. 十一项规范条文修补定稿 (`PATCH-01` ~ `PATCH-11`)

以下 11 项修补将初稿有效成果与 Review 1（§3.1–§3.6）、Review 2（`GAP-M6`–`GAP-M10`）发现的全部深水区盲点收敛为可直接合入规范的精确形式化条文：

---

### 🔧 `PATCH-01`：视图溯源 $\text{Origin}(e)$ 收紧（排除会销毁底座的 `own` 形参、非 `return` 逃逸边与语句级临时对象）
* **目标位置**：分卷 01 §6.2、形式化规范 §4.3 法则 2 & 法则 3
* **漏洞复现**：
  ```jenny
  // 1. 合法：own 的本身是视图胖指针，底层数据在调用方，Origin 透传
  pub fn pass_through(own s: str) -> str { return s }

  // 2. 非法：own 形参是 UniqueMove 容器，函数退出时 buf.drop() 销毁底层字节！
  pub fn bad_return_owned(own buf: StringBuf) -> str {
      return buf.as_str() // ❌ E0207_LOCAL_VIEW_RETURN_ESCAPE
  }

  // 3. 非法：语句级右值临时对象在分号处销毁，视图 v 活过该语句！
  pub fn bad_temp_view() -> void {
      val v: str = extract_str(make_string_buf()) // ❌ E0207_LOCAL_VIEW_RETURN_ESCAPE
      println(v)
  }
  ```
* **规范修补条文**：
  1. **允许返回视图的形参溯源集 $\text{AllowedParams}(f)$**：对返回满足 $\text{IsView}(\tau_{\text{ret}})$ 的函数 $f(p_1, \dots, p_n)$，其合法形参溯源集定义为：
     $$\text{AllowedParams}(f) = \left\{\, p_i \;\middle|\; \text{Mode}(p_i) \in \{\texttt{Borrow}, \texttt{MutBorrow}\} \;\lor\; \text{IsView}(\text{Type}(p_i)) \,\right\}$$
     每个 `return e` 必须满足 $\text{Origin}(e) \subseteq \text{AllowedParams}(f) \cup \{\texttt{Static}\}$。任何滿足 $\text{Mode}(p_i) = \texttt{Own} \land \text{UniqueMove}(\text{Type}(p_i))$ 的形参（如 `own buf: StringBuf`）视同函数内局部变量（$\in \text{Locals}(f)$），返回其派生视图一律报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。
  2. **全逃逸边统一拦截（`raise` / `Channel.send` / `spawn`）**：`pub error` 错误变体载荷与非视图结构体字段同样受 `E0203_VIEW_STRUCT_ESCAPE` 约束（禁止在错误变体中携带非 `'static` 的 `str`/`[]T` 视图，应携带 24B SSO `String`）；跨通道发送 `ch.send(v)` 要求 `v` 满足 `!IsView(Type(v))` 或 $\text{Origin}(v) = \{\texttt{Static}\}$。
  3. **语句级右值临时对象借用规则**：在语句 $S$ 中，若未命名的右值临时表达式 $e_{\text{tmp}}$ 满足 $\text{UniqueMove}(\text{Type}(e_{\text{tmp}}))$，其生命周期严格终止于语句 $S$ 末尾的分号处（$\text{Origin}(e_{\text{tmp}}) = \{\texttt{Temp}_S\}$）。若视图绑定 `val v = f(e_tmp)` 的活跃区间 $\text{Live}(v)$ 超出语句 $S$，静态报错 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（引导 AI 显式拆分为两行 `val buf = e_tmp; val v = f(buf)`，拒绝隐式临时对象延命黑魔法）。

---

### 🔧 `PATCH-02`：自定义 `drop(own self)` 类型的字段封装不变量与 `PartiallyMoved` 字段级状态机
* **目标位置**：分卷 01 §6.3.3、形式化规范 §4.2 规则 4 & 规则 5
* **漏洞复现**：
  ```jenny
  pub struct DbConn {
      pub fd: i64 = -1       // 标量 OS 描述符，仅靠 DbConn.drop 释放
      pub rx_buf: RawBuf
      pub tx_buf: RawBuf
  }
  impl DbConn {
      pub fn drop(own self) -> void {
          if self.fd >= 0 { os_close(self.fd) }
      }
      pub fn bad_into_rx(own self) -> RawBuf {
          return own self.rx_buf // ❌ E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP
      }
  }
  ```
* **规范修补条文**：
  1. **自定义 `drop` 字段拆解禁令（`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`）**：若类型 $T$ 显式定义了 `pub fn drop(own self)`，则**仅允许在 `drop(own self)` 函数体内部**对 `self.field` 执行 `own` 转移；在 `drop` 之外的任何方法或外部函数中对 $T$ 的实例执行字段级 `own x.field` 拆解，静态报错 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**（若需支持拆解，应将 `fd` 封装为具有独立 `drop` 的 `FileDesc` 字段，使外层 `DbConn` 无需手写自定义 `drop`）。
  2. **无自定义 `drop` 结构体的字段粒度 `PartiallyMoved` 覆写与汇合**：
     * 对未定义自定义 `drop` 的组合结构体 $x$，编译器按字段维护状态向量 $\vec{\sigma}(x) = (\sigma(x.f_1), \dots, \sigma(x.f_m))$；
     * 当 $x$ 处于部分移动状态（存在 $j$ 使 $\sigma(x.f_j) = \texttt{Moved}$ 且存在 $k$ 使 $\sigma(x.f_k) = \texttt{Alive}$）时：
       * 若执行整值覆写 `x = new_val` 或离开作用域，编译器**仅对当前满足 $\sigma(x.f_k) == \texttt{Alive}$ 的字段按逆序织入 `f_k.drop()`**，随后将 $\vec{\sigma}(x)$ 全部重置为 `Alive`（或 `Destroyed`）；
       * 若在 CFG 分支汇合点两分支移走的字段子集不同，编译器在各分支末尾自动补齐差集字段的 `drop`，使汇合点状态向量严格一致。

---

### 🔧 `PATCH-03`：循环回边所有权守恒律与 1B `__drop_flag` 的精确边界
* **目标位置**：分卷 01 §6.3.1 阶段 ④、形式化规范 §4.2 规则 5
* **规范修补条文**：
  1. **跨迭代存活守恒律（禁止循环跨步 UAF）**：对声明在循环体外的 `UniqueMove` 变量 $x$，若在循环体某条直达循环头部（Back-Edge，即继续下一轮迭代）的路径上发生了 `own x` 且未在同一轮迭代的回边前重新赋值为 `Alive`，则下一轮迭代可能读取或再次消费已移动的 $x$，编译器静态拒绝并报错 **`E0201_USE_AFTER_OWN`**。
  2. **1 字节 `bool __drop_flag_x` 的唯一合法生成场景**：仅当循环体内在 `break` 分支（离开循环）中条件消费了 `own x`，且循环正常退出后**不再读取 $x$**（仅需在函数/外层作用域末尾决定是否补调 `drop(x)`），或者变量显式标注了 `@allow(dynamic_drop)` 时，`mir/raii_weaver.ts` 才在栈上合成 1 字节 `bool __drop_flag_x`。

---

### 🔧 `PATCH-04`：循环内闭合 `*in(local) T` 的迭代水位线自动折叠与全出边回拨
* **目标位置**：分卷 01 §5.2.1、形式化规范 §4.4.1
* **规范修补条文**：
  1. **TLS 帧缓冲规格统一**：每个 OS 线程的 `local_arena` 统一表述为 **64MB 虚拟地址空间按需提交（On-Demand Page Commit）**。
  2. **循环内 `*in(local) T` 的二分判定（完善 `E0209_LOCAL_ARENA_ESCAPE`）**：
     * **循环闭合分配（Loop-Confined — 自动织入迭代级重置）**：若循环体内的 `*in(local) T`（含 `Vec.in_local_arena`）其引用从未赋给循环外声明的变量或容器，则视为**具备编译器自动局部重置**（合法）：编译器在单次迭代入口织入 `size_t __loop_mark = jn_local_arena_save()`，并在该次迭代的**每一条出边（正常回边、`continue`、`break`、`return`、`?` 错误传播）**处，按嵌套栈内向外顺序先执行非平凡字段析构再织入 `jn_local_arena_restore(__loop_mark)`（其中 `return` 与 `?` 随后继续回拨外层函数级 `__fn_mark`）。
     * **跨迭代/跨作用域逃逸分配（Loop-Escaping — 硬错误 `E0209`）**：若将 `*in(local) T` 赋值给外层代码块或循环外声明的局部变量（如 `outer_var = some(*in(local) T{...})`），导致内层水位线无法在迭代或子块末尾回拨，编译器一律静态报错 **`E0209_LOCAL_ARENA_ESCAPE`**。

---

### 🔧 `PATCH-05`：Arena 变长容器溢出清理节点的 Arena 内稳定驻留与唯一所有者协议
* **目标位置**：分卷 01 §5.2.4、形式化规范 §4.4.2
* **漏洞复现**：
  ```jenny
  pub fn spill_realloc_and_drop(mut arena: BumpArena) -> void ! MemError {
      var v = Vec<i64>.in_arena(mut arena, 4)!
      val blocker = *in(arena) i64 { 1 }
      v.push(10)! // 首次溢出至全局堆：若清理节点嵌在堆块头部，下次扩容 realloc 将使链表前驱悬垂！
      for i in 0..100 { v.push(i)! } // 触发多次全局堆 realloc 搬迁
      v.drop()    // 若 Vec.drop 释放了堆块但未通知 cleanup_head，arena 退出时将 Double-Free！
  }
  ```
* **规范修补条文**：
  1. **清理节点驻留于 `BumpArena` 固定块（零 `realloc` 悬垂）**：当 Arena 变长容器底层 `RawBuf` 首次触发阶段三溢出（Spill-to-Heap）时，运行期**在所属 `BumpArena` 块内部**分配一个地址恒定不变的 24 字节清理槽位 `JnArenaCleanupNode { prev, drop_fn, void* heap_data_ptr }` 链入 `arena.cleanup_head`，而全局堆上仅分配纯数据块 `malloc(new_cap)` 并将地址存入 `node->heap_data_ptr`。
  2. **多次 `realloc` 原地更新与提前 `drop` 幂等摘除（零 Double-Free）**：
     * 溢出后的 `RawBuf` 保存指向该 `JnArenaCleanupNode*` 的指针；当后续继续扩容触发 `realloc(node->heap_data_ptr, next_cap)` 时，仅原地更新 `node->heap_data_ptr = new_ptr`，`cleanup_head` 链表节点自身的地址 100% 稳定不变！
     * 若栈上容器被显式提前调用 `v.drop()` / `RawBuf.drop()`，则立即执行 `free(node->heap_data_ptr)` 并将 **`node->heap_data_ptr = NULL`**；当 `BumpArena_drop(&arena)` 遍历 `cleanup_head` 时，遇到 `heap_data_ptr == NULL` 自动跳过，严格保证全局堆块 **精确释放一次（Exactly-Once Free）**。
  3. **`BumpArena.reset(mut self)` 的清理义务**：调用 `arena.reset()` 时，在将 `bump_ptr` 回拨至基址之前，**必须先逆序遍历执行 `self.cleanup_head` 并将其置空**，防止 Arena 内部对象持有的 `^T` 句柄或溢出堆块在 `reset()` 后泄漏。

---

### 🔧 `PATCH-06`：跨 Arena 引用判定的 $\text{Origin}$ 声明先序偏序律（取代整数深度）
* **目标位置**：分卷 01 §5.2.2、形式化规范 §4.4.2
* **漏洞复现**：
  ```jenny
  pub fn sibling_arenas_hazard() -> void ! MemError {
      var a = BumpArena.with_capacity(4096)!
      var b = BumpArena.with_capacity(1024)! // 同级作用域，但后声明（按 LIFO 先于 a 销毁！）
      val parent = *in(a) Node { child: none }
      val child  = *in(b) Node { child: none }
      parent.child = some(child) // ❌ E0209_ARENA_PTR_ESCAPE（b 先死，parent.child 将悬垂！）
  }
  ```
* **规范修补条文**：
  1. **跨区域指针写入的 $\text{Origin}$ 严格先序定律（`E0209_ARENA_PTR_ESCAPE`）**：设宿主对象指针 $p_{\text{host}}$ 的区域溯源为 $\text{Origin}(p_{\text{host}}) = \{a\}$，待写入字段的子指针 $p_{\text{val}}$ 的区域溯源为 $\text{Origin}(p_{\text{val}}) = \{b\}$。赋值 `p_host.field = p_val` 合法当且仅当：
     $$a \equiv b \quad\lor\quad b \prec_{\text{decl}} a$$
     其中 $b \prec_{\text{decl}} a$ 表示 $b$ 與 $a$ 均为当前函数内声明的局部 `BumpArena` 变量，且 **$b$ 的声明点在支配树（Dominator Tree）上严格先于 $a$**（从而由 LIFO 逆序析构定理，宿主 $a$ 必定先于被引用区域 $b$ 销毁）。
  2. **一律拒绝的非法跨区情形（统一报 `E0209_ARENA_PTR_ESCAPE`）**：
     * 同代码块内后声明的兄弟 Arena 写入先声明的 Arena（$a \prec_{\text{decl}} b$）；
     * 将 `*in(local) T` 写入任何函数形参 `mut arena: BumpArena` 分配的对象中；
     * 两个不同函数形参 `mut a: BumpArena, mut b: BumpArena` 之间的交叉指针写入（因调用方实参生命期顺序未知）；
     * 将任何 `*in(arena) T` 或 `*in(local) T` 伪装转换为独占堆所有权 `own *T` 或存入普通原生堆 `*T` / 托管堆 `^T` 字段。

---

### 🔧 `PATCH-07`：`JnGcHandlePool` 非搬迁分页槽位表、1:1 `handle_idx` 保持与操作 4 提升点全集
* **目标位置**：分卷 16 §2.1、§3.1 操作 2 & 操作 4
* **漏洞复现**：
  ```jenny
  pub fn receiver_alloc_hazard(mut parent: ^GcNode) -> i64 effects [AllocGC] {
      // parent.next 是堆内裸指针（可能 root_rc == 0），而 realloc_and_count 含 effects [AllocGC]！
      return parent.next.realloc_and_count() // 调用前必须先将 parent.next 提升锚定至句柄池！
  }
  ```
* **规范修补条文**：
  1. **句柄表示与非搬迁分页池架构（修复 `GAP-M6`）**：
     * 外部 `^T` 句柄在 C ABI 中统一定义为 **32 位无符号槽位索引 `typedef uint32_t JnGcHandle;`**（空句柄为 `0xFFFFFFFFU`）。
     * `JnGcHandlePool` 采用**非搬迁二级分页数组（Non-Moving Paged Slot Table）**：顶层为固定指针表 `JnGcHandleSlot* pages[1024]`，每页固定分配 `4096` 个槽位（$4096 \times 16\text{B} = 64\text{KB}$，支持最高 419 万个并发活跃外部根）。定位槽位仅需无分支位运算 `pages[h >> 12][h & 0xFFF]`，**池扩容时仅新增页指针，绝不 `realloc` 搬迁已有页**，保证任何时刻槽位物理地址 100% 稳定。
  2. **严格保持对象 $\leftrightarrow$ `hdr->handle_idx` 1:1 唯一槽位不变量**：
     * 每个托管对象最多关联一个活跃句柄槽位 `hdr->handle_idx`，绝不创建指向同一对象的第二枚句柄。当 Immix 执行碎片疏散（Evacuation）将对象移至 `new_addr` 时，仅需 $O(1)$ 更新 `slot(hdr->handle_idx)->obj_ptr = new_addr`。
  3. **操作 4（堆内裸指针提取上栈 `jn_gc_handle_acquire_raw`）的四大触发点全集**：
     当读取托管堆内部字段 `parent.next`（底层为 8B 裸指针 `T*`）时，凡处于以下 4 种位置，编译器均在求值点自动织入 `JnGcHandle h = jn_gc_handle_acquire_raw(raw_ptr)`（若 `hdr->handle_idx != NONE` 则 `root_rc++` 复用原槽位，否则分配新槽位并写回 `hdr->handle_idx`）：
     * ① 绑定至局部栈变量：`val cur = parent.next`；
     * ② 模式匹配解构绑定：`if parent.next is some(child)` 或 `guard parent.next is some(child)`；
     * ③ 作为函数返回值向上返回：`return parent.next`；
     * ④ 作为**含有 `effects [AllocGC]` 的函数/方法调用**的接收者（Receiver）或实参（如 `parent.next.realloc_and_count()`），调用结束后在语句末尾自动织入临时句柄 `jn_gc_handle_release(h)`。
     * *(注：若仅作纯链式标量读取 `parent.next.id`，或传给不含 `effects [AllocGC]` 的纯计算子函数，则直接传递裸指针 `T*`，0 句柄池开销。)*

---

### 🔧 `PATCH-08`：指向 Immix GC 堆内数据的视图跨 `AllocGC` 安全点保护与 24B `String` 句柄语义
* **目标位置**：分卷 01 §6.1、分卷 16 §5、形式化规范 §4.3 法则 5 & §8.1
* **漏洞复现**：
  ```jenny
  pub fn view_into_gc_across_alloc(doc: ^GcDocument) -> i64 effects [AllocGC] {
      val s: str = doc.title.as_str() // s 指向 Immix 堆内字节
      val trigger = ^GcNode { id: 1 } // ❌ E0215_GC_VIEW_ACROSS_SAFEPOINT（若 GC 压缩搬迁 doc，s 将悬垂！）
      return s.len() + trigger.id
  }
  ```
* **规范修补条文**：
  1. **GC 堆派生视图跨安全点禁令（`E0215_GC_VIEW_ACROSS_SAFEPOINT`）**：若视图变量 $v$（满足 $\text{IsView}(\text{Type}(v))$）的溯源集合 $\text{Origin}(v)$ 中包含任何满足 $\text{GcTrace}(\tau)$ 的变量（如 `^T` 托管对象或可能驻留 GC 堆的 `String`），则在 $v$ 的活跃区间 $\text{Live}(v)$ 内的任意程序点 $p$，**严禁执行任何具有 `effects [AllocGC]` 的分配或函数调用**（违者报 **`E0215_GC_VIEW_ACROSS_SAFEPOINT`**，引导 AI 将视图读取移至分配之后、提前提取标量结果、或克隆为独立 `String`）。
  2. **16B 四态编码 SSO `String` 对称位域布局与双轨切片安全（`slice` vs `sub_string`）**：
     * `String`（`JnString`）由原 24B 压缩为 **16 字节（128-bit，与 `str` 等宽，双寄存器传递，64B 缓存行精确对齐 4 个元素）**，最高 2 位 `tag : 2`（Bits `126..127`）4 个编码值 100% 满载区分四种形态：
       1. **`static_mode` (`tag == 0b00`)**：`{ ro_ptr: 64, len: 62, tag: 2 }` —— 与 `str` 二进制位 100% 同构（0 指令转换，0 RC）；
       2. **`heap_full_mode` (`tag == 0b01`)**：`{ ptr: 64, len: 62, tag: 2 }` —— 堆共享完整母串，头部 `JnStrHeapHdr { rc, hash_cache }` 恒位于 `((JnStrHeapHdr*)ptr) - 1`（`ptr - 8`），独享 `hdr->hash_cache` $O(1)$ 幂等哈希缓存；
       3. **`sso_mode` (`tag == 0b10`)**：`{ inline_bytes[15]: 120, len: 4, reserved: 2, tag: 2 }` —— $0\sim 15$ 字节 100% 栈内联零堆分配；
       4. **`heap_slice_mode` (`tag == 0b11`)**：`{ ptr: 64, len: 31, hdr_offset: 31, tag: 2 }` —— 堆共享引用计数子串，`len` 与 `hdr_offset` 严格对称各占 `31 bits`（上限同为 `2GiB`），通过 `ptr - hdr_offset` 定位母块 `hdr` 维护 `rc`，且求哈希时因 `tag == 0b11` 不触碰母串 `hdr->hash_cache`，彻底杜绝母子串哈希污染！
     * **双轨切片防悬垂**：
       * `s.slice(start, len) -> str` 返回借用视图（冻结 `s` 报 `E0202`；默认只读借用形参 `s: String` 传 `const JnString*` 保证 SSO 栈内地址有效；禁止从局部/`own`/临时右值 `String` 切出逃逸 `str` 报 `E0207`）；
       * `s.sub_string(start, len, detach: bool = false) -> String ! StrError` 返回拥有型子串（`len <= 15` 自动进 SSO 脱钩；`len > 15` 时默认 `detach = false` 严格执行零拷贝共享返回 `0b11` 子串，若 `new_hdr_offset >= 2GiB || len >= 2GiB` 超出 31-bit 阈值则直接报错/panic 绝不隐式拷贝；仅当调用者显式传入 `detach: true` 时才独立分配拷贝为 `0b01` 完整母串）。

---

### 🔧 `PATCH-09`：Immix 堆的线程/串行域私有公理与结构化并发 `FiberScope` / `ACTION_CANCEL` 生命期闭环
* **目标位置**：分卷 16 §1.2、分卷 01 §6.3、形式化规范 §4.5 & §7
* **测试与验证场景**：
  ```jenny
  // 1. 合法：子纤程借用父栈视图 []i64，由 FiberScope 保证先于父栈帧结束
  pub fn structured_view_ok(data: []i64) -> i64 ! effects [Async] {
      var scope = FiberScope.new()
      scope.spawn(fn[data]() -> i64 { return data[0] })
      return scope.join_all().await?
  }

  // 2. 取消路径：ACTION_CANCEL 仅释放挂起点处仍处于 Alive 的局部帧变量
  pub fn cancel_safe(mut scope: FiberScope) -> void ! effects [Async] {
      var buf = *RawBuf.new(64)!
      scope.spawn(*fn[own buf]() -> i64 ! effects [Async] {
          yield_now().await?    // 若在此挂起点被 race_first 取消，buf 处于 Alive -> 自动织入 RawBuf_drop
          consume(own buf)      // 若已越过此点（buf 为 Moved），取消时自动跳过 drop
          return 0
      })
      scope.race_first().await?
  }
  ```
* **规范修补条文**：
  1. **Immix 托管堆与句柄池的线程/Strand 私有不变量（修复 `GAP-M8`）**：在分卷 16 §1 明文规定——`JnGcHandlePool` 与 `JnImmixHeap` 实例为 **OS 线程（或 `SyncContext.StrandSerial` 逻辑串行域）私有**，因此 `root_rc++ / --` 与 `jn_immix_alloc` 全程采用**零原子指令开销的普通算术操作**，且 GC 仅在当前线程自身的 `effects [AllocGC]` 分配点同步触发（无需跨线程全局 Stop-The-World 信号中断）。含可变字段的 `^T` 静态标记为 `!Send`（禁止跨 `WorkStealing` 线程直接共享，违者报 `E0704`）。
  2. **`FiberScope` 父栈借用与 `ACTION_CANCEL` 状态驱动析构（修复 Review 1 §3.6）**：
     * 仅 `FiberScope.spawn`（受 `ensures self.active_count == 0` 作用域屏障保护）允许捕获父栈视图 `fn[data]`；任何脱离作用域的 `spawn_detached` 若捕获栈借用视图或栈变量，一律静态报 **`E0205_STACK_CLOSURE_ESCAPE`**；
     * 异步状态机 `<Fn>_step(mut frame, ACTION_CANCEL)` 由编译器按每个挂起点编号 `__state = k` 生成精确的 switch 分支，**仅对在该挂起点 $k$ 处满足 $\sigma(v) == \texttt{Alive}$ 的帧内字段执行 LIFO 析构**。

---

### 🔧 `PATCH-10`：`static` 模块级静态变量的初始化根锚定与 `@scoped` 禁令
* **目标位置**：分卷 01 §6.4、分卷 16 §3.1
* **规范修补条文（修复 `GAP-M9`）**：
  1. **严禁全局静态持有 `@scoped` 宿主资源**：模块级 `static` 变量严禁包含具有阻塞/系统句柄副作用的 `@scoped` 类型（如 `File`、`TcpStream`、`OsMutex`），违者报 **`E0213_SCOPED_RESOURCE_IN_GC_HEAP`**（扩展为 `E0213_SCOPED_RESOURCE_ESCAPE`）。
  2. **静态 `^T` 永生根锚定（Immortal Root）与静态 `*T` 退出回收**：若 `static` 变量持有 `^T` 或 `String`，模块初始化函数将其句柄标记为 `JN_GC_HANDLE_IMMORTAL`（常驻 `active_head`，`root_rc` 永不递减归零）；若持有纯内存 `*T`，自动注册至运行时 `jn_rt_atexit` 逆序清理表。

---

### 🔧 `PATCH-11`：`T ! E` 与 `AnyError` 错误载荷的移动所有权与丢弃析构协议
* **目标位置**：分卷 01 §6.3、形式化规范 §5.3 & §8.1
* **规范修补条文（修复 `GAP-M10`）**：
  1. **错误传播的移动语义（Zero-RC Unwinding）**：`raise ErrVariant(...)` 与后缀 `?` 传播的 16 字节错误值 `{ code: u64, payload: i64 }` 严格遵循 **`own` 所有权移动语义**——沿着调用栈向上 `?` 冒泡期间不触发任何 `retain`/`release` 或深拷贝。
  2. **错误载荷消费与丢弃自动析构（`drop_payload_fn`）**：编译器在只读错误注册表 `__jn_error_registry[code]` 中为每个携带 `UniqueMove`、`String` 或 `^T`（含 Tier-3 `^PayloadStruct`）的错误变体自动生成 `drop_payload_fn(int64_t payload)`。当错误在 `guard ... else (err) { ... }` 或 `try/catch` 块中被捕获后，若未重新 `raise err`，编译器在错误处理块退出处自动调用 `__jn_error_drop(err)` 释放载荷中的句柄或独占内存。

---

## 3. 诊断码全集核对表（零撞车修正后）

| 诊断码 | 规范名称 | 覆盖规则 |
| :--- | :--- | :--- |
| **`E0201`** | `E0201_USE_AFTER_OWN` | `own` 转移后再次访问，或循环回边未恢复 `Alive` 跨步消费（`PATCH-03`） |
| **`E0202`** | `E0202_CONFLICTING_MUT_BORROW` / `E0202_VIEW_INVALIDATION` / `E0202_ARENA_INVALIDATION` | 可变借用别名冲突、视图活跃期修改源容器、Arena 指针活跃期调用 `arena.reset()` |
| **`E0203`** | `E0203_VIEW_STRUCT_ESCAPE` | 将含 `str`/`[]T` 的视图装入 `*T`、`^T`、`pub error` 载荷或非视图结构体字段（`PATCH-01`） |
| **`E0205`** | `E0205_STACK_CLOSURE_ESCAPE` | 含借用捕获的栈闭包逃逸出函数或传入 `spawn_detached`（`PATCH-09`） |
| **`E0206`** | `E0206_CLOSURE_BORROW_IN_HEAP_FN` | `*fn[...]` 或 `^fn[...]` 试图捕获局部栈借用变量 |
| **`E0207`** | `E0207_LOCAL_VIEW_RETURN_ESCAPE` | 返回局部栈数组/容器视图、返回 `UniqueMove` 的 `own` 形参视图、或绑定活过当前语句的临时对象视图（`PATCH-01`） |
| **`E0208`** | `E0208_MOVE_OUT_OF_SHARED_GC` | 试图从共享托管对象 `^T` 中 `own` 移出内部独占字段 `*U` |
| **`E0209`** | `E0209_LOCAL_ARENA_ESCAPE` / `E0209_ARENA_PTR_ESCAPE` | `*in(local)` 跨函数/跨 `.await`/赋给循环外变量（`PATCH-04`），或跨 Arena 违背声明先序偏序 $b \prec_{\text{decl}} a$ / 伪装转为 `own *T`（`PATCH-06`） |
| **`E0211`** | `E0211_IMPLICIT_MOVE_FORBIDDEN` | 对 `UniqueMove` 类型执行无 `own` 前缀的隐式移动赋值 |
| **`E0212`** | `E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN` | 闭包未在 `[...]` 中显式声明外层捕获变量 |
| **`E0213`** | `E0213_SCOPED_RESOURCE_IN_GC_HEAP` | 将含宿主 I/O 或同步副作用 `drop` 的 `@scoped` 资源装入 `^T`、Arena 或 `static`（`PATCH-10`） |
| **`E0214`** | `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP` | 在自定义 `pub fn drop(own self)` 之外拆解移动该类型的成员字段（`PATCH-02`） |
| **`E0215`** | `E0215_GC_VIEW_ACROSS_SAFEPOINT` | 指向 `^T` 或 GC 堆内部的视图在活跃区间内跨越 `effects [AllocGC]` 分配安全点（`PATCH-08`） |
| **`W0210`** | `W0210_PREFER_LOCAL_ARENA` | 局部未逃逸 `*T` 建议改写为 `*in(local) T` |
| **`W0215`** | `W0215_SUBOPTIMAL_CAPACITY_RESERVATION` | `@spin(profile_capacity)` 检测到容器或 Arena 预留容量偏离运行期 $P_{99}$ |
