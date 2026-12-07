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
