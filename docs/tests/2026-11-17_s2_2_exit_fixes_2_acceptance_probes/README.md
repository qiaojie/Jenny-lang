# `T-20261117-s2-2-exit-fixes-2` 验收探针（claude-acceptance，2026-11-17）

跑法同 [`2026-11-17_s2_2_exit_fixes_acceptance_probes/`](../2026-11-17_s2_2_exit_fixes_acceptance_probes/README.md) 的 `vcheck.ts` / `vrun.ts`；结果见 `results.txt`。

- `r2/`、`r3/`：臂守卫与 `&&` 链邻格。`p_*` 应接受且返回值对（两个值的 `&&` 链、括号嵌套、`while` 链为真 / 为假、`T?`、`String` 载荷、守卫里只读方法）；`x_*` 应拒绝（同一值两次 `own`、守卫 / `&&` 右侧调 `own self` / `mut self` 方法、守卫里 `own s.f`、`own` 之后再 `catch` 原 `Result`）。
- `r3/x_or_noreturn`、`r4/x_or_right`、`r4/x_or_match_guard`、`r4/x_not`：`||` 两侧、守卫里的 `||`、`!` 下面的 `own` 绑定（`D159`），检查器接受，前三个 `jrt` 得 `READ_MOVED`。
- `r4/c23_pin.jn`：`if` 的 `&&` 链“整条为真才移出”的钉子——具名宿主的 guard 载荷在 `if` 之后应已释放，随后 `get_mut` 成功（`D160`）。撤回 `gen.ts` 的 ownOnly 移出后返回 `-2`，仓库测试不红。
