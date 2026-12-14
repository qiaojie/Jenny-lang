# T-20261126-d287-d164-call-moved-tuple-cmp：`D287` 释放或移交 `heap fn` 闭包后再调用，检查器漏报 + `D164` 字面量元组作比较操作数崩溃 / 误报

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261126-wave1-tail` 第 1 单，无依赖。同批第 2 单 `P-29` 第一步依赖本单合入（两单都改 `ownership_checker` / `borrow_cfg` 一带，串行）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261126-d287-d164-call-moved-tuple-cmp`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 本单不走 `STEP0_IMPL`（`step0_required: false`），但必须**先在任务日志里写根因定位和正交扫描结果，再写用例跑红，最后改代码**（铁律 4）。
- **规范变更级别：** 两项都不改规范。`D287` 按现行 core/02 修：已 `drop` 或已 `own` 移交的绑定处于 `Moved`，再使用报 `E0201`，被调表达式也是一次使用。`D164` 按现行 core/01 §1.4、next/01 §1.2 修：元组按分量满足 `Eq` / `Ord`，字面量元组与带类型的元组绑定结论应一致。
- **结构设计卡：** 不适用。
- **落地的提案：** 无。
- **两项根因无关**，放一单是因为都小、都排在 `P-29` 之前（`D164` 是 P-29 提案 §7 建议先修的前置，用户 2026-11-26 定并入本单）。两项各自一次 `fix` 提交。

## 1. `D287`：问题

- **台账：** [`D287`](../ledger/compiler.md#d287)（🔴 Major，内存健全性；基线既有，`59a0b130` 导出副本同样复现）。
- **现象：** `val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }` 之后 `drop cb`，再 `return cb()`，`jenny check` 零诊断；带错误通道的 `cb()?` 也一样。`run --unchecked` 两种都报 `[READ_MOVED] 槽 cb 已移交`，即释放后使用。
- **复现件：** [`d287_drop_heap_closure_call.jn`](../design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/d287_drop_heap_closure_call.jn)（两个函数分别是 `cb()?` 与 `cb()`）。
- **来源：** `fuzz.ts --n 3000 --seed 20280030`，种子 `E0345/E0345-P87.jn`，变异“插入 drop cb”（[报告](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework2.md)）。

## 2. `D287`：要做什么

1. **根因定位：** 查清调用表达式的被调者是值绑定时，为什么没有按“读这个绑定”核对移交状态。线索（起草时只粗看了代码，未确认）：`verify/ownership_checker.ts` 调用分支主要按 `callee.kind` 为 `field`（方法调用）或 `opaque`（具名函数）处理；`verify/borrow_cfg/build.ts` 把被调表达式降低成什么节点、有没有产生对绑定的读，要一并看。结论写进日志，附文件与函数名。
2. **正交扫描（实施 SOP §5 G2，一格一个文件）：** 三个维度逐格记“起点漏报 / 正确报错 / 正常接受”：
   - **被调形态：** 局部 `heap fn` 绑定；`own` 形参接收的 `heap fn`；结构体字段里的 `heap fn`（`s.f()`，宿主 `s` 已 `drop` 或已移交）；可空 `heap fn` 解包后的绑定；规范允许的其他可调用值（按 next/00、core/02 现行条文列，没有就写“无”）。
   - **失效方式：** `drop cb`；`own` 实参移交 `g(own cb)`；赋值或绑定转移（`val c2 = cb`，按 `heap fn` 的移交规则）；闭包 `own` 捕获（`fn[own cb]`）；条件分支一侧失效后合流；循环体内失效后下一轮再调用。
   - **调用形态：** `cb()`、`cb()?`、表达式语句、作实参 `h(cb())`、`return cb()`、链式 `cb().m()`。
   同一根因的格一起修；根因不同的另登台账，不顺手修（实施 SOP §4.3）。
3. **根本修复：** 被调表达式按“读使用”走与普通值读同一个移交状态判定入口，不在调用分支里另写一份 `Moved` 判断。修法性质（根本 / 补丁）在日志标明。
4. **语料：**
   - `spec_corpus/E0201/` 反例：复现件的两种写法（`cb()`、`cb()?`）各一条，扫描中起点漏报的格各一条。
   - 正例：失效前调用、调用后再 `drop`、分支中只在不调用的一侧 `drop` 等，确认不误报。正例要 `jrt` 真跑。
5. **fuzz：** 复跑 `fuzz.ts --n 3000 --seed 20280030`，健全性缺陷应为 0；再从本批次 `docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json` 号段取一个未用的种子跑 `--n 3000`，并把它追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。

## 3. `D287`：撤回变异

在导出副本上撤回修复：复现件两种写法、扫描里起点漏报的格全部回到零诊断，新增的 `E0201` 反例转红。结果写进日志。

## 4. `D164`：字面量元组作比较运算符操作数，`==` 让检查器崩溃、`<` 误报

- **台账：** [`D164`](../ledger/compiler.md#d164)（Minor；失败关闭的内部错误 + 一处误拒；基线既有）。
- **现象：** `fn r1() -> bool { return (1, 2) == (1, 2) }`：`decl_check` 不报错，覆盖断言抛 `TyCoverageError`（“2 个值位置的表达式没有类型（`TupleExpr@…`）”），`jenny check` 以栈追踪退出。`(1, 2) < (1, 3)` 报 `E0345`（“`<` 的操作数须为数值类型，实得 `(i64, i64)`”）。同样的值先绑定成带类型的 `a`、`b` 再比较一切正常。`D144` 的比较矩阵只用带类型绑定，没覆盖字面量操作数。
- **复现件：** [`d01_eq.jn`](../design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d01_eq.jn)（崩溃）、[`d08_cmp_literal.jn`](../design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d08_cmp_literal.jn)、[`d09_cmp_literal_lt.jn`](../design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d09_cmp_literal_lt.jn)（误报），对照 [`d07_cmp_typed.jn`](../design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d07_cmp_typed.jn)（正常）。
- **要做：**
  1. **根因定位：** 查清二元比较运算符遇元组字面量操作数时，为什么既不给操作数定型、又走了数值比较的分支。写进日志，附文件与函数名。
  2. **正交扫描（一格一个文件）：** 运算符（`==`、`!=`、`<`、`<=`、`>`、`>=`）× 操作数形态（两侧字面量、一侧字面量一侧带类型绑定、嵌套元组字面量、分量含整数字面量需要按另一侧定型、分量含 `str` / `bool` / 可空）× 位置（`return`、`if` 条件、`val` 初值、实参）。逐格记“起点崩溃 / 误报 / 正常”。同根因一起修，根因不同的另登台账。
  3. **根本修复：** 元组字面量作比较操作数时按另一侧类型或自身分量定型，之后与带类型绑定走同一个比较判定（按分量满足 `Eq` / `Ord`），不在比较处为字面量另写一份。同批第 2 单 `P-29` 会把元组改成有声明的类型，本修复要落在比较定型的通用路径上，不依赖元组今天的内部表示。
  4. **语料与矩阵：** 起点崩溃 / 误报的格各一条正例，`jrt` 真跑并断言返回值；分量类型不可比较（如含不满足 `Ord` 的分量）时的反例，码与带类型绑定一致；E28 `CMP/` 补字面量操作数格（`tools/soundness_matrix.ts`）。
- **撤回变异：** 撤回修复，`d01` 同构正例回到 `TyCoverageError`，`d08` / `d09` 同构正例回到 `E0345`，E28 新格转红。

## 必读

- 台账卡片 `D287`、`D164`；P-29 提案 §1.7（`D164` 的发现经过）；[定点复核报告](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework2.md) 中的 fuzz 一节；
- core/02 §2（借用状态，`Moved`）、§4（所有权）；next/00 闭包与 `heap fn` 的条文；core/01 §1.4、§7（元组）、next/01 §1.2（元组按分量满足 `Eq` / `Ord`）；
- [实施 SOP](../rules/implementation_sop.md) §4.1（修法性质）、§4.3（连带修复分流）、§5（G2 一格一个文件）。

## 不做什么

- 不碰 `val` 解构的所有权（`D165` / `D167`，随同批第 2 单 `P-29` 修）；不碰 `D147` 的栈闭包 `own` 捕获运行支持。
- `D164` 只修比较操作数的定型；不做元组分量访问、元组模式、`Tuple` 声明与 8 元上限（都是 `P-29` 的范围）。
- 不改规范、诊断码、文法与生成物。
- 扫描里根因不同的问题只登记，不顺手修。

## 需要停下来问（`NEED_HUMAN`）

- 规范对“调用已移交的可调用值”应报什么码没有写清，或与 `E0201` 的条文冲突；
- 根本修法需要改 `borrow_cfg` IR 的结构（不只是让被调表达式产生一次读）；
- 扫描发现同类漏报涉及规范未定义的可调用形态；
- `D164` 的根本修法需要改二元运算符定型的主流程，或扫描发现字面量元组在比较以外的位置（算术、实参）也大面积缺型。

## 完成标准

1. 复现件两种写法都报 `E0201`（或第 0 步按规范核定的码），正例零诊断且 `jrt` 跑通；正交扫描各格结论写进日志。
2. `D164`：`d01`、`d08`、`d09` 同构正例零诊断且 `jrt` 返回值正确；扫描各格结论写进日志；E28 新增字面量操作数格全绿。
3. 两项的撤回变异各自转红，结果写进日志。
4. `fuzz` 种子 `20280030` 与新种子各 `--n 3000`，健全性缺陷 0（内存）/ 0（类型）。
5. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（E23 / E24 健全性缺陷仍为 0）；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261126-d287-d164-call-moved-tuple-cmp --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0。
6. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明；`impact_scan` 新增拒绝只来自 `D287` 同根因，新增接受只来自 `D164` 同根因，逐条列出。
7. 台账：`D287`、`D164` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行状态改“待验收”；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
8. 文档闭环：任务日志 `docs/log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261126-d287-d164-call-moved-tuple-cmp`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261126-d287-d164-call-moved-tuple-cmp` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 完成情况汇总

- **状态**：🔎 **自检通过，待独立验收**
- **实现提交**：
  - `D287`：`4c798998`（`verify/ownership_checker.ts:checkCallModes` 删去 `callee.kind !== "ident"` 豁免并补被调表达式同调用读预约 `reserveAdd(..., "read")`，新增 `E0201-N59`～`N72`、`E0106-N64`、`E0201-P22`～`P23` 共 17 条语料；根本解决）
  - `D164`：`29a43b87`（按用户决策 Q1 选 B，在 `verify/decl_check/check.ts` 比较入口新增 `resolveCmpTupleOperand` 汇入既有 `checkBinaryCompat` + `satisfiesTrait("Eq"/"Ord")` 唯一路径，并在 `badLitOperand` 放行有序比较，无约束 `null` 分量报 `E0312` 失败关闭；新增 10 条语料与 E28 `CMP/lit_tup/*` 21 格；根本解决）
- **实测验证（导出副本 `git archive 29a43b87`）**：
  - `regress.ts`：**41 / 41 通过**（193.2s），`regress.ts --catalog`：**309 / 309 一致**，`tsc` **0 错误**，四个 `*-check` 全过，E23 / E24 健全性缺陷 **0 / 0**。
  - 撤回变异：M1（`D287` 被调值读）、M2（`D287` 同调用读预约）、M3（`D164` 元组比较定型）、M4（`D164` 有序比较放行）**4 / 4 均转红**。
  - `fuzz.ts --n 3000`：种子 `20280030` 与新种子 `311762000`（已登记本批次 `fuzz_seeds.json`）均 **健全性缺陷 0（内存）/ 0（类型）**。
  - `impact_scan`（5362 文件）：新增拒绝 1（`d287_drop_heap_closure_call.jn`）、新增接受 3（`d01_eq.jn`、`d08_cmp_literal.jn`、`d09_cmp_literal_lt.jn`）、其他变化 1（`lit_tup_f_eq.jn` `E0348 → E0339`），**预测外 0**；`patch_census` 各项净增减均为 **0**。
- **台账与日志**：[`compiler.md`](../ledger/compiler.md) 已推进 `D287`、`D164` 至“待验收”并新登记基线既有 Minor `D288`、`D289`；详见任务日志 [`T-20261126-d287-d164-call-moved-tuple-cmp.md`](../log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md)。

---

## 人工决策记录（Q1：完成 G0 基线核验与 D287/D164 根因定位及正交扫描，发现 D164 交接单对无约束整数字面量元组比较的预期与）

- **选择：** B（放宽字面量元组比较按自然型默认 i64/f64，使 d01/d08/d09 原样零诊断通过）；动作：resume（→ IMPLEMENTING）
- **说明：** 放宽字面量元组比较按自然型默认 i64/f64
- **拍板人与时间：** human，2026-11-26 21:04:05 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md`

## 验收结论

- **结论：** 已验收
- **验收方 / 日期：** `claude-acceptance`，2026-11-26；报告 [`2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md`](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md)
- **修法性质：** `D287` 根本（被调表达式与普通值读共用 `checkExpr`，并在同调用预约域登记读）；`D164` 根本（比较位操作数联合定型后汇入既有兼容判定与 `satisfiesTrait` 唯一路径，按 Q1 选 B）。
- **实测：** 主控事实块 `regress --full` 41/41、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `311762001` 健全性 0/0；验收线复跑种子 `20280030 --n 3000` 健全性 0/0（与日志一致）；撤回变异 6 刀全红；五维留出探针 36/36 符合。
- **台账：** `D164`、`D287` 追加“已验收（根本）”；新登记基线既有 `D291`（`mk(k)()` 被调临时 `heap fn` 在 `jrt` 泄漏）、`D292`（`jrt` 不支持模块限定常量 `a.K`），以及规范缺口 `G-41`（Q1 选 B 待回填 core/01 §1.1）。
