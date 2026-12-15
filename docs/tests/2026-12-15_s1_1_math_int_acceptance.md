# T-20261215-s1-1-math-int 独立验收报告（`std.math.int`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线，异构独立验收），2026-12-15
- **验收对象：** 提交 `942720e7`（分支 `orch/T-20261215-s1-1-math-int`；merge-base `53dbae0b`）；实现 `library/std/math/int.jn`（新建 181 行，编码器 `primary-agy-gemini-4-neon-high`，Static / Functional Pass@1 均 ❌，编译自愈 1 轮、揭盲自愈 0 轮）
- **基线副本：** `/tmp/jenny_orch_export_mQfFlg`（只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。冻结蓝图合格，没有不可满足的契约。13 个 `pub const fn` 全部正确：
  - 零分配、零 CJK、零 `assert`；
  - `ilog2` / `next_power_of_two` / `next_power_of_two_signed` 是真 $O(1)$（`leading_zeros` 加移位，没有循环）；
  - 所有 `T.MIN` / `T.MAX` 边界都不会中间溢出。

  留出探针 34 条在 jrt（64 / 32 位）和 C99 64 位（ASan + UBSan）全部通过。编译期探针 H08 显示 13 个函数编译期与运行期结果一致；故障探针 H09 / H10 符合契约；19 刀语义撤回变异全部击杀。附注有两类：
  - 新登记的 3 个编译器缺陷（`D484`～`D486`，均为基线既有）和 1 条摩擦（`AF8`）。其中 `D486` 让 `lcm(0, x)`、`next_power_of_two_signed(n <= 0)` 暂时不能在编译期求值；
  - 32 位原生 C99 在本机跑不了。
- **主控事实复用：** FC-5 范围守卫（零越界）、配对 `jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles --json`（3/3）、`std_test_cmd`（accepting 3s）直接采用主控实测，未重跑。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --name-only 53dbae0b 942720e7` 中匹配 `\.jni$`、`CHECKLIST`、`Tapestry` 的文件 | 空 | ✅ `library/std/math/int.jni`、`library/std/math/mod.jni`、`library/std/Tapestry.toml` 与仓内其他 `.jni` / `CHECKLIST.md` 均 0 字节改动 |
| 全部改动文件（6 个） | `library/std/math/int.jn`（新建）+ 交接单、任务日志、编排批次文件（issues、plan、runs） | ✅ 没有改 `compiler/`、`tools/`、`docs/design/specs/` |

**蓝图契约审阅：**13 个签名、`requires` / `ensures`、复杂度表与 3 个隐藏测试自洽，没有不可满足的契约或测试缺陷，不需要 `SPEC_RULING`。

- 各 `ensures` 在全部合法输入上都可满足（留出探针 34 条在开启契约检查的 jrt 上全绿）。
- 编译期求值：`lcm` 与 `next_power_of_two_signed` 的 `ensures` 在部分输入上走到 `result == 0` / `result == 1`（可空结果与标量比较）。`R19 §3.2` 把可空 `T?` 列为可回填值，`const fn` 内也允许 `==`，所以这是编译器 `ConstEval` 的能力缺口（`D486`），不是蓝图缺陷，见 §5。
- 交接单与蓝图有文字出入，以蓝图为准，实现也按蓝图写：交接单用形参名 `lhs` / `rhs`、`x`、`value`，蓝图是 `a` / `b`、`n`、`v`。另外，交接单写“`--unchecked` 下也要故障”，现行工具链没有擦除 `requires` 的模式：`jenny run --unchecked` 只跳过 `check`，`--backend=c99 --release` 照样检查 `requires`。本单在 `/tmp` 副本里删掉 `requires` 做了模拟，见 §6 E1。

## 2. `int.jn` 代码审查

| 函数 | 审查结论 |
| :-- | :-- |
| `div_euclid` | ✅ 先截断除 `q = a / b`、`r = a % b`，`r < 0` 时按除数符号把 `q` 调 ±1。`q - 1`（`b >= 2`）与 `q + 1`（`b <= -2`）不会溢出；只有 `T.MIN / -1` 故障（`INTEGER_OVERFLOW`），与蓝图一致 |
| `rem_euclid` | ✅ 先特判 `b == -1` 返回 `0`，避开 `T.MIN % -1`。负余数在 `b > 0` 时加 `b`，在 `b < 0` 时减 `b`：因为 `b < r < 0`，`r - b ∈ (0, \|b\|)`，`b == T.MIN` 也不会去算 `-T.MIN` |
| `gcd` | ✅ 迭代欧几里得，`gcd(0, 0) == 0`、`gcd(x, 0) == x`，没有溢出路径 |
| `gcd_signed` | ✅ 两个操作数都映射到负数域 `[T.MIN, 0]` 再做欧几里得：截断取模保持非正，`y == -1` 时直接返回 `1`，避开 `T.MIN % -1`。结束时 `x == T.MIN` 返回 `null`，否则返回 `-x`。不对 `T.MIN` 取负 |
| `lcm` | ✅ 先判零，再 `(a / gcd(a, b)).checked_mul(b)`，先除后乘 |
| `midpoint` | ✅ `(a & b) + ((a ^ b) >> 1)`（`wrapping_shr`，有符号为算术右移，`R02 §1.3`），向负无穷取整，不会溢出 |
| `checked_pow` | ✅ 二进制快速幂。循环条件是 `e > 1`，最后一位留给循环外的 `acc.checked_mul(cur)`。每次平方后的 `cur` 都一定乘进结果，所以平方溢出等价于结果溢出，不会多余地平方误报溢出（`(-2)^63`、`(-2097152)^3` 精确等于 `i64.MIN`）。`exp == 0` 先返回 `1` |
| `ilog2` | ✅ $O(1)$：`T.BITS - 1 - n.leading_zeros()`。`n == 0` 时写 `zero / n` 无条件触发 `DIVIDE_BY_ZERO` |
| `is_power_of_two` / `is_power_of_two_signed` | ✅ $O(1)$ 位运算。有符号版先判 `n > 0` 再算 `n - 1`（`&&` 短路），`T.MIN` 返回 `false` 不溢出 |
| `next_power_of_two` | ✅ $O(1)$：`n <= 1` 返回 `1`；`lz = (n - 1).leading_zeros()`，`lz == 0` 返回 `null`，否则 `1 << (BITS - lz)` |
| `next_power_of_two_signed` | ✅ $O(1)$：`n <= 1` 返回 `1`；`lz < 2` 返回 `null`（结果会超过 `1 << (BITS - 2)`），在 32 / 64 位 `isize` 上都成立 |
| `clamp` | ✅ `lo > hi` 时写 `lo / (lo - lo)` 无条件故障，否则两次比较 |

- 全文 13 个 `pub const fn`，签名与形参名和蓝图逐位一致（M19 去掉 `const` 后报 `E0114`）。无 `assert`、`unsafe`、`new`、`heap`、`Vec`；全部注释为英文（R-Std-7 `mode=on` 0 命中）；没有针对测试数据的硬编码。
- `ilog2` / `clamp` 用“除以零”触发无条件故障，是 `R-Std-1` 允许的始终生效内建故障。写法偏隐晦，但每处都有英文注释说明，不算缺陷。
- 修法性质：本单是新建实现，全部是标准写法，属于**根本实现**，没有临时兼容。

## 3. `std_test` 正式验收（含留出探针）

命令：`node tools/std_test.ts library/std/math/int --stage accepting --c99 --c99-bits32 auto --c99-sanitize on --english-only on --holdout docs/tests/2026-12-15_s1_1_math_int_acceptance_probes/holdout_math_int.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（18698 ms，commit `942720e7a`） |
| C1 静态 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 正确性 | blueprint 3/3，**holdout 34/34**（overfit_gap=0.000） |
| C3 安全 | leaks=0，violations=0，faults=0，minor=0，timeouts=0 |
| C4 反向依赖 | checked=2，passed=2 |
| C5 | steps=978，**allocs=0**（`max_allocs=0` 硬预算 PASS），perf_notes=[] |
| C6 C99 | 64 位 bp 3/3、ho 34/34、live=0，ASan + UBSan 启用；**32 位 skipped_no_toolchain**（宿主 linux/arm64） |
| R-Std-7 | PASS（mode=on，hits=0） |

- `--c99-bits32 on` 实测失败关闭：“已指定 --c99-bits32 on，但当前宿主（linux/arm64）不具备 32 位原生 C 工具链”。
- 32 位 jrt 补充：`jenny run` 的计步预算是整个文件共用的 100 万步，而 `std_test` 是每条用例各 100 万步，所以把 34 条留出用例拆成单文件逐条跑。`--target-bits=32` 与 `--target-bits=64` 各 34/34。蓝图 `jenny run library/std/math/int.jni --target-bits=32` 3/3；`jenny check library/std/math/int.jn --gc-policy=forbid --target-bits=32` 与 64 位均零诊断。

## 4. 留出探针

目录：[`2026-12-15_s1_1_math_int_acceptance_probes/`](./2026-12-15_s1_1_math_int_acceptance_probes/)。探针经公开门面 `import std.math.{…}` 导入（`std.math.int` 是 `vis = "pkg"`，直接导入报 `E0504`），参考模型全部在 `i64` 中独立计算。

| ID | 覆盖 | 结果 |
| :-- | :-- | :-- |
| `H01a`～`H01d` | `div_euclid` / `rem_euclid` 全部 `i8` 有序对（65 280 对），按性质 `a == q·b + r`、`0 <= r < \|b\|` 校验；`(MIN, -1)` 只验 `rem == 0` | ✅ |
| `H01z` | `i8` / `i16` / `i32`（拓宽到 `i64` 精确校验）与 `i64` / `isize` / `i32`（回绕恒等 + 余数范围）各 12×12 的 MIN/MAX 网格；`i64` 精确边界 9 组（`MIN/-2`、`MIN+1/MIN`、`MAX/-1`、`MIN/MAX`、`-1/MIN` 等）；`i16` / `i32` 的 `rem_euclid(MIN, -1)`、`div_euclid(-7, MIN)` | ✅ |
| `H02a`～`H02h` | `gcd` / `lcm` 全部 `u8` 有序对，对照 `i64` 欧几里得参考；`lcm` 溢出时为 `null` | ✅ |
| `H02i`～`H02p` | `gcd_signed` 全部 `i8` 有序对，当且仅当 GCD 为 128 时返回 `null` | ✅ |
| `H02z` | 10 种整数类型：`gcd_signed(MIN, 0 / MIN)` 为 `null`，`(MIN, MAX)`、`(MIN, -1)` 为 1，`(MIN, MIN/2)` 为 `\|MIN/2\|`，`(MIN, 12)` 为 4，`(MIN+1, MIN+1)` 为 `MAX`；`gcd` / `lcm` 的 `MAX`、2 的幂、`null` 边界；斐波那契最坏情形 `F92` / `F91`；`lcm(2^32-1, 2^32+1) == u64.MAX` | ✅ |
| `H03a`～`H03d` | `midpoint` 全部 `i8` 与 `u8` 有序对，对照 `floor((a+b)/2)` | ✅ |
| `H03z` | 10 种整数类型的 MIN/MAX 对撞、`(MIN, -1)`、`(MAX, -1)`、`(0, MAX)`、`(1, MAX)` 与交换律 | ✅ |
| `H04a` | `checked_pow`：全部 `i8` / `u8` 底数 × 指数 0..10，对照带越界跟踪的参考幂 | ✅ |
| `H04z` | 10 种整数类型：`x^0 == 1`（含 `0`、`MIN`）、`0^u32.MAX`、`1^u32.MAX`、`(-1)^u32.MAX == -1`、`2^(BITS-2)`、`2^(BITS-1)`（无符号成功，有符号为 `null`）、`(-2)^(BITS-1) == MIN`；`(±3)^39`、`10^18` / `10^19`、`u32 65535^2`、`i32 (-1290)^3` 等末步精确值 | ✅ |
| `H05a` | `ilog2` / `is_power_of_two` / `next_power_of_two`：`u8` 穷举，`u16` 步长 97 加 `65000..65535` 连续段 | ✅ |
| `H05z` | 5 种无符号类型（含 `usize`）每个 `2^k` 及 `2^k ± 1`；`ilog2(MAX)`；`next_power_of_two(MAX / top+1)` 为 `null` | ✅ |
| `H06a` | `is_power_of_two_signed` / `next_power_of_two_signed`：`i8` 穷举，`i16` 步长 89 加 `16000..16500`、`32600..32767` 连续段 | ✅ |
| `H06z` | 5 种有符号类型：`MIN`、`0`、`-1`、`MAX`，每个 `2^k` 与 `-2^k`，最大有符号幂 `1 << (BITS-2)` 及其 ±1 | ✅ |
| `H07` | `clamp` 的 `i8` 取值 × 上下界网格，以及 10 种整数类型的退化区间与 MIN/MAX 上下界 | ✅ |
| `H08` | `ctfe_math_int.jn`：13 个函数放进 23 个顶层 `const`（含数组长度 `N_LEN` 与遍历结果 `FOLD_CT`）、定长数组长度 `[N_LEN]u8`、8 个内联 `const { … }`，以及一个本地 `const fn fold` 在编译期对 `-9..9` 网格遍历全部函数；结果与运行期一致（`FOLD_CT == fold_rt(17)`，C99 打印 14902095）。不一致时越界故障 | ✅ jrt 64 / 32 位 pass，C99 64 位返回 0 |
| `H09` | `fault_math_int.jn`：`ilog2(0)`（`u64` / `u8`）、`div_euclid(MIN, -1)`、`div_euclid(7, 0)`、`rem_euclid(-7, 0)`、`clamp(3, 5, 4)` 的运行期故障；`rem_euclid(MIN, -1)`、`ilog2(1)` 是不故障的对照 | ✅ 6 个入口在 jrt 与 C99（含 `--release`）都故障：`requires` 违例或 `INTEGER_OVERFLOW`；对照项通过 |
| `H10` | `ctfe_fault_math_int.jn`：上述 5 种故障放进顶层 `const` | ✅ 5 条 `E0355`（4 条“违背前置契约 `requires`”，1 条“整数溢出”） |
| `G1` / `G2` | `gap_ctfe_lcm_zero.jn`、`gap_ctfe_np2s_nonpos.jn`：编译期 `lcm(0, 5)`、`next_power_of_two_signed(-3)` | ⚠ 当前**预期** `E0355`（`D486`）。修好后改为正例 |

- H08 区分度已自证：把 `FOLD_CT != fold_rt(17)` 改成 `==` 后，jrt 报 `INDEX_OUT_OF_BOUNDS: 下标 10`，C99 报 `[jenny_rt FAULT] INDEX_OUT_OF_BOUNDS`；把 `K_POW` 的期望改成 `i64.MAX` 后报下标 5。
- 探针有三处为了绕开基线既有的工具缺陷而改写，都在探针源码里加了注释：
  1. 判空经显式类型实参的辅助函数 `isnull<T>(…)`，绕开 `D483` 的新形态；
  2. `p2_edges_unsigned` 先做边界检查、后进循环，绕开 `D485`；
  3. 泛型体内的 `(2).as<T>()` 先绑定到 `val` 再参与运算，绕开 `D484`。

  这三处只改写法，覆盖面不变。

## 5. 编译期求值对等性与 `D486`

- 13 个函数都完成了“顶层 `const` + 内联 `const { … }` + 本地 `const fn` 遍历”的对等验证（H08），结果与运行期逐一相同。
- 例外是以下两种输入：编译期调用会走到蓝图 `ensures` 里的“可空结果 == 标量”，`ConstEval` 不支持这种比较，报 `E0355`“二元运算 `==` 不支持该编译期常量操作数”：
  - `lcm` 任一操作数为 0（`ensures … || result == 0`）；
  - `next_power_of_two_signed` 的 `n <= 0`（`ensures n > 0 || result == 1`）。

  这两种输入在运行期都正常。H08 的遍历因此对 `lcm` 用 `ua + 1, ub + 1`，`next_power_of_two_signed` 只取 `a > 0`；缺口由 G1 / G2 锁定。
- 归因：本地最小程序（`const fn` 返回 `i64?` 后 `r == 0`）在基线同样报错。按 `R19 §3.2`，可空 `T?` 是可回填值，`const fn` 允许 `==`，所以是编译器缺口（`D486`），不是实现或蓝图缺陷。失败关闭为编译错误，不会折出错误值。

## 6. 撤回变异（`/tmp` 副本，逐刀恢复）

脚本：`run_mutations.py <worktree>`。流程：
1. 复制到 `/tmp/jenny_mathint_mut_*`，排除 `.git`、`node_modules` 与 `.jenny-cache`；
2. 逐刀改 `int.jn`，跑 `std_test --stage accepting --no-c99 --holdout holdout_math_int.jni`，再跑 H08；
3. 结束时删除临时目录。

20 刀加 2 个实验，共用时 6 分 33 秒。

| 变异 | 内容 | C1 | blueprint | holdout | H08 | 结果 |
| :-- | :-- | :-: | :-: | :-: | :-- | :-- |
| M1 | `rem_euclid` 去掉 `b == -1` 保护 | 0 | 2/3 | 32/34 | `E0355` | ✅ 击杀 |
| M2 | `div_euclid` 负除数象限调整反向 | 0 | 2/3 | 31/34 | 故障 | ✅ 击杀 |
| M3 | `rem_euclid` 负除数改算 `r + (0 - b)`（对 `T.MIN` 取负） | 0 | 2/3 | 31/34 | `E0355` | ✅ 击杀 |
| M4 | `midpoint` 改为向零取整（`/ 2` 代替算术右移） | 0 | 2/3 | 31/34 | 故障 | ✅ 击杀 |
| M5 | `midpoint` 改为先加后移（溢出加法） | 0 | 2/3 | 29/34 | `E0355` | ✅ 击杀 |
| M6 | `checked_pow` 末位后多余平方 | 0 | 2/3 | 32/34 | 故障 | ✅ 击杀 |
| M7 | `next_power_of_two` 差一（对 `n` 而非 `n - 1` 取 `leading_zeros`） | 0 | 2/3 | 32/34 | pass | ✅ 击杀 |
| M8 | `next_power_of_two` 永不返回 `null` | 0 | 2/3 | 32/34 | 故障 | ✅ 击杀 |
| M9 | `lcm` 先乘后除 | 0 | 2/3 | 25/34 | 故障 | ✅ 击杀 |
| M10 | `gcd_signed` 去掉 `\|T.MIN\|` → `null` | 0 | 2/3 | 31/34 | `E0355` | ✅ 击杀 |
| M11 | `gcd_signed` 去掉 `y == -1` 保护 | 0 | **3/3** | 30/34 | pass | ✅ 击杀（**只有留出探针能杀**） |
| M12 | `next_power_of_two_signed` 溢出阈值差一 | 0 | 2/3 | 32/34 | 故障 | ✅ 击杀 |
| M13 | `is_power_of_two_signed` 接受 0 | 0 | 2/3 | 32/34 | pass | ✅ 击杀 |
| M14 | `ilog2` 差一 | 0 | 2/3 | 32/34 | `E0345` + `E0355` | ✅ 击杀 |
| M15 | `clamp` 低于下界时返回 `v` | 0 | 2/3 | 33/34 | `E0355` | ✅ 击杀 |
| M16 | `div_euclid` 负除数不调整 | 0 | 2/3 | 31/34 | 故障 | ✅ 击杀 |
| M17 | `checked_pow` 去掉 `exp == 0` 早返回 | 0 | 2/3 | 32/34 | pass | ✅ 击杀 |
| M18 | `gcd` 取模操作数对调 | 0 | 2/3 | 25/34 | `E0355` | ✅ 击杀 |
| M19 | `midpoint` 去掉 `const` | 1（`E0114`） | — | — | `E0114` | ✅ 击杀 |
| M20 | `ilog2` 改写为移位循环（结果相同，$O(\log n)$） | 0 | 3/3 | 34/34 | pass | ⚠ **存活**（复杂度变异，见下） |

- 语义变异 19/19 击杀。交接单点名的 6 类全部覆盖：
  - `rem_euclid(T.MIN, -1)` 保护（M1）；
  - `div_euclid` 负除数象限（M2、M16）；
  - `midpoint` 向零取整与溢出加法（M4、M5）；
  - `checked_pow` 提前平方（M6）；
  - `next_power_of_two` 边界差一（M7、M8）；
  - `lcm` 先乘后除（M9）。
- **M20 存活：**“必须 $O(1)$、严禁循环”目前只能靠代码审查锁定。原因有两条：
  - 蓝图没有 `max_steps` 与规模探针，`std_test` 按模块名缺省探查的 `benchmarks/std_probes/math_int_scale.jni` 不存在（现有 `math_scale.jni` 对应门面 `std.math`）；
  - `std_test` C5 只对蓝图用例计预算。

  本单实现经审查确认没有循环（§2）。以后如果要机械化锁定，需要给蓝图补规模探针或步数预算。
- **E1（契约擦除模拟）：**在 `/tmp` 副本里删掉 `int.jni` 全部 `requires` 行、实现不变，H09 的 `ilog2(0)`（`u64` / `u8`）、`clamp(3, 5, 4)`、`div_euclid(7, 0)` 在 jrt 与 C99 都故障为 `DIVIDE_BY_ZERO`，`div_euclid(MIN, -1)` 为 `INTEGER_OVERFLOW`。说明实现里的无条件保护在擦除 `requires` 后仍然生效，满足 `R-Std-1` 与蓝图“`n == 0` 必须无条件故障”。
- **E2（对照）：**同时去掉 `ilog2` / `clamp` 的保护后，`ilog2(0)` 与 `clamp` 只靠 `ensures` 兜住（`CONTRACT_VIOLATION`）。`ensures` 同样可被擦除，所以 E1 里的保护是承重的。

## 7. 补丁普查与健全性

本单没有改 `compiler/` 或 `tools/`，补丁普查无增量；主控事实块没有单列 `patch_census` / `impact_scan` / `fuzz` 数字，本报告不补报。留出探针没有发现内存或类型健全性缺陷，`soundness_defects = 0`。新登记的三个编译器缺陷都是失败关闭（误拒、`unrunnable` 或编译期报错），没有错误放行或错误结果。

## 8. 新登记台账

| 编号 | 摘要 | 与本单关系 |
| :-- | :-- | :-- |
| [`D484`](../ledger/compiler.md#d484) | 泛型体内 `zero - (1).as<T>()` 这类字面量转换直接作算术操作数时，误报 `E0345`“操作数须为数值类型，实得 `T`”（`check.ts` `badLitOperand`） | 编码器唯一一次编译失败的根因（快照 `seq_001` → `seq_002` 只改这一行）；验收探针也踩中 |
| [`D485`](../ledger/compiler.md#d485) | jrt：类型集泛型调用的 `__map_*` 转发表发射在首个调用点的块内，块外再调用时 `unrunnable`（`gen.ts` `tsIndexArg`） | 探针初稿 `H05z` 在 jrt 上 `unrunnable`、C99 通过，造成 `std_test` C6 报“双端分叉”。实现无关 |
| [`D486`](../ledger/compiler.md#d486) | `ConstEval` 不支持非空 `T?` 与标量比较，`lcm(0, x)`、`next_power_of_two_signed(n <= 0)` 无法编译期求值 | 见 §5 |
| [`D483`](../ledger/compiler.md#d483)（追加状态轨迹） | `checkHoldoutStatic` 同一根因的新形态：直接 `f(…) == null` 报 `E0312`；把结果直接传给泛型辅助函数时报 `E0345` | 探针改为显式类型实参绕开 |
| [`AF8`](../ledger/ai_friction.md#af8) | 编码器因 `D484` 多花 1 轮编译自愈 | 五向归因 `COMPILER_DEFECT` / `DIAG_RECIPE_WEAK` |

最小复现：
- `D484`：`fn f<T: SignedInt>(x: T) -> T { return (2).as<T>() + x }`；
- `D485`：调用方 `fn pp_t<T: UnsignedInt>()` 在 `while` 体内调一次 `is_zero(zero)`，循环后再调一次，jrt 报 `__map_T_T is not defined`；把调用方形参改名 `U` 后报 `__map_U_T`；
- `D486`：`const fn` 内 `val r: i64? = 0` 后 `r == 0`。

三处都在 merge-base 基线副本上 1:1 复现。领号命令：`node tools/ledger_seq.ts alloc D 3` 与 `alloc AF 1`（`--task T-20261215-s1-1-math-int`）。

## 9. 五向 AI 编码摩擦归因

| 编码器 | Static@1 | Func@1 | 自愈 | 诊断转移 | 归因 |
| :-- | :-: | :-: | :-: | :-- | :-- |
| `primary-agy-gemini-4-neon-high` | ❌ | ❌ | 1 / 0 | `#1:CHECK_ERR(E0345_TYPE_MISMATCH) -> #2:PASS` | 首轮快照只有一处错误：`val neg_one: T = zero - (1).as<T>()`，算法全部写对。这是编译器误拒（`D484`）加诊断文案误导，不是模型能力上限。归因 `COMPILER_DEFECT` / `DIAG_RECIPE_WEAK`，登记 `AF8` |

编码器是 Gemini 系，验收线是 Claude 系，本单异构双审成立。没有 `SKILL_GAP`、`SPEC_FRICTION` 或 `MODEL_FLOOR` 类摩擦。编码器没有 `report_issue`，SHR=0。

## 需留意事项（告知）

- **新登记台账 `D484`、`D485`、`D486`、`AF8`，并给 `D483` 追加了状态轨迹**（均为 🟡 Minor、开放、基线既有，见 §8）。
  - `D484` 修好前，泛型整数代码请先把 `(k).as<T>()` 绑定到 `val` 再参与运算；
  - `D485` 修好前，在 jrt 上跑的泛型代码如果先在循环或分支里调用类型集泛型函数、之后又在块外调用，会 `unrunnable`，C99 不受影响；
  - `D486` 修好前，`lcm(0, x)` 与 `next_power_of_two_signed(n <= 0)` 不能放进 `const` / `const { … }`。
- **编译期求值覆盖面：**13 个函数的编译期对等已验证，只有 `D486` 涉及的两种输入除外，由缺口探针 `gap_ctfe_*.jn` 锁定。`D486` 修好后，这两个探针应改为正例。
- **$O(1)$ 复杂度没有机械门禁：**M20（`ilog2` 改为移位循环）在蓝图、留出探针和 C5 下全部存活。本单靠代码审查确认 `ilog2` / `next_power_of_two*` 无循环。以后要锁定，需要补规模探针（`benchmarks/std_probes/math_int_scale.jni`）或 `max_steps`。
- **32 位原生 C99 没跑：**宿主是 linux/arm64，C6 32 位为 `skipped_no_toolchain`，`--c99-bits32 on` 失败关闭。32 位只在 jrt 上验证（留出 34/34、蓝图 3/3、H08 pass、`check --target-bits=32` 零诊断）。按 `R-Std-6`，升 `Production` 前要在有 32 位工具链的宿主上复验。
- **蓝图测试覆盖面：**M11（`gcd_signed` 去掉 `y == -1` 保护，`gcd_signed(MIN, -1)` 会溢出故障）在蓝图测试下存活，只有本单留出探针能杀。
- **交接单与冻结蓝图的文字出入**（形参名、`--unchecked` 口径，见 §1）以蓝图为准，实现与蓝图一致，不影响验收。
- `docs/plan/todo.md` 里没有本单对应的待办行，本次没有勾选。

## 流程摩擦

- `std_test --holdout` 的留出静态检查（`checkHoldoutStatic`）和 `jenny check` / `jenny run` 结论不一致：直接 `f(…) == null` 报 `E0312`，把结果直接传给泛型函数报 `E0345`（`D483` 同根新形态），而且门禁输出不带行号。验收线只好写脚本复刻 `checkHoldoutStatic` 拿到行号，再把探针改为显式类型实参。
- `jenny run` 对整个 `.jni` 文件共用一份 100 万步计步预算，`std_test` 则每条用例各 100 万步。穷举类留出探针用 `jenny run` 跑 32 位 jrt 时，第二条之后的用例全部 `timeout`。验收线只好把探针拆成每条用例一个文件、逐个跑 `--target-bits=32`；`std_test` 本身没有 jrt 32 位选项。
