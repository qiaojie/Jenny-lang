# 批次 `B-20261202-std-prep-frontend` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-std-prep-frontend | std Phase 1.1 前端清障（Std-Prep-Frontend）：根治 D339（WHITE_BOX 收紧与非 STD_TAGS std.* 效果边）与 D340（配对双固有 impl 实体键 ICE、门面私有导入隔离与 std.mem 测试段） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261202-std-prep-frontend | [交接单](../../../handoff/T-20261202-std-prep-frontend.md) · [流水](runs/T-20261202-std-prep-frontend.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261202-std-prep-frontend | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单『规范变更级别』写明只同步 next/02 §5.1 第 8 行和 core/04 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P02 | T-20261202-std-prep-frontend | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单把 D340 #2 的私有 import 隔离写成『用户已定』，但没有给出可见性规 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P03 | T-20261202-std-prep-frontend | 第 0 步核对结论：D339 与 D340 #1、#3 的方案方向和触点基本完整，可以放行，但要补几处同步和验证。D34：D340 #2 要求：门面 mod.j | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P04 | T-20261202-std-prep-frontend | 【流程摩擦·claude-acceptance·独立验收与对齐基准】【流程摩擦·编排器】claude 最终输出不是合法回执（会话交回执后又继续了一轮），主控改用 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P05 | T-20261202-std-prep-frontend | 第 1 次收单未通过，已续接验收会话要求追加修正提交：本轮验收前已合并解冲突，但验收报告缺少“## 合并解冲突清单”章节，请补记各冲突文件的取舍依据 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P06 | T-20261202-std-prep-frontend | 验收线写入越界（续接 1 次后仍未修正）：本轮验收前已合并解冲突，但验收报告缺少“## 合并解冲突清单”章节，请补记各冲突文件的取舍依据 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P07 | T-20261202-std-prep-frontend | 验收线写入越界（续接 1 次后仍未修正）：验收线在 orch/T-20261202-std-prep-frontend-acc 上的提交未通过收单检查（与 pr | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P08 | T-20261202-std-prep-frontend | 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮补充第 2 条要求按决策 Q2 处理验收线写入越界，但决策单 T-20261202-st | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P09 | T-20261202-std-prep-frontend | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 2 要求测 use pkg.{Item as Alias} 导入重 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P10 | T-20261202-std-prep-frontend | 验收线退回：compiler/src/module/package.ts buildVisibleImplFilter：按 surface/02 §4.3 规则 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
| P11 | T-20261202-std-prep-frontend | 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求在提案卷首最新一条“> **状态**”行末尾追加已验收，但 P-36 卷首的状态行 | 低 | 已处理 | [issues/T-20261202-std-prep-frontend.md](issues/T-20261202-std-prep-frontend.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261202-std-prep-frontend | 规范裁定：第 0 步核对结论：D339 与 D340 #1、#3 的方案方向和触点基本完整，可以放行，但要补几处同步和验证。D34 | 已拍板 | 选 A：采纳四条可见性规则 | [decisions/T-20261202-std-prep-frontend_Q1.md](decisions/T-20261202-std-prep-frontend_Q1.md) |
| Q02 | T-20261202-std-prep-frontend | 运行异常：验收线写入越界（续接 1 次后仍未修正） | 已拍板 | 选 retry：人工 retry | [decisions/T-20261202-std-prep-frontend_Q2.md](decisions/T-20261202-std-prep-frontend_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，落地 `P-36 v2` 拍板后的标准库开工前**纯前端静态清障切片 `Std-Prep-Frontend`**（原 `Std-Prep-DropEff` 中的 `D133` 已于 `6f53a97c` 独立验收合入，本批次聚焦红队实测新检出的 **`D339`** 与 **`D340`**）。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**，带第 0 步。

- **零冲突并行窗口：** 本批次完全不触碰 `compiler/runtime/*`（`jrt.ts`）与 `library/builtin/*.jni`，可与轨 B **`B-20261201-jrt-profiler-a1`** 及主线 `S2.8` **同时并行开跑**；抢在切片 C 大改 `decl_check/` 之前合入可避免后续合并冲突。

#### 任务：`T-20261202-std-prep-frontend` —— 堵住白盒容器跨线程漏洞与标准库效果断边（`D339`），打通容器双 `impl` 配对与门面封装（`D340`）

- **要解决什么问题？**
  1. **白盒容器硬编码隐患（`D339` 前半）：** 编译器此前把尚未实现的 `"VecDeque"`、`"HashMap"`、`"LruCache"` 按名字硬编码进了内建白盒表 `WHITE_BOX`——不仅让内部持线程私有 `handle(own)` 的 `LruCache` 逃过跨线程 `Send` 检查，还会让未来装着 `gc` 对象的标准库 `HashMap` 落入 `jrt` 未实现的白盒分支触发内部断言崩溃。
  2. **非宿主 `std.*` 模块效果断边（`D339` 后半）：** 效果推导器此前遇到不在 6 个系统模块名单里的 `import std.*`（如 `std.time`、`std.collections`）直接跳过，导致模块内真实发生的能力或句柄分配事实完全不往调用方传。
  3. **标准库双轨容器与两级门面的三处编译障碍（`D340`）：** ① `HashMap` 在 `.jni` 和 `.jn` 同时写“任意 `V` 的 `with/modify`”与“`V: Clone` 专属的 `get`”两个 `impl` 块时，配对合并器因键不含约束把两边方法混在一起触发编译器崩溃；② 门面 `mod.jn` 私有导入子模块会把内部扩展 Trait 泄漏给外部包；③ 任何导入 `std.mem` 的包跑 `jenny run` 都会被 `std/mem/mod.jni` 的存量测试段卡红。
- **打算怎么做？**
  - 把 `WHITE_BOX`（及 `next/02 §5.1` 第 8 行、`gc_typeinfo`）严格收紧为仅内建 `Vec` 与 `SlotBuf`，让纯 `.jn` 标准库容器自然按字段归纳；
  - 让效果推导器对非硬编码标签的 `std.*` 模块照常建立真实模块调用边，清理 `library/std/Tapestry.toml` 非规范旧标签；
  - 为配对与代码生成实体键补上规范化泛型约束签名（同时保住 `.jni`/`.jn` 约束写错时的 `E0114` 报错），隔离私有 `import` 的扩展 `impl`，并修通 `std.mem` 测试段。

#### 开跑

推送本批次基准到 `origin/develop` 后，运行 `node tools/orchestrator.ts run B-20261202-std-prep-frontend`。

#### 详细文档链接
- 交接单：[T-20261202-std-prep-frontend.md](../../../handoff/T-20261202-std-prep-frontend.md)
- 架构提案：[stdlib_architecture_and_rust_parity_proposal.md](../../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)（`P-36 v2`）

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-02 19:51:13 +09:00）

- **做了什么**：这一步只做了动手前的全面摸底与设计，没有写实现代码，也没有碰运行时或内建蓝图。我们把五个复现问题逐一实测确认，查清了全部根因，还在效果推导同一文件里顺带发现两处相邻同源缺口（模块限定类型关联调用被截胡、跨包调用标准库未回退标准库依赖配额），按规程一并纳入连带根治。整套零平行状态表的根治方案和影响面预测已写进任务日志并提交，没有待拍板的分歧，可以交验收线核对放行。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m14s · 测试耗时 0s · Token 455.5k（in 389.1k / out 66.3k / think 42.5k / cache 8.46M） · 1 轮
- **相关产出**：提交 `cba0f28e` · [docs/log/tasks/T-20261202-std-prep-frontend.md](../../../log/tasks/T-20261202-std-prep-frontend.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-12-02 19:55:18 +09:00）

- **做了什么**：这一步只读核对实施方的施工方案。白盒容器收紧、标准库效果传导、配对双 impl 的 ICE、std.mem 测试段这几块，方案方向对、触点也找全了。问题出在"私有 import 不得泄漏 Trait impl"这一项：实施方自己定了四条可见性规则，规范里没有对应条文，适用范围还从您拍板的"外部包"扩到了同一个包里的模块之间，并会影响泛型约束能否满足。这等于新增一条语言规则、扩大报错范围，所以请您先定下规则边界，再进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m · 测试耗时 0s · Token 2.76M（in 56 / out 22.1k / think 12.2k / cache 2.61M） · $1.95 · 30 轮
- **相关产出**：[docs/handoff/T-20261202-std-prep-frontend.md](../../../handoff/T-20261202-std-prep-frontend.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-12-02 20:11:45 +09:00）

- **做了什么**：用户拍板选择 A（resume）：采纳四条可见性规则。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q1.md](decisions/T-20261202-std-prep-frontend_Q1.md)

#### 步骤 4：编码与自检（2026-12-02 21:08:28 +09:00）

- **做了什么**：std Phase 1.1 前端清障（Std-Prep-Frontend）已完成编码并自检通过，待独立验收：彻底修复 D339（白盒容器收紧至 Vec/SlotBuf、用户遮蔽防线及非 STD_TAGS 的 std.* 效果边传导）、D340（配对双固有 impl 规范约束键、跨包私有导入 Trait impl 隔离 Q1=A、std.mem 测试段与下游 run）以及同触点连带 D346（Gate 1b 普通跨包调用边回退 std 配额）。未触碰 compiler/runtime/* 与 library/builtin/*.jni，导出副本全量回归 44/44、新种子 fuzz 956296000 零缺陷、preflight 全项通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 56m39s · 测试耗时 0s · Token 757.8k（in 610.8k / out 147.0k / think 36.3k / cache 31.70M） · 2 轮
- **相关产出**：提交 `7c1f6a58` · [docs/log/tasks/T-20261202-std-prep-frontend.md](../../../log/tasks/T-20261202-std-prep-frontend.md) · [docs/handoff/T-20261202-std-prep-frontend.md](../../../handoff/T-20261202-std-prep-frontend.md)

#### 步骤 5：主控预检与全量回归（2026-12-02 21:16:26 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261202-std-prep-frontend。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m53s
- **相关产出**：提交 `63844c1d`

#### 步骤 6：验收前合并基准并解冲突（2 个文件）（2026-12-02 21:18:41 +09:00）

- **做了什么**：这一步只做了合并：把最新 develop 合进本单分支，两处冲突都在文档里，没碰代码和规范正文。回归目录里有三行两边都追加了新的测试记录，我按时间先后把两边的记录串在一起，一个数字都没删、没改；台账 D339 这条，两边新加的状态记录也都保留了，先写 Wave 2 出口延期获批，再写本单已修复、待验收。合并后的检查都通过，工作树干净。用户拍板的 Q1（四条可见性规则只用于跨包）在实施提交里已经补进 surface/02，条文是否到位留到正式验收时核对。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m10s · 测试耗时 0s · Token 1.11M（in 46 / out 10.6k / think 3.0k / cache 1.05M） · $0.80 · 24 轮
- **相关产出**：提交 `69f9c491`

#### 步骤 7：人工决策 Q2（选 A）（2026-12-02 22:22:11 +09:00）

- **做了什么**：用户拍板选择 A（hold）：用量到上限了，恢复后继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q2.md](decisions/T-20261202-std-prep-frontend_Q2.md)

#### 步骤 8：人工重试（回到 ACCEPTING）（2026-12-02 22:59:26 +09:00）

- **做了什么**：用户触发 retry，保留现场与 sessionId 回到 ACCEPTING 重试。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q2.md](decisions/T-20261202-std-prep-frontend_Q2.md)

#### 步骤 9：独立验收（REWORK）（2026-12-02 23:11:49 +09:00）

- **做了什么**：这一单清理 std 前端的几个老问题，大部分修得对：容器白盒收紧、std 效果传导、配对双固有 impl、std.mem 测试段都通过了留出探针，嵌套 HashMap 在 GC stress 档运行时，旧版崩溃、新版跑通。退回原因在“私有导入的 Trait impl 不让外部包看见”这条：规范写明，跟着重导出类型放行的 impl 必须写在该类型的定义或重导出模块里，代码没核对这个条件，私有模块里的 impl 照样漏给外部包。另外有两条放行规则删掉后所有测试仍然全绿，等于没有测试锁住。修法明确，改动只在一个函数里，加三条语料即可。顺带登记了两个旧版本就有、和本单无关的运行期问题（D350、D351）。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m19s · 测试耗时 0s · Token 10.53M（in 130 / out 55.0k / think 16.7k / cache 10.24M） · $5.01 · 67 轮
- **相关产出**：提交 `20797b10` · [docs/tests/2026-12-02_std_prep_frontend_acceptance.md](../../../tests/2026-12-02_std_prep_frontend_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/README.md)（共 89 个探针文件） · [docs/handoff/T-20261202-std-prep-frontend.md](../../../handoff/T-20261202-std-prep-frontend.md)

#### 步骤 10：返工修改（第 1 轮）（2026-12-02 23:23:17 +09:00）

- **做了什么**：已完成验收退回的 4 项返工并自检通过，待独立验收复核：补齐了跨包 Trait 实现隔离规则 ③ 的模块位置条件，现在经门面重导出的用户类型只放行声明在定义模块或重导出链经过模块里的实现，私自放在第三私有模块里的实现会被准确拦截；同时新增了 4 条正反例语料（涵盖定义模块、重导出中间模块、私有第三模块拦截以及规则 ④ 内建 Clone 放行），4 组撤回变异全部变红，导出副本全量回归 44/44 与 preflight 全项通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m26s · 测试耗时 0s · Token 131.4k（in 106.7k / out 24.7k / think 7.5k / cache 8.24M） · 3 轮
- **相关产出**：提交 `effe1237` · [docs/log/tasks/T-20261202-std-prep-frontend.md](../../../log/tasks/T-20261202-std-prep-frontend.md) · [docs/handoff/T-20261202-std-prep-frontend.md](../../../handoff/T-20261202-std-prep-frontend.md)

#### 步骤 11：主控预检与全量回归（2026-12-02 23:28:23 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261202-std-prep-frontend。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m1s
- **相关产出**：提交 `4f1d038e`

#### 步骤 12：验收前合并基准并解冲突（1 个文件）（2026-12-02 23:31:29 +09:00）

- **做了什么**：develop 分支新合入了运行期计数分析器（JrtProfiler A1）。合并时只有回归门禁清单 regression_catalog.md 冲突，而且两边改的是不同行。E43（导入方向守卫）这行本单没动，用 develop 的新数字（扫描 25 个文件、自检 30 项）；E44（降级层单测）这行 develop 没动，保留本单补的 D339 实测记录；develop 新加的 E45 行原样保留。合并后自己跑了类型检查、四个一致性检查、规范语料、运行测试和守卫，全部通过，可以交主控做全量实测。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m1s · 测试耗时 0s · Token 2.25M（in 18 / out 4.1k / think 325 / cache 2.23M） · $0.69 · 10 轮
- **相关产出**：提交 `da97488f`

#### 步骤 13：独立返工复核（PASS_WITH_NOTES）（2026-12-02 23:54:02 +09:00）

- **做了什么**：上一轮退回的问题已修好：隐藏模块里给公开类型写的 Trait 实现，现在外部包确实看不到了。实施方补了 4 条测试，我把对应规则逐条撤掉，每次都有测试准确报错，说明这些规则被锁住了。我另写了 3 个新场景（整体导入、另一条重导出路径、整模块重导出），表现都和规范一致，全量回归 45 项也全部通过。本单按已验收收尾；上一轮登记的两个旧问题（D350、D351）与本单无关，仍留在台账等后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m24s · 测试耗时 19m7s · Token 5.52M（in 38 / out 17.9k / think 3.2k / cache 5.45M） · $1.88 · 21 轮
- **相关产出**：提交 `3c0be575` · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/rework/r1/Tapestry.toml](../../../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/rework/r1/Tapestry.toml)（共 31 个探针文件） · [docs/tests/2026-12-02_std_prep_frontend_acceptance_rework.md](../../../tests/2026-12-02_std_prep_frontend_acceptance_rework.md) · [docs/handoff/T-20261202-std-prep-frontend.md](../../../handoff/T-20261202-std-prep-frontend.md)

#### 步骤 14：合入本地 develop 并关闭（2026-12-02 23:54:04 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（cdea73ab，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `cdea73ab`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261202-std-prep-frontend · std Phase 1.1 前端清障（Std-Prep-Frontend）：根治 D339（WHITE_BOX 收紧与非 STD_TAGS std.* 效果边）与 D340（配对双固有 impl 实体键 ICE、门面私有导入隔离与 std.mem 测试段）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h33m（Agent 1h53m + 测试 40m11s）
- **累计 Token 与费用**：agy 1.34M · claude 27.64M ($13.07)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-std-prep-frontend.md) · [交接单](../../../handoff/T-20261202-std-prep-frontend.md) · [详细流水](runs/T-20261202-std-prep-frontend.md)
- **需你留意的任务事项（共 15 项）**：
  - 严守不改 compiler/runtime/* 边界：compiler/runtime/gc_rt.ts 中 RuntimeGcTypeDesc 仍保留 VecDeque/HashMap/LruCache 超集，gc_typeinfo.ts 收紧为 Vec/SlotBuf 后为其严格子类型，留待后续 runtime 串行队列窗口清理。
  - 同触点连带根治 2 项（满足 SOP §4.3 四门槛）：effect_inferencer.ts 补齐 mod.Type.f 与成员导入类型关联调用 modTypeAssoc，并将 Gate 1b 普通跨包调用边统一复用 dropEdgeGrant 收口台账 D346（不触碰 D344）。
  - 归档只读探针 docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs 写于 D133 之前、以旧 1 参调用 inferEffects(pkg)；未改归档文件，已在 compiler/tests/sema/dropeff_tests.ts 按现行 2 参接口完整固化 r17 全部断言。
  - 编写 E0339-P52/P53 时发现 jrt.ts recvNode 对字面量 str（裸 JS string）尚未分派用户 Trait 方法；因本单严禁修改 compiler/runtime/*，P52/P53 正例改用 i64 做运行级断言（反例 N196/N197 仍沿用 str 复现 r01c），该运行期细节留待 Builtin-Prep-3（D341）一并处理。
  - 全仓 impact_scan（7228 可比文件）检出 6 个文件变化，全部为归档红队探针（r01c、r11b、r09c/ok_main.{jn,jni}、r09c/bad_get.jn）与 library/std/mem/mod.jn 的预期修复，已回填至任务日志 impact-predict 块并通过 preflight 第 6 项（预测外差异 0）。
  - 合并后回归目录里 E23/E25/E44 行的最新数字仍是本单在合并前测的（E23 接受且干净 603、E25 23 个测试、E44 29 个测试）；合并带进来的 develop 改动只有文档和 fuzz_seeds.json，这些数字要等合并后正式验收重跑来确认。
  - develop 给 D335/D337/D338/D339/D342 五条台账加了“Wave 2 出口延期”状态；其中 D339 本单已修，合并后的状态轨迹是延期在前、已修（待验收线关闭）在后，验收关闭时要一起处理。
  - 决策 Q1 选 A（四条可见性规则只用于跨包，同包维持传递可见），实施提交在 surface/02 新增了 8 行；本步没核对内容，留到正式验收。
  - 在验收必改清单要求的三条语料（E0339-N198、E0339-P55、E0339-P56）之外，额外补齐了 E0339-P57 锁死规则 ③ 的三层重导出链中间模块场景（撤回重导出链仅保留定义模块时单独变红）。
  - 这次合入的 develop 带进了 compiler/runtime（jrt.ts、gc_rt.ts、arena_rt.ts、新增 profiler.ts）的改动，都是 JrtProfiler A1 的内容，本单自己的提交没有改 runtime；做越界核查时要按“相对 merge-base、只看本单提交”的口径判断。
  - 合并后语料数从 2889 条变成 2893 条（run 2871/2871），增加的语料来自本单返工补的规则 ③/④ 语料锁和 develop 侧的变化，正式验收时以主控实测为准。
  - D350（跨包同名 Trait 方法运行期分派错实现）与 D351（字面量 str 上的用户 Trait 方法运行期未定义）是上一轮登记的基线既有缺陷，仍开放，留后续单。
  - D346 交接单没有点名，但它由本单连带根治，台账也写着“待验收线关闭”，本轮一并按“已验收（根本）”收尾。
  - P-36 只在提案总表一行追加了已验收；卷首状态行是列表项格式，不在可写范围内，需在波次出口核对时补写。
  - 提醒：规则 ③ 的重导出链遍历在菱形重导出图上会重复走路径，目前没有可见耗时，门面层级变深后可考虑记忆化。
- **流程摩擦（供后续优化流程，共 6 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单『规范变更级别』写明只同步 next/02 §5.1 第 8 行和 core/04 §5.2，但铁律 3 要求受影响的规范同批切换，而 next/03 第 506、717 行和 core/05 第 89 行同样列出这三个容器为白盒，两条要求互相冲突；本轮在 step0_notes 中按铁律 3 裁断为同批同步措辞。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单把 D340 #2 的私有 import 隔离写成『用户已定』，但没有给出可见性规则的规范落点，也没有安排规范条文更新；实施方因此只能自拟规则，同时把『待用户裁定项』写成『无』。验收线只能在第 0 步改判 NEED_HUMAN 补裁定。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】【流程摩擦·编排器】claude 最终输出不是合法回执（会话交回执后又继续了一轮），主控改用会话记录里最后一次 StructuredOutput 回执；该回执之后若还有提交，以工作分支实际 HEAD 为准。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮补充第 2 条要求按决策 Q2 处理验收线写入越界，但决策单 T-20261202-std-prep-frontend_Q2.md 不在验收 worktree 中，看不到上一轮越界的具体文件，只能按提示词列出的可写范围逐项自查后提交。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 2 要求测 use pkg.{Item as Alias} 导入重命名，现行文法不支持（报 E0105），只能改测不带重命名的成员导入。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求在提案卷首最新一条“> **状态**”行末尾追加已验收，但 P-36 卷首的状态行是列表项“- **状态（…）：**”，而 accept_rules.ts 只允许改以“> **状态”开头的行；改了会被判越界，所以只改了提案总表一行，卷首留给波次出口核对。
<!-- ORCH:END:human_summary -->
