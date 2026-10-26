# 2026-10-25 语言表面统一 S3：拼写无关基线

- 计划：[`../plan/surface_unification_migration_plan.md`](../plan/archive/surface_unification_migration_plan.md) §4；实现提交 `c47d570`，tag `pre-surface-unification`（本地）。
- 交付：
  - `compiler/src/frontend/surface_terms.ts`：五条流（type / path / new / drop / decl）+ 文件级 ABI 串（`fnv1a32("模块路径::错误名")`）+ `.md` 围栏外旧写法盘点；`compareSurface` 逐文件、逐段、逐流比较；
  - `compiler/tests/surface/`：专用映射语料 `corpus_old.jn`（每类旧写法一处，零诊断）、语料清单 `corpus.ts`、导出脚本 `export_baseline.ts`、自检 `run_tests.ts`（10 项）；
  - 基线 `tests/surface/baseline/pre_surface_unification.json`：45 文件 / 89 段（53 段零诊断）/ 位点 1215（type 601、path 409、new 27、drop 2、decl 176）/ ABI 25 条。
- 关键决策：
  - 路径流按旧语法区分 `path(…)`（`::`）与 `chain(…)`（`.` 链），另列 `record(…)`、`variant(…)`、`module(…)`、`import(…)`。S4 的 resolved AST 差分就以旧侧这一区分为真值；
  - 创建与释放类调用（工厂、`alloc`、`.drop()`、`.release()`）只进 new / drop 流，不再计入 path 流，避免 S4 改写后在两条流里各报一次差异；
  - `new` 项只在操作数是记录字面量时带类型名（`new(heap, Packet)`），标量构造与变量操作数不带，使旧 `shared.new_atomic(0)` 与新 `new shared(atomic) i64 { 0 }` 可以对上；
  - 旧文法把 `stack.alloc<T>(n)` 解析成比较式 `(stack.alloc < T) > (n)`（附录 B.2 第 6 条缺口），投影按这个形状识别，不改解析器。
- 摩擦点与发现：
  - 首版导出后 drop 流只有专用语料的 2 条。统计发现规范中的旧写法大多不在 jenny 围栏里：`::` 围栏内 5 行、围栏外 48 行，工厂调用围栏内 5 行、围栏外 34 行。结构差分覆盖不到这部分，因此增补“围栏外旧写法盘点”（按文件、按类别计数），S4 逐类对账，计划 §4 / §5.4 同步；
  - 盘点中的 `::` 87 处含史证与他语言写法（Rust `<T as Trait>::Item`、C++、LaTeX 中的哈希串），S4 对账时逐条登记，不机械清零；
  - `tests/sema` 里以 TypeScript 字符串内联的 `.drop()` 片段不在语料清单内，S4 随测试同步改写。
- 验收：c1_gate 6、grammar 11、lexer 28、naming 6、parser 24、sema 49、diagnostics 13、surface 10 全过；`grammar-check`、`diag-check` 退出 0；seed_10 20/20；审计 D2 = 0。
- 下一步：S4 语法切换（一次提交），开工前先写 S4 实施细化（改写工具、resolver、差分验收脚本），报用户确认。
