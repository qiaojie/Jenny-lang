# 任务交接单：`T-20261216-d496-trait-const-param-rebind`（`D496`：Trait 继承契约补齐方法级常量泛型形参按位置重绑定）

- **任务 ID**：`T-20261216-d496-trait-const-param-rebind`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（第 3 单，依赖 `T-20261216-d495-fn-type-impl-overlap`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P2（🟡 Minor 基线缺陷）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向补全 `sema/type_subst.ts#buildTraitContractRebindOptions` 中 const 形参映射）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D496`）
  - 复现探针：`docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn`（由 `R0` 迁入）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

在 `trait Tr { fn f<const A: isize>(self) -> isize requires A > 5 }` 而 `impl Tr for S` 写作 `fn f<const B: isize>(self) -> isize` 时（注意：`trait` 与 `impl Trait` 跨接口实现允许形参改名，不受 Q1 同模块 `.jni`/`.jn` 禁改名限制）：
- `compiler/src/sema/type_subst.ts#buildTraitContractRebindOptions` 仅把方法级常量形参加入了 `typeParams`，未写入值表达式侧的 `paramRename`（及检查 trait 级 `const` 形参在 `impl` 处的对应替换）；
- 导致继承下来的 `requires A > 5` 仍引用旧名 `A`，`check` 零诊断，但 `jrt` 报“未定义的名字 `A`”、C99 报 `UNRESOLVED_IDENT`。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. 新建任务日志 `docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md`，先跑红 `b04_trait_contract_const_rename` 确认复现。
2. 在 `compiler/src/sema/type_subst.ts#buildTraitContractRebindOptions` 与 `rebindTraitContractExpr` 中：
   - 将方法级 `const` 形参按位置同步写入 `paramRename`（并核查 trait 级 `const` 形参映射到 `impl` 形参/具体常量实参的情形）；
   - 确保同时改名、**互换名**（`<const A, const B>` ↔ `<const B, const A>`，避免串行替换互相覆盖，必须并行单遍查表替换！）、以及 `requires` + `ensures` + `else` 表达式均正确重绑定，且不误替换同名局部阴影或结构体字段名。
3. 补齐双后端回归用例（单 `const` 改名、`A`/`B` 互换名、满足与违约触发 `CONTRACT_VIOLATION` 对照、以及 `ensures` 场景），并完成撤回变异 100% 击杀自证。
4. 更新 `docs/ledger/compiler.md` 中 `D496` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`；
- 不修改 `resolveEffectiveFnContracts` 的 `.jni`/`.jn` 双侧合取逻辑（由 `R2c` 统一清理关闭 `D493`）。

---

## 4. 完成标准（实施方提交态实测）

1. `cd compiler && npm run typecheck`（`E19` 0 错误）；
2. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿（含新增 `E50` 双后端用例）；
3. `node compiler/tools/docs_audit.ts` 退出码 `0`；
4. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
5. `node tools/preflight.ts --task T-20261216-d496-trait-const-param-rebind --base develop` 退出码 `0`；
6. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-18）
- **实现提交**：`8b4083f4c`（`verify` 入账提交 `82a741354`，详见任务日志 [`docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md`](../log/tasks/T-20261216-d496-trait-const-param-rebind.md)）
- **修法性质**：**根本**（改在规则唯一定义处 `compiler/src/sema/type_subst.ts#buildTraitContractRebindOptions` 与 `rebindTraitContractExpr`，`constArgToExpr` 迁入 `type_subst.ts` 并由 `type_id.ts` 重导出；外到内作用域序同步写入方法级与 Trait 级 `const` 形参至 `paramRename` / `constExprSubst`，单张词法映射并行单遍查表替换，同时覆盖 `requires` / `else` / `ensures` 与 `E0507`/`E0508`，尊重局部阴影、保护结构体字段名与模块 `declKey`）
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d496) `D496` 已推进为 `待验收` 并追加状态轨迹
- **提交态实测**：
  - `node tools/orchestrator.ts verify`（@ `82a741354`）：✅ 通过——`preflight` 通过（跳过第 2 项留待 `PREFLIGHT`）、`impact_scan` 0 预测外、`patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`（6 项全 +0）、`regress` **52/52**（含 E19 0 错误、E49 `T26` 7/7、E50 `G5:D496-trait-const-param-rebind`）、`regress --catalog` 一致；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（0 失效链接）；
  - `fuzz` 新种子 `862887018`（`--n 3000`）：健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0；
  - 导出副本 5 刀撤回变异：5/5 击杀（100%）。

---

## 验收结论

- **结论：** 退回返工
- **验收方**：`claude-acceptance`，2026-12-18；验收对象 `4427fef8`
- **报告**：[`2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md)

台账点名的改名、互换和 Trait 级常量绑定已修好。`rebindTraitContractExpr` 还有两处必改：

1. **`R1`**：Trait 级常量绑定到模块常量、关联常量或复合表达式，且同一条契约引用两次以上时，C99 报 `GC_EXPR_DUPLICATE_EMIT`。每个替换点须用整棵子树的独立副本，不要放宽 C99 守卫。
2. **`R2`**：改名后的新名字与契约里的局部变量同名时被截走，违约调用会静默通过。替换时须避免捕获，覆盖全部绑定形式，值形参走同一处修复。
3. **补用例**：上述两处各补双后端常驻用例；撤回变异 `M3`、`M7`、`M8` 目前没有用例锁住，按报告 §3 第 4 条处理。

**返工完成标准**：报告中的验收探针计分格全部符合（`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler`），本单原有完成标准继续满足。`D516`～`D519` 是基线既有问题，不在返工范围。

返工方完成后在本文末追加 `## 完成情况汇总（返工）`。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-18）
- **返工实现提交**：`858baafd8` + `0773a5abb`（`verify` 入账提交 `0773a5abb`，详见任务日志 [`docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md`](../log/tasks/T-20261216-d496-trait-const-param-rebind.md) §6）
- **返工内容与修法性质（根本）**：
  1. **`R1`（独立子树深拷贝）**：在 `compiler/src/sema/type_subst.ts#rebindTraitContractExpr` 新增 `cloneAstTree<T>`，每次替换 `constExprSubst` 均深拷贝整棵子树，消除 C99 `GC_EXPR_DUPLICATE_EMIT`（未放宽 C99 守卫）；
  2. **`R2`（捕获规避 α-重命名）**：在同一函数新增 `collectAstIdentNames` / `enterBinders` / `rwCondWithIsBinds` / `rwStmtInBlock`，全覆盖 `val`、`var`（含 `AssignStmt`）、`match`（含记录模式简写 `{ B }` 保留字段名）、`if is`/`&&`、`guard is`、`while is`、`for`、`catch`、闭包形参/变参/显式捕获项，常量形参与值形参（`D05`）共用同一入口；
  3. **常驻用例与 `M3`/`M7`/`M8` 闭环**：`d496_trait_const_param_rebind_tests.ts` 扩至 10 项（新增 `D496_08` 四类多引深拷贝、`D496_09` 全绑定捕获规避两向矩阵、`D496_10` `u8.leading_zeros()` 字面量保型 + `ToDyn` 隐式转换链继承锁）并同步扩充 E50 `G5:D496`；删除经证实源码不可达的 `M3` 死分支；
  4. **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d496) `D496` 追加返工已修轨迹；`D516`～`D519` 未动。
- **返工提交态实测（@ `0773a5abb`）**：
  - `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler`：**`合计 81 格，不符 0`**（计分 69/69 全符合，`A25`/`A29`–`A32`、`D01`/`D03`/`D05`/`D07`/`D09` 全转 `PASS`，`D13` C99 转 `ok`）；
  - `node tools/orchestrator.ts verify`（@ `0773a5abb`）：✅ 通过——`preflight` 通过（跳过第 2 项留待 `PREFLIGHT`）、`impact_scan` 0 预测外、`patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`（6 项全 +0）、`regress` **52/52**（含 E19 0 错误、E37 27/27、E49 `T26` 10/10、E50 `G5:D496`）、`regress --catalog` 一致；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（0 失效链接）；
  - `fuzz` 新种子 `862887020`（`--n 3000`）：健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0；
  - 导出副本 9 刀撤回变异（`M1`/`M2`/`M4`–`M10`）：**9 / 9 击杀（100%）**。

---

## 复核结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`，2026-12-18；验收对象 `7bf5243f`
- **报告**：[`2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md)

`R1`、`R2` 均已根本修好，129 格探针中计分的 112 格全部符合。`D496` 已在台账关闭。

遗留事项，均不阻塞本单：

1. 新登记 `D520`（基线既有）：非 `isize` 常量泛型形参的实参不按形参类型定型。
2. `G5:D496` 的 32 位双端差分因 `D488` 关闭，已补记到临时措施 `T25`，待 `D488` 修复时恢复。
3. 两处小漏测（报告 §4 `N9`、`N12`）已记入待办总表。
