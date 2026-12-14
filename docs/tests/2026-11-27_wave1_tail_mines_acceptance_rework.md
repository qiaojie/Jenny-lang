# T-20261127-wave1-tail-mines 返工复核报告

- **验收线：** claude-acceptance（编排批次 `B-20261127-wave1-tail-mines`，`ACCEPTING` 返工复核）
- **验收对象：** `866f96fc`（主控对齐 `origin/develop` 后的合并提交；相对 merge-base `cfb2780c` 改动 92 个文件）。返工实现提交 `b0810ede`、`279d3547`（相对上一轮验收提交 `c3989f57`，编译器侧只改 `compiler/src/verify/ownership_checker.ts`，另增语料 `E0202-N105`～`N108`、`E0202-P29`）
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_St7RGF`
- **首轮报告：** [`2026-11-27_wave1_tail_mines_acceptance.md`](./2026-11-27_wave1_tail_mines_acceptance.md)；留出探针同目录 [`2026-11-27_wave1_tail_mines_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/)，本轮新增 `C_rework/` 9 个探针（追加进同一 `run_probes.sh`）
- **结论：已验收**（首轮退回的健全性缺陷已清零，修法为根本；本单引入的健全性缺陷 0）

## 1. 门禁实测（主控在导出副本上的确定性实测，照录）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 41 / 41（E16 规范语料 2545 条，run 2516/2516；E23 / E24 健全性缺陷 0 / 0；E41 75 例分歧 0；E16x 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 54（+2）`、`F 22`、`T 7`、`R 285（-2）`、`W 112`、`K 38`、`G 9`（与首轮相同，返工零净增） |
| `impact_scan` | 可比文件 5915 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `719674003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

**实施方自报数字核对：** 返工日志报 `regress` 41/41、E16 2545 条 run 2516/2516、E18 97、E20 104、E23 接受且干净 499、E24 接受 110、健全性 0 / 0，与主控事实块逐项一致；`patch_census` `S +2` / `R -2` 与事实块一致；实施方返工种子 `719674002` 与主控 `719674003` 不重号；自报 25 条留出探针全部符合，本轮复跑一致（见 §3）。

## 2. 首轮必改清单逐项核对

| 首轮必改 | 返工落点 | 复核结论 |
| :--- | :--- | :--- |
| 1. 守卫根覆写冻结（不得只靠不清锁） | 把 `bind:<name>@<seq>` 令牌接入既有唯一冻结入口 `frozenHit`：其他存活绑定的来源含宿主令牌时，非下标的整变量 / 字段覆写（`checkAssign`）、整变量 `mut` 出借（`checkFrozen`）、`own` / `drop`（`consumeMove`）一律 `E0202`；单元素下标写与 `mut m[i]` 不冻结；重赋值清锁保留 | ✅ 根本修法。`b01`、`b05`、`b09`、`b11` 全部报 `E0202`，`a06`、`c08` 放行并实跑通过；与普通局部根同口径（`c06a` 与 `c06b` 结论一致） |
| 2. 语料锁死 | `E0202-N105`（`b09` 同构）、`N106`（`b05` 同构）、`E0202-P29`（`a06` 同构） | ✅ 撤回变异 R1 使 `N105`、`N106` 精确转红，`b09` 回到 `[UAF]` |
| 3. `branch` / `coalesce` 域锁传播 | `branch` 改用 `armTailExpr`；`seq` 放开 `op === "??"`；嵌套递归统一传 `allowSingleObjGet = false`；语料 `E0202-N107`（`a08`）、`N108`（`a12`） | ✅ `a08`、`a12` 报 `E0202`。`N108` 让 `get_opt() ?? …` 持锁，与基线既有口径一致（`c07`：基线对 `val v: []i64? = s.get_opt(); drop a` 已报 `E0202`），不是新造规则 |
| 4. 复跑与日志改正 | 任务日志新增“返工轮修复记录与提交态复测”，FC-3 与修法性质表更新 | ✅ 数字与主控实测一致 |

## 3. 留出探针（首轮 25 条 + 本轮新增 9 条）

复跑：`bash docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/run_probes.sh /tmp/jenny_orch_export_St7RGF`（待验 = `866f96fc` 树，基线 = merge-base 副本；check 未通过、拒绝执行时 run 列为空）。

| A_arena/a01_ret_local_guard.jn | E0328 | E0328×1  | E0328×1  |  |  |
| A_arena/a02_match_bind_escape.jn | E0203 | E0203×1  | - |  |  |
| A_arena/a03_while_escape.jn | E0203 | E0203×1  | - |  |  |
| A_arena/a04_str_escape.jn | E0203 | E0203×1  | - |  |  |
| A_arena/a05_var_reassign_lock.jn | E0202 | E0202×1  | - |  |  |
| A_arena/a06_var_reassign_unlock.jn | -（无派生存活，重赋值后放行） | - | E0202×1  | ✓ drv：pass |  |
| A_arena/a07_field_assign_lock.jn | E0202 | E0202×1  | - |  |  |
| A_arena/a08_branch_struct_lock.jn | E0202（实施方称已补 branch 域锁） | E0202×1  | - |  | ✓ drv：pass |
| A_arena/a09_shadow_inner.jn | E0203 | E0203×1  | - |  |  |
| A_arena/a10_copy_then_outer_assign_ok.jn | -，run pass | - | - | ✓ drv：pass | violation  [DOUBLE_DROP] |
| A_arena/a11_tuple_seq_lock.jn | E0202 | E0202×1  | - |  |  |
| A_arena/a12_coalesce_lock.jn | 观察（实施方称已补 coalesce 域锁） | E0202×1  | - |  | ✓ drv：pass |
| A_arena/b01_root_overwrite_view_alive.jn | E0202（覆写守卫根而派生视图存活） | E0202×1 W0306×1  | W0306×1  |  | violation  [DOUBLE_DROP] |
| A_arena/b05_overwrite_mut_guard.jn | E0202（同上，可写） | E0202×1  | - |  | violation  [DOUBLE_DROP] |
| A_arena/b06_arr_root_overwrite.jn | E0202（普通局部根对照） | E0202×1  | E0202×1  |  |  |
| A_arena/b09_reassign_root_call_copy_drop.jn | E0202（不得 UAF） | E0202×2  | E0202×1  |  |  |
| A_arena/b11_call_copy_struct_drop.jn | E0202（不得 UAF） | E0202×2  | E0202×1  |  |  |
| F_fnval/f1_local.jn | E0345×8（6 处可空/类型不符 + 2 处 null 赋值）E0339×1(D300) E0202×2 E0211×1 | E0202×2 E0211×1 E0339×1 E0345×8  | E0202×2 E0211×1 E0339×1 E0345×3  |  |  |
| F_fnval/f4_shadow_alias.jn | E0109 E0316×2 E0345×5 | E0109×1 E0316×2 E0345×5  | E0109×1 E0316×2 E0345×1  |  |  |
| F_fnval/f2f3_pkg_neg/case.jn | E0346×5 E0345×9（含 s2n 值位） | E0345×9 E0346×5  | E0345×4 E0346×1  |  |  |
| F_fnval/f2f3_pkg_ok/case.jn | -，run pass | - | E0345×2  | ✓ drv_ok：pass |  |
| F_fnval/f5_paired_neg/case.jn | E0345×1 E0346×2 | E0345×1 E0346×2  | E0345×1 E0346×1  |  |  |
| F_fnval/f5_paired_ok/case.jn | -，run pass | - | E0345×1  | ✓ drv：pass |  |
| S_discard/s_pos.jn | -，run pass | - | E0345×5  | ✓ drv：pass |  |
| S_discard/n_neg.jn | E0345×8（值位与 FC-8 复位） | E0345×8  | E0345×9  |  |  |
| C_rework/c01_mut_arg_overwrite.jn | E0106 E0202（只读视图不能 mut 出借，路径另被封） | E0106×1 E0202×1  | E0106×1 E0202×1  |  |  |
| C_rework/c02_loop_carried.jn | E0202（循环携带副本后覆写守卫根） | E0202×2  | E0202×1  |  |  |
| C_rework/c03_field_host_overwrite.jn | E0202（字段宿主覆写） | E0202×2  | - |  | violation  [DOUBLE_DROP] |
| C_rework/c04_struct_host_whole_overwrite.jn | E0202（整结构体宿主覆写） | E0202×2  | - |  | violation  [DOUBLE_DROP] |
| C_rework/c05_indexed_write_ok.jn | -，run pass（单元素写不冻结） | - | - | ✓ drv：pass | violation  [DOUBLE_DROP] |
| C_rework/c06a_guard_dead_after_use.jn | E0202（与 c06b 同口径） | E0202×1  | - |  |  |
| C_rework/c06b_array_dead_after_use.jn | E0202（普通局部根对照） | E0202×1  | E0202×1  |  |  |
| C_rework/c07_get_opt_plain.jn | W0304 E0202 E0345（基线同，get_opt 绑定持锁的既有口径） | E0202×1 E0345×1 W0304×1  | E0202×1 E0345×1 W0304×1  |  |  |
| C_rework/c08_inner_scope_ok.jn | -，run pass（派生已出作用域后覆写放行） | - | E0202×1  | ✓ drv：pass |  |

本轮新增 `C_rework/` 针对根冻结补的其余覆写路径：

- **字段宿主与整结构体宿主**（`c03`、`c04`）：`var w = W { f: s.get()? }` 经 `id(w.f)` 派生后覆写 `w.f` 或整个 `w`，均报 `E0202`（基线零诊断、实跑 `DOUBLE_DROP`）；撤回 R1 后 `c04` 实跑 `[UAF]`，说明这条路径同样靠本次冻结封住。
- **循环携带**（`c02`）：循环内 `keep = id(out); out = …` 报 `E0202`。
- **`mut` 出借**（`c01`）：只读视图本就不能 `mut` 出借（`E0106`），整段可写切片也禁 `mut` 交出（`E0325`），这条路径已由其他规则封住。
- **不误伤**：单元素写 `out[0] = 5` / `bump(mut out[1])` 在副本存活时放行并实跑正确（`c05`，基线 `DOUBLE_DROP`）；派生绑定出作用域后覆写放行（`c08`，基线保守误拒）；`c06a`（守卫根）与 `c06b`（普通数组根）在“派生绑定仍在作用域但已不再使用”时结论同为 `E0202`，冻结口径与既有词法冻结一致。

## 4. 撤回变异（`/tmp` 临时副本，每刀只动一处，测完已删除）

| 编号 | 撤回内容 | 目标 | 实测 |
| :--- | :--- | :--- | :--- |
| R1 | `frozenHit` 的 `bind:` 根冻结分支置假 | `E0202-N105`、`N106`；探针 `b09`、`c04`、`c06a` | **转红**：`N105`、`N106` 缺 `E0202`；`b09`、`c04` 实跑 `[UAF]`；`c06a` 回到放行 |
| R2 | `branch` 臂尾不再取 `armTailExpr` | `E0202-N107` | **转红**：缺 `E0202` |
| R3 | `seq` 不再放行 `op === "??"` | `E0202-N108` | **转红**：缺 `E0202` |
| R4 | 去掉下标豁免（`indexed` 也冻结） | `E0325-P3`、探针 `c05` | **转红**（反向）：`E0325-P3` 多报 `E0202`，`c05` 多报 2 个 `E0202`——下标豁免有语料锁住，不是多余分支 |

首轮的 V1～V5（`D304` 运行期、`D305`、`D299`、`D306`）返工未动对应代码，不重复。

## 5. 修法性质独立判定

| 改动 | 判定 | 规则唯一定义处 |
| :--- | :--- | :--- |
| `D304`：`jrt` `Runtime.copy` 候选 (a) + `ownership_checker` 局部守卫来源根、根冻结、域锁传播 | **根本** | 运行期：`compiler/runtime/jrt.ts` `Runtime.copy` 的 `guard` 分支；静态：`bind:` 令牌在 `arena_ownership.ts` 生成与解析，冻结统一走 `ownership_checker.ts` `frozenHit`，域锁统一走 `arenaDomainLocksOfExpr`。没有新增平行表，也没有按语法形状特判：新冻结分支直接挂在既有入口上，三类覆写操作都经它 |
| `D305` + `D299`：`resolveCalleeFnValue` 唯一入口 | **根本**（首轮已判定，返工未改） | `call_sig.ts` `classifyFnType` / `resolveCalleeFnValue`；报码 `check.ts` `checkRulesAt` |
| `D306`：`discarded` 标志下传 | **根本**（首轮已判定，返工未改） | `check.ts` `checkShellRules`，入口 `stmtCheck` ExprStmt 与 `blockLits` |

## 6. 台账与提案

- 返工期间台账改动只有 `D304` 状态轨迹追加一条“返工已修，待独立验收”，核对为只追加。
- 本轮收尾：`D299`、`D304`、`D305`、`D306` 总览状态改为“已验收”，各自状态轨迹末尾追加“→ **已验收（根本，报告 2026-11-27_wave1_tail_mines_acceptance_rework.md）**”。
- 本单没有落地提案，不动提案状态；本轮没有新登记台账。

## 需留意事项（告知）

1. 返工把“派生视图存活时覆写守卫宿主”统一收成 `E0202`，覆盖整变量、字段、整结构体、`own` / `drop`；单元素下标写不冻结，由 next/04 §4.2 运行期检查点把关。
2. 新增接受（以前保守误拒、现在放行，且都有正例或探针锁住）：守卫宿主在没有派生绑定存活时重赋值后 `drop` 所属 Arena（`E0202-P29`、`a06`、`c08`）。新增拒绝：`if` 臂尾构造式与 `get_opt() ?? …` 携带的守卫存活时 `drop`（`E0202-N107`、`N108`），后者与基线对 `get_opt()` 直接绑定已报 `E0202` 的口径一致。
3. 门禁覆盖面提醒（与首轮相同）：`impact_scan` 只扫仓内语料，以上新增接受与新增拒绝的写法在返工前都没有语料，“预测外 0”只说明既有语料没变。
4. `D300`（元组分量闭包调用 `t.p0()` 误报 `E0339`）按交接单不在本单范围，仍开放。

## 流程摩擦

无。
