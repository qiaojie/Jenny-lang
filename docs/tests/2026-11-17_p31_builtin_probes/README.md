# P-31 现状实测探针与复现件（内建 Trait、运算符蓝图化与预解析 AST 单一真值源）

- **基线**：`S2.2` 分支 `22fc9b6e`（`P31-v2` 分支起点，2026-11-17；在初始基线 `459480b6` 的 23 个探针基础上补齐 §5 第 6、7、18、24 行对应的 8 个探针，合计 31 个）
- **关联提案**：[`docs/design/archive/v0.2-working-specs/proposals/builtin_traits_operators_and_preparsed_ast_proposal.md`](../../design/archive/v0.2-working-specs/proposals/builtin_traits_operators_and_preparsed_ast_proposal.md)（`P-31 v2`）

## 目录结构

| 文件 / 目录 | 说明 |
| :--- | :--- |
| `cases/t01`～`t26`（共 31 个 `.jn`） | 覆盖现行内建类型的 `Default` / `Clone` / `Eq` / `Ord` / `Hash` 约束与方法调用（含 `Vec<SlotBuf<i64>>`、`String`/`str`/`Vec`/`i64?`、`f64` 标量比较与 `[2]f64` 判等）、`Vec` / `String` / `char` / `bool` 非法二元算符健全性漏检（台账 `D169`）、`SlotPut` 判等、`SlotBuf` 与 `str` 下标漂移、`Range<char>` 迭代约束，以及用户代码手写 `@builtin` 门禁（`E0112`）等 31 个最小复现探针 |
| `run_probes.mjs` | 跨平台实测脚本：对 `cases/*.jn` 逐个运行 `jenny check` 与 `jenny run --fn main`，并对当前 `library/builtin/*.jni` 执行 `rd_parser`（`allowBuiltinAttr: true`）测量预解析 AST 节点数、共享 `span` 生成文件 `builtins_ast.gen.ts` 精确字节数、独立子进程冷解析耗时（`N=11` 中位数，对应方案 `2C`）与同进程热态解析耗时（`N=21` 中位数） |
| `results_current.txt` | `run_probes.mjs` 在基线 `22fc9b6e` 上的完整实测输出 |

## 复现命令

在仓库根目录执行：

```bash
node docs/tests/2026-11-17_p31_builtin_probes/run_probes.mjs
```
