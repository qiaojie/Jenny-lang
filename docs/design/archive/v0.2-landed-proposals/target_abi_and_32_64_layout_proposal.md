# 目标平台 32/64 位数据模型与物理布局 ABI 规范提案（Target Data Model & 32/64-bit ABI Specification Proposal）

> **状态（2026-12-09 实施完成）**：§4 单态化 C99 内部调用约定与 32/64 位布局降级（含 `D425` `Q2=A` 修订：`String`/`String?` 收归 `const jn_str_t*`）已随 `M0.2.3` 实施完成，实施单 [`T-20261209-c99-3-diff-exit`](../../../handoff/T-20261209-c99-3-diff-exit.md) 自检通过，待独立验收。下一行是此前的状态记录。 → **已验收（报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**
> **状态**：**§2–§3 已合入 [`R02`](../../specs/reference/02_type_system.md) / [`R04`](../../specs/reference/04_errors_and_effects.md)（v2，2026-11-02，`S2.0`）**；**§4（`v2.2`）已随 [`P-12 v2.1`](./runtime_library_architecture_proposal.md#81-拍板结论2026-12-06)（`P12-Q5`/`Q6`）于 2026-12-06 拍板，冻结为 `M0.2.3` `C99-0` 实施基准**（评审与复核见 [`P-12` 附录 B](./runtime_library_architecture_proposal.md#附录-b独立评审claude-acceptance2026-12-06)、[附录 D](./runtime_library_architecture_proposal.md#附录-dv21-定点复核claude-acceptance2026-12-06)）；`@repr(C)` 细则以已拍板的 [`P-02 v3.2`](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 为准，本文 §3.1 第 2、3 条不再是依据
> **优先级**：**P0（架构底座级）**
> **建议实施阶段**：**§2–§3 已落地；§4 已于 2026-12-06 随 `P-12 v2.1` 拍板冻结，由 `M0.2.3` `C99-0` 落地**
> **关联规范卷**：[`R02`](../../specs/reference/02_type_system.md) §1–§6、[`R03`](../../specs/reference/03_traits_and_generics.md) §2–§3、[`R04`](../../specs/reference/04_errors_and_effects.md) §2、[`R07`](../../specs/reference/07_storage_classes.md)、[`R08`](../../specs/reference/08_ownership_and_borrowing.md) §2.6、[`R09`](../../specs/reference/09_views_and_origin.md) §3.3、[`R11`](../../specs/reference/11_arena_domain.md) §1–§3、[`R12`](../../specs/reference/12_handle_and_runtime_borrow.md) §1–§2

---

## 1. 背景与动机

检视起草基线时的规范（现净版 [`R01`–`R17`](../../specs/README.md)）及已起草的特性提案，规范体系在**物理内存布局与目标平台 ABI** 上曾存在三处结构性缺口：

1. **64 位尺寸硬编码与 32 位目标平台失配**：
   * [`R02`](../../specs/reference/02_type_system.md) §1 定义了随指针字长变化的 `usize` / `isize`（“与指针等宽，专用于内存偏移”），但早期条文在 §2、§3、§6 中曾将指针写死为 `8B`、切片 `[]T` 与 `String`/`str` 写死为 `16B { ptr, len: 62bit, tag: 2bit }`、`Vec<T>` 写死为 `24B`；
   * 在 32 位目标平台（如 `wasm32`、`armv7`、`riscv32`、`i686`）上，指针宽度为 32 位（4B），若缺乏统一的 32/64 位参数化数据模型，编译器前端与 C99 后端无法生成自洽的物理布局。
2. **宿主平台调用约定（Calling Convention）混同**：
   * 早期条文多处直接将“16B 双寄存器传值（常驻 `RAX` + `RDX`）”写进语言级描述；
   * 然而在 **Windows x64 ABI (`LLP64`)** 下，C 编译器对 `> 8B` 的聚合体（如 16B 的 `str`、`String`、`[]T`、`AnyError`）默认采用**调用方栈分配 + 隐藏指针传递**，仅在 **System V AMD64 ABI**（Linux/macOS x86_64）、**ARM64 AAPCS64** 与 **RISC-V LP64** 下才原生拆入两个 64 位寄存器。必须将“语言抽象传值语义”与“目标平台物理调用约定”解耦。
3. **结构体与枚举的字节级对齐/重排算法未形式化**：
   * [`R02`](../../specs/reference/02_type_system.md) §4–§5 早期仅原则性提及“默认允许编译器重排字段消除对齐空洞”与“`enum` 布局为 `{ tag, payload union }`”，缺少确定性的字段重排规则、`sizeof`/`alignof` 计算公式及字节序（Endianness）前提。

### A/B/C 三角取舍
* **A（编码心智负担）**：**零增加**。`isize` / `usize` 正式定义为目标字长条件透明类型别名（64 位下为 `i64` / `u64`，32 位下为 `i32` / `u32`），所有序列的 `.len()` / `.cap()` 与下标验证域统一使用有符号 **`isize`**（配合 `R02 §1` 同符号无损自动拓宽 `i8 → i16 → i32 → i64`），32 位与 64 位代码天然兼容且消除空容器无符号下溢陷阱。
* **B（L0 静态安全公理）**：通过将物理尺寸参数化为目标字长 $P \in \{4, 8\}$，并锁定 8 字节前置头对齐不变量，彻底消除 32 位平台上的位域截断、非对齐访存故障与 DWCAS 宽度失配。
* **C（实现期零成本）**：在 32 位平台上将 `str`/`String`/`[]T`/`dyn Trait`/`AtomicShared<T>` 自然收敛为 **8B（$2P$）**、`Vec<T>`/`SlotBuf<T>` 收敛为 **12B（$3P$）**，使其在 32 位寄存器对（`r0:r1` / `eax:edx`）及 8B 原子指令（`CMPXCHG8B` / `LDREXD`）上获得原生字宽访问（目标值，待实测）。

---

## 2. 目标平台数据模型参数化（$P = 4\text{B}$ vs $P = 8\text{B}$）

### 2.1 目标架构分类与字节序前提（L0）

1. **指针字宽参数 $P$**：设目标平台的指针字节宽度为 $P \in \{4, 8\}$，对应位宽 $W = 8P \in \{32, 64\}$：
   * **64 位目标（$P = 8, W = 64$）**：`x86_64-linux-gnu` (`LP64`)、`x86_64-pc-windows-msvc` (`LLP64`)、`aarch64-*` (`LP64`)、`riscv64gc-*` (`LP64`)；
   * **32 位目标（$P = 4, W = 32$）**：`wasm32-unknown-unknown` / `wasm32-wasi` (`ILP32`)、`armv7a-*` (`ILP32`)、`riscv32imac-*` (`ILP32`)、`i686-*` (`ILP32`)。
2. **小端序（Little-Endian）基准前提**：
   * Jenny v1.0 现行规范的所有目标架构均定义为 **Little-Endian（小端序）**；
   * 字符串位域标志（`tag` / `is_ascii`）、复合错误码 `ErrorCode64` 以及 SIMD 向量通道编号均建立在小端序物理表示之上（大端序平台不在 v1.0 支持范围内）。
3. **最大对齐基准**：
   * 标量类型的自然对齐为其自身字节大小：$\text{alignof}(T) = \text{sizeof}(T)$（其中 `i64` / `u64` / `f64` 在 32 位与 64 位平台下均强制要求 **8 字节对齐**，避免 32 位平台因 4B 对齐导致的跨缓存行原子/浮点访存裂变）。

---

### 2.2 全类型 32 位 vs 64 位物理尺寸与对齐总表（L0）

| 类型族 | 具体类型 | 64 位布局 ($P = 8\text{B}$) | 32 位布局 ($P = 4\text{B}$) | 对齐 ($\text{alignof}$) | 核心布局不变量与跨字长规则 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **平台字长透明别名** | `usize` / `isize` | `8B`（透明别名 `u64` / `i64`） | `4B`（透明别名 `u32` / `i32`） | $P$ (`8B` / `4B`) | 见 [`P-17 §2.2`](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)：`@builtin(target_alias)` 透明类型别名，直接复用目标定宽整数的全部常量、方法与 Trait |
| **单指针与独占/托管引用** | `raw T` / `raw(mut) T`<br>`heap T` / `gc T` / `shared T`<br>`AtomicHeap<T>` / 函数指针 | `8B` ($1P$) | `4B` ($1P$) | $P$ (`8B` / `4B`) | 可空形态（`heap? T` 等）统一以 `0x0` 空位编码 `null`，**零字节膨胀** |
| **切片视图** | `[]T` | `16B` ($2P$)<br>`{ ptr: ptr<T>, meta: usize }` | `8B` ($2P$)<br>`{ ptr: ptr<T>, meta: usize }` | $P$ (`8B` / `4B`) | `meta` 最高 2 位为 `tag = 0b00`；`len` 在 64 位下占低 62 位，32 位下占低 **30 位**（最大元素数 $2^{30}-1 \approx 10.7\times 10^8$），`.len()` 返回 `isize` |
| **字符串三态族** | `literal` / `str` / `String` | `16B` ($2P$)<br>`{ ptr: ptr<u8>, meta: usize }` | `8B` ($2P$)<br>`{ ptr: ptr<u8>, meta: usize }` | $P$ (`8B` / `4B`) | 见 §2.3：高 2 位为 `is_ascii(1b) + is_rc(1b)`；64 位 `len` 占 62 位，**32 位 `len` 占低 30 位（单串上限 `1 GiB`）**，`.len()` 返回 `isize` |
| **动态连续容器** | `Vec<T>` / `SlotBuf<T>` / `StringBuf` | `24B` ($3P$)<br>`{ buf: ptr<T>, len: isize, cap: isize }` | `12B` ($3P$)<br>`{ buf: ptr<T>, len: isize, cap: isize }` | $P$ (`8B` / `4B`) | 见 §2.4：内部字段与**表面方法 `.len()` / `.cap()` 统一为有符号 `isize`**（64 位 `i64`，32 位 `i32`），物理布局与公开 API 100% 同构 |
| **擦除胖引用与闭包** | `dyn Trait` / `mut dyn Trait`<br>`fn(...)` 栈闭包<br>（`borrow T` 布局为实现定义，[`R12`](../../specs/reference/12_handle_and_runtime_borrow.md)） | `16B` ($2P$)<br>`{ data_ptr: 8B, vtable_or_fn: 8B }` | `8B` ($2P$)<br>`{ data_ptr: 4B, vtable_or_fn: 4B }` | $P$ (`8B` / `4B`) | 严格按 $2P$ 缩放，在 32/64 位下均占两个通用寄存器字宽 |
| **双字无锁共享槽** | `AtomicShared<T>` | `16B` ($2P$)<br>`{ ctrl: u64, local: u64 }` | `8B` ($2P$)<br>`{ ctrl: u32, local: u32 }` | $2P$ (`16B` / `8B`) | 64 位用 16B DWCAS（`cmpxchg16b`/`CASP`）；32 位用 **8B 双字 CAS**（`CMPXCHG8B`/`LDREXD`），全局差值 `local_borrow` 为 `u32` |
| **代数句柄** | `handle T` | `8B`（固定）<br>`{ idx: u32, gen: u32 }` | `8B`（固定）<br>`{ idx: u32, gen: u32 }` | `4B` | 与指针字宽无关；`handle T` 内建 `null`（`idx == u32.MAX`），`handle? T` 报 `E0301`；对齐按两个 `u32` 为 4B |
| **Arena 校验胖指针** | `arena T` / `arena('a) T` | `16B`<br>`{ idx: u32, gen: u32, obj: u64 }` | `12B`<br>`{ idx: u32, gen: u32, obj: u32 }` | $P$ (`8B` / `4B`) | 32 位下 `{ idx: u32, gen: u32, obj: u32 }` 紧凑为 `12B`（`arena str` 为 `16B` `{ idx: u32, gen: u32, ptr: u32, len: u32 }`） |
| **同构错误值** | `AnyError` 及具名 `error` | `16B`（固定）<br>`{ code: u64, payload: i64 }` | `16B`（固定）<br>`{ code: u64, payload: i64 }` | `8B` | 见 §2.5：错误码与 Tier-1 8B 标量载荷跨平台恒定 16B；32 位下节点指针 `heap ErrorNode` 零扩展存入 `payload: i64` 低 32 位 |

---

### 2.3 字符串在 32 位与 64 位下的位域与前置头同构规则

结合 [`string_encoding_ascii_tag_and_utf16_proposal.md`](../v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md)，`literal`、`str`、`String` 的第二字 `meta`（位宽 $W \in \{32, 64\}$）定义为：

$$\text{meta} = (\text{is\_ascii} \ll (W - 1)) \;\mid\; (\text{is\_rc} \ll (W - 2)) \;\mid\; \text{byte\_len}$$

* **长度掩码**：$\text{LEN\_MASK}_W = (1 \ll (W - 2)) - 1$（2026-11-02 用户裁定 2 位，与 P-05 一致）：
  * 64 位下（$W = 64$）：`byte_len` 占低 62 位（上限 $2^{62} - 1$）；
  * 32 位下（$W = 32$）：`byte_len` 占低 30 位（上限 $1\,\text{GiB} - 1$）。
* **前置头 `ptr - 8` 的跨平台 8B 恒定不变量**：
  * 无论在 32 位还是 64 位平台上，`.rodata` 静态字面量池与 `0b01` RC 字符串堆块的分配基址均**强制 8 字节对齐**；
  * `ptr - 8` 处恒存放 8 字节前置头 `{ rc: u32, hash_cache: u32 }`（字面量态为 `{ immortal_rc: u32, precomputed_hash: u32 }`）；
  * 因此字符串引用计数增减与哈希读取代码在 32 位与 64 位后端上 **100% 共享同一套偏移量（`ptr - 8` 与 `ptr - 4`）**，零平台条件分支。

---

### 2.4 容器表面 `isize` 长度契约与 `isize`/`usize` 平台透明别名（2026-11-01 协同 P-17 拍板）

1. **`isize` 与 `usize` 定义为目标字长透明类型别名**：
   * 在 `library/builtin/scalars.jni` 中：
     * 64 位目标（$P = 8\text{B}$）下：`pub type isize = i64`、`pub type usize = u64`；
     * 32 位目标（$P = 4\text{B}$）下：`pub type isize = i32`、`pub type usize = u32`；
   * 二者作为透明类型别名，直接继承对应定宽标量的全部关联常量（`isize.MIN`/`MAX`/`BITS`）、内建方法与 Trait，使基础标量原语从 14 个收敛为 **12 个定宽原语**。
2. **内部字段与表面 `.len()` / `.cap()` / 下标 100% 统一为有符号 `isize`**：
   * 将 [`R02`](../../specs/reference/02_type_system.md) `S1-PATCH-1` 的有符号长度契约统一为 **`isize`**：
     * 既完整保留有符号整数防空容器下溢（`0 .. v.len() - 1` 在 `v.len() == 0` 时为合法空区间 `0 .. -1`）的安全公理；
     * 又使 `Vec<T> { data: ptr<T>, len: isize, cap: isize }` 在 64 位下为 `24B`、32 位下自动收敛为 `12B`，且 `v.len() -> isize` / `v.cap() -> isize` 直接读取 `len`/`cap` 字段，在 32 位与 64 位 CPU 上均为原生单寄存器操作；
     * 配合 `R02 §1` 的**同符号无损自动拓宽铁律（`i8 → i16 → i32 → i64`）**，`val n: i64 = v.len()` 与 `v[idx_i32]` 在 32 位与 64 位平台下均无需 `.as<...>()` 即可无损通过。

---

### 2.5 错误 ABI（`16B` 同构错误）在 32 位下的零分歧规则

[`R04`](../../specs/reference/04_errors_and_effects.md) §2 规定所有具名 `error` 与 `AnyError` 均为 `{ code: u64, payload: i64 }`（16B）：
* 在 32 位平台上，**保持 `{ code: u64, payload: i64 }` 16B 不变**。理由：
  1. `ErrorCode64` 是高 32 位类型哈希 + 低 32 位变体哈希的 64 位固定复合码；
  2. Tier-1 错误变体允许打包 `≤ 8B` 的平凡标量载荷（如 `TimedOut(i64)` 或 `SyntaxError { line: i32, col: i32 }`），若在 32 位下缩为 4B 会导致合法的 Tier-1 错误在 32 位目标上编译失败（违反平台可移植性）；
  3. 当变体为节点变体（携带 `heap ErrorNode`）时，32 位下的 4B 指针零扩展为 `u64`/`i64` 存入 `payload` 槽，解包与析构时截断回 32 位指针，跨平台语义完全同构。

---

## 3. 结构体、枚举与可空类型的精确布局算法（L0）

### 3.1 `struct` 字段重排与对齐规则

1. **默认布局：统一重排**（2026-11-02 用户裁定：不要求 `gc` 指针位于对象开头，按对齐排序，由描述符记录位置）。未标注 `@repr` 的 `struct`，字段按下面的键升序排列，算法确定、无随机化，相同源码在任何机器上得到相同偏移：

   $$\text{key}(F_i) = \bigl(\,-\text{alignof}(F_i),\ \text{gcrank}(F_i),\ i\,\bigr)$$

   - **第一键**：对齐度从大到小，消除空洞；
   - **第二键 `gcrank`**：字段类型是直接强指针 `gc T` / `gc? T` 取 `0`，否则取 `1`。同对齐组内直接 `gc` 指针相邻，描述符可以用 `{ 起始偏移, 数量 }` 表示；
   - **第三键**：源码声明序 $i$；
   - 结构体总对齐 $\text{alignof}(S) = \max_i \text{alignof}(F_i)$，总大小向上取整到 $\text{alignof}(S)$ 的整数倍；空结构体大小 `0B`、对齐 `1B`（需要非零地址时最小分配 `1B`）。

   **追踪描述符**：`{ 起始偏移, 数量 }` 只覆盖直接强 `gc` 指针。内联 `struct` 里的 `gc`、`heap` 盒、`Vec<gc T>`、`gc dyn` / `gc fn` 不在这个连续段内，仍按 [`R13` §7](../../specs/reference/13_gc_and_managed_heap.md) 由 `trace_fn` / `detach_fn` 覆盖。描述符的具体格式属实现细节，规范只固定上面的排序键。

   **适用范围与边界**：
   - 元组与枚举变体载荷用同一规则（枚举判别式位置见 §3.2）；定长数组不重排；内建类型的布局由 [`R17`](../../specs/reference/17_builtins_registry.md) 固定，不参与；
   - **重排只改物理偏移，不改语义次序**：构造初始化式求值、字段析构（[`R08` §3.2](../../specs/reference/08_ownership_and_borrowing.md) 声明逆序）、自动合成的 `Eq` / `Ord` / `Hash`、结构化输出一律按**声明序**；
   - **泛型按实例化后的类型计算**：`struct W<T> { n: i64, inner: T }` 在 `T = gc G` 与 `T = i64` 时字段顺序不同。字典传递模式要求出同一结果，`JnTypeDict` 除尺寸、对齐外须能判定“是否直接强 `gc` 指针”（[`R03` §3.2](../../specs/reference/03_traits_and_generics.md) 槽 9 `is_direct_gc`），两种模式布局必须一致；
   - 此规则属于 ABI 口径，改动它会改变 `sizeof` 与跨包布局，按破坏性变更处理；
   - **性能属 L2**：相对声明序的空间与追踪收益是目标值（待实测）。
2. **`@repr(C)` 布局**：
   * 严格按源码声明顺序排列字段，第 $i$ 个字段偏移量 $\text{offset}(F_i) = \text{align\_up}(\text{offset}(F_{i-1}) + \text{sizeof}(F_{i-1}), \text{alignof}(F_i))$；
   * 空结构体在 `@repr(C)` 下报编译错误 `E0602_EMPTY_REPR_C_STRUCT`（因 C99 标准未定义空结构体大小，C 与 C++ 在空结构体上 ABI 不一致）。
3. **`@repr(align(N))` 与 `@repr(packed)`**：
   * `@repr(align(N))`：$N$ 必须为 $2$ 的幂且 $N \ge \max_i \text{alignof}(F_i)$，强制提升结构体对齐度至 $N$；
   * `@repr(packed)`：将结构体对齐度压为 `1B`，消除内部填充空洞；**安全限制（L0）**：禁止对 `@repr(packed)` 结构体的非 1B 对齐字段产生借用绑定或 `mut` 传参（否则在 ARM/RISC-V 上会导致非对齐指针解引用故障），只允许按值读取与按值赋写。

### 3.2 `enum` 与 `T?` 空位优化（Niche Optimization）精确表

1. **普通代数 `enum`（无 `@repr`）**：
   * 若为无载荷枚举（C 风格枚举），判别式 `tag` 宽度取能容纳变体数 $K$ 的最小无符号整数（$K \le 256 \Rightarrow \texttt{u8}$，$K \le 65536 \Rightarrow \texttt{u16}$，否则 $\texttt{u32}$）；
   * 若为带载荷枚举（ADT），布局为 `{ tag: D, pad, payload: union }`（为了減少填充，若 $\text{alignof}(\text{payload}) > \text{sizeof}(D)$，按默认重排规则可将 `payload` 置于偏移 `0`、`tag` 置于末尾或嵌入变体头部空隙）。
2. **`T?`（`Option<T>`）空位编码表（参数化字宽版）**：
   * **指针零值空位（大小 = $1P$，零膨胀）**：`heap? T`、`gc? T`、`shared? T`、`raw? T`、`raw(mut)? T`、函数指针 `fn(...)?`；
   * **胖引用零指针空位（大小 = $2P$，零膨胀）**：`str?`、`literal?`、`String?`（注：2026-10-30 M-S1 删去 SSO 后，`String` 的 `ptr` 恒非空，故 **`String?` 正式升级为以 `ptr == 0x0` 作空位编码，保持 $2P$（64 位 16B / 32 位 8B）零膨胀**，消除旧版 24B 宽带标签开销！）、`[]? T`（可空切片；2026-11-12 P-27 更正：此处原写 `[]T?`，按文法那是元素可空的切片 `[](T?)`，本身就是 $2P$，并非可空切片的空位，`dyn P?` 报 `E0302`；擦除胖指针的可空形式只有 `heap? dyn` / `gc? dyn`）；
   * **句柄全一空位（大小不变，零膨胀）**：`handle(own)? T`（`8B`，`idx == u32.MAX`，见 P-20）、`arena? T` / `arena('a)? T`（`idx == u32.MAX`）；
   * **非法位模式空位（大小不变，零膨胀）**：`bool?`（`1B`，`0x02` 为 `null`）、`char?`（`4B`，`0x110000` 为 `null`，因合法 Unicode 标量值 $\le \text{0x10FFFF}$）、有限 `enum?`（取最大变体序号 + 1 为 `null`）；
   * **满位宽值（带外标签）**：`i8?`..`i64?`、`u8?`..`u64?`、`f32?`/`f64?`、无空位 `struct?`，布局为 `{ val: T, has_val: bool }`（按 $\text{alignof}(T)$ 对齐拓宽）。

---

## 4. 调用约定分层：Jenny 内部 ABI vs 宿主 C ABI

> **`v2.2`（2026-12-06 评审修订）**：本节按独立评审 `B.1` / `B.5 #1` 修订单态化形参三态 C99 映射（改为以 [`R08` §2.6](../../specs/reference/08_ownership_and_borrowing.md) 形参落点表为主键，消除 `<= 2P` 非平凡形参返回视图悬垂）与 `T ! E` 返回结构体平台表述，联动 [`P-12 v2.1`](./runtime_library_architecture_proposal.md) `P12-Q5`/`Q6` 同批复核拍板。

为消除规范中将“语言按值传递语义”与“特定 OS 寄存器分配”混为一谈的问题，并为 `M0.2.3` `C99-0` 代码生成提供 100% 确定性的函数签名映射规则，明确划分两层 ABI：

### 4.1 Jenny 内部调用约定（Jenny Internal C99 Lowering ABI）

1. **语言层不变量与寄存器解耦**：只读借用传参 `x: T`、可变借用 `mut x: T`、所有权移动 `own x: T` 以及返回值 `-> T` 和 `-> T ! E` 的语义由 [`R08`](../../specs/reference/08_ownership_and_borrowing.md) 与 [`R09`](../../specs/reference/09_views_and_origin.md) 定义，**不硬编码特定 CPU 物理寄存器名**。
2. **单态化 C99 形参三态精确映射表（以 [`R08` §2.6](../../specs/reference/08_ownership_and_borrowing.md) 形参落点表为主键，与检查器 [`placeCanEscape`](../../../../compiler/src/verify/borrow_cfg/types.ts) 1:1 同构）**：
   - **落点一：调用方位置（`Place(x)` 允许经返回视图流出函数，[`R09` §3.3](../../specs/reference/09_views_and_origin.md)）**：
     - **可变借用形参 `mut x: T`**（含 `mut self`）：统一映射为非空可写槽位指针 **`T* x`**，原地读写调用方位置（注：栈独占胖指针 `mut dyn Trait` 的 `mut` 在类型内部且自身已持目标地址，按 `$2P$` 胖指针传值）；
     - **默认只读形参 `x: T` 中落点为“调用方位置”者**：
       - **非平凡值与须保址类型**（满足 `UniqueMove(T)` 或 `SharedValue(T)` 的 `struct` / `enum` / 元组 / `String` / `String?` / `Vec<U>` / `SlotBuf<U>` / `InlineBuf<U, N>` / `BumpArena` / 宽带可空包装等，例如 `16B` 的 `struct S { buf: [8]u8, h: heap i64 }` 与 `String`）以及**泛型函数单态化实例中原声明为类型形参或关联类型（`x: T_param` / `self: Self`）的默认只读形参**：**不论 `sizeof(T)` 大小（即使 `sizeof(T) <= 2P`），C99 签名一律映射为只读地址 `const T* x`**（`String` / `String?` 传 `const jn_str_t*`，见 `D425` / `Q2=A`），保证从形参非视图部分派生的视图或 `dyn Trait` 擦除指针（如 `s.buf.as_slice()`、`p -> dyn Show`）锚定调用方实参槽，绝不指向被调方退栈即销毁的局部副本；
       - **`R08 §2.6` 明文规定的两项真堆指针例外**（非泛型声明位）：裸 **`heap U` / `heap? U`** 与裸 **`gc U` / `gc? U`**（含 `heap dyn` / `gc dyn` / `heap fn` / `gc fn`）本身即为指向堆对象的指针或胖指针，直接按 `$1P$` / `$2P$` 值传入（被借对象在堆上地址恒定）。
   - **落点二：被调方副本（非泛型声明位上的默认只读 `TrivialCopy` 值、纯视图及仅含视图与 `TrivialCopy` 字段的记录，`Place(x)` 静态禁止流出函数 `E0207`）**：
     - 当 **`sizeof(T) <= 2P`**（标量、`1P` `raw`/`handle`/`gc(weak)`/C 函数指针、`2P` 视图 `[]T`/`mut []T`/`str`/`literal`/`dyn`/`fn`、`AnyError`、`<= 2P` 的 `TrivialCopy` 结构体/元组/定长数组/`ArenaRef` `16B`）时：C99 签名直接**按值传参 `T x`**（零间接寻址）；
     - 当 **`sizeof(T) > 2P`**（如 `[64]u8`、大型 `TrivialCopy` / `@repr(C)` 结构体、`ArenaSliceRef` `24B`）时：C99 签名映射为只读指针 **`const T* x`**（即 `P12-Q6`：[`R06`](../../specs/reference/06_memory_model_and_axioms.md) `A5` 借用冻结与 [`R13` §8.5](../../specs/reference/13_gc_and_managed_heap.md) `KB` 访问独占保证调用期间源位置绝不被别名改写，对语言层可观察行为与按值副本完全等价，同时省去大结构体栈拷贝）。
   - **落点三：被调方所有（所有权消费形参 `own x: T`，含 `own self`）**：C99 签名映射为按值传参 **`T x`**（`own x: heap U` 移交 `$1P$` 指针；源位置在调用点已静态置 `Moved`，被调函数接管析构责任；超 `2P` 大结构体由宿主 C 编译器按平台 ABI 处理）。
3. **Debug / `@dynamic` 字典传递模式的隐藏前导形参顺序（对齐 [`R03` §3.2–§3.3](../../specs/reference/03_traits_and_generics.md)）**：
   - 存在泛型形参的函数/方法在字典模式下，前导隐藏形参固定按 **`[impl 层在前, 方法层在后]`** 顺序排列：① 每个类型形参 `T_i` 传 `const jn_type_dict_t* __td_Ti`（10 槽描述符）；② `T_i` 的每个 Trait 约束按声明序传 `const void* const* __tw_Ti_Bk`（`JnWitnessDict`）；③ 若 `T_i` 带类型集约束 `<T_i: A | B>`，传候选序号 `uint32_t __ts_Ti`；④ 每个常量泛型形参 `const N: T_c` 传标量 `T_c __const_N`；动态尺寸形参 `T_i` 在 C99 参数位统一擦除为 `void*` / `const void*`。
4. **`T ! E` 结果返回通道 C99 统一布局（100% 同构 [`evalResultLayout`](../../../../compiler/src/sema/type_id.ts)，对齐 [`R04` §2.1](../../specs/reference/04_errors_and_effects.md)）**：
   - 所有 `T ! E` 返回类型统一生成偏移 `0` 为 `uint64_t code`（`0` 表示 `ok`，非 `0` 表示 `ErrorCode64`）的标准 C99 值结构体按值返回，**物理返回传递机制由目标平台宿主 C ABI 决定**（见 §4.2 与 `P12-Q5`）：
     ```c
     // 1) void ! E：直接返回 16B jn_error_t（code == 0 为 ok(void)）
     // 2) sizeof(T) <= 8 && alignof(T) <= 8：固定 16B（align 8B）值结构体（与 jn_error_t 等宽；
     //    在 System V AMD64 / AAPCS64 / LP64D 下拆入双寄存器返回为目标值［待实测］，Windows x64 / i686 cdecl 经隐藏返回槽返回）
     typedef struct { uint64_t code; union { T ok; int64_t err_payload; } u; } jn_res_T_t;
     // 3) sizeof(T) > 8 || alignof(T) > 8：align = max(alignof(T), 8)，size = align_up(align_up(8, align) + max(sizeof(T), 8), align)
     //    同样生成上述按值返回 struct，直接复用宿主 C 编译器原生隐藏返回槽（sret / RVO），且与 sizeof<T ! E>() 逐字节一致！
     ```

### 4.2 宿主 C99 / Native FFI 调用约定（Host C ABI）
* 在 C99 后端生成代码及 `v0.3` [`P-02 v3.2`](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 的 `import c` / `@export_c` / `extern("C") fn` 边界，严格遵循目标三元组（Target Triple）的宿主 C ABI：
  * **Linux / macOS / BSD (`x86_64` System V AMD64 ABI)**：$\le 16\text{B}$ 的双字聚合体（如 `jn_str_t`、`jn_error_t`、`sizeof(T) <= 8` 的 `jn_res_T_t`）由 C 编译器自动分配至双寄存器传参与 `RAX/RDX` 返回；`> 16B` 聚合体自动经隐藏 `RDI` sret 指针原地构造（RVO）；
  * **ARM64 (`AAPCS64`) / RISC-V (`LP64D`)**：$\le 16\text{B}$ 聚合体自动分配至 `X0/X1` 或 `a0/a1` 双寄存器；`> 16B` 经 `X8` 或首参隐藏指针返回；
  * **Windows x64 (`MSVC / Clang-CL LLP64 ABI`)**：宿主 C ABI 对 `> 8B` 聚合体采用调用方栈槽 + 寄存器传址，C99 后端直接输出标准 C 结构体按值返回，同模块/LTO 内联后由 C 编译器自动消解栈槽拷贝；
  * **32 位平台（`wasm32` / `AAPCS32` / `riscv32` / `i686 cdecl`）**：$2P = 8\text{B}$ 的胖指针（如 32 位 `jn_str_t`、`[]T`）装入双 32 位寄存器对返回；固定 `16B` 的 `jn_error_t` 走标准 C 结构体返回。

---

## 5. 规范回填触点清单

- **已随 `S2.0` 合入**：[`R02`](../../specs/reference/02_type_system.md)（§2、§3、§4、§6 字长 $P \in \{4, 8\}$ 参数化、`String?` `2P` 空位优化、字段重排规则）与 [`R04`](../../specs/reference/04_errors_and_effects.md)（§2.1 16B 同构错误与平台返回约定）；
- **随 `P-02 v3.2` 合入**：[`C02`](../../specs/candidate/02_domain_boundary_and_ffi.md)（`→ R18`）`@repr(C)` / `pack` / `align` 布局与空结构体禁令 `E0602`；
- **§4 落地位置**：属 C99 后端内部降级 ABI 规范，随 [`P-12 v2.1`](./runtime_library_architecture_proposal.md) 拍板后直接指导 `M0.2.3` `C99-0` 实现（不改变 `R08 §2.6` 语言层形参落点规则）。
