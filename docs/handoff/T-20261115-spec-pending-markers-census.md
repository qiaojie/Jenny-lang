# T-20261115-spec-pending-markers-census：清点规范里的“编译器待补 / 待实施”标记

- **来自 / 交给：** claude-acceptance → claude-code（用户 2026-11-15 指定）
- **分支和起点：** `S2.2`（worktree `.worktrees/jenny/S2.2`），起点是本文档所在的提交。
- **时机：** 本单以读和核对为主，不改编译器，可以穿插在其他单子之间做。它会改规范里的标注文字、改台账；如果正好有别的单子在改同一卷规范，排在那张单交付之后再做。
- **来由：** `D114`（R3-B）、`D115`（R5-A）是 2026-11-05 写进规范的“编译器待实施”，当时没有登记台账，搁了 10 天才被用户问出来。验收线在起点上统计，规范里还有 28 处同类标记，与台账没有逐条对应：

  ```text
  $ grep -rc "编译器待实施\|编译器待补" docs/design/specs/{core,surface,next} | grep -v ":0"
  core/02_ownership_and_borrowing.md:5
  core/01_types.md:3
  next/00_syntax_and_control_flow.md:1
  next/08_diagnostics_registry.md:17
  core/04_errors_and_effects.md:1
  next/01_traits_and_generics.md:1
  ```

- **必读：** 台账 `docs/tests/2026-11-06_r15_deferred_issues.md`（尤其 `D114`、`D115` 的写法）；[`spec_change_sop.md`](../rules/spec_change_sop.md) §1（C 级文字修订）；[实施 SOP](../rules/implementation_sop.md) §5。

## 要做什么

1. **列全清单：** 用 grep 列出 `docs/design/specs/` 下（`archive/` 除外）全部“编译器待补”“编译器待实施”“待实施（独立切片）”以及意思相同的说法。先 grep 一遍近义写法（如“检查器尚未”“尚未收口”“现行检查器仍”），把命中的口径写进日志。`D114`、`D115` 已经登记、已经排期，列进清单但不用再核对。
2. **逐处核对编译器现状，每处都要实测：**
   - 写一个探针，或者找出能覆盖它的现有语料；
   - 在起点上跑 `node compiler/src/jenny.ts check`（涉及运行期的跑 `run`）；
   - 输出原样贴进日志。
   - 结论只能是三种之一：**已实现**、**部分实现**、**未实现**。
3. **按结论处理：**
   - **已实现：** 删掉规范里的标记，按 C 级文字修订处理。日志里写明依据：覆盖它的语料编号或探针加实测输出。没有语料覆盖的，顺手补一条语料，并在同一提交里提交。
   - **部分实现 / 未实现：** 在台账登记新项，写法与 `D114` 一样：来源、现象、实测、归属、关闭条件。规范里的标记保留，并加上台账编号，例如“编译器待补（台账 `D1xx`）”。
   - 拿不准怎么判的：列为待裁定，不要自行择一。
4. **给归属建议：** 对登记的每一项，写明建议归到哪个切片或任务（`S2.2-3`、`S2.2-4`、`S2.2b`、P-26 切片、小单等），并说明理由。最后汇成一张总表。

## 不做什么

- 不改编译器，不修任何缺陷，修复另行派单。
- 不改规范的语义，只改“待补”这类状态标注；发现条文本身有问题的，登记即可。
- 不动 `docs/design/archive/`。

## 完成后

1. 产物：
   - 清点报告 `docs/tests/2026-11-15_spec_pending_markers_census.md`，内容是逐处结论、实测和总表；
   - 台账新项；
   - 规范标注的修改。
2. 任务日志写在 `docs/log/tasks/T-20261115-spec-pending-markers-census.md`，在本文档末尾写“完成情况汇总”。所有提交都带 `Agent:`、`Task:` 标记；不推送。
3. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 抽查。
