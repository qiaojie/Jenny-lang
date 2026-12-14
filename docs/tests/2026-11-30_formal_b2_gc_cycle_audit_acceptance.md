# T-20261130-formal-b2-gc-cycle-audit 独立验收报告（B2：`GcCycleAudit.lean` 三定理与向量导出）

- **验收线：** `claude-acceptance`（编排模式 `ACCEPTING`，批次 `B-20261130-formal-b2-gc-cycle-audit`）
- **验收对象：** `014c2004`（实现提交 `bd735911` + 文档收口 `9a50f726` + 编排器 `plan.md` 同步两笔），相对 merge-base `d8ddda6e`，改动 17 个文件
- **交接单：** [`T-20261130-formal-b2-gc-cycle-audit.md`](../handoff/T-20261130-formal-b2-gc-cycle-audit.md)；**任务日志：** [`docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md`](../log/tasks/T-20261130-formal-b2-gc-cycle-audit.md)
- **结论：** **退回返工**（三条定理与模型本身合格；派生向量 `gc_cycle_audit_cases.json` 的 Schema 与选例未按第 0 步已确认方案交付，属未经请示缩小范围，另有判定标签与对照表文字不一致，返工面限于向量导出与文档）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 42/42 通过（复用 `PREFLIGHT` 同树 `e1524cdc`；`E16x` 本次实跑 2795 条 × 6 遍差异 0）；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)` |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（未触及 `compiler/`） |
| `impact_scan` | 可比 6777 个文件，预测外变化 0 处 |
| 新种子 `fuzz` | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check --mode lean` | `X1`–`X5` 全 ✅（复用 `PREFLIGHT` 同提交） |

## 2. 验收线补充实测（`/tmp` 导出副本，`git archive 014c2004 formal`）

| 项目 | 实测 |
| :--- | :--- |
| 冷构建 `lake build` | 23 jobs 成功，墙钟 158 s |
| `lake exe jenny_proto` | `F0 17/17 AND F1 103/103 F2 29/29 B2 20/20 PROBES PASSED` |
| `--dump-gc-cycle-cases` 与入库向量 | `cmp` 逐字节一致；14,678 字节、20 条用例 |
| 未知参数 | `--bogus` 退出码 1，提示含三种合法用法 |
| `preflight_hooks_tickets_test.ts`（`JENNY_PHT_ONLY=u,6,12`，待验树） | 63 通过 / 2 失败；`case12` 全部通过；2 条失败均在 `case6` |
| 同一测试 `JENNY_PHT_ONLY=6`（merge-base 基线副本） | 同样 2 条 `case6` 失败，判为基线既有，见 §7 新登记 `D328` |

> 注：编排环境通过 `GIT_CONFIG_*` 环境变量把 `core.hooksPath` 强制指向验收 worktree 的钩子，`preflight_hooks_tickets_test.ts` 的临时迷你仓库首笔提交会被验收写入规则拒绝；上表两次运行都先 `env -u GIT_CONFIG_COUNT -u GIT_CONFIG_KEY_0 -u GIT_CONFIG_VALUE_0` 再跑（见“流程摩擦”）。

实施方自报数字核对：`X3` 探针计数、向量字节数与用例数、`case12` 全过、`case6` 属基线既有，均与验收线实测一致。`X4` 222 条与 `lake build` 197.1 s 采用主控 `PREFLIGHT` 事实，未独立重跑。

## 3. 规约忠实度审阅（交接单“验收线核查要点”）

| 核查点 | 结论 | 依据 |
| :--- | :--- | :--- |
| 持有位置清单对齐 next/03 §2.2 | ✅ | `totalInDeg` = 影子槽 + 活栈复合 + 未 `DEAD` 对象字段 + 活盒字段 + 非 `free` 句柄载荷，五类齐全；`removeEdgeFromLoc` / `addEdgeToLoc` 对五类位置统一处理 |
| `Deferred` 表项进根 | ✅ | `isHandleRootB` 对 `.live` / `.deferred` 都返回真（`TraceCfg.full`），与 next/03 §3.2 第 5 类（第 223 行“含 `Live` 与 `Deferred`”）一致；`internalInDeg` 把句柄载荷与句柄所属盒一律算外部边，符合第 0 步确认项 1 |
| `rcField` 是步进维护的状态 | ✅ | `GcObj.rcField` 为结构字段；`Step` 各构造器只经 `incRc` / `decRc` / 初值 1 改动；`detachWhiteEdges` 对存活对象减去被拆的 W→u 边数（逐边减计之和，不是按入度重算）；撤回变异 V4 证实 ① 依赖局部增量 |
| ② 的前提 `M' ⊆ Reach` 是否真被使用 | ✅ | `audit_equation_of_heapInv` 的 ⇐ 方向经 `externalInDeg_eq_zero_of_unreach … hSub …` 使用；另有 `counterexample_overmark_breaks_audit_iff` 证明去掉前提后等价破裂 |
| 把 ① 的 `rcField` 换成入度时 ② 是否退化 | ✅ 不退化 | ② 右侧是 `ReachableUnder` 归纳可达性，⇒ 方向需对路径归纳找首个落入 U' 的节点；撤回变异 V1 / V2 也会打断 ② 的证明 |
| 清扫只有一份定义 | ✅ | `Step.fallbackSweep` 与 `runHookStep` 都调用 `doFallbackSweep`；必要性反例只是守卫不成立 |
| 钩子触发点守卫由证明给出 | ✅ | `runScopeVars_sound` 对计划归纳，在每个钩子点从 `HeapInv ∧ AllLiveRooted ∧ DestroyQueueEmpty` 推出可走 `Step.fallbackSweep`，没有把守卫当前提 |
| 6 条反例带 `ReachableState` 见证 | ✅ | `scopeBulkWitness_reachable`、`scopeSingleCompWitness_reachable`、`deferredHandleWitness_reachable`、`boxPenetrationWitness_reachable`、`unreachableTwoCycle_reachable`，均由 `Step` 从空堆构造 |
| 向量与 `--dump-gc-cycle-cases` 逐字节一致 | ✅ | §2 实测 |
| 向量只含公开可观测量 | ⚠️ 无 `jrt` 私有字段，但**缺失必需字段**，见 §5 R1 | — |
| 只改向量时第 9 项运行 `X5` | ✅ | `classifyFormalPaths` 按 `LEAN_VECTOR_EXPORTS` 相对路径归组，`case12` 的 `12a` / `12b` / `12d` 实测通过 |

## 4. 撤回变异（6 刀，每刀只动一处，`/tmp` 副本，脚本见 [`withdraw_mutations.py`](../design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/withdraw_mutations.py)）

| 刀 | 改动 | `lake build JennyCore.GcCycleAudit` | 失败落点（节选） |
| :-: | :--- | :--- | :--- |
| V1 | `isHandleRootB`：`.deferred => false`（去掉 `Deferred` 追踪；不同于实施方 M3 改 `TraceCfg.full` 默认值） | 退出码 1，7 处错误 | `externalInDeg_eq_zero_of_unreach`（② 主证明）、`missed_deferred_handle_implies_strict_imbalance`、`counterexample_omit_deferred_handle_imbalance`、`gcCycleProbes_ok` |
| V2 | `boxDirectToGcB`：只对 `GcObj` 宿主不穿盒（漏穿 `gc → heap → gc`；不同于 M4 全关） | 退出码 1，7 处错误 | `directRootB_mono_full`、`externalInDeg_eq_zero_of_unreach`、`externalInDeg_pos_of_gcStep`、`missed_box_penetration_implies_strict_imbalance` |
| V3 | `runScopeExit .dropThenUnroot` 改走整体先摘根 | 退出码 1，5 处错误 | `unroot_after_drop_sound`、`…necessary_bulk`、`…necessary_single`、`gcCycleProbes_ok` |
| V4 | `Step.drainHandleGcEdge` 去掉 `decRc`（句柄载荷释放漏减计） | 退出码 1，3 处错误 | `step_preserves_heapInv`（定理 ① 归纳） |
| V5 | `runScopeVar` 复合局部在 `dropThenUnroot` 下也先摘根 | 退出码 1，2 处错误 | `runScopeVars_sound`（③ 充分性）、`unroot_after_drop_necessary_single` |
| V6 | `whiteDisjointFromStackHeld` 恒真（关掉不提前漂白检查） | 退出码 1，5 处错误 | `unroot_after_drop_necessary_bulk` / `_single`、`gcCycleProbes_ok` |

6/6 全部变红，失败落点与被撤回的逻辑对应。定理与探针确实锁住了 `Deferred` 进根、盒穿透、局部减计和出口次序。

## 5. 退回原因（必改项）

### R1　向量缺少交接单要求的输入字段，下游无法消费（未经请示缩小范围）

- **要求：** 交接单 §2 第 4 条：向量须含“**节点与边、根集合、审计器变体**（完整、漏某根、漏 `Deferred`、漏盒），以及每个对象的期望标记结果、平衡与否、整体判定”。第 0 步设计卡 §0.6 据此给出 `graph`（`gcObjs` 含 `rc` 与 `gcEdges`、`uniqueBoxes` 含 `owner`、`handleSlots` 含 `state` / `owner`、`shadowRoots`、`compositeRoots`）、`auditorVariant` 和逐对象 `objects[{id, marked, rc, internalInDeg, balanced}]`，已在第 0 步核对中确认。
- **实际：** 入库 JSON 每条用例只有 `gcObjCount` / `boxCount` / `handleCount` / `shadowSlotCount` / `stackCompCount` 五个计数，以及 `markedIds`、`unmarkedLiveIds`、`imbalancedIds` 等结果字段。没有任何边、根、句柄状态、盒宿主，也没有审计器变体；变体只体现在 `category` 字符串和英文描述里。
- **后果：** `S2.6` 实施单的 `jrt` 测试（`E18`）读这份向量时，无法重建堆图，也不知道该用哪种审计器。“设计卡 C.4 说明向量如何被 `tests/runtime/` 消费”这一服务目标落空。任务日志与交接汇总都没有说明这处偏离（铁律 8）。

### R2　选例偏离第 0 步确认清单，跨界句柄环未覆盖

- **要求：** 交接单 §2 第 4 条的最低覆盖面含“`gc → handle(own)` 载荷 `→ gc`（`Live` 与 `Deferred` 各一）”。第 0 步确认项 4 据此确认：`GCA-11`（`gc0` 持 `Live h0`、`h0 → gc0`）与 `GCA-12`（`Deferred`）在完整审计器下判 `ALL_REACHABLE`，对应漏扫变体判 `AUDIT_IMBALANCE_DETECTED`。
- **实际：** 20 条用例重新编排后，next/03 §13.3 的跨界强环 `gc0 → h0(Live) → gc0` 不再出现。`GCA-10` 只是 `gc0 → h0(Live) → gc1`，没有回边；`GCA-09` / `GCA-13` 只是孤立 `Deferred` 表项钉住 `gc0`，`gc0` 不在环上。设计卡里的 `omit_all_handles`（原 `GCA-17`）、整环多标掩盖泄漏（原 `GCA-20`，`OVERMARK_MASKED_CYCLE`）、复合根重边（原 `GCA-06`）、`Deferred` 经盒可达（原 `GCA-13`）也都被删掉，且没有记录理由。

### R3　判定标签三处不一致，与第 0 步确认项 4 不符

- `GcCycleAudit.lean` 卷首注释第 6 条写的是 `AUDIT_IMBALANCE_DETECTED` / `OVERMARK_MASKED_CYCLE` / `ALL_REACHABLE` / `UNREACHABLE_CYCLE_CLEAN`，先判 `allBalanced`。
- `classifyVerdict` 代码、`formal/README.md` 第 103–110 行与 JSON `verdictRules` 用的却是 `OVERMARK_UNSOUND` / `IMBALANCE_ERROR` / `NO_UNREACHABLE_CYCLE` / `UNREACHABLE_CYCLE_CLEAN`，先判 `allMarkedReachable`。
- 第 0 步确认项 4 要求判定表写成 `(allBalanced, unreachableClean, uEmpty)` 的纯函数，并写进卷首注释与 README。实现多了一个输入 `allMarkedReachable`，这本身可以接受（能区分多标），但改名和改输入要在日志里说明；卷首注释与代码不一致必须改。

### R4　任务日志与交接汇总里的用例对照表与实际向量对不上

- 任务日志 §1.1 确认项 4 一行写“`GCA-11` / `GCA-12` 在 `full` 下为 `ALL_REACHABLE`，`GCA-16` / `GCA-17` 在漏扫下为 `AUDIT_IMBALANCE_DETECTED`”。实际 `GCA-11` / `GCA-12` 是漏根故障（`IMBALANCE_ERROR`），`GCA-17` 是 `OVERMARK_UNSOUND`。
- §1.3 的“四项审计 ↔ 定理 / 向量”对照表是交接单指定给 `S2.6` 设计卡 C.4 直接引用的表，用例号也全部错位：漏根列成 `GCA-14`–`17`（实际是 `GCA-11`–`13`），悬根列成 `GCA-19` / `20`（实际是作用域出口故障用例），漏追踪正例列成 `GCA-07`–`13`（其中 11–13 是故障注入）。按原样引用会误导下游。

### R5　向量状态没有机器核对，与设计卡 FC3 承诺不符

- 设计卡 §0.8 FC3 写明：“每条导出用例均经合法 `Step` 序列构造（禁止手填 `rc` 绕过步进守恒）”。
- 实际 `selfLoopUnreachState`、`gcBoxGcCycleState`、`nestedBoxCycleState`、`rootedTwoCycleState`、`compBoxCycleState`、`mixedHeapWtoMState`、`whiteOwnedLiveHandleState`、`liveHandleBoxState`、`gcOwnedBoxBridgeState` 共 9 个私有状态是手填 `rcField` 的，没有 `ReachableState` 证明，也没有可判定的 `HeapInv` 检查。验收线逐个人工核对，`rcField` 都等于五类入度，暂未发现错值，但这一点没有机器锁定。

## 6. 修法性质判定

| 改动 | 判定 | 说明 |
| :--- | :--- | :--- |
| `GcCycleAudit.lean` 三定理与模型 | **根本** | 规则唯一定义在 `Step` / `doFallbackSweep` / `runScopeExit`；无平行清扫逻辑；6/6 撤回变异被击杀 |
| `tools/lib/formal_vectors.ts` 单一真值源与 `classifyFormalPaths` 按登记表归组 | **根本** | 去掉 `gc_` 前缀特判，改为以 `LEAN_VECTOR_EXPORTS` 为唯一依据；`formal_check.ts` 原样再导出 |
| `gc_cycle_audit_cases.json` 导出 | **不合格（待返工）** | 见 R1–R5 |

`patch_census`：未触及 `compiler/`，不适用。本单无 `TEMP(` 新增。

## 7. 需留意事项（告知）

1. **新登记 [`D328`](../ledger/compiler.md#d328)（基线既有，与本单无关）：** `tools/tests/preflight_hooks_tickets_test.ts` `case6` 的注入锚点 `INJECT_ANCHOR` 还是旧签名 `checkFile(file: string, allowVnext: boolean)`。`compiler/src/check_file.ts:444` 已改成带 `gcOpts?: GcPolicyOptions`，替换因此成了空操作，2 条 `impact_scan` 预测外断言失败。merge-base 基线副本 `JENNY_PHT_ONLY=6` 同样 2 条失败，与本单根因独立，不计入 `soundness_defects`。
2. **定理 ③ 出口计划的覆盖面：** `ScopeExitPlan` 只建模影子槽变量、非 `gc` 资源钩子，以及复合局部的 `gc` 字段与钩子字段。复合局部里的 `heap B` 盒字段和 `handle(own)` 主柄字段没有对应的出口动作：`finishCompIfEmpty` 遇到活子盒或活子句柄时让复合保持存活、保持入根。这是保守处理，不影响充分性结论，但 `S2.6` 合成析构若要引用 ③，需要知道这两类字段的“先析构后摘根”没有被这条定理直接覆盖。
3. **规模：** 交接单目标约 350–500 行（标注待实测），实测 7,258 行。主要是 `HeapInv` 逐动作保持证明，属证明工作量，不是重复定义。
4. **`S2.6` 合成析构契约**（已释放 `gc` 字段槽须立即对 `trace_fn` 不可见）与 `rcField : Nat` 不建模 `u32` 上限两条，实施方已在卷首与交接汇总写明，验收线核对无误。

## 8. 流程摩擦

1. 编排器用 `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_0` / `GIT_CONFIG_VALUE_0` 把 `core.hooksPath` 强制指向验收 worktree 的钩子。这个设置会传进 `preflight_hooks_tickets_test.ts` 新建的临时迷你仓库，导致首笔提交被验收写入规则拒绝（拒提 `docs/design/archive/**` 等），测试直接抛异常。验收线 `env -u` 去掉这三个变量后重跑才能复核；SOP 和提示词都没有提到这一点。

## 9. 返工清单（交实施线）

1. **R1：** `AuditVectorEval` / `formatAuditVectorJson` 按第 0 步 §0.6 补齐输入：`graph`（每个 `GcObj` 的逻辑 id、`rc`、`gcEdges`；每个盒的 `owner{kind,id}` 与 `gcEdges`；每个非 `free` 句柄的 `state`、`owner`、`gcEdges`；带 `rooted` 的影子根与栈复合根）、`auditorVariant`（`full` / `omit_shadow_root` / `omit_composite_root` / `omit_deferred_handles` / `omit_all_handles` / `omit_box_penetration` / `overmark{extraMarked}`）和逐对象 `objects[{id, marked, rc, internalInDeg, balanced}]`，全部由 Lean 同源函数现场算出。作用域出口用例另需导出 `exitPlan`。重新 `sync` 后同批提交。
2. **R2：** 补回 next/03 §13.3 跨界环：`gc0` 持 `Live h0` 且 `h0 → gc0`，`Deferred` 变体同理，`full` 下应全标记。补回 `omit_all_handles`、整环多标掩盖泄漏、复合根重边、`Deferred` 经盒可达四类。删掉或合并的用例要在任务日志逐条说明理由。
3. **R3：** 统一卷首注释、`classifyVerdict`、`formal/README.md`、JSON `verdictRules` 的标签名与判定顺序；与确认项 4 不同的地方（新增 `allMarkedReachable` 输入、改名）在任务日志写明理由。
4. **R4：** 按实际用例号重写任务日志 §1.1 确认项 4 一行和 §1.3 的 C.4 对照表，交接汇总同步。
5. **R5：** 给 9 个向量私有状态补 `ReachableState` 证明；或者至少在 `gcCycleProbes` 里加一个可判定的 `RcConserved` / `EdgesWellFormed` 检查覆盖全部 20 个状态，任一不守恒即探针失败。
6. 返工后重跑 `formal_check check --mode lean`，在日志里写明新的向量字节数与用例数。
