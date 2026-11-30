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

- [next/03](../design/specs/next/03_gc_and_managed_heap.md)：
  - §2.2 `rc` 语义不变式：强引用持有位置的完整清单含“复合值的字段、容器元素、句柄表载荷、其他托管对象或原生对象的字段”；第 1 条按类型生成计数，`own` 移交零计数；第 3 条零计数借用；第 7 条“少计即 UAF”。
  - §3：根枚举公理；§3.1 第 1、4、6、7 条（死槽置 `NULL` 时机、安全点活跃集公理、**析构与摘根的次序**）；§3.2 第 1 类同步栈帧复合局部、第 5 类句柄表（**`Live` 与 `Deferred` 表项都要追踪**）、栈闭包环境；§3.4 根种子化。
  - §6.2～§6.4 标记与后备追踪清扫：白集合 W 的定义；拆边时“指向存活对象恰好 `rc--` 一次，若归零即计数缺陷”的论证。
  - §7 `trace_fn` 合成规则 1～5、7（`heap B` 经 `MarkStack` 穿透、擦除类型描述符）。
  - §11 第 1、2、5、6 条（`MayContainStrongGc` 单一谓词；钩子只属于不含 `gc` 的类型；`in_finalizer` 期间分配不触发收集）。
- [next/05](../design/specs/next/05_handle_and_runtime_borrow.md) §2.2 表项状态 `Free → Live → Deferred → Free`，以及 `Deferred` 时对象保留的规则。
- [runtime/04](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3 `cyclic` 模式的根枚举与拆边清扫。
- [core/00](../design/specs/core/00_memory_model.md) A16（强共享边守恒）。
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
