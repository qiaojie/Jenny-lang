# T-20261128-ai-std-orch-plans：起草分阶段 AI 模型训练总计划、第一阶段 std 打造计划与编排器扩展设计开发计划

- **来自 / 交给：** human → agy-code
- **分支和起点：** `ai-std-orch-plans`（基于 `ai-skill-v1` @ `d806e222`），手动文档线（不进编排器）
- **工作位置：** worktree `F:/projects/.worktrees/jenny/ai-std-orch-plans`
- **必读：** [`ROADMAP.md`](../../ROADMAP.md)、[`MEMORY.md`](../../MEMORY.md) §1–§4、[`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)、[`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)、[`docs/plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md`](../plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md)、[`docs/tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md`](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md)
- **结构设计卡：** 不适用（本单为规划立项文档单，其中编排器扩展计划自身即为后续实施切片的顶层架构设计蓝图）
- **落地的提案：** 无

## 要做什么

根据用户确认的路线（语言未完全收官前暂不急于做模型权重微调，第一步依托现有大模型构建 `library/std` 积累高质量语料与开发摩擦经验，并直接在现有 `tools/orchestrator.ts` 上扩展设计线 / 编码线 / 验收线三角色流水线），在 `docs/plan/` 下起草三份互相咬合的正式计划文档：

1. **总的分阶段模型训练计划**：[`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md)
   - 与 `ROADMAP.md`（`v0.2 → v0.3 → v0.4 → v1.0`）里程碑严格对齐，规划“阶段一：上下文/Skill 工程与 `std` 语料及摩擦工厂（零权重训练）→ 阶段二：`v0.3` 规范与 `std v1` 冻结后的冷启动蒸馏 SFT + 离线偏好对齐 DPO → 阶段三：`v0.4`–`v1.0` 原生快速编译器闭环可验证强化学习 RLVR / GRPO 与自举软件工厂”三阶段演进路径；
   - 定义统一语料资产 JSONL Schema、防评测集污染铁律、五大实证指标（`TCR`、`ECC`、`Pass@1 & Heal@k`、`SHR`、`HCS`）评测协议及各阶段准入/准出门禁。
2. **第一阶段的 `std` 库打造计划**：[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)
   - 遵循 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 四阶闭环纪律，规划前置清障步（清理 `T-20261128-ai-coding-skill-v1` 先导盲测暴露的 4 项编译器/`jrt` 阻塞项）与两波次模块建设路线（Wave 1A 纯同步零新语法/零 FFI 立即可建模块群 vs Wave 1B `v0.3` 迭代器/格式化/宿主 PAL 模块群）；
   - 明确“强模型设计 `.jni` + 廉价快速模型盲写 `.jn` + 强模型对抗验收与状态机差分测试”生产规程、多模型横向盲测压测矩阵，以及每批次摩擦五向分流与 Skill/诊断/规范回哺机制。
3. **编排器的设计开发计划**：[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)
   - 在现有 `tools/orchestrator/`（V1.1.1）上以 100% 向后兼容方式扩展 `workflow: "std_factory"` 模式；
   - 给出三角色配置 Schema、扩展状态机（`DESIGNING` / `BLUEPRINT_REVIEW` / `IMPLEMENTING` 盲盒沙箱 / 快速 `std` `PREFLIGHT` / 对抗 `ACCEPTING`）、保行号剥离 `jenny_test` 的无 `.git` 物理盲盒沙箱、受监控 `jenny` CLI 遥测包装器与首稿快照保护、SFT/Self-Heal/DPO 语料导出器、阶段写范围硬门禁、`docs/ledger/ai_friction.md` 台账集成，以及分切片开发与真实 CLI 验证计划。

## 不做什么

- 本单只交付三份计划文档与本单任务记录，**不修改** `tools/orchestrator/`、`compiler/`、`library/std/` 或现行语言规范源码；
- 不触碰主工作区 `F:/projects/jenny` 与只读归档目录。

## 完成标准

1. 三份计划文档全部落盘于 `docs/plan/`，层次清晰、触点精确到真实代码路径与规范卷号；
2. 严格遵守 L2 实证纪律（[`AGENTS.md`](../../AGENTS.md) §3 铁律 7）：引用既有实测数据须注明出处，所有尚未实测的目标指标一律标注“目标值（待实测）”；
3. 严格遵守仓库相对路径链接纪律（[`docs/rules/project_discipline.md`](../rules/project_discipline.md) 第 5 条）：仓库内新增 `.md` 文档零本机 `file:` 协议或盘符绝对链接，相对链接目标真实存在（规划中待新建的模块文件用行内代码反引号标注而非悬空链接）；
4. 提交符合 [`docs/rules/git_commit.md`](../rules/git_commit.md)，`node tools/preflight.ts --task T-20261128-ai-std-orch-plans --base ai-skill-v1 --skip-impact --skip-census` 退出码为 `0`。

## 完成后

1. 补全任务日志 [`docs/log/tasks/T-20261128-ai-std-orch-plans.md`](../log/tasks/T-20261128-ai-std-orch-plans.md)，在本文档末尾追加“完成情况汇总”，一起提交，均带 `Agent:`、`Task:` 标记。
2. 向用户汇报三份计划的核心结构与待确认决策点。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-28
- **结果：** 已完成分阶段 AI 模型训练总计划、第一阶段 `library/std` 打造计划与异构编排器 `std_factory` 三线盲测扩展设计开发计划三份正式计划文档起草与校核。
- **提交：** `d246a16e`（交接单）、`839bc960`（三份计划文档）及本汇总提交。
- **验证：** 全文相对路径链接实扫 0 断链、0 本机 `file:` 链接；`node tools/preflight.ts --task T-20261128-ai-std-orch-plans --base ai-skill-v1 --skip-impact --skip-census` 退出码 `0`。
- **没做 / 遗留：** 无（纯规划文档单，按约定未改动编译器、标准库或编排器源码）。
- **下一步：** 请用户审阅三份计划并拍板末尾待确认项；确认后可并行启动 Phase 1.0 编译器 4 项清障单与编排器扩展切片 `Orch-Std-1`～`Orch-Std-4`。
- **任务日志：** [`docs/log/tasks/T-20261128-ai-std-orch-plans.md`](../log/tasks/T-20261128-ai-std-orch-plans.md)
- **补充登记（2026-11-28 用户确认追加）：** 已通过 `ledger_seq.ts alloc` 领出 `D320`～`D323` 将先导盲测暴露的 4 项编译器/`jrt` 缺口正式登记入 [`docs/ledger/compiler.md`](../ledger/compiler.md)（并在 `D290` 追加互链），同步回填第一阶段 `std` 打造计划 §3 清障表且通过 `preflight.ts` 台账只追加校验。


