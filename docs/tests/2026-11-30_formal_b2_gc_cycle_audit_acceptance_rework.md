# T-20261130-formal-b2-gc-cycle-audit 返工复核报告（B2：`GcCycleAudit.lean` 三定理与向量导出）

- **验收线：** `claude-acceptance`（编排模式 `ACCEPTING`，返工复核第 1 轮）
- **验收对象：** `e547b15d`（返工实现提交 `04af848f` + 文档收口 `616c0439` + 编排器 `plan.md` 同步两笔），相对 merge-base `d8ddda6e` 共改动 20 个文件
- **首轮报告：** [`2026-11-30_formal_b2_gc_cycle_audit_acceptance.md`](./2026-11-30_formal_b2_gc_cycle_audit_acceptance.md)（退回返工，R1–R5）
- **结论：** **已验收**。R1–R5 全部落实，三条定理保持零改动，没有发现新问题。基线既有的 `D328` 仍开放，见 §6。

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 42/42 通过（复用 `PREFLIGHT` 同树 `fca8f91e`；`E16x` 本次实跑 2795 条 × 6 遍差异 0）；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)` |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（未触及 `compiler/`） |
| `impact_scan` | 可比 6777 个文件，预测外变化 0 处 |
| 新种子 `fuzz` | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check --mode lean` | `X1`–`X5` 全 ✅（复用 `PREFLIGHT` 同提交 `fca8f91e`） |

## 2. 验收线补充实测（`/tmp` 导出副本，`git archive e547b15d formal`）

| 项目 | 实测 |
| :--- | :--- |
| 冷构建 `lake build` | 成功，墙钟 171 s |
| `lake exe jenny_proto` | `F0 17/17 AND F1 103/103 F2 29/29 B2 24/24 PROBES PASSED` |
| `--dump-gc-cycle-cases` 与入库向量 | `cmp` 逐字节一致；30,326 字节、24 条用例 |
| 改动面 | 相对首轮 `014c2004`，`GcCycleAudit.lean` 只改了卷首第 6 条注释（第 33–43 行）和 §10 向量节（第 6892 行以后）。三条定理、`Step`、`doFallbackSweep`、`runScopeExit` 均未改动；`audit_axioms.lean` 只增登 `all_vector_states_reachable` 一条 |

实施方自报数字核对：`B2 24/24`、30,326 字节、24 条用例与验收线实测一致；`X4` 223 条采用主控 `PREFLIGHT` 事实。

## 3. R1–R5 逐条复核

| 项 | 首轮问题 | 复核结论 | 依据 |
| :-: | :--- | :--- | :--- |
| R1 | 向量缺图、根、审计器变体和逐对象观测量 | ✅ 已修 | 每条用例都有 `graph`（`gcObjs` / `uniqueBoxes` / `handleSlots` / `shadowRoots` / `compositeRoots`，全部使用逻辑名）、`auditorVariant`（7 种，带 `targetId` / `extraMarked`）、`exitOrder` 与结构化 `exitPlan`，以及 `expected.objects[{id, marked, rc, internalInDeg, balanced}]`。`AuditorVariant` 同时驱动 `evalMarkFn` 和导出，没有两套逻辑。**留出探针 [`vector_oracle.py`](../design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/vector_oracle.py)**：不读 Lean，只用 JSON 的 `graph` + `auditorVariant` 独立重算 rc 守恒、标记集和逐对象观测量，24 条用例 0 处不一致；删掉 `GCA-12` 的 `Deferred` 表项后报 2 处不一致，说明探针有效。可以确认下游能据此重建场景 |
| R2 | 跨界句柄环等用例缺失 | ✅ 已修 | `GCA-11`：`gc0` 持 `Live h0`，`h0 → gc0`，判 `ALL_REACHABLE`。`GCA-12`：`Deferred h0 → gc0 ↔ gc1`，判 `ALL_REACHABLE`。`GCA-13`：`Deferred` 经盒可达。`GCA-06`：复合根重边，`gc0` 的 rc 为 2。`GCA-17`：`omit_all_handles`。`GCA-20`：整环多标，判 `OVERMARK_MASKED_CYCLE`。`GCA-01`–`GCA-20` 与第 0 步 §0.6 逐号对应，另有出口三序 `GCA-21`–`23` 和白对象所属句柄 `GCA-24`。首轮删并的用例在任务日志 §2.1 第 2 条逐条写明了理由 |
| R3 | 判定标签三处不一致 | ✅ 已修 | 卷首第 6 条、`classifyVerdict`、`formal/README.md` §3.1、JSON `verdictRules` 四处统一为 `AUDIT_IMBALANCE_DETECTED` / `OVERMARK_MASKED_CYCLE` / `ALL_REACHABLE` / `UNREACHABLE_CYCLE_CLEAN`，优先级相同。新增第 4 个输入 `allMarkedReachable` 的理由已写入日志：没有它，整环多标与真正全可达在 `(allBalanced, unreachableClean, uEmpty)` 上取值相同、无法区分。验收线认可这一理由 |
| R4 | C.4 对照表用例号错位 | ✅ 已修 | 任务日志 §1.1 确认项 4 与 §1.3 C.4 表已按实际 24 条重写，与向量中的 `category` / `auditorVariant` 逐一对得上 |
| R5 | 9 个手填 `rcField` 状态 | ✅ 已修 | 改由 `BuildOp` → `execBuildOp` → `runBuildOps` 从空堆构造。`execBuildOp_step` 证明每个 `BuildOp` 都对应一个 `Step`。新增公开定理 `all_vector_states_reachable` 覆盖 24 个状态，每个分支都要求 `runBuildOps … = some s` 由 `rfl` 成立，因此构造失败不会悄悄退回空堆。`gcCycleProbes` 还会对全部状态跑可判定的 `checkHeapInvB` / `checkAllLiveRootedB` / `checkDestroyQueueEmptyB` |

## 4. 撤回变异（9 刀，每刀只动一处，`/tmp` 副本，脚本 [`withdraw_mutations.py`](../design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/withdraw_mutations.py)）

| 刀 | 改动 | 结果 | 失败落点（节选） |
| :-: | :--- | :--- | :--- |
| V1 | `isHandleRootB` 不追踪 `Deferred` | 7 处错误 | ② 主证明 `externalInDeg_eq_zero_of_unreach`、`counterexample_omit_deferred_handle_imbalance`、`gcCycleProbes_ok` |
| V2 | `boxDirectToGcB` 不穿 `GcObj` 所属盒 | 9 处错误 | `directRootB_mono_full`、`externalInDeg_pos_of_gcStep`、`missed_box_penetration_implies_strict_imbalance`、`gcCycleProbes` |
| V3 | `dropThenUnroot` 改走整体先摘根 | 5 处错误 | `unroot_after_drop_sound`、`…necessary_bulk` / `_single`、`gcCycleProbes_ok` |
| V4 | `drainHandleGcEdge` 漏减计 | 3 处错误 | `step_preserves_heapInv`（定理 ①） |
| V5 | 复合局部在 `dropThenUnroot` 下也先摘根 | 2 处错误 | `runScopeVars_sound`、`unroot_after_drop_necessary_single` |
| V6 | 不提前漂白检查恒真 | 5 处错误 | `unroot_after_drop_necessary_bulk` / `_single`、`gcCycleProbes_ok` |
| V7（新） | 向量构造器 `copyEdge` 去掉 `incRc` | 3 处错误 | `execBuildOp_step`、`gcCycleProbes_ok` |
| V8（新） | `classifyVerdict` 前两条分支对调 | 2 处错误 | `gcCycleProbes_ok`（`GCA-19` 判定改变） |
| V9（新） | `omitDeferredHandles` 变体改用完整追踪 | 2 处错误 | `gcCycleProbes_ok`（`GCA-16` 判定改变） |

9 刀全部让 `lake build` 失败（退出码 1）。首轮 6 刀在返工后仍然全部被击杀；新增 3 刀确认返工新加的构造器、判定函数和审计器变体都被探针锁住。

## 5. 修法性质判定

| 改动 | 判定 | 说明 |
| :--- | :--- | :--- |
| `GcCycleAudit.lean` 三定理与模型 | **根本** | 首轮已判定，返工没有改动 |
| 向量导出（`AuditorVariant` 单一真值、`BuildOp` 步进构造、`all_vector_states_reachable`） | **根本** | 变体定义只有一处；向量状态由 `Step` 可达性证明锁定，不再手填 |
| `tools/lib/formal_vectors.ts` 与 `classifyFormalPaths` | **根本** | 首轮已判定，返工没有改动 |

本单无 `TEMP(` 新增，交接单没有点名台账条目或提案，因此无台账、提案状态需要收尾。

## 6. 需留意事项（告知）

1. **`D328` 仍开放**（首轮登记，基线既有，与本单无关）：`preflight_hooks_tickets_test.ts` `case6` 的注入锚点漂移，待排期。
2. **定理 ③ 的覆盖边界**（首轮已告知，实施方已写入任务日志）：复合局部里的 `heap B` 盒字段和 `handle(own)` 主柄字段没有对应的出口动作。`S2.6` 合成析构引用 ③ 时需要知道这一点。
3. **向量导出口径：** `shadowRoots` 只导出 `target` 非空的影子槽，`compositeRoots` 只导出存活的栈复合，所以构造过程中已析构的槽或复合不会出现在 `graph` 中。`S2.6` 消费方应把缺席的槽理解为“不存在”，而不是“未登记的根”。

## 7. 流程摩擦

无（首轮已报的“`GIT_CONFIG_*` 环境变量传进 `preflight_hooks_tickets_test.ts` 临时仓库”一项本轮没有再遇到，不重复上报）。
