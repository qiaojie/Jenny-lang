# 返工复核报告：`T-20261205-regress-efficiency-batch1`（回归与编排门禁提速第 1 批，含 E38 去墙钟改造）

- **验收线：** `claude-acceptance`（返工复核，第 1 轮返工后；手动验收，非编排模式）
- **日期：** 2026-12-06
- **验收对象提交：** `25ed3b7d`（返工代码 `50acc4a1`，日志与汇总 `fad289d1`、`25ed3b7d`；merge-base `1182a735`；相对上轮交接单提交 `ee15abae` 增量 17 个文件）
- **导出副本：** 待验 `git archive 25ed3b7d`，基线 `git archive 1182a735`（均在会话临时目录，用完删除）
- **首轮报告：** [`2026-12-06_regress_efficiency_batch1_acceptance.md`](./2026-12-06_regress_efficiency_batch1_acceptance.md)
- **交接单：** [`T-20261205-regress-efficiency-batch1.md`](../handoff/T-20261205-regress-efficiency-batch1.md)（含《交接单勘误（2026-12-06）》）
- **留出探针：** 沿用首轮 [`2026-12-06_regress_efficiency_batch1_probes/lock_probe.ts`](../design/archive/v0.2-acceptance-probes/2026-12-06_regress_efficiency_batch1_probes/lock_probe.ts)；本轮另做的两条探针是一次性命令，写在 §5
- **结论：** **已验收**（附 2 条非阻塞后续项，见 §7）

## 一句话结论

首轮 R1～R6 全部落实，交接单 B 节（按勘误改为测进程自身 CPU 时间）也已落实。6 刀撤回变异由验收线在导出副本上独立复现，全部精准变红。

新 E38 在同机 2 个 `spec_corpus --strict` 负载下 3/3 通过：负载下墙钟最多放大到 2.4 倍，CPU 时间与空闲态基本一致。按旧的 5 秒墙钟阈值，负载下这一轮会判红。

`regress --full --with-cli` 46/46 全绿，`E16x` 3115 条 × 6 遍差异 0，preflight 退出码 0，`compiler/src/` 零改动。

本轮新发现 2 处小问题：`regress.ts` 用软链接绝对路径调用时会静默以退出码 0 结束；锁回收的“归还”分支在极窄窗口内仍有竞态。两处在仓库现有调用方式下都触发不到，不阻塞，建议开后续小单。

---

## 1. 门禁实测（待验导出副本 `25ed3b7d`）

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| 类型检查 | `npx tsc -p tools/tsconfig.json`；`npm --prefix compiler run typecheck` | 0 错误 / 0 错误 |
| 专项单测 | `node tools/tests/regress_efficiency_test.ts` | 22 / 22 通过 |
| 编排器 V1 | `node tools/tests/orchestrator_v1_test.ts` | 305 / 305 通过（327 秒） |
| 编排器 V1.1 | `node tools/tests/orchestrator_v1_1_test.ts` | 242 / 242 通过 |
| 全量 + 敏感入口兜底 | `cd compiler && node tools/regress.ts --full --with-cli` | **46 / 46 通过 + `E16x --with-cli` ✅**：3115 条 × 6 遍（含逐条起进程）差异 0；总耗时 1144.4 秒（并发 2），E38 ✅ 4.4 秒 |
| 摘要对照 | 与首轮基线 `1182a735` 的 46 项摘要逐项比对 | 44 项逐字一致；只有 E13（“退出码 0”改为“零诊断退出码 0”）、E38（“阈值内”改为“CPU 阈值内”）两项措辞变了，都是本单有意改的 |
| 覆盖校验 | `node tools/regress.ts --catalog` | 314 / 314 一致 |
| preflight | `node tools/preflight.ts --task T-20261205-regress-efficiency-batch1 --base develop`（worktree） | **全部通过，退出码 0**（132.6 秒）；3 条 `[WARN]` 是其他批次 `plan.md` 的状态词，与本单无关 |
| `patch_census` | `python3 docs/tests/patch_census.py <待验>/compiler <基线>/compiler` | 合计 `78 / 28 / 9 / 264 / 128 / 45 / 11`；`diff -rq` 确认 `compiler/src/` 两侧逐字相同，**增减全为 0** |

**核对实施方数字：** 返工日志 §6.4 报的 22 / 305 / 242、46 / 46、`E16x` 3115 × 6 差异 0、`--catalog` 314 / 314，与上表一致。全量总耗时实施方报 1100.5 秒，本轮实测 1144.4 秒，差别来自机器负载，不影响结论。

---

## 2. 首轮返工清单逐项核对

| 返工项 | 核对结果 |
| :--- | :--- |
| **R1** 事实块等按实际档位写标签 | ✅ `gates.ts` 新增 `RegressFullMode` / `regressModeLabel`，`renderFacts`、`factsVerdict`、`doAccepting` 的 `measurements`（写入前先删掉 3 个旧键）、`sendDoneCard`（3 个键都兼容）、`plan_sync.ts` 步骤名、`prompts.ts` 解冲突提示都已改。`case16(a)` 断言 `--fast` 时事实块与 `measurements` 都写 `--fast`；`case16(b)` 断言 `--with-cli` 时也如实写，两种模式下 `factsVerdict` 的硬红线文案都对。`case6`、`case13` 原来写死 `--with-cli` 的断言已改为 `--fast`，说明这两个用例之前测的是错误标签 |
| **R2** E10 去重造成的覆盖缺口 | ✅ E13 `seed()` 同时断言退出码 0 与 stdout 含“零诊断通过”。验收线按首轮 H10 的方法独立注入一条只走 CLI 全管线的 W0203：**E13 ❌ 10 / 20**，10 个配对 `.jni` 全部拦下（§3） |
| **R3** 测试锁 | ✅ M4 → `case16(d)`；E38 独占收尾 → `2k`（保留独占收尾，理由是切片 C-4 要拿干净墙钟，已写进日志和计划 §3.1，接受）；`doPreflight → lastPreflightImpact → doAccepting` 端到端复用 → `case16(e)`；两处确实拿重型门禁锁 → `case16(f)`（预埋活 PID 锁，断言两阶段都打出排队日志并正常完成）。M4、M5 两刀在导出副本上变红（§3） |
| **R4** 规则与设计文档 | ✅ `acceptance_sop.md` §2 编排提示、§2.2 分档表（新增“波次出口 / 里程碑复验”一行）、§7 第 1 条改为 `--full --with-cli`；`implementation_sop.md` §5 与 §6 第 6 条；`agent_collaboration.md` L208；`agent_orchestrator_design.md` §1.2 第 3 条、§4.1 `skip_regress` 注释、§4.2 `PREFLIGHT` / `ACCEPTING` 行与修改日志。7 个敏感入口在 SOP 中逐一列出，并注明唯一定义在 `E16X_FULL_CLI_TRIGGERS`。核对过与 `gates.ts` 的名单一致 |
| **R5** 交接单 | ✅ 交接单末尾已有非空的“返工完成情况汇总”，preflight 第 2 项通过 |
| **R6** 锁文件竞态、`--catalog` 被挡 | ✅ 主体落实：空文件或半截 JSON 的锁文件要等 mtime 超过 3 秒宽限期才回收。复跑首轮留出探针：H04a 等了 3012 ms、H04b 等了 3008 ms，首轮都是立即删除；H05 三进程争锁 `overlap: false`，锁文件已释放。`JENNY_REGRESS_JOBS=0` 不再挡 `--catalog`（`2i`），显式 `--jobs=0 --catalog` 仍报用法错误、退出码 2（`2j`）。回收改为先 rename 再核对，“归还”分支还留着一个窄竞态，见 §7 F2 |
| **B** E38 测进程自身 CPU 时间、`RLIMIT_CPU` 兜底 | ✅ 每个探针仍单起一个 `jenny check` 进程，路径完整（含 Node 启动与 TS 剥离）。用 `--import` 预载在子进程 `exit` 时读 `process.resourceUsage()` 的 user + sys，写到私有临时文件，不污染 stdout。POSIX 下用 `sh -c 'ulimit -c 0; ulimit -S -t 60; ulimit -H -t 62; exec …'` 设 CPU 上限，不设墙钟超时；超限时识别 `SIGXCPU`，报“疑似卡死”。墙钟只打印，不参与判定；`opt16` / `add500` / `meth400` 三个探针名保留。设计节写在计划 §3，包括 GC 与辅助线程 CPU 是否计入的说明。`compiler/src/` 零改动。回测清单 E38 行与文件头已同步 |
| **C** 闭环 | ✅ 计划状态行与目标表只追加了第 6 项；任务日志 §6 每项都标了修法性质；交接单有返工汇总 |

---

## 3. 撤回变异（验收线在导出副本上独立复现，每刀只改一处，测完删除）

| 编号 | 变异内容 | 命令 | 结果 |
| :--- | :--- | :--- | :--- |
| H10（R2） | `check_file.ts` 配对通道在 `checkMissingEnsures` 前，给每个 `.jn` 段推一条 W0203 | `regress.ts --only E13` | **❌ exit 1**：`10 / 20 零诊断退出码 0`，10 个 `.jni` 全部列出 |
| M4（R3） | `gates.ts` impact 复用条件里的 `formalCacheUsable(...)` 改为 `true` | `orchestrator_v1_test.ts` | **FAIL** `M4：同 mergeBase 下若 headCommit→tip 有非 docs/orchestrator/ 改动…` |
| M5（R3） | `regress.ts` `SERIAL_TAIL_IDS` 改为空集 | `regress_efficiency_test.ts` | **✘ 2k**：`{"parallel":["E9","E36","E1","E38"],"serialTail":[]}` |
| B3-1（D107） | `synth.ts` `settleOptChains` 去掉 `\|\| cover.has(ex)` | `check_perf_guard.ts` | **exit 1**：`FAIL opt16 CPU 60.00s … 疑似卡死（CPU 超 60 秒上限，SIGXCPU）`，墙钟 62.04s；add500 6.62s、meth400 32.39s 也超阈值 |
| B3-2（add500） | `synthRaw` `case "BinaryExpr"` 开头加左脊柱重扫：每层对整条左脊柱逐个 `synth` 右操作数 | `check_perf_guard.ts` | **exit 1**：只有 `FAIL add500 CPU 12.88s`（阈值 6.0s）；opt16 1.11s、meth400 3.95s 都通过 |
| B3-3（meth400） | `synthRaw` `case "CallExpr"`：callee 的接收者是调用时，多做一次 `sigOf` | `check_perf_guard.ts` | **exit 1**：只有 `FAIL meth400 CPU 60.00s … 疑似卡死（SIGXCPU）`；opt16 1.07s、add500 1.66s 都通过 |

6 / 6 精准变红，B3-2、B3-3 都只红在目标探针上。这说明 CPU 阈值能分开“当前实现”和“超线性退化”，`RLIMIT_CPU` 兜底也真的会触发，并且是按 CPU 时间触发的。

---

## 4. E38 抗负载实测（待验导出副本，直接跑 `node tools/check_perf_guard.ts`）

| 场景 | opt16 CPU（墙钟） | add500 CPU（墙钟） | meth400 CPU（墙钟） | 结果 |
| :--- | :---: | :---: | :---: | :---: |
| 空闲 · 第 1 跑 | 1.07s（0.85s） | 1.92s（1.57s） | 4.67s（3.92s） | ✅ |
| 空闲 · 第 2 跑 | 1.13s（0.91s） | 1.98s（1.60s） | 4.04s（3.52s） | ✅ |
| 空闲 · 第 3 跑 | 1.07s（0.86s） | 1.70s（1.35s） | 4.87s（4.06s） | ✅ |
| 2 个 `spec_corpus --strict` 负载 · 第 1 跑 | 1.16s（2.01s） | 1.79s（3.23s） | 5.37s（**9.55s**） | ✅ |
| 负载 · 第 2 跑 | 1.20s（2.24s） | 1.78s（3.06s） | 4.97s（7.96s） | ✅ |
| 负载 · 第 3 跑 | 1.21s（2.27s） | 1.74s（3.07s） | 4.21s（7.02s） | ✅ |

3 次负载跑期间，两个负载进程一直存活；跑完后两个负载进程都以 `run 3093/3093` 正常结束。

负载下墙钟放大 1.7～2.4 倍。meth400 的墙钟有 9.55s，按旧的 5 秒墙钟阈值会判红。CPU 时间与空闲态差别在 ±15% 以内，离阈值（5.0 / 6.0 / 12.0 秒）至少还有 2.2 倍余量。

---

## 5. 留出探针

| 编号 | 探针 | 结果 |
| :--- | :--- | :--- |
| HO1 | 软链接 `lnk/c → <副本>/compiler`，分别用两种方式调用：① `cd lnk/c && node tools/regress.ts --catalog`；② `node <绝对路径>/lnk/c/tools/regress.ts --only E3` | ① 正常；**② 没有任何输出，退出码 0** → §7 F1 |
| HO2 | 首轮 `lock_probe.ts` 在 `25ed3b7d` 上复跑 | H05 `overlap:false`、12 次等待、锁文件已释放；H04a 3012 ms、H04b 3008 ms 后回收（首轮是立即删除）；H06 仍是 `1s,2s,1e,2e`，同进程重入只看 PID，这是首轮已告知的项，现行“一个进程只跑一个批次”的模式下不构成缺陷 |
| HO3 | `renameSync(src, dst)` 遇到已存在的 `dst` | 直接覆盖，不抛错（`lock` 内容变成 `old`）→ §7 F2 |

---

## 6. 修法性质判定（judge-fix-nature）

| 修复 | 判定 | 依据 |
| :--- | :--- | :--- |
| R1 档位标签 | **根本** | 标签由唯一的 `regressModeLabel` 从实际档位生成，几处输出共用同一个函数 |
| R2 E13 断言零诊断 | **根本** | 用零额外开销恢复被删掉的“CLI 全管线零警告”断言，H10 证实有效 |
| R3 测试锁 | **根本**（测试补齐） | 4 组锁均有对应变异或端到端用例；M5 锁只锁 `scheduleRegressIds`，`main()` 怎么用 `serialTail` 没有锁（见 §7 F3，nit） |
| R4 文档同步 | 根本（文档） | 7 个入口与代码名单一致；残留几处旧注释，见 §7 F3 |
| R6 锁加固 | 宽限期回收：**根本**；rename 后“归还”：**局部**（残留窄竞态，见 F2） | — |
| E38 测进程自身 CPU 时间 | **根本** | 判定量换成不受同机负载影响的量；兜底同样按 CPU 时间，不引入墙钟；三刀退化都按 CPU 判红 |

`patch_census` 增减全为 0（`compiler/src/` 零改动），新增 `TEMP(` 0 处，没有补丁增长。

---

## 7. 本轮新发现（非阻塞，建议开后续小单）

- **F1（工具，fail-open，本轮引入）：`regress.ts` 的入口守卫在软链接路径下静默跳过 `main()`。**
  - **现象：** 返工把顶层逻辑包进 `main()`，只在 `resolve(process.argv[1]) === fileURLToPath(import.meta.url)` 时才运行，这样 `regress_efficiency_test.ts` 可以 `import` 调度函数。但 Node 的 `import.meta.url` 是真实路径，`argv[1]` 只做了 `resolve`、不解软链接。用含软链接的绝对路径调用时守卫不成立，进程**不输出任何内容、以退出码 0 结束**（HO1 ②）。
  - **影响面：** 仓库内调用方都是 `cwd=compiler` 加相对路径（`gates.ts` 4 处、`zero_diff.ts`、SOP 与提示词），`process.cwd()` 返回真实路径，触发不到。编排器的 `PREFLIGHT` 与 `ACCEPTING` 还会再查汇总行，即使触发也会判失败。实际只有人工或 Agent 用软链接绝对路径调用、又只看退出码时才会漏判。
  - **建议：** 两边都取 `realpathSync` 再比较；或者把 `scheduleRegressIds` / `SERIAL_TAIL_IDS` 移到独立模块（例如 `regress_schedule.ts`），`regress.ts` 恢复无条件执行。后者更简单，也不留守卫。
- **F2（工具，窄竞态）：`reclaimStaleHeavyGateLock` 的“归还”分支可能覆盖别人的新锁。**
  - **现象：** 等待方 A 判定持锁者已死后，先 `renameSync(lock, lock.reclaim.<token>)`。如果发现移走的其实是另一个活进程 B 刚抢到的新锁，再 `renameSync` 放回去。这有两个问题：其一，rename 遇到已存在的目标会直接覆盖（HO3），注释写的“已被新锁占位则放弃”不成立；其二，移走到放回之间锁文件不存在，第三个等待方 C 可以趁机 O_EXCL 建锁，随后被 A 的归还覆盖，结果 B 和 C 同时持锁。
  - **影响面：** 要同时满足 ≥2 个等待方、持锁者恰好死掉、交错落在微秒级窗口内。现在多批次并行通常只有 2～3 个批次，概率极低。
  - **建议：** 归还改用 `linkSync(reclaimed, lock)`，遇到 EEXIST 就放弃；或者去掉归还分支，改成 rename 前再读一次锁文件，token 不符就不动。
- **F3（nit）：**
  - M5 锁只覆盖 `scheduleRegressIds`；如果 `main()` 改成不用 `plan.serialTail`，测试抓不到。
  - 几处注释仍写旧口径：`gates.ts:8`、`state_machine.ts:8`、`notifier_lark.ts:229`、`types.ts:13` / `:113`。
  - `prompts.ts:159` 列的实施期例外清单缺 `check_file.ts`、`jenny.ts`（SOP §5 现在列了 7 个）。
  - `check_perf_guard.ts` 把“被 SIGKILL 且没写出 rusage 文件”也报成“疑似卡死”，OOM 被杀时措辞会误导。

---

## 8. 需留意事项（告知）

- E38 仍打印墙钟，也保留独占收尾，切片 C-4 可以照原计划拿 `opt16` / `add500` / `meth400` 的墙钟做对比；E38 本身已不按墙钟判定。
- 本单分支的 merge-base 仍是 `1182a735`，`develop` 已前进到 `be348aa6`。合入时需要先对齐基准；冲突预计集中在 `docs/plan/todo.md` 与编排器文档。
- 本轮在任务分支上更新了 `docs/plan/todo.md`：§5“编排器回归提速余项”第 1 条注明随本单落地；F1～F3 另列为一条待办。

## 9. 流程摩擦

无。
