# T-20261210-koka-survey-and-p43-proposal：Koka 语言全景调研与 Jenny 演进优化提案 `P-43` 起草（手动单短版）

- **来自 / 交给：** human → agy-design
- **分支和起点：** `develop`，`38c682b1`
- **工作位置：** 主工作区
- **执行宿主：** Windows x64（Node v24 + Clang 18.1.8，支持 64 位与 `--target=i686-pc-windows-msvc` 32 位头尺寸与 C99 生成探针实测）
- **落地的提案：** 无（仅起草 `P-43` `v1` 草案，待评审与拍板）

## 来源与用户原话

1. “调研一下这个语言 `F:\projects\lang\koka`”
2. “好的，将调研报告写入research，可借鉴的部分可以整理成一份jenny演进的优化提案”
3. “好的，提交”

## 要做什么

1. 对本地 Koka 仓库（`v3.2.9-143-ga73c1c10` / `3.3.0-dev`）做源码级全景拆解，按仓库相对链接规范写入 [`docs/research/koka_language_survey.md`](../research/koka_language_survey.md) 并登记至 [`docs/research/README.md`](../research/README.md)。
2. 提炼与 Jenny 正交互补的 5 项运行时、降级层与编译构建优化机制，在现行基线做探针实测后按 [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md) 起草候选提案 [`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)，并登记至 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md)。

## 不做什么

- 拍板前不修改任何现行正式规范卷（`docs/design/specs/reference/`）、运行期专卷（`docs/design/specs/runtime/`）、四大真值源、编译器与 `runtime/c99/` 源码；不推送远端分支。

## 完成标准

- `node compiler/src/jenny.ts grammar-check`、`diag-check`、`attr-check`、`builtin-check` 四项真值源检查全绿；
- `node compiler/tools/spec_audit.ts` 与 `node compiler/tools/docs_audit.ts` 退出码均为 `0`，新增与修改文档 0 失效链接。

---

## 完成情况汇总

- **状态：** ✅ 已完成
- **Agent 和时间：** agy-design，2026-12-10
- **结果：** 已落盘 Koka 源码级全景调研报告及候选优化提案 `P-43`（`v1` 草案，含 `develop @ 39319877` 四组基线探针实测、Phase A～C 五大组件及 `P43-Q1`～`P43-Q6` 待裁定项），同步更新两处 `README.md` 索引。
- **提交：** `22108b06`
- **验证：** 四项 `*-check` 零漂移通过；`node compiler/tools/spec_audit.ts` 退出码 `0`；`node compiler/tools/docs_audit.ts --all` 核验新增/修改 4 文件 0 失效链接。
- **没做 / 遗留：** 无（`P-43` 待独立评审与用户对 `P43-Q1`～`P43-Q6` 拍板后再排切片落地）。
- **下一步：** 交用户审阅 `P-43` 待裁定项或指派独立评审。
- **任务日志：** [`docs/log/tasks/T-20261210-koka-survey-and-p43-proposal.md`](../log/tasks/T-20261210-koka-survey-and-p43-proposal.md)
