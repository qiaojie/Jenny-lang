# 任务交接单：`T-20261218-d517-d519-const-param-default-closure`（`D517` + `D519`：Trait 默认体与 `jrt` 闭包体完整可见外层常量泛型形参）

- **任务 ID**：`T-20261218-d517-d519-const-param-default-closure`
- **所属批次**：`B-20261218-const-generic-and-jrt32`（第 2 单，依赖 `T-20261218-d488-jrt-target-bits-retire-t25`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P2（🟡 Minor 双后端失败关闭缺陷，同属常量泛型形参未传入子体作用域）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复 Trait 默认体织入与 `jrt` 闭包体常量形参绑定）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d517)（`D517`）与 [`docs/ledger/compiler.md`](../ledger/compiler.md#d519)（`D519`）
  - 验收报告与复现探针：[`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md)（`A06`、`A07`、`A36`、`G01`、`D13`、`D14`）
  - 复现脚本：`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs`
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

两处均是常量泛型形参在子体中丢失绑定的失败关闭缺陷：
1. **`D517`（Trait 默认体未覆写时丢失 Trait 级常量形参）**：`trait Tr<const N: isize> { fn f(self, x: isize) -> isize requires x <= N { return x + N } }` 搭配 `impl Tr<5> for S {}`（沿用默认体）时，`resolveEffectiveFnContracts` 遇到默认方法自身（`traitMember === fnDecl`）直接返回原契约，且默认方法函数体在织入 `impl` 时也没有把 Trait 级常量形参绑定到 `impl` 实参 `5`；导致 `jrt` 报“未定义的名字 `N`”、C99 报 `UNRESOLVED_IDENT`（`A06`、`A07`、`A36`）。
2. **`D519`（`jrt` 闭包体读不到外层函数的常量泛型形参）**：`fn f<const A: isize>() -> bool { val g = fn(b: isize) -> bool { return A < b }; return g(100) }` 在 C99 正常，`jrt`（`compiler/src/backend/js/gen.ts`）生成闭包体时的名字查找没有把外层函数/方法的常量形参带入闭包作用域（含契约内闭包，`G01`、`D13`、`D14`）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. **先建日志并跑红复现**：
   - 新建任务日志 `docs/log/tasks/T-20261218-d517-d519-const-param-default-closure.md`；
   - 运行 `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=A36 --verbose`、`--only=A06`、`--only=A07`、`--only=G01`、`--only=D13`、`--only=D14`，确认 6 格均复现失败。
2. **根治 `D517`（Trait 默认体 + 契约统一绑定 Trait 级常量形参）**：
   - 在 Trait 默认体向 `impl` 织入（检查层 `decl_check`/`sema/type_subst.ts`、`jrt` 后端 `backend/js/gen.ts` 与 C99 后端 `backend/lower/` + `backend/c99/`）统一把 Trait 级常量形参绑定/代换到当前 `impl` 给出的常量实参（含泛型 `impl<const M: isize> Tr<M> for Bx<M>` 与表达式实参如 `Tr<(2 + 3)>`、以及跨模块 Trait 默认体）；
   - 确保默认体自身 `requires`/`ensures` 契约与函数体使用同一口径（不破坏 `D516` 的 `declKey` 模块常量隔离与 `D496` 的覆写方法方法级常量形参重绑定），并核查默认体内部同名局部遮蔽（`let N = ...`）不被误替。
3. **根治 `D519`（`jrt` 闭包体可见外层常量泛型形参）**：
   - 在 `compiler/src/backend/js/gen.ts` 闭包体生成（含多层嵌套闭包、方法体闭包、`impl` 级 + 方法级常量形参、以及 `requires`/`ensures` 契约内闭包）完整透传外层常量形参环境（常量是编译期常量，不是运行期捕获项，不得要求用户写捕获列表）；
   - 同步核查闭包内同名形参/局部变量遮蔽（如 `fn(A: isize)`）仍按词法优先取闭包形参，不被外层常量形参反向覆盖。
4. **常驻测试与撤回变异自证**：
   - 补齐双后端常驻单测（扩充 `d496_trait_const_param_rebind_tests.ts` 或新建专属单测接入 `E49`），覆盖：
     - `A06`、`A07`、`A36` 及跨模块 Trait 默认体、泛型 `impl<const M> Tr<M>` 默认体、默认体含同名局部遮蔽；
     - `G01`、`D13`、`D14` 及嵌套闭包、`impl` 级常量形参 + 闭包、闭包内同名形参遮蔽；
   - 顺手把 [`docs/plan/todo.md`](../plan/todo.md) §3 中 `D496` 验收遗留回归锁（`H13a`、`H04a`）补进 `d496_trait_const_param_rebind_tests.ts`（同一文件，零额外成本）；
   - 在导出副本上逐刀执行撤回变异，确保 100% 击杀；
   - 更新 `docs/ledger/compiler.md` 中 `D517` 与 `D519` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**`；
- 不触碰 `D518`（需用户先拍板口径）与 `D520`（由本批第 3 单专门处理）。

---

## 4. 完成标准（实施方提交态实测）

1. `A06`、`A07`、`A36`、`G01`、`D13`、`D14` 全部双后端 PASS（整套 `D496` 探针其余原通过项零退步）；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`；
5. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
6. 新种子 fuzz 3000 跑健全性缺陷 0，撤回变异 100% 击杀；
7. `node tools/preflight.ts --task T-20261218-d517-d519-const-param-default-closure --base develop` 退出码 `0`；
8. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
