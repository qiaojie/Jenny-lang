# T-20261129-d324-check-scope 第 0 步探针集

对应设计卡：[T-20261129-d324-check-scope.md](../../log/tasks/T-20261129-d324-check-scope.md) §3。

| 目录 | 覆盖场景 |
| :--- | :--- |
| `c1_own/` | 配对 `.jn` 连续两次 `own s`（`H07` 同构，`E0201`） |
| `c2_pkg_sub/` | 同包跨模块依赖 `sub.jn` 连续两次 `own s`（`check` 零诊断，`run` 拒执行 `E0201`） |
| `c3_undecl/` | 配对 `.jn` 引用未声明名 `HashMap`（`E0347`） |
| `c4_parse/` | 配对 `.jn` 语法解析错误（`E0105`） |
| `c5_type/` | 配对 `.jn` 返回值类型错误（`E0345`） |
| `c6_xpkg/` | 跨包路径依赖 `dep/mod.jn` 所有权错误（`run` 拒执行 `E0201`） |
| `c7_dep_jni_err/` | 依赖模块配对 `.jni` 测试区类型错误（`run` 拒执行 `E0345`） |
| `c8_pos_pair/` | 正例配对单元 |
| `c9_pos_xmod/` | 正例跨模块 |
| `c10_subpkg_pkg_jni/` | 无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子包（验证 `pkgAnchor` 避免 `D326` 假 `E0514`） |
