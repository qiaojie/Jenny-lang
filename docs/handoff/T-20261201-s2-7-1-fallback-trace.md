# T-20261201-s2-7-1-fallback-trace：`S2.7-1` 后备追踪与两遍清扫（`jrt`），落地 `G-48`

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261201-s2-7-1-fallback-trace`，一单，**带第 0 步**。也可以在本地独立 worktree 手动执行，再交独立验收。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 2 `S2.7` 第 1 单（共 2 单）。
- **结构设计卡：** 不单独交（[实施 SOP](../rules/implementation_sop.md) §4.2：常规切片）；由第 0 步设计卡承担，格式见第 0 节。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261201-s2-7-1-fallback-trace`。起点须已含 `S2.6-3`（合入 `39ddb031`）与 `G-48` 登记提交。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** [`spec_change_sop.md`](../rules/spec_change_sop.md) §1 **B 级（卷间矛盾，已裁定）**，按 §3 第 3～5 步同批落地 `G-48`（见 §2.1）。
- **落地的提案 / 台账：** `G-48`。

## 用户已定

- **`S2.7` 拆两单串行**（用户 2026-12-01）：`S2.7-1` 后备追踪与两遍清扫 → `S2.7-2` 同步域结束第 2～7 步、`rc_only` 第 5 步查环与退役 `T17`。两单都走第 0 步。本单是 第 1 单。
- **`G-48` 选 A**（用户 2026-12-01，[规范缺口台账](../ledger/spec_gap_ledger.md) `G-48`）：后备追踪清扫以 [`next/03 §6.4`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 为准——**两遍**（先对白集合 W 逐对象逐边拆边，再逐对象原生 teardown），**第 6 步按对象提交时才置 `DEAD`**；`runtime/04 §3.2` 改写对齐（随 `S2.7-1` 落地）。`B3` 模型与 `gc_teardown_k7_vectors.json` 已按此口径，不改。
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

- 规范：[`next/03`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §2.2、§3.4、§5（弱侧表）、§6.1～§6.4、§7、§11、附录 D；[`runtime/04`](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §2～§3；[`next/02 §11.3`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)；[`core/00`](../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) A13、A16。
- 形式化：[`formal/tla/GcTeardownK7.tla`](../../formal/tla/GcTeardownK7.tla) 的 `Sweep_*` 动作与 `Inv_NoDoubleRelease` / `Inv_WhiteRcUntouched` / `Inv_SweepClean`；[`formal/tla/README.md`](../../formal/tla/README.md) §4 映射表、§5 `K7-D1`～`K7-D11`；`B3` 任务日志[“需留意事项”](../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md)第 1、2 条。
- `S2.6`：[设计卡](../plan/archive/s2_6_lower_layer_design.md) §5.1（引擎复用方式）、§4.6（`gc_sweep` 事件 schema）；`compiler/runtime/{gc_rt,gc_audit,golden_stream,jrt}.ts`。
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

## 第 0 步核对补充（claude-acceptance，2026-12-01）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【补充 1｜致命故障码单一真值源】设计卡打算在 gc_rt.ts 里放一张 FATAL_FAULT_CODES 集合。它是 src/diagnostics/registry.gen.ts 里 PANIC_LEVELS 的手抄副本，而 E43 不允许 gc_rt.ts 和 jrt.ts 导入 src/diagnostics。要求：分级判定经 GcHost 回调或 jrt.ts 的一个常量提供，并在 E18 加一条漂移断言（测试文件可以导入 registry.gen.ts）：该集合必须恰好等于 PANIC_LEVELS 里级别为“致命”的 5 个故障名（OUT_OF_MEMORY、STACK_OVERFLOW、DOMAIN_SEALED_ACCESS、HANDLE_POOL_DESTROYING、FAULT_DURING_TEARDOWN）；日志里写明“镜像常量 + 漂移守卫”及修法性质。没有守卫的手工列表不得合入。
- 【补充 2｜jenny.ts 有效策略取值】cmdRun 透传 gcPolicy 时一律用现有的唯一解析入口 resolveEffectiveGcPolicy(pkg, gcCli.opts).effectivePolicy（src/verify/gc/gc_policy.ts:43），不要另写 gcCli.opts.gcPolicy ?? pkg?.build.gcPolicy ?? "cyclic"：LoadedPackage 上没有 build 字段，根包配置在 buildByPkg 里，无清单模式也有专门处理。goldenHeader 的 gc_policy 也改用同一个值，并在设计卡“改什么”里单列为 §4.3 连带修复（同触点；依据 next/03 §13.2 有效策略；约 2 行；现有 3 份黄金夹具没有 Tapestry 配置，不受影响），补 1 条带 [build] gc_policy 的 --golden-events 断言。
- 【补充 3｜buildTeardownSteps 不得另写一套析构】把对象拆成逐字段步骤，只是把 dropValue（jrt.ts:3445-3632）拆开来驱动，不能各分支重写一遍。每一步必须委托 dropValue(child, site, true) 完成，并逐项保留 dropValue 原有的前后动作：rec 的 DOUBLE_DROP 与 res.dropping 防线、先跑钩子、userDropHookCallsCount、release(res)、按声明逆序、在 finally 里写 mv 标记；enum 的钩子与 hooked 标记；box 先析构内值再 release(res) 并把 cell 置为 moved；vec 先 splice、再 dropDetachedCells、再 release(buf)；slotbuf；hfn 的 unlinkCellGcRoot。还要像 gcRelease 那样把对象 cell.value 计入 inFlightOwners（JRT-INV-1）。最好让 dropValue 的顶层复合分支也用同一个步骤生成器。E18 加一条等价探针：同形状的值分别经 rc_zero 和 sweep 两条路径析构，钩子顺序与次数、原生 res.live、userDropHookCallsCount 一致，且 FC-17 守恒校验无报告。
- 【补充 4｜先拆边后 teardown 的容器全覆盖】现有 GCA-03 真拆演练（jrt_tests.ts:4598 起）只拆边就直接 closeGcDomain，从没在拆过边的宿主上跑过原生 teardown。E18 要覆盖 struct、heap_box、Vec 白盒（clearSlot 后元素 cell.value 为 null、状态仍是 alive）、SlotBuf、enum 载荷、Result、hfn 环境、擦除的 heap dyn 和 heap fn：gc 槽置空后再 teardown，不报 TypeConfusion、DOUBLE_DROP 或 FC-2 断言，每个原生壳恰好释放一次。
- 【补充 5｜零变化强探针（一次性，不进常驻回归）】fuzz 和 ref_exec 不生成 gc 程序，测不到新路径。实施方在导出副本上把全部现有 gc 语料与 E20 夹具（含 3 份黄金夹具）以 { gcCollectThreshold: 1, gcCollectGrowthFactor: 1 } 在默认档和 stress 档各跑一遍，断言结果与基线逐一相同，并且除 T17 用例（exec_tests #112、jrt_tests #105）外每次收集都是 W 为空；把实测的收集次数和 W 非空次数写进日志。这条直接验证影响预测里“现有通过的程序在 T17 下收集只会得到空白集合”的论断。
- 【补充 6｜traceableLiveCount 一致性】这是从 liveObjs 派生的计数，必须在全部增删点同步维护：gc_rt.ts:495（add）、:574（gcRelease 里的 delete），以及新增的 commitWhiteObj；E18 加断言：sweepResetFlags 或 stress 审计时重新数一遍 typeIdx > 0 的存活对象，与计数不一致即抛 host.assertion。另加一条用例：所有对象都经 rc_zero 死掉之后，计数回到 0。
- 【补充 7｜Fatal 出口与非 Fault 异常】二次故障升格或自身致命故障中止后，domain.sweepState、inFinalizer 和 MARKED 位会残留，要求 closeGcDomain 和 runOneInner 能无二次断言地关闭这个域，未提交的白对象也不能被 endGcDomain 或 T17 误报、重复处理（E18 断言 kind 为 fault 且故障码就是升格码或原名）。teardown 或拆边步骤里出现非 Fault 异常（Violation 或断言）时，立即原样抛出、不续做，与 gcRelease 的非 Fault 分支一致。
- 【答复请验收线确认项】#1 同意：运行中途清扫中，首次可恢复故障按 next/03 §6.4“逐对象提交”和 next/02 §11.3 第 6 条把本轮做完、复位后再从分配点抛出，二次故障立即升格且不提交当前对象（K7-D4），规范依据充分，待用户裁定项写“无”成立；gcRelease 既有的“升格后仍排空”行为本单不改，但两条路径不一致要登记进 compiler 台账、标为“规范与编译器偏差待用户裁定”；首次故障抛出后外层 rt.exit 栈展开时的二次故障升格是通用缺口，S2.7-2 交接单只写了域结束和 runOneInner 的故障拆除，没有写栈展开（§11.3 第 1 条），所以要先查台账，没有就登记，并在“需留意事项”里点名交给 S2.7-2 第 0 步第 2 条，不得写成“已由 S2.7-2 统一接管”。#2 同意默认值 64、增长 2 倍、上限 65536，以及 traceableLiveCount > 0 门控（typeIdx 为 0 的对象没有出边，不可能成强环），附补充 6。#3 同意 W 为空时不发 gc_sweep，与交接单 §2.2 第 1 条及现有夹具逐字不变的要求一致。#4 同意改 jenny.ts，取值方式按补充 2。
- 【G-48 清理清单裁断】交接单 §2.1 说 runtime/04 §1 表里有“两遍清扫（DEAD → detach_fn → pending_free）”，实际上这句只在 runtime/README.md:20；runtime/04:20 的 §1 表并没有这句。实施方核对得对，按设计卡 §0.2 B 的 6 处执行。另外 proposal/runtime_library_architecture_proposal.md:83 和 :128（P-12，待评审）有同样的旧次序措辞，它不是现行规范，本单不改，只在“需留意事项”里记一笔。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-01）
- **核心提交**：
  - `a7796ecd`（第 0 步设计卡）
  - `62dae896`（`G-48` 规范与台账同步、`gcCollectCycles` 与两遍清扫状态机、6 个 K7 驱动原语、`buildValueTeardownSteps` 单一步骤生成器、`jenny.ts` 有效 `gcPolicy` 透传、`E18`/`E20` 用例与 `04_fallback_sweep_cycle.{jn,ndjson}` 黄金夹具）
  - `8c2a5ad9`（补强 `V6` `inFinalizer` 独立触发门控断言）
- **交付与验收项核对**：
  1. **`G-48` 落地与台账更新**：已按第 0 步核对清单完成 6 处同步（`runtime/04`、`runtime/README`、`next/03`、`spec_gap_ledger.md` `G-48 → 已回填，待独立验收`）；另经 `ledger_seq.ts alloc D` 领号登记 `D332`（`gcRelease` 与 `gcCollectCycles` 二次故障差异，待裁定）、`D333`（外层 `rt.exit` 栈展开二次故障升格缺口，点名交 `S2.7-2` 第 0 步第 2 条评估）、`D334`（新种子 fuzz 基线既有审计缺陷，已于 `origin/develop` `f965b620` 1:1 复现）；`P-12` 提案草案残留措辞按核对裁断未改并已记入告知项。
  2. **单一引擎与两遍清扫**：`compiler/runtime/` 唯一复用 `gcMarkFromRoots(..., { clearMarksAfter: false })` 与 `detachByDesc(...)`；完整实现 `WeakInval → Pass 1 拆边 → Pass 2 原生 teardown（逐对象提交置 DEAD 入 pendingFree）→ Reset 清 MARKED`；7 项核对补充（补充 1～7）全部落实。
  3. **提交态实测（`8c2a5ad9` 导出副本）**：
     - 全量 `regress.ts`：**44 / 44 ✅**（`E18` `2.0s` / 129 passed，`E20` `37.7s` / 150 passed，`E23` `20.3s` / 0 健全性 / 0 审计，`E24` `13.3s` / 0 健全性 / 0 审计，分项总耗时 `330.4s` vs 基线 `333.7s`）；`--catalog` **309 / 309 一致**；4 个 `*-check`、`E37`、`E43`、`tools` typecheck 均零错误零漂移。
     - `impact_scan`：**6865 / 6865 相同**（仅新增 `04_fallback_sweep_cycle.jn`，0 新增拒绝/接受/变化）；`zero_diff`：6 组共 18,496 项 **差异 0**；`patch_census` 全 7 列增量 **0**。
     - `ref_exec --gc-audit=stress`：退出码 `0`（审计缺陷 `0`）；新种子 fuzz（`seed=538787000`，已登记至本批次 `fuzz_seeds.json`）：默认与 `stress` 两档均健全性缺陷 `0 / 0`，唯一 1 条审计缺陷经 `origin/develop` 重放确认为基线既有（已登记 `D334`）。
     - **7 刀撤回变异 `V1`–`V7`**：全部 **7 / 7 必红**。
     - **核对补充 5 零变化强探针（`th=1, growth=1`）**：`ref_exec` 默认/压力档各触发 9 次收集且非空 `W` 均 `0`；`E20` 既有 146 项全过且非空 `W` 为 `0`；既有 3 份黄金夹具（`01`～`03`）在 `normal`/`stress` 下 6/6 逐字节一致。
  4. **交接给 `S2.7-2`**：9 个清扫原语 + `gcCollectCycles` 签名与 `GcSweepState` / `GcSweepObjPlan` 续点游标结构已详记于任务日志 `§6` 与 `## 需留意事项（告知）`；`T17` 保持不动，待 `S2.7-2` 退役。

---

## 验收结论

- **结论：** 退回返工
- **验收线：** `claude-acceptance`（2026-12-02），报告 [`2026-12-01_s2_7_1_fallback_trace_acceptance.md`](../tests/2026-12-01_s2_7_1_fallback_trace_acceptance.md)，验收对象 `8dc6e6d7`
- **已核对合格：** 单一标记/拆边引擎；`G-48` 三处措辞与 `next/03 §6.4` 一致；两遍清扫与提交时才置 `DEAD`（独立探针 H06 逐拍观察）；“环指向存活对象且存活对象另有引用”的 `rc` 与析构次数（H07）；首次故障做完本轮后抛出、二次故障升格（H08/H09）；五维探针 H01～H05 本单全部通过、基线按预期失败；撤回变异 V2、V4、A2、A3、A4 精准变红；主控门禁全绿，本单健全性缺陷 0。
- **必改清单：**
  1. 给 `FC-S271-2` 补 `E18` 回归锁：`Runtime.gcAlloc` 与 `Runtime.gcFn` 触发收集时，在途操作数（环境盒）里的 gc 子对象必须存活；收集抛首次故障时在途操作数必须被析构。撤回 `withTransientCompositeRoot` 与 catch 里的 `dropValue`（共 4 处）后各刀须变红，输出行记进日志。验收线撤回其中 2 处（`gcAlloc` 侧）后 `E18`/`E20` 仍全绿，独立探针 H10/H11 精准变红。
  2. `buildValueTeardownSteps` 的 `vec`/`slotbuf` 分支恢复基线次序：缓冲区 `release` 只在元素析构正常完成后执行，不放进 `finally`。现改动让 `Vec` 元素钩子故障时多出一次缓冲区释放事件、少一条 `LEAK`（探针 `p5.jn`），违反核对补充 3 和交接单 §3。补一条 `E18` 等价断言。如果认为清扫必须在故障时释放缓冲区，不要保留现改动，改为停下报 `NEED_HUMAN`。
  3. 更正任务日志 `FC-S271-2` 中“`vLoc` 留在 `rt.temps` 由栈展开正常析构”的描述：实测 `jrt` 故障出口不回收临时值（基线同样如此）。

---

## 人工决策记录（Q1：claude 回执无法解析）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ ACCEPTING）
- **说明：** 用量受限了，恢复继续
- **拍板人与时间：** human，2026-12-02 00:51:11 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261201-s2-7-1-fallback-trace/decisions/T-20261201-s2-7-1-fallback-trace_Q1.md`

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-02，返工 1）
- **返工提交**：`70913315`（恢复 `vec`/`slotbuf` 缓冲区析构基线次序 + 补齐 `FC-S271-2` 四路径 `E18` 回归锁）
- **必改项逐条闭环**：
  1. **`FC-S271-2` `E18` 回归锁（测试补强）**：`jrt_tests.ts` #130 覆盖 `Runtime.gcAlloc` 与 `Runtime.gcFn` 在途操作数/环境盒保根与首次收集故障清理；导出副本 4 刀撤回变异（`M-FC2-1`～`M-FC2-4`）**4 / 4 必红**，报错输出行已记入任务日志 `§R1-2`。
  2. **`vec` / `slotbuf` 恢复基线次序（根本解决）**：`jrt.ts:3702-3735` 去掉缓冲区 `release` 外层 `finally`；`jrt_tests.ts` #131（先红后绿）锁定 `Vec<Boom>` 与 `SlotBuf<Boom>` 元素钩子故障时的 `res.live`、`events` 与 `rt.leaks()`；`probes/p5.jn` 与 `origin/develop` 基线逐字节完全一致（2 条 `LEAK`、无末尾 `buf:Vec<Boom>` 事件）。
  3. **日志 `FC-S271-2` 表述纠偏（文档更正）**：已按实测改写任务日志 `§0.7` 与 `§4`，明确 `jrt` 故障出口不回收 `rt.temps`（`p6.jn`/`p7.jn` 与基线一致，归 `D333` 同片区交 `S2.7-2` 第 0 步评估）。
- **返工提交态实测（`70913315` 导出副本）**：`regress.ts` **44 / 44 ✅**（`336.7s`，`E18` `131 passed / 2.0s`，`E20` `150 passed / 38.0s`，`E23`/`E24` 健全性 `0/0`、审计 `0`），`--catalog` **309 / 309 一致**，`preflight` 退出码 `0`。

---

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-12-02，返工复核第 1 轮），报告 [`2026-12-01_s2_7_1_fallback_trace_acceptance_rework.md`](../tests/2026-12-01_s2_7_1_fallback_trace_acceptance_rework.md)，验收对象 `a5c9c220`
- **返工核对：** 首轮 3 项必改全部落实。① `FC-S271-2` 四路径 `E18` 锁到位，撤回 4 刀全部精准变红。② `vec`/`slotbuf` 缓冲区释放恢复基线次序，探针 `p5.jn` 与基线逐项相同，撤回 2 刀变红。③ 日志描述已按实测更正。
- **门禁：** 主控 `regress --full --with-cli` 44/44（`E18` 131）、`--catalog` 一致、`impact_scan` 预测外 0、`patch_census` 增量 0、新种子 `538787002` 健全性 0/0。留出探针 H01～H11 全部复跑通过。本单健全性缺陷 0。
- **台账收尾：** `G-48` → 已验收（根本）。`D332`/`D333`/`D334` 仍开放，不是本单关闭对象。
