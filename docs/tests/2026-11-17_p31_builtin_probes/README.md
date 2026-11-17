# P-31 现状实测探针与复现件（内建 Trait、运算符蓝图化与预解析 AST 单一真值源）

- **基线**：`S2.2` 分支 `459480b6`（2026-11-17）
- **关联提案**：[`docs/design/specs/proposal/builtin_traits_operators_and_preparsed_ast_proposal.md`](../../design/specs/proposal/builtin_traits_operators_and_preparsed_ast_proposal.md)（`P-31`）

## 目录结构

| 文件 / 目录 | 说明 |
| :--- | :--- |
| `cases/t01`～`t22`（共 23 个 `.jn`） | 覆盖现行内建类型的 `Default` / `Clone` / `Eq` / `Ord` / `Hash` 约束与方法调用、`Vec` / `String` / `char` / `bool` 非法二元算符健全性漏检、`SlotPut` 判等、`SlotBuf` 与 `str` 下标漂移、`Range<char>` 迭代约束等 23 个最小复现探针 |
| `run_probes.mjs` | 跨平台实测脚本：对 `cases/*.jn` 逐个运行 `jenny check` 与 `jenny run --fn main`，并对当前 `library/builtin/*.jni` 执行 `rd_parser`（`allowBuiltinAttr: true`）预解析 AST 节点数、序列化字节数与耗时测量 |
| `results_current.txt` | `run_probes.mjs` 在基线 `459480b6` 上的完整实测输出 |

## 复现命令

在仓库根目录执行：

```bash
node docs/tests/2026-11-17_p31_builtin_probes/run_probes.mjs
```
