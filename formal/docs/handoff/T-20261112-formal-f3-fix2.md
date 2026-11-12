# T-20261112-formal-f3-fix2：修复独立评审的两项 `F3` Blocker（写入不查代际、类型混淆故障不可达）

- **来自 / 交给：** claude-acceptance → antigravity
- **分支和起点：** `formal`，本文档所在提交
- **必读：**
  1. [`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../tests/2026-11-12_f0_f3_independent_review.md) §3 的 Blocker-1、Blocker-2
  2. [`docs/design/specs/next/04_arena.md`](../../../docs/design/specs/next/04_arena.md) §4.1、§4.2
  3. [`docs/design/specs/proposal/compile_time_spin_and_syntax_tail_proposal.md`](../../../docs/design/specs/proposal/compile_time_spin_and_syntax_tail_proposal.md) §3.3.1 与 [`docs/design/specs/tests/39_arena_alias_write_rederivation.md`](../../../docs/design/specs/tests/39_arena_alias_write_rederivation.md)
- **结构设计卡：** 不适用

## 要做什么

只改 [`formal/JennyCore/ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean)，探针数变了再同步 [`formal/Main.lean`](../../Main.lean) 和 [`formal/README.md`](../../README.md) 里的数字。

1. **Blocker-1：写入和复制读要校验当前指针的代际。**
   - 现状：`stepWrite` / `stepWriteAt` / `readGate` 的授权是 `proven || krAt w sid != 0 || slotBrandAuth`，不比对指针的 `gen`。评审报告里的九步序列让 `gen = 0` 的别名指针写进了 `gen = 1` 的新域。
   - 要求：
     1. 给模型加一种故障（例如 `Fault.staleWrite` / `Fault.staleRead`，名字自定），表示“访问了代际不符或非 `Active` / `DeferredFree` 的槽”。先加一个不带授权判断的裸写入，证明它在评审报告的序列上产生这个故障（配对的裸故障复现定理）。
     2. 表层的 `write` / `writeAlias` / `readCopy` 的授权必须落在**当前指针**上：要么本次访问做了代际校验，要么该指针有 `proven` 或品牌命中。别的指针取的 `KR` 不能给它授权。如果要保留“持 `KR` 期间可写”，`KR` 要记到取得它的那个指针（及其代际）上。
     3. 把评审报告的九步序列固化为必测探针，期望是 `Invalid`（或你定的运行期错误），且 `e0.cells` 不变。
     4. `arena_mut_alias_type_safe` 的结论要覆盖新故障：良构 `run` 到不了它。
2. **Blocker-2：类型混淆故障要有真实的可达出口。**
   - 现状：`readOptInPlace`、`readSumInPlace` 没有任何 `Op` 调用；`inPlaceOpt`、`mutSelf` 恒返回错误码。
   - 要求：
     1. 加绕过静态规则的裸操作（例如原位窄化后读 `optField`、原位借用变体后读 `sumField`），它们真的调用 `readOptInPlace` / `readSumInPlace`，并且在别名执行 `aliasClearOpt` / `aliasFlipSum` 之后返回 `.fault .typeConfusion`。给出对应的 `run` 级定理或探针。
     2. 表层规则用一个判定函数表达（哪些访问必须先按位复制），良构操作集合由这个判定函数划定。`arena_mut_alias_type_safe` 对良构操作序列证明到不了 `.typeConfusion`，并且证明要用到这个判定：把判定改成恒真后，定理必须不再成立。
     3. 在任务日志里记一次撤回变异：在**导出副本**上把判定放开，确认 `lake build` 失败，写下失败的定理名。
3. **顺带对账（只登记，不改语义）：** `killQuiet` 与 `killDefer` 在 `gen = u32Max - 1` 时退役时机是否差一代（评审报告 m1 在 `HandleBorrow` 上实跑到了这个差异）。在任务日志里写实跑结果，不要自行择一修改。

## 不做什么

- 不改 `Predicates.lean`、`HandleBorrow.lean`、`F0` 的四个文件。
- 不改 `compiler/`、顶层 `docs/`、仓库 `MEMORY.md`。
- 不做评审报告的 Major-1～Major-4；它们等用户对报告 §4 的裁定。
- 不开始 `F4` / `F5`。
- 不引入 `sorry`、`admit`、自定义 `axiom`、`unsafe`、`native_decide`。
- 发现规范之间有矛盾时只登记，不在模型里择一。

## 完成标准

1. `cd formal && lake build` 退出码 0，日志无 warning 行。
2. `lake exe jenny_proto` 退出码 0；新增探针至少包含：陈旧指针借 `KR` 写入被拒、裸写入产生新故障、两条裸原位读产生 `typeConfusion`。
3. `#print axioms` 核验 `brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe` 和本次新增定理，只有 `propext`、`Classical.choice`、`Quot.sound`。
4. 任务日志里有修复表（每项标明根本解决还是临时补丁）、撤回变异记录、第 3 条的对账结果。
5. `git diff --name-only` 只出现 `formal/` 下的路径。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f3-fix2.md`，在本文档末尾写“完成情况汇总”，状态只写 `🔎 自检通过，待独立验收`，并更新 [`README.md`](./README.md) 的状态列。
2. 先提交实现 `[grok-impl] feat(formal): ...`，再提交日志与汇总 `[grok-impl] docs(tasks): ...`，结尾带 `Agent: grok-impl`、`Task: T-20261112-formal-f3-fix2`，不推送。
3. 告诉用户实测结果，交给 `claude-acceptance` 复验。
