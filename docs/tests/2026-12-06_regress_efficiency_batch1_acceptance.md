# T-20261205-regress-efficiency-batch1 独立验收报告

- **验收线：** claude-acceptance（手动验收，非编排单）
- **验收对象：** 分支 `T-20261205-regress-efficiency-batch1`，计划 `1fd8a565`、实现 `bcf7db39`、日志 `8443d1b0`；merge-base `1182a735`（即当前 `develop`）
- **日期：** 2026-12-06
- **结论：** **退回返工**（必改 5 项：R1～R5；建议 1 项：R6）

## 1. 门禁实测（导出副本，提交态 `8443d1b0` vs 基线 `1182a735`）

全部在 `git archive` 导出副本上跑（scratchpad 临时目录，测完删除）。实测期间宿主机还跑着另外 3 个编排批次（load average 2.3～4.5），耗时只作参考。

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| 工具类型检查 | `tsc -p tools/tsconfig.json` | 0 错误（E19 `tsc -p compiler` 也是 0 错误） |
| 专项单测 | `node tools/tests/regress_efficiency_test.ts` | 17 / 17 通过 |
| 编排器 V1 | `node tools/tests/orchestrator_v1_test.ts` | 302 / 302 通过（661 秒） |
| 编排器 V1.1 | `node tools/tests/orchestrator_v1_1_test.ts` | 242 / 242 通过 |
| 全量回归（目标，默认并发 2） | `node tools/regress.ts --full --with-cli` | **45 / 46**，唯一红项 E38（见下）；E16x `--with-cli` 3115 条 × 6 遍差异 0（1154.1 秒）；46 项累计 1087.7 秒、墙钟 561.8 秒（1.94×） |
| 全量回归（基线，串行） | `node tools/regress.ts` | 46 / 46，总耗时 846.9 秒 |
| 摘要逐项对照 | 目标 vs 基线，去掉耗时列 | E38 以外 **45 项结果与摘要逐字一致**（含 E10 `6 passed`、E13 `20 / 20`、E16、E36） |
| `--catalog` | `node tools/regress.ts --catalog` | 314 / 314 一致 |
| E36 改前改后 | `node tools/ty_audit.ts --gate` | 输出逐字一致（7705 单元 / 759260 次 / 冲突 0 / 时有时无 4886）；user 91.2s → 79.2s，墙钟 2:23 → 1:46 |
| E16 改前改后 | `node tools/spec_corpus.ts --strict` | 输出逐字一致（3115 条 / run 3093 / gap 18 / known 4）；user 44.6s → 38.9s |
| `--cross-check --fast` | `node tools/spec_corpus.ts --cross-check --fast` | 3115 条 × 2 遍 + CLI 壳抽检 16 条，差异 0，78.2 秒 |
| patch_census | `python3 docs/tests/patch_census.py <目标>/compiler <基线>/compiler` | 两侧合计都是 S78 F28 T9 R264 W128 K45 G11，**增量 0** |
| preflight | 临时克隆里 `node tools/preflight.ts --task <本单> --base 1182a735` | **第 2 项 FAIL：缺交接单** `docs/handoff/T-20261205-regress-efficiency-batch1.md`；1、3、4、5、8 通过；6、7、9 SKIP |
| impact_scan | — | 未跑：本单没改 `compiler/src/`、`library/`、规范，preflight 第 6 项同样跳过 |
| 新种子 fuzz | — | 未跑：本单没改检查器、`jrt` 和库，不需要新种子，也没占号 |

**E38：** 目标副本 1/3 个探针超阈值，基线 3/3 在阈值内。目标跑 E38 时，我在同一台机器上跑 E10 探针（§3 H10），外部负载可能影响了结果。用户 2026-12-06 指示“E38 不用测了，这个测试要另外修复”，所以 **E38 不计入本单结论**，也没有复测。

## 2. 实施方自报数字核对

| 自报 | 核对 |
| :--- | :--- |
| 46/46、`--catalog` 314/314 | 除 E38（不计入）外一致；`--catalog` 一致 |
| 单测 17 + 302 + 242 全过 | 复现 |
| E36、E16 输出逐字一致 | 复现 |
| E36 墙钟 −27.6% / user −14.2%；E16 user −16.6% | 方向一致；我在有负载时测得 user 分别 −13%、−13% |
| E16x `--fast` 44.6 秒、并发比 2.01× | 我在有负载时测得 78.2 秒、1.94×，负载不同，不判失实 |
| patch_census | 日志没写；我实测增量 0 |
| 自检通过 | **preflight 第 2 项实测 FAIL**，日志里也没有 preflight 记录（R5） |

## 3. 留出探针（工具类：环境与边界盲测）

| 编号 | 探针 | 结果 |
| :--- | :--- | :--- |
| H01 | `regress` 真实 CLI 入口：`--jobs abc`、`--jobs` 不带值、`--jobs=2.5`、`--jobs=-1`、`--with-cli` 不带 `--full`；`spec_corpus --strict --fast` | 全部退出 2 ✅ |
| H02 | `JENNY_REGRESS_JOBS=0 node tools/regress.ts --catalog` | 退出 2：`--catalog` 不用并发数，也被坏环境变量挡住（R6 小问题） |
| H05 | 3 个**真实进程**同时 `withHeavyGateLock`，每个持锁 800ms（[`lock_probe.ts`](../design/archive/v0.2-acceptance-probes/2026-12-06_regress_efficiency_batch1_probes/lock_probe.ts)） | 互不重叠，排队回调 12 次，结束后锁文件已释放 ✅ |
| H06 | 同一进程并发调用两次 | 执行顺序 `1s,2s,1e,2e`：判定重入只看 PID，同进程不互斥，第一个调用结束后就删掉锁，第二个还在跑。现在一个进程只跑一个批次、批内任务串行，所以不构成缺陷，只作告知 |
| H04a | 锁文件为空（持锁方 `openSync('wx')` 之后、写入之前的瞬间） | 6ms 就被当作僵死锁删掉并接管（R6） |
| H04b | 锁文件 JSON 被截断（里面是活 PID） | 1ms 就被删掉并接管（R6） |
| H09a | 变异 `jenny.ts --ai-json`：只有警告时退出码改成 1 | `--fast` 抓到 2 条差异（W0201-N1 / N10），退出 1 ✅ CLI 壳抽检有效 |
| H09b | 变异 `jenny.ts` 忽略 `--allow-vnext` | `--fast` 抓到 4 条差异（E0106-N51/N52/P14/P15），退出 1 ✅ |
| H10 | **E10 去重是否“100% 重复”**：在 `check_file.ts` 的配对通道（`checkMissingEnsures` 之后）注入一条只有 CLI 全管线才产生的 W0203 警告 | **旧 E10 变红**（10 个 `.jni` “没有零诊断通过”）；**新 E10 `6 passed`，E13 `20 / 20 退出码 0`，都放行** ❌（R2） |

## 4. 撤回变异

| 刀 | 变异 | 运行 | 结果 |
| :--- | :--- | :--- | :--- |
| M1 | `needsFullCliCrossCheck` 恒返回 false | 专项单测 + case16 | 变红（2b；case16 (b)）✅ |
| M2 | 锁等待循环：活 PID 也当僵死锁删（`if (!pidAlive…)` → `if (true)`） | 专项单测 | 变红（1d，`elapsed=1ms`）✅ |
| M3 | impact 复用去掉 `pfi.mergeBase === mb` | case16 | 变红（case16 (c)）✅ |
| M4 | impact 复用去掉同提交判据 `formalCacheUsable(…)`（改成 true） | case16 | **仍全绿** ❌ 漏测（R3） |
| M5 | `SERIAL_TAIL_IDS` 置空（E38 不再独占收尾） | 专项单测 | **仍全绿** ❌ 漏测（R3）。单测文件头写的“`--only` 组合含 E38 独占收尾”实际没有用例 |
| 静态 | `state_machine.ts` 里 `t.lastPreflightImpact = g.impact` 的持久化，以及 `doPreflight` / `doAccepting` 外面套的 `withHeavyGateLock` | grep 测试 | 没有任何端到端用例覆盖：V1 的 mock preflight 报告不带 `impact` 字段，`runBatch` 路径永远走不到复用；case16 直接调 `computeAcceptanceFacts`。删掉这几处接线不会变红（R3） |

说明：case16 单跑时，只把 `orchestrator_v1_test.ts` 的 `main` 改成只调 `case16`（未变异时 77 条全过）。

## 5. 修法性质（逐项独立判定）

| 项 | 判定 | 唯一定义处 | 说明 |
| :--- | :--- | :--- | :--- |
| 跨批次重型门禁锁 | 根本 | `tools/orchestrator/store.ts` `withHeavyGateLock` | 跨进程互斥实测有效；锁文件读不出来时直接回收，有竞态（R6） |
| E16x 验收降频 | 按用户 2026-12-02 拍板执行的口径变更（不是补丁） | `gates.ts` `E16X_FULL_CLI_TRIGGERS` / `needsFullCliCrossCheck` | 比拍板更保守：多了 CLI 壳抽检和敏感入口自动升级，抽检实测有效。但事实块标签和规范文档没同步（R1、R4） |
| impact_scan 复用 | 根本（失败关闭缓存） | `gates.ts` `readPreflightImpact` + `computeAcceptanceFacts` | 逻辑正确，同提交判据和接线没有测试锁（R3） |
| regress 并发 + E38 收尾 | 根本 | `compiler/tools/regress.ts` | 摘要逐项等价；E38 收尾没有测试锁（R3） |
| E36 `--gate` 早退 + 惰性序列化 | 根本 | `compiler/tools/ty_audit.ts` | 输出逐字一致 |
| E16 复用 `checkFile` 结果 | 根本 | `compiler/tools/spec_corpus.ts` | 输出逐字一致 |
| E10 删掉 CLI 循环 | **覆盖面缩减，不是“100% 重复”**（自报“根本”不成立） | `compiler/tests/sema/m1_gate.ts` / `regress.ts` `seed()` | 被删的循环断言“CLI 全管线零诊断（含警告）”；E13 只断言退出码 0，m1 进程内管线又不含 `check_file` 的配对通道。H10 证实存在漏网（R2） |

新增 `TEMP(`：0 处。台账：本单没改。

## 6. 必改清单

- **R1（local_fix）事实块与记录写错档位。** 降频后实际跑的是 `--fast`，但这几处都还写死 `--with-cli`：
  - `gates.ts:850-851` 事实块：“regress --full --with-cli：通过 46/46”
  - `gates.ts:878` 分项标题
  - `gates.ts:775` `factsVerdict` 文案
  - `state_machine.ts:1899` `measurements` 键（`:2215` 读取同一个键）
  - `plan_sync.ts:130` 步骤名
  - `prompts.ts:176` 解冲突提示

  非复用路径的 `summary` 只有“46/46”，验收线读到的就是“`--with-cli` 通过”，与实测不符（铁律 7）。改法：`AcceptanceFacts.regressFull` 记下实际档位，标签按档位渲染（`measurements` 的键兼容旧值），并补一条断言锁住 `--fast` 时事实块的写法。
- **R2（local_fix）E10 去重造成覆盖缺口。** 推荐的根本改法零额外开销：E13 `seed()` 改为同时断言 stdout 含“零诊断通过”（现在只看退出码）。也可以恢复 E10 里的 CLI 循环。改完用 H10 的注入方式验证会变红。
- **R3（test_gap）补测试锁：**
  - impact 复用的同提交判据：同一个 merge-base，但 tip 上多了一个不在 `docs/orchestrator/` 下的提交，必须实跑（锁住 M4）；
  - E38 独占收尾：可抽出调度函数单测，或用 `--only` 加带时间戳的桩项（锁住 M5）；
  - `doPreflight` → `lastPreflightImpact` → `doAccepting` 的端到端复用：mock preflight 报告补 `impact` 字段与第 6 项 `pass`，断言 `runBatch` 里验收没有再调 `impact_scan.ts`；
  - `doPreflight` / `doAccepting` 确实拿锁：预置活 PID 锁文件，断言出现排队日志。
- **R4（doc_fix）规则与设计文档同步。** 现行文档仍规定验收跑 `--full --with-cli`，与代码矛盾：
  - `docs/rules/acceptance_sop.md` §2 编排模式提示、§2.2 分档表；
  - `docs/rules/implementation_sop.md` §5（L167、L222）；
  - `docs/rules/agent_collaboration.md` L208；
  - `docs/design/tools/agent_orchestrator_design.md` §1.2 第 3 条、§4.2 `ACCEPTING` 行，并补一条修订记录。

  用户 2026-12-02 拍板的后半句“逐条起进程与其余随机遍留到波次出口跑”还没落地：`acceptance_sop.md` §7 第 1 条只写了 `regress` 和 `--catalog`，应改成 `regress --full --with-cli`。同时把敏感入口清单写进 SOP，并注明唯一定义在 `gates.ts`。
- **R5（doc_fix）preflight 第 2 项 FAIL：缺交接单。** 二选一：补 `docs/handoff/T-20261205-regress-efficiency-batch1.md`（含完成情况汇总）；或者确认本单这类“计划 + 日志”的手动单不需要交接单，那要由用户定口径。返工后在日志里记下 preflight 实测结果。

## 7. 建议（不阻塞，可随返工一起改）

- **R6（local_fix）：**
  - 锁文件读不出来（空文件 / JSON 截断）时，现在直接当僵死锁删掉（H04a/b）。持锁方从 `openSync('wx')` 到写完内容之间有一个很短的窗口，此时被删就会两方同时持锁。另外，两个等待方同时看到僵死锁时，先接管的一方的新锁可能被后一方的 `rmSync` 删掉。建议：读不出来的锁文件要等 mtime 超过几秒才回收；回收前再读一次 token 确认，或者改成先 rename 再校验。
  - `JENNY_REGRESS_JOBS` 只在真正需要并发数时才校验，不要挡住 `--catalog`（H02）。

## 需留意事项（告知）

- E38 本次目标副本红、基线绿。按用户指示另行修复，不计入本单。本单的“E38 独占收尾”只能挡住 regress 自己内部的并发，挡不住同机其他批次或人工任务的负载；跨批次错峰要靠重型门禁锁，而锁只覆盖编排器的 PREFLIGHT / ACCEPTING。
- 重型门禁锁没有覆盖 `std_factory` 的门禁（`runStdPreflightGate` / `runStdBlueprintGate`），等待也没有上限：持锁 PID 被系统复用时会一直等，日志每 60 秒提示一次持有者。
- 同进程重入只看 PID（H06）。以后如果一个进程并行跑多个任务或批次，这把锁会失效。
- 实施方日志提到的后续提速点 E31 重复扫描 `specCorpus()`，留第 2 批。
- `docs/plan/todo.md` §4 “编排器回归提速余项”第 1 条（E16x 降频）等本单合入后再勾选，本次不改。

## 流程摩擦

- 本单是手动工具单，没有交接单，但 `preflight` 第 2 项强制要求“三件套”。AGENTS.md 铁律 10 只要求“有交接文档的”写汇总。两处口径不一，建议用户定：工具类手动单是否必须有交接单。
- `acceptance_sop.md` §2.2 规定验收跑 `--full --with-cli`，本单代码已经改成按改动档位选择。在 R4 同步之前，手动验收照 SOP 跑最高档：本次因为本单改了 `spec_corpus.ts` / `regress.ts`，也命中了敏感入口，所以照旧跑了 `--with-cli`。

## 复测命令备忘

```bash
TMP=<scratchpad>/tgt; git archive 8443d1b0 | tar -x -C $TMP; ln -s <repo>/compiler/node_modules $TMP/compiler/node_modules
cd $TMP/compiler && node tools/regress.ts --full --with-cli && node tools/regress.ts --catalog
node tools/ty_audit.ts --gate; node tools/spec_corpus.ts --strict; node tools/spec_corpus.ts --cross-check --fast
cd $TMP && node tools/tests/regress_efficiency_test.ts && node tools/tests/orchestrator_v1_test.ts && node tools/tests/orchestrator_v1_1_test.ts
```
