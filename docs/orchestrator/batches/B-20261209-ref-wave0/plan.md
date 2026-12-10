# 批次 `B-20261209-ref-wave0` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261209-ref-0-guards-and-win-regress | Ref-0：patch_census 补盲、SemaDiagnostic 归位、Windows 回归 5 脚本兼容与架构图纸抽检 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261209-ref-0-guards-and-win-regress | [交接单](../../../handoff/T-20261209-ref-0-guards-and-win-regress.md) · [流水](runs/T-20261209-ref-0-guards-and-win-regress.md) |
| T-20261209-ref-1a-d424-t22-todyn | Ref-1a：compat.ts 补挂 heap T -> dyn Trait ToDyn 链，关闭 D424 并退役 T22 | T-20261209-ref-0-guards-and-win-regress | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261209-ref-1a-d424-t22-todyn | [交接单](../../../handoff/T-20261209-ref-1a-d424-t22-todyn.md) · [流水](runs/T-20261209-ref-1a-d424-t22-todyn.md) |
| T-20261209-ref-1b-d413-t20-agg-dyn-layout | Ref-1b：按 REF-Q1=A 统一聚合内栈 dyn 2P 布局，关闭 D413 并退役 T20 | T-20261209-ref-1a-d424-t22-todyn | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout | [交接单](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [流水](runs/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) |
| T-20261209-ref-1d-d412-d419-const-eval | Ref-1d：编译期整型常量求值收敛至中立层 sema/const_eval.ts（关闭 D412 + D419） | T-20261209-ref-1b-d413-t20-agg-dyn-layout | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261209-ref-1d-d412-d419-const-eval | [交接单](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md) · [流水](runs/T-20261209-ref-1d-d412-d419-const-eval.md) |
| T-20261209-ref-4a-d393-solver-linear | Ref-4a：根治 solver.ts 左深二元链 O(N^3) 性能退化并补齐 E38 守卫（关闭 D393） | T-20261209-ref-1d-d412-d419-const-eval | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261209-ref-4a-d393-solver-linear | [交接单](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md) · [流水](runs/T-20261209-ref-4a-d393-solver-linear.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261209-ref-1a-d424-t22-todyn | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词建议单个变异用 spec_corpus.ts --only= 加速，但本单的核心回 | 低 | 已处理 | [issues/T-20261209-ref-1a-d424-t22-todyn.md](issues/T-20261209-ref-1a-d424-t22-todyn.md) | — |
| P02 | T-20261209-ref-1b-d413-t20-agg-dyn-layout | 验收线退回：在 compiler/tests/c99/p1a_lower_tests.ts（经 c99_abi_lower_tests T12 进入 E49）新 | 低 | 已处理 | [issues/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](issues/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) | — |
| P03 | T-20261209-ref-1b-d413-t20-agg-dyn-layout |         \| `backend/c99/emit_gc.ts` \| 0 \| 0 \| 1 \| 0 \| 6 \| 0 \| 0 \| /      | 低 | 已处理 | [issues/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](issues/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) | — |
| P04 | T-20261209-ref-4a-d393-solver-linear | claude 撞上额度上限（You've hit your 5-hour limit · resets 6am (Asia/Tokyo)），自动等待至 2026 | 低 | 已处理 | [issues/T-20261209-ref-4a-d393-solver-linear.md](issues/T-20261209-ref-4a-d393-solver-linear.md) | — |
| P05 | T-20261209-ref-4a-d393-solver-linear | 验收线退回：在 E47（compiler/tests/sema/solver_tests.ts）补一个用例锁住 FC-R4A-8 的右操作数分支（A7）：配 i | 低 | 已处理 | [issues/T-20261209-ref-4a-d393-solver-linear.md](issues/T-20261209-ref-4a-d393-solver-linear.md) | — |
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

- **背景与目标**：`v0.2` 出口条件已全部满足（`33eed879`），《编译器架构巩固、定向重构与 `v0.3`/`v0.4` 前置排雷执行计划》`v2`（[`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md)）已按评审附录 A 与您的拍板（`REF-Q1 = A`、`REF-Q2 = B`、`REF-Q3 = B`）定案。本批次为第一波短平快地基与清债波次（**批 A**），与纯编排工具批 **批 A′（`B-20261209-std-found-4`）零文件冲突，可同时并行启动**。
- **5 张单子逐一做什么（串行顺序，每单边界极清晰）**：
  1. **`Ref-0`（基础设施与监控补盲）**：把 `patch_census.py` 扩展覆盖 `backend/c99/`、`backend/lower/`、`verify/{gc,arena}/`（补齐 2.6 万行盲区），把 `SemaDiagnostic` 纯类型归位到 `diagnostics/sema_diag.ts`，修平 Windows 本地跑 `regress.ts` 的 5 处脚本路径/后缀兼容问题，并顺手抽检核对 `329868cc` 重写的 `compiler_architecture_guide.md`；**不改语言语义、不改 `runtime/c99/`**。
  2. **`Ref-1a`（退役 `T22`、关闭 `D424`）**：在 `compat.ts` 为 `heap T -> dyn Trait` 补挂 `ToDyn` 隐式转换链，删掉 `mono.ts` 与 `c99/emit_expr.ts` 两处临时补偿，为 `P-06 v2` 的 `mut dyn FmtWrite` 排雷。
  3. **`Ref-1b`（按 `REF-Q1 = A` 退役 `T20`、关闭 `D413`）**：向现行 `R03 §2.2` 看齐，放开聚合字段/载荷内栈 `dyn` 的 `2P` 布局求 `sizeof`/`alignof`（顶层裸 `dyn` 仍报 `E0340`），彻底删掉 `allowStackDynInAggregate` 开关与 5 处 `TEMP(T20)`，为 `FFI-3` `@repr(C)` 与 `P-06 v2` 排雷。
  4. **`Ref-1d`（收敛编译期整型常量求值，关闭 `D412` + `D419`）**：第 0 步先出设计卡，把三份平行整型求值器（`ctfe.ts`、`gen.ts`、`type_id.ts`）统一收敛到中立层 `sema/const_eval.ts`（纳入 `E43` 双向守卫），并按模块 `DeclKey` 解析常量根治 `D419` 同包同名 `const K` 误报 `E0344`，为 `P-39` `InlineBuf<T, const N>` 与 `P-18` 枚举判别值排雷。
  5. **`Ref-4a`（根治 `D393` 左深链 $O(N^3)$ 性能雷）**：第 0 步先出设计卡证明零诊断变化，把 `solver.ts` 对左深二元链的重复收集压至线性 $O(N)$，并在 `E38`（`check_perf_guard.ts`）新增 2 条动态生成的深链性能守卫锁。
- **明确不做什么**：本批不做 `D414`/`T21`（已按 `REF-Q2 = B` 并入下一批 `Std-Found-2a`）、不做 `D420`（属规则变更另走提案）、不做 `D437`（待口径裁定）、不做 `runtime/c99/` Wasm 修改、不做 `jrt`/`gen` 拆分（`REF-Q3 = B` 延后）。
- **开跑前置**：请审阅本节并推送 `develop`，随后启动 `node tools/orchestrator.ts run B-20261209-ref-wave0`（可同步启动并行批 `B-20261209-std-found-4`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261209-ref-0-guards-and-win-regress · Ref-0：patch_census 补盲、SemaDiagnostic 归位、Windows 回归 5 脚本兼容与架构图纸抽检

#### 步骤 1：编码与自检（2026-12-10 01:27:18 +09:00）

- **做了什么**：本单补齐了补丁普查脚本原先漏扫的四片源码目录，把语义诊断类型从庞大的所有权检查器独立迁出，并修平了回归套件在 Windows 下的五处路径与后缀兼容断口。顺带抽检编译器架构图纸时，查出并更正了“Arena 消除器随重构平移”与过时“Arena 品牌”等七处实质错漏。全量 50 项回归、影响面零变化扫描、五遍语料交叉校验以及三刀撤回变异全部通过，已具备进入独立验收的条件（Windows 本地 50 项全绿待合入后在本机补测确认）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m33s · 测试耗时 4m51s · Token 354.0k（in 299.1k / out 54.9k / think 24.5k / cache 9.40M） · 1 轮
- **相关产出**：提交 `61741b97` · [docs/log/tasks/T-20261209-ref-0-guards-and-win-regress.md](../../../log/tasks/T-20261209-ref-0-guards-and-win-regress.md) · [docs/handoff/T-20261209-ref-0-guards-and-win-regress.md](../../../handoff/T-20261209-ref-0-guards-and-win-regress.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-10 01:27:38 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 4fa14a88 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261209-ref-0-guards-and-win-regress。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `3b1ce3c5`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-10 01:32:27 +09:00）

- **做了什么**：这一单做了四件事：补丁统计脚本多扫了 C99 后端、共用降级层、GC 和 Arena 四个目录（从 35 个文件扩到 60 个）；把语义诊断的类型定义挪到一个中立文件；修了 Windows 下 5 个回归脚本的路径和后缀问题；顺手更正了架构图纸里 7 处过时或写错的内容。全量回归 50/50、诊断影响面 0 变化、两轮随机测试零缺陷；我又逐个撤回这些修改做了 11 次反向测试，10 次都能被检出，剩下 1 次撤回前后输出完全一样，本来就测不出差别。所以判定通过。需要提醒的是，Windows 上是否真的能 50/50 只能在 Windows 机器上确认，合入后请在你的 Windows 本机跑一次回归。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m30s · 测试耗时 1m15s · Token 1.76M（in 42 / out 15.5k / think 2.7k / cache 1.64M） · $1.47 · 22 轮
- **相关产出**：提交 `88245bd4` · [docs/tests/2026-12-09_ref_0_guards_and_win_regress_acceptance.md](../../../tests/2026-12-09_ref_0_guards_and_win_regress_acceptance.md) · [docs/handoff/T-20261209-ref-0-guards-and-win-regress.md](../../../handoff/T-20261209-ref-0-guards-and-win-regress.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-10 01:32:29 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（51103a29，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `51103a29`

#### 任务 T-20261209-ref-1a-d424-t22-todyn · Ref-1a：compat.ts 补挂 heap T -> dyn Trait ToDyn 链，关闭 D424 并退役 T22

#### 步骤 1：编码与自检（2026-12-10 01:58:03 +09:00）

- **做了什么**：已经在类型兼容判定的唯一入口为堆对象擦除成特征对象补齐了前端隐式转换标记，并彻底删掉了后端和单态化层里所有过渡补丁，把兜底逻辑收紧成缺少标记就立刻报错。过程中还顺手排掉了借用视图误接管临时对象所有权以及分支里临时堆对象过早释放这两个同源隐患，并通过四组撤回实验逐一确认防线有效。提交态全量回归五十项全绿、没有预测外影响、新种子模糊测试零缺陷，台账和任务日志也已同步更新，可以交给独立验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m30s · 测试耗时 6m55s · Token 402.9k（in 336.6k / out 66.3k / think 32.0k / cache 12.59M） · 1 轮
- **相关产出**：提交 `1fe50f8e` · [docs/log/tasks/T-20261209-ref-1a-d424-t22-todyn.md](../../../log/tasks/T-20261209-ref-1a-d424-t22-todyn.md) · [docs/handoff/T-20261209-ref-1a-d424-t22-todyn.md](../../../handoff/T-20261209-ref-1a-d424-t22-todyn.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-10 02:01:41 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 cf3ed7c7 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261209-ref-1a-d424-t22-todyn。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m29s
- **相关产出**：提交 `bdcc2d7a`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-10 02:19:01 +09:00）

- **做了什么**：这一单把“堆上对象当作 dyn 接口借出去”这条转换补到了前端唯一的判定点上，后端那段临时补偿（T22）全部删掉了，C99 后端现在缺转换就直接报错，不会再悄悄自己补。我拿合并基线对照时发现，这个漏洞原来比台账写的严重：基线在 7 类写法上会放过“借出去的视图还在用，原对象已经被移走、改写或者逃出函数”的程序，C99 运行时会读已释放的内存（heap-use-after-free）。这一单把这些情况一并堵住了。门禁全绿；撤回 5 处关键改动后测试都准确变红；我新写的正例在两个后端算出的值一致，反例全部被正确拒绝，所以判通过。另外发现一个和本单无关、基线就有的小问题：形参写成 heap T 的泛型函数推不出 T，已登记为 D438，不影响合并。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m27s · 测试耗时 48s · Token 8.52M（in 130 / out 48.0k / think 10.1k / cache 8.30M） · $4.00 · 67 轮
- **相关产出**：提交 `fd330de4` · [docs/tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance.md](../../../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance.md) · [docs/tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/README.md](../../../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/README.md)（共 35 个探针文件） · [docs/handoff/T-20261209-ref-1a-d424-t22-todyn.md](../../../handoff/T-20261209-ref-1a-d424-t22-todyn.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-10 02:19:04 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（12cc9834，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `12cc9834`

#### 任务 T-20261209-ref-1b-d413-t20-agg-dyn-layout · Ref-1b：按 REF-Q1=A 统一聚合内栈 dyn 2P 布局，关闭 D413 并退役 T20

#### 步骤 1：编码与自检（2026-12-10 02:39:10 +09:00）

- **做了什么**：按既定方案统一了聚合类型里栈上多态视图的尺寸和对齐计算，以后结构体、枚举、元组、定长数组、可空包装和结果类型里面放多态视图时，检查器、解释器和 C 后端都会一致按两倍指针宽度算，而直接对裸多态类型求尺寸仍然报错拦截。顺带彻底删掉了此前为隔离双口径留下的临时开关，并补齐了 64 位与 32 位对拍、新种子模糊测试和三刀撤回变异验证。全量 50 项回归和影响面扫描都一次通过，已提交干净，可以进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m23s · 测试耗时 6m33s · Token 404.7k（in 341.5k / out 63.2k / think 27.5k / cache 11.81M） · 1 轮
- **相关产出**：提交 `c7a60d43` · [docs/log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [docs/handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-10 02:39:23 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 0efe49f8 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7s
- **相关产出**：提交 `819e6acf`

#### 步骤 3：独立验收（REWORK）（2026-12-10 02:57:33 +09:00）

- **做了什么**：这一单让编译器的三端（检查器、参考执行、C 后端）对“结构体、枚举、元组里带栈上 dyn 字段”的类型给出同一个尺寸：64 位 16 字节、32 位 8 字节。顶层的裸 dyn 仍然禁止求尺寸，原来的临时开关 T20 已经删干净。我自己写的跨模块、同名类型、蓝图配对等探针，在两个后端上结果一致，也没有内存问题。退回的原因只有一个：实施方声称顺手统一的“切片元素”这条路径（`[]dyn Show` 在 C 后端由原来的拒绝改为接受）没有任何常驻测试；把这处改动撤掉，所有门禁仍然全绿。实施方补一条三端对拍用例，并验证撤掉这处改动时新用例会变红，就可以收尾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m45s · 测试耗时 3m21s · Token 6.09M（in 108 / out 43.9k / think 9.7k / cache 5.90M） · $3.26 · 56 轮
- **相关产出**：提交 `a0c52813` · [docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md](../../../tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md) · [docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/README.md](../../../tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/README.md)（共 25 个探针文件） · [docs/handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-10 03:06:54 +09:00）

- **做了什么**：按独立验收返工清单，给多态切片元素降级补上了常驻的三端实跑对拍用例，纳入常规回归门禁。在导出副本上撤回这一处改动后，新用例立刻在 C 后端报错变红，证明漏洞已经锁牢。全量 50 项回归、影响面扫描和文档审计再次全部通过，交接单也已追加返工汇总，可以进入复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m1s · 测试耗时 6m15s · Token 56.6k（in 46.3k / out 10.2k / think 2.2k / cache 4.77M） · 2 轮
- **相关产出**：提交 `ce8cce71` · [docs/log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [docs/handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)

#### 步骤 5：主控预检未通过（2026-12-10 03:07:10 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 11s

#### 步骤 6：返工修改（第 1 轮）（2026-12-10 03:08:37 +09:00）

- **做了什么**：把交接单里误插在验收结论之前的返工汇总移到了文档最末尾，使三件套闭环顺序符合预检要求。随后复跑了全套预检，9 项全部通过、工作区干净，可以直接复用刚才已入账的 50 项回归结果进入独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m24s · 测试耗时 0s · Token 28.8k（in 23.9k / out 5.0k / think 916 / cache 2.04M） · 3 轮
- **相关产出**：提交 `8b307893` · [docs/log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [docs/handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)

#### 步骤 7：主控预检与全量回归（2026-12-10 03:14:03 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m19s
- **相关产出**：提交 `8a61e68d`

#### 步骤 8：验收前自动对齐最新基准（零冲突）（2026-12-10 03:14:05 +09:00）

- **做了什么**：最新基准 develop（8ff7ca4d）已无冲突并入任务分支（b96b6466）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b96b6466`

#### 步骤 9：独立返工复核（PASS）（2026-12-10 03:21:31 +09:00）

- **做了什么**：上一轮只退回了一个问题：切片里装 dyn 的那条路径没有测试保护。这轮实施方补了一条三端对拍用例，我把那处改动撤掉后，常驻门禁马上报错，说明测试现在能锁住它。编译器本身的代码和上一轮完全一样，我之前写的跨模块、同名类型、蓝图配对等探针在合并新基准后又跑了一遍，结果都一致。所以这单通过，“聚合里的 dyn 尺寸口径不一致”这条问题已关闭，对应的临时开关也正式退役。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m2s · 测试耗时 4m23s · Token 1.71M（in 18 / out 8.4k / think 353 / cache 1.67M） · $0.80 · 11 轮
- **相关产出**：提交 `227c1516` · [docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md](../../../tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md) · [docs/handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)

#### 步骤 10：合入本地 develop 并关闭（2026-12-10 03:21:34 +09:00）

- **做了什么**：独立验收通过（PASS），已自动合入本地 develop（d93c7cb7，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `d93c7cb7`

#### 任务 T-20261209-ref-1d-d412-d419-const-eval · Ref-1d：编译期整型常量求值收敛至中立层 sema/const_eval.ts（关闭 D412 + D419）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 03:33:29 +09:00）

- **做了什么**：本轮完成了编译期整型常量求值统一方案的第 0 步设计卡和全链路排查，没有改动实现代码。排查中挖出了同名常量误报的真正源头：名字解析阶段漏走了 impl 块内关联常量的初值表达式，导致跨模块身份键缺失，同时顺带揪出了参考后端、C99 后端和检查器收尾处几处按裸名查常量表或漏处理跨模块限定常量的同源断口。新方案把三端共用的整型运算、溢出与 32/64 位规则收敛到唯一的中立模块，不新增平行表也不引入模块循环依赖，设计卡无待拍板分歧，已提交待独立核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m50s · 测试耗时 0s · Token 457.7k（in 385.4k / out 72.3k / think 45.4k / cache 11.13M） · 1 轮
- **相关产出**：提交 `3b1d0260` · [docs/log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md](../../../log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-10 03:39:10 +09:00）

- **做了什么**：这一单要把编译器里四份各写各的“编译期整数计算”合成一份，同时修掉“同一个包里两个模块都定义了同名常量 K 时被误报错”的问题。我逐条核对了设计卡说的根因，在临时副本上只改了名字解析那一行，然后把仓库里 99 个含 impl 常量的文件全部跑了一遍：只有那个误报探针从报错变成通过，其他文件结果都没变，和实施方的预测一致。方案结构清楚，不另建状态表，三条请确认的事项我都同意。另外补了几条执行要求，比如既有报错文案一字不改、语料里的常量类型要选对，可以直接开始编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m36s · 测试耗时 0s · Token 2.76M（in 68 / out 20.0k / think 9.8k / cache 2.63M） · $1.79 · 36 轮
- **相关产出**：提交 `ec77ec21` · [docs/handoff/T-20261209-ref-1d-d412-d419-const-eval.md](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md)

#### 步骤 3：编码与自检（2026-12-10 03:53:46 +09:00）

- **做了什么**：已完成编译期整型常量求值的统一收敛，并根治了多模块同名常量在关联常量中误报的缺陷。我们把原本分散在检查器、参考后端与类型查询层的三套整型常量计算收束到一个中立模块，同时补上了名字解析遗漏关联常量初值表达式和双后端按裸名查表的同源断口，并加强了架构导入守卫防止循环依赖。主控自检全量回归 50 项全绿、影响面扫描零预测外变化、新种子模糊测试健全性缺陷归零，三刀撤回变异均按预期变红，已提交待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m36s · 测试耗时 4m58s · Token 182.7k（in 120.2k / out 62.6k / think 16.4k / cache 11.70M） · 2 轮
- **相关产出**：提交 `f9a5539b` · [docs/log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md](../../../log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md) · [docs/handoff/T-20261209-ref-1d-d412-d419-const-eval.md](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-10 03:53:55 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 6e41f35d 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261209-ref-1d-d412-d419-const-eval。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `d86c101e`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-10 04:06:10 +09:00）

- **做了什么**：这一单把编译器里三份各写各的“编译期整数常量计算”合成了一份，检查器、参考执行和 C 后端现在用同一段代码。另外修好了一个误报：同一个包里两个模块各有一个同名常量时，检查器会把其中一边误判成不是常量。我自己写了 5 组没给实施方看过的测试，三端都算对了；旧代码在其中 3 组上报错，还有 1 组三端结果不一致。往代码里故意埋错后测试能准确变红，所以判通过。另外顺手发现一个旧代码就有、和本单无关的编译器崩溃，已登记为 D439。实施方把 D419 的状态行误贴到了 D418、D420 两条无关台账上，我已追加更正说明。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 11m16s · 测试耗时 56s · Token 11.55M（in 150 / out 55.3k / think 19.1k / cache 11.28M） · $5.12 · 77 轮
- **相关产出**：提交 `03de0fac` · [docs/tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md](../../../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md) · [docs/tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/README.md](../../../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/README.md)（共 22 个探针文件） · [docs/handoff/T-20261209-ref-1d-d412-d419-const-eval.md](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-10 04:06:13 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（7539d195，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `7539d195`

#### 任务 T-20261209-ref-4a-d393-solver-linear · Ref-4a：根治 solver.ts 左深二元链 O(N^3) 性能退化并补齐 E38 守卫（关闭 D393）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 04:20:47 +09:00）

- **做了什么**：已完成 Ref-4a 的第 0 步调研与结构设计卡，暂未改动任何编译器源码。我们在当前基线上实测拆解了左深二元链呈立方级变慢的全部 9 处放大根因，还顺带定位到纯字面量移位链和不支持算符链也踩在同一根因上。设计卡给出了不新增平行状态表、100% 保持既有诊断与类型结论的线性化方案、10 条失败关闭防线以及 2 条新增的性能常驻守卫规格，现提交核对线复核后再进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m29s · 测试耗时 0s · Token 475.5k（in 389.5k / out 86.0k / think 63.7k / cache 11.17M） · 1 轮
- **相关产出**：提交 `3d007d11` · [docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md](../../../log/tasks/T-20261209-ref-4a-d393-solver-linear.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-10 04:24:35 +09:00）

- **做了什么**：这一单只做提速：左深加法链等表达式越长，检查越慢，耗时约按长度的三次方增长，要把它压到线性，同时给性能守卫加两条深链探针，防止以后退化。我对照现行源码逐条核了设计卡，它指出的重复计算点都真实存在；改动只落在类型检查的几个文件里，缓存都跟随单条语句或单次求解，用完即弃，没有另起平行状态表，诊断结果和类型结论的影响预测也是全 0，方向和结构都对，所以放行。另外补了几条要求：除比对诊断外，再用现成的逐节点对拍工具核对每个节点的类型标注完全一致；“缓存推不出的结果”所依据的安全性证据要扩到所有被调用的函数，不能只查一个文件；新增的报错型性能探针要精确核对诊断条数。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m43s · 测试耗时 0s · Token 3.46M（in 70 / out 21.9k / think 12.6k / cache 3.32M） · $2.06 · 37 轮
- **相关产出**：提交 `f83b469d` · [docs/handoff/T-20261209-ref-4a-d393-solver-linear.md](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md)

#### 步骤 3：编码与自检（2026-12-10 04:50:40 +09:00）

- **做了什么**：已经彻底解决了深度算术与带错长表达式链检查耗时爆炸的老问题，把原先跑几百秒甚至近千秒的 900 项深链全部压到了二三十毫秒级，而且和改动前的报错及类型结果完全一模一样。同时在性能守卫里补上了两条专门盯着深链报错的回归锁，撤回优化时它们会立刻超时报警。全套 50 项回归、34 万多节点的逐节点比对、新种子模糊测试和三刀撤回实验都已一把过关，现已交给验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 20m32s · 测试耗时 5m31s · Token 451.8k（in 339.1k / out 112.7k / think 27.5k / cache 18.98M） · 2 轮
- **相关产出**：提交 `c40523e4` · [docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md](../../../log/tasks/T-20261209-ref-4a-d393-solver-linear.md) · [docs/handoff/T-20261209-ref-4a-d393-solver-linear.md](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-10 04:50:49 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 96a5a6e3 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261209-ref-4a-d393-solver-linear。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `2c97cf5f`

#### 步骤 5：独立验收与对齐基准（额度上限，自动等待）（2026-12-10 04:52:31 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 6am (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-10 06:05:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 6：独立验收（REWORK）（2026-12-10 06:33:52 +09:00）

- **做了什么**：这一单把编译器检查超长加法链（比如几百个数连加）的耗时从"几秒到几分钟"压到了几十毫秒。我用自己写的 9 组探针加上现有 3222 条语料，和改动前的版本逐个节点对比，诊断和类型推导结果完全一致，性能也复测属实。退回只有一个原因：新加的一块缓存逻辑，我故意把它改坏两处之后，全部 50 项回归仍然全绿。其中一处在我的探针上确实会多报 2 条错误，说明这段代码有实际作用，却没有测试保护。实施方只需在单测里补两个用例锁住它，不用改实现。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 29m53s · 测试耗时 38s · Token 9.45M（in 106 / out 49.1k / think 16.1k / cache 9.17M） · $4.60 · 54 轮
- **相关产出**：提交 `58e7ef17` · [docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance.md](../../../tests/2026-12-09_ref_4a_d393_solver_linear_acceptance.md) · [docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/README.md](../../../tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/README.md)（共 16 个探针文件） · [docs/handoff/T-20261209-ref-4a-d393-solver-linear.md](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-10 06:44:41 +09:00）

- **做了什么**：本次返工按验收清单补齐了两条单测锁，没有改动任何编译器实现或语料期望：一条锁住二元链左空时必须继续检查右操作数上的外部名，另一条用两条端到端同语句用例分别锁住缓存顶层命中与子树命中时归属切片的准确还原。在独立副本上把这两处逻辑逐一撤回时，新补的测试全部精准报警变红。全套 50 项回归（含 53 项求解器单测）、零差异检查和文档审计都已一把通过，可以交回验收线复核了。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 6m15s · 测试耗时 4m31s · Token 138.7k（in 106.4k / out 32.2k / think 15.2k / cache 4.72M） · 3 轮
- **相关产出**：提交 `c81fa39e` · [docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md](../../../log/tasks/T-20261209-ref-4a-d393-solver-linear.md) · [docs/handoff/T-20261209-ref-4a-d393-solver-linear.md](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-10 06:44:50 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 4b1f3fd8 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261209-ref-4a-d393-solver-linear。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `da36cf29`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-12-10 06:46:56 +09:00）

- **做了什么**：上一轮退回只是因为一段新缓存代码缺测试保护，这一轮实施方没碰编译器代码，只补了两个测试。我在副本里把那段代码的三处逻辑分别改坏，三次都被新测试当场抓到，测试的期望值也和改动前的编译器完全一致。所以这一单通过：超长加法链的检查耗时从几秒到几分钟降到几十毫秒，结果和原来一模一样，台账上的 D393 已关闭。需要留意一点：性能守卫只能发现三层优化同时失效的情况，单独坏掉其中一层时慢到约二次方，守卫不会报警。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m25s · 测试耗时 38s · Token 2.80M（in 22 / out 9.2k / think 679 / cache 2.75M） · $1.06 · 12 轮
- **相关产出**：提交 `6d57c59e` · [docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md](../../../tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md) · [docs/handoff/T-20261209-ref-4a-d393-solver-linear.md](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md)

#### 步骤 10：合入本地 develop 并关闭（2026-12-10 06:46:58 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（5fb53a84，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `5fb53a84`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261209-ref-0-guards-and-win-regress · Ref-0：patch_census 补盲、SemaDiagnostic 归位、Windows 回归 5 脚本兼容与架构图纸抽检

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 26m25s（Agent 20m3s + 测试 6m22s）
- **累计 Token 与费用**：agy 354.0k · claude 1.76M ($1.47)
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-0-guards-and-win-regress.md) · [交接单](../../../handoff/T-20261209-ref-0-guards-and-win-regress.md) · [详细流水](runs/T-20261209-ref-0-guards-and-win-regress.md)
- **需你留意的任务事项（共 9 项）**：
  - 补丁普查新增覆盖 25 个文件后，单目录绝对基线升至 60 文件（S=97 F=38 T=6 R=215 W=163 K=53 G=13），双目录同口径差分全 0。
  - E31 跨平台修复同步落在 specCorpus() 唯一生产点归一反斜杠为正斜杠，使全部语料消费方在 Windows 均受益且 Linux 零变化。
  - 因修改敏感入口 state_scan.ts，已在导出副本加跑全量 spec_corpus --cross-check（3216×5+16 条差异 0），验收阶段将自动升档全量 regress --full。
  - Windows 本地 50 项回归全绿目前为目标值（待实测），需合入后在用户 Windows 本机补测确认。
  - Windows 本机 regress 50/50 仍是目标值（待实测），合入后需要用户在 Windows 本机补测 E12、E31、E37、E38、E49。
  - 门禁覆盖面提醒：ref0_guards_test 对 E12、E31、E38、E49 的锁只检查源码文本，没有在 Windows 上实际执行，只有 E37 的路径归一有行为级单测。
  - patch_census 默认普查从 35 个文件扩到 60 个，单目录合计从 79/29/5/211/122/47/12 上调到 97/38/6/215/163/53/13；双目录对照两侧口径可比，但不能直接和历史报告里的单目录绝对数比较。
  - 架构图纸 §3 速查表对 W0302 到 W0308 的概括漏写了 W0302_NONCANONICAL_SHARED 的含义，码段范围本身正确，不阻塞，留给后续图纸维护顺手补。
  - todo.md 第 27 行的“批 A”是整批 5 个单的汇总待办，不是本单专属，所以没有勾选，留到波次出口收口。

#### T-20261209-ref-1a-d424-t22-todyn · Ref-1a：compat.ts 补挂 heap T -> dyn Trait ToDyn 链，关闭 D424 并退役 T22

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 46m9s（Agent 34m57s + 测试 11m13s）
- **累计 Token 与费用**：agy 402.9k · claude 8.52M ($4.00)
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-1a-d424-t22-todyn.md) · [交接单](../../../handoff/T-20261209-ref-1a-d424-t22-todyn.md) · [详细流水](runs/T-20261209-ref-1a-d424-t22-todyn.md)
- **需你留意的任务事项（共 9 项）**：
  - 清理 T22 并收窄 C99 后端 coerceValToExpected 为 MISSING_TODYN_COERCION 失败关闭时，顺手根治了两处同源的栈 ToDyn 临时生命周期隐患：一是 ?? 与 catch 延迟 ToDyn 解包后改由显式 applyCoercions 执行，二是栈 ToDyn 置 tempAliveFlag 为 null 并配合 emit_stmt.ts 提升控制流臂尾 Temp_stmt 临时槽（由撤回变异 M3 捕获 2 处堆泄漏、M4 捕获 ASan UAF 双重实证）。
  - 前端补挂 ToDyn 后，ownership_checker.ts 同步在结构体字段与 if/match/??/catch 四壳中正确识别 heap T -> dyn Trait 借用擦除（消除原 17 处 E0211 误报），且全仓 impact_scan 保持 0 变化。
  - D424 的实际影响大于台账口径：基线缺 ToDyn，heap T 擦除成栈 dyn 后的移走、重赋值、原地改写、返回本地或 own 形参或语句临时视图等 7 类写法零诊断通过，C99 实测 heap-use-after-free；本单的根因修复已一并关闭，不另立条目。
  - 行为变化：结构体 dyn 字段与 if/match/??/catch 叶子位的 heap T 借用擦除，基线误报 E0211，本单起按 R03 §2 放行；现有语料 impact_scan 为 0 变化，留出探针 H01～H05 已补上覆盖。
  - coerceValToExpected 不再兜底缺 ToDyn 的擦除，以后前端漏挂会在 C99 直接报 MISSING_TODYN_COERCION（失败关闭）。
  - 新登记 D438（范围外、基线既有、非健全性能力缺口）：fn g<T: Boxable>(x: heap T) 以 heap A 实参调用推不出 T，报 E0345，显式写 g<A>(h) 正常。
  - 规范空白提示（未登记）：泛型体内把受 Tr 约束的类型形参擦除为 dyn Tr 报 E0512，基线相同；R03 §2 只规定具体类型擦除，是否允许待规范线另定。
  - C99 临时生命周期的两处修正（臂尾临时槽提升、栈 ToDyn 不继承 tempAliveFlag）目前只有 Ref1a_D424_heap_to_dyn_dual_backend_matrix 一个用例能撤回变红，覆盖面偏窄。
  - docs/plan/todo.md 只有批次级待办（覆盖 Ref-0～Ref-4a），没有本单独立待办行，本次不勾选，留波次出口处理。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词建议单个变异用 spec_corpus.ts --only= 加速，但本单的核心回归锁在 compiler/tests/c99/p1b_codegen_tests.ts，这个脚本不支持按用例过滤，每刀只能整套跑（约 20～50 秒）；照做完成，没有受阻。

#### T-20261209-ref-1b-d413-t20-agg-dyn-layout · Ref-1b：按 REF-Q1=A 统一聚合内栈 dyn 2P 布局，关闭 D413 并退役 T20

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h1m（Agent 35m35s + 测试 26m10s）
- **累计 Token 与费用**：agy 490.0k · claude 7.81M ($4.06)
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [交接单](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [详细流水](runs/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)
- **需你留意的任务事项（共 7 项）**：
  - 交接单示例中的 struct MutPair { d: mut dyn Show, k: i64 } 依现行 P-38 Q4（E0203，首版仅允许元组持有独占视图）本身不合法，正例改以 (mut dyn Show, i64) 与 mut dyn Show ! QueryErr 覆盖 mut dyn、以 struct Pair / Hb 覆盖结构体栈 dyn 字段。
  - 统一聚合内 TypeDyn 布局时顺手对 evalLayout 与 layout.ts 的 TypeResult ok 载荷及 layout.ts 的 TypeSlice 元素校验一并传入 inAggregate=true，根治了 dyn Show ! Err 在 check/jrt 通过但 C99 报 LAYOUT_UNRESOLVED 的同源分叉（已由变异 M3 实证），同时保持 TypeNullable 传 false 以守住裸 (dyn)? 的 E0302 拒绝。
  - 本单仅向本批次 fuzz_seeds.json 追加登记实施期新种子 847416005，未改动全局 docs/tests/fuzz_seeds.json。
  - 本轮返工仅补齐 E49（p1a_lower_tests 61/61）常驻三端对拍锁及文档，未改动编译器实现与台账状态；M4 撤回变异确认可精准捕获 TypeSlice 元素 inAggregate 回归。
  - 本单让 C99 后端开始接受 `[]dyn Trait` 切片和 `dyn Trait ! E` 返回值。基线里这两类程序在 C99 上失败关闭，前端早已接受；impact_scan 只比对检查器诊断，看不到这类后端变化。
  - 32 位一致性只核到前端定长数组和 C99 发射的常数：本机缺 32 位 C 头文件，E48 同样跳过了 32 位档。
  - docs/plan/todo.md 第 27 行是批 A 五单合并成的一条待办，本单没有勾选，留给批次最后一单或波次出口处理。

#### T-20261209-ref-1d-d412-d419-const-eval · Ref-1d：编译期整型常量求值收敛至中立层 sema/const_eval.ts（关闭 D412 + D419）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 44m16s（Agent 38m18s + 测试 5m58s）
- **累计 Token 与费用**：agy 640.4k · claude 14.31M ($6.90)
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md) · [交接单](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md) · [详细流水](runs/T-20261209-ref-1d-d412-d419-const-eval.md)
- **需你留意的任务事项（共 8 项）**：
  - D419 根因位于 resolve/resolver.ts:961 对 ImplDecl 成员 ConstDecl 跳过 walkExpr，已一并根治并连带收口 backend/js/gen.ts:4397,5319（含跨模块限定 a.K）、backend/c99/emit_expr.ts:1133,2083、verify/decl_check/{decl_rules,bounds,ctfe}.ts 同源裸名断口
  - 迁入 sema/const_eval.ts#buildConstIntIndex 时顺手补齐原 type_id.ts 遗漏的 StructDecl 成员 ConstDecl 索引与 headKey 透传，并对多模块同名裸名歧义实施失败关闭
  - E43 守卫规则 8 新增显式禁止 src/sema/const_eval.ts 导入 src/sema/type_id.ts 的单向 DAG 硬约束（自检 39/39），全仓 TS 值循环维持 2 处不增，patch_census 指标净减 W: -2
  - New ledger entry D439 (out of scope, reproduces 1:1 on baseline, not a soundness defect): writing .as<T>() directly in an array-length or const-generic-argument position makes check throw the internal error TyCoverageError. Root cause is in decl_rules.ts typeConstExpr and is independent of this task.
  - The implementer appended D419's '已修，待独立验收' status line to the D418 and D420 cards by mistake. I appended correction sub-items to both cards; both entries stay open and their overview-table rows are unchanged.
  - Checker behavior changes caused by this task that no corpus file covers (so impact_scan cannot see them): associated constants on a multi-hop alias host (e.g. L2 → L1 → L) are now accepted instead of wrongly rejected; an undeclared name in an impl const initializer now also reports E0347, matching top-level const; sizeof/alignof<T> in a generic impl const changed from an internal crash to E0340, and typeid<T> changed from a crash to accepted. Whether sizeof<T> should be allowed in a generic impl const is not stated in the spec.
  - Implementer fixes ③ (C99 no longer falls back to the bare name), ④ (decl_rules type filling), ⑤ (ctfe host fallback) and ⑥ (bounds fallback) are defensive or currently unobservable alignments, and withdrawing them turns nothing red. The task log's claim that E0344-P2 covers ④ and ⑤ is inaccurate; this does not change the verdict.
  - docs/plan/todo.md only has a batch-level item for this task (spanning Ref-0 to Ref-4a), so I did not tick it; it is left for the wave-exit check.

#### T-20261209-ref-4a-d393-solver-linear · Ref-4a：根治 solver.ts 左深二元链 O(N^3) 性能退化并补齐 E38 守卫（关闭 D393）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h27m（Agent 1h16m + 测试 11m28s）
- **累计 Token 与费用**：agy 1.07M · claude 16.78M ($8.98)
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-4a-d393-solver-linear.md) · [交接单](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md) · [详细流水](runs/T-20261209-ref-4a-d393-solver-linear.md)
- **需你留意的任务事项（共 9 项）**：
  - 同根超线性路径纯字面量移位链 lit_shift 与禁算符占位链 vec_err 已一并压至 18–20ms（900 项），无语义变化且未扩范围
  - E38 新增报错探针采用 --ai-json 重定向临时文件做精确诊断多重集校验（lit_u8_ovf450 为 E0313×1、err_field300 为 E0345×300），规避大量文本诊断在管道上的截断问题
  - 响应核对补充将两项诊断索引合并为单字段 cache.diagIdx，DeclCheckCtx 叶字段实测为 28（原设计卡误写为 27，仍在上限 32 内）
  - patch_census 实测 S=98(+1)（仅 literals.ts 新增显式后序栈位掩码器 litFlagsOf），其余 F/T/R/W/K/G 全 +0
  - 已在本批次 fuzz_seeds.json 登记种子 847416013、更新 regression_catalog.md 的 E38/E47 行并在 compiler.md 为 D393 追加“已修，待独立验收”轨迹
  - 返工仅补 E47 单测 #52/#53 并同步 regression_catalog.md（51→53 项），零编译器实现改动、零语料期望改动；A9 两条端到端用例在撤回 unprovable.ts:64 与 :80（双删或分别单删）时均 100% 精准变红
  - 门禁覆盖面提醒（沿用首轮）：E38 只锁住三层组合撤回；单独撤回 binInfer 摘要、synthMemo 空/占位缓存或诊断索引中的任一层，N=900 会退化到约二次方（约 1.2s / 0.5s），E38 不会变红。这满足 D393 关闭条件，单层 O(N^2) 回归不在门禁覆盖面内。
  - binInfer 缓存键里的 hintDep 区分（首轮 A6）撤回后没有可观测差异，属防御性设计，未补锁。
  - D393 由本单关闭：总览状态改为「已验收」，状态轨迹追加「已验收（根本，报告 2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md）」。todo.md 里只有批次级待办、没有本单独占的待办行，未勾选；本轮未登记新台账。
<!-- ORCH:END:human_summary -->
