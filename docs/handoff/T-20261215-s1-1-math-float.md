# T-20261215-s1-1-math-float：批次 S1-1 第 3 单——`std.math.float`（`frozen_jni` 仅盲写 `.jn`）

- **来自 / 交给：** agy-design（起草，蓝图已冻结） → agy-code（`IMPLEMENTING` 新建盲写 `library/std/math/float.jn`） → claude-acceptance（`ACCEPTING` 独立留出探针、编译期 `const fn` 与 IEEE-754 数值稳定性验真、双后端双字长与 5 刀撤回变异验收）
- **分支和起点：** `origin/std/s1-1-cmp-math`（承接 `T-20261215-s1-1-math-int`，`fb4fb703` 已冻结 [`library/std/math/float.jni`](../../library/std/math/float.jni)）
- **工作位置：** 编排器独立 worktree（`orch/T-20261215-s1-1-math-float`，属批次 `B-20261215-s1-1`）
- **蓝图模式：** **`frozen`**（严禁修改任何 `.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 或其他标准库文件，仅允许新建/更新 `library/std/math/float.jn`！）
- **必读：**
  - 已冻结蓝图（只读契约）：[`library/std/math/float.jni`](../../library/std/math/float.jni)（`vis = "pkg"`，`max_allocs=0, tier=Frozen-Blueprint`）
  - 内建浮点方法与 `const fn` 列表：[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)（15 个代数 IEEE-754 `pub const fn` 含 `abs`/`copysign`/`mul_add`/`is_nan`/`is_infinite`/`is_finite`/`is_sign_positive`/`is_sign_negative`，以及超越函数 `exp`/`ln`）
  - 正式版七条红线：[`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）
  - Jenny 编码指南：[`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) 与 [`builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)
- **结构设计卡：** 不适用（`step0_required: false`，`workflow: "std_factory"` + `blueprint_mode: "frozen"`）。
- **落地的提案：** 无（标准库 Batch S1-1 实现单）。

---

## 要做什么

### 1. `IMPLEMENTING`（`frozen_jni` 新建盲写 `library/std/math/float.jn`）

严格按已冻结蓝图 [`library/std/math/float.jni`](../../library/std/math/float.jni) 实现 `module std.math.float` 全部 **8 个 `<T: Float>` 泛型浮点原语**（6 个 `pub const fn` + 2 个高精度 `pub fn`）：

1. **`pub const fn lerp<T: Float>(a: T, b: T, t: T) -> T`**：
   - 必须保证精确端点（`t == 0 -> a`、`t == 1 -> b`）且在大异号极值（如 `lerp(f64.MIN, f64.MAX, 0.5) == 0.0`、`lerp(f32 { -1.0e38 }, f32 { 1.0e38 }, f32 { 0.5 }) == 0.0`）时不因 `b - a` 中间溢出变成 `±inf`/`NaN`！
   - 推荐公式：在检查 `t == 0` / `t == 1` 或异号分支后，使用 `mul_add`（例如异号时用 `t.mul_add(b, (1 - t) * a)` 或 `a * (1 - t) + b * t` 的 FMA 稳定形式；同号时 `t.mul_add(b - a, a)`），同时保持完全 `const fn` 合法！
2. **`pub const fn to_radians<T: Float>(deg: T) -> T` & `pub const fn to_degrees<T: Float>(rad: T) -> T`**：
   - `deg * (PI / 180)` 与 `rad * (180 / PI)`（常量精度满足 `f64` `1e-14`/`1e-12` 与 `f32` `1e-5`/`1e-4`）。
3. **`pub const fn signum<T: Float>(x: T) -> T`**：
   - `x.is_nan()` 返回 `x`（NaN 传播）；否则返回 `(1.0).copysign(x)`（保证 `signum(+0.0) == +1.0` 且 `signum(-0.0) == -1.0`）。
4. **`pub const fn midpoint_float<T: Float>(a: T, b: T) -> T`**：
   - 避免 `a + b` 在 `f64.MAX` / `f32.MAX` 处溢出（例如先按幅值分流：若两数绝对值较大或同号大数则用 `a * 0.5 + b * 0.5`，否则 `(a + b) * 0.5` 防次正规数下溢损失），同时保留 IEEE-754 特殊值语义（`(+inf, -inf) -> NaN`、`NaN -> NaN`、`(+inf, +inf) -> +inf`）。
5. **`pub const fn approx_eq<T: Float>(a: T, b: T, eps: T) -> bool`**：
   - 若任一参数为 `NaN` 返回 `false`；若 `a == b`（涵盖 `+inf == +inf`、`-inf == -inf`、`+0.0 == -0.0`）直接返回 `true`；若任一为无穷大返回 `false`；否则 `(a - b).abs() <= eps`（防 `a - b` 异号大数溢出为 `inf`）。
6. **`pub fn expm1<T: Float>(x: T) -> T`**：
   - 高精度计算 $e^x - 1$，**严禁在 $|x|$ 很小时退化为直接 `x.exp() - 1`**（会因灾难性相消损失 12 位有效精度，通不过 `1e-12` 测试！）：
   - 保持 `expm1(+0.0) == +0.0`、`expm1(-0.0) == -0.0`、`expm1(-inf) == -1.0`、`expm1(+inf) == +inf`、`expm1(NaN) == NaN`；
   - 小 $|x|$ 区域（如 $|x| < 1e-4$ 或使用经典 `u = x.exp(); if u == 1 { x } else if u - 1 == -1 { -1 } else { (u - 1) * x / u.ln() }` + 极小值泰勒展开 $x + x^2/2 + x^3/6 + x^4/24$）确保 `f64` 在 `1e-12` 误差 $< 10^{-24}$、`f32` 在 `1e-6` 误差 $< 10^{-11}$！
7. **`pub fn ln_1p<T: Float>(x: T) -> T`**：
   - 高精度计算 $\ln(1 + x)$，**严禁在 $|x|$ 很小时直接算 `(1 + x).ln()`**：
   - 保持 `ln_1p(+0.0) == +0.0`、`ln_1p(-0.0) == -0.0`、`ln_1p(-1.0) == -inf`、`ln_1p(x < -1.0) == NaN`、`ln_1p(+inf) == +inf`、`ln_1p(NaN) == NaN`；
   - 小 $|x|$ 区域使用高阶泰勒展开 $x - x^2/2 + x^3/3 - x^4/4 + x^5/5$ 或标准无相消公式 `u = 1 + x; (u.ln()) * (x / (u - 1))` 确保 `f64` 在 `1e-12` 误差 $< 10^{-24}$、`f32` 在 `1e-6` 误差 $< 10^{-11}$！

**必须遵守的硬实现约束**：
- **前 6 个函数必须保留 `pub const fn`**，后 2 个为 `pub fn`；
- **零堆分配（`max_allocs = 0`）**、**`.jn` 生产代码禁止 `assert`**（`R05 §2.1`）、省略 `.jni` 已声明的 `requires`/`ensures`、**`R-Std-7` 全英文注释**（0 CJK）、零警告。

### 2. `ACCEPTING`（`claude-acceptance` 独立验收）

1. 核查 `.jni` / `Tapestry.toml` / `CHECKLIST.md` 为 **0 字节改动**，本单新产出的 `library/std/math/float.jn` 零 CJK、零 `assert`、零堆分配；
2. 编写独立外部 `--holdout` 留出探针（覆盖 `f64` 与 `f32` 两种宽度、`-0.0`/`+0.0`/`±inf`/`NaN`/次正规数边界、`lerp` 单调性与大异号无溢出、`expm1`/`ln_1p` 在 `1e-15`/`1e-12`/`-1e-12`/`1e-6`/`-1e-6` 处与数学真值的高精度误差），并**显式验证全部 6 个 `pub const fn` 的顶层 `const` 与内联 `const { ... }` 编译期求值对等性**（`jrt` + `C99` 64 位与 32 位）；执行 `node tools/std_test.ts library/std/math/float --stage accepting --c99 --c99-bits32 auto --english-only on --holdout <探针>`（支持 32 位主机务必跑 `--c99-bits32 on`）；
3. 在导出副本上执行 $\ge 5$ 刀关键语义撤回变异（如 `expm1` 退化为 `x.exp() - 1`、`ln_1p` 退化为 `(1 + x).ln()`、`lerp` 改回 `a + t * (b - a)` 暴露 `MIN/MAX` 溢出、`midpoint_float` 改回 `(a + b) * 0.5` 暴露 `MAX` 溢出、`signum` 破坏 `-0.0 -> -1.0`、`approx_eq` 漏判 `NaN` 或 `inf == inf`）验证 100% 被击杀；
4. 若发现冻结蓝图本身存在规范级缺陷，挂起 `SPEC_RULING` 交人工处理，严禁私改 `.jni`。

---

## 不做什么

- **严禁修改** `library/std/math/float.jni`、`library/std/math/mod.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 及其他任何标准库或编译器文件。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-12-15
- **目标模块：** `library/std/math/float`（`library/std/math/float.jn`）
- **实测指标：** primary-agy-gemini-4-neon-high(primary): Static@1=❌, Func@1=❌, Heal=1c/0b, SHR=0

## 验收结论

- **结论：** 已验收
- **验收方与时间：** `claude-acceptance`，2026-12-15；验收对象 `ef8bd1d7`（merge-base `96b0e25f`）；报告 [`2026-12-15_s1_1_math_float_acceptance.md`](../tests/2026-12-15_s1_1_math_float_acceptance.md)，探针目录 [`2026-12-15_s1_1_math_float_acceptance_probes/`](../tests/2026-12-15_s1_1_math_float_acceptance_probes/)
- **判定：** `PASS_WITH_NOTES`。冻结蓝图 0 字节改动、契约可满足；`float.jn` 8 个函数正确（`lerp` 为 C++ P0811 算法加 FMA，`midpoint_float` 与 Rust `f64::midpoint` 相同，`expm1` / `ln_1p` 在 181 个参考点上 jrt 与 C99 最大误差 1 ulp），零分配、零 CJK、零 `assert`。
- **实测：** `std_test --stage accepting --c99 --c99-sanitize on --english-only on --holdout` PASS（blueprint 4/4，holdout 20/20，C99 64 位 20/20 + ASan/UBSan，allocs=0）；jrt 32 位留出 20/20；H08 编译期对等（顶层 `const`、内联 `const { … }`、`const fn` 遍历）jrt 64 / 32 与 C99 64 均通过；21 刀撤回变异击杀 17 刀，存活 4 刀均为等价变异。
- **附注：** 32 位原生 C99 因宿主缺工具链未跑（升 `Production` 前须复验）；给 `D483`、`D484`、`AF8` 追加了状态轨迹（基线既有）；交接单与蓝图的文字出入（`signum(NaN)`、`approx_eq` 无穷口径）以蓝图为准。
