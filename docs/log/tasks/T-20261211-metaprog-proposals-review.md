# T-20261211-metaprog-proposals-review：元编程三件套独立红队评审（任务日志）

- **执行线**：`claude-acceptance`（独立评审，非提案作者；提案起草线为 `agy-design`）
- **基线**：`develop` @ `df7d0c6eb`；独立 worktree 分支 `T-20261211-metaprog-proposals-review`
- **交接单**：[`docs/handoff/T-20261211-metaprog-proposals-review.md`](../../handoff/T-20261211-metaprog-proposals-review.md)

## 计划

1. 通读三份评审对象与 2026-11-02 退回评审 §3.3、`P-06 v2` 交界条文；
2. 对交接单 §2 每个攻击点先查现行规范原文（`R02`/`R03`/`R05`/`R09`/`R13`/`R14`/`R15`/`R16`/`R17`），再在当前编译器上写最小探针实测（`check` / `jrt` / `--backend=c99`）；
3. 按 Blocker / Major / Minor 分级，逐项给出待裁定建议，追加附录，不改正文。

## 过程记录

- 探针 30 个（`p01`–`p25` 及变体、`xm/` 多模块包、`td.c` C 布局断言），落盘于 [`docs/tests/2026-12-11_metaprog_review_probes/`](../../tests/2026-12-11_metaprog_review_probes/README.md)，结果表见该目录 README；
- 关键实测：
  - 嵌套可空 `(T?)?` 在 `jrt` 塌缩，在 C99 编译失败（`p01`/`p02`）；
  - `?? raise` 解析失败（`p03`）；
  - 含切片字段的结构体为视图类型，`typeid`、`const`、`Vec` 三处都被拒（`p04`–`p06`）；
  - 包位置错误、多包、包带约束报 `E0105` 而非 `E0117`（`p09`/`p10`/`p22`）；
  - 跨模块构造可省略有默认值的私有字段（`xm/`）；
  - `jn_type_dict_t` 追加 `pred_mask` 后 64 位仍为 80B、32 位仍为 56B（`td.c`）。
- 评审期间未修改任何提案正文、现行规范卷、真值源、生成物、编译器源码或语料。

## 结果

- `P-16 v2`：需修订后再拍板（Blocker 2 / Major 6 / Minor 8），新增待裁定项 `P16-Q6`～`Q9`；
- `P-29b v1`：需修订后再拍板（Blocker 0 / Major 6 / Minor 6），新增待裁定项 `P29b-Q5`、`Q6`；
- `P-30 v2` 附录 F：事实核对总体准确，5 处须补正、3 处须补写，均不影响 `S3-Spin-1` 开工（附录 G）。

## 检查

- `node compiler/tools/docs_audit.ts`：退出码 0（279 个文件，失效链接 0）；`node compiler/tools/spec_audit.ts`：退出码 0。
