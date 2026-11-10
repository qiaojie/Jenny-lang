# S2.1b-4 D56 验收：本线探针

验收线 `claude-acceptance`，2026-11-10，[验收报告](../2026-11-10_s2_1b_4_acceptance.md) §12。被测提交 `4304e4b`，起点 `072a635`。

## 定点单元（13 个）

每个目录是一个包单元。`lib/` 是夹具依赖包，模块 `lib.a`、`lib.b`，门面 `mod.jni`。`k7` 只依赖仓库里的 `library/std`。

运行（`compiler/` 下）：

```
bash ../docs/tests/2026-11-10_s2_1b_4_d56_probes/run.sh "$PWD" "$PWD/../docs/tests/2026-11-10_s2_1b_4_d56_probes"
```

每行打印诊断码（`码@行`）和放行记录。“期望”列由改名对照得出：把本地类型改成不与依赖同名，其余不变，看改名版的结果。`k4r` 是 `k4` 的改名对照。

| ID | 写法 | 期望 | `4304e4b` | 起点 `072a635` |
| :-- | :-- | :-- | :-- | :-- |
| k1 | 本地 `struct Box { v }` 与 `lib.a.Box { w }` 同名，`impl Box` 里 `self.zzz` | `E0339` | **接受**，`E0339/external`、`E0345/external` | `E0339`（另有误报 `E0317`、`E0513`） |
| k2 | 同上，`self.w`（`w` 是 `lib.a.Box` 的字段） | `E0339` | **接受**，同上 | 误报 `E0317`、`E0513` |
| k3 | 同上，`self.get()`（`get` 是 `lib.a.Box` 的方法） | `E0339` | **接受**，同上 | 误报 `E0317`、`E0513` |
| k4 | 同名本地 `struct Box { v: Vec<i64> }`，`fn eat(own self)`，`x.eat()` 连调两次 | `E0201` | **接受，零放行** | `E0201` |
| k4r | `k4` 改名为 `Lbox` | `E0201` | `E0201` | `E0201` |
| k5 | 同 `k4`，方法体里 `self.eat()` 连调两次 | `E0201` | **接受**，`external` | `E0201` |
| k6 | 同名本地 `enum Box { P(i64), Q }`，`impl` 里 `match self`；第 10 行 `x.n()` 进 `str` | 只报第 10 行 `E0345` | `E0345` + 误拒 `E0348`，另记 `borrow-bind`、`borrow-classify` 的 `capability` | `E0345`（另有误报） |
| k7 | `import std.net` 加本地 `struct TcpStream`；`own self` 连调两次，`self.nope` | `E0201`、`E0339` | **接受**，`external` | `E0201`、`E0339`（另有误报 `E0513`） |
| a0 | `import lib.b.{AM}`（`lib.b` 里 `pub type AM = a.Msg`），`AM` 进 `lib.b.Bmsg` | `E0345` | `E0345` | 相同 |
| a1 | `import lib.b` 后 `b.AM` 进 `b.Bmsg` | `E0345` | 接受，`compat/knownName/capability` | 相同 |
| a2 | `b.AM` 进 `i64` | `E0345` | 接受，`compat/knownName/capability` | 相同 |
| a3 | `match` 一个 `b.AM`，分支 `a.Msg.X`、`a.Msg.Y` | 接受 | `E0348`（误拒） | 相同 |
| a4 | `b.AM` 的 `x.nope` | `E0339`，无 `external` | `E0348`，`E0339/external` | 相同 |

`k1`～`k7` 的根因：三处按 `impl` 目标复制类型名时丢了键，分别是 `decl_check.ts:8243`、`borrow_cfg/build.ts:958`、`gen.ts:1035`。见报告 §12.3。

## 成对探针（生成器）

`pairs/gen.py`（检查器，45 对）和 `pairs/genrt.py`（运行期，3 对，同包多模块）各生成一组单元目录。每个单元两份：

- `.same`：本地或 `lib.b` 的名字与 `lib.a` 同名；
- `.ren`：把这些名字改掉。

两份的诊断码与放行记录应当一致。运行期的两份都应通过 `jenny run --fn main`，所有 `assert` 都要成立。

```
python3 pairs/gen.py <输出目录>; python3 pairs/genrt.py <输出目录>
node chk.ts <compiler 目录> <输出目录>/*/case.jn
```

`4304e4b` 实测：

- 检查器 45 对中 42 对一致。不一致的 3 对是 `c02_method`、`c02c_method_ok`、`r2_local`，都是 `k1` 的同一根因：同名版多了 `external` 放行。
- 运行期 3 对，两版全部通过。起点上改名版也跑不对，比如 `match` 模块限定的变体无分支命中。

两份一致、但本身不对的既有项（起点相同）：

- `c10_alias_ok`、`c10b_alias_bad`：即 `a1`～`a4` 的问题；
- `c20c_is`：`is` 的变体来自另一个类型时零诊断（台账 D64）；
- `c22_err_chan`：`raise` 的错误类型与声明不同也接受（D64）。

## 第二轮（返工验收，报告 §13）

`round2/` 下三个脚本，被测 `1539a9c`。

- `gen.py <输出目录>`：检查器 19 个单元，每个单元目录里的 `expect` 是期望码（`?` 表示不判）。夹具 `lib.a`、`lib.b` 里有同名别名 `AM`（`i64` / `str`）、泛型别名 `V<T>`、别名链 `CM = a.AM`、同名 trait `Tr`、错误类型 `Lm`。
- `genrt.py <输出目录>`：运行期 1 对（`s1_spec.same`、`s1_spec.ren`）。同包两个模块各有 `W<T>` 和重叠的特化 `impl W<i64>`、`impl W<bool>`，用来抓 `gen` `implInfoOf` 丢键（变异 M-C）。
- `mut.py <compiler 目录> <变异名>`：报告 §13.2 的 9 个变异（`MA`～`MI`），就地改导出副本。

```
python3 round2/gen.py <输出目录>/u; node chk.ts <compiler 目录> <输出目录>/u/*/case.jn
python3 round2/genrt.py <输出目录>/rt; node <compiler 目录>/src/jenny.ts run --fn main <输出目录>/rt/s1_spec.same/case.jn
```

`1539a9c` 实测：

- 19 个单元全部符合 `expect`。`g3`、`g5` 接受，但记 `E0339/external`（台账 D68）。
- `s1_spec` 两版 `--fn main` 都通过。M-C 和第一轮 `4304e4b` 上，同名版报 `illtyped`（`未定义的方法 rec.k`）。
- `s1_spec` 的检查器结果两版都在 `ua(a.mi(1))` 处误拒 `E0345`，起点相同（台账 D67），不影响运行期结论。
