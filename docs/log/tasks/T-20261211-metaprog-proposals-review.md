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

## 修订稿定点复核（2026-12-11）

- **对象**：`agy-design` 修订提交 `de39d1b6e`、`a6f2e5057`（`P-16 v2.1`、`P-29b v1.1`、`P-30` 附录 F 补正 + F.6 + 附录 H，两个等价原型，三份计划文档的修改）。
- **完整性**：本线的 `P-16` 附录 A、`P-29b` 附录 A、`P-30` 附录 G 与 `07b38f2c3` 逐字一致。
- **复跑**：
  - 附录 A 的 28 个 `.jn` 探针 `check` 结果与原记录逐个一致（编译器与 `library/` 无改动）；
  - `td.c` 在 `-m32` / `-m64` 下静态断言通过；
  - 起草线两个等价原型 6/6 通过。
- **新增探针**：7 个（`q01`～`q04` 及变体），见 [`docs/tests/2026-12-11_metaprog_rereview_probes/`](../../tests/2026-12-11_metaprog_rereview_probes/README.md)。
- **结果**：
  - `P-16 v2.1`：原发现全部闭环；新增 Major 2（R-1 字段类型分派覆盖不了 `T?` / `heap T` 字段，R-2 `spin_compile_error` 未定义）、Minor 5；建议定点修订后交拍板（附录 C）；
  - `P-29b v1.1`：原发现全部闭环，新增 Minor 1，可交拍板（附录 C）；
  - `P-30`：附录 G 各条全部落实，新增 Minor 1 和一条 F.6 第 5 条补写建议（附录 I）。
- **观察到的现行缺口（未登记，待用户决定）**：
  - 可空目标 `impl` 返回类型写具体类型报 `E0511`；
  - `impl<T> Tr for T?` 报 `E0516`；
  - `g<i64?>()` 的 `check` 与 `jrt` 结论不一致；
  - 附录 A 提到的嵌套可空与同构变参两项。
- 复核期间未修改任何提案正文、现行规范卷、真值源、生成物、编译器源码或语料。

## 第二轮定点复核（2026-12-11）

- **对象**：`agy-design` 提交 `67edeecaf`（`P-16 v2.2`、`P-29b v1.2`、`P-30` F.6 第 5 条与附录 J）、`35547501a`。本线附录 A / C / G / I 原文逐字未动。
- **复跑**：
  - 升级后的等价原型 6/6 通过，逐条核对了 `MockParser` 三个用例实际覆盖的路径；
  - 复核探针 9 个（新增 `r01` 与 `r02`）。
- **结果**：
  - `P-16 v2.2`：R-1～R-7 全部闭环，新增 Minor 2 项，可交拍板（附录 E）；
  - `P-29b v1.2`：R-1 闭环，可交拍板（附录 E）；
  - `P-30`：附录 I 两项落实，F.6 第 5 条“之前报 `E0109`”与实测的 `E0105` 不符，属 Minor（附录 K）。
- 复核期间未修改任何提案正文、现行规范卷、真值源、生成物、编译器源码或语料。

## 拍板与合入（2026-12-11）

- 用户裁定：`P-16 v2.2`（`P16-Q1`～`Q9`）与 `P-29b v1.2`（`P29b-Q1`～`Q6`）全部按推荐整案拍板；复核中观察到的 5 项现行缺口登记台账。
- 先合入 `develop`（`a410bdcbc`；`proposal/README.md` 与总计划两处冲突按“`P-06` / `P-23b` / `P-02` / `P-39` 取 `develop`，`P-30` / `P-16` / `P-29b` 与总计划第 1 行取本分支”解决）。
- 拍板记录：`P-16` 附录 F、`P-29b` 附录 F 与两案状态行；`proposal/README.md`、`v0.3` 总计划第 4、5 行、`todo.md`、`MEMORY.md` §1 同步。
- 台账（`node tools/ledger_seq.ts alloc D 3` / `alloc G 2 --task T-20261211-metaprog-proposals-review`）：
  - `compiler.md`：`D455`（可空目标 `impl` 返回类型写具体类型报 `E0511`）、`D456`（`jrt` 以可空类型实参调用泛型关联函数报 `illtyped`）、`D457`（同构变参被静默丢弃）；
  - `spec_gap_ledger.md`：`G-63`（泛型可空目标 `impl<T: Tr> Tr for T?`，待裁定 A/B，推荐 A）、`G-64`（嵌套可空 `(T?)?`，待裁定）。
