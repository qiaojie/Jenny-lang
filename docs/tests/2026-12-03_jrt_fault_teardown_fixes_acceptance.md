# T-20261203-jrt-fault-teardown-fixes 独立验收报告

- **验收线：** claude-acceptance（`opus-high`）
- **日期：** 2026-12-04
- **验收对象：** `386adafd`（任务分支合并基准 `develop` `50757e0e` 后的 Merge commit；其后 `e5288733` 只登记批次 fuzz 种子 `675988005`）。相对 merge-base 改动 16 个文件。
- **对照基线：** merge-base `50757e0e` 只读导出副本 `/tmp/jenny_orch_export_bywri9`
- **交接单：** [`T-20261203-jrt-fault-teardown-fixes`](../handoff/T-20261203-jrt-fault-teardown-fixes.md)；**任务日志：** [`docs/log/tasks/T-20261203-jrt-fault-teardown-fixes.md`](../log/tasks/T-20261203-jrt-fault-teardown-fixes.md)
- **留出探针：** [`2026-12-03_jrt_fault_teardown_fixes_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/)（`run_probes.sh <compiler 绝对路径>` 一键复跑）

## 结论

**已验收**（verdict `PASS_WITH_NOTES`）。

- `D352`～`D358` 共 7 条 🔴 Major 全部修复，独立判定为**根本解决**；`T19` 已正式退役（`compiler/` 内 `TEMP(T19)` / `checkFaultLeaks` 0 命中），`runOneInner` 的故障后置泄漏守卫对所有运行路径默认生效。
- 主控事实块全部绿：`regress --full --with-cli` 46/46，`--catalog` 一致，`impact_scan` 预测外变化 0，新种子 fuzz `675988005` 健全性缺陷 0/0、审计缺陷 0、R5b 0。
- 撤回变异 14 刀：12 刀变红；2 刀未变红，逐一查明原因，不算漏测（见 §4）。
- 五维留出探针 `H01`～`H06` 在待验树上全部符合预期，基线上大量泄漏或报审计违例。
- 另查出 1 条**基线既有、与本单根因独立**的类型健全性缺陷，已领号登记为 **`D372`**（🔴 Major）：非 `gc` 宿主位置上的 `gc? T` / `gc? fn` `.take()` 在 `jrt` 报 `illtyped`。按 SOP §5 第 4 条，不计入本单 `soundness_defects`，不阻塞本单。

## 合并解冲突清单

本轮验收前由验收线合并最新基准 `develop` `50757e0e`，提交为唯一一笔 Merge commit `386adafd`。

| 冲突文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/ledger/compiler.md` | 两侧都在总览表末尾和条目详情末尾新增条目：基准侧新增 `D369`、`D370`（`T-20261203-p38-mut-slice-redteam-review` / `T-20261204-p38-v2-revision` 登记的 `mut dyn` 独占性缺陷），本单新增 `D371`（实施期 fuzz 检出的基线既有缺陷） | 三个编号都由 `ledger_seq.ts` 远端孤儿分支统一领号，没有撞号，两侧全部保留。摘要表和详情卡片两处都按编号顺序 `D369 → D370 → D371` 排列，不改任何一侧的条目内容。合并后 `grammar-check` / `diag-check` / `attr-check` / `builtin-check` 四项零漂移 |

其余合入文件（P-38 提案与评审交接单、日志、`docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/`、`docs/plan/todo.md`）都是基准侧单方改动，没有冲突，也不涉及 `compiler/` 和 `library/`。

## 1. 门禁实测（主控事实块，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ **46 / 46**：`E16` 2978/2978（`E0106-P9` 绿）、`E18` 141、`E20` 184、`E23` 0/0、`E24` 0/0、`E27` 1206 组合异常 0、`E37` 一致、`E43` 0 违例、`E46` 19 passed；`E16x` 3000 条 × 6 遍差异 0 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 69 / F 27 / T 9 / R 273（-2） / W 125 / K 41 / G 11`，与任务日志 `R -2`、其余零增一致 |
| `impact_scan` | 可比文件 7790 个，预测清单之外的变化 **0 处**（预测为全量零变化） |
| 新种子 fuzz | 种子 `675988005`：退出码 0，健全性缺陷 **0（内存）/ 0（类型）**，GC 审计缺陷 **0**，R5b **0** |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径） |

### 1.1 实施方数字核对

| 实施方自报 | 核对 |
| :--- | :--- |
| regress 46/46、`E18` 141、`E20` 184、`E46` 19/19 | 与主控合并后实测一致 |
| `patch_census` `R -2`，其余零增 | 与主控实测一致（两处 `TEMP(T19)` 标记随 `T19` 退役删除） |
| `impact_scan` 0 预测外变化（自报可比文件 7774） | 主控合并后 7790，差值来自合并带入的基准侧新文件，预测外变化仍为 0 |
| `git grep 'TEMP(T19)\|checkFaultLeaks' compiler/` 0 命中 | 验收 worktree 实测 0 命中 |
| `E46` 20/20 → 19/19，`regression_catalog.md` `E46` 行同步 | 已核：`E46` 行目标与实测都写 19/19，删去了 `T19` 门控态与“与 D352～D358 解耦”的表述，保留了“固定种子 `--gc-fault` 回归项随后续 `gates.ts` 小单开闸” |
| 3×3000 `--gc-fault`（`675988002`～`675988004`）0 缺陷；常规档 `675988000` 命中 `D371`；`--gc-audit=stress` `675988001` 命中 `D334` | 未重跑（编排模式下 fuzz 事实以主控为准）；主控新种子 `675988005` 实测 0 缺陷。`D371` 与 `D334` 已由用户在决策 Q1 选 A 裁定为范围外基线既有缺陷 |
| 黄金事件 `01`～`04` 零差异、`K7` 16/16 | `E20`、`E18` 全绿即包含这两项；撤回变异 A2 改动正常路径弹帧次序后，`04_fallback_sweep_cycle.ndjson` 黄金比对随即变红，说明黄金锁有效 |

## 2. 修法性质独立判定

| 台账 | 唯一定义处 | 判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `D352`（簇 A） | `jrt.ts` `Runtime.scopes` 栈项挂 `shadowFrame`；`exit()` 是正常和故障退栈时唯一的影子帧弹出点；非可恢复异常由 `discardScopesAndTempsTo` 按 LIFO 兜底；`invokeUserDropHook` 先展开钩子帧 | **根本** | 删除了 `gen.ts` 中 `emitFn` / `closure` / `emitAssert` / `emitFnExitUnwind` / `emitReturnCode` 的全部 JS `try/finally { gcShadowPop }`，影子帧生命周期与作用域合为一个真值源，不再有两套退栈时序。没有新增平行状态表 |
| `D353`（簇 B） | `runTeardownSteps`（所有多步骤值种，不再限定 `inFinalizer`）、`dropDetachedCells` 首故障续拆、`abortReturnOnFault` / `unwindToWithHeld` | **根本** | 首次故障登记在途故障并继续拆剩余部分，二次故障一律复用 `gc_rt.ts` 已有的 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 判据；`gen.ts` 只在 `emitReturnCode` 加了一处 `catch`，委托给 `rt.abortReturnOnFault`，与第 0 步核对补充一致 |
| `D354`（簇 C） | `enter(true)` 记录 `stackMark`；`exit()` / `unwindForFaultTeardown` / `discardScopesAndTempsTo` 统一调用 `stackRestore`；`runOneInner` 用 `stackMark0` 兜底 | **根本** | 作用域资源释放统一归 `exit()`，故障路径和正常路径共用同一入口 |
| `D355`（簇 B） | `runThenReleaseOnRecoverable` 统一承接 `box` / `vec` / `slotbuf` / `finishHandleDestroy` 的外层释放 | **根本** | 首次可恢复故障之后仍释放外层资源，致命故障和非 `Fault` 不再继续释放，口径集中在一处 |
| `D356`（簇 B） | `runTeardownSteps` + `invokeUserDropHook` | **根本** | 按 `core/04 §7.6` 末条（17/D-3）：钩子帧先展开，第 2 阶段合成析构继续；二次故障升格为 `FAULT_DURING_TEARDOWN` |
| `D357`（簇 D） | `jrt.ts` `dispatchGcRefBuiltin`（把 `call` 和 `callForType` 中重复的分派合并为一处） | **根本**（就 `D357` 登记的 `gc` 宿主路径而言） | `gc fn` 位置上的 `.take()` 改走 `memTake`，与 `gc? T` 在 `gc` 宿主路径上的行为一致。非 `gc` 宿主路径另有独立的 `gen.ts` 降级缺陷，已登记为 `D372`（见 §5） |
| `D358`（簇 C） | `discardValuesOnRecoverableFault` 单一清理辅助；`gen.ts` `holdRhs` 放宽为 `t.path.length > 0` | **根本** | 清理语义只在一处定义；消费点按 `grep this.ownArg(`（`push` / `insertVec` / `stabilizeOwn` / `slotPut` / `slotSet`）加写路径（`assign` / `lwrite` / `swapWriteLoc` / `indexSet` / `mut self` 调用）列全，与 FC-7 对得上。各消费点需要在 `writeGate` 外包一层 `try/catch` 委托给辅助函数，但这是接管所有权的位置必须有的出口，不是按语法形状特判 |
| `T19` | `run.ts` `runOneInner` | **临时措施已退役** | 门控开关、`fuzz.ts` 透传和 `FC-4e` 全部删除；原退役条件中的“同步开启固定种子 `--gc-fault` 回归项”按交接单 §3 由后续 `gates.ts` 手动小单承接，台账轨迹已写明 |

本单没有新增 `// TEMP(...)`。

## 3. 二次故障升格边界（交接单“验收线核查要点”第 1 条）

- **第 2 阶段第 2 个字段的钩子再次故障：** `E20` 用例 `double_phase2` 断言升格为 `FAULT_DURING_TEARDOWN`、诊断带原故障名 `INDEX_OUT_OF_BOUNDS`、宿主剩余字段 `Watch` 的钩子未执行。撤回变异 E1（二次故障不升格、继续拆）使该用例变红（得到 `DIVIDE_BY_ZERO`）。
- **钩子帧展开期间局部再次故障：** `E20` 用例 `double_hook_frame` 断言同上。撤回变异 A1（取消钩子帧展开）使该用例变红（`Watch` 钩子被执行）。
- **容器多个元素都故障：** 留出探针 `H03` `q_alias_vec`（跨模块 `.jni` / `.jn` 配对类型放进 `Vec`，两个元素钩子都故障）在待验树上升格为 `FAULT_DURING_TEARDOWN`（原故障 `DIVIDE_BY_ZERO`），基线只报首个故障。这与 `core/04 §7.6` 和 `D332` 口径一致。
- 没有出现吞掉故障或无限循环。

## 4. 撤回变异（验收线自做，`/tmp` 临时副本，每刀只改一处）

| 刀号 | 撤回内容 | 运行 | 结果 |
| :---: | :--- | :--- | :--- |
| A1 | `invokeUserDropHook` 不展开钩子帧 | `exec_tests` | ✅ 红：`钩子帧二次故障中止后宿主剩余字段 Watch 钩子不得执行，实得 [...,"inst:Watch",...]` |
| A2 | `exit()` 入口先弹本帧影子帧（所有路径） | `exec_tests` | ✅ 红：`04_fallback_sweep_cycle.ndjson 须与重跑结果逐字一致`（黄金事件流锁） |
| A2c | 在 `unwindForFaultTeardown` 展开前按 LIFO 预弹全部影子帧（等价于原 JS `finally` 提前弹帧） | `exec_tests` | ✅ 红：`D352-1 ... violation: [GC_AUDIT_MISSED_ROOT] ... scope[2].anchor` |
| B1 | `runTeardownSteps` 非清扫期首个故障直接抛出，不再续拆 | `exec_tests` | ✅ 红：`GC_AUDIT_TRUTH_INCONSISTENT ... d353_vec_truncate.jn` |
| C1 | `slotPut` 写前失败不清理实参 | `jrt_tests` + `H02` | ✅ 红：`D358：memReplace/memSwap/SlotBuf.put+set 冲突后应 0 泄漏`；`H02` 报 `leak` |
| C2 | `slotSet` 写前失败不清理实参 | `jrt_tests` + `H02` | ✅ 红（同上） |
| C3 | `memReplace` 传 `dropRhsOnFault=false` | `jrt_tests` | ✅ 红（同上） |
| C4 | `gen.ts` `holdRhs` 恢复为只停放 `PlaceCall` | `exec_tests` | ✅ 红：`D358-f_index_div0_own 应为 fault，实得 leak` |
| C5 | `call` / `callForType` 的 `mut self` 写前失败不清理实参 | `exec_tests` + `H01` | ✅ 红：`D358-f_mut_method_rcheck_own 应为 fault，实得 leak`；`H01 h_two_own_args` 报 `leak` |
| D2 | `dispatchGcRefBuiltin` 取消 `gc fn` 的 `.take()` 分派 | `exec_tests` | ✅ 红：`D357 正例应通过，实得 illtyped` |
| E1 | `runTeardownSteps` 二次故障不升格 | `exec_tests` | ✅ 红：`FAULT_DURING_TEARDOWN` 期望落空（得到 `DIVIDE_BY_ZERO`） |
| A2b | `exit()` 仅在故障拆除态下入口先弹本帧影子帧 | `exec_tests` | ⚪ 未红（不算漏测）：现有用例中故障函数自身没有 `gc` 槽，外层锚帧不受影响；A2c 已精确模拟原缺陷形态并变红 |
| D1 | 删除 `gcEnterMethodGuard` 的 `take → Reserve` 分支 | `exec_tests` | ⚪ 未红（不算漏测）：这个分支只在非 `gc` 宿主路径上可达，而该路径后续必然以 `illtyped` 结束（属于新登记的 `D372`），当前无法锁定；`D372` 关闭条件已要求修复时一并锁定 |
| E2 | 取消 `invokeUserDropHook` 中“钩子帧展开期二次故障升格”这层包装 | `exec_tests` | ⚪ 未红（不算漏测）：`exit()` 自身的二次故障判据已经先升格为 `FAULT_DURING_TEARDOWN`，这层包装是冗余防线；边界行为已由 A1 / E1 和 `double_hook_frame` 锁定 |

实施方自报的 9 刀（M1、M2a～M2d、M3a～M3c、M4）与上表有部分重叠（A2c≈M1、B1≈M2c、C4/C5≈M3b、D2≈M4），验收线独立复刀全部变红。说明一处差异：实施方称 M2d 撤回钩子帧展开时“`p03_ret_ensures` 同构用例报 `GC_AUDIT_MISSED_ROOT`”，验收线同类变异 A1 只由 `double_hook_frame` 用例变红，`D352-2` 仍然绿。原因是影子帧改为绑定作用域之后，钩子帧遗留的作用域会由外层退栈按 LIFO 清理，不再丢根。结论不受影响（这一刀照样被杀），仅修正证据。

## 5. 五维留出探针（运行期映射）

本单改的是 `jrt` 和代码生成，五维映射为运行期的不同构造形态。全部探针在待验树（`compiler/`）和基线副本上对照运行；`leaks` 一列是待验树的 `rt.leaks(0)`。

| 编号 | 维度 | 构造 | 待验树 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| `H01` | 1 本地 | `mem.replace` / `mem.swap` 在 `rcheck` 冲突下；`mut self` 方法同时传两个 `own` 实参；只读实参不被误释放；`xs[7] = mk()` 临时右值越界；字段路径 `h.xs[3] = mk()` | 6 项全为 `fault`，0 泄漏，0 `DOUBLE_DROP` | `h_two_own_args`、`h_readonly_arg_kept`、`h_temp_rhs_oob`、`h_field_path_oob` 泄漏 |
| `H02` | 1 本地 | `SlotBuf.put` / `SlotBuf.set` 在 `rcheck(sb)` 冲突下 | 2 项 `fault`，0 泄漏 | 均泄漏 `box i64` |
| `H03` | 2 成员导入别名 + 3 模块限定 + 4 同名异源 + 5 `.jni` / `.jn` 配对 | 依赖包 `dep` 用 `.jni` 声明、`.jn` 实现带故障钩子的 `Bomb` 与 `Holder { a: heap i64, b: Bomb, g: gc Node }`；主包 `import dep.{Holder, AllocHook}` 后用 `type Hd = Holder` 别名放进 `Vec`；`dep.Holder` 模块限定；本地同名 `Bomb`（钩子不故障） | `q_qualified` → `fault DIVIDE_BY_ZERO`（无泄漏报告）；`q_alias_vec` → `FAULT_DURING_TEARDOWN`（原故障 `DIVIDE_BY_ZERO`）；`q_local_same_name` → `pass` | `q_alias_vec` 只报首个 `DIVIDE_BY_ZERO`（`T19` 门控下泄漏不报） |
| `H04` | 1 本地 + 闭包 | 返回路径：`own` 形参返回、`gc` 克隆返回、`heap fn` 捕获 `gc` 返回、可失败 `T ! E` 返回，`ensures` 不成立；`unwindTo` 中局部钩子故障；`?` 传播和 `raise` 路径上局部钩子故障（`unwindToWithHeld`），`gcAudit=stress` | 7 项全为 `fault`，0 泄漏，0 审计违例 | 泄漏；`r_gc_param` 报内部断言 `GC_AUDIT_TRUTH_INCONSISTENT` |
| `H05` / `H05b` / `H05c` | 1 本地 + 4 同构对照 | `gc? fn` / `gc? T` 的 `.take()` 分别在 `gc` 宿主字段、普通结构体字段、局部变量三类位置，以及空值情形；对照组 `heap? fn` 局部 | `gc` 宿主字段两种类型都 `pass`（`D357` 已修）；**普通字段和局部变量两种类型都 `illtyped`**；空值 `illtyped`；`heap? fn` 局部 `pass` | 完全相同，`gc` 宿主字段 `gc? fn` 也是 `illtyped` → **基线既有，独立登记 `D372`** |
| `H06` | 1 本地 + 闭包 + 同 `ld` 复跑 | 递归 4 层，每层有 `gc` 局部、`new stack` 和分配型钩子，最深层除零；闭包帧中 `new stack` 越界；同一 `ld` 上故障与干净用例交替跑 6 次，`gcAudit=stress` | 故障项为 `fault`，干净项为 `pass`，全程 0 泄漏，0 LIFO / 审计违例 | `GC_AUDIT_MISSED_ROOT` 加大量 `stackbuf` / `buf` 泄漏 |

### 5.1 运行期夹具前置校验（SOP §5 第 5 条）

本单新增的 `exec_tests` 正例都通过 `compileChecked`（`jenny check` 零诊断前置）。绕过检查器的有三处：
- `D358` `rcheck` 组用 `compile`，注释写明“同 NV-2 故意绕过静态 E0202 测运行期 writeGate 故障清理”；
- `D352-4` 用 `load` 直载，注释写明“故意绕过检查器测非可恢复 TypeConfusion 后同 ld 复用”；
- `D357` 失败关闭组，标题写明 `--unchecked`。

三处豁免都写了理由，合格。

## 6. 台账收尾

- `D352`～`D358`：总览表状态更新为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-03_jrt_fault_teardown_fixes_acceptance.md）**”。
- `T19`：临时措施表状态列末尾追加“→ **已验收（退役，报告 2026-12-03_jrt_fault_teardown_fixes_acceptance.md）**”。
- 新登记 **`D372`**（`ledger_seq.ts alloc D 1 --task T-20261203-jrt-fault-teardown-fixes` 领号），总览行与详情卡片同时补齐，状态为“开放”。
- 实施方对台账的改动已核对为只追加：总览表只改了状态和排期两列，详情只追加了轨迹子项，新增了 `D371`，`D334` 只追加了观察轨迹。

## 需留意事项（告知）

1. **新登记 🔴 Major `D372`（基线既有，范围外）：** 局部变量或普通结构体字段上的 `gc? T` / `gc? fn` 调用 `.take()` 时，检查器零诊断接受，`jrt` 报 `illtyped`；空值时同样失败。根因在 `gen.ts`：对非 `gc` 宿主的 `gc?` 接收者先按载荷自动解引用，再按方法调用分派。`gc? T`（与闭包无关）同样复现，merge-base `50757e0e` 1:1 复现，与本单 `D357`（`jrt` `gc fn` 内建分派）根因独立。不计入本单 `soundness_defects`，建议与 GC 运行时清障一起排期。
2. **`D357` 新增分支暂时锁不住：** `gcEnterMethodGuard` 的 `take → Reserve` 分支目前只在 `D372` 的失败路径上可达，撤回它 `E20` 仍全绿。`D372` 关闭条件已写入“修复时一并锁定”。
3. **范围外基线既有缺陷 `D371`（🔴 Major）与 `D334`（🟡 Minor）仍开放：** 用户已在决策 Q1 选 A 裁定为范围外、`D371` 另案高优排期，本报告只引用，不重复计入。
4. **`T19` 后续接口：** 固定种子 `--gc-fault` 回归项还没接入主控门禁，由本单合入后单开的 `gates.ts` 手动小单承接（台账 `T19` 轨迹和 `regression_catalog.md` `E46` 行已写明）。
5. **行为口径变化（与规范一致）：** 退役 `T19` 后，任何可恢复故障拆除后的泄漏都会报 `leak`；容器中多个元素的钩子先后故障时，从原来只报首个故障变为升格 `FAULT_DURING_TEARDOWN`（`core/04 §7.6` / `D332`）。依赖旧行为的下游测试或语料如出现差异，属于预期变化。
6. **`D352` 撤回变异证据修正：** 见 §4 末段，结论不受影响。

## 流程摩擦

无。
