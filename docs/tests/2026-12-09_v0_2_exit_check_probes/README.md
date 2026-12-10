# v0.2 出口核对留出探针

来源：[`T-20261209-v0-2-exit-check`](../../handoff/T-20261209-v0-2-exit-check.md)，报告 [`2026-12-09_v0_2_exit_check.md`](../2026-12-09_v0_2_exit_check.md) §2.2。

运行：`bash docs/tests/2026-12-09_v0_2_exit_check_probes/run_probes.sh <仓库或导出副本根目录>`。

## `__jn_mem_*` 包边界（`d0fbcd81` + `7defd11f` C99 守卫）

| 探针 | 维度 | 期望（待验 `bb6373c6`） | 基线 `22ad8856` |
| :-- | :-- | :-- | :-- |
| `H01_generic_user_fn.jn` | 1 本作用域：用户泛型同名 `fn __jn_mem_swap<T>(mut a, mut b) -> i64` 返回 99、不交换 | 零诊断；jrt `h01` pass；C99 `h01 => 134` | `E0345`（被原语劫持） |
| `H01b_user_replace_take.jn` | 1 本作用域：用户非泛型同名 `replace`/`take`（签名不同） | 零诊断；jrt pass；C99 `h01b => 312` | `E0106,E0348` |
| `H01c_bare_take.jn` | 1 单文件裸调 `__jn_mem_take` | `E0347` | 零诊断（越权放行） |
| `H02/` | 2 成员导入：`import case.util.{__jn_mem_take}` | 零诊断；jrt pass；C99 `h02 => 42` | `E0106,E0348` |
| `H02n_import_std_internal.jn` | 2 成员导入 std 内部名 `import std.mem.{__jn_mem_swap}` | `E0347` | `E0347` |
| `H03/` | 3 模块限定：`util.__jn_mem_swap(50, 8)` | 零诊断；jrt pass；C99 `h03 => 42` | 零诊断 |
| `H03n_qual_std_internal.jn` | 3 模块限定 std 内部名 `mem.__jn_mem_swap(...)` | `E0347` | `E0347` |
| `H04a_shadow_param.jn` / `H04b_renamed.jn` | 4 局部绑定 / 形参名为 `__jn_mem_*` 与改名版成对 | 两版结论一致：零诊断，jrt pass，C99 `=> 41` | 遮蔽版 `E0316`、改名版零诊断（不一致） |
| `H05/` | 5 配对 `.jni`/`.jn` 声明 `pub fn __jn_mem_replace` | 零诊断；jrt pass；C99 `h05 => 42` | 零诊断 |
| `H06/` | 清单名伪装 `name = "std"` 的本地包裸调 | 含 `E0347`（另有 `E0501`/`E0514` 保留名诊断） | — |
| `H07_std_mem_generic.jn` | 公开 `std.mem` 在用户泛型函数内转发 | 零诊断；jrt `h07` pass；C99 `h07 => 392` | — |

## `--target-bits=32` 全字面量下标（`7defd11f` `check.ts`）

| 探针 | 期望 32 位 | 期望 64 位 | 基线 32 位 |
| :-- | :-- | :-- | :-- |
| `B01_lit_index_ok.jn`（`a[0]`、`a[1 + 2]`、`a[0..2]`、`a[(1 + 1) * 1]`） | 零诊断 | 零诊断 | `E0345` |
| `B02_over32.jn`（`a[2147483648]`） | `E0313` | 零诊断 | `E0313,E0345` |
| `B02b_max32.jn`（`a[2147483647]`） | 零诊断 | 零诊断 | `E0345` |
| `B03_str.jn`（`a["x"]`） | `E0345` | `E0345` | `E0345` |
| `B04_float.jn`（`a[2.0]`） | `E0313,E0345` | `E0313,E0345` | 同 |
| `B05_var_i64.jn`（`val i: i64`；`a[i]`） | `E0345` | 零诊断 | `E0345` |
| `B06_var_isize.jn`（`val i: isize`） | 零诊断 | 零诊断 | 零诊断 |
| `B07_neg_lit.jn`（`a[0 - 0]`、`a[-1 + 2]`） | 零诊断 | 零诊断 | `E0345` |
| `B08_lit_suffix.jn`（`a[(1 + 2).as<i64>()]`） | `E0345` | 零诊断 | `E0345` |

说明：现行文法 `ImportDecl` 没有 `as` 重命名（模块别名 `import a.b as c` 也不在文法内），维度 2 只测成员导入。
