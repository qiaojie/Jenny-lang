# 2026-12-11 元编程三件套修订稿定点复核探针（claude-acceptance）

服务于 [`T-20261211-metaprog-proposals-review`](../../handoff/T-20261211-metaprog-proposals-review.md) 的修订稿复核：`P-16 v2.1` 附录 C、`P-29b v1.1` 附录 C、`P-30 v2` 附录 I。基线为分支 `T-20261211-metaprog-proposals-review` @ `a6f2e5057`（编译器与 `library/` 与 `develop` @ `df7d0c6eb` 相同）。

## 复现

```bash
bash docs/tests/2026-12-11_metaprog_rereview_probes/run_probes.sh
```

## 实测结果（2026-12-11）

| 探针 | 内容 | 结果 | 用于 |
| :--- | :--- | :--- | :--- |
| `q01` | `impl FromJ for heap i64` | `E0516`（另有连带 `E0511`） | P-16 C.3 R-1 第 1 条 |
| `q02` | `impl FromJ for i64?`，方法返回类型写 `i64?` | `E0511` | P-16 C.3 R-1、C.5 |
| `q02b` | 同上，返回类型写 `Self` | 零诊断 | 对照 |
| `q03a` | 静态路径 `i64?.make()` | `E0347` + `E0348` | P-16 C.3 R-1 第 2 条 |
| `q03b` | 经类型别名 `OptI.make()` | `E0348` | P-16 C.3 R-1 第 2 条 |
| `q03c` | 带约束泛型助手 `g<i64?>()` | `check` 零诊断；**`jrt` `illtyped`（未定义的关联函数 `T?.make`）**；C99 `--rt-audit=alloc` 返回 `0`、`LIVE_ALLOCS=0` | P-16 C.3 R-1、C.5 |
| `q04` | `impl<T: FromJ> FromJ for T?` | `E0516` | P-16 C.3 R-1、C.5 |

另外复跑了：

- 附录 A 的 28 个 `.jn` 探针（[`2026-12-11_metaprog_review_probes/`](../2026-12-11_metaprog_review_probes/README.md)）：`check` 结果与原记录逐个一致；
- `td.c`：`clang -m32` / `-m64` 静态断言通过；
- 起草线的两个等价原型（[`2026-12-11_metaprog_revision_probes/run_probes.sh`](../2026-12-11_metaprog_revision_probes/run_probes.sh)）：6/6 通过。

## 第二轮补测（v2.2 复核，2026-12-11）

| 探针 | 内容 | 结果 | 用于 |
| :--- | :--- | :--- | :--- |
| `r01` | `literal` 类型的绑定放进错误变体的 `String` 记录载荷字段 | `check` 零诊断；`jrt` pass；C99 `--rt-audit=alloc` 返回 `0`、`LIVE_ALLOCS=0` | P-16 附录 E.2 R-7 |
| `r02` | 普通函数里写 `@spin if os == "linux" { @spin error("...") }` | `E0105`（“`@spin` 表达式后期望 `if` 或 `expr`”） | P-30 附录 K |
