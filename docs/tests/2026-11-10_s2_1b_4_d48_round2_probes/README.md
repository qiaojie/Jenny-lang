# S2.1b-4 D48 验收：第二批探针（带 `std` 依赖）

验收线 `claude-acceptance`，2026-11-10，[验收报告](../2026-11-10_s2_1b_4_acceptance.md) §11。被测提交 `af95c9e`（D48 结构修复 `36099d0`）。

每个目录是一个包单元。运行（`compiler/` 下）：

```
bash ../docs/tests/2026-11-10_s2_1b_4_d48_round2_probes/run.sh "$PWD" "$PWD/../docs/tests/2026-11-10_s2_1b_4_d48_round2_probes"
```

“起点”列是 `c6a37d3`（D48 之前）的实得。起点上带 `capability` 的接受，是“推不出就放行”。

## 模块限定的类型与变体（台账 D56）

| ID | 写法 | 期望 | 起点 | `af95c9e` |
| :-- | :-- | :-- | :-- | :-- |
| f3 | `val x: io.IoError = io.IoError.BrokenPipe` | 接受 | 接受（`capability` 放行） | **`E0345`**（误拒） |
| f7 | `fn f() -> std.io.IoError { return std.io.IoError.BrokenPipe }`（`import std`） | 接受 | 接受（`capability`） | **`E0345`**（误拒） |
| h1 | `g(io.IoError.BrokenPipe)`，`g(e: io.IoError)` | 接受 | 接受（`capability`） | **`E0345`**（误拒） |
| h6 | `val x = io.IoError.BrokenPipe; return x`（返回 `io.IoError`；本地 `val x = K.A` 零诊断） | 接受 | `E0311` | **`E0311` + `E0345`**（误拒） |
| f1c | 本地 `error IoError { Other }`，`fn f() -> io.IoError { return io.IoError.BrokenPipe }` | 接受 | 接受（`capability`） | **`E0345`**（误拒） |
| f1 | 本地 `error IoError { BrokenPipe }`，`fn f() -> IoError { return io.IoError.BrokenPipe }` | 拒绝（`io.IoError` 不是本地 `IoError`） | 接受（`capability`） | **接受，零 skip**（类型混淆被当作证明过） |
| f1b | 同上，反方向 `fn f() -> io.IoError { return IoError.BrokenPipe }` | 拒绝 | `E0345` ✅ | `E0345` ✅ |
| h2 | 模式 `io.IoError.BrokenPipe` | 接受 | 接受 | 接受 ✅ |
| h3 | 模式 `io.IoError.Nope` | `E0339` | 接受 | `E0339` ✅ |
| f4 / f4b / h4 | 成员导入 `IoError` 后的 `IoError.Nope` / `IoError.BrokenPipe` | `E0339` / 接受 / 接受 | 同右 | ✅ |

## 成员导入的子模块（D48 余项）

| ID | 写法 | 期望 | `af95c9e` |
| :-- | :-- | :-- | :-- |
| f11 | `import std.{io}` 后 `io.println("x")` | 接受，且没有 `external` 放行 | 接受，但记 `E0339/external` |
| f11b | `import std.{io}` 后 `io.nope("x")` | `E0347` | **接受**（`E0339/external`；E34 的独立判定也看不到） |
| h8 | `import std.{io}` 后类型 `io.Nope` | `E0347` | **接受** |
| f16 | `import std.{nope}` | `E0347` | `E0347` ✅ |

## 种类与码（台账 D58）

| ID | 写法 | 条文（`36099d0` 新写的 §7 第 7 条） | `af95c9e` |
| :-- | :-- | :-- | :-- |
| h5 | `val x: i64 = io.IoError`（类型当值） | `E0347` | `E0348` |
| f2、f6 | `val x = io.IoError`、成员导入后 `val e = IoError` | `E0347` | `E0311`（缺标注先报） |
| f5 | 成员导入 `println` 后 `println.x("a")` | `E0339`（函数没有成员） | `E0348` |

## 可见性（台账 D57）

| ID | 写法 | 期望 | `af95c9e` |
| :-- | :-- | :-- | :-- |
| g1 | 依赖包 `lib`，`import lib.x.{secret}`（`pkg fn secret`） | `E0504` | `E0504` ✅ |
| g2 | `import lib.x` 后 `x.secret()` | 拒绝（`pkg` 仅包内可见，surface/02 §4） | **接受**（起点相同） |
| g3 | `import lib.x.{open}`（`pub`） | 接受 | 接受 ✅ |

## 其他正例

f15 `E0347` ✅；f17（`io.println` 作函数值）、f18（同时导入 `std.io`、`std.net`）、h7（`io.read_line() catch`）接受 ✅。
