# C99-2b 四类高级存储域与多模块：第 2 轮返工复核报告

- **任务**：`T-20261207-c99-2b-domains-modules`（批次 `B-20261207-c99-2b-domains-modules`）
- **验收方 / 日期**：`claude-acceptance`，2026-12-07
- **验收对象**：`a2b19937`（返工代码 `19e4405c`，记录 `d98ba894`）
- **基线**：merge-base 只读导出副本；首轮提交 `d41441aa`、上一轮 `a116d59c` 的 `/tmp` 导出副本仅作对照，已删除
- **前序报告**：[首轮](./2026-12-07_c99_2b_domains_modules_acceptance.md)、[第 1 轮返工复核](./2026-12-07_c99_2b_domains_modules_acceptance_rework.md)
- **留出探针**：[`2026-12-07_c99_2b_domains_modules_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/README.md)，本轮新增 `RW05`～`RW07`
- **结论**：**待用户裁定**（硬熔断：复核轮仍有本单范围内的健全性缺陷，不能放行；同类问题第二轮复发，须写结构方案）

## 1. 门禁事实

门禁数字由编排器提供，本轮没有重跑。

| 项 | 实测 |
| :-- | :-- |
| `regress` | 49/49（沿用 `19e4405c`）；`E16x` 通过，84.9 s |
| `regress --catalog` | 一致 |
| `patch_census` | `S=78 F=29 T=5 R=243 W=121 K=47 G=12`，增量 0 |
| `impact_scan` | 可比文件 8532 个，预测外变化 0 |
| fuzz | 种子 `257757005`：健全性缺陷 0/0；`--gc-fault` 种子 `257757006`：0/0；GC 审计 0，R5b 0 |
| 本单套件（验收线复跑） | `node compiler/tests/c99/domains_modules_tests.ts`：10/10，46.1 s |

## 2. 上一轮必改项复核

| 项 | 要求 | 复核 | 修法性质 |
| :-- | :-- | :-- | :-- |
| RR1 | C99 消费 `FnShadowPlan.nullifyPoints` 与 `ownConsumedArgExprs`；作用域退出时先 drop，再把影子槽置 `NULL` | **已落实**。`RW01_shadow_dead_slot/` 全部 8 个探针、`RW04/r05.jn`、`H08/g1.jn`、`H08/s1.jn` 在 `--gc-audit=stress` 和 ASan/UBSan 下都通过，`live_allocs=0`。验收线撤回作用域退出的置 `NULL`（`emit_stmt.ts` 第 118 行）后，套件 9/10，`D04` 报 `GC_AUDIT_DANGLING_ROOT`，所以测试是有效的 | 根本解决：消费 lower 层计划，后端不另做存活分析。**消费仍不完整**，见 §3.1 |
| RR2 | `emit_expr.ts` 三处变体 `declKey` 兜底改为失败关闭 | **已落实**。用户枚举的无载荷、记录、元组三类构造，缺 `declKey` 时都抛 `ENUM_MISSING_DECL_KEY`，只有内建 prelude 名字豁免。实施方的撤回变异 RR2-M3 让 `D07`/`D10` 变红 | 根本解决 |

`patch_census` 增量 0，本轮没有新增补丁。

## 3. 本轮新发现

### 3.1 RR3（本单范围，健全性）：C99 不消费 `FnShadowPlan.tempRootByExpr`，`gc` 右值临时值作实参时漏根，默认档就会 UAF

- **规范**：RT-Vol.4 §3.1 要求分配安全点上所有活跃的 `gc` 引用都在影子帧或复合根里。§5 要求 C99 代码生成器消费 `lowerModuleGc()` 产出的 `FnShadowPlan`。`tempRootByExpr` 是这个计划里的“临时值根槽”映射。
- **代码事实**：`grep -rn tempRootByExpr compiler/src` 只在 `backend/lower/gc_roots.ts`（产出）和 `backend/js/gen.ts:1015`（JS 后端消费）出现，`backend/c99/` 里没有任何消费点。生成的 C 代码里，`main` 的影子帧声明了 1 个槽，但实参临时值 `__fr.s0_call` 从未执行 `__jn_gc_shadow_set`。
- **运行时语义**：`__jn_gc_collect_cycles`（`runtime/c99/rt_gc.c`）只从影子根和复合根出发标记，然后清扫所有白对象，不看 `rc`。在分配安全点（`gc_alloc_impl`，可追踪对象数 > 0 且达到阈值）上，未入根的临时值会被当作垃圾回收。
- **实测**（`RW05_temp_arg_root/`；jrt 同档位全部通过）：

| 探针 | 写法 | 档位 | 结果 |
| :-- | :-- | :-- | :-- |
| `c1` | `sink(mk(9))`（`own` 形参） | `--gc-audit=stress` | `GC_AUDIT_MISSED_ROOT` |
| `c3` | `peek(mk(9))`（只读形参） | `--gc-audit=stress` | `GC_AUDIT_MISSED_ROOT` |
| `c4` | `val g = mk(9); sink(own g)` | `--gc-audit=stress` | 通过 |
| `e3` | 循环 3000 次 `pair(mk(i), mk(1))`，`Node` 含 `gc? Node` 字段 | **默认档** | **`[jenny_rt] internal error: gc UAF on DEAD object at e3.jn:3:63`** |

- **对照**：首轮 `d41441aa` 上 `c1`/`c3`/`e3` 同样复现。merge-base 基线的 C99 不支持 `gc`（`DOMAIN_DEFERRED_TO_C99_2B`），所以这是**本单引入**的问题，前两轮验收都漏掉了。上一轮我把 RR1 的消费范围只写成 `nullifyPoints` 与 `ownConsumedArgExprs`，没有逐字段核对 `FnShadowPlan`，这是验收线的疏漏。
- **为什么门禁没拦住**：`D04` 的压力用例只覆盖先绑定再使用的写法。fuzz 生成器没有生成“多个 `gc` 右值实参且对象可追踪”的组合。

### 3.2 D402（`String` 形态基线既有；`gc` 形态随本单出现，健全性）：可空模式 `own` 绑定转交后，源可空槽被二次释放

- **现象**（`RW06_nullable_own_move/`；检查器零诊断，jrt 全部通过）：

| 探针 | 写法 | 待验 `a2b19937` | merge-base 基线 |
| :-- | :-- | :-- | :-- |
| `o1` | `gc? Node`；`if o is some(x) { sink(own x) }` | `gc double release on DEAD object at <drop>` | C99 不支持 `gc` |
| `o3` | 同上，写成 `some(own x)` | 同 `o1` | 同上 |
| `o2` / `o4` | `peek(x)`；先 `val y: gc Node = x` 再 `sink(own y)` | 通过 | 同上 |
| `q1` / `q2` | `String?`；`some(own x)` / `some(x)` 后 `takes(own x)` | ASan `heap-use-after-free` | **同样 ASan `heap-use-after-free`** |
| `o5` / `q3` | `String` 绑定转入 `val`；`heap? Node` + `takeh(own x)` | 通过 | — |

- 压力档下同一形态在后续分配点报 `GC_AUDIT_DANGLING_ROOT`（`RW07/one_opt.jn`），首轮 `d41441aa` 同样复现。
- **归属判断**：根因在 C99-2a 已有的“可空模式绑定被 `own` 转交后，源槽存活标记没有失效”，`String` 形态 1:1 复现可以证明。`gc` 形态是同一根因在本单新增的 `gc` 域上的表现。已登记台账 [`D402`](../ledger/compiler.md#d402)（🔴 Major，开放），修在本单还是另立单，请用户裁定。

### 3.3 其他

- `RW07_shadow_plan_matrix/` 中，重绑定、移入结构体、闭包 `own` 捕获、形参移交、循环回调、`for` 循环 6 种形态在压力档都通过。只有 `one_args`（命中 §3.1）和 `one_opt`（命中 §3.2）失败。
- jrt 对闭包 `own` 捕获非堆函数的 `clos` 报不可执行，这是 jrt 既有限制，与本单无关。C99 运行通过。

## 4. 撤回变异

| 变异（`/tmp` 导出副本，已删除） | 结果 |
| :-- | :-- |
| 注释掉 `emit_stmt.ts:118` 作用域退出的影子槽置 `NULL` | 套件 9/10，`D04` 报 `GC_AUDIT_DANGLING_ROOT`（`gc_dead_slots.jn:16:24`），变红 |

实施方记录的 RR1-M1、RR1-M2、RR2-M3 与上表一致，没有再重复做。

## 5. 修法性质与补丁

- RR1：根本解决，但对 `FnShadowPlan` 的消费没有覆盖全部字段，`tempRootByExpr` 漏掉了。
- RR2：根本解决。
- `patch_census` 增量 0；没有在用临时措施。

## 6. 判定

- **硬熔断**：这是第 2 轮返工复核，仍有两项本单范围内的健全性缺陷（§3.1 默认档 UAF；§3.2 `gc` 形态二次释放），不能放行。
- **铁律 5（同类复发）**：首轮返工的 RR1（`nullifyPoints` 未消费）和本轮的 RR3（`tempRootByExpr` 未消费）属于同一类问题：C99 对 `FnShadowPlan` 的消费不完整。这已经连续两轮复发，按规定应先写结构方案，等用户确认后再动手，不再按逐项补丁返工。
- **建议的结构方案要点**（供设计阶段参考，不在本报告范围内实施）：
  1. C99 发射器对 `FnShadowPlan` 逐字段消费（`directSlots`、`nullifyPoints`、`ownConsumedArgExprs`、`tempRootByExpr`），并加一项穷尽性守卫：新增或未消费的字段在编译期或单测里失败关闭。
  2. 用同一组探针矩阵做 C99 与 jrt 的压力档对拍：`RW01`、`RW05`～`RW07`，再加多个 `gc` 右值实参、可追踪对象、可空模式转交等维度。
  3. 同批修复 `D402`：`String?` 与 `gc?` 两种形态，`some(x)` 与 `some(own x)` 两种写法。

### 建议的选项

| 键 | 内容 | 去向 |
| :-- | :-- | :-- |
| A（推荐） | 先出结构方案（逐字段消费 `FnShadowPlan` + 穷尽守卫 + 对拍矩阵），同批修复 RR3 与 `D402` 的两种形态，再进入实施 | `DESIGNING` |
| B | 不写结构方案，直接第 3 次返工，修 RR3 与 `D402` 的 `gc` 形态（`String` 形态留在台账） | `IMPLEMENTING` |
| C | 暂停本单，等 C99 影子计划消费另立专单 | `HOLD` |

## 7. 台账与 todo

- 新登记 [`D402`](../ledger/compiler.md#d402)。
- `D79`、`D138` 维持“已修，待独立验收”，本轮不关闭。
- `D399`、`D400`、`D401` 仍开放。
- `todo.md` 中的 C99-2b 条目不勾。

## 8. 需留意事项

- RR3 的 UAF 在**默认构建档**（`JENNY_RT_GC_MODE=3`）下就能触发，不需要审计开关。只要实参中有两个 `gc` 右值，并且对象类型可追踪，就会命中。影响面比上一轮的死槽问题更大。
- 前两轮验收都漏掉了 RR3。验收线今后核对“消费计划”类修复时，要对计划结构体逐字段 grep 消费点。

## 9. 流程摩擦

无。
