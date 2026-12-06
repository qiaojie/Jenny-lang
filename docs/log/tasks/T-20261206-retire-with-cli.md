# T-20261206-retire-with-cli 任务日志

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **分支：** `T-20261206-retire-with-cli`（独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261206-retire-with-cli`，起点 `develop` `f6607b49`；实现提交 **`8f68b9bc`**）
- **交接单：** [`T-20261206-retire-with-cli.md`](../../handoff/T-20261206-retire-with-cli.md)
- **性质：** 退役 E16x 逐条起进程一遍（`--with-cli`），收敛为 `--full` / `--full --fast` 两档（均含 CLI 壳 16 条代表性抽检），并一并关闭上一单复核遗留的 F1～F3；不改 `compiler/src/`，不改 E1～E47 门禁内容与判据。**无需更新台账**（本单未涉及 `docs/ledger/` 下开放台账条目）。

## 1. G2 先红测试记录

在实施代码改动前，先改写 [`tools/tests/regress_efficiency_test.ts`](../../../tools/tests/regress_efficiency_test.ts)（新增 `E16X_FULL_TRIGGERS` / `needsFullCrossCheck`、退役参数退出码 2、`--full` 汇总行含 `CLI 壳抽检 16 条差异 0`、F1 软链接绝对路径调用 `regress.ts --only E3`、F2 `restoreReclaimedLock` `linkSync` 原子归还与独立模块 `regress_schedule.ts` 导入）。实施前试跑先红：

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../compiler/tools/regress_schedule.ts'
```

## 2. 实现记录与修法性质汇总（实施 SOP §4.1）

| 板块 | 改动文件与唯一定义处 | 改动要点 | 修法性质 |
| :--- | :--- | :--- | :---: |
| **A. `spec_corpus.ts` 退役 `--with-cli`** | `compiler/tools/spec_corpus.ts` | 删除 `with-cli` 模式及全量逐条起进程一遍；`crossCheck` `mode` 收敛为 `"full" \| "fast"`，两档均执行 16 条 CLI 壳抽检（`pickCliSampleIndices` + `probeCliAll`，仍由 `--jobs` / `JENNY_XCHECK_JOBS` 控制抽检并发），汇总行统一输出 `N 条 × K 遍（…）+ CLI 壳抽检 16 条差异 0`；`--dump` 不再产出 `cli` 字段；传入 `--with-cli` 立刻报错退出码 `2` 并提示“已于 2026-12-06 退役，用 `--full`”。 | **根本解决** |
| **B. `regress.ts` + F1 独立调度模块** | `compiler/tools/regress_schedule.ts`（新建）、`compiler/tools/regress.ts` | 删除 `--with-cli` 分支与用法说明，传入 `--with-cli` 退出码 `2` 并打印退役提示；将 `SERIAL_TAIL_IDS` / `scheduleRegressIds` 抽至无副作用叶子模块 `regress_schedule.ts`，`regress.ts` 移除路径比较守卫、恢复无条件 `await main()`，根治软链接绝对路径下静默空跑退出 0（F1）。 | **根本解决** |
| **C. 编排器两档分流 + F2/F3** | `tools/orchestrator/gates.ts`、`store.ts`、`state_machine.ts`、`prompts.ts`、`notifier_lark.ts`、`types.ts` | ① `gates.ts` 更名 `E16X_FULL_TRIGGERS` / `needsFullCrossCheck`，敏感入口升档 `--full`，常规单走 `--full --fast`，`RegressFullMode` 收敛为 `"fast" \| "full"`，`regressModeLabel` 缺省或遇旧值 `"with-cli"` 一律映射为 `regress --full`；② `state_machine.ts` 写前清理旧键、飞书完成卡保留读旧键 `regress --full --with-cli` 兼容、不再写旧键；③ F2：`store.ts` 新增 `restoreReclaimedLock` 使用 `linkSync` 原子归还（目标已存在 `EEXIST` 绝不覆盖新锁），并在 `renameSync` 前二次核对 token；④ F3：`prompts.ts:159` 补齐 7 个敏感入口清单（引用 `E16X_FULL_TRIGGERS`），并同步 `gates.ts` / `state_machine.ts` / `notifier_lark.ts` / `types.ts` / `store.ts` 注释与文案。 | **根本解决** |
| **D. 自动化单测** | `tools/tests/regress_efficiency_test.ts`、`tools/tests/orchestrator_v1_test.ts` | 逐一锁定 7 个敏感入口、双 CLI 退役退出码 2、`--full` 真实 CLI 抽检汇总行、F1 软链调用、F2 `linkSync` 归还、`regress_schedule.ts` 调度不变量，以及 `orchestrator_v1_test.ts` `case16` 敏感入口升 `--full` 与旧值兼容。 | **根本解决** |
| **E. 现行规则与设计同步** | `docs/rules/acceptance_sop.md`、`implementation_sop.md`、`agent_collaboration.md`、`docs/design/tools/agent_orchestrator_design.md`、`docs/design/specs/tests/regression_catalog.md`、`tools/README.md`、`docs/plan/todo.md` | 同步全部现行两档口径与波次出口改跑 `regress --full`；历史日志、验收报告、台账、附录与修改记录保持原文不改。 | **根本解决** |

本单全部 5 个板块均为**根本解决**，零临时补丁（0 个 `// TEMP(`），未触及 `compiler/src/`。

## 3. 自检与完成标准实测对照

| # | 验证项 | 命令 | 实测结果 |
| :-: | :--- | :--- | :--- |
| 1 | 双类型检查 | `npx --prefix compiler tsc -p tools/tsconfig.json && npm --prefix compiler run typecheck` | **0 错误** |
| 2 | 专项单测 | `node tools/tests/regress_efficiency_test.ts` | **26 / 26 通过**（含 F1 软链、F2 `linkSync`、退役退出 2、`--full` 真实 16 条 CLI 抽检） |
| 2b | 编排器 V1 / V1.1 单测 | `node tools/tests/orchestrator_v1_test.ts && node tools/tests/orchestrator_v1_1_test.ts` | V1 **305 / 305 通过**（288s）；V1.1 **242 / 242 通过**（21.1s） |
| 3a | 覆盖校验 | `cd compiler && node tools/regress.ts --catalog` | **314 / 314 一致** |
| 3b | 全量默认回归 | `cd compiler && node tools/regress.ts` | **47 / 47 项通过**，总耗时 **364.9s**（并发 2） |
| 3c | 敏感入口全量 `--full` | `cd compiler && node tools/regress.ts --full` | **47 / 47 项通过 + `E16x --full` ✅**（`3115 条 × 5 遍 + CLI 壳抽检 16 条差异 0`），`E16x` 耗时 **70.2s**（脚本内 `69.8s`），整轮 **420.9s**（并发 2）；对比退役前同机 `--with-cli`（**788s**），E16x 耗时下降 **91.1%**（**11.2× 提速**） |
| 4 | 双入口退役报错 | `node tools/regress.ts --full --with-cli` 与 `node tools/spec_corpus.ts --cross-check --with-cli` | 均返回退出码 **`2`**，并打印“已于 2026-12-06 退役，用 `--full`”提示 |
| 5 | F1 软链绝对路径调用 | `T=$(mktemp -d); ln -s "$PWD/compiler" "$T/c"; node "$T/c/tools/regress.ts" --only E3` | 正常打印 `\| E3 \| 属性登记 \| ✅ \| 0.3s \|` 与 `部分运行：1 / 1 项通过`，退出码 **`0`** |
| 6 | `--with-cli` 残留检索 | `grep -rn -- "--with-cli" tools/orchestrator compiler/tools docs/rules docs/design/tools tools/README.md` | 仅剩退役报错/提示（`regress.ts`、`spec_corpus.ts`、`store.ts`）、旧键兼容（`state_machine.ts`）与历史附录/修改日志（`agent_orchestrator_design.md`） |
| 7 | 提交前预检 | `node tools/preflight.ts --task T-20261206-retire-with-cli --base develop` | 随本日志与交接汇总提交后实测确认退出码 0 |

## 4. 需留意事项（告知）

- `E16x` 现已彻底收敛为 `--full`（5 遍进程内 + 16 条 CLI 壳抽检，同机实测 `70.2s`）与 `--full --fast`（2 遍进程内 + 16 条 CLI 壳抽检）两档；任何旧脚本或旧交接单再传 `--with-cli` 都会立刻以退出码 2 被拦截。
- `tools/orchestrator/gates.ts` 导出符号已按交接单由 `needsFullCliCrossCheck` 更名为 `needsFullCrossCheck`、`E16X_FULL_CLI_TRIGGERS` 更名为 `E16X_FULL_TRIGGERS`；仓库内全部引用已同步。

## 5. 流程摩擦

- 无。
