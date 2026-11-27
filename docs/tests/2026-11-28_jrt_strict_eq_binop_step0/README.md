# B2a（`T-20261127-jrt-strict-eq-binop`）第 0 步探针集（`HEAD` `2f71b4fc` / `origin/develop` `5d2a8a06`）

本目录存放第 0 步原型实测与控制流壳矩阵核查所用探针源文件（原型代码不入库；原型改动摘要与完整实测数字见任务日志 [`docs/log/tasks/T-20261127-jrt-strict-eq-binop.md`](../../log/tasks/T-20261127-jrt-strict-eq-binop.md)）。

## 文件清单

- [`edge_probes.jn`](./edge_probes.jn)：浮点字面量/整数字面量定型边界（一元负号、`-1 < 2.5`、`f32`/`f64` `.total_cmp(1)`、`<T: Numeric>` / `<T: Float>` / `<T: SF>` 类型集泛型体内 `x + 1`、`x == 1`、`x < 2`、`x.total_cmp(1)`、`[1, x]`、`if c { 1 } else { x }`、容器 `[1, 2.5]` / `(1, 2)`）。
- [`tup_default_eq.jn`](./tup_default_eq.jn)：`Default.default()` 构造的元组与元组字面量判等（`def<(i64, i64)>() == (0, 0)`），用于复现基线 `jrt.ts` `defaultOfType("tup")` 返回 `t: "()"` 与 `TupleExpr` `t: "[]"` 不一致的问题。
- [`run_sh_probe.ts`](./run_sh_probe.ts)：E28 `SH/` 控制流壳矩阵（80 格）+ 28 条 `??` / `catch` 对抗探针（含已定型变量右操作数、数组/元组容器、顶层/嵌套丢弃位），总计 108 格。

## 复现命令（仓库根）

```bash
# 1. 基线校验控制流壳 108 格探针（零不符）
node docs/tests/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts

# 2. 检查器校验边界与元组默认值探针
node compiler/src/jenny.ts check docs/tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn
node compiler/src/jenny.ts check docs/tests/2026-11-28_jrt_strict_eq_binop_step0/tup_default_eq.jn

# 3. 严格 jrt 原型（在 git archive 导出副本上按设计卡改动后运行）
node compiler/src/jenny.ts run docs/tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn --fn test_all
node compiler/src/jenny.ts run docs/tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn --fn test_more
```
