# T-20261208-std-pilot-math-int：Orch-Std-4 试水第 2 单——`std.math.int`（整数算术、欧几里得除余、数论与 2 的幂次）全链路生产与 2×2 消融评测

- **来自 / 交给：** agy-design（起草） → agy-design（DESIGNING 蓝图与隐藏验收测试） → claude-code（IMPLEMENTING 打包盲写主编码器 + 3 路影子矩阵） → agy-acceptance（ACCEPTING 独立双审、留出探针与五向摩擦归因）
- **分支和起点：** `develop`（接续同批第 1 单 `T-20261208-std-pilot-cmp`；已在 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 预注册 `"std.math.int" = { vis = "pub" }`）
- **工作位置：** 编排器独立 worktree（`orch/T-20261208-std-pilot-math-int`，属批次 `B-20261208-orch-std-4-pilot`）
- **必读：**
  - 标准库模块拆分与接口规划清单（已定案 `v3`）：[`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../plan/2026-12-01_std_modules_and_interfaces_plan.md)（§1 全局统一接口准则、§3.3 `std.math` 子单元 1 `math/int.{jni,jn}` 精确规格）
  - Phase 1 标准库建设执行计划（`v4`）：[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)（§2.2 统一四步验收准则、§4.1 Pilot 批次与准出五问 `Q1`～`Q5`）
  - 标准库编排扩展计划（`v3`）：[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（§2 `std_factory` 阶段流转、§2.5 五向摩擦归因、§3 语料导出与指标表）
  - 现行语言规范与内建标量真值：[`R02 §1` & `§6`](../design/specs/reference/02_type_system.md)（定宽整数、`isize` 透明平台别名、可空类型 `T?` 值位置隐式提升与禁写值位置 `some(x)`）、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)（`checked_*` / `wrapping_*` / `unsigned_abs` / `leading_zeros` / `BITS` 内建方法与常量真值）、[`library/std/math/mod.jni`](../../library/std/math/mod.jni)（存量 `std.math` Stage 1 原语，本单严禁修改）
  - 工程与验收纪律：[`docs/rules/project_discipline.md`](../rules/project_discipline.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/ledger/ai_friction.md`](../ledger/ai_friction.md)
- **结构设计卡：** 不适用（`step0_required: false`；本单走 `workflow: "std_factory"` 标准库专属流水线 `DESIGNING → IMPLEMENTING → PREFLIGHT → ACCEPTING`）。
- **落地的提案：** 无（新建标准库纯计算子模块 `library/std/math/int.{jni,jn}`，不改现行规范卷、生成物或编译器源码）。

---

## 用户已定（2026-12-08 批前拍板）

1. **商业廉价模型 `2×2` 替代矩阵**：与第 1 单同构复用 `claude` 与 `agy` CLI（按 `batch.json` 提交 `7c404899` 实际配置：主编码器 `claude` / `haiku-low` / `full_skill`；3 路影子分别为 `claude` / `haiku-low` / `syntax_card`、`agy` / `gemini-4-hydrogen-medium` / `full_skill`、`agy` / `gemini-4-hydrogen-medium` / `syntax_card`；设计线 `agy-design` `gemini-4-neon-high`；验收线 `agy-acceptance` `gemini-4-neon-high`），重点考察廉价模型在 `i64.MIN` 二补数不对称边界、快速幂尾轮溢出与 `T?` 值返回语法上的 `Pass@1`、`Q3` 零泄题黑盒自愈及 DPO 偏好对生成效果。
2. **全自动闭环 + 暂不自动合入基准（`confirm_blueprint: false`、`auto_merge_develop: false`）**：蓝图门禁通过后直接进入 `IMPLEMENTING` 盲写环；独立验收通过后推送 `orch/T-20261208-std-pilot-math-int` 并停在 `READY_TO_MERGE`，待人工完成试水评估后再决定是否合入 `develop`。
3. **试水期子模块独立隔离**：本单只新建 `library/std/math/int.{jni,jn}`（声明 `module std.math.int`，已在 `Tapestry.toml` 临时开放 `vis = "pub"` 供外部留出探针直接 `import std.math.int`）；**不触碰**存量 `library/std/math/mod.{jni,jn}`（待后续 Batch `1A-1` 补齐 `math/float` 时再将 `math/mod` 切换为常量 + `pub import` 门面并收紧子模块 `vis = "pkg"`）。

---

## 要做什么

### 1. `DESIGNING` 阶段（`agy-design`）：编写 `library/std/math/int.jni` 契约与高强度隐藏边界测试

1. **模块与能力域**：
   - 目标路径：`library/std/math/int.jni`，声明 `module std.math.int`；
   - 纯计算零能力域（$\varepsilon = \emptyset$），满足 `--gc-policy=forbid` 零错误、**零警告**（`errors == 0 && warnings == 0`）。
2. **`jenny_decl` 段精确公开接口（共 19 个函数，严格对齐接口规划清单 §1 与 §3.3，在蓝图文档说明中写清下述精确数学契约供盲写编码器实现）**：
   - **基础与安全绝对值（5 个）**：
     1. `pub fn abs_i64(x: i64) -> i64`：`requires x > i64.MIN`，`ensures result >= 0`；
     2. `pub fn checked_abs_i64(x: i64) -> i64?`：`x == i64.MIN` 时返回 `null`，其余返回 `>= 0` 的绝对值；
     3. `pub fn min_i64(a: i64, b: i64) -> i64`：`ensures result <= a && result <= b`；
     4. `pub fn max_i64(a: i64, b: i64) -> i64`：`ensures result >= a && result >= b`；
     5. `pub fn clamp_i64(x: i64, lo: i64, hi: i64) -> i64`：`requires lo <= hi`，`ensures result >= lo && result <= hi`。
   - **欧几里得除余（4 个，对齐 Rust `div_euclid` / `rem_euclid` 数学定义：$a = q \cdot b + r$ 且 $0 \le r < |b|$）**：
     6. `pub fn div_euclid_i64(a: i64, b: i64) -> i64`：`requires b != 0`；当 `a == i64.MIN && b == -1` 时真实商 $+2^{63}$ 超出 `i64` 上界，触发 `INTEGER_OVERFLOW` 运行期故障；其余有符号边界（如 `b == i64.MIN` 且 `a < 0`）均不得因内部误算 `-b` 而假溢出；
     7. `pub fn rem_euclid_i64(a: i64, b: i64) -> i64`：`requires b != 0`，`ensures result >= 0`；注意 **`rem_euclid_i64(i64.MIN, -1)` 数学余数恒为 `0`（严禁因直接计算 `i64.MIN % -1` 或 `-b` 触发溢出故障）**，且 `b == i64.MIN`、`a < 0`（如 `a == -7`）时须无溢出返回 `a` 加 $|b|$ 后的非负余数；
     8. `pub fn div_euclid_isize(a: isize, b: isize) -> isize`：`requires b != 0`（边界语义与 `i64` 版一致，适配 32/64 位 `isize`）；
     9. `pub fn rem_euclid_isize(a: isize, b: isize) -> isize`：`requires b != 0`，`ensures result >= 0`（`rem_euclid_isize(isize.MIN, -1) == 0` 且 `b == isize.MIN` 零假溢出）。
   - **数论与无溢出下整中点（5 个）**：
     10. `pub fn gcd_u64(a: u64, b: u64) -> u64`：`gcd_u64(0, 0) == 0`，`gcd_u64(x, 0) == x`，`gcd_u64(0, y) == y`；
     11. `pub fn gcd_i64(a: i64, b: i64) -> u64`：基于无符号绝对值计算，安全支持 `i64.MIN`（如 `gcd_i64(i64.MIN, 0) == (1).as<u64>() << 63`、`gcd_i64(i64.MIN, i64.MIN) == (1).as<u64>() << 63`）；
     12. `pub fn lcm_u64(a: u64, b: u64) -> u64?`：`a == 0 || b == 0` 返回 `0`；先除 `gcd` 再做溢出受检乘法，超出 `u64.MAX` 返回 `null`；
     13. `pub fn midpoint_i64(a: i64, b: i64) -> i64`：**无溢出向下取整中点** $\lfloor (a + b) / 2 \rfloor$（对齐 Rust `i64::midpoint`，例如 `midpoint_i64(1, 2) == 1`、`midpoint_i64(-1, 0) == -1`、`midpoint_i64(-3, -2) == -3`、`midpoint_i64(i64.MAX, i64.MAX) == i64.MAX`、`midpoint_i64(i64.MIN, i64.MIN) == i64.MIN`、`midpoint_i64(i64.MIN, i64.MAX) == -1`）；
     14. `pub fn midpoint_isize(a: isize, b: isize) -> isize`：同为无溢出向下取整中点 $\lfloor (a + b) / 2 \rfloor$。
   - **整数受检幂与底 2 对数（3 个）**：
     15. `pub fn checked_pow_i64(base: i64, exp: isize) -> i64?`：`requires exp >= 0`；`exp == 0` 恒返 `1`（含 `base == 0`）；精确覆盖 `checked_pow_i64(-2, 63) == i64.MIN`（合法不溢出，严禁因快速幂末轮多余平方误返 `null`）与 `checked_pow_i64(2, 63) == null`；
     16. `pub fn checked_pow_u64(base: u64, exp: isize) -> u64?`：`requires exp >= 0`；`exp == 0` 恒返 `1`；覆盖大底数末轮不误判溢出（如 $3^{40} < 2^{64}$ 正常返回，而 $3^{41}$ 返 `null`）；
     17. `pub fn ilog2_u64(n: u64) -> isize`：`requires n > 0`，`ensures 0 <= result && result < 64`（返回 $\lfloor \log_2(n) \rfloor$）。
   - **2 的幂次（2 个，兼容 32/64 位 `isize.BITS`）**：
     18. `pub fn is_power_of_two(n: isize) -> bool`：仅正 2 的幂返回 `true`；`n <= 0`（含 `0`、`-1`、`isize.MIN`）恒返 `false`；
     19. `pub fn next_power_of_two(n: isize) -> isize?`：`n <= 0` 返回 `1`；存在 $\ge n$ 且 $\le$ `isize.MAX` 的最小 2 的幂时返回该值（值位置直接返回 `isize` 隐式提升为 `isize?`，严禁在表达式位置写仅限模式的 `some(...)`），超过有符号最大 2 的幂 `1 << (isize.BITS - 2)`（64 位下 $> 2^{62}$、32 位下 $> 2^{30}$）返回 `null`。
3. **`jenny_test` 段隐藏验收测试硬要求**：
   - 必须逐一锁死上述全部暗礁边界：① `checked_abs_i64(i64.MIN) == null`；② 四象限 `div_euclid_*` / `rem_euclid_*`（正正、正负、负正、负负）恒等式 `a == q * b + r && 0 <= r` + `rem_euclid_i64(i64.MIN, -1) == 0` + `rem_euclid_i64(-7, i64.MIN)` + `div_euclid_i64(-7, i64.MIN) == 1`；③ `gcd_i64(i64.MIN, ...)` 与 `lcm_u64` 溢出返 `null` / 含零返 `0`；④ `midpoint_*` 在奇偶差、负数对及极值对上的向下取整结果；⑤ `checked_pow_i64(-2, 63) == i64.MIN`、`checked_pow_i64(-1, ...)`、`checked_pow_u64(3, 40)`（防快速幂尾轮多余平方假溢出）；⑥ `ilog2_u64(1) == 0`、`ilog2_u64(u64.MAX) == 63`；⑦ `is_power_of_two(isize.MIN) == false`、`next_power_of_two(isize.MIN) == 1`、`next_power_of_two((1).as<isize>() << (isize.BITS - 2))` 命中最大有符号 2 的幂及 `+ 1` 返回 `null`。

### 2. `IMPLEMENTING` 与 `PREFLIGHT` 阶段（主控 `packed_loop` 自动执行）

- 主控原位剥离 `jenny_test` 后调度 `2×2` 编码矩阵盲写 `library/std/math/int.jn`，通过 `node tools/std_test.ts library/std/math/int --stage preflight` 门禁。

### 3. `ACCEPTING` 阶段（`agy-acceptance` 独立双审、留出探针与 Pilot 五问小结）

1. **蓝图与实现双向审查**：核查 `library/std/math/int.jni` 契约与测试完备性，核查 `library/std/math/int.jn` 在全部 `i64.MIN` / `u64.MAX` / `isize` 32-64 位可移植路径上无二补数溢出漏洞、无硬编码水过；
2. **独立外部留出探针**：在 `docs/tests/` 下新建外部留出探针（`import std.math.int`，重点做跨象限欧几里得恒等式网格验证、Bezout/GCD-LCM 乘积关系、`midpoint` 单调夹逼性质与契约违例/故障边界测试），运行 `node tools/std_test.ts library/std/math/int --stage accepting --holdout <探针路径>` 实测全绿；
3. **五向 AI 摩擦归因与 Pilot 准出观察**：填入 `friction_items[]`（必要时追加 [`docs/ledger/ai_friction.md`](../ledger/ai_friction.md)），并在验收报告中结合本批第 1 单与第 2 单的主控遥测，对 [`2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §4.1 的 **Pilot 五问（`Q1`～`Q5`）** 给出实证小结。

---

## 不做什么

- **不修改**存量 [`library/std/math/mod.jni`](../../library/std/math/mod.jni)、[`library/std/math/mod.jn`](../../library/std/math/mod.jn)、`library/std/mod.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md`；
- **不涉及** `math/float` 浮点初等数学（属后续 Batch `1A-1`）；
- **不修改** `compiler/`、`library/builtin/`、`docs/design/specs/` 与 [`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)；
- `DESIGNING` 阶段**严禁**创建或触碰 `library/std/math/int.jn`。

---

## 完成标准

1. `node compiler/src/jenny.ts check library/std/math/int.jni --gc-policy=forbid --ai-json` 退出码 `0`，`errorCount == 0` 且 `warningCount == 0`；
2. `node tools/std_test.ts library/std/math/int --stage preflight` 与 `node tools/std_test.ts library/std/math/int --stage accepting --holdout <验收留出探针>` 全部 `PASS`（`C1` 零错误零警告零 GC、`C2` 蓝图与留出探针 100% 通过、`C3` `leaks=0, violations=0, faults=0`、`C4` 反向依赖全绿、`C5` `jrt` 参考计数完整入账）；
3. `.orchestrator/std_runs/B-20261208-orch-std-4-pilot/T-20261208-std-pilot-math-int/` 完整产出 `2×2` 矩阵 `attempts.jsonl` 及快照；停在 `READY_TO_MERGE` 时可通过 `node tools/orchestrator.ts export-corpus B-20261208-orch-std-4-pilot` 在 `benchmarks/corpus/B-20261208-orch-std-4-pilot/` 导出 `batch_ai_metrics.md`、`traj_self_heal.jsonl` 与 `friction_events.jsonl` 供评估（正式合入 `MERGED` 后再入库 SFT / DPO 正样本）；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`（0 断链）。

---

## 完成后

1. 各阶段由 `std_factory` 主控与对应 Agent 按职责落盘任务日志 `docs/log/tasks/T-20261208-std-pilot-math-int.md`、在本交接单末尾追加“完成情况汇总”与“验收结论”（提交均带已登记 `Agent:`、`Task:` 标记）。
2. 本单独立验收通过后停在 `READY_TO_MERGE`（不自动合入 `develop`），告知项目负责人审阅 `benchmarks/corpus/B-20261208-orch-std-4-pilot/batch_ai_metrics.md`、验收报告与摩擦台账，统一评估决定是否合入 `develop` 以及如何推进 `Wave 1A`（Batch `1A-1`）。

---

## 人工决策记录（Q1：std_factory 编码闭环失败（FAILED_BLIND_TEST））

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 基线已修复 jrt 标量 BITS 为 u32 与蓝图单行断言 => null 缺陷（c6348346）并同步合入本分支，请重新执行打包编码环。
- **拍板人与时间：** human，2026-12-08 21:43:26 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261208-orch-std-4-pilot/decisions/T-20261208-std-pilot-math-int_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-08
- **目标模块：** `library/std/math/int`（`library/std/math/int.jn`）
- **实测指标：** primary-claude-haiku-low(primary): Static@1=❌, Func@1=❌, Heal=1c/1b, SHR=0；claude-haiku-card(shadow): Static@1=✅, Func@1=❌, Heal=0c/0b, SHR=0；agy-flash-full(shadow): Static@1=✅, Func@1=❌, Heal=0c/0b, SHR=0；agy-flash-card(shadow): Static@1=❌, Func@1=❌, Heal=2c/0b, SHR=0

---

## 验收结论

- **结论：** 已验收
- **验收线与日期：** agy-acceptance，2026-12-08
- **验收对象提交：** `2e112f5a`（蓝图 `26705b3a`，实现 `6c4892f6`，基线 `c6348346`）
- **验收报告与留出探针：** [`docs/tests/2026-12-08_std_pilot_math_int_acceptance.md`](../tests/2026-12-08_std_pilot_math_int_acceptance.md)、[`holdout_math_int.jni`](../tests/2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni)、[`holdout_math_int_qualified.jni`](../tests/2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int_qualified.jni)
- **实测摘要：** `jenny check --gc-policy=forbid` 0 错误 0 警告；`std_test --stage accepting` 蓝图 19/19、外部留出探针 7/7（`H01`–`H07`，`overfit_gap=0.000`）全部零泄漏/零违例通过；`/tmp` 隔离副本 11/11 运行期契约违例与 `INTEGER_OVERFLOW` 边界（`F01`–`F11`）及 5/5 撤回变异（`M1`–`M5`）均精准命中；新登记 AI 编码摩擦台账 [`AF4`](../ledger/ai_friction.md#af4)，并附 Pilot 两单 `Q1`～`Q4` 及 Wave 1A 准出实证小结。
