# P-39：自定义容器扩展性闭环——定容内联缓冲 `InlineBuf<T, N>`、消费迭代协议 `into_iterate` 与逻辑持有标记 `Phantom<T>` 提案

- **编号**：P-39
- **状态**：待评审（`v1`，2026-12-06 初稿）
- **级别**：A 级语言与内建底座扩展（补齐用户与标准库在纯安全层及未来 `Unsafe` 层编写一等容器的三块正交原语，不改参数三态、不引入 `&'a T` 生命周期参数）
- **优先级**：**P1**（`v0.3` 标准库高性能容器与 `v0.4` `C02` 底层扩展前置拼图）
- **建议实施阶段**：分三步正交推进——第 1 步 `InlineBuf<T, N>` 入 `v0.3`（`std` 进阶容器阶段）；第 2 步 `into_iterate(own self)` 随 [`P-23`](./builtin_iteration_declaration_proposal.md) 第 3～5 步（用户 `iter fn` 开放）同批落地；第 3 步 `Phantom<T>` 随阶段 4 [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md)（`raw T` 与 `C02` 转正）同批落地
- **关联规范与提案**：
  - 正式参考：[`R01` §4/§6](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §2/§9](../reference/02_type_system.md)、[`R03` §1.2/§4](../reference/03_traits_and_generics.md)、[`R04` §5.4](../reference/04_errors_and_effects.md)、[`R05` §7](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R06` §3/§4/§6](../reference/06_memory_model_and_axioms.md)、[`R08` §3/§4](../reference/08_ownership_and_borrowing.md)、[`R09` §3/§4](../reference/09_views_and_origin.md)、[`R13` §3/§7/§9](../reference/13_gc_and_managed_heap.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 候选卷与活跃提案：[`C02`](../candidate/02_domain_boundary_and_ffi.md)、[`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md)、[`P-23`](./builtin_iteration_declaration_proposal.md)、[`P-36`](./stdlib_architecture_and_rust_parity_proposal.md)、[`P-38`](./explicit_mut_slice_proposal.md)
  - 内建真值源蓝图：[`slots.jni`](../../../../library/builtin/slots.jni)、[`vec.jni`](../../../../library/builtin/vec.jni)、[`marker.jni`](../../../../library/builtin/marker.jni)
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 问题背景：内建容器与用户自定义容器的能力边界审视

Jenny 在 `v0.2` 通过第 0 层内建槽位缓冲 **`SlotBuf<T>`**（[`R05` §7.2](../reference/05_modules_blueprints_and_stdlib_surface.md)）+ **`std.mem.{swap, replace, take}`**（[`R05` §8.1](../reference/05_modules_blueprints_and_stdlib_surface.md)）+ 两层视图流摘要 **`FlowImpl` / `FlowContract`**（[`R09` §4](../reference/09_views_and_origin.md)），使标准库与用户代码无需裸指针即可安全实现 `HashMap`、`HashSet`、`VecDeque`、`BinaryHeap`、`LruCache`、B-Tree 与图结构（[`P-36`](./stdlib_architecture_and_rust_parity_proposal.md)）。

但对照内建 [`Vec<T>`](../../../../library/builtin/vec.jni) 享有的编译器白盒能力，审视未来 `v0.3`～`v1.0` 的容器生态扩展性，当前语言仍存在**四项能力落差**：

1. **借用遍历落差（已由 [`P-23`](./builtin_iteration_declaration_proposal.md) 承接）**：用户 `iter fn` 与 `yield` 当前受 `E0109` 门禁保护，待 `P-23` 第 3～5 步放开后，自定义容器即可支持 `for x in c`；
2. **消费式遍历落差（`P-23` 未覆盖）**：现行 [`R08` §4.5](../reference/08_ownership_and_borrowing.md) 与 [`P-23` §2.1](./builtin_iteration_declaration_proposal.md) 将消费式遍历 `for own x in own c` **硬编码限定于 `Vec<T>` 与 `[N]T`**（不经协议方法）。即使未来 `P-23` 放开用户 `iter fn iterate(self)`，用户编写的 `VecDeque<T>`、`SmallVec<T, N>`、`HashMap<K, V>` 依然无法支持 `for own x in own c`；
3. **栈内联未初始化容量与连续视图天花板（安全层缺失原语）**：
   - 定长数组 `[N]T` 强制全量初始化，且 `[N]T { fill: v }` 要求 `T: TrivialCopy`（`E0352`），无法承载未填满的 `UniqueMove` / `NeedsDrop` 元素；
   - 若改用 `[N](T?)` 模拟定容缓冲，每个槽位均需付出可空标签与对齐填充开销（64 位下 `[8](i64?)` 实测膨胀至 `128B`，为 `[8]i64` `64B` 的 **2 倍**），且因内存布局含 tag 而**无法零拷贝投影为连续切片 `[]T` / `mut []T`**；
   - `SlotBuf<T>` 固定在原生堆分配，且因允许任意稀疏空洞而不提供 `as_slice() -> []T`；
   - 结果：纯安全层无法实现零堆分配的 `ArrayVec<T, N>`、栈内联快路径容器 `SmallVec<T, N>` 或紧凑 B-Tree 节点（`struct BNode<K, V, const B: isize>`）；
4. **底层 `Unsafe` 容器的谓词擦除漏洞（`C02` / `P-02` 衔接缺口）**：
   - 在阶段 4 开放 `raw T` / `raw(mut) T` 与 `mask [Unsafe]` 后，底层库作者若编写自定义分配器容器 `struct RawBuf<T: NonView> { ptr: raw(mut) T, len: isize, cap: isize }`，`raw(mut) T` 在类型层为 `TrivialCopy` 且不传导 `T` 的任何属性；
   - 编译器对 `RawBuf<T>` 做字段结构归纳时，会漏算 `DropEff(T)`（绕过 [`R04` §5.4](../reference/04_errors_and_effects.md) 析构效果门禁 `E0204`）、漏判 `DomainBound(T)` / `TreeOnly(T)`（绕过 `E0704` / `E0335`），更会在 `T = gc Node` 时既不报 `E0213` 又不登记复合根，击穿 [`R03` §4.2](../reference/03_traits_and_generics.md) 的 **`K4-I1` 谓词封闭不变式**。

*(注：另一项差异——内建 `v[i]` 支持对 `UniqueMove` 元素做原地位置借用，而用户 `@operator("[]")` 禁返 `UniqueMove`——属于无 `&'a T` 语言架构的自觉边界，见 §2 取舍分析，本提案明确维持现状、不开口子。)*

### 1.2 基线编译器与 `jrt` 实测结果（`develop` `18bec4a0`）

在当前主线编译器上对上述边界逐项实测如下：

| 探针场景 | 代码要点 | 现行 `jenny check` / `jenny run` 实测结果 | 揭示的事实 |
| :--- | :--- | :--- | :--- |
| **探针 1：用户容器返回 `[]T` / `mut []T`** | `MyBuf<T> { inner: Vec<T> }` 定义 `as_slice(self) -> []T` 与 `as_mut_slice(mut self) -> mut []T` | ✅ `check` **0 诊断**，`run` 测试断言 **pass**；活跃视图期调 `b.push(2)` 准确静态报 **`E0202_VIEW_INVALIDATION`**；独占视图期读 `b.as_slice()` 准确报 **`E0106`** | 视图返回与借链锁定对用户自定义容器**已完全平权**，无需额外 `@builtin` 特权 |
| **探针 2：用户 `@operator("[]")` 返 `UniqueMove`** | `@operator("[]") pub fn idx(self, i: isize) -> heap Boxed` | `check` 报 **`E0112_UNKNOWN_ATTRIBUTE`**（返回类型不满足 `TrivialCopy ∨ SharedValue ∨ IsView`） | 符合 `R03 §1.2` 设计预期；`UniqueMove` 单元素访问由 `P-36` `with` / `modify` 承接 |
| **探针 3：`[N]T` 填充 `UniqueMove` 元素** | `[4]heap Node { fill: new heap Node { x: 1 } }` | `check` 报 **`E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY`** | 定长数组无法作为 `UniqueMove` 元素的未初始化定容后备存储 |
| **探针 4：`[N](T?)` 模拟内联缓冲的空间开销** | `sizeof<[8](i64?)>()` vs `sizeof<[8]i64>()` | ✅ `run` 实测 `sizeof<[8](i64?)>() == 128`，`sizeof<[8]i64>() == 64`（**膨胀 100%**），且无法取 `[]i64` 切片 | 证实安全层缺少零 tag 膨胀、可取连续切片的定容内联缓冲原语 |
| **探针 5：用户容器实现借用与消费遍历** | `pub iter fn iterate(self) -> T` 与 `for own x in own bag`（`bag: Bag<heap i64>`） | `iter fn` / `yield` 报 **`E0109`**；`for own x in own bag` 报 **`E0345_TYPE_MISMATCH`**（提示“消费式遍历的迭代源须为 `Vec<T>` 或 `[N]T`”） | 证实 `for own` 在类型检查层被硬编码锁死在两种内建序列上 |

---

## 2. A / B / C 三角取舍（遵循 [`design_principles.md`](../../../rules/design_principles.md) 与 [`lessons.md`](../../../rules/lessons.md) 第 1 条）

1. **保 A（极低心智负担，坚守“零生命周期参数 `'a`、零 `&T` 引用类型”红线）**：
   - **明确不开放用户级 `@operator("[]")` 返回 `UniqueMove` 左值位置**：一旦允许普通用户函数返回容器内部槽位的左值引用，为阻止“持引用期间调用 `rehash` / `push` 导致悬垂”，语言必然滑向生命周期参数 `'a` 或复杂的签名借用约束。用户容器统一沿用 `@operator("[]")`（服务标量 / `SharedValue` / 子视图）+ `with` / `modify` 作用域闭包（服务任意 `UniqueMove` 原地读写，[`P-36` `R-Map-5`](./stdlib_architecture_and_rust_parity_proposal.md)）。
   - **安全层优先用正交内建原语消除 `Unsafe` 需求**：引入 `InlineBuf<T, const N: isize>`，让 99% 的高性能栈内联容器（`SmallVec`、`ArrayVec`、B-Tree 节点、SSO 缓冲）在纯安全 `.jn` 中即可写出，不必逼开发者下沉到 `raw T`。
2. **保 B（L0 静态内存安全公理与 `K4-I1` 谓词封闭不变式 100% 闭合）**：
   - `InlineBuf<T, N>` 在编译期与运行期严格维护**前缀初始化不变量 `0 <= len <= N`**：切片投影、下标访问、析构与 GC 复合根扫描均严格限制在已初始化前缀 `[0, len)` 内，从构造上杜绝读取未初始化内存（`READ_UNINIT`）与 GC 误扫垃圾字节；
   - `into_iterate(own self)` 在循环中途 `break` / `return` / `?` / `raise` 退出时，由被内联展开的生成器局部作用域按 LIFO 确定性析构全部尚未产出的残余元素，守恒 $\Omega_1$；
   - `Phantom<T>` 将逻辑持有的元素类型 `T` 纳入编译器结构归纳，使未来基于 `raw(mut) T` 构建的 `Unsafe` 容器自动受 `DropEff(T)`、`DomainBound(T)`、`TreeOnly(T)` 与 `E0213`（含 `gc` 类型禁自定义 `drop`）约束，零特判堵死谓词擦除漏洞。
3. **C（运行期零额外分配与缓存局部性）作为实现期优化目标**：
   - `InlineBuf<T, N>` 在 C99 后端降级为宿主栈或外层结构体内的内联字节块 `{ ptrdiff_t len; union { uint8_t uninit; T slot; } data[N]; }`（零堆分配、单缓存行紧致布局为**目标值（待实测）**）；
   - `into_iterate(own self)` 经编译期原位展开消除独立迭代器堆分配（零闭包/状态机装箱开销为**目标值（待实测）**）；
   - `Phantom<T>` 物理大小为 `0B`（C99 后端不发射物理字段或零开销擦除，零空间开销为**目标值（待实测）**）。

---

## 3. 核心语义设计与 L0 安全公理推演

### 3.1 组件一：定容内联连续缓冲原语 `InlineBuf<T: NonView, const N: isize>`

在 [`library/builtin/slots.jni`](../../../../library/builtin/slots.jni) 中与堆上稀疏槽位缓冲 `SlotBuf<T>` 并列，新增栈/结构体内联的前缀连续缓冲原语 **`InlineBuf<T: NonView, const N: isize>`**。

#### 3.1.1 类型良构、物理布局与所有权分类

1. **泛型形参良构约束**：
   - `T` 须满足内建自动标记 **`NonView`**（缺约束或传入视图实参报 `E0515_TRAIT_BOUND_UNSATISFIED`，与 `Vec<T>` / `SlotBuf<T>` 完全一致）；
   - `const N: isize` 须为编译期可求值整数常量（非编译期常量报 `E0344_NON_CONST_EXPR`），且满足 **`N >= 0`**（`N < 0` 或 `N * sizeof<T>()` 超单对象布局上限时在类型良构期静态报 `E0344_NON_CONST_EXPR`；允许 `N == 0` 退化为空缓冲）。
2. **物理布局与前缀不变量**：
   - 逻辑布局等价于内联记录 `{ len: isize, data: [N]MaybeUninit<T> }`：
     $$\text{align}(\texttt{InlineBuf<T, N>}) = \max(\text{align}(\texttt{isize}),\; \text{align}(T))$$
     $$\text{size}(\texttt{InlineBuf<T, N>}) = \text{alignUp}(\text{alignUp}(\text{size}(\texttt{isize}),\; \text{align}(T)) + N \times \text{size}(T),\; \text{align}(\texttt{InlineBuf<T, N>}))$$
   - **L0 核心不变量（`I-InlinePrefix`）**：在任意安全可观测程序点，恒有 $0 \le \text{len} \le N$，且槽位区间 $[0, \text{len})$ 处于已初始化 `Alive` 状态，$[\text{len}, N)$ 处于未初始化状态（不可读、不可析构、不被 GC 扫描）。
3. **所有权分类：恒定为 `UniqueMove ∧ NeedsDrop`（关键设计推演）**：
   - 即使 `T` 满足 `TrivialCopy`（如 `InlineBuf<i64, 8>`），`InlineBuf<T, N>` 自身仍与 `Vec<T>` / `SlotBuf<T>` 一致，**固定归类为 `UniqueMove`**（当 `T: Clone` 时条件实现 `Clone`，不实现隐式按位拷贝 `TrivialCopy`，亦不满足 `ArenaStorable`，放入 Arena 报 `E0327`，Arena 内动态序列仍用 `arena []T`）；
   - **L0 推演依据**：
     1. **保证 `as_slice(self) -> []T` 对任意 `T` 均合法**：按 [`R09` §3.3](../reference/09_views_and_origin.md) 第 3～4 条与 [`R08` §2.6](../reference/08_ownership_and_borrowing.md)，若 `InlineBuf<i64, 8>` 为 `TrivialCopy`，则默认只读接收者 `self` 按值复制进被调方栈帧，`Place(self)` 不属于 `Legal(ret)`，会导致包装方法返回 `self.buf.as_slice()` 在 `T = i64` 时报 `E0207` 而在 `T = String` 时放行（破坏泛型单份编译单调性）！将其定为 `UniqueMove` 后，只读 `self` 恒传调用方位置地址，`Place(self) -> ret` 对一切 `T: NonView` 100% 统一成立；
     2. **防止大体积内联缓冲被无意按值隐式整块复制**：显式转移写 `own buf`，显式深拷贝写 `buf.clone()`。
4. **白盒谓词归纳与 GC 复合根协议**：
   - 将 `InlineBuf` 加入内建白盒序列集合（与 `Vec`、`SlotBuf` 并列于 [`R06` §6.1](../reference/06_memory_model_and_axioms.md) 第 7 行）：
     - `Send(InlineBuf<T, N>) ⇔ Send(T)`，`Sync(InlineBuf<T, N>) ⇔ Sync(T)`；
     - `DomainBound(InlineBuf<T, N>) ⇔ DomainBound(T)`，`TreeOnly(InlineBuf<T, N>) ⇔ TreeOnly(T)`；
     - `DropEff(InlineBuf<T, N>) = DropEff(T)`；
     - `MayContainStrongGc(InlineBuf<T, N>) ⇔ MayContainStrongGc(T)`：当为真时，栈/帧/`@tls`/句柄表中的 `InlineBuf<T, N>` 按 [`R13` §3.2](../reference/13_gc_and_managed_heap.md) 登记为复合根，其 `trace_fn` 与 `detach_fn` **仅遍历 `[0, self.len)` 活槽**；`pop` / `remove` / `truncate` / `clear` 缩减 `len` 时，在缩小 `len` 前完成元素移出或析构，保证复合根在任一分配安全点绝不读取槽位垃圾。

#### 3.1.2 蓝图契约签名预览（`library/builtin/slots.jni`）

```jenny fragment
@builtin(builtin_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "inline_buf")
pub struct InlineBuf<T: NonView, const N: isize> {
  len: isize,
  // 内部内联 [N]T 未初始化槽位区，不对用户直接暴露裸数组字段
}

impl<T: NonView, const N: isize> InlineBuf<T, N> {
  pub fn new() -> InlineBuf<T, N>
    ensures result.len() == 0 && result.cap() == N

  pub fn len(self) -> isize
    ensures result >= 0 && result <= N

  pub fn cap(self) -> isize
    ensures result == N

  pub fn is_empty(self) -> bool
    ensures result == (self.len() == 0)

  pub fn is_full(self) -> bool
    ensures result == (self.len() == N)

  // 满槽无损交回：未满时置于末尾并返 null；已满（len == N）时不触发故障、原样返回 item
  pub fn push(mut self, own item: T) -> T?

  pub fn pop(mut self) -> T?

  @builtin(method_meta, drops = "T")
  pub fn clear(mut self) -> void
    ensures self.len() == 0

  @builtin(method_meta, drops = "T")
  pub fn truncate(mut self, len: isize) -> void

  // 0 <= index <= len() 且未满时插入并返 null；已满时原样交回 item（越界触发 INDEX_OUT_OF_BOUNDS）
  pub fn insert(mut self, index: isize, own item: T) -> T?

  pub fn remove(mut self, index: isize) -> T

  pub fn swap(mut self, i: isize, j: isize) -> void

  pub fn get(self, index: isize) -> T ! BoundsError
  pub fn get_opt(self, index: isize) -> T?

  @builtin(method_meta, ret_view = "selfPlace")
  pub fn as_slice(self) -> []T

  @builtin(method_meta, ret_view = "selfPlace")
  pub fn as_mut_slice(mut self) -> mut []T

  @builtin(builtin_op, op = "slice_range", ret_view = "selfPlace", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn (self, r: Range<isize>) -> []T

  @builtin(builtin_op, op = "slice_range_inclusive", ret_view = "selfPlace", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn (self, r: RangeInclusive<isize>) -> []T

  @builtin(builtin_op, op = "index_place", elem_mode = "trifurcate", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn (self, idx: isize) -> T

  @builtin(builtin_op, op = "index_mut_place", fault = "INDEX_OUT_OF_BOUNDS", drops = "T")
  pub fn (mut self, idx: isize, own val: T) -> void

  pub iter fn iterate(self) -> T
  pub iter fn enumerate(self) -> (isize, T)
}

impl<T: NonView, const N: isize> Default for InlineBuf<T, N> {
  pub fn default() -> InlineBuf<T, N>
}

impl<T: NonView + Clone, const N: isize> Clone for InlineBuf<T, N> {
  pub fn clone(self) -> InlineBuf<T, N>
}
```

#### 3.1.3 用户层零 `Unsafe` 实现 `SmallVec<T, N>` 的范式验证

有了 `InlineBuf<T, N>`，标准库或用户代码无需任何 `@builtin` 或 `raw T` 即可写出完整支持连续切片视图的 `SmallVec<T, N>`：

```jenny fragment
enum SmallRepr<T: NonView, const N: isize> {
    Inline(InlineBuf<T, N>),
    Heap(Vec<T>),
}

pub struct SmallVec<T: NonView, const N: isize> {
    repr: SmallRepr<T, N>,
}

impl<T: NonView, const N: isize> SmallVec<T, N> {
    pub fn as_slice(self) -> []T {
        return match self.repr {
            SmallRepr.Inline(b) -> b.as_slice()   // Origin = Place(self) ✅
            SmallRepr.Heap(v) -> v.as_slice()     // Origin = Place(self) ✅
        }
    }

    pub fn as_mut_slice(mut self) -> mut []T {
        return match self.repr {
            SmallRepr.Inline(b) -> b.as_mut_slice()
            SmallRepr.Heap(v) -> v.as_mut_slice()
        }
    }
}
```

两条分支均经借用模式绑定溯源至外层宿主 `Place(self)`（[`R09` §3.2](../reference/09_views_and_origin.md)），`FlowImpl` 自动推导为 `Place(self) -> ret`，在调用点 100% 复用既有宿主冻结与独占借链规则。

---

### 3.2 组件二：统一消费式迭代协议 `into_iterate(own self)`（协同 [`P-23`](./builtin_iteration_declaration_proposal.md)）

#### 3.2.1 协议规则

在 [`P-23`](./builtin_iteration_declaration_proposal.md) 确立默认借用迭代方法名为 `iterate(self)` 的基础上，补齐消费式移交路径（`for own pat in own c`）的协议化定义：

1. **协议方法签名**：
   - 约定 **`into_iterate`** 为全语言消费式迭代协议方法名，固定形态为 **`pub iter fn into_iterate(own self) -> Elem`**（`self` 必须带 `own` 模式；若将 `into_iterate` 声明为只读/`mut self` 或非 `iter fn` 则不构成消费迭代协议）；
   - 当源码书写 `for own x in own c`（或元组解构 `for own (k, v) in own c`）时，经 [`R08` §2.5](../reference/08_ownership_and_borrowing.md) 至多一层 `heap` 透明拆盒后，充要条件为目标具体类型 `C` 拥有匹配的 `iter fn into_iterate(own self) -> Elem` 方法；不满足时仍报 `E0345_TYPE_MISMATCH`（更新提示文案为“类型 `C` 未提供消费式迭代方法 `iter fn into_iterate(own self)`”）。
2. **`yield` 的所有权分流（精细化 `P-23` 禁令）**：
   - **借用生成器 `iter fn name(self, ...)`**：维持 `P-23` 规则，体内 `yield expr` 产出只读借用绑定，严禁写 `yield own expr`（报 `E0211`）；
   - **消费生成器 `iter fn name(own self, ...)`**：仅允许直接用于 `for own ... in own <iter-call>`（或由 `for own ... in own c` 脱糖调用）；体内每次产出一个拥有元素写 **`yield own expr`**（当 `Elem` 为 `TrivialCopy` 时按 `W0203` 规则免写或允许省略 `own`），将元素所有权直接移交给循环体的每次迭代绑定 `x`。
3. **内建与用户容器的统一承接**：
   - **内建容器**：在 `vec.jni` / `scalars.jni` / `slots.jni` 中为 `Vec<T>`、`[N]T`、`InlineBuf<T, N>` 显式登记 `pub iter fn into_iterate(own self) -> T`（编译器按既有高效循环槽位移出降级，行为与现行 `for own x in own v` 100% 兼容）；
   - **标准库与用户容器**：在 `.jn` 中以 `SlotBuf.take`、`Vec.pop` 或 `InlineBuf.pop` 提取元素并 `yield own item`：
     ```jenny fragment
     impl<K: NonView, V: NonView> HashMap<K, V> {
         pub iter fn into_iterate(own self) -> (K, V) {
             var idx: isize = 0
             val cap: isize = self.slots.cap()
             while idx < cap {
                 if self.slots.take(idx) is some(own entry) {
                     yield own (own entry.key, own entry.val)
                 }
                 idx += 1
             }
         }
     }
     ```
4. **中途退出的 L0 析构完备性（守恒 $\Omega_1$ 与 `DropEff`）**：
   - 因为 `into_iterate(own self)` 在编译期原位内联展开为当前函数内的词法块，`own c` 移入内联局部绑定 `__iter_self`；
   - 已走过 `self.slots.take(idx)` 的槽位已在位图中标空，未走到的剩余活槽仍留在 `__iter_self.slots` 中；
   - 若循环体在中途执行 `break`、`return`、`?` 或 `raise` 提前退出，控制流离开内联块时自动触发 `__iter_self` 的正常合成析构，`SlotBuf` / `Vec` / `InlineBuf` 精确析构剩余未消费槽位（已 `take` 的槽位不重复析构），且 `DropEff(C)` 自动按 [`R04` §5.4](../reference/04_errors_and_effects.md) 第 1 行计入调用方推导集！

---

### 3.3 组件三：底层 `Unsafe` 容器逻辑持有标记 `Phantom<T>`（协同 [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md) / [`C02`](../candidate/02_domain_boundary_and_ffi.md)）

面向阶段 4 开放 `raw T` / `raw(mut) T` 后的系统级自定义容器（如自定义分配器缓冲、64B SIMD 对齐缓冲、零拷贝 `BytesMut`），在 [`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) 中引入零字节幽灵持有标记类型 **`Phantom<T>`**。

#### 3.3.1 类型定义、布局与构造

1. **声明与构造**：
   - 蓝图签名：`pub struct Phantom<T> {}`（无字段，构造字面量写 `Phantom<T> {}` 或有期望类型时写 `Phantom {}`）；
   - 物理布局：`sizeof<Phantom<T>>() == 0`，`alignof<Phantom<T>>() == 1`（`T` 本身无需静态定长，仅对 `void` / `never` 按 `R02` 常规类型实参规则拦截）；
   - **C ABI 隔离**：`FfiSafe(Phantom<T>) = false`——禁止将 `Phantom<T>` 放入 `@repr(C)` `struct` / `union` 字段或 `import c` / `@export_c` 函数签名（违者报 `E0601_NOT_FFI_SAFE`，避免 C99 空结构体 UB）。

#### 3.3.2 全谓词透明归纳规则与 `K4-I1` 守恒推演

`Phantom<T>` 在运行期无任何动作（自身的 `drop_fn` 为空操作，避免对未分配或由用户自定义 `drop` 管理的裸指针重复析构），但在**编译期静态类型谓词与效果推导层**完全等同于持有一个 `T` 类型字段：

| 静态谓词 / 摘要 | `Phantom<T>` 的判定结果 | 封闭的安全漏洞 |
| :--- | :--- | :--- |
| 所有权四分（`TrivialCopy` / `SharedValue` / `UniqueMove`） | 与 `T` 完全相同 | 防止 `RawBuf<UniqueMove>` 在未写 `drop` 钩子时被误判为 `TrivialCopy` 按位浅拷贝 |
| `IsView(Phantom<T>)` / `IsExclusiveView` | `IsView(T)` / `IsExclusiveView(T)` | 若底层包装器逻辑上借用视图 `T`，自动禁止逃逸入堆或非树宿主（`E0203`） |
| `DropEff(Phantom<T>)` | **`DropEff(T)`** | 当 `RawBuf<T>` 离开作用域、`drop` 或覆写时，即使 `RawBuf.drop` 内部经 `Unsafe` 指针销毁元素，编译器仍精确将 `DropEff(T)` 并入外围函数推导集并执行跨包 `E0204` 双门禁核验 |
| `Send(Phantom<T>)` / `Sync(Phantom<T>)` | `Send(T)` / `Sync(T)` | 配合 `P-02` 的条件线程安全豁免（如 `impl<T: Send>`），禁止 `RawBuf<RcLike>` 跨线程发送 |
| `DomainBound(Phantom<T>)` | `DomainBound(T)` | 禁止 `RawBuf<handle Node>` 混入 `ThreadLocal`（`E0713`）或跨 `WorkStealing` 投递（`E0704`） |
| `TreeOnly(Phantom<T>)` | `TreeOnly(T)` | 禁止 `RawBuf<borrow Node>` 进入 `gc` 对象、句柄池或擦除载体（`E0335`） |
| `MayContainStrongGc(Phantom<T>)` | **`MayContainStrongGc(T)`** | **关键闭环**：见下方推演 |
| `ArenaStorable(Phantom<T>)` | `ArenaStorable(T)` | 阻止逻辑持有非平凡资源的句柄结构伪装成 `ArenaStorable` 混入 Arena |

> **关于 `MayContainStrongGc` 与未追踪裸内存的自动封锁推演（零新诊断码守住 GC 健全性）**：
> 在 Jenny 中（[`R13` §9](../reference/13_gc_and_managed_heap.md)、[`R06` §2.2](../reference/06_memory_model_and_axioms.md)），凡满足 `MayContainStrongGc(S)` 的类型**严禁定义用户 `pub fn drop(own self)` 钩子（报 `E0213_DROP_HOOK_ON_GC_TYPE`，泛型实例化点按 `R03 §4.1` 二阶段检查）**。
> 任何基于 `raw(mut) T` 自行管理堆外内存的用户容器 `RawBuf<T>` 都必须定义 `pub fn drop(own self)` 来释放底层内存。一旦 `RawBuf<T>` 声明了字段 `_marker: Phantom<T>`：
> - 当实例化为 `RawBuf<i64>`、`RawBuf<String>`、`RawBuf<heap Node>` 时，`MayContainStrongGc` 为假，正常编译并通过 `DropEff(T)` 精确追踪析构效果；
> - 当有人试图实例化 `RawBuf<gc Node>`（或含强 `gc` 字段的复合类型）时，因 `MayContainStrongGc(Phantom<gc Node>) = true` 传染给 `RawBuf<gc Node>`，编译器在实例化点**自动触发既有 `E0213`** 予以静态拒绝！
> 这从结构上保证了：**没有任何自定义裸指针容器能把 `gc` 指针偷偷藏进 GC 看不见的未登记裸内存里造成悬垂回收（UAF）**，无需为 `Phantom<T>` 额外发明任何 GC 特判规则！

---

## 4. 正反例与现状 / 落地后行为对照表

| # | 场景 | 代码片段要点 | 现状实测（`check` / `jrt`） | 落地后期望（`check` / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| **P1** | 定容内联缓冲承载 `UniqueMove` 元素并借出连续切片 | `var b: InlineBuf<heap Node, 4> = InlineBuf.new(); val _ = b.push(new heap Node{x:1}); val s: []heap Node = b.as_slice()` | `E0347`（无 `InlineBuf`；用 `[4]heap Node { fill: ... }` 报 `E0352`） | `check` **0 诊断**；`jrt` 零堆分配内联存储，`s.len() == 1`，作用域出口精确析构 `1` 个 `Node`（不触碰未初始化槽 `1..4`） |
| **P2** | `InlineBuf` 满槽无损交回 | 容量 `2` 的 `InlineBuf<heap Node, 2>` 连续 3 次 `b.push(own n)` | — | 前两次返 `null`；第 3 次不触发故障，返回非空 `n` 并由调用方正常持有或析构（零泄漏） |
| **P3** | `SmallVec<i64, 4>` 跨 `Inline` / `Heap` 双分支返回 `[]i64` | §3.1.3 示例：`match self.repr` 两臂分别调 `b.as_slice()` 与 `v.as_slice()` | — | `check` **0 诊断**（`InlineBuf` 为 `UniqueMove` 确保 `Place(self) -> ret` 成立）；活跃切片期修改 `SmallVec` 报 **`E0202`** |
| **N1** | `InlineBuf` 传入视图元素或负容量 | `InlineBuf<str, 4>`；`InlineBuf<i64, -1>` | — | 前者报 **`E0515`**（缺 `NonView`）；后者报 **`E0344`**（非法负容量常量） |
| **N2** | `InlineBuf` 越界访问未初始化尾部 | `var b: InlineBuf<i64, 4> = InlineBuf.new(); b.push(10); val x = b[1]` | — | `check` 0 诊断；运行期触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**（按活长度 `len() == 1` 而非 `cap() == 4` 检查！） |
| **P4** | `InlineBuf<gc User, 4>` 参与 GC 复合根追踪 | 推入 2 个 `gc User` 后执行 `pop()` 弹出 1 个，触发 GC 周期 | — | `jrt` `--gc-audit=stress` 零违例：仅槽位 `0` 被复合根追踪保活，槽位 `1` 已弹出释放，槽位 `2..3` 未初始化不误扫 |
| **P5** | 自定义容器实现 `into_iterate(own self)` 支持 `for own` | `Bag<heap i64>` 实现 `pub iter fn into_iterate(own self) -> heap i64`，调用 `for own x in own bag { if ... { break } }` | `iter fn` 报 `E0109`；`for own` 报 **`E0345`** | `check` **0 诊断**；`jrt` 执行 `break` 提前退出时，已产出元素在循环体内消费，未产出的残余槽位随 `__iter_self` 出口自动析构，零 `[LEAK]` / 零 `[DOUBLE_DROP]` |
| **N3** | 借用生成器 `iter fn (self)` 内误写 `yield own` | `pub iter fn iterate(self) -> heap Node { yield own self.buf[0] }` | `E0109` | 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**（`yield own` 仅限 `own self` 消费生成器） |
| **P6** | `Phantom<T>` 传导析构效果 `DropEff(T)` | 纯模块 `pure_mod` 持有 `RawBox<FileCloser>`（字段含 `Phantom<FileCloser>`，`FileCloser.drop` 具 `FileSystem` 效果） | — | `check` 准确报 **`E0204_EFFECT_GRANT_VIOLATION`**（`DropEff` 经 `Phantom<T>` 传导） |
| **N4** | 含自定义 `drop` 的裸指针容器装入 `gc Node` | `struct RawVec<T: NonView> { ptr: raw(mut) T, _m: Phantom<T> }` 定义 `drop(own self)`，实例化 `RawVec<gc Node>` | — | 实例化点准确报 **`E0213_DROP_HOOK_ON_GC_TYPE`**，静态阻断未登记裸内存藏匿 `gc` 引用 |

---

## 5. 落地触点清单

| 类别 | 具体文件 / 模块 | 变更内容 | 所属实施步 |
| :--- | :--- | :--- | :---: |
| **内建真值源** | `library/builtin/slots.jni` | 新增 `InlineBuf<T: NonView, const N: isize>` 及其方法、`Default`、`Clone`、`iterate`/`enumerate`/`into_iterate` 声明 | Step 1 (含 Step 2 `into_iterate`) |
| **内建真值源** | `library/builtin/vec.jni`、`scalars.jni` | 为 `Vec<T>` 与 `[N]T`（`Array<T, const N: isize>`）显式补齐 `pub iter fn into_iterate(own self) -> T` 声明 | Step 2 |
| **内建真值源** | `library/builtin/marker.jni` | 新增 `pub struct Phantom<T> {}`（`0B` 布局、`Conditional` 全谓词穿透） | Step 3 |
| **正式参考卷** | `R02`（`02_type_system.md`）、`R03`（`03_traits_and_generics.md`）、`R05`（`05_modules_blueprints_and_stdlib_surface.md`）、`R06`（`06_memory_model_and_axioms.md`）、`R13`（`13_gc_and_managed_heap.md`）、`R17`（自动生成） | 增补 `InlineBuf<T, N>` 语义、布局公式、白盒谓词行与 GC 活前缀复合根规则；增补 `Phantom<T>` 谓词归纳表 | Step 1 / Step 3 |
| **正式参考卷** | `R01`（`01_declarations_expressions_and_control_flow.md`）、`R08`（`08_ownership_and_borrowing.md`） | 将 `R08 §4.5` 消费式遍历适用条件更新为 `into_iterate(own self)` 协议，明确 `own self` 生成器内的 `yield own` 规则 | Step 2 |
| **候选卷 / FFI** | `C02`（`02_domain_boundary_and_ffi.md`）/ `P-02` | 登记 `FfiSafe(Phantom<T>) = false` 及底层 `raw` 容器须配 `Phantom<T>` 的安全规范 | Step 3 |
| **编译器前端与语义** | `sema/builtin_sync.ts`、`sema/type_id.ts`（`evalLayout`）、`verify/predicates.ts`、`verify/decl_check/`、`verify/ownership_checker.ts`、`verify/effect_inferencer.ts` | 支持 `layout = "inline_buf"` / `"zero_sized"`、`InlineBuf` `N >= 0` 校验、`WHITE_BOX` 纳入 `InlineBuf`、`Phantom<T>` 结构归纳、`for own` 协议查表与 `own self` 生成器展开 | Step 1～3 |
| **运行时与后端** | `compiler/backend/js/gen.ts`、`compiler/runtime/jrt.ts`、`backend/lower/gc_roots.ts`（及后续 C99 后端） | `jrt` 实现 `InlineBuf` 定容槽位与越界/泄漏/GC 活前缀审计；`Phantom<T>` 零开销表示 | Step 1～3 |
| **形式化预言机** | `formal/`（Lean 类型谓词模型与 `f1_predicates.json`） | 同步 `InlineBuf` 与 `Phantom` 的谓词规则并运行 `node tools/formal_check.ts sync`（或按 SOP 登记 `formal_lags`） | Step 1 / Step 3 |

---

## 6. 实施拆分建议

本提案的三个组件高度正交，无需绑成巨型大单，建议分三个独立小切片随对应里程碑推进：

1. **切片 `P39-1`（`InlineBuf<T, const N: isize>` 安全内联缓冲）**：
   - **前置依赖**：无（现行 `P-17` `const N: isize`、`P-37` `slots.jni` 下标机制与 `P-38` `mut []T` 均已就绪）；
   - **建议窗口**：`v0.3` `std.collections` 二期高性能容器（`SmallVec` / `BTreeMap`）建设前独立落地。
2. **切片 `P39-2`（`into_iterate(own self)` 消费式遍历协议）**：
   - **前置依赖**：依赖 [`P-23`](./builtin_iteration_declaration_proposal.md) 第 3～5 步（`yield` 与用户 `iter fn` 原位展开机制）；
   - **建议窗口**：与 `P-23` 开放用户 `iter fn` 同批或紧随其后落地，一次性打通自定义容器的借用遍历与消费遍历。
3. **切片 `P39-3`（`Phantom<T>` 逻辑持有标记）**：
   - **前置依赖**：无语法阻塞，主要服务 `raw T` 生态；
   - **建议窗口**：随阶段 4 [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md)（`raw T` / `C02` 闭环）同批落地。

---

## 7. 回测反查（对照 [`regression_catalog.md`](../tests/regression_catalog.md)）

- **触及公理**：
  - `A1` / `A2`（所有权唯一与移动死槽）：`InlineBuf` `push` 满槽交回、`pop`/`remove` 移出、`into_iterate` 提前 `break`/`?` 残余槽位单次析构；
  - `A3` / `A4` / `A5` / `A6`（借用状态、来源、宿主冻结与寿命）：`InlineBuf.as_slice` / `as_mut_slice` 经 `Place(self)` 溯源及跨 `SmallVec` `match` 壳传播（回测 `35` 号 `A3-P5`/`A3-N10`～`N12`、`A5-N1`、`A6-N1`～`N4`）；
  - `A8`（空间与初始化安全）：`InlineBuf` 未初始化尾部 `[len, N)` 不可经下标或切片触达；
  - `A12` / `A14` / `A16`（受限宿主、跨域 `Send`/`Sync` 与 GC 强引用守恒）：`InlineBuf<gc T, N>` 复合根活前缀扫描、`Phantom<T>` 传导 `MayContainStrongGc`/`TreeOnly`/`DomainBound`/`DropEff` 触发 `E0213`/`E0335`/`E0704`/`E0204`。
- **必跑回归套件**：`E1`–`E4`（四大真值源）、`E9`（`evalLayout` 与内建语义）、`E14`（K0 公理语料）、`E16`（规范语料）、`E42`（`formal` 谓词向量对账）、`E45`/`E46`（`jrt` 计数与差分模糊 GC 审计）。

---

## 8. 待裁定项（`P39-Q1`～`Q7`）

| 编号 | 议题 | 选项与分析 | 推荐方案 |
| :---: | :--- | :--- | :--- |
| **`P39-Q1`** | 定容内联连续缓冲的类型命名 | **A. `InlineBuf<T, const N: isize>`**（与 `SlotBuf<T>` 对称体现“底层内建槽位底座”，把面向终端用户的 `ArrayVec` / `SmallVec` 名字留给 `std.collections` 封装）<br>**B. `ArrayVec<T, const N: isize>`**（直接在 `builtin` 用最终集合名） | **推荐 A（`InlineBuf`）**：保持第 0 层 `builtin` 只放最小机制底座、第 1 层 `std.collections` 放完整丰富 API 的分层纪律（与 `SlotBuf` → `HashMap`/`LruCache` 一致） |
| **`P39-Q2`** | `InlineBuf.push` / `insert` 满容时的返回约定 | **A. 无损交回 `T?`**：未满写入并返 `null`，已满不抛故障、将 `own item` 作为 `T?` 原样交回调用方（调用方写 `if buf.push(own x) is some(own overflow) { ... }` 可零拷贝转入堆 `Vec`，完美支撑 `SmallVec` 溢出升级！）<br>**B. 返回专用枚举 `InlinePut<T> { Placed, Full(T) }`**<br>**C. 满容直接触发可恢复故障 `BAD_LENGTH`**（另配 `try_push`） | **推荐 A（返回 `T?`）**（或 **B**）：绝不能选 C，否则当 `T` 为 `UniqueMove` 时无法在满容瞬间零拷贝拿回元素升级到堆 `Vec`；`push` 不需要像 `SlotBuf.put` 那样返回槽下标，返回 `T?`（`null` 表示成功接纳，非空表示满槽退回）最简洁零新类型 |
| **`P39-Q3`** | `InlineBuf<T, N>` 在 `T: TrivialCopy` 时的所有权分类 | **A. 恒为 `UniqueMove`**（与 `Vec<T>` / `SlotBuf<T>` 一致；`T: Clone` 时实现 `Clone`）<br>**B. 当 `T: TrivialCopy` 时自动成为 `TrivialCopy`** | **推荐 A（恒为 `UniqueMove`）**：如 §3.1.1 推演，若选 B，`InlineBuf<i64, 8>` 的只读方法 `self` 将变为被调方帧副本，导致外层包装器 `as_slice(self) -> []T` 在 `T = i64` 时触发 `E0207` 悬垂报错，破坏泛型一致性 |
| **`P39-Q4`** | 是否同步维持“用户 `@operator("[]")` 不开放返回 `UniqueMove` 位置” | **A. 维持现行边界**：`index_place` 仅限第 0 层线性序列内建（`Vec`/`[N]T`/`[]T`/`mut []T`/`SlotBuf`/`InlineBuf`），用户自定义容器对 `UniqueMove` 元素统一采用 `with` / `modify` 闭包借用（`P-36` `R-Map-5`）<br>**B. 另行探索受限位置返回语法** | **推荐 A**：守住无 `'a` 生命周期参数与低心智负担底线 |
| **`P39-Q5`** | 消费式迭代协议方法命名与绑定范围 | **A. `pub iter fn into_iterate(own self) -> Elem`**，统一承接 `for own x in own c` 与元组解构 `for own (k, v) in own c`<br>**B. 复用同名重载 `pub iter fn iterate(own self)`** | **推荐 A（`into_iterate`）**：Jenny 不支持按接收者模式 `self` vs `own self` 重载同名方法（`E0317`），独立命名 `into_iterate` 与 Rust `IntoIterator` 直觉对齐且与 `iterate(self)` 零冲突 |
| **`P39-Q6`** | `Phantom<T>` 的类型形参约束范围 | **A. 无约束 `Phantom<T>`**（允许 `T` 为任意类型含视图与引用构造器，所有谓词 1:1 原样传导，仅禁 `void`/`never`）<br>**B. 限定 `Phantom<T: NonView>`** | **推荐 A（无约束 `Phantom<T>`）**：允许未来在安全封装层表达“逻辑上借用视图或持有特定构造器”的不变式，且 `IsView(T)` 自动传导，不会造成视图逃逸 |
| **`P39-Q7`** | `Phantom<T>` 的归属层级 | **A. 归属第 0 层 `builtin`（`marker.jni`）**，免导入全局可用（或由 `std.mem` 重导出别名）<br>**B. 仅放 `std.mem`（仍标白盒属性）** | **推荐 A**：`Phantom<T>` 的全谓词透明归纳与 `0B` 布局属于类型系统原语，放在 `marker.jni` 与 `NonView` / `Boxable` 同层最正交，不引入额外 `WHITE_BOX` 特判表 |

---

## 附录 A：独立评审（claude-acceptance，2026-12-06）

> 评审对象：`v1`（提交 `c907221c`）。按[规范变更 SOP](../../../rules/spec_change_sop.md) 第 2 步第 1 条，对现状断言做了实测。**结论：方向成立，但核心示例和 `Phantom<T>` 的安全论证须修订，修订到 `v1.1` 后复审。** 共 Blocker 0 项、Major 3 项、Minor 4 项。

### A.1 已核实无误的部分

- §1.2 探针在当前 `develop`（`1d76f7cf`）上重跑，结果一致：探针 2 `@operator("[]")` 返回 `heap Boxed` 报 `E0112`；探针 3 `[4]heap Node { fill: … }` 报 `E0352`；探针 4 `run` 实测 `sizeof<[8](i64?)>() == 128`、`sizeof<[8]i64>() == 64`；探针 5 `for own x in own bag` 报 `E0345`，提示文案与提案相同。
- §3.1.1 “`InlineBuf` 恒为 `UniqueMove`”的推演成立：实测 `struct W { a: [8]i64 }` 的 `fn s(self) -> []i64 { return self.a[0..8] }` 报 `E0207`（`place:self` 不在 `Legal(ret)` 中），与 `R09 §3.3` 第 3 条、`R08 §2.6` 一致。
- 用户结构体的常量泛型 `struct A<const N: isize> { a: [N]i64 }` 现行可用；`R06 §6.1` 第 7 行（白盒容器）、`R08 §4.5`（消费式遍历）、`R05 §7.2`/`§8.1` 引用准确；`E0213` 登记含“泛型实例化后满足”。

### A.2 Major

**M-1　§3.1.3 的 `SmallVec` 示例在现行语言里编不过，P3 的“0 诊断”期望不成立**
`match self.repr { SmallRepr.Inline(b) -> b.as_mut_slice() … }` 中，`b` 是借用绑定，按 `R08 §4.2` 第 2 条，借用绑定禁 `mut`。实测同构写法（`enum Repr { A(Vec<i64>), B(Vec<i64>) }`，`as_mut_slice(mut self)` 里 `match self.r { Repr.A(v) -> v.as_mut_slice() … }`）报两条 `E0106`（“mut self 方法需要 var 或 mut 绑定”）；`Repr.A(mut v)` 解析报 `E0105`；改用 `if self.r is Repr.A(v)` 同样报 `E0106`。也就是说，用 `enum` 双分支做 `SmallVec` 时，`as_mut_slice`、`push`、溢出升级都没法写。只读的 `as_slice` 不受影响。
**建议**：示例改成能通过的结构体布局，例如 `struct SmallVec<T, const N> { inline: InlineBuf<T, N>, heap: Vec<T>, spilled: bool }`，经 `mut self` 的字段访问可写，写完实测一遍再填 P3。如果确实需要“经 `enum` 载荷可变借用”，那是另一项语言变更，应单独立案，不要在本提案里默认它已存在。

**M-2　`Phantom<T>` 的 GC 健全性论证说过头，N4 的期望码也不对（§3.3.2、§4 N4）**
1. 封锁靠约定：作者不写 `_marker: Phantom<T>` 时，`RawBuf<S>`（`S` 含 `gc` 字段）照样可以定义 `drop` 并把托管引用藏进裸内存。正文却说“从结构上保证没有任何自定义裸指针容器能……”“零特判堵死”。
2. N4 写的是 `struct RawVec<T: NonView> { ptr: raw(mut) T, … }`，期望 `RawVec<gc Node>` 报 `E0213`。但按 `P-02 v3` §3.2，`raw` 内层要 `Boxable`，定义处就报 `E0515`；改成 `T: Boxable` 后，`gc Node` 不满足 `Boxable`（实测 `G<gc Node>` 报 `E0515`），实例化点先报 `E0515`，走不到 `E0213`。`E0213` 只会在 `T` 是“含 `gc` 字段的值类型”时触发。这一条和 `P-02` 附录 B 的 B-1 同根：两份提案对 `raw` 内层的假设不一致。
**建议**：(a) 去掉“结构上保证”一类的说法，改成“写了 `Phantom<T>` 就自动受约束”，并补一条强制手段供裁定，例如“泛型 `struct` 有 `raw(mut) T` 字段（`T` 是类型形参）却没有 `Phantom<T>` 时报诊断”，或在 `std.ffi.ptr_write_own<T>` 上要求 `¬MayContainStrongGc(T)`，除非宿主登记为复合根；(b) N4 改成 `T` 为含 `gc` 字段的 `struct`，并等 `P-02` 定下 `raw` 内层规则后再定期望码；(c) 与 `P-02` §8.5 的预言机配套，增加 `jrt` 对“裸内存中有未追踪托管引用”的检出。

**M-3　`push`/`insert` 返回 `T?` 时，丢弃返回值会悄悄析构元素（§3.1.2、`P39-Q2`）**
实测把返回 `i64?` 的调用当语句写（`fn f() { g() }`）是 0 诊断。`Vec.push` 返回 `void`，用户自然会照写 `b.push(own x)`；满容时，退回的 `T?` 作为语句临时值在出口被析构，“无损交回”就变成了无声丢数据。另外，`T` 本身可空时（如 `InlineBuf<i64?, 4>`），返回 `(i64?)?` 能否区分“接纳成功”与“满容退回了一个 `null`”，要看嵌套可空的表示，现行 R02 没有写。
**建议**：在 `Q2` 中加一项可选方案并给出推荐：例如推荐 B（`InlinePut<T>` 专用枚举）加“丢弃返回值告警”，或把会退回元素的方法命名为 `try_push`，`push` 满容时报故障。同时写明 `T` 可空时的语义。

### A.3 Minor

1. `P39-Q6` 推荐 A（无约束、`IsView(T)` 传导）的理由是“表达逻辑借用视图”，但 0 字节的 `Phantom<str> {}` 没有任何途径挂上来源，传导出来的只是一个来源为空的“视图”。建议 `v1` 先采用 B（`T: NonView`），等有具体用例再放开。
2. §3.3.2 的 `DropEff` 行与 `P-02` §4.3 `ffi.drop_in_place`（`drops = "T"`）是两条通路，写明以哪条为准，以及两条同时存在时会不会重复计入。
3. §3.2.1 第 2 条“当 `Elem` 为 `TrivialCopy` 时按 `W0203` 规则免写或允许省略 `own`”表述不清：`W0203` 是“多写 `own`”的告警。建议直接写：`TrivialCopy` 元素写 `yield own` 报 `W0203`；`SharedValue`/`UniqueMove` 元素必须写 `own`，缺写时报哪个码也一并写明。
4. `insert` 同时满容且越界时，先报故障还是先退回元素，没有规定。

### A.4 复审要求

`v1.1` 请附对账表，逐项说明 M-1～M-3 的处理。M-2 要等 `P-02` 附录 B 的 B-1（`raw` 内层规则）定下来，两份提案按同一规则同步修订。
