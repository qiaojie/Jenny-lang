# T-20261202-wave2-exit-check —— Wave 2 出口核对

- **执行方：** `claude-acceptance`（手动单，按 [验收 SOP](../../rules/acceptance_sop.md) §7 波次出口核对）
- **对象：** `develop` @ `ffd195a7`，`git archive` 导出副本（补链 `compiler/node_modules`）
- **交接单：** [`T-20261202-wave2-exit-check`](../../handoff/T-20261202-wave2-exit-check.md)
- **报告：** [`2026-12-02_wave2_exit_check.md`](../../tests/2026-12-02_wave2_exit_check.md)

## 计划

1. 导出副本跑 `regress --full --with-cli` 与 `--catalog`，从全局 `fuzz_seeds.json` 领新种子跑 `fuzz` 默认档与 `--gc-audit=stress`，单跑 `formal_diff.ts` 看 `formal_lags`；
2. 逐条核对收官计划 §5.1 八项门槛：20 个批次合入状态、关键护栏、提案与缺口状态、临时措施、台账（点名条目与开放 🔴）；
3. 改正状态：`P-04` 卷首与提案总表（第 2 步随 `S2.7-2`）、回测清单落后的基线格、`FM01` 总览排期列；
4. 汇总 20 个批次的流程摩擦与 39 份验收报告（首轮 + 复核）的“需留意事项”，核对每条现状；
5. 报告、收官计划 §5.1 出口实测、`todo.md`、`MEMORY.md` §1。

## 实测

- `regress --full --with-cli`：**44 / 44 通过**（+ `spec_corpus --cross-check --with-cli` ✅，2875 条 × 6 遍差异 0），脚本报告总耗时 708.5 秒（墙钟 11:49，2 核），退出码 0。
- `regress --catalog`：309 / 309 一致，退出码 0。
- `E34`：2959 个单元，接受 838；capability 跳过 0 次；门禁内跳过 37 条全归 `S3.4`。
- `E23`：健全性缺陷 0 / 0、审计缺陷 0；`E24`：0 / 0、审计缺陷 0。
- `fuzz --n 3000 --seed 20280034`：变异体 2019，接受 328，健全性缺陷 0 / 0、审计缺陷 0、R5b 0，退出码 0；加 `--gc-audit=stress` 结果逐项相同，退出码 0；两档 `defects.json` 都为空。
- `formal_diff.ts`：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`。
- `jrt_tests.ts`（`E18`）单跑：136 passed；#101（20 条）、#111（24 条）、#132（16 条）形式化向量回放均“0 跳过”。
- `grep -rn "TEMP(" compiler/src compiler/runtime`：只有 `gen.ts:4928` 一处 `TEMP(D78 …)`（非 `Txx` 口径，同 Wave 1）。
- 现行台账总览：开放 🔴 Major 5 条（`D335`、`D337`、`D338`、`D339`、`D342`）→ 门槛第 5 条不满足，停下请用户裁定；**用户 2026-12-02 批准延期，目标 Wave 3 出口（`S2.8-Z`）前清零**。

## 改动

- `docs/tests/2026-12-02_wave2_exit_check.md`（新建）
- `docs/log/tasks/T-20261202-wave2-exit-check.md`（本文件，新建）
- `docs/handoff/T-20261202-wave2-exit-check.md`：文末“完成情况汇总”
- `docs/ledger/compiler.md`：`D335`、`D337`、`D338`、`D339`、`D342` 状态轨迹追加延期批准记录
- `docs/ledger/formal.md`：`FM01` 总览排期列“待验收”改“已验收”
- `docs/design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md`：卷首加“第 1、2 步已落地并验收”状态行
- `docs/design/specs/proposal/README.md`：`P-04` 行状态改正
- `docs/design/specs/tests/regression_catalog.md`：`E7`、`E8`、`E15`、`E23`、`E25`、`E29`、`E31`、`E34`、`E36`、`E37`、`E40`、`E41`、`E43`、`E44` 补本次实测
- `docs/tests/fuzz_seeds.json`：登记种子 `20280034`，`next_seed` → `20280035`
- `docs/plan/archive/s2_closure_execution_plan.md`：卷首状态、§5.1 出口实测
- `docs/plan/todo.md`：Wave 2 整组移到“已完成”
- `MEMORY.md` §1

## 需留意事项（告知）

- 门槛第 5 条经用户批准延期：5 条 🔴 Major 须在 Wave 3 出口前清零，Wave 3 出口核对要复查。
- 流程摩擦 8 组（报告 §9.2）待用户定改哪些规则；其中第 5 条“确定性门禁覆盖面”是 Wave 1 §6.2 第 9 条复发，按铁律 5 建议写结构方案（工具单）。
- 告知项 19 条（报告 §10），其中 `paramModes` 可选（失败开放）与 `E0213` 判定列漏写 `TreeOnly` 两条建议登记或排清债。
