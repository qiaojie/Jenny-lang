# T-20261127-formal-pipeline-design：形式化验证线与主线开发管线协同整体设计（起草、三轮评审收口与 `Q1`–`Q7` 拍板）

- **Agent：** agy-design
- **状态：** ✅ 已完成（`v4` 复核收敛通过，用户拍板 `Q1`–`Q7` 落锤）
- **来源：** 用户指令（`formal` 分支合并入 `develop` 后，设计形式化验证线融入主线开发管线的整体方案，经三轮独立评审/复核收敛后拍板）
- **分支和起点：** `develop`，`03545198`（拍板定稿起点 `6e49ff42`）

## 做了什么

1. **首版起草与调研基线入库（`cca79a64`）**：
   - 将前期完成的 Vx 语言对比调研（[`docs/research/README.md`](../../research/README.md)、[`docs/research/vx_language_survey.md`](../../research/vx_language_survey.md)）与整体协同设计首稿 [`docs/design/tools/formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) 落盘。
2. **对照附录 A 独立评审（`a18ab0ab`，`claude-code`）完成 `v2` 全量修订**：
   - **治理定位与三向分诊（关闭 `M1`、`M2`、`M3`、`N3`）**：重申语言规范为唯一真值源，将 `formal/vectors/*.json` 修正定位为“派生预言机（Derived Oracle）”；新增 §3.3 三向分诊与仲裁协议、形式化台账 `docs/ledger/formal.md`（`FMxx`）及移出 `vectors/` 的双向棘轮豁免表 `compiler/tools/formal_diff.gaps.json`（支持 `compiler_lags` 与 `formal_lags` 双向解耦，联动 `spec_change_sop.md`）；新增拍板项 **Q6**（治理定位升格）与 **Q7**（分诊与双向豁免协议）。
   - **桥接可行性与三态对齐（关闭 `M4`、`M5`、`N1`）**：对照 `predicates.ts` 真实返回签名拆分 8 项 `triPredicates`（`"yes" | "no" | "deferred"`）与 5 项 `boolPredicates`；明确 `renderJennyType` 与 TS 固定夹具头的轻型桥接可信基（Bridge TCB）边界，修正 `#print axioms` 不当表述；在阶段 A 最前端新增 **`A0` 小型可行性验证探针**（10 个代表性 `STy` 实测），并将全部未实测数字统一标为“目标值（待实测）”。
   - **TLA+ 轨迹桥与 `GcCycleAudit` 实质定理重构（关闭 `M6`、`M7`、`N9`）**：修正架构图，明确 `E42` 专职静态向量、`gc_*.json` 归 `tests/runtime/`（`E18`）消费，补齐有限见证/边界轨迹选取、动作映射与公开观测量三约束，删去“严格同构”过度声称；将 `GcCycleAudit.lean` 重构为异构多域图（含 `UniqueBox` 与 `Live/Deferred HandleSlot`）步进维护与 `traceStep` 追踪分离的两步非平凡定理；在 **Q3/Q4** 明写原 `F4`/`F5` 全栈 Lean 计划与 `T-20261111-formal-f4-f5.md` 作废并设停止标记例外。
   - **工具链与门禁细节打磨（关闭 `N2`、`N4`、`N5`、`N6`、`N7`、`N8`、`N10`、`N11`）**：检查项改名 `X1`–`X6` 避撞名；统一 `formal_check.ts check | sync` 子命令并删去无用 `vectors` 模式；取消 `run_tlc.py` 改由纯 Node 驱动 TLC 消除额外 Python 依赖；`X1`/`X4` 补齐 `native_decide` / `Lean.ofReduceBool` 拦截与非 `private` `theorem` 自动全覆盖核对；明确钩子逻辑位于 `preflight.ts` `hookPreCommit()` 且 `ACCEPTING` 在快进态直接复用 `PREFLIGHT` 报告不重复构建；修正两处引用表述并补建本任务日志。
   - 原文保留附录 A 评审正文一字未改，逐行回填 18 项“处置”列。
3. **对照附录 A.4 定点复核（`78ab9688`，确认 17 项关闭，新提 `R1`–`R6`）完成 `v3` 收口**：
   - **彻底关闭 `M4` / `R1` / `R2`**：核实 `predicates.ts:776–831` 全部 13 项函数均返回三态 `PredAnswer`，删去错误的 `boolPredicates` 分栏，统一为 15 个确定性三态槽（含 `nonView`/`boxable` 的 `strictParams = false | true` 双口径）；放弃有限基例采样 `evalTri`，改在 `Predicates.lean` 直接定义结构化 Kleene 三态 `Pred3` 与 5 态存储格 `Storage5`，并补证 `pred3_ground_exact` 与 `pred3_subst_sound` 两条健全性定理纳入 `X4` 审计。
   - **补齐门禁、独立验收前置、持久化与并行排期（关闭 `R3`–`R6`）**：`E42` 摘要固定输出 `formal_lags` 计数并在 `A2` 写入 `acceptance_sop.md` §7 波次出口清零门槛（`R3`）；把 `df987bba`（`F1` 规范同步）通过独立验收列为 `A1` 合入前置条件（`R4`，铁律 6）；补齐 `store.ts` 跨重启持久化 `lastPreflightFormal` 及提交号比对复用机制（`R5`）；将 **Q5** 与 §6 改为 **A 线与 `B1`（`GcRcGuard.tla`）双线并行**，确保抢在 `S2.5` 第 0 步前交付不变量与轨迹（`R6`）。
   - 原文保留附录 A.4 正文一字未改，逐行回填 `R1`–`R6` 处置列。
4. **对照附录 A.5 二次复核（`4eff98c5`，确认 `R1`、`R3`–`R6` 关闭，合并提出 `R7` 并附 A.5.1 15 槽实测脚本）完成 `v4` 收口**：
   - 在 §3.1.1 建立 **15 槽开类型极性合同表**（`must` 8 槽、`may` 1 槽、`exact3` 6 槽，按规范职责定极性，并记录 A.5.1 照出的 `Vec<T>` `isView` 差异归 `A0` 走 §3.3 分诊）；
   - 将代入健全性定理按极性拆为 `slot3_ground_exact` + `must_slot_subst_sound` / `may_slot_subst_sound` / `exact3_slot_subst_sound`；
   - JSON 示例替换为 A.5.1 已实测一致的 `heap T`，把“15 槽 × 开类型极性合同与编译器实测对账表”纳入 `A0` 首要交付物，并原文保留附录 A.5 回填 `R7` 处置列。
5. **附录 A.6 定点复核通过（`6e49ff42`）与用户拍板 `Q1`–`Q7` 定稿**：
   - 用户确认 `Q1`–`Q7` 全部落锤：其中 `Q1`/`Q3` 采用免 JVM 原生二进制 `tlc`（远端 Linux 主机）与本地 `java -cp tla2tools.jar`（本地开发机）双后端自动探测，`Q5` 明确在 `S2.4` 开工前先行实测跑通形式化全流程；
   - 回填附录 A.6 的 `R8` 处置列（`predicateCases` 仅收良构类型，不良构形态归 `matrixCases`），将设计文档状态升格为 `✅ 已拍板`。

## 提交

- `cca79a64`：`[agy-design] docs(plan): 起草形式化验证线与主线开发管线协同整体设计及 Vx 调研基线——双轨分层、E42 冻结真值向量活合同、四大管线触点与 Wave 2 GC 排期（Q1–Q5 待拍板）`
- `1492a7da`：`[agy-design] docs(plan): 修订形式化与主线管线协同设计 v2——落实附录 A 全部 M1–M7 / N1–N11 评审意见（派生预言机定位、三向分诊与双向豁免、三态对齐与 A0 探针、纯 Node X1–X6、异构图定理重构，Q1–Q7 待拍板）`
- `3944ad29`：`[agy-design] docs(plan): 修订形式化与主线管线协同设计 v3——落实附录 A.4 复核项 R1–R6（15 三态槽与结构化 Pred3/Storage5 定理、波次出口 formal_lags 门禁、df987bba 独立验收前置、store 持久化复用、A 线与 B1 并行）`
- `3a6fa229`：`[agy-design] docs(plan): 修订形式化与主线管线协同设计 v4——落实附录 A.5 复核项 R7（15 槽开类型极性合同 must/may/exact3、分极性代入健全性定理、heap T 实测示例与 Vec<T> 分诊入 A0）`
- `6e181e53`：`[agy-design] docs(plan): 形式化与主线管线协同设计 Q1–Q7 拍板定稿——确立 TLC 双后端自动探测与 S2.4 前形式化先行跑通全流程；回填 R8 处置列`

## 验证

- 全文相对链接静态核验：`formal_pipeline_integration_design.md`（67 处链接）与本任务日志全部相对链接目标文件均存在（`missing=[]`）。
- 附录 A～A.6 原文完整性核验：除“处置”列回填外，全部评审/复核原文零改动。
- 只读 `A0` 可行性与耗时预验证实测（`develop` @ `6e49ff42`）：进程内 420 行谓词（6,300 次槽查询）耗时 `31.7 ms`；260 次内存态 `checkModule(..., allowVnext=true)` 耗时 `285.6 ms`；确认良构 `<T: NonView> Vec<T>` 15 槽与 `Predicates.lean` 100% 吻合（`R8` 闭合），并照出 `arena(mut) V`（`V` 含视图字段）在编译器报 `E0327` vs `Predicates.lean` 判 `E0203` 供 `df987bba` 验收 / `A1` 按 §3.3 分诊。
- 钩子校验：`node tools/preflight.ts --hook pre-commit` 与 `--hook commit-msg` 退出码 `0`。

## 没做 / 交接

- 设计已拍板闭环；具体工具与模型实现（`df987bba` 独立验收、`A1`、`A2`、`B1` `GcRcGuard.tla`）按拍板结论在 `S2.4` 开工前拆单落地。
