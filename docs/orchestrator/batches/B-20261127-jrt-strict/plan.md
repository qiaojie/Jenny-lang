# 批次 `B-20261127-jrt-strict` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-jrt-strict-eq-binop | jrt 比较 / 算术跨族哨兵收紧 + E28 控制流壳 SH/ 矩阵 + 严格 jrt 全仓扫雷（B2a） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261127-jrt-strict-eq-binop | [交接单](../../../handoff/T-20261127-jrt-strict-eq-binop.md) · [流水](runs/T-20261127-jrt-strict-eq-binop.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261127-jrt-strict-eq-binop | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop.md §6.1 says out-of-scope exi | 低 | 已处理 | [issues/T-20261127-jrt-strict-eq-binop.md](issues/T-20261127-jrt-strict-eq-binop.md) | — |
| P02 | T-20261127-jrt-strict-eq-binop | The B2a design card is sound for expression-level eq/binop, ：B2a (T-20261127-jrt | 低 | 已处理 | [issues/T-20261127-jrt-strict-eq-binop.md](issues/T-20261127-jrt-strict-eq-binop.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261127-jrt-strict-eq-binop | 范围变更：The B2a design card is sound for expression-level eq/binop,  | 已拍板 | 选 A | [decisions/T-20261127-jrt-strict-eq-binop_Q1.md](decisions/T-20261127-jrt-strict-eq-binop_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [Wave 1 尾部复盘与系统性加固方案](../../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) 切片 B 的第二张 **B2a**（你 2026-11-27 拍板 `B-3step`）。一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。

**开跑前置（两条都要满足）：**
1. 编排器单 A-gate（`T-20261127-orch-fuzz-baseline-replay`，主控 fuzz 缺陷先在基线上重放）已合入，且编排器已重启；
2. B1（`B-20261127-wave1-tail-mines`）已合入。

#### 任务：`T-20261127-jrt-strict-eq-binop` —— 让参考执行不再“看不见”整数与浮点、整数与布尔混用

- **要解决什么问题？** G-41 返工时，检查器放过了好几类类型错误：已定型的 `i64` 被悄悄当浮点用、`i64` 变量装进了 `2.5`、`u8` 装进了 `300`。参考执行（`jrt`）在比较和算术时会把整数和浮点、甚至整数和布尔，用 JS 的 `Number()` 强转后照常算，于是回归与差分测试全部绿灯，只能靠验收线一轮轮人工盲测剥出来。
- **打算怎么改？**
  1. `jrt` 的相等比较和算术 / 大小比较不再跨族强转，整数配浮点、整数配布尔等直接报类型混淆，让这类错误在回归和 fuzz 里自动现形；
  2. 在类型健全性矩阵（E28）里加一段“控制流壳”格子：`if` / `match` / `catch` / `??` × 四种位置（有期望、无期望值位、顶层丢弃、嵌套丢弃）× 四种分支来源，接受的格子都在 `jrt` 上断言精确结果；
  3. 收紧后在全仓（语料、标准库、基准、多种子 fuzz）扫一遍雷，新冒出来的基线问题**合入前全部登记台账**，不留给后面的批次去踩。
- **会有什么影响？** 静态诊断预期零变化。运行时会暴露一批原本被掩盖的问题：代码生成漏包、内建返回值族不对的，小的同批修，大的登记；检查器本身的漏洞原则上只登记。
- **不做什么？** 不做“变量槽位 / 函数返回值的类型标签”（那是 B2b，等本单扫完、知道实际情况后再起草交接单）；不改规范；不为让门禁变绿而放宽收紧口径。

#### 开跑前需要你确认

无新的口径问题。第 0 步如发现某类跨族运算在规范里是否合法有疑义（例如字符与整数比较），会以决策单交你定。

#### 开跑

满足上面两条前置后，推送派单提交，运行 `node tools/orchestrator.ts run B-20261127-jrt-strict`。

#### 详细文档链接
- 交接单：[T-20261127-jrt-strict-eq-binop.md](../../../handoff/T-20261127-jrt-strict-eq-binop.md)
- 计划：[加固方案 §2 B2a / B2b](../../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md)
- 前置单：[A-gate 交接单](../../../handoff/T-20261127-orch-fuzz-baseline-replay.md)、[B1 交接单](../../../handoff/T-20261127-wave1-tail-mines.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 01:14:32 +09:00）

- **做了什么**：第 0 步已经把参考执行里整数与浮点、布尔、字符、句柄、Arena 指针等跨族强转与混算的位置全量盘清，并在临时副本里试跑了 41 项回归、全部语料/基准/标准库与 3 组 3000 次模糊测试。实测没有暴露新的检查器漏洞，只查出代码生成和运行时内部 3 处很小的同源缺口（总计不到 30 行），按规则放进本单一起根治，另将扫描顺带看到的 2 个无关旧问题登记成 D307 和 D308。新增的 80 格控制流壳矩阵与 28 条对抗探针已先在基线核对全过，无待裁定事项，设计卡已提交等待独立核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 23m25s · 测试耗时 0s · Token 622.7k（in 520.5k / out 102.3k / think 44.5k / cache 18.59M） · 1 轮
- **相关产出**：提交 `1b980860` · [docs/log/tasks/T-20261127-jrt-strict-eq-binop.md](../../../log/tasks/T-20261127-jrt-strict-eq-binop.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-11-28 01:19:06 +09:00）

- **做了什么**：The plan to make the reference runtime (jrt) stop silently mixing integers with floats or booleans is right in direction, and the integer-literal emission fix in gen.ts holds up in my sampling. But it misses one path: literal patterns in match and if-is also go through eq(). After tightening, perfectly legal code like "match on a float with the literal 1" fails as a type error. I confirmed this with a temporary patch: three legal programs flipped from pass to failure. The probes also showed the checker never checks literal-pattern types at all: matching an i64 against true, a string, 2.5 or a char passes, and so does a u8 against 300. On today's baseline, x == 1 even silently matches the true arm. That is a soundness hole that is not in the ledger. The handoff says to stop when a major checker defect turns up, so you need to decide: fix the checker inside this task (recommended), split it out first, or handle it some other way.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m30s · 测试耗时 0s · Token 2.98M（in 62 / out 26.3k / think 14.2k / cache 2.82M） · $2.10 · 34 轮
- **相关产出**：[docs/handoff/T-20261127-jrt-strict-eq-binop.md](../../../handoff/T-20261127-jrt-strict-eq-binop.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-11-28 01:22:19 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261127-jrt-strict/decisions/T-20261127-jrt-strict-eq-binop_Q1.md](decisions/T-20261127-jrt-strict-eq-binop_Q1.md)

#### 步骤 4：第 0 步：触点扫描与设计卡（2026-11-28 01:42:26 +09:00）

- **做了什么**：已完成 B2a 第 0 步设计卡修订并按用户裁定 Q1=选 A 合入字面量模式漏检修复（领号登记 D309、补齐 PatternLiteral 触点 / FC-11 / 撤回变异 4 与 E0345/E0313 正反语料规划），同时统一收紧 valCmp 跨类型检查、对账 SH/ 80 格（+ 28 格 ADV/ 对抗探针）、补充 Ev.V(1) 构造回归格与 B2b 复用 coerceFloatLitForType 建议。导出副本实测全仓 impact_scan（5997 文件默认与 --allow-vnext 均 0 变化）、tsc 0 错误、E16/E18/E20/E23/E24/E27/E28/E29/E32/E33/E34/E36/E39/E41 全过及 FC-11 撤回变异 5/5 必红，零待裁定项。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 20m5s · 测试耗时 0s · Token 361.7k（in 260.2k / out 101.6k / think 16.4k / cache 6.21M） · 2 轮
- **相关产出**：提交 `7e1ca91f` · [docs/log/tasks/T-20261127-jrt-strict-eq-binop.md](../../../log/tasks/T-20261127-jrt-strict-eq-binop.md)

#### 步骤 5：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 01:44:26 +09:00）

- **做了什么**：The implementer fixed both problems sent back last round: the checker will now check literal patterns in match, and code generation reads the checked type to emit floats. They also closed a similar gap in sorting comparisons, and the cell counts now add up. I'm letting it into coding, with two required add-ons. First, one "verbatim" quote in the design card is not in the spec. That rule is actually derived from several existing clauses plus your decision, so the citation has to be corrected. Second, one nested position is missed: when a dyn value is downcast to a float (`d is f64(1)`), the literal inside has no type, and after tightening this legal program would wrongly fail at runtime. It only needs the concrete downcast type passed in, plus probe cells.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m56s · 测试耗时 0s · Token 2.25M（in 26 / out 11.8k / think 7.0k / cache 2.18M） · $1.18 · 15 轮
- **相关产出**：提交 `670916b1` · [docs/handoff/T-20261127-jrt-strict-eq-binop.md](../../../handoff/T-20261127-jrt-strict-eq-binop.md)

#### 步骤 6：编码与自检（2026-11-28 02:12:14 +09:00）

- **做了什么**：已完成 B2a 全部实现与自检：参考执行运行时彻底去掉了比较、算术、全序比较和标量内建里的跨族静默强转，任何跨族或跨具名类型操作都会直接报类型混淆；同时按拍板方案一并修好了字面量模式漏检与向下转型浮点匹配，补进了 80 格控制流壳类型矩阵和 18 条规范语料。全套 41 项回归、类型检查、预检、全仓影响面扫描、3 组新种子 3000 次模糊测试以及 4 项撤回变异全部通过，已提交等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 27m47s · 测试耗时 0s · Token 262.3k（in 177.7k / out 84.6k / think 20.0k / cache 10.66M） · 3 轮
- **相关产出**：提交 `85dc3549` · [docs/log/tasks/T-20261127-jrt-strict-eq-binop.md](../../../log/tasks/T-20261127-jrt-strict-eq-binop.md) · [docs/handoff/T-20261127-jrt-strict-eq-binop.md](../../../handoff/T-20261127-jrt-strict-eq-binop.md)

#### 步骤 7：主控预检与全量回归（2026-11-28 02:15:24 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261127-jrt-strict-eq-binop。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m7s
- **相关产出**：提交 `e06e92b1`

#### 步骤 8：验收前自动对齐最新基准（零冲突）（2026-11-28 02:15:26 +09:00）

- **做了什么**：最新基准 origin/develop（fae5badc）已无冲突并入任务分支（8b62f624）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `8b62f624`

#### 步骤 9：独立验收（PASS_WITH_NOTES）（2026-11-28 02:34:54 +09:00）

- **做了什么**：这一单把参考执行器 jrt 收紧了：整数和布尔、整数和浮点、不同结构体之间互相比较或混算，以前会被悄悄转换后照算，现在一律当类型错误报出来。按你拍板的 Q1 选 A，检查器也补上了 match/is 字面量模式的类型与范围检查：以前 i64 写 true、u8 写 300 都能通过，现在分别报 E0345 和 E0313。我自己写了 62 个对照探针，覆盖本地、跨模块导入、同名不同源、蓝图配对和绕过检查器这几种情况，新代码全部正确，旧代码有 34 处出错。故意把关键修改逐处撤回再跑门禁，都能被抓出来，所以判通过。有一点要提醒：控制流矩阵（E28 SH/ 段）的通过格里没有浮点类型的格子，“整数字面量按浮点输出”这条目前只靠一个语料锁住，建议在 B2b 补上。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m13s · 测试耗时 6m14s · Token 9.83M（in 146 / out 60.0k / think 17.1k / cache 9.57M） · $4.72 · 77 轮
- **相关产出**：提交 `ea85df05` · [docs/tests/2026-11-27_jrt_strict_eq_binop_acceptance.md](../../../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-27_jrt_strict_eq_binop_acceptance_probes/h01_local_pos.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-27_jrt_strict_eq_binop_acceptance_probes/h01_local_pos.jn)（共 67 个探针文件） · [docs/handoff/T-20261127-jrt-strict-eq-binop.md](../../../handoff/T-20261127-jrt-strict-eq-binop.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-jrt-strict-eq-binop · jrt 比较 / 算术跨族哨兵收紧 + E28 控制流壳 SH/ 矩阵 + 严格 jrt 全仓扫雷（B2a）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h40m（Agent 1h30m + 测试 9m21s）
- **累计 Token 与费用**：agy 1.25M · claude 15.06M ($7.99)
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-jrt-strict-eq-binop.md) · [交接单](../../../handoff/T-20261127-jrt-strict-eq-binop.md) · [详细流水](runs/T-20261127-jrt-strict-eq-binop.md)
- **需你留意的任务事项（共 10 项）**：
  - 按用户决策 Q1 选 A 合并修复 🔴 Major 台账 D309（docs/ledger/compiler.md 已更新为“待验收”），同步落实第 0 步核对补充 #1～#4（修正规范引证、dyn 向下转型下传具体类型与 jrt 标量匹配支持、类型别名展开用例、checkPatternShape 剩余 OPAQUE 逐处审计）。
  - jrt.ts valCmp() Rec/EnumV 跨类型检查已与 eq() FC-4 统一收紧为 a.t !== b.t 抛 TypeConfusion；全套实现零临时措施，patch_census 7 列与基线相比全部零净增。
  - 范围外既有 Minor 台账 D307（for i in 0..n 丢失 u8 位宽）与 D308（类型集泛型体内整数字面量 e.ty=i64）已登记并归入 B2b / 清债输入；B2b 输入已注明 coerce() 浮点分支应复用本单新增的 coerceFloatLitForType。
  - 按 SOP §4.3 纳入 3 项小改动连带修复（gen.ts LiteralExpr 读 e.ty、jrt.ts coerceFloatLitForType 仅转 w=null 无位宽字面量、defaultOfType(tup) 对齐 t:"[]"）；library/std/mem 基线 unrunnable 覆盖面限制已在日志说明。
  - 3 个批次 fuzz 种子（114320000、114320001、114320002，各 n=3000 均 0/0）已新建并登记于 docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json，未修改全局 docs/tests/fuzz_seeds.json。
  - 台账 D309（🔴 Major，检查器漏查字面量模式）本单根治并已验收；实施方新登记的范围外 Minor D307（for 区间循环丢失 u8 位宽）与 D308（类型集泛型体内字面量 e.ty 落成 i64）仍开放，作为 B2b 输入。
  - 门禁覆盖面提醒：E28 SH/ 段 80 格的接受格全是 i64/bool，没有浮点族接受格；撤回 gen.ts LiteralExpr 读 e.ty 后，只有 E23 的 E0345-P103（Ev.V(1)）一处变红，SH/ 段和验收留出 H06 都不变红，建议 B2b 往 SH/ 段补浮点族接受格。
  - 本单设计卡内的同源修复：基线 f64.total_cmp(1) 把字面量当 NaN 算错，已修正；dyn 标量向下转型（d is f64(1)、d is u8(_)）基线不支持，已补上并按整数位宽区分；元组 default 标签已统一。
  - 浮点和整数的 min/max/clamp 没有在 library/builtin/scalars.jni 登记，检查器以 E0339 拒绝，所以 jrt 对这几个内建的收紧（FC-7/FC-8）只有 --unchecked 能触达，没有真实入口正例。
  - 顺带观察：结构体 invariant 在 jrt 参考执行中不检查（基线同样），与本单无关，未登记台账。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop.md §6.1 says out-of-scope existing issues found during review should be registered in the ledger and the flow should continue without stopping, but the handoff lists "(b)-class checker defect with a 🔴 Major" as a NEED_HUMAN stop condition. I followed the handoff because it is more specific and stopped, and I asked in human_gate for the ledger entry to be handled by the implementation line, because this read-only review cannot register entries itself.
<!-- ORCH:END:human_summary -->
