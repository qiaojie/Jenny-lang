# 批次 `B-20261207-c99-2b-domains-modules` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-c99-2b-domains-modules | C99-2b：四类高级同步存储域、多模块 .h 防火墙与 jrt 结构体记录模式（关闭 D79/D138） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261207-c99-2b-domains-modules | [交接单](../../../handoff/T-20261207-c99-2b-domains-modules.md) · [流水](runs/T-20261207-c99-2b-domains-modules.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261207-c99-2b-domains-modules | claude 撞上额度上限（You've hit your 5-hour limit · resets 6:10pm (Asia/Tokyo)），自动等待至 2 | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P02 | T-20261207-c99-2b-domains-modules | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §5 第 3 条要求从批次 fuzz_seeds.json 取 1 个未用种子； | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P03 | T-20261207-c99-2b-domains-modules | [PASS] 1 四大真值源零漂移 · 3.2s / [PASS] 2 三件套闭环核对 · 0.0s / [PASS] 3 工作区洁净与防越界 · 0.1s / | 中 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P04 | T-20261207-c99-2b-domains-modules | 验收线退回：R1（本单交付未完成）：C99 后端打通跨模块 enum。现在依赖模块里构造自己的变体（emit_expr.ts 约 :2099 的记录变体分支；元 | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P05 | T-20261207-c99-2b-domains-modules | 验收线退回（验收线判定可自动返工（local_fix，非同根因）：根因已定位到具体消费点：后端没有使用已有的 nullifyPoints，作用域退出时也没清影子 | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P06 | T-20261207-c99-2b-domains-modules | 第 2 轮返工复核（a2b19937）结论：待用户裁定。  上一轮的两项返工 RR1 和 RR2 都已落实： - RW0：C99-2b 第 2 轮返工复核。上一 | 高 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P07 | T-20261207-c99-2b-domains-modules | agy 回执无法解析：阶段 DESIGNING 里 agy 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。 | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P08 | T-20261207-c99-2b-domains-modules | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】验收 SOP §6.1 要求设计卡有“## 待用户裁定项”一节，但没说同一任务日志里追加 | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P09 | T-20261207-c99-2b-domains-modules | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】Q1 决策单记下的去向是“DESIGNING（设计 .jni 蓝图）”，而按提示词口径， | 低 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
| P10 | T-20261207-c99-2b-domains-modules | 第 3 轮返工复核（ec6cf34b）结论：待用户裁定，已触发硬熔断。  Q1=A 要求的两项都已根治： - RR3：逐：C99-2b 第 3 轮返工复核（验收 | 高 | 已处理 | [issues/T-20261207-c99-2b-domains-modules.md](issues/T-20261207-c99-2b-domains-modules.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261207-c99-2b-domains-modules | 健全性红线：第 2 轮返工复核（a2b19937）结论：待用户裁定。

上一轮的两项返工 RR1 和 RR2 都已落实：
- RW0 | 已拍板 | 选 A：按推荐 | [decisions/T-20261207-c99-2b-domains-modules_Q1.md](decisions/T-20261207-c99-2b-domains-modules_Q1.md) |
| Q02 | T-20261207-c99-2b-domains-modules | 运行异常：agy 回执无法解析 | 已纠偏 | — | [decisions/T-20261207-c99-2b-domains-modules_Q2.md](decisions/T-20261207-c99-2b-domains-modules_Q2.md) |
| Q03 | T-20261207-c99-2b-domains-modules | 健全性红线：第 3 轮返工复核（ec6cf34b）结论：待用户裁定，已触发硬熔断。

Q1=A 要求的两项都已根治：
- RR3：逐 | 已拍板 | 选 A：继续修复 | [decisions/T-20261207-c99-2b-domains-modules_Q3.md](decisions/T-20261207-c99-2b-domains-modules_Q3.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：`C99-2a` 已验收合入并关闭最后一条开放 🔴 Major `D398`，核心同步语言表面已能编链为 32/64 位原生二进制。本批次 **`C99-2b`** 补全 `v0.2` 同步 C99 后端的最后两块核心能力——四类高级存储域全链路对接与多模块 `.jni → .h` 增量防火墙，同时关闭 `jrt` 侧长期遗留的 `D79` / `D138`，使 `benchmarks/seed_10` 全部原生跑通，为收官单 `C99-3`（`E50` 全量双后端黄金差分与 `v0.2` 准出）做好全部准备。
- **本单具体做什么（4 项核心交付，零规范变更）**：
  1. **四类高级同步存储域代码生成（严格消费 `lowerModuleGc()` 与 `runtime/c99/`，严守 `E43` R7）**：
     - **`new stack`（`RT-05`）**：入口 `__jn_stack_save()` 与全正常/错误/故障清理出口 `__jn_stack_restore()`；
     - **`BumpArena` / `arena` 族（`RT-06`）**：分配、安全轨借用守卫、`@safe` 直访检查、`KR` 读者守卫与延迟释放；
     - **`handle(own)` / `handle` / `borrow` / `rcheck`（`RT-07`）**：主柄/弱柄/延迟析构、`$2P$` 四标签守卫、`rcheck` 围栏与 `--strict-handles`；
     - **单线程双模式 `gc` + `rt_golden`（`RT-08`）**：消费 `lowerModuleGc()` 生成 `g_jn_gc_type_table[]`、影子栈 `jn_gc_shadow_frame_t`、五类复合根 `jn_gc_comp_root_t`、`KA`/`KB` 隐式守卫、`gc dyn`/`gc fn`/`gc(weak)`、7 步域退出与 `--golden-events` 13 类 NDJSON 流；确保 `rc_only` Release 与 `forbid` 物理裁剪零追踪符号残留。
  2. **多模块 / 多包（`Tapestry.toml`）`.jni → .h` 防火墙与方法分派收紧**：每个模块输出独立 `.h` + `.c`（私有声明 `static` 隔离解决同名冲突），打通跨模块限定调用 `dep.sum(...)`、多 `.o` 增量编译链接，顺带收紧 `C99-2a` 复核指出的 `tryFindMonoMethod` 启发式回落，并原生跑通全部 **`benchmarks/seed_10`（`B01`～`B10`）** 与现有纯安全 `library/std` 模块。
  3. **消除 `jrt` 差分盲区（关闭 🟡 `D79` + 🟡 `D138`）**：在 `backend/js/gen.ts` 补齐结构体记录模式在 `match` 与 `is` 中的代码生成，去掉 `E0319-P4` 与 `E0319-P7` 的 `exec: skip`。
  4. **新增 `compiler/tests/c99/domains_modules_tests.ts`（并入 `E49` 常驻守卫，`E50` 保留给 `C99-3`）**：覆盖四类存储域正反例与故障拆栈、黄金事件流校验、物理裁剪符号验证、`benchmarks/seed_10` 64 位 + 真 32 位（`--target-bits=32`）与 Linux `ASan+UBSan` 0 报错、`live_allocs == 0`。
- **明确不做什么**：不改现行规范卷与四大真值源；不做全量 `c99_diff.ts`（`E50`）与 L2 性能基准数据回填（留给收官单 `C99-3`）；不开放 `v0.3`/`v0.4` 特性。
- **开跑前置**：请审阅本节并推送本批起草提交至 `origin/develop` 后，执行 `node tools/orchestrator.ts run B-20261207-c99-2b-domains-modules`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-07 18:05:22 +09:00）

- **做了什么**：我完成了 C99-2b 开工前的全盘摸底和设计卡：把栈上动态分配、Arena、句柄与 rcheck、双模式 GC 四类高级存储域的生成方案，以及多模块独立头文件隔离和结构体模式匹配的修法都逐项落了盘。摸底期间实测出三件重要现场情况：十个基准单元目前全卡在测试块里使用问号传播报错、结构体记录模式在和同名枚举变体撞名时仍会误判、运行时关闭域后多测试块连跑需要一个轻量的重开出口。这些问题都在设计卡里给出了明确处理方案和十六条失败关闭防线，没有需要停下来等拍板的规范分歧，可以直接交给验收线核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m59s · 测试耗时 0s · Token 400.5k（in 350.5k / out 50.1k / think 24.7k / cache 8.20M） · 1 轮
- **相关产出**：提交 `56d3abc3` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md)

#### 步骤 2：第 0 步：核对设计卡（额度上限，自动等待）（2026-12-07 18:07:54 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 6:10pm (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-07 18:15:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 3：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-07 18:15:50 +09:00）

- **做了什么**：这一步只审实施方的设计方案，没有改代码。方案整体方向对：GC 相关的根、守卫和类型表都直接用共用降级层算好的结果，不在 C99 后端另写一套分析；不支持的高版本特性继续直接报错拒绝；预计语料诊断不会变。我查出两处需要校正：一是跨模块调用前端已经标好了身份键，后端不该再按导入别名重新解析一遍；二是 new stack 的内存回拨点要按规范 R10 放在函数出口和每轮循环入口，不要自创“每个内层块都回拨”。此外有几处小的失败关闭和回归门禁挂载缺口，都以补充要求的形式放行进入编码，不需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m14s · 测试耗时 0s · Token 241.6k（in 4 / out 4.9k / think 1.1k / cache 231.4k） · $0.19 · 3 轮
- **相关产出**：提交 `a0be9f97` · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 4：编码与自检（2026-12-07 20:01:42 +09:00）

- **做了什么**：C99-2b 实施自检通过，待独立验收（代码验证态 41bf339e，文档收口 ab14925f）。已完成 RT-05 new stack（函数级 + 循环级两级水位回拨）、RT-06 BumpArena/arena（安全轨、@safe 直访、pending=1、for KR、PlaceCall、ZST 1B 步长）、RT-07 handle/borrow/Deferred/--strict-handles/rcheck、RT-08 双模式 GC（唯一消费 lowerModuleGc()，MODE=0/1/2/3 物理裁剪、gc dyn/gc fn/KA/KB/复合根/--gc-audit=stress/--golden-events）、多模块 .jni→.h 防火墙与分 TU 编链（移除跨模块裸名回退、补齐 seed_10 全部 10 项与 std/{math,mem}），以及 D79/D138 结构体记录模式根治（E0319-P4/P7 去 skip，FC-10/FC-11 锁死）。提交态实测：orchestrator.ts verify 通过（regress 49/49，E48 16/16，E49 10/10 含 T09 13/13 与 T10 10/10，E43 43 文件 0 违规，E19 tsc 0 错误，--catalog 一致，impact_scan 0 预测外变化，patch_census S=78 F=29 T=5 R=243 W=121 K=47 G=12），E16x spec_corpus --cross-check 3193×5 遍差异 0，fuzz --n 3000 --seed 257757000 健全性缺陷 0/0，M1–M5 五刀撤回变异全数精准变红。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h23m · 测试耗时 21m49s · Token 1.32M（in 996.0k / out 320.2k / think 71.0k / cache 81.89M） · 2 轮
- **相关产出**：提交 `ab14925f` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 5：主控预检未通过（2026-12-07 20:02:00 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 13s

#### 步骤 6：编码与自检（2026-12-07 20:04:30 +09:00）

- **做了什么**：C99-2b 的四类高级同步存储域（栈数组、区域分配器、句柄表与双模式 GC）、多模块 .jni→.h 头文件防火墙，以及 jrt 结构体记录模式（D79/D138）已全部落地，回归 49/49、跨后端对拍 3193×5 零差异、新种子 257757000 模糊测试零健全性缺陷，5 项撤回变异均成功打红。上一轮预检因替换 docs/ledger/compiler.md 时误将 D79 的状态轨迹串写进 D46/D76/D78 而未通过第 7 项；现已精确还原 D46/D76/D78（仅保留 D79/D138 的状态追加），且复跑 preflight 第 1~5、7 项全部通过（代码提交 41bf339e 未再改动，可直接复用已通过的验证回执）。当前分支已就绪，请转独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m25s · 测试耗时 0s · Token 58.3k（in 50.0k / out 8.2k / think 2.4k / cache 720.4k） · 3 轮
- **相关产出**：提交 `33ea4736` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 7：主控预检与全量回归（2026-12-07 20:09:33 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261207-c99-2b-domains-modules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m56s
- **相关产出**：提交 `13aa280d`

#### 步骤 8：验收前合并基准并解冲突（2 个文件）（2026-12-07 20:10:28 +09:00）

- **做了什么**：这一步只把最新的 develop 合进本任务分支，没有改动任何代码。冲突的两个文件分别是交接单和批次进度表。develop 上这两份文件只是当初起草时的原稿，和任务分支上的原稿完全一样，区别只在任务分支后面补了核对意见、完成汇总和执行进度，所以都保留任务分支的版本，内容没有丢。develop 这次带进来的只有三份设计和调研文档，四项一致性检查实测全部通过，可以交主控跑全量回归后进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 46s · 测试耗时 0s · Token 335.0k（in 18 / out 3.5k / think 342 / cache 289.6k） · $0.46 · 10 轮
- **相关产出**：提交 `d41441aa`

#### 步骤 9：独立验收（REWORK）（2026-12-07 20:28:18 +09:00）

- **做了什么**：这一单的存储域代码我用自己写的程序对着参考执行实测过，行为是对的：栈上分配、Arena、句柄、GC 回收都没出错，也没有内存泄漏。退回有两个原因。第一，交接单要求多模块打通 enum，但只要在依赖模块里构造它自己的枚举值，C 代码就编不过。第二，我故意删掉“函数返回时回收栈空间”和“GC 认出栈上结构体里的指针”这两段代码，新加的测试依旧全部通过，说明这两处现在没有测试守着。四条返工项都是局部修复加补测试，可以直接交回实施线。另外我发现两个原有缺陷，已登记台账留后续处理：结构体和枚举变体同名时检查器会认错，C99 后端不支持泛型函数接收泛型结构体。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 15m16s · 测试耗时 2m31s · Token 12.72M（in 160 / out 57.8k / think 17.1k / cache 12.48M） · $5.13 · 82 轮
- **相关产出**：提交 `9cb58d88` · [docs/tests/2026-12-07_c99_2b_domains_modules_acceptance.md](../../../tests/2026-12-07_c99_2b_domains_modules_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)（共 29 个探针文件） · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 10：返工修改（第 1 轮）（2026-12-07 21:02:51 +09:00）

- **做了什么**：本轮返工已全部完成 R1–R4 四项必改并跑通主控自检：跨模块枚举已按前端声明身份键统一生成布局，依赖模块与入口模块双向构造、匹配以及留出探针 H03/H04 在 C99 与参考执行上均通过。在给 D04 补全 5 类复合根中途触发回收的测试锁时，压力审计顺带抓出了三处真实的所有权与 GC 漏洞（复合共享拷贝未增持、临时复合根未挂链、GC 闭包环境归零未调用字段清理），均已一并根治。函数级栈分配回拨（MA）、复合根摘链（MD）和撞名优先判定（M5）三刀撤回变异都在独立副本上精准打红，回归 49/49、影响面零意外变化、补丁普查零增量，现已就绪转回独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 27m19s · 测试耗时 7m8s · Token 599.4k（in 509.2k / out 90.2k / think 47.2k / cache 22.43M） · 4 轮
- **相关产出**：提交 `67889e35` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 11：主控预检（复用上一轮回归结果）（2026-12-07 21:03:13 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 db6a4236 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261207-c99-2b-domains-modules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 14s
- **相关产出**：提交 `52e182a0`

#### 步骤 12：独立返工复核（REWORK）（2026-12-07 21:16:45 +09:00）

- **做了什么**：上一轮退回的四项都改好了，也都有测试守着。跨模块的枚举现在能正常编译运行，三个模块里各有一个同名枚举的情况也测过，没有问题。这次查出一个新问题：GC 要求一个指针变量失效后，在下一次分配内存之前，就要从“根”登记表里清掉。现在 C99 生成的代码在三种情况下漏清了：内层代码块结束、把变量移交给别的函数、循环进入下一轮。压力审计模式能直接报出来，参考执行没有这个问题。眼下因为运行时延迟释放内存，暂时没造成实际损坏，但这是规范和交接单明确要求的，而且内存紧张时会变成真实的越界访问，所以退回修复。修法清楚，实施线照做即可。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 11m5s · 测试耗时 2m19s · Token 12.66M（in 88 / out 39.1k / think 9.7k / cache 12.52M） · $4.04 · 45 轮
- **相关产出**：提交 `13b63f0a` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)（共 19 个探针文件） · [docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md](../../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 13：返工修改（第 2 轮）（2026-12-07 21:39:04 +09:00）

- **做了什么**：第 2 次返工的两项必改（RR1 与 RR2）已全部完成并通过主控自检：C99 后端现已直接消费共用降级层给出的死槽清零计划与隐式移交实参集合，在块结束、循环每轮结束（含提前跳过和跳出）、显式释放以及移交所有权时，都会按先析构再清槽的顺序把影子栈置空，留出探针 RW01 的全部 8 个压力审计用例全部通过且零泄漏。三处枚举变体构造也去掉了多余的后端兜底，改为缺少声明身份键即失败关闭，保证检查器是唯一真值源。三刀撤回变异均在独立副本上精准打红，全量回归 49/49、影响面零意外变化、补丁普查零增量，现已就绪转回独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m28s · 测试耗时 7m44s · Token 216.9k（in 167.5k / out 49.4k / think 17.4k / cache 16.26M） · 5 轮
- **相关产出**：提交 `d98ba894` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 14：主控预检（复用上一轮回归结果）（2026-12-07 21:39:23 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 19e4405c 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261207-c99-2b-domains-modules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 12s
- **相关产出**：提交 `aec8fa20`

#### 步骤 15：独立验收（健全性缺陷待用户裁定）（2026-12-07 21:58:22 +09:00）

- **做了什么**：上一轮要求的两项修复都做到了，但复核又发现两处内存安全问题。第一处是 C99 后端没有为作实参的 gc 临时对象登记根，默认构建下就会访问已回收的对象。第二处是可空值模式绑定被转交后，源值被重复释放；它的 String 版本在基线上就已存在。第一处与上一轮问题同属"影子栈计划消费不完整"，已连续两轮复发，建议先出结构方案，再同批修复这两处。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m13s · 测试耗时 2m37s · Token 6.80M（in 120 / out 43.2k / think 11.0k / cache 6.63M） · $3.43 · 64 轮
- **相关产出**：提交 `16921371` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)（共 21 个探针文件） · [docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md](../../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 16：人工决策 Q1（选 A）（2026-12-08 00:00:30 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q1.md](decisions/T-20261207-c99-2b-domains-modules_Q1.md)

#### 步骤 17：设计 .jni 蓝图（回执非法）（2026-12-08 00:00:37 +09:00）

- **做了什么**：agy 返回结果未能解析为合法回执（进程退出码 1；输出信封里没有回执（无 verdict / structured_output / result）），暂停等待决策。
- **执行信息**：agy-design · Agent 耗时 2s · 测试耗时 0s

#### 步骤 18：第 0 步：触点扫描与设计卡（2026-12-08 00:23:29 +09:00）

- **做了什么**：已按 Q1=A 裁定完成第 0 步结构设计卡（仅提交文档 8e46566b，未动任何代码或测试）。设计卡逐字段梳理了 FnShadowPlan 全部 9 个字段与 8 类影子槽、4 类复合根的 C99 消费机制与编译期/运行期双层穷尽守卫，同时对照 R08 §4.1/§4.3 与 jrt 实测厘清了 D402 的两类独立根因（some(x) 共享拷贝 retain 与 some(own x) 宿主失活，另查出未匹配分支误置 _alive=true 隐患），并给出 RW01+RW05–RW07 压力档对拍矩阵与 5 刀撤回变异计划，待验收线第 0 步核对后进入编码实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m43s · 测试耗时 0s · Token 1.40M（in 1.33M / out 70.4k / think 18.9k / cache 5.20M） · 6 轮
- **相关产出**：提交 `8e46566b` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md)

#### 步骤 19：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-08 00:25:20 +09:00）

- **做了什么**：这一步实施方按您选的方案 A 交了结构方案，还没改代码。方案把 C99 后端读取 GC 影子计划的方式从“用到哪取哪”改成“9 个字段逐个登记、漏一个就编译不过”，同时把可空值模式解构后重复释放的问题按规范分两种情况根治：不带 own 时复制一份，带 own 时原值作废。我逐条对照了所有权规范和参考解释器，方向和语义都对，所以放行进入编码。附带 7 条补充：其中一条要求共用降级层补上标记后，C99 后端不要再保留自己的兜底清理，缺标记就直接报错，免得又出现两套判断；其余是补撤回实验和测试锁。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m43s · 测试耗时 0s · Token 2.24M（in 26 / out 9.6k / think 4.4k / cache 2.04M） · $2.10 · 14 轮
- **相关产出**：提交 `7475f2e8` · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 20：返工修改（第 3 轮）（2026-12-08 01:15:32 +09:00）

- **做了什么**：已按 Q1=A 结构方案和第 0 步验收补充完成全部编码、对拍矩阵与自证，代码提交 0af80d1b 已通过主控全量验证（49 项回归全绿、0 预测外影响），文档与台账收口提交为 ca71613f。本次彻底用单一穷尽索引替代了 C99 后端原有的散落影子表，补齐了多实参临时 GC 根、复合返回值跨析构钩子保根和全量安全点审计，并加上编译期与运行期双层防漏消费守卫；同时按规范分两路根治了 D402 可空模式双释放（普通模式对共享类型独立增持保活宿主，own 模式统一失活宿主并清零根），连同顺带查出的三处同源生命周期隐患一并修掉，33 项验收留出探针与 13 项守卫/撤回变异全部通过，现提交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 43m57s · 测试耗时 6m11s · Token 517.8k（in 376.5k / out 141.3k / think 40.7k / cache 38.93M） · 7 轮
- **相关产出**：提交 `ca71613f` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 21：预检前自动对齐最新基准（零冲突）（2026-12-08 01:15:36 +09:00）

- **做了什么**：最新基准 develop（04e81ee7）已无冲突并入任务分支（788148f2），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `788148f2`

#### 步骤 22：主控预检与全量回归（2026-12-08 01:20:13 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261207-c99-2b-domains-modules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m34s
- **相关产出**：提交 `788148f2`

#### 步骤 23：独立验收（健全性缺陷待用户裁定）（2026-12-08 01:38:20 +09:00）

- **做了什么**：上次要求修的两处内存问题都修好了，新加的防漏检查也确认有效。但复核又发现一个新问题：写成"调用生成 gc 对象的函数、再取它的字段，作为参数传给别的函数"时，C99 版本会把那个函数调用执行两次。结果是副作用重复，正常编译下也会出现重复释放内存；参考解释器上同一程序没有问题。另外还登记了一个老问题：共用的降级层漏登记了这类临时对象，参考解释器上本来就会报审计错误。建议退回，这两处一起修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m1s · 测试耗时 1m57s · Token 7.05M（in 92 / out 43.0k / think 11.7k / cache 6.82M） · $3.73 · 47 轮
- **相关产出**：提交 `3eb2c802` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)（共 42 个探针文件） · [docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md](../../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 24：人工决策 Q3（选 A）（2026-12-08 01:39:33 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续修复。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q3.md](decisions/T-20261207-c99-2b-domains-modules_Q3.md)

#### 步骤 25：返工修改（第 4 轮）（2026-12-08 02:08:49 +09:00）

- **做了什么**：台账 D403 已同步更新总览状态并追加轨迹至“🔎 自检通过，待独立验收”，待独立验收复核关闭；patch_census 的 R 增量已从 R=244(+1) 归零至 R=243（W=122(+1) 为既有模式穷尽 switch）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 22m57s · 测试耗时 6m15s · Token 361.9k（in 279.2k / out 82.7k / think 29.6k / cache 9.51M） · 8 轮
- **相关产出**：提交 `8bac7a67` · [docs/log/tasks/T-20261207-c99-2b-domains-modules.md](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 26：主控预检与全量回归（2026-12-08 02:13:52 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261207-c99-2b-domains-modules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m56s
- **相关产出**：提交 `53441615`

#### 步骤 27：独立返工复核（PASS_WITH_NOTES）（2026-12-08 02:38:18 +09:00）

- **做了什么**：上一轮发现的两个问题都修好了：取 gc 对象字段再传参时不再把函数调用多执行一遍，这类临时对象也都正确登记、不会被误回收。我又补了几十个刁钻写法的测试，包括带副作用计数和跨模块的场景，四种运行档全部通过，因此这一单验收通过。测试中另外发现三个老问题，在改动前的基线版本上同样存在，与本单无关，已登记台账留待排期。其中"函数直接返回一个往里加过元素的局部列表会被释放两次"影响面较大，建议优先修；另外，以后 C99 支持用户自定义运算符之前，必须先修好配套的 D406。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 22m7s · 测试耗时 2m11s · Token 12.34M（in 102 / out 45.3k / think 10.0k / cache 12.20M） · $4.05 · 52 轮
- **相关产出**：提交 `21eeb84e` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)（共 55 个探针文件） · [docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md](../../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md) · [docs/handoff/T-20261207-c99-2b-domains-modules.md](../../../handoff/T-20261207-c99-2b-domains-modules.md)

#### 步骤 28：合入本地 develop 并关闭（2026-12-08 02:38:22 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（ba7d5d07，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ba7d5d07`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-c99-2b-domains-modules · C99-2b：四类高级同步存储域、多模块 .h 防火墙与 jrt 结构体记录模式（关闭 D79/D138）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 6h25m（Agent 5h9m + 测试 1h15m）
- **累计 Token 与费用**：agy 4.87M · claude 56.88M ($24.79)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-c99-2b-domains-modules.md) · [交接单](../../../handoff/T-20261207-c99-2b-domains-modules.md) · [详细流水](runs/T-20261207-c99-2b-domains-modules.md)
- **需你留意的任务事项（共 24 项）**：
  - 按第 0 步确认项 #4 纳入两项同触点连带根因修复（均为根本解决）：(1) 蓝图 test 块内 ? 传播 Result 写 *out_fail、清理帧退栈并返回 false，使 benchmarks/seed_10 全部 10 项在 64 位与 Linux ASan/UBSan 下全绿且 live_allocs==0；(2) 实现 library/std/mem 的 __jn_mem_{swap,replace,take} 三原语并与 jrt 对拍通过。
  - 按第 0 步确认项 #1 在 runtime/c99/rt_{core,handle,gc}.{h,c} 补齐多用例测试驱动专用 reopen/reset 原语（未关闭调用 fatal；main 入口零引用且经 -ffunction-sections/-Wl,--gc-sections 物理裁剪零符号残留，E48 16/16 与 D05 nm 门禁锁死），并在 rt_arena.c __jn_arena_domain_teardown 补齐无残留 pending 域时的段表/空闲栈元数据归还。
  - benchmarks/seed_10 中部分既有基准（如 B01_ring_buffer）声明 i64 作为数组下标，在 32 位（--target-bits=32，isize==i32）下按现行规范被前端 E0345 正常拒检；本单未改写 benchmarks/ 基准源码，D08 已对全部 10 项执行 64 位 + Linux ASan/UBSan 全量验证并对 32 位兼容基准执行 -m32 真 32 位编跑。
  - E0319-P7.jn 因含 fn viaDyn(d: dyn Show)（驱动无法合成 dyn 实参），遵循既有惯例将 // exec: skip 改为 // exec: driver，使 good() 在 spec_corpus（E16 3171/3171）与 C99/jrt 双侧真实执行通过；docs/ledger/compiler.md 已更新 D79 与 D138 为“已修，待独立验收”。
  - 同步根治了两处非本单新引入但阻塞 C99-2b 落地的底座问题：emit_expr.ts 的 ? 运算符传播补齐 try_err 解包以跑通 seed_10；rt_mem 补齐 std.mem 宿主桥接符号与 mono.ts 单模块回退作用域限缩（curModKey + FnDecl）以消除跨模块同名误绑定并保住 T06。
  - 运行时补齐了多模块与测试必需的弱/显式出口：driver.ts 在 Linux 下启用 -ffunction-sections / -Wl,--gc-sections 避免正式二进制链接测试专用 reopen 钩子；rt_arena.c 在 __jn_arena_domain_teardown 无活跃 arena 时释放 g_atab.segs 与 freelist 元数据，消除 D02 审计 2 块假泄漏。
  - seed_10 仅在 64 位目标上跑通下标路径（数组索引按 i64 生成，32 位目标如需兼容留待后续平台切片评估）。
  - D79 与 D138 已在 docs/ledger/compiler.md 更新为「已修，待独立验收」并追加状态轨迹；E0319-P7.jn 由 exec: skip 改为 exec: driver 放行 good() 在 jrt 与 C99 双侧实测通过。
  - 基准 develop 这次只带进 3 个纯文档文件（compiler_query_and_audit_design.md、docs/research/README.md，以及新增的 tacit_equivalence 调研文档），不涉及编译器代码、真值源和生成物，所以合并后不需要重跑任何 *-sync。
  - R1 跨模块 enum 的根因位于前端 decl_check 合成变体类型时遗漏 ownerDeclKey，已统一经 VariantInfo.ownerDeclKey 与 variantOwnerTypeName 携带 declKey（与结构体同口径、零新增名字解析表），同步补齐 mono/context/emit_expr 的 declKey 透传，impact_scan 零预测外变化。
  - R3 补齐 5 类复合根中途回收测试锁时在 --gc-audit=stress 下暴露并连带根治了 3 处真实 GC/所有权缺陷：consumeValOwnership 补齐复合 SharedCopy 克隆增持、ownTempVal 接通 JN_GC_HOST_STACK_TEMP 临时复合根、emit_gc 补齐 gc_fn_env 与非结构体宿主的 drop_fn 登记。
  - R4 撞名用例已改用通过前端零诊断校验的 struct R / enum E { R { tag: i64 }, S } 夹具（避开基线既有缺陷 D399），在 jrt 与 C99 双侧实测通过并验证 M5 撤回变异精准变红。
  - RR1 同步将 DropStmt 调整为严格遵循 RT-Vol.4 §5“先 drop 再摘除”次序，并将 ValStmt/ForStmt 解构绑定与 Vec.push(own a) 等内建实例/闭包/dyn 调用一并接入 FnShadowPlan.nullifyPoints 与 ownConsumedArgExprs 消费。
  - RR2 将无载荷/记录/元组三类用户枚举变体构造的后端 declKey 兜底统一改为失败关闭断言 C99CodegenError(ENUM_MISSING_DECL_KEY)，实测单独撤回检查器 variantOwnerTypeName 写 declKey 即令 D07/D10 变红。
  - 台账 D402（String? 与 gc? 可空模式 own 移交二次释放）已同步更新总览状态与详情轨迹为“自检通过，待独立验收”，待独立验收确认后关闭。
  - 实施期顺手根治 3 处同源隐患：gc dyn/heap dyn 向下转型改为绑定 gc/heap 指针而非按值浅拷结构体；作用域/临时/异常拆栈复合根改为两遍清退严格遵守先 drop 再摘除；new gc 构造事务改为先锚定临时字段根并分配再消费移入载荷。
  - patch_census 在 0af80d1b 实测为 S=78 F=29 T=5 R=244(+1) W=122(+1) K=47 G=12（preflight 第 8 项已通过）。
  - 台账 D403 已同步更新总览状态并追加轨迹至“🔎 自检通过，待独立验收”，待独立验收确认后关闭。
  - patch_census 在 58172055 实测 S=78 F=29 T=5 R=243 W=122(+1) K=47 G=12（较上轮 R=244(+1) 已归零，仅余既有 W+1）。
  - 新登记 D404（🔴，基线既有）：C99 上 `var v: Vec<T>` 写入后 `return v`（不写 own）会二次释放，属 C99-2a 既有问题、与 gc 无关，写法常见，建议优先排期。
  - 新登记 D405（⚪ 能力缺口，基线既有）：C99 对用户 @operator("==")/@operator("[]") 方法调用报 MONO_METHOD_NOT_FOUND，失败关闭。
  - 新登记 D406（🔴，基线既有）：gc_roots.ts 的 mayHitSafepoint 不把用户 ==/!=/[] 算符调用视为安全点，jrt 在 RW12/q1、q2 上报 GC_AUDIT_MISSED_ROOT；C99 当前因 D405 失败关闭而不可达，D405 落地前必须先修 D406。
  - D403 已按卡片描述的范围根治并关闭，用户算符形态的残余由 D406 跟踪；D79/D138/D402/D403 已验收，D399～D401 仍开放。
  - jrt 在默认档跑大循环跨模块探针（RW14，2400 次分配）会超时，与 H08/s1 同属 jrt 性能限制，改 20 轮后压力档通过。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §5 第 3 条要求从批次 fuzz_seeds.json 取 1 个未用种子；但导出副本的批次目录下没有这个文件（只有 batch.json、issues、plan.md、runs），无从取种。处理：认可设计卡 §2.6 由实施方新建该文件、登记新种子的做法，并写进 step0_notes。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】验收 SOP §6.1 要求设计卡有“## 待用户裁定项”一节，但没说同一任务日志里追加的第二份设计卡（§12）要不要再起一个二级标题；实施方只在 §12.8 用列表写了“无”。我把它与 §7 前已有的“## 待用户裁定项：无”合并视为满足要求，照常放行。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】Q1 决策单记下的去向是“DESIGNING（设计 .jni 蓝图）”，而按提示词口径，普通编译器单重写设计卡应走 STEP0_IMPL，DESIGNING 只用于 std_factory 蓝图流水线。阶段标签与本单性质不符，但实际仍按第 0 步核对流转，没有受影响，记在这里备查。
<!-- ORCH:END:human_summary -->
