# 纸面推演 01：内存模型、双轨 Arena 与句柄池 GC 完备性及正确性验证 (`Memory Model Dry-Run`)

> **推演对象**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01：内存模型、三态所有权与双轨 Arena）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16：全局句柄池 `JnGcHandlePool` + 堆内直连指针 Immix GC）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（§4 所有权与生命期形式化语义）
>
> **推演目标**：通过构造覆盖**正常路径、复杂组合路径与极端边界（Corner Cases）**的 6 大类、20 个具体 Jenny v2.0 代码场景，逐行推演编译器静态状态机与运行期 C/ABI 行为，检验当前设计的**表达完备性（Completeness）**与**内存安全正确性（Soundness：零 UAF、零 Double-Free、零泄漏、零 GC 悬垂指针）**。
>
> **复审状态（2026-10-20）**：第 0–7 节保留为初稿。对照 [`01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md) §5–§6、[`16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md) §3–§4 与 [`JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md) §4 之后，初稿“5 个规范未闭合漏洞”的定性过强。复审结论、应收回的补丁，以及初稿未覆盖的逃逸边，见 **§8**。

---

## 0. 核心推演结论速览（Executive Summary）

通过本次纸面推演，我们验证了三态存储（`T` / `*T` / `^T`）$\times$ 三态参数（借用 / `mut` / `own`）$\times$ 双轨 Arena（`local` / `BumpArena`）的主干设计自洽，但**在极端交叉场景下精准揪出了 5 个此前规范未完全闭合的深水区隐患（Soundness Gaps）**，并在本文中给出了精确的修补公理：

| 漏洞编号 | 推演发现的边界隐患 (Corner-Case Vulnerability) | 严重度 | 触发场景 | 形式化修补方案 (Proposed Fix) |
| :--- | :--- | :--- | :--- | :--- |
| **GAP-M1** | **无 `'a` 标注下的“悬垂视图返回”（Dangling View Return）** | 🔴 致命 (UAF) | 函数返回 `str` / `[]T` 或含视图 `struct`，但其底层数据源来自函数内栈数组 `[N]T`、`*in(local) T` 或 `own` 参数（在函数退出时即销毁） | **视图返回值溯源公理 (`E0216_DANGLING_VIEW_RETURN`)**：返回类型含视图时，返回表达式的数据源必须 100% 溯源至只读/可变借用形参（非 `own` 形参）或 `static` 常量 |
| **GAP-M2** | **存活变量重赋值与循环跨迭代 Move（Re-assignment Leak & Loop Move）** | 🔴 致命 (Leak / UAF) | 对处于 `Alive` 或 `PartiallyMoved` 状态的 `var p: *T` 重新赋值导致旧堆块泄漏；或在循环体内 `own` 消费循环外变量且未重赋值 | **重赋值前置清理法则**（对 `Alive`/`PartiallyMoved` 左值重赋值前自动织入旧值析构）+ **循环回边不动点约束**（$\text{State}_{\text{loop\_end}} \sqsubseteq \text{State}_{\text{loop\_entry}}$，否则报 `E0201`） |
| **GAP-M3** | **热循环内 `*in(local) T` 撑爆 16MB TLS 帧缓冲** | 🟠 高危 (OOM) | 在百万次 `for`/`while` 循环体内分配临时 `*in(local) T`，若仅在函数出入口 `save`/`restore`，循环中途水位线永不回退 | **循环体词法域自动水位线折叠（Loop-Scoped Watermark Folding）**：对生命期严格闭合于循环体内的 `*in(local) T`，在每次迭代末尾自动织入 `__loop_mark` 回退 |
| **GAP-M4** | **嵌套多 `BumpArena` 跨代悬垂引用与 `*in(arena) T` 混入独占 `*T` 误调 `free()`** | 🔴 致命 (UAF / Invalid Free) | ① 短命 `inner_arena` 对象挂入长命 `outer_arena` 对象字段；② `*in(arena) T` 赋给普通 `*T` 字段导致宿主析构时对 Arena 地址调用 `jn_box_free` | **Arena 词法深度单调律 (`E0217_CROSS_ARENA_LIFE_INVERSION`)** + **Arena 指针禁止转为 `own *T` 独占所有权 (`E0208`)**（仅允许借用传参或同域挂载） |
| **GAP-M5** | **堆内直连 `^T` 裸指针读取上栈或借用跨越 GC 压缩安全点（Compaction & Unlink Hazard）** | 🔴 致命 (GC UAF) | 托管堆内 `parent.next` 存 8B 裸指针 `Node*`（`root_rc == 0`），当读取到栈局部变量或借用传参期间触发 `parent.next = none` + `jn_immix_collect()` 移动压缩 | **基于 `effects [AllocGC]` 的静态安全点锚定律**：① 堆内字段读至栈变量/返回值时自动调用 `jn_gc_handle_from_raw` 锚定句柄；② 栈上 `^T` 借用传参统一传 `JnGcHandle*`（0 RC 开销且天然防移动失效）；③ 仅当实参为堆内字段表达式且被调函数含 `effects [AllocGC]` 时自动包裹临时句柄守卫 |

---

## 1. 场景组一：栈值 (`T`) 与二等公民栈视图 (`str`, `[]T`, 含视图结构体)

### 场景 1.1：基础三态传参与隐式视图结构体识别
```jenny
pub struct PacketView {
    pub topic: str       // 含 `str`，编译器自动将 PacketView 标记为 IsViewStruct = true
    pub payload: []u8    // 含 `[]u8`
}

pub fn inspect_packet(pkt: PacketView) -> i64 {
    return pkt.topic.len() + pkt.payload.len()
}

pub fn run_basic_view() -> i64 {
    val raw_topic: str = "sensor/temp"
    val raw_bytes: [4]u8 = [10, 20, 30, 40]
    val pkt = PacketView {
        topic: raw_topic,
        payload: raw_bytes.as_slice()
    }
    val n1 = inspect_packet(pkt)   // 默认只读借用，pkt 100% 继续有效
    val n2 = inspect_packet(pkt)   // 可连续复用
    return n1 + n2
}
```
* **推演分析**：
  * `PacketView` 无需 `view struct` 或 `<'a>`，由 `TypeChecker` 自动标记 `is_view_type = true`。
  * `inspect_packet(pkt)` 编译为 `inspect_packet(&pkt)`（或双 16B 切片按寄存器/常引用传递），零拷贝、零堆分配、零引用计数。
  * **结论**：✅ 完备且正确。

---

### 场景 1.2：试图将含视图结构体装入 `*T`、`^T` 或容器（静态拦截验证）
```jenny
pub struct BadHolder {
    pub saved: PacketView // 自动传染：BadHolder 也成为 IsViewStruct = true
}

pub fn attempt_escape(pkt: PacketView) -> void {
    // 情况 A：直接装箱至原生堆或 GC 堆
    val b1 = *PacketView { topic: pkt.topic, payload: pkt.payload } // ❌ E0207_VIEW_ESCAPE
    val b2 = ^PacketView { topic: pkt.topic, payload: pkt.payload } // ❌ E0207_VIEW_ESCAPE

    // 情况 B：间接嵌套进另一个 struct 后再装箱
    val b3 = *BadHolder { saved: pkt }                              // ❌ E0207_VIEW_ESCAPE

    // 情况 C：推入堆容器 Vec<T>
    var list = Vec<PacketView>.new()                                // ❌ E0207_VIEW_ESCAPE (泛型实参约束 T: !IsViewStruct)
}
```
* **推演分析**：
  * `IsViewStruct` 属性在结构体字段组合时具有**自底向上传递性（Transitive Contagion）**，且所有堆分配算子（`*T`, `^T`, `*in(arena) T`）及堆容器泛型参数 `T` 均隐含编译期约束 `T: ValueSafe (!IsViewStruct)`。
  * **结论**：✅ 完备且正确。

---

### 🔍 场景 1.3（边界深水区 — 发现 GAP-M1）：函数返回视图时的“数据源溯源”问题

**问题构造**：既然 Jenny 废除了 `<'a>` 生命周期标注，那么函数到底能不能返回 `str`、`[]T` 或 `PacketView`？
在标准库中，我们大量需要诸如 `fn sub_slice(xs: []i64, start: i64, len: i64) -> []i64` 的纯切分函数。但如果写出下面三种代码呢？

```jenny
// ✅ 合法情况：返回的视图源自【只读借用形参 input】
pub fn extract_body(input: []u8) -> []u8 {
    return input.slice(4, input.len())
}

// 🚨 危险情况 A：返回的视图源自【函数内局部栈数组】！
pub fn bad_return_local_array() -> []u8 {
    val local_buf: [8]u8 = [1, 2, 3, 4, 5, 6, 7, 8]
    return local_buf.as_slice() // 若放行，调用方拿到已销毁栈帧的悬垂指针！
}

// 🚨 危险情况 B：返回的视图源自【函数内 local Arena】！
pub fn bad_return_local_arena() -> str {
    val tmp = *in(local) StringBuf.with_capacity(64)!
    return tmp.as_str() // 函数返回时 jn_local_arena_restore(__mark) 已回收 tmp！
}

// 🚨 危险情况 C：返回的视图源自【`own` 消费型形参】！
pub fn bad_return_from_owned_param(own buf: StringBuf) -> str {
    val s: str = buf.as_str()
    return s // 函数退出前 `own buf` 会被编译器自动织入 drop(buf)，s 瞬间悬垂！
}

// 🚨 危险情况 D：调用处传入【未绑定语句级临时对象】并提取视图绑定到局部变量！
pub fn caller_temp_hazard() -> void {
    // make_string_buf() 返回一个全新的 StringBuf（拥有堆内存）
    // extract_str(buf: StringBuf) -> str 借用该临时对象并返回内部切片 str
    val dangling_view: str = extract_str(make_string_buf())
    // 若 make_string_buf() 产生的临时对象在本行分号处立即析构，dangling_view 在下一行即 UAF！
    println(dangling_view)
}
```

* **推演诊断（GAP-M1）**：
  * 原规范 §2.3 仅规定了“禁止将视图存入 `*T`、`^T`、`static`”，但**未形式化定义函数返回视图时的溯源合法性（View Return Provenance）与语句级临时对象生命期规则**！
* **修补公理（纳入规范 §2.3.1）**：
  1. **视图返回值溯源定理（`E0216_DANGLING_VIEW_RETURN`）**：当函数返回类型 $R$ 为视图类型（`str`、`[]T` 或 `IsViewStruct`）时，编译器在函数内执行轻量级数据流污点追踪（Provenance Taint Tracking）——`return expr` 中构成视图底座的每一个切片指针，其根源（Root Provenance）**必须且只能**来自：
     * 当前函数的**只读借用形参（`x: T`）或可变借用形参（`mut x: T`）**；或
     * 全局只读字面量 / `static` 常量。
     * **严禁**溯源至函数局部栈变量（`[N]T`、局部 `String`/`StringBuf`/`Vec`）、`*in(local) T` 分配块、或当前函数的 **`own x: T` 形参**（因为 `own` 形参在函数退出时销毁），违者静态报错 `E0216_DANGLING_VIEW_RETURN`。
  2. **多借用形参保守交集规则**：若函数同时接收多个借用形参 `fn pick(a: str, b: str) -> str`，无需像 Rust 那样写 `<'a, 'b>`，编译器静态将返回值视图的借用源集合记为 $\text{Prov}(R) = \{a, b\}$。在调用处 `val r = pick(x, y)`，只要 `r` 仍处于活跃读取期（Live Range），原变量 `x` 与 `y` 均处于被借用锁定状态（期间禁止对 `x` 或 `y` 执行 `own` 转移或扩容重分配）。
  3. **临时实参借用禁令（或自动提升）**：当调用返回视图的函数 `val r: str = extract_str(make_string_buf())` 时，若被借用的实参是一个**右值临时对象且含有独占堆析构（`HasDrop`）**，编译器报错 `E0216_TEMPORARY_BORROW_DROPPED` 并提示 AI 显式拆分为两行 `val buf = make_string_buf(); val r = extract_str(buf)`（保持 100% 白盒显式生命期，拒绝 C++ 隐式临时对象生命期延长黑魔法）。

---

## 2. 场景组二：原生独占堆 (`*T`)、所有权转移与字段级两阶段析构

### 场景 2.1：提前返回、`?` 错误传播与分支部分转移（`PartiallyMoved`）
```jenny
pub struct DbConn {
    pub fd: i64 = -1
    pub rx_buf: RawBuf
    pub tx_buf: RawBuf
}

impl DbConn {
    pub fn drop(own self) -> void {
        if self.fd >= 0 {
            os_close(self.fd) // 第 1 阶段：用户自定义外部句柄清理
        }
        // 第 2 阶段：编译器自动按声明逆序级联释放 self.tx_buf -> self.rx_buf
    }

    // 拆解方法：移交 rx_buf，其余字段原地销毁
    pub fn into_rx_buf(own self) -> RawBuf {
        if self.fd >= 0 {
            os_close(self.fd)
        }
        return own self.rx_buf
        // 函数退出时：
        // - self.rx_buf 状态为 Moved（跳过析构）
        // - self.tx_buf 状态为 Alive（自动调用 RawBuf_drop(&self.tx_buf)）
        // - 注意：由于用户已显式拆解 `own self` 的内部字段，不再重复调用 `DbConn.drop(own self)`！
    }
}
```
* **推演分析（发现细节规则）**：
  * 注意看 `into_rx_buf(own self)`：如果一个类型定义了 `pub fn drop(own self)`，同时又在某个消费方法 `into_rx_buf(own self)` 中执行了**字段级部分转移（`return own self.rx_buf`）**，会发生什么？
  * 如果编译器在 `into_rx_buf` 结尾再去调用 `DbConn.drop(own self)`，而此时 `self.rx_buf` 已经被移走了，那么 `DbConn.drop` 函数体如果访问了 `self.rx_buf` 就会触发 UAF！
  * **精确规则锁定**：
    1. 对于定义了自定义 `pub fn drop(own self)` 的结构体 `T`，**仅允许在 `T` 自身的 `impl T` 内部方法中拆解移动其字段**（外部模块不可拆解含自定义 `drop` 的结构体字段）；
    2. 当 `impl T` 的某个 `own self` 方法内部发生了字段级 `own self.field` 转移（使 `self` 进入 `PartiallyMoved` 状态）时，编译器视为开发者已接管该方法的拆解逻辑：**不再自动调用顶层 `T.drop(own self)`，而是仅对退出时仍处于 `Alive` 状态的剩余字段执行字段级析构级联**（若开发者忘记处理非内存外部资源且未显式标记，可通过静态 Linter 提醒）。

---

### 🔍 场景 2.2（边界深水区 — 发现 GAP-M2）：存活变量重赋值（Re-assignment）与循环内消费

**问题构造**：当一个 `var p: *Node` 处于不同状态时被重新赋值，或者在循环中被 `own` 转移时：

```jenny
pub fn test_reassign_and_loop(n: i64) -> void {
    // 情况 A：对处于 Alive 状态的 var 重新赋值
    var p = *Node { id: 1 }     // p: Alive (堆块 #1)
    if n > 0 {
        p = *Node { id: 2 }     // 🚨 此时 p 原先指向的堆块 #1 必须先被自动释放！
    }
    consume(own p)              // 释放堆块 #1 或 #2

    // 情况 B：分支条件转移后再重新赋值（动态死活混合态）
    var q = *Node { id: 10 }    // q: Alive (堆块 #10)
    if n == 42 {
        consume(own q)          // then 分支：q 变为 Moved
    }
    // 汇合点（Join Point）：q 在 then 分支是 Moved，在 else 分支是 Alive！
    q = *Node { id: 20 }        // 🚨 汇合后重赋值：若 else 分支未释放堆块 #10 就直接覆盖，堆块 #10 泄漏！

    // 情况 C：循环体内消费循环外声明的变量
    var runner = *Node { id: 99 }
    var i: i64 = 0
    while i < n {
        consume(own runner)     // 🚨 第 1 次迭代消费了 runner，第 2 次迭代将 Double-Free / UAF！
        i = i + 1
    }
}
```

* **推演诊断（GAP-M2）**：
  1. **情况 A（`Alive` 态重赋值）**：在 `p = new_val` 之前，编译器必须在赋值点原地织入 `__Jenny_Drop_Node(p); jn_box_free(p);`，然后才能写入新指针，状态保持 `Alive`。
  2. **情况 B（分支死活不一致后的汇合点）**：若 `if` 分支改变了 `q` 的状态（一边 `Moved`、一边 `Alive`），在控制流汇合点（CFG Join Node）处：
     * **方案 1（编译期分支对齐补偿 — Zero-Flag Normalize）**：如果在汇合点之后 `q` **不再被读取，而是直接退出作用域或被立即重赋值 `q = ...`**，编译器直接在未转移的那个分支末尾（`else` 隐式块末尾）补齐 `drop(q)`，使汇合点状态统一归一化为 `Moved`（无需运行期布尔标志位 `bool __q_alive`）！
     * **方案 2（禁止动静混合悬空 — `E0218_BRANCH_OWNERSHIP_ASYMMETRY`）**：若汇合后既不重赋值又试图读取 `q`，直接静态报错 `E0201_USE_AFTER_MOVE`。
  3. **情况 C（循环跨迭代不变式）**：对于在循环外声明的变量 `v`，循环体入口状态 $\text{State}_{\text{in}}$ 与循环体回边出口状态 $\text{State}_{\text{back\_edge}}$ 必须满足**循环所有权守恒律**：
     $$\text{State}_{\text{back\_edge}}(v) = \text{State}_{\text{in}}(v)$$
     若循环体内 `consume(own runner)` 后未在同一次迭代内全部重新赋值为 `Alive`，则 $\text{State}_{\text{back\_edge}}(\text{runner}) = \text{Moved} \neq \text{Alive}$，编译器静态报错 `E0201_LOOP_CARRIED_USE_AFTER_MOVE`。

---

## 3. 场景组三：双轨 Arena (`*in(local) T` & `*in(arena) T`) 与变长容器自适应溢出

### 🔍 场景 3.1（边界深水区 — 发现 GAP-M3）：百万次热循环中的 `*in(local) T` 水位线暴涨

**问题构造**：
```jenny
pub fn process_batch(items: []RawItem) -> i64 {
    var total: i64 = 0
    for item in items { // 假设 items.len() == 1,000,000
        // 每次迭代在 local Arena 分配一个 256B 的临时解析节点，仅在当次迭代内使用
        val parsed = *in(local) ParsedItem.from(item)
        total = total + parsed.score()
    }
    return total
}
```
* **推演诊断（GAP-M3）**：
  * 如果编译器机械地只在**函数入口**插入 `val __fn_mark = jn_local_arena_save()`、只在**函数出口**插入 `jn_local_arena_restore(__fn_mark)`，那么上面这个 `1,000,000` 次的循环会在函数返回前累积消耗 $1,000,000 \times 256\text{B} \approx 256\text{MB}$ 的 TLS `local_arena` 内存，瞬间撑爆 16MB 默认栈缓冲！
  * 但如果编译器无脑在每次循环末尾都回退整个 `local_arena`，又会破坏下面这种合法代码：
    ```jenny
    pub fn build_last_valid(items: []RawItem) -> i64 {
        var best: *ParsedItem? = none // 声明在循环外！
        for item in items {
            val cand = *in(local) ParsedItem.from(item)
            if cand.score() > 100 {
                best = some(cand) // cand 的引用逃逸到了循环外变量 best！
            }
        }
        return if best is some(b) { b.score() } else { 0 }
    }
    ```
* **修补公理（纳入规范 §3.2.1：循环体词法域自动水位线折叠 `Loop-Scoped Watermark Folding`）**：
  * 编译器对循环体（`for` / `while`）内的 `*in(local) T` 执行**循环内逃逸检查（Intra-Function Loop Escape Check）**：
    1. **情况 1（循环内闭合 — Loop-Confined）**：若循环体内所有的 `*in(local) T`（以及在其上创建的 `Vec.in_local_arena`）均**未赋值给循环外声明的变量/容器**，编译器自动将 `save`/`restore` 下沉至**单次循环迭代边界**：
       ```c
       for (int64_t __i = 0; __i < items.len; ++__i) {
           JnArenaMark __loop_mark = jn_local_arena_save();
           ParsedItem* parsed = jn_local_arena_alloc(sizeof(ParsedItem), ...);
           total += ParsedItem_score(parsed);
           jn_local_arena_restore(__loop_mark); // 每次迭代结束立即 O(1) 归零复用！峰值内存仅 256B！
       }
       ```
    2. **情况 2（跨迭代保留 — Loop-Escaping）**：若某个 `*in(local) T` 赋值给循环外变量（如 `best = some(cand)`），则该分配归属函数级 `__fn_mark`，同时编译器发出静态性能诊断 `W0219_LOCAL_ARENA_IN_LOOP_ACCUMULATION`，提醒开发者/AI 该循环会按迭代次数线性累积 `local` Arena 内存。

---

### 场景 3.2：显式 `BumpArena` 内变长容器的三阶段扩容与溢出降级推演
```jenny
pub fn build_index(words: []str) -> i64 ! MemError {
    var arena = BumpArena.with_capacity(4096)!
    var bucket_a = Vec<i64>.in_arena(mut arena, 4)! // 阶段 1：初始 RawBuf (32B) 位于 arena 尾端
    
    // 连续 push 8 个元素（超过初始容量 4）：
    // 此时 bucket_a.buf 恰位于 arena.bump_ptr 尾端 -> 触发【阶段 2：尾端零拷贝原地推高 bump_ptr】！
    for i in 0..8 {
        bucket_a.push(i)!
    }

    // 在同一个 arena 中分配另一个对象，挡住 bucket_a.buf 的尾端：
    val separator = *in(arena) NodeHeader { magic: 0x1234 }

    // 再次向 bucket_a 推入元素（触发扩容 8 -> 16）：
    // 此时 bucket_a.buf.end != arena.bump_ptr -> 触发【阶段 3：平滑溢出降级至全局堆 (Spill-to-Heap)】！
    // 内部自动：malloc(128B) + memcpy + RawBuf.is_spilled = true + 挂入 arena.cleanup_head
    for i in 8..16 {
        bucket_a.push(i)!
    }

    return bucket_a.len()
    // 作用域结束：编译器自动织入 BumpArena_drop(&arena)
    // 1. 遍历 arena.cleanup_head -> 自动调用 RawBuf_drop_spilled 释放 bucket_a 溢出到全局堆的 128B 缓冲
    // 2. 一次性释放 arena 自身的 4096B 块
}
```
* **推演分析**：
  * Wait — 这里推演出一个极关键的底层指针实现细节（**关键验证点**）：
  * 在阶段 3 中，当 `bucket_a.push(i)` 触发溢出降级并打算往 `arena.cleanup_head` 挂载清理钩子 `JnArenaCleanupNode { prev, drop_fn, obj_ptr }` 时：
    * 如果 `obj_ptr` 指向的是栈局部变量 `bucket_a.buf` 的栈地址（`&bucket_a.buf`），要是 `bucket_a` 这个值结构体后来在栈上发生了移动（比如 `val moved_vec = own bucket_a`），那么 `arena.cleanup_head` 里记录的栈地址 `&bucket_a.buf` 就会失效！
    * **解决方案（极其干净）**：当 `RawBuf` 从 Arena 溢出到全局堆时，`jn_arena_realloc_or_spill` 直接在全局堆上多分配 16 字节头部（即分配 `[JnArenaCleanupNode (16B) | Data Payload (new_cap)]`），将这个堆头部的 `JnArenaCleanupNode` 直接链入 `arena.cleanup_head`！若后续该溢出缓冲再次 `realloc` 扩容，只需原地更新链表节点或直接释放堆块即可，**100% 与栈上 `Vec`/`RawBuf` 结构体自身的栈移动解耦**！
  * **结论**：通过将 `JnArenaCleanupNode` 内嵌在溢出堆块的 Header 中（而非指向栈上 `Vec` 变量地址），彻底消除了栈上移动 `Vec` 导致清理链表悬垂的隐患！

---

### 🔍 场景 3.3（边界深水区 — 发现 GAP-M4）：多 `BumpArena` 跨代引用与 `*in(arena) T` 混入 `*T`

**问题构造**：
```jenny
pub struct TreeNode {
    pub val: i64
    pub child: *TreeNode? = none
}

pub fn multi_arena_hazard() -> void ! MemError {
    var outer_arena = BumpArena.with_capacity(4096)!
    var root = *in(outer_arena) TreeNode { val: 1, child: none }

    if true {
        var inner_arena = BumpArena.with_capacity(1024)!
        val leaf = *in(inner_arena) TreeNode { val: 2, child: none }
        
        // 🚨 隐患 A：将短命 inner_arena 中分配的 leaf 挂入长命 outer_arena 的 root.child！
        root.child = some(leaf)
        // 子块结束：inner_arena 被销毁！此时 root.child 变成悬垂指针！
    }

    // 🚨 隐患 B：将 *in(outer_arena) 分配的节点混入普通原生堆 *TreeNode！
    var heap_node = *TreeNode { val: 0, child: some(root) }
    // 函数结束时：heap_node 执行析构级联 __Jenny_Drop_TreeNode，
    // 会对 heap_node.child (即位于 outer_arena 内部的 root) 调用 jn_box_free(root) (即 OS free())！
    // 对 Arena 内部偏移地址调用 OS free() 将直接导致 glibc/ucrt 堆损坏崩溃 (Invalid Free)！
}
```

* **推演诊断（GAP-M4）**：
  * 这个场景揭示了 `*in(arena) T` 与独占堆 `*T` 之间必须划清的两条红线：
    1. **为什么隐患 B 会发生？** 因为普通 `*T` 代表**“持有独立 `malloc` 块所有权、析构时必须调 `jn_box_free`”**；而 `*in(arena) T` 的内存块归 `arena` 统管，绝不能由单个指针调用 `jn_box_free`！
    2. **为什么隐患 A 会发生？** 因为不同 `BumpArena` 实例具有不同的词法作用域深度（Lexical Scope Depth），短命 Arena 的对象绝不能逃逸进长命 Arena 的对象字段中！
* **修补公理（纳入规范 §3.2.2：Arena 区域归属与词法深度单调律）**：
  1. **`*in(arena) T` 与独占 `*T` 的类型区分**：
     * `*in(arena) T`（以及 `*in(local) T`）在类型检查器中携带区域标记 `RegionPtr<T, ArenaId>`，它**可以零成本隐式退化为只读借用 `x: T` 或可变借用 `mut x: T`**（因此所有普通函数 `fn calc(mut n: TreeNode)` 均可直接接收 `*in(arena) TreeNode`，无需任何改动！）。
     * 但 `RegionPtr<T, ArenaId>` **严禁隐式转换为独占所有权 `own *T`**（包括禁止赋给普通 `*T` 结构体字段或作为 `*T` 返回），违者报 `E0208_ARENA_ESCAPE`（从而 100% 杜绝隐患 B 中对 Arena 内部地址误调 `jn_box_free`）。
  2. **Arena 内部对象互指与词法深度单调律（`E0217_CROSS_ARENA_LIFE_INVERSION`）**：
     * 当结构体定义用于在 Arena 内部构建图/树（如 AST 节点、DOM 节点）时，其子节点字段声明为区域指针或切片，或者当执行 `parent.child = child` 跨指针赋值时，编译器校验两者的关联区域深度：
       $$\text{ScopeDepth}(\text{Arena}(\text{child})) \le \text{ScopeDepth}(\text{Arena}(\text{parent}))$$
     * 即：**只允许长命（外层）或同层 Arena 的对象被短命（内层）Arena 的对象引用，严禁将内层短命 `inner_arena` 的对象挂载到外层长命 `outer_arena` 的对象字段上**，违者静态报错 `E0217_CROSS_ARENA_LIFE_INVERSION`（100% 杜绝隐患 A）。

---

## 4. 场景组四：托管堆 (`^T`)、全局句柄池 (`JnGcHandlePool`) 与堆内直连指针

### 场景 4.1：未逃逸 `^T` 的 $O(1)$ 确定性即时释放与双向链表循环回收
```jenny
pub struct GcNode {
    pub id: i64
    pub next: ^GcNode? = none
    pub prev: ^GcNode? = none
}

pub fn test_gc_fast_and_cycle() -> i64 effects [AllocGC] {
    // 1. 局部孤立 ^GcNode（从未赋给任何堆内对象的字段）
    val solo = ^GcNode { id: 100 }
    // solo 离开作用域时：root_rc (1 -> 0) 且 !(flags & JN_GC_FLAG_HEAP_ESCAPED)
    // -> 立即在 O(1) 时间内原地回收 Immix 线，0 GC 追踪开销！

    // 2. 构造双向环图
    var a = ^GcNode { id: 1 }   // Handle #1 (root_rc = 1, flags = 0)
    var b = ^GcNode { id: 2 }   // Handle #2 (root_rc = 1, flags = 0)
    a.next = some(b)            // 写屏障：a->next 存 b 的 8B 裸地址，且 b.flags |= HEAP_ESCAPED
    b.prev = some(a)            // 写屏障：b->prev 存 a 的 8B 裸地址，且 a.flags |= HEAP_ESCAPED
    return a.id + b.id
    // 函数退出时：
    // - Handle #1 与 Handle #2 的 root_rc 均降为 0，槽位立即归还 g_handle_pool.free_head
    // - 由于 a 和 b 均带有 HEAP_ESCAPED 标志，其 Immix 内存块留待下次 jn_immix_collect() 自动整环回收
}
```
* **推演分析**：✅ 完全符合分卷 16 设计预期。

---

### 🔍 场景 4.2（边界深水区 — 发现 GAP-M5）：从堆内字段读取 `^T` 上栈、借用期间断链与 GC 压缩移动

**问题构造**：这是本次对分卷 16（全局句柄池 + 堆内 8B 裸指针直连）推演中最关键的一组极端测试！请仔细看以下两段代码：

```jenny
// 🚨 极端情况 A：将堆内直连字段（8B 裸指针）读取到栈变量后，立即断开父节点引用并触发 GC！
pub fn unlink_and_alloc_gc(mut parent: ^GcNode) -> i64 effects [AllocGC] {
    // parent.next 在托管堆内存储的是 8B 裸指针 GcNode*（假设该子节点此刻 root_rc == 0，无活跃句柄！）
    guard parent.next is some(child) else {
        return 0
    }
    // 1. 此时 child 是栈上的局部变量！
    // 2. 紧接着，我们将 parent.next 置为 none（断开了堆内唯一指向 child 的边！）
    parent.next = none
    // 3. 紧接着，我们分配一个大对象，触发了 jn_immix_collect()！
    val trigger = ^GcNode { id: 999 }
    // 🚨 灵魂拷问：因为我们的 GC 100% 不扫描调用栈（只扫描 JnGcHandlePool.active_head），
    // 如果第 1 步 `guard parent.next is some(child)` 只是把 8B 裸指针拷到了栈寄存器里，而没有在
    // JnGcHandlePool 中注册句柄，那么第 3 步 GC 触发时，child 在堆内已断链、在句柄池里又不存在，
    // child 就会被 GC 当作垃圾直接回收或覆盖！下一行访问 child.id 直接 UAF 崩溃！
    return child.id + trigger.id
}

// 🚨 极端情况 B：只读借用传参 `use_node(x: ^GcNode)` 期间触发 Immix 碎片整理移动（Evacuation）！
pub fncallee_allocs_gc(x: ^GcNode) -> i64 effects [AllocGC] {
    val Before = x.id
    // 此处分配新对象，触发了 Immix GC，且 x 所在的碎片页恰好被选中执行【对象移动压缩 (Evacuation)】！
    val dummy = ^GcNode { id: 888 }
    // 🚨 灵魂拷问：如果为了省 RC，调用方把 `x` 解引用成了原始物理地址 `GcNode*` 传进 `callee_allocs_gc` 的 CPU 寄存器，
    // 那么当 `jn_immix_collect()` 把该对象搬迁到新地址并更新了 `JnGcHandle.obj_ptr` 时，
    // `callee_allocs_gc` 栈帧寄存器里的裸指针 `x` 依然指向搬迁前的【旧地址】！
    // 下一行访问 `x.id` 将读取已失效的旧物理地址！
    return Before + x.id + dummy.id
}
```

* **推演诊断（GAP-M5）**：
  * **何等关键的发现！** 如果没有这次纸面推演，上面这两个隐蔽的 GC 边界漏洞在实际跑起 Immix 压缩回收时一定会引发极难排查的偶发内存踩踏！
  * 让我们剖析根因：
    1. 在情况 A 中，`parent.next` 在堆内是裸指针 `GcNode*`，一旦它被提取到调用栈（赋给局部 `val child`、模式匹配解构 `is some(child)`、或作为返回值返回），它就从**“堆内边（Internal Edge）”变成了“外部栈根（External Stack Root）”**！
    2. 在情况 B 中，如果函数参数 `x: ^GcNode` 传递的是解引用后的裸指针 `GcNode*`，一旦被调函数（或其传递调用链）触发了 Immix 移动压缩，CPU 寄存器/栈帧里的裸指针无法感知 `JnGcHandle.obj_ptr` 的地址重定向！

* **修补公理（纳入分卷 16 §2.3 & §3.4：基于 `effects [AllocGC]` 的静态安全点与句柄间接传递律）**：
  这两个问题在 Jenny 中可以通过**“句柄指针传参 + 静态代数副作用 `effects [AllocGC]` 精准识别安全点”**得到 **100% 严密且零额外开销**的解决：

  1. **法则一：栈上 `^T` 变量与借用形参在 C ABI 层统一表示为 `JnGcHandle*`（0 RC 开销 + 100% 移动免疫）**：
     * 栈局部变量 `val a = ^GcNode {}` 的 C 类型是 `JnGcHandle*`（8 字节指针）。
     * 当调用 `callee_allocs_gc(a)`（只读借用 `x: ^GcNode` 或可变借用 `mut x: ^GcNode`）时，**直接传递 8 字节的 `JnGcHandle*`（而不是解引用后的 `GcNode*`）**！
     * 为什么这极其优雅？
       * **依然是 0 次引用计数操作（0 `retain` / 0 `release`）**：因为调用方的 `a` 在整个调用期间本来就持有 `root_rc >= 1`，句柄槽位 100% 存活！
       * **100% 免疫 Immix 对象移动压缩**：如果在 `callee_allocs_gc` 执行中途触发了 GC 并将对象搬迁到了新地址，GC 会原地更新 `handle->obj_ptr = new_addr`；当 `callee_allocs_gc` 恢复执行并读取 ` JN_GC_DEREF(x, GcNode)->id` 时，它通过 `x->obj_ptr` 自动读到搬迁后的新地址！
       * **零安全点时自动寄存器缓存优化**：对于**不含 `effects [AllocGC]`** 的纯计算函数（如 `fn sum_id(x: ^GcNode) -> i64`），由于编译器 100% 静态确知函数执行期间**绝不可能触发 GC**，C 代码生成器可在函数入口生成一行 `const GcNode* __restrict __raw_x = (const GcNode*)x->obj_ptr;`，函数体内全部循环访问直接走 0 间接寻址的 `__raw_x`！

  2. **法则二：堆内裸指针提取上栈（Heap-to-Stack Load Promotion）自动锚定句柄**：
     * 托管堆内对象的字段 `parent.next` 依然存储 **8B 裸指针 `GcNode*`**（保持堆内图遍历与存储 0 句柄开销）。
     * 但当代码将堆内字段 `parent.next` **加载绑定到栈局部变量**（如 `val child = parent.next` 或 `if parent.next is some(child)`）、**作为返回值返回**（`return parent.next`）、或**存入 `*T`/Arena** 时，编译器自动调用 `jn_gc_handle_from_raw(raw_ptr)` 为其分配/关联一个 `root_rc = 1` 的 `JnGcHandle*`，并在局部变量退出作用域时自动 `jn_gc_handle_release`！
     * *推演验证情况 A*：在 `guard parent.next is some(child)` 时，`child` 已获得独立的 `JnGcHandle*`（`root_rc = 1`）；随后即使执行 `parent.next = none` 断开堆内边并触发 `jn_immix_collect()`，`child` 在 `JnGcHandlePool.active_head` 中依然有 `root_rc = 1` 保护，**绝不会被误回收，且若发生搬迁其句柄自动更新**！

  3. **法则三：堆内字段直接作为借用实参传给函数（`foo(parent.next)`）的按副作用分级处理**：
     * 若被调函数 `foo` **不含 `effects [AllocGC]`**（占日常只读查询函数的 90%+）：执行期间绝无 GC，无需进入句柄池，编译器直接在栈上构造一个 16B 栈上伪句柄视图 `JnGcHandle __stack_h = { .obj_ptr = parent->next, .root_rc = 1 }` 将 `&__stack_h` 传入 `foo`，**0 句柄池操作、0 RC 开销**！
     * 若被调函数 `foo` **含有 `effects [AllocGC]`**：执行期间可能发生断链或 GC 压缩，编译器自动为该实参织入作用域临时句柄 `JnGcHandle* __tmp_h = jn_gc_handle_from_raw(parent->next); foo(__tmp_h); jn_gc_handle_release(__tmp_h);`，**100% 内存安全**！

  4. **法则四：多个 `JnGcHandle` 指向同一个堆对象时的压缩转发同步（Forwarding Fixup）**：
     * 当通过 `jn_gc_handle_from_raw(parent->next)` 从堆内裸指针提升句柄时，同一个堆对象 `O` 可能同时被两个活跃 `JnGcHandle` 槽位指向（无需在 8B `JnGcHeader` 中增加反向句柄索引开销）。
     * 在 `jn_immix_collect()` 执行疏散移动（Evacuation）时：
       * 若对象 `O` 被搬迁至 `new_addr`，其原位置的 `JnGcHeader` 置位 `JN_GC_FLAG_FORWARDED` 并将 `new_addr` 写入原位置载荷首字（Forwarding Address）；
       * 在标记/疏散完成后的 **`JnGcHandlePool.active_head` 根表遍历修补遍（Root Handle Fixup Pass）** 中，任何指向已置位 `JN_GC_FLAG_FORWARDED` 对象的句柄槽位，直接读取 Forwarding Address 将自身 `slot->obj_ptr` 更新为 `new_addr`！时间复杂度严格为 $O(|H_{\text{active}}|)$，且 `JnGcHeader` 保持紧凑的 8 字节！

---

## 5. 场景组五：跨存储层组合矩阵与外部资源防逃逸 (`E0213`)

### 场景 5.1：`^T` 托管对象内嵌纯内存容器 `Vec<i64>` vs 内嵌 OS 句柄 `File`
```jenny
// ✅ 合法：托管对象内嵌纯内存独占容器 Vec<i64>（内部含 RawBuf）
pub struct GcDocument {
    pub title: String
    pub tokens: Vec<i64>   // Vec<i64> 是 HasDrop = true, IsScopedResource = false
}

// ❌ 非法：托管对象内嵌操作系统文件句柄 File（IsScopedResource = true）
pub struct BadGcLogger {
    pub log_file: File     // ❌ 编译器静态报错 E0213_SCOPED_RESOURCE_IN_GC_HEAP
}
```
* **推演分析**：
  * `GcDocument` 在分配时，由于其字段 `tokens: Vec<i64>` 具有非平凡内存析构函数，编译器在 `JnTypeDesc[TYPE_GcDocument]` 中登记 `.drop_fn = __Jenny_Drop_GcDocument`，并在 `jn_gc_alloc` 时置位 `header.flags |= JN_GC_FLAG_HAS_DROP`。
  * 当 `GcDocument` 被未逃逸快速路径（`root_rc == 0`）或 Immix 清扫阶段回收时，运行期自动调用 `__Jenny_Drop_GcDocument` 释放 `tokens` 持有的原生堆 `RawBuf` 以及 `title`（若为 $>22\text{B}$ 堆串）。
  * 而 `BadGcLogger` 含有 `File`（带 `IsScopedResource` 标记），在编译期直接被 `E0213_SCOPED_RESOURCE_IN_GC_HEAP` 拦截，防止文件描述符或互斥锁因 GC 延迟回收导致句柄耗尽或死锁。
  * **结论**：✅ 完备且正确。

---

### 场景 5.2：`BumpArena` 对象内嵌 `^T` 托管句柄与 `String`
```jenny
pub struct ArenaAstNode {
    pub label: String          // 24B SSO String（>22B 时指向 Immix GC 堆）
    pub resolved_sym: ^Symbol? // 指向全局符号表中的托管 ^Symbol（JnGcHandle*）
}

pub fn parse_ast_in_arena(src: str) -> i64 ! MemError effects [AllocGC] {
    var ast_arena = BumpArena.with_capacity(65536)!
    val sym = ^Symbol { name: "main" }                // sym: root_rc = 1
    
    val node = *in(ast_arena) ArenaAstNode {
        label: String.from_str(src),
        resolved_sym: some(sym)                       // 拷入 Arena 结构体字段：jn_gc_handle_retain(sym) -> root_rc = 2
    }
    return node.label.len()
    // 作用域退出：
    // 1. sym 栈变量退出：jn_gc_handle_release(sym) -> root_rc = 1
    // 2. ast_arena 退出：BumpArena_drop(&ast_arena) 遍历 cleanup_head，
    //    调用 __Jenny_Drop_ArenaAstNode(node)：
    //    - 释放 node.label（若 >22B）
    //    - 调用 jn_gc_handle_release(node.resolved_sym) -> root_rc = 0 -> sym 立即确定性回收！
}
```
* **推演分析**：
  * 由于 `ArenaAstNode` 含有 `^Symbol?`（外部句柄引用，`HasDrop = true`），`*in(ast_arena) ArenaAstNode` 在编译期自动向 `ast_arena.cleanup_head` 注册 `__Jenny_Drop_ArenaAstNode`。
  * 写入 `node.resolved_sym = some(sym)` 时：注意 `ArenaAstNode` 位于 **Arena（外部根区域，非 Immix 托管堆）**，因此其内部的 `^Symbol?` 字段存储的是 **`JnGcHandle*`** 并执行 `jn_gc_handle_retain(sym)`（而非托管堆内的裸指针写屏障）！
  * 当 `ast_arena` 销毁时，`cleanup_head` 自动触发 `jn_gc_handle_release`，`sym` 的 `root_rc` 归零并立即确定性释放！
  * **结论**：✅ 外部边界 RC 与 Arena `cleanup_head` 完美咬合，零泄漏、零悬垂。

---

## 6. 场景组六：三轨闭包 (`fn[...]`) 与结构化并发 (`FiberScope`) 生命期交互

### 场景 6.1：多级嵌套闭包捕获 `*T` 与栈借用切片
```jenny
pub fn run_nested_closures(data: []i64) -> i64 {
    var acc: i64 = 0
    var logger = *AuditLog.new()

    // L1 栈闭包：借用 data 与 mut acc，接管 own logger
    val l1 = fn[data, mut acc, own logger](factor: i64) -> i64 {
        // L2 栈闭包：从 L1 逐跳借用 data 与 mut acc，并借用 L1 持有的 logger（注意：L2 只需 mut logger 即可多次调用！）
        val l2 = fn[data, mut acc, mut logger](idx: i64) -> void {
            val v = data[idx] * factor
            acc = acc + v
            logger.record(v)
        }
        l2(0)
        l2(1)
        return acc
    }

    val res = l1(10)
    return res
    // 作用域退出：l1 栈闭包环境析构 -> 自动释放其持有的 own logger！
}
```
* **推演分析**：
  * L1 通过 `[own logger]` 接管了 `*AuditLog` 的唯一所有权（外层 `logger` 状态变为 `Moved`）。
  * L2 作为内层辅助闭包，无需再次 `[own logger]`，只需 `[mut logger]` 借用 L1 环境中的 `logger` 字段即可在 L1 内部被多次调用 `l2(0); l2(1)`！
  * 当 `run_nested_closures` 退出时，L1 的闭包环境结构体 `__Env_l1` 自动执行析构，释放 `logger`。
  * **结论**：✅ 完备且正确，彻底消除了 Rust `FnOnce` 传染难题。

---

## 7. 推演总结与规范同步清单

通过本次 6 大场景组的纸面推演，我们证明了 Jenny v2.0 内存模型在补齐上述 **5 条形式化公理补丁（`GAP-M1` ~ `GAP-M5`）** 后，具备完备的表达力与严密的内存安全保障：

1. **补丁 1（修复 `GAP-M1`）**：在 `01_memory_and_ownership.md` §2.3 新增 **视图返回值溯源定理（`E0216_DANGLING_VIEW_RETURN`）**，静态确保任何返回 `str` / `[]T` / `IsViewStruct` 的函数只能返回借用形参或 `static` 派生视图，严禁返回局部栈数组、`*in(local) T` 或 `own` 形参视图。
2. **补丁 2（修复 `GAP-M2`）**：在 `01_memory_and_ownership.md` §2.2 新增 **存活左值重赋值前置释放法则** 与 **循环回边所有权守恒律（$\text{State}_{\text{back\_edge}} = \text{State}_{\text{in}}$）**。
3. **补丁 3（修复 `GAP-M3`）**：在 `01_memory_and_ownership.md` §3.2.1 新增 **循环体词法域自动水位线折叠（Loop-Scoped Watermark Folding）** 与 `W0219` 诊断，防止百万次热循环撑爆 TLS `local_arena`。
4. **补丁 4（修复 `GAP-M4`）**：在 `01_memory_and_ownership.md` §3.2.2–§3.2.4 明确 **`*in(arena) T` 禁止转为 `own *T` 独占堆指针（防误调 `free`）**、**嵌套 Arena 词法深度单调律（`E0217_CROSS_ARENA_LIFE_INVERSION`）** 以及 **变长容器溢出块内嵌 `JnArenaCleanupNode` 头部（防栈上移动 `Vec` 使清理节点悬垂）**。
5. **补丁 5（修复 `GAP-M5`）**：在 `16_immix_gc_and_managed_heap_architecture.md` §2.3 & §3.4 明确 **栈上 `^T` 变量与借用形参统一传递 `JnGcHandle*`（0 RC 开销 + 100% 免疫 Immix 压缩移动）**、**堆内裸指针读至栈变量时自动调用 `jn_gc_handle_from_raw` 锚定句柄**、**基于 `effects [AllocGC]` 静态区分借用实参是否需要临时句柄守卫** 以及 **疏散阶段 Forwarding Address 多句柄同步修补遍**。
