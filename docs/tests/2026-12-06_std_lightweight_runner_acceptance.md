# 验收报告：T-20261206-std-lightweight-runner（轨 B 切片 B：`tools/std_test.ts` 与 `check_file.ts` 只读静态摘要导出）

- **验收线**：`claude-acceptance`（独立验收，编排批次 `B-20261206-std-lightweight-runner`）
- **验收日期**：2026-12-06
- **验收对象提交**：`9b49d6f8`（代码末提交 `fe753d2b`；相对 merge-base `54ba2fed` 改动 20 个文件）；验收 worktree 起点 `c938a23d`
- **交接单**：[`docs/handoff/T-20261206-std-lightweight-runner.md`](../handoff/T-20261206-std-lightweight-runner.md)；任务日志：[`docs/log/tasks/T-20261206-std-lightweight-runner.md`](../log/tasks/T-20261206-std-lightweight-runner.md)
- **留出探针与变异脚本**：[`2026-12-06_std_lightweight_runner_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/)
- **结论**：**退回返工**（实现核对正确、留出探针全部符合；但 3 刀撤回变异存活，其中 2 刀对应交接单明文要求的行为，属漏测，按 [验收 SOP](../rules/acceptance_sop.md) §4 第 3 条退回补锁死断言）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 47/47（复用 PREFLIGHT `fe753d2b` 实测，其后改动均为回归中性路径；`E16x --full` 本次实跑：3115 × 5 遍 + CLI 壳 16 条，差异 0，116.9 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 78 / F 28 / T 9 / R 264 / W 128 / K 47 / G 12`，与实施日志所报数字一致（实施方自报净增全 0） |
| `impact_scan` | 可比文件 8146 个，预测清单外变化 **0**（预测为空清单，与 `check_file.ts` 零既有行为改动一致） |
| 新种子 `fuzz` | 种子 `640635000`：健全性缺陷 0（内存）/ 0（类型）；R5b 0；GC 审计缺陷 1，主控基线重放判为**基线既有**，即已登记的 [`D384`](../ledger/compiler.md)（同一种子单元 `E0345/E0345-P105.jn`、同一「去掉类型标注」变异、同一 `[GC_AUDIT_MISSED_ROOT]`），只引用，不重复登记，不计入 `soundness_defects` |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

## 2. 验收线补充实测（导出副本 `/tmp`，`git archive c938a23d`）

| 项目 | 结果 |
| :--- | :--- |
| `node tools/tests/std_test_test.ts` | ✅ 23/23 通过（43.4 秒，无 `.git` 导出副本） |
| `tools` 严格类型检查（`tsc -p tools/tsconfig.json`） | ✅ 退出码 0，0 条输出 |
| `orch_std_1_schema_test` / `orch_std_2b_loop_test` | ✅ 49/49、77/77 |
| `orchestrator_std_factory_test` | 12/13：用例 `2.1`（真实 `git commit` pre-commit 钩子）失败；**merge-base 基线导出副本同样 12/13、同一用例失败**，`-acc` 验收 worktree 内也失败（报错是钩子没有生效），与本单无关（本单未改 `tools/orchestrator/` 与钩子），见“需留意事项”第 3 条 |

## 3. 代码审阅与修法性质

| 改动 | 结论 | 依据 |
| :--- | :--- | :--- |
| `compiler/src/check_file.ts`：抽私有 `runFrontendCore`，`frontendRun` 改为薄包装；`checkModule` 换成 `checkModuleReport(...).diagnostics` | **根本**（零行为改动的复用重构） | `sema/check.ts:67-76` 中 `checkModule` 本身就是 `checkModuleReport(...).diagnostics`，两者等价；`captureExtra=false` 时只返回 `result`；`impact_scan` 预测外 0、`E16x` 5 遍 0 差异 |
| `check_file.ts`：新增 `inspectModuleStaticSummary` / `DISALLOWED_GATE_EFFECTS` | **根本** | 效果取自 `checkModuleReport` 产出的 `EffectReport`（单一真值源 `inferEffects`），按目标模块 Core 函数节点身份取集合；`@safe` 复用 `collectSafeScopes`；AST 计数复用 `countNodeKinds`；入口经 `runFrontendCore` 调 `resetCompilerState()`，无模块级可变状态（`E37` 16/16） |
| `compiler/src/jenny_cli.ts`：原地导出 `collectRunFiles`、`RUN_NOT_PASS` | **根本** | 按第 0 步补充条，未复制装载清单逻辑 |
| `tools/std_test.ts` + `tools/std_test/*` | **根本**（新工具） | C1~C4 硬门禁与 C5 纯记录分开；`--holdout` 门控在参数解析层；规模点逐点 `load()`；只在出现 `timeout` 时重建；探针按 `site` 文件过滤 |

无 `TEMP(Txx)`，无平行状态表，无按语法形状的特判。

## 4. 留出探针（工具类任务五维映射为环境 / 边界探针，全部经真实 CLI 入口 `node tools/std_test.ts`）

脚本：[`holdout_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/holdout_probes.ts)、[`h13_scale_isolation.ts`](../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/h13_scale_isolation.ts)。

| 编号 | 维度 | 构造 | 期望 | 实测 |
| :-: | :--- | :--- | :--- | :-: |
| H01 | 本地 | `.jn` 私有辅助函数里调 `io.println`，`pub fn` 间接调用 | C1 拦截 IO，退出 1 | ✅ exit=1，`disallowed=["IO"]` |
| H02 | 模块限定 | 同包模块 `n` 做 IO，目标 `m` 用 `n.log()` 调用 | 跨模块传导 IO，退出 1 | ✅ exit=1，`inferred=["IO"]` |
| H03 | 成员导入 | `import std.io.{println}` 后裸调 `println` | 拦截 IO，退出 1 | ✅ exit=1 |
| H04 | 配对 `.jni`/`.jn` | `.jni` 声明 `struct C` 与 `impl C { fn get }`，`.jn` 方法体里做 IO | 拦截 IO，退出 1 | ✅ exit=1 |
| H05 | 环境边界（泄题） | 只用 `JENNY_STD_STAGE=preflight` 加 `--holdout`；`--stage coding --holdout=`（空值）；`--stage=coding --holdout=<p>`；阶段与目标都只走环境变量 | 四种写法全部退出 1 并报“防泄题” | ✅ 1,1,1,1 |
| H06 | 配对边界 | 目标以 `a/mod.jn` 路径给出，包外留出探针，accepting | 留出用例只计探针文件（1），蓝图 1，`overfit_gap=0`，C4 检出 b、c | ✅ |
| H07 | 同名异源（包内探针） | 留出探针放在有清单的包目录内、未在 `[modules]` 登记 | 正常装配并通过 | ✅ exit=0，1/1 |
| H08 | 传递闭包 | `c → b → a`；改坏 `a` 只在大值上出错，`b` 的小值测试仍过、只有 `c` 失败 | C4 检出 b 与 c，c 失败，退出 1；coding 阶段默认不跑 C4、退出 0 | ✅ |
| H09 | 超时恢复 | 留出探针第 1 个用例死循环，第 2 个正常 | `["timeout","pass"]`，退出 1 | ✅ |
| H10 | 环境边界 | `--report-out` 指向不存在的多级目录 | 自动建目录、原子落盘 | ✅ |
| H11 | 真实仓库 | `library/std/math/mod` accepting + `/tmp` 留出探针；coding 阶段终端输出 | 留出 1/1；规模组正常分类；coding 输出不含规模 / 留出字样 | ✅（`linear_or_nlogn`） |
| H12 | 记录项 | 只在 `jenny_test` 体内做 IO，目标函数纯 | 只记录行为 | 退出 0，`inferred=[]`（测试体不属于目标函数，口径合理，见“需留意事项”第 2 条） |
| H13 | 规模点隔离 | 规模探针里超预算的 `@N=32` 排在**最前**，后面接 `@N=4/6/8`，`--scale-budget 500` | 只有 N=32 为 timeout，其余全 pass，退出 0 | ✅ 原实现符合；**V4 变异下 4、6、8 全被连坐成 timeout** |

结论：12 条断言型探针加 1 条记录项，全部符合，未发现实现缺陷或健全性缺陷。

## 5. 撤回变异（导出副本，每次只改一处，跑 `std_test_test.ts`）

脚本：[`withdrawal_mutations.sh`](../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/withdrawal_mutations.sh)。

| 编号 | 变异 | `std_test_test` 结果 | 判定 |
| :-: | :--- | :--- | :-: |
| V1 | `runner.ts` 去掉 `disallowedEffects` 门禁 | 退出 1，红 `2c` | ✅ 击杀 |
| V2 | `runner.ts` 去掉 accepting 零警告门禁 | 退出 1，红 `2e` | ✅ 击杀 |
| V3 | `runner.ts` 去掉 timeout 后重建 `Loaded` | 退出 1，红 `2h` | ✅ 击杀 |
| V7 | `runner.ts` 去掉 `unsafe_sites` 门禁 | 退出 1，红 `2d` | ✅ 击杀 |
| **V4** | `runner.ts` 规模点不再逐点 `load()`，全部复用同一个 `probeCatalog` | **退出 0，23/23 全绿** | ❌ **存活（漏测）** |
| **V5** | `revdeps.ts` `computeIntraPackageRevDeps` 去掉 `queue.push(dependent)`（反向**传递**闭包退化为只取直接下游） | **退出 0，23/23 全绿** | ❌ **存活（漏测）** |
| V6 | `check_file.ts` `collectTargetEffects` 不再并入 `typeDropEff`（目标类型析构效果） | 退出 0，23/23 全绿 | ⚠️ 存活（交接单未单列要求，列为建议项） |

实施方自报的 M1~M4 四刀与上表不重叠，未复跑。

**V4 为什么算漏测：** 交接单“前序复核告知”第 1 条与 §1.4 第 4 条都明文要求：规模点逐点独立 `load()`，单点撞预算“不连带污染其他规模点”。自测 `4b` 的探针顺序是 `N=8 → 16 → 32`，超时的大点排在最后，断言只看 `N=8`。`N=8` 在超时之前就跑完了，即使共享 `Loaded` 也测不出污染。H13 证明这刀变异会真实改变结果：大点排在前面时，后续 3 个点全部被连坐成 timeout。

**V5 为什么算漏测：** 交接单 §1.2 第 2 条 Step 4 规定 C4 求的是“反向传递闭包 RevDeps(m)”。自测 `1a`/`2j`/`6a`/`6b` 只有直接下游（`b`，或 `std` 根门面直接依赖 `std.math`），没有一处跨两跳。退化成只取直接下游后，自测全绿；H08 能抓到。

## 6. 返工清单（退回实施线）

1. **补锁“规模点逐点独立 `load()`”**：在 `tools/tests/std_test_test.ts` 的 `4b`（或新增用例）里，把超出 `--scale-budget` 的规模点放在**非末位**（例如首位），断言其余规模点 `kind === "pass"` 且只有该点 `aborted_timeout: true`，退出码 0。必须满足：把 `runner.ts` 中每点的 `freshLd = load(...)` 改为复用 `probeCatalog` 后，该用例变红。可参照留出探针 H13。
2. **补锁 C4 反向传递闭包**：新增至少两跳的下游用例（`c → b → a`），让 `a` 的改坏只被传递下游 `c` 的测试抓到（`b` 的测试仍通过）。断言 `c4_revdeps.checked_modules` 含 `c`、`failed_modules` 只有 `c`、退出 1。必须满足：去掉 `revdeps.ts` `computeIntraPackageRevDeps` 里的 `queue.push(dependent)` 后，该用例变红。可参照留出探针 H08。
3. 两条锁补齐后，在导出副本上复跑上面两刀撤回变异（V4、V5）并记入任务日志 §5.2，同时复跑 `node tools/tests/std_test_test.ts` 并更新通过数。
4. （建议，不阻断）V6：`inferredEffects` 并入目标类型析构效果（`typeDropEff`）这条路径目前没有用例。若现行语言能写出在 `Drop` 实现里引入宿主效果的合法程序，补一条断言；写不出就在日志里注明“不可构造，不锁”。

不需要改实现代码。本轮未发现本单健全性缺陷。

## 7. 台账、提案与待办

- 结论为退回返工：交接单未点名台账，不追加台账状态；`docs/plan/todo.md` §4.4 切片 `B` 待办**不勾选**，留待复核轮通过后再勾选。
- fuzz GC 审计缺陷即既有 `D384`，只引用，不新登记。

## 需留意事项（告知）

1. 新种子 fuzz `640635000` 命中的 1 条 GC 审计缺陷就是已登记的 `D384`（基线既有，主控重放两侧都复现），不计入本单。
2. C1 的效果门禁只统计**目标模块函数（含 `impl` / `trait` 成员）与目标类型析构**推导出的能力。只出现在 `jenny_test` 测试体里的宿主效果不拦截（H12：`inferred=[]`）。这与“禁止目标模块产生宿主效果”的口径一致，但 Orch-Std-4 接线时应知道，测试体里的 IO 不在门禁范围内。
3. `orchestrator_std_factory_test` 用例 `2.1`（真实 `git commit` 钩子）在验收导出副本、merge-base 基线副本和 `-acc` 验收 worktree 里都失败（12/13，报错是钩子没有拦下暂存的 `.jn`）。基线同样失败，本单也没有改编排器或钩子，所以不是本单回归。实施方在实施 worktree 里报 13/13。这条用例依赖钩子环境，验收线无法复现实施方的数字。
4. `--no-revdeps` 允许在 preflight / accepting 阶段跳过 C4 硬门禁（交接单原文允许）。编排器模板 `node tools/std_test.ts {target_module} --stage {stage}` 不带这个开关，所以默认仍会跑 C4。

## 流程摩擦

1. 交接单 §3 第 3 条要求受影响工具单测全绿。但 `orchestrator_std_factory_test` 的 `2.1` 依赖真实 git 钩子，在验收线能用的环境里都复现不了实施方报的 13/13：无 `.git` 的导出副本、merge-base 基线副本、`-acc` 验收 worktree 都失败。报错是“DESIGNING 阶段暂存 .jn 必须被 pre-commit 拒绝”，也就是钩子没有生效。验收线只能对照基线副本确认两侧同样失败。处理：判为环境因素，不退回。
