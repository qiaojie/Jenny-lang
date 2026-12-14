# S2.1b-4 完整验收：D48 探针（带 `std` 依赖）

验收线 `claude-acceptance`，2026-11-10，[验收报告](../2026-11-10_s2_1b_4_acceptance.md) §6、§7。每个目录是一个包单元（`Tapestry.toml` + `case.jn`），依赖仓库里的 `library/std`。

运行（`compiler/` 下）：`bash ../docs/tests/2026-11-10_s2_1b_4_d48_probes/run.sh "$PWD" "$PWD/../docs/tests/2026-11-10_s2_1b_4_d48_probes"`，逐条打印诊断码或 `ACCEPT`。

| ID | 写法 | 期望 | `c6a37d3` 实得 |
| :-- | :-- | :-- | :-- |
| e1 | `import std.io.{nope}` 后 `nope("x")` | 拒绝（`nope` 不在蓝图里） | 接受，无任何 skip 记录 |
| e2 | `import std.nope`（`std` 里没有这个模块）后 `nope.g("x")` | 拒绝 | 接受，`E0339/external` |
| e3 | 模式里 `io.IoError.Nope` | 拒绝，报未知变体 | 拒绝，只报 `E0337`（码不符） |
| e4 | `io.IoError.nope()` | 拒绝 | 接受，`E0345`、`E0339` 记 `capability` |
| e5 | 形参类型 `io.println`（函数当类型） | 拒绝 | 接受，无 skip 记录 |
| e6 | `import std.io` 后 `std.fs.read("x")` | `E0347` | `E0347` ✅ |
| e7 | `import std` 后 `std.io.println("x")`（合法，经门面重导出） | 接受，且无 `capability` 放行 | 接受，但 `E0339` 记 `capability` |
| e8 | `import std` 后 `std.nope("x")` | `E0347` | `E0347` ✅ |
| e9 | `import std.io.{println, IoError}` 正例 | 接受 | 接受 ✅ |
| e10 | `import std.io.{Nope}` 后类型 `Nope` | 拒绝 | 接受，无 skip 记录 |
| e11 | `return io` | `E0347` | `E0347` ✅ |
| e12 | 局部 `val io` | `E0316` | `E0316` ✅ |
| e13 | `std.io.println.nope("x")` | 拒绝 | 接受，`E0339` 记 `external` / `capability` |
| e14 | `io.read_line() catch …` 正例 | 接受 | 接受 ✅ |
| e15 | `val g = io.nope` | `E0347` | `E0347` ✅ |
| e16 | 语句 `io.IoError.Nope` | 拒绝 | **编译器崩溃**（`TyCoverageError`） |
| e16b | 语句 `io.IoError.BrokenPipe`（合法变体） | 接受或给出诊断 | **编译器崩溃**（`TyCoverageError`） |
| e16c | `val e: io.IoError = io.IoError.Nope` | 拒绝 | 接受，零诊断 |
| e17 | 同时 `import std.io`、`import std.net` 正例 | 接受 | 接受 ✅ |
| e18 | 字段类型 `io.Nope` | `E0347` | `E0347` ✅ |

e1、e2、e4、e5、e7、e10、e16c、e16、e16b 在上次验收的提交 `1df4976` 和 `r15-s6-accepted`（`18b1e1e`）上结果相同，不是回退；e13 在 `18b1e1e` 上编译器崩溃，`1df4976` 起改为接受。
