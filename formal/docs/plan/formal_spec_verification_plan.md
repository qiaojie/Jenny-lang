# Jenny 存储域规范（`handle` / `borrow` / `arena` / `gc`）Lean 4 形式化证明伴随计划

> **⛔ 已停止（2026-11-27 Q3/Q4）**：F4/F5 全栈 Lean 方案作废，现行方案见 [`docs/design/tools/formal_pipeline_integration_design.md`](../../../docs/design/tools/formal_pipeline_integration_design.md)
> **状态**：✅ **已确认，按片推进**（2026-11-11 起草并确认隔离策略）
> **分支与隔离纪律（2026-11-11 用户裁定）**：形式化验证工程在独立的 **`formal` 分支**单独迭代；本线的所有计划、交接文档与任务日志统一放在 [`formal/docs/`](../handoff/README.md)（`formal/docs/{plan,handoff,log}/`）下，**不触碰主线顶层 `docs/` 与 `compiler/`**，从根源上杜绝跨分支合并冲突。
> **基线（`F0` 已完成）**：[`formal/`](../../README.md)（提交 `5a382038`）已完成 [`core/00`](../../../docs/design/archive/v0.2-working-specs/specs/core/00_memory_model.md)～[`core/03`](../../../docs/design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 核心内存模型的零 `sorry`、零自定义 `axiom` 健全性证明链（`StoreInv` / `verifyExpr_sound` / `verifyStmt_sound` / `compileFn_sound`），17/17 正反双向检查全绿，并在证明 `Place(p) ∈ Legal(ret)` 时捕获了 Core IR 形参表 `VarId` 互异前置条件。
> **结构裁定（2026-11-12 用户）**：[`F0`～`F3` 独立评审](../tests/2026-11-12_f0_f3_independent_review.md) Major-1 选乙，`F2`～`F5` 按 [`layered_restructure_requirements.md`](./layered_restructure_requirements.md) 分层（语法 / 静态 / 运行期分离）；§3.2～§3.5 的建模与定理描述与该文冲突时以该文为准。
> **服务目标**：紧扣 [`next_full_implementation_plan.md`](../../../docs/plan/next_full_implementation_plan.md) §4.3 阶段 2 同步存储域切片（`S2.2` Handle / `borrow` → `S2.3` Arena → `S2.4`～`S2.7` GC）及 [`stage2_proposal_integration_plan.md`](../../../docs/plan/archive/stage2_proposal_integration_plan.md) 批次 2B / 2B′ / 2C，在编译器与 `jrt` 编码前或伴随推进阶段用机器检查证明预筛规范缺口、校准 `jrt` 审计公式、导出正反例对抗探针。

---

## 1. 定位、原则与主线协作机制

### 1.1 为什么要对 `handle` / `borrow` / `arena` / `gc` 做伴随式形式化

阶段 1 与 `S2.1` 的实施复盘（[`s2_1_retrospective_and_improvement_draft.md`](../../../docs/plan/s2_1_retrospective_and_improvement_draft.md)）表明，返工最高发的根源不是单条语句的局部逻辑，而是**跨机制组合盲区**与**静态检查 ↔ 运行期守卫交接边界**（例如 `S1.2` `NeedsDrop(gc(weak) T)` 误判、`S1.4` 序号戳失效漏循环回边、`P-20` 拍板前终检扫出的 48 格空白与 1 格矛盾）。

接下来要实现的四大机制恰好全部位于“静态知识 + 运行期代际/计数守卫”混合交界处：

1. **`handle(own) T` / `handle T` 与 `borrow` / `rcheck`（`S2.2`）**：词法主柄路径锁（静态 `E0202`）与动态索引 / 弱柄的 `Deferred` 延迟析构（运行期 `gen++` + 最后 guard 归还时析构）双轨并存，另有 C15 观测规范化内部写回与 `?` / `raise` 受控早退解锁；
2. **`arena` 胖指针、品牌与 `KR` 读者守卫（`S2.3`）**：`arena('a) T` 的静态品牌检查消除遵守 *verified, not trusted* 铁律——一旦 kill 点（含重绑定、分支汇合、`M-F2-02` `mut` 传参）漏判，消除运行期 `gen` 校验就会直接制造悬垂访问；
3. **`gc` 统一引用计数 + `KA`/`KB` 隐式守卫 + 影子帧根枚举与后备环回收（`S2.4`～`S2.7`）**：既要保证无环对象 `rc == 0` 立即析构与 `KA`/`KB` 共享路径修改安全，又要保证 `S2.6` 计数解释检验（`o.rc == internalEdges(U, o)`）对漏根、漏边、`own` 死槽残留与“先析构后摘根”次序的数学完备性。

### 1.2 协作节奏：“半步先行、三项输出、物理隔离防冲突”

形式化线在 `formal` 分支的 [`formal/`](../../README.md) 目录内自包含演进，不修改 `compiler/` 或顶层 `docs/`，按每个 `S2.x` 切片**先行半步**在 `formal/docs/` 下产出三项具体成果供主线只读参考消费：

1. **规范边界与隐含前提预警单（服务 [`spec_change_sop.md`](../../../docs/rules/spec_change_sop.md) §3 第 2.5 步“切片开工前边界预扫”）**：
   - 在 Lean 4 中把目标规范卷与四张正交微矩阵写为类型检查器与操作语义；凡归纳证明卡住的子目标，必然对应一处漏写的静态拦截条件或运行期状态转移前提，整理为预警记录供主线在编码前请用户裁定，避免进入编码后再触发两轮叫停（[`implementation_sop.md`](../../../docs/rules/implementation_sop.md) §4.2）。
2. **`jrt` 审计公式对账单（服务 `K-6` 参考运行时与 `S2.6` 审计器）**：
   - 将 Lean 4 中证出的 `WorldInv` 分域子不变式一比一映射为 `jrt` 的运行期断言条件（如 `HandleEntry` 状态转移表、`Arena` 延迟释放条件、`S2.6` 四类 GC 审计判据），确保 `jrt` 裁判本身无误报、无漏报。
3. **双向可证探针集（服务 [`next_full_implementation_plan.md`](../../../docs/plan/next_full_implementation_plan.md) §3.1 第 4 条与 §3.4 第 8 条）**：
   - 每片输出成对的“表面拒绝定理（精确 `DiagCode`）+ 绕过检查器的裸 Core 故障复现定理（精确 `MemoryFault` / `HandleError` / `ArenaError` / `FaultCode`）”，供实施线与验收线直接转写为 `spec_corpus`、35 号公理语料或对抗探针。

---

## 2. 架构演进：从 `F0` 单堆模型到多域分层形式化架构

保持 `F0` 已跑通的 **“类型代数 → 带故障检测的操作语义 → Core 验证器 + Surface 织入器 → 全局不变式机器证明 → 正反双向可执行套件”** 五层结构，在 `formal/JennyCore/` 下按域模块化正交扩展，避免单文件膨胀：

```mermaid
flowchart TD
    F0["F0（已完成）：核心栈/独占堆/RC字符串与静态视图\nTypes / Runtime / Static / Soundness / Examples"]
    F1["F1：K-2 六大谓词封闭表 + 引用组合矩阵 + DropEff\n助攻 S2.2-0（P-20 合入）与类型门禁复核"]
    F2["F2：Handle 主弱双轨 + borrow 守卫 + rcheck + 受控早退\n助攻 S2.2（next/05 + P-20 v3.1）"]
    F3["F3：Arena 胖指针 + KR 读者守卫 + 品牌检查消除证明\n助攻 S2.3（next/04 + P-07 §3.3）"]
    F4["F4：GC 统一引用计数（A16）+ 弱表 + KA/KB 隐式守卫\n助攻 S2.4 & S2.5（next/03 §2/§4/§5/§8.6）"]
    F5["F5：GC 影子帧根枚举 + trace/detach 审计定理 + 环回收与 K7 域结束\n助攻 S2.6 & S2.7（next/03 §3/§6/§7/§12 + 跨域收口）"]

    F0 --> F1
    F1 --> F2
    F1 --> F3
    F2 --> F4
    F3 --> F4
    F4 --> F5
```

### 2.1 统一状态与全局不变式 `WorldInv` 的模块化拆分

将 `F0` 的 `MState` 与 `StoreInv` 升级为按存储域正交组合的 `DomainState` 与 `WorldInv`：

- **帧与值层**：在 `RVal` 上扩展句柄值 `vHandle(idx, gen)`、守卫资源令牌 `vGuard(GuardKind)`、`arena` 胖指针 `vArena(idx, gen, cellId)`、`gc` 裸指针 `vGc(objId)`、`gc(weak)` 弱引用 `vGcWeak(idx, gen)`；控制流结果由二元 `Normal | Fault` 扩展为四通道 `Normal(val) | ErrRet(err) | RecoverableFault(code) | FatalFault(code)`，精确刻画 `?` / `raise` 早退与故障分级的区别（[`core/04`](../../../docs/design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §4、§7）。
- **四张域状态表**：
  1. `NativeHeap`（继承 `F0`：独占块、`String` RC 块、新增普通对象 `rcheck` 读计数）；
  2. `HandleTable`（表项 `{cell?, gen, tyTag, borrowState, phase ∈ {Live, Deferred, Retired}}` + 域级阶段 `Normal | Destroying | Drained`）；
  3. `ArenaTable`（表项 `{gen, readers, cells, phase ∈ {Active, DeferredFree, Freed, Retired}}`）；
  4. `GcDomain`（对象头 `{rc, flags, tyDesc}`、边图、弱引用侧表 `WeakTable`、`KA`/`KB` 访问侧表、影子帧链 `ShadowFrames` + 复合根集 `CompositeRoots`）。
- **分域子不变式组合**：`WorldInv := FrameInv ∧ NativeInv ∧ HandleInv ∧ ArenaInv ∧ GcInv ∧ CrossDomainInv`（其中 `CrossDomainInv` 专门刻画宿主承载禁令 `E0335` 与句柄表第 5 类复合根跨堆可达性）。

---

## 3. 分切片形式化计划（`F1` ～ `F5`）

### 3.1 `F1`：全构造器类型代数、`K-2` 谓词封闭表与 `DropEff`（助攻 `S2.2-0`）

- **对应规范**：[`core/01`](../../../docs/design/archive/v0.2-working-specs/specs/core/01_types.md)、[`next/00`](../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.7.1、[`next/01`](../../../docs/design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §4.3、[`P-20`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) §2 / §3.4 / §4 / 附录 F（`P20-R1`～`R11`）。
- **交接文档**：[`T-20261111-formal-f1-f2.md`](../handoff/T-20261111-formal-f1-f2.md)
- **新增模块**：`formal/JennyCore/Predicates.lean`
- **形式化建模**：
  1. 归纳定义完整阶段 2 类型语法树（含 `struct` / `enum` 递归描述符、`T?`、`T ! E`、`heap`、`handle(own)`、`handle(own)?`、`handle`、`borrow`、`borrow(mut)`、`arena`、`arena(mut)`、`arena('a)`、`BumpArena<'a>`、`gc`、`gc(weak)`、`dyn`、`fn` 及类型别名展开）；
  2. 形式化 `K-2` 六大谓词（`IsView`、`TreeOnly`、`DomainBound`、`ArenaStorable`、`MayContainStrongGc`、`NeedsDrop`）、所有权三分（`UniqueMove` / `SharedValue` / `TrivialCopy`）、并发两谓词（`Send` / `Sync`）及 `next/00 §1.7.1` 引用组合矩阵（含 `E0301`、`E0304`、泛型代入 `E0305`）；
  3. 形式化 `P-20 §3.4` 析构效果函数 `DropEff(T)` 与模块 `allow_effects` 校验。
- **核心待证定理**：
  - `k2_implications_sound`：机器证明跨谓词蕴涵链（如 `IsView τ → ¬ArenaStorable τ`、`NeedsDrop τ → ¬ArenaStorable τ`、`TreeOnly τ → ¬Send τ`、`ArenaStorable τ → ¬MayContainStrongGc τ`、良构 `handle(own) T` 满足 `UniqueMove ∧ NeedsDrop ∧ ¬TreeOnly ∧ ¬ArenaStorable`，良构 `handle T` 满足 `TrivialCopy ∧ ¬NeedsDrop ∧ ArenaStorable`）；
  - `alias_subst_commutes_combination_check`：证明类型别名展开与泛型单态化代入后重跑组合矩阵（`P20-R1` / `R6` / `R11`）可完备拦截一切 `handle T?`、`borrow? T`、嵌套引用构造器（直接助攻台账 `D75` 与 `S2.2-0`）；
  - `dropEff_monotone_sound`：证明在任意非故障受控出口（块尾、`return`、`?`、`raise`、覆写、`drop`）上，实际运行触发的钩子效果集必为静态计入 `DropEff` 的子集。
- **对主线的直接交付**：与 `compiler/src/verify/predicates.ts` 逐格对账真值表，确保 `S2.2-0` 合入零漏格。

---

### 3.2 `F2`：`handle(own)` / `handle` 双轨、`borrow` 守卫、`rcheck` 与延迟析构（助攻 `S2.2`）

- **对应规范**：[`next/05`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`P-20`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) §2～§6 与附录 F。
- **交接文档**：[`T-20261111-formal-f1-f2.md`](../handoff/T-20261111-formal-f1-f2.md)
- **新增模块**：`formal/JennyCore/HandleBorrow.lean`
- **形式化建模**：
  1. **统一句柄表状态机**：建模 `new handle`（分配 `Live` 表项返回 `handle(own) T`）、`.weak()`（零表访问复制 `{idx, gen}`）、`.get()` / `.get_mut()`（校验 `idx` / `gen` / `tyTag` 与 RefCell 式读写计数，失败返回 `HandleError.Invalid | Borrowed`）、`gen == u32::MAX - 1` 饱和永久退役（`M-V4-02`）；
  2. **C15 观测规范化**：建模弱柄失效观测时将当前槽位内部写回 `idx = u32::MAX`（主柄不写回，`36 号 🟡-3`），以及弱柄 `Eq` 先规范化再比较（单调跳变）；
  3. **主柄词法路径锁 vs 运行期 `Deferred` 双轨（`A15`）**：静态检查器追踪 `val g = path.get()?` 对主柄路径及持有前缀的锁（拦截 `drop` / `own` / 覆写与块尾/`return` 逃逸 `P20-R5`，报 `E0202`）；运行期语义保留无锁路径（动态下标 `v[i]`、弱柄、`@safe` 逃逸 guard）撞上主柄析构时的 `Live → Deferred` 转移（`gen++`、记轻微级事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`、末个 guard 归还时同步析构并归还表项）；
  4. **`rcheck` 普通对象通道与受控早退**：建模 `rcheck(x, ...) {}` 只读围栏（禁 `borrow(mut)` `E0326`、禁逃出围栏 `E0227`、冲突抛 `RUNTIME_BORROW_VIOLATION`）及 `?` / `raise` 传播路径上的 LIFO guard 解锁（`C6`）。
- **核心待证定理**：
  - `handle_guard_never_dangles`：任意处于活跃态的 `borrow T` / `borrow(mut) T`（无论来自主柄、弱柄还是 `rcheck`，也无论其间是否发生主柄析构、`?` 早退或 `gen` 饱和），其指向的底层 `Cell` 必物理存活且满足读写互斥（读 `> 0` 时无写者，写 `-1` 时唯一）；
  - `handle_payload_dropped_at_most_once`：每个由 `new handle` 创建的对象在 `Live → Freed` 直通路径与 `Live → Deferred → Freed` 延迟路径上**至多析构一次**，且在全部 guard 正常归还的闭合执行中**恰好析构一次**（零泄漏、零双释）；
  - `c15_writeback_observational_equiv`：证明打开与关闭 C15 槽位内部写回两种机器语义对一切用户可观察结果双相似（bisimilar），从而证明 C15 的受控内部写回绝不破坏只读绑定与别名一致性（$\Omega_2$）；
  - `owner_path_lock_eliminates_deferred`：证明在无弱柄、无动态下标、无 `@safe` 逃逸的纯词法主柄作用域内，静态通过的程序永不触发 `HANDLE_DESTROY_WITH_LIVE_GUARD`。
- **对 `S2.2` 的直接交付**：`HandleTable` 状态转移真值表、`?` / `raise` / 分支汇合三出口解锁测试向量（对齐 35 号 `A10-P1`、`A11-N2`），以及 `P20-R3`（`handle(own)? T` 窄化锁与 `.take()`）边界探针。

---

### 3.3 `F3`：`arena` 胖指针、`KR` 读者守卫与品牌检查消除健全性（助攻 `S2.3`）

- **对应规范**：[`next/04`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md)（含 `M-S2` 全语境 16B/24B 统一布局）、[`P-07 §3.3`](../../../docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)（`arena []T` 与位置不外交）。
- **交接文档**：[`T-20261111-formal-f3.md`](../handoff/T-20261111-formal-f3.md)
- **新增模块**：`formal/JennyCore/ArenaBrand.lean`
- **形式化建模**：
  1. **`ArenaTable` 与 `KR` 隐式读者守卫**：建模 `BumpArena` 创建、域内分配（`ArenaStorable` 门禁 `E0327`、`arena str` 与 `arena []T`）、`get()` / `get_opt()` 代际校验与绑定区间 `readers++`/`readers--`（`KR`）、派生视图禁跨调用逃逸（`D6-a′` `E0328`），以及 `BumpArena` 析构时 `readers == 0` 立即释放 vs `readers > 0` 进入 `DeferredFree` 待末个 `KR` 归零释放；
  2. **`arena(mut) T` 平凡对象写通道**：建模 `TrivialCopy ∧ ¬IsView` 限定（`E0323`–`E0325`）与“位置不外交（读字段按值复制、禁取视图）”；
  3. **品牌染色与静态消除流分析（`F-01`～`F-05` + `M-F2-02`）**：在静态检查器中形式化 `(mintSite, ssaVersion)` 新鲜品牌铸造、品牌宿主单品牌字段写一次（`E0332` / `E0333`）与禁部分解构（`E0334`）、kill 点集合（重绑定、宿主覆写、`drop`、CFG 汇合不等、非品牌 `BumpArena` 的 `mut` 传参），并在 Core IR 中显式区分 `arenaDerefChecked`（查 `gen`）与 `arenaDerefUnchecked`（已消除 `gen` 检查）。
- **核心待证定理**：
  - `brand_check_elision_sound`（**`S2.3` 最核心定理**）：证明对任意通过品牌与 kill 点检查的程序，每当执行到被静态消除检查的 `arenaDerefUnchecked` 时，运行期 `table[idx].gen == ptr.gen ∧ phase == Active` **恒为真**（即消除前后的机器语义完全等价，永不因检查消除产生 `UAF`）；
  - `arena_kr_deferred_free_sound`：证明在 `D6-a′`（`E0328`）与 `KR` 守卫配合下，即使未品牌 `arena T` 发生逃逸且 `BumpArena` 在活跃借用期间提前析构，域内存块在全部活跃借用结束前绝不物理释放，结束后立即释放无泄漏；
  - `arena_mut_alias_type_safe`：证明在“平凡载荷 + 位置不外交”约束下，多个 `arena(mut) T` 别名副本并发交错写入永不触发 `typeConfusion` 或 `danglingViewRead`（闭合 09 号推演 `S7`）。
- **对 `S2.3` 的直接交付**：重点用 Lean 4 穷举检验 kill 点流分析在 `if/else` 汇合、循环回边、嵌套结构体字段路径与 `mut` 传参上的完备性，直接指导 `S2.3` 品牌检查器的实现结构。

---

### 3.4 `F4`：`gc` 统一引用计数（`A16`）、弱引用侧表与 `KA` / `KB` 隐式守卫（助攻 `S2.4`、`S2.5`）

- **对应规范**：[`next/03`](../../../docs/design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §1、§2、§4、§5、§8.6，[`core/05`](../../../docs/design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) §7、§12.2。
- **交接文档**：[`T-20261111-formal-f4-f5.md`](../handoff/T-20261111-formal-f4-f5.md)
- **新增模块**：`formal/JennyCore/GcRcGuard.lean`
- **形式化建模**：
  1. **对象图精确引用计数（组件 `K-5`）**：将 `F0` 的 `countSharedUpTo` 从扁平 `String` 提升为有向对象图计数——每个活 `gc` 对象的物理 `rc` 等于“栈帧活跃槽持有的强引用数 + 存活堆对象内部字段持有的强边入度 + 外部环境持有的强引用数”；建模复制 `retain`、覆写/出口 `release`、`own` 零计数易主、`RC_MAX` 溢出撤回并抛可恢复故障 `REFCOUNT_OVERFLOW`，以及 `rc == 0` 即刻级联释放子引用与 `WeakTable` 代际失效；
  2. **共享路径 `KA` / `KB` 隐式守卫（组件 `K-4` 后半）**：建模共享 `gc` 路径求值“定位路径上最后一个 `gc` 对象 $O$（含可空窄化引理 W）”、登记保活计数 `KA` 与内容读写锁 `KB`、写检查点永不消除（`E-1`），以及 `KA` 溢出或 `KB` 冲突时的原子回滚次序（抛 `RUNTIME_BORROW_VIOLATION`）。
- **核心待证定理**：
  - `gc_rc_graph_conservation`：证明在静态织入的 `retain` / `release` / 零计数 `own` 下（即使中途发生 `REFCOUNT_OVERFLOW` 回滚），对象图引用计数等式在每一步严格守恒，无环子图在末个外部强引用消失时立即完整释放；
  - `gc_ka_kb_prevents_alias_invalidation`：证明当通过 `a.child.field` 借用或修改时，即使另一别名 `b` 覆写了 `a.child` 使原对象强引用归零，`KA` 仍保住目标对象 $O$ 在借用期内不物理释放，而对同一 $O$ 的别名写入必被 `KB` 写检查点拦截为 `RUNTIME_BORROW_VIOLATION`，从而在无词法唯一性的 `gc` 图上严格维持 $\Omega_1$ 与 $\Omega_2$。
- **对 `S2.4` / `S2.5` 的直接交付**：校准 `K-5` 借用传参零计数豁免条件（`next/03 §1.2`：仅直接具名且期间不被消费/覆写的局部源可省临时 `rc`）与 `S2.5` `KA`/`KB` 失败回滚状态机。

---

### 3.5 `F5`：影子帧根枚举、`trace_fn` / `detach_fn` 审计完备性、后备环回收与 `K7` 域结束（助攻 `S2.6`、`S2.7`）

- **对应规范**：[`next/03`](../../../docs/design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §3、§6、§7、§12，[`next_full_implementation_plan.md`](../../../docs/plan/next_full_implementation_plan.md) §4.3 `S2.6` / `S2.7`。
- **交接文档**：[`T-20261111-formal-f4-f5.md`](../handoff/T-20261111-formal-f4-f5.md)
- **新增模块**：`formal/JennyCore/GcCycleTeardown.lean`
- **形式化建模**：
  1. **根布局与类型描述符降级（`gc_roots` + `gc_typeinfo`）**：建模影子帧槽、跨 `AllocGC` 安全点活跃临时槽（`next/03 §3.1 #6`）、五类复合根（含 `S2.2` 统一句柄表作为第 5 类复合根，`next/03 §3.2`）、`own` 移走后在下一安全点前置空（`§3.1 #1`）、作用域出口“逐个先析构再摘根”（`§3.1 #7`），以及由同一类型描述生成的 `trace_fn` 与 `detach_fn`；
  2. **`S2.6` 审计器四项判据形式化**：直接把 `S2.6` 设计的四类运行期审计（`ROOT_MISSING` 计数解释检验、`TRACE_MISSING_EDGE` / `TRACE_BAD_SLOT`、`STALE_ROOT`、`UNROOT_ORDER`）写为 Lean 谓词；
  3. **`S2.7` 后备环收集器与域结束第 2–7 步 `K7` 三层续点**：建模“从已登记根经 `trace_fn` 标记得 $M$ → 冻结白集合 $U$ → 失效弱表项 → `detach_fn` 拆强边 → 提交 `DEAD`”，以及域结束阶段注入可恢复故障时的续点推进与二次故障升格 `FAULT_DURING_TEARDOWN`。
- **核心待证定理**：
  - `unmarked_rc_accounting_iff_closed_garbage`（**`S2.6` 审计器数学基石**）：证明在满足 `rc` 守恒（`F4`）与 `trace_fn` 覆盖正确的前提下，未标记活对象集合 $U = \text{Alive} \setminus M$ 满足 $\forall o \in U,\; o.\text{rc} = \text{inEdges}(U, o)$ **当且仅当** $U$ 没有任何来自已标记集合 $M$ 或未登记外部栈/复合槽的强引用——即同时证明：① 合法根布局下后备回收收集且仅收集不可达孤立环（零误收活对象、跨堆环 `gc ↔ heap/handle(own) ↔ gc` 精确可判）；② 一旦降级层漏登记任一存活根或临时槽，`S2.6` 的 `o.rc > inEdges(U, o)` 审计必 100% 捕获 `ROOT_MISSING`！
  - `unroot_after_drop_necessary_and_sound`：证明作用域出口“先析构、再摘根”在析构钩子内部触发 `AllocGC` 安全点时保持被析构对象及其可达子图不被后备收集器提前清扫，而颠倒次序必可构造双释反例；
  - `k7_teardown_progress_no_double_drop`：证明域结束第 2–7 步（含句柄表 `Destroying → Drained` 与 `Deferred` 工作集）在单次可恢复故障下从续点恢复不重做已析构项，二次故障确定性升格为 `FAULT_DURING_TEARDOWN`。
- **对 `S2.6` / `S2.7` 的直接交付**：为 `S2.6` 的“审计自检故障注入套件”（删影子槽、漏安全点临时槽、少描述符变体、提前摘根、移走不置空）提供机器验证过的最小故障注入模板与真值断言。

---

## 4. 对照总表与每片准出门禁

| 形式化切片 | 交接任务 | 服务主线切片 | 核心证明目标 | 主要助攻点（防返工靶点） |
| :---: | :--- | :---: | :--- | :--- |
| **`F1`** | [`T-20261111-formal-f1-f2`](../handoff/T-20261111-formal-f1-f2.md) | `S2.2-0`（批次 2B 合入） | `K-2` 谓词蕴涵、别名/泛型代入组合矩阵、`DropEff` 单调性 | 消除类型组合盲区（含 `D75` 别名穿透、`handle(own)?` vs `borrow?` 边界、`raise` 出口 `DropEff`） |
| **`F2`** | [`T-20261111-formal-f1-f2`](../handoff/T-20261111-formal-f1-f2.md) | `S2.2`（`next/05` Handle/`borrow`） | Guard 永不悬垂、`Deferred` 至多/恰好一次析构、C15 双相似等价 | 锁住主柄路径锁 vs `Deferred` 边界、`?` 早退解锁遗漏、C15 内部写回副作用 |
| **`F3`** | [`T-20261111-formal-f3`](../handoff/T-20261111-formal-f3.md) | `S2.3`（`next/04` Arena） | **品牌检查消除等价定理**、`KR` 延迟释放、`arena(mut)` 别名安全 | 穷举排查品牌 kill 点漏判（循环回边、分支汇合、`mut` 传参）、验证 `arena []T` 与 `E0328` |
| **`F4`** | [`T-20261111-formal-f4-f5`](../handoff/T-20261111-formal-f4-f5.md) | `S2.4` + `S2.5`（`next/03` 前半） | 图 `rc` 守恒、溢出原子回滚、`KA`/`KB` 抗别名覆写安全 | 校准借用传参零计数豁免边界、共享路径“最后 `gc` 对象 $O$”定位与 `KA`/`KB` 回滚序 |
| **`F5`** | [`T-20261111-formal-f4-f5`](../handoff/T-20261111-formal-f4-f5.md) | `S2.6` + `S2.7`（`next/03` 后半） | **未标记子图计数充要定理**、先析构后摘根、`K7` 续点无双释 | 证明 `S2.6` 四类 `jrt` 审计判据不漏报不误报、验证句柄表复合根与域结束续点 |

### 每片 `F1`～`F5` 的完成硬门禁

1. **零妥协机器证明**：`cd formal && lake build` 0 错误、0 警告；`#print axioms` 核验所有导出定理**零 `sorryAx`、零自定义 `axiom`**（仅允许 `[propext, Classical.choice, Quot.sound]`）。
2. **正反双向可执行**：新切片正反例并入 [`Main.lean`](../../Main.lean)，`lake exe jenny_proto` 全绿（退出码 `0`）；每条静态拒绝定理均配对绕过检查器的裸运行期违例复现定理。
3. **规范只读与问题登记铁律**：形式化过程中若发现候选规范（`next/03`～`05`）或已拍板提案存在缺口或矛盾，**绝不在 `formal/` 内篡改语义凑证明**，立即在 `formal/docs/log/` 任务日志与交接完成汇总中列出预警单呈报用户裁定。
4. **物理隔离铁律**：在 `formal` 分支上的一切改动严格限定在 `formal/` 目录内（`git diff --name-only` 只允许出现 `formal/...`），保持与主线零冲突。
