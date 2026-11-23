# S2.3-0 Arena 规范前置 独立验收留出探针（claude-acceptance，2026-11-23）

验收报告：[`../2026-11-23_s2_3_0_arena_spec_acceptance.md`](../2026-11-23_s2_3_0_arena_spec_acceptance.md)。验收对象提交 `be8bb965`。

运行方式（在导出副本的 `compiler/` 下）：`node src/jenny.ts check <探针>`；H05、H08 另跑 `node src/jenny.ts run <探针>`；H11、H12 加 `--allow-vnext`。

| 探针 | 维度 | 期望 | 实测（be8bb965） |
| :--- | :--- | :--- | :--- |
| `h01_stmt_safe_six_forms.jn` | 1 本地 | 7 处 AnnotatedStmt 各报 E0109，0 E0105，0 E0112 | 符合（E0109×7；另有 1 个 E0221 是探针里 drop 了 TrivialCopy 值，与本单无关） |
| `h02_stmt_safe_outside_grammar.jn` | 1 边界 | raise / break / continue 不在 AnnotatedStmt 文法内，应被拒 | **不符：只报 E0109×3，被当作合法 AnnotatedStmt** |
| `h03_stmt_safe_forbidden.jn` | 1 反例 | if / match / while / for / guard、块尾值、@tls、嵌套、空串各报 E0112 | 符合（E0112×10，块尾的 match 报两次） |
| `h04_fn_safe_string_forms.jn` | 1 字面量 | "\\n"、" " 不报 E0112；""、无参、空括号报 E0112 | 符合（E0112×3，W0201×3） |
| `h05_arena_names_five_dims/` | 1～5 | 用户类型与 arena.jni 新内建同名，0 诊断，run 断言 1265 | 符合（check 0 诊断，run pass） |
| `h06_stmt_safe_contexts/` | 2/3/5 | 配对 impl 方法体、闭包体、test 块、依赖模块各报 E0109 | 符合（E0109×4，依赖模块的按导入报） |
| `h07_jni_safe_empty/` | 5 | .jni 蓝图上写 @safe("") 报 E0112 | 符合（E0112×2：实现属性写在蓝图上 + 空理由） |
| `h08_faultcode_and_spin.jn` | 1 | FaultCode.ArenaSliceBadLength 的 name() 与穷尽 match 在 jrt 里一致 | 符合（run pass） |
| `h09_spin_not_hijacked.jn` | 4 同形异义 | 语句开头 @spin if / @spin expr 走 SpinExpr，不被 AnnotatedStmt 劫持 | 没有被劫持，但 check 抛 **TyCoverageError 内部异常**；在临时副本里撤掉本单的 "@" 语句分支后仍然抛 → 原本就有，登记 D241 |
| `h09b_spin_val_position.jn` | 对照 | @spin expr 写在 val 初值位 | E0348（与台账 D166 描述一致） |
| `h10_stmt_safe_yield.jn` | 1 边界 | @safe 后面跟 yield 应被拒 | **不符：只报 E0109（AnnotatedStmt 门禁、iter fn 门禁、YieldStmt 门禁）**，和 H02 同一个根因 |
| `h11a/b_bounds_merge_*.jn`、`h12a/b_bounds_loop_*.jn` | 4 成对 | --allow-vnext 下，带不带语句级 @safe 的边界证明结论一致 | 符合（四份都报 E0711） |

## 返工复核（验收对象 `bf6d4100`）

| 探针 | 实测（bf6d4100） |
| :--- | :--- |
| H01、H04～H08、H11/H12 | 与首轮一致，全部符合（H05、H08 run pass） |
| `h02_stmt_safe_outside_grammar.jn` | **已修复**：E0112×3 + E0109×3 |
| `h03_stmt_safe_forbidden.jn` | E0112×9（块尾 match 不再报两次） |
| `h09_spin_not_hijacked.jn` | 仍抛 TyCoverageError（既有问题 D241，非本单） |
| `h10_stmt_safe_yield.jn` | **已修复**：E0112×1 + E0109×3 |
| `h13_whitelist_no_overreject.jn`（新增） | 右侧是 if / match 表达式的 val / 赋值 / return 与括号表达式语句：只报 E0109×4，无 E0112，白名单没有误杀 |
| `h14_whitelist_labeled_loops.jn`（新增） | 带标签的 while / for / continue / break：E0112×4 + E0109×4 |
