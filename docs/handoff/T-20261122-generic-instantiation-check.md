# T-20261122-generic-instantiation-check：泛型实例化检查切片（台账 `D125` + `D127` + `D128`）

- **来自 / 交给：** agy-code（Wave 0 规划起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **所属波次：** [`docs/plan/archive/s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 0 编码线第 2 单（批次 `B-20261122-s2-wave0`，依赖 `T-20261122-d72-d226-cleanup`）
- **分支和起点：** 编排器从上一单基线自动创建 `orch/T-20261122-generic-instantiation-check`
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **必读：**
  - 编译器台账 `D125`、`D127`、`D128` 条目：[`docs/ledger/compiler.md`](../ledger/compiler.md)
  - 2026-11-16 决策单 §4（`D128` 拍板 A）：[`docs/plan/archive/census_rulings_decision_sheet.md`](../plan/archive/census_rulings_decision_sheet.md)
  - 规范条文：[`docs/design/specs/next/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.7.1 第 3–5 条、[`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §3.1 第 4 条、[`docs/design/specs/core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §5.1、[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4（`GenericCtorFacts`）
  - 现有探针：[`docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/)（`a8_nonheap_ok`、`a8_body_only`、`a8_body_opt`、`a8_spec_ex`、`a8_bound`、`a8_field_inst`、`a8_boxed_ret`）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) §4.1、§5；[`docs/plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md) §4 坑 2、§5.1（五维探针）
- **结构设计卡：** 本单含第 0 步（`step0_required: true`），先在任务日志 `docs/log/tasks/T-20261122-generic-instantiation-check.md` 中交完整触点扫描、结构设计方案（含派生约束不动点、体内类型收集清单、实例化链格式）与 ` ```json impact-predict ` 清单，经验收线核对后再编码

---

## 要做什么

同批根本解决 **`D125` + `D127` + `D128`**（按用户 2026-11-16 裁定：`D128` 必须与 `D127` 同批，不得先单独放行定义处而留体内漏报）：

1. **第 0 步（`STEP0_IMPL`，先不改实现代码）**：
   - 全仓核查 `decl_check/` 中 `E0203`（`heap T` 视图检查）、`E0304`/`E0305`（构造器组合矩阵）、泛型函数/方法/结构体/枚举实例化入口、`.jnsum` 元数据与 `--ai-json` 输出格式；
   - 在 `docs/log/tasks/T-20261122-generic-instantiation-check.md` 写明三大块的统一结构设计（**禁止写两套平行矩阵**，构造器组合与视图检查复用单一入口）：
     1. **`D128`（定义处放行未约束泛型 `T` 在 `heap` 之下）**：定义处 `fn boxed<T>(own x: T) -> heap T { return new heap own x }` 与 `fn take<T>(own h: heap T)` 等（含形参、返回、`new` 头、局部绑定、结构体/枚举字段）对未约束泛型形参 `T` 不再提前报 `E0203`（具体视图类型如 `heap str`、`heap []u8` 仍照旧在定义处报 `E0203`）；
     2. **`D127`（实例化点复查函数体与签名中全部构造类型）**：收集每个泛型函数/方法/trait 默认体中所有“引用构造器下出现类型形参”的位置（签名、`new` 结果类型、局部 `val`/`var` 标注、结构体/枚举构造头、类型实参、嵌套泛型调用），在实例化点代入具体实参后统一过构造器组合矩阵与视图禁驻留检查，违例一律在实例化点报 **`E0305`** 并附**实例化链**（含多跳调用 `f<U>` → `g<U>` → `new heap own x`）；
     3. **`D125`（派生约束事实 `GenericCtorFacts`）**：在调用图上求最小不动点（传递收集“形参 `T` 经本函数或被调泛型函数落入 `heap` / `gc` / `handle` / `arena` 等引用构造器之下，故 `T` 不得为引用构造器类型、可空 `U?` 或视图”），写入 `.jnsum` 元数据与 `jenny check --ai-json` 输出，并打通跨模块（含纯 `.jni` + `.jnsum`）调用时的实例化点 `E0305` 检查；
   - 同步核对全仓既有语料是否因 `D128` 放行定义处而有合法变化，全部写入 ` ```json impact-predict ` 清单（预期外变化须停下确认）。
2. **编码实现（`IMPLEMENTING`）**：
   - 落地上述 `D128` + `D127` + `D125` 统一机制；
   - 核对 `jrt` 参考执行：确保规范正例 `fn boxed<T>(own x: T) -> heap T { return new heap own x }` 经实例化调用能在 `jrt` 中真执行并断言返回值正确、无内存泄漏；
   - 补齐正反例语料（覆盖五维探针：本地、成员导入、模块限定、跨包同名异源、配对 `.jni`/`.jn` + 纯 `.jni`/`.jnsum`）：
     - 正例：`a8_spec_ex` 规范原例（真执行断言值）、多层泛型转发 `outer<i64>` → `boxed<i64>`、`--ai-json` 与 `.jnsum` 包含准确派生约束事实；
     - 反例：`boxed<str>`、`boxed<[]u8>`、`boxed<heap i64>`、`boxed<i64?>`、仅函数体内 `val h: heap T = new heap own x`（`a8_body_only` / `a8_body_opt`）、多跳泛型传递链 `wrap<str>` → `mid<str>` → `boxed<str>`、跨模块/跨包调用均在实例化点报 `E0305` 并带实例化链；
   - 在导出副本上对核心分支（① 体内类型收集；② 调用图不动点传递；③ `D128` 实例化点视图拦截）各做撤回变异验证新语料精准变红；
   - 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D125`、`D127`、`D128` 三行状态列**末尾追加** ` → **已修，待独立验收**`。

---

## 不做什么

- **不改现行语言规范与诊断码定义**（三项均是现行规范 `next/00 §1.7.1`、`next/01 §3.1`、`core/04 §5.1`、`surface/02 §4` 已有规则的编译器补齐）。
- **不放开 `S2.3` Arena 或 `S2.4` GC 门禁**（派生约束框架按存储构造器通用化设计即可，门禁保持不动）。
- **不改 `tools/` 下的编排器或钩子脚本**。

---

## 完成标准

1. **探针全通**：`a8_spec_ex`、`a8_bound` 零诊断通过；`a8_body_only`、`a8_body_opt` 与 `boxed<str>` / `boxed<heap i64>` 在实例化点稳定报 `E0305`（附实例化链）；`jenny check --ai-json` 与 `.jnsum` 正确输出派生约束事实并支持跨模块不动点传递。
2. **门禁全绿（按实施 SOP §5 分档）**：
   - `cd compiler && node tools/regress.ts` **40 / 40 全绿**且 `node tools/regress.ts --catalog` 一致；
   - `cd compiler && npm run typecheck` **0 错误**；
   - `node tools/preflight.ts --task T-20261122-generic-instantiation-check --base origin/develop` 退出码 **`0`**。
3. **文档闭环**：任务日志 `docs/log/tasks/T-20261122-generic-instantiation-check.md` 写全（含实测数字、撤回变异、修法性质“根本”）、台账 `D125`/`D127`/`D128` 状态只追加、本交接单文末追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`）。

---

## 完成后

1. 全部改动提交至 `orch/T-20261122-generic-instantiation-check`（带 `[agy-code]` 前缀与 `Agent: agy-code`、`Task: T-20261122-generic-instantiation-check` 尾标），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用通俗人话写好 `human_note`。

---

## 完成情况汇总

- **状态：** ⏸ 已取代（未派发）
- **Agent 和时间：** agy-code，2026-11-22
- **结果：** 经 2026-11-22 批前 `/grill-me` 讨论，用户决定放弃原“隐式派生约束（`D125`）+ 实例化点复查函数体（`D127`）”方案，转向显式内建自动标记特征方案（提案 **`P-33`**：`Owned` 非视图 + `Boxable: Owned` 可直接入引用构造器，统一报 `E0515`，保留 `E0305` 仅用于泛型类型别名展开），以守住 `.jni` 蓝图独立性与定义处 100% 静态检查。本单从未派发，已从 `B-20261122-s2-wave0` 移出。
- **下一步：** 先起草并评审拍板 `P-33`，拍板后另立 `P-33` 实施交接单取代本单。

## 复核结论（关闭记录，2026-11-30，claude-code）

- **结论：** ✅ 已关闭——已被取代，本单不再执行。这是关闭记录，不是新的验收。
- **依据：** 用户 2026-11-22 改走 `P-33`（`NonView` / `Boxable`），已于 Wave 0 验收合入；`D127` 后由 [`T-20261127-s2-4-prep-cleanup`](./T-20261127-s2-4-prep-cleanup.md) 关闭。
- **来由：** 用户 2026-11-30 要求清理 `tickets.ts` 里过期未关的单。
