# 批次 `B-20261207-c99-1-runtime` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-c99-1a-rt-core | C99-1a：libjenny_rt v1 核心底座与非 GC 存储域（RT-01~07 + RT-12a + 32/64 位 C 单测 E48） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261207-c99-1a-rt-core | [交接单](../../../handoff/T-20261207-c99-1a-rt-core.md) · [流水](runs/T-20261207-c99-1a-rt-core.md) |
| T-20261207-c99-1b-rt-gc | C99-1b：libjenny_rt v1 双模式 GC 引擎（RT-08）与黄金事件流发射器（rt_golden） | T-20261207-c99-1a-rt-core | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261207-c99-1b-rt-gc | [交接单](../../../handoff/T-20261207-c99-1b-rt-gc.md) · [流水](runs/T-20261207-c99-1b-rt-gc.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261207-c99-1a-rt-core | 完成 C99-1a 第 0 步触点扫描、ABI 契约冻结与失败关闭设计卡并提交（9df8f6c0）；因远端 Linux ：本单 T-20261207-c99-1 | 低 | 已处理 | [issues/T-20261207-c99-1a-rt-core.md](issues/T-20261207-c99-1a-rt-core.md) | — |
| P02 | T-20261207-c99-1a-rt-core | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准 2 要求“在主机上证实 i686-pc-windows-msvc 32  | 低 | 已处理 | [issues/T-20261207-c99-1a-rt-core.md](issues/T-20261207-c99-1a-rt-core.md) | — |
| P03 | T-20261207-c99-1a-rt-core | claude 撞上额度上限（You've hit your 5-hour limit · resets 3:10am (Asia/Tokyo)），自动等待至 2 | 低 | 已处理 | [issues/T-20261207-c99-1a-rt-core.md](issues/T-20261207-c99-1a-rt-core.md) | — |
| P04 | T-20261207-c99-1a-rt-core | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词和验收 SOP §3 要求做五维留出探针，维度是本地、成员导入、模块限定、同名异源 | 低 | 已处理 | [issues/T-20261207-c99-1a-rt-core.md](issues/T-20261207-c99-1a-rt-core.md) | — |
| P05 | T-20261207-c99-1a-rt-core | 验收线退回：F2：compiler/tests/c99_rt/run_tests.ts 的消毒器档加 -fno-sanitize-recover=all，建议驱 | 低 | 已处理 | [issues/T-20261207-c99-1a-rt-core.md](issues/T-20261207-c99-1a-rt-core.md) | — |
| P06 | T-20261207-c99-1a-rt-core | 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求在交接单点名、且由本单落地的提案上追加“已验收”状态，但 P-12 v2.1 只被 | 低 | 已处理 | [issues/T-20261207-c99-1a-rt-core.md](issues/T-20261207-c99-1a-rt-core.md) | — |
| P07 | T-20261207-c99-1b-rt-gc | preflight：任务 T-20261207-c99-1b-rt-gc；基准 develop（merge-base 1df710c1）→ HEAD ec7fd | 中 | 已处理 | [issues/T-20261207-c99-1b-rt-gc.md](issues/T-20261207-c99-1b-rt-gc.md) | — |
| P08 | T-20261207-c99-1b-rt-gc | 【流程摩擦·agy-code·编码与自检】compiler/tools/impact_scan.ts 与 tools/preflight.ts + tools/ | 低 | 已处理 | [issues/T-20261207-c99-1b-rt-gc.md](issues/T-20261207-c99-1b-rt-gc.md) | — |
| P09 | T-20261207-c99-1b-rt-gc | 定位到 PREFLIGHT 1800s 超时根因为刚并入 develop（1df710c1）的切片 C-4 静态验收探针：任务 T-20261207-c99-1 | 中 | 已处理 | [issues/T-20261207-c99-1b-rt-gc.md](issues/T-20261207-c99-1b-rt-gc.md) | — |
| P10 | T-20261207-c99-1b-rt-gc | preflight：任务 T-20261207-c99-1b-rt-gc；基准 develop（merge-base f29723e2）→ HEAD c0b6a | 中 | 已处理 | [issues/T-20261207-c99-1b-rt-gc.md](issues/T-20261207-c99-1b-rt-gc.md) | — |
| P11 | T-20261207-c99-1b-rt-gc | 验收线退回：rt_gc.c 的 gc_alloc_impl（:493）、__jn_gc_shadow_push（:1504）、__jn_gc_comp_link | 低 | 已处理 | [issues/T-20261207-c99-1b-rt-gc.md](issues/T-20261207-c99-1b-rt-gc.md) | — |
| P12 | T-20261207-c99-1b-rt-gc | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器复核事实块按“源码 / 语料 / 库 / 规范”分类判断增量，没有把仓顶 runtim | 低 | 已处理 | [issues/T-20261207-c99-1b-rt-gc.md](issues/T-20261207-c99-1b-rt-gc.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261207-c99-1a-rt-core | 运行异常：完成 C99-1a 第 0 步触点扫描、ABI 契约冻结与失败关闭设计卡并提交（9df8f6c0）；因远端 Linux  | 已拍板 | 选 A：宿主机已装好 clang/gcc/32位库，且工作分支已合入最新 develop（libjenny_rt 目录迁至顶层  | [decisions/T-20261207-c99-1a-rt-core_Q1.md](decisions/T-20261207-c99-1a-rt-core_Q1.md) |
| Q02 | T-20261207-c99-1b-rt-gc | 运行异常：定位到 PREFLIGHT 1800s 超时根因为刚并入 develop（1df710c1）的切片 C-4 静态验收探针 | 已拍板 | 选 retry：人工 retry | [decisions/T-20261207-c99-1b-rt-gc_Q1.md](decisions/T-20261207-c99-1b-rt-gc_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：按已拍板定案的 [`M0.2.3` C99 开发计划 `v1.1`](../../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md)（`C99-Q1`～`Q4` 全选 `A`），本批次在对接编译器代码生成器之前，先在顶层独立纯 C 目录 **`runtime/c99/`**（与 `compiler/`、`library/`、`formal/` 平级）中独立实现并验真整套单线程同步运行时 **`libjenny_rt v1`**（`L0 + L1 + RT-12a` + 黄金事件流）：
  1. **`C99-1a`（`T-20261207-c99-1a-rt-core`）**：实现 `RT-01`（对齐分配器 + `JENNY_RT_AUDIT_ALLOC` 跨平台零泄漏站位追踪 + 算术/边界故障桩）、`RT-02`（`ptr - 8` 字符串 RC 头、`P-40` 方案 `1a` `__jn_str_hash32_nonzero` 缓存前终混、UTF-8 校验与动态字面量池）、`RT-03`/`RT-12a`（16B 错误注册表、清理帧链、`FAULT_DURING_TEARDOWN` 升格、契约遥测）、`RT-04`（6 槽 `jn_vtable_hdr_t` 对齐 `R03 §2.2` 并留痕同步 `RT-Vol.2`、10 槽 `jn_type_dict_t`）、`RT-05`（64 位虚存/32 位分块旁路帧栈）、`RT-06`（全局分段 `JnArenaTable` + 四借用表 + `pending` 延迟释放）、`RT-07`（`HandleTable` + `Deferred` + `$2P$` 四标签 `borrow`/`rcheck`），并建立 64/32 位双跑纯 C 回归门禁 **`E48`**；
  2. **`C99-1b`（`T-20261207-c99-1b-rt-gc`）**：实现 `RT-08` 双模式托管堆 GC 引擎（`cyclic` 影子栈/复合根双链表/`KA`/`KB`/两遍清扫/7 步续点域退出 + `rc_only` Debug 非递归 Tarjan SCC `GC_CYCLE_LEAK_DETECTED` + Release/无 GC 物理裁剪符号门禁）与 `rt_golden.{h,c}`（`schema_version: 1` 13 类零裸地址 NDJSON 发射器 + 四项安全点独立审计），直接用 `compiler/runtime/golden_stream.ts` 严格校验器交叉验证。
- **开跑时机、定向门禁与并发防撞**：本批次全部实现位于顶层 `runtime/c99/` 与 `compiler/tests/c99_rt/`，与正在推进的前端车道（`B-20261205-slice-c-solver`、`B-20261207-pre-c99-red-majors`、`B-20261207-p40-u32-hash`）及 `library/std/` Wave 1A **核心代码零冲突**；且因不触及 `compiler/src/`、`compiler/runtime/`、`library/` 或 `docs/design/specs/reference/`，批次已开启失败关闭定向门禁 **`regress_only = ["E19", "E37", "E43", "E48"]`**（同时自动跳过无关的 TS `jrt` `fuzz`；一旦误改前端/标准库/规范将自动回退全量回归），推上 `origin/develop` 后**立即可并行启动 `node tools/orchestrator.ts run B-20261207-c99-1-runtime`**。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261207-c99-1a-rt-core · C99-1a：libjenny_rt v1 核心底座与非 GC 存储域（RT-01~07 + RT-12a + 32/64 位 C 单测 E48）

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-07 01:48:34 +09:00）

- **做了什么**：本单第 0 步的设计卡已经写完并提交，把全部 32/64 位结构体布局、6 槽虚表头修正、16 条失败关闭防线和回归测试方案都梳理清楚了。但在检查运行环境时发现，当前执行任务的 Linux 宿主机没有装系统版 clang 或 gcc，也没有 32 位运行库和内存消毒器库，只有 Lean 4 自带的精简 clang，没法直接满足 32 位原生测试和消毒器要求。建议你先在这台机器装好 clang、gcc 和 32 位 multilib 库再放行，这样后面整条 C99 后端流水线都能一次跑通。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m40s · 测试耗时 0s · Token 442.3k（in 390.6k / out 51.7k / think 30.0k / cache 6.25M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261207-c99-1a-rt-core.md](../../../log/tasks/T-20261207-c99-1a-rt-core.md)

#### 步骤 2：人工决策 Q1（选 C）（2026-12-07 01:49:51 +09:00）

- **做了什么**：用户拍板选择 C（hold）：暂挂本单（HOLD），待环境准备妥当后再恢复。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-1-runtime/decisions/T-20261207-c99-1a-rt-core_Q1.md](decisions/T-20261207-c99-1a-rt-core_Q1.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-12-07 02:04:54 +09:00）

- **做了什么**：用户拍板选择 A（resume）：宿主机已装好 clang/gcc/32位库，且工作分支已合入最新 develop（libjenny_rt 目录迁至顶层 runtime/c99/ 并启用 regress_only），请按最新交接单同步更新第 0 步设计卡中的路径后继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-1-runtime/decisions/T-20261207-c99-1a-rt-core_Q1.md](decisions/T-20261207-c99-1a-rt-core_Q1.md)

#### 步骤 4：第 0 步：触点扫描与设计卡（2026-12-07 02:07:53 +09:00）

- **做了什么**：按 Q1 拍板结果，已在这台 Linux 宿主机上实测验证新装好的 clang 18、gcc 13、32 位原生编译和全套内存消毒器全部能正常编译运行。同时已把第 0 步设计卡里的目录全部同步迁到顶层 runtime/c99，并对齐了新的定向回归开关和全部 32/64 位结构体布局防线。现在没有任何待用户裁定项，已提交最新设计卡，可直接交给验收线做第 0 步核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m45s · 测试耗时 0s · Token 67.9k（in 50.4k / out 17.5k / think 2.4k / cache 1.98M） · 2 轮
- **相关产出**：提交 `f354ff01` · [docs/log/tasks/T-20261207-c99-1a-rt-core.md](../../../log/tasks/T-20261207-c99-1a-rt-core.md)

#### 步骤 5：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-07 02:12:02 +09:00）

- **做了什么**：这一步只审 C 运行时的设计方案，还没有写代码。方案把要新建的文件、各结构体在 32 位和 64 位下的大小和对齐、16 条出错时一律拦下的防线，以及新回归门禁 E48 都写清了，并且和现行规范逐条对得上。字符串哈希的 6 组标准值我也独立算了一遍，结果一致，所以放行进入编码。附了几条补充要求：其中一个撤回测试原方案测不出“哈希为 0 时改成 1”这一步，要求拆成两刀分别测；另外在 Linux 编排机上测不了 Windows 32 位，日志里要如实写“未实测”，不能写成已证实。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m · 测试耗时 0s · Token 2.81M（in 58 / out 24.1k / think 15.5k / cache 2.66M） · $2.07 · 31 轮
- **相关产出**：提交 `c733faa8` · [docs/handoff/T-20261207-c99-1a-rt-core.md](../../../handoff/T-20261207-c99-1a-rt-core.md)

#### 步骤 6：编码与自检（2026-12-07 02:38:45 +09:00）

- **做了什么**：已完成 C99-1a（libjenny_rt v1 核心底座与非 GC 同步存储域 RT-01~07 + RT-12a + 32/64 位 C 单测 E48），实现提交 13f4ba3c、收尾文档提交 3d49b3e4。新建顶层纯 C 运行时 runtime/c99/（10 文件）、独立 C 单测 runtime/c99/tests/（7 文件）及 TS 驱动 compiler/tests/c99_rt/run_tests.ts，在 compiler/tools/regress.ts 与 regression_catalog.md 登记常驻门禁 E48，并同步 RT-Vol.2 v2.1→v2.2（§3.1 6 槽 jn_vtable_hdr_t 对齐 R03 §2.2）与 runtime/README.md L16。提交态 node tools/orchestrator.ts verify 通过（215.8s：定向回归 E19/E37/E43/E48 4/4、--catalog 314/314 一致、impact_scan 通过、patch_census S=78 F=29 T=5 R=243 W=127 K=47 G=12）。E48 在 Linux 编排机上 clang 18.1.3 与 gcc 13.3.0 均 7/7 通过（含 64/32 位 -m32、ST1/ST0、prune0+nm 零符号残留、prod_abort 真实子进程、ASan+UBSan），-Wall -Wextra -Werror 全档 0 警告且 clang ASan+UBSan+LSan 0 泄漏；git archive 导出副本 5 刀撤回变异（M1a/M1b/M2/M3/M4）5/5 精准变红。状态：🔎 自检通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 22m59s · 测试耗时 3m36s · Token 465.1k（in 340.3k / out 124.8k / think 18.8k / cache 7.94M） · 3 轮
- **相关产出**：提交 `3d49b3e4` · [docs/log/tasks/T-20261207-c99-1a-rt-core.md](../../../log/tasks/T-20261207-c99-1a-rt-core.md) · [docs/handoff/T-20261207-c99-1a-rt-core.md](../../../handoff/T-20261207-c99-1a-rt-core.md)

#### 步骤 7：主控预检与定向回归（--only E19,E37,E43,E48）（2026-12-07 02:40:19 +09:00）

- **做了什么**：主控预检与定向回归（4/4（--only E19,E37,E43,E48））全部通过，已推送工作分支 orch/T-20261207-c99-1a-rt-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1m23s
- **相关产出**：提交 `0c1c8650`

#### 步骤 8：独立验收与对齐基准（额度上限，自动等待）（2026-12-07 02:42:34 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 3:10am (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-07 03:15:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 9：独立验收（REWORK）（2026-12-07 03:35:03 +09:00）

- **做了什么**：这一单用纯 C 写出了运行时底座：内存分配、字符串、错误与故障处理、帧栈、Arena 和句柄表。我按规范独立写了 21 组对抗测试，在 clang/gcc、64/32 位、单/多线程和内存消毒器下运行，实现本身没有发现错误。退回的原因是新加的 E48 门禁有漏洞。第一，未定义行为检测档报错后程序仍正常退出，往代码里故意埋一个整数溢出，门禁照样全绿。第二，句柄表销毁期间“归还借用时不得补做析构”这条规则没有测试锁住，撤回这段逻辑后测试也全绿。第三，64 位正式构建会冒出一条编译警告。这三处都是小改动，交回实施线补齐即可。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m19s · 测试耗时 1m50s · Token 12.87M（in 120 / out 83.0k / think 23.5k / cache 12.57M） · $5.94 · 60 轮
- **相关产出**：提交 `02add20f` · [docs/tests/2026-12-06_c99_1a_rt_core_acceptance.md](../../../tests/2026-12-06_c99_1a_rt_core_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/README.md)（共 7 个探针文件） · [docs/handoff/T-20261207-c99-1a-rt-core.md](../../../handoff/T-20261207-c99-1a-rt-core.md)

#### 步骤 10：返工修改（第 1 轮）（2026-12-07 03:44:40 +09:00）

- **做了什么**：本轮返工彻底补齐了独立验收指出的三处门禁与测试锁缺口：把只供测试用的帧栈释放函数移入测试宏保护消除 64 位默认生产编译警告，并新增全模块生产配置严警告与符号隔离门禁档；给消毒器档补上不可恢复选项与错误日志扫描，实测注入有符号溢出能精准判红；补齐句柄表域销毁期间活守卫防御跳过与归还不析构的全部单测锁。现在 clang 和 gcc 均 8 档全过，验收线 68 项留出探针也全部通过，已提交并待复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 6m16s · 测试耗时 3m12s · Token 105.2k（in 84.1k / out 21.1k / think 5.8k / cache 4.70M） · 4 轮
- **相关产出**：提交 `2b0a1983` · [docs/log/tasks/T-20261207-c99-1a-rt-core.md](../../../log/tasks/T-20261207-c99-1a-rt-core.md) · [docs/handoff/T-20261207-c99-1a-rt-core.md](../../../handoff/T-20261207-c99-1a-rt-core.md)

#### 步骤 11：主控预检与定向回归（--only E19,E37,E43,E48）（2026-12-07 03:45:53 +09:00）

- **做了什么**：主控预检与定向回归（4/4（--only E19,E37,E43,E48））全部通过，已推送工作分支 orch/T-20261207-c99-1a-rt-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1m6s
- **相关产出**：提交 `2f9bf984`

#### 步骤 12：独立返工复核（PASS_WITH_NOTES）（2026-12-07 03:53:36 +09:00）

- **做了什么**：这一轮实施线补了上次退回的三处漏洞。未定义行为检测档现在一遇到问题就判失败；句柄表销毁期间的规则加了专门测试；64 位正式构建的警告已消除，还新增了一个检查正式构建的门禁档。我故意改坏 6 处关键逻辑做验证，每一处在 clang 和 gcc 下都能让测试变红；我自己写的 68 项对抗测试也全部通过。因此本单通过验收。还有两件事留给后面：一是请在 Windows 机器上补测 32 位，二是零尺寸对象的借用规则要在下一阶段（C99-2）和参考执行器对齐口径。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m39s · 测试耗时 55s · Token 3.30M（in 20 / out 11.6k / think 1.2k / cache 3.24M） · $1.26 · 12 轮
- **相关产出**：提交 `d0489b19` · [docs/tests/2026-12-06_c99_1a_rt_core_acceptance_rework.md](../../../tests/2026-12-06_c99_1a_rt_core_acceptance_rework.md) · [docs/handoff/T-20261207-c99-1a-rt-core.md](../../../handoff/T-20261207-c99-1a-rt-core.md)

#### 步骤 13：合入本地 develop 并关闭（2026-12-07 03:53:38 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（9fd9457e，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `9fd9457e`

#### 任务 T-20261207-c99-1b-rt-gc · C99-1b：libjenny_rt v1 双模式 GC 引擎（RT-08）与黄金事件流发射器（rt_golden）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-07 04:03:03 +09:00）

- **做了什么**：这一步完成了 C99 双模式 GC 引擎和黄金事件流发射器的开工前设计卡并提交了任务日志，还没有写实现代码。对照既有运行时、正式规范和形式化模型，我们把四档编译裁剪、引用计数归零队列、两遍清扫、7 步域退出续点、非递归环检测以及 13 类零裸地址事件流的结构和防线全部定死了，同时提前排查出了归零队列首次故障与严格环检测提前跳转两处容易踩坑的时机问题。设计没有规范未决项，已准备好交验收线核对放行后直接进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m6s · 测试耗时 0s · Token 402.4k（in 350.9k / out 51.5k / think 31.2k / cache 4.31M） · 1 轮
- **相关产出**：提交 `125845d9` · [docs/log/tasks/T-20261207-c99-1b-rt-gc.md](../../../log/tasks/T-20261207-c99-1b-rt-gc.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-07 04:06:34 +09:00）

- **做了什么**：这一步只审实施方的施工方案，还没开始写代码。方案把 C 语言版 GC 引擎、四档裁剪和黄金事件流怎么做写得比较完整，和规范 R13、运行期专卷 RT-Vol.4 以及 jrt 参考实现逐项对得上，也没有另起一套重复的状态表，所以放行。我补了 10 条施工要求，主要有四点：怎样真正校验事件流的键序；Release 档故意留下的环会不会让“零泄漏”检查误报；首次故障后当前对象剩余字段要析构完；测试要和形式化向量逐条对应。另外发现 RT-Vol.4 §2.2 有两处措辞和 R13、jrt 不完全一致，建议后续登记修订。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m22s · 测试耗时 0s · Token 2.57M（in 52 / out 20.5k / think 12.6k / cache 2.42M） · $1.99 · 29 轮
- **相关产出**：提交 `94ec4a1a` · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 3：编码与自检（2026-12-07 04:30:44 +09:00）

- **做了什么**：已完成 C99-1b 的双模式托管堆 GC 引擎（四档物理裁剪、引用计数、非递归销毁、按需弱侧表、借用守卫与 32 位身份哈希、cyclic 标记清扫与三层续点域退出、rc_only 环漏检测以及独立真值审计）和 13 类黄金事件流发射器，并按第 0 步全部 10 条核对补充逐项对齐。已在 Clang 与 GCC 上跑通全部 16 组 64/32 位、裁剪校验、黄金流逐字节对拍和不可恢复内存/未定义行为检查，主控自检 4/4 通过且 5 刀撤回变异全部精准变红，现待独立验收。Windows 32 位目标因当前为 Linux 编排机尚未实测，留待 Windows 主机复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 21m42s · 测试耗时 2m24s · Token 388.9k（in 242.3k / out 146.6k / think 22.4k / cache 15.58M） · 2 轮
- **相关产出**：提交 `b4a9887b` · [docs/log/tasks/T-20261207-c99-1b-rt-gc.md](../../../log/tasks/T-20261207-c99-1b-rt-gc.md) · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-07 04:30:49 +09:00）

- **做了什么**：最新基准 develop（1df710c1）已无冲突并入任务分支（ec7fd2a0），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ec7fd2a0`

#### 步骤 5：主控预检未通过（2026-12-07 05:00:49 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 124），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 30m

#### 步骤 6：编码与自检（待用户裁定）（2026-12-07 05:05:24 +09:00）

- **做了什么**：主控预检在 1800 秒被杀并非本单代码导致，而是因为预检前刚并入的切片 C-4 验收提交把一批触发已知三次方性能债 D393 的 900 层深链静态探针留在了仓库里，光扫这几个文件单树就要约 25 分钟。本单连编译器前端源码都没动，却因为缓存键受运行时新文件影响导致基准和当前两棵树都从零重扫、双核争抢下直接撞破 30 分钟超时线，且后续所有任务都会踩到同一个坑。由于探针目录、影响面扫描脚本和编译器推导引擎都在本单范围之外，我不能越界改动，现停下请你拍板先在主干侧怎么解除这个全仓阻塞。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m32s · 测试耗时 0s · Token 123.6k（in 107.0k / out 16.6k / think 10.9k / cache 1.79M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261207-c99-1b-rt-gc.md](../../../log/tasks/T-20261207-c99-1b-rt-gc.md) · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 7：人工决策 Q1（选 A）（2026-12-07 06:46:18 +09:00）

- **做了什么**：用户拍板选择 A（hold）：已按方案 A 在本地 develop（f29723e2）清理 C-4 的 42 个静态生成压测探针、排除 perf_probes/ 并收窄 impactTreeKey（加双树同键去重），可直接继续进入 PREFLIGHT（主控会自动对齐最新 develop）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-1-runtime/decisions/T-20261207-c99-1b-rt-gc_Q1.md](decisions/T-20261207-c99-1b-rt-gc_Q1.md)

#### 步骤 8：人工重试（回到 IMPLEMENTING）（2026-12-07 06:46:24 +09:00）

- **做了什么**：用户触发 retry，保留现场与 sessionId 回到 IMPLEMENTING 重试。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-1-runtime/decisions/T-20261207-c99-1b-rt-gc_Q1.md](decisions/T-20261207-c99-1b-rt-gc_Q1.md)

#### 步骤 9：编码与自检（2026-12-07 06:50:34 +09:00）

- **做了什么**：已将最新主干修复合入本单分支并重跑主控自检，全部检查与回归在约两分半内顺利通过（包括影响面零预测外变化、补丁计数持平以及全部四项定向回归通过）。此前实现的双模式 GC 引擎与黄金事件流发射器代码、双编译器 16/16 实测和 5 刀撤回变异结论保持有效，现已补全日志与交接汇总，待独立验收。Windows 32 位目标因当前为 Linux 编排机尚未实测，留待 Windows 主机复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m28s · 测试耗时 2m38s · Token 44.0k（in 37.2k / out 6.8k / think 2.9k / cache 1.08M） · 4 轮
- **相关产出**：提交 `54259a9b` · [docs/log/tasks/T-20261207-c99-1b-rt-gc.md](../../../log/tasks/T-20261207-c99-1b-rt-gc.md) · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 10：主控预检未通过（2026-12-07 06:50:50 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 12s

#### 步骤 11：编码与自检（2026-12-07 06:51:45 +09:00）

- **做了什么**：预检仅因任务日志里把“无需更新台账”拆成了带冒号的写法而未通过三件套关键字核对，交接单提及的 D332 早已在先前的单子验收关闭。已在任务日志补齐标准写法并提交，随即实跑完整预检全部 9 项在 11 秒内一次性全过，现可直接进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 51s · 测试耗时 0s · Token 19.0k（in 16.7k / out 2.3k / think 1.2k / cache 704.0k） · 5 轮
- **相关产出**：提交 `46271666` · [docs/log/tasks/T-20261207-c99-1b-rt-gc.md](../../../log/tasks/T-20261207-c99-1b-rt-gc.md) · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 12：主控预检与定向回归（--only E19,E37,E43,E48）（2026-12-07 06:52:53 +09:00）

- **做了什么**：主控预检与定向回归（4/4（--only E19,E37,E43,E48））全部通过，已推送工作分支 orch/T-20261207-c99-1b-rt-gc。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1m2s
- **相关产出**：提交 `bd9c29a8`

#### 步骤 13：独立验收（REWORK）（2026-12-07 07:07:36 +09:00）

- **做了什么**：这一单新写的 C 运行时 GC 引擎和黄金事件流整体质量不错。20 万节点深链和大环在 256 KiB 小栈下不爆栈，事件流逐字节符合标准格式，各档裁剪也没有残留符号，没有发现内存安全问题。但有一处和 jrt 不一致：域退出第 5 步清理泄漏环时，如果析构钩子里新建 gc 对象，C 版会直接中止进程，jrt 和规范都允许这种写法。这条限制是验收线自己在第 0 步补充里举例要求的，现在核对规范原文后撤回。另外“域退出后恢复拆除计数”这条要求没有测试锁住，所以退回实施线做两处小修：去掉这条多加的限制，再补两条测试。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m42s · 测试耗时 53s · Token 8.53M（in 106 / out 56.3k / think 19.0k / cache 8.23M） · $4.73 · 56 轮
- **相关产出**：提交 `3d56f8d9` · [docs/tests/2026-12-06_c99_1b_rt_gc_acceptance.md](../../../tests/2026-12-06_c99_1b_rt_gc_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1b_rt_gc_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-06_c99_1b_rt_gc_probes/README.md)（共 4 个探针文件） · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 14：返工修改（第 1 轮）（2026-12-07 07:15:00 +09:00）

- **做了什么**：已按验收返工清单完成全部 4 项修正：取消域封闭态对托管对象分配与根登记的拒绝（只在域彻底关闭后拦截，与正式规范及参考运行期对齐），并补全了两种模式下的终结期分配与首次可恢复故障原码上抛锁定用例。两刀返工撤回变异均精准变红，Clang 和 GCC 全 16 组运行时测试、不可恢复内存/未定义行为检查、主控自检及完整 9 项预检均一次性通过，现待验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 6m17s · 测试耗时 1m2s · Token 169.5k（in 145.1k / out 24.4k / think 9.5k / cache 6.16M） · 6 轮
- **相关产出**：提交 `387168db` · [docs/log/tasks/T-20261207-c99-1b-rt-gc.md](../../../log/tasks/T-20261207-c99-1b-rt-gc.md) · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 15：主控预检与定向回归（--only E19,E37,E43,E48）（2026-12-07 07:16:07 +09:00）

- **做了什么**：主控预检与定向回归（4/4（--only E19,E37,E43,E48））全部通过，已推送工作分支 orch/T-20261207-c99-1b-rt-gc。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1m
- **相关产出**：提交 `c9ed2b3a`

#### 步骤 16：独立返工复核（PASS_WITH_NOTES）（2026-12-07 07:21:39 +09:00）

- **做了什么**：上轮退回的两处小问题都改好了。第一处：域退出清理泄漏环时，析构钩子里新建 gc 对象不再导致进程直接中止，行为和参考实现、规范一致。第二处：“出错后恢复拆除计数”这条要求补上了测试。我在两种编译器上重跑了全部单测和上轮的对抗探针，全部通过；把修复逐处撤回后，测试都会报错，说明测试确实锁住了修复，因此通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m24s · 测试耗时 0s · Token 1.89M（in 14 / out 9.7k / think 1.9k / cache 1.84M） · $0.86 · 9 轮
- **相关产出**：提交 `fd415543` · [docs/tests/2026-12-06_c99_1b_rt_gc_acceptance_rework.md](../../../tests/2026-12-06_c99_1b_rt_gc_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1b_rt_gc_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-06_c99_1b_rt_gc_probes/README.md) · [docs/handoff/T-20261207-c99-1b-rt-gc.md](../../../handoff/T-20261207-c99-1b-rt-gc.md)

#### 步骤 17：合入本地 develop 并关闭（2026-12-07 07:21:41 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（39c56d6d，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `39c56d6d`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-c99-1a-rt-core · C99-1a：libjenny_rt v1 核心底座与非 GC 存储域（RT-01~07 + RT-12a + 32/64 位 C 单测 E48）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h24m（Agent 1h12m + 测试 12m2s）
- **累计 Token 与费用**：agy 1.08M · claude 19.31M ($9.87)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-c99-1a-rt-core.md) · [交接单](../../../handoff/T-20261207-c99-1a-rt-core.md) · [详细流水](runs/T-20261207-c99-1a-rt-core.md)
- **需你留意的任务事项（共 11 项）**：
  - Windows i686-pc-windows-msvc 32 位目标未在 Linux 编排机实测（待用户 Windows 主机复验）；Linux 编排机已以 clang 18.1.3 与 gcc 13.3.0 完整实测 64 位与 32 位（-m32，含 JN_ALIGN8 与全部 offsetof/sizeof _Static_assert）及 ASan+UBSan+LSan 全绿。
  - 开发计划 docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md §5.3 L265 记 32 位 ArenaRef=16B / ArenaSliceRef=24B 为笔误，本单严格按现行规范 R02 §1.5 / R11 §1.2 / RT-Vol.3 §1.1（8+P=12B / 8+2P=16B）实现与 _Static_assert 锁定，未越权修改计划文档。
  - RT-Vol.2 升级至 v2.2 并同步 runtime/README.md L16，卷首已注明 P-12 §3.1 RT-04（L99）仅作 4 字段概览，本单未改 P-12、RT-Vol.1（L115 旧名 __jn_fnv1a32_nonzero 归 P-40 落地单同步）及 RT-Vol.2 §2.1（FaultCode 17 项剔除 v0.4/jrt 后余 15 项含 OS 级 STACK_OVERFLOW）。
  - Windows i686-pc-windows-msvc 32 位目标未在 Linux 编排机实测（待用户 Windows 主机复验）；Linux 编排机已以 clang 18.1.3 与 gcc 13.3.0 完整实测 64/32 位（-m32）、全模块默认生产 -Werror 及不可恢复 ASan+UBSan 全绿。
  - 开发计划 docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md §5.3 L265 记 32 位 ArenaRef=16B / ArenaSliceRef=24B 为笔误，本单严格按正式规范 R02 §1.5 / R11 §1.2（12B / 16B）锁定，未越权修改计划文档。
  - RT-Vol.2 v2.2 与 runtime/README.md L16 已同步 6 槽 vtable 并注明 P-12 §3.1 RT-04 L99 仅作 4 字段概览，本单未改 P-12、RT-Vol.1 与 RT-Vol.2 §2.1。
  - Windows i686-pc-windows-msvc 32 位档仍未实测，只在 Linux 上用 -m32 验证过；VirtualAlloc、_aligned_malloc、SRWLOCK 分支待用户在 Windows 主机复验，已记入 todo.md 新增待办。
  - 零尺寸 Arena 对象在 C 运行时共用同一地址、借用永不冲突，而 jrt 按槽位判冲突；内存安全不受影响，但 @safe 直访轨的故障报告可能分叉，须在 C99-2 降级前定口径，已记入 todo.md 新增待办。
  - 计划文档 m0_2_3_c99_backend_plan.md §5.3 L265 的 32 位 ArenaRef/ArenaSliceRef 尺寸写错（16B/24B，规范是 12B/16B）；代码按规范实现，计划文档待维护方订正。
  - RT-Vol.2 §2.1 写“活跃 14 项”，按 FaultCode 全集去掉 v0.4 门控和仅 jrt 发射两项后实为 15 项（含 OS 级 STACK_OVERFLOW），正文未改。
  - P-12 v2.1 只由本单落地 RT-01～07 + RT-12a，RT-08 等还在后续单，所以没有在提案状态追加“已验收”，留到整案落地后收尾。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准 2 要求“在主机上证实 i686-pc-windows-msvc 32 位测试全绿”，但编排批次跑在 Linux 宿主（Q1 决策 A 只装了 Linux -m32 工具链），环境上做不到；处理方式：在 step0_notes 裁定以 Linux -m32 作 32 位实测依据，Windows 档如实写“未实测、待用户复验”。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词和验收 SOP §3 要求做五维留出探针，维度是本地、成员导入、模块限定、同名异源、配对 .jni/.jn；SOP 只给了“纯工具或工程脚本”的映射口径，没有“纯 C 运行时库”的口径。处理：按 §3 精神自拟映射（直接 API、真实上限、跨模块重入、构建配置矩阵、失败关闭子进程），写在报告 §5。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求在交接单点名、且由本单落地的提案上追加“已验收”状态，但 P-12 v2.1 只被本单部分落地，提示词没有部分落地的口径；P-12 卷首也没有“> **状态**”行。处理：提案正文和总表两处都不追加，在复核报告 §6 写明理由。

#### T-20261207-c99-1b-rt-gc · C99-1b：libjenny_rt v1 双模式 GC 引擎（RT-08）与黄金事件流发射器（rt_golden）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h45m（Agent 1h6m + 测试 39m11s）
- **累计 Token 与费用**：agy 1.15M · claude 12.99M ($7.58)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-c99-1b-rt-gc.md) · [交接单](../../../handoff/T-20261207-c99-1b-rt-gc.md) · [详细流水](runs/T-20261207-c99-1b-rt-gc.md)
- **需你留意的任务事项（共 6 项）**：
  - Windows i686-pc-windows-msvc 32 位目标未在 Linux 编排机实测（Linux clang/gcc -m32 已全绿，Windows 32 位待 Windows 宿主复验）。
  - 按第 0 步核对补充在 __jn_gc_release 归零路径补入 RT-Vol.4 §2.2 活跃 KB 检出后，M1 撤回变异先由 rc 断言命中变红（跳过该断言亦会被活跃 KB 保护报 RUNTIME_BORROW_VIOLATION 拦停）。
  - 主控复核事实块把仓顶 runtime/c99/ 的返工改动判为“源码零改动”，并复用了上一轮的 E48 数字；验收线已对复核对象 82f02185 重测 E48，clang 和 gcc 均 16/16。
  - E48 对 MODE=1 的 nm -g 符号门禁只能看到全局符号，对 static 函数不起作用；留出格 H09 已证实当前零残留，建议后续改为扫 .o。
  - Windows i686-pc-windows-msvc 32 位档仍待 Windows 宿主复验。
  - 本单只部分落地 P-12 v2.1 和 P-04 第 3 步，提案状态行留到 C99-0、C99-2、C99-3 整案落地后再收尾，与 C99-1a 的处理口径一致。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·编码与自检】compiler/tools/impact_scan.ts 与 tools/preflight.ts + tools/orchestrator/gates.ts / PREFLIGHT 要求 1800 秒内完成双树全仓 impact_scan，但 impact_scan 会扫描 ACCEPTING 阶段入库的 docs/tests/*_acceptance_probes/*.jn（含切片 C-4 触发 D393 的 900 档探针，单树约 25 分钟），且仅改 runtime/c99/ 与 regression_catalog.md 也会因 impactTreeKey 变键触发双树冷扫 / 实际撞破 1800 秒硬超时且无法落盘缓存，本单无权越界修改工具或历史探针，已按规范挂起 NEED_HUMAN。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器复核事实块按“源码 / 语料 / 库 / 规范”分类判断增量，没有把仓顶 runtime/c99/ 计入，返工改了 rt_gc.c 和 test_rt_gc.c 仍写“源码零改动”并复用上一轮 E48 数字；验收线自行对复核对象重跑 E48（clang、gcc），以此为准。
<!-- ORCH:END:human_summary -->
