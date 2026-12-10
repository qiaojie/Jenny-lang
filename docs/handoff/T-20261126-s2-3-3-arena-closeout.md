# T-20261126-s2-3-3-arena-closeout：`S2.3-3` Arena 矩阵、模糊测试与语料收口（并入 `D261`），做 `S2.3` 整体准出自检

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261126-s2-3-3-arena-closeout` 第 2 单，依赖第 1 单 [`T-20261126-d267-d268-closure-prop-assert`](./T-20261126-d267-d268-closure-prop-assert.md)（`D267` 修好后 P-35 T12b 的回调写法才能写成过检程序）。与 `B-20261125-s2-wave1b` 第 3 单并行（用户 2026-11-26 确认）。
- **分支和起点：** 编排器在第 1 单合入 `origin/develop` 后，从最新 `origin/develop` 自动创建 `orch/T-20261126-s2-3-3-arena-closeout`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`），方案写在任务日志的“第 0 步”一节（规模与 `S2.2-4` 同类，不另起设计卡；第 0 步若判断需要单独设计卡，在“## 待裁定项”说明）。
- **规范变更级别：**
  - 不改规范语义。35 号语料的 `mode` 翻转与状态表更新属语料维护。
  - `D261` 按现行条文（core/02 §2.3.1 第 4 条、[37 号](../design/specs/tests/37_p20_v3_arena_slice_delta_dry_run.md) R12）放宽检查器，不改规范。
  - 发现规范没写明或卷间矛盾的，登记 [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md)，写进“## 待裁定项”，不自行择一。
- **计划依据：** [S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §4 `S2.3-3` 一行（“`E0322`–`E0329` 全转 `run`、35 号转 `run`、矩阵扩格、绕检反例运行级验证与新种子 Fuzz；`S2.3` 归属 `gated` 跳过清零、`E34` `capability=0`”）；先例 [`S2.2-4` 交接单](./T-20261116-s2-2-4-matrix-fuzz-corpus.md)（句柄运行时的同类收口）。

## 背景与起点实测（`develop` @ `3ae67217`，起草时实测，开工时复测）

- **规范语料：** `E0322`～`E0329` 共 60 条，已全部是 `mode: run`；指向 `S2.3-2` 的 26 条 `exec: skip` 已由 2a 清零。剩下 `E0329-P5`（纯 `.jni` 外部蓝图无实现体）一条 `exec: skip`，其余与 Arena 无关的 `exec: skip` 属 `gc` / `async`。所以计划里“全转 `run`”的语料部分基本已完成，本单只做核对与补缺。
- **35 号：** `A11-N1`（`E0322`）、`A12-N1`（`E0327`）、`A15-N1`（`E0322`）仍是 `mode=parse`，检查器已报出期望码；`A9-N1`（`gc`，门禁 `E0109`）、`A10-N1`、`A16-*` 属 `gc` 等后续切片。
- **`skip_gate --census`：** `gated` 全部单元 40、被接受单元 1（`gated/E0221`）；门禁内跳过按归属 `S2.3–S4.1` 4 处、`S3.4` 36 处。归属 `S2.3–S4.1` 的跳过点把 `gc` / `arena` / `shared` / `raw` 混在一起，例如 `verify/ownership_checker.ts` 的 `bind-ann`（:1385）、`E0214` 字段移出（:3153）、`E0221`（:4109），以及 `decl_check/context.ts` 的 `lastGatedOwner` 与 `GATED_CTOR_OWNER`。
- **矩阵：** `tools/soundness_matrix.ts`（E27 / E28 / E29）目前没有 Arena 形态格（句柄形态由 `S2.2-4` 加入）。
- **`fuzz.ts`：** 没有任何 Arena 生成算子（`S2.3-1a` 日志明确留给本单）。
- **已有的运行级格：** 2a 落地了反例运行级格 `ANV-1`～`ANV-8` 与 P-35 P1～P11、N19、T1～T5、T12、T12b；2b 的 `E41` 已做开 / 关消除差分。本单复用，不重做。
- **验收线留下的两项检查器偏严观察**（2a [第 2 次返工复核报告](../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md)“需留意事项”第 3 条，基线相同、规范未明写、未登记）：`p.get_mut()?.bump()`（默认轨可写借用作 `mut self` 接收者）报 `E0106`；`arena` 胖指针上 `p is null` 报 `E0345`。

## 必读

- next/04 全卷（重点 §2～§4、§6、§9）；[P-35](../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) §4～§7、附录 B；P-07 §3.3、§3.4；P-21 乙；
- 2a / 2b 设计卡 [`s2_3_2_arena_jrt_design.md`](../plan/archive/s2_3_2_arena_jrt_design.md)（反例运行级格、R3 一致性守卫、`ArenaEmitter` 单一出口）与两单验收报告；
- [35 号](../design/specs/tests/35_k0_axiom_examples.md) A11、A12、A15 各节与 §5、§6 状态表；
- 台账 [`D261`](../ledger/compiler.md#d261)；[`G-35`～`G-37`](../ledger/spec_gap_ledger.md)、[`T14`](../ledger/compiler.md)（不处理，只避开）；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 2、坑 5。

## 用户已定

- 2026-11-26：`S2.3-3` 本批开跑，前置第 1 单（`D267` + `D268`）；`D261` 并入本单；与 wave1b 第 3 单并行。

---

## 第 0 步（`STEP0_IMPL`，先不改代码）

建任务日志 `docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md`，在“第 0 步”一节写清：

1. **起点复测：** 上面“起点实测”的每个数字在本单起点重测一遍（规范语料 Arena 码条数与 `exec` 状态、35 号 Arena 条目、`skip_gate --census` 四类与归属、三个矩阵格数、`fuzz` 算子清单）。不一致的逐条写明。
2. **`gated` 清点：** 列出所有归属含 `S2.3` 或描述含 `arena` 的 `gated` 跳过点（文件:行、规则、触发它的单元）。逐个给方案：Arena 类型在这里应该得到什么精确判定（引规范条文）。目标是 Arena 部分全部改为精确判定、不再 `skip`；剩下的 `gc` / `shared` / `raw` 部分把归属改写成各自切片（如 `S2.4`、`S3.x`），不能留“`S2.3–S4.1`”这种含 `S2.3` 的区间。
3. **矩阵扩格方案（E27 / E28 / E29）：**
   - **来源：** `new arena(a) T` 得到的 `arena T`、`arena(mut) T`、`arena []T` / `arena(mut) []T`（含 `alloc_slice_fill`）、`arena str`（`alloc_str`）、默认轨 `get()?` / `get_mut()?` 借出的值、`@safe` 直访；
   - **中转：** 绑定（`val` / `var`）、实参（只读 / `mut` / `own`）、结构体 / 元组 / 定长数组字段、闭包捕获；
   - **去向与 kill 点：** `return`、存进外层位置、`own` 交出、域 `drop a` / 重绑 / 覆写之后再用、`mut BumpArena` 传参之后再用；
   - E27：Arena 借出值作为借用来源的逃逸格；E28：`arena T` / `arena(mut) T` / 普通值之间的转换与兼容格；E29：`E0322`～`E0329`、`E0202`（域锁）、`E0203` 等规则格。
   - 每类写清格数估计、期望怎么推（引条文）、接受格的 `jrt` 断言。接受格要求 `jrt` 干净（每个函数跑到 `pass`）。
4. **`fuzz.ts` Arena 算子方案：** 建域（`BumpArena.new`）、分配（`new arena(a)`、`alloc_slice_fill`、`alloc_str`）、默认轨借出（`get()?` / `get_mut()?` / `set`）、`@safe` 直访（语句级与块级）、域 `drop` / 重绑、`mut BumpArena` 传参。说明各算子如何保证生成体大多能过检，以及健全性判据（被接受的变异体在 `jrt` 上不得出现 `UAF` / `ARENA_STALE_ACCESS` 以外的未声明违例，口径与现有判据一致）。
5. **35 号翻转：** `A11-N1`、`A12-N1`、`A15-N1` 由 `parse` 改 `run`；M5 行其余条目逐条列去向（属 `gc` 等后续切片的不动）。同步 35 号 §5、§6 状态表。
6. **反例运行级验证（全量）：** Arena 相关全部反例（`E0322`～`E0329` 的 `N` 格，以及其他码目录里写 Arena 的反例，如 `E0202`、`E0203`、`E0211`、`E0214`）绕过检查器送进 `jrt`，按 `ref_exec` 归类：“`jrt` 独立捕获”口径为 `ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION`、`ArenaError.Invalid` / `ArenaError.Borrowed`、`ARENA_SLICE_BAD_LENGTH`、`UAF`、`READ_MOVED`、`illtyped`；轻微事件单列。已在 `ANV-1`～`ANV-8` 里的注明出处。捕获不到的按总计划 §5 判定是规则过严、反例写法问题还是 `jrt` 缺口，登记，不在本单改规则。
7. **`D261`：** 确认 `checkBind` 里对 `VarStmt` + `get()` 的保留分支与 `core/arena_access.ts` `classifyArenaGetRole`（`copy_slot`）的差异，给出删分支后的预期影响面（2a 的 R3 一致性守卫里“唯一允许不对称项”要随之删除）。
8. **两项偏严观察：** 逐字摘规范相关条文，判断 `p.get_mut()?.bump()` 与 `p is null` 在规范下是否合法：
   - 规范明写合法 → 属误拒，登台账新条目，写进“## 待裁定项”请用户定是否并入本单；
   - 规范没写明 → 登 `G-xx`，写进“## 待裁定项”；
   - 规范明写不合法 → 补反例语料守住，日志说明。
9. **台账扫描（坑 5）：** 用 `Arena`、`BumpArena`、`ArenaError`、`ARENA_`、`arena`、`S2.3`、`gated`、`fuzz` 检索 `docs/ledger/`（现行与归档），逐条标“本单处理 / 不相关 / 后续切片”。
10. **规模评估：** 超出单次实施时限（120 分钟）的，用 `NEED_HUMAN` 给出拆单方案（建议拆法：矩阵 + 35 号 + `gated` 一单，`fuzz` + 反例运行级验证一单）。
11. **“## 待裁定项”：** 上面第 8 条及任何拿不准的规范口径都列在这里；没有就写“无”。

## 编码实现（`IMPLEMENTING`）

按第 0 步核对通过的方案做，每项先红后绿（起点上先跑新语料 / 新矩阵格 / 新测试，红格数写进日志）：

1. **`gated` 清零：** Arena 部分改精确判定；其余改写归属。
2. **`D261`：** 删偏严保留分支，补 `var r = p.get()?; drop a; return r.kind` 正例（`jrt` 真跑），删 R3 一致性守卫里的对应不对称项。
3. **三个矩阵扩格**，漏报、误报为 0；新增格逐类列在日志里（每类多少格、接受多少格、期望码分布）。
4. **`fuzz.ts` Arena 算子**，逐算子“变异体 / 接受 / 拒绝 / 跳过”计数出现在输出里。
5. **35 号翻转与状态表。**
6. **反例运行级验证全量执行与归类**，逐格结论进日志；新增格进 `exec_tests` 或 `ref_exec`（按现有分工）。
7. **语料补缺：** 第 0 步核对出缺正例 / 反例的码补齐。
8. **台账：** 本单处理的条目追加状态轨迹；新发现新增条目（先核对现行与归档两份文件的最大 D 号）。

## `S2.3` 整体准出自检（G4，导出副本上跑，数字进日志）

- **常规：** 四个 `*-check`；`cd compiler && node tools/regress.ts` 全部通过、`--catalog` 一致（本单属阶段准出，命中[实施 SOP](../rules/implementation_sop.md) §5 例外，**另跑一遍 `regress --full`** 并记录）；`npm run typecheck` 0 错误；`patch_census`；`impact_scan`（门禁与 `--allow-vnext` 各一遍）。
- **准出指标：**
  1. `E34` 被接受单元 `capability` 0；`E36` 写入冲突 0；
  2. `skip_gate --census` 与起点对照：`capability` 0；`gated` 中归属含 `S2.3` 的清零；其余不上升；四类在全部单元与被接受单元里分列；
  3. 三个矩阵漏报、误报为 0；
  4. **两个没用过的种子**各跑 `fuzz --n 5000`，健全性缺陷 0。种子号写进日志，先查 `docs/orchestrator/batches/*/fuzz_seeds.json` 与历次报告，不能重复；
  5. 补丁指标对本单起点不增加，增加的逐项写理由。
- **撤回变异（每项至少一刀）：**
  - `gated`：任一 Arena 精确判定退回 `skip`，`census` 或对应语料变红；
  - `D261`：恢复保留分支，新正例转红；
  - 矩阵：去掉一类 Arena 形态的期望推导，对应格报“码不符”；
  - `fuzz`：关掉 Arena 算子，逐算子计数变化；
  - 35 号：`A15-N1` 期望码改错，转红；
  - 归类：`ARENA_STALE_ACCESS` 不算捕获，归类数字变化。
- **`impact_scan` 判据：** 新增拒绝只能来自 `gated` 改精确判定的 Arena 写法，逐条判断是程序本来违规还是规则写错，拿不准就停下；新增接受只来自 `D261`（`var r = p.get()?`）；其余变化逐条说明。
- **基线变化：** 规范语料、35 号、矩阵格数、`jrt_tests` / `exec_tests` 项数、`ref_exec` / `fuzz` 各类计数逐项写进日志；按 SOP 更新回测清单与 `regression_catalog.md`。

## 收尾（提案与计划状态）

- 实施方：P-35 卷首状态行、[提案总表](../design/specs/proposal/README.md)中 P-35 行，以及“批次 2B′ 对账表”里 P-07 §3.3、§3.4 与 P-21 乙三行，**在末尾追加**“实现完成（`S2.3-0`～`S2.3-3`），待独立验收”（只追加，不改原文）。
- 验收线通过时追加“已验收”。

## 不做什么

- 不做 `gc` / `shared` / `raw` 的放开与类型补全（只改写它们的 `gated` 归属）。
- 不改 `jrt` 的 Arena 运行期语义，不改 `E41` 消除判定器的两类前提；矩阵、`fuzz`、反例验证暴露 `jrt` 缺陷时登记，交验收线判断。
- 不处理 `G-35`～`G-37`、`T14`；不做阶段 4 C99 后端。
- 不修与本单无关的台账条目（`D264`～`D266` 配对比较、`D249`～`D252` 等）。
- 不缩小范围。工作量超出预期需要拆单的，先问用户。

## 需要停下来问（`NEED_HUMAN`）

- 第 0 步“## 待裁定项”非空；
- `gated` 改精确判定时，规范对某种 Arena 写法的期望不明确；
- 新算子在起点种子上的被接受变异体里出现健全性缺陷（本单引入的不能带病交，起点既有的按健全性红线分流规则处理）；
- `impact_scan` 出现判据外的新增拒绝 / 接受；
- 规模超出时限需要再拆。

## 完成标准

1. 准出指标 1～5 全部满足，撤回变异各自转红，结果写进日志。
2. `A11-N1`、`A12-N1`、`A15-N1` 为 `run` 且通过；Arena 码规范语料除确有理由的 `exec: skip`（逐条写理由）外全部真跑。
3. Arena 全部反例的运行级验证逐格有结论。
4. 门禁：同上“常规”；`node tools/preflight.ts --task T-20261126-s2-3-3-arena-closeout --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0。
5. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明。
6. 台账：`D261` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行改“待验收”。
7. 文档闭环：任务日志含“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261126-s2-3-3-arena-closeout`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261126-s2-3-3-arena-closeout` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：完成 S2.3-3 第 0 步起点复测、gated 逐点清点、矩阵/fuzz/35 号/反例验证/D261 完整设计卡并）

- **选择：** B（Q1 允许临时链式 get_mut()?.m() 并直接并入本单修复（含 arena/handle 双侧），Q2 维持 is null 限 T?，Q3 迁移 A11-P1 翻 run）；动作：resume（→ STEP0_IMPL）
- **说明：** Q1直接并入本单修复、Q2维持is null限T?、Q3迁移A11-P1翻run
- **拍板人与时间：** human，2026-11-26 16:09:37 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-26）

实施时一并做，不再折返重写第 0 步：

- 【G-39 临时接收者域锁（失败关闭）】基线实测：`val g: Node = p.get_mut()?; g.eat(own a)` 报 E0202（a.jn:10，“位置 a 仍有存活的 arena 派生借用 g”）；同语义的临时写法 `p.get_mut()?.eat(own a)` 目前只因 E0106 被拒（a.jn:16）。放开 E0106 之后，临时 get_mut 接收者没有绑定可挂域锁，会变成新增接受，属健全性口子。要求：临时 `p.get_mut()?.m(...)`、`s.get_mut()?[i].m(...)` 在“调用作用域”内同样持所属 BumpArena 的域借用位；实参里写 `own a`、`mut a`，或其他会销毁 / 可写出借所属域的位置时，与绑定形态给出同一结论（E0202）。handle 侧同理：`h.get_mut()?.m(own o)`，其中 o 是对应主柄，结论要与 `val g = h.get_mut()?; g.m(own o)` 一致。这一条要写进 FC-9 并补双侧反例语料与 E29 矩阵格。如果认为规范对“临时接收者调用期间域锁”的口径与此不同（例如按 30 号 / W2 S41 延迟释放放行），就停下来报 NEED_HUMAN，不自行择一。
- 【fuzz 规模与种子登记】设计卡 0.5 写的是 3 个种子 × N=300 再加 1 个种子 × N=500，与交接单准出指标 4 不符：交接单要求“两个没用过的种子各跑 `fuzz --n 5000`，健全性缺陷 0”。必须按交接单跑，小规模试跑只能作为附加数据。种子登记也要改：编排器 `tools/orchestrator/store.ts` 的 `allocateFuzzSeed` 是从本批次号段起点单调分配的，下一个会直接发 775151003；按 acceptance_sop.md，编排模式下全局 `docs/tests/fuzz_seeds.json` 不改。所以实施方自用的种子不要登记进全局表，要以 allocations 条目（phase 写 IMPLEMENTING，task_id 写本单）追加进本批次 `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json`，避免主控在 PREFLIGHT / ACCEPTING 复用同一号。
- 【E0221 残余未知类型的跳过记账】改成“只在 deferredIn(t) 时记 gated”之后，`hasUnknown` 为真但不属于 gc/shared/raw、heap dyn、类型形参（或含类型形参的非具体类型，按 core/02 第 259 行第 6 条合法）的残余情形，例如解析为 `unknown` 的类型，不得静默不记账：仍须经 `skip()` 记入 capability 或 reported，并在日志里说明被接受单元 capability 是否仍为 0。heap dyn 与类型形参的识别请在 E0221 现场局部完成；若改动共享的 `hasUnknown`（`borrow_cfg/types.ts:456`），须评估 `ownership_checker.ts` 第 772、1671、2945、3796 行另外 4 个调用点的影响，并写进 impact-predict。
- 【gated 归属写法】bind-ann（:1418）、E0214（:3189）、E0221（:4145）的说明串，以及 compat.ts:117、unprovable.ts:77/86/112、context.ts:218/721 的兜底串，能用 `deferredOwnerIn(t)` 或 `GATED_CTOR_OWNER` 给出精确切片（S2.4 / S3.3 / S4.1）的就用精确值；交接单 §0 第 2 条要求“改写成各自切片”，`S2.4–S4.1` 区间只作不可达兜底。撤回变异要按交接单至少做一刀：把一处 Arena 精确判定退回 skip，census 或对应语料转红。
- 【矩阵中转维度与期望推导】0.4 的 E27 中转只列了直用、绑定、结构体包裹、函数参数。按交接单 §0 第 3 条补齐：实参三态（只读 / mut / own）、元组字段、定长数组字段、闭包捕获；去向补 `own` 交出、`mut BumpArena` 传参之后再用；E29 补 E0203 规则格，以及上面第 1 条的临时 get_mut 接收者格。每一类写清期望码的推导函数（参照现有 `ILLEGAL_SRCS`、`xtypeLegal` 一类集中推导，不逐格硬编码），使“去掉一类 Arena 形态的期望推导、对应格报码不符”这刀撤回变异可做。
- 【反例运行级验证与规范回填收尾】(a) 0.7 干跑中 noConsequence 35、unrunnable 16、parse 5、gated 9、otherFault 1（E0325-N2 的 INDEX_OUT_OF_BOUNDS）各格，须逐条按总计划 §5 判定是规则过严、反例写法问题还是 jrt 缺口，并登记台账；不能只给分布数字。LEAK 作为新增捕获类别要单独列账，并在日志里说明它扩展了交接单列出的捕获口径。(b) G-39/G-40 属 spec_change_sop.md 的 B 级规范缺陷落地：在实施计划里列出规范触点清单并逐项打勾（next/04 §4.2、next/05 §4.1、core/02 §3.5 / §2.5 / §4.1、core/01 §6、next/00 §5.1），新正反例登记进 `regression_catalog.md`，`regress --catalog` 须一致。设计卡第 9 项还要补上交接单“收尾”要求：在 P-35 卷首、提案总表与 2B′ 对账表三行末尾追加状态。(c) impact-predict 里的 `expected_other_change` 列的是 .md 文件，而 impact_scan 只比 .jn/.jni，这一项不起作用；如果 G-39 的规范回填或语料改动触及既有 .jn 文件，必须补进清单。

---

## 完成情况汇总

- **实施状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支**：`agy-code` / `orch/T-20261126-s2-3-3-arena-closeout`
- **任务日志**：[`docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md`](../log/tasks/T-20261126-s2-3-3-arena-closeout.md)
- **核心产出（全部为提交态实测）**：
  1. **`gated` 清零（根本解决）**：删除 `skip_audit.ts` 中 `arena`/`BumpArena` 的 `S2.3` 归属，更新 `decl_check/{context,unprovable,compat}.ts` 与 `ownership_checker.ts` 为精确切片归属（`S2.4–S4.1` 仅作不可达兜底），根治 `E0221` 误将 `heap dyn` 与含类型形参的非具体类型记入 `gated`；`skip_gate --census` 实测 `gated 31 / 0`（`S2.3` 归属 `0`、接受单元 `gated` `0`、接受单元 `capability` `0`）。
  2. **`D261` 修复（根本解决）**：移除 `ownership_checker.ts` `checkBind` 对 `VarStmt` + `get()` 的偏严域锁保留分支，完全收敛至单一真值源 `core/arena_access.ts` `classifyArenaGetRole`（`copy_slot`），更新 `jrt_tests.ts` 零非对称守卫并新增正例 `E0202-P26.jn`；[`docs/ledger/compiler.md`](../ledger/compiler.md) `D261` 已标“待验收 / 已修，待独立验收”。
  3. **`G-39` 与 `G-40` 规范回填与双侧落地（按用户决策 Q1 选 B + 第 0 步核对补充 #1，根本解决）**：
     - `G-39`：允许临时链式 `p.get_mut()?.m(...)`、`p.get_mut()?.f.m(...)`、`s.get_mut()?[i].m(...)` 与 `h.get_mut()?.m(...)`、`h.get_mut()?.f.m(...)` 作调用作用域可写 `mut self` 接收者，在 `checkCallModes` 补齐调用期域锁 / 主柄锁（`E0202`）与 `mut` 实参 `arenaDomainLockHit` 防线，同步修复 `call_sig.ts` 消除只读 `ro.get_mut()?.bump()` 级联 `E0348`；回填 `next/04 §4.2`、`next/05 §4.1`、`core/02 §3.5`；新增 13 条正反例（`E0106-P17/P18/N60-N63`、`E0202-N100-N103`、`E0324-N14`、`E0325-N4`、`E0211-N77`）；
     - `G-40`：维持 `null` / `some(...)` 模式仅限 `T?`（`arena`/`handle` 报 `E0345` 并补 `== null`/`!= null` 提示）；回填 `core/01 §6`、`next/00 §5.1`（并跑 `grammar-sync` 刷新生成物）、`next/04 §4.1`、`next/05 §1.1`；新增 4 条双侧反例（`E0345-N346-N349`）；
     - [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) `G-39`/`G-40` 已标“已回填并实现，待独立验收”。
  4. **三张健全性矩阵扩格（+180 个 Arena 格，含集中期望推导函数与 `jrt` 精确断言）**：`E27` 1206 格（+37 `AV/`）、`E28` 3301 格（+72 `AT/`）、`E29` 920 格（+71 `AL/`+`AR/`），0 mismatch、0 anomalies。
  5. **`fuzz.ts` 10 个 Arena 算子与两颗 `N=5000` 新种子**：`775151007`（3689 变异体，531,085 步，缺陷 0/0，R5b 0）与 `775151008`（3689 变异体，596,730 步，缺陷 0/0，R5b 0），全 10 个 Arena 算子均触发，种子已登记至批次 [`fuzz_seeds.json`](../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json)（未改动全局 `docs/tests/fuzz_seeds.json`）。
  6. **35 号公理示例全翻 `run`**：`A11-N1`、`A11-P1`（迁 `: Node` + `rt=A11-P1` 运行级驱动）、`A12-N1`、`A15-N1` 全部由 `parse` 翻为 `run`，`k0_axiom_examples.ts` 实测 `run 41/41` 通过、`gap 3`、`parse 30/30`。
  7. **反例运行级验证全量（`ref_exec.ts --neg-arena`）**：110 条 Arena 反例（实跑 96、门禁 9、解析 5），捕获 35（含新增 `LEAK` 5 条单独列账）、其他违例 0、仅轻微事件 0、别的故障 1、无后果 44、不可执行 16；补 `exec_tests.ts` `ANV-9`/`ANV-10` 与别名 `@safe` 正例；全量逐条归因见任务日志。
  8. **提案与计划状态收尾**：已按要求在 P-35 卷首、提案总表 P-35 行及 2B′ 对账表 `P-07 §3.3`/`§3.4`/`P-21 乙` 三行末尾追加“实现完成（`S2.3-0`～`S2.3-3`），待独立验收”；更新 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md)。
  9. **门禁与撤回变异**：`regress.ts` 41/41 全绿、`regress.ts --catalog` 309/309 一致、`preflight.ts` 退出码 0、`docs_audit.ts` 0 失效链接、5 刀撤回变异全部转红。

## 验收结论

- **结论：** 待用户裁定
- **验收线 / 日期**：`claude-acceptance`，2026-11-26；验收对象 `3f9d75e4`
- **报告**：[`2026-11-26_s2_3_3_arena_closeout_acceptance.md`](../tests/2026-11-26_s2_3_3_arena_closeout_acceptance.md)（探针目录 `2026-11-26_s2_3_3_arena_closeout_acceptance_probes/`）
- **通过的部分**：`regress --full` 41/41、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `775151009` 健全性缺陷 0/0；gated 清零、D261、G-39 放开部分、G-40、矩阵 +180 格、fuzz 10 个算子、35 号 4 条翻 run、110 条反例归类均独立核对通过；7 刀撤回变异全部转红；14 组五维留出探针结论一致。
- **待裁定（阻塞收尾）**：
  1. 句柄临时 guard（`o.get_mut()?.eat(own o)`、`o.get()?.reat(own o)`）现报 `E0202`，与 next/05 §3.5 第 6 条、core/02 §4.3 第 1 条“临时 guard、`mut` 传递不加锁，走运行期 Deferred”明文冲突；jrt 实测为 pass + Deferred 轻微事件。
  2. Arena 派生借用（临时接收者、`val g = p.get()?` / `get_mut()?` 绑定、切片视图）存活期间 `f(mut a)` 交出所属 `BumpArena` 现报 `E0202`，基线接受、规范未写（next/04 §4.2 只列重绑定 / `drop` / 覆写）；jrt 实测基线 pass。
- **台账 / 提案**：本轮未追加“已验收”。

---

## 人工决策记录（Q2：S2.3-3 Arena 收口的主体交付独立核对通过（regress --full 41/41、7 刀撤回变异全部转红、）

- **选择：** A（对齐现行规范：撤掉句柄临时 guard 的主柄位置锁和 mut 实参的 Arena 域锁检查（保留 Arena 临时接收者 + own a / drop 的 E0202），E0202-N102/N103 改为正例或删除，同步调整 E27 kill_mut_arg 与 E29 对应矩阵格，规范 core/02 §3.5 的“调用期持借用锁”措辞注明是运行期锁）；动作：resume（→ IMPLEMENTING）
- **说明：** 按现行规范对齐：撤掉句柄临时guard静态锁与mut a域锁检查，保留Arena临时接收者own a/drop的E0202
- **拍板人与时间：** human，2026-11-26 17:25:43 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q2.md`

---

## 完成情况汇总（返工）

- **实施状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支**：`agy-code` / `orch/T-20261126-s2-3-3-arena-closeout`
- **返工依据**：用户决策 Q2 选 A（[`T-20261126-s2-3-3-arena-closeout_Q2.md`](../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q2.md)）
- **核心改动（全部为提交态实测）**：
  1. **撤掉 `mut` 实参的 Arena 域锁检查（根本解决）**：删除 `ownership_checker.ts` `checkArg` `mut` 分支的 `arenaDomainLockHit` 拦截，对齐 `next/04 §4.2` 与 `next/05 §3.5` 第 6 条。
  2. **撤掉句柄临时 guard 的静态主柄位置锁（根本解决）**：删除 `ownership_checker.ts` `checkCallModes` 中 `<temp_recv>` 的 `guardSrc` 收集，仅保留 Arena 临时接收者的 `arenaDomainLock`（`p.get_mut()?.eat(own a)`、`s.get_mut()?[0].eat(own a)`、`p.get()?.reat(own a)` 仍报 `E0202`；句柄临时 guard 对齐 `next/05 §3.5` 第 6 条与 `core/02 §4.3` 第 1 条不加静态锁，冲突走运行期 `Deferred`）。
  3. **规范措辞对齐**：更新 `core/02 §3.5`（注明“调用期持运行期借用锁并在出口释放”并对齐三处静态锁定边界）及 `next/05 §4.1`；[`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) `G-39` 状态列只追加返工记录。
  4. **语料与矩阵同步**：删除 `E0202-N102`/`N103` 并迁为可运行正例 `E0202-P27`/`P28`（保留 `E0202-N100`/`N101`）；更新 `E27` `deriveArenaViewExpect` `kill_mut_arg`（`AV/kill/str_get/mut_arena`、`AV/kill/slice_get/mut_arena`）与 `E29`（`AR/g39/arena_temp_lock_mut_a`、`AR/g39/handle_temp_lock_own_o`）为接受并做 `jrt` 精确返回值断言；同步 `regression_catalog.md`。
  5. **实测门禁与复核**：验收探针 `h06b`/`h06_handle`/`h13_mutarg` 零诊断、`h14_view_mutarg` 零 `E0202`；撤回变异 `MUT-R1` 使 `E0202-N100`/`N101` 翻红；`regress.ts` **41/41**（`E27` 1206/接受 386、`E29` 920/接受 359、`E23` 接受干净 457 缺陷 0/0、`E34` `S3.4: 31` `capability: 0`）、`regress.ts --catalog` **309/309** 一致、`ref_exec --neg-arena` 109 条 0 未分类违例、`docs_audit.ts` 0 失效链接、`preflight.ts` 全项通过。

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-11-26；验收对象 `0118a5d2`
- **报告**：[`2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md`](../tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md)
- **要点**：返工按用户决策 Q2 选 A 撤掉句柄临时 guard 静态锁与 `mut` 实参 Arena 域锁，保留 Arena 临时接收者 + `own a` / `drop` 的 `E0202`；`regress --full` 41/41、新种子 `775151010` 健全性缺陷 0/0、`impact_scan` 预测外 0；首轮 14 组留出探针重跑全部符合新口径，2 刀撤回变异转红。
- **台账 / 提案**：`D261`、`G-39`、`G-40` 与 P-35 卷首、提案总表已追加“已验收（报告 2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md）”。

---

## 人工决策记录（Q3：预演合并冲突）

- **选择：** retry；动作：resume（→ MERGE_GATE）
- **说明：** 人工 retry
- **拍板人与时间：** human，2026-11-26 17:50:04 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q3.md`
