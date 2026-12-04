# `T-20261112-formal-f1-f2-fix` 独立复验与公理审计报告（`F1`/`F2` 返工收口）

- **验收方 / 日期：** `antigravity`，2026-11-12
- **被验任务：** [`T-20261112-formal-f1-f2-fix`](../handoff/T-20261112-formal-f1-f2-fix.md)（实施方：`grok-impl`，任务日志：[`T-20261112-formal-f1-f2-fix.md`](../log/tasks/T-20261112-formal-f1-f2-fix.md)）
- **前置报告：** [`2026-11-12_f1_f2_acceptance.md`](./2026-11-12_f1_f2_acceptance.md)
- **被验提交：** `formal` 分支 `9d982c1c`（返工实现）+ `a1af1712`（自检日志与交接汇总）
- **验收结论：** **✅ 通过（已验收）**——首轮查出的 2 项 Blocker、2 项 Major、1 项 Minor 全部在状态机转移与类型检查器根源处完成修复，12 条核心定理全部零 `sorryAx`、零自定义 `axiom` 机器检查通过，准予推进 `F3`（[`T-20261111-formal-f3.md`](../handoff/T-20261111-formal-f3.md)）。

---

## 1. 独立复验实测与公理审计

在 `formal/` 提交态 `a1af1712` 上独立执行全量构建、可执行探针与内核公理审计：

| 核验项 | 实测命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| Lean 4 全量构建 | `lake build` | `Build completed successfully (21 jobs)`，0 错误、0 警告 | ✅ |
| 探针可执行套件 | `lake exe jenny_proto` | 退出码 `0`：`F0` `17/17`、`F1` `64/64`、`F2` `29/29`、必测探针名核对 `13/13` 全绿 | ✅ |
| 禁用词扫描 | 扫描 `formal/**/*.lean` 中 `sorry / admit / axiom / unsafe / implemented_by / extern / native_decide` | 除 `Soundness.lean` 顶部注释外 **0 命中** | ✅ |
| 12 条核心定理公理审计 | 无 BOM UTF-8 临时文件运行 `lake env lean` 执行 `#print axioms` | 仅依赖 Lean 4 标准公理 `[propext, Classical.choice, Quot.sound]`，**零 `sorryAx`、零自定义 `axiom`** | ✅ |
| 分支与目录隔离 | `git diff --name-only 669c05aa..a1af1712` | 7 个改动文件全部位于 `formal/` 下，未触碰 `compiler/`、顶层 `docs/` 或 `MEMORY.md` | ✅ |

**12 条核心定理 `#print axioms` 实测明细：**

- `JennyCore.Predicates.k2_implications_sound` → `[propext]`
- `JennyCore.Predicates.alias_subst_commutes_combination_check` → `[propext]`
- `JennyCore.Predicates.dropEff_monotone_sound` → `[propext]`
- `JennyCore.Predicates.erased_construct_dropEff_sound` → `[propext]`
- `JennyCore.Predicates.f1Probes_ok` → `[propext]`
- `JennyCore.HandleBorrow.handle_guard_never_dangles` → `[propext, Classical.choice, Quot.sound]`
- `JennyCore.HandleBorrow.handle_payload_dropped_at_most_once` → `[propext, Classical.choice, Quot.sound]`
- `JennyCore.HandleBorrow.handle_aba_generation_safe` → `[propext, Quot.sound]`
- `JennyCore.HandleBorrow.handle_closed_run_exact_once_drop` → `[propext, Classical.choice, Quot.sound]`
- `JennyCore.HandleBorrow.c15_writeback_observational_equiv` → `[propext]`
- `JennyCore.HandleBorrow.owner_path_lock_eliminates_deferred` → `[propext, Classical.choice, Quot.sound]`
- `JennyCore.HandleBorrow.f2Probes_ok` → `[propext]`

---

## 2. 首轮问题逐项闭环核验

对照 [`2026-11-12_f1_f2_acceptance.md`](./2026-11-12_f1_f2_acceptance.md) §3、[`05_handle_and_runtime_borrow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) 与 [`handle_unique_ownership_and_weak_split_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)（`P-20`）逐项核查源码：

1. **[Blocker-1] `Deferred` 槽禁签发新守卫 + 运行期错误与编译期诊断分离 —— ✅ 已根治**
   - [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 188–194、226–245 行：`enterDeferred` 将 `slot` 置为 `.deferred` 并推进 `gen := satInc e.gen`；`observeGet` 统一检查 `e.slot != .live || h.gen != e.gen || h.tyTag != e.tyTag`，非 `Live` 或代际/类型标签失配一律写回当前局部 `idx := nullIdx` 并返回运行期 `.err .invalid`（对应 `HandleError.Invalid`）。
   - 首轮反例已固化为必测探针 `"bindRead dropOwner bindRead = Invalid"`（第 1950–1955 行），验证在 `Deferred` 槽上再次 `.get` 必然返回 `.err .invalid` 且不增加 `readers`。
2. **[Blocker-2] 多槽四态 `HandleTable`、读写互斥、ABA 安全、`u32::MAX` 饱和退役与闭合精确一次析构 —— ✅ 已根治**
   - `Slot` 完整覆盖 `free | live | deferred | retired` 四态，双槽 `e0, e1` 配合双局部 `h1, h2` 支持真实空闲槽重分配（`stepAlloc`）与饱和永久退役（`gen == u32Max` 析构后入 `.retired` 永不回 `.free`，即便经 `Deferred` 路径也在归零时由 `afterDrop` 转 `.retired`）。
   - `get` / `getMut` / `releaseRead` / `releaseWrite` 完整建模共享读锁与独占写锁冲突（冲突返回 `.err .borrowed`），全称归纳定理 `handle_guard_never_dangles`、`handle_aba_generation_safe`、`handle_payload_dropped_at_most_once` 与 `handle_closed_run_exact_once_drop` 全部在任意 `ops : List Op` 上非平凡成立；`stepDropOwner` 校验 `e.ownerAlive`，封死二次退场。
3. **[Major-1] `C15` 惰性写回与 `P-20 §3.1` 词法路径锁接入主状态机 —— ✅ 已闭环**
   - `wipe` 仅将当前观测局部的 `idx` 改写为 `nullIdx`（`u32::MAX`），不读取或拷贝表内 `gen`；
   - `LexSync` 直接定义在主状态机 `World.e0` 上，建模 `pair` / `pair.owner` 前缀锁与词法深度 `lexDepth`（拦截持守卫期间的 `ownPair`、`assignOwner`、`dropPath`、`escape` 报 `E0202`），全称归纳证明 `owner_path_lock_eliminates_deferred`：词法受控序列下 `w'.e0.slot ≠ .deferred` 恒成立。
4. **[Major-2] `F1` 借用投影权限与擦除构造点 `DropEff` 前移收费 —— ✅ 已根治**
   - [`Predicates.lean`](../../JennyCore/Predicates.lean) 第 1305–1328 行：`Access` 拆分为 `fieldRead | readMethod | fieldWrite | mutMethod | ownMethod`；`borrow T` 对 `fieldWrite | mutMethod` 报 `E0106`、对 `ownMethod` 报 `E0211`；`.handle _` / `.handleOwn _` / `.handleOwnOpt _` 直接投射均报 `E0339`。
   - 第 1068–1107 行：移除 `.sharedWeak` 误收费；新增 `Construct` 覆盖 `newGc`、`newShared`、`eraseHeapDyn`、`eraseGcDyn`、`newHeapFn`、`newGcFn`，由 `erased_construct_dropEff_sound` 证明擦除载体自身 `dropEff = []` 且构造/擦除点前移收费覆盖运行期析构效果。
5. **[Minor-1] 双重可空嵌套 `E0302` —— ✅ 已根治**
   - `optOuter`（第 816–824 行）对 `.opt _`、`.heapOpt _`、`.gcOpt _`、`.handleOwnOpt _` 统一优先报 `E0302`，4 条正交探针全部通过。

---

## 3. 非阻塞观察项（供主线 `S2.2` 实施对照，不阻塞准出）

- **[Minor-Obs-1] `C15` 空值判等返回通道与定理量化粒度说明：**
  1. [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 中 `c15_writeback_observational_equiv`（第 1910 行）以双副本场景 `c15Scenario = true`（`rfl`）陈述，通用代际失配不改表状态的部分由全称引理 `handle_aba_generation_safe`（第 1508 行）承担；
  2. 模型中的 `observeNull`（第 247 行）将空/失效分支与 `observeGet` 统一编码为 `.err .invalid` 以复用同一 `Trace` 类型。主线 `S2.2` 实现 `h == null` / `h != null` 与 `w1 == w2`（[`05_handle_and_runtime_borrow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §1.2、[`P-20` §6.2](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)）时，注意判等操作执行 C15 惰性写回后返回普通 **`bool`**（空或失效句柄对 `== null` 返回 `true`，两个空/失效弱柄判等返回 `true`），**不抛 `HandleError.Invalid`**。

---

## 4. 准出结论与主线移交摘要

- **`F1` + `F2` 状态：** **✅ 已验收**（累计 `F0` `17/17` + `F1` `64/64` + `F2` `29/29` 共 110 项机器检查探针与 18 条零 `sorry` 核心定理）。
- **可供主线 `S2.2-0` / `S2.2` 直接消费的成果：**
  1. [`Predicates.lean`](../../JennyCore/Predicates.lean) 的 3 条编译器防御项（`predicates.ts` 拆分 `handle(own)`、`shared(atomic)` / `Atomic` 门控原子标量、`Vec<i64>` C-31 冻结片段边界）及 64 条组合/投影/`DropEff` 对抗探针；
  2. [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 的四态 `HandleTable`（`Free / Live / Deferred / Retired`）、`Deferred` 禁新借、读写互斥、ABA 代际校验与词法路径锁零分支快路径模型及 29 条探针。
- **下一步：** 由 `grok-impl` 在 `formal` 分支启动 **`F3`**（[`T-20261111-formal-f3.md`](../handoff/T-20261111-formal-f3.md)，助攻 `S2.3` Arena / `KR` / 品牌检查消除）。
