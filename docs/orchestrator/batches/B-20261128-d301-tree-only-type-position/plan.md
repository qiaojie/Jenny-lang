# 批次 `B-20261128-d301-tree-only-type-position` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-d301-tree-only-type-position | D301 收口：句柄载荷与 gc 对象的 TreeOnly 按类型位置统一报 E0335，ThreadLocal<T> 具体类型位置补报 E0713 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261128-d301-tree-only-type-position | [交接单](../../../handoff/T-20261128-d301-tree-only-type-position.md) · [流水](runs/T-20261128-d301-tree-only-type-position.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-d301-tree-only-type-position | 第 0 步核对补充第 6 条（未传 --allow-vnext 时不叠报 E0713）与基线行为及 run_tests.：第 0 步核对补充（交接单 L122） | 低 | 已处理 | [issues/T-20261128-d301-tree-only-type-position.md](issues/T-20261128-d301-tree-only-type-position.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261128-d301-tree-only-type-position | 规范裁定：第 0 步核对补充第 6 条（未传 --allow-vnext 时不叠报 E0713）与基线行为及 run_tests. | 已拍板 | 选 A：不按 allowVnext 抑制 E0713 | [decisions/T-20261128-d301-tree-only-type-position_Q1.md](decisions/T-20261128-d301-tree-only-type-position_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 `D301` 收口小单，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。前置 `S2.4-1`、`S2.4-2` 已合入；可与 `S2.5` 并行。

#### 任务：`T-20261128-d301-tree-only-type-position` —— 落地你 2026-11-28 对 `D301` 的裁定

- **要解决什么问题？** 含 guard（`TreeOnly`）的类型不能放进句柄或 `gc` 对象。现在编译器只在 `new handle` / `new gc` 构造点拦，写在字段、形参、返回、局部、类型实参、别名里都不报；泛型实例化后却会报。两边口径相反。`ThreadLocal<handle S>` 写在具体结构体字段里也漏报 `E0713`。起草时在 `develop` 上实测了 16 种写法，确认现象属实。
- **打算怎么改？** 按裁定 A，`handle T` / `handle(own) T` / `gc T` 出现在任何类型位置都检查 `TreeOnly`，报 `E0335`，与泛型实例化后共用同一个判定入口；`ThreadLocal<T>` 具体位置补报 `E0713`。规范只改措辞：next/05 §5.3 括注、next/08 `E0335` 行。依赖旧口径的 4 条夹具（`E0106-N63`、`E0227-N35`～`N37`）改写，尽量保住原来要测的规则。
- **会有什么影响？** 只多报错、不放宽；受影响的语料以 `impact_scan` 实测为准。不碰运行时。
- **不做什么？** 其他非树宿主（`shared`、`@tls static`、通道）、擦除点规则、谓词定义本身。

#### 开跑前确认（已完成）

用户 2026-11-28 按推荐确认：**`gc(weak) T` 同判 `E0335`**（弱引用只能由 `gc G` 派生，而 `gc G` 本身造不出来）。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261128-d301-tree-only-type-position`。

#### 详细文档链接
- 交接单：[T-20261128-d301-tree-only-type-position.md](../../../handoff/T-20261128-d301-tree-only-type-position.md)
- 裁定单：[2026-11-28_d301_tree_only_host_ruling.md](../../../plan/archive/2026-11-28_d301_tree_only_host_ruling.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 23:48:49 +09:00）

- **做了什么**：第 0 步设计已就绪：把句柄与托管堆对象的 TreeOnly 检查，以及 ThreadLocal 的域绑定检查，都收口到类型检查的唯一入口，与泛型实例化共用同一判定并去掉 static 上的重复分支。已在导出副本原型上跑完 6538 个文件的全仓影响面对比，标准库与基准零受影响，唯一的 1 个新增拒绝是此前锁定旧行为的历史探针，另 4 条受影响的既有语料已实测验证改写方案能完整保住原测试目标。本单无新增待用户裁定项，请进入第 0 步核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m38s · 测试耗时 0s · Token 418.5k（in 335.8k / out 82.8k / think 47.9k / cache 8.71M） · 1 轮
- **相关产出**：提交 `34a3df1e` · [docs/log/tasks/T-20261128-d301-tree-only-type-position.md](../../../log/tasks/T-20261128-d301-tree-only-type-position.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 23:50:09 +09:00）

- **做了什么**：这一步只审实施方的改造方案，还没写正式代码。方案是：编译器在每个写出类型的地方，只要看到 handle、gc 或 gc(weak) 里装着含 guard 的类型就报 E0335；ThreadLocal 装着域绑定类型就报 E0713。具体类型和泛型展开后的类型走同一个判定函数，原来 static 声明上单独的那份 ThreadLocal 检查也合并掉了，不会留下两套口径。预测影响面只涉及语料和历史探针，标准库和基准没有变化。我补了几条工程要求：保住构造点检查的隔离用例、加两刀撤回变异、用声明身份识别内建 ThreadLocal 等，然后放行进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 1m16s · 测试耗时 0s · Token 528.1k（in 18 / out 6.7k / think 3.2k / cache 450.9k） · $0.79 · 10 轮
- **相关产出**：提交 `7316a7ee` · [docs/handoff/T-20261128-d301-tree-only-type-position.md](../../../handoff/T-20261128-d301-tree-only-type-position.md)

#### 步骤 3：编码与自检（待用户裁定）（2026-11-28 23:52:52 +09:00）

- **做了什么**：动手写代码前核对第 0 步核对补充时，发现第 6 条要求“不加 --allow-vnext 时写 ThreadLocal<handle S> 只报 E0109、不叠报 E0713”与现行编译器基线冲突：现在默认模式下无论是 static 还是泛型实例化，都会同时报 E0109 和 E0713，而且现有回归单元测试也专门在默认模式下断言会报出 E0713。按交接单规定，核对补充若与基线行为冲突不得自行改动，先停下请您拍板：选 A 保持现有基线不变（推荐，零破坏），还是选 B 改成默认模式下抑制 E0713 并顺带更新旧单测和影响面预测。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m42s · 测试耗时 0s · Token 41.1k（in 29.4k / out 11.7k / think 9.0k / cache 2.31M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261128-d301-tree-only-type-position.md](../../../log/tasks/T-20261128-d301-tree-only-type-position.md) · [docs/handoff/T-20261128-d301-tree-only-type-position.md](../../../handoff/T-20261128-d301-tree-only-type-position.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-11-28 23:54:53 +09:00）

- **做了什么**：用户拍板选择 A（resume）：不按 allowVnext 抑制 E0713。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/decisions/T-20261128-d301-tree-only-type-position_Q1.md](decisions/T-20261128-d301-tree-only-type-position_Q1.md)

#### 步骤 5：编码与自检（2026-11-29 00:13:24 +09:00）

- **做了什么**：D301 收口已全部完成并自检通过：句柄与托管堆对象（含可空和弱引用）的 TreeOnly 检查，以及 ThreadLocal 的域绑定检查，都已收口到类型检查的唯一入口并与泛型实例化共用同一判定，同时去掉了 static 上的重复分支并按 Q1 选 A 保持门禁口径。规范两处措辞已同步，新增 30 条独立语料并改写了 4 条受影响的旧夹具保住原测试目标。导出副本上全量回归 42/42 全过、形式化差分 198/198、6 刀撤回变异全红、新种子 3000 轮随机测试零健全性缺陷，全仓 6534 文件影响面比对 100% 落在预测清单内，可以进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m29s · 测试耗时 0s · Token 275.9k（in 222.0k / out 53.9k / think 13.7k / cache 22.65M） · 3 轮
- **相关产出**：提交 `cc6d36ae` · [docs/log/tasks/T-20261128-d301-tree-only-type-position.md](../../../log/tasks/T-20261128-d301-tree-only-type-position.md) · [docs/handoff/T-20261128-d301-tree-only-type-position.md](../../../handoff/T-20261128-d301-tree-only-type-position.md)

#### 步骤 6：主控预检与全量回归（2026-11-29 00:16:48 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-d301-tree-only-type-position。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m21s
- **相关产出**：提交 `fb1a26dd`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-11-29 00:27:29 +09:00）

- **做了什么**：这一单把“含借用守卫的类型不能放进句柄或 gc 对象”从只在 new 构造点查，改成在字段、参数、返回值、局部变量、类型实参和别名等所有写出类型的地方都查；ThreadLocal 装域绑定值的漏报也一起补上了。我另写了 20 来个探针，覆盖本地、跨模块导入、模块限定、同名异源和蓝图/实现配对文件，结果都符合预期。我还把关键检查逐个撤掉做了 8 次实验，每次都有用例变红，说明测试能锁住改动。门禁全绿，没有发现健全性问题，所以判为通过。只有一个小提醒：同一行里有两处不同的违例时只报一条，程序照样会被拒绝。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 3m49s · 测试耗时 6m49s · Token 2.59M（in 52 / out 21.6k / think 4.3k / cache 2.44M） · $1.97 · 28 轮
- **相关产出**：提交 `e0a348b2` · [docs/tests/2026-11-28_d301_tree_only_type_position_acceptance.md](../../../tests/2026-11-28_d301_tree_only_type_position_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/README.md)（共 26 个探针文件） · [docs/handoff/T-20261128-d301-tree-only-type-position.md](../../../handoff/T-20261128-d301-tree-only-type-position.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-d301-tree-only-type-position · D301 收口：句柄载荷与 gc 对象的 TreeOnly 按类型位置统一报 E0335，ThreadLocal<T> 具体类型位置补报 E0713

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 53m4s（Agent 42m54s + 测试 10m10s）
- **累计 Token 与费用**：agy 735.6k · claude 3.12M ($2.76)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-d301-tree-only-type-position.md) · [交接单](../../../handoff/T-20261128-d301-tree-only-type-position.md) · [详细流水](runs/T-20261128-d301-tree-only-type-position.md)
- **需你留意的任务事项（共 8 项）**：
  - 用户决策 Q1 选 A 已落盘：不按 allowVnext 抑制 E0713，新增 E0713 反例均带 vnext 标记并补 E0109-N17 验证非 DomainBound 的 ThreadLocal<i64> 仅报 E0109。
  - D301 裁定 A 后 h.get_mut()?.rd.bump() 在良型程序中不可达，E0106-N63 已改写为经 borrow(mut) Holder 投影保住原规则检验，ownership_checker 中的只读 guard 投影检查转为纵深防御保留。
  - 既有 E0335-N19 因返回类型行也会报 E0335 而不再单独隔离泛型 new gc 构造点分支，本单已补 E0335-N36 独立锁死该分支（撤回变异红 1 条）。
  - 跨模块非泛型非法别名在单文件检查下基线对 arena 等其他谓词亦不跨文件补报，属不同根因，本单仅在 D301 范围内对 E0335/E0713 展开补查。
  - 构造点同行去重会吞掉同一行里另一处不同的 E0335 违例（探针 a10 只报 1 条）；程序仍被拒，不影响健全性，沿用 arena 的 dedupSameLine 口径，未另登台账。
  - ownership_checker.ts:3572/3587 经 handle 投影穿过只读 guard 的分支在 D301 后只剩防御作用，E0106-N63 已改写为不经句柄的写法，这两处分支没有正向用例覆盖。
  - next/05 §5.3 实现归属段删去了 @tls static“含 guard 的载荷先被 E0713 拦下”这句旧括注；按 D245 ② B2 这句话本来就已过时，属于按现状刷新，不改语义。
  - 用户决策 Q1 选 A 已落实：不加 --allow-vnext 时 ThreadLocal<DomainBound> 仍同时报 E0109 和 E0713，与基线一致。
<!-- ORCH:END:human_summary -->
