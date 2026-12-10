# 2026-10-25 并发批量裁定落地日志（阶段 3B）

> 计划：[vNext 存储域成熟化计划](../plan/archive/vnext_domain_maturation_plan.md) 阶段 3 细化；[并发批量裁定单](../plan/archive/concurrency_batch_decisions.md)。
> 验收：[11 号增量推演](../design/specs/tests/11_concurrency_decisions_delta_dry_run.md)。

## 裁定

用户“按建议落地”：Q-C1（`Channel` / `LocalChannel` 分流）、Q-C2（`mut` 形参全出口写回）、Q-C3（effect 标签更名 `Lock`）、Q-C4（`spawn_parallel` 只读借用）及其余各项均按建议。

## 关键决策

1. **F-16 推翻推演原建议**：原建议“取消路径不写回”。`async fn` 的 `mut` 形参按值搬入被调方帧，不写回则调用方绑定已被移走，调用方析构时重复释放；全出口写回与同步 `mut` 借用“出错保留已做修改”一致，且 `mut` 借用不可移出保证出口时总有值。
2. **F-05 / F-08**：生产等待图只能表示出度 ≤ 1 的链。把 `AsyncMutex` 纳入后，节点分线程 / 纤程两类，链形“纤程* 线程*”（持阻塞锁的纤程不能挂起），出度仍 ≤ 1；经 `join` / 通道的环交给仿真层“全体阻塞”判据，诚实声明生产层边界。
3. **B-1**：改 effect 标签而非特征——特征 `Sync` 用处多且含义通行；标签分布在 5 卷与 2 个码名，编译器未引用。注册表把旧码名登记为退役名（别名 6 → 8）。
4. **B-3**：只读借用放宽复用 `spawn_local` 规则 4 的条件，外加 `Sync`；`spawn_parallel` 签名由 `own heap fn` 改为闭包字面量 `fn`，相关示例同步改写。
5. **SI-13**：`CancelToken` 不再是用户可持有的值，改为 `fiber.check_alive(...)`，回避其 `Send` 归类问题。

## 摩擦点

- §10 反例 2 原有缺陷：把 `heap fn` 传给接收 `Fiber` 的 `SyncContext.spawn_parallel`；改写为 `fiber.scope` 形态，并沿用 §4 的 `slot.take()` 单次消费范式（作用域体闭包 `own` 捕获的合法性未确证，故不用）。
- B-1 的影响面起初写成“只在 next/02 与 core/04”，核对后为 5 卷 + 2 码名，已在裁定单更正。
- 11/D-1：`Channel<T>` 的 `Send(T)` 检查位置 → `channel<T: Send>` 泛型约束。

## 验收

8 套件全绿；grammar-check、diag-check（89 码 / 8 别名 / 8 panic 名）、attr-check 通过；seed_10 0 失败；spec_audit D3 3（无新增，next/02 新示例无解析诊断）。
