# 内存模型公理层

本目录存放 Jenny 内存模型的公理层设计（2026-10-27 冻结）与其推演、论证记录。

## 1. 唯一出处与冻结规则

> **2026-10-28 起**：公理层已落地规范卷，本目录不再是规则出处，只保存论证记录；三份已落地文档的正文改为指针（原文见 git tag `pre-memory-stub`）。下表“地位”列以此为准。

| 文档 | 地位 |
| :--- | :--- |
| [K0 第 4 版：内存模型公理](./k0_memory_axioms.md) | **已落地 [core/00](../specs/reference/06_memory_model_and_axioms.md) §10–§12**（2026-10-28），§2–§6 已改为指针，保留判据、待办与评审处置记录；原为公理的唯一出处：根公理 Ω1–Ω4、两条元规则、逻辑一致性策略、工作公理 A1–A16、规则归属 |
| [存储类别卡片](./storage_class_cards.md) | **已落地 [core/05](../specs/reference/07_storage_classes.md)**（2026-10-28），本文只留起草记录与落点对照表；原为各类存储细则的唯一出处：九类存储与 `FiberLocal`、`ThreadLocal` 两类槽，每张 17 行（第 17 行为根公理守恒证明） |
| [K5 联合接口表](./k5_interface_table.md) | **已落地 [core/00](../specs/reference/06_memory_model_and_axioms.md) 附录 D**（2026-10-28），本文已改为指针；原跨机制接口概念（来源、执行期借用、见证、擦除事实、出口、位置与区间事件）的定义位置与生产 / 消费关系；跨机制接口概念的唯一出处 |
| **[对象内存域选型与最佳实践指南](./memory_domains_best_practices.md)** | **工程架构选型手册**（2026-11-02）：按死亡确定性谱系、选型决策树、10 维横向对比表、八大典型工程场景（含 `P-20` `handle(own) T` + `handle T`）与跨域承载矩阵指导内存域选型 |

- **冻结**：上述两份的公理与卡片内容已冻结（C1–C4 通过）。修改须走提案流程：在 `docs/plan/` 写提案并登记到[修改清单](../../plan/archive/reverify_fix_change_ledger.md) → 纸面推演 → 用户裁定。
- **与规范卷的关系**：K5 联合核对通过后，公理与卡片分批写入规范卷（core/00 等），2026-10-28 落地批次 B0–B7 全部完成（M-S06 暂缓）。在某部分落地之前，本目录是该部分的唯一出处；落地之后以规范卷为准，本目录对应内容标为“已落地”。
- **拟议修改**只在[修改清单](../../plan/archive/reverify_fix_change_ledger.md)登记；C5 落地工作见 [C5 落地计划](../../plan/archive/k0_c5_landing_plan.md)。

## 2. 论证与推演记录（`draft/`）

这些文档保留推演与论证过程，供日后复盘。其中部分已裁定的细则尚未写入 K0 正文或卡片，K0 在“承接”栏直接引用它们；下表“现行细则”一列列出这些部分，**引用时以各稿卷首的勘误为准**。“已取代”一列的内容只作历史记录。

| 文档 | 内容 | 现行细则（K0 承接） | 已取代 |
| :--- | :--- | :--- | :--- |
| [K0 第 3 版](./draft/k0_axiom_system_draft.md) | 公理体系第 0–1 轮、评审后修订、§9–§11 裁定与摩擦点评估 | 无（已冻结，全部内容由第 4 版取代） | 全文 |
| [K0 第 2 版](./draft/k0_lifetime_model_draft.md) | 生命期安全分解定理、义务矩阵、异步帧卡片初稿 | 无 | 全文（引理 L1–L4 并入第 4 版） |
| [根公理论证稿](./draft/k0_root_axioms_and_orthogonality_draft.md) | Ω 层的提出、正交分流、四个混血点与替代方案 | §5.4 混血点替代方案表（止损地图） | Ω 层定义由第 4 版 §3 取代 |
| [第 2 轮评审 A 线](./draft/k0_memory_axioms.reviewA.md)、[B 线](./draft/k0_memory_axioms.reviewB.md) | 第 4 版的独立评审与复验 | 无 | 处置见第 4 版附录 C |
| [H1 专项提案](./draft/h1_async_mut_inplace_proposal.md) | `async mut` 原地借用与出借帧固定（R2 出借帧固定 2026-10-30 M-S1 删除） | §2 R1–R4 已落地 core/02 §2.1、next/02 §1.3、§1.4（2026-10-28 B2、B5）；§5 推演场景 | — |
| [存储域梳理](./draft/storage_domain_review.md) | 存储类别与执行域分轴、两段死亡、存储 × 借用、D1–D6 与 B1–B5 | §7 的裁定（D6-a 以 D6-a′ 为准） | — |
| [K1 视图流](./draft/k1_view_flow_draft.md) | 双令牌、两档去向、按访问路径的来源、两层摘要 | 已落地（2026-10-28 B2、B3）：落点表 → core/02 §2.6；令牌、路径规则、返回与 `mut` 去向、两层摘要、调用方应用 → core/03 §2、§3.3–§3.7（以规范为准） | 返回预取移交（随 D6-a′） |
| [K2 异步边界](./draft/k2_async_boundary_draft.md) | `FrameBorrows`、N2 独占区间、冷帧丢弃、完成槽、异步帧卡片初稿 | 已落地：§3 → core/03 §1.1（B3），§5、§7 → core/02 §2.1、next/02 §2.3、§7.1（B2、B5）；以规范为准 | §6 与 K2-I3 中的写回内容（M-H1-01） |
| [K3 运行期见证](./draft/k3_runtime_witness_draft.md) | 隐式守卫 KA / KB / KR、引理 W、获取 / 释放 / 回滚 | 已落地 core/02 §3.2、next/03 §8.6、next/04 §4.2、next/05 §5.1、K3-T1 → next/03 §12 第 1 步（2026-10-28 B2、B6a–B6c、B7），以规范为准 | 原 KB 消除条件 |
| [K4 不透明载体](./draft/k4_opaque_carrier_draft.md) | 六种封闭策略与封闭表、`TreeOnly`、`DomainBound` | 已落地（2026-10-28 B6c）：封闭表、封闭不变式、擦除入口、载体登记 → next/01 §4.3；`TreeOnly` → next/05 §5.3、next/02 §3；`E0335` 改名 → next/08；以规范为准 | — |
| [K6 位置与求值](./draft/k6_place_and_evaluation_draft.md) | 位置模型、求值事件、赋值次序、区间事件 | 已落地 core/02 §2.1、§3.1、§3.5、§4.7（2026-10-28 B2）与 next/00 `PlaceCall` 文法（B4），以规范为准 | §3.4 构造预订（M-F2-01） |
| [K7 拆除续点](./draft/k7_teardown_continuation_draft.md) | 三层续点、域结束七步、后备追踪逐对象提交、句柄表两阶段 | 已落地 next/02 §11.3、next/03 §6.4、§12（2026-10-28 B5、B6a；句柄表两阶段 → next/05 §2.2.1（B6c）），以规范为准 | §3 `Cold` / `Started` 与写回矩阵（M-H1-01） |
| [K5 联合核对](./draft/k5_joint_verification_draft.md) | 跨机制接口联合核对：K1–K7 定稿条款的输入表（§1）、联合不变式、交界反例族 J1–J13、历史反例全量回放、未裁定条目结论、通过与否 | K5 通过（2026-10-28；接口定义只在接口表；修正规则见 K1、K2、K4 卷首 K5 勘误与 [K5 修正提案](../../plan/archive/k5_fix_proposals.md)） | — |
| [`FiberLocal` 访问 API](./draft/fiberlocal_access_api_draft.md) | 键 / 槽分离、闭包访问、槽状态、类型谓词 | 已落地 next/02 §7.2（2026-10-28 B5）与 core/05 §11、§9.1，以规范为准 | §3.3 与 §8 第 3 项中的“判不了即拒”（由 §9 取代）；§4.3 的 `WorkStealing` 论证（由 §10 取代） |

相关推演记录在规范测试目录：[32 号](../specs/tests/32_axiom_round1_consolidation.md)（公理第 1 轮三线汇总）、[33 号](../specs/tests/33_card1_fiberlocal_workstealing_dry_run.md)（CARD-1）、[34 号](../specs/tests/34_k0v4_rev1_directed_reverify.md)（第 4 版定向复验与宿主矩阵）；公理正反例语料见 [35 号](../specs/tests/35_k0_axiom_examples.md)（C5 判据 (c)，`node compiler/tools/k0_axiom_examples.ts` 实跑）。
