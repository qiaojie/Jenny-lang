# T-20261117-p26-field-visibility 第 0 步探针集

本目录存放 P-26 结构体字段可见性落地任务第 0 步在基线 `origin/develop`（`26794597`）上建立的干净探针夹具，供第 0 步现状重测、原型复核与实施/验收对照使用；历史证据目录 `docs/tests/2026-11-11_d61_field_visibility_probes/` 保持只读不改。

## 目录结构

- `fx/app/`：剥离旧夹具 `ps` / `pj` / `VE` 干扰后的干净多包夹具（`app` 依赖 `lib`，含同包异模块 `app.sib`、跨包模块 `lib.a`、门面重导出 `lib.inner` → `lib`，并补齐真实 `handle(own)` / `handle(own)?` 与 `ArenaStorable` 类型 `ArPlain`）。
- `rows_step0.txt`：50 条覆盖七类站点与全部宿主形态（直接值、`heap` + 别名、`borrow` / `borrow(mut)` guard、`@safe` 下 `arena` / `arena(mut)`、`handle(own)` / `arena(mut)` 位置调用 `get_mut()?`、可空链 `?.`、泛型、类型集、门面重导出、`val` / `match` 模式、真实 `handle(own)` 覆写与 `.take()`、`delegate` `--allow-vnext`）的探针行。
- `paired_cases/`：配对 `.jni` / `.jn` 重述 `struct` 的 5 组独立探针（`priv_to_pub`、`def_jn_only`、`def_mismatch`、`inv_mismatch`、`inv_ok_omit`）。
- `jni_priv_cases/`：`D77` ① 探针（`jni_priv_all8.jni` 覆盖全部 8 类顶层无修饰符声明：`fn`、`struct`、`enum`、`error`、`trait`、`type`、`const`、`static`）。
- `variant_vis_cases/`：FV-10 探针（`enum` 与 `error` 变体记录载荷带 `pub` / `pkg` 修饰符）。
