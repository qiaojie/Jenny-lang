# 检查器小项合单验收留出探针（`T-20261119-checker-minors`）

验收线 2026-11-19 写，实施前没有公开。报告见 [`../2026-11-19_checker_minors_acceptance.md`](../2026-11-19_checker_minors_acceptance.md)。

- `h205_*`：`D205`；`h200_*`：`D200`（其中 `h200_chain_move`、`h200_cond_move`、`h200_cond_mut`、`h200_mutborrow` 属于新登记的 `D207`）；`h204_*`：`D204`（`h204_compound` 属于 `D208`）；`h191_*`：`D191`；`h202`：`D202`；`x_*`：`D207` 的变体与对照。
- `d206fx/`：`D206` 的 `state_scan` 别名夹具，用法：写一个脚本，从 `compiler/tools/state_scan.ts` 导入 `scanState`，传入 `d206fx/src`；期望只报 `g4`、`g6`。

复现：在 `compiler/` 下 `node src/jenny.ts check <文件> --allow-vnext`；运行用 `node src/jenny.ts run <文件> --allow-vnext --fn <good|bad>`。

| 文件 | 起点 `cffb58a6` | 当前 `bf62277a` |
| :-- | :-- | :-- |
| `h191_bad_arg.jn` | E0339,E0346,E0345 | E0339,E0345 |
| `h191_chain.jn` | E0339,E0346 | E0339 |
| `h191_generic_trait.jn` | E0339,E0346 | E0339 |
| `h191_own_arg.jn` | E0339,E0346 | E0339 |
| `h191_ret_used.jn` | E0339 | E0339 |
| `h191_stmt.jn` | E0339,E0346 | E0339 |
| `h191_unknown_arg.jn` | E0347,E0339,E0346 | E0347,E0339 |
| `h200_chain_move.jn` | 零诊断 | 零诊断 |
| `h200_chain_own.jn` | E0211 | E0211 |
| `h200_chain_use.jn` | 零诊断 | 零诊断 |
| `h200_cond_move.jn` | 零诊断 | 零诊断 |
| `h200_cond_mut.jn` | 零诊断 | 零诊断 |
| `h200_field.jn` | E0211 | 零诊断 |
| `h200_mutborrow.jn` | 零诊断 | 零诊断 |
| `h200_ret.jn` | E0211 | 零诊断 |
| `h200_temp.jn` | 零诊断 | 零诊断 |
| `h200_uam.jn` | E0201 | E0201 |
| `h202.jn` | E0304,E0304,E0304 | E0304,E0304,E0304 |
| `h204_cmp.jn` | E0345,E0339 | E0345,E0339 |
| `h204_compound.jn` | E0339,E0345 | E0339,E0345 |
| `h204_deref_ok.jn` | 零诊断 | 零诊断 |
| `h204_heap_tuple.jn` | E0345,E0216,E0339 | E0216,E0339 |
| `h204_heap_vec.jn` | E0345,E0216,E0339 | E0216,E0339 |
| `h204_nested.jn` | E0345,E0339,E0345,E0339 | E0339 |
| `h204_noann.jn` | E0211,E0311,E0345,E0339,E0345 | E0311,E0339 |
| `h204_opt.jn` | E0345,E0339 | E0339 |
| `h204_strcat_ok.jn` | 零诊断 | 零诊断 |
| `h204_tparam.jn` | E0339 | E0339 |
| `h204_vecarg.jn` | E0345,E0339 | E0339 |
| `h205_bad_method.jn` | E0339 | E0339 |
| `h205_block.jn` | E0515,E0515 | 零诊断 |
| `h205_method.jn` | 零诊断 | 零诊断 |
| `h205_restore.jn` | E0515,E0515,E0515,E0515 | E0515,E0515 |
| `h205_two.jn` | E0515,E0515,E0515,E0515 | E0515,E0515 |
| `x_body.jn` | E0202 | E0202 |
| `x_cond_body.jn` | 零诊断 | 零诊断 |
| `x_match_guard.jn` | E0202 | E0202 |
| `x_mut_write.jn` | 零诊断 | 零诊断 |
