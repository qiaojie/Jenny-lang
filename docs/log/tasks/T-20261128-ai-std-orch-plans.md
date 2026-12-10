# T-20261128-ai-std-orch-plans：分阶段 AI 模型训练总计划、第一阶段 std 打造计划与编排器扩展计划

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261128-ai-std-orch-plans.md`](../../handoff/T-20261128-ai-std-orch-plans.md)
- **分支和起点：** `ai-std-orch-plans`（基于 `ai-skill-v1` @ `d806e222`）

## 做了什么

围绕“现阶段暂不引入模型权重微调，先用三线角色编排与廉价快速大模型打造 `library/std` 收集摩擦点与黄金语料，并直接在现有 `tools/orchestrator.ts` 上增量扩展”的用户决策，落盘三份正式计划文档：

1. **分阶段模型训练总计划**：[`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../../plan/2026-11-28_ai_model_training_master_plan.md)
   - 对齐 `ROADMAP.md` 确立三阶段演进路径：阶段一（上下文/Skill 工程 + 三线编排打造 `std` 语料与摩擦工厂，零权重微调）$\rightarrow$ 阶段二（`v0.3` 规范与 `std v1` 冻结后开源代码底座 SFT 冷启动蒸馏 + 离线 DPO 偏好对齐）$\rightarrow$ 阶段三（`v0.4`–`v1.0` 原生快速后端闭环可验证强化学习 RLVR / GRPO 与自举软件工厂）；
   - 定义五大核心指标标尺（`TCR`、`ECC`、`Pass@1 / Heal@k`、`SHR`、`HCS`）、四张标准语料 JSONL Schema（`sft_blueprint_impl`、`traj_self_heal`、`pref_dpo_pairs`、`friction_events`）及三条防污染铁律。
2. **第一阶段 `std` 库打造计划**：[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md)
   - 规划前置清障步（Phase 1.0：解决先导实验复现的 4 项泛型零参关联函数、`arena str` 跨族比较、`Vec<arena T>` 字典发射及并集错误单行断言阻塞项）；
   - 拆分立即可建的 **Wave 1A**（6 批次 20 个纯同步、零新语法、零外部 C FFI 模块：`cmp`/`math`/`bits`、`slice`、`ascii`/`str`、`path`/`hash`、`codec` 含 `BumpArena` 零拷贝扫描器、纯 Jenny 容器含 `SlotBuf` `RingDeque` 与 `handle(own)` `HandleLru`）与衔接 `v0.3` 的 **Wave 1B**（SwissTable `HashMap`/`HashSet`、`StringBuf`/`Format`、宿主 PAL），制定多模型梯度盲测矩阵与每批次摩擦五向分流 SOP。
3. **编排器扩展设计开发计划**：[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)
   - 基于 `tools/orchestrator/` V1.1.1 设计 100% 向后兼容的 `workflow: "std_factory"` 模式：三角色哑铃配置与可选轻量 `runner_api.ts`、`DESIGNING / BLUEPRINT_REVIEW / IMPLEMENTING / PREFLIGHT / ACCEPTING` 状态流转、保行号剥离 `jenny_test` 且隔离 `STD_PKG_ID` 的无 `.git` 盲盒沙箱 `std_sandbox.ts`、保留 `seq=1` 首稿快照的 `jenny` CLI 遥测包装器与 `export-corpus` 子命令 `std_telemetry.ts`、`std_write_rules.ts` 写守卫、`docs/ledger/ai_friction.md`（`AFxx`）台账集成，以及 `Orch-Std-1`～`4` 四个可独立验收切片与 6 道失败关闭防线。

## 提交

- `d246a16e`：`[agy-code] docs(handoff): 起草T-20261128-ai-std-orch-plans分阶段模型训练与std及编排器扩展计划交接单`
- `839bc960`：`[agy-code] docs(plan): 制定分阶段AI模型训练总计划与第一阶段std库打造及编排器三线盲测扩展计划`
- `0cf74521`：`[agy-code] docs(tasks): 落盘T-20261128-ai-std-orch-plans任务日志与交接完成情况汇总`
- 本轮追加：经用户确认，调用 `node tools/ledger_seq.ts alloc D 4 --task T-20261128-ai-std-orch-plans --remote github` 领出正式号 `D320`～`D323`（远端 `meta/ledger-seq` @ `7b0121d8`），将先导盲测暴露的 4 项编译器/`jrt` 既有实现缺口写入 [`docs/ledger/compiler.md`](../../ledger/compiler.md)（并在 `D290` 追加互链轨迹），同步回填 [`2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3 清障表。

## 验证

- 4 项编译器/`jrt` 缺陷最小复现均在当前工作树 `HEAD` 经 `node compiler/src/jenny.ts check / run` 逐一实跑复验确认；
- 仓库相对链接与无本机路径扫描：扫描本单全部新增/修改 `.md` 文档，悬空相对链接 `0` 处，`file:` 本机协议链接 `0` 处；
- 门禁预检（含第 7 项台账总览/详情一一对应与状态轨迹只追加校验）：`node tools/preflight.ts --task T-20261128-ai-std-orch-plans --base ai-skill-v1 --skip-impact --skip-census` 退出码 `0`（提交态实测）。

## 没做 / 交接

- 无遗留文档项；待用户审阅确认三份计划末尾列出的顶层与工程决策点后，即可并行派发 Phase 1.0 编译器清障小单与编排器扩展首切片 `Orch-Std-1`。

## 需留意事项（告知）

- 核查 [`compiler/src/module/package.ts`](../../../compiler/src/module/package.ts) 确认编译器按 `compiler/` 相对路径 `../../library/std` 的 `realpath` 判定内置包 `STD_PKG_ID = "std"`；因此编排器扩展计划 §2.3.1 已明确盲盒沙箱须物理拷贝（或硬链接文件）`compiler/src/` 而仅对 `compiler/node_modules` 建目录软链/Junction，防止符号链接穿透回主仓库未脱敏的 `library/std/`。
- 核查 [`tools/ledger_seq.ts`](../../../tools/ledger_seq.ts) 确认现有 `[A-Z]{1,3}` 正则已原生支持双字母前缀 `AF`（`AF1`、`AF_NEW_1`），后续新建 `docs/ledger/ai_friction.md` 无需改动发号器正则。

## 流程摩擦

- Windows PowerShell 管道 `$msg | git commit -F -` 默认注入 UTF-8 BOM（`\uFEFF`），会导致提交主题首字符前多出不可见 BOM 而被 `preflight.ts` 第 1 项拦截；改用 `UTF8Encoding($false)` 写临时消息文件传 `-F <file>` 彻底规避。
