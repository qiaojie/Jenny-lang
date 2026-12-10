# `T-20261208-std-pilot-math-int` 独立验收报告（`std.math.int` 全链路生产与 2×2 消融评测）

- **任务 ID**：`T-20261208-std-pilot-math-int`（批次 `B-20261208-orch-std-4-pilot` · `std_factory` 试水第 2 单）
- **目标模块**：`library/std/math/int`（[`library/std/math/int.jni`](../../library/std/math/int.jni) + [`library/std/math/int.jn`](../../library/std/math/int.jn)）
- **验收对象提交**：`2e112f5a`（相对 merge-base `c6348346`，涉及 8 个文件，蓝图提交 `26705b3a`，合入基线修复提交 `6e7a3aab`，实现提交 `6c4892f6`）
- **验收线**：`agy-acceptance`（独立 worktree `orch/T-20261208-std-pilot-math-int-acc`，基线只读对照副本 `/tmp/jenny_orch_export_sGkURi`）
- **验收日期**：2026-12-08
- **结论**：**已验收（`PASS_WITH_NOTES`）**——`library/std/math/int.jni` 19 项契约与隐藏测试完备，`library/std/math/int.jn` 实现在全部二补数极值与 32/64 位可移植路径上数学严密、零硬编码、零分配；19/19 蓝图测试、7/7 外部留出探针（`H01`–`H07`）、11/11 运行期契约与故障边界探针（`F01`–`F11`）及 5/5 撤回变异（`M1`–`M5`）全部实测通过；新登记 AI 编码摩擦台账 [`AF4`](../ledger/ai_friction.md#af4)，并汇总本批 Pilot 两单实证结论。

---

## 1. 门禁与实测总览

> `std_factory` 按用户 Q2 裁定走轻量 `std_test` 门禁（不捆绑全量编译器 `regress`）。下表汇总主控实测事实块与验收线复测/外部留出探针/隔离副本实测结果：

| 检查项 | 实测结果 | 来源 / 说明 |
| :--- | :--- | :--- |
| FC-5 范围守卫 | **通过（零越界）** | 主控实测（`2e112f5a`，8 文件全在 `library/std/math/int.{jni,jn}` 与任务文档/编排记录内，未触碰存量 `math/mod.{jni,jn}`） |
| 配对 `jenny check --gc-policy=forbid` | **通过（error=0, warning=0）** | 主控实测 + 验收线复核确认（`jenny_decl` 19 项声明、`jenny_test` 23 项条目，零诊断） |
| 揭盲 `jenny run --strict-handles --json` | **19/19 通过** | 主控实测 + 验收线复核确认（`leaks=0, violations=0, faults=0`） |
| 编码与 UTF-8 无 BOM 核验 | **通过** | `int.jni`（23,473 B, 无 BOM, 无 CRLF, LF 结尾）、`int.jn`（3,190 B, 无 BOM, 无 CRLF, 无尾随 LF） |
| `std_test --stage accepting`（无留出） | **PASS（700ms）** | `C1` `errors=0, warnings=0, gc_forbid=true, effects=[], unsafe=0`；`C2` `19/19`；`C3` 全 0；`C4` `0/0`；`C5` `steps=52404, allocs=0` |
| `std_test --stage accepting --holdout holdout_math_int.jni` | **PASS（1299ms）** | `blueprint=19/19`，`holdout=5/5`（`overfit_gap=0.000`），`leaks=0, violations=0, faults=0` |
| `std_test --stage accepting --holdout holdout_math_int_qualified.jni` | **PASS（808ms）** | `blueprint=19/19`，`holdout=2/2`（`overfit_gap=0.000`），`leaks=0, violations=0, faults=0` |
| 外部留出探针静态前置校验（`jenny check --gc-policy=forbid --ai-json`） | **0 错误 0 警告** | 两份留出 `.jni` 均零诊断通过（符合 `acceptance_sop.md` §5 第 5 条） |
| 运行期前置契约违例与溢出故障核验（`/tmp` 副本，`F01`–`F11`） | **11/11 精准命中** | 9 项 `requires` 均精准触发 `CONTRACT_VIOLATION`；`div_euclid_{i64,isize}(MIN, -1)` 均精准触发 `INTEGER_OVERFLOW` |
| `node compiler/tools/docs_audit.ts` | **退出码 0（0 断链）** | 验收产出落盘后实跑确认 |

---

## 2. 异构双向代码审查（`.jni` 蓝图 + `.jn` 实现）

### 2.1 `library/std/math/int.jni` 蓝图与隐藏测试审查

1. **接口对齐与签名契约**：
   - 严格对齐[接口规划清单 §3.3](../plan/2026-12-01_std_modules_and_interfaces_plan.md#33-stdmath合并原-bits拆-int--float--mod-门面)与交接单规格，声明 `module std.math.int`，公开函数恰好 19 个（基础与安全绝对值 5 个、欧几里得除余 4 个、数论与中点 5 个、整数受检幂与对数 3 个、2 的幂次 2 个），无多余或遗漏符号；
   - **契约密度与 `E0108`**：本模块全为无状态纯函数（无 `mut self` 修改字段方法，不触发 `E0108`）；共编写 **9 条 `requires` 前置契约 + 15 条 `ensures` 后置契约**，包括无溢出非负余数上界 `result >= 0 && result.as<u64>() < b.unsigned_abs()`（`isize` 版对应 `usize`）、`gcd_*` 整除与零值完备后置、`midpoint_*` 区间夹逼后置、`ilog2_u64` 范围后置 `[0, 64)`，且所有契约自身均无二补数溢出隐患；
   - **纯计算与 `--gc-policy=forbid`**：效果集 $\varepsilon = \emptyset$，零堆/GC 分配，0 错误 0 警告；
   - **Markdown 散文说明**：逐项明确数学定义与二补数暗礁（`i64.MIN`、`rem_euclid(MIN, -1) == 0`、`b == MIN` 零假溢出、下整中点、快速幂尾轮不误判溢出与 `isize.BITS` 兼容上界），未夹带语法卡绕路提示，保持了 2×2 消融对照组纯净度。
2. **`jenny_test` 隐藏测试质量评估**：
   - 4 个辅助函数 + 12 条单行断言 + 7 个多行 `test` 块（共 19 项执行条目），覆盖交接单 §1.3 列出的全部 7 类暗礁边界，无弱断言或偷懒放水；
   - 其中 `check_euclid_i64` / `check_euclid_isize` 对 `(MIN, ±3)` / `(MIN, ±MAX)` 等中间乘积 `q * b` 刚好下溢 1 位的情形采用 `q.wrapping_mul(b).wrapping_add(r) == a` 校验恒等式，且 `(isize.MIN, ±3)` 利用 $2^{31} \equiv 2^{63} \equiv 2 \pmod 3$ 保持 32/64 位双平台可移植，设计严谨。

### 2.2 `library/std/math/int.jn` 实现审查（实现性质：**根本、数学严密、零硬编码**）

全文 205 行，逐项数学与边界核查均无漏洞、无绕过契约、无硬编码水过、零内存/句柄隐患：

1. **基础与安全绝对值（`abs_i64` / `checked_abs_i64` / `min_i64` / `max_i64` / `clamp_i64`）**：
   - `abs_i64` 依赖 `requires x > i64.MIN` 保证 `-x` 零溢出；`checked_abs_i64` 直接委托内建 `x.checked_abs()`；`min_i64`/`max_i64`/`clamp_i64` 分支清晰无溢出。
2. **欧几里得除余（`div_euclid_{i64,isize}` / `rem_euclid_{i64,isize}`）**：
   - 先专判 `b == -1`：`div_euclid_*` 返回 `-a`（仅 `a == MIN` 时精准触发 `INTEGER_OVERFLOW`，与规范一致）；`rem_euclid_*` 直接返回 `0`（彻底规避 `MIN % -1` 假溢出）；
   - `b != 0 && b != -1` 时 `a / b` 与 `a % b` 永不溢出；`r < 0` 时：
     - `div_euclid_*`：`b > 0` 则必有 $b \ge 2 \Rightarrow q \ge -2^{W-2} > \text{MIN}$，`q - 1` 永不下溢；`b < 0` 则必有 $b \le -2 \Rightarrow q \le 2^{W-2} < \text{MAX}$，`q + 1` 永不上溢；当 `b == MIN` 且 `a < 0`（非 `MIN`）时 `q = 0 + 1 = 1`，精确无假溢出；
     - `rem_euclid_*`：`b < 0` 时 $b < r \le -1$，故 $1 \le r - b \le (-1) - (-2^{W-1}) = 2^{W-1} - 1 = \text{MAX}$，直接做有符号减法 `r - b` 既不求 `-b` 也不溢出；`b > 0` 时 $1 \le r + b \le b - 1 < \text{MAX}$，永不溢出；
   - `isize` 版本代码不依赖任何 64 位硬编码字面量，32/64 位完全可移植。
3. **数论与下整中点（`gcd_u64` / `gcd_i64` / `lcm_u64` / `midpoint_{i64,isize}`）**：
   - `gcd_u64` 标准欧几里得迭代，$O(\log \min(a, b))$ 收敛，安全覆盖 `(0, 0) -> 0`；`gcd_i64` 经 `unsigned_abs()` 转换后委托 `gcd_u64`，零溢出支持 `i64.MIN`；
   - `lcm_u64` 含零即返 `0`，非零先算 `q = a / gcd_u64(a, b)` 再执行 `q.checked_mul(b)`，杜绝中间乘法假溢出且溢出时返回 `null`；
   - `midpoint_{i64,isize}` 采用经典二补数恒等式 `(a & b) + ((a ^ b) >> 1)`：对任意字长 $W$ 的二补数有符号整数，精确满足 $a + b = 2(a \mathbin{\&} b) + (a \oplus b)$ 且算术右移 `(a ^ b) >> 1` 恒等于 $\lfloor (a \oplus b) / 2 \rfloor$，故和恒等于 $\lfloor (a + b) / 2 \rfloor \in [\text{MIN}, \text{MAX}]$，全程零溢出、满足交换律与 32/64 位可移植性。
4. **整数受检幂与底 2 对数（`checked_pow_{i64,u64}` / `ilog2_u64`）**：
   - `checked_pow_i64` / `checked_pow_u64` 采用二进制快速幂并在 `e = e / 2` 之后**仅当 `e > 0` 时才对底数平方**，精确覆盖命中 `i64.MIN` 的全部 6 种整数幂表示（指数为 63 的全部正因子 `1, 3, 7, 9, 21, 63`）且对 `|base| >= 2` 的任意合法结果，中间平方 $|b|^{2^m} \le \max(\text{result}, 2^{62}) \le \text{MAX}$ 绝不假溢出，同时大指数下对数步数收敛；
   - `ilog2_u64` 通过右移循环至 `v > 1` 结束，功能完全正确（最多 63 步）；*非阻塞优化备注*：后续若追求 $O(1)$ 常数时间，可用 `P-37` 内建 `63 - n.leading_zeros()` 替代循环（同样适用于 `next_power_of_two`）。
5. **2 的幂次（`is_power_of_two` / `next_power_of_two`）**：
   - `is_power_of_two` 短路判 `n > 0 && (n & (n - 1)) == 0`，避免 `n == isize.MIN` 时 `n - 1` 下溢；
   - `next_power_of_two` 令 `maxp = isize.MAX / 2 + 1`（64 位恒为 $2^{62}$，32 位恒为 $2^{30}$，无移位位宽依赖），`n <= 0` 返回 `1`、`n > maxp` 返回 `null`，循环倍增至多 62 次且 `p < n <= maxp` 保证 `p * 2 <= maxp` 永不溢出。

---

## 3. 独立外部留出探针（`H01`–`H07`）与运行期契约/故障边界核验（`F01`–`F11`）

外部留出探针位于 [`docs/tests/2026-12-08_std_pilot_math_int_acceptance_probes/`](./2026-12-08_std_pilot_math_int_acceptance_probes/)（均经 `jenny check --gc-policy=forbid --ai-json` 0 错误 0 警告前置校验，并经 `node tools/std_test.ts library/std/math/int --stage accepting --holdout <探针>` 实测全绿）：

| 探针编号 | 文件 | 覆盖维度与测试内容 | 实测结果 |
| :--- | :--- | :--- | :---: |
| **`H01`** | [`holdout_math_int.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) | 跨象限稠密网格（$-31..=31 \times -13..=13$，1,638 组）+ 周期平移不变性 `rem_euclid(a ± 2b, b) == rem_euclid(a, b)` + `i64.MIN`/`isize.MIN` 极端除数与被除数（含 `(MIN, MIN + 1)`） | ✅ PASS |
| **`H02`** | [`holdout_math_int.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) | GCD 交换律/结合律/分配律、扩展欧几里得 Bézout 线性组合验证、`gcd_u64 * lcm_u64 == a * b` 恒等式、连续斐波那契最坏步数对至 $F_{93}$、`lcm_u64` 互素与非互素紧贴 `u64.MAX` 边界（含 `u64.MAX/17` 与 `u64.MAX/257`、`u64.MAX/641` 与 `u64.MAX/65537` 先除后乘防中间假溢出） | ✅ PASS |
| **`H03`** | [`holdout_math_int.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) | `midpoint_{i64,isize}` 幂等性、对称性、单调性、无溢出精确下整验证 `(hi - m) - (m - lo) ∈ {0, 1}`，以及在 `[i64.MAX-64, i64.MAX]`、`[i64.MIN, i64.MIN+64]` 与全域 `[i64.MIN, i64.MAX]` 上的无溢出二分夹逼搜索收敛 | ✅ PASS |
| **`H04`** | [`holdout_math_int.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) | `checked_pow_i64` 命中 `i64.MIN` 的全部 6 种精确整数幂表示（`1/3/7/9/21/63` 次幂）及对称正溢出 `null`、四次方根临界（`55108^4` vs `55109^4`、`65535^4` vs `65536^4`）、指数律 $b^{e_1+e_2}=b^{e_1}\cdot b^{e_2}$、`ilog2_u64` 与 `checked_pow_u64(2, k)` 全 64 位联立一致性 | ✅ PASS |
| **`H05`** | [`holdout_math_int.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) | `abs_i64` vs `checked_abs_i64` 极值一致、`clamp_i64(x, lo, hi) == max_i64(lo, min_i64(x, hi))` 全端点恒等、`next_power_of_two` ↔ `is_power_of_two` ↔ `ilog2_u64` 联立不变量 | ✅ PASS |
| **`H06`** | [`holdout_math_int_qualified.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int_qualified.jni) | 仅 `import std.math.int` 经短模块限定路径 `int.*` 覆盖全部 19 个公开函数，并实测多段路径 `std.math.int.abs_i64(-19) == 19` 正常 | ✅ PASS |
| **`H07`** | [`holdout_math_int_qualified.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int_qualified.jni) | 局部绑定 `val min_i64`/`max_i64`/`clamp_i64`/`gcd_u64`/`next_power_of_two` 遮蔽成对同构探针（限定调用 `int.*` 与改名无冲突版严格等价） | ✅ PASS |

### 运行期前置契约违例与溢出故障边界核验（`/tmp` 隔离副本实测，`jenny check` 零诊断后经 `jenny run --strict-handles --json` 实跑）

| 探针编号 | 触发调用 | 期望故障 | 实测故障与位点 | 判定 |
| :---: | :--- | :---: | :--- | :---: |
| **`F01`** | `abs_i64(i64.MIN)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:34:3` | ✅ |
| **`F02`** | `clamp_i64(5, 10, 0)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:47:3` | ✅ |
| **`F03`** | `div_euclid_i64(7, 0)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:51:3` | ✅ |
| **`F04`** | `rem_euclid_i64(7, 0)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:54:3` | ✅ |
| **`F05`** | `div_euclid_isize(7, 0)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:58:3` | ✅ |
| **`F06`** | `rem_euclid_isize(7, 0)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:61:3` | ✅ |
| **`F07`** | `checked_pow_i64(2, -1)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:80:3` | ✅ |
| **`F08`** | `checked_pow_u64(2, -1)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:83:3` | ✅ |
| **`F09`** | `ilog2_u64(0)` | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION: requires 不成立 @library/std/math/int.jni:86:3` | ✅ |
| **`F10`** | `div_euclid_i64(i64.MIN, -1)` | `INTEGER_OVERFLOW` | `INTEGER_OVERFLOW: 9223372036854775808 超出 i64 @library/std/math/int.jn:40:12` | ✅ |
| **`F11`** | `div_euclid_isize(isize.MIN, -1)` | `INTEGER_OVERFLOW` | `INTEGER_OVERFLOW: 9223372036854775808 超出 isize @library/std/math/int.jn:70:12` | ✅ |

---

## 4. 撤回变异验证（在 `/tmp` 隔离副本执行，测完即删）

在 `/tmp` 副本中逐刀变异 `library/std/math/int.jn` 并运行 `node tools/std_test.ts library/std/math/int --stage accepting --holdout docs/tests/2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni`：

| 刀号 | 变异内容 | 蓝图测试结果 | 外部留出探针结果 | 判定 |
| :---: | :--- | :--- | :--- | :---: |
| **M1** | 撤回 `rem_euclid_i64` 入口 `if b == -1 { return 0 }` 守卫 | `18/19`（`INTEGER_OVERFLOW: i64 MIN % -1`） | `4/5`（`H01` 精准触发同故障） | ✅ 双重杀伤 |
| **M2** | 将 `midpoint_i64` 由下整位式改为向零截断 `(a / 2) + (b / 2)` | `17/19`（单行 `:137` 与测试块 `:346` 失败） | `4/5`（`H03` `:58` 精准失败） | ✅ 双重杀伤 |
| **M3** | 撤回 `checked_pow_i64` 快速幂尾轮 `if e > 0` 防多余平方守卫 | `18/19`（`:420` 精准失败） | `4/5`（`H04` `:252` 精准失败） | ✅ 双重杀伤 |
| **M4** | 将 `lcm_u64` 改为先乘后除（`a.checked_mul(b)` 再 `/ g`） | `18/19`（`:329` 精准失败） | `4/5`（`H02` `:195` 精准失败；首版 `H02` 漏检后已加固并复测锁死） | ✅ 双重杀伤 |
| **M5** | 将 `next_power_of_two` 上界 `isize.MAX / 2 + 1` 改为 `isize.MAX / 2` | `18/19`（`:525` 精准失败） | `4/5`（`H05` `:338` 精准失败） | ✅ 双重杀伤 |

---

## 5. `2×2` AI 编码消融实测、五向摩擦归因与 Pilot 准出实证小结

### 5.1 本单 `2×2` 实测数据与五向归因

> 注：本单首轮编码在合并 `c6348346` 之前触发了 2 项基线编译器/`jrt` 缺陷（`jrt` 标量 `BITS` 类型未对齐 `u32` 与蓝图单行断言 `=> null` 误判 `Result.err`），经 Q1=A 合入修复后续跑一次收口；下表为 `std_telemetry.ts` 汇总的跨两轮累计数字与拆分归因：

| 编码器 | 角色 / 模型 / 前缀档位 | Static@1 | Func@1 | Final | 自愈（编/盲） | 费用 | 诊断转移与五向归因 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `primary-claude-haiku-low` | primary / `claude` `haiku-low` / `full_skill` | ❌ | ❌ | ✅ | `1c / 1b` | `$0.0631` | `#1:CHECK_ERR(E0105_JN_PARSE_ERROR) -> #2:BLIND_FAIL(15/19) -> #3:BLIND_FAIL(15/19) -> [Q1=A 合入 c6348346] -> #1:PASS`；首轮 `#1` 属 **`MODEL_FLOOR`**（1 轮编译自愈收敛）；首轮 4 项 `BLIND_FAIL` 属 **`COMPILER_DEFECT`**（已在基线 `c6348346` 根治） |
| `claude-haiku-card` | shadow / `claude` `haiku-low` / `syntax_card` | ✅ | ❌ | ❌ | `0c / 0b` | `$0.0177` | `#1:PASS -> #1:REPORT_ISSUE(CONTEXT_GAP)`；实归因 **`SKILL_GAP`（[`AF4`](../ledger/ai_friction.md#af4)）** |
| `agy-flash-full` | shadow / `agy` `gemini-4-hydrogen-medium` / `full_skill` | ✅ | ❌ | ✅ | `0c / 0b` | `$0.0000` | `#1:PASS -> #1:PASS`（首轮静态通过但受 `c6348346` 前编译器缺陷影响致 `Func@1=❌`，修复后复跑零自愈一次通过，无新摩擦） |
| `agy-flash-card` | shadow / `agy` `gemini-4-hydrogen-medium` / `syntax_card` | ❌ | ❌ | ✅ | `2c / 0b` | `$0.0000` | `#1:CHECK_ERR(E0348_TYPE_NOT_PROVABLE) -> #2:CHECK_ERR(E0345_TYPE_MISMATCH) -> #3:PASS -> #1:PASS`；根因同为语法卡缺标量常量与方法签名（**`SKILL_GAP` [`AF4`](../ledger/ai_friction.md#af4)**），编译器诊断成功引导在 `K=3` 内收敛 |

### 5.2 `Orch-Std-4` Pilot 两单联合实证小结（对应 `Q1`～`Q4` 已拍板口径 + Wave 1A 准出评估）

> 口径说明：交接单引用的“[`2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §4.1 Pilot 五问 `Q1`～`Q5`”在现行 `v4` 计划中并无独立 §4.1 节；已拍板的 Pilot 四大观测口径定义于 [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §6（`Q1`～`Q4`），下表按 `Q1`～`Q4` 实证并增补第 5 项 **Wave 1A 量产准出综合研判**（记作“准出判断”）：

1. **`Q1`（仓外打包直喂 + `REPORT_ISSUE` 诚实缺口直报机制）**：**高度有效 ✅**。两单共精准拦截出 3 类高价值文档/知识缺口且无一例幻觉硬凑——`std.cmp` 中 `primary-claude-haiku-low` 揪出 `SKILL.md` §3.4 过时的 `jrt` 限制提示（[`AF2`](../ledger/ai_friction.md#af2)），`claude-haiku-card` 在两单中分别精准指出 31 行语法卡缺失 `Ordering`/协议 Trait（[`AF3`](../ledger/ai_friction.md#af3)）和缺失标量关联常量/`checked_*`/`unsigned_abs` 精确签名（[`AF4`](../ledger/ai_friction.md#af4)）。两单在 `full_skill` 下解除文档/编译器干扰后均实现零轮自愈一次通过。
2. **`Q2`（轻量 `std_test` 门禁替代全量 `regress`）**：**收益显著且守门扎实 ✅**。`std.cmp` 与 `std.math.int` 的预检全链路耗时均为 **6s**（`std_test_cmd` 约 `0.6s–1.3s`），远低于全量 `regress` 的 ~4 分钟；同时成功在真实业务蓝图上逼出了 `jrt` 标量 `BITS` 类型与蓝图单行断言 `=> null` 两项基线编译器缺陷（已在 `c6348346` 根治），验证了“边造标准库边压测编译器”的一石三鸟策略。
3. **`Q3`（揭盲黑盒续聊摘要格式）**：**防泄题达标，但首轮受基线编译器缺陷掩蔽了算法级黑盒自愈样本 ⚠️**。`std.math.int` 触发的 1 轮 `BlindHeal` 源于 `c6348346` 之前的编译器假故障（`断言 #2: fail` / `断言 #15, #17, #19: illtyped`），并非模型算法写错；修复基线后主/影编码器在二补数极值、快速幂尾轮与下整中点上均一次性通过全部 19 项隐藏测试。后续在 `Wave 1A` 进入 `std.slice`（排序/二分）与 `std.collections`（环形队列/Robin-Hood 哈希表）后可自然产出高价值算法级黑盒自愈与 DPO 负样本。
4. **`Q4`（`full_skill` vs `syntax_card` 2×2 消融梯度与模型对比）**：**梯度清晰可分辨 ✅**。
   - 对比 `agy-flash-full` vs `agy-flash-card`：在 `std.cmp` 两者均 `Pass@1=✅`，在依赖更多内建标量 API 的 `std.math.int` 上，`full_skill` 档静态首稿零错（`CompileHeal=0`），而 `syntax_card` 档因缺内建标量签名多花 2 轮编译自愈（`E0348 → E0345 → PASS`）；
   - 对比 `claude-haiku` vs `agy-flash`：`claude-haiku` 对契约与内建签名完整性更保守（缺文档优先 `REPORT_ISSUE` 零幻觉），费用低廉（两单累计主+影仅约 `$0.10`）；`agy-flash` 在两单 4 次运行中最终通过率 `4/4` 且能靠编译器 `fixRecipe` 自愈补齐文档缺口。
5. **Wave 1A 准出综合研判（对应“准出五问”收口）**：**流水线端到端能力已验证通过，建议完成 2 项小修后再规模化启动 Wave 1A**——① 清理 `SKILL.md` §3.4 L140 过时警告并补 `T.default()` 示例（关闭 [`AF2`](../ledger/ai_friction.md#af2)），以及决定是否按 [`AF3`](../ledger/ai_friction.md#af3)/[`AF4`](../ledger/ai_friction.md#af4) 精简补强 `jenny_syntax_card.md`；② 修复 `std_telemetry.ts` 在 `BLOCKED_HUMAN` 续跑（特别是合入基线编译器修复后重跑）时将前序无效运行与续跑新运行混算 `Pass@1`/`Heal` 的口径问题（见 §7 流程摩擦第 2 条）。

---

## 6. 需留意事项（告知）

1. **新登记 AI 编码摩擦台账 [`AF4`](../ledger/ai_friction.md#af4)**：`jenny_syntax_card.md` 缺整数关联常量（`MIN`/`MAX`/`BITS`）、`isize`/`usize` 及 `checked_*`/`unsigned_abs` 精确签名，导致 `claude-haiku-card` 触发 `CONTEXT_GAP` 且 `agy-flash-card` 需 2 轮编译自愈；建议 Pilot 收口后与 `AF2`/`AF3` 一并评估是否刷新知识包。
2. **本单顺带暴露并已于基线根治 2 项编译器/`jrt` 缺陷（`c6348346`）**：首轮编码闭环失败定位出 `jrt` 标量 `BITS` 类型与 `u32` 不一致及蓝图单行断言 `=> null` 误判 `Result.err`，已于 `develop` @ `c6348346` 根治并同步合入本分支，无需再新开缺陷台账。
3. **非阻塞质量与收口备注**：
   - `library/std/math/int.jn` 中 `ilog2_u64` 与 `next_power_of_two` 采用 $O(\log n)$ 循环（至多 63 / 62 步），数学完全正确；后续如追求 $O(1)$ 常数步数可改用内建 `leading_zeros()`；
   - `library/std/math/int.jn` 末尾无尾随 LF（不影响检查与运行）；
   - 按交接单「不做什么」与 `batch.json`（`auto_merge_develop: false`），未修改存量 `library/std/math/mod.{jni,jn}`、`library/std/mod.jni` 与 `library/std/CHECKLIST.md`，也未提前勾选 `docs/plan/todo.md` 整批 Pilot 待办项；本单验收通过后停在 `READY_TO_MERGE`，待负责人执行 `node tools/orchestrator.ts export-corpus B-20261208-orch-std-4-pilot` 审阅两单语料指标后再决定合入 `develop` 与启动 Wave 1A。

---

## 7. 流程摩擦

1. **交接单引用的“Pilot 五问（`Q1`～`Q5`）”与现行计划文档章节漂移**：[`docs/handoff/T-20261208-std-pilot-math-int.md`](../handoff/T-20261208-std-pilot-math-int.md)（及 `plan.md` 附 1）要求对照 `docs/plan/archive/2026-11-28_phase1_std_construction_plan.md` §4.1 的“Pilot 五问（`Q1`～`Q5`）”作实证小结，但现行 `v4` 计划并无 §4.1 亦无 `Q5` 定义，已拍板的 Pilot 四问 `Q1`～`Q4` 实位于 `docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md` §6；本报告已按 `Q1`～`Q4` 逐条对照并补齐第 5 项 Wave 1A 准出综合研判。
2. **`std_telemetry.ts` 与任务日志在 `BLOCKED_HUMAN` 续跑后的指标口径混算与自相矛盾**：本单在 Q1=A 合入基线编译器修复（`c6348346`）后续跑编码环后，`std_telemetry.ts` 直接将首轮受编译器缺陷污染的 `attempts.jsonl` 与续跑轮合并统计，导致 `agy-flash-full`（续跑首稿一次通过）仍显示 `Func@1=❌`、`primary-claude-haiku-low` 遥测显示 `Heal=1c/1b` 而同文任务日志 `docs/log/tasks/T-20261208-std-pilot-math-int.md` L57 却写“编译自愈轮次：0；揭盲自愈轮次：0”；建议后续为 `attempts.jsonl` 区分 `epoch` / 仅对当前有效轮次计算 `Pass@1` 或在汇总中显式区分首轮与续跑轮，验收报告已按两轮时间线拆分还原真实归因。
