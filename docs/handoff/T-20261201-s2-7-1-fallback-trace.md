# T-20261201-s2-7-1-fallback-trace：`S2.7-1` 后备追踪与两遍清扫（`jrt`），落地 `G-48`

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261201-s2-7-1-fallback-trace`，一单，**带第 0 步**。也可以在本地独立 worktree 手动执行，再交独立验收。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/s2_closure_execution_plan.md) Wave 2 `S2.7` 第 1 单（共 2 单）。
- **结构设计卡：** 不单独交（[实施 SOP](../rules/implementation_sop.md) §4.2：常规切片）；由第 0 步设计卡承担，格式见第 0 节。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261201-s2-7-1-fallback-trace`。起点须已含 `S2.6-3`（合入 `39ddb031`）与 `G-48` 登记提交。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** [`spec_change_sop.md`](../rules/spec_change_sop.md) §1 **B 级（卷间矛盾，已裁定）**，按 §3 第 3～5 步同批落地 `G-48`（见 §2.1）。
- **落地的提案 / 台账：** `G-48`。

## 用户已定

- **`S2.7` 拆两单串行**（用户 2026-12-01）：`S2.7-1` 后备追踪与两遍清扫 → `S2.7-2` 同步域结束第 2～7 步、`rc_only` 第 5 步查环与退役 `T17`。两单都走第 0 步。本单是 第 1 单。
- **`G-48` 选 A**（用户 2026-12-01，[规范缺口台账](../ledger/spec_gap_ledger.md) `G-48`）：后备追踪清扫以 [`next/03 §6.4`](../design/specs/next/03_gc_and_managed_heap.md) 为准——**两遍**（先对白集合 W 逐对象逐边拆边，再逐对象原生 teardown），**第 6 步按对象提交时才置 `DEAD`**；`runtime/04 §3.2` 改写对齐（随 `S2.7-1` 落地）。`B3` 模型与 `gc_teardown_k7_vectors.json` 已按此口径，不改。
- **唯一标记 / 拆边引擎**（`S2.6` 设计卡 §5.1，已验收）：后备追踪直接调用 `gc_rt.ts` 已有的 `gcMarkFromRoots(domain, { clearMarksAfter: false })` 与 `detachByDesc(..., onEdge)`，**不得**写第二套标记或拆边遍历。
- **审计默认 `"normal"`**（`S2.6-3` 已翻转）：本单所有新路径都要在默认档与 `"stress"` 档下 0 审计报告。
- **`v0.2` 无运行中途手动查环 API**（`next/03 §13.4`，P-04 Q6-A）：不得给 `.jn` 程序暴露手动触发收集的内建；测试可以用 `RuntimeOptions` 或 `jrt` 测试入口触发。

## 0. 第 0 步（写在任务日志开头，核对线放行后才编码）

按 [实施 SOP](../rules/implementation_sop.md) §4.2 设计卡四项要求写，含 `## 待用户裁定项`（没有写“无”）与 `## 请验收线确认项`。至少回答：

1. **现状核对（附实时 `HEAD` 的 `文件:行号`）**：`gcMarkFromRoots` 的 `clearMarksAfter: false` 分支、`detachByDesc` 的 `onEdge` 回调、弱侧表失效函数、归零级联析构与钩子故障处理（`gc_rt.ts` 起草时约 `:564-616`）、`GcObj` 合成析构里“非 `gc` 字段的原生 teardown”现在由哪段代码执行、`in_finalizer` / `destroyQueue` 门控、黄金事件流 `gc_sweep` 预留事件。
2. **触发策略**：`next/03 §6.1` 只规定“分配安全点同步触发、终结期防重入”，阈值属实现。给出 `jrt` 的确定性策略（建议：`RuntimeOptions` 新增阈值选项，默认按“自上次收集以来的分配数”加倍增长；测试可设为每次分配都收集），说明它与 `S2.6` 静止安全点审计的先后顺序，以及非静止态（`inFinalizer`、`destroyQueue` 非空）一律不触发。
3. **运行中途收集时钩子故障的语义**：第 5 步原生 teardown 会运行不含 `gc` 的字段类型的用户钩子。钩子在**运行中途**（非域结束）的收集里报可恢复故障时，故障怎样传播（是否先按 `next/03 §6.4`“逐对象提交”完成本轮再在分配点抛出，二次故障是否升格 `FAULT_DURING_TEARDOWN`），给出规范依据（`next/03 §6.4`、§11、`next/02 §11.3`、`core/04 §7`）并对照 `S2.4-3` 归零级联钩子故障的现有处理。**规范写不全的，列进 `## 待用户裁定项`，不要自定。**
4. **清扫状态机与驱动原语**：清扫按 `next/03 §6.4` 第 1～7 步实现成带续点游标（对象 → 边 / 字段）的状态机，并提供 [`formal/tla/README.md`](../../formal/tla/README.md) §4 映射表里的 6 个驱动原语（`sweepDetachEdge` / `sweepSkipNonWhiteDetach` / `sweepFinishDetachPass` / `sweepTeardownField` / `sweepSkipNonWhiteTeardown` / `sweepFinishTeardownPass`，名字可按代码风格微调，但须一一对应），供 `S2.7-2` 回放 `K7` 向量时逐步驱动。写清游标字段、提交态与 `DEAD` 位的关系（`G-48`：只有提交时才置 `DEAD`；如需中途标记，用独立的内部提交态）。
5. **必做失败关闭防线清单**：至少覆盖 `K7-D7`、`K7-D8`（[`formal/tla/README.md`](../../formal/tla/README.md) §5）在运行中途收集上的对应项、触发门控、`onEdge` 遇未知目标、拆边遇非 `GcObj`（沿用 `FC-11`）。
6. **影响预测**：论证现有被接受程序为何零可观察变化（预期：现有通过的程序在 `T17` 下不可能有不可达强环，收集只会找到空白集合），并列出例外。

## 1. 必读

- 规范：[`next/03`](../design/specs/next/03_gc_and_managed_heap.md) §2.2、§3.4、§5（弱侧表）、§6.1～§6.4、§7、§11、附录 D；[`runtime/04`](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §2～§3；[`next/02 §11.3`](../design/specs/next/02_concurrency_and_fiber.md)；[`core/00`](../design/specs/core/00_memory_model.md) A13、A16。
- 形式化：[`formal/tla/GcTeardownK7.tla`](../../formal/tla/GcTeardownK7.tla) 的 `Sweep_*` 动作与 `Inv_NoDoubleRelease` / `Inv_WhiteRcUntouched` / `Inv_SweepClean`；[`formal/tla/README.md`](../../formal/tla/README.md) §4 映射表、§5 `K7-D1`～`K7-D11`；`B3` 任务日志[“需留意事项”](../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md)第 1、2 条。
- `S2.6`：[设计卡](../plan/s2_6_lower_layer_design.md) §5.1（引擎复用方式）、§4.6（`gc_sweep` 事件 schema）；`compiler/runtime/{gc_rt,gc_audit,golden_stream,jrt}.ts`。
- 台账：[`G-48`](../ledger/spec_gap_ledger.md)、[`T17`](../ledger/compiler.md)（本单不退役）。

## 2. 要做什么

### 2.1 落地 `G-48`（规范，B 级）

1. [`runtime/04 §3.2`](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) 改写为与 `next/03 §6.4` 一致：冻结 W 并失效 W 的弱项（**不置 `DEAD`**）→ 拆边遍（逐对象逐边，`detach_fn`）→ 原生 teardown 遍（逐对象，完成即提交：置 `DEAD`、入 `pending_free`）→ 复位 `MARKED` 与 `in_finalizer`。同卷 §1 表“两遍清扫（`DEAD` → `detach_fn` → `pending_free`）”、§2.1 `JN_GC_FLAG_DEAD` 注释、[`runtime/README.md`](../design/specs/runtime/README.md) RT-Vol.4 行同类表述一并改。
2. `next/03 §6.4`“逐对象提交”段补一句澄清：两遍各自按对象推进并记录进度，对象在原生 teardown 完成时提交。只澄清措辞，不改语义。
3. `G-48` 状态改“已回填，待独立验收”。跑四个 `*-check`，零漂移（文档改动也会让真值源哈希漂移，按 [`spec_change_sop.md`](../rules/spec_change_sop.md) 处理）。

### 2.2 `runtime/gc_rt.ts`：后备追踪 `gcCollectCycles`

1. 入口 `gcCollectCycles(host, domain, site)`：只在静止分配安全点进入；置 `in_finalizer`；调用**同一个** `gcMarkFromRoots(domain, { clearMarksAfter: false })`；冻结 W = 未标记且未 `DEAD`；W 为空时只复位 `MARKED` 后返回。
2. 第 3 步：先失效 W 全部弱项，之后对 W 中对象的 `upgrade()` 一律得 `null`。
3. 第 4 步拆边遍：经**同一个** `detachByDesc` 传真实 `onEdge`——指向存活（已标记）对象：`rc--` 恰好一次并清槽（归零即内部不变式破坏，抛 `host.assertion`）；指向 W 内对象：只清槽，不动 `rc`。
4. 第 5 步原生 teardown 遍：逐对象运行合成析构的剩余部分（强 `gc` 字段已清空；原生字段、容器缓冲区、不含 `gc` 的字段类型钩子照常）。第 6 步对象完成即提交（置 `DEAD`、入 `pending_free`）。
5. 第 7 步：清 `MARKED`，恢复 `in_finalizer`。
6. 续点游标与故障：按第 0 步第 3、4 条的结论实现；已提交对象不重做，已清的边不重复 `release`。
7. 黄金事件流：按 v1 schema 发 `gc_sweep`（`begin` / `detach` / `end`）与 `gc_dead`（`cause: "sweep"`），不改 schema。

### 2.3 `runtime/jrt.ts`：触发与选项

1. 按第 0 步第 2 条的策略在分配安全点触发；`RuntimeOptions` 增加阈值选项（默认值写进日志并说明依据）。`gc_policy = "rc_only"` 下运行中途不触发（`next/03 §13.5`：`rc_only` 无后备收集器）。
2. 提供测试入口（如 `gcCollectNowForTest(site)`），只供 `jrt_tests` / `exec_tests` 使用，不暴露给 `.jn`。

### 2.4 测试

1. **`E18`（`jrt_tests.ts`）**：
   - 用 `Runtime` API 建图，逐步调用驱动原语，锁住 `K7-D7` / `K7-D8` 的运行中途对应项：存活出边恰好 `rc--` 一次、W 内边只清槽、拆边前弱项已失效、拆边中途注入故障后续做不重复 `release`、结束后 `MARKED == 0` 与 `in_finalizer` 复位。
   - 单测锁住“提交前不置 `DEAD`”（`G-48`）。
2. **`E20`（`exec_tests.ts`）端到端**：经真实 `gen.ts` 编译，覆盖下列场景，在默认档与 `"stress"` 档下都 0 审计报告，并断言能区分对错的结果（钩子次数、存活对象 `rc`、弱引用升级结果）。每个夹具内置 `jenny check` 零诊断前置。
   - 运行中途变得不可达的 `gc` 自环、双对象环、跨 `heap` 盒的环；
   - 环上非 `gc` 字段带用户钩子；
   - 环指向存活对象；
   - 环外弱引用。
   - 用例退出前环已被收集，不触发 `T17`。
3. **黄金事件流**：新增 1 份含 `gc_sweep` 的合同夹具（`compiler/tests/golden_events/`）；现有夹具逐字不变。

## 3. 不做什么

- 不做域结束第 2～7 步、`rc_only` 第 5 步查环、`--strict-gc-cycles`，**不动 `T17`**（都归 `S2.7-2`）。
- 不写第二套标记 / 拆边遍历；不改 `RuntimeGcTypeDesc` 形状、`golden_stream` v1 schema、`lower/` 计划口径。
- 不给 `.jn` 暴露手动收集 API；不改 `gen.ts`（如第 0 步发现必须改，列进待裁定项）。
- 不改 `formal/`（含向量）、`tools/orchestrator/`；不新增常驻回归编号（新测试挂 `E18` / `E20`）。
- 不顺手修无关的既有缺陷；新发现按 SOP §4.3 登记。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步 `## 待用户裁定项` 非空（特别是第 0 步第 3 条“运行中途收集时钩子故障的语义”）。
- 现有测试或语料必须改期望才能通过（输出、析构事件顺序、故障码、故障位置或违例文案变了），或 `E20` / `E23` / `E24` 既有计数变化。
- 实现需要改变 `S2.6` 已验收的审计口径、`JRT-INV-1` 登记处或 `lower/` 计划。

## 5. 完成标准

1. **零可观察变化**：`impact_scan` 0；四个 `*-check` 零漂移；现有期望零改动；`E20` / `E23` / `E24` 既有计数与起点一致；`node tools/zero_diff.ts --base <起点> --cur HEAD` 0 差异（跑不通就照 `S2.6-3` 的做法记原因并换比对，不改该工具）。
2. **回归**：`cd compiler && node tools/regress.ts` 44/44，`--catalog` 一致；`npx tsc -p .` 与 `npm --prefix tools run typecheck` 为 0。按 SOP §5 本单不跑 `--full` / `--with-cli`，由主控 PREFLIGHT 代跑。
3. **新种子 `fuzz`**：从本批次 `fuzz_seeds.json` 号段取未用种子并登记（`phase: "IMPLEMENTING"`）；`node tools/fuzz.ts --n 3000 --seed <新种子> --show 0` 默认档一次、`--gc-audit=stress` 一次，健全性缺陷 0、`auditDefects` 0。`node tools/ref_exec.ts --gc-audit=stress` `auditDefects` 0。
4. **撤回变异（导出副本上做，每刀必红，记输出行）**：
   - **V1**：存活出边 `rc--` 两次（或续做时重复 `release`）。
   - **V2**：W 内边也 `rc--`。
   - **V3**：拆边前不失效弱项。
   - **V4**：拆边遍开始时就置 `DEAD`（违反 `G-48`）。
   - **V5**：结束时不清 `MARKED`。
   - **V6**：`inFinalizer` 期间也触发收集。
   - **V7**：跳过某对象的原生 teardown（钩子不运行）。
5. **耗时**：起点与本单全量 `regress` 墙钟、`E18` / `E20` 分项，同机各测一次写进日志。
6. **防线回填**：第 0 步防线清单逐号填 `文件:行号`。
7. **台账**：`G-48` 已回填、待独立验收；修法性质汇总与 `patch_census` 增量写进日志。
8. `node tools/preflight.ts --task T-20261201-s2-7-1-fallback-trace --base origin/develop` 退出码 `0`。
9. **闭环**：任务日志含第 0 步设计卡、`## 需留意事项（告知）`（特别写明留给 `S2.7-2` 的驱动原语签名与续点游标结构）、`## 流程摩擦`；交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **单一引擎**：`git grep` 确认只有一处标记遍历、一处拆边遍历。
- **`G-48`**：两卷措辞一致，且实现确实是两遍加提交时置 `DEAD`；独立探针在拆边遍中途观察 W 对象的 `DEAD` 位。
- **计数**：独立构造“环指向存活对象且存活对象另有引用”的探针，核对收集后的 `rc` 与析构次数；构造拆边中途注入故障的探针，确认不重复 `release`。
- **零变化**：现有期望零改动、计数不变；新种子 `fuzz` 两档无新缺陷。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261201-s2-7-1-fallback-trace` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---
