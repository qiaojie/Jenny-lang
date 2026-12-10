# 回归效率优化第 2 批计划与结构设计（T-20261206-regress-efficiency-batch2）

- **状态：** 🔎 已实施待验收复核（2026-12-06 返工修复验收 R1 共享束异常传播与 N1/N2/N4/N5；全量 47 项实测 `245.8s`，`--full` `336.1s`）
- **起点基线：** `develop` `8ddf1be3`（2 核宿主机 `jobs=2` 实测：`regress.ts` 47 项 `351–365s` ≈ **6 分钟**，`regress.ts --full` `420.9s` ≈ **7 分钟**）
- **性质：** 纯测试与门禁执行层提速；**不改任何语言规则、不改 `compiler/src/` 语义检查/降级/运行时逻辑、不新增 `compiler/src/` 模块级可变状态（E37 零变化）、不降低任何门禁覆盖与判据。**
- **关联文档：** 交接单 [`T-20261206-regress-efficiency-batch2.md`](../../handoff/T-20261206-regress-efficiency-batch2.md)、任务日志 [`T-20261206-regress-efficiency-batch2.md`](../../log/tasks/T-20261206-regress-efficiency-batch2.md)、[`todo.md`](../todo.md) §5 第 2 条

---

## 1. 基线实测画像（2026-12-06，`develop` `8ddf1be3`）

### 1.1 方向 A：单测内 ~290 次逐条子进程冷启空转

经 `--import` 预加载探针实测，以下单测套件 74%～96% 的时间耗在逐条 `spawnSync` / `execFileSync` 启动 Node.js 与 TS 剥离上：

| 套件 | 空闲实测总耗时（并发态） | 子进程次数 | 子进程累计耗时（占比） | 真实测试耗时 |
| :--- | --: | --: | --: | --: |
| `E9` 语义单测（`tests/sema/run_tests.ts`） | `60.05s`（`79.9s`） | **128 次** | `52.85s`（**88.0%**） | `7.2s` |
| `E20` 参考执行（`tests/runtime/exec_tests.ts`） | `53.66s`（`72.5s`） | **107 次** | `43.09s`（**80.3%**） | `10.6s` |
| `E12` 表面基线（`tests/surface/run_tests.ts`） | `14.53s`（`14.2s`） | **32 次** | `13.92s`（**95.8%**） | `0.6s` |
| `E35` 语法自检（`tests/sema/syntax_tests.ts`） | `8.00s`（`12.0s`） | **~15 次**（`execFileSync`） | ~`6–7s` | ~`1–2s` |
| `E13` `seed_10`（`regress.ts` `seed()`） | `11.4s` | **20 次**（串行） | ~`11s` | — |

### 1.2 方向 B：全仓语料检查 4 遍 / 2 遍重复扫描

| 共享输入集 | 重复检查次数 | 涉及套件与当前耗时 |
| :--- | :---: | :--- |
| 3204 共享单元（`specCorpus` 3115 + `35 号` 79 + `seed10` 10） | **4 遍** `checkerVerdict(u)` | `E23`（`49.7s`）、`E31`（`41.8s`，L299 循环占 ~40s）、`E34`（`30.1s`）、`E36`（`74.0s`） |
| 3143 格转换网格 v2（`grid2.cases` + `grid2neg.cases`） | **2 遍**（含 `python3` 生成 2 遍） | `E32`（`38.5s`）、`E36`（`74.0s`） |
| 1145 条 R15 探针（`docs/tests/*.cases`） | **2 遍** | `E33`（`23.2s`）、`E36`（`74.0s`） |

---

## 2. 方向 A 结构设计：进程内 CLI 测试入口（保留真实 CLI 冒烟）

1. **拆分 `compiler/src/jenny_cli.ts`（无顶层副作用、零新增模块级可变状态）**：
   - 将 `compiler/src/jenny.ts` 的子命令实现迁入 `compiler/src/jenny_cli.ts`，导出同步入口 `runJennySync(argv)`（支持 `parse` / `check` / `run` / `type-terms`，全部为纯同步函数）与异步总入口 `runJennyCli(argv)`；
   - `compiler/src/jenny.ts` 缩减为无条件执行入口 `process.exit(await runJennyCli(process.argv.slice(2)))`（绝不引入路径守卫，无 F1 风险）；
   - `compiler/src/jenny_cli.ts` 不新增任何模块级可变状态，`E37` 保持 `src 16 / runtime 0` 零变化。
2. **新增进程内 CLI 捕获辅助 `compiler/tests/cli_inproc.ts`**：
   - 提供 `runJennyInProcess(args, opts?: { cwd?: string })`：在 `try/finally` 内临时拦截 `console.log` / `console.error` / `process.stdout.write` / `process.stderr.write`（及可选 `process.chdir`），执行 `runJennySync(args)`，返回与 `spawnSync` 同构的 `{ status, stdout, stderr }`；
   - 每次检查/运行仍走 `frontendRun` / `checkFile` 开头的 `resetCompilerState()`，并经过与真实 CLI 完全相同的参数解析、`--ai-json`、`--json`、`--gc-policy`、`--strict-handles`、`--strict-gc-cycles`、`--golden-events`、`--profile` 代码路径。
3. **拆分 `compiler/tools/spec_audit_lib.ts`**：
   - 将 `compiler/tools/spec_audit.ts` 的只读审计逻辑抽为导出函数 `runSpecAudit(argv)`，`spec_audit.ts` 保持无条件 CLI 入口；`E12` `spec_audit_tests.ts` 复用进程内调用（捕获 stdout/stderr/退出码），保留 2 条真实子进程 CLI 冒烟。
4. **单测迁移与真实入口守卫（遵循 `acceptance_sop.md` §3）**：
   - `E9`（`pkg_identity_tests.ts`、`type_identity_tests.ts`、`gc_policy_tests.ts`、`builtins/run_tests.ts`）、`E20`（`exec_tests.ts`）、`E35`（`syntax_tests.ts`）、`E12`（`spec_audit_tests.ts`）中重复测试语义/运行/审计逻辑的 `spawnSync`/`execFileSync` 改为进程内调用；
   - **每套套件均显式保留 1～2 条真实 `spawnSync(process.execPath, ["src/jenny.ts" | "tools/spec_audit.ts", ...])` 子进程冒烟用例**，守住真实进程启动、命令行解析与退出码通道；
   - `E13`（`regress.ts` `seed()`）保留全部 20 次真实 `jenny check` 子进程，改为 `Math.min(jobs, 2)` 并发拉起，零语义变化且耗时减半。

---

## 3. 方向 B 结构设计：全仓共享检查束（`compiler/tools/corpus_bundle.ts`）

### 3.1 总体架构与零差异不变量（FC 清单）

新增只读组合运行器 `compiler/tools/corpus_bundle.ts`（独立于 `compiler/src/`，不触及 `E37`），由 `regress.ts` 在同时命中 ≥2 个可共享项（集合 `BUNDLE_IDS = {E23, E31, E32, E33, E34, E36}`）且未传 `--no-bundle` 时自动启用：

- **FC-1（单跑完全保留）**：`ref_exec.ts`（E23）、`typed_core_tests.ts`（E31）、`2026-11-06_conversion_grid_v2_run.ts`（E32，只读不动）、`probe_conform.ts`（E33）、`skip_gate.ts`（E34）、`ty_audit.ts`（E36）全部保持可独立运行、参数与输出零变化；`regress.ts --only <单项>` 或 `regress.ts --no-bundle` 直接走原独立入口。
- **FC-2（同次检查只读三钩子正交）**：
  - 在 3204 共享单元（`specCorpus` 3115 + `corpus35` 79 + `seed10` 10）循环中，每个单元只调用 **1 次 `checkerVerdict(u)`**（入口自动 `resetCompilerState()`），同一次调用前清空 `resetSkips()`、挂接 `tyWriteAudit.cb`（只读记录写入数组，不改 AST）、对 `spec_corpus` 单元置 `probeInvariantCheck.on = true`（只读快照断言零效应，不改诊断/AST/跳过/写入）；
  - 单元级异常隔离：若某单元 `checkerVerdict(u)` 抛错，同时令 `E23` / `E31`（若属 `spec_corpus`）/ `E34` 判红并递增 `E36` 的 `checker-throw`，绝不吞异常。
- **FC-3（E31 完整覆盖）**：`typed_core_tests.ts` 新增 `--skip-corpus-d33`（仅在 `corpus_bundle.ts` 已跑完 D33 时由 `regress.ts` 传入；无参单跑照旧跑全部 21 项含 D33），`E31` 的最终结果 = `typed_core_tests.ts --skip-corpus-d33`（20 项，~1s） ∧ 共享束 D33（1 项），合并摘要与原版完全一致（`21 passed`）。
- **FC-4（E33 `stripModule` 精确对齐）**：`docs/tests/*.cases` 共 17 个文件；对 `E33` 中 13 个 `stripModule !== true` 的文件，每条探针只跑 **1 次 `checkerVerdict(u)`** 同时喂给 `E36` 与 `E33`；对唯一带 `stripModule: true` 的 `2026-11-08_r15_s5a_holdout.cases`，分别跑去 `module` 版（喂 `E33`）与原版（喂 `E36`）；其余 3 个非 `E33` 文件喂 `E36`；确保 `E33` 计分/符合/豁免/未计与 `E36` 单元数/求值数/冲突数/flip 数**逐字一致**。
- **FC-5（E32 网格 v2 精确对齐）**：只调用 1 次 `python3 docs/tests/2026-11-06_conversion_grid_v2.py <tmp>` 生成 `grid2.cases` / `grid2neg.cases`，每格只跑 **1 次 `checkerVerdict(u)`** 同时喂给 `E36`（`tyWriteAudit`）与 `E32`（分类 + `driveRet`），`E32` 与 `E36` 摘要均与独立运行逐字一致；`docs/tests/2026-11-06_conversion_grid_v2_run.ts` 保持原样只读不改。
- **FC-6（逐字零差异自动化锁）**：新增专项测试比对 `regress.ts --only E23,E31,E32,E33,E34,E36`（共享束）与 `--no-bundle`（6 项独立跑）的每一行摘要，要求 **6 / 6 逐字完全相等**，且退出码一致。
- **FC-7（进度与调度透明）**：`regress_schedule.ts` 保留 `E38` 独占串行收尾；`corpus_bundle.ts` 以单一最高优先级任务进入并发池，写出 JSON 报告后由 `regress.ts` 按原序回填 `E23 / E31 / E32 / E33 / E34 / E36` 六行（各自带精准分项耗时与逐字一致摘要），不破坏 `parseRegressSuites` / `slowestRegressSuites`。

---

## 4. 预期收益（目标值，待实测）

| 指标 | 当前基线（`8ddf1be3`，2 核） | Batch 2 目标值（待实测） |
| :--- | :---: | :---: |
| `node tools/regress.ts`（47 项全量） | `351–365s`（~6.0m） | **`170–210s`（~2.8–3.5m，约 2× 提速）** |
| `node tools/regress.ts --full`（47 项 + E16x 5 遍 + CLI 16 条） | `420.9s`（~7.0m） | **`240–280s`（~4.0–4.7m）** |
| `E9` / `E20` / `E12` 单项耗时 | `79.9s` / `72.5s` / `14.2s` | `~10–14s` / `~12–16s` / `~1.5–2.5s` |
| `E23+E31+E32+E33+E34+E36` 累计 CPU | `257.3s` | `~105–130s`（减半） |

---

## 5. 验收与验证清单

1. 双类型检查：`tsc -p tools/tsconfig.json` 与 `npm --prefix compiler run typecheck` 0 错误。
2. 专项单测：`node tools/tests/regress_efficiency_test.ts`（新增进程内 CLI 一致性、`--no-bundle` 参数、共享束与单跑逐字零差异锁）、`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts` 全绿。
3. 导出副本撤回变异验证（至少 3 刀）：① 注入 `tyWriteAudit` 冲突 → 共享束 `E36` 必红；② 注入 `capability` skip → 共享束 `E34` 必红；③ 破坏 `probeInvariantCheck` 或 `cli_inproc` 捕获 → 共享束 `E31` / 单测必红。
4. 全量门禁：`regress.ts --catalog` 一致、`regress.ts` 47/47 全绿、`regress.ts --full` 47/47 + E16x 5 遍 + CLI 16 条差异 0（因改动 `src/jenny.ts` 与 `tools/regress.ts` 命中敏感入口例外，必跑 `--full`）、`preflight.ts --task T-20261206-regress-efficiency-batch2 --base develop` 退出码 0。
