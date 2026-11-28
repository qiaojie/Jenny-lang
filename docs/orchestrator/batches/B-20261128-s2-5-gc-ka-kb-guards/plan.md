# 批次 `B-20261128-s2-5-gc-ka-kb-guards` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-s2-5-gc-ka-kb-guards | S2.5 gc 隐式守卫 KA / KB：保活计数、访问独占侧表、全写路径检查点、UniqueMove 元素 for 读登记、10 条守卫轨迹回放（退役 T16） | — | agy-code → claude-acceptance | 实施中 | 已验收待合入 | 等待用户合并（进度 6/7） | orch/T-20261128-s2-5-gc-ka-kb-guards | [交接单](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md) · [流水](runs/T-20261128-s2-5-gc-ka-kb-guards.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-s2-5-gc-ka-kb-guards | 【必改·规范明文】调用级守卫的获取时机改为符合 core/02 §2.1 第 2、3 条和 §4.7 借用区间表：①只读接收者、默认只读实参（含只读 self） | 中 | 已处理 | [issues/T-20261128-s2-5-gc-ka-kb-guards.md](issues/T-20261128-s2-5-gc-ka-kb-guards.md) | — |
| P02 | T-20261128-s2-5-gc-ka-kb-guards | 验收线退回（含健全性缺陷 1 个，自主返工）：D-1（健全性，必修）：gen.ts forStmt 的 gc 借用遍历分支改为按 next/03 §8.4 脱糖 | 高 | 已处理 | [issues/T-20261128-s2-5-gc-ka-kb-guards.md](issues/T-20261128-s2-5-gc-ka-kb-guards.md) | — |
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

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 `S2.5`，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 120 分钟、验收 60 分钟。`S2.4` 三单已全部合入；可与 `D301` 收口单并行。

#### 任务：`T-20261128-s2-5-gc-ka-kb-guards` —— 给经 `gc` 路径的借用加上保活和防别名改写

- **要解决什么问题？** `gc` 对象可以有多个别名。经 `gc` 路径借出一个位置后（比如 `g.child.m()`、`if g.opt != null { … }`、遍历 `g.items`），别的别名可能在借用期间把它覆写掉，旧值随即析构，借用就悬空了。`S2.4-3` 先靠 `jrt` 在事后报 UAF 兜底（临时措施 `T16`），规范要求的是事前拦住。
- **打算怎么改？** 按 next/03 §8.6 实现两种隐式守卫：`KA` 在借用期间给对象多加一次引用计数，保证它不被析构；`KB` 在对象上登记读 / 写访问，别名在借用期间写这个对象时，在写入之前报 `RUNTIME_BORROW_VIOLATION`。守卫挂在路径上最后一个 `gc` 对象上，离开借用时按逆序释放。v0.2 一律执行，不做静态省略（已拍板 W2-2）。同时回放形式化模型剩下的 10 条守卫轨迹，退役 `T16`。
- **会有什么影响？** 用户能看到的变化：借用期间经别名写同一个 `gc` 对象会报 `RUNTIME_BORROW_VIOLATION`。粒度是整个对象，所以 `if g.opt != null { g.n = 1 }` 这种“窄化后写同一对象的另一个字段”也会报，这是规范的既定口径。`library/`、`benchmarks/` 不应有变化。
- **不做什么？** 静态省略守卫（v0.3）、根枚举与四项审计（`S2.6`）、后备追踪与域结束（`S2.7`，`T17` 不动）。

#### 开跑前确认（已完成）

用户 2026-11-28 按推荐确认两项：

1. **`KB` 读计数上限**取 `u32::MAX - 1`（同普通对象通道），同批在 next/08 `BORROW_COUNT_OVERFLOW` 行补一句；
2. **守卫点位调试审计报告**不在本单做，随 `S2.6` 四项审计排期。

另外，交接单 §3 末段写了起草方对一个边界的读法：窄化栈局部 `p: gc? T` 不加守卫，只有窄化 `g.opt` 这类经 `gc` 路径到达的位置才加。`S2.4-1` 的任务日志把前者也列进去了，两处说法不一致。第 0 步会核对，规范读不出唯一答案就停下来问你。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261128-s2-5-gc-ka-kb-guards`。

#### 详细文档链接
- 交接单：[T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)
- 依据：next/03 §2.2、§4.1、§8.4、§8.6；core/05 §7、§12；[`formal/tla/README.md`](../../../../formal/tla/README.md) `GC-D5`～`GC-D10`

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-29 01:00:26 +09:00）

- **做了什么**：这一步没有写实现代码，主要把托管堆隐式守卫的整体方案、覆盖范围和边界都盘清楚了。我们把读/写借用登记、保活计数、全出口自动释放和 20 条形式化轨迹回放都收口到同一套机制里，也逐条核对了现有正例，确认织入守卫后不会误伤已有通过的用例。交接单里提到的栈局部判空与传参边界已经对照规范和现行正例核实清楚，没有遗留需要项目负责人拍板的分歧，已提交设计卡等核对线复核后开写。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m47s · 测试耗时 0s · Token 567.5k（in 475.0k / out 92.5k / think 64.5k / cache 13.17M） · 1 轮
- **相关产出**：提交 `00b3a634` · [docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md](../../../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 2：第 0 步独立核对（MINOR_FIX）（2026-11-29 01:05:34 +09:00）

- **做了什么**：实施方的整体方案没问题：守卫计数和访问登记都集中放在托管堆运行时里，释放时复用现有的作用域退出机制，没有另起一张平行表。20 条形式化轨迹怎么回放也写清楚了。主要问题只有一个：方案把"读借用"的守卫推迟到调用前、所有参数都算完时才统一挂上，但规范规定的是"每个参数算完就立刻开始借用"。照方案做，后面参数里的代码可以先把对象删掉或改掉，前面已经借出的位置就会悬空或被漏检，这是安全漏洞，必须改。另外还有三处小缺口要补：`?.` 链写法没覆盖、match 分支条件里的守卫、现有正例的影响清单漏了约 10 个文件。所以这次退回让实施方改设计卡，不需要用户拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m5s · 测试耗时 0s · Token 2.92M（in 54 / out 27.5k / think 17.9k / cache 2.76M） · $2.21 · 29 轮
- **相关产出**：[docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-11-29 01:11:02 +09:00）

- **做了什么**：已按核对线的全部 6 条修改要求和 6 条口径答复修订完第 0 步设计卡并重新提交。重点把调用期守卫改成规范要求的“求值完成立刻登记、可变借用先做只读预订、到调用入口再升级独占写”，补全了可选链的对象定位与失败关闭防线，明确了分支守卫与逻辑与链的提前登记和及时释放，并把全仓 35 个含托管堆的正例文件逐一列全核对。另外统一了兜底原语的口径，还额外补上了第 8 刀专门锁住可变预订机制的撤回变异，没有需要人工拍板的未决项。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m26s · 测试耗时 0s · Token 90.8k（in 53.0k / out 37.8k / think 11.7k / cache 2.38M） · 2 轮
- **相关产出**：提交 `faa18cd0` · [docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md](../../../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-29 01:13:03 +09:00）

- **做了什么**：实施方按上轮意见把设计卡改好了。最要紧的安全问题已经修正：守卫改成"参数一算完就挂上"，要改写的参数先占位、调用开始时再升级为独占，和规范一致。漏掉的写法也都补上了：`?.` 链、match 分支条件、现有正例清单。这次放行进入编码，只附几条小补充。其中一条需要注意：我用探针实测确认 `if g.opt?.f != null` 在静态检查里并不会把任何东西窄化，所以运行期不应该在这里挂守卫，否则分支里正常写同一对象的其他字段会被误判为冲突。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m58s · 测试耗时 0s · Token 2.03M（in 22 / out 10.2k / think 3.4k / cache 1.96M） · $1.07 · 12 轮
- **相关产出**：提交 `5c369ae8` · [docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 5：编码与自检（2026-11-29 01:56:17 +09:00）

- **做了什么**：已完成 S2.5 gc 隐式守卫 KA/KB 全量实现并退役 T16（实现提交 7be2dd26，文档与日志提交 b27ed7fe）。托管堆访问侧表与守卫原语落在 gc_rt.ts，jrt.ts 薄接线，gen.ts 经引理 W 统一 O 定位织入 7 类借用（求值即入 Read/Reserve、调用入口升级 Write、全 6 条调用路径、模式臂守卫与 && 先退守卫再走 else、可空窄化对齐 decl_check placeKey 排除 OptChainExpr、栈闭包借用捕获、for §8.4 UniqueMove 读登记）与 5 类写检查点；20/20 形式化轨迹全回放（0 跳过），regress 42/42、preflight 全绿、impact_scan 6606/6606 零意外变化、批次 fuzz 种子 343377000×3000 缺陷 0/0，导出副本 G4 与 M1～M8 8 刀独立撤回变异全部变红。状态为“自检通过，待独立验收”。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 43m11s · 测试耗时 0s · Token 832.4k（in 658.2k / out 174.2k / think 47.1k / cache 38.94M） · 3 轮
- **相关产出**：提交 `b27ed7fe` · [docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md](../../../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md) · [docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 6：主控预检与全量回归（2026-11-29 01:59:42 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-5-gc-ka-kb-guards。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m22s
- **相关产出**：提交 `f2d7ce2c`

#### 步骤 7：独立验收（REWORK）（2026-11-29 02:16:21 +09:00）

- **做了什么**：这一单给 gc 对象加了运行期借用守卫（保活计数和访问登记），整体结构合格：门禁 42/42 全过，撤回保活、撤回写检查点、撤回 guard 窄化守卫后都会变红。不过验收另写的探针查出一个内存安全问题：写成 `for x in o.child.items` 遍历，循环里经别名把 `o.child` 换掉，下一轮就访问已释放的对象。元素是整数时，改动前这段能正常跑（结果 221），所以是这次改出来的回归。另外，区间 for 循环里 `continue` 不释放守卫，循环结束后合法的写入会被误报冲突；实施方顺手修的同类问题也没有用例锁住。三处根因都清楚，属本单范围，退回实施线修复后再验。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m45s · 测试耗时 6m52s · Token 11.46M（in 132 / out 46.6k / think 17.1k / cache 11.18M） · $5.01 · 69 轮
- **相关产出**：提交 `b5783706` · [docs/tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md](../../../tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md) · [docs/tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md](../../../tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md)（共 9 个探针文件） · [docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 8：返工修改（第 1 轮）（2026-11-29 02:38:17 +09:00）

- **做了什么**：S2.5 返工轮 1 自检通过，待独立验收：已完成 D-1（gc for 按 next/03 §8.4 脱糖改为外围单求值稳定根与静态下标、每轮重走 gc 边路径重锚定 O 与容器位置并挂当轮 UniqueMove 读守卫，H14/H15 全 pass 且 s == 221）、D-2（区间 for、@safe arena 切片 for 与 forOwn 的 continue 深度统一改为 lp.outer，H01 pass）与 T-1（exec_tests 新增 #122/#123 锁定 H01/H06/H14/H15 及非位置根单求值，/tmp 导出副本 G4 通过且 M-D1 / M-D2-range / M-D2-arena / M-T1[A-4] 四刀撤回变异全红）。提交态实测：npm run typecheck 0 错误、regress.ts 42/42（E18 107 / E20 123 / E23 0/0 / E24 0/0）、--catalog 309/309 一致、验收留出探针 18/18 符合期望、批次新种子 fuzz 343377002 × 3000 缺陷 0/0（R5b 0）、patch_census R -1、tools/preflight.ts 8/8 PASS。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 21m55s · 测试耗时 0s · Token 360.3k（in 281.9k / out 78.4k / think 34.9k / cache 8.58M） · 4 轮
- **相关产出**：提交 `ec1ab21d` · [docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md](../../../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md) · [docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)

#### 步骤 9：主控预检与全量回归（2026-11-29 02:41:42 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-5-gc-ka-kb-guards。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m21s
- **相关产出**：提交 `4a624171`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-11-29 02:52:31 +09:00）

- **做了什么**：上一轮退回的三个问题这次都修好了：遍历 `o.child.items` 时，在循环里换掉 `o.child` 不会再访问已释放的内存，复制型元素的结果（221）也和改动前一致；区间 for 循环里 `continue` 也会正确释放守卫了。验收另写了 9 个新探针（调用结果作循环源、三跳路径、带标号跳转、`?` 提前退出等），结果全部正确，门禁 42/42 全过，所以给“已验收”。只有一点小提醒：实施方顺手把 `for own` 循环也改成了同样写法，但这处改动目前没有测试能区分改前改后，属于无害的一致化修改，不影响结论。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m53s · 测试耗时 6m53s · Token 4.01M（in 30 / out 18.3k / think 3.9k / cache 3.94M） · $1.56 · 16 轮
- **相关产出**：提交 `28ed2042` · [docs/tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md](../../../tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md) · [docs/tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md](../../../tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md)（共 4 个探针文件） · [docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-s2-5-gc-ka-kb-guards · S2.5 gc 隐式守卫 KA / KB：保活计数、访问独占侧表、全写路径检查点、UniqueMove 元素 for 读登记、10 条守卫轨迹回放（退役 T16）

- **结论**：独立验收与全量门禁全部通过（自动返工 1 次），分支 `orch/T-20261128-s2-5-gc-ka-kb-guards` 已推送，待合入 develop。
- **总耗时拆解**：总 2h10m（Agent 1h49m + 测试 20m28s）
- **累计 Token 与费用**：agy 1.85M · claude 20.42M ($9.85)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md) · [交接单](../../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md) · [详细流水](runs/T-20261128-s2-5-gc-ka-kb-guards.md)
- **需你留意的任务事项（共 11 项）**：
  - 用户可见整对象粒度行为（已配反例锁死）：① 经 gc 路径可空窄化后写同对象他字段（if g.opt != null { g.n = 1 }）报 RUNTIME_BORROW_VIOLATION；② 同一 gc 对象在一次调用借两字段（同绑定名 mem.swap(mut g.a, mut g.b) / f(mut g.a, g.b) 由静态 E0106 拦截，经别名 g1/g2 过检后由运行期报 RUNTIME_BORROW_VIOLATION）；③ 默认只读标量实参同样登记读守卫，别名写法 g1.set_val(g2.x) 报 RUNTIME_BORROW_VIOLATION。
  - 顺手同源修复：gen.ts 常规 forStmt 原把 lp.inner 设为 lp.outer + 1，导致循环体 continue 时 rt.unwindTo 未退出本轮 rt.enter() 作用域；本单改为 lp.outer，确保 continue 正确释放本轮绑定与 <gc for guard>。
  - next/08 BORROW_COUNT_OVERFLOW 行按用户选 A 补 next/03 §8.6 与 gc 访问侧表措辞后，diag-sync 输出幂等（registry.gen.ts 无需写入），四个 *-check 零漂移。
  - 范围边界：fuzz.ts 暂不加 gc 算子；T17 留待 S2.7 退役未动；docs_audit 失效链接 0，退出码 1 仅因基线既有 MEMORY.md §1 8.2 KB > 8.0 KB（本单未改动 MEMORY.md）。
  - D-1 行为口径：经 gc 路径的 for 遍历按 next/03 §8.4 脱糖每轮从稳定根重新走过 gc 边路径并重锚定当轮 O 与容器位置（非位置根与静态下标仅在循环外求值一次）；循环体替换上游 gc 边后，当轮 UniqueMove 旧宿主凭当轮 KA 保活至轮末析构，后续各轮遍历新容器（复制型 H15 s == 221 与基线一致）。
  - D-2 & T-1 完整收口：除区间 for 与 @safe arena 切片 for 外，同步将 forOwn 的 continue 内层深度改为 lp.outer（gen.ts 清零 outer + 1）；gc 借用 for 简单位置根免外围空作用域，确保验收变异 A-4 在单次 continue（H06 p_gcfor_continue）即变红。
  - 首轮告知项续记：用户可见整对象粒度冲突（窄化他字段、同对象多字段别名借用、默认只读标量实参）、next/08 措辞同步幂等、T17 留待 S2.7、fuzz.ts 暂未加 gc 算子。
  - for own 循环的 continue 深度一致化改动没有测试锁住：验收线把它改回去后 exec_tests 仍是 123 passed，留出探针 R07 / R09 也照样 pass；这处改动暂无可观察效果，属非阻塞提醒。
  - D-1 行为口径：经 gc 路径的 for 每轮从稳定根重读路径；循环体替换上游 gc 边后，本轮元素的旧宿主靠本轮 KA 活到本轮结束，后续各轮遍历新容器；调用结果等非位置根只求值一次并持有到循环结束。
  - 门禁覆盖面提醒：语料和 fuzz 生成器都还没有“循环体内替换上游 gc 边”的写法（fuzz 的 gc 算子已列为后续排期），这类路径目前靠 exec_tests #122 与留出探针守住。
  - 台账 T16 状态列已追加“已验收（根本，报告 2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md）”；本轮无新登记条目。
<!-- ORCH:END:human_summary -->
