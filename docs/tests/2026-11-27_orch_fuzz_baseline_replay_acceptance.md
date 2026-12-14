# T-20261127-orch-fuzz-baseline-replay 独立验收报告（A-gate：主控 fuzz 缺陷基线自动重放）

- **验收对象：** 分支 `T-20261127-orch-fuzz-baseline-replay` 提交 `aabc4deb`（基于 `develop` @ `ea969db0`）
- **验收线：** `claude-acceptance`，2026-11-27，手动单口径（[交接单](../handoff/T-20261127-orch-fuzz-baseline-replay.md)、[任务日志](../log/tasks/T-20261127-orch-fuzz-baseline-replay.md)）
- **复测位置：** 单测与真实入口在实施 worktree 上只读运行；`regress`、`patch_census`、真实演示在 `git archive aabc4deb` / `git archive ea969db0` 解压的临时副本上跑；撤回变异在会话临时目录的副本里做（排除 `.git` 与 `node_modules`，软链 `compiler/node_modules`）；`status` / `validate` 用 `git clone --shared` 的临时克隆。全部临时目录测完删除。
- **结论：** **已验收**（有 1 项不阻塞的测试断言偏弱，见 §6 F1）

## 1. 实测（验收线自己跑的数字）

| 项 | 命令 | 结果 |
| :-- | :-- | :-- |
| tools 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0，0 错误 |
| v1 单测 | `node tools/tests/orchestrator_v1_test.ts` | **212/212** 通过（用例组 11 共 25 条全绿），206 秒 |
| v1.1 单测 | `node tools/tests/orchestrator_v1_1_test.ts` | **163/163** 通过，37.7 秒 |
| 回归 | `git archive aabc4deb` 副本 `node tools/regress.ts` | **41/41** 通过，335.1 秒（E19 tsc 0 错误；E24 差分模糊 0 / 0） |
| 补丁普查 | `python3 docs/tests/patch_census.py <aabc4deb>/compiler <ea969db0>/compiler` | 两侧合计都是 52 / 22 / 7 / 287 / 112 / 38 / 9，**增减 0**（只改了 `compiler/tools/fuzz.ts` 的输出） |
| 文档审计 | `node compiler/tools/docs_audit.ts` | 失效链接 0 个（161 个文件） |
| 真实入口 | 临时克隆里 `node tools/orchestrator.ts status` | 退出码 0，未挂起；三个未结束批次均“未运行”，无批次处于 `ACCEPTING` |
| 真实入口 | 临时克隆里 `node tools/orchestrator.ts validate B-20261127-jrt-strict` | “validate 通过”，退出码 0 |
| fuzz 清单（零缺陷） | `aabc4deb` 副本 `node tools/fuzz.ts --n 300 --seed 311762013 --show 0 --out <dir>` | 0 / 0，退出码 0，只写出 `defects.json` = `{ schema: 1, seed: 311762013, defects: [] }` |
| 提交钩子 | 本报告以 `git -c core.hooksPath=tools/githooks commit` 提交 | `pre-commit` / `commit-msg` 真实触发并通过（见提交记录） |

本单没有改检查器或 `jrt`，不需要新领 fuzz 种子；上面用的 `311762013` 是 `B-20261126-wave1-tail` 已登记的旧种子，只作回归复用，没有改任何 `fuzz_seeds.json`。

## 2. 判定口径核对

### 2.1 `fuzz_replay.ts judgeOne()` 与 `compiler/tools/fuzz.ts evaluate()` 逐项对照

| 环节 | fuzz `evaluate()` | `fuzz_replay.ts` | 结论 |
| :-- | :-- | :-- | :-- |
| 单元形态 | `withMain` 去掉 `src`，内存单元 | 不带 `src` 的内存单元，`files` 为清单里缺陷单元的全部文件 | 一致。`corpus` 固定为 `spec_corpus`、`knownGap: false`、`id` 改名：已 grep `corpus.ts`，`checkerVerdict` 不读这三个字段 |
| 检查器 | `checkerVerdict(u)` | 同 | 一致 |
| `TyCoverageError` | 记 skip | 被逐条 try/catch 记 `error` | 偏保守（重放失败，失败关闭） |
| `parse` / `vnext` | skip | `not_reproduced` | 偏保守（待验侧即“不稳定”，基线侧即“新引入”） |
| `rejected` | 不算缺陷 | `not_reproduced` | 一致 |
| 装载 | `load(asts, 50_000)`，抛异常记 skip | 同预算，抛异常记 `error` | 一致 / 偏保守 |
| 驱动 | 逐函数 `drive(·, k < VARIANTS)`，逐测试 `runOne`，遇 `isBad` 立即返回 | 同序，`isBad` 早停并跳过测试 | 一致 |
| 分类 | 首个 `isBad` → 内存；否则首个 `illtyped` → 类型 | `unitOutcome(outcomes)`：`bad` → memory，`illtyped` → type | 等价（`unitOutcome` 先判 `some(isBad)` 再判 `some(illtyped)`） |

实测佐证：在“检查器放行一切”的变异副本上真跑 `fuzz.ts --n 60 --seed 311762013 --out`，汇总 8（内存）/ 10（类型），清单 18 条（8 memory + 10 type）条数一致；再把这份清单以**同一棵树**作两侧重放，**18/18 全部复现**，判 `all_baseline`——说明重放判定与 fuzz 自身判定在真实缺陷上逐条吻合，含目录配对单元 `E0114/E0114-N20`、`E0114-P4`（`.jni` + `.jn` 多文件）。

### 2.2 失败关闭

逐条核对 `triageFuzzDefects` / `runReplay` / `doAccepting`，以下情形都不给 `all_baseline`，回到原有返工 / 熔断路径：清单缺失、清单不可解析、内存 / 类型条数分别与 fuzz 汇总不符（含汇总解析失败时的人为“≥ 1”）、`baseDir` 为空、任一侧子进程非零退出 / 超时 / 结果 JSON 缺失或 `ok !== true`、结果里缺某一条、待验侧出错或不复现、两侧类不同、空清单；`triageFuzzDefects` 外层 try/catch 保证不外抛。真实树上实测了其中三类（§4 B、A、C）。

### 2.3 计数与状态

- `reworkCount`：diff 中没有任何对它的新赋值；`all_baseline` 分支只增 `baselineTriageRounds`，其余分支原样走 `handleRework`（自增）或 `SOUNDNESS_REDLINE`（不变）。`decideAutoRework` / `handleRework` 未改。单测 (f2) 断言复核轮熔断后仍为 1。**任何路径都不减。**
- 没有新增状态、没有改迁移表：`types.ts` 只加可选字段 `baselineTriageRounds`；`state_machine.ts` 只在 `ACCEPTING` 的 `fv.soundness > 0` 分支前加一个分支，之后仍走原 `fv.reworkItems` 检查与正式验收；`VALID_STATES` 不变。
- 复用上轮事实（`canReuseFacts`）：`lastAcceptanceFactsText` 仍只在事实达标（或全部基线既有）后写入，复用时提示语如实改写，不会把有本单缺陷的事实当“已全绿”复用。
- 验收线回执 `soundness_defects > 0` 的熔断未动，分流不能绕过验收线。

## 3. 撤回变异（8 刀，每刀只动一处，跑 `orchestrator_v1_test.ts` 全量）

| # | 撤回内容 | 结果 | 变红断言 |
| :-- | :-- | :-- | :-- |
| M1 | `doAccepting` 去掉 `all_baseline` 分流分支（条件前加 `false &&`） | 🔴 206/212，6 FAIL | (a)×4、(f1)、(g3) |
| M2 | 分类不比 `cls`：`b.verdict === "reproduced" && b.cls === c.cls` → `b.verdict === "reproduced"` | 🔴 211/212，1 FAIL | (e2) 类不同 |
| M3 | 去掉 `triageInner` 的条数核对 | 🔴 210/212，2 FAIL | (g2)、(h3) |
| M4 | 去掉 `factsVerdict` 的 R5b 新增项 | 🔴 210/212，2 FAIL | (g3)、(h4) |
| M5 | `items.every(baseline)` → `items.some(baseline)` | 🔴 211/212，1 FAIL | (c) 混合 |
| M6 | 去掉待验侧“不稳定”判定（`c.verdict !== "reproduced" \|\| c.cls === null ? "unstable"` → `false ? …`） | 🟢 **212/212 仍全绿**（重跑一次确认） | 无，见 §6 F1 |
| M7 | `fuzz_replay.ts` 不再把 `rejected` 判未复现（只对 parse / vnext 返回） | 🔴 210/212，2 FAIL | (i1)、(i4) |
| M8 | 去掉 `baseDir === ""` 守卫 | 🔴 211/212，1 FAIL | (h2) |

交办要求的四刀（M1～M4）全部精准变红，变红位置与被撤回逻辑吻合。M6 分析见 §6 F1：撤回后结局与原逻辑等价（仍失败关闭），只丢失标签。

## 4. 真实重放演示与反例

全部用 [`replay_demo.ts`](../design/archive/v0.2-acceptance-probes/2026-11-27_orch_fuzz_baseline_replay/replay_demo.ts)（直接调编排器 `triageFuzzDefects()`）在真实导出树上跑。基线树 = `git archive ea969db0`，待验树 = `git archive aabc4deb`。

| # | 缺陷程序 | 基线树 / 待验树 | 结论 | 逐条 |
| :-- | :-- | :-- | :-- | :-- |
| 演示 | H08（D304）、H09（D305） | `ea969db0` / `aabc4deb` | **`all_baseline`** | H08 两侧 `accepted/bad · [DOUBLE_DROP] guard（arena_slice_mut）被重复析构`；H09 两侧 `accepted/bad · [READ_UNINIT] 槽 x 未初始化`，都判基线既有 |
| 反例 A | H01_local.jn（干净正例） | `ea969db0` / `aabc4deb` | `not_all_baseline` | 待验侧 `accepted/unverified` 未复现 → 不稳定 |
| 反例 B | H08、H09 | **`c6d4ec07^`**（`corpus.ts` 尚无 `isBad` 的旧树）/ `aabc4deb` | `not_all_baseline` | 基线侧子进程退出码 2“缺少导出：isBad” → 两条都“重放失败”，真实树上接口不符失败关闭 |
| 反例 C | E0201-N1、E0201-N2（语料反例） | `ea969db0` / `aabc4deb` 副本（`checkerVerdict` 改成恒 `accepted`） | `not_all_baseline` | 待验侧 `accepted/bad`（READ_MOVED / STALE_REF），基线侧 `rejected：E0201` → 本单新引入 |
| 反例 D | 上述变异副本真跑 fuzz 写出的 18 条清单 | `ea969db0` / 变异副本 | `not_all_baseline` | 18 条全部本单新引入（基线侧拒绝码 E0336 / E0345 / E0220 等） |

## 5. 修法性质

| # | 改动 | 验收线结论 |
| :-- | :-- | :-- |
| C1 | `compiler/tools/fuzz.ts` `--out` 加写 `defects.json` | **根本**（只读辅助输出，判定口径、变异算子、统计不变；`patch_census` 增减 0；清单条数与汇总一致已实测） |
| C2 | 新增 `tools/orchestrator/fuzz_replay.ts` | **根本**（判定逻辑照 `evaluate()`，逐项对照见 §2.1；两棵树各加载自己的判定代码，不维护平行判定表） |
| C3 | `gates.ts` `triageFuzzDefects` / `renderTriage` / `factsVerdict` R5b 项 | **根本**（分流结论唯一出处，事实块、返工说明、熔断证据共用 `renderTriage`；R5b 项补的是分流放行后才可能出现的漏口） |
| C4 | `state_machine.ts` `doAccepting` 分流 | **根本**（在原判定入口之前单点分支，第 1 轮与复核轮共用；无状态、无迁移表改动） |
| C5 | `types.ts` / `plan_sync.ts` / `store.ts` 只增计数与显示、重建读回 | **根本** |
| C6 | `prompts.ts` 验收提示词一句 | **根本**（与事实块字段对齐） |
| C7 | 设计文档 §2.2 / §4.2 / 修改日志、验收 SOP §2.3 第 4 条 | 文档同步，与实现一致 |

本单没有补丁或临时措施，没有新增 `TEMP(`。

## 6. 发现的问题

- **F1（轻微，本单测试断言偏弱，不阻塞）：** 用例 (e)“待验侧不复现：判‘不稳定’”断言 `implPrompts[1].includes("不稳定")`，但返工说明里的计数行 `triageCounts()` 恒含“不稳定 0”，所以这条断言对“不稳定”标签本身不起作用；M6 撤回不稳定判定后仍 212/212 全绿。已证明撤回后的**结局等价**：待验侧未复现时 `c.cls === null`，基线侧无论结果都不满足 `b.cls === c.cls`，仍判“本单新引入”、仍失败关闭、仍返工；丢的只是给实施线的“不稳定”标签。门禁行为已被锁住，故不退回。**建议**后续编排器单把断言改为匹配“不稳定（待验侧不复现） 1 个”或直接断言分流条目 `cls === "unstable"`。属本单自身测试项，不是基线缺陷，不登记台账。

没有发现需要登记台账的非本单问题。

## 需留意事项（告知）

- **类一致即算复现：** 按交接单口径，两侧都复现且类相同（memory / type）就判基线既有，不比较违例种类与位置（例如待验侧 DOUBLE_DROP、基线侧 READ_UNINIT 同属 memory 也算基线既有）。事实块逐条列出两侧细节，验收线登记台账时应顺带看一眼两侧细节是否同一缺陷，存疑按提示词发轻量 `NEED_HUMAN`。
- **最坏耗时：** 两侧重放串行，各自上限 `min(accept_timeout_sec, 900)` 秒，最坏会给一轮验收事实计算多加约 30 分钟；超时一律失败关闭。
- **合入前提：** 合入 `develop` 时不能有批次停在 `ACCEPTING`（验收时 `status` 显示三个未结束批次都“未运行”）；合入后要 `run` / `watch` 重启编排器，B2a `B-20261127-jrt-strict` 之后才能开跑。
- 飞书完成卡未显示“基线分流 N 次”（实施方已告知，属可选项）；`status` / `plan.md` / `runs/` 已显示并能重建读回。
- `D304` / `D305` 仍开放（B1 `T-20261127-wave1-tail-mines` 未合入），演示据此判 `all_baseline` 符合预期；B1 合入后再用这两个探针演示，基线侧会“未复现”。

## 流程摩擦

- **钩子目录配置失效（复核实施方报告）：** `git config --get core.hooksPath` 实测为 `.githooks`，该目录不存在，`tools/githooks/` 下才有 `pre-commit` / `commit-msg`。普通 `git commit` 不触发任何钩子，本次按交办用 `git -c core.hooksPath=tools/githooks commit`。需用户决定是否把仓库配置改回。
- `orchestrator_v1_test.ts` 没有按用例组单跑的入口，2 核机器上全量约 200 秒；8 刀撤回变异两路并行约 20 分钟。建议加 `--only <组号>` 一类过滤。
