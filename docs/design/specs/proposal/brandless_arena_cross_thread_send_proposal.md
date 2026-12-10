# P-21b：无品牌 `BumpArena` 与 `arena T` 跨线程所有权移交（`Send`）与 `owner_domain` 认领提案

> **状态**：📋 **远期草案（2026-12-11 从已归档原案 [`P-21`](../../archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md)“丙”部分拆出并剔除已废止的品牌 `<'a>` 旧文，排期 `v0.4` `M0.4.1` 并发阶段合入前补推演与评审）**
> **前序已落地部分（已归档）**：
> - 原 `P-21`“甲”（`arena(mut) []T` 可写切片）已并入 [`P-07`](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) 落地；
> - 原 `P-21`“乙”（进程级全局分段 `JnArenaTable` 结构与单线程 `owner_domain` 骨架）已随 `S2.3` 与 `M0.2.3` 验收合入 [`R11`](../reference/11_arena_domain.md) 与 [`RT-Vol.3`](../runtime/03_arena_and_handle_rt.md)；
> - [`P-35`](../../archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) 已废除全部 Arena 静态品牌系统（`BumpArena<'a>` / `arena('a) T`），故原 `P-21` §3 品牌闭合规则作废不承接。
> **关联规范与路线**：[`R11`](../reference/11_arena_domain.md)、[`C01`](../candidate/01_concurrency_and_fiber.md)（并发与纤程）、[`RT-Vol.3`](../runtime/03_arena_and_handle_rt.md)、[`roadmap_v0.4.md`](../../../roadmap/roadmap_v0.4.md)

---

## 1. 目标与核心机制

现行 `v0.2`/`v0.3` 中，`BumpArena` 与全部 `arena` 胖指针均为 `DomainBound = true` 且 `Send = false`（仅限单线程域内使用）。在 `v0.4` 开放多线程与结构化并发（`C01`）后，允许将整块 `BumpArena`（及其关联的无品牌 `arena T` / `arena(mut) T` / `arena []T` / `arena str` 节点图）通过 `own` 所有权移交给另一个工作线程，同时维持零跨线程数据竞争与原线程残留指针确定性失效。

---

## 2. 沿用自原 `P-21`（去品牌简化后）的核心设计要点

1. **归属域与代际号双重校验（`R11` + `RT-Vol.3` 并发扩展）**：
   - 在 `JENNY_RT_SINGLE_THREADED == 0` 并发构建下，全局 `JnArenaTable` 表项 `owner_domain` 采用 `atomic_load(..., acquire)` / `atomic_store(..., release)`；
   - 访问无品牌 `arena` 指针（`.get()?` / `.get_opt()` / `.get_mut()?` / `@safe` 直访）时校验 `owner == current_domain_id && entry->gen == x.gen`；原线程残留指针因 `owner != current_domain_id` 在触碰本线程非原子借用表前即确定性返回 `ArenaError.Invalid`（`@safe` 轨触发 `ARENA_STALE_ACCESS`）。
2. **`ContainsOwningArena(T)` 与 `Send(T)` 封闭归纳**：
   - `BumpArena`：`ContainsOwningArena = true`，`Send = true`（仅限静态/盒单一所有权路径，`Sync = false`），移交时执行两阶段握手；
   - `arena T` / `arena(mut) T` / `arena []T` / `arena str`：`ContainsOwningArena = false`，`Send = Send(T)`（胖指针不含主柄，跨线程零握手）；
   - `struct`/`enum`/元组/`[N]U`/`U?`/`U ! E`/`heap U`：递归传播 `ContainsOwningArena`，沿静态路径或非空盒指针执行握手；
   - 动态容器（`Vec`/`HashMap`/`SlotBuf` 等）装载 `ContainsOwningArena == true` 元素、`shared(mode) U`、`AtomicHeap`/`AtomicShared` 及擦除后跨线程载体（`heap fn` / `dyn Trait` / 冷 `Fiber`）：强制 `Send = false`（报 `E0704`；内建投递入口闭包字面量直接 `own` 捕获按静态路径握手）。
3. **两阶段握手与多 Arena 逆序回滚**：
   - 发送端 `__jn_arena_pre_send`：检查全部静态可达 `BumpArena` 主柄的 `borrow == 0`；若任一非零则逆序回滚前序解绑并报可恢复级 `RUNTIME_BORROW_VIOLATION`；全部通过则摘离原载体链并置 `owner_domain = JN_DOMAIN_UNBOUND`；
   - 接收端 `__jn_arena_post_recv`：置 `owner_domain = current_domain_id` 并挂入接收载体链；在途通道关闭直接析构时由 `BumpArena_drop` 释放块链。
4. **`DomainBound = true` 守恒与 `WorkStealing` 跨 `.await` 拦截**：
   - 保持 `DomainBound(BumpArena) = true` 与 `DomainBound(arena ...) = true`，继续禁止进入错误载荷（`E0217` 要求 `¬DomainBound`）与 `ThreadLocal`/`FiberLocal`（`E0713`）；
   - `WorkStealing` 投递入口拒绝跨 `.await` 存活的 `DomainBound` 绑定（`ThreadPinned` / `StrandSerial` 保持允许）。

---

## 3. `v0.4` 合入前待补核验项

1. 对照 `R11` 现行无品牌四张借用表与 `pending` 延迟释放机制（`P-35` 落地态），重新核验“在途销毁 + 发送前 `pending == 1`”的状态机边界并补齐纸面推演；
2. 明确 `WorkStealing` 投递入口拒绝跨 `.await` 持有 `DomainBound` 绑定的正式诊断码（登记入 `R15`）；
3. 配套 `jrt` `DeterministicSim` 交错测试与 C99 多核 `TSan` 零数据竞争门禁（随 `v0.4` `M0.4.1`～`M0.4.2` 落地）。
