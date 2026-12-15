# FV 加固设计 v1 独立红队评审探针（2026-12-14）

服务于 [`fv_hardening_and_contract_audit_design.md`](../../design/tools/fv_hardening_and_contract_audit_design.md) 附录 A。全部为只读探针，不改编译器。基线：`develop @ 5986b05e1`，Z3 5.4.1。

## 复现命令

在仓库根目录下运行：

```bash
cd compiler
P=../docs/tests/2026-12-14_fv_hardening_review_probes
# 形式化验证探针
for f in $P/p*.jn; do echo "== $f"; node src/jenny.ts verify "$f" --json | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));for(const f of j.functions)console.log(f.name,f.encoding,f.status,f.goals.map(g=>g.kind+":"+g.status).join(","))'; done
# jrt / C99 运行期对照（run/ 下自带允许 IO 的 Tapestry.toml）
node src/jenny.ts run $P/run/p01r_f1_spin_forever_run.jn --fn main
node src/jenny.ts run $P/run/p02r_f2_spec_div_zero_run.jn --fn main
node src/jenny.ts run $P/run/p02r_f2_spec_div_zero_run.jn --fn main --backend=c99 --release
node src/jenny.ts run $P/run/p05r_f2_cross_mode_int_to_bv_run.jn --fn main
node src/jenny.ts run $P/run/p05r_f2_cross_mode_int_to_bv_run.jn --fn main --backend=c99 --release
node src/jenny.ts run $P/run/p06_loop_inv_erased_run.jn --fn main
```

组件 1A 实验补丁在导出副本上验证，不要应用到工作区：

```bash
EXP=$(mktemp -d) && git archive HEAD compiler library | tar -x -C "$EXP"
ln -s "$PWD/compiler/node_modules" "$EXP/compiler/node_modules"
patch -d "$EXP" -p1 < docs/tests/2026-12-14_fv_hardening_review_probes/exp_1a_loop_cut.patch
cd "$EXP/compiler" && node tests/fv/run_tests.ts
```

## 实测结果（2026-12-14）

| 探针 | 现行 `develop` | 1A 补丁 | 1A + 删收尾非负 |
| :--- | :--- | :--- | :--- |
| `p01_f1_spin_forever` | `verified`（F1 漏判） | `decreases_strict` 证伪 | 证伪 |
| `p08_f1_for_continue_ok` | `verified` | `verified` | `verified` |
| `p09_f1_short_circuit_ok` | `verified` | `verified` | `verified` |
| `p10_f1_short_circuit_nonterm` | `verified`（漏判） | 证伪 | 证伪 |
| `p11_f1_lex_nonterm` | `verified`（漏判） | 证伪 | 证伪 |
| `p12_latch_nonneg_overshoot` | 收尾 `decreases_nonneg` 误报（`n = 1`） | 同左 | `verified` |
| `p02_f2_spec_div_zero` | `verified` | — | — |
| `p03_f2_mode_flip` | Int 档 `verified` / BitVec 档 `falsified`（`x = MAX`） | — | — |
| `p04_f2_cross_mode_bv_to_int` | **`derive_false` 的 `ensures false` 证毕，TCB 0** | — | — |
| `p05_f2_cross_mode_int_to_bv` | BitVec 档调用方 `arith_overflow` 证毕 | — | — |
| `p07_f2_cross_mode_requires` | 两侧 `verified` | — | — |
| `p13_f4_contradictory_requires` | `verified` | — | — |
| `p14_f4_diverging_contracts` | `verified`（合法发散） | — | — |
| `tests/fv/run_tests.ts` | 单元 13/13，Z3 45/45 | 13/13，45/45 | 13/13，45/45 |

运行期对照：

- `p01r`：不设上限时 `jrt` 报 `timeout 超出计步预算 1000000`；现版本设 1000 次上限，只能经上限分支返回。
- `p02r`：`jrt` 与 C99 `--release` 都在 `ensures` 行报 `DIVIDE_BY_ZERO`。
- `p05r`：`jrt` 与 C99 `--release` 都在引理 `ensures` 行报 `INTEGER_OVERFLOW`。
- `p06`：循环 `invariant` 含除零，`jrt` 通过（循环 `invariant` 运行期擦除）。

## 定点复核重跑（2026-12-15，`origin/develop @ 2cbd564ff`，含 `FVM-3b`）

| 探针 | 结果 |
| :--- | :--- |
| `p01` / `p10` / `p11` | `decreases_strict` 证伪（F1 已修） |
| `p08` / `p09` | `verified` |
| `p12` | 收尾 `decreases_nonneg` 仍误报（`Fm2` 排 `FVM-4`） |
| `p02` / `p04` / `p05` / `p07` | 仍证毕（`D479` 排 `FVM-4`） |
| `p03` / `p13` / `p14` | 与 `5986b05e1` 相同 |
