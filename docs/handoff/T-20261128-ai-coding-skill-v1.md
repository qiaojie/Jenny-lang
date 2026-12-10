# T-20261128-ai-coding-skill-v1：建立现行 Jenny AI 编码语法卡与 Skill 并完成干净沙箱盲测迭代

- **来自 / 交给：** human → agy-code
- **分支和起点：** `ai-skill-v1`，`318dcbd3d`
- **工作位置：** 独立 worktree `ai-skill-v1`（手动协作模式，不进编排器）
- **必读：** [`docs/plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md`](../plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md)、[`docs/design/specs/next/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)、[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)
- **结构设计卡：** 不适用
- **落地的提案：** 无

## 要做什么
1. 按现行规范建立一核两态 AI 编码指引：`.agents/skills/jenny-coding/`（`SKILL.md` + `references/memory_domains.md` + `references/builtins_and_stdlib.md`）与单文件语法卡 `benchmarks/eval/jenny_syntax_card.md`。
2. 在仓库外临时干净沙箱中启动零历史独立子 Agent，完成两轮实战盲测（第 1 轮 8 题覆盖 A 组 `.jni -> .jn` 盲写与 B 组从零构建 `.jni + .jn`；分析摩擦升级指引后执行第 2 轮 4 道高难留出题复测）。
3. 落盘实测自检报告至 `docs/tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md`。

## 不做什么
- 不修改编译器源码（`compiler/`）、`jrt` 运行时、现行规范卷与台账；
- 不在本单迁移 `benchmarks/stage1_flow`～`stage4_native` 历史基准。

## 完成标准
1. 指引内完整示例经 `node compiler/src/jenny.ts run` 实测零错误；
2. 干净沙箱两轮遥测实测数据完整落盘，次轮留出题首稿静态检查零错误通过；
3. `node tools/preflight.ts --task T-20261128-ai-coding-skill-v1 --base develop --skip-impact --skip-census` 退出码为 `0`。

## 完成后
1. 补全任务日志，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 告诉用户结果和下一步要交给谁。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-28
- **结果：** 建成 `.agents/skills/jenny-coding/` 渐进披露 Skill 包与现行版 `benchmarks/eval/jenny_syntax_card.md`；经干净沙箱首轮 8 题盲测（静态 `Pass@1` `6/8`、`Heal@2` `8/8`、A 组隐藏测试 `3/3` 全通）定位并修复 4 类语法/契约摩擦点后，次轮 4 道全新高难留出题达成首稿静态 `Pass@1` `4/4`（零错误、零警告），并顺带发现 4 条编译器/`jrt` 既有缺陷。
- **提交：** `4a5b4f96`、`b40a494d`（及本单任务闭环提交）
- **验证：** 文档示例 `jenny.ts run` `1/1 pass`；A 组官方盲测 `3/3 pass`；次轮留出题 `check` `4/4` 首稿零诊断、`run` 全通；`node tools/preflight.ts --task T-20261128-ai-coding-skill-v1 --base develop --skip-impact --skip-census` 退出码 `0`。
- **没做 / 遗留：** 历史 `v2.0` 基准（`B11`～`B25`）与 `llm_eval_harness.py` 迁移留待下一支线单；顺带发现的 4 条编译器/`jrt` 既有缺陷已列于自检报告 §6 供用户定是否登记台账。
- **下一步：** 请用户审阅 `ai-skill-v1` 分支（或交独立验收线复核后合入 `develop`）。
- **任务日志：** [`docs/log/tasks/T-20261128-ai-coding-skill-v1.md`](../log/tasks/T-20261128-ai-coding-skill-v1.md)

### 补充更新（2026-11-28）
- 按用户追加要求，同步将 [`docs/design/memory/memory_domains_best_practices.md`](../design/memory/memory_domains_best_practices.md) 全卷对齐现行语法规范（`P-35` 无品牌 Arena、`P-28` 显式 `*`、`match ->`、`drop` 语句、C15 判空细则与规范形 `shared T`），全量同步场景示例经 `jenny.ts run` 实测通过。
