# 批次 `B-20261202-builtin-prep` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-builtin-prep-1 | Builtin-Prep-1：整数位指令与安全 abs（isize.unsigned_abs -> usize、旋转 u32）、浮点 IEEE 754 数学内建（修 jrt round/min/clamp）、Vec.extend_from_slice 与 D338 内建泛型约束校验（关 BG4、BG5） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-builtin-prep-1 | [交接单](../../../handoff/T-20261202-builtin-prep-1.md) · [流水](runs/T-20261202-builtin-prep-1.md) |
| T-20261202-builtin-prep-2 | Builtin-Prep-2：字符串 UTF-8 只读字节视图 as_bytes(!ro)/from_utf8*、BI1 方案 C 下沉 9 项高频方法、char 编解码与根治 D170（含 gen.ts forStmt 与 ArenaStr.len；关 BG2、D170） | T-20261202-builtin-prep-1 | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-builtin-prep-2 | [交接单](../../../handoff/T-20261202-builtin-prep-2.md) · [流水](runs/T-20261202-builtin-prep-2.md) |
| T-20261202-builtin-prep-3 | Builtin-Prep-3（P-37 收官）：序列 swap/as_mut_slice（留观 AF1）、切片 elemFrozen 根治 D335/D337、[N]T 回写 D336、SlotBuf 已占用槽读写下标、arena 子切片与 D341 扩展 Trait 分派（关 BG1、BG3、BG6、D335～D338、D341） | T-20261202-builtin-prep-2 | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-builtin-prep-3 | [交接单](../../../handoff/T-20261202-builtin-prep-3.md) · [流水](runs/T-20261202-builtin-prep-3.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261202-builtin-prep-1 | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单编写口径与已拍板提案未核对一致：交接单 docs/handoff/T-20261202-builtin | 低 | 已处理 | [issues/T-20261202-builtin-prep-1.md](issues/T-20261202-builtin-prep-1.md) | — |
| P02 | T-20261202-builtin-prep-1 | 完成 T-20261202-builtin-prep-1 第 0 步设计卡（4f4401b2），核清全部实时触点、FC-：在 T-20261202-builti | 低 | 已处理 | [issues/T-20261202-builtin-prep-1.md](issues/T-20261202-builtin-prep-1.md) | — |
| P03 | T-20261202-builtin-prep-2 | 完成 T-20261202-builtin-prep-2 全部实现、规范与生成物同步（56 类 / 3 错误 / 50 ：Builtin-Prep-2 的全部实 | 中 | 已处理 | [issues/T-20261202-builtin-prep-2.md](issues/T-20261202-builtin-prep-2.md) | — |
| P04 | T-20261202-builtin-prep-3 | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准第 5 条要求跑 `preflight --base origin/dev | 低 | 已处理 | [issues/T-20261202-builtin-prep-3.md](issues/T-20261202-builtin-prep-3.md) | — |
| P05 | T-20261202-builtin-prep-3 | 验收线退回：在 compiler/tests/spec_corpus/E0202/ 补反例锁 retEf：单模块包装 fn first(r: []Vec<i64 | 低 | 已处理 | [issues/T-20261202-builtin-prep-3.md](issues/T-20261202-builtin-prep-3.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261202-builtin-prep-1 | 规范裁定：完成 T-20261202-builtin-prep-1 第 0 步设计卡（4f4401b2），核清全部实时触点、FC- | 已拍板 | 选 A：按推荐 | [decisions/T-20261202-builtin-prep-1_Q1.md](decisions/T-20261202-builtin-prep-1_Q1.md) |
| Q02 | T-20261202-builtin-prep-2 | 预测外影响：完成 T-20261202-builtin-prep-2 全部实现、规范与生成物同步（56 类 / 3 错误 / 50  | 已拍板 | 选 A：按推荐 | [decisions/T-20261202-builtin-prep-2_Q1.md](decisions/T-20261202-builtin-prep-2_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次包含按序串行的 3 张单（`Builtin-Prep-1` → `Builtin-Prep-2` → `Builtin-Prep-3`），完整落地已拍板的提案 **`P-37 v2`**（一次性清零内建缺口 **`BG1`～`BG6`**、编译器挂账 **`D170`**、红队新检出的 L0 健全性漏洞 **`D335`～`D338`** 及 **`P-36` `BI1` 方案 C 第一层与 `D341` 扩展分派**）。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**，每单均带第 0 步先核对实时代码与存量语料影响。

- **防撞车提醒：** 三单都会修改 `library/builtin/*.jni`、`builtins*.gen.ts` 与 `compiler/runtime/jrt.ts`。主线 `S2.7` 与 `D332` 已全部收官腾空 `jrt.ts`，只需与同样修改 `jrt.ts` 的轨 B **`B-20261201-jrt-profiler-a1`** 一前一后错峰运行即可（不与纯前端的 `B-20261202-std-prep-frontend` 冲突）。

#### 第 1 单：`T-20261202-builtin-prep-1` —— 标量位运算/浮点数学内建、`Vec.extend_from_slice` 与内建泛型约束守门（`BG4` + `BG5` + `BG6`后半 + `D338`前半）
- **做什么：** 给全体整数加上位计数（统一返 `isize`）、无符号位旋转（`u32`）与有符号安全绝对值（含 `isize.unsigned_abs -> usize`）；给 `f32`/`f64` 直接挂上 IEEE 754 数学方法并修掉 `jrt` 里预埋的 `round`/`min`/`clamp` 语义偏差；给 `Vec<T: NonView + Clone>` 加上异常安全回滚的 `extend_from_slice`，同时在检查器里补上所有内建方法的泛型约束校验（堵住非 `Clone` 类型也能调过的 `D338` 漏洞）。
- **跑完解锁：** `Orch-Std-4` Pilot 试水与标准库第 1 批（`std.cmp`、`std.math`、`std.hash`）。

#### 第 2 单：`T-20261202-builtin-prep-2` —— UTF-8 字节真值切换、方案 C 高频方法下沉与 `char` 编解码（`BG2` + `D170` + `BI1`第一层）
- **做什么：** 给 `String`/`str`/`literal` 加上带 `!ro` 只读保护的 `as_bytes -> []u8`、`from_utf8*` 及您拍板下沉的 5 个高频查询方法（`trim`/`starts_with`/`ends_with`/`contains`/`find`），给 `char` 加上 UTF-8 编解码与 4 个 `is_ascii*` 谓词；同批把 `jrt`、`arena_rt` 与 `gen.ts` `for` 循环彻底切换到 UTF-8 字节长度模型，关闭陈年挂账 `D170`。
- **跑完解锁：** 标准库 `std.str` 全部 5 个子单元、`std.path` 与 `std.codec`。

#### 第 3 单：`T-20261202-builtin-prep-3` —— 序列原地交换、切片元素级冻结漏洞收口、`SlotBuf` 原地修改与 `[]T`/`[N]T` 扩展 Trait 分派（`P-37` 全案收官）
- **做什么：**
  1. 给 `Vec`/`[]T`/`[N]T` 补齐零析构 `.swap` 与内联可写借出 `.as_mut_slice`（`.as_slice` 维持跟随宿主可变权限不打 `!ro`，为误写 `mut v.as_slice()` 加上 `AF1` 诊断提示），修好 `[N]T` 切片不回写原数组的 `D336`；
  2. 落地单点切片下标四类载体 `elemFrozen` 双向冻结法则，彻底堵死经可变切片覆写元素导致内层视图或借用悬垂的 `D335`/`D337` 漏洞；
  3. 给 `SlotBuf` 补上 `set`/`swap_slots`/`clear` 与**仅限已占用槽位**的读写下标（让 `HashMap.modify` 零搬移且抛故障不丢元素），堵上只读下标被 `mut` 借出的 `D338` 后半；
  4. 回填 `arena.jni` 子切片真值，打通 `[]T`/`[N]T` 扩展 Trait 点调用、默认方法查找与 `mod.fn` 函数值发射（`D341`）。
- **跑完解锁：** 标准库 `std.slice`、`std.rand` 与 `std.collections` 全部 7 个核心容器，`P-37` 全案收官！

#### 开跑

在与 `B-20261201-jrt-profiler-a1` 错峰的干净窗口推送基准后，运行 `node tools/orchestrator.ts run B-20261202-builtin-prep`。

#### 详细文档链接
- 交接单：[T-20261202-builtin-prep-1.md](../../../handoff/T-20261202-builtin-prep-1.md)、[T-20261202-builtin-prep-2.md](../../../handoff/T-20261202-builtin-prep-2.md)、[T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)
- 提案：[builtin_stdlib_foundation_supplement_proposal.md](../../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)（`P-37 v2`）

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261202-builtin-prep-1 · Builtin-Prep-1：整数位指令与安全 abs（isize.unsigned_abs -> usize、旋转 u32）、浮点 IEEE 754 数学内建（修 jrt round/min/clamp）、Vec.extend_from_slice 与 D338 内建泛型约束校验（关 BG4、BG5）

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-03 02:16:32 +09:00）

- **做了什么**：已完成 Builtin-Prep-1 第 0 步全部触点扫描并提交了设计卡，确认无新增平行状态表、存量语料预计零误伤，同时还顺手定位并规划根治了 32 位浮点链式调用丢精度提示、残留死分支清理和具体视图去重等关键隐患。停下来请您拍板的原因只有一处：本单交接单比您 12 月 2 日拍板的 P-37 提案多写了一个浮点 signum 方法，且规范里尚未定义它在正负零和 NaN 上的行为，按铁律不能私自删减或补增。请您在“按原提案落 29 个方法”或“补入 signum 并锁定 Rust 风格语义”中二选一，拍板后我立刻更新设计卡并送独立核对线放行开写。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m25s · 测试耗时 0s · Token 434.9k（in 376.7k / out 58.2k / think 36.2k / cache 9.80M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261202-builtin-prep-1.md](../../../log/tasks/T-20261202-builtin-prep-1.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-03 02:17:31 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-1_Q1.md](decisions/T-20261202-builtin-prep-1_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-03 02:18:52 +09:00）

- **做了什么**：已按您的 Q1 拍板结论（选 A）删去交接单中多写的 signum 笔误，将 f32 与 f64 的数学方法范围精确锁定为已拍板提案的 29 个方法，并清空了设计卡里的待用户裁定项。其余全部触点、失败关闭防线、零误伤影响面预测以及请验收线确认的三项细节都已整理完毕并提交，现正式送交独立验收线核对放行。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m18s · 测试耗时 0s · Token 35.3k（in 30.8k / out 4.5k / think 1.1k / cache 1.51M） · 2 轮
- **相关产出**：提交 `fd225172` · [docs/log/tasks/T-20261202-builtin-prep-1.md](../../../log/tasks/T-20261202-builtin-prep-1.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 02:23:26 +09:00）

- **做了什么**：这一步只审实施方的施工方案，没改任何代码。整体方向对：整数位操作、浮点数学函数、Vec 批量追加和内建泛型约束检查的落点都找全了，用户已拍板的 29 个浮点方法也按原定范围写进了方案。我实测确认了实施方提的两处交接单偏差：heap i64 本来就能克隆，所以不能拿它当“不可克隆”的反例；64 位下 usize 和 u64 互相兼容，交接单写的那个变异测试红不了，改用单元测试锁住是对的。另外发现，新检查如果对 Vec 的每次方法调用都再查一遍元素约束，会在三份已有反例语料里多报一些重复错误，和“零影响”的预测对不上。这一条和另外几个小的工程补充点已写进补充要求，放行进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m28s · 测试耗时 0s · Token 3.01M（in 68 / out 24.4k / think 13.7k / cache 2.88M） · $1.91 · 36 轮
- **相关产出**：提交 `5880209a` · [docs/handoff/T-20261202-builtin-prep-1.md](../../../handoff/T-20261202-builtin-prep-1.md)

#### 步骤 5：编码与自检（2026-12-03 03:26:21 +09:00）

- **做了什么**：已完成 Builtin-Prep-1（实施提交 1881bba2，日志与交接汇总提交 dafb1077）：为 8 种定宽整数和 isize/usize 补齐位计数、无符号 u32 旋转及有符号安全 abs（确保 isize.unsigned_abs 返回 usize）；按你拍板的 Q1=A 为 f32/f64 补齐 29 个 IEEE 754 数学方法并修正运行时 round/min/max/clamp 的边界偏差；为 Vec 新增带 Clone 约束和异常逆序回滚保护的 extend_from_slice，并在编译器统一校验内建方法的泛型约束（补上 D338 前半）。提交态全量 45 项回归、影响面比对（7380 份既有文件 0 预测外变化）、4 项撤回变异和 preflight 检查均已通过。另在批次新种子 598707000 模糊测试中发现 1 条与本单无关的基线既有缺陷（E0339-P54 的 replace(mut a)，已在 develop 基线 1:1 复现），已如实记录交验收线处理。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h2m · 测试耗时 0s · Token 609.1k（in 484.5k / out 124.6k / think 29.6k / cache 20.89M） · 3 轮
- **相关产出**：提交 `dafb1077` · [docs/log/tasks/T-20261202-builtin-prep-1.md](../../../log/tasks/T-20261202-builtin-prep-1.md) · [docs/handoff/T-20261202-builtin-prep-1.md](../../../handoff/T-20261202-builtin-prep-1.md)

#### 步骤 6：主控预检与全量回归（2026-12-03 03:31:48 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-builtin-prep-1。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m23s
- **相关产出**：提交 `9c812021`

#### 步骤 7：验收前合并基准并解冲突（2 个文件）（2026-12-03 03:34:48 +09:00）

- **做了什么**：develop 里新合入了 S2.8-1 审计单，它和本单都在同一个测试文件末尾加了测试，也都在回归目录的同几行里追加了实测记录，所以合并时冲突了。这次两边的内容都保留，没有删掉任何一方的语义。合并后我实跑了端到端测试，163 个全部通过（本单 3 个，对方 3 个）。语法、诊断、属性、内建四项一致性检查和类型检查也都通过。Q1 已拍板选 A（29 个浮点方法，不加 signum），交接单和实现里已经落实，复查 scalars.jni，signum 出现 0 次。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m56s · 测试耗时 0s · Token 662.1k（in 30 / out 7.7k / think 2.0k / cache 613.5k） · $0.60 · 16 轮
- **相关产出**：提交 `86b9ba94`

#### 步骤 8：独立验收（PASS_WITH_NOTES）（2026-12-03 03:57:15 +09:00）

- **做了什么**：这一单给整数补了位计数、循环移位和不会溢出的取绝对值，给浮点补了 29 个数学函数，修正了舍入、取最值和夹取在负零与 NaN 上的错误行为，还新增了数组批量追加。追加时元素不可复制会在编译期直接报错；复制中途出故障也能干净回滚，不泄漏、不改原数组。我自己撤掉了 5 处关键逻辑，每次都有测试变红；另外写了 37 个实现方没见过的刁钻用例，涉及跨包导入、别名、闭包、遮蔽、负零与 NaN 等，全部符合预期，所以判通过。实施方 fuzz 报的那 1 例类型缺陷，我核实是测试工具丢了包信息造成的误报，真实编译器会正确报错；已登记为 D364 留待以后修，不影响本单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m6s · 测试耗时 9m19s · Token 9.32M（in 112 / out 46.8k / think 11.4k / cache 9.11M） · $4.06 · 58 轮
- **相关产出**：提交 `8cd8833a` · [docs/tests/2026-12-02_builtin_prep_1_acceptance.md](../../../tests/2026-12-02_builtin_prep_1_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_builtin_prep_1_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-02_builtin_prep_1_probes/README.md)（共 49 个探针文件） · [docs/handoff/T-20261202-builtin-prep-1.md](../../../handoff/T-20261202-builtin-prep-1.md)

#### 步骤 9：验收前合并基准并解冲突（1 个文件）（2026-12-03 03:59:23 +09:00）

- **做了什么**：这次合并只有编译器问题台账一个文件冲突，原因是基准那边新登记了 D359～D363 五条问题，本单验收时新登记了 D364，两边都写在表尾和卡片尾。编号没有重复，所以两边内容都保留，按编号顺序排好，没有删改任何一方。基准这次只动了一个本单没碰过的代码文件。合并后语法、诊断、属性、内建四项一致性检查和类型检查都通过，参考执行测试 163 个全部通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m2s · 测试耗时 0s · Token 1.85M（in 16 / out 3.1k / think 321 / cache 1.83M） · $0.56 · 9 轮
- **相关产出**：提交 `34b5c68f`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-03 04:15:16 +09:00）

- **做了什么**：这一轮没有新的实现改动，只是上次验收通过后主干又往前走了一步，合并后要在新代码上再确认一遍。主干这次只改了一个本单没碰过的所有权检查文件；合并后全量回归、影响面扫描和模糊测试都干净。上次那 37 个刁钻用例全部照旧通过，我又撤掉两处关键逻辑，测试仍会变红，所以继续判通过。上次登记的测试工具误报 D364 还开着，不影响本单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m4s · 测试耗时 12m47s · Token 1.26M（in 10 / out 6.5k / think 609 / cache 1.23M） · $0.56 · 6 轮
- **相关产出**：提交 `03c7ffd4` · [docs/tests/2026-12-02_builtin_prep_1_acceptance_rework.md](../../../tests/2026-12-02_builtin_prep_1_acceptance_rework.md) · [docs/handoff/T-20261202-builtin-prep-1.md](../../../handoff/T-20261202-builtin-prep-1.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-03 04:15:19 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（7d058698，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `7d058698`

#### 任务 T-20261202-builtin-prep-2 · Builtin-Prep-2：字符串 UTF-8 只读字节视图 as_bytes(!ro)/from_utf8*、BI1 方案 C 下沉 9 项高频方法、char 编解码与根治 D170（含 gen.ts forStmt 与 ArenaStr.len；关 BG2、D170）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-03 04:28:56 +09:00）

- **做了什么**：这一步完成了第二片内建字符串与字符改造的开工前方案设计，还没动任何实现代码。清查现行代码时提前挖出了几处容易漏掉的暗坑：包装函数转手返回字符串字节视图可能会把只读标记洗白，循环遍历字符串在普通、区域内存和托管内存三条路径上都要一起改为按字节游标解码，而且运行期里原先预埋的查找、去空白、切分和解码逻辑都有按旧编码算长度或吞掉文件头标记的偏差。全仓库存量测试经扫描确认零冲突、没有需要等您拍板的规范争议，只有四处细节口径请验收线顺手确认，整体方案已整理进任务日志，可以放行核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m27s · 测试耗时 0s · Token 482.8k（in 412.8k / out 70.0k / think 43.0k / cache 8.52M） · 1 轮
- **相关产出**：提交 `a0985781` · [docs/log/tasks/T-20261202-builtin-prep-2.md](../../../log/tasks/T-20261202-builtin-prep-2.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 04:33:12 +09:00）

- **做了什么**：这一步只审实施方的设计方案，没有改代码。方案把字符串长度统一成 UTF-8 字节数、给 as_bytes 加只读保护、修 for 循环逐字遍历，涉及的解析器、所有权检查、代码生成和运行时触点都对得上现行代码和规范，还主动发现了一个包装函数可能把只读标记洗掉的漏洞并给出补法。实施方提的 4 个口径问题都按已拍板文本答复了，另外补了几条防误报和失败关闭的要求，所以直接放行进入编码，不需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m11s · 测试耗时 0s · Token 2.70M（in 58 / out 24.1k / think 15.2k / cache 2.57M） · $1.89 · 31 轮
- **相关产出**：提交 `e58e7e96` · [docs/handoff/T-20261202-builtin-prep-2.md](../../../handoff/T-20261202-builtin-prep-2.md)

#### 步骤 3：编码与自检（待用户裁定）（2026-12-03 05:23:57 +09:00）

- **做了什么**：字符串只读字节视图、9 项高频字符串与字符方法、UTF-8 编解码以及 D170 字节坐标统一已全部实现并通过全量回归与 3000 轮模糊测试（0 缺陷）。但在最后一步全仓影响面核对时，有 3 份老旧测试与归档文件因为新增了 trim 和 byte_at 方法而减少了“未知方法”报错（没有新增任何拒绝或接受），这 3 份文件在第 0 步没有列入预测清单。由于流程规定预测外变化需由你确认，现暂停请你确认是否将它们补进预测清单后继续送交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 50m43s · 测试耗时 0s · Token 613.0k（in 482.0k / out 130.9k / think 34.1k / cache 21.08M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261202-builtin-prep-2.md](../../../log/tasks/T-20261202-builtin-prep-2.md) · [docs/handoff/T-20261202-builtin-prep-2.md](../../../handoff/T-20261202-builtin-prep-2.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-12-03 13:41:15 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-2_Q1.md](decisions/T-20261202-builtin-prep-2_Q1.md)

#### 步骤 5：编码与自检（2026-12-03 13:43:36 +09:00）

- **做了什么**：已按用户决策 Q1 选 A 将那 3 份因新增 trim 和 byte_at 方法而减少未知方法报错的老旧测试与归档文件补入预测清单，并重新跑通了完整预检，全部检查项零告警通过。加上此前已完成的全部字符串只读字节视图、9 项高频方法、UTF-8 编解码、D170 字节坐标修复以及 45 项全量回归与 3000 轮零缺陷模糊测试，本单已自检完毕，可以送交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m18s · 测试耗时 0s · Token 271.4k（in 267.2k / out 4.2k / think 921 / cache 1.28M） · 3 轮
- **相关产出**：提交 `0a85868c` · [docs/log/tasks/T-20261202-builtin-prep-2.md](../../../log/tasks/T-20261202-builtin-prep-2.md) · [docs/handoff/T-20261202-builtin-prep-2.md](../../../handoff/T-20261202-builtin-prep-2.md)

#### 步骤 6：主控预检与全量回归（2026-12-03 13:47:45 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-builtin-prep-2。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m5s
- **相关产出**：提交 `eaa11a84`

#### 步骤 7：验收前合并基准并解冲突（1 个文件）（2026-12-03 13:50:13 +09:00）

- **做了什么**：这一步只把最新的 develop 合进本单分支，冲突只有回归目录这一个文件，原因是两边都在同几行状态记录里追加了当天的实测数字。合并时两边的记录都保留了：基准那边的历史原样不动，本单的记录放在最前面，并注明是合并前在分支上测的。合并后的总数（如语料条数、运行测试个数）没有自己改算，等主控在合并提交上重测。四项一致性检查、类型检查和几项关键测试都已通过，可以进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m25s · 测试耗时 0s · Token 616.1k（in 28 / out 6.9k / think 2.4k / cache 556.8k） · $0.67 · 15 轮
- **相关产出**：提交 `cdf898d4`

#### 步骤 8：独立验收（PASS_WITH_NOTES）（2026-12-03 14:13:16 +09:00）

- **做了什么**：这一单让字符串长度和切片统一按 UTF-8 字节计算，新增了只读字节视图 as_bytes、from_utf8 等构造方法和 9 个常用查询方法，并修好了 D170。我另写了 41 个实施方没见过的测试：试图借 encode_utf8、闭包、函数值、跨模块函数等写法改写字符串字节，全部被拦下；表情符号在四种字符串载体上的长度、切片、遍历和查找结果都正确；各种畸形 UTF-8 也都按标准拒绝。我又故意撤掉 4 处关键逻辑，其中 3 处测试立刻报错。没报错的那处是第二道兜底防线，主防线在时它本来就测不到，不影响放行，已写进告知。另外顺手发现一个与本单无关的老问题：字符字面量直接写 '🦀' 会被误判为语法错误，已登记为 D366。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m14s · 测试耗时 8m48s · Token 10.47M（in 130 / out 49.2k / think 13.0k / cache 10.24M） · $4.40 · 68 轮
- **相关产出**：提交 `8b005410` · [docs/tests/2026-12-03_builtin_prep_2_acceptance.md](../../../tests/2026-12-03_builtin_prep_2_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H01_local_encode_utf8_into_as_bytes/Tapestry.toml](../../../design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H01_local_encode_utf8_into_as_bytes/Tapestry.toml)（共 74 个探针文件） · [docs/handoff/T-20261202-builtin-prep-2.md](../../../handoff/T-20261202-builtin-prep-2.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-03 14:13:19 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（b91ce754，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b91ce754`

#### 任务 T-20261202-builtin-prep-3 · Builtin-Prep-3（P-37 收官）：序列 swap/as_mut_slice（留观 AF1）、切片 elemFrozen 根治 D335/D337、[N]T 回写 D336、SlotBuf 已占用槽读写下标、arena 子切片与 D341 扩展 Trait 分派（关 BG1、BG3、BG6、D335～D338、D341）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-03 14:31:39 +09:00）

- **做了什么**：已完成内建底座收官单的第 0 步全链路设计与风险核查，没有写实现代码，也没有需要项目负责人额外拍板的未决项。我们逐行核对了切片元素级冻结与既有可变切片正例的兼容性，确认通过令牌标记方案既能堵住全部悬垂漏洞，又不会误伤已验收的切片写入正例；同时提前扫出了数组切片回写、槽位缓冲读写下标、扩展特征分派及 17 份历史归档探针的预期变化，准备交给核对线确认 4 条工程口径后开工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m15s · 测试耗时 0s · Token 597.4k（in 509.5k / out 87.8k / think 53.5k / cache 15.47M） · 1 轮
- **相关产出**：提交 `937c9cc5` · [docs/log/tasks/T-20261202-builtin-prep-3.md](../../../log/tasks/T-20261202-builtin-prep-3.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 14:36:23 +09:00）

- **做了什么**：这一单是 P-37 的收官实现：补齐 swap、as_mut_slice 和 SlotBuf 读写下标，并根治几处切片别名导致的悬垂访问漏洞。实施方的设计方案结构完整，各环节都已覆盖，没有另起一套状态表。我用现有编译器实测确认了一件事：实施方主张把“元素冻结”从切片下标扩展到 Vec 和数组的下标，这一步是必须的，否则 `outer[0].as_slice()` 再经另一个切片覆写，在现有编译器上能过检查，运行时却出现悬垂访问。这样做的代价是：在 for 循环里经别名切片改写正在遍历的容器，即使元素是整数也会改为报错，与现在直接写容器本身就报错的规则一致。所以本单放行进入编码，补充要求写在核对备注里。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m36s · 测试耗时 0s · Token 3.59M（in 62 / out 25.7k / think 16.3k / cache 3.41M） · $2.38 · 33 轮
- **相关产出**：提交 `1ed62c9e` · [docs/handoff/T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)

#### 步骤 3：编码与自检（2026-12-03 15:43:49 +09:00）

- **做了什么**：完成 Builtin-Prep-3（P-37 收官）全量实施与自检（提交 063d740e / 12cccee5）：(1) 落地 Vec/[]T/[N]T.swap 与 Vec/[N]T.as_mut_slice、AF1 E0106 fixRecipe 及 jrt [N]T 双向回写（BG1、D336）；(2) 以零平行侧表的正交令牌标志 !ef 与 FlowImpl.retEf/destsEf 根治 D335/D337（含 FC-6 copyTempSliceIndex 与 fn[mut] checkFrozen 连带修复），100% 保活 D233 正例；(3) 落地 SlotBuf.{set,swap_slots,clear} 与已占用槽读写下标（BG3）、D338 后半 checkWritableIndexChain（FC-9 防误杀）及 arena.jni ref_ctor 专属 ret_view="none" slice_range（BG6）；(4) 打通 D341 []T/[N]T（含 const N）扩展 Trait 全链路、BUILTIN_HOSTS 未覆写默认方法（P4b）与非泛型/泛型 mod.fn 函数值发射；(5) 同步核心规范卷、P-37 提案与台账状态、regression_catalog、批次 fuzz 种子 598707005 与 42 条新增语料。G4 导出副本 regress 45/45、--catalog 310/310、tsc 0 错、impact_scan 0 预测外变化、双档 fuzz(598707005) 0/0 缺陷、M1～M5 撤回变异 5/5 变红、preflight 全部通过（exit 0）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h7m · 测试耗时 0s · Token 1.73M（in 1.49M / out 235.8k / think 63.6k / cache 55.98M） · 2 轮
- **相关产出**：提交 `12cccee5` · [docs/log/tasks/T-20261202-builtin-prep-3.md](../../../log/tasks/T-20261202-builtin-prep-3.md) · [docs/handoff/T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)

#### 步骤 4：主控预检与全量回归（2026-12-03 15:48:00 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-builtin-prep-3。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m6s
- **相关产出**：提交 `ff65d7ef`

#### 步骤 5：独立验收（REWORK）（2026-12-03 16:11:46 +09:00）

- **做了什么**：这一单补齐了切片 swap/as_mut_slice、元素借用期间禁止经别名切片覆写（D335/D337）、定长数组切片回写、SlotBuf 槽位读写下标和切片扩展 Trait 分派，71 个独立构造的探针结果都对，门禁也全部通过。但我把“元素冻结跨函数传递”这段逻辑删掉以后，整个回归仍然全绿，说明这条新写进规范的规则没有任何用例守着，以后被改坏也不会有人发现，所以退回让实施线补 3～4 条用例，工作量很小。另外查出两个以前就有、和本单无关的问题，已登记：D367 是严重的内存安全漏洞（同一个 Vec 的只读切片和可写切片一起传进同一个函数，可能读到已释放内存），需要您定调用点规则；D368 是自定义下标类型上的 `s[0] += 2` 实际不生效。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m17s · 测试耗时 5m26s · Token 16.69M（in 176 / out 79.1k / think 23.6k / cache 16.33M） · $7.07 · 91 轮
- **相关产出**：提交 `fe1c8fc5` · [docs/tests/2026-12-03_builtin_prep_3_acceptance.md](../../../tests/2026-12-03_builtin_prep_3_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H01_match_arm_borrow.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H01_match_arm_borrow.jn)（共 68 个探针文件） · [docs/handoff/T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-03 16:22:08 +09:00）

- **做了什么**：本轮按验收线返工清单补齐了跨函数元素冻结传播的 4 组常驻回归语料（单模块返回、跨模块返回、mut 出参去向以及只读切片返回元素视图的正例），未改动编译器实现代码。我们在独立导出副本上重新做了两刀撤回变异，撤回两条跨调用传播边都会精准让对应新语料报错变红，同时补正了任务日志与台账的跨函数覆盖表述。全套导出副本回归 45/45、清单覆盖校验与 preflight 门禁已全部通过，可以进入复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m19s · 测试耗时 0s · Token 135.9k（in 113.9k / out 22.1k / think 6.4k / cache 6.00M） · 3 轮
- **相关产出**：提交 `9fe2039a` · [docs/log/tasks/T-20261202-builtin-prep-3.md](../../../log/tasks/T-20261202-builtin-prep-3.md) · [docs/handoff/T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)

#### 步骤 7：主控预检与全量回归（2026-12-03 16:26:16 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-builtin-prep-3。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m4s
- **相关产出**：提交 `d2146618`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-12-03 16:33:54 +09:00）

- **做了什么**：上一轮退回，是因为“元素被借用的状态要跟着函数返回值和输出参数一起传出去”这条规则，没有任何测试守着。这次实施线补了 4 条测试，编译器代码一行没改。我把这段逻辑分别删掉试过，新测试都能马上报错，说明确实守住了；首轮写的 71 个独立探针重跑也全部通过，所以这单通过，P-37 提案和相关台账都已标为“已验收”。另外提醒：上轮登记的 D367 仍然开放，它是个严重的内存安全漏洞，起因是同一个 Vec 的只读切片和可写切片一起传进同一个函数，需要您定一下调用点规则再排期。D368（自定义下标上的 `+=` 不生效）也还开放。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m11s · 测试耗时 5m24s · Token 4.02M（in 26 / out 10.6k / think 1.3k / cache 3.97M） · $1.40 · 14 轮
- **相关产出**：提交 `f046c305` · [docs/tests/2026-12-03_builtin_prep_3_acceptance_rework.md](../../../tests/2026-12-03_builtin_prep_3_acceptance_rework.md) · [docs/handoff/T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-03 16:33:56 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（c30b331a，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `c30b331a`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261202-builtin-prep-1 · Builtin-Prep-1：整数位指令与安全 abs（isize.unsigned_abs -> usize、旋转 u32）、浮点 IEEE 754 数学内建（修 jrt round/min/clamp）、Vec.extend_from_slice 与 D338 内建泛型约束校验（关 BG4、BG5）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h11m（Agent 1h44m + 测试 27m29s）
- **累计 Token 与费用**：agy 1.08M · claude 16.10M ($7.69)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-builtin-prep-1.md) · [交接单](../../../handoff/T-20261202-builtin-prep-1.md) · [详细流水](runs/T-20261202-builtin-prep-1.md)
- **需你留意的任务事项（共 17 项）**：
  - 批次新种子 598707000 × 3000 次 fuzz 检出 1 例基线既有类型缺陷（种子 E0339/E0339-P54 经「删除实参」变异为 val prev: i64 = replace(mut a)，报 jrt：undefined 不能定型为 i64）：已在 git archive develop 导出副本按 checkerVerdict → load → drive 1:1 复现（DEVELOP checkerVerdict: accepted []，DEVELOP drive: illtyped），成因是 fuzz.ts withMain 剥离磁盘路径后 std.mem 未装载、gen.ts 仍将裸 replace 降级为 rt.memReplace，与本单根因独立且不在本单范围，已记入任务日志告知节供验收线按既有口径处理（不计入本单 soundness_defects）。
  - 同源连带修复 compiler/src/backend/js/gen.ts:5520（this.scalarOf(this.tyOf(c.target)) ?? this.exprScalar(c.target)），保障链式/字段/下标/返回 f32 接收者透传 scalarHint = "f32"（不丢失 Math.fround 窄化与 f32.clamp 前置宿主）。
  - 按交接单 §0 授权清理 compiler/runtime/gc_rt.ts 中 4 处已从前端移除的 VecDeque/HashMap/LruCache 白盒死分支，并在 jrt_tests.ts #138 锁定 ALLOWED_WHITEBOX_CONTAINERS 闭集拒绝。
  - 第 0 步核对补充 #7 自别名探针实测记录：静态写法 v.extend_from_slice(v.as_slice()) 在现行借用规则下报 E0106_READONLY_PARAM_MUTATION（未新增语义）；jrt 底层直接自别名扩展在 jrt_tests.ts #138 验证长度翻倍、元素值精确且 0 泄漏。
  - 业务裁定补记（Q1 = A）：f32/f64 按 P-37 v2 §3.5 落实 29 个数学方法、不新增 signum；BG4/BG5 状态已置“已修，待验收线关闭”，BG6 与 D338 已追加推进轨迹并保持开放待 Builtin-Prep-3 收口。
  - 回归目录 E23（ref_exec）和 E24（fuzz）这次同时保留了本单和 S2.8-1 各自在合并前测的数字，本单那条已标为“合入 develop 前的任务分支实测”；合并后的数字要等主控实测后，在正式验收里回填。
  - 回归目录 E20 补了一条合并后实测：exec_tests 163 通过（本单 #158～#160 在前，S2.8-1 挂在末尾的 s2_8_bypass_tests 3 组为 #161～#163）。
  - E16（spec_corpus 2901 条）、E14（K0 75 条）、E15（spec_audit 222 条）分别取自单边改动，两单合并后的实际计数还没有复测。
  - 新登记 D364（基线既有、范围外，不计入本单健全性缺陷）：fuzz 包装丢了包上下文，`std.mem` 导入被当作未装载外部导入放行，删实参变异 `replace(mut a)` 被误报为类型缺陷；真实 `jenny check` 在基线和待验侧都报 E0346，与 D253、D270 同族。
  - regression_catalog.md 的 E23、E24 目前并列着两单各自合并前的数字。合并后主控实测为：E23 干净 608、拒绝且违例 283；E24 接受 120、拒绝 577。规范目录不在验收线可写范围内，需在后续任务或波次出口回填。
  - BG6 后半与 D338 前半已追加“已验收”，两条仍开放：分别等 Builtin-Prep-3 的 arena slice_range 和可变下标校验收口。P-37 全案状态按交接单留到第 3 单翻转，本单未改提案状态。
  - 自别名写法 `v.extend_from_slice(v.as_slice())` 在现行借用规则下被静态拒绝（E0106），属保守拒绝；如果以后希望放行，需要单独提出。
  - checkBuiltinSigBounds 在找不到方法层类型形参时，按约束表的键顺序取类型实参。现有带约束的内建签名都只有单个 T，结果正确；以后出现多个带约束的类型形参时需要复核。
  - 位计数方法的返回类型从 i64 改为 isize：64 位下两者互相兼容，impact_scan 0 变化；32 位目标落地时需要关注。
  - D364 仍开放：fuzz 包装丢了包上下文，导致 std.mem 删实参变异被误报为类型缺陷；属基线既有、范围外，本轮主控种子未命中。
  - BG6 后半与 D338 前半已追加复核记录，两条仍开放，等 Builtin-Prep-3 收口；P-37 全案状态按交接单留到第 3 单翻转。
  - 回归目录 E23、E24 仍并列着各单合并前的数字，需在后续任务或波次出口更新为最新实测：E23 接受且干净 616，E24 接受 89。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单编写口径与已拍板提案未核对一致：交接单 docs/handoff/T-20261202-builtin-prep-1.md 在转述 P-37 v2 时出现 3 处文本漂移（多写出未拍板的 signum 触发停单、将已有 Clone 实现的 heap i64 误举为非 Clone 反例、写了非 Jenny 语法的 (-5isize) 且未计入 64 位 usize/u64 透明等价对 M4 断言的影响），已将 signum 冲突升报待用户裁定并在请验收线确认项写明其余两处实测依据。

#### T-20261202-builtin-prep-2 · Builtin-Prep-2：字符串 UTF-8 只读字节视图 as_bytes(!ro)/from_utf8*、BI1 方案 C 下沉 9 项高频方法、char 编解码与根治 D170（含 gen.ts forStmt 与 ArenaStr.len；关 BG2、D170）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h40m（Agent 1h27m + 测试 12m53s）
- **累计 Token 与费用**：agy 1.37M · claude 13.79M ($6.96)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-builtin-prep-2.md) · [交接单](../../../handoff/T-20261202-builtin-prep-2.md) · [详细流水](runs/T-20261202-builtin-prep-2.md)
- **需你留意的任务事项（共 12 项）**：
  - 按用户决策 Q1 选 A，已将 3 处因新增 str.trim/str.byte_at 导致的纯 otherChange（docs/design/archive/v0.2-acceptance-probes/2026-11-10_s2_1b_stage_recheck_probes/extra/unk_u8.jn、library/archive/v2.0_std/str/str_view.jn、library/archive/v2.0_std/time/clock.jn；新增拒绝 0、新增接受 0）补入 impact-predict 并经 preflight 验证 0 预测外变化；benchmarks/stage4_native/B23_arena_json_tokenizer/arena_json_tokenizer.jn 实测 0 差异。
  - 按 SOP §4.3 与核对补充纳入 3 项同触点连带根本修复：① ownership_checker.ts FlowImpl.retRo/destsRo 同步修复既有 S4 wrapper 漏报（E0106-N81 基线 0 诊断 -> E0106）；② jrt.ts 清理未声明死分支 parse_int/parse_float；③ gen.ts unquote 由 JSON.parse 改为对齐 lexer.ts ESCAPE_MAP + \\u{...} 的手写解码（修复 \\0/\\'/\\u{...} 字符与字符串字面量解码错误）。
  - 范围外既有问题告知：compiler/src/frontend/lexer.ts:386-412 scanChar() 按 UTF-16 码元计数，导致非 BMP 裸字符字面量 '🦀' 误报 E0105（实得 2 个），而转义写法 '\\u{1F980}' 正常；因 lexer.ts 不在本单触点未扩改，exec_tests 使用 '\\u{1F980}' 实测 4 字节标量，建议后续单列词法清债。
  - char.encode_utf8 端到端单测按定界以 Vec<u8>.as_slice() 与 new stack [N]u8 作可变切片载体，[N]u8 切片写回缺陷 D336 仍留第 3 单 Builtin-Prep-3 修复。
  - regression_catalog.md 的 E16、E20、E23、E24 行，本单记录的仍是合入前的分支数字（如 E16 为 2949 条，E20 为 165 通过）。合并后的真实数字应约为两边之和，需在正式验收时按合并提交上的实测改写这几行。
  - Q1 决策（选 A，把 3 处 otherChange 补进 impact-predict 清单）已由实施方在 0a85868c 落地，本合并步没有再改它。
  - 新登记 D366（🟡 Minor，开放）：非 BMP 裸字符字面量 '🦀' 被 lexer.ts scanChar 按 UTF-16 码元计数，误报 E0105；基线 f9d426f6 同样复现，与本单根因无关，不计入 soundness_defects。
  - 撤回变异 V2：去掉 checkOriginWritable 的“字符串根类型恒不可写”兜底后，测试全绿；这一层是 !ro 主防线之外的纵深兜底，没有独立锁定用例，日后被误删时现有测试发现不了。
  - jrt.ts 里 StrError 的变体名已从 BUILTIN_ERRORS_ALL 派生，但 4 条 declared_message 文案仍是手抄（与 ArenaError 做法一致）；string.jni 改文案时需同步改 jrt.ts 和 jrt_tests #139。
  - regression_catalog.md 里本单 E16、E20、E23、E24 条目仍是合并前的分支数字（2949/165/618/103），合并后实测为 2954/175/619/117；验收线不能写规范目录，留给后续收口或波次出口时刷新。
  - exec_tests #162 中 `if x is some(v) { assert }` 的写法在 from_u32 意外返回 null 时会静默通过；验收探针 R01·char_edges 已用标记位补了一格同类断言。
  - BI1 只追加了“第一层 9 项已验收”，整条仍开放；P-37 / P-36 提案状态按交接单留给第 3 单翻转，本单未改。

#### T-20261202-builtin-prep-3 · Builtin-Prep-3（P-37 收官）：序列 swap/as_mut_slice（留观 AF1）、切片 elemFrozen 根治 D335/D337、[N]T 回写 D336、SlotBuf 已占用槽读写下标、arena 子切片与 D341 扩展 Trait 分派（关 BG1、BG3、BG6、D335～D338、D341）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h20m（Agent 2h1m + 测试 19m）
- **累计 Token 与费用**：agy 2.46M · claude 24.30M ($10.85)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-builtin-prep-3.md) · [交接单](../../../handoff/T-20261202-builtin-prep-3.md) · [详细流水](runs/T-20261202-builtin-prep-3.md)
- **需你留意的任务事项（共 12 项）**：
  - 全仓 impact_scan 实测 expected_new_reject 9/9 与 expected_new_accept 5/5 与第 0 步完全一致，另在 other_change 检出 4 份原本即含错误的历史只读探针/v2.0 归档文件（widen_closure.jn、b13_closure_mut_capture.jn、u19_trait_default_self.jn、library/archive/v2.0_std/slice/sort.jn），均精确对应本单设计卡项，已透明补列至 impact-predict expected_other_change；library/builtin、library/std、benchmarks 与存量 spec_corpus 为 0 预测外变化。
  - 按核对补充 #2c：因 for 元素借用统一对源根打 !ef（core/02 §4.4 & core/03 §3.2），var s = v.as_slice(); for x in v { s[0] = x }（含 i64 元素）现统一报 E0202，已固化为 E0202-N128.jn 与 exec_tests #180，全仓活跃代码与存量语料 0 新增拒绝。
  - 按核对补充 #8：.jnsum（flow_summary.ts）目前不序列化 FlowImpl 的 ro/ef 标记，且当前无消费方，未来接通跨包 .jnsum 消费时须补齐序列化。
  - 纳入两项满足 SOP §4.3 门槛的同触点连带修复（均为根本解决）：decl_check/{check,post_inst,unprovable}.ts 支持泛型 mod.fn 作函数值（next/01 §3.4）；ownership_checker.ts fn[mut] 捕获补 checkFrozen（core/02 §4.6）。
  - AF1 保持观察中（已落地 as_mut_slice 与 E0106 fixRecipe，待 Orch-Std-4/Wave 1A 遥测复盘）；BI1 保持开放（待 Wave 1A 落地扩展 Trait）；D351 不在本单交接范围内保持开放。
  - 首轮任务日志 FC-4 与 D335 台账轨迹中“跨函数覆盖”表述已按实补正（D335 仅追加返工更正子项，不改既有轨迹），现由 E0202-N132/N133/N134、E0207-P37 及撤回变异 M6(V2)/M7(V2b) 锁死。
  - 基线既有缺陷 D367、D368 与 D351 均不在本单返工范围内，保持开放留待后续单。
  - D367（🔴 Major，基线既有，仍开放）：同源只读切片与 mut 切片作两个形参传入同一调用可致 [STALE_REF]，需用户裁定调用点规则（与 D233 Q1=A 多切片口径相关）后排期，不计本单。
  - D368（🟡 Minor，基线既有，仍开放）：用户下标算符宿主上复合赋值 s[i] op= v 运行期不回写。
  - 台账 D351 的排期写的是随 Builtin-Prep-3，但本单交接单没有点名，实施方也未处理，仍开放，需要重新排期。
  - 本单让“从只读切片形参返回 r[0].as_slice()”这种写法由基线误拒 E0207 变为合法，已由 E0207-P37 锁住；surface/03 里 SlotBuf 迭代那一句已改为与 P-23 既有裁定一致。
  - 按交接单要求，AF1 维持“观察中”、BI1 维持开放，本轮都没有改状态。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准第 5 条要求跑 `preflight --base origin/develop`，但编排提示词写的对照基准和 acceptance_sop §2.3 用的都是 `--base develop`，口径不一致；核对线未改动，交实施方按编排器实际基准执行。
<!-- ORCH:END:human_summary -->
