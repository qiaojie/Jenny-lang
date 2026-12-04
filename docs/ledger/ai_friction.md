# AI 编码摩擦台账（`AFxx`）

> **定位：** 记录 `std_factory` 流水线编码与验收期间沉淀的 AI 语言摩擦、Skill 缺口、诊断处方薄弱点、编译器缺陷与规范人体工学问题（编号前缀 `AFxx`），由 [`tools/preflight.ts`](../../tools/preflight.ts) 第 7 项自动守卫。
> **治理规则：** 遵循 [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/2026-11-28_orchestrator_std_extension_plan.md) §2.5 五向归因（`SKILL_GAP` / `DIAG_RECIPE_WEAK` / `COMPILER_DEFECT` / `SPEC_FRICTION` / `MODEL_FLOOR`）与 [`docs/ledger/README.md`](./README.md) §2 卡片模式维护铁律（状态轨迹只许追加，总览表与条目详情须一一对应；验收线新增条目的占位号形如 `` `AF_NEW_<N>` ``，由 [`tools/ledger_seq.ts`](../../tools/ledger_seq.ts) 收单时原子领号替换；Skill 文档见 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)）。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**AF1**](#af1) | `Vec`/`[N]T.as_slice()` 跟随宿主可变权限（不打 `!ro`）与 `as_mut_slice()` 双轨并存是否造成 Rust 先验语法摩擦 | `P-37` `Q1` 用户拍板留观 | `SPEC_FRICTION` / `DIAG_RECIPE_WEAK` | 🟡 Minor | 已验收 | `T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步以显式 `[]T` / `mut []T` 根治，待独立验收） |

## 条目详情

### AF1

> **`Vec<T>` / `[N]T` 的 `as_slice(self)` 跟随宿主可变权限（维持 `D233 Q1=A` 不打 `!ro`）与新增 `as_mut_slice(mut self)` 并存的设计摩擦观察**

- **来源**：2026-12-02 用户拍板 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q1` 时指示登记观察
- **归属**：`SPEC_FRICTION` / `DIAG_RECIPE_WEAK`（涉及 `core/02 §3.5`、`vec.jni`、`scalars.jni`、`ownership_checker.ts` 诊断处方与 `jenny-coding` Skill）
- **背景与当前设计裁定**：
  - 按 `D233`（`Q1 = A`）与本次 `P37-Q1` 拍板，Jenny 不拆分 `&[T]` / `&mut [T]` 两种切片类型：局部绑定 `var s: []T = v.as_slice()` 是否允许写元素自动跟随宿主 `Origin(v)` 的可变权限（`var v` / `mut v` 可写，`val v` / 只读形参自动报 `E0106`，保活 `E0106-P3/P8/P9/P10/P12/P13`）；同时新增 `as_mut_slice(mut self) -> []T` 专解内联直传 `sort(mut v.as_mut_slice())` 场景并贴合 Rust 命名习惯（而 `String/str.as_bytes()` 恒打 `!ro` 保护 UTF-8 不变式）。
- **待实证观察点与评估判据**：
  1. 在 `Orch-Std-4` Pilot 与 `Wave 1A`（尤其是 Batch 1A-2 `std.slice`、Batch 1A-6 `std.collections`）盲写期间，统计快模型与验收线是否在内联可变传参处高频误写 `f(mut v.as_slice())` 撞 `E0106`（要求编译器对该形态精确输出 `fixRecipe`：提示改写为 `f(mut v.as_mut_slice())`），以及自愈是否 1 轮收敛；
  2. 观察是否存在因“习惯 Rust `as_slice` 必只读”而误判 `var s = v.as_slice()` 别名写权限的真实缺陷或理解摩擦；
  3. **收口出口**：`Wave 1A` 结束复盘时，凭 `std_telemetry` 实测数据决定维持现行低心智跟随规则，还是切为严格 Rust 式 `as_slice(!ro)` / `as_mut_slice` 分离。
- **状态轨迹**：
  - 2026-12-02：观察中（随 `P-37` `P37-Q1` 拍板立项，纳入 `Builtin-Prep-3` 诊断提示与 `Orch-Std-4` / `Wave 1A` 遥测观察清单）
  - → 2026-12-03：观察中（`T-20261202-builtin-prep-3` 已落地 `Vec`/`[N]T.as_mut_slice(mut self)`、`rootPath` 穿透与 `mut v.as_slice()` 精确 `E0106` `fixRecipe`“请改写为 `mut v.as_mut_slice()`”，由 `E0106-N82`、`E0106-P25` 及 `exec_tests` #180 锁定；保持观察中待 `Orch-Std-4` / `Wave 1A` 实跑数据复盘）
  - → **已修，待验收线关闭（根本，2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core`）**：随 `P-38` 将 `[]T` 收紧为恒只读（`as_slice()` 恒返 `[]T`）、新增显式独占可变切片 `mut []T`（`as_mut_slice()` 返 `mut []T`），彻底消除 `as_slice()` 隐式跟随宿主权限与 `as_mut_slice()` 的认知分裂，`E0106-N87` / `E0345-N426` / `exec_tests` #167 锁定 `fixRecipe` 定向指引；待独立验收确认关闭
  - → **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**
