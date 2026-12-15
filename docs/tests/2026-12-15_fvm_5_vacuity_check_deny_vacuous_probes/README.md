# FVM-5 独立验收留出探针（`T-20261215-fvm-5-vacuity-check-deny-vacuous`）

- **报告**：[`2026-12-15_fvm_5_vacuity_check_deny_vacuous_acceptance.md`](../2026-12-15_fvm_5_vacuity_check_deny_vacuous_acceptance.md)
- **验收对象**：`210b73f01`（实现 `1c7edde12`），merge-base `2b829d49`
- **运行**：在仓库根目录执行（需要 Z3）：

```bash
P=docs/tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes
for f in $P/*.jn; do node $P/run.mjs compiler $f --deny-vacuous; done
node $P/run.mjs compiler $P/pkg/src --deny-vacuous
```

`run.mjs` 调 `jenny verify <target> --json`，每个函数打印一行：`st` 是验证状态，`vac` 是 `vacuityStatus`，`w` 是警告码（豁免原因写在 `[...]` 里，TCB 归因写在 `{tcb:...}` 里）。

| 文件 | 探针 | 期望（提交态实测一致） |
| :--- | :--- | :--- |
| `h01_h10_local.jn` | H01 `u8` 值域与 `requires` 矛盾；H02 两条 `requires` 互斥；H03 切片形参前缀；H04 `mut` 形参 `old` 快照前缀；H05 多返回、其中一条可达；H06 早退返回在发散循环前和循环体内、都不可达；H07 带 `invariant` 的循环在死分支里；H08 循环体内早退返回；H09 发散循环体内有不可达的早退返回；H10 `invariant` 蕴含 `!cond` | H01–H04 `FV_VACUOUS_REQUIRES`；H05、H08 `checked`；H06、H09 报非豁免 `FV_VACUOUS_NO_RETURN`（按 RC5 字面不豁免）；H07、H10 报 `FV_VACUOUS_LOOP_BODY`（不阻断）；`--deny-vacuous` 退出 1、阻断项 6 条 |
| `h11_h19_levels_bv_inline.jn` | H11 只有 `pub fn` 出口不变式；H12 出口不变式 + 永假 `requires`；H13 `panic_free` 档；H14 `full` 档；H15 有界内联的助手里有多个 `return`；H16 `@trusted` 语句（havoc）；H17 没有 `ensures`；H18 常量界 `while 0 < 0`；H19 `BitVec` 档 | H11、H15、H16、H18 `checked`；H12、H14、H19 `FV_VACUOUS_REQUIRES`；H13、H17 `skipped`；64 位和 32 位结果相同 |
| `h20_h22_struct_prefix.jn` | H20 `pub` 入口不变式加永假 `requires`；H21 入口不变式与 `requires` 互斥；H22 `mut self` + 切片 + `old` | H20、H21 `FV_VACUOUS_REQUIRES`；H22 `checked`（没有因前缀切分失败而变成 `inconclusive`） |
| `h23_h25_opt_requires.jn` | `requires` 里用 `??` / `if` 表达式 | H23 `checked`；H24 `FV_VACUOUS_REQUIRES`；H25 `spec_wf` 证伪后 `skipped` |
| `h26_never_callee.jn` | 在语句位置调用 `-> never` 被调方 | `die` 证毕且 `checked`；调用方干净地报 `FV_UNSUPPORTED_CONSTRUCT`（Q1=A 失败关闭），没有内部崩溃 |
| `pkg/`（维度 2/3/4/5） | 成员导入、模块限定调用 `@trusted ensures false` 被调方；本模块的 `calc` 与 `axioms.calc` 同名但来源不同；`.jni` 蓝图契约配 `.jn` 实现 | `axioms.calc`（`.jni` 契约）报 `FV_VACUOUS_REQUIRES`；本模块的 `calc` 为 `checked`，没有串到另一个模块；跨模块调用三处在基线和本单都失败关闭为 `unsupported`，登记为 [`D481`](../../ledger/compiler.md#d481) |
