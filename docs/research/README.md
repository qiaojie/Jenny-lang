# 外部语言与技术调研（`docs/research/`）

本目录存放面向 Jenny 语言设计与编译器工程的外部语言、运行时与工具链调研报告。调研报告仅作设计参考与横向对照，不构成语言规范或工程裁定；凡需落地为语言特性或编译器改动的内容，仍须按 [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md) 走提案流程。

## 报告索引

| 日期 | 报告 | 对象 | 核心关注点 |
| :--- | :--- | :--- | :--- |
| 2026-11-27 | [Vx 语言调研与借用规则对比报告](./vx_language_survey.md) | Vx `v0.0.5` (`vx-lang/Vx`) | 异构内存代数、无生命周期语法借用模型（与 Jenny 深度对比）、GPU Kernel 抽象与能力边界评估、Z3 契约与形式化验证、无锁并行前端、能力安全标准库 |
| 2026-11-28 | [Zed 编程语言全景调研报告](./zed_language_survey.md) | Zed (`zedlanguage/zed`, `ac8c4cfda`) | 声明式数据流与多级 Map 体系、`as ... into ...` 键冲突静态拦截、失败即值（`#atom` / `#errs`）、无 SMT 自研求解栈、`README.md` 愿景与 `L1` 收官真实水位对照、纯数据流 5 项表达力牺牲及与 Jenny 生态位对比 |
| 2026-11-28 | [Zed 编译器工程实践与大规模多 Agent 无锁调度深度拆解报告](./zed_compiler_engineering_and_agent_orchestration.md) | Zed (`zedlanguage/zed`, `ac8c4cfda`) | 事务回滚试编译验证修复菜单、重链分解防诊断雪崩、8-bit 短哈希碰撞强测、`async fn` 堆帧栈、$T(8n)/T(n)<10.5$ 五重物理复杂度门禁、代码注释证明审计；无锁 `ledger.jsonl`、`plan_merge.sh` 三路集合合并、`merge_check.sh` 差集跳过、`main_watch.sh` 双仓二分自愈、Colab 云农场、三席位 `*-xr` 对抗交叉评审及面向 Jenny 的 8 项借鉴清单 |
