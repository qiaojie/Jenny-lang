# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-28
> **维护规则**：只记**当前有效**的结论、工作纪律与环境；完成的里程碑在 §6 压成一行（细节在 `docs/log/`）；被取代的裁定和过程记录移入 [`docs/memo/`](./docs/memo/)（2026-10-25 之前的完整原文见 [`docs/memo/memory_archive_2026-10-25.md`](./docs/memo/memory_archive_2026-10-25.md)）。语言规则以规范卷与提案“拍板结论”为准，本文件只做索引和提要，二者冲突时以规范为准并修正本文件。

---

## 1. 当前状态

- **路线**：v2.0 规范经六步推演确认 100 项缺陷（🔴24 / 🟠46 / 🟡30）后整体归档冻结（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），转向 MVP 重写：规范按 L0 安全公理 / L1 语义表面 / L2 性能主张三层冻结，“编译期尽力证明 + 运行期检测 + 诊断修正”两阶段迭代（[`docs/plan/mvp_minimal_verifiable_plan.md`](./docs/plan/mvp_minimal_verifiable_plan.md)）。
- **规范**：单一入口 [`docs/design/specs/README.md`](./docs/design/specs/README.md)（2026-10-25 目录重组 V2：拆除 `mvp/` 目录，MVP 只保留为总索引中的“MVP 范围索引”与节级【MVP】标注）；卷组 `core/`（L0）、`surface/`（L1）、`next/`（扩展卷组），卷号沿用；**目录不代表成熟度**，以卷首“成熟度”行为准（现行 = 实现依据；候选 / 草案 = 评审对象）；推演报告与缺陷台账在 `docs/design/specs/tests/`。
- **编译器**（[`docs/plan/compiler_rearchitecture_plan.md`](./docs/plan/compiler_rearchitecture_plan.md)）：C1 前端、C2 语义底座（M1）已准出，C2.5 评审修复完成；**C3–C5 未开工**（C3 = 视图与后端，挂账 M8/M9 配对键、泛型字段实参替换等）。
- **已完成：语言表面统一合并迁移**（[`docs/plan/archive/surface_unification_migration_plan.md`](./docs/plan/archive/surface_unification_migration_plan.md)）：S0–S4 已完成：S4（`d893bae`）把路径统一为 `.`、对象创建统一为 `new`、释放统一为 `drop x`、合并构造文法、`for` 标注，名字解析器先于 desugar，**现行规范与编译器已是新写法**。**S5 已完成**（`192258e`）：13 卷规范回填语义规则（组合矩阵、声明处类型可见、字面量定型、`new` / `drop` 规则、`fiber.scope`、池两个协议），注册表 18 码状态改为现行 / vnext 并注明“编译器待补”，规范示例补标注 46 处；编译器语义检查按用户裁定推迟到规范稳定后另立切片（判定口径留在 [`docs/plan/archive/surface_unification_s5_plan.md`](./docs/plan/archive/surface_unification_s5_plan.md) §4），seed_10 与编译器测试语料的补标注随之推迟。下一步：审计第 2 批其余项与第 3–5 批。
- **进行中：vNext 存储域成熟化**（[`docs/plan/vnext_domain_maturation_plan.md`](./docs/plan/vnext_domain_maturation_plan.md)，用户 2026-10-25 确认）：阶段 0 基本完成；阶段 1、2b、3 的裁定与文档主体已执行，但**独立验收未通过**；2a 的语义与首版路线已于 2026-10-26 裁定落地（见下条），实测与 D-b 原型待做。2026-10-25 [独立评审](./docs/tests/2026-10-25_vnext_maturation_stage_report.independent_review.md) 由[处置计划](./docs/plan/archive/stage_report_review_followup.md)承接（台账 §A.15–§A.16，日志 [`docs/log/2026-10-26_stage_review_followup.md`](./docs/log/2026-10-26_stage_review_followup.md)）：无需拍板项与 2026-10-26 拍板的裁定均已落地（`e8ce4da`，15 号推演 0 🔴）——`Fiber` 按闭包谓词两分（有借用实参不得进非结构化投递）、`async fn` 不得返回搬入帧形参的视图、句柄表销毁遇存活 guard 即 abort、arena 返回视图须映射到直接形参的域（`E0328`）、读者计数上限 abort、`type_id` 链接期唯一且阶段 4 前动态库不共享句柄表、sim 接纳点检查、ErrorTrace 按到达定义、`mut` 写回时序。**D-2（GC 终结期同轮白对象可见性）用户暂缓**，问题与候选 A / B 记在 next/03 附录 D；GC-R6 / IR-B2 待拍板。**下一步：next/02–05 全卷复审**；完成前 next/04、05、07 不升现行，不推进阶段 4/5。
- **故障分级**（2026-10-26 拍板落地，core/04 §7）：错误值之外的故障分致命 / 可恢复 / 轻微；开发配置（默认 `panic = abort`）可恢复即终止，生产配置（发布默认 `panic = contain`）拆除隔离单元（next/02 §11：有堆域的上下文或 WorkStealing 任务；展开 LIFO 析构，经 `fiber.scope` 先等子任务；`TaskError.Faulted`；写锁故障展开即中毒 `SyncError.Poisoned`；监督策略 `Restart` / `Escalate` 默认 / `Abort`，API 待提案 B-6），2026-10-26 落地；MVP 只有根域，可恢复也终止；轻微只记录诊断事件；每个故障名在 next/08 §4 登记级别。[abort 盘点](./docs/plan/archive/abort_inventory_and_alternatives.md) Q1–Q9 已落地（2026-10-26）：整数溢出 / 除零开发与发布构建一致为故障，另有 `wrapping_*` / `saturating_*` / `checked_*`；`.as<T>()` 截断 + 浮点饱和永不故障；RC 计数饱和（泄漏不回绕）；arena 域延迟释放；不带品牌的 `arena T` 可空，访问须 `get()` / `get_opt()` 或静态证明存活且非空（`E0329`），带品牌的 `arena('a) T` 非空、品牌作用域内直接访问（可空写 `arena('a)? T`）；品牌收窄显式 `narrow_to()`（`E0330`）；新增 8 个故障名、退役 3 个。
- **gc 路线已定**（2026-10-26，[批量裁定单](./docs/plan/archive/gc_batch_decisions.md)，日志 [`docs/log/2026-10-26_gc_batch_decisions.md`](./docs/log/2026-10-26_gc_batch_decisions.md)）：语义 D——无环对象最后一个强引用消失即析构，环在收集时析构，不承诺内存归还时机；首版实现 D-a（统一引用计数 + 整堆后备追踪，保留根枚举）；借用只在源为直接具名不变的 owning 局部时零计数；`release` 与收集期 `detach_edge` 分开；`DEAD / PENDING_FREE` 尸体状态；含 `gc` 的类型不得有用户钩子（`E0213` 重定）；域结束协议含封闭入口（`DOMAIN_SEALED_ACCESS`）；Immix 降为实现候选。D-b、分配器与归还策略待原型实测。
- **内存对象模型收口**（2026-10-26，[裁定单](./docs/plan/archive/memory_closure_decisions.md)）：泛型 `T` 定义处所有权操作按保守假设、类型良构谓词实例化后检查，内建标记约束 `TrivialCopy` / `SharedValue`；`dyn` 只有栈 / `heap` / `gc` 三种；struct 限单品牌字段（`E0332`）；`E0215` 不放宽。**全量纸面推演修复已全部落地（2026-10-26）**（[计划](./docs/plan/full_dry_run_plan.md)）：主线（20–28 号）与独立线（[`independent/`](./docs/design/specs/tests/independent/README.md)）合并为 [29 号](./docs/design/specs/tests/29_dry_run_consolidation.md)，共 57 条（14 🔴 / 31 🟠 / 12 🟡）；[修复方案](./docs/plan/dry_run_consolidated_fix_plan.md)经两次独立评审与复核（附录 A–C）后全部拍板，分 12 批落地，复推见 [30 号](./docs/design/specs/tests/30_fix_landing_redry.md)，台账 C-01–C-57 已修。要点：`gc` 域动态访问独占（next/03 §8.6，C12 按 `gc` 域语义解释）；完整性公理（覆写先写后析构、构造事务）；求值即进入（`mut` 预订）；core/03 §3.3a 写入 `mut` 位置的视图双侧规则；`ContainsGuard` 非树存储禁令（`E0335`，RISK-1 关闭）；arena 可写借用持读计数与返回预取移交；域结束协议重写；新码 E0333–E0335，注册表 97 码。**下一步：计划第 7 阶段全量复验**（两线 🔴 几乎不重叠，复验须全量），通过后再提候选卷升级。阶段 4 跨域迁移 / FFI 以边界假设出现。
- **进行中：复验后结构修复**（2026-10-27）：全量复验已完成（[31 号](./docs/design/specs/tests/31_reverify_consolidation.md)，门禁 6 不通过，G1 / G2 / G4 触发止损）；结构修复提案经 A / B 评审后拆为 K1–K8 逐题推进（[问题拆解](./docs/plan/reverify_problem_breakdown.md)；附录 A 为 K0 统一生命期安全模型；K1-d 白盒摘要 + 签名保守契约为论证中工作假设，`FlowImpl` 是编译产物、不回填 `.jni`，G2 再出 🔴 退 S1-b）。[存储域梳理](./docs/design/memory/draft/storage_domain_review.md)已裁定：存储类别与执行域分轴、九类存储（异步帧单列等）、死亡分逻辑死亡 / 回收、arena 派生视图不得跨函数返回或写入 `mut`（D6-a）；显式声明制改“存储类别即声明”随 K3 推演。[K1 论证稿](./docs/design/memory/draft/k1_view_flow_draft.md)第 2 版（两份评审后）：形参源拆 `In` / `Place` 双令牌、`mut` 去向只收 `In`、视图来源按访问路径的边种类（所有权 / 视图 / 共享）判定、D6-a′ 待确认；存储域梳理 §7 补存储 × 借用梳理（B1–B5 待裁定）。**K5 通过前不改规范与编译器**。[K0 第 2 版](./docs/design/memory/draft/k0_lifetime_model_draft.md)：分解定理 + 三张义务矩阵（存储类别 × 借用、边界 × 来源、见证 × 出口）+ 异步帧卡片初稿，待定格 P1–P10；推进顺序改为 K0² → K3/K4 → K2 → K5。2026-10-27 用户采纳 K0 §11 全部建议：边分类（B1）、双令牌（B2 / K1 Q5）、形参落点表（B4，含 N1、Q2）、D6-a′、路径规则（K1 Q7）、见证锚定根术语、义务矩阵为工作清单、冷帧丢弃归 K2、门禁第 6 条（均为论证方向，不落地）。仍待裁定：K1 Q3 / Q6 / §5.4 / 评审线，存储域 B3 / B5。[K3 论证稿](./docs/design/memory/draft/k3_runtime_witness_draft.md)（隐式守卫三能力 KA/KB/KR 分别获取与消除、O = 最后一个 `gc` 对象、K3-T1、D5 改写草案）与 [K4 论证稿](./docs/design/memory/draft/k4_opaque_carrier_draft.md)（六种封闭策略与封闭表、冷 `Fiber` 以 `TreeOnly` 禁入非树存储、`DomainBound` 无定义）已起草，待裁定。全部拟议规范修改登记于[修改清单](./docs/plan/reverify_fix_change_ledger.md)（30 项，代价 / 收益 / 影响面 / 止损条件；2026-10-27 用户采纳：清单为拟议修改单一出处，先登记后引用；退路 G2→S1-b、G4→S3-a、G1→G1-F；全局触发 T1–T6，T4 阈值为规范示例失效 5% 或 seed_10 任一任务失效；单题评审与 K5 前更新汇总）。2026-10-27 用户采纳 K3 §11、K4 §8 全部建议。[K2 论证稿](./docs/design/memory/draft/k2_async_boundary_draft.md)已起草：`FrameBorrows` 按形参落点定义、K2-T1（视图流来源 ⊆ FrameBorrows）、冷帧丢弃出口序列、异步帧卡片定稿；新发现 N2（async `mut` 实参在 Fiber 存活期间仅冻结、可读到已释放母串）与 N3（`LocalChannel<str>` 无视图禁令），均待纸面推演。2026-10-27 用户采纳 K2 §13 全部建议（`¬IsView` 取方案 B：只禁 `LocalChannel`）。**方法论（2026-10-27 用户确认）**：公理优先——先把 [K0 第 3 版公理体系](./docs/design/memory/draft/k0_axiom_system_draft.md)迭代至完备（C1 规则可推、C2 义务有主、C3 反例被挡、C4 一致、C5 落地映射；纸面完备不算完备），再据此重定存储类别、借用规则与 K1–K5 终稿；第 0 轮骨架已起草（14 条公理分核心 / 扩展 / 边界三层，未决 11 项）。编译器如有必要可先改（用户 2026-10-27；单独提交，待落地规则用实验开关），规范仍在 K5 通过前不改。第 1 轮按[三线推演计划](./docs/plan/axiom_round1_dry_run_plan.md)执行（M / A / B，用户不参加；X1–X7，R1 按公理推演、R2 回放 29 / 31 号反例，汇总为 32 号；本轮不改编译器，待验证事项汇总后统一验证）。三线已交付，[32 号汇总](./docs/design/specs/tests/32_axiom_round1_consolidation.md)：第 1 轮判据满足（附条件），结构未决 11→7，未触发止损；N2、N3 可构造 🔴（三线一致）；计数环无独立 UAF 但后果不止泄漏，建议 M-K4-05 改取 (a)；合并发现 G 11（🔴6：`E0712` 漏检、普通强 `gc` 引用无公理主人、`gc` 路径窄化、arena 视图字段、冷帧向已析构源写回、`rcheck` guard 逃逸）、K 4（🔴2：故障拆除不写回致二次释放、视图类型 `drop` 钩子）；K0 第 3 版已做第 1 轮修订（新增 A15 判定分层、A16 强共享边守恒；改写 A3、A6、A7、A9、A10、A11、A12、A13；基本概念补路径分类、目标存储、根的四种、挂起点、类别卡片），修改清单新增 §2.7 共 17 项，合计 56 项；**2026-10-27 用户完成 K0 §9 全部 7 项裁定**（M-K4-05 取 a：`LocalChannel` / `CompletionFuture` / `CompletionSender` 禁 `TreeOnly` 载荷；M-K3-08 取 A：`rcheck` guard 不得逃逸出围栏块；M-K1-11 取 a：`IsView` 类型禁定义用户 `drop` 钩子；M-K2-09 取 a：`FiberScope.spawn_local` / `spawn_parallel` 子任务闭包体属异步上下文；M-K4-07 取 a：`TreeOnly` 类型同样禁定义用户 `drop` 钩子；采纳 B3 借用区间表、K1 Q3 `E0328` 改义与 §5.4 选用表；T1 不适用于本轮、记为预警），**结构未决问题从 11 → 7 → 3 项**（仅剩 U6 K6、U7 K7、U13 `FiberLocal` API）。随后起草 [K6](./docs/design/memory/draft/k6_place_and_evaluation_draft.md)、[K7](./docs/design/memory/draft/k7_teardown_continuation_draft.md)、[`FiberLocal` 访问 API](./docs/design/memory/draft/fiberlocal_access_api_draft.md) 三份候选草案，并做修订评审；**K0 评审后修订**（2026-10-27）：RV-1 🔴 A13 “已启动”改按执行经历 `Cold` / `Started` 判定（首次步进到首个挂起点前 `__state` 仍为 0），RV-2 A16 补“产生”计数事件，RV-3 A11 / A15 检出先于对失效目标存储的访问；三份草案接入公理（候选），待裁定项汇总于 K0 §10（三组 13 项 + 捕获规则 1 项待补）；结构未决仍为 3 项，T1 / T2 未触发；K2、K3 卷首加勘误。用户补充评估六项摩擦点（K0 §11）：F-2 分配改走只读借用 `new arena(a)` 方向成立（M-F2-01 候选，须 Arena 卡片追加型封闭例外 + `!Sync` 前提，推翻 `new` 提案 §3.3），品牌形参 `mut` 传参非 kill 点隐患独立修复（M-F2-02）；F-1 降为措辞缺口（并入 M-K2-03）。[存储类别卡片草案](./docs/design/memory/storage_class_cards.md)（M-AX-08）已起草模板 + Arena + `FiberLocal` 槽两张；新发现 CARD-1 🔴（`FiberLocal` 槽绕过 `WorkStealing` worker 表不跨挂起点，M-CD-01，待推演确认）。卡片第二批：托管堆卡片 + F-4（不按 API 名字列清单，改为写检查点封闭集 + 白盒足迹登记，消除规则 E-1 写检查永不消除 / E-2 / E-3，并入 M-K3-07）。[33 号推演](./docs/design/specs/tests/33_card1_fiberlocal_workstealing_dry_run.md)确认 CARD-1 🔴（`arena T` 经 `FiberLocal` 槽跨 worker 读已释放块，修复：访问域绑定槽产生 `AccessDomainLocal`）；F-5 建议混合取向（可判即拒、判不了由槽状态运行期检出，与 F-4 同构，访问 API 草案 §9）。**2026-10-27 用户采纳 K0 §10 全部建议**（含 M-F2-01 分配走只读借用、M-F2-02、F-5 混合取向、CARD-1 修复、T3 解读），U6 / U7 / U13 关闭；异步帧卡片起草中确认 CARD-6 🔴（`Started` 期间调用方根扫描陈旧位模式，G4，T1 是否适用待裁定）与 CARD-7（写回目标定位未定义），新增结构未决 U14（结构未决 3 → 1）。[根公理稿](./docs/design/memory/draft/k0_root_axioms_and_orthogonality_draft.md)方向已裁定（M-AX-10、M-AX-11）：$\Omega_1$–$\Omega_4$ 为安全规格，`A1`–`A16` 为各象限充分条件，$\Omega_2$ 限定范围（`arena(mut)` 交错写、`gen` 回绕属逻辑一致性策略），卡片第 17 行逐卡证明充分性与覆盖性；正文去特例化待其余五张卡片补齐后统一修订。U14 采纳、CARD-6 不计入 T1，**K0 结构未决清零**；卡片草案九类存储与 `FiberLocal` 槽全部起草（各含第 17 行），新登记 CARD-8–10（M-CD-04–06，已采纳）。[H1 专项提案](./docs/design/memory/draft/h1_async_mut_inplace_proposal.md)（M-H1-01，**2026-10-27 方向已裁定**，推演 15 场景通过）：`async mut` 改原地借用 + 目标所在 `async` 帧在 A3 区间内固定，取消复制入帧与写回，混血点 H1 消除；M-K2-03/08、M-K7-01、M-CD-02/03 被取代，N2 保留；执行经历 `Cold` / `Started` 从公理层删去；K7 明写子先于父的终止次序。**[K0 第 4 版](./docs/design/memory/k0_memory_axioms.md)为公理唯一出处**（2026-10-27 誊写：根公理层 + 去特例化的 A1–A16，附录 A 逐条对照并标 3 处待核）；K0 第 3 版与根公理论证稿冻结为论证记录，现行规则一律引用第 4 版。[V-9 扫描](./docs/tests/2026-10-27_v9_corpus_scan.md)（2026-10-27）：语义失效 0，M-F2-01 机械迁移 7/63 块（用户确认机械迁移不计入 T4）；语料检出力低，F-3/F-5/M-H1-01 代价须另建 vNext 探针语料。第 2 轮 A/B 独立评审 🔴 0；K0 第 4 版第 1 次修订（附录 C）：引用计数溢出改可恢复故障（M-V4-01）、三处代际号饱和即退役永不回绕（M-V4-02）、Ω1 补类型完整（M-V4-03）、地址引用纳入 Ω3（M-V4-04）、树形宿主按所有权与终止语义定义（M-V4-05），RV2-B1 定 🟠 不触发 T1；主线定向复验 [34 号](./docs/design/specs/tests/34_k0v4_rev1_directed_reverify.md) 完成（RV3-1 现行 `E0712` 不覆盖借用绑定已由 A7 地址引用覆盖、RV3-2 树形宿主补条件等均已修订）；A 线复验 0 🔴，剩余 R4A-03 / R4A-09 已修订（34 号 §5 宿主矩阵）；B 线复验暂不做；**公理层文档位于 [`docs/design/memory/`](./docs/design/memory/README.md)**（K0 第 4 版与存储类别卡片为唯一出处；推演与论证稿在 `draft/`，README 列出仍为现行细则的小节）。**2026-10-27 公理层冻结**（K0 第 4 版 §2/§3/§5 + 卡片草案，C1–C4 通过，修改须走提案流程）；**C5 映射完成**（2026-10-28 用户判定，[C5 落地计划](./docs/plan/k0_c5_landing_plan.md) §12；承担组件 K-1–K-7 在[编译器重构计划](./docs/plan/compiler_rearchitecture_plan.md) §8，归 M2 / M5 / M6；[35 号语料](./docs/design/specs/tests/35_k0_axiom_examples.md) 65 条 + 运行时用例 A13-R1–R13，§5.1 为语料归属里程碑的唯一出处，`compiler/tools/k0_axiom_examples.ts` 实跑；诊断 D-1–D-10 K5 后在 next/08 同批登记；F-3 `FiberLocal` 门禁暂不补）。**进行中：K5 联合核对**（[K5 计划](./docs/plan/k5_joint_verification_plan.md)；[K5 论证稿](./docs/design/memory/draft/k5_joint_verification_draft.md)，§1 列 K1–K7 定稿条款为输入；[联合接口表](./docs/design/memory/k5_interface_table.md) 31 概念已核对，K5 通过后原地冻结）。2026-10-28 主线核对结论**不通过（有条件）**：🔴 F05 经 `gc` 路径的借用实参在 `FrameBorrows` 中无来源令牌，`Fiber` 可带借用逃出持有守卫的函数（G2）；🔴 F06 投递入口依赖的域局部推导事实经 `heap fn` / `heap dyn` 间接调用丢失，CARD-1 可重构（G4）；🟠 F03 K4 §4.2 非树宿主检查点漏 `LocalChannel` 等三种；🟡 F01 / F02 / F04 文书。各为该组 K5 首次 🔴，T1–T3 未触发；登记 M-K5-01–06。历史反例全量回放完成（第 1 轮 10 项依赖未决项全部闭合，8 行变化机制重推仍被挡），K0 C3 遗留项关闭；未决 7 条建议：M-K1-05/06/07/08、M-S03、M-K2-10 采纳，M-AX-01 并入落地第 1 批。用户评审（K5 计划 §10）认可结论；评审后处置（§11）：M-K5-01–04 勘误已写入各稿卷首，七条未决已裁定；[K5 修正提案](./docs/plan/k5_fix_proposals.md)——M-K5-05 `gc` 路径借用实参取调用方见证锚定根作局部令牌、作用域为最小词法块，M-K5-06 擦除点推导事实并入 + `Send` 构造点证明加查（双向合龙），增量复验 J1/J4/J5/J8/J9 与三条联合不变式闭合，35 号增至 70 条；修正提案已裁定（2026-10-28）并写入 K1、K2、K4 卷首，接口表 31 行全 ✅，**2026-10-28 用户签署终审，K5 通过**；接口表冻结；[回测清单](./docs/design/specs/tests/regression_catalog.md)已建（305 个用例 ID，15 项可执行基线全过）；[落地批次计划](./docs/plan/k5_landing_batches_plan.md) B0–B7 已立项（74 项条目 + D-1–D-10；B4 文法批唯一改编译器），§6 已裁定（卡片与接口表作 core/00 附录；新码 E0226 / E0714 / W0201 / W0202；E0712 改名 ADDRESS_REF_ACROSS_SUSPEND）；**B0 完成**（next/08 登记，改名的三码暂为待重定、随定义卷批次切换）。
- **RISK-1 已关闭**（2026-10-26，方案 A：next/05 §5.3 `ContainsGuard`，guard 不得进入句柄 / `gc` / `shared` 载荷与 `@tls`，擦除点拒绝）。
- **其他未决**：规范一致性审计第 2 批其余项与第 3–5 批（第 5 批 🟠-1 已随 S2 完成，[`docs/tests/2026-10-24_spec_consistency_audit.md`](./docs/tests/2026-10-24_spec_consistency_audit.md) §4.1）；next/04 🔬 17 条、next/05 附录 A、next/06 / next/07 待评审推演；GC vNext 三阶段验证未排期（[`docs/plan/backlog/gc_redesign_validation_plan.md`](./docs/plan/backlog/gc_redesign_validation_plan.md)）。
- **暂缓（用户裁定）**：`library/std/`（v0.2 原型语料）、`README.md`、`ROADMAP.md` 不迁移不修订，待规范大致稳定、纸面推演通过后再构建与同步，期间不要当作遗漏处理（AGENTS.md §5 第 2 条 Checklist 纪律暂不触发）；命名统一 N3 指标实测（TCR 等）暂缓；`public/` 不同步。

## 2. 总体取舍与规范体系

- **A/B/C 三角**：保 A（编码心智负担低）与分层的 B（L0 静态硬保证），C（全路径零成本）降为实现期优化目标；新提案必须写明取舍（AGENTS.md §4 第 1 条）。
- **soundness 入 L0、completeness 入 L2**：危险代码 100% 拒绝；误拒率实测回填，编译器放宽须走规范追认。
- **L2 纪律**：无实测的数字一律“目标值（待实测）”。
- **单一真值源**：关键字 / 优先级 / EBNF 只在 next/00（`grammar-sync` / `grammar-check`）；诊断码只在 next/08（`diag-sync` / `diag-check`）。新诊断先在注册表登记（状态 `已分配`）再使用，码号取码族下一空号，退役号不复用。
- **冲突仲裁**：专卷 > 总纲卷；MVP 生效卷 > vNext 候选卷；规范之间矛盾登记后请用户裁定。

## 3. 现行语言裁定提要（按主题）

### 3.1 所有权、借用与视图（MVP core/02、core/03）

- 参数三态：默认只读借用 / `mut` / `own`；调用点 `own` 显式。调用点不另加标注（回撤条件：E0201 Heal@k 中位数 > 2）。
- σ 五态（Alive / Borrowed / MutBorrowed / FrozenByView / Moved）、φ-Join、覆写三步、LIFO 两阶段析构；E0214 位置级规则（结构性活位置禁单独 `own`，钩子内豁免）。
- 借用绑定演算（core/02 §4）：`match` / `if is` / `for` 产生借用绑定，`for` 期间容器结构冻结；`own` 标记的消费型模式绑定。
- 接收者只标意图不标存储，`own self` 作用于 `heap T` = 消费式解壳；E0216 唯一例外为接收者自动脱壳。
- 视图五条封锁公理与返回视图分层溯源（core/03）；闭包零隐式捕获（E0212）、栈闭包禁逃逸（E0205）、`fn` 形参只覆盖本次调用。
- F1–F9 修复与错误 parent 链已落地（[`docs/plan/archive/mvp_spec_remediation_plan.md`](./docs/plan/archive/mvp_spec_remediation_plan.md)）。

### 3.2 错误与 Effect（MVP core/04）

- 三层错误截断 `T ! E` / `T ! (E | AnyError)` / `T!`，16B 同构 ABI，MVP 仅 Tier-1（≤8B）。
- **错误载荷限定平凡值**（[提案](./docs/plan/archive/error_payload_plain_value_proposal.md)，用户 2026-10-25）：载荷须 `TrivialCopy ∧ Send`（`E0217_PAYLOAD_NOT_PLAIN`），`parent` 链是唯一例外；`heap T` 载荷、F4 清零、错误 `GcTrace` 均删除；`AnyError` 恒可发送。**错误类型补充**（[提案](./docs/plan/archive/error_type_refinements_proposal.md)，2026-10-25）：`String` / `literal` 字段进 `parent` 同款节点；变体文案 `Variant … = "…"`；合成 `message()`（本层，`impl` 覆写优先，`declared_message()` 沿用文案，兜底为类型限定变体名）与不可覆写的 `format()`（逐层 `message()` 以 `": "` 连接）；surface/03 补标量 `to_string()`。`ErrorTrace` 是内建、对用户不透明的运行期元数据，不进错误值，设计待定（台账 ET-1，阶段 3）。
- Effect **推导 + 模块边界授予**：签名无 `effects` 子句，越界报 E0204；标签 6 个（`Net` / `FileSystem` / `Env` / `Process` / `IO` + 可消解 `Unsafe`；`Sync` 随并发回归）；`AllocNative` / `AllocGC` 为推导诊断事实；跨模块载体 = 编译产物元数据，`.jni` 不回写。
- `uncheck(seq…) { }` 免检围栏，证明失败报 E0711 且不回退运行期检查；`i128` / `u128` / `f16` 不在 MVP。

### 3.3 内存模型（core/00 总纲 + next/03–07）

- 五存储域 + 外来内存域；“能不能这么写”全静态，“对象还在不在”按需运行期（core/00 §2.3）。
- **多域是有意设计（用户 2026-10-25）**：语言覆盖从性能敏感到需求频繁变更的各类场景，丰富的域类型一为减少重复造轮子，二为让语言机制承载信息、做编译期类型检查而非把代价延迟到运行期；不以“机制重叠”为由砍域。gc 不是默认推荐：性能敏感项目可在项目规范里禁用 gc，需求多变的场景用 gc 换灵活、逻辑清晰后再迭代为最匹配的域。选域难题靠最佳实践指南解决；局部标注负担留待后续观察。**结构体存切片（含 `E0215` 重审）列入长期规划**：等现行规范设计稳定、next 里的各域都做到成熟后再开始（用户 2026-10-25）。
- 借用三轨：静态视图（零成本）/ `handle T`（细粒度个体失效，对象即时回收）/ `arena T`（粗粒度批量失效，只读为原则）；handle 通道失败返回 `HandleError`，普通对象通道（`rcheck`）的隐式冲突为 abort 级确定性 panic。
- **Arena（next/04，十轮已拍板，候选卷；第七–十轮 2026-10-25 [裁定单](./docs/plan/archive/arena_stack_batch_decisions.md)）**：`arena T` = 16B `{idx, gen, obj}` 运行期校验胖指针；**无单独控制块**——元数据在首块头部，域销毁后只留每执行载体 arena 表的 8B 表项 `{gen, 读者数}`，gen 饱和即退役；**对象不需要析构**（第九轮）：类型须 `ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace`（平凡值、源比域长寿的视图字段、元素满足约束的冻结 `Vec`；禁 `String` / `heap` / `borrow` / `shared` / 自定义 `drop` / `gc`，`E0327`），域销毁只“查读者计数 → `gen++` → 释放块”，不运行用户代码，arena 与 gc 完全解耦（不再是复合根宿主）；**文本用 `arena str`**（第十轮：24B `{idx, gen, ptr, len}`，创建时复制一次，`s[i..j]` 同域零拷贝子串，读取得 `str` 视图持读者计数；`String` `0b11` 不用于 arena）；**只读为原则**：非平凡对象（含品牌）创建后只读，“修改”= 新申请 + 改写 arena 外引用；**平凡对象**（`TrivialCopy ∧ ¬IsView`）经 `arena(mut) T` / `arena(mut, 'a) T` 可写、不可取视图（只读使用按值复制）、写入不查计数（`E0323`–`E0325`）；容器进入 arena 即冻结（元素搬进 arena 缓冲区），无扩容 / Spill；从非平凡对象派生的借用按**普通对象运行期借用特例（根对象 = 域）**持读者计数，销毁前检查（参数直通返回时被调方局部析构后释放、调用方对实参域接手）；**不带品牌的 `arena T` 逃逸须 `@safe`**，所有者必然先死报 `E0322`；失效与销毁冲突 abort（`ARENA_STALE_ACCESS` / `ARENA_BORROW_VIOLATION`）；`reset()` 移除；非空拥有字段同寿；品牌 = token 式类型染色 `BumpArena<'a>`（每求值新鲜铸造、写一次、参数品牌声明、kill 点溯源、禁部分解构），虚假品牌 `E0321`；品牌字段 8B 瘦存储。
- **`new stack`（next/07，候选卷）**：结果 `[]T` 定长不可扩容；帧栈 `local_arena` 可扩容（64 位大段虚拟保留按需提交，32 位按页追加）；内存耗尽或超单次上限 abort（`STACK_ALLOC_FAILED`）；视图不得跨 `.await`，`async fn` 在挂起点前回拨标记。
- **Handle（next/05，2026-10-25 批量裁定，[裁定单](./docs/plan/archive/handle_batch_decisions.md)）**：8B `{idx: u32, gen: u32}`、`TrivialCopy`、`!Send`、内建 null（`idx = u32::MAX`，C15）；**每域一张统一句柄表**，表项 `{ptr, gen, type_id, borrow}`，对象单独分配、`invalidate` 即时回收、表项跨类型复用；`get` / `get_mut` / `invalidate` 先校验后改状态，失败返回 `HandleError`（`Invalid` / `Borrowed`）；`WorkStealing` 经 `AllocHandle` 拦截；`rcheck(x, ...) {}` 上下文关键字（只产生读借用，2026-10-25），guard 可经 return / 容器 / 闭包 / `.await` 逃逸（须 `@safe`），逃逸后根对象的析构 / 移交 / `mut` 改写运行期检查（`RUNTIME_BORROW_VIOLATION`）；堆对象侧载体 (a) 侧表 / (b) 头部计数字并列，不要求类型标记；guard 写权限候选 A。
- **GC（next/03）**：非移动 mark-sweep + 8B 裸指针 + 影子帧 / 复合根精确根枚举。**根枚举已补齐**（2026-10-25，06 号推演 R1–R7：安全点活跃集公理、六类复合根宿主、闭包环境与擦除类型追踪、逐变量先析构再摘根、两遍清扫、冷纤程创建即登记；`ThreadLocal` 禁含托管引用 `E0713`）。**回收策略未定**：§2.2 / §4 为路线 A 现行文本，候选 A 修补 / B 逃逸位 / C 纯追踪 / D 统一 RC（与 String 同机制）/ E 延迟 RC 并列于附录 C，待阶段 2 C99 原型多路线对照实测后裁定（用户 2026-10-25）。

### 3.4 类型记号（命名统一 v2.1，已落地现行规范）

- 存储 / 引用构造器为**类型上下文关键字**：`heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared`（类型命名空间保留，值命名空间不保留）；`gc(weak) T`、`shared(mode[, weak]) T`、写 guard `borrow(mut) T`；`heap? T` = 可空指针，`heap T?` = 堆上装 Option（W0301）。
- 弱引用只经 `.weak()` 降级；`c` / `weak`、`some` / `ok` / `err`（2026-10-25）为上下文关键字（`rcheck` 2026-10-25 加入），保留字 49 个。
- 组合原则：文法允许递归组合，语义层阻止病态组合（具体矩阵见 3.6 new 提案 §5）。

### 3.5 并发（next/02）

- **并发（next/02，3B 2026-10-25，[裁定单](./docs/plan/archive/concurrency_batch_decisions.md)）**：effect 标签 `Sync` 更名 **`Lock`**（特征 `Sync` 不变），残留 `Lock` 为推导诊断事实；`AsyncMutex` 进生产等待图（节点：OS 线程 / 纤程，链形“纤程* 线程*”），经非锁等待的环归仿真层“全体阻塞即死锁”判据；`E0712` 按帧内 `String` / 定长数组 / 大值局部静态判定；`async fn` 的 `mut` 形参全出口（含取消、错误）写回；`Channel<T: Send>` 与域绑定的 `LocalChannel<T>`；`FiberScope.spawn_parallel` 收闭包字面量，`own` 捕获须 `Send`、只读借用须 `Sync`，禁 `mut` 捕获；`WorkStealing` 拦截 `AllocGC` / `AllocHandle` / `AccessDomainLocal`；取消检查为 `fiber.check_alive(...)`；**投递入口按类型分流**（3C）：`fiber.spawn_local`（当前上下文，无 `Send` 检查）、`SyncContext.spawn`（有堆域，帧须 `Send`）、`WorkPool.spawn_parallel`（帧 `Send` + 推导集限制）；结构化取消沿任务树隐式传播（不传令牌），非结构化任务用 `CompletionFuture.cancel()`。**子任务错误（3D）**：`fiber.scope` 的作用域体与子任务闭包为 `-> void ! AnyError`，首个错误胜出（取消其余、返回原错误），次生错误记诊断事件；`SyncContext.spawn_*` 返回 `CompletionFuture`，丢弃即分离，未观察错误默认写诊断事件并继续。**`ErrorTrace`**（core/04 §2.5）：执行上下文 K 层 × N 帧定长存储、不分配、不进错误值；`raise` 开始、`?` / `.await?` / 再抛 / 包装追加、`catch` 正常结束清空；嵌套 `catch` 分层；存储后再抛开始新轨迹；`format_with_trace` 只在 `catch` 块内有效。
- **`Send` / `Sync` 封闭判定**（next/02 §5.1，[提案](./docs/plan/archive/send_sync_completion_proposal.md)，2026-10-25）：每类类型构造点名规则；视图 / 域绑定（`gc` 族、`handle`、`borrow`、`arena`、`BumpArena`）/ `raw` 三个否定来源优先；`Sync` = 多线程同时只读；**`Send` 是许可，交出方式由 `own` 决定**（`UniqueMove` 移交、`TrivialCopy` 复制、`SharedValue` 零计数移动，无隐式深拷贝）；`ContainsManaged` 退役；视图与四特征正交（`[copy v]` 报 `E0225`）。
- `Send` / `Sync` 跨线程拦截保持 L0；`Sync` 三层诊断（编译期持锁分析 → `DeterministicSim` → 运行期等待图）；删 `Async` 标签，由函数种类承载。

### 3.6 语言表面统一四提案（v3.1；语法 S4、语义规则 S5 均已写入规范，编译器语义检查待补）

各提案 §“拍板结论”与修订记录为准：[路径](./docs/plan/archive/dot_path_unification_proposal.md)、[new](./docs/plan/archive/new_expression_proposal.md)、[声明类型可见](./docs/plan/archive/declared_type_visibility_proposal.md)、[drop](./docs/plan/archive/drop_statement_proposal.md)；处置过程见 [`docs/plan/archive/surface_proposals_revision_plan.md`](./docs/plan/archive/surface_proposals_revision_plan.md)。

- **路径**（S4 已落地，规则见 surface/02 §7）：`.` 是唯一分隔符，`::` 删除（门禁 E0110）；名字四类（值绑定 / 值声明 / 类型 / 模块），跨层唯一性（E0316 / E0317），resolver 先于 desugar；`TypePath` 每段可带泛型、首段可为 `Self`（E0318）；错误码哈希串改 `"pkg.mod.E"`；`lock_pair` / `lock_all` 迁 `std.sync`。
- **new**：`new [(选项)] <类型头> <值>`，类型头与类型标注同形，`level` 放选项括号；消费式解壳（`new shared own raw`）；`new` 接管操作数、不隐式 retain；arena 结果类型由 `a` 的类型决定，品牌化结果须标注；`new stack [n]T { fill: v }` 只做运行期长度栈数组；**引用构造器不得直接嵌套**（E0304），**泛型实例化后再检查**（E0305，报在实例化点），派生约束进蓝图摘要与 `--ai-json`。
- **声明处类型可见**：结果类型须在声明行可见（标注或名义构造，泛型须写全实参）；字面量按上下文约束定型，**不设默认类型**；`ConstructExpr` 合并构造文法，删 `[v; N]`。
- **drop**：`drop x` = 提前执行作用域出口动作；钩子不可直接调用；钩子体不得整体消费 / 覆写 `self`，移出字段后不得整体使用 `self`；对无可释放内容的值报错；`h.release()` → `h.invalidate()`；池 `invalidate` 与 `Destroying` 协议（恰好析构一次或确定性报告泄漏）。
- **同步析构公理**：语言中不存在异步析构；`FiberScope` 改为作用域函数 `fiber.scope(fn(mut s) {…}).await?`；`spawn_local` 受控例外（实参限闭包字面量、环境移入子任务帧、捕获 Origin 须在作用域外）；**持有活跃 `fiber.scope` 调用的帧在调用期间不被运行时搬移**；取消时等被 `.await` 的子帧终止后才析构局部。

### 3.7 编译器架构与文法裁定

- 真值源反转：next/00 附录 A EBNF → `ebnf_sync.ts` 生成语法表 / 清单 / 注册表；产生式级 `tier: mvp | vnext`，vnext 构造报 E0109；`syntax/` 可插拔特性模块，特性间禁止互相 import。
- 优先级 14 级（`&&` > `||` > `??` > `|>`）；`match` 臂分隔符 `->`；`W` 码不计退出码。
- **1C 文法（2026-10-25）**：`async` / `static` 为上下文关键字；函数接口类型参数写模式不写名字 `fn(mut T)`；类型实参可写 `T ! E`，类型形参写 `<T, E: Error>`；**表达式位置不写类型实参**（`val v: Vec<i64> = Vec.new()`）；闭包参数仅在直接作实参且形参为已知函数类型时可省类型；不提供后缀 `!`；成员逗号或换行分隔、允许尾逗号；属性名单以 next/09 为单一真值源（`attr-sync` / `attr-check`，未登记 `E0112`）；规范代码块用 ```` ```jenny fragment ```` 标记不可独立解析的片段（审计 D3f 单列）。

## 4. 工作纪律与经验（项目特有，补充 AGENTS.md）

- **编译器的定位（用户 2026-10-25）**：规范稳定前，编译器主要用来检验规范是否存在缺口；新语义规则的编译器检查推迟到规范稳定后另立切片补（表面统一 S5 起执行）。语法切换类改动仍需编译器同步，否则规范示例无法解析。
- **改语言**：提案 → 用户拍板 → 同批落地；拍板前不改现行规范，评审意见按“直接修订 / 待裁定”分开呈报。
- **大迁移**：先建拼写无关基线（`type_terms` / `surface_terms` 导出 + tag；规范正文行内代码不进结构差分，另做围栏外计数盘点对账），旧解析器定位一次性改写，切换后结构差分；`accepted_diffs.json` 条目顺序须与实际差分输出一致，逐条写理由；迁移提交不增删代码块。
- **推演**：L0 改动必须纸面推演；发现缺陷修订后只复推受影响项；结论分“成立 / 需补规则 / 不成立”，不成立即停。
- **总纲与汇总类文字**：每条断言可溯源，“已落锤 / 建议 / 待拍板”口吻须与来源一致。
- **检查器首跑全绿**：先用反例确认它确实在检查，再信任正例结果。
- **类型检查**：仓库无 tsc；可用 VS Code Server 自带 TypeScript（`~/.vscode-server/**/node_modules/typescript/lib/typescript.js`）的编译 API 加 Node 模块桩声明做类型检查，以“改动前基线 + 差集”方式驱动大范围 AST 改动。
- **删除或替换机制前先清点它承担的全部职责**（2026-10-25 gc 根枚举推演教训）：v2.0 “零裸指针驻留铁律”同时承担防搬迁与保可达，重写时只按“地址恒定”论证可删，保可达职责随之丢失（GC-R1 🔴）。每项职责都要在新设计中找到承接，或明确放弃。
- **反向确认时不要用 `git checkout <文件>` 还原临时篡改**：会把未提交的新改动一起冲掉；先备份再改、用备份恢复。
- **新关键字**优先做成上下文关键字，避免误伤值命名空间。
- **工具细节**：Write / Edit 前必须先用 Read 读过该文件（Bash `cat` 不算）；仓库内 Markdown 一律相对链接。
- **提交**：按 [`docs/plan/git_commit_convention.md`](./docs/plan/git_commit_convention.md)；feat 之后单独 `docs:` 落地日志；`docs(compiler)` / `docs(agents)` 单独提交。

## 5. 环境与常用命令

- **语言与工具链命名**：Spinning Jenny / Jenny；`.jni` 文学化蓝图（Markdown + `jenny_decl` / `jenny_test` 围栏），`.jn` 实现；包管理 `spindle`（`Tapestry.toml` / `Tapestry.lock`）；编译期元编程 `@spin`；协程 `Fiber`。
- **主机**：Windows，仓库 `f:\projects\jenny`（分支 `develop`），i7-13700H / 32GB / RTX 3050 4GB；工具 `C:\Tools\LLVM\bin\clang.exe`、MSYS2 gcc、Python 3.11 + uv、Ollama（`qwen2.5-coder:3b`）、Node v24。
- **远程会话机**：Linux，仓库 `/home/ubuntu/workspace/jenny`；系统 node 为 v18 不能跑 `.ts`，用 VS Code Server 自带 Node v24：`N=$(ls ~/.vscode-server/bin/*/node | head -1)`。
- **验证命令**（`cd compiler`）：
  - `$N src/jenny.ts grammar-sync` / `grammar-check`；`$N src/jenny.ts diag-sync` / `diag-check`；
  - 测试套件：`$N tests/{c1_gate,grammar,lexer,naming,parser,sema,diagnostics,surface}/run_tests.ts`；
  - seed_10：对 `benchmarks/seed_10/` 下每个 `.jn` / `.jni` 跑 `$N src/jenny.ts check <file>`（20/20）；
  - 规范审计：`$N tools/spec_audit.ts`（D1–D5）；
  - K0 公理语料：`$N tools/k0_axiom_examples.ts`（35 号，run 模式须全过）；
  - **回测**：`$N tools/regress.ts` 一条命令跑以上全部（E1–E15），`--catalog` 校验[回测清单](./docs/design/specs/tests/regression_catalog.md)覆盖；改规范按清单 §2 反查回测（AGENTS.md §3.3 第 4、5 条）。

## 6. 里程碑索引（一行一条；细节见所链日志）

- **原型期**：v0.1 Jenny-Proto Stage 0–4；v0.2-alpha1/alpha2（Jenny-Std + Spindle）；v1.0 标准库 21 子域 / 64 模块 / 1176 API（原型语料，现暂缓）。
- **v2.0 归档**（`13b48d2` / `a336146`，2026-10-21）：100 项缺陷结论报告 [`v2.0_spec_dry_run_conclusion_report.md`](./docs/design/archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md)。
- **M0 规范冻结**（2026-10-21）：core/ 四卷 + surface/ 三卷；中期复审 [`m0_midterm_review.md`](./docs/design/specs/tests/archive/m0_midterm_review.md)。
- **vNext 四卷 + 推演**（2026-10-21 / 22，`60ce353`）：[`docs/log/2026-10-22_next_dry_run.md`](./docs/log/2026-10-22_next_dry_run.md)。
- **编译器 C1**（`53abf06`，2026-10-21）/ **C2 M1 准出**（`d805c60`，2026-10-22，[`验收`](./docs/tests/2026-10-22_c2_m1_acceptance.md)）/ **C2.5 评审修复**（[`日志`](./docs/log/2026-10-22_c2_5_review_fixes.md)）。
- **F 批次规范修订**（`0ee0b93` / `566a1ab`，2026-10-22）：[`日志`](./docs/log/2026-10-22_f_batch_spec_revision.md)。
- **core/00 内存模型总纲**（`adf7ae4` / `5700628`，2026-10-23）：[`日志`](./docs/log/2026-10-23_memory_model_volume.md)。
- **Arena 六轮 + 品牌 dry-run**（2026-10-23 / 24）：[`日志`](./docs/log/2026-10-23_next_memory_volumes_draft.md)、[`品牌推演`](./docs/design/specs/tests/04_arena_brand_dry_run.md)。
- **命名统一** N0（`d638bfe` / `361310e`）→ N1（`2ac4f10`，tag `pre-naming-unification`）→ N2（`9869102`）→ N2.5（`bb5f231`），2026-10-24：[`日志`](./docs/log/2026-10-24_naming_n25.md)。
- **规范一致性审计**（2026-10-24）与第 1 批机械修复（`a600955`）：[`报告`](./docs/tests/2026-10-24_spec_consistency_audit.md)。
- **语言表面四提案**：拍板（2026-10-24）→ 两轮评审 v2 → 复审 v3 → S1 推演 v3.1（`3e65ad6`，2026-10-25）：[`日志`](./docs/log/2026-10-25_surface_proposals_revision.md)。
- **表面统一 S1 L0 推演**（`b83f2df` / `8383013`）、**S2 诊断码注册表**（`ecda8b4`）、**S3 基线**（`c47d570`，tag `pre-surface-unification`）、**S4 语法切换**（`d893bae`，124 产生式），2026-10-25：[`S1 日志`](./docs/log/2026-10-25_surface_unification_s1.md)、[`S2 日志`](./docs/log/2026-10-25_surface_unification_s2.md)、[`S3 日志`](./docs/log/2026-10-25_surface_unification_s3.md)、[`S4 日志`](./docs/log/2026-10-25_surface_unification_s4.md)。
