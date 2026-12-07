# T-20261207-c99-2b-domains-modules · 决策单 Q1：健全性红线 · 第 2 轮返工复核（a2b19937）结论：待用户裁定。

上一轮的两项返工 RR1 和 RR2 都已落实：
- RW0

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261207-c99-2b-domains-modules
- 任务：T-20261207-c99-2b-domains-modules · 第 2 轮返工复核（a2b19937）结论：待用户裁定。

上一轮的两项返工 RR1 和 RR2 都已落实：
- RW0
- 当前阶段：DESIGNING（设计 .jni 蓝图）
- 分支与最新提交：orch/T-20261207-c99-2b-domains-modules @ dc99e94b

## 2. 完整背景与具体现象

C99-2b 第 2 轮返工复核。上一轮的 RR1、RR2 已落实，但复核轮仍发现两项本单范围内的健全性缺陷，硬熔断规则不允许放行。其中 RR3 与 RR1 同属一类，已连续两轮复发。

## 3. 实测证据与影响面

报告 docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md §3。RW05/e3.jn 在默认档报 gc UAF on DEAD object；RW05/c1、c3 在压力档报 GC_AUDIT_MISSED_ROOT；RW06/o1、o3 报 gc double release；RW06/q1、q2 在 ASan 下报 heap-use-after-free（基线同样）；`grep tempRootByExpr compiler/src/backend/c99` 无结果。

## 4. 备选方案详细对比

- **先出结构方案（逐字段消费 FnShadowPlan + 穷尽守卫 + 对拍矩阵），再同批修 RR3 与 D402 两种形态**（选项 A）：推荐。能根治同类复发，并一次收掉 String 形态的基线缺陷；代价是多一轮设计审阅，周期更长
- **直接第 3 次返工，修 RR3 与 D402 的 gc 形态，String 形态留在台账**（选项 B）：最快；但违背铁律 5 的同类复发要求，FnShadowPlan 其他漏消费点仍可能再次逃逸
- **暂停本单，C99 影子计划消费另立专单**（选项 C）：范围清晰；但 seed_10 打通与 D79/D138 收口都会推迟

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261207-c99-2b-domains-modules --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-08 00:00:30 +09:00
