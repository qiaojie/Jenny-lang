# 2026-10-25 next/02 附录 C 四项推演重跑日志（阶段 3C）

> 报告：[13 号推演](../design/specs/tests/13_concurrency_appendix_c_dry_run.md)；计划：[vNext 存储域成熟化计划](../plan/archive/vnext_domain_maturation_plan.md) 阶段 3 细化。

- 范围：附录 C 第 3 条四项（合法性矩阵、两阶段取消、四层攻击拦截、临界区借用合并），在 3B / 3D 改写后的文本上重跑，补只读借用放宽带来的两条新攻击路径。
- 结果：1 🔴 / 1 🟠 / 3 🟡。C-1 🔴（`SyncContext.spawn_local` 可跨域投 `¬Send` 帧，`SyncContext` 获得方式与判定表行缺失）是 3B 之前就存在的缺口——原 02 号推演 V3 只按入口列矩阵，没有考虑“在别的上下文句柄上调用 `spawn_local`”。
- 就地修订：C-2（§5.1 执行点措辞）、C-3（取消时清除等待图登记）、C-4（作用域体执行中子任务失败的取消时机）——均为现行语义的写全，不改规则方向。
- 待裁定：C-1（候选 (a) 类型分流：当前上下文自由函数 `fiber.spawn_local`、`Send ∧ Sync` 的 `SyncContext.spawn`、独立 `WorkPool.spawn_parallel`；(b) 运行期检查）；C-5（非结构化任务取消）。
- 附录 C 准出标准“0 个 🔴”暂未达成，next/02 维持候选。

## C-1 / C-5 裁定与落地（同日）

- 用户先问“任务取消通常会传递取消令牌，现在是这样设计的吗？”——澄清：现设计是 Swift / Kotlin 式隐式任务树传播（3B 时 `CancelToken` 改为 `fiber.check_alive`），C-5 正是非结构化任务缺取消入口；建议结构化部分保持隐式、非结构化用句柄取消、跨作用域令牌需求再以标准库类型补。用户同意，并让 C-1 选 (a) 一并落地。
- C-1 (a)：`fiber.spawn_local` / `SyncContext.spawn` / `WorkPool.spawn_parallel` 三入口按类型决定投递规则，判定表补第 15 行；顺带解决“向 UI 上下文投递 `Send` 帧被 `AllocGC` 限制过严”。
- C-5：`CompletionFuture.cancel`、上下文关闭协议；`TaskError` 增 `ContextClosed` 与 `NoContext`（复推时发现 R6 若复用 `ContextClosed` 语义过宽，改为单独变体）。
- 复推 10 场景，0 🔴；阶段 3 完成。next/02 仍为候选：附录 C 第 2 条（GC 原型）与第 4 条（next/01 定稿）未满足。
- 验收：8 套件全绿；grammar-check、diag-check、attr-check 通过；seed_10 0 失败。
