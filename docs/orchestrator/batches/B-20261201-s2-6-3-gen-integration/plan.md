# 批次 `B-20261201-s2-6-3-gen-integration` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-s2-6-3-gen-integration | S2.6-3 gen.ts/run.ts 全量接入共用降级层（影子帧、复合根、类型索引、守卫改读 guardSites 退役 T18）、D330、GC_AUDIT_* 差分分类与审计默认翻转为 normal | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261201-s2-6-3-gen-integration | [交接单](../../../handoff/T-20261201-s2-6-3-gen-integration.md) · [流水](runs/T-20261201-s2-6-3-gen-integration.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-s2-6-3-gen-integration | 【流程摩擦·claude-acceptance·独立验收与对齐基准】jenny run CLI 没有运行 .jni 测试区 test 块的入口（--all 只驱 | 低 | 已处理 | [issues/T-20261201-s2-6-3-gen-integration.md](issues/T-20261201-s2-6-3-gen-integration.md) | — |
| P02 | T-20261201-s2-6-3-gen-integration | 验收线退回（含健全性缺陷 2 个，自主返工）：缺陷 A：无名临时（temp_arg 影子槽与 stack_temp 复合根）被 own 实参或 gc 字段覆写消 | 高 | 已处理 | [issues/T-20261201-s2-6-3-gen-integration.md](issues/T-20261201-s2-6-3-gen-integration.md) | — |
| P03 | T-20261201-s2-6-3-gen-integration | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词要求长命令在前台跑完、不用后台任务，但 Bash 工具单条前台命令默认 120 秒 | 低 | 已处理 | [issues/T-20261201-s2-6-3-gen-integration.md](issues/T-20261201-s2-6-3-gen-integration.md) | — |
| P04 | T-20261201-s2-6-3-gen-integration | S2.6-3 返工复核：缺陷 B（Vec 脱离元素镜像根）和缺陷 C（异常出口弹帧）已根治；缺陷 A 在关联函数 own：S2.6-3 首轮验收退回了三处缺陷： | 高 | 已处理 | [issues/T-20261201-s2-6-3-gen-integration.md](issues/T-20261201-s2-6-3-gen-integration.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261201-s2-6-3-gen-integration | 健全性红线：S2.6-3 返工复核：缺陷 B（Vec 脱离元素镜像根）和缺陷 C（异常出口弹帧）已根治；缺陷 A 在关联函数 own | 已拍板 | 选 A：结构性修复 | [decisions/T-20261201-s2-6-3-gen-integration_Q1.md](decisions/T-20261201-s2-6-3-gen-integration_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，是 Wave 2 `S2.6` 四单里的最后一单。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；不走第 0 步，结构设计卡已经验收，`S2.6-2a`（降级层）和 `S2.6-2b`（`jrt` 审计）都已验收合入。本单是 `S2.6` 里改动面最大的一单，实施限时 4 小时、验收限时 2 小时。

#### 任务：`T-20261201-s2-6-3-gen-integration` —— 让编译出来的程序真正用上降级层，把 GC 审计默认打开

- **要解决什么问题？**
  - 2a 已经算出“每个函数哪些 `gc` 引用要当根、每种类型哪些字段指向 `gc` 对象”，2b 已经让 `jrt` 能独立核对这些结论。但 JS 后端 `gen.ts` 还没用上 2a 的结果，所以审计一直关着（`"off"`），四项审计还没在真实程序上跑过。
  - `gen.ts` 里还留着 11 个守卫分析函数的旧副本（临时措施 `T18`）。
  - 2b 验收时发现：`jenny run` 自动驱动构造参数时，暂存的 `gc` 对象不在 `jrt` 的登记处里（`D330`）。审计一打开就会误报，必须先修。
- **打算怎么做？**
  - **接入：** `gen.ts` 在发射代码前调用一次降级层，按计划给用到 `gc` 的函数发影子帧、复合根登记和返回中值保活，分配点带上类型索引。不含 `gc` 的程序，生成代码不变。
  - **守卫只留一份：** 守卫改为读降级层的点位表，删掉 `gen.ts` 的 11 个旧函数，退役 `T18`。守卫报告的位置口径以现有运行期报错为准，现有报错文案一字不改。
  - **修 `D330`：** 驱动构参时，在建的值始终挂在 `jrt` 登记处里，不在审计一侧打特判。
  - **差分分类：** `GC_AUDIT_*` 一律算“编译器或运行时自己的缺陷”，在 `ref_exec` / `fuzz` 里单独记一桶并直接判失败，不能被当成“负例被成功拦截”。
  - **默认翻转：** `Runtime`、回归、差分、`fuzz`、`jenny run` 的审计默认值统一改成 `"normal"`（抽样审计）；新增 `--gc-audit`、`--gc-guard-audit`、`--golden-events` 三个调试开关。
  - **测试：** 设计卡 20 格矩阵逐格写成真实 `.jn` 程序，在最严的 `"stress"` 档下 0 报告；落 2～3 份黄金事件流夹具，供以后 C99 后端对拍。
- **会有什么影响？**
  - 目标是现有程序的结果、析构顺序、报错一点都不变。要改任何现有期望就停下问你。交接单要求跑一次 `zero_diff` 零差异检查。
  - 默认开抽样审计会让含 `gc` 的测试变慢，设计卡目标是全量回归增量 < 5%（待实测）。超了就如实报给你，不许私自调低抽样频率凑数。
  - 交接单列了 11 刀撤回变异，还要求实施方用新种子跑 `fuzz`（默认档和 `"stress"` 档各一次）。`--full --with-cli` 由主控预检代跑。
- **不做什么？** 不做后备追踪和域结束（归 `S2.7`），`T17` 不动，不改描述符和事件流格式，不新增回归编号，不改规范。
- **排期提醒：** 轨 B 的 `JrtProfiler A1`（批次 [`B-20261201-jrt-profiler-a1`](../B-20261201-jrt-profiler-a1/plan.md)，未开跑）也改 `run.ts` 的 `runOneInner`、`jenny.ts` 的 `run` 子命令和 `jrt.ts`，和本单不能同时跑。建议先跑本单（`S2.7` 在等它），`A1` 之后开跑，它带第 0 步，会按实时 `HEAD` 重新核对行号。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261201-s2-6-3-gen-integration`。

#### 详细文档链接
- 交接单：[T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)
- 结构设计卡：[s2_6_lower_layer_design.md](../../../plan/archive/s2_6_lower_layer_design.md) §3.5、§4.1、§4.2 C、§4.3、§4.5、§4.6、§5.2、§6、§7
- 上游验收报告：[2a 返工 2](../../../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md)、[2b 返工](../../../tests/2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-12-01 19:30:50 +09:00）

- **做了什么**：已经把托管堆共用降级层完整接进参考后端和运行驱动，删掉了旧的重复守卫分析代码（退役 T18），顺带彻底修好了自动驱动构参漏挂根的问题（D330），并把运行期 GC 审计默认档位统一打开为 normal、让任何 GC 审计报错都单独硬失败而不再混进普通反例。全量 44 项回归、新种子 3000 轮普通与压力模糊测试、影响面零变化检查和 11 刀撤回变异全部一次打通，整套回归耗时只增加了 1.8%，20 格压力矩阵跑完只要 0.32 秒。现在已经自检收口，可以交给独立验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2h53m · 测试耗时 0s · Token 3.03M（in 2.57M / out 456.9k / think 152.5k / cache 105.05M） · 1 轮
- **相关产出**：提交 `fb4eae79` · [docs/log/tasks/T-20261201-s2-6-3-gen-integration.md](../../../log/tasks/T-20261201-s2-6-3-gen-integration.md) · [docs/handoff/T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)

#### 步骤 2：主控预检与全量回归（2026-12-01 19:38:15 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-6-3-gen-integration。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m19s
- **相关产出**：提交 `c3f74082`

#### 步骤 3：独立验收（REWORK）（2026-12-01 20:01:51 +09:00）

- **做了什么**：这一单把 GC 降级层接进了代码生成器，并把运行时审计默认打开。T18 旧代码已删干净，D330 驱动构参问题已根治，GC_AUDIT 分类也正确，44 项回归全绿。但我自己写的探针在默认设置下复现了三处回归，基线上同样的程序都能通过：一是把新建的 gc 对象直接传给 own 形参（如 take(new gc Node{..})），程序会被误判失败；二是 Vec 的元素带析构钩子、钩子里又分配 gc 对象时，作用域退出、truncate、clear 都会误判失败；三是钩子在函数返回时出故障，原本该报的越界故障变成了工具内部崩溃。这三处都是常见写法，根因清楚，已列好返工清单退回实施线修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m42s · 测试耗时 10m46s · Token 10.03M（in 148 / out 62.5k / think 19.6k / cache 9.77M） · $4.83 · 77 轮
- **相关产出**：提交 `13e5f4c1` · [docs/tests/2026-12-01_s2_6_3_gen_integration_acceptance.md](../../../tests/2026-12-01_s2_6_3_gen_integration_acceptance.md) · [docs/tests/2026-12-01_s2_6_3_gen_integration_probes/cls.ts](../../../tests/2026-12-01_s2_6_3_gen_integration_probes/cls.ts)（共 35 个探针文件） · [docs/handoff/T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-01 20:40:29 +09:00）

- **做了什么**：S2.6-3 第 1 轮返工已全部根治验收退回的 5 项清单并自检通过： 1. 缺陷 A（无名临时经 own 形参消耗及 gc 字段覆写 rhsTmp 悬根）：在共用降级层 gc_roots.ts 统一按被调签名登记 ownConsumedArgExprs 与 own_move 清零点，gen.ts 进被调前原子移交并清零/摘根（多实参保序保根）；jrt.ts 在 gcAssignWrite/gcAssignInPlace/gcIndexSet 的 take(rhsTmp) 后立刻摘根，并为 GcObj.cell 挂接反向属主指针使 lwrite 覆写 g.w/xs[i] 时同样为旧值挂接瞬态复合根。 2. 缺陷 B（Vec 元素批量脱离析构缺影子侧镜像根）：未改动 gc_audit.ts（守住 G1）且未改变任何运行时语义，在 jrt.ts dropDetachedCells（dropValue(vec)/clearVec/truncateVec）通过 resolveVecElemDesc 为脱离元素预挂 stack_temp 瞬态复合根，每项析构完后在 finally 置 moved/dead 并摘根（FC-10）。 3. 缺陷 C（含影子帧函数异常路径未弹帧致 LIFO 崩溃）：gen.ts 在 emitFn/closure/emitAssert 压入影子帧后用 try/finally 兜底严格 LIFO 弹帧，保持正常返回路径次序与无 gc 程序零差异。 4. 探针复跑与回归锁：run_probes.sh 对比基线 ef362225 全部通过（p01–p06/v1–v8/w1–w5/n01 20/20 在 default 与 stress 下均 pass，x1–x4 与基线逐字一致报 INDEX_OUT_OF_BOUNDS，n01 生成代码逐字相同），2b 探针 h06/h07 在 default 与 stress 均 pass；新增 E20 #143–#145、E18 #124、E44 #28 回归锁，更正任务日志 U11 口径；regress 44/44（340.8s）、--catalog 309/309、ref_exec 与 fuzz seed 696003000 stress 0/0 缺陷、preflight 全部通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 38m34s · 测试耗时 0s · Token 488.4k（in 396.4k / out 91.9k / think 37.1k / cache 17.23M） · 2 轮
- **相关产出**：提交 `2c73eb94` · [docs/log/tasks/T-20261201-s2-6-3-gen-integration.md](../../../log/tasks/T-20261201-s2-6-3-gen-integration.md) · [docs/handoff/T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)

#### 步骤 5：主控预检与全量回归（2026-12-01 20:47:34 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-6-3-gen-integration。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m58s
- **相关产出**：提交 `60499605`

#### 步骤 6：独立验收（健全性缺陷待用户裁定）（2026-12-01 21:15:05 +09:00）

- **做了什么**：这一轮返工修好了上次退回的三个问题里的两个：Vec 元素带析构钩子的程序、钩子里出故障的程序，现在都和改动前表现一致，我加了更刁钻的写法也都通过。第三个问题（把新建的 gc 对象直接交给 own 形参）大部分写法也修好了，但换成“类型名.函数名(new gc …)”这种关联函数调用后又出现了，默认设置下程序会被误判失败，基线没有这个问题。原因是实施方在降级层自己重写了一套“被调函数是谁”的判断，漏了这种写法，同名函数还可能认错。这是同一类问题第二次出现，按规则不能再自动打补丁，请你定：让实施方改成直接用检查器的调用解析结果（更稳，但工作量大一些），还是只补这一种写法，或者登记台账后先收尾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m34s · 测试耗时 10m50s · Token 11.07M（in 84 / out 38.7k / think 8.2k / cache 10.94M） · $3.69 · 44 轮
- **相关产出**：提交 `21299b68` · [docs/tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework.md](../../../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework.md) · [docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b01_generic_vec.jn](../../../tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b01_generic_vec.jn)（共 24 个探针文件） · [docs/handoff/T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)

#### 步骤 7：人工决策 Q1（选 A）（2026-12-01 21:16:10 +09:00）

- **做了什么**：用户拍板选择 A（resume）：结构性修复。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/decisions/T-20261201-s2-6-3-gen-integration_Q1.md](decisions/T-20261201-s2-6-3-gen-integration_Q1.md)

#### 步骤 8：返工修改（第 2 轮）（2026-12-01 21:41:54 +09:00）

- **做了什么**：按决策 Q1 选 A 完成了结构性修复：把“实参是否被 own 形参消耗”的判定彻底统一到检查器的调用解析出口，在调用节点上直接记录解析出的形参模态，并删除了降级层里原本按语法形状二次解析被调者的平行代码和裸名兜底。修复后，此前在复核中失败的关联函数、跨模块导入关联函数和同名异源调用全部消除漏判与误判，两轮验收探针目录对照基线全数通过，并已补齐关联函数、跨模块、同名异源回归锁，全量回归 44/44、preflight 与 stress 审计全部通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 25m41s · 测试耗时 0s · Token 512.0k（in 451.1k / out 60.9k / think 15.5k / cache 12.99M） · 3 轮
- **相关产出**：提交 `70db2107` · [docs/log/tasks/T-20261201-s2-6-3-gen-integration.md](../../../log/tasks/T-20261201-s2-6-3-gen-integration.md) · [docs/handoff/T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)

#### 步骤 9：主控预检与全量回归（2026-12-01 21:49:18 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-6-3-gen-integration。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m18s
- **相关产出**：提交 `45520b4a`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-01 22:05:48 +09:00）

- **做了什么**：这一轮按你选的方案 A 改了结构：“哪个实参会被函数拿走所有权”现在只听检查器的结论，降级层原先自己猜被调函数、会漏会认错的那套逻辑已经整段删掉。上轮漏掉的关联函数写法（类型名.函数名(new gc …)）和跨模块写法现在都正常；我又换了 8 种调用方式去试，包括泛型、trait 默认方法、类型集分派、蓝图配对、不经检查直接运行，全部通过。把新逻辑故意拆掉一处，测试都能立刻发现。所以这一单验收通过，D330 和 T18 已收口。留一个小提醒：以后检查器新增调用分支时，如果忘了带上这项信息，不会有任何报错，建议后续把它改成必填。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m40s · 测试耗时 10m44s · Token 7.22M（in 42 / out 21.7k / think 3.6k / cache 7.13M） · $2.41 · 22 轮
- **相关产出**：提交 `1654a795` · [docs/tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md](../../../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md) · [docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/pair4/pa.jn](../../../tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/pair4/pa.jn)（共 9 个探针文件） · [docs/handoff/T-20261201-s2-6-3-gen-integration.md](../../../handoff/T-20261201-s2-6-3-gen-integration.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-01 22:05:51 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（39ddb031，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `39ddb031`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-s2-6-3-gen-integration · S2.6-3 gen.ts/run.ts 全量接入共用降级层（影子帧、复合根、类型索引、守卫改读 guardSites 退役 T18）、D330、GC_AUDIT_* 差分分类与审计默认翻转为 normal

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 5h26m（Agent 4h32m + 测试 53m55s）
- **累计 Token 与费用**：agy 4.03M · claude 28.33M ($10.93)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-s2-6-3-gen-integration.md) · [交接单](../../../handoff/T-20261201-s2-6-3-gen-integration.md) · [详细流水](runs/T-20261201-s2-6-3-gen-integration.md)
- **需你留意的任务事项（共 9 项）**：
  - 接入期同源根治了 4 处既有实现缺口并补齐回归锁：gc_typeinfo 栈复合视图透传与 SlotPut 仅 Full 携元素描述符（E44 #27）、jrt dropValue(hfn) 摘根/lwrite 写穿宿主直绑同步/storage(hfn)（E18 #122）、泛型宿主 typeDicts 传播（HfnV/GcObj/Box/HandleEntry，E18 #123）及畸形变异体转 TypeConfusion 与常量泛型实参跳过描述符查询。
  - gen.ts 以闭世界 filesContainGcSyntax 门控仅对含 gc 语法的程序运行 lowerModuleGc，保证无 gc 程序零额外生成代码与既有 E23 计数零变动（E44 直调仍保持全部 FC-3/FC-4/FC-5 严格校验）。
  - U4 全语料对比发现 1 处静态排除点位（E0215-P2.jn:11:3，复制型 Vec<i64> 遍历按 next/03 §8.4 无需循环级读守卫），E23 --gc-audit=off 与默认模式逐单元零差异；zero_diff.ts 因基准侧 fuzz 子进程工具年久失修报错未改工具，已按交接单 §5.1 由 impact_scan（6804/6804 相同）与 E23 双模式逐单元比对替代覆盖。
  - 因默认 gcAuditMode 翻转为 normal，jrt_tests.ts 原 17 处无影子帧原始 API 单测已显式传 gcAuditMode: off（U11），#119 同步锁默认 normal。
  - 顺手同源修齐了 lwrite 在 Box/Handle/Vec 下标覆写（xs[0] = ...）的 cell.gcElemTypeIdx 瞬态复合根解析，以及 gcOverwriteInPlace 传 host/obj.typeDicts 与 resolvePathDescIdx 穿透泛型 type_param，避免同类复合旧值析构钩子在泛型/容器覆写路径复发。
  - 检查器注解新增 Inst.callParamModes，由 sigOf 各分支返回；它在返回类型里是可选字段，以后新增分支漏写时降级层会静默按非 own 处理（失败开放），建议后续改为必填或对缺注解的调用失败关闭；当前全部分支已覆盖，不阻塞。
  - 上一轮登记的范围外既有缺陷 D331（泛型 struct 字面量字段写 Vec.new() 时检查器抛 TyCoverageError，基线同样崩溃）仍开放，待排期。
  - 台账已收口：D330 总览状态改为已验收，D330 状态轨迹与 T18 状态列末尾均追加“已验收（根本，报告 2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md）”。
  - 本单把 GC 审计默认值翻成了 normal；三轮累计的留出探针目录（…_probes/、rework/、rework2/）可以作为以后 gen.ts 与运行时改动的回归对照。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】jenny run CLI 没有运行 .jni 测试区 test 块的入口（--all 只驱动函数），配对 .jni/.jn 维度的留出探针只能另写 load + runOne 小脚本（pair.ts）来跑。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词要求长命令在前台跑完、不用后台任务，但 Bash 工具单条前台命令默认 120 秒超时；验收线第一次跑 exec_tests 撤回变异时没显式加长超时，命令被工具自动转到后台。处理方式是不另启副本、等它结束，之后显式传长超时在前台重跑。
<!-- ORCH:END:human_summary -->
