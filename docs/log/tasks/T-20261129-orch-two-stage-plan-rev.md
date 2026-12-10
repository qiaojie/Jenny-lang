# T-20261129-orch-two-stage-plan-rev：按用户审阅意见修订编排器两阶段角色演进与一次性打包盲盒方案

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261129-orch-two-stage-plan-rev.md`](../../handoff/T-20261129-orch-two-stage-plan-rev.md)
- **分支和起点：** `orch-two-stage-plan-rev`（基于 `develop` @ `9aed548e`）

## 做了什么

根据用户对编排器阶段设计与上下文投喂机制的审阅意见，同步修订三份计划文档升至 `v2`：

1. **编排器扩展计划重写升级（`v2`）**：[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)
   - 确立**两阶段角色下放路线**：
     - **第一阶段（`std_factory`，标准库打造期）**：前沿旗舰大模型设计 `.jni` + 廉价快速小模型在受限打包上下文写 `.jn` + 前沿旗舰大模型对抗验收；
     - **第二阶段（`pkg_factory`，`std` 初成后的外围库扩展期）**：将已建成的 `std/*.jni` 签名索引作为底座注入，逐步把模块拆分、`.jni` 设计与 `.jn` 实现一并开放给廉价小模型处理，由前沿大模型做双向验收守门；
   - 将第一阶段编码线上下文机制重构为**一次性打包投喂 + 主控确定性编译器闭环（`packed_loop`）**：新增 `context_packer.ts`（组装 `[静态前缀 Skill 卡 + 按 import 裁剪的依赖 .jni 声明 + 保行号脱敏目标 .jni]`，约 `4k ~ 7k` Tokens，100% 命中前缀缓存）、`compiler_loop.ts`（主控在脱敏镜像上外部代跑 `jenny check --ai-json` 驱动纯对话自愈，零文件系统暴露、零工具调用噪音）与零依赖纯对话执行器 `runner_chat.ts`（原生兼容本机 Ollama 小模型与低价 API），并将重型多文件目录沙箱后移至第二阶段 `Orch-Pkg-5`。
2. **总训练计划与第一阶段 `std` 打造计划同步对齐**：
   - [`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../../plan/2026-11-28_ai_model_training_master_plan.md)：将阶段一细化为 `Phase 1A`（`std` 哑铃型打包盲测）与 `Phase 1B`（外围库开放小模型 `.jni + .jn` 全流程，新增“需求规格 $\rightarrow$ `.jni` 蓝图设计”SFT 流 A2 与弱契约修正 DPO 数据流），同步更新 §5 里程碑排期表；
   - [`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md)：更新 §6.1 单模块生产序列图为 `packed_loop` 流程，并新增 §8 外围库第二阶段衔接条件。

## 提交

- `42f1b407`：`[agy-code] docs(handoff): 起草T-20261129-orch-two-stage-plan-rev编排器两阶段演进与打包盲盒修订交接单`
- `dda68274`：`[agy-code] docs(plan): 修订编排器与训练计划v2——确立一次性打包盲盒与两阶段角色下放路线`

## 验证

- 仓库相对链接与无本机路径扫描：本单全部修改/新增文档悬空链接 `0` 处、`file:` 协议链接 `0` 处；
- 门禁预检：`node tools/preflight.ts --task T-20261129-orch-two-stage-plan-rev --base develop --skip-impact --skip-census` 退出码 `0`（提交态实测）。

## 没做 / 交接

- 按用户指令仅更新计划文档供进一步评审，未启动代码切片开发。

## 需留意事项（告知）

- `IMPLEMENTING` 阶段主控外部代跑 `jenny check --ai-json` 时，因编译器配对检查默认也会解析同目录 `.jni` 的 `jenny_test` 区，计划 §2.3.2 已明确主控须在放有脱敏版 `<mod>.jni` 的临时镜像上跑编译自检环，避免编译期诊断间接泄露隐藏测试内容。

## 流程摩擦

- 无。
