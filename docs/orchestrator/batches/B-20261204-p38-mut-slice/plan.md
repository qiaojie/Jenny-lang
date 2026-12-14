# 批次 `B-20261204-p38-mut-slice` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261204-p38-1-mut-slice-core | P-38 第 1 步：显式 []T / mut []T、双轨 Origin+Loan、同批修 mut dyn、arena active_slice_muts 与全仓迁移（关 D367/D369/D370/D371/AF1） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261204-p38-1-mut-slice-core | [交接单](../../../handoff/T-20261204-p38-1-mut-slice-core.md) · [流水](runs/T-20261204-p38-1-mut-slice-core.md) |
| T-20261204-p38-2-jrt-oracle-and-formal | P-38 第 2 步收官：jrt 独占标签栈预言机（EXCLUSIVE_VIOLATION）、四微矩阵双轨全锁、formal E42 同步与编码知识包刷新 | T-20261204-p38-1-mut-slice-core | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261204-p38-2-jrt-oracle-and-formal | [交接单](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md) · [流水](runs/T-20261204-p38-2-jrt-oracle-and-formal.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261204-p38-1-mut-slice-core | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】提案 §7.1 要求 P38-1 期间“按 SOP 暂登 FMxx（formal_lag | 低 | 已处理 | [issues/T-20261204-p38-1-mut-slice-core.md](issues/T-20261204-p38-1-mut-slice-core.md) | — |
| P02 | T-20261204-p38-1-mut-slice-core | 验收线退回（含健全性缺陷 1 个，自主返工）：删去 compiler/src/backend/js/gen.ts isViewExprType 中 predIn | 高 | 已处理 | [issues/T-20261204-p38-1-mut-slice-core.md](issues/T-20261204-p38-1-mut-slice-core.md) | — |
| P03 | T-20261204-p38-1-mut-slice-core | 验收线退回（验收线判定可自动返工（test_gap，非同根因）：实现经复核正确、健全性缺陷已清零，只缺一条非 gc arena 守卫形态的回归断言和一刀撤回变异 | 高 | 已处理 | [issues/T-20261204-p38-1-mut-slice-core.md](issues/T-20261204-p38-1-mut-slice-core.md) | — |
| P04 | T-20261204-p38-2-jrt-oracle-and-formal | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261204-p38-2-jrt-oracle-and-forma | 低 | 已处理 | [issues/T-20261204-p38-2-jrt-oracle-and-formal.md](issues/T-20261204-p38-2-jrt-oracle-and-formal.md) | — |
| P05 | T-20261204-p38-2-jrt-oracle-and-formal | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §4 #2 要求实施方跑 regress.ts --full --with-cli，与 docs/r | 低 | 已处理 | [issues/T-20261204-p38-2-jrt-oracle-and-formal.md](issues/T-20261204-p38-2-jrt-oracle-and-formal.md) | — |
| P06 | T-20261204-p38-2-jrt-oracle-and-formal | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求实施方跑 regress --full --with-cli，与 | 低 | 已处理 | [issues/T-20261204-p38-2-jrt-oracle-and-formal.md](issues/T-20261204-p38-2-jrt-oracle-and-formal.md) | — |
| P07 | T-20261204-p38-2-jrt-oracle-and-formal | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单仍引用已退役的 checkFaultLeaks 开关和不存在的 docs/ledg | 低 | 已处理 | [issues/T-20261204-p38-2-jrt-oracle-and-formal.md](issues/T-20261204-p38-2-jrt-oracle-and-formal.md) | — |
| P08 | T-20261204-p38-2-jrt-oracle-and-formal | 验收线退回（含健全性缺陷 1 个，自主返工）：【根因修复】让临时值上的独占/只读降级标签寿命对齐检查器的借用区间，涉及三处：① 栈 dyn / mut dyn  | 高 | 已处理 | [issues/T-20261204-p38-2-jrt-oracle-and-formal.md](issues/T-20261204-p38-2-jrt-oracle-and-formal.md) | — |
| P09 | T-20261204-p38-2-jrt-oracle-and-formal | 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线核查要点”要求验收通过时勾选 docs/plan/todo.md §4.2 ` | 低 | 已处理 | [issues/T-20261204-p38-2-jrt-oracle-and-formal.md](issues/T-20261204-p38-2-jrt-oracle-and-formal.md) | — |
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

- **这批解决什么问题**：完整落地 2026-12-04 整案拍板（`P38-Q1`～`Q16` 全选 `A`）并签发开工许可（附录 G）的 A 级语言变更提案 **[`P-38 v2.2`（显式只读切片 `[]T` 与独占可变切片 `mut []T`）](../../../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)**，拆为 2 单串行、零中间撕裂态：
  1. **第 1 单 [`T-20261204-p38-1-mut-slice-core`](../../../handoff/T-20261204-p38-1-mut-slice-core.md)**（带第 0 步）：同批切换 10 卷规范、`scalars.jni`/`vec.jni`/`arena.jni` 与四个 `*-sync` 生成物；落地 LL(3) 解析、`IsExclusiveView` 泛型禁令（`E0515`）、存储 `Origin`（含保留块寿命的 `arena_local:m@seq`）+ 借链 `Loan` 双轨检查器、统一祖先冲突原则、16 类流向表与后代转移 `cur = t`、同批修 `mut dyn`、统一调用点 `Q3=3A`、`arena(mut) []T.get_mut()` `active_slice_muts` 全入口反向求交一等化、迁出 4 项非切片职责并整块拆除 `!ro`/`!ef`、`gen.ts` 视图 `OwnExpr` 对齐 `D114`、全仓语料与 `std` 接口清单 18 签名迁移，记录 `Q14` 内层块实测处数。一次性关闭 **4 条 🔴 Major（`D367`、`D369`、`D370`、`D371`）与观察项 `AF1`**；
  2. **第 2 单 [`T-20261204-p38-2-jrt-oracle-and-formal`](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)**（带第 0 步，依赖第 1 单）：登记可恢复运行期故障 `EXCLUSIVE_VIOLATION` 并落地 `jrt` 独占借用标签栈预言机（含故障拆除弹栈，接入 `E46` 与 `fuzz`），固化四张微矩阵全量用例与附录 A.9 `Q01`～`Q13` 双轨（`mut []T` + `mut dyn`）探针，同步 `formal/` `E42` 证明与向量，并同步刷新 `.agents/skills/jenny-coding/SKILL.md` 与 `benchmarks/eval/jenny_syntax_card.md`（收口 `Phase 1.1-G4a`）。
- **开跑前置提醒（防大面积合并冲突）**：当前在跑批次 `B-20261203-wave3-red-major-cleanup` 第 2 单 [`T-20261203-controlflow-consume-fixes`](../../../handoff/T-20261203-controlflow-consume-fixes.md) 同样会修改 `ownership_checker.ts`、`borrow_cfg/`、`gen.ts` 与 `compiler.md`——**强烈建议等该单验收合入本地 `develop` 并推送 `origin/develop` 后，再启动本批次 `node tools/orchestrator.ts run B-20261204-p38-mut-slice`**！

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261204-p38-1-mut-slice-core · P-38 第 1 步：显式 []T / mut []T、双轨 Origin+Loan、同批修 mut dyn、arena active_slice_muts 与全仓迁移（关 D367/D369/D370/D371/AF1）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 09:36:20 +09:00）

- **做了什么**：本轮完成了显式可变切片与双轨借用追踪改造的第 0 步全仓摸底与结构设计卡，未改动任何实现代码。我们把规范、编译器前端到运行期、内建蓝图、语料库和回归门禁的所有改动触点逐一理清，核实了全部 18 类 arena 读写入口都会收敛到统一的运行期门禁，并把既有历史探针与归档文件的影响清单提前实测预测完毕。全部 16 项语言规则拍板和最后一项残余问题都已闭环，没有需要用户再裁定的新分歧，只有 4 项工程口径留请验收线在核对阶段确认，已具备进入第 0 步核对的条件。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m10s · 测试耗时 0s · Token 680.3k（in 598.2k / out 82.1k / think 23.7k / cache 13.92M） · 1 轮
- **相关产出**：提交 `7db65bb2` · [docs/log/tasks/T-20261204-p38-1-mut-slice-core.md](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-04 09:43:07 +09:00）

- **做了什么**：这一步只核对“显式可变切片 mut []T”第 1 步的施工图纸，代码还没动。图纸整体方向和覆盖面都对：新的借用追踪模型、arena 运行期冲突检查的 18 个入口、旧特判的拆除清单都列全了，受影响的历史测试文件清单我用模式扫描复核过，没发现漏项。图纸里有几处细节如果照原样写会出问题，最要紧的一处是：借用令牌只按变量名加代数编号区分，内外层同名变量会混成同一个令牌，轻则误报，重则把本该保留的锁剥掉。其余几处是跨模块摘要升版、禁止 arena mut []T 写法、arena 检查消除优化的联动。这些都写成补充要求随单下发，不需要您拍板，直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m42s · 测试耗时 0s · Token 9.16M（in 108 / out 38.8k / think 22.9k / cache 8.90M） · $4.29 · 58 轮
- **相关产出**：提交 `fce16c8a` · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 3：编码与自检（2026-12-04 12:02:28 +09:00）

- **做了什么**：P-38 第 1 步（T-20261204-p38-1-mut-slice-core）全部完成并自检通过，待独立验收：12 卷语言规范与内建蓝图及生成物零漂移同步（E1/E2/E3/E26 ✅），std 接口计划更新至 v3，提案卷首与总表更新；前端与 decl_check 落地显式 mut []T / mut []? T、isExclusiveViewType、只读降级、泛型 ¬IsExclusiveView（关 D370）及结构/枚举/数组/容器/arena/typeid 禁令；彻底拆除 !ro / !ef，落地双轨 Origin+Loan 检查器、规则 0 唯一冻结/排他入口、16 流向表、cur=t 后代回写转移（C-B1）与控制流壳 expectedTy 贯穿（关 D367/D369/AF1）；落地 arena active_slice_muts 整段反向求交、arena_elide borrow_mut_slice 防线（M4b）与 D371 视图 OwnExpr 全入口根治（gen.ts + gc_roots.ts）；全仓语料与测试迁移（Q14 词法锁新增内层块 9 文件 / 12 处）并新增 42 份单分支规范语料与 E18/E20/E41/E46 回归。全量 regress 46/46、--catalog 310/310、typecheck 0 错、docs_audit 0 断链、三档 fuzz --n 3000 0 健全性/审计/R5b 缺陷（批次种子 180747000/180747004/180747002）、全部 7 项撤回变异（M1/M2/M3/M4/M4b/M5/M6）精确翻红、preflight 全部通过（exit 0，impact_scan 预测外 0 处）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2h19m · 测试耗时 0s · Token 2.75M（in 2.23M / out 522.2k / think 154.4k / cache 105.14M） · 2 轮
- **相关产出**：提交 `8002f798` · [docs/log/tasks/T-20261204-p38-1-mut-slice-core.md](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md) · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 4：主控预检与全量回归（2026-12-04 12:06:54 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261204-p38-1-mut-slice-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m20s
- **相关产出**：提交 `be8b9ddf`

#### 步骤 5：独立验收（REWORK）（2026-12-04 12:24:30 +09:00）

- **做了什么**：这一步把切片拆成只读 []T 和可写 mut []T，重写了借用检查器，并修了 mut dyn 和 arena 的几个大漏洞。我写的 60 多个独立探针和 6 刀撤回变异里，借用检查器、跨模块、arena 运行期检查都按预期工作。但发现一个新问题：修 D371 时生成代码的那一步，只在程序用了 gc 时才和检查器用同一套判断；普通程序里，一个同时装着 Vec 和切片的元组写 own 不会被移走，结果同一块内存被释放两次（DOUBLE_DROP）。改动前的版本跑同样的程序是正常的，所以退回实施线，让它统一用检查器那套判断并补回归测试，修改范围只有一个函数。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 11m56s · 测试耗时 5m38s · Token 10.21M（in 158 / out 56.7k / think 12.4k / cache 9.97M） · $4.61 · 82 轮
- **相关产出**：提交 `6374d682` · [docs/tests/2026-12-04_p38_1_mut_slice_core_acceptance.md](../../../tests/2026-12-04_p38_1_mut_slice_core_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/arena/H50_arena_entries.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/arena/H50_arena_entries.jn)（共 81 个探针文件） · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-04 12:37:23 +09:00）

- **做了什么**：本轮返工彻底删掉了无 gc 程序里按类型外貌猜测纯视图的回退代码，改为不管程序有没有用到 gc，都统一复用检查器同一套类型谓词来判断 own 要不要真正移交所有权。同时把验收退回的几组含 Vec 视图元组与纯视图结构体用例固化成无 gc 运行期回归，并用撤回变异确认一旦恢复旧回退就会立刻报重复释放。全量 46 项回归、验收留出探针 H60 到 H66 与 preflight 已全部通过，交回独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m50s · 测试耗时 0s · Token 108.3k（in 82.4k / out 25.9k / think 10.9k / cache 5.43M） · 3 轮
- **相关产出**：提交 `5b6a2b0a` · [docs/log/tasks/T-20261204-p38-1-mut-slice-core.md](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md) · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 7：主控预检与全量回归（2026-12-04 12:41:45 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261204-p38-1-mut-slice-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m18s
- **相关产出**：提交 `566c0764`

#### 步骤 8：独立返工复核（REWORK）（2026-12-04 12:55:50 +09:00）

- **做了什么**：上一轮查出的“释放两次”问题已经修好：生成代码现在不管程序有没有用 gc，都和检查器用同一套判断，我之前写的 74 个探针和新补的 11 个全部通过。不过我做了个反向试验：把这次修复的关键一行删掉，现有测试照样全过，只有我新写的探针报错。被漏掉的恰好是 D371 当初被发现时那种写法：不用 gc 的程序里，从 arena 借出的可写切片先 own 一下再接着用。代码本身没问题，退回去只要补一条测试、再记一刀验证，修完就能收尾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m22s · 测试耗时 5m40s · Token 4.38M（in 40 / out 20.8k / think 4.5k / cache 4.31M） · $1.69 · 21 轮
- **相关产出**：提交 `162275c3` · [docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/rework/H70_d371_arena_nongc.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/rework/H70_d371_arena_nongc.jn)（共 8 个探针文件） · [docs/tests/2026-12-04_p38_1_mut_slice_core_acceptance_rework.md](../../../tests/2026-12-04_p38_1_mut_slice_core_acceptance_rework.md) · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 9：返工修改（第 2 轮）（2026-12-04 13:03:57 +09:00）

- **做了什么**：本轮只补回归锁、未改编译器实现：在严格不含 gc 语法的运行期回归里补上了 D371 的 arena 守卫原始场景，断言零违例、精确返回 253 且零泄漏。同时在导出副本上做了撤回变异，把非 gc 路径构造类型谓词索引的那一行删掉后，新增用例立刻报“槽 m 已移交”翻红，证明这条防线已被回归牢牢锁住。全量 46 项回归与 preflight 全部通过，交回独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m5s · 测试耗时 0s · Token 50.3k（in 43.1k / out 7.2k / think 1.5k / cache 2.66M） · 4 轮
- **相关产出**：提交 `5afd32c4` · [docs/log/tasks/T-20261204-p38-1-mut-slice-core.md](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md) · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 10：主控预检与全量回归（2026-12-04 13:08:21 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261204-p38-1-mut-slice-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m20s
- **相关产出**：提交 `6a818b83`

#### 步骤 11：独立返工复核（PASS_WITH_NOTES）（2026-12-04 13:17:57 +09:00）

- **做了什么**：这一轮实施方只补了一条测试，没动编译器代码：专门覆盖 D371 当初被发现时的写法，也就是不用 gc 的程序里，从 arena 借出的可写切片先 own 一下再接着用。我把关键修复删掉再跑，这条测试现在能当场报错，说明修复已经被测试锁住了。我之前写的 85 项探针也全部通过，全量回归和新种子模糊测试都没有发现安全问题，所以 P-38 第 1 步验收通过。对应的 5 条台账已标为“已验收”；运行期独占检查、形式化证明同步这些归第 2 步另开单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m52s · 测试耗时 5m40s · Token 3.44M（in 26 / out 11.5k / think 594 / cache 3.39M） · $1.21 · 14 轮
- **相关产出**：提交 `347f011d` · [docs/tests/2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md](../../../tests/2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md) · [docs/handoff/T-20261204-p38-1-mut-slice-core.md](../../../handoff/T-20261204-p38-1-mut-slice-core.md)

#### 步骤 12：合入本地 develop 并关闭（2026-12-04 13:17:59 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（039a3669，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `039a3669`

#### 任务 T-20261204-p38-2-jrt-oracle-and-formal · P-38 第 2 步收官：jrt 独占标签栈预言机（EXCLUSIVE_VIOLATION）、四微矩阵双轨全锁、formal E42 同步与编码知识包刷新

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 13:35:08 +09:00）

- **做了什么**：本轮完成了 P-38 收官单的第 0 步设计卡与影响面盘点，尚未编写实现代码。我们把运行时独占借用预言机的仙人掌栈模型、故障拆除零泄漏设计、四张微矩阵与双轨探针缺口、形式化模型同步以及编码知识包刷新范围全部梳理清楚，并提前排查出驱动器在函数返回可变切片时的探针顺序隐患以及现行语法不支持独立裸块这两个容易踩坑的细节。全部规范口径均已拍板且无待裁定分歧，现提交设计卡供核对线审核放行。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m3s · 测试耗时 0s · Token 681.5k（in 591.2k / out 90.3k / think 52.6k / cache 11.61M） · 1 轮
- **相关产出**：提交 `99474c07` · [docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-04 13:40:31 +09:00）

- **做了什么**：这一步只审实施方案，还没动代码。方案是给参考解释器加一个“独占借用标签”检测器：程序里两个可写切片同时改同一块内存，就当场报 EXCLUSIVE_VIOLATION；同时把形式化模型和 AI 编码知识包一起更新。整体结构没问题，所以放行。但我抽查时发现几处要实施方改正：形式化里给 mut []T 定的几个谓词值和编译器实际答案对不上，按原样做形式化差分（E42）会变红；新函数和现有的 rt.demote 重名，而且第三个参数含义不同；设计卡打算锁进语料的两个报错码与编译器实测不符；另外 core/04 里列 16 个故障码的那段规范漏在改动清单外。还有一个顺带发现：编译器现在的报错修复建议让人“放进内层块 { ... }”，可这种裸块写法本身就是语法错误，这会误导 AI，需要登记后由您排期处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m19s · 测试耗时 0s · Token 4.02M（in 70 / out 31.0k / think 19.3k / cache 3.83M） · $2.63 · 38 轮
- **相关产出**：提交 `75d84b23` · [docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)

#### 步骤 3：编码与自检（2026-12-04 15:00:04 +09:00）

- **做了什么**：P-38 第 2 步收官（T-20261204-p38-2-jrt-oracle-and-formal）全部实施完成并自检通过（待独立验收）：1) 登记可恢复运行期预言机故障 EXCLUSIVE_VIOLATION / FaultCode.ExclusiveViolation（next/08、core/04 16→17、marker.jni、builtin_sync）且四项 *-check 零漂移；2) 在 jrt/arena_rt/gen/run/corpus/ref_exec 完整实现单持有者独占借用标签树（仙人掌栈）预言机、split_at_mut 兄弟区间互斥、只读降级读冻结、7 条销毁/故障拆除路径零泄漏、arena 载体不抢占 ArenaError、driveEx 内层释放、J.fillArr 临时托住源右值及 fuzz 健全性归类，补齐 jrt_tests（142）、exec_tests（188）、fuzz_ops_tests（21）；3) 新增 33 条单分支 spec_corpus 语料（E16 3105 条 run 3083/3083）与 4 条 35 号 K0 公理用例（E14 79 条 run 50/50），同步 regression_catalog.md（--catalog 314/314）；4) 升级 Lean 4 Predicates.lean 与 formal_diff.ts 至 16 槽位（isExclusiveView），formal_check --mode all 与 formal_diff --no-formal-lags（predicate 133/133, matrix 238/238, formal_lags=0）全绿，更新 FM2 状态；5) 刷新四份编码知识包（Phase 1.1-G4a），取号登记 D378 与 G-54，同步 P-38 提案与 todo.md 状态。最终验证：typecheck ×2 零错、docs_audit 0、regress 46/46、三档 fuzz×3000 零健全性缺陷、M1～M4 撤回变异全红、preflight 9/9 全绿（impact_scan 7968 文件 0 预测外变化）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h19m · 测试耗时 0s · Token 1.59M（in 1.29M / out 295.9k / think 89.7k / cache 65.88M） · 2 轮
- **相关产出**：提交 `b802a788` · [docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md) · [docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)

#### 步骤 4：主控预检与全量回归（2026-12-04 15:04:41 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261204-p38-2-jrt-oracle-and-formal。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m32s
- **相关产出**：提交 `f3350d9b`

#### 步骤 5：独立验收（REWORK）（2026-12-04 15:23:07 +09:00）

- **做了什么**：这一单给参考执行器 jrt 加了一个独占借用“哨兵”：程序绕过检查器同时写同一块数据时，运行期会当场报错。它在该报错的地方都报了，形式化和知识包也已同步。但我写的留出探针发现，它也会冤枉合法程序：像 `once(mut c) + c.x`、`first(v.as_mut_slice()) + v[0]`、`if f(v.as_mut_slice()) > 0 { v.push(1) }` 这类检查器放行、旧版正常运行的常见写法，现在会误报，其中第二种还是知识包亲自推荐的写法。原因是借用标记挂在“整条语句的临时值”上，要到语句结束才释放，比检查器认定的借用结束点晚。这是本单引入、根因清楚的局部问题，退回实施线修一轮即可。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m38s · 测试耗时 5m43s · Token 9.78M（in 134 / out 49.2k / think 13.1k / cache 9.52M） · $4.53 · 71 轮
- **相关产出**：提交 `932e76bf` · [docs/tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md](../../../tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/byp/B01_bypass.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/byp/B01_bypass.jn)（共 26 个探针文件） · [docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-04 16:13:03 +09:00）

- **做了什么**：已完成 P-38 第 2 步验收退回的全部四项返工：通过运行期临时栈水位统一对齐了临时独占与只读降级标签的借用区间（返回值或绑定携带重借时自动重挂子标签，且保持 GC 事件流零扰动），消除了 12 例合法程序误报；在运行期单测中锁死了全部验收探针与控制流正交变体，并补齐了只读降级禁写分支的直接单测与撤回变异双杀证明。在干净导出副本上运行验收探针 51/51 项全部通过，全量回归 46/46、目录核对 314/314 与预检 9/9 均已通过，待独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 49m53s · 测试耗时 0s · Token 762.1k（in 552.5k / out 209.6k / think 71.1k / cache 35.07M） · 3 轮
- **相关产出**：提交 `7e7a5525` · [docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md) · [docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)

#### 步骤 7：主控预检与全量回归（2026-12-04 16:17:37 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261204-p38-2-jrt-oracle-and-formal。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m30s
- **相关产出**：提交 `d9382b7a`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-12-04 16:32:38 +09:00）

- **做了什么**：上一轮退回的问题是：运行期的独占借用检查会把合法写法误报成违规，比如 `if f(v.as_mut_slice()) > 0 { v.push(1) }`。这一轮实施方让借用标记在“这次调用或运算用完”时就释放，不再拖到整条语句结束。我复测了上轮的 12 个误报，另写了 15 种没点名的同类写法，全部正常运行、算出的值都对；又写了 8 个真违规的绕检程序，依然都能抓到，说明没有因为提前释放而放过真问题。门禁全绿，形式化台账 FM2 和 P-38 提案已标为已验收；todo.md 里那个复选框验收线没有写权限，需要合入后补勾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m14s · 测试耗时 5m43s · Token 6.28M（in 50 / out 22.9k / think 5.2k / cache 5.99M） · $3.82 · 26 轮
- **相关产出**：提交 `9e3a38a0` · [docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/rework/byp/C01_carried_reborrow.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/rework/byp/C01_carried_reborrow.jn)（共 17 个探针文件） · [docs/tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md](../../../tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md) · [docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-04 16:32:40 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（fcef9a73，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `fcef9a73`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261204-p38-1-mut-slice-core · P-38 第 1 步：显式 []T / mut []T、双轨 Origin+Loan、同批修 mut dyn、arena active_slice_muts 与全仓迁移（关 D367/D369/D370/D371/AF1）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h58m（Agent 3h28m + 测试 29m56s）
- **累计 Token 与费用**：agy 3.59M · claude 27.19M ($11.79)
- **详细文档**：[任务日志](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md) · [交接单](../../../handoff/T-20261204-p38-1-mut-slice-core.md) · [详细流水](runs/T-20261204-p38-1-mut-slice-core.md)
- **需你留意的任务事项（共 13 项）**：
  - 运行期文件真实路径为 compiler/runtime/jrt.ts 与 compiler/runtime/arena_rt.ts，E46 对应 compiler/tests/runtime/fuzz_ops_tests.ts（已补入全部 next/04 §4.2 active_slice_muts 反向求交矩阵与 @safe p.x 非对称用例）。
  - 按第 0 步确认项 #1，经 ledger_seq 领号在 docs/ledger/formal.md 新登记 FM2（Lean 模型缺 mut []T / IsExclusiveView，归 P38-2 清零，不改 formal/ 与 formal_diff.gaps.json）。
  - 实施期 --gc-audit=stress fuzz 检出 2 条 origin/develop 基线既有缺陷（均已在 origin/develop 1:1 复现，与 P-38 根因独立），已领号登记于 docs/ledger/compiler.md：D376（Major，seed=180747001，val (c, d) = own tmp 触发 [UAF]）与 D377（Minor，seed=180747003，W0308-N16 变异 make_cb(own c) 触发 [GC_AUDIT_DANGLING_ROOT]）。
  - D371 修复精确对齐 ownership_checker.ts#ownMoves：gen.ts#isViewExprType 与 gc_roots.ts 仅对 isViewType && !needsDropType 走 rt.use；含 gc 字段的视图结构体（ViewGc）仍走 rt.take + emitClearRoot，已在 exec_tests.ts #185 --gc-audit=stress 下验证。
  - gc_typeinfo.ts canonicalGcTypeKey 对 []T 与 mut []T 共享 slice(...) 键（16B 胖指针同布局，且视图禁入 gc/heap 宿主）。
  - preflight impact_scan 检出 7 份既有 E0106-N*（N39/N40/N47/N74/N82/N83/N86）含旧 !ro/mut xs: []T 辅助噪声，已同批迁为干净 P-38 写法使 preflight impact_scan 预测外变化清零（exit 0）。
  - 非 gc 程序现在在 JsGen.generate() 中统一通过 createPredIndex(buildLowerGcInput(genFiles)) 构建与检查器同源的 PredIndex，同时继续跳过 lowerModuleGc 以保持零额外 GC 代码发射；E37 状态登记守卫与 E43 导入方向守卫均零新增违规。
  - 门禁覆盖面提醒：参考执行对 Vec 派生的切片、[]T、str、纯视图结构体做 take 不留可观察痕迹，只有 arena 守卫形态能锁住 gen.ts 的视图 own 判定；现在由 exec_tests #186（非 gc）和 #185（gc）两侧锁住，后续改动须保留这两条。
  - gen.ts 现在对所有程序都构建 PredIndex（原先只有含 gc 的程序才建），E38 耗时守卫和 E16x 六遍交叉校验均通过。
  - arena_access.ts:90 与 post_inst.ts:264 的 !mutable 属防御性改动，没有独立锁；可观察行为（E0327）已由语料锁住。
  - 依赖包里含 mut []T 字段的 struct从使用方检查时不报，直接检查依赖包报 E0203；这与基线对 Vec<[]i64> 字段的口径一致，未登记台账。
  - 相关台账 D376、D377（基线既有）与 FM2（归 P38-2）仍开放，不计入本单。
  - 台账 D367/D369/D370/D371（compiler.md）与 AF1（ai_friction.md）已追加“已验收（根本）”，P-38 卷首与提案总表已追加第 1 步“已验收”；提案总表里的批次对账表留到波次出口核对。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】提案 §7.1 要求 P38-1 期间“按 SOP 暂登 FMxx（formal_lags）”，但 formal_diff.gaps.json 是双向棘轮：没有实际向量差异的豁免条目会被 E42 直接判红，两者无法同时照做；核对时裁定为只在 docs/ledger/formal.md 登记 FMxx，不加 gaps 条目。

#### T-20261204-p38-2-jrt-oracle-and-formal · P-38 第 2 步收官：jrt 独占标签栈预言机（EXCLUSIVE_VIOLATION）、四微矩阵双轨全锁、formal E42 同步与编码知识包刷新

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h14m（Agent 2h53m + 测试 20m27s）
- **累计 Token 与费用**：agy 3.03M · claude 20.08M ($10.99)
- **详细文档**：[任务日志](../../../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md) · [交接单](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md) · [详细流水](runs/T-20261204-p38-2-jrt-oracle-and-formal.md)
- **需你留意的任务事项（共 17 项）**：
  - 新登记 2 条台账（按第 0 步核对补充）：docs/ledger/compiler.md 新登记 D378（ownership_checker.ts 的 E0106/E0202 修复建议推荐不存在的裸块 { ... }，关联 P38-Q14）；docs/ledger/spec_gap_ledger.md 新登记 G-54（P-38 §2.5 微矩阵 2 impl mut []i64 写 E0513 与 next/00 ImplDecl 文法实报 E0105 不一致，待用户裁定）。
  - docs/ledger/formal.md#fm2 已更新为“已修，待独立验收”：Lean 4 Predicates.lean 与 formal_diff.ts 已升级为 16 槽位（新增 isExclusiveView），实测 predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)，待独立验收关闭。
  - 两处 P-38 前既有运行期单测按独占语义同步调整：compiler/tests/runtime/jrt_tests.ts:8238-8246（D336 [N]T 双向同步单测将独占切片 sa 放入内层作用域后再直访宿主）与 compiler/tests/runtime/exec_tests.ts:956（S2.1 new stack 单测标注由 []i64 改为 mut []i64）。
  - compiler/src/sema/builtin_sync.ts 的 FAULT_CODE_NAME_MAP 已补入 ExclusiveViolation: "EXCLUSIVE_VIOLATION"；既有 GcCycleLeakDetected 仍不在该映射中，按核对补充未顺手扩改。
  - Fuzz --gc-audit=stress 种子 180747009 命中既有基线已登记审计缺陷 D377（W0308/W0308-N16 make_cb(own c)，0 健全性缺陷，与 P-38 无关）；已另取新种子 180747011 重跑 --gc-audit=stress 3000 轮 EXIT 0（0 健全性缺陷、0 审计缺陷、0 R5b），均已如实登记于批次 fuzz_seeds.json。
  - P-38 提案卷首、proposal/README.md 与 docs/plan/todo.md §4.2（Phase 1.1-G4a）均已更新至“自检通过，待独立验收”，留待验收线通过后收口为“已验收”并勾 [x]。
  - 新登记 2 条台账：docs/ledger/compiler.md D378（ownership_checker 修复建议推荐不存在的裸块）与 docs/ledger/spec_gap_ledger.md G-54（P-38 微矩阵 2 impl mut []i64 写 E0513 与 next/00 实报 E0105 不一致，待裁定）。
  - docs/ledger/formal.md#fm2 已修至 16 槽位（predicate 133/133, matrix 238/238, formal_lags=0），待独立验收关闭。
  - 返工轮对齐临时独占标签借用区间后，E23 差分中 1 条原因临时视图寿命过长误报 EXCLUSIVE_VIOLATION 的非内存被拒语料单元收敛回非内存归类（拒绝且违例 362→361，非内存规则拒绝 1094→1095），健全性缺陷保持 0/0。
  - 两处 P-38 前既有运行期单测按独占语义同步调整（jrt_tests.ts:8238-8246、exec_tests.ts:956）；builtin_sync.ts FAULT_CODE_NAME_MAP 基线既有缺项 GcCycleLeakDetected 按核对补充未顺手扩改。
  - Fuzz --gc-audit=stress 种子 180747009 命中既有基线已登记缺陷 D377（0 健全性缺陷）；另取新种子 180747011 重跑 3000 轮 EXIT 0（0 健全性缺陷、0 审计缺陷、0 R5b）。
  - P-38 提案卷首、proposal/README.md 与 docs/plan/todo.md §4.2 均按规程标至“自检通过，待独立验收”，待验收线收口为“已验收”并勾 [x]。
  - 写探针时再次命中已登记的基线缺陷 D373：`while f() is some(k)` 检查通过但 jrt 报 UAF，基线同样复现，与本单无关，只引用、未重复登记。
  - 撤回变异 W4（删掉 if 条件求值后的释放）后测试仍全绿：这处是兜底层，条件内部的调用、运算、下标已各自释放；以后若被当作冗余删掉，不会有测试报警。
  - todo.md §4.2 `Phase 1.1-G4a` 复选框未勾：验收线没有 docs/plan/ 写权限，需合入后或在波次出口补勾。
  - E23 的“拒绝且违例”从 362 降到 361、“非内存规则拒绝”从 1094 升到 1095：一个语料单元不再误报 EXCLUSIVE_VIOLATION，回到正常归类，健全性缺陷仍为 0/0。
  - D378（诊断文案推荐不存在的裸块）和 G-54（微矩阵 2 的 E0513 与 ImplDecl 文法不一致，待用户裁定）是本单新登记的条目，仍开放。
- **流程摩擦（供后续优化流程，共 5 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md 多处引用不存在的 docs/ledger/formal_lags.md，仓库实际路径为 docs/ledger/formal.md（含 FM2），本步已按实际路径对账并记录。
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §4 #2 要求实施方跑 regress.ts --full --with-cli，与 docs/rules/implementation_sop.md §5 禁止将实施方门禁提升到 --full/--with-cli（本单未改动例外项）冲突，已在请验收线确认项 #4 提请核对线明确实施阶段实跑档位。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求实施方跑 regress --full --with-cli，与 implementation_sop.md §5“交接单不得把实施方门禁提升到 --full / --with-cli”冲突；按 SOP 更具体条文裁断，实施线只跑全量 regress 和 --catalog（不带 --full），--full 归验收线，--with-cli 归合入前。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单仍引用已退役的 checkFaultLeaks 开关和不存在的 docs/ledger/formal_lags.md，交接单模板或起草自查没有核对引用的符号和路径是否存在；本轮在 step0_notes 里给了替代口径。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线核查要点”要求验收通过时勾选 docs/plan/todo.md §4.2 `Phase 1.1-G4a`，但编排模式下验收线的可写范围不含 docs/plan/；本轮没有改，已在报告和交接单复核结论里注明，留给合入后或波次出口处理。
<!-- ORCH:END:human_summary -->
