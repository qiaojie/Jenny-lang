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

## 6. 反向互操作：Jenny 导出 C ABI（`@export_c`、`staticlib` / `cdylib` 与 `.h` 自动生成）

为了让 Jenny 编写的高可靠核心模块能够无缝嵌入现有 C / C++ / Rust / Python / Go / 移动端宿主工程，Jenny **完整支持向外部导出标准 C ABI**。

### 6.1 `@export_c` 属性与导出函数规则（L0 / L1）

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

### 6.2 构建目标产物形态（与 `Tapestry.toml` 解耦）及 C99 源码 / `.h` 头文件自动生成

包的 `Tapestry.toml` 保持平台无关，不绑定具体的编译产物形态；由**构建命令（`jenny build --emit <kind>`）或独立的工程构建配置**指定输出的产物类型：

| 构建产物形态 (`--emit`) | 输出文件（跨平台 / Linux / macOS / Windows） | 适用场景 |
| :--- | :--- | :--- |
| **`"c"`（可移植 C99 源码 + `CMakeLists.txt`，一等公民）** | `<name>.c` + `<name>.h` + 裁剪后的 `jenny_rt` + `CMakeLists.txt` | **复用 CMake 工具链（第一阶段最优解）**：直接交由 CMake 完成跨平台编译链接，或通过 `add_subdirectory` 嵌入现有 C/C++/移动端工程，不重复造跨平台构建轮子 |
| **`"bin"`（可执行文件）** | `<name>` / `<name>.exe` | 含 `pub fn main()` 的独立 Jenny 应用程序（底层可调用 CMake 驱动产出） |
| **`"staticlib"`（C 静态库）** | `lib<name>.a` + `<name>.h` / `<name>.lib` + `<name>.h` | 静态链接嵌入 C/C++/Rust/iOS 宿主工程 |
| **`"cdylib"`（C 动态共享库）** | `lib<name>.so` / `.dylib` / `<name>.dll` + `<name>.h` | 动态加载供 Python (`ctypes`/`cffi`)、Node FFI、C#、Android JNI 调用 |

* **零手写 `.h` 头文件与跨平台符号可见性宏自动生成**：当构建 `"c"`、`"staticlib"` 或 `"cdylib"` 时，编译器根据 `.jni` 蓝图中的 `@repr(C)` 类型与 `@export_c` 函数签名，**自动生成标准 C99/C11 兼容的 `<name>.h` 头文件**（含 `extern "C"` 保护宏、`stdint.h`/`stddef.h`/`stdbool.h` 定宽类型映射、以及自动适配 Windows `__declspec(dllexport)` 与 Unix `visibility("default")` 的 `JENNY_EXPORT` 宏）。

### 6.3 外部 C 宿主调用 Jenny 库时的运行时生命周期（`libjenny_rt` 嵌入协议）

当 C 程序作为 `main()` 宿主调用 Jenny 导出的 `staticlib` / `cdylib` 时，`libjenny_rt` 按以下两级模型运作：
1. **纯计算 / 栈与原生堆函数（零运行时初始化）**：
   * 若导出的 `@export_c` 函数内部仅使用栈、标量、`@repr(C)` 结构体或 `heap T`（推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal` 及并发纤程），则**无需任何运行时初始化即可被任意 C 线程直接并发调用**，与手写 C 函数完全等价；
2. **使用托管域 / 句柄 / 纤程的导出函数（显式生命周期 API + 惰性 TLS 兜底）**：
   * 生成的 `<name>.h` 自动导出标准运行时管理函数：`void jenny_rt_init(void)`、`void jenny_rt_thread_enter(void)`、`void jenny_rt_thread_exit(void)`（触发当前线程域结束七步清理协议，释放该线程的 `ArenaTable` / `HandleTable` / `JnGcHeapDomain`）、`void jenny_rt_shutdown(void)`；
   * 若外部 C 线程未显式调用 `jenny_rt_thread_enter()` 就直接调用了涉及 `gc` / `handle` 的 `@export_c` 函数，运行时通过 OS 原生 TLS 析构钩子（POSIX `pthread_key_create` 析构器 / Windows `FlsAlloc` 回调）在首次访问时惰性初始化线程局部域，并在该 C 线程退出时自动执行域结束七步清理。

### 6.4 远期演进方向：原生 Jenny 动态链接库（`jndylib`）与《标准 Jenny ABI》

* **第一阶段（当前至阶段 4）**：聚焦于 **`--emit c`（C99 + `CMakeLists.txt`）+ `cdylib`（标准 C ABI）**，严格遵守 `E0601` 边界禁令（动态库边界只传 `FfiSafe` 值类型，不跨界泄漏内部句柄与 `type_id`），最快速度实现跨平台工程落地。
* **远期阶段（原生 `jndylib` 插件体系）**：当后期需要支持 Jenny 主程序动态加载另一个独立编译的 Jenny 动态库（跨 `.so`/`.dll` 直接传递 `String`、`Vec<T>`、`T ! E`、`dyn Trait` 甚至 `handle T` / `gc T`）时，将在 C99 值返回模型之上正式制定冻结的 **《标准 Jenny ABI（Standard Jenny ABI）》**，锁定以下 5 项核心契约：
  1. **确定性结构体/枚举布局算法**：固定未标 `@repr(C)` 的普通 `struct` / `enum` 字段对齐重排算法，保证不同版本编译器算出完全一致的字段偏移；
  2. **`T ! E` 错误通道值返回布局**：统一按标准 C 联合体结构 `{ uint8_t is_err; union { T ok; E err; } }` 遵循宿主平台寄存器/栈槽返回规则（无异常栈展开）；
  3. **标准符号修饰规则（Standard Name Mangling）**：基于 `@scope/pkg_name`、主版本号、模块与函数名生成确定性导出符号；
  4. **去中心化的 64 位哈希 `type_id`**：将跨库 `type_id` 定义为 `"@scope/pkg@major::module::TypeName"` 的确定性 64 位哈希（消除单二进制自增 `type_id` 在独立编译动态库间的碰撞）；
  5. **全进程强制动态共享单一 `libjenny_rt.so` / `jenny_rt.dll`**：所有 `jndylib` 与主程序必须动态链接同一份运行时动态库，共享全局唯一的堆分配器与线程局部 `HandleTable` / `ArenaTable` / `JnGcHeapDomain`，从根源上消除跨 DLL 释放内存崩溃与句柄表分裂问题。

---

## 7. 新增诊断码与属性登记预览（[`next/08`](../next/08_diagnostics_registry.md) & [`next/09`](../next/09_attributes_registry.md)）

### 7.1 诊断码（`next/08`）

| 诊断码 | 名称 | 触发条件 |
| :--- | :--- | :--- |
| `E0601` | `E0601_NOT_FFI_SAFE` | 在 `import c` 签名、`@export_c` 签名或 `@repr(C)` 类型成员中使用了非 `FfiSafe` 的 Jenny 类型（如 `String`, `[]T`, `gc T`, `handle T` 等） |
| `E0602` | `E0602_EMPTY_REPR_C_STRUCT` | `@repr(C)` 结构体没有任何字段（C99 未定义空结构体布局） |
| `E0603` | `E0603_CLOSURE_CAPTURES_IN_EXTERN_C` | 将带有环境捕获的闭包转换为 `@extern("C") fn` 函数指针 |
| `E0604` | `E0604_ERROR_CHANNEL_IN_EXTERN_C` | `@extern("C") fn` 或 `@export_c` 函数签名使用了 Jenny 错误通道 `T ! E` |
| `E0605` | `E0605_DUPLICATE_EXPORT_C_SYMBOL` | 同一构建产物中 `@export_c` 导出的 C 符号名重复或与运行时保留符号冲突 |
| `FFI_BOUNDARY_FAULT` | 运行时致命级故障 | `@extern("C")` 回调或 `@export_c` 导出函数内部触发未捕获故障试图跨 C 栈帧传播时立即终止进程 |

### 7.2 属性（`next/09`）

| 属性 | 状态 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@export_c` | vnext | FnDecl | 可选一个字符串字面量（导出符号名，缺省为函数名） | next/06 Part B | 将 `pub fn` 按宿主平台 C ABI 导出为外部可见符号，并生成 `.h` 声明 |
| `@extern` | vnext | FnDecl | 一个字符串字面量（`"C"`） | next/06 Part B | 声明零捕获函数/回调使用 C 调用约定 |
