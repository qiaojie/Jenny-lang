# T-20261112-s2-1c-t6-acceptance：S2.1c T6 独立验收（第 1 轮）

- **Agent：** claude-acceptance
- **状态：** ✅ 完成（T6 未通过，已写返工交接；三项待用户裁定）
- **来源：** 用户 2026-11-12“T6 已完成”
- **报告：** [`2026-11-12_s2_1c_t6_acceptance.md`](../../tests/2026-11-12_s2_1c_t6_acceptance.md)
- **分支：** `S2.1c`，基准 `b5651a2`

## 做了什么

1. 读实施日志（现状实测、修复表、影响面、撤回变异、§6 未做项）。
2. 导出副本上跑 G4、`grammar-check`、`diag-check`、新种子 fuzz、补丁指标、`skip_gate --census`。
3. 留出探针 46 个；对实施方 §6 的三条未做项逐一实测，在起点 `5946d67` 上对照。

## 实测

- `regress --full` 36 / 36（128.1 秒）；`--catalog` 309 = 309；`fuzz --n 3000 --seed 20261303` 缺陷 0 / 0；补丁指标 R −1，其余不变。
- 转发 + `catch` 穷尽 `match`：起点 `E0337`，现在零诊断，`run` `illtyped`。
- `p?` 在 `-> i64` 函数里：起点、现在都零诊断，`run` `illtyped`。
- `dyn` 上 `is Other(o)`：接受，`run` 通过（不命中）；`is Circle { r: x }`：接受，`run` `unrunnable`。

## 没做 / 交接

- 没有重做撤回变异（实施方 11 刀加 fuzz 守卫）。
- 下一步：用户裁定报告 §4 三项；T6 返工后第 2 轮验收。
