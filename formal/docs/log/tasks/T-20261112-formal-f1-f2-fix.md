# T-20261112-formal-f1-f2-fix：F1/F2 返工（四态句柄表、Deferred 禁新借、擦除 DropEff）

- **Agent：** `grok-impl`
- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `9d982c1c`
- **分支：** `formal`
- **不改：** `compiler/`、顶层 `docs/`、`MEMORY.md`。未做 F3 / F4 / F5。原任务 `T-20261111-formal-f1-f2` 仍是验收不通过，本日志不把它改成已验收。

## 交付

| 文件 | 规模（行，含空行） | 内容 |
| :--- | ---: | :--- |
| `formal/JennyCore/HandleBorrow.lean` | 2082 | 两槽 `Free`/`Live`/`Deferred`/`Retired`、`(idx, gen, tyTag)`、C15 写回、路径锁、F2 探针 29 条 |
| `formal/JennyCore/Predicates.lean` | 1515 | 投影五类访问、构造/擦除收费、嵌套可空 `E0302`、F1 探针 64 条 |
| `formal/Main.lean` | 163 | F0 之后跑 F1/F2，并核对必测探针名；任一条失败则退出码 1 |
| `formal/README.md` | — | 模块表、探针通过数、公理清单改为本次实测 |

K-2、组合矩阵主体、C-31 修正、`isScalar`、`handle` 两行预警没有撤回。`NeedsDrop → ¬ArenaStorable` 仍不按计划原句改写；已证的是 `needsDrop → ¬arenaStorable ∨ inFrozenFragment`。

## 修复表

依据 [`implementation_sop.md`](../../../../docs/rules/implementation_sop.md) §4。五类都改在唯一转移或唯一检查处，不按探针名分支。

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 矩阵格 | 关闭 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Blocker-1：单槽、无 `Free`、无代际复用 | 句柄表不是四态机 | `alloc` / `dropOwner`、`i0` 与 `i1`、未饱和与 `gen == u32Max`、释放后再分配 | `Entry.slot` 为 `Free`/`Live`/`Deferred`/`Retired`。空闲槽可复用且 `gen` 严格递增；推进前 `gen == u32Max` 则 `Retired` 不再回 `Free` | 根本 | ABA 重分配、`u32Max` 退役后再分配失败、零守卫析构一次、二次 `dropOwner` 为 `stuck` | 关闭 |
| Blocker-2：`Deferred` 仍发守卫，读写不互斥 | 观察不核槽态/代际/类型标签 | `get` 与 `getMut`、`isNull`、`releaseRead` 与 `releaseWrite`、`question` 与 `raise` | 非 `Live`、代际或 `tyTag` 不符、越界一律 `HandleError.Invalid`。读要求非 `writer`，写要求 `readers == 0 ∧ ¬writer`，否则 `Borrowed`。编译期 `E0202`/`E0227`/`E0326` 与 `RUNTIME_BORROW_VIOLATION` 分开 | 根本 | `[bindRead, dropOwner, bindRead] → Invalid`；`get` 后再 `getMut`、`getMut` 后再 `get` 为 `Borrowed`；有守卫时 `destroyRoot` 为 `RUNTIME_BORROW_VIOLATION` | 关闭 |
| Major-1：C15 与路径锁不在主表 | 写回和锁各用一套状态 | `h1` 与 `h2` 的 `get`/`getMut`/`isNull`；`ownPair`/`assignOwner`/`dropPath`/`escape`；词法 LIFO 与动态守卫 | 失效写回只把当前局部 `idx` 写成 `u32Max`。借 `pair.owner` 锁住 `pair` 与 `pair.owner`。`LexSync` 上有守卫的退场走 `E0202`，零守卫走立即析构，不进 `Deferred` | 根本 | `c15_writeback_observational_equiv`；四条词法 `E0202`；释放守卫后再 `drop` 为 `Free` 且 `dropCount = 1` | 关闭 |
| Major-2：`Access` 不区分读写 | 投影只有 `field`/`method`/`ownMethod` | `handle`/`handleOwn`/`handleOwnOpt` 的直接投射；`borrow` 与 `borrow(mut)` 的读、写、`own` | 三句柄直接投射一律 `E0339`。`borrow` 的可变访问 `E0106`、`ownMethod` `E0211`。`borrow(mut)` 只拦 `ownMethod` | 根本 | `borrow T` 调 `mut self` → `E0106`；`borrow(mut)` 的字段写与 `mut self` 通过；`ownMethod` → `E0211` | 关闭 |
| Major-2：`constructCharge` 误收 `sharedWeak`，擦除点没前移 | 收费绑在持有者 `dropEff`，看不见擦除载体 | `new gc`、`new shared`、擦成 `heap dyn`/`gc dyn`、把 `Env` 造成 `heap fn`/`gc fn`、`sharedWeak` | `Construct` 上 `runtimeDrop ⊆ staticBound`，且擦除载体自身 `dropEff = []`。`s.weak()` 收费 `∅` | 根本 | `erased_construct_dropEff_sound`；擦除 `heap`/`gc` `dyn`、`heap`/`gc` `fn`、`sharedWeak` 不收费 | 关闭 |
| Minor-1：嵌套可空当成 `E0304` 或放行 | `optOuter` 漏了四类可空内层 | `.opt (.opt _)`、`.opt (.heapOpt _)`、`.opt (.gcOpt _)`、`.opt (.handleOwnOpt _)` | 这四类返回 `E0302` | 根本 | 四条探针均为 `E0302` | 关闭 |

## 验收实测

工作目录 `formal/`。PowerShell 先执行 `$env:PATH = "$env:USERPROFILE\.elan\bin;$env:PATH"`。日期 2026-11-12。数字是实现提交前同一次工作区实测；提交只包含下面列出的 `formal/` 路径。

| 命令 | 结果 |
| :--- | :--- |
| `lake build` | 退出码 0。日志无 warning 行。21 个作业完成，含 `JennyCore.HandleBorrow`、`Main`、`jenny_proto:exe` |
| `lake exe jenny_proto` | 退出码 0。横幅 `F0 17/17 AND F1 64/64 F2 29/29 PROBES PASSED`。必测名全部 `[PASS]`：`bindRead dropOwner bindRead = Invalid`、两条读写互斥、ABA、`gen u32Max` 退役、`borrow T mut self = E0106`、擦除 `heap dyn` 收费 |
| `#print axioms`（无 BOM UTF-8 临时文件 + `lake env lean`） | 见下表。无 `sorryAx`，无自定义 `axiom`，无 `ofReduceBool` |
| 源码检索 `sorry` / `admit` / `native_decide` / `axiom ` | `formal/**/*.lean` 只命中 `Soundness.lean` 注释里的“零 sorry、零自定义 axiom” |
| `node compiler/tools/docs_links.ts`（仓库根） | 退出码 0。「能确定的修复」和「待判断」的来源路径都不在 `formal/`。本任务新增链接的目标存在。验收报告和返工交接正文里指向不存在文件名 `05_handle_and_borrow.md`、`handle_own_and_drop_effect_proposal.md` 的链接是派发提交里已有的，正文不改写 |
| `git status` | 实现提交 `9d982c1c` 的 4 个路径都在 `formal/`。本日志提交只含任务日志、交接汇总和交接索引 |

| 定理 | 公理 |
| :--- | :--- |
| `k2_implications_sound` | `[propext]` |
| `alias_subst_commutes_combination_check` | `[propext]` |
| `dropEff_monotone_sound` | `[propext]` |
| `erased_construct_dropEff_sound` | `[propext]` |
| `f1Probes_ok` | `[propext]` |
| `handle_guard_never_dangles` | `[propext, Classical.choice, Quot.sound]` |
| `handle_payload_dropped_at_most_once` | `[propext, Classical.choice, Quot.sound]` |
| `handle_aba_generation_safe` | `[propext, Quot.sound]` |
| `handle_closed_run_exact_once_drop` | `[propext, Classical.choice, Quot.sound]` |
| `c15_writeback_observational_equiv` | `[propext]` |
| `owner_path_lock_eliminates_deferred` | `[propext, Classical.choice, Quot.sound]` |
| `f2Probes_ok` | `[propext]` |

`f1Probes_ok`、`f2Probes_ok`、`c15_writeback_observational_equiv` 都是 `rfl`。`handle_aba_generation_safe` 是一般引理：旧代际在 `observeGet` 上得到 `Invalid`，且不改两槽。

## 模型边界

这些是模型容量和与规范对齐的取舍，不是按探针改期望。

1. **表容量固定两槽**（`i0`/`i1`）加局部 `h1`/`h2`。转移按槽态、代际、读写计数走，不看探针名。
2. **无锁的 `ownPair` / `assignOwner` 返回原世界。** 移交目标在槽外，不消费属主令牌。路径锁为真时才报 `E0202`。
3. **`destroyRoot` 成功时不析构句柄载荷。** 只在 `readers`、`writer` 或 `lexDepth` 非零时返回 `runtimeBorrowViolation`。句柄延迟析构不是这个错误。
4. **`?` / `raise` 是 `stepUnlock`。** 两槽清守卫；只有当时已是 `Deferred` 的槽才在这里析构一次。锁和 `lexDepth` 归零。
5. **已签发守卫按槽上的 `readers` / `writer` 归还，不看句柄代际。** `Deferred` 上的旧守卫仍可 `release`，归零才 `doDrop`。进入 `Deferred` 时 `gen` 已经推进，转回 `Free` 时不再加一。
6. **闭合一次要求 `inst > 0`。** 空槽不算已分配实例。重分配把 `dropCount` 重置为 0；旧实例恰好一次要在重分配之前看。ABA 探针因此期望新载荷 `dropCount == 0`。
7. **是否退役看推进前的代际。** `releaseSlot` 先 `satInc`，再按旧 `gen == u32Max` 选 `Retired` 或 `Free`。最后一名守卫的 `afterDrop` 看的是已经推进过的代际。饱和时 `gen` 停在 `u32Max`，旧句柄因为槽不是 `Live` 而 `Invalid`。
8. **`.weak()` 的空检测是 `idx != u32Max`。** 这不是类型收窄。`isNull` / `get` / `getMut` 对 null 和失效都返回 `Invalid`。写回只改当前局部 `idx`。

## jrt

只读看到 `compiler/runtime/jrt.ts` 已登记 `HANDLE_DESTROY_WITH_LIVE_GUARD`（轻微）和 `RUNTIME_BORROW_VIOLATION`（可恢复）。本次没有改 `jrt`，也没有跑 `jrt`。句柄表状态机仍是 S2.2 未落地的运行时。上面的探针是 Lean 模型，不是 `jrt` 实测。
