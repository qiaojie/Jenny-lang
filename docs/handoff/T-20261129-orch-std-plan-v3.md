# T-20261129-orch-std-plan-v3：吸收评审意见与用户 Q1-Q4 拍板结论修订编排器与训练计划至 v3 定稿

- **来自 / 交给：** human → agy-code
- **分支和起点：** `orch-std-plan-v3`（基于 `develop` @ `46c8b752`），手动文档线（不进编排器）
- **工作位置：** worktree `F:/projects/.worktrees/jenny/orch-std-plan-v3`
- **必读：** [`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（含文末 `claude-code` 评审意见 `R1`～`R8`、`S1`～`S11`）、[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)、[`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md)
- **结构设计卡：** 不适用（规划文档 `v3` 定稿修订）
- **落地的提案：** 无

## 用户已定（2026-11-29 Q1～Q4 拍板结论）

1. **Q1（编码线上下文约束与异常反馈策略）**：编码线通过 `packed_loop` 一次性喂入上下文，**不对 CLI 工具做强行硬限制**，仅在提示词里直接明确禁止外部文件访问并放在独立空临时工作目录执行；若出现上下文信息缺失、契约矛盾或流程摩擦，**不强求模型硬凑完成任务**，允许模型直接在返回结果中结构化输出问题点（如 `CONTEXT_GAP` / `PROCESS_FRICTION` / `CONTRACT_CONFLICT`），挂起并沉淀供后续评估改进。
2. **Q2（`std_factory` 测试门禁口径）**：不在 `std_factory` 每单流程中捆绑耗时的编译器全量回归（`regress` / `regress --full --with-cli`）；`std_factory` 走专门的**针对性轻量级测试通道**（预留独立可插拔的轻量测试命令接口，具体针对性测试方案另立专门方案文档设计，不在本计划内展开）。
3. **Q3（隐藏测试揭盲失败黑盒摘要）**：首期先按推荐口径实测几轮再评估调整——即回传“`断言 #k（被测函数 <fn_name>）：<失败种类>`”（抹除 `.jni` 路径行号、测试输入实参与期望值）。
4. **Q4（前缀粒度、观察基线与语料目录）**：首期先按推荐实测几轮再评估调整——主编码器默认注入完整 `SKILL.md` + 参考卡，影子矩阵可挂极简 `jenny_syntax_card.md` 对照组；本机 Ollama 小模型 + 用户选定的云端快模型作初始观察基线；精标脱敏金集（`< 20MB`）落 `benchmarks/corpus/`，原始快照留 `.orchestrator/`。

## 要做什么

1. 修订 [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) 至 `v3`：
   - 完整落实 `claude-code` 评审 `R1`～`R8`、`S1`～`S11` 与用户 `Q1`～`Q4` 裁定（连围栏空行剥离、直接在任务 worktree 临时脱敏运行保 `STD_PKG_ID = "std"`、提示词软约束 + 允许结构化上报缺失/摩擦而不强求完稿、对齐 `BLOCKED_HUMAN` / `READY_TO_MERGE` 状态机、可插拔针对性轻量测试接口、独立 `max_blind_heal_rounds`、复用单一真值源 `accept_rules.ts`、标注 `D320`～`D323` 已合入与 `D324` 前置、拆分 `Orch-Std-2a/2b`、修正 `--ai-json` 双段诊断合并、对齐 `library/std` `[modules]` 布局、全量数字补齐“预估 / 目标值（待实测）”）；
   - **原样保留**文末 `claude-code` 评审意见节（不删改评审原文），在其后追加 `### 六、v3 修订与用户拍板处置对照表`。
2. 同步刷新 [`2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) 与 [`2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md) 中关联状态（如 `D290` + `D320`～`D323` 已验收合入、新增 `D324` 前置、`Tapestry.toml` 路径示例、Q1～Q4 已定口径及轻量测试另案说明）。

## 不做什么

- 本单只完成三份计划的 `v3` 收敛，不编写编排器实现代码，也不在本单展开轻量测试专案细节。

## 完成标准

1. `R1`～`R8`、`S1`～`S11` 与用户 `Q1`～`Q4` 逐条闭环落入正文并附清晰索引对照表，评审原文零删改；
2. 仓库内 `.md` 零悬空链接、零本机 `file:` 链接，所有未实测数据均标“预估 / 目标值（待实测）”；
3. `node tools/preflight.ts --task T-20261129-orch-std-plan-v3 --base develop --skip-impact --skip-census` 退出码 `0`。

## 完成后

1. 补全任务日志 [`docs/log/tasks/T-20261129-orch-std-plan-v3.md`](../log/tasks/T-20261129-orch-std-plan-v3.md)，在本文档末尾写“完成情况汇总”，一起提交并快进合入本地 `develop`。
2. 向用户汇报 `v3` 收敛结果及下一步可选动作（先写针对性轻量测试方案文档，或并行起草 `Orch-Std-1`）。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-29
- **结果：** 已完成编排器扩展设计开发计划、第一阶段 `std` 打造计划与模型训练总计划 `v3` 修订，逐项闭环 `claude-code` 评审 `R1`～`R8`、`S1`～`S11` 并落盘用户 `Q1`～`Q4` 拍板结论（评审原文完整保留并附处置对照表）。
- **提交：** `0cb025a3`（交接单）、`3fe0e7e9`（三份计划 `v3`）及本汇总提交。
- **验证：** 全文相对路径链接实扫 0 断链、0 本机 `file:` 链接；`node tools/preflight.ts --task T-20261129-orch-std-plan-v3 --base develop --skip-impact --skip-census` 退出码 `0`。
- **没做 / 遗留：** 针对性轻量级测试具体设计按 Q2 留立专门方案文档。
- **下一步：** 可按用户指示先行起草《标准库针对性轻量级测试方案》，或直接起草编排器首切片 `Orch-Std-1`（可与 `D324` 并行）。
- **任务日志：** [`docs/log/tasks/T-20261129-orch-std-plan-v3.md`](../log/tasks/T-20261129-orch-std-plan-v3.md)

