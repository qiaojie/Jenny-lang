# T-20261206-regress-efficiency-batch2：回归效率优化第 2 批（去单测子进程冷启 + 全仓共享检查束）

- **来自 / 交给：** 用户 2026-12-06 拍板合并方向 A 与方向 B 为一单推进 → `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **分支和起点：** `T-20261206-regress-efficiency-batch2`，起点 `develop` `8ddf1be3`
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261206-regress-efficiency-batch2`（已补链 `compiler/node_modules`）
- **结构设计卡：** [`docs/plan/archive/2026-12-06_regress_efficiency_batch2_plan.md`](../plan/archive/2026-12-06_regress_efficiency_batch2_plan.md)
- **落地的提案：** 无

## 要做什么

1. **方向 A（消除单测冗余子进程冷启）**：
   - 将 `compiler/src/jenny.ts` 拆出无副作用模块 `compiler/src/jenny_cli.ts`（导出 `runJennySync` / `runJennyCli`，零新增模块级可变状态，保持 `E37` 16/16 不变），`jenny.ts` 保持无条件 CLI 入口；
   - 新增进程内测试捕获辅助 `compiler/tests/cli_inproc.ts` 与 `compiler/tools/spec_audit_lib.ts`；
   - 将 `E9`（`pkg_identity_tests` / `type_identity_tests` / `gc_policy_tests` / `builtins/run_tests`）、`E20`（`exec_tests`）、`E12`（`spec_audit_tests`）、`E35`（`syntax_tests`）中重复测试语义/运行/审计逻辑的 `spawnSync` / `execFileSync` 改为进程内调用，**每套套件保留 1～2 条真实 CLI 子进程冒烟用例**；
   - `E13`（`regress.ts` `seed()`）保留全部 20 次真实 `jenny check` 子进程，改为 `Math.min(jobs, 2)` 并发执行。
2. **方向 B（全仓共享检查束，落实 `todo.md` §5 第 2 条）**：
   - 新增只读组合运行器 `compiler/tools/corpus_bundle.ts`，一次遍历 3204 共享单元（`E23` / `E31` D33 / `E34` / `E36`）、17 份 `docs/tests/*.cases` 探针（`E33` / `E36`，精确处理 `stripModule`）、3143 格转换网格 v2（`E32` / `E36`）以及剩余 `library`/`benchmarks`（`E36`）；
   - `regress.ts` 在命中 ≥2 个共享项时默认启用共享束并按原序输出 E1–E47 表行，同时支持 `--no-bundle` 强制独立运行对照；
   - 所有独立脚本保持单跑能力与原有摘要零变化。
3. **测试、文档与零差异锁**：
   - 补齐 `regress_efficiency_test.ts` 专项测试锁（进程内 CLI 与真实 CLI 一致性、共享束 vs `--no-bundle` 逐字零差异、`--no-bundle` 参数解析）；
   - 同步 `docs/design/specs/tests/regression_catalog.md` 与 `docs/plan/todo.md`（不越权勾选 `- [x]`）；
   - 完成导出副本 3 刀撤回变异验证、全量门禁与 `preflight.ts`。

## 不做什么

- 不改 `compiler/src/` 的语义检查、降级与运行时逻辑，不新增任何模块级可变状态。
- 不修改验收线维护的只读脚本 `docs/tests/2026-11-06_conversion_grid_v2_run.ts` 与 `.cases` 探针文件。
- 不改变任何 E1–E47 门禁项的判定标准与摘要口径。

## 完成标准

1. `npx --prefix compiler tsc -p tools/tsconfig.json` 与 `npm --prefix compiler run typecheck` 均为 0 错误。
2. `node tools/tests/regress_efficiency_test.ts`、`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts` 全绿；`regress.ts --only E23,E31,E32,E33,E34,E36` 与 `--no-bundle` 6 项摘要逐字一致。
3. 导出副本 3 刀撤回变异（`E36` 冲突、`E34` capability skip、`E31` 探阶段副作用）在共享束路径下精准变红。
4. `cd compiler && node tools/regress.ts --catalog` 一致，`node tools/regress.ts` 47/47 全绿，`node tools/regress.ts --full`（命中 `src/jenny.ts` / `tools/regress.ts` 敏感入口例外）47/47 + `E16x --full` 全绿，并记录实测提速对照。
5. `node tools/preflight.ts --task T-20261206-regress-efficiency-batch2 --base develop` 退出码 0。

## 完成后

1. 补全任务日志 `docs/log/tasks/T-20261206-regress-efficiency-batch2.md`（每项标明修法性质），在本文末追加 `## 完成情况汇总`，提交并带 `Agent:`、`Task:` 标记。
2. 汇报实测结果，交 `claude-acceptance` 独立验收。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **提交**：计划交接 `1922fc45`；实现与测试 `1dde649c`；任务日志与交接汇总（随本提交入库）
- **交付摘要**：
  - 方向 A：抽离零副作用 `compiler/src/jenny_cli.ts`、`compiler/tools/spec_audit_lib.ts` 与 `compiler/tests/cli_inproc.ts`，迁移 `E9`/`E12`/`E20`/`E35` 重复子进程调用（每套均保留真实 CLI 子进程冒烟），`E13` 保持 20 次真实 CLI 子进程并发执行；`E37` 保持 `src 16 / runtime 0`。
  - 方向 B：抽离 `ref_exec_lib` / `skip_gate_lib` / `probe_conform_lib` / `ty_audit_lib` 单一真值模块，新增只读 `compiler/tools/corpus_bundle.ts` 单遍共享 `{E23,E31,E32,E33,E34,E36}` 检查结果；`regress.ts` 默认启用并支持 `--no-bundle`；`compiler/src/jenny_cli.ts` 与 `compiler/tools/corpus_bundle.ts` 已补入 `E16X_FULL_TRIGGERS`；未修改只读 `docs/tests/2026-11-06_conversion_grid_v2_run.ts` 与 `.cases`。
- **实测结果**：
  - `tsc -p tools/tsconfig.json` & `npm --prefix compiler run typecheck`：0 错误；
  - `tools/tests/regress_efficiency_test.ts`：32 / 32 通过（含进程内 CLI 逐字节对拍 + 共享检查束 vs `--no-bundle` 6/6 项逐字符一致）；
  - `tools/tests/orchestrator_v1_test.ts` & `orchestrator_v1_1_test.ts`（242/242）全绿；`regress.ts --catalog` 314 / 314 一致；
  - 导出副本 4 刀撤回变异（`E36` 冲突、`E34` 能力跳过、`E31` D33 探阶段效应、`jenny_cli` 退出码破坏）4 / 4 精准拦截；
  - 全量 `node tools/regress.ts`：**47 / 47 ✅，245.8 秒**（对比基线 `364.9s` 净提速 **119.1s / -32.6%**）；
  - 全量 `node tools/regress.ts --full`：**47 / 47 + `E16x --full`（3115×5 + CLI 壳 16 条差异 0）✅，336.1 秒**（对比基线 `420.9s` 净提速 **84.8s / -20.1%**）。
- **任务日志**：[`docs/log/tasks/T-20261206-regress-efficiency-batch2.md`](../log/tasks/T-20261206-regress-efficiency-batch2.md)

## 验收结论

- **结论：** 需返工（1 项阻塞）
- **验收线与日期：** `claude-acceptance`，2026-12-06；报告 [`docs/tests/2026-12-06_regress_efficiency_batch2_acceptance.md`](../tests/2026-12-06_regress_efficiency_batch2_acceptance.md)
- **已核实：**
  - tsc 与 typecheck 0 错误；单测 32 / 305 / 242；
  - `regress` 47/47（240.4 秒），`--full` 47/47 + E16x（316.4 秒），`--catalog` 314，preflight 退出码 0；
  - 六项摘要三方逐字一致：基线独立跑、共享束、`--no-bundle`；
  - 验收线 5 刀变异中 4 刀符合预期。
- **返工项：**
  - **R1（阻塞）** `corpus_bundle.ts` Pass 1 吞掉检查器异常。抛了异常的单元既不喂给 E23 / E34，也不判红；独立跑时进程会崩溃判红。验收线变异 X1（35 号 `A1-P1` 抛异常）下，共享束 6/6 全绿，`--no-bundle` 下 E23、E34 都是 ❌。
  - **修法：** 最终仍抛异常的单元一律判 E23、E34 失败，不论 E31 选没选，并补测试锁。
  - **复核方式：** 重放 X1。
- **顺手处理（不阻塞）：** 报告 §5 的 N1～N5，即共享束耗时列的意思、E32 分类逻辑是复制的、`exec_tests` 丢了单条超时、D33 重试时 E36 重复计数、设计卡状态。

### 返工修复汇总（2026-12-06，`agy-code`）

- **状态**：🔎 返工修复自检通过（按用户指示仅跑定向单测与双向 `tsc`，未重跑全量回归）
- **修复内容**：
  - **R1（根本解决）**：拆分无副作用 `compiler/tools/corpus_bundle_lib.ts`（`runSharedCorpusPass` 纯函数）+ 薄入口 `corpus_bundle.ts`（并同步将 `corpus_bundle_lib.ts` 纳入 `E16X_FULL_TRIGGERS`）；Pass 1 中无论是否选中 `E31`，最终仍抛异常的单元一律令 `E23`、`E34`（及规范语料崩时的 `E31`）判红并输出 `检查器抛异常 N 个单元：<首个 id>…`，不再误标为 `D33 失败`。
  - **N4（根本解决）**：`ty_audit_lib.ts` 新增 `discardUnit()`，D33 探阶段抛错后重试前撤回未定论的单元与写入计数，彻底消除 `E36` 重复计数。
  - **N1 / N2 / N5**：`regression_catalog.md` 补注共享束耗时列语义；`classifyGridCase` 补注 `2026-11-06_conversion_grid_v2_run.ts` 出处与同步义务；设计卡卷首状态已更新。
- **定向验证**：
  - `node tools/tests/corpus_bundle_test.ts`：**4 / 4 通过**（锁定 `R1a` X1 同构、`R1b` 无 `E31` 组合、`R1c` 检查器真崩、`N4` D33 重试去重；已同步接入 `regress_efficiency_test.ts` `4g`）；
  - `npx --prefix compiler tsc -p tools/tsconfig.json` & `npm --prefix compiler run typecheck`：**0 错误**。

## 复核结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-12-06；复核见 [验收报告](../tests/2026-12-06_regress_efficiency_batch2_acceptance.md) 末节
- **R1：** 已根本解决。重放 X1，共享束下 E23、E34 都是 ❌；不含 E31 的组合同样判红；`corpus_bundle_test.ts` 4/4 锁住。
- **N 项：** N1、N2、N4、N5 已处理，N3（`exec_tests` 单条超时）保留为告知项。
- **门禁：**
  - `regress --full` 47/47 + E16x，327.6 秒；
  - 单测 33 / 4 / 305 / 242；
  - `--catalog` 314。
  - preflight 只有第 2 项因返工汇总的标题层级不合约定而失败，其余全过，判为不阻塞。
