# 开发日志：阶段 2a gc 批量裁定落地（2026-10-26）

> 裁定单：[gc 批量裁定单](../plan/archive/gc_batch_decisions.md)（用户“GC 裁定单按建议落地，三个子问也按建议”）；落地提交 `6727ae9`；推演 [18 号](../design/specs/tests/18_gc_batch_decisions_dry_run.md)。

## 1. 决策过程

1. 缺口粗筛（[gc_gap_screening](../plan/archive/gc_gap_screening.md)）：10 个缺口归为回收路线（G1）与终结期可见性（G2）两项裁定；新增终结候选 C′。
2. 用户指出非移动堆下纯追踪运行期代价过大，改以 D 为首选；追问 A 能否修复——借类型驱动生成与已封闭的 `gc` 引用位置集合可改造为 A′，但它与 E 都只满足 C 的语义。
3. C / D 实现方案展开（[gc_route_c_d_design](../plan/backlog/gc_route_c_d_design.md)），含分配器统一分析与 D-a / D-b 两种环回收。
4. 主线评价（[gc_route_evaluation](../plan/archive/gc_route_evaluation.md)）与用户的独立评价（[gc_route_evaluation2](../plan/backlog/gc_route_evaluation2.md)）对照：首版由 D-b 改为 D-a；采纳收集期拆边三原语、尸体状态、域结束封闭入口、C′ 修正、分配器只统一段来源。
5. 批量裁定单 GC-1–GC-26 拍板落地。

## 2. 交付

| 卷 | 改动 |
| :--- | :--- |
| next/03 | 标题与页首；§0.1 第 3 条删单父树、新增第 5 条；§1 生命期与借用计数表述；§2.1 8B 对象头；§2.2 `rc` 不变式（GC-5–GC-8）；§2.3 Immix 降为实现候选；§3 根枚举地位说明；§4 重写（计数织入点、立即析构、尸体状态与待归还队列、三种原语、流转表）；§5 弱引用改 `rc`；§6.1 防重入；§6.4 后备追踪清扫与拆边矩阵；§7 `detach_fn`；§9 汇总行；新增 §11 终结规则、§12 域结束协议；附录 A / B / C / D 收口；§5.4 示例注释改写 |
| next/01 | 类型字典删 `gc_write_barrier_flag`、增 `detach_fn`（仍为八元组）；`GcTrace` 按 `MayContainStrongGc` 判定；容器伪码注释 |
| next/02 | §7.2 `ThreadLocal` 改查 `DomainBound`；§11.3 第 3 步引用域结束协议；附录 B-5 |
| next/00 | `gc fn[h]` 捕获改为 `rc++`，与 `[copy h]` 等价（GC-25） |
| core/00、core/02、core/04、next/04、next/05、next/06 | `root_rc` / 写屏障 / `HEAP_STATE` 表述改为统一引用计数；core/04 §7.5 增 `DOMAIN_SEALED_ACCESS`、附录 B `E0213` |
| next/08 | `E0213` 重定为 `E0213_DROP_HOOK_ON_GC_TYPE`、`E0713` 改名 `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`（旧名登记为退役名）；增 `DOMAIN_SEALED_ACCESS`（致命）；`REFCOUNT_SATURATED` 文案 |
| 编译器 | 生成物重新生成；diagnostics 测试计数（93 码 / 10 别名 / 20 故障名） |
| 台账 | 关闭 03/F-1、F-2、F-3、SI-6、SI-7、审计 🔴-3、01/🟡-4、01/🟡-5、IR-B2、GC-R6、00/🟡-5；RISK-1 中“`@tls` 析构与域销毁顺序”两项关闭；新增 §A.19 |

## 3. 摩擦点

- 用 bash heredoc 写入含反引号的脚本时，后续命令里一个未配对的反引号让外壳报错；改用 Write 工具写脚本文件再执行。
- 跨卷改写中一条锚文本少打一个字导致后半段未执行；脚本按文件整体校验后再写入，未产生半改状态，修正后重跑。
- 18/D-1：§6.4“存活对象拆边后不会归零”依赖“零计数借用的源必是已计数 owning 局部”，补写论证。

## 4. 验收实测

8 套件全过；`grammar-check` / `diag-check`（93 码 / 10 别名 / 20 故障名）/ `attr-check` 通过；seed_10 20/20；`spec_audit` D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 102。

## 5. 未完成

- D-b 原型（GC-14 五项义务）；
- 实测矩阵（GC-24）与分配器选型（GC-23）；
- RISK-1 计数环部分仍暂缓；
- next/02–05 全卷复审（成熟化处置计划）。
