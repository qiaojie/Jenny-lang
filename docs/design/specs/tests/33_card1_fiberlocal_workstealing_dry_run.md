# 33 号：CARD-1 推演——`FiberLocal` 槽绕过 `WorkStealing` 的 worker 表不跨挂起点

> **日期**：2026-10-27
> **对象**：[存储类别卡片草案](../../../plan/storage_class_cards_draft.md) §6 CARD-1；登记为修改清单 M-CD-01。
> **依据**：next/02 §2.1（上下文表）、§2.3（投递入口）、§7.2（三种局部存储）；next/04 §1.2、§2、§3.2、§7；next/05 §7；[`FiberLocal` 访问 API 草案](../../../plan/fiberlocal_access_api_draft.md)（候选）；K0 第 3 版 §9 裁定 2（M-K3-08）。
> **性质**：纸面推演，不改规范与编译器。

---

## 1. 结论

| 项 | 结论 |
| :--- | :--- |
| CARD-1 | **确认 🔴**：经 `FiberLocal` 槽保存 `arena T`，可在另一个 worker 上通过代际校验并读取已释放的块（场景 S1）。是否触发取决于调度与另一 worker 的表项状态，但没有任何静态或运行期检查能挡住 |
| 适用范围 | 现行规范没有 `FiberLocal` 的访问 API（U13），单凭现行条文写不出这段程序；缺陷在 next/02 §7.2“`FiberLocal` 在任何上下文均允许”与访问 API 草案 §4.3 的组合上。**它阻塞 U13 关闭**，不是已落地规范中的 UAF |
| 受影响的值 | 只有 arena 一族（`arena T`、`arena str`、`BumpArena`）。`borrow T` 一族已被 M-K3-08 与投递入口挡住（S3） |
| 根因组 | G8（跨线程与 `WorkStealing` 边界），不在 G1、G2、G4，**T1 不触发** |
| 修复 | 建议 (a)：访问承载 `DomainBound(T)` 的 `FiberLocal<T>` 产生推导事实 `AccessDomainLocal`，由投递入口拦截（`E0704`），与 `@tls static` 同一机制。修复后重放 S1 被挡（§4） |

## 2. 前提核对

| # | 前提 | 条文 | 成立 |
| :-: | :--- | :--- | :-: |
| P1 | `WorkStealing` 任务在 `.await` 后可在另一 worker 上恢复 | next/02 §2.1；存储域 SD-2 | ✅ |
| P2 | 投递入口只查帧 `Send` 与推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal` | next/02 §2.1 表、§2.3 | ✅ |
| P3 | `WorkStealing` 任务内可以创建 arena，worker 各有一张 arena 表 | next/02 §2.1；next/04 §3.2、§7 | ✅ |
| P4 | `arena T` 是 `{ idx, gen, obj }`，**不含载体身份**；校验只查 `table[idx].gen == gen`，对象地址不经表项取得 | next/04 §1.2 第 8、28 条；§4.1 | ✅ |
| P5 | 新表项写入“当前 gen”，各 worker 的表互相独立；每个 worker 第一个 arena 都可能落在 `idx = 0` 且 `gen` 相同 | next/04 §3.2 | ✅（实现常见情形） |
| P6 | `FiberLocal<T>` 对 `T` 无上下文限制，`WorkStealing` 中允许 | next/02 §7.2；访问 API 草案 §4.3、§5 | ✅ |
| P7 | 访问 `FiberLocal` 不产生 `AccessDomainLocal`（该事实只来自 `@tls static` 与 `spawn_local`） | next/02 §2.3、§7.2 | ✅ |
| P8 | 槽在纤程控制块内，不是帧字段；帧 `Send` 检查只看跨挂起点的帧字段 | next/02 §7.2；next/04 §7 | ✅ |

## 3. 场景

### S1：`arena T` 经槽跨 worker（🔴）

```jenny fragment
static LAST: FiberLocal<arena Node> =
    FiberLocal<arena Node>.define(fn() -> arena Node { return null })

async fn task() -> i64 {
    var a = BumpArena.new(4096)
    val p = new arena(mut a) Node { v: 7 }
    LAST.write(fn[p](mut s: arena Node) -> void { s = p })
    drop a
    tick().await
    return LAST.read(fn(s: arena Node) -> i64 {
        if s.get_opt() is some(n) { return n.v }
        return -1
    })
}
```

`tick()` 代表任意会挂起的异步调用。任务经 `pool.spawn_parallel` 投递到 `WorkStealing` 池。

| 步 | 动作 | 依据 | 检查结果 |
| :-: | :--- | :--- | :--- |
| 1 | 投递入口检查 | P2 | 帧中跨挂起点的字段只有 `__state` 等运行时字段：`a` 已在挂起点前 `drop`，`p` 在挂起点后不再使用。推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal`（P7）。**放行** |
| 2 | worker 1 上 `BumpArena.new` | P3 | worker 1 的表取得表项 `idx = 0`，`gen = g0` |
| 3 | 分配 `p` | next/04 §1.3 | `p = {0, g0, obj → worker 1 的块}` |
| 4 | `LAST.write` 存入 `p` | 访问 API 草案 §2 | `arena Node` 是 `TrivialCopy`，复制捕获合法；`R = void` 非视图。**放行** |
| 5 | `drop a` | next/04 §2 | 无派生借用存活（`p` 是值，不是借用），不触发 `E0202`。worker 1 表项 `gen → g0 + 1`；读者数为 0，**块立即释放** |
| 6 | `tick().await` | P1 | 挂起；恢复时调度到 worker 2 |
| 7 | 此时 worker 2 上另一任务正持有它自己的第一个 arena | P5 | worker 2 表项 `idx = 0`，`gen = g0` |
| 8 | `LAST.read` 中 `s.get_opt()` | P4 | 查 worker 2 的 `table[0].gen == g0`：**通过** |
| 9 | 读 `n.v` | — | 经 `obj` 读 worker 1 已释放的块：**UAF** |

**对照**：若第 6 步恢复在同一个 worker 上，`table[0].gen = g0 + 1 ≠ g0`，`get_opt()` 得 `null`，行为正确。所以缺陷的必要条件正是“跨 worker 迁移”，与 SD-2 不变式要防的情形一致。

### S2：`BumpArena` 本身经槽跨 worker（🟠，逻辑错乱）

把 S1 中的 `p` 换成 `BumpArena` 存进 `FiberLocal<BumpArena>`，在 worker 2 上析构：

- `BumpArena_drop` 按句柄的 `idx` 查 worker 2 的表，对**另一个任务的** arena 表项执行 `gen++`；
- 按句柄的 `head` 释放的是 worker 1 分配的块（原生内存可跨线程释放）；
- worker 1 的表项永远停在“存活”，worker 2 的无关 arena 被逻辑杀死：它的不带品牌的指针此后 `get()` 得 `Invalid`；若该表项随即进 freelist 被第三个 arena 复用，原所有者析构时还会再杀死第三个。

推演没有构造出直接的 UAF，但这是跨任务的确定性逻辑错乱，修复与 S1 相同。

### S3：`borrow T` 经槽跨 worker（被挡）

- 句柄路径：`WorkStealing` 任务推导集不得含 `AllocHandle`，worker 没有句柄表（P2）；
- `rcheck` 路径：K0 §9 裁定 2（M-K3-08）规定 `rcheck` 产出的 guard 不得逃逸出围栏块，写进槽即逃逸，编译期拒绝。

结论：被挡。若将来放宽这两条之一，须重新推演本场景。

### S4：其他上下文（不受影响）

- `ThreadPinned`：纤程不迁移线程，arena 表不变；
- `StrandSerial`：迁移时整个堆域（含 arena 表）随行（next/04 §7），表与槽一起走。

## 4. 修复方案比较

| 方案 | 内容 | 重放 S1 | 代价 |
| :--- | :--- | :--- | :--- |
| **(a) 建议** | 访问承载 `DomainBound(T)` 的 `FiberLocal<T>`（含首次访问触发的 `init`）产生推导事实 `AccessDomainLocal`；`spawn_parallel` 投递入口拦截，报 `E0704` | 第 1 步：推导集含 `AccessDomainLocal`，**拒绝投递** | 低：复用 `@tls static` 的现有机制；`WorkStealing` 中仍可用 `FiberLocal<i64>` 等非域绑定槽 |
| (b) | 一律要求 `¬DomainBound(T)`（与 `ThreadLocal` 的 `E0713` 同口径） | 定义处即拒绝 | 高：`ThreadPinned` / `StrandSerial` 中的 `FiberLocal<gc RequestContext>` 也被禁，失去主要用法 |
| (c) | `arena T` 增加载体身份，或槽记录所属 worker 并在迁移时校验 | 运行期检出 | 高：胖指针变宽或迁移路径加检查，与 next/04 的 16B 边界 ABI 冲突 |

**(a) 的覆盖面**：推导事实沿调用图传递，覆盖经直接调用的访问；经 `dyn` / `fn` 间接调用的访问，继承推导制在不可闭合调用边上的既有处理（01 号推演 🟠 簇），与 `@tls static` 的覆盖面完全相同，不另开缺口。

**须同步修改**：next/02 §7.2 `FiberLocal<T>` 行补写 `WorkStealing` 限制；访问 API 草案 §4.3 删除“`WorkStealing` 可以使用 `FiberLocal`，能否创建 `T` 由 `AllocGC` / `AllocHandle` 决定”的论证（它漏了 arena）；卡片草案 `FiberLocal` 槽卡片第 11、12 行。

## 5. 附带观察

存储域 SD-2 不变式“worker 表不跨挂起点”目前只靠“这些值 `¬Send`，留在帧里会被投递入口拒绝”来保证，**隐含假设是“值只能经帧跨越挂起点”**。本推演说明纤程控制块是帧之外的第二个跨挂起点的载体。落地 D1 不变式时应改写为：“`WorkStealing` 纤程跨越挂起点的全部状态——帧字段与纤程控制块内容（`FiberLocal` 槽）——不得含 `DomainBound` 值”，并逐项列出纤程控制块中的其余内容，确认没有第三个载体。
