# P-28 显式解引用提案（`*expr`）现状实测探针包

本目录存档 [`P-28`（`explicit_deref_place_proposal.md`）](../../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) `v2` 引用的全部 `develop` 现状实测探针、一键复现脚本与实测输出日志（对应评审意见 `m2`）。

## 一键复现

在仓库根目录执行：

```powershell
node docs/tests/2026-11-13_explicit_deref_probes/run_probes.ts
```

脚本按文件名顺序对 `cases/*.jn` 依次运行 `node compiler/src/jenny.ts check`（对 `check` 零诊断且含 `fn main` 的用例继续运行 `node compiler/src/jenny.ts run --fn main`），并将退出码与完整诊断输出写入 [`results_current.txt`](./results_current.txt)。

## 用例索引

| 文件 | 核验断言 |
| :--- | :--- |
| [`cases/01_s1_own_heap_to_i64.jn`](./cases/01_s1_own_heap_to_i64.jn) | `S-1` ①：`val k: i64 = own p`（`p: heap Node`）`check` 0 诊断，`jrt` 报 `illtyped: box 不能定型为 i64` |
| [`cases/02_s1_return_heap_as_i64.jn`](./cases/02_s1_return_heap_as_i64.jn) | `S-1` ②：`fn() -> i64` 中 `return p`（`p: heap Node`）`check` 0 诊断，`jrt` 报 `illtyped` |
| [`cases/03_s1_own_heap_to_value.jn`](./cases/03_s1_own_heap_to_value.jn) | `S-1` ③：`val n1: Node = own p1` 与 `sink_node(own p2)` `check` 0 诊断静默通过，绕过 `E0216` |
| [`cases/04_s2_view_freeze_mut_self.jn`](./cases/04_s2_view_freeze_mut_self.jn) | `S-2` ①：被视图 `sv: str` 冻结的 `var p: heap Node` 调 `p.reset_s()` `check` 0 诊断，`jrt` 触发 `violation [UAF]` |
| [`cases/05a_s2_narrow_freeze_mut_self_leak.jn`](./cases/05a_s2_narrow_freeze_mut_self_leak.jn) | `S-2` ②：窄化期内 `mut p: heap? Node` 调 `p.set_x(6)` 现状 `check` 0 诊断漏过 |
| [`cases/05b_s2_narrow_freeze_field_e0202.jn`](./cases/05b_s2_narrow_freeze_field_e0202.jn) | 对照：同一窄化期内写字段 `p.x = 5` 与 `mut_inner(mut p.inner)` 均报 `E0202` |
| [`cases/06a_s3_readonly_param_and_val_mut_self_leak.jn`](./cases/06a_s3_readonly_param_and_val_mut_self_leak.jn) | `S-3`：只读形参 `p: heap Node` 与局部 `val q: heap Node` 调 `set_x` 现状 `check` 0 诊断漏过 |
| [`cases/06b_s3_readonly_field_write_e0106.jn`](./cases/06b_s3_readonly_field_write_e0106.jn) | 对照：同一只读形参 `p` 与局部 `val q` 写字段/传 `mut p.inner` 均报 `E0106` |
| [`cases/07a_subfields_penetrate_ok.jn`](./cases/07a_subfields_penetrate_ok.jn) | §1.2 正例对照：子字段 `p.inner` / `g.inner` 只读与 `mut` 传参 `check` 0 诊断 |
| [`cases/07b_top_level_deref_parse_err.jn`](./cases/07b_top_level_deref_parse_err.jn) | §1.2 现状缺口：`*p = ...` 与 `read_node(*p)` 均报 `E0105` |
| [`cases/08_implicit_deref_e0216_and_borrow_e0345.jn`](./cases/08_implicit_deref_e0216_and_borrow_e0345.jn) | 隐式传参 `read_node(p)` 报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`；`read_node(g)` 报 `E0345_TYPE_MISMATCH` |
| [`cases/09_borrow_guard_write_rules.jn`](./cases/09_borrow_guard_write_rules.jn) | 只读形参 `g: borrow(mut) Node` 上 `mut_inner(mut g.inner)` 与 `g.set_x(10)` 均报 `E0106` |
| [`cases/10_unique_move_copy_e0211_and_partial_move_e0214.jn`](./cases/10_unique_move_copy_e0211_and_partial_move_e0214.jn) | `UniqueMove` 字段隐式拷贝报 `E0211_IMPLICIT_MOVE_FORBIDDEN`；结构性子位置 `own s.b` 报 `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP` |
| [`cases/11a_nullable_heap_is_some_own_ok.jn`](./cases/11a_nullable_heap_is_some_own_ok.jn) | `heap? Node` 规范消费解包 `if p_opt is some(own q)` `check` 0 诊断 |
| [`cases/11b_nullable_heap_own_scrutinee_e0201.jn`](./cases/11b_nullable_heap_own_scrutinee_e0201.jn) | 误写 `if (own p_opt) is some(own q)` 报 `E0201_USE_AFTER_OWN` |
| [`cases/12a_heap_dyn_direct_pass_ok.jn`](./cases/12a_heap_dyn_direct_pass_ok.jn) | `heap dyn P` 直接传给 `dyn P` / `mut dyn P` 现状 `check` 0 诊断，`run` 返回 `42` |
| [`cases/12b_borrow_to_dyn_e0345.jn`](./cases/12b_borrow_to_dyn_e0345.jn) | `g: borrow Impl` 直接传给 `dyn P` 现状报 `E0345_TYPE_MISMATCH` |
| [`cases/13a_heap_fn_direct_call_ok.jn`](./cases/13a_heap_fn_direct_call_ok.jn) | `p: heap fn() -> i64` 直接调用 `p()` 现状 `check` 0 诊断 |
| [`cases/13b_heap_fn_arg_e0216.jn`](./cases/13b_heap_fn_arg_e0216.jn) | `p: heap fn() -> i64` 传给 `f: fn() -> i64` 形参现状报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` |
| [`cases/14a_operator_plus_heap_e0216.jn`](./cases/14a_operator_plus_heap_e0216.jn) | 自定义 `@operator("+")` 上 `a + b`（`a, b: heap Pt`）现状报 2 处 `E0216` |
| [`cases/14b_operator_plus_borrow_e0345.jn`](./cases/14b_operator_plus_borrow_e0345.jn) | 自定义 `@operator("+")` 上 `a + b`（`a, b: borrow Pt`）现状报 `E0345` |
