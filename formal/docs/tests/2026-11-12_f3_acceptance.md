# `T-20261111-formal-f3` 独立验收与公理审计报告（`F3` Arena 品牌检查消除与 `KR` 延迟释放）

- **验收方 / 日期：** `antigravity`，2026-11-12
- **被验任务：** [`T-20261111-formal-f3`](../handoff/T-20261111-formal-f3.md)（实施方：`grok-impl`，实施日志：[`T-20261111-formal-f3.md`](../log/tasks/T-20261111-formal-f3.md)）
- **被验提交：** `formal` 分支 `ed16c582`（实现）+ `ab7cb37a`（日志与交接汇总）
- **验收结论：** **❌ 不通过**（构建、探针与公理零污染全部达标，`KR` 延迟释放状态机与 `next/04 §4.2` vs `P-07 §3.3.1` 规范边界预警有效；但 [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 存在 **2 项 Blocker**——`arena_mut_alias_type_safe` 建立在永不置真的死常量布尔字段上、静态免检判定 `stepImplicit` 偷看运行期表项状态而未证明生成式品牌健全性——以及 **2 项 Major**，须先经返工单 [`T-20261112-formal-f3-fix`](../handoff/T-20261112-formal-f3-fix.md) 收口后再进入 `F4` + `F5`）

---

## 1. 独立复验实测与公理审计

在 `formal/` 提交态 `ab7cb37a` 上独立执行全套核验命令：

| 核验项 | 实测命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| Lean 4 全量构建 | `lake build` | `Build completed successfully (23 jobs)`，0 错误、0 警告 | ✅ |
| 探针可执行套件 | `lake exe jenny_proto` | 退出码 `0`：`F0` `17/17`、`F1` `64/64`、`F2` `29/29`、`F3` `50/50`（必测名 `20/20`）全绿 | ✅ |
| 禁用词扫描 | 扫描 `formal/**/*.lean` 中 `sorry / admit / axiom / unsafe / implemented_by / extern / native_decide / set_option` | 除 `Soundness.lean` 顶注释外 **0 命中** | ✅ |
| 核心定理公理审计 | 无 BOM UTF-8 临时文件运行 `lake env lean` 执行 6 条 `#print axioms` | 仅依赖 Lean 标准内核公理 `[propext, Quot.sound]`，**零 `sorryAx`、零 `Classical.choice`、零自定义 `axiom`** | ✅ |
| 分支隔离与断链 | `git diff --name-only 3f91aceb..ab7cb37a` + 递归校验 `formal/**/*.md` 相对链接 | 7 个改动文件全部位于 `formal/` 下；`formal/` 内 **0 断链** | ✅ |

**`#print axioms` 逐条核验记录：**

- `JennyCore.ArenaBrand.brand_check_elision_sound` → `[propext, Quot.sound]`
- `JennyCore.ArenaBrand.arena_kr_deferred_free_sound` → `[propext, Quot.sound]`
- `JennyCore.ArenaBrand.arena_mut_alias_type_safe` → `[propext, Quot.sound]`
- `JennyCore.ArenaBrand.join_unequal_clears_elision` → `[propext]`
- `JennyCore.ArenaBrand.loop_back_clears_elision` → `[propext]`
- `JennyCore.ArenaBrand.f3Probes_ok` → `[propext]`

---

## 2. 确认有效的成果与主线规范边界预警

1. **`KR` 域级读者计数与延迟释放四态机（`Active | DeferredFree | Freed | Retired`）有效：**
   - [`Entry` / `EInv`](../../JennyCore/ArenaBrand.lean)（第 99–114 行）与 `arena_kr_deferred_free_sound`（第 1918–1930 行）严格区分了词法销毁 `lexDrop`（`kr != 0 ∧ !ownerOutside → E0202`）与运行期动态销毁 `dynDrop`（如经 `mutPass` 后被调方重绑定销毁时 `kr != 0 → DeferredFree`），机器证明了 `readers > 0 → cells ≠ none`、`DeferredFree → readers > 0 ∧ cells ≠ none ∧ dropCount = 0`、最后一个 `releaseKr` 归零后立即释放并推进代际（达 `u32Max` 则转 `Retired`）以及 `dropCount ≤ 1`。
2. **`S2.3` 实施前规范预警属实（`next/04 §4.2` vs `P-07 §3.3.1`）：**
   - 独立核对 [`next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.2（现行文本仍允许平凡对象 `arena(mut) T` 调 `mut self` 持 `KR`）与待合入提案 [`compile_time_spin_and_syntax_tail_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)（`P-07 §3.3.1` 依据 [`39_arena_alias_write_rederivation.md`](../../../docs/design/specs/tests/39_arena_alias_write_rederivation.md) 将 `mut self` / `mut` 实参 / `mut` 捕获改判 `E0325`，并禁止对 arena 字段路径做可空窄化）：`S2.3` 动工前须确认批次 `2B′`（`P-07 §3.3`）是否先行合入规范。

---

## 3. 验收发现的问题分级清单（阻碍准出项）

对照交接单 [`T-20261111-formal-f3.md`](../handoff/T-20261111-formal-f3.md)、[`next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §2～§6 与 [`compile_time_spin_and_syntax_tail_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)（`P-07 §3.3`），发现 **2 项 Blocker、2 项 Major**：

### [Blocker-1] `arena_mut_alias_type_safe` 建立在永不置真的死常量布尔字段上，属于空洞定理（Vacuous Theorem）

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 102、166–168、179–181、209–211、1902–1942 行
- **问题详情：**
  1. `World` 定义了 `typeConfused : Bool`、`danglingView : Bool`（及 `elisionDiverged : Bool`），初始值为 `false`，`WInv` 要求三者等于 `false`；但在整个 `ArenaBrand.lean` 全部 2,216 行代码中，**没有任何一条指令或辅助函数曾将 `typeConfused`、`danglingView` 或 `elisionDiverged` 设为 `true`**。每步不变式证明只是恒等搬运 `simpa using hw.no_confuse`，`arena_mut_alias_type_safe` 因而退化为对死常量的平凡恒等式 `false = false`。
  2. `Entry.cells` 仅建模为单个 `Option Nat`（第 102 行），缺失 [`39_arena_alias_write_rederivation.md`](../../../docs/design/specs/tests/39_arena_alias_write_rederivation.md) 与 `P-07 §3.3.1` 所针对的核心数据结构与微操作语义：
     - **可空字段原位窄化 vs 别名写置空（`P-07 §3.3.1` 真正拦截的类型混淆根源）：** 若允许对 arena 字段 `p.o` 原位做非空窄化（或经 `mut self` 让被调方窄化 `self.o != null`），随后 `aliasPtr` 将 `o` 覆写为 `null`，继续按非空读取 `o`（如 `o + 1` 或当非空品牌指针免检解引用）会真实触发类型混淆 / 空解引用故障；而遵守静态规则（`mut self` 报 `E0325`、原位字段窄化免检读报 `E0329`、先按位复制到局部绑定 `val x = p.o` 再窄化）可根除该故障。
     - **枚举模式匹配按位拷贝 vs 原位变体借用（[`core/02_ownership_and_borrowing.md`](../../../docs/design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §4.1）：** `match` / `if is` 将 `TrivialCopy` 枚举载荷按位复制到独立局部值后，即使 `aliasPtr` 改写原对象的变体标签，局部值类型依然安全（对比原位借用变体引用会在别名改写标签后触发类型混淆）。
     - **只读视图 `KR` 保活：** 对 `arena str` / `arena []T` / `arena(mut) []T` 取视图递增 `KR`，保证视图存续期间底层切片非空不悬垂（对比未持 `KR` 销毁域后读视图触发悬垂故障）。

### [Blocker-2] 静态品牌免检判定 `stepImplicit` 偷看运行期表项状态，未建立生成式品牌健全性不变式

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 176–188、795–802、1280–1281、1302–1316、1348–1365 行
- **问题详情：**
  1. **静态判定偷看运行期状态：** 第 1311–1316 行的 `stepImplicit`（静态品牌免检入口）写为：
     ```lean
     def stepImplicit (w : World) : Trace :=
       if w.ptr.brand == some w.host.brand && w.host.alive && w.e.phase == .Active &&
           w.e.gen == w.ptr.gen && w.ptr.idx == .here && w.e.cells.isSome then
         .ok (proveOnly w)
       else
         .err .E0330 w
     ```
     在 [`next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.3～§4.5 中，编译器在静态决定是否省去 `(idx, gen)` 检查时**只能看到静态品牌相等（`ptr.brand == some host.brand`）与宿主 `BumpArena<'a>` 在作用域内存活未 kill**，绝不可能在编译期读取运行期的 `w.e.phase`、`w.e.gen == w.ptr.gen` 或 `w.ptr.idx == .here`！
  2. **缺少品牌到 `(slotIdx, slotGen)` 的生成式不变式，多处品牌传播失真：**
     - `retagParam`（第 1354–1356 行）不检查实参宿主或指针原本品牌，能直接把空指针 `nullFat` 或异域指针标上 `some w.paramBrand`（`lake env lean` 实测复现）：
       ```lean
       #eval match JennyCore.ArenaBrand.run [.enterCall 1, .retagParam] JennyCore.ArenaBrand.init with
         | .ok w => (w.ptr.idx, w.ptr.brand) | .err _ _ => (.null, none)
       -- 实测输出：(JennyCore.ArenaBrand.SlotIx.null, some { site := 1, ver := 1 })
       ```
     - `stepNarrow`（`narrow_to`，第 1302–1305 行）未检查 `w.host.branded == true` 即给指针写入 `some w.host.brand`；
     - `allocWorld`（第 795–802 行）对无品牌 `BumpArena` 分配出的可空 `arena T` 也无条件设 `proven := true`（违背 `next/04 §4.1` 无品牌分配须经 `.get()` / `.get_mut()` 动态检查的规则）；
     - `stepJoin`（第 1280–1281 行）直接接收外部布尔参数 `same : Bool`，而非对两个前驱静态品牌 `(b₁, b₂)` 计算汇合。

### [Major-1] 单槽 `ArenaTable` 导致 `DeferredFree` 下 `rebind` 无法分配新槽，且缺失 `gc` 路径品牌展宽规则（`next/04 §4.5`）

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 66–70、1265–1275 行
- **问题详情：**
  1. **单槽瓶颈导致 `rebind` 失真：** 当旧域存在活跃 `KR`（如无品牌域 `mutPass` 后重绑定新域）使旧槽进入 `.DeferredFree` 时，`stepRebind`（第 1270–1273 行）因全表只有一个槽位而跳过 `doMint`，导致重绑定成功返回 `.ok` 后新变量 `w.host.alive` 竟然为 `false`（`lake env lean` 实测复现）：
     ```lean
     #eval match JennyCore.ArenaBrand.run
         [.mint false 1, .alloc (.obj .arenaStr) false 42, .get, .mutPass, .rebind 2]
         JennyCore.ArenaBrand.init with
       | .ok w => (w.e.phase, w.host.alive) | .err _ _ => (.Freed, true)
     -- 实测输出：(JennyCore.ArenaBrand.Phase.DeferredFree, false)
     ```
     升级为两槽 `ArenaTable`（同 `HandleBorrow.lean`）即可同时覆盖“槽 0 `DeferredFree` 期间槽 1 正常 `mint` 新域”以及“两活品牌域 `a1`、`a2` 之间的真实静态 `E0321` / 动态 `narrow_to` `BrandMismatch`”。
  2. **缺失 `gc` 路径品牌展宽（`next/04 §4.5`）：** [`next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.5 规定通过 `gc` 对象路径读取带品牌的 `arena('a) T` 字段（如 `g.doc.root`）必须自动展宽为无品牌 `arena T`（清除免检资格），模型与探针均未覆盖。

### [Major-2] `checkPayload` 混用现行 `Predicates.arenaStorable` 与 `P-07` 切片规则，误放行非法类型 `arena(mut) []Vec<i64>`

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 125–134 行
- **问题详情：** `Predicates.arenaStorable` 按现行 `next/04` 保留了冻结 `Vec`（`arenaStorable (.vec (.scalar .i64)) = true`），而 `ArenaBrand.lean` 的 `.slice elem` 分支未排除冻结片段即直接调 `if arenaStorable elem then none else some .E0327`，导致可写切片装 `Vec<i64>` 被静默放行（`lake env lean` 实测复现）：
  ```lean
  #eval JennyCore.ArenaBrand.checkPayload true (.slice (.vec (.scalar .i64)))
  -- 实测输出：none
  ```
  无论按现行 `next/04`（含 `Vec` 非平凡对象禁 `arena(mut)`）还是按 `P-07 §3.3.3`（裁撤冻结 `Vec`，`Vec<U>` 不满足 `ArenaStorable` 报 `E0327`，从而保证 `ArenaStorableP07(T) ⟹ TrivialCopy(T)`），`arena(mut) []Vec<i64>` 均属非法内存破坏类型。

---

## 4. 处置与下一步

按协作规范“验收不通过：派新任务，写新的交接文档，不要重开旧文档”：

1. 在 [`T-20261111-formal-f3.md`](../handoff/T-20261111-formal-f3.md) 末尾追加“验收结论：不通过”；
2. 新建返工交接单 [`T-20261112-formal-f3-fix.md`](../handoff/T-20261112-formal-f3-fix.md) 指派给 `grok-impl`，根源修复 Blocker-1/2 与 Major-1/2；
3. 待 `T-20261112-formal-f3-fix` 独立复验通过后，再启动 `F4` + `F5`（[`T-20261111-formal-f4-f5.md`](../handoff/T-20261111-formal-f4-f5.md)）。
