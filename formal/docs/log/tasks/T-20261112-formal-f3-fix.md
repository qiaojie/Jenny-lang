# T-20261112-formal-f3-fix

- **任务：** 返工 [`T-20261112-formal-f3-fix`](../../handoff/T-20261112-formal-f3-fix.md)，闭环 [`2026-11-12 F3 验收`](../../tests/2026-11-12_f3_acceptance.md) 的 2 项 Blocker 与 2 项 Major。
- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `ca1da9cf`
- **范围：** `formal/JennyCore/ArenaBrand.lean`、`formal/README.md`。未改 `Predicates.lean`、`HandleBorrow.lean`、`Main.lean`、F0、`compiler/`、顶层 `docs/`、仓库 `MEMORY.md`。未推送。

## 交付

`ArenaBrand` 从单槽改成两槽 `ArenaTable`。胖指针槽位是 `Option SlotId`（`none` 为空指针）。`host0` 绑 `s0`，`host1` 绑 `s1`。品牌是 `(site, ver)`，每次 `mint` / `enterCall` 用 `serial + 1` 铸造。`brandTarget` 只读宿主字段里记下的 `(slot, boundGen)`。`canElideStatic` 只看品牌命中或动态 `proven`。免检与带检的可观察结果由 `brand_check_elision_sound` 从 `WInv` 推出。

槽对象带 `optField`、`sumField`、`sliceData`。绕过按位复制的原位读在别名改字段后返回 `.fault .typeConfusion`；`cells = none` 的视图读返回 `.fault .danglingView`。良构 `run` 的 `traceInv` 对 `.fault` 取 `False`，所以 `arena_mut_alias_type_safe` 证明的是良构步骤走不到这些故障，不是死布尔恒等。

`arenaStorableP07` 排除 `.vec`，并递归拒绝包在 `arena` / `arena(mut)` 里的 `Vec`。`checkPayload` 按 `SpecRegime` 分流：`.next04` 禁用切片、保留不可变冻结 `Vec`；`.p07` 启用切片。两种模式下 `arena(mut) []Vec<i64>` 都是 `E0327`。

## 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 关闭结论 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Blocker-2：单槽，`DeferredFree` 时无法再开活域；`retagParam` 给空指针盖章 | 表只有一个槽，品牌传播不看指针是否指向该宿主 | `mint` / `rebind` / `narrowTo` / `enterCall` / `retagParam` / `loadOther` / `joinBrand` / `loopBrand` / `readViaGc` | `SlotId := s0 \| s1`。旧槽 `DeferredFree` 时在空闲槽 `rebind`。`retagParam` 要求已带实参品牌，或 `pointsAtArg`（槽、相位、代际、对象都对上）。空指针与异域指针不盖章 | 根本。槽位与品牌传播只有这一套定义 | 两活域 `narrowTo` → `brandMismatch`；`DeferredFree` 期间另一槽 `rebind` 后 `host1.alive`；`retagParam` 拒绝空指针和异域指针；`[.enterCall, .retagParam]` 在死宿主上停在 `stuck` 且品牌仍为 `none` | 关闭 |
| Major-1：静态免检读运行期 `phase` / `gen`，汇合与 `gc` 路径仍能免检 | 免检条件和品牌寿命绑在运行期表项上 | `canElideStatic` / `derefUnchecked` / `implicitNarrow` / `joinBrand` / `loopBrand` / `widen` / `readViaGc` / 无品牌 `alloc` | 免检条件只读 `brandHit`（宿主存活、已品牌化、品牌相等）或 `proven`。`brand_check_elision_sound` 从 `WInv` 推出免检与带检结果相同。汇合不等、回边、`gc` 路径读都清空品牌与 `proven` | 根本。免检资格的唯一定义是 `canElideStatic` | 无品牌分配后 `derefUnchecked = E0329`；`readViaGc` 后同样 `E0329`，带检仍读到原值；回边清空后免检失败 | 关闭 |
| Blocker-1：`typeConfused` / `danglingView` / `elisionDiverged` 永不置真 | 类型安全定理比较的是恒假布尔，底层写不产生故障 | 可空原位读、枚举原位读、视图读、`mut self`、平凡 `takeView`、切片写 | 删除这三个字段。`readOptInPlace` / `readSumInPlace` / `readViewPhys` 在别名破坏或 `cells = none` 时返回真实 `.fault`。表层 `copyOpt` / `matchCopy` 读副本。`traceInv` 证明良构 `step` 不返回 `.fault` | 根本。故障只有 `Fault` 这一条出口，良构不可达由 `traceInv` 证明 | 绕过复制 → `.typeConfusion`；按位复制后别名改标签，局部槽仍是原值；`viewOn` 指向空槽 → `.danglingView`；持 `KR` 的 `arena str` 视图读到原值；释放最后读者时先清 `viewOn` | 关闭 |
| Major-2：`arena(mut) []Vec<i64>` 被放行 | 载荷门禁用了不区分切片与冻结 `Vec` 的 `arenaStorable` | `.next04` 与 `.p07` 的对象、切片、`arena str`、冻结 `Vec` | `arenaStorableP07` 排除 `.vec`。`checkPayload` 用 `SpecRegime`。定理 `arenaStorableP07_implies_trivialCopy` | 根本。P-07 门禁只在这一处判定。未改 `Predicates.lean`，冻结 `Vec` 例外仍留在那边 | `arena(mut) []Vec<i64>` 在两种模式下都是 `E0327`；`.next04` 不可变冻结 `Vec` 可存且 `proven = false`，可变为 `E0323` | 关闭 |

四项修法性质都是根本。没有临时补丁，没有退役计划。

## 规范冲突（只登记）

现行 [`next/04`](../../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.2 允许平凡 `arena(mut) T` 上的 `mut self`（持 `KR`）。P-07 §3.3.1 仍待合入，该节把 `mut self` / `mut` 实参 / 捕获改判 `E0325`。模型按交接：字段路径写合法；`mut self` 与平凡 `takeView` 为 `E0325`。本任务不改规范，也不改 `Predicates.lean`。

## 验收实测

| 命令 | 结果 |
| :--- | :--- |
| `cd formal; lake build` | 退出码 0。`Build completed successfully (23 jobs)`。构建日志无 `warning:` |
| `lake env lean JennyCore/ArenaBrand.lean` | 退出码 0，无输出 |
| `lake env lean Main.lean` | 退出码 0，无输出 |
| `lake exe jenny_proto` | 退出码 0。横幅 `F0 17/17 AND F1 64/64 F2 29/29 F3 67/67 PROBES PASSED`。原 `requiredF3` 二十个名字均在且为真 |
| `#print axioms`（`ArenaBrand` 全部 163 条 `theorem`） | 公理集合只有 `propext` 与 `Quot.sound`。无 `sorryAx`、无自定义 `axiom`、无 `Classical.choice`、无 `ofReduceBool`。抽查名含 `brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe`、`arenaStorableP07_implies_trivialCopy`、`join_unequal_clears_elision`、`loop_back_clears_elision`、`f3Probes_ok` |
| `node compiler/tools/docs_links.ts`（仓库根） | 退出码 0。「能确定的修复」「多个同名候选」「找不到目标」的来源都不在 `formal/` |

静态免检的判定条件是 `canElideStatic`（`brandElide || proven`）和 `focusBrandHit`。`brandHit` 只读宿主的 `alive`、`branded` 和品牌相等。判定条件不读 `phase`、`gen`、`cells`、`ptr.slot`。`derefUnchecked` 在条件为真之后才按槽读 `cells`，用来完成这次读；`WInv` 证明这一支走不到 `.fault`。世界状态里没有 `typeConfused`、`danglingView`、`elisionDiverged` 字段。

## 模型边界

- 同时存活的域最多两个。第三块域要等其中一个槽回到 `Freed`。
- 回边无条件清品牌和 `proven`。汇合品牌不等时清空，相等且等于当前指针品牌才保留。
- `kill` 把 `proven` 清掉。品牌免检仍取决于宿主是否还活着。
- 无品牌分配的 `proven` 为 `false`，直接免检是 `E0329`。
- 源码检索 `sorry` / `admit` / `axiom` / `unsafe` / `implemented_by` / `extern` / `native_decide` / `set_option`：`ArenaBrand.lean` 无匹配。

## jrt

未改 `compiler/`，未跑 `jrt`。
