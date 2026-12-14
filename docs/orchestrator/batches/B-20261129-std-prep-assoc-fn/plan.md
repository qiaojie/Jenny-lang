# 批次 `B-20261129-std-prep-assoc-fn` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261129-std-prep-assoc-fn | 无 self 关联函数调用的定型与实例化注解：D290 + D320（D318 第 0 步定是否并入） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261129-std-prep-assoc-fn | [交接单](../../../handoff/T-20261129-std-prep-assoc-fn.md) · [流水](runs/T-20261129-std-prep-assoc-fn.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261129-std-prep-assoc-fn | 【流程摩擦·agy-code·编码与自检】docs_audit.ts 链接检查将前序第 0 步核对补充（80d8d60b）中未加反引号的 Jenny 类型写法  | 低 | 已处理 | [issues/T-20261129-std-prep-assoc-fn.md](issues/T-20261129-std-prep-assoc-fn.md) | — |
| P02 | T-20261129-std-prep-assoc-fn | 验收线退回：新增一条一分支一文件的配对语料：.jni 写非 == 的 @operator（如 "+"），.jn 省略属性，在 .jn 函数体和 jenny_te | 低 | 已处理 | [issues/T-20261129-std-prep-assoc-fn.md](issues/T-20261129-std-prep-assoc-fn.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Phase 1.0 `std` 前置清障的第一张（检查器侧），一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。可与 `B-20261129-std-prep-jrt-fixes`、`B-20261129-s2-6-lower-design` 并行。

#### 任务：`T-20261129-std-prep-assoc-fn` —— 让 `Boxy.new()` 这类关联函数调用在配对文件里也能用

- **要解决什么问题？** AI 编码先导盲测里，模型给自定义泛型容器写 `val q: RingBuf<i64> = RingBuf.new()`，这是规范允许的标准写法。但只要 `impl` 在 `.jni` 里声明、在 `.jn` 里实现，`.jn` 里调用就会让检查器内部崩溃（`TyCoverageError`），`jenny_test` 里能过检查但跑不起来。非泛型的 `Lim.get()` 也一样崩（`D290`）。同样的代码写在单个 `.jn` 里是好的。起草时在 `develop` 上逐条复现过。
- **打算怎么改？** 找到配对路径上关联函数调用的类型和实例化信息在哪一步丢了，在检查器这个唯一的生产者处补上，不在代码生成端打补丁。`D318`（类型集形参上 `T.mk(1)` 同样崩溃）第 0 步核对是否同一缺口，同根就一起修，不同根就不动。
- **会有什么影响？** 只会让原来崩溃或跑不起来的合法程序变好，不应多报任何错误；`library/`、`benchmarks/` 不应有变化。
- **不做什么？** 不改规范，不改关联函数的推导规则，不碰另一张清障单的 `D321`～`D323`。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261129-std-prep-assoc-fn`。

#### 详细文档链接
- 交接单：[T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)
- 依据：[`std` 第一阶段计划](../../../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3 B-1；台账 `D290`、`D320`、`D318`

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-29 03:41:18 +09:00）

- **做了什么**：已查清这批问题的唯一根因：当蓝图和实现文件配对出现时，编译器把同一个实现块重复登记了两遍，导致检查器把原本唯一的关联函数调用误判成多候选冲突并吞掉了类型和实例化信息，而单文件和跨模块里只有一份登记所以没事。同时也核实了类型集关联函数的问题（D318）是单文件里缺用户实现分支，与这次的配对重复登记不是同一个原因，按交接单约定不并入本单。导出副本上做了最小原型并扫过全仓六千多份用例，没有新增任何误拒，唯一变化是之前留作 D290 回归件的一条探针从崩溃转为正确报错，设计卡和探针都已提交待核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m12s · 测试耗时 0s · Token 475.5k（in 383.1k / out 92.3k / think 44.5k / cache 14.16M） · 1 轮
- **相关产出**：提交 `47da6305` · [docs/log/tasks/T-20261129-std-prep-assoc-fn.md](../../../log/tasks/T-20261129-std-prep-assoc-fn.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-29 03:42:39 +09:00）

- **做了什么**：实施方查清了崩溃原因：一个 impl 在 .jni 里声明、在 .jn 里实现时，检查器把它当成两份实现登记，于是认为调用有歧义，直接放弃定型，而且一句报错都没有，后面就崩了或跑不起来。修法是在登记那一步把重复的去掉，不在下游打补丁，方向是对的；D318 是另一处缺口，这次不并入，我也核实同意。补了两点要求：一是比对 impl 用现成的 implEntityKey 函数，不要再写一个一样功能的；二是 GC 环检查里还有一处同样会挑中没有函数体的那一份，要一起修。整体放行，进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 1m18s · 测试耗时 0s · Token 555.6k（in 18 / out 7.1k / think 3.3k / cache 488.2k） · $0.72 · 11 轮
- **相关产出**：提交 `80d8d60b` · [docs/handoff/T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)

#### 步骤 3：编码与自检（2026-11-29 04:03:49 +09:00）

- **做了什么**：D290 和 D320 已同根根本修复：问题在于配对的 `.jni` 蓝图与 `.jn` 实现块在索引层被重复塞入同一方法候选表，导致调用解析误判二义并跳过定型与泛型实例化注解回写。本次直接复用了现成的规范键收敛同模块配对提供者，并让后端零特判直接消费，同时补齐了单分支语料、运行断言和配对 GC 回归锁。全量回归 42/42、目录一致、3 刀单点撤回变异全红、新种子 fuzz 零健全性缺陷且 preflight 全部通过，现转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 21m8s · 测试耗时 0s · Token 321.2k（in 260.2k / out 60.9k / think 17.7k / cache 24.28M） · 2 轮
- **相关产出**：提交 `c7b18ef8` · [docs/log/tasks/T-20261129-std-prep-assoc-fn.md](../../../log/tasks/T-20261129-std-prep-assoc-fn.md) · [docs/handoff/T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)

#### 步骤 4：主控预检与全量回归（2026-11-29 04:09:13 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-std-prep-assoc-fn。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m21s
- **相关产出**：提交 `fe474c1e`

#### 步骤 5：独立验收（REWORK）（2026-11-29 04:27:23 +09:00）

- **做了什么**：这一单修好了“.jni 声明、.jn 实现”时调用 Boxy.new()、Lim.get() 这类无 self 关联函数会崩溃、跑不起来的问题。修法放在正确的位置，属根本修复，门禁全过；我另写的 14 个刁钻用例也都对，包括本模块和依赖模块的同名类型、各种位置的写法。退回的原因只有一个：修复里有一段“.jn 省略算符标注时沿用 .jni 上的 @operator”的配套逻辑，误删它就会把 a + b 这类合法写法误判为错误，但实施方现有测试锁不住它（他们只测了 ==，而 == 本身有兜底）；另有一个防御性分支同样没有测试锁。需要补两条测试，不涉及实现方向。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 6m4s · 测试耗时 12m3s · Token 3.71M（in 68 / out 31.0k / think 8.9k / cache 3.55M） · $2.39 · 35 轮
- **相关产出**：提交 `ee9b0160` · [docs/tests/2026-11-28_std_prep_assoc_fn_acceptance.md](../../../tests/2026-11-28_std_prep_assoc_fn_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/README.md)（共 31 个探针文件） · [docs/handoff/T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)

#### 步骤 6：返工修改（第 1 轮）（2026-11-29 04:42:36 +09:00）

- **做了什么**：本轮返工已全部补齐验收指出的两项测试锁缺口：第一，新增了非相等算符的配对用例（在蓝图声明加号算符、实现省略，并在实现函数与测试区双处校验能区分次序的运行结果），同时实测撤回算符回退逻辑后该用例会立刻报缺算符错误变红；第二，逐一核查全仓消费点后证实此前为 trait 默认方法保留的跳过分支确实没有任何可观测影响，已直接删除该冗余分支，使所有剩余改动都能被单点撤回变异击杀。全量回归 42/42、清单一致、preflight 全部通过，现重新转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m11s · 测试耗时 0s · Token 210.3k（in 174.2k / out 36.1k / think 19.5k / cache 4.53M） · 3 轮
- **相关产出**：提交 `d0a2c1e4` · [docs/log/tasks/T-20261129-std-prep-assoc-fn.md](../../../log/tasks/T-20261129-std-prep-assoc-fn.md) · [docs/handoff/T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)

#### 步骤 7：主控预检与全量回归（2026-11-29 04:49:28 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-std-prep-assoc-fn。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m49s
- **相关产出**：提交 `13fafe6e`

#### 步骤 8：独立返工复核（PASS）（2026-11-29 04:59:04 +09:00）

- **做了什么**：这一单修好了“.jni 声明、.jn 实现”时调用 Boxy.new()、Lim.get() 这类无 self 关联函数会崩溃、跑不起来的问题。上轮退回只是缺两条测试，这轮都处理了：实施方补了一条用 + 算符的测试，我故意把对应逻辑删掉后，这条测试确实变红；另一个没有实际作用的防御分支已删掉，我新写的刁钻用例在删除后照样全部通过。门禁全过，没有发现安全性问题，D290、D320 两条台账已标为已验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 1m38s · 测试耗时 7m54s · Token 1.88M（in 22 / out 7.9k / think 529 / cache 1.85M） · $0.78 · 12 轮
- **相关产出**：提交 `459887d1` · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/README.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h15_paired_generic_trait_default/case.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h15_paired_generic_trait_default/case.jn) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h15_paired_generic_trait_default/case.jni](../../../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h15_paired_generic_trait_default/case.jni) · [docs/tests/2026-11-28_std_prep_assoc_fn_acceptance_rework.md](../../../tests/2026-11-28_std_prep_assoc_fn_acceptance_rework.md) · [docs/handoff/T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261129-std-prep-assoc-fn · 无 self 关联函数调用的定型与实例化注解：D290 + D320（D318 第 0 步定是否并入）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h36m（Agent 1h4m + 测试 32m7s）
- **累计 Token 与费用**：agy 1.01M · claude 6.15M ($3.89)
- **详细文档**：[任务日志](../../../log/tasks/T-20261129-std-prep-assoc-fn.md) · [交接单](../../../handoff/T-20261129-std-prep-assoc-fn.md) · [详细流水](runs/T-20261129-std-prep-assoc-fn.md)
- **需你留意的任务事项（共 8 项）**：
  - 既有探针 docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn 由崩溃 TyCoverageError 转为正常报 E0305（与设计卡 impact-predict 一致，library/ 与 benchmarks/ 零变化）。
  - 配对 .jn 中 `val b = Boxy.new()`（省略目标类型标注）由旧的 E0311+E0348 正常收敛为与单文件 .jn 一致的 E0311+E0345（已落单分支反例 E0345-N425）。
  - D318 经第 0 步实测与核对确认属不同根因（泛型类型集实例化，与无 self 关联函数配对无关），本单未并入且未改动 D318 台账，留待后续类型集专项单处理。
  - 已全面落实第 0 步核对补充建议：复用前端唯一真值键 surface_ast.implEntityKey（未改 impl_pat.ts），并抽取共享辅助 findImplEntityForMethod 供 post_inst.ts 与 gc_cycle_graph.ts 共用。
  - 返工新增单分支配对语料 E0339-P51（.jni 写 @operator("+")、.jn 省略，双处断言 2*10+3==23）并纳入 exec_tests #124，补齐此前 E0345-P115 因 == 结构相等兜底未能锁住 U1 回退的缺口（撤回变异 #4 实测单报 E0339 变红）。
  - 逐一核查全仓消费 memberCands/memberAll/opCands 的 8 处读点并实测确认原 FC-7 viaDefault 跳过分支严格无可观测差异，已从 decl_index.ts 删除该防御分支与 jnImplKeys，使剩余改动分支 100% 承重且全被单点撤回变异击杀。
  - 返工删除了 FC-7 viaDefault 跳过分支：配对 .jni/.jn 的 trait impl 现在会各织入一份默认体提供者，目前所有消费点都没有可观测差异（留出探针 H12、H15 复核通过），以后如果改成按提供者个数判歧义，需要留意。
  - D318（类型集形参上的用户 impl 关联函数）第 0 步定为不同根，仍保持开放，待后续类型集专项单处理。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·编码与自检】docs_audit.ts 链接检查将前序第 0 步核对补充（80d8d60b）中未加反引号的 Jenny 类型写法 `[](u8?)` 误判为失效 Markdown 链接 `u8?`；本次仅为其补齐行内代码反引号，未改任何原文语义。
<!-- ORCH:END:human_summary -->
