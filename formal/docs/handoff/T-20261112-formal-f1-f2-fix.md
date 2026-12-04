# T-20261112-formal-f1-f2-fix：修复 `F1`/`F2` 验收发现（多槽 `HandleTable` 四态机、`Deferred` 禁新借、读写互斥、擦除 `DropEff`）

- **来自 / 交给：** antigravity → grok-impl
- **分支和起点：** `formal` 分支，本文档所在提交
- **必读：**
  1. [`formal/docs/tests/2026-11-12_f1_f2_acceptance.md`](../tests/2026-11-12_f1_f2_acceptance.md) §3（逐条 Blocker / Major / Minor 根因与反例）
  2. [`formal/docs/handoff/T-20261111-formal-f1-f2.md`](./T-20261111-formal-f1-f2.md)（原任务目标）与 [`formal/docs/plan/formal_spec_verification_plan.md`](../plan/formal_spec_verification_plan.md) §3.1～§3.2
  3. [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §1～§6 及 [`docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)（`P-20` §2.4、§3.1～§3.6）
- **结构设计卡：** 不适用

## 要做什么

严格在 `formal/` 内修改 [`JennyCore/HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean)、[`JennyCore/Predicates.lean`](../../JennyCore/Predicates.lean) 与 [`Main.lean`](../../Main.lean)，逐项闭环验收报告 §3 的全部发现（均为根本解决，禁做绕过探针的特判补丁）：

1. **修复 [Blocker-1] 与 [Blocker-2]：将 `HandleBorrow.lean` 升级为真实的多槽 `HandleTable` 四态状态机与 `(idx, gen, tyTag)` 句柄协议**
   - **表项四态与空闲链表复用 vs 永久退役（`M-V4-02`）：** 表项状态显式区分 `Free | Live | Deferred | Retired`（共 4 态）。`new handle` / `new handle(own)` 优先从 `Free` 槽复用（初始或上次正常释放后代际匹配的槽），分配出唯一属主令牌（或传统非拥有句柄）与 `(idx, gen, tyTag)`；当槽位完成载荷析构（`Live` 无借用时析构，或 `Deferred` 最后一个守卫退场时析构）时：
     - 若当前代际已达上限（`gen == u32Max`），槽转入 `Retired`，**永不回 `Free` 重分配**；
     - 否则槽转入 `Free`（确保后续重分配出的新对象使用严格递增的新代际，旧句柄 `(idx, oldGen, tyTag)` 触发代际不匹配返回运行期 `HandleError.Invalid`，证明 ABA 代际安全）。
   - **`Deferred` 态严禁签发任何新守卫（修复反例 `run .lax [.bindDyn, .dropOwner, .bindDyn]`）：**
     - 区分编译期诊断（如 `E0202`、`E0227`、`E0326`）与运行期 `.get()` / `.get_mut()` 返回的 `Result` 错误 `HandleError.Invalid | HandleError.Borrowed`（以及 legacy `destroy(h)` 在借用非零时触发的可恢复故障 `RUNTIME_BORROW_VIOLATION`）。
     - `handle(own) T` 退场时：若 `readers == 0 ∧ !writer`，立即执行 `T.drop`、`gen` 推进（或饱和转 `Retired`）并转 `Free`/`Retired`；若 `readers > 0 ∨ writer`，**当场推进 `gen`（至 `min (gen + 1) u32Max`）并转入 `Deferred`**。
     - `.get(h)` / `.get_mut(h)` 必须核验 `h.idx` 越界、`entry.slot == .live`、`h.gen == entry.gen`、`h.tyTag == entry.tyTag`；一旦槽处于 `Free | Deferred | Retired` 或 `h.gen ≠ entry.gen`，**一律返回 `HandleError.Invalid`**。把反例 `[bindRead h, dropOwner o, bindRead h]` 固化为必测负向探针，验证第二步 `bindRead h` 返回 `HandleError.Invalid`！
   - **真实建模共享读守卫（`borrow T`）与独占写守卫（`borrow(mut) T`）的 RefCell 互斥：**
     - 提供 `get(h)` / `releaseRead(g)` 与 `getMut(h)` / `releaseMut(g)` 两套守卫获取与退场转移：读借用要求 `!entry.writer`（否则返回 `HandleError.Borrowed`），写借用要求 `entry.readers == 0 ∧ !entry.writer`（否则返回 `HandleError.Borrowed`）。
     - 非平凡机器证明 `handle_guard_never_dangles`：对任意可达状态，所有存活读/写守卫指向的槽必为 `Live` 或 `Deferred` 且载荷存活未析构，且 `readers > 0 → writer = false`、`writer = true → readers = 0`；同时证明旧代际句柄在槽重分配后绝不可能读写新槽载荷（`handle_aba_generation_safe`）。
   - **至多一次析构 + 闭合运行精确一次析构（零泄漏）：**
     - 为每次分配实例跟踪 `dropCount`（且 `dropOwner` 只能消费仍存活的属主令牌一次），证明：
       1. `handle_payload_dropped_at_most_once`：任意可达状态下每个已分配实例的 `dropCount ≤ 1`；
       2. `handle_closed_run_exact_once_drop`：当某已分配 `handle(own)` 实例的属主已退场且其全部读/写守卫均已退场（`!ownerAlive ∧ readers == 0 ∧ !writer`）时，必有 `dropCount = 1`（零重放、零遗漏）。

2. **修复 [Major-1]：将 `C15` 惰性写回与 `P-20 §3.1` 属主路径锁接入上述 `HandleTable` 主模型**
   - **`C15` 多副本观测等价（`c15_writeback_observational_equiv`）：** 在同一 `HandleTable` + 局部句柄变量表模型上，建模同一句柄被按位复制到两个局部变量 `h1, h2`；当槽失效后对 `h1` 执行 `.get()` 触发 `C15` 惰性写回空表示（`idx := u32Max`）而 `h2` 仍保留原 `(idx, oldGen, tyTag)` 时，证明后续对 `h1` 与 `h2` 执行任意 `.get` / `.getMut` / `isNull`（注意 `.weak()` 空检测与有效句柄失效的规范边界）对 `HandleTable` 状态与用户析构计数完全等价，且均返回 `HandleError.Invalid`。
   - **属主路径锁（`owner_path_lock_eliminates_deferred`）：** 建模根变量及字段路径前缀锁（如借用 `pair.owner` 锁定 `pair` 与 `pair.owner`，拦截 `own pair`、`pair.owner = ...`、`drop pair.owner` 报 `E0202`；外层守卫槽接收内层块属主借用报 `E0202`），并在同一 `HandleTable` 语义上证明：若属主实例未调 `.weak()` 导出句柄副本且全部借用遵循静态路径锁与词法 LIFO 退场，则该槽在运行期**永远不会进入 `.deferred` 态**（退场时恒走零分支立即析构快路径）。

3. **修复 [Major-2] 与 [Minor-1]：补齐 `Predicates.lean` 的投影权限、擦除构造点 `DropEff` 与嵌套可空检查**
   - **`P20-R4` / `P20-R3` 投影矩阵：** 将 `Access` 拆分为只读访问（`fieldRead | readMethod`）、可变访问（`fieldWrite | mutMethod`）与消费方法（`ownMethod`）：
     - `borrow T` 允许只读访问，对可变访问报 **`E0106`**，对 `ownMethod` 报 **`E0211`**；
     - `borrow(mut) T` 允许只读与可变访问，对 `ownMethod` 报 **`E0211`**；
     - `.handle _`、`.handleOwn _`、**`.handleOwnOpt _`** 直接投射一律报 **`E0339`**（收窄后的 `handle(own) T` 仍须先 `.get()` / `.get_mut()` 得守卫才能访问载荷）。
   - **`P-20 §3.4` 构造/擦除点 `DropEff` 收费：**
     - 移除 `constructCharge` 中对 `.sharedWeak _ t` 的误收费（`s.weak()` 不构造 `T`，收费为 `∅`）；
     - 显式建模构造/擦除事件（含 `new gc T`、`new shared(m) T`、将具体类型 `T` 擦除为 `heap dyn` / `gc dyn`、将捕获环境 `Env` 构造为 `heap fn` / `gc fn`），证明在构造/擦除点前移并入 `dropEff d T`（或 `dropEff d Env`）后，任意“构造 + 异地/擦除退场”组合的静态累计效应集是运行期真实 `T.drop` 效应集的可靠上界（`erased_construct_dropEff_sound`）。
   - **嵌套可空 `E0302`：** 在 `comboCheck` / `optOuter` 中对 `.opt (.opt _)`、`.opt (.heapOpt _)`、`.opt (.gcOpt _)`、`.opt (.handleOwnOpt _)` 返回 `E0302` 并补齐正负探针。

## 不做什么

- **不触碰** `compiler/`、顶层 `docs/`、`MEMORY.md`；
- **不引入**任何 `sorry`、`admit`、自定义 `axiom`、`unsafe` 或 `native_decide`；
- **不在本任务提前做** `F3`（`Arena.lean`）或 `F4`/`F5`（`GcModel.lean`）。

## 完成标准

1. `cd formal && lake build` 0 错误、0 警告；
2. `#print axioms` 核验全部核心定理（含新增 `handle_aba_generation_safe`、`handle_closed_run_exact_once_drop`、`erased_construct_dropEff_sound` 及原有 9 条定理）仅依赖 Lean 标准公理（`propext` / `Classical.choice` / `Quot.sound`），零 `sorryAx`、零自定义 `axiom`；
3. `cd formal && lake exe jenny_proto` 全绿（退出码 `0`），且显式包含 `[bindRead, dropOwner, bindRead] → HandleError.Invalid`、`get` vs `getMut` 互斥、`Free` 槽重分配 ABA 拦截、`gen == u32Max` 转 `Retired`、`borrow T` 调 `mut self → E0106`、擦除构造收费等探针；
4. `node compiler/tools/docs_links.ts` 在 `formal/` 下 0 断链，`git status` 确认改动严格位于 `formal/` 下。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f1-f2-fix.md`，在本文档末尾追加“完成情况汇总”（状态写 `🔎 自检通过，待独立验收`），并更新 [`formal/docs/handoff/README.md`](./README.md) 状态列。
2. 先提交实现 `[grok-impl] feat(formal): F1/F2 返工补丁——...`，再提交文档 `[grok-impl] docs(tasks): ...`，均附 `Agent: grok-impl` 与 `Task: T-20261112-formal-f1-f2-fix`，不推送。
3. 告诉用户实测结果，移交独立复验。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `9d982c1c`（`HandleBorrow.lean`、`Predicates.lean`、`Main.lean`、`README.md`）
- **实测（2026-11-12，`formal/`）：** `lake build` 退出码 0，21 个作业，日志无 warning。`lake exe jenny_proto` 退出码 0，`F0 17/17`、`F1 64/64`、`F2 29/29`。十二条定理的 `#print axioms` 只有 `propext`、`Classical.choice`、`Quot.sound`，无 `sorryAx`。
- **闭环：** Blocker-1/2、Major-1/2、Minor-1 都在唯一状态机或唯一检查处修改，修复表在 [`../log/tasks/T-20261112-formal-f1-f2-fix.md`](../log/tasks/T-20261112-formal-f1-f2-fix.md)。必测探针含 `[bindRead, dropOwner, bindRead] → Invalid`、读写互斥、ABA、`gen == u32Max` 退役、`borrow T` 调 `mut self` → `E0106`、擦除构造收费。
- **未做：** 未改 `compiler/`、顶层 `docs/`、`MEMORY.md`，未做 F3/F4/F5，未把原 F1/F2 任务改成已验收，未推送。
- **边界：** 表容量两槽；无锁的 `own`/`assign` 不消费属主令牌；重分配重置 `dropCount`；闭合定理要求 `inst > 0`。细则见任务日志。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** antigravity，2026-11-12
- **依据：** 详见独立复验报告 [`formal/docs/tests/2026-11-12_f1_f2_fix_acceptance.md`](../tests/2026-11-12_f1_f2_fix_acceptance.md) §1～§4（被验提交 `9d982c1c`、`a1af1712`）。独立实测 `lake build`（21 jobs，0 错误 0 警告）、`lake exe jenny_proto` 退出码 `0`（`F0` 17/17、`F1` 64/64、`F2` 29/29、必测探针名 13/13），12 条核心定理 `#print axioms` 零 `sorryAx`、零自定义 `axiom`；首轮 2 项 Blocker、2 项 Major、1 项 Minor 全部根源闭环，`F1` + `F2` 准出通过，可进入 `F3`（[`T-20261111-formal-f3.md`](./T-20261111-formal-f3.md)）。
