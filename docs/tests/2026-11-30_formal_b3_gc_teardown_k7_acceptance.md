# T-20261201-formal-b3-gc-teardown-k7 独立验收报告（B3：`GcTeardownK7.tla` 域结束第 2～7 步模型、撤回变异与向量导出）

- **验收线：** claude-acceptance，2026-12-01
- **验收对象：** `4dd11ce7`（实现提交 `33bb0c18`，日志提交 `cb4cce92`；merge-base `edd5ebba`，改动 14 个文件：`formal/` 9 个，任务日志、交接单、编排器状态 5 个）
- **结论：** **退回返工**（返工清单见 §7）

## 1. 门禁事实（主控实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 43/43 通过（42 项复用 PREFLIGHT `25050c1e` 的结果，E16x 本次实跑通过，2795 条 × 6 遍，差异 0；E1–E3、E26 四个 `*-check` 零漂移；E42 `predicate 120/120, matrix 198/198`） |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（改动没有碰 `compiler/`） |
| `impact_scan` | 可比文件 6777 个，预测外变化 0 处（预测为空清单） |
| 新种子 `fuzz` | 未跑（改动没有碰 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check --mode tla`（X6） | 复用 PREFLIGHT 同提交 `25050c1e` 的结果：✅ |

## 2. 实施方数字复核（铁律 7）

在 `/tmp` 下复制 `formal/tla/`，用 JVM 后端（`tla2tools.jar`，`-workers 1 -Xmx1g`，与 `formal_check.ts` 同参数）独立重跑：

| 实施方报数 | 验收线实测 | 结论 |
| :--- | :--- | :-: |
| 基准（含 `PROPERTY`）：生成 41,606 / 去重 24,722 / 深度 57，0 违例 | 生成 41,606 / 去重 24,722 / 深度 57，`No error has been found`，耗时 8.0 s | ✅ 一致 |
| `K7-M1`～`K7-M7` 击中的不变量与反例步数（4/5/4/9/10/29/19 步） | 逐刀把锚点从 `TRUE` 改成 `FALSE` 重跑（去掉 `PROPERTY`）：依次击中 `Inv_NoRedo`、`Inv_NoDoubleDestroy`、`Inv_SecondFaultFatal`、`Inv_NoSkip`、`Inv_RcOnlyDispatch`、`Inv_RcOnlyDispatch`、`Inv_NoDoubleRelease`，反例状态数 5/6/5/10/11/30/20（即 4/5/4/9/10/29/19 步） | ✅ 一致 |
| 导出脚本严格 `tsc` 0 错误 | 同一条 `tsc --noEmit --strict --erasableSyntaxOnly …` 命令，退出码 0 | ✅ |
| 真实钩子：只暂存新向量被拒 | 在临时克隆（`--shared`，非 `-acc` 分支）里给向量追加一个空格、只暂存它，经 `tools/githooks` 真实 `git commit`：退出码 1，报“派生向量禁止直接手改：formal/vectors/gc_teardown_k7_vectors.json” | ✅ |
| 向量 16 条 / 682,282 字节，`gc_rc_guard_traces.json` 不变 | 16 条，`id` 为 `K7-V01`～`K7-V16`；`gc_rc_guard_traces.json`、`GcRcGuard*.tla/.cfg`、`export_traces.ts` 都不在改动清单里；`mutations.json` 只有追加，B1 条目未动 | ✅ |
| `regress` 43/43、`--catalog` 一致 | 与主控事实一致 | ✅ |

## 3. 规范对标核对（交接单“验收线核查要点”五处）

| 要点 | 规范条款 | 模型落点 | 核对 |
| :--- | :--- | :--- | :-: |
| 三层续点是“完成当前项再继续”，不是“跳过当前项” | next/03 §12 三层续点 | `S2_1_DropField`、`Sweep_TeardownField` 首次故障后 `fieldCursor' = f + 1`，留在当前项；独立变异 HM8（2.1 步首次故障后直接跳到提交）与 HM9（清扫首次故障后跳到下一对象）都变红 | ✅ |
| `Deferred` 在工作集里 | next/05 §2.2.1 第 2 条；next/03 §12 第 2.1 步 | `EnterS2_1` 工作集取 `Live` 与 `Deferred`；防御分支对 `Deferred` 不重复 `gen++`（独立变异 HM1 改成重复 `gen++`，7 个状态即击中 `Inv_NoDoubleDestroy`） | ✅ |
| `Destroying` 期间 guard 归还只减计数 | next/05 §2.2.1 第 3 条 | `S2_1_GuardRelease` 只改 `borrow`；K7-M2 杀伤 | ✅ |
| 第 3、4、6、7 步不可能注入用户钩子故障 | next/03 §12 | 这四步的动作没有 `injectFault` 形参，`hookExecTotal` 不变 | ✅（`Inv_NoUserCodeInSteps3467` 本质上仍在复述动作写法，见告知 5） |
| `rc_only` Debug / Release 分流 | next/03 §12 第 2.2、5 步；§13.4、§13.5 | 两档都跳过 2.2；Debug 第 5 步排除保留闭包后有残余时先报 `GC_CYCLE_LEAK_DETECTED` 再拆边、teardown；Release 第 5 步空操作 | ✅ |
| 第 5 步 `cyclic` 从第 3 步保留的复合根标记 | next/03 §12 第 3、5 步（C-26） | `S5_Dispatch` 以 `RetainedHandleRoots` 求 M；独立变异 HM2（M 改为空集）16 个状态击中 `Inv_NoDoubleRelease` | ✅ |
| 第 7 步 arena 表保留条件 | next/03 §12 第 7 步 | `retReachesArena == h2 Retained ∧ h2ReachesArena`；V12（保留表头与 arena）、V13（保留表头、释放 arena）、V01（都释放）三路都有 | ✅ |
| 先失效 W 的弱项再拆边 | next/03 §6.4 第 3 条 | 独立变异 HM3（不失效弱项）15 个状态击中 `Inv_NoDoubleRelease` | ✅ |
| **指向 W 中对象：只清槽，不维护计数** | **next/03 §6.4 第 4 条第 2 项** | `Sweep_DetachEdge` 的 `isLive` 判断写对了，但**没有任何不变量或向量锁住它**（见 §4 HM4） | ❌ 漏锁 |
| **`Drained` 之后 `get` 只得 `Invalid`** | **next/05 §2.2.1 第 6 条** | 探针写对了，但 `Inv_DrainedSafe` 只断言“不是 `UAF_BUG`”，不断言“只得 `Invalid`”（见 §4 HM5） | ⚠️ 只靠向量兜住 |

**DEAD 时机差异（第 0 步第 3 条）：** 对不变量无影响的判断成立。向量方面，`gcDead` 已按第 0 步补充只在 `sweepCleanDeadObjs` 与 `Done` 终态断言，`Fatal` 终态为 `null`。但每步 `expectObserve` 里仍有 `gcAlive`，它在模型里恒等于 `¬dead`（提交时 `alive` 与 `dead` 同时翻转），而清扫中途和 `Fatal` 末步（如 K7-V06 第 46 步 `gcAlive = [3, 4]`）都在导出，schema 又没有定义它。`S2.7` 如果把它读成“DEAD 位取反”，第 0 步要避免的二选一会重新出现。列入返工第 3 条。

## 4. 撤回变异（独立构造，不在 `mutations.json` 里）

在 `/tmp` 副本上每次只改一处，用去掉 `PROPERTY` 的配置跑全部 12 个 `INVARIANT`：

| 编号 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| HM1 | 防御分支对 `Deferred` 也 `gen++` | ✅ 7 个状态，`Inv_NoDoubleDestroy` |
| HM2 | 第 5 步不从保留句柄的复合根标记（M := 空集） | ✅ 16 个状态，`Inv_NoDoubleRelease` |
| HM3 | 清扫不失效 W 的弱项 | ✅ 15 个状态，`Inv_NoDoubleRelease` |
| **HM4** | **拆边时指向 W 中对象也 `rc--`（`isLive` 去掉 `dst ∉ whiteSet ∧ marked`）** | ❌ **存活**：24,722 态 0 违例；在副本里用该变异模型重跑 `export_teardown_vectors.ts`，导出向量与入库向量**逐字节相同**，X6 也发现不了 |
| **HM5** | **`Drained` 期探针返回 `OK`** | ⚠️ **不变量层存活**：24,722 态 0 违例；只因 K7-V09 诱捕不到，导出脚本失败关闭（退出码 1）才在 X6 层暴露 |
| HM6 | 原生 teardown 在第 1 个字段后就提交 | ✅ 29 个状态，`Inv_NoSkip` |
| HM7 | 级联析构 `h3` 后不移出工作集 | ✅ 4 个状态，`Inv_WorkSetMonotone` |
| HM8 | 2.1 步首次故障后跳过当前项剩余字段直接提交 | ✅ 9 个状态，`Inv_NoSkip` |
| HM9 | 清扫首次故障后跳过当前对象剩余字段 | ✅ 28 个状态，`Inv_NoDoubleRelease` |
| HM10 | 2.3 步二次故障升格时不封闭 `@tls` 项 | ✅ 11 个状态，`Inv_NoDoubleRelease` |

**HM4 的影响：** `formal/tla/README.md` §5 `K7-D7` 告诉 `S2.7`“指向 `W` 内对象只清槽不动 `rc`”由 `Inv_NoDoubleRelease`、`K7-M7`、`K7-V10`、`K7-V11` 锁住，但实际三者都锁不住。`Inv_NoDoubleRelease` 第 2 项只比对 W 外存活对象，`gcLiveRc` 也只导出 W 外对象，`liveEdgeReleaseCounts` 写死只看 `g3.e2`。按 acceptance_sop §4 第 3 条判为漏测。

**补锁可行性（验收线已实测）：** 在副本里加两条候选不变量：
- `Inv_AccProbe_RcPositive == ∀ o : (alive ∧ ¬dead) ⇒ rc > 0`，对应 next/03 §6.4 第 4 条“若归零即计数缺陷”；
- `Inv_AccProbe_ProbeInvalid == handleOpLog ∈ {"NONE", "Invalid"}`。在现有探针守卫下，探针只会查已处理或 `Drained` 的表项。

基准仍是 41,606 / 24,722 / 深度 57、0 违例；HM4 在第 16 个状态击中 `Inv_AccProbe_RcPositive`，HM5 在第 11 个状态击中 `Inv_AccProbe_ProbeInvalid`。诱捕模块的配置只有 `NotReachedTarget`，所以加不变量不会让向量漂移。

## 5. 向量核对

- **公开性：** 搜索 `/home`、`/tmp`、日期、`Finished in`、`hdr.`、`debug_live_list`、`shadow`，0 处命中。顶层字段为 `schemaVersion / model / specRefs / smallWorld / diagnosticSemantics / vectors`；步骤观测量是 `phase`、表级状态、`gcAlive / gcCommitted / gcMarked / gcLiveRc / liveEdgeReleaseCounts`、诊断、探针结果等，没有 jrt 私有字段名。
- **与 35 号 A13-R 表对照（M5 8 条）：**

| 条目 | 期望 | 向量 | 核对 |
| :-: | :--- | :--- | :-: |
| R2 | 当前对象完成，继续剩余表项，表最终 `Drained` | V02：`h1` 字段 1 故障，字段 2 续做，`hd = {1,1,1}`，到达 `Done` | ✅ |
| R3 | 本轮追踪按 K7 §5 完成，标志复位后进入后续步骤 | V03：2.2 步 `g1` teardown 故障续做 | ✅ |
| R5 | 按 K7 §5 续做；W 全部 `DEAD` 或明确保留 | V04（teardown 故障）、V11（拆边故障） | ✅ |
| R6 | `FAULT_DURING_TEARDOWN`，已完成项不重做，不宣称全量回收 | V05（跨阶段）、V06（同阶段）：`claimedFullCleanup = false`，`gcDead = null` | ✅ |
| R7 | 无二次 `gen++`、无二次析构、工作集单调 | V07、V08、V09、V14：`hd` 与 `gen` 都是 1 | ✅ |
| R9 | 已清的边不重复 `release`；拆边一半的对象不可观察 | V10、V11：`g1` 的 `rc` 从 3 到 2，`release` 次数为 1 | ✅（“不可观察”只在模型里锁，见告知 3） |
| R10 | `MARKED == 0`、`in_finalizer` 恢复、W 全部 `DEAD` | V10 `sweepCleanDeadObjs = [3, 4]` | ✅ |
| R11 | 无保留时释放；有保留时报诊断且元数据有效 | V01 / V12 / V13 | ✅ |

- **驱动映射缺口：** 向量里有 `Sweep_DetachEdge {obj: 0, edgeIdx: 0}`（拆边遍结束）、`{obj: o, edgeIdx: 0}`（跳过非 W 对象）、`Sweep_TeardownField {obj: 0 或 o, field: 0}` 这类哨兵步。日志 §0.7.3 的映射表与 README 都没有说明，`S2.7` 驱动只能自己猜，违反设计 §3.2 第 2 条“驱动器禁止二次推断”。列入返工第 4 条。

## 6. 修法性质

| 交付 | 判定 | 依据 |
| :--- | :--- | :--- |
| `GcTeardownK7.tla/.cfg` 协议模型 | **根本** | 规则唯一定义在 next/03 §6.4、§12、§13.4–§13.5 与 next/05 §2.2.1；模型以 `NextWith(Tag)` 单一转移算子实现，无平行表 |
| `GcTeardownK7Trace.tla/.cfg` | **根本** | `EXTENDS` 主模型，复用 `NextWith(RecordStep)`，没有复制转移 |
| `export_teardown_vectors.ts` | **根本** | 独立脚本，失败关闭；`computeLiveEdgeReleaseCounts` 写死小世界拓扑，见告知 2 |
| `mutations.json` 追加 7 刀 | **根本** | 声明式锚点，各出现 1 次 |
| 不变量集合 | **根本，但有两处漏锁** | HM4、HM5，见 §4 |

`patch_census` 不适用（未改 `compiler/`）。没有新增 `TEMP(`。

## 7. 结论与返工清单

**退回返工**（`test_gap`，首轮）。模型的状态机对规范是忠实的，但有两处它声称守住的规则在不变量层没有锁住，其中一处连向量也查不出来；`S2.7` 防线清单 `K7-D6`、`K7-D7` 引用的锁死依据因此不成立。另有两处向量 schema 说明缺失。

1. **补锁 next/03 §6.4 第 4 条“指向 W 中对象：只清槽、不维护计数”：** 新增（或并入 `Inv_NoDoubleRelease`）一条不变量。例如 `∀ o : (alive ∧ ¬dead) ⇒ rc > 0`，对应“若归零即计数缺陷”；也可以在冻结 W 时记快照，断言 W 中对象的 `rc` 在清扫期间不变。再在 `mutations.json` 登记第 8 刀（如 `K7-M8`：`Sweep_DetachEdge` 的 `isLive` 去掉 `dst ∉ whiteSet ∧ marked`），`expectInvariant` 指向该不变量。验收线已实测候选不变量基准 0 违例、该变异第 16 个状态变红。
2. **让 `Inv_DrainedSafe` 真正断言“只得 `Invalid`”：** 例如加 `handleOpLog ∈ {"NONE", "Invalid"}`，或按探针所在阶段分别断言。建议同时登记一刀变异（`Drained` 分支返回 `"OK"`）。验收线实测第 11 个状态变红。
3. **定义 `gcAlive` 的口径：** 在向量 `diagnosticSemantics` 与 `formal/tla/README.md` §4.2 写明 `gcAlive` 指“尚未逐对象提交”（等于 `gcObjs − gcCommitted`），不对应 DEAD 位；或者把它从清扫中途和 `Fatal` 步的观测里去掉。然后用 `sync --mode tla` 重新生成向量。
4. **补哨兵步映射：** 在日志 §0.7.3 映射表、README §4.4 与向量 `diagnosticSemantics`（或 schema 说明）里写明 `obj = 0` / `edgeIdx = 0` / `field = 0` 三类哨兵步分别表示什么，`jrt` 驱动按什么原语处理（结束本遍、跳过非 W 对象），不让驱动自己推断。
5. **同步文档：** 更新 README §4.3 变异杀伤表、§5 `K7-D6` / `K7-D7` 的“对应模型不变量、变异与向量”一列、日志 §2 对照表与 §3.2；重跑 X6 与 `preflight`，只写实测数字。

## 需留意事项（告知）

1. **合法初态可达的防御状态：** `S2_1_HookTempGuardGet` 取得的 `h3` 临时 guard 没有绑定在 `h1` 钩子的生命期内，归还可以拖到 `h3` 被处理之后。于是在标为“合法正常结束”的 `standard` 拓扑里，模型也能走到 `h3` 被防御保留（`HANDLE_DESTROY_WITH_LIVE_GUARD`），而按 next/05 §5.3 这在合法程序中不可达。安全不变量仍然成立，标为合法的向量（V14）也走归还路径，所以只是过近似，不阻塞；返工时顺手收紧更好。
2. **导出脚本写死拓扑：** `computeLiveEdgeReleaseCounts` 只看 `g3.e2 → g1`。小世界拓扑一改就得同步改这里，否则 `liveEdgeReleaseCounts` 会悄悄漏报。
3. **A13-R9“拆边一半不可观察”只在模型里锁：** 由 `Inv_NoDoubleRelease` 第 3 项（`~weakAlive`、不可从活根到达）锁住，向量没有导出弱升级之类的观测量。`S2.7` 回放需要自己补探针（例如清扫中途对 W 对象 `upgrade()` 得 `null`）。
4. **探针覆盖面：** `ProbeHandleOp` 只在 2.1、2.2、2.3、5 步探测，没有覆盖第 4 步封闭后、第 6 步期间的 `get`。规范要求这些时候都得 `Invalid`（next/03 §12 第 4 步），`S2.7` 回放可以补。
5. **`Inv_NoUserCodeInSteps3467` 仍偏复述：** 它由钩子计数差推出，满足第 0 步补充的字面要求；但第 3、4、6、7 步的动作本来就不改钩子计数，也没有故障参数，所以这条不变量主要防的是以后有人改动作。
6. 本单没有改台账、提案与 `compiler/`，未发现基线既有缺陷，没有新登记条目。

## 流程摩擦

1. **钩子实测要换分支：** acceptance_sop §3 要求经真实入口跑钩子，并在临时克隆里做。但按验收 `-acc` 分支克隆时，pre-commit 先按验收线可写范围拒绝了提交，看不到要验证的“派生向量禁止手改”规则。改为在克隆里从 `4dd11ce7` 新建非 `-acc` 分支后重测，才拿到目标报错。
