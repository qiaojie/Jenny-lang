# 内存地址恒定与 `String` 两态化简合并提案（P-S + P-F 合一）

> **状态**：已落地（2026-10-30，规范切片 M-S1，日志见 [`2026-10-30_memory_simplification_landing.md`](../../log/2026-10-30_memory_simplification_landing.md)、回测见 [`2026-10-30_memory_simplification_landing_regression.md`](../../tests/2026-10-30_memory_simplification_landing_regression.md)，待验收线独立验收）。草案曾按 [2026-10-30 评审报告](../../tests/2026-10-30_memory_simplification_proposals_review.md) 合并修订
> **提出日期**：2026-10-29（2026-10-30 合并修订）
> **合并说明**：按评审报告 §3.2 与 §6.3，原 P-S（`String` 两态化简）与原 P-F（异步帧与纤程控制块地址固定，见 [`async_frame_non_moving_proposal.md`](./async_frame_non_moving_proposal.md)）相互耦合——二者合流后，[`core/00 §10.1`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 中的“可搬移存储”集合化为空集 $\varnothing$，`E0712_ADDRESS_REF_ACROSS_SUSPEND` 一步退役，故合并为本单一提案，作为独立的规范切片落地。
> **遵循宪章**：[`AGENTS.md`](../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺、第 7 条 L0 推演）
> **关联规划**：[`next_full_implementation_plan.md`](../next_full_implementation_plan.md)

---

## 1. 背景与动机

在 [`core/00 §10.1`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 中，全语言“可搬移存储（Movable Storage）”仅有三类实例：
1. **`String` 的 `0b10` 栈内联 SSO 内容**；
2. **未固定异步帧 `<Fn>_Frame` 的内联存储**；
3. **随纤程控制块搬移的 `FiberLocal` 槽**。

经 K0–K8 内存公理推演、M2b-1 参考执行器实现与 [2026-10-30 提案评审](../../tests/2026-10-30_memory_simplification_proposals_review.md) 核查，这三类“可搬移存储”以及挂起的 `String` `0b11` 共享子串，均源自 v2.0 时期为追求局部微优化而引入的前提假定，属于典型的 **R-B（全路径微优化引发跨卷规则膨胀）**。

---

### 1.1 部分一（P-S）：`String` 的 `0b10`（SSO）与 `0b11`（共享子串）造成的规则摩擦

在 v2.0 规范中，`String` 被设计为 **16B 四态编码**（`0b00` 字面量池、`0b01` RC 堆母串、`0b10` 0..15B 栈内联 SSO、`0b11` 零拷贝共享子串）。进入 MVP 重写时，`0b11` 被标为 deferred（`sub_string` 退化为拷贝），但保留了 **`0b10`（栈内联 SSO）**。

#### 1.1.1 `0b10`（栈内联 SSO）造成的 5 处规则与实现摩擦

1. **打破“字符存储地址恒定”，引入栈内可搬移源（`AX-P-4` / H2）**：
   - `0b00` 与 `0b01` 的字符字节位于静态只读段 `.rodata` 或 RC 堆块上，无论 `String` 16B 值本身如何按位移动（`own`）或复制，底层字符地址从出生到释放恒定不变；
   - 唯独 `0b10` SSO 将 0..15B 字符直接内联在 `String` 变量的 16B 栈槽内，导致从 `s.as_str()` 派生的 `str` 视图实际上指向**栈变量 `s` 自身的内存地址**。一旦 `s` 发生按位移动或所在帧搬迁，`str` 立即悬垂（UAF）。
2. **污染 L0 地址稳定公理 `A7`、`E0202` 与 `E0712`（[`core/00 §10.1 / §11.1 / §12.1`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md)、[`core/05 §5`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md)、[`next/02 §1.3`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)）**：
   - 因为编译器静态无法区分运行期 `String` 是 `0b00`、`0b01` 还是 `0b10`，规范被迫规定“`String` 内容静态一律按可搬移存储处理”；
   - 在 `async fn` 中，哪怕 `val s: String = String.from_str("short")` 处于冻结状态，从 `s` 派生的 `str` 视图跨越 `.await` 挂起点也会被 `E0712_ADDRESS_REF_ACROSS_SUSPEND` 一刀切拒绝（35 号 `A7-N1`）。
3. **扭曲 C ABI 物理传参约定与形参落点表（[`core/01 §3.2`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`core/02 §2.6`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)）**：
   - 16B 的不可变描述符原本可直接通过双寄存器按值传参；
   - 但为保证 `0b10` 态栈内地址在调用期有效，[`core/01 §3.2`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 被迫规定同步函数默认只读借用 `s: String` 必须传调用方栈槽只读指针 `const JnString*`，并在 `async fn` 形参落点表中专门将 `String` 与 `> 16B` 大结构体捆绑列为“按值搬入异步帧、禁止作返回视图源（`D-1′`）”。
4. **污染每一次字符读取的指令路径**：
   - 只要存在 `0b10`，`String` 的第一个 64 位字 `word0` 就可能是指针（`0b00`/`0b01`）也可能是前 8 个内联字符字节（`0b10`）；
   - 导致**每一次** `as_str()`、`len()`、`slice()`、`==`、`hash()` 都必须先执行分支 `tag == 0b10 ? &s.inline_bytes : s.ptr`，破坏了 `literal <: String <: str` 的零指令同构退化。
5. **增加 `jrt` 参考执行的建模负担**：
   - 为抓出 SSO 在 `own` 移动后旧栈槽失效的后果，`jrt` 不能只将 `String` 建模为引用计数资源（`Res`），还必须绑定所在栈槽存储单元（`Cell`）的代际号。

#### 1.1.2 `0b11`（零拷贝共享子串，原 deferred）不应回归的 5 条理由

1. **大母串内存滞留（Pinning Leak，Java JDK 1.6 `String.substring` 经典翻车教训）**：
   - 对 50 MB 的母串调用 `sub_string(100, 32)` 取出 32B 的 `String` 存入长期数据结构，若走 `0b11` 给母块 `rc++`，会导致 50 MB 母块被 32B 子串永久钉在内存中无法释放；为缓解该问题又被迫在 API 上暴露 `detach: bool = false` 参数，将内存滞留的心智负担转嫁给用户与 LLM。
2. **破坏 `String -> str` 的 62-bit `len` 二进制同构**：
   - `0b11` 在第二个 64 位字中塞入 `{ len: 31b, hdr_offset: 31b, tag: 2b }`，破坏了 `0b00` / `0b01` / `str` 统一的 `{ ptr: 64b, len: 62b, tag: 2b }` 同构布局。
3. **无法使用 `ptr - 4` 哈希缓存（`.hash()` 从 $O(1)$ 退化为每次 $O(N)$）**：
   - `0b11` 的 `ptr` 指向母串中间，既不能读 `ptr - 4`（母串正文），也不能写母块头部的 `hash_cache`（母串全串哈希），导致 `0b11` 子串每次求哈希都必须重扫字节。
4. **引入 2 GiB（31-bit）硬上限与额外错误分支**：
   - 偏移或长度达到 2 GiB 时被迫报错或隐式退化为拷贝。
5. **`str` 借用切片已覆盖零拷贝子串需求**：
   - Jenny 已有 `s.slice(start, len) -> str` 承担 0 分配、0 RC、62-bit 长度的零拷贝切片，并由 `core/03` 静态保证不逃逸、不滞留母串；`s.sub_string(start, len) -> String` 专职承担“分配独立紧凑的新拥有型字符串”，语义完全正交。

---

### 1.2 部分二（P-F）：“异步帧与纤程控制块在挂起点搬移”的前提定性与规则代价

#### 1.2.1 前提核实与定性（评审报告 §2 第 5 行）

1. **“帧在挂起点可按值搬移”在现行规范中仅是未兑现的 L2 实现目标，不是 L0 承诺**：
   - [`next/02 §1.3`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 已将“帧可按值搬移（免 `Pin` 位置无关）”降级标注为 **L2 实现目标（`目标值，待实测`）**，而非 L0 公理层对用户的承诺；
   - 与此同时，[`next/02 §1.2` 第 3 条](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 已规定“**子任务状态槽一律以指针形式存放（子帧独立分配），帧内不内联嵌套子帧**”，[`core/05 §3` 第 1 行](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) 亦明确“调用 `async fn` 时实参打包进 `<Fn>_Frame`，帧由运行时分配；所有者是冷 `Fiber` 值”。
   - 既然每个 `<Fn>_Frame` 本身就是运行时独立分配的块，由 `Fiber` 句柄与调度器队列传递 8B 帧指针 `Frame*` 天然无需在每次挂起/恢复时按值 `memcpy` 搬移整个状态帧。放弃“帧按值搬移”只是放弃一个尚未兑现且已被独立子帧分配取代的 L2 实现目标。

#### 1.2.2 为保留“帧与控制块可搬移”假定而付出的 4 处跨卷规则代价

1. **催生整条可搬移存储限制与诊断码 `E0712`**：
   - 因为假定异步帧在 `.await` 搬移，用户在 `async fn` 内对局部定长数组 `val buf: [256]u8 = [256]u8 { fill: 0 }` 取切片、或对帧内局部做模式借用绑定 `if box is some(x)`（35 号 `A7-N2`），只要跨越 `.await` 就被迫报错 `E0712_ADDRESS_REF_ACROSS_SUSPEND`。
2. **催生“出借帧运行期固定计数 `pin_count`（`M-H1-01 R2`）”与 `fiber.scope` 固定特例**：
   - 当父 `async fn` 将局部变量的 `mut x` 传给子 `async fn`（原地借用父帧槽位），或调用 `fiber.scope` 让子任务借用父帧局部时，一旦父帧在 `.await` 搬移，子任务持有的地址立即悬垂；
   - 为此 [`core/05 §3` 第 1、3、5、10、14、17 行](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) 与 [`next/02 §1.3 / §4`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 不得不引入“出借方帧在打包时把固定计数加一、区间终点减一”以及“`fiber.scope` 调用期间帧不搬移”的固定区间机制。
3. **催生 GC 影子槽动态改写 `base` 与复合根三步搬移协议（[`next/03 §3.3`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)）**：
   - 同步栈帧因地址不动，可直接挂入 `JnGcShadowFrame` 与 `JnGcCompositeRoot`；
   - 唯独异步帧为了应付“按值 `memcpy` 搬移”，不得不设计：① 影子槽经外部地址稳定节点间接注册，每次搬移改写 `base`；② 复合根每次搬移执行“摘除 → `memcpy` → 重新登记”三步协议，并要求窗口内无分配安全点。
4. **连累 `FiberLocal` 槽（[`core/05 §11` 第 12、14、17 行](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md)）**：
   - 因为假定纤程控制块也在挂起点搬移，`FiberLocal` 卡片不得不专门论证没有视图跨越控制块搬移点。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../AGENTS.md)、R-D）

- **A（编码心智负担最低）**：**大幅降低**。
  - 在 `async fn` 中，局部 `String` 视图（`A7-N1`）、局部定长数组切片、局部结构体/可空值借用绑定（`A7-N2`）跨越 `.await` 与同步函数行为完全一致，不再报错 `E0712`；
  - 用户无需理解 `sub_string` 是否会滞留大母串。
- **B（编译期形式化安全）**：**结构性化简，安全保证不降**。
  - P-S 与 P-F 合流后，全语言**可搬移存储集合化为空集 $\varnothing$**——一切用户可经地址引用到达的存储单元自创建至逻辑死亡期间物理地址恒定；
  - 退役 `E0712_ADDRESS_REF_ACROSS_SUSPEND`，消除出借帧固定计数 `pin_count`、`fiber.scope` 固定特例与 GC 复合根三步搬移协议；
  - 跨挂起点的地址引用安全由 `A1`、`A3`、`A5`、`A6`、`A9`、`A13 (a′)` 完备覆盖（完整 L0 纸面推演见 §4）。
- **C（性能目标与代价，遵循 R-D）**：
  - **正向收益**：
    1. 全语言所有 `String` 的 `ptr` 恒为首字节地址，`as_str()` 与 `len()` 恒为无分支位掩码指令，`ptr - 4` 恒有 $O(1)$ 哈希槽，16B 默认只读传参可直接走双寄存器；编译期字符串字面量（含 `""`）仍走 `0b00` 静态池（0 分配、0 RC）；
    2. 异步帧传递 8B `Frame*` 指针，省去挂起/恢复时 `memcpy` 状态帧的带宽开销，省去 `async mut` 运行期 `pin_count` 增减与 GC 复合根链表搬移重链操作。
  - **C 侧代价（去掉 SSO 的短字符串分配成本，评审报告 §3.1）**：
    - 移除 `0b10` SSO 后，运行期动态产生的非空短字符串（如整数/浮点 `to_string()`、动态拼接 `+`、非全串且非空的短 `sub_string()`）每个都需要一次原生堆分配加一次原子引用计数操作；`benchmarks/seed_10/` 中的日志聚合、HTTP 解析等负载包含此类短串构造；
    - **分配次数与吞吐变化：目标值（待实测，阶段 4 S4.2 C99 后端实测回填）**。

---

## 3. 核心设计变更

### 3.1 部分一：两态 16B `String`（`literal` / `String` / `str` 100% 二进制同构）

移除 `0b10`（SSO）并删除 `0b11`（共享子串 deferred 条款），`String` 固定为 **16B 两态描述符**：

| `tag`（bits 126..127） | 形态 | 物理布局（16B） | 前置 8B 头（恒在 `ptr - 8`） | 释放语义（`drop` / 作用域出口） |
| :---: | :--- | :--- | :--- | :--- |
| **`0b00`** | 字面量 / 静态池态 | `{ ptr: *const u8, len: u62, tag: 0b00 }` | `{ immortal_rc: 0xFFFFFFFF, hash: u32 }` | 空操作 |
| **`0b01`** | 原生 RC 堆串态 | `{ ptr: *const u8, len: u62, tag: 0b01 }` | `{ rc: atomic_u32, hash_cache: atomic_u32 }` | `rc` 原子减 1，归零释放堆块 |

1. **三类型 100% 位同构**：
   - `literal`、`String`、`str` 的 16B 布局完全一致：`word0` 恒为非空首字节指针 `ptr`，`word1` 低 62 位恒为字节长度 `len`，高 2 位为 `tag`（`literal` 与 `str` 的 `tag` 恒为 `0b00`）；
   - `String -> str` 退化与 `s.as_str()` 恒为清零 `word1` 最高 2 位（`word1 & ~(3ULL << 62)`），**0 分支、0 内存访问**。
2. **字符存储地址终身稳定，同步冻结不变**：
   - `String` 的底层字符永远驻留在静态池（`0b00`）或 RC 堆块（`0b01`）上，其地址不随 `String` 16B 描述符的按位移动而改变；
   - `s.as_str()` / `s.slice(...)` 的 `Origin` 仍记为绑定 `s`，在视图 `Live` 期间由 `A5` 静态冻结 `s`（禁止 `mut s`、`own s`、`s = ...`、`drop s`，报 `E0202`），防止 `0b01` 堆块在 `rc == 1` 时被释放。
3. **传参约定澄清（仅改物理传参方式，不改借用与视图逃逸规则，评审报告 §3.4）**：
   - 在同步函数中，从默认只读形参 `s: String` 派生的视图 `s.as_str()`（`Origin = {In(s)}`）作为返回视图流出，**在现行 [`core/03 §3.3`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 中本来就允许**（当调用方实参为语句级临时值时，仍由 `core/03 §3.4` 禁止吸收进长寿绑定）。**本提案不放宽也不改变任何借用或视图逃逸规则**；
   - 改变的仅是 [`core/01 §3.2`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 的**物理传参约定**：同步默认只读形参 `s: String` 无需再为“保证 SSO 栈内地址有效”而强制传栈槽指针 `const JnString*`，可按 16B 双寄存器按值传递（零计数借用，调用方实参在调用期保活底层 `0b01` 堆块）。
4. **`sub_string` 终局定型**：
   - `s.sub_string(start: i64, len: i64) -> String ! StrError` 正式定型为独立拥有型子串（当 `len == 0` 时返回静态空串 `0b00`，当 `start == 0 && len == s.len()` 时直接 `retain` 返回 `s`，其余分配独立 `0b01` 堆块并拷贝 `len` 字节），删除“`0b11` deferred”条款。

---

### 3.2 部分二：异步帧与纤程控制块终身地址固定（Non-moving Frame & Control Block）

1. **分配与所有权不变，物理地址终身恒定**：
   - 调用 `async fn` 时，运行时在堆（或线程/域帧池）中分配 `<Fn>_Frame`，其物理地址从创建（打包实参）起至帧销毁释放止**恒定不变**；
   - `Fiber<T ! E>` 句柄是持有该帧指针的 8B `UniqueMove` 值；传递或移动 `Fiber` 句柄只移动 8B 指针，不搬移 `<Fn>_Frame` 本体；
   - 纤程控制块（含内嵌的 `FiberLocal` 槽表）自纤程创建至终止物理地址同样恒定不变。
2. **打包进帧的活跃变量范围（[`next/02 §1.2` 第 2 条](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)）**：
   - 凡自身活跃区间跨越 `.await`、或**作为跨 `.await` 的视图 / 借用绑定之 `Origin` 源**的参数、局部变量与**无名临时值**（语句级临时、实参中间值、方法链临时接收者、构造中已求值的字段临时），以及 `NeedsDrop` 作用域跨越 `.await` 的局部变量，一律分配在 `<Fn>_Frame` 固定槽位中（不放在挂起即弹出的临时 C 调用栈上）。例：`use(make_string().as_str(), other().await)` 中临时 `String` 的视图在同一语句内跨越 `.await`，该临时须分配帧槽，生命期到语句结束。此规则与 [`next/03 §3.1`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 第 6 条“安全点活跃集公理”同类：后者要求跨分配安全点的无名 `gc` 值登记为根，本条要求跨挂起点的无名值进帧；
   - `new stack [n]T` 分配在 OS 线程 TLS `local_arena` 上（不在 `<Fn>_Frame` 内），并在 `.await` 前回拨水位，仍按 [`next/07 §5.1`](../../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md) 由 `A6`（`E0203`）禁止跨 `.await` 存活。
3. **消解与保留的机制清单**：
   - **退役 `E0712_ADDRESS_REF_ACROSS_SUSPEND`**：P-S 与 P-F 合流后，可搬移存储为空集 $\varnothing$，`E0712` 在 [`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 中标为 `退役`；
   - **删除出借帧运行期固定计数 `pin_count` 与 `fiber.scope` 帧固定特例**：[`next/02 §1.3 / §4`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 与 [`core/05 §3`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) 中，`async mut` 原地借用与 `fiber.scope` 子任务借用父帧局部天然指向固定的父帧地址，无需维护 `pin_count`；
   - **简化异步帧 GC 根登记（[`next/03 §3.3`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)）**：`<Fn>_Frame` 直接内嵌固定地址的影子槽描述符与 `JnGcCompositeRoot` 节点，创建时注册一次，正常结束/取消析构时按 LIFO 逐个先析构再摘根；删除第 1 条“搬移时改写 `base`”与第 2 条“复合根三步搬移协议（摘除 → `memcpy` → 重新登记）”；
   - **明确保留取消协议 `(a′)`（评审报告 §4.4）**：在 [`next/02 §1.4`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)、[`core/05 §3` 第 14 行](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) 与 [`core/00` 附录 D.5](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 中，**取消协议 `(a′)`（“父帧在等待子帧 `.await` 处被取消时，必须先驱动子帧完成取消展开并终止，随后再按 LIFO 逆序析构父帧局部变量”）完整保留**！因为子帧可能经 `FrameBorrows` 或 `async mut` 借用了父帧局部，“子帧先终止、父帧后析构”是寿命公理 `A6` 与出口公理 `A13` 的要求；本次删去的仅是其中“出借帧固定计数 `pin_count` 减一”这一步；
   - **明确保留 `D-1′`（`async fn` 按值搬入帧的形参不作返回视图源，`E0207`）**：按值搬入 `<Fn>_Frame` 的形参副本在 `Fiber` 完成返回时随帧销毁，仍由 `A6` / `core/03 §3.3`（`E0207`）禁止将其内部视图作为 `async fn` 返回值流出。

---

## 4. `A7`（地址稳定）的 L0 纸面推演（[`AGENTS.md §3.2` 第 3 条、§4 第 7 条](../../../AGENTS.md)，评审报告 §4.3）

### 4.1 `A7` 条文改写与公理依赖表核对

1. **为什么保留 `A7` 编号并改写为恒定陈述**：
   - 将 [`core/00 §11.1 A7`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 改写为：
     > **A7（地址稳定）**：用户可经地址引用（视图、借用绑定、编译器为借用保存的地址）到达的一切存储单元——同步栈帧槽位、异步帧 `<Fn>_Frame` 槽位（含跨 `.await` 的无名临时值槽）、原生独占堆块、原生计数堆块与两态 `String` 字符缓冲、Arena 块、托管堆对象、句柄载荷对象、静态区、`ThreadLocal` 与 `FiberLocal` 槽——自创建至逻辑死亡期间物理内存地址恒定不变。白盒容器（`Vec`、`HashMap` 等）扩容导致的内部缓冲区替换属于对容器根的 `mut` 写入，由 `A3`（独占）与 `A5`（冻结）在编译期（或共享路径下由 `A9` 在运行期）拦截。
     >
     > **范围限定**：句柄表、Arena 表、弱侧表、`gc` 访问侧表等运行时内建表属语言内建存储，不对用户开放，不在本公理范围内——它们可以扩容搬移（[`next/05 §2.1`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)），语言层与运行时一律经表项下标 `idx` 访问表项，不保存表项地址，因此不产生可悬垂的地址引用。
   - 保留 `A7` 槽位使 `A1`–`A16` 编号体系在全部规范卷与回测清单中保持稳定。
2. **核对 [`core/00 §11.5`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 公理依赖表**：
   - `A7` 行：原依赖为 `A1、目标存储、固定区间`，删除“固定区间”后更新为 `A1、目标存储`；
   - `A12`（边界守恒）依赖 `A7`：`A12` 要求跨挂起点、跨纤程/线程投递边界的引用在其活跃期内目标存储有效且地址不漂移。改写后的 `A7` 直接给出“一切存储单元在存活期内物理地址恒定”的全局基石，使 `A12` 在挂起点与投递边界上无需任何“固定区间”特例即可直接归约为 `A3`（状态互斥）、`A4`/`A6`（来源与寿命覆盖）与 `A14`（域隔离）。

### 4.2 退役 `E0712` 后，“地址引用跨挂起点”由哪些公理承担？

下表只覆盖 §4.1 范围内（用户可经地址引用到达）的存储；运行时内建表按 §4.1 范围限定处理，不产生地址引用。

逐一检验原本可能跨 `.await` 挂起点的所有地址引用（视图 `str` / `[]T` / `dyn Trait` / 栈闭包、模式借用绑定 `is some(x)`、`async mut` 原地借用）：

| 目标存储类别 | 跨 `.await` 时的物理地址稳定性（`A7`） | 跨 `.await` 期间防提前释放（`A1` / `A6` / `A13`） | 跨 `.await` 期间防覆写或扩容重分配（`A3` / `A5` / `A9`） | 承担公理与拦截诊断码 |
| :--- | :--- | :--- | :--- | :--- |
| **原可搬移类 ①：异步帧 `<Fn>_Frame` 内联槽位**（含跨 `.await` 的无名临时值槽，§3.2 第 2 条；局部 `[N]T`、局部 `struct`/`enum`/`T?`、帧内形参） | `<Fn>_Frame` 独立分配，自创建至帧释放地址恒定（§3.2.1）；作为跨 `.await` 引用源的局部一律分配在帧固定槽中（§3.2.2） | 当前正在本帧 `.await` 挂起点内，本帧尚未返回；若被取消，按 `(a′)` 先等子帧终止再按 LIFO 析构本帧局部（`A6`、`A13`）；视图不得逃出本帧返回（`E0203` / `E0207`） | 视图或借用绑定 `Live` 期间，帧内源绑定处于 `Frozen`（或 `MutBorrowed`），禁止跨 `.await` 前后对源做覆写、`mut` 借用、`own` 移交或 `drop`（`E0202` / `E0106`） | **`A1` + `A3` + `A5` + `A6` + `A13`**（`E0106`、`E0202`、`E0203`、`E0207`） |
| **原可搬移类 ②：两态 `String` 底层字符缓冲** | 移除 `0b10` SSO 后，字符只驻留在 `.rodata`（`0b00`）或 RC 堆块（`0b01`），从分配到 `rc == 0` 地址恒定（§3.1） | `v = s.as_str()` 活跃期间，帧内绑定 `s` 被 `A5` 冻结（禁 `drop s`、`own s`、`s = ...`），`s` 持有的那份强引用使 `rc >= 1` 跨 `.await` 必不归零（`A1` + `A5`） | `String` 内容不可变（`core/05 §5` 第 7 行）；对绑定 `s` 的重赋值被 `A5` 拦截（`E0202`） | **`A1` + `A5` + `A6`**（`E0202`、`E0203`） |
| **原可搬移类 ③：`FiberLocal<T>` 槽** | 纤程控制块自纤程创建至终止地址恒定（§3.2.1） | 访问闭包不是 `async`（内部写 `.await` 报 `E0701`），且返回值禁视图（`E0709`），借用区间在单次同步调用内闭合，根本无法跨越 `.await` | 同键重入由 `A9` + `A15`（`E0714` / `RUNTIME_BORROW_VIOLATION`）拦截 | **`A6` + `A9` + `A15`**（`E0701`、`E0709`、`E0714`） |
| **动态容器缓冲（`Vec<T>` 等）** | 堆缓冲在不扩容时地址恒定 | 容器绑定 `v` 在帧内被 `A5` 冻结保活 | 任何触发扩容搬移的操作（`v.push`、`v.reserve`）均要求 `mut v`，在视图 `Live` 期被 `A3`/`A5` 拒绝（`E0202`）；经 `gc` 共享路径则由 `A9` `KB` 守卫拦截（`RUNTIME_BORROW_VIOLATION`） | **`A3` + `A5` + `A6`（或 `A9`）**（`E0202` / `RUNTIME_BORROW_VIOLATION`） |
| **线程栈动态数组（`new stack [n]T`）** | 分配在线程 `local_arena`，在 `.await` 前回拨水位 | 寿命止于 `.await` 前，跨 `.await` 持有其切片违反 `A6`（寿命） | [`next/07 §5.1`](../../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md) 明确规定跨 `.await` 报 `E0203_VIEW_OUTLIVES_SOURCE` | **`A6`**（`E0203`） |

**推演结论**：原三类可搬移存储转为固定地址后，退役 `E0712` 不会打开任何悬垂或别名改写缺口；一切跨挂起点的地址引用安全由 **`A1` + `A3` + `A5` + `A6` + `A9` + `A13`** 完备承担。

### 4.3 正反例对（[`AGENTS.md §3.3` 第 5 条](../../../AGENTS.md)）

- **正例 1（`35 号 A7-P2`，由原 `A7-N1` 翻转）**：`async fn` 内局部 `val s: String = String.from_str("short")`，取 `val v: str = s.as_str()` 后跨 `tick().await?` 再读 `v`。两态 `String` 缓冲在 RC 堆上且 `s` 在固定帧槽中被冻结保活，期望零诊断（`expect=-`），运行期无 UAF。
- **正例 2（`35 号 A7-P3`，由原 `A7-N2` 翻转）**：`async fn` 内局部 `var box: i64? = n`，在 `if box is some(x)` 分支内跨 `tick().await?` 后读借用绑定 `x`。`box` 位于固定地址的 `<Fn>_Frame` 槽位且在分支内受借用冻结，期望零诊断（`expect=-`），运行期无 UAF。
- **正例 3（新增 `35 号 A7-P4`）**：`async fn` 内 `use(make_string().as_str(), other().await?)`——临时 `String` 的视图在同一语句内跨越 `.await`。临时按 §3.2 第 2 条分配帧槽、生命期到语句结束，期望零诊断（`mode=parse expect=-`），运行期无 UAF。
- **反例（由 `A5` / `E0202` 与 `A6` / `E0203` 承担，无需 `E0712`）**：
  - 若在 `val v: str = s.as_str()` 活跃并跨 `tick().await?` 期间写 `s = String.from_str("other")` 或 `drop s`，由 `A5` 报 **`E0202_VIEW_SOURCE_MUTATED`**（已有 `E0202` 语料覆盖）；
  - 若对 `val buf = new stack [16]u8 { fill: 0 }` 在 `tick().await?` 后读 `buf[0]`，由 `A6` / `next/07 §5.1` 报 **`E0203_VIEW_OUTLIVES_SOURCE`**。

---

## 5. 受影响的规范卷、语料与计划清单（评审报告 §3.3、§4.1、§4.2）

### 5.1 规范卷修改清单

| 类别 | 文件路径 | 具体修改位置与内容 |
| :--- | :--- | :--- |
| **L0 公理卷** | [`docs/design/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) | 1. **§1 域表后说明 & §2.2 表**：`String` 改为“16B 两态（字面量态 / RC 堆串）”，删去“未固定异步帧搬移”表述；<br>2. **§10.1“可搬移存储与固定区间”**：改为“存储地址恒定性”，说明三类原实例均已地址固定，删去“未固定帧 / 固定区间”概念；<br>3. **§11.1 `A7`**：按本提案 §4.1 改写为全存储地址恒定公理，删去 `E0712` 与 SSO 推论；<br>4. **§11.5 公理依赖表**：`A7` 行依赖从 `A1、目标存储、固定区间` 改为 `A1、目标存储`；<br>5. **§12.1 静态诊断归属表**：`E0202` 行归属从 `A3、A5；SSO 部分归 A7` 改为 `A3、A5`；删除 `E0712` 行（已退役）；<br>6. **§12.3 无诊断码规则表**：`async mut 原地借用与出借帧固定` 改为 `async mut 原地借用`（归属从 `A3 + A7` 改为 `A3`）；`fiber.scope 规则 4 与帧固定` 改为 `fiber.scope 规则 4`（归属从 `A7 + A12` 改为 `A12`）；<br>7. **附录 A & 附录 D**：“字符串三态与 RC”改为“字符串两态与 RC”；附录 D.2 删除“出借帧固定区间”行；附录 D.6“挂起点”消费者去掉 `A7`。 |
| **L0 类型卷** | [`docs/design/specs/core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) | **§3.2**：标题与表格改为两态（`0b00` + `0b01`），删去 `0b10` SSO 行与 `0b11` deferred 行；更新 `==`、`hash`、16B 按值借用传参、`drop` 说明。 |
| **L0 借用卷** | [`docs/design/specs/core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) | **§2.6 物理传参约定与形参落点表**：更新 `String` 默认只读传参说明（16B 按值，视图规则不变）。 |
| **L0 视图卷** | [`docs/design/specs/core/03_views_and_origin.md`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) | **§3.2 冻结完备性论证**：删去“SSO 内联地址随移动风险”，只保留“强持有位置保活（防 `rc == 1` 释放）”。 |
| **L0 存储卡片** | [`docs/design/specs/core/05_storage_classes.md`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) | 1. **§3 异步帧卡片**（第 1、3、5、8、10、14、15、17 行）：帧自创建至释放地址固定；删去出借帧固定计数 `pin_count`、`fiber.scope` 固定特例、GC 复合根三步搬移与 `E0712`；**第 14 行明确保留取消协议 `(a′)`（先等被 `.await` 的子帧终止，再析构父帧局部）**；<br>2. **§5 原生堆：计数卡片**（第 2、8、15、16、17 行）：删去 SSO（H2 / `AX-P-4`）、`E0712` 与 `0b11` deferred 挂账；<br>3. **§11 `FiberLocal` 槽卡片**（引言及第 12、14、17 行）：控制块地址自纤程创建至终止固定（跨 worker 迁移的是纤程调度归属，控制块指针地址不变）。 |
| **L1 标准库卷** | [`docs/design/specs/surface/03_stdlib_surface.md`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) | **§4 `sub_string`**：备注去掉“`0b11` deferred”，定型为独立拥有型子串。 |
| **vNext 并发卷** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) | 1. **§1.2 第 2 条**：打包范围由“参数、局部变量”扩为“参数、局部变量与无名临时值”，并明确作为跨 `.await` 视图 / 借用绑定之 `Origin` 源者同样进帧（本提案 §3.2 第 2 条）；<br>2. **§1.3**：改为“帧自创建至释放地址固定”，删去 `E0712` 与出借帧固定计数 `pin_count` 条款；<br>3. **§1.4**：**保留取消协议 `(a′)` 次序**，仅删去固定计数递减；<br>4. **§4**：删去 `fiber.scope` 帧固定特例描述。 |
| **vNext 托管堆卷** | [`docs/design/specs/next/03_gc_and_managed_heap.md`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) | **§3.3 异步帧中的根**：删除第 1 条“搬移时改写 `base`”与第 2 条“复合根三步搬移协议（摘除 → `memcpy` → 重新登记）”，统一为创建时注册、析构时按 LIFO 先析构再摘根。 |
| **诊断注册表** | [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) | `E0712_ADDRESS_REF_ACROSS_SUSPEND` 状态由 `vnext` 改为 `退役`；运行 `node src/jenny.ts diag-sync`，移除 `compiler/tests/spec_corpus/E0712/`。 |

### 5.2 35 号公理语料（[`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md)）逐条处置清单（评审报告 §4.2）

| 用例 ID（行号） | 现行状态 | 处置方式 | 修改后详情 |
| :--- | :--- | :--- | :--- |
| **`A7-N1`**（L551–564） | `mode=parse expect=E0712`（局部 `String` 派生 `str` 跨 `.await`） | **翻转为正例，改编号为 `A7-P2`** | 改函数名 `bad -> good_str_across_await`，围栏改为 `jenny k0 A7-P2 mode=parse expect=-`；说明文字改为：“两态 `String` 底层字符位于堆块/静态池且 `s` 在固定帧槽内受 `A5` 冻结保活，视图 `v` 跨 `.await` 地址稳定。期望零诊断。” |
| **`A7-N2`**（L566–580） | `mode=parse expect=E0712`（帧内局部 `box: i64?` 的借用绑定 `is some(x)` 跨 `.await`） | **翻转为正例，改编号为 `A7-P3`** | 改函数名 `bad -> good_borrow_bind_across_await`，围栏改为 `jenny k0 A7-P3 mode=parse expect=-`；说明文字改为：“`<Fn>_Frame` 自创建至释放地址固定，`box` 位于帧槽且在分支内冻结，借用绑定 `x` 跨 `.await` 地址稳定。期望零诊断。” |
| **`A7-P1`**（L582–595） | `mode=parse expect=-`（`async fn mutate(mut v: String)` 内 `v.as_str()` 跨 `.await`） | **保留正例 `expect=-`，改写说明文字** | 说明文字去掉“出借帧在区间内固定”，改为：“`v` 的目标在调用方固定帧内且两态 `String` 字符缓冲地址恒定，视图 `Live` 不超出被调方执行。期望零诊断。” |
| **`A7-P4`**（新增，置于 `A7-P3` 之后） | — | **新增正例** | 围栏 `jenny k0 A7-P4 mode=parse expect=-`：`async fn` 内 `use(make_string().as_str(), other().await?)`；说明文字：“跨 `.await` 的无名临时值按 next/02 §1.2 第 2 条进帧，临时 `String` 的视图在同一语句内跨挂起点地址稳定。期望零诊断。” |
| **`A3-N8` / `A3-N9`**（L474–512） | `mode=parse expect=E0106` | **保留反例，微调小节标题** | L474 小节标题从 `### A3 借用状态（async mut 原地借用与出借帧固定）` 改为 `### A3 借用状态（async mut 原地借用）`；L476 依据去掉 R2。 |
| **`A3-P3`**（L513–530） | `mode=parse expect=-`（H1 S15 冷帧期间调用方在 `other().await` 挂起） | **保留正例 `expect=-`，改写说明与运行级断言** | L530 改为：“H1 S15：冷帧期间 `C` 在 `other().await` 挂起，`C` 帧地址恒定且 `v` 处于 `MutBorrowed` 独占区间；`fut` 消费后区间结束，`v` 恢复可用。期望零诊断；运行级断言：打包到 `fut.await` 完成之间 `v` 保持独占锁定、帧地址不变，之后恢复可用。” |
| **`A13-P1`**（L863–875） | `mode=parse expect=-`（H1 S7 `caller` 在 `.await fut` 处被取消） | **保留正例 `expect=-` 与 `(a′)`，仅删固定计数表述** | L875 改为：“H1 S7：`caller` 在 `.await fut` 处被取消时，**按 (a′) 先等 `mutate` 终止，再按 LIFO 析构 `v` 一次**。期望静态零诊断；运行级断言取消路径上 `v` 析构 1 次、`mutate` 局部先于 `caller` 局部析构。” |

### 5.3 整体实施规划（[`next_full_implementation_plan.md`](../next_full_implementation_plan.md)）阶段 3 删减项（评审报告 §4.1）

落地本提案时，同步修订 [`next_full_implementation_plan.md`](../next_full_implementation_plan.md) 以下条目：
1. **§4.4 S3.1**：
   - 静态检查器列：删去第 2 条“`A7` 地址稳定检查（`E0712_ADDRESS_REF_ACROSS_SUSPEND`）”；
   - `jrt` 列：删去第 2 条“每个挂起点模拟‘未固定帧重分配地址’，未固定帧的地址引用跨挂起点即触发 `STALE_REF`”（改为验证帧槽与两态 `String` 跨挂起点地址保持稳定，`A7-P1`～`A7-P4` 运行无违例）；
   - 验收语料列：`spec_corpus` 去掉 `E0712`；35 号改为 `A7-P1`、`A7-P2`、`A7-P3`、`A7-P4`。
2. **§4.4 S3.2**：
   - 切片标题从 `冷 Fiber、FrameBorrows 与 async mut 固定` 改为 `冷 Fiber、FrameBorrows 与 async mut 原地借用`；
   - `jrt` 列：删去第 2 条“出借帧固定计数 `pin_count`”；第 3 条取消协议 `(a′)` 保留“先驱动子帧完成取消展开，再按 LIFO 析构父帧局部”，删去“减 `pin_count`”；第 4 条异步帧根协议删去“`jrt` 在挂起点模拟帧搬移，执行‘摘除 → 搬移 → 重登记’三步协议并断言窗口内无分配安全点”（保留冷纤程创建时登记、取消路径逐字段先析构再摘根、按 `__state` 只追踪当前存活字段及审计四项检验为 0）。
3. **§6.1 第 3 项 & §9 进度表**：
   - §6.1 删去“异步帧固定（`pin_count`）同理按运行期出借事件计数”；
   - §9 进度表中 `E0712` 计入已退役诊断码。

---

## 6. 回测计划与落地顺序（[`AGENTS.md §3.3` 第 4–5 条](../../../AGENTS.md)，评审报告 §6.2、§6.3）

### 6.1 按 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) §2 反查的公理与 §3 用例回测

1. **§2 位置反查结果**：
   - 本提案触及 `core/00 §1–§12`、`core/01 §3.2`、`core/02 §2.6`、`core/03 §3.2`、`core/05 §3 / §5 / §11`、`next/02 §1.2–§1.4 / §4`、`next/03 §3.3`、`next/08`；
   - 反查需回测的公理：**`A3`、`A4`、`A5`、`A6`、`A7`、`A12`、`A13`、`A16`**。
2. **§3 纸面与可执行用例逐项回测方式**：
   - **35 号语料（E14）**：`A7-P1`、`A7-P2`（原 `A7-N1`）、`A7-P3`（原 `A7-N2`）、`A7-P4`（新增）、`A3-N8`、`A3-N9`、`A3-P3`、`A3-P4`、`A13-P1` 跑 `k0_axiom_examples.ts` 验证解析与期望一致；
   - **32 号 §4（`AX-G-1`、`AX-K-4`）**：按原出处推导链重推——`AX-G-1`（帧内非 `String` 局部借用跨挂起点）与 `AX-K-4`（`fiber.scope` 父帧固定）原推导均以“未固定异步帧在挂起点搬移”为前提，帧终身地址固定后两者恒成立，在落地日志中登记推导链重写；
   - **34 号（`34-B1`–`34-B5`、`RV3-1`）**：逐条重推原 `E0712` 与固定区间场景，确认在帧与两态 `String` 地址恒定后无悬垂，并在落地日志中登记；
   - **K5 论证稿 §4（`J3`）与 H1 §5（`H1-S7`、`H1-S13`、`H1-S15`）**：重推确认保留 `A3` 独占区间与 `(a′)` 取消次序后，去掉 `pin_count` 不影响任何安全性结论；
   - **访问 API §7（`API-7.2`）**：纤程控制块地址固定后，`FiberLocal` 槽无搬移点，`API-7.2` 自然满足；
   - **回测清单更新**：同步更新 `regression_catalog.md` §3 `A7` 下的 35 号用例列表（`A7-P1、A7-P2、A7-P3`），确保 `node compiler/tools/regress.ts --catalog` 通过。

### 6.2 `regress.ts` 可执行套件基线预期变化

落地切片执行 `node compiler/tools/regress.ts` 全套 E1–E24，预期基线变化如下（其余套件数字不变）：
- **E2（`diag-check`）**：通过；`E0712` 从 `vnext` 转为 `退役`（105 码总表不变，退役静态码数 `+1`）；
- **E11（`tests/diagnostics/run_tests.ts`）**：同步更新注册表状态计数快照后 14 通过；
- **E14（`tools/k0_axiom_examples.ts`）**：71 → 72 条（`A7-N1`/`A7-N2` 原地翻转为 `A7-P2`/`A7-P3`，仍为 `mode=parse`；新增 `A7-P4`，`mode=parse`）：`run 29/29, gap 6, parse 37/37`；
- **E16（`tools/spec_corpus.ts --strict`）**：移除已退役的 `compiler/tests/spec_corpus/E0712/`（2 条 `gap` 用例 `E0712-N1`、`E0712-P1`），总条数 `233 -> 231`（`run 140/140, gap 91, known 0`，覆盖 `98 / 98` 现行/vnext 码）；
- **E23（`tools/ref_exec.ts`）**：总单元数因移除 `E0712` 2 条 `gap` 语料相应减 2（`314 -> 312`），健全性缺陷维持 `0（内存）/ 0（类型）`。

### 6.3 落地顺序（评审报告 §6.3）

- 本提案（P-S + P-F 合一）作为**独立的规范切片**落地，不夹在 `S1.x` 代码实现切片中，落地后交验收线独立验收；
- 不阻塞 `S1.2` 开工，但应在 **`S3.1` 开工前**完成（越早落地，越早卸下规范与语料中的 `E0712` / SSO / `pin_count` 包袱）。
