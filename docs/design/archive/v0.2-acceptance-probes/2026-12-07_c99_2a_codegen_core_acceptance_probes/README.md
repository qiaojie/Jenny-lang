# C99-2a 独立验收留出探针（`T-20261207-c99-2a-codegen-core`）

报告：[`../2026-12-07_c99_2a_codegen_core_acceptance.md`](../2026-12-07_c99_2a_codegen_core_acceptance.md)

全部正例在 64 位 `jenny check` 零错误（`h03`、`h06` 各 3 条警告）；`local/h08_32bit_only.jn` 只在 `--target-bits=32` 下零诊断，64 位下 `p_alias_i32` 按 R02 §1.4 报 `E0345`（预期拒绝）。

## 复现

```bash
cd compiler
# 逐函数对拍：jrt（harness/jrt_vals.ts 直接取返回值）vs `jenny run --backend=c99 --fn <f> --rt-audit=alloc`
bash ../docs/tests/2026-12-07_c99_2a_codegen_core_acceptance_probes/harness/diff.sh "$PWD" "$PWD/../docs/tests/2026-12-07_c99_2a_codegen_core_acceptance_probes/local/h11_minlit.jn"
# 可追加 --sanitize=address,undefined 或 --target-bits=32
```

`diff.sh` 把中间产物写在 `/tmp/acc_c99/`，按 `p_*` 零参函数逐个跑 C99 原生二进制，
`live_allocs != 0`、消毒器报错、C 编译失败或代码生成失败关闭都会以 `??` / `SANITIZER` 行出现在差异里。

- `pkg/`：多包（`Tapestry.toml` + 依赖 `dep`），jrt 侧用 `node src/jenny.ts run pkg/app.jn --fn <f>`。
- `blueprint/`：`.jni` + `.jn` 配对，`node src/jenny.ts test blueprint/calc.jn --backend=js|c99`。

## 复核轮新增（2026-12-07，报告 [`../2026-12-07_c99_2a_codegen_core_acceptance_rework.md`](../2026-12-07_c99_2a_codegen_core_acceptance_rework.md)）

- `local/h13_rework.jn`：F1–F11 修法的邻近形态（泛型静态构造 `W.make`、不相交特化、`T.mk()`、括号负字面量、`-0.0`、循环 / 早退 / 故障中的 `own` 捕获闭包、混合可空元组、`Ordering` 穷尽匹配、循环内两次区间下标）。
- `local/h14_float_fmt.jn`：100 个 f64 / f32 位模式（种子 20261207 随机 + 次正规 / 极值 / NaN / ±inf / -0 等特例）的 `to_string`，返回 `hash * 100 + len`；建议用 `--all` 一次跑完。
- `local/h15_boolopt.jn`、`local/h16_bomain.jn`、`local/h17_niche.jn`：`bool?` 空位哨兵。对比 `--release`（clang -O2）与 `--sanitize=undefined`，可复现 R1。
- `local/h18_gm.jn`：泛型方法的两种实例化、关联常量。

`harness/diff.sh` 已改为按脚本所在目录定位 `jrt_vals.ts`（首轮写死了 `/tmp` 路径）。

## 第 2 轮复核新增（2026-12-07，报告 [`../2026-12-07_c99_2a_codegen_core_acceptance_rework2.md`](../2026-12-07_c99_2a_codegen_core_acceptance_rework2.md)）

- `local/h19_boolopt2.jn`：`bool?` 出现在形参 / 返回值、泛型 `T?`（T=bool）、枚举载荷（含 `some(true)` 嵌套模式）、结构体自动 `Eq`/`Hash`、与字面量 `== true`/`!= false` 比较、heap 结构体字段、闭包 `copy` 捕获、`Vec<bool?>` 下标赋值、元组哈希等位置。在默认档、`--release`、`--sanitize=address,undefined` 下运行（32 位下 `v[0]` 的 i64 下标会按规范报 E0345，只用于 64 位）。
