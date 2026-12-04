# Jenny 语言规范总索引

> **定位**：全部现行与候选规范卷的唯一入口（2026-10-25 [规范目录重组](../../plan/archive/spec_layout_reorg_proposal.md)，取代原 `docs/design/mvp/specs/README.md` 与 `docs/design/next/specs/README.md`）。
> **目录不代表成熟度**：`core/`、`surface/`、`next/` 只是卷组名，卷号沿用（“core/02”“next/05”等引用全部有效）。成熟度看各卷页首与 §2；第一版编译器的实现范围看 §3。
> **方法论**：誊写制——v2.0 全量规范冻结于 [`../archive/v2.0/`](../archive/v2.0/)（只读证据存档），各卷改写处加脚注“原设计／改写理由”。
> **推演与核查报告**：[`tests/`](./tests/)；缺陷状态的唯一台账：[`tests/defect_ledger.md`](./tests/defect_ledger.md)。

---

## 1. 两个独立的标注

| 维度 | 记在哪里 | 取值 |
| :--- | :--- | :--- |
| **成熟度** | 每卷页首“成熟度”行，汇总于 §2 | **现行**：已拍板、满足准出门禁（MVP 卷以 M0 冻结为准），是实现依据；**候选**：纸面推演已完成、尚有未决项，评审对象；**草案**：推演未完成或含大量 🔬 |
| **实现范围** | 节级标注 `【MVP】` / `【vNext】` / `【deferred】`；文法产生式级 `tier: mvp \| vnext`；属性登记表“状态”列 | 第一版编译器只实现【MVP】部分，其余由门禁拦截（`E0109`）；汇总于 §3 |

成熟度从候选升为现行，按 [vNext 存储域成熟化计划](../../plan/vnext_domain_maturation_plan.md) §2 的准出门禁判定，升级记入 §2。

## 2. 卷目与成熟度

### core/ —— L0 安全公理层

修改必须伴随纸面推演复审 + 编译器正反例测试。

> **内存模型公理层**（2026-10-28 落地批次 B0–B7 完成：B1 写入 core/00、core/05，B2–B6 把规则落到 core/01–04 与 next/00–05，M-S06 暂缓）：基本概念与根公理、工作公理 `A1`–`A16`、规则归属、联合接口表见 [core/00](./core/00_memory_model.md) §10–§12 与附录 D，各类存储的定义语义（存储类别卡片）见 [core/05](./core/05_storage_classes.md)；公理层优先于专卷（core/00 §9.3）。其余拟议修改按[落地批次计划](../../plan/archive/k5_landing_batches_plan.md) B2–B7 写入各卷，落地前现行规范卷仍是实现依据。论证记录见 [`docs/design/memory/`](../memory/README.md)，工程架构选型手册见 **[《对象内存域选型与最佳实践指南》](../memory/memory_domains_best_practices.md)**。

| 卷 | 内容 | 成熟度 |
| :--- | :--- | :--- |
| [core/00 内存模型](./core/00_memory_model.md) | 总纲与公理层：存储类别、统一生命周期、跨域引用矩阵、静 / 动态借用轨道、线程共享；根公理、工作公理 `A1`–`A16`、规则归属；附录 D 联合接口表 | 现行 |
| [core/01 类型](./core/01_types.md) | 标量、序列三级、字符串两态、struct / enum / `T?` / 元组、字面量定型 | 现行 |
| [core/02 所有权与借用](./core/02_ownership_and_borrowing.md) | 参数三态、σ 状态机、RAII、位置级立法、借用绑定演算、`drop x` | 现行 |
| [core/03 视图与溯源](./core/03_views_and_origin.md) | `IsView`、Origin 演算、五条封锁公理 | 现行 |
| [core/04 错误与 effect](./core/04_errors_and_effects.md) | 三层错误截断、平凡值载荷、parent 链、effect 推导 + 边界授予、`uncheck` 围栏 | 现行 |
| [core/05 存储类别](./core/05_storage_classes.md) | 九类存储与两类槽的定义语义：每类一张 17 行卡片（所有者、逻辑死亡、回收、存活见证、静态消除条件、承载限制、出口、根公理守恒证明）；F-4 白盒写原语 | 现行 |

### surface/ —— L1 语义表面层

允许跟随实现迭代，迭代后回填规范。

| 卷 | 内容 | 成熟度 |
| :--- | :--- | :--- |
| [surface/01 语法与控制流](./surface/01_syntax_control_flow.md) | 词法、控制流、栈闭包、`\|>`（产生式以 next/00 为准） | 现行 |
| [surface/02 模块与蓝图](./surface/02_modules_and_blueprint.md) | `.jni` / `.jn` 双平面、契约与两阶段验证、`allow_effects`、盲测隔离 | 现行 |
| [surface/03 标准库表面](./surface/03_stdlib_surface.md) | `new` 表达式与释放、`Vec` / `String` / `Option` / `Result` 最小 API、`SlotBuf<T>` | 现行 |

### next/ —— 扩展卷组（源自 vNext，卷号沿用）

| 卷 | 内容 | 成熟度 |
| :--- | :--- | :--- |
| [next/00 语法与控制流（文法真值源）](./next/00_syntax_and_control_flow.md) | 关键字表、优先级表、附录 A EBNF（编译器语法表由此生成）、完整语法 | **现行**（单一真值源；vNext 产生式以 `tier` 区分） |
| [next/01 Traits 与泛型](./next/01_traits_and_generics.md) | trait、关联类型、`dyn` 三态、三位一体泛型编译、谓词封闭表（擦除载体上的类型谓词，§4.3） | **现行**（2026-11-01 `S1.5` 升格） |
| [next/02 并发与纤程](./next/02_concurrency_and_fiber.md) | Fiber、`fiber.scope`、`SyncContext`、Send / Sync 封闭判定、`shared(mode) T` | 候选 |
| [next/03 GC 与托管堆](./next/03_gc_and_managed_heap.md) | 统一 RC + 影子帧/复合根后备追踪、隐式守卫 `KA`/`KB`、两遍清扫与 `gc_policy` | 候选（同步单线程主体已完成，完整升格留 `v0.4`） |
| [next/04 Arena](./next/04_arena.md) | `arena T` 运行期校验胖指针、全局 `ArenaTable`、派生借用计数（隐式守卫 KR）、`arena []T` / `arena str`（`P-35` 已移除品牌系统） | **现行（v0.2 S2.8 升格）** |
| [next/05 Handle 与运行期借用](./next/05_handle_and_runtime_borrow.md) | `handle T` 统一句柄表、`HandleError`、`borrow T`、`rcheck`、`TreeOnly` 非树宿主禁令 | **现行（v0.2 S2.8 升格）** |
| [next/06 域际边界](./next/06_domain_boundary.md) | 跨域迁移通道、外来内存 `raw T` | 草案 |
| [next/07 栈动态分配](./next/07_stack_dynamic_alloc.md) | `new stack [n]T { fill: v }`、可扩容帧栈 | **现行（v0.2 S2.8 升格）** |
| [next/08 诊断码注册表](./next/08_diagnostics_registry.md) | 全语言诊断码与 panic 名（`diag-sync` / `diag-check`） | **现行**（单一真值源） |
| [next/09 属性登记表](./next/09_attributes_registry.md) | 全语言属性名、附着位置、参数（`attr-sync` / `attr-check`） | **现行**（单一真值源） |
| [next/10 内建类型与方法登记表](./next/10_builtins_registry.md) | 全语言内建类型、内建错误、标量关联常量与内建方法（`builtin-sync` / `builtin-check`） | **现行**（单一真值源） |

卷间依赖：next/00 是各卷的语法载体；next/01 是 next/02（`Send` / `SyncContext`）与 next/03（`GcTrace`）的概念上游；next/03 的推演是 next/02 帧根与取消语义的前置。

### proposal/ —— 候选特性设计提案（评审中）

经深入探讨与设计推演的语言特性及标准库演进提案（完整优先级、依赖图与合入批次见 **[提案总索引 `./proposal/README.md`](./proposal/README.md)**）：

| 编号 | 提案 | 优先级 | 建议实施阶段 | 关联规范卷 | 状态 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **P-17** | [编译期常量 `const`、受控常量泛型 `<T, const N: isize>`、类型别名 `type`、`isize`/`usize` 平台透明别名、类型集约束 `<T: A \| B>`、`ptr<T>` 与内建蓝图直通提案](../archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) | **P0** | 阶段 2 入口 | next/00, next/01, next/08–10, core/01, core/04, surface/03 | **已拍板并合入**；`v9` （P17-1..5 已落地） |
| **P-20** | [`handle(own) T` 唯一所有权主柄、`handle T` 默认弱柄分离与存储域规则盲区修复提案](../archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) | **P0** | 阶段 2 (`S2.2` 前) | next/05, next/00, next/01, next/03, next/08, next/10, core/00, core/02, core/04, core/05 | **已拍板**（2026-11-11）；`v3.1` + 附录 F，**待 `S2.2-0` 合入**（`P20-R1`～`R11` 已裁定） |
| **P-21** | [全局共享 `ArenaTable`、归属域迁移（`owner_domain`）与 Arena 跨线程所有权移交（`Send`）提案](./proposal/arena_cross_thread_transfer_and_global_table_proposal.md) | **P0** | 阶段 2 (`S2.3`) ～ 阶段 3 (`S3.x`) | next/04, next/02, next/03, next/01, core/00, core/04, core/05, runtime/03 | 甲、乙复审通过，**待合入**（S2.3 前）；`v2.1` （甲已并入 `P-07 §3.3`；丙随 `S3.x`，合入前补推演） |
| **P-22** | [检查器默认拒绝与健全性矩阵提案](../archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md) | **P0** | 阶段 2 (`S2.1b`，`S2.2` 前) | core/01, core/03, surface/02, next/08 | **已拍板，实施中**；（b-0～b-4 完成，b-4 2026-11-10 准出；b-5 已派） |
| **P-24** | [`impl` 目标模式与不相交特化提案](../archive/v0.2-working-specs/proposals/impl_target_patterns_and_disjoint_specialization_proposal.md) | **P0** | 阶段 2 (`S2.1b-3` 返工同批) | next/01, next/08, next/10, core/02, surface/02 | **已拍板并落地**；`v1.2` （S2.1b-3；b-3 准出 2026-11-09 有条件通过） |
| **P-25** | [取消视图隐式构造与统一栈 `dyn` 来源提案](../archive/v0.2-working-specs/proposals/view_conversion_and_dyn_origin_proposal.md) | **P0** | 阶段 2 (`S2.1b-3` R15 `S1`–`S5`) | core/01, core/03, next/01, next/08, next/10 | **已拍板并全部落地**；`v2.2` （组 1 随 S2，组 2、组 3 随 S3 / S5e；S5 验收带已知项通过） |
| **P-23** | [`enumerate` 与 `iterate` 的内建声明及统一迭代协议提案](./proposal/builtin_iteration_declaration_proposal.md) | **P0** | 阶段 2 (内建部分 `S2.1b` / `S2.3` 联动 / `S2.7a–b` 标准库) | next/00, next/10, next/08, core/01, core/02, core/03, core/05, next/03, next/04, surface/01 | **已拍板（实施拆分）**；`v2.3` （第 1 步已落地；第 3 步 `yield` 开放范围待 S2.7a 前裁定） |
| **P-18** | [无载荷 `enum` 底层整数类型绑定（`: IntType`）、显式判别值（`= ConstExpr`）与安全互转提案](./proposal/enum_backing_type_and_discriminants_proposal.md) | **P1** | 阶段 2 / 阶段 4 | next/00, core/01, next/01, next/06, next/08, next/10 | **已拍板**（2026-11-10）；`v3`，待 S2.7b 合入；（批次 2D 第 2 步，S2.7b） |
| **P-19** | [吸收 Odin 语言优秀工程特性的语法与类型增强提案](./proposal/odin_inspired_ergonomics_proposal.md) | **P2** | 阶段 2 ～ 阶段 5 | next/00, core/01, core/02, core/04, next/10 | 待评审；`v1` （拆分成案，不进阶段 2） |
| **P-14** | [语言内建基础类型（`builtin`）单一真值源、双路生成与 `builtin` / `std` 分层设计提案](../archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md) | **P0** | 阶段 1 末 | next/10, surface/02, surface/03, core/01, core/04 | **已拍板并合入**；`v5` （S1.4c-1 落地） |
| **P-15** | [语言运算符完整语义体系与 `@operator` 受控重载闭环提案](../archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md) | **P1** | 阶段 1 末 | next/00, next/01, core/01, core/02, next/08–10 | **已拍板并合入**；`v3` （S1.4c-2 落地） |
| **P-16** | [编译期结构自省（`typeinfo<T>()` / `@spin for`）与 `@meta` 元数据驱动代码生成提案](./proposal/compile_time_reflection_and_meta_attributes_proposal.md) | **P1** | 阶段 2 / 阶段 3 | next/00, next/01, next/08–10, surface/02 | **退回**；移出阶段 2 |
| **P-13** | [Jenny 包与模块系统（`Tapestry.toml` 统一索引、`mod.jni` 约定与三平面编译元数据）设计提案](../archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) | **P0** | 阶段 1 | surface/02, core/03, core/04, next/08 | **已拍板并合入**；`v1.3` （S1.4b 落地） |
| **P-01** | [目标平台 32/64 位数据模型与物理布局 ABI 规范提案](./proposal/target_abi_and_32_64_layout_proposal.md) | **P0** | 阶段 1–4 贯穿 | core/01, core/04, next/00–05 | **§2–§3 已合入**；`v2`，§4 待 S4.0 |
| **P-02** | [C FFI 互操作、外源内存 `raw T` 与域际边界（`next/06`）闭环提案](./proposal/c_ffi_and_domain_boundary_completion_proposal.md) | **P0** | 阶段 4 (S4.1–S4.2) | next/06, core/00, core/05, next/00, next/08, next/09 | 待评审；`v2` |
| **P-03** | [标准库核心容器（`HashMap`/`HashSet`/`VecDeque`）、相等哈希契约与 `std.mem` 原语提案](../archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md) | **P0** | 阶段 1 末 / 阶段 2 | surface/03, core/01, core/02, next/01 | **Part A 已合入 (`S1.4c-3`）*；Part B **未拍板**，待修订到 `v4`；（批次 2D 第 5 步，S2.7b） |
| **P-12** | [Jenny 运行期库（`libjenny_rt`）分层架构、按需裁剪与模块拆分提案](./proposal/runtime_library_architecture_proposal.md) | **P0** | 阶段 1–4 贯穿 | core/00–05, next/01–07, [runtime/*](./runtime/README.md) | 待评审；`v1` |
| **P-04** | [GC 纯引用计数编译选项（`gc_policy = "rc_only"`）提案](./proposal/gc_acyclic_compile_option_proposal.md) | **P1** | 阶段 2 (`S2.4` / `S2.7`) + `M0.2.3` | next/03, surface/02, next/08 | **第 1 步实施完成（`S2.4-1` + `S2.4-2`），待独立验收**（实施单 `T-20261128-s2-4-2-gc-policy`；第 2 步随 `S2.7`，第 3 步随 `M0.2.3`） |
| **P-05** | [String 内部编码与 ASCII 快速路径提案](../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md) | **P1** | 阶段 2 / 阶段 4 | core/01, surface/03, next/06 | **§3.1 已合入**；§3.2.2 API **未拍板**，待修订到 `v3`（S2.7b）；`WCStr` 待 S4.1 |
| **P-06** | [可变字符串构建器 `StringBuf`、类型安全格式化与多行/原始字符串提案](./proposal/string_formatting_builder_and_literals_proposal.md) | **P1** | 阶段 2 / 阶段 4 | surface/03, core/01, next/00, next/08 | **未拍板**，待修订到 `v2`；（批次 2D 第 1、4 步，S2.7b） |
| **P-07** | [编译期元编程 `@spin` 语义边界与语法遗留项收口提案](../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) | **P1** | 阶段 2 (S2.3) | next/00, next/04, next/08, next/09 | **§2.3、§3.1、§3.2 已合入**；**§3.3 `arena []T` / `arena(mut) []T` 与 §3.4 语句级 `@safe` 已拍板（2026-11-17）**，待随 S2.3 前置合入；§2.1、§2.2 由 [`P-30`](./proposal/spin_metaprogramming_proposal.md) 接续 |
| **P-30** | [`@spin` 编译期代码纺纱与 `const fn` / `const { ... }` 编译期求值完整提案](./proposal/spin_metaprogramming_proposal.md) | **P1** | 阶段 3 (`S3-Spin-1..4`) | next/11(拟建), next/00, next/01, next/08, next/09, surface/02, core/01–04 | **`v2` 修订完成，待复审**；`v2`（接续并取代 `P-07` §2.1–§2.2，`@spin dsl` 本版暂缓，关联台账 `D166`） |
| **P-08** | [Lock-Free 无锁算法与原子指针提案](./proposal/lock_free_atomic_pointers_proposal.md) | **P1** | 阶段 3 (S3.2–S3.3) | core/05, next/01, next/02 | 待评审；`v2` （已过评审修订） |
| **P-09** | [时间原语（`Instant`/`Duration`）与结构化并发超时取消联动提案](./proposal/time_clock_and_fiber_timeout_proposal.md) | **P2** | 阶段 3 (S3.3–S3.4) | next/02, surface/03, core/04 | 待评审；`v1` |
| **P-10** | [结构化多核分相数据并行提案](./proposal/structured_data_parallelism_proposal.md) | **P2** | 阶段 3 末 / 阶段 5 | core/01, core/02, next/02 | 待评审；`v2` （已过评审修订） |
| **P-11** | [可移植 SIMD 向量化运算支持提案](./proposal/portable_simd_support_proposal.md) | **P2** | 阶段 4 / 阶段 5 | core/01, core/04, surface/03 | 待评审；`v2` （已过评审修订） |

### runtime/ —— 运行期库（`libjenny_rt` & `jrt`）模块化设计专卷

将语言规范中的安全公理与 ABI 契约落地为运行期底层数据结构、状态机与 C99 导出原语（`__jn_*`），总索引见 **[`./runtime/README.md`](./runtime/README.md)**：

| 卷 | 内容 | 状态 |
| :--- | :--- | :--- |
| [runtime/01 对齐分配器、字符串 RC 头与旁路帧栈](./runtime/01_allocator_and_string_rt.md) | `__jn_alloc`/`try_alloc`、`ptr - 8` 字符串 RC 头与溢出撤回、`StringBuf` 零拷贝冻结、`local_arena` 旁路帧栈 | 草案 v1 |
| [runtime/02 错误注册表、三级故障拆栈与自愈遥测](./runtime/02_error_fault_and_telemetry_rt.md) | `__jn_error_registry`、`ErrorNode` 链、`ErrorTrace`、`panic = contain` 隔离拆栈、`Heal@k` 遥测 JSON | 草案 v1 |
| [runtime/03 分块 Arena、代际句柄表与运行期借用守卫](./runtime/03_arena_and_handle_rt.md) | `ArenaTable`（`{gen, readers}` + `KR` 守卫）、`HandleTable`（跨类型复用 + `gen` 饱和退役）、`rcheck` 借用表 | 草案 v1 |
| [runtime/04 双模式托管堆 GC 引擎（`tracing` vs `rc_only`）](./runtime/04_gc_dual_mode_engine_rt.md) | `gc T` 头部、`KA`/`KB` 守卫、影子栈与两遍清扫、`rc_only` 第 5 步精确环检测与发布版裁剪 | 草案 v1 |
| [runtime/05 结构化纤程调度器、地址恒定异步帧与拆除续点](./runtime/05_fiber_scheduler_and_teardown_rt.md) | 地址恒定异步帧、`Local`/`SyncContext`/`WorkPool` 调度器、分层时间轮、拆除续点屏障（守恒 A13） | 草案 v1 |
| [runtime/06 同步原语、生产等待图死锁检测与双字无锁运行时](./runtime/06_sync_waitgraph_and_lockfree_rt.md) | `shared` 写锁故障中毒、Wait-For Graph 增量死锁环检测、`AtomicShared` 双字 CAS、`Faulted-Barrier` | 草案 v1 |
| [runtime/07 C FFI 边界防火墙、跨平台异步 I/O 反应器与宿主 PAL](./runtime/07_ffi_firewall_and_os_pal_rt.md) | `@extern("C")` 回调故障防火墙、`io_uring`/`epoll`/`kqueue`/`IOCP` 反应器桥接、Windows `WCStr` 栈缓冲转换 | 草案 v1 |

## 3. MVP 范围索引

第一版编译器的实现义务（原 `docs/design/mvp/specs/` 目录拆除后，MVP 只在此处与各节标注中出现）：

| 范围 | 内容 |
| :--- | :--- |
| 全卷 | core/00–04、surface/01–03 中标【MVP】的节（core/00 的【vNext】节除外） |
| 文法 | next/00 附录 A 中 `tier: mvp` 的产生式；`vnext` 产生式由门禁报 `E0109` |
| 诊断 | next/08 中状态为“现行”的码 |
| 属性 | next/09 中状态为“现行”的属性（当前无；全部属性随 vNext） |
| 不在 MVP | next/01–07 全部特性（`gc` / `handle` / `borrow` / `arena` / `shared` / `new stack` / `raw`、并发、traits）；deferred 总清单见 [MVP 计划 §3.2](../../plan/archive/mvp_minimal_verifiable_plan.md) |

## 4. 旧路径映射

2026-10-25 起旧路径失效，仓库内链接已全部改写；历史文档正文中的旧路径文字保留原样。

| 旧路径 | 新路径 |
| :--- | :--- |
| `docs/design/mvp/specs/core/*` | `docs/design/specs/core/*` |
| `docs/design/mvp/specs/surface/*` | `docs/design/specs/surface/*` |
| `docs/design/next/specs/*` | `docs/design/specs/next/*` |
| `docs/design/mvp/tests/*`、`docs/design/next/tests/*` | `docs/design/specs/tests/*` |
| `docs/design/mvp/specs/README.md`、`docs/design/next/specs/README.md` | 本文件 |

逐文件映射见 `compiler/tests/surface/reorg_rename_map.json`（迁移验证用）。
