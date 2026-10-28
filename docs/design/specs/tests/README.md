# vNext 纸面推演 · 综合报告（2026-10-22/23）

> **对象**：next/ 四卷候选规范 + Handle/运行期借用两提案
> **分卷报告**：[00 语法](./00_syntax_dry_run.md) / [01 Traits](./01_traits_dry_run.md) / [02 并发](./02_concurrency_dry_run.md) / [03 GC](./03_gc_dry_run.md) / [04 句柄与运行期借用](./04_handle_runtime_borrow_dry_run.md)
> **补充推演**：[04·补 Arena 品牌参数与瘦指针 dry-run](./04_arena_brand_dry_run.md)（2026-10-24，next/04 附录 D 两候选提案专项）——🔴 2 / 🟠 4 / 🟡 4，两提案均判**补规则后可拍板**；两个 🔴 同根（品牌身份缺实例维度）：F-01 词法铸造"品牌名=绑定名"跨实例同名判等 → UB 通道（修复 = 每求值新鲜名义 + 签名品牌调用级新鲜实例化）；F-02 品牌宿主 arena 字段覆写与第 19 条同寿前提矛盾（修复 = 写一次规则）；F-04 kill 点实例化溯源在**现行地面**即需补入 §4.5。
> **总计**：🔴 2 / 🟠 20 / 🟡 37；核验通过 60+ 项（五路均含防误报核验清单）
> **后续推演**（2026-10-25）：[05 结构归纳全类型核查](./05_structural_induction_coverage.md)、[06 gc 根枚举完备性](./06_gc_root_enumeration_dry_run.md)、[07 handle 批量裁定增量推演](./07_handle_decisions_delta_dry_run.md)、[08 arena 与 new stack 批量裁定增量推演](./08_arena_stack_decisions_delta_dry_run.md)、[09 运行期借用只读化增量推演](./09_arena_readonly_delta_dry_run.md)、[10 arena 对象不需要析构增量推演](./10_arena_storable_delta_dry_run.md)、[11 并发批量裁定增量推演](./11_concurrency_decisions_delta_dry_run.md)、[12 子任务错误回传与 ErrorTrace](./12_subtask_error_trace_dry_run.md)、[13 next/02 附录 C 四项推演重跑](./13_concurrency_appendix_c_dry_run.md)、[14 vNext 收敛回顾](./archive/14_vnext_convergence_review.md)、[15 阶段评审裁定增量推演](./15_review_decisions_delta_dry_run.md)、[16 abort 盘点落地增量推演](./16_abort_inventory_delta_dry_run.md)、[17 故障隔离落地推演](./17_fault_containment_dry_run.md)、[18 gc 批量裁定落地推演](./18_gc_batch_decisions_dry_run.md)、[19 内存对象模型收口裁定推演](./19_memory_closure_dry_run.md)（2026-10-26）、[20 W8 全卷复审](./20_w8_full_volume_review.md)（2026-10-26，全量纸面推演首个工作包）、[21 W1 核心公理](./21_w1_core_axioms_dry_run.md)（2026-10-26）、[22 W2 单域生命周期](./22_w2_single_domain_lifecycle_dry_run.md)（2026-10-26）、[23 W3 跨域持有与组合](./23_w3_cross_domain_matrices_dry_run.md)（2026-10-26）、[24 W5 泛型与 `dyn`](./24_w5_generics_and_dyn_dry_run.md)（2026-10-26）、[25 W4 并发 × 存储](./25_w4_concurrency_storage_dry_run.md)（2026-10-26）、[26 W6 拆除、故障与域结束](./26_w6_teardown_faults_domain_end_dry_run.md)（2026-10-26）、[27 W7 RISK-1](./27_w7_risk1_guard_cycles_dry_run.md)（2026-10-26）、[28 主线汇总](./28_full_dry_run_summary.md)（2026-10-26）。
> **回测清单**：[regression_catalog.md](./regression_catalog.md)——改动或新增规范时的回测入口（可执行套件基线、规范位置反查、按公理的用例索引）；`node compiler/tools/regress.ts`。
> **销项状态**：逐条状态与阶段归属见 [缺陷销项台账](./defect_ledger.md)（2026-10-25 建立）；本报告保持推演当日原文。

## 结论一览

| 卷 | 结论 | 🔴 | 🟠 | 🟡 | 主轴 |
| :--- | :--- | :-: | :-: | :-: | :--- |
| 00 语法 | 有条件通过 | 0 | 4 | 10 | `\|>` vs `??` 优先级两卷矛盾；`iter fn` 五问未闭环；`for own x in c` 四组合只定义两种 |
| 01 Traits | 有条件通过 | 0 | 5 | 6 | effect 推导制 × 编译期不可闭合调用边（dyn 虚调用 / 泛型跨模块元数据 / 字典 witness） |
| 02 并发 | 有条件通过（未达准出） | 1 | 7 | 8 | Send 结构归纳漏视图类型；`!Send` 机制承不了 Handle/BorrowGuard |
| 03 GC | **不通过**（修复后可达） | 1 | 2 | 6 | GcTrace 复合值浅拷贝/入容器绕过 promote，单父不变式被架空 |
| 04 句柄/借用 | 有条件通过 | 0 | 4 | 7 | 机制本身闭环；遗留裁定点全部获得推演证据支持的建议 |

## 两个 🔴（必修，方向已明）

1. **GC F-1（03 卷）**：`GcTrace` 复合值（含 `^T` 字段的 struct / 带 `^T` 载荷的 `AnyError`）的浅拷贝与整体入容器**绕过 promote**——写屏障全部以「槽位值即 `^T`」建模；复合值拷入两个容器后 `HEAP_UNIQUE` 单父不变式被架空，容器抹除元素时两种自然实现分别导致 `root_rc` 下溢回绕（泄漏）或级联误释放（UAF）。**修复方向**：§4.2 增「复合值写屏障」（递归 promote / 递归 try_reclaim，或保守一律升 `SHARED`），不撼动骨架。同根 🟠 F-2（栈值复合体 `^T` 字段在 `root_rc` 不变式中无归属，建议视同词法根逐字段计数）、F-3（next/01 §4.2 与本卷 §4.1 对 `^T` 元素指令相反，须写明互斥分流）同批修。
2. **并发 F-01（02 卷）**：§5.1 Send 结构归纳未覆盖视图类型 `str`/`[]T`，判定悬空——就开在规范自带示例 `async fn fetch(url: str)` 上；连带视图特征四分归属未定义。修复：补视图基例（`str`/`[]T` 只读不可变 → Send∧Sync 需裁定确认）。

## 跨卷共性观察

- **两个 🔴 同型**：都是「结构归纳/枚举未覆盖新类别」——Send 归纳漏了视图，写屏障归纳漏了复合值。vNext 各类「按结构递归判定」的规则需要一次系统性查漏（建议每处归纳规则附「全类型覆盖论证」）。
- **effect 推导制的新边界**（01 卷 🟠 簇）：dyn 虚调用与泛型跨模块是推导制首次遇到「编译期不可闭合的调用边」，需要一次合并裁定（🟠-1 + B.2 + 🟠-2）：注入上限则过度授予传染重现，注入 ∅ 则漏检。
- **00 卷 🟠-1 是跨卷矛盾**：2026-10-21 优先级裁定（`??` 紧于 `|>`）只改了 next/00，未回填 MVP surface/01；`opt |> f() ?? d` 在 MVP 合法、在完整版是语法错误——违反「超集零矛盾」承诺，须裁定方向后双向同步。

## 04 卷给出的遗留裁定建议（推演证据支持，待用户拍板）

1. **Handle 裁定点 1**（逻辑失效 + 同类型槽位复用）：**采纳并写死**——报告补了 gen 回绕兜底与可裁剪性前提两段论证；
2. **Handle 裁定点 2**：**域级每类型一池**——全局池与 `!Send`/非原子计数裁定直接冲突，域级与 `JnGcHeapDomain` 同构；
3. **§8.5 可裁剪分叉**：**必须按通道拆分**——Handle 通道因裁定点 1 兜底（失效只得 null，不 UAF）可裁剪；普通对象通道强制常开（裁剪即开 UAF 通道）；
4. **标记定名**：**`rcheck(x, ...)` 围栏带对象清单**——`dyn` 已被 trait 对象占用，且计数槽在被借对象而非 guard 绑定上，前缀形式标错位置；
5. 附带发现：`!Send` 落锤需补 **`¬Sync`**（02 卷 F-02）；next/02 §5.1 需增设「显式否定标记优先于结构归纳」基例 + 内建名单。

## 修复优先级建议

- **P0（准出阻塞）**：03 卷 F-1 复合值写屏障（含 F-2/F-3 同批）；02 卷 F-01 视图 Send 基例；
- **P1（回归前必修）**：00 卷 🟠-1 优先级双向回填（需裁定方向）、`for own x in c` 语义补全；01 卷 effect × dyn/泛型合并裁定；
- **P2**：02 卷 F-02（`!Send` 显式否定基例，Handle/BorrowGuard 落地前置）；04 卷 F-1~F-3 文字补全；
- **P3**：各卷 🟡 顺手批。
