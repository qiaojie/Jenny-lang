# 任务交接单：`T-20261218-d518-trait-method-generic-rename`（`D518`：`impl Trait` 方法级泛型形参按位置对应与 `R03` 明文补齐）

- **任务 ID**：`T-20261218-d518-trait-method-generic-rename`
- **所属批次**：`B-20261218-const-generic-and-jrt32`（第 4 单，依赖 `T-20261218-d520-const-generic-arg-typing`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P2（🟡 Minor 误拒缺陷，2026-12-18 用户已拍板选 A）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复 `decl_rules.ts#sigCompat` 方法级泛型形参按位置对应，并按用户拍板在 `R03` 补一句明文）
- **必读与权威依据**：
  - 缺陷卡片与用户拍板：[`docs/ledger/compiler.md`](../ledger/compiler.md#d518)（`D518`，2026-12-18 用户拍板选 **A**：允许 `impl Trait` 侧对 Trait 方法级类型/常量泛型形参按位置改名，与 `D496` Trait 契约按位置重绑定一致，与 `Q1`“同一函数 `.jni`/`.jn` 配对禁止改名”分界清晰）
  - 验收报告与复现探针：[`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md)（探针 `A35`、`A40`、`A41`）
  - 复现脚本：`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs`
  - 现行规范：[`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)（`R03`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)

---

## 1. 背景与根因

当 Trait 方法声明了方法级类型泛型形参或常量泛型形参，且 `impl Trait for S` 侧按位置改名并在值形参类型（或返回类型、约束、`where` 界、数组长度等类型位置）使用该形参时：
- `trait Tr { fn f<T>(self, t: T) -> isize }` 与 `impl Tr for S { fn f<U>(self, u: U) -> isize }` 误报 `E0511`（`A35`）；
- `trait Tr { fn f<const A: isize>(self, x: [A]u8) -> isize }` 与 `impl Tr for S { fn f<const B: isize>(self, x: [B]u8) -> isize }` 误报 `E0511`（`A40`）；
- 根因：`compiler/src/verify/decl_check/decl_rules.ts` 的 `sigCompat` 在比较 Trait 方法签名与 `impl` 方法签名时，没有把两侧的方法级泛型形参（类型形参 + 常量形参）按位置做 alpha 归一/重映射，导致同名通过（`A41`）、改名即报 `E0511`。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. **先建日志并跑红复现**：
   - 新建任务日志 `docs/log/tasks/T-20261218-d518-trait-method-generic-rename.md`；
   - 运行 `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=A35 --verbose` 与 `--only=A40 --verbose`，确认 `A35`、`A40` 在基线上均误报 `E0511`。
2. **按用户拍板在 `R03` 补充明文口径**：
   - 在 [`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md) 对应 `impl Trait` 方法签名满足规则小节明确写明：`impl Trait` 方法级类型/常量泛型形参允许相对 `trait` 声明按位置改名（数量、种类、常量形参声明类型与约束界按位置等价），同时明文区分 `R05 §1` 中“同一函数 `.jni`/`.jn` 配对模板形参禁止改名”的规则；确保 `E15` `spec_audit` 零漂移。
3. **修复 `compiler/src/verify/decl_check/decl_rules.ts#sigCompat`（及关联边界核查）**：
   - 在 `sigCompat` 比较 Trait 方法与 `impl` 方法签名时，先核对方法级泛型形参列表长度、逐位种类（类型形参 vs 常量形参）以及常量形参声明类型是否匹配；
   - 再将两侧方法级泛型形参（类型形参与常量形参）按位置统一重映射为规范位置占位（或把 `impl` 侧方法级形参按位置代换到 Trait 侧形参名，注意**互换改名**如 `<T, U>` vs `<U, T>` 与 `<const A, const B>` vs `<const B, const A>` 不能发生串名冲突！），覆盖：
     - 值形参类型（含嵌套泛型 `Vec<U>`、`[B]u8`、函数类型 `fn(U) -> [B]u8`、可空/结果/元组/切片等全部类型位置）；
     - 返回类型与错误域；
     - 方法级泛型形参自身的 trait 约束与 `where` 界（如 `<T: Eq>` vs `<U: Eq>`、互换 `<T: A, U: B>` vs `<U: A, T: B>` 合法，而 `<U: B, T: A>` 违约仍须报 `E0511`！）；
   - 同步核查调用点、`jrt` 后端与 C99 后端在改名/互换名场景下的执行与契约织入（`requires`/`ensures` 沿用 `D496` 按位置重绑定，确认双后端都能正确编译并运行）。
4. **常驻测试与撤回变异自证**：
   - 补齐常驻单测与语料（覆盖 `A35`、`A40`，加上返回类型、数组长度 `[B]u8`、双参互换 `<T, U>` ↔ `<U, T>`、双常量形参互换 `<const A, const B>` ↔ `<const B, const A>`、带 trait 界改名，以及反例：形参个数不等、类型形参对常量形参、常量形参类型不等、互换后值形参位置颠倒 `fn f<T, U>(t: T, u: U)` 对 `fn f<U, T>(t: T, u: U)` 仍须准确报 `E0511`）；
   - 双后端运行验证改名后的泛型/常量泛型方法调用与 Trait 契约行为一致；
   - 在导出副本上逐刀执行撤回变异，确保 100% 击杀；
   - 更新 `docs/ledger/compiler.md` 中 `D518` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `R05` 中 `Q1` 已拍板的 `.jni`/`.jn` 模板形参禁改名规则；
- **严禁触碰** `D223`（泛型 Trait 级实参代入涉及全链路字典/分派，另案评估）、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**`。

---

## 4. 完成标准（实施方提交态实测）

1. `A35`、`A40`（及 `A41`）全部双后端 PASS（整套 `D496` 探针零退步）；
2. 互换名反例与种类/约束不匹配反例准确报 `E0511`；
3. `cd compiler && npm run typecheck`（`E19` 0 错误）；
4. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿（含 `E15` `spec_audit`）；
5. `node compiler/tools/docs_audit.ts` 退出码 `0`；
6. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
7. 新种子 fuzz 3000 跑健全性缺陷 0，撤回变异 100% 击杀；
8. `node tools/preflight.ts --task T-20261218-d518-trait-method-generic-rename --base develop` 退出码 `0`；
9. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
