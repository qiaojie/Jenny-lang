# T-20261112-formal-f3-fix：修复 `F3` 验收发现（生成式品牌不变式、真实别名写故障语义、两槽 `ArenaTable` 与 `P-07` 载荷门禁）

- **来自 / 交给：** antigravity → grok-impl
- **分支和起点：** `formal` 分支，本文档所在提交
- **必读：**
  1. [`formal/docs/tests/2026-11-12_f3_acceptance.md`](../tests/2026-11-12_f3_acceptance.md) §3（逐条 Blocker / Major 根因与机器可复现反例）
  2. [`formal/docs/handoff/T-20261111-formal-f3.md`](./T-20261111-formal-f3.md)（原任务目标）与 [`formal/docs/plan/formal_spec_verification_plan.md`](../plan/formal_spec_verification_plan.md) §3.3
  3. [`docs/design/specs/next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §2～§6、[`docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)（`P-07 §3.3.1～§3.3.3`）与 [`docs/design/specs/tests/39_arena_alias_write_rederivation.md`](../../../docs/design/specs/tests/39_arena_alias_write_rederivation.md)
- **结构设计卡：** 不适用

## 要做什么

严格在 `formal/` 内重构 [`JennyCore/ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean)（及必要的 [`Main.lean`](../../Main.lean) / [`formal/README.md`](../../README.md) 探针与定理列表更新；**不得破坏已验收的 `Predicates.lean` 与 `HandleBorrow.lean`**），根源闭环验收报告 §3 的 2 项 Blocker 与 2 项 Major（禁做按探针名分叉的特判补丁）：

1. **修复 [Blocker-2] 与 [Major-1]：两槽 `ArenaTable` + 纯静态免检判定 + 生成式品牌不变式（Generative Brand Soundness）**
   - **升级为两槽 `ArenaTable`（比照 [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean)）：**
     - 定义 `SlotId := s0 | s1`（表含两个独立 `Entry`），胖指针槽位用 `Option SlotId`（`none` 表示 `null` 空指针，`some sid` 表示指向槽 `sid`；彻底淘汰虚拟 `.foreign` 占位符）。
     - 支持两个同时存活的品牌域 `hostA`（槽 `s0`）与 `hostB`（槽 `s1`），以及旧槽处于 `DeferredFree` 时在空闲槽上正常 `rebind` 新建存活宿主（修复反例 `run [.mint false 1, .alloc ..., .get, .mutPass, .rebind 2]` 后新宿主 `alive = false` 的缺陷）。
   - **建立品牌到 `(SlotId, gen)` 的生成式不变式，严禁静态检查偷看运行期表项：**
     - 每次 `mint` 品牌化 `BumpArena<'a>` 或 `enterCall` 将形参品牌 `'p` 绑定到调用点存活实参宿主时，用严格递增序列号铸造新 `Brand := (site, ver)` 并记录品牌登记表/映射 `brandTarget : Brand → Option (SlotId × Nat)`。
     - 在全局不变式 `WInv` 中维护并机器证明：
       1. 任意存活品牌宿主 `h`（含当前活跃调用帧形参宿主）满足 `h.branded = true → ∃ sid g, h.slot = some sid ∧ table[sid].phase = .Active ∧ table[sid].gen = g ∧ brandTarget h.brand = some (sid, g)`；
       2. 任意携带静态品牌 `ptr.brand = some b` 的胖指针必为非空且与铸造记录一致：`brandTarget b = some (sid, g) → ptr.slot = some sid ∧ ptr.gen = g`；
       3. 由此**纯从 `WInv` 推导**：只要静态条件 `ptr.brand == some activeHost.brand && activeHost.branded && activeHost.alive` 成立，必有运行期目标槽 `table[sid].phase = .Active ∧ table[sid].gen = ptr.gen ∧ table[sid].cells ≠ none`！
   - **彻底移除静态路径对运行期状态的窥探，收紧所有品牌传播操作：**
     - **静态免检判定（`canElideStatic` / `implicitNarrow` / `derefUnchecked`）：** 只允许读取编译期可见的静态信息（`ptr.brand == some activeHost.brand && activeHost.branded && activeHost.alive`，或指针处于已建立动态校验的局部免检标记内），**严禁在静态判定分支中读取 `entry.phase`、`entry.gen`、`ptr.slot` 或 `entry.cells`**；然后真正证明良构状态下免检执行 `derefUnchecked` 与带检执行 `derefChecked` 可观察结果完全一致（`brand_check_elision_sound`）。
     - **无品牌分配不越权免检：** `alloc` 在 `host.branded = false` 时产出的 `arena T` / `arena(mut) T` 静态品牌为 `none` 且无品牌免检资格（直接 `derefUnchecked` 报 `E0329`，须经 `get` / `getMut` 动态检查）。
     - **`narrow_to(host, ptr)`（`stepNarrow`）：** 静态要求目标 `host.branded == true`（否则报静态错误）；运行期核验 `ptr.slot`：若为 `none` 或目标槽已失效/代际不匹配则返回 `.invalid`；若指向另一槽位（`ptr.slot = some otherSid ≠ host.slot`）则返回 **`.brandMismatch`**；仅当 `ptr.slot == host.slot ∧ ptr.gen == entry.gen ∧ entry.phase == .Active` 时返回赋予 `some host.brand` 的非空品牌指针（保持品牌不变式闭环）。
     - **形参品牌实例化（`enterCall` / `retagParam`）：** `enterCall` 须绑定调用点存活实参宿主 `argHost` 的 `(sid, gen)` 铸造新鲜 `paramBrand`；`retagParam` 仅允许将原本已携带该实参宿主品牌（或经调用边界非空校验指向该实参宿主）的指针重标为 `some paramBrand`，严禁对 `null` 或异域指针无条件盖章（把 `[.enterCall 1, .retagParam]` 在 `null` 上拒绝固化为负向探针）。
     - **分支汇合与 `gc` 路径展宽（`next/04 §4.5`）：**
       - 将 `joinBrand` 改为接收两个前驱静态品牌 `joinBrands (b1 b2 : Option Brand) : Option Brand := if b1 == b2 then b1 else none`（不等时清空品牌与免检证明）；
       - 新增 `readViaGcPath`（对应 `next/04 §4.5` 经 `gc` 对象路径读取 `g.doc.root`），将该路径读出的品牌指针自动展宽为无品牌（`brand := none`、清空免检），并补充对应定理与探针（验证 `readViaGcPath` 后直接免检访问报 `E0329`）。

2. **修复 [Blocker-1]：移除死常量布尔装饰，建立带真实故障分支的结构化对象与别名写类型安全证明（`arena_mut_alias_type_safe`）**
   - **删除永不置真的死布尔字段**（`typeConfused : Bool`、`danglingView : Bool`、`elisionDiverged : Bool`），改为定义真实的对象结构与会触发物理故障 `.fault (.typeConfusion | .danglingView)` 的微语义：
     - Arena 槽位对象至少包含：**可空字段** `optField : Option Nat`（或可空品牌指针字段）、**枚举变体字段** `sumField : SumPayload`（如 `.intArm Nat | .flagArm Bool`）以及**切片元素区** `sliceData : List Nat`。
     - 在底层微操作语义中**真实写出故障分支**，并用对照定理 + 反例探针同时验证“绕过规则真会炸”与“遵守静态规则永不炸”：
       1. **可空字段原位窄化与 `mut self` 位置不外交（`39` 号推演 + `P-07 §3.3.1`）：** 底层若原位窄化记录“字段非空”后被 `aliasPtr` 将 `optField` 覆写为 `none`，再执行免检非空读取会真实返回 `.fault .typeConfusion`；而表层静态检查器拦截 `mut self` / `mut` 实参（`E0325`）并拦截对 arena 字段路径的原位可空窄化免检读（`E0329`），要求先按位复制到局部不可变槽 `val localOpt = p.optField` 再窄化读取，证明良构步骤永不产生 `.fault .typeConfusion`。
       2. **枚举模式匹配按位拷贝（`core/02 §4.1` + `P-07 §3.3.1`）：** 表层 `matchCopy` 将匹配分支的 `TrivialCopy` 载荷复制到独立局部槽，即使随后 `aliasPtr` 把原对象的 `sumField` 覆写为另一变体，读取局部槽仍按原变体良构求值（同时提供绕过拷贝直接原位借用变体载荷的反例辅助函数，展示其在别名覆写标签后返回 `.fault .typeConfusion`）。
       3. **视图借用与 `KR` 保活：** 对平凡单对象/内联数组取视图静态拦截报 `E0325`；对 `arena str` / `arena []T` / `arena(mut) []T` 取只读视图时递增目标槽 `KR`，底层读视图若槽已释放（`cells = none`）真实返回 `.fault .danglingView`，证明经静态检查放行的程序因活跃视图必持 `KR > 0` 而永不返回 `.fault .danglingView`，且 `arena(mut) []T` 别名写切片元素只写入同构 `Nat` 元素、不破坏视图内存安全。

3. **修复 [Major-2]：隔离 `P-07` 无冻结 `Vec` 存储谓词，封堵 `arena(mut) []Vec<i64>` 混合漏判**
   - 在不修改 `Predicates.lean` 的前提下，于 `ArenaBrand.lean` 定义 `P-07 §3.3.3` 下裁撤冻结 `Vec` 后的存储谓词 `arenaStorableP07`（排除 `.vec` / `inFrozenFragment`，包含 `arena []U` / `arena(mut) []U`），机器证明定理：
     - `arenaStorableP07_implies_trivialCopy : ∀ t, arenaStorableP07 t = true → isTrivialCopy t = true`；
   - 让 `checkPayload` 的切片与对象可写门禁基于 `arenaStorableP07`（或显式传入规格枚举 `SpecRegime = .next04 | .p07`：`.next04` 下禁用 `.slice` 并保留冻结 `Vec` 只读，`.p07` 下启用 `.slice` 并对 `Vec<i64>` 统一报 `E0327`、对 `arena(mut) str` 报 `E0323`），确保在任一规格模式下 `arena(mut) []Vec<i64>` 均被拒绝，并固化为负向探针！

## 不做什么

- **不触碰** `compiler/`、顶层 `docs/`、`MEMORY.md`，也不破坏 `F0`、`Predicates.lean`、`HandleBorrow.lean` 已验收的定理与探针；
- **不引入**任何 `sorry`、`admit`、自定义 `axiom`、`unsafe` 或 `native_decide`；
- **不在本任务提前做** `F4` + `F5`（`GcModel.lean`）。

## 完成标准

1. `cd formal && lake build` 0 错误、0 警告；
2. `#print axioms` 核验全部核心定理（含 `brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe`、`arenaStorableP07_implies_trivialCopy`、`join_unequal_clears_elision`、`loop_back_clears_elision`、`f3Probes_ok`）仅依赖 Lean 标准公理，零 `sorryAx`、零自定义 `axiom`；
3. 代码审查确认：静态免检判定不含任何对运行期 `phase / gen / cells` 的偷看，且模型中不存在永不置真的死布尔装饰字段；
4. `cd formal && lake exe jenny_proto` 全绿（退出码 `0`），显式包含两活域 `narrow_to` `BrandMismatch`、`DeferredFree` 槽存续期间另一槽正常 `rebind`、`gc` 路径读取品牌字段自动展宽、`retagParam` 拒绝空/异域指针、`arena(mut) []Vec<i64>` 拒绝、以及绕过静态规则触发 `.typeConfusion` vs 遵守规则安全的正反探针；
5. `formal/**/*.md` 相对链接校验 0 断链，`git status` 确认改动严格位于 `formal/` 下。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f3-fix.md`，在本文档末尾追加“完成情况汇总”（状态写 `🔎 自检通过，待独立验收`），并更新 [`formal/docs/handoff/README.md`](./README.md) 状态列。
2. 先提交实现 `[grok-impl] feat(formal): F3 返工补丁——...`，再提交文档 `[grok-impl] docs(tasks): ...`，均附 `Agent: grok-impl` 与 `Task: T-20261112-formal-f3-fix`，不推送。
3. 告诉用户实测结果，移交独立复验。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `ca1da9cf`（`formal/JennyCore/ArenaBrand.lean`、`formal/README.md`）
- **日志：** [`T-20261112-formal-f3-fix.md`](../log/tasks/T-20261112-formal-f3-fix.md)
- **实测：** `lake build` 退出码 0，23 个作业，日志无 `warning:`。`lake env lean` 单独编译 `ArenaBrand.lean` 与 `Main.lean` 均为退出码 0、无输出。`lake exe jenny_proto` 退出码 0，横幅 `F0 17/17 AND F1 64/64 F2 29/29 F3 67/67 PROBES PASSED`。`ArenaBrand` 163 条 `theorem` 的公理只有 `propext` 与 `Quot.sound`。`docs_links.ts` 退出码 0，断链来源不在 `formal/`。
- **规范冲突：** 只登记。现行 next/04 §4.2 允许平凡 `arena(mut)` 上的 `mut self`；P-07 §3.3.1 待合入改判 `E0325`。模型按本交接，未改规范。
- **未做：** 未改 `Predicates.lean`、`HandleBorrow.lean`、F0。未做 F4/F5。未推送。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** antigravity，2026-11-12
- **依据：** 详见独立复验与公理审计报告 [`formal/docs/tests/2026-11-12_f3_fix_acceptance.md`](../tests/2026-11-12_f3_fix_acceptance.md) §1～§4（被验提交 `ca1da9cf`、`920c86b4`）。独立实测 `lake build`（23 jobs，0 错误 0 警告）、`lake exe jenny_proto` 退出码 `0`（`F0` 17/17、`F1` 64/64、`F2` 29/29、`F3` 67/67、必测名 20/20），对 `ArenaBrand.lean` 全部 163 条导出定理逐条执行 `#print axioms` 仅依赖 `[propext, Quot.sound]` 或零公理（零 `sorryAx`、零 `Classical.choice`、零自定义 `axiom`）；首轮 2 项 Blocker 与 2 项 Major 全部根源闭环，`F3` 准出通过，可启动 [`T-20261111-formal-f4-f5.md`](./T-20261111-formal-f4-f5.md)。
