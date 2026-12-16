# 任务交接单：`T-20261216-d495-fn-type-impl-overlap`（`D495`：`impl` 目标重叠判定计入函数类型形参模态与错误域）

- **任务 ID**：`T-20261216-d495-fn-type-impl-overlap`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（第 2 单，依赖 `T-20261216-d494-alias-head-args`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P2（🟡 Minor 基线误拒缺陷）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复 `decl_check` 的 `TypeFn` 目标合一与打印）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D495`）
  - 复现探针：`docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn`（由 `R0` 迁入）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

`impl W<fn(i64) -> i64>` 与 `impl W<fn(mut i64) -> i64>`，或与 `impl W<fn(i64) -> i64 ! E1>` 是互不重叠的目标类型，各自提供同名方法应当合法；但 `compiler/src/verify/decl_check/` 在做 `impl` 目标合一（unification）与诊断打印时忽略了函数类型 `TypeFn` 的 `paramModes` 与返回错误域 `ret.error`，导致误报 `E0317`（且诊断文案里两个目标被打印成同一串 `W<fn(i64) -> i64>`）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. 新建任务日志 `docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md`，先跑红 `b03_fn_type_impl_overlap` 复现 `E0317`。
2. 在 `compiler/src/verify/decl_check/` 中：
   - 补齐 `TypeFn` 目标合一时对 `paramModes`（默认只读 / `mut` / `own`）与 `ret.error`（无错误域 / `!` 任意错误 / 单错误 / 规范排序的联合错误域，按声明身份比较）的精确比较；
   - 补齐对应类型诊断打印，使 `mut`/`own` 模态与 `! E` 错误域清晰呈现；
   - 同步核查调用点 `impl` 选择与 `jrt`/C99 分派（确保上述不同目标类型的同名方法在双后端都能准确分派到各自 `impl` 而不撞车）。
3. 按 `D495` 关闭条件补齐三组双后端正例 + 真实重叠反例（如 `fn(i64)->i64 ! (E1 | E2)` 与 `fn(i64)->i64 ! (E2 | E1)` 仍须报 `E0317`），完成撤回变异 100% 击杀自证。
4. 更新 `docs/ledger/compiler.md` 中 `D495` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`；
- 不触碰 `D493`/`D494`/`D496`/`D497`。

---

## 4. 完成标准（实施方提交态实测）

1. `cd compiler && npm run typecheck`（`E19` 0 错误）；
2. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
3. `node compiler/tools/docs_audit.ts` 退出码 `0`；
4. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
5. `node tools/preflight.ts --task T-20261216-d495-fn-type-impl-overlap --base develop` 退出码 `0`；
6. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
