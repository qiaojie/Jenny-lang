# 任务日志：`T-20261215-s1-1-cmp-math-blueprints-freeze`

- **日期**：2026-12-15
- **执行 Agent**：`agy-design`
- **分支**：`std/s1-1-cmp-math`（基于 `develop @ 2b829d49a`，隔离冻结蓝图，待 `B-20261215-s1-1` 实现并验收后整批并入 `develop`，保持 `develop` `E50` 常绿）
- **任务来源**：用户交互共创拍板（[`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) Wave 2A / Batch S1-1）

## 1. 交付摘要

1. **冻结 `std.cmp`（[`library/std/cmp/mod.jni`](../../../library/std/cmp/mod.jni)）**：纯英文重写（`R-Std-7` 零 CJK，`max_allocs=0, tier=Frozen-Blueprint`），保留 `Reverse<T>`、`min`/`max`/`clamp`、`min_by`/`max_by`、`min_by_key`/`max_by_key`、`then_with`，将 `then_ordering` 升级为 `pub const fn`，并以栈闭包计数器测试锁定 `min_by_key`/`max_by_key` 单次键求值契约；删除旧中文原型 `cmp/mod.jn`。
2. **冻结 `std.math.int`（[`library/std/math/int.jni`](../../../library/std/math/int.jni)）**：`vis = "pkg"`，`max_allocs=0, tier=Frozen-Blueprint`，13 个全 `pub const fn` 泛型整数函数覆盖 `SignedInt`/`UnsignedInt`/`Int` 全 10 种整数（含 `gcd_signed -> T?` 对 `|T.MIN|` 溢出返回 `null`，无损路径直接调 `gcd(a.unsigned_abs(), b.unsigned_abs())`）；删除旧中文原型 `math/int.jn`。
3. **新增冻结 `std.math.float`（[`library/std/math/float.jni`](../../../library/std/math/float.jni)）**：`vis = "pkg"`，`max_allocs=0, tier=Frozen-Blueprint`，与 `library/builtin/scalars.jni` 零重复，仅提供 8 个 `<T: Float>` 增量能力（6 个 `pub const fn`：`lerp`/`to_radians`/`to_degrees`/`signum`/`midpoint_float`/`approx_eq` + 2 个高精度超越函数 `expm1`/`ln_1p`）。
4. **冻结 `std.math` 门面（[`library/std/math/mod.jni`](../../../library/std/math/mod.jni)）**：删除 4 个历史 `*_i64` 原型桩与旧 `math/mod.jn`；`pub import` 导出 `std.math.int`（13 个）与 `std.math.float`（8 个）；声明 22 个 `f64`/`f32` 数学常量与 4 组点调用扩展 Trait（`IntMathExt`、`SignedMathExt`、`UnsignedMathExt`、`FloatMathExt`）覆及全部内建数值标量。
5. **同步门面与清单**：[`library/std/mod.jni`](../../../library/std/mod.jni) 与 [`library/std/mod.jn`](../../../library/std/mod.jn) 接入 `std.slice` 与 `std.cmp`；[`library/std/Tapestry.toml`](../../../library/std/Tapestry.toml) 将 `std.math.int` 收敛为 `vis = "pkg"` 并注册 `std.math.float`（`vis = "pkg"`）；[`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md) 晋升 `std.slice` 为 `Production`，登记 `std.cmp`/`std.math`/`std.math.int`/`std.math.float` 为 `Frozen-Blueprint`。

## 2. 实测验证

- 64 位 `jenny check --gc-policy=forbid`（7 份 `.jni`：`cmp/mod`、`math/int`、`math/float`、`math/mod`、`mod`、`mem/mod`、`slice/mod`）：**7/7 零诊断通过**；
- 32 位 `jenny check --target-bits=32 --gc-policy=forbid`（同上 7 份 `.jni`）：**7/7 零诊断通过**；
- `R-Std-7` 零 CJK 扫描（本次改动/新增 8 份 `library/std/` 文件）：**0 命中**。
