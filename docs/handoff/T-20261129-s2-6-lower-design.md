# T-20261129-s2-6-lower-design：`S2.6` 结构设计卡——共用降级层 `backend/lower/`、`jrt` 审计模式与四项独立审计（只写设计，不写代码）

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-high`，按[实施 SOP](../rules/implementation_sop.md) §4.2 对照 `HEAD` 评审）
- **执行模式：** 自动编排，批次 `B-20261129-s2-6-lower-design`，一单，**纯文档**（不进 `STEP0_IMPL`；本单的“实施”就是写设计卡，验收线做设计评审）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261129-s2-6-lower-design`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 不适用（`step0_required: false`）。
- **结构设计卡：** 本单的交付物，路径固定为 `docs/plan/archive/s2_6_lower_layer_design.md`（新建；S2.6 后续各实施单共用，同 `S2.3-2` 的 [`s2_3_2_arena_jrt_design.md`](../plan/archive/s2_3_2_arena_jrt_design.md) 做法）；任务日志放双向链接（[协作规范](../rules/agent_collaboration.md) §4 起草自查第 4 条）。
- **规范变更级别：** 无（不改规范；发现规范空白或矛盾写进卡里的“待用户裁定项”）。
- **落地的提案：** 无。

## 开跑前待用户确认

- [x] **`B2` 前置**（用户 2026-11-30 选 **A**，见文末“用户已定”）：[形式化协同设计](../design/tools/formal_pipeline_integration_design.md) §6 阶段 B（2026-11-27 用户拍板）要求 `B2` `formal/JennyCore/GcCycleAudit.lean`（异构图步进守恒、跨堆环充要判据、“先析构后摘根”定理，导出 `gc_cycle_audit_cases.json`）**在 `S2.6` 结构设计卡评审前落地**。起草时 `B2` 尚未开工、交接单未起草。本单的验收就是设计卡评审，编排器会一口气从写卡跑到评审，中间停不下来。推荐 **A**：先起草并跑 `B2`，`B2` 合入后再开本单，卡里直接引用已证定理与导出向量。备选 **B**：本单先开跑，卡里给 `B2` 留引用位；验收线评审时 `B2` 尚未合入则判“不通过（前置未满足）”，`B2` 合入后再派复核单——等于改了 2026-11-27 的排期，需你明确同意。

确认后移除上面的注释标记、把该项勾成 `[x]`（或写明改选），结论写进“用户已定”。

## 背景

`S2.6` 要把“哪些值是 GC 根、复合宿主怎么追踪”这类与后端无关的降级逻辑，从 `backend/js/gen.ts`（6,111 行）里抽成后端中立的 `compiler/src/backend/lower/`，JS 参考后端与将来的 C99 后端（`M0.2.3`）共用；同时给 `jrt` 加审计模式，用独立算出的真值核对四项：漏根、悬根、漏追踪、漏拆边都为 0。这是第一次新建跨后端的模块、定导入方向，计划里写明“结构设计卡先行”（[S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §5、[全局实施计划](../plan/next_full_implementation_plan.md) `S2.6` 行）。卡评审通过、用户确认拆单后，再按卡起草实施单。

## 设计卡必须回答的问题

除[实施 SOP](../rules/implementation_sop.md) §4.2 的四项必备内容（基准 `HEAD` 与带 `文件:行号` 的现状断言；按[架构指南](../rules/compiler_architecture_guide.md) §1 逐阶段核对下游消费方、无平行表 / 无裸名索引；同类 AST 节点构造与浅拷贝的 grep 触点清单；编号的必做失败关闭防线清单）外，逐条回答：

### A. 现状盘点（附 `文件:行号` 与实测输出）

1. `gen.ts` 现在怎样发射 `gc` 局部、临时值、复合宿主、闭包环境的计数与析构（`S2.4-3` / `S2.5` 落地的部分），哪些逻辑与后端无关、应当迁到 `lower/`，哪些是 JS 专属、留在 `backend/js/`。
2. `compiler/runtime/gc_rt.ts` 已有的 `JnGcHeapDomain`（`destroyQueue`、`pendingFree`、弱表、`KA` / `KB` 访问侧表）与 next/03 §2.4 结构体字段逐项对照：哪些已有、哪些审计模式要新增（影子帧链、复合根链、`MarkStack` 工作栈）。
3. `lower/` 需要的输入（Core AST、定型注解 `ty` / `inst`、`MayContainStrongGc` 等谓词）现在定义在哪个目录；若在 `verify/` 下，给出不违反“`lower/` 禁止 import `verify/`”的方案（例如把纯类型 / 谓词定义下沉到中立位置），并列出要移动的文件与全部引用点。

### B. `backend/lower/` 模块设计

1. 目录与文件划分、对外 API（签名级），至少含 `gc_roots`（影子帧槽位布局）与 `gc_typeinfo`（`trace_fn` / `detach_fn` 描述符）。
2. **`gc_roots`**：按 next/03 §3.1 定每个函数的影子槽布局——具名 `gc T` 局部；借用形参 v0.2 一律进本帧槽（第 5 条，`W2-4`）；跨越分配安全点的无名临时值（第 6 条安全点活跃集公理：实参中间值、返回中值、方法链临时接收者、构造中已求值字段等，逐类给出识别方法）；死槽不晚于其后首个分配安全点置 `NULL`（第 4 条）；作用域退出逐变量先析构再摘根、两步之间无安全点（第 7 条）。
3. **`gc_typeinfo`**：`MayContainStrongGc` 只有一个来源（next/03 §11 第 1 条 GC-16，与“是否登记复合根”“是否生成 `trace_fn`”同一谓词）；按 next/03 §7 `trace_fn` 全类型合成法则给出描述符形状；next/03 §3.2 五类复合根宿主逐类写明 v0.2 是否在范围（第 4 类 `@tls static` 依赖 `D274`、第 6 类纤程局部区依赖 `v0.4` 并发，不在范围的写明失败关闭方式）；栈闭包环境与擦除载体（`heap dyn` / `heap fn` / `gc dyn` / `gc fn`）怎么处理。
4. **导入方向守卫**：`lower/` 禁止 import `verify/` 与 `backend/js/`；写明由哪个常驻门禁执行（`regress` 新增项、`preflight` 项或 `tools/tests`），守卫失败的报错形式。
5. `backend/js/gen.ts` 怎样消费 `lower/` 的输出（调用时机、数据结构），迁移后 `gen.ts` 里不得留第二份根布局或谓词判定（单一真值源）。

### C. `jrt` 审计模式与四项独立审计

1. 审计模式数据结构：影子帧链、五类复合根链（v0.2 范围内的几类）、`MarkStack`、弱表、析构队列，与 next/03 §2.4 `JnGcHeapDomain` 逐项对应（作为 `C99-1` 原型）；默认关闭还是常开、对 `regress` 耗时的影响（目标值，待实测）。
2. 四项审计各自的精确定义与判定方法：漏根、悬根、漏追踪、漏拆边。**真值必须由 `jrt` 独立计数与通用遍历算出，不复用 `lower/` 生成的描述符**（全局实施计划护栏 `G1`）；写明 `jrt` 从哪里拿到“所有活对象与真实强边”。
3. 触发点：压力模式在每个分配安全点做一次审计；正常模式的触发方式。
4. 与 `B2` 的衔接：引用 `GcCycleAudit.lean` 已证定理（步进守恒、跨堆环充要判据、先析构后摘根）作为判据规格，说明 `gc_cycle_audit_cases.json` 怎样被 `tests/runtime/`（`E18`）消费；卡里的审计判据与定理陈述逐条对应。
5. **守卫点位调试审计报告**（next/03 §8.6 第 10 条：列出全部隐式守卫点位——路径、能力、是否已消除；`S2.5` 用户确认顺延到 `S2.6`）：输出形式、由 `lower/` 还是 `gen.ts` 产出。
6. **标准黄金事件流格式**：冻结 schema（事件种类、字段、版本号、存放位置），供 `C99-3` 双后端差分使用；写明 `jrt` 何时输出。

### D. 与 `S2.7` 的边界

审计需要按 `trace_fn` 做一次标记遍历，`S2.7` 的后备追踪器也要标记遍历。写明 `S2.6` 实现到哪一步、`S2.7` 怎样复用（不得写出两套标记遍历）；`T17`（域结束残余对象判失败）由 `S2.7` 退役，本卡不动。

### E. 拆单与验证计划

1. 建议把 `S2.6` 拆成几张实施单（每单范围、文件归属、依赖顺序、能否并行），每单的 G2 先红矩阵（复合根宿主全矩阵：结构体、数组、容器、闭包盒、`dyn`、`handle` 载荷）与撤回变异计划（如撤回某类槽位登记 → 漏根审计变红；撤回某宿主 `trace_fn` 一条边 → 漏追踪变红；死槽不置 `NULL` → 悬根变红；撤回 `detach_fn` → 漏拆边变红）。
2. 预计 `impact_scan`：本切片不应改变任何静态诊断；若迁移会改，逐条列出。
3. 预计改动的 `library/`、`benchmarks/`：应为 0。

### F. 确认项分两节写

`## 待用户裁定项`（必写，没有写“无”；非空即触发 `NEED_HUMAN`）与 `## 请验收线确认项`（可选，逐条写依据），口径同[实施 SOP](../rules/implementation_sop.md) §4.2。

## 必读

- next/03 §2.4、§3（全节）、§6、§7、§8.6 第 10 条、§11 第 1 条、§12；附录 B 第 5、6 条（`W2-4` 已关闭）；
- [runtime/04](../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3；core/05 托管堆卡片；
- [GC 排雷报告](../plan/archive/2026-11-26_wave2_gc_readiness.md) §6（`W2-4`）、§9；
- [形式化协同设计](../design/tools/formal_pipeline_integration_design.md) §5 `GcCycleAudit.lean` 行与 §6 阶段 B；
- [全局实施计划](../plan/next_full_implementation_plan.md) `S2.6` / `S2.7` 行与 §4.2 `C99-0` / `C99-1`；[S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §5；
- [`S2.5` 任务日志](../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md) §3（守卫数据结构与织入点，设计卡写法可参照）；[`S2.3-2` 共用设计卡](../plan/archive/s2_3_2_arena_jrt_design.md)（多单共用卡的先例）；
- [实施 SOP](../rules/implementation_sop.md) §4.2；[编译器架构指南](../rules/compiler_architecture_guide.md) §1、§2.6、§5。

## 不做什么

- **不写实现代码**：可以在导出副本上做一次性原型测量（如统计 `gen.ts` 中 `gc` 相关发射点、试跑审计开销），原型不提交，数字写进卡里并注明“原型实测”；
- 不改规范、真值源、编译器、运行时、语料；
- 不起草 `S2.6` 实施单（卡评审通过、用户确认拆单后另行起草）。

## 需要停下来问（`NEED_HUMAN`）

- 卡里的 `## 待用户裁定项` 非空；
- 规范之间（next/03、runtime/04、core/05）在根布局、复合根宿主或审计判据上互相矛盾；
- 抽层需要移动 `verify/` 下的类型定义且影响面超出 `S2.6` 合理范围。

## 完成标准

1. `docs/plan/archive/s2_6_lower_layer_design.md` 写完，覆盖上面 A～F 与 SOP §4.2 四项必备内容；全部现状断言带 `文件:行号` 且基于卡首写明的基准 `HEAD`。
2. 任务日志 `docs/log/tasks/T-20261129-s2-6-lower-design.md` 含与设计卡的双向链接、“## 需留意事项（告知）”与“## 流程摩擦”。
3. `node tools/preflight.ts --task T-20261129-s2-6-lower-design --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0。纯文档单，不要求跑 `regress` 与 `fuzz`（`preflight` 自带的检查照常）。
4. 本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线评审要点（给 `claude-acceptance`）

按[实施 SOP](../rules/implementation_sop.md) §4.2“谁写、谁评”：在导出的 `HEAD` 副本上抽查卡里的 `文件:行号` 断言（至少 10 处，覆盖 A 节每一条）；核对四项必备内容齐全；核对审计真值确实独立于 `lower/`（护栏 `G1`）；核对与 `B2` 定理的对应；核对拆单方案的文件归属不重叠或已写明合入顺序。结论写评审报告 `docs/tests/<日期>_s2_6_lower_design_review.md`。

## 完成后

1. 全部改动提交到 `orch/T-20261129-s2-6-lower-design`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261129-s2-6-lower-design` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 用户已定

- **`B2` 前置（2026-11-30，用户选 A）**：先跑 `B2` [`T-20261130-formal-b2-gc-cycle-audit`](./T-20261130-formal-b2-gc-cycle-audit.md)（批次 [`B-20261130-formal-b2-gc-cycle-audit`](../orchestrator/batches/B-20261130-formal-b2-gc-cycle-audit/plan.md)），**`B2` 验收合入 `develop` 并推送后再开本批次**；设计卡 C.4 直接引用 `B2` 已证定理与导出向量 `formal/vectors/gc_cycle_audit_cases.json`。不改 2026-11-27 拍板的排期。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行方与日期**：`agy-code`（2026-11-30）
- **交付物与提交**：
  - 结构设计卡 [`docs/plan/archive/s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md)（`760c8533`，746 行，基于 `HEAD = b00515e9` 覆盖 A～F 全部问题、SOP §4.2 四项必备内容与 `FC-1`～`FC-16` 失败关闭清单）；
  - 任务日志 [`docs/log/tasks/T-20261129-s2-6-lower-design.md`](../log/tasks/T-20261129-s2-6-lower-design.md)（含双向链接、需留意事项与流程摩擦）。
- **结论摘要**：`## 待用户裁定项` 为“无”；`## 请验收线确认项` 列 5 项工程口径供评审确认；无需更新台账；未改动任何规范、真值源、编译器、运行时、语料、标准库或基准。
- **自检验证**：设计卡 70 处核心 `文件:行号` 断言经自动化脚本核对一致；提交态 `docs_audit` 失效链接 `0`，`preflight` 退出码 `0`。

## 验收结论

- **结论：** 退回返工
- **验收方与日期：** `claude-acceptance`（2026-11-30），报告 [`2026-11-30_s2_6_lower_design_acceptance.md`](../tests/2026-11-30_s2_6_lower_design_acceptance.md)。
- **核对结果：** `B2` 前置已满足；约 60 处 `文件:行号` 断言抽查全部一致；SOP §4.2 四项必备内容齐全；`B2` 定理与 24 条向量的字段对应正确；四单拆分有依赖先后，文件归属无冲突。
- **退回原因（设计卡文字返工，不改代码）：**
  1. **R1**：悬根判据 ② 按 `TrueDirectRoots` 判齐，过严。`W2-4` 规定登记的借用形参（如 `f(a.b)`）所指对象可达但不是直接根，会被误报。应改为对齐 `TrueReachable`（`B2` 的 `M' ⊆ Reachable` 前提），另给 `jrt` 侧的槽绑定核对；
  2. **R2**：独立真值漏了途中值。压力模式在 `gcAlloc` / `gcFn` 前审计时，载荷与环境只是 JS 实参（`gc_rt.ts:301-315`、`jrt.ts:1358`），步进守恒校验会误断言。需列全途中持有者，并说明 `jrt` 侧怎样纳入真值；
  3. **R3**：`E43` 规则与 `runtime/arena_rt.ts:30` 现有的 `import type` 冲突；
  4. **R4**：`sema/type_subst.ts` 的抽取漏了 `replaceProjHead`（`type_utils.ts:166`）和 `intLitValue`（`:447`）两个依赖；
  5. **R5**：新增的 `GC_AUDIT_*` 在 `tools/ref_exec.ts` 差分分类里的归属没写，文件也没归入任何实施单；
  6. **R6**：`B2` 模型里影子槽计入 rc，而借用槽不持 rc，这层抽象映射与 `E18` 回放构图的规则没写明。
- **请验收线确认项答复：** 第 1、2、4、5 项确认（各附补充）；第 3 项（默认 `"normal"`）在 R1、R2 修正前暂不确认。

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行方与日期**：`agy-code`（2026-11-30 返工轮）
- **交付物与提交**：
  - 结构设计卡 v2 [`docs/plan/archive/s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md)（`b37e0764`，782 行）；
  - 任务日志 [`docs/log/tasks/T-20261129-s2-6-lower-design.md`](../log/tasks/T-20261129-s2-6-lower-design.md)（已补全返工对照表、实测验证与需留意事项）。
- **逐项返工关闭摘要**：
  1. **R1（悬根判据与 `W2-4` 兼容）**：悬根条件 ② 改为 `!TrueReachable.has(o)`（对齐 `B2` `:5863`/`:6865` `M' ⊆ Reachable(s)`，零误报 `W2-4` 借用形参与借用模式绑定）；同时在 `JnGcShadowFrame` 新增 `jrt` 侧 `boundCells: (Cell | null)[]`，新增悬根条件 ③ 独立核对死槽未置 `NULL`（`STALE_SLOT_NOT_NULLED`）与 `mut p: gc T` 覆写失同步（`STALE_SLOT_MISMATCH`），同步更新 `FC-8`、`FC-15` 与 `M3`。
  2. **R2（独立真值 5 类途中持有者闭环）**：在 §3.5、§4.2.A 与 §4.3 全量盘点 `gcAlloc` 载荷、`gcFn` 闭包 `env`、`rt.box`/`rt.newHandle`、`emitReturnCode` 返回中值与 `own` 实参移交共 5 类途中持有窗口——`gen.ts` 走 `rt.gcAllocFromLoc`/`rt.gcFnFromLoc` 先入 `rt.temps` 再审计，`Runtime` 自建独立 `returnTransitStack`（绝不读 `lower/` `__ret_slot`，严格保 `G1`），单测直调 `gcAlloc`/`gcFn` 经 `pendingValues` 纳入真值。
  3. **R3（`E43` 与 `arena_rt.ts:30` 兼容）**：§3.4 与 `FC-1` 明确 `lower_import_guard.ts` 区分 `import type` 与值导入——`runtime/{gc_rt,gc_audit,golden_stream}.ts` 仍零 `src/**`；`runtime/arena_rt.ts` 禁一切 `src/**` 值导入及 `src/{verify,backend,sema}/**` 全部导入，仅放行来自 `src/core/**` 的纯 `import type`（兼容 `arena_rt.ts:30`）。
  4. **R4（`sema/type_subst.ts` 完整依赖与消费方）**：§1.4 与 `S2.6-1` 完整迁出全部 7 符号（`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead`、`substTypeParamsStatic`、`intLitValue`），全仓共 38 个不重复文件（含 15 处 `type_subst` 消费方），并显式注明历史脚本 `compiler/tools/decl_split_manifest.ts` 不改动。
  5. **R5（`GC_AUDIT_*` 差分与 Fuzz 分类 + 归属 `S2.6-3`）**：§2.1、§4.2.C、§4.1、§7.1 明确绝不将 `GC_AUDIT_*` 加入 `CAPTURE_TAGS`/`ARENA_CAPTURE_TAGS`，在 `corpus.ts` 增 `isGcAuditViolation`，`ref_exec.ts`（`:208-211`、`--neg`/`--neg-arena`）与 `fuzz.ts`（`:1364-1375`）一律抢先归入 `auditDefects` 并强制退出码 `1`（严禁计入 `rejectedBad`/`knownGap`）；明确 `S2.6-2b` 默认 `gcAuditMode: "off"`、`S2.6-3` 归属 `corpus.ts`/`ref_exec.ts`/`fuzz.ts` 并同步翻转默认 `"normal"`。
  6. **R6（`B2` `shadowInDeg` 抽象映射与 `E18` 回放）**：§4.4.A 写明 `GcCycleAudit.lean:338, 354` `shadowSlots` 对应 `jrt` 拥有单元，而 `W2-4` 借用槽不持 `rc` 落在 `shadowInDeg` 之外且保 `M' ⊆ Reachable(s)`；§4.4.B 规定 `E18` 回放每条 `shadowRoots`/`compositeRoots` 必须同步创建 `rt.scopes` 拥有 `Cell` 并绑定 `boundCells`，保 `FC-14` 守恒。
  7. **确认项 #3 补充**：§4.1、§4.3 与确认项 #3 显式明确 `S2.6-3` 起 **`jenny run` CLI 与 `Runtime`/`regress`/`ref_exec`/`fuzz` 一并默认开启 `gcAuditMode: "normal"`**（零非 GC 税，支持 `--gc-audit=off|normal|stress` 覆盖）。
- **结论与验证**：纯文档返工（未改动任何代码、规范、真值源、语料、标准库或基准）；无需更新台账；新增行号断言全部在 `5f469358` 上逐行实测一致；`docs_audit` 与 `preflight` 均于提交态校验通过。

## 复核结论

- **结论：** 退回返工
- **验收方与日期：** `claude-acceptance`（2026-11-30），报告 [`2026-11-30_s2_6_lower_design_acceptance_rework.md`](../tests/2026-11-30_s2_6_lower_design_acceptance_rework.md)。
- **上轮项：** R1、R3、R4、R5、R6 关闭（R6 附一处措辞勘误：只读借用形参 cell 实际是 `owned = true`、值为 `Loc`）；R2 部分关闭。
- **新发现 R7（与 R2 同根因）：** 审计真值仍漏“析构途中”的值。`jrt` 的 `exit` 先弹出作用域再逐个析构（`jrt.ts:1886`），`tend` 先弹出临时值再析构（`:3401`），`assign` 的旧值在析构时只剩 JS 局部变量（`:1999-2004`），`dropValue` 先运行钩子后释放字段。卡 §4.3 自己规定栈上 `drop` 钩子里的分配要做压力审计，这些窗口会让步进守恒校验和悬根判据 ② 误报，先红矩阵第 ⑳ 格和变异 `M6` 因此无法区分对错。
- **要求：** 不再逐个列举窗口，改为写一条结构性不变式（任何持有 rc 份额的存活值，在审计点上都必须能从 `jrt` 自有登记处找到），并说明 `jrt` 怎样从单一入口保证这一点（例如由 `dropValue` 自己维护“析构中”登记）。同时写明部分析构值的计数口径和对应的失败关闭防线。按铁律 5，同根因第二次出现，结构方案需请用户确认。

---

## 人工决策记录（Q1：第 2 轮验收仍要求返工，未满足自动续返工条件）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 按建议处理
- **拍板人与时间：** human，2026-11-30 22:44:23 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261129-s2-6-lower-design/decisions/T-20261129-s2-6-lower-design_Q1.md`

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行方与日期**：`agy-code`（2026-11-30 第 2 轮返工，按用户决策 Q1 选 A 执行）
- **交付物与提交**：
  - 结构设计卡 v3 [`docs/plan/archive/s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md)（`eea9f4cd`，808 行）；
  - 任务日志 [`docs/log/tasks/T-20261129-s2-6-lower-design.md`](../log/tasks/T-20261129-s2-6-lower-design.md)（已补全第 2 轮返工结构方案对照、实测验证与 `S2.6-2b` 影响面告知）。
- **逐项返工关闭摘要**：
  1. **R7 结构性不变式 `JRT-INV-1` 与单一入口（§4.2.A、§3.2.B.4、§3.5、§4.3）**：取消逐窗口列举，建立 `jrt` 强边所有权单一归属分区公理——任一静止安全点上每个持 `rc` 份额的存活 `Value` 必且只归属于 `jrt` 自有的五处互斥登记处之一（`rt.scopes`、`rt.temps`、`rt.htab` `Live`/`Deferred`、`domain.liveObjs`、`rt.inFlightOwners`，零 `lower/` 依赖）；从单一入口强制保障：① `exit`（`jrt.ts:1885-1905`）、`tend`（`:3399-3411`）、`dropCell`（`:1982-1992`）改为“先析构再移出”（drop-then-pop，传 `alreadyTracked = true`、`finally` 置 `moved`/`dead` 并原子摘根）；② `dropValue(v, site, alreadyTracked = false)`（`:2802-2954`）默认自动压入/弹出 `rt.inFlightOwners`（无遗漏覆盖 `assign` `:1995-2005`、`lwrite` `:2043-2063`、`gcOverwriteInPlace` `gc_rt.ts:612`、`finishHandleDestroy` `:1759-1767` 及全部其余脱离值析构点），`dropDetachedCells` 统一覆盖 `vec`/`clearVec`/`truncateVec`（`:2882, 3073, 3110`），同步明确脱离复合旧值在 `dropValue` 期间的瞬态复合根保活；③ 非析构在途交接（`emitReturnCode` `pushReturnTransit`、单测直调 `gcAlloc`/`gcFn`）统一复用 `rt.inFlightOwners`。
  2. **R7 部分析构值精确计数口径（§4.2.A 机制 4）**：全分支统一“先传 `alreadyTracked = true` 递归、再在 `finally` 置移出标记”——钩子阶段全字段计入；`rec` `:2839` 的 `v.mv.add(name)` 移至 `finally`，`enum` `:2866` 补齐 `v.mv` + `finally`，`box`/`slotbuf`/`res`/`hfn` 同步在 `finally` 置移出/置空，`vec` 走 `dropDetachedCells`，全部与 `jrtExtractTrueGcSlots` 已识别标记一一对齐，零漏计、零重复计数。
  3. **R7 新增失败关闭防线 `FC-17` 与 `FC-14` 更新（§4.2.A、§6）**：真值守恒前置校验优先于四项 `GC_AUDIT_*` 比对执行；失配立即中断并抛 `host.assertion("GC_AUDIT_TRUTH_INCONSISTENT: ...")`（区分 `TrueTotalInDeg < rc` 漏记与 `TrueTotalInDeg > rc` 重复计数/移出标记滞后），绝不误报成 `GC_AUDIT_*`。
  4. **R7 先红矩阵第 ⑳ 格与变异 `M6` 补正例（§7.2、§7.3）**：第 ⑳ 格明确 4 类析构钩子正例（含同域前序变量 `a: gc T`、`tend`、`assign` 覆写复合旧值、嵌套复合字段）均须压力审计 0 报告通过；`M6` 要求先验证正例 0 报告通过、撤回变异后才精准报 `GC_AUDIT_MISSED_ROOT` / `use_after_free` / `double_free`。
  5. **R7 `S2.6-2b` 影响面如实标注（§0、§2.1、§7.1）**：删除 `jrt.ts`“薄接线/薄胶水”表述，明确 `S2.6-2b` 含 `jrt.ts` 析构路径语义层重构，触及 `E18`、`E20`～`E24` 全量执行路径与 `fuzz`。
  6. **R6 措辞勘误（§4.4.A）**：修正为“只读借用形参 `Cell` 实际为 `owned = true`、槽值为 `Loc`（`gen.ts:1702, 1704`），`mut`/`self` 为 `owned = false`、槽值为 `Loc`，两者经 `jrtExtractTrueGcSlots` 均产出 0 条强边，落在 `B2` `shadowInDeg` 模型之外”。
- **结论与验证**：纯文档返工（未改动任何代码、规范、真值源、语料、标准库或基准）；无需更新台账；全部新增行号断言在 `fd81fbca` 上逐行实测一致；`docs_audit` 与 `preflight` 均于提交态校验通过。

## 复核结论

- **结论：** 已验收
- **验收方与日期：** `claude-acceptance`（2026-11-30，第 2 轮返工复核），报告 [`2026-11-30_s2_6_lower_design_acceptance_rework2.md`](../tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md)。
- **核对结果：** 按用户决策 Q1（选 A），R7（与 R2 同根因）已改为结构性不变式 `JRT-INV-1` 加单一入口方案：`dropValue` 默认自动登记进 `inFlightOwners`；`exit` / `tend` / `dropCell` 先析构再移出；部分析构时移出标记统一放进 `finally`；另加 `FC-17` 诊断隔离，真值失配报 `GC_AUDIT_TRUTH_INCONSISTENT`，不再误报为 `GC_AUDIT_*`。验收线逐个核对了 `jrt.ts` / `gc_rt.ts` 全部 25 个 `dropValue` 调用点，既没有重复登记，也没有遗漏。修法性质为根本解决。R1、R3～R6 维持关闭；请验收线确认项 5 项全部确认。
- **小笔误（不阻塞）：** 机制 2 把 `:6177` 标成 `discard`、把 `:3515` 标成 `dropVal`；实际 `:3514-3515` 是 `discard`，`:6177` 是 `consumeMatchHost`。请在起草 `S2.6-2b` 交接单时更正。
- **后续：** 拆单方案（`S2.6-1` → `2a` ∥ `2b` → `3`）须经用户确认后再起草实施单；`S2.6-2b` 属于 `jrt` 析构路径的语义重构，G4 须跑全量回归和新种子 `fuzz`。
