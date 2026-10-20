# Jenny 语言规范 —— 模块一：AI 原生双轨内存与参数意图模型 (AI-Native Dual-Track Memory & Parameter Passing Modes)

> **状态**：已定稿 (v2.0 — AI-Native 演进版)  
> **核心突破**：彻底抛弃传统语言（C++/Rust）将“物理存储位置”与“参数传递方式”混为一谈的历史包袱（**全面废除 `&T`、`&mut T`、`&*T`、`&^T` 等套娃引用符号**）；确立 **“存储层双轨分流（`T` / `*T` / `^T`） $\times$ 参数层三态意图（默认只读借用 / `mut` 原地修改 / `own` 所有权移交）”** 的正交架构，让 AI 生成代码实现 **0 借用/移动幻觉报错**，让人类阅读 `.jni` 蓝图一目了然。

---

## 1. 为什么站在 AI 视角必须重构传统内存模型？

在传统手写编程语言（如 Rust）中，为了控制内存，引入了 `&T`、`&mut T` 借用指针类型以及“传参默认隐式 Move（移动后原变量失效）”的规则。然而站在 **大语言模型（LLM）自回归生成与人类阅读 `.jni` 蓝图** 的视角下，旧模型暴露出三大致命缺陷：

1. **隐式 Move 是 LLM 的第一大报错温床**：LLM 从上往下逐行生成代码，若在第 10 行调用只读辅助函数 `check(buf)` 时不小心按值传递触发了隐式 Move，到第 25 行再次使用 `buf` 时就会触发 `Use of moved value` 崩溃。
2. **物理存储与借用符号叠加导致视觉灾难**：当双轨堆指针（`*T`、`^T`）与借用符号（`&`、`&mut`）组合时，会产生 `&*AudioChunk`、`&mut ^TrackNode` 等反人类的符号噪音。
3. **手动标注 `view struct` 的冗余负担**：一个结构体是否包含切片视图（`[]T` / `str`），编译器在解析完字段的瞬间即可 100% 静态获知，无需强迫人类或 AI 手动添加额外关键字。

为此，Jenny v2.0 将内存模型解耦为两个完全正交的维度：**【维度一：数据存储拓扑（对象住在哪里）】** 与 **【维度二：参数传递意图（函数如何对待输入）】**。

---

## 2. 维度一：数据存储三态体系 (`T` vs `*T` vs `^T`)

在定义结构体字段、局部变量与返回值时，仅存在三种纯粹的数据存储形态（**语言中不再存在 `&T` 类型**）：

| 存储语法 | 规范名称 | 物理存储区域 | 所有权与赋值语义 | 核心应用场景 |
| :--- | :--- | :--- | :--- | :--- |
| **`T`** | **内联值 / 视图 (Value / View)** | 调用栈 (Stack) 或直接内联于父容器内部 | 纯值类型按位拷贝（`TrivialCopy`）；若内部包含 `*U` 字段则具备唯一所有权属性（`UniqueMove`） | 基础标量、小型向量（`Vec3`）、不可变 SSO `String`、切片视图（`[]T` / `str`） |
| **`*T`** | **原生独占指针 (Native Box Pointer)** | **Native Heap**（全局 `mimalloc`、自定义 `*in(arena)` 或 Wasm Linear Memory） | **唯一所有权（Single-Owner）**。离开词法作用域自动触发 `drop()` 并立即释放内存 | C 语言结构体零拷贝映射、音视频/图形缓冲区、硬实时零 GC 路径、跨线程 `own` 零拷贝移交 |
| **`^T`** | **托管共享句柄 (Managed Shared Handle)** | **Managed Heap**（逻辑堆域私有 Immix GC + 2-bit 单父树级联释放，或 WasmGC `structref`） | **单域内多所有者自由共享**（无条件 `!Send`）。配套 `weak ^T` 代际弱引用，天然支持图结构与双向树 | 单线程/单 `Strand` Actor 内复杂业务领域图/树、UI 状态树、观察者列表 |
| **`Shared<T, Mode>`**<br>*(标准库跨线程句柄)* | **跨线程同步共享句柄 (Cross-Thread Shared Handle)** | **Native Heap**（8B 原子 RC 头 `[strong_rc:u32\|weak_rc:u32]` + 可选内联锁字 + 原生载荷，100% 脱离 Immix GC） | **由 `own *T` 单向升级而成（`SharedValue + Send + Sync`）**，支持四种同步策略：**默认 `ReadOnly`（`Shared<T>`）**、**`RwLock`（一写多读）**、**`Mutex`（独占互斥）**、**`Atomic`（硬件原子）** 及配套 `WeakShared<T, Mode>` | 跨常驻线程共享只读配置（RCU）、一写多读路由表、多核并发状态机及 C++/Java/Go/Rust 遗留系统 1:1 移植 |

---

## 3. 维度二：参数传递三态意图模式 (Parameter Passing Modes)

Jenny **彻底废除 `&T` 与 `&mut T` 引用类型符号**。在函数与方法签名中，直接通过参数前缀修饰符声明**对实参的访问与所有权意图**（借鉴 Val/Hylo 与 Swift 值语义的最新理论突破）：

| 参数声明语法 | 传递模式名称 | 语义契约与底层实现 | 调用方语法与 AI 友好度收益 |
| :--- | :--- | :--- | :--- |
| **`x: T` / `x: *T` / `x: ^T`**<br>*(默认，无修饰符)* | **只读借用模式**<br>(Read-Only Borrow / `in`) | **90% 场景的默认行为**！函数仅读取 `x`，绝不修改它，也**绝不夺走它的所有权**。<br>• 底层实现：`x: T` 小值走寄存器传值，大结构体走栈槽只读地址 `const T*`；`x: *T` 传 8B 原生堆地址 `const T*`；`x: ^T` 按三级 ABI 分派（直接静态调用且无 `AllocGC` 传 8B 裸指针 `const T*`，含 `AllocGC` 或间接/`dyn`/热替换调用传 4B 句柄索引 `JnGcHandle`，全程 `0` RC 开销）。 | 直接写 `foo(x)`。<br>🌟 **AI 零 Move 报错 & 零 `&*` 套娃**：调用任何默认参数函数后，原变量 `x` **100% 继续有效**！且无需写 `&*T` 或 `&^T`，直接写 `x: *T` / `x: ^T` 即代表只读借用！ |
| **`mut x: T` / `mut x: *T` / `mut x: ^T`**<br>*(或 `mut self` / `mut *self` / `mut ^self`)* | **原地修改模式**<br>(In-Place Mutation / `inout`) | 函数需要在原地修改 `x` 的内容，但修改完后所有权仍归调用方。<br>• 底层实现：对 `T` 传入栈变量可变地址 `T*`（原地改栈值，无需装箱为 `*T`）；对 `*T` 传入堆可变指针；对 `^T` 与只读模式共享同一套三级 ABI（无 `AllocGC` 直接调用传 8B `T*`，含 `AllocGC` 或间接调用传 4B `JnGcHandle` 并在写字段时触发写屏障，跨安全点严禁驻留裸槽位指针）。 | 调用方显式传入 `mut`（如 `arr.push(...)` 或 `fill(mut buf)`），修改意图在签名与调用处双端一目了然。 |
| **`own x: T` / `own x: *T` / `own x: ^T`**<br>*(或 `own self` / `own *self` / `own ^self`)* | **所有权移交模式**<br>(Ownership Transfer / `sink`) | 函数正式**接管（吞掉）** `x` 的所有权（如将其存入容器、跨线程发送给别的 `Fiber`、或在 `drop` 中销毁并 `free`）。 | **调用处必须显式写 `own x`**（如 `list.push(own chunk)`）！<br>🌟 **消灭隐式 Move 陷阱**：只有写了 `own` 的地方变量才会失效，人类与 AI 一眼看穿所有权去向！ |

### 3.1 显式参数存储类型铁律（拒绝跨存储域隐式类型擦除 `E0216`）与 `T` / `*T` / `^T` 传参边界

在多层函数传参与模块化独立编译（仅依据 `.jni` 蓝图签名编译，不依赖跨模块函数体内联分析）中，**若允许将 `*T` 或 `^T` 隐式脱壳擦除为普通值参数 `: T` 传给子函数，会导致子函数彻底丧失对实参物理存储域（尤其是 `^T` 的多别名属性与 Immix GC 可移动属性）的静态感知**，从而绕过 `E0215` 禁创视图检查并在 GC 压缩时引发悬垂指针！同时，若将 `: T` 默认视为对 `{T, *T, ^T}` 的隐式泛型，则既会击穿 `.jni` 编译防火墙，又会导致 $3^N$ 机器码单态化膨胀。

因此，Jenny 确立 **“显式参数存储类型铁律（Explicit Parameter Storage Types — `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`）”**：

1. **签名存储类型所见即所得（零隐式跨存储域擦除）**：
   * 函数形参声明为 `x: T`、`x: *T` 还是 `x: ^T`，调用方实参就必须匹配对应的存储类型（严禁将 `*T` 或 `^T` 隐式脱壳传给 `: T`，违者报 **`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`**）；
   * 在 `impl Foo` 成员方法中，接收者同样显式对应三态存储：**`self` / `mut self` / `own self`**（对应栈值 `Foo`）、**`*self` / `mut *self` / `own *self`**（对应独占堆 `*Foo`）、**`^self` / `mut ^self` / `own ^self`**（对应托管共享堆 `^Foo`）；
   * **禁止将 `^T` 内部子字段脱壳借出给外部函数，但允许直接调用内嵌容器原地方法**：访问托管对象 `gc_node: ^T` 的内部字段 `gc_node.field` 传给只读参数 `fn f(x: Field)` 时，仅当 `Field` 满足 `TrivialCopy` 或 `SharedValue`（如 `i64`、`Point`、`String`、`^U`）时合法（语义为先按值拷贝到当前栈帧/寄存器再传参，与 `gc_node` 物理脱钩）；**静态禁止对 `^T` 的内部字段发起 `mut gc_node.field` 可变借用传给通用外部函数或将内部 `UniqueMove` 字段移出/借出为跨语句绑定**（报 **`E0216`**）。但**对 `^T` 的内嵌标准库容器字段直接调用原地方法（如 `gc_node.kids.push(own n)`、`insert`、`remove`、`clear`）完全合法**（编译器按 `(self_handle, offsetof)` 传递，并在内部任何 `AllocGC` 安全点后从句柄重新计算容器头地址，100% 免疫宿主搬迁）。

2. **参数类型 `T`（栈内联对象）与 `*T`（原生堆对象）的五大核心区别**：
   * **核心认知**：**`T` 代表对象住在栈上（内联值），`*T` 代表对象住在原生堆/Arena 上（类似 `unique_ptr<T>` / `Box<T>`）**。对住在栈上的变量 `var a: T`，要实现零拷贝只读访问或原地修改，签名**直接写 `x: T` 和 `mut x: T`**（编译器在底层自动对栈变量传地址引用 `const T*` / `T*`），**绝不需要为了传引用而把栈变量装进 `*T`**！
   * **区别 ① — `own` 移交成本与 `free` 责任**：`own x: T` 按值搬移 `sizeof(T)` 字节，退出时仅析构内部字段，绝不 `free` 外壳；`own x: *T` 恒定只传 **8 字节堆地址（1 个寄存器，0 内存拷贝）**，被调函数正式接管该堆块并在退出时调用 `jn_free_box(x, sizeof(T))` 释放堆块本身！
   * **区别 ② — 只读借用 ABI**：`x: T` 对 $\le 16\text{B}$ 小值直接走 CPU 寄存器传值（0 内存解引用），仅对 $> 16\text{B}$ 栈结构体或 `String` 传 `const T*`；`x: *T` 无论 `T` 多大恒定传 8B 堆指针 `const T*`。
   * **区别 ③ — `mut` 整盒重指向能力**：`mut x: T` 只能原地修改调用方栈槽内容；`mut x: *T` 既能改堆对象字段，也能执行 `x = *T { ... }` 销毁旧堆块并将调用方的指针变量重指向新堆块。
   * **区别 ④ — 双轨 Arena 借用兼容**：通过 `*in(local) T` 或 `*in(arena) T` 分配的区域指针，可直接零成本传给借用形参 **`x: *T`** 和 **`mut x: *T`**（借用期不调 `free`），但静态禁止传给 `own x: *T`（由 `E0209` 拦截）。
   * **区别 ⑤ — 默认非空与 `?` 零成本空位优化（Niche Optimization）**：
     * **默认 100% 非空**：不带 `?` 的 `T`、`*T`、`^T` 在编译期绝对非空（严禁赋 `null`，函数内无需写防御性 `if p == null`）；
     * **显式可空 `T?` / `*T?` / `^T?`**：末尾带 `?` 时允许赋值为 `null`，且强制先通过 `guard p != null else { ... }`、`if p != null`、`p?.field ?? def` 判空窄化后方可访问；
     * **硬件级 8 字节空位优化**：`x: T?`（值类型）需额外占用 `bool has_val` 标签位；而 **`*T?` 与 `^T?` 直接用全零地址 `0x0` 表示 `null`，`sizeof(*T?) == sizeof(*T) == 8B`（0 额外内存开销）**，是递归树/图节点（如 `left: *AstNode? = null`）的标准形态。

### 代码对比：看看干掉 `&`、`&mut`、`&*`、`&^` 后的极致清爽！

```jenny
// ❌ 旧版（Rust 混合风）：充满 &self、&mut self、&*PcmFrame、&mut ^TrackNode 等符号噪音
// pub fn process(node: &^TrackNode, frame: &*PcmFrame, out: &mut Buffer) -> usize

// ✅ Jenny v2.0（AI 原生参数模式 + 显式存储类型）：零 & 符号！无隐式擦除暗坑！
pub struct TrackNode {
    pub title: String,
    pub frame: *PcmFrame,     // 独占拥有一帧原生音频 (永不为 null)
    pub next: ^TrackNode? = null, // 可空共享指向下一个托管图节点 (8B 空位优化)
}

// 1. 默认只读借用：直接写 ^TrackNode 与 *PcmFrame，无 own 即为只读借用，调用后原变量 100% 存活！
pub fn inspect_node(node: ^TrackNode, frame: *PcmFrame) -> usize 
    effects [] 
{
    return frame.length
}

// 2. 栈内联值容器 Array<T>：self / mut self / own self 直接操作栈上容器头：
impl<T> Array<T> {
    // mut self 在底层自动传栈变量地址 Array<T>* 原地修改；own item 接管元素所有权！
    pub fn push(mut self, own item: T) {
        if self.len == self.cap { self.grow() }
        self.buf.write_at(self.len, own item)
        self.len += 1
    }

    // self 默认只读借用
    pub fn len(self) -> usize {
        return self.len
    }

    // own self 表示消费并销毁自身
    fn drop(own self) {
        @spin if T is UniqueMove {
            for i in 0..self.len {
                drop(own self.buf.read_and_take(i))
            }
        }
        self.buf.dealloc()
    }
}
```

---

## 4. 切片视图 (`[]T` / `str`) 与编译器自动栈绑定推导 (Auto-View Inference)

### 4.1 告别手写 `view struct` 与生命周期 `'a`
在模块一早期版本中，为了允许结构体包含切片 `[]T` 或 `str`（用于零拷贝解析），曾要求用户显式声明 `view struct`。
站在 AI 原生视角下，**这一区分完全由编译器 100% 自动完成**：
1. **自动视图传染推导（Automatic Stack-Bound Inference）**：
   * 用户只需统一声明普通的 `pub struct HttpHeader { pub name: str, pub value: str }`。
   * 编译器在解析字段时检测到 `str` 或 `[]T`（借用切片），自动在类型表内将该结构体标记为 **栈绑定视图（Stack-Bound View）**。
2. **安全边界与免 `'a` 交集规则**：
   * 含切片的结构体自动禁止被装箱为 `*HttpHeader` 或 `^HttpHeader`（防止悬垂指针逃逸到堆上）。
   * 当函数返回切片或含切片的结构体时（如 `fn parse_kv(line: str) -> KvPair?`），编译器自动将返回值的有效生命周期绑定为**输入只读借用参数的交集生命周期**，在保持 100% 内存安全的同时，彻底免除 `<'a>` 语法和 `view` 关键字！

### 4.2 零成本内联生成器 (`iter fn` & `yield`)
容器遍历与流式生成统一使用 `iter fn` + `yield`，在 MIR 阶段通过流融合优化（Stream Fusion）100% 内联展开为普通循环：

```rust
impl<T> Array<T> {
    // self 默认只读借用，yield 产出的元素在循环体内作为只读借用视图访问
    pub iter fn iter(self) -> T {
        for i in 0..self.len {
            yield self.buf.ref_at(i)
        }
    }
}
```

---

## 5. 局部借用安全、跨堆互指与 `@scoped` 线性资源

### 5.1 局部突变排他保护与托管对象禁创视图铁律（防止容器扩容与多别名悬垂）
* **单所有者栈值 `T` 与独占堆 `*T` 的视图冻结保护**：在执行 `mut x` 原地修改调用期间，编译器在当前栈帧静态确保没有指向 `x` 内部连续缓冲区的活跃切片或迭代视图（即 $\sigma(x) \ne \texttt{FrozenByView}(v)$，无论 `x` 是栈值 `T`、帧/区域对象 `*in(a) T` 还是原生独占指针 `*T`）。由于 `T` 与 `*T` 严格遵守唯一所有权（无其他局部变量别名），冻结符号 `x` 即从根源上 100% 杜绝了一边遍历容器一边 `push` 扩容导致的 Use-After-Free。
* **托管共享对象 `^T` 禁止直接创建任何视图 (`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`)**：因为托管对象 `^T` 允许多别名自由共享（如 `val a: ^Node = ...; val b = a`）且随时可能被 Immix GC 压缩搬迁，若允许从 `a` 直接投影出二等公民视图（如 `[]U`、`str`、`dyn Trait` 或迭代视图），不仅跨越 GC 安全点会悬垂，更可能通过另一别名 `b` 触发原地修改/扩容绕过单变量名冻结检查！因此，**编译器静态禁止从任何满足 $\text{GcTrace}(\tau)$ 的托管对象 `^T`（或含 `^U` 的结构体路径）直接创建或借出任何满足 $\text{IsView}$ 的二等公民视图**（违者报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**）。若需读取 `^T` 内部的 `String` 或标量数据，只需先将其按值拷贝到当前栈帧局部变量（如 `val s: String = gc_obj.title`，16B 栈拷贝，零堆分配），再对栈局部变量 `s` 创建视图 `s.as_str()`。
* 而对于多个 `^T` 托管句柄之间的普通字段读写，完全允许像 Go/C# 一样自由别名操作。

### 5.2 双轨 Arena 区域分配体系 (`*in(local) T` 隐式帧栈 vs `*in(arena) T` 显式区域)

为了兼顾“函数内临时大对象防爆栈的零样板分配”与“跨多层子函数构建阶段性树/图的零逃逸安全”，Jenny 提供两套正交的 Arena 区域分配机制：

| 维度 | **轨道 1：隐式线程本地帧分配 (`*in(local) T`)** | **轨道 2：显式传递区域分配 (`*in(arena) T`)** |
| :--- | :--- | :--- |
| **物理存储位置** | 每个 OS 线程预置的 **TLS 线性帧栈 (`local_arena`)**（如 64MB 虚拟地址空间按需提交，彻底替代危险的 `alloca` 并防止硬件调用栈溢出） | 程序员显式创建的 `var arena = BumpArena.new(cap)` 线性区域 |
| **传递方式** | **100% 隐式（Thread-Local）**，函数签名零参数污染 | **显式作为参数传递**（`mut arena: BumpArena`），归属关系在签名上一目了然 |
| **编译器自动织入释放**<br>*(调用者零手写析构)* | 若编译器检测到函数体使用了 `*in(local) T`：<br>1. **函数入口**：自动织入 `size_t __mark = jn_local_arena_save();`<br>2. **所有 `return` / `?` 出口**：<br>   • 对纯数据对象（`TrivialCopy(T)`）：**生成 0 条单对象析构指令**；<br>   • 若 `T` 持有外部资源（`NeedsDrop(T)`，含 `*U` / `^U` / `String` / 自定义 `drop`）：自动先织入 `T_drop_fields(x)` 释放内部资源；<br>   • 最后织入 **`jn_local_arena_restore(__mark)`**（1 条指令 $O(1)$ 整帧回拨）！ | **调用者无需手写任何释放代码**：<br>1. 子函数分配 `*in(arena) T` 时：若 `T` 为纯数据（`TrivialCopy(T)`），仅碰撞指针；若 `T` 含外部资源（`NeedsDrop(T)`，含 `*U` / `^U` / `String` / 自定义 `drop`），编译器自动在 `arena` 内挂入 24B 清理节点 `JnArenaCleanupNode` 至 `arena.cleanup_head`；<br>2. 当外层定义 `var arena` 的词法作用域 `{ ... }` 结束（或调用 `arena.reset()`）时，编译器自动织入 **`BumpArena_drop(&arena)`**，严格按三步执行：**① 先从 `composite_roots` 摘除 `arena.__gc_root` 并置 `arena.gc_trace_head = NULL` $\to$ ② 逆序执行 `cleanup_head` 析构内部外部资源（已 Spill 缓冲、`String`、`*B`） $\to$ ③ $O(1)$ 回拨或整块释放 Arena 内存**！ |
| **静态作用域跟踪 ($\text{Origin}$)** | $\text{Origin}(\texttt{*in(local) } T\{...\}) = \{\texttt{LocalFrame}\}$<br>• 允许按只读/可变借用传给子函数（子函数使用嵌套 `__mark_child`，返回时回拨，不破坏父帧）；<br>• **循环内闭合分配自动迭代级折叠**：若循环体内的 `*in(local) T` 从未赋给循环外变量，编译器自动在每次迭代入口织入 `__loop_mark` 并在 `continue`/`break`/`return`/`?` 全部出边回拨；<br>• **严禁出现在 `return` 语句、赋值给外层/循环外局部变量、外部容器 `own` 写入或跨 `.await` 挂起点**（违者报 **`E0209_LOCAL_ARENA_ESCAPE`**） | $\text{Origin}(\texttt{*in(arena) } T\{...\}) = \{\texttt{arena}\}$<br>• **支持跨函数向上 `return`**（签名写 `fn parse(mut a: BumpArena) -> *in(a) Node`）；<br>• **跨区域指针写入偏序律**：仅当 $a \equiv b$ 或 $b$ 为先于 $a$ 声明的局部 `BumpArena`（$b \prec_{\text{decl}} a$，按 LIFO $a$ 先于 $b$ 销毁）时才允许将 `*in(b)` 指针写入 `*in(a)` 对象字段；同级后声明兄弟 Arena、不同 Arena 形参互写或伪装转为 `own *T` 一律报 **`E0209_ARENA_PTR_ESCAPE`**；<br>• 当指针处于活跃区间 $\text{Live}(p)$ 时，静态冻结 `arena.reset()` / `own arena`（报 **`E0202_ARENA_INVALIDATION`**） |

```rust
// 1. 轨道 1：隐式帧栈 *in(local) T —— 零参数污染，函数退出 O(1) 自动回拨防爆栈
pub fn decompress_frame(raw: []u8) -> i64 ! CodecError {
    val scratch = *in(local) ScratchTable { ... } // 入口自动记录 __mark
    fill_table(mut scratch, raw)?                 // 可安全借用给子函数
    return compute_crc(scratch)
} // <--- 编译器在所有出口自动织入 jn_local_arena_restore(__mark)！

// 2. 轨道 2：显式区域 *in(arena) T —— 支持子函数分配并向上 return 给调用方
pub fn parse_expr(mut arena: BumpArena, src: str) -> *in(arena) AstNode {
    val tmp = *in(local) TokenScratch { ... }     // 临时缓冲走 local_arena，出函数即焚
    val node = *in(arena) AstNode { kind: 1 }     // 产物分配在显式传入的 arena 上
    return node                                   // ✅ 合法：Origin(node) = {arena} 属于函数形参！
}
```

#### Arena 变长容器（`Vec` / `HashMap` / `StringBuf`）三级自适应扩容与全局堆溢出降级协议

当变长容器通过 `*in(local)` 或 `*in(arena)` 创建（或内嵌于 Arena 结构体中）时，其底层统一内存原语 `RawBuf` 自动绑定该 Arena 上下文，并遵循 **“初始同源分配 $\to$ 尾端原地零拷贝扩容 $\to$ 受阻/满载时自动溢出降级（Spill）至全局堆”** 的三级状态机：

1. **阶段一：初始同源分配与元素级清理挂钩（Initial Arena Allocation & Element Drop Hook）**：
   * 容器头与初始内部数组 `RawBuf` 直接在所属的 `local_arena` 或显式 `arena` 中碰撞分配（`is_spilled = false`），**0 全局堆 `malloc`**；
   * **元素析构、GC 追踪与缓冲区释放解耦**：
     * 若容器元素为需确定性释放的非 GC 资源（`UniqueMove(T) || T == String`，如 `Vec<String>`、`Vec<*Node>`），容器在创建时即在 `arena` 内注册 24B 清理节点 `JnArenaCleanupNode`，确保即使容器全程未触发全局堆 Spill，在 `arena` 重置/退出或 `v.drop()` 时也会遍历 `[0..len)` 逐一释放内部元素（如 `jn_str_release`）；
     * 若容器元素包含托管共享对象（`GcTrace(T)`，如 `Vec<^Widget>`），底层数组统一存储零 `root_rc` 的 8B 裸指针（销毁时无需逐元素释放句柄），容器在创建时自动在 `arena.gc_trace_head` 注册 24B 追踪节点（随 `arena` 挂入 `composite_roots` 供 GC 精确追踪，并在 `arena` 重置/退出时 $O(1)$ 整链摘除；按 Arena $O(1)$ 批量回拨设计，回拨时不做逐元素 `HEAP_UNIQUE` 级联遍历，脱离根的孤立子节点统一留待下次 GC 回收）；
     * 若元素为纯标量 `TrivialCopy(T)`（如 `Vec<i64>`），初始阶段 **0 析构链表与 0 追踪节点挂载**；
2. **阶段二：尾端原地零拷贝扩容（In-Place Tail Bump Fast-Path）**：
   * 当容器调用 `push` 触发扩容且当前 `is_spilled == false` 时，运行时检查该 `RawBuf` 是否恰好处于当前 Arena 的最末端（`buf.ptr + old_bytes == arena.bump_ptr`）且 Arena 剩余空间充足；
   * **若满足（单容器连续构建时 99% 命中）**：直接将 `arena.bump_ptr` 向后推移新容量差值，**0 内存拷贝、0 旧块浪费、0 全局 `malloc`**；
3. **阶段三：尾端受阻或空间不足时自动降级至全局堆（Spill-to-Global-Heap Fallback）**：
   * 若扩容时发现 `buf.ptr + old_bytes != arena.bump_ptr`（中间穿插分配了其他 Arena 对象堵住了尾部）或当前 Arena 剩余容量不足：
   * 为了**严防在 Arena 内反复分配新数组留下无法释放的僵尸死区或撑爆固定大小的 Arena**，`RawBuf` 立即自动**降级（Spill）至全局独占堆**：
     1. 调用全局堆分配器申请新容量并 `memcpy` 现有元素，将状态置为 `is_spilled = true`；
     2. **首次降级时在 `BumpArena` 固定块内分配或激活稳定清理槽位**：运行时在所属 `arena` 内部碰撞分配一个地址恒定的 24B 节点 `JnArenaCleanupNode { prev, drop_fn, void* heap_data_ptr }` 挂入 `arena.cleanup_head`（绝不内嵌在会被 `realloc` 搬迁的堆数据块头部，也绝不指向栈上可能移动的 `Vec` 变量地址）；
     3. **后续再次扩容原地更新二级指针**：此后该容器若继续在全局堆上 `realloc`（如 `64 -> 128 -> 256...`），旧堆块当场回收并原地更新 `cleanup_node->heap_data_ptr = new_ptr`，链表前驱指针 100% 稳定；
     4. **唯一所有者与提前 `drop` 幂等摘除（零 Double-Free）**：若容器在 `arena` 销毁前被显式调用 `v.drop()`，先对 `[0..len)` 活跃元素执行元素析构（当 $\text{NeedsDrop}(T)$ 时），再当 `is_spilled == true` 时 `free(cleanup_node->heap_data_ptr)` 并将清理节点置空失活；当外层 `arena` 离开作用域执行 `BumpArena_drop(&arena)` 或调用 `arena.reset()` 时，遍历执行 `cleanup_head`（跳过已失活节点）并清空链表，确保精确一次释放！

#### 依托 `@spin` AOP 的容器与 Arena 峰值容量遥测及源码自动回填 (`W0215` & `jenny tune-cap`)

为了彻底告别传统开发中“拍脑袋盲猜 `with_capacity(N)` 和 `BumpArena.new(cap)` 大小”的痛点，Jenny 将双轨 Arena / 动态容器与[模块六](./06_spin_metaprogramming.md)的 **`@spin` L1 全局 AOP 切面**及[模块十四](./14_compiler_architecture_and_design.md)的 **`AST Printer` 双向重写器**结合，构建数据驱动的容量自整定闭环：

1. **零侵入 `@spin` L1 容量探针织入（`--profile-cap`）**：
   * 在测试、Fuzz 压测或基准运行时开启 `std::rt::prof::profile_capacity` 切面，编译器自动在每个 `BumpArena.new(...)`、`Vec`、`HashMap`、`StringBuf` 构造点与销毁点注入带源码行号坐标（`file:line:col`）的水位线探针；
   * 实时统计每个调用点的：初始预留值 `configured_cap`、实测峰值分位数 `observed_p99 / max`、扩容次数 `realloc_count` 以及 **Arena 尾端受阻触发全局堆降级的次数 `arena_spill_count`**。
2. **结构化反馈与一键源码回填（`W0215_SUBOPTIMAL_CAPACITY_RESERVATION` & `jenny tune-cap --apply`）**：
   * 若某调用点因初始预留过小导致频繁扩容或触发了 `arena_spill_count > 0`（或预留过大浪费 $>8\times$ 内存），编译器输出 **`W0215_SUBOPTIMAL_CAPACITY_RESERVATION`** 并附带推荐黄金容量 $\text{recommended\_cap} = \text{next\_pow2}(P_{99})$；
   * AI Agent 或 `jenny tune-cap --apply` 命令直接通过无损 `AST Printer` 将 `.jn` 源码中的 `Vec.new()` / `Vec.with_capacity(8)` 自动重写为实测最优值（如 `Vec.with_capacity(64)`），使 Arena 变长容器在首次分配时即 100% 命中最佳尺寸，彻底消除运行期扩容与全局堆 Spill！

### 5.3 四级显式内存分配决策漏斗与 AI 审计警告 (`W0210_PREFER_LOCAL_ARENA`)

有了栈内联值 `T` 与双轨 Arena（`*in(local) T` / `*in(arena) T`），**70%~80% 传统语言被迫使用 `malloc/free` 的临时对象在 Jenny 中完全无需触碰全局堆**。全语言遵循严格的**四级显式分配准则**：

1. **第 1 级 — 硬件调用栈 (`T`)**：体积小（$\le 64\text{B}$）且编译期定长的纯值类型；
2. **第 2 级 — 隐式线程帧栈 (`*in(local) T`)**：生命周期严格限制在当前函数（及其被调子函数）内、不向上 `return` 逃逸且不跨 `.await` 的中大型对象或临时缓冲区；
3. **第 3 级 — 显式阶段区域 (`*in(arena) T`)**：跨多层子函数构建并向上返回、但随同一批次任务（如一次 HTTP 请求、一次 AST 解析）结束而整体销毁的树/图节点；
4. **第 4 级 — 全局堆分配 (`*T` 原生独占堆 / `^T` Immix 托管共享堆)**：**仅用于以下刚需场景**：
   * **向上逃逸的独立产物**：工厂函数创建并移交上层长期持有的独立对象（调用方未传入 `arena`）；
   * **长生命周期且反复动态扩容/缩容的容器**：如全局存活的 `Vec<T>`、`HashMap<K,V>`、`StringBuf`（扩容时旧缓冲区必须立即通过 `*T` 单独 `free` 归还系统，不可堆积在未重置的 Arena 中）；
   * **非 LIFO 乱序消亡与跨线程消息传递**：如通过 `Channel.send(own msg)` 发送给其他线程/协程的对象，或 LRU 缓存中被单独淘汰的条目；
   * **多所有者共享且动态增删的环状图（`^T`）**：如长生命周期 GUI/DOM 状态树、双向链表、动态业务实体图。

> [!TIP]
> **拒绝编译器黑盒逃逸改写，采用 AI 显式引导诊断 (`W0210_PREFER_LOCAL_ARENA` & `@allow(heap_box)`)**：
> 为了杜绝编译器暗中将 `*T` 改写为 Arena 导致的心智偏差（例如在循环内意外撑爆帧内存），Jenny **不做静默黑盒逃逸改写**。当 `verify/ownership_checker.ts` 检测到某个局部 `*T` 分配**未逃逸出当前函数、不在循环体内、不跨 `.await` 且不含外部 OS 句柄**时，编译器在 `--ai-json` 中发出结构化性能警告 **`W0210_PREFER_LOCAL_ARENA`**，引导 AI 将其显式改写为 `*in(local) T`；若开发者/AI 确实需要在内嵌子块退出时立即释放超大峰值内存，可显式标注 **`@allow(heap_box)`** 抑制该警告。

### 5.4 跨堆引用与 `@scoped` 线性作用域资源
1. **跨堆互指与环路自动破除（`^A <-> *B` & `^A <-> Vec<^A>`）**：`^A` 持有 `*B`（或 `Vec<^A>`）时由 GC 终结器 `finalize_fn` 自动级联触发 `*B.drop()`；词法栈/Arena/`static` 直接持有 `^B` 时持有**全局托管句柄池 (`JnGcHandlePool`)** 中的引用计数根句柄（`root_rc` 由编译器 `raii_weaver` 确定性维护），而 `*B` 与 `Vec<^B>` 内部持有 `^A` 时统一存储零 `root_rc` 的 8 字节裸指针并由 `trace_fn` 穿透追踪（栈上局部 `*B` / `Vec<^B>` 挂入零分配栈根链表 `composite_roots`），既彻底免除盲目调用栈扫描，又从根源上杜绝 `^A -> *B -> ^A` 跨堆死锁泄漏！
2. **`@scoped` 线性系统资源**：标注了 `@scoped` 的类型（如 `File`、`Socket`、`MutexGuard`）静态禁止存入 `^T` 托管堆或 `*in(...)` Arena 中，强制在栈作用域退出或 `*T` 销毁瞬间确定性释放系统句柄。

---

## 6. 内存安全形式化完备性证明与 GC 托管闭环设计 (Formal Soundness & Immix GC Completeness)

为了确保 Jenny 在**彻底废除 `&T`、`&mut T` 与生命周期标注 `<'a>`** 的前提下，依然能从数学上严格保证 **100% 内存安全**（无悬垂指针 Use-After-Free、无二次释放 Double-Free、无确定性资源泄漏、无 GC 误回收），本节给出核心子演算 $\lambda_{\text{Jenny}}$ 的**四条静态与运行时完备性法则**及类型安全性证明（Progress & Preservation）。

---

### 6.1 法则一：过程内视图溯源集合 $\text{Origin}(e)$ 与活跃区间冻结 (`E0202_VIEW_INVALIDATION`)

* **潜在风险场景**：若局部切片视图 `val s: []i64 = v.as_slice()` 借用了动态容器 `v` 的底层缓冲区，而在 `s` 尚未结束生命周期（后续仍有读取 `s`）时调用了 `v.push(42)`（触发 `mut v` 扩容重分配或 `own v` 销毁），`s` 将沦为悬垂指针。
* **形式化判定规则（Intraprocedural View Origin Liveness Freeze）**：
  1. 编译器在双向类型推导阶段为每个满足 $\text{IsView}(\tau)$ 的表达式 $e$（包括 `str`、`[]T`、`dyn Trait`、栈闭包及含视图字段的栈绑定结构体）静态计算**数据源根变量集合** $\text{Origin}(e) \subseteq \text{Vars} \cup \{\texttt{Static}\}$：
     $$\begin{aligned}
     \text{Origin}(\text{Lit}_{\text{str}}) &= \{\texttt{Static}\} \\
     \text{Origin}(x) &= \{x\} \quad (\text{当 } x \text{ 为 }\neg\text{IsView}(\tau) \text{ 的独立局部变量或形参，如 } \texttt{String} \text{ 或 } \texttt{Vec<T>}) \\
     \text{Origin}(x.\text{field}) &= \text{Origin}(x) \\
     \text{Origin}(f(e_1, \dots, e_n)) &= \bigcup_{i:\, \text{CanHoldSource}(\tau_i, \tau_{\text{ret}})} \text{Origin}(e_i) \quad (\text{仅当 } \text{IsView}(\tau_{\text{ret}}) \text{ 为真})
     \end{aligned}$$
  2. 在控制流图（CFG）上，通过反向活跃变量分析（Backward Liveness Analysis）计算每个局部视图变量 $s$ 的**活跃区间** $\text{Live}(s)$（即从 `val s = ...` 定义点到 $s$ 在任意 CFG 分支上的**最后一次读取点 Last-Use** 之间的所有程序点）。
  3. **源变量冻结不变量与托管对象禁创视图铁律 (`E0202_VIEW_INVALIDATION` & `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`)**：
     * 在程序点 $p \in \text{Live}(s)$ 处，对任意根变量 $v \in \text{Origin}(s)$，其所有权状态机被锁定为 $\texttt{FrozenByView}(s)$。若在 $p$ 处对 $v$ 执行 `mut v` 原地可变借用、`own v` 所有权移交、或直接重新赋值 `v = ...`，编译器立即静态拒绝并报错 **`E0202_VIEW_INVALIDATION`**（属于 `E0202_CONFLICTING_MUT_BORROW` 的精确子诊断）。由于允许创建视图的根变量仅限于唯一所有权的栈值 `T` 与原生独占指针 `*T`（不含多别名 `^T`），基于变量名集合 $\text{Origin}(s)$ 的静态冻结在数学上 100% 完备。
     * **托管共享对象 `^T` 静态禁止创建任何视图 (`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`) 与容器索引式 `for` 脱糖**：对于任意满足 $\text{IsView}(\tau)$ 的视图表达式 $s$（含 `str`、`[]T`、`dyn Trait`、栈闭包及流式迭代视图），必须满足：
       $$\forall u \in \text{Origin}(s),\quad \neg\text{GcTrace}(\text{Type}(u))$$
       即**严禁从任何托管对象 `^T`（或内部含 `^U` 的结构体/容器路径，如 `gc_obj.items.as_slice()`、`gc_obj.title.as_str()`）直接创建或借出任何视图**（违者立即静态报错 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**）。这一公理同时在编译期一举消灭了两大隐患：（1）彻底杜绝通过另一共享句柄别名 `b = a` 修改容器绕过 $\text{Origin}(s) = \{a\}$ 冻结检查；（2）彻底杜绝指向 Immix 托管堆内部（包括内嵌于 `^T` 的 15B SSO `String` 字段）的裸指针跨越 GC 压缩安全点！
       * **两个标准合规访问范式**：（a）若需对 `^T` 内部的 `String` 取 `str` 切片，只需先执行 `val local_s: String = gc_obj.title`（16B 栈拷贝，满足 $\neg\text{GcTrace}(\texttt{String})$），再调用 `local_s.as_str()`；（b）对任何含 `^U` 的容器或 `^T` 成员容器执行 **`for child in gc_obj.items` 或 `for (k, v) in gc_obj.table`** 遍历时，编译器在 `CoreAST` 阶段自动将其脱糖为免视图、免 `!` 错误通道的**槽位索引式循环**（线性容器走 `var __i = 0; while __i < c.len() { val child = c.__get_unchecked(__i); ...; __i += 1 }`，关联容器 `HashMap`/`LruCache` 走 `[0..__slot_cap())` 已占用桶扫描，每步提取局部根句柄，0 视图创建、0 异常通道污染，即使循环体内触发多别名扩容或 GC 疏散也 100% 内存安全）。

---

### 6.2 法则二：跨函数返回视图的形参溯源包含律与临时对象禁令 (`E0207_LOCAL_VIEW_RETURN_ESCAPE`)

* **潜在风险场景**：为什么 Rust 需要 `'a` 生命周期标注？因为当函数 `fn pick(a: str, b: str) -> str` 返回切片视图时，编译器需要知道返回值究竟借用自哪个参数，同时防止函数返回指向函数内部局部栈数组 `[N]T`、局部容器 `Vec<T>`、局部 `String` 或即将在函数出口销毁的 `own buf: StringBuf` / `own s: String` 形参的切片。
* **形式化判定规则（Return-View Parameter Provenance Law）**：
  1. **局部栈视图与非视图 `own` 消费形参零逃逸封锁**：对函数 $f(p_1, \dots, p_n) \to \tau_{\text{ret}}$，设允许提供返回视图的合法形参集为：
     $$\text{AllowedParams}(f) = \left\{\, p_i \;\middle|\; \text{Mode}(p_i) \in \{\texttt{Borrow}, \texttt{MutBorrow}\} \;\lor\; \text{IsView}(\text{Type}(p_i)) \,\right\}$$
     若返回类型满足 $\text{IsView}(\tau_{\text{ret}})$，则函数体内每一个 `return e` 语句必须满足：
     $$\text{Origin}(e) \;\subseteq\; \text{AllowedParams}(f) \cup \{\texttt{Static}\}$$
     若 $\text{Origin}(e)$ 溯源到了函数内部定义的局部变量（含 `val sub: String = s.sub_string(...)`）、未绑定局部变量的非视图临时对象（如 `return s.sub_string(0, 5)!.as_str()`，其语句级临时对象具有局部溯源 $\text{Origin} = \{\texttt{Temp}_{\text{stmt}}\}$）、局部定长数组 `[N]T`、局部容器，或将在函数退出时销毁底座的非视图 `own` 形参（$\text{Mode}(p_i) = \texttt{Own} \land \neg\text{IsView}(\text{Type}(p_i))$，如 `own buf: StringBuf` 或 `own s: String`），编译器静态拒绝并抛出 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。
  2. **调用处免 `<'a>` 保守交集绑定与语句级右值临时对象封锁**：
     * 在调用点 `val r = f(a_1, ..., a_n)`（当 $\text{IsView}(\tau_{\text{ret}})$ 为真时），编译器自动将返回值 $r$ 的源集合保守推导为所有可能提供视图数据的输入实参源集合之并集：
       $$\text{Origin}(r) \;=\; \bigcup_{i:\, \text{CanProvideView}(\text{Type}(p_i), \tau_{\text{ret}})} \text{Origin}(a_i)$$
     * **语句级临时对象借用封锁**：若某个实参或接收者 $a_i$ 是未绑定局部变量的非视图右值临时对象且满足 $\text{NeedsDrop}(\text{Type}(a_i))$（在当前语句分号处即销毁，如 `val r: str = get_string().as_str()`、`val r: str = s.sub_string(0, 5)!.as_str()` 或 `val r: str = extract_str(make_string_buf())`），而返回值视图 $r$ 的活跃区间 $\text{Live}(r)$ 超出当前语句，则静态报错 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（引导显式拆分为两行绑定局部变量）。

---

### 6.3 法则三：`*T` 独占堆、`SharedValue` 共享值全生命周期管理、跨堆隔离 (`E0208`) 与全量值结构体自动 RAII

`*T`（原生独占堆对象，以及内部持有 `*U` 的满足 $\text{UniqueMove}(\tau)$ 的栈值结构体）遵循 **“单一所有权（Single-Owner） + 显式 `own` 接力转移 + 编译期 CFG 控制流自动织入析构（Zero-RC / Zero-GC）”**；而 `String`、`Shared<T, Mode>`（跨线程同步共享句柄，默认 `Mode = ReadOnly`）与 `^T`（以及仅含 `TrivialCopy` 与 `SharedValue` 字段的业务结构体）满足 **$\text{SharedValue}(\tau)$**，遵循 **“默认赋值自动 `retain` 共享（零 `E0211` 报错） + 显式 `own` 零 RC 移动 + 作用域出口自动 `release`”**，两者统一纳入 $\text{NeedsDrop}(\tau)$ 的五阶段确定性生命周期管理：

#### 1. `*T` 与 `NeedsDrop` 变量从诞生到销毁的五阶段状态机 ($\sigma(x)$)

| 生命周期阶段 | 代码形态 | 编译期状态变迁 $\sigma(x)$ | 底层运行期指令与编译器织入行为 (`mir/raii_weaver.ts`) |
| :--- | :--- | :--- | :--- |
| **① 诞生**<br>*(Allocation)* | `val p = *Packet { ... }` | $\sigma(p) := \texttt{Alive}$ | 调用 `jn_alloc_box(sizeof(Packet))` 分配内存并初始化；`p` 成为该对象的**唯一合法所有者**。 |
| **② 借用访问**<br>*(Borrowing)* | `inspect(p)`<br>`update(mut p)` | 调用期间：$\texttt{Borrowed}$ / $\texttt{MutBorrowed}$<br>返回后：恢复 **$\texttt{Alive}$** | 仅向子函数传递 8 字节裸地址（`String` 传 `const JnString*`），**零引用计数增减**；被调子函数严禁 `free` 或逃逸存储该指针，调用返回后所有权 100% 留在当前函数。 |
| **③ 所有权转移**<br>*(Move via `own`)* | • `queue.push(own p)`<br>• `val p2 = own p`<br>• `return p`<br>• `p = *Packet { ... }` | $\sigma(p) := \texttt{Moved}$<br>*(覆写赋新值时维持 `Alive`)* | • **独占移动与共享拷贝分流**：对 `UniqueMove` 类型直接写 `val p2 = p`（未写 `own`）触发 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**；对 `SharedValue` 类型（如 `String`、`^T`）写 `val s2 = s` 自动织入 `retain` 拷贝，写 `val s2 = own s` 则零 RC 增减移交所有权；<br>• **责任移交**：一旦执行 `own p` 或 `return p`，当前作用域出口不再释放 `p`；若后续代码再次访问 `p`，静态报错 **`E0201_USE_AFTER_OWN`**；<br>• **可变变量覆写三步自赋值安全协议**：对 `var p` 执行 `p = rhs_expr` 时，严格按 **① 先求值 `val __tmp = rhs_expr` $\to$ ② 仅当第 1 步后仍满足 $\sigma(p) == \texttt{Alive}$ 时（即右值未通过 `own p` 消费左值）执行 `drop(own p_old)` $\to$ ③ 最后写入 `p = __tmp` 并置 $\sigma(p) := \texttt{Alive}$** 展开（同时保证 `s = s.sub_string(...)` 零 UAF 与 `s = f(own s)` 零二次释放）。 |
| **④ 分支汇合与提前返回**<br>*(CFG Join & `?`)* | • `val h = parse(p)?`<br>• `if c { send(own p) } else { log(p) }` | 汇合点统一归一化 | • **`?` 与中途 `return` 展开**：在每个提前返回分支前，自动对当前所有 $\sigma(v) == \texttt{Alive}$ 的变量按逆序插入析构调用；<br>• **`if/else` 不对称转移静态尾块补偿**：若 `then` 分支末尾 $\sigma(p) == \texttt{Moved}$ 而 `else` 分支末尾 $\sigma(p) == \texttt{Alive}$，编译器直接在 `else` 块末尾大括号前自动补齐 `Packet_drop(p)`（零运行期开销），汇合后统一置为 `Moved`；<br>• **循环内动态条件转移**：仅在静态无法确定分支的循环跨步转移中，栈上自动合成 1 字节 `bool __drop_flag_p` 保护。 |
| **⑤ 级联销毁**<br>*(Cascading Drop)* | 词法块结束 `}` | $\texttt{Alive} \to \text{Destroyed}$ | 按局部变量声明**逆序（LIFO，后创建先销毁）**调用编译器合成的 `T_drop(p)`：<br>1. 若类型定义了自定义 `fn drop(own self)`，先执行自定义清理；<br>2. **先内后外递归释放**：按字段逆序自动调用内部所有 `*U` 或 `UniqueMove` 值结构体字段的析构函数；<br>3. 最后调用 `jn_free_box(p, sizeof(T))` 归还自身堆块。 |

#### 2. 跨堆所有权隔离律 (`E0208_MOVE_OUT_OF_SHARED_GC`) 与全量值结构体自动 RAII

* **跨堆所有权隔离（Rule 3a — `E0208_MOVE_OUT_OF_SHARED_GC`）**：
  * 托管对象 `^Node` 允许存在多个共享别名句柄（`val n1 = node; val n2 = node`）。若允许通过 `own n1.raw_buf` 将 `^Node` 内部持有的独占资源 `*RawBuf`（或含 `*U` 的值结构体）单独移走并销毁，则别名 `n2.raw_buf` 将立即发生 Use-After-Free 或 Double-Free。
  * 因此，任何位于托管共享对象 `^T` 内部的满足 $\text{UniqueMove}(\tau_f)$ 的字段 `obj.field`，**静态禁止作为 `own` 左值被单独移出**（写 `f(own gc_obj.unique_field)` 立即触发 **`E0208_MOVE_OUT_OF_SHARED_GC`**）。对 `^T` 内部的独占字段仅允许：（1）只读借用或 `mut` 原地修改；（2）整槽位原子置换（`mem::replace`）；（3）随宿主 `^T` 在 Immix GC `finalize_fn` 中统一释放。
* **全量值结构体自动 RAII 织入（Rule 3b — Universal Value-Struct RAII）**：
  * 自动作用域析构不仅作用于直接声明的 `*T` 裸独占指针，而且**统一作用于所有满足 $\text{UniqueMove}(\tau)$ 的栈值结构体**（即定义了 `fn drop(own self)` 或递归包含 `*U` 字段的 `StructType`，如 `RawBuf`、`Vec<T>`、`StringBuf`、`HashMap<K,V>`、`File`、`TcpStream`）。
  * 编译器的 `mir/raii_weaver.ts` 在每个词法基本块退出边、显式 `return` 语句前、以及 `?` 错误提前传播分支处，对当前作用域内所有满足 $\sigma(x) == \texttt{Alive} \land \text{UniqueMove}(\text{Type}(x))$ 的局部变量严格按 **LIFO 逆序**自动织入析构调用，彻底消除手动调用 `.release()` / `.drop_vec()` 的遗漏风险。

#### 3. 显式定制销毁钩子 (`pub fn drop(own self)`) 与编译器自动级联兜底 (`__T_destroy`)

Jenny 采用 **“显式定制钩子 `pub fn drop(own self)` + 字段状态感知的两阶段自动级联析构”** 双层协同架构：
1. **90% 组合型业务结构体免手写 `drop`**：若结构体仅组合了标准库容器或 `*U` 字段而无底层 OS 裸句柄，无需编写 `drop`，编译器自动合成递归按字段逆序释放的 `__T_destroy`。
2. **10% 底层资源结构体显式定制 `pub fn drop(own self)`**：
   * 封装了 OS 文件描述符、Socket、C 裸指针或自定义内存池的结构体，可在 `impl T` 中显式定义 `pub fn drop(own self) -> void`；
   * **字段状态感知的两阶段析构（Field-State-Aware Two-Phase Destruction）**：
     * **自动级联防漏释放**：在用户编写的 `fn drop(own self)` 函数体执行完毕后，编译器自动检查 `self` 的所有满足 $\text{UniqueMove}$ 的成员字段 $f_k$；凡是仍处于 $\sigma(\text{self.}f_k) == \texttt{Alive}$ 的字段，编译器**自动在 `drop` 末尾按字段声明逆序追加调用 $f_k\text{.drop()}$**（用户只需编写针对外部裸句柄的清理代码，绝不会因漏写成员字段释放而内存泄漏）；
     * **支持在 `drop(own self)` 内主动转移成员字段，禁止在 `drop` 外拆解含自定义 `drop` 的类型（`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`）**：因为接收者是真正的 `own self`，允许在定制 `drop` 体内将某个内部字段通过 `dead_letter.push(own self.pending_pkt)` 移交给其他容器消费（此时 $\sigma(\text{self.pending\_pkt})$ 变为 `Moved`，编译器末尾自动跳过该字段的释放，**100% 零 Double-Free**）；但在 `drop` 函数体之外的任何方法或外部函数中，静态禁止对定义了自定义 `drop` 的类型执行字段级 `own x.field` 拆解（违者报 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**，防止跳过自定义 `drop` 导致标量 OS 句柄泄漏或 `drop` 内 UAF）；对于未定义自定义 `drop` 的纯组合结构体，则支持按字段粒度追踪 `PartiallyMoved` 并在覆写或汇合时仅析构剩余 `Alive` 字段！
3. **显式提前销毁 (`x.drop()`) 与自动作用域销毁无缝统一**：
   * 开发者或 AI 可在作用域中途显式调用 `x.drop()` 提前释放资源（如提前关文件或释放大缓冲区）；由于 `drop` 签名为 `own self`，调用后 $\sigma(x)$ 立即置为 `Moved`，后续误用报 `E0201_USE_AFTER_OWN`，且到达作用域末尾 `}` 时编译器自动跳过已 `Moved` 的 `x`。
4. **禁止含宿主阻塞或 `AllocGC` 副作用的 `drop` 进入 GC 托管堆、Arena 或 `static`（`E0213_SCOPED_RESOURCE_IN_GC_HEAP`）**：
   * 若结构体定制的 `fn drop(own self)` 声明了宿主 I/O、同步或托管堆分配副作用 `effects [IO | FileSystem | Net | Process | Sync | AllocGC]`，编译器自动将其推导为 `@scoped` 线性系统资源，**静态禁止将其分配为 `^T` 托管对象、装入 `^T` 字段、分配在 Arena 或声明为模块级 `static`**（防止 GC 清扫线程阻塞死锁、进程退出漏刷盘、或在 `finalize_fn` / 级联释放期间触发 `AllocGC` 导致 GC 重入与半销毁子树二次释放）。
5. **错误载荷移动语义与丢弃自动清理（`T ! E` & `AnyError`）**：
   * `raise` 与 `?` 传播的 16 字节错误值严格遵循 `own` 移动语义（冒泡期间 0 RC 波动）；其中 `pub error` 载荷内的 `^T` 字段（及 Tier-3 `> 64B` 自动装箱的外层 `^PayloadStruct`）保持为 **4B 直接词法句柄 `JnGcHandle`**（在 8B 槽位内零扩展存储，`root_rc >= 1` 常驻 `active_head`，不走堆内裸指针降级），当携带 `UniqueMove`、`String`、`Shared<T, Mode>` 或 `^T` 的错误在错误处理分支中被捕获且未重新 `raise` 时，编译器在分支末尾自动调用 `__jn_error_registry[code].drop_payload_fn` 释放错误载荷。
6. **跨线程四态同步共享句柄（`Shared<T, Mode = ReadOnly>` —— 消除 `Arc<Mutex<T>>` 套娃，100% 免 GC 原生原子 RC）**：
   * **零新语法特例（标准双泛型参数）**：`Shared<T, Mode>` 以第二个泛型参数显式标记跨线程并发同步策略（省略时默认 `Mode = ReadOnly`，即 `Shared<T>`），底层将 8B 原子计数头 `[strong_rc: u32 | weak_rc: u32]`、策略同步字与载荷 `T` **单次紧凑分配于原生堆**（0 二次装箱，与线程私有 Immix GC 100% 物理隔离，要求 $\neg\text{ContainsManaged}(T)$，否则报 `E0704`）：
     1. **`Shared<T>`（默认 `ReadOnly` 只读冻结共享，0 锁开销）**：通过 `Shared.new(own box_ptr)`（或 `box_ptr.share()`）将独占 `*T` 单向冻结为只读共享句柄；支持直接通过点号 `.` 无锁读取 `T` 的普通只读字段与只读 `self` 方法（禁止修改普通字段或调用 `mut self` / `own self` 方法，违者报 `E0106`）；若 `T` 内部显式声明了字段级同步包装器（`Atomic<F>` / `AtomicI64`、`RwLock<F>`、`Mutex<F>`），因这些包装器的 `.fetch_add(self)` / `.read(self, ...)` / `.lock(self, ...)` 接收者为只读 `self`（带 `effects [Sync]`），允许在 `Shared<T>` 下直接点号调用，完美支撑遗留系统混合大结构体（如 `Shared<ServerEngine>`）；
     2. **`Shared<T, RwLock>`（一写多读共享）**：通过 `Shared.new_rw(own box_ptr)` 创建，内嵌 OS 读写锁字；提供 `.read(self, fn(t: T) -> R) -> R ! SyncError`（多核并发只读借用）与 `.write(self, fn(mut t: T) -> R) -> R ! SyncError`（独占原地修改）；
     3. **`Shared<T, Mutex>`（独占互斥共享）**：通过 `Shared.new_mutex(own box_ptr)` 创建，内嵌互斥锁字与锁层级元数据；提供 `.lock(self, fn(mut t: T) -> R) -> R ! SyncError` 与双锁地址全序原子获取 `Shared.lock_pair(a, b, fn(mut x, mut y) -> R)`，全自动接入模块七四道防死锁体系（`E0705` 跨 `.await` 持锁拦截、`E0707` 同线程重入拦截、`LockLevel` 校验与 $<30\text{ns}$ 等待图死锁环检测）；
     4. **`Shared<T, Atomic>`（无锁硬件原子共享）**：通过 `Shared.new_atomic(val)` 创建（要求 `T` 为 $\le 8\text{B}$ `TrivialCopy` 标量/枚举），提供 `.load` / `.store` / `.swap` / `.compare_exchange` / `.fetch_add`；
   * **自動生命周期与跨线程弱引用 (`WeakShared<T, Mode>`)**：`Shared<T, Mode>` 满足 `SharedValue + Send + Sync`（赋值自动织入 `jn_shared_retain`，`own` 零计数转移，退出作用域织入 `jn_shared_release`）；当 `Shared<Node, Mutex>` / `Shared<Node, RwLock>` 构造跨线程父子双向图时，提供 8B `WeakShared<T, Mode>`（`s.downgrade()` / `w.upgrade() -> Shared<T, Mode>?`）利用 `weak_rc: u32` 破除跨线程引用计数环。

---

### 6.4 法则四：全局句柄池确定性根计数 (`JnGcHandlePool`) 与堆内直连 Immix 追踪闭环

> **完整架构规范参见**：[《模块十六：全局句柄池确定性根计数 (`JnGcHandlePool`) 与 Immix 托管堆架构设计 (`Jenny-Immix GC`)》](./16_immix_gc_and_managed_heap_architecture.md)。

为了彻底消灭传统 GC 的“全量调用栈扫描”与“全量引用计数环泄漏”，同时避免迫使开发者在 `rc` 与 `gc` 之间做二选一（全语言**只有唯一的 `^T` 强类型与配套的 8B 代际弱引用 `weak ^T`，无 `^in(rc)` / `^in(gc)` 之分**），Jenny 融合 **Google V8 (`HandleScope`) / JVM JNI 跨 C 边界句柄表**、**Lean 4 / Swift 借用消除 RC**、**Unity DOTS / Vale 代际弱句柄**、**Immix (*PLDI 2008*)** 与 **RC-Immix / LXR (*OOPSLA 2013 / PLDI 2022*)**，对 `^T` 托管对象确立 **“外部边界句柄引用计数（`JnGcHandlePool`）+ 2-bit 堆入度单父树级联释放（`HEAP_NONE / HEAP_UNIQUE / HEAP_SHARED`）+ 零追踪弱引用（`weak ^T`）+ 托管堆内直连裸指针追踪（`JnGcTypeDesc`）”** 架构：

#### 1. 词法根、代际弱引用 (`weak ^T`) 与堆内边三态协同表示
* **词法根区域（调用栈、异步协程帧 `<Fn>_Frame`、`*in(...)` Arena、`@tls static` 堆域静态变量 —— 绝不可能被 `^T` 反向拥有）**：
  * **直接 `^T` 根变量与三级传参 ABI**：直接声明的栈局部变量、`@tls static g: ^T`、`pub error` 载荷内的 `^T` 字段以及异步协程帧中跨 `await` 挂起的直接 `^T` 字段持有全局句柄池槽位索引 `JnGcHandle`（4B `uint32_t`），由编译器 `mir/raii_weaver.ts` 自动维护词法根引用计数 `root_rc`（新建栈别名 `root_rc++`，离开作用域 `root_rc--`；`@tls static g: ^T` 将当前堆域槽位 `slot->root_rc` 置为 `JN_GC_RC_IMMORTAL` 且 `retain/release` 对称短路；**默认只读借用 `foo(x)` 与可变借用 `foo(mut x)` 均零 `root_rc` 加减开销，并共享三级传参 ABI**：Tier 1 直接调用且被调传递闭包无 `AllocGC` 传 8B 裸指针 `const T*` / `T*`，Tier 2 直接调用但含 `AllocGC` 传 4B `JnGcHandle`，Tier 3 函数指针间接调用/`dyn Trait` 虚调用/模块 13 热更新边界保守传 4B `JnGcHandle`；且在字段赋值 `a.next = rhs` 中强制先求值 `rhs` 再从句柄解引用 `&a_raw->next`，跨 `AllocGC` 安全点绝不驻留裸指针）。此时若对象处于 `HEAP_NONE (0)`，一旦最后一个栈变量离开作用域（`root_rc == 0`），**当场 $O(1)$ 确定性释放（并顺着内部 `HEAP_UNIQUE` 子边级联释放整棵单父树，0 GC 介入）**。
  * **四类复合宿主根注册（`GcTrace(T) == true`）**：任何结构体字段（`^A`、`*B`、`*in(arena) B`、栈值结构体 `S`）或容器缓冲区（`Vec<^U>`、`HashMap<K, ^U>`）内部的 `^U` 槽位**统一存储 8 字节裸指针 `U*`**。为确保根枚举 100% 完备，四类满足 `GcTrace(T) == true` 的词法复合宿主（注：纯弱引用复合体如 `Vec<weak ^T>` 满足 `GcTrace == false`，无需登记复合根）通过 $O(1)$ **双向链表节点 `JnGcCompositeRoot { var_addr, trace_fn, prev, next }`** 注册至当前 `JnGcHeapDomain` 的 `composite_roots`：
    1. **同步调用栈复合变量**（如 `var v: Vec<^Node>`、`var b: *BoxWithGc`）：栈上内联双链表节点 `__root_v` 在局部槽位 `&v` 的完整词法作用域内保持挂接（仅在退出边 `}`/`return`/`?`/`break`/`continue` 或无重赋值的终态 `v.drop()` 处摘除）；中途执行 `own v` 时保留 `__root_v` 挂接并将 `v` 内部指针原地置空（`v.buf.ptr = NULL; v.len = 0`），确保 `v = identity(own v)` 第 3 步写回新值时自动恢复追踪保护；
    2. **异步协程帧 (`<Fn>_Frame`)**：状态机 `state` 感知的 `<Fn>_Frame_trace` 注册在帧内，帧重分配搬移时通过 `jn_gc_relocate_composite_root` $O(1)$ 同步修补邻居 `prev->next` / `next->prev` 与 `var_addr`，协程取消（`ACTION_CANCEL`）时先摘除 `composite_roots` 再释放缓冲；
    3. **Arena 分配器 (`BumpArena`)**：在 Arena 内分配 `*in(arena) Node`（含 `^U`）或 `Vec.new_in(arena)`（元素含 `^U`）时挂入 `arena.gc_trace_head`（与负责非平凡析构的 `cleanup_head` 物理分离），Arena 自身仅在首次挂载时向 `composite_roots` 注册一次；执行 `arena.reset()` 或 `BumpArena_drop(&arena)` 时严格按三步执行：**① 先从 `composite_roots` 摘除并置 `gc_trace_head = NULL` $\to$ ② 逆序执行 `cleanup_head` $\to$ ③ 回拨/释放 Arena 内存块**（不做逐元素级联，孤立子节点交由 GC 回收）；
    4. **堆域级静态复合变量 (`@tls static`)**：在该 `JnGcHeapDomain` 首次初始化时永久挂入所属 `composite_roots`（无 `@tls` 的全局 `static` 强制仅允许常量或 `Shared<T, Mode>`，`E0704`）。
* **动态堆图内部与 2-bit 单调堆入度状态机（`HEAP_NONE (0) -> HEAP_UNIQUE (1) -> HEAP_SHARED (2)`）**：
  * 当 `B` 首次被强引用写入任何结构体字段或容器槽位（含构造字面量初始化 `^Node { next: b }`、字段赋值 `a.next = b`、`mem::replace`、`vec.push(b)`；同址自赋值 `a.next = a.next` 短路）时，写屏障将其 `HEAP_STATE` 从 `HEAP_NONE (0)` 升为 **`HEAP_UNIQUE (1)`（单父树节点）** 并直接写入 8B 裸地址 `B*`；当父节点销毁、槽位被覆写或执行容器移除操作（`clear`/`truncate`/`remove`/未绑定 `pop`）时，若 `B` 仍为 `HEAP_UNIQUE` 且 `root_rc == 0`，**当场 $O(1)$ 确定性级联释放 `B` 及其单父子树，免进 GC**！
  * 仅当已处于 `HEAP_UNIQUE` 的 `B` 被第二次强写入另一堆槽位（多父 DAG 或强引用成环）时，才升为粘性态 **`HEAP_SHARED (2)`** 交由 Immix GC 追踪回收（彻底根除 `^A <-> ^B` 同堆环与 `^A <-> *B` / `^A <-> Vec<^A>` 跨堆环死锁）。
* **零追踪成本代际弱引用（`weak ^T`）**：
  * 物理表示为 8 字节纯值 `JnWeakGcRef { handle_idx: u32, gen: u32 }`（复用 `JnGcHandleSlot` 尾部 4B 对齐空隙存 32 位代际号 `gen`，满足 `TrivialCopy`，拷贝/销毁 0 开销，无需 `trace_fn` 扫描）；
  * 调用 `node.weak() -> weak ^T`（若接收者为堆内裸指针路径 `parent.child.weak()` 则临时提升句柄后释放）仅置位 `JN_GC_FLAG_HAS_WEAK`，**绝不推进父节点的 `HEAP_STATE`**！因此在 DOM/AST 树（`child.parent: weak ^Node?`）、双向链表与观察者列表中，整棵双向树保持 `HEAP_NONE` + `HEAP_UNIQUE`，离开作用域时 **100% 当场级联释放，0 GC 介入**；目标销毁时 `slot->gen++`，后续 `w.upgrade() -> ^T?` $O(1)$ 返回 `none`；Immix GC 搬迁对象时自动更新 `slot->obj_ptr`，**0% 弱表扫描开销**。
* **域隔离与模块级 `static` 线程模型分流（`E0704`）**：**所有 `^T`、`weak ^T` 及满足 `ContainsManaged(T) == true` 的复合类型一律为 `!Send`**，严禁跨 `WorkStealing` 多线程边界发送或声明为无 `@tls` 的全局 `static`（全局跨线程静态变量强制使用 `Shared<T, Mode>`，单线程静态托管根强制标 `@tls static`），确保每个 `JnGcHeapDomain` 100% 零锁无原子开销。

```c
/* 编译器为每个含 ^T 分配的具体类型 T 自动生成静态只读描述符 */
typedef struct JnGcTypeDesc {
    uint32_t type_id;                                       /* [PkgHash16 | TypeHash16] */
    uint32_t obj_size;                                      /* sizeof(T) 字节大小 */
    void (*trace_fn)(void* obj, void (*visit)(void** slot));/* 递归扫描内部 ^U 及穿透 *B / Vec<^U> 的裸指针槽位 */
    void (*finalize_fn)(void* obj);                         /* 级联析构内部持有的 *U / UniqueMove 字段 */
} JnGcTypeDesc;

typedef struct JnGcHeader {
    uint32_t handle_idx;  /* 反向绑定全局句柄池槽位 (若无强栈根且无 HAS_WEAK 则为 0xFFFFFFFF) */
    uint16_t type_idx;    /* 指向全局静态表 g_jn_gc_type_table[type_idx] */
    uint8_t  line_span;   /* 占用的 128B Immix Lines 数量 (LOS 大对象为 0xFF) */
    uint8_t  flags;       /* bit 0: Marked; bits 1..2: HeapState(None/Unique/Shared); bit 3: Forwarded; bit 4: HasWeak */
} JnGcHeader;
```

#### 2. 零盲目栈扫描三阶段单趟精确回收与单父树 $O(1)$ 当场级联释放
1. **孤立对象 (`HEAP_NONE`) 与单父树 (`HEAP_UNIQUE`) 当场级联释放快路径**：当外部句柄离开作用域使 `root_rc` 归零（且处于 `HEAP_NONE`），或父节点销毁/槽位覆写移除 `HEAP_UNIQUE`（且 `root_rc == 0`）子节点的唯一父边时，当场通过工作栈级联执行 `finalize_fn`、失效弱引用（`gen++`）并释放 Immix 行，无需等待 GC！
2. **阶段一：从词法根池直接提取根集合（0% 盲目调用栈扫描）**：当触发 `jn_immix_collect()` 时，直接遍历 `JnGcHandlePool.active_head`（`root_rc > 0` 的直接 `^T` 根）与 `composite_roots`（四类复合宿主的 `croot->trace_fn(croot->var_addr, jn_gc_visit_slot)`）。
3. **阶段二：跨堆直连指针单趟标记与机会主义疏散 (`jn_gc_visit_slot`)**：从 `MarkStack` 弹出对象，调用 `type_desc->trace_fn(obj, jn_gc_visit_slot)` 沿着堆内直接裸指针（穿透拥有的 `*B` 与 `Vec<^U>`）标记可达图与 128B `line_marks`（LOS `>8KB` 大对象设置 `line_span = 0xFF` 且不参与搬移）；若目标对象位于待疏散的高碎片候选块，在 `jn_gc_visit_slot` 中单趟搬移至 `new_addr`、在旧载荷前 8B 写入转发地址并置 `JN_GC_FLAG_FORWARDED`，同时同步更新 `*slot = new_addr` 及 `jn_gc_slot((JnGcHandle){hdr->handle_idx})->obj_ptr = new_addr`（所有 `weak ^T` 自动指向新地址，0 弱表扫描）。
4. **阶段三：弱槽位失效、跨堆级联终结与块/行状态复位**：对不可达白对象，若带有 `HAS_WEAK` 则置 `slot->obj_ptr = NULL` 并递增 `slot->gen++`，同步调用 `finalize_fn(obj)` 级联释放内部持有的 `*B` 原生资源，随后统一复位 `line_marks`（含已疏散候选块的旧源行）。

---

### 6.5 核心内存安全定理与形式化归纳证明概要 (Soundness Theorems)

在包含上述四条完备性法则的 $\lambda_{\text{Jenny}}$ 形式化语义下，设程序状态为三元组 $(\Sigma_{\text{native}}, \Sigma_{\text{gc}}, \mathcal{S}_{\text{stack}})$，我们有以下三条核心安全不变量（证明由类型系统对求值步 $e \mapsto e'$ 的结构归纳法给出）：

1. **定理 1（独占原生堆零悬垂与精确一次释放 — Affine Native Heap Safety）**：
   $$\forall \ell \in \text{dom}(\Sigma_{\text{native}}),\quad \left|\{ x \in \mathcal{S}_{\text{stack}} \cup \Sigma_{\text{native}} \cup \Sigma_{\text{gc}} \;\mid\; \text{Owns}(x, \ell) \land \sigma(x) = \texttt{Alive} \}\right| = 1$$
   * **证明要点**：初始化 `*T` 产生唯一 `Alive` 所有者；默认传参 `x: T` 与可变传参 `mut x: T` 仅产生栈帧受限借用而不复制所有权；`own x` 将原绑定状态迁移为 `Moved`（法则三 `E0208` 阻止从共享 `^T` 中移出 `*U` 破坏唯一性）；作用域退出或 GC `finalize_fn` 恰好对每个 `Alive` 绑定执行一次 `drop`，故既不可能发生 Double-Free，也不可能发生 Use-After-Own。
2. **定理 2（无 `'a` 栈绑定视图零逃逸与零失效 — View Non-Dangling Theorem）**：
   $$\forall v \in \mathcal{S}_{\text{stack}} \text{ s.t. } \text{IsView}(\text{Type}(v)),\quad \text{At any read of } v:\; \text{Origin}(v) \subseteq \text{ValidRegions}(\mathcal{S}_{\text{stack}}, \Sigma)$$
   * **证明要点**：法则二（`E0207`）归纳地保证了任何函数返回的视图其 $\text{Origin}$ 必收敛于调用栈上更外层的存活实参或 `'static`；视图被禁止装入 `*T` / `^T` 堆对象（`E0203`），且禁止从 `^T` 托管对象派生视图（`E0215`）；而在视图的活跃区间 $\text{Live}(v)$ 内，法则一（`E0202`）静态冻结了 $\text{Origin}(v)$ 中所有根容器的可变借用与销毁操作，故视图底层指针在最后一次读取前绝不可能发生重分配失效。
3. **定理 3（托管堆双通路根活性保持与跨堆零泄漏 — Dual-Rooted GC Liveness & Termination）**：
   * **证明要点**：任何在后续计算中可能被解引用的托管对象 $\ell_{\text{gc}} \in \Sigma_{\text{gc}}$，必满足以下两条根可达通路之一：（a）由 `JnGcHandlePool.active_head` 中满足 `root_rc >= 1` 的直接句柄根指向；或（b）由 `JnGcHandlePool.composite_roots` 双链表中注册的四类活跃复合宿主（同步栈变量、`<Fn>_Frame` 异步帧、`BumpArena.gc_trace_head`、`static` 复合体）经 `croot->trace_fn` 指向；并可进一步经由堆内 8B 直连裸指针与 `JnGcTypeDesc.trace_fn` 传递可达。阶段一双通路根枚举与阶段二单趟堆内追踪（含转发指针修正）保证 $\ell_{\text{gc}}$ 在存活期绝不被误回收或悬垂；当 $\ell_{\text{gc}}$ 从两条根通路均不可达（或未入图且 `root_rc == 0`）时，`finalize_fn` 保证其嵌套持有的 $\Sigma_{\text{native}}$ 独占资源被确定性释放。
