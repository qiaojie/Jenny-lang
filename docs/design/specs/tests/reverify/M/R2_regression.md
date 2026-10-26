# 复验 M 线 · R2：C-01–C-57 回归回放

> **线 / 阶段**：M / R2。**基线**：`538e391`。
> **方法**：对 [29 号](../../29_dry_run_consolidation.md) §2 的每条原缺陷，在现行文本上构造原最小反例并逐语句推演，判定为已关闭、部分关闭、未关闭或修复引入新问题。
> **结论**：
> - 已关闭 53 条；
> - 部分关闭 4 条（C-03、C-04、C-08、C-27），残余路径分别对应 M-W9/D-1、D-2、D-3、D-4；
> - 未关闭 0 条；
> - 修复引入新问题：M-W9/D-1（来自 C-03 的修复）、M-W9/D-2（来自 C-04 的修复）、M-W9/D-5（来自 C-21 的修复文字）。

| 合并 | 原反例 | 现行条文 | 判定 |
| :-: | :--- | :--- | :--- |
| C-01 | `p.a = make()`，旧值钩子故障 | core/02 §3.1 第 7 条、§3.2 | 已关闭 |
| C-02 | 视图类型 `own` 实参交给 `spawn_local` | core/03 §1.1 | 已关闭 |
| C-03 | `set(mut h, t.as_str())` 后 `t` 先死 | core/03 §3.3a | **部分关闭**：直接写入与调用方吸收已覆盖；经内层调用吸收的路径未覆盖 → M-W9/D-1 |
| C-04 | `touch(g.items, h)` 别名覆写 | next/03 §8.6 | **部分关闭**：传参、接收者、模式绑定已覆盖；`UniqueMove` 元素的 `for` 遍历被第 4 条豁免 → M-W9/D-2 |
| C-05 | `g.doc.find()` 中别名替换宿主 | §8.6 第 1、6 条 | 已关闭 |
| C-06 | 钩子 `upgrade()` 已入队的对象 | next/03 §4.2、§5.2 | 已关闭 |
| C-07 | 饱和目标拆边 | §6.4 第 4 步 | 已关闭 |
| C-08 | 白对象经 `heap dyn` 指向存活对象 | next/01 §2.2、next/03 §7 规则 7 | **部分关闭**：`heap dyn` / `heap fn` 已覆盖；冷 `Fiber` 作为同类擦除载体未覆盖 → M-W9/D-3 |
| C-09 | 平凡对象 `mut self` 方法内 `drop a` | next/04 §4.2 | 已关闭 |
| C-10 | `bad_name(n, own a)` | next/04 §4.2 交接第 2、3 条 | 已关闭 |
| C-11 | 并行首次 `hash()` | core/01 §3.2 | 已关闭 |
| C-12 | `upgrade` 与最后一次释放竞态 | next/02 §6.5 | 已关闭 |
| C-13 | `heap dyn` 的 `own self` / `own` 向下转型 | next/01 §2.2–2.3 | 已关闭 |
| C-14 | `@tls` 交叉访问已析构项 | next/03 §12 第 2.3 步 | 已关闭 |
| C-15 | `g.slot.take()` | §8.6 第 8 条、§9 表 | 已关闭 |
| C-16 | `v.push(v.len())` | core/02 §2.1 | 已关闭（并且修复了 R-1 引入的 `f(p, replace(mut p))`） |
| C-17 | `if err is TimedOut(t) { raise err }` | core/02 §4.1 | 已关闭 |
| C-18 | `return v[0].as_str()` | core/03 §2 | 已关闭（措辞见 M-W1/D-1） |
| C-19 | `fn id(s: String) -> String { return s }` | core/02 §3.1 第 4 条 | 已关闭 |
| C-20 | `discard<i64>` | core/02 §3.4 第 6 条、next/01 K1 | 已关闭 |
| C-21 | 构造中途故障 | core/02 §3.2 | 已关闭；修复文字“`new arena(mut a)` 先求值 `a`”引出预订歧义 → M-W9/D-5 |
| C-22 | `CompletionFuture` / `LocalChannel` 漏追踪 | next/03 §7、next/02 §3 | 已关闭（冷 `Fiber` 不是白盒缓冲，归入 C-08 的残余） |
| C-23 | 成环垃圾的钩子访问 `@tls` | next/03 §12 第 2.2 步 | 已关闭（剩余情形登记为已接受边界） |
| C-24 | `gc` 对象持 `BumpArena` 成环 | §12 第 7 步 | 已关闭 |
| C-25 | `FiberLocal` 交叉访问 | §12 第 1 步 | 已关闭 |
| C-26 | 保留闭包与白对象的边 | §12 第 3、5 步 | 已关闭 |
| C-27 | 无环 guard 链泄漏 | next/05 §5.3 | **部分关闭**：直接宿主与包装、泛型、擦除已覆盖；冷 `Fiber` 可携带 guard 绕过 → M-W9/D-4 |
| C-28 | `@tls × guard` | core/00、next/05 §5.3 | 已关闭 |
| C-29 | 品牌宿主写一次 / 部分解构无码 | `E0333` / `E0334` | 已关闭 |
| C-30 | `@tls × arena` | next/04 §6.1、core/00 | 已关闭 |
| C-31 | `ArenaStorable` 与 `gc(weak)` | next/04 §6.2 | 已关闭 |
| C-32 | next/00 arena × `String` | next/00 §1.7.1 | 已关闭 |
| C-33 | next/00 arena × 值类型 | 同上 | 已关闭 |
| C-34 | WorkStealing `rcheck` | next/05 §7 | 已关闭 |
| C-35 | worker 上的 `FiberScope.spawn_local` | next/02 §2.3 | 已关闭 |
| C-36 | `fn[own p]` 与结构化入口 | next/00 §6.1 | 已关闭 |
| C-37 | 白盒 `push(own)` 多 retain | next/01 §4.2 | 已关闭 |
| C-38 | “包一层”建议 | next/01 §2.1、next/00 | 已关闭 |
| C-39 | 持有矩阵缺行缺列 | core/00 §4.1 | 已关闭（`static` 行缺码见 M-W3/D-1） |
| C-40 | `raw` 🔬 | next/00、core/00、计划 §7 | 已关闭 |
| C-41 | `raw × Vec/String` | next/00 | 已关闭（转为阶段 4 指针） |
| C-42 | `borrow × T?` | next/00 | 已关闭 |
| C-43 | 归级顺序 | core/04 §7.3 | 已关闭（防御分支的级别见 M-W9/D-7） |
| C-44 | 正常结束中的故障 | core/04 §7.3、next/02 §11.3 第 6 步 | 已关闭 |
| C-45 | 拆除中的故障名 | core/04 §7.6 | 已关闭 |
| C-46 | `name_of` 示例 | next/04 §4.2 | 已关闭 |
| C-47 | `Document` 示例 | next/04 §5 | 已关闭 |
| C-48 | next/01 陈旧条文 | next/01 | 已关闭 |
| C-49 | `static` / `@tls × 视图` | core/00 | 已关闭 |
| C-50 | 错误载荷 × guard 码 | core/00 | 已关闭 |
| C-51 | 组合矩阵缺码 | next/00 | 已关闭 |
| C-52 | `W0301` 触发面 | next/00、next/08 | 已关闭 |
| C-53 | core/04 §7.5 级别列 | core/04 | 已关闭 |
| C-54 | §7.5 / §7.6 次序 | core/04 | 已关闭 |
| C-55 | next/03 附录 B 第 15 条 | next/03 | 已关闭（同表第 6、13、14 条见 M-W0/D-1） |
| C-56 | `SlotBuf.put` | surface/03 | 已关闭 |
| C-57 | 原生链析构深度 | core/02 §3.2 | 已关闭（已接受边界） |
