# 全量语言规范推演 · Step 5：C FFI / Wasm 双后端、包管理（`Spindle`）、极速构建与动态热替换（`Jenny-Dylib`）（分卷 08 / 10 / 12 / 13）纸面推演报告

> **推演方法**：与 Step 1–4 相同，按“场景构造 → 逐语句降级推演 → 跨卷规则碰撞 → 缺陷收敛闭环”四步走。
> **推演基线**：HEAD = `3fca840`。前序报告：Step 1（[`02_03_types_and_control_flow_dry_run.md`](./02_03_types_and_control_flow_dry_run.md)）、Step 2（[`04_05_traits_errors_effects_dry_run.md`](./04_05_traits_errors_effects_dry_run.md)）、Step 3（[`07_concurrency_and_fiber_dry_run.md`](./07_concurrency_and_fiber_dry_run.md)）、Step 4（[`06_09_11_spin_and_contracts_dry_run.md`](./06_09_11_spin_and_contracts_dry_run.md)）。本步与 Step 4 的 S4-GAP-1（哈希覆盖面）、S4-GAP-7（去重键）以及 Step 2 的 S2-GAP-2（错误载荷槽）、Step 3 的 S3-GAP-7（帧位置无关性）耦合最紧，见 §4。
> **覆盖范围**：[分卷 08](../design/specs/08_c_interop_wasm_and_ecosystem.md)（154 行）、[分卷 10](../design/specs/10_fast_compilation_and_anti_bloat.md)（123 行）、[分卷 12](../design/specs/12_package_management_and_module_system.md)（192 行）、[分卷 13](../design/specs/13_dynamic_linking_and_semantic_hotswap.md)（198 行）全量；[形式化规范](../design/specs/JENNY_FORMAL_SPEC_v2.0.md) §1.1、§5.1、§8、§9 Stage 4 / Stage 5。跨卷碰撞查了 [分卷 00](../design/specs/00_index_and_overview.md) 第 26 / 40 / 48 / 67 行、[分卷 01](../design/specs/01_memory_and_ownership.md) §6.4、[分卷 05](../design/specs/05_errors_and_effects.md) §2 / §4、[分卷 06](../design/specs/06_spin_metaprogramming.md) §4 / §5.2 / §6、[分卷 14](../design/specs/14_compiler_architecture_and_design.md) §4.4、[分卷 16](../design/specs/16_immix_gc_and_managed_heap_architecture.md) §1.2 / §2.1。
> **严重度约定**：🔴 致命 / 🟠 高危 / 🟡 中低危，含义同 Step 1。凡规范未写、本报告也不替它裁定的地方，一律标为“**待决问题**”。文中“建议新增诊断码”均为提案，码号待用户裁定。

---

## 0. 核验通过项与旧版残留清扫

| 核验点 | 方法 | 结果 |
| :--- | :--- | :--- |
| `^T` 禁止进入 `@repr(C)` 与 C FFI | 08 §1.3 第 2 条 ↔ 形式化 §9 `E0403` | ✅ 一致 |
| 外部 C 字符串的溯源与深拷贝 | 08 §1.3 第 3 条 ↔ 13 §4.1 第 5 条 ↔ 形式化 §4.3 / §9 `E0207` | ✅ 一致：`CStr` 为视图、溯源 `Temp_ffi ⊆ Locals(f)`；转 `String` / `literal` 一律深拷贝，禁止生成指向外部 `.rodata` 的 `0b00` |
| `E0505` 门禁文本 | 08 §1.1（第 16 行）↔ 12 §6 第 2 条 / 表 ↔ 形式化 §9 第 469 行 | ✅ 规则文本一致：裸 `import c` 只许出现在 `allow_effects = ["Unsafe"]` 授权的封装层（旧示例残留见 S5-GAP-6） |
| `TypeHash32` 的计算来源 | 05 §2（第 59 行）`fnv1a_32("pkg::mod::ErrorName")` | ✅ 回答路线图的提问：按**定义源模块**的全路径计算，`pub import` 重导出不改变它（遗留问题见 S5-GAP-9） |
| 双文件配对与 `pub import` 门面穿透 | 08 §3.1 ↔ 12 §2.1 / §2.3 ↔ 形式化 §1.1 | ✅ 一致；“按符号名直达 `vec.jni`、不打开同目录其他模块”的穿透规则在两卷措辞相同 |
| 禁止构建脚本、代码生成只在 `@spin` 沙箱内 | 12 §3.2 第 1 条 ↔ 10 §1 病灶 4 ↔ 06 §7 | ✅ 一致 |
| 动态库共享 `jenny_rt` 底座、字面量加载期驻留 | 13 §2.2 ↔ 形式化 §8 `literal` 行（`ro_ptr - 8` 为 `0xFFFFFFFF`、`ro_ptr - 4` 为哈希）↔ 13 §4.1 第 2 条 `JnLitHdr (8B)` | ✅ 头部尺寸一致 |
| `TraceFrame` 位域 | 10 §4.2 诊断串 `[fn_sym_id:frame_kind:await_state:line_no]` ↔ 05 §4（第 152 行）↔ 形式化 §8 第 419 行 | ✅ 一致（`await_state` 位宽问题见 S3-GAP-15） |
| 24B SSO 残留 | 全规范检索 `24B SSO` / `24 字节 SSO` | ✅ 0 处（13 §2.2、§4.1 均为 16B） |
| `import c "…"` 直写示例 | 全规范检索 | ⚠️ 00 ×1（第 67 行）、08 ×3（第 10–16 行为否定语境，第 89 行为肯定语境）、12 ×3（均为否定语境），见 S5-GAP-6 |
| `effects [FFI]` | 全规范检索 | ⚠️ 08 ×2（第 26 / 77 行）；`FFI` 不在形式化 §5.1 十一维集合，见 S5-GAP-2 |
| 诊断码段 `E0501`–`E0514` | 12 §6 表 ↔ 12 正文 ↔ 08 / 09 / 00 / 13 / 14 ↔ 形式化 §9 | ❌ 同号异义与悬空码，见 S5-GAP-11 |
| 分卷状态标签 | 10 抬头 / 13 抬头 | ⚠️ 10 仍为 `v1.0-spec`；13 为 `v0.2-draft`，但 `E0511`–`E0514` 已进入形式化 §9 规范性目录 |

---

## 1. 场景一：C FFI 白盒沙箱与内存边界（`E0401`–`E0403`、`E0505`）及 Wasm 双轨映射

### 1.1 场景构造

一个封装 C 解码库的白盒蓝图（形态取自 08 §1.2 的 `std_ffi_c_abi` 示例）与一个调用它的业务模块：

```jenny
// codec/c_dec.jni —— jenny_decl（经 spindle bindgen-c 生成）
module codec::c_dec

@repr(C)
pub union CWord {
    pub raw_u64: u64
    pub buf: *Buffer
    pub name: String
}

@repr(C)
pub struct CFrame {
    pub magic: u32 @bits(4) = 4
    pub payload: [64]u8
}

@extern_c("dec_feed")
pub fn dec_feed(raw_ptr: i64, count: i64) -> i64
    requires raw_ptr > 0
    requires count >= 0
    effects [FFI]

@extern_c("dec_frame_crc")
pub fn dec_frame_crc(frame: CFrame) -> u32
```

```jenny
// app/player.jn
import codec::c_dec::{CWord, CFrame, dec_feed, dec_frame_crc}

pub fn feed_all(data: Vec<u8>, label: String) -> i64
    effects [Unsafe]
{
    val n = dec_feed(data.as_raw_ptr(), data.len())
    val w = CWord { raw_u64: 0x41414141 }
    val forged = w.buf
    val nm = w.name
    return n
}
```

### 1.2 逐语句降级与碰撞

1. **`dec_feed(data.as_raw_ptr(), …)`**：08 §1.3 第 1 条要求传切片 / `*T` 给 C 时显式 `.as_raw_ptr()`（`E0401`）。但 `dec_feed` 的形参类型是 `i64`，08 §1.2 示例 `c_adler32_words(raw_ptr: i64, count: i64)` 也是这样写的。既然形参是普通整数，任何 `i64`（包括 `0x41414141`）都能传进去，`.as_raw_ptr()` 只是可选的写法，`E0401` 无从触发。
2. **副作用标签**：`dec_feed` 声明 `effects [FFI]`，`FFI` 不在形式化 §5.1（第 344 行）的十一维集合；`dec_frame_crc` 什么都没声明。形式化 §9 `E0402_FFI_MISSING_UNSAFE_EFFECT` 要求调用外部 C 函数的一方声明 `effects [Unsafe]`。若 `@extern_c` 包装器自身的 `effects` 才是调用方看到的签名，那么 `dec_frame_crc` 是一个“纯函数”，调用它不需要任何授权。
3. **`.as_raw_ptr()` 的有效期**：`data.as_raw_ptr()` 产出的地址在 `dec_feed` 返回后是否还能被 C 侧保留（回调、异步 I/O、内部缓存），规范没写。若实参是 `String` 的 `0b10` SSO 态（≤ 15B 内联在 16B 值里），地址指向 Jenny 栈帧或 `<Fn>_Frame` 内部，帧被搬迁（S3-GAP-7）或函数返回后即悬垂；若实参是 `Vec`，C 保留指针期间调用方 `push` 扩容同样悬垂。
4. **`CWord { raw_u64: 0x41414141 }` 后读 `w.buf` / `w.name`**：08 §1.2 第 2 条明文“支持……零拷贝跨视图读取，无需像 Rust 那样将所有 `union` 字段读取包裹在冗长的 `unsafe { ... }` 块中”。读 `w.buf` 就是凭空构造一个 `*Buffer`，作用域结束时析构它就是释放任意地址；读 `w.name` 得到一个 `tag`/`ptr` 任意的 `String`。规范对 `union` 成员类型没有任何限制（只有 `E0403` 禁止 `^T`），也没有规定 `union` 本身析构哪个成员。
5. **`dec_frame_crc(frame: CFrame)`**：`CFrame` 为 68 字节。Jenny 的默认只读借用对 > 16B 的值按 `const T*` 传递（形式化 §4 / 14 §4.5 “根据形参模式传 `&receiver`”）；而 C 的按值传结构体在 SysV x86-64 上要在栈上复制一份，在 Win64 上是“调用方复制后传指针”。`@extern_c` 的参数传递约定以哪一方为准，规范没写；两者不一致时 C 侧读到的是错位的栈内容。
6. **`@bits(4)` 位域布局**：08 §1.2 承诺“与 C 编译器完全一致的 1:1 物理字节与比特布局”。C99 位域布局由实现定义（MSVC 与 GCC/Clang 对跨存储单元位域、混合类型位域的打包规则不同），没有说按哪个目标 ABI。08 第 22 行自动织入的不变量写作 `self.field <= (2^N - 1)`，而在 Jenny 中 `^` 是按位异或（14 §4.1 算符表第 179 行 `BitXor`），`2^4 - 1` 的值是 5 而不是 15。

### 1.3 Wasm 双轨映射推演

按 08 §2.2：`^A`（WasmGC）持有 `*B`（线性内存）时，`*B` 以 `i32` 偏移存进 GC 结构体，释放回调登记在宿主 `FinalizationRegistry`；`*A` 持有 `^B` 时，`^B` 存进一张 `table<anyref>`，`*A` 里只放槽位号。

| 情形 | 原生后端（16 / 01 §6.4） | Wasm 后端（08 §2.2） | 差异 |
| :--- | :--- | :--- | :--- |
| `^A → *B → ^A` 跨堆环 | `*B` 作为复合宿主由 `trace_fn` 精确追踪，环整体不可达时被回收（16 §1.2、01 第 225 行） | `^A` 存在 `table<anyref>` 槽里，表项是宿主 GC 的强根，`*B` 不释放槽就永远可达；`*B` 又只在 `^A` 被终结时释放 | **环永不回收** |
| 孤立 `^T`（`root_rc == 0`） | “`O(1)` 当场立即释放”（00 第 56 行 / 16） | 交给浏览器 GC，时机不确定 | 确定性析构语义不一致 |
| `^A` 内 `*B` 的自定义 `drop` | 由 `finalize_fn` 级联执行 | 由 `FinalizationRegistry` 回调执行，宿主规范**不保证**回调一定运行 | `*B.drop()` 可能永不执行（文件句柄、外部资源泄漏） |
| `weak ^T` | `{handle_idx, gen}` 8B（形式化 §8 第 421 行） | 未定义（WasmGC 中无句柄池） | ❓ |
| 术语 | 01 现行术语是 `JnGcHandlePool` / 复合根 | 08 写“模块一定义的 Cross-Heap Root Table” | 01 已无此术语 |

### 1.4 🔴 致命发现：`@repr(C) union` 允许在无 `Unsafe` 的情况下跨视图读取任意成员，且对成员类型毫无限制（S5-GAP-1）

**规范原文**：

> 08 §1.2 第 2 条：“原生支持 `pub union Name { ... }`……支持按指定成员初始化……及零拷贝跨视图读取，无需像 Rust 那样将所有 `union` 字段读取包裹在冗长的 `unsafe { ... }` 块中。”

**问题**：§1.2 第 4 步表明，只要 `union` 里有一个指针类或带析构的成员（`*T`、`String`、`Vec<T>`、`fn`、`dyn`），任何模块不声明 `Unsafe` 就能伪造指针、伪造 `String` 的 `tag`，并在作用域结束时对伪造值执行析构（释放任意地址）。规范也没有规定 `union` 值本身离开作用域时析构哪个成员。这在内存安全上与 `E0401`–`E0403` 想要堵住的口子同级。

**修复建议（S5-PATCH-1）**：08 §1.2 第 2 条与形式化 §3.4 增加两条：

- `union` 的全部成员必须满足 $\text{TrivialCopy}(\tau) \wedge \neg\text{IsPointerLike}(\tau)$（标量、`@repr(C)` 纯标量结构体、定长标量数组）；`union` 自身为 `TrivialCopy`，不参与析构。含指针类成员的 `union` 报建议新增码 `E0404_UNION_NON_TRIVIAL_MEMBER`。
- 若确需在 `union` 中放 C 指针，一律以 `i64` 或 `c_raw` 地址表示，读取后转换为 Jenny 指针必须经过 `effects [Unsafe]` 的显式函数。
- 形式化 §8 增补 `@repr(C) union` 布局行（随 S1-PATCH-8 的 `enum` 布局一并补）。

### 1.5 🟠 发现：FFI 契约函数的副作用标签与指针形参类型不自洽（S5-GAP-2）

1. 08 §1.2 第 3 条与示例用 `effects [FFI]`，形式化 §9 `E0402` 要求 `Unsafe`，十一维集合里没有 `FFI`（与 S2-GAP-5 的 `Mutate` 属同类问题）。
2. `c_sizeof_frame`（08 第 69–71 行）没有 `effects` 子句，按形式化 §5.1 即为纯函数。`@extern_c` 包装器的 `effects` 到底是包装器自报的（可以被白盒蓝图写错），还是编译器根据“调用了外部 C 符号”强制追加的 `Unsafe`，没写。
3. 地址形参写成 `i64`，`.as_raw_ptr()` 就失去了意义（§1.2 第 1 步）。15 的 PAL 原语也是同一写法（见 Step 6 S6-GAP-6）。

**修复建议（S5-PATCH-2）**：08 §1.2 第 3 条改为“`@extern_c` 函数的 `effects` 强制包含 `Unsafe`，书写时可省略、但 `spindle audit` 画像必须显示”；`FFI` 改为 `Unsafe`；地址形参必须声明为 `c_raw<T>` 或 `*c_raw<T>` 类型，`.as_raw_ptr()` 是从 Jenny 指针 / 切片得到该类型的唯一途径，`i64 → c_raw<T>` 的转换只能在 `Unsafe` 函数内进行。

### 1.6 🟠 发现：`.as_raw_ptr()` 的结果类型、有效期与保活规则缺失（S5-GAP-3）

08 §1.3 只规定“必须显式调用”，以下全部未定义：

| 问题 | 例子 | 风险 |
| :--- | :--- | :--- |
| 结果类型 | 08 §4.2 JSON 写“期望 `*c_raw<u8>`”，示例实参却是 `i64` | 类型系统无法跟踪 |
| 有效期上限 | C 侧在调用返回后保留指针（回调登记、异步 DMA） | 悬垂；规范只对 `CStr` 规定了 `Temp_ffi` 溯源，对出方向指针什么都没规定 |
| SSO 内联字节 | `label.as_raw_ptr()`，`label` 为 `0b10` 态 | 地址指向栈值内部；跨 `.await` 时帧被搬迁（S3-GAP-7） |
| 源容器冻结 | C 持有 `Vec` 的缓冲期间调用方 `push` | 扩容后悬垂；`E0202` 只冻结 Jenny 视图，不覆盖裸地址 |
| `*in(local)` / Arena 指针 | `arena_buf.as_raw_ptr()` | `arena.reset()` 后悬垂 |

**修复建议（S5-PATCH-3）**：在 08 §1.3 增补“裸指针借出律”：`.as_raw_ptr()` 的结果视为一个溯源为 `Origin(源)` 的视图，生命期不超过所在调用表达式（与 `CStr` 对称）；C 侧需要跨调用保留时，必须移交 `own *T`（由 C 侧负责回调释放）或使用 `Shared<T, Mode>`；`0b10` 态 `String` 调用 `.as_raw_ptr()` 时先物化到调用帧的临时缓冲；源容器在 `Live(raw)` 内冻结（复用 `E0202`）。

### 1.7 🟠 发现：`@extern_c` 结构体按值传参的 C ABI 与 Jenny 借用 ABI 冲突，位域布局不指定目标 ABI（S5-GAP-4）

见 §1.2 第 5、6 步。**修复建议（S5-PATCH-4）**：08 §1.2 增补“`@extern_c` 调用约定”：`@extern_c` 函数的形参一律按目标平台 C ABI 传递（编译器在包装器内把 Jenny 借用实参复制为 C 按值实参），不适用 Jenny 的 > 16B 借用传址规则；`@repr(C)` 位域布局声明为“与目标三元组的系统 C 编译器一致”，并要求 `spindle bindgen-c` 生成 `_Static_assert(offsetof / sizeof)` 校验；不变量中的 `2^N - 1` 改写为 `(1 << N) - 1`。

### 1.8 🟠 发现：Wasm 后端的 `table<anyref>` 根表使跨堆环不可回收，终结回调不保证执行，`weak ^T` 未定义（S5-GAP-5）

见 §1.3。08 §2.2 末句宣称“Native 与 Wasm 在语言语义层实现了 100% 零感知大一统”（该句中还混有一段日文“これにより”），但跨堆环回收、确定性析构和弱引用三处语义在两个后端上不同。另外 14 §6 把“WasmGC 后端”列为 Phase C5 的未来交付物，与 08 的“已定稿”措辞不一致。

**修复建议（S5-PATCH-5）**：08 §2.2 改为“Wasm 后端语义差异表”：（1）`*A` 持有 `^B` 的槽位不作为强根，而是在线性内存侧维护与原生后端同构的复合根链表，由宿主 GC 的追踪回调（或 Jenny 自带的 mark 阶段）遍历；若宿主不支持，则明确写出“跨堆环在 Wasm 后端泄漏”的限制；（2）声明 `^T` 在 Wasm 后端只有“最终释放”语义，凡要求确定性释放的资源不得放进 `^T`（与 `E0213` 的思路一致）；（3）给出 `weak ^T` 在 WasmGC 下的实现（例如基于 `WeakRef`）或声明不支持；（4）删去日文残句，统一使用 01 的现行术语。

### 1.9 🟡 发现：旧示例与文档级不一致（S5-GAP-6）

- 00 第 40 行“内置 `libclang` 零胶水 `import c`”、第 67 行 `import c "samplerate.h" as libsr`（业务模块，未见 `allow_effects` 授权）、08 第 89 行“`import c` 引入的音视频解码器……可直接零拷贝读写”，与 08 §1.1 / `E0505` 的门禁相反（路线图点名要求清理）。
- 08 §4.2 的 `--ai-json` 示例写 `"error_code": "E0402_IMPLICIT_RAW_PTR"`，而形式化 §9 中 `E0402` 是 `FFI_MISSING_UNSAFE_EFFECT`，“隐式裸指针”是 `E0401`；JSON 字段 `{error_code, file, line, column, message, deterministic_quick_fix}` 与形式化 §9 第 428 行的 schema `{ code, line, token, message, fix_recipe }` 不同。
- 08 §1.2 `@bits(N)` “或 `: N`”的替代写法与类型标注的冒号冲突（`pub version: u32 : 4`）。
- 08 §4.1 `Tapestry.toml` 可选 `gc_strategy = "immix" | "rc"`，00 第 26 行“可插拔 Immix GC / ARC”；01 第 325 行明确“避免迫使开发者在 `rc` 与 `gc` 之间做二选一……无 `^in(rc)` / `^in(gc)` 之分”。

**建议**：00 示例改为 `import codec::c_dec`；08 第 89 行改为“经白盒蓝图引入的 C 库”；JSON 示例改为形式化 schema 与 `E0401`；删除 `: N` 写法；删除 `gc_strategy` 与“ARC”表述。

---

## 2. 场景二：`pub import` 门面穿透、`std.jnast` 归档、`--debug-info=none` 与极速增量构建

### 2.1 场景构造

工作区里有两个项目 P、Q 共享 10 §5.2 的全局缓存池；依赖链为 `app → net::packet → std::collections`：

```jenny
// std/collections/mod.jni —— jenny_decl（门面）
module std::collections

pub import std::collections::vec::{Vec, VecError}
```

```jenny
// std/collections/vec.jni —— jenny_decl（节选）
module std::collections::vec

pub error VecError {
    OutOfCapacity,
}

impl<T> Vec<T> {
    pub fn push(mut self, own item: T) -> void ! VecError
        effects [AllocNative]
        ensures self.len() == old(self.len()) + 1
}
```

```jenny
// app/main.jn
import std::collections::{Vec, VecError}

pub fn fill(mut v: Vec<i64>, n: i64) -> void ! VecError
    effects [AllocNative]
{
    for i in 0..n {
        v.push(i)?
    }
    return
}
```

项目 P 用 `jenny build --release`、Q 用 `jenny build --release --symbol-salt=k1 --debug-info=none`，Q 的 `Tapestry.toml` 还打开了 06 §5.2 L1 `[profile.mem-audit] global_aspects`。

### 2.2 逐步推演

1. **`TypeHash32(VecError)`**：按 05 §2（第 59 行）为 `fnv1a_32("std::collections::vec::VecError")`，与调用方写的是 `std::collections::{VecError}` 还是 `std::collections::vec::{VecError}` 无关。路线图的提问由此得到回答：**按定义源模块计算**。
2. **Release 单态化**：`Vec<i64>.push` 是泛型方法。10 §3.2 规定 Release 下“针对所有值类型与 `*T` 实例生成专用机器码”并做“跨模块 LTO 内联”。`push` 的函数体在 `vec.jn` 里，`Vec<i64>.push` 的实例代码因而生成在**下游**（`app` 或 `net::packet`）的目标单元中。
3. **上游实现补丁**：`vec.jn` 修复了 `push` 的扩容 bug，`vec.jni` 不变 → `ABI_Hash` 不变 → 按 10 §2“极速重编定理”与 12 §2.3 第 4 条，下游“100% 零重编”，只重新链接 `vec.o`。但 `Vec<i64>.push` 的旧实例仍躺在 `app.o` 里：**修复没有生效**。12 §4.1 的 `IMPL_PATCH` “只需拉取该单个模块的 `.jn`（或 `.o`）……即可直接替换链接”同样只换掉了非泛型部分。若补丁同时改变了 `Vec` 的内部不变量（例如扩容策略影响 `cap` 与 `len` 的关系），旧实例与新非泛型代码共存，结果未定义。
4. **`@spin` 产物**：同理，`format_with__spin_…` 等展开实例生成在调用方（06 §4；13 §2.1 第 2 条“编译器在调用方侧……展开”），上游模板补丁不会触发下游重编（S4-GAP-1）。
5. **缓存命中**：10 §5 第 1 条的缓存键为“`(编译器版本, 目标平台, .jni 蓝图哈希, .jn 函数 AST 哈希)`”。P 与 Q 编译 `std::collections::vec` 时这四项完全相同，但：
   - Q 的 `--symbol-salt=k1` 改变了“内部模块”的 `TypeHash32`（10 §4.2 第 2 条），`if err is VecError` 比较的常量不同；
   - Q 的 `--debug-info=none` 剔除了 `__jn_error_registry` 中的明文名，P 的产物带明文名；
   - Q 的 L1 全局切面会织入**依赖包**（06 §5.2 L1“含第三方库”），P 没有；
   - P、Q 的 Debug / Release、`@dynamic` 字典模式与单态化模式产物不同。
   10 §5 第 2 条“机器上多个 Jenny 项目引入相同版本的 `std`……直接共享全局缓存池中的已编译产物”，于是 Q 可能拿到 P 编出的 `vec.o`：错误码不加盐、没有切面、带明文符号。`if err is VecError` 在 Q 的代码里与 `vec.o` 产出的错误码比较，结果为假，错误被当成“其他错误”向上传播。
6. **`--debug-info=none` 的“零运行期行为退化”**：10 §4.2 第 1 条宣称剔除模块名、函数名、结构体名、错误变体名后“所有错误分支……100% 原样正常工作”。但：
   - 06 §6 的反射切面生成 `FieldInfo { name: … }`，`@apply(json_serializable)` 之类模板按字段名序列化；
   - 05 的 `err.format()` / `FmtInto` 合成实现输出错误变体名，这是程序可见的输出，不只是诊断信息。
   哪些字符串属于“调试符号”要剔除、哪些属于“程序数据”要保留，没写。剔除则序列化结果和用户可见消息变了（行为退化）；保留则 `strings` 仍能看到全部字段名（防逆向目标落空）。

### 2.3 🔴 致命发现：“极速重编定理”对泛型实例、跨模块内联与 `@spin` 产物不成立，实现补丁与模块级热替换会留下陈旧代码（S5-GAP-7）

**规范原文**：

> 10 §2 第 1 条：“**极速重编定理**：只要 `parser.jni` 的形式化 ```` ```jenny ```` 块哈希值未发生变化，无论 AI 如何修改或重构 `parser.jn` 的函数体实现，**下游的 `compiler.jn` 完全不需要重新执行类型检查或重新生成机器码**”。
> 10 §2 第 2 条：“**非泛型函数**严禁隐式跨模块源码级泄漏”。（反过来说，泛型函数体会跨模块泄漏。）
> 10 §3.2：Release“开启静态单态化（Monomorphization）+ 跨模块 LTO 内联”。
> 12 §4.1 第 1 条：`IMPL_PATCH` 下游“无需整包升级或重新编译任何代码，只需拉取该单个模块的 `.jn`（或 `.o`）……即可直接替换链接”。

**问题**：§2.2 第 2–4 步表明，下游目标单元里实际含有三类上游 `.jn` 代码：泛型实例、LTO 内联体、`@spin` 展开体。它们随上游 `.jn` 变化而变化，却不受 `ABI_Hash` 约束。10 自己在第 2 条已经承认泛型体会泄漏，但定理没有为它设例外。结果是修复不生效、新旧实现混用，严重时不变量被破坏。

**修复建议（S5-PATCH-7）**：

- 10 §2 第 1 条把定理限定为：“对**非泛型、非内联、非 `@spin` 产物**的下游代码成立”；对其余三类，下游依赖**上游实现哈希**（00 第 48 行所说 `Tapestry.lock` 双哈希中的 `jn_impl_hash`，12 正文未定义其粒度）中**对应函数**的 AST 哈希，变化时只重编受影响的实例。
- 12 §4.1 `IMPL_PATCH` 的“单模块热替换”增加前提：补丁不涉及任何被下游实例化 / 内联的函数体，否则降级为“下游增量重编”；`spindle semver-check` 负责判定。
- 与 S4-PATCH-1（哈希覆盖展开后公开面）一起定稿。

### 2.4 🔴 致命发现：内容寻址缓存键缺少决定产物内容的维度，又在项目之间共享（S5-GAP-8）

**规范原文**：

> 10 §5 第 1 条：“编译缓存以 `(编译器版本, 目标平台, .jni 蓝图哈希, .jn 函数 AST 哈希)` 为键值存入高性能本地 CAS 存储池”。
> 10 §5 第 2 条：“机器上多个 Jenny 项目引入相同版本的 `std` 或社区 `spindle` 包时，直接共享全局缓存池中的已编译产物”。

**问题**：§2.2 第 5 步列出的维度（构建模式与泛型策略、`--symbol-salt`、`--debug-info` 等级、L1 全局切面集合、被内联 / 实例化的依赖函数的实现哈希、`@spin` 模板版本、`allow_effects` 引起的织入差异）都会改变产物内容，却都不在键里。缓存命中后不会有任何报错，项目之间悄悄混用产物，后果从“错误分支走错”（加盐不一致）到 ABI 不一致（字典模式与单态化模式混链）都有可能。

**修复建议（S5-PATCH-8）**：10 §5 第 1 条把键改为 `(编译器版本, 目标三元组, 构建配置指纹, .jni 哈希, .jn 函数 AST 哈希, 依赖实现哈希闭包, 切面集合指纹, 模板版本集合)`，其中“构建配置指纹”至少覆盖 `--release` / `--debug`、`@dynamic` 策略、`--symbol-salt` 的哈希、`--debug-info` 等级、`gc` 与 Wasm 目标变体；10 §5 第 2 条的跨项目共享只对“构建配置指纹相同”的产物生效。

### 2.5 🟠 发现：`TypeHash32` 虽按定义源计算，但加盐范围、类型迁移、多实现提供方与碰撞处理都未定义（S5-GAP-9）

1. **加盐范围**：10 §4.2 第 2 条说开启 `--symbol-salt` 后“内部模块的 `TypeHash32` 与 `VariantHash32` 自动混入构建专属密钥盐值”。“内部模块”指本包、本工作区还是全部依赖？预编译的 `lib/std.jnast`、13 的 `std.dll` 都是另一套构建产物；盐不一致时跨边界 `if err is X` 一律为假。
2. **类型迁移**：把 `VecError` 从 `vec` 挪到 `vec_core` 并在门面继续 `pub import`，源码层对调用方完全透明，`TypeHash32` 却变了。持久化 / 跨进程传递的错误码、13 的动态库边界都会失配，而 13 §3.2 的四维握手不检查错误码。
3. **多实现提供方**：12 §5 第 1 条允许多个包为同一个 `.jni` 契约提供 `.jn` 实现。`fnv1a_32("pkg::mod::ErrorName")` 中的 `pkg` 是契约包还是提供方包？若是后者，“共享恒定的 `.jni` 契约哈希即可跨实现版本无缝传递类型”就不成立。
4. **两种类型指纹**：形式化 §8 第 414 行 `dyn` 的 `VTable.type_id` 为 `[PkgHash32 | TypeHash32]`，与错误码的 `TypeHash32` 是否同一函数、`PkgHash32` 如何计算，没写。
5. **碰撞**：32 位指纹在大型依赖图上会碰撞；规范没有要求链接期检测。

**修复建议（S5-PATCH-9）**：05 §2 增补“类型指纹律”：`TypeHash32 = fnv1a_32(定义契约包名 :: 模块路径 :: 类型名)`，契约包而非提供方；门面迁移时允许 `@type_alias_hash("旧路径")` 保持旧指纹；`--symbol-salt` 只作用于**本包**且产物的盐指纹写入 `Tapestry.lock` 与动态库清单，跨盐链接报错；链接期对全部 `TypeHash32 | VariantHash32` 做碰撞检测；形式化 §8 写明 `PkgHash32` 与 `TypeHash32` 的定义。

### 2.6 🟠 发现：`--debug-info=none` 剔除范围未定义，“零运行期行为退化”与反射 / 序列化 / 错误格式化冲突（S5-GAP-10）

见 §2.2 第 6 步。**修复建议（S5-PATCH-10）**：10 §4.2 把字符串分为两类：调试符号（模块名、函数名、源文件路径、`__jn_fn_symtab`）与程序数据（反射字段名、错误变体的 `Display` 文本、用户显式写的字面量）。`none` 只剔除前者；程序数据的保留与否由显式注解 `@obfuscate_names` 控制，并在文档中说明这会改变序列化输出。同时把“零运行期行为退化”限定为“不影响错误码比较与控制流”。

### 2.7 🟠 发现：`E05xx` 诊断码同号异义、悬空与目录缺失（S5-GAP-11）

| 码号 | 出处与含义 | 冲突 |
| :--- | :--- | :--- |
| `E0501` | 12 §2.3 第 1 条 `E0501_WILDCARD_IMPORT_FORBIDDEN`；12 §6 表 `E0501_UNPAIRED_MODULE`；形式化 §9 第 466 行把两者合成一条 | 同一分卷内两个名字 |
| `E0504` | 12 §6 表 `E0504_UNEXPORTED_MODULE`；12 §4.1 第 3 条 `E0504_CONTRACT_SEMVER_BREAK`；08 §3.2 / 09 §1.2 用作 `pkg` 可见性越界；00 第 48 行写作 `semver-check` 码 | **四种含义**；形式化 §9 目录里**没有** `E0504` |
| `E0506`–`E0509` | 12 §6 表给出完整名字，`E0509_SEMVER_BEHAVIORAL_REGRESSION` 定义为“候选 `.jn` 补丁……违反原 `.jni` 契约或 `@example` 差分验证” | 形式化 §9 只有“行为退化”四字（S2-GAP-10）；12 的定义可用于闭合 S2-GAP-10 的命名部分，判定规则仍缺 |
| `E0402` | 08 §4.2 JSON 写作 `E0402_IMPLICIT_RAW_PTR` | 与形式化 `E0401` / `E0402` 错位（S5-GAP-6） |
| `pub mod` | 12 §6 `E0504` 的修复建议要求在 `pkg.jni` 中 `pub mod` 导出模块 | `mod` 不是关键字，`jenny_decl` 允许清单里也没有它（S4-GAP-13） |

**修复建议（S5-PATCH-11）**：以形式化 §9 为唯一码表，按“一码一义”重排：`E0501_WILDCARD_IMPORT_FORBIDDEN`、新增 `E0515_UNPAIRED_MODULE`；`E0504` 只保留 `UNEXPORTED_MODULE`（含 `pkg` 越界），`semver-check` 的总括破坏统一引用 `E0506`–`E0509`；把 12 §6 表并入形式化 §9；`pub mod` 改为在 `pkg.jni` 中 `pub import` 子模块，或把 `mod` 加入关键字与文法。

### 2.8 🟡 发现：文档级不一致（S5-GAP-12）

- 10 §2 第 1 条说哈希取“形式化 ```` ```jenny ```` 块”，现行围栏名是 `jenny_decl`（形式化 §1.1 允许“向下兼容单一 ```` ```jenny ```` 块”，但 10 应写现行名）。
- 10 §4.4 第 4 条把 Debug 字典参数写作 `__vtable_T: *TypeDesc`；`*T` 在 Jenny 中是独占拥有指针，用来表示借用的静态描述符不合适（与 S2-GAP-6 的描述符定义一起修订）。
- 10 §3.1 / §1 用 `Array<^User>`、`Map<String, ^Session>`；标准库命名为 `Vec` / `HashMap`（12 §2.2）。
- 12 §5 第 3 条一方面说发布包“不携带散落的 `.jn` 源码”，一方面说 `.jnast` 与 `.jn` “构成严格双射”、可“1:1 无损反编译”；13 §2.1 又把“无需分发 `.jn` 源码”列为闭源友好的卖点。对闭源发布而言，`.jnast` 等同于源码，应当如实说明。
- 10 抬头状态为 `v1.0-spec`。

---

## 3. 场景三：`Jenny-Dylib` 五步原子热替换与 Immix GC / `Shared<T, Mode>` 协同

### 3.1 场景构造

宿主 `app.exe` 动态加载插件 `plugin_v1.dll`，插件导出：

```jenny
// plugin/shape.jni —— jenny_decl
module plugin::shape

pub error ShapeError {
    Degenerate,
}

pub trait Area {
    fn area(self) -> f64
}

pub struct Poly {
    pub pts: Vec<f64>
}

pub fn make_poly(n: i64) -> ^Poly ! ShapeError
    effects [AllocGC, AllocNative]

pub fn make_scorer(bias: f64) -> *fn(f64) -> f64
    effects [AllocNative]
```

宿主在加载 v1 后做了这几件事：把 `make_poly(8)?` 返回的 `^Poly` 挂进自己的 `^Scene` 图；把 `make_scorer(0.5)` 返回的 `*fn` 存进一个 `Vec<*fn(f64) -> f64>`；把一个 `*dyn Area` 存进 `Shared<Registry, Mutex>`；捕获过一次 `ShapeError.Degenerate`，它的 `ErrorTrace` 还挂在一个日志队列里。随后执行 13 §4.2 的五步热替换，换成 `plugin_v2.dll`。

### 3.2 逐步推演

| 存量对象 | 内含的代码 / 元数据指针 | 13 是否覆盖 | Step 5 卸载 v1 之后 |
| :--- | :--- | :--- | :--- |
| `^Poly`（宿主图中） | `JnGcHeader.type_idx: u16` → `g_jn_gc_type_table[type_idx]` 中的 `trace_fn` / `finalize_fn`（16 第 175 行：“指向编译器生成的静态类型描述符表”；14 §4.4：`raii_weaver` 为每个含 `^T` 的类型合成 `JnGcTypeDesc { trace_fn, finalize_fn }`） | ❌ 未提及 | 下次 GC 追踪或终结 `^Poly` 时跳进已卸载的 `.text` |
| 同上 | `type_idx` 本身：宿主与插件**各自**由编译器生成静态表，两张表的下标都从 0 起 | ❌ | 插件对象的 `type_idx = 3` 在宿主表里指向另一个类型 → 错误的 `trace_fn` 遍历错误的字段 |
| `*fn(f64) -> f64` | 形式化 §8 第 415 行：`call_fn: *code`、`drop_fn: *code` 直接存代码地址 | ❌（`E0514` 只禁止“返回裸函数指针”，闭包不在其列） | 调用或析构时跳进已卸载代码 |
| `*dyn Area` | 形式化 §8 第 414 行：`vtable_ptr: *const VTable`，VTable 含 `drop_fn` 与方法指针 | ⚠️ 13 §4.1 第 4 条声称 `dyn Trait` “统一指向……导入函数槽表”，与 §8 的裸 `vtable_ptr` 矛盾 | 若按 §8：悬垂 |
| 挂起中的 `ErrorTrace` | `TraceFrame.fn_sym_id` 是 v1 `__jn_fn_symtab` 的下标；Tier-2 载荷的格式化 / 析构钩子在 v1 的 `__jn_error_registry` | ⚠️ 13 §4.1 第 4 条只说格式化 / 析构钩子走槽表 | `format_with_trace` 查不到 v1 的符号表；`fn_sym_id` 与宿主的下标空间冲突 |
| Debug 字典描述符 | `__vtable_T: *TypeDesc`（10 §4.4）指向 v1 `.rodata` | ❌ | 悬垂 |

13 §4.2 Step 4–5 用 `in_flight_calls == 0` 作为卸载条件，它统计的是**正在执行的调用**，而不是**仍然存活、其元数据指向 v1 的对象**。上表每一行在 `in_flight_calls == 0` 时都可能存在。

再看握手（13 §3.2）：假定 v2 在 `ShapeError` 里新增变体 `TooLarge`，在 `trait Area` 里新增方法 `perimeter`，并把 `Poly` 的不变量从 `self.pts.len() >= 6` 放宽为 `>= 0`。四维检查是：结构体 / 枚举布局哈希、`effects` 子集、`requires` 未收紧、`ensures` 未削弱。

- `ShapeError` 是 16B 错误值，新增变体不改变布局 → 通过；宿主中对 `ShapeError` 的穷尽 `match` 按旧变体集编译，收到 `TooLarge` 时没有对应分支。
- `trait Area` 新增方法改变 VTable 布局；VTable 不在“`struct` / `enum` / `union`”之列 → 通过；宿主持有的 v1 `*dyn Area` 与 v2 的 VTable 槽位次序可能错位。
- `invariant` 不在四维之内 → 通过；而 12 §4.1 第 3 条把“削弱 `invariant` 保证”列为 `CONTRACT_BREAKING`。

### 3.3 🔴 致命发现：热替换的“代码 / 元数据指针清单”不完整，`g_jn_gc_type_table` 的下标空间与函数指针都没有跨动态库协议（S5-GAP-13）

**规范原文**：

> 13 §4.2 Step 5：“一旦 `v1.in_flight_calls == 0`……直接调用 `dlclose` / `FreeLibrary` 立即释放 `plugin_v1.dll` 的代码段与只读数据段，实现 **100% 确定性零泄漏卸载**！”
> 13 §4.1 第 4 条：“跨可热卸载动态库边界暴露的回调、`dyn Trait` 或 `__jn_error_registry` 格式化/析构钩子，统一指向宿主/`jenny_rt.dll` 维护的**导入函数槽表（`__jn_dylib_slots`）**，而非裸露的 `.text` 绝对地址。”
> 16 第 175 行：“`uint16_t type_idx; /* 指向编译器生成的静态类型描述符表 g_jn_gc_type_table[type_idx] */`”。
> 形式化 §8 第 414–415 行：`dyn` 的 `vtable_ptr: *const VTable`；`*fn` 的 `call_fn: *code`、`drop_fn: *code`。

**问题**：13 §4.1 只论证了视图、字面量、纯值结构体三类不会悬垂，对托管对象的类型描述符、闭包代码指针、VTable 的论证与形式化 §8 的布局矛盾，对 `g_jn_gc_type_table` 完全没有提及。§3.2 的推演表明：（1）插件与宿主的 `type_idx` 下标空间冲突，加载后第一次 GC 就可能用错误的 `trace_fn`；（2）卸载后任何存活的插件 `^T`、闭包、`dyn` 对象都持有指向已卸载代码的指针。`in_flight_calls` 计数无法发现这些引用。这是内存安全问题，而且正是 13 §1.2 批评 .NET ALC 的“对象头隐式持有动态库 `MethodTable*`”的同构问题，只是 Jenny 的版本不是泄漏而是悬垂。

**修复建议（S5-PATCH-13）**：

- 16 §2 与 13 §2.2 增补“类型表注册协议”：`g_jn_gc_type_table` 由 `jenny_rt.dll` 持有，动态库在 `dylib::load` 握手阶段注册自己的 `JnGcTypeDesc` 并获得**进程级** `type_idx`，库内代码通过加载期重定位（与 `__jn_dylib_lit_table` 同法）使用它；`u16` 上限写明并在溢出时拒绝加载。
- 13 §4.2 把卸载条件改为“`in_flight_calls == 0` **且** 该库注册的全部 `type_idx` 的存活对象计数为 0 **且** 该库签发的闭包 / VTable 句柄计数为 0”；不满足时 v1 进入“退役但驻留”状态，或执行一次针对该库类型的定向 GC 后再判定。
- 形式化 §8 第 414–415 行增加注记：跨可卸载库边界的 `dyn` 与 `*fn` 使用槽表句柄形态（`vtable_slot: u32`、`call_slot: u32`），并给出布局；或者规定可卸载库不得向宿主返回 `*fn` / `dyn`（把 `E0514` 扩展到闭包与 `dyn`）。
- `TraceFrame.fn_sym_id` 改为 `[lib_id:8 | local_id:24]`，或在热替换时把 v1 符号表迁入 `jenny_rt` 常驻区。

### 3.4 🔴 致命发现：Level 2 运行期握手的维度不完备，缺错误变体集、`trait` / VTable 布局、`invariant` 与模板版本（S5-GAP-14）

**规范原文**：

> 13 §3.2：“仅针对当前宿主程序实际导入并调用的符号子集……执行四项运行期数学验证：1. 物理内存布局全等（`layout_hash` Match）：宿主用到的每个 `struct` / `enum` / `union` 的字节大小、字段偏移量与位域宽度必须 100% 恒等……2. 副作用权限不扩张……3. 前置条件不收紧……4. 后置保证不削弱”。
> 12 §4.1 第 3 条：“修改了已有 `pub` 结构体字段布局或函数签名、新增了 `effects` 副作用、收紧了 `requires` 前置条件或**削弱了 `ensures` / `invariant` 保证**”属于 `CONTRACT_BREAKING`。

**问题**：§3.2 的三个变更（新增错误变体、新增 `trait` 方法、放宽不变量）都能通过四维握手，而前两者直接导致宿主侧的控制流 / 虚调用错位，第三者按 12 的口径是破坏性变更。另外，宿主侧已展开的 `@spin` 胶水与泛型实例是按 v1 的 `.jn_spin` 模板生成的（13 §2.1），握手也不检查模板版本（S4-GAP-7、S5-GAP-7）。

**修复建议（S5-PATCH-14）**：13 §3.2 的握手扩为七维：在原四维之外增加（5）错误类型的变体集合（宿主所见集合必须 ⊇ 动态库可能产生的集合）；（6）宿主使用的 `trait` 的 VTable 布局哈希（方法次序与签名）；（7）宿主所用类型的 `invariant` 不削弱，以及宿主内已展开模板 / 泛型实例所依赖的上游实现哈希。13 §5 增加对应诊断码（建议 `E0515` 之后顺延，与 S5-PATCH-11 统一编号）。

### 3.5 🟠 发现：五步切换协议存在竞态，挂起中的纤程与插件内部状态迁移未定义（S5-GAP-15）

1. **计数竞态**：Step 3 原子替换槽位，Step 4 “在函数返回时递减”。递增发生在哪里没写。若线程先从槽位读出 v1 地址、尚未递增 `v1.in_flight_calls` 时发生切换，Step 5 看到计数为 0 并卸载，该线程随后跳进已卸载代码。需要“先递增、后读槽、再校验”的协议或纪元回收（RCU / epoch）。
2. **挂起的纤程**：v1 的异步函数挂起时，`<Fn>_Frame` 的恢复入口指向 v1 代码（07 §1.2）。若计数在挂起期间仍计为“在途”，v1 永远无法卸载；若不计，恢复时跳进已卸载代码。取消路径（S3-GAP-8 / 10）同理。
3. **混合版本**：v1 调用宿主回调、宿主又经槽位调入 v2，一次逻辑操作跨两个版本；v1 内部的 `static` / `@tls static` 状态如何迁移到 v2，没写。
4. `DylibSlotTable` 示例的计数器是单个 `AtomicI64`，计数粒度是“整库”还是“每个槽”也没写。

**修复建议（S5-PATCH-15）**：13 §4.2 给出完整的切换算法（推荐纪元回收：调用前进入纪元、退出时离开，卸载等待旧纪元清空），把挂起纤程的帧计入“在途”，要求插件在 `.jni` 中声明 `@hotswap_state` 迁移函数或声明“无跨版本状态”，否则拒绝热替换只允许冷重启。

### 3.6 🟠 发现：运行期契约蕴含检查的判定范围与哈希宽度未定义（S5-GAP-16）

- 13 §3.2 第 3、4 维要求在**加载期**判定 `Req_caller ⟹ Req_dylib`、`Ens_dylib ⟹ Ens_caller`。对任意布尔谓词这是不可判定的；形式化 §6.3 的 `QF_LIA` 证明器是编译期组件，加载期是否内嵌求解器、超时怎么办、判定不了时放行还是拒绝，都没写。不带 `else` 的 `requires` 是调用方证明义务（形式化 §6.1.1），被调方不再检查，握手误判放行时会直接进入未定义行为。
- 13 §3.1 说整表哈希比较是“一次 64 位整数比较”，`DylibSlotTable.module_abi_hash` 也是 `u64`；形式化 §1.1 的 `ABI_Hash` 是 `SHA256_16`（128 位）。
- 13 §2.3 的导出符号名只带“接口布局哈希前 8 位”（32 位），却承担“单进程多版本零冲突共存”的职责。

**修复建议（S5-PATCH-16）**：13 §3.2 把可在加载期判定的谓词限定为形式化 §6.3 的 `QF_LIA` 片段，片段外或超时一律**拒绝**（fail-closed）；`module_abi_hash` 统一为 128 位；符号名哈希至少 64 位并在加载期检测冲突。

### 3.7 🟡 发现：动态库分卷的其他不一致（S5-GAP-17）

- 13 §4.1 第 2 条：字面量驻留池“若尚不存在，则拷入 `jenny_rt.dll` 的 64KB 常驻块”，常驻块不释放。每个版本都带新字面量（例如版本号字符串）时，反复热更新会单调增长；“零内存泄漏”只对内容相同的字面量成立。另外，库内代码引用字面量必须经过 `__jn_dylib_lit_table` 间接寻址（否则改写 `ro_ptr` 无效），与“单指令判等”之外的“零开销”表述应一并说明。
- 13 §2.2 第 3 条写“`T ! E`：固定 **16 Bytes**”，形式化 §8 第 417 行为“`16 B`（标量）”，`T` 非标量时并非 16B。
- 13 §4.2 `DylibSlotTable` 用 `*mut c_raw<usize>`（Rust 式 `*mut`、`usize`，S1-GAP-1）与 `AtomicI64`（S3-GAP-24）。
- 13 §3.3 示例 `dylib::load<CodecPlugin>("…") catch err { … return CodecPlugin.builtin_software_fallback() }`：显式泛型实参调用形式不在文法中（S1-GAP-14）；`catch` 块中的 `return` 是从外层函数返回还是作为 `catch` 表达式的值，未定义（S2-GAP-7）；两个分支完全相同。
- 13 抬头为 `v0.2-draft`（“待后续实验验证”），而 00 第 50 行与形式化 §9 把 `E0511`–`E0514` 列为规范性诊断码。

---

## 4. 与 Step 1 / Step 2 / Step 3 / Step 4 缺陷的依赖关系

| 本步缺陷 | 依赖的前序缺陷 | 依赖性质 |
| :--- | :--- | :--- |
| S5-GAP-1 | S1-GAP-8（`enum` 等无 ABI 行）、S1-GAP-12（`TrivialCopy` 归类） | `union` 成员限制要用到修正后的 `TrivialCopy` 判定；布局行与 `enum` 一起补 |
| S5-GAP-2 | S2-GAP-5（副作用全集） | `FFI` 与 `Mutate` 同属“集合外标签”，应一次清理 |
| S5-GAP-3 | S3-GAP-7（帧内视图与隐式地址）、S1-GAP-3（借用绑定） | `.as_raw_ptr()` 的生命期上限与 SSO 内联字节的物化，与帧位置无关性同源 |
| S5-GAP-5 | S2-GAP-3（`^dyn` 无句柄槽位） | Wasm 侧 `^T` / `^dyn` 的表示需与原生后端的句柄 ABI 一并定稿 |
| S5-GAP-7 | S4-GAP-1（哈希覆盖面）、S4-GAP-6（展开分层）、S2-GAP-6（字典描述符） | 定理的例外清单与哈希覆盖面必须一起定；Debug 字典模式下“泛型只编 1 次”是否仍需下游依赖实现哈希取决于描述符协议 |
| S5-GAP-8 | S4-GAP-2（切面副作用）、S4-GAP-7（去重键） | 切面集合指纹、模板版本是缓存键的组成部分 |
| S5-GAP-9 | S2-GAP-10（`E0509`） | 跨实现提供方的行为一致性验证依赖 `E0509` 的判定规则 |
| S5-GAP-11 | S2-GAP-10、S3-GAP-18（`E0708` 悬空）、S3-GAP-25（码段标注） | 码表重排应与 Stage 7 一起做，见 S6-GAP-12 |
| S5-GAP-13 | S2-GAP-2（`ErrorPayloadScratch` 与 `drop_payload_fn`）、S3-GAP-11（跨纤程 Tier-2 载荷） | 错误载荷的析构钩子也是“指向库代码的指针”，热替换清单需包含它 |
| S5-GAP-14 | S4-GAP-4（不变量语义）、S2-GAP-10 | “`invariant` 不削弱”的判定前提是不变量的检查时机已定义 |
| S5-GAP-15 | S3-GAP-8 / 10（取消与运行中子任务）、S3-GAP-4（`block_on` 重入） | 挂起帧与取消路径的计数口径 |
| S5-GAP-17 | S1-GAP-1 / 14、S2-GAP-7、S3-GAP-24 | 示例修订随前序补丁落地 |

**反向影响**：S5-GAP-11 是 Step 6 全局诊断码清扫（S6-GAP-12）的主要输入；S5-GAP-13 的类型表注册协议需要写进 16 与 14 `raii_weaver`（S6-GAP-2）。

---

## 5. 缺陷汇总表（S5-GAP-1 ~ S5-GAP-17）

| ID | 严重度 | 位置 | 摘要 | 修复方向 |
| :--- | :---: | :--- | :--- | :--- |
| S5-GAP-1 | 🔴 | 08 §1.2 第 2 条；形式化 §3.4 / §8 | `@repr(C) union` 无需 `Unsafe` 即可跨视图读取，成员类型不受限 → 伪造 `*T` / `String` 并析构任意地址 | PATCH-1：成员限 `TrivialCopy ∧ ¬指针`，`union` 不析构；新增 `E0404`；§8 补布局行 |
| S5-GAP-2 | 🟠 | 08 §1.2 第 3 条 / 示例；形式化 §5.1 / §9 `E0402` | `effects [FFI]` 不在十一维集合；`@extern_c` 可不声明副作用；地址形参为 `i64` 使 `E0401` 失效 | PATCH-2：`@extern_c` 强制 `Unsafe`；地址形参用 `c_raw<T>` |
| S5-GAP-3 | 🟠 | 08 §1.3 第 1 条 | `.as_raw_ptr()` 结果类型、有效期、C 侧保留、SSO 内联字节与源容器冻结均未定义 | PATCH-3：裸指针借出律（调用表达式内有效，跨调用须移交所有权） |
| S5-GAP-4 | 🟠 | 08 §1.2 | `@extern_c` 结构体按值传参与 Jenny > 16B 借用传址冲突；位域布局未指定目标 ABI；`2^N` 在 Jenny 中是异或 | PATCH-4：`@extern_c` 一律按 C ABI；位域随目标三元组并生成静态断言；改写为 `(1 << N) - 1` |
| S5-GAP-5 | 🟠 | 08 §2.2；14 §6 | Wasm `table<anyref>` 根表使跨堆环不可回收；终结回调不保证执行；`weak ^T` 未定义；术语与 01 不符；含日文残句 | PATCH-5：Wasm 语义差异表与复合根同构方案 |
| S5-GAP-6 | 🟡 | 00 第 26 / 40 / 67 行；08 第 89 行 / §4.1 / §4.2 | `import c` 旧示例；JSON 码名与 schema 错位；`: N` 写法；`gc_strategy` 与 ARC 残留 | 按路线图清理 |
| S5-GAP-7 | 🔴 | 10 §2 / §3.2；12 §2.3 第 4 条 / §4.1 | 极速重编定理对泛型实例、LTO 内联与 `@spin` 产物不成立，`IMPL_PATCH` 热替换留下陈旧代码 | PATCH-7：定理加例外，三类产物依赖函数级实现哈希 |
| S5-GAP-8 | 🔴 | 10 §5 第 1 / 2 条 | 缓存键缺构建配置、盐、调试等级、切面集合、依赖实现哈希、模板版本，又跨项目共享 → 静默混用产物 | PATCH-8：扩展键；只在配置指纹相同时共享 |
| S5-GAP-9 | 🟠 | 05 §2；10 §4.2；12 §5；形式化 §8 | `TypeHash32` 加盐范围、类型迁移、多实现提供方的 `pkg` 归属、`PkgHash32`、碰撞检测未定义 | PATCH-9：类型指纹律（契约包 + 别名指纹 + 盐写入锁文件 + 碰撞检测） |
| S5-GAP-10 | 🟠 | 10 §4.2 | `--debug-info=none` 的剔除范围未定义，与反射 / 序列化 / 错误格式化冲突 | PATCH-10：区分调试符号与程序数据 |
| S5-GAP-11 | 🟠 | 12 §2.3 / §4.1 / §6；08 §3.2；09 §1.2；00 第 48 行；形式化 §9 | `E0501` 两义、`E0504` 四义且不在目录、`E0402` 错名、`pub mod` 无文法 | PATCH-11：一码一义重排，12 码表并入形式化 §9 |
| S5-GAP-12 | 🟡 | 10 §2 / §3 / §4.4；12 §5；13 §2.1 | 围栏旧名、`*TypeDesc`、`Array` / `Map` 命名、`.jnast` 与“不分发源码”的说法、状态标签 | 文档修订 |
| S5-GAP-13 | 🔴 | 13 §4.1 / §4.2；16 第 175 行；形式化 §8 第 414–415 行 | 热替换未覆盖 `g_jn_gc_type_table`（下标冲突与 `trace_fn` 悬垂）、`*fn` 代码指针、`dyn` VTable、`fn_sym_id`；`in_flight_calls` 不计存活对象 | PATCH-13：进程级类型表注册；卸载条件含存活对象；跨库 `dyn` / `*fn` 槽表形态 |
| S5-GAP-14 | 🔴 | 13 §3.2；12 §4.1 第 3 条 | 四维握手不查错误变体集、VTable 布局、`invariant`、模板 / 实现版本 → 穷尽 `match` 失配、虚调用错位 | PATCH-14：七维握手 |
| S5-GAP-15 | 🟠 | 13 §4.2 | 计数递增点未定义（读槽与递增之间的竞态）；挂起纤程帧；跨版本状态迁移 | PATCH-15：纪元回收；挂起帧计入在途；`@hotswap_state` |
| S5-GAP-16 | 🟠 | 13 §2.3 / §3.1 / §3.2；形式化 §1.1 / §6.3 | 加载期谓词蕴含不可判定且无失败策略；64 位 vs 128 位 ABI 哈希；32 位符号哈希 | PATCH-16：限 `QF_LIA` 片段、fail-closed；哈希宽度统一 |
| S5-GAP-17 | 🟡 | 13 §2.2 / §3.3 / §4.1 / §4.2 | 字面量常驻块单调增长；`T ! E` 尺寸表述；`*mut` / `usize`；`load<…>()` 与 `catch … return` 语义；草案状态与规范性码表 | 文档修订 |

**统计**：🔴 5 项（S5-GAP-1 / 7 / 8 / 13 / 14），🟠 9 项（S5-GAP-2 / 3 / 4 / 5 / 9 / 10 / 11 / 15 / 16），🟡 3 项（S5-GAP-6 / 12 / 17），合计 17 项。

---

## 6. 结论

1. **主干通过的部分**：`^T` 不得进入 C 边界、外部 C 字符串的溯源与深拷贝、`E0505` 的规则文本、`TypeHash32` 按定义源模块计算、`pub import` 的按需穿透、禁止构建脚本、动态库共享 `jenny_rt` 底座与字面量加载期驻留，在 05 / 08 / 12 / 13 / 16 与形式化之间是一致的。路线图提出的“`TypeHash32` 按定义源模块还是重导出模块计算”可以明确回答为**按定义源模块**（05 §2 第 59 行），剩下的问题在加盐、迁移与多提供方（S5-GAP-9）。
2. **五项致命缺陷分属三类**：
   - **白盒边界上的“后门”**：`union` 读取无需 `Unsafe`（S5-GAP-1）。修法很直接：`union` 只装平凡标量。
   - **“哈希不变 ⇒ 产物不变”这一假设过强**：增量重编定理（S5-GAP-7）与缓存键（S5-GAP-8）都把“`.jni` 哈希 + `.jn` AST 哈希”当成产物的充分描述，而泛型实例、内联体、`@spin` 产物、构建配置、切面集合都在这之外。它与 Step 4 的 S4-GAP-1 是同一个问题在构建系统层面的表现。
   - **热替换只证明了“没有正在执行的调用”，没有证明“没有指向旧库的指针”**（S5-GAP-13、S5-GAP-14）：托管对象的类型描述符、闭包与 VTable 的代码指针、错误轨迹的符号表下标，以及握手漏查的错误变体集、VTable 布局与不变量。13 已把 `Jenny-Dylib` 标为草案，这两项是它从草案进入规范之前必须补的部分。
3. **建议修复次序**：S5-PATCH-1（独立、改动小）→ S5-PATCH-7 / 8（与 S4-PATCH-1 / 7 同批定稿哈希与缓存键）→ S5-PATCH-13 / 14（依赖 S2-PATCH-2、S4-PATCH-4；在 13 脱离草案前完成）→ 🟠 九项（PATCH-11 码表重排与 Step 6 合并执行）→ 🟡 三项。
4. 按路线图约定，本报告**未修改任何规范分卷**。用户确认裁定之后，修复应落在 08 §1.2 / §1.3 / §2.2 / §4、10 §2 / §4.2 / §5、12 §2.3 / §4.1 / §5 / §6、13 §2–§5、05 §2、16 §2 与形式化 §3.4 / §5.1 / §8 / §9。完成复审后即可进入 **Step 6（分卷 14 / 15 / 00：编译器架构、PAL 与全卷对齐）**。
