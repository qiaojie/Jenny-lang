# 批次 `B-20261208-c99-p1a-lower` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-c99-p1a-lower | C99-P1a：中立层与 lower 单态化/布局闭环（关联类型、常量泛型、泛型结构体推断、切片虚表/invariant 与 DEFERRED_HOSTS） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261208-c99-p1a-lower | [交接单](../../../handoff/T-20261208-c99-p1a-lower.md) · [流水](runs/T-20261208-c99-p1a-lower.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261208-c99-p1a-lower | R1【补全跨层触点与行为判定】§2.1 的检索只覆盖 sema/、backend/lower/、backend/c99/，请扩到全部 compiler/src， | 中 | 已处理 | [issues/T-20261208-c99-p1a-lower.md](issues/T-20261208-c99-p1a-lower.md) | — |
| P02 | T-20261208-c99-p1a-lower | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】验收 SOP §6.1 规定 MINOR_FIX 只允许退回重写 1 次；第二轮复核实测 | 低 | 已处理 | [issues/T-20261208-c99-p1a-lower.md](issues/T-20261208-c99-p1a-lower.md) | — |
| P03 | T-20261208-c99-p1a-lower | 修订版设计卡已按首轮 R1–R5 补齐：跨层触点表、D412/D413/T20 台账、唯一匹配器、不做 mut []T ：交接单 §2 红线要求 compile | 中 | 已处理 | [issues/T-20261208-c99-p1a-lower.md](issues/T-20261208-c99-p1a-lower.md) | — |
| P04 | T-20261208-c99-p1a-lower | 验收线退回：在 compiler/tests/c99/p1a_lower_tests.ts 增加一条常驻用例，锁住 lower/mono.ts#refineEx | 低 | 已处理 | [issues/T-20261208-c99-p1a-lower.md](issues/T-20261208-c99-p1a-lower.md) | — |
| P05 | T-20261208-c99-p1a-lower |   运行 impact_scan（双树缓存 + 2 核分片；双树命中时秒过）… /  / [PASS] 1 四大真值源零漂移 · 4.1s / [FAIL] 2 | 中 | 已处理 | [issues/T-20261208-c99-p1a-lower.md](issues/T-20261208-c99-p1a-lower.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261208-c99-p1a-lower | 预测外影响：修订版设计卡已按首轮 R1–R5 补齐：跨层触点表、D412/D413/T20 台账、唯一匹配器、不做 mut []T  | 已拍板 | 选 A：按推荐 | [decisions/T-20261208-c99-p1a-lower_Q1.md](decisions/T-20261208-c99-p1a-lower_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：第 1 单 `C99-P0`（`f48c9226`）已独立验收合并并推送至 `origin/develop`，全部 10 项高危内存安全与静默错码根因清零。本批次为清障计划 [`docs/plan/2026-12-08_c99_3_remediation_plan.md`](../../../plan/2026-12-08_c99_3_remediation_plan.md) 的 **第 2a 单（`C99-P1a`）**，聚焦**中立层 `sema/` 与共用降级层 `backend/lower/`**，一次打通 46 条单态化与物理布局缺口。
- **本单核心交付（全程 `compiler/src/verify/` 0 修改，严守 `E43`）**：
  1. **`P1-A`（24 项）**：在中立层 `sema/type_subst.ts` 实现多跳具体关联类型投影归约器（失败关闭，不退回宿主 `declKey`），接入 `mono.ts`/`layout.ts`/`c99/context.ts`，补齐泛型结构体/枚举字段传播、关联类型方法调用（`E0207-P35`/`E0515-P38`）与 `@operator("+")`（`E0339-P44`）；
  2. **`P1-B`（9 项）**：实现 `sema/type_id.ts` `TypeQueryContext.evalConstInt` 常量求值器（顶层 `const`、形参转发 `const N`、算术表达式、关联常量），打通 `[N]T` `const N` 扩展 Trait（含 `E0339-P61`）；
  3. **`P1-C`（9 项）**：为 `emitConstructExpr` 与 `mono.ts` 补齐父语境 `expectedTy` 泛型结构体实参落定（修 `W { v: 1 }` 误发 `W<i64>` 与省略型参 `Cell`/`S`）；
  4. **单态化收集补漏（3 项 + 1 回归锁）**：`recordVTable` 补齐 `TypeSlice` 宿主匹配（`E0106-P3`/`E0106-P29`）；`recordTypeInstance` 补扫结构体 `invariant` 泛型调用（`E0515-P9`，并回归锁定已在 `C99-P0` 跑通的 `E0345-P16`）；
  5. **`DEFERRED_HOSTS` 按 `declKey` 判定（1 项）**：修正 `mono.ts:607` 与 `context.ts:989` 裸名拦截，放行用户自定义 `struct ThreadLocal<T>`（`E0713-P3`）。
- **明确不做什么**：不改 `compiler/src/verify/`；不碰第 2b 单 `C99-P1b` 范围（含 `P1-E`/`P1-F` 栈 `dyn`/`P1-G`/`P1-I` 统一 `for-in`/语料勘误，以及 `C99-P0` 验收新登记的 🔴 `D411` 内层块视图重绑——已排入 `C99-P1b` 在 `emit_stmt.ts` 同批清零）；不改 `runtime/c99/`。
- **开跑前置**：请审阅本节并 `git push origin develop` 后，执行 `node tools/orchestrator.ts run B-20261208-c99-p1a-lower`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-08 19:33:46 +09:00）

- **做了什么**：本轮已完成 C99-P1a 的第 0 步设计卡并提交，把全部 46 条待修语料和 1 条回归锁都在当前代码上逐一复测了一遍。实测除了印证交接单里的五类问题外，还揪出了三个隐藏伴生根因：配对的蓝图和实现文件被重复登记导致关联类型冲突、嵌套泛型结构体被误判成循环引用、以及结构体的不变式检查在生成代码时漏了切换泛型环境。设计方案会把散落在两处的关联类型解析合并成一份中立层真值源，同步补齐常量泛型求值、泛型构造上下文推断、切片虚表和自定义同名类型的放行，全程不动前端检查器，现在可以交给验收线核对放行后进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m5s · 测试耗时 0s · Token 986.1k（in 902.8k / out 83.3k / think 48.3k / cache 18.28M） · 1 轮
- **相关产出**：提交 `ddfabec6` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md)

#### 步骤 2：第 0 步独立核对（MINOR_FIX）（2026-12-08 19:37:27 +09:00）

- **做了什么**：这一步只审实施方的设计方案，还没写代码。方案大方向是对的：把关联类型归约、常量求值都收进中立层，失败时显式报错，不悄悄退化，测试和撤回变异的计划也齐全。问题是方案要改的好几个公共函数（类型代换、类型指纹键、谓词防环、布局计算），验证器和 JS 参考后端也在用，方案却断言“验证器行为零变化”，没有逐个说明理由。另外，验证器和 JS 后端里本来就各有一套常量求值器，方案打算再加第三套，却没提这两套已有实现。所以退回补写一次设计卡，把这些调用方和已有实现逐一交代清楚、登记收敛计划。不涉及规范取舍，不需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m34s · 测试耗时 0s · Token 2.55M（in 60 / out 21.4k / think 12.6k / cache 2.41M） · $1.79 · 32 轮
- **相关产出**：[docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-08 19:45:18 +09:00）

- **做了什么**：已逐条落实核对线提出的 R1–R5 修订意见及 #6–#10 核对口径：补齐中立层 5 个函数的跨层调用方核查与防回归守卫，把后端 impl 目标匹配收敛为中立层唯一入口并退出可变切片只读回退，按铁律新登记台账 D412、D413 与临时措施 T20，同时补齐两项防偷渡变异探针与范围防渗停单线。全套修订已提交并过静检，待第 0 步复核放行进入实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m46s · 测试耗时 0s · Token 216.4k（in 170.7k / out 45.7k / think 14.8k / cache 5.80M） · 2 轮
- **相关产出**：提交 `2576fcfd` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md)

#### 步骤 4：第 0 步独立核对（NEED_HUMAN）（2026-12-08 19:48:32 +09:00）

- **做了什么**：实施方这轮把上次退回的五条都补上了，结构上可以放行。但我抽样实测发现一个设计卡没预料到的问题：对“具体类型的关联类型”求尺寸，比如 Holder 的 Item 是 u8，写 sizeof<Holder.Item>()，现在参考执行器 jrt 会静默返回 Holder 自己的尺寸 24，C99 后端返回正确的 1。设计卡给共享布局函数加的守卫会把这种写法变成编译报错，等于验证器新增了一类报错；规范本来允许这种写法，而交接单要求验证器行为零变化。三条路是：先报错兜底、只在后端兜底同时保留 jrt 算错、或者破例小改验证器和 jrt 让它们算对。我推荐第一条，需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m6s · 测试耗时 0s · Token 2.38M（in 30 / out 18.4k / think 6.5k / cache 2.30M） · $1.31 · 16 轮
- **相关产出**：[docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 5：人工决策 Q1（选 A）（2026-12-08 19:49:30 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261208-c99-p1a-lower/decisions/T-20261208-c99-p1a-lower_Q1.md](decisions/T-20261208-c99-p1a-lower_Q1.md)

#### 步骤 6：编码与自检（2026-12-08 20:38:14 +09:00）

- **做了什么**：已完成 C99-P1a 全部 5 项交付：在中立层落地多跳关联类型投影归约、唯一 impl 模式匹配与确定性整型常量求值器，补齐泛型结构体与函数调用实参的期望类型下推，打通切片虚表、结构体 invariant 泛型入队与用户自定义 ThreadLocal 放行，并按用户拍板的 Q1 选项 A 保留未归约投影失败关闭守卫。全部 46 条目标语料与回归锁及新增单测共 58 项全绿通过（含消毒器与零泄漏审计），主控全套回归 49/49、影响面零预测外变化、新种子模糊 3000 次零健全性缺陷、8 刀撤回变异全部击杀，现已自检通过待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 39m52s · 测试耗时 8m48s · Token 783.0k（in 604.7k / out 178.3k / think 39.4k / cache 31.95M） · 3 轮
- **相关产出**：提交 `d11e7072` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md) · [docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 7：预检前自动对齐最新基准（零冲突）（2026-12-08 20:38:19 +09:00）

- **做了什么**：最新基准 develop（7c404899）已无冲突并入任务分支（b93309bb），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b93309bb`

#### 步骤 8：主控预检与全量回归（2026-12-08 20:46:59 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261208-c99-p1a-lower。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m38s
- **相关产出**：提交 `b93309bb`

#### 步骤 9：独立验收（REWORK）（2026-12-08 21:17:23 +09:00）

- **做了什么**：这一单把 C99 后端在关联类型、常量泛型、泛型结构体字面量、切片虚表、invariant 和用户同名 ThreadLocal 上的 46 处编不过的问题都修通了。我另外写的 9 组刁钻测试在新代码上全部通过，基线上全部失败，也没发现内存或类型安全问题。退回只因为一处漏测：把单态化阶段按上下文定泛型实参的那段逻辑删掉，现有 58 项测试仍然全绿，可我写的探针 H09 会因此编不过，说明这段逻辑有用却没被测试锁住。实施方只需补一条测试，再做一次撤回验证，代码不用改。另外顺手发现 3 个和本单无关、基线就有的老问题，已登记台账 D418–D420。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 28m49s · 测试耗时 1m27s · Token 15.10M（in 160 / out 57.9k / think 18.1k / cache 14.78M） · $6.23 · 81 轮
- **相关产出**：提交 `528ce7da` · [docs/tests/2026-12-08_c99_p1a_lower_acceptance.md](../../../tests/2026-12-08_c99_p1a_lower_acceptance.md) · [docs/tests/2026-12-08_c99_p1a_lower_probes/README.md](../../../tests/2026-12-08_c99_p1a_lower_probes/README.md)（共 29 个探针文件） · [docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 10：返工修改（第 1 轮）（2026-12-08 21:31:28 +09:00）

- **做了什么**：已按返工清单补齐第 59 条常驻回归单测，专门锁住单态化阶段的期望类型落定逻辑，并在独立临时副本上做 M3b 撤回变异实证确认仅新用例精准变红后彻底清理副本。全套测试与主控统检已重跑并全部通过（49/49 回归与 59/59 本单矩阵全绿、影响面零预测外变化），未改动任何编译器实现源码，已更新任务日志与交接单返工汇总待复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m58s · 测试耗时 9m59s · Token 464.8k（in 454.5k / out 10.2k / think 2.1k / cache 4.28M） · 4 轮
- **相关产出**：提交 `81c87ae2` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md) · [docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 11：主控预检未通过（2026-12-08 21:31:51 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s

#### 步骤 12：返工修改（第 1 轮）（2026-12-08 21:33:07 +09:00）

- **做了什么**：上一轮提交交接单返工汇总时误把新段落插在了验收结论前面，导致预检的三件套闭环核对不认。现已把返工汇总移到交接单最末尾的验收结论之后，提交后实跑预检第 2 项三件套闭环核对全部通过，未改动任何代码或测试，可直接复用前次 49/49 全绿自检结果进入独立复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m11s · 测试耗时 0s · Token 23.4k（in 19.1k / out 4.2k / think 814 / cache 2.23M） · 5 轮
- **相关产出**：提交 `dded62c7` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md) · [docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 13：主控预检与全量回归（2026-12-08 21:40:53 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261208-c99-p1a-lower。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m38s
- **相关产出**：提交 `c3d7dfc2`

#### 步骤 14：验收前合并基准并解冲突（1 个文件）（2026-12-08 21:43:04 +09:00）

- **做了什么**：把最新的 develop 合进了本单分支。只有编译器问题台账一个文件冲突，原因是双方都在同一位置新加了条目：develop 加了 D415–D417，本单加了 D412–D414 和 D418–D420，编号没有撞上，所以按编号顺序把两边条目都放进去，一条没删。develop 这次只带来文档和新的标准库 cmp 模块，没有动编译器。合并后四项一致性检查和类型检查都通过，cmp 模块用本单的编译器检查零诊断，12 项测试全部通过。全量回归由主控在合并提交上跑。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m3s · 测试耗时 0s · Token 3.09M（in 22 / out 4.2k / think 559 / cache 3.06M） · $0.85 · 12 轮
- **相关产出**：提交 `023bb48a`

#### 步骤 15：独立返工复核（PASS_WITH_NOTES）（2026-12-08 22:00:15 +09:00）

- **做了什么**：首轮唯一的问题是有一段逻辑没被测试锁住，这次实施方补了一条测试，代码一行没改。我自己把那段逻辑删掉重跑，新测试马上报错，恢复后全部 59 项通过，说明这次真的锁住了。全量回归、影响面扫描和新的随机测试都没有问题，所以给已验收。首轮登记的 3 个老问题（D418–D420）和本单的两项临时措施仍开着，留给后续排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m1s · 测试耗时 14m7s · Token 2.42M（in 16 / out 6.9k / think 447 / cache 2.39M） · $0.80 · 9 轮
- **相关产出**：提交 `dc3a7fcb` · [docs/tests/2026-12-08_c99_p1a_lower_acceptance_rework.md](../../../tests/2026-12-08_c99_p1a_lower_acceptance_rework.md) · [docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261208-c99-p1a-lower · C99-P1a：中立层与 lower 单态化/布局闭环（关联类型、常量泛型、泛型结构体推断、切片虚表/invariant 与 DEFERRED_HOSTS）

- **结论**：独立验收与全量门禁全部通过（自动返工 1 次），分支 `orch/T-20261208-c99-p1a-lower` 已推送，待合入 develop。
- **总耗时拆解**：总 2h40m（Agent 1h49m + 测试 50m53s）
- **累计 Token 与费用**：agy 2.47M · claude 25.54M ($10.99)
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-c99-p1a-lower.md) · [交接单](../../../handoff/T-20261208-c99-p1a-lower.md) · [详细流水](runs/T-20261208-c99-p1a-lower.md)
- **需你留意的任务事项（共 13 项）**：
  - 按决策单 Q1 选项 A 新登记台账 D414 与临时措施 T21（evalLayout 顶部对未归约具体关联投影返回 null，使 verify 对 sizeof/alignof<Holder.Item>() 临时报 E0340 以阻断 jrt 静默算错，全语料 0 命中，已写入三条 Holder.Item 探针，待后续专单接入投影归约后放行并退役 T21）。
  - 沿用第 0 步登记的台账 D412（中立层新增确定性整型常量求值器后与 verify/ctfe.ts、backend/js#evalConstExpr 三份并存，待 M0.2.3 后统一收敛）与 D413 + T20（聚合字段内栈 dyn 视图布局由 allowStackDynInAggregate 隔离，verify E0340 与顶层 TypeDyn 拒绝零变化，待用户裁定 D413 后退役 T20）。
  - 顺手同源修复 3 处第 0 步发现的伴生根因及 1 处实测发现的调用实参下推缺口：配对 .jni/.jn assocBindings 重复入表、sema/predicates.ts 裸名防环对 W<W<u8>> 假环、emitConstructExpr 发射 invariant 未切换类型环境，以及三类函数调用实参补齐 expectedParamTy 下推。
  - findVTable 修正为严格按 ${cKey}=>${traitKey} 唯一键查找并移除旧 typeId 模糊兜底，全套 E49 与 49/49 回归零回归且 M7 撤回变异直接击杀。
  - 按核对口径提醒：verify/decl_check/context.ts:651 与 unprovable.ts 仍按裸名查 DEFERRED_HOSTS（本单严守 verify/ 零修改红线未动）；mut []T -> []T 只读方法/虚表回退与其余 C99 缺口留待 C99-P1b；E0106-P3/P29 直接全绿跑通未触发 P1-F 外渗。
  - 本轮返工零实现改动，仅新增锁定 lower/mono.ts#refineExpectedNominal 的常驻单测（p1a_lower_tests 59/59）并补齐 M3b 撤回变异自证（总计 9/9 组撤回变异全红）；沿用首轮已登记的 D412/D413/D414/T20/T21 与批次 fuzz 种子 506308000。
  - 仅调整 docs/handoff/T-20261208-c99-p1a-lower.md 章节顺序，将返工汇总移至验收结论末尾，未修改任何代码、测试或台账；preflight 第 2 项实测通过。
  - 合并解冲突清单：docs/ledger/compiler.md——基准 D415/D416/D417（std-pilot-cmp 验收登记）与本单 D412–D414、D418–D420 编号不重叠，总览行和详情卡片按编号顺序取并集，未改编号、未删条目。
  - 基准侧本次只带入文档与 library/std/cmp（无 compiler/ 改动）；std.cmp 在本单编译器下 check 零诊断、jrt 蓝图测试 12/12 通过，全量回归待主控在 023bb48a 上实测。
  - 首轮登记的基线既有台账 D418（jrt 不织入结构体 invariant 断言，与 C99 分叉）、D419（同名异源 const 误报 E0344）、D420（多态递归不终止）仍开放，未重复计入本单。
  - 本单临时措施 T20（聚合内栈 dyn 布局，挂 D413 待用户裁定）和 T21（Q1 选项 A 投影失败关闭，挂 D414）仍在用；D412 三份常量求值器并存的结构债待后续收敛。
  - 交接单没有点名由本单关闭的台账条目，本单也不落地提案、todo.md 中没有对应待办，所以没有追加“已验收”状态。
  - 合并解冲突清单只涉及 docs/ledger/compiler.md：基准新增的 D415–D417 与本单的 D412–D414、D418–D420 按编号顺序取并集，没有撞号，也没有删除任何条目。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】验收 SOP §6.1 规定 MINOR_FIX 只允许退回重写 1 次；第二轮复核实测发现首轮没验出的新偏差（R1⑤ 守卫会改变 verify），这本身只是工程补正，但又牵涉是否扩大报错范围，既不能再退 MINOR_FIX，也不能写进 step0_notes，只能合并成 NEED_HUMAN。
<!-- ORCH:END:human_summary -->
