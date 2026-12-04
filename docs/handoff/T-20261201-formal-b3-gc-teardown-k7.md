# T-20261201-formal-b3-gc-teardown-k7：`S2.7` 形式化先行——`GcTeardownK7.tla` 域结束协议故障恢复模型、撤回变异与向量导出（B3）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261201-formal-b3-gc-teardown-k7`，单任务。执行机须有 TLC：静态二进制 `tlc`，或 `java` + `tla2tools.jar`（`bash tools/setup_tla.sh` 可一键安装）。缺工具时 `formal_check.ts` 失败关闭。也可在本地独立 worktree 手动执行，再交独立验收。
- **所属设计：** [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)：
  - §3.2：TLA+ → `jrt` 向量桥的三项约束（轨迹选取、动作映射、公开观测量）。
  - §5：`GcTeardownK7.tla` 行。
  - §6：阶段 B 切片 **`B3`**。
  - §7：**Q3** 拍板结论。
  - 附录 A：**M6**。
- **服务目标：** 按 2026-11-27 拍板，`B3` 须**在 `S2.7`（后备追踪、同步域结束与 `rc_only`，退役 `T17`）开工前落地**。`S2.7` 的设计卡要引用本单的不变量清单作为域结束实现的核对单；导出的 `gc_teardown_k7_vectors.json` 由 `S2.7` 实施单写进 `tests/runtime/`（`E18`）回放。
- **与 `S2.6` 并行：** 本单只碰 `formal/` 与形式化文档，和 `S2.6` 各实施单零文件重叠，可同时开跑。
- **分支和起点：** 从最新 `origin/develop`（或本地最新 `develop`）创建 `orch/T-20261201-formal-b3-gc-teardown-k7`（手动模式可用 `T-20261201-formal-b3-gc-teardown-k7`）。
- **工作位置：** 独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §2。设计文档要求本单“第 0 步先定故障注入动作映射表”。
- **规范变更级别：** 不改现行规范。建模中发现 next/03 §12、next/05 §2.2.1、runtime/04 有空白、含糊或互相矛盾时，按以下方式处理，不得自行择一：
  - 登记 `G-xx`；
  - 按[形式化协同设计](../design/tools/formal_pipeline_integration_design.md) §3.3 第 3 类停单（`NEED_HUMAN`），请用户裁定。
- **结构设计卡：** 需要（第 0 步交，见 §2）。
- **落地的提案：** 无。

## 1. 必读规范与对标条款

- [next/03 §12 域结束协议](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)（单一出处）：
  - **三层续点**：阶段 → 工作项 → 字段展开。
  - **首次可恢复级故障**：完成当前项后继续其余项。已完成的不重做，未完成的不跳过。
  - **再次故障**：升格为致命级 `FAULT_DURING_TEARDOWN`。未完成的项按确定规则保留并记录诊断，不宣称已全部清理。
  - **第 3、4、6、7 步不运行用户代码。**
  - **v0.2 单线程触发点**（`W2-1`）：每个 `test` 用例独立建、销毁一个 `JnGcHeapDomain`。
  - **第 2.1 步句柄表**：`Destroying → Drained`，工作集含 `Deferred`，guard 归还只减计数、不触发析构，级联目标已处理就静默忽略，每个表项至多析构一次，表头保留到第 7 步。
  - **第 2.2 步封闭前后备追踪**：只在 `cyclic` 下执行，`rc_only` 跳过。
  - **第 2.3 步 `@tls static`**：逆初始化序、先封闭再析构。
  - **第 3 步**：撤销根，保留防御分支保留表的复合根。
  - **第 4 步**：封闭域入口。
  - **第 5 步最终清扫**：`cyclic` 冻结 W、拆边、teardown；`rc_only` Debug 报 `GC_CYCLE_LEAK_DETECTED` 后拆边；`rc_only` Release 为空操作。
  - **第 6 步**：排空。
  - **第 7 步**：清空元数据。
- next/03 §6.2～§6.4（后备追踪、冻结 W、拆边时“指向存活对象恰好 `rc--` 一次”）。
- next/03 §13.4、§13.5（`rc_only` Debug / Release 的第 5 步分流）。
- [next/05 §2.2.1](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) 句柄表销毁期协议第 1～6 条（两阶段 `Drained`、此后句柄操作得 `HandleError.Invalid`），以及同节“`gc ↔ handle(own)` 跨界强环的域结束兜底”。
- [runtime/04](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3（`cyclic` 模式清扫与域结束 2.1 / 2.2）。
- [next/02 §11.3](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 第 4、7 步（拆除中再次故障升格；正常结束转故障拆除）。
- [35 号 A13-R 表](../design/specs/tests/35_k0_axiom_examples.md)：本单向量要对齐 `M5` 的 8 条，即 `A13-R2`、`R3`、`R5`、`R6`、`R7`、`R9`、`R10`、`R11`。
  - `R1`、`R4`、`R8`、`R12`、`R13` 属 `M6`（纤程 / `FiberLocal` / `@tls` 钩子内句柄操作）。本单不必导出这几条的向量，但模型若覆盖到相关步骤，不得与其期望矛盾。
- **先例：**
  - [`B1` 交接单](./T-20261127-formal-b1-gc-rc-guard.md) 及其[验收报告](../tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md)；
  - 现有 `formal/tla/GcRcGuard.tla`、`formal/tla/mutations.json`、`formal/tla/export_traces.ts`、`formal/tla/README.md`；
  - [`formal/README.md`](../../formal/README.md)（`X6` 红线、派生向量禁止手改）。

## 2. 第 0 步（`STEP0_IMPL`）要交的东西

设计卡写进任务日志 `docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md`，包含：

1. **规范条款 → TLA+ 状态与动作逐条映射表：**
   - **小世界常量：** 句柄表项数（含 `Deferred` 项）、`gc` 对象数（足以构成一个纯 `gc` 环和一个跨界强环）、`@tls` 项数、钩子数、故障注入预算（0 / 1 / 2 次）、`gc_policy ∈ {cyclic, rc_only_debug, rc_only_release}`，并预估可达状态空间量级。
   - **状态：** 当前阶段、工作项游标、字段展开游标（三层续点）、各表项状态（未处理 / 析构中 / 已释放）、对象 `DEAD` 与 `MARKED` 位、`in_finalizer`、故障计数与是否已升格、诊断输出序列、防御保留表标志。
   - **原子动作全集：** 每一步各自的推进动作；在运行用户代码的点（第 2.1、2.2、2.3、5 步的钩子）注入一次可恢复故障 `InjectHookErr`；从续点恢复；二次故障升格；guard 归还（`Destroying` 期间只减计数）；钩子内级联 `handle(own)` 析构。
   - **建模边界：** 第 1 步（纤程终止）与 `M6` 范围（`FiberLocal`、`@tls` 钩子内句柄操作）写明“不建模”或“只抽象成一个原子步”，并给出理由。
2. **安全不变量与活性清单**（名字可调，含义须覆盖）：
   - `Inv_NoDoubleDestroy`：每个表项 / 对象至多析构一次，无二次 `gen++`（A13-R7）。
   - `Inv_NoRedo`：已完成的项不重做；`Inv_NoSkip`：首次故障后未完成的项不跳过（A13-R2、R5）。
   - `Inv_WorkSetMonotone`：工作集单调收缩（A13-R7）。
   - `Inv_SecondFaultFatal`：第二次可恢复故障必然升格 `FAULT_DURING_TEARDOWN`，此后不再宣称全量回收（A13-R6）。
   - `Inv_NoDoubleRelease`：拆边时已清的边不重复 `release`，拆了一半的对象不可观察（A13-R9）。
   - `Inv_SweepClean`：第 5 步结束时 `MARKED == 0`、`in_finalizer` 已恢复、W 全为 `DEAD`（A13-R10）。
   - `Inv_DrainedSafe`：`Drained` 之后句柄操作只得 `Invalid`，不访问已释放存储。
   - `Inv_NoUserCodeInSteps3467`。
   - `Inv_RetainedTable`：有防御保留表时报诊断且元数据保持有效，无保留时释放（A13-R11）。
   - **`rc_only` 分流：** Debug 跳过 2.2、第 5 步对残余强环报 `GC_CYCLE_LEAK_DETECTED` 后拆边；Release 第 5 步空操作。
   - **活性（可选，TLC 能跑就跑）：** 无故障或只有一次故障时，最终到达第 7 步完成态。
3. **核对一处已知措辞差异：** next/03 §6.4 把“置 `DEAD`”写在清扫第 6 步，runtime/04 §3.2 写在清扫第 1 阶段，与弱项失效同批。这是 `S2.6` 设计卡验收时登记的告知项。
   - 判断这一差异对本模型的不变量（尤其 `Inv_SweepClean`、`Inv_NoDoubleRelease`）有没有可观察的影响。
   - 无影响时写明理由；有影响时列入 `## 待用户裁定项` 并停单。
4. **撤回变异清单**（目标约 4 刀，待实测；每刀写清预期违反的不变量），至少包括：
   - 恢复时不保存游标、从阶段起点重做 → `Inv_NoRedo` / `Inv_NoDoubleDestroy`；
   - `Destroying` 期间 guard 归还仍触发析构 → `Inv_NoDoubleDestroy`；
   - 二次故障不升格、继续按可恢复处理 → `Inv_SecondFaultFatal`；
   - 工作集漏掉 `Deferred` 表项 → 表项未处理即进入 `Drained` 或泄漏不变量；
   - `rc_only` 下不跳过 2.2，或第 5 步不报 `GC_CYCLE_LEAK_DETECTED` → `rc_only` 分流不变量。
5. **轨迹选取与 `jrt` 对接契约**（落实设计 §3.2 与附录 A M6）：
   - `formal/vectors/gc_teardown_k7_vectors.json` 的确定性 Schema，只含公开可观测量：动作序列与参数（含故障注入点）、每步的预期结果或故障码、最终的诊断序列、表项与对象的终态可观测位、句柄操作返回值。不耦合 `jrt` 私有字段名。
   - 轨迹清单：`A13-R2`、`R3`、`R5`、`R6`、`R7`、`R9`、`R10`、`R11` 每条至少一条轨迹，再加无故障基线和 `rc_only` Debug / Release 各一条。总数目标 12～25 条，待实测。
   - 抽象动作 → `jrt` 驱动原语的一一映射表（设计 §3.2 第 2 条，驱动器中禁止二次推断）。
6. **工具接线方案：** 在 `formal/tla/mutations.json` 的 `models`、`auxiliary`、`vectorExports` 里怎样登记新模型、新变异和新向量；导出脚本是扩展 `export_traces.ts` 还是新建。不论哪种方案，`gc_rc_guard_traces.json` 都必须逐字节不变。
7. **`impact-predict` 代码块**（编译器诊断零变化）、**`## 待用户裁定项`**（无则写“无”；非空则必须报 `NEED_HUMAN`），以及可选的 **`## 请验收线确认项`**。

## 3. 要做什么

1. **TLA+ 模型：**
   - 新建 `formal/tla/GcTeardownK7.tla` 与 `GcTeardownK7.cfg`，规模目标约 160～300 行（待实测）。
   - 需要诱捕轨迹时另建 `GcTeardownK7Trace.tla` / `.cfg`，登记为 `auxiliary`，不作基准全状态运行。
   - 基准模型 TLC 穷举：0 不变量违例、0 意外死锁。
2. **撤回变异：** 第 0 步清单中的每刀以声明式文本替换登记进 `formal/tla/mutations.json`，由 `formal_check.ts` 的 `X6` 逐刀运行。要求 100% 杀伤，每刀都报出预期不变量。不写 `.py` 脚本。
3. **向量导出：**
   - 生成 `formal/vectors/gc_teardown_k7_vectors.json`，在 `vectorExports` 登记。
   - 运行 `node tools/formal_check.ts sync --mode tla` 生成，与模型源同批暂存提交。单独暂存向量会被 `pre-commit` 拒绝。
   - 输出不含时间戳、耗时或绝对路径。
4. **文档：** `formal/tla/README.md` 补充以下内容：
   - 新模型的运行命令；
   - 实测状态数、直径与耗时；
   - 变异杀伤表；
   - **供 `S2.7` 设计卡逐条核对的“域结束协议必做防线清单”**，按 A13-R 编号对照。
   
   `formal/README.md` 补上新模型与新向量的说明。
5. **任务日志与交接汇总：** 写清最终的不变量清单、与设计文档 §5 原描述的差异，以及 `S2.7` 可直接引用的“A13-R 条目 ↔ 不变量 ↔ 向量轨迹编号”对照表。

## 不做什么

- 不改 `compiler/`，含 `compiler/tests/runtime/`：向量的 `jrt` 回放由 `S2.7` 实施单写。
- 不改现行规范、真值源、`docs/ledger/compiler.md`。
- 不改 `formal/tla/GcRcGuard*.tla` / `.cfg` 与 `formal/JennyCore/`。`mutations.json`、`export_traces.ts` 只做追加式修改，`B1` 的变异与向量保持不变。
- 不改 `tools/`。如果 `formal_check.ts` 的 `X6` 处理第二个模型时有缺陷，先停下报 `NEED_HUMAN`，说明缺陷与建议改法，不顺手改工具。
- 不建模纤程终止与 `M6` 条目，范围见 §1。不重做 `B1` / `B2` 已覆盖的计数守恒、`KA` / `KB`、审计判据。
- 不把 `tla2tools.jar`、`tlc` 二进制或 TLC 的 `states/` 目录提交进仓库。

## 需要停下来问（`NEED_HUMAN`）

- 第 0 步第 3 条的 `DEAD` 时机差异对模型有可观察影响。
- next/03 §12、next/05 §2.2.1、runtime/04 在续点粒度、表项析构次序、保留表处理或 `rc_only` 分流上互相矛盾，或规范没有写明而模型必须二选一。
- 基准模型在现行规范口径下 TLC 报出不变量违例：这正是形式化先行要抓的协议漏洞。登记 `G-xx` 后停单，不得改模型去迁就。

## 完成标准

1. **形式化红线：**
   - `node tools/formal_check.ts check --mode tla` 的 `X6` PASS：两个模型的基准穷举都无违例，全部撤回变异 100% 杀伤；`gc_rc_guard_traces.json` 与 `gc_teardown_k7_vectors.json` 都零漂移。
   - 日志如实记录提交态实测的 distinct states、直径、耗时、每刀变异的反例步数，以及向量的字节数和轨迹条数。
2. **对齐：** `M5` 的 8 条 A13-R 都有对应轨迹；对照表无遗漏。
3. **回归：** 四个 `*-check` 与 `cd compiler && node tools/regress.ts`、`--catalog` 全绿（`E42` 只比对 `f1_predicates.json`，应不受影响）。`node tools/preflight.ts --task T-20261201-formal-b3-gc-teardown-k7 --base origin/develop` 退出码 `0`（手动模式用 `--base develop`），第 9 项按 `tla` 触发并 PASS。
4. **工具链真实入口：** 经 `tools/githooks` 壳脚本做一次真实 `git commit`：只暂存新向量时被拒绝，与模型源同批暂存时通过。
5. **闭环：** 补全任务日志，含 `## 需留意事项（告知）` 与 `## 流程摩擦`。在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **规约忠实度：** 逐条对照 next/03 §12 第 2～7 步、next/05 §2.2.1 与模型动作。重点看以下五处：
  - 三层续点是否真的做到“完成当前项再继续”，而不是“跳过当前项”；
  - `Deferred` 是否在工作集里；
  - `Destroying` 期间 guard 归还是否只减计数；
  - 第 3、4、6、7 步是否不可能注入用户钩子故障；
  - `rc_only` 的 Debug / Release 分流是否与 §13.4、§13.5 一致。
- **非平凡性：** 不变量是否只是在复述动作的守卫条件。在导出副本上独立再做至少 2 刀变异，确认相应不变量变红。
- **向量：**
  - 是否与导出脚本的输出逐字节一致；
  - 是否只含公开可观测量；
  - 每条 `M5` 条目的期望是否与 35 号 A13-R 表一致；
  - `B1` 向量是否逐字节不变。
- **DEAD 时机差异：** 第 0 步的判断是否成立。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261201-formal-b3-gc-teardown-k7` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-30）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：DEAD 时机】“对不变量无影响”成立，但对向量有影响：§0.7.1 Schema 在每步 expectObserve 与 Fatal 轨迹（K7-V05/V06）finalExpect 都导出了 gcDead。若 jrt 按 runtime/04 §3.2 在第 1 阶段统一置 DEAD，清扫中途各步和二次故障终态的 gcDead 会和模型不一致，等于逼 S2.7 二选一。要求：逐步观测改用 next/03 §6.4“逐对象提交”口径，即 gcTeardownCounts，或改名为 gcCommitted（已入 pendingFree）；gcDead 只在两种读法一致的点断言，也就是非 Fatal 路径离开清扫后（A13-R10 检查点），清扫中途和 Fatal 终态不断言未提交 W 对象的 DEAD 位。§0.5 的结论要按此修订。
- 【确认项 2 答复】确认变异 ID 用 K7-M1～K7-M6，第 5 项 rc_only 拆成“跳过 2.2”和“Debug 第 5 步报 GC_CYCLE_LEAK_DETECTED”两刀（tools/formal_check.ts:630 要求变异 ID 全文件唯一，已核实）。
- 【确认项 3 答复】确认新建独立的 export_teardown_vectors.ts、不改 export_traces.ts。活性 Prop_EventuallyTerminates 可选：保留时须记录带与不带 PROPERTY 的实测耗时对比；所有变异的 expectInvariant 只能绑定 INVARIANT，因为 formal_check.ts:977 只匹配“Invariant … is violated”。
- 【Deferred 初态可达性】standard 拓扑把 h2 设成 Deferred 且 borrow=0 进入 Destroying，这和 next/05 §2.2 第 3 条冲突：Destroying 之前最后一个 guard 归还时会当场析构，所以不会剩下 borrow=0 的 Deferred。它也和 next/03 §12 K3-T1 冲突。要求二选一：standard 下 h2 改为 Live；或者保留，但在 initTopo 与向量里明确标成“防御/运行时缺陷注入初态”，基线 K7-V01 不得用这个初态充当“合法正常结束”。K7-M4 的杀伤靠 deferred_guard 拓扑也能达成（guard 在 Destroying 期间归还后，h2 是 Deferred 且 borrow=0，仍须由工作集析构），改完须实测确认仍被杀。建议（非强制）：补一种合法场景，即 h1 钩子内对未处理的 h3 调 get() 再归还，对应 next/05 §2.2.1 第 2 条括注和第 5 条，用来覆盖 Destroying 期间 guard 归还只减计数。
- 【不变量非空转】① Inv_WorkSetMonotone：history 变量 hWorkSetMaxSize 必须记录前一状态的工作集大小（hWorkSetMaxSize' = Cardinality(hWorkSet)），不能与 hWorkSet' 同步取新值，否则恒真。② Inv_NoUserCodeInSteps3467：userCodeRan 应由本步钩子计数（fieldExec、teardowns、tls destroys 等）是否增长推出，不能在第 3、4、6、7 步动作里直接写死 FALSE，否则只是复述守卫。③ Inv_DrainedSafe：UAF_BUG 必须有真实产生路径，例如探针按表项存储状态求值，否则该不变量恒真。
- 【补变异】现有 6 刀没有一刀落在 Inv_NoDoubleRelease（A13-R9）、Inv_SweepClean（R10）、Inv_RetainedTable（R11）上。至少补 1 刀登记进 mutations.json，针对 A13-R9 的 Inv_NoDoubleRelease，例如拆边指向存活对象后不清槽，续做或重入时重复 release；R10、R11 及第 ② 条各不变量，在日志里记录一次性本地变异实测，证明不变量会变红。
- 【A13-R3/R5“拆边时故障”】35 号表 A13-R3 写的是“拆边或析构时报一次可恢复故障”，R5 写的是“逐边或逐对象处理时”，设计卡只在 Sweep_TeardownField 注入。要求在 Sweep_DetachEdge 加抽象的故障注入参数（测试注入，不算用户代码，不影响 Inv_NoUserCodeInSteps3467），并至少导出一条“拆边中途首次故障后续做、已清的边不重复 release”的轨迹，按 next/03 §6.4 逐对象提交段落和 K7 §5.1。若认为不可达，须在日志里引条款写明理由并登记为告知项。
- 【R9 可观测量】现在的 Schema 没有任何能证明“指向存活对象的边恰好 rc-- 一次”的观测量，K7-V10/V11 断言不了 A13-R9 的核心期望。要求对存活（非 W）对象导出规范层面的强计数 rc（next/03 §6.4 用语），或导出各存活目标被 release 的次数；不得用 jrt 私有字段名。
- 【第 7 步 arena 保留条件】next/03 §12 第 7 步写的是“防御分支保留了句柄表，且被保留对象可达 BumpArena”时，arena 表才一同保留。S7_ReleaseMetadata 现在只要有 Retained 项就无条件保留 arena 表。要求把条件按原文写进模型（例如给保留闭包加一个是否可达 arena 的属性），或者在拓扑说明里写明 h2 一定带 arena 关联、两者在本小世界中等价。
- 【claimedFullCleanup 口径】§0.3.4 第 18 条里 HasResidualAtS5 只在 rc_only_debug 分支赋值，于是 rc_only_release 泄漏 g1～g4（A10 受控例外）时仍会导出 claimedFullCleanup=true，和该字段“宣称全量回收”的字面意思冲突。要求在日志里给这个字段一个能对应到 jrt 公开观测量的明确定义：要么在 Release 有残余时置 FALSE，要么把它限定为“未因故障中止”并改名。不得引入规范没有的新诊断。
- 【GC_CYCLE_LEAK_DETECTED 条数】next/03 §13.4 没有规定按域报一次还是按 SCC 各报一次。K7-V15 的残余集含两个 SCC，向量对这条诊断只能断言“出现过（至少 1 次）”且位于拆边之前，导出脚本与 Schema 说明里不得把条数写死；模型内部“每类至多 1 次”的抽象须在 README 写明。
- 【建模边界补记】在 §0.3.2 补写：不建模 --strict-gc-cycles 升格；不建模第 2.2、5 步钩子访问 @tls 得 DOMAIN_SEALED_ACCESS（next/03 §12 第 5 步 C-23 已接受边界）。另在“需留意事项”登记第二处措辞差异：runtime/04 §3.2 第 2 阶段写成逐对象交错，next/03 §6.4 加 K7 §5.1 是两遍；模型按主规范两遍处理，S2.7 回放须支持这个顺序。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行方：** `agy-code`（2026-12-01）
- **实现提交：** `33bb0c18`（`feat(formal)`）；任务日志与汇总提交见后继 `docs(tasks)` 提交
- **主要交付：**
  1. 新建 [`formal/tla/GcTeardownK7.tla`](../../formal/tla/GcTeardownK7.tla)（1,036 行）与 [`GcTeardownK7.cfg`](../../formal/tla/GcTeardownK7.cfg)（17 行）：覆盖域结束第 2～7 步三层续点、首次故障续做与二次故障升格 `FAULT_DURING_TEARDOWN`、2.1 句柄表（`Live`/`Deferred`/合法临时 guard/级联主柄析构/防御保留）、2.2/5 清扫两遍拆边与逐对象提交、`rc_only` Debug/Release 分流及第 7 步表头与 arena 元数据条件保留；含 11 条非空转安全不变量、`TypeOK` 与活性 `Prop_EventuallyTerminates`；
  2. 新建 [`formal/tla/GcTeardownK7Trace.tla`](../../formal/tla/GcTeardownK7Trace.tla)（157 行）、[`GcTeardownK7Trace.cfg`](../../formal/tla/GcTeardownK7Trace.cfg)（7 行）与独立纯 Node 导出脚本 [`formal/tla/export_teardown_vectors.ts`](../../formal/tla/export_teardown_vectors.ts)（737 行，严格 `tsc` 0 错误）；
  3. 追加登记 [`formal/tla/mutations.json`](../../formal/tla/mutations.json)（7 刀撤回变异 `K7-M1`～`K7-M7`、`auxiliary` 与 `vectorExports`），经 `node tools/formal_check.ts sync --mode tla` 导出 16 条互异公开向量 [`formal/vectors/gc_teardown_k7_vectors.json`](../../formal/vectors/gc_teardown_k7_vectors.json)（682,282 字节，100% 覆盖 `M5` 8 条 `A13-R2/R3/R5/R6/R7/R9/R10/R11` + 无故障基线 + `rc_only` Debug/Release + 防御保留含/不含 arena + 拆边中途故障续做 + 合法临时 guard）；`gc_rc_guard_traces.json`（64,921 字节）逐字节零变化；
  4. 补充 [`formal/tla/README.md`](../../formal/tla/README.md)（含供 `S2.7` 逐条核对的 `K7-D1`～`K7-D11` 防线清单）、[`formal/README.md`](../../formal/README.md) 与任务日志 [`docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md`](../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md)（含第 0 步核对 12 条补充逐项落实记录与 `A13-R ↔ 不变量 ↔ 变异 ↔ 向量` 对照表）。
- **提交态实测（`33bb0c18` 导出副本）：**
  - TLC 基准穷举（含活性）：41,606 states generated / 24,722 distinct states / 深度 57 / 耗时 8.28s（不带活性 4.62s；导出副本 `X6` 8.5s），0 违例、0 死锁；
  - `node tools/formal_check.ts check --mode tla`：`[PASS] X6`（`GcRcGuard` + `GcTeardownK7` 基准 0 违例，`M1`–`M5` 与 `K7-M1`～`K7-M7` 12/12 刀全杀，两份向量逐字节一致）；另 5 刀一次性本地变异实测证明其余 5 条不变量均非空转精准变红；
  - 真实 `tools/githooks/pre-commit` 测试：单暂存新向量被拒（退出码 1），与模型源同批暂存通过；
  - 四个 `*-check` 零漂移，`regress.ts` **43/43 通过**（347.3s，E42 120/120 + 198/198），`--catalog` 309/309 一致。
- **台账：** 无需更新台账。
- **交接与告知：** 详任务日志 `## 需留意事项（告知）`（`DEAD` 时机与 `gcCommitted` 公开口径、清扫两遍 vs 交错顺序、`GC_CYCLE_LEAK_DETECTED` 诊断条数抽象、多模型变异 ID 全局唯一规范）；`gc_teardown_k7_vectors.json` 的 `jrt` 回放留交 `S2.7` 承接。

## 验收结论

- **结论：** 退回返工
- **验收线：** claude-acceptance（2026-12-01），报告 [`2026-11-30_formal_b3_gc_teardown_k7_acceptance.md`](../tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance.md)
- **已核实：** 基准 41,606 / 24,722 / 深度 57、0 违例；`K7-M1`～`K7-M7` 击中的不变量与步数与日志一致；导出脚本严格 `tsc` 通过；真实钩子拒绝只暂存向量；B1 向量与源码未动；M5 8 条 A13-R 都有向量对应，期望与 35 号表一致；DEAD 时机对不变量无影响的判断成立。
- **退回原因（`test_gap`）：** 独立做了 10 刀变异，8 刀变红，2 刀漏锁：
  - HM4：拆边时指向 W 中对象也 `rc--`，不变量与向量都全绿，导出向量逐字节不变，违反 next/03 §6.4 第 4 条第 2 项；
  - HM5：`Drained` 期探针返回 `OK`，不变量全绿，只靠向量导出失败关闭兜住。
- **返工清单：**
  1. 补不变量锁住“指向 W 中对象只清槽、不维护计数”（如 `alive ∧ ¬dead ⇒ rc > 0`），并登记第 8 刀变异；
  2. 让 `Inv_DrainedSafe` 断言探针只得 `Invalid`（如 `handleOpLog ∈ {"NONE", "Invalid"}`），建议同登记一刀；
  3. 在向量 `diagnosticSemantics` 与 README 写明 `gcAlive` 为“未逐对象提交”口径（或从清扫中途 / `Fatal` 步去掉），重新 `sync`；
  4. 写明 `obj = 0`、`edgeIdx = 0`、`field = 0` 哨兵步的含义与 jrt 原语；
  5. 同步 README §4.3、§5 `K7-D6` / `K7-D7` 与日志 §2、§3.2，重跑 X6 与 `preflight`，只报实测。

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行方：** `agy-code`（2026-12-01）
- **返工实现提交：** `b0b9021c`（`feat(formal)`）；返工日志与汇总提交见后继 `docs(tasks)` 提交
- **返工 5 项 + 顺手收紧全部关闭：**
  1. 新增冻结快照 `whiteRcSnap` 与第 12 条语义不变量 `Inv_WhiteRcUntouched` 锁死 `next/03 §6.4 #4`“指向 `W` 内对象只清槽不动 `rc` 且未提交对象 `rc > 0`”，登记第 8 刀变异 `K7-M8`（15 步 / 第 16 态击红）；
  2. 强化 `Inv_DrainedSafe` 断言 `handleOpLog ∈ {"NONE", "Invalid"}`，登记第 9 刀变异 `K7-M9`（`Drained` 探针返回 `"OK"`，10 步 / 第 11 态击红）；
  3. 在向量顶层 `diagnosticSemantics.gcAliveScope` 与 `formal/tla/README.md` §4.2 明确定义 `gcAlive = gcObjs − gcCommitted`（尚未逐对象提交，不对应 `DEAD` 位），经 `node tools/formal_check.ts sync --mode tla` 重新导出 `formal/vectors/gc_teardown_k7_vectors.json`（16 条 / 683,477 字节；`gc_rc_guard_traces.json` 64,921 字节零变化）；
  4. 在向量顶层 `sentinelStepSemantics`、`formal/tla/README.md` §4.4 与任务日志 §0.7.3 补齐 `Sweep_DetachEdge` / `Sweep_TeardownField` 的 `obj=0`、`edgeIdx=0`、`field=0` 三类哨兵步语义及对应 `jrt` 驱动原语；
  5. 顺手收紧合法 `standard` 拓扑下 `h1` 钩子临时 guard 生命期（`S2_1_CommitItem` 要求 `h=1 => hSlot[3].borrow=0`），同步更新 `README` §4.3/§5、`formal/README.md` 与任务日志 §2/§6。
- **返工提交态实测（`b0b9021c` 导出副本）：**
  - TLC 基准穷举（12 条语义不变量 + `TypeOK` + 活性 `Prop_EventuallyTerminates`）：36,012 states generated / 21,450 distinct states / 深度 57 / 耗时 7.70s（对照不带活性 4.64s；导出副本 `X6` 7.9s），0 违例、0 死锁；
  - `node tools/formal_check.ts check --mode tla`：**`[PASS] X6`**（`GcRcGuard` 49.5s 0 违例、`GcTeardownK7` 7.9s 0 违例、`M1`–`M5` 与 `K7-M1`～`K7-M9` 14/14 刀全杀、两份向量逐字节一致）；
  - `regress.ts`：**43/43 通过**（337.6s，四个 `*-check` 零漂移，E42 `predicate 120/120, matrix 198/198`），`--catalog` 309/309 一致。
- **台账：** 无需更新台账。

## 复核结论

- **结论：** 已验收
- **验收线：** claude-acceptance（2026-12-01），报告 [`2026-11-30_formal_b3_gc_teardown_k7_acceptance_rework.md`](../tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance_rework.md)
- **核对：**
  - 上轮 5 条返工项全部关闭；
  - 基准 36,012 / 21,450 / 深度 57，0 违例；
  - `K7-M8` 击中 `Inv_WhiteRcUntouched`、`K7-M9` 击中 `Inv_DrainedSafe`，均复测变红；
  - 复核轮独立变异 NM2、NM4、NM6 均变红，其中 NM6 证明快照子句不空转；
  - 向量只有 K7-V14 的步骤顺序随临时 guard 收紧而变化，B1 向量与源码零改动；
  - 修法均为根本。
- **告知：**
  - 临时 guard 生命期只在动作守卫里收紧，没有对应的不变量；
  - `liveEdgeReleaseCounts` 写死小世界拓扑；
  - R9“拆边一半不可观察”与第 4、6 步的 `get` 探针留给 S2.7 回放补。
