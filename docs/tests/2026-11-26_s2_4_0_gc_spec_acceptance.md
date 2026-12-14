# S2.4-0 GC 规范与真值源前置：独立验收报告

- **任务**：`T-20261127-s2-4-0-gc-spec`（批次 `B-20261127-s2-4-0-gc-spec`）
- **验收线**：`claude-acceptance`，2026-11-27
- **验收对象**：`6ffa8e5a`（任务分支合并基准 `origin/develop` `580e16bc` 后的 Merge commit；实施提交 `b1de9c4a`）；对照基线 merge-base `580e16bc`（只读副本 `/tmp/jenny_orch_export_9ddZ8Z`）
- **结论**：**已验收**（附告知事项，新登记台账 `G-43`、`G-44`，不计入本单健全性缺陷）

## 1. 门禁实测（主控在导出副本上实测，照录）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **41 / 41 通过**（E1 四方一致；E2 `144 码 / 28 别名 / 26 panic 名`；E16 `2426` 条 run `2397/2397`、gap 25 误报 0、known 4；E16x 6 遍交叉校验差异 0；E19 tsc 0 错误；E23 / E24 健全性缺陷 `0 / 0`；E26 `56 类 / 3 错误 / 50 常量 / 352 方法`；E34 被接受单元 capability 跳过 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `S 51 / F 21 / T 7 / R 298 / W 111 / K 38 / G 9`；本单 `compiler/src/` 只改了生成物（`registry.gen.ts`、`builtins.gen.ts`、`builtins_ast.gen.ts`、三份文法生成物），没有手写逻辑，补丁计数没有来自本单的增量 |
| `impact_scan` | 可比文件 5711 个，预测外变化 **0** 处（预测为空清单） |
| 新种子 `fuzz` | 种子 `158392000`，退出码 0，健全性缺陷 `0（内存）/ 0（类型）`，R5b 不可达语句没有增加 |

实施日志里的数字核对：`regress` 41/41 与主控实测一致；diag 计数“142 码 / 26 故障名”是合并前的数字，合并 P-29（`E0116`/`E0117`）后实测为 144 / 26，合并解冲突时已同步进单测；`impact_scan` 双模式零变化，与主控默认模式实测、与验收线 `--allow-vnext` 抽样（§3 H05～H08）一致；8 份第 0 步示例在 `--allow-vnext` 下 0 诊断、默认门禁下只报 `E0109`（验收线重跑，逐份数字与日志 §6.2 一致）。

## 2. 合并解冲突清单（Merge commit `6ffa8e5a`）

| 文件 | 冲突原因 | 处理依据 |
| :--- | :--- | :--- |
| `compiler/src/grammar/jenny_grammar.spec.ts` | 本单和基准都改了 next/00 正文，两边文件头里记录的真值源 sha 不同（本单 `4e9eb44030c5`，基准 `c7cf6012fa1c`） | 生成物，不手改：用合并后的 next/00 跑 `grammar-sync` 重新生成（sha `0fbf0882f597`）。和基准版相比只差文件头这一行，说明本单没动产生式 |
| `compiler/src/syntax/index.gen.ts` | 同上 | 同上，`grammar-sync` 重新生成 |
| `compiler/GRAMMAR_CHECKLIST.md` | 同上；另外基准的 P-29 新增了 2 条产生式 | `grammar-sync` 重新生成；产生式 144 条（基准 P-29 新增 `PackGenericParam`、`TuplePattern`） |
| `compiler/src/sema/builtins_ast.gen.ts` | 两边都改了内建蓝图：本单改 `marker.jni`/`domains.jni`，基准改 `scalars.jni` | `builtin-sync` 重新生成，并回填 next/10；`builtin-check` 零漂移（56 类 / 3 错误 / 50 常量 / 352 方法） |
| `compiler/tests/diagnostics/run_tests.ts` | 两边都改了计数快照：本单 142 码 / 26 故障名，基准 141 码 / 25 故障名（merge-base 是 139 / 25） | 手写测试，合并保留双方语义：本单 +3 码（`E0353`/`E0520`/`W0308`）+1 故障名，基准 +2 码（`E0116`/`E0117`），码号不重叠，结果为 144 码 / 退役 15 / 28 别名 / 26 故障名；备注里两边来源并列；`landing` 表保留本单 3 码的“已分配”断言 |

合并后实测：四个 `*-check` 零漂移，compiler `tsc` 0 错误，诊断单测 23/23，语法自检 17/17，默认 `regress` 41/41。其余文件（next/08、next/10、core/01、core/02、next/00、next/01、proposal/README、spec_gap_ledger 等）由 Git 自动合并；按编号查过 G-/D- 台账，没有重号。

## 3. 留出探针（五维映射；脚本与输入见 [`2026-11-26_s2_4_0_gc_spec_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/)，`run_probes.sh <基线> <待验>` 逐格复现）

本单只改规范与真值源，编译器里唯一会被用户代码观察到的变化，是 `FaultCode` 多了一个变体；`gc` 新登记的条目都在 `E0109` 门禁之后。所以五维探针用在 `FaultCode` 新变体的各条入口上，并另外核对门禁内外 `gc` 写法有没有泄漏。

| 编号 | 维度 | 构造 | 基线 `580e16bc` | 待验 `6ffa8e5a` | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H01 | 本作用域 | `FaultCode.GcCycleLeakDetected.name()`、`==`/`!=`、`hash()` 与带通配的 `match` 取值；另有一条故意必败的对照用例 | 6 × `E0339`（没有该变体） | run 2 项：正例通过，对照用例按设计 fault（证明断言能区分对错） | ✅ |
| H02 | 本作用域（反例） | 列满原 15 个变体、不写通配的穷尽 `match` | 零诊断 | `E0337_NON_EXHAUSTIVE_MATCH` | ✅ 符合预期：P-04 Q5 要求 `FaultCode` 和 next/08 §4 一一对应，新增变体后旧的穷尽 `match` 会被拒（告知 §6 第 3 条） |
| H10 | 成员导入 / 别名 | `type F = FaultCode`，经 `F` 取变体、作形参调 `.name()` | 2 × `E0339` | run 1/1 通过 | ✅ |
| H09 | 配对 `.jni` / `.jn` | 蓝图 `pub fn fault_tag(c: FaultCode) -> i64` 加 `jenny_test` 两条，实现里用 `match` 臂接新变体 | 2 × `E0339` | run 2/2 通过 | ✅ |
| H03 | 同名异源 / 遮蔽 | 用户枚举 `MyFault.GcCycleLeakDetected`，以及形参名 `GcCycleLeakDetected` | 1/1 通过 | 1/1 通过 | ✅ 两边一致 |
| H04 | 同名异源（内部关联名） | 用户自定义 `struct GcRef`、`struct GcWeak` | 1/1 通过 | 1/1 通过 | ✅ 内部关联名没有漏进用户命名空间 |
| H05 | 门禁（默认） | `fn f(g: gc Node) -> gc(weak) Node { return g.weak() }` | 2 × `E0109` | 2 × `E0109` | ✅ 门禁没有松动 |
| H05′～H08 | 门禁（`--allow-vnext`） | `g.weak()`、`w == null`、`w.is_alive()`、`w.upgrade()`、`g.clone()`、`g == h`、`gc(weak)? Node`、`W?`（`type W = gc(weak) Node`）、`gc(weak) dyn Eq`、`g.nonexistent(1, 2)` | 全部零诊断 | 全部零诊断 | ✅ 两边逐格一致：登记没有改变 vnext 旁路下的行为（`E0353` 是已分配，检查随 `S2.4`；`D297` 方法零检查仍开放，随 `S2.4`） |

## 4. 撤回变异（在 `/tmp` 的完整副本上做，做完已删除）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| M1 | 删掉 `marker.jni` 里的 `GcCycleLeakDetected` 变体（不重跑 sync） | **变红**：`builtin-check` 报 `FaultCode` 与 next/08 §4 `PANIC_LEVELS` 不一致（缺 `GC_CYCLE_LEAK_DETECTED`），两份生成物也报漂移；随后 `builtin-sync` 也因为一一对应校验失败而拒绝生成 |
| M2 | 删掉 next/08 §4 的 `GC_CYCLE_LEAK_DETECTED` 行，再跑 `diag-sync` | **变红**：`diag-check` 本身还是通过（25 panic 名），但 `builtin-check` 报一一对应违规，诊断单测 `reg.panics.length` 实际 25、期望 26 |
| M3 | 把 `E0353` 状态从“已分配”改成“现行”，再跑 `diag-sync` | **变红**：诊断单测 `landing` 断言 `E0353` 实际“现行”、期望“已分配” |
| M4 | 从 `domains.jni` 整块删掉 `GcWeak<T>` 登记（结构体、`impl` 和文档表行），再跑 `builtin-sync` | **仍然全绿**：`builtin-check`、内建单测 31/31、诊断单测 23/23、规范语料 2397/2397，H06 / H07 也一样。原因是第 2 阶段 `vnext` 条目不会生成进 `builtins.gen.ts`（和 `arena` 族一样），检查器在门禁内也不读它们。本单范围是“只登记、不实现”，这是预期结果，不判漏测；但这意味着 `gc` 两条登记现在只有 sync 漂移检查在守，`S2.4` 放开门禁时要补行为锁（告知 §6 第 4 条） |

## 5. 逐项审阅与修法性质

本单是规范变更 A 级（已拍板）的落卷单。我把排雷文档 §6、§9.2 的原文和 P-04 附录 C，逐条对照了 next/03、core/02、core/00、core/01、core/04、core/05、next/00、next/01、next/02、next/05、next/08、surface/02、runtime/04 的改动，以及 `domains.jni` / `marker.jni`。

| 拍板 | 落点（已核对） | 性质 |
| :--- | :--- | :--- |
| W2-1 | next/03 §12 页首加了 v0.2 单线程口径：`main` 正常 / 错误返回、未捕获的可恢复故障、`jrt` 每个用例一个域；runtime/04 §4 同步 | 根本（规则唯一定义处：next/03 §12） |
| W2-2 | next/03 §2.2 第 3 条、core/05 §7 第 6 行：v0.2 一律 retain / 登记；写明 `REFCOUNT_OVERFLOW` 边界处可能差一次 `rc++` | 根本 |
| W2-3 | core/05 §7 第 16 行删掉“候选”，M-K3-06 定为已定规则 | 根本 |
| W2-4 | next/03 §3.1 第 1、4、5 条写成条文；附录 B 第 5、6 条关闭，第 2、3、4、7、10、11 条标为实测档 | 根本 |
| W2-5 / Q5 / Q6 | `GcRef<T>`（不加 `Boxable`，`SharedValue ∧ NeedsDrop`）、`GcWeak<T: Boxable>`（`TrivialCopy`，内建 `null`，`Default`）；方法闭集 `weak`/`clone`/`eq`/`hash`、`upgrade`/`is_alive`/`eq`；`Eq + Hash` 给强引用，弱引用只给 `Eq`。`gc(weak) U ∈ ArenaStorable` 与 next/04 §6.2 基例一致 | 根本；`weak()` 的 `Boxable` 前提只写在备注、没进签名，见 `G-44` |
| W2-6 / P-04 | next/03 新增 §13（三档、跨包 ABI 与缓存键、$G_S$ 含 `handle(own)`、Q8 范围、第 5 步检出、发布裁剪与差异契约）；surface/02 §4.3 `[build]`；core/00 A10 受控例外、A13 衔接、域表；next/05 跨界环；next/08 `E0520`/`W0308`/`GC_CYCLE_LEAK_DETECTED`。逐条对照 P-04 §3.1～§3.5 与附录 C Q1～Q8，没有超出 | 根本 |
| W2-8 | runtime/04 草案 v2：`cyclic`/`rc`/`flags`/`GC_CYCLE_LEAK_DETECTED`，`KA` 是保活、`KB` 是访问登记（和 core/05 第 6、7 行一致），§4 七步序和 next/03 §12 一致；关 `G-42` | 根本 |
| W2-9 / W2-10 / W2-11 | 实施计划 S2.4～S2.7、s2 收口计划 §5、成熟化计划 §8、P-04 正文（Q8 范围、§6 历史注、示例改成 `gc(weak)` 和 `[copy c]`） | 根本（文档同步） |
| Q1 | core/02 §2.5 矩阵 `gc T` 列、§3.1 第 9 条（`@tls static` 的 `E0106` 只拦全所有权路径）、§3.5 共享边行 | 根本 |
| Q2 | core/02 §2.3.1 第 2 条 ①～④、第 4 条右值 `UniqueMove` 报 `E0208`；next/08 `E0208` 补触发 | 根本 |
| Q3 | next/01 §2.1 / §2.2、next/00 §6.3、core/02 §2.3.1、next/08 `E0215` | 根本；next/03 §8.6 留下的“擦除为栈 `dyn`”一项是基线既有的不一致，见 `G-43` |
| Q4 | next/01 §1.2（移出禁合成名单、`gc(weak) T` 并入单调跳变例外、`Default`/`Clone`）、core/02 §2.3.1 第 8 条、next/08 `E0345` | 根本 |
| Q10 | next/00 §6.1 表与 §6.3 脚注、next/01 §4.3 `IsView` 行、next/08 `E0205`、P-04 §3.3.3 示例 | 根本 |
| Q11 | core/02 §2.2.1 第 3 条、core/05 第 3 行、next/02 §6.1 示例、next/08 `E0515` | 根本 |

另外核对了：

- next/05 §5.3 把原句“`gc ↔ handle` 跨存储环在构造点被截断”改成了“`gc ↔ borrow` 跨存储借用环”。该节讲的是 guard 的非树禁令，来源 W7 是“RISK-1 guard cycles”推演，原句本来就是指 guard 环。这次改是为了和新写的 `gc ↔ handle(own)` 泄漏环区分开，属于澄清，语义不变。
- 旧词清理：现行卷（不含历史推演与归档）里已经没有裸写的 `new gc fn[h]`，`gc(weak)? T` 只出现在 `E0353` 反例说明里。
- 所有改动都在规范、真值源、生成物和两份计数单测里，没有新增 `TEMP(`，没有平行表。

**修法性质总判**：每一项都是在规则唯一定义处的规范落卷（根本），没有补丁或临时措施；`patch_census` 没有来自本单的增量。

## 6. 需留意事项（告知）

1. **新登记 `G-43`（待裁定，基线既有）**：经 `gc` 路径到达的字段位置能否擦除为栈 `dyn`。next/03 §8.6 把“擦除为栈 `dyn`”列为 `KA + KB` 下允许的借用；next/01 §2.1 和本单 core/02 §2.3.1 禁止 `gc T`、`gc dyn`、`*g` 擦除为栈 `dyn`（`E0215`）。按 `Q3` 原则，§8.6 那一项现在只可能指字段位置，但正文没写。`S2.4` 落地 `E0215` 前要请用户二选一。
2. **新登记 `G-44`（待落地，本单引入，门禁内看不出）**：`gc T.weak()` 的 `T: Boxable` 前提只在 next/10 备注和 next/03 §5.2 里，`impl<T> GcRef<T>` 签名没加约束。`S2.4` 要么拆出带约束的 `impl` 块，要么在 `gc` 方法解析里显式拒绝，并补语料锁住。
3. **`FaultCode` 新增变体会被现行用户代码观察到**：列满旧 15 个变体、不写通配的 `match FaultCode` 现在报 `E0337`（H02）。这是 P-04 Q5“一一对应”拍板的直接结果，全仓 `impact_scan` 没有受影响的语料；之后再加故障名也会这样。
4. **`gc` 登记现在只有 sync 漂移检查在守**（M4 撤回后仍全绿）：第 2 阶段 `vnext` 条目不生成进 `builtins.gen.ts`，检查器也不读。`S2.4` 放开门禁时，要给 `gc T` / `gc(weak) T` 的方法与 trait 加行为锁（语料或内建单测）。
5. **回测清单 E2 / E11 行的计数落后**：这两行写的是 142 码，合并后实测是 144 码（基准的 P-29 批次登记 `E0116`/`E0117` 时没改清单，merge-base 时清单写 139、实际 141）。`--catalog` 只核 ID，所以没报。这两行不在验收线可写范围，请在波次出口或下一单顺手改成 144 码 / 26 故障名。
6. **`E0353` / `E0520` / `W0308` 的状态是“已分配”**，规则与语料随 `S2.4`（`GC_CYCLE_LEAK_DETECTED` 随 `S2.7`）；`D297`（`gc` 接收者方法零检查，H08 仍零诊断）仍开放，随 `S2.4`。
7. **台账与提案收尾**：`G-42` 已追加“已验收（根本）”；P-04 卷首状态与提案总表 P-04 行已追加“已验收”。

## 7. 流程摩擦

无。

## 8. 结论

**已验收。** 两批拍板中落在本单的每一条都有规范落点，核对时没有发现超出拍板的语义；真值源登记和规范一致，四个 `*-check` 零漂移；门禁内外行为和基线逐格一致，只有 `FaultCode` 新变体带来预期内的变化；全量门禁和新种子 fuzz 健全性缺陷都是 0。验收中发现的 `G-43`（基线既有的跨卷不一致）和 `G-44`（真值源签名精度，门禁内看不出）已登记，留给 `S2.4` 处理，不计入本单健全性缺陷。
