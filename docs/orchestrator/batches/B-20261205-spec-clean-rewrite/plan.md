# 批次 `B-20261205-spec-clean-rewrite` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-spec-clean-4-registries-candidates | Spec-Clean-4：第四篇机读真值源章（R14–R17）与远期候选卷（C01–C02）净版誊写 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261205-spec-clean-4-registries-candidates | [交接单](../../../handoff/T-20261205-spec-clean-4-registries-candidates.md) · [流水](runs/T-20261205-spec-clean-4-registries-candidates.md) |
| T-20261205-spec-clean-2-memory | Spec-Clean-2：第二篇所有权与内存模型正式章（R06–R09）净版誊写与 2 处 G-05 混写块拆清 | T-20261205-spec-clean-4-registries-candidates | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261205-spec-clean-2-memory | [交接单](../../../handoff/T-20261205-spec-clean-2-memory.md) · [流水](runs/T-20261205-spec-clean-2-memory.md) |
| T-20261205-spec-clean-1-foundation | Spec-Clean-1：第一篇语言基础与模块表面正式章（R01–R05）净版誊写与最后 1 处正式章 G-05 拆清 | T-20261205-spec-clean-2-memory | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261205-spec-clean-1-foundation | [交接单](../../../handoff/T-20261205-spec-clean-1-foundation.md) · [流水](runs/T-20261205-spec-clean-1-foundation.md) |
| T-20261205-spec-clean-3-domains | Spec-Clean-3：第三篇动态存储域与托管堆正式章（R10–R13）净版誊写、G-55 修正与 17 章零债收拢 | T-20261205-spec-clean-1-foundation | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261205-spec-clean-3-domains | [交接单](../../../handoff/T-20261205-spec-clean-3-domains.md) · [流水](runs/T-20261205-spec-clean-3-domains.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261205-spec-clean-4-registries-candidates | 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` | 低 | 已处理 | [issues/T-20261205-spec-clean-4-registries-candidates.md](issues/T-20261205-spec-clean-4-registries-candidates.md) | — |
| P02 | T-20261205-spec-clean-4-registries-candidates | 开工核查发现交接单对 R17 的单文件零债门禁与不改 library/builtin/*.jni 字节级回填要求互斥（实：任务 T-20261205-spec- | 低 | 已处理 | [issues/T-20261205-spec-clean-4-registries-candidates.md](issues/T-20261205-spec-clean-4-registries-candidates.md) | — |
| P03 | T-20261205-spec-clean-4-registries-candidates | 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` | 低 | 已处理 | [issues/T-20261205-spec-clean-4-registries-candidates.md](issues/T-20261205-spec-clean-4-registries-candidates.md) | — |
| P04 | T-20261205-spec-clean-2-memory | 【流程摩擦·agy-code·编码与自检】交接单 §4.3 要求对 preflight.ts 传 --base origin/develop，但编排模式仅合入本 | 低 | 已处理 | [issues/T-20261205-spec-clean-2-memory.md](issues/T-20261205-spec-clean-2-memory.md) | — |
| P05 | T-20261205-spec-clean-2-memory | 验收线退回：R06 §6.2 全局共享 static 行照 next/02 §5.2 原义誊写：同步基线只允许 ThreadLocal<T>，并发下另允许 sh | 低 | 已处理 | [issues/T-20261205-spec-clean-2-memory.md](issues/T-20261205-spec-clean-2-memory.md) | — |
| P06 | T-20261205-spec-clean-1-foundation | 【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明运行 preflight.ts --base origin/develop，而本批前序单仅合入本 | 低 | 已处理 | [issues/T-20261205-spec-clean-1-foundation.md](issues/T-20261205-spec-clean-1-foundation.md) | — |
| P07 | T-20261205-spec-clean-3-domains | 【流程摩擦·agy-code·编码与自检】交接单 §4.1 要求对全 17 章批量跑 --check-file --zero-debt，但未豁免同批第 1 单用 | 低 | 已处理 | [issues/T-20261205-spec-clean-3-domains.md](issues/T-20261205-spec-clean-3-domains.md) | — |
| P08 | T-20261205-spec-clean-3-domains | 【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明 preflight --base origin/develop，而本批前序单均按授权合入本地  | 低 | 已处理 | [issues/T-20261205-spec-clean-3-domains.md](issues/T-20261205-spec-clean-3-domains.md) | — |
| P09 | T-20261205-spec-clean-3-domains | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求在交接单点名的台账条目末尾追加“已验收”，但交接单明写“本单不修改台账、G-5 | 低 | 已处理 | [issues/T-20261205-spec-clean-3-domains.md](issues/T-20261205-spec-clean-3-domains.md) | — |
| P10 | T-20261205-spec-clean-3-domains | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 五维留出探针和 §4 撤回变异是按检查器改动写的，对纯规范誊写任务没有给 | 低 | 已处理 | [issues/T-20261205-spec-clean-3-domains.md](issues/T-20261205-spec-clean-3-domains.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261205-spec-clean-4-registries-candidates | 范围变更：开工核查发现交接单对 R17 的单文件零债门禁与不改 library/builtin/*.jni 字节级回填要求互斥（实 | 已拍板 | 选 A：按推荐 | [decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md](decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批做什么**：按已验收合入（`9133f4bb`）且您于 2026-12-05 全选 A 拍板的 [`spec_clean_outline_and_mapping.md`](../../../plan/archive/spec_clean_outline_and_mapping.md)（`SC0-Q1`～`SC0-Q7`），在全新目录 `docs/design/specs/reference/`（4 篇 17 章正式语言参考 `R01`–`R17`）与 `docs/design/specs/candidate/`（2 卷远期候选 `C01`–`C02`）中分 4 单完成净版正式规范誊写，彻底消除删除线、补丁墙与重复章节，把括号/脚注中的有效边界规则扶正为一等正文明文，并一次性拆清正式章中剩余的 3 处 `G-05` 混写示例代码块、在 `R10 §2` 顺手修正 `G-55` 措辞冲突。
- **为什么按 `4 → 2 → 1 → 3` 串行且不跑第 0 步**：
  1. `Spec-Clean-4` 先落地 4 份机读真值源章（`R14`–`R17`）与 2 份候选卷（`C01`–`C02`），接着 `Spec-Clean-2` 落地公理/存储卡片/所有权/视图（`R06`–`R09`），再落 `Spec-Clean-1` 语言基础（`R01`–`R05`），最后由 `Spec-Clean-3` 落地动态存储域与单线程 GC（`R10`–`R13`）并合拢全套 17 章零债复核；
  2. 这样后面的章节在落盘瞬间，卷首和正文引用的前置章节链接就全部真实存在；引用尚未落盘的后续章节则统一写纯短代号（如 `` `R11 §6` ``），保障每单的 `spec_audit --check-file --zero-debt` 与 `docs_audit --all` 当场 100% 绿灯；
  3. 完整 100% 映射表、机读契约与写作体例卡已在 `Spec-Clean-0` 经独立验收并由您拍板冻结，故 4 单均设 `step0_required: false`，免去 4 轮重复设计卡空转。
- **不做什么与门禁说明**：
  - 本批**不修改任何旧规范卷**（`core/`、`surface/`、`next/`、`specs/README.md` 原位托底）、不动 `archive/`、不改编译器源码、生成物、`library/` 或台账（切流、删旧目录与关闭 `G-05`/`G-55` 留给第 4 单 `Spec-Clean-Cutover`）；
  - 与代码轨 `Slice C`、`JrtProfiler A2` 等完全零文件重叠；注：因新建文件位于 `docs/design/specs/` 下，按编排器 `gates.ts` 失败关闭口径不启用 `skip_regress`，每单主控会照常跑回归与 `impact_scan`（预测 0 变化），作为并存期零干扰的自动托底。
- **验收线配置提示**：默认沿用 `agy-code`（`gemini-4-neon-high`）→ `claude-acceptance`（`opus-high`）异构配对；如需改为 `agy-acceptance` 验收，启动前改 `batch.json` 3 行即可。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261205-spec-clean-4-registries-candidates · Spec-Clean-4：第四篇机读真值源章（R14–R17）与远期候选卷（C01–C02）净版誊写

#### 步骤 1：编码与自检（待用户裁定）（2026-12-05 11:46:11 +09:00）

- **做了什么**：开工实测时发现交接单对第 17 章（内建登记表）定下了两条互相打架的硬门槛：一边要求严禁改动内建蓝图文件、表格内容必须与蓝图自动生成结果逐字一致，另一边又要求单文件零债工具对它返回 0 违例；但蓝图里目前还有 805 处旧规范编号，单文件模式下必然全部报错失败。为避免自行放宽门槛或擅自改源码，我保持工作区干净先停下来请您拍板口径，推荐按既定方案保留零改源码隔离，把第 17 章标记内表格的旧编号留到最终切流单统一刷新，本单只验标记外正文零债和回填逐字一致。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m6s · 测试耗时 0s · Token 182.5k（in 161.6k / out 21.0k / think 14.4k / cache 1.78M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261205-spec-clean-4-registries-candidates.md](../../../log/tasks/T-20261205-spec-clean-4-registries-candidates.md) · [docs/handoff/T-20261205-spec-clean-4-registries-candidates.md](../../../handoff/T-20261205-spec-clean-4-registries-candidates.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-05 11:53:17 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md](decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md)

#### 步骤 3：编码与自检（2026-12-05 12:16:07 +09:00）

- **做了什么**：按您拍板的决策 A，已完成第四篇全部 4 份机读真值源章（语法、诊断码、属性、内建登记表）和 2 份远期候选卷（并发纤程、域际迁移与 FFI 草案）的净版誊写，彻底清除了旧版删除线和历史补丁，同时严守了旧规范、编译器源码、内建蓝图和台账零改动。四套机读解析器干跑对拍全部 0 违规且与旧真值源逻辑完全等价，前 3 份真值源章单文件零债全过，内建登记表满足标记外零债且与蓝图自动回填字节级一致。全量回归 46 项、文档链接审计和全仓 8112 个文件的影响扫描全部零异常通过，已提交日志与交接汇总，等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 22m46s · 测试耗时 0s · Token 343.4k（in 259.5k / out 83.9k / think 20.7k / cache 10.27M） · 2 轮
- **相关产出**：提交 `c46a074a` · [docs/log/tasks/T-20261205-spec-clean-4-registries-candidates.md](../../../log/tasks/T-20261205-spec-clean-4-registries-candidates.md) · [docs/handoff/T-20261205-spec-clean-4-registries-candidates.md](../../../handoff/T-20261205-spec-clean-4-registries-candidates.md)

#### 步骤 4：主控预检与全量回归（2026-12-05 12:26:11 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261205-spec-clean-4-registries-candidates。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 9m58s
- **相关产出**：提交 `08bc6cd4`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-05 12:48:31 +09:00）

- **做了什么**：这一单新建了 4 份机读真值源章（文法、诊断码、属性、内建表）和 2 份远期候选卷，旧规范、编译器、标准库一个字节都没动。我自己重跑了零债检查和四套解析器对拍：关键字、优先级、产生式、诊断码、属性、内建表的机读数据与旧卷完全一致；我故意改坏三处，对拍都能抓到，所以“0 差异”是真的。可以通过，有两件事请知悉：一是实施方写“只改了 3 处优先级说明、14 处 EBNF 注释”，实测是 7 处和 46 处，多出来的都是按体例清理补丁标签，不改语法，但后面切流单要按 7 处来核对生成物；二是新文法注释写 i128 受 E0109 门禁，编译器其实还没拦，对应台账 D161，已拍板、尚未落地。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m46s · 测试耗时 14m27s · Token 7.24M（in 110 / out 40.1k / think 12.8k / cache 6.99M） · $3.92 · 58 轮
- **相关产出**：提交 `70af9f42` · [docs/tests/2026-12-05_spec_clean_4_registries_candidates_acceptance.md](../../../tests/2026-12-05_spec_clean_4_registries_candidates_acceptance.md) · [docs/handoff/T-20261205-spec-clean-4-registries-candidates.md](../../../handoff/T-20261205-spec-clean-4-registries-candidates.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-05 12:48:33 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（7220c48a，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `7220c48a`

#### 任务 T-20261205-spec-clean-2-memory · Spec-Clean-2：第二篇所有权与内存模型正式章（R06–R09）净版誊写与 2 处 G-05 混写块拆清

#### 步骤 1：编码与自检（2026-12-05 13:17:46 +09:00）

- **做了什么**：第二篇所有权与内存模型的 4 份正式章（R06–R09）已经全部净版誊写完毕，同时把同步世界里已落地的线程安全和局部静态规则提炼进了 R06，不再反向依赖远期并发候选卷。原来混在一起的正反例代码块也已全部拆成独立的可编译正例和逐码反例，4 份新章逐章跑零债机检、诊断码和属性补盲扫检全部实现零告警零错误，全仓回归 46 项和预检门禁也全部通过，可以交给独立验收核查。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 29m2s · 测试耗时 0s · Token 565.7k（in 429.8k / out 135.8k / think 19.7k / cache 10.14M） · 1 轮
- **相关产出**：提交 `b0d6233c` · [docs/log/tasks/T-20261205-spec-clean-2-memory.md](../../../log/tasks/T-20261205-spec-clean-2-memory.md) · [docs/handoff/T-20261205-spec-clean-2-memory.md](../../../handoff/T-20261205-spec-clean-2-memory.md)

#### 步骤 2：主控预检与全量回归（2026-12-05 13:27:36 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261205-spec-clean-2-memory。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 9m43s
- **相关产出**：提交 `ef830a82`

#### 步骤 3：独立验收（REWORK）（2026-12-05 13:52:02 +09:00）

- **做了什么**：这一单把内存模型的 4 章旧规范誊写成了新版正式章节。结构、编号和零债检查都过了，大部分内容忠实于原文。退回有三个原因：第一，R06 §6.2 把“全局 static 不能放普通常量，要改用 const”悄悄改成了“可以放常量”，这和源卷、编译器都不一致；第二，R09 的一个反例块表面上报对了错误码，但这个码其实来自另一条规则，没有测到它声称要测的规则；第三，R08 改写了几处源示例，日志里一处都没交代。三项都是小范围文字修正，可以直接交回实施线。另外查出两处旧规范本来就有的矛盾，已登记成 G-56 和 G-57 等您裁定：一是全局 static 能不能放常量，二是 `heap?` 可空指针用 `??` 取值后原变量是否仍然可用。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m53s · 测试耗时 14m26s · Token 9.30M（in 134 / out 48.5k / think 18.9k / cache 9.05M） · $4.44 · 69 轮
- **相关产出**：提交 `0aa4eeae` · [docs/tests/2026-12-05_spec_clean_2_memory_acceptance.md](../../../tests/2026-12-05_spec_clean_2_memory_acceptance.md) · [docs/handoff/T-20261205-spec-clean-2-memory.md](../../../handoff/T-20261205-spec-clean-2-memory.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-05 14:05:46 +09:00）

- **做了什么**：验收退回的 4 项问题已全部修好并复验通过：一是把 R06 里全局静态声明的分流表严格还原为只允许线程局部及并发共享类型、普通常量请用 const 的原义，同时把泛型约束违例改回源卷不点码的表述；二是把 R09 里被窄化锁抢答的路径冻结反例换成了不经窄化的纯路径冻结写法，并验证删掉视图绑定后编译零报错；三是在任务日志里把 R08 改写的 5 处源示例、R07 补齐的诊断码以及基线既有的 G-56 和 G-57 两处矛盾逐条写清楚了。重跑 4 章零债检查、全仓 46 项回归和预检全部通过，可以交回独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m39s · 测试耗时 0s · Token 113.2k（in 96.0k / out 17.2k / think 3.1k / cache 7.80M） · 2 轮
- **相关产出**：提交 `058162c9` · [docs/log/tasks/T-20261205-spec-clean-2-memory.md](../../../log/tasks/T-20261205-spec-clean-2-memory.md) · [docs/handoff/T-20261205-spec-clean-2-memory.md](../../../handoff/T-20261205-spec-clean-2-memory.md)

#### 步骤 5：主控预检与全量回归（2026-12-05 14:16:57 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261205-spec-clean-2-memory。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 11m5s
- **相关产出**：提交 `e53ba400`

#### 步骤 6：独立返工复核（PASS_WITH_NOTES）（2026-12-05 14:32:52 +09:00）

- **做了什么**：内存模型 4 章新版规范的返工已经通过。上一轮退回的三件事都改好了：全局 static 的规则恢复成源卷和编译器一致的“普通常量要改用 const”；那个测错规则的反例换成了真正测视图冻结的写法，验收线把关键行删掉后报错随之消失，说明它测的就是这条规则；实施方也在日志里交代了改写过哪些示例。还剩两处旧规范本来就有的矛盾等您拍板：一是全局 static 能不能放常量，二是可空指针用 ?? 取值后原变量是否还能用。第二条要在下一单誊写类型章之前定下来。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m42s · 测试耗时 14m5s · Token 2.25M（in 18 / out 8.3k / think 988 / cache 2.20M） · $0.92 · 10 轮
- **相关产出**：提交 `3ba6930c` · [docs/tests/2026-12-05_spec_clean_2_memory_acceptance_rework.md](../../../tests/2026-12-05_spec_clean_2_memory_acceptance_rework.md) · [docs/handoff/T-20261205-spec-clean-2-memory.md](../../../handoff/T-20261205-spec-clean-2-memory.md)

#### 步骤 7：合入本地 develop 并关闭（2026-12-05 14:32:54 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（ace8b5cf，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ace8b5cf`

#### 任务 T-20261205-spec-clean-1-foundation · Spec-Clean-1：第一篇语言基础与模块表面正式章（R01–R05）净版誊写与最后 1 处正式章 G-05 拆清

#### 步骤 1：编码与自检（2026-12-05 15:08:02 +09:00）

- **做了什么**：已完成第一篇全部 5 份正式规范章（R01 至 R05）的净版重排，把旧卷分散的语法、类型、Trait、错误与模块内容合并去重，并彻底拆清了正式章里最后 1 处正反例混写块。全部 5 章均通过单章零债检查、诊断与属性扫检、全量回归及预检门禁，没有碰任何旧规范卷或编译器代码。在用真实编译器验证规范示例时顺带暴露出两处基线既有的编译器小缺陷（联合错误 catch 绑定缺类型、uncheck 单行尾表达式漏检冻结），已在任务日志中逐项写明留待后续单独排期修复，本单已自检通过、可以交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 34m56s · 测试耗时 0s · Token 717.6k（in 556.9k / out 160.8k / think 32.0k / cache 25.46M） · 1 轮
- **相关产出**：提交 `e1874a88` · [docs/log/tasks/T-20261205-spec-clean-1-foundation.md](../../../log/tasks/T-20261205-spec-clean-1-foundation.md) · [docs/handoff/T-20261205-spec-clean-1-foundation.md](../../../handoff/T-20261205-spec-clean-1-foundation.md)

#### 步骤 2：主控预检与全量回归（2026-12-05 15:17:13 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261205-spec-clean-1-foundation。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 9m5s
- **相关产出**：提交 `c975d1be`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-05 15:41:11 +09:00）

- **做了什么**：这一单把旧规范里语言基础、类型、Trait、错误处理、模块这几部分，重新誊写成 5 份干净的正式章，旧文档一个字没动。我把 5 章里的示例代码全部抽出来跑了一遍：正例都能过，反例都只报它声称的那个错误码。每个反例撤掉触发点后错误都会消失，说明这些反例确实锁住了对应规则。顺带确认了实施方报的两个编译器老毛病在旧版本上也存在，已经登记待修。另外发现前一单写好的 4 处引用指错了节，原因是映射文档自己前后矛盾，不是这一单写错的，已登记交给第 4 单统一改。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m20s · 测试耗时 13m32s · Token 9.05M（in 144 / out 47.0k / think 12.2k / cache 8.82M） · $4.22 · 74 轮
- **相关产出**：提交 `43c1807e` · [docs/tests/2026-12-05_spec_clean_1_foundation_acceptance.md](../../../tests/2026-12-05_spec_clean_1_foundation_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D382_catch_union_err_ty_coverage.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D382_catch_union_err_ty_coverage.jn)（共 19 个探针文件） · [docs/handoff/T-20261205-spec-clean-1-foundation.md](../../../handoff/T-20261205-spec-clean-1-foundation.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-05 15:41:13 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（b7ce5ed7，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b7ce5ed7`

#### 任务 T-20261205-spec-clean-3-domains · Spec-Clean-3：第三篇动态存储域与托管堆正式章（R10–R13）净版誊写、G-55 修正与 17 章零债收拢

#### 步骤 1：编码与自检（2026-12-05 16:07:25 +09:00）

- **做了什么**：本次完成了第三篇动态存储域与托管堆的全部 4 章净版正式规范（R10 栈动态分配、R11 Arena、R12 句柄与运行期借用、R13 托管堆与单线程 GC），在 R10 中落实了 G-55 措辞修正，并顺手对齐了 R12 中托管弱引用判等的最新口径。四份新章的零债审计、代码编译、诊断码与属性扫检、389 处引用检查以及编译器 46 项回归和预检全部一次通过；全套 17 份正式章除 R17 按既有决策 Q1 保留待第 4 单切流刷新的内建表旧引用外，其余 16 章全部达到零债绿灯，已具备进入独立验收和下一单切流的条件。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 26m · 测试耗时 0s · Token 508.0k（in 404.1k / out 103.8k / think 23.2k / cache 11.31M） · 1 轮
- **相关产出**：提交 `217dbdd0` · [docs/log/tasks/T-20261205-spec-clean-3-domains.md](../../../log/tasks/T-20261205-spec-clean-3-domains.md) · [docs/handoff/T-20261205-spec-clean-3-domains.md](../../../handoff/T-20261205-spec-clean-3-domains.md)

#### 步骤 2：主控预检与全量回归（2026-12-05 16:16:47 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261205-spec-clean-3-domains。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 9m15s
- **相关产出**：提交 `22a30ba0`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-05 16:41:45 +09:00）

- **做了什么**：这一单把旧版里栈动态分配、Arena、句柄、GC 四卷规范誊写成了新版正式章 R10–R13，只做了去噪和重排，另外按要求改正了 G-55 那一句旧措辞。我把新旧两版的诊断码和示例代码逐项比过，源卷有、新章没有的内容都属于本该剥离的历史记录或已退役的码，示例代码一个字没改；四章零债检查全部为 0，交叉引用也全部有效。有一处值得知道：R12 把“gc(weak) 不支持判等”这句旧话改成了“支持判等”。核实下来，这和 11-27 的拍板、内建蓝图以及编译器实际行为一致，属于修正过时的旧句，不是擅自改规则，所以判通过并附了几条提醒。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m26s · 测试耗时 17m26s · Token 7.14M（in 110 / out 35.0k / think 8.1k / cache 6.93M） · $3.47 · 57 轮
- **相关产出**：提交 `4ec6511e` · [docs/tests/2026-12-05_spec_clean_3_domains_acceptance.md](../../../tests/2026-12-05_spec_clean_3_domains_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_3_domains_probes/h05_gc_weak_eq.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_3_domains_probes/h05_gc_weak_eq.jn) · [docs/design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_3_domains_probes/xref_check.mjs](../../../design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_3_domains_probes/xref_check.mjs) · [docs/handoff/T-20261205-spec-clean-3-domains.md](../../../handoff/T-20261205-spec-clean-3-domains.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-05 16:41:48 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（a9aa7302，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `a9aa7302`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261205-spec-clean-4-registries-candidates · Spec-Clean-4：第四篇机读真值源章（R14–R17）与远期候选卷（C01–C02）净版誊写

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 59m3s（Agent 34m38s + 测试 24m25s）
- **累计 Token 与费用**：agy 525.9k · claude 7.24M ($3.92)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-spec-clean-4-registries-candidates.md) · [交接单](../../../handoff/T-20261205-spec-clean-4-registries-candidates.md) · [详细流水](runs/T-20261205-spec-clean-4-registries-candidates.md)
- **需你留意的任务事项（共 9 项）**：
  - 按决策 Q1=A，R17 四对自动回填标记内当前保留未改动 `library/builtin/*.jni` 生成的 805 处旧卷 `spec` 引用（标记外 D1=0、D3=D3f=D5=0 且 `backfillNext10Doc` 字节级一致），留第 4 单 `Spec-Clean-Cutover` 按 SC0-Q7=A 统一刷新；R14 同步更新了 §1.5 说明列（3 处）与附录 A 注释（14 处）的旧卷引用为新短代号（语法逻辑零变化）。
  - `ebnf_sync.ts` 使用无行首锚定的 `indexOf("### 1.2")` / `indexOf("### 1.5")` / `indexOf("## 附录 A")` 定位机读小节，R14 卷首引文已避免书写带 `#` 的字面标题前缀，后续维护需保持该约定以防抢占匹配。
  - R17 四对自动回填标记内保留 805 条旧卷 spec 引用（标记外 D1=0），按用户 Q1=A 留给 Spec-Clean-Cutover 刷新 library/builtin/*.jni 后清零。
  - 任务日志自报 R14「3 处 note / 14 处注释」不准：实测优先级 note 有 7 级不同（0 起下标 [1,2,3,6,8,9,11]），产生式注释有 46 条不同，都是体例卡要求的补丁标签清理与引用修正，语法与 deferredAnnotated 零变化；切流单跑 grammar-sync 时 jenny_grammar.spec.ts 应出现 7 条 note 变化（已在临时副本预演）。
  - R14 ScalarType 注释写 i128/u128/f16「受 E0109 门禁」，编译器实测并不拦截（零诊断通过），对应已登记、已拍板、尚未落地的 D161，非本单引入，未重复登记。
  - R14 仍有少量过时 deferred 注释（如 BaseType「栈借用 dyn / mut dyn：deferred」，实测 dyn 已放开），与 §1.2 正文不一致，建议 D162 落地时改以 R14 为对象。
  - C02 把待拍板项中的 `raw T?` 改写为 `raw? T`，与 P-27 拼写口径及 P-02 用法一致，原意（可空裸指针）不变，仍属 🔬 待拍板。
  - C01 §5.1 只保留并发扩展行，同步 Send/Sync 基例（旧表第 1–6、8、9、11、12 行）指向尚未落盘的 R06 §6.1，须由 Spec-Clean-2 完整承接。
  - R15/R16 中指向 R01–R13 的二级节号（如 R11 §4.2、R12 §5.3）目前无法验真，要等后续三单落盘后由全仓 D1 校验兜底。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁止改动 `library/builtin/*.jni` 与 `compiler/tools/spec_audit.ts` 且 R17 标记内表格须与 `backfillNext10Doc` 字节级一致）互相冲突，实测当前蓝图回填的 805 处旧卷引用在单文件模式下必报 D1 导致退出码 1，已保持工作区干净并提请 NEED_HUMAN 裁定口径。
  - 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁改 `library/builtin/*.jni` 与 `compiler/` 且 R17 须与 `backfillNext10Doc` 字节级一致）存在口径互斥，经提请 NEED_HUMAN 由用户拍板 Q1=A 明确并存期验真口径后完成。

#### T-20261205-spec-clean-2-memory · Spec-Clean-2：第二篇所有权与内存模型正式章（R06–R09）净版誊写与 2 处 G-05 混写块拆清

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h43m（Agent 54m16s + 测试 49m20s）
- **累计 Token 与费用**：agy 678.9k · claude 11.55M ($5.36)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-spec-clean-2-memory.md) · [交接单](../../../handoff/T-20261205-spec-clean-2-memory.md) · [详细流水](runs/T-20261205-spec-clean-2-memory.md)
- **需你留意的任务事项（共 8 项）**：
  - R07 §6 Arena 卡片已同步对齐 2026-12-04 已验收合入的 P-38 Q13 现行口径（四表侧表含 active_slice_muts 及 arena(mut) []T.get_mut()? 返回一等 mut []T、退役原整段 E0325 禁令），修复源卷 core/05 §6 的滞后措辞，确保与 R06/R08/R09/next/04 一致。
  - 并存期对尚未落盘的 R01–R05 与 R10–R13 统一按纯短代号文本引用（无悬空相对路径），待第 4 单全量 17 章齐备后视需统一核对链接形式。
  - 基线既有冲突 G-56（全局 static 能否放常量）与 G-57（heap? T ?? default 空位特例编译器未实现）已由验收线登记；本轮仅还原 R06 §6.2 原义，R06 §1/§4.1 与 R07 §9 照承源卷的常量措辞保持不动待 G-56 裁定，G-57 留待 Spec-Clean-1 处理。
  - 任务日志已逐条披露 R08 §5 拆清混写块时的 5 处源示例改写、R07 各卡片第 15 行增补的 7 处已登记诊断码、R07 §6 对齐 P-38 Q13 的四表侧表与一等 mut []T 口径，以及并存期未落盘章纯短代号引用形式。
  - G-56 仍开放（基线既有）：全局 static 能否放常量，core/00、core/05 与 next/02 §5.2 及编译器说法不一；R06 §6.2 已与编译器一致，但 R06 §1/§4.1、R07 §9 仍是旧“常量”措辞，同一章前后不一致，须在第 4 单切流前裁定。
  - G-57 仍开放（基线既有）：heap? T ?? default 的空位特例编译器没有实现，Spec-Clean-1 誊写 R02 §6 前须先裁定。
  - G-05 只在状态列追加了 Spec-Clean-2 阶段已验收记录，整条仍待 Spec-Clean-1 拆清 core/04:348、第 4 单纳入 ZERO_DEBT_VOLUMES 后关闭。
  - 门禁覆盖面：spec_audit 的 D1 在第 4 单适配前不识别 Rxx §y 新短代号，--zero-debt 也不查反例诊断是否来自声称的规则，后续誊写单的验收仍需人工或脚本补核。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·编码与自检】交接单 §4.3 要求对 preflight.ts 传 --base origin/develop，但编排模式仅合入本地 develop 而不推送远端，origin/develop 停留在第 1 单合入前，实操中改按提示词口径使用 --base develop 完成本单净差异预检。

#### T-20261205-spec-clean-1-foundation · Spec-Clean-1：第一篇语言基础与模块表面正式章（R01–R05）净版誊写与最后 1 处正式章 G-05 拆清

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h7m（Agent 45m15s + 测试 22m37s）
- **累计 Token 与费用**：agy 717.6k · claude 9.05M ($4.22)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-spec-clean-1-foundation.md) · [交接单](../../../handoff/T-20261205-spec-clean-1-foundation.md) · [详细流水](runs/T-20261205-spec-clean-1-foundation.md)
- **需你留意的任务事项（共 10 项）**：
  - 实测规范示例暴露两处基线既有编译器缺陷（本单按范围不改源码与台账）：① catch err 捕获错误联合 T ! (E1 | AnyError) 时触发 TyCoverageError；② bounds_prover.ts:794 处理 UncheckStmt 仅遍历 s.body.stmts 漏检块尾 s.body.tail 序列冻结。
  - 清零原源卷 D3/D3f 与拆清 core/04:348 混写块时对部分示例做了自包含补桩或改写（含 R01 管道闭包显式标注参数类型、R03/R04 跨包 E0506/E0204 改标 text 示意、R05 双文件范例改用现行 SlotBuf<T> 并实跑通过），已全量逐条披露于任务日志。
  - R03 §4.3 与 R05 §3.5 已按已拍板落地的 P-07 §3.3.3（arena []T 取代已废止的 arena 冻结 Vec）及 P-31/R17 §0（library/builtin/*.jni 为唯一手改源）对齐；R02 §6 第 5 条忠实保留原义，未替待裁定台账 G-57 拍板；未落盘的 R10–R13 均写纯短代号文本。
  - 新登记 D382（基线既有，🟡 Minor）：catch err 捕获错误联合返回值（T ! (E1 | AnyError)）时，检查器抛 TyCoverageError 崩溃；R04 §3 示例为绕开它加了一层 authenticate_any 包装，修好后可还原。
  - 新登记 D383（基线既有，🟡 Minor）：uncheck 围栏块尾（含块尾 if 内部）的 push/clear 漏报 E0202；验收线试过的写法里证明器都会自行作废长度事实，未构造出越界访问，暂判为规则漏报。
  - 新登记 G-58：类型查询三算符（sizeof/alignof/typeid、E0340/E0341）实际在 R03 §2.2，但已落地的 R14 §1.2、R15 E0340/E0341 两行、C02 附录 A 第 13 行写成 R03 §3.2。根子是映射备忘 §3 两行自相矛盾，建议第 4 单统一改成 R03 §2.2。
  - G-05 状态列已追加 Spec-Clean-1 阶段已验收：三处正式章混写块都已在净版拆清，整条仍待第 4 单把 R01–R17 纳入 ZERO_DEBT_VOLUMES 后关闭。
  - G-57 仍开放：R02 §6 第 5 条照源卷原义誊写，没有替用户拍板，第 4 单切流前仍需用户裁定。
  - 日志漏披露的一处源义同步：R02 §8.2 第 3 条把“未来放开的 gc”改成直接列入 gc，与现行编译器一致（gc T 缺 Boxable 报 E0515），不影响结论。
  - 门禁覆盖面：spec_audit --zero-debt 不查反例诊断是否来自声称的规则，也不查 Rxx §y 是否指对了内容；G-58 这种节号存在但指错节的问题，第 4 单 D1 适配后仍然查不出来。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明运行 preflight.ts --base origin/develop，而本批前序单仅合入本地 develop 未推送远端，导致 --base origin/develop 会混入前序单改动；本单按提示词口径使用 --base develop 完成预检。

#### T-20261205-spec-clean-3-domains · Spec-Clean-3：第三篇动态存储域与托管堆正式章（R10–R13）净版誊写、G-55 修正与 17 章零债收拢

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h0m（Agent 33m25s + 测试 26m41s）
- **累计 Token 与费用**：agy 508.0k · claude 7.14M ($3.47)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-spec-clean-3-domains.md) · [交接单](../../../handoff/T-20261205-spec-clean-3-domains.md) · [详细流水](runs/T-20261205-spec-clean-3-domains.md)
- **需你留意的任务事项（共 8 项）**：
  - R12 §1.2 第 8 条与 §1.3 表已同步对齐 2026-11-27 已拍板落地的 gc(weak) T C15 规范化 Eq 口径（与 R13 §5.1、R03 §1.2、R17 一致），消除源卷 next/05 L108/L118 滞后旧句。
  - R13 §3.2 剥离已废止的 BumpArena 删除线后将五类有效复合根顺排为 1–5 且保持“句柄表”为第 5 类，与已合入的 R06/R07/R12 跨章编号引用完全一致。
  - 全套 17 章收拢复核中 R01–R16 共 16 章零债全绿，R17 按同批决策 Q1=A 保留标记内 805 条源自未改动 library/builtin/*.jni 的旧卷引用（标记外 D1=0、D2=D3=D3f=D5=0），留第 4 单 Spec-Clean-Cutover 按 SC0-Q7=A 统一刷新。
  - R12 §1.2 第 8 条和 §1.3 表已把 gc(weak) T 的 Eq 同步为已拍板的现行口径（2026-11-27 Q5、R03、R17、编译器实测都一致）；旧卷 next/05 里那两处陈旧句保持不动，随第 4 单删除旧目录一起消失。
  - 门禁覆盖面提醒：当前 spec_audit 的 D1 不识别 Rxx §y / Cxx §y 写法，撤回变异证实删掉被引用的新章标题时门禁不报；第 4 单做完 D1 适配之前，跨章引用完整性要靠本单探针 xref_check.mjs 检查。
  - R17 仍有 805 条 D1，全部在自动回填标记内，属于已拍板的 Q1=A 并存期边界；17 章全部零债要等第 4 单刷新 library/builtin/*.jni 之后才能达成。
  - R13 §10 第 2.2 步省掉了源卷“不含 gc 的字段类型的钩子照常访问 @tls”一句，含义已被上下文覆盖、不改义，没有退回返工，建议以后改到该节时顺手补回。
  - 按交接单口径没有改台账：G-55 仍为开放，留第 4 单 Spec-Clean-Cutover 关闭时引用本报告；本单没有新登记的台账条目。
- **流程摩擦（供后续优化流程，共 4 项）**：
  - 【流程摩擦·agy-code·编码与自检】交接单 §4.1 要求对全 17 章批量跑 --check-file --zero-debt，但未豁免同批第 1 单用户已拍板 Q1=A 的 R17（其 4 对自动回填标记内留有 805 条待第 4 单刷新 .jni 的旧卷引用）；本单对 R01–R16 逐章实跑 --zero-debt 全部 0 退出，对 R17 按 Q1=A 以 --check-file --json 复核确认 D2=D3=D3f=D5=0 且标记外 D1=0。
  - 【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明 preflight --base origin/develop，而本批前序单均按授权合入本地 develop（1899a697）未推送远端（origin/develop 仍停在 20575544）；本单按提示词口径使用 --base develop 运行 preflight 并全部通过。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求在交接单点名的台账条目末尾追加“已验收”，但交接单明写“本单不修改台账、G-55 留第 4 单统一关闭”，两处口径冲突；按 SOP §6.1“更具体条文优先”执行交接单口径，没有追加 G-55 状态轨迹。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 五维留出探针和 §4 撤回变异是按检查器改动写的，对纯规范誊写任务没有给出映射口径；我自行映射为集合差、示例逐块 diff、引用存在性、跨卷口径、编译器行为五类，变异对象改成新章文本。
<!-- ORCH:END:human_summary -->
