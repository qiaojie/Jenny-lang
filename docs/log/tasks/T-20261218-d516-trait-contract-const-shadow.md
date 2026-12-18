# 任务日志：`T-20261218-d516-trait-contract-const-shadow`（D516：双后端带 `declKey` 的 `IdentExpr` 优先按声明身份求值，杜绝同名形参劫持模块常量）

- **任务 ID**：`T-20261218-d516-trait-contract-const-shadow`
- **所属批次**：`B-20261218-red-majors-d512-d516`（第 2 单）
- **基线分支**：`develop`（`0a3c4541c`，工作分支 `orch/T-20261218-d516-trait-contract-const-shadow`）
- **交接单**：[`docs/handoff/T-20261218-d516-trait-contract-const-shadow.md`](../../handoff/T-20261218-d516-trait-contract-const-shadow.md)
- **台账卡片**：[`docs/ledger/compiler.md#d516`](../../ledger/compiler.md#d516)（🔴 Major）
- **状态**：🔎 自检通过，待独立验收

---

## 1. 基线复现（G0）

在基线提交 `62b79c1c9`（对照 `develop` @ `0a3c4541c`）上运行既有验收复现探针：

1. `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=F0 --verbose`：
   - `F01`（`impl<const LIM: isize> Tr for Bx<LIM>`，`b = Bx<50>`，调用 `b.f(9)`，`requires a > LIM` 应放行）：`check=0 诊断`，双后端 `jrt=FAIL`、`c99=FAIL`（均报 `CONTRACT_VIOLATION`——合法调用被同名 `impl` 常量形参 `LIM=50` 劫持）；
   - `F02`（`impl Tr for S { fn f(self, LIM: isize) }`，调用 `s.f(9)`，`requires a > LIM` 应放行）：`check=0 诊断`，双后端 `jrt=FAIL`、`c99=FAIL`（均报 `CONTRACT_VIOLATION`——合法调用被同名值形参 `LIM=9` 劫持）；
   - `F03`（`impl<const LIM: isize> Tr for Bx<LIM>`，`b = Bx<500>`，调用 `b.f(100)`，`requires a <= LIM` 应违约）：`check=0 诊断`，双后端 `jrt=ok`、`c99=ok`（**违约调用静默通过**，被 `LIM=500` 劫持）；
   - `F04`（`F03` 改名为 `Z` 对照）：`PASS`（双后端正确报 `CONTRACT_VIOLATION`）。
2. `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=B01 --verbose`：
   - `B01`（方法级 `fn f<const LIM: isize>(self)`，调用 `s.f<9>()`，`requires A > LIM` 应放行）：`check=0 诊断`，双后端 `jrt=FAIL`、`c99=FAIL`（合法调用被同名方法常量形参 `LIM=9` 劫持）。

---

## 2. `IdentExpr.declKey` 语义边界核查与修复表（G1）

### 2.1 `IdentExpr.declKey` 语义不变量（全仓核查）

全仓检索 `stampIdentKey` 仅存在唯一写入点 `compiler/src/resolve/resolver.ts:443-452`（`stampIdent`）：

- **必然携带 `declKey` 的 `IdentExpr`**：仅当标识符在**定义点（源码原模块）**词法作用域链中，最内层命中的作用域严格为 `moduleScope`（非局部绑定、非泛型类型/常量形参、非 `prelude`），且名称对应模块级类型声明（`StructDecl` / `EnumDecl` / `ErrorDecl` / `TraitDecl` / `TypeAliasDecl`）、模块级值声明（`ConstDecl` / `FnDecl` / `StaticDecl`）或未装载外部成员时，写入对应声明的规范身份键 `declKey`。
- **绝不携带 `declKey` 的 `IdentExpr`**（`e.declKey === undefined`）：
  - 局部 `val` / `var` 绑定、函数值形参、`match` / `if is` / `guard is` / `for` / `catch` 模式绑定、闭包形参与捕获绑定；
  - 泛型类型形参、泛型常量形参（`const N: isize`）；
  - `prelude` 内建名（`assert`、`i64`、`String`、`Vec` 等）、`self` / `Self` / `result`；
  - 函数体内正常词法遮蔽外层局部绑定或外层常量的局部引用（命中内层作用域 `owner !== moduleScope`，`stampIdent` 直接返回，不写 `declKey`）。
- **关联消费点核查结论**：
  - `compiler/src/sema/type_subst.ts#rebindTraitContractExpr`：`case "IdentExpr"`（第 2213 行）已守卫 `if (e.declKey === undefined)`，不会将带 `declKey` 的模块常量当作 Trait/方法形参替换；`withMeta` 与 `cloneAstTree` 均完整保留 `declKey`，无需改动。
  - `compiler/src/fv/vir_lower.ts`：`case "IdentExpr"`（第 455–509 行）已对 `opaqueFnParams`、`substMap` 与 `lookupLocal` 全部前置 `e.declKey === undefined`，`e.declKey !== undefined` 严格走 `staticKeys` / `constKeys`，已对齐口径，无需改动。
  - `compiler/src/backend/lower/mono.ts`：自由函数与一等函数值扫描均已按 `e.declKey` 优先查表，无需改动。
  - `compiler/src/sema/const_eval.ts`：`evalConstIntExpr`（第 480 行）与 `evalExprRt`（第 2784、2891 行）存在同根顺序缺陷——先查局部绑定与 `resolveConstParam(expr.name)` 后查 `lookupTopConst(expr.declKey, ...)`，同批根治。

### 2.2 修复表与修法性质

| 发现 / 排查项 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `F01`–`F03`、`B01`（`jrt` 后端） | `IdentExpr` 及相关标识符查找先按裸名查 `this.lookup(name)` 再看 `declKey` | `gen.ts` `IdentExpr` 求值（5564）、裸标识符函数调用（7816）、`staticOwnerOf`（1632）、`staticField`/`call` 中 `identOwner`（6677、7476）、`exprScalar`/`exprConcreteType`/`exprTypeSetParam`/`resolveExprArenaTy`/`shellContainerWant`/`recvTpIdx`/`isSimplePlaceRoot` | `e.declKey !== undefined` 时严格按 `unameOfKey(e.declKey)` 解析顶层常量/函数/类型，绝不查 `this.lookup` 或回退裸名（未命中失败关闭）；仅 `e.declKey === undefined` 走局部作用域查找 | **根本**（按声明身份不变量在求值与辅助判别唯一入口收口，无语法形状特判与旁注表） | `d516_trait_contract_const_shadow_tests.ts` T1–T9 |
| `F01`–`F03`、`B01`（C99 后端） | `emitIdentExpr` 等先按裸名查 `lookupLocal` / `typeEnv` 再看 `declKey` | `emit_expr.ts#emitIdentExpr`（437）、`emit_call.ts#emitCallExprInner`（648）、`emit_common.ts#tryExtractStaticTypeHead`（679） | `e.declKey !== undefined` 时直接按 `unameOfKey(e.declKey)` 解析顶层 `constDecls` / `fns` / 静态类型头，跳过 `lookupLocal` 与 `typeEnv`（未命中失败关闭）；仅 `e.declKey === undefined` 查局部绑定与常量形参 | **根本**（双后端完全同口径，规则收归声明身份唯一判据） | `d516_trait_contract_const_shadow_tests.ts` T1–T9 |
| `const_eval.ts` 同根排查 | `evalConstIntExpr` / `evalExprRt` 对带 `declKey` 的 `IdentExpr` 先查局部与 `resolveConstParam` | `const_eval.ts#evalConstIntExpr`（480）、`evalExprRt`（2784、2891） | `expr.declKey === undefined` 才查局部绑定、`frame.typeSubst` 与 `resolveConstParam`；带 `declKey` 直接走 `lookupTopConst` 且不误落裸变体 | **根本**（同一不变量在常量求值唯一入口收口） | `d516_trait_contract_const_shadow_tests.ts` T7、T9 |

---

## 3. 先写测试并跑红（G2）

在未改动任何编译器源码的基线上新增常驻双端套件 `compiler/tests/c99/d516_trait_contract_const_shadow_tests.ts`（9 组用例，全部正例内置 `prepareCheckedCoreProgram` 零诊断前置校验，覆盖 `F01`–`F04`/`B01`–`B02`、`requires`+`ensures` 多重遮蔽、同契约双同名 `LIM`、模块函数/泛型函数/关联常量同根遮蔽、非 `isize` 标量常量与 `const_eval`、反向局部遮蔽健全性锁及 `rebindTraitContractExpr` 不变量锁），实测结果：

- **G2 跑红结果（2 / 9 通过，7 / 9 精准跑红）**：
  - `T1` (`F01`/`F03`/`F04`)：`FAIL`（`jrt ok_f01` 报 `CONTRACT_VIOLATION`）
  - `T2` (`F02`)：`FAIL`（`jrt ok_f02_gt` 报 `CONTRACT_VIOLATION`）
  - `T3` (`B01`/`B02`)：`FAIL`（`jrt ok_b01` 报 `CONTRACT_VIOLATION`）
  - `T4` (`ensures` + 块级 `val` 遮蔽)：`FAIL`（`jrt ok_ens_method_const` 报 `CONTRACT_VIOLATION`）
  - `T5` (同契约模块常量 `LIM` + 重绑定形参 `LIM`)：`FAIL`（`jrt ok_in_range` 报 `CONTRACT_VIOLATION`）
  - `T6` (模块函数 `check_ok` 与 `Cfg.LIM` 被同名形参遮蔽)：`FAIL`（`jrt ok_fn_shadow` 报 `illtyped jrt：被调值不是函数，得到 int`）
  - `T7` (`u8` 模块常量与 `const_eval`)：`FAIL`（`jrt ok_u8` 报 `illtyped jrt：整数 isize 不能隐式进入 u8`）
  - `T8`（反向健全性锁）与 `T9`（`rebindTraitContractExpr` 不变量锁）：`PASS`

---

## 4. 提交与提交态验证（G4）

- **代码实现与测试提交**：
  - `ff19c6f21`（`[agy-code] feat(compiler): D516 双后端与 const_eval 带 declKey 的 IdentExpr 优先按声明身份求值——双端 9/9 全过、F01-F04/B01 全绿、fuzz 3000 零缺陷`）
  - `6f3a92083`（`[agy-code] feat(compiler): D516 补锁跨模块泛型函数调用同名形参遮蔽靶标（T6 覆盖 M3/M4 撤回变异，9/9 通过）`）
- **局部与专项实测**：
  - `cd compiler && npm run typecheck`：`E19` **0 错误**；
  - `cd compiler && node tests/c99/d516_trait_contract_const_shadow_tests.ts`：**9/9 通过**（1628 ms，已接入 `E49` T28）；
  - `cd compiler && node tests/c99/d496_trait_const_param_rebind_tests.ts`：**10/10 通过**（2069 ms）；
  - `cd compiler && node tests/runtime/exec_tests.ts`：**201/201 通过**；
  - `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler`：**合计 129 格，不符 0**；其中 `F01`、`F02`、`B01` 均由 `jrt=FAIL c99=FAIL` 转为双端 `check=0 诊断 jrt=ok c99=ok`，`F03` 由静默通过 `jrt=ok c99=ok` 转为双端准确报 `CONTRACT_VIOLATION`（`jrt=FAIL c99=FAIL`），`F04` `PASS`，其余全量零退步；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）；
  - `python3 docs/tests/patch_census.py compiler <develop 导出副本>/compiler`：S=108(+0)、F=45(+0)、T=7(+0)、R=213(-1)、W=173(+0)、K=39(+0)、G=13(+0)，**零净增且 R 净减 1**；
  - **新种子 fuzz 3000**（从本批次号段 `[387441000, 387442000)` 依次分配并登记至 `docs/orchestrator/batches/B-20261218-red-majors-d512-d516/fuzz_seeds.json`）：
    - 种子 `387441003`：变异体 2041（跳过 959），撞到既有测试工具假阳性 `D364`（`E0106/E0106-P32` 变异「增加实参」为 `util.take(mut x, mut x)`，已在 `develop` 导出副本 1:1 复现完全相同输出），内存健全性缺陷 0，审计缺陷 0，不可达语句变多 0；
    - 种子 `387441004`：变异体 1998（跳过 1002），接受 293（干净 201，未验证 92），拒绝 1705，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，不可达语句变多 0；
  - **提交态导出副本（`git archive HEAD` @ `6f3a92083`）7 刀撤回变异**：**7/7 击杀（100%）**：
    1. `M1_js_ident_eval`（撤回 `gen.ts` `IdentExpr` `declKey` 优先）→ **KILLED**（T1–T5、T7 失败）；
    2. `M2_c99_ident_eval`（撤回 `emit_expr.ts` `emitIdentExpr` `declKey` 优先）→ **KILLED**（T1–T5、T7 失败）；
    3. `M3_js_call_declkey`（撤回 `gen.ts` `call()` 裸函数调用 `declKey` 优先）→ **KILLED**（T6 失败）；
    4. `M4_c99_call_declkey`（撤回 `emit_call.ts` `emitCallExprInner` `declKey` 守卫）→ **KILLED**（T6 失败）；
    5. `M5a_js_static_owner`（撤回 `gen.ts#staticOwnerOf` `declKey` 优先）→ **KILLED**（T6 失败）；
    6. `M5b_c99_static_head`（撤回 `emit_common.ts#tryExtractStaticTypeHead` `declKey` 优先）→ **KILLED**（T6 失败）；
    7. `M6_const_eval_declkey`（撤回 `sema/const_eval.ts` `declKey` 优先）→ **KILLED**（T7 失败）。
- **主控提交态回归与预检（`node tools/orchestrator.ts verify` @ `10ed27782`，耗时 534.0s，已由主控入账）**：
  - `preflight`：通过（`impact_scan` 0 预测外影响；`patch_census` S=108 F=45 T=7 R=213(-1) W=173 K=39 G=13；未触及 `formal/` 跳过第 9 项）；
  - `regress`：**52/52**；
  - `regress --catalog`：**一致**。

---

## 5. 没做 / 交接（G5）

- **提交记录**：
  - 实现与常驻测试：`ff19c6f21`（`[agy-code] feat(compiler): D516 双后端与 const_eval 带 declKey 的 IdentExpr 优先按声明身份求值——双端 9/9 全过、F01-F04/B01 全绿、fuzz 3000 零缺陷`）、`6f3a92083`（`[agy-code] feat(compiler): D516 补锁跨模块泛型函数调用同名形参遮蔽靶标（T6 覆盖 M3/M4 撤回变异，9/9 通过）`）
  - 初始任务日志、台账与种子登记：`10ed27782`（`verify` 被测提交）
  - 最终日志与交接汇总：随本单最终 `docs(tasks)` 提交入库
- **声称关闭的发现项与验收项**：
  - 缺陷卡片 `D516`（已在 `docs/ledger/compiler.md` 更新为 `待验收` 并追加状态轨迹）；
  - 交接单 §4 全部 8 项完成标准均在提交态实测通过。
- **G2 红格与 G4 结果**：
  - G2 先红：新建 9 组双端用例中核心待修 7 组（T1–T7）全数精准跑红，T8/T9 反向与不变量锁通过；
  - G4 实测：`regress` **52/52**、`regress --catalog` 一致、`d516_trait_contract_const_shadow_tests` **9/9**（接入 E49 T28）、`d496_trait_const_param_rebind_tests` **10/10**、`exec_tests` **201/201**、`run_probes.mjs` **129/129 不符 0**（`F01`/`F02`/`B01` 全部双端 `ok`、`F03` 双端 `CONTRACT_VIOLATION`、`F04` `PASS`）、`docs_audit.ts` 退出码 `0`、fuzz 3000（seed `387441004`）健全性缺陷 **0/0**、导出副本 7 刀撤回变异 **7/7 击杀（100%）**。
- **修法性质汇总**：
  - **根本解决 3 项 / 补丁 0 项 / 临时措施 0 项**；
  - 补丁指标 7 项：S=108(+0)、F=45(+0)、T=7(+0)、R=213(-1)、W=173(+0)、K=39(+0)、G=13(+0)，零净增且 R 净减 1；无新登记临时措施。
- **已知未做的内容**：无（严格遵守范围边界，未触碰 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**` 及 `D517`/`D518`/`D519` 等其他缺陷单）。

---

## 需留意事项（告知）

- 排查同根消费点时，顺手一并根治了 3 处与 `IdentExpr.declKey` 顺序完全同源的潜在遮蔽漏洞，并全部由常驻双端测试（T6、T7）与 7 刀撤回变异锁住：① Trait 契约直接调用模块函数/泛型函数（`check_ok(a)` / `check_gen<bool>(a, true)`）在 `gen.ts#call` 与 `emit_call.ts#emitCallExprInner` 中原先先查局部绑定；② Trait 契约引用模块类型关联常量/静态路径（`Cfg.LIM`）在 `gen.ts#staticOwnerOf` 与 `emit_common.ts#tryExtractStaticTypeHead` 中原先先查局部绑定与 `typeEnv`；③ `sema/const_eval.ts#evalConstIntExpr` / `evalExprRt` 原先先查局部/活动常量形参后查 `expr.declKey`。
- `sema/type_subst.ts#rebindTraitContractExpr`、`fv/vir_lower.ts`、`backend/lower/mono.ts` 均已逐一核查，已严格区分 `e.declKey === undefined` 与 `e.declKey !== undefined`，无需改动。
- 种子 `387441003` fuzz 3000 命中台账既有测试工具假阳性 `D364`（`E0106/E0106-P32` 单文件包装漏兄弟模块 `case.util`，`develop` 基线 1:1 复现），已如实留痕并追加种子 `387441004` 实测 0 健全性缺陷。

---

## 流程摩擦

无
