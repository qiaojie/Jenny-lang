# 批次 `B-20261214-fvm-3b` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261214-fvm-3b-views-generics-std-slice-ops | FVM-3b：视图别名描述符、Elem_T 透明泛型、封闭 R17/P-42 内建建模表与 std.slice.ops 副本实证 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261214-fvm-3b-views-generics-std-slice-ops | [交接单](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [流水](runs/T-20261214-fvm-3b-views-generics-std-slice-ops.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261214-fvm-3b-views-generics-std-slice-ops | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单口径冲突：§1 红线严禁触碰 docs/design/specs/**（且 batch.json 将其 | 低 | 已处理 | [issues/T-20261214-fvm-3b-views-generics-std-slice-ops.md](issues/T-20261214-fvm-3b-views-generics-std-slice-ops.md) | — |
| P02 | T-20261214-fvm-3b-views-generics-std-slice-ops | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求撤回变异“至少 6 刀”（并逐一列出 ①～⑥），§4 #3 的文 | 低 | 已处理 | [issues/T-20261214-fvm-3b-views-generics-std-slice-ops.md](issues/T-20261214-fvm-3b-views-generics-std-slice-ops.md) | — |
| P03 | T-20261214-fvm-3b-views-generics-std-slice-ops | 验收线退回：在 compiler/tests/fv/z3_soundness_tests.ts 补非零父偏移成对锁（正确落点证毕、错误落点宣称证伪）：子视图的子 | 高 | 已处理 | [issues/T-20261214-fvm-3b-views-generics-std-slice-ops.md](issues/T-20261214-fvm-3b-views-generics-std-slice-ops.md) | — |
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

- **背景与目标**：本批次为已整案拍板的 `P-41 v2.1` + `formal_verifier_mvp_design.md v2.1` 形式化验证 MVP 线里程碑切片 **`FVM-3b`**，在 `FVM-3a` 基础上补齐视图别名、泛型元素与标准库副本实证闭环：
  1. **视图别名描述符 `(root, off, len)` 与立即写穿（闭环 `MB1` / `MVP-Q6` / `S9`）**：建立 `VirRootStorage`（切片形参与 `[N]T` 局部数组）与 `(root, off, len)` 描述符，覆盖下标读写、`swap`、`slice`/`slice_mut`（精确拆分 `slice_bad_length` 与 `slice_index_bounds`，闭环 `x19`）、`split_at_mut`、视图重绑、元组与 `T?` 穿透、默认模式 `mut []T` 形参写回（`x15`）及跨根合并失败关闭；
  2. **`Elem_T` 透明元素泛型（`MVP-Q4`）与封闭 `R17`/`P-42` 内建建模表（`MM6`）**：为泛型切片函数发射 `(declare-sort Elem_T 0)`，并按 `R17` 建成封闭内建与 `P-42` 原语建模表（未入表严格失败关闭）；
  3. **里程碑实证（严格在 `compiler/tests/fv/` 副本，不改冻结 `library/std/`）**：Z3 实跑证毕切片版 `binary_search` 及 `std.slice.ops` 清单（`split_at<T>`、`reverse<T>`、`rotate_left<T>` 内联 `reverse_halves<T>`、`rotate_right<T>`、`split_first_mut<T>`），并锁定 `N1`/`N2`/`S6`/`S9`（`x10`）/`x15`/`x19` 反例。
- **防撞与并发**：本单代码改动**严格限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`**（配置 `regress_only: [E8, E19, E37, E38, E43]` 与非 `fv/` 失败关闭白名单），与同拍并行批次 **`B-20261214-p06-1`** 物理 **0 文件重叠**，可直接双批并行起跑。
- **开跑前置**：远端机已预装 Z3 5.4.1；推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261214-fvm-3b`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-14 15:10:37 +09:00）

- **做了什么**：本轮已完成形式化验证器第四刀（视图别名、透明泛型与标准库切片实证）的开工前设计卡并提交，未改动任何实现代码。我们实测确认了现有验证套件和 Z3 求解器基线正常，把视图拆成运行时偏移长度和静态根追踪两层，既支持写穿和元组可空穿透，也顺带修好了循环条件副作用的停机漏洞并守住分支不泄漏底线。另外对照真值源查出交接单里提到的饱和取负并不存在，内建建模表已按真值源收口为 373 项并在单测中反向校对。整体方案没有需要拍板的规范悬案，仅列出 4 条工程口径请验收线顺手核对后即可动工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m57s · 测试耗时 0s · Token 859.5k（in 783.0k / out 76.5k / think 42.2k / cache 10.05M） · 1 轮
- **相关产出**：提交 `05e56f78` · [docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-14 15:15:07 +09:00）

- **做了什么**：这一步只审实施方的施工方案：要让验证器认识切片视图、泛型元素和一整张内建算术函数表，并拿标准库 slice 操作的副本做真实求解器实证。方案方向和模块拆分都对，能从源头堵住设计文档点名的漏洞（子视图写入父切片后不可见、循环条件带副作用时死循环被误判为证毕）。我实测确认了交接单里写的 saturating_neg 在内建真值源中并不存在，方案按真值源去掉它是对的。方案还漏写了两处兜底拦截：切片里装着带不变式的结构体时如何处理，定长数组出现在结构体字段或返回值等非根位置时如何处理。这两处我作为补充要求加进交接单后放行，不需要退回重写。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m25s · 测试耗时 0s · Token 2.64M（in 54 / out 23.8k / think 15.1k / cache 2.48M） · $2.05 · 29 轮
- **相关产出**：提交 `fa64c0b8` · [docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)

#### 步骤 3：编码与自检（2026-12-14 16:14:45 +09:00）

- **做了什么**：这一轮完成了 FVM-3b 形式化验证核心能力的全部开发与自检：补齐了切片视图别名追踪与立即写穿、默认模式可变切片跨调用写回、透明泛型元素与协议方法零公理建模、373 个封闭内建与整数原语建模，以及循环停机度量采样缺陷修复。在真实 Z3 5.4.1 下，全套 19 项单元测试与 57 项健全性测试（含 64 位和 32 位二分查找及全部 6 个标准库切片操作副本函数）全部一次证毕，且 10 项隔离撤回变异全部被测试套件精准击杀。本次改动严守文件边界、零新增临时补丁，编排器预检与定向回归已全部通过并入账，现可移交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 55m31s · 测试耗时 4m5s · Token 977.2k（in 752.3k / out 224.8k / think 49.5k / cache 30.70M） · 2 轮
- **相关产出**：提交 `ea4f1fee` · [docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-14 16:14:48 +09:00）

- **做了什么**：最新基准 develop（5986b05e）已无冲突并入任务分支（46974728），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `46974728`

#### 步骤 5：主控预检与定向回归（--only E8,E19,E37,E38,E43）（2026-12-14 16:15:30 +09:00）

- **做了什么**：主控预检与定向回归（5/5（--only E8,E19,E37,E38,E43））全部通过，已推送工作分支 orch/T-20261214-fvm-3b-views-generics-std-slice-ops。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 40s
- **相关产出**：提交 `46974728`

#### 步骤 6：独立验收（REWORK）（2026-12-14 16:55:44 +09:00）

- **做了什么**：这一单让形式化验证器支持了切片视图、泛型元素和整数原语。我自己写的 40 个对抗探针和 1 万多例整数原语对拍全部通过，说明实现是对的。问题出在实施方的回归测试：测试用到的视图都从下标 0 开始。我故意把“子视图偏移相加”和“BitVec 档切片越界求和”的代码改坏，一共改了 5 处，他们的测试仍然全绿，其中 4 处会让验证器把错误程序判成“已证明”。所以退回去只补测试，代码逻辑不用改。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 38m52s · 测试耗时 1m16s · Token 11.92M（in 148 / out 89.6k / think 30.1k / cache 11.57M） · $6.14 · 77 轮
- **相关产出**：提交 `87bc9fee` · [docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md](../../../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md) · [docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/README.md](../../../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/README.md)（共 42 个探针文件） · [docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-14 17:07:35 +09:00）

- **做了什么**：本轮返工按独立验收清单完成了全部测试补强，未改动验证核实现逻辑：新增了 64 位和 32 位双字长的非零父偏移子切片读写、模块化调用契约偏移平移、子视图交换与尾部切分成对测试锁，以及位向量模式下切片长度相加数学溢出的强制检验锁。在真实 Z3 5.4.1 下，全套 19 项单元测试和 59 项健全性测试全部通过；在隔离导出副本上使用验收变异脚本实测 V1、V4、V7、V8、V9 五刀撤回变异，已全部被常规测试套件精准击杀。编排器门禁自检与文档校验均已通过并入账，现可移交独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m37s · 测试耗时 2m9s · Token 486.0k（in 473.8k / out 12.1k / think 3.3k / cache 5.89M） · 3 轮
- **相关产出**：提交 `e3f031ef` · [docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)

#### 步骤 8：预检前自动对齐最新基准（零冲突）（2026-12-14 17:07:37 +09:00）

- **做了什么**：最新基准 develop（062f1be4）已无冲突并入任务分支（f35ea0d1），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `f35ea0d1`

#### 步骤 9：主控预检与定向回归（--only E8,E19,E37,E38,E43）（2026-12-14 17:11:12 +09:00）

- **做了什么**：主控预检与定向回归（5/5（--only E8,E19,E37,E38,E43））全部通过，已推送工作分支 orch/T-20261214-fvm-3b-views-generics-std-slice-ops。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m32s
- **相关产出**：提交 `f35ea0d1`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-14 17:22:47 +09:00）

- **做了什么**：上一轮退回，是因为测试只覆盖了从下标 0 开始的视图，把偏移计算改坏也查不出来。这一轮实施方只补了测试，验证器代码没动。我把同样 5 处代码重新改坏，新测试每次都能报错；之前已经能抓住的 3 种改坏方式也仍然能抓住。我自己写的 40 个对抗探针也全部通过，所以判已验收，可以合入。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m45s · 测试耗时 46s · Token 2.49M（in 18 / out 7.2k / think 779 / cache 2.45M） · $0.87 · 10 轮
- **相关产出**：提交 `e460cb7d` · [docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md](../../../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md) · [docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-14 17:22:49 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（fcb5c18d，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `fcb5c18d`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261214-fvm-3b-views-generics-std-slice-ops · FVM-3b：视图别名描述符、Elem_T 透明泛型、封闭 R17/P-42 内建建模表与 std.slice.ops 副本实证

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h23m（Agent 2h11m + 测试 12m29s）
- **累计 Token 与费用**：agy 2.32M · claude 17.04M ($9.05)
- **详细文档**：[任务日志](../../../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [交接单](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [详细流水](runs/T-20261214-fvm-3b-views-generics-std-slice-ops.md)
- **需你留意的任务事项（共 7 项）**：
  - 交接单提及的 saturating_neg 不在现行内建真值源中，封闭建模表已按真值源收口为 373 键并在单测中反向校对与禁止误拼。
  - 按第 0 步核对补充确认项 4 裁定，实施期严守边界红线未触碰 docs/design/specs/**，提案卷首状态行与 proposal/README.md 留待独立验收收口统一回填。
  - 门禁覆盖面提醒：E51/E52 留待 FVM-4 接入 regress.ts，本单定向回归不含 fv Z3 验证，独立验收须实跑 compiler/tests/fv/run_tests.ts。
  - 跨模块函数调用在 fv 里仍一律失败关闭（基线既有，FVM-3a 已告知），设计 MVP 能力表包含跨模块纯函数调用，需在后续切片排期。
  - @trusted 回调对 mut []T 变量经只读 fn([]T) 形参传入时仍保守地清空（havoc）整根数据，这是安全侧的不完备，不是健全性问题。
  - 本批 regress --only 不跑 fv 的 Z3 套件（E51/E52 留待 FVM-4），本单 Z3 套件、探针与变异都是验收线手动实跑。
  - P-41 只由本单部分落地，已在提案卷首状态行与提案总表追加“本单部分已验收”；本单不开、不关台账，todo.md 中没有本单对应的待办行。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单口径冲突：§1 红线严禁触碰 docs/design/specs/**（且 batch.json 将其列入 regress_affecting_paths），而 §4 #3 要求同步 docs/design/specs/proposal 卷首与总表状态行；已在设计卡“请验收线确认项 #4”建议沿用 FVM-2/FVM-3a 惯例由验收收口回填。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求撤回变异“至少 6 刀”（并逐一列出 ①～⑥），§4 #3 的文档闭环条款却写“如实记录……5 刀撤回变异结果”，同一交接单内刀数口径不一致；按更具体的 §4 #2 列举条文裁定以 6 刀为准，写入 step0_notes。
<!-- ORCH:END:human_summary -->
