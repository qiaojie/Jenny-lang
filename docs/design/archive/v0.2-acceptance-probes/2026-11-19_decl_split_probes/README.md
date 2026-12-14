# decl_check 拆分第 0 步探针（`T-20261119-decl-check-split-impl`，附录 A `m4`）

确认设计卡 §8.1 第 1 条：`StructDecl` 的 `invariant` 子句检查只切换 `ctx`，不同步设置 `activeCandidateSets`，而 `visitFn`、`ClosureExpr` 都同步设置。

- 基准：`0caf49ce`（分支 `fix-1118`），`node src/jenny.ts check <文件>`，Linux。
- 公共前缀：`trait Tr { fn t(self) -> bool }`；`A`、`B` 都实现 `Tr`；`fn need<U: Tr>(u: U) -> bool`。

| 文件 | 写法 | 实测诊断 |
| :-- | :-- | :-- |
| `inv.jn` | `struct W<T: A \| B> { v: T  invariant need(self.v) }` | 2 条 `E0515_TRAIT_BOUND_UNSATISFIED`（“`need` 的泛型实参 `T` 不满足形参 `U: Tr` 约束”） |
| `fnv.jn` | `fn g<T: A \| B>(x: T) -> bool { return need(x) }` | 零诊断 |
| `impl.jn` | `impl<T: A \| B> W<T> { fn ok(self) -> bool { return need(self.v) } }` | 零诊断 |
| `invbad.jn` | 同 `inv.jn`，但候选里换成不实现 `Tr` 的 `C` | 2 条 `E0515`（预期，对照） |
| `fnbad.jn` | 同 `fnv.jn`，候选里换成 `C` | 2 条 `E0515`（预期，对照） |

结论：`invariant` 里的类型集候选没有生效，同样的调用在 `fn` / `impl` 方法里被接受。这是失败关闭的误拒（Minor），与拆分无关。**拆分按“行为完全不变”原样保留这一不对称，不修**；是否登记台账由验收线定。拆分每一段之后重跑本目录五个文件，诊断必须与上表逐条相同（`FC-6`）。

## 后续（2026-11-19，`T-20261119-checker-minors`，提交 `43050c2d`）

台账 `D205` 已修（`invariant` 检查切换 `ctx` 时同步设置类型集候选）：上表是**修前**的实测。修后 `inv.jn` 零诊断（原 2 条 `E0515`），`invbad.jn` 仍 2 条 `E0515`（对照），`fnv.jn` / `impl.jn` 零诊断、`fnbad.jn` 2 条 `E0515` 不变。进语料：`E0515-P9`（`inv.jn` 的正例，带断言）、`E0515-N26`（`invbad.jn` 的反例）。
