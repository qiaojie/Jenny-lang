# T-20261127-formal-pipeline-design：形式化验证线与主线开发管线协同整体设计（起草与 `v2` 评审修订）

- **Agent：** agy-design
- **状态：** 🔎 `v2` 修订完成，待独立定点复核与用户拍板 `Q1`–`Q7`
- **来源：** 用户指令（`formal` 分支合并入 `develop` 后，设计形式化验证线融入主线开发管线的整体方案，并按独立评审意见修订）
- **分支和起点：** `develop`，`03545198`（`v2` 修订起点 `90396617`）

## 做了什么

1. **首版起草与调研基线入库（`cca79a64`）**：
   - 将前期完成的 Vx 语言对比调研（[`docs/research/README.md`](../../research/README.md)、[`docs/research/vx_language_survey.md`](../../research/vx_language_survey.md)）与整体协同设计首稿 [`docs/design/tools/formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) 落盘。
2. **对照附录 A 独立评审（`a18ab0ab`，`claude-code`）完成 `v2` 全量修订**：
   - **治理定位与三向分诊（关闭 `M1`、`M2`、`M3`、`N3`）**：重申语言规范为唯一真值源，将 `formal/vectors/*.json` 修正定位为“派生预言机（Derived Oracle）”；新增 §3.3 三向分诊与仲裁协议、形式化台账 `docs/ledger/formal.md`（`FMxx`）及移出 `vectors/` 的双向棘轮豁免表 `compiler/tools/formal_diff.gaps.json`（支持 `compiler_lags` 与 `formal_lags` 双向解耦，联动 `spec_change_sop.md`）；新增拍板项 **Q6**（治理定位升格）与 **Q7**（分诊与双向豁免协议）。
   - **桥接可行性与三态对齐（关闭 `M4`、`M5`、`N1`）**：对照 `predicates.ts` 真实返回签名拆分 8 项 `triPredicates`（`"yes" | "no" | "deferred"`）与 5 项 `boolPredicates`；明确 `renderJennyType` 与 TS 固定夹具头的轻型桥接可信基（Bridge TCB）边界，修正 `#print axioms` 不当表述；在阶段 A 最前端新增 **`A0` 小型可行性验证探针**（10 个代表性 `STy` 实测），并将全部未实测数字统一标为“目标值（待实测）”。
   - **TLA+ 轨迹桥与 `GcCycleAudit` 实质定理重构（关闭 `M6`、`M7`、`N9`）**：修正架构图，明确 `E42` 专职静态向量、`gc_*.json` 归 `tests/runtime/`（`E18`）消费，补齐有限见证/边界轨迹选取、动作映射与公开观测量三约束，删去“严格同构”过度声称；将 `GcCycleAudit.lean` 重构为异构多域图（含 `UniqueBox` 与 `Live/Deferred HandleSlot`）步进维护与 `traceStep` 追踪分离的两步非平凡定理；在 **Q3/Q4** 明写原 `F4`/`F5` 全栈 Lean 计划与 `T-20261111-formal-f4-f5.md` 作废并设停止标记例外。
   - **工具链与门禁细节打磨（关闭 `N2`、`N4`、`N5`、`N6`、`N7`、`N8`、`N10`、`N11`）**：检查项改名 `X1`–`X6` 避撞名；统一 `formal_check.ts check | sync` 子命令并删去无用 `vectors` 模式；取消 `run_tlc.py` 改由纯 Node 驱动 TLC 消除额外 Python 依赖；`X1`/`X4` 补齐 `native_decide` / `Lean.ofReduceBool` 拦截与非 `private` `theorem` 自动全覆盖核对；明确钩子逻辑位于 `preflight.ts` `hookPreCommit()` 且 `ACCEPTING` 在快进态直接复用 `PREFLIGHT` 报告不重复构建；修正两处引用表述并补建本任务日志。
   - 原文保留附录 A 评审正文一字未改，逐行回填 18 项“处置”列。

## 提交

- `cca79a64`：`[agy-design] docs(plan): 起草形式化验证线与主线开发管线协同整体设计及 Vx 调研基线——双轨分层、E42 冻结真值向量活合同、四大管线触点与 Wave 2 GC 排期（Q1–Q5 待拍板）`
- `1492a7da`：`[agy-design] docs(plan): 修订形式化与主线管线协同设计 v2——落实附录 A 全部 M1–M7 / N1–N11 评审意见（派生预言机定位、三向分诊与双向豁免、三态对齐与 A0 探针、纯 Node X1–X6、异构图定理重构，Q1–Q7 待拍板）`

## 验证

- 全文相对链接静态核验：`formal_pipeline_integration_design.md` 与本任务日志全部相对链接目标文件均存在（`missing=[]`）。
- 附录 A 原文完整性核验：除“处置”列回填外，评审标题、引言、M1–M7 与 N1–N11 问题描述/依据/建议及 A.3 原文零改动。
- 钩子校验：`node tools/preflight.ts --hook pre-commit` 与 `--hook commit-msg` 退出码 `0`。

## 没做 / 交接

- 当前为纯设计修订阶段，尚未创建 `compiler/tools/formal_diff.ts`、`tools/formal_check.ts` 或 `docs/ledger/formal.md`。
- 下一步：可交独立评审线做 `v2` 定点复核，或由用户直接审阅拍板 [`formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) §7 的 **Q1–Q7** 后启动 **`A0` 可行性验证探针**。
