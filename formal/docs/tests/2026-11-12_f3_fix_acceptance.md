# `T-20261112-formal-f3-fix` 独立复验与公理审计报告（`F3` 返工收口）

- **验收方 / 日期：** `antigravity`，2026-11-12
- **被验任务：** [`T-20261112-formal-f3-fix`](../handoff/T-20261112-formal-f3-fix.md)（实施方：`grok-impl`，实施日志：[`T-20261112-formal-f3-fix.md`](../log/tasks/T-20261112-formal-f3-fix.md)，对应首轮验收报告：[`2026-11-12_f3_acceptance.md`](./2026-11-12_f3_acceptance.md)）
- **被验提交：** `formal` 分支 `ca1da9cf`（返工实现）+ `920c86b4`（返工日志与交接汇总）
- **验收结论：** **✅ 通过**（首轮验收拦下的 2 项 Blocker 与 2 项 Major 已全部在唯一数据结构与状态机根源闭环；163 条导出定理全量 `#print axioms` 审计仅依赖 `[propext, Quot.sound]` 或零公理，`F3` 67/67 探针全绿，准出通过，可进入 [`T-20261111-formal-f4-f5`](../handoff/T-20261111-formal-f4-f5.md)）

---

## 1. 独立复验实测与全量公理审计

在 `formal/` 提交态 `920c86b4` 上独立执行全套核验命令：

| 核验项 | 实测命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| Lean 4 全量构建 | `lake build` | `Build completed successfully (23 jobs)`，0 错误、0 警告 | ✅ |
| 探针可执行套件 | `lake exe jenny_proto` | 退出码 `0`：`F0` `17/17`、`F1` `64/64`、`F2` `29/29`、`F3` **`67/67`**（必测名 `20/20`）全绿 | ✅ |
| 禁用词扫描 | 扫描 `formal/**/*.lean` 中 `sorry / admit / axiom / unsafe / implemented_by / extern / native_decide / set_option` | 除 `Soundness.lean` 顶注释外 **0 命中** | ✅ |
| 163 条定理全量公理审计 | 无 BOM UTF-8 临时文件运行 `lake env lean` 对 `ArenaBrand.lean` 全部 **163 条导出 `theorem`** 逐条执行 `#print axioms` | `Unexpected axiom lines: 0`——仅出现 `[propext, Quot.sound]`、`[propext]` 或零公理，**零 `sorryAx`、零 `Classical.choice`、零 `ofReduceBool`、零自定义 `axiom`** | ✅ |
| 分支隔离与相对链接 | `git diff --name-only 59cdecbd..920c86b4` + 递归校验 `formal/**/*.md` 相对链接 | 5 个改动文件全部位于 `formal/` 下；`formal/` 内 **0 断链** | ✅ |

**关键导出定理 `#print axioms` 核验摘录：**

- `JennyCore.ArenaBrand.brand_check_elision_sound` → `[propext, Quot.sound]`
- `JennyCore.ArenaBrand.arena_kr_deferred_free_sound` → `[propext, Quot.sound]`
- `JennyCore.ArenaBrand.arena_mut_alias_type_safe` → `[propext, Quot.sound]`
- `JennyCore.ArenaBrand.arenaStorableP07_implies_trivialCopy` → `[propext]`
- `JennyCore.ArenaBrand.static_brand_implies_active_slot` → **零公理（`does not depend on any axioms`）**
- `JennyCore.ArenaBrand.host0_brand_target` / `host1_brand_target` / `param_brand_target` / `ptr_agrees_target` → **零公理**
- `JennyCore.ArenaBrand.join_unequal_clears_elision` / `loop_back_clears_elision` → `[propext]`
- `JennyCore.ArenaBrand.raw_opt_alias_type_confusion` / `raw_sum_alias_type_confusion` / `raw_view_dangling_after_free` → **零公理**
- `JennyCore.ArenaBrand.requiredF3_present` / `f3Probes_ok` → `[propext]`

---

## 2. 首轮 4 项阻碍问题的逐项闭环核验

对照 [`2026-11-12_f3_acceptance.md`](./2026-11-12_f3_acceptance.md) §3 与返工交接单 [`T-20261112-formal-f3-fix.md`](../handoff/T-20261112-formal-f3-fix.md) 代码级逐行审查 [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean)（5,678 行）：

1. **[Blocker-1] 空洞定理与死常量布尔字段 → ✅ 根本解决**
   - `World`（第 678–700 行）已彻底移除永不置真的 `typeConfused`、`danglingView`、`elisionDiverged` 布尔装饰；`Trace`（第 3880–3889 行）引入真实 `.fault (f : Fault) (w : World)` 分支（`Fault := typeConfusion | danglingView`），`traceInv (.fault _ _) := False`。
   - `Entry`（第 132–141 行）携带结构化字段 `optField : Option Nat`、`sumField : SumPayload`、`sliceData : List Nat`：
     - 底层微操作 `readOptInPlace` / `readSumInPlace` / `readViewPhys`（第 910–960 行）在原位可空窄化被 `clearOptField` 置空、原位变体借用被 `flipSum` 改写标签、或槽释放后读视图时真实产生 `.typeConfusion` / `.danglingView`（定理 `raw_opt_alias_type_confusion`、`raw_sum_alias_type_confusion`、`raw_view_dangling_after_free` 及探针 `raw opt in place typeConfusion`、`freed view is danglingView`）；
     - 表层 `Op`（第 4218–4426 行）拦截 `mutSelf → E0325`、平凡对象 `takeView → E0325`、原位可空窄化读 `inPlaceOpt → E0329`，而按位拷贝路径 `copyOpt` / `matchCopy` 与持 `KR` 的视图读取 `takeView + readView`（`ViewOk` 保证 `viewOn = some sid → readers > 0 → cells ≠ none`）在 `arena_mut_alias_type_safe`（第 5350–5368 行）中机器证明满足 `noFault (run ops w) ∧ noFault (derefUnchecked w') ∧ noFault (stepReadView w')`。
2. **[Blocker-2] 静态免检偷看运行期状态与品牌传播漏洞 → ✅ 根本解决**
   - 静态判定 `brandHit`（第 717–718 行）、`brandElide`（第 832–837 行）、`canElideStatic`（第 840–841 行）及 `focusBrandHit` / `stepImplicit`（第 4114–4118、4343–4344 行）**只读取编译期可见的宿主作用域存活标记、品牌化标记、静态品牌相等与 `proven`**，零处读取运行期 `phase / gen / cells / ptr.slot`。
   - `WInv`（第 776–795 行）建立了完整的生成式品牌不变式（`HostOk`、`ParamOk`、`PtrOk`、`VerOk`、`distinct`）与 `brandTarget` 对齐定理（第 3763–3879 行），纯从 `WInv` 构造性推出 `static_brand_implies_active_slot` 与 `deref_eq : canElideStatic w = true → derefUnchecked w = derefChecked w`（第 4039–4045、5312–5332 行）。
   - 无品牌 `alloc` 不再越权置 `proven := true`（探针 `unbranded alloc rejects unchecked` → `E0329`）；`stepNarrow` 校验 `host.branded == true`（否则 `E0330`）；`stepEnter` 要求宿主存活并铸造新版本形参品牌，`stepRetag` 拒绝空指针（`Invalid`）与异域指针（`BrandMismatch`）；`stepJoin` 改为双品牌输入 `joinBrand b1 b2`。
3. **[Major-1] 单槽瓶颈与 `gc` 路径品牌展宽缺失 → ✅ 根本解决**
   - `ArenaTable` 升级为两槽 `SlotId := s0 | s1`（胖指针槽位 `Option SlotId`），当 `s0` 因活跃 `KR` 转入 `DeferredFree` 时，`stepRebind` 在空闲槽 `s1` 正常铸造存活新宿主（探针 `deferred rebind other slot stays alive`），且两活品牌域之间 `narrowTo` 返回真实 `BrandMismatch`（探针 `narrow foreign = BrandMismatch`）。
   - 新增 `.readViaGc`（对应 [`04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.5 经 `gc` 对象路径读取品牌字段自动展宽），清除静态品牌与免检标记（探针 `gc path read widens brand`：后续 `derefUnchecked → E0329`，`derefChecked` 仍成功）。
4. **[Major-2] `arena(mut) []Vec<i64>` 混合漏判 → ✅ 根本解决**
   - 在不改动已验收 [`Predicates.lean`](../../JennyCore/Predicates.lean) 的前提下，定义了裁撤冻结 `Vec` 的 `arenaStorableP07` 并构造性证明 `arenaStorableP07_implies_trivialCopy`（第 191–275 行），通过 `SpecRegime = .next04 | .p07` 分流载荷门禁 `checkPayload`：在 `.next04` 与 `.p07` 两种规格下，`arena(mut) []Vec<i64>` 均被拒绝报 `E0327`（探针 `arena(mut) []Vec<i64> next04 = E0327`、`arena(mut) []Vec<i64> p07 = E0327`）。

---

## 3. 模型边界登记（非阻碍项，供下游知悉）

1. **有限槽位与单代表视图槽容量：** 模型固定为两槽 `s0 | s1`（第三块同时存活的域在两槽均未回到 `Freed` 时停在 `.stuck`），且 `World` 用单个 `viewOn : Option SlotId` 代表当前受检视图并在 `releaseKr` 时清空（任意多读者 `readers : Nat` 下的底层非空保活已由 `arena_kr_deferred_free_sound` 的 `readers > 0 → cells ≠ none` 独立覆盖）。
2. **可供主线 `S2.3` 直接复用的资产：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 的 67 条可执行正反探针（覆盖全部 kill 点、跨品牌 `E0321`、静态/动态窄化、延迟释放、代际饱和退役、`gc` 路径品牌展宽、别名写安全与 `P-07` 切片门禁）及 `S2.3` 动工前 `P-07 §3.3` 合入确认清单。

---

## 4. 准出结论与下一步

- `T-20261112-formal-f3-fix` **通过独立验收**，`F3` 形式化验证切片正式收口。
- 下一步可启动阶段 2 最后一组形式化任务 `F4` + `F5`：[`T-20261111-formal-f4-f5.md`](../handoff/T-20261111-formal-f4-f5.md)（`gc` 精确引用计数、`KA`/`KB` 保活读写守卫、`S2.6` 四类根枚举审计判据、后备环回收与 `K7` 域结束续点状态机）。
