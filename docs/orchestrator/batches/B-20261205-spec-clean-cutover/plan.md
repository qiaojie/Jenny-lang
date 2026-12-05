# 批次 `B-20261205-spec-clean-cutover` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-spec-clean-cutover | Spec-Clean-Cutover：正式规范全仓切流、G-56～G-58 落地、17 章零债锁死与旧目录拆除 | — | agy-code → claude-acceptance | 实施中 | 已验收待合入 | 等待用户合并（进度 4/5） | orch/T-20261205-spec-clean-cutover | [交接单](../../../handoff/T-20261205-spec-clean-cutover.md) · [流水](runs/T-20261205-spec-clean-cutover.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261205-spec-clean-cutover | 【流程摩擦·agy-code·编码与自检】regress.ts 的 E38（check_perf_guard.ts）使用固定墙钟秒数阈值（3s/2s/5s），在 | 低 | 已处理 | [issues/T-20261205-spec-clean-cutover.md](issues/T-20261205-spec-clean-cutover.md) | — |
| P02 | T-20261205-spec-clean-cutover | 种子 409321000 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261205-spec-clean-cutover.md](issues/T-20261205-spec-clean-cutover.md) | — |
| P03 | T-20261205-spec-clean-cutover | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器给验收会话注入了 GIT_CONFIG_COUNT、GIT_CONFIG_KEY_0= | 低 | 已处理 | [issues/T-20261205-spec-clean-cutover.md](issues/T-20261205-spec-clean-cutover.md) | — |
| P04 | T-20261205-spec-clean-cutover | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 要求做五维留出探针，但对零语义改动的规范与工具切流单没有适用说明；验收线 | 低 | 已处理 | [issues/T-20261205-spec-clean-cutover.md](issues/T-20261205-spec-clean-cutover.md) | — |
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

### 附 1：批前审阅说明（给负责人）

- **这批做什么**：完成 `v0.2` 规范归档与净版重排四步走的最后一步 **第 4 单 `Spec-Clean-Cutover`**（单任务收官批次）：
  1. 落地您于 2026-12-05 全选 A 拍板的 3 项小修订（`G-56` 全局 `static` 常量措辞清理、`G-57` `R02 §6` `??` 空位特例修订、`G-58` 4 处 `R03 §3.2 → §2.2` 更正）；
  2. 将编译器 4 个单一真值源同步脚本（`ebnf_sync`、`diagnostics/registry_sync`、`attributes/registry_sync`、`builtin_sync`）、`library/builtin/*.jni` 溯源标注、`spec_audit.ts`（全部 17 正式章 `R01`–`R17` 纳入 `ZERO_DEBT_VOLUMES` 硬门禁 + 新版 D1 跨章/防旧卷回流校验）、3 份阻断单测、形式化向量 `specRef` 与工具提示词全面切流至 `docs/design/specs/reference/`（与 `candidate/`），重跑四大 `*-sync` 验真零语义漂移；
  3. 重写 `docs/design/specs/README.md`，按 `SC0-Q6 = A` 将全仓 81 份非归档文档的 780 处旧规范链接精准分流（活入口切新章、历史推演/旧底稿指归档），随后 `git rm -r docs/design/specs/{core,surface,next}` 彻底拆除旧目录；
  4. 同步关闭 `docs/ledger/spec_gap_ledger.md` 中的 `G-05`、`G-55`、`G-56`、`G-57`、`G-58`（验收线通过时还将用刚落地的 `todo.md` 规则自动勾选 `docs/plan/todo.md` 对应条目），并刷新 `MEMORY.md` §1 与关联计划尾注。
- **为什么设 `step0_required: false`**：全部 7 项架构/切流拍板（`SC0-Q1`–`SC0-Q7 = A`）、3 项措辞拍板（`G-56`–`G-58 = A`）、精确代码行号与全仓链接分流清单均已在交接单与 `spec_clean_outline_and_mapping.md` 中冻结，且不涉及任何语言语义或 AST 变更。
- **开跑前提醒**：本批次 `base_branch` 为 `origin/develop`，请先将本地 `develop`（包含工具单 `04043902` 与本批次文件）推送到远端 `develop` 后再运行 `node tools/orchestrator.ts run B-20261205-spec-clean-cutover`。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-12-05 21:45:28 +09:00）

- **做了什么**：正式规范全仓切流已经全部完成并自检通过：按拍板落定了三条规范小修订，把语法、诊断、属性和内建四大真值源与全部 17 章正式规范接入零债硬门禁，并同步刷新了全仓近八百处外部链接与形式化向量元数据后拆除了旧的三套目录。实跑回归时额外抓出一处未列在交接单里的旧诊断注册表路径引用并一并修齐，提交态全部九项预检、四大真值源校验、文档体检和形式化证明审计均一次通过。唯一需要留心的是，全量回归期间本机 2 核同时在跑另外两个并行批次，导致耗时守卫探针因 CPU 争用超了墙钟阈值，本单未改任何检查器逻辑，独立验收在单载环境复跑即可确认。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h47m · 测试耗时 0s · Token 584.5k（in 507.8k / out 76.7k / think 23.2k / cache 28.59M） · 1 轮
- **相关产出**：提交 `8f6d73fa` · [docs/log/tasks/T-20261205-spec-clean-cutover.md](../../../log/tasks/T-20261205-spec-clean-cutover.md) · [docs/handoff/T-20261205-spec-clean-cutover.md](../../../handoff/T-20261205-spec-clean-cutover.md)

#### 步骤 2：主控预检与全量回归（2026-12-05 22:14:03 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261205-spec-clean-cutover。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 28m26s
- **相关产出**：提交 `6ee5336a`

#### 步骤 3：验收前合并基准并解冲突（1 个文件）（2026-12-05 22:33:39 +09:00）

- **做了什么**：这一步只做合并，把最新的 develop 合进本单分支。双方只在切片 C 设计卡开头的一处引用块上撞了：develop 那边新增了 Q3 决策单链接，本单这边把规范链接换成了新的正式规范目录。两边的改动都保留了，没有需要您拍板的取舍。合并只涉及文档，没碰任何代码；文法、诊断、属性、内建四项一致性检查都通过，快速回归 46 项过了 45 项。唯一没过的是 E38 检查耗时守卫：这台 2 核机器负载约 5，单独重跑两次，最慢的探针 meth400 都是 5.5 秒左右，阈值 5 秒，属于机器太忙导致超时，不是合并造成的。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 19m27s · 测试耗时 0s · Token 660.1k（in 30 / out 5.5k / think 1.3k / cache 603.8k） · $0.64 · 17 轮
- **相关产出**：提交 `b5ad197a`

#### 步骤 4：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-05 23:03:23 +09:00）

- **做了什么**：新种子 409321000 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-05 23:24:13 +09:00）

- **做了什么**：这一单把语言规范全面切换到新的 17 章正式版，删掉了旧的三个规范目录，并按您拍板的 G-56～G-58 改了三处规范措辞。我逐项核对过：编译器自动生成的文件只变了出处路径，没有任何语义变化；三处措辞修订用实际程序验证过，与编译器现在的行为一致；全仓已经没有指向旧目录的有效链接，死链从 179 个降到 178 个。所以判定通过。另外记了两条后续小活，不影响合入：一是零债清单还缺一条测试锁，从清单删掉一章时测试不会报警；二是编译器报错文案、代码注释和几份规则文档里还写着旧卷号，需要另开单统一换成新代号。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m45s · 测试耗时 29m44s · Token 10.04M（in 150 / out 47.0k / think 9.4k / cache 9.86M） · $3.98 · 77 轮
- **相关产出**：提交 `44bbe2be` · [docs/tests/2026-12-05_spec_clean_cutover_acceptance.md](../../../tests/2026-12-05_spec_clean_cutover_acceptance.md) · [docs/tests/2026-12-05_spec_clean_cutover_probes/g56a.jn](../../../tests/2026-12-05_spec_clean_cutover_probes/g56a.jn)（共 6 个探针文件） · [docs/handoff/T-20261205-spec-clean-cutover.md](../../../handoff/T-20261205-spec-clean-cutover.md)
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261205-spec-clean-cutover · Spec-Clean-Cutover：正式规范全仓切流、G-56～G-58 落地、17 章零债锁死与旧目录拆除

- **结论**：独立验收与全量门禁全部通过（主控 fuzz 缺陷基线分流 1 次，未计返工），分支 `orch/T-20261205-spec-clean-cutover` 已推送，待合入 develop。
- **总耗时拆解**：总 3h26m（Agent 2h28m + 测试 58m10s）
- **累计 Token 与费用**：agy 584.5k · claude 10.70M ($4.62)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-spec-clean-cutover.md) · [交接单](../../../handoff/T-20261205-spec-clean-cutover.md) · [详细流水](runs/T-20261205-spec-clean-cutover.md)
- **需你留意的任务事项（共 12 项）**：
  - 同源补齐了交接单漏列的 compiler/tools/spec_corpus.ts:61 旧诊断注册表路径（修复删旧目录后 E16 报 ENOENT），并全仓扫描 .ts 确认无其余旧规范文件名残留，复跑 E16 全绿（3093/3093）。
  - 同步更新了 formal/JennyCore/GcCycleAudit.lean:7677 的 specRef 并经 formal_check.ts sync --mode all 统一重导出全部 3 份形式化 JSON 向量（仅 specRef/specRefs 字符串刷新，逻辑向量 0 差异，preflight 第 9 项 X1–X6 全过）。
  - E38（check_perf_guard.ts）在全量回归期间受 2 核并发宿主机多批次满载争用（load average 6.43～7.00）墙钟超阈，本单零改动检查器逻辑，留待验收线在单载环境复核。
  - compiler/src/jenny.ts 中 builtin-check 的终端成功提示文案仍含“与 next/10 汇总表全部一致”旧称（实际读写已 100% 切至 reference/17_builtins_registry.md），本单未动 jenny.ts，留待后续顺手刷新。
  - 合并后快速回归 45/46：E38 检查耗时守卫在 2 核、负载约 5 的机器上超阈值，单独重跑两次 meth400 都在 5.5 秒左右（阈值 5 秒），add500 一次 2.26 秒超阈、一次 1.79 秒通过；本次合并没改任何代码，正式验收需在负载较低时复测 E38，判断是环境抖动还是本单引入的性能回退。
  - develop 新增的切片 C 与 JrtProfiler 交接单、批次文件里没有链接指向已拆除的旧规范目录，但正文仍有 43 处 core/01、next/01 这类旧章节编号作为纯文字标签出现（不是坏链），正式验收时请判断是否符合本单全仓切流的口径。
  - spec_audit_tests 第 7 条只断言 17 章零违例，没有断言 ZERO_DEBT_VOLUMES 的清单成员，撤回变异“从清单删掉 R09”后单测仍然全绿；基线测试也是同一写法，当前清单已人工核对 17 章齐全，已新增 todo 后续待办①。
  - spec_audit 的 d1() 卷号正则不认全角左括号写法（如 R08（§2.6）、core/02（§4.3）），现行 19 卷命中 0 处、暂无实际漏审，正则形状沿用基线，已并入后续待办①。
  - 编译器诊断文案（如 blueprint_signature.ts 的“surface/02 §1”）、jenny.ts 的帮助文本与 builtin-check 提示、大量源码注释，以及 docs/rules 的 design_principles、compiler_architecture_guide、spec_change_sop 仍保留旧卷号文字标签；这些不在本单链接切流范围内，改诊断文案还会牵动快照，已新增 todo 后续待办②。
  - 合并基准带入的切片 C 与 JrtProfiler 交接单中有 43 处旧卷号纯文字标签（不是坏链），建议开跑前顺手换成 Rxx，已并入后续待办②。
  - 新种子 fuzz 409321000 报出的 1 条类型缺陷就是台账已登记的 D364（fuzz 框架剥离包路径导致的假阳性，真实 CLI 在两侧都正确报 E0346），基线既有、状态待排期，不重复登记，也不计入健全性缺陷。
  - E38 检查耗时守卫对机器负载敏感：在负载约 5（2 核）时 meth400 跑到 5.5 秒（阈值 5 秒）而超标，主控全量实测时通过；本单没有改检查器逻辑。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·agy-code·编码与自检】regress.ts 的 E38（check_perf_guard.ts）使用固定墙钟秒数阈值（3s/2s/5s），在 2 核宿主机与编排器其余并行批次共跑 fuzz/impact_scan（load average 6.43～7.00）时因 CPU 争用误报超时，本单未改检查器逻辑并在单测、全量预检与任务日志中如实记录负载留待单载复验。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器给验收会话注入了 GIT_CONFIG_COUNT、GIT_CONFIG_KEY_0=core.hooksPath、GIT_CONFIG_VALUE_0 三个环境变量，它们优先于 orchestrator_std_factory_test 在夹具仓库里写入的 hooksPath，导致第 2.1 条“DESIGNING 阶段暂存 .jn 必须被拒绝”误报失败（12/13）；去掉这三个变量重跑后 13/13 通过，已写进报告。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 要求做五维留出探针，但对零语义改动的规范与工具切流单没有适用说明；验收线在报告中说明了不适用的理由，把探针集中用于验证规范修订与编译器是否一致，以及排查 fuzz 缺陷。
<!-- ORCH:END:human_summary -->
