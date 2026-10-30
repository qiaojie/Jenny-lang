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

> **内存模型公理层**（2026-10-28 落地批次 B0–B7 完成：B1 写入 core/00、core/05，B2–B6 把规则落到 core/01–04 与 next/00–05，M-S06 暂缓）：基本概念与根公理、工作公理 `A1`–`A16`、规则归属、联合接口表见 [core/00](./core/00_memory_model.md) §10–§12 与附录 D，各类存储的定义语义（存储类别卡片）见 [core/05](./core/05_storage_classes.md)；公理层优先于专卷（core/00 §9.3）。其余拟议修改按[落地批次计划](../../plan/k5_landing_batches_plan.md) B2–B7 写入各卷，落地前现行规范卷仍是实现依据。论证记录见 [`docs/design/memory/`](../memory/README.md)。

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
| [next/01 Traits 与泛型](./next/01_traits_and_generics.md) | trait、关联类型、`dyn` 三态、三位一体泛型编译、谓词封闭表（擦除载体上的类型谓词，§4.3） | 候选 |
| [next/02 并发与纤程](./next/02_concurrency_and_fiber.md) | Fiber、`fiber.scope`、`SyncContext`、Send / Sync 封闭判定、`shared(mode) T` | 候选 |
| [next/03 GC 与托管堆](./next/03_gc_and_managed_heap.md) | 非移动 mark-sweep、影子帧根、对象头 `root_rc`、写屏障 | 候选（推演结论“不通过”，见台账） |
| [next/04 Arena](./next/04_arena.md) | `arena T` 运行期校验胖指针、arena 表、品牌参数、派生借用计数（隐式守卫 KR）、三步析构序 | 候选（2026-10-25 由草案升级） |
| [next/05 Handle 与运行期借用](./next/05_handle_and_runtime_borrow.md) | `handle T` 统一句柄表、`HandleError`、`borrow T`、`rcheck`、`TreeOnly` 非树宿主禁令 | 候选（2026-10-25 由草案升级） |
| [next/06 域际边界](./next/06_domain_boundary.md) | 跨域迁移通道、外来内存 `raw T` | 草案 |
| [next/07 栈动态分配](./next/07_stack_dynamic_alloc.md) | `new stack [n]T { fill: v }`、可扩容帧栈 | 候选（2026-10-25 由草案升级） |
| [next/08 诊断码注册表](./next/08_diagnostics_registry.md) | 全语言诊断码与 panic 名（`diag-sync` / `diag-check`） | **现行**（单一真值源） |
| [next/09 属性登记表](./next/09_attributes_registry.md) | 全语言属性名、附着位置、参数（`attr-sync` / `attr-check`） | **现行**（单一真值源） |

卷间依赖：next/00 是各卷的语法载体；next/01 是 next/02（`Send` / `SyncContext`）与 next/03（`GcTrace`）的概念上游；next/03 的推演是 next/02 帧根与取消语义的前置。

### proposal/ —— 候选特性设计提案（评审中）

经深入探讨与设计推演的语言特性及标准库演进提案，评审拍板后将逐步回填合入对应规范卷：

| 提案 | 核心方向 | 关联规范卷 | 状态 |
| :--- | :--- | :--- | :--- |
| [String 内部编码与 ASCII 快速路径提案](./proposal/string_encoding_ascii_tag_and_utf16_proposal.md) | `String` 存储布局（UTF-8 + `bit 63 = is_ascii` 标志位）、UTF-16 转换与 Windows `WCStr`/`WCString` | core/01, surface/03, next/06 | 待评审（v2） |
| [GC 纯引用计数编译选项（`rc_only`）提案](./proposal/gc_acyclic_compile_option_proposal.md) | `gc_policy = "rc_only"`：编译期静态检查报 `W0301` 警告、调试版运行期精确检测成环、发布版关闭成环检测与后备追踪 | next/03, surface/02, next/08 | 待评审（v3） |
| [Lock-Free 无锁算法与原子指针提案](./proposal/lock_free_atomic_pointers_proposal.md) | Part A `AtomicHeap<T>`（8B 独占槽）与 Part B `AtomicShared<T>`（16B Split-RC 差分计数无锁槽） | core/05, next/01, next/02 | 待评审（v2） |
| [结构化多核分相数据并行提案](./proposal/structured_data_parallelism_proposal.md) | `std.fiber.parallel`、`par.region`、`par.ping_pong`、带故障退出协议的相位 Barrier 与不相交分块 | core/01, core/02, next/02 | 待评审（v2） |
| [可移植 SIMD 向量化运算支持提案](./proposal/portable_simd_support_proposal.md) | 纯所有权路径 `restrict` 导出、`std.simd`（`Simd2<T>..Simd64<T>`）、确定性成对归约与防溢出 `uncheck` | core/01, core/04, surface/03 | 待评审（v2） |

## 3. MVP 范围索引

第一版编译器的实现义务（原 `docs/design/mvp/specs/` 目录拆除后，MVP 只在此处与各节标注中出现）：

| 范围 | 内容 |
| :--- | :--- |
| 全卷 | core/00–04、surface/01–03 中标【MVP】的节（core/00 的【vNext】节除外） |
| 文法 | next/00 附录 A 中 `tier: mvp` 的产生式；`vnext` 产生式由门禁报 `E0109` |
| 诊断 | next/08 中状态为“现行”的码 |
| 属性 | next/09 中状态为“现行”的属性（当前无；全部属性随 vNext） |
| 不在 MVP | next/01–07 全部特性（`gc` / `handle` / `borrow` / `arena` / `shared` / `new stack` / `raw`、并发、traits）；deferred 总清单见 [MVP 计划 §3.2](../../plan/mvp_minimal_verifiable_plan.md) |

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
