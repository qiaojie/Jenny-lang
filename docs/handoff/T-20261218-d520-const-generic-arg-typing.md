# 任务交接单：`T-20261218-d520-const-generic-arg-typing`（`D520`：非 `isize` 常量泛型实参按形参声明类型定型并双端按类型传递）

- **任务 ID**：`T-20261218-d520-const-generic-arg-typing`
- **所属批次**：`B-20261218-const-generic-and-jrt32`（第 3 单，依赖 `T-20261218-d517-d519-const-param-default-closure`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P2（🟡 Minor 双后端分叉与静默算错缺陷：非 `isize` 常量泛型在 `jrt` 报错、在 C99 宽度敏感运算算错）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复常量泛型实参定型与双后端类型化传递）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d520)（`D520`）
  - 验收报告与复现探针：[`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md)（探针 `H30`、`H33`、`H36`～`H38`）
  - 复现脚本：`docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs`
  - 规范条文：[`R03 §3`](../design/specs/reference/03_traits_and_generics.md)（受控常量泛型形参声明类型与实参定型/范围校验）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

当函数、结构体、`impl` 或 `trait` 声明非 `isize` 类型的常量泛型形参（如 `const N: u8`、`const N: i32`、`const B: bool`、`const C: char`、`const N: u64`）并传入整数字面量或复合常量表达式（如 `5`、`(2 + 3)`）时：
1. **检查阶段**：未将常量泛型实参按形参声明类型完成定型与边界检查（如越界值 `256` 给 `const N: u8` 须在编译期拒绝）；
2. **`jrt` 后端（`compiler/src/backend/js/gen.ts` / `runtime/jrt.ts`）**：固定把常量泛型实参按 `isize` 传递，导致 `fn f<const N: u8>(x: u8) -> bool { return x >= N }` 传 `f<5>(6)` 报“整数 `isize` 不能隐式进入 `u8`”（`H38`），以及 `N.leading_zeros() == 5` 契约误报违约（`H30`/`H33`）；
3. **C99 后端（`compiler/src/backend/lower/` / `backend/c99/`）**：把常量实参展开为无类型/默认宽度字面量，导致 `N.leading_zeros()`（`N: u8 = 5`）按错误位宽计算、结果不是 `5`（`H37`），复合表达式 `impl Tr<(2 + 3)>` 同样未带目标类型定型（`H33`）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. **先建日志并跑红复现**：
   - 新建任务日志 `docs/log/tasks/T-20261218-d520-const-generic-arg-typing.md`；
   - 运行 `node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=H3 --verbose`，确认 `H30`、`H33`、`H36`–`H38` 复现失败。
2. **检查层定型与越界检查（`verify/decl_check/`、`sema/const_eval.ts`）**：
   - 对所有常量泛型实参位置（泛型函数调用、泛型结构体/枚举/类型别名、Trait `impl` 目标与方法调用），按对应常量形参的声明类型对字面量与复合常量表达式定型并记录/保留其目标类型；
   - 对越界整数字面量或溢出常量表达式（如 `u8` 收到 `256` 或 `-1`）在检查期准确报错，不放行到后端；
   - 核查 `const_eval` 对非 `isize` 常量形参求值与位宽度方法（如 `leading_zeros`/`trailing_zeros`）的类型一致。
3. **`jrt` 与 C99 双后端按声明类型传递常量实参**：
   - **`jrt`**：在常量实参包装/绑定处按形参声明类型（`u8`/`u16`/`u32`/`u64`/`i8`/`i16`/`i32`/`i64`/`isize`/`usize`/`bool`/`char`）构造带精确类型标签的运行期值，不再固定标为 `isize`；
   - **C99**：在单态化常量代换与表达式发射中，为常量形参替换后的值显式保留目标 C 类型（例如 `(uint8_t)5` / `typeOf` 标注为 `u8`），确保宽度敏感内建方法（`leading_zeros`、`trailing_zeros`、`count_ones`、位运算、算术溢出检查等）在 64 位和 32 位下全部按形参声明类型执行。
4. **常驻测试与撤回变异自证**：
   - 补齐双后端常驻单测（接入 `E49` 及 `c99_diff.ts`），覆盖：
     - `H30`、`H33`、`H36`–`H38` 全量双端通过；
     - 覆盖 `u8`/`i8`/`u16`/`i32`/`u64`/`bool`/`char` 常量泛型形参（函数级、结构体级、Trait 级、`impl` 级），含字面量实参、复合常量表达式 `(2 + 3)`、以及跨模块 `const` 实参；
     - 反例：越界常量实参（如 `f<256>()` 给 `const N: u8`、负数给无符号常量形参）编译期正确报错；
   - 在导出副本上对检查层、`jrt`、C99 三处核心改动逐刀执行撤回变异，确保 100% 击杀；
   - 更新 `docs/ledger/compiler.md` 中 `D520` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**`；
- 不触碰 `D518`。

---

## 4. 完成标准（实施方提交态实测）

1. `H30`、`H33`、`H36`–`H38` 全部双后端 PASS（整套 `D496` 探针其余原通过项零退步）；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`；
5. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
6. 新种子 fuzz 3000 跑健全性缺陷 0，撤回变异 100% 击杀；
7. `node tools/preflight.ts --task T-20261218-d520-const-generic-arg-typing --base develop` 退出码 `0`；
8. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
