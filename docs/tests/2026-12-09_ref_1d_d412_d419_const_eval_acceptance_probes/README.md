# Ref-1d（D412 / D419）独立验收留出探针（`T-20261209-ref-1d-d412-d419-const-eval`）

> 报告：[`2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md`](../2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md)。全部探针由 `claude-acceptance` 在实施完成后独立编写，实施方事先不可见。

## 复现方式

进入探针所在目录执行（多模块包目录用其中的 `case.jn`）：

```bash
node <仓库>/compiler/src/jenny.ts check case.jn                       # 检查
node <仓库>/compiler/src/jenny.ts run --fn main case.jn               # jrt 参考执行（assert 判定）
node <仓库>/compiler/src/jenny.ts run --backend=c99 --fn main case.jn # C99 原生，打印返回值
```

正例 `main` 内带 `assert`，三端（check / jrt / C99）都必须通过，C99 打印 `0`。

## 清单

| 目录 / 文件 | 维度 | 覆盖点 | 新树（`93af587e`） | 基线（merge-base `54821fb1`） |
| :-- | :-- | :-- | :-- | :-- |
| `d1_local/` | 本模块 | `impl` 常量引用本模块 `K` 与自身关联常量；`<<` / `\|` / `~` / `.as<u8>()` 截断；用于 `[N]u8` 长度、`Gn<N>` 常量实参、`sizeof` / `typeid` | 三端通过 | `check` 通过，但 `jrt` unrunnable（`sizeof` 目标无静态布局）、C99 `MONO_UNRESOLVED_CONST_ARG`——即 `D412` 三端漂移（`~(0).as<u8>()` 未截断） |
| `d2_member/` | 成员导入 | `import case.a.{K, Lim}` 后 `impl` 常量引用导入的 `K` 与 `Lim.A` | 三端通过 | 三端通过 |
| `d3_qual/` | 模块限定 | `impl` 常量引用 `a.K`、`a.Lim.A`、`(a.K << 2) - 1` | 三端通过 | `check` 报 `E0344` ×7（`D419` 根因：`impl` 常量初值未走 `walkExpr`） |
| `d4_samename/` | 同名异源 | `case.a.K = 3`、`case.b.K = 7`、根 `K = 5`，三处 `impl` 各引用本模块 `K`，根模块混合 `K + a.K + b.K` | 三端通过 | `check` 报 `E0344` ×11 |
| `d5_paired/` | `.jni` / `.jn` 配对 | 依赖包蓝图 `.jni` 声明 `K` 与 `impl Lim { const A = K * 3 }`，根包同名 `K` 并存，`lib.K + K` | 三端通过 | `check` 报 `E0344` / `E0340` ×6 |
| `obs/alias_multihop_host.jn` | 观察（本单连带变化） | 多跳别名宿主 `L2 → L1 → L` 上的关联常量 | 三端通过 | `check` 误拒 `E0344`（检查器只展开一跳别名） |
| `obs/generic_impl_const_sizeof.jn` | 观察（本单连带变化） | `impl<T> W<T> { const A: usize = alignof<T>() + 1 }` | `E0340` | `check` 抛内部错误 `TypeKeyCoverageError` |
| `obs/generic_impl_const_typeid.jn` | 观察（本单连带变化） | `impl<T> W<T> { const A: u64 = typeid<T>() }` | 零诊断，`jrt` / C99 运行通过 | `check` 抛内部错误 `TypeKeyCoverageError` |
| `defect/ice_cast_in_const_arg.jn` | 范围外缺陷 | `sizeof<Gn<((3).as<i64>())>>()` | `check` 抛 `TyCoverageError` | 同（1:1），已登记 [`D439`](../../ledger/compiler.md#d439) |
| `defect/ice_cast_in_array_len.jn` | 范围外缺陷 | `[((3).as<isize>())]u8` | `check` 抛 `TyCoverageError` | 同（1:1），已登记 [`D439`](../../ledger/compiler.md#d439) |
