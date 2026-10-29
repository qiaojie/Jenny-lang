# 异步帧与纤程控制块地址固定（Non-moving Frame）化简提案

> **状态**：草案（待用户拍板）
> **提出日期**：2026-10-29
> **遵循宪章**：[`AGENTS.md`](../../AGENTS.md) §3.3（改语言的流程）、§4 第 1–3 条（先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化）
> **前置协同提案**：[`string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md)（`String` 两态化简，移除 `0b10` SSO）
> **关联规划**：[`next_full_implementation_plan.md`](./next_full_implementation_plan.md)

---

## 1. 背景与动机

在 v2.0 规范（旧 07 卷）中，为了追求“无栈协程状态帧 `<Fn>_Frame` 可在调度器队列槽位之间按值 `memcpy` 搬移、免 `Pin` 位置无关”的微优化，规范假定 **`<Fn>_Frame` 与纤程控制块在每次 `.await` 挂起点都可能改变内存地址**。

然而，随着后续推演修补，这一“按值搬移帧”的假定早已失去其原本的性能前提，反而给 L0 安全公理层（`core/00`、`core/05`）、并发卷（`next/02`）与托管堆卷（`next/03`）留下了一整套连环补丁：

### 1.1 为什么“按值搬移 `<Fn>_Frame`”的前提早已不成立？

1. **子帧早已改为独立分配 + 指针持有**：
   - [`next/02 §1.2` 第 3 条](../design/specs/next/02_concurrency_and_fiber.md) 明确规定：“**子任务状态槽一律以指针形式存放（子帧独立分配），帧内不内联嵌套子帧**”；
   - [`core/05 §3` 第 1 行](../design/specs/core/05_storage_classes.md) 明确规定：“调用 `async fn` 时实参打包进 `<Fn>_Frame`，帧由运行时分配；所有者是冷 `Fiber` 值”。
   - 既然每个 `<Fn>_Frame` 本身就是运行时独立分配的一块内存，调度器队列传递 8B 帧指针 `Frame*` 比在每次挂起/恢复时按值 `memcpy` 整个状态帧更快、更简单。

### 1.2 “假定帧在挂起点搬家”引发的 4 处跨卷规则膨胀

1. **催生整条公理 `A7`（地址稳定 / 可搬移存储）与诊断码 `E0712`**：
   - 在 [`core/00 §10.1`](../design/specs/core/00_memory_model.md) 中，“可搬移存储”仅有三个实例：① 未固定异步帧的内联存储；② `String` SSO 内容；③ 随纤程控制块搬移的 `FiberLocal` 槽。
   - 因为假定异步帧在 `.await` 搬移，用户在 `async fn` 内对局部定长数组 `val buf = [256]u8 { fill: 0 }` 取切片、或对帧内局部做模式借用绑定 `if opt is some(x)`，只要跨越 `.await` 就被迫报错 `E0712_ADDRESS_REF_ACROSS_SUSPEND`。
2. **催生“出借帧运行期固定计数（`M-H1-01 R2`）”与 `fiber.scope` 固定特例**：
   - 当父 `async fn` 将局部变量的 `mut x` 传给子 `async fn`（原地借用父帧槽位），或调用 `fiber.scope` 让子任务借用父帧局部时，一旦父帧在 `.await` 搬移，子任务持有的地址立即悬垂；
   - 为此 [`core/05 §3` 第 1、3、5、14 行](../design/specs/core/05_storage_classes.md) 与 [`next/02 §1.3`](../design/specs/next/02_concurrency_and_fiber.md) 不得不引入“出借方帧在打包时把固定计数加一、区间终点减一”以及“`fiber.scope` 调用期间帧不搬移”的固定区间机制。
3. **催生 GC 影子槽动态改 `base` 与复合根三步搬移重注册协议（[`next/03 §3.3`](../design/specs/next/03_gc_and_managed_heap.md)）**：
   - 同步栈帧因地址不动，可以直接挂入 `JnGcShadowFrame` 与 `JnGcCompositeRoot`；
   - 唯独异步帧为了应付“按值 `memcpy` 搬移”，不得不设计：① 影子槽经外部地址稳定节点间接注册，每次搬移改写 `base`；② 复合根每次搬移执行“摘除 → `memcpy` → 重新登记”三步协议，并额外要求窗口内严禁出现安全点。
4. **连累 `FiberLocal` 槽（[`core/05 §11` 第 14 行](../design/specs/core/05_storage_classes.md)）**：
   - 因为假定纤程控制块也在挂起点搬移，`FiberLocal` 卡片也不得不写一段专门针对 `A7` 搬移点的守恒论证。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../AGENTS.md)）

- **A（编码心智负担最低）**：**大幅降低**。在 `async fn` 中，局部定长数组切片、局部结构体借用绑定跨越 `.await` 与同步函数行为完全一致，不再报错 `E0712`。
- **B（编译期形式化安全）**：**结构性化简**。与 [`string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md) 配合后，全语言**可搬移存储集合变为空集 $\varnothing$**——所有存储从创建到逻辑死亡地址恒定（容器扩容对缓冲区的替换已由 `A3`/`A5` 对容器根的写/冻结规则完备拦截）。
- **C（性能目标）**：**正向收益**。
  - 调度队列传递 8B 帧指针 `Frame*`，省去挂起/恢复时 `memcpy` 状态帧的带宽开销；
  - 省去 `async` 传 `mut` 实参时的运行期“出借帧固定计数”增减；
  - 省去 GC 复合根搬移时的双链表摘除与重链操作。

---

## 3. 核心设计变更

### 3.1 异步帧与纤程控制块终身地址固定（Non-moving Frame & Control Block）

1. **分配与所有权不变，物理地址固定**：
   - 调用 `async fn` 时，运行时在堆（或线程/域帧池）中分配 `<Fn>_Frame`，其物理地址从创建（打包实参）起至帧销毁释放止**恒定不变**；
   - `Fiber<T ! E>` 句柄是持有该帧指针的 8B `UniqueMove` 值；传递或移动 `Fiber` 句柄只移动 8B 指针，不搬移 `<Fn>_Frame` 本体；
   - 纤程控制块（含内嵌的 `FiberLocal` 槽表）自纤程创建至终止物理地址同样恒定不变。
2. **打包进帧的活跃变量范围（[`next/02 §1.2` 第 2 条](../design/specs/next/02_concurrency_and_fiber.md)）**：
   - 凡自身活跃区间跨越 `.await`、或**作为跨 `.await` 的视图 / 借用绑定之 `Origin` 源**的参数与局部变量，以及 `NeedsDrop` 作用域跨越 `.await` 的局部变量，一律分配在 `<Fn>_Frame` 固定槽位中（不放在挂起即弹出的临时 C 调用栈上）。
   - 注：`new stack [n]T` 分配在 OS 线程 TLS `local_arena` 上（不在 `<Fn>_Frame` 内），并在 `.await` 前回拨水位，故仍按 [`next/07 §5.1`](../design/specs/next/07_stack_dynamic_alloc.md) 由 `E0203` 禁止跨 `.await` 存活，规则不变。

### 3.2 由此消解与简化的规范机制

1. **退役 `E0712_ADDRESS_REF_ACROSS_SUSPEND` 与简化 `A7`**：
   - 配合 `String` 两态化简（移除 SSO）后，`core/00 §10.1` 中的三类“可搬移存储”（未固定异步帧、`String` SSO、`FiberLocal` 槽）全部成为固定地址存储；
   - [`core/00 §11.1 A7`](../design/specs/core/00_memory_model.md) 简化为一条静态陈述：“**一切存储单元自创建至逻辑死亡（或容器扩容覆写）期间物理地址恒定；容器扩容归属对容器根的 `mut` 写入，由 `A3` / `A5` 静态冻结拦截**”；
   - 在 [`next/08`](../design/specs/next/08_diagnostics_registry.md) 中将 `E0712_ADDRESS_REF_ACROSS_SUSPEND` 标记为 `退役`（与 `F9` 退役 `E0706` 同批或先行处理），移除 `compiler/tests/spec_corpus/E0712/`。
2. **删除“出借帧运行期固定计数”与 `fiber.scope` 固定特例**：
   - [`next/02 §1.3`](../design/specs/next/02_concurrency_and_fiber.md) 与 [`core/05 §3`](../design/specs/core/05_storage_classes.md) 中，`async` 调用传递 `mut` 实参（原地借用）与 `fiber.scope` 子任务借用父帧局部天然指向固定的父帧地址，无需维护任何运行期固定计数。
3. **简化异步帧 GC 根登记（[`next/03 §3.3`](../design/specs/next/03_gc_and_managed_heap.md)）**：
   - `<Fn>_Frame` 内直接内嵌固定地址的影子槽描述符与 `JnGcCompositeRoot` 节点：帧创建时注册一次，帧正常结束/取消析构时按 LIFO 逐个先析构再摘根；
   - 删除“搬移时改写 `base`”与“复合根三步搬移协议（摘除 → `memcpy` → 重新登记）”。
4. **保留 `D-1′`（`async fn` 按值搬入帧的形参不作返回视图源，`E0207`）**：
   - 注意区分“帧在挂起点不搬移（`A7`）”与“帧在 `async fn` 完成返回时销毁（`A6`）”：按值搬入 `<Fn>_Frame` 的 `> 16B` 形参副本在 `Fiber` 完成时随帧释放，故仍由 `A6` / `core/03 §3.3`（`E0207`）禁止将其内部视图作为 `async fn` 返回值流出，这属于寿命规则 `A6`，不受影响。

---

## 4. 受影响的规范卷与文件清单

| 类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **L0 公理卷** | [`docs/design/specs/core/00_memory_model.md`](../design/specs/core/00_memory_model.md) | §1 表后说明、§10.1“可搬移存储与固定区间”、§11.1 `A7` 改为全存储地址固定陈述，移除 `E0712` 引用 |
| **L0 存储卡片** | [`docs/design/specs/core/05_storage_classes.md`](../design/specs/core/05_storage_classes.md) | §3 异步帧卡片（第 1、3、5、8、10、14、15、17 行）：帧地址固定，删去出借帧固定计数、复合根三步搬移与 `E0712`；§11 `FiberLocal` 卡片第 14 行：删去控制块搬移表述 |
| **vNext 并发卷** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../design/specs/next/02_concurrency_and_fiber.md) | §1.2 补充视图源局部进帧；§1.3 改为“帧自创建至释放地址固定”，删去 `E0712` 与出借帧固定计数条款 |
| **vNext 托管堆卷** | [`docs/design/specs/next/03_gc_and_managed_heap.md`](../design/specs/next/03_gc_and_managed_heap.md) | §3.3 删除第 1 条改写 `base` 与第 2 条复合根三步搬移协议，统一为创建注册、销毁按序摘除 |
| **诊断注册表与语料** | [`docs/design/specs/next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md)、`compiler/tests/spec_corpus/E0712/` | `E0712` 状态改为 `退役`，运行 `diag-sync`，移除 `spec_corpus/E0712/` 并更新 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) |
| **整体实施计划** | [`docs/plan/next_full_implementation_plan.md`](./next_full_implementation_plan.md) | S3.4 切片范围中减除 `E0712` 与出借帧固定计数实现任务 |

---

## 5. 合并时机评估

- **对当前已实现代码（M1–M3、S1.1、`jrt`）的影响**：**0 行代码冲突**（`E0712` 与异步帧原本排在阶段 3 的 S3.3 / S3.4，目前尚未编写代码；`spec_corpus/E0712/` 当前为 `gap` 占位）。
- **推荐合并窗口**：与 [`string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md) **同批在当前窗口（S1.1 收口切入 S1.2 前）合入规范**。两项提案合流后，`core/00` 与 `core/05` 中关于“可搬移存储”的所有特例可一次性彻底清理干净。
