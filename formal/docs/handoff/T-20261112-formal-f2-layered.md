# T-20261112-formal-f2-layered：`F2` 按分层结构重做（`handle` / `borrow` 的程序语法、路径锁检查器、运行期句柄表）

- **来自 / 交给：** claude-acceptance → antigravity（实施方由用户调度，可改派）
- **分支和起点：** `formal`，本文档所在提交
- **必读：**
  1. [`formal/docs/plan/layered_restructure_requirements.md`](../plan/layered_restructure_requirements.md)（全文，本任务的结构约束）
  2. [`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../tests/2026-11-12_f0_f3_independent_review.md) §3 的 Major-1、Major-2、Major-4 与 m1～m4
  3. [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §1.2、§2、§3.1、§4.2
  4. [`docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) §3.1、§3.2
  5. `F0` 的 [`Runtime.lean`](../../JennyCore/Runtime.lean)、[`Static.lean`](../../JennyCore/Static.lean) 和 [`Soundness.lean`](../../JennyCore/Soundness.lean) 里 `verifyCoreFn_sound` 的陈述，作为分层的样板
- **结构设计卡：** 本任务第一步产出，见“要做什么”第 0 步；确认前不写证明

## 要做什么

0. **设计卡。** 按分层要求 §4 写 `formal/docs/plan/T-20261112-formal-f2-layered_design.md`，提交后停下，等评审和用户确认。
1. **语法层。** 一个小的函数体语言，至少能写出：
   - `new handle` 得主柄；主柄放在局部变量和结构字段路径里（至少两级路径，如 `pair.owner`）；
   - `.weak()` 导出弱柄，弱柄可复制；
   - `val g = path.get()?` / `get_mut()?` 的守卫绑定，守卫有词法作用域；
   - 对路径的 `drop`、`own` 移走、覆写；
   - 嵌套块、`if` / `else`；
   - `?` 早退与 `raise`；
   - 经弱柄或动态下标（不上锁的路径）取守卫。
2. **静态层。** 路径锁检查器，只看语法。按 `P-20` §3.1：持守卫期间对被锁路径及其前缀的 `drop` / `own` / 覆写报 `E0202`；守卫逃出所在块报 `E0202`。前缀和被锁路径要是不同的路径，不能合成一个标志。
3. **运行期层。** 句柄表与守卫：
   - 表项四态、`(idx, gen, tyTag)` 校验、读写互斥、`Deferred` 延迟析构、代际饱和退役，可以沿用 `HandleBorrow.lean` 里已有的表项转移；
   - 守卫是有身份的值，记着自己持的是哪个槽；`?` / `raise` 只归还当前函数帧里的守卫，按 LIFO；
   - 读者计数到上限再取读借用是 `BORROW_COUNT_OVERFLOW`（`next/05` §3.1）；
   - 运行期状态里不放锁标志、词法深度这类静态事实；
   - 记事件日志（至少 `HANDLE_DESTROY_WITH_LIVE_GUARD`）。
4. **主定理。**
   - **路径锁**：检查通过、且不含弱柄导出、动态下标、`@safe` 的程序，执行中事件日志里没有 `HANDLE_DESTROY_WITH_LIVE_GUARD`（表项不进 `Deferred`）。程序里可以有 `?` 和 `raise`。
   - **守卫不悬垂**：检查通过的任意程序（含弱柄路径），执行中每个存活守卫指向的载荷都存活，读写互斥成立。
   - **析构次数**：每个 `new handle` 实例在任意执行前缀里至多析构一次；检查通过的程序正常返回或经 `?` / `raise` 退出后，函数内创建且未移出的实例恰好析构一次。“至多一次”要对转移图成立：析构动作本身不带幂等判断，重复析构是一种可表达的故障。
   - **ABA（轨迹级）**：某实例析构之后，它的任何句柄副本在任意后续执行里 `get` / `get_mut` 都得 `Invalid`，含槽被复用和代际饱和两种情况。
   - **C15**：定义开、关写回两套运行期语义，证明对任意程序两者的用户可观察结果相同（返回值、错误、事件日志、析构次数）。
5. **配对与变异。** 按分层要求 §3 第 2 条，对 `E0202` 的每类规则（`drop`、`own`、覆写、逃逸）各给一个裸故障定理和一次撤回变异。
6. **对账（只登记）。** 无守卫退场与延迟退场在 `gen = u32Max - 1` 时的退役时机（评审 m1），对照 `next/05` §2.2 写出两种读法和各自的后果，交用户裁定，不自行择一。
7. **探针与文档。** 新探针接入 `Main.lean`；`formal/README.md` 的模块表按新定理的实际陈述改写，旧 `HandleBorrow` 定理如保留，说明改成“状态机不变式”。

## 不做什么

- 不做 `rcheck` 普通对象通道（留给后续任务；设计卡里写明留口）。
- 不做 `handle(own)?` 窄化与 `.take()`。
- 不改 `Predicates.lean`、`ArenaBrand.lean`、`F0` 四个文件的已有定义（要扩展 `F0` 先在设计卡里提出）。
- 不改 `compiler/`、顶层 `docs/`、仓库 `MEMORY.md`。
- 不引入 `sorry`、`admit`、自定义 `axiom`、`unsafe`、`native_decide`。

## 完成标准

1. 设计卡经确认（第 0 步）。
2. `cd formal && lake build` 退出码 0，无 warning；`lake exe jenny_proto` 退出码 0。
3. 第 4 步五条主定理的陈述与确认过的设计卡一致，`#print axioms` 只有三条标准公理。
4. 任务日志里有：静态规则清单与配对裸故障、每条规则的撤回变异结果（失败的定理名）、第 6 步的对账。
5. `git diff --name-only` 只出现 `formal/` 下的路径。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f2-layered.md`，在本文档末尾写“完成情况汇总”（第 0 步停下时状态写 `⏸ 暂停`，写明等设计卡确认），更新 [`README.md`](./README.md) 状态列。
2. 设计卡用 `[grok-impl] docs(plan): ...` 提交；实现用 `feat(formal)`；日志与汇总用 `docs(tasks)`。结尾带 `Agent:`、`Task: T-20261112-formal-f2-layered`，不推送。
3. 告诉用户结果，交给 `claude-acceptance`。
