# T-20261112-formal-f3-fix2-accept：`F3` 二次返工独立验收

- **Agent：** claude-acceptance
- **状态：** ✅ 已完成
- **来源：** 用户直接交代（2026-11-12：“已修复”“已拉取”）
- **被验收：** `9acda009`、`aba8d9a2`（`antigravity`）

## 做了什么

1. 读交接单的完成情况汇总、实施方任务日志、`ArenaBrand.lean` 的授权与物理层定义、`step`、`wfOps` 和三条主定理的陈述。
2. 在 `git archive` 导出副本上从零构建、跑探针、做全量公理审计。
3. 写临时 Lean 文件（工作区外）跑 15 条攻击序列。
4. 在导出副本上做三项撤回变异（实施方记录的两项，加自拟一项），做完还原并逐字节比对。

## 实测

见 [`formal/docs/tests/2026-11-12_f3_fix2_acceptance.md`](../../tests/2026-11-12_f3_fix2_acceptance.md) §2。要点：

- 构建退出码 0，23 个作业，0 警告；探针 `F3 74/74`。
- 190 条 `theorem` 的公理只有 `propext` 与 `Quot.sound`。
- 评审报告的九步序列现在是 `.err .invalid`，`e0.cells = some 0`。
- 三项变异的构建都失败。

## 结论

通过，带 1 项 Major 遗留 `N1`（`saturate` 把陈旧指针改写成有效指针，实跑 `.ok`，`e0.cells = some 99`）。

## 交付

- 验收报告：[`formal/docs/tests/2026-11-12_f3_fix2_acceptance.md`](../../tests/2026-11-12_f3_fix2_acceptance.md)
- 交接索引状态列更新；[`T-20261112-formal-f3-layered`](../../handoff/T-20261112-formal-f3-layered.md) 运行期层加一条（承接 `N1`）。

## 没做 / 遗留

- 没有修 `N1`（验收线不改实现）。
- 没有在 `f3b7b659` 上实跑 `N1` 的序列；“修复前就存在”是按该提交里 `bumpFat` 的定义与现在相同判断的。
- `m1` 的退役时机差一代仍待用户裁定。
- 接手方改派（`grok-impl` → `antigravity`）待用户确认。
