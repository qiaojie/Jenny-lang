# T-20261128-wave1-exit-check —— Wave 1 出口核对

- **执行方：** `claude-acceptance`（用户 2026-11-28 确认由验收线按 [验收 SOP](../../rules/acceptance_sop.md) §7 做）
- **对象：** `develop` @ `27cc7570`
- **报告：** [`2026-11-28_wave1_exit_check.md`](../../tests/2026-11-28_wave1_exit_check.md)

## 计划

1. 导出副本跑 `regress --full --with-cli` 与 `--catalog`，记 `E34` capability 跳过数；
2. 确认在用临时措施清零、Wave 1 各单点名台账条目均已验收；
3. 改提案总表 2B′ 三行与其他残留状态；回测清单 `E2` / `E11` 同步实测计数；
4. 更新执行计划（§4.1 出口门槛）、`todo.md`、`MEMORY.md` §1；
5. 汇总各批次流程摩擦交用户。

## 实测

- `regress --full --with-cli`：42 / 42 通过，总耗时 715.4 秒，退出码 0；`--catalog`：309 / 309 一致，退出码 0。
- `E34`：2647 个单元，接受 700，capability 跳过 0 次；门禁内跳过 31 条全归 `S3.4`。
- `E2`：144 码 / 28 别名 / 26 故障名（回测清单原记 142 码，已同步）。
- `grep -rn "TEMP(" compiler/src compiler/runtime`：只有一处 `TEMP(D78 …)`（非 `Txx` 口径，`D78` 开放，排阶段 4）。

## 改动

- `docs/tests/2026-11-28_wave1_exit_check.md`（新建）
- `docs/design/specs/proposal/README.md`：§4.2 2B′ 三行改为已落地并验收；§4.1 移出已拍板的 `P-04`
- `docs/design/specs/tests/regression_catalog.md`：`E2`、`E11` 计数同步
- `docs/ledger/compiler.md`：`D147` 总览行排期列更正
- `docs/plan/archive/s2_closure_execution_plan.md`、`docs/plan/todo.md`、`MEMORY.md`

## 需留意事项（告知）

- 流程摩擦 9 项未解决（报告 §6.2），待用户定改哪些规则。
- `G-38` 仍待裁定；`D308`、`D313` 为 B2b 后开放的 Minor。
