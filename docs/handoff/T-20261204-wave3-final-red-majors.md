# T-20261204-wave3-final-red-majors：Wave 3 出口前最后 5 条 🔴 Major（`D372`～`D376`）全清零 + 同区近邻 `D377`/`D378`

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261204-wave3-final-red-majors`](../orchestrator/batches/B-20261204-wave3-final-red-majors/plan.md) 唯一任务，**带第 0 步（`step0_required: true`）**。
- **目标与里程碑意义：** 本单合入后，全仓 `compiler.md` 开放 🔴 Major 将从 **5 条降至 0 条**（配合已清零的在用临时措施 `Txx = 0` 与 `formal.md` `FMxx = 0`），直接满足 **`S2.8-Z` 正式升格**全部硬前置条件！
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261204-wave3-final-red-majors`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** 无规范变更（严格落实 [`core/02 §3.1/§3.4/§4.1`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/04`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 与 [`next/03`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 现行规范；若第 0 步发现 `D374` `peek_opt(w?.r)` 或 `D377` `own c`（`SharedValue`）存在两种合法规范解读，立即写进第 0 步 `## 待用户裁定项` 报 `NEED_HUMAN` 拍板，不擅自择一！）。
- **落地的提案：** 无。
- **台账：** 关闭 **5 条 🔴 Major**（[`D372`](../ledger/compiler.md#d372)、[`D373`](../ledger/compiler.md#d373)、[`D374`](../ledger/compiler.md#d374)、[`D375`](../ledger/compiler.md#d375)、[`D376`](../ledger/compiler.md#d376)）+ 同区近邻 **2 条 🟡 Minor**（[`D377`](../ledger/compiler.md#d377)、[`D378`](../ledger/compiler.md#d378)）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **逐条基线复现与根因落点核对**：在干净基线导出副本上复现全部 7 条台账，给出单一架构根治方案：
   - **`D372`（非 `gc` 宿主位置上的 `gc? T` / `gc? fn` `.take()`）**：
     - 复现：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/run_probes.sh <compiler 绝对路径>`（`H05` / `H05b` / `H05c` 段）；
     - 根治：核查 `gen.ts` 方法调用降级（接收者静态类型为 `gc? X`、方法为 `Nullable` 内建 `take` 等时），按位置（`Loc`）走可空方法，绝不先发 `rt.gcRefVal(<位置>)` 按 `gc` 载荷自动解引用；核查局部、`Plain` 结构体字段、`gc` 宿主字段 3 类位置 × `gc? T` / `gc? fn` × 空/非空 全部 12 格，并核实 `gcEnterMethodGuard` `take → Reserve` 分支是否仍需保留或如何在 `E20` 锁死（不得留死分支）。
   - **`D373`（`while` 模式匹配条件提前 `rt.tend` 且漏发 `rt.consumeMatchHost`）**：
     - 复现：`node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（`D373a`/`b`/`c`）；
     - 根治：梳理 `gen.ts` `whileStmt`（含 `while expr is pat` 与 `while cond && expr is pat`）中条件临时槽与 `core/02 §3.4` 第 9 条（普通 `while` 条件临时每轮析构）的精确边界——含模式绑定时将条件临时 `rt.tend` 移至本轮循环体作用域出口（且覆写 `break` / `continue` / `return` / 异常展开路径保证零泄漏！），并在 `IsTestExpr` `hasOwnBinding` 分支补齐 `rt.consumeMatchHost`。
   - **`D374`（`T?` 可选链 `OptChainExpr` `UniqueMove` 浅复制 `[DOUBLE_DROP]` + 临时宿主 `[LEAK]`）**：
     - 复现：同上探针文件 `D374a`/`b`；
     - 根治：① `D374b`（`mk_wrap()?.n` 泄漏）：`gen.ts` `OptChainExpr` 对 `e.target` 改经 `this.gplace(e.target)` 挂入 `rt.tmp` 托管临时宿主寿命（并审计嵌套可选链 `a?.b?.c` 与 `?.` 结合方法调用）；② `D374a`（`peek_opt(w?.r)` `UniqueMove` 字段进只读实参）：核对 `core/02 §4.1` 与 `core/04` 现行规范，确认是**静态报 `E0211`**（值位禁止隐式复制 `UniqueMove` 字段，须用 `match`/`if is` 窄化借用）还是**支持不复制的只读位置传递**——若存在规范口径二选一，写进 `## 待用户裁定项` 报 `NEED_HUMAN` 拍板！
   - **`D375`（`new heap fn[own x = r]()` 走 `rt.use` 复制致 `[DOUBLE_DROP]`）**：
     - 复现：同上探针文件 `D375`；
     - 根治：`gen.ts` `closure` 中 `c.mode === "own"` 且 `c.init !== null` 时，若 `c.init` 求值返回位置（`isPlace`）且非 `OwnExpr`，统一走 `rt.take` 移交并清理对应 GC 影子/复合根（同时核查 `new gc fn[own x = r]()` 及一般嵌套位置 `own x = s.f` / `own x = *p` 均无遗漏，对齐无初值 `own x` 分支与 `D277`）。
   - **`D376`（`val (c, d) = own tmp` 解构借用绑定指向 `own` 临时宿主致 `[UAF]`）**：
     - 复现：`compiler.md` `D376` 最小复现样本（`val (c, d) = own tmp; return peek(c) + d`）；
     - 根治：在 `ownership_checker.ts`（含 `val` / `guard` / `if is` / `match` 模式借用绑定）将 `own <place>` 宿主统一按语句级临时宿主处理（与函数调用返回值 `mk_pair()` 同口径，无 `own` 模式绑定时静默拒收报 `E0207`；左部写 `val (own c, d) = own tmp` 或去掉右部 `own` 写 `val (c, d) = tmp` 时放行）。
   - **`D377`（只读 `gc` 句柄形参 `own c` 传 `<T: SharedValue>` 触发 `[GC_AUDIT_DANGLING_ROOT]`）**：
     - 复现：`compiler.md` `D377` 最小复现样本（`make_cb(own c)`，`drive(..., { gcAudit: "stress" })`）；
     - 根治：核查 `D371` 已改过的 `gen.ts` `OwnExpr` 谓词——与检查器对 `SharedValue`（含 `gc T` / `gc fn`）实参 `own c` 的口径 1:1 对齐（若检查器允许对只读 `SharedValue` 写 `own` 作为不移交共享复制，则 `gen.ts` 与 `gc_roots.ts` 同步走 `rt.use` 而非 `rt.take`；若按规范应对只读 `gc` 形参写 `own` 报 `E0106`/`E0211`/`W0203`，确认无存量语料冲突并在必要时入 `## 待用户裁定项`）。
   - **`D378`（`E0106` / `E0202` 文案推荐不存在的裸块 `{ ... }`）**：
     - 检索 `ownership_checker.ts`（`:140`/`:142`/`:3357`/`:3668` 及全文件 `放入内层块`），统一改为推荐“行内临时值传参（如 `f(v.as_mut_slice())`）或抽成小函数缩窄独占借用作用域”，零语义变化。
2. **同类触点顺手核查**：检查 `gen.ts` 中 `OwnExpr` 全部分类（`UniqueMove` / `TrivialCopy` / `SharedValue` / `IsView`）与 `while` / `if` / `guard` 模式匹配临时宿主寿命是否还有残余漏点；若扫出新基线缺陷，领号登记不越界静默吞掉。
3. **`impact-predict`**：导出副本跑 `impact_scan.ts` 预扫全仓语料，确认 0 预测外回归。

## 1. 必读

- 台账卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d372)（`D372`～`D378` 全部详情卡）
- 基线探针：[`docs/design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/)（`H05`/`H05b`/`H05c`）、[`docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`](../design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn)
- 规范与源码：[`core/02 §3.1 / §3.4 / §4.1`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`next/03`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/lower/gc_roots.ts`、`compiler/runtime/jrt.ts`、`compiler/src/verify/ownership_checker.ts`、`compiler/tests/runtime/{exec_tests,jrt_tests}.ts`

## 2. 要做什么

1. **根本修复 `D372`～`D378`（共 5 🔴 Major + 2 🟡 Minor）**：严格按第 0 步核准方案（及任何用户拍板结果）落实，零临时补丁。
2. **补齐正反例语料与执行/审计回归**：
   - `D372`：`E20` 补局部、`Plain` 结构体字段、`gc` 宿主字段 × `gc? T` / `gc? fn` × 空/非空全矩阵回归（含 `stress` 审计），并锁定 `gcEnterMethodGuard` `take` 分支；
   - `D373`：补 `while mk_opt() is some(a)`、`while mk_opt() is some(own a)`、`while true && (mk(), one()) is (a, _)` 及循环体内 `break`/`continue`/提前 `return` 运行正例（断言结果且 0 泄漏 0 UAF）；
   - `D374`：补 `mk_wrap()?.n` 与多跳 `a?.b?.c` 零泄漏运行正例，以及按裁定落地的 `peek_opt(w?.r)` 负例或运行正例；
   - `D375`：补 `new heap fn[own x = r]()`（及字段/解引用初值、`gc fn` 初值）运行正例（断言 0 `[DOUBLE_DROP]`、0 泄漏、GC `stress` 零残留根）；
   - `D376`：补 `val (c, d) = own tmp` 报 `E0207` 负例，以及对照正例 `val (own c, d) = own tmp` 与 `val (c, d) = tmp`；
   - `D377`：补 `make_cb(own c)` 在 `--gc-audit=stress` 下的回归锁（按裁定为正例零审计缺陷或静态拒绝负例）；
   - `D378`：更新 4 处诊断文案与受影响断言，确认全仓 `ownership_checker.ts` 不再出现“放入内层块 `{ ... }`”。
3. **台账同步**：在 `docs/ledger/compiler.md` 将 `D372`～`D378` 全部推进为“已修，待验收线关闭”（只追加状态轨迹）。

## 3. 不做什么

- 不改语言规范卷、四大真值源或生成物（除非用户第 0 步拍板明确要求）；
- 不碰 `decl_check/` 推导引擎重构（切片 C）与 `tools/orchestrator/gates.ts`（另单处理）；
- 不做 `S2.8-Z` 卷状态翻转（由后续 `B-20261202-s2-8-z-closeout` 专单完成）。

## 4. 完成标准

1. `impact_scan` 0 预测外差异；四个 `*-check` 零漂移；`npm run typecheck`、`npx tsc -p .`、`npm --prefix tools run typecheck` 均 0 错误。
2. 干净导出副本上 `cd compiler && node tools/regress.ts` **全项通过**，`--catalog` 一致；`E34` `capability` 0 新增；`docs_audit.ts` 退出码 `0`。
3. 全部 7 条台账（`D372`～`D378`）对应的基线复现探针 100% 不再复现“过检后运行违例”或错误文案。
4. 从本批次 `fuzz_seeds.json` 取新种子，跑 `fuzz.ts --n 3000` 常规档、`--gc-audit=stress` 档与 `--gc-fault` 档（三档全跑），均 **0 健全性缺陷、0 审计缺陷、0 R5b**。
5. **撤回变异（导出副本上做，每刀必红，任务日志逐刀记输出行）**：
   - **M1（`D372`）**：撤回 `gen.ts` 对 `gc?` 接收者 `Nullable.take` 的位置降级，确认 `H05`/`H05c` `E20` 回归报 `illtyped` 变红；
   - **M2（`D373`）**：将 `whileStmt` 模式匹配路径的 `rt.tend` 移回循环体之前，确认 `D373a`/`b`/`c` 运行回归报 `[UAF]` 变红；
   - **M3（`D374`）**：撤回 `OptChainExpr` 的 `gplace` 托管与 `UniqueMove` 字段处理，确认 `D374a`/`b` 报 `[DOUBLE_DROP]`/`[LEAK]` 变红；
   - **M4（`D375`）**：将 `closure` 带初值 `own` 捕获改回 `this.gv(c.init)`，确认 `D375` 运行回归报 `[DOUBLE_DROP]` 变红；
   - **M5（`D376`）**：撤回 `ownership_checker.ts` 对 `own <place>` 解构宿主的语句临时判定，确认 `val (c, d) = own tmp` 漏报 `E0207` 变红；
   - **M6（`D377`）**：撤回 `OwnExpr` 对 `SharedValue` 的对齐修复，确认 `make_cb(own c)` 在 `stress` 审计下变红。
6. `node tools/preflight.ts --task T-20261204-wave3-final-red-majors --base origin/develop` 退出码 `0`；补齐任务日志与本单末尾 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- 编写留出对抗探针攻防：① `gc?` 在嵌套普通结构体/元组字段、数组元素、空与非空路径调用 `.take()` 及其他 `Nullable` 内建；② `while ... is some(a)` 结合 `break`/`continue`/`return` 及嵌套循环与可恢复故障拆除（确认零泄漏、零 UAF）；③ `?.` 链式访问含 `UniqueMove`/`gc`/临时宿主的多种组合；④ `new heap fn[own x = s.f]` / `new gc fn[own x = r]` 在 `stress` 审计下的根守恒；⑤ `val (c, d) = own tmp`、`guard (c, d) = own tmp` 与 `if own opt is some(x)` 同类模式借用边界；
- 验收通过时在 `docs/ledger/compiler.md` 将 `D372`～`D378` 全部标记为“已验收”，并核对全仓开放 🔴 Major 正式归零（= 0），确认解锁 `S2.8-Z`！

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261204-wave3-final-red-majors` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。

---

## 人工决策记录（Q1：完成 T-20261204-wave3-final-red-majors 第 0 步设计卡、全仓 8,050 文件 im）

- **选择：** A2（（推荐）最外层结果为 UniqueMove 的 T? 可选链统一报 E0211，多跳链中终点非 UniqueMove（如 w?.r?.n）允许无拷贝链式下钻）；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-04 18:44:11 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261204-wave3-final-red-majors/decisions/T-20261204-wave3-final-red-majors_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-12-04）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：D372，gcEnterMethodGuard 的 take 分支】同意保留 E18 单测，并在 E20 补 --unchecked 动态接收者用例。补充两点：(a) jrt.ts gcEnterMethodGuard 有 3 处 take→Reserve 分支（v0===null、gc fn、通用兜底），日志里要写清锁的是哪一处；(b) M1b 必须实测撤回该分支后 E20 新用例确实变红，并逐行记输出。如果实测证明 checked 和 --unchecked 两条路都到不了这个分支，就按交接单“不得留死分支”办：写出可达性分析，然后删掉这个分支，或者只保留 E18 单测锁定并写明理由，不能留一个没有任何回归覆盖的分支。
- 【确认项 2 答复：D377】同意只修 gen.ts 和 J.compUnlinkIfMoved，不改检查器。理由：core/02 §3.1 第 4 条写明“对非拥有绑定显式写 own x，一律报 E0211”，基线检查器拒收本来就符合规范，不需要用户裁定。补充：(a) 台账 D377 只追加状态轨迹来写事实核正，并核实是 seed 180747003 还是 180747009 能复现，写准确；(b) 回归锁分两条：一条静态 E0211 负例；另一条走被拒程序进 jrt 的同一路径（与 fuzz 一致），在 gcAudit stress 下跑，作为 M6 的变红目标；(c) 再加一条被检查器接受的正例：own 形参 `own c: gc Ctrl` 原样 own 转交，在 stress 下跑，确认新加的 slot===null 分流和 compUnlinkIfMoved 清外层影子槽不会对合法程序重复清根或误清。
- 【确认项 3 答复：D379】同意按实施 SOP §4.3 纳入本单。依据是 core/02 §3.3 第 1 类“本禁令只约束 UniqueMove 位置——SharedValue 字段读取是 retain 拷贝”，以及 core/01 元素所有权三分流里 SharedValue 一行是 retain 拷贝。补充：验收线在基线实测，元组分量 `val s = own t.p0`（t: (String, i64)）和 Vec<String> 元素 `own v[0]` 也会报 [READ_MOVED]。rt.use 分流谓词要覆盖元组 FieldExpr，也要覆盖非结构性的 Vec 下标 IndexExpr，不能限定在“结构性宿主”。探针矩阵还要补：非 drop 方法里 `own self` 下的 `own self.s`（走 rt.use），以及 drop 钩子内 `own self.s` 对照（保持 rt.take）。这几格都要纳入 M7 撤回变异。
- 【D373 边界对齐 core/02 §3.4 第 9 条】把条件临时值的寿命延长到本轮循环体出口，判据应该是“该 IsTestExpr 的模式引入了绑定（借用绑定或 own 绑定）”，而不是 condHasIsTest 这种“条件里有 is 就算”。不引入绑定的模式（比如 `while mk() is some(_)`、`while mk() is null`）仍按第 9 条“每一轮条件求值后析构”，在循环体前 rt.tend。请补这一格的探针（带 drop 钩子、Origin 非空的临时值，循环体里改来源），并补嵌套循环、带标签 break/continue、循环体内 raise/?、--gc-fault 可恢复故障拆除下零泄漏、零 UAF 的运行回归。
- 【D374 探针文件拆分】按 A2 落地后，docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn 整个文件在 check 阶段被拒，`jenny run` 会拒绝执行文件里全部用例。不要改这份历史探针（它属于别的任务）；请在本单 docs/tests 目录下新建拆分探针：D373/D374b/D375 正例放一个文件，D374a 的 E0211 负例单独放一个文件，用它们来证明交接单 §4 第 3 条“基线复现 100% 不再复现”。
- 【D375 细化】只给位置形式的初值（IdentExpr/SelfExpr/FieldExpr/IndexExpr/解引用）包 OwnExpr；调用返回值这类右值初值保持 gv，不要包 own（检查器对右值上的 own 会报 W0203，gen 不应该造出这种形态）。gc_roots.ts nullifyPoints 的补登记要和 OwnExpr 分支同口径，同时覆盖 SelfExpr，不能只认 IdentExpr。补两条探针：`new heap fn[own x = s.f]`，其中 s.f 是 SharedValue 时走 D379 的 rt.use，是 UniqueMove 时预期静态报 E0214；以及 `new gc fn[own x = r]` 在 stress 审计下零残留根。
- 【D378】改完文案后，用设计卡 §0.2 的同一条 grep 复核 compiler/src 零命中；另外 E0202 冻结报错正文（:3357/:3668，会显示成“如需提前解锁请将 h 放入内层块”）也要一起改掉。docs/design/archive/v0.2-working-specs/proposals/view_conversion_and_dyn_origin_proposal.md 属于提案卷，不在本单范围，不要改。

---

## 完成情况汇总

- **当前状态**：`🔎 自检通过，待独立验收`（2026-12-04，`agy-code`）
- **实现提交**：`d73ba929`（`[agy-code] feat(compiler): 清零 Wave 3 最后 5 条红色 Major（D372～D376）及同区近邻 D377/D378/D379`）；文档/台账/种子/拆分探针随本单收口 `docs(tasks)` 提交落盘
- **8 项问题解决概况（全部为根本解决，零新增临时措施）**：
  - `D372`（🔴 Major）：`gc_guards.ts` Case A 对 `TypeNullable.take()` 无条件置 `handledAsMethod = true`；`H05`/`H05b`/`H05c` 100% 通过；补 `E20` #192（12 格 + 嵌套结构/元组/数组 `stress` + `--unchecked` `dyn_take`）与 `E18` #144（锁定 `jrt.ts` `gcEnterMethodGuard` 三处 `take → Reserve` 分支）。
  - `D373`（🔴 Major）：`gen.ts` `whileStmt`/`seqCond` 区分含绑定（双层作用域延寿 + `rt.consumeMatchHost` + `unwindTo` LIFO）与无绑定（条件末 `rt.tend`，对齐 `core/02 §3.4` 第 9 条）；补 `E20` #193（含嵌套带标签 `break`/`continue`、`return`、`raise`/`?` 与故障拆除）与拆分探针 `d373_d374b_d375_pos_repro.jn`。
  - `D374`（🔴 Major）：按 Q1 方案 A2，`ownership_checker.ts` 对最外层 `UniqueMove` 可选链一律报 `E0211`，`gen.ts` `OptChainExpr` + `jrt.ts` `optChainPath` 零拷贝下钻多跳中间 `UniqueMove` 段并托管临时宿主；补 `E0211-N125`/`N126`/`N127`、`E0211-P29`、`E20` #194 与拆分探针 `d374a_neg_repro.jn` / `d373_d374b_d375_pos_repro.jn`。
  - `D375`（🔴 Major）：`gen.ts` 闭包带初值 `own` 捕获仅对位置初值包装 `OwnExpr`（右值保持 `gv`），`gc_roots.ts` 补 `IdentExpr`/`SelfExpr` 置空点；补 `E0214-N11`、`E0214-P4`、`E20` #195（含 `heap fn`/`gc fn` `stress`）。
  - `D376`（🔴 Major）：`ownership_checker.ts` `placeRoots` 对 `ownMoves(cur.inner)` 返回 `["temp"]`，同步拒收 `val (c, d) = own tmp` 与 `guard (own opt) is some(x)`（`E0207`）；补 `E0207-N89`、`E0207-N90`、`E0207-P40`。
  - `D377`（🟡 Minor）：台账追加轨迹核正基线 `check` 已报 `E0211`（复现种子 `180747009`）；`gen.ts` `OwnExpr` 与闭包无初值 `own` 捕获无条件调用 `J.compUnlinkIfMoved` + `jrt.ts` 新增 `gcClearMovedCellRoot`；补 `E0211-N128` 与 `E20` #196，`seed=180747009` `stress` 实测 0 审计缺陷。
  - `D378`（🟡 Minor）：`ownership_checker.ts` 4 处 `E0106`/`E0202` 文案与 `fixRecipe` 全部改为推荐行内临时传参或抽成小函数；`compiler/src/`、`docs/tests/` 零残留；补 `E20` #197。
  - `D379`（🔴 Major，SOP §4.3 连带修复）：`gen.ts` `OwnExpr` 复用 `sharedValueType`，对非 `drop` 钩子 `self` 且不跨越强 `gc` 边的 `SharedValue` 投影发射 `rt.use`（跨越 `gc` 边属 `E0208` 保留 `rt.take` 对齐 `S2.8-4` 绕检，`drop` 钩子 `own self.<field>` 保持 `rt.take`）；补 `E0214-P4` 与 `E20` #198（`stress`）。
- **提交态实测门禁（`d73ba929` 导出副本）**：
  - `regress.ts`：**46 / 46**（`E16` 3093/3093、`E18` 144 passed、`E20` 198 passed、`E21` 22 passed、`E23`/`E24` 0 健全性/0 审计缺陷、`E1`/`E2`/`E3`/`E26` 全过）；`regress.ts --catalog`：**314 / 314**。
  - `impact_scan.ts`：8,050 可比文件相同 8,049，仅预期新增拒绝 1（`step0_new_majors_repro.jn:50` `E0211` × 2），**预测外影响 0**。
  - `patch_census.py`：`S=78(+0), F=28(+1), T=9(+0), R=264(+0), W=128(+0), K=45(+0), G=11(+0)`。
  - `docs_audit.ts`：失效链接 0 个；`AGENTS.md` 5.3 KB / `MEMORY.md` 37.0 KB（§1 4.3 KB）。
  - 3 档 3000 次新种子 fuzz（`B-20261204-wave3-final-red-majors/fuzz_seeds.json`：`643230000` 标准、`643230001` `--gc-audit=stress`、`643230002` `--gc-fault`）及历史种子 `180747009`（`--gc-audit=stress`）：全部 **0 健全性缺陷 / 0 审计缺陷 / 0 R5b**。
  - 撤回变异 **M1 / M1b（三分支 + exec）/ M2 / M3a / M3b / M4 / M5 / M6 / M7**（共 12 组）均在导出副本上精准转红（原行详见任务日志）。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261204-wave3-final-red-majors.md`](../log/tasks/T-20261204-wave3-final-red-majors.md)。
- **交接给独立验收（`claude-acceptance`）**：`D372`～`D379` 均已在 `docs/ledger/compiler.md` 推进至 `待验收`；请按本单验收要点独立验证留出对抗探针、确认通过后推进为 `已验收` 并核对全仓开放 🔴 Major 归零（= 0）。

---

## 验收结论

- **结论：** 已验收
- **验收方 / 日期：** `claude-acceptance`，2026-12-04；验收对象 `0af65e9d`（实现 `d73ba929`）；报告 [`2026-12-04_wave3_final_red_majors_acceptance.md`](../tests/2026-12-04_wave3_final_red_majors_acceptance.md)
- **依据：** 主控实测 `regress --full --with-cli` 46/46、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `643230003` fuzz 0 健全性 / 0 审计缺陷；验收线五维留出探针（`A1`～`A7` + `X_xmod`）39 个运行正例全部通过（基线失败 25 个），负例全部按预期报 `E0211` / `E0207` / `E0214`；11 刀撤回变异 9 刀变红、2 刀为参考执行层面观察不到的等价变异（报告 §4 写明原因）。`D372`～`D379` 均为根本修法，零新增临时措施。
- **台账：** `D372`～`D379` 追加“已验收（根本）”，总览表状态改为“已验收”；全仓 `compiler.md` 开放 🔴 Major = 0。新登记 [`D380`](../ledger/compiler.md#d380)（🟡 Minor，基线既有：宿主 `own` + 载荷 `own` 子绑定在 `if` / `guard` / `match` 误报 `E0201`，与本单根因独立，留后续排期）。
