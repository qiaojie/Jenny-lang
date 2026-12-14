# 批次 `B-20261127-s2-4-0-gc-spec` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-s2-4-0-gc-spec | S2.4-0 GC 规范与真值源前置：落实 Wave 2 排雷两批拍板（W2-1～W2-11、Q1～Q6/Q10/Q11）与 P-04 第 1 步落卷，gc 内建登记与新诊断登记，runtime/04 同步（关 G-42；不放开门禁） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261127-s2-4-0-gc-spec | [交接单](../../../handoff/T-20261127-s2-4-0-gc-spec.md) · [流水](runs/T-20261127-s2-4-0-gc-spec.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261127-s2-4-0-gc-spec | 【流程摩擦·claude-acceptance·独立验收与对齐基准】生成文件里残留的冲突标记会让 *-sync 读不了 TS 源码，报 ERR_INVALID_ | 低 | 已处理 | [issues/T-20261127-s2-4-0-gc-spec.md](issues/T-20261127-s2-4-0-gc-spec.md) | — |
| P02 | T-20261127-s2-4-0-gc-spec | 【流程摩擦·claude-acceptance·独立验收与对齐基准】tools/ 目录没有挂 node_modules，npx tsc 在那里跑不起来，没能在提 | 低 | 已处理 | [issues/T-20261127-s2-4-0-gc-spec.md](issues/T-20261127-s2-4-0-gc-spec.md) | — |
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

本批次是 Wave 2（单线程 GC，`S2.4`～`S2.7`）开工前的**规范与真值源前置**，一单，照 `S2.3-0` 的做法：只改规范和内建登记，不放开 `gc` 门禁、不写编译器检查和运行时。依据是 [GC 现状与开工前排雷](../../../plan/archive/2026-11-26_wave2_gc_readiness.md) 里你 2026-11-27 拍板的两批结论（§6、§9.2）和 P-04 `rc_only` 提案的拍板（附录 C）。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 120 分钟、验收 60 分钟。可以现在就跑，和 `P-29` / `G-41` 并行。

#### 任务：`T-20261127-s2-4-0-gc-spec` —— 把已拍板的 GC 规则写进规范卷

- **要解决什么问题？** GC 的大框架早定了，但很多细节只在排雷文档和提案里，规范卷没写，有的还互相矛盾：只读绑定的 `gc` 能不能改对象、`*g` 怎么用、`gc` 能不能比较相等、弱引用能不能为空、`new gc fn` 怎么写捕获、v0.2 什么时候算“域结束”……另外 `gc` 根本没登记进内建真值源，P-04 的 `[build]` 配置和 3 个新诊断也没登记，运行期草案 runtime/04 还把两种守卫的职责写反了。S2.4 写编译器时需要一份确定的规范。
- **打算怎么改？**
  - 内建真值源登记 `gc T` / `gc(weak) T` 和 `weak` / `upgrade` / `is_alive` 等方法；`FaultCode` 加 `GcCycleLeakDetected`；next/08 登记 4 个新诊断（`forbid` 档禁用、强环警告、`gc(weak)?` 冗余可空、调试期环泄漏事件），并补既有码的触发说明。
  - 按两批拍板逐卷改写：next/03（弱引用内建 `null`、v0.2 域结束、守卫一律执行、影子帧两条、`gc_policy` 专节）、core/02（`gc` 的写权限、`*g` 四种用法、方法遮蔽、`new <域头> own *p`）、next/01（`gc` 按指针身份 `Eq + Hash`，弱引用 C15 规范化 `Eq`；`gc dyn` / `gc fn` 不能借出成栈上载体）、next/00（`new gc fn` 捕获、`gc(weak)?` 冗余）、surface/02（`[build]` 表）、core/05 / core/00 / core/01 / core/04 / next/05 对应条文。
  - 文字同步：runtime/04（改正 `KA` / `KB` 写反等，关 `G-42`）、P-04 正文、P-28 注记、35 号 `A16-P1`、实施计划与收官计划的 Wave 2 各行、成熟化计划。
- **会有什么影响？** 门禁内零变化（`gc` 写法全部仍报 `E0109`）；开 `--allow-vnext` 时内建登记可能让少数 `gc` 写法的诊断变化，第 0 步先测、写进预测。
- **不做什么？** 不放开门禁，不写任何 `gc` 检查规则（含 `D297`、`E0208` / `E0213` / `E0215`）、`[build]` 解析与 `jrt`；不改解析器；next/03 仍是候选卷。

#### 开跑前需要你确认

无新的口径问题：本单只落实你已拍板的结论（排雷文档 §6、§9.2，P-04 附录 C）。和 `P-29` 并行时，两边都会改 next/08 与诊断统计用例，后合入的一方解冲突。

#### 开跑

提交并推送派单提交后运行 `node tools/orchestrator.ts run B-20261127-s2-4-0-gc-spec`。

#### 详细文档链接
- 交接单：[T-20261127-s2-4-0-gc-spec.md](../../../handoff/T-20261127-s2-4-0-gc-spec.md)
- 依据：[GC 现状与开工前排雷](../../../plan/archive/2026-11-26_wave2_gc_readiness.md)（§6、§9.2）、[P-04](../../../design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md) 附录 C
- 台账：[`G-42`](../../../ledger/spec_gap_ledger.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-27 01:42:12 +09:00）

- **做了什么**：本轮完成了 S2.4-0 的开工前盘点和设计卡提交，把两批排雷拍板、P-04 规范落卷以及全仓扫描新查出的联动点汇总成一份统一清单，也顺手确认了整单适合一次交付、不需要拆单。在隔离副本上把新诊断码、故障枚举和托管堆内建声明先试跑了一遍，同步校验、单测和默认/放开双模式影响面对比全部零变化通过，8 份新增或改写的规范示例也都直接过了解析器，不用动文法或解析器代码。同时摸清了三项新诊断码先按“已分配”登记的必要性，并标出了运行期文档里 KA/KB 写反、域退出顺序倒置以及几处旧隐式拆箱和裸捕获脚注的同步点，待第 0 步核对通过即可进入正式改写。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m45s · 测试耗时 0s · Token 842.3k（in 776.0k / out 66.3k / think 20.8k / cache 6.46M） · 1 轮
- **相关产出**：提交 `7646e49f` · [docs/log/tasks/T-20261127-s2-4-0-gc-spec.md](../../../log/tasks/T-20261127-s2-4-0-gc-spec.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-27 01:45:08 +09:00）

- **做了什么**：这一步只审实施方的方案，还没改任何规范。方案整体可行：只登记 gc 内建类型、加新报错码、同步各卷文字，不放开 gc 门禁。它的原型扫描显示现有用例行为零变化，规模评估判一单能做完，这个判断也合理。不过它的改动清单漏了几处交接单写明要改的地方：报错码表里 E0208、E0215、E0211、E0205 四个码的触发说明；next/01 里 gc dyn 和 gc fn 不能借给栈上视图的规则（Q3）；gc fn 捕获规则表那一格（Q10）。方案还把这两处 next/01 误判成“无需改动”。这些都是照拍板结论补文字，不涉及新语义，所以放行进入编写，补充要求附在交接单后。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m50s · 测试耗时 0s · Token 1.74M（in 36 / out 15.2k / think 9.3k / cache 1.60M） · $1.63 · 20 轮
- **相关产出**：提交 `b065a818` · [docs/handoff/T-20261127-s2-4-0-gc-spec.md](../../../handoff/T-20261127-s2-4-0-gc-spec.md)

#### 步骤 3：编码与自检（2026-11-27 02:15:54 +09:00）

- **做了什么**：本单已把 Wave 2 两批排雷拍板（W2-1～W2-11、Q1～Q6/Q10/Q11）和 P-04 第 1 步规范全部落盘，同步登记了 gc/gc(weak) 内建类型、3 个新诊断码和第 16 个运行期故障名，并修正了 runtime/04 中 KA/KB 定义写反等滞后问题（关闭 G-42）。所有 gc 特性仍严守 E0109 门禁、零编译器生产逻辑改动，四大真值源检查、41/41 全量回归、双模式全仓 impact_scan（5573 文件零变化）及 preflight 8 项查漏全部通过，现提交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 30m44s · 测试耗时 0s · Token 1.07M（in 931.6k / out 135.5k / think 17.9k / cache 8.37M） · 2 轮
- **相关产出**：提交 `b1de9c4a` · [docs/log/tasks/T-20261127-s2-4-0-gc-spec.md](../../../log/tasks/T-20261127-s2-4-0-gc-spec.md) · [docs/handoff/T-20261127-s2-4-0-gc-spec.md](../../../handoff/T-20261127-s2-4-0-gc-spec.md)

#### 步骤 4：主控预检与全量回归（2026-11-27 02:22:17 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261127-s2-4-0-gc-spec。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m18s
- **相关产出**：提交 `c877af32`

#### 步骤 5：验收前合并基准并解冲突（5 个文件）（2026-11-27 02:30:00 +09:00）

- **做了什么**：基准合并已经做完，不需要您拍板。冲突有两类。一类是生成的文件头里的规范指纹对不上，双方都改了语法规范和内建蓝图，我没手改，是用合并后的规范重新生成的。另一类是诊断码计数测试，双方各自登记了新码：本单加了 GC 相关的 3 个码和 1 个故障名，基准加了 E0116、E0117 两个码，编号没有撞，所以总数改成 144 码、26 个故障名，备注把两边的来源都列上了。合并后我跑了四项一致性检查、类型检查、诊断和语法自检，以及默认回归 41 项，全部通过；完整回归和其余门禁由主控在这个合并提交上再跑。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m38s · 测试耗时 0s · Token 709.1k（in 34 / out 6.7k / think 1.2k / cache 652.5k） · $0.66 · 17 轮
- **相关产出**：提交 `6ffa8e5a`

#### 步骤 6：独立验收（PASS_WITH_NOTES）（2026-11-27 02:54:16 +09:00）

- **做了什么**：这一单只改规范和内建登记，没动编译器逻辑。我把两批拍板逐条和改后的规范对了一遍，没发现超出拍板的内容；gc 仍关在 E0109 门禁里，门禁内外的写法和基线逐个对比都一样。用户能看到的变化只有一个：故障码枚举多了 GcCycleLeakDetected，所以列满旧 15 个变体、不写通配的 match 现在会报“不穷尽”，这是 P-04 拍板的预期结果。另外登记了两条留给 S2.4 的问题：一是 gc 字段能不能借成栈 dyn，规范里三处写法不一，基线就有这个分歧，需要您到时拍板；二是 weak() 方法的约束只写在说明里，没写进签名。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m38s · 测试耗时 13m35s · Token 11.20M（in 116 / out 46.7k / think 17.5k / cache 10.94M） · $4.85 · 60 轮
- **相关产出**：提交 `6bd85d6e` · [docs/tests/2026-11-26_s2_4_0_gc_spec_acceptance.md](../../../tests/2026-11-26_s2_4_0_gc_spec_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H01_fault_name.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H01_fault_name.jn)（共 12 个探针文件） · [docs/handoff/T-20261127-s2-4-0-gc-spec.md](../../../handoff/T-20261127-s2-4-0-gc-spec.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-s2-4-0-gc-spec · S2.4-0 GC 规范与真值源前置：落实 Wave 2 排雷两批拍板（W2-1～W2-11、Q1～Q6/Q10/Q11）与 P-04 第 1 步落卷，gc 内建登记与新诊断登记，runtime/04 同步（关 G-42；不放开门禁）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h27m（Agent 1h7m + 测试 19m53s）
- **累计 Token 与费用**：agy 1.91M · claude 13.65M ($7.14)
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-s2-4-0-gc-spec.md) · [交接单](../../../handoff/T-20261127-s2-4-0-gc-spec.md) · [详细流水](runs/T-20261127-s2-4-0-gc-spec.md)
- **需你留意的任务事项（共 16 项）**：
  - E0353/E0520/W0308 按 next/08 §5 规则 1 及交接单授权登记为“已分配”（待 S2.4 接入 Tapestry.toml [build] 解析与检查逻辑时统一升格并补 N+P 语料），GC_CYCLE_LEAK_DETECTED 按轻微级 vnext 登记并与 FaultCode.GcCycleLeakDetected 1:1 对齐。
  - 同步更新了 compiler/tests/diagnostics/run_tests.ts（142 码 / 26 故障名及新码状态/级别断言）与 compiler/tests/builtins/run_tests.ts（T16 16 分支穷尽 match 与 T30 长度 16），先红后绿全通。
  - 修改 next/00 §1.7/§6.1/§6.3 正文触发 ebnf_sync 刷新 3 份生成物首行 sha256 注释（dd036fd8c728 -> 4e9eb44030c5），零产生式或文法变更，已由 grammar-sync/grammar-check 核验零漂移。
  - 顺手同源清理了 core/00 §1/§2.2/§8/§12、next/00 §6.1 旧 S1-PATCH-5 脚注、next/01 §4.3 IsView 格、next/02 §6.1 与 core/05 §4 的 new shared own *raw，以及 runtime/README.md 与 runtime/02 的残留旧词；同时纠正了 runtime/04 既有的 KA/KB 定义互换与 §4 7 步序。
  - origin/develop 在本单期间已合入并行批次（55049a15 -> 580e16bc），后续合并时 next/08、tests/diagnostics/run_tests.ts、regression_catalog.md 及 grammar-sync 首行注释哈希需常规解冲突。
  - run_tests.ts 的计数并入了双方新登记的码：本单的 E0353/E0520/W0308 和故障名 GC_CYCLE_LEAK_DETECTED，基准 P-29 的 E0116/E0117；编号不冲突，合并后为 144 码 / 退役 15 / 28 别名 / 26 故障名。
  - 本单没有改 next/00 附录 A 的产生式：生成的 jenny_grammar.spec.ts 与基准版只差文件头的 sha，产生式由基准的 142 增至 144（新增 PackGenericParam、TuplePattern）。
  - builtins_ast.gen.ts 重新生成后，和基准版的差别只在 marker.jni、domains.jni 两条，对应本单的内建蓝图改动。
  - spec_gap_ledger.md 等文件是 Git 自动合并的；按 G-/D- 编号查过台账表格，没有重复编号。
  - 新登记 G-43（待裁定，基线就有）：next/03 §8.6 把“擦除为栈 dyn”列为可在 KA+KB 下进行的借用，而 next/01 §2.1 和本单 core/02 按 Q3 禁止 gc T、gc dyn、*g 擦除为栈 dyn；gc 字段位置能不能擦除，S2.4 落地 E0215 前要请用户二选一。
  - 新登记 G-44（待落地，本单引入，门禁内看不出）：gc T.weak() 要求 T: Boxable，但这个前提只写在 next/10 备注和 next/03 §5.2，impl<T> GcRef<T> 的签名没加约束；S2.4 要么拆出带约束的 impl 块，要么在方法解析里显式拒绝并补语料。
  - FaultCode 新增 GcCycleLeakDetected 后，列满旧 15 个变体、不写通配的 match 现在报 E0337，这是 P-04 Q5“一一对应”的预期结果；全仓 impact_scan 没有受影响的语料。
  - gc 两条内建登记现在只有 sync 漂移检查在守：撤回 GcWeak 整块登记后，全部单测和语料仍是绿的，因为 vnext 条目不生成进 builtins.gen.ts；S2.4 放开门禁时要补行为锁。
  - 回测清单 E2 / E11 行写的是 142 码，合并 P-29 后实测是 144 码；基准 P-29 登记 E0116 / E0117 时没改清单，验收线没有该文件的写权限，请在波次出口改成 144 码 / 26 故障名。
  - E0353、E0520、W0308 的状态是“已分配”，检查规则随 S2.4 落地；D297（gc 接收者调用不存在的方法零诊断）实测仍开放，随 S2.4。
  - G-42 已追加“已验收（根本）”；P-04 卷首和提案总表已追加“已验收”。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】生成文件里残留的冲突标记会让 *-sync 读不了 TS 源码，报 ERR_INVALID_TYPESCRIPT_SYNTAX；我先用索引里本单那一版（:2:）把这 4 个文件覆盖回去，再跑 sync 重新生成。合并解冲突的提示词没写这一步。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】tools/ 目录没有挂 node_modules，npx tsc 在那里跑不起来，没能在提交前自己检查 tools 的类型；后来这笔提交通过了 pre-commit 钩子。
<!-- ORCH:END:human_summary -->
