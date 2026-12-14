# C99-2b 四类高级存储域与多模块：第 3 轮返工复核报告

- **任务**：`T-20261207-c99-2b-domains-modules`（批次 `B-20261207-c99-2b-domains-modules`）
- **验收方 / 日期**：`claude-acceptance`，2026-12-08
- **验收对象**：`ec6cf34b`（验收 worktree 起点 `6367ade0`）。返工代码 `0af80d1b`，记录 `ca71613f`；结构设计卡 `8e46566b`，第 0 步核对补充 `7475f2e8`
- **背景**：用户裁定 Q1 选 A：先出结构方案（逐字段消费 `FnShadowPlan` + 穷尽守卫 + 对拍矩阵），再同批修 RR3 与 `D402` 的两种形态
- **基线**：merge-base 只读副本 `/tmp/jenny_orch_export_PUiqEO`。上一轮验收对象 `a2b19937` 另导出到 `/tmp` 作对照，已删除
- **前序报告**：[首轮](./2026-12-07_c99_2b_domains_modules_acceptance.md)、[第 1 轮复核](./2026-12-07_c99_2b_domains_modules_acceptance_rework.md)、[第 2 轮复核](./2026-12-07_c99_2b_domains_modules_acceptance_rework2.md)
- **留出探针**：[`2026-12-07_c99_2b_domains_modules_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)，本轮新增 `RW08`～`RW10`
- **结论**：**待用户裁定**

触发硬熔断。Q1 要求修的 RR3 与 `D402` 都已根治，但对抗探针又查出一项本单范围内的健全性缺陷（RR4）：jrt 干净通过的程序，C99 默认构建出现二次释放，并且副作用被重复执行。另外还查出一项降级层的基线既有缺口（`D403`），它在 C99 上表现为真实的内存错误。

## 1. 门禁事实

数字由主控提供，本轮没有重跑。

| 项 | 实测 |
| :-- | :-- |
| `regress --full` | 49/49（复用 PREFLIGHT `788148f2`；`E16x --full` 本次实跑通过，3193 条 × 5 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `S=78 F=29 T=5 R=244(+1) W=122(+1) K=47 G=12` |
| `impact_scan` | 可比文件 8532 个，预测外变化 0 |
| fuzz | 种子 `257757007`：健全性缺陷 0/0；`--gc-fault` 种子 `257757008`：0/0；GC 审计 0，R5b 0 |
| `formal_check` | 未触发（复用 PREFLIGHT 判定） |

验收线复跑结果：
- `node compiler/tests/c99/domains_modules_tests.ts`：13/13，34.8 s
- `node compiler/tests/lower/gc_lower_tests.ts`：30/30

`patch_census` 增量逐项核对（验收线以 `a2b19937` 为对照实跑）：两项增量都在 `backend/lower/gc_roots.ts`。
- R+1：新增注释“消费型 own 绑定（R08 §4.3）”。`R08` 是规范卷号，被 `RTAG` 正则误计，不是验收轮次标记。
- W+1：新增 `switch (pat.kind)`，用来判定模式树里有没有消费型 `own` 绑定。模式是封闭和类型，穷尽遍历是正规写法，不是补丁。

## 2. Q1 落实情况复核

| 项 | 复核 | 修法性质 |
| :-- | :-- | :-- |
| RR3：`tempRootByExpr` 未消费 | **已根治**。`RW05` 的 `c1`/`c3`/`c4`/`e3` 在 jrt、C99 默认档（`e3` 走 `cyclic`）、压力档、ASan/UBSan 四档全部通过。新增的 `RW10` 位置矩阵 12 个临时根位置全部通过：栈结构体、元组、嵌套调用、泛型、闭包、`if` 表达式、`Vec.push`、可空实参、返回结构体、条件、`new gc` 构造、数组。跨模块的 `m1.pair(m1.mk(i), mk(1))` 与成员导入的 `pair(mk(i), m1.mk(2))` 也通过 | 根本解决。单一 `C99ShadowPlanIndex` 逐字段消费；编译期用 `FN_SHADOW_PLAN_CONSUMED_KEYS` 锁住键集合（D11 断言 9 个字段）；运行期在 `finalizeFunctionDef` 里用 `verifyShadowPlanClosure` 做闭环 |
| 穷尽守卫 | **有效**。验收线撤回 `anchorTempRootIfPlanned` 的锚定后，`D04`/`D11`/`D12`/`D13` 在编译期都报 `GC_SHADOW_PLAN_UNCONSUMED` 变红 | 根本解决。适用范围有限，见 §3.1 末段 |
| `D402`：可空模式 `own` 转交 | **已根治**。`RW06` 的 8 个探针与 `RW07/one_opt` 在四档全部通过。`RW10` 中的另外 5 个维度也全部通过：字段可空 `b.o is some(x)`、枚举记录 `E.A { own g }`、枚举借用后再 `own`、嵌套结构模式 `Box { o: some(own x), s: _ }`、`match` 带 `null` 臂 | 根本解决。按 R08 §4.1 / §4.3 分两条路径：`some(x)` 对 SharedValue 独立 retain；`some(own x)` 由 `gc_roots.ts` 补发 `own_move`，缺失时用 `GC_OWN_MOVE_NULLIFY_MISSING` 失败关闭 |
| `RW01`/`RW04`/`RW07`/`H08` 回放 | 全部通过。jrt 对 `clos`/`d1` 报 `unrunnable`、对 `s1` 报 `timeout`，都是 jrt 既有限制，与前几轮一致 | — |

实施方报的单测、套件与探针数字，经验收线复跑全部吻合。

## 3. 本轮新发现

### 3.1 RR4（本单范围，健全性）：KA/KB 守卫把剥离出的 `gc` 子表达式重新求值一次

- **代码事实**：下面两处在已经求值过实参或接收者之后，为了给守卫取指针，又对 `gs.peeled.gcExpr` 调用了一次 `emitExpr`，没有复用已求值的结果：
  - `compiler/src/backend/c99/emit_expr.ts` 第 3543 行：实参守卫，`call_arg_read` / `call_arg_mut`，`peeled.suffix` 非空的分支。
  - 同文件第 3056 行：方法接收者守卫，`method_recv`。

  `compiler/src/backend/c99/emit_stmt.ts` 第 957 行的 for 迭代守卫写法相同，但本轮探针 `y_for` 没有复现。
- **后果**：当剥离出的 `gc` 子表达式是函数调用时（例如 `add2(mk(i).id, mk(4))` 里的 `mk(i)`），C 代码会调用 `mk` 两次。读字段用的是第一次的结果，它没有入影子帧；计划给的临时根被锚到了第二次的结果上。由此有两个后果：
  - ① 副作用重复执行，属于语义错误；
  - ② 第一次的结果在后续分配点被追踪式收集当作垃圾清扫，语句末再释放时出错。
- **实测**（`RW08_gc_guard_reeval/`；检查器零诊断，jrt 全部通过）：

| 探针 | 写法 | C99 结果 |
| :-- | :-- | :-- |
| `x_gc` | `add2(mkc(mut cnt, 3).id, 4)`，随后 `assert(cnt.len() == 1)` | 默认档断言失败（`mkc` 被调两次） |
| `y_recv` | `mkc(mut cnt, 3).label.len()`，随后同样断言 | 默认档断言失败 |
| `L01` / `L07` | 循环 400 次 `add2(mk(i).id, mk(4))`，`Node` 可追踪 | **默认档** `gc double release on DEAD object`；压力档 `GC_AUDIT_MISSED_ROOT`；ASan 档同默认档 |
| `xmod/` | `m1.peekid(m1.mk(i).id, mk(3))`（模块限定 + 成员导入） | 默认档 `gc double release on DEAD object` |
| `x_heap` / `x_plain` / `y_for` / `y_arg_direct` | `heap`、普通结构体、for 迭代、直接传 `gc` 实参 | 通过 |

- **对照**：上一轮 `a2b19937` 上 `x_gc`、`L07` 同样复现，说明问题自首轮就存在，是本单引入，前三轮验收都没有查出。`x_heap`/`x_plain` 在基线 C99 上通过。基线 C99 不支持 `gc`。
- **为什么门禁没拦住**：
  - `verifyShadowPlanClosure` 只检查“计划里的临时根节点已经发射却没有锚定”。这里计划节点确实锚定了（锚在第二次求值上），所以重复发射查不出来。
  - `D11`～`D13` 的矩阵没有覆盖“`gc` 调用结果再取字段，作为实参或接收者”这种形态。
  - fuzz 没有生成带副作用的 `gc` 构造函数。
- **与前几轮的关系**：RR1 和 RR3 是影子计划“没有消费”，RR4 是守卫发射“重复求值”，机制不同。但三者都属于 C99 `gc` 代码生成的健全性问题，并且已经连续三轮在复核时出现。

### 3.2 `D403`（降级层基线既有；C99 形态随本单出现）：`gc` 右值临时值只被取字段时，计划漏发临时根

- **现象**：先看 jrt。`Node` 可追踪时，下列写法在 jrt 默认档报 `GC_AUDIT_MISSED_ROOT`，持有槽为 `temp[k].<临时>`：
  - `val a: i64 = mk(3).id + mk(4).id`（`u4`）
  - `mk(3).id + peek(mk(4))`（`u6`）
  - `mk(3).label.len() + mk(4).id`（`v03`）
  - `if mk(3).id > 0 { a = peek(mk(4)) }`（`v04`）

  merge-base 基线 jrt **1:1 复现**。

  再看 C99。C99 忠实执行了这份缺根的计划：`u4` 的 `main` 根本没有影子帧，也没有重复求值。循环版（`t01_binop`、`t11_field_of_temp`、`L03`、`L04`）在 C99 默认档报 `gc double release on DEAD object`。

  下列写法正常：`peek(mk(3)) + peek(mk(4))`、`mk(3).get() + mk(4).get()`、分成两条语句、`peek(mk(3)) + mk(4).id`。
- **归属**：根因在共用降级层 `backend/lower/gc_roots.ts` 生产 `tempRootByExpr` 的那一端，基线就已存在，与 RR4 无关。但它在本单新交付的 C99 `gc` 域上表现为真实的内存错误。本单本轮已经改过 `gc_roots.ts`（+48 行），顺带修复的成本不高。
- **台账**：已登记 [`D403`](../ledger/compiler.md#d403)（🔴 Major，开放）。按“基线既有、根因独立”的口径，**不计入** `soundness_defects`，但是否并入本单修，请用户一并裁定。

## 4. 撤回变异

| 变异（`/tmp` 整树副本，已删除） | 结果 |
| :-- | :-- |
| `anchorTempRootIfPlanned` 命中计划后直接返回、不锚定 | `domains_modules_tests` 中 `D04`/`D11`/`D12`/`D13` 编译期报 `GC_SHADOW_PLAN_UNCONSUMED`，变红 |

实施方记录的 CT-1/CT-2 编译期守卫自证，以及 11 刀撤回变异（`M-RR3a`～`d`、`M-D402a`～`d` 等），没有逐刀重做。本刀与实施方记录的结论一致。

## 5. 修法性质

- RR3：根本解决。
- 穷尽守卫：根本解决，但只能发现“漏锚定”，发现不了“重复求值”和“计划本身缺根”。
- `D402`：根本解决。
- `patch_census` 增量 +1/+1 都已核实不是补丁形态，见 §1。没有在用临时措施。
- RR4 所在的守卫发射代码（第 3056、3543 行）是首轮就有的写法，不是本轮的补丁。

## 6. 判定

- **硬熔断**：这是第 3 轮返工复核，仍有本单范围内的健全性缺陷 RR4。jrt 干净通过的程序，C99 默认构建出现二次释放，副作用也被重复执行。不能放行。
- **建议的返工内容**（RR4 是局部修复，根因清楚）：
  - 三处守卫（`emit_expr.ts` 的 `call_arg` 与 `method_recv`，`emit_stmt.ts` 的 `for_iter`）一律复用已求值的子表达式结果，不再对 `peeled.gcExpr` 二次 `emitExpr`。
  - 在 `verifyShadowPlanClosure` 里加一条：同一 AST 节点被 `emitExpr` 两次时失败关闭。
  - 把 `RW08` 纳入 `D13` 对拍矩阵（带副作用计数器 + 默认档循环）。
- **`D403`**：若并入本单，在 `gc_roots.ts` 补上“仅被取字段的 `gc` 右值临时值”的临时根，并在 `gc_lower_tests` 加计划锁，把 `RW09` 纳入对拍。

### 建议的选项

| 键 | 内容 | 去向 |
| :-- | :-- | :-- |
| A（推荐） | 退回实施，同批修 RR4（三处守卫复用已求值结果 + 重复发射失败关闭）与 `D403`（降级层补临时根），`RW08`/`RW09` 纳入对拍矩阵 | `IMPLEMENTING` |
| B | 退回实施，只修 RR4；`D403` 留在台账另排单。C99 上 `mk(3).id + mk(4).id` 这类写法仍会二次释放，与 jrt 的审计违例同源 | `IMPLEMENTING` |
| C | 暂停本单，C99 `gc` 代码生成另立专项做系统性对抗 | `HOLD` |

## 7. 台账与 todo

- 新登记 [`D403`](../ledger/compiler.md#d403)。
- `D402` 本轮复核已根治，但单子没有收尾，所以不追加“已验收”。
- `D79`/`D138` 本轮不关闭。
- `D399`～`D401` 仍开放。
- `todo.md` 不勾。

## 8. 需留意事项（告知）

- RR4 在**默认构建**下就会触发，只要写法是“`gc` 函数调用结果取字段后作实参或方法接收者”，例如 `f(mk(i).id, ...)`、`mk(i).label.len()`。此外还会让构造函数的副作用执行两次，不只是内存问题。
- `D403` 在基线 jrt 上就会报审计违例，属于共用降级层的既有缺口。fuzz 至今没有生成过这种形态，门禁覆盖面需要补上。
- `verifyShadowPlanClosure` 只能发现“漏锚定”，查不出“重复求值”和“计划缺根”。

## 9. 流程摩擦

无。
