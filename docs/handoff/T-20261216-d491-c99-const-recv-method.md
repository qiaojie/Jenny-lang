# 任务交接单：`T-20261216-d491-c99-const-recv-method`（`D491` C99 常量与无载变体接收者方法分派根治）

- **任务 ID**：`T-20261216-d491-c99-const-recv-method`
- **所属批次**：`B-20261216-d491-c99-const-recv-method`（编译器定向缺陷修复单，解除标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 阻塞）
- **来自 / 交给**：`agy-design`（根因定位、台账登记与起草） → `agy-code`（实施修复与回归） → `claude-acceptance`（独立留出探针、副作用单次求值锁与撤回变异验收）
- **优先级**：P0（阻塞 `v0.3` 标准库 Batch S1-1 `std.math` 门面收尾）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **执行宿主**：Linux `aarch64`（带 `clang` / `gcc` 与 ASan/UBSan/LSan，**无 32 位原生工具链**；本单 32 位覆盖由 `E49` / `generateC99Program(..., { targetPtrBytes: 4 })` 代码生成校验保证，真 32 位原生编链运行由用户在 Windows 宿主补测，不作为当前宿主硬门禁）
- **结构设计卡**：不适用（`step0_required: false`——定向单一根因缺陷修复，收口 `emit_call.ts` / `emit_agg.ts` 的 `2b` 静态路径入口判据与静态/实例区分，不改变 AST 语义身份，不新增旁注表或平行状态）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d491)（`D491`）
  - 规范依据：[`docs/design/specs/reference/02_type_system.md`](../design/specs/reference/02_type_system.md)、[`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与实测根因

在 `D487` 合入 `develop` 并同步到标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 的工作树后，`isize` 扩展 Trait 方法已全部通过 C99 代码生成，但在 `PI.to_degrees().approx_eq(180.0, 1e-12)` 处命中了被前错遮盖的第二个 C99 后端缺陷：

```text
[MISSING_SELF_RECV] C99 代码生成内部失败关闭：实例方法 `to_degrees` 缺少接收者
```

**根本原因（经源码逐行核实）**：
1. `compiler/src/backend/c99/emit_call.ts` L771 的 `tryExtractStaticTypePath(targetExpr)`（定义于 `compiler/src/backend/c99/emit_common.ts` L661）会匹配**任意** `IdentExpr` 或 `FieldExpr` 链；L772 仅排除局部变量（`ctx.lookupLocal(staticPath[0]!) !== null`），导致所有**非局部变量的值接收者**——包括模块常量（`PI`、`mod.PI`）、标量/类型关联常量（`f64.MAX`、`S.K`）、枚举无载变体（`Ordering.Less`、`MyEnum.Unit`）、错误无载变体（`MyErr.V`）——全部误入 `2b` 静态类型头调用分支。
2. 在 `2b` 内：
   - L835 取 `hostTy = e.inst.call.recvTy`（此处为接收者值类型 `f64`）；
   - L842 调 `tryFindMonoMethod(ctx, hostTy, fieldName, ...)` 时**未过滤掉带 `self` 的实例方法**（`userStatic.decl.params[0]?.isSelf === true`），直接命中实例方法 `FloatMathExt.to_degrees(self: f64)` 并传入 `recv = null` 调用 `emitCallWithNamedReorder`，立即抛出 `MISSING_SELF_RECV`；
   - L874 的 `isModuleConstHead` 判断写在 L842 与 L850 之后，既拦不住 L842 的误命中，也拦不住 **L850–853 在尚未确认命中 `BumpArena` 或 `tryEmitBuiltinStaticCall` 之前就提前发射实参求值语句 `bArgs`**——当实参含副作用且静态探测返回 `null` 回退到 `2c` 时，会导致实参被**二次求值**。
3. 同类入口在 `compiler/src/backend/c99/emit_agg.ts` L152–246（`tryExtractStaticTypePath(e.target)` 用于静态成员/无载变体访问 vs 实例字段访问）也采用相同模式，需同步核查模块常量/无载变体作为结构体或元组字段访问基址（如 `CONST_POINT.x`、`mod.CONST_POINT.x`、`S.CONST_POINT.x`）时不会误入静态路径。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

### 2.1 先建任务日志与修复表，先写红测
1. 按 [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) §4 新建任务日志 `docs/log/tasks/T-20261216-d491-c99-const-recv-method.md`，写明影响面触点表（grep `tryExtractStaticTypePath` 全仓命中点逐一判定）、修复表（修法性质为**根本**）与验收矩阵。
2. 先在 `E50`（新增独立测试文件如 `compiler/tests/c99/d491_const_recv_method_tests.ts` 并接入 `compiler/tools/c99_diff.ts`）写最小复现红测（至少覆盖 `PI.to_degrees()`、`f64.MAX.to_degrees()`、`Ordering.Less` / 用户枚举无载变体调实例方法、以及带副作用实参的内建方法 `PI.clamp(0.0, bump())` 验证 `bump()` 只执行 1 次），**先跑红**确认精准复现 `MISSING_SELF_RECV` 与二次求值问题。

### 2.2 根本修复（入口分流 + 两道纵深防线）
1. **`compiler/src/backend/c99/emit_call.ts`（L770–885）**：
   - **入口收口（根本）**：在进入 `2b` 静态类型头分支前，排除已被类型检查器定型为值表达式的接收者（`targetExpr.ty !== undefined`）及已知模块常量头（`isModuleConstHead`，兼顾无 `.ty` 外部 `.jni` 蓝图契约 AST 场景——参考 `docs/rules/compiler_architecture_guide.md` §5 坑 4）。确认 `Vec.new()`、`String.from_str(...)`、`BumpArena.new(...)`、`MyStruct.new()`、`MyEnum.Tuple(...)`、`MyErr.Code(...)`、`T.default()`、`T.make()`、`i64.mk(...)`、`isize.mk(...)`、`mod.AliasS.new()` 等静态类型头调用在前端均满足 `targetExpr.ty === undefined` 且非模块常量，零误伤！
   - **纵深防线 ①（`2b` 严禁命中实例方法）**：L842 命中的 `userStatic` 必须满足 `!(userStatic.decl.params[0]?.isSelf === true)`，绝不将带 `self` 的实例方法传 `recv = null`。
   - **纵深防线 ②（`2b` 严禁落空回退前提前求值实参）**：重构 L848–866，绝不在确认命中 `BumpArena` 或 `tryEmitBuiltinStaticCall` 之前发射实参求值语句并随后回退到 `2c`（例如：确认不会落空再求值，或先判静态内建是否支持该 `(hostTy, fieldName)` 再发射 `bArgs`，若 `2b` 已按入口收口仅对真正静态类型头进入且未命中时在 L877 失败关闭，同样应保证任何可能回退 `2c` 的路径绝不发射任何语句）。
   - **注意泛型类型形参静态调用**：核实 `fn f<T: Trait>() { T.make() }` 与 `fn g<T: Default>() { T.default() }` 在 `targetExpr` 为 `IdentExpr("T")` 且 `e.inst.call.recvTy = tpTy` 时，仍然准确进入 `2b` 并命中静态方法/内建 `default()`，不受影响。
2. **`compiler/src/backend/c99/emit_agg.ts`（L152–246）**：
   - 核查同类 `tryExtractStaticTypePath(e.target)` 入口：若 `e.target` 已定型为值表达式（`e.target.ty !== undefined`）或为模块常量头，跳过静态成员/变体查找直接进入 `3. 实例字段访问`（避免结构体/元组模块常量 `CONST_P.x`、`mod.CONST_P.x` 误撞静态成员或抛假 `UNKNOWN_STATIC_MEMBER`）；同时确保 `f64.MAX`、`Ordering.Less`、`FaultCode.*`、`Struct.ASSOC_CONST`、`Enum.Unit`、`Err.Unit`（它们的 `e.target` 均为类型头，`e.target.ty === undefined`）100% 正常工作。
3. **补齐完整双后端回归矩阵（`E50` + 32 位代码生成校验）**：
   - 模块常量作接收者：顶层 `const PI: f64 = ...` 调用户扩展 Trait 方法（`PI.to_degrees()`）、调内建实例方法（`PI.abs()`、`PI.clamp(0.0, bump())`）、链式调用（`PI.to_degrees().approx_eq(...)`）；
   - 跨模块限定常量作接收者：`import pkg.m` 后 `m.PI.to_degrees()` 与 `import pkg.m.{PI}` 后 `PI.to_degrees()`；
   - 标量/结构体关联常量作接收者：`f64.MAX` / `i64.MAX` / `S.CONST` 上直接点调用扩展 Trait 方法与固有实例方法（含 `isize.MAX` 在 64/32 位均验证）；
   - 枚举无载变体与错误无载变体作接收者：`Ordering.Less` / 用户 `enum Mode { Fast, Safe }` 的 `Mode.Fast.code()` 与 `MyErr.NotFound.message()` / `.to_any_error()`；
   - **实参单次求值防退化锁**：对常量接收者调用内建实例方法（如 `PI.clamp(bump_lo(), bump_hi())`）与用户扩展方法，断言计数器精确递增 1 次（绝不因 `2b` 探测落空而被求值两次）；
   - **结构体/元组常量字段访问**（`emit_agg.ts` 同步覆盖）：`const ORIGIN: Point = Point { x: 3, y: 4 }` 的 `ORIGIN.x` / `ORIGIN.sum()` 与跨模块 `m.ORIGIN.x`；
   - **反向守护（静态调用零退化）**：同套件覆盖 `Vec.new()`、`String.from_str(...)`、`T.default()`、`T.mk()`、`i64.mk()`、`isize.mk()`、`Enum.Payload(1)`、`Err.Code(1)`，确认 `2b` 静态分派与 `UNKNOWN_STATIC_CALL` 失败关闭完好无损；
   - **32 位代码生成校验**：验证含 `const` / `isize.MAX` / 无载变体接收者调用的程序在 `generateC99Program(..., { targetPtrBytes: 4 })` 下零错误生成。
   - **撤回变异自证**：在临时导出副本上分别撤回 `emit_call.ts` 的入口值接收者守卫与 `isSelf` 过滤，验证新增 `E50` 用例 100% 跑红被击杀。
4. **更新台账与文档**：
   - 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 更新 `D491` 总览短状态为 `待验收`，并在 `### D491` `- **状态轨迹**：` 末尾追加 `- → **已修，待独立验收**（...）`（严禁改写既有历史行）；
   - 补全任务日志 `docs/log/tasks/T-20261216-d491-c99-const-recv-method.md` 与本交接单末尾“## 完成情况汇总”。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**`、`tools/**`、`docs/plan/**`、`MEMORY.md`、`docs/design/archive/**`；
- **严禁**只对 `PI` 或标量 `const` 打局部特判补丁（必须以 `targetExpr.ty !== undefined` / `isModuleConstHead` + `!isSelf` + 消除落空前实参求值作根本收口）；
- 不顺手改动 `D491` 之外的既有开放缺陷（如 `D488`–`D490`）。

---

## 4. 完成标准（实施方提交态实测）

1. **回归门禁全绿（不跑 `--full`，全量常驻门禁）**：
   - `cd compiler && npm run typecheck`（`E19` 0 错误）；
   - `cd compiler && node tools/regress.ts` 全 52 项全绿（`E43`、`E49`、`E50` 含新增 `D491` 套件的 Clang+ASan/UBSan/LSan 与 GCC 常驻档全部通过）；
   - `cd compiler && node tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`；
   - `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项补丁指标无异常净增，数据记入任务日志；
   - `node tools/preflight.ts --task T-20261216-d491-c99-const-recv-method --base develop` 退出码 `0`。
2. **独立验收提示（`claude-acceptance`）**：
   - 核查 diff 与补丁指标，验证修法性质为“根本”；
   - 编写独立留出探针（覆盖模块常量、跨模块限定常量、标量/结构体关联常量、枚举/错误无载变体作接收者调扩展/固有/内建方法、带副作用实参恰好求值一次、结构体常量字段访问、泛型 `T.default()`/`T.mk()` 静态调用不退化、以及 `targetPtrBytes: 4` 32 位代码生成）；
   - 执行撤回变异验证 100% 击杀，跑 `cd compiler && node tools/regress.ts --full --fast`，并在 `docs/ledger/compiler.md` `D491` 状态轨迹追加已验收结论。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方 / 分支**：`agy-code` / `orch/T-20261216-d491-c99-const-recv-method`（对照基准 `develop` @ `0976e91ca`）
- **核心提交**：
  - 实现与测试：`fe75b1c11`（改动 8 文件，+808 / -47 行）
  - 台账推进（`verify` 锁定提交）：`5f8a528ac`（[`docs/ledger/compiler.md`](../ledger/compiler.md#d491) `D491` 短状态更新为 `待验收` 并追加状态轨迹）
  - 任务日志：[`docs/log/tasks/T-20261216-d491-c99-const-recv-method.md`](../log/tasks/T-20261216-d491-c99-const-recv-method.md)
- **根本修法摘要（根本 3 项 / 补丁 0 项 / 临时措施 0 项）**：
  1. **静态类型头单一入口收口**：在 `compiler/src/backend/c99/emit_common.ts` 新增 `tryExtractStaticTypeHead(ctx, e)`，统一排除已由类型检查器定型为值表达式的节点（`e.ty !== undefined`，覆盖模块常量、关联常量、枚举/错误无载变体、局部/静态变量、const 泛型参数等），并对未定型的 `.jni` 蓝图契约 AST 兜底排除局部遮蔽、const 泛型参数与模块常量头；`emit_call.ts` `2b` 与 `emit_agg.ts` `2` 全部切至该单一入口并删去尾部重复 `isModuleConstHead` 判据。
  2. **纵深防线 ①（方法单态查找静态/实例契约区分）**：`emit_call.ts#tryFindMonoMethod` 增加 `callKind: "any" | "static" | "instance"` 参数过滤 `decl.params[0]?.isSelf`，`2b` 严格只匹配 `"static"`（严禁命中带 `self` 实例方法），`2c` 只匹配 `"instance"`。
  3. **纵深防线 ②（消除落空回退前实参提前求值）**：将 `emit_call.ts` `2b` 的实参求值与返回类型获取封装为惰性回调传入 `emit_domains.ts#tryEmitBumpArenaStaticCall` 与 `emit_builtin.ts#tryEmitBuiltinStaticCall`，仅在确认命中具体静态内建分支后才发射实参求值语句，返回 `null` 前零语句发射。
- **提交态实测结果（全部基于 `5f8a528ac` / `fe75b1c11`）**：
  - G2 先红：`E49` T23 1/9 通过（8/9 失败：7 项 `[MISSING_SELF_RECV]` + Case 5 `[GC_EXPR_DUPLICATE_EMIT]`）；`E50` `G5:D491-const-recv-method` 0/1 通过（`[MISSING_SELF_RECV]`）。
  - G3 局部验证：`npm run typecheck` 0 错误；`d491_const_recv_method_tests.ts` **9 / 9 通过**（64 位 `jrt ↔ C99` 均 `auditLiveAllocs == 0`，32 位 `targetPtrBytes: 4` 零错误生成）；`c99_diff.ts --filter D491 --sanitize`（Clang+ASan/UBSan/LSan）1/1 通过；`JENNY_CC=gcc c99_diff.ts --filter D491` 1/1 通过；`E49` **23 / 23 通过**。
  - G4 主控自检 `node tools/orchestrator.ts verify`（`5f8a528a`，577.3s）：**✅ 通过**（`preflight` 通过、`impact_scan` 0 预期外差异、`patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13` 全 7 项 **0 净增**、`formal_check` 跳过、`regress` **52 / 52 全绿**、`regress --catalog` **一致**）。
  - 导出副本撤回变异自证：**4 / 4（100%）**击杀（`M1` 仅撤 `emit_call` 入口守卫、`M2` 仅撤 `emit_agg` 入口守卫、`M3` 撤入口+`isSelf` 过滤、`M4` 撤入口+惰性实参，每一刀均同时击杀 `E49` 与 `E50`）。
  - 文档审计：`node compiler/tools/docs_audit.ts` 退出码 `0`。
- **已知未做 / 交接提醒**：当前 Linux `aarch64` 宿主无 32 位原生 C 工具链，32 位覆盖由 `targetPtrBytes: 4` 单态化与 C99 代码生成验证；真 32 位原生编链运行由用户在 Windows 宿主补测。请独立验收线重点抽检跨模块限定常量、关联常量、无载变体与副作用单次求值留出探针。

## 验收结论

- **结论：** 已验收
- **验收方 / 日期**：`claude-acceptance`，2026-12-16；验收对象 `041c26ba`（实现提交 `fe75b1c11`）
- **报告**：[`2026-12-15_d491_c99_const_recv_method_acceptance.md`](../tests/2026-12-15_d491_c99_const_recv_method_acceptance.md)；留出探针 [`2026-12-15_d491_c99_const_recv_method_acceptance_probes/`](../tests/2026-12-15_d491_c99_const_recv_method_acceptance_probes/README.md)
- **真实阻塞场景**：用 `orch/T-20261215-s1-1-math-mod` 的 `std.math` 跑 `std_test --stage preflight`，待验树 PASS（C99 蓝图 2/2，带 ASan/UBSan），基线报 `MISSING_SELF_RECV`（`mod.jni:258:10`）。
- **实测摘要**：主控 `regress --full --fast` 52/52、`impact_scan` 预测外 0、fuzz 种子 `673304000` 健全性缺陷 0；留出探针待验树 13/13、基线 0/13；实施方 4 刀撤回变异全部复现，验收自加 5 刀中 1 刀击杀、4 刀存活（都是冗余防线，依据见报告 §5）。
- **修法性质**：根本 3 项，补丁 0 项，临时措施 0 项。
- **台账**：`D491` → 已验收（根本）；没有新登记条目。
- **留给后续**：真 32 位原生编译运行由用户在 Windows 宿主补测；未定型契约 AST 的兜底只覆盖模块常量，现有流程走不到（报告“需留意事项”第 2 条）。
