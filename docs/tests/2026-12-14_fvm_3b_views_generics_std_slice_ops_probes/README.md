# FVM-3b 留出探针与差分 / 变异脚本（`claude-acceptance`，2026-12-14）

验收报告：[`../2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md`](../2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md)

| 文件 | 用途 |
| :--- | :--- |
| `probes/H01`～`H32` | 视图别名 / 泛型 / 内建表 / F1 / F3 / 五维留出探针。每个探针头注释写期望：`// BITS: 64,32`、`// EXPECT <函数名> <verified\|falsified\|unsupported\|!verified> [goal=<目标种类>]` |
| `run_probes.ts` | 探针运行器：`node run_probes.ts <jenny.ts 路径> <probes 目录> [--only=H01,H02]` |
| `gen_p42.ts` / `check_p42.ts` | `P-42` 建模表差分：按 `R02 §1.3` 第 3/4 条独立用 BigInt 算期望值，生成 good（精确 `ensures`，须证毕）/ bad（取反，须证伪）函数对。生成物（每位宽 5032 个函数，约 1 MB）**不入库**，按需复现：`node gen_p42.ts 64 /tmp/p42_64.jn && node check_p42.ts <jenny.ts> /tmp/p42_64.jn 64`（32 位同理） |
| `mutate.py` | 撤回变异 V1～V9：`SRC_FV=<待验树>/compiler/src/fv/ MUT_FV=<临时副本>/compiler/src/fv/ python3 mutate.py <V1..V9\|none>`，只在 `/tmp` 临时副本上用 |

注：`H16`/`H17` 是带 `Tapestry.toml` 的多模块包（入口 `src/main.jn`），`H19` 是配对 `.jni`/`.jn`（入口 `vpair.jn`）。
