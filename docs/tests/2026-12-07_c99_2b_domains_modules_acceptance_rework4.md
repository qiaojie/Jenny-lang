# C99-2b 四类高级存储域与多模块：第 4 轮返工复核报告

- **任务**：`T-20261207-c99-2b-domains-modules`（批次 `B-20261207-c99-2b-domains-modules`）
- **验收方 / 日期**：`claude-acceptance`，2026-12-08
- **验收对象**：`be90cf99`（验收 worktree 起点 `30c77ea0`）
  - 返工代码：`58172055`
  - 记录：`8bac7a67`
- **背景**：用户裁定 Q3 选 A，要求退回实施，同批修两项：
  - RR4：三处守卫复用已求值结果，重复发射时失败关闭；
  - `D403`：在降级层补临时根。

  同时把 `RW08`、`RW09` 纳入对拍矩阵。
- **基线**：merge-base 只读副本 `/tmp/jenny_orch_export_k0hjbO`
- **前序报告**：[首轮](./2026-12-07_c99_2b_domains_modules_acceptance.md)、[第 1 轮](./2026-12-07_c99_2b_domains_modules_acceptance_rework.md)、[第 2 轮](./2026-12-07_c99_2b_domains_modules_acceptance_rework2.md)、[第 3 轮](./2026-12-07_c99_2b_domains_modules_acceptance_rework3.md)
- **留出探针**：[`2026-12-07_c99_2b_domains_modules_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)，本轮新增 `RW11`～`RW14`
- **结论**：**已验收**（`PASS_WITH_NOTES`）
  - 本单修复合格，本单范围内的健全性缺陷为 0。
  - 新登记 3 条基线既有、根因独立的台账：`D404`、`D405`、`D406`。

## 1. 门禁事实

门禁数字由主控提供，本轮没有重跑。

| 项 | 实测 |
| :-- | :-- |
| `regress --full` | 49/49（复用 PREFLIGHT `53441615`；`E16x --full` 本次实跑通过，3193 条 × 5 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `S=78 F=29 T=5 R=243 W=122(+1) K=47 G=12` |
| `impact_scan` | 可比文件 8532 个，预测外变化 0 |
| fuzz | 种子 `257757009`：健全性缺陷 0/0；`--gc-fault` 种子 `257757010`：0/0；GC 审计 0，R5b 0 |
| `formal_check` | 未触发（复用 PREFLIGHT 判定） |

验收线复跑：

- `domains_modules_tests`：14/14，41.9 s。
- `gc_lower_tests`：31/31。
- 实施方报的 `RW08`/`RW09`/`RW10` 共 39 个探针，验收线也全部复跑，结果吻合。

`patch_census` 增量核对：验收线以基线副本为对照实跑，W+1 来自 `gc_roots.ts` 的 `switch (pat.kind)`。它是上一轮已核实的“消费型 `own` 模式判定”：模式是封闭和类型，穷尽遍历是正规写法。上一轮误计的 R+1，本轮因注释改写已消失。

## 2. Q3 落实情况复核

| 项 | 复核 | 修法性质 |
| :-- | :-- | :-- |
| RR4：守卫二次求值 | **已根治**。<br>· `call_arg`、`method_recv`、`for_iter` 三处守卫改为从 `emittedExprVals` 取已求值的基址，缺失时抛 `GC_GUARD_BASE_NOT_EMITTED`；代码中 `emitExpr(ctx, *.peeled.gcExpr)` 已无残留。<br>· `verifyShadowPlanClosure` 对同一节点被重复发射的情况抛 `GC_EXPR_DUPLICATE_EMIT`。<br>· `RW08`（含 `xmod`）四档全过，副作用计数都等于 1。<br>· 新增 `RW13` 共 11 种守卫形态（字段的字段、字段下标、`len()`、`for` 迭代字段的字段、条件等），带计数四档全过。<br>· `RW14` 五维包也通过：`.jni` 配对、三个同名异源 `Node`/`mk`、模块限定、成员导入，C99 三档全过，计数 2400 | 根本解决。复用唯一的一次求值；重复发射时编译期失败关闭，以后任何新守卫点再犯都会被拦下 |
| `D403`：只被取字段的 `gc` 右值临时值漏根 | **已根治**（本台账描述的范围内）。<br>· `gc_roots.ts` 沿求值顺序传播 `hasLaterSafepoint`。对 `FieldExpr`/`OptChainExpr`/`IndexExpr`/`UnaryExpr(*)` 这类匿名临时宿主，只要后面还有安全点就登记 `tempRootByExpr`；后面没有安全点时不增加槽位。<br>· `RW09` 全部通过，jrt 在新树上不再报漏根。<br>· 新增 `RW11` 共 19 种位置四档全过（`n10` 例外，见 §3.1）。<br>· 赋值覆盖时 drop 钩子分配的 `RW12/q3` 也通过 | 根本解决。修在计划的生产端，jrt 与 C99 共用同一份计划。残余缺口见 §3.3 |
| `D402`、RR1～RR3 回归 | `RW01`、`RW04`～`RW07`、`H08` 全部回放，四档全过。jrt 对 `clos`/`d1` 报 `unrunnable`、对 `s1` 报 `timeout`，都是既有限制，与前几轮一致 | — |
| `D79` / `D138`：jrt 结构体记录模式 | `H03`、`H04`、`H06`、`RW02` 回放：jrt 与 C99 的 `live_allocs` 均为 0。`H03` 有 3 项 `unrunnable`，是带参数函数构造不出实参，基线相同；其 `main` 通过。`D10` 套件通过 | 根本解决（前几轮已核） |

## 3. 本轮新发现（均为基线既有，根因与本单独立）

### 3.1 `D404`：C99 返回局部可变 `Vec` 后二次释放

- **现象**：`var v: Vec<i64> = Vec.new()` 后 `v.push(i)`，再 `return v`（不写 `own`），在 ASan 下报 `attempting double-free`。生成的代码先把局部拷进返回临时值，再按 `_alive` 析构局部。下列写法正常：
  - 空 Vec：`free(NULL)` 掩盖了问题；
  - `val` 局部；
  - `return own v`；
  - `String` 局部加 `push_str`。
- **基线**：`m3`、`m_heap`、`m_plain` 在 merge-base 基线 C99 上 1:1 复现，属 C99-2a 既有问题，与 `gc` 无关。
- **与本轮探针的关系**：`RW11/n10_index_temp` 的辅助函数正好是这种写法，所以 ASan 报错。改成 `return own v`（`n10b`）后四档全过，可见 `gc` 临时根本身没有问题。
- **处理**：登记 [`D404`](../ledger/compiler.md#d404)（🔴 Major，开放）。不计入 `soundness_defects`。

### 3.2 `D405`：C99 对用户 `@operator` 方法失败关闭

- `@operator("==")`、`@operator("[]")` 在 C99 上报 `MONO_METHOD_NOT_FOUND`，jrt 正常。基线相同。
- 这是能力缺口，并且失败关闭，不是健全性问题。
- 已登记 [`D405`](../ledger/compiler.md#d405)（⚪ 能力缺口）。

### 3.3 `D406`：降级层安全点判定漏掉用户 `==` / `!=` / `[]` 算符调用

- **现象**：算符体内会分配 `gc` 时，下面两种写法里只被取字段的临时值没有入根，jrt 默认档与压力档报 `GC_AUDIT_MISSED_ROOT`：
  - `return mk(i).id + b[1] + 1`（`RW12/q1`，用户 `[]`）；
  - `if mk(i).id >= 0 && k1 == k2`（`RW12/q2`，用户 `==`）。
- **根因**：`gc_roots.ts` 的 `mayHitSafepoint` 有两处遗漏：
  - 判定 `BinaryExpr` 是否为用户算符时，显式排除了 `==` / `!=`；
  - 对 `IndexExpr` 只递归子表达式，不判断目标类型是否带 `@operator("[]")`。

  这个判定函数和排除写法在 merge-base 基线里原样存在。`D403` 的修复依赖它给出的 `hasLaterSafepoint`，所以覆盖不到这两类情形。
- **为什么不算本单健全性缺陷**：
  - 判定函数是基线既有的独立缺口，不是本单的生产端修法写错。
  - 在本单交付的 C99 上，`D405` 让用户算符直接失败关闭，所以现在不可达。
  - jrt 报的是审计违例，jrt 本身不会发生内存错误。
- **风险提示**：`D405` 落地时必须先修或同批修 `D406`，否则 C99 上会出现真实 UAF。已写进两张卡片的关闭条件。
- 已登记 [`D406`](../ledger/compiler.md#d406)（🔴 Major，开放）。

## 4. 撤回变异（`/tmp` 整树副本，已删除）

| 变异 | 结果 |
| :-- | :-- |
| 实参守卫恢复对 `peeled.gcExpr` 的二次 `emitExpr` | `D04`、`D14` 编译期报 `GC_EXPR_DUPLICATE_EMIT`，变红 |
| 撤回 `gc_roots.ts` 中 `FieldExpr`/`OptChainExpr` 宿主的 `ensureTempRoot` | `gc_lower_tests` 30/31（#31 失败）；`domains_modules_tests` 13/14（`D14` 失败）；`RW11/n01` 在 C99 默认档报 `gc double release on DEAD object`；均变红 |

实施方记录的 `M-RR4a`、`M-RR4b`、`M-D403a` 三刀，与上表结论一致。

## 5. 修法性质汇总

| 项 | 性质 |
| :-- | :-- |
| RR1 | 根本 |
| RR2 | 根本 |
| RR3 | 根本 |
| RR4 | 根本 |
| `D402` | 根本 |
| `D403` | 根本 |
| `D79` / `D138` | 根本 |

- 没有临时措施。
- `patch_census` 仅 W+1，已核实不是补丁形态。

## 6. 判定与收尾

- **判定**：本单范围内的健全性缺陷为 0。新发现的 3 条经基线实测都属既有问题，根因与本单独立，不阻塞本单目标，因此给 `PASS_WITH_NOTES`。
- **台账收尾**：`D79`、`D138`、`D402`、`D403` 的总览状态改为“已验收”，状态轨迹追加“→ **已验收（根本，报告 2026-12-07_c99_2b_domains_modules_acceptance_rework4.md）**”。`D403` 的轨迹里注明了 `D406` 残余。
- **新登记**：`D404`、`D405`、`D406`。
- **仍开放**：`D399`、`D400`、`D401`（前几轮登记，基线既有）。
- **todo**：`docs/plan/todo.md` 的 C99-2b 条目已勾选。
- **提案**：交接单写明“落地的提案：无”，不涉及提案状态。

## 7. 需留意事项（告知）

- 新登记 `D404`（🔴）：C99 上 `var` 局部 `Vec` 写入后 `return v` 会二次释放。这是 C99-2a 既有问题，写法很常见，建议优先排期。
- 新登记 `D405`（⚪）：C99 不支持用户 `@operator` 方法调用，失败关闭。
- 新登记 `D406`（🔴）：降级层安全点判定漏掉用户 `==`/`!=`/`[]` 算符。jrt 会报漏根，C99 当前因 `D405` 不可达。**`D405` 落地前必须先修 `D406`**。
- `D403` 已按卡片描述的范围根治并关闭。用户算符形态的残余由 `D406` 跟踪。
- jrt 在默认档跑 2400 次分配的跨模块循环会超时（`RW14`），`s1` 同样如此，属 jrt 性能限制。

## 8. 流程摩擦

无。
