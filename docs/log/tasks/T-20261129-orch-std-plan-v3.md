# T-20261129-orch-std-plan-v3：吸收评审意见与用户 Q1-Q4 拍板结论修订编排器与训练计划至 v3 定稿

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261129-orch-std-plan-v3.md`](../../handoff/T-20261129-orch-std-plan-v3.md)
- **分支和起点：** `orch-std-plan-v3`（基于 `develop` @ `46c8b752`）

## 做了什么

逐条对照 `claude-code` 评审意见（`R1`～`R8`、`S1`～`S11`）与用户 `Q1`～`Q4` 拍板结论，将三份计划文档同步收敛升级至 `v3` 定稿，并完整保留原评审意见章节：

1. **编排器扩展设计开发计划升至 `v3`**：[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)
   - **落实用户 Q1～Q4 拍板**：① 编码线一次性投喂上下文，采用仓外空目录 `cwd` + 提示词禁止访问外部文件软约束，不强阉割 CLI 工具，且新增 `report_issue` 双出口协议（遇到上下文缺失或摩擦不强求硬凑完稿，直接输出问题清单供评估）；② `std_factory` 不捆绑耗时的全量编译器回归（`regress`），采用基础快检 + 可插拔 `std_test_cmd` 针对性轻量测试钩子（轻量测试专案另立独立文档）；③ 隐藏测试揭盲摘要首期定为“`断言 #k（被测函数 <fn_name>）：<种类>`”；④ 主编码器 `full_skill` + 影子 `syntax_card` 对照，精标金集落 `benchmarks/corpus/`。
   - **闭环吸收 R1～R8 与 S1～S11**：连同 `jenny_test` 起止围栏行一并置空保证 FC-2 零段自洽（`R1`）；直接在任务独立 Worktree 原位临时覆写脱敏 `.jni` 保住 `STD_PKG_ID = "std"` 并用 `try...finally` 恢复校验（`R2`）；修正 `BLOCKED_HUMAN` / `READY_TO_MERGE` 状态边与收口对账幂等导出（`R4`）；独立 `max_blind_heal_rounds` 字段（`R6`）；复用单一真值源 `accept_rules.ts` 扩充 `STD_DESIGN_WRITE_RULES`（`R7`）；明列 `D290`+`D320`～`D323` 已合入与 `D324` 前置于 `Orch-Std-3`（`R8`）；补齐影子矩阵功能 `Pass@1`、仅 `errorCount > 0` 触发自愈、`--ai-json` 双段诊断合并、同端点单卡串行、外发域名白名单、拆细 `Orch-Std-2a/2b`、对齐 `library/std` `[modules]` 预登记及全量预估数字标“待实测”，并在文末追加处置对照表（§附 六）。
2. **第一阶段 `std` 计划与总训练计划同步至 `v3`**：
   - [`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md)：刷新 §3 清障表状态（`D290`+`D320`～`D323` 已验收合入，新增 `D324` 已派单）与 §6.1 Worktree 原位脱敏 + `report_issue` 时序图；
   - [`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../../plan/2026-11-28_ai_model_training_master_plan.md)：同步 §3.1、§5 与 §6 顶层已确认决策记录及 L2 待实测标注。

## 提交

- `0cb025a3`：`[agy-code] docs(handoff): 起草T-20261129-orch-std-plan-v3评审吸收与Q1-Q4拍板修订交接单`
- `3fe0e7e9`：`[agy-code] docs(plan): 编排器与训练计划定稿v3——吸收评审R1-R8与S1-S11并落盘用户Q1-Q4拍板结论`

## 验证

- 仓库相对链接与无本机路径扫描：本单全部新增/修改文档悬空相对链接 `0` 处、`file:` 协议链接 `0` 处；评审原文保留核查通过；
- 门禁预检：`node tools/preflight.ts --task T-20261129-orch-std-plan-v3 --base develop --skip-impact --skip-census` 退出码 `0`（提交态实测）。

## 没做 / 交接

- 无需更新台账（交接单提及的 `D290`、`D320`～`D324` 仅为同步主线既有状态，本纯规划修订单不改任何台账条目）。
- 按 Q2 结论，针对性轻量级测试具体方案将另写独立方案文档，未在本计划内展开；待用户指示后可立即起草该轻量测试方案文档或先行立项 `Orch-Std-1` 切片。

## 需留意事项（告知）

- `Orch-Std-1`、`Orch-Std-2a`、`Orch-Std-2b` 均不依赖 `D324`，现在已具备直接拆单实施条件；`Orch-Std-3` 开工前须确认 `T-20261129-d324-check-scope` 已合入。

## 流程摩擦

- 无。
