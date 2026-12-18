# 任务交接单：`T-20261218-d516-trait-contract-const-shadow`（🔴 Major `D516`：双后端带 `declKey` 的 `IdentExpr` 优先按声明身份求值，杜绝同名形参劫持模块常量）

- **任务 ID**：`T-20261218-d516-trait-contract-const-shadow`
- **所属批次**：`B-20261218-red-majors-d512-d516`（第 2 单，依赖 `T-20261218-d512-jrt-rpat-slice-dyn`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P1（🔴 Major 契约健全性缺陷：违约调用双后端静默通过）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复双后端 `IdentExpr` 求值解析顺序并排查同根标识符查找点）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d516)（🔴 Major `D516`）
  - 验收报告与复现探针：[`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md)（探针 `F01`–`F03`、`F04`、`B01`）
  - 复现脚本：`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs`
  - 规范条文：[`R05 §1`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) / [`R03`](../design/specs/reference/03_traits_and_generics.md)（Trait 契约中引用的模块级常量在定义处词法绑定，不得被 `impl` 侧同名形参覆盖）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

当模块 `m` 定义 `pub const LIM: isize = 5` 与 `trait Tr { fn f(self, a: isize) -> isize requires a <= LIM }`，另一模块 `main.jn` 只导入 `Tr` 并写 `impl<const LIM: isize> Tr for Bx<LIM>`（或方法值形参/方法级常量形参命名为 `LIM`）时：
- Trait 契约表达式里的 `LIM` 在语义阶段已贴上指向 `m::LIM` 的模块级 `declKey`；
- 但 **`compiler/src/backend/js/gen.ts`** 与 **`compiler/src/backend/c99/emit_expr.ts`** 在对 `IdentExpr` 求值时，先按裸名 `e.name` 查找当前函数的局部值形参、局部变量与常量泛型形参，之后才检查 `e.declKey`；
- 结果契约织入到另一模块的 `impl` 方法后，带 `declKey` 的模块常量 `m::LIM` 被 `impl` 侧同名形参劫持：`Bx<500>.f(100)` 违约调用双后端静默通过（`F03`），值形参改名 `LIM` 时合法调用反而被误拦（`F02`）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. **先建日志并跑红复现**：
   - 新建任务日志 `docs/log/tasks/T-20261218-d516-trait-contract-const-shadow.md`；
   - 运行 `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=F0 --verbose` 与 `--only=B01 --verbose`，确认 `F01`–`F03`、`B01` 在基线上复现失败。
2. **明确 `IdentExpr.declKey` 的语义边界并修复 `jrt` 后端（`compiler/src/backend/js/gen.ts`）**：
   - 先核查前端/语义层贴在 `IdentExpr.declKey` 上的键种类（模块级 `const` / `fn` / 枚举变体 / 静态绑定 vs 局部绑定是否会贴 `declKey`、跨模块织入契约与普通函数体内遮蔽的 `declKey` 差异），将核查结论写入任务日志；
   - 修复 `compiler/src/backend/js/gen.ts` 中 `IdentExpr` 求值路径（及同文件内所有按裸名先查局部再查 `declKey` 的相关点，如 `resolveConst` / 契约表达式生成 / `ensures` 织入等）：当 `IdentExpr` 携带模块级声明 `declKey`（特别是跨模块或本模块顶层 `const` / 顶层声明）时，**直接按声明身份求值**，绝不被局部值形参、局部变量或类型/方法级 `const` 形参同名遮蔽劫持；
   - 同时严守正常词法遮蔽语义：若用户在函数体内正常写出 `let LIM = 10; ... LIM`（本意引用局部变量），其 `IdentExpr` 应无顶层 `declKey`（或 `declKey` 指向局部），不得被错误改绑回顶层常量！
3. **同口径修复 C99 后端（`compiler/src/backend/c99/emit_expr.ts` 及 `lower/` / `c99/` 相关点）**：
   - 修复 `compiler/src/backend/c99/emit_expr.ts` 中 `IdentExpr` 求值（以及 `lower/` 或 `c99/const_eval` / 契约展开中若存在的同名查找），确保与 `jrt` 后端完全同口径：带顶层声明 `declKey` 的 `IdentExpr` 直接按声明身份发射对应模块常量/实体，不被 `impl` 级或方法级 `const` 形参、值形参、局部变量劫持。
4. **顺查关联消费点**：
   - 核查 `compiler/src/sema/type_subst.ts#rebindTraitContractExpr`、`compiler/src/sema/const_eval.ts`、`compiler/src/verify/` 及 `compiler/src/fv/`（只读排查或在必要时同口径修正）：确认契约重绑定不会错误擦除带 `declKey` 模块常量的 `declKey`，且不会把带模块 `declKey` 的标识符误当成 Trait 常量形参替换掉；
   - 若形式化验证（`fv`）或 `const_eval` 存在同根问题且改动局部干净，一并根治；否则详记证据供验收查验。
5. **常驻测试与撤回变异自证**：
   - 补齐双后端常驻单测（可扩充 `compiler/tests/c99/d496_trait_const_param_rebind_tests.ts` 或新建专属单测并接入 `E49` / `c99_diff.ts`），覆盖：
     - `F01`、`F02`、`F03`、`F04`、`B01` 全量双后端通过（违约必报 `CONTRACT_VIOLATION`，合法必通过）；
     - 跨模块 `requires` 与 `ensures` 两种契约位置、同时被值形参 / `impl` 级 `const` 形参 / 方法级 `const` 形参 / 函数体内同名 `let` 局部遮蔽；
     - 反向健全性锁：普通函数体内合法局部遮蔽顶层 `const`（`const X = 1; fn f() { let X = 2; return X }`）仍返回 `2`，不被破坏；
     - `rebindTraitContractExpr` 中 Trait 级 `const` 形参名与某模块常量同名时的边界情形；
   - 在导出副本上对 JS 与 C99 两处核心改动逐刀执行撤回变异，确保 100% 击杀；
   - 更新 `docs/ledger/compiler.md` 中 `D516` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**`；
- 不触碰 `D517`、`D518`、`D493`、`D513`、`D515`、`D500` 及 Wave 2 重构范围（保持与 `B-20261218-front-r2-two-phase-ast` `R2a`/`R2b` 物理零文件冲突）。

---

## 4. 完成标准（实施方提交态实测）

1. `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=F0 --verbose` 与 `--only=B01 --verbose` 双后端全部 PASS（整套探针其余原通过项零退步）；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`；
5. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
6. 新种子 fuzz 3000 跑健全性缺陷 0，撤回变异 100% 击杀；
7. `node tools/preflight.ts --task T-20261218-d516-trait-contract-const-shadow --base develop` 退出码 `0`；
8. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-18）
- **实现提交**：`ff19c6f21`（双后端与 `const_eval` 声明身份优先求值 + 9 组常驻测试接入 E49 T28）、`6f3a92083`（补锁跨模块泛型函数调用 M3/M4 撤回变异靶标）；`verify` 被测提交：`10ed27782`
- **改动摘要**：
  - 核查全仓 `stampIdentKey` 唯一写入点（`resolver.ts:443-452`），确认 `IdentExpr.declKey` 严格标识定义点落入 `moduleScope` 的模块级声明，局部绑定/值形参/泛型常量形参/`prelude` 绝不携带 `declKey`；
  - 根本修复 `jrt` 后端（`compiler/src/backend/js/gen.ts`）与 C99 后端（`compiler/src/backend/c99/emit_expr.ts`、`emit_call.ts`、`emit_common.ts`）及 `compiler/src/sema/const_eval.ts`：带 `declKey` 的 `IdentExpr` 直接按 `unameOfKey(declKey)` 解析顶层常量/函数/静态类型头并失败关闭（不回退局部或裸名），仅无 `declKey` 走局部作用域与常量形参查找；
  - 核查确认 `sema/type_subst.ts#rebindTraitContractExpr`、`fv/vir_lower.ts`、`backend/lower/mono.ts` 已严格按 `declKey` 分流，无需改动；
  - 新增双端常驻测试 `compiler/tests/c99/d516_trait_contract_const_shadow_tests.ts`（9/9 通过，接入 `E49` T28），更新 `docs/ledger/compiler.md` 中 `D516` 为 `待验收` 并追加状态轨迹。
- **提交态实测结果**：
  - `node tools/orchestrator.ts verify`（@ `10ed27782`，534.0s，已入账）：`preflight` 通过、`impact_scan` 0 预测外变化、`patch_census` `S=108 F=45 T=7 R=213(-1) W=173 K=39 G=13`（零净增）、`regress` **52/52**、`regress --catalog` **一致**；
  - 验收探针全套 `run_probes.mjs`：**129/129 不符 0**（`F01`/`F02`/`B01` 双端 `ok`、`F03` 双端 `CONTRACT_VIOLATION`、`F04` `PASS`）；
  - `npm run typecheck`：`E19` 0 错误；`d516_trait_contract_const_shadow_tests` **9/9**；`d496_trait_const_param_rebind_tests` **10/10**；`exec_tests` **201/201**；`docs_audit.ts` 退出码 `0`；
  - fuzz 3000：种子 `387441004` **健全性缺陷 0/0**，审计缺陷 0（另登记种子 `387441003` 命中已知工具假阳性 `D364`，`develop` 1:1 复现）；
  - 提交态导出副本（`git archive HEAD` @ `6f3a92083`）7 刀撤回变异：**7/7 击杀（100%）**。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261218-d516-trait-contract-const-shadow.md`](../log/tasks/T-20261218-d516-trait-contract-const-shadow.md)。

---

## 验收结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`（2026-12-18），验收对象 `ba02235d`（merge-base `0a3c4541`）
- **报告**：[`docs/tests/2026-12-18_d516_trait_contract_const_shadow_acceptance.md`](../tests/2026-12-18_d516_trait_contract_const_shadow_acceptance.md)；留出探针 [`2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/`](../tests/2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/)
- **修法性质**：根本（`IdentExpr.declKey` 只在解析器判定最内层作用域为模块作用域时写入，双后端与 `const_eval` 按这一不变量在各求值入口统一改为“带键按身份、不带键查局部”）
- **实测要点**：主控事实块 regress 52/52、catalog 一致、patch_census 零净增、impact_scan 预测外 0、新种子 fuzz `387441005`/`387441006` 健全性缺陷 0；验收复核 D496 探针 129 格不符 0（`F01`/`F02`/`B01` 双端 ok，`F03` 双端 `CONTRACT_VIOLATION`，并已转正为常驻期望）；五维留出探针 25/25（基线不符 5 格全部转正，其余零退步）；撤回变异 8/9 击杀（存活一刀为只在缺类型时兜底的 `exprScalar` 分支，不阻塞）
- **台账**：`D516` → 已验收（根本）；`docs/plan/todo.md` 批次待办 `B-20261218-red-majors-d512-d516` 已勾选；未新登记台账
