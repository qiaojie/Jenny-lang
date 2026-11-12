# T-20261112-formal-review：`formal` 分支 `F0`～`F3` 独立评审

- **Agent：** claude-acceptance
- **状态：** ✅ 已完成
- **来源：** 用户直接交代（2026-11-12：“看一下 formal 分支，形式化验证已经做到了 F3，对已完成的工作做一次独立的评审”；随后要求把评审落成文档）
- **分支和起点：** `formal`，`f3b7b659`

## 做了什么

1. 读计划、五份交接文档、四份验收报告和各任务日志。
2. 在提交态 `f3b7b659` 上实跑 `lake build`、`lake exe jenny_proto`、17 条核心定理的 `#print axioms`、禁用词检索、改动范围检查。
3. 逐条读 `F0`～`F3` 具名定理的陈述和它们依赖的定义，判断定理是否证到了计划写的性质。
4. 对怀疑的地方写临时 Lean 文件（工作区外）经 `lake env lean` 实跑。

## 实测

| 命令 | 结果 |
| :--- | :--- |
| `lake build` | 退出码 0，23 个作业 |
| `lake exe jenny_proto` | 退出码 0，`F0 17/17 AND F1 64/64 F2 29/29 F3 67/67 PROBES PASSED` |
| 17 条 `#print axioms` | 只有 `propext`、`Classical.choice`、`Quot.sound` |
| `ArenaBrand` 九步序列（陈旧别名指针借 `KR` 写入） | `.ok`，`(e0.gen, e0.cells, aliasPtr.gen) = (1, some 99, 0)`；去掉最后一步时 `cells = some 0` |
| `HandleBorrow`，`gen = u32Max - 1` 的 `Live` 槽上 `[dropOwner]` | `slot = free, gen = 4294967295, dropCount = 1` |
| 同一起点 `[get, dropOwner, releaseRead]` | `slot = retired, gen = 4294967295, dropCount = 1` |
| `HandleBorrow`，`[allocOwn, get, get, question]` | `slot = live, readers = 0` |
| `HandleBorrow`，`readers = u32Max` 时 `[get]` | `.ok`，`readers = 4294967296` |
| `grep` `readOptInPlace` / `readSumInPlace` 的调用点 | 只在 `raw_*` 定理和两条探针里，`step` 的分支里没有 |

## 结论

见 [`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../../tests/2026-11-12_f0_f3_independent_review.md)：2 项 Blocker（都在 `F3`）、5 项 Major、8 项 Minor。

## 交付

- 评审报告：[`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../../tests/2026-11-12_f0_f3_independent_review.md)
- 返工交接单：[`formal/docs/handoff/T-20261112-formal-f3-fix2.md`](../../handoff/T-20261112-formal-f3-fix2.md)（只含两项 Blocker）
- 交接索引加注：[`formal/docs/handoff/README.md`](../../handoff/README.md)

## 没做 / 遗留

- 没有复核：`ArenaBrand` 163 条定理的全量公理审计；`F1` 谓词表与 `predicates.ts` 的逐格一致性；`F0` 证明正文。
- 没有改 `antigravity` 写的验收结论原文，也没有改 `formal/README.md` 里的“✅ 已验收”字样；是否改写取决于用户对报告 §4 的裁定。
- Major-1～Major-4 没有派单，等裁定。

## 下一步

1. 用户裁定报告 §4（甲：降名义；乙：按 `F0` 结构重做）。
2. `grok-impl` 执行 `T-20261112-formal-f3-fix2`。

## 裁定后续（2026-11-12）

用户对报告 §4 选乙。新增：

- 结构约束：[`formal/docs/plan/layered_restructure_requirements.md`](../../plan/layered_restructure_requirements.md)
- 交接单：[`T-20261112-formal-f1-fix2`](../../handoff/T-20261112-formal-f1-fix2.md)、[`T-20261112-formal-f2-layered`](../../handoff/T-20261112-formal-f2-layered.md)、[`T-20261112-formal-f3-layered`](../../handoff/T-20261112-formal-f3-layered.md)
- 总体计划头部加结构裁定一行；评审报告 §4、§5 追加裁定与派单补记；交接索引加三行，`F4` / `F5` 改为暂缓。

没做：没有重写总体计划 §3.2～§3.5 的正文，也没有重写 `F4` / `F5` 的旧交接单；`rcheck` 通道、`handle(own)?` 窄化、跨函数品牌实例化在两份分层交接单里列为不做，尚无任务承接。
