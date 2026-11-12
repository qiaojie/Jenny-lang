# T-20261112-formal-f3-fix2：修复独立评审的两项 `F3` Blocker（写入不查代际、类型混淆故障不可达）

- **Agent：** antigravity
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`formal/docs/handoff/T-20261112-formal-f3-fix2.md`](../../handoff/T-20261112-formal-f3-fix2.md)、[`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../../tests/2026-11-12_f0_f3_independent_review.md) §3 Blocker-1 / Blocker-2 / m1
- **分支和起点：** `formal`，起点 `88d7d7a9` → 实现提交 `9acda009`

## 1. G0 基线实测

- `cd formal && lake build`：退出码 `0`（23 jobs，0 warning）
- `cd formal && lake exe jenny_proto`：退出码 `0`（`F0 17/17 AND F1 64/64 F2 29/29 F3 67/67 PROBES PASSED`）

## 2. G1 修复表（根因类、同类路径与修法性质）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 关闭结论 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Blocker-1：陈旧胖指针可借他人 `KR` 写进新域，模型判为成功 | 表层指针读写把槽级总计数 `krAt w sid != 0` 当作任意指针通行证，不核对当前指针 `gen`；`aliasClearOpt` / `aliasFlipSum` / `copyOpt` / `matchCopy` 亦未过指针代际与授权校验；底层写无代际失配故障 | `stepWrite`（`.write`、`.writeAlias`）、`stepRead`（`.readCopy`）、`stepAliasClear`（`.aliasClearOpt`）、`stepAliasFlip`（`.aliasFlipSum`）、`stepCopyOpt`（`.copyOpt`）、`stepMatchCopy`（`.matchCopy`）、`derefUnchecked`，以及 `grant*` / `dec*` / `finish*` / `alloc*` / `copyAlias` / `loadOther` / `saturate*` 的逐指针 `KR` 令牌维护 | 1. `Fault` 新增 `staleAccess`，`Entry` 记存活域诞生代际 `birthGen`（`EInv.active_birth` 约束 `Active` 时 `birthGen = gen`，`DeferredFree` 保持 `birthGen` 不变）；定义物理层 `domMatch` 与 `physWrite` / `physRead` / `physClearOpt` / `physFlipSum` / `physCopyOpt` / `physMatchCopy`，代际不符或槽非活/待释放时返回 `.fault .staleAccess`；新增裸操作 `Op.rawWriteAlias` 在九步序列上复现 `.fault .staleAccess`（`raw_stale_alias_write_run_fault`）。<br>2. `World` 维护逐指针 `KR` 令牌 `ptrKr` / `aliasKr : Option (SlotId × Nat)`（`WInv.ptrKr` / `aliasKr` 满足 `KrBindOk`）；表层唯一授权函数 `ptrAccessAuth` 仅接受当前指针自身 `proven`、品牌命中 `ptrBrandElide`、当前指针自身同槽同诞生代际 `ptrKrAuth`、或当步 `Active ∧ p.gen == e.gen` 动态校验 `ptrGenCheck`，统一覆盖全部 6 条表层读写/快照路径，失败返 `.err .invalid`（只读写仍返 `.E0324`）；证 `ptrAccessAuth_implies_domMatch` 接入 `step_preserves` 与 `arena_mut_alias_type_safe` | **根本**。表层读写授权唯一定义在 `ptrAccessAuth`，物理代际一致性唯一定义在 `domMatch`，一次覆盖全部 6 条指针读写/快照路径与 `derefUnchecked`，无按探针特判 | 探针与定理：`stale alias write with foreign KR = Invalid`（入 `requiredF3`）及 `surface_stale_alias_write_rejected`；配对裸故障 `raw stale alias write = staleAccess` 及 `raw_stale_alias_write_run_fault`；`deferred unheld alias write = Invalid`、`deferred KR holder still writes`、`stale alias clearOpt and flipSum = Invalid` | 自检关闭（待独立验收） |
| Blocker-2：`arena_mut_alias_type_safe` 的类型混淆分支空洞（`readOptInPlace` / `readSumInPlace` 在 `step` 中零调用） | `step` 无调用 `readOptInPlace` / `readSumInPlace` 的可达分支，也无划定“窄化/匹配须先按位复制”良构操作集的判定函数，导致 `run` 恒不可达 `.fault .typeConfusion` | 可空字段路径（`.copyOpt` + `.readLocalOpt`、`.inPlaceOpt` vs `.rawNarrowOpt` + `.rawReadOptInPlace`）与和类型变体载荷路径（`.matchCopy` + `.readLocalSum` vs `.rawBorrowSum` + `.rawReadSumInPlace`） | 1. `World` 增 `inPlaceOpt` / `inPlaceSum`（`WInv.noInPlace` 约束良构态为空）；`Op` 与 `step` 接入 `.rawNarrowOpt`、`.rawReadOptInPlace`（真实调用 `readOptInPlace`）、`.rawBorrowSum`、`.rawReadSumInPlace`（真实调用 `readSumInPlace`），无别名篡改时返回 `.ok`，穿插 `aliasClearOpt` / `aliasFlipSum` 后经 `run` 真实产生 `.fault .typeConfusion`（`raw_opt_in_place_run_type_confusion`、`raw_sum_in_place_run_type_confusion`）。<br>2. 定义 `ArenaAccessMode` 与表层安全判定函数 `arenaAccessAllowed`（诱导 `wfOp` / `wfOps`）；对满足 `wfOps ops = true` 的良构序列证明 `step_preserves`、`run_preserves`、`brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe`（显式覆盖全部三类 `Fault`），并证无过滤反定理 `unfiltered_ops_not_type_safe` 与 `unfiltered_raw_write_not_safe` | **根本**。按位复制准入规则唯一定义在 `arenaAccessAllowed`，运行期类型混淆唯一出口在 `readOptInPlace` / `readSumInPlace` 并真实接入 `step`；撤回 `arenaAccessAllowed` 后定理在语义与类型检查上双双失效 | 探针与 `run` 级定理：`run raw opt in place = typeConfusion`（`raw_opt_in_place_run_type_confusion`）、`run raw sum in place = typeConfusion`（`raw_sum_in_place_run_type_confusion`）、`unfiltered_ops_not_type_safe`、导出副本撤回变异构建失败 | 自检关闭（待独立验收） |

## 3. G2 先红复现记录

在修改 [`formal/JennyCore/ArenaBrand.lean`](../../../JennyCore/ArenaBrand.lean) 前，对评审报告 §3 Blocker-1 九步序列运行 `#eval`：

- 输入：`run [.mint false 1, .alloc .p07 payI64 true 5, .copyAlias, .dynDrop, .mint false 2, .mint false 3, .loadOther, .get, .writeAlias 99] init`
- 旧模型实跑输出：`.ok w`，其中 `w.e0.gen = 1`、`w.e0.cells = some 99`（`gen = 0` 的陈旧 `aliasPtr` 借另一指针 `.get` 产生的 `kr0 = 1` 成功覆写了 `gen = 1` 新域槽位，预期应为 `.err .invalid` 且 `e0.cells = some 0`，先红复现确认）。

## 4. G4 实现后实测、导出副本干净构建与两项撤回变异

### 4.1 工作区与导出副本（`git archive HEAD`）实测

1. `cd formal && lake build`：退出码 `0`（23 jobs，日志 0 warning 行）。
2. `cd formal && lake exe jenny_proto`：退出码 `0`，输出 `F0 17/17 AND F1 64/64 F2 29/29 F3 74/74 PROBES PASSED`（`F3` 由 `67/67` 增至 `74/74`，`requiredF3` 由 `20` 项增至 `21` 项）。
3. 导出提交 `9acda009`（`git archive --format=tar HEAD formal` 解压至仓库外临时目录 `%TEMP%\jenny_f3_fix2_g4`）从零执行 `lake build` 与 `lake exe jenny_proto`：`CLEAN_BUILD_EXIT=0`、`PROTO_EXIT=0`，`F0 17/17 AND F1 64/64 F2 29/29 F3 74/74 PROBES PASSED`。
4. 禁用词扫描：在 `formal/JennyCore/ArenaBrand.lean` 中扫描 `sorry`、`sorryAx`、`admit`、`axiom`、`native_decide`、`unsafe`、`implemented_by`、`extern`、`opaque`、`set_option`、`partial def`，命中 `0` 处。

### 4.2 撤回变异 1（Blocker-2 §2.3：放开表层先按位复制判定）

- **操作（仅在仓库外导出副本 `%TEMP%\jenny_f3_fix2_g4\formal\JennyCore\ArenaBrand.lean` 上执行）：**
  将 `def arenaAccessAllowed : ArenaAccessMode → Bool` 改为恒真 `fun _ => true`。
- **实测结果：** `lake build JennyCore.ArenaBrand` 退出码 **`1`**（失败）。
- **失败定理与报错位置：**
  - `JennyCore.ArenaBrand.step_preserves`（第 6095～6099 行）：`rawWriteAlias`、`rawNarrowOpt`、`rawReadOptInPlace`、`rawBorrowSum`、`rawReadSumInPlace` 五个分支全部出现 `unsolved goals: ⊢ traceInv (step ... w)`，连带阻断下游依赖它的 `run_preserves`、`brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe`（且在语义上 `rawOptTypeConfusionSeq`、`rawSumTypeConfusionSeq`、`staleAliasRawWriteSeq` 均使 `arena_mut_alias_type_safe` 成假命题，见 `unfiltered_ops_not_type_safe` 与 `unfiltered_raw_write_not_safe`）。

### 4.3 撤回变异 2（Blocker-1：把逐指针 `KR` 授权退回槽级 `krAt w sid != 0`）

- **操作（先还原导出副本，再在导出副本上修改）：**
  将 `ptrAccessAuth` 中的 `ptrKrAuth sid p pKr` 退回旧式的 `(krAt w sid != 0)`。
- **实测结果：** `lake build JennyCore.ArenaBrand` 退出码 **`1`**（失败）。
- **失败定理与报错位置：**
  - `JennyCore.ArenaBrand.ptrAccessAuth_implies_domMatch`（第 4511 行）：无法证明 `domMatch (entryAt w sid) p = true`；
  - `JennyCore.ArenaBrand.surface_stale_alias_write_rejected`（第 6276 行）：`run staleAliasSurfaceWriteSeq init` 穿过失守的表层门禁后直接落入 `physWrite` 触发 `.fault .staleAccess`，导致期望 `.err .invalid` 的命题化简为 `False`；
  - `JennyCore.ArenaBrand.requiredF3_present`（第 6610 行）与 `JennyCore.ArenaBrand.f3Probes_ok`（第 6612 行）：必测探针 `"stale alias write with foreign KR = Invalid"` 等归约不再等于 `true`。
- 变异验证完成后已彻底删除 `%TEMP%\jenny_f3_fix2_g4` 临时目录。

## 5. `#print axioms` 公理依赖审计

通过无 BOM UTF-8 脚本对 `ArenaBrand` 全部 **190 条显式 `theorem`** 执行 `lake env lean` 核验，`0` 条超出 `[propext, Quot.sound]`（无 `sorryAx`、无 `Classical.choice`、无 `ofReduceBool`、无自定义公理）。核心定理与本次新增定理实测输出：

```text
'JennyCore.ArenaBrand.brand_check_elision_sound' depends on axioms: [propext, Quot.sound]
'JennyCore.ArenaBrand.arena_kr_deferred_free_sound' depends on axioms: [propext, Quot.sound]
'JennyCore.ArenaBrand.arena_mut_alias_type_safe' depends on axioms: [propext, Quot.sound]
'JennyCore.ArenaBrand.ptrAccessAuth_implies_domMatch' depends on axioms: [propext]
'JennyCore.ArenaBrand.raw_stale_alias_write_run_fault' depends on axioms: [propext]
'JennyCore.ArenaBrand.surface_stale_alias_write_rejected' depends on axioms: [propext]
'JennyCore.ArenaBrand.raw_opt_in_place_run_type_confusion' depends on axioms: [propext]
'JennyCore.ArenaBrand.raw_sum_in_place_run_type_confusion' depends on axioms: [propext]
'JennyCore.ArenaBrand.unfiltered_ops_not_type_safe' depends on axioms: [propext]
'JennyCore.ArenaBrand.unfiltered_raw_write_not_safe' depends on axioms: [propext]
'JennyCore.ArenaBrand.requiredF3_present' depends on axioms: [propext]
'JennyCore.ArenaBrand.f3Probes_ok' depends on axioms: [propext]
```

## 6. 交接单第 3 条顺带对账（`m1`：`gen = u32Max - 1` 退役时机，只登记不改语义）

按交接单要求，对 `ArenaBrand` 在 `e.gen = u32Max - 1 = 4294967294` 时的两条销毁路径执行 `#eval` 实跑对账（不修改模型退役语义）：

- **安静销毁路径（`readers = 0`，调用 `killQuiet e`）：**
  `killQuiet` 先判定 `if e.gen == u32Max then .Retired else .Freed`，再令 `gen' = satInc e.gen`。在 `e.gen = 4294967294` 时实跑结果为：
  `phase = Phase.Freed, gen = 4294967295 (u32Max), dropCount = 1`（尚未进入 `.Retired`，待该槽以 `gen = u32Max` 再次 `mint` 并再次销毁时才进入 `.Retired`）。
- **延迟销毁路径（`readers = 1`，先 `killDefer e` 再由最后一个读者 `finishEntry`）：**
  `killDefer` 先令 `gen := satInc e.gen = 4294967295 (u32Max)` 并置 `phase := .DeferredFree`；随后 `finishEntry` 检查 `if e.gen == u32Max then .Retired else .Freed`，实跑结果为：
  `phase = Phase.Retired, gen = 4294967295 (u32Max), dropCount = 1`（当轮即退役）。
- **对账结论：** 与独立评审报告 `m1` 在 `HandleBorrow` 上测到的现象完全同构——在 `gen = u32Max - 1` 边界上，`killQuiet` 与 `killDefer + finishEntry` 的退役时机相差 1 代（前者还能以 `gen = u32Max` 再分配一轮，后者直接退役）。两条路径均保持 `EInv.retired_gen`（`phase = .Retired → gen = u32Max`）且不破坏安全定理；按交接单约束仅在此登记实测结果，不自行修改语义，留待用户对规范边界细节统一裁定。
