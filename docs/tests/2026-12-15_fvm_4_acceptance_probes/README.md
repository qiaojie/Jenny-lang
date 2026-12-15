# FVM-4 独立验收留出探针（2026-12-15）

服务于 [`2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md`](../2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md)。全部是只读探针，不改编译器。待验 `9877d88b`（acc 分支起点 `27eccdeb`），merge-base `37f12f19`，Z3 5.4.1。

## 复现命令

在仓库根目录下运行（`c08` 用 32 位目标）：

```bash
cd compiler
P=../docs/tests/2026-12-15_fvm_4_acceptance_probes
for f in $P/*.jn $P/pair/pm.jn $P/x_pkg/src/main.jn $P/x_pkg/src/member.jn; do
  extra=""; case $f in *c08*) extra=--target-bits=32;; esac
  echo "$(basename $f): $(node src/jenny.ts verify $f --json $extra 2>/dev/null | node $P/summarize.cjs)"
done
```

`summarize.cjs` 每个函数打印 `函数名=状态[未证目标种类:状态]`。

## 探针清单与实测（待验 / 基线）

| 探针 | 维度 | 考什么 | 待验 `9877d88b` | 基线 `37f12f19` |
| :--- | :--- | :--- | :--- | :--- |
| `b02_ens_guard` | 本地 | `ensures` 中 `\|\|` / `else if` / `old()` 短路守卫：守住的证毕、守反的证伪 | `ens_or`/`ens_elseif`/`ens_old` 证毕；`ens_or_bad` `spec_wf` 证伪 | `ens_or_bad` 证毕（漏报） |
| `b03_match_spec` | 本地 | `match` 臂（含守卫）与 `??` 回退臂的 `wf` 前件 | `m_bad`/`coalesce_bad` `spec_wf` 证伪；`m_ok`/`coalesce_ok` 证毕 | `coalesce_bad` 证毕（漏报） |
| `b04_branch_wf_negative` | 本地 | `if` 的 else 分支、`??` 回退臂、`match` 臂体中的除零，结论只能由 `spec_wf` 证伪（本体是 `x == x` 恒真） | 三个函数都是 `spec_wf` 证伪 | 三个都证毕（漏报） |
| `b05_struct_inv_div` | 本地 | `panic_free` 档构造 `invariant 100 / self.d >= 0` | `make_bad` `spec_wf` 证伪；`make_ok` 证毕 | `make_bad` 证毕 |
| `b06_req_order` | 本地 | 多条 `requires` 按声明序检查 | 先 `d > 0` 后除法证毕；顺序颠倒 `spec_wf` 证伪 | 都证毕 |
| `b07_shift_neg` | 本地 | `requires` 中移位越界、一元负 `-i64.MIN` | `sh`/`neg` `spec_wf` 证伪；`neg_ok` 证毕 | 都证毕 |
| `b09_builtin_spec` | 本地 | `requires` 中下标缺下界、区间切片越界 | `len_idx`/`slice_spec` `spec_wf` 证伪；`len_idx_ok` 证毕 | 都证毕 |
| `c01_inv_index_exit` | 本地 | 循环 `invariant s[i]` 在退出态越界；`decreases` 含 `s[0]` 只在进体时检查 | `idx_inv_bad` 证伪；`idx_inv_ok`、`dec_idx_exit_ok` 证毕 | `idx_inv_bad` 证毕 |
| `c02_int_wrap` | 本地 | `mathOnly` 表达式 `.as<i8>()` 截断，`Int` / `BitVec` 两档一致 | 两档 `== 44` 证毕、`== 45` 证伪 | 同 |
| `c03_gauss_two_modes` | 本地 | `2 * acc == i * (i + 1)` 两档 | `Int` 证毕；`BitVec` 归纳步 `unknown`（非线性，不算健全性问题）；假等式证伪 | 同 |
| `c04_u64_overshoot_nonterm` | 本地 | `u64` 度量 `n - i`：过冲退出证毕（`Fm2`）；`i != n` 步长 2 不停机必证伪 | `ok_overshoot` 证毕；`bad_neq` `decreases_nonneg` 证伪 | `ok_overshoot` 收尾非负误报 |
| `c05_fn_dec_div` | 本地 | 函数 `decreases 100 / n` 在 `n == 0` 时 | `rec_bad` `spec_wf` 证伪；`rec_ok` 证毕 | `rec_bad` 证伪（经 `decreases_nonneg`） |
| `c07_havoc_order` | 本地 | 多条 `invariant` 按序：`x >= 1` 在前时 `10 / x` 证毕；颠倒后 Havoc 点 `spec_wf` 证伪 | 如上 | `inv_bad` 证毕（漏报） |
| `c08_bits32` | 本地（`--target-bits=32`） | `usize` 度量 `n - i`（33 位 `math_int`）在 32 位下 sort 一致；`n * n` 不截断 | `sq32` 归纳步 `unknown`（非线性）、度量目标证毕；`sq32_false` 证伪 | 同 |
| `c11_nested_dec_bv` | 本地 | `BitVec` 档嵌套循环各带 `decreases`（`d0_i` 进外层 Havoc 集） | 证毕，无 sort 错误 | 同 |
| `c12_for_continue` | 本地 | `for` + `continue` + `Fm6` 隐式不变式 | 证毕 | 同 |
| `c13_min_div_neg1` | 本地 | `BitVec` 档 `mathOnly` 的 `i64.MIN / -1 = 2^63`（`/` 位宽须为 `w_L + 1`） | `> 0` 两档证毕；`< 0` 两档证伪 | `BitVec` 档结论颠倒（`< 0` 证毕） |
| `pair/pm` | 配对 `.jni`/`.jn` | `.jni` 契约：未证被调方 `requires a + b > 0` 调用点溢出（`RC3`）；已证被调方 `half` | `pair_bad` `spec_wf` 证伪；其余符合预期 | `pair_bad` 经 `callee_requires` 回绕证伪 |
| `x_pkg/src/main` | 模块限定 + 同名异源 | `util.need(...)` 与本地同名 `need` | 本地 `need` 证毕；`util.*` 调用全部 `unsupported`（找不到模块索引记录） | 同 |
| `x_pkg/src/member` | 成员导入 | `import xpkg.util.{need, lemma, half}` | 全部 `unsupported` | 同 |

跨模块调用（成员导入、模块限定）在基线与待验都失败关闭为 `FV_UNSUPPORTED_CONSTRUCT`（`vir_call.ts` 只索引本模块函数），属 Phase 1 既有能力边界，不是健全性问题，也不是本单引入。

## 撤回变异中用到的探针

- `b04_branch_wf_negative`：撤回 `if` else 分支 `wf`、`??` 回退臂 `wf`、`match` 臂体 `wf` 三刀时，对应函数由 `spec_wf` 证伪变为证毕；`E51`/`E52` 全绿（漏测）。
- `c13_min_div_neg1`：把 `inferMathBitWidth` 的 `/` 位宽由 `w_L + 1` 改为 `w_L` 后，`min_div_neg_false_bv` 变为证毕、`min_div_pos_bv` 变为证伪；`E51`/`E52` 全绿（漏测）。
