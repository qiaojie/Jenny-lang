# `formal/` —— Jenny 核心内存模型 Lean 4 形式化验证原型

本目录是 Jenny 语言核心内存安全公理（[`core/00`](../docs/design/specs/reference/06_memory_model_and_axioms.md) ～ [`core/03`](../docs/design/specs/reference/09_views_and_origin.md)）的 **Lean 4（`v4.35.0`）机器检查健全性证明与可执行测试原型**，遵循**零 `sorry`、零自定义 `axiom`** 铁律。

> **定位（2026-11-27 Q6 拍板）**：主线派生预言机与高风险协议前置验证线（`E42` + 按触点 `X1`–`X6`，[`tools/formal_check.ts`](../tools/formal_check.ts)，`preflight` 第 9 项）。规范仍是唯一真值源；本目录的模型与 [`vectors/`](./vectors/) 下的导出向量是对规范的机器检查解读（派生预言机），不是真值源，与编译器不一致时按设计 §3.3 三向分诊。
> **权威设计**：[`formal_pipeline_integration_design.md`](../docs/design/tools/formal_pipeline_integration_design.md)（§4.2～§4.4 管线触点、§7 Q1–Q7 拍板结论）；本 README 是使用说明，与设计或 [`tools/README.md`](../tools/README.md) 冲突时以设计和实现为准。
> **任务入口**：新任务一律走顶层 [`docs/handoff/`](../docs/handoff/)、[`docs/log/tasks/`](../docs/log/tasks/)、[`docs/tests/`](../docs/tests/)、[`docs/ledger/`](../docs/ledger/README.md)（模型缺陷与 `formal_lags` 记在 [`docs/ledger/formal.md`](../docs/ledger/formal.md)，编号 `FMxx`）；[`formal/docs/`](./docs/) 是 2026-11-11～11-27 独立分支期的只读存档（见 §5）。

## 1. 模块布局

| 文件 | 对应规范 | 内容摘要 |
| :--- | :--- | :--- |
| [`JennyCore/Types.lean`](./JennyCore/Types.lean) | [`core/01`](../docs/design/specs/reference/02_type_system.md) §2、`A12` | 核心类型族 `Ty`、四谓词（`IsView` / `NeedsDrop` / `UniqueMove` / `SharedValue`）正交引理、参数三态落点 `paramLanding`、视图禁上堆封堵定理 `box_wf_seals_view` |
| [`JennyCore/Runtime.lean`](./JennyCore/Runtime.lean) | [`core/00`](../docs/design/specs/reference/06_memory_model_and_axioms.md) §10.2 | 堆块状态 `BlockState`、五类物理内存故障 `MemoryFault`（`useAfterMove` / `useAfterFree` / `doubleFree` / `danglingViewRead` / `typeConfusion`）、核语言 `evalExpr` 与 `execStmt` |
| [`JennyCore/Static.lean`](./JennyCore/Static.lean) | [`core/02`](../docs/design/specs/reference/08_ownership_and_borrowing.md)、[`core/03`](../docs/design/specs/reference/09_views_and_origin.md) | 诊断码 `DiagCode`、`σ` 五态自动机、`OriginToken` 演算、核验证器 `verifyCoreFn`、前端自动织入器 `compileFn`（`ReservedMut`、覆写三步、`φ-Join` 补齐 `dropSlot`、LIFO 两阶段出口） |
| [`JennyCore/Soundness.lean`](./JennyCore/Soundness.lean) | $\Omega_1 \land \Omega_2 \land \Omega_3$ | 全局存储不变式 `StoreInv`、9 步微转移守恒引理、`verifyExpr_sound`、`verifyStmt_sound`、`verifyCoreFn_sound`、`compileFn_sound` 与无参推论 `closed_compileFn_sound` |
| [`JennyCore/Examples.lean`](./JennyCore/Examples.lean) | 正反例语料对照 | 8 组正例（`VerifiedFn` + 安全定理实例化 + 堆快照零泄漏验证）与 9 组反例（静态诊断拦截 + 绕过检查器的裸 Core 故障对照） |
| [`JennyCore/Predicates.lean`](./JennyCore/Predicates.lean) | [`next/00`](../docs/design/specs/reference/02_type_system.md) §1.7～§1.7.1、[`next/02`](../docs/design/specs/candidate/01_concurrency_and_fiber.md) §5.1、[`next/04`](../docs/design/specs/reference/11_arena_domain.md) §6.2、P-07 §3.3 / P-20 / P-33 / S2.4-0 Q5 | 阶段 2 类型构造器（含 `T ! E`）、K-2 八谓词 + `P-33` 标记 trait（`NonView` / `Boxable`）+ 五态存储格 `Storage5`、15 槽分极性三态求值 `Pred3`/`evalSlot3`、派生预言机向量导出 `dumpF1VectorsJson`、`arena []T` / `arena(mut) []T` 与 `E0327`/`E0323`/`E0353`/`E0305` 完整矩阵、独立规约谓词 `ForbiddenAt`/`Forbidden` 与组合矩阵完备性/诊断精确性、擦除载体与六类受控出口值级 `DropEff`、投影权限；定理 `k2_implications_sound`、`needsDrop_not_arena`、`arenaStorable_implies_trivialCopy`、`boxable_implies_nonView`、`alias_subst_commutes_combination_check`、`checkNF_complete_no_forbidden`、`check_subst_unfold_complete`、`checkNF_diag_exact`、`val_dropEff_sound`、`ctrl_exit_dropEff_sound`、`dropEff_monotone_sound`、`erased_construct_dropEff_sound`、`erased_construct_uncharged_unsound`、`bare_param_polarity_contract`、`slot3_ground_exact`、`must_slot_subst_sound`、`may_slot_subst_sound`、`exact3_slot_subst_sound` |
| [`JennyCore/HandleBorrow.lean`](./JennyCore/HandleBorrow.lean) | [`next/05`](../docs/design/specs/reference/12_handle_and_runtime_borrow.md)、P-20 附录 F（注：目前对应 11-12 词法锁原版模型，`f2-layered` 细化待跟进） | 两槽句柄表 `Free`/`Live`/`Deferred`/`Retired`、`(idx, gen, tyTag)`、代际饱和退役、C15 只写回当前 `idx`、词法路径锁、`rcheck` 围栏、`?`/`raise` 解锁；定理 `handle_guard_never_dangles`、`handle_payload_dropped_at_most_once`、`handle_aba_generation_safe`、`handle_closed_run_exact_once_drop`、`c15_writeback_observational_equiv`、`owner_path_lock_eliminates_deferred` |
| [`JennyCore/GcCycleAudit.lean`](./JennyCore/GcCycleAudit.lean) | [`next/03`](../docs/design/specs/reference/13_gc_and_managed_heap.md) §2.2 / §3 / §4.2–§4.3 / §6.2–§6.4 / §7 / §11 / §13.3、[`next/05`](../docs/design/specs/reference/12_handle_and_runtime_borrow.md) §2.2.1、[`runtime/04`](../docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3、[`core/02`](../docs/design/specs/reference/08_ownership_and_borrowing.md) §3.2 | `S2.6` 跨堆环审计形式化模型（`GcObj` / `UniqueBox` / `HandleSlot` / `ShadowSlot` / `StackComp` 五类持有位置，显式 `rcField : Nat` 抽象 `u32`、统一 `doFallbackSweep` 与 `drainCascade`、`TraceCfg` / `ExitOrder` 单点开关）；三核心定理 `step_preserves_heapInv` / `rc_step_preserves_cross_domain_indegree`、`audit_equation_characterizes_unreachable_cycles`（及 5 条推论含 `fallback_sweep_surviving_rc_pos`）、`unroot_after_drop_necessary_and_sound`；6 条带 `ReachableState` 见证的反例定理；`all_vector_states_reachable` 与 24 条审计测试向量（`GCA-01`–`GCA-24`）及纯判定函数 `classifyVerdict` |
| [`Main.lean`](./Main.lean) | CLI 验证与向量导出入口 | 无参数执行 F0 17 项、F1 103 条、F2 29 条与 B2 24 条可执行探针；`--dump-f1-vectors` 输出 [`vectors/f1_predicates.json`](./vectors/f1_predicates.json)；`--dump-gc-cycle-cases` 输出 [`vectors/gc_cycle_audit_cases.json`](./vectors/gc_cycle_audit_cases.json) |
| [`tools/audit_axioms.lean`](./tools/audit_axioms.lean) | 全量公理审计脚本 | 登记 `formal/JennyCore/*.lean` 全部源码公开 `theorem`（2026-11-30 B2 返工实测 223 条；条数以 `X4` 实测为准，含 B2 新增 32 条公开定理），逐条 `#print axioms` 核验仅依赖 `{propext, Classical.choice, Quot.sound}` |
| [`tools/env_audit.lean`](./tools/env_audit.lean) | `X4` Lean 环境全量列举 | 由 Lean 环境（而非源码正则）列举 `JennyCore.*` 全部常量：源码公开定理（须与 `audit_axioms.lean` 一一对应）、公理常量（出现即失败，含 `run_cmd` / `addDecl` 注入）、每个常量的公理闭包（含 `private` 与未登记者，须在白名单内）；只列举不判定，判定在 `tools/formal_check.ts` |
| [`tla/GcRcGuard.tla`](./tla/GcRcGuard.tla) | [`next/03`](../docs/design/specs/reference/13_gc_and_managed_heap.md) §2/§4/§5/§8.6、[`core/02`](../docs/design/specs/reference/08_ownership_and_borrowing.md) §2.3.1/§3.1 #7 | `B1`（服务 `S2.4` / `S2.5`）：统一 `rc` 守恒、`RC_MAX` 溢出回滚、C15 按需弱侧表与代际退役、引理 W `KA`/`KB` 守卫与可空窄化；5 刀撤回变异 `M1`–`M5`，导出 20 条轨迹 [`vectors/gc_rc_guard_traces.json`](./vectors/gc_rc_guard_traces.json) |
| [`tla/GcTeardownK7.tla`](./tla/GcTeardownK7.tla) | [`next/03`](../docs/design/specs/reference/13_gc_and_managed_heap.md) §6.2–§6.4/§12/§13.4–§13.5、[`next/05`](../docs/design/specs/reference/12_handle_and_runtime_borrow.md) §2.2.1、[`next/02`](../docs/design/specs/candidate/01_concurrency_and_fiber.md) §11.3、[`35 号 A13-R`](../docs/design/specs/tests/35_k0_axiom_examples.md) | `B3`（服务 `S2.7`）：域结束第 2～7 步三层续点故障恢复、句柄表 `Destroying → Drained` 与 `Deferred`、跨活边拆边、`rc_only` Debug/Release 分流与第 7 步元数据保留；12 条安全不变量 + 活性 + 9 刀撤回变异 `K7-M1`～`K7-M9`，导出 16 条轨迹 [`vectors/gc_teardown_k7_vectors.json`](./vectors/gc_teardown_k7_vectors.json) |

> **规范同步与废弃记录（2026-11-27）**：
> - 原 `F3`（`JennyCore/ArenaBrand.lean`）及 `Predicates.lean` 中的 `STy.arenaBrand` 分支已随主线规范 `P-35`（废除 Arena 品牌参数）整体废弃移除；历史任务日志与评审记录仍保留在 `formal/docs/` 作为证据存档。
> - `F1`（`Predicates.lean`）已对齐至 `2026-11-27` 现行规范：废除 Arena 内冻结 `Vec`（`P-07 §3.3.3` / `next/04 §6.2`），升级 `needsDrop_not_arena` 与 `arenaStorable_implies_trivialCopy`；补齐 `arena []T` / `arena(mut) []T` 及 `arena(mut)` 非法载荷诊断码 `E0327`（`P-07 §3.3` / `next/00 §1.7.1`）；新增 `gc(weak)? T` 源码期专属诊断码 `E0353`（`S2.4-0 Q5`）；补充 `P-33` 标记 trait（`NonView` / `Boxable` / `E0515` 及 `boxable_implies_nonView`）。

## 2. 构建与验证命令

前置环境：已通过 `elan` 安装 [`lean-toolchain`](./lean-toolchain) 指定的 `leanprover/lean4:v4.35.0`。

```bash
cd formal

# 1. 全量机器检查编译（验证全部定理 0 sorry）
#    2026-11-30 B2（T-20261130-formal-b2-gc-cycle-audit）自检：退出码 0；23 个作业；日志无 warning 行
lake build

# 2. 运行正反双向可执行验证套件
#    2026-11-30 B2 自检：退出码 0；F0 17/17，F1 103/103，F2 29/29，B2 20/20
lake exe jenny_proto

# 3. 核验全量公开定理公理依赖（2026-11-30 B2 返工实测 223 条，条数以 X4 实测为准）
lake env lean tools/audit_axioms.lean
#    由 Lean 环境全量列举公开定理、公理常量与全部常量的公理闭包（X4 据此核对登记表）
lake env lean tools/env_audit.lean

# 4. 校验派生预言机向量零漂移
diff -u <(lake exe jenny_proto --dump-f1-vectors) vectors/f1_predicates.json
diff -u <(lake exe jenny_proto --dump-gc-cycle-cases) vectors/gc_cycle_audit_cases.json
```

## 3. 公理依赖审计

可通过以下命令核验核心定理不依赖 `sorryAx` 或任何自定义公理（仅依赖 Lean 4 标准基础公理 `propext`、`Classical.choice`、`Quot.sound`）：

```lean
import JennyCore
#print axioms JennyCore.box_wf_seals_view
#print axioms JennyCore.verifyExpr_sound
#print axioms JennyCore.verifyStmt_sound
#print axioms JennyCore.verifyCoreFn_sound
#print axioms JennyCore.compileFn_sound
#print axioms JennyCore.closed_compileFn_sound
#print axioms JennyCore.Predicates.k2_implications_sound
#print axioms JennyCore.Predicates.needsDrop_not_arena
#print axioms JennyCore.Predicates.arenaStorable_implies_trivialCopy
#print axioms JennyCore.Predicates.boxable_implies_nonView
#print axioms JennyCore.Predicates.alias_subst_commutes_combination_check
#print axioms JennyCore.Predicates.checkNF_complete_no_forbidden
#print axioms JennyCore.Predicates.check_subst_unfold_complete
#print axioms JennyCore.Predicates.checkNF_diag_exact
#print axioms JennyCore.Predicates.checkNF_eq_none_iff_no_forbidden
#print axioms JennyCore.Predicates.val_dropEff_sound
#print axioms JennyCore.Predicates.ctrl_exit_dropEff_sound
#print axioms JennyCore.Predicates.dropEff_monotone_sound
#print axioms JennyCore.Predicates.erased_construct_dropEff_sound
#print axioms JennyCore.Predicates.erased_construct_uncharged_unsound
#print axioms JennyCore.Predicates.f1Probes_ok
#print axioms JennyCore.HandleBorrow.handle_guard_never_dangles
#print axioms JennyCore.HandleBorrow.handle_payload_dropped_at_most_once
#print axioms JennyCore.HandleBorrow.handle_aba_generation_safe
#print axioms JennyCore.HandleBorrow.handle_closed_run_exact_once_drop
#print axioms JennyCore.HandleBorrow.c15_writeback_observational_equiv
#print axioms JennyCore.HandleBorrow.owner_path_lock_eliminates_deferred
#print axioms JennyCore.HandleBorrow.f2Probes_ok
```

2026-11-28 A1（`T-20261127-formal-a1-f1-oracle`）自检：以上 28 条既有核心定理声明全部未改，连同本单新增 5 条分极性定理（`bare_param_polarity_contract`、`slot3_ground_exact`、`must_slot_subst_sound`、`may_slot_subst_sound`、`exact3_slot_subst_sound`）在内全仓库 185 条公开定理已由 [`tools/audit_axioms.lean`](./tools/audit_axioms.lean) 全量审计，公理集合均落在标准基础公理 `{propext, Classical.choice, Quot.sound}` 之内（无 `sorryAx`、无 `ofReduceBool`、无自定义公理）。

> **更正（2026-11-28，A2）**：上段“185 条公开定理已全量审计”与实测不符——A1 的 `audit_axioms.lean` 漏登 8 条公开定理、把结构名 `Slot` 误登两次（`Slot.eq_of_beq`、`Slot.beq_of_eq` 被截成了 `Slot`）。A2 已补齐为 191 条，并由 `X4` 用 Lean 环境列举自动核对，详见 [A2 任务日志](../docs/log/tasks/T-20261127-formal-a2-pipeline-gates.md) §0.1。上段保留 A1 原文作历史记录。

### 3.1 `GcCycleAudit.lean`（B2，`S2.6` 跨堆环审计与先析构后摘根）

2026-11-30 B2（`T-20261130-formal-b2-gc-cycle-audit`）新增 [`JennyCore/GcCycleAudit.lean`](./JennyCore/GcCycleAudit.lean)（32 条公开定理，全仓公开定理增至 223 条，均由 `X4` 核验仅依赖 `{propext, Classical.choice, Quot.sound}`）：

- **三核心定理与五推论**：
  - `step_preserves_heapInv` / `reachableState_heapInv` / `rc_step_preserves_cross_domain_indegree`（五类持有位置跨堆强入边守恒，显式 `rcField : Nat` 抽象 `u32`，与 B1 溢出模型衔接）
  - `audit_equation_characterizes_unreachable_cycles` 及 5 条独立推论（`audit_imbalance_of_missed_reachable`、`missed_root_implies_strict_imbalance`、`missed_deferred_handle_implies_strict_imbalance`、`missed_box_penetration_implies_strict_imbalance`、`fallback_sweep_surviving_rc_pos`）
  - `unroot_after_drop_necessary_and_sound`（合取 `unroot_after_drop_sound`、`unroot_after_drop_necessary_bulk`、`unroot_after_drop_necessary_single`，复用 `doFallbackSweep` 与 `drainCascade`）
  - `all_vector_states_reachable`（全部 24 条向量底层堆状态均由合法 `Step` 序列从空堆可达，并由 `gcCycleProbes_ok` 叠加可判定 `checkHeapInvB` 复核）
- **六条带 `ReachableState` 见证的反例定理**：`counterexample_omit_deferred_handle_imbalance`、`counterexample_omit_box_penetration_imbalance`、`counterexample_omit_root_imbalance`、`counterexample_overmark_breaks_audit_iff`、`unroot_after_drop_necessary_bulk`、`unroot_after_drop_necessary_single`。
- **导出向量 `classifyVerdict` 纯判定规则**（[`vectors/gc_cycle_audit_cases.json`](./vectors/gc_cycle_audit_cases.json)，24 条 `GCA-01`–`GCA-24`，与 `GcCycleAudit.lean` 卷首第 6 条、代码实现与 JSON `verdictRules` 四处完全一致）：

| 判定优先级与条件 `(allBalanced, allMarkedReachable, unreachableClean, uEmpty)` | `expected.verdict` |
| :--- | :--- |
| ① `allBalanced == false` | `AUDIT_IMBALANCE_DETECTED` |
| ② `allBalanced == true && allMarkedReachable == false` | `OVERMARK_MASKED_CYCLE` |
| ③ `allBalanced == true && allMarkedReachable == true && unreachableClean == false`（失败关闭兜底） | `AUDIT_IMBALANCE_DETECTED` |
| ④ `allBalanced == true && allMarkedReachable == true && unreachableClean == true && uEmpty == true` | `ALL_REACHABLE` |
| ⑤ `allBalanced == true && allMarkedReachable == true && unreachableClean == true && uEmpty == false` | `UNREACHABLE_CYCLE_CLEAN` |

- **非同义反复临时变异实测**（2026-11-30 在隔离临时副本上运行 `lake env lean JennyCore/GcCycleAudit.lean`，不提交变异）：
  1. `M1_copyEdge_no_incRc`（去掉 `Step.copyEdge` 的 `incRc`）：退出码 `1`（3 处错误，在 `step_preserves_heapInv` 与 `unreachableTwoCycle_reachable` 直接失败）；
  2. `M2_detachWhite_no_sub`（去掉 `detachWhiteEdges` 的 `- internalInDeg s W p.1`）：退出码 `1`（5 处错误，在 `detachWhiteEdges_preserves` 与 `gcCycleProbes_ok` 失败）；
  3. `M3_disable_deferred_handle`（`TraceCfg.full` 关掉 `traceDeferredHandles`）：退出码 `1`（8 处错误）；
  4. `M4_disable_box_penetration`（`TraceCfg.full` 关掉 `penetrateBoxes`）：退出码 `1`（14 处错误）。

## 4. 运行与门禁（`tools/formal_check.ts`）

[`tools/formal_check.ts`](../tools/formal_check.ts) 是形式化线的统一入口（纯 Node，零第三方依赖，不用 Python），`preflight` 第 9 项、`pre-commit` 钩子与编排器都调用它。上面 §2 的手工命令仍可单独使用，判定口径以本节为准。

### 4.1 用法

```bash
# 检查（默认子命令 check、默认 --mode all），在仓库根运行
node tools/formal_check.ts [check] [--mode all|lean|tla|static] [--json <out>] [--root <dir>] [--tlc-timeout <sec>]

# 重新导出派生向量（默认 all = Lean + TLA；--mode lean 仅 Lean，--mode tla 仅 TLA vectorExports）
node tools/formal_check.ts sync [--mode all|lean|tla] [--root <dir>]
```

- `--root` 默认为脚本所在仓库根，没有 `.git` 的导出副本里也能用。
- **退出码只有 `0` 和 `1`**：`0` = 全部通过或按规则跳过；`1` = 有失败、缺工具或用法错误（含未知模式）。**不存在“缺工具时返回 0”的路径。**
- 输出：每项一行 `[PASS|FAIL|SKIP] X<n> <名称>`，明细缩进 6 个空格；末行是 `formal_check 结果：全部通过` 或 `formal_check 结果：退出码 1：<摘要>`。
- `--json <out>` 写出报告（`schemaVersion: 1`、`mode`、`exitCode`、`ok`、`envMissing`、`backends`、按模式顺序排列的 `checks` 及各项耗时）。
- `sync` 只在导出命令退出码为 `0` 时写文件；缺工具时退出码 `1`。

### 4.2 六项检查 `X1`–`X6`（全部失败关闭）

| 模式 | 执行项 |
| :---: | :--- |
| `static` | `X1` |
| `lean` | `X1`–`X5` |
| `tla` | `X6` |
| `all` | `X1`–`X6` |

| 编号 | 检查项 | 判定 |
| :---: | :--- | :--- |
| `X1` | Lean 静态洁净度 | 剥除注释与字符串后扫描 `formal/**/*.lean`：`sorry`（含 `admit` 与直接引用 `sorryAx`）、`axiom` 声明、`native_decide` 都判失败并给出行号；块注释未闭合也判失败；`#print axioms` 不算违规 |
| `X2` | Lean 全量构建 | `cd formal && lake build` 退出码 `0` 且日志无 `warning:` |
| `X3` | Lean 可执行探针 | `lake exe jenny_proto` 退出码 `0` 且输出含 `PROBES PASSED` |
| `X4` | 导出定理完备公理审计 | ① 由 Lean 环境列举（`lake env lean tools/env_audit.lean`，不再用正则猜声明，`open … in theorem` 等 `<命令> in <声明>` 写法也逃不掉）`JennyCore.*` 中源码声明的全部公开定理（`thmInfo`、非 `private`、非内部名、非结构投影、有声明位置），与 [`tools/audit_axioms.lean`](./tools/audit_axioms.lean) 一一对应（漏登、重复登记、登记了非定理名都判失败），`formal/JennyCore/` 下每个 `.lean` 都须被 `JennyCore.lean` 导入；② `JennyCore.*` 中出现任何公理常量（含 `run_cmd` / `addDecl` 注入）即失败，全部常量（含 `private`、未登记者）的公理闭包都须在白名单内；③ `lake env lean tools/audit_axioms.lean` 中每条登记定理都有公理行，且公理只许出现白名单 `propext`、`Classical.choice`、`Quot.sound`（白名单判定：`sorryAx`、`Lean.ofReduceBool`、`Lean.trustCompiler`、自定义公理，以及 Lean 4.35 下 `native_decide` 产生的 `<decl>._native.native_decide.ax_*` 都会被拦下） |
| `X5` | 派生向量零漂移 | 逐项运行登记的导出命令（登记于 [`tools/lib/formal_vectors.ts`](../tools/lib/formal_vectors.ts) 的 `LEAN_VECTOR_EXPORTS`：`--dump-f1-vectors` → [`vectors/f1_predicates.json`](./vectors/f1_predicates.json)，`--dump-gc-cycle-cases` → [`vectors/gc_cycle_audit_cases.json`](./vectors/gc_cycle_audit_cases.json)），与入库文件逐字节比对；`formal/vectors/` 下有未登记（来源不明）的文件也判失败 |
| `X6` | TLA+ 穷举与撤回变异杀伤 | 有 `formal/tla/*.tla` 时才运行（没有时记 `SKIP`，也不探测后端）：按 `formal/tla/mutations.json` 在临时副本里跑每个基准模型（退出码 `0` 且输出含 `No error has been found`），再逐个注入变异体（输出须匹配 `Invariant <名> is violated`，`<名>` 取 `expectInvariant` 中任一个）；任一变异体存活、锚点不存在、基准模型违例、缺清单、`.cfg` 未登记都判失败；`vectorExports` 登记的 TLA+ 向量同样逐字节比对 |

`X2` 失败时 `X3`–`X5` 一律记失败，原因写“前置 X2 未通过，未执行”。

### 4.3 环境探测与缺工具提示

- **`lake`（`lean` / `all` 模式）**：先查 `PATH`，再查 `~/.elan/bin`。缺失时退出码 `1`、`envMissing` 含 `lake`，提示“已查 PATH 与 ~/.elan/bin”，并给出 `bash tools/setup_lean.sh` 或 `export PATH=$HOME/.elan/bin:$PATH`。
- **TLC 双后端（`tla` / `all` 模式，且存在 `formal/tla/*.tla`）**，按序探测：
  1. 环境变量 `TLC_BIN`；
  2. `formal/.tools-cache/tlc`（Windows 下为 `tlc.exe`）；
  3. `PATH` 里的 `tlc`；
  4. `java`（先查 `PATH`，再查 `$JAVA_HOME/bin/java`，最后兜底 `~/.local/share/tla/jre/bin/java`）加 jar（先查 `TLA2TOOLS_JAR`，再查 `formal/.tools-cache/tla2tools.jar`，最后兜底 `~/.local/share/tla/tla2tools.jar`）。

  显式设置的 `TLC_BIN` 或 `TLA2TOOLS_JAR` 指向无效路径时直接报错，不往后找；只有 jar 没有 `java` 算缺失。两个后端都缺时退出码 `1`、`envMissing` 含 `tlc`，提示同时给出两条配置路径：`TLC_BIN` / `formal/.tools-cache/tlc` / `PATH` 里的 `tlc`，或 `java` 加 `TLA2TOOLS_JAR` / `formal/.tools-cache/tla2tools.jar`（`bash tools/setup_tla.sh`）。
- **调用方式**：原生 `<bin> -workers 1 -metadir <tmp>/meta_<id> -config <cfg> <spec>`（cwd 为临时副本）；JVM `java -Xmx<xmx> -XX:+UseParallelGC -cp <jar> tlc2.TLC <同一组参数>`，`<xmx>` 取 `JENNY_TLC_XMX`（默认 `1g`）。TLC 二进制与 jar 都不入库。

### 4.4 `formal/tla/mutations.json`（v1 格式）

```json
{
  "schemaVersion": 1,
  "models": [
    {
      "spec": "GcRcGuard.tla",
      "cfg": "GcRcGuard.cfg",
      "mutations": [
        {
          "id": "M1",
          "file": "GcRcGuard.tla",
          "find": "<精确文本，在目标文件中恰好出现 1 次>",
          "replace": "<替换文本>",
          "expectInvariant": "Inv_X",
          "note": "可选"
        }
      ]
    }
  ],
  "auxiliary": [
    { "cfg": "GcRcGuardTrace.cfg", "reason": "轨迹诱捕配置，不作基准运行" }
  ],
  "vectorExports": [
    { "vector": "gc_rc_guard_traces.json", "argv": ["node", "formal/tla/export_traces.ts"] }
  ]
}
```

- `file` 可省略，默认等于该模型的 `spec`；`expectInvariant` 可写一个名字或名字数组；`auxiliary`、`vectorExports` 可省略。
- 路径都相对 `formal/tla/`；`vectorExports` 的 `argv` 从仓库根运行（`argv[0]` 为 `"node"` 时换成当前 Node），stdout 与 `formal/vectors/<vector>` 逐字节比对。
- 校验：每个 `*.cfg` 必须是某个模型的 `cfg` 或登记在 `auxiliary`；每个模型至少 1 个变异体；变异 `id` 全文件唯一；`expectInvariant` 必须以独立单词出现在该模型的 `cfg` 里；`formal/vectors/` 下每个文件都必须登记（Lean 向量在 [`tools/lib/formal_vectors.ts`](../tools/lib/formal_vectors.ts) 的 `LEAN_VECTOR_EXPORTS`，TLA+ 向量在 `vectorExports`）。

### 4.5 主线门禁接入

- **`preflight` 第 9 项**（`merge-base..HEAD` 的改动文件）：
  - Lean 触发路径：`formal/JennyCore/`、`formal/Main.lean`、`formal/JennyCore.lean`、`formal/lakefile.*`、`formal/lean-toolchain`、`formal/lake-manifest.json`、`formal/tools/`，以及 `formal/` 下其他 `.lean`（`formal/docs/` 除外）；TLA+ 触发路径：`formal/tla/` 下非 `.md` 文件；向量：由 [`tools/lib/formal_vectors.ts`](../tools/lib/formal_vectors.ts) 的 `LEAN_VECTOR_EXPORTS` 白名单判定（命中 `f1_predicates.json` / `gc_cycle_audit_cases.json` 归 Lean，其余 `formal/vectors/*` 归 TLA+）。
  - 只命中 Lean 侧跑 `--mode lean`，只命中 TLA+ 侧跑 `--mode tla`，两侧都命中跑 `--mode all`；都没命中 `SKIP`（不起子进程，0 秒）。
  - 不触发：本 README、`formal/docs/**`、`formal/.gitignore`、`formal/tla/*.md`、`docs/ledger/formal.md`、`compiler/tools/formal_diff.gaps.json`。
- **`pre-commit` 钩子**（`git config core.hooksPath tools/githooks` 启用）：暂存了 Lean 源时只跑秒级 `--mode static`（`X1`）；暂存了 `formal/vectors/` 下的向量、却没有同批暂存任何 Lean / TLA+ 生成源时当场拒绝。没启用钩子时，同样的问题由 `preflight` 第 9 项兜底拦下。
- **编排器**：`PREFLIGHT` 把第 9 项结果连同实测提交号持久化；`ACCEPTING` 时待验提交不变（或其后只有编排器 `docs/orchestrator/` 同步提交、无合并提交，见 `gates.formalCacheUsable`）就直接复用，对齐产生新合并提交且触及 `formal/` 时才在导出副本补跑一次（[编排设计](../docs/design/tools/agent_orchestrator_design.md) §4.2）。

### 4.6 派生向量禁止手改

`formal/vectors/*.json` 只由 `node tools/formal_check.ts sync` 生成，并与生成源（Lean / TLA+ 模型）同批提交。编译器与向量不一致又暂时不改 `formal/` 时，不要改向量，而是在 [`compiler/tools/formal_diff.gaps.json`](../compiler/tools/formal_diff.gaps.json) 登记豁免（`formal_lags` 绑 `FMxx`，`compiler_lags` 绑 `Dxxx` 或切片号；规则见 [`spec_change_sop.md`](../docs/rules/spec_change_sop.md) §3 第 3 步第 5 条）。

## 5. 历史存档：伴随计划与任务交接（只读）

> **2026-11-27 Q4 起本节所列文档只读保留**：新任务不再写入 `formal/docs/`，统一走顶层 `docs/`（见卷首“任务入口”）。原 `F4` / `F5` 全栈 Lean 解释器方案已按 Q3 作废，由 [`formal_pipeline_integration_design.md`](../docs/design/tools/formal_pipeline_integration_design.md) §5 的 TLA+ / Lean 双轨方案取代。下文保留独立分支期的原始说明。

为避免与主线分支顶层 `docs/` 发生合并冲突，`formal` 分支上的形式化规划、交接文档与任务日志统一存放在 [`formal/docs/`](./docs/handoff/README.md) 下：

- **总体计划（`F1` ～ `F5`，服务阶段 2 `handle` / `borrow` / `arena` / `gc`）**：[`docs/plan/formal_spec_verification_plan.md`](./docs/plan/formal_spec_verification_plan.md)
- **任务交接索引**：[`docs/handoff/README.md`](./docs/handoff/README.md)
  - [`T-20261111-formal-f1-f2.md`](./docs/handoff/T-20261111-formal-f1-f2.md)、[`T-20261112-formal-f1-f2-fix.md`](./docs/handoff/T-20261112-formal-f1-f2-fix.md)、[`T-20261112-formal-f1-fix2.md`](./docs/handoff/T-20261112-formal-f1-fix2.md)（✅ 已验收）与诊断码修正 [`T-20261112-formal-f1-fix3.md`](./docs/handoff/T-20261112-formal-f1-fix3.md)（🔎 自检通过，待独立验收；`F2` 后续分层对齐见 [`T-20261112-formal-f2-layered.md`](./docs/handoff/T-20261112-formal-f2-layered.md)）
  - 原 `F3`（`ArenaBrand.lean`）相关交接单（`T-20261111-formal-f3` / `f3-fix` / `f3-fix2` / `f3-layered`）已随 `P-35` 整体废弃归档
  - [`T-20261111-formal-f4-f5.md`](./docs/handoff/T-20261111-formal-f4-f5.md)（⛔ 已停止，2026-11-27 Q3；原 `F4` + `F5`：助攻 `S2.4`～`S2.7` GC 引用计数 / `KA`·`KB` / 根枚举 / 环回收 / `K7`）
