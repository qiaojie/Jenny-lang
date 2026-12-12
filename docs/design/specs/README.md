# Jenny 语言规范总索引

> **适用版本**：`v0.2` 同步语言基线（正式语言参考 4 篇 17 章 `R01`–`R17` + 远期候选 2 卷 `C01`–`C02`）。
> **成熟度口径**：**现行**（`reference/`）= 编译器实现、回归语料与独立验收的权威依据；**候选 / 草案**（`candidate/`）= 面向 `v0.3` / `v0.4` 的评审对象，非现行实现依据（具体升格准出门禁见 [`vnext_domain_maturation_plan.md`](../../plan/archive/vnext_domain_maturation_plan.md) §2）。
> **历史底稿与归档查证入口（唯一）**：本索引为现行活规范中唯一指向只读历史归档的查证入口——`v0.2` 阶段带演进批注的工作底稿（原 `core/`、`surface/`、`next/` 目录及首批 20 份已完结/已撤回提案）冻结存档于 [`../archive/v0.2-working-specs/README.md`](../archive/v0.2-working-specs/README.md)（含完整旧目录与新章映射查证入口，另见 [`spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)）；`v0.2` 发布与前置排雷已合入的第二批 10 份提案冻结存档于 [`../archive/v0.2-landed-proposals/README.md`](../archive/v0.2-landed-proposals/README.md)；早期 v2.0 规范快照冻结于 [`../archive/v2.0/README.md`](../archive/v2.0/README.md)。历史归档文件只读，不作现行规范引用（铁律 11）。

---

## 1. 六区职责分工地图

| 目录 | 定位与内容 | 成熟度 / 维护纪律 |
| :--- | :--- | :--- |
| [`reference/`](./reference/) | **正式语言参考（18 章 `R01`–`R17`、`R19`）**：覆盖语法语义、所有权与内存公理、动态存储域与单线程 GC、四大机读真值源与元编程专章 | **现行**；全部 18 章纳入 `ZERO_DEBT_VOLUMES` 硬门禁（`D1/D2/D3/D3f/D5 = 0`） |
| [`candidate/`](./candidate/) | **远期候选扩展卷（2 卷 `C01`–`C02`）**：并发与纤程（`v0.4`）、域际迁移与外来内存 C FFI（`v0.3`/`v0.4`） | **候选 / 草案**；评审对象，暂不纳入零债硬门禁 |
| [`runtime/`](./runtime/README.md) | **运行期库设计专卷（7 卷）**：`libjenny_rt` 与 `jrt` 底层数据结构、状态机与 C99 导出原语（`__jn_*`） | **设计草案**；详见 [`runtime/README.md`](./runtime/README.md) |
| [`proposal/`](./proposal/README.md) | **活跃语言特性设计提案**：尚未完结、分阶段推进或待评审的活跃提案（已完结提案统一归档） | 单一索引见 [`proposal/README.md`](./proposal/README.md) |
| [`tests/`](./tests/) | **回测清单、公理语料、缺陷台账与纸面推演档案**：回归映射、35 号 K0 公理例集与历史推演报告 | 活门禁入口与历史证据共存，见 §4 |
| [`../archive/`](../archive/) | **只读历史归档快照**：`v0.2-landed-proposals/` 已合入提案、`v0.2-working-specs/` 工作底稿与提案快照、`v2.0/` 历史规范快照 | **永久只读**（铁律 11），仅作查证存档 |

---

## 2. 正式语言参考目录（`reference/01`～`17`、`19`）

### 第一篇：语言基础与模块表面（`R01`～`R05`）

| 短代号 | 章名 | 覆盖范围 | 成熟度 |
| :---: | :--- | :--- | :---: |
| **`R01`** | [第 01 章：声明、表达式、控制流、模式与闭包](./reference/01_declarations_expressions_and_control_flow.md) | `val`/`var` 与声明处类型可见、显式 `return` 终止性、值表达式、`for`/`while`/`guard`、模式匹配与穷尽性、三轨闭包、`\|>` 管道与 `iter fn` 门禁边界 | 现行 |
| **`R02`** | [第 02 章：类型系统、字面量定型与 ABI 布局](./reference/02_type_system.md) | 标量与数值转换、字面量约束定型与自然型兜底、序列三级、字符串三态、`struct`/`enum`/`T?`/元组、引用构造器良构与组合矩阵 | 现行 |
| **`R03`** | [第 03 章：Trait、运算符重载、动态分发与泛型](./reference/03_traits_and_generics.md) | Trait 与约束别名、自动合成与 `@operator`、`impl` 目标模式与不相交特化、三态 `dyn` 与 `VTable`/类型查询、三位一体泛型、五特征推导与擦除谓词封闭表 | 现行 |
| **`R04`** | [第 04 章：错误处理、故障分级与 Effect 能力体系](./reference/04_errors_and_effects.md) | 三层错误截断与 `pub error`、16B 同构错误 ABI 与 `parent` 链、向下还原、`raise`/`?`/`??`/`catch`、Effect 推导与双门禁授予、`uncheck` 围栏、故障三级分级 | 现行 |
| **`R05`** | [第 05 章：模块、蓝图契约、包管理与内建 / 标准库表面](./reference/05_modules_blueprints_and_stdlib_surface.md) | `.jni`/`.jn` 双文件配对与三级可见性、契约两阶段验证、`Tapestry.toml` 与三平面契约、路径与名字解析、`new`/`drop` 统一入口、内建核心语义表面与 `std.mem` | 现行 |

### 第二篇：所有权与内存模型（`R06`～`R09`）

> **公理层权威地位**：[`R06`](./reference/06_memory_model_and_axioms.md) §8–§10、附录 A 与 [`R07`](./reference/07_storage_classes.md) 存储类别卡片为内存模型权威法条，优先于各专卷；工程选型实践见 **[《对象内存域选型与最佳实践指南》](../memory/memory_domains_best_practices.md)**。

| 短代号 | 章名 | 覆盖范围 | 成熟度 |
| :---: | :--- | :--- | :---: |
| **`R06`** | [第 06 章：内存模型总纲、公理层与联合接口表](./reference/06_memory_model_and_axioms.md) | 九类存储全景、统一生命周期、特征与物理表示矩阵、跨域引用矩阵、同步 `Send`/`Sync` 与 `static`/`ThreadLocal` 分流、根公理 $\Omega_1$–$\Omega_4$、工作公理 `A1`–`A16`、规则归属与联合接口表 | 现行 |
| **`R07`** | [第 07 章：存储类别定义语义卡片与白盒写原语](./reference/07_storage_classes.md) | 九类存储与两类可变全局槽的 17 行定义卡片、`F-4` 白盒写原语封闭清单、消除规则与 `std` 白盒足迹登记 | 现行 |
| **`R08`** | [第 08 章：所有权、参数三态、σ 状态机与借用绑定演算](./reference/08_ownership_and_borrowing.md) | 特征四分法、参数三态与 `own` 易主、`*e` 显式解引用、方法接收者适配、σ 状态机、LIFO 析构、位置级规则 `E0214`、`drop x` 与借用绑定演算 | 现行 |
| **`R09`** | [第 09 章：视图、Origin 溯源演算与两层视图流摘要](./reference/09_views_and_origin.md) | `IsView` 谓词、`Origin(e)` 与独占视图双轨溯源、五条静态封锁公理、两层视图流摘要（`FlowImpl` / `FlowContract`）与能力补救阶梯 | 现行 |

### 第三篇：动态存储域与托管堆（`R10`～`R13`）

| 短代号 | 章名 | 覆盖范围 | 成熟度 |
| :---: | :--- | :--- | :---: |
| **`R10`** | [第 10 章：栈动态分配（`new stack`）](./reference/10_stack_dynamic_alloc.md) | `new stack [n]T { fill: v }` → `mut []T` 契约、帧级 `save`/`restore` 织入、循环迭代折叠与 `Origin = {LocalFrame}` 视图公理覆盖 | 现行 |
| **`R11`** | [第 11 章：Arena 批量分配域（`BumpArena` 与 `arena T`）](./reference/11_arena_domain.md) | 16B/24B 无品牌胖指针、延迟释放、全局分段 `ArenaTable`、双轨借用纪律与 `@safe` 直访、活跃读写侧表与 `KR`、Document 自引用、`ArenaStorable` 与 `arena str`/`arena []T` | 现行 |
| **`R12`** | [第 12 章：句柄域与运行期借用（`handle` / `borrow` / `rcheck`）](./reference/12_handle_and_runtime_borrow.md) | 主柄 `handle(own) T` 与弱柄 `handle T` 分离、C15 规范化、每域统一句柄表与 `Deferred` 延迟析构、主柄位置锁、`borrow` 守卫、`rcheck` 与 `TreeOnly` 禁令 | 现行 |
| **`R13`** | [第 13 章：托管堆与单线程 GC（`gc T` / `gc(weak) T` / `gc_policy`）](./reference/13_gc_and_managed_heap.md) | 8B 统一裸指针、`JnGcHeader` 与统一 `rc`、影子帧与五类复合根、立即析构与代际弱表、两遍清扫、`trace_fn` 合成、`E0215` 与 `KA`/`KB`、域结束 7 步序与 `gc_policy` 三档策略 | 现行（同步单线程主体；并发耦合随 `v0.4`） |

### 第四篇：机读真值源与注册表（`R14`～`R17`）

> **单一真值源铁律**：以下四章（及 `library/builtin/*.jni`）为编译器语法、诊断、属性与内建表的唯一真值来源，对应生成物一律由 `*-sync` 生成、由 `*-check` 校零漂移，严禁手改。

| 短代号 | 章名 | 机读内容 | 同步与校验命令（`cd compiler`） |
| :---: | :--- | :--- | :--- |
| **`R14`** | [第 14 章：语法参考与完整 ISO EBNF](./reference/14_grammar_reference.md) | 源文件双平面、49 保留关键字表、禁用语法清单、ASI 规则、14 级运算符优先级表与附录 A 完整 144 条 ISO EBNF | `node src/jenny.ts grammar-sync` / `grammar-check` |
| **`R15`** | [第 15 章：诊断码与运行期故障注册表](./reference/15_diagnostics_registry.md) | 全语言编译期诊断码（144 码）、变体名与退役名（28 项）、运行期故障名（27 项）与维护规则 | `node src/jenny.ts diag-sync` / `diag-check` |
| **`R16`** | [第 16 章：属性登记表](./reference/16_attributes_registry.md) | 全语言属性名、状态、声明/实现分类、附着位置与参数形态（11 属性） | `node src/jenny.ts attr-sync` / `attr-check` |
| **`R17`** | [第 17 章：内建类型与方法登记表](./reference/17_builtins_registry.md) | 内建类型、内建错误、标量关联常量与内建方法全量自动回填表（唯一手改真值源：`library/builtin/*.jni`） | `node src/jenny.ts builtin-sync` / `builtin-check` |
| **`R19`** | [第 19 章：编译期求值与 `@spin` 元编程](./reference/19_comptime_and_spin.md) | 静态/平台 `@spin if`（顶层与语句/表达式位）、`spin.*` 封闭目标与策略属性、短路部分求值、`.jni` 禁令及 `E0109` 门禁边界（`R18` 预留予 `C02` 升格） | 现行（第一类 `@spin if` 已落地；`T is` / `const fn` / `.spun` 门禁中） |

---

## 3. 远期候选扩展目录（`candidate/01`～`02`）

以下分卷面向未来版本，用于设计推演与前置评审，**不构成 `v0.2` 实现义务**；升格为正式章前须满足 [`vnext_domain_maturation_plan.md`](../../plan/archive/vnext_domain_maturation_plan.md) §2 的五条硬判据并清零未决项：

| 短代号 | 卷名 | 目标版本 | 覆盖范围 | 成熟度 |
| :---: | :--- | :---: | :--- | :---: |
| **`C01`** | [候选卷 01：并发、纤程、结构化并发与同步共享](./candidate/01_concurrency_and_fiber.md) | `v0.4` | `async fn` 与地址恒定状态机帧（含异步帧 GC 根枚举耦合）、`SyncContext` 四模式、`CompletionSender`/`CompletionFuture`、`fiber.scope`、`Send`/`Sync` 并发扩展行、`shared(mode) T`、`FiberLocal`/`@tls`、三层同步诊断、故障隔离与监督 | 候选 |
| **`C02`** | [候选卷 02：域际迁移通道与外来内存 `raw T`（C FFI 骨架）](./candidate/02_domain_boundary_and_ffi.md) | `v0.3` / `v0.4` | Part A 跨域迁移通道候选提案；Part B 外来内存 `raw T` 细则骨架、`mask [Unsafe]`、`Temp_ffi`、动态库边界与开放议题清单 | 草案 |

---

## 4. 运行期库、活跃提案与测试入口

| 入口 | 定位与说明 |
| :--- | :--- |
| **[运行期库总索引 `runtime/README.md`](./runtime/README.md)** | `libjenny_rt` 与 `jrt` 7 卷模块化设计（分配器/字符串、错误与拆栈、Arena/句柄、双模式 GC、纤程调度、同步原语、FFI 与 PAL） |
| **[活跃提案总索引 `proposal/README.md`](./proposal/README.md)** | 全部活跃语言特性与标准库演进提案的优先级、状态、依赖图与合入批次（单一索引，本文件不重复抄表） |
| **[回归验证清单 `tests/regression_catalog.md`](./tests/regression_catalog.md)** | 改动位置 → 必跑回归套件与公理语料映射表（`node compiler/tools/regress.ts --catalog` 校验对象） |
| **[K0 公理正反例语料 `tests/35_k0_axiom_examples.md`](./tests/35_k0_axiom_examples.md)** | `A1`–`A16` 与域结束拆除 `A13-R1`～`A13-R13` 机器可执行正反例集 |
| **[对象内存域选型与最佳实践指南](../memory/memory_domains_best_practices.md)** | 工程场景下的存储域选型决策树与惯用法（配合 [`docs/design/memory/README.md`](../memory/README.md)） |
