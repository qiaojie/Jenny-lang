# 复核报告：T-20261206-std-lightweight-runner（返工复核，第 1 轮返工后）

- **验收线**：`claude-acceptance`（返工复核，编排批次 `B-20261206-std-lightweight-runner`）
- **复核日期**：2026-12-06
- **复核对象提交**：`31fed7b9`（相对 merge-base `2fac4229` 改动 25 个文件）；返工代码提交 `ceb0f200`；验收 worktree 起点 `bcd90959`
- **首轮报告**：[`2026-12-06_std_lightweight_runner_acceptance.md`](./2026-12-06_std_lightweight_runner_acceptance.md)（结论“退回返工”，原因：撤回变异 V4、V5 存活，属漏测）
- **留出探针与变异脚本**：沿用首轮目录 [`2026-12-06_std_lightweight_runner_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/)，复核轮没有新增格子
- **结论**：**已验收**

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 47/47（复用 PREFLIGHT `f9de48bf` 实测，其后只差回归中性路径；`E16x --full` 本次实跑：3115 × 5 遍 + CLI 壳 16 条，差异 0，80.7 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 78 / F 28 / T 9 / R 264 / W 128 / K 47 / G 12`，与首轮一致，返工没有净增 |
| `impact_scan` | 可比文件 8146 个，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `640635001`：健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`） |

## 2. 返工增量审阅

- 主控实测：相对首轮验收对象 `9b49d6f8`，编译器源码和 `library/` 都没有改动。我用 `git diff 9b49d6f8 HEAD -- tools compiler library` 复核，代码侧只有 `tools/tests/std_test_test.ts` 一处改动（+205 行），新增 3 个用例：
  - `2k`：C4 两跳传递闭包锁。`c → b → a`，`a` 只在大值上出错；断言 `checked=2`、`passed=1`、`failed_modules` 只有 `c`、退出 1。
  - `2l`：目标类型析构效果锁（`typeDropEff`）。目标结构体字段的析构会引入 `IO`，没有任何函数直接调用 IO；断言 C1 拦截，`--allow-effects IO` 时放行。
  - `4e`：规模点逐点独立 `load()` 锁。超预算的 `@N=32` 排在首位；断言 `N=4/6/8` 全部 `pass`、`aborted_timeout=false`，只有 `N=32` 超时，退出 0。
- 首轮报告与探针目录：`git diff b691eaac HEAD -- docs/tests/` 为空，未被改动。
- **修法性质**：本轮只补测试锁，实现不变。首轮已判定的修法性质沿用：`check_file.ts` 是零行为改动的复用重构，属**根本**；新工具 `tools/std_test/*` 属**根本**。无 `TEMP(Txx)`，无平行表。

## 3. 撤回变异复跑（`git archive HEAD` 导出副本，脚本 `withdrawal_mutations.sh`，每次只改一处）

| 编号 | 变异 | 首轮 | 复核轮实测 |
| :-: | :--- | :--- | :--- |
| V4 | `runner.ts` 规模点不再逐点 `load()`，全部复用 `probeCatalog` | 存活（23/23 绿） | ✅ 击杀：退出 1，只红 `4e` |
| V5 | `revdeps.ts` 去掉 `queue.push(dependent)`（只剩直接下游） | 存活 | ✅ 击杀：退出 1，只红 `2k` |
| V6 | `check_file.ts` `collectTargetEffects` 不再并入 `typeDropEff` | 存活（建议项） | ✅ 击杀：退出 1，只红 `2l` |

每刀测完都已还原，并用 `diff -q` 对照验收 worktree 确认还原无误。首轮已击杀的 V1、V2、V3、V7 对应的实现和用例都没变，复核轮不重跑。

## 4. 复核轮补充实测（同一导出副本）

| 项目 | 结果 |
| :--- | :--- |
| `node tools/tests/std_test_test.ts` | ✅ 26/26 通过，退出 0 |
| 首轮留出探针 `holdout_probes.ts`（H01–H12） | ✅ 13/13 符合（合并基准后复跑） |
| `h13_scale_isolation.ts` | ✅ `32:timeout`，`4/6/8:pass`，退出 0 |
| `tools` 严格类型检查 | ✅ 退出 0，0 条输出 |

实施日志 §5.1、§5.2、§6 里的数字（26/26；V4/V5/V6 各 25/26、退出 1）与验收线实测一致。

## 5. 台账、提案与待办收尾

- 交接单没有点名台账或提案，不需要追加。
- `docs/plan/todo.md` §4.4 “切片 `B`”待办已勾选，并在条目末尾追加了本报告名。
- 首轮引用的既有缺陷 `D384`（fuzz GC 审计）仍开放，本单不计入。

## 需留意事项（告知）

1. C1 效果门禁的统计口径（首轮 H12）不变：只算目标模块函数与目标类型析构推导出的能力，只写在 `jenny_test` 测试体里的宿主效果不拦截。`Orch-Std-4` 接线时要知道这一点。
2. 首轮已报：`orchestrator_std_factory_test` 用例 `2.1` 依赖真实 git 钩子，在验收环境里和基线一样失败。本轮编排器代码没有改动，复核轮没有重跑。

## 流程摩擦

无（首轮已报的钩子用例复现问题不重复上报）。
