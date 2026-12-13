# T-20261209-v0-2-exit-check：`v0.2`（`Jenny-Sync & Native v1`）里程碑出口核对与两笔本地提交独立验收

- **来自 / 交给：** agy-design（起草）→ claude-acceptance
- **执行模式：** 手动（不进编排器），按 [验收 SOP](../rules/acceptance_sop.md) §2–§7 合并执行「2 笔待验收本地提交的独立验收（G5）」与「`v0.2` 里程碑总出口核对」；先例为 [`T-20261202-wave2-exit-check`](./T-20261202-wave2-exit-check.md)（[报告](../tests/2026-12-02_wave2_exit_check.md)）。
- **开工条件：** 用户将当前 `develop`（含本文档所在提交及两笔待验代码提交 `d0fbcd81`、`7defd11f`）推送至远端，验收端拉取最新 `develop` 且主工作区干净处于本地 `develop`。
- **基准与验收对象：**
  - **已验收基线提交**：`22ad8856`（`T-20261209-c99-3-diff-exit` 独立验收合入收口点）。
  - **待验收代码提交（2 笔，均位于 `22ad8856..HEAD`）**：
    1. `d0fbcd81` + `acc1cbf2`（任务日志 [`T-20261209-std-found-1`](../log/tasks/T-20261209-std-found-1.md)）：`Std-Found-1`——落地标准库正式版七条准出红线 [`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（含全英文零 CJK `R-Std-7`）、纯英文四级矩阵 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)，以及编译器前端与 `jrt` 侧 `__jn_mem_{swap,replace,take}` 仅限 `STD_PKG_ID === "std"` 包可见（新增 `E0347-N46`～`N49`、`E0347-P15`）；
    2. `7defd11f` + `8e6ed9aa`（任务日志 [`T-20261209-c99-3-win-bits32-and-diff-parallel`](../log/tasks/T-20261209-c99-3-win-bits32-and-diff-parallel.md)）：① 根治 `verify/decl_check/check.ts:799` 在 `--target-bits=32` 下全字面量下标误报 `E0345`（新增 `compiler/tests/sema/run_tests.ts` `ok 52`）；② 补齐 `backend/c99/emit_expr.ts:4173` C99 侧 `__jn_mem_*` 包边界守卫（修复 `E0347-P15` 在 C99 被误劫持）；③ 重构 `compiler/tools/c99_diff.ts` 接入 `child_process.fork` + IPC 真多核动态工作池并补齐 `driver.ts` / `c99_diff.ts` 清理重试；④ 回填 Windows `x64` / 真 32 位 `i686-pc-windows-msvc` 全量差分与 `P-40` 32 位 L2 实测。
  - **同区间纯文档提交（供核对上下文，不改编译器代码）**：`4935829e`（`Orch-Std-4` 试水复盘）、`67814729`（`Std-Found` 清障计划）、`f0455aba`（`P-06 v2` 修订与 `P-42` 提案起草）、`992ee33d` + `1f941a5b`（Wasm 托管运行时架构草案 v0.1）。
  - **导出副本**：对基准 `22ad8856` 与开工时最新 `develop` 提交分别 `git archive` 解压至 `/tmp` 临时只读副本（补链 `compiler/node_modules`），全部回归、探针、变异实验、`patch_census`、`impact_scan` 均在导出副本上执行。
- **工作位置：** 实测与撤回变异在 `/tmp` 导出副本；验收报告、任务日志、文档状态收口与交接单汇总在主工作区 `develop` 上直接提交（与 `T-20261202-wave2-exit-check` 同做法），只提交本单文件。
- **必读：**
  - [`docs/roadmap/roadmap_v0.2.md`](../roadmap/roadmap_v0.2.md) §5.1（`v0.2` 版本准出硬门禁）
  - [`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §6.2（`M0.2.3` 与 `v0.2` 准出硬门禁）
  - [`docs/log/tasks/T-20261209-std-found-1.md`](../log/tasks/T-20261209-std-found-1.md)（`d0fbcd81` 实施自检与 G4 变异记录）
  - [`docs/log/tasks/T-20261209-c99-3-win-bits32-and-diff-parallel.md`](../log/tasks/T-20261209-c99-3-win-bits32-and-diff-parallel.md)（`7defd11f` 实施自检、Windows `x64`/`i686` 实测与 G4 变异记录）
  - [`docs/tests/2026-12-08_c99_3_diff_exit_acceptance_rework.md`](../tests/2026-12-08_c99_3_diff_exit_acceptance_rework.md)（`C99-3` Linux 验收复核报告）
  - [`docs/tests/2026-12-09_m0_2_3_c99_l2_benchmarks.md`](../tests/2026-12-09_m0_2_3_c99_l2_benchmarks.md)（Linux 64 位 + Windows 64/32 位 L2 基准报告）
  - [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §2–§7
- **结构设计卡：** 不适用。
- **落地的提案：** 核对并补齐 `P-12` 卷首状态行漏写“已验收”（[`runtime_library_architecture_proposal.md`](../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#L4)；提案总表行已写“已验收”，正文头因列表格式未命中自动回写）；复核 `P-04` 与 `P-01 §4` 状态均已是“已验收”。

---

## 要做什么

### 一、对 2 笔待验代码提交（`d0fbcd81`、`7defd11f`）执行独立验收（G5）

1. **逐项审阅 `git diff 22ad8856..HEAD -- compiler/ library/ docs/rules/` 并独立判定修法性质**（根本 / 补丁 / 临时措施）：
   - **`Std-Found-1`（`d0fbcd81`）**：核查 `core/ast.ts` `STD_PKG_ID` 与 `stdMemIntrinsicOf` 是否构成前端（`package.ts` / `resolver.ts` / `call_sig.ts` / `borrow_cfg/{ir,build,types}.ts`）、`jrt`（`backend/js/gen.ts`）与 C99（`7defd11f` `backend/c99/emit_expr.ts`）三端单一入口；确认 `library/std/CHECKLIST.md` 零 CJK 且与 [`std_production_bar.md`](../rules/std_production_bar.md) 口径一致；
   - **32 位全字面量下标修复（`7defd11f` `verify/decl_check/check.ts:799`）**：确认复用期望类型定型后的 `ixU.ty` 是根因修复，未放宽非法类型下标检查，也不引入 64 位回归；
   - **`c99_diff.ts` 真多核并发池与 `driver.ts` 清理重试（`7defd11f`）**：审阅 `child_process.fork` + IPC 动态队列、`JENNY_C99_DIFF_WORKER=1` 分流、`--jobs=1` 串行退化、缓存目录与临时目录隔离、子进程非零退出或超时/崩溃时的错误传递与退出码聚合，确保并发不会吞错、不漏报首个分叉点、不破坏 `E37`/`E43`。
2. **独立构造五维留出探针（临时目录实跑，需入库防回归者落 `docs/tests/2026-12-09_v0_2_exit_check_probes/`）**：
   - **`__jn_mem_*` 包边界五维**：覆盖无清单单文件直接调用、非 `std` 包调用、用户同名自由函数（含泛型、成员导入重命名、模块限定路径 `m.__jn_mem_swap(...)`、局部绑定遮蔽、配对 `.jni`/`.jn`）在 `check` / `jrt` / C99 三端的一致行为，并验证 `library/std/mem.jn` 正常双后端通过；
   - **32 位下标边界**：`--target-bits=32` 下覆盖 `s[0]`、`a[1 + 2]`、`s[0..2]`、超 32 位 `isize` 上界字面量（应报 `E0313`）、字符串/浮点非法下标（应报 `E0345`）、变量 `i64` vs `isize` 下标对照；
   - **`c99_diff.ts` 真实 CLI 并发边界**：经真实命令行 `node tools/c99_diff.ts` 验证 `--jobs=1` 与 `--jobs=4` 计数/结果一致、单用例失败时汇总退出码必为 `1` 且输出首个分叉 `seq`/`kind`/`site`、带 `--sanitize` 并行执行无缓存竞态。
3. **撤回变异验证（在 `/tmp` 副本上至少 3 刀，测完删除）**：
   - **M1（`__jn_mem_*` 双端守卫）**：① 撤回 `resolver.ts` 或 `call_sig.ts` 的 `pkgId === STD_PKG_ID` 限制 → `E0347-N46`～`N49` 精准变红；② 撤回 `backend/c99/emit_expr.ts` 的 `stdMemIntrinsicOf` / `declKey === undefined` 守卫 → `E0347-P15` 在 C99 侧精准变红；
   - **M2（32 位字面量下标）**：撤回 `verify/decl_check/check.ts:799` 的 `ixU.ty ??` → `E9`（`tests/sema/run_tests.ts` `ok 52`）精准变红；
   - **M3（`c99_diff.ts` 多核并发防吞错）**：向某条被测用例注入返回值或黄金事件偏差，在 `--jobs=4` 并发模式下验证 `c99_diff.ts` 退出码 `1` 并打印首个分叉点。
4. **四项确定性事实指标（以 `22ad8856` 导出副本为基线、最新 `develop` 导出副本为待验树）**：
   - `python3 docs/tests/patch_census.py <待验副本>/compiler <基线副本>/compiler`（核对 7 列净增减）；
   - `node compiler/tools/impact_scan.ts <基线副本> <待验副本>`（核对仅预期变化，**出现预测外变化时拦截**）；
   - 从全局 [`docs/tests/fuzz_seeds.json`](../tests/fuzz_seeds.json) 取 1 个未用新种子并回写登记，在导出副本实跑 `cd compiler && node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`（健全性缺陷 `0 / 0`，审计缺陷 `0`）。

### 二、`v0.2`（`Jenny-Sync & Native v1`）里程碑总出口核对（验收 SOP §7）

1. **Linux 干净导出副本全量门禁实测（硬门禁）**：
   - `cd compiler && node tools/regress.ts --full`（全量 **50 / 50**，`E1`–`E50` + `E16x` 5 遍进程内交叉校验与 CLI 壳 16 条代表性抽检；确认新版多核 `E50` 在 Linux 墙钟与结果稳定）；
   - `cd compiler && node tools/regress.ts --catalog`（回测清单全覆盖，0 漏登/多登）；
   - `cd compiler && node tools/c99_diff.ts --full --sanitize --jobs=<合适核数> --fuzz-samples 100 --seed <实测新种子或沿用批次种子并注明>`（验证并发版 `c99_diff.ts` 在 Linux 全量 + ASan/UBSan/LSan 下 `failed == 0`、`live_allocs == 0`、物理裁剪符号 0 残留、白名单 0 真缺陷）；
   - `cd compiler && node tools/formal_diff.ts --no-formal-lags`（**硬门槛**：`formal_lags == 0`，核对 `docs/ledger/formal.md` 无未批准延期项）；
   - `node compiler/tools/docs_audit.ts`（0 失效链接）与 `node tools/tickets.ts status --active-only`（记录活跃票据清点结果）。
2. **逐条核对 `v0.2` 出口门槛（[`roadmap_v0.2.md`](../roadmap/roadmap_v0.2.md) §5.1 + [`2026-12-07_m0_2_3_c99_backend_plan.md`](../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §6.2）**：
   - **同步规范成熟度**：`R01`–`R17` 全部现行且 `ZERO_DEBT_VOLUMES` 五维全 `0`（`E15`），`RT-Vol.1`–`04` 全部 `v2.2` 已拍板；
   - **缺陷与缺口清零**：[`docs/ledger/compiler.md`](../ledger/compiler.md) 开放 **`🔴 Major = 0`**；[`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 无 `v0.2` 阻塞项（仅 `G-60` 归 `v0.3`）；
   - **在用临时措施核查**：扫描 `TEMP(` 核对当前 3 项在用临时措施（`T20`→`D413`、`T21`→`D414`、`T22`→`D424`）及历史 `TEMP(D78)`，核实均安全失败关闭、已登记退役条件，并在报告中单列供用户拍板确认延期至 `v0.3` 退役（见「需要停下来问」）；
   - **双平台实测与 L2 回填核对**：交叉核对 Linux `aarch64` 实测与 [`T-20261209-c99-3-win-bits32-and-diff-parallel.md`](../log/tasks/T-20261209-c99-3-win-bits32-and-diff-parallel.md) + [`2026-12-09_m0_2_3_c99_l2_benchmarks.md`](../tests/2026-12-09_m0_2_3_c99_l2_benchmarks.md) 中的 Windows `x64` / 真 32 位 `i686` 实测口径是否完整一致、无把未实测项写成实测。

### 三、报告落盘与状态收口（仅限文档与台账合规收尾）

1. **落盘核对报告**：新建 `docs/tests/2026-12-09_v0_2_exit_check.md`（日期按实际执行日），结构包含：
   - 两笔待验提交（`d0fbcd81`、`7defd11f`）独立验收表（修法性质、留出探针、撤回变异、`patch_census`、`impact_scan`）；
   - `v0.2` 出口门槛逐条核对表与全量实测表（`regress --full` 50/50、`--catalog`、`c99_diff --full --sanitize`、新种子 `fuzz`、`formal_lags=0`）；
   - 台账与临时措施核查（开放 `🔴 Major = 0` 核实、18 条待归档已验收条目清单、3 项在用 `TEMP(T20..T22)` 与 5 项待裁定小议题清单）；
   - 提案状态、`regression_catalog.md` 基线同步说明；
   - **`## 需留意事项（告知）`**（汇总 `M0.2.3` 各单非阻塞告知项、Windows 本地 `regress.ts` 5 项脚本兼容备忘、`tickets.ts` 旧活跃票据清点）与 **`## 流程摩擦`**（汇总 `M0.2.3` 期间各批次 `plan.md` 与验收报告中的流程摩擦清单，交用户定夺）；
   - 明确结论（含两笔提交各自的 `已验收` / `退回返工` 结论，以及 `v0.2` 出口结论）。
2. **汇总文档状态同步（仅在两笔代码提交均通过验收且所有技术硬门禁全绿时执行）**：
   - [`runtime_library_architecture_proposal.md`](../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#L4)（`P-12` 卷首状态行）补追加 `已验收`；
   - [`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md) §1 刷新落后于本次提交态实测的基线行（至少含 `E9`、`E16`、`E48`、`E49`、`E50`）；
   - [`MEMORY.md`](../../MEMORY.md) §1 刷新至 `M0.2.3` 与 `v0.2` 出口实测态，标明下阶段进入 `v0.3`（`Std-Found-2a` 起跑）；
   - [`ROADMAP.md`](../../ROADMAP.md)、[`docs/roadmap/roadmap_v0.2.md`](../roadmap/roadmap_v0.2.md)、[`docs/plan/next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) 同步 `v0.2` 状态栏；[`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §6.2 补记出口验收结论与报告链接；
   - [`docs/plan/todo.md`](../plan/todo.md) 勾选 `M0.2.3` 父项复选框并附日期与报告名（按验收 SOP §1.2 不改原正文与顶部标题）；
   - 顺手修正 [`docs/orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md`](../orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md#L15) 触发 `tickets.ts [WARN]` 的过时状态词，以及 [`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D365`、`D382` 总览行各一处未转义 `|` 错列（仅补 `\|` 转义，不删改任何状态轨迹）。

---

## 不做什么

- **不修改 `compiler/`、`library/`、`runtime/` 任何源码，不改现行规范卷正文**；发现的代码缺陷按验收 SOP 登记台账或退回返工；
- **不在本单执行 `docs(archive)` 大搬迁**（18 条已验收台账迁入 `compiler_archive.md` 与已完结计划移入 `docs/plan/archive/` 在本单报告中列明清单，留作独立 `docs(archive)` 提交执行，保持验收提交边界清晰）；
- **不合并 `master`、不打 `v0.2.0` 标签、不推送任何分支**（全部由用户确认验收报告后亲自执行）。

---

## 需要停下来问

1. **两笔待验代码提交（`d0fbcd81`、`7defd11f`）任一项验收不通过**（留出探针失败、撤回变异未红、`impact_scan` 出现预测外变化、或 Linux 全量回归/消毒器报错）：立即写清证据与复现命令并退回，不宣布 `v0.2` 出口；
2. **`formal_lags > 0` 或开放 `🔴 Major > 0`**：硬门槛不满足，立即停下报用户，不得宣布 `v0.2` 出口；
3. **3 项在用临时措施（`T20`→`D413`、`T21`→`D414`、`T22`→`D424`）的延期拍板**：参照 `T-20261202-wave2-exit-check` 对基线非本单问题的处理先例，若全部技术门禁通过，请向用户明确呈报这 3 项在用临时措施的现状、无健全性风险依据与退役路径，请用户拍板确认「批准作为 `v0.2` 已知限制延期至 `v0.3` 退役（即可宣布 `v0.2` 出口）」或「打 `v0.2.0` 标签前先单开小单清掉指定项」。

---

## 完成标准

1. 核对报告 `docs/tests/2026-12-09_v0_2_exit_check.md` 落盘，给出明确结论：两笔本地提交（`d0fbcd81`、`7defd11f`）各自的独立验收结论，以及 `v0.2` 出口门槛逐条实测结论；
2. 新建并补全任务日志 `docs/log/tasks/T-20261209-v0-2-exit-check.md`（含实测数字、改动文件清单、需留意事项与流程摩擦）；
3. `node compiler/tools/docs_audit.ts` 退出码 `0`（0 失效链接），且 `docs/tests/fuzz_seeds.json` 已登记本次实跑新种子；
4. 提交主题带 `[claude-acceptance]` 前缀，末段带 `Agent: claude-acceptance`、`Task: T-20261209-v0-2-exit-check`、`Co-Authored-By`。

---

## 完成后

1. 在本文档末尾追加 `## 完成情况汇总` 与 `## 验收结论`（第一行固定写 `- **结论：** 已验收` / `待用户裁定` / `不通过（待用户裁定）`），随报告一起提交。
2. 向用户汇报：① 两笔本地提交的独立验收结果；② `v0.2` 出口核对实测结果与 `T20`～`T22` 延期确认项；③ 流程摩擦清单里需要用户拍板的条目；④ 是否已具备合并 `master` 并打 `v0.2.0` 标签的条件。

---

## 完成情况汇总

- **执行方：** `claude-acceptance`（2026-12-09，主工作区 `develop`，手动模式）
- **报告：** [`docs/tests/2026-12-09_v0_2_exit_check.md`](../tests/2026-12-09_v0_2_exit_check.md)；探针 [`2026-12-09_v0_2_exit_check_probes/`](../tests/2026-12-09_v0_2_exit_check_probes/README.md)；任务日志 [`T-20261209-v0-2-exit-check`](../log/tasks/T-20261209-v0-2-exit-check.md)
- **(一) 两笔提交**：`d0fbcd81`（`Std-Found-1`）、`7defd11f`（32 位下标 / C99 守卫 / `c99_diff` 多核池）均**已验收（根本）**。留出探针 21 条三端符合预期；撤回变异 6 刀全部精准变红；`patch_census` 净增 0；`impact_scan` 可比 8819 文件全同；新种子 `fuzz` `20280040` 健全性缺陷 0/0、审计缺陷 0。
- **(二) `v0.2` 出口**（`bb6373c6` 导出副本，Linux `aarch64`）：`regress --full` 50/50、`--catalog` 314/314、`c99_diff --full --sanitize --jobs=2 --fuzz-samples 100 --seed 20280041` 760/92/8/0、`formal_lags=0`、开放 🔴 Major 0、`spec_gap` 只有 `G-60`（`v0.3`）。在用临时措施 `T20`/`T21`/`T22` 均失败关闭、已登记退役条件。GCC 15 补测发现基线既有编译失败，登记 `D436`（🟡 Minor）。Windows `x64`/`i686` 数字为实施方自测，验收宿主无法复现。
- **(三) 文档同步**：`P-12` 卷首、回测清单 §1 20 行、`MEMORY.md` §1、`ROADMAP.md`、`roadmap_v0.2.md`、全局计划、C99 计划 §6.2、`todo.md` `M0.2.3`、`fuzz_seeds.json`（`next_seed` → `20280042`）。交接单点名的 `D365`/`D382` 转义与试点 `plan.md` 状态词核实后无需改（报告 §4.5）。`docs_audit` 退出码 0。
- **未做（按交接单）**：未改源码与规范正文；未做 `docs(archive)`；未合并 `master`、未打标签、未推送 `develop`（仅经用户授权推送了发号分支 `meta/ledger-seq` 领 `D436`）。

## 验收结论

- **结论：** 待用户裁定
- 两笔本地提交 `d0fbcd81`、`7defd11f`：**已验收**。`M0.2.3`：准出（计划 §6.2 Linux Clang 口径）。
- `v0.2` 出口：技术硬门禁全部实测通过；宣布出口、合并 `master`、打 `v0.2.0` 前，需用户拍板 ① `T20`/`T21`/`T22` 是否作为 `v0.2` 已知限制延期到 `v0.3`；② 路线图 §5.1 第 3 条 GCC 口径（`D436`）是否计入出口（报告 §10）。

## 用户裁定（2026-12-09）

- **记录人：** claude-code（用户当面裁定，原话“验收完成，T20–T22 选 A，延期到 v0.3”）
- **① `T20` / `T21` / `T22`：选 A。** 作为 `v0.2` 已知限制，延期到 `v0.3` 退役。三项都是失败关闭，退役条件与锁死用例见[台账临时措施表](../ledger/compiler.md#临时措施)；`T20` 退役前须先裁 [`D413`](../ledger/compiler.md#d413)。
- **② GCC 口径（`D436`）：已修复。** 修复单 [`T-20261209-d436-gcc-const-ptr`](./T-20261209-d436-gcc-const-ptr.md) 已独立验收（报告 `2026-12-09_d436_gcc_const_ptr_acceptance.md`），用户已合入 `develop`（`bfebdb21`）。验收实测 GCC / Clang 全量消毒器档都是 660 / 92 / 8 / 0，`E50` 默认档新增 GCC 常驻档。路线图 §5.1 第 3 条“Clang / GCC”按两编译器实测满足。
- **结论：** `v0.2` 出口条件全部满足，待用户合并 `master` 并打 `v0.2.0` 标签。报告 §8 第 11 条（`jenny test` 默认后端）不是出口阻塞项，仍待用户另定。

---

## 最终验收结论

- **结论：** 已验收（2026-12-09 用户已拍板裁定完成，2026-12-10 `v0.2.0` 已正式合入 `master`（`66097ee3`）并打标签发布；2026-12-13 补记终态收口）
