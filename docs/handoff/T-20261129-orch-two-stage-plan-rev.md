# T-20261129-orch-two-stage-plan-rev：按用户审阅意见修订编排器两阶段角色演进与一次性打包盲盒方案

- **来自 / 交给：** human → agy-code
- **分支和起点：** `orch-two-stage-plan-rev`（基于 `develop` @ `9aed548e`），手动文档线（不进编排器）
- **工作位置：** worktree `F:/projects/.worktrees/jenny/orch-two-stage-plan-rev`
- **必读：** [`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)、[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)、[`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md)
- **结构设计卡：** 不适用（规划文档修订）
- **落地的提案：** 无

## 要做什么

根据用户初审后的两项核心架构指引，同步修订上述三份计划文档（确保总计划、第一阶段 `std` 计划、编排器设计开发计划三方口径完全对齐，供下一轮深入评审）：

1. **确立编排器角色与业务能力的两阶段演进模型**：
   - **编排器第一阶段（`std` 核心打造期 —— 哑铃型：`强设计 + 小模型受控打包实现 + 强验收`）**：由前沿旗舰大模型负责 `library/std` 蓝图 `.jni` 设计与独立对抗验收，保证标准库公共契约与代码质量；编码线交由廉价快速小模型（及多模型影子对比矩阵）在高度收束的受限上下文中编写 `.jn`，专注观测小模型按契约实现时的语法摩擦、五存储域选型与编译器反馈自愈表现；
   - **编排器第二阶段（`std` 初步建成后的其他库 / 生态库扩展期 —— 逐步下放：`小模型设计 .jni + 小模型实现 .jn + 强模型与确定性门禁把关`）**：在 `library/std` 基本成型、Skill 与诊断文案经第一阶段迭代成熟后，扩展至第三方库与应用库（如 `json`、`toml`、`cli`、`http` 等）建设，将模块拆分与 `.jni` 蓝图设计也逐步开放给廉价小模型（及初步微调模型）处理，验证 Jenny 的 **ECC（有效上下文容量）** 优势并观测小模型用 Jenny 进行契约建模、错误设计与跨模块调用 `std` 的架构能力。
2. **落地第一阶段编码线“一次性上下文打包投喂 + 主控确定性编译器闭环（`packed_loop`）”设计**：
   - 将原第一阶段重型目录级工具沙箱调整为优先实现轻量、零噪音、零文件系统接触的 **`packed_loop`（One-Shot Context Pack + Deterministic Compiler Feedback Loop）**：由主控一次性组装 `[静态前缀：jenny-coding 核心卡/速查 + 动态依赖：按 import 提取的上游 .jni 声明段 + 目标契约：保行号剥离 jenny_test 的目标 .jni]`（约 `4k ~ 7k` Tokens，100% 命中前缀缓存且兼容无 Tool-Call 的本地小模型与低价 API），小模型仅输出纯 `<mod>.jn`，主控在外部隔离环境代跑 `jenny check --ai-json` 与隐藏测试黑盒揭盲并驱动 $1..K$ 轮纯对话自愈；
   - 将多文件受限目录沙箱（`sandbox_agent` / `pkg_packed`）明确归入编排器第二阶段（多模块其他库设计与实现下放小模型时启用），重构编排器实施切片划分使首期开发更精炼。

## 不做什么

- 本单仅更新计划文档供进一步评审，**不启动**任何编排器、编译器或标准库编码实施；
- 不改动主工作区 `F:/projects/jenny`。

## 完成标准

1. 三份计划文档完成同步更新，阶段划分、投喂协议、代码模块触点与切片拆分前后自洽；
2. 遵循 L2 实证纪律（未测指标一律标“目标值（待实测）”）与仓库相对路径链接纪律（零断链、零本机 `file:` 链接）；
3. `node tools/preflight.ts --task T-20261129-orch-two-stage-plan-rev --base develop --skip-impact --skip-census` 退出码为 `0`。

## 完成后

1. 补全任务日志 [`docs/log/tasks/T-20261129-orch-two-stage-plan-rev.md`](../log/tasks/T-20261129-orch-two-stage-plan-rev.md)，在本文档末尾追加“完成情况汇总”，一起提交。
2. 向用户汇报修订要点，等待进一步评审。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-29
- **结果：** 已完成编排器扩展设计开发计划、第一阶段 `std` 打造计划与模型训练总计划 `v2` 同步修订，确立第一阶段 `packed_loop` 一次性上下文打包盲盒实现与第二阶段外围库设计/实现双下放小模型的递进方案。
- **提交：** `42f1b407`（交接单）、`dda68274`（三份计划 `v2`）及本汇总提交。
- **验证：** 全文相对路径链接实扫 0 断链、0 本机 `file:` 链接；`node tools/preflight.ts --task T-20261129-orch-two-stage-plan-rev --base develop --skip-impact --skip-census` 退出码 `0`。
- **没做 / 遗留：** 无（等待进一步评审）。
- **下一步：** 交用户做进一步评审。
- **任务日志：** [`docs/log/tasks/T-20261129-orch-two-stage-plan-rev.md`](../log/tasks/T-20261129-orch-two-stage-plan-rev.md)

