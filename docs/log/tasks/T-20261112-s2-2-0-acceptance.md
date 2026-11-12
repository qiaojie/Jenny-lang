# T-20261112-s2-2-0-acceptance：S2.2-0 独立验收

- **Agent：** claude-acceptance
- **状态：** ✅ 完成（S2.2-0 已验收）
- **来源：** 用户 2026-11-12“S2.2 已实施”
- **报告：** [`2026-11-12_s2_2_0_acceptance.md`](../../tests/2026-11-12_s2_2_0_acceptance.md)
- **分支：** `S2.2`（worktree `/home/ubuntu/workspace/.worktrees/jenny/S2.2`），基准 `0aa0a18`

## 做了什么

1. 读实施日志的两张对照表、`predicates.ts` 逐处表、9 项待裁定。
2. 导出副本上跑 G4、四个 `*-check`、新种子 fuzz、补丁指标。
3. 抽读 `next/05` §1.5、§3.5 与 `core/00` 的改动；grep `invalidate`、`W0301`。
4. 留出探针 20 个（门禁内与 `--allow-vnext`），可疑的在起点 `5946d67` 上对照。
5. 登记台账 `D88`、`D89`，对 9 项待裁定给意见。

## 实测

- `regress --full` 36 / 36（123.7 秒）；`--catalog` 309 = 309；四个 `*-check` 通过；`fuzz --n 3000 --seed 20261302` 缺陷 0 / 0；补丁指标不变。
- `Opt<borrow S>`、`g<borrow S>(null)`、`HB<S?>` 零诊断（起点相同）。
- `handle []i64`、`handle(own) []i64` 门禁后零诊断（起点前者相同，后者起点不能解析）。

## 没做 / 交接

- 规范改动约 400 行，没有逐行通读，抽读了 `next/05` 两节与 `core/00`。
- 没有重做撤回变异（实施方 11 刀）。
- `DropEff` 推导器按用户裁定拆成独立任务，还没有交接文档。
- 下一步：用户拍板第 1、2、9 项；`S2.2-1` 开工前要等 T6（`R5a`、`R5d`）与 `D89`。
