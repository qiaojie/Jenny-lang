# C FFI 互操作、外源内存 `raw T` 与域际边界（`next/06`）闭环提案（C FFI Interop & Domain Boundary Completion Proposal）

> **状态**：待评审（v2，2026-11-02 更新：补齐 `@repr(C)` C 风格 `struct`/`union`、字段免 `pub`、`: width` 位域、`align(N)`/`packed` 与全内存域准入矩阵）
> **承接范围补记（2026-12-04，`SC-Q2 = A`）**：[`P-05`](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md) 归档时仅剩的 Windows 16 位宽字符载体 `WCStr` / `WCString`（其 §3.2.3：16 位 UTF-16、零结尾，底层 `raw u16`，不泛化为 POSIX `wchar_t*`）并入本提案承接，与 [`next/06`](../candidate/02_domain_boundary_and_ffi.md) §B.3 的 `CStr` 同批评审。
> **优先级**：**P0（`next/06` 草案转候选唯一阻塞项）**
> **建议实施阶段**：**阶段 4（S4.1–S4.2，`next/06` 落地与 C99 原生后端联调）**
> **关联规范卷**：[`../next/06_domain_boundary.md`](../candidate/02_domain_boundary_and_ffi.md)（全卷）、[`../core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md) §3、[`../core/05_storage_classes.md`](../reference/07_storage_classes.md) §10、[`../next/00_syntax_and_control_flow.md`](../reference/01_declarations_expressions_and_control_flow.md)、[`../next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../reference/16_attributes_registry.md)

---

## 1. 背景与动机

[`next/06_domain_boundary.md`](../candidate/02_domain_boundary_and_ffi.md) 是现行规范体系中**唯一整卷仍处于“草案”状态**的分卷，包含 13 处 `🔬` 待裁定项，且其 Part B 将核心的 C FFI 规则全部挂账为“本卷不做，随 FFI 专章立项”。具体痛点包括：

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

针对 [`next/06_domain_boundary.md`](../candidate/02_domain_boundary_and_ffi.md) Part A 的 6 项 `🔬`，作出如下拍板：

1. **不引入编译器内置的 `gc_from` / `heap_from` 图克隆原语**：
   * `heap T`（严格树形独占）、`gc T`（可成环托管图）、`arena T`（批量生命期且 `¬NeedsDrop`）、`handle T`（代际索引）拥有截然不同的拓扑不变量与生命周期语义；
   * 试图用一套自动深拷贝原语在运行期把 `gc T` 转换成 `heap T`（还要动态查环报错），属于典型的“隐式机制跨域耦合”。
2. **跨域数据迁移的标准方式**：
   * **平凡值（`TrivialCopy ∧ ¬IsView`）**：天然与域无关，可直接按值读取并装入任意目标域（如 `val p = new heap Point { *gc_pt }`）；
   * **复合结构**：由用户或类型方法显式按字段构造目标域对象（如 `node.to_heap_tree()`），或通过序列化/字节缓冲区跨越域边界；
   * **跨域引用矩阵**：完全以 [`core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md) §3 与 [`core/01_types.md`](../reference/02_type_system.md) 的既有禁令（`E0301` 禁止 `heap`/`struct` 存 `gc T`，`E0327` 禁止 `arena` 存 `NeedsDrop`/`GcTrace`）为准，Part A 不再叠床架屋。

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
3. **特征归属（对齐 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §5.1）**：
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
  * 显式标注 `@repr(C)` 的 `struct` / `union`；
  * 零捕获 C 函数指针 `@extern("C") fn(...) -> R`（及其可空形式 `@extern("C") fn(...)?`）。
* **严禁直接跨越 C FFI 的类型（`FfiSafe = false`，报 `E0601_NOT_FFI_SAFE`）**：
  * Jenny 专属胖结构：`String`、`str`、`literal`、`[]T`、`Vec<T>`、`dyn Trait`、`AnyError`、`T ! E`；
  * Jenny 托管与带守卫引用：`heap T`、`gc T`、`shared T`、`arena T`、`handle T`、`borrow T`；
  * 未标注 `@repr(C)` 的普通 `struct`；
  * **所有 `enum`（含显式 `: IntType` 的无载荷枚举，2026-11-02 `P-18 v2` 拍板）**：为防止外部 C 代码直接注入未定义的非法枚举位模式破坏 $\Omega_1$ 与穷尽 `match`，**C FFI 函数签名与 `@repr(C)` 字段一律使用定宽整数（如 `i32`、`u32`、`u16`）**，跨界后在 Jenny 侧通过 `raw_val.try_as<MyEnum>()`（返回 `MyEnum?`）与 `my_enum.as<i32>()` 转换；
  * `char`（Jenny `char` 为 Unicode Scalar Value，存在 `0xD800..0xDFFF` 代理项非法区；跨 FFI 传 UTF-32 码点应显式使用 `u32`）。

### 5.2 C 回调函数指针与异常/故障防火墙（L0）

1. **零捕获转换**：
   * 不捕获任何外部变量的纯函数或匿名函数字面量 `fn(a: i32) -> i32`，在标注 `@extern("C")` 后具有与宿主 C 函数指针完全一致的单指针（$1P$）ABI；
   * 若闭包捕获了任何环境变量（`[v]`），试图转为 `@extern("C") fn` 时静态报 `E0603_CLOSURE_CAPTURES_IN_EXTERN_C`（C 回调应通过 `user_data: raw(mut) void` 传递上下文）。
2. **禁止跨 C 栈帧抛出错误或展开（FFI Unwind Firewall）**：
   * `@extern("C") fn` 的返回类型**严禁使用错误通道 `T ! E`**（静态报 `E0604_ERROR_CHANNEL_IN_EXTERN_C`），必须返回 C 错误码（如 `i32`）或可空指针；
   * 若在 `@extern("C") fn` 执行体内触发了未捕获的可恢复级故障（如数组越界 `INDEX_OUT_OF_BOUNDS` 或整数溢出 `INTEGER_OVERFLOW`），由于 C 调用栈不支持 Jenny 的隔离单元拆栈协议，运行时防火墙在 `@extern("C")` 边界**无条件将其升级为致命级 `abort`（`FFI_BOUNDARY_FAULT`）**，严禁跨越 C 栈帧展开。

### 5.3 原生 C 库平台无关权限声明（`Tapestry.toml` `[ffi]`）、入库审计与构建期静态/动态链接解耦（L1）

现行规范仅写了 `import c "..." as alias`，未明确字符串字面量的含义、静态链接与动态链接的区分，以及 C 库实际权限如何纳入 Effect 推导。为同时保证**包定义的 100% 平台无关性**与**权限审计可追溯性**，统一规定如下：

1. **源码 `import c` 与清单 `[ffi]` 的职责分离（`Tapestry.toml` 保持平台无关）**：
   * 在 `.jni` / `.jn` 源码中，`import c "<header_name>" as <alias>`（如 `import c "zlib.h" as zlib`）仅声明**C 头文件接口与模块别名**；
   * 在包清单 `Tapestry.toml` 的 **`[ffi]` 表**中，**仅声明平台无关的逻辑头文件路径与经审计确认的实际权限标签（`effects`）**，不在 `Tapestry.toml` 中写死操作系统相关的物理库名（如 `libz.a` vs `zlibstatic.lib`）或构建期链接参数：
     ```toml
     [package]
     name = "@acme/compression_pkg"
     version = "0.1.0"
     allow_effects = ["Net"]

     [ffi]
     # 1. 纯内存压缩库：经入库审计确认无外部 OS 权限 (effects = [])
     zlib = { headers = ["zlib.h"], effects = [] }

     # 2. 网络库：经入库审计确认触及 Net 权限
     curl = { headers = ["curl/curl.h"], effects = ["Net"] }
     ```
2. **静态链接 vs 动态链接由独立构建机制承载**：
   * 具体在目标平台（Linux / macOS / Windows）上链接哪个物理库文件、采用静态链接还是动态链接，属于**平台相关的构建职责**，从 `Tapestry.toml` 剥离，交由独立的构建机制处理：
     * **默认优先静态链接（推荐用于第三方 C 算法库）**：如 `zlib`、`sqlite3`、`zstd`，在构建目标二进制时优先采用静态链接。好处是：**二进制自包含、零运行期缺库故障，且在进入公共包仓库接受 AI/人工权限审计后，其机器码不可在运行期被外部同名 `.so`/`.dll` 替换劫持**；
     * **受控动态链接（用于 OS 系统 API 与大型共享库）**：适用于操作系统宿主 API（`libc`、`libm`、`pthread`、`kernel32.dll`、`libSystem.B.dylib`）或受许可证/体积限制必须动态加载的系统共享库；
     * **严禁未声明的运行期 `dlopen` / `LoadLibrary` 逃逸**：若包内调用动态加载器 API，必须在 `[ffi]` 的 `effects` 中显式标注全部可能触及的最高权限（通常须含 `Unsafe` + `FileSystem` / `Process`）。
3. **FFI 强制显式登记、头文件核对、权限入库审计与编译期确定性注入（封闭 `B1` 与 `R2-B1` 逃逸通道）**：
   * **源码级核对（复用 `next/08` 既有码 `E0505_UNDECLARED_FFI_IMPORT`）**：源码中出现任何 `import c "<header>" as <alias>` 时，必须同时满足：① 当前包存在 `Tapestry.toml`（无清单单文件模式下使用 `import c` 直接报 `E0505_UNDECLARED_FFI_IMPORT`）；② `Tapestry.toml` 的 `[ffi]` 表中存在键 `<alias>`（纯计算 C 库显式写 `effects = []`）；③ 源码写的字符串 `"<header>"` 精确出现在 `[ffi].<alias>.headers` 列表中。违反任一条件（缺清单、缺 `<alias>` 或 `<header>` 不匹配）均直接报 **`E0505_UNDECLARED_FFI_IMPORT`**，严禁将未登记或头文件不匹配的别名默认视为无权限；
   * **清单级校验（`E0514_INVALID_PACKAGE_MANIFEST`）**：若 `Tapestry.toml` 的 `[ffi]` 表中存在重复别名、`headers` 为空数组、或声明了包内任何源码均未使用的冗余 `[ffi].<alias>` 条目或冗余 `headers` 项，直接报 **`E0514_INVALID_PACKAGE_MANIFEST`**；
   * 编译器**不对 C 库做复杂的启发式符号扫描**；当包进入公共库（Package Registry）或执行 Code Review 时，由 AI + 人工根据 `[ffi]` 列表审计其绑定的原生库与系统 API，核准 `effects` 字段；
   * 编译期 `effect_inferencer` 直接将 `[ffi].<alias>.effects` 注入调用该别名的 Jenny 函数推导集，且**该语义能力标签不受 `mask [Unsafe]` 消解影响**。

---

## 6. Part B 闭环四：`@repr(C)` C 风格 `struct` / `union`、位域（Bit Field）、对齐（`align` / `packed`）与内存域准入

为了直接兼容 OS 内核接口、网络协议头、硬件寄存器与存量 C 库头文件，凡标注 **`@repr(C)`** 的类型进入 **C ABI 纯数据布局（POD）模式**，彻底剥离 Jenny 对象模型，在语法和物理布局上与 C11 保持 1:1 对应。

### 6.1 核心设计准则：免 `pub` 与纯平凡值约束（L0 / L1）

1. **字段默认全公开（免写 `pub`）**：
   * C 的 `struct` / `union` 是纯物理数据块，不存在字段级私有封装。在 `@repr(C)` 的 `struct` / `union`（含内联嵌套块）内部，**所有字段默认均为 `pub` 可见**，无需在字段前重复书写 `pub`（若写出 `pub` 亦兼容，但规范推荐省略以保持 C 风格简洁度）。
2. **字段仅限 C 平凡值（`FfiSafe(T) ∧ TrivialCopy(T) ∧ ¬IsView(T) ∧ ¬NeedsDrop(T)`）**：
   * `@repr(C)` 的 `struct` / `union` 字段**严禁使用任何 Jenny 对象类型、枚举或借用视图**（如 `String`、`Vec<T>`、`str`、`[]T`、`heap T`、`gc T`、`arena T`、`handle T`、`dyn Trait`、`T ! E`、`enum`）；
   * 仅允许 §5.1 定义的 `FfiSafe` 平凡值类型：定宽整数、浮点、`bool`、`raw T` / `raw(mut) T` / `raw? T`、`@extern("C") fn`、定长平凡数组 `[N]T`，以及嵌套的 `@repr(C)` `struct` / `union`（C 枚举字段统一声明为对应的定宽整数如 `i32` / `u32`，配合 `P-18` 的 `.try_as<Enum>()` / `.as<Int>()` 互转）；
   * 违反此门禁编译期直接报 **`E0601_NOT_FFI_SAFE`**，从根源上保证任何对 `@repr(C)` 内存的按字节覆写、联合体重叠读写或 C 端直接修改，**绝不会破坏 Jenny 的引用计数、析构器或借用视图不变量（$\Omega_1$）**。
3. **禁止定义 `drop` 钩子**：
   * `@repr(C)` 类型恒为 `TrivialCopy ∧ ¬NeedsDrop`，禁止为其实现 `drop(own self)`（违者报 `E0226` / `E0601`）。

### 6.2 贴近 C11 风格的语法体系（位域、`union`、`align`、`packed`）

#### 1. 位域（Bit Fields）：`name: IntType : Width` 与零宽对齐 `_: IntType : 0`
仅在 `@repr(C) struct` 内部允许字段类型后跟 `: <ConstExpr>` 声明位宽：

```jenny
@repr(C)
pub struct Ipv4Hdr {
    ihl: u8 : 4,
    version: u8 : 4,
    tos: u8,
    tot_len: u16,
    id: u16,
    flags: u16 : 3,
    frag_off: u16 : 13,
    ttl: u8,
    protocol: u8,
    check: u16,
    saddr: u32,
    daddr: u32,
}
```
* **基底类型与位宽校验（`E0606_INVALID_BITFIELD`）**：
  * 基底类型 $T$ 仅限固定宽度整数（`u8`..`u64`、`i8`..`i64`、`usize`、`isize`）或 `bool`；
  * 位宽 $W$ 必须为编译期整数常量（CTFE 求值）：具名位域要求 $1 \le W \le \text{bitwidth}(T)$；占位符字段 `_` 允许位宽 $0 \le W \le \text{bitwidth}(T)$（其中 `_: u8 : 0` 对应 C99 强制对齐到下一存储单元边界的无名零宽位域）；
  * 在未标 `@repr(C)` 的普通 `struct` 或在 `union` 中书写 `: W` 位域直接报 **`E0606_INVALID_BITFIELD`**。
* **纯按值访问与禁取地址（`E0607_UNADDRESSED_FIELD_BORROW`）**：
  * 读取 `hdr.version` 自动提取对应位段并零扩展/符号扩展为基底类型 $T$；
  * 写入 `hdr.version = 4` 自动按位掩码更新对应位段（截断低 $W$ 位）；
  * 与 C99 禁止 `&hdr.version` 一致，**严禁对位域字段取裸指针（`raw.ptr_to(hdr.version)`）或将其作为 `mut` 位置借用跨函数传递**（违者报 **`E0607_UNADDRESSED_FIELD_BORROW`**）。

#### 2. 联合体（`union`）：顶层 `@repr(C) union` 与结构体内联匿名/具名 `union` / `struct`
`union` 作为仅在 `@repr(C)` 声明头及 `@repr(C)` 类型体内部生效的**上下文关键字**（不占用普通代码标识符）：

```jenny
// (a) 顶层 C 联合体
@repr(C)
pub union EpollData {
    ptr: raw(mut) void,
    fd: i32,
    u32_val: u32,
    u64_val: u64,
}

// (b) C11 风格内联匿名 union / struct（内部字段直接提升到外层词法作用域，如 addr.s_addr、addr.s_b）
@repr(C)
pub struct InAddr {
    union {
        s_b: [4]u8,
        s_w: [2]u16,
        s_addr: u32,
    }
}

// (c) 具名内联 union / struct（通过 ev.data.key 或 ev.data.rel.x 访问）
@repr(C)
pub struct InputEvent {
    type_code: u16,
    data: union {
        key: u32,
        rel: struct { x: i16, y: i16 },
    },
}
```
* **构造与读取安全规则**：
  * **单字段构造（`E0314`）**：构造 `union`（或初始化匿名 `union` 分支）时必须且只能提供**恰好一个**成员字段（如 `EpollData { fd: 3 }`），其余重叠字节按零初始化；
  * **字段名冲突检查（`E0317`）**：匿名 `union { ... }` / `struct { ... }` 提升到外层结构体作用域的字段名不得与外层或其他匿名块字段重名；
  * **读取权限分级**：读写纯数值/数组字段（如 `InAddr` 的 `s_addr` 与 `s_b`）完全安全，无需 `uncheck`；**读取 `union` 中的 `raw T` / `raw(mut) T` 裸指针字段或含裸指针的嵌套字段必须位于 `uncheck(ffi) { ... }` 围栏内**（防止将任意整数位模式伪造为裸指针后解引用）。

#### 3. 对齐（`align(N)`）与紧凑打包（`packed` / `pack(K)`）
支持在 `@repr(C, ...)` 属性中修饰整个类型，以及在 `@repr(C)` 结构体字段前使用上下文修饰符 `align(N)`（对应 C11 `_Alignas(N)`）：

```jenny
// 1. 紧凑打包（对应 __attribute__((packed)) / #pragma pack(1)，消除字段间对齐空洞）
@repr(C, packed)
pub struct EthHdr {
    dst: [6]u8,
    src: [6]u8,
    proto: u16,
}

// 2. 指定打包对齐上限 K（对应 #pragma pack(K)，K 须为 2 的幂）
@repr(C, pack(2))
pub struct DosHdr { ... }

// 3. 类型级对齐 + 字段级对齐（对应 C11 _Alignas(N)，N 须为 2 的幂）
@repr(C, align(64))
pub struct RingBufferHdr {
    head: u64,
    align(64) tail: u64,   // 独占 64B 缓存行，生成 C11: _Alignas(64) uint64_t tail;
    data: [1024]u8,
}
```
* **合法性校验（`E0608_INVALID_REPR_ALIGN_OR_PACK`）**：
  * `align(N)` 与 `pack(K)` 的参数必须为编译期整数常量且为正的 2 的幂（$1, 2, 4, 8, 16, 32, 64, \dots$）；
  * 字段级 `align(N)` 仅允许出现在 `@repr(C)` 类型内部，且不得降低字段自身的自然对齐度（除非配合 `packed`）；
  * **非对齐字段安全限制（`E0607_UNADDRESSED_FIELD_BORROW`）**：在 `packed` 或 `pack(K)` 结构体中，若某字段的有效对齐度小于其类型的自然对齐度（如对齐度为 1 的 `u32`），允许直接按值读写（编译器生成安全非对齐加载/存储），但**禁止对该非对齐字段取裸指针 `raw.ptr_to` 或作为 `mut` 借用跨函数传递**，彻底杜绝 C99 非对齐指针解引用 UB。

### 6.3 文法产生式增量（`next/00` 附录 A 预览）

```ebnf
(* 顶层支持 @repr(C) union 声明；union 为跟在 AttributeList / Visibility 后的上下文关键字 *)
UnionDecl        = AttributeList , [ Visibility ] , "union" , IDENT , "{" , { ReprCFieldItem } , "}" ;

(* @repr(C) struct / union 内部字段项：免写 pub，支持字段级 align(N)、位域 : Expr 与内联匿名/具名 struct/union *)
ReprCFieldItem   = [ "align" , "(" , Expr , ")" ] ,
                   ( AnonRecordBlock
                   | ( IDENT | "_" ) , ":" , ( InlineRecordType | TypeExpr , [ ":" , Expr ] ) ) ,
                   [ "," ] ;
AnonRecordBlock  = ( "union" | "struct" ) , "{" , { ReprCFieldItem } , "}" ;
InlineRecordType = ( "union" | "struct" ) , "{" , { ReprCFieldItem } , "}" ;
```

### 6.4 受控布局解释器（`evalLayout`）计算规则

在 `P-17` 落地的 `evalLayout`（`compiler/src/sema/type_id.ts`）基础上，对 `@repr(C)` 类型扩展如下确定性规则：
1. **`@repr(C) union`**：
   * $\text{align} = \max(\text{typeAlign}, \max_i \text{align}(F_i))$；
   * $\text{size} = \text{alignUp}(\max_i \text{size}(F_i), \text{align})$。
2. **`@repr(C) struct`（含 `align(N)` 与 `packed`/`pack(K)`）**：
   * 设打包上限 $P_{\text{cap}} = 1$（若 `packed`）、$K$（若 `pack(K)`）或 $\infty$（默认）；
   * 每个普通字段 $F_i$ 的有效对齐度 $a_i = \max(\text{fieldAlign}_i, \min(\text{align}(T_i), P_{\text{cap}}))$；
   * 偏移量 $\text{offset}_i = \text{alignUp}(\text{cursor}, a_i)$，$\text{cursor} = \text{offset}_i + \text{size}(T_i)$；
   * 结构体最终对齐度 $\text{align} = \max(\text{typeAlign}, \max_i a_i)$，最终大小 $\text{size} = \text{alignUp}(\text{cursor}, \text{align})$。
3. **位域（Bit Fields）打包算法**：
   * 连续位域字段共享当前存储单元（Storage Unit）：当剩余位数 $\ge W$ 且（在 MSVC/Windows ABI 下基底类型大小相同，或在 System V ABI 下不跨越对齐边界）时，紧缩进当前单元；否则（或遇到 `: 0` 零宽位域时）推进到下一存储单元对齐边界。

### 6.5 `@repr(C)` 类型在 Jenny 各内存域的准入矩阵

由于 `@repr(C)` `struct` / `union` 强制只含 C 平凡值（无 Jenny 对象、无借用视图、无析构器），其类型谓词恒满足：
$$\texttt{TrivialCopy} = \text{true}, \quad \texttt{NeedsDrop} = \text{false}, \quad \texttt{IsView} = \text{false}, \quad \texttt{DomainBound} = \text{false}, \quad \texttt{MayContainStrongGc} = \text{false}, \quad \texttt{TreeOnly} = \text{false}, \quad \texttt{ArenaStorable} = \text{true}$$

因此，**`@repr(C)` 类型可无缝放入 Jenny 的全部内存域**，且在任何域中其载荷字节区间 `[ptr .. ptr + sizeof<T>()]` 均保持 100% 原生 C 布局：

| 内存域 / 容器 | 写法示例 | 准入状态 | 底层机制与典型场景 |
| :--- | :--- | :---: | :--- |
| **1. 栈（Stack）**<br>*(局部变量 & 栈动态数组)* | `val hdr = Ipv4Hdr { ... }`<br>`new stack [n]EpollEvent { ... }` | ✅ **完全支持** | 栈上直接内联分配，通过 `raw.mut_ptr_to(mut hdr)` 传给 C 函数，出作用域直接退栈，零分配/零析构开销。 |
| **2. 外源内存（Foreign C 域）** | `raw Ipv4Hdr`<br>`raw(mut) EpollEvent`<br>`raw? CNode` | ✅ **完全支持** | 直接映射 C `malloc`、`mmap`、硬件寄存器或 C 库返回的指针，在 `uncheck(ffi)` 内零拷贝读写。 |
| **3. `Arena` 区域堆** | `new arena(a) Ipv4Hdr { ... }`<br>`new arena('a) Ipv4Hdr { ... }` | ✅ **完全支持** | 天然满足 `ArenaStorable`（`¬NeedsDrop ∧ ¬MayContainStrongGc`），可高速指针碰撞批量分配，随 Arena $O(1)$ 整块释放。 |
| **4. 独占堆与连续容器**<br>*(`heap` / `Vec` / `SlotBuf`)* | `new heap Ipv4Hdr { ... }`<br>`Vec<EpollEvent>` | ✅ **完全支持** | 用 `Vec<EpollEvent>` 管理连续 C 结构体数组，在 `uncheck(ffi)` 中经 `events.as_mut_ptr()` 直接传给 `epoll_wait` 等 C API。 |
| **5. 线程局部静态存储**<br>*(`@tls static` / `ThreadLocal` / `FiberLocal`)* | `@tls static ctx: CThreadCtx = ...` | ✅ **完全支持** | 恒满足 `¬DomainBound`，**即使含 `raw T` 裸指针字段**也可放入 `@tls static`（直接对应 C 的 `__thread struct ctx`）。 |
| **6. 跨线程共享域**<br>*(`shared(mutex/rwlock)`)* | `shared(mutex) CStats` | ⚠️ **按是否含裸指针分流** | • **不含 `raw T` 字段**：恒满足 `Send ∧ Sync`，**可直接放入 `shared` 跨线程共享**；<br>• **含 `raw T` 裸指针字段**：因裸指针默认 `¬Send ∧ ¬Sync`，默认报 `E0704` 拦截跨线程共享（除非显式声明线程安全）。 |
| **7. 代际句柄池（`handle`）** | `new handle(pool) CNode { ... }` | ✅ **完全支持** | 满足 `¬TreeOnly ∧ ¬IsView`，可放入句柄池按 64 位代际索引安全引用。 |
| **8. 托管堆（`gc`）** | `new gc Ipv4Hdr { ... }` | ✅ **允许但无必要** | 语法与安全公理上合法（`trace_fn` 为空操作），但因系无环纯数据，工程上推荐放栈、`Vec` 或 `Arena`。 |

---

## 7. 反向互操作：Jenny 导出 C ABI（`@export_c`、`staticlib` / `cdylib` 与 `.h` 自动生成）

为了让 Jenny 编写的高可靠核心模块能够无缝嵌入现有 C / C++ / Rust / Python / Go / 移动端宿主工程，Jenny **完整支持向外部导出标准 C ABI**。

### 7.1 `@export_c` 属性与导出函数规则（L0 / L1）

在 `.jni`（及配对 `.jn`）的 `pub fn` 上标注 **`@export_c`**（或指定导出符号名 `@export_c("custom_c_name")`）：

```jenny
@repr(C)
pub struct PacketHeader {
    magic: u32,
    payload_len: u32,
}

// 导出为 C 符号 `jn_parse_header`，使用宿主平台标准 C 调用约定
@export_c("jn_parse_header")
pub fn parse_header(buf: raw u8, len: usize, out_hdr: raw(mut) PacketHeader) -> i32 {
    guard buf != null && out_hdr != null else { return -1 }
    // ...
    return 0
}
```

**编译期硬性门禁（L0 安全公理）**：
1. **签名类型准入（`E0601`）**：`@export_c` 函数的所有参数类型与返回值类型必须满足 §5.1 的 **`FfiSafe(T)`** 谓词。**严禁导出 `String`、`str`、`[]T`、`heap T`、`gc T`、`handle T`、`arena T`、`dyn Trait`**（保证了 `MEMORY.md` 锁定的铁律：动态库边界绝不泄露内部 `HandleTable`、`ArenaTable` 或编译期 `type_id`！）；
2. **错误通道禁令（`E0604`）**：`@export_c` 函数签名严禁携带 `T ! E` 错误通道（外部 C 调用方不理解 Jenny 的 16B 错误通道 ABI），必须通过返回整数状态码、布尔值或 `@repr(C)` 状态结构体向 C 报告错误；
3. **边界故障防火墙自动织入（FFI Fault Firewall）**：编译器在每个 `@export_c` 函数的外层自动包裹一层零成本故障拦截边界——若函数内部（或其调用的深层 Jenny 函数）触发了可恢复故障（如越界、除零、断言失败），在退回 C 调用栈之前立即按配置执行当前隔离域清理并 `abort`（或写入线程局部错误码），**绝不允许跨越外部 C 栈帧执行栈展开**；
4. **符号唯一性（`E0605_DUPLICATE_EXPORT_C_SYMBOL`）**：同一构建产物内所有 `@export_c` 导出的 C 符号名必须全局唯一，且不得与 `libjenny_rt` 的 `__jn_*` 保留前缀冲突。

### 7.2 构建目标产物形态（与 `Tapestry.toml` 解耦）及 C99 源码 / `.h` 头文件自动生成

包的 `Tapestry.toml` 保持平台无关，不绑定具体的编译产物形态；由**构建命令（`jenny build --emit <kind>`）或独立的工程构建配置**指定输出的产物类型：

| 构建产物形态 (`--emit`) | 输出文件（跨平台 / Linux / macOS / Windows） | 适用场景 |
| :--- | :--- | :--- |
| **`"c"`（可移植 C99 源码 + `CMakeLists.txt`，一等公民）** | `<name>.c` + `<name>.h` + 裁剪后的 `jenny_rt` + `CMakeLists.txt` | **复用 CMake 工具链（第一阶段最优解）**：直接交由 CMake 完成跨平台编译链接，或通过 `add_subdirectory` 嵌入现有 C/C++/移动端工程，不重复造跨平台构建轮子 |
| **`"bin"`（可执行文件）** | `<name>` / `<name>.exe` | 含 `pub fn main()` 的独立 Jenny 应用程序（底层可调用 CMake 驱动产出） |
| **`"staticlib"`（C 静态库）** | `lib<name>.a` + `<name>.h` / `<name>.lib` + `<name>.h` | 静态链接嵌入 C/C++/Rust/iOS 宿主工程 |
| **`"cdylib"`（C 动态共享库）** | `lib<name>.so` / `.dylib` / `<name>.dll` + `<name>.h` | 动态加载供 Python (`ctypes`/`cffi`)、Node FFI、C#、Android JNI 调用 |

* **零手写 `.h` 头文件与跨平台符号可见性宏自动生成**：当构建 `"c"`、`"staticlib"` 或 `"cdylib"` 时，编译器根据 `.jni` 蓝图中的 `@repr(C)` 类型与 `@export_c` 函数签名，**自动生成标准 C99/C11 兼容的 `<name>.h` 头文件**（含 `extern "C"` 保护宏、`stdint.h`/`stddef.h`/`stdbool.h` 定宽类型映射、以及自动适配 Windows `__declspec(dllexport)` 与 Unix `visibility("default")` 的 `JENNY_EXPORT` 宏）。

### 7.3 外部 C 宿主调用 Jenny 库时的运行时生命周期（`libjenny_rt` 嵌入协议）

当 C 程序作为 `main()` 宿主调用 Jenny 导出的 `staticlib` / `cdylib` 时，`libjenny_rt` 按以下两级模型运作：
1. **纯计算 / 栈与原生堆函数（零运行时初始化）**：
   * 若导出的 `@export_c` 函数内部仅使用栈、标量、`@repr(C)` 结构体或 `heap T`（推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal` 及并发纤程），则**无需任何运行时初始化即可被任意 C 线程直接并发调用**，与手写 C 函数完全等价；
2. **使用托管域 / 句柄 / 纤程的导出函数（显式生命周期 API + 惰性 TLS 兜底）**：
   * 生成的 `<name>.h` 自动导出标准运行时管理函数：`void jenny_rt_init(void)`、`void jenny_rt_thread_enter(void)`、`void jenny_rt_thread_exit(void)`（触发当前线程域结束七步清理协议，释放该线程的 `ArenaTable` / `HandleTable` / `JnGcHeapDomain`）、`void jenny_rt_shutdown(void)`；
   * 若外部 C 线程未显式调用 `jenny_rt_thread_enter()` 就直接调用了涉及 `gc` / `handle` 的 `@export_c` 函数，运行时通过 OS 原生 TLS 析构钩子（POSIX `pthread_key_create` 析构器 / Windows `FlsAlloc` 回调）在首次访问时惰性初始化线程局部域，并在该 C 线程退出时自动执行域结束七步清理。

### 7.4 远期演进方向：原生 Jenny 动态链接库（`jndylib`）与《标准 Jenny ABI》

* **第一阶段（当前至阶段 4）**：聚焦于 **`--emit c`（C99 + `CMakeLists.txt`）+ `cdylib`（标准 C ABI）**，严格遵守 `E0601` 边界禁令（动态库边界只传 `FfiSafe` 值类型，不跨界泄漏内部句柄与 `type_id`），最快速度实现跨平台工程落地。
* **远期阶段（原生 `jndylib` 插件体系）**：当后期需要支持 Jenny 主程序动态加载另一个独立编译的 Jenny 动态库（跨 `.so`/`.dll` 直接传递 `String`、`Vec<T>`、`T ! E`、`dyn Trait` 甚至 `handle T` / `gc T`）时，将在 C99 值返回模型之上正式制定冻结的 **《标准 Jenny ABI（Standard Jenny ABI）》**，锁定以下 5 项核心契约：
  1. **确定性结构体/枚举布局算法**：固定未标 `@repr(C)` 的普通 `struct` / `enum` 字段对齐重排算法，保证不同版本编译器算出完全一致的字段偏移；
  2. **`T ! E` 错误通道值返回布局**：统一按标准 C 联合体结构 `{ uint8_t is_err; union { T ok; E err; } }` 遵循宿主平台寄存器/栈槽返回规则（无异常栈展开）；
  3. **标准符号修饰规则（Standard Name Mangling）**：基于 `@scope/pkg_name`、主版本号、模块与函数名生成确定性导出符号；
  4. **去中心化的 64 位哈希 `type_id`**：将跨库 `type_id` 定义为 `"@scope/pkg@major::module::TypeName"` 的确定性 64 位哈希（消除单二进制自增 `type_id` 在独立编译动态库间的碰撞）；
  5. **全进程强制动态共享单一 `libjenny_rt.so` / `jenny_rt.dll`**：所有 `jndylib` 与主程序必须动态链接同一份运行时动态库，共享全局唯一的堆分配器与线程局部 `HandleTable` / `ArenaTable` / `JnGcHeapDomain`，从根源上消除跨 DLL 释放内存崩溃与句柄表分裂问题。

---

## 8. 新增诊断码与属性登记预览（[`next/08`](../reference/15_diagnostics_registry.md) & [`next/09`](../reference/16_attributes_registry.md)）

### 8.1 诊断码（`next/08`）

| 诊断码 | 名称 | 触发条件 |
| :--- | :--- | :--- |
| `E0601` | `E0601_NOT_FFI_SAFE` | 在 `import c` 签名、`@export_c` 签名或 `@repr(C)` 类型成员中使用了非 `FfiSafe` 的 Jenny 类型（如 `String`, `[]T`, `gc T`, `handle T` 等） |
| `E0602` | `E0602_EMPTY_REPR_C_STRUCT` | `@repr(C)` 结构体/联合体没有任何字段（C99 未定义空结构体/联合体布局） |
| `E0603` | `E0603_CLOSURE_CAPTURES_IN_EXTERN_C` | 将带有环境捕获的闭包转换为 `@extern("C") fn` 函数指针 |
| `E0604` | `E0604_ERROR_CHANNEL_IN_EXTERN_C` | `@extern("C") fn` 或 `@export_c` 函数签名使用了 Jenny 错误通道 `T ! E` |
| `E0605` | `E0605_DUPLICATE_EXPORT_C_SYMBOL` | 同一构建产物中 `@export_c` 导出的 C 符号名重复或与运行时保留符号冲突 |
| `E0606` | `E0606_INVALID_BITFIELD` | 在非 `@repr(C) struct` 中使用 `: width` 位域、位域基底类型非定宽整数/布尔，或位宽超出 `[0, bitwidth(T)]` |
| `E0607` | `E0607_UNADDRESSED_FIELD_BORROW` | 对 `@repr(C)` 位域字段或 `packed` 非对齐字段取裸指针（`raw.ptr_to`）或作为 `mut` 位置借用跨函数传递 |
| `E0608` | `E0608_INVALID_REPR_ALIGN_OR_PACK` | `@repr(C, align(N) / pack(K))` 或字段 `align(N)` 的参数不是正的 2 的幂，或与自然对齐冲突 |
| `FFI_BOUNDARY_FAULT` | 运行时致命级故障 | `@extern("C")` 回调或 `@export_c` 导出函数内部触发未捕获故障试图跨 C 栈帧传播时立即终止进程 |

### 8.2 属性（`next/09`）

| 属性 | 状态 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@repr` | vnext | StructDecl、UnionDecl | `C`，可选附加 `packed`、`pack(K)`、`align(N)` | surface/02 附录 B、next/06 Part B | C ABI 布局契约：字段默认全 `pub`、仅限 `FfiSafe` 平凡值，支持 `union`、`: width` 位域与 `align(N)`/`packed` |
| `@export_c` | vnext | FnDecl | 可选一个字符串字面量（导出符号名，缺省为函数名） | next/06 Part B | 将 `pub fn` 按宿主平台 C ABI 导出为外部可见符号，并生成 `.h` 声明 |
| `@extern` | vnext | FnDecl | 一个字符串字面量（`"C"`） | next/06 Part B | 声明零捕获函数/回调使用 C 调用约定 |
