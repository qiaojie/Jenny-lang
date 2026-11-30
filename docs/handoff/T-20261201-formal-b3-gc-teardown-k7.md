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

- [next/03 §12 域结束协议](../design/specs/next/03_gc_and_managed_heap.md)（单一出处）：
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
- [next/05 §2.2.1](../design/specs/next/05_handle_and_runtime_borrow.md) 句柄表销毁期协议第 1～6 条（两阶段 `Drained`、此后句柄操作得 `HandleError.Invalid`），以及同节“`gc ↔ handle(own)` 跨界强环的域结束兜底”。
- [runtime/04](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3（`cyclic` 模式清扫与域结束 2.1 / 2.2）。
- [next/02 §11.3](../design/specs/next/02_concurrency_and_fiber.md) 第 4、7 步（拆除中再次故障升格；正常结束转故障拆除）。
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
