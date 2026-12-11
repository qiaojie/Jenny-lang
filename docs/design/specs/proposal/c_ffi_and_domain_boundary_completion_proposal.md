# P-02：C FFI 互操作、外源内存 `raw T` 统一与域际边界（`C02`）闭环提案

- **编号**：P-02
- **状态（2026-12-11 实施完成）**：`FFI-1` 切片（合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`、`raw(mut)`、块级 `mask [Unsafe]` / `@unsafe_api` / `@safe_send` / `@safe_sync`、`FfiSafe` 与关 `D385`）实施单 `T-20261211-ffi-1-raw-phantom-unsafe-api` 自检通过，待独立验收；`FFI-2`～`FFI-4` 留待后续切片 → **本单部分已验收（报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）**
- **状态**：✅ **已整案拍板（`v3.2`，2026-12-06；待阶段 4 `S4.1`–`S4.2` 分步落地）**——① `v3` 对齐 `R01`–`R17` 净版规范升级，见[附录 A](#附录-av2--v3-全面复盘与修订对账表2026-12-06)；② `v3.1` 落实首轮[独立评审](#附录-b独立评审claude-acceptance2026-12-06)及用户 `R-1`～`R-5` 裁定，见[附录 C](#附录-cv31-独立评审修订对账与用户裁定记录2026-12-06)；③ `v3.2` 落实[定点复核](#附录-dv31-定点复核claude-acceptance2026-12-06)及用户同日确认的 `R-2b = A`（`@unsafe_api("前置条件")` 声明属性及 3 条防漏细则，零内建特判闭合 `CString.as_ptr` 与 `std.ffi`）、`R-2c = (a)`（保留 `R14` `MaskClause` 仅语义禁 `Unsafe`）、扩展 `E0613` 覆盖全部 6 个裸内存值/视图原语，并对 `P02-Q1`～`Q15` 全项拍板定案，完整对账与拍板记录见[附录 E](#附录-ev32-定点复核修订对账与整案拍板结论2026-12-06)
- **承接范围补记（2026-12-04，`SC-Q2 = A`）**：[`P-05`](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md) 归档时剥离的 Windows 16 位宽字符载体 `WCStr` / `WCString`（16 位 UTF-16LE、`0x0000` 结尾，底层 `raw u16`，不泛化为 POSIX `wchar_t*`）已在本文 §5.4 完整展开，与 `CStr` / `CString` 同批评审。
- **级别**：A 级语言变更（涉及新引用构造器 `raw T` / `raw(mut) T` 四微矩阵、文法产生式、属性与诊断码登记、`C02` 草案升格）
- **优先级**：**P0（[`C02`](../candidate/02_domain_boundary_and_ffi.md) 草案转正唯一阻塞项）**
- **建议实施阶段**：**`v0.3` 入口 `M0.3.1`（`FFI-1`～`FFI-4`，原 v1 阶段 4 `S4.1`–`S4.2` 前移；接 `M0.2.3` C99 v1 准出后、`std` Wave 1B 开工前集中落地，见 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)）**
- **关联规范与提案**：
  - 正式参考：[`R02` §6/§8](../reference/02_type_system.md)、[`R03` §1/§4](../reference/03_traits_and_generics.md)、[`R04` §5/§6](../reference/04_errors_and_effects.md)、[`R05` §3/§4](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R06` §3/§4/§6](../reference/06_memory_model_and_axioms.md)、[`R07` §10](../reference/07_storage_classes.md)、[`R08` §2/§3](../reference/08_ownership_and_borrowing.md)、[`R09` §3/§4](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)–[`R17`](../reference/17_builtins_registry.md)
  - 候选卷、运行期与协同提案：[`C01`](../candidate/01_concurrency_and_fiber.md)、[`C02`](../candidate/02_domain_boundary_and_ffi.md)、[`RT-Vol.7`](../runtime/07_ffi_firewall_and_os_pal_rt.md)、[`P-01`](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)、[`P-18`](./enum_backing_type_and_discriminants_proposal.md)、[`P-38`](../../archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)、[`P-39`](./container_extensibility_and_inline_buf_proposal.md)
- **拍板前**：不修改任何现行规范卷、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 背景、动机与基线实测

### 1.1 要解决的五项核心问题

[`C02`（`02_domain_boundary_and_ffi.md`）](../candidate/02_domain_boundary_and_ffi.md) 是当前规范体系中**唯一整卷仍处于“草案”状态**的分卷，登记有 13 处 `🔬` 待拍板项；同时早期 `P-02 v2` 起草于 `v0.2` 规范定型之前，与现行 `R01`–`R17` 存在多处结构性脱节：

1. **Part A（跨域自动深拷贝通道）过度设计**：`C02` Part A 曾构想编译器合成 `gc_from` / `heap_from` 自动图克隆（含 `gc -> heap` 动态查环报错），带来 7 处 `🔬` 未决点且违背“不做隐式跨堆魔法”原则；
2. **`ptr<T>` 与 `raw T` 双轨重复**：[`scalars.jni`](../../../../library/builtin/scalars.jni) 中存在阶段 1 末临时引入的内部指针描述类 `ptr<T>`（`pointer_primitive`），物理布局（`1P`）与所有权（`TrivialCopy ∧ ¬NeedsDrop`）与 `raw T` 完全重合，却导致 `raw T` 缺少标准 `P-31` 内建宿主挂接点；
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
| **`FFI-P6`** | **无 `mask [Unsafe]`** 的纯函数写 `fn f(p: raw Node) -> i32 { return p.x }` | 报 `E0109`（门禁挡住） | 🚨 **0 诊断静默放行！**（`member_access` 把 `raw` 当普通引用自动脱壳！） | **实测检出检查器漏洞（已登记台账 [`D385`](../../../ledger/compiler.md#d385)，`S4.1a` 必关）**：放开 `raw` 门禁前，必须锁死“`raw T` 严禁自动脱壳，成员访问只认内建方法闭集”！ |

---

## 2. A/B/C 三角取舍与 Part A 裁定（消解 `C02` `🔬` #1–#7）

### 2.1 A / B / C 三角取舍（遵循 [`design_principles.md`](../../../rules/design_principles.md) 与 [`lessons.md`](../../../rules/lessons.md) 第 1 条）

1. **保 A（低心智负担，C 对象零魔法融入三态与视图体系）**：
   - 砍掉 `C02` Part A 复杂的跨堆图克隆原语；将内部 `ptr<T>` 合并入 `raw T` / `raw(mut) T`；
   - 不向用户开放内部 `@builtin` 属性，通过常规私有 `raw` 字段 + `pub fn drop(own self)` + `std.ffi` 宿主锚定原语（`borrow_slice` / `drop_in_place`），让封装后的 C 资源对外呈现 100% 标准 Jenny 值语义与视图冻结体验（`.jni` 蓝图零特殊属性）。
2. **保 B（L0 安全公理与包级权限边界 100% 闭合）**：
   - **块级词法强制 + `@unsafe_api` 声明契约 + 包授权门禁（`R-2 = A`、`R-2b = A`、`R-2c = (a)` 拍板）**：一切底层 `Unsafe` 操作（内建裸指针访存/偏移与取址、外部 C 调用、读 `@repr(C) union` 字段、以及调用标有 `@unsafe_api("前置条件")` 的函数/方法）必须词法位于语句块 **`mask [Unsafe] { ... }`** 内（块外调用或将 `@unsafe_api` 函数擦除为函数值报 `E0611_UNMASKED_UNSAFE_OP`；书写 `mask [Unsafe]` 块的所在包须含 `"Unsafe"` 授权否则报 `E0204`，声明 `@unsafe_api`/`@safe_send`/`@safe_sync` 须包具 `"Unsafe"` 授权否则报 `E0612`）；
   - 通过**全位模式合法的 `FfiSafe` 自动标记特征**（`R-4 = A`）、**`mask [Unsafe]` 块内直接求值链借用防呆检查 + `jrt` 动态校验**（`R-3 = A`）、**全部 6 个裸槽/裸视图原语的 `¬MayContainStrongGc` 门禁**（`R-5 = A`，`E0613`）与**`@extern("C")` 边界故障与域局部隔离防火墙**，静态拦截只读数组被 C 篡改、非法位模式破坏穷尽 `match`、未追踪裸内存藏匿 `gc` 引用、跨 C 栈帧拆栈及异源 C 线程污染 GC/句柄池。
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
   - 在内建蓝图（`library/builtin/domains.jni`，或拆独立 `ffi.jni`）按标准 `@builtin(ref_ctor)` 模式登记两个非公开关联宿主结构体（与 `GcRef<T>` 同例，宿主声明处不写内层 trait 约束以兼容特殊锚点 `raw void` 与 `raw extern struct`，语义层统一强制 `NonView` 内层规则）：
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
   - `library/builtin/*.jni` 中原使用 `ptr<T>` / `ptr<u8>` 描述内部布局的容器与视图统一改写为 `raw T` / `raw(mut) T` / `raw u8`（因 `raw` 内层统一要求 `NonView`，`Vec<T: NonView>` 与 `SlotBuf<T: NonView>` 内部的 `data: raw(mut) T` 对 `T = heap Node`、`gc Node`、`i64?` 等任意 `NonView` 元素 100% 自洽良构；最底层的 `HeapBox<T>`、`GcRef<T>`、`RawPtr<T>`、`RawMutPtr<T>` 直接写 `addr: usize` 消除布局自递归；`String`/`Vec`/`SlotBuf`/`heap T` 的 `Send`/`Sync` 按 [`R06` §6.1](../reference/06_memory_model_and_axioms.md) 各自专属行判定，不受内部描述字段影响）。

### 3.2 读写分离、显式可空（`raw? T`）与类型良构两层分界（`R-1 = A` 统一内层规则）

1. **读写权限与单向协变**：
   - `raw T`：只读外源指针（对应 C `const T*`）；
   - `raw(mut) T`：可写外源指针（对应 C `T*`）；
   - **隐式协变与可空提升格**：`raw(mut) T ⪯ raw T`、`raw(mut) T ⪯ raw(mut)? T`、`raw T ⪯ raw? T`、`raw(mut)? T ⪯ raw? T`（传递得 `raw(mut) T ⪯ raw? T`）；反向从只读变可写或从可空变非空一律禁止（报 `E0345`）。
2. **显式可空表示与内层可空防歧义（拍板 `C02` `🔬` #8 = `raw? T` / `raw(mut)? T`，协同 `R-1 = A`）**：
   - `raw T` 与 `raw(mut) T` 静态非空（直接赋 `null` 报 `E0345`）；
   - 可能为 C `NULL`（`0x0`）的指针必须声明为 **`raw? T`** 或 **`raw(mut)? T`**（利用 `0x0` 空位优化，物理大小保持 $1P$：`64` 位 `8B` / `32` 位 `4B`，零空间膨胀）；
   - 读取或传入非空 `raw T` 形参前必须经 `guard p != null else { ... }`、`if p != null` 或 `if p is some(nn)` 窄化为非空指针，编译期根绝忘记判空的 `NULL` 解引用；
   - **指向可空值的指针与 `W0304` 语法防歧义**：因 `raw` 内层放宽至 `NonView`，`raw (U?)` / `raw(mut) (U?)` 合法表示“非空地址指向可空值槽位 `U?`”（支撑 `Vec<i64?>` 内部缓冲等）。若源码未加括号直接裸写 `raw U?` / `raw(mut) U?` / `raw? U?`（内层由后缀 `TypeExpr = BaseType "?"` 直接产出），含义仍为内层元素可空，但与 `[]u8?` / `[3]i64?` 同规则（[`R02` §8.1](../reference/02_type_system.md)）发射结构化警告 **`W0304_AMBIGUOUS_NULLABLE_ELEMENT`**，提示指针可空写 `raw? U`、内层可空写 `raw (U?)`（括号形式、别名展开及泛型 `<T: NonView>` 代入 `i64?` 均不告警）。
3. **关键分界：“构造 `raw T` 类型” vs “跨越 C ABI 边界（`FfiSafe`）”（`R-1 = A` 单一内层规则）**：
   - **层一：指针类型良构（`raw T` / `raw(mut) T` / `raw? T` / `raw(mut)? T` 的直接内层 `T` 允许什么）**：
     - **`raw` 仅是 `1P` 无所有权地址，不构成所有权装盒壳**，故 [`R02` §8.2](../reference/02_type_system.md) 中 `Boxable` 排除引用构造器与 `U?` 的限制不适用于 `raw`；
     - **允许**：① 任意满足 **`NonView`** 的 Jenny 类型——含标量、普通 `struct`/`enum`、容器 `Vec<U>`/`String`、可空值 `(U?)`、其他引用构造器 `heap U` / `gc U` / `handle(own) U`，以及**嵌套裸指针 `raw U` / `raw(mut) U` / `raw? U` / `raw(mut)? U`**（原生表达 C 多级指针如 `char**` 即 `raw(mut) raw? c_char`、`sqlite3**` 即 `raw(mut) raw? Sqlite3`）；② **`T = void`**（`raw void` / `raw(mut) void` / `raw? void` / `raw(mut)? void`，1:1 对应 C `const void*` / `void*`）；③ §5.2 的**不透明外部类型 `@repr(C) extern struct`**；
     - **拒绝**：① 内层为借用视图（`IsView(T)`，如 `raw str`、`raw []U`、`raw mut []U` 或含视图字段的 `struct`）：源码写出报 **`E0203`**，无约束泛型别名展开报 **`E0305`**；② 内层为不定长 `dyn Trait` / `mut dyn Trait` 或栈闭包 `fn(...)`：源码写出报 **`E0304`**，无约束泛型别名展开报 **`E0305`**（C 函数指针用 `1P` 值类型 `extern("C") fn`）；
     - **泛型内层约束**：泛型形参、trait `Self` 或关联投影直接作 `raw T` / `raw(mut) T` 内层时，定义处统一要求 **`<T: NonView>`**（缺 `NonView` 约束报 **`E0515`**，与 `Vec<T: NonView>` / [`P-39`](./container_extensibility_and_inline_buf_proposal.md) `RawVec<T: NonView>` 完全同构）。
   - **层二：跨越 C ABI 边界与按字节读写**：
     - 出现在 `import c`、`@export_c`、`extern("C") fn` 签名或 `@repr(C)` 字段中的 `raw T` / `raw(mut) T`（含多级嵌套的每一层），额外要求 **`FfiSafe(T) ∨ T == void ∨ IsExternOpaque(T)`**（否则报 `E0601_NOT_FFI_SAFE`）。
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

| 方法签名（挂于 `RawPtr<T>` / `RawMutPtr<T>`） | 是否要求词法 `mask [Unsafe]` 块 | 前置类型约束与语义 |
| :--- | :---: | :--- |
| `p.addr(self) -> usize` | **否（纯值查询）** | 返回非空裸指针的无符号整数地址（对 `raw? T` 须先判空，或调 `ffi.addr_of_opt(p)`） |
| `p.cast<U>(self) -> raw U`<br>`mp.cast<U>(self) -> raw(mut) U` | **否（仅改静态类型，不访存）** | `U` 须满足 §3.2 `raw U` 内层良构规则（`NonView`、`void` 或 `extern struct`）；后续解引用仍受词法 `mask [Unsafe]` 门禁 |
| `mp.as_const(self) -> raw T` | **否** | 显式转为只读 `raw T`（亦可直接隐式协变） |
| `p.offset(self, count: isize) -> raw T`<br>`mp.offset(self, count: isize) -> raw(mut) T` | **是（块外报 `E0611`）** | 要求 `T` 具有静态定长（`T == void` 或 `extern struct` 报 `E0340`）；按 `count * sizeof<T>()` 字节偏移 |
| `p.byte_offset(self, bytes: isize) -> raw T`<br>`mp.byte_offset(self, bytes: isize) -> raw(mut) T` | **是（块外报 `E0611`）** | 按字节偏移（支持 `raw void` 与 `extern struct`） |
| `p.read(self) -> T` | **是（块外报 `E0611`）** | 要求 **`T: TrivialCopy`** 且静态定长（`UniqueMove`/`SharedValue`/`void`/`extern struct` 报 `E0515` 或 `E0340`）；按值复制 `*p` |
| `mp.write(self, val: T) -> void` | **是（块外报 `E0611`）** | 仅 `raw(mut) T` 提供；要求 **`T: TrivialCopy`** 且静态定长（因 `TrivialCopy` 自动蕴含 `¬MayContainStrongGc(T)`，天然禁写强 `gc` 引用）；将 `val` 按位写入 `*mp` |

*(注：针对 `UniqueMove` / `SharedValue` 元素的底层未初始化槽位搬移与原位析构，由 §4.3 的 `std.ffi.{ptr_read_own, ptr_write_own, drop_in_place}` 专门承载，防止在普通 `p.write` 上静默泄漏旧值析构！)*

---

## 4. Part B 闭环二：C 对象与 `Unsafe` 容器一等融入 Jenny 内存模型（零 `@builtin` 污染，消解 `C02` `🔬` #9–#11）

为使封装了 C 句柄（如 `sqlite3*`、`SSL_CTX*`、`mmap` 缓冲）或底层裸缓冲的用户类型成为 Jenny 内存模型的一等公民，同时**严守 `allow_effects = ["Unsafe"]` 权限边界与 `.jni` 蓝图纯净性**，本提案明确**不向用户开放 `@builtin` 属性**，而是通过 **声明级 `@unsafe_api` 契约 + `std.ffi` 受控原语 + 四项正交机制** 完整闭环：

### 4.1 支柱一：词法块级 `mask [Unsafe]`、`@unsafe_api` 前置契约与直接链 `FfiLoan` 防呆检查（消解 `C02` `🔬` #9 及 `R04 §5` / `C02 §B.2` 矛盾，`R-2 = A`、`R-2b = A`、`R-2c = (a)`、`R-3 = A`）

1. **词法块级 `mask [Unsafe] { ... }` 强制、函数头 `MaskClause` 分流与包授权门禁（`R-2 = A`、`R-2c = (a)` 拍板）**：
   - **消除 `R04 §5.2` 与 `C02 §B.2` 口径冲突**：下列**五类封闭的底层 `Unsafe` 操作**必须词法位于语句块 `mask [Unsafe] { ... }` 内：① `raw`/`raw(mut)` 的内建受控方法（`read`/`write`/`offset`/`byte_offset`）；② 内建序列与文本实例取址方法（`.as_ptr` / `.as_mut_ptr`）；③ 读取 `@repr(C) union` 字段；④ 调用 `import c` 外部函数或 `extern("C") fn` 函数指针；⑤ 直接调用标有 **`@unsafe_api("...")`** 的函数或方法（含 `std.ffi` 全部受控原语与 `CString.as_ptr` 等，无需任何模块级硬编码白名单）；
   - **函数头 `MaskClause` 语法保留而语义禁 `Unsafe`（`R-2c = (a)`）**：`R14` `FnHeader` 中的通用 `MaskClause` 产生式保持不变（供 [`C01` §8.2](../candidate/01_concurrency_and_fiber.md) 函数头 `mask [Lock]` 等非 `Unsafe` 效果使用），但语义检查器严禁在函数头 `MaskClause` 中书写 `Unsafe`（违者报 **`E0611_UNMASKED_UNSAFE_OP`**，并附双分支修复提示：在函数内部自行消化风险请用块级 `mask [Unsafe] { ... }`，需调用方担保前置条件请改标 `@unsafe_api("前置条件说明")`）；
   - **双层诊断分离**：① 若不安全操作调用点不在词法 `mask [Unsafe] { ... }` 块内，**无论所在包是否声明 `allow_effects = ["Unsafe"]`，一律静态报 `E0611_UNMASKED_UNSAFE_OP`**；② 书写 `mask [Unsafe] { ... }` 块的所在包自身 `[package] allow_effects` 必须包含 `"Unsafe"`（否则报 `E0204_EFFECT_GRANT_VIOLATION`），块出口消解 `Unsafe` 标签使下游纯业务包调用安全封装 API 时无需声明 `"Unsafe"`。
2. **声明级不安全前置契约属性 `@unsafe_api("前置条件说明")`（`R-2b = A` 拍板 + 三条防漏边界细则，闭合附录 D.2 / D.6）**：
   - **附着规则与包授权门禁（`E0112` / `E0114` / `E0612`）**：`@unsafe_api("...")` 为附着在 `FnDecl` 上的**声明属性**（登记入 `R16`），`.jni` 必填一个非空字符串字面量写明调用方须自行担保的前置条件（如指针有效性与对齐、索引边界或独占性，汇入 `spindle audit`；缺参或空串报 `E0112`；配对 `.jn` 可省略沿用，若两侧都写则理由字符串须完全一致，否则报 `E0114`）；定义 `@unsafe_api` 函数/方法的所在包 `[package] allow_effects` 必须包含 `"Unsafe"`（否则报 **`E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`**）；函数体内部若执行底层不安全操作，**仍须显式包裹块级 `mask [Unsafe] { ... }`**（若函数体仅修改私有字段维护结构不变量——如自定义容器 `RawVec.set_len`——则无需在体内写空转 `mask`）；
   - **防漏细则 ① 严禁退化为普通函数值（防间接调用洗白 `E0611`）**：标有 `@unsafe_api` 的函数或方法仅允许直接调用，**严禁出现在值位置或隐式退化为 `fn(...)` / `heap fn` / `gc fn` / `extern("C") fn` 函数类型**（违者静态报 **`E0611`**，提示在调用侧显式包裹 `fn(x) { mask [Unsafe] { return f(x) } }`），无需新增 `unsafe fn` 类型构造器即彻底封死一等函数值绕过；
   - **防漏细则 ② 仅限自由函数与固有 `impl` 方法（`E0112`）**：严禁将 `@unsafe_api` 附着在 `trait` 方法声明或 `impl Trait for T` 实现方法上（报 **`E0112`**），从根源避免 `<T: Trait>` 泛型分发与 `dyn Trait` 虚表多态下的契约错位；
   - **防漏细则 ③ 受 `Legal(ret)` 门控的 `FfiLoan` 返回移交（零内建特判写通 `CString.as_ptr`）**：在标有 `@unsafe_api` 的函数或方法内，允许 `mask [Unsafe]` 块中的 `return expr` 返回携带 `FfiLoan(roots)` 的裸指针，**当且仅当 `roots ⊆ Legal(ret)`**（即借用根全部源自调用方形参位置 `Place(param)` 或输入视图来源 `In(param)`，此时 `FlowImpl` 自动记录 `ffiLoanRet` 并将该 `FfiLoan` 挂载到调用方所在的词法 `mask [Unsafe]` 块；若 `roots` 含有当前被调函数自身的局部栈变量，仍照常报 **`E0207`** 拦截悬垂返回！）。
3. **从 Jenny 对象借出裸指针（调用点必须位于词法 `mask [Unsafe] { ... }` 块内，否则报 `E0611`）**：
   - 内建序列与文本实例取址方法（内建 `Unsafe` 门控）：`s.as_ptr(self) -> raw T`（适用于 `[]T`、`mut []T`、`Vec<T>`、`InlineBuf<T, N>`、`[N]T`；`String`/`str`/`literal` 返回 `raw u8`）与 `s.as_mut_ptr(...) -> raw(mut) T`（**仅限 `mut []T` 的 `self`，以及 `Vec<T>` / `InlineBuf<T, N>` / `[N]T` 的 `mut self`**——恒只读 `[]T` 与 `String`/`str`/`CStr`/`WCStr` 严禁取 `raw(mut)`！）；
   - `std.ffi` 标准库 `@unsafe_api` 取址方法与函数：`std.ffi.{CString, CStr}` 的 `@unsafe_api("...") pub fn as_ptr(self) -> raw c_char`、`std.ffi.{WCString, WCStr}` 的 `@unsafe_api("...") pub fn as_ptr(self) -> raw u16`（普通 `.jn` 方法，经上述 `FlowImpl.ffiLoanRet` 将 `self.buf.as_ptr()` 的借用锁移交调用方 `mask` 块）；以及局部栈/宿主位置取址原语 `@unsafe_api("...") pub fn ptr_to<T: NonView>(place: T) -> raw T`、`@unsafe_api("...") pub fn mut_ptr_to<T: NonView>(mut place: T) -> raw(mut) T`（禁止对 `@repr(C)` 位域字段或 `packed` 非对齐字段调用，违者静态报 **`E0607_UNADDRESSED_FIELD_BORROW`**；对 `U?` 或引用构造器槽位取址合法，直接服务 C 输出参数如 `var db: raw? Sqlite3 = null; sqlite3_open(p, ffi.mut_ptr_to(mut db))`）。
4. **两类裸指针分流与 `FfiLoan` 的诚实能力边界（`R-3 = A` 拍板）**：
   - **第一类：带本地直接借用锁的裸指针（`FfiLoan(roots)`，块内直接求值链防呆检查）**：
     - **产生与传递规则**：内建 `as_ptr` / `as_mut_ptr`（接收者为视图时取 `Origin(recv)`，否则取 `PlaceRoot(recv)`）、`ptr_to` / `mut_ptr_to`（取 `PlaceRoot(place)`）以及带 `FlowImpl.ffiLoanRet` 的 `@unsafe_api` 调用（将形参根代换为调用点实参根）产出的裸指针携带局部借用集合 `FfiLoan(roots)`；在同一 `mask [Unsafe]` 块内经 `.offset`、`.byte_offset`、`.cast`、`.as_const`、可空提升/`some(p)`/`p?`/`p ?? q`、`if`/`match`/`catch` 合流以及块内局部 `val`/`var` 绑定传递时，原样保留并合并 `FfiLoan(roots)`；
     - **块内宿主冻结**：在该紧邻 **`mask [Unsafe] { ... }` 块**存活期内，源根 `roots` 处于 `FrozenByView`（只读借出）或 `MutBorrowed`（可写借出）状态——块内任何对源根的 `push`、`reserve`、覆写、`drop` 或 `own` 移交均报 **`E0202_VIEW_INVALIDATION`**；
     - **块出口与跨槽拦截**：含非空 `FfiLoan` 的裸指针允许在块内直接传给 `import c` / `extern("C") fn` / `@unsafe_api` 调用，但**除上述 `@unsafe_api` 函数满足 `roots ⊆ Legal(ret)` 的合法移交 `return` 外，严禁经 `return` 或块尾值逃出该 `mask [Unsafe]` 块（`return` 报 `E0207`，块尾值流出报 `E0202`）**，且**严禁写入块外 `var`、任何 `struct`/`union`/数组/元组/容器字段、或传入普通安全 Jenny 函数/闭包捕获（报 `E0202`）**；**取消 `v2` 的 `.detach_lifetime()` 后门**；
     - **诚实安全定位（不夸大“静态封死”）**：由于 `raw T` 自身是 `IsView = false` 的值类型，`FfiLoan` 定位为 **`mask [Unsafe]` 块内针对诚实直接代码的编译期防呆检查 + `jrt` 标签栈动态校验**；若用户在 `mask [Unsafe]` 内刻意经 `p.addr()`（返回纯 `usize`）再调 `ffi.from_addr` 擦除来源，属于 `Unsafe` 区内由用户自负的 `A0` 外部担保边界（在 `jrt` 中若原宿主重分配或释放，仍由标签栈与 `ForeignShadowArena` 动态检出违例）。
     - *(注：对应 `C02 §B.3(b)` 确需把非移动的 `heap T` / `gc T` 对象地址长期交给 C `user_data` 并由用户自行保活的场景，在 `mask [Unsafe]` 内显式调用无借用锁的 `@unsafe_api("...")` 原语 **`ffi.raw_from_heap<T: Boxable>(p: heap T) -> raw(mut) T`** / **`ffi.raw_from_gc<T: Boxable>(g: gc T) -> raw T`**，与词法短期借用 `as_ptr` 清晰分流。)*
   - **第二类：无本地借用来源的外源句柄裸指针（`FfiLoan = ∅`）**：
     - 由外部 `import c` 函数返回、`@export_c` / `extern("C")` 参数传入、或 `@unsafe_api("...")` 原语 `ffi.from_addr<T>(addr: usize) -> raw? T` 构造；
     - **允许**从 `mask [Unsafe]` 块返回或存入本模块封装 `struct` 的私有字段（同步修订 `R04 §5.3` 原文，见 §10.3），配合 `pub fn drop(own self)` 自动成为 `1P` 大小的 `UniqueMove ∧ NeedsDrop` Jenny 对象，无缝装入栈、`heap`、`Vec`、`InlineBuf`、`handle(own)` 与 `gc`（且因 `NeedsDrop` 自动禁入 `BumpArena` `E0327`）！对其每次解引用仍须进入词法 `mask [Unsafe]` 块。

### 4.2 支柱二：外源视图双轨投影——局部 `Temp_ffi` 与宿主锚定 `ffi.borrow_slice`（消解 `C02` `🔬` #10，同步 `E0613` 门禁）

在 `std.ffi` 提供标有 `@unsafe_api("...")`（调用点须位于词法 `mask [Unsafe]` 块内，否则报 `E0611`；`len < 0` 统一按 `G-37` 触发可恢复故障 **`BAD_LENGTH`**）的两档视图投影，并对全部四个泛型切片投影原语同步强制 **`¬MayContainStrongGc(T)`**（违者报 **`E0613_GC_REF_IN_RAW_MEMORY`**，堵死经 `mut []T` / `[]T` 投影绕过 `ptr_write_own` 藏匿或读取未追踪强 `gc` 引用，闭合附录 D.3）：

1. **档一：块级临时视图（`Origin = {Temp_ffi}`）**——用于 `mask [Unsafe]` 内部即用即弃的 C 缓冲区读写：
   - `@unsafe_api("p 须指向至少 len 个连续已初始化有效 T 元素，且在当前 mask 块内保持有效无可变别名冲突") pub fn slice_from<T: NonView>(p: raw T, len: isize) -> []T`
   - `@unsafe_api("p 须独占指向至少 len 个连续已初始化有效可写 T 元素，且在当前 mask 块内无任何其他别名访问") pub fn mut_slice_from<T: NonView>(p: raw(mut) T, len: isize) -> mut []T`
   - 两者均强制校验 **`¬MayContainStrongGc(T)`**（违者报 `E0613`）；产出视图携带当前 `mask [Unsafe]` 词法块的局部令牌 `Temp_ffi`，严格对齐 [`R09` §3.2](../reference/09_views_and_origin.md) 出口拦截诊断：经 `return` 逃出报 **`E0207`**，流入块外绑定/实参报 **`E0202`**，存入结构体/容器字段报 **`E0203`**。
2. **档二：宿主锚定视图（替代 `@builtin(ret_view = "selfPlace")`）**——用于封装 C 缓冲区的对象向外零拷贝借出视图：
   ```jenny fragment
   // module std.ffi（均带 @unsafe_api，调用点须位于词法 mask [Unsafe] 块内；泛型切片投影额外强制 ¬MayContainStrongGc(T) -> E0613）
   @unsafe_api("p 须指向归属 host 保活的至少 len 个连续已初始化 T 元素，在返回视图存活期内保持有效且不被篡改")
   pub fn borrow_slice<H, T: NonView>(host: H, p: raw T, len: isize) -> []T
   @unsafe_api("p 须独占指向归属 mut host 保活的至少 len 个连续已初始化可写 T 元素，在返回视图存活期内无其他别名")
   pub fn borrow_mut_slice<H, T: NonView>(mut host: H, p: raw(mut) T, len: isize) -> mut []T
   @unsafe_api("p 须指向归属 host 保活的至少 len 字节合法 UTF-8 连续内存，在返回 str 存活期内保持不可变")
   pub fn borrow_str_unchecked<H>(host: H, p: raw u8, len: isize) -> str
   ```
   - 上述原语的内建视图流契约为 **`Place(host) -> ret`**（`borrow_mut_slice` 同时建立独占借链 `Loan(host) -> ret`）；按 [`R08` §2.6](../reference/08_ownership_and_borrowing.md) 形参落点表，无约束泛型默认只读形参 `host: H` 与可变借用形参 `mut host: H` 均固定落在调用方位置，`Place(host)` 对任意 `H` 均合法（若外层封装类型自身为 `TrivialCopy` 值并在只读 `self` 方法中转发 `Place(self)`，外层方法自身的返回检查会按 `R09 §3.3` 自动拦截 `E0207`）；
   - **效果示例**：用户封装 `MmapFile`（`UniqueMove`）时，`.jni` 仅写干净的 `pub fn as_bytes(self) -> []u8`，`.jn` 内写 `mask [Unsafe] { return ffi.borrow_slice(self, self.ptr, self.len) }`——编译器 `FlowImpl` **全自动推导出 `Place(self) -> ret`**，调用方持有 `[]u8` 期间 `MmapFile` 自动进入 `FrozenByView`（提前 `close` 或 `drop` 静态报 `E0202`）！

### 4.3 支柱三：非平凡元素的裸槽位操作、全通道强 `gc` 裸内存门禁与 `DropEff` 自动传导（`R-5 = A` + `D.3` 闭合，协同 [`P-39`](./container_extensibility_and_inline_buf_proposal.md) `Phantom<T>`）

在 `std.ffi` 提供三项标有 `@unsafe_api("...")`（调用点须位于词法 `mask [Unsafe]` 块内，否则报 `E0611`）的槽位生命周期原语：
- `@unsafe_api("dst 须指向对齐且可写的未初始化 T 槽位") pub fn ptr_write_own<T: NonView>(dst: raw(mut) T, own val: T) -> void`：向**未初始化**裸槽位直接移入 `val`（不读取/不析构 `dst` 原有未初始化字节，也不减少 `SharedValue` 计数）；
- `@unsafe_api("src 须指向对齐且已初始化的有效 T 槽位，调用后该槽位视为未初始化，不得重复读取或重复析构") pub fn ptr_read_own<T: NonView>(src: raw(mut) T) -> T`：从**已初始化**裸槽位按所有权搬出 `T`；
- `@unsafe_api("target 须指向对齐且已初始化的有效 T 槽位，析构后不得再次访问或二次析构") pub fn drop_in_place<T: NonView>(target: raw(mut) T) -> void`：原位执行 `*target` 的完整合成析构；该函数在内部登记 **`drops = "T"`**，因此任何调用它的用户容器方法（如 `RawVec.clear` / `drop`）均由 `effect_inferencer` **全自动按集合并集并入 `DropEff(T)`**（与 `Phantom<T>` 字段传导的 `DropEff(T)` 集合幂等不重计），配合 `Phantom<T>` 字段实现所有权四分、`DropEff`、`DomainBound`、`TreeOnly` 与容器级 `E0213` 完整闭环。
- **全通道强 `gc` 裸内存静态硬门禁（`R-5 = A` + 附录 D.3 完整闭集）**：在 `std.ffi` 全部 **6 个**“裸指针 ↔ 值/切片视图”桥接原语——**`ptr_write_own<T>`、`ptr_read_own<T>`、`slice_from<T>`、`mut_slice_from<T>`、`borrow_slice<H, T>`、`borrow_mut_slice<H, T>`**——上统一强制校验 **`¬MayContainStrongGc(T)`**（具体类型在调用处、泛型形参在实例化点按 [`R03` §4.1](../reference/03_traits_and_generics.md) 核验，违者静态报 **`E0613_GC_REF_IN_RAW_MEMORY`**；同时 `raw.write` 已要求 `T: TrivialCopy` 天然蕴含 `¬MayContainStrongGc(T)`）。由此无论经槽位写入还是经 `mut []T` / `[]T` 投影下标访问，即使自定义容器作者漏写 `Phantom<T>`，也从全部裸内存通道源头 100% 静态拦死将强 `gc` 引用藏入 GC 不可见的裸内存！

### 4.4 支柱四：受 `Unsafe` 门禁保护的 `@safe_send` / `@safe_sync` 与 C 引用计数对象约定（消解 `C02` `🔬` #11）

1. **线程安全显式担保属性 `@safe_send("理由")` 与 `@safe_sync("理由")`**：
   - 仅允许附着在名义 `struct` 声明上（属**声明属性**，配对 `.jni` 与 `.jn` 遵循 `E0114` 一致性，`.jn` 可省略沿用 `.jni`）；参数必填一个非空字符串字面量说明外部线程安全依据（空串或无参报 `E0112`，理由汇入 `spindle audit`）；
   - **强制权限门禁（`E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`）**：声明带有 `@safe_send`、`@safe_sync`（或 §4.1 的 `@unsafe_api`）的包，其 `Tapestry.toml` `[package] allow_effects` **必须包含 `"Unsafe"`**，否则静态报独立专码 **`E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`**（禁止纯计算包伪造跨线程安全或声明不安全契约，且不混用效果推导码 `E0204`）；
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

### 5.3 8-bit 零结尾 C 字符串：`CStr`、`CString` 与 `NulError`（`std.ffi`，`R-3 = A` + `R-2b = A` `@unsafe_api` 闭合）

```jenny fragment
module std.ffi

pub error NulError {
    InteriorNul { pos: isize } = "input string or slice contains an interior NUL byte",
    MissingTerminator = "byte buffer is not NUL-terminated within bounds",
}

// 1. 拥有型零结尾字节串（UniqueMove ∧ NeedsDrop，私有缓冲 buf: Vec<u8> 保证末尾 '\0' 且无内部 '\0'）
pub struct CString {
    buf: Vec<u8>,
}
impl CString {
    pub fn from_str(s: str) -> CString ! NulError
    pub fn from_bytes(bytes: []u8) -> CString ! NulError
    pub fn as_c_str(self) -> CStr                     // FlowImpl: Place(self) -> ret
    pub fn as_bytes(self) -> []u8                     // 不含末尾 '\0'，Place(self) -> ret
    pub fn as_bytes_with_nul(self) -> []u8            // 含末尾 '\0'，Place(self) -> ret
    @unsafe_api("返回指针借用自 self，仅在当前 mask [Unsafe] 块内有效，C 侧不得越界写或释放")
    pub fn as_ptr(self) -> raw c_char                 // 普通 .jn 方法：mask [Unsafe] { return self.buf.as_ptr().cast<c_char>() }；FlowImpl.ffiLoanRet 移交 FfiLoan(Place(self))
    pub fn to_str(self) -> str ! StrError             // Place(self) -> ret
}

// 2. 借用型零结尾字节串视图（持私有切片字段 bytes_with_nul: []u8，按 R06 §6.1 第 2 行结构归纳天然 IsView = true，16B）
pub struct CStr {
    bytes_with_nul: []u8,
}
impl CStr {
    pub fn from_bytes_with_nul(bytes: []u8) -> CStr ! NulError   // In(bytes) -> ret，纯安全校验末尾 '\0' 且无内部 '\0'
    pub fn as_bytes(self) -> []u8                                // In(self) -> ret
    pub fn as_bytes_with_nul(self) -> []u8                       // In(self) -> ret
    pub fn to_str(self) -> str ! StrError                        // In(self) -> ret
    pub fn to_string_lossy(self) -> String
    @unsafe_api("返回指针借用自 self 来源宿主，仅在当前 mask [Unsafe] 块内有效，C 侧不得修改或释放")
    pub fn as_ptr(self) -> raw c_char                            // 普通 .jn 方法：FlowImpl.ffiLoanRet 移交 FfiLoan(Origin(self))，调用点块外报 E0611
}

// 3. 从外部 C 指针受检构造 CStr（调用点须在词法 mask [Unsafe] 块内，扫描 [0, max_bytes) 内首个 '\0' 并经 slice_from 包装，Origin = {Temp_ffi}）
@unsafe_api("p 须指向可读内存，且在 [0, max_bytes) 扫描范围内无越界未映射页并在当前 mask 块内保持不可变")
pub fn cstr_from_ptr(p: raw c_char, max_bytes: isize) -> CStr ! NulError
```

### 5.4 Windows 16-bit 宽字符串：`WCStr` 与 `WCString`（承接 `P-05 §3.2.3`，`R-3 = A` + `R-2b = A`）

专为 Windows Win32/NT 宽字符 API（`LPCWSTR` / `LPWSTR`，16 位 UTF-16LE、`0x0000` 结尾）设计，底层固定为 `raw u16` / `raw(mut) u16`，**明确不泛化为 POSIX 32 位 `wchar_t*`**：

- **`WCString`（拥有型，`UniqueMove ∧ NeedsDrop`，私有字段 `units: Vec<u16>`）**：
  - `WCString.from_str(s: str) -> WCString ! NulError`（因为 `str` 已保证合法 UTF-8，转 UTF-16LE 必成功，仅当含内部 `U+0000` 时返 `NulError.InteriorNul`；利用 `String`/`str` 的 `is_ascii` 标志走 [`RT-Vol.7` §3](../runtime/07_ffi_firewall_and_os_pal_rt.md) SIMD 零扩展快路径）；
  - `wc.as_wcstr(self) -> WCStr`（`Place(self) -> ret`）、`wc.as_u16_slice(self) -> []u16`、`@unsafe_api("...") pub fn as_ptr(self) -> raw u16`（普通 `.jn` 方法，调用点须在词法 `mask [Unsafe]` 块内并经 `FlowImpl.ffiLoanRet` 向调用方块挂 `FfiLoan(Place(wc))`）、`wc.to_string(self) -> String ! StrError`（校验孤立代理项，非法返新增的 `StrError.InvalidUtf16` 变体，见 `P02-Q9`）。
- **`WCStr`（借用视图，私有字段 `units_with_nul: []u16`，按结构归纳天然 `IsView = true`，16B）**：
  - `WCStr.from_u16_with_nul(units: []u16) -> WCStr ! NulError`（`In(units) -> ret`，纯安全）；
  - `@unsafe_api("...") pub fn wcstr_from_ptr_checked(p: raw u16, max_units: isize) -> WCStr ! NulError`（调用点须在词法 `mask [Unsafe]` 块内，扫描 `[0, max_units)` 内首个 `0x0000`，`Origin = {Temp_ffi}`）；
  - `@unsafe_api("...") pub fn as_ptr(self) -> raw u16`（调用点须在词法 `mask [Unsafe]` 块内，经 `FlowImpl.ffiLoanRet` 挂 `FfiLoan(Origin(ws))`）、`ws.to_string(self) -> String ! StrError`、`ws.to_string_lossy(self) -> String`。
- **零堆分配栈内联快路径辅助函数**：
  - `@unsafe_api("回调 f 接收的 raw u16 指针仅在本次同步回调执行期间有效，严禁逃存至外部") pub fn with_wcstr<R>(s: str, f: fn(raw u16) -> R) -> R ! NulError`（调用点须在词法 `mask [Unsafe]` 块内）：底层直接调用 [`RT-Vol.7` §3](../runtime/07_ffi_firewall_and_os_pal_rt.md) 的 `jn_wcstr_scratch_t`（栈内联 `256` 个 `u16` = `512B`），`<= 255` 码元的常规文件路径调用 Win32 API 零堆分配（为**目标值（待实测）**），回调返回后自动销毁临时缓冲。

---

## 6. Part B 闭环四：`import c`、`**FfiSafe**` 标记特征、`extern("C") fn`、并发护栏与 `@repr(C)` 布局

### 6.1 **`FfiSafe`** 内建自动标记特征与边界准入规则（`E0601_NOT_FFI_SAFE`，`R-4 = A` 全位模式合法不变量）

1. **一等标记特征暴露**：在 [`marker.jni`](../../../../library/builtin/marker.jni) 新增自动派生标记特征 **`pub trait FfiSafe: TrivialCopy {}`**（用户禁手写 `impl` `E0513`，禁作 `dyn` `E0343`），支持泛型 FFI 辅助函数书写 `<T: FfiSafe>`。
2. **`FfiSafe(T)` 无位置依赖的封闭归纳表（满足“全体 `FfiSafe` 类型任意位模式均合法”核心不变量）**：
   - **满足（`true`）**：① 12 个定宽数值标量（`i8`..`i64`、`u8`..`u64`、`f32`、`f64`）、平台透明别名 `isize`/`usize` 及 `std.ffi` 的 `c_*` 别名（**明确不含 `bool` 与 `char`**）；② `raw U` / `raw(mut) U` / `raw? U` / `raw(mut)? U`（当且仅当 `FfiSafe(U) ∨ U == void ∨ IsExternOpaque(U)`，递归支持多级 C 指针）；③ 显式标 `@repr(C)` 且全体字段满足 `FfiSafe` 的具名 `struct` / `union`；④ 零捕获 C 函数指针类型 `extern("C") fn(...) -> R` 及其可空形式 `(extern("C") fn(...) -> R)?`（其参数与返回类型亦须满足下述 FFI 函数签名规则）；⑤ **定长数组 `[N]U`：无位置依赖地恒满足 `FfiSafe([N]U) ⇔ FfiSafe(U)`**。
   - **拒绝（`false`，用于 `@repr(C)` 字段或跨界签名时报 `E0601_NOT_FFI_SAFE`）**：
     - **`bool`、`char` 与全部 `enum`**（含 `P-18` `: IntType` 枚举）：C 侧内存中的字节/整数随时可能持有 `{0, 1}` 之外的 `_Bool` 脏字节、`0xD800..0xDFFF` 代理项或未定义枚举判别值，若允许按位直拷入 `@repr(C) struct` 或 `p.read()`，将直接摧毁 Jenny 穷尽 `match` 的无未定义行为保证！跨 C 边界布尔值统一用 `u8` / `c_uchar` / `c_int` 显式判 `!= 0`，字符用 `u32` / `u16`，枚举配 `.try_as<MyEnum>()` / `.as<Int>()`——由此保证**所有 `FfiSafe` 类型全位模式合法，`@repr(C) struct` 按位直拷零逐字段清洗开销**；
     - 一切其余 Jenny 非 C 平凡类型：`String`、`str`、`literal`、`[]T`、`mut []T`、`Vec<T>`、`SlotBuf<T>`、`InlineBuf<T, N>`、`Phantom<T>`、`dyn Trait`、`T ! E`、`AnyError`、普通 `struct`、无 C 空位协议的值可空包装 `i32?` / `(@repr(C) S)?` 及全部引用构造器 `heap`/`gc`/`handle`/`borrow`/`arena`/`shared`。
3. **独立的 FFI 函数签名形态检查（禁按值传返定长数组 `[N]U`）**：
   - 独立于 `FfiSafe` trait 谓词，在 `import c`、`@export_c` 与 `extern("C") fn` 的**函数参数位与返回位**（含类型别名展开后及泛型 `<T: FfiSafe>` 实例化代入后复查），严禁顶层出现定长数组 `[N]U`（报 **`E0601_NOT_FFI_SAFE`**，提示 C 会将数组形参退化为指针原地改写，应改写为 `raw U` / `raw(mut) U` 或装入 `@repr(C) struct` 按值传递），彻底堵死经泛型 `<T: FfiSafe>` 代入 `[4]i32` 的绕过路径。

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
   - 仅在 C 绑定函数声明末尾允许无类型 C 变参记号 `...`（如 `pub fn ioctl(fd: c_int, req: c_ulong, ...) -> c_int`）；调用点每个变参实参须满足 `FfiSafe` 且非 `[N]U`（否则报 `E0601`），并执行标准 C 默认参数提升（`f32 -> f64`、`i8`/`i16`/`u8`/`u16 -> i32`）；
   - `std.ffi.last_os_error() -> i32`：C99 后端在每次 `import c` 调用指令紧邻下一行将宿主 `errno`（Windows 为 `GetLastError()`）快照进纤程局部槽，杜绝被运行时调度器或内存回收系统调用覆盖。
3. **与并发纤程（[`C01`](../candidate/01_concurrency_and_fiber.md)）的交互护栏**：
   - **`mask [Unsafe]` 块内严禁出现 `.await`（报独立新码 `E0610_AWAIT_IN_UNSAFE_MASK`）**：既防止携 `FfiLoan` 借用栈指针跨挂起点后在取消退栈时遭遇内核异步写缓冲 DMA UAF（对齐 [`RT-Vol.7` §2.2](../runtime/07_ffi_firewall_and_os_pal_rt.md)），也防止纤程在 `WorkPool` 跨 OS 线程恢复破坏 C 侧线程局部状态；
   - **阻塞式 C 调用隔离**：可能长时间阻塞 OS 线程的外部 C 调用不应直接在工作窃取纤程中执行，应按 `v0.4` 并发规范（[`C01`](../candidate/01_concurrency_and_fiber.md)）交由专职 OS 线程或阻塞任务机制隔离执行。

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
| **`raw T`** | 升至 `raw? T` ✅；入 `raw(mut) T` ❌ `E0345`；`raw (U?)` ✅（裸写 `raw U?` 告警 `W0304`）；`raw str` ❌ `E0203`；`raw dyn P` ❌ `E0304` | 作 `raw T ! E` 成功值 ✅；裸写 `p?` ❌ `E0345`（非可空） | ❌ 报 `E0512`（因 `raw` 属引用构造器，按 §3.3 / `E0516` 严禁作任何 trait `impl` 目标，故不存在可擦除实现） | `NonView` ✅, `Boxable` ❌ (`IsRefCtor`), `TrivialCopy` ✅, `ArenaStorable` ✅, `Send`/`Sync` ❌, `FfiSafe` 视 `T` | ❌ 严禁作固有 `impl` 或任何（含本包）trait `impl` 目标（固有 `impl` 先报 `E0105`，trait `impl` 报 `E0516`） |
| **`raw(mut) T`** | 升至 `raw T`、`raw(mut)? T`、`raw? T` 均 ✅；`raw(mut) (U?)` ✅（裸写 `raw(mut) U?` 告警 `W0304`） | 作 `raw(mut) T ! E` 成功值 ✅；裸写 `p?` ❌ `E0345` | 同上 | 同上 | 同上 |
| **`raw? T`** | 接纳 `null`、`raw T`、`raw(mut) T`、`raw(mut)? T` ✅；`raw?? T` 为宽带外层可空 | 在返回可空函数中 `p?` 解包得 `raw T` ✅；`p ?? fallback` ✅ | ❌ 报 `E0302` / `E0512` | `NonView` ✅, `Boxable` ❌ (`IsNullable`), `TrivialCopy` ✅, `ArenaStorable` ✅, `Send`/`Sync` ❌, `FfiSafe` 视 `T` | 同上 |
| **`raw(mut)? T`** | 升至 `raw? T` ✅；接纳 `null`、`raw(mut) T` ✅；拒收只读 `raw T` ❌ `E0345` | 在返回可空函数中 `p?` 解包得 `raw(mut) T` ✅；`p ?? fallback` ✅ | ❌ 报 `E0302` / `E0512` | 同上 | 同上 |

### 8.3 微矩阵 3：新构造器 × 模式匹配、可空窄化、块出口寿命归属（`Locals(B)`）

| 类型形态 / 来源 | 结构/变体模式 `is Node{..}` | `null` / `some(q)` 模式与 `!= null` 窄化 | 外源句柄裸指针（`Origin = ∅`）块出口 | 借用型裸指针（`FfiLoan(root)`）块出口 | `Temp_ffi` 投影视图块出口 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`raw T` / `raw(mut) T`** | ❌ 直接匹配内层模式报 **`E0345`** | ❌ 非可空类型写 `is null` / `is some` / `== null` 报 **`E0345`** | ✅ 可自由 `return`、赋给外层变量或写入私有字段 | ❌ 紧邻 `mask [Unsafe]` 块出口拦截：`return` 报 **`E0207`**，入外层绑定/字段报 **`E0202`** | N/A（自身非视图，对应 `slice_from` 见右列） |
| **`raw? T` / `raw(mut)? T`** | ❌ 直接匹配内层报 **`E0345`**；外层壳匹配 `some(q)` 后 `q` 为非空 `raw T` / `raw(mut) T` ✅ | ✅ `if p != null`、`guard p != null else`、`if p is some(q)`、`match p { null -> .. some(q) -> .. }` 均精确窄化为非空 | ✅ 同上 | ❌ 同上（包装进 `raw? T` 不洗白 `FfiLoan(root)` 令牌！） | `slice_from` / `cstr_from_ptr` 产出的视图：块尾 `return` 报 **`E0207`**，入外层变量报 **`E0202`**，入结构体字段报 **`E0203`** |

### 8.4 微矩阵 4：跨模块同名异源、类型别名展开与配对 `.jni` / `.jn` 一致性

| 场景维度 | `@repr(C) struct / union` | `@repr(C) extern struct`（不透明） | `type` 别名展开（如 `type CP<T> = raw T`） | 配对 `.jni` 与 `.jn` 一致性（`E0114` / `E0519`） |
| :--- | :--- | :--- | :--- | :--- |
| **同包/跨包同名异源** | 按声明身份键 `(pkg, mod, Name)` 名义区分，两个模块的同名 `@repr(C) struct Pt` **互不赋值兼容**（报 `E0345`），防跨头文件混指 | 同左，名义强隔离（`raw mod_a.Ctx` 传给 `raw mod_b.Ctx` 报 `E0345`，须显式 `.cast()`） | 透明展开后按内层 `T` 的声明身份键判定同一性（`raw(mut) T` 与 `raw T` 在 `typeSame` 中按 `params` 严格区分，对齐 `D316`） | `.jni` 标 `@repr(C)` 后字段默认 `pub`；`.jn` 可省略重述结构体，若重述则字段名/序/类型/位宽/`align` 须完全一致（无论 `.jn` 写不写冗余 `pub` 均视为 `pub`，不报 `E0114`） |
| **包内外可见性与实例化检查** | 导出 `pub` 后跨包可直接按值构造与全字段读写；未标 `pub` 报 `E0347` | 跨包仅可作 `raw` 内层，任何位置调 `sizeof` 报 `E0340` | 无约束泛型别名 `CP<str>` 报 `E0203`、`CP<dyn Tr>` / `CP<fn()>` 报 `E0305`；而 `CP<i32?>`、`CP<raw i32>`、`CP<heap Node>` 因满足 `NonView` 均 ✅ 合法（单目标具体别名 `type Bad = raw str` 定义处即报 `E0203`） | `@unsafe_api("...")`、`@safe_send("...")` / `@safe_sync("...")`、`@export_c` 为声明属性：`.jni` 必写，`.jn` 可省略继承，若两侧都写则参数须一致（否则 `E0114`） |

### 8.5 `jrt` 独立预言机设计：虚拟外源内存影子池（`ForeignShadowArena`）

为履行 [规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 1 步“写明 `jrt` 怎样独立检出每类违例”的要求，在进入 C99 后端前，`compiler/runtime/jrt.ts` 建立确定性 **`ForeignShadowArena`** 测试与差分模糊预言机：

1. **指针运行时表示**：在 `jrt` 中，每个非空 `raw` 值表示为 `{ allocId: number, offset: number, readonly: boolean, alignReq: number, loanToken?: number }`（`null` 表示为 `{ allocId: 0, offset: 0 }`），底层配一张外源分配表 `{ bytes: Uint8Array, typedSlots: Map<number, Value>, alive: boolean, pinnedBy: number }`；
2. **逐类违例的 100% 独立检出**：
   - **空指针解引用**：对 `allocId == 0` 调 `read`/`write`/`slice_from` 立即抛预言机故障 `[FFI_NULL_DEREF]`；
   - **外源越界与释放后使用（UAF）**：测试桩 `jrt_c_malloc` / `jrt_c_free` 翻转 `alive = false`，越出 `[0, bytes.length)` 或 `alive == false` 访问立即抛 `[FFI_OUT_OF_BOUNDS]` / `[FFI_UAF]`；
   - **只读篡改**：经 `raw T` `cast` 或旁路写入 `readonly == true` 目标时抛 `[FFI_WRITE_READONLY]`；
   - **未对齐解引用**：`offset % alignof(T) != 0` 时调 `read`/`write` 立即抛 `[FFI_MISALIGNED_ACCESS]`；
   - **借用冻结窗口绕过**：`as_ptr` / `as_mut_ptr` 在进入时压入宿主独占/冻结标签栈（复用 `P38-2` 标签栈机制），若静态检查器存在漏报或用户经 `.addr()` + `from_addr` 绕过使块内修改/释放了宿主容器，`jrt` 立即抛 `EXCLUSIVE_VIOLATION` / `[STALE_REF]`；
   - **未追踪裸内存藏匿托管 `gc` 引用**：当经 `ptr_write_own` 或经裸内存切片视图（`mut_slice_from` / `borrow_mut_slice` 下标写）向未登记为 GC 复合根的 `ForeignShadowArena` 分配槽（`typedSlots`）写入强 `gc` 引用或含强 `gc` 引用的复合值时，`jrt` 立即抛预言机违例 **`[FFI_UNTRACED_GC_REF]`**！

---

## 9. 正反例现状与落地后行为对照表

| # | 场景 | 代码要点 | 现状实测（`--allow-vnext`） | `P-02 v3.2` 落地后（`check` / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| **N1** | 围栏外直接读取裸指针、点取字段或调用 `@unsafe_api` 函数 | `p.x` / `p.read()` / `cstr.as_ptr()` / `val f = cstr.as_ptr`（无 `mask`） | `p.x` **0 诊断漏放**（`FFI-P6` / `D385`）！ | `p.x` 报 **`E0339`**（禁自动脱壳）；无词法 `mask [Unsafe]` 块调 `p.read()` / `@unsafe_api` 函数、或把 `@unsafe_api` 函数当值传递，**无论包是否授予 `"Unsafe"` 均报 `E0611_UNMASKED_UNSAFE_OP`** |
| **P1** | `raw(mut) T` 判空窄化并在 `mask [Unsafe]` 内读写，含二级指针输出参 | `var db: raw? Sqlite3 = null; mask [Unsafe] { open(ffi.mut_ptr_to(mut db)) }` | `raw(mut)` 解析报 **`E0105`**（`FFI-P3`） | `check` **0 诊断**（`raw(mut) raw? Sqlite3` 满足 `NonView` 内层规则）；`jrt` 写入后判空窄化安全读取 |
| **N2** | 直接求值链的借用型裸指针（含 `CString.as_ptr`）逃出 `mask [Unsafe]` 块 | `val cs = CString.from_str("a")?; val p = mask [Unsafe] { cs.as_ptr() }` | `as_ptr` 未登记报 `E0339` | `cs.as_ptr()` 经 `@unsafe_api` `FlowImpl.ffiLoanRet` 挂锁，块尾流出报 **`E0202`**（直接 `return` 报 **`E0207`**） |
| **P2** | 封装 C 对象的 `as_bytes` 经 `ffi.borrow_slice` 零拷贝返回 | `MmapFile.as_bytes(self) -> []u8 { mask [Unsafe] { return ffi.borrow_slice(self, self.ptr, self.len) } }` | 无该原语 | `check` **0 诊断**，自动推导 `Place(self) -> ret`；调用方持切片期 `drop mmap` 报 **`E0202`** |
| **N3** | C 函数参数写 `[4]i32`（含经 `<T: FfiSafe>` 代入）、`bool` 或 `String` | `import c` 绑定声明 `pub fn bad(a: [4]i32, b: bool, s: String)` | 未检签名类型 | 静态报 **`E0601_NOT_FFI_SAFE`**（引导数组形参改写 `raw i32`、`bool` 改写 `u8`/`c_int`、`String` 改经 `CString`） |
| **N4** | 传给 C 的 `extern("C") fn` 回调内带捕获或分配 `gc` | `val cb: extern("C") fn() -> void = fn() { val _ = new gc Node{} }` | 无该语法 | 带捕获报 **`E0603`**；带 `! E` 报 **`E0604`**；含 `AllocGC`/`AllocHandle` 报 **`E0609`** |
| **N5** | 无 `Unsafe` 授权的包声明 `@safe_send`/`@unsafe_api`，或经槽位/切片向裸内存写 `gc` 引用 | `allow_effects = []` 写 `@unsafe_api`；`ffi.ptr_write_own(dst, own g)` 或 `ffi.mut_slice_from<gc Node>(p, 1)` | 属性报 `E0112` | 前者报 **`E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`**；后两者均报 **`E0613_GC_REF_IN_RAW_MEMORY`**（`jrt` 兜底 `[FFI_UNTRACED_GC_REF]`） |
| **P3** | `CStr` / Windows `WCString` 校验内部 `\0` 与往返转换 | `WCString.from_str("a\0b")` vs `WCString.from_str("hello")?.to_string()?` | 无该类型 | 前者返回 **`err(NulError.InteriorNul)`**；后者 `jrt` 往返得 `"hello"` |

---

## 10. 落地触点、新增诊断码与属性登记预览

### 10.1 新增码族 `E06xx` 与诊断码表（[`R15`](../reference/15_diagnostics_registry.md)）

在 [`R15` §1](../reference/15_diagnostics_registry.md) 码族表中正式增设 **`E06xx`：外源内存 `raw`、C ABI 布局 `@repr(C)` 与 FFI 互操作门禁**（同时将 `R15` 中长期悬空未用的预留码 `E0510_UNDECLARED_RT_INTRINSIC` 标为 `退役`）：

| 诊断码 / 故障名 | 全名 / 级别 | 触发条件 |
| :--- | :--- | :--- |
| `E0601` | `E0601_NOT_FFI_SAFE` | `import c`、`@export_c`、`extern("C") fn` 签名或 `@repr(C)` 成员使用了不满足 `FfiSafe` 的类型（含 `bool`/`char`/`enum`），或在 FFI 函数参数/返回位（含泛型代入后）按值出现定长数组 `[N]U`，或按值使用不透明 `extern struct` |
| `E0602` | `E0602_EMPTY_REPR_C_STRUCT` | 带花括号的 `@repr(C) struct / union` 无任何字段（不透明前向声明应写无花括号的 `@repr(C) extern struct Name`） |
| `E0603` | `E0603_CLOSURE_CAPTURES_IN_EXTERN_C` | 将含环境捕获的闭包转换为 `extern("C") fn` 函数指针 |
| `E0604` | `E0604_ERROR_CHANNEL_IN_EXTERN_C` | `extern("C") fn` 或 `@export_c` 函数签名携带 `! E` 错误通道 |
| `E0605` | `E0605_DUPLICATE_EXPORT_C_SYMBOL` | 同一构建目标内 `@export_c` 导出符号重名，或与运行时 `__jn_*` / `jenny_rt_*` 保留名冲突 |
| `E0606` | `E0606_INVALID_BITFIELD` | 非 `@repr(C) struct` 使用 `: width` 位域、基底类型非定宽整数（`i8..i64` / `u8..u64` / `isize` / `usize` / `c_*`），或位宽越界 |
| `E0607` | `E0607_UNADDRESSED_FIELD_BORROW` | 对 `@repr(C)` 位域字段或 `packed` 低对齐字段调用 `ptr_to`/`mut_ptr_to` 或作 `mut` 借用传参 |
| `E0608` | `E0608_INVALID_REPR_ALIGN_OR_PACK` | `@repr(C, align(N) / pack(K))` 或字段 `align(N)` 参数非正 2 的幂，或违反自然对齐规则 |
| `E0609` | `E0609_DOMAIN_LOCAL_IN_EXTERN_C` | 转为 `extern("C") fn` 的回调函数推导集含有 `AllocGC`、`AllocHandle` 或 `AccessDomainLocal` |
| `E0610` | `E0610_AWAIT_IN_UNSAFE_MASK` | 词法 `mask [Unsafe] { ... }` 块内出现 `.await` 挂起点 |
| `E0611` | `E0611_UNMASKED_UNSAFE_OP` | 在词法块 `mask [Unsafe] { ... }` 之外执行五类封闭不安全操作（① `raw`/`raw(mut)` 的 `read`/`write`/`offset`/`byte_offset`、② 内建取址 `.as_ptr`/`.as_mut_ptr`、③ 读 `@repr(C) union` 字段、④ 调用 `import c` 或 `extern("C") fn`、⑤ 直接调用 `@unsafe_api` 函数/方法），或将 `@unsafe_api` 函数置于值位置退化为普通函数值，或在函数头 `MaskClause` 中书写 `Unsafe` |
| `E0612` | `E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT` | 未在 `Tapestry.toml` `[package] allow_effects` 中声明 `"Unsafe"` 的包定义附带 `@safe_send`、`@safe_sync` 或 `@unsafe_api` 的类型/函数 |
| `E0613` | `E0613_GC_REF_IN_RAW_MEMORY` | `std.ffi` 全部 6 个裸槽/裸视图桥接原语（`ptr_write_own<T>`、`ptr_read_own<T>`、`slice_from<T>`、`mut_slice_from<T>`、`borrow_slice<H, T>`、`borrow_mut_slice<H, T>`）的 `T`（含泛型实例化代入后）满足 `MayContainStrongGc(T)` |
| `FFI_BOUNDARY_FAULT` | 运行期致命级故障 | `extern("C")` 回调或 `@export_c` 导出函数内部发生未捕获故障试图跨 C 栈帧传播时立即终止进程 |

### 10.2 属性登记更新预览（[`R16`](../reference/16_attributes_registry.md) 七列标准格式）

| 属性 | 状态 | 类别 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `@repr` | vnext | 声明 | StructDecl（扩含 UnionDecl） | `C`，可选附加 `packed`、`pack(K)`、`align(N)` | C02 Part B | C ABI 纯数据布局契约（字段默认全 `pub`、限 `FfiSafe`，含不透明 `extern struct`） |
| `@export_c` | vnext | 声明 | FnDecl | 可选一个非空字符串字面量（缺省取函数名） | C02 Part B | 将顶层 `pub fn` 按宿主 C ABI 导出并自动生成 `.h` 头文件声明 |
| `@extern` | vnext | 声明 | FnDecl | 一个字符串字面量（`"C"`） | C02 Part B | 声明具名零捕获函数采用宿主 C 调用约定并织入故障与域局部防火墙 |
| `@unsafe_api` | vnext | 声明 | FnDecl（仅自由 `fn` 与固有 `impl` 方法） | 一个必填非空字符串字面量（前置条件说明） | C02 Part B、R04 §5 | 声明函数含调用方须担保的不安全前置条件：调用点须位于词法 `mask [Unsafe]` 块内且禁作函数值传递（否则 `E0611`），所在包须含 `"Unsafe"` 授权（否则 `E0612`），允许返回满足 `roots ⊆ Legal(ret)` 的 `FfiLoan` |
| `@safe_send` | vnext | 声明 | StructDecl | 一个必填非空字符串字面量（审计理由） | C02 Part B、R06 §6.1 | 担保名义结构体的直接 `raw` 字段可跨线程发送（须包具 `Unsafe` 授权否则 `E0612`，非 `raw` 字段仍递归查 `Send`） |
| `@safe_sync` | vnext | 声明 | StructDecl | 一个必填非空字符串字面量（审计理由） | C02 Part B、R06 §6.1 | 担保名义结构体的直接 `raw` 字段可多线程共享只读访问（须包具 `Unsafe` 授权否则 `E0612`，非 `raw` 字段仍递归查 `Sync`） |

### 10.3 文法与全仓触点清单

- **文法（`R14 附录 A`）**：① `RefCtor` 扩为 `"raw" , [ "(" , "mut" , ")" ]`；② `BaseType` 增加 `"extern" , "(" , StringLit , ")" , "fn" , ...`；③ `TopLevelDecl` 增加 `@repr(C)` 限定的 `UnionDecl`、`ExternStructDecl` 及 `ReprCFieldItem`（位域、字段 `align(N)`、内联 `struct`/`union`）；④ C 绑定声明支持尾置无名 `...` 变参；⑤ **保留 `FnHeader` 中现有的通用 `MaskClause` 产生式（`R-2c = (a)`）**，供 [`C01` §8.2](../candidate/01_concurrency_and_fiber.md) 函数头 `mask [Lock]` 等候选效果使用，仅在语义层拒绝函数头 `MaskClause` 出现 `Unsafe`（报 `E0611`）。
- **内建与标准库**：`library/builtin/{scalars,marker,domains,string,vec,slots,arena}.jni`（删 `ptr<T>`，入 `RawPtr<T>`/`RawMutPtr<T>`、`FfiSafe`、`.as_ptr`/`.as_mut_ptr`）；新建 `library/std/ffi/`（`c_*` 别名、全套标 `@unsafe_api("...")` 的受控原语 `ptr_to`/`mut_ptr_to`/`slice_from`/`mut_slice_from`/`borrow_slice`/`borrow_mut_slice`/`borrow_str_unchecked`/`ptr_write_own`/`ptr_read_own`/`drop_in_place`/`raw_from_heap`/`raw_from_gc`/`from_addr`、`last_os_error`、持切片字段的 `CStr`/`WCStr` 与拥有型 `CString`/`WCString`）。
- **规范卷逐处精确触点**：
  - 将 [`C02`](../candidate/02_domain_boundary_and_ffi.md) 改写升格为正式章 `R18`（`reference/18_ffi_and_foreign_memory.md`）；
  - **`R02 §8.1` / `§8.2`**：① `W0304` 扩及未加括号的源码 `raw U?` / `raw(mut) U?`；② `R02 §8.2` 组合矩阵中 `raw` 行更新为“值类型 / 容器 / 另一引用构造器 / `(U?)` 均 ✅（即 `NonView`），视图 ❌ `E0203`，`dyn P` / 栈 `fn` ❌ `E0304`（C 函数指针用 `extern("C") fn`）”，泛型 `raw T` 定义处要求 `<T: NonView>`；
  - **`R15` `E0304` / `E0305` 触发条件同步增补 `raw` 例外（闭合附录 D.4 #2）**：将 `R15` 中 `E0304_INVALID_CONSTRUCTOR_COMPOSITION` 与 `E0305_ALIAS_INVALID_INNER` 原文“引用构造器直接嵌套 / 直接内层为 `T?`”更新为“非 `raw` 引用构造器直接嵌套或直接内层为 `T?`，或任意引用构造器（含 `raw`/`raw(mut)`）内层为非允许目标（如 `raw` 内层为 `dyn Trait` 或栈 `fn`；`raw` 直接内层允许任意 `NonView`，含另一引用构造器与加括号 `(U?)`，裸写 `raw U?` 告警 `W0304`）”；
  - **`R04 §5.2` / `§5.3` 逐句修订（落实 `R-2 = A` 与 `R-2b = A`）**：① `R04 §5.2`“未消解 `Unsafe`”段改写为“触发 `Unsafe` 的五类底层操作（含调用 `@unsafe_api` 函数）必须位于词法块 `mask [Unsafe] { ... }` 内（围栏外报 `E0611_UNMASKED_UNSAFE_OP`）；书写 `mask [Unsafe]` 块的所在包 `[package] allow_effects` 须包含 `"Unsafe"`（否则报 `E0204`），块出口消解 `Unsafe` 不向上传染；带不安全前置条件的函数用 `@unsafe_api("...")` 声明（所在包须含 `"Unsafe"` 否则报 `E0612`）”；② `R04 §5.3` 末段原句“`mask [Unsafe]`：……函数头或块级圈定，阻断 `Unsafe` 向上推导；`mask` 块内获取的底层裸资源严禁逃逸出作用域”改写为“仅允许语句块级 `mask [Unsafe] { ... }` 圈定（函数头写 `mask [Unsafe]` 报 `E0611`）；块内由本地对象借出的带锁裸指针（`FfiLoan`）与瞬态外源视图（`Temp_ffi`）严禁逃逸出该块作用域（唯标有 `@unsafe_api` 的函数允许返回满足 `roots ⊆ Legal(ret)` 的 `FfiLoan` 移交调用方 `mask` 块），无本地借用来源的外源句柄地址允许传出块外以封装安全名义类型”；
  - 同步更新 `R06 §3/§4/§6`（`@safe_send`/`@safe_sync` 规则）、`R07 §10`、`R08 §2.3/§2.5`、`R09 §2/§3`、`R14`–`R17`（含 `E0601`–`E0613`、退役 `E0510`、`@unsafe_api`、`StrError.InvalidUtf16`）、`C01 §8` 与 [`RT-Vol.7`](../runtime/07_ffi_firewall_and_os_pal_rt.md)。
- **编译器、形式化与运行时**：`rd_parser.ts`、`builtin_sync.ts`、`attr_sync.ts`、`type_id.ts`、`predicates.ts`、`decl_check`（封死 `raw` 成员脱壳漏洞 `D385` / `FFI-P6`、`@unsafe_api` 三条边界检查与 `E0601`–`E0613`）、`ownership_checker.ts`（`FfiLoan` 直接链追踪、`FlowImpl.ffiLoanRet` 移交与 `Temp_ffi`）、`effect_inferencer.ts`、`jrt.ts`（`ForeignShadowArena` 含槽位与视图双通道 `[FFI_UNTRACED_GC_REF]`）、`formal/`（`E42` 同步 `raw(mut)` 与 `FfiSafe` 谓词）及 C99 后端 / `jenny bindgen`。

---

## 11. 实施拆分与回测反查

1. **分四切片递进实施（排入 `v0.3` 入口 `M0.3.1`，代号 `FFI-1`～`FFI-4`，详见[专项排期计划](../../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)）**：
   - **`FFI-1` / 原 `S4.1a`（`ptr<T>` 合并、`raw(mut) T` 类型系统、`@unsafe_api`、并入 `P39-3` `Phantom<T>`、封堵 `FFI-P6` / `D385` 与四微矩阵静态检查）**：落真值源、静态检查器与 Lean `E42` 同步；
   - **`FFI-2` / 原 `S4.1b`（`std.ffi` 桥接原语、6 原语 `E0613`、`CStr`/`WCStr` 与 `jrt` `ForeignShadowArena` 预言机）**：在 `jrt` 跑通全部 FFI 正反例语料与借用窗口差分模糊测试；
   - **`FFI-3` / 原 `S4.1c`（`@repr(C)` `union`/位域/`align`/`extern struct`、`extern("C") fn` 与 `Tapestry.toml` `[ffi]` 绑定加载）**；
   - **`FFI-4` / 原 `S4.2`（C99 原生后端联调、`@export_c` `.h` 生成、`libjenny_rt` 边界防火墙、`jenny bindgen`、同步 OS PAL 与 `C02 → R18` 正式升格）**。
2. **回测反查（[`regression_catalog.md`](../tests/regression_catalog.md)）**：触及 `A0`（外部担保边界）、`A3`–`A7`（借用窗口冻结、宿主锚定溯源、非移动地址承诺）、`A12`/`A14`（`E0609` 域局部隔离、`@safe_send` 递归检查与 `Phantom<T>` 联动）；必跑 `E1`–`E16`、`E40`、`E42`、`E45`、`E46`。

---

## 12. 拍板裁定总表（`P02-Q1`～`Q15`，2026-12-06 全项拍板定案）

| 编号 | 议题 | 选项对比 | 用户拍板结论（2026-12-06） |
| :---: | :--- | :--- | :--- |
| **`P02-Q1`** | `C02` Part A 跨域深拷贝通道处置 | **A. 整节裁撤**，统一走 `R08 §2.2.1` 单层拆盒 `new <域> own *p` 与用户显式构造方法；**B. 保留自由函数 `gc_from`** | ✅ **已拍板 A**（消解 `🔬` #1–#7，零运行期查环魔法） |
| **`P02-Q2`** | `ptr<T>` 与 `raw T` / `raw(mut) T` 合并 | **A. 删除 `ptr<T>` 与 `pointer_primitive`**，统一用 `@builtin(ref_ctor)` 的 `RawPtr<T>` / `RawMutPtr<T>` 承载内建布局与裸指针方法；**B. 维持双轨** | ✅ **已拍板 A**（单一真值源最简，实测对存量用户代码零影响） |
| **`P02-Q3`** | `raw` 内层类型约束与 C 多级指针（如 `char**`、`sqlite3**`）表达 | **A（`R-1 = A`）：将 `raw` 内层约束统一放宽为 `NonView`（外加 `void` 与 `@repr(C) extern struct`）**，原生支持 `Vec<T: NonView>` 的 `raw(mut) T`、C 多级指针 `raw(mut) raw? T` 与 `(U?)` 内层（源码未加括号 `raw U?` 告警 `W0304`）；**B. 维持 `Boxable`** | ✅ **已拍板 A（`R-1`）**：一次性消除 `ptr<T>` 合并、二级指针与 `P-39` 裸容器三处冲突 |
| **`P02-Q4`** | `raw T` 上是否开放前缀 `*p` 解引用语法糖 | **A. 不开放 `*p`**（维持 `E0345`），强制在 `mask [Unsafe]` 内写显式 `.read()` / `.write(v)`；**B. 在 `mask [Unsafe]` 内允许 `*p` 等价于 `p.read()`** | ✅ **已拍板 A**：显式方法与安全层的 `*heap_box` / `*guard` 视觉隔离 |
| **`P02-Q5`** | C 对象融入 Jenny 内存模型的路径 | **A. 不向用户开放 `@builtin`**，采用 `@unsafe_api` + `std.ffi.{borrow_slice, borrow_mut_slice, drop_in_place}` + `@safe_send`/`@safe_sync`（C 引用计数对象走 `UniqueMove + Clone`）；**B. 开放受限子集 `@builtin`** | ✅ **已拍板 A**：守住 `allow_effects = ["Unsafe"]` 双门禁与 `.jni` 纯净性 |
| **`P02-Q6`** | C 函数指针的类型语法 | **A. `extern("C") fn(...) -> R`**（可空写 `(extern("C") fn(...) -> R)?`）；**B. `c_fn(...) -> R`** | ✅ **已拍板 A**：复用 `extern` 上下文词，语义自解释且可扩展其他 ABI |
| **`P02-Q7`** | `FfiSafe` 对 `bool` 与定长数组 `[N]T` 的规则 | **A（`R-4 = A`）：`bool` 移出 `FfiSafe`（跨界用 `u8`/`c_int != 0` 保全位模式合法）；`FfiSafe([N]U) ⇔ FfiSafe(U)` 为纯类型谓词，“禁 FFI 函数参数/返回位按值写 `[N]U`”独立为签名检查（含泛型代入后复查，报 `E0601`）**；**B. `bool` 保留或数组退化指针** | ✅ **已拍板 A（`R-4`）**：全位模式合法使 `@repr(C) struct` 零清洗开销，独立签名检查堵死泛型绕过 |
| **`P02-Q8`** | `extern("C") fn` 回调的域局部隔离 | **A. 静态禁止回调推导集含 `AllocGC` / `AllocHandle` / `AccessDomainLocal`（报 `E0609`）**；**B. 允许并在每次回调入口动态查 TLS 懒初始化堆域** | ✅ **已拍板 A**：杜绝异源实时线程懒建孤儿 GC 堆域隐患 |
| **`P02-Q9`** | `CStr` / `WCStr` / `WCString` 的模块归属与 UTF-16 错误码 | **A. 统一归入 `std.ffi`**，新增 `ffi.NulError`，并在内建 `StrError` 增补 `InvalidUtf16` 变体；**B. 放入 `builtin`** | ✅ **已拍板 A**：不膨胀全局预置空间 |
| **`P02-Q10`** | `import c` 的头文件声明解析方式 | **A. 离线 `jenny bindgen` 生成入库的 `.c.jni` 绑定声明文件**（`Tapestry.toml` `[ffi]` 指向它，100% 跨平台可重现检查）；**B. 编译期实时调用宿主 libclang** | ✅ **已拍板 A**：保证无 C 工具链环境与 CI 跨平台 `jenny check` 100% 确定性 |
| **`P02-Q11`** | `mask [Unsafe]` 内是否禁止 `.await` | **A. 静态禁止词法 `mask [Unsafe]` 块内出现 `.await`（报独立新码 `E0610_AWAIT_IN_UNSAFE_MASK`）**；**B. 仅禁 `FfiLoan` 跨 `.await`** | ✅ **已拍板 A**：保持短小同步临界窗口，杜绝跨线程迁移与取消 DMA UAF |
| **`P02-Q12`** | 新增 FFI 诊断码族归属与预留码 `E0510` 处置 | **A. 在 `R15 §1` 正式新立 `E06xx` 码族**（`E0601`–`E0613`），并将无人使用的历史预留码 `E0510` 标为 `退役`；**B. 全部挤入 `E0521`+** | ✅ **已拍板 A**：`E06xx` 码族清晰直观 |
| **`P02-Q13`** | `C02` 转正后的正式参考章号 | **A. 升格为正式参考章 `R18`（`reference/18_ffi_and_foreign_memory.md`）**；**B. 并入 `R05` / `R07`** | ✅ **已拍板 A**：独立成章 `R18` 不打乱既有 `R01`–`R17` 编号锚点 |
| **`P02-Q14`** | 声明级不安全前置契约属性 `@unsafe_api`（附录 D.6 `R-2b`） | **A（`R-2b = A`）：新增声明属性 `@unsafe_api("前置条件说明")`**（直接调用受 `E0611` 约束、体内不安全操作仍须写块级 `mask`、所在包须含 `"Unsafe"` 否则 `E0612`；附三条防漏细则：① 禁退化为普通函数值 `E0611`，② 仅限自由 `fn` 与固有 `impl` 方法 `E0112`，③ 允许返回满足 `roots ⊆ Legal(ret)` 的 `FfiLoan` 移交调用方 `mask` 块）；**B. 不设标记，`std` 包装方法去 `FfiLoan`** | ✅ **已拍板 A（`R-2b` + 3 条边界细则）**：不引入 `unsafe fn` 类型与效果传染，同时补齐不安全契约模块化能力并零内建特判闭合 `CString.as_ptr`（`D.2`） |
| **`P02-Q15`** | 函数头 `MaskClause` 语法与语义处置（附录 D.6 `R-2c`） | **(a) 保留 `R14` `FnHeader` 的通用 `MaskClause` 产生式**（供 `C01 §8.2` `mask [Lock]` 等候选效果使用），语义层严禁函数头 `MaskClause` 含 `Unsafe`（报 `E0611`）；**(b) 从文法删除函数头 `MaskClause`** | ✅ **已拍板 (a)（`R-2c`）**：零解析器/探针连带改动，`Lock` 取舍留给 `C01` 评审 |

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

---

## 附录 C：`v3.1` 独立评审修订对账与用户裁定记录（2026-12-06）

### C.1 评审提请的规范取舍项与用户拍板结论（2026-12-06）

独立评审（附录 B）指出的规范取舍项已整理为 `R-1`～`R-6` 呈报用户，用户于 **2026-12-06 确认全部按推荐选项（`A`）定稿**。与本提案直接关联的五项裁定记录如下（`R-6` 为 `P-39` 专属）：

| 裁定号 | 对应评审项 | 用户裁定结论（2026-12-06） |
| :---: | :---: | :--- |
| **`R-1`** | `P-02 B-1`、`P02-Q3`、`P-39 M-2` | **选 A**：`raw` 仅为 `1P` 无所有权地址，内层约束统一放宽为 **`NonView`**（外加 `void` 与 `@repr(C) extern struct`；视图内层报 `E0203`，`dyn` / 栈 `fn` 报 `E0304`；未加括号的源码 `raw U?` 复用 `W0304` 告警）。一次性打通 `ptr<T>` 合并、C 多级指针 `raw(mut) raw? T` 与 `P-39` 自定义裸容器。 |
| **`R-2`** | `P-02 M-2` | **选 A**：① **词法块强制 + 包授权双检**：所有底层 `Unsafe` 操作必须写在词法块 `mask [Unsafe] { ... }` 内（块外报独立新码 `E0611_UNMASKED_UNSAFE_OP`，不开放函数头 `mask [Unsafe]`；书写 `mask [Unsafe]` 块的所在包须授予 `"Unsafe"` 否则报 `E0204`）；② **同步精确化 `R04 §5.2` / `§5.3`**：块内带本地借用锁的裸指针（`FfiLoan`）与 `Temp_ffi` 视图严禁逃出块外，无本地来源的外源地址允许传出封装安全类型。 |
| **`R-3`** | `P-02 B-2`、`M-1` | **选 A**：① `CStr` / `WCStr` 内部直接持私有只读切片 `bytes_with_nul: []u8` / `units_with_nul: []u16`（按结构归纳天然 `IsView = true`），`CString`/`CStr`/`WCString`/`WCStr` 的 `.as_ptr(self)` 不标函数头 `mask`，改与 `Vec.as_ptr` 同机制要求在**调用方**词法 `mask [Unsafe]` 块内调用并挂 `FfiLoan`；② `FfiLoan` 诚实定位为 `mask [Unsafe]` 块内针对直接求值链的静态防呆检查 + `jrt` 动态校验，删去“静态封死”表述。 |
| **`R-4`** | `P-02 M-5` | **选 A**：`bool` 与 `enum`、`char` 一致**移出 `FfiSafe`**（跨界用 `u8`/`c_int != 0`，保全位模式合法、`@repr(C) struct` 零清洗开销）；`FfiSafe([N]U) ⇔ FfiSafe(U)` 定为无位置依赖的纯类型谓词，“禁 `extern("C") fn` / `import c` / `@export_c` 参数或返回位按值传 `[N]U`”独立为签名检查（含泛型代入后复查，报 `E0601`）。 |
| **`R-5`** | `P-39 M-2`、`P-02 Minor 4` | **选 A**：在底层槽位读写原语 `std.ffi.ptr_write_own<T>` / `ptr_read_own<T>` 直接施加静态约束 **`¬MayContainStrongGc(T)`**（违者报 `E0613_GC_REF_IN_RAW_MEMORY`），并在 `jrt` `ForeignShadowArena` 增设 **`[FFI_UNTRACED_GC_REF]`** 预言机。 |

### C.2 附录 B 逐项修订对账表（Blocker 2 + Major 5 + Minor 6 全闭环）

| 评审项 | 级别 | 附录 B 问题描述 | `v3.1` 具体处置位置与修订内容 |
| :---: | :---: | :--- | :--- |
| **`B-1`** | Blocker | `raw T` 内层 `Boxable` 与 `ptr<T>` 合并（`Vec<T: NonView>`）、`P02-Q3` 二级指针及 `P-39` `RawVec<T: NonView>` 三处自相矛盾 | 按用户裁定 `R-1 = A`，在 §3.1、§3.2、§3.3（`cast<U>`）、§4.1（`ptr_to`）、§8.2 微矩阵 2、§8.4 微矩阵 4、§10.3 及 `P02-Q3` 全文统一为单一规则：**`raw` 内层要求 `NonView`（外加 `void` 与 `@repr(C) extern struct`）**，未加括号源码 `raw U?` 复用 `W0304` 告警，与 `P-39 v1.1` 100% 同步。 |
| **`B-2`** | Blocker | `CString.as_ptr` 函数头 `mask [Unsafe]` 既消解调用方 `Unsafe` 又违反 §4.1 禁 `return`；`CStr` 写 `{ ptr: raw u8, len: isize }` 按结构归纳不是视图 | 按用户裁定 `R-3 = A`，在 §5.3、§5.4 将 `CStr` / `WCStr` 改为持私有切片字段 `{ bytes_with_nul: []u8 }` / `{ units_with_nul: []u16 }`（按 `R06 §6.1` 第 2 行天然 `IsView = true`）；删去全部 `.as_ptr` 函数头 `mask [Unsafe]`，归入 §4.1 取址方法集（要求**调用点**位于词法 `mask [Unsafe]` 块内并向调用方块挂 `FfiLoan`）。 |
| **`M-1`** | Major | `FfiLoan` 落在非视图类型上缺传递细则、可经 `.addr()` + `from_addr` 绕过，却声称“静态封死悬垂裸指针” | 按用户裁定 `R-3 = A`，在 §2.1、§4.1 第 3 条、§9 N2 删去“静态封死”夸大措辞，明确给出 `FfiLoan` 的产生、块内求值链传递（`offset`/`cast`/可空包装/分支合流/局部绑定）与出口/跨槽拦截规则，并诚实界定经 `.addr()` 强转绕过属 `Unsafe` 区 `A0` 边界（配 `jrt` 标签栈动态校验）。 |
| **`M-2`** | Major | `mask [Unsafe]` 强制性与 `R04 §5.2/§5.3` 现行文本冲突，且未写明 `R04 §5.3` 逃逸句如何改写 | 按用户裁定 `R-2 = A`，在 §2.1、§4.1 第 1 条、§10.1 新立 `E0611_UNMASKED_UNSAFE_OP` 锁死块级词法强制（不开放函数头 `mask [Unsafe]`），并在 §10.3 逐句写出 `R04 §5.2` 与 `R04 §5.3` 的精确修订文本。 |
| **`M-3`** | Major | §4.2 `borrow_slice` / `borrow_str_unchecked` 写 `<H: UniqueMove \| SharedValue>` 在并集内写 trait 报 `E0343` + `E0515`，且原本无需该约束 | 在 §4.2 删除非法约束，直接改为合法签名 `borrow_slice<H, T: NonView>(host: H, ...)` 与 `borrow_str_unchecked<H>(host: H, ...)`，并按 `R08 §2.6` 写明泛型默认只读形参恒落调用方位置。 |
| **`M-4`** | Major | §8.2 微矩阵 2 的 `dyn` 擦除列与 `impl` 目标列暗示本包可 `impl MyTr for raw Node`，与 §3.3 `E0516` 矛盾 | 在 §8.2 将 `dyn` 列与 `impl` 列统一按 §3.3 / `R15` `E0516` 改为无条件拒绝（`raw` 作固有 `impl` 报 `E0105`、作任何 trait `impl` 报 `E0516`，故无 `dyn` 可擦除实现）。 |
| **`M-5`** | Major | `FfiSafe` 拒绝 `enum`/`char` 却接受 `bool`（同样有非 `0/1` 位模式风险），且将 `[N]U` 位置限制混入 trait 谓词可被 `<T: FfiSafe>` 绕过 | 按用户裁定 `R-4 = A`，在 §6.1（及 §6.3 变参、§10.1 `E0606`/`E0601`、`P02-Q7`）将 `bool` 移出 `FfiSafe`（保证全体 `FfiSafe` 全位模式合法），并将 `FfiSafe([N]U) ⇔ FfiSafe(U)` 定为无位置依赖纯谓词，把“FFI 函数参数/返回禁按值写 `[N]U`（含泛型代入后复查）”独立为签名形态检查。 |
| **Minor 1** | Minor | §6.3 用“`E0705` 变体”禁 `mask` 内 `.await`，语义不符且未登记新码 | 在 §6.3 第 3 条、§10.1、`P02-Q11` 分配独立新码 **`E0610_AWAIT_IN_UNSAFE_MASK`**。 |
| **Minor 2** | Minor | §6.3 引用了全规范未定义的 `std.fiber.spawn_blocking` | 在 §6.3 第 3 条删去未定义的 `std.fiber.spawn_blocking` 具体名字，改为对齐 `C01` 的阻塞隔离原则表述。 |
| **Minor 3** | Minor | §4.4 让 `@safe_send`/`@safe_sync` 缺包授权复用 `E0204` 超出效果推导定义 | 在 §4.4、§9 N5、§10.1、§10.2 分配独立新码 **`E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`**。 |
| **Minor 4** | Minor | §8.5 `ForeignShadowArena` 缺少对未追踪裸内存藏入 `gc` 引用的检出 | 按 `R-5 = A`，在 §4.3 增加 `ptr_write_own`/`ptr_read_own` 的 `¬MayContainStrongGc(T)` 静态门禁（`E0613`），并在 §8.5 增补 `jrt` **`[FFI_UNTRACED_GC_REF]`** 预言机。 |
| **Minor 5** | Minor | `FFI-P6` 真实检查器漏洞未登记进 `docs/ledger/compiler.md` | 核对当前最大号（`D384`）后，已将 `FFI-P6` 正式登记入 [`docs/ledger/compiler.md`](../../../ledger/compiler.md#d385) 为 **`D385`**（退役条件：`S4.1a` 关闭），并在 §1.2 / §10.3 回链。 |
| **Minor 6** | Minor | §1.1 第 2 条繁体“雙轨”错别字；§9 N1 期望码前提不清 | §1.1 修正为“双轨”；§9 N1 更新为无词法 `mask [Unsafe]` 一律报 `E0611`（包未授权写 `mask` 报 `E0204`）。 |

---

## 附录 D：`v3.1` 定点复核（claude-acceptance，2026-12-06）

> 复核对象：`9407bd34`。逐项核对附录 C 的对账表与正文改动，并做实测。**结论：附录 B 的 13 项中 12 项已闭合，B-2 只闭合了一部分；复核新发现 Major 1 项、Minor 2 项，另新增待裁定项 `R-2b`/`R-2c`（D.6）。修订到 `v3.2` 后，整案即可交用户拍板。** 附录 C.1 记录的 `R-1`～`R-6` 用户裁定，已由用户于 2026-12-06 向复核线直接确认。

### D.1 已闭合

- **B-1**：§3.1、§3.2、§3.3、§8.2、§8.4、`Q3` 已统一为 `NonView` 内层规则，与 `P-39 v1.1` 一致；`W0304` 已在 R15 登记，复用合理。
- **M-1、M-3、M-4、M-5** 及 Minor 1～6：均按对账表落实。`borrow_slice<H, …>` 删掉约束后与 `R08 §2.6` 一致；`E0610`～`E0613` 不撞号；`D385` 已登记，`FFI-P6` 复现描述准确。
- **M-2**：§10.3 已逐句写出 `R04 §5.2`、`§5.3` 的改写文本。
- **B-2（`CStr`/`WCStr` 部分）**：改为持 `[]u8` / `[]u16` 后，按结构归纳成立。

### D.2 B-2 遗留（Major）：`std.ffi` 里的 `CString`/`CStr`/`WCString`/`WCStr.as_ptr` 仍然写不出来

`v3.1` 去掉了函数头 `mask`，改为“调用点须在 `mask [Unsafe]` 块内，与 `Vec.as_ptr` 同机制”。但 `Vec.as_ptr` 是内建方法，`CString` 等是 `std.ffi` 里用 `.jn` 实现的普通类型：

1. 方法体只能写成 `mask [Unsafe] { return self.buf.as_ptr() }`，而按 §4.1 第 3 条，带 `FfiLoan` 的裸指针经 `return` 逃出 `mask` 块要报 `E0207`；
2. 按 `R-2`，`Unsafe` 在最近的 `mask` 块出口就被消解，语言里也没有“调用方必须处在 `mask` 内”的函数级标记（没有 `unsafe fn`，函数头 `mask` 也已禁止），`E0611` 无法知道调用 `CString.as_ptr` 属于不安全操作。

**建议**：二选一。(a) 把这四个 `as_ptr` 连同 `std.ffi` 的受控原语登记为编译器白盒内建（写明登记位置，例如 `R17` 或 `WHITE_BOX` 清单，以及 `E0611` 依据哪张表判定），与 `Vec.as_ptr` 同表；(b) 规定这类 `std` 包装方法返回不带 `FfiLoan` 的指针，由使用方在解引用时自行担保（`A0`），同时去掉“调用点须在 `mask` 内”的要求。不论选哪种，§10.1 `E0611` 的触发条件都要写明“受控原语”的判定来源。另见 D.6 `R-2b`：引入声明级不安全 API 标记后，可以用普通 `std` 代码闭合本条，不必走 (a) 或 (b)。

### D.3 新发现（Major）：`R-5` 的 GC 门禁可以经视图投影绕过

`E0613` 只加在 `ptr_write_own` / `ptr_read_own` 上。§4.2 的 `ffi.mut_slice_from<T: NonView>(p: raw(mut) T, len) -> mut []T`、`borrow_mut_slice` 取 `T = gc Node`（或含 `gc` 字段的值类型）时，得到的 `mut []gc Node` 可以经普通下标赋值 `s[i] = g` 把强引用写进 GC 看不见的外源内存；只读的 `slice_from` / `borrow_slice` 也能把未追踪内存里的 `gc` 引用读出来再 `clone`。这与 §3.3、`P-39` §3.3.2 所说的“即使作者漏写 `Phantom<T>` 也在写入点静态拦死”不符。

**建议**：把 `¬MayContainStrongGc(T)`（`E0613`）扩展到全部“裸指针 → 视图”投影原语（`slice_from`、`mut_slice_from`、`borrow_slice`、`borrow_mut_slice`），`[FFI_UNTRACED_GC_REF]` 也覆盖经视图的写入；并在 §4.3 列明这一门禁覆盖的完整原语清单。

### D.4 Minor

1. **文法触点缺项**：`R-2` 禁止函数头 `mask [Unsafe]`，但现行 `R14` 有 `MaskClause` 产生式（`FnDecl` 头部，编译器 `production_probes.ts`、`fn_contract` 都在用）。§10.3 的文法条目没有列出它要删除还是只限制 `Unsafe`；若保留产生式，也要写明函数头 `mask` 写其他标签时怎么处理。
2. **诊断登记文字**：放开 `raw heap U`、`raw (U?)`、`raw raw? U` 之后，R15 `E0304`/`E0305` 的触发条件（“引用构造器直接嵌套 / 直接内层为 `T?`”）要写出 `raw` 例外，§10.3 目前只提到 `R02 §8.2` 的矩阵。

### D.5 实测记录

- `D386` 已复现：`ConstBuf<i64, 4>` 在只读绑定上调 `clear()`、在活跃切片期间调 `clear()`，`check` 均 0 诊断，`run` 报 `[STALE_REF]`；去掉 `const N` 并补全字面量泛型实参后，同一程序准确报 `E0202` 与 `E0106`。台账定为 🔴 Major 合理。
- `D387` 已复现：带 `ensures true` 的 `as_mut_slice`，`check` 0 诊断，`run` 报 `EXCLUSIVE_VIOLATION`。
- 附带：去掉 `const N` 而字面量不写泛型实参（`ConstBuf { backing: Vec.new() }`）时，`check` 抛 `TyCoverageError`，属于已开放的 `D331`，不另登记。

### D.6 新增待裁定项 `R-2b`：声明级不安全 API 标记（用户 2026-12-06 同意列入 `v3.2`）

**背景**：`R-2 = A` 规定不安全操作必须写在块级 `mask [Unsafe]` 内，禁止函数头 `mask`，`Unsafe` 不再沿调用链上传。由此产生的后果是：一个函数只要把自己的不安全操作都包进 `mask` 块，对调用方而言就是安全函数，语言没有办法表达“本函数有前置条件，调用方须自行担保”（相当于 Rust 的 `unsafe fn`）。例如：

```jenny fragment
// R-2 = A 下这是“安全”函数，任何纯安全包都能调用；i 越界即未定义行为，调用点没有任何标记
pub fn byte_at(p: raw u8, i: isize) -> u8 {
    mask [Unsafe] { return p.byte_offset(i).read() }
}
```

D.2 中 B-2 的遗留问题（`CString`/`CStr`/`WCString`/`WCStr.as_ptr` 无法要求调用方位于 `mask` 块内）也出自这里。

| 选项 | 内容 | 代价 |
| :---: | :--- | :--- |
| **A（推荐）** | 新增声明属性 `@unsafe_api("前置条件说明")`：附着在 `FnDecl` 上，`.jni` 必写（`.jn` 可省略沿用，两侧都写须一致，`E0114`），理由必填且非空（否则 `E0112`），汇入 `spindle audit`。① 调用带 `@unsafe_api` 的函数或方法本身算一次不安全操作，受 `E0611` 约束（调用点须位于词法 `mask [Unsafe]` 块内）；② 函数体内的不安全操作仍须写在块级 `mask` 中，与 `R-2 = A` 不冲突，不恢复函数头 `mask`；③ 带 `@unsafe_api` 的方法可以把体内产生的 `FfiLoan` 经返回值交给调用方所在的 `mask` 块（借用流向按 `Place(self) -> ret` / `In(p) -> ret` 记入 `FlowImpl`），调用方块出口照常拦截逃逸；④ 所在包须授予 `"Unsafe"`（同 `E0612` 口径）。 | 新增一项属性（`R16`）与相应检查；`E0611` 的触发条件扩展为“受控原语 ∪ 带 `@unsafe_api` 的函数” |
| **B** | 不新增标记，B-2 采用 D.2 方案 (b)：`std` 包装方法返回不带 `FfiLoan` 的指针，前置条件只写在文档中 | 有前置条件的函数在语言层没有任何标记，审计只能逐个检查 `mask` 块 |

**采用 A 后的直接收益**：`CString.as_ptr` 等可以写成普通 `std` 代码（`@unsafe_api` + 体内 `mask` 块 + 借用交给调用方），D.2 的遗留问题随之闭合，无须把它们登记为编译器内建。该属性与“签名不写效果”的原则不冲突：它是与 `@safe` 同类的审计担保属性，不是效果声明。

**附带子问题 `R-2c`**：`R-2` 只禁止函数头 `mask [Unsafe]`，而现行 `R14` `MaskClause` 是通用产生式，`C01 §8.2` 的 `mask [Lock]` 也允许写在函数头。须裁定 (a) 只禁 `Unsafe`、`mask [Lock]` 照旧；还是 (b) 统一只允许块级 `mask`。复核线倾向 (a)（改动面小，`Lock` 的取舍留给 `C01` 评审），但无论选哪种，都要在 §10.3 的文法触点中写明。

**修订要求**：`v3.2` 将 `R-2b`、`R-2c` 列入 §12 待裁定项（给出推荐），拍板后再同步 §4.1、§5.3、§5.4、§10.1（`E0611` 触发条件）、§10.2（`R16` 登记）与 §10.3。

---

## 附录 E：`v3.2` 定点复核修订对账与整案拍板结论（2026-12-06）

### E.1 附录 D 定点复核各项闭环对账表

| 复核项 | 级别 | 附录 D 问题描述 | `v3.2` 处置位置与闭环结果 |
| :---: | :---: | :--- | :--- |
| **`D.2`（`B-2` 遗留）** | Major | `CString`/`CStr`/`WCString`/`WCStr.as_ptr` 为 `std.ffi` 普通 `.jn` 方法，既无法在 `mask [Unsafe]` 块内 `return` 带 `FfiLoan` 的指针（会触 `E0207`），也缺少让调用点受 `E0611` 约束的函数级标记 | 按用户拍板 **`R-2b = A`（`P02-Q14`）**，在 §4.1 第 2 条、§5.3、§5.4、§10.1、§10.2 引入声明属性 **`@unsafe_api("前置条件说明")`**，允许其返回满足 `roots ⊆ Legal(ret)` 的 `FfiLoan`（经 `FlowImpl.ffiLoanRet` 移交调用方 `mask` 块，局部栈根仍报 `E0207`），并规定禁退化为普通函数值（`E0611`）与仅限自由函数/固有 `impl`（`E0112`）。四个 `.as_ptr` 与全部 `std.ffi` 受控原语均直接标 `@unsafe_api("...")` 写成普通代码，零硬编码白名单闭合 `E0611` 触发源。 |
| **`D.3`** | Major | `¬MayContainStrongGc(T)`（`E0613`）仅加在 `ptr_write_own`/`ptr_read_own` 上，可经 `mut_slice_from` / `borrow_mut_slice`（写）或 `slice_from` / `borrow_slice`（读）绕过 | 在 §4.2、§4.3、§8.5、§9 N5、§10.1 `E0613`（并同步 [`P-39` `v1.2`](./container_extensibility_and_inline_buf_proposal.md) §2/§3.3.2/§4）将 `¬MayContainStrongGc(T)` 扩展至全部 **6 个**“裸指针 ↔ 值/切片”原语（`ptr_write_own`、`ptr_read_own`、`slice_from`、`mut_slice_from`、`borrow_slice`、`borrow_mut_slice`），且 `jrt` `[FFI_UNTRACED_GC_REF]` 同步覆盖经视图写入。 |
| **`D.4 #1` + `D.6 R-2c`** | Minor / 裁定 | §10.3 文法触点未写明 `R14` `FnHeader` 的 `MaskClause` 产生式删除还是保留 | 按用户拍板 **`R-2c = (a)`（`P02-Q15`）**，在 §4.1 第 1 条与 §10.3 文法条目第 ⑤ 项明文规定：保留 `R14` 通用 `MaskClause` 产生式（供 `C01 §8.2` 函数头 `mask [Lock]` 等使用），仅语义层拒绝函数头出现 `Unsafe`（报 `E0611`）。 |
| **`D.4 #2`** | Minor | §10.3 未列出 `R15` `E0304`/`E0305` 触发条件文字需增补 `raw` 例外 | 在 §10.3 规范卷触点新增专门条目，逐句写明 `R15` `E0304` / `E0305` 触发描述增补 `raw`/`raw(mut)` 内层允许 `NonView`（含嵌套引用构造器与 `(U?)`，裸写 `raw U?` 报 `W0304`）的例外说明。 |

### E.2 用户整案拍板记录（2026-12-06）

- **拍板日期**：2026-12-06
- **拍板结论**：用户审阅定点复核意见（附录 D）及 `R-2b` / `R-2c` 评估后正式确认同意——**`P02-Q1`～`P02-Q15`（含 `R-1`～`R-5`、`R-2b = A` 含三条防漏细则、`R-2c = (a)`）全部按 §12 拍板定案，本提案 `P-02 v3.2` 正式整案拍板落锤**。
- **落地排期约束**：严格遵守 [`AGENTS.md`](../../../../AGENTS.md) 铁律 3 与[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 3 步，现阶段不改现行规范卷或编译器；待阶段 4 按 §11 的 `S4.1a` → `S4.1b` → `S4.1c` → `S4.2` 四切片将规范（升格 `C02 → R18` 及全仓触点）、四大真值源、检查器（含关 `D385`）、`jrt` `ForeignShadowArena`、`E42` 与 C99 后端同批切换落地。
