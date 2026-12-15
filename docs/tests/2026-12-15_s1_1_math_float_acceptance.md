# T-20261215-s1-1-math-float 独立验收报告（`std.math.float`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线，异构独立验收），2026-12-15
- **验收对象：** 提交 `ef8bd1d7`（分支 `orch/T-20261215-s1-1-math-float`；merge-base `96b0e25f`）；实现 `library/std/math/float.jn`（新建 181 行，编码器 `primary-agy-gemini-4-neon-high`，Static / Functional Pass@1 均 ❌，编译自愈 1 轮、揭盲自愈 0 轮）
- **基线副本：** `/tmp/jenny_orch_export_52VOhP`（只读，未改动；基线复现在另行复制的 `/tmp` 副本里做，测完已删除）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。冻结蓝图合格，没有不可满足的契约。8 个函数全部正确：
  - 6 个 `pub const fn` + 2 个 `pub fn` 与蓝图签名逐位一致；零分配、零 CJK、零 `assert`、零注释，没有循环；
  - `lerp` 用的是 C++ `std::lerp`（P0811）同款算法加 FMA，`midpoint_float` 与 Rust `f64::midpoint` 逐分支相同；
  - `expm1` / `ln_1p` 在 181 个高精度参考点上 jrt（64 / 32 位）与 C99 64 位的最大误差都是 **1 ulp**。

  留出探针 20 条在 jrt 64 / 32 位、C99 64 位（ASan + UBSan）全部通过；编译期探针 H08 显示 6 个 `const fn` 编译期与运行期逐位一致；21 刀撤回变异击杀 17 刀，存活 4 刀经分析都是等价变异。附注：
  - 给 `D483`、`D484`、`AF8` 追加了状态轨迹（均为基线既有，没有新领号）；
  - 32 位原生 C99 在本机跑不了（宿主 linux/arm64 缺 32 位头文件）。
- **主控事实复用：** FC-5 范围守卫（零越界）、配对 `jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles --json`（4/4）、`std_test_cmd`（accepting 3s）直接采用主控实测，未重跑。`probes_script` 为无。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --stat 96b0e25f ef8bd1d7 -- '*.jni' library/std/Tapestry.toml library/std/CHECKLIST.md library/std/mod.jni` | 空 | ✅ `library/std/math/float.jni`、`library/std/math/mod.jni`、`library/std/mod.jni`、`library/std/Tapestry.toml`、`CHECKLIST.md` 与仓内其他 `.jni` 均 0 字节改动 |
| 全部改动文件（6 个） | `library/std/math/float.jn`（新建）+ 交接单、任务日志、编排批次文件（issues、plan、runs） | ✅ 没有改 `compiler/`、`tools/`、`docs/design/specs/`；`diff -rq` 确认 `compiler/src`、`tools/` 与基线逐字节相同 |

**蓝图契约审阅：**8 个签名、`approx_eq` 的 `requires eps >= 0.0`、契约表与 4 个隐藏测试自洽，没有不可满足的契约或测试缺陷，不需要 `SPEC_RULING`。

交接单与蓝图有三处文字出入，以蓝图为准，实现也按蓝图写，都不影响验收：
- `signum(NaN)`：交接单写“返回 `x`”，蓝图写“returns `NaN`”。实现返回 `T.NAN`，与蓝图和 Rust `f64::signum` 一致。
- `approx_eq`：交接单写“任一为无穷大返回 `false`”，蓝图只写“`a == b` 返回 `true`，否则 `(a - b).abs() <= eps`”。两者只在 `eps == +inf` 时有分歧（如 `approx_eq(inf, 1.0, inf)`，按蓝图字面为 `true`，实现也返回 `true`）。有限 `eps` 下结果相同，探针没有锁 `eps == inf` 这一档。
- 交接单要求“`--c99-bits32 on`”，本机没有 32 位工具链，失败关闭，见 §3。

## 2. `float.jn` 代码审查

| 函数 | 审查结论 |
| :-- | :-- |
| `lerp` | ✅ 先判 NaN。异号（含零端点）走 `t.mul_add(b, (1 - t) * a)`：`t == 0` 得 `a`，`t == 1` 得 `b`，`MIN`/`MAX` 不会经过 `b - a`，不溢出。同号走 `t == 1 → b`，否则 `(b - a).mul_add(t, a)` 再按 `(t > 1) == (b > a)` 对 `b` 取 max / min。同号时 `b - a` 不会溢出。这就是 C++ P0811 的算法；两条分支在 `t` 上都单调（舍入单调） |
| `to_radians` / `to_degrees` | ✅ 30 位十进制常量 `pi/180`、`180/pi` 先转 `T` 再乘，`f32` 拿到的是正确舍入的单精度因子 |
| `signum` | ✅ NaN → `T.NAN`，否则 `1.copysign(x)`，`±0.0`、次正规数、无穷都对 |
| `midpoint_float` | ✅ 与 Rust `f64::midpoint` 逐分支相同（`LO = MIN_POSITIVE * 2`、`HI = MAX / 2`，四个分支）。`inf + -inf`、NaN 自然得 NaN |
| `approx_eq` | ✅ NaN → `false`，`a == b` → `true`（含同号无穷、`±0`），否则 `(a - b).abs() <= eps`。`a - b` 溢出成 `inf` 时与有限 `eps` 比较为 `false`，正确（真实差值也大于任何有限 `eps`）。`eps` 为 NaN 或负数时返回 `false`，属纵深防御：`requires` 已先行故障（H09） |
| `expm1` | ✅ `x == 0` 原样返回（保 `-0.0`）。`\|x\| <= 0.5` 用 17 阶泰勒多项式 FMA Horner，截断误差 `0.5^18/18!` 约 `1e-21`，远低于 1 ulp；其余用 `exp(x) - 1`，在 `\|x\| > 0.5` 时相消损失不到 2 位。`±inf`、NaN、大负数（得 `-1`）都对 |
| `ln_1p` | ✅ NaN / `x < -1` → NaN，`-1` → `-inf`，`+inf` → `+inf`；`\|x\| < EPSILON/4` 原样返回（保 `±0`、次正规数）。`\|x\| <= 0.25` 用 `s = x / (2 + x)` 的 `atanh` 级数（到 `s^21`）；其余用 `ln(1 + x)` 加 `1 + x` 舍入修正项（fdlibm / Kahan 写法） |

- 前 6 个是 `pub const fn`，后 2 个是 `pub fn`，与蓝图一致（M20 / M21 去掉 `const` 报 `E0114`）。
- 没有 `assert`、`unsafe`、`new`、堆类型，没有注释（R-Std-7 `mode=on` 0 命中），没有循环，也没有针对测试数据的硬编码。
- 修法性质：新建实现，全部是标准数值算法，属于**根本实现**，没有临时兼容。

## 3. `std_test` 正式验收（含留出探针）

命令：`node tools/std_test.ts library/std/math/float --stage accepting --c99 --c99-bits32 auto --c99-sanitize on --english-only on --holdout docs/tests/2026-12-15_s1_1_math_float_acceptance_probes/holdout_math_float.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（6838 ms，commit `ef8bd1d77`） |
| C1 静态 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 正确性 | blueprint 4/4，**holdout 20/20**（overfit_gap=0.000） |
| C3 安全 | leaks=0，violations=0，faults=0，minor=0，timeouts=0 |
| C4 反向依赖 | checked=2，passed=2 |
| C5 | steps=415，**allocs=0**（`max_allocs=0` 硬预算 PASS），perf_notes=[] |
| C6 C99 | 64 位 bp 4/4、ho 20/20、live=0，ASan + UBSan 启用；**32 位 skipped_no_toolchain**（宿主 linux/arm64） |
| R-Std-7 | PASS（mode=on，hits=0） |

- `--c99-bits32 on` 实测失败关闭（C6 `failed_no_toolchain`）；`jenny run --backend=c99 --target-bits=32` 编译运行时库时报 `'bits/wordsize.h' file not found`。
- 32 位 jrt 补充：`jenny run holdout_math_float.jni --target-bits=32 --strict-handles` 20/20，64 位 20/20，`--backend=c99` 20/20；蓝图 `jenny run library/std/math/float.jni --target-bits=32` 4/4；`jenny check library/std/math/float.jn --gc-policy=forbid --target-bits=32` 零诊断。

## 4. 留出探针

目录：[`2026-12-15_s1_1_math_float_acceptance_probes/`](./2026-12-15_s1_1_math_float_acceptance_probes/)。探针经公开门面 `import std.math.{…}` 导入（`std.math.float` 是 `vis = "pkg"`）。`expm1` / `ln_1p` 的参考值由 `gen_refs.py` 用 Python `decimal`（900 位有效数字）对精确二进制输入求值，按位模式写进探针，容差 2 ulp。

| ID | 覆盖 | 结果 |
| :-- | :-- | :-- |
| `H01a` | `lerp` 端点（`MIN↔MAX` 双向）、`lerp(MIN, MAX, 0.25)` 与 `lerp(-1e300, 1e300, 0.75)` 有限且准确、整数精确值、外推 `t = 2 / -1`、次正规数、NaN 传播；结构体字段别名（`s.lo = lerp(s.lo, s.hi, …)`） | ✅ |
| `H01b` | `lerp` 在 13 组区间（异号、同号、`MIN/MAX`、`MAX/2..MAX`、次正规数、`[1, 1 + 4ε]`）上 `t = k/N` 全程单调、不越出 `[min, max]`、端点精确 | ✅ |
| `H01c` | `t = 1 - j·2^-53`（`j = 0..63`）单调；`lerp(a, a, t) == a`（含 `MAX`、`MIN`、`0`） | ✅ |
| `H01d` | `f32`：`MIN/MAX` 中点为 0、端点、单调扫描、`lerp(a, a, t)` | ✅ |
| `H02` | `to_radians` / `to_degrees` 与 `std.math` 的 `PI`、`TAU`、`FRAC_PI_2`、`FRAC_PI_4`（及 `_F32`）相差不超过 2 ulp；`±0` 符号、`±inf`、NaN、`MAX`；`-720..720` 往返不超过 4 ulp | ✅ |
| `H03` | `signum` 对 `±0`、`±` 最小次正规数、`MIN_POSITIVE`、`MAX/MIN`、`±inf`、`-NaN`，`f64` / `f32` | ✅ |
| `H04a` | `midpoint_float`：`(MAX, 0)`、`(MAX, 1)`、`(MAX, MAX/2) == 0.75·MAX`、`(MAX, 最小次正规数)` 双向、`(MIN, -1)`、次正规数 `(1, 3) ulp → 2 ulp`、`MIN_POSITIVE`、`(-0, -0)` 保号、`±inf`、NaN | ✅ |
| `H04b` | 18×18 的 `f64` 网格与 12×12 的 `f32` 网格（含 `MAX`、`MIN`、`0.75·MAX`、`±0`、次正规数）：结果有限、在 `[min, max]` 内、满足交换律 | ✅ |
| `H05` | `approx_eq`：精确容差边界（`0.5` 通过、前一个浮点数不通过）、`±0`、同号无穷、`inf` 对 `MAX`、`MAX - MIN` 溢出、NaN、次正规数容差；网格上的对称性与 `eps = 0 ⇔ a == b`；`f32` | ✅ |
| `H06a` / `H06b` | `expm1` 参考表：`f64` 65 点（`±1e-300`、最小次正规数、`±1e-17..±709`、`-745`，含 `0.5` 两侧相邻浮点数）、`f32` 32 点 | ✅ 全部不超过 2 ulp |
| `H06c` | `expm1`：`±` 最小次正规数原样返回、`710` / `MAX` 得 `inf`、`-MAX` 得 `-1`、`f32` 的 `±0`、`±inf`、`89` 溢出、NaN、`±1e-6`、`-1e-12`、`1e-15` | ✅ |
| `H06d` | `expm1` 在 `±0.5` 分支阈值两侧步长 `1e-5` 单调（`f64` 与 `f32`），阈值前后相邻浮点数有序 | ✅ |
| `H06e` | 恒等式：`expm1(2x) = e(e+2)`、`expm1(-x) = -e/(1+e)`、`ln_1p(expm1(x)) = x`（相对误差 `2e-15`，401 点加几何序列） | ✅ |
| `H07a` / `H07b` | `ln_1p` 参考表：`f64` 52 点（`±1e-300..±0.9999999999999999`、`0.25` 两侧、`1..MAX`）、`f32` 32 点 | ✅ 全部不超过 2 ulp |
| `H07c` | `ln_1p`：`±` 最小次正规数、`-1 - ε`、`-inf`、`MIN` 得 NaN、`MAX`、`f32` 的 `-1`、`-1.0000001`、`±inf`、`±0`、NaN、`±1e-6`、`-1e-12`、`1e-15` | ✅ |
| `H07d` | `ln_1p` 在 `±0.25` 阈值两侧、`EPSILON/4` 附近（`k·1e-19`）、`-0.9999..-0.99` 单调，且在微小区间 `ln_1p(t) <= t` | ✅ |
| `H07e` | `expm1(ln_1p(x)) = x`（`-0.9..5`）、`ln_1p(a) + ln_1p(b) = ln_1p(a + b + ab)` | ✅ |
| `H07f` | `ln_1p` 在 `(0.25, 1)` 上 14 个 `1 + x` 会舍入的点（按 `gen_refs.py --h07f` 选出：去掉修正项时误差不小于 3 ulp），2 ulp | ✅ |
| `H08` | `ctfe_math_float.jn`：6 个函数放进 17 个顶层 `const`（`f64` / `f32`）、7 个内联 `const { … }`，以及一个本地 `const fn fold`，在编译期对 10×10 值网格 × 5 个 `t` 遍历全部函数并折叠结果位模式；逐位与运行期比较 | ✅ jrt 64 / 32 位 pass，C99 64 位 pass（`FOLD_CT = 908621030`） |
| `H09` | `fault_math_float.jn`：`approx_eq` 的 `eps = -1.0`、`eps = NaN`、`f32 eps = -0.5` 运行期违约；`eps = 0.0 / -0.0` 为不故障对照 | ✅ 3 个入口在 jrt、C99、C99 `--release` 都是 `CONTRACT_VIOLATION`（`requires`）；对照项通过 |
| `H10` | `ctfe_fault_math_float.jn`：同样的违约放进顶层 `const` | ✅ 2 条 `E0355`“编译期调用 `approx_eq` 违背前置契约 `requires`” |

- **数值精度实测：**单独的逐点测量程序（只在 `/tmp` 用过，已删除）对 181 个参考点算 ulp 距离：jrt 64 位最大 1 ulp（28 个点恰好差 1 ulp，其余 0），C99 64 位与 jrt 32 位也都不超过 1 ulp。探针容差取 2 ulp，给其他 libm 留余量。
- **H08 区分度已自证：**把 `FOLD_CT != fold_rt(17)` 改成 `==`，jrt 报 `INDEX_OUT_OF_BOUNDS: 下标 12`；把 `K_SIG_NZ != -1.0` 改成 `!= 1.0`，C99 报 `[jenny_rt FAULT] INDEX_OUT_OF_BOUNDS`。
- **探针绕开了基线既有的工具缺陷（`D483` 同路径新形态，见 §8）**，写法上有两处改写，源码里都有注释，覆盖面不变：
  1. `std_test` 留出静态检查不接受“浮点字面量直接作导入泛型 `<T: Float>` 函数实参”（`E0313 … 不能定型为 <opaque>`，连 `f64 { 1.0 }` 和显式类型实参也不行）。测试体因此改为调用具体宽度的包装函数（`lerp_64`、`expm1_32` 等，函数体直接调库函数）；泛型辅助函数 `lerp_sweep` / `lerp_const` 仍直接以 `T` 调库。
  2. `-PI` / `-TAU`（对导入常量取负）会让留出静态检查抛内部错误 `TyCoverageError`，改写为 `0.0 - PI`。

## 5. 编译期求值对等性

6 个 `const fn` 都完成了“顶层 `const` + 内联 `const { … }` + 本地 `const fn` 遍历”的逐位对等验证（H08），`f64` 与 `f32` 各一遍，覆盖 `MIN/MAX`、`±0`、次正规数、`±inf`、NaN。`ConstEval` 的 `mul_add` 用 `ieeeFma`（与 jrt 同一实现，注释写明与 C99 `fma` 0 ULP 一致），`as<T>` 把 `f64` 常量转 `f32` 的舍入在编译期和运行期一致。没有发现 `ConstEval` 能力缺口。`expm1` / `ln_1p` 不是 `const fn`，不在此列。

## 6. 撤回变异（`/tmp` 副本，逐刀恢复）

脚本：`run_mutations.py <worktree>`。流程：
1. 复制到 `/tmp/jenny_mathfloat_mut_*`，排除 `.git`、`node_modules` 与 `.jenny-cache`；
2. 逐刀改 `float.jn`，跑 `std_test --stage accepting --no-c99 --holdout holdout_math_float.jni`，再跑 H08；
3. 结束时删除临时目录。

21 刀全量一次用时 2 分 42 秒。M9 第一轮存活后补了 `H07f`，又单独复跑了 M9 / M12。

| 变异 | 内容 | C1 | blueprint | holdout | H08 | 结果 |
| :-- | :-- | :-: | :-: | :-: | :-- | :-- |
| M1 | `expm1` 退化为 `x.exp() - 1` | 0 | 3/4 | 14/19 | pass | ✅ 击杀 |
| M2 | `ln_1p` 退化为 `(1 + x).ln()` | 0 | 3/4 | 13/19 | pass | ✅ 击杀 |
| M3 | `lerp` 改回 `a + t·(b - a)`（`MIN/MAX` 溢出） | 0 | 3/4 | 16/19 | 故障 | ✅ 击杀 |
| M4 | `midpoint_float` 改回 `(a + b) / 2`（`MAX` 溢出） | 0 | 3/4 | 17/19 | 故障 | ✅ 击杀 |
| M5 | `signum` 用 `x < 0` 判号（`-0.0 → +1`） | 0 | 3/4 | 18/19 | 故障 | ✅ 击杀 |
| M6 | `approx_eq` 去掉 `a == b` 早返回（`inf == inf` 变 `false`） | 0 | 3/4 | 18/19 | 故障 | ✅ 击杀 |
| M7 | `approx_eq` 去掉 `a` / `b` 的 NaN 判断 | 0 | 4/4 | 19/19 | pass | ⚪ 等价（见下） |
| M8 | `expm1` 多项式截到 4 阶 | 0 | **4/4** | 15/19 | pass | ✅ 击杀（**只有留出探针能杀**） |
| M9 | `ln_1p` 去掉 `1 + x` 舍入修正项 | 0 | **4/4** | 19/20 | pass | ✅ 击杀（补 `H07f` 后；**只有留出探针能杀**） |
| M10 | `ln_1p` 微小阈值放宽到 `1e-4` | 0 | **4/4** | 16/19 | pass | ✅ 击杀（**只有留出探针能杀**） |
| M11 | `lerp` 去掉异号分支 | 0 | 3/4 | 16/19 | 故障 | ✅ 击杀 |
| M12 | `lerp` 去掉对 `b` 的单调夹取 | 0 | 4/4 | 20/20 | pass | ⚪ 契约范围内等价（见下） |
| M13 | `midpoint_float` 去掉两个次正规数分支 | 0 | 4/4 | 19/19 | pass | ⚪ 等价（见下） |
| M14 | `expm1` 去掉 `x == 0` 早返回（`-0.0` 失号） | 0 | 3/4 | 18/19 | pass | ✅ 击杀 |
| M15 | `ln_1p` 去掉 `x == -1 → -inf` | 0 | 3/4 | 18/19 | pass | ✅ 击杀 |
| M16 | `to_radians` 用 7 位 `pi/180` | 0 | 3/4 | 18/19 | pass | ✅ 击杀 |
| M17 | `to_degrees` 用 `57.2958` | 0 | 3/4 | 18/19 | pass | ✅ 击杀 |
| M18 | `expm1` 多项式区间放宽到 `\|x\| <= 2` | 0 | **4/4** | 16/19 | pass | ✅ 击杀（**只有留出探针能杀**） |
| M19 | `ln_1p` 去掉 `x < -1 → NaN` 判断 | 0 | 4/4 | 19/19 | pass | ⚪ 等价（见下） |
| M20 | `lerp` 去掉 `const` | 1（`E0114`） | — | — | `E0114` | ✅ 击杀 |
| M21 | `midpoint_float` 去掉 `const` | 1（`E0114`） | — | — | `E0114` | ✅ 击杀 |

- 非等价变异 17/17 击杀。交接单点名的 6 类全部覆盖：`expm1` 退化（M1）、`ln_1p` 退化（M2）、`lerp` 改回朴素式（M3）、`midpoint_float` 改回朴素式（M4）、`signum` 破坏 `-0.0`（M5）、`approx_eq` 漏判 `inf == inf`（M6）。
- **4 刀存活都是等价变异：**
  - **M7：**去掉 NaN 判断后，NaN 会走到 `a == b`（NaN 时为 `false`）和 `(a - b).abs() <= eps`（NaN 比较为 `false`），结果仍是 `false`。交接单说的“漏判 NaN”在这个写法下观察不到。
  - **M12：**用 Python `math.fma` 按同样算法模拟，`t ∈ [0, 1]`（一半样本取 `1 - k·2^-53`）的 20 万组同号随机区间里，有无夹取结果零差异。夹取只在外推 `t > 1` 时起作用，蓝图只要求 `[0, 1]` 单调。
  - **M13：**`|a| < 2·MIN_POSITIVE` 且 `|b| > MAX/2` 时，`a` 相对 `b/2` 小于半个 ulp，`a + b/2` 与 `a/2 + b/2` 舍入后相同。
  - **M19：**`x < -1` 时 `1 + x < 0`（或 `-inf`），`ln` 本来就得 NaN，且不会进入 `|x| <= 0.25` 分支。
- **蓝图测试覆盖面：**M8、M9、M10、M18 在蓝图测试下全部存活（蓝图只测了 `±1e-12`、`1.0` 等少数点），只有本单留出探针能杀。

## 7. 补丁普查与健全性

本单没有改 `compiler/` 或 `tools/`，补丁普查无增量；主控事实块没有单列 `patch_census` / `impact_scan` / `fuzz` 数字，本报告不补报。留出探针在 ASan + UBSan 下零告警，没有发现内存或类型健全性缺陷，`soundness_defects = 0`。§8 的工具缺陷都是失败关闭（误拒或进程崩溃），没有错误放行或错误结果。

## 8. 台账追加（均为基线既有，未新领号）

| 编号 | 追加内容 | 与本单关系 |
| :-- | :-- | :-- |
| [`D483`](../ledger/compiler.md#d483)（状态轨迹） | `checkHoldoutStatic` 同路径两个新形态：① 浮点字面量直接作导入泛型 `<T: Float>` 函数实参报 `E0313 … 不能定型为 <opaque>`；② `-PI`（对导入常量取负）抛内部错误 `TyCoverageError`，`std_test` 进程崩溃 | 留出探针初稿 C2 静态检查 119 条错误、随后进程崩溃；同一文件 `jenny check` 零诊断、`jenny run` 全过。与实现无关 |
| [`D484`](../ledger/compiler.md#d484)（状态轨迹） | `T: Float` 类型集同样复现：`x.exp() - (1.0).as<T>()`、`T.EPSILON * (0.25).as<T>()` 报 `E0345` | 编码器唯一一次编译失败的根因（`seq_001` 的 2 条 `E0345`） |
| [`AF8`](../ledger/ai_friction.md#af8)（状态轨迹） | 同根第二次复发 | 见 §9 |

最小复现：
- `D483` ①：探针 `import std.math.{approx_eq}` 后 `assert(approx_eq(1.0, 1.0, 0.0))`，`node tools/std_test.ts library/std/math/int --stage accepting --no-c99 --holdout <探针>`；
- `D483` ②：探针 `import std.math.{PI}` 后 `val x: f64 = -PI`，同一命令；
- `D484`：把编码器 `seq_001.jn` 放回 `library/std/math/float.jn` 后 `jenny check`，第 127、142 行各 1 条 `E0345`。

三处都在 merge-base `96b0e25f` 基线副本上 1:1 复现。`D483` 的两个形态用 `std.math.int` 作目标模块，不依赖本单的 `float.jn`。`D483` 现有关闭条件（留出静态检查与 `jenny check` 共用装包路径）同样覆盖这两个新形态，所以只追加状态轨迹，没有另立条目。

## 9. 五向 AI 编码摩擦归因

| 编码器 | Static@1 | Func@1 | 自愈 | 诊断转移 | 归因 |
| :-- | :-: | :-: | :-: | :-- | :-- |
| `primary-agy-gemini-4-neon-high` | ❌ | ❌ | 1 / 0 | `#1:CHECK_ERR(E0345_TYPE_MISMATCH) -> #2:PASS` | 首轮快照 `seq_001.jn` 只有 2 条 `E0345`，都是 `D484`：`x.exp() - (1.0).as<T>()`、`T.EPSILON * (0.25).as<T>()`。自愈轮 `seq_002.jn` 只把 `(k).as<T>()`、`T.MAX`、`T.EPSILON` 等先绑定到 `val` 再运算，算法一行没改；`seq_002` 与最终提交逐字节相同。这是编译器误拒加诊断文案误导，不是模型能力上限。归因 `COMPILER_DEFECT` / `DIAG_RECIPE_WEAK`，同根复发，追加到 `AF8` |

编码器是 Gemini 系，验收线是 Claude 系，本单异构双审成立。没有 `SKILL_GAP`、`SPEC_FRICTION` 或 `MODEL_FLOOR` 类摩擦。编码器没有 `report_issue`，SHR=0。

## 需留意事项（告知）

- **台账追加：**`D483`（`std_test` 留出静态检查两个新形态，其中一个是进程崩溃）、`D484`（`T: Float` 形态）、`AF8`（同根第二次复发）各追加一条状态轨迹，都是基线既有，没有新领号。
  - `D484` 已连续两单让 std_factory 编码器多花 1 轮自愈，建议提高排期，或先在 `SKILL.md` 泛型数值小节写“泛型体内先把 `(k).as<T>()` 绑定到 `val` 再运算”；
  - `D483` 修好前，浮点类留出探针要经具体宽度包装函数调用库函数，不要对导入常量直接取负。
- **32 位原生 C99 没跑：**宿主是 linux/arm64，C6 32 位为 `skipped_no_toolchain`，`--c99-bits32 on` 失败关闭。32 位只在 jrt 上验证（留出 20/20、蓝图 4/4、H08 pass、`check --target-bits=32` 零诊断）。按 `R-Std-6`，升 `Production` 前要在有 32 位工具链的宿主上复验。
- **蓝图测试覆盖面：**M8 / M9 / M10 / M18（`expm1` / `ln_1p` 精度类退化）在蓝图测试下全部存活，只有本单留出探针能杀。
- **等价变异：**M7 / M12 / M13 / M19 是等价变异（§6）。其中 M12 说明 `lerp` 的单调夹取只影响外推 `t > 1`，蓝图没有约定外推行为。
- **交接单与冻结蓝图的文字出入**（`signum(NaN)`、`approx_eq` 无穷口径、`eps == +inf`，见 §1）以蓝图为准，实现与蓝图一致，不影响验收。
- `docs/plan/todo.md` 里没有本单对应的待办行，本次没有勾选。

## 流程摩擦

- `std_test --holdout` 的留出静态检查（`checkHoldoutStatic`）不接受浮点字面量直接作导入泛型函数实参，对导入常量取负还会让工具进程崩溃，而同一探针 `jenny check` / `jenny run` 都通过。验收线只能把整份探针改成经具体宽度包装函数调用、把 `-PI` 改成 `0.0 - PI` 才跑得进 C2（缺陷本身已追加到 `D483`）。
