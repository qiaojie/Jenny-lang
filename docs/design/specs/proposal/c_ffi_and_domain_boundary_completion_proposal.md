# P-02：C FFI 互操作、外源内存 `raw T` 统一与域际边界（`C02`）闭环提案

- **编号**：P-02
- **状态**：待评审（**`v3`，2026-12-06 全面对齐 `R01`–`R17` 净版规范升级**：① 将内部 `ptr<T>` 合并统一入 `raw T` / `raw(mut) T`；② 全文由过时的 `uncheck(ffi)` 切换至现行 [`R04` §5.3](../reference/04_errors_and_effects.md) `mask [Unsafe]` 围栏；③ 不向用户开放 `@builtin`，改以 `std.ffi` 受控桥接原语 `borrow_slice` / `drop_in_place` + 受 `Unsafe` 门禁约束的 `@safe_send`/`@safe_sync` 让 C 对象一等融入 Jenny 内存模型；④ 补齐 `CStr`/`CString`、Windows `WCStr`/`WCString`、`std.ffi` 平台透明标量、不透明 `extern struct`、并发 `C01` 交互与 SOP 要求的**四张零空白格正交微矩阵 + `jrt` 独立预言机**；`v2 → v3` 完整对账见[附录 A](#附录-av2--v3-全面复盘与修订对账表2026-12-06)）
- **承接范围补记（2026-12-04，`SC-Q2 = A`）**：[`P-05`](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md) 归档时剥离的 Windows 16 位宽字符载体 `WCStr` / `WCString`（16 位 UTF-16LE、`0x0000` 结尾，底层 `raw u16`，不泛化为 POSIX `wchar_t*`）已在本文 §5.4 完整展开，与 `CStr` / `CString` 同批评审。
- **级别**：A 级语言变更（涉及新引用构造器 `raw T` / `raw(mut) T` 四微矩阵、文法产生式、属性与诊断码登记、`C02` 草案升格）
- **优先级**：**P0（[`C02`](../candidate/02_domain_boundary_and_ffi.md) 草案转正唯一阻塞项）**
- **建议实施阶段**：**阶段 4（`S4.1`–`S4.2`，`C02` 转正、`jrt` 外源内存预言机与 C99 原生后端联调）**
- **关联规范与提案**：
  - 正式参考：[`R02` §6/§8](../reference/02_type_system.md)、[`R03` §1/§4](../reference/03_traits_and_generics.md)、[`R04` §5/§6](../reference/04_errors_and_effects.md)、[`R05` §3/§4](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R06` §3/§4/§6](../reference/06_memory_model_and_axioms.md)、[`R07` §10](../reference/07_storage_classes.md)、[`R08` §2/§3](../reference/08_ownership_and_borrowing.md)、[`R09` §3/§4](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 候选卷、运行期与协同提案：[`C01`](../candidate/01_concurrency_and_fiber.md)、[`C02`](../candidate/02_domain_boundary_and_ffi.md)、[`RT-Vol.7`](../runtime/07_ffi_firewall_and_os_pal_rt.md)、[`P-01`](./target_abi_and_32_64_layout_proposal.md)、[`P-18`](./enum_backing_type_and_discriminants_proposal.md)、[`P-38`](./explicit_mut_slice_proposal.md)、[`P-39`](./container_extensibility_and_inline_buf_proposal.md)
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 背景、动机与基线实测

### 1.1 要解决的五项核心问题

[`C02`（`02_domain_boundary_and_ffi.md`）](../candidate/02_domain_boundary_and_ffi.md) 是当前规范体系中**唯一整卷仍处于“草案”状态**的分卷，登记有 13 处 `🔬` 待拍板项；同时早期 `P-02 v2` 起草于 `v0.2` 规范定型之前，与现行 `R01`–`R17` 存在多处结构性脱节：

1. **Part A（跨域自动深拷贝通道）过度设计**：`C02` Part A 曾构想编译器合成 `gc_from` / `heap_from` 自动图克隆（含 `gc -> heap` 动态查环报错），带来 7 处 `🔬` 未决点且违背“不做隐式跨堆魔法”原则；
2. **`ptr<T>` 与 `raw T` 雙轨重复**：[`scalars.jni`](../../../../library/builtin/scalars.jni) 中存在阶段 1 末临时引入的内部指针描述类 `ptr<T>`（`pointer_primitive`），物理布局（`1P`）与所有权（`TrivialCopy ∧ ¬NeedsDrop`）与 `raw T` 完全重合，却导致 `raw T` 缺少标准 `P-31` 内建宿主挂接点；
3. **C 对象与 `Unsafe` 容器无法一等融入 Jenny 内存模型**：
   - 若直接向用户包开放 `@builtin(...)` 属性，会绕过 `Tapestry.toml` 的 `allow_effects = ["Unsafe"]` 门禁并污染 `.jni` 蓝图；
   - 但若仅提供局部 `Temp_ffi` 切片投影（`v2` 旧方案），封装了 `mmap` / `sqlite3_blob` / `CString` 的用户类型甚至无法写出合法的零拷贝方法 `pub fn as_bytes(self) -> []u8`（`Temp_ffi` 在块出口被 `E0207` 拦截）！亟需一套**受 `mask [Unsafe]` 门禁管控的宿主锚定原语**；
4. **`P-02 v2` 与定型规范冲突**：`v2` 误用了专司下标边界证明的 `uncheck(...)` 围栏（应为 `mask [Unsafe]`）、残留已废除的 Arena `'a` 品牌语法、允许 `[N]T` 在 C 参数位隐式退化为指针（破坏值语义只读保证）、使用了不合法的类型位属性 `@extern("C") fn` 与关联路径泛型 `raw.from_addr<T>`；
5. **现行编译器 `--allow-vnext` 下的裸指针静默脱壳漏洞与 C 字符串/平台类型空白**：基线探针实测发现，当前检查器在 `--allow-vnext` 下竟允许在无 `mask [Unsafe]` 的纯安全函数中直接执行 `p.field` 读取 `raw Node` 字段！且 `CStr`、`WCStr`/`WCString`、C 平台透明标量与不透明 `extern struct` 均待补齐。

### 1.2 现行编译器基线实测结果（`develop` `18bec4a0`）

| 探针编号 | 探针场景与代码要点 | 默认模式 `jenny check` 实测 | `--allow-vnext` 模式 `jenny check` 实测 | 揭示的基线事实与修订指向 |
| :---: | :--- | :--- | :--- | :--- |
| **`FFI-P1`** | `@repr(C) pub struct Point` + `p: raw Point` + `mask [Unsafe] {}` | 报 2 条 **`E0109`**（`@repr` 与 `raw` 门禁） | ✅ **0 诊断通过** | `mask [Unsafe]` 与基础 `raw T` / `@repr(C)` 解析骨架已就位 |
| **`FFI-P2`** | 无清单文件写 `import c "zlib.h" as zlib` 及 `new raw i32 { 1 }` | 报 `E0109` + **`E0307_NEW_NOT_CONSTRUCTIBLE`** + **`E0505_UNDECLARED_FFI_IMPORT`** | 报 **`E0307`** + **`E0505`** | `import c` 清单校验（`E0505`）与 `new raw` 禁令（`E0307`）已现行生效 |
| **`FFI-P3`** | 函数形参写可写裸指针 `q: raw(mut) i32` | ❌ 解析期报 **`E0105`**（“`raw` 不接受构造器参数，得到 `mut`”） | ❌ 同左报 **`E0105`** | `R14` `RefCtor` 与 `rd_parser.ts` 尚未接入 `raw(mut)`，须在触点清单补齐 |
| **`FFI-P4`** | 用户源码直接写 `p: ptr<i32>` | ❌ 报 **`E0339`**（“编译器内部哨兵类型 `ptr` 不允许在用户源码中直接引用”） | ❌ 同左报 **`E0339`** | `ptr<T>` 仅为内部占位，合并入 `raw T` / `raw(mut) T` 对用户存量代码**零破坏** |
| **`FFI-P5`** | `mask [Unsafe]` 内对 `p: raw i32` 写 `*p` | 报 `E0109` | 报 **`E0345`**（“`raw i32` 不是可解引用的堆盒或借用卫兵，不能使用前缀 `*`”） | 现行 `*p` 已排除 `raw`；维持显式 `.read()` / `.write(v)` 与现行诊断方向一致 |
| **`FFI-P6`** | **无 `mask [Unsafe]`** 的纯函数写 `fn f(p: raw Node) -> i32 { return p.x }` | 报 `E0109`（门禁挡住） | 🚨 **0 诊断静默放行！**（`member_access` 把 `raw` 当普通引用自动脱壳！） | **实测检出严重 L0 隐患**：放开 `raw` 门禁前，必须锁死“`raw T` 严禁自动脱壳，成员访问只认内建方法闭集”！ |

---

## 2. A/B/C 三角取舍与 Part A 裁定（消解 `C02` `🔬` #1–#7）

### 2.1 A / B / C 三角取舍（遵循 [`design_principles.md`](../../../rules/design_principles.md) 与 [`lessons.md`](../../../rules/lessons.md) 第 1 条）

1. **保 A（低心智负担，C 对象零魔法融入三态与视图体系）**：
   - 砍掉 `C02` Part A 复杂的跨堆图克隆原语；将内部 `ptr<T>` 合并入 `raw T` / `raw(mut) T`；
   - 不向用户开放内部 `@builtin` 属性，通过常规私有 `raw` 字段 + `pub fn drop(own self)` + `std.ffi` 宿主锚定原语（`borrow_slice` / `drop_in_place`），让封装后的 C 资源对外呈现 100% 标准 Jenny 值语义与视图冻结体验（`.jni` 蓝图零特殊属性）。
2. **保 B（L0 安全公理与包级权限边界 100% 闭合）**：
   - 一切裸指针解引用、偏移读写、外部 C 调用与宿主锚定投影严格关入 **`mask [Unsafe]`**（受 `Tapestry.toml` `allow_effects = ["Unsafe"]` 双重门禁管控，[`R04` §5.1–§5.3](../reference/04_errors_and_effects.md)）；
   - 通过 **`FfiSafe` 自动标记特征**、**借用型裸指针禁逃逸窗口**、**`@extern("C")` 边界故障与域局部隔离防火墙**，静态封死悬垂指针、只读数组被 C 篡改、跨 C 栈帧拆栈及异源 C 线程污染 GC/句柄池的未定义行为。
3. **C（C99 零胶水直调）作为实现期优化目标**：
   - Jenny 调用 `import c` 函数与导出 `@export_c` 函数在 C99 后端直接映射为宿主原生 C 函数调用与标准结构体布局（零装箱/零胶水层开销为**目标值（待实测）**）。

### 2.2 Part A 裁定：废除语言级跨域自动图克隆原语（一次性消解 `C02` `🔬` #1–#7）

针对 [`C02` Part A](../candidate/02_domain_boundary_and_ffi.md) 的 7 项 `🔬` 待拍板项，正式裁定如下：

1. **删除 `C02` Part A 候选的 `gc_from` / `heap_from` 自动深拷贝原语**（`🔬` #1～#7 随原语整节裁撤自然消解）：
   - `heap T`（独占树）、`gc T`（可成环共享图）、`arena T`（`ArenaStorable` 批量域）、`handle(own) T`（代际表项唯一主柄）具有本质不同的拓扑不变量；在语言层内置运行期哈希表查环深拷贝既昂贵又隐晦。
2. **跨域组合与显式搬迁统一遵循现行 [`R06` §4](../reference/06_memory_model_and_axioms.md) 与 [`R08` §2.2.1](../reference/08_ownership_and_borrowing.md)**：
   - **跨域持有**：严格以 [`R06` §4.1](../reference/06_memory_model_and_axioms.md) 现行合法引用矩阵为准（例如 `heap T` 与普通 `struct` 字段合法持有 `gc U` 并计入 `rc` 与复合根；Arena 对象仅收 `ArenaStorable` 否则报 `E0327`）；
   - **单层拆盒跨存储域构造**：从拥有型 `heap T` 迁入其他存储域使用现行显式拆盒语法 `new gc own *p` / `new handle own *p` / `new arena(a) own *p`（`R08 §2.2.1`）；
   - **深层对象图转换**：由用户按业务语义编写显式转换方法（如 `pub fn clone_to_arena(self, a: BumpArena) -> arena AstNode`）。

---

## 3. Part B 闭环一：`ptr<T>` 与 `raw T` / `raw(mut) T` 统一模型（消解 `C02` `🔬` #8）

### 3.1 合并 `ptr<T>` 入 `raw T` / `raw(mut) T` 单一真值源

1. **退役内部 `ptr<T>` 与 `pointer_primitive`**：
   - 从 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) 删除 `@builtin(pointer_primitive) struct ptr<T>`；
   - 在 `R14 附录 A` 将 `RefCtor` 扩展为 `"raw" , [ "(" , "mut" , ")" ]`（与 `arena` / `borrow` 括号修饰符完全同构；写其他参数如 `raw(own)` / `raw(weak)` 在解析期报 `E0105`）；
   - 在内建蓝图（`library/builtin/domains.jni`，或拆独立 `ffi.jni`）按标准 `@builtin(ref_ctor)` 模式登记两个非公开关联宿主结构体：
     ```jenny fragment
     @builtin(ref_ctor, syntax = "raw T", ownership = "TrivialCopy", layout = "fields", stage = "vnext")
     struct RawPtr<T> {
       addr: usize,
     }

     @builtin(ref_ctor, syntax = "raw(mut) T", ownership = "TrivialCopy", layout = "fields", stage = "vnext")
     struct RawMutPtr<T> {
       addr: usize,
     }
     ```
   - `library/builtin/*.jni` 中原使用 `ptr<T>` / `ptr<u8>` 描述内部布局的容器与视图统一改写为 `raw T` / `raw(mut) T` / `raw u8`（最底层的 `HeapBox<T>`、`GcRef<T>`、`RawPtr<T>`、`RawMutPtr<T>` 直接写 `addr: usize`，消除布局自递归；`String`/`Vec`/`SlotBuf`/`heap T` 的 `Send`/`Sync` 按 [`R06` §6.1](../reference/06_memory_model_and_axioms.md) 各自专属行判定，不受内部描述字段影响）。

### 3.2 读写分离、显式可空（`raw? T`）与类型良构两层分界

1. **读写权限与单向协变**：
   - `raw T`：只读外源指针（对应 C `const T*`）；
   - `raw(mut) T`：可写外源指针（对应 C `T*`）；
   - **隐式协变与可空提升格**：`raw(mut) T ⪯ raw T`、`raw(mut) T ⪯ raw(mut)? T`、`raw T ⪯ raw? T`、`raw(mut)? T ⪯ raw? T`（传递得 `raw(mut) T ⪯ raw? T`）；反向从只读变可写或从可空变非空一律禁止（报 `E0345`）。
2. **显式可空表示（拍板 `C02` `🔬` #8 = `raw? T` / `raw(mut)? T`）**：
   - `raw T` 与 `raw(mut) T` 静态非空（直接赋 `null` 报 `E0345`）；
   - 可能为 C `NULL`（`0x0`）的指针必须声明为 **`raw? T`** 或 **`raw(mut)? T`**（利用 `0x0` 空位优化，物理大小保持 $1P$：`64` 位 `8B` / `32` 位 `4B`，零空间膨胀）；
   - 读取或传入非空 `raw T` 形参前必须经 `guard p != null else { ... }`、`if p != null` 或 `if p is some(nn)` 窄化为非空指针，编译期根绝忘记判空的 `NULL` 解引用；
   - 直接内层可空 `raw T?` / `raw(mut) T?` 严格遵守 [`R02` §8.2](../reference/02_type_system.md)：源码写出报 `E0304_NESTED_REF_CTOR`，泛型代入报 `E0305`。
3. **关键分界：“构造 `raw T` 类型” vs “跨越 C ABI 边界（`FfiSafe`）”**：
   - **层一：指针类型良构（`raw T` / `raw(mut) T` 的 `T` 允许什么）**：
     - 允许任意满足 **`Boxable`** 的 Jenny 值类型（含 `String`、`Vec<U>`、普通 `struct`——支撑内建切片布局、[`P-39`](./container_extensibility_and_inline_buf_proposal.md) 自定义容器 `raw(mut) T` 以及 `C02 §B.3(b)` 将 Jenny 对象地址作为 `user_data` 传给 C 回调）；
     - 额外特许 **`T = void`**（即 **`raw void` / `raw(mut) void` / `raw? void` / `raw(mut)? void`**，1:1 对应 C 的 `const void*` / `void*`，免造冗余类型）以及 §5.2 的**不透明外部类型 `@repr(C) extern struct`**；
     - 严禁内层为借用视图（`raw str` / `raw []U` 报 `E0203`）、裸 `dyn Trait` / 栈 `fn`（报 `E0304`，C 函数指针用 `extern("C") fn`）、另一引用构造器（`raw heap U` / `raw raw U` 报 `E0304`，C 二级指针 `T**` 经 `type RawPtrAlias` 或具名 `@repr(C)` 包装，或见 `P02-Q3`）与 `U?`（报 `E0304`）；
     - 泛型形参直接作内层 `raw T` 时，定义处要求 `<T: Boxable>`（缺约束报 `E0515`）。
   - **层二：跨越 C ABI 边界与按字节读写**：
     - 出现在 `import c`、`@export_c`、`extern("C") fn` 签名或 `@repr(C)` 字段中的 `raw T` / `raw(mut) T`，额外要求 **`FfiSafe(T) ∨ T == void ∨ IsExternOpaque(T)`**（否则报 `E0601_NOT_FFI_SAFE`）。
4. **基础特征归属**：
   - `TrivialCopy = true`，`NeedsDrop = false`，`IsView = false`，`MayContainStrongGc = false`，`TreeOnly = false`，`DomainBound = false`，**`ArenaStorable = true`**；
   - **`Send = false`，`Sync = false`**（[`R06` §6.1](../reference/06_memory_model_and_axioms.md) 第 4 行）；
   - 按整数地址恒等自动满足 `Eq`（`p == q` 比较地址；`raw? T` 与 `null` 可判等）与 `Hash`（地址散列），不实现 `Ord`（需比较地址大小写 `p.addr() < q.addr()`）；`raw? T` / `raw(mut)? T` 满足 `Default`（取 `null`）。

### 3.3 严禁自动脱壳、`mask [Unsafe]` 围栏与 `RawPtr` 实例方法表

1. **L0 铁律：严禁自动脱壳与前缀 `*p`（封堵基线探针 `FFI-P6` 漏洞）**：
   - 与 `handle T` 一致，`raw T` 与 `raw(mut) T` **绝不参与 [`R08` §2.5](../reference/08_ownership_and_borrowing.md) 的自动脱壳**：对 `p: raw Node` 直接写字段或内层方法 `p.x` / `p.foo()` 一律静态报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（提示在 `mask [Unsafe]` 内使用 `p.read()`）；
   - 不开放前缀 `*p` / `*p = v` 语法糖（维持现行 `E0345` 拒绝并给出 `.read()` / `.write(v)` 修复提示），使裸内存加载/存储在源码与 AI 审查中一目了然；
   - 禁止通过 `new raw` 创建（`E0307`），禁止对 `raw T` 写 `drop p`（`E0221`），禁止作固有或 trait `impl` 目标（`E0516`）。
2. **`RawPtr<T>` / `RawMutPtr<T>` 封闭实例方法集**：

| 方法签名（挂于 `RawPtr<T>` / `RawMutPtr<T>`） | 是否要求 `mask [Unsafe]` | 前置类型约束与语义 |
| :--- | :---: | :--- |
| `p.addr(self) -> usize` | **否（纯值查询）** | 返回非空裸指针的无符号整数地址（对 `raw? T` 须先判空，或调 `ffi.addr_of_opt(p)`） |
| `p.cast<U>(self) -> raw U`<br>`mp.cast<U>(self) -> raw(mut) U` | **否（仅改静态类型，不访存）** | `U` 须满足 `raw U` 内层良构规则（`Boxable`、`void` 或 `extern struct`）；后续解引用仍受 `mask [Unsafe]` 门禁 |
| `mp.as_const(self) -> raw T` | **否** | 显式转为只读 `raw T`（亦可直接隐式协变） |
| `p.offset(self, count: isize) -> raw T`<br>`mp.offset(self, count: isize) -> raw(mut) T` | **是（引入 `Unsafe`）** | 要求 `T` 具有静态定长（`T == void` 或 `extern struct` 报 `E0340`）；按 `count * sizeof<T>()` 字节偏移 |
| `p.byte_offset(self, bytes: isize) -> raw T`<br>`mp.byte_offset(self, bytes: isize) -> raw(mut) T` | **是（引入 `Unsafe`）** | 按字节偏移（支持 `raw void` 与 `extern struct`） |
| `p.read(self) -> T` | **是（引入 `Unsafe`）** | 要求 **`T: TrivialCopy`** 且静态定长（`UniqueMove`/`SharedValue`/`void`/`extern struct` 报 `E0515` 或 `E0340`）；按值复制 `*p` |
| `mp.write(self, val: T) -> void` | **是（引入 `Unsafe`）** | 仅 `raw(mut) T` 提供；要求 **`T: TrivialCopy`** 且静态定长；将 `val` 按位写入 `*mp` |

*(注：针对 `UniqueMove` / `SharedValue` 元素的底层未初始化槽位搬移与原位析构，由 §4.3 的 `std.ffi.{ptr_read_own, ptr_write_own, drop_in_place}` 专门承载，防止在普通 `p.write` 上静默泄漏旧值析构！)*

---

## 4. Part B 闭环二：C 对象与 `Unsafe` 容器一等融入 Jenny 内存模型（零 `@builtin` 污染，消解 `C02` `🔬` #9–#11）

为使封装了 C 句柄（如 `sqlite3*`、`SSL_CTX*`、`mmap` 缓冲）或底层裸缓冲的用户类型成为 Jenny 内存模型的一等公民，同时**严守 `allow_effects = ["Unsafe"]` 权限边界与 `.jni` 蓝图纯净性**，本提案明确**不向用户开放 `@builtin` 属性**，而是通过 **`std.ffi` 受控原语 + 四项正交机制** 完整闭环：

### 4.1 支柱一：区分“借用型裸指针”与“外源句柄裸指针”的冻结与逃逸规则（消解 `C02` `🔬` #9 及 §B.2/§B.3 矛盾）

1. **从 Jenny 对象借出裸指针（仅限 `mask [Unsafe]` 内调用）**：
   - 序列与文本实例方法：`s.as_ptr(self) -> raw T`（适用于 `[]T`、`mut []T`、`Vec<T>`、`[N]T`；`String`/`str`/`literal` 返回 `raw u8`）；`s.as_mut_ptr(...) -> raw(mut) T`（**仅限 `mut []T` 的 `self`，以及 `Vec<T>` / `[N]T` 的 `mut self`**——恒只读 `[]T` 与 `String`/`str` 严禁取 `raw(mut)`！）；
   - 局部栈位置取址函数（位于 `std.ffi`）：`ffi.ptr_to<T: Boxable>(place: T) -> raw T`、`ffi.mut_ptr_to<T: Boxable>(mut place: T) -> raw(mut) T`（禁止对 `@repr(C)` 位域字段或 `packed` 非对齐字段调用，违者静态报 **`E0607_UNADDRESSED_FIELD_BORROW`**）。
2. **两类裸指针的精确分流（彻底消解“`mask` 内禁逃逸”与“结构体可持 `raw` 字段”的表面矛盾）**：
   - **第一类：带本地借用锁的裸指针（`FfiLoan(root)`）**：
     - 由上述 `as_ptr` / `as_mut_ptr` / `ptr_to` / `mut_ptr_to`（及其 `.offset` / `.byte_offset` / `.cast` 派生值）产出；
     - 在紧邻外围 **`mask [Unsafe] { ... }` 块**存活期内，将源根 `root` 置于 `FrozenByView`（只读借出）或 `MutBorrowed`（可写借出）状态——块内任何对 `root` 的 `push`、`reserve`、覆写、`drop` 或 `own` 移交均报 **`E0202_VIEW_INVALIDATION`**；
     - **严禁逃出该 `mask [Unsafe]` 块**（不得 `return`、不得赋给块外变量、不得写入结构体字段或全局槽，违者按 [`R09` §3.2](../reference/09_views_and_origin.md) 报 **`E0207`** / **`E0202`**），**取消 `v2` 未受控的 `.detach_lifetime()` 后门**！
     - *(注：对应 `C02 §B.3(b)` 确需把非移动的 `heap T` / `gc T` 对象地址长期交给 C `user_data` 并由用户自行保活的场景，在 `mask [Unsafe]` 内显式调用无借用锁的 **`ffi.raw_from_heap<T>(p: heap T) -> raw(mut) T`** / **`ffi.raw_from_gc<T>(g: gc T) -> raw T`**，与词法短期借用 `as_ptr` 清晰分流。)*
   - **第二类：无本地来源的外源句柄裸指针（`Origin = ∅`）**：
     - 由外部 `import c` 函数返回、`@export_c` / `@extern("C")` 参数传入、或 `ffi.from_addr<T>(addr: usize) -> raw? T` 构造；
     - **允许**从 `mask [Unsafe]` 返回或存入本模块封装 `struct` 的私有字段（如 `pub struct SqliteDb { db: raw(mut) Sqlite3 }`），配合 `pub fn drop(own self)` 自动成为 `1P` 大小的 `UniqueMove ∧ NeedsDrop` Jenny 对象，无缝装入栈、`heap`、`Vec`、`handle(own)` 与 `gc`（且因 `NeedsDrop` 自动禁入 `BumpArena` `E0327`，防漏调 C 析构函数）！对其每次解引用仍须进入 `mask [Unsafe]`。

### 4.2 支柱二：外源视图双轨投影——局部 `Temp_ffi` 与宿主锚定 `ffi.borrow_slice`（消解 `C02` `🔬` #10）

在 `std.ffi`（仅限 `mask [Unsafe]` 内调用；`len < 0` 统一按 `G-37` 触发可恢复故障 **`BAD_LENGTH`**）提供两档视图投影：

1. **档一：块级临时视图（`Origin = {Temp_ffi}`）**——用于 `mask [Unsafe]` 内部即用即弃的 C 缓冲区读取：
   - `ffi.slice_from<T: NonView>(p: raw T, len: isize) -> []T`
   - `ffi.mut_slice_from<T: NonView>(p: raw(mut) T, len: isize) -> mut []T`
   - 产出视图携带当前 `mask [Unsafe]` 词法块的局部令牌 `Temp_ffi`，严格对齐 [`R09` §3.2](../reference/09_views_and_origin.md) 出口拦截诊断：经 `return` 逃出报 **`E0207`**，流入块外绑定/实参报 **`E0202`**，存入结构体/容器字段报 **`E0203`**。
2. **档二：宿主锚定视图（替代 `@builtin(ret_view = "selfPlace")`）**——用于封装 C 缓冲区的对象向外零拷贝借出视图：
   ```jenny fragment
   // module std.ffi（仅限 mask [Unsafe] 内调用）
   pub fn borrow_slice<H: UniqueMove | SharedValue, T: NonView>(host: H, p: raw T, len: isize) -> []T
   pub fn borrow_mut_slice<H: UniqueMove, T: NonView>(mut host: H, p: raw(mut) T, len: isize) -> mut []T
   pub fn borrow_str_unchecked<H: UniqueMove | SharedValue>(host: H, p: raw u8, len: isize) -> str
   ```
   - 上述原语的内建视图流契约为 **`Place(host) -> ret`**（`borrow_mut_slice` 同时建立独占借链 `Loan(host) -> ret`）；`host` 限定 `UniqueMove | SharedValue` 确保形参落点恒为调用方保活存储（[`R08` §2.6](../reference/08_ownership_and_borrowing.md)）；
   - **效果示例**：用户封装 `MmapFile` 时，`.jni` 仅写干净的 `pub fn as_bytes(self) -> []u8`，`.jn` 内写 `mask [Unsafe] { return ffi.borrow_slice(self, self.ptr, self.len) }`——编译器 `FlowImpl` **全自动推导出 `Place(self) -> ret`**，调用方持有 `[]u8` 期间 `MmapFile` 自动进入 `FrozenByView`（提前 `close` 或 `drop` 静态报 `E0202`）！

### 4.3 支柱三：非平凡元素的裸槽位操作与 `DropEff` 自动传导（协同 [`P-39`](./container_extensibility_and_inline_buf_proposal.md) `Phantom<T>`）

在 `std.ffi` 提供三项仅限 `mask [Unsafe]` 调用的槽位生命周期原语（支持含 `UniqueMove` / `SharedValue` 的任意 `T: NonView`）：
- `ffi.ptr_write_own<T: NonView>(dst: raw(mut) T, own val: T) -> void`：向**未初始化**裸槽位直接移入 `val`（不读取/不析构 `dst` 原有未初始化字节，也不减少 `SharedValue` 计数）；
- `ffi.ptr_read_own<T: NonView>(src: raw(mut) T) -> T`：从**已初始化**裸槽位按所有权搬出 `T`（调用方负责将该槽位视作未初始化，严禁二次读取或二次析构）；
- `ffi.drop_in_place<T: NonView>(target: raw(mut) T) -> void`：原位执行 `*target` 的完整合成析构；该函数在内部登记 **`drops = "T"`**，因此任何调用它的用户容器方法（如 `RawVec.clear` / `drop`）均由 `effect_inferencer` **全自动并入 `DropEff(T)`**（杜绝手写属性漏标！），配合 `Phantom<T>` 字段实现 `DropEff`、`DomainBound`、`TreeOnly` 与 `E0213`（禁未追踪裸内存装 `gc` 引用）100% 闭环。

### 4.4 支柱四：受 `Unsafe` 门禁保护的 `@safe_send` / `@safe_sync` 与 C 引用计数对象约定（消解 `C02` `🔬` #11）

1. **线程安全显式担保属性 `@safe_send("理由")` 与 `@safe_sync("理由")`**：
   - 仅允许附着在名义 `struct` 声明上（属**声明属性**，配对 `.jni` 与 `.jn` 遵循 `E0114` 一致性，`.jn` 可省略沿用 `.jni`）；参数必填一个非空字符串字面量说明外部线程安全依据（空串或无参报 `E0112`，理由汇入 `spindle audit`）；
   - **强制权限门禁（`E0204`）**：声明带有 `@safe_send` 或 `@safe_sync` 类型的包，其 `Tapestry.toml` `[package] allow_effects` **必须包含 `"Unsafe"`**，否则静态报 **`E0204_EFFECT_GRANT_VIOLATION`**（禁止纯计算包伪造跨线程安全）；
   - **泛型条件精确归纳**：`@safe_send` / `@safe_sync` **仅豁免该 `struct` 直接持有的 `raw T` / `raw(mut) T`（及其可空形式）字段**的默认否定；其余所有非 `raw` 字段（含 `Phantom<T>` 或泛型字段 `T`）仍照常递归检查 `Send` / `Sync`！因此带 `_m: Phantom<T>` 的 `@safe_send("...") pub struct RawVec<T: NonView>` 仅当 `T: Send` 时才满足 `Send`。
2. **自带引用计数的 C 对象（如 `SSL_CTX*`、`GObject*`、`CFTypeRef`）封装约定**：
   - 统一采用 **`UniqueMove`（`pub fn drop(own self)` 调 C `unref`）+ 显式 `impl Clone`（`clone` 内 `mask [Unsafe]` 调 C `up_ref`）**，不引入隐式拷贝调外部 C 函数的自定义 `SharedValue` 钩子，保持 `val b = a` 零外部副作用。

---

## 5. Part B 闭环三：`std.ffi` 平台标量、不透明 `extern struct`、`CStr`/`CString` 与 Windows `WCStr`/`WCString`

### 5.1 `std.ffi` 跨平台透明 C 标量类型别名

为消除 Windows LLP64（`long` 为 32 位）与 Linux/macOS LP64（`long` 为 64 位）及 `char` 有无符号差异，在标准库新增纯类型与原语模块 **`std.ffi`**（纯类型引用效果为 $\emptyset$），复用 `P-17` 编译期目标平台透明别名机制导出：
- 字符与定宽对应：`c_char`（x86/x64 默认 `i8`，ARM64 Linux `u8`）、`c_schar`（`i8`）、`c_uchar`（`u8`）、`c_short`（`i16`）、`c_ushort`（`u16`）、`c_int`（`i32`）、`c_uint`（`u32`）、`c_longlong`（`i64`）、`c_ulonglong`（`u64`）、`c_float`（`f32`）、`c_double`（`f64`）；
- 数据模型敏感别名：**`c_long`**（Windows 64 位映射 `i32`，Unix 64 位映射 `i64`，32 位映射 `i32`）、**`c_ulong`**（对应 `u32` / `u64`）、`c_size_t`（`usize`）、`c_ssize_t`（`isize`）、`c_ptrdiff_t`（`isize`）。

### 5.2 不透明外部结构体（`@repr(C) pub extern struct`）

针对 C 头文件中仅暴露前向声明指针的句柄（如 `typedef struct sqlite3 sqlite3;`、`FILE`）：
- **语法**：`@repr(C) pub extern struct Sqlite3`（无 `{ ... }` 花括号体，`extern` 为上下文关键字；带花括号的空 `@repr(C) pub struct Empty {}` 仍报 **`E0602_EMPTY_REPR_C_STRUCT`**）；
- **静态约束**：不可字面量构造（`E0315`）、不可查询 `sizeof` / `alignof`（`E0340`）、不可按值作变量/字段/参数类型（报 `E0601`）；**仅允许作为 `raw T` / `raw(mut) T` / `raw? T` / `raw(mut)? T` 的直接内层**，且此时满足 `FfiSafe(raw Sqlite3) = true`。

### 5.3 8-bit 零结尾 C 字符串：`CStr`、`CString` 与 `NulError`（`std.ffi`）

```jenny fragment
module std.ffi

pub error NulError {
    InteriorNul { pos: isize } = "input string or slice contains an interior NUL byte",
    MissingTerminator = "byte buffer is not NUL-terminated within bounds",
}

// 1. 拥有型零结尾字节串（UniqueMove ∧ NeedsDrop，内部保证末尾 '\0' 且无内部 '\0'）
pub struct CString { /* 私有缓冲 */ }
impl CString {
    pub fn from_str(s: str) -> CString ! NulError
    pub fn from_bytes(bytes: []u8) -> CString ! NulError
    pub fn as_c_str(self) -> CStr                     // FlowImpl: Place(self) -> ret
    pub fn as_bytes(self) -> []u8                     // 不含末尾 '\0'
    pub fn as_bytes_with_nul(self) -> []u8            // 含末尾 '\0'
    pub fn as_ptr(self) -> raw c_char mask [Unsafe]   // 借用冻结窗口锁定 self
    pub fn to_str(self) -> str ! StrError             // Place(self) -> ret
}

// 2. 借用型零结尾字节串视图（IsView = true，16B { ptr: raw u8, len: isize }）
pub struct CStr { /* 私有视图字段，携带内部生命周期令牌 */ }
impl CStr {
    pub fn from_bytes_with_nul(bytes: []u8) -> CStr ! NulError   // In(bytes) -> ret，纯安全
    pub fn as_bytes(self) -> []u8                                // In(self) -> ret
    pub fn as_bytes_with_nul(self) -> []u8                       // In(self) -> ret
    pub fn to_str(self) -> str ! StrError                        // In(self) -> ret
    pub fn to_string_lossy(self) -> String
    pub fn as_ptr(self) -> raw c_char mask [Unsafe]              // 借用冻结窗口锁定 Origin(self)
}

// 3. 从外部 C 指针受检构造 CStr（仅限 mask [Unsafe] 内，扫描 [0, max_bytes) 内的首个 '\0'，Origin = {Temp_ffi}）
pub fn cstr_from_ptr(p: raw c_char, max_bytes: isize) -> CStr ! NulError
```

### 5.4 Windows 16-bit 宽字符串：`WCStr` 与 `WCString`（承接 `P-05 §3.2.3`）

专为 Windows Win32/NT 宽字符 API（`LPCWSTR` / `LPWSTR`，16 位 UTF-16LE、`0x0000` 结尾）设计，底层固定为 `raw u16` / `raw(mut) u16`，**明确不泛化为 POSIX 32 位 `wchar_t*`**：

- **`WCString`（拥有型，`UniqueMove ∧ NeedsDrop`）**：
  - `WCString.from_str(s: str) -> WCString ! NulError`（因为 `str` 已保证合法 UTF-8，转 UTF-16LE 必成功，仅当含内部 `U+0000` 时返 `NulError.InteriorNul`；利用 `String`/`str` 的 `is_ascii` 标志走 [`RT-Vol.7` §3](../runtime/07_ffi_firewall_and_os_pal_rt.md) SIMD 零扩展快路径）；
  - `wc.as_wcstr(self) -> WCStr`（`Place(self) -> ret`）、`wc.as_u16_slice(self) -> []u16`、`wc.as_ptr(self) -> raw u16`（需 `mask [Unsafe]`，冻结 `wc`）、`wc.to_string(self) -> String ! StrError`（校验孤立代理项，非法返 `StrError.InvalidUtf8` 或新增 `InvalidUtf16` 变体，见 `P02-Q9`）。
- **`WCStr`（借用视图，`IsView = true`，`{ ptr: raw u16, unit_len: isize }`）**：
  - `ffi.wcstr_from_ptr_checked(p: raw u16, max_units: isize) -> WCStr ! NulError`（需 `mask [Unsafe]`，扫描 `[0, max_units)` 内首个 `0x0000`，`Origin = {Temp_ffi}`）；
  - `ws.to_string(self) -> String ! StrError`、`ws.to_string_lossy(self) -> String`。
- **零堆分配栈内联快路径辅助函数**：
  - `ffi.with_wcstr<R>(s: str, f: fn(raw u16) -> R) -> R ! NulError`（需 `mask [Unsafe]`）：底层直接调用 [`RT-Vol.7` §3](../runtime/07_ffi_firewall_and_os_pal_rt.md) 的 `jn_wcstr_scratch_t`（栈内联 `256` 个 `u16` = `512B`），`<= 255` 码元的常规文件路径调用 Win32 API 零堆分配（为**目标值（待实测）**），回调返回后自动销毁临时缓冲。

---

## 6. Part B 闭环四：`import c`、`**FfiSafe**` 标记特征、`extern("C") fn`、并发护栏与 `@repr(C)` 布局

### 6.1 **`FfiSafe`** 内建自动标记特征与边界准入规则（`E0601_NOT_FFI_SAFE`）

1. **一等标记特征暴露**：在 [`marker.jni`](../../../../library/builtin/marker.jni) 新增自动派生标记特征 **`pub trait FfiSafe: TrivialCopy {}`**（用户禁手写 `impl` `E0513`，禁作 `dyn` `E0343`），支持泛型 FFI 辅助函数书写 `<T: FfiSafe>`。
2. **`FfiSafe(T)` 封闭归纳表**：
   - **满足（`true`）**：① 12 个定宽数值标量（`i8`..`i64`、`u8`..`u64`、`f32`、`f64`）、`bool`（C99 `_Bool` `1B`）、平台透明别名 `isize`/`usize` 及 `std.ffi` 的 `c_*` 别名；② `raw U` / `raw(mut) U` / `raw? U` / `raw(mut)? U`（当且仅当 `FfiSafe(U) ∨ U == void ∨ IsExternOpaque(U)`）；③ 显式标 `@repr(C)` 的具名 `struct` / `union`；④ 零捕获 C 函数指针类型 `extern("C") fn(...) -> R` 及其可空形式 `(extern("C") fn(...) -> R)?`；⑤ **定长数组 `[N]U`（当 `FfiSafe(U)` 时，仅限作为 `@repr(C) struct/union` 字段类型或泛型值；严禁直接写在 `import c` / `@export_c` / `extern("C") fn` 的函数参数或返回位！）**。
   - **拒绝（`false`，跨界签名或 `@repr(C)` 字段使用报 `E0601_NOT_FFI_SAFE`）**：
     - 在 `import c` / `@export_c` / `extern("C") fn` 参数或返回位直接书写裸 `[N]U`（防止 C 将数组形参退化为指针原地改写，破坏 Jenny 按值只读不变量！修复提示引导改写 `raw U` / `raw(mut) U`）；
     - 一切 Jenny 非 C 平凡类型：`String`、`str`、`literal`、`[]T`、`mut []T`、`Vec<T>`、`SlotBuf<T>`、`InlineBuf<T, N>`、`Phantom<T>`、`dyn Trait`、`T ! E`、`AnyError`、普通 `struct`、全部 `enum`（含 `P-18` `: IntType` 枚举，防外部注入非法位模式破坏穷尽 `match`，跨界统一用定宽整数配 `.try_as<MyEnum>()` / `.as<Int>()`）、`char`（防代理项 `0xD800..0xDFFF` 非法码点，跨界用 `u32`）、非空整数/浮点可空包装 `i32?`（无 C 空位协议）及全部引用构造器 `heap`/`gc`/`handle`/`borrow`/`arena`/`shared`。

### 6.2 C 函数指针类型 `extern("C") fn`、回调故障防火墙与异源线程隔离

1. **消除属性位置歧义的类型语法**：
   - 在 `R14 附录 A` `BaseType` 中采用类型构造器前缀 **`extern("C") fn(...) -> R`**（可空形式写 **`(extern("C") fn(...) -> R)?`**，复用 `0x0` 空位优化为 `1P`），不再把仅限声明位的 `@extern("C")` 硬塞进类型表达式；顶层具名回调声明仍可标 `@extern("C") pub fn my_cb(...) -> i32`。
2. **三大 L0 回调安全护栏**：
   - **零捕获转换（`E0603_CLOSURE_CAPTURES_IN_EXTERN_C`）**：仅零捕获函数或零捕获闭包字面量可转为 `extern("C") fn`（有捕获报 `E0603`，提示经 `user_data: raw(mut) void` 传递上下文）；
   - **禁错误通道与跨帧故障拆栈防火墙（`E0604` + `FFI_BOUNDARY_FAULT`）**：`extern("C") fn` 与 `@export_c` 签名严禁带 `! E` 错误通道（报 `E0604`）；运行期自动织入 [`RT-Vol.7` §1](../runtime/07_ffi_firewall_and_os_pal_rt.md) 护栏，若内部触发未捕获故障试图跨 C 栈帧传播，立即升级为致命级 **`FFI_BOUNDARY_FAULT`** 终止进程；
   - **禁触及域局部堆与句柄表（`E0609_DOMAIN_LOCAL_IN_EXTERN_C`）**：传给 C 库的 `extern("C") fn` 回调随时可能被外部库自建的异源 OS 线程（如音频/GUI/网络回调线程）唤起。因此编译器静态检查转为 `extern("C") fn` 的目标函数推导集：**若含 `AllocGC`、`AllocHandle` 或 `AccessDomainLocal`，编译期直接报 `E0609`**（引导回调仅做纯计算、写 `user_data` 或经跨线程 `Channel` / 原子原语投递回 Jenny 工作域）。

### 6.3 `import c` 可重现绑定机制、可变参、`errno` 与并发纤程（`C01`）护栏

1. **`import c "<header>" as <alias>` 与 `Tapestry.toml` `[ffi]` 确定性绑定协议**：
   - 保持现行 [`R04` §5.2](../reference/04_errors_and_effects.md) 与 [`R05` §3.3](../reference/05_modules_blueprints_and_stdlib_surface.md) 的 `[ffi]` 平台无关权限登记（`E0505` / `E0514`；调用 `<alias>.f(...)` 同时引入 `Unsafe` 与 `[ffi].<alias>.effects`，且 `mask [Unsafe]` **绝不消解**宿主能力标签）；
   - **编译期声明来源（保证跨平台 100% 可重现类型检查）**：`[ffi].<alias>` 关联包内受版本控制的绑定描述蓝图（由 `jenny bindgen <header.h>` 离线提取或手写 `.c.jni` 声明文件，如 `[ffi] zlib = { headers = ["zlib.h"], bindings = "ffi/zlib.c.jni", effects = [] }`），使 `jenny check` 在任何无宿主 C 头文件的机器上均确定性可验；C `#define` 数值宏映射为 `pub const`，函数式宏经薄内联 C 桩暴露；静态/动态链接参数归独立构建配置（不污染 `Tapestry.toml`）。
2. **C 可变参数函数与 `errno` 紧邻快照**：
   - 仅在 C 绑定函数声明末尾允许无类型 C 变参记号 `...`（如 `pub fn ioctl(fd: c_int, req: c_ulong, ...) -> c_int`）；调用点每个变参实参须满足 `FfiSafe` 并执行标准 C 默认参数提升（`f32 -> f64`、`bool`/`i8`/`i16`/`u8`/`u16 -> i32`）；
   - `std.ffi.last_os_error() -> i32`：C99 后端在每次 `import c` 调用指令紧邻下一行将宿主 `errno`（Windows 为 `GetLastError()`）快照进纤程局部槽，杜绝被运行时调度器或内存回收系统调用覆盖。
3. **与并发纤程（[`C01`](../candidate/01_concurrency_and_fiber.md)）的交互护栏**：
   - **`mask [Unsafe]` 块内严禁出现 `.await`（报 `E0705` 变体）**：既防止携 `FfiLoan` 借用栈指针跨挂起点后在取消退栈时遭遇内核异步写缓冲 DMA UAF（对齐 [`RT-Vol.7` §2.2](../runtime/07_ffi_firewall_and_os_pal_rt.md)），也防止纤程在 `WorkPool` 跨 OS 线程恢复破坏 C 侧线程局部状态；
   - **阻塞式 C 调用隔离**：可能长时间阻塞 OS 线程的外部 C 调用在纤程池中应经 `std.fiber.spawn_blocking` 卸载至阻塞线程池。

### 6.4 `@repr(C)` `struct` / `union`、位域端序契约与全内存域准入矩阵

1. **语法与字段规则**（保持 `v2` §6.1–§6.4 精华并修正两处细节）：
   - `@repr(C)`（可选附加 `packed`、`pack(K)`、`align(N)`，$N, K$ 为正 2 的幂，违者报 `E0608`）修饰具名非泛型（或实例化后全字段满足 `FfiSafe`）的 `struct` 与上下文关键字 `union`；
   - 内部字段默认全 `pub`（免写 `pub`，支持内联匿名/具名 `struct`/`union` 与位域 `name: IntType : Width` / `_: IntType : 0`），全体字段须满足 `FfiSafe`（`E0601`），禁自定义 `drop`（`E0228`/`E0601`）；读取 `union` 中含 `raw` 指针的字段须位于 `mask [Unsafe]` 内；对位域或 `packed` 低对齐字段取址或作 `mut` 借用传参报 `E0607`；
   - **位域目标 ABI 与端序契约**：`evalLayout` 按当前构建目标三元组（Target Triple，MSVC vs System V ABI、小端 vs 大端）计算位域存储单元排布；规范明示 C 位域跨端序排布相反，网络协议头跨端序解析推荐使用定宽整数掩码移位而非位域直映射。
2. **全内存域准入矩阵（已对齐无品牌 Arena `P-35` 与 `R06` §4.1）**：
   - `@repr(C)` 类型恒满足 `TrivialCopy ∧ ArenaStorable ∧ Boxable ∧ ¬NeedsDrop ∧ ¬IsView ∧ ¬DomainBound ∧ ¬MayContainStrongGc ∧ ¬TreeOnly`：
     - **栈 / `new stack [n]T` / `heap T` / `Vec<T>` / `SlotBuf<T>` / `InlineBuf<T, N>`**：✅ 完全支持；
     - **无品牌 `BumpArena`（`new arena(a) Ipv4Hdr { ... }` / `a.alloc_slice(...)`）**：✅ 完全支持（天然 `ArenaStorable`）；
     - **`handle(own) T` / `gc T` / `@tls static`**：✅ 完全支持；
     - **`shared(mode) T` 与跨线程发送**：不含 `raw` 字段时天然 `Send ∧ Sync` ✅；含 `raw` 字段时默认 `¬Send ∧ ¬Sync`（报 `E0704`），须外包名义类型并经 `@safe_send` / `@safe_sync` 显式担保。

---

## 7. 反向互操作：Jenny 导出 C ABI（`@export_c`、`.h` 自动生成与运行时嵌入）

1. **`@export_c` 硬门禁**：附着于顶层 `pub fn`（可选符号名 `@export_c("jn_foo")`，重名或撞 `__jn_*` 前缀报 `E0605_DUPLICATE_EXPORT_C_SYMBOL`）；所有参数与返回类型须满足 `FfiSafe`（`E0601`，动态库边界零内部句柄/`type_id` 泄漏，对齐 `C02` §B.5 `🔬` #13），严禁带 `! E` 错误通道（`E0604`），自动包裹 `FFI_BOUNDARY_FAULT` 防火墙。
2. **构建产物与 `.h` 自动生成**：`jenny build --emit c | bin | staticlib | cdylib` 与 `Tapestry.toml` 解耦，自动从 `@repr(C)` 与 `@export_c` 蓝图生成标准 C99/C11 `<name>.h`（含 `extern "C"` 与跨平台导出宏）。
3. **外部 C 宿主调用生命周期**：纯计算/`heap` 导出函数零初始化即可被任意 C 线程并发调用；触及 `gc`/`handle`/`@tls` 的导出函数配套导出 `jenny_rt_init` / `jenny_rt_thread_enter` / `jenny_rt_thread_exit`（触发 `R13 §10` 域结束七步清理）并以 OS TLS 析构钩子兜底。

---

## 8. 四张正交微矩阵与 `jrt` 独立预言机设计（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 1 步硬性要求）

### 8.1 微矩阵 1：新构造器 × 参数三态 × 方法接收者脱壳 × 显式 `*p`

| 类型形态 | 默认只读形参 `p: τ` | 可变借用形参 `mut p: τ` | 所有权消费 `own p: τ` | 调内层 `T` 方法/字段 `p.m()` | 前缀 `*p` / `*p = v` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`raw T`** | ✅ 传 `1P` 地址副本，`p` 绑定只读 | ✅ 传调用方指针槽地址，可重指向 `p = q` | ⚠️ `TrivialCopy` 空操作，具名位置写 `own p` 报 **`W0203`** | ❌ **严禁自动脱壳**，一律报 **`E0339`**（仅闭集内建方法可用） | ❌ 报 **`E0345`**（提示 `mask [Unsafe]` 内用 `p.read()`） |
| **`raw(mut) T`** | ✅ 传 `1P` 地址副本（在 `mask [Unsafe]` 内仍可调 `p.write(v)` 写目标内存，不可重绑 `p`） | ✅ 可重指向指针槽 `p = q` | ⚠️ 同上报 **`W0203`** | ❌ **严禁自动脱壳**，报 **`E0339`** | ❌ 报 **`E0345`**（提示 `p.read()` / `p.write(v)`） |
| **`raw? T`** | ✅ 传 `1P` 可空地址副本 | ✅ 可重赋 `p = null` 或新地址，支持 `.take()` | ⚠️ 同上报 **`W0203`** | ❌ 报 **`E0339`**（且未窄化前无 `.read()`） | ❌ 报 **`E0345`** |
| **`raw(mut)? T`** | ✅ 传 `1P` 可空地址副本 | ✅ 可重赋 `p = null` 或新地址，支持 `.take()` | ⚠️ 同上报 **`W0203`** | ❌ 报 **`E0339`** | ❌ 报 **`E0345`** |

### 8.2 微矩阵 2：新构造器 × 协变/可空提升、错误传播、`dyn` 擦除、泛型约束与 `impl`

| 类型形态 | 隐式类型兼容 / 可空提升 | 错误/可空传播（`!` / `?` / `catch`） | `dyn Trait` 擦除 | 泛型内建标记满足性 | `impl` 目标良构 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`raw T`** | 升至 `raw? T` ✅；入 `raw(mut) T` ❌ `E0345`；`raw T?` ❌ `E0304`/`E0305` | 作 `raw T ! E` 成功值 ✅；裸写 `p?` ❌ `E0345`（非可空） | ❌ 指针自身不作 `dyn`（除非本包自定义 `Trait` 显式 `impl MyTr for raw Node`） | `NonView` ✅, `Boxable` ❌ (`IsRefCtor`), `TrivialCopy` ✅, `ArenaStorable` ✅, `Send`/`Sync` ❌, `FfiSafe` 视 `T` | 固有 `impl` ❌ `E0105`/`E0516`；非本包 `Trait` ❌ `E0513` |
| **`raw(mut) T`** | 升至 `raw T`、`raw(mut)? T`、`raw? T` 均 ✅；`raw(mut) T?` ❌ `E0304`/`E0305` | 作 `raw(mut) T ! E` 成功值 ✅；裸写 `p?` ❌ `E0345` | 同上 | 同上 | 同上 |
| **`raw? T`** | 接纳 `null`、`raw T`、`raw(mut) T`、`raw(mut)? T` ✅；`raw?? T` 为宽带外层可空 | 在返回可空函数中 `p?` 解包得 `raw T` ✅；`p ?? fallback` ✅ | ❌ `E0302` / `E0512` | `NonView` ✅, `Boxable` ❌ (`IsNullable`), `TrivialCopy` ✅, `ArenaStorable` ✅, `Send`/`Sync` ❌, `FfiSafe` 视 `T` | 同上 |
| **`raw(mut)? T`** | 升至 `raw? T` ✅；接纳 `null`、`raw(mut) T` ✅；拒收只读 `raw T` ❌ `E0345` | 在返回可空函数中 `p?` 解包得 `raw(mut) T` ✅；`p ?? fallback` ✅ | ❌ `E0302` / `E0512` | 同上 | 同上 |

### 8.3 微矩阵 3：新构造器 × 模式匹配、可空窄化、块出口寿命归属（`Locals(B)`）

| 类型形态 / 来源 | 结构/变体模式 `is Node{..}` | `null` / `some(q)` 模式与 `!= null` 窄化 | 外源句柄裸指针（`Origin = ∅`）块出口 | 借用型裸指针（`FfiLoan(root)`）块出口 | `Temp_ffi` 投影视图块出口 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`raw T` / `raw(mut) T`** | ❌ 直接匹配内层模式报 **`E0345`** | ❌ 非可空类型写 `is null` / `is some` / `== null` 报 **`E0345`** | ✅ 可自由 `return`、赋给外层变量或写入私有字段 | ❌ 紧邻 `mask [Unsafe]` 块出口拦截：`return` 报 **`E0207`**，入外层绑定/字段报 **`E0202`** | N/A（自身非视图，对应 `slice_from` 见右列） |
| **`raw? T` / `raw(mut)? T`** | ❌ 直接匹配内层报 **`E0345`**；外层壳匹配 `some(q)` 后 `q` 为非空 `raw T` / `raw(mut) T` ✅ | ✅ `if p != null`、`guard p != null else`、`if p is some(q)`、`match p { null -> .. some(q) -> .. }` 均精确窄化为非空 | ✅ 同上 | ❌ 同上（包装进 `raw? T` 不洗白 `FfiLoan(root)` 令牌！） | `slice_from` / `cstr_from_ptr` 产出的视图：块尾 `return` 报 **`E0207`**，入外层变量报 **`E0202`**，入结构体字段报 **`E0203`** |

### 8.4 微矩阵 4：跨模块同名异源、类型别名展开与配对 `.jni` / `.jn` 一致性

| 场景维度 | `@repr(C) struct / union` | `@repr(C) extern struct`（不透明） | `type` 别名展开（如 `type CP<T> = raw T`） | 配对 `.jni` 与 `.jn` 一致性（`E0114` / `E0519`） |
| :--- | :--- | :--- | :--- | :--- |
| **同包/跨包同名异源** | 按声明身份键 `(pkg, mod, Name)` 名义区分，两个模块的同名 `@repr(C) struct Pt` **互不赋值兼容**（报 `E0345`），防跨头文件混指 | 同左，名义强隔离（`raw mod_a.Ctx` 传给 `raw mod_b.Ctx` 报 `E0345`，须显式 `.cast()`） | 透明展开后按内层 `T` 的声明身份键判定同一性（`raw(mut) T` 与 `raw T` 在 `typeSame` 中按 `params` 严格区分，对齐 `D316`） | `.jni` 标 `@repr(C)` 后字段默认 `pub`；`.jn` 可省略重述结构体，若重述则字段名/序/类型/位宽/`align` 须完全一致（无论 `.jn` 写不写冗余 `pub` 均视为 `pub`，不报 `E0114`） |
| **包内外可见性与实例化检查** | 导出 `pub` 后跨包可直接按值构造与全字段读写；未标 `pub` 报 `E0347` | 跨包仅可作 `raw` 内层，任何位置调 `sizeof` 报 `E0340` | 无约束泛型别名 `CP<str>` 报 `E0203`、`CP<i32?>` / `CP<raw i32>` 报 `E0305`；单目标别名定义处即报 `E0304` | `@safe_send("...")` / `@safe_sync("...")`、`@export_c` 为声明属性：`.jni` 必写，`.jn` 可省略继承，若两侧都写则参数须一致（否则 `E0114`） |

### 8.5 `jrt` 独立预言机设计：虚拟外源内存影子池（`ForeignShadowArena`）

为履行 [规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 1 步“写明 `jrt` 怎样独立检出每类违例”的要求，在进入 C99 后端前，`compiler/runtime/jrt.ts` 建立确定性 **`ForeignShadowArena`** 测试与差分模糊预言机：

1. **指针运行时表示**：在 `jrt` 中，每个非空 `raw` 值表示为 `{ allocId: number, offset: number, readonly: boolean, alignReq: number, loanToken?: number }`（`null` 表示为 `{ allocId: 0, offset: 0 }`），底层配一张外源分配表 `{ bytes: Uint8Array, typedSlots: Map<number, Value>, alive: boolean, pinnedBy: number }`；
2. **逐类违例的 100% 独立检出**：
   - **空指针解引用**：对 `allocId == 0` 调 `read`/`write`/`slice_from` 立即抛预言机故障 `[FFI_NULL_DEREF]`；
   - **外源越界与释放后使用（UAF）**：测试桩 `jrt_c_malloc` / `jrt_c_free` 翻转 `alive = false`，越出 `[0, bytes.length)` 或 `alive == false` 访问立即抛 `[FFI_OUT_OF_BOUNDS]` / `[FFI_UAF]`；
   - **只读篡改**：经 `raw T` `cast` 或旁路写入 `readonly == true` 目标时抛 `[FFI_WRITE_READONLY]`；
   - **未对齐解引用**：`offset % alignof(T) != 0` 时调 `read`/`write` 立即抛 `[FFI_MISALIGNED_ACCESS]`；
   - **借用冻结窗口绕过**：`as_ptr` / `as_mut_ptr` 在进入时压入宿主独占/冻结标签栈（复用 `P38-2` 标签栈机制），若静态检查器存在漏报使块内修改/释放了宿主容器，`jrt` 立即抛 `EXCLUSIVE_VIOLATION` / `[STALE_REF]`！

---

## 9. 正反例现状与落地后行为对照表

| # | 场景 | 代码要点 | 现状实测（`--allow-vnext`） | `P-02 v3` 落地后（`check` / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| **N1** | 围栏外直接读取裸指针或点取字段 | `fn f(p: raw Node) -> i32 { return p.x }` / `{ return p.read().x }` | `p.x` **0 诊断漏放**（`FFI-P6`）！ | `p.x` 报 **`E0339`**（禁自动脱壳）；无 `mask [Unsafe]` 调 `p.read()` 报 **`E0204`** |
| **P1** | `raw(mut) T` 判空窄化并在 `mask [Unsafe]` 内读写 | `fn set(p: raw(mut)? i32) { guard p != null else { return }; mask [Unsafe] { p.write(p.read() + 1) } }` | `raw(mut)` 解析报 **`E0105`**（`FFI-P3`） | `check` **0 诊断**；`jrt` 传入非空槽值 `+1`，传入 `null` 安全早退 |
| **N2** | 借用型裸指针逃出 `mask [Unsafe]` 窗口 | `var v: Vec<u8> = ...; val p = mask [Unsafe] { v.as_ptr() }` | `as_ptr` 未登记报 `E0339` | 块尾流出报 **`E0202`**（若直接 `return` 报 **`E0207`**），静态封死悬垂裸指针 |
| **P2** | 封装 C 对象的 `as_bytes` 经 `ffi.borrow_slice` 零拷贝返回 | `MmapFile.as_bytes(self) -> []u8 { mask [Unsafe] { return ffi.borrow_slice(self, self.ptr, self.len) } }` | 无该原语 | `check` **0 诊断**，自动推导 `Place(self) -> ret`；调用方持切片期 `drop mmap` 报 **`E0202`** |
| **N3** | C 函数参数直接写定长数组 `[4]i32` 或传 `String` | `import c` 绑定声明 `pub fn bad(a: [4]i32, s: String)` | 未检签名类型 | 静态报 **`E0601_NOT_FFI_SAFE`**（引导数组形参改写 `raw i32`、`String` 改经 `CString`） |
| **N4** | 传给 C 的 `extern("C") fn` 回调内带捕获或分配 `gc` | `val cb: extern("C") fn() -> void = fn() { val _ = new gc Node{} }` | 无该语法 | 带捕获报 **`E0603`**；带 `! E` 报 **`E0604`**；含 `AllocGC`/`AllocHandle` 报 **`E0609`** |
| **N5** | 无 `Unsafe` 授权的包伪造 `@safe_send` | `[package] allow_effects = []` 内写 `@safe_send("...") pub struct Fake { p: raw u8 }` | `@safe_send` 报 `E0112` | 静态报 **`E0204_EFFECT_GRANT_VIOLATION`** |
| **P3** | `CStr` / Windows `WCString` 校验内部 `\0` 与往返转换 | `WCString.from_str("a\0b")` vs `WCString.from_str("hello")?.to_string()?` | 无该类型 | 前者返回 **`err(NulError.InteriorNul)`**；后者 `jrt` 往返得 `"hello"` |

---

## 10. 落地触点、新增诊断码与属性登记预览

### 10.1 新增码族 `E06xx` 与诊断码表（[`R15`](../reference/15_diagnostics_registry.md)）

在 [`R15` §1](../reference/15_diagnostics_registry.md) 码族表中正式增设 **`E06xx`：外源内存 `raw`、C ABI 布局 `@repr(C)` 与 FFI 互操作门禁**（同时将 `R15` 中长期悬空未用的预留码 `E0510_UNDECLARED_RT_INTRINSIC` 评估退役或归口，见 `P02-Q12`）：

| 诊断码 / 故障名 | 全名 / 级别 | 触发条件 |
| :--- | :--- | :--- |
| `E0601` | `E0601_NOT_FFI_SAFE` | `import c`、`@export_c`、`extern("C") fn` 签名（含参数/返回位裸写 `[N]T`）或 `@repr(C)` 成员使用了不满足 `FfiSafe` 的类型，或按值使用不透明 `extern struct` |
| `E0602` | `E0602_EMPTY_REPR_C_STRUCT` | 带花括号的 `@repr(C) struct / union` 无任何字段（不透明前向声明应写无花括号的 `@repr(C) extern struct Name`） |
| `E0603` | `E0603_CLOSURE_CAPTURES_IN_EXTERN_C` | 将含环境捕获的闭包转换为 `extern("C") fn` 函数指针 |
| `E0604` | `E0604_ERROR_CHANNEL_IN_EXTERN_C` | `extern("C") fn` 或 `@export_c` 函数签名携带 `! E` 错误通道 |
| `E0605` | `E0605_DUPLICATE_EXPORT_C_SYMBOL` | 同一构建目标内 `@export_c` 导出符号重名，或与运行时 `__jn_*` / `jenny_rt_*` 保留名冲突 |
| `E0606` | `E0606_INVALID_BITFIELD` | 非 `@repr(C) struct` 使用 `: width` 位域、基底类型非定宽整数/`bool`，或位宽越界 |
| `E0607` | `E0607_UNADDRESSED_FIELD_BORROW` | 对 `@repr(C)` 位域字段或 `packed` 低对齐字段调用 `ptr_to`/`mut_ptr_to` 或作 `mut` 借用传参 |
| `E0608` | `E0608_INVALID_REPR_ALIGN_OR_PACK` | `@repr(C, align(N) / pack(K))` 或字段 `align(N)` 参数非正 2 的幂，或违反自然对齐规则 |
| `E0609` | `E0609_DOMAIN_LOCAL_IN_EXTERN_C` | 转为 `extern("C") fn` 的回调函数推导集含有 `AllocGC`、`AllocHandle` 或 `AccessDomainLocal` |
| `FFI_BOUNDARY_FAULT` | 运行期致命级故障 | `extern("C")` 回调或 `@export_c` 导出函数内部发生未捕获故障试图跨 C 栈帧传播时立即终止进程 |

### 10.2 属性登记更新预览（[`R16`](../reference/16_attributes_registry.md) 七列标准格式）

| 属性 | 状态 | 类别 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `@repr` | vnext | 声明 | StructDecl（扩含 UnionDecl） | `C`，可选附加 `packed`、`pack(K)`、`align(N)` | C02 Part B | C ABI 纯数据布局契约（字段默认全 `pub`、限 `FfiSafe`，含不透明 `extern struct`） |
| `@export_c` | vnext | 声明 | FnDecl | 可选一个非空字符串字面量（缺省取函数名） | C02 Part B | 将顶层 `pub fn` 按宿主 C ABI 导出并自动生成 `.h` 头文件声明 |
| `@extern` | vnext | 声明 | FnDecl | 一个字符串字面量（`"C"`） | C02 Part B | 声明具名零捕获函数采用宿主 C 调用约定并织入故障与域局部防火墙 |
| `@safe_send` | vnext | 声明 | StructDecl | 一个必填非空字符串字面量（审计理由） | C02 Part B、R06 §6.1 | 担保名义结构体的直接 `raw` 字段可跨线程发送（须包具 `Unsafe` 授权，非 `raw` 字段仍递归查 `Send`） |
| `@safe_sync` | vnext | 声明 | StructDecl | 一个必填非空字符串字面量（审计理由） | C02 Part B、R06 §6.1 | 担保名义结构体的直接 `raw` 字段可多线程共享只读访问（须包具 `Unsafe` 授权，非 `raw` 字段仍递归查 `Sync`） |

### 10.3 文法与全仓触点清单

- **文法（`R14 附录 A`）**：① `RefCtor` 扩为 `"raw" , [ "(" , "mut" , ")" ]`；② `BaseType` 增加 `"extern" , "(" , StringLit , ")" , "fn" , ...`；③ `TopLevelDecl` 增加 `@repr(C)` 限定的 `UnionDecl`、`ExternStructDecl` 及 `ReprCFieldItem`（位域、字段 `align(N)`、内联 `struct`/`union`）；④ C 绑定声明支持尾置无名 `...` 变参。
- **内建与标准库**：`library/builtin/{scalars,marker,domains,string,vec,slots,arena}.jni`（删 `ptr<T>`，入 `RawPtr<T>`/`RawMutPtr<T>`、`FfiSafe`、`.as_ptr`/`.as_mut_ptr`）；新建 `library/std/ffi/`（`c_*` 别名、`ptr_to`/`slice_from`/`borrow_slice`/`drop_in_place`/`last_os_error`、`CStr`/`CString`、`WCStr`/`WCString`）。
- **规范卷**：将 [`C02`](../candidate/02_domain_boundary_and_ffi.md) 改写升格为正式章 `R18`（或保留章号升成熟度为“现行”），同步更新 `R02 §8`、`R04 §5`、`R06 §3/§4/§6`、`R07 §10`、`R08 §2.3/§2.5`、`R09 §2/§3`、`R14`–`R17`、`C01 §8` 与 [`RT-Vol.7`](../runtime/07_ffi_firewall_and_os_pal_rt.md)。
- **编译器、形式化与运行时**：`rd_parser.ts`、`builtin_sync.ts`、`type_id.ts`、`predicates.ts`、`decl_check`（封死 `raw` 成员脱壳漏洞 `FFI-P6`）、`ownership_checker.ts`（`FfiLoan` 与 `Temp_ffi`）、`effect_inferencer.ts`、`jrt.ts`（`ForeignShadowArena`）、`formal/`（`E42` 同步 `raw(mut)` 与 `FfiSafe` 谓词）及 C99 后端 / `jenny bindgen`。

---

## 11. 实施拆分与回测反查

1. **分四切片递进实施（阶段 4 `S4.1`–`S4.2`）**：
   - **`S4.1a`（`ptr<T>` 合并、`raw(mut) T` 类型系统、封堵 `FFI-P6` 脱壳漏洞与四微矩阵静态检查）**：落真值源、静态检查器与 Lean `E42` 同步；
   - **`S4.1b`（`std.ffi` 桥接原语、`CStr`/`WCStr` 与 `jrt` `ForeignShadowArena` 预言机）**：在 `jrt` 跑通全部 FFI 正反例语料与借用窗口差分模糊测试；
   - **`S4.1c`（`@repr(C)` `union`/位域/`align`、`extern("C") fn` 与 `Tapestry.toml` `[ffi]` 绑定加载）**；
   - **`S4.2`（C99 原生后端联调、`@export_c` `.h` 生成、`libjenny_rt` 边界防火墙与 `jenny bindgen`）**。
2. **回测反查（[`regression_catalog.md`](../tests/regression_catalog.md)）**：触及 `A0`（外部担保边界）、`A3`–`A7`（借用窗口冻结、宿主锚定溯源、非移动地址承诺）、`A12`/`A14`（`E0609` 域局部隔离、`@safe_send` 递归检查与 `Phantom<T>` 联动）；必跑 `E1`–`E16`、`E40`、`E42`、`E45`、`E46`。

---

## 12. 集中待裁定项（`P02-Q1`～`Q13`）

| 编号 | 议题 | 选项对比 | 推荐方案 |
| :---: | :--- | :--- | :--- |
| **`P02-Q1`** | `C02` Part A 跨域深拷贝通道处置 | **A. 整节裁撤**，统一走 `R08 §2.2.1` 单层拆盒 `new <域> own *p` 与用户显式构造方法；**B. 保留自由函数 `gc_from`** | **推荐 A**（消解 `🔬` #1–#7，零运行期查环魔法） |
| **`P02-Q2`** | `ptr<T>` 与 `raw T` / `raw(mut) T` 合并 | **A. 删除 `ptr<T>` 与 `pointer_primitive`**，统一用 `@builtin(ref_ctor)` 的 `RawPtr<T>` / `RawMutPtr<T>` 承载内建布局与裸指针方法；**B. 维持双轨** | **推荐 A**（单一真值源最简，实测对存量用户代码零影响） |
| **`P02-Q3`** | C 二级指针（如 `char**`、`sqlite3**` 输出参）的 Jenny 表达 | **A. 维持 `R02 §8` 引用构造器不直接嵌套铁律**，C 二级指针统一通过传递局部 `var h: raw? Sqlite3 = null` 的 **`ffi.mut_ptr_to(mut h)`**（此处仅对 `raw` 允许一层 **`raw(mut) (raw? T)`** 特例，或用单字段 `@repr(C) struct OutPtr<T> { pub p: raw? T }`）；**B. 仅对 `raw` 放开任意多层直接嵌套 `raw(mut) raw? T`** | **推荐 B（仅对 `raw` 构造器内层放开嵌套 `raw` / `raw?`）**：C API 中 `sqlite3_open(path, &db)`、`strtod(s, &endptr)`、`char** argv` 极高频；`raw` 纯为 `1P` 平凡地址无所有权壳，放开 `raw` 套 `raw`/`raw?` 可避免海量包装结构体样板 |
| **`P02-Q4`** | `raw T` 上是否开放前缀 `*p` 解引用语法糖 | **A. 不开放 `*p`**（维持 `E0345`），强制在 `mask [Unsafe]` 内写显式 `.read()` / `.write(v)`；**B. 在 `mask [Unsafe]` 内允许 `*p` 等价于 `p.read()`** | **推荐 A**：显式方法与安全层的 `*heap_box` / `*guard` 视觉隔离，防止误读 |
| **`P02-Q5`** | C 对象融入 Jenny 内存模型的路径 | **A. 不向用户开放 `@builtin`**，采用 `std.ffi.{borrow_slice, borrow_mut_slice, drop_in_place}` + `@safe_send`/`@safe_sync`（C 引用计数对象走 `UniqueMove + Clone`）；**B. 开放受限子集 `@builtin`** | **推荐 A**：守住 `allow_effects = ["Unsafe"]` 双门禁与 `.jni` 纯净性 |
| **`P02-Q6`** | C 函数指针的类型语法 | **A. `extern("C") fn(...) -> R`**（可空写 `(extern("C") fn(...) -> R)?`）；**B. `c_fn(...) -> R`** | **推荐 A**：`extern` 复用现有不透明结构体上下文词，语义自解释且未来可扩展其他 ABI（如 `"system"`） |
| **`P02-Q7`** | `import c` 签名参数位的定长数组 `[N]T` | **A. 禁止在 FFI 函数参数/返回位裸写 `[N]T`（报 `E0601`）**，仅允许在 `@repr(C) struct/union` 字段内写内联 `[N]T`；**B. 参数位自动退化为 `raw T`** | **推荐 A**：彻底防止 C 函数静默篡改调用方只读数组值 |
| **`P02-Q8`** | `extern("C") fn` 回调的域局部隔离 | **A. 静态禁止回调推导集含 `AllocGC` / `AllocHandle` / `AccessDomainLocal`（报 `E0609`）**；**B. 允许并在每次回调入口动态查 TLS 懒初始化堆域** | **推荐 A**：C 异源线程回调常为实时音频/I/O 线程，懒建孤儿 GC 堆域隐患极大；纯计算/通道投递最安全零开销 |
| **`P02-Q9`** | `CStr` / `WCStr` / `WCString` 的模块归属与 UTF-16 错误码 | **A. 统一归入 `std.ffi`**，新增 `ffi.NulError`，并在内建 `StrError` 增补 `InvalidUtf16` 变体；**B. 放入 `builtin`** | **推荐 A**：只有跨 C / Win32 边界的代码才用零结尾串，放 `std.ffi` 不膨胀全局预置空间 |
| **`P02-Q10`** | `import c` 的头文件声明解析方式 | **A. 离线 `jenny bindgen` 生成入库的 `.c.jni` 绑定声明文件**（`Tapestry.toml` `[ffi]` 指向它，100% 跨平台可重现检查）；**B. 编译期实时调用宿主 libclang 解析系统头文件** | **推荐 A**（辅以 `jenny bindgen` 工具一键生成）：保证无 C 工具链环境与 CI 跨平台 `jenny check` 100% 确定性 |
| **`P02-Q11`** | `mask [Unsafe]` 内是否禁止 `.await` | **A. 静态禁止 `mask [Unsafe]` 块内出现 `.await`（报 `E0705` 变体）**；**B. 仅禁 `FfiLoan` 跨 `.await`** | **推荐 A**：`mask [Unsafe]` 块应保持短小同步原子临界窗口，简单且彻底杜绝跨线程迁移与取消 DMA UAF |
| **`P02-Q12`** | 新增 FFI 诊断码族归属与预留码 `E0510` 处置 | **A. 在 `R15 §1` 正式新立 `E06xx` 码族**（`E0601`–`E0609`），并将无人使用的历史预留码 `E0510` 标为 `退役`；**B. 全部挤入 `E0521`+** | **推荐 A**：FFI 规则体量独立，`E06xx` 码族清晰直观 |
| **`P02-Q13`** | `C02` 转正后的正式参考章号 | **A. 升格为正式参考第五篇或第三篇末章 `R18`（`reference/18_ffi_and_foreign_memory.md`）**；**B. 并入 `R05` / `R07`** | **推荐 A**：独立成章 `R18` 不打乱既有 `R01`–`R17` 编号锚点 |

---

## 附录 A：`v2 → v3` 全面复盘与修订对账表（2026-12-06）

| # | `v2` 原文问题 / 空白点 | `v3` 修订处置位置与内容 |
| :-: | :--- | :--- |
| 1 | 全文误用专司序列下标免检证明的 `uncheck(ffi) { ... }` | §3.3、§4 全文统一改为现行 `R04 §5.3` / `C02 §B.2` 已裁定的 **`mask [Unsafe] { ... }`**（及函数头 `mask [Unsafe]`） |
| 2 | 内部 `ptr<T>` 与 `raw T` 重复，且 `raw T` 方法无 `builtin` 宿主挂点 | §3.1 退役 `ptr<T>` 与 `pointer_primitive`，统一以 `@builtin(ref_ctor)` `RawPtr<T>` / `RawMutPtr<T>` 承载内建布局与实例方法 |
| 3 | 基线实测检出 `--allow-vnext` 下 `p: raw Node` 在无 `mask` 时可静默 `p.x` 脱壳（`FFI-P6`） | §3.3 与 §8.1 微矩阵 1 明文锁死 **`raw T` / `raw(mut) T` 严禁自动脱壳（报 `E0339`）**，且 `R14` 补入 `raw(mut)` 产生式（修 `FFI-P3`） |
| 4 | 封装 C 缓冲的对象因 `Temp_ffi` 无法从 `as_bytes(self) -> []u8` 返回视图，且用户不可用 `@builtin` | §4.2 新增受 `mask [Unsafe]` 保护的宿主锚定原语 **`ffi.borrow_slice` / `borrow_mut_slice` / `borrow_str_unchecked`**，自动经 `FlowImpl` 推导 `Place(self) -> ret`；§4.3 新增 `ffi.drop_in_place<T>` 自动传导 `DropEff(T)` |
| 5 | `C02 §B.2`“`mask` 内禁逃逸”与 `§B.3(a)`“对象可持 `raw` 字段”矛盾，且 `v2` 留了未受控的 `detach_lifetime()` 后门 | §4.1 精确拆分为**借用型裸指针 `FfiLoan(root)`（严禁逃出块，删 `detach_lifetime`）**与**无源外源句柄裸指针（允许存入私有字段封装为 `UniqueMove` 对象）** |
| 6 | 残留已废除的 Arena 品牌 `new arena('a)`、旧切片长度 `i64`、只读切片取 `as_mut_ptr`、`E0301` 误引及 `{ *gc_pt }` 语法 | §2.2、§4.1、§4.2、§6.4 全量对齐 `P-35`（无品牌 Arena）、`P-17`/`G-37`（`isize` + `BAD_LENGTH`）、`P-38`（仅 `mut []T` 与 `mut` 容器有 `as_mut_ptr`）及 `R06 §4.1` |
| 7 | `raw.from_addr<T>(...)` 违反 `RefCtor` 词法与关联路径禁带泛型实参规则 | §4、§5 将自由原语统一收口至标准库 **`std.ffi`** 模块（`ffi.from_addr<T>(addr)` 合法走自由函数泛型调用） |
| 8 | 类型位写 `@extern("C") fn` 与 `R14` 属性附着位置冲突 | §6.2 改为无属性歧义的类型构造语法 **`extern("C") fn(...) -> R`** 与 `(extern("C") fn(...) -> R)?` |
| 9 | 允许 `[N]T` 在 C 函数参数位自动退化为指针，破坏 Jenny 数组只读值语义 | §6.1 严禁在 FFI 函数参数/返回位裸写 `[N]T`（报 `E0601`），仅允许在 `@repr(C) struct/union` 字段内写内联 `[N]T` |
| 10 | `@safe_send` / `@safe_sync` 漏登属性表、缺 `Unsafe` 门禁且泛型下会误豁免非 `raw` 字段 | §4.4、§10.2 补齐 `R16` 七列登记、强制要求包具备 `allow_effects = ["Unsafe"]`（`E0204`），且仅豁免直接 `raw` 字段（递归保留 `Phantom<T>` 检查） |
| 11 | 卷首补记了 `CStr` 与 Windows `WCStr` / `WCString`，但正文 0 字未写 | §5.3、§5.4 完整补齐 `CStr`/`CString`、`WCStr`/`WCString`、`NulError` 与 `with_wcstr` 512B 栈内联缓冲协议 |
| 12 | 缺少跨平台 C 标量别名与不透明 `extern struct`（与空结构体 `E0602` 冲突） | §5.1 补齐 `std.ffi` 的 `c_long`/`c_char` 等平台透明别名；§5.2 定义无花括号的 `@repr(C) pub extern struct` |
| 13 | 未说明 `import c` 跨平台可重现解析机制、C 变参 `...` 与 `errno` 捕获 | §6.3 确立入库 `.c.jni` + `jenny bindgen` 确定性机制、C 变参默认提升与紧邻 `ffi.last_os_error()` 快照 |
| 14 | 缺少与并发纤程 `C01` 及异源 C 线程回调的交互规则 | §6.2、§6.3 新增 `E0609`（禁 `extern("C")` 回调触及 `AllocGC`/`AllocHandle`）与禁 `mask [Unsafe]` 内 `.await`（`E0705`） |
| 15 | 缺少 SOP 强制要求的四张新构造器正交微矩阵与 `jrt` 独立检出协议 | §8 完整补齐四张零空白格微矩阵（§8.1–§8.4）与 `jrt` `ForeignShadowArena` 预言机（§8.5） |
| 16 | `E0601`–`E0608` 在 `R15 §1` 无对应码族，且 `Temp_ffi` 逃逸码与 `R09 §3.2` 不一致 | §4.2/§8.3 对齐 `R09 §3.2`（`return` 报 `E0207`、外层局部报 `E0202`、字段报 `E0203`）；§10.1 在 `R15 §1` 正式增设 `E06xx` 码族 |

---

## 附录 B：独立评审（claude-acceptance，2026-12-06）

> 评审对象：`v3`（提交 `c907221c`）。按[规范变更 SOP](../../../rules/spec_change_sop.md) 第 2 步第 1 条，对现状断言做了实测，并逐条核对了引用的规范条文与诊断码登记。**结论：暂不宜拍板，须修订到 `v3.1` 后复审。** 共 Blocker 2 项、Major 5 项、Minor 6 项。

### B.1 已核实无误的部分

- §1.2 六个基线探针在当前 `develop`（`1d76f7cf`）上重跑，结果与提案一致：`FFI-P1` 默认 2 条 `E0109`、`--allow-vnext` 0 诊断；`FFI-P3` `raw(mut)` 报 `E0105`；`FFI-P4` `ptr<i32>` 报 `E0339`；`FFI-P5` `*p` 报 `E0345`；**`FFI-P6` 在 `--allow-vnext` 下 `p.x` 确实 0 诊断放行**。
- 任务日志 §2 的四项真值源检查、`spec_audit`、`docs_audit --all` 重跑均退出码 `0`。
- R15 当前没有 `E06xx` 码，新立码族不撞号；`E0510` 确为“预留”状态。
- `R06 §6.1` 第 4 行（`raw U` 默认 `¬Send ∧ ¬Sync`）、`R04 §5.2` 的 `[ffi]` 双轨校验、`R09 §3.2` 的 `E0207`/`E0202`/`E0203` 三分出口码，引用均准确。

### B.2 Blocker

**B-1　`raw T` 的内层约束在三处互相矛盾（§3.1、§3.2、`P02-Q3`，并波及 `P-39`）**

- §3.2 层一规定 `raw T` 内层须 `Boxable`（泛型内层缺约束报 `E0515`；`raw heap U`、`raw raw U`、`raw U?` 报 `E0304`）。
- §3.1 又要把 `vec.jni`、`slots.jni`、`arena.jni`、`string.jni`、`marker.jni` 里全部 `ptr<T>` 改写为 `raw T`。但 `Vec<T: NonView>` / `SlotBuf<T: NonView>` 的 `T` 可以是 `heap Node`、`i64?` 这类非 `Boxable` 类型；按 §3.2，`Vec<heap Node>` 的内部字段 `data: raw heap Node` 会报 `E0304`/`E0305`。实测 `struct G<T: Boxable> { x: T }` 代入 `gc Node` 报 `E0515`（“引用构造器不满足 `Boxable`”），说明这条规则会实打实地拦下来。
- `P02-Q3` 推荐 B（对 `raw` 放开 `raw(mut) raw? T` 嵌套），与 §3.2 正文、§8.2 微矩阵中的 `E0304` 写法直接冲突；§3.2 给的替代写法“经 `type RawPtrAlias` 包装”也不成立：`E0304` 明确包括“别名展开后”的形态。
- `P-39` 的 `RawVec<T: NonView> { ptr: raw(mut) T }`（其 §4 N4）按本提案 §3.2 在定义处就报 `E0515`。

**建议**：只定一条内层规则，三处同步。可以考虑把内层约束放宽到 `NonView`：`raw` 只是地址，没有所有权壳，`Boxable` 排除引用构造器和可空的理由（防止嵌套所有权壳）不适用于它。这样 `ptr<T>` 合并、C 二级指针（`Q3`）和 `P-39` 的裸缓冲容器可以一起解决。请作为一条待裁定项交用户拍板，正文不要预设结论。

**B-2　`CString` / `CStr` / `WCString` 用本提案给出的原语写不出来（§5.3、§5.4 与 §4.1 冲突）**

- `CString.as_ptr(self) -> raw c_char mask [Unsafe]`：按 §4.1，`as_ptr` 产出的是 `FfiLoan(root)`，“严禁逃出该 `mask [Unsafe]` 块（不得 `return`）”，函数头 `mask` 的窗口就是整个函数体，所以这个方法体本身就违反 §4.1。另外，按 `R04 §5.3`，函数头 `mask [Unsafe]` 会把 `Unsafe` 消解在函数内部，调用方因此不需要 `Unsafe`，与注释“需 `mask [Unsafe]`”、§4.1“仅限 `mask [Unsafe]` 内调用”相反。`CStr.as_ptr`、`WCString.as_ptr` 同理。
- `CStr` 声明为“`IsView = true`，16B `{ ptr: raw u8, len: isize }`”。按结构归纳，由 `raw u8` 与 `isize` 组成的 `struct` 不是视图（`R06 §6.1` 第 2 行要求“含视图字段”），“携带内部生命周期令牌”在现行规范里没有对应机制。

**建议**：二选一并写明。(a) `CStr`/`WCStr` 做成内建视图类型，`as_ptr` 登记为内建方法（与 `Vec.as_ptr` 同一机制）；(b) 在 `std.ffi` 增加一条能把 `FfiLoan` 的窗口交给调用方的受控原语，并给出它的流向契约。如果选 (b)，`CStr` 改为 `{ bytes: []u8 }` 才能按结构归纳成为视图。

### B.3 Major

**M-1　`FfiLoan` 的来源追踪落在非视图类型上，规范没有这套机制，现写法也容易被绕过（§4.1、§8.3）**
`raw T` 定为 `IsView = false`，但 §4.1 要求编译器追踪它的 `FfiLoan(root)` 来源并拦截逃逸。`R09` 的 `Origin` 只定义在视图上。按现文本，`v.as_ptr().addr()`（`addr` 不需要 `Unsafe`）得到 `usize`，再经 `ffi.from_addr` 构造，就变成“无源外源句柄”，可以自由逃逸；`.cast`、`.offset` 链、装入 `raw?` 或 `@repr(C)` 字段时的来源传递也都没写清。提案却声称“静态封死悬垂裸指针”。
**建议**：要么把带借用锁的裸指针设计成视图式的令牌类型，给出完整的流向规则（P-38 的 16 类流向逐项对照）；要么把它降格为 `Unsafe` 区内针对诚实代码的静态检查，并删掉“静态封死”一类的表述。

**M-2　`mask [Unsafe]` 的强制性与 `R04 §5` 现行文本不一致，提案默认了其中一种读法（§2.1、§4.1、§9 N1）**
`R04 §5.2` 规定，推导集中残留的 `Unsafe` 只要模块授予里含 `Unsafe` 就合法，`mask` 只是“消除 `Unsafe` 的唯一途径”；`C02 §B.2` 却写“必须圈入 `mask [Unsafe]`”。本提案按“必须在 `mask` 内”来写（§9 N1 期望无 `mask` 调 `p.read()` 报 `E0204`，只在包没有授予 `Unsafe` 时成立；§4.1 的借用窗口在“已授予 `Unsafe`、未写 `mask`”时没有定义）。另外，§4.1 允许无源指针从 `mask` 返回，等于放宽了 `R04 §5.3` 现行的“`mask` 块内获取的底层裸资源严禁逃逸出作用域”，§10.3 只笼统写了“同步更新 `R04 §5`”。
**建议**：按铁律 1 把这两处登记为规范之间的矛盾，请用户裁定 `mask` 是词法强制还是只负责消解；触点清单写明 `R04 §5.3` 那句要怎么改。

**M-3　`borrow_slice` / `borrow_str_unchecked` 的签名不合法（§4.2）**
`<H: UniqueMove | SharedValue, ...>` 在类型并集里写 trait。实测 `fn g<H: UniqueMove | SharedValue>(h: H)` 报两条 `E0343` 和一条 `E0515`（“候选类型集交集为空”）。而且这条限制要解决的问题本来就不存在：`R08 §2.6` 形参落点表把“泛型默认只读形参”归为调用方位置，`Place(host)` 对任何 `H` 都合法。
**建议**：删掉这个约束，或换成现行文法能表达的写法，并改写 §4.2 里引用 `R08 §2.6` 的理由。

**M-4　微矩阵 2 与 §3.3 互相矛盾（§8.2）**
§3.3 规定 `raw T` 不能作固有 `impl` 或 trait `impl` 的目标（`E0516`；R15 登记也写明引用构造器作 trait `impl` 目标报 `E0516`）。§8.2 的“`dyn` 擦除”列却写“除非本包自定义 `Trait` 显式 `impl MyTr for raw Node`”，“`impl` 目标”列又暗示本包 trait 可以。SOP 要求矩阵没有空白格，自相矛盾的格子同样不能交差。
**建议**：按 §3.3 统一，`dyn` 列改为“❌，`raw` 不能作 `impl` 目标（`E0516`），因此没有可擦除的实现”。

**M-5　`FfiSafe` 对“外部注入非法位模式”的处理前后不一（§6.1、§6.4）**
提案以“防外部注入非法位模式破坏穷尽 `match`”为由拒绝 `enum` 和 `char`，却接受 `bool`（以及含 `bool` 字段的 `@repr(C)` 结构体，经 `p.read()` 读入）。C 侧内存里的 `_Bool` 字节可以是 `0`/`1` 以外的值，对 `match b { true -> … false -> … }` 的威胁与 `enum` 相同。另外，“`[N]U` 仅在字段位满足 `FfiSafe`”让一个 trait 的满足与否取决于出现位置，`<T: FfiSafe>` 代入 `[4]i32` 后再放进 `extern("C") fn` 形参，就绕过了 `Q7`。
**建议**：`bool` 要么同样拒绝（跨界用 `u8`），要么规定 `p.read()` 读 `bool` 时做规范化或校验；`[N]U` 的位置限制改成独立的签名检查，不要写进 `FfiSafe` 谓词。

### B.4 Minor

1. §6.3 用“`E0705` 变体”禁止 `mask` 内 `.await`，但 `E0705` 是 `E0705_LOCK_ACROSS_AWAIT`，语义不同，§10.1 也没有登记新码。建议在 `E06xx` 或 `E07xx` 另取一个码。
2. §6.3 的 `std.fiber.spawn_blocking` 在 `C01` 和 `R` 卷里都不存在（全规范目录只有本提案提到它）。要么注明是新增 API，要么删掉。
3. §4.4 让 `@safe_send`/`@safe_sync` 复用 `E0204`。`E0204` 的定义是“效果推导集超出授予”，属性门禁不在这个定义里。建议另取码，或在 R15 的 `E0204` 行里写明扩展。
4. §8.5 `ForeignShadowArena` 没有检出“`gc` 引用藏进未登记的裸内存”的手段（这正是 `P-39` `Phantom<T>` 要防的情形）。建议加一类：`typedSlots` 里出现托管引用、而所属分配没有登记为复合根时，报 `[FFI_UNTRACED_GC_REF]`。
5. `FFI-P6` 是现行检查器的真实漏洞（`--allow-vnext` 下可复现），目前只写在提案里。建议在 `docs/ledger/compiler.md` 登记一行（先重新核对最大 D 号），退役条件写“`S4.1a` 关闭”。
6. 文字：§1.1 第 2 条“雙轨”应为“双轨”；§9 N1 的期望码应注明“包未授予 `Unsafe` 时”。

### B.5 复审要求

`v3.1` 请附对账表，逐项说明 B-1、B-2、M-1～M-5 的处理。B-1 与 M-2 涉及规范之间的取舍，请整理成待裁定项交用户拍板；在用户拍板之前，修订稿不要预设结论。
