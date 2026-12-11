# T-20261211-p41-and-fv-mvp-review 只读探针

评审附录：[`P-41` 附录 A / C](../../design/specs/proposal/user_formal_verification_proposal.md)、[`formal_verifier_mvp_design.md` 附录 A / C](../../design/tools/formal_verifier_mvp_design.md)（附录 C 为 2026-12-12 第二轮定点复核）。

运行：`bash run_probes.sh <仓库根>`（默认取本目录上溯三级）。每条只断言**现行编译器 / `jrt` 的实测行为**，不依赖 z3。`develop` @ `f1aef1080` 实测 **22/22 PASS**；2026-12-12 第二轮复核新增 `x18`、`x19` 后，`develop` @ `0422c8b2d` 与 `f1aef1080` 均 **24/24 PASS**。

函数名前缀：`p_` 期望通过，`n_` 期望报注释里写的故障；`chk(a, b)` 以 `requires a == b` 断言取值。

| 文件 | 命令 | 现行实测 | 用于附录 |
| :-- | :-: | :-- | :-- |
| `b1_binary_search_uncheck.jn` | check | `E0711` | P-41 A.1 B1 |
| `b2_loop_invariant_newline.jn` | check | `E0105` ×5 | P-41 A.1 B2 |
| `b3_verify_attr.jn` | check | `E0112` | P-41 A.1 B3 |
| `b4_bad_abs.jn` | check + run | check 零诊断；`bad_abs(100)` 报 `CONTRACT_VIOLATION`（ensures） | P-41 A.1 B4 |
| `x1_brace_on_own_line.jn` | check | `while cond` 换行 `{` 报 `E0105` | P-41 PM1 |
| `x2_decreases_as_ident_line_start.jn` | run | 行首 `decreases = …` 通过；导出副本把 `decreases` 加入 `LINE_START_CONTINUE` 后仍通过 | P-41 PM1 |
| `x3_trunc_div_rem.jn` | run | 有符号 `/` `%` 向零截断 6/6 | MVP A.1 |
| `x4_min_div_rem_neg1.jn` | run | `MIN / -1`、`MIN % -1` → `INTEGER_OVERFLOW`；除零 → `DIVIDE_BY_ZERO` | MVP A.1 |
| `x6_inclusive_range_at_max.jn` | run | `(MAX-2)..=MAX` 迭代 3 次正常退出 | MVP A.1 |
| `x7_shift.jn` | run | `1i8 << 7 == -128`；移位量 64 / -1 → `INTEGER_OVERFLOW` | MVP A.1 |
| `x8_labeled_continue.jn` | run | `continue :outer` 可运行 | MVP MM2 |
| `x9_narrowing_cast.jn` | run | `.as<u8>()` / `.as<i8>()` 低位截断 | MVP A.1 |
| `x10_slice_mut_write_through.jn` | run | 经 `slice_mut` 子视图写入后父切片 `10 / s[1]` 报 `DIVIDE_BY_ZERO` | MVP MB1 |
| `x11_private_fn_contract.jn` | run | `.jn` 私有函数 `requires` 在 Debug 生效 | P-41 PM2 / PM6 |
| `x12_continue_in_for_skips_increment.jn` | run | `i == 4` `continue` 后 `i == 5` 这一轮发生 | MVP MM1 |
| `x13_struct_invariant_private_method.jn` | run | `pub` 方法中途调私有方法，invariant 暂破、返回 -4，无故障 | MVP MB2 |
| `x14_overlapping_mut_views_as_args.jn` | check | 重叠子视图 / 两次 `as_mut_slice()` 作两实参 → `E0106` | MVP A.1 |
| `x15_default_mode_mut_slice_param_writes.jn` | run | 默认模式 `s: mut []i64` 形参的写对调用方可见 | MVP MB1 |
| `x16_pub_field_breaks_invariant.jn` | run | `pub` 字段外部写坏 invariant 后调 `pub fn` → `CONTRACT_VIOLATION`（invariant） | MVP MB2 / P-41 PM6 |
| `x17_same_line_two_stmts_no_semi.jn` | check | 同一行两条语句无 `;` 零诊断（既有偏差，台账 `D466`） | P-41 PMi5 |
| `x18_mut_and_readonly_same_root_args.jn` | check | 同一根的 `mut` 视图与只读视图同时作实参 → `E0106` | P-41 附录 C（PM4）/ MVP 附录 C（MB1） |
| `x19_slice_fault_classes.jn` | run | `slice(3, 2)`、`slice(5, 0)`（长度 4）→ `INDEX_OUT_OF_BOUNDS`；`slice(1, -1)` → `BAD_LENGTH` | MVP 附录 C MC1 |
| `tdiv_semantics_check.ts` | node | `jn_tdiv` / `jn_trem` 与截断语义 15,500 点 0 不一致 | MVP A.1 |

导出副本变异（不入库）：`git archive HEAD compiler library` 到 scratch，在 `compiler/src/frontend/lexer.ts` 的 `LINE_START_CONTINUE` 中加入 `"decreases"`，对 `x2` 跑 `check`，退出码 `0`。
