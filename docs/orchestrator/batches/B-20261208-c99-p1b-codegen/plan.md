# 批次 `B-20261208-c99-p1b-codegen` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-c99-p1b-codegen | C99-P1b：backend/c99 代码生成收口、关闭 🔴 D411 与 REM-Q2 语料勘误（43 项 + D411） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261208-c99-p1b-codegen | [交接单](../../../handoff/T-20261208-c99-p1b-codegen.md) · [流水](runs/T-20261208-c99-p1b-codegen.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261208-c99-p1b-codegen | 【流程摩擦·agy-code·编码与自检】环境工具链缺失 / C99 后端任务实施与 E48/E49/ASan/5 刀变异门禁要求系统具备可用的 clang 或 | 低 | 已处理 | [issues/T-20261208-c99-p1b-codegen.md](issues/T-20261208-c99-p1b-codegen.md) | — |
| P02 | T-20261208-c99-p1b-codegen | 因执行主机 ubuntu-mini（aarch64）缺失系统 C11 编译器（clang/gcc）及消毒器运行库导致 E：当前执行主机 ubuntu-mini（ | 低 | 已处理 | [issues/T-20261208-c99-p1b-codegen.md](issues/T-20261208-c99-p1b-codegen.md) | — |
| P03 | T-20261208-c99-p1b-codegen | 【流程摩擦·agy-code·编码与自检】R08 §2.6 与已冻结 P-01 v2.2 §4.1 对 String 只读形参“caller_place + b | 低 | 已处理 | [issues/T-20261208-c99-p1b-codegen.md](issues/T-20261208-c99-p1b-codegen.md) | — |
| P04 | T-20261208-c99-p1b-codegen | C99-P1b 编码阶段已通过 43/44 项（含 D411、P1-E/G/I/H/P2-B 全量与 P1-F 7/8 ：C99-P1b 编码已完成 43/44 | 高 | 已处理 | [issues/T-20261208-c99-p1b-codegen.md](issues/T-20261208-c99-p1b-codegen.md) | — |
| P05 | T-20261208-c99-p1b-codegen | 【流程摩擦·agy-code·编码与自检】R08 §2.6 与已冻结 P-01 v2.2 §4.1 对 String 只读形参同时规定 caller_place | 低 | 已处理 | [issues/T-20261208-c99-p1b-codegen.md](issues/T-20261208-c99-p1b-codegen.md) | — |
| P06 | T-20261208-c99-p1b-codegen | 验收线退回：在 compiler/tests/c99/p1b_codegen_tests.ts 的 D411 矩阵里加一条常驻用例：外层 var v: []i6 | 低 | 已处理 | [issues/T-20261208-c99-p1b-codegen.md](issues/T-20261208-c99-p1b-codegen.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261208-c99-p1b-codegen | 运行异常：因执行主机 ubuntu-mini（aarch64）缺失系统 C11 编译器（clang/gcc）及消毒器运行库导致 E | 已拍板 | 选 A：环境已安装，-m32会在arm64上跳过 | [decisions/T-20261208-c99-p1b-codegen_Q1.md](decisions/T-20261208-c99-p1b-codegen_Q1.md) |
| Q02 | T-20261208-c99-p1b-codegen | 健全性红线：C99-P1b 编码阶段已通过 43/44 项（含 D411、P1-E/G/I/H/P2-B 全量与 P1-F 7/8  | 已拍板 | 选 A：按推荐 | [decisions/T-20261208-c99-p1b-codegen_Q2.md](decisions/T-20261208-c99-p1b-codegen_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：第 1 单 `C99-P0` 与第 2a 单 `C99-P1a`（`eb947b78`）均已独立验收并合入本地 `develop`。本批次为清障计划 [`docs/plan/archive/2026-12-08_c99_3_remediation_plan.md`](../../../plan/archive/2026-12-08_c99_3_remediation_plan.md) 的 **最后一张代码清障单（第 2b 单 `C99-P1b`）**，收口全部剩余 40 条 `backend/c99` P1 缺口、3 条 `P2-B` 项，并同步关闭全仓当前唯一开放 🔴 Major [`D411`](../../../../ledger/compiler.md#d411)，为复工 `C99-3` 全量绿灯准出扫清最后障碍。
- **本单核心交付（全程 `compiler/src/verify/` 0 修改，严守 `E43`）**：
  1. **关闭 🔴 [`D411`](../../../../ledger/compiler.md#d411)**：内层块给外层 `var` 视图变量重绑 arena 视图时，将新建读守卫收归被赋值变量的声明作用域深度（解决 `x02_outer_view_rebind.jn` `rb`/`rf` 提前解锁）；
  2. **`P1-E`（10 项）**：`T? ! E` 内 `p?`、`?.` 可空字段压平、`Result` 错误联合拓宽与控制流壳提升、`match f64?` 字面量模式；
  3. **`P1-F`（8 项）**：局部栈 `dyn` `jn_dyn_t`（含 `E0207-P4/P5`）、`void* ↔ jn_dyn_t` 转换、无本地擦除实例时 `emitAllVTables` 补发 `__jn_vt_struct_<Trait>_t`（`E0335-P2`）；
  4. **`P1-G` + 归正（6 项）**：对标 `jrt` `D289` 将 `fnCalleeType` 前置至 `2c` 入口并摘除 `2c-v` 假 `MISSING_EXPR_TYPE`（根治 `(s.cb)(1)` 与其余 3 处 `GC_EXPR_DUPLICATE_EMIT`），补齐 `mut []T → []T` 只读回退（`E0106-P27`）与 `.jni` 契约织入（`E0114-P25`）；
  5. **`P1-I` 统一 `for-in` 迭代源（6 项）**：放行 `R01 §6.2` 现行 MVP 内建 `.iterate()`/`.enumerate()`（`E0349-P1/P4/P6`、`E0345-P13`），修复用户同名普通方法误拦（`E0349-P3`）与 `heap`/`gc`/`borrow` 容器自动解引用（`E0211-P7`）；
  6. **`P1-H` 余项（9 项）**：`ptr_null` 非指针结构体空位（`jn_borrow_guard_t`/`jn_arena_ref_t` 修 `E0202-P18`/`E0515-P36`）、`*p` 解引用 `heap fn`、`&&` 链 `flattenAndConjuncts` 延续 `is` 绑定、跨模块 `ops.fn` 函数值、`null` 布局；
  7. **`P2-B`（3 项，含 `REM-Q2` 授权勘误）**：对齐 `E0339-P54` 测试收集器口径，勘误 `E0313-P5.jn`（改合法具名 `error`）与 `E0339-P60/ext.{jn,jni}`（`T: Eq + Copy`）并登记 2 笔开放台账。
- **明确不做什么**：不改 `compiler/src/verify/`；不碰 `D412`–`D414`/`T20`/`T21`/`D418`–`D420`/`D408`/`D410`/`D415`–`D417`；不改 `R01`–`R17`；不新建 `c99_diff.ts` / `E50`（留待复工 `C99-3`）。
- **开跑前置**：请审阅本节，将本地刚合入的 `C99-P1a`（`eb947b78`）、`p1a` 收口提交与本批起草提交一并 `git push origin develop` 后，执行 `node tools/orchestrator.ts run B-20261208-c99-p1b-codegen`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-08 23:20:15 +09:00）

- **做了什么**：已完成 C99-P1b 第 0 步结构设计卡并提交，逐条实测摸清了 42 条目标语料和红牌问题 D411 的精确根因。这次排查不仅锁定了 D411 跨层重绑和循环重绑防泄漏的统一守卫移交方案，还顺带揪出了可选链多跳浅拷贝双重释放和借用参数转堆动态对象误释放两处隐蔽隐患，一并纳入同触点根治。全部 7 大项均走根本结构方案、零临时补丁、不碰前端检查器，没有需要项目负责人额外拍板的事项，可直接进入验收线第 0 步核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m52s · 测试耗时 0s · Token 504.9k（in 413.3k / out 91.5k / think 43.7k / cache 13.42M） · 1 轮
- **相关产出**：提交 `ef8b1ea9` · [docs/log/tasks/T-20261208-c99-p1b-codegen.md](../../../log/tasks/T-20261208-c99-p1b-codegen.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-08 23:25:32 +09:00）

- **做了什么**：这一步只审实施方的施工方案，代码一行没动。方案把 7 大项修复逐项落到了具体位置，D411 的修法也对：给外层视图变量配专属守卫，重新赋值时把新守卫移交过去，旧守卫随即释放。我用参考执行实跑了循环重绑和视图别名场景，结果和方案的判断一致：前端会先拦下有别名存活时的覆写，旧守卫立即释放也与参考执行一致。方案有几处小瑕疵，记成补充要求：一个运行时字段名写错；后端自行补的隐式转换要如实标明是根治还是临时措施；D411 里“多出来的守卫就地释放”需要补论证或改成扩槽。这些都不涉及语言规则，所以放行进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m12s · 测试耗时 0s · Token 4.60M（in 90 / out 31.7k / think 17.8k / cache 4.42M） · $2.65 · 49 轮
- **相关产出**：提交 `d12b9e16` · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 3：编码与自检（待用户裁定）（2026-12-08 23:28:36 +09:00）

- **做了什么**：准备开始 C99-P1b 编码时发现，当前这台 ARM64 主机上根本没装系统 clang 或 gcc 编译器，连现有的 C 运行时门禁 E48 都直接报找不到编译器退出，也没法跑双后端编译对拍、ASan 内存检查和撤回变异自证。因为不能私自装系统包、也不能跳过实测，所以先保持工作区干净停下来请您处理。麻烦您补齐本机 C 编译器与消毒器环境（或切回之前配好 clang 18 + 32 位 multilib 的 x86_64 机器），环境就绪后我直接从编码阶段接着干，第 0 步设计卡和核对补充都在，不用重做。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m3s · 测试耗时 0s · Token 38.7k（in 32.4k / out 6.2k / think 3.4k / cache 4.27M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261208-c99-p1b-codegen.md](../../../log/tasks/T-20261208-c99-p1b-codegen.md) · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-12-09 00:21:07 +09:00）

- **做了什么**：用户拍板选择 A（resume）：环境已安装，-m32会在arm64上跳过。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261208-c99-p1b-codegen/decisions/T-20261208-c99-p1b-codegen_Q1.md](decisions/T-20261208-c99-p1b-codegen_Q1.md)

#### 步骤 5：编码与自检（待用户裁定）（2026-12-09 00:56:54 +09:00）

- **做了什么**：C99-P1b 实施已完成 43/44 项并通过 ASan+UBSan+LSan 与 jrt 双后端对拍，但最后 1 项 E0207-P5（`fn good(p: String) -> dyn Show { return p }`）被 ASan 揪出一处规范与冻结 ABI 的真实内存安全矛盾：R08 §2.6 允许只读 `String` 形参流出 `dyn Show` 视图，但 P-01 §4.1 把 `String` 锁成按值传参，导致擦除取形参栈地址 `&__arg_0_p` 退栈悬垂（stack-use-after-return）。建议选 A（将 `String`/`String?` 只读形参改传 `const jn_str_t*` 并更新 E49，规范条文随下一单 C99-3 一并回填），请拍板。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 35m45s · 测试耗时 0s · Token 1.18M（in 984.6k / out 196.6k / think 57.3k / cache 33.19M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261208-c99-p1b-codegen.md](../../../log/tasks/T-20261208-c99-p1b-codegen.md) · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 6：人工决策 Q2（选 A）（2026-12-09 00:57:38 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261208-c99-p1b-codegen/decisions/T-20261208-c99-p1b-codegen_Q2.md](decisions/T-20261208-c99-p1b-codegen_Q2.md)

#### 步骤 7：编码与自检（2026-12-09 01:14:48 +09:00）

- **做了什么**：已全部完成 C99-P1b 编码与自检：关闭 🔴 D411（跨层视图重绑守卫按目标声明深度三步覆写）、收口 42 条目标语料与全部 P1-E/F/G/I/H/P2-B 缺口、落地 Q2=A（String 只读形参改传 const 指针根除 E0207-P5 退栈悬垂）并完成 REM-Q2 两处语料勘误与台账登记。主控自检全量 49/49 回归通过、新增 44 项端到端用例在 ASan+UBSan 下全部零告警零泄漏、摘除 2c-v 全量 790 条语料零回归、新种子模糊测试 0 健全性缺陷、5 刀撤回变异全部击杀，现提请独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m8s · 测试耗时 5m1s · Token 172.7k（in 136.7k / out 36.0k / think 7.8k / cache 16.35M） · 4 轮
- **相关产出**：提交 `0d0fb2f3` · [docs/log/tasks/T-20261208-c99-p1b-codegen.md](../../../log/tasks/T-20261208-c99-p1b-codegen.md) · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-09 01:14:57 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 9dfece67 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261208-c99-p1b-codegen。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `f820e6b0`

#### 步骤 9：独立验收（REWORK）（2026-12-09 01:34:07 +09:00）

- **做了什么**：这一单把 C99 后端剩下的 43 项代码生成缺口和红色大问题 D411 都修了。我另写了 12 组实施方没见过的测试程序，在两个后端上的结果都一致，内存检查器没有报错，也没有发现新的内存安全问题。退回的原因只有一个：D411 修复里有一条分支（变量初值不持有借用守卫、之后在内层块里重新赋值），我故意把这条分支改坏，实施方的测试照样全部通过，说明它没有被测试锁住，以后改坏了回归门禁也发现不了。实现代码本身是对的，返工只需要补一条测试再做一次撤回验证，不用改代码。另外顺手查出 5 个以前就有、跟这一单无关的小问题，已登记为台账 D426–D430，留给后续排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m18s · 测试耗时 48s · Token 26.95M（in 246 / out 98.2k / think 26.4k / cache 26.53M） · $9.79 · 126 轮
- **相关产出**：提交 `a1588270` · [docs/tests/2026-12-08_c99_p1b_codegen_acceptance.md](../../../tests/2026-12-08_c99_p1b_codegen_acceptance.md) · [docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/README.md](../../../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/README.md)（共 38 个探针文件） · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 10：返工修改（第 1 轮）（2026-12-09 01:41:18 +09:00）

- **做了什么**：已按验收返工清单补齐 D411 无初始守卫跨层扩槽的常驻回归锁：将留出探针 h01_d411_holdout.jn 全部 6 个入口（含无初始守卫跨层 if 重绑 rb、match 臂 ra/ra0、for 体 rc、嵌套 while rd 与外层退出 re）收入常驻套件，双后端对拍及 ASan+UBSan+LSan 全部通过（45/45）。同时在隔离副本完成第 6 刀撤回变异验证（扩槽改挂当前深度精准击杀 rb，累计 6/6）并通过主控 verify 全量 49/49 回归，未改动任何实现代码，现再次提请独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m5s · 测试耗时 4m3s · Token 57.1k（in 47.4k / out 9.7k / think 2.8k / cache 7.24M） · 5 轮
- **相关产出**：提交 `fe8c7e61` · [docs/log/tasks/T-20261208-c99-p1b-codegen.md](../../../log/tasks/T-20261208-c99-p1b-codegen.md) · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 11：主控预检（复用上一轮回归结果）（2026-12-09 01:41:26 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 230bd32d 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261208-c99-p1b-codegen。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `c4d7f1c4`

#### 步骤 12：独立返工复核（PASS_WITH_NOTES）（2026-12-09 01:44:01 +09:00）

- **做了什么**：上一轮退回只是因为 D411 修复里有一条分支没有测试锁住。这次实施方只补了一条测试，没动修复代码。我复跑了全套测试，全部通过；又故意把那条分支改坏，新测试立刻报错，说明这条分支现在锁住了。门禁和两组新随机测试都没有发现内存安全问题，所以这一单验收通过，红色大问题 D411 已正式关闭。上一轮顺手查出的 5 个老问题（D426–D430）仍开着，其中两个是参考执行器的问题，C99-3 做两后端全量对比之前最好先安排处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m42s · 测试耗时 49s · Token 3.41M（in 20 / out 7.3k / think 870 / cache 3.37M） · $1.07 · 11 轮
- **相关产出**：提交 `082c6dd9` · [docs/tests/2026-12-08_c99_p1b_codegen_acceptance_rework.md](../../../tests/2026-12-08_c99_p1b_codegen_acceptance_rework.md) · [docs/handoff/T-20261208-c99-p1b-codegen.md](../../../handoff/T-20261208-c99-p1b-codegen.md)

#### 步骤 13：合入本地 develop 并关闭（2026-12-09 01:44:03 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（17157a51，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `17157a51`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261208-c99-p1b-codegen · C99-P1b：backend/c99 代码生成收口、关闭 🔴 D411 与 REM-Q2 语料勘误（43 项 + D411）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h46m（Agent 1h36m + 测试 10m51s）
- **累计 Token 与费用**：agy 1.95M · claude 34.96M ($13.52)
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-c99-p1b-codegen.md) · [交接单](../../../handoff/T-20261208-c99-p1b-codegen.md) · [详细流水](runs/T-20261208-c99-p1b-codegen.md)
- **需你留意的任务事项（共 11 项）**：
  - 核账确认本单实际覆盖 42 条具名 spec_corpus 语料 + D411 探针 = 43 项（交接单标题“43 项 + D411”与报告表“P1b 40”为计数笔误），全部已通过双后端与消毒器实测。
  - 新登记开放台账 D422（前端 ! E/raise 非 error 漏拦）、D423（spec_corpus.ts 多 .jn 依赖校验）、D424 + 临时措施 T22（compat.ts:177 heap T -> dyn Trait 漏挂 ToDyn 的后端补偿）、D425（Q2=A String/String? 改 by_const_ptr 的 R08/P-01 文本回填留待 C99-3）。
  - 连带根治 handle_idx_max 空位策略（复工 C99-3 rebase 时注意与 a41b74e7 去重）与 ToHeapDyn/ToDyn 借用 heap/gc 形参误释/缺 retain 隐患。
  - C99 tests 模式默认口径已按要求从“仅入口”改为与 jrt 对齐的“全依赖 blueprintFiles（按 AST 身份去重）”，并新增 entryOnly 可选参数保留单入口隔离。
  - REM-Q2 ② E0339-P60/ext.{jn,jni} 核实 Jenny R08 §1 拷贝标记名实为 TrivialCopy（原交接单笔误 Copy 报 E0347），已按规范改用 TrivialCopy 并单检 0 错误。
  - 当前 ubuntu-mini 为 arm64 宿主不支持 -m32，E48/E49 真 32 位 C 编译子项已按 Q1=A 显式跳过（64 位原生 + ASan+UBSan 与 32 位 TS 布局公式全跑通）。
  - 本轮返工仅补齐常驻测试锁（D411_h01_no_init_guard_match_for_nested_rebind，收口 h01_d411_holdout.jn 全部 6 个入口）与 M6 变异实证，未改动任何编译器实现代码。
  - D411 已在台账标为“已验收（根本）”，总览状态改为已验收；结构体视图字段重绑的残余问题由 D426 跟踪（同层偏保守，跨层编译失败关闭），状态仍为开放。
  - 首轮登记的 5 个基线既有问题 D426–D430 和 D382 补记都还开着。其中 D428（jrt 对无绑定 catch 误报泄漏）和 D429（jrt 对数组派生切片调 trait 方法报 illtyped）在 C99-3 全量差分时会表现为两后端分歧，建议在复工前排期。
  - 新常驻用例直接读取 docs/tests 下的留出探针 h01_d411_holdout.jn（原 D411 用例也是这种做法），以后改动或移走这份探针会直接影响 E49 T13。
  - 沿用首轮提醒：T22 退役时要一并收窄 coerceValToExpected 里非 heap 的擦除兜底；D425 的规范文本回填随 C99-3 一起做；复工 C99-3 rebase 时，handle_idx_max 空位与 a41b74e7 要去重。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·agy-code·编码与自检】环境工具链缺失 / C99 后端任务实施与 E48/E49/ASan/5 刀变异门禁要求系统具备可用的 clang 或 gcc 编译器及消毒器运行库 / 当前执行主机 ubuntu-mini（Ubuntu 26.04 aarch64）未安装系统 clang/gcc，Lean 自带 clang 亦缺 stddef.h 头文件，E48 与 jenny run --backend=c99 均报 NO_C_COMPILER / 保持工作区干净未做任何越权系统改动，按 RUNTIME_ERROR 停单上报 NEED_HUMAN 等待主机工具链就绪后恢复 IMPLEMENTING。
  - 【流程摩擦·agy-code·编码与自检】R08 §2.6 与已冻结 P-01 v2.2 §4.1 对 String 只读形参“caller_place + by_value”存在内在矛盾（仅覆盖 String -> str 字节借用，遗漏 String -> dyn Trait 需取 jn_str_t 地址），在 E0207-P5 触发 ASan stack-use-after-return，需用户裁定。
  - 【流程摩擦·agy-code·编码与自检】R08 §2.6 与已冻结 P-01 v2.2 §4.1 对 String 只读形参同时规定 caller_place 与 16B by_value，在 E0207-P5（String -> dyn Show）触发 ASan stack-use-after-return，经上报 SOUNDNESS_REDLINE 后按用户 Q2=A 裁定落地修复并登记 D425 待 C99-3 回填规范。
<!-- ORCH:END:human_summary -->
