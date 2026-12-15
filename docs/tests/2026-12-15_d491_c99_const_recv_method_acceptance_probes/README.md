# D491 验收留出探针（`T-20261216-d491-c99-const-recv-method`）

- **作者**：`claude-acceptance`（2026-12-16 独立验收）
- **报告**：[`../2026-12-15_d491_c99_const_recv_method_acceptance.md`](../2026-12-15_d491_c99_const_recv_method_acceptance.md)

```bash
node docs/tests/2026-12-15_d491_c99_const_recv_method_acceptance_probes/run_probes.ts <仓库根目录> [编号前缀]
```

每条先做 `check` 零诊断前置校验，再跑 64 位 `jrt` 与 C99（活块审计要求 `live=0`），最后做 32 位（`targetPtrBytes: 4`）`check` 与 C99 代码生成。脚本按传入目录加载编译器，可在待验树与 merge-base 基线各跑一遍。

| 编号 | 维度 | 内容 | 期望 |
| :-- | :-- | :-- | :-- |
| H01 | 本地 | `f64`/`i64`/`bool`/`char` 模块常量调扩展方法与链式调用；数组常量 `len`/下标；结构体关联常量作接收者和实参 | 13365 |
| H02 | 成员导入与别名 | `{TAU, Mode, Pt, LErr}` 与 `type MA = Mode` / `PA` / `FA = f64` / `EA` 经别名取变体、关联常量再调方法 | 33054 |
| H03 | 模块限定 | `lib.TAU.half()`、`lib.Mode.Fast.code()`、`lib.Pt.ORG.sum()`、`lib.LErr.Gone.message()` | 33047 |
| H04 | 同名异源 | 两模块同名常量 `K`；`a.Fast` 结构体（静态 `code`）对 `b.Mode.Fast` 变体（实例 `code`）；关联常量与模块常量同名；局部变量 | 3610980 |
| H05 | 配对 `.jni`/`.jn` | 契约里用模块常量、`f64.MAX`、无载变体、关联常量作接收者 | 25 |
| H06 | 泛型 | `T.default()`、`T.mk(x)` 静态调用；const 泛型参数 `N.val_of()` | 1421 |
| H07 | 单次求值与顺序 | 8 处带副作用实参（含堆 `String`）逐位记录求值顺序：常量接收者、`Vec.with_capacity`、`char.from_u32`、`BumpArena.new` | 123456788211 |
| H08 | 静态调用反向守护 | `Sh.new`、别名 `SA.new`、`Sh.V(..)`、`i64.same()`、`f64.from_bits` 与 `Sh.U.get()` 混用 | 4327 |
| H09 | 契约·同名结构体 | 变体 `Fast`、关联常量 `TOP` 各有同名结构体 | 15 |
| H10 | 契约·违约 | 同 H05，传入越界值 | 两端均报 `CONTRACT_VIOLATION` |
| H11 | 契约·模块限定 | 契约里 `lib.TAU.half()`、`lib.Mode.Fast.code()`、`lib.Pt.ORG.x`、`S.mk(x).get()` | 6 |
| H12 | 表达式上下文 | `match` 被匹配值、`while` 条件、闭包体、`own self`、`gc` 字段、链式 `flip()` | 11322 |
| H13 | 依赖模块契约 | 被导入模块的 `.jni` 契约：`char` 常量 / 关联常量 / `char.MAX` 作接收者，叠加同名结构体 | 15 |
