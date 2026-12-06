# 独立验收报告：`T-20261206-retire-with-cli`（退役 `--with-cli`，并入 F1～F3）

- **验收线：** `claude-acceptance`（手动验收，非编排模式）
- **日期：** 2026-12-06
- **验收对象提交：** `1e8227fd`（实现 `8f68b9bc`，日志与汇总 `1e8227fd`；基于 `develop` `f6607b49`，20 个文件）
- **交接单：** [`T-20261206-retire-with-cli.md`](../handoff/T-20261206-retire-with-cli.md)
- **结论：** **已验收**

## 一句话结论

`--with-cli` 已彻底退役：两个入口再传都退出 2 并提示已退役。现在 `--full`（5 遍）和 `--full --fast`（2 遍）两档，都带 16 条 CLI 壳抽检；敏感入口与波次出口改跑 `--full`。F1～F3 一并修好。

验收线在导出副本上做了 4 刀撤回变异，全部精准变红。`regress --full` 47/47，E16x 74.5 秒，退役前 `--with-cli` 是 788 秒。preflight 退出码 0，`compiler/src/` 零改动。

---

## 1. 门禁实测（导出副本 `1e8227fd`）

| 项 | 结果 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json` / `npm --prefix compiler run typecheck` | 0 错误 / 0 错误 |
| `regress_efficiency_test.ts` | 26 / 26 |
| `orchestrator_v1_test.ts` | 305 / 305（349 秒） |
| `orchestrator_v1_1_test.ts` | 242 / 242 |
| `cd compiler && node tools/regress.ts --full` | **47 / 47 + E16x ✅**：3115 条 × 5 遍 + CLI 壳抽检 16 条，差异 0；**E16x 74.5 秒**，总耗时 450.0 秒（并发 2）；E13、E38、E47 都通过 |
| `regress.ts --catalog` | 314 / 314 一致 |
| `preflight.ts --task T-20261206-retire-with-cli --base develop`（worktree） | 全部通过，退出码 0；唯一一条 `[WARN]` 是其他批次 `plan.md` 的状态词，与本单无关 |
| `patch_census` | preflight 第 8 项实跑；本单不改 `compiler/src/`，增减为 0 |

**核对实施方数字：** 26 / 305 / 242、47 / 47、`--catalog` 314 都一致。E16x 实施方报 70.2 秒，本轮 74.5 秒；全量实施方报 420.9 秒，本轮 450.0 秒。差别来自机器负载。

## 2. 交接单逐项核对

| 项 | 结果 |
| :--- | :--- |
| A `spec_corpus.ts` | ✅ 逐条起进程那一遍与 `cli` dump 字段已删除；`mode` 只剩 `full` / `fast`；**两档都跑 16 条 CLI 抽检**，汇总行格式统一。`--with-cli` 不论和什么参数组合都退出 2，并提示已退役（`--with-cli`、`--cross-check --with-cli`、`--cross-check --fast --with-cli` 三种都实测过） |
| B `regress.ts` + F1 | ✅ `--with-cli` 退出 2 并打印用法。调度函数移到 `regress_schedule.ts`，`regress.ts` 无条件执行 `main()`；仓库内已没有别的文件 import `regress.ts`（已 grep），所以不会因 import 误触发运行 |
| C 编排器 + F2/F3 | ✅ 两个名字已改：`E16X_FULL_TRIGGERS`（名单 7 项不变）、`needsFullCrossCheck`；敏感入口升 `--full`；`regressModeLabel` 遇到缺省或旧值 `"with-cli"` 都显示 `regress --full`；`sendDoneCard` 仍兼容读旧键。F2 改为 `linkSync` 归还，rename 前还会再核对一次 token。F3 的注释、提示词都已改，`prompts.ts` 的例外清单补齐为 7 个入口 |
| D 测试 | ✅ 新增 2d / 2g（退役提示）、2b（名单逐项）、2l（软链接调用）、2m（`--full` 含抽检）、1g / 1h（F2）；`case16(b)` 改为断言 `--full` 并覆盖旧值兼容 |
| E 文档 | ✅ SOP、协作规范、编排设计、回测清单、`tools/README.md`、`todo.md` 都已同步。`rg -- --with-cli` 剩下的命中都是退役提示、旧键兼容、修改记录、测试断言，以及编排设计附录 A.3（历史审阅建议，本来就不该改） |

## 3. 撤回变异（导出副本，每刀只改一处）

| 编号 | 变异 | 结果 |
| :--- | :--- | :--- |
| MA | `crossCheck` 里 CLI 抽检只在 `fast` 档跑（还原旧行为） | **✘ 2m**：`--full` 汇总行不含“CLI 壳抽检 16 条” |
| MB | `regress.ts` 恢复 `resolve(argv[1]) === 真实路径` 守卫（还原 F1） | **✘ 2l**：`status=0 out=`（空输出） |
| MC | `restoreReclaimedLock` 的 `linkSync` 改为 `renameSync`（还原 F2） | **✘ 1g**：`over=true after={"token":"old-holder"}`（新锁被覆盖） |
| MD | `gates.ts` `fullMode` 恒为 `false`（敏感入口不再升档） | **FAIL** `case16(b)` 敏感入口自动升级 `--full` |

4 / 4 精准变红，各只红一条断言。

## 4. 修法性质

| 修复 | 判定 |
| :--- | :--- |
| 退役 `--with-cli`、两档都带抽检 | **根本**（删掉分支，没有加兜底逻辑） |
| F1 调度移到独立模块 | **根本**（入口不再需要路径比较） |
| F2 `linkSync` 归还 + rename 前核对 token | **根本**（覆盖他人锁的路径已消除）。还剩一个理论窗口：核对 token 到 rename 之间仍有极短的时间差；如果归还因 EEXIST 失败，被移走锁的持有者会以为自己还持有锁。要同时满足 ≥3 方并发、持锁者恰好退出、交错落在微秒级窗口，现行使用方式下可以忽略，记为告知 |
| F3 注释与提示词 | 文档类 |

新增 `TEMP(` 0 处。

## 5. 需留意事项（告知）

- 测试 mock 里匹配 `regress.ts --full` 的分支仍记作 `regress-full-cli`，只是内部计数名，不影响断言。
- `regression_catalog.md` 各行“此前”记录里的 `--with-cli` 实测数字属于历史，按交接单不改。
- 本单分支基于 `f6607b49`，`develop` 尚未前进，可以直接合入。

## 6. 流程摩擦

无。
