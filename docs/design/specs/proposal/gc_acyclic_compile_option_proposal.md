# `gc` 编译期静态禁环选项（`gc_policy`）提案：一套语言同时对标 Go 易用性与 Rust 零非确定性 GC

> **状态**：草案（待用户评审拍板）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-C 两阶段迭代、R-D 不做过度承诺）
> **关联规范**：[`next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md)、[`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §4.3、[`surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4、[`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)

---

## 1. 背景与战略定位

在系统编程与应用开发的真实光谱中，开发者对内存管理的需求存在明显的场景分化：
1. **高生产力业务 / 原型 / 工具链开发（对标 Go / TypeScript / C#）**：
   - 希望用简单的 `gc T` 表达共享对象图（包括任意双向关联图），不想在初期心智上被生命周期或回边弱化打断；
   - Jenny 的 `next/03` 采用“**统一引用计数（无环立释）+ 后备追踪回收环**”方案，天然满足这一需求。
2. **底层系统 / 实时控制 / 游戏引擎核心 / 高频基础设施（对标 Rust / C++）**：
   - **严格排斥任何非确定性析构与后台/安全点追踪扫描暂停（0 Tracing GC）**；
   - 但又经常需要单线程/域内共享所有权（如 DAG、共享配置、父子 UI/场景树、事件回调），若完全禁用 `gc T` 而只靠独占 `heap T`，写共享树/DAG 会非常繁琐。

由于 Jenny 的 `gc T` 底座已经是**精确引用计数（`rc == 0` 立即确定性析构）**，后备追踪收集器（影子栈根枚举 + `trace_fn` 标记清扫）**存在的唯一目的就是兜底回收“强引用环”**。

因此，只要我们提供一个**编译期策略选项 `gc_policy`**，在用户开启 **`acyclic`（静态无环）** 模式时，由编译器在编译期 100% 静态阻断强引用环的形成：
- **对标 Go**：默认 `gc_policy = "cyclic"`，允许任意环，后备追踪自动兜底，心智负担最低；
- **对标 Swift ARC / Rust `Rc`（0 Tracing GC）**：开启 `gc_policy = "acyclic"`，编译器静态强制回边使用 `gc(weak) T`（連闭包强捕获 `self` 成环都能在编译期抓出！），所有 `gc T` 对象 **100% 在 `rc == 0` 瞬间确定性释放**，且编译器可**完全省去影子栈根登记与后备标记-清扫收集器**；
- **对标 Rust 硬实时（0 GC 域）**：开启 `gc_policy = "forbid"`（或 `allow_effects` 不含 `AllocGC`），彻底禁止 `gc T`，只用栈、`heap T`、`arena T`、`handle T`。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担）**：
  - 用户不学两套语言：`gc T` 与 `gc(weak) T` 的语法与语义在两种模式下完全一致；
  - 默认 `cyclic` 模式零额外约束；开启 `acyclic` 模式时，不可变递归结构（如 AST、持久化树 `val left: gc? Tree`）与已标 `gc(weak)` 的父子结构**自动通过、零多余标注**，仅在确实可能形成运行期强引用环的回边处报错并提示改为 `gc(weak)`。
- **B（编译期形式化安全）**：
  - 基于**构造事务时间戳严格单调性**与**强引用类型有向图 $G_S$**，静态无环判据在数学上是 **100% 健全（Sound）的充分条件**——只要通过编译期检查，运行期绝对不可能构造出任何 `rc > 0` 的不可达强引用环；
  - 规则完全显式化（R-A）：单态化后在有限类型有向图上做强连通分量（SCC / Tarjan 算法）检测，算法复杂度为 $O(|V| + |E|)$。
- **C（实现期优化目标，遵循 R-D）**：
  - 当整个构建目标处于 `gc_policy = "acyclic"`（或 `forbid`）时，后端可不生成影子栈帧压栈/出栈、复合根双链表登记、`trace_fn` / `detach_fn` 描述符及后备标记清扫器；
  - 省去影子栈与安全点检查后的吞吐提升幅度为**目标值（待实测，阶段 4 S4.2 C99 后端对比回填）**。

---

## 3. 核心设计

### 3.1 三档 `gc_policy` 编译与包配置选项

在 `Tapestry.toml` 的 `[build]`（或包根配置）及编译器 CLI（`--gc-policy=<mode>`）提供三档策略：

| 策略档位 | 含义 | 编译期静态检查 | 运行期行为与代码生成 | 对标场景 |
| :--- | :--- | :--- | :--- | :--- |
| **`cyclic`**（默认） | 允许强引用环 | 常规 `next/03` 检查（不限制强引用环） | `rc == 0` 立即析构 + 影子栈根枚举 + 后备追踪回收不可达环 | Go / 业务应用 / 复杂图快速开发 |
| **`acyclic`** | **静态无环确定性 RC** | **开启 §3.2 强 `gc` 类型图静态禁环检查（`E0339`）** | **100% `rc == 0` 确定性立释**；全程序 `acyclic` 时**不生成影子栈根枚举与后备追踪器（0 Tracing GC）** | Swift ARC / Rust `Rc` / 游戏与系统开发（确定性释放 + 易用共享） |
| **`forbid`** | 禁用托管堆 `gc` | 任何 `new gc` 或 `gc` 类型使用报 `E0204` / 策略拒绝 | 无 `gc` 堆分配，仅使用栈 / `heap` / `arena` / `handle` | Rust `no_std` / 硬实时 / 内核模块 |

> **跨包依赖合并规则**：当根包配置为 `gc_policy = "acyclic"` 时，编译器对根包及所有被链接依赖包中可达的 `gc` 类型与泛型实例化结果统一执行 `acyclic` 检查，确保依赖库也不会暗中引入强引用环。

---

### 3.2 数学基础与编译期静态无环判定算法（L0 形式化规则）

#### 3.2.1 为什么“纯不可变字段（`val`）的自递归类型”绝对不可能成环？

根据 [`core/02 §3.2` 构造事务公理](../core/02_ownership_and_borrowing.md)，`new gc T { f1: e1, ... }` 必须先完成所有字段初始值的求值，最后才分配并返回新对象 $o$。
- 为每个运行期诞生的 `gc` 对象赋予严格递增的出生序号 $t(o) \in \mathbb{N}$；
- 若对象 $o_1$ 通过**不可变（构造后永不改写）**路径直接或间接持有对象 $o_2$ 的强引用，则 $o_2$ 必定在 $o_1$ 分配前就已存在，故必有：
  $$t(o_1) > t(o_2)$$
- 由于 $(\mathbb{N}, >)$ 是严格全序，纯不可变强边不满足自反性与对称性，**即使在同一个递归类型内部（如 `struct Ast { val children: [2]gc? Ast }`），运行期也只能构成有向无环图（DAG）或树，永远不可能成环**！
- **推论**：运行期强引用环 $o_1 \to o_2 \to \dots \to o_1$ 成立的**必要条件**是——环上至少有一条边是在目标对象诞生之后，通过**可变位置写入**建立的！

#### 3.2.2 强 `gc` 类型有向图 $G_S = (V, E_{\text{val}} \cup E_{\text{mut}})$ 的构造

编译器在单态化/泛型实例化完成后（与 `E0305` 同阶段），构造有向图 $G_S$：

1. **顶点集 $V$**：
   - 程序中所有具名复合类型（`struct`、`enum`）、函数签名擦除类型（`gc fn(...) -> R`）与动态特征擦除类型（`gc dyn Trait`）。
2. **完全忽略的边（不进入 $G_S$）**：
   - **弱引用 `gc(weak) U`**：弱引用不增加 `rc`（[`next/03 §5`](../next/03_gc_and_managed_heap.md)），不会阻止目标对象 `rc` 归零析构；
   - **非托管引用 `arena U` / `handle U` / `raw U`**：不属于 `gc` 强引用。
3. **只读强边 $T \xrightarrow{\text{val}} U$**：
   - 从类型 $T$ 出发，经由 `struct` 的 **`val`（不可变）字段**、`enum` 变体载荷、元组或定长数组 `[N]...`（不含 `var` 字段、不含可追加容器），直接到达 `gc U`（或经内联值类型/`heap` 独占盒传递到达 `gc U`）。
4. **可变强边 $T \xrightarrow{\text{mut}} U$**：
   - **情形 a（`var` 字段）**：从类型 $T$ 出发，路径上经过至少一个 **`var` 可变字段**（无论在 $T$ 自身还是在内联子结构体/`heap` 盒内），到达强引用 `gc U`；
   - **情形 b（动态可变容器或同步原语）**：从类型 $T$ 出发，路径上经过至少一个可在构造后修改元素的容器或原语——包括 **`Vec<...>`、`SlotBuf<...>`、`shared(...)`**——到达强引用 `gc U`。
5. **闭包与特征擦除边（精准捕获“闭包强捕获 `self` 成环”）**：
   - 在每个装箱闭包构造点 `new gc fn(...) [cap_1, ..., cap_k] { ... }`，若捕获项 `cap_i` 的类型含有强引用 `gc U`（或内联复合类型 $U$），向图中添加边：
     $$\texttt{gc fn(...)} \xrightarrow{\text{val}} U$$
   - 在每个特征对象擦除点（将含 `gc` 的具体类型 `ImplType` 擦除为 `gc dyn Trait`），向图中添加边：
     $$\texttt{gc dyn Trait} \xrightarrow{\text{val}} \text{ImplType}$$

#### 3.2.3 静态无环判定定理与诊断码 `E0339_GC_STRONG_CYCLE_POTENTIAL`

- **判定规则**：
  在 `gc_policy = "acyclic"` 下，对图 $G_S = (V, E_{\text{val}} \cup E_{\text{mut}})$ 求强连通分量（SCC）。**若存在任何有向环（含长度为 1 的自环）包含至少一条可变强边（$\in E_{\text{mut}}$），则编译期报错 `E0339_GC_STRONG_CYCLE_POTENTIAL`**。
- **诊断信息要求**：
  报错时必须打印出完整的环路链条（指出哪一步是 `var` 字段 / `Vec` 可变边、哪一步是强引用或闭包捕获），并给出明确的修复建议：
  1. 将环路中的回边字段（如 `Child.parent`）或闭包捕获项从 `gc T` 改为 **`gc(weak) T`**（通过 `.weak()` 降级，访问时 `.upgrade()`）；
  2. 若确需构建任意强连通可变图（如图算法），改用 **`arena T` / `arena('a) T`**（批量释放）或 **`handle T`**（显式句柄表），或将包策略设为 `gc_policy = "cyclic"`。

---

### 3.3 正反例推演验证

```jenny fragment
// =========================================================================
// ✅ 正例 1：带可变子列表的父子树（回边用 gc(weak)，UI / DOM / 场景树标准写法）
// =========================================================================
pub struct SceneNode {
    pub name: String,
    pub parent: gc(weak) SceneNode,     // 弱引用：不进入 G_S
    pub var children: Vec<gc SceneNode> // SceneNode --mut--> SceneNode？不！
                                        // 注意：children 指向的是子 SceneNode（同类型！）
}
```

> **⚠️ 关键推演发现（同类型可变父子树的区分！）**：
> 看上面正例 1 中的 `SceneNode`：如果 `SceneNode` 既是父又是子（**同构树**，`children: Vec<gc SceneNode>`），在粗粒度的“类型图”里，`SceneNode` 自身通过 `Vec<gc SceneNode>` 指向了 `SceneNode` 自身，会形成自环 `SceneNode --mut--> SceneNode`！
> 我们必须仔细区分这两种情况：
> 1. **异构父子层级**（如 `Window -> Panel -> Button` 或 `Dept { var members: Vec<gc Member> }` + `Member { dept: gc(weak) Dept }`）：类型不同，类型图 $G_S$ 天然无自环，100% 直接通过；
> 2. **同构可变递归节点**（如 `SceneNode { var children: Vec<gc SceneNode> }` 或 `Node { var next: gc? Node }`）：
>    - 因为父和子都是同一个名义类型 `SceneNode`，如果允许任意对 `a.children.push(b)` 赋值，用户在运行期写 `a.children.push(b); b.children.push(a)` **确实会形成运行期环**（纯靠类型名无法阻止两个同类型可变节点互指）！
>    - 在 Jenny 中，同构可变树/图有三种清晰解法：
>      - **解法 α（独占所有权树）**：子节点由父节点独占拥有，写 `var children: Vec<heap SceneNode>`，父回边用 `arena` / `handle`；
>      - **解法 β（不可变构造树/DAG）**：`children` 在构造时确定（只读切片或不可变字段），只有读强边 `SceneNode --val--> SceneNode`，在 `acyclic` 下合法；
>      - **解法 γ（任意同构可变图）**：使用专为同构图设计的 `arena('a) SceneNode` 或 `handle SceneNode`！

再看其余典型正反例：

```jenny fragment
// =========================================================================
// ✅ 正例 2：异构父子层级 + 弱引用回边（acyclic 下 100% 通过）
// =========================================================================
pub struct Document {
    pub var pages: Vec<gc Page>,        // Document --mut--> Page
}
pub struct Page {
    pub doc: gc(weak) Document,         // 弱引用，无 Page -> Document 强边
    pub title: String,
}

// =========================================================================
// ✅ 正例 3：不可变同构递归树 / 持久化 DAG（acyclic 下 100% 通过）
// =========================================================================
pub struct ExprAst {
    pub op: i64,
    pub left: gc? ExprAst,              // val 只读字段：ExprAst --val--> ExprAst
    pub right: gc? ExprAst,             // 全是 val 边，t(parent) > t(child)，绝对无环！
}

// =========================================================================
// ❌ 反例 1：异构父子层级忘写 weak（编译期报错 E0339）
// =========================================================================
pub struct BadPage {
    pub doc: gc Document,               // ❌ Document --mut--> BadPage --val--> Document
}

// =========================================================================
// ❌ 反例 2：回调闭包强捕获宿主 self（编译期报错 E0339，拦截经典内存泄漏！）
// =========================================================================
pub struct Controller {
    pub var on_event: gc? fn() -> void, // Controller --mut--> gc fn() -> void
}

pub fn bind_bad(c: gc Controller) -> void {
    // ❌ new gc fn 强捕获了 c: gc Controller，形成 gc fn() -> void --val--> Controller 环！
    c.on_event = new gc fn() [c] -> void {
        return
    }
}

// ✅ 修复反例 2：先 .weak() 再捕获（acyclic 下 100% 通过）
pub fn bind_ok(c: gc Controller) -> void {
    val weak_c: gc(weak) Controller = c.weak()
    c.on_event = new gc fn() [weak_c] -> void {
        if weak_c.upgrade() is some(strong_c) {
            // 安全使用 strong_c
        }
        return
    }
}
```

---

## 4. 在 `acyclic` 模式下对 `next/03` 运行时的化简效应

当编译单元以 `--gc-policy=acyclic` 构建时：
1. **保留部分**：
   - `gc T` 8B 裸指针表示、对象头 `JnGcHeader`（8B）、`rc` 统一引用计数（A16）、`gc(weak) T` 侧表（`JnGcWeakTable`）、`KA` / `KB` 隐式访问守卫（A9）、域结束第 1–4 步（纤程、`@tls`、句柄表释放）。
2. **编译期直接裁除的部分（0 开销）**：
   - **零影子栈帧（Shadow Stack）**：函数入口/出口无需维护影子帧链表，局部变量与临时值无需登记到影子槽（[`next/03 §3.1`](../next/03_gc_and_managed_heap.md)）；
   - **零复合根双链表**：`Vec<gc T>`、栈闭包、句柄表无需在构造/析构时插拔 `composite_roots` 双链表（[`next/03 §3.2`](../next/03_gc_and_managed_heap.md)）；
   - **零 `trace_fn` / `detach_fn` 代码生成**：无需为每个含 `gc` 类型生成追踪与拆边函数（[`next/03 §7`](../next/03_gc_and_managed_heap.md)）；
   - **零后备标记-清扫收集器**：运行期永不触发整堆扫描，100% 确定性在 `rc == 0` 时当场析构并归还内存。

---

## 5. 受影响的规范与规划文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **vNext 托管堆规范** | [`docs/design/specs/next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) | 新增一节 `gc_policy` 三档策略（`cyclic` / `acyclic` / `forbid`）、强 `gc` 类型图 $G_S$ 与可变边静态无环判据，以及 `acyclic` 构建下豁免影子栈与后备追踪的规则 |
| **vNext 谓词表** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) | §4.3 补充说明 `MayContainStrongGc` 在 `acyclic` 模式下细分为只读边与可变边，供类型图 SCC 检查消费 |
| **模块与包配置** | [`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) | §4 `Tapestry.toml` 补充 `gc_policy = "cyclic" \| "acyclic" \| "forbid"` 配置说明 |
| **诊断码注册表** | [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) | 登记 `E0339_GC_STRONG_CYCLE_POTENTIAL`（`vnext`，定义处 `next/03`） |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 在阶段 2 S2.4（`next/03` 统一引用计数）加入 `--gc-policy=acyclic` 与 `E0339` 静态检查 |

---

## 6. 待用户拍板的决策点

1. **决策点 Q1（三档 `gc_policy` 配置设计）**：
   - 是否同意提供 `gc_policy = "cyclic"（默认） | "acyclic" | "forbid"` 三档编译/包级选项？
2. **决策点 Q2（强类型图 + 可变边 $\xrightarrow{\text{mut}}$ 静态判据）**：
   - 是否同意 §3.2 的判据：**允许纯 `val` 不可变递归结构（如 AST / 持久化树）与 `gc(weak)` 回边，仅在强 `gc` 类型有向环中包含至少一条可变边（`var` 字段 / `Vec` / `SlotBuf` / `shared`）时报错 `E0339`**（含对 `new gc fn` 强捕获宿主成环的静态拦截）？
3. **决策点 Q3（同构可变树/图的引导）**：
   - 如 §3.3 正例 1 推演所示，对于“父子是同一个名义类型且含可变子列表（如 `struct Node { var children: Vec<gc Node> }`）”的同构可变结构，因为静态类型上无法阻止 `a.children.push(b); b.children.push(a)`，在 `acyclic` 模式下会报 `E0339` 并引导用户改用 `arena('a) Node` / `handle Node` / `Vec<heap Node>`（或切回 `cyclic` 模式）——是否认可这一边界？
4. **决策点 Q4（是否需要支持单向告警 `W` 模式）**：
   - 在默认的 `gc_policy = "cyclic"` 下，是否需要可选开启编译期提示警告（或 `spindle audit` 报告潜在的强引用环类型），帮助一般业务开发者提前发现忘了写 `gc(weak)` 的闭包/父子泄漏？

---

## 7. 独立评审意见（2026-10-30）

> 本节为评审记录，不是拍板结论。

### 7.1 结论

**配置方向可以保留，但核心静态判据不成立，现稿不能拍板。**

### 7.2 阻断问题：不可变边分类不符合 Jenny 语义

提案以 `val` 字段不可变、`var` 字段可变为基础构造类型图，但现行 [next/00](../next/00_syntax_and_control_flow.md) §附录 A 的 `FieldDecl` 没有 `val` / `var` 修饰，示例中的 `pub var children` 不是合法字段声明。

更重要的是，`gc` 对象是可变共享对象，字段可以经其他别名改写（[next/03](../next/03_gc_and_managed_heap.md) §2.2、§8.2）。构造事务只能证明构造完成前没有半初始化对象，不能证明构造后字段永不改变。因此，“只读类型边 ⇒ 目标对象必然更老”的推导不成立，“SCC 中含一条 `var` 边才拒绝”也不是健全判据。

按现行规则，类型级保守方案只能把可改写的 `gc` 字段都视为可变边；若要保留不可变 AST / DAG 快路径，必须另行定义真正的构造后不可变存储或值级冻结证明。

### 7.3 其他问题

1. §4 的“`rc == 0` 当场析构并归还内存”强于现行承诺。现行规范只保证立即析构，**不承诺物理内存归还时机**（next/03 §4.3）。
2. “0 Tracing GC”可以成立，但不等于“0 GC 运行时开销”：RC、弱表、KA / KB 守卫仍然存在。
3. 根包切换 `acyclic` 后，依赖包的编译缓存、泛型实例化产物和发布摘要都必须把 `gc_policy` 纳入依赖键，否则可能复用 `cyclic` 模式下生成的未检查产物。

### 7.4 决策建议

- **Q1**：三档配置方向可原则接受，但需补跨包与缓存规则。
- **Q2**：现判据不通过，需重新设计不可变边判定。
- **Q3**：暂不裁定，它依赖 Q2 是否成立。
- **Q4**：警告 / 审计模式可后置，不应与首个 L0 禁环切片捆绑。
