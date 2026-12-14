# P-39：自定义容器扩展性闭环——定容内联缓冲 `InlineBuf<T, N>`、消费迭代协议 `into_iterate` 与逻辑持有标记 `Phantom<T>` 提案

- **编号**：P-39
- **状态（2026-12-14 实施完成）**：`P39-2`（§3.2 `into_iterate(own self)` 消费迭代协议、`Vec`/`[N]T`/`InlineBuf` 内建登记与用户类型消费遍历、C99 `__fr` 游标感知残余清理槽与 GC 活前缀复合根）随实施单 `T-20261214-p23b-p39-2-iter-fn-into-iterate` 🔎 **自检通过，待独立验收**（`P39-1` 与 `P39-3` 均已验收合入，至此 `P-39` 三切片全部完成编码）。 → **本单部分已验收（报告 2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md）**
- **状态（2026-12-12 实施完成）**：`P39-1`（§2 `InlineBuf<T: NonView, const N: isize>` 全栈落地含 GC 活前缀复合根、C99 32/64 位、E42 同步与 Skill 刷新）已随实施单 `T-20261211-p39-1-inline-buf-d394-d395` 自检通过，待独立验收；`P39-3`（`Phantom<T>`）已验收合入；`P39-2`（`into_iterate`）留待 Wave 2B → **本单部分已验收（报告 2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md）**
- **状态（2026-12-11 实施完成）**：`P39-3`（§4 `Phantom<T>`）已随 `FFI-1` 实施单 `T-20261211-ffi-1-raw-phantom-unsafe-api` 自检通过，待独立验收；`P39-1`（`InlineBuf<T, N>`）与 `P39-2`（`into_iterate`）留待后续切片 → **本单部分已验收（报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）**
- **状态**：✅ **已整案拍板（`v1.2`，2026-12-06；待分 `P39-1`～`P39-3` 三步正交落地）**——① `v1.1` 落实首轮[独立评审](#附录-a独立评审claude-acceptance2026-12-06)及用户 `R-1`/`R-5`/`R-6` 裁定，见[附录 B](#附录-bv11-独立评审修订对账与用户裁定记录2026-12-06)；② `v1.2` 落实[定点复核](#附录-cv11-定点复核claude-acceptance2026-12-06)同步修订（`E0613` 覆盖全部 6 个裸内存值/视图原语、`SmallVec.push` 换为真实后置契约 `ensures self.len() >= 1`），并对 `P39-Q1`～`Q7` 全项拍板定案，完整对账与拍板记录见[附录 D](#附录-dv12-定点复核修订对账与整案拍板结论2026-12-06)
- **级别**：A 级语言与内建底座扩展（补齐用户与标准库在纯安全层及未来 `Unsafe` 层编写一等容器的三块正交原语，不改参数三态、不引入 `&'a T` 生命周期参数）
- **优先级**：**P1**（`v0.3` 标准库高性能容器与 `v0.4` `C02` 底层扩展前置拼图）
- **建议实施阶段**：**`v0.3` 入口 `M0.3.1`**（接 `M0.2.3` 首版 C99 后端准出后、`std` Wave 1B 前分三步正交推进，详见 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)：前置 `D386` 在 `C99-0` 前清零；`P39-1` `InlineBuf<T, N>` 全栈落地；`P39-2` `into_iterate(own self)` 随 [`P-23`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 3～5 步落地；`P39-3` `Phantom<T>` 并入 [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md) 首片 `FFI-1`）
- **关联规范与提案**：
  - 正式参考：[`R01` §4/§6](../reference/01_declarations_expressions_and_control_flow.md)、[`R02` §2/§9](../reference/02_type_system.md)、[`R03` §1.2/§4](../reference/03_traits_and_generics.md)、[`R04` §5.4](../reference/04_errors_and_effects.md)、[`R05` §7](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R06` §3/§4/§6](../reference/06_memory_model_and_axioms.md)、[`R08` §3/§4](../reference/08_ownership_and_borrowing.md)、[`R09` §3/§4](../reference/09_views_and_origin.md)、[`R13` §3/§7/§9](../reference/13_gc_and_managed_heap.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 候选卷与活跃提案：[`C02`](../candidate/02_domain_boundary_and_ffi.md)、[`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md)、[`P-23`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md)、[`P-36`](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)、[`P-38`](../../archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)
  - 内建真值源蓝图：[`slots.jni`](../../../../library/builtin/slots.jni)、[`vec.jni`](../../../../library/builtin/vec.jni)、[`marker.jni`](../../../../library/builtin/marker.jni)
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 问题背景：内建容器与用户自定义容器的能力边界审视

Jenny 在 `v0.2` 通过第 0 层内建槽位缓冲 **`SlotBuf<T>`**（[`R05` §7.2](../reference/05_modules_blueprints_and_stdlib_surface.md)）+ **`std.mem.{swap, replace, take}`**（[`R05` §8.1](../reference/05_modules_blueprints_and_stdlib_surface.md)）+ 两层视图流摘要 **`FlowImpl` / `FlowContract`**（[`R09` §4](../reference/09_views_and_origin.md)），使标准库与用户代码无需裸指针即可安全实现 `HashMap`、`HashSet`、`VecDeque`、`BinaryHeap`、`LruCache`、B-Tree 与图结构（[`P-36`](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)）。

但对照内建 [`Vec<T>`](../../../../library/builtin/vec.jni) 享有的编译器白盒能力，审视未来 `v0.3`～`v1.0` 的容器生态扩展性，当前语言仍存在**四项能力落差**：

1. **借用遍历落差（已由 [`P-23`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 承接）**：用户 `iter fn` 与 `yield` 当前受 `E0109` 门禁保护，待 `P-23` 第 3～5 步放开后，自定义容器即可支持 `for x in c`；
2. **消费式遍历落差（`P-23` 未覆盖）**：现行 [`R08` §4.5](../reference/08_ownership_and_borrowing.md) 与 [`P-23` §2.1](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 将消费式遍历 `for own x in own c` **硬编码限定于 `Vec<T>` 与 `[N]T`**（不经协议方法）。即使未来 `P-23` 放开用户 `iter fn iterate(self)`，用户编写的 `VecDeque<T>`、`SmallVec<T, N>`、`HashMap<K, V>` 依然无法支持 `for own x in own c`；
3. **栈内联未初始化容量与连续视图天花板（安全层缺失原语）**：
   - 定长数组 `[N]T` 强制全量初始化，且 `[N]T { fill: v }` 要求 `T: TrivialCopy`（`E0352`），无法承载未填满的 `UniqueMove` / `NeedsDrop` 元素；
   - 若改用 `[N](T?)` 模拟定容缓冲，每个槽位均需付出可空标签与对齐填充开销（64 位下 `[8](i64?)` 实测膨胀至 `128B`，为 `[8]i64` `64B` 的 **2 倍**），且因内存布局含 tag 而**无法零拷贝投影为连续切片 `[]T` / `mut []T`**；
   - `SlotBuf<T>` 固定在原生堆分配，且因允许任意稀疏空洞而不提供 `as_slice() -> []T`；
   - 结果：纯安全层无法实现零堆分配的 `ArrayVec<T, N>`、栈内联快路径容器 `SmallVec<T, N>` 或紧凑 B-Tree 节点（`struct BNode<K, V, const B: isize>`）；
4. **底层 `Unsafe` 容器的谓词擦除与未追踪裸内存风险（`C02` / `P-02` 衔接缺口）**：
   - 在阶段 4 开放 `raw T` / `raw(mut) T`（按 [`P-02 v3.1`](./c_ffi_and_domain_boundary_completion_proposal.md) `R-1 = A` 裁定内层约束为 `NonView`）与 `mask [Unsafe]` 后，底层库作者若编写自定义分配器容器 `struct RawBuf<T: NonView> { ptr: raw(mut) T, len: isize, cap: isize }`，`raw(mut) T` 在类型层为 `TrivialCopy` 且不传导 `T` 的任何属性；
   - 若缺少显式逻辑持有标记与底层写入门禁，编译器对 `RawBuf<T>` 做字段结构归纳时会漏算所有权分类、`DropEff(T)`（绕过 [`R04` §5.4](../reference/04_errors_and_effects.md) 析构效果门禁 `E0204`）及 `DomainBound(T)` / `TreeOnly(T)`（绕过 `E0704` / `E0335`），且裸槽写入原语若不拦截强 `gc` 引用则会破坏 [`R03` §4.2](../reference/03_traits_and_generics.md) 的 **`K4-I1` 谓词封闭不变式**。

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
| **探针 6（`v1.1` 新增）：`SmallVec` 结构体双分支与 `const N` 方法查找** | ① `enum` 双分支内 `as_mut_slice`；② 结构体 `{ inline_buf, heap_buf, spilled }` 模拟（无 `const N` vs 带 `const N: isize`） | ① `enum` 模式绑定为只读报 **`E0106`**；② 无 `const N` 结构体版（含 `SlotPut.Full` 溢出搬迁 `heap i64`）`check` **0 诊断**、`run` **pass**、切片活跃期修改准确报 **`E0202`**；③ 带 `const N: isize` 的用户 `struct` 实例方法因 `borrow_cfg/types.ts` `selectMethodSig` 漏绑 `const N` 致 `sig = null` 漏检（已登记 🔴 [`D386`](../../../ledger/compiler.md#d386)，另 `ensures` + `mut []T` 提前弹标签已登记 🟡 [`D387`](../../../ledger/compiler.md#d387)） | 确立结构体布局为现行合法的 `SmallVec` 范式，并提前排除了 `P39-1` 落地的基线隐患 `D386` |

---

## 2. A / B / C 三角取舍（遵循 [`design_principles.md`](../../../rules/design_principles.md) 与 [`lessons.md`](../../../rules/lessons.md) 第 1 条）

1. **保 A（极低心智负担，坚守“零生命周期参数 `'a`、零 `&T` 引用类型”红线）**：
   - **明确不开放用户级 `@operator("[]")` 返回 `UniqueMove` 左值位置**：一旦允许普通用户函数返回容器内部槽位的左值引用，为阻止“持引用期间调用 `rehash` / `push` 导致悬垂”，语言必然滑向生命周期参数 `'a` 或复杂的签名借用约束。用户容器统一沿用 `@operator("[]")`（服务标量 / `SharedValue` / 子视图）+ `with` / `modify` 作用域闭包（服务任意 `UniqueMove` 原地读写，[`P-36` `R-Map-5`](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)）。
   - **安全层优先用正交内建原语消除 `Unsafe` 需求**：引入 `InlineBuf<T, const N: isize>`，让 99% 的高性能栈内联容器（`SmallVec`、`ArrayVec`、B-Tree 节点、SSO 缓冲）在纯安全 `.jn` 中即可写出，不必逼开发者下沉到 `raw T`。
2. **保 B（L0 静态内存安全公理与 `K4-I1` 谓词封闭不变式 100% 闭合）**：
   - `InlineBuf<T, N>` 在编译期与运行期严格维护**前缀初始化不变量 `0 <= len <= N`**：切片投影、下标访问、析构与 GC 复合根扫描均严格限制在已初始化前缀 `[0, len)` 内，从构造上杜绝读取未初始化内存（`READ_UNINIT`）与 GC 误扫垃圾字节；
   - `into_iterate(own self)` 在循环中途 `break` / `return` / `?` / `raise` 退出时，由被内联展开的生成器局部作用域按 LIFO 确定性析构全部尚未产出的残余元素，守恒 $\Omega_1$；
   - `Phantom<T: NonView>` 将逻辑持有的元素类型 `T` 纳入编译器结构归纳，使声明了 `Phantom<T>` 的 `Unsafe` 容器自动继承 `T` 的所有权分类、`DropEff(T)`、`Send`/`Sync`、`DomainBound(T)`、`TreeOnly(T)` 与 `MayContainStrongGc(T)`（定义 `drop` 时在容器实例化点即触发 `E0213`），并与 [`P-02 v3.2`](./c_ffi_and_domain_boundary_completion_proposal.md) §4.3 全部 6 个裸槽/裸切片桥接原语（`ptr_write_own`、`ptr_read_own`、`slice_from`、`mut_slice_from`、`borrow_slice`、`borrow_mut_slice`）的 `¬MayContainStrongGc(T)` 硬门禁（`E0613`）及 `jrt` `[FFI_UNTRACED_GC_REF]` 组成双层防线，即使作者漏写 `Phantom<T>` 也在一切裸读写与视图投影入口静态拦死强 `gc` 引用进入未追踪裸内存。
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

#### 3.1.2 蓝图契约签名预览（`library/builtin/slots.jni`，落实 `R-6 = A` 双入口与越界优先次序）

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

  // 常规压入（对齐 Vec.push 直觉，作语句调用绝不静默丢弃元素）：未满追加至末尾；已满（len == N）触发可恢复故障 BAD_LENGTH
  pub fn push(mut self, own item: T) -> void

  // 非故障无损探测压入（复用现行 slots.jni 的 SlotPut<T>，零新类型且对 T = i64? 等可空元素完全无歧义）：
  // 未满追加并返回 SlotPut.Placed(old_len)；已满不触发故障，返回 SlotPut.Full(item)
  pub fn try_push(mut self, own item: T) -> SlotPut<T>

  pub fn pop(mut self) -> T?

  @builtin(method_meta, drops = "T")
  pub fn clear(mut self) -> void
    ensures self.len() == 0

  @builtin(method_meta, drops = "T")
  pub fn truncate(mut self, len: isize) -> void

  // 检查次序（先下标后容量）：① 先校验 0 <= index <= self.len()，越界立即触发 INDEX_OUT_OF_BOUNDS（即使同时 is_full() 亦先报越界）；
  // ② 下标合法但已满时：insert 触发 BAD_LENGTH，try_insert 无损返回 SlotPut.Full(item)；未满时右移插入并返回 void / SlotPut.Placed(index)
  pub fn insert(mut self, index: isize, own item: T) -> void
  pub fn try_insert(mut self, index: isize, own item: T) -> SlotPut<T>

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
  pub iter fn into_iterate(own self) -> T
}

impl<T: NonView, const N: isize> Default for InlineBuf<T, N> {
  pub fn default() -> InlineBuf<T, N>
}

impl<T: NonView + Clone, const N: isize> Clone for InlineBuf<T, N> {
  pub fn clone(self) -> InlineBuf<T, N>
}
```

#### 3.1.3 用户层零 `Unsafe` 实现 `SmallVec<T, N>` 的范式验证（结构体布局，已实测核验）

由于现行 [`R08` §4.2](../reference/08_ownership_and_borrowing.md) 第 2 条规定 `match` / `is` 的模式借用绑定恒为只读（在枚举载荷绑定上调用 `.as_mut_slice()` 会报 `E0106`；枚举载荷可变借用属独立远期语言议题，不在本提案预设），纯安全层的 `SmallVec<T, N>` 采用**结构体双槽 + `spilled` 判别位**布局（未溢出时 `heap_buf: Vec.new()` 零堆分配，溢出瞬间经 `try_push` 的 `SlotPut.Full(own overflow)` 零拷贝搬迁至 `heap_buf`）：

```jenny fragment
pub struct SmallVec<T: NonView, const N: isize> {
    inline_buf: InlineBuf<T, N>,
    heap_buf: Vec<T>,
    spilled: bool = false,
}

impl<T: NonView, const N: isize> SmallVec<T, N> {
    pub fn new() -> SmallVec<T, N> {
        val ib: InlineBuf<T, N> = InlineBuf.new()
        val hb: Vec<T> = Vec.new()
        return SmallVec { inline_buf: own ib, heap_buf: own hb, spilled: false }
    }

    pub fn len(self) -> isize {
        if self.spilled {
            return self.heap_buf.len()
        }
        return self.inline_buf.len()
    }

    pub fn push(mut self, own item: T) -> void
        ensures self.len() >= 1
    {
        if self.spilled {
            self.heap_buf.push(own item)
        } else {
            val put: SlotPut<T> = self.inline_buf.try_push(own item)
            if put is SlotPut.Full(own overflow) {
                // 示意写法：逐项移出内联槽转入堆 Vec（生产 std 实现可配批量排水辅助方法做 O(N) 搬移）
                while !self.inline_buf.is_empty() {
                    val elem: T = self.inline_buf.remove(0)
                    self.heap_buf.push(own elem)
                }
                self.heap_buf.push(own overflow)
                self.spilled = true
            }
        }
    }

    pub fn as_slice(self) -> []T {
        if self.spilled {
            return self.heap_buf.as_slice()       // Origin = Place(self) ✅
        }
        return self.inline_buf.as_slice()         // Origin = Place(self) ✅
    }

    pub fn as_mut_slice(mut self) -> mut []T {
        if self.spilled {
            return self.heap_buf.as_mut_slice()   // Origin = Place(self), Loan(self) -> ret ✅
        }
        return self.inline_buf.as_mut_slice()     // Origin = Place(self), Loan(self) -> ret ✅
    }
}
```

**实测验证说明**：以同构 `MockInlineBuf` 在当前 `develop` 上对上述代码承载 `UniqueMove` 元素 `heap i64` 执行完整实测——定容具体类型版 `jenny check` **0 诊断**、`jenny run` 溢出升级 + `as_mut_slice` 原地改写 + `as_slice` 校验 **pass**（零泄漏、零二次释放），且活跃切片期修改 `SmallVec` 准确静态报 `E0202`。同时实测发现现行 `borrow_cfg/types.ts` 的 `selectMethodSig` 对含 `const N: isize` 的用户 `struct` 漏绑常量形参（已登记台账 [`D386`](../../../ledger/compiler.md#d386)，在 `C99-0` / `P39-1` 前先行修复）。

---

### 3.2 组件二：统一消费式迭代协议 `into_iterate(own self)`（协同 [`P-23`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md)）

#### 3.2.1 协议规则

在 [`P-23`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 确立默认借用迭代方法名为 `iterate(self)` 的基础上，补齐消费式移交路径（`for own pat in own c`）的协议化定义：

1. **协议方法签名**：
   - 约定 **`into_iterate`** 为全语言消费式迭代协议方法名，固定形态为 **`pub iter fn into_iterate(own self) -> Elem`**（`self` 必须带 `own` 模式；若将 `into_iterate` 声明为只读/`mut self` 或非 `iter fn` 则不构成消费迭代协议）；
   - 当源码书写 `for own x in own c`（或元组解构 `for own (k, v) in own c`）时，经 [`R08` §2.5](../reference/08_ownership_and_borrowing.md) 至多一层 `heap` 透明拆盒后，充要条件为目标具体类型 `C` 拥有匹配的 `iter fn into_iterate(own self) -> Elem` 方法；不满足时仍报 `E0345_TYPE_MISMATCH`（更新提示文案为“类型 `C` 未提供消费式迭代方法 `iter fn into_iterate(own self)`”）。
2. **`yield` 的所有权分流（精细化 `P-23` 禁令）**：
   - **借用生成器 `iter fn name(self, ...)`**：维持 `P-23` 规则，体内 `yield expr` 产出只读借用绑定，严禁写 `yield own expr`（报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）；
   - **消费生成器 `iter fn name(own self, ...) -> Elem`**：仅允许直接用于 `for own ... in own <iter-call>`（或由 `for own ... in own c` 脱糖调用）；当 `Elem` 为 `UniqueMove`、`SharedValue` 或未定泛型形参 `T` 时，体内产出语句**必须**显式写 **`yield own expr`**（漏写 `own` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）；当具体 `Elem` 满足 `TrivialCopy` 时，直接写 `yield expr` 按值复制产出，若在具名位置上多写 `yield own x` 则按现行 `W0203_REDUNDANT_OWN` 规则报结构化警告（空操作，不影响退出码）。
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
                     yield (own entry.key, own entry.val)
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

### 3.3 组件三：底层 `Unsafe` 容器逻辑持有标记 `Phantom<T: NonView>`（协同 [`P-02 v3.1`](./c_ffi_and_domain_boundary_completion_proposal.md) / [`C02`](../candidate/02_domain_boundary_and_ffi.md)）

面向阶段 4 开放 `raw T` / `raw(mut) T` 后的系统级自定义容器（如自定义分配器缓冲、64B SIMD 对齐缓冲、零拷贝 `BytesMut`），在 [`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) 中引入零字节幽灵持有标记类型 **`Phantom<T: NonView>`**。

#### 3.3.1 类型定义、布局与构造

1. **声明与构造**：
   - 蓝图签名：`pub struct Phantom<T: NonView> {}`（限定 `T: NonView`，传入视图类型报 `E0515`，因 0B 空结构无法在运行期或静态流分析中承载任何视图 `Origin` 来源；构造字面量写 `Phantom<T> {}` 或有期望类型时写 `Phantom {}`）；
   - 物理布局：`sizeof<Phantom<T>>() == 0`，`alignof<Phantom<T>>() == 1`（`T` 须满足 `NonView`，对 `void` / `never` / `dyn Trait` 按 `R02` 常规泛型实参规则拦截）；
   - **C ABI 隔离**：`FfiSafe(Phantom<T>) = false`——禁止将 `Phantom<T>` 放入 `@repr(C)` `struct` / `union` 字段或 `import c` / `@export_c` 函数签名（违者报 `E0601_NOT_FFI_SAFE`，避免 C99 空结构体 UB）。

#### 3.3.2 全谓词透明归纳、`DropEff` 集合幂等与双层 GC 健全性防线

`Phantom<T: NonView>` 在运行期无任何动作（自身的 `drop_fn` 为空操作，避免对未分配或由用户自定义 `drop` 管理的裸指针重复析构），但在**编译期静态类型谓词与效果推导层**对声明了该字段的结构体完全等同于持有一个 `T` 类型字段：

| 静态谓词 / 摘要 | `Phantom<T: NonView>` 的判定结果 | 作用与安全收益 |
| :--- | :--- | :--- |
| 所有权四分（`TrivialCopy` / `SharedValue` / `UniqueMove`） | 与 `T` 完全相同 | 防止 `RawBuf<UniqueMove>` 在未写 `drop` 钩子时被误判为 `TrivialCopy` 按位浅拷贝 |
| `IsView` / `IsExclusiveView` | 恒为 `false`（定义处 `T: NonView` 静态拦截 `E0515`） | 杜绝无来源 `Origin = ∅` 的虚假 0B 视图载体 |
| `DropEff(Phantom<T>)` | **`DropEff(T)`**（按集合并集幂等计入） | 见下方与 `ffi.drop_in_place<T>` 的互补分工说明 |
| `Send(Phantom<T>)` / `Sync(Phantom<T>)` | `Send(T)` / `Sync(T)` | 配合 `P-02` 的 `@safe_send` / `@safe_sync`（仅豁免直接 `raw` 字段，递归保留非 `raw` 字段检查），禁止 `RawBuf<RcLike>` 跨线程发送 |
| `DomainBound(Phantom<T>)` | `DomainBound(T)` | 禁止 `RawBuf<handle Node>` 混入 `ThreadLocal`（`E0713`）或跨 `WorkStealing` 投递（`E0704`） |
| `TreeOnly(Phantom<T>)` | `TreeOnly(T)` | 禁止 `RawBuf<borrow Node>` 进入 `gc` 对象、句柄池或擦除载体（`E0335`） |
| `MayContainStrongGc(Phantom<T>)` | **`MayContainStrongGc(T)`** | 使声明了 `Phantom<T>` 与 `drop` 的容器在实例化点提前触发 `E0213` |
| `ArenaStorable(Phantom<T>)` | `ArenaStorable(T)` | 阻止逻辑持有非平凡资源的句柄结构伪装成 `ArenaStorable` 混入 Arena |

1. **`DropEff` 两条通路的互补职责与集合幂等性**：
   - 在 [`R04` §5.4](../reference/04_errors_and_effects.md) 中，`DropEff(S)` 是能力标签的**有限集合**（$\text{DropEff}(S) = \text{Effects}(S.\text{drop}) \cup \bigcup \text{DropEff}(\text{字段})$），集合并集满足严格幂等律（$A \cup A = A$），因此 `Phantom<T>` 与 [`P-02 v3.1`](./c_ffi_and_domain_boundary_completion_proposal.md) §4.3 的 `ffi.drop_in_place<T>`（`drops = "T"`）同时存在时**绝不会重复计入**；
   - 二者职责正交互补：**`Phantom<T>`** 保障容器在作用域出口/`drop`/覆写时的类型级 `DropEff(T)` 传导（即使 `RawBuf.drop` 直接调外部 C 销毁函数而未调 `ffi.drop_in_place` 也不会漏标）；**`ffi.drop_in_place<T>`** 则覆盖 `clear(mut self)`、`truncate(mut self)` 等不销毁容器本身但原位析构元素的普通方法！
2. **防止未追踪裸内存藏匿强 `gc` 引用的双层防线（`R-1 = A`、`R-5 = A` 协同 [`P-02 v3.2`](./c_ffi_and_domain_boundary_completion_proposal.md) 闭环）**：
   - 同步 [`P-02 v3.2`](./c_ffi_and_domain_boundary_completion_proposal.md) `R-1 = A` 裁定后，`raw(mut) T` 的内层约束为 `NonView`，因此 `struct RawVec<T: NonView> { ptr: raw(mut) T, _m: Phantom<T> }` 对 `gc Node` 及含 `gc` 字段的值类型 `struct GcWrap { g: gc Node }` 在定义处均良构；
   - **第一层（全通道裸槽/裸切片原语强制门禁，不依赖容器作者自觉写 `Phantom<T>`）**：按 `R-5 = A` 与 `P-02 v3.2` §4.3，`std.ffi` 的全部 **6 个裸内存值/视图桥接原语**（`ptr_write_own`、`ptr_read_own`、`slice_from`、`mut_slice_from`、`borrow_slice`、`borrow_mut_slice`）统一强制要求 **`¬MayContainStrongGc(T)`**（违者静态报 `E0613_GC_REF_IN_RAW_MEMORY`），并在 `jrt` `ForeignShadowArena` 配套 **`[FFI_UNTRACED_GC_REF]`** 动态检出预言机——即便作者漏写了 `_m: Phantom<T>`，无论是直接调 `ptr_write_own` 还是试图经 `mut_slice_from` / `borrow_mut_slice` 投影切片再下标赋值，均在原语调用/实例化处被静态拦死；
   - **第二层（声明了 `Phantom<T>` 时的容器类型级提前拦截）**：一旦容器声明了 `_m: Phantom<T>` 与 `pub fn drop(own self)`，当实例化为 `RawVec<gc Node>` 或 `RawVec<GcWrap>` 时，因 `MayContainStrongGc(Phantom<T>) = true` 传染给 `RawVec<T>`，在容器类型实例化点即提前触发既有 **`E0213_DROP_HOOK_ON_GC_TYPE`** 予以拒绝。

---

## 4. 正反例与现状 / 落地后行为对照表

| # | 场景 | 代码片段要点 | 现状实测（`check` / `jrt`） | 落地后期望（`check` / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| **P1** | 定容内联缓冲承载 `UniqueMove` 元素并借出连续切片 | `var b: InlineBuf<heap Node, 4> = InlineBuf.new(); b.push(new heap Node{x:1}); val s: []heap Node = b.as_slice()` | `E0347`（无 `InlineBuf`；用 `[4]heap Node { fill: ... }` 报 `E0352`） | `check` **0 诊断**；`jrt` 零堆分配内联存储，`s.len() == 1`，作用域出口精确析构 `1` 个 `Node`（不触碰未初始化槽 `1..4`） |
| **P2** | `InlineBuf` `try_push` 满槽无损退回（含 `T = i64?` 无歧义）与 `push` 满槽故障 | 容量 `2` 的 `InlineBuf<i64?, 2>` 连续 3 次 `b.try_push(null)`；第 4 次调 `b.push(1)` | — | 前两次返 `SlotPut.Placed(0)`/`Placed(1)`；第 3 次返 `SlotPut.Full(null)`（无歧义、零泄漏）；第 4 次 `push` 触发 `BAD_LENGTH`（绝不静默丢元素） |
| **P3** | 结构体布局 `SmallVec<heap i64, 2>` 溢出搬迁、返回 `[]T` 与 `mut []T` | §3.1.3 示例：`if self.spilled` 双分支返回 `as_slice()` / `as_mut_slice()`，满容经 `SlotPut.Full` 溢出至 `Vec` | 同构无 `const N` 版实测 `check` **0 诊断**、`run` **pass**（带 `const N` 检出 `D386`） | 修毕 `D386` 后 `SmallVec<T, N>` `check` **0 诊断**、`run` **pass**；活跃切片期修改 `SmallVec` 静态报 **`E0202`** |
| **N1** | `InlineBuf` 传入视图元素或负容量 | `InlineBuf<str, 4>`；`InlineBuf<i64, -1>` | — | 前者报 **`E0515`**（缺 `NonView`）；后者报 **`E0344`**（非法负容量常量） |
| **N2** | `InlineBuf` 越界访问未初始化尾部 | `var b: InlineBuf<i64, 4> = InlineBuf.new(); b.push(10); val x = b[1]` | — | `check` 0 诊断；运行期触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**（按活长度 `len() == 1` 而非 `cap() == 4` 检查！） |
| **P4** | `InlineBuf<gc User, 4>` 参与 GC 复合根追踪 | 推入 2 个 `gc User` 后执行 `pop()` 弹出 1 个，触发 GC 周期 | — | `jrt` `--gc-audit=stress` 零违例：仅槽位 `0` 被复合根追踪保活，槽位 `1` 已弹出释放，槽位 `2..3` 未初始化不误扫 |
| **P5** | 自定义容器实现 `into_iterate(own self)` 支持 `for own` | `Bag<heap i64>` 实现 `pub iter fn into_iterate(own self) -> heap i64`，调用 `for own x in own bag { if ... { break } }` | `iter fn` 报 `E0109`；`for own` 报 **`E0345`** | `check` **0 诊断**；`jrt` 执行 `break` 提前退出时，已产出元素在循环体内消费，未产出的残余槽位随 `__iter_self` 出口自动析构，零 `[LEAK]` / 零 `[DOUBLE_DROP]` |
| **N3** | 借用生成器 `iter fn (self)` 内误写 `yield own` | `pub iter fn iterate(self) -> heap Node { yield own self.buf[0] }` | `E0109` | 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**（`yield own` 仅限 `own self` 消费生成器） |
| **P6** | `Phantom<T>` 传导析构效果 `DropEff(T)` | 纯模块 `pure_mod` 持有 `RawBox<FileCloser>`（字段含 `Phantom<FileCloser>`，`FileCloser.drop` 具 `FileSystem` 效果） | — | `check` 准确报 **`E0204_EFFECT_GRANT_VIOLATION`**（`DropEff` 经 `Phantom<T>` 传导） |
| **N4** | 裸指针容器装入强 `gc` 类型（含 `GcWrap` 值结构与漏写 `Phantom<T>` 场景） | ① `RawVec<T: NonView> { ptr: raw(mut) T, _m: Phantom<T> }` 定义 `drop`，实例化 `RawVec<GcWrap>` 或 `RawVec<gc Node>`；② 漏写 `Phantom<T>` 调 `ffi.ptr_write_own` 或 `ffi.mut_slice_from` | — | ① 因 `raw` 内层为 `NonView`（`R-1 = A`），实例化点经 `Phantom<T>` 准确报 **`E0213_DROP_HOOK_ON_GC_TYPE`**；② 裸槽或裸切片投影原语处报 **`E0613_GC_REF_IN_RAW_MEMORY`**（`jrt` 另配 `[FFI_UNTRACED_GC_REF]`） |

---

## 5. 落地触点清单

| 类别 | 具体文件 / 模块 | 变更内容 | 所属实施步 |
| :--- | :--- | :--- | :---: |
| **内建真值源** | `library/builtin/slots.jni` | 新增 `InlineBuf<T: NonView, const N: isize>` 及其方法、`Default`、`Clone`、`iterate`/`enumerate`/`into_iterate` 声明 | Step 1 (含 Step 2 `into_iterate`) |
| **内建真值源** | `library/builtin/vec.jni`、`scalars.jni` | 为 `Vec<T>` 与 `[N]T`（`Array<T, const N: isize>`）显式补齐 `pub iter fn into_iterate(own self) -> T` 声明 | Step 2 |
| **内建真值源** | `library/builtin/marker.jni` | 新增 `pub struct Phantom<T: NonView> {}`（`0B` 布局、`Conditional` 全谓词穿透） | Step 3 |
| **正式参考卷** | `R02`（`02_type_system.md`）、`R03`（`03_traits_and_generics.md`）、`R05`（`05_modules_blueprints_and_stdlib_surface.md`）、`R06`（`06_memory_model_and_axioms.md`）、`R13`（`13_gc_and_managed_heap.md`）、`R17`（自动生成） | 增补 `InlineBuf<T, N>` 语义、布局公式、白盒谓词行与 GC 活前缀复合根规则；增补 `Phantom<T>` 谓词归纳表 | Step 1 / Step 3 |
| **正式参考卷** | `R01`（`01_declarations_expressions_and_control_flow.md`）、`R08`（`08_ownership_and_borrowing.md`） | 将 `R08 §4.5` 消费式遍历适用条件更新为 `into_iterate(own self)` 协议，明确 `own self` 生成器内的 `yield own` 规则 | Step 2 |
| **候选卷 / FFI** | `C02`（`02_domain_boundary_and_ffi.md`）/ `P-02` | 登记 `FfiSafe(Phantom<T>) = false` 及底层 `raw` 容器须配 `Phantom<T>` 的安全规范 | Step 3 |
| **编译器前端与语义** | `sema/builtin_sync.ts`、`sema/type_id.ts`（`evalLayout`）、`verify/predicates.ts`、`verify/decl_check/`、`verify/borrow_cfg/types.ts`（修 `D386`）、`verify/ownership_checker.ts`、`verify/effect_inferencer.ts` | 支持 `layout = "inline_buf"` / `"zero_sized"`、`InlineBuf` `N >= 0` 校验、`WHITE_BOX` 纳入 `InlineBuf`、`Phantom<T: NonView>` 结构归纳、`for own` 协议查表与 `own self` 生成器展开 | Step 1～3 |
| **运行时与后端** | `compiler/backend/js/gen.ts`、`compiler/runtime/jrt.ts`、`backend/lower/gc_roots.ts`（及后续 C99 后端） | `jrt` 实现 `InlineBuf` 定容槽位与越界/泄漏/GC 活前缀审计；`Phantom<T>` 零开销表示 | Step 1～3 |
| **形式化预言机** | `formal/`（Lean 类型谓词模型与 `f1_predicates.json`） | 同步 `InlineBuf` 与 `Phantom` 的谓词规则并运行 `node tools/formal_check.ts sync`（或按 SOP 登记 `formal_lags`） | Step 1 / Step 3 |

---

## 6. 实施拆分建议

本提案的三个组件高度正交，无需绑成巨型大单，建议分三个独立小切片随对应里程碑推进：

1. **切片 `P39-1`（`InlineBuf<T, const N: isize>` 安全内联缓冲）**：
   - **前置依赖**：先关闭基线常量泛型方法查找缺陷 [`D386`](../../../ledger/compiler.md#d386)（及 `D387`）；其余 `P-17` `const N: isize`、`P-37` `slots.jni` `SlotPut<T>` 下标机制与 `P-38` `mut []T` 均已就绪；
   - **建议窗口**：`v0.3` `std.collections` 二期高性能容器（`SmallVec` / `BTreeMap`）建设前独立落地。
2. **切片 `P39-2`（`into_iterate(own self)` 消费式遍历协议）**：
   - **前置依赖**：依赖 [`P-23`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 3～5 步（`yield` 与用户 `iter fn` 原位展开机制）；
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

## 8. 拍板裁定总表（`P39-Q1`～`Q7`，2026-12-06 全项拍板定案）

| 编号 | 议题 | 选项与分析 | 拍板结论（2026-12-06） |
| :---: | :--- | :--- | :--- |
| **`P39-Q1`** | 定容内联连续缓冲的类型命名 | **A. `InlineBuf<T, const N: isize>`**（与 `SlotBuf<T>` 对称体现“底层内建槽位底座”，把面向终端用户的 `ArrayVec` / `SmallVec` 名字留给 `std.collections` 封装）<br>**B. `ArrayVec<T, const N: isize>`** | **✅ 已拍板 A（`InlineBuf`）**：保持第 0 层 `builtin` 最小底座、第 1 层 `std.collections` 完整 API 的分层纪律 |
| **`P39-Q2`** | `InlineBuf` 满容压入/插入的签名约定 | **A（`R-6 = A`）：双入口拆分**——`push`/`insert -> void`（满容报 `BAD_LENGTH` 防静默丢元素）+ `try_push`/`try_insert -> SlotPut<T>`（复用 `slots.jni` `SlotPut.Placed(idx) / Full(item)`，先查 `0 <= index <= len()` 越界报 `INDEX_OUT_OF_BOUNDS` 再判容量）<br>**B. 仅提供 `try_push` 或旧版返回 `T?`** | **✅ 已拍板 A（`R-6`）**：彻底消除语句调用无声丢数据隐患与嵌套可空 `(U?)?` 歧义，零新增枚举类型 |
| **`P39-Q3`** | `InlineBuf<T, N>` 在 `T: TrivialCopy` 时的所有权分类 | **A. 恒为 `UniqueMove`**（与 `Vec<T>` / `SlotBuf<T>` 一致；`T: Clone` 时实现 `Clone`）<br>**B. 当 `T: TrivialCopy` 时自动成为 `TrivialCopy`** | **✅ 已拍板 A（恒为 `UniqueMove`）**：确保外层包装器 `as_slice(self) -> []T` 对一切 `T` 均满足 `Place(self) -> ret` |
| **`P39-Q4`** | 是否同步维持“用户 `@operator("[]")` 不开放返回 `UniqueMove` 位置” | **A. 维持现行边界**：`index_place` 仅限第 0 层线性序列内建，用户自定义容器对 `UniqueMove` 元素统一采用 `with` / `modify` 闭包借用（`P-36` `R-Map-5`）<br>**B. 另行探索受限位置返回语法** | **✅ 已拍板 A**：守住无 `'a` 生命周期参数与低心智负担底线 |
| **`P39-Q5`** | 消费式迭代协议方法命名与绑定范围 | **A. `pub iter fn into_iterate(own self) -> Elem`**，统一承接 `for own x in own c` 与元组解构 `for own (k, v) in own c`<br>**B. 复用同名重载 `pub iter fn iterate(own self)`** | **✅ 已拍板 A（`into_iterate`）**：避免与 `iterate(self)` 同名冲突（`E0317`） |
| **`P39-Q6`** | `Phantom<T>` 的类型形参约束范围 | **A. 无约束 `Phantom<T>`**<br>**B. 限定 `Phantom<T: NonView>`**（0B 标记无法承载视图 `Origin` 来源） | **✅ 已拍板 B（`Phantom<T: NonView>`）**：消除来源为空的虚假 0B 视图载体 |
| **`P39-Q7`** | `Phantom<T>` 的归属层级 | **A. 归属第 0 层 `builtin`（`marker.jni`）**，免导入全局可用<br>**B. 仅放 `std.mem`（仍标白盒属性）** | **✅ 已拍板 A**：与 `NonView` / `Boxable` 同层最正交，不引入额外 `WHITE_BOX` 特判表 |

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

---

## 附录 B：`v1.1` 独立评审修订对账与用户裁定记录（2026-12-06）

### B.1 关联用户拍板裁定（2026-12-06）

用户于 **2026-12-06 确认 `R-1`～`R-6` 全部按推荐选项（`A`）定稿**。其中直接约束本提案的三项裁定为：
- **`R-1 = A`（与 `P-02 v3.1` 同步）**：`raw T` / `raw(mut) T` 内层约束统一为 **`NonView`**（外加 `void` 与 `@repr(C) extern struct`），`RawVec<T: NonView> { ptr: raw(mut) T, _m: Phantom<T> }` 定义处与实例化点完全自洽；
- **`R-5 = A`（双层 GC 防线）**：`P-02 v3.1` §4.3 在底层裸槽读写原语 `std.ffi.ptr_write_own<T>` / `ptr_read_own<T>` 上直接要求 `¬MayContainStrongGc(T)`（违者报 `E0613_GC_REF_IN_RAW_MEMORY`）并配 `jrt` `[FFI_UNTRACED_GC_REF]`，不依赖容器作者自觉写 `Phantom<T>`；声明了 `Phantom<T>` 的 `drop` 容器则在类型实例化点提前报 `E0213`；
- **`R-6 = A`（`InlineBuf` 双入口）**：拆分为 `push`/`insert -> void`（满容报 `BAD_LENGTH` 防静默丢元素）与复用 `slots.jni` `SlotPut<T>` 的 `try_push`/`try_insert -> SlotPut<T>`（对 `T = i64?` 亦完全无歧义）。

### B.2 附录 A 逐项修订对账表（Major 3 + Minor 4 全闭环）

| 评审项 | 级别 | 附录 A 问题描述 | `v1.1` 具体处置位置与修订内容 |
| :---: | :---: | :--- | :--- |
| **`M-1`** | Major | §3.1.3 `SmallVec` `enum` 双分支在 `as_mut_slice(mut self)` 中对只读模式绑定调 `b.as_mut_slice()` 实测报 `E0106` | 在 §3.1.3 改写为 `{ inline_buf: InlineBuf<T, N>, heap_buf: Vec<T>, spilled: bool = false }` 结构体布局（含完整 `SlotPut.Full` 溢出搬迁代码），说明枚举载荷可变借用属独立远期议题；以同构 `MockInlineBuf` 承载 `heap i64` 在 `develop` 实测 `check` 0 诊断、`run` pass、切片期修改报 `E0202`（§1.2 探针 6、§4 P3），并将实测顺带检出的基线 `const N` 方法查找漏洞正式登记为 [`D386`](../../../ledger/compiler.md#d386)（附 `D387`）列为 `P39-1` 前置清障。 |
| **`M-2`** | Major | `Phantom<T>` 封锁靠作者自觉声明，说“结构上保证”过头；且 N4 `RawVec<T: NonView>` 与 `P-02 v3` `Boxable` 冲突 | 按 `R-1 = A` 与 `R-5 = A`，在 §1.1 #4、§2 #2、§3.3.2、§4 N4 删去“结构上保证/零特判堵死”夸大表述，改为“底层 `ptr_write_own` 强制 `¬MayContainStrongGc`（`E0613`）+ `Phantom<T>` 容器级 `E0213` + `jrt` `[FFI_UNTRACED_GC_REF]`”双层防线，并与 `P-02 v3.1` 的 `raw` 内层 `NonView` 规则完全对齐（N4 同时覆盖 `GcWrap` 值结构与漏写 `Phantom<T>` 场景）。 |
| **`M-3`** | Major | `push`/`insert` 返回 `T?` 作语句调用时满容会静默析构退回元素，且 `T = i64?` 时 `(i64?)?` 有歧义 | 按 `R-6 = A`，在 §3.1.2、§3.1.3、§4 P1/P2、`P39-Q2` 拆分为 `push`/`insert -> void`（满容报 `BAD_LENGTH`）与 `try_push`/`try_insert -> SlotPut<T>`（复用现行 `slots.jni` `SlotPut.Placed(idx) / Full(item)`，零新类型且对可空 `T` 彻底无歧义）。 |
| **Minor 1** | Minor | 0 字节 `Phantom<str>` 无途径挂 `Origin`，`P39-Q6` 建议 `v1` 先限定 `T: NonView` | 在 §3.3.1、§3.3.2、§5、`P39-Q6` 统一收紧为 **`pub struct Phantom<T: NonView> {}`**。 |
| **Minor 2** | Minor | §3.3.2 `DropEff` 与 `P-02` `ffi.drop_in_place`（`drops = "T"`）两条通路关系及是否重计未写明 | 在 §3.3.2 第 1 条明确 `DropEff` 为集合并集（$A \cup A = A$ 幂等绝不重计），`Phantom<T>` 保作用域出口析构效果（含调外部 C 释放函数场景），`drop_in_place` 覆盖 `clear`/`truncate` 等普通方法。 |
| **Minor 3** | Minor | §3.2.1 第 2 条对 `W0203` 措辞不清，且未写明漏写 `own` 报哪个码 | 在 §3.2.1 第 2 条精确写明：`UniqueMove`/`SharedValue`/未定泛型 `T` 必须写 `yield own expr`（漏写报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）；具体 `TrivialCopy` 直接写 `yield expr`，具名位置多写 `own` 报 `W0203_REDUNDANT_OWN`。 |
| **Minor 4** | Minor | `insert` 同时满容且越界时的检查先后顺序未规定 | 在 §3.1.2 与 `P39-Q2` 明确规定：`insert` 与 `try_insert` 均**先校验 `0 <= index <= self.len()` 越界报 `INDEX_OUT_OF_BOUNDS`**，下标合法后再判满容。 |

---

## 附录 C：`v1.1` 定点复核（claude-acceptance，2026-12-06）

> 复核对象：`9407bd34`。**结论：附录 A 的 M-1～M-3 与 Minor 1～4 全部闭合；剩余 1 项须随 `P-02 v3.2` 同步修订，另有 1 处文字小问题。** 附录 B.1 记录的 `R-1`/`R-5`/`R-6` 用户裁定，已由用户于 2026-12-06 向复核线直接确认。

### C.1 已闭合

- **M-1**：§3.1.3 改为 `{ inline_buf, heap_buf, spilled }` 结构体布局，只经 `mut self` 字段访问，符合 `R08 §4.2`；探针 6 和 P3 都写明了“修好 `D386` 之后”这个前提。复核线实测 `D386` 属实（见 `P-02` 附录 D.5），把它列为 `P39-1` 的前置条件是正确的。
- **M-2**：去掉了“结构上保证”一类的说法，N4 期望码与 `R-1` 一致。
- **M-3**：`push`/`insert -> void` 满容报故障，`try_push`/`try_insert` 返回现行 `SlotPut<T>`（`Placed(isize)` / `Full(T)`，已核对 `slots.jni`），对可空的 `T` 没有歧义。
- **Minor 1～4**：`Phantom<T: NonView>`、`DropEff` 集合幂等、`yield own` 规则、`insert` 先查下标再查容量，均已写明。

### C.2 须同步修订

1. §3.3.2 第 2 条说“即使作者漏写 `Phantom<T>`，也会在调用写入原语处被静态拦截”。`P-02` 附录 D.3 指出，这条门禁能经 `mut_slice_from` / `borrow_mut_slice` 视图投影绕过；请随 `P-02 v3.2` 补全门禁覆盖的原语后，再保留这句话。
2. 文字：§3.1.3 `SmallVec.push` 上的 `ensures self.spilled || !self.spilled` 是恒真式，没有约束作用（像是排查 `D387` 时留下的），建议删掉。溢出搬迁循环反复调用 `remove(0)`，复杂度是 O(N²)，示例可以改成按顺序整体搬移，或注明这只是示意写法。

---

## 附录 D：`v1.2` 定点复核修订对账与整案拍板结论（2026-12-06）

1. **定点复核尾项修订对账（附录 C.2 全闭合）**：
   - **C.2 第 1 项（同步 `P-02 v3.2` D.3 视图投影门禁）**：已在 §2 #2、§3.3.2 第 2 条与 §4 N4 同步写明，`¬MayContainStrongGc(T)`（`E0613`）统一覆盖 `std.ffi` 的全部 **6 个裸槽/裸切片桥接原语**（`ptr_write_own`、`ptr_read_own`、`slice_from`、`mut_slice_from`、`borrow_slice`、`borrow_mut_slice`），彻底封堵经 `mut_slice_from` 投影切片再下标赋值绕过裸槽门禁的路径；
   - **C.2 第 2 项（`SmallVec.push` 后置契约与搬迁注释）**：因 `push` 为修改字段 `self.spilled = true` 的 `pub fn (mut self)`（按 `E0108_MISSING_ENSURES_FIELD_MUTATION` 不能无 `ensures`），已在 §3.1.3 为 `SmallVec` 补上 `pub fn len(self) -> isize` 并将恒真式替换为真实有约束力的 **`ensures self.len() >= 1`**（已在现行编译器与 `jrt` 实测 0 诊断 + `run` pass），同时注明溢出循环为纯安全示意写法。
2. **整案拍板结论（2026-12-06）**：用户正式确认 `P39-Q1`～`Q7` 全部按 §8 推荐方案（`Q1=A, Q2=A, Q3=A, Q4=A, Q5=A, Q6=B, Q7=A`）整案拍板定案，后续按 §6 拆分为 `P39-1`～`P39-3` 三步正交推进（`P39-1` 前先关闭基线 `D386`）。
