# `T-20261111-formal-f1-f2` 独立验收与公理审计报告（`F1` 谓词组合 + `F2` 句柄借用）

- **验收方 / 日期：** `antigravity`，2026-11-12
- **被验任务：** [`T-20261111-formal-f1-f2`](../handoff/T-20261111-formal-f1-f2.md)（实施方：`grok-impl`，实施日志：[`T-20261111-formal-f1-f2.md`](../log/tasks/T-20261111-formal-f1-f2.md)）
- **被验提交：** `formal` 分支 `529c5931`（实现）+ `a60f4696`（日志与汇总）
- **验收结论：** **❌ 不通过**（构建与公理零污染全部达标，`F1` 捕获到 3 项高价值主线规范/编译器预警；但 `F2` 的 `HandleTable` 运行期状态机存在违反 `P-20 §3.2` 的 Blocker 建模漏洞与过度平凡化缺口，`F1` 亦有 2 项 `P-20` 投影/擦除收费缺口，须先经返工单 [`T-20261112-formal-f1-f2-fix`](../handoff/T-20261112-formal-f1-f2-fix.md) 收口后再进入 `F3`）

---

## 1. 独立复验实测与公理审计

在 `formal/` 提交态 `a60f4696` 上独立执行全套核验命令：

| 核验项 | 实测命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| Lean 4 全量构建 | `lake build` | `Build completed successfully (21 jobs)`，0 错误、0 警告 | ✅ |
| 探针可执行套件 | `lake exe jenny_proto` | 退出码 `0`：`F0` `17/17`、`F1` `46/46`、`F2` `20/20` 全绿 | ✅ |
| 禁用词扫描 | 扫描 `formal/**/*.lean` 中 `sorry / admit / axiom / unsafe / implemented_by / extern / native_decide` | 除注释行外 **0 命中** | ✅ |
| 核心定理公理审计 | 无 BOM UTF-8 临时文件运行 `lake env lean` 执行 9 条 `#print axioms` | 仅依赖 Lean 标准内核公理 `[propext, Classical.choice, Quot.sound]`，**零 `sorryAx`、零自定义 `axiom`** | ✅ |
| 分支隔离与断链 | `git diff --name-only 16a85cad..a60f4696` + `node compiler/tools/docs_links.ts` | 8 个改动文件全部位于 `formal/` 下；`formal/` 内 **0 断链** | ✅ |

**`#print axioms` 逐条核验记录：**

- `JennyCore.Predicates.k2_implications_sound` → `[propext]`
- `JennyCore.Predicates.alias_subst_commutes_combination_check` → `[propext]`
- `JennyCore.Predicates.dropEff_monotone_sound` → `[propext]`
- `JennyCore.Predicates.f1Probes_ok` → `[propext]`
- `JennyCore.HandleBorrow.handle_guard_never_dangles` → `[propext, Classical.choice, Quot.sound]`
- `JennyCore.HandleBorrow.handle_payload_dropped_at_most_once` → `[propext, Quot.sound]`
- `JennyCore.HandleBorrow.c15_writeback_observational_equiv` → `[propext, Classical.choice, Quot.sound]`
- `JennyCore.HandleBorrow.owner_path_lock_eliminates_deferred` → `[propext, Quot.sound]`
- `JennyCore.HandleBorrow.f2Probes_ok` → `[propext]`

---

## 2. 确认有效的主线规范 / 编译器预警（`F1` 实战产出）

独立对照主线 [`compiler/src/verify/predicates.ts`](../../../compiler/src/verify/predicates.ts) 与规范卷核查，`grok-impl` 在 [`Predicates.lean`](../../JennyCore/Predicates.lean) 形式化过程中捕获的三项发现全部属实，可直接移交主线 `S2.2-0` 防御：

1. **计划书全称命题反例（`Vec<i64>` 冻结片段例外）：**
   - [`formal_spec_verification_plan.md`](../plan/formal_spec_verification_plan.md) §3.1 原写 `NeedsDrop(τ) ⇒ ¬ArenaStorable(τ)`。在现行 [`next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) C-31（`P-07 §3.3` `arena []T` 替换前，`FROZEN_STORABLE = {"Vec"}`）下，`Vec<i64>` 同时满足 `NeedsDrop = true` 与 `ArenaStorable = true`。[`Predicates.lean`](../../JennyCore/Predicates.lean) 修正为 `needsDrop τ = true → arenaStorable τ = false ∨ inFrozenFragment τ = true` 并给出反例探针 `vec_i64_needsDrop_and_arena`，准确反映了现行规范。
2. **`predicates.ts` 尚未拆分 `handle T` 与 `handle(own) T`（`S2.2-0` 必改点）：**
   - 核查 [`predicates.ts`](../../../compiler/src/verify/predicates.ts) 第 432、463、588 行：`case "handle"` 目前未检查 `t.params.includes("own")`，把 `handle(own) T` 判为 `needsDrop = NO`、`arenaStorable = YES`、`classifyStorage = "trivial"`。`S2.2-0` 落地 [`handle_unique_ownership_and_weak_split_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)（`P-20`）§2.4 时须同步在这三处按 `own` 修饰符分流（`UniqueMove ∧ NeedsDrop ∧ ¬ArenaStorable`）。
3. **`predicates.ts` 中 `shared(atomic) U` 与 `Atomic<F>` 对病态内层无条件给 `Send = YES`（`S2.2-0` 健全性加固点）：**
   - 核查 [`predicates.ts`](../../../compiler/src/verify/predicates.ts) 第 499、513、540、554 行与 [`next/02_concurrency_and_fiber.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §5.1 第 7″ / 16 行：`shared(atomic) U` 与 `Atomic<U>` 在 `send` / `sync` 中未检查 `U` 是否为原子可用标量即直接返回 `YES`，而 `treeOnly` / `domainBound` / `mayContainStrongGc` 却对内层递归归纳。若下游在组合合法性拒绝前对病态类型（如 `shared(atomic) (borrow i64)` 或 `Atomic<gc i64>`）查询 `K-2`，会同时得到 `TreeOnly = YES`（或 `DomainBound = YES`）与 `Send = YES`，破坏 `K-2` 蕴含不变量。建议主线在 `predicates.ts` 中同步门控原子标量条件。

---

## 3. 验收发现的问题分级清单（阻碍准出项）

对照交接单 [`T-20261111-formal-f1-f2.md`](../handoff/T-20261111-formal-f1-f2.md) 完成标准及 [`next/05_handle_and_runtime_borrow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`handle_unique_ownership_and_weak_split_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)（`P-20`），发现 **2 项 Blocker、2 项 Major、1 项 Minor**：

### [Blocker-1] `F2` `bindDyn` 允许在 `Deferred`（属主已销毁）槽位上继续签发新守卫，直接违反 `P-20 §3.2`

- **位置：** [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 119–121 行
- **规范依据：** [`P-20` §3.2 第 2.1 条](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) 明确规定：`handle(own) T` 在 `borrow != 0` 时退场，槽转入 `Deferred` 态并**当场 `gen++`**，此后**任何既有 `handle T` 调 `.get()` / `.get_mut()` 均因代际不匹配返回 `HandleError.Invalid`，绝不允许再产生任何新守卫**；只有已存活的守卫继续持有至归零后执行 `T.drop`。
- **问题根因：** `HandleBorrow.lean` 未建模句柄值自身的 `(idx, gen)` 与表项 `entry.gen` 比对，且 `bindDyn` 分支仅检查 `s.slot == .retired || !s.payload || s.dropped || s.writer`，漏判了 `s.slot == .deferred`。
- **机器可复现反例（`lake env lean` 实测）：**
  ```lean
  #eval JennyCore.HandleBorrow.run .lax [.bindDyn, .dropOwner, .bindDyn] JennyCore.HandleBorrow.init
  -- 实测输出：
  -- Trace.ok { slot := Slot.deferred, gen := 1, guardDepth := 2,
  --            payload := true, dropped := false, dropCount := 0,
  --            owner := false, ..., readers := 2 }
  ```
  属主 `dropOwner` 已退场、`slot` 已进入 `.deferred`、`gen` 已自增到 `1`，随后第二次 `.bindDyn` 竟然成功把 `guardDepth` 和 `readers` 增加到 `2`！此外，运行期借用失败被编码成了编译期静态错误码 `.E0202`，而非运行期可恢复 `HandleError.Invalid | HandleError.Borrowed`（[`next/05` §2.1](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)）。

### [Blocker-2] `F2` 将多槽 `HandleTable` 过度简化为单槽布尔状态，缺失写守卫互斥、空闲链表 ABA 复用 vs `Retired` 永久退役、以及闭合轨迹精确一次析构证明

- **位置：** [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 38–96、112–165、373–390 行
- **问题详情：**
  1. **写借用（`get_mut` / `borrow(mut) T`）完全虚设：** `HSt` 虽定义了 `writer : Bool := false`（第 74 行）并在 `handle_guard_never_dangles` 中陈述 `(readers > 0 → writer = false) ∧ (writer = true → readers = 0)`，但 **`Op` 中没有任何操作能将 `writer` 置为 `true` 或释放写守卫**！`writer` 在整个状态机中恒为死常量 `false`，RefCell 式读写互斥（读与写、写与写冲突返回 `HandleError.Borrowed`）实际未建模、未非平凡证明。
  2. **混淆 `Free`（空闲可复用）与 `Retired`（`gen == u32::MAX` 永久退役，`M-V4-02`），缺失多槽 `HandleTable` 与 `(idx, gen, tyTag)` ABA 保护：** `Slot` 只有 `live | deferred | retired` 三态，没有 `free` 态与 `alloc` 重分配操作；`doDrop`（第 95 行）在 `gen = 0 < u32Max` 时也一律置为 `.retired`。因此，槽位释放回 freelist 后以新 `gen` 重分配、旧句柄 `(idx, oldGen, tyTag)` 访问新对象被代际号拦截（ABA 安全），以及 `gen == u32Max` 时转 `Retired` 永不回空闲链表的边界（`M-V4-02`）均未真正进入状态机。
  3. **缺少闭合轨迹精确一次析构（零泄漏，`dropCount = 1`）定理，且 `dropOwner` 未检查 `s.owner`：** 交接单要求同时证明“至多一次（`≤ 1`）”与“所有权及全部守卫退场的闭合运行下精确一次（`= 1`）”；当前仅证明了 `dropCount ≤ 1`（`handle_payload_dropped_at_most_once`）。此外 `dropOwner`（第 126 行）未检查 `s.owner == true`，对无属主的 `Deferred` 槽重复执行 `.dropOwner` 会再次递增 `gen`。

### [Major-1] `F2` 的 `C15` 惰性写回与 `P-20 §3.1` 属主路径锁同主状态机脱节

- **位置：** [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 114–118、444–468、555–579 行
- **问题详情：**
  1. **`C15` 模型脱节且写回语义失真：** `C15`（第 555 行）是脱离 `HandleTable` 的独立 5 字段玩具记录，`writeback` 将局部 `gen` 改写为 `tableGen`（而 [`next/05` §1.2 C15](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) 是将触发失效的该局部句柄槽惰性写回空表示 `idx = u32::MAX`，不拷贝表内 `gen`），且未在同一 `HandleTable` 上证明“多份副本 `h1`（已写回置空）与 `h2`（未写回旧代际）在任意后续表操作序列下均返回 `HandleError.Invalid` 且对表状态与用户自定义 `T.drop` 副作用完全等价”。
  2. **属主路径锁（`P-20 §3.1`）退化为单布尔位：** 未建模路径/前缀冲突（如 `pair.owner.get()?` 持守卫期间移动 `own pair` 或覆写 `pair.owner = ...` 报 `E0202`）与词法逃逸（外层声明 `var g` 接收内层块 `owner.get()?` 报 `E0202`），且 `owner_path_lock_eliminates_deferred` 在另一套裁剪版 `LexOp` 上证明，未直接连接回主 `HandleTable`（证明满足静态路径锁且未逃逸弱句柄的槽位在主状态机中恒有 `slot ≠ .deferred`）。

### [Major-2] `F1` 借用投影漏判 `borrow T` 调 `mut self`（`P20-R4`）、`handle(own)?` 直访（`P20-R3`）及擦除构造点 `DropEff`（`P-20 §3.4`）

- **位置：** [`Predicates.lean`](../../JennyCore/Predicates.lean) 第 1060–1078、1264–1294 行
- **问题详情：**
  1. **`P20-R4` 只读 `borrow T` 调用 `mut self` 方法未拦截：** `Access` 仅区分 `field | method | ownMethod`，未区分只读方法（`self`）/ 字段读与可变方法（`mut self`）/ 字段写；`project (.borrow _) .method` 返回 `.ok ()`，漏掉了只读守卫 `borrow T` 调 `mut self` 或写字段须报 **`E0106`** 的核心规则（[`P-20` §3.5 `P20-R4`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)、[`next/05` §2.2](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)）。
  2. **`P20-R3` `project` 漏列 `.handleOwnOpt _`：** 第 1271 行对 `.handle _ | .handleOwn _` 拦截 `.E0339`，但漏了 `.handleOwnOpt _`（未收窄的 `handle(own)? T` 同样不能直接投射载荷字段/方法）。
  3. **`P-20 §3.4` `constructCharge` 误收 `.sharedWeak`、漏收擦除载体（`heap dyn` / `gc dyn` / `heap fn` / `gc fn`）：** 第 1066 行对 `.sharedWeak _ t` 收取了 `dropEff d t`（`s.weak()` 只增 `weak_rc`，不构造 `T`）；相反，[`P-20` §3.4 第 6 行](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)最关键的健全性机制——把具体类型 `T` 擦除进 `heap dyn` / `gc dyn` 或把捕获环境 `Env` 装入 `heap fn` / `gc fn` 时，因擦除后析构点看不见具体 `T`/`Env`，**必须在擦除/闭包构造点前移收取 `DropEff(T)` / `DropEff(Env)`**——目前因 `heapDyn` 等为无参构造子而在 `constructCharge` 中落入 `_ => ∅` 未建模。

### [Minor-1] `F1` `STy` 双重可空嵌套未报 `E0302`

- **位置：** [`Predicates.lean`](../../JennyCore/Predicates.lean) 第 817–841 行
- **问题详情：** `comboCheck` 对 `.opt (.opt (.scalar .i64))`（`i64??`）返回 `none`（放行），对 `.opt (.handleOwnOpt t)` 返回 `.E0304` 而非嵌套可空 `E0302`。建议在 `optOuter` 中补齐嵌套可空拦截 `E0302`，使可空正交表彻底严密。

---

## 4. 处置与下一步

按协作规范“验收不通过：派新任务，写新的交接文档，不要重开旧文档”：

1. 在 [`T-20261111-formal-f1-f2.md`](../handoff/T-20261111-formal-f1-f2.md) 末尾追加“验收结论：不通过”；
2. 新建返工交接单 [`T-20261112-formal-f1-f2-fix.md`](../handoff/T-20261112-formal-f1-f2-fix.md) 指派给 `grok-impl`，集中修复上述 Blocker-1/2、Major-1/2 与 Minor-1；
3. 待 `T-20261112-formal-f1-f2-fix` 独立复验通过后，再启动 `F3`（[`T-20261111-formal-f3.md`](../handoff/T-20261111-formal-f3.md)）。
