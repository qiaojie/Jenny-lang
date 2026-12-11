# 批次 `B-20261211-ffi-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-ffi-1-raw-phantom-unsafe-api | FFI-1：合并 ptr<T> 为 RawPtr/RawMutPtr、raw(mut)、块级 mask [Unsafe]/@unsafe_api、FfiSafe、Phantom<T> 与关 D385 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261211-ffi-1-raw-phantom-unsafe-api | [交接单](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [流水](runs/T-20261211-ffi-1-raw-phantom-unsafe-api.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261211-ffi-1-raw-phantom-unsafe-api | FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭：FFI-1 第 0 步设计卡（任务日志 | 低 | 已处理 | [issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md](issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md) | — |
| P02 | T-20261211-ffi-1-raw-phantom-unsafe-api | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词的硬红线规则（regress --full 未全绿时严禁 PASS / PASS_ | 低 | 已处理 | [issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md](issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md) | — |
| P03 | T-20261211-ffi-1-raw-phantom-unsafe-api | 验收线退回（含健全性缺陷 1 个，自主返工）：F1：verify/ffi/unsafe_boundary.ts 的 typeHostOfExpr（及 resol | 高 | 已处理 | [issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md](issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md) | — |
| P04 | T-20261211-ffi-1-raw-phantom-unsafe-api | regress 未全绿（退出码 1）： / \| E3 \| 属性登记 \| ✅ \| 0.1s \| attr-check：登记表 16 个属性，生成物与规范 | 低 | 已处理 | [issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md](issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md) | — |
| P05 | T-20261211-ffi-1-raw-phantom-unsafe-api | FFI-1 返工内容已全部完成且本单范围 48 项门禁全绿，但主控 PREFLIGHT 被基准 develop 既有缺陷：FFI-1 返工清单全部 4 项（F1 | 低 | 已处理 | [issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md](issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261211-ffi-1-raw-phantom-unsafe-api | 规范裁定：FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭 | 已拍板 | 选 A：按推荐 | [decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md](decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md) |
| Q02 | T-20261211-ffi-1-raw-phantom-unsafe-api | 范围变更：FFI-1 返工内容已全部完成且本单范围 48 项门禁全绿，但主控 PREFLIGHT 被基准 develop 既有缺陷 | 已拍板 | 选 A：按推荐 | [decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md](decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：`v0.2.0` 已发布且前置排雷（`Ref-0`～`Ref-4b` + `Std-Found-1`～`5`）100% 验收收官，[`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 已于 2026-12-11 拍板生效。本批次（`B-20261211-ffi-1`）打响 `v0.3` 编译器轨第一枪，落地已整案拍板的 [`P-02 v3.2`](../../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 首片（`FFI-1`）并入 [`P-39 v1.2`](../../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) 组件三（`P39-3` `Phantom<T>`），同时关闭基线漏洞台账 [`D385`](../../../ledger/compiler.md#d385)。本批次与标准库轨批次 S0 样板间（`std.mem` + `std.slice`）及 Wave 0 提案评审（`P-30` 校准 / `P-06 v2` / `P-16 v2`）零源码文件冲突，可完全并行推进。
- **本单做什么（走第 0 步结构设计卡 + 独立核对）**：
  1. **四大单一真值源与现行规范同批切换**：`R14` 扩 `raw(mut)`；`R15` 新立 `E06xx` 码族（`E0601`–`E0613` + `FFI_BOUNDARY_FAULT`、退役 `E0510`、同步 `E0304`/`E0305`/`W0304`）；`R16` 新增 `@unsafe_api`/`@safe_send`/`@safe_sync`（`现行`）与 `@export_c`/`@extern`（`vnext`）；`library/builtin/*.jni` 退役 `ptr<T>` 合并为 `RawPtr`/`RawMutPtr`（替换全部 14 处 `ptr<T>`）、补 `.as_ptr`/`.as_mut_ptr`、登记 `FfiSafe` 与 `Phantom<T: NonView>`；同步更新 `R02`/`R03`/`R04`/`R06`/`R07`/`R08` 保持 `R01`–`R17` 零债。
  2. **检查器与 `verify/ffi/` 闭环**：放开 `raw` 前端与静态门禁（移出 `DEFERRED_CTORS`/`GATED_CTOR_OWNER`）；彻底封死 `D385`（禁 `raw` 自动脱壳报 `E0339`）；落地 `R-1 = A` `raw` 内层 `NonView`/`void` 良构与四张微矩阵、块级 `mask [Unsafe]` + `@unsafe_api` 防漏边界（`E0611`/`E0612`/`E0112`）、`@safe_send`/`@safe_sync` 泛型递归检查与全位模式合法 `FfiSafe` 谓词；`Phantom<T>` 全栈 0B 布局与全谓词穿透（`jrt` + `C99` 均可运行）。
  3. **形式化同步**：同步 `formal/` `E42` 谓词与矩阵，并清除 `formal_diff.gaps.json` 全部 6 条 `mat.raw.*` 滞后项。
- **明确不做什么**：不新建 `std.ffi` 模块与 `ForeignShadowArena`（留 `FFI-2`）；不做 `InlineBuf`（留 `P39-1`）；不做 `@repr(C)` `union`/位域/`extern("C") fn`（留 `FFI-3`）；不做 C99 `raw` 原生访存与 `C02 → R18` 升格（留 `FFI-4`）；不动 `library/std/` 业务代码。
- **开跑前置**：请审阅本节并推送 `develop`，随后运行 `node tools/orchestrator.ts run B-20261211-ffi-1`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-11 02:26:48 +09:00）

- **做了什么**：已完成 FFI-1 的第 0 步结构设计卡并提交，把裸指针脱壳漏洞 D385 的根因、全仓清理清单、十六条失败关闭防线和受影响语料预测都核查清楚了。扫描确认没有需要停单请项目负责人拍板的规范空白，本机也已安装 Lean 工具链，实施阶段可直接同步形式化预言机并清空六条旧滞后。只需验收线复核设计卡和五条工程口径细节后，即可进入正式编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m8s · 测试耗时 0s · Token 584.1k（in 509.0k / out 75.2k / think 42.5k / cache 18.48M） · 1 轮
- **相关产出**：提交 `77aa8b86` · [docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-12-11 02:34:14 +09:00）

- **做了什么**：这一步只核对实施方的结构设计卡，没有改代码。大方向没有问题：D385 漏洞的两处根因找得准，ptr<T> 退役、raw 放开门禁、块级 mask [Unsafe]、FfiSafe、Phantom 的触点和防线都列全了。不过有三件事规范没写明，不能由我们自己定：一是闭包写在 mask [Unsafe] 块里算不算在块内（实施方想算“不在块内”，这会多报错，而且和现有效果推导的做法相反）；二是要不要给 Phantom 登记默认值（Default）和无条件可克隆（Clone）；三是交接单要求 E0601 标成“已实现”，可本单范围里没有任何代码能触发它。请您三项各选一个答案，我在每项都给了推荐。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m22s · 测试耗时 0s · Token 7.91M（in 108 / out 44.6k / think 26.6k / cache 7.67M） · $4.03 · 57 轮
- **相关产出**：[docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-12-11 02:35:06 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md](decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md)

#### 步骤 4：编码与自检（2026-12-11 04:05:20 +09:00）

- **做了什么**：已完成 FFI-1 全栈编码与自检：把旧的 ptr 合并为统一的 raw / raw(mut) 指针家族，彻底封堵了 D385 自动解引用漏洞，落地了块级 mask [Unsafe]、@unsafe_api、@safe_send/@safe_sync、FfiSafe 与零字节 Phantom<T>，同步更新了全部规范真值源与 Lean 形式化证明（零滞后）。主控 verify 50 项全量回归、catalog 一致性、impact_scan 零预测外变化、patch_census 零新增补丁标记、3000 轮新种子模糊测试（836491000，零缺陷）及 6 刀撤回变异全部实测通过，三件套与台账提案已收口，等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h17m · 测试耗时 12m12s · Token 2.05M（in 1.69M / out 365.6k / think 94.0k / cache 95.21M） · 2 轮
- **相关产出**：提交 `19cb3074` · [docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 5：主控预检与全量回归（2026-12-11 04:09:22 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261211-ffi-1-raw-phantom-unsafe-api。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m57s
- **相关产出**：提交 `f60881c1`

#### 步骤 6：验收前合并基准并解冲突（1 个文件）（2026-12-11 04:10:14 +09:00）

- **做了什么**：这一步只做合并：把最新的 develop 合进 FFI-1 任务分支，只有提案总表这一个文件冲突。冲突的三行里，P-02 和 P-39 两行保留本单的“FFI-1 自检通过、待独立验收”状态；P-30 那行用 develop 刚更新的“已完成现行基线校订、就绪待开工”。develop 这次没动编译器，只带进来新的 std.slice 等标准库蓝图。本单删掉了旧的 ptr<T>，我逐个检查过这些新蓝图，都没用到它，编译检查零报错，四项一致性检查也全部通过。正式验收结论等主控跑完全量回归后再出。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 49s · 测试耗时 0s · Token 594.1k（in 26 / out 3.6k / think 507 / cache 538.5k） · $0.60 · 15 轮
- **相关产出**：提交 `7c138054`

#### 步骤 7：独立验收（REWORK）（2026-12-11 04:31:30 +09:00）

- **做了什么**：这单的主体工作做得扎实：旧的 ptr<T> 已退役，“原生指针不能直接点字段”的漏洞（D385）确实堵上了，Phantom 零字节类型在两个后端都能跑。验收专门写了 25 组实施方没见过的探针，有 21 组完全符合，但抓到两个漏洞：给类型起个别名再调用“不安全接口”，就能绕过必须写 mask [Unsafe] 的检查；另外把不可能为空的原生指针拿去和 null 比较，编译器也没报错。两处都是局部小修，先退回实施方修一轮。还有一件要你知道：全量回归现在有 2 项红，原因是 develop 上 S0 那批改了 std.mem 的测试数量，旧断言没跟着改，跟这单无关，已登记 D451。develop 那边不先修好的话，这单复核时还会卡在同一个红线上。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m55s · 测试耗时 8m18s · Token 12.31M（in 156 / out 61.1k / think 14.7k / cache 12.08M） · $5.01 · 81 轮
- **相关产出**：提交 `2921d29c` · [docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md](../../../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md) · [docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/H01/Tapestry.toml](../../../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/H01/Tapestry.toml)（共 60 个探针文件） · [docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-11 04:45:26 +09:00）

- **做了什么**：已完成 FFI-1 返工清单全部 4 项修复与文档收口：补全了 @unsafe_api 经本地、成员导入、模块限定、多跳和泛型类型别名调用/作值时的宿主展开，彻底封堵了别名绕过；在字面量空值兼容唯一入口将非可空 raw 与 raw(mut) 排除，使 raw == null 及控制流壳统一报 E0345 而可空 raw? 窄化保持正常；补齐了 11 条独立规范语料并跑完 3 刀返工撤回变异（全部立红）以及 25 组留出探针复现（H02/H06/H06b/H22b 全部命中）。本单范围内 48 项回归门禁、preflight、impact_scan、formal_check 与 catalog 全部通过，仅剩合并基准 develop 带入的既有 D451（E20/E49）未越界修改，等待独立复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m39s · 测试耗时 5m14s · Token 162.5k（in 131.3k / out 31.2k / think 13.0k / cache 11.01M） · 3 轮
- **相关产出**：提交 `c1f64499` · [docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 9：主控预检未通过（2026-12-11 04:49:22 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 0；regress 48/50），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m54s

#### 步骤 10：返工修改（第 1 轮）（待用户裁定）（2026-12-11 04:50:08 +09:00）

- **做了什么**：FFI-1 的返工项（别名绕过 @unsafe_api、非可空 raw 判空、语料补齐与文档对齐）都已修完并自测全绿，但主控预检在合并后的分支上卡在 48/50——失败的 E20 和 E49 都是基准 develop 早就带入的既有缺陷 D451（std.mem 新增测试块导致两处旧测试写死计数过期）。因为修那两处测试超出本单范围，我按规则停下来请您拍板：是授权本单顺手把 D451 两处计数改掉直接跑通 50/50，还是先暂停本单等 develop 单独修完 D451。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 44s · 测试耗时 0s · Token 16.0k（in 12.3k / out 3.7k / think 1.8k / cache 994.6k） · 4 轮
- **相关产出**：[docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 11：人工决策 Q2（选 A）（2026-12-11 13:07:03 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md](decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md)

#### 步骤 12：返工修改（第 1 轮）（2026-12-11 13:14:44 +09:00）

- **做了什么**：已按您的 Q2=A 授权顺带修复了 D451（把 exec_tests 和 p1b_codegen_tests 两处写死的 std.mem 测试块计数改成结构化抗漂移断言），并同步更新了台账 D451 状态。连同此前已修完的 F1/F2/G1 返工项，本次主控 verify 全量 50 项回归、catalog 一致性、impact_scan 零预测外变化、patch_census 零新增补丁标记以及 Lean 形式化门禁全部通过并已入账，三件套收口干净，等待独立复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m27s · 测试耗时 4m11s · Token 402.1k（in 391.1k / out 11.0k / think 2.3k / cache 5.34M） · 5 轮
- **相关产出**：提交 `f4b979cc` · [docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 13：主控预检与全量回归（2026-12-11 13:18:54 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261211-ffi-1-raw-phantom-unsafe-api。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m5s
- **相关产出**：提交 `a1480eed`

#### 步骤 14：验收前合并基准并解冲突（3 个文件）（2026-12-11 13:20:33 +09:00）

- **做了什么**：这一步把最新的 develop 合进了 FFI-1 任务分支，有 3 个文件冲突。两个测试文件冲突的原因是：上次卡住全量回归的那两处测试计数（D451），develop 那边的标准库清障单和本单按你批的 Q2 各自都修了一遍。我保留了 develop 的写法，因为它校验得更严，本单那份改动随之被替换。台账冲突是两边各新增了几条问题记录，我把它们全部保留并按编号排好，又在 D451 上补记了这次合并的经过。合并后相关测试全部跑绿，全量回归由主控接着实测。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m35s · 测试耗时 0s · Token 2.51M（in 20 / out 4.6k / think 683 / cache 2.24M） · $2.60 · 11 轮
- **相关产出**：提交 `717e6476`

#### 步骤 15：独立返工复核（PASS_WITH_NOTES）（2026-12-11 13:33:23 +09:00）

- **做了什么**：FFI-1 这一单通过验收了。上次退回的两个漏洞（起个类型别名就能绕过不安全接口检查；不可能为空的原生指针拿去和 null 比较不报错）这次都修到了根上，我又换了跨模块多次转名、同名不同来源、null 出现在各种位置等新花样去试，全部正确拦住。全量回归 50 项全绿，原先卡住的两处测试计数问题也一并关掉了。另外顺手发现编译器一个跟本单无关的老问题：通过“指向带具体类型参数的泛型”的别名调用泛型函数，编译器会误报推不出类型，已记入台账 D454 留后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m19s · 测试耗时 8m29s · Token 6.77M（in 46 / out 22.7k / think 3.2k / cache 6.70M） · $2.23 · 25 轮
- **相关产出**：提交 `7ad7044f` · [docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/R01/Tapestry.toml](../../../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/R01/Tapestry.toml)（共 15 个探针文件） · [docs/tests/2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md](../../../tests/2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md) · [docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 16：合入本地 develop 并关闭（2026-12-11 13:33:25 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（1963549e，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `1963549e`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261211-ffi-1-raw-phantom-unsafe-api · FFI-1：合并 ptr<T> 为 RawPtr/RawMutPtr、raw(mut)、块级 mask [Unsafe]/@unsafe_api、FfiSafe、Phantom<T> 与关 D385

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h2m（Agent 2h11m + 测试 50m20s）
- **累计 Token 与费用**：agy 3.22M · claude 30.10M ($14.47)
- **详细文档**：[任务日志](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [交接单](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [详细流水](runs/T-20261211-ffi-1-raw-phantom-unsafe-api.md)
- **需你留意的任务事项（共 14 项）**：
  - 用户决策 Q1(3) 裁定 E0601 在 R15 标为“已分配”（偏离交接单 §1.1 #2 原要求的“现行”），verify/ffi/ffi_safe.ts 独立检查入口由 tests/ffi/run_tests.ts T4 单测覆盖，泛型 <T: FfiSafe> 约束按现行 E0515 落地。
  - P-02 v3.2 §8.4 表格将无约束泛型别名 CP<str> 笔误写作 E0203，按 P-02 §3.2 #3、R15 E0305 与核对补充 #4 统一实现为 E0305（源码直接 raw str 仍报 E0203），已记入任务日志备查。
  - 连带同源根治了 sema/builtins.ts parseCoreTypeStr 与 decl_check/type_utils.ts coreToTypeExpr 漏解析内建 raw 返回型的问题（消除 E34 唯一 compat/ref 能力跳过并防 as_ptr 错型误放），以及 decl_check/check.ts 泛型空结构体构造 e.ty 缺实参问题（确保 Vec<Phantom<i64>>.push(Phantom {}) 在 C99 零平行表复用空结构体路径）。
  - Phantom<T> 全局预导入后与 c99_abi_lower_tests.ts T04 原夹具 struct Phantom<T> 触发 E0317，已将该测试夹具改名为 DummyTag<T> 保持 T04 五类临时值对照不变；只读历史探针 X0/Q20 在 probe_conform_lib.ts 登记 E0611 豁免；核对补充 #9 复核 library/archive/v2.0_std/ 16 份文件经 impact_scan 确认 0 诊断变化。
  - develop 这次合入只带进来文档和 library/std（新增 std.slice 四个蓝图，并修改 mem/mod.jni 与 std/mod.jni），没有改编译器；这些蓝图在合并后逐个 check 均零诊断，没有引用已删除的 ptr<T>。
  - 返工轮运行 verify 实测 regress 为 48/50，仅 E20（exec_tests.ts D340 #3）与 E49（p1b_codegen_tests.ts T13）失败，属验收合并基准 develop c3fb906e/f062e498 带入的既有台账 D451（std.mem 测试块计数写死过期）；按铁律 9 本单未跨单改动这两处断言，本单范围内其余 48 项门禁、catalog、preflight、impact_scan（0 预测外变化）、patch_census（全列 +0）与 formal_check（X1-X5）全部通过。
  - 按用户决策 Q2=A 顺带修复台账 D451（提交 89a4f150）：将 exec_tests.ts D340 #3 与 p1b_codegen_tests.ts P2B_E0339-P54 两处写死 std.mem 测试块数的断言改为结构化抗漂移断言，并同步将 docs/ledger/compiler.md 中 D451 更新为“已实施修复，待独立验收”。
  - D451 的两处测试计数断言已由 develop 的 T-20261211-std-bugfix-1 独立修复，合并取 develop 版本，本单 89a4f150 的同处改动被替换；D451 状态轨迹已追加合并说明，是否回到 50/50 待合并后 regress --full 实测。
  - 合并后台账同时有 develop 新增的 D450、D453（基线既有、开放）和本单登记的 D451、D452，编号连续无撞号。
  - 新登记 D454（基线既有，⚪ 能力缺口）：type BI = Bx<i64> 之后写 BI.make() 调用泛型关联函数，误报 E0345“泛型实参推不出”；与 @unsafe_api 无关，merge-base 3059f917 基线上逐字复现。
  - D451 的最终代码取自 develop：本单按 Q2=A 修的两处断言，在合并基准时与 develop std-bugfix-1 单的同目的修改冲突，取了 develop 更严格的版本，本单 89a4f150 的那两处改动没有进入最终代码；D451 已标已验收。
  - D452 仍开放（基线既有）：经 handle / raw(mut) 给字段赋值报 E0348，而不是 R08 §2.5 规定的 E0339。
  - P-02、P-39 只标“本单部分已验收”（本单只落地了 FFI-1 片和 P39-3）；todo.md 里没有本单专属的待办行，Wave 1 总项留给波次出口处理。
  - 32 位 C99 运行仍未能实测：本机缺 32 位 C 头文件，Phantom<T> 的 32 位只验到 check 零诊断。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词的硬红线规则（regress --full 未全绿时严禁 PASS / PASS_WITH_NOTES）没有区分基线既有失败：本轮 E20 / E49 是 develop 带入的、本单返工也修不了（改那两处断言超出本单范围）。本轮因本单自身有漏网照常退回，但只要 D451 没在 develop 修好，复核轮就算本单全部修好也只能给 NEED_HUMAN。处理方式：登记 D451 并写进告知，提请 develop 侧先修。
<!-- ORCH:END:human_summary -->
