# T-20261122-d233-readonly-view-write：修复只读视图经转存或结构体转手后可写（台账 `D233`）

- **来自 / 交给：** claude-acceptance → agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排（批次 `B-20261122-d233`）
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261122-d233-readonly-view-write`
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **必读：**
  - 台账 [`docs/ledger/compiler.md`](../ledger/compiler.md) 的 `D233`；
  - 复核探针：[`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/results.txt)（`q1`～`q5`，`q1`、`q5` 是对照组）；
  - 规范：core/02 §3 位置表（[`core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 第 270～287 行，尤其第 276 行“视图路径默认只读”、第 285 行“不允许……经只读视图……或只读绑定形成可写位置”）；core/02 §1 第 32 行（视图赋值得到同源新视图，`Origin` 不变）；core/03 §2（`Origin` 传播）；
  - 背景：P-07 附录 F M1（[`compile_time_spin_and_syntax_tail_proposal.md`](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)，在 `P07-D2` 分支）——P-07 §3.3 在 `S2.3` 的安全论证依赖本项；
  - [`implementation_sop.md`](../rules/implementation_sop.md) §4.1、§5。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。先在任务日志 `docs/log/tasks/T-20261122-d233-readonly-view-write.md` 交现状分析、判定规则、结构方案与 ` ```json impact-predict ` 清单，验收线核对后再编码。

---

## 背景（一段话）

只读形参 `xs: []i64` 直接写 `xs[0] = 9` 会报 `E0106`，但先转存一下 `var l: []i64 = xs; l[0] = 9` 就零诊断通过；运行实测（`q3`），调用方以只读实参传进去的 `Vec`，被调方转存后改写，调用方看到的值从 1 变成 9。只读视图装进结构体再 `mut` 交出，被调方经视图字段写入（`q4`）也零诊断。规范 core/02 第 285 行明文禁止“经只读视图或只读绑定形成可写位置”，这是编译器没有实现规范，属于现有的 L0 漏洞（参数三态里的“默认只读”被打破）。

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改实现代码）

1. **现状分析：** 找到 `ownership_checker`（及相关 `decl_check` / `borrow_cfg`）里判定“这个位置能不能写”的地方，说明为什么 `q1` 拦得住、`q2` / `q4` 拦不住（推测：只看当前绑定是不是 `var`，没看视图来源 `Origin` 的根）。
2. **判定规则：** 按 core/02 §3 位置表写出拟实现的规则，并逐句标出规范依据。建议口径：**经视图的元素位置或视图字段路径可写，当且仅当该视图 `Origin` 中的每个根都是可写位置**（`var` 局部、`mut` / `own` 形参、可写 guard 等）；任一根是只读形参、`val` 绑定、只读 guard 或只读视图，就报 `E0106`。要覆盖：
   - 转存到 `var`（`q2` / `q3`）、子切片（`var s = xs[1..3]`）、经函数返回的派生（`FlowContract` 带来的 `In(xs)`）、分支合流；
   - 视图装进结构体 / 元组 / 定长数组 / 可空值后经字段写入（`q4`），包括复合值作 `mut` 实参、`mut` 捕获、`mut self` 接收者时被调方内的写入；
   - 把这样的视图作 `mut` 实参（`g(mut l)`）同样拒绝。
3. **影响预测：** 全仓扫描（`library/std`、`benchmarks/seed_10`、`compiler/tests/spec_corpus`、`exec_tests`）里经 `var` 转存、子切片或结构体字段写入视图元素的写法，逐条判断新规则下是否被拒，写进 ` ```json impact-predict ` 清单。
4. **何时停下：** 如果规范条文不足以唯一确定“哪些视图可写”（例如 `var w = v.as_slice()`（`v` 是 `var Vec`）这类来源可写的视图该不该写，规范没有直接写），或者影响面超出少量语料，**停下（`NEED_HUMAN`）**，把候选口径和影响清单交用户裁定，不自行择一（铁律 1）。

### 编码实现（`IMPLEMENTING`）

1. 按第 0 步核定的规则修改可写性判定，**单一入口**：只改一处位置可写判定，不在各写入点另加平行检查。
2. 诊断：报 `E0106_READONLY_PARAM_MUTATION`，消息点名视图来自哪个只读根（例如“`l` 的来源 `xs` 是只读形参，经视图不能写”），修复提示：把形参改成 `mut`，或先复制成拥有值（如 `Vec`）再写。
3. **语料**（`compiler/tests/spec_corpus/E0106/`，正例断言值）：
   - 反例：`q2`、`q4`；只读来源经子切片、函数返回、分支合流后写入；作 `mut` 实参；结构体 / 元组字段转手；
   - 正例：`mut xs: []T` 形参直接写、转存后写；`var` 拥有值派生的视图按第 0 步核定口径处理并断言写入结果；
   - 运行级：`q3` 被检查器拒绝；改成合法写法后断言调用方值。
4. 五维探针：本地、成员导入、模块限定、跨包同名、纯 `.jni` 蓝图（只读形参的函数只给 `.jni`，调用方传视图后对方无法改写——这里主要验证被调方定义处就拒绝）。
5. **撤回变异**（导出副本）：撤掉新判定后新语料变红。
6. **台账：** `D233` 状态列末尾追加 ` → **已修，待独立验收**`（不删改原文）。

## 不做什么

- 不改规范卷、诊断码登记、文法与内建蓝图（规范已有明文；若第 0 步发现规范不足，按上面的条件停下）。
- 不做 Arena 相关规则（P-07 §3.3 随 `S2.3`）。
- 不改 `tools/` 下的编排器和钩子脚本。

## 完成标准

1. `q2`、`q4` 报 `E0106`；`q3` 被检查器拒绝；`q1`、`q5` 结果不变。
2. 门禁（实施 SOP §5 分档）：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261122-d233-readonly-view-write --base origin/develop` 退出码 `0`。
3. 文档闭环：任务日志写全（实测数字、撤回变异、修法性质：根本解决）；台账只追加；本交接单文末追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261122-d233-readonly-view-write`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261122-d233-readonly-view-write` 与 `Co-Authored-By` 连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`。

---

## 补充：派发前用户裁定（2026-11-22，验收线追加）

- **视图字段的可写性已定：** 用户 2026-11-22 确认 P-07 §3.3.6 `S4` 选项 (a)（见 P-07 附录 I，在分支 `P07-D2` 的提交 `d9c54503`）：复合值（结构体、元组、定长数组、可空值）中的视图字段一律按 core/02 第 276 行“视图路径默认只读”处理，不设例外，不论视图来源是否可写，经视图字段的写入都报 `E0106`；修改复合值的非视图字段照常允许。第 0 步按此口径实施 `q4` 一类写法，**不需要为视图字段再停下请示**。
- **仍需在第 0 步核实的口径：** 顶层视图绑定（不经结构体字段）在来源可写时能否写，例如 `mut xs: []T` 形参转存后写入、`var w = v.as_slice()`（`v` 是 `var Vec`）后写入。规范若不足以唯一确定，仍按“要做什么”第 0 步第 4 条停下请示。

## 第 0 步核对补充（claude-acceptance，2026-11-22）

实施时一并做，不再折返重写第 0 步：

- [Additional requirement 1: tag !ro by destination type] The design only attaches !ro on construction expressions (struct/alloc/array literal/tuple/variant/nullable wrap) and on field projection, and tokRootForm strips it when writing curImpl.ret (ownership_checker.ts line 1597). That leaves this chain uncaught: fn mk(xs: []i64) -> W { return W { s: xs } }; fn get_s(w: W) -> []i64 { return w.s }; caller: var w = mk(v.as_slice()); var l = get_s(w); l[0] = 9. Here w's origin comes from a call return and has no !ro, so get_s maps in:w to w.origin through FlowImpl (lines 2445-2453) and l ends up with a writable root, violating S4(a). Required: whenever an origin set flows into a binding, slot or temporary whose static type is a composite (struct, tuple, [N]T, nullable), including call results, absorbAssign and branch merges, tag it !ro; or give an equivalent scheme with justification. Add negative corpus for this mk → get_s chain and for a generic fn first<T>(p: Pair<T>) -> T instantiated with a view, copied out, then written.
- [Additional requirement 2: route every string-based token consumer through tokInfo or one strip function] absorbDest line 1449 writes the raw token into curImpl.dests, and callApply lines 2483-2484 / 2493-2494 extract the param name with t.slice(t.indexOf(':')+1). For in:xs!ro that yields 'xs!ro', findIndex misses, and the flow edge is silently dropped, so the E0203 destination check fails open. Also check one by one: lines 1113, 1442, 1454, 1462, 1586, 1596, 2434-2435, 2480-2481, 2490-2491, 3474, and verify/flow_summary.ts. Record how each site is handled in the task log. Add a revert mutation: removing the stripping must turn corpus red.
- [Additional requirement 3: inventory before making FC-1 fail closed] placeMutable line 2736 currently returns true when no binding is found. Before switching it to reject, list which forms reach that branch today (captured names inside closure bodies, self inside closures, etc.). Add positive corpus with asserted values: var w = v.as_slice(); val f = fn[mut w]() { w[0] = 1 }, and a write-borrow capture fn[w] writing an element inside the closure body. Captured bindings inside a closure body must carry the outer Origin, or FC-2 (empty Origin) will wrongly reject them. Confirm with an impact_scan run that there are no unpredicted new rejections.
- [Additional requirement 4: define FC-5 exactly] The design says it records skip('E0106-path','capability') and reports E0106, but the E34 gate requires zero capability skips. State clearly whether this guard only reports E0106 (with the reason 'path type cannot be determined') or really records a skip. If legal corpus, such as projections on an unconstrained generic T, can trigger it, list those forms in the log first, otherwise regress will fail outright.
- [Additional requirement 5: cite sources and close the prediction list] The task log must state where the original text of the user's Q1 ruling (choose A, commit 9205d4b3) lives (file and section), so formal acceptance can check it. The impact list names only p15-p17b among the arena probes; also state that p11-p14 in the same directory are expected to be 'same' (p11 does var xs = v.as_slice(); whole(mut xs, ...), which Q1 = A allows).

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent：** agy-code（实施线）
- **实现提交：** `a7fbf270`（编码、语料与测试夹具同步）；文档闭环提交紧随其后（均在分支 `orch/T-20261122-d233-readonly-view-write`，未 `git push`）
- **修法性质：** 根本解决（0 临时补丁，`patch_census.py` 7 类合计 `0/0/0/0/0/0/0`）
- **核心改动：**
  - `compiler/src/verify/ownership_checker.ts`：建立唯一位置可写判定入口 `placeWriteError` / `checkPlaceWritable` 与 `checkOriginWritable`，收口 `checkAssign`（含 `placeCall.afterPath`）、`checkArg`、`checkReceiver`（含 `@operator("[]=")`）、`mut dyn` 擦除与 `mut` 闭包捕获，删除旧 `placeMutable`；按静态目标/表达式类型对复合值视图宿主（结构体 / 枚举 / 元组 / 定长数组 / 可空）附着 `!ro` 令牌，并在所有令牌消费点（`checkBind` / `absorbDest` / `checkRetView` / `callApply` / `clLegal`）统一经 `tokInfo` / `tokRootForm` / `stripRo` 剥离 `!ro`（`FlowImpl` 与 `verify/flow_summary.ts` 不含 `!ro`）；
  - `compiler/src/verify/borrow_cfg/ir.ts`、`build.ts`：`BcStmt.assign.placeCall` 新增 `afterPath`（FC-6）；
  - 语料：新增 `E0106-N34`～`N47`（含五维探针包 `N47`）、`E0106-P8`～`P11`（含闭包捕获 `fn[mut w]` / `fn[w]` 与五维运行断言包 `P11`）及 `E0203-N26`（`curImpl.dests` `!ro` 剥离回归护栏）；
  - 测试夹具同步：`compiler/tools/soundness_matrix.ts`（`E27` `mut_param` 切片初值形参改 `mut p: []u8`）；`compiler/tools/probe_conform.ts`（沿 `D114` 先例为 `2026-11-05_r15_probes.cases` 中 3 条受 D233 / S4(a) 影响的旧探针 `NM1` / `NM5` / `NRb6` 登记 `got: "拒绝 E0106"` 豁免，待验收线更新探针期望后撤除）；
  - 台账：`docs/ledger/compiler.md` 的 `D233` 状态列末尾追加 ` → **已修，待独立验收**`。
- **提交态实测（`a7fbf270` 导出副本）：**
  - 复核与 Arena 探针：`q2` / `q3` / `q4` / `p15` / `p16` / `p17` 均由 0 诊断转为报 `E0106`；`q1` / `q5` / `p11`～`p14` / `p15b` / `p16b` / `p17b` 结论均不变；
  - `npm run typecheck`：0 错误；`node tools/regress.ts`：**40 / 40 通过**（`E16` 1826 条 run 1771/1771，`E27` 1169 格 0 异常，`E28` 3229 格 0 异常，`E29` 856 格 0 异常，`E32` 3143 格全过，`E33` 1145/1145 含豁免 16，`E34` 0 capability 跳过，`E36` 0 冲突，`E37` 14/14 一致）；`regress.ts --catalog`：**309 / 309 一致**；
  - 模糊差分：`node tools/fuzz.ts --n 3000 --seed 20261122 --show 0`（种子 1722，2350 变异体）：**0 内存 / 0 类型健全性缺陷，R5b 0**；
  - 撤回变异（4 切口，导出副本）：Cut 1（10/10 变红）、Cut 2（2/3 变红）、Cut 3（2/3 变红）、Cut 4（`E0203-N26` 1/1 变红）。
- **未做 / 留交接：**
  - 同源多视图交错写别名独占缺口（`as_slice(self)` 与 `var m2 = m` 在 `borrowRoots(e, "mut")` 未收集视图实参 `Origin` 根）按 Q1 = A 边界不混入本单，另案跟进；
  - `2026-11-05_r15_probes.cases` 中 `NM1` / `NM5` / `NRb6` 原探针文件未改（由验收线维护），待验收线核对后改期望并撤 `probe_conform.ts` 对应 3 条豁免。

---

## 验收结论

- **结论：** 不通过（待用户裁定）
- **验收线：** claude-acceptance，2026-11-22；验收对象 `33b9a598`；报告 [`docs/tests/2026-11-22_d233_readonly_view_write_acceptance.md`](../tests/2026-11-22_d233_readonly_view_write_acceptance.md)，探针 [`docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/results.txt)
- **门禁（主控实测）：** `regress --full` 40/40；`--catalog` 一致；`patch_census` 7 类无增量；`impact_scan` 可比文件 4185 个、预测外 0 处；新种子 `20280008` fuzz 健全性缺陷 0 / 0。
- **撤回变异：** 验收线 4 刀（只读源根、FC-9、S4(a) 路径中段、`!ro` 令牌）全部变红。
- **挂红原因（健全性缺陷 1 个）：** 留出探针 H10 / H14 中，外层只读形参派生的视图被闭包写借用捕获；闭包自己有同名 `mut` 形参时，`checkOriginWritable` 按裸名调 `lookupParam`，命中的是闭包形参，于是判为可写。程序 0 诊断通过，运行时改写了调用方的只读数据。改名对照 H11 能正确拒绝；反方向的 H12 则误拒了合法写法。根因是 `in:` / `place:` 来源令牌不带形参身份。
- **其他：** H05（`[][]T` 内层视图写入被拒）超出 S4(a) 已裁定的清单，需要确认口径；H20 在跨包同名模块下把来源文案写成了 `static`；多函数反例语料锁的粒度偏粗。
- **建议：** 退回同分支做第 1 轮返工：令牌改为按形参身份解析，把 H10～H14 收进语料并加撤回变异；`NM1` / `NM5` / `NRb6` 的 `.cases` 期望和豁免撤除，在收口时同批处理。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **Agent：** agy-code（实施线，返工 1）
- **实现提交：** `bd899094`（修复 H10/H14/H12 + 新增单函数语料）；文档与台账提交紧随其后（均在分支 `orch/T-20261122-d233-readonly-view-write`，未 `git push`）
- **修法性质：** 根本解决（0 临时补丁，`patch_census` 7 类增量全 0）
- **返工改动：**
  - **修复验收挂红缺陷 H10 / H14 / H12：** `compiler/src/verify/ownership_checker.ts` 中 `in:` / `place:` 来源令牌统一附着形参 `@seq` 身份（`paramBinding` / `originOfCore(host)` / `placeRoots`），新增唯一按 `(name, seq)` 精确解析入口 `lookupTokenBinding`，覆盖 `checkOriginWritable` 与全部 9 处令牌绑定比对点；`tokRootForm` 剥离 `@seq` 保持 `FlowImpl` 与诊断输出兼容；
  - **新增单函数语料：** `E0106-N48`（H10）、`E0106-N49`（H14）、`E0106-N50`（H11）、`E0106-P12`（H12，运行断言通过）、`E0106-P13`（H13，运行断言通过）；
  - **台账登记（按 Q4 指示）：** `D233` 状态列只追加返工 1 进展；新增 `D234`（H05 `[][]T` / `Vec<[]T>` 口径待确认）与 `D235`（H20 跨包同名模块 `FlowImpl` 建键串号）。
- **提交态实测（`bd899094` 导出副本）：**
  - 验收留出探针 `H01`～`H21` 全部符合预期：`H10` / `H14` 报 `E0106`，`H12` 0 诊断且 `run` 断言调用方 `v[0] == 9` 通过；
  - `npm run typecheck` 0 错误；`regress` **40 / 40 通过**（`E16` 1831 条 run 1776/1776、`E33` 1145/1145、`E34` 0 capability 跳过、`E36` 0 冲突）；`--catalog` **309 / 309 一致**；
  - `fuzz --n 3000 --seed 20261122`（种子 1727，2361 变异体）：**0 内存 / 0 类型健全性缺陷，R5b 0**；
  - Cut 5 撤回变异（`lookupTokenBinding` 对 `in:` / `place:` 退回按裸名 `lookupParam`）：`E0106-N48` / `E0106-N49` / `E0106-P12` **3 / 3 变红**。

---

## 验收结论

- **结论：** 已验收
- **轮次：** 返工第 1 轮复核（claude-acceptance，2026-11-22）；复核对象 `b913524d`；报告 [`docs/tests/2026-11-22_d233_readonly_view_write_acceptance.md`](../tests/2026-11-22_d233_readonly_view_write_acceptance.md) §8；探针输出 [`results_rework1.txt`](../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/results_rework1.txt)
- **修法性质：** 根本解决。来源令牌带上形参序号身份，由唯一入口 `lookupTokenBinding` 按身份解析，没有语法形状特判，也没有新增临时措施。
- **门禁（主控实测）：** `regress --full` 40/40；`--catalog` 一致；`patch_census` 7 类无增量；`impact_scan` 可比文件 4185 个、预测外 0 处；新种子 `20280009` fuzz 健全性缺陷 0 / 0。
- **留出探针：** 首轮 H01～H21 复跑，H10 / H14 改为报 E0106，H12 误拒消失，其余与首轮一致。新增 H15～H19（闭包返回洗白、两层闭包同名遮蔽、兄弟分支序号复用、闭包返回逃逸）全部符合预期。健全性缺陷 0。
- **撤回变异：** M0～M4 复跑结果与首轮一致；新增 M5（身份解析退回按名）使 N48、N49、H10、H14、H17 变红，改名对照 N50 按预期不变。
- **台账：** `D233` 只追加；`D234`、`D235` 按用户 Q4 指示新登记。
- **附注（不阻塞）：** `D234` 口径待用户确认；`D235` 及闭包调用结果的来源文案不准（拒绝方向正确）；`NM1` / `NM5` / `NRb6` 的 `.cases` 期望与 `probe_conform.ts` 的 3 条豁免待后续小单一起收口；旧多函数反例未拆分。
