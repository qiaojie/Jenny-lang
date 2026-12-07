# T-20261207-c99-2b-domains-modules · 决策单 Q3：健全性红线 · 第 3 轮返工复核（ec6cf34b）结论：待用户裁定，已触发硬熔断。

Q1=A 要求的两项都已根治：
- RR3：逐

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261207-c99-2b-domains-modules
- 任务：T-20261207-c99-2b-domains-modules · 第 3 轮返工复核（ec6cf34b）结论：待用户裁定，已触发硬熔断。

Q1=A 要求的两项都已根治：
- RR3：逐
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261207-c99-2b-domains-modules @ a346c2b0

## 2. 完整背景与具体现象

C99-2b 第 3 轮返工复核（验收对象 ec6cf34b）。Q1=A 要求的结构方案已落实：RR3（tempRootByExpr 未消费）与 D402（可空模式 own 转交后二次释放）都已根治，穷尽守卫的撤回变异能变红。但对抗探针又查出本单范围内的健全性缺陷 RR4：C99 在 KA/KB 守卫发射时，把剥离出的 gc 子表达式又求值了一次（compiler/src/backend/c99/emit_expr.ts 第 3543 行实参守卫、第 3056 行方法接收者守卫）。gc 函数调用结果被取字段后作实参或接收者时，该调用会执行两次，第一次的结果不在影子帧。硬熔断规则不允许放行。另外查出一项基线既有的降级层缺口，已登记 D403：backend/lower/gc_roots.ts 对“只被取字段的 gc 右值临时值”不发临时根。

## 3. 实测证据与影响面

报告 docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md §3。
RR4（探针 RW08_gc_guard_reeval/）：
- x_gc：`add2(mkc(mut cnt, 3).id, 4)` 之后 `assert(cnt.len() == 1)` 在 C99 失败；x_heap、x_plain 正常，jrt 通过。
- L07：循环 400 次 `add2(mk(i).id, mk(4))`，C99 默认档报 `gc double release on DEAD object`，压力档报 GC_AUDIT_MISSED_ROOT，jrt 通过。
- xmod：跨模块写法 `m1.peekid(m1.mk(i).id, mk(3))` 同样失败。
- 上一轮 a2b19937 上同样复现。
D403（探针 RW09_temp_field_operand/）：
- `val a: i64 = mk(3).id + mk(4).id` 在新树和 merge-base 基线的 jrt 上都报 GC_AUDIT_MISSED_ROOT。
- 循环版 t01_binop 在 C99 默认档报 gc double release。
门禁：regress 49/49，fuzz 0/0，本单套件 13/13。

## 4. 备选方案详细对比

- **退回实施，同批修 RR4（三处守卫复用已求值结果，重复发射时失败关闭）与 D403（降级层补临时根），并把 RW08、RW09 纳入对拍矩阵**（选项 A）：推荐。RR4 根因清楚、改动局部；D403 所在的 gc_roots.ts 本单刚改过，一起修成本低，C99 与 jrt 上这类写法同时变干净。代价是多一轮实施和复核，并扩大到降级层的基线缺口。
- **退回实施，只修 RR4；D403 留在台账另排单**（选项 B）：范围最小。但合入后 C99 上 `mk(3).id + mk(4).id` 这类写法在默认构建下仍会二次释放（与 jrt 审计违例同源），C99 gc 域仍有已知的内存错误。
- **暂停本单，C99 gc 代码生成另立专项做系统性对抗**（选项 C）：能系统清查已连续三轮在复核时冒出的 gc 健全性问题。但 seed_10 打通与 D79/D138 收口会继续推迟。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261207-c99-2b-domains-modules --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续修复
- 拍板人：human，2026-12-08 01:39:33 +09:00
