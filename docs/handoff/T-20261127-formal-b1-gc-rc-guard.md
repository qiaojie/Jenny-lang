# T-20261127-formal-b1-gc-rc-guard：`S2.4`/`S2.5` 形式化先行——`GcRcGuard.tla` 协议模型、撤回变异杀伤与轨迹导出（B1）

- **来自 / 交给：** agy-design（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 支持自动编排（批次 `B-20261127-formal-b1-gc-rc-guard`，执行机须具备免 JVM 静态二进制 `tlc` 或本地 `java` + `tla2tools.jar`），亦支持在本地独立 worktree 手动执行后交独立验收。**与 `A1`、`A2` 零文件重叠，可立即并行开工。**
- **所属设计：** [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §3.2、§5、§6 切片 **`B1`**、§7 **Q1/Q3/Q5** 拍板结论（在 `S2.4` 开工前先行跑通）。
- **服务目标：** 紧扣 [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) §5 的 `S2.4`（统一 `rc`、`REFCOUNT_OVERFLOW`、C15 弱表）与 `S2.5`（共享路径 `KA`/`KB` 隐式守卫与可空窄化），在编码前用 TLC 穷举验证状态转移与异常回滚协议，产出不变量核对单与代表轨迹。
- **分支和起点：** 从最新 `origin/develop`（或本地最新 `develop`）创建 `orch/T-20261127-formal-b1-gc-rc-guard`（手动模式可用 `T-20261127-formal-b1-gc-rc-guard`）。
- **工作位置：** 独立 worktree，绝不触碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §2。
- **规范变更级别：** 不改现行规范（若建模中发现 `next/03` / `runtime/04` 存在协议漏洞或死锁/回滚次序矛盾，立即登记 `G-xx` 并发 `NEED_HUMAN` 呈报用户裁定——这正是形式化先行的核心产出！）。
- **结构设计卡：** 需要（按设计文档评审 `M6` 要求，第 0 步先定小世界参数边界、抽象动作 → `jrt` 原语映射表、公开观测量集合、诱捕见证轨迹选取规则与撤回变异清单）。
- **落地的提案：** 无。

## 1. 必读规范与对标条款

- [`docs/design/specs/next/03_gc_and_managed_heap.md`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)（§1、§2 统一 `rc` 与零计数 `own`、§4、§5 C15 弱引用表、§8.4 `for` 遍历 `KB` 读登记、§8.6 共享路径最后 `gc` 对象 $O$ 的 `KA`/`KB` 守卫与可空窄化引理 W）；
- [`docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) 与 [`docs/plan/archive/2026-11-26_wave2_gc_readiness.md`](../plan/archive/2026-11-26_wave2_gc_readiness.md)（两批已拍板口径 `W2-1`～`W2-11`、`Q1`～`Q11`，注意 `W2-2`：`v0.2` 不做 `E-2`/`E-3` 静态消除）；
- [`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §3.2、§5 `GcRcGuard.tla` 行。

## 2. 第 0 步（`STEP0_IMPL`）要交的东西

1. **规范条款 → TLA+ 状态与动作逐条映射表**：
   - 小世界有界常量设定（如对象池规模 `ObjIds`、根槽数 `Slots`、小上限 `RC_MAX` 以覆盖真实溢出回滚、弱表槽与代际 `GenMax`、守卫栈深度），预估可达状态空间量级；
   - 原子动作全集（分配 `Alloc`、复制增计 `Retain` 与 `RC_MAX` 溢出原子回滚抛 `REFCOUNT_OVERFLOW`、`own` 零计数移交 `MoveOwn`、`Release` 与 `rc == 0` 级联断边销毁、弱引用派生/C15 失效写回与 `upgrade`、经共享路径定位末个 `gc` 对象 $O$ 入栈 `KA` 保活 + `KB` 读/写守卫、`KB` 冲突原子回滚抛 `RUNTIME_BORROW_VIOLATION`、别名覆写中间边 `OverwriteField`、可空窄化分支保活）；
   - 核心安全不变量清单（至少含：`Inv_RcConservation` 活跃对象物理 `rc` 恒等于栈根强引用 + 存活对象强入边 + 活跃 `KA` 守卫数；`Inv_GuardNeverDangles` 任一活跃 `KA`/`KB` 目标对象物理存活；`Inv_ReadWriteExclusion` `KB` 读写互斥；`Inv_WeakUpgradeSafe` 弱柄升级绝不指向已释放或代际不符对象；`Inv_RollbackClean` 溢出或借用冲突回滚后计数与守卫栈零半途脏状态）。
2. **轨迹选取与 `jrt` 对接契约（落实设计评审 `M6`）**：
   - 定义 `formal/vectors/gc_rc_guard_traces.json` 的确定性 Schema（纯公开可观测量：动作名与参数、每步预期返回结果或故障码、可查询存活状态与弱柄 `upgrade` 结果，不耦合 `jrt` 尚未编写的私有内部字段名）；
   - 列出拟提取的 15～25 条代表轨迹（正向覆盖见证轨迹 + 溢出回滚/别名覆写 `KA` 保活/`KB` 读写冲突边界轨迹）。
3. **5 刀内置撤回变异设计**：
   - 变异 M1：撤回 `EnterGuard` 的 `KA` 保活增计 → 别名覆写使原边归零后触发悬垂访问，`Inv_GuardNeverDangles` 必红；
   - 变异 M2：撤回写路径的 `KB` 冲突检查 → 读守卫期间写入成功，`Inv_ReadWriteExclusion` 必红；
   - 变异 M3：撤回 `KB` 冲突时的已增 `KA` 回滚 → 抛 `RUNTIME_BORROW_VIOLATION` 后遗留幽灵 `rc`，`Inv_RcConservation` / `Inv_RollbackClean` 必红；
   - 变异 M4：撤回 `Retain` 触顶 `RC_MAX` 的回滚或检查 → `Inv_RcConservation` / 上限不变量必红；
   - 变异 M5：撤回对象销毁时的弱表代际推进/失效 → `Inv_WeakUpgradeSafe`（ABA）必红。
4. **`impact-predict` 代码块**（纯新增 `formal/` 文件，编译器诊断零变化）与 **`## 待裁定项`**（若发现 `next/03` 规则边界模糊或缺口立即列出；无则写“无”）。

## 3. 要做什么

1. **编写 TLA+ 模型与配置**：
   - 新建 `formal/tla/GcRcGuard.tla` 与 `formal/tla/GcRcGuard.cfg`（及用于诱捕生成代表见证轨迹的配置或辅助模型，控制在清晰紧凑的百余至两百余行规模）；
   - 新建 `formal/tla/mutations.json`（声明式描述 M1～M5 五处单点文本替换变异及各自预期违反的不变量名，供本单独立验证脚本及 `A2` 的 `formal_check.ts` `X6` 直接读取，**严禁写 `.py` 脚本**，若需本单自测运行器用纯 Node 写在 `formal/tla/check_tla.ts`，`A2` 合入时可直接复用或收敛至 `tools/formal_check.ts`；`.gitignore` 忽略 `formal/.tools-cache/` 与 TLC 临时 `states/` 目录）。
2. **导出冻结场景向量与 `S2.4`/`S2.5` 设计卡核对清单**：
   - 生成并入库 `formal/vectors/gc_rc_guard_traces.json`；
   - 新建 `formal/tla/README.md`，简洁记录：双后端运行命令（`tlc` 静态二进制 / `java -cp tla2tools.jar`）、实测探索状态数与直径、M1～M5 变异杀伤表，以及**供 `S2.4` / `S2.5` 实施单第 0 步设计卡直接逐条核对的“GC 引用计数与 `KA`/`KB` 必做防线清单”**。

## 不做什么

- 不修改 `compiler/`、`tools/preflight.ts`、`tools/orchestrator/` 或 `formal/JennyCore/*.lean`（与 `A1`、`A2` 保持 100% 物理零重叠）。
- 不把 `tla2tools.jar` 或 `tlc` 二进制文件提交进 Git 仓库。

## 完成标准

1. **TLC 全状态穷举与 5/5 变异杀伤实测**：
   - 基准模型 `GcRcGuard.tla` 经 TLC 全状态穷举退出码 `0`（0 不变量违例、0 意外死锁），提交态日志如实记录实测总状态数（distinct states）、状态图深度与耗时；
   - M1～M5 五个撤回变异体在临时副本上逐一运行 TLC，**5/5 全部精准报出预期不变量违例**（0 存活），反例步数记录入日志。
2. **轨迹向量与文档质量**：
   - `formal/vectors/gc_rc_guard_traces.json` JSON 结构合法、覆盖全部关键正向与故障回滚场景（含 `REFCOUNT_OVERFLOW`、`RUNTIME_BORROW_VIOLATION`、别名覆写下 `KA` 保活、C15 弱表失效）；
   - 仓库无遗留 `states/` 或 `.jar`/二进制未忽略垃圾文件；四个 `*-check` 与 `cd compiler && node tools/regress.ts`、`--catalog` 全绿；`node tools/preflight.ts --task T-20261127-formal-b1-gc-rc-guard --base origin/develop`（手动本地则 `--base develop`）退出码 `0`。
3. 补全任务日志 `docs/log/tasks/T-20261127-formal-b1-gc-rc-guard.md` 并在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`），提交到工作分支（编排模式下不手动 `git push`）。

## 交接单勘误（2026-11-28，`A2` 与 Wave 1 流程摩擦单合入后对齐）

1. **`formal/tla/mutations.json` 严格对齐 `A2` 已落地的 `v1` Schema，不再自建运行器**：
   - 前置工具单 [`T-20261127-formal-a2-pipeline-gates`](./T-20261127-formal-a2-pipeline-gates.md)（`A2`，[`tools/formal_check.ts`](../../tools/formal_check.ts)）已验收合入 `develop`。本单 `formal/tla/mutations.json` 必须严格遵循 [`formal/README.md`](../../formal/README.md) §4.4 的 `v1` 格式（顶层仅限 `schemaVersion: 1`、`models`、`auxiliary`、`vectorExports`，未知字段直接判 FAIL）；
   - 若使用诱捕见证轨迹的辅助配置（如 `GcRcGuardTrace.cfg`），**必须登记在 `auxiliary: [{ cfg, reason }]`**（未登记的 `.cfg` 会被 `X6` 判 FAIL）；
   - 自检与 `PREFLIGHT` 第 9 项统一运行 `node tools/formal_check.ts check --mode tla`，**不再新建冗余的 `formal/tla/check_tla.ts`**。
2. **`gc_rc_guard_traces.json` 必须配确定性导出脚本并登记 `vectorExports`**：
   - `X6` 与 `node tools/formal_check.ts sync` 强制校验两点：① `formal/vectors/` 下所有文件均在导出清单中登记（否则报“来源不明的向量”FAIL）；② 从仓库根执行 `vectorExports` 的 `argv` 时，**`stdout` 必须与 `formal/vectors/gc_rc_guard_traces.json` 逐字节一致**；
   - 本单须新建纯 Node 导出脚本 `formal/tla/export_traces.ts`（仅用 `node:*` 内建模块、零第三方依赖、兼容 `erasableSyntaxOnly`；输出 JSON **严禁含运行时间戳、耗时或临时目录路径**；若脚本内部驱动 TLC，后端探测顺序对齐 `TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` 中的 `tlc` → `java` + `TLA2TOOLS_JAR` / `formal/.tools-cache/tla2tools.jar`），并在 `mutations.json` 的 `vectorExports` 登记 `{ "vector": "gc_rc_guard_traces.json", "argv": ["node", "formal/tla/export_traces.ts"] }`；
   - 运行 `node tools/formal_check.ts sync` 生成向量后，**必须将 `formal/vectors/gc_rc_guard_traces.json` 与 `formal/tla/*` 生成源同批暂存提交**（单独暂存向量会被 `pre-commit` 钩子当场拒绝）。
3. **忽略规则写入 `formal/.gitignore`**：
   - §3.1 所述忽略规则落在 [`formal/.gitignore`](../../formal/.gitignore)（追加 `/.tools-cache/`、`**/states/` 及 TLC 运行期副产物），不改仓库根 `.gitignore`。
4. **第 0 步设计卡节名与 `S2.4-0` 现行规范对齐**：
   - 按 [`T-20261128-orch-wave1-friction`](./T-20261128-orch-wave1-friction.md) 新规，第 0 步设计卡 §2.4 原“## 待裁定项”改为 **`## 待用户裁定项`**（无则写“无”，非空必 `NEED_HUMAN`）与可选 **`## 请验收线确认项`** 两节；任务日志末尾按模板保留 `## 需留意事项（告知）` 与 `## 流程摩擦`；
   - 规范对标直接以 `S2.4-0`（`af98bc8b`）落卷后的现行 `next/03`、`core/02 §2.3.1`（含 `*g = rhs` 原位整值覆写保地址/`rc`/弱表项 + `KB` 写检查点）、`next/03 §5`（`gc(weak) T` 内建 `null` 与 C15 规范化判空）及已修正 `KA`/`KB` 笔误的 `runtime/04` 为准；
   - 本单保持纯 `formal/` 边界，不触碰 `tools/formal_check.ts`。

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行 FallbackCollectCycles】同意保留它只做模型闭环，不进 T01–T20。编码要求：① 严格按 next/03 §6.4 的次序，先失效白集合 W 的全部弱项（同时把对应弱槽的 ghostAlive 置 FALSE），再拆边、置 Dead；② W 指向 W 外存活对象的边按 §6.4 第 4 条真实 rc-- 恰好一次。当前小世界里每个对象只有 1 个 child 字段，这种边构造不出来，可以按通用写法实现，也可以加断言说明它不可达，但不能写成无条件“rc 置 0、清边”而不处理外部目标；③ 观测动作始终可执行，死锁检查实际是空检查，README 不要写“需要 Fallback 才能避免死锁”，写真实理由（防对象池被不可达环占满、缩小可达覆盖）；④ export_traces.ts 解析到的见证轨迹里如果出现 FallbackCollectCycles，要失败关闭。
- 【确认项 2 答复：放行 hasKa 加 USE_KA_RETAIN 单点开关】同意。要求 ExitGuard 是否释放 KA 只看 g.hasKa，不另读 USE_KA_RETAIN，保证 M1 是真正的单锚点撤回。基准模型下 hasKa 恒为 TRUE，README 要说明它对应 W2-2“v0.2 一律执行 KA”。
- 【确认项 3 答复：放行小世界参数】同意 ObjIds={1,2}、Slots={1,2}、WeakEntries={1}、WeakSlots={1,2}、GenMax=2、MaxGuards=2、RC_MAX=4、KB_READ_MAX=2。如果要做状态压缩，前提是 RC_MAX 溢出、KB 读满、GenMax 退役、同 ID 复用 ABA 都仍然可达；改了参数要同步更新向量 smallWorld 和 README，提交态数字（distinct states、深度、耗时）只写实测值。
- 【补强 Inv_RollbackClean，验证类】现在的定义是“lastFault≠NONE 就推出其他四条不变量”，而那四条本来就单独在检查，所以这一条没有任何独立检出能力，算不上“非同义反复”。要求：每个故障分支都写成协议变量 UNCHANGED、只改 lastFault，并在 GcRcGuard.cfg 加一条 PROPERTY 动作性质，比如 Prop_FaultAtomic == [][lastFault' /= "NONE" => UNCHANGED <<rc, child, optVal, slots, weakTable, weakSlots, guards, kbReaders, kbWriter>>]_vars。基准模型要跑通它；README 要记录一次临时实测：撤回某个故障分支的回滚后，这条性质会变红。Inv_RollbackClean 可以保留给 M3 当 expectInvariant 备选，但要在 README 如实标成“汇总性不变量”。
- 【cfg 中不变量的排列顺序】X6 固定用 -workers 1，TLC 在第一个违例状态只报 cfg 里排在最前面的那条违例不变量。所以：M1 要求 Inv_GuardNeverDangles 排在 Inv_NarrowedStillSome 和 Inv_RollbackClean 前面；M2 要求 Inv_ReadWriteExclusion 排在 Inv_NarrowedStillSome 前面（窄化守卫下 WriteInPlace(0) 会同时违反这两条）；M3、M4 两个候选都留在 expectInvariant 数组里。日志记录每刀实际被哪条不变量击中，以及反例步数。
- 【幽灵字段语义】weakSlots 的 ghostAlive 只能由本弱槽的 WeakCreate 置为 TRUE；复用 ID 的 Alloc 不能“复活”旧弱槽的 ghost。对象经 CascadeRelease 或 Fallback 死亡时，所有 ghostObj 等于该对象的弱槽都要置 ghostAlive=FALSE；C15 写回 NULL_WEAK 时 ghost 字段一并清零。否则 M5 的同 ID 复用 ABA 会被掩盖。
- 【轨迹导出与 jrt 契约】① GcRcGuardTrace.tla 不能另外手写一份动作析取列表、导致和 Next 脱节。推荐写成 TraceNext == Next /\ lastStep' = …，或者由 export_traces.ts 根据 TLC 轨迹里的动作标签加前后状态差推出动作和参数；如果确实要手写列表，就要证明它与 Next 完全等价。② §0.4.1 正文写 destroyedObjs，样例写 deadObjs，统一成一个字段名。③ 对象 ID 是按分配次序命名的模型逻辑名，不是地址。向量里不能把弱表项下标复用、对象 ID 复用、DrainPendingFree 的时机当成公开观测量来断言：next/03 §4.3 第 3 条写明归还时机不承诺，§5.3 写明反向定位属实现。DrainPendingFree 和 FallbackCollectCycles 标成模型内部动作，不列为 jrt 必须提供的原语。④ README 要写明一个有意放宽：模型允许在 FromSlot 守卫存活期间 ReleaseSlot 源槽，语言层其实会静态冻结源槽，放宽后模型反而更严。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-28
- **结果：** 按交接单 §3、2026-11-28 勘误与第 0 步核对补充全部 7 条完成 B1 形式化交付：新建 `formal/tla/GcRcGuard.tla`（539 行，含 9 条不变量 + 独立动作性质 `Prop_FaultAtomic` 与单一真值转移 `NextWith`）、`GcRcGuard.cfg`、`GcRcGuardTrace.tla`（162 行，直接复用 `NextWith`）、`GcRcGuardTrace.cfg`、`mutations.json`（严格 v1 Schema，含 M1～M5、`auxiliary`、`vectorExports`）、纯 Node 导出器 `export_traces.ts`（634 行）、`formal/tla/README.md`（含 `S2.4`/`S2.5` 必做防线清单 `GC-D1`～`GC-D10`），更新 `formal/.gitignore`，并经 `node tools/formal_check.ts sync` 生成入库 `formal/vectors/gc_rc_guard_traces.json`（64,921 字节，20 条纯公开观测轨迹：`S2.4` 10 条 + `S2.5` 10 条）。修法性质：根本 9 / 补丁 0 / 临时措施 0；无需更新台账。
- **提交：** `df0ed05b`（`feat(formal)`），随后 `docs(tasks)` 提交任务日志与本汇总。未推送。
- **验证（基于 `df0ed05b` 导出副本实测）：**
  - `GcRcGuard.tla / GcRcGuard.cfg` 经 TLC 全状态穷举退出码 `0`（0 违例、0 死锁）：`3,623,061` 生成状态、`350,652` 去重状态、深度 `22`（导出副本 `X6` 基准 59.7s）；`Prop_FaultAtomic` 独立篡改 3 步变红；单对象 `ObjIds={1}` 同 ID 复用 ABA 6 步由 M5 击红；
  - `node tools/formal_check.ts check --mode tla`（`X6`）PASS：M1 `Inv_GuardNeverDangles`（3 步，1.3s）、M2 `Inv_ReadWriteExclusion`（3 步，1.4s）、M3 `Inv_RcConservation`（3 步，1.5s）、M4 `Inv_RcBounded`（5 步，2.1s）、M5 `Inv_WeakUpgradeSafe`（5 步，1.9s），5/5 全杀；`gc_rc_guard_traces.json` 与 `export_traces.ts` 逐字节一致；
  - `export_traces.ts` 独立 `tsc --noEmit --strict --erasableSyntaxOnly` 0 错误；导出副本 `cd compiler && node tools/regress.ts` 42/42 全绿（含四大 `*-check` 与 `E42`）、`--catalog` 309/309 一致。


## 验收结论

- **结论：** 已验收
- **验收线和时间：** claude-acceptance，2026-11-28；报告 [`2026-11-28_formal_b1_gc_rc_guard_acceptance.md`](../tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md)
- **对象：** `79181ad4`（实现 `df0ed05b`）
- **要点：** 主控事实：regress 42/42、catalog 一致、impact_scan 预测外 0、X6 ✅。验收线独立复跑基准穷举：生成 3,623,061 / 去重 350,652 / 深度 22，0 违例，与实施方报数一致；复现 `Prop_FaultAtomic` 独立变红（退出码 13）。M1–M5 之外另做 10 刀撤回变异（KB 释放、KA 释放、弱项失效、`gen` 校验、退役复用、单入口写检查等），10/10 被杀。模型与 next/03 §2.2、§4.2、§5、§6.4、§8.6 逐条对标，没有自造规则。修法性质：根本 9 / 补丁 0 / 临时措施 0。不涉及台账和提案。
- **告知：** ① T05–T07 改标 S2.5，S2.4 需另写无守卫 `REFCOUNT_OVERFLOW` 单测；② KA→KB 获取次序没有不变量锁住，S2.5 需补定向用例；③ `export_traces.ts` 的小世界常量和对称约简是写死的，改参数时要同步；④ `gen` 退役时机的建模口径与规范在安全上等价；⑤ README 耗时用的是工作区口径。
