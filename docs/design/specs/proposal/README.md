# Jenny 语言候选特性提案总索引（Feature Proposals Master Index）

> **最后更新**：2026-12-11（已归档 `v0.2` 及前置排雷已合入的 10 份提案至 [`v0.2-landed-proposals/`](../../archive/v0.2-landed-proposals/README.md)，拆出 3 份聚焦后续案 `P-23b` / `P-21b` / `P-29b`；**按已拍板的 [`v0.3` 标准库与前置语言底座协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 将元编程三件套 `P-30` / `P-16` / `P-29b` 正式前移至 `v0.3`**）
> **规范入口**：[`../README.md`](../README.md) · **活跃提案**：**16 份** · **已归档提案**：**30 份**（2026-12-11 归档 10 份 + 2026-12-04 归档 20 份）
> **纪律**：遵循 [`AGENTS.md`](../../../../AGENTS.md) 铁律 3（拍板前不改现行规范、生成物、编译器与语料；整案拍板后同批切换）；所有提案经独立验收并合入规范后迁入只读归档目录。

---

## 1. 活跃提案总表（共 16 份，按目标版本与实施优先级排序）

### 1.1 `v0.3` `M0.3.1`（当前主战场：C FFI、容器底座、迭代、格式化与元编程三件套，8 份）

| 编号 | 提案名称与文件链接 | 优先级 | 当前状态 | 实施排期 | 关联规范卷 | 核心设计要点 |
| :-: | :--- | :---: | :---: | :--- | :--- | :--- |
| **P-02** | **[C FFI 互操作、外源内存 `raw T` 统一与域际边界（`C02`）闭环提案](./c_ffi_and_domain_boundary_completion_proposal.md)** | **P0** | 🔎 **`FFI-1` 实施单 `T-20261211-ffi-1-raw-phantom-unsafe-api` 自检通过，待独立验收**（`FFI-2`～`4` 待实施） → **本单部分已验收（报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）** | **`Wave 1` `FFI-1` → `Wave 3` `FFI-2`～`4`**（[总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) · [六切片子计划](../../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)） | `C02` (`→ R18`), `R02`, `R04`, `R06`–`R09`, `R14`–`R17`, `RT-Vol.7` | 合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`（关 `D385`）、块级 `mask [Unsafe]` + `@unsafe_api`、`std.ffi` 6 原语 `E0613` 与 `ForeignShadowArena`、`@repr(C)` `union`/位域、`extern("C") fn`、`@export_c`、`CStr`/`WCString` 与同步宿主 OS PAL（销项 `BG7`），完成后将 `C02` 升格现行 `R18` |
| **P-39** | **[自定义容器扩展性闭环——`InlineBuf<T, N>`、`into_iterate` 与 `Phantom<T>` 提案](./container_extensibility_and_inline_buf_proposal.md)** | **P1** | 🔎 **`P39-3`（`Phantom<T>`）随 `FFI-1` 实施单 `T-20261211-ffi-1-raw-phantom-unsafe-api` 自检通过，待独立验收**（`P39-1`/`P39-2` 待实施） → **本单部分已验收（报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）** | **`Wave 1` `P39-3`/`P39-1` → `Wave 2B` `P39-2`**（`P39-2` 协同 `P-23b`） | `R01`–`R06`, `R08`, `R09`, `R13`, `R17`, `C02` | `InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove` + `[0, len)` 第 6 类活前缀 GC 复合根，解锁 `SmallVec`/`ArrayVec`）、`into_iterate(own self)` 消费遍历协议、`Phantom<T>`（`0B` 全谓词穿透） |
| **P-30** | **[`@spin` 编译期代码纺纱与 `const fn` / `const { ... }` 编译期求值完整提案](./spin_metaprogramming_proposal.md)** | **P0** | ✅ **`v2` 已整案拍板，附录 F 经复核补正并定稿 F.6 五项共享底座（含 `@spin error`，附录 J），就绪开工** | **`Wave 1` `S3-Spin-1`～`3` → `Wave 2B` `S3-Spin-4`（建现行 `R19`）** | `R14`–`R16`, `R01`–`R05`, 新建 `R19` | 平台/静态 `@spin if`（关 `D166`/`D241`）、普通泛型 10 项内建谓词 + `JnTypeDict.pred_mask`（64 位 80B / 32 位 56B 均 0 膨胀）、`const fn`/`const {}`、`@spin fn<T>` + `.spun/` 与 F.6 五项共享契约（含 `@spin error`） |
| **P-18** | **[无载荷 `enum` 底层整数类型绑定（`: IntType`）、显式判别值（`= ConstExpr`）与安全互转提案](./enum_backing_type_and_discriminants_proposal.md)** | **P1** | ✅ **`v3` 已整案拍板，随时可插队** | **`Wave 1` 独立单切片**（`P39-1` / `S3-Spin-3` 前后随时插队） | `R02`, `R03`, `R14`, `R15`, `R17`, `C02` | `enum Name : IntType { A = ConstExpr }` 稀疏/负数判别值、安全互转 `.as<Int>()` / `.try_as<Enum>() -> Enum?`（禁免检 `.as<Enum>()`），直接服务 FFI 协议常量枚举 |
| **P-23b** | **[`iter fn` / `yield` 借用与消费迭代原位展开、控制流析构推演与开放范围提案](./iter_fn_yield_inlining_and_opening_proposal.md)** | **P0** | ✅ **`v1.2` 已整案拍板（2026-12-11，`P23b-Q1`～`Q8` 全按推荐），待 Wave 2B 与 `P39-2` 协同落地** | **`Wave 2B`（与 `P39-2` 协同落地）** | `R01`, `R08`, `R09`, `R13`, `R14`, `R15` | 承接已归档 [`P-23a`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 3～5 步：假设-保证双边 `yield` 契约、`gc` 路径 `KB`/`E0215` 分工、单 `yield` 直联 / 多 `yield` 局部函数外提与无冲突控制码、跨模块私有符号按需提升与 `E0120`/`E0229`/`E0354` |
| **P-06** | **[$2 \times 2$ 字符串与插值字面量、零拷贝构建器 `StringBuf` 及流式 `Display` / `Debug` 格式化提案](./string_formatting_builder_and_literals_proposal.md)** | **P1** | ✅ **`v2.2` 已整案拍板（2026-12-11，`P06-Q1`～`Q11` 全按推荐；`RT-Vol.1 §2.3` 缺口登记 `G-62`），待 Wave 2B `P06-1`～`3` 落地** | **`Wave 2B`（`P06-1`～`3`）** | `R01`–`R05`, `R09`, `R14`–`R17`, `RT-Vol.1` | 收敛为 `"..."` / `` `...` `` × 可选 `f` 前缀（按期望类型定型 `Temp_stmt` `str`/`str?`/`str!E` 或 `String`）、强制收缩冻结 `StringBuf`、`@builtin(builtin_default)`、`@std_fmt_sink` 语义等价下沉与 `E0106` 别名同判、`dyn` 视图适配器与全矩阵 `pub`-only `Debug` |
| **P-16** | **[编译期结构自省（`typeinfo<T>()` / `fields_of` / `variants_of`）与 `@meta` 元数据驱动代码生成提案](./compile_time_reflection_and_meta_attributes_proposal.md)** | **P0** | ✅ **`v2.2` 已整案拍板（2026-12-11，`P16-Q1`～`Q9` 全按推荐；现行缺口登记 `D455`～`D457`、`G-63`/`G-64`），待 `S3-Spin-4` 后 Wave 2B `P16-1`/`P16-2` 落地** | **`Wave 2B` `P16-1`/`P16-2`（紧接 `S3-Spin-4`，解锁 `std.json` 试金石）** | `R14`–`R17`, `R03`, `R05`, `R19` | 非视图 `TypeInfo`/`FieldInfo`/`VariantInfo` + `const fn` 访问器、`@meta`（含 `@meta("debug_skip")`）、`$f.type.inner` + `parse_field<U: FromJson>` + `@spin error`、显式声明透明顶层 `@spin for` + 双槽位免 `(T?)?` + `StructLit` 展开 |
| **P-29b** | **[用户代码受控开放可变个数泛型参数包（`<...T>`）提案](./user_variadic_type_params_proposal.md)** | **P1** | ✅ **`v1.2` 已整案拍板（2026-12-11，`P29b-Q1`～`Q6` 全按推荐），待 Wave 2B `P29b-1` 落地** | **`Wave 2B` `P29b-1`（紧接 `S3-Spin-4`/`P-16 v2.2` 落地）** | `R03`, `R14`, `R15`, `R19` | 承接已归档 [`P-29a`](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) 第 2 步：向用户 `@spin fn` 开放 `<...T: TraitBounds>`、三态形参包 `...args: T` / 元组包 `(...T)`、`pack`/`pack_types`/`pack_len`、定元/模板转发、`.spun` 专用 `# Jenny 语言候选特性提案总索引（Feature Proposals Master Index）

> **最后更新**：2026-12-11（已归档 `v0.2` 及前置排雷已合入的 10 份提案至 [`v0.2-landed-proposals/`](../../archive/v0.2-landed-proposals/README.md)，拆出 3 份聚焦后续案 `P-23b` / `P-21b` / `P-29b`；**按已拍板的 [`v0.3` 标准库与前置语言底座协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 将元编程三件套 `P-30` / `P-16` / `P-29b` 正式前移至 `v0.3`**）
> **规范入口**：[`../README.md`](../README.md) · **活跃提案**：**16 份** · **已归档提案**：**30 份**（2026-12-11 归档 10 份 + 2026-12-04 归档 20 份）
> **纪律**：遵循 [`AGENTS.md`](../../../../AGENTS.md) 铁律 3（拍板前不改现行规范、生成物、编译器与语料；整案拍板后同批切换）；所有提案经独立验收并合入规范后迁入只读归档目录。

---

## 1. 活跃提案总表（共 16 份，按目标版本与实施优先级排序）

### 1.1 `v0.3` `M0.3.1`（当前主战场：C FFI、容器底座、迭代、格式化与元编程三件套，8 份）

| 编号 | 提案名称与文件链接 | 优先级 | 当前状态 | 实施排期 | 关联规范卷 | 核心设计要点 |
| :-: | :--- | :---: | :---: | :--- | :--- | :--- |
| **P-02** | **[C FFI 互操作、外源内存 `raw T` 统一与域际边界（`C02`）闭环提案](./c_ffi_and_domain_boundary_completion_proposal.md)** | **P0** | 🔎 **`FFI-1` 实施单 `T-20261211-ffi-1-raw-phantom-unsafe-api` 自检通过，待独立验收**（`FFI-2`～`4` 待实施） → **本单部分已验收（报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）** | **`Wave 1` `FFI-1` → `Wave 3` `FFI-2`～`4`**（[总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) · [六切片子计划](../../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)） | `C02` (`→ R18`), `R02`, `R04`, `R06`–`R09`, `R14`–`R17`, `RT-Vol.7` | 合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`（关 `D385`）、块级 `mask [Unsafe]` + `@unsafe_api`、`std.ffi` 6 原语 `E0613` 与 `ForeignShadowArena`、`@repr(C)` `union`/位域、`extern("C") fn`、`@export_c`、`CStr`/`WCString` 与同步宿主 OS PAL（销项 `BG7`），完成后将 `C02` 升格现行 `R18` |
| **P-39** | **[自定义容器扩展性闭环——`InlineBuf<T, N>`、`into_iterate` 与 `Phantom<T>` 提案](./container_extensibility_and_inline_buf_proposal.md)** | **P1** | 🔎 **`P39-3`（`Phantom<T>`）随 `FFI-1` 实施单 `T-20261211-ffi-1-raw-phantom-unsafe-api` 自检通过，待独立验收**（`P39-1`/`P39-2` 待实施） → **本单部分已验收（报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）** | **`Wave 1` `P39-3`/`P39-1` → `Wave 2B` `P39-2`**（`P39-2` 协同 `P-23b`） | `R01`–`R06`, `R08`, `R09`, `R13`, `R17`, `C02` | `InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove` + `[0, len)` 第 6 类活前缀 GC 复合根，解锁 `SmallVec`/`ArrayVec`）、`into_iterate(own self)` 消费遍历协议、`Phantom<T>`（`0B` 全谓词穿透） |
| **P-30** | **[`@spin` 编译期代码纺纱与 `const fn` / `const { ... }` 编译期求值完整提案](./spin_metaprogramming_proposal.md)** | **P0** | ✅ **`v2` 已整案拍板，附录 F 经复核补正并定稿 F.6 五项共享底座（含 `@spin error`，附录 J），就绪开工** | **`Wave 1` `S3-Spin-1`～`3` → `Wave 2B` `S3-Spin-4`（建现行 `R19`）** | `R14`–`R16`, `R01`–`R05`, 新建 `R19` | 平台/静态 `@spin if`（关 `D166`/`D241`）、普通泛型 10 项内建谓词 + `JnTypeDict.pred_mask`（64 位 80B / 32 位 56B 均 0 膨胀）、`const fn`/`const {}`、`@spin fn<T>` + `.spun/` 与 F.6 五项共享契约（含 `@spin error`） |
| **P-18** | **[无载荷 `enum` 底层整数类型绑定（`: IntType`）、显式判别值（`= ConstExpr`）与安全互转提案](./enum_backing_type_and_discriminants_proposal.md)** | **P1** | ✅ **`v3` 已整案拍板，随时可插队** | **`Wave 1` 独立单切片**（`P39-1` / `S3-Spin-3` 前后随时插队） | `R02`, `R03`, `R14`, `R15`, `R17`, `C02` | `enum Name : IntType { A = ConstExpr }` 稀疏/负数判别值、安全互转 `.as<Int>()` / `.try_as<Enum>() -> Enum?`（禁免检 `.as<Enum>()`），直接服务 FFI 协议常量枚举 |
| **P-23b** | **[`iter fn` / `yield` 借用与消费迭代原位展开、控制流析构推演与开放范围提案](./iter_fn_yield_inlining_and_opening_proposal.md)** | **P0** | ✅ **`v1.2` 已整案拍板（2026-12-11，`P23b-Q1`～`Q8` 全按推荐），待 Wave 2B 与 `P39-2` 协同落地** | **`Wave 2B`（与 `P39-2` 协同落地）** | `R01`, `R08`, `R09`, `R13`, `R14`, `R15` | 承接已归档 [`P-23a`](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 3～5 步：假设-保证双边 `yield` 契约、`gc` 路径 `KB`/`E0215` 分工、单 `yield` 直联 / 多 `yield` 局部函数外提与无冲突控制码、跨模块私有符号按需提升与 `E0120`/`E0229`/`E0354` |
| **P-06** | **[$2 \times 2$ 字符串与插值字面量、零拷贝构建器 `StringBuf` 及流式 `Display` / `Debug` 格式化提案](./string_formatting_builder_and_literals_proposal.md)** | **P1** | ✅ **`v2.2` 已整案拍板（2026-12-11，`P06-Q1`～`Q11` 全按推荐；`RT-Vol.1 §2.3` 缺口登记 `G-62`），待 Wave 2B `P06-1`～`3` 落地** | **`Wave 2B`（`P06-1`～`3`）** | `R01`–`R05`, `R09`, `R14`–`R17`, `RT-Vol.1` | 收敛为 `"..."` / `` `...` `` × 可选 `f` 前缀（按期望类型定型 `Temp_stmt` `str`/`str?`/`str!E` 或 `String`）、强制收缩冻结 `StringBuf`、`@builtin(builtin_default)`、`@std_fmt_sink` 语义等价下沉与 `E0106` 别名同判、`dyn` 视图适配器与全矩阵 `pub`-only `Debug` |
| **P-16** | **[编译期结构自省（`typeinfo<T>()` / `fields_of` / `variants_of`）与 `@meta` 元数据驱动代码生成提案](./compile_time_reflection_and_meta_attributes_proposal.md)** | **P0** | ✅ **`v2.2` 已整案拍板（2026-12-11，`P16-Q1`～`Q9` 全按推荐；现行缺口登记 `D455`～`D457`、`G-63`/`G-64`），待 `S3-Spin-4` 后 Wave 2B `P16-1`/`P16-2` 落地** | **`Wave 2B` `P16-1`/`P16-2`（紧接 `S3-Spin-4`，解锁 `std.json` 试金石）** | `R14`–`R17`, `R03`, `R05`, `R19` | 非视图 `TypeInfo`/`FieldInfo`/`VariantInfo` + `const fn` 访问器、`@meta`（含 `@meta("debug_skip")`）、`$f.type.inner` + `parse_field<U: FromJson>` + `@spin error`、显式声明透明顶层 `@spin for` + 双槽位免 `(T?)?` + `StructLit` 展开 |
 保留前缀与 `E0117` 收窄 |

### 1.2 `v0.3` `M0.3.3`（原生静态优化与 C99 运行时加速，2 份）

| 编号 | 提案名称与文件链接 | 优先级 | 当前状态 | 实施排期 | 关联规范卷 | 核心设计要点 |
| :-: | :--- | :---: | :---: | :--- | :--- | :--- |
| **P-43** | **[吸收 Koka Perceus/`kklib` 工程精髓的引用计数优化、原地缓冲区复用与 C99 运行时/构建加速提案](./koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)** | **P1** | 📋 **`v1` 初稿，待独立评审与 `P43-Q1`～`Q6` 拍板** | **Phase A 排 `M0.3.3`（`.o` 缓存可先行）；Phase B 协同 `P-06`；Phase C 归 `v0.4`** | `RT-Vol.1`, `RT-Vol.4`, `C01`, `P-06`, `P-41` | 双模态 `String` RC（非原子快路径 + `Send`/FFI 边界 $O(1)$ 晋升）、`String` 末次使用消 `retain+release` 与 `rc==1` 原地扩展、Release `jn_gc_hdr_t` 瘦身 40%～50%（64 位 `40B→24B`）、`.jenny-cache/obj/<sha256>.o` 原子构建缓存 |
| **P-11** | **[可移植 SIMD 向量化运算支持（`std.simd` & `restrict`）提案](./portable_simd_support_proposal.md)** | **P2** | 📋 **`v2` 待评审** | **层一 `restrict` 归 `v0.3` `M0.3.3`；层二 `std.simd` 归 `v1.0`** | `R02`, `R04`, `R05` | 层一：纯所有权路径 `mut` 切片/容器形参向 C99 自动导出 `restrict`；层二：`std.simd` 定宽向量值类型与确定性二叉树浮点归约 |

### 1.3 `v0.4`（多线程同步、结构化异步纤程与高保障形式化验证，5 份）

| 编号 | 提案名称与文件链接 | 优先级 | 当前状态 | 实施排期 | 关联规范卷 | 核心设计要点 |
| :-: | :--- | :---: | :---: | :--- | :--- | :--- |
| **P-21b** | **[无品牌 `BumpArena` 与 `arena T` 跨线程所有权移交（`Send`）与 `owner_domain` 认领提案](./brandless_arena_cross_thread_send_proposal.md)** | **P0** | 📋 **已去品牌拆出，待 `v0.4` 补推演与评审** | **`v0.4` `M0.4.1`** | `R11`, `C01`, `RT-Vol.3` | 承接已归档 [`P-21`](../../archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md)“丙”并清除已废止品牌 `<'a>` 旧文：无品牌 `BumpArena`/`arena T` 跨线程 `Send` 两阶段握手与多 Arena 逆序回滚、`owner_domain` 原子校验、`WorkStealing` 跨 `.await` 拦截 |
| **P-08** | **[Lock-Free 无锁算法与原子指针（`AtomicHeap<T>` & `AtomicShared<T>`）提案](./lock_free_atomic_pointers_proposal.md)** | **P1** | 📋 **`v2` 待评审** | **`v0.4` `M0.4.1`～`M0.4.2`** | `R07`, `R03`, `C01`, `RT-Vol.6` | Part A `AtomicHeap<T>`（$1P$ 独占原子槽）与 Part B `AtomicShared<T>`（$2P$ Split-RC 双字 CAS 无锁槽），配全局 `static` 许可集 |
| **P-09** | **[时间原语（`Instant`/`Duration`）与结构化并发超时取消联动提案](./time_clock_and_fiber_timeout_proposal.md)** | **P2** | 📋 **`v1` 待评审** | **纯值 `Duration` 已进 `v0.3` 组 C；时钟/超时联动归 `v0.4` `M0.4.1`** | `C01`, `R04`, `R05` | 隔离单调时钟 `Instant` 与日历墙钟 `SystemTime`；`fiber.with_timeout`/`with_deadline` 层级化截止期取交集并守恒 A13 完整析构 |
| **P-10** | **[结构化多核分相数据并行（`std.fiber.parallel`）提案](./structured_data_parallelism_proposal.md)** | **P2** | 📋 **`v2` 待评审** | **`v0.4` `M0.4.3`** | `R02`, `R08`, `C01` | `par.for_each`、`par.reduce`、`par.ping_pong`（$O(1)$ 双缓冲头交换）、不相交分块契约与 `Faulted-Barrier` 防死锁退出协议 |
| **P-41** | **[用户级渐进形式化验证（规约扩展、SMT/Lean 双轨验证器与 `@refines` 等价证明）提案](./user_formal_verification_proposal.md)** | **P1** | 📋 **`v1` 初稿，待评审与 `P41-Q1`～`Q8` 拍板** | **`v0.3` 后期起审，MVP→V1→V2 跨 `v0.3` 末～`v0.4` 渐进落地** | `R01`, `R03`–`R06`, `R08`, `R09`, `R14`–`R16`, `formal/` | Opt-in `@verify`/`@trusted`/`@refines`、循环 `invariant`/`decreases`、`ensures_err`、`spec fn`、`ghost`/`proof` 块与独立 `compiler/src/fv/` SMT-LIB2 + Lean 4 双轨后端 |

### 1.4 `v1.0` 及远期储备（1 份）

> *注：原列本节的元编程三件套 **`P-30`、`P-16`、`P-29b`** 已于 2026-12-11 按[协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)前移至 §1.1 `v0.3`；`P-11` 层二（`std.simd`）随 §1.2 合并跟踪。*

| 编号 | 提案名称与文件链接 | 优先级 | 当前状态 | 实施排期 | 关联规范卷 | 核心设计要点 |
| :-: | :--- | :---: | :---: | :--- | :--- | :--- |
| **P-19** | **[吸收 Odin 语言优秀工程特性的语法与类型增强提案](./odin_inspired_ergonomics_proposal.md)** | **P2** | ⏸ **暂缓待拆分成独立小提案** | **远期按痛感择项立项** | `R01`, `R02`, `R04`, `R14`, `R17` | `[Enum]T` 枚举索引数组、`bitset<Enum>`、词法块 `defer { ... }`（若 FFI 场景呼声高可单独小案）、短数组 `.xyzw` Swizzling |

---

## 2. `v0.3` $\rightarrow$ `v1.0` 提案推进路线与依赖图

```mermaid
flowchart LR
    subgraph M031 ["v0.3 · Wave 1~3 (当前主战场 · 解锁 std 全量 17 模块)"]
        direction TB
        P02["P-02 v3.2 (已拍板)\nFFI-1 先行 -> FFI-2~4 PAL\nC02 -> R18"]
        P39["P-39 v1.2 (已拍板)\nInlineBuf / into_iterate / Phantom"]
        P18["P-18 v3 (已拍板)\nenum : IntType / 显式判别值"]
        P30["P-30 v2 (已拍板 · 待校准)\n@spin if / const fn / .spun (R19)"]
        P23B["P-23b (待裁 Q1~Q4)\niter fn / yield 原位展开"]
        P06["P-06 v2 (待审拍板)\n2x2 字符串 / FmtWrite / Display·Debug"]
        P16["P-16 v2 (按 P-30 重写评审)\ntypeinfo / fields_of / @meta"]
        P29B["P-29b (扩写评审)\n用户 <...T> 参数包"]
        P02 --> P39
        P23B -. 协同 P39-2 .-> P39
        P30 --> P16
        P30 --> P29B
        P30 -. 平台 @spin if .-> P02
    end

    subgraph M033 ["v0.3 · Wave 4 / M0.3.3 (原生静态优化与构建加速)"]
        direction TB
        P43["P-43 v1 (待审)\nRC 原地复用 / gc 头瘦身 / .o 缓存"]
        P11A["P-11 层一 (待审)\nC99 restrict 导出"]
    end

    subgraph V04 ["v0.4 (多线程并发 / 异步纤程 / 形式化验证)"]
        direction TB
        P21B["P-21b (待推演)\n无品牌 BumpArena Send"]
        P08["P-08 v2 (待审)\nAtomicHeap / AtomicShared"]
        P09["P-09 v1 (待审)\nInstant / fiber.with_timeout"]
        P10["P-10 v2 (待审)\nstd.fiber.parallel"]
        P41["P-41 v1 (待审)\n用户级 SMT/Lean 验证"]
        P08 --> P10
        P09 --> P10
    end

    subgraph V10 ["v1.0 及远期"]
        direction TB
        P11B["P-11 层二\nstd.simd"]
        P19["P-19 (待拆分)\nOdin 工程特性"]
    end

    P06 -. Phase B .-> P43
    M031 ==> M033 ==> V04 ==> V10
```

---

## 3. 近期评审与执行节奏（按就绪度分三梯队）

| 梯队 | 包含提案 | 下一步动作 |
| :--- | :--- | :--- |
| **第一梯队：已整案拍板，立即可起草实施单** | **`P-02 v3.2`**、**`P-39 v1.2`**、**`P-30 v2`**、**`P-18 v3`** | 按[协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)先起跑 `FFI-1` → `P39-1`，同步做 `P-30 v2` 轻量基线校准并错峰推进 `S3-Spin-1`～`3`；`P-18 v3` 随时插队 |
| **第二梯队：Wave 0/1 集中补稿与评审拍板，进 Wave 2B** | **`P-06 v2`**、**`P-23b`**、**`P-16 v2`**、**`P-29b`** | ① `P-06 v2` 独立评审（对齐 `@meta("debug_skip")`）；② `P-23b` 补推演裁 `Q1`～`Q4`；③ 按 `P-30 v2` 重写 `P-16 v2`（附 `std.json` 验真例）；④ 扩写 `P-29b` 并评审 |
| **第三梯队：Wave 2 间隙评审，排入 `M0.3.3` / `v0.4`** | **`P-43 v1`**、**`P-11`**（层一）、**`P-41 v1`** | 错峰安排独立评审，不阻塞 `v0.3` 核心语言底座与标准库 17 模块建设 |

---

## 4. 已归档提案总索引（共 30 份，永久只读）

### 4.1 第二批归档（10 份，2026-12-11，`v0.2` 发布与前置排雷已合入）

> 正文冻结于 [`docs/design/archive/v0.2-landed-proposals/`](../../archive/v0.2-landed-proposals/README.md)（永久只读，不当现行规范引用）。

| 编号 | 提案 | 归档时状态 | 后续增量去向 |
| :-: | :--- | :--- | :--- |
| **P-01** | [目标平台 32/64 位数据模型与物理布局 ABI 规范提案](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) | 全文（含 §4 `v2.2`）已合入并随 `M0.2.3` 验收 | 无 |
| **P-04** | [GC 纯引用计数编译选项（`gc_policy = "rc_only"`）提案](../../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md) | 全部 3 步已合入 `R13`/`RT-Vol.4` 并验收 | 无 |
| **P-12** | [Jenny 运行期库（`libjenny_rt`）分层架构提案](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md) | 拍板范围 `libjenny_rt v1`（`L0+L1`）已验收发布 | `L3-sync` 归 `P-02 v3.2`/`RT-Vol.7`；`L2` 归 `RT-Vol.5`–`07`（`v0.4`） |
| **P-21** | [全局共享 `ArenaTable` 与跨线程所有权移交提案（甲/乙原件）](../../archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md) | 甲并入 `P-07`，乙已验收合入 `R11`/`RT-Vol.3` | 丙去品牌拆出至 [`P-21b`](./brandless_arena_cross_thread_send_proposal.md) |
| **P-23** | [内建 `iter fn` 统一迭代协议提案（`P-23a` 原件）](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) | 第 1～2 步内建迭代协议已合入并验收 | 第 3～5 步拆出至 [`P-23b`](./iter_fn_yield_inlining_and_opening_proposal.md) |
| **P-29** | [可变个数泛型参数与元组声明提案（`P-29a` 原件）](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) | 第 1 步 `Tuple<...T>`、`.pN`、元组模式与 `T12` 转正已验收 | 第 2 步用户参数包拆出至 [`P-29b`](./user_variadic_type_params_proposal.md) |
| **P-36** | [标准库四层模块架构、Rust/C++ 映射总则与符号查询提案](../../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) | 顶层架构、映射总则、5 卷规范修改与 `Std-Prep-Frontend` 已验收 | 建设归[`std` 执行计划](../../../plan/archive/2026-12-08_std_foundation_remediation_plan.md)与[接口清单 `v4`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md)；查询归 [`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md) |
| **P-38** | [显式只读切片 `[]T` 与独占可变切片 `mut []T` 提案](../../archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md) | `P38-1`/`P38-2` 全栈与 Lean `E42` 已验收 | 无 |
| **P-40** | [内建 `Hash` 特征统一 32 位契约提案](../../archive/v0.2-landed-proposals/u32_hash_contract_proposal.md) | 全栈切流（关 `D143`）已独立验收 | 无 |
| **P-42** | [标量不可替代硬件算术内建原语下沉与 C99 指令真化提案](../../archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md) | `Std-Found-2b` 4 组 76 原语与 `__builtin_*` 已独立验收 | 无 |

### 4.2 第一批归档（20 份，2026-12-04，`v0.2` 规范净版切流前已完结/撤回）

> 正文冻结于 [`docs/design/archive/v0.2-working-specs/proposals/`](../../archive/v0.2-working-specs/README.md)（永久只读）。剥离尾项去向：`P-03` §5 `try_reserve` → [全局计划 `v3`](../../../plan/next_full_implementation_plan.md)；`P-05` `WCStr` → [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md)；`P-07` §2.1–§2.2 `@spin` → [`P-30`](./spin_metaprogramming_proposal.md)。

| 编号 | 提案 | 归档时状态 |
| :-: | :--- | :--- |
| **P-03** | [标准库核心容器、相等哈希契约与 `std.mem` 原语提案](../../archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md) | Part A 落地；容器部分由 `P-36`/接口清单取代，`try_reserve` 移交总计划 |
| **P-05** | [String 内部编码与 ASCII 快速路径提案](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md) | §3.1 合入；API 由 `P-36`/`P-37` 取代，`WCStr` 并入 `P-02` |
| **P-07** | [编译期元编程 `@spin` 语义边界与语法遗留项收口提案](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) | §2.3/§3.1–§3.4 已落地验收；§2.1–§2.2 由 `P-30` 接续 |
| **P-13** | [包与模块系统（`Tapestry.toml`）设计提案](../../archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) | 已验收落地 |
| **P-14** | [内建基础类型单一真值源与双路生成提案](../../archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md) | 已验收落地 |
| **P-15** | [语言运算符语义体系与 `@operator` 闭环提案](../../archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md) | 已验收落地 |
| **P-17** | [编译期常量 `const`、受控常量泛型、类型别名与类型集约束提案](../../archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) | 已验收落地 |
| **P-20** | [`handle(own) T` 唯一主柄与 `handle T` 弱柄分离提案](../../archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) | 已验收落地 |
| **P-22** | [检查器默认拒绝与健全性矩阵提案](../../archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md) | 已验收落地 |
| **P-24** | [`impl` 目标模式与不相交特化提案](../../archive/v0.2-working-specs/proposals/impl_target_patterns_and_disjoint_specialization_proposal.md) | 已验收落地 |
| **P-25** | [取消视图隐式构造与统一栈 `dyn` 来源提案](../../archive/v0.2-working-specs/proposals/view_conversion_and_dyn_origin_proposal.md) | 已验收落地 |
| **P-26** | [结构体字段可见性提案](../../archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md) | 已验收落地 |
| **P-27** | [可空切片写法 `[]? T` 提案](../../archive/v0.2-working-specs/proposals/nullable_slice_syntax_proposal.md) | 已验收落地 |
| **P-28** | [显式顶层解引用与整点位投影运算符（`*expr`）提案](../../archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) | 已验收落地 |
| **P-31** | [内建类型 Trait 与运算符蓝图全量显式化及预解析 AST 提案](../../archive/v0.2-working-specs/proposals/builtin_traits_operators_and_preparsed_ast_proposal.md) | 已验收落地 |
| **P-32** | [Trait 约束别名提案（`type EH = Eq + Hash`）](../../archive/v0.2-working-specs/proposals/trait_bound_alias_proposal.md) | 已验收落地 |
| **P-33** | [内建存储约束标记特征 `NonView`、`Boxable` 与 `ArenaStorable` 提案](../../archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md) | 已验收落地 |
| **P-34** | [带品牌参数的用户类型（`struct AstNode<'a>`）提案](../../archive/v0.2-working-specs/proposals/arena_brand_parameterized_types_proposal.md) | 已撤回（由 `P-35` 取代） |
| **P-35** | [废除 Arena 品牌系统（`'a`）与 `@safe` 运行期校验直访提案](../../archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) | 已验收落地 |
| **P-37** | [标准库前置内建底座补缺、切片冻结与 UTF-8 字节对齐提案](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) | 已验收落地 |
