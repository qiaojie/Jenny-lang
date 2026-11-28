# S2.5 `gc` 隐式守卫 KA / KB 留出探针（验收线，2026-11-29）

- **来源报告：** [`2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md`](../2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md)
- **运行方式：** `node compiler/src/jenny.ts run <文件> --all`（`run` 先跑 `check`，零诊断才执行；`pair/` 下 `pm.jni` 与 `pm.jn` 同茎配对装载，运行 `pm.jn`）。
- **期望说明：** 下表“期望”是按规范应有的结论；“待验 86569582”是本轮实测；“基线 9ce9e9a1”只在需要判断是否本单引入时列出。

| 编号 | 文件 / 函数 | 维度 | 期望 | 待验 86569582 | 基线 9ce9e9a1 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | `h01.jn` `range_continue_guard` | 出口（区间 `for` + `continue`） | pass（循环后 `h.n = 9` 不冲突） | **✗ fault `RUNTIME_BORROW_VIOLATION`**（守卫在 `continue` 时未释放） | 不适用（基线无守卫） |
| H02 | `h01.jn` `while_continue_guard` | 出口（`while` + `continue`，对照） | pass | ✓ pass | — |
| H03 | `h02.jn` `range_continue_only` / `range_continue_string` | 出口（区间 `for` 不写入的对照） | pass | ✓ pass | ✓ pass |
| H04 | `h03.jn` `p_labeled_continue_outer` | 出口（带标号 `continue :outer`） | pass | ✓ pass | — |
| H05 | `h03.jn` `p_labeled_break_outer` | 出口（带标号 `break :outer`） | pass | ✓ pass | — |
| H06 | `h03.jn` `p_gcfor_continue` | 出口（gc 借用 `for` + `continue`，锁实施方顺手修复） | pass | ✓ pass（撤回该修复后变红） | — |
| H07 | `h03.jn` `p_question_exit` | 出口（`?` 穿出 gc `for`） | pass | ✓ pass | — |
| H08 | `h03.jn` `n_alias_type_narrow` | 维 2（类型别名 `type GH = gc Holder`） | fault `RUNTIME_BORROW_VIOLATION` | ✓ | — |
| H09 | `h03.jn` `n_dyn_mut_alias_read` | 维 1（`gc dyn` `mut self`，回调按值读字段） | pass（普通读出不在写检查点清单，交接单 §4 末段） | ✓ pass | — |
| H10 | `h03.jn` `n_generic_bound_mut` | 维 4（泛型形参约束上的 `mut self` 方法） | fault `RUNTIME_BORROW_VIOLATION` | ✓ | — |
| H11 | `h03.jn` `n_closure_capture` / `p_closure_capture_scoped` | 借用 6 类（栈闭包借用捕获） | fault / pass | ✓ / ✓ | — |
| H12 | `h03.jn` `n_for_index_write` | 写检查点（下标写）× `for` 读登记 | fault `RUNTIME_BORROW_VIOLATION` | ✓ | — |
| H13 | `h03.jn` `n_narrow_take` | 写检查点（`take()`）× 窄化 | fault `RUNTIME_BORROW_VIOLATION` | ✓ | — |
| H14 | `h03.jn` `p_two_hop_for` / `h04.jn` `p_two_hop_for` | 两跳 `for`（`UniqueMove` 元素，循环体替换上游边 `o.child`） | pass，不得 UAF | **✗ violation `UAF`**（`gc Bag#1` 已释放） | ✗ violation `UAF`（T16 窗口同类） |
| H15 | `h04.jn` `p_two_hop_for_copy`、`h05.jn` `p_two_hop_for_copy` | 两跳 `for`（复制型 `i64` 元素，同上） | pass，按 next/03 §8.4 脱糖每轮重读路径，`s == 221` | **✗ violation `UAF`**（`gc NBag#1` 已释放） | ✓ pass（`s == 221`） |
| H16 | `h03.jn` `n_while_and_narrow` / `n_if_and_narrow` | 借用 5 类（`&&` 复合条件窄化） | fault `RUNTIME_BORROW_VIOLATION` | ✓ / ✓ | — |
| H17 | `h06.jn` `n_shadow` / `n_noshadow` | 维 4（局部遮蔽成对同构） | 两者一致：fault `RUNTIME_BORROW_VIOLATION` | ✓ 一致 | — |
| H18 | `pair/pm.jn` `n_pair_read_alias_write` / `n_pair_mut_alias_read` / `p_pair_ok` | 维 5（`.jni` 蓝图 + `.jn` 实现的方法） | fault / fault / pass | ✓ / ✓ / ✓ | — |

## 返工复核轮（2026-11-29，验收对象 `4a301605`）

- 首轮 18 组复跑全部符合期望（H01、H06、H14、H15 由失败转为 pass）。
- 新增 `rework/r01.jn`～`r03.jn`（R01～R09）：调用结果作根、带标号 `break` / `continue`、下标前缀、三跳、`?` 穿出、`self` 根、`for own` + `continue`，全部符合期望。详表见 [`2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md`](../2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md) 第 3 节。
