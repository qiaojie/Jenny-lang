# 外部语言与技术调研（`docs/research/`）

本目录存放面向 Jenny 语言设计与编译器工程的外部语言、运行时与工具链调研报告。调研报告仅作设计参考与横向对照，不构成语言规范或工程裁定；凡需落地为语言特性或编译器改动的内容，仍须按 [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md) 走提案流程。

## 报告索引

| 日期 | 报告 | 对象 | 核心关注点 |
| :--- | :--- | :--- | :--- |
| 2026-11-27 | [Vx 语言调研与借用规则对比报告](./vx_language_survey.md) | Vx `v0.0.5` (`vx-lang/Vx`) | 异构内存代数、无生命周期语法借用模型（与 Jenny 深度对比）、GPU Kernel 抽象与能力边界评估、Z3 契约与形式化验证、无锁并行前端、能力安全标准库 |
| 2026-11-28 | [Zed 编程语言全景调研报告](./zed_language_survey.md) | Zed (`zedlanguage/zed`, `ac8c4cfda`) | 声明式数据流与多级 Map 体系、`as ... into ...` 键冲突静态拦截、失败即值（`#atom` / `#errs`）、无 SMT 自研求解栈、`README.md` 愿景与 `L1` 收官真实水位对照、纯数据流 5 项表达力牺牲及与 Jenny 生态位对比 |
| 2026-11-28 | [Zed 编译器工程实践与大规模多 Agent 无锁调度深度拆解报告](./zed_compiler_engineering_and_agent_orchestration.md) | Zed (`zedlanguage/zed`, `ac8c4cfda`) | 事务回滚试编译验证修复菜单、重链分解防诊断雪崩、8-bit 短哈希碰撞强测、`async fn` 堆帧栈、$T(8n)/T(n)<10.5$ 五重物理复杂度门禁、代码注释证明审计；无锁 `ledger.jsonl`、`plan_merge.sh` 三路集合合并、`merge_check.sh` 差集跳过、`main_watch.sh` 双仓二分自愈、Colab 云农场、三席位 `*-xr` 对抗交叉评审及面向 Jenny 的 8 项借鉴清单 |
| 2026-11-29 | [BAML 编程语言全景调研报告](./baml_language_survey.md) | BAML (`BoundaryML/baml`, `dd7bc974ee`) | 从 v0 提示词 DSL 到面向 Agent 的静态类型通用语言（`baml_language`）的代际演进、集合论并集 + 不变泛型 + 并发感知流窄化 + `let type` 刚性运行期类型绑定、受检 `throws` 与无色并发、Salsa 增量编译器 + `BexVm` 复制式 GC + SAP 容错解析，以及与 Jenny 的生态位对比 |
| 2026-11-29 | [BAML Agent 原生工具链与编译器工程实践深度拆解报告](./baml_agent_toolchain_and_compiler_engineering.md) | BAML (`BoundaryML/baml`, `dd7bc974ee`) | `baml describe` 四源合一自省与外来词纠偏 + 双词表搜索、脱糖前 AST 认知复杂度度量（`codequality`）、Agent 环境探针与紧凑诊断协议 + 工具链版本锁定的 `SKILL.md` 门禁、Salsa 无 Span 防火墙与缓存诚实预言机、`cargo stow`/`cargo hawk` 架构与死导出守卫、CAS 惰性遥测 SQL 与 `baml_code()` 反编译转单测，及面向 Jenny 的 P0–P2 吸收路线 |
| 2026-11-29 | [静动态协同的程序逻辑拆解与多轮迭代收敛技术调研报告](./static_dynamic_program_analysis_and_convergence_survey.md) | 跨领域方法论与工业系统（CodeQL / Infer / Daikon / SDG / `egg`） | CPG 多图融合（CFG+SSA / PDG 最小割切片 / LCOM4）、隐式状态机反向提取、抽象解释（Zone/Octagon）与分离逻辑 Bi-abduction、Daikon 动态不变式挖掘与“猜想-求证-证伪”闭环，以及面向 Jenny 工具链内置“多轮逻辑收敛（存储域/参数模态阶梯降级、重构处方与守卫静态消除）”的三步演进构想 |
| 2026-12-07 | [Tacit Research 内核校验等价证明与 Agent 多轮性能收敛方法论调研报告](./tacit_equivalence_proofs_and_iterative_optimization_survey.md) | Tacit Research（Lean 4 Arm64 等价证明优化器） | 携带 Lean 内核校验等价证明的机器码热点特化（免手写业务规约的 $O \approx R$ 命题、步进模拟 vs 前后置中间跳板防伪证设计、Graviton4 四大案例实测拆解），以及向 Jenny 迁移的“首版 $P_0$ 可执行真值锚点 + 分层等价门禁 + 快路径与 Fallback 回退 $P_0$ + 单调棘轮防过拟合收敛”方法论 |
| 2026-12-10 | [Koka 编程语言全景深度调研报告](./koka_language_survey.md) | Koka `v3.2.9` / `3.3.0-dev` (`koka-lang/koka`, `a73c1c10`) | 无 Typeclass 语法隐式参数与局部限定名重载、行多态代数效应与广义证据传递纯 C 编译（`fun` 原地直调 vs `ctl` 双路径单子化与零栈拷贝多发恢复）、Perceus 逆向末次使用 RC + `fip`/`fbip` + `cctx` TRMC + ICFP'25 首阶惰性、`kklib` 8B 对象头 + 有符号单分支 RC + 无栈指针反转析构、五大工程短板审计，以及面向 Jenny 的路线对照与优化提案 [`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md) |
| 2026-12-14 | [CleverLang 全景调研与面向 Jenny 形式化验证（`P-41`）的借鉴分析报告](./cleverlang_survey_and_fv_insights.md) | CleverLang `v0.1 beta` (`cleverlang/cleverlang`, `7e8ed77b`) | 二等借用与显式 `.share()` CoW 单堆模型、`Secret<T>` 常数时间类型与零环境权限内核沙箱、双层自研证明核（LRAT 位爆破 + 数据归纳核）与 Lean 4 逃生舱、证书化线性消检与优化器翻译验证；对照 Jenny [`P-41`](../design/specs/proposal/user_formal_verification_proposal.md) 的 12 维路线剖析及 8 项分阶段借鉴思路（三类翻译器高危 Soundness 负例、契约空洞与规约变异审计、`f`/`f$impl` 入口拆分防越界 UB、`--check-elisions` 消检毒丸、双 `.olean` 骨架防伪证审计与 `foldNat_sim` 循环步进模拟） |
