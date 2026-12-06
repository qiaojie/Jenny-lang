# T-20261202-d332-release-abort：`D332` 收口——`gcRelease` 归零级联析构遇二次可恢复故障立即升格中止（规范与 `jrt` 同批）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261202-d332-release-abort`，一单，**带第 0 步**。也可以在本地独立 worktree 手动执行，再交独立验收。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 2 收尾（Wave 2 出口核对前置单，见该计划 §5.1）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261202-d332-release-abort`。起点须已含 `S2.7-2`（`8c52f119`）。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **结构设计卡：** 不单独交；由第 0 步设计卡承担（写在任务日志开头）。
- **规范变更级别：** B（规范缺陷：规范与编译器不一致，已经用户裁定），按 [规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步同批落地。只改措辞澄清，不改真值源、不新增诊断码。
- **落地的提案：** 无。
- **台账：** 关闭 [`D332`](../ledger/compiler.md#d332)。

## 用户已定

- **`D332` 统一为“二次故障立即升格中止”**（用户 2026-12-02）：`gcRelease` 归零级联析构（`destroyQueue` 排空循环）在故障拆除态下再遇可恢复级故障时，与 `core/04 §7.6`、`next/02 §11.3` 第 4 步、`next/03 §12` 三层续点、`B3` `K7-D4` 及 `S2.7-1` `gcCollectCycles` 同一口径：**立即升格为致命级 `FAULT_DURING_TEARDOWN` 并中止**——不再继续当前对象剩余字段的析构，不再处理队列里其余对象，不运行任何后续用户钩子。不保留“继续排空”的差异。
- **首次故障的处置不变**：`next/03 §4.2` 末段四步的第 1、2 步（完成 `cur` 剩余字段析构并入待归还队列、转入故障拆除态）和“在拆除态下继续排空”保持现状；本单只改“拆除态下再次故障”这一支。
- **单一判定入口**：`S2.7-2` 已把“在途故障续抛”与“新二次故障”的区分收敛到 `jrt.ts` `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 与 `gc_rt.ts` `recordTeardownFault`（`D333` 已验收，根本）。本单不得再写第三套判定。

## 0. 第 0 步（写在任务日志开头，核对线放行后才编码）

按 [实施 SOP](../rules/implementation_sop.md) §4.2 设计卡四项要求写，含 `## 待用户裁定项`（没有写“无”）与 `## 请验收线确认项`。至少回答：

1. **现状核对（附实时 `HEAD` 的 `文件:行号`）**：`gc_rt.ts` `gcRelease`（起草时 `:758-850`，二次故障分支 `:822-828`，循环继续排空）；`jrt_tests.ts` 锁住“继续排空”的用例（起草时 `:3502-3527` 第 4 组“清理中二次钩子故障 → … 残余对象全部收尾”，断言 `leaf` 被置 `DEAD`）；`gcCollectCycles` 与 `recordTeardownFault` 的二次故障即停实现（起草时 `gc_rt.ts:2911-2921`、`:3095-3135`）；**全仓扫一遍其余“排空析构队列 / 待析构工作集”的循环**（如 `drainDestroyQueue`、`dropValue` 记录清扫分支、`endGcDomain` 各步），逐处标明遇二次故障时是“立即中止”还是“继续”，凡“继续”的都列入本单改动清单或写明不改的规范依据。
2. **中止后的确定状态**：写清升格那一刻 `cur`（已置 `DEAD`、字段析构到一半）与队列中其余对象（`rc = 0`、弱项已失效、未置 `DEAD`）分别处于什么状态、放在哪里；`destroying` / `inFinalizer` / `teardownFaulting` / `inFlightTeardownFault` 如何复位。要求：之后 `jrt` 走致命关域路径时，0 审计报告、0 `UAF` / `DOUBLE_DROP` 误报，不对未完成对象宣称已清理（对齐 `next/03 §12`“未完成的项按确定规则保留并记录诊断，不宣称全部完成”）。给出“保留在 `destroyQueue` 由致命关域按残余处理”与“转入某个确定的残余集合”两种落点中的选择及理由；若两者都与现有致命关域路径冲突，列入 `## 待用户裁定项`。
3. **判定复用方案**：`gcRelease` 二次故障分支如何改为复用现有单一判定入口（`recordTeardownFault` 或经 `GcHost` 回调到 `isSecondRecoverableTeardownFault`），保持 `gc_rt.ts` 不导入 `jrt.ts` 的方向约束（`E43` / `JRT-INV-1`）。
4. **规范措辞**：给出 [`next/03 §4.2`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 末段“钩子故障”第 3 步的改写原文（建议在“其间再有故障按 core/04 §7.6 处置”后补“：升格为致命级 `FAULT_DURING_TEARDOWN` 后立即中止，不再析构当前对象的剩余字段与队列中其余对象，未完成项按 §12 三层续点的规则保留并记录诊断”），以及是否需要同步 `runtime/04 §3` 的相应描述（起草时 `runtime/04` 未写二次故障继续排空，预计不改；以实测为准）。
5. **可观察变化清单**：逐条列出改期望的现有用例（预计只有 `jrt_tests.ts` 第 4 组 `leaf` 的 `DEAD` 断言与 `endGcDomain().residual` 断言），以及 `E18` / `E20` 计数变化。**除这一组外还有其他已验收用例要改期望的，列入 `## 待用户裁定项`。**

## 1. 必读

- 规范：[`next/03`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §4.2（含末段钩子故障四步）、§4.3、§12；[`core/04 §7.6`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)；[`next/02 §11.3`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 第 4 步。
- 台账：[`D332`](../ledger/compiler.md#d332)、[`D333`](../ledger/compiler.md#d333)。
- 形式化：[`formal/tla/README.md`](../../formal/tla/README.md) §5 `K7-D4`。
- 前序报告：[`S2.7-1` 返工复核](../tests/2026-12-01_s2_7_1_fallback_trace_acceptance_rework.md)、[`S2.7-2` 返工复核](../tests/2026-12-01_s2_7_2_domain_end_acceptance_rework.md)（“需留意事项”第 1 条与撤回变异 `MR4`：`gcRelease` 返工改动没有单独测试锁住，本单补锁）。

## 2. 要做什么

1. **规范**：按第 0 步第 4 条改 `next/03 §4.2` 末段第 3 步措辞（同批改 `§4.2` 代码示意里的注释，如有）；不改其他卷。
2. **`jrt`**：改 `gcRelease` 二次故障分支为立即升格中止，复用单一判定入口；第 0 步扫描列出的其他“继续排空”循环同口径修改。中止后的状态按第 0 步第 2 条落地。
3. **测试（`E18`）**：
   - 改写 `jrt_tests.ts` 第 4 组：断言 `FAULT_DURING_TEARDOWN`、`leaf` **未**被析构（钩子未运行、未置 `DEAD`）、域状态复位，且之后的致命关域路径 0 审计报告、0 `UAF` / `DOUBLE_DROP`；
   - 新增“在途故障续抛不误升格”与“级联内新二次故障在 `gcRelease` 这一层就升格”两条用例，锁住 `S2.7-2` 返工的 `gcRelease` 进出保存 / 恢复外层故障拆除态（对应 `S2.7-2` 复核 `MR4`）；
   - 新增“首次故障后继续排空”的正向用例仍通过（首故障口径不变）。
4. **台账**：`D332` 状态轨迹追加“已修复（根本，本单，待独立验收）”。

## 3. 不做什么

- 不改首次可恢复故障的处置口径；不改 `gcCollectCycles`、域结束第 2～7 步的已验收语义（发现缺陷可修，标明修法性质并补锁；要改已验收口径就停下）。
- 不改真值源、诊断码、`formal/`（含向量）、`tools/orchestrator/`、`golden_stream` schema；不新增常驻回归编号。
- 不顺手处理 `D334`（`run.ts` 驱动绕检变异体的复合根审计误报，基线既有、根因独立）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步 `## 待用户裁定项` 非空。
- 除 `jrt_tests.ts` 第 4 组外，现有测试或语料必须改期望才能通过。
- 中止后的残余对象与现有致命关域路径冲突，需要改 `S2.7-2` 已验收的域结束口径。

## 5. 完成标准

1. **影响面**：`impact_scan` 0（不改检查器）；四个 `*-check` 零漂移；`E18` / `E20` 计数变化逐项解释。
2. **回归**：`cd compiler && node tools/regress.ts` 全绿，`--catalog` 一致；`npx tsc -p .` 与 `npm --prefix tools run typecheck` 为 0。按 SOP §5 本单不跑 `--full` / `--with-cli`，由主控 PREFLIGHT 代跑。
3. **新种子 `fuzz`**：从本批次 `docs/orchestrator/batches/B-20261202-d332-release-abort/fuzz_seeds.json` 号段取未用种子并追加进 `allocations`（`phase: "IMPLEMENTING"`）；`node tools/fuzz.ts --n 3000 --seed <新种子> --show 0` 默认档与 `--gc-audit=stress` 各一次，健全性缺陷 0、`auditDefects` 0。
4. **撤回变异（导出副本上做，每刀必红，记输出行）**：
   - **V1**：二次故障分支恢复为“记下升格后继续排空”（即 `D332` 原行为）；
   - **V2**：二次故障分支不升格、只按首故障续做；
   - **V3**：`gcRelease` 不保存 / 恢复外层故障拆除态（`S2.7-2` 复核 `MR4` 那一刀）；
   - **V4**：中止后不复位 `destroying`（后续 `release` 全部提前返回）。
   每刀写明被哪条用例抓到。
5. `node tools/preflight.ts --task T-20261202-d332-release-abort --base origin/develop` 退出码 `0`。
6. **闭环**：补全任务日志（含第 0 步设计卡、修法性质判定、`## 需留意事项（告知）`、`## 流程摩擦`）；交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **口径一致**：独立构造“`gcRelease` 级联内二次故障”“`gcCollectCycles` 清扫内二次故障”“域结束第 5 步内二次故障”三类探针，三者都在二次故障处立即中止、故障名一致、未完成对象未被宣称清理。
- **无第三套判定**：二次故障判定只走单一入口。
- **规范同批**：`next/03 §4.2` 措辞与实现一致；没有改其他卷。
- **影响面**：可观察变化只限第 0 步列明的用例；新种子 `fuzz` 两档无新缺陷；`regress --full --with-cli` 全绿（主控代跑）。
- **台账**：`D332` 判“已验收”时在状态轨迹追加，并把总览行状态改为“已验收”。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261202-d332-release-abort` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【必做，防止诊断重复记录】按设计卡，gcRelease 中止时经 commitTeardownFatal 记一次诊断，只在第一次转入 Fatal 时记；但另外两处已有代码不检查这一点、照样再记：jrt.ts:3838 unwindForFaultTeardown 的 catch，以及 jrt.ts:2026 syncCursorFromSweepStep 遇到 Fatal 时都会调 emitTeardownDiag。emitTeardownDiag 只对 cursor.diagnostics 去重，写黄金事件流 goldenRecorder 时不去重。所以第 1 步退栈展开、第 2.2 / 5 步清扫里一旦发生 gcRelease 中止，fault 级 diag_event 会记两次。修法二选一，要写进日志：让这两处也走 commitTeardownFatal 的“首次转入才记”判断；或者 gcRelease 只在 cursor.phase 原为 Idle 时记。不论哪种，已验收用例的黄金事件流必须逐字不变。另补 3 条探针，各断言 fault 级 diag_event 恰好 1 条：(a) 第 1 步退栈时 gc 局部连锁析构遇二次故障；(b) 域结束第 2.2 步清扫中，非 gc 字段的钩子释放了一个临时 gc 对象，连锁析构遇二次故障；(c) 第 2.1 步句柄载荷中的 gc 连锁析构遇二次故障。
- 【口径说明】正常执行期 gcCollectCycles 中止时（gc_rt.ts:3070）只抛 fatalFault，不写 teardownCursor、不记诊断；本方案的 gcRelease 会写 Fatal 并记诊断。按交接单 §3 不改 gcCollectCycles；但请在任务日志“需留意事项”写明这处差异及理由（gcRelease 写 Fatal，是为了让直接调用后的 endGcDomain 跳过第 2.1～7 步），并保证两条路径的故障名一致、claimedFullCleanup 都为 false，供验收时做“口径一致”三类探针。
- 【升格报错要带原故障名】按 core/04 §7.6 C-45“诊断中记录原故障名”，gcRelease 新升格的 FAULT_DURING_TEARDOWN 报错信息里要带“原故障 <err.fault>”，写法与 dropValue / recordTeardownFault 现有格式一致。现行 gcRelease 的升格信息不带原故障名。
- 【规范措辞，仍属 §4.2 澄清范围】改 next/03 §4.2 第 3 步时，同时澄清紧随第 4 步的“否则当前对象既未析构完、也未进待归还队列……destroying 卡在 1”一句：写明它指首次故障直接展开、离开循环的情形。否则读者会把新增的致命中止终态（cur 不进待归还队列、队列中其余对象不析构）当成这句说的缺陷。另外写明致命中止时 destroying 同样会复位。不改其他卷。
- 【第 4 组用例构造】要断言“队列中尚未出队的兄弟对象未置 DEAD、rc=0、仍在 destroyQueue”，需改造现有用例：例如给 BoomA 加第二个 gc 字段 sib，使 b 出错中止时 sib 已入队、尚未处理。用例里要固定字段析构顺序，保证结果确定；改造只限 jrt_tests.ts 第 4 组，不碰其他已验收用例。
- 【答复请验收线确认项】第 1 项确认：判定入口集中到 gc_rt.ts 并抽出 commitTeardownFatal，符合交接单“单一判定入口、不导入 Runtime”；实现后用 grep 自证 gcRelease 中 prevTeardownFaulting 判定式与 escalatedTeardownFault、dropValue 中 escalated 与 sweepState 分叉均已清零。recordTeardownFault 仍按 faultCount 判首次/二次（S2.7-2 已验收的 K7 语义），不要改成别的判定。第 2 项确认：两项小修都满足 SOP §4.3 的 4 项门槛，可同批落地；但设计卡新增用例只覆盖了自身致命故障一项，还要补一条锁 prevInFinalizer 的用例（清扫期钩子内释放临时 gc 对象后，同一对象后续字段再出错仍按拆除故障处理），并加一刀撤回变异：finally 改回硬清 inFinalizer=false，这刀必须让该用例变红。第 3 项确认：residual 只在 Fatal 终态下放宽到 rc=0 的未 DEAD 对象；cur 已置 DEAD，按 next/03 §4.3 #1 不计入 residual，与“不宣称全部完成”不冲突，由 claimedFullCleanup=false 体现；实现后实测核对：现有 Fatal 用例的 domain_end residualCount 黄金值零变化。

---

## 完成情况汇总（agy-code，2026-12-02）

- **状态：** 🔎 自检通过，待独立验收
- **提交：** `d894628e`（第 0 步设计卡）、`6700dfc2`（主实现与规范/测试/台账/批次 fuzz 种子）、`a8516e8d`（补强 V3b 外层拆除态恢复锁）；随后落地日志与本汇总提交。
- **交付内容：**
  1. **规范（`next/03 §4.2`）**：澄清末段钩子故障第 3 步（二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN` 中止、不再析构剩余字段与队列、未完成项按 §12 保留并记录诊断，自身致命故障照报原名即停）、第 4 步（致命中止同样复位 `destroying`）与说明句适用范围；未改其他卷。
  2. **运行时（`gc_rt.ts` / `jrt.ts`）**：将 `isSecondRecoverableTeardownFault`、`markInFlightTeardownFault` 与 `commitTeardownFatal`（首次转入 `Fatal` 才发诊断，覆盖全运行时 5 处致命落点）收敛至 `gc_rt.ts`；改写 `gcRelease` 并合并 `dropValue("rec")` 清除 `D332` 旧排空分支（`grep` 自证零残留）；保存/恢复 `prevInFinalizer`；`endGcDomain()` `Fatal` 终态 `residual` 纳入滞留 `destroyQueue` 的未 `DEAD` 对象。
  3. **测试（`E18` / `E20`）**：改写 `jrt_tests.ts` 第 4 组（加 `sib` 兄弟对象、双审计档 `off`/`stress` 断言 0 审计报告与残余保留），新增 `E18` #134（多字段二次故障、自身致命 `OUT_OF_MEMORY`、在途故障续抛、`MR4` V3a/V3b、首次故障对照、`prevInFinalizer` V5）与 #135（三路径 `fault` 级 `diag_event` 恰好 1 条去重锁），新增 `E20` #155 端到端 `.jn` 双审计档用例；同步更新 `regression_catalog.md` 与 `D332` 台账轨迹。
- **实测结果（提交态导出副本）：**
  - `node tools/regress.ts`：**44 / 44 通过**（`E18` 135 passed、`E20` 155 passed、`E19` tsc 0 错误、`E37` 15/15、`E43` 0 违规）；`--catalog` 309 / 309 一致；`npm --prefix tools run typecheck` 0 错误；
  - `patch_census.py`（对比 `origin/develop`）：`66 / 27 / 9 / 277 / 125 / 41 / 10`（全 7 项增量为 0）；
  - 新种子 `fuzz`（`seed = 377809000`，登记在 `docs/orchestrator/batches/B-20261202-d332-release-abort/fuzz_seeds.json`）：默认档与 `--gc-audit=stress` 均 0 健全性缺陷、0 审计缺陷、R5b 0；
  - 撤回变异（导出副本，测完即删）：**V1 / V2 / V3a / V3b / V4 / V5 共 6 / 6 精准变红**；
  - 修法性质：根本 4 项、补丁 0 项、临时措施 0 项。详见 [`docs/log/tasks/T-20261202-d332-release-abort.md`](../log/tasks/T-20261202-d332-release-abort.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-02；验收对象 `62ae95c1`；报告 [`2026-12-02_d332_release_abort_acceptance.md`](../tests/2026-12-02_d332_release_abort_acceptance.md)，留出探针 [`2026-12-02_d332_release_abort_probes/`](../tests/2026-12-02_d332_release_abort_probes/README.md)。
- **实现核对：** 16 条留出探针（五维 + 三路径口径一致）全部符合用户裁定；修法 6 项均判根本；无第三套判定；规范只改 `next/03 §4.2`；本单健全性缺陷 0。
- **退回原因（漏测）：** `gcRelease` 本层二次故障分支没有测试锁住——撤回该分支（M1）或去掉该分支的 `commitTeardownFatal`（M7）后，`E18` 135 条、`E20` 155 条全绿；只有带 `drop` 钩子的 `gc` 枚举载荷（探针 H16）能到达该分支，撤回后原样复现 `D332` 且宣称完整清理。另外 `E20` #155 在 merge-base 基线上同样通过，不区分新旧行为。
- **返工清单：**
  1. 新增用例让钩子故障不经 `dropValue("rec")`、直达 `gcRelease` catch（如带 `drop` 钩子的 `gc` 枚举载荷），断言故障名、原故障名、队列其余对象未析构、`cur` 不入 `pendingFree`、`Fatal`、`claimedFullCleanup=false`、fault 级 `diag_event` 恰好 1 条；实测 M1、M7 两刀变红并记输出行。
  2. 改正 `E20` #155：内联 `new gc` 构造使子对象 `rc = 1`、真正经 `destroyQueue` 排空，改正注释，并在日志写明该用例在基线上会失败。
  3. 改正任务日志 §2.3 V1 描述（实际撤回的是整段 catch），补记 M1 / M7。

---

## 完成情况汇总（返工）（agy-code，2026-12-02）

- **状态：** 🔎 自检通过，待独立验收
- **返工提交：** `2f9fbd1e`（测试锁补强与清单/台账同步；实现代码零改动）；随后落地本返工日志与汇总提交。
- **返工清单落实：**
  1. 新增 `E18` #136（带 `drop` 钩子的 `gc` 枚举载荷直达 `gcRelease` 本层二次故障分支，覆盖 `off` / `stress` 双档与外层拆除态子用例），逐条断言 `FAULT_DURING_TEARDOWN` 与“原故障 `ENUM_SECOND_FAULT`”、队列其余对象 `sib` 未运行/未置 `DEAD`/`rc=0`/留在 `destroyQueue`、`cur` 不在 `pendingFree`、`teardownCursor.phase === "Fatal"`、`claimedFullCleanup === false`、`fault` 级 `diag_event` 恰好 1 条。
  2. 导出副本实测 **M1**（`gcRelease` 本层二次故障分支改按首故障续排 → `exit_code=1`，`actual: 'ENUM_SECOND_FAULT', expected: 'FAULT_DURING_TEARDOWN'`）与 **M7**（该分支去掉 `commitTeardownFatal` 只抛 → `exit_code=1`，`actual: 'Idle', expected: 'Fatal'`）两刀均精准变红。
  3. 改正 `E20` #155：改用内联 `new gc` 构造（子对象 `rc=1` 真正经 `destroyQueue` 排空）并同组补入带 `drop` 钩子的 `gc` 枚举载荷端到端用例（`compileChecked` 零诊断前置、`normal` / `stress` 双档）；merge-base（`origin/develop = 9ec7f5e6`）导出副本实测对照证实基线 `second_fault_aborts` 跑 4 次钩子（`HEAD` 2 次）、`enum_hook_second_aborts` 跑 3 次钩子（`HEAD` 2 次），在基线上明确失败。
  4. 改正任务日志 §2.3 V1 描述并补记 M1 / M7 与基线对照实测；同步 `regression_catalog.md`（`E18` 136、`E20` 155）与 `D332` 状态轨迹（只追加）。
- **返工提交态实测（`HEAD = 2f9fbd1e` 导出副本）：** `node tools/regress.ts` **44 / 44 通过**（`E18` 136 passed、`E20` 155 passed、`E19` tsc 0 错误、`E37` 15/15、`E43` 0 违规）；`--catalog` 309 / 309 一致。详见 [`docs/log/tasks/T-20261202-d332-release-abort.md`](../log/tasks/T-20261202-d332-release-abort.md) §5。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-12-02；验收对象 `6d9c585c`；报告 [`2026-12-02_d332_release_abort_acceptance_rework.md`](../tests/2026-12-02_d332_release_abort_acceptance_rework.md)。
- **返工项：** 三条全部落实。`E18` #136 直达 `gcRelease` 本层二次故障分支，验收线复测撤回变异 M1、M7 均精准变红；改写后的 `E20` #155 放到基线上会变红（二次故障 4 个钩子，期望 2 个），能区分新旧行为；日志 V1 描述已改正。运行时代码本轮零改动，首轮修法判定（根本）不变。
- **fuzz 异常项：** 种子 `377809002` 的 1 条审计缺陷属已登记的 `D334`（检查器已拒变异体，绕过检查器强跑时驱动持有槽复合根未摘除），merge-base 基线逐字复现，与本单无关，不计入；已在 `D334` 状态轨迹补记。
- **台账：** `D332` 追加“已验收（根本）”，总览状态改为“已验收”。
