# `P06-2` 独立验收留出探针（claude-acceptance，2026-12-15）

- **任务**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`
- **报告**：[`../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md`](../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md)
- **一键复跑**：仓库根执行 `bash docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/run_probes.sh`
- 本机缺 32 位 C 头文件（`bits/wordsize.h`），C99 32 位档在本机无法编译；脚本 32 位档改跑 `jrt --target-bits=32`。

| 目录 | 内容 | 期望 |
| :--- | :--- | :--- |
| `pos/` | `h01`～`h10`：插值基本形态、`{{`/`}}`、`f32` 独立最短往返、`pub`-only `Debug` 全矩阵（隐藏字段 `, ..`、私有 `enum` `(..)`、自引用 `Node`、显式 `impl Debug` 优先）、`error` 的 `Display`/`Debug`、`FmtWrite` 自定义实现与 `write_char` 默认体、`FORMAT_ERROR_IN_MEMORY`、`StringBuf` 全 API 与 `--rt-audit=alloc`、控制流壳视图临时量 | `check` 零诊断；`jrt` / `jrt32` / C99 64 位（审计）退出码 0；名字含 `fault` / `bad` 的函数期望可恢复故障（退出码 1） |
| `neg/` | 词法（`lex_*`）、定型与逃逸（`ty_*`）、诊断（`dg_*`）、`StringBuf` 冻结（`sb_*`） | 诊断码见报告 §3 表；`lex_n9`（`const` 初值写 `f"abc"`）规范要求 `E0105`，现报 `E0344`（返工项 R2） |
| `sound/` | `s01`～`s03`：插值槽内对同一调用中已预约实参的宿主做 `mut` / `own` 操作 | **修复前**：`s01`、`s02` 零诊断放行并在 `jrt` 报 `EXCLUSIVE_VIOLATION` / `STALE_REF`（`s01` 在 C99 ASan 下报 heap-use-after-free）；**修复后**：须与同形无插值写法同判（`E0106`）。`s03` 为成对同构对照 |
| `cross/x1_import_qualified_pair` | 维度 2/3/5：成员导入、类型别名、模块限定路径、`.jni` 蓝图 + `.jn` `impl Display` 配对、跨模块 `pkg enum` 载荷遮蔽 | `check` 零诊断，`jrt` / C99 断言全过 |
| `cross/x2_user_jni_std_fmt_sink` | 用户包 `.jni` 蓝图写 `@std_fmt_sink` | `run` 被 `E0112` 拒绝（与既有 `@operator` 误用同口径：入口 `check` 不汇报被导入模块的声明级诊断） |
