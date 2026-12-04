# `formal` 分支 `F0`～`F3` 独立评审报告

- **评审方 / 日期：** `claude-acceptance`，2026-11-12
- **任务：** [`T-20261112-formal-review`](../log/tasks/T-20261112-formal-review.md)（用户直接交代，无交接文档）
- **被评提交：** `formal` 分支 `f3b7b659`（含 `F0` 原型 `5a382038`、`F1`/`F2` 返工 `9d982c1c`、`F3` 返工 `ca1da9cf`）
- **评审方式：** 只读。未改 `formal/JennyCore/`、`Main.lean`、`compiler/`、顶层 `docs/`。反例用工作区外的临时 Lean 文件经 `lake env lean` 实跑。
- **结论：** 构建、探针、公理审计的数字属实，`F0` 是真正的健全性定理。**`F2`、`F3` 的“已验收”高估了**：`F3` 有 2 项 Blocker（其中一项可实跑复现），`F1`～`F3` 另有 5 项 Major。建议 `F4` / `F5` 开工前先收口 Blocker，并请用户裁定 §4 的架构问题。

---

## 1. 实测

工作目录 `formal/`，提交态 `f3b7b659`，Linux，`leanprover/lean4:v4.35.0`。

| 核验项 | 命令 | 结果 |
| :--- | :--- | :--- |
| 全量构建 | `lake build` | 退出码 0，`Build completed successfully (23 jobs)` |
| 探针套件 | `lake exe jenny_proto` | 退出码 0，横幅 `F0 17/17 AND F1 64/64 F2 29/29 F3 67/67 PROBES PASSED` |
| 禁用词 | 检索 `sorry` / `axiom` / `native_decide` / `unsafe` / `implemented_by` / `extern` / `partial def` / `opaque` / `admit` | 只命中 `Soundness.lean` 第 3 行的注释 |
| 公理审计 | 17 条核心定理 `#print axioms`（清单见下） | 只有 `propext`、`Classical.choice`、`Quot.sound` |
| 改动范围 | `git diff --name-only 3d79b44f..f3b7b659` | 除 `docs/log/tasks/T-20261111-formal-proto.md` 外都在 `formal/` 下（见 m7） |

公理审计覆盖的 17 条：`verifyCoreFn_sound`、`compileFn_sound`、`closed_compileFn_sound`；`Predicates` 的 `k2_implications_sound`、`alias_subst_commutes_combination_check`、`dropEff_monotone_sound`、`erased_construct_dropEff_sound`；`HandleBorrow` 的 `handle_guard_never_dangles`、`handle_payload_dropped_at_most_once`、`handle_aba_generation_safe`、`handle_closed_run_exact_once_drop`、`c15_writeback_observational_equiv`、`owner_path_lock_eliminates_deferred`；`ArenaBrand` 的 `brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe`、`arenaStorableP07_implies_trivialCopy`。

没有复核的内容：`ArenaBrand` 163 条定理的全量公理审计（只数了条数，163 条属实）；`F1` 的 `K-2` 谓词与 `predicates.ts` 的逐格一致性（只抽查，见 m5）；`F0` 3,552 行证明的逐条阅读（只看了定理陈述与核语言范围）。

## 2. 确认成立的部分

1. **`F0` 是真正的健全性定理。** 程序语法（`CoreFn`）、检查器（`verifyCoreFn`）、执行语义（`execCoreFn`）三者分离。`verifyCoreFn_sound` 证的是“检查通过 ⇒ 执行不出故障、`StoreInv` 成立、返回值安全、独占块无泄漏”。范围很小：6 种类型，无循环、无调用、无字段访问。
2. **`F1` 的五条谓词蕴涵是实证的**（`view_not_arena`、`tree_not_send`、`arena_not_gc`、`domain_not_send`、`needs_arena_or_frozen`），对 Lean 侧的谓词表做了结构归纳。
3. **`F2` 两槽状态机的不变式 `EInv` 是实证的**：有守卫则载荷存活、读写互斥、`Deferred` 的形态、属主和守卫都退场则 `dropCount = 1`。
4. **`F3` 的 `KR` 延迟释放不变式和品牌生成式不变式是实证的**（`HostOk`、`PtrOk`、`distinct` 推出 `deref_eq`），前提是 §3 的 M1。
5. **上报主线的预警**：`predicates.ts` 的 `handle` 分支不按 `own` 分流（`needsDrop` 得 `NO`、`arenaStorable` 得 `YES`），本次复核属实。`shared(atomic)` 一条和 `next/04 §4.2` 与 `P-07 §3.3.1` 的冲突一条没有复核。

## 3. 发现

分级沿用本线已有口径。行号都指提交 `f3b7b659`。

### [Blocker-1] `F3`：陈旧胖指针可以借别人的 `KR` 写进新域，模型判为成功

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 4189–4213 行（`stepWriteAt`、`stepWrite`、`readGate`）。
- **根因：** 写入和 `readCopy` 的授权条件是 `proven || krAt w sid != 0 || slotBrandAuth`。`KR` 是槽上的计数，不属于某个指针；授权时不比对当前指针的 `gen` 与表项的 `gen`。
- **实跑复现**（`lake env lean`，工作区外临时文件）：

  ```lean
  import JennyCore
  open JennyCore.ArenaBrand
  #eval match run [.mint false 1, .alloc .p07 (.obj (.scalar .i64)) true 5, .copyAlias, .dynDrop,
      .mint false 2, .mint false 3, .loadOther, .get, .writeAlias 99] init with
    | .ok w => (w.e0.gen, w.e0.cells, w.aliasPtr.gen)
    | _ => (0, none, 0)
  -- 实测：(1, some 99, 0)
  ```

  别名指针的 `gen` 是 0。槽 `s0` 销毁后被新域复用，表项 `gen` 是 1。另一个有效指针取了 `KR`，于是 `writeAlias 99` 返回 `.ok`，新域的 `cells` 变成 `some 99`。去掉最后一步的对照序列里 `cells` 是 `some 0`。
- **规范依据：** [`next/04`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.2 示例“平凡对象经 `arena(mut)` 写入：检查存活与非空，不查计数”；§4.1 不带品牌的指针每次访问先过代际校验。
- **为什么定理没拦住：** 模型没有给“写入代际不符的槽”定义故障，`Fault` 只有 `typeConfusion` 和 `danglingView`，所以 `arena_mut_alias_type_safe` 对这条轨迹仍然成立。

### [Blocker-2] `F3`：`arena_mut_alias_type_safe` 的类型混淆部分仍然空洞

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 915、924 行（`readOptInPlace`、`readSumInPlace`），第 4363–4373、4381–4425 行（`stepInPlace`、`stepMutSelf`、`step`）。
- **问题：** 产生 `.typeConfusion` 的两个函数只在独立的 `raw_*` 定理（第 946–958 行）和两条探针（第 5622、5629 行）里出现。`step` 的 43 个分支没有一个调用它们。`inPlaceOpt` 恒返回 `E0329`（或 `stuck`），`mutSelf` 恒返回 `E0325`。于是 `run` 永远到不了 `.fault .typeConfusion`，定理里这一半不依赖任何静态规则。
- **与首轮验收的关系：** 首轮 Blocker-1 指出三个布尔字段永不置真。返工删掉了字段，换成了没有调用点的函数；复验报告 [`2026-11-12_f3_fix_acceptance.md`](./2026-11-12_f3_fix_acceptance.md) §2 第 1 条记为“根本解决”。悬垂视图那一半（`derefUnchecked`、`stepReadView`）有真实出口，是实证的。

### [Major-1] `F2`、`F3`：静态检查和运行期揉在同一个状态机里，核心定理证不到计划要的性质

- **位置：** [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 67–77、317–321、331–358、367–375、1539–1546 行；[`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 第 659–700、717–728、832–841、4272–4276 行。
- **问题：** 两个模块都没有程序语法，也没有作用在程序上的检查器。`World` 里的 `lockOwner`、`lexDepth`、`host.alive`、`ptr.brand` 充当“静态事实”，和运行期表项在同一步里一起更新；`E0202`、`E0325` 这些编译期诊断是 `step` 的返回值。后果：
  1. `brand_check_elision_sound` 证的是“宿主存活标记与表项状态保持一致”。每个销毁域的操作都在同一个函数里把 `alive` 置假，所以“编译器的 kill 点分析有没有漏”这件事在模型里无从出错。计划 §3.3 把它列为 `F3` 的目的（*verified, not trusted*）。
  2. `joinBrand b1 b2` 的两个品牌是操作自带的任意参数，和前驱状态无关；模型里没有控制流图。`join_unequal_clears_elision`、`loop_back_clears_elision` 是对这两个操作定义的单步展开。
  3. `owner_path_lock_eliminates_deferred` 只量化 `isLex` 操作：`allocOwn .i0`、`lexBind`、`lexRelease`、`ownPair`、`assignOwner`、`dropPath`、`escape`。`dropPath` 在上锁时直接返回 `E0202`，定理因此接近同义反复。`?`、`raise`、`dropOwner` 不在 `isLex` 里，而计划 §4 把“`?` 早退解锁遗漏”列为 `F2` 的防返工靶点。`LexSync.locks_eq` 要求 `lockPair = lockOwner`，前缀锁实际是同一个布尔位。
  4. `F1`～`F3` 不导入 `Runtime` / `Static` / `Soundness`。计划 §2 要求沿用 `F0` 的五层结构、在 `RVal` 上扩展、组合出 `WorldInv`；现在是三个互不相连的模型。这个缩小没有出现在任何交接汇总的“没做 / 遗留”里（`AGENTS.md` 铁律 8）。
- **需要用户裁定**，见 §4。

### [Major-2] `F2`：`c15_writeback_observational_equiv` 是单场景的 `rfl`

- **位置：** [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 1888–1910 行。
- **问题：** 定理是 `c15Scenario = true := rfl`，对一条固定的四步序列求值。计划 §3.2 要的是开、关写回两种语义对一切用户可观察结果双相似。复验报告把它记为非阻塞观察项。模型里也没有“不写回”的第二套语义可比。

### [Major-3] `F1`：三条具名定理不承载内容

- **位置：** [`Predicates.lean`](../../JennyCore/Predicates.lean) 第 1050–1054、1095–1107、1118–1139、1284–1301 行。
- **问题：**
  1. `alias_subst_commutes_combination_check` 是 `congrArg (checkNF phase) (unfold_subst_comm …)`。把 `checkNF` 换成任意函数都成立，证的是“别名展开与代入可交换”（`unfold_subst_comm`，这条是实证的），不是计划 §3.1 写的“完备拦截一切 `handle T?`、`borrow? T`、嵌套引用构造器”。组合矩阵本身只有探针覆盖。
  2. `erased_construct_dropEff_sound`：`runtimeDrop c` 定义为 `constructDrop c`，`staticBound c` 定义为 `constructDrop c ++ …`，定理等于 `x ∈ A → x ∈ A ++ B`。
  3. `dropEff_monotone_sound`：“运行期”`runDropMasked` 是静态 `dropEff` 加一个掩码，没有接到任何执行语义。`ctrlMask` 把六种出口全映射到 `.here`，`ctrl_exit_effects_subset` 因而只是 `dropEff τ ⊆ dropEff τ`。`fault_unwind_not_in_account` 的 `faultUnwindAccount` 定义为 `[]`。

### [Major-4] `F2`：ABA 与“至多一次析构”比名字弱

- **位置：** [`HandleBorrow.lean`](../../JennyCore/HandleBorrow.lean) 第 166–175、195–207、1508–1535 行。
- **问题：**
  1. `handle_aba_generation_safe` 的前提是“句柄的 `gen` 不等于表项的 `gen`”，结论是 `observeGet` 返回 `Invalid`，这是 `observeGet` 里那一行判断的展开。没有轨迹级定理说明“某个实例析构后，它的句柄副本在任何后续操作序列下都不再通过校验”，也就是 `gen` 单调与饱和退役合起来的效果。
  2. `handle_payload_dropped_at_most_once`：`doDrop` 自带 `if e.dropped || !e.payload then e` 的幂等判断，`allocEntry` 把 `dropCount` 清零。状态机即使在两条路径上各调一次 `afterDrop`，定理也不会失败。它约束的是 `doDrop` 的写法，不是转移图。

### [Major-5] 验收线的独立性与结论可靠性

- `antigravity` 同时是计划作者、派单方和 `F1`～`F3` 的验收方。两份复验报告都把上面的问题记成了“根本解决”或“非阻塞”。
- `F0`（提交 `5a382038`，`antigravity` 实施）没有独立验收报告。
- 首轮验收查出的问题是有效的（`Deferred` 仍可签发守卫、死布尔、单槽等），问题在第二轮的闭环判断。

### Minor

| 编号 | 位置 | 内容 |
| :--- | :--- | :--- |
| m1 | `HandleBorrow.lean` 第 177–194 行 | **代际饱和两条路径不一致（实跑）。** 从 `gen = u32Max - 1` 的 `Live` 槽出发：`[dropOwner]` 得 `slot = free, gen = 4294967295`，槽还能再分配一次；`[get, dropOwner, releaseRead]` 得 `slot = retired`。[`next/05`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §2.2 写“`gen` 到上限后不再进 freelist”。两条路径都不会让陈旧句柄复活，但退役时机差一代，当 `jrt` 公式用之前要对账。`ArenaBrand` 的 `killQuiet` / `killDefer` 是同一写法 |
| m2 | `HandleBorrow.lean` 第 226–245 行 | **`F2` 读者计数无上限（实跑）。** 读者数为 `u32Max` 时再 `get` 得 `readers = 4294967296`。`next/05` §3.1 要求 `BORROW_COUNT_OVERFLOW`。`F3` 的 `stepGet` 有这个检查 |
| m3 | `HandleBorrow.lean` 第 323–329 行 | `?` / `raise` 一次清空两个槽的全部守卫（实跑：两个读守卫后 `question` 得 `readers = 0`）。守卫没有身份和作用域，外层帧的守卫也被清掉 |
| m4 | `HandleBorrow.lean` 第 317–318、346–354 行；`ArenaBrand.lean` 第 4289–4297、4363–4373 行 | `rcheck` 只是一个布尔旗。`ownPair` / `assignOwner` 未上锁时是空操作。`F2` 的 `rcheckMut`、`rcheckEscape` 和 `F3` 的 `mutSelf`、`escapeView`、`escapePtr`、`safeEscape`、`addBrandField`、`partialDestruct`、`inPlaceOpt` 永远只返回固定错误码，对应探针测的是常量。计划 §4 硬门禁第 2 条（静态拒绝配对裸故障复现）对它们不成立 |
| m5 | `Predicates.lean` 第 37–78 行 | `STy` 没有 `T ! E`。计划 §3.1 承诺的与 `predicates.ts` 逐格对账真值表没有产出，日志里只有三处手工差异 |
| m6 | [`T-20261111-formal-f1-f2.md`](../log/tasks/T-20261111-formal-f1-f2.md)“jrt 断言对账”一节 | 表里的 `guardDepth`、`Mode.strict`、`Mode.lax`、`unlockAll`、`observe = false` 是返工前的模型，返工后没有更新 |
| m7 | `docs/log/tasks/T-20261111-formal-proto.md` | `F0` 的任务日志在顶层 `docs/` 下，早于隔离约定。知悉即可 |
| m8 | 两个模块 | 表容量固定两槽，定理不是对一般大小的表。日志里已登记 |

## 4. 待用户裁定

Major-1 有两种处理，二选一：

- **甲：接受现状。** 把 `F2`、`F3` 的名义降为“状态机不变式模型加探针”，同步改计划 §3、`formal/README.md` 和交接索引里的定理描述，不再称品牌消除和路径锁已有健全性证明。Major-2～Major-4 在现有状态机上补强。
- **乙：按 `F0` 的结构重做。** 程序语法、检查器、运行期语义分离，定理形如“检查通过的程序执行时不出故障”。至少对品牌消除（kill 点、汇合、回边）和主柄路径锁（含 `?` / `raise`）这两条这样做。

评审方倾向乙：`F4` / `F5` 的 `KA` / `KB`、根枚举和先析构后摘根，都是“静态织入对不对”的问题，在揉在一起的模型里同样证不出来。

**裁定（用户，2026-11-12）：选乙。** 结构约束落在 [`layered_restructure_requirements.md`](../plan/layered_restructure_requirements.md)；派单见 §5 第 5 条。

## 5. 处置

1. Blocker-1、Blocker-2 两种裁定下都要修，已派返工单 [`T-20261112-formal-f3-fix2`](../handoff/T-20261112-formal-f3-fix2.md)。
2. Major-1～Major-4 等 §4 裁定后再派单。
3. `F4` / `F5`（[`T-20261111-formal-f4-f5`](../handoff/T-20261111-formal-f4-f5.md)）建议等 §4 裁定后再开工。
4. [`handoff/README.md`](../handoff/README.md) 的状态列已加注本次评审结论；`antigravity` 写的验收结论原文未改。
5. **裁定后补记（2026-11-12）：** Major-1、Major-2、Major-4 与 m1～m4 由 [`T-20261112-formal-f2-layered`](../handoff/T-20261112-formal-f2-layered.md)、[`T-20261112-formal-f3-layered`](../handoff/T-20261112-formal-f3-layered.md) 处理；Major-3 与 m5 由 [`T-20261112-formal-f1-fix2`](../handoff/T-20261112-formal-f1-fix2.md) 处理。第 2、3 条的“等裁定”至此关闭；`F4` / `F5` 待 `F2` / `F3` 分层重做验收后重派。
