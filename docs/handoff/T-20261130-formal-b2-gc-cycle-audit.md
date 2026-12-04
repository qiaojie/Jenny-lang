# T-20261130-formal-b2-gc-cycle-audit：`S2.6` 形式化先行——`GcCycleAudit.lean` 异构图步进守恒、跨堆环审计判据与“先析构后摘根”定理（B2）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 支持自动编排（建议批次 `B-20261130-formal-b2-gc-cycle-audit`，单任务；执行机须有 `lake`，见 [`formal/README.md`](../../formal/README.md) §2，缺工具时 `formal_check.ts` 失败关闭），也可在本地独立 worktree 手动执行，再交独立验收。
- **所属设计：** [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §5 `GcCycleAudit.lean` 行、§6 阶段 B 切片 **`B2`**、§7 **Q3** 拍板结论、附录 A **M7**（目标定理不得是算术同义反复）。
- **服务目标：** 按 2026-11-27 拍板，`B2` 须**在 `S2.6` 结构设计卡评审前落地**。[`T-20261129-s2-6-lower-design`](./T-20261129-s2-6-lower-design.md) C.4 要求设计卡引用本单的已证定理作为四项审计（漏根、悬根、漏追踪、漏拆边）的判据规格，并说明 `gc_cycle_audit_cases.json` 怎样被 `tests/runtime/`（`E18`）消费。
- **分支和起点：** 从最新 `origin/develop`（或本地最新 `develop`）创建 `orch/T-20261130-formal-b2-gc-cycle-audit`（手动模式可用 `T-20261130-formal-b2-gc-cycle-audit`）。
- **工作位置：** 独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §2。
- **规范变更级别：** 不改现行规范。建模中发现 next/03、next/05、runtime/04 在根集合、计数口径或析构次序上有空白、含糊或互相矛盾时，登记 `G-xx`，并按[形式化协同设计](../design/tools/formal_pipeline_integration_design.md) §3.3 第 3 类停单（`NEED_HUMAN`）请用户裁定。不得自行择一。
- **结构设计卡：** 需要（第 0 步交，见 §2）。
- **落地的提案：** 无。

## 1. 必读规范与对标条款

- [next/03](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)：
  - §2.2 `rc` 语义不变式：强引用持有位置的完整清单含“复合值的字段、容器元素、句柄表载荷、其他托管对象或原生对象的字段”；第 1 条按类型生成计数，`own` 移交零计数；第 3 条零计数借用；第 7 条“少计即 UAF”。
  - §3：根枚举公理；§3.1 第 1、4、6、7 条（死槽置 `NULL` 时机、安全点活跃集公理、**析构与摘根的次序**）；§3.2 第 1 类同步栈帧复合局部、第 5 类句柄表（**`Live` 与 `Deferred` 表项都要追踪**）、栈闭包环境；§3.4 根种子化。
  - §6.2～§6.4 标记与后备追踪清扫：白集合 W 的定义；拆边时“指向存活对象恰好 `rc--` 一次，若归零即计数缺陷”的论证。
  - §7 `trace_fn` 合成规则 1～5、7（`heap B` 经 `MarkStack` 穿透、擦除类型描述符）。
  - §11 第 1、2、5、6 条（`MayContainStrongGc` 单一谓词；钩子只属于不含 `gc` 的类型；`in_finalizer` 期间分配不触发收集）。
- [next/05](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §2.2 表项状态 `Free → Live → Deferred → Free`，以及 `Deferred` 时对象保留的规则。
- [runtime/04](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3 `cyclic` 模式的根枚举与拆边清扫。
- [core/00](../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) A16（强共享边守恒）。
- 先例：[`B1` 交接单](./T-20261127-formal-b1-gc-rc-guard.md)（含 2026-11-28 勘误与第 0 步核对补充）及其[验收报告](../tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md)；[`formal/README.md`](../../formal/README.md) §2～§4（`X1`～`X5` 红线、`audit_axioms.lean` 登记、派生向量禁止手改）；现有 [`HandleBorrow.lean`](../../formal/JennyCore/HandleBorrow.lean) 的句柄表四态建模可参照，但本单不改它。

## 2. 第 0 步（`STEP0_IMPL`）要交的东西

设计卡写进任务日志 `docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md`，包含以下几项：

1. **规范条款 → Lean 定义逐条映射表**：
   - **节点三类**：`GcObj`（托管对象，带独立状态字段 `rcField` 与 `DEAD` 位）、`UniqueBox`（`heap B` 独占原生盒，恰有一个持有者）、`HandleSlot`（句柄表项，状态 `Free` / `Live` / `Deferred`，载荷可含强 `gc` 边与盒）。
   - **持有位置**：栈影子槽，含无名临时槽，模型里不区分；栈复合局部；对象字段；盒字段；句柄载荷字段。每类位置写清对应的 §2.2 条款。
   - **根**：影子槽 ∪ 已登记复合根经 `traceStep` 穿透到的槽。句柄表整体是域级复合根。v0.2 不在范围的第 4 类 `@tls static`、第 6 类纤程局部区、异步帧（§3.3）写明“不建模”及理由；与 `S2.6` 设计卡 B.3 口径一致。
   - **原子步进动作全集**：分配；复制到持有位置（`rcField++`）；销毁持有位置（`rcField--`，归零入析构，级联释放其出边）；`own` 零计数移交；覆写三步；盒的创建、移交与释放；句柄主柄析构转 `Deferred` 及最后一个 guard 归还后释放；后备追踪的标记、冻结 W、拆边与 teardown；作用域出口的“析构变量 / 摘根”两个分开的动作。
   - 每个动作写明 `rcField` 的**局部增量**，不得用“重新按入度计算”的方式定义。
2. **三条目标定理的精确陈述**（名字沿用设计文档；陈述可以更精确，但改动要在卡里逐条说明，交验收线确认）：
   - **① `rc_step_preserves_cross_domain_indegree`**：对任意可达状态，每个未 `DEAD` 的 `GcObj` 的 `rcField`，等于全部活持有位置中指向它的强边数。这里的活持有位置包括经盒、句柄载荷（`Live` 与 `Deferred`）桥接的位置。证明须按步进归纳完成，`rcField` 是状态字段而不是定义出来的量。
   - **② `audit_equation_characterizes_unreachable_cycles`**：设审计器给出的标记集 `M'` 由某个“只沿真实根与真实边”的追踪算出（允许漏掉根或边，即 `M' ⊆ Reach(真实根)`），`U' = LiveGc \ M'`。则“对一切 `o ∈ U'`，`rcField o` 等于来自 `U'` 内部持有位置（含 `U'` 中对象独占的盒）的强入边数”，**当且仅当** `U'` 与 `Reach(真实根)` 不相交。推论（须单独成定理）：漏登一个根、漏扫 `Deferred` 表项或漏穿一个盒时，若因此漏标了可达对象，则必有某个 `o ∈ U'` 严格不平衡。卡里写清“`M' ⊆ Reach`”这一前提为何必要：审计器多标时等式不再刻画可达性，并给出反例草图。
   - **③ `unroot_after_drop_necessary_and_sound`**：
     - **充分性**：作用域出口按 LIFO 逐变量“先析构、再摘根”，两步之间无安全点，且允许任意析构钩子在执行中分配并触发一次完整后备追踪（§3.1 第 7 条、§11 第 6 条）。这时不会有尚未析构的变量所指对象进入 W，全程无重复释放、无释放后访问。
     - **必要性**：给出具体反例。改成“先整体摘根再逐个析构”，或同一变量“先摘根后析构”时，存在一个运行：钩子触发收集，把仍被未析构变量持有的对象清扫掉，之后该变量析构时对已 `DEAD` 对象再做 `rcField--`，即重复释放。
3. **非同义反复自证计划**（落实附录 A M7）：
   - 列出至少 3 条“撤掉一处建模就失败”的反例定理或可执行探针：去掉对 `Deferred` 表项的追踪，② 的推论给出严格不平衡的见证；去掉对盒的穿透，同上；③ 的反序反例。
   - 另做一次临时变异，只记录不提交：把某个步进动作的 `rcField` 增量改错，① 的证明必须无法通过。
   - 结果写进 `formal/JennyCore/GcCycleAudit.lean` 卷首注释或 `formal/README.md`。
4. **派生向量 `formal/vectors/gc_cycle_audit_cases.json` 的 Schema 与选例**：
   - 只含公开可观测量：节点与边、根集合、审计器变体（完整、漏某根、漏 `Deferred`、漏盒），以及每个对象的期望标记结果、平衡与否、整体判定。
   - 不耦合 `jrt` 私有字段名；对象编号是模型逻辑名，不是地址。
   - 拟选 15～30 个正反例（目标值，待实测），至少覆盖：纯 `gc` 环；`gc → heap → gc` 跨堆环；`gc → handle(own) 载荷 → gc`（`Live` 与 `Deferred` 各一）；可达对象被漏根；漏扫 `Deferred`；漏穿盒。
   - 向量由 Lean 可执行文件按与定理相同的定义计算并打印，不得手写。
5. **工具接线方案**（理由见下文 §3 第 3 条）：要改的文件、函数与测试用例清单。
6. **`impact-predict` 代码块**（编译器诊断零变化）、**`## 待用户裁定项`**（无则写“无”；非空必 `NEED_HUMAN`），以及可选的 **`## 请验收线确认项`**。

## 3. 要做什么

1. **Lean 模块**：
   - 新建 `formal/JennyCore/GcCycleAudit.lean`，规模目标约 350～500 行（待实测）。
   - 在 `formal/JennyCore.lean` 中 import 它，否则 `X4` 的模块覆盖检查报错。
   - 三条目标定理及 §2 第 3 条的反例定理全部 0 `sorry`、0 `axiom`、0 `native_decide`，公理闭包限 `{propext, Classical.choice, Quot.sound}`。
   - 全部公开定理登记进 `formal/tools/audit_axioms.lean`。
   - 新增可执行探针 `gcCycleProbes_ok`，接入 `lake exe jenny_proto` 的 `PROBES PASSED` 输出。
2. **向量导出**：
   - `formal/Main.lean` 增加参数 `--dump-gc-cycle-cases`，同步更新用法错误提示。
   - 输出 JSON 不含时间戳、耗时或路径。
   - 运行 `node tools/formal_check.ts sync --mode lean` 生成 `formal/vectors/gc_cycle_audit_cases.json`，与 Lean 源同批暂存提交。单独暂存向量会被 `pre-commit` 拒绝。
3. **工具接线**（本单唯一的工具改动，改动面控制在下面三处）：
   - [`tools/formal_check.ts`](../../tools/formal_check.ts) 的 `LEAN_VECTOR_EXPORTS` 增加 `{ vector: "gc_cycle_audit_cases.json", lakeArgs: ["exe", "jenny_proto", "--dump-gc-cycle-cases"] }`，让 `X5` 与 `sync` 覆盖新向量。同步改 `tools/tests/formal_check_test.ts` 中断言“导出表只有 1 项”的用例（约第 156 行）。
   - [`tools/preflight.ts`](../../tools/preflight.ts) 的 `classifyFormalPaths` 现在按文件名前缀 `gc_` 把向量归入 TLA 组（约第 446 行）。`gc_cycle_audit_cases.json` 是 Lean 导出的向量，这样归组的后果是：只改这个向量时第 9 项会跑 `--mode tla`，`X5` 不运行，漂移查不出来。改为按 `LEAN_VECTOR_EXPORTS` 登记判定 Lean 向量，其余归 TLA。具体方式（直接 import 常量，或两处共享一份清单）在第 0 步写明，不得新增第二份手抄清单。同步补 `tools/tests/preflight_hooks_tickets_test.ts` 的分组与模式用例。
   - [`formal/README.md`](../../formal/README.md) §2 / §4 补新向量与新定理的说明。
4. **任务日志与交接汇总**：任务日志写清三条定理的最终陈述、与设计文档 §5 原陈述的差异，以及 `S2.6` 设计卡 C.4 可直接引用的“审计判据 ↔ 定理”对照表。

## 不做什么

- 不改 `compiler/`（含 `compiler/tests/runtime/`）。消费 `gc_cycle_audit_cases.json` 的 `jrt` 测试由 `S2.6` 实施单写。
- 不改现行规范、真值源、`docs/ledger/compiler.md`。
- 不改 `formal/tla/`、`formal/JennyCore/` 下的既有模块。若需复用既有定义，只 import，不改写。
- 不建模 `S2.7` 域结束协议（第 2～7 步、`FAULT_DURING_TEARDOWN`、`rc_only` 第 5 步）：那是 `B3` `GcTeardownK7.tla` 的范围。不重做 `B1` 已覆盖的 `KA` / `KB`、溢出回滚与弱表。
- 不改编排器 `tools/orchestrator/`。

## 需要停下来问（`NEED_HUMAN`）

- 第 0 步发现 §2 第 2 条的定理陈述按现行规范不成立，或需要追加规范没有写的前提。例如某类持有位置是否计入 `rc`、`Deferred` 载荷是否算根，规范没有写明。
- next/03 与 next/05、runtime/04 在根集合或析构次序上互相矛盾。

## 完成标准

1. **形式化红线**：`node tools/formal_check.ts check --mode lean` 的 `X1`～`X5` 全部 PASS。日志如实记录提交态实测的 `lake build` 作业数、探针计数、`X4` 定理条数，以及 `gc_cycle_audit_cases.json` 的字节数与用例数。
2. **非同义反复**：§2 第 3 条列出的反例定理已在仓库中，且被 `X4` 审计；临时变异的结果（改哪一处、哪条证明失败）记在日志。
3. **工具接线经真实入口验证**（[协作规范](../rules/agent_collaboration.md) §4 起草自查第 5 条）：
   - `npm --prefix tools run typecheck` 与 `tools/tests/` 全绿。
   - 在临时克隆里经真实 CLI 跑 `node tools/preflight.ts --task T-20261130-formal-b2-gc-cycle-audit --base <基准>`，第 9 项按 `all` 或 `lean` 触发并 PASS。
   - 经 `tools/githooks` 壳脚本做一次真实 `git commit`：只暂存 `gc_cycle_audit_cases.json` 时被拒绝；与 Lean 源同批暂存时通过。
4. **回归**：四个 `*-check` 与 `cd compiler && node tools/regress.ts`、`--catalog` 全绿（`E42` 只比对 `f1_predicates.json`，应不受影响）。`node tools/preflight.ts --task T-20261130-formal-b2-gc-cycle-audit --base origin/develop`（手动模式用 `--base develop`）退出码 `0`。
5. **闭环**：补全任务日志，含 `## 需留意事项（告知）` 与 `## 流程摩擦`。在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **规约忠实度**：逐条对照 §1 条款与 Lean 定义。重点看：持有位置清单是否与 next/03 §2.2 一致；`Deferred` 表项是否进根；`rcField` 是否真是步进维护的状态，而不是按入度定义。
- **同义反复检查**：把 ① 的 `rcField` 定义替换为入度时，② 是否退化为算术恒等式。② 的前提 `M' ⊆ Reach` 是否被定理真正使用。
- **撤回变异**：在导出副本上独立再做至少 3 刀，例如去掉 `Deferred` 追踪、去掉盒穿透、把作用域出口改为整体先摘根，确认相应定理或探针失败。
- **向量**：`gc_cycle_audit_cases.json` 是否与 `lake exe jenny_proto --dump-gc-cycle-cases` 逐字节一致；是否只含公开可观测量。
- **工具接线**：只改向量的场景下，第 9 项是否真的运行了 `X5`。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261130-formal-b2-gc-cycle-audit` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-30）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答复确认项 1：盒与句柄用父指针建模】同意。owner 单字段天然保证盒恰有一个持有者。另外两点要求：其一，HeapInv 须显式包含“活盒的 owner 必为活宿主（活 StackComp / 未 DEAD 的 GcObj / 活盒 / 非 free 句柄）”以及 BoxAcyclic；其二，计算 internalInDeg 时，句柄载荷边即使宿主对象在 U' 中也一律不算内部边，因为整张句柄表是域级根（next/03 §3.2 第 5 类）。这条要在卷首注释写明。
- 【答复确认项 2：抽出 tools/lib/formal_vectors.ts】同意。该叶子模块须零 import（连 node:* 也不要）。同批还要改三处注释：tools/formal_check.ts 第 6 行“只导入 node:*”的模块声明，改为“只导入 node:* 与 tools/lib/ 零依赖叶子模块”；tools/preflight.ts 第 27 行文件头说明；第 446 行 FORMAL_VECTOR_PATHS 注释“gc_ 开头归 TLA 轨”。tools/orchestrator/gates.ts:497 会经 formalModeFor 自动继承新分组，这一点在任务日志的触点表里补记即可，代码不用改。
- 【答复确认项 3：tools/README.md】同意同步第 106、141、266 行。这属于同一触点的纯文档连带修复，满足 implementation_sop §4.3 的四项门槛，不扩大工具改动面。
- 【答复确认项 4：句柄判定口径】确认。GCA-11 / GCA-12 在完整审计器下为 ALL_REACHABLE，GCA-16 / GCA-17 在漏扫变体下为 AUDIT_IMBALANCE_DETECTED，与 next/03 §3.2 第 5 类、§13.3 第 1 条、next/05 §2.2 一致。verdict 四值须在 Lean 中写成 (allBalanced, unreachableClean, U' 是否为空) 的纯函数判定表，并写进卷首注释与 formal/README.md，供 S2.6 消费方对照。
- 【定理③：清扫只能有一份定义】Step.fallbackSweep 和 runScopeExit 内由钩子触发的收集，必须共用同一个清扫变换函数。Step 的前置条件“所有活栈槽 / 栈复合已登记根、析构队列为空”只做守卫用。具体要求：充分性须证明 dropThenUnroot 在每个钩子触发点都满足该守卫，不能把守卫当前提假设掉；必要性反例走同一个清扫函数，只是守卫不成立，不得另写一套清扫逻辑。
- 【定理③：钩子与 in_finalizer 的口径】守卫中“析构队列为空”须在注释里对应到 next/03 §4.2、§6.1 第 2 条、§11 第 6 条：in_finalizer 期间分配不触发收集。因此只有两类钩子能触发收集：作用域出口时不含 gc 的栈局部的钩子，和栈复合局部中不含 gc 的字段的钩子；gc 析构队列里和清扫中运行的钩子都不能。出口执行器每释放一条边，都要先把级联排空，再运行下一个钩子。钩子触发点的位置和次数须由 ScopeExitPlan 编码并被全称量化，以体现交接单“任意钩子”的要求。
- 【定理③：故障种类与充分性结论】故障枚举除 .doubleFree 外，还要加一种释放后访问故障，至少覆盖“对 DEAD 对象 rcField--”和“追踪 / 钩子访问 DEAD 对象”两种情形。充分性要同时排除两者，以满足交接单“全程无重复释放、无释放后访问”。NoPrematureWhiteSweep 须写成可检查的定义：每次清扫冻结的 W，与所有尚未析构的变量或字段指向的对象集合不相交。
- 【定理③：复合局部的反例与建模前提】“单变量先摘根后析构”的反例须按 core/02 §3.2 的字段声明逆序来构造，例如 {g: gc T, f: Res}，f 先析构，其钩子触发收集。充分性依赖一条前提：已释放的 gc 字段槽立即从 trace 视图移除。这条要在卷首写成显式建模前提，依据标 next/03 §3.2 第 1 条（宿主清空内容，trace_fn 见空即返）、§2.2（持有位置销毁），并在交接汇总里作为 S2.6 合成析构的契约告知。实施中如果判定规范不能支撑这条前提，就登记 G-xx 并按交接单停单（NEED_HUMAN），不得自行择一。
- 【验证补充】(a) 6 条反例定理的见证状态都必须附带 ReachableState 证明（由 Step 从空堆构造），不能手搭状态。(b) fallback_sweep_surviving_rc_pos 只陈述拆完 W 边之后、处理 W 对象名下 Live 主柄（载荷释放）之前的那一时刻：载荷释放可以合法地让 M 中对象归零入队，陈述里要写清这个边界。(c) rcField : Nat 抽象掉了 u32 上限，在“不建模”一节里注明由 B1 覆盖（§2.2 第 5 条）。(d) 计算 Deferred 追踪、盒穿透和出口次序的代码，须写成能单点改动的独立分支（例如 computeMarkSet 的配置开关、runScopeExit 的次序参数），方便验收线在导出副本上独立做至少 3 刀撤回变异。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方与分支：** `agy-code`，分支 `orch/T-20261130-formal-b2-gc-cycle-audit`（对照基准 `develop` @ `2ac1bf21`）
- **核心提交：**
  - `bd735911`：`[agy-code] feat(formal): 新增 S2.6 跨堆环审计三定理与向量导出（B2）`（12 个文件，`+7884 / -44`）
  - 任务日志与本交接单汇总见随后的 `docs(tasks)` 收口提交
- **主要交付物：**
  1. [`formal/JennyCore/GcCycleAudit.lean`](../../formal/JennyCore/GcCycleAudit.lean)（7,258 行，31 条公开定理，全部登记进 [`formal/tools/audit_axioms.lean`](../../formal/tools/audit_axioms.lean) 并经 `X4` 审计）：
     - 定理 ① `rc_step_preserves_cross_domain_indegree`（由 `step_preserves_heapInv` 经全步进动作归纳，含 `Step.fallbackSweep`）；
     - 定理 ② `audit_equation_characterizes_unreachable_cycles` + 5 条独立推论（`audit_imbalance_of_missed_reachable`、`missed_root_implies_strict_imbalance`、`missed_deferred_handle_implies_strict_imbalance`、`missed_box_penetration_implies_strict_imbalance`、`fallback_sweep_surviving_rc_pos`）+ 可执行追踪桥接定理（`computeMarkSet_sound` / `computeMarkSet_complete` / `computeMarkSet_sub_reachable`）；
     - 定理 ③ `unroot_after_drop_necessary_and_sound`（拆分为 `unroot_after_drop_sound`、`unroot_after_drop_necessary_bulk`、`unroot_after_drop_necessary_single`，与 `Step.fallbackSweep` 严格共用同一份 `doFallbackSweep` / `drainCascade`，覆盖 `doubleFree` 与 `useAfterFree` 双故障及可检查 `noPrematureWhiteSweep`）；
     - 6 条带 `ReachableState` 步进见证的反例定理，以及可执行探针 `gcCycleProbes` / `gcCycleProbes_ok`（`rfl`）与纯函数判定表 `classifyVerdict`。
  2. [`formal/vectors/gc_cycle_audit_cases.json`](../../formal/vectors/gc_cycle_audit_cases.json)（14,678 字节，20 条用例 `GCA-01`–`GCA-20`，由 `node tools/formal_check.ts sync --mode lean` 生成并与 Lean 源同批暂存提交），以及 [`formal/Main.lean`](../../formal/Main.lean) 新增 `--dump-gc-cycle-cases` 与 `B2 20/20` 探针输出。
  3. 工具接线：新建零依赖叶子模块 [`tools/lib/formal_vectors.ts`](../../tools/lib/formal_vectors.ts) 作为 `LEAN_VECTOR_EXPORTS` 单一真值源，[`tools/formal_check.ts`](../../tools/formal_check.ts) 与 [`tools/preflight.ts`](../../tools/preflight.ts) 同源消费；`classifyFormalPaths` 按登记表相对路径归组（`tools/orchestrator/gates.ts:497` 经 `formalModeFor` 自动继承）；同步更新 [`tools/tests/formal_check_test.ts`](../../tools/tests/formal_check_test.ts)、[`tools/tests/preflight_hooks_tickets_test.ts`](../../tools/tests/preflight_hooks_tickets_test.ts)、[`formal/README.md`](../../formal/README.md) 与 [`tools/README.md`](../../tools/README.md)。
- **交接给 `S2.6` 合成析构的显式契约告知：**
  - 定理 ③ 充分性依赖前提“复合局部逐字段逆序析构时，每个已释放的 `gc` 字段槽须立即置空并对 `trace_fn` 不可见”（依据 `next/03 §3.2` 第 1 条、`§2.2`），请 `S2.6` 设计卡与实施单将该约束固化为合成析构不变量；另 `rcField : Nat` 抽象掉了 `u32` 上限（由 `B1` 覆盖）。
  - 供 `S2.6` 设计卡 C.4 直接引用的“四项审计 ↔ 定理 / 向量”对照表见任务日志 [`docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md`](../log/tasks/T-20261130-formal-b2-gc-cycle-audit.md) §1.3。
- **提交态实测验证结果（详见任务日志 §1.5–§1.6）：**
  - 干净导出副本 `node tools/formal_check.ts check --mode lean`：`X1`–`X5` 全部 PASS（12 个 `.lean` 文件 0 违例、`lake build` 23 jobs 0 warning、`F0 17/17 AND F1 103/103 F2 29/29 B2 20/20 PROBES PASSED`、`X4` 9 模块 / 8415 常量 / 222 条公开定理 == 222 条登记、`X5` 两份向量逐字节一致）；
  - 非同义反复 4 刀独立临时变异（`M1` 漏 `incRc`、`M2` 漏拆边减计、`M3` 关 `Deferred` 追踪、`M4` 关盒穿透）：4/4 被 `lake build` 击杀；
  - 干净导出副本 `cd compiler && node tools/regress.ts`：**42 / 42 项通过**（含四个 `*-check` 及 `E42`），`--catalog` 309/309 一致；
  - `npm --prefix tools run typecheck` 通过（0 错误）；`formal_check_test.ts` 132/132 通过；`preflight_hooks_tickets_test.ts` `case12` 41/41 通过（注：全量运行 162/164，仅既有的无关 `case6` 因 `develop` 基线 `checkFile` 签名新增 `gcOpts` 致旧锚点失配，已记入任务日志告知项）；`orchestrator_v1_1_test.ts` 211/211 通过；
  - 临时克隆经真实 `tools/githooks` `pre-commit` 验证：单改 `gc_cycle_audit_cases.json` 拒绝（退出码 1），与 Lean 源同批暂存放行（退出码 0）。
  - 无需更新台账。

## 验收结论

- **结论：** 退回返工
- **验收线 / 报告：** `claude-acceptance`，[`2026-11-30_formal_b2_gc_cycle_audit_acceptance.md`](../tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance.md)（验收对象 `014c2004`）
- **合格部分：** 三条定理、`HeapInv` 步进守恒和工具接线都合格。`/tmp` 副本上做了 6 刀撤回变异（去掉 `Deferred` 进根、漏穿 `GcObj` 所属盒、出口改为整体先摘根、句柄载荷释放漏减计、复合局部先摘根、关掉不提前漂白检查），6 刀全部让 `lake build` 失败；向量与 `--dump-gc-cycle-cases` 逐字节一致；`case12` 全部通过。
- **退回原因：** 派生向量 `gc_cycle_audit_cases.json` 只导出节点计数和结果，缺交接单 §2 第 4 条要求的节点与边、根集合、审计器变体和逐对象观测量，`S2.6` 的 `jrt` 测试无法据此重建场景。选例偏离第 0 步确认清单，next/03 §13.3 的 `gc → handle(own) → gc` 跨界环（`Live` / `Deferred`）未覆盖。判定标签在卷首注释与代码 / README / JSON 之间不一致。任务日志 §1.1、§1.3 的 C.4 对照表用例号与实际向量错位。9 个向量状态手填 `rcField`，没有机器核对。
- **返工清单：** 见报告 §9（R1–R5），只涉及向量导出与文档，不需要改三条定理。
- **新登记台账：** [`D328`](../ledger/compiler.md#d328)（基线既有的 `case6` 锚点漂移，与本单无关）。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **返工提交：**
  - `04af848f`：`[agy-code] fix(formal): 返工补齐 B2 向量完整 Schema、24 条步进用例与四处统一 verdict 口径`（4 个文件：`formal/JennyCore/GcCycleAudit.lean`、`formal/tools/audit_axioms.lean`、`formal/vectors/gc_cycle_audit_cases.json`、`formal/README.md`；三条核心定理及证明体未改动）
  - 任务日志与本交接单返工汇总见随后的 `docs(tasks)` 收口提交
- **返工清单（R1–R5）落实摘要：**
  1. **R1（完整向量 Schema 与 `exitPlan`）**：`AuditVectorEval` / `formatAuditVectorJson` 完整导出 `graph`（`gcObjs`、`uniqueBoxes`、`handleSlots`、`shadowRoots`、`compositeRoots`）、单一真值 `auditorVariant`（7 种变体）、`exitOrder` 与结构化 `exitPlan`、以及由 Lean 同源函数现场算出的 `expected`（含逐对象 `objects[{id, marked, rc, internalInDeg, balanced}]`），经 `formal_check.ts sync --mode lean` 生成 [`formal/vectors/gc_cycle_audit_cases.json`](../../formal/vectors/gc_cycle_audit_cases.json)（**30,326 字节，24 条用例 `GCA-01`–`GCA-24`**）并与 Lean 源同批提交。
  2. **R2（补全选例对齐第 0 步 §0.6）**：`GCA-01`–`GCA-20` 与第 0 步 §0.6 逐号 1 对 1 对齐，补回 `next/03 §13.3` 跨界环 `GCA-11`（`gc0` 持 `Live h0 → gc0`，`ALL_REACHABLE`）、`GCA-12`（`Deferred h0 → gc0 ↔ gc1`，`ALL_REACHABLE`）、`GCA-13`（`Deferred` 经盒可达）、`GCA-06`（复合根重边）、`GCA-17`（`omit_all_handles`）、`GCA-20`（整环多标 `OVERMARK_MASKED_CYCLE`）；另设 `GCA-21`–`GCA-23`（定理 ③ 作用域出口三序）与 `GCA-24`（白对象所属 `Live` 句柄排除）。首轮旧用例删并理由逐条记入任务日志 §2.1。
  3. **R3（四处统一 `classifyVerdict`）**：`GcCycleAudit.lean` 卷首第 6 条、`classifyVerdict`、`formal/README.md §3.1` 与 JSON `verdictRules` 全部统一为 `AUDIT_IMBALANCE_DETECTED` / `OVERMARK_MASKED_CYCLE` / `ALL_REACHABLE` / `UNREACHABLE_CYCLE_CLEAN` 及相同优先级；新增第 4 入参 `allMarkedReachable` 以在纯函数内区分 `GCA-20` 与 `ALL_REACHABLE`，理由记入任务日志 §2.1。
  4. **R4（重写对照表对齐实际用例号）**：已同步重写任务日志 §1.1 确认项 4 与 §1.3 `S2.6` C.4 对照表（`GCA-14`–`17`/`21`–`23` 漏根、`GCA-19`–`23` 悬根、`GCA-06`–`13`/`24` 正例 + `GCA-16`–`18` 负例漏追踪、`GCA-01`–`04`/`07`/`08`/`24` 漏拆边）。
  5. **R5（零手填 `rcField` + 机器锁定）**：全部 24 条向量底层堆状态改由 `BuildOp` 步进构造或复用已证见证，由新增公开定理 `all_vector_states_reachable`（登记入 `audit_axioms.lean` 经 `X4` 审计）+ `checkHeapInvB`（经 `gcCycleProbes_ok : rfl` 归约）双重机器锁定。
- **返工后提交态实测（`04af848f`）：**
  - `node tools/formal_check.ts check --mode lean`：`X1`–`X5` 全 PASS（12 个 `.lean` 文件 0 违例、`lake build` 23 jobs 0 警告、`F0 17/17 AND F1 103/103 F2 29/29 B2 24/24 PROBES PASSED`、`X4` 9 模块 / 8711 常量 / 223 条公开定理 == 223 条登记、`X5` `gc_cycle_audit_cases.json` **30,326 字节 / 24 条用例** 逐字节一致）；
  - `npm --prefix tools run typecheck` 通过（0 错误）；`node tools/tests/formal_check_test.ts` 132/132 通过；
  - `cd compiler && node tools/regress.ts` **42 / 42 项通过**（333.9s，含四个 `*-check` 与 `E42`），`--catalog` 309/309 一致；
  - 无需更新台账（`D328` 已由验收线登记）。

## 复核结论

- **结论：** 已验收
- **验收线 / 报告：** `claude-acceptance`，[`2026-11-30_formal_b2_gc_cycle_audit_acceptance_rework.md`](../tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance_rework.md)（验收对象 `e547b15d`）
- **复核要点：** 首轮退回的 R1–R5 已全部落实。
  - 向量补齐了图、根、审计器变体、出口计划和逐对象观测量。验收线写了一个只读 JSON、不读 Lean 的独立重算脚本，24 条用例 0 处不一致，说明下游能据此重建场景。
  - 补回了跨界句柄环（`Live` / `Deferred`）等用例；判定标签四处统一；C.4 对照表已按实际用例号重写。
  - 24 个向量状态全部由 `Step` 从空堆构造，并由 `all_vector_states_reachable` 机器锁定。
  - 三条定理没有改动。
- **撤回变异：** 首轮 6 刀加新增 3 刀（向量构造器漏增计、判定分支对调、`omitDeferredHandles` 变体失效），9 刀全部让 `lake build` 失败。
- **修法性质：** 根本。本单无点名台账条目或提案，无需状态收尾；基线既有的 `D328` 仍开放。
