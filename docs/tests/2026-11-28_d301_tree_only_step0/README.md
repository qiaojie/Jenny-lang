# `T-20261128-d301-tree-only-type-position` 第 0 步探针集

本目录存放 [`T-20261128-d301-tree-only-type-position`](../../log/tasks/T-20261128-d301-tree-only-type-position.md) 第 0 步（`STEP0_IMPL`）在基线 `abf6deaf` 与导出副本原型上对照实测的全部探针源文件（原型代码不提交，改动摘要见任务日志）。

## 探针清单与实测对照

| 文件 | 覆盖场景 | 运行模式 | 基线 `abf6deaf` 实测 | 原型实测 |
| :--- | :--- | :--- | :--- | :--- |
| [`m01_handle_positions.jn`](./m01_handle_positions.jn) | `handle` / `handle(own)` / `handle(own)?` × 字段/形参/返回/局部/类型实参/别名 | 默认 | 0 诊断 | 13 条 `E0335`（每处写出 1 条，别名仅报定义处） |
| [`m02_gc_positions.jn`](./m02_gc_positions.jn) | `gc` / `gc?` / `gc(weak)` × 字段/形参/返回/局部/类型实参/别名 | 默认 | 0 诊断 | 14 条 `E0335`（含 `gc(weak)` 同判） |
| [`m03_vnext_tls_and_thread_local.jn`](./m03_vnext_tls_and_thread_local.jn) | `@tls static` 上的 `handle`/`gc` 与 `ThreadLocal<handle/gc S>` 全位置 | `--allow-vnext` | 2 条 `E0713`（仅 `static` 第 1 列） | 4 条 `E0335` + 11 条 `E0713`（全部报在类型位） |
| [`m04_dedup_and_edges.jn`](./m04_dedup_and_edges.jn) | 同行标注+`new` 去重、无标注 `new`、泛型别名、`impl Self`、`[sizeof<gc G>()]u8`、载荷别名 | 默认 | 4 条 `E0335` | 7 条 `E0335`（每处逻辑违例精确 1 条，零双报） |
| [`m05_controls_legal.jn`](./m05_controls_legal.jn) | 非 `TreeOnly` 载荷、`gc dyn` / `gc fn`、用户遮蔽 `struct ThreadLocal<T>` | 默认 | 0 诊断 | 0 诊断 |
| [`m06_xmod_alias/src/main.jn`](./m06_xmod_alias/src/main.jn) | 跨模块非泛型别名 `pub type AG = gc G` 导入使用 | 默认 | 0 诊断 | 1 条 `E0335`（`3:9`） |
| [`r01_e0106_n63.jn`](./r01_e0106_n63.jn) | `E0106-N63` 改写方案（`mut r: borrow(mut) Holder`） | 默认 | 1 条 `E0106` | 1 条 `E0106`（0 `E0335`） |
| [`r02_e0227_n35.jn`](./r02_e0227_n35.jn) | `E0227-N35` 改写方案（`own g: borrow(mut) Hold` → `var r = own g`） | 默认 | 1 条 `E0227` | 1 条 `E0227`（0 `E0335`） |
| [`r03_e0227_n36.jn`](./r03_e0227_n36.jn) | `E0227-N36` 改写方案（同上加 `@safe`） | 默认 | `E0227` + `W0307` | `E0227` + `W0307`（0 `E0335`） |
| [`r04_e0227_n37.jn`](./r04_e0227_n37.jn) | `E0227-N37` 改写方案（`var w: W = W { r: own g }; w.r.slot = v[i]`） | 默认 | 1 条 `E0227` | 1 条 `E0227`（0 `E0335`） |
