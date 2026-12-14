# 任务交接单：`T-20261214-p23b-p39-2-iter-fn-into-iterate`（`P-23b v1.2` + `P39-2`）

- **任务 ID**：`T-20261214-p23b-p39-2-iter-fn-into-iterate`
- **所属批次**：`B-20261214-p23b-p39-2`（Wave 2B 编译器轨首拍，与 `B-20261214-fvm-3a` 物理 0 文件重叠并行）
- **优先级**：P0（直接解锁标准库批次 `S2a` `std.collections` 与 `S2b` `std.str`/`std.path`）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **权威上位依据**：
  - [`docs/design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)（`P-23b v1.2`，`P23b-Q1`～`Q8` 全部按推荐整案拍板）
  - [`docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)（`P-39 v1.2` §3.2 `P39-2` `into_iterate(own self)`，`P39-Q5` 已拍板）
  - [`docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) §3.3 & §4
  - [`docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md) §3.2 `P39-2`
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)

---

## 1. 任务目标与物理边界红线

按已整案拍板的 `P-23b v1.2`（`P23b-Q1`～`Q8`）与 `P-39 v1.2` `P39-2` 一次性全栈落地**用户 `.jn` `iter fn` / `yield` 借用迭代**与 **`into_iterate(own self)` 消费迭代**，打穿规范真值源、前端、静态检查、共用降级层、`jrt` 与 C99 原生后端（64/32 位 + ASan/UBSan/LSan + `E46` 故障注入）。

### 严格文件边界红线（与并行批 `B-20261214-fvm-3a` 零冲突）
- **严禁触碰**：
  - `compiler/src/fv/**` 与 `compiler/tests/fv/**`（专归并行批 `B-20261214-fvm-3a`）；
  - `library/std/`（标准库冻结与改造归独立批次，不随本单改动）；
  - `docs/design/archive/`（只读铁律）；
  - `docs/plan/todo.md` 之外的其他未授权计划文档。
- **严禁手改生成物**：`R14`/`R15`/`library/builtin/*.jni` 对应生成物必须由 `grammar-sync`、`diag-sync`、`builtin-sync` 生成。
- **严守架构门禁**：`E37`（零模块级可变状态）、`E43`（导入方向守卫与 `lower/`/`backend/c99/` 边界）、`E19`（TypeScript `strict` + `erasableSyntaxOnly`）、`E42`（若触及 `library/builtin/` 须按 `formal_check.ts` 同步形式化向量或核实触发条件）。

---

## 2. 本单必须交付的核心内容

### 2.1 规范正文、四大真值源同步与 `P39-2` 内建登记

1. **现行参考卷同步**：
   - `docs/design/specs/reference/01_declarations_expressions_and_control_flow.md`（`R01 §6.2`）：解除 `.jn` 用户 `iter fn` / `yield` 门禁，写入 `MAX_ITER_INLINE_DEPTH = 16`、假设-保证双边契约、受限块禁 `yield`、多 `yield` 外提语义；按 `P-23b §4.2` 改写 `R01 §6.2.2` 第 1 条（放行 `own self` 消费 `iter fn` 作消费遍历源，仅禁借用 `iter fn` 作消费源）与 `R01 §6.2.3`（`yield own` 规则：借用禁写、消费具名位置必写、右值临时量不写外层 `own` 报 `W0203`）；
   - `docs/design/specs/reference/08_ownership_and_borrowing.md`（`R08 §4.4–§4.5`）：`§4.4` 补齐用户 `iter fn` 迭代冻结与 `gc` 路径 `KB` 读守卫衔接；`§4.5` 将消费式遍历扩展至任意 `into_iterate(own self)` 与具名 `own self` `iter fn`（`for own pat in own <iter-call>`，含不可反驳元组模式 `for own (k, v) in own c`；保留双绑定 `for k, v` 专用于借用二元迭代）；
   - `docs/design/specs/reference/09_views_and_origin.md`（`R09 §4`）：登记 `YieldOrigin(iter_fn)` 并集规则与 `LocalFrame(iter_fn)` 逃逸诊断分工（`E0203` / `E0202` / `E0207`）；
   - `docs/design/specs/reference/13_gc_and_managed_heap.md`（`R13 §8.5`）：补用户 `iter fn` 经 `gc` 路径整段 `for` 自动登记 `KB` 读守卫、与内建 `§8.3` 差异及与 `§8.1` `E0215` 分工；
   - 同步校订 `docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md` 第 267 行消费二元示例为 `yield (own entry.key, own entry.val)`（对齐 `W0203`）。
2. **`R14` 文法收窄与 `grammar-sync`**：
   - 解除 `.jn` 中 `iter fn` 与 `yield` 的 `E0109` 门禁（对所有用户包与 `std` 同步开放，`P23b-Q1 = A`）；
   - **同步收窄三处产生式**（`P-23b §3.1` #1）：`TraitMethodDecl` / `ImplTraitMethod` 仅允许 `[ "async" ] "fn"`（`trait` / `impl Trait` 写 `iter fn` 解析期报 `E0105`）；拆出不含 `! ErrorSpec` 的 `IterReturnSpec`（`iter fn ... -> T ! E` 解析期报 `E0105`）；规定 `@spin` 与 `iter` 互斥（`@spin iter fn` 解析期报 `E0105`）；
   - 保留 `iter fn (mut self, ...)`、非接收者 `mut`/`own` 形参（`P23b-Q6 = A`）以及 `<iter-call> |> ...` 惰性流管道（`P23b-Q4 = A`）继续报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`；
   - 运行 `grammar-sync` 同步三件套，确保 `E1`/`E5`/`E8` 全绿。
3. **`R15` 新增 3 个专码、修订 `E0349` 与 `diag-sync`**：
   - 新增登记 3 个现行诊断码（均已核实空闲）：
     - `E0120`（符号名 `YIELD_OUTSIDE_ITER_FN`）：`yield` 出现在普通 `fn`、嵌套闭包体或契约表达式内；
     - `E0229`（符号名 `YIELD_IN_RESTRICTED_BLOCK`）：`yield` 词法嵌套于 `mask [...]`、`uncheck(...)` 或 `rcheck(...)` 受限块内；
     - `E0354`（符号名 `ITER_FN_RECURSION_OR_DEPTH`）：`iter fn` 调用图有环（自递归/互递归）或非递归静态嵌套展开深度超 `MAX_ITER_INLINE_DEPTH = 16`；
   - 更新现行 `E0349_ITER_CALL_NOT_VALUE` 判定文案（涵盖借用 `for ... in <iter-call>`、消费 `for own ... in own <iter-call>` 与惰性管道左端流源）；
   - 运行 `diag-sync` 同步生成物与相关注册表校验。
4. **`P39-2` 内建消费协议登记与 `builtin-sync`**：
   - 在 `library/builtin/vec.jni`（`Vec<T>`）、`library/builtin/scalars.jni`（`[N]T`）与 `library/builtin/slots.jni`（`InlineBuf<T, const N>`）登记 `pub iter fn into_iterate(own self) -> T`（并放开 `for own x in own b` 对 `InlineBuf<T, const N>` 的支持）；
   - 运行 `builtin-sync` 同步 `builtins.gen.ts`、`builtins_ast.gen.ts` 与 `R17`；若触发 `E42` 形式化检查须同步核验通过。

### 2.2 前端与静态检查（`decl_check` + `ownership`）

1. **声明合法性、配对与一元/二元负载分流**：
   - 允许顶层自由 `iter fn` 与名义类型固有 `impl` 的 `iter fn`（含泛型 `impl<T>` 与 `.jni`/`.jn` 配对：`.jni` 仅写签名、两侧 `iter` 与签名一致，违者 `E0114`）；
   - **借用 `iter fn`（无 `self` 或只读 `self`）**：返回类型在代入/别名展开前语法写成顶层二元组 `-> (A, B)` 时，体内全部 `yield` 须为二元 `yield (e1, e2)`，调用点须双绑定 `for k, v in ...`（单绑定报 `E0345`）；其余均为一元 `yield e`；
   - **消费 `iter fn (own self)`**：统一按一元载荷处理，返回 `-> (K, V)` 时产出常规拥有型元组值 `yield (own a, own b)`，调用点支持 `for own (k, v) in own c` 或 `for own pair in own c`（亦支持显式 `for own pat in own c.drain(...)`）；
   - `iter fn` 体内 `return expr` 带值返回报 `E0345_TYPE_MISMATCH`（仅允许无值 `return` 提前终止序列）；
   - 静态构造 `iter fn` 有向调用图 $G_{\text{iter}}$（涵盖直接调用与协议隐式 `iterate`/`into_iterate`），有环或静态嵌套展开深度 `> 16` 报 `E0354`；
   - 非 `for` 位调用 `iter fn` 报 `E0349_ITER_CALL_NOT_VALUE`；非 `iter fn` / 嵌套闭包内写 `yield` 报 `E0120`；词法位于 `mask`/`uncheck`/`rcheck` 块内写 `yield` 报 `E0229`。
2. **假设-保证双边 `yield` 所有权契约、`YieldOrigin` 与共享域 `KB` 保护**：
   - 定义处将每条 `yield` 建模为 CFG 分叉（正常恢复边 + 提前退出逆序 LIFO 析构边），独立验证借用、移交与回边完整性；
   - 借用 `iter fn` 禁 `yield own`（`E0211_IMPLICIT_MOVE_FORBIDDEN`）；消费 `iter fn` 对 `UniqueMove`/`SharedValue`/未定泛型 `T` 具名位置必写 `yield own`（漏写 `E0211`），对具体 `TrivialCopy` 具名位置与所有右值临时量直接写 `yield expr`（多写外层 `own` 报 `W0203_REDUNDANT_OWN`）；
   - `FlowImpl` 汇总 `YieldOrigin(iter_fn)`：支持 `split_byte(s: str, sep: u8) -> str` 溯源 `In(s)` 后合法返回子切片；`LocalFrame(iter_fn)` 局部视图逃逸分别报 `E0203` / `E0202` / `E0207`；
   - 调用侧冻结与 `gc` 保护：本地/独占路径加 `R08 §4.4` 迭代冻结锁；经 `gc` 共享边到达的接收者或借用实参——若产出视图且 `YieldOrigin` 含 `self` 静态报 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`，若产出非视图则在整段 `for` 寿命内自动登记 `R13 §8.5` 读访问 `KB` 隐式守卫（正常/`break`/`return`/`?`/故障退出按 LIFO 释放，别名写入触发 `RUNTIME_BORROW_VIOLATION`）；
   - `iter fn` 函数体（含 `DropEff`）的效果摘要按既有 `inferEffects` 规则并入调用方效果集（跨模块经 `.jnsum` 传递）。

### 2.3 共用卫生降级层、`jrt` 与 C99 原生后端（含跨模块私有符号按需提升）

1. **基于 `SymbolId` 的卫生展开与两档结构化降级（`backend/lower/` + `backend/js/` + `backend/c99/`）**：
   - 严格在已解析 `SymbolId` 的 Core IR 展开，零标识符文本拼接、零变量名捕获；
   - **单 `yield` 站点（$m = 1$）**：直接原位内联调用方 `body`，`continue`/`break`/`break :outer`/`return`/`raise`/`?` 直接降级为标准嵌套块控制流与 LIFO 析构；
   - **多 `yield` 站点（$m \ge 2$）**：将调用方 `body` 外提为**唯一一份不可逃逸局部函数**（C99 `static` 辅助函数 + 栈 `env*`；JS/`jrt` 词法嵌套函数），采用无冲突控制码 `0`（`CTRL_NEXT`）、`1`（`CTRL_BREAK`）、`2`（`CTRL_RETURN`）、`3 + 2*k`（`CTRL_OUTER_BREAK(k)`）、`4 + 2*k`（`CTRL_OUTER_CONT(k)`）并实现**嵌套多 `yield` 展开的逐层转译**（`P-23b §3.3`）；严禁使用 C11 跨块 `goto` 回跳；
   - **6 类控制流精确 LIFO 析构**：覆盖 `body` 内 `continue`、`break`、`break :outer`/`continue :outer`、`return`/`raise`/`?`、`iter fn` 内 `break`/`continue`、以及运行期可恢复故障（C99 全部活跃局部与外提帧槽位纳入 `frameCleanupFn`，零泄漏、零双释）。
2. **跨模块 `pub iter fn` 与 C99 私有符号按需提升（`P23b-Q3 = A`）**：
   - 允许 `pub iter fn` 读取本结构体私有字段与调用本模块私有辅助函数/私有 `static`；
   - C99 多 TU 编译时静态收集被 `pub iter fn` 可达的本模块私有项，按需提升为带包/模块唯一前缀的外部链接内部符号（`__jn_int_<pkg>_<mod>_<sym>`，去 `static`），原型写入内部展开头（`<mod>.iter.internal.h`，绝不污染公开 `.h` 防火墙头或 `.jni`）；
   - `InlineBuf<T, const N>` 的 `into_iterate(own self)` 在 `jrt` 与 C99（64/32 位）均实现中途 `break`/`return`/`?`/故障时仅析构剩余活前缀槽位（不触及已产出槽位与未初始化尾部 `[len, N)`，含 `gc U` 活前缀根零漏扫）。

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261214-p23b-p39-2-iter-fn-into-iterate.md` 并回答以下具体问题：
1. **现行 `for` / `iter fn` / `yield` 触点全盘扫描**：列出 `syntax/`、`verify/decl_check/`、`verify/ownership/`、`backend/lower/`、`backend/js/gen.ts` 与 `backend/c99/` 中处理 `ForStmt`/`YieldStmt`/`iterate`/`enumerate` 的全部入口与 `E0109` 拦截点；
2. **多 `yield` 外提局部函数与嵌套控制码转译设计**：给出 `env` 结构体布局、`ret_slot` 共享规则、`frameCleanupFn` 异常拆除链衔接与嵌套多 `yield` 深度减 1 转译伪代码，并说明为何严守 `Ref-3` 0 值循环与 `E43` 依赖方向；
3. **跨模块 C99 私有符号按需提升与 `.jnast`/Core IR 载体设计**：核实多文件包下 `check_file.ts` / `backend/c99/` 如何传递跨模块 `pub iter fn` 的已验证 Core IR 与 `<mod>.iter.internal.h` 链接闭环；
4. **`gc` 路径 `KB` 读守卫与 `E42` 核查**：确认现行 `jrt` 与 C99 `KB` 读守卫 API 复用方案，以及改动 `library/builtin/{vec,scalars,slots}.jni` 对 `tools/formal_check.ts`（`E42`）的实际影响。

---

## 4. 验收标准与门禁要求

1. **全量回归与守卫**：
   - `node compiler/tools/regress.ts --full` 全绿（含 `E1`/`E5`/`E8`/`E16`/`E19`/`E37`/`E42`/`E43`/`E46`/`E49`/`E50`）；
   - `node compiler/tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **正反例矩阵与撤回变异全覆盖**：
   - 完整覆盖 `P-23b §4.1` 全部正反例 **`P1`～`P4`** 与 **`N1`～`N7`**，以及新增三码 **`E0120`** / **`E0229`** / **`E0354`** 与 **`E0349`** / **`E0105`**（`trait` / `! E` / `@spin iter`）/ **`E0109`**（`mut self` / `mut` 形参 / `|>` 管道）的 `spec_corpus` 正反例语料；
   - 补齐 `E50` 双后端黄金差分（含跨模块 `pub iter fn` 调私有自由函数、`P1`～`P4`、嵌套多 `yield` 带标签 `break :outer`/`continue :outer`、`InlineBuf<T, N>` `for own x in own b` 中途退出、64 位 + 32 位与 ASan/UBSan/LSan 零泄漏）与 `E46` 故障注入（多 `yield` 站点与 `into_iterate` 中途故障零双释零泄漏）；
   - 执行关键撤回变异自证（如撤回 `gc` 路径 `KB` 守卫、撤回 `E0229` 受限块检查、撤回 `E0354` 递归环检测、撤回多 `yield` 嵌套控制码转译），均须被新增测试立即击杀；
   - 本批独立 fuzz 种子区间见 `docs/orchestrator/batches/B-20261214-p23b-p39-2/fuzz_seeds.json`：`[372486000, 372487000]`。
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261214-p23b-p39-2-iter-fn-into-iterate.md` 逐项标明“根本解决 / 临时补丁”，如实填写全量实测结果；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-13）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- [Missed downstream consumer, must fix] The card writes ForStmt.iterFn for implicit protocol loops (including builtin for own x in own v and user for x in ring). In those loops s.iter is not a CallExpr. Current consumers all assume 'iterFn set ⇒ s.iter is an iter call'. Most dangerous is compiler/src/verify/ty_coverage.ts:65 (iterCalls.add(o.iter)): it would exempt the implicit source expression (an IdentExpr etc.) from the type-coverage invariant, which fails open, and the card's §1.2 marks this file 'compatible, no change'. Change it so only explicit iter calls (iterFn.implicit !== true) are exempt. Also branch on implicit in backend/js/gen.ts:3704 (unconditional cast to CallExpr), backend/c99/emit_stmt.ts:1108-1125 classifyBuiltinForIter (iterFn set + non-call currently goes straight to user_iter_fn and throws), backend/lower/gc_guards.ts:1868 and verify/borrow_cfg/build.ts:1229. Add one holdout probe showing the implicit source expression is still covered by assertTyCoverage. Builtin borrowing implicit loops and range literals keep iterFn undefined, so behaviour of the red-line file fv/vir_lower.ts:1600 stays the same.
- [Missed test files] compiler/tests/c99/core_tests.ts:939-946 and compiler/tests/c99/p1b_codegen_tests.ts:733-742 both assert that a user iter fn throws C99UnsupportedError (DOMAIN_DEFERRED_TO_V0_3). They go red once this task lands. Convert them in the same batch: the positive path becomes a positive case, and the fail-closed reverse probe switches to something still deferred (iter fn with mut self, or a |> pipeline). Also re-check compiler/tests/parser/run_tests.ts:85-103 and 388 ('deferred constructs parse' / full_constructs --allow-vnext) and compiler/tests/parser/coverage_table.ts:98.
- [Ruling on FC-4] '.jni iter fn with a body reports E0105' has no spec text behind it. R05 §1 states E0105_JNI_PARSE_ERROR only for a const fn body in .jni. On the baseline a plain fn with a body in .jni gets zero diagnostics (I ran this). P-23b §3.4 #3 says only that the blueprint holds signatures and names no code. So this task does not add that error. Keep only the E0114 for iter / plain fn mismatch between the two sides, which handoff §2.2 #1 states explicitly. If the implementer thinks the body ban is needed, register it in the ledger for a separate decision; do not implement it in this task.
- [Spec sync, alignment only] (a) P-23b §4.2's code table lists E0229's definition sites as 'R01 §6.2, R04 §5', but the card's spec list has no R04. Add one sentence to R04 §5 (mask/uncheck/rcheck restricted blocks) saying yield is forbidden there, cross-referencing R01 §6.2, and keep the definition-site column of the R15 E0229 row consistent. (b) Handoff §2.2 #1 requires E0114 when the two sides disagree on iter. In the R05 §1 pairing list, add an iter-modifier consistency entry next to the existing const-modifier one (iron rule 3: spec and compiler switch in the same batch).
- [Reply to confirm item 1, R14] Confirmed. Splitting ImplDecl into inherent and trait alternatives without renaming the production, adding IterFnDecl / IterReturnSpec without ! ErrorSpec, and removing iter from FnHeader all match P-23b appendix E.3 #1 and appendix F. The trait-impl branch also drops ConstFnDecl; that matches R19 §3 ('const fn in impl Trait is a parse-time E0105'), and the baseline already reports E0105 (I ran this), so no new rejection is added. production_probes must cover both ImplDecl branches, IterFnDecl and IterReturnSpec, and E1/E5/E8 must all pass. No grammar change is needed for @spin iter fn.
- [Reply to confirm item 2, E0345-N452] Confirmed. Rewrite it as 'a user struct without iter fn into_iterate(own self) used in for own reports E0345', and update the spec: line to cite R08 §4.5 / P39-2. Separately add a positive spec_corpus case for InlineBuf for own x in own b, plus a corpus case for for own (k, v) in own c on a user type.
- [Reply to confirm item 3, C99 __fr cleanup slot] Confirmed in scope. Handoff §2.1 #4 also registers into_iterate for Vec / [N]T, and P-23b §3.3 rows 2/4/6 require consuming iteration to destroy leftover elements correctly on early exit and on faults, so this is the same touchpoint and the same root cause. Write a red probe first to show whether Vec / [N]T for own leaks or double-frees on baseline after an early return / ? / fault. If a defect is confirmed, register it in the ledger as found and fixed in this task, and mark it as a root fix in the log. E46 fault injection must cover early exit for all three containers.
- [Reply to confirm item 4, gates and seeds] Confirmed. The implementer runs the gates via orchestrator.ts verify; --full belongs to the acceptance line (implementation SOP §5). If the C99 multi-TU work does end up touching any E16X_FULL_TRIGGERS entry (for example compiler/src/jenny_cli.ts or check_file.ts), the implementer must also run --full. For the batch fuzz seeds, follow agent_collaboration.md §4 #6 and the store.ts:973 format: rewrite as {schema_version:1, batch_id, seed_range, allocations:[{seed, task_id, phase:"IMPLEMENTING", allocated_at}]}, and do not touch the global docs/tests/fuzz_seeds.json.
- [Generic caller] If ForStmt.iterFn ends up carrying TypeExpr (typeArgs / implTypeArgs), the ForStmt branch of sema/type_subst.ts and mono must substitute them. Otherwise the backend must re-derive them from the already-substituted receiver / argument types. Add one E50 probe where a generic caller (e.g. fn sum<T: Int>(r: RingBuf<T>)) iterates a generic impl<T> iter fn.
- [Log wording] In impact-predict, library/archive/v2.0_std/collections/vec.{jn,jni} and vec_deque.{jn,jni} have 0 E0109 on baseline (I measured E0105×180/132 and E0110×4). The log line 'each contains 2-6 iter fn/yield E0109' is wrong and needs correcting. Keeping them in expected_other_change is harmless: preflight only prints a hint for predicted-but-unchanged files. The spec_corpus cases containing iter/yield (E0109-N3, E0211-N10, E0311-N2, E0345-N40/N43/P13, E0349-N1~N5/P1/P3) and docs/tests/.../r06_inherent_impl_bounds_hole.jn are expected not to change. Confirm in the self-check that E0211-N10 (for i, own x in own v still E0211) and E0345-N43 (a plain fn iterate is not promoted) are unaffected.

---

## 完成情况汇总

- **当前状态**：🔎 **自检通过，待独立验收**（实施线：`agy-code`，2026-12-14）
- **任务日志**：[`docs/log/tasks/T-20261214-p23b-p39-2-iter-fn-into-iterate.md`](../log/tasks/T-20261214-p23b-p39-2-iter-fn-into-iterate.md)
- **核心提交（对照基准 `develop`）**：
  - `da8a22142`：落地 `P-23b v1.2` 与 `P39-2` 全栈（规范卷 `R01`/`R04`/`R05`/`R08`/`R09`/`R13`/`R14`/`R15`/`R17`、三大真值源 `*-sync`、前端/静态检查/所有权与 `YieldOrigin`/`gc` `KB` 守卫、`lower/iter_inline.ts`、`jrt` 与 C99 单/多 `yield` 展开与 `<mod>.iter.internal.h` 私有符号防火墙、40 份一分支一文件 `spec_corpus` 语料、8 用例双后端 `p23b_p39_2_iter_fn_tests.ts` 接入 `E49` `T20`、基线 C99 `for own` 泄漏台账 `D476` 登记与根治）
  - `d13175174`：强化 `T20_2` 4 层嵌套多 `yield` 控制码平移断言以击杀 `M4a`/`M4b` 撤回变异
  - `dab5c33c1`：校准 `impact-predict`
  - `9c25a7971`：修复 `for` 解构/元组模式绑定子分量类型投影，消除 `E34` 能力缺口
- **提案与台账同步**：
  - 提案卷首与 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md) 中 `P-23b`、`P-39` 状态均已更新为“🔎 自检通过，待独立验收”；
  - 新登记并根治台账 **[`D476`](../ledger/compiler.md)**（基线 C99 `for own` 提前返回/故障残余未析构）。
- **提交态实测数字（`node tools/orchestrator.ts verify` @ `9c25a797`，耗时 `468.4s`）**：
  - `preflight`：通过；`impact_scan`（vs `develop`）：`9992` 可比对、`0` 预测外变化（`0` 新增拒绝、`1` 新增接受、`11` 其他变化）；
  - `patch_census`：`S=108(+6) F=45(+2) T=7(+2) R=214(+0) W=171(+5) K=37(+4) G=13(+0)`；
  - `regress.ts`：**`50 / 50` 全绿**（`E16` 3483/3483、`E34` 3594 单元 0 capability 跳过、`E42` `formal_lags=0`、`E49` 20/20、`E50` 85/85 + GCC）；
  - `regress.ts --catalog`：**一致**；`docs_audit.ts`：退出码 `0`（0 断链）；
  - 新种子 Fuzz（本批次登记表 `372486000` 3000 轮 + `372486001` `--gc-fault` 1000 轮）：**`soundness_defects = 0`、`audit_defects = 0`、`R5b = 0`**；
  - 4 项撤回变异（`M1` `gc` `KB` 守卫、`M2` `E0229`、`M3` `E0354`、`M4a`/`M4b` JS/C99 嵌套控制码平移）：**4 / 4 全部击杀**。
- **留待验收线核查要点**：
  - 按实施 SOP §5 由验收线运行 `regress.ts --full` / `--cross-check` 并补齐独立留出探针；
  - Linux `aarch64` 宿主无 `-m32` 工具链，32 位覆盖 `targetPtrBytes: 4` 的代码生成与布局单测（64 位覆盖原生运行 + ASan/UBSan/LSan + `E46`）。

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance`，2026-12-14；验收对象 `673c5b5a`；报告 [`2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md`](../tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md)
- **概况**：主控门禁全绿（`regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、两组新种子 fuzz 健全性缺陷 0）。本单健全性缺陷为 0。撤回变异 5 刀里击杀 4 刀（E0114、E0120、消费 `yield own` 的 E0211、D476 剩余元素析构）。留出探针 52 个，通过 48 个。D476 经基线实测属实，本单修法为根本修复。
- **必改清单**（三项都是本单范围内、根因清晰的局部修复；完成后请在文末追加 `## 完成情况汇总（返工）`）：
  1. **F1**：`compiler/src/backend/js/gen.ts` 的 m = 1 单 yield 直联路径，在发射调用方循环体时没有把 `iterExpandStack` 栈顶切回调用方的展开上下文。结果是“iter fn 用 for 委托另一个单 yield iter fn 再 yield”（含 iter fn 体内隐式协议 `for x in s`、多 yield 包单 yield、深度 1～16 的委托链）在 jrt 上报 `unrunnable：yield 不在 iter fn 展开上下文内`，而 C99 结果正确。需要修复，并把这几种形态加进 T20 做双端对拍（对应探针 `h13` / `h17` / `h18`）。
  2. **F2**：C99 的 `all_fns` 种子枚举（`compiler/src/backend/c99/context.ts` 约 1012 行）、`emitAllFnsEntry`，以及 jrt 的 `jenny run --all` 驱动，都把 `iter fn` 当成可调用的自由函数，导致 C99 编译失败、jrt 报 unrunnable。`node tools/c99_diff.ts --full` 在本单语料 `E0114-P31`、`E0354-P1` 上失败 2 项，基线是 0 项。需要排除 `iter fn` 并补用例锁住（对应探针 `h08`）。
  3. **F3**：`ty_coverage.ts` 只豁免显式 iter 调用的改动没有被锁住：撤回后 T20、E31、E36 仍全绿。需要补一个经 `tyCoverageGaps` 的断言（第 0 步核对补充 #1）。
- **台账 / 提案**：本轮不追加“已验收”。D476 留待复核通过时追加。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 **自检通过，待独立验收**（实施线：`agy-code`，返工轮 1，2026-12-14）
- **返工代码提交**：`5d66cdb5c`（`F1`、`F2`、`F3` 全项根本解决，0 临时补丁）
  - **F1**：修复 `compiler/src/backend/js/gen.ts` `m = 1` 单 `yield` 直联 `onYield` 发射调用方循环体时的 `iterExpandStack` 栈切换（截断至 `callerIterStackLen` 并在 `finally` 还原，不再清零外层 `inIterBody`）；在 `T20` 新增 `T20_9_single_yield_delegation_chains` 覆盖单 `yield` 委托链、隐式协议条件 `yield` 与多 `yield` 包单 `yield` 三类双端场景。
  - **F2**：在 `c99/context.ts`（`all_fns` 种子）、`c99/emit_stmt.ts`（`emitAllFnsEntry`）、`jenny_cli.ts`（`jenny run --all`）与 `tools/c99_diff.ts` 全口径排除 `iter fn`（`!it.isIter`）；在 `T20` 新增 `T20_10_all_fns_excludes_free_iter_fn` 锁定双端 `all_fns` / `--all`。
  - **F3**：在 `T20_8` 与 `compiler/tests/core/typed_core_tests.ts`（#21）补齐 `tyCoverageGaps` 级断言——人为清空隐式 `for x in s` / `for own y in own b` 源节点 `ty` 必被检出，显式 `for z in gen()` 的 `CallExpr` 保持豁免。
- **返工提交态实测数字（`@ 5d66cdb5c`）**：
  - 52 条验收留出探针（`run_probes.ts`）：**52 / 52 通过（失败 0）**（`h08`/`h13`/`h17`/`h18` 全绿）；
  - `c99_diff.ts --full`：**`runtimeDiffPassed=705，compileOnlyDriverLimitPassed=101，exempt=8，failed=0`**（耗时 `120.82s`）；
  - `spec_corpus.ts --cross-check`（因触及 `jenny_cli.ts` 补跑）：**`3505 条 × 5 遍 + CLI 16 条差异 0`**（耗时 `124.7s`）；
  - `node tools/orchestrator.ts verify`（`5d66cdb5`，耗时 `468.0s`，已入账）：`preflight` 通过、`impact_scan` 0 预测外变化、`patch_census` `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`、**`regress.ts` `50 / 50` 全绿**、**`regress.ts --catalog` 一致**；
  - `p23b_p39_2_iter_fn_tests.ts`：**10 / 10 通过**；`typed_core_tests.ts`：**22 / 22 通过**。

## 复核结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance`，2026-12-14（返工轮 1 的复核）；验收对象 `d52b3d39`；报告 [`2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md`](../tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md)
- **概况**：首轮 F1、F2、F3 都已根本修复。撤回变异 4 刀（MA2、MF、MG、MH）全部被 T20_8、T20_9、T20_10 以及 typed_core #21 击杀，首轮 52 个留出探针全绿。主控门禁全绿（`regress --full` 50/50、fuzz `372486004` / `372486005` 健全性缺陷 0）。本单健全性缺陷为 0。
- **必改清单**（本单范围内、根因清晰的局部修复；完成后请在文末追加 `## 完成情况汇总（返工）`，标明是返工轮 2）：
  1. **F4**：C99 多 TU 下，跨模块三层委托会让外提循环体函数落进错误的 TU。复现形态：模块 `lib` 的 `pub iter fn twice_each` 用隐式协议 `for x in r` 调 `Ring.iterate`，`Ring.iterate` 里先内建 `for`、再委托私有单 yield 的 `iter fn base`，主模块调 `lib.twice_each`。结果 `C_COMPILE_FAILED`（`lib.c` 中 env 类型未知、`__jn_ybody_…` 未声明）；jrt 正确得 16；同样代码单模块时 C99 也正确。根因：`compiler/src/backend/c99/emit_stmt.ts` 约 2245 行按 `activeUnitKey` 写 env typedef 和前向声明，而外提函数定义按 `yBodyState.modKey = callerFn.modKey` 写（约 3031 行）。跨模块展开时 `callerFn.modKey` 被临时切到定义模块，两边就落进了不同的 TU。修法：外提的 typedef、前向声明、定义统一写进调用方所在 TU，名字解析用的 `modKey` 与输出 TU 分成两个字段；补 T20 双端用例和一刀撤回变异。修完后留出探针应 56/56（含 `m08_cross_module_delegate`），`c99_diff --full` 应 0 失败。
- **台账 / 提案**：本轮不追加“已验收”。D476 留待复核通过时追加。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 **自检通过，待独立验收**（实施线：`agy-code`，**返工轮 2**，2026-12-14）
- **返工轮 2 代码提交**：`bbd232c49`（`F4` 根本解决，0 临时补丁）
  - **F4**：在 `compiler/src/backend/c99/context.ts` 与 `compiler/src/backend/c99/emit_stmt.ts` 将 `ActiveFnState` 的名字解析模块键（`modKey`）与物理输出 TU 键（`readonly outputUnitKey`）分离，`emitUserIterForStmt` 的 env typedef / 前向声明与 `finalizeFunctionDef` 的清理帧 / 外提函数定义统一写入 `outputUnitKey`（调用方物理 TU）；在 `T20` 新增 `T20_11_cross_module_nested_delegate_hoist_tu`（双端 = 16，断言 `lib.h` 零泄漏私有符号、`lib.c` 不含 `__jn_ybody_`）并在导出副本完成 F4 撤回变异自证（`T20_11` 击杀，rc=1）。
- **返工轮 2 提交态实测数字（`@ bbd232c49`）**：
  - 56 条验收留出探针（`run_probes.ts`）：**56 / 56 通过（失败 0）**（含 `m08_cross_module_delegate 双端 = 30`，ASan/UBSan/LSan 零活块）；
  - `c99_diff.ts --full`：**`runtimeDiffPassed=705，compileOnlyDriverLimitPassed=101，exempt=8，failed=0`**（耗时 `120.03s`）；
  - `node tools/orchestrator.ts verify`（`bbd232c4`，耗时 `469.8s`，已入账）：`preflight` 通过、`impact_scan` 0 预测外变化、`patch_census` `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`、**`regress.ts` `50 / 50` 全绿**、**`regress.ts --catalog` 一致**；
  - `p23b_p39_2_iter_fn_tests.ts`：**11 / 11 通过**；F4 撤回变异：**已击杀**。

## 复核结论

- **结论：** 待用户裁定
- **验收线 / 日期**：`claude-acceptance`，2026-12-14（返工轮 2 的复核）；验收对象 `9a9e2eac`；报告 [`2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework2.md`](../tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework2.md)
- **概况**：F4 已根本修复（物理输出 TU 与名字解析模块分开），撤回变异被 T20_11 击杀，前两轮的 56 个留出探针全绿，主控门禁全绿，本单健全性缺陷为 0。
- **新发现 F5（首轮即存在）**：jrt 的 `closure()` 进入闭包体时，没有隔离 `iterExpandStack` / `hoistedYBodyStack`。iter fn 体内带 `return` 的闭包会生成非法 JS，进程崩溃（探针 `h22`、`m09`）。多 yield 外提的调用方循环体里带 `return` 的 f64 闭包会被**静默算错**：jrt 得 4，C99 得正确值 25（探针 `h23`）。F5 与首轮 F1 同根因（jrt 展开上下文栈没有按函数边界划界），属于铁律 5 所说的同类复发，并且本单已经用掉 2 轮返工，所以交用户裁定。
- **建议**：选 A，做第 3 轮返工（总上限内的最后一轮），改为“边界收拢”：把展开上下文并入函数级的保存与清空，再补一张 {闭包、嵌套 iter、外提体、直联体} × {return、raise / ?、break、continue} × 双后端的边界矩阵测试。备选 B 是先出结构方案；C 是登记台账后直接收尾，不推荐。
- **台账 / 提案**：本轮不追加“已验收”。

---

## 人工决策记录（Q1：Rework round 2 re-review: F4 is root-fixed and its withdrawa）

- **选择：** A（Send back to the implementation line for a 3rd rework (the last one within the cap), with a 'boundary consolidation' fix instead of a point fix）；动作：resume（→ IMPLEMENTING）
- **说明：** 再修一轮
- **拍板人与时间：** human，2026-12-14 11:14:15 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261214-p23b-p39-2/decisions/T-20261214-p23b-p39-2-iter-fn-into-iterate_Q1.md`

---

## 完成情况汇总（返工）

- **当前状态**：🔎 **自检通过，待独立验收**（实施线：`agy-code`，**返工轮 3**，2026-12-14，承接用户决策 Q1 = A）
- **返工轮 3 代码提交**：`636ac3b67`（`F5` 边界收拢根本解决，0 临时补丁）
  - **边界收拢（`compiler/src/backend/js/gen.ts`）**：将 `iterExpandStack`、`hoistedYBodyStack`、`iterInlineDepth` 与 `scopes`、`loops`、`fn` 合并为统一函数边界快照 `pushFreshFnBoundary()` / `popFnBoundary()`，统一覆盖全部 7 处独立函数边界（`emitFn`、`closure`、`emitAssert`、`emitImplConst`、`emitConst`、`AssocTypeBinding`、`emitStructInvHelper`）；同步收拢 `emitUserIterForStmt` 3 处展开边界（`$ybody`、进入 `iter fn` 体时隔离 `hoistedYBodyStack = []` 防外层外提体劫持内层 `while`/`for` 的 `break`/`continue`、`m = 1` 直联切换回调用方时还原 `hoistedYBodyStack` 并截断 `iterExpandStack`）。
  - **边界矩阵与撤回变异（`T20_12_boundary_consolidation_matrix`）**：补齐 `{closure, nested iter, hoisted body, direct-inline body} × {return, raise/?, break, continue} × {jrt, C99}` 双端正交矩阵（含 ASan/UBSan/LSan 零活块，双端 = `2177`），导出副本 3 刀撤回变异（`M5a` 撤回 `iterExpandStack=[]`、`M5b` 撤回 `hoistedYBodyStack=[]`、`M5c` 撤回进入 `iter fn` 体清空 `hoistedYBodyStack`）全部由 `T20_12` 击杀。
- **返工轮 3 提交态实测数字（`@ 636ac3b67`）**：
  - 61 条验收留出探针（`run_probes.ts`）：**61 / 61 通过（失败 0）**（含 `h22`=6、`h23`=25、`h24`=10、`m09`=576、`m10`=1070，ASan/UBSan/LSan 零活块）；
  - `c99_diff.ts --full`：**`runtimeDiffPassed=705，compileOnlyDriverLimitPassed=101，exempt=8，failed=0`**（耗时 `196.99s`）；
  - `node tools/orchestrator.ts verify`（`636ac3b6`，耗时 `566.6s`，已入账）：`preflight` 通过、`impact_scan` 0 预测外变化、`patch_census` `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=39(+6) G=13`、**`regress.ts` `50 / 50` 全绿**、**`regress.ts --catalog` 一致**；
  - `p23b_p39_2_iter_fn_tests.ts`：**12 / 12 通过**；3 刀 F5 边界撤回变异：**3 / 3 全部击杀**。

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-14（返工轮 3 的复核，承接用户决策 Q1 = A）；验收对象 `570c252d`；报告 [`2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md`](../tests/2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md)
- **概况**：F5 已按“边界收拢”方式根本修复。jrt 的 7 个独立函数边界（顶层函数、闭包、常量、impl 常量、关联类型、蓝图断言、invariant 辅助）都改走统一快照 `pushFreshFnBoundary` / `popFnBoundary`，iter fn 体和 m=1 直联调用方体这两个展开边界也同步收拢。验收线独立撤回 3 刀（MJ 闭包不隔离、MK 进入 iter 体不置空外提栈、ML 直联不切回调用方外提栈），全部被 `T20_12` 和留出探针双重击杀。D476 的变异 ME 仍被击杀。留出探针 67/67 通过（本轮新增 `h25`～`h29`、`m11`）。主控门禁全绿（`regress --full` 50/50，fuzz `372486008` / `372486009` 健全性缺陷 0）。本单健全性缺陷为 0，无临时补丁。
- **修复性质**：F1～F5 与 D476 全部是根本修复。三轮暴露的“展开上下文跨嵌套边界记账”这一类问题，已在 jrt 侧收拢到单一入口；C99 侧本来就按函数挂载。铁律 5 的复发链就此终止。
- **台账 / 提案**：D476 追加“已验收（根本）”；P-23b 提案文件状态行追加“已验收”；P-39 提案文件状态行与总表行追加“本单部分已验收”（P39-2）。提案总表 README 的 P-23b 一行被验收写入守卫拦下（`accept_rules.ts` 的提案行正则只认 `P-数字`，不认 `P-23b`），需要合入时由主控或用户补写“→ **已验收（报告 2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md）**”。`todo.md` 里没有本单专属的勾选行，不改。
- **需留意**：`patch_census` 的 `K` +2 只是两个展开栈从 `readonly` 改成可变字段造成的计数变化。首轮报告“需留意事项”第 2～6 条仍然有效。
