# T-20261126-s2-3-3-arena-closeout · 决策单 Q2：规范裁定 · S2.3-3 Arena 收口的主体交付独立核对通过（regress --full 41/41、7 刀撤回变异全部转红、

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-s2-3-3-arena-closeout
- 任务：T-20261126-s2-3-3-arena-closeout · S2.3-3 Arena 收口的主体交付独立核对通过（regress --full 41/41、7 刀撤回变异全部转红、
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-s2-3-3-arena-closeout @ 5c98c54b

## 2. 完整背景与具体现象

S2.3-3 按用户 Q1 选 B 放开了临时链式 p.get_mut()?.m(...) / h.get_mut()?.m(...)（G-39）。实施时按第 0 步核对补充 #1（验收线提出，非用户裁定），在 ownership_checker.ts 的 checkCallModes 给临时接收者加了调用期锁（Arena 域锁与句柄主柄位置锁），又在 checkArg 的 mut 实参处加了 arenaDomainLockHit 检查。结果出现两类基线接受、本单改报 E0202_VIEW_INVALIDATION 的写法：① 句柄临时 guard：o.get_mut()?.eat(own o)（语料 E0202-N103）、o.get()?.reat(own o)；规范 next/05 §3.5 第 6 条与 core/02 §4.3 第 1 条明写“mut 传递、没有绑定的 guard（临时 guard、经弱柄取的 guard……）不加锁，走运行期 Deferred”，本单回填的 core/02 §3.5 只写“调用期持借用锁并在出口释放”，没有同步这两处，规范卷内现已不一致。② Arena：派生借用存活期间 f(mut a) 交出所属 BumpArena 报 E0202，覆盖临时接收者（E0202-N102）、绑定形态 val g = p.get_mut()? / p.get()? 与切片视图 val v = s.get()?；next/04 §4.2“词法可判者编译期拒绝”只列重绑定 / drop / 覆写，没写 mut 交出。Arena 临时接收者 + own a / drop（E0202-N100/N101）有 next/04 §4.2 依据，不在裁定范围。本单其他交付（gated 清零、D261、G-39 放开、G-40、矩阵、fuzz、35 号、反例归类）独立核对合格。

## 3. 实测证据与影响面

主控事实：regress --full 41/41、--catalog 一致、impact_scan 预测外 0、新种子 775151009 健全性缺陷 0/0。验收实测：基线副本对 o.get()?.reat(own o)、val g: Node = p.get_mut()? 后 relock(mut a)、val v: []Node = s.get()? 后 relock(mut a) 均 0 诊断，本单均报 E0202（探针 H06、H13、H14）；jenny run --unchecked 实测 E0202-N103 为 pass + 1 条 Deferred 轻微事件，E0202-N102 与 H13 为 pass，无内存违例。撤回变异 V2（去掉 mut 实参域锁）仅 E0202-N102 转红，V3（去掉临时接收者 Arena 域锁）E0202-N100/N101/N102 转红；矩阵 E29 中 AR/g39/arena_temp_lock_mut_a、handle_temp_lock_own_o 与 E27 的 kill_mut_arg 格按现行实现期望 E0202。语料与库中这些写法零命中，所以 impact_scan 看不到。报告：docs/tests/2026-11-26_s2_3_3_arena_closeout_acceptance.md §5。

## 4. 备选方案详细对比

- **对齐现行规范：撤掉句柄临时 guard 的主柄位置锁和 mut 实参的 Arena 域锁检查（保留 Arena 临时接收者 + own a / drop 的 E0202），E0202-N102/N103 改为正例或删除，同步调整 E27 kill_mut_arg 与 E29 对应矩阵格，规范 core/02 §3.5 的“调用期持借用锁”措辞注明是运行期锁**（选项 A）：优点：编译器与 next/05 §3.5 第 6 条、core/02 §4.3 第 1 条明文一致，不新增规范没写的规则，局部改动小（约 2 处检查 + 2 条语料 + 若干矩阵格）。缺点：多一轮返工；o.get_mut()?.eat(own o) 这种同一调用内可判的冲突改由运行期 Deferred 兜底（只记轻微事件）。
- **采纳更严规则：按 B 级规范变更回填 next/05 §3.5 第 6 条、core/02 §4.3 第 1 条（同一调用实参里移交或销毁主柄时临时 guard 按可判冲突报 E0202）与 next/04 §4.2（派生借用存活期间 mut 交出所属 BumpArena 报 E0202），代码不改**（选项 B）：优点：保留更保守的静态拦截，Arena 与句柄临时接收者口径统一，代码与语料不动。缺点：要改现行规范（含推翻 next/05 “mut 传递不拦截”在 Arena 侧的类比），并让绑定形态与视图形态下 f(mut a) 也成为新的编译错误；仍需一轮文档返工。
- **本单按现状收尾，两条口径登记规范缺口台账留后续单裁定与回填**（选项 C）：优点：不再返工，S2.3 尽快合入。缺点：合入后编译器与规范 next/05 §3.5 第 6 条、core/02 §4.3 第 1 条处于明文冲突状态，直到后续单处理；违反铁律 1“不自行择一”的精神，需用户明确接受。
- **暂停本单，等 S2.3 整体复盘后再定**（选项 D）：优点：可与其他 Arena / 句柄规则一并考虑。缺点：S2.3 准出与后续批次被阻塞。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-s2-3-3-arena-closeout --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按现行规范对齐：撤掉句柄临时guard静态锁与mut a域锁检查，保留Arena临时接收者own a/drop的E0202
- 拍板人：human，2026-11-26 17:25:43 +09:00
