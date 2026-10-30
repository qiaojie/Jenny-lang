# C FFI 互操作、外源内存 `raw T` 与域际边界（`next/06`）闭环提案（C FFI Interop & Domain Boundary Completion Proposal）

> **状态**：待评审（v1，2026-10-30 起草）
> **优先级**：**P0（`next/06` 草案转候选唯一阻塞项）**
> **建议实施阶段**：**阶段 4（S4.1–S4.2，`next/06` 落地与 C99 原生后端联调）**
> **关联规范卷**：[`../next/06_domain_boundary.md`](../next/06_domain_boundary.md)（全卷）、[`../core/00_memory_model.md`](../core/00_memory_model.md) §3、[`../core/05_storage_classes.md`](../core/05_storage_classes.md) §10、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../next/09_attributes_registry.md)

---

## 1. 背景与动机

[`next/06_domain_boundary.md`](../next/06_domain_boundary.md) 是现行规范体系中**唯一整卷仍处于“草案”状态**的分卷，包含 13 处 `🔬` 待裁定项，且其 Part B 将核心的 C FFI 规则全部挂账为“本卷不做，随 FFI 专章立项”。具体痛点包括：

1. **Part A（跨域深拷贝通道）过度设计**：
   * 草案原本构想了编译器合成的 `gc_from` / `heap_from` 深拷贝通道，甚至试图在 `gc T -> heap T` 时由运行时哈希表动态检测图环并返回 `CycleError`；
   * 这不仅带来高达 6 处 `🔬` 未决点（深拷贝入口语法、图环表开销、`handle T` 迁出语义等），而且违反了 `AGENTS.md` §4 第 3 条“不做全路径隐式魔法”。
2. **Part B（`raw T` 与 C FFI 互操作）大量核心规则悬空**：
   * `raw T` 的只读/可写区分、可空表示（`raw? T` vs 默认可空）尚未拍板；
   * 如何从 Jenny 的栈变量、`[]T` 切片、`str` 临时借出裸指针传给 C 函数，并保证调用期间源内存不被释放或重分配？
   * `import c "header.h" as c` 的类型映射、`@repr(C)` 准入检查、C 回调函数指针（零捕获 `fn`）及跨 FFI 错误/故障防火墙均无正式定义。

### A/B/C 三角取舍
* **A（编码心智负担）**：**删繁就简**。砍掉 Part A 复杂的隐式跨堆图克隆原语，跨域数据传递统一走显式构造或平凡值拷贝；FFI 调用统一收口于 `import c` 与 `uncheck(ffi) { ... }` 块。
* **B（L0 静态安全公理）**：在 Jenny 侧通过 **FFI 安全类型谓词（`FfiSafe`）**、**借用冻结窗口（Borrow-Freeze Window）** 与 **C 回调禁抛错误防火墙**，静态封死将 `String`/`Vec`/`gc T` 裸传给 C 或在 C 回调中展开 Jenny 栈帧的未定义行为。
* **C（实现期零成本）**：Jenny 调用 C 函数直接降级为宿主 C99 原生函数调用，零胶水层、零装箱开销。

---

## 2. Part A 裁定：废除语言级跨域深拷贝原语，收敛为显式构造（消解 `🔬` #1–#6）

针对 [`next/06_domain_boundary.md`](../next/06_domain_boundary.md) Part A 的 6 项 `🔬`，作出如下拍板：

1. **不引入编译器内置的 `gc_from` / `heap_from` 图克隆原语**：
   * `heap T`（严格树形独占）、`gc T`（可成环托管图）、`arena T`（批量生命期且 `¬NeedsDrop`）、`handle T`（代际索引）拥有截然不同的拓扑不变量与生命周期语义；
   * 试图用一套自动深拷贝原语在运行期把 `gc T` 转换成 `heap T`（还要动态查环报错），属于典型的“隐式机制跨域耦合”。
2. **跨域数据迁移的标准方式**：
   * **平凡值（`TrivialCopy ∧ ¬IsView`）**：天然与域无关，可直接按值读取并装入任意目标域（如 `val p = new heap Point { *gc_pt }`）；
   * **复合结构**：由用户或类型方法显式按字段构造目标域对象（如 `node.to_heap_tree()`），或通过序列化/字节缓冲区跨越域边界；
   * **跨域引用矩阵**：完全以 [`core/00_memory_model.md`](../core/00_memory_model.md) §3 与 [`core/01_types.md`](../core/01_types.md) 的既有禁令（`E0301` 禁止 `heap`/`struct` 存 `gc T`，`E0327` 禁止 `arena` 存 `NeedsDrop`/`GcTrace`）为准，Part A 不再叠床架屋。

---

## 3. Part B 闭环一：外源指针 `raw T` / `raw(mut) T` 完整语义（消解 `🔬` #7–#13）

### 3.1 只读与可写外源指针及可空性（L0）

1. **读写权限分离**（与 `borrow T` / `borrow(mut) T` 命名体系完全对齐）：
   * `raw T`：指向外源只读内存的裸指针（映射 C 的 `const T*`）；
   * `raw(mut) T`：指向外源可写内存的裸指针（映射 C 的 `T*`）；
   * 子类型退化：`raw(mut) T <: raw T`（可写裸指针可零成本退化为只读裸指针；反之禁止）。
2. **可空性显式化（对齐 `heap? T`）**：
   * `raw T` 与 `raw(mut) T` 要求非空语义预期；**可能为 `NULL` 的 C 指针必须显式声明为 `raw? T` 或 `raw(mut)? T`**（利用 `0x0` 空位优化，物理大小仍为 $1P$，即 64 位 `8B` / 32 位 `4B`）；
   * 从 `raw? T` 解引用前必须经 `guard p != null else { ... }` 或 `if p is some(nn)` 收窄为非空 `raw T`，在语言层直接杜绝忘记判空导致的 C 空指针解引用崩溃！
3. **特征归属（对齐 [`next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) §5.1）**：
   * `TrivialCopy(raw T) = true`，`NeedsDrop(raw T) = false`，`GcTrace(raw T) = false`；
   * **`Send(raw T) = false`，`Sync(raw T) = false`**：默认禁止将裸指针直接跨线程发送；若外源 C 句柄确实具备线程安全保证，须封装在具名 `struct` 中并显式标注 `@safe_send` / `@safe_sync`（需模块具备 `allow_effects = [Unsafe]` 授权）。

### 3.2 `uncheck(ffi)` 围栏与指针操作方法

所有对 `raw T` / `raw(mut) T` 的解引用、偏移与转换操作，**必须处于 `uncheck(ffi) { ... }` 围栏块内**（围栏外调用报 `E0204_UNAUTHORIZED_EFFECT`，且所在模块 `.jni` 须声明 `allow_effects = [Unsafe]`）：

| 方法 / 操作 | 签名 | 语义与约束 |
| :--- | :--- | :--- |
| `p.read()` | `fn(self: raw T) -> T` | 要求 `FfiSafe(T)` 且 `TrivialCopy(T)`；按值读取 `*p` |
| `p.write(val)` | `fn(self: raw(mut) T, val: T)` | 要求 `FfiSafe(T)` 且 `TrivialCopy(T)`；向 `*p` 写入 `val` |
| `p.offset(count: isize)` | `fn(self: raw T, count: isize) -> raw T` | 按 `count * sizeof(T)` 字节偏移（`raw(mut) T` 同理返回 `raw(mut) T`） |
| `p.cast<U>()` | `fn(self: raw T) -> raw U` | 要求 `FfiSafe(U)`；指针类型重解释（对应 C `(const U*)p`） |
| `p.addr()` | `fn(self: raw T) -> usize` | 获取指针整数地址值 |
| `raw.from_addr<T>(addr: usize)` | `fn(addr: usize) -> raw? T` | 从整数地址构造可空裸指针（`0` 映射为 `null`） |
| `raw.slice_from<T>(p: raw T, len: i64)` | `fn(p: raw T, len: i64) -> []T` | 在 `uncheck(ffi)` 内将外源缓冲区包装为借用切片视图；**Origin 锚定为当前 `uncheck(ffi)` 词法块**（严禁逃逸出该块，违者报 `E0203`！） |

---

## 4. Part B 闭环二：向 C 传递 Jenny 内存的“借用冻结窗口”协议（L0）

当 Jenny 调用外部 C 函数（如 `c.write(fd, buf_ptr, len)`）时，必须安全地从 Jenny 的 `[]T`、`str` 或局部栈变量取得裸指针，同时防止被调期间宿主容器重分配或移动：

1. **受控取址 API（仅限 `uncheck(ffi)` 块内调用）**：
   * `slice.as_ptr() -> raw T`（适用于 `[]T`）；
   * `slice.as_mut_ptr() -> raw(mut) T`（要求调用方持有可变切片或 `mut v: Vec<T>` 的 `v.as_mut_ptr()`）；
   * `s.as_ptr() -> raw u8`（适用于 `str` / `String` / `literal`）；
   * `raw.ptr_to(place) -> raw T` / `raw.mut_ptr_to(mut place) -> raw(mut) T`（取局部 `@repr(C)` 结构体或标量栈变量地址）。
2. **借用冻结窗口（Borrow-Freeze Window）公理**：
   * `as_ptr()` / `as_mut_ptr()` / `ptr_to()` 返回的 `raw T` 虽然物理上是普通裸指针，但在编译期携带一个隐式的 **FFI 借用锁**，将其源绑定 `v` 置于 `FrozenByView`（或 `MutBorrowed`）状态，**直至当前最小外围 `uncheck(ffi) { ... }` 块结束**；
   * 在该 `uncheck(ffi)` 块内，任何试图对源容器 `v` 执行 `push`、`reserve`、`drop v` 或 `own v` 的操作，均被借用检查器静态拦截（报 `E0202` / `E0207`）；
   * 禁止将 `uncheck(ffi)` 内通过 `as_ptr()` 获得的 `raw T` 赋值给块外变量或作为返回值逃逸出 `uncheck(ffi)` 块（除非显式调用 `p.detach_lifetime()` 自担外源长期存活责任）。

---

## 5. Part B 闭环三：`import c`、`**FfiSafe**` 谓词与 C 回调防火墙

### 5.1 **`FfiSafe(T)`** 编译期准入谓词（新诊断码 `E0601_NOT_FFI_SAFE`）

凡是出现在 `import c` 函数签名或 `@repr(C)` 结构体/联合体字段中的类型 $T$，必须满足 **`FfiSafe(T)`**：
* **合法类型（`FfiSafe = true`）**：
  * 固定宽度整数（`i8`..`i64`, `u8`..`u64`, `isize`, `usize`）、浮点（`f32`, `f64`）、`bool`（C99 `_Bool`，1B）；
  * `raw T` / `raw(mut) T` / `raw? T` / `raw(mut)? T`（其中 `T` 为 `FfiSafe` 或不透明外部 `extern struct`）；
  * 定长数组 `[N]T`（在 `@repr(C)` 结构体字段内为内联数组 `T[N]`；在 C 函数参数位自动退化为 `raw T`）；
  * 显式标注 `@repr(C)` 的 `struct` / `union` 及显式标注 `@repr(C)` 或 `@repr(i32/u32/...)` 的无载荷 `enum`；
  * 零捕获 C 函数指针 `@extern("C") fn(...) -> R`（及其可空形式 `@extern("C") fn(...)?`）。
* **严禁直接跨越 C FFI 的类型（`FfiSafe = false`，报 `E0601_NOT_FFI_SAFE`）**：
  * Jenny 专属胖结构：`String`、`str`、`literal`、`[]T`、`Vec<T>`、`dyn Trait`、`AnyError`、`T ! E`；
  * Jenny 托管与带守卫引用：`heap T`、`gc T`、`shared T`、`arena T`、`handle T`、`borrow T`；
  * 未标注 `@repr(C)` 的普通 `struct` / `enum`（因其字段允许编译器重排）；
  * `char`（Jenny `char` 为 Unicode Scalar Value，存在 `0xD800..0xDFFF` 代理项非法区；跨 FFI 传 UTF-32 码点应显式使用 `u32`）。

### 5.2 C 回调函数指针与异常/故障防火墙（L0）

1. **零捕获转换**：
   * 不捕获任何外部变量的纯函数或匿名函数字面量 `fn(a: i32) -> i32`，在标注 `@extern("C")` 后具有与宿主 C 函数指针完全一致的单指针（$1P$）ABI；
   * 若闭包捕获了任何环境变量（`[v]`），试图转为 `@extern("C") fn` 时静态报 `E0603_CLOSURE_CAPTURES_IN_EXTERN_C`（C 回调应通过 `user_data: raw(mut) void` 传递上下文）。
2. **禁止跨 C 栈帧抛出错误或展开（FFI Unwind Firewall）**：
   * `@extern("C") fn` 的返回类型**严禁使用错误通道 `T ! E`**（静态报 `E0604_ERROR_CHANNEL_IN_EXTERN_C`），必须返回 C 错误码（如 `i32`）或可空指针；
   * 若在 `@extern("C") fn` 执行体内触发了未捕获的可恢复级故障（如数组越界 `INDEX_OUT_OF_BOUNDS` 或整数溢出 `INTEGER_OVERFLOW`），由于 C 调用栈不支持 Jenny 的隔离单元拆栈协议，运行时防火墙在 `@extern("C")` 边界**无条件将其升级为致命级 `abort`（`FFI_BOUNDARY_FAULT`）**，严禁跨越 C 栈帧展开。

---

## 6. 新增诊断码登记预览（[`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)）

| 诊断码 | 名称 | 触发条件 |
| :--- | :--- | :--- |
| `E0601` | `E0601_NOT_FFI_SAFE` | 在 `import c` 签名或 `@repr(C)` 类型成员中使用了非 `FfiSafe` 的 Jenny 类型（如 `String`, `[]T`, `gc T` 等） |
| `E0602` | `E0602_EMPTY_REPR_C_STRUCT` | `@repr(C)` 结构体没有任何字段（C99 未定义空结构体布局） |
| `E0603` | `E0603_CLOSURE_CAPTURES_IN_EXTERN_C` | 将带有环境捕获的闭包转换为 `@extern("C") fn` 函数指针 |
| `E0604` | `E0604_ERROR_CHANNEL_IN_EXTERN_C` | `@extern("C") fn` 签名使用了 Jenny 错误通道 `T ! E` |
| `FFI_BOUNDARY_FAULT` | 运行时致命级故障 | `@extern("C")` 回调函数内部触发未捕获故障试图跨 C 栈帧传播时立即终止进程 |
