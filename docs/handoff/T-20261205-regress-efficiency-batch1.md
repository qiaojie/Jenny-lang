# T-20261205-regress-efficiency-batch1：回归与编排门禁提速第 1 批（含首轮验收返工与 E38 去墙钟改造）

- **来自 / 交给：** claude-acceptance（按用户 2026-12-06 指示补写）→ agy-code（返工实施）→ claude-acceptance（复核）
- **分支和起点：** `T-20261205-regress-efficiency-batch1`，本文档所在提交（首轮实现 `bcf7db39`、日志 `8443d1b0`、首轮验收 `00cf54fe`）
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261205-regress-efficiency-batch1`
- **必读：**
  - 计划 [`2026-12-05_regress_efficiency_batch1_plan.md`](../plan/archive/2026-12-05_regress_efficiency_batch1_plan.md)
  - 任务日志 [`T-20261205-regress-efficiency-batch1.md`](../log/tasks/T-20261205-regress-efficiency-batch1.md)
  - 首轮验收报告 [`2026-12-06_regress_efficiency_batch1_acceptance.md`](../tests/2026-12-06_regress_efficiency_batch1_acceptance.md) §3～§7
  - 回测清单 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) E38 行
  - `compiler/tools/check_perf_guard.ts` 文件头；台账 `D107`（[`compiler_archive.md`](../ledger/compiler_archive.md)）
- **结构设计卡：** E38 改造需先在计划文档追加设计节（见“要做什么”B.1），写完再动代码；其余返工项不适用
- **落地的提案：** 无

## 用户已定（2026-12-06）

1. 本单补交接单（即本文档），首轮报告的 R5（`preflight` 第 2 项缺交接单）由此解决。
2. **E38 的修复并入本单：检查耗时守卫不再用墙钟时间做门禁。**
3. **E38 改为测量检查进程自身的 CPU 时间（user + sys）**；卡死兜底也用 CPU 时间上限（子进程设 `RLIMIT_CPU`，例如 60 秒，超限被杀时报“疑似卡死”），不另设墙钟超时。细则见文末《交接单勘误（2026-12-06）》。

## 要做什么

### A. 首轮验收返工（报告 §6、§7）

1. **R1** 验收事实块、`factsVerdict`、`measurements`、`plan_sync` 步骤名、`prompts.ts` 解冲突提示，按实际跑的档位（`--fast` / `--with-cli` / 跳过）写标签，不再写死 `--with-cli`。
   - `AcceptanceFacts.regressFull` 记下实际档位；
   - `measurements` 的键兼容旧值；
   - 补断言：跑 `--fast` 时事实块写的是 `--fast`。
2. **R2** 修复 E10 去重造成的覆盖缺口。推荐 E13 `seed()` 同时断言 stdout 含“零诊断通过”；也可以恢复 E10 里的 CLI 循环。改完按报告 §3 H10 的注入方式，在导出副本上验证会变红。
3. **R3** 补测试锁：
   - impact 复用的同提交判据：tip 上多出一个不在 `docs/orchestrator/` 下的提交时必须实跑；
   - E38 独占收尾（若 B 改造后 E38 不再依赖墙钟，可以取消“独占收尾”，但要在日志里写明理由并同步计划；保留的话就要有测试锁）；
   - `doPreflight` → `lastPreflightImpact` → `doAccepting` 的端到端复用；
   - `doPreflight` / `doAccepting` 确实拿重型门禁锁。
4. **R4** 同步规则与设计文档：
   - `acceptance_sop.md` §2 编排模式提示、§2.2 分档表、§7 第 1 条（波次出口跑 `regress --full --with-cli`，落实 2026-12-02 拍板后半句）；
   - `implementation_sop.md` §5；
   - `agent_collaboration.md` L208；
   - `agent_orchestrator_design.md` §1.2、§4.2 `ACCEPTING` 行与修订记录。

   敏感入口清单写进 SOP，注明唯一定义在 `gates.ts` `E16X_FULL_CLI_TRIGGERS`。
5. **R6（建议一并做）**
   - 锁文件读不出来时，mtime 超过几秒才回收；回收前再核对 token，或改成先 rename 再校验；
   - `JENNY_REGRESS_JOBS` 不挡 `--catalog`。

### B. E38 去墙钟改造

1. **先写设计节**（追加到计划文档，日志放双向链接）。设计节要写清：
   - 用什么**确定性工作量计数**代替墙钟。候选：`typeOf` 求值次数（`synth.ts` `tyWriteAudit` 钩子）、检查器节点访问计数等，由实施方选定并说明理由。
   - 判据：每个探针族至少两档规模（例如 n 与 2n），按**计数增长比**判超线性（线性约 2 倍，阈值留余量），同时打印绝对计数。
2. **硬性要求：**
   - **同一输入的计数与机器负载无关**：同机同时跑 2 个 `spec_corpus --strict` 时连续跑 3 次新 E38，计数逐字一致；
   - **墙钟只打印、不判红**。保留 `opt16` / `add500` / `meth400` 三个探针名和墙钟输出，[切片 C-4 交接单](./T-20261205-slice-c-4-explicit-stack-perf.md) §1 第 3 条要用它们对比耗时；
   - 计数点放在稳定边界，不要绑死切片 C 正在重写的内部函数（`solver.ts` `collect` 等）。新增模块级计数状态时，按 `state_reset.ts` 文件头接复位并登记（E37）；
   - 检查没有零诊断通过，照旧判红。
3. **撤回变异（导出副本，每刀只动一处）：**
   - 在当前树上恢复 `D107` 的退化：`settleOptChains` 每次进入都遍历整棵操作数子树。新 E38 必须变红，并且落在 `opt16` 族；
   - `add500`（左深二元树）、`meth400`（深方法链）各构造一刀超线性退化（例如每个节点重复遍历子树），必须分别变红；
   - 每刀的变异内容和变红输出记入日志。
4. 同步回测清单 `regression_catalog.md` 的 E38 行（口径、阈值、新基线、撤回变异结果；旧口径作为“此前”保留）和 `check_perf_guard.ts` 文件头；`regress.ts` 的 E38 项名可改为“检查工作量守卫”，并同步清单。

### C. 闭环

1. 计划文档的状态行和目标表追加 E38 项（原文不删，只追加）。
2. 任务日志追加返工记录，每项修复标明是根本解决还是临时补丁（实施 SOP §4.1）。
3. 在本文档末尾写 `## 返工完成情况汇总`。

## 不做什么

- 不改 `compiler/src/` 的语义检查、降级与运行时逻辑。如果为计数加钩子，只能是不影响结论的只读计数，并说明为什么零语义差异。
- 不退役 E7 / E12，不改写 E9 / E20 内部单测，不处理 E31 重复扫描（留第 2 批）。
- 不改其他门禁项的判据。

## 待用户确认

- [x] **卡死兜底**：新 E38 不再按耗时判红，但退化实现可能把回归拖住。默认方案：保留一个宽松超时（建议 120 秒，只在进程不结束时触发，报“疑似卡死”，不是性能阈值）。如果用户认为这也算墙钟门禁，就改成不设超时，靠 regress 外层处理。

## 完成标准

1. `tsc -p tools/tsconfig.json` 与 `npm --prefix compiler run typecheck` 都是 0 错误。
2. `node tools/tests/regress_efficiency_test.ts`、`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts` 全绿，新增断言覆盖 R1、R3。
3. 首轮报告 §4 的 M4、M5 两刀，和本单 B.3 的三刀，在导出副本上都精准变红。
4. 新 E38 的负载无关性实测（B.2 第 1 条）记入日志。
5. **经真实入口跑一次**：`cd compiler && node tools/check_perf_guard.ts`，以及 `node tools/regress.ts --only E38`。
6. `cd compiler && node tools/regress.ts` 全量全绿，`--catalog` 一致。本单改了 `regress.ts` / `spec_corpus.ts`，命中实施 SOP §5 例外，所以加跑 `node tools/regress.ts --full --with-cli`。
7. `node tools/preflight.ts --task T-20261205-regress-efficiency-batch1 --base develop` 退出码 0（第 2 项要求本文档末尾有非空的返工完成情况汇总）。

## 完成后

1. 补全任务日志，在本文档末尾写 `## 返工完成情况汇总`，一起提交，都带 `Agent:`、`Task:` 标记。
2. 告诉用户结果，交 claude-acceptance 复核。

---

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-12-06
- **依据：** [首轮验收报告](../tests/2026-12-06_regress_efficiency_batch1_acceptance.md) §6（R1～R5 必改、R6 建议），提交 `00cf54fe`。E38 当轮不计入结论，按用户指示并入本单返工（上文 B 节）。

## 交接单勘误（2026-12-06）

用户 2026-12-06 改定：**E38 改为测量检查进程自身的 CPU 时间（user + sys），不看墙钟。** 本单尚未开始返工实施，按“开工前勘误”追加；上文 B 节与本节冲突的，以本节为准。

### 取代上文 B.1、B.2

1. **度量：** 每个探针仍起一个独立的检查进程，覆盖与 `jenny check` 相同的路径（含进程启动）。量这个进程自己消耗的 CPU 时间（user + sys），不量墙钟。
   - 取值方法由实施方选定，写进计划文档的设计节，并说明理由；
   - 可选做法：子进程退出前打印 `process.resourceUsage()` / `process.cpuUsage()`，或者由父进程读子进程的 rusage；
   - 必须说明 GC 等辅助线程的 CPU 是否计入，以及它对阈值的影响。
2. **阈值重新标定：** 在导出副本上实测“当前实现”与“B.3 三刀退化”两组 CPU 时间，阈值定在两者之间并留余量，标定数据写进日志和回测清单。超阈值先重跑一次取较小值的做法可以保留。
3. **抗负载要求**（取代“计数逐字一致”）：
   - 同机同时跑 2 个 `spec_corpus --strict` 时，连续跑 3 次新 E38，全部通过；
   - 日志记录空闲与加负载两组 CPU 时间及波动，证明负载对判定没有实质影响。
4. **墙钟只打印、不判红**；保留 `opt16` / `add500` / `meth400` 探针名和墙钟输出，切片 C-4 要用。
5. **作废：** 上文 B.1 的“确定性工作量计数 + 规模倍增比值”方案，以及 B.2 中关于计数点与 E37 的要求。

### 仍然有效

B.3 撤回变异（三刀都必须按 CPU 时间判红）、B.4 回测清单与文件头同步、R3 中 E38 独占收尾的处理。

### “待用户确认”一项的建议（仍待用户拍板）

卡死兜底建议同样改用 CPU 时间上限：子进程设 `RLIMIT_CPU`（例如 60 秒），超限被杀时报“疑似卡死”，不另设墙钟超时。用户确认前，按上文“待用户确认”处理。

→ 2026-12-06 用户已同意：卡死兜底用 CPU 时间上限，已落到上文“用户已定”第 3 条，并勾选“待用户确认”一项。

---

## 返工完成情况汇总

- **状态：** 🔎 自检通过，待独立复核
- **执行方与日期：** `agy-code`，2026-12-06
- **分支与提交：** `T-20261205-regress-efficiency-batch1`（worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261205-regress-efficiency-batch1`），返工代码/测试/文档提交 **`50acc4a1`**（任务日志与本汇总随后续 `docs(tasks)` 提交）
- **详细记录：** [`docs/log/tasks/T-20261205-regress-efficiency-batch1.md`](../log/tasks/T-20261205-regress-efficiency-batch1.md) §6 与设计节 [`docs/plan/archive/2026-12-05_regress_efficiency_batch1_plan.md`](../plan/archive/2026-12-05_regress_efficiency_batch1_plan.md) §3

### 逐项落实情况

1. **R1（事实块/判定/实测/清单/提示词按实际档位输出，根本解决）：** `gates.ts` 新增 `RegressFullMode` 与 `regressModeLabel` 唯一定义，`AcceptanceFacts.regressFull.mode`、`renderFacts`、`factsVerdict`、`state_machine.ts` `measurements`（`sendDoneCard` 兼容旧键）、`plan_sync.ts` 步骤名、`prompts.ts` 解冲突提示全部同步，不再写死 `--with-cli`；`orchestrator_v1_test.ts` `case16` 锁定 `--fast` 与 `--with-cli` 双向文案与 `measurements` 键。
2. **R2（关闭 E10/E13 警告覆盖缺口，根本解决）：** `regress.ts` `E13` `seed()` 同步断言 `r.code === 0` 与 `r.out.includes("零诊断通过")`；导出副本 H10 注入 `W0203` 实测 `E13` 精准报红（`10 / 20` 失败，exit 1）。
3. **R3（补齐四组测试锁，根本解决）：**
   - M4 锁：`orchestrator_v1_test.ts` `case16(d)` 锁定同 `mergeBase` 下新增非 `docs/orchestrator/` 提交必须退回实跑 `impact_scan.ts`（导出副本 M4 变异精准变红：304 通过、1 失败）；
   - M5 锁：保留 `E38` 独占串行收尾（保障切片 C-4 对比所需干净墙钟输出，理由已入日志），`regress_efficiency_test.ts` `2k` 锁死 `SERIAL_TAIL_IDS` 与 `scheduleRegressIds`（导出副本 M5 变异精准变红：21 通过、1 失败）；
   - 端到端链路锁：`orchestrator_v1_test.ts` `case16(e)` 锁死 `doPreflight → lastPreflightImpact → doAccepting` 复用零二次 `impact_scan`；`case16(f)` 锁死 `doPreflight` 与 `doAccepting` 均经 `withHeavyGateLock` 排队并输出等待日志。
4. **R4（规范与设计文档同步，根本解决）：** 已同步 `acceptance_sop.md`（§2 编排提示、§2.2 三档分流表与敏感入口清单、`§7` 波次出口统跑 `regress --full --with-cli`）、`implementation_sop.md`（§5 / §6）、`agent_collaboration.md`（L208）、`agent_orchestrator_design.md`（§1.2 / §4.1 / §4.2 / 修改日志）与 `regression_catalog.md`（E13 / E38 / E16x），并均注明敏感入口唯一定义在 `tools/orchestrator/gates.ts` `E16X_FULL_CLI_TRIGGERS`。
5. **R5（交接单闭环）：** 已在本交接单末尾补齐返工完成情况汇总。
6. **R6（锁文件竞态与 `--catalog` 免挡，根本解决）：** `store.ts` `withHeavyGateLock` 增加 `corruptGraceMs`（默认 `3000ms`）与原子 `renameSync` 抢占回收，复跑验收留出探针 `lock_probe.ts` 确认 `H05 overlap: false`、`H04a waitedMs: 3036`、`H04b waitedMs: 3049`；`regress.ts` 将 `JENNY_REGRESS_JOBS` 移至 `--catalog` 分支之后，`regress_efficiency_test.ts` `2i`/`2j` 锁定。
7. **B 节（E38 进程 CPU 计时 + `RLIMIT_CPU=60s` 改造，按 2026-12-06 勘误，根本解决）：**
   - 先在计划文档补齐 §3 设计节（度量选型、GC/辅助线程 CPU 归因、阈值标定与 `RLIMIT_CPU` 卡死兜底），再改造 `compiler/tools/check_perf_guard.ts`（零改动 `compiler/src/`），保留 `opt16` / `add500` / `meth400` 探针名与墙钟打印，CPU 阈值定为 `5.0s / 6.0s / 12.0s`；
   - 抗负载实测：同机并行跑 2 个 `spec_corpus --strict` 期间连跑 3 次 `check_perf_guard.ts` 全部通过（`opt16` CPU `1.37–1.47s`、`add500` `2.25–2.39s`、`meth400` `5.61–7.27s`，期间墙钟最高飙至 `13.67s`）；
   - 导出副本 B.3 三刀撤回变异全红：`opt16`（恢复 D107）触发 `RLIMIT_CPU 60s SIGXCPU` 疑似卡死、`add500`（$O(n^2)$ 左脊柱重扫）`CPU 15.89s > 6.0s` 单项报红、`meth400`（链式接收者重复定型）触发 `RLIMIT_CPU 60s SIGXCPU` 单项报红。

### 完成标准核对

1. 双类型检查：`npm --prefix tools run typecheck && npm --prefix compiler run typecheck` — **0 错误**。
2. 三套单测：`regress_efficiency_test.ts` **22 / 22**、`orchestrator_v1_test.ts` **305 / 305**、`orchestrator_v1_1_test.ts` **242 / 242**。
3. 导出副本撤回变异：H10、M4、M5、B3-1、B3-2、B3-3 共 **6 / 6 精准变红**。
4. E38 抗负载实测：2× `spec_corpus --strict` 并发下连续 3 次 **3 / 3 通过**，数据已入日志 §6.2。
5. 真实入口实测：`cd compiler && node tools/check_perf_guard.ts`（3/3 通过）与 `node tools/regress.ts --only E38`（✅ 6.3s）。
6. 全量门禁：`regress.ts --catalog` **314 / 314 一致**；`regress.ts` **46 / 46 通过**（457.8s）；`regress.ts --full --with-cli` **46 / 46 通过 + `E16x --with-cli` 3115 × 6 遍差异 0**（1100.5s）。
7. `preflight.ts --task T-20261205-regress-efficiency-batch1 --base develop`：随本日志与汇总提交后复核退出码 0。

## 复核结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-12-06；报告 [`docs/tests/2026-12-06_regress_efficiency_batch1_acceptance_rework.md`](../tests/2026-12-06_regress_efficiency_batch1_acceptance_rework.md)
- **核对结果：**
  - R1～R6 与 B、C 节全部落实；
  - 验收线在导出副本上独立复现 6 刀撤回变异（H10、M4、M5、B3-1～B3-3），全部精准变红，B3-2、B3-3 只红在目标探针上；
  - 新 E38 在 2 个 `spec_corpus --strict` 负载下 3/3 通过：墙钟放大到 2.4 倍，CPU 时间与空闲态差别在 ±15% 以内；
  - `regress --full --with-cli` 46/46，`E16x` 3115 × 6 差异 0；`--catalog` 314/314；preflight 退出码 0；
  - `compiler/src/` 零改动，`patch_census` 增减 0；修法判定为根本，R6 的锁“归还”分支是局部修复。
- **后续（非阻塞，已记入 `docs/plan/todo.md` §5）：**
  - F1：`regress.ts` 入口守卫在软链接绝对路径下静默以退出码 0 结束；
  - F2：锁回收“归还”分支用 `renameSync`，会覆盖他人新锁；
  - F3：几处注释与提示词残留旧口径。
