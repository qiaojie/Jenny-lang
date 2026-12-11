# 第 07 章：存储类别定义语义卡片与白盒写原语（Storage Classes & White-Box Write Primitives）

> **短代号**：`R07` ｜ **所属篇**：第二篇 · 所有权与内存模型 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：九类存储与两类可变全局根槽（`ThreadLocal` / `FiberLocal`）的 17 行定义语义卡片唯一出处，以及托管堆白盒写原语封闭清单与消除规则（F-4）；其中异步帧（§3）、`shared(mode) T`（§5）、`@tls static`（§9）与 `FiberLocal`（§11）随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效，外来内存（§10）随 `v0.3` / `v0.4` [`C02`](../candidate/02_domain_boundary_and_ffi.md) 生效。
> **引用纪律**：本章卡片与 [`R06`](./06_memory_model_and_axioms.md) §8–§10、附录 A 共同构成内存模型权威公理层，冲突仲裁按 [`R06 §1.2`](./06_memory_model_and_axioms.md) 公理层优先于专卷；专卷按“[`R07 §n`](./07_storage_classes.md) 第 m 行”引用，不重述。语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 卡片模板

[`R06 §9`](./06_memory_model_and_axioms.md) 中的工作公理 `A1`–`A16` 按存储类别分派具体机制，本章每张卡片按以下固定 **17 行** 逐项给出定义语义；行序永久稳定，无内容的行写明“不适用”及理由，不留空。九类存储卡片的第 17 行合起来构成根公理 $\Omega_1 \sim \Omega_4$ 的覆盖性守恒证明。

| # | 卡片项 | 回答的问题 | 承接公理 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 存储在哪、谁拥有、用户经什么类型接触 | `A1` |
| 2 | 进入边与路径分类 | 从所有者或引用到达对象的边是什么种类；经它的借用属于哪类路径 | 路径分类；`A4`、`A5`、`A9` |
| 3 | 创建与分配 | 创建需要对什么持有何种借用；分配是否改写既有内容 | `A2`、`A3`、`A5` |
| 4 | 逻辑死亡 | 什么事件使对象逻辑死亡（kill 点全集） | `A11` |
| 5 | 回收 | 何时物理归还；不早于哪些见证释放 | `A11` |
| 6 | 存活见证 | 借用区间内由什么保活；持有者是谁；容量与溢出 | `A9`、`A10` |
| 7 | 内容稳定与写规则 | 借用区间内什么防止别名改写；类别内允许的别名写 | `A3`、`A5`、`A9` |
| 8 | 静态消除条件 | 什么条件下可以不生成见证；什么情况必须编译期拒绝 | `A9`、`A15` |
| 9 | 失效检出 | 逻辑死亡后的访问如何被检出；检出所读元数据的有效期 | `A11` |
| 10 | 强持有位置与根 | 是否有计数份额；是否需要根登记 | `A16` |
| 11 | 承载限制 | 对象能装什么；这类引用能被谁装 | `A12` |
| 12 | 域与线程 | `Send` / `Sync` / `DomainBound`；与执行载体的绑定 | `A14` |
| 13 | 析构与钩子 | 对象是否逐个析构；是否运行用户代码；禁 `drop` 钩子的谓词 | `A1`、`A6`、`A12`、`A13` |
| 14 | 出口与拆除 | 正常、故障、域结束各步中如何处理；续点 | `A13` |
| 15 | 诊断与故障 | 本类别使用的诊断码、错误与故障名 | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 本类别尚未关闭的事项（演进或实测依赖） | — |
| 17 | 根公理守恒证明 | 逐条写出 $\Omega_1 \sim \Omega_4$ 由本卡哪几行兑现；本类别对工作公理字面限制的每项豁免，须证明仍满足根公理，或注明属 [`R06 §8.4`](./06_memory_model_and_axioms.md) 的哪项策略 | $\Omega_1 \sim \Omega_4$（[`R06 §8.2`](./06_memory_model_and_axioms.md)） |

---

## 2. 栈卡片（存储类别 1）

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 同步调用帧中的词法绑定，是所有权树的根；`async fn` 中不跨挂起点的寄存器局部与 `new stack` 数组也属本类（跨挂起点的状态属 §3 异步帧） | [`R08 §3`](./08_ownership_and_borrowing.md)；`R10 §1` |
| 2 | 进入边与路径分类 | 根本身；对栈局部的视图经视图边，来源为局部令牌 | [`R09 §2`](./09_views_and_origin.md) |
| 3 | 创建与分配 | 绑定初始化；`new stack [n]T { fill: v }` 从局部栈区分配（元素 `TrivialCopy ∧ ¬IsView`），返回 `mut []T`，帧出口或挂起点前回拨 | `R10 §2`、`§3` |
| 4 | 逻辑死亡 | 作用域出口、`drop`、`own` 移交；`new stack` 数组在回拨时 | [`R08 §3.4`](./08_ownership_and_borrowing.md)；`R10 §3` |
| 5 | 回收 | 帧弹出或局部栈区回拨 | `R10 §3` |
| 6 | 存活见证 | 静态（σ）。`rcheck` 栈绑定通道：函数内部的编译期计数槽，对其他模块不可见——因此 `rcheck` guard 不得逃逸出围栏块 | `R12 §5`、`§6.2` |
| 7 | 内容稳定与写规则 | `A3`、`A5`；`val` 绑定不可重赋值 | [`R08 §2.1`](./08_ownership_and_borrowing.md) |
| 8 | 静态消除条件 | **证明不了时的去向**：编译期拒绝 | [`R06 §9.4`](./06_memory_model_and_axioms.md) |
| 9 | 失效检出 | 不适用（全部访问由静态生命期保证） | — |
| 10 | 强持有位置与根 | 直接 `gc` 局部登记影子帧槽位；含 `gc` 的复合局部登记复合根；移交点置空，不晚于其后第一个分配安全点 | `R13 §3.1`、`§3.2` |
| 11 | 承载限制 | 树形宿主，可承载任何类型；视图受 `A6` 寿命约束，栈闭包受 `E0205` 约束 | [`R09 §3.6`](./09_views_and_origin.md) |
| 12 | 域与线程 | 同步帧在一次连续执行内只在一个线程上运行 | [`R06 §6.1`](./06_memory_model_and_axioms.md) |
| 13 | 析构与钩子 | 按声明逆序同步析构（`E0222`） | [`R08 §3.2`](./08_ownership_and_borrowing.md) |
| 14 | 出口与拆除 | 全部出口按 LIFO；故障展开按三层续点执行 | [`R08 §3.2`](./08_ownership_and_borrowing.md)；`R13 §10` |
| 15 | 诊断与故障 | `E0106`、`E0201`、`E0202`、`E0203`、`E0205`、`E0207`、`E0309`、`E0310`；`STACK_OVERFLOW`、`BAD_LENGTH` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 无 | — |
| 17 | 根公理守恒证明 | **$\Omega_1$**：`A1`、`A2`、LIFO 恰好一次。**$\Omega_2$**：`A3`、`A5`。**$\Omega_3$**：`A4`、`A6`（视图不活过局部），同步帧不搬移；`new stack` 数组回拨前视图须结束（`A6`）。**$\Omega_4$**：第 12 行。**豁免与策略**：无 | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 3. 异步帧卡片（存储类别 2）

> **版本边界**：本卡片随 `v0.4` 并发与纤程（[`C01`](../candidate/01_concurrency_and_fiber.md)）生效；在此保留完整 17 行卡片以维持内存模型公理层完备性。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 调用 `async fn` 时实参打包进 `<Fn>_Frame`，帧由运行时独立分配；所有者是冷 `Fiber` 值（`UniqueMove`），之后移交给 `.await` 的等待方、投递入口或 `fiber.scope` 子任务帧。帧自创建至释放地址不变（`A7`）；`Fiber` 与调度器只传帧指针，不按值搬移帧 | [`C01 §1.1`](../candidate/01_concurrency_and_fiber.md)–[`§1.3`](../candidate/01_concurrency_and_fiber.md) |
| 2 | 进入边与路径分类 | `Fiber` → 帧：所有权边。帧 → 调用方存储：`FrameBorrows`，按形参落点区分：只读依赖（视图边或调用方位置）、按值搬入的副本（> 16B 值、`String`）、`own` 实参（帧拥有）、**`mut` 实参（对调用方位置的原地借用，帧内只存目标地址）** | [`R09 §1.1`](./09_views_and_origin.md)；[`R08 §2.6`](./08_ownership_and_borrowing.md) |
| 3 | 创建与分配 | 打包即创建；创建时登记影子槽与复合根。打包时只读依赖进入 `FrozenByView`，`mut` 实参位置进入 `MutBorrowed`，独占区间到 `Fiber`（含经 `own` 移交后的新持有者）被消费或析构完成（`A3`）。目标位于某个 `async` 帧内时，该帧地址恒定，被调帧保存的地址在区间内有效（`A7`） | [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)；[`R06 §9.1`](./06_memory_model_and_axioms.md) `A3` |
| 4 | 逻辑死亡 | 帧在出口释放：正常、错误、取消、冷帧丢弃、故障展开、故障拆除、域结束第 1 步 | [`R06 §9.3`](./06_memory_model_and_axioms.md) `A13` |
| 5 | 回收 | 局部析构、发布完成之后，摘除剩余根并释放帧；调用方的借用随之结束 | [`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)–[`§1.4`](../candidate/01_concurrency_and_fiber.md) |
| 6 | 存活见证 | 帧对调用方存储的依赖**没有运行期见证**，全部由静态规则承担：只读依赖冻结、`mut` 实参独占（`A3`、`A5`）、`Fiber` 作为视图不得活过其来源（`A6`、`K2-T1`）。帧内的隐式守卫与显式 guard 随局部 LIFO 释放；冷帧只可能含显式 guard | [`R09 §1.1`](./09_views_and_origin.md)；[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md) |
| 7 | 内容稳定与写规则 | 调用方在区间内不能读、写、移交 `mut` 实参位置；被调帧经保存的地址直接读写该位置（覆写按三步进行）。只读依赖在区间内冻结 | [`R08 §2.1`](./08_ownership_and_borrowing.md)；[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md) |
| 8 | 静态消除条件 | 不适用运行期见证。**证明不了时的去向**：编译期拒绝（`E0106`、`E0202`、`E0203`、`E0205`、`E0207`） | — |
| 9 | 失效检出 | 不适用：帧只经 `Fiber` 访问，`Fiber` 是 `UniqueMove`，被消费或析构后没有任何引用能再到达帧 | [`C01 §1.1`](../candidate/01_concurrency_and_fiber.md) |
| 10 | 强持有位置与根 | 帧字段是普通强持有位置。帧的直接 `gc` 字段是一段影子槽，复合字段登记复合根，均在帧创建时登记一次（帧地址恒定）；析构时逐个先析构、再摘根。**`mut` 实参**：帧内只存地址，不是根；值只在调用方位置一处，由调用方帧的根承担，登记节点不变 | [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)；[`R06 §9.2`](./06_memory_model_and_axioms.md) `A16` |
| 11 | 承载限制 | 树形宿主。有借用的 `Fiber` 是视图（[`R09 §1.1`](./09_views_and_origin.md)）：不得驻留在比其来源更长寿的位置；冷 `Fiber` 满足 `TreeOnly`，不进非树宿主（`LocalChannel`、完成信源对等，`E0335`）；`LocalChannel<T>` 要求 `¬IsView(T)`。非结构化投递要求零借用豁免（`E0205`） | `A10`、`A12`；[`C01 §2.3`](../candidate/01_concurrency_and_fiber.md) |
| 12 | 域与线程 | 帧中跨挂起点的字段决定帧是否 `Send`；`WorkStealing` 投递入口要求帧 `Send` 且推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal`。纤程控制块中的 `FiberLocal` 槽不在帧内，由 §11 第 12 行的 `AccessDomainLocal` 推导事实另行约束 | [`C01 §2.1`](../candidate/01_concurrency_and_fiber.md)、[`§2.3`](../candidate/01_concurrency_and_fiber.md) |
| 13 | 析构与钩子 | 语言中没有异步析构（`E0222`）：局部按声明逆序同步析构，无挂起点。帧本身没有用户钩子 | [`R08 §3.4`](./08_ownership_and_borrowing.md) 第 7 条 |
| 14 | 出口与拆除 | **没有写回**。次序：物化并保活结果 → 局部按 LIFO 析构并逐个摘根 → 发布完成 / 记录取消或故障 → 摘除剩余根并释放帧 → 结束调用方的冻结与独占。**取消协议 `(a′)`**：取消时先等被 `.await` 的子帧终止，再析构本帧局部（子帧可能借用本帧局部，`A6`、`A13`）；纤程终止按结构化父子次序，子先于父（`R13 §10` 第 1 步） | [`C01 §1.4`](../candidate/01_concurrency_and_fiber.md)；`R13 §10` |
| 15 | 诊断与故障 | `E0106`、`E0202`、`E0203`、`E0205`、`E0207`、`E0222`、`E0224`、`E0335`、`E0704`；`FAULT_DURING_TEARDOWN` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 落地；表达力放宽（`mut` 形参作返回视图源）暂不开放 | [`C01`](../candidate/01_concurrency_and_fiber.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、14 行——帧拥有的实参与局部恰好析构一次；`mut` 实参只有调用方位置一处，由调用方析构一次，被调方的覆写按三步进行。**$\Omega_2$**：第 6、7 行——只读依赖冻结、`mut` 实参独占，全部静态。**$\Omega_3$**：第 1、3、11、14 行与 `A7`——帧自创建至释放地址不变，跨挂起点的视图、借用绑定与被调帧保存的 `mut` 地址所指存储不搬移；其存活由冻结、独占（`A3`、`A5`）与取消次序 `(a′)`（`A13`）保证；有借用的 `Fiber` 不活过来源（`A6`）。**$\Omega_4$**：第 12 行。**豁免与策略**：无 | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 4. 原生堆：独占卡片（存储类别 3）

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 单一所有者：`heap T`（8B，`UniqueMove`）的堆壳，内建白盒容器 `Vec` / `SlotBuf` 的缓冲（纯 `.jn` 标准库容器按普通 `struct` 字段归纳）。所有者是一个绑定、字段或容器元素。跨壳访问整值写显式前缀 `*p`（`foo(*p)` 只读借出、`mut *p` 可变借出、`own *p` 消费式拆盒释放堆壳、`*p = rhs` 原位覆写） | [`R08 §2.3.1`](./08_ownership_and_borrowing.md)、[`§2.5`](./08_ownership_and_borrowing.md)；`R05 §7` |
| 2 | 进入边与路径分类 | 所有者 → 堆壳或缓冲：所有权边（堆间接）。路径是全所有权路径，归 `A3` / `A5`。`Vec` 的元素活性由外置边界 `[0, len)` 界定 | [`R08 §3.3`](./08_ownership_and_borrowing.md) |
| 3 | 创建与分配 | `new heap` 按构造事务（全部初始化式成功后才分配并移入）。`Vec` 扩容会搬移全部元素（缓冲地址改变）；扩容只经 `mut` 方法发生，视图存活时源被冻结，`push` 等报 `E0202` | [`R08 §3.2`](./08_ownership_and_borrowing.md)；[`R09 §3.2`](./09_views_and_origin.md) |
| 4 | 逻辑死亡 | 所有者死亡即死亡：作用域出口、`drop`、覆写三步中的旧值、`own` 移交终点。`pop`、`take` 先收缩边界或清占用位再交出值 | [`R08 §3.1`](./08_ownership_and_borrowing.md)、[`§3.4`](./08_ownership_and_borrowing.md) |
| 5 | 回收 | 析构完成后立即释放堆壳或缓冲 | [`R08 §3.4`](./08_ownership_and_borrowing.md) |
| 6 | 存活见证 | 静态：σ 状态机与冻结。**运行期借用（`rcheck` 普通对象通道）**：只读，计数载体为堆对象侧——(a) 域级侧表或 (b) 类型级头部计数字；只有进入“运行期借用类型集”的类型才付成本。`rcheck` 产出的 guard 不得逃逸出围栏块 | `R12 §5`、`§6.2` |
| 7 | 内容稳定与写规则 | `mut` 借用在所有权路径上独占（`A3`）。完整性三义务：覆写先写后析构、容器先收缩边界再析构元素、构造事务。结构性活位置不能单独 `own`（`E0214`） | [`R08 §3.2`](./08_ownership_and_borrowing.md)、[`§3.3`](./08_ownership_and_borrowing.md) |
| 8 | 静态消除条件 | 本类别以静态为主。**证明不了时的去向**：编译期拒绝（`E0106`、`E0201`、`E0202`、`E0214`）；需要动态下标等静态知识缺席的借用时，用户显式写 `rcheck`，冲突为 `RUNTIME_BORROW_VIOLATION`。静态可判的冲突仍是编译错误（`R12 §6.1` 条件 5，即 `A15`） | `R12 §6.1` |
| 9 | 失效检出 | 静态部分不适用。`rcheck` 通道：guard 存活期间对根对象的析构、`own` 移交、`mut` 改写在运行期查计数，按类型的链接期标志织入 | `R12 §6.2` |
| 10 | 强持有位置与根 | 堆壳本身不是根。含 `gc` 的 `heap B` 由宿主的 `trace_fn` 经显式工作栈遍历（`R13 §7`）；栈上含 `gc` 的复合局部（如 `Vec<gc Node>`）登记复合根，`own` 移交时原地清零缓冲 | `R13 §3.2`、`§7` |
| 11 | 承载限制 | 树形宿主。视图不能驻留堆上（`E0203`）；`heap T` 不能进 Arena 对象（需要析构，`E0327`）；擦除为 `heap dyn` 时 `TreeOnly` 为真报 `E0335` | [`R09 §3.1`](./09_views_and_origin.md)；`R12 §5` |
| 12 | 域与线程 | `heap T` 当且仅当 `T` 为 `Send` 时 `Send`；原生内存可跨线程释放 | [`R06 §6.1`](./06_memory_model_and_axioms.md) |
| 13 | 析构与钩子 | 可以定义用户 `drop` 钩子，但满足 `IsView`（`E0226`）、`TreeOnly` 或 `MayContainStrongGc`（`E0213`）的类型不得定义。析构同步、无挂起点（`E0222`）。长 `heap` 链的递归析构深度是已接受边界（`STACK_OVERFLOW`） | [`R08 §3.2`](./08_ownership_and_borrowing.md)、[`§3.4`](./08_ownership_and_borrowing.md) |
| 14 | 出口与拆除 | 随所有者按 LIFO 析构；φ-Join 补齐析构；故障展开与拆除按字段展开游标续做 | [`R08 §3.1`](./08_ownership_and_borrowing.md)；`R13 §10` |
| 15 | 诊断与故障 | `E0106`、`E0201`、`E0202`、`E0203`、`E0211`、`E0213`、`E0214`、`E0216`、`E0219`、`E0220`、`E0221`、`E0222`、`E0226`、`E0304`、`E0306`、`E0326`、`E0711`；`RUNTIME_BORROW_VIOLATION`、`INDEX_OUT_OF_BOUNDS`、`BAD_LENGTH`、`OUT_OF_MEMORY`、`STACK_OVERFLOW` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 白盒层的正确性由契约与推演保证（检查器不逐行验证），其足迹登记随 F-4（§12.3）由工具校验 | §12.3 |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、5、7 行——单一所有者恰好析构一次（`A1`），完整性三义务保证用户代码看不到半值（`A2`）。**$\Omega_2$**：第 7、8 行——所有权路径上冻结根即锁住目标（`A3`、`A5`）；`rcheck` 只读，根对象的冲突操作在运行期查计数。**$\Omega_3$**：视图来源与寿命（`A4`、`A6`）；`Vec` 扩容搬移只经 `mut`，被视图冻结拦住；下标检查（`A8`）。**$\Omega_4$**：第 12 行。**豁免与策略**：无 | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 5. 原生堆：计数卡片（存储类别 4）

> **版本边界**：本卡片中 `String` 堆母串为 `v0.2` 现行，`shared(mode) T` 与 `shared(mode, weak) T` 随 `v0.4` [`C01 §6`](../candidate/01_concurrency_and_fiber.md) 生效。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 单次原生堆分配，块头带计数：`String` 的堆母串头 `{rc, hash_cache}` 在 `ptr - 8`；`shared(mode) T` 的块内联 `strong_rc`、`weak_rc`、锁字与载荷。多所有者：每个 `String` 值或 `shared` 引用是一份所有权份额 | `R02 §3`；[`C01 §6`](../candidate/01_concurrency_and_fiber.md) |
| 2 | 进入边与路径分类 | 值 → 块：**共享边**（复制即 `retain`）。`String` 的内容边指向静态池或 RC 堆块，地址固定（两态表示，无内联短串搬移）。`shared` 的载荷只经临界区闭包访问（只读模式可直接读字段） | `R02 §3`；[`C01 §6.2`](../candidate/01_concurrency_and_fiber.md) |
| 3 | 创建与分配 | `String.from_str`、`+` 等产生新块；`new shared(mode) own *raw` 显式拆盒消费独占值、单向冻结。构造事务；初始强持有位置计为 1（`A16` 的“产生”） | `R02 §3`；[`R08 §2.2.1`](./08_ownership_and_borrowing.md)；[`C01 §6.1`](../candidate/01_concurrency_and_fiber.md) |
| 4 | 逻辑死亡 | 最后一次释放把强计数减到 0，这一步是死亡的线性化点：`String` 释放块；`shared` 析构 `T`。此后 `shared(mode, weak)` 的 `upgrade()`（条件原子递增）一律失败 | [`C01 §6.5`](../candidate/01_concurrency_and_fiber.md) |
| 5 | 回收 | `String` 块在 `rc` 归零时释放；`shared` 块在 `strong_rc` 与 `weak_rc` 均归零时释放。计数递增将越过上限时撤回本次递增并报可恢复级故障 `REFCOUNT_OVERFLOW`，计数永不停止也不回绕，不会提前释放 | `R02 §3`；[`C01 §6.4`](../candidate/01_concurrency_and_fiber.md) |
| 6 | 存活见证 | 强持有位置本身就是保活依据，不需要另设见证。借用：默认借用传参从具名绑定零计数（绑定在调用期冻结）；视图 `s.as_str()` 冻结源绑定（`A5`）；`shared` 临界区闭包的形参是临界区借用绑定，锁在闭包期间持有 | [`R08 §3.1`](./08_ownership_and_borrowing.md)；[`C01 §6.2`](../candidate/01_concurrency_and_fiber.md) |
| 7 | 内容稳定与写规则 | `String` **不可变**：任何别名都不能改写内容，新值只能构造。`shared`：只读模式无写入（`E0106`）；`mutex` / `rwlock` 只在写闭包内可写；`atomic` 只经原子操作 | `R02 §3`；[`C01 §6.1`](../candidate/01_concurrency_and_fiber.md) |
| 8 | 静态消除条件 | 不适用运行期见证。**证明不了时的去向**：编译期拒绝（`E0106`、`E0709` 临界区借用逃逸）。锁的获取是同步原语，不是见证；锁序与死锁诊断不属内存安全 | [`C01 §6.2`](../candidate/01_concurrency_and_fiber.md)–[`§6.4`](../candidate/01_concurrency_and_fiber.md) |
| 9 | 失效检出 | 强引用永远看不到死对象（计数精确）。`shared` 弱引用经 `upgrade()` 的条件原子递增检出；`String` 没有弱引用 | [`C01 §6.5`](../candidate/01_concurrency_and_fiber.md) |
| 10 | 强持有位置与根 | `String` 与 `shared` 的计数由 `A16` 约束：产生、复制、移交、覆写、销毁精确增减，计数恒等于强持有位置数。原子递增越过上限时撤回并报故障（并发递增最多冲过上限留出的余量，不会回绕）。不是托管对象，不登记 GC 根，`String` 字段不是托管边 | `A16`；`R13 §7` |
| 11 | 承载限制 | 非树宿主（计数共享）。`String` 可放任何位置，但不能进 Arena 对象（需要析构，`E0327`）。`shared` 载荷须 `Send`（排除 `gc`、guard、`TreeOnly`），可放进全局 `static` | `R11 §6`；[`C01 §5.2`](../candidate/01_concurrency_and_fiber.md) |
| 12 | 域与线程 | `String`：`rc` 原子增减、`hash_cache` relaxed 原子读写，`Send ∧ Sync`。`shared(mode) T` 与弱引用按 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) 满足跨线程安全，计数原子；跨线程共享的唯一合法通道 | `R02 §3`；[`R06 §6.1`](./06_memory_model_and_axioms.md)；[`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) |
| 13 | 析构与钩子 | `String` 没有钩子。`shared` 的 `T` 在强计数归零时析构，钩子在最后释放者所在的线程上运行（`T` 须 `Send`） | [`C01 §6.4`](../candidate/01_concurrency_and_fiber.md) |
| 14 | 出口与拆除 | 随持有位置按 LIFO 释放；不绑定执行域，不参与域结束协议。全局 `static` 中的 `shared` 值生命期为进程，进程正常结束时不运行析构 | [`R06 §1.1`](./06_memory_model_and_axioms.md) 第 7 条 |
| 15 | 诊断与故障 | `E0106`、`E0327`、`E0704`、`E0709`；`REFCOUNT_OVERFLOW`（可恢复级）；`SyncError.*` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | `shared(mode) T` 实现随 `v0.4` [`C01 §6`](../candidate/01_concurrency_and_fiber.md) 落地 | [`C01 §6`](../candidate/01_concurrency_and_fiber.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、5、10 行——原子计数精确，最后释放是唯一线性化点，溢出撤回并报故障而不提前释放，弱升级用条件原子递增，不会复活已析构对象。**$\Omega_2$**：第 7 行——`String` 不可变，没有任何改写；`shared` 的写入只在独占临界区内。**$\Omega_3$**：`String` 派生的视图由源绑定冻结锚定（`A4`–`A6`），字符地址固定（`A7`）；临界区借用不出闭包（`E0709`）。**$\Omega_4$**：第 12 行——计数原子、锁同步。**豁免与策略**：全局 `static` 中的值不析构（生命期为进程，§9 第 5 行） | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 6. Arena 卡片（存储类别 5）

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 所有者是 `BumpArena` 值：`UniqueMove`、`NeedsDrop`，句柄 `{head, idx, gen}`，可自由移动；块与首块头部（含活跃读写借用侧表）在原生内存中，地址终身稳定。对象与切片只经 `arena T`、`arena(mut) T`（16B）、`arena str`、`arena []T`、`arena(mut) []T`（24B）访问，五者均无品牌且都是 `TrivialCopy` 胖指针，不引用句柄与头部，只引用全局分段 `ArenaTable` 表项与对象 / 切片数据 | `R11 §1`、`§3` |
| 2 | 进入边与路径分类 | `BumpArena` → 块：所有权边（堆间接）。`arena T` → 对象：**共享边**，因为胖指针可任意复制，冻结某个副本拦不住经其他副本或所有者的销毁。经 `arena` 族胖指针的借用是共享路径，归 `A9`，不能用 `A5` 的冻结论证 | [`R06 §8.1`](./06_memory_model_and_axioms.md) |
| 3 | 创建与分配 | `new arena(a) T { … }`：对 `a` 是标准只读借用，区间到本次 `new` 构造完成。分配适用**追加型内部状态例外**（`A5`）：只写从未分配过的字节，以及首块头部的 `bump_ptr`、`bump_limit` 与块链表；不改句柄三字段，不移动、不改写任何已分配对象；成立前提见第 12 行。初始化式全部求值成功后才分配（构造事务，`A2`）；块用尽时追加块，已分配对象不移动；内存不足是致命级 `OUT_OF_MEMORY` | `R11 §1`、`§3` |
| 4 | 逻辑死亡 | 唯一触发是 `BumpArena` 值析构，即表项 `gen++`。kill 点全集：作用域出口、显式 `drop`、`own` 移交终点、变量重绑定、字段覆写，以及 `BumpArena` 以 `mut` 传给被调方（在调用方按 kill 点处理）。`gen` 到上限的表项永久退役，不再复用 | `R11 §2`、`§3`、`§4` |
| 5 | 回收 | 读者计数为 0：立即释放全部块，表项进 freelist。读者计数非 0：表项置“待释放”，最后一个读者释放计数时释放。回收不早于最后一个读者，满足 `A11`。表项本身保留到域结束第 7 步 | `R11 §2`；`R13 §10` |
| 6 | 存活见证 | **域读者计数**（`KR`）+ **首块头部活跃读写借用四表（`active_reads`、`active_slice_reads`、`active_muts`、`active_slice_muts`）**。`KR` 持有者：`get_mut()` 局部绑定（单对象 `g` 与整段一等 `mut []T` 切片 `m`）、四类只读借用入口（只读 `self` 方法 `p.m()` / `(*p).m()`、只读实参 `foo(*p)` / `foo(p.get()?)`、`p.get()?.m(...)`、直接局部借用绑定 `val r = p.get()?`）、单次写临时左值、单对象 / 单切片元素的活跃 `mut` 借用（`mut self`、`mut` 实参、`mut` 捕获），以及从 `arena str` / `arena []T` / `arena(mut) []T` 经 `*s` / `for x in s` / `s.get()?` 派生的只读视图。单对象读 / 写登记根对象首地址（8B `void* obj`），切片区间登记入 `active_slice_reads` / `active_slice_muts`。持有者均为 σ 跟踪的见证锚定根，位于树形存储中，满足 `A10`。计数上限 `u32::MAX`，再递增报 `BORROW_COUNT_OVERFLOW`，不回绕。退出严格逆序（先移出侧表，再 `borrow--`）。派生视图逃出调用报 `E0328_ARENA_VIEW_ESCAPES_CALL` | `R11 §3`、`§4`、`§6` |
| 7 | 内容稳定与写规则 | 全体 Arena 对象均满足 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`。四类只读借用入口零拷贝原地借用并登记 `active_reads` + `KR`，复制位置按位复制 `T`（`E0325` 禁平凡对象内联数组取视图），隐式脱壳报 `E0216`；单对象与单切片元素经 `arena(mut) T` / `arena(mut) []T` 支持字段 / 元素写、`*x = v`、`x.set(v)` 与 `mut self` / `mut` 实参 / `mut` 捕获；整段可写切片经 `s.get_mut()?` 正向校验四表无字节区间重叠并整段登记入 `active_slice_muts` + `KR`，返回一等 `mut []T`（`Origin = {arena_local:m@seq}`，自身写免逐元素检查点，其余读写入口按字节区间反向求交 `active_slice_muts`）。**跨共享边入口由首块头部四表保读写互斥与写独占（默认轨 `get()` / `get_mut()` / `set()` 冲突返回 `ArenaError.Borrowed`、`get_opt()` 返回 `null`；`@safe` 直访冲突报可恢复故障 `RUNTIME_BORROW_VIOLATION`），跨入后内部全所有权子路径由 `A3` 把关**；复合载体视图字段一律只读（`E0106`）；多 Arena 合流写检查全部候选 Arena。无活跃读写借用时的多副本单次交错写，以及 `arena(mut) []T` 窄化 / 借出只读 `[]T`（默认警告 `W0306`，`@safe` 消警；配套全语言约束：只读 `[]T` 形参禁标 `restrict` / `noalias`、切片下标永不窄化）按 [`R06 §8.4`](./06_memory_model_and_axioms.md) 登记为已接受边界。只读借用下的分配不改写任何已分配对象或视图目标（第 3 行） | `R11 §4`、`§6`；[`R06 §8.4`](./06_memory_model_and_axioms.md) |
| 8 | 静态消除条件 | **无前端 L0 局部静态免检**：默认轨必须显式写 `get()?` / `get_opt()` / `get_mut()?` / `set(v)?`，无 `@safe` 直接访问一律报 `E0329`；合法 `@safe("非空理由")` 放行 6 类直接访问并保留运行期 `(owner_domain, gen)` 与非空校验（失效报 `ARENA_STALE_ACCESS`）。后端按 `R11 §4` 两类前提（代际校验消除 + 借用登记项消除）做纯优化消除，对正确性零承担。<br>**必须编译期拒绝**（`A15`）：同一函数内派生借用存活时销毁所有者（`E0202`）；平凡对象内联数组取视图（`E0325`）；局部必死 `BumpArena` 产物逃逸（`E0322`，`@safe` 不豁免） | `R11 §4`、`§7` |
| 9 | 失效检出 | `get()` / `get_opt()` / `get_mut()` / `set()` 与 `@safe` 直访先查 `idx` 非空，再校验全局分段 `ArenaTable` 表项 `entry.owner_domain == current_domain && entry.gen == x.gen`（单线程下 `owner_domain == current_domain` 恒成立），通过后才访问对象。检出读的是永不释放的分段表项，满足 `A11`；`gen` 饱和即永久退役、永不复用，回绕不可能发生 | `R11 §3`、`§4` |
| 10 | 强持有位置与根 | **不适用**：Arena 对象不含 `gc` 内容（`ArenaStorable ⟹ ¬GcTrace`），不计数，不是复合根宿主，域销毁不与 GC 交互。`gc(weak) U` 可以存入 Arena 对象，它不是强持有位置。反方向：`gc` 对象字段可持 `arena T`，不进 `trace_fn` | `R11 §6`、`§7` |
| 11 | 承载限制 | 非树宿主（域批量回收不逐个清理）。**对象能装什么**：`ArenaStorable(T)`，按结构归纳：标量、`literal`、`arena U`、`arena(mut) U`、`arena str`、`arena []U`、`arena(mut) []U`、弱柄 `handle U`、`gc(weak) U` 为基例（视图不在基例中，`literal` 除外）；`heap`、`String`、`Vec<U>`、`gc U`、主柄 `handle(own) U`、`borrow T`、`shared`、自定义 `drop` 的类型不满足（具体类型报 `E0327`，泛型定义处缺 `ArenaStorable` 约束报 `E0515`）。<br>**这类引用能被谁装**：栈、`struct`、容器、`heap` / `gc` 对象字段、`@tls static` 均可；全局 `static`（`E0704`）与错误载荷（`E0217`）不行；局部必死 `BumpArena` 产物逃逸报 `E0322` | `R11 §6`；`A12` |
| 12 | 域与线程 | `BumpArena`、`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 均 `¬Send ∧ ¬Sync`，`DomainBound` 为真；Arena 表按 `owner_domain` 绑定执行载体（`ThreadPinned` / `StrandSerial` 随堆域迁移；`WorkStealing` 每 worker 一张）。`WorkStealing` 任务内的 Arena 不得跨挂起点，由帧 `¬Send` 与 `AccessDomainLocal` 在投递入口拦截。<br>`¬Sync` 是追加型内部状态例外的**承重前提**：只读借用若可跨线程共享，就会出现并发推进游标的数据竞争。同线程多纤程交错分配安全，因一次分配的提交（读游标、推进、写入对象）同步完成，无挂起点、不运行用户代码 | `R11 §3`、`§7`；[`R06 §6.1`](./06_memory_model_and_axioms.md) |
| 13 | 析构与钩子 | 对象从不逐个析构（`ArenaStorable` 类型无析构需求），域销毁不运行用户代码。`BumpArena` 自身的析构是运行时动作（`gen++` 与释放块），不是用户钩子 | `R11 §2`、`§3` |
| 14 | 出口与拆除 | `BumpArena` 随其所有者的出口析构：栈出口、取消展开、故障拆除第 1 步（纤程局部）、第 2.3 步（`@tls`）、第 5 步（`gc` 垃圾中持有的 `BumpArena`）。析构不运行用户代码，不会引发再故障，三层续点只需保证每个 `BumpArena` 恰好销毁一次。Arena 表在第 7 步释放 | `R13 §10` |
| 15 | 诊断与故障 | `E0202`、`E0216`、`E0322`、`E0323`、`E0324`、`E0325`、`E0327`、`E0328`、`E0329`、`E0331`、`E0345`、`E0346`、`E0515`；`W0306`、`W0307`；`ArenaError.Invalid`、`ArenaError.Borrowed`；`ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION`、`BAD_LENGTH`、`BORROW_COUNT_OVERFLOW`、`OUT_OF_MEMORY` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 同步条款已全部闭环；`BumpArena` 跨线程所有权移交（`Send` 扩展）与后端消除率实测留后续版本 | `R11 §7` |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、5、9 行——逻辑死亡即 `gen++`，访问前查全局表项归属域与代际号，块在最后一个读者释放后才归还（且先移出活跃读写侧表再 `borrow--`）；对象不需要析构。**$\Omega_2$**：第 7 行——单对象 / 单切片元素进入 `mut` 借用区间与整段可写切片 `get_mut()?` 由首块头部四表阻断冲突读写（默认轨返 `ArenaError.Borrowed`，`@safe` 报 `RUNTIME_BORROW_VIOLATION`），内部子路径由 `A3` 把关；无活跃读写借用时的单次交错写与可写切片只读视图（配 `W0306` + 两项实现约束）落在限定后的 $\Omega_2$ 范围之外。**$\Omega_3$**：第 3、6、11 行——块不搬迁，`arena str` / `arena []T` / `arena(mut) []T` 派生的视图由 `KR` 锚定到块释放之后，活跃 `mut` 借用内的可空字段窄化受活跃写表保护不被击穿；Arena 对象不承载视图。**$\Omega_4$**：第 12 行——保持 `¬Send ∧ ¬Sync`，单线程下 `owner_domain == current_domain` 恒成立。**豁免与策略**：(1) 追加型内部状态：只写从未分配的字节与游标，以 `¬Sync` 为前提；(2) 无活跃读写借用时的多副本单次交错写及可写切片借只读视图：[`R06 §8.4`](./06_memory_model_and_axioms.md) 登记的已接受边界 | [`R06 §8.2`](./06_memory_model_and_axioms.md)、[`§8.4`](./06_memory_model_and_axioms.md) |

---

## 7. 托管堆卡片（存储类别 6）

> **卡片关键分工**：本卡**第 6 行定义 `KA`（保活见证）**，**第 7 行定义 `KB`（访问登记与写检查点）**，二行职责严格区分，严禁混淆。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 对象在所属堆域 `JnGcHeapDomain` 中，地址终身不变（非移动）；对象头 8B：`rc`、`type_idx`、`flags`（`MARKED`、`HAS_WEAK`、`DEAD`、`ACCESSED`）。没有单一所有者：用户经 `gc T`（8B 指针）共享持有，每个强持有位置是一份所有权份额。堆域属于一个 `ThreadPinned` 线程或一个 `StrandSerial` 串行域 | `R13 §2.1`、`§2.4` |
| 2 | 进入边与路径分类 | `gc T` → 对象：**共享边**（复制即 `retain`）。经它的借用是共享路径，归 `A9`；`E0215` 禁止从托管对象派生任何视图，所以视图不会越过 `gc` 边，`A4` / `A6` 不必处理共享路径上的视图 | `R13 §2.2`、`§8.1` |
| 3 | 创建与分配 | `new gc T { … }` 按构造事务：先求值全部字段，再分配、移入，初始强持有位置 `rc = 1`（`A16` 的“产生”）。分配是安全点，可能触发收集；析构与清扫期间置 `in_finalizer`，分配不触发收集。分配失败前先排空待归还队列，仍失败即 `OUT_OF_MEMORY` | `R13 §4` |
| 4 | 逻辑死亡 | 两条路径：(a) `rc` 归零，入析构队列；(b) `cyclic` 模式下后备追踪冻结白集合 W（不可达的环；`rc_only` Release 下关闭后备追踪，强环永不进入逻辑死亡，见第 17 行）。两条路径都**先失效弱项**，再析构；析构开始即置 `DEAD`，此后对象退出追踪集合与一切计数操作 | `R13 §4`、`§6`、`§11` |
| 5 | 回收 | 尸体交待归还队列，队列是尸体的唯一所有者；物理归还时机不承诺，分配失败前与域结束第 6 步必须排空。归还不早于最后一个强持有位置消失：`A16` 保证活对象的计数精确，借用期间由 `KA` 持计数（第 6 行）；`cyclic` 下不可达的环由后备追踪回收，`rc_only` Release 下强环对象永不回收（`A10` 受控例外，`R13 §11`） | `R13 §4`、`§6`、`§11` |
| 6 | 存活见证 | **`KA`（保活）**：借用源是直接、具名、借用期内不被消费或覆写的 owning 局部时可零计数（该局部本身就是计数中的强持有位置）；否则借用开始 `retain`、结束 `release`。**`v0.2` 实施口径**：`v0.2` 一律执行 `KA` `retain` / `release` 与 `KB` 登记，不做 `E-2` / `E-3` 静态消除（优化留后续版本，`REFCOUNT_OVERFLOW` 边界可差一次 `rc++`）。持有者是隐式守卫的根槽位，由 σ 跟踪、位于树形存储（`A10`）。**计数溢出**：递增将越过上限时撤回本次递增并报可恢复级故障 `REFCOUNT_OVERFLOW`，新持有位置不产生，计数永不停止也不回绕 | `R13 §2.2`、`§8.5` |
| 7 | 内容稳定与写规则 | **`KB`（访问登记）**：只读借用登记读访问（可叠加），`mut` 借用登记写访问（独占）；粒度是整个对象，登记在路径上**最后一个** `gc` 对象 O 上（引理 W）。**写检查点**封闭为以下五类（见 §12.1）：覆写 O 的字段；经 O 写入其内联、定长数组、容器元素或独占 `heap` 子位置；`take()` 与写 `null`；进入 `mut` 借用（`mut` 方法、`mut` 传参）；登记新访问。持有写访问的代码经自己的借用写入不算冲突。经 `gc` 路径的可空窄化是借用，按 `KB` 登记。不得经 `gc` 路径单独移出字段（`E0208`）；`take()` 须满足对应前提 | `R13 §8.5`；`A9` |
| 8 | 静态消除条件 | **F-4（§12.2）**：<br>`E-1` 写检查点的检查**永不消除**；<br>`E-2` 借用 β 可以不登记，当且仅当 β 的区间内不运行用户代码，且不含任何类型可能等于 O 的类型的 `gc` 对象上的写检查点；<br>`E-3` `KA` 的条件 (ii) 同理：区间内不含 β 路径上各 `gc` 对象类型的写检查点。<br>**必须编译期拒绝**（`A15`）：同根路径上可词法判定的冲突，如 `v.extend_from(v)`，报 `E0106`。<br>**证明不了时的去向**：隐式运行期见证（隐式守卫），不报错。这是托管堆的定义语义：写出 `gc T` 即声明接受运行期检查 | §12.2；`R13 §8.5` |
| 9 | 失效检出 | 强引用永远不会看到死对象：`A16` 保证只要还有强持有位置，`rc > 0`。弱引用 `upgrade()` 先查弱表项 `gen` 与 `obj_ptr`，通过才 `retain`；弱表项是域级元数据，在域存活期间有效。**弱表项 `gen` 到上限即永久退役、不再复用**，陈旧弱引用永远得 `null`，不会命中另一个对象，不会发生类型混淆。W 中对象对用户代码静态不可达：清扫时运行的钩子只属于不含 `gc` 的类型，经根可达的对象都已标记（`A11` 情形 1） | `R13 §5`、`§9` |
| 10 | 强持有位置与根 | **`A16` 的主要承担者**。对活对象，`rc` 恒等于强持有位置数；事件：产生（`new gc`、`upgrade()` 成功）`+1`，复制 `+1`，`own` 移交 `0`，覆写三步（`retain` 新值 → 写入 → `release` 旧值），销毁 `-1`。计数函数按类型生成，不按语法点列举。后备追踪拆边阶段，W 内的边只清槽、不维护计数：W 已判定不可达，其中对象随后析构，`A16` 的等式不对它们要求（第 14 行）。根：影子帧直接根 + 复合根（五类宿主，含栈与栈闭包环境、异步帧、`@tls static`、句柄表、纤程局部区）；每个 `MayContainStrongGc` 类型有覆盖全部活槽的 `trace_fn` 与 `detach_fn`，擦除类型的描述符同时携带二者 | `R13 §2.2`、`§3`、`§4`、`§6`、`§7` |
| 11 | 承载限制 | 非树宿主（计数共享 / 追踪回收）。**对象能装什么**：任意本域类型，含 `heap`、`Vec`、`arena T`、`handle(own) T`、`handle T`；视图类型不能驻留托管堆（`E0203`），`TreeOnly` 值不得进入（`E0335`）。**这类引用能被谁装**：本域内的栈、帧、字段、容器、闭包环境、句柄载荷、`@tls static`、`FiberLocal` 槽；不能进全局 `static`（`E0704`）、错误载荷（`E0217`）、`ThreadLocal`（`E0713`）、Arena 对象（`E0327`） | `R13 §2.4`、`§7`；`R11 §6` |
| 12 | 域与线程 | `gc T`、`gc(weak) T` 及传递性包含它们的类型一律 `¬Send ∧ ¬Sync`，`DomainBound` 为真；`rc`、侧表、影子帧均为非原子操作。`WorkStealing` 任务的推导集不含 `AllocGC`，任务内不出现 `gc` | `R13 §2.4`；[`R06 §6.1`](./06_memory_model_and_axioms.md) |
| 13 | 析构与钩子 | 合成析构 = 原生 teardown + 不含 `gc` 的字段类型的钩子 + 对每条强 `gc` 子边 `release`。满足 `MayContainStrongGc` 的类型不得定义用户 `drop` 钩子（`E0213`）；`TreeOnly`（`E0213`）、`IsView`（`E0226`）类型同样不得定义。钩子故障：完成当前对象剩余字段、进待归还队列，再转故障拆除并排空队列 | `R13 §4`、`§9` |
| 14 | 出口与拆除 | 域结束七步（`R13 §10`）；后备追踪与第 5 步最终清扫逐对象提交，当前对象不留半拆边状态，`MARKED` 与 `in_finalizer` 必复位；第 4 步封闭后访问 `@tls` / `FiberLocal` 即 `DOMAIN_SEALED_ACCESS`。**`gc_policy = "rc_only"`**（`R13 §11`）：跳过第 2.2 步，Debug 第 5 步检出残余强环报 `GC_CYCLE_LEAK_DETECTED` 后拆边清理，Release 第 5 步为空操作 | `R13 §10`、`§11` |
| 15 | 诊断与故障 | `E0106`、`E0203`、`E0208`、`E0211`、`E0213`、`E0215`、`E0335`、`E0353`、`E0520`、`E0704`、`E0713`、`W0308`；`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`、`REFCOUNT_OVERFLOW`（可恢复级）、`OUT_OF_MEMORY`、`FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS`、`GC_CYCLE_LEAK_DETECTED`（轻微级） | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 同步单线程主体已闭环；C99 后端分配器与回收策略 L2 性能实测、以及 `E-1` 写路径成本实测留待 C99 后端与 `runtime/04` 阶段验证（目标值均待实测）；并发异步帧根耦合随 `v0.4` [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md) 落地 | `R13 §2.3`、`§6`；[`C01 §1.6`](../candidate/01_concurrency_and_fiber.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、5、6、9、10 行——活对象的 `rc` 精确等于强持有位置数（`A16`），计数溢出撤回并报故障而不停止计数，借用期 `KA` 保活，`cyclic` 下不可达环由后备追踪回收，`rc_only` Release 下环对象永不析构、地址永不复用，回收不早于最后一个强持有位置；弱表项退役保证陈旧弱引用不会解析到其他对象（类型完整）。**$\Omega_2$**：第 7、8 行——经 `gc` 路径的借用登记在最后一个 `gc` 对象上（引理 W），写检查点封闭且检查永不消除（`E-1`），登记省略须满足 `E-2` / `E-3`（`v0.2` 一律登记不消除）。**$\Omega_3$**：第 2 行——`E0215` 禁止从托管对象派生视图，视图不越过 `gc` 边；对象地址不变。**$\Omega_4$**：第 12 行——`gc` 一族 `¬Send ∧ ¬Sync`，堆域为单一串行载体。**豁免与策略**：`gc_policy = "rc_only"` 发布版因关闭第 2.2 / 5 步追踪而产生的不可达强引用环对象（及其内部原生资源与非 `gc` 钩子）永不析构，登记为 [`R06 §9.2`](./06_memory_model_and_axioms.md) `A10` 显式受控例外，且不滞留任何 `TreeOnly` 显式 guard 或 `KA` / `KB` 隐式守卫 | [`R06 §8.2`](./06_memory_model_and_axioms.md)、[`§9.2`](./06_memory_model_and_axioms.md) `A10`；`R13 §11` |

---

## 8. 句柄卡片（存储类别 7）

本卡片按“表项 + 主柄 + 弱柄 + guard”四种角色书写，主柄与弱柄在下列各行分别说明。`rcheck` 普通对象通道与句柄共用 guard 类型族，其计数载体在栈或堆对象侧，分别写于 §2 与 §4。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 每个堆域一张统一句柄表；对象单独分配、地址不变，表本身可扩容搬移（guard 经 `idx` 重新定位表项，不缓存表项地址）。**主柄 `handle(own) T`**（8B `{idx, gen}`，`UniqueMove ∧ NeedsDrop`，本身非空，可空写 `handle(own)? T`）是表项与对象的**唯一生命周期所有者**；**弱柄 `handle T`**（8B `{idx, gen}`，`TrivialCopy ∧ ¬NeedsDrop`，内建空值，只经 `owner.weak()` 派生）是无销毁权的世代观察者；用户经 guard `borrow T` / `borrow(mut) T`（`UniqueMove`）接触对象，句柄本身不自动脱壳（[`R08 §2.5`](./08_ownership_and_borrowing.md) 第 7 条）；guard 的整值位置写 `*g`（`*(h.get()?)` / `*(h.get_mut()?)` 内联临时卫兵），只读 `borrow T` 不可写，`own *g` 报 `E0211`（[`R08 §2.3.1`](./08_ownership_and_borrowing.md)） | `R12 §1`、`§2`；[`R08 §2.3.1`](./08_ownership_and_borrowing.md) |
| 2 | 进入边与路径分类 | 句柄表 → 对象：所有权边。主柄 / 弱柄 → 对象：**共享边**（弱柄副本之间没有任何词法关联；主柄的持有位置可词法命名，见第 8 行主柄位置锁）。经 guard 访问时，guard 是见证锚定根，之后的路径是所有权路径（[`R08 §3.5`](./08_ownership_and_borrowing.md)） | `R12 §1`、`§4` |
| 3 | 创建与分配 | `new handle T { … }` / `new handle own v` 返回 `handle(own) T`（不写 `new handle(own)`），按构造事务：分配对象、占用空闲表项（`gen` 沿用原值，写入 `type_id`）。`WorkStealing` 任务没有句柄表，推导事实 `AllocHandle` 在投递入口拦截；句柄表 `Destroying` 期间 `new handle` 为致命级 `HANDLE_POOL_DESTROYING` | `R12 §2`、`§6.3` |
| 4 | 逻辑死亡 | 唯一触发是**主柄析构**：作用域出口、被覆写、从容器移除、`drop h`；析构不能失败，立即 `gen++`（此后所有句柄得 `Invalid`，不再产生新 guard）；`gen` 到上限的表项永久退役，不再进 freelist。`null` 的 `handle(own)? T` 析构为空操作。域结束第 2.1 步按工作集逐项失效。持有弱柄副本不能触发死亡 | `R12 §2` |
| 5 | 回收 | **无存活 guard（借用计数为 0）**：主柄析构点同步完整析构并释放对象；**有存活 guard**：表项进入 `Deferred`，对象保留，已有 guard 读写的仍是完好对象，最后一个 guard 归还时在归还点同步析构并释放，每个对象恰好析构一次（记轻微级 `HANDLE_DESTROY_WITH_LIVE_GUARD`，严格模式按可恢复级）；回收后未退役的表项进 freelist，可被任何类型复用。句柄表头、代际元数据与表级状态保留到域结束第 7 步 | `R12 §2`；`R13 §10` |
| 6 | 存活见证 | 表项借用计数：正数为读者数，`-1` 为写者；32 位，读者满即 `BORROW_COUNT_OVERFLOW`。持有者是 guard，`UniqueMove`、由 σ 跟踪、随 LIFO 出口解锁；guard 只能位于树形存储，句柄载荷、`gc` 对象、`shared` 载荷、`@tls static` 都不得承载 guard（`E0335`，`A10`） | `R12 §3`、`§4`、`§5` |
| 7 | 内容稳定与写规则 | 只有 `get_mut()` 产出的 `borrow(mut) T` 可写，写者独占；读者共享。写权限还随 guard 绑定的权限（`var` 局部、`mut` / `own` 形参） | `R12 §2`、`§4` |
| 8 | 静态消除条件 | 对象本身没有词法根，访问全经 guard；弱柄通道与动态位置（动态下标、形参、容器元素、结构体字段、`heap` 间接持有）的主柄通道，`R12 §6.1` 条件 5（静态知识存在处不许运行期借用）不触发，冲突全部在运行期判定。**主柄位置锁**：同函数内词法可判的主柄路径（局部绑定、形参及其字段路径，不经动态下标、不经解引用），经它取的具名 guard 存活期间对该路径或持有前缀做 `drop` / `own` 移交 / 覆写，以及 guard 经块尾或 `return` 逃出局部主柄作用域，静态报 `E0202`。检查常开、不可裁剪。**证明不了时的去向**：显式检查，失败为错误值（`HandleError.Invalid` / `HandleError.Borrowed`），由调用方处理；主柄析构遇存活 guard 走第 5 行 `Deferred` | `R12 §3`、`§6.1` |
| 9 | 失效检出 | `get()` / `get_mut()` 先查 `idx` 非空、`gen`、`type_id`，通过后才触及对象。检出读的是表项，表头元数据保留到第 7 步（`A11`）。失配时把弱柄的当前槽位规范化为空值（C15，仅作用于弱柄，主柄不写回 `null`）。表项 `gen` 饱和即永久退役（第 4 行），代际号永不回绕，陈旧句柄永远得 `Invalid`；`type_id` 校验保留为纵深防御 | `R12 §1`、`§2` |
| 10 | 强持有位置与根 | 主柄与弱柄都不是强持有位置（`MayContainStrongGc(handle(own) T)` 为假；主柄是唯一所有权，不计数）。载荷含 `gc` 时照常计数，整张句柄表作为第 5 类复合根供后备追踪（`A16`） | `R13 §3.2`、`§4` |
| 11 | 承载限制 | 非树宿主（句柄载荷的清理即句柄表自身的第 2.1 步拆除，不早于表的销毁）。**载荷能装什么**：`¬TreeOnly`，否则 `E0335`。**句柄能被谁装**：弱柄 `handle T`——栈、`heap`、`gc` 对象字段、Arena 对象（`ArenaStorable` 基例）、`@tls static`；主柄 `handle(own) T`——栈、`heap`、`gc` 对象字段、句柄载荷、`@tls static`（`NeedsDrop ⟹ ¬ArenaStorable`，进 Arena 对象报 `E0327`）；两者都不能进全局 `static`（`E0704`）与错误载荷（`E0217`） | `R12 §1`、`§5`；`R11 §6` |
| 12 | 域与线程 | `handle(own) T`、`handle T`、`borrow T`、`borrow(mut) T` 均 `¬Send ∧ ¬Sync`（`DomainBound` 为真）；句柄表挂在堆域上，`StrandSerial` 迁移时随域走；`WorkStealing` 没有句柄表 | `R12 §6.3`；[`R06 §6.1`](./06_memory_model_and_axioms.md) |
| 13 | 析构与钩子 | 载荷析构在主柄析构点（无存活 guard）、最后一个 guard 的归还点（`Deferred`）或域结束第 2.1 步发生，可以运行载荷的用户钩子（载荷类型不含 `gc` 时）；钩子内对已处理表项的 `get` / `get_mut` 得 `Invalid`。钩子的效果按主柄析构点计入持有者的推导集（`DropEff`，`R04 §5`）。`drop h`：`h` 为主柄合法，为弱柄报 `E0221`（提示销毁对应主柄 `drop owner`） | `R12 §2` |
| 14 | 出口与拆除 | guard 在 `return`、`?`、`break`、分支汇合等全部出口按 LIFO 解锁恰好一次。域结束第 2.1 步按表项序号升序处理工作集，处理中为 `Destroying`，排空后为 `Drained`；域结束时计数非零的跳过分支在合法程序中不可达（`K3-T1`），只作运行时缺陷与 FFI 的防御分支；`Deferred` 表项计入 `Destroying` 工作集，计数归零才析构 | `R12 §2`；`R13 §10` |
| 15 | 诊断与故障 | `E0112`（`@safe` 缺申明文字）、`E0202`（主柄位置锁）、`E0211`（经 guard `own self`）、`E0217`、`E0221`、`E0301`、`E0304`、`E0305`、`E0327`、`E0335`、`E0339`、`E0345`、`E0704`、`W0201`；`HandleError.Invalid`、`HandleError.Borrowed`；`BORROW_COUNT_OVERFLOW`、`HANDLE_POOL_DESTROYING`、`HANDLE_DESTROY_WITH_LIVE_GUARD`（轻微级） | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 隐式守卫审计报告格式属实现；跨动态库 `type_id` 唯一性随 FFI 草案 [`C02`](../candidate/02_domain_boundary_and_ffi.md) | [`C02`](../candidate/02_domain_boundary_and_ffi.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、5、9 行——对象只在主柄析构点、最后一个 guard 的归还点或域结束时析构一次；有存活 guard 时主柄析构只 `gen++` 并转 `Deferred`，对象不会在借用期间被释放（回收不早于最后一个见证释放，`A11`）；陈旧句柄在触及对象前被检出，表项退役保证它不会解析到另一个对象（类型完整）。**$\Omega_2$**：第 6、7 行——读写锁在表项上，写者独占。**$\Omega_3$**：guard 不是视图；从 guard 派生的视图以 guard 绑定为来源（`A6`），guard 存活期间对象既不释放也不被改写，对象地址不变。**$\Omega_4$**：第 12 行。**豁免与策略**：无 | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 9. 静态区卡片（存储类别 8）

> **版本边界**：全局 `static` 基础规则、`literal` 池与 §9.1 `ThreadLocal<T>` 规则为 `v0.2` 现行；`@tls static` 与 `static shared(mode) T` 随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 三种：全局 `static`（仅限 `ThreadLocal<T>`，或并发下 `shared(mode) T` / `FiberLocal<T>`；编译期常量一律用 `const`，不放 `static`）、`literal` 只读驻留池、`@tls static`（每个堆域首次访问时懒初始化一个实例）。`ThreadLocal<T>` 的槽是可变全局根，单列于 §9.1 | `R01 §1`；[`R06 §6.2`](./06_memory_model_and_axioms.md)；[`C01 §5.2`](../candidate/01_concurrency_and_fiber.md) |
| 2 | 进入边与路径分类 | 按名字从任何代码可达，属**不可变全局根**：绑定只读，不可重赋值，也不可 `mut` 借用。可变状态只能经内部可变的类型表达（`shared` 的锁、`gc` 对象经访问登记、`FiberLocal` / `ThreadLocal`） | [`R06 §8.1`](./06_memory_model_and_axioms.md)；[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 9 条 |
| 3 | 创建与分配 | 全局 `static` 与 `literal` 在编译期或加载时就绪；`@tls static` 在本域首次访问时初始化 | `R13 §2.4` |
| 4 | 逻辑死亡 | 全局 `static`：进程寿命。`@tls static`：域结束第 2.3 步按初始化逆序逐项先封闭、再析构；第 2 步开始后，从未初始化的项不得再懒初始化 | `R13 §10` |
| 5 | 回收 | `@tls` 实例随域元数据清理。全局 `static` 的生命期是进程，进程正常结束时不运行其析构；需要清理的资源经显式 API 处理 | [`R06 §1.1`](./06_memory_model_and_axioms.md) 第 7 条 |
| 6 | 存活见证 | 不需要：绑定不可重赋值、不可析构（直到域结束或进程结束），借用期间必存活 | — |
| 7 | 内容稳定与写规则 | 绑定只读；对其重赋值或 `mut` 借用报 `E0106`（`own` / `drop` 报 `E0211`）。路径穿过 `@tls static` 的 `gc` 共享边进入托管对象后的借用与写入按 §7 托管堆卡片（持 `KA` / `KB` 隐式守卫） | [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 9 条；`R13 §2.2` |
| 8 | 静态消除条件 | **证明不了时的去向**：编译期拒绝；`@tls` 在 `WorkStealing` 中访问由 `E0704` 拦截，在 `StrandSerial` 中随域迁移且在所有纤程终止（第 1 步）后才析构（第 2.3 步） | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 9 | 失效检出 | 第 4 步封闭后访问 `@tls` 即 `DOMAIN_SEALED_ACCESS`，拆除路径上为致命 | `R13 §10` |
| 10 | 强持有位置与根 | `@tls static` 中的 `gc` 引用照常计数，并登记为复合根；全局 `static` 不能含 `gc` | `R13 §2.4`、`§3.2` |
| 11 | 承载限制 | 非树宿主（`@tls static` 第 2.3 步析构晚于句柄表第 2.1 步）。全局 `static`：仅允许 `ThreadLocal<T>`（`¬DomainBound`）或并发下 `shared(mode) T` / `FiberLocal<T>`（`E0704` / `E0713`；编译期常量一律用 `const`）。`@tls static`：`¬TreeOnly`（`E0335`），可持 `BumpArena`、`arena T`。`ThreadLocal<T>` 见 §9.1 | [`R06 §6.2`](./06_memory_model_and_axioms.md)；[`C01 §5.2`](../candidate/01_concurrency_and_fiber.md)；`R12 §5` |
| 12 | 域与线程 | 全局 `static` 跨线程可见，内容只能满足跨域安全条件。`@tls static` 域局部，随 `StrandSerial` 迁移；在 `WorkStealing` 中访问产生 `AccessDomainLocal`，投递入口拦截（`E0704`）。`ThreadLocal<T>` 见 §9.1 | [`R06 §6`](./06_memory_model_and_axioms.md)；[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 13 | 析构与钩子 | `@tls` 项析构可以运行用户钩子；钩子访问已封闭的项即 `DOMAIN_SEALED_ACCESS` | `R13 §10` |
| 14 | 出口与拆除 | 域结束第 2.3 步；按三层续点逐项游标执行，首次故障继续其余项 | `R13 §10` |
| 15 | 诊断与故障 | `E0106`、`E0211`、`E0335`、`E0704`、`E0713`；`DOMAIN_SEALED_ACCESS` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | `@tls static` 运行时落地随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) | [`C01 §5.2`](../candidate/01_concurrency_and_fiber.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 4、9 行——`@tls` 先封闭再析构，之后的访问被检出；全局 `static` 进程寿命内始终存活。**$\Omega_2$**：第 2、7 行——绑定不可重赋值、不能 `mut` 借用，没有经名字的别名改写；内部可变性只经已有卡片承担的类型。**$\Omega_3$**：静态存储地址固定、`@tls` 随域迁移且晚于域内所有纤程析构（`WorkStealing` 由 `E0704` 拦截），寿命覆盖一切借用。**$\Omega_4$**：第 12 行。**豁免与策略**：全局 `static` 的值不析构（生命期为进程） | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

### 9.1 `ThreadLocal<T>` 槽（可变全局根）

与 `FiberLocal` 槽（§11）同属可变全局根，复用相同的“键 + 每载体一个槽”访问协议；差别只在宿主是 OS 线程而非纤程。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 键 `ThreadLocal<T>` 是编译期描述符；槽 `(OS 线程, 键)` 由该线程拥有，首次访问时初始化 | [`R06 §6.3`](./06_memory_model_and_axioms.md)；[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 2 | 进入边与路径分类 | 键 → 当前线程的槽：共享边（按键可达），归 `A9` | §11 第 2 行 |
| 3 | 创建与分配 | 首次 `read` / `write` 在当前线程上执行 `init`（非 `async`、无捕获、不得访问任何 `ThreadLocal` / `FiberLocal`）；初始化失败不留半值 | §11 第 3 行 |
| 4 | 逻辑死亡 | OS 线程结束时、在该线程堆域结束**之后**，按初始化逆序逐项先封闭、再析构；线程结束开始后，未初始化的槽直接封闭。槽值不含域绑定内容，不依赖堆域 | [`R06 §6.3`](./06_memory_model_and_axioms.md) |
| 5 | 回收 | 槽值析构后随线程局部存储释放 | — |
| 6 | 存活见证 | 访问只在当前线程、访问闭包的调用期内发生，线程在调用期内存活，无需保活见证。互斥按 §11 的混合取向：槽头部“读者数 + 写标志”，入口检查永不省略（`E-1′`），判不了时登记（`E-2′`） | §11 第 6 行 |
| 7 | 内容稳定与写规则 | 只在 `write` 闭包内可写；同键写与任何其他访问互斥 | §11 第 7 行 |
| 8 | 静态消除条件 | 返回类型 `R` 满足 `¬IsView`、访问闭包非 `async`、同键重入按 `E-1′` 至 `E-3′`（可判冲突报 `E0714`）；**证明不了时的去向**：运行期检出（`RUNTIME_BORROW_VIOLATION`） | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 9 | 失效检出 | 访问先查槽状态，封闭后访问即 `DOMAIN_SEALED_ACCESS` | `R13 §10` |
| 10 | 强持有位置与根 | `T` 不得含域绑定值（第 11 行），因而不含 `gc`，不登记 GC 根；但可以含 `String`、`shared` 等原生计数强持有位置，它们照常按 `A16` 精确计数 | `A16` |
| 11 | 承载限制 | 树形宿主。`¬DomainBound(T)`（`E0713`）；`R` 不得是视图（`E0709` 变体） | [`R06 §6.3`](./06_memory_model_and_axioms.md) |
| 12 | 域与线程 | 槽绑定在 OS 线程上，地址固定。可能迁移 OS 线程的上下文（`WorkStealing`、`StrandSerial`）中，访问闭包非 `async` 且返回禁视图（`E0709`），借用无法跨挂起点 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 13 | 析构与钩子 | 槽值按 `T` 析构，可运行用户钩子；钩子访问已封闭的槽，或访问已结束堆域的 `@tls` / `FiberLocal`，即 `DOMAIN_SEALED_ACCESS`（拆除路径上致命） | `R13 §10` |
| 14 | 出口与拆除 | 访问闭包的所有出口按 LIFO 注销槽状态；线程结束时按逐项游标续做，首次故障继续其余项 | `R13 §10` |
| 15 | 诊断与故障 | `E0709`（变体）、`E0713`、`E0714`；`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`、`DOMAIN_SEALED_ACCESS` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 线程结束时的析构次序与运行时线程退出钩子的衔接，随 `std.thread` 落地 | [`C01 §7.1`](../candidate/01_concurrency_and_fiber.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 3、4、9 行——初始化不留半值，先封闭再析构，之后的访问被检出。**$\Omega_2$**：第 6、7、8 行——同键重入按混合取向排除。**$\Omega_3$**：`R` 不是视图、访问闭包非 `async`，没有地址引用逃出访问期；槽地址固定。**$\Omega_4$**：第 11、12 行——槽只被所属线程访问，且不含域绑定值。**豁免与策略**：无 | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 10. 外来内存卡片（存储类别 9）

> **版本边界**：本卡片细则随 `v0.3` / `v0.4` FFI 草案 [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md) 完善。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 外部分配（C `malloc`、第三方库、OS API），用户经 `raw T` / `raw(mut) T`（$P$ 非空地址，`raw? T` / `raw(mut)? T` 走 `0x0` 空位，`TrivialCopy`、`ArenaStorable`、`¬TreeOnly`、`¬DomainBound`）接触；Jenny 不拥有、不计数、不追踪 | [`R02 §8`](./02_type_system.md)；[`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md) |
| 2–15 | 其余各行 | 由外部契约担保（`A0`）。Jenny 侧只承担边界：严禁自动脱壳（访问内层字段或非闭集方法报 `E0339`，`*p` 报 `E0345`）；`read`/`write`/`offset`/`byte_offset`、`.as_ptr`/`.as_mut_ptr`、调用 `import c` 与调用 `@unsafe_api` 须在词法块 `mask [Unsafe] { ... }` 内（否则报 `E0611`，块内禁 `.await` 报 `E0610`，所在包须授 `"Unsafe"` 否则 `E0204`）；`raw T` / `raw(mut) T` 默认 `¬Send ∧ ¬Sync`（名义结构体可用 `@safe_send`/`@safe_sync` 仅豁免直接 `raw` 字段，无授权报 `E0612`）；C 缓冲投影、借用追踪与跨动态库协议随 [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md) 落地 | [`R04 §5.2`](./04_errors_and_effects.md)；[`R06 §6.1`](./06_memory_model_and_axioms.md)；[`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md) |
| 16 | 未决与依赖 | 可空表示、`CStr` 溯源、跨线程豁免机制、跨动态库协议，均详见 [`C02 附录 A`](../candidate/02_domain_boundary_and_ffi.md) | [`C02 附录 A`](../candidate/02_domain_boundary_and_ffi.md) |
| 17 | 根公理守恒证明 | $\Omega_1 \sim \Omega_4$ 在外来内存上不由 Jenny 证明，由 `A0` 移交给外部契约与 `mask [Unsafe]` 的用户担保；Jenny 只保证外来内存不经安全代码流入任何其他卡片的承担范围（`mask` 内资源不逃逸、`Temp_ffi` 视图不驻留） | [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md) |

---

## 11. `FiberLocal` 槽卡片（可变全局根）

> **版本边界**：本卡片随 `v0.4` 并发与纤程（[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)）生效。`FiberLocal` 槽不是第十类存储：槽物理上内嵌在纤程控制块中，随纤程迁移执行载体，控制块地址自创建至终止不变（`A7`）。本卡片是“可变全局根”访问形态的定义卡片，补充 §3 异步帧卡片；`ThreadLocal` 槽复用同一访问协议（见 §9.1）。

| # | 卡片项 | 内容 | 出处 |
| :-: | :--- | :--- | :--- |
| 1 | 定位与所有者 | 键 `FiberLocal<T>` 是编译期描述符，通常放在全局 `static`，`TrivialCopy`。槽 `(fiber, key)` 内嵌在纤程控制块中，由纤程拥有；用户只经 `KEY.read(fn(T) -> R)` 与 `KEY.write(fn(mut T) -> R)` 接触槽 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 2 | 进入边与路径分类 | 键 → 当前纤程的槽：**纤程局部边**，属共享边。任何代码都能凭同一个键到达同一个槽，冻结或复制键拦不住另一段代码经同名键写槽，所以访问是共享路径，归 `A9`，不能套用 `A5` | [`R06 §8.1`](./06_memory_model_and_axioms.md) |
| 3 | 创建与分配 | 槽在当前纤程首次访问时初始化：`Uninitialized → Initializing → Alive`。`init` 是非 `async`、无捕获的 `fn() -> T`，禁止在其中访问任何 `FiberLocal`，从结构上排除初始化环。初始化中途失败不留半值：已求值的临时值按构造事务展开，槽回到 `Uninitialized` | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 4 | 逻辑死亡 | 纤程终止（正常完成、取消、故障拆除、域结束第 1 步）时，在帧局部析构之后，按初始化逆序逐项先封闭（`Sealed`）、再析构。纤程终止一开始，尚未初始化的槽直接置 `Sealed`，此后不得懒初始化 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)；`R13 §10` 第 1 步 |
| 5 | 回收 | 槽内值析构后，随纤程控制块释放 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 6 | 存活见证 | 访问只在当前纤程上、在访问闭包的调用期内发生；纤程在调用期内存活，所以槽在访问期内存活，不需要保活见证。**互斥见证（混合取向）**：槽头部带“读者数 + 写标志”，与访问登记同一种见证（32 位，满即 `BORROW_COUNT_OVERFLOW`）；每次进入访问都检查（`E-1′`），只有闭包体内含判不了的调用或可能同键的访问时才登记（`E-2′`）。持有者是访问调用本身，区间在词法上闭合，全出口按 LIFO 注销，满足 `A10` | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 7 | 内容稳定与写规则 | 只有 `write` 闭包内可写；同键写与任何其他访问互斥：可判的冲突编译期拒绝（`E0714`），判不了的由槽状态在触及值之前检出（第 6 行）。不同键之间没有别名关系 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 8 | 静态消除条件 | 返回类型 `R` 满足 `¬IsView`；访问闭包非 `async`；访问区间覆盖整个调用。同键重入按 `E-1′` 至 `E-3′`：摘要可判的冲突编译期拒绝（`E0714`，`A15`）；登记在闭包体内无间接调用、无可能同键的访问时省略；入口检查永不省略。<br>**证明不了时的去向**：运行期检出（`RUNTIME_BORROW_VIOLATION`），不拒绝 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 9 | 失效检出 | 访问先查槽状态：`Sealed` 即 `DOMAIN_SEALED_ACCESS`，发生在拆除路径上时按致命处理。槽状态在控制块内，控制块释放之前一直有效（`A11`） | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)；`R13 §10` |
| 10 | 强持有位置与根 | 已初始化槽中的强 `gc` 值是普通强持有位置：照常计数，由纤程局部区复合根覆盖（`GcTrace(T)` 时随纤程登记、随纤程结束摘除）；未初始化与已封闭的槽不追踪。每个值先析构、再摘根，两步之间没有分配安全点 | `R13 §3.2`；`A16` |
| 11 | 承载限制 | 树形宿主（第 1 步随纤程析构，先于句柄表第 2.1 步）。槽可装任意 `T`，包括 `TreeOnly` 类型；`R` 不得是视图，违者报 `E0709` 变体。键与槽的谓词分列，互不传播。**上下文限制**：在 `WorkStealing` 中不得访问 `DomainBound(T)` 的槽，见第 12 行 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 12 | 域与线程 | 键 `Send`、`Sync` 均为真：发送键不发送任何槽内容，只让接收方访问它自己的槽。槽不作为独立值跨域。槽随纤程控制块迁移；`WorkStealing` 纤程会跨 worker 迁移，而 Arena 表是每 worker 一张，所以访问 `DomainBound(T)` 的槽产生推导事实 `AccessDomainLocal`，由 `spawn_parallel` 投递入口拦截（`E0704`），与 `@tls static` 同一机制 | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 13 | 析构与钩子 | 槽值按 `T` 的规则析构，可以运行用户 `drop` 钩子。钩子访问已封闭的槽（初始化更晚、先被析构的项）得 `DOMAIN_SEALED_ACCESS`；访问尚未封闭的项（初始化更早）合法 | `R13 §10` 第 1 步 |
| 14 | 出口与拆除 | 地址：控制块与槽地址不变（`A7`）；访问闭包非 `async`、`R` 不是视图，地址引用不出访问期。拆除：域结束第 1 步中，帧局部与 `FiberLocal` 使用各自的展开游标，帧故障不跳过 `FiberLocal`；首次故障继续其余项，再故障致命 | `R13 §10` |
| 15 | 诊断与故障 | `E0709`（变体）、`E0704`（`WorkStealing` 中访问域绑定槽）、`E0714`（同键重入）；`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`、`DOMAIN_SEALED_ACCESS` | [`R15`](./15_diagnostics_registry.md) |
| 16 | 未决与依赖 | 访问摘要与运行时落地随 `v0.4` [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) | [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) |
| 17 | 根公理守恒证明 | **$\Omega_1$**：第 3、4、9 行——初始化不留半值；纤程终止时先封闭再析构，未初始化槽直接封闭；访问先查状态。**$\Omega_2$**：第 6、7、8 行——同键重入按混合取向排除（可判即拒，判不了由槽状态在触及值之前检出）。**$\Omega_3$**：第 11、14 行——`R` 不得是视图，访问闭包非 `async`，没有地址引用逃出访问期；槽地址固定。**$\Omega_4$**：第 12 行——只访问当前纤程的槽；`WorkStealing` 中不得访问域绑定槽。**豁免与策略**：无 | [`R06 §8.2`](./06_memory_model_and_axioms.md) |

---

## 12. F-4：白盒写原语的封闭清单

### 12.1 为什么不按 API 名字列清单

若按 API 名字手工列出“会写托管对象 O 的白盒原语”，每当标准库新增方法时清单都须人工同步，漏一项即可能形成释放后使用（UAF）。因此，本节将“封闭性”建立在两处**由语言结构决定、不随 API 增长**的集合上，API 层只承担一条可逐个机械校验的义务：

1. **写检查点封闭集**（语言层，五类，见 §7 第 7 行）：覆写 O 的字段；经 O 写入其内联、定长数组、容器元素或独占 `heap` 子位置；`take()` 与写 `null`；进入 `mut` 借用（`mut` 方法、`mut` 传参）；登记新访问。完备性由引理 W 给出：任何能析构、覆写或移走被借位置 π 的写入，其路径上最后一个 `gc` 对象必是 O，因而必在 O 上经过五类检查点之一。该集合只随语言构造变化，不随标准库变化；
2. **白盒足迹义务**（API 层）：白盒原语对经 `gc` 边可达内存的写入，只能落在它的 `mut` / `own` 形参（含接收者）的所有权子树内；这些形参在调用点已经按“进入 `mut` 借用”经过检查点。白盒原语不得有隐藏写入：不写全局或缓存状态，只读方法（`self`）不改任何内部结构。

需要登记的“清单”因此是**白盒类型与方法的足迹登记**，而不是“会写 O 的原语清单”：前者只回答“该方法是否为白盒、足迹是否只含其 `mut` / `own` 形参”，可对照签名与实现逐个机械校验。

### 12.2 消除规则

以下三条规则定义托管堆访问登记（`KB`）与保活（`KA`）消除的唯一健全边界（对应 `R13 §8.5`）：

| 规则 | 内容 |
| :-: | :--- |
| **`E-1`** | 写检查点的检查**永不消除**。对象头 `ACCESSED` 位未置时，检查只是一次标志位读取 |
| **`E-2`** | 借用 β（在 O 上）可以不登记，当且仅当：区间内不运行用户代码（白盒按实例化后的具体类型判定，回调 `@operator`、`hash` / `eq` 或元素钩子的不算白盒）；**且**区间内没有任何类型可能等于 O 的类型的 `gc` 对象上的写检查点——“类型可能相等”包括可由 O 的类型擦除得到的 `gc dyn` 载体与可实例化为该类型的泛型形参，也包括同一调用中其他实参的 `mut` 借用入口 |
| **`E-3`** | `KA` 的条件 (ii)：区间内不运行用户代码，且区间内没有 β 路径上各 `gc` 对象类型（同样包括 `gc dyn` 载体与泛型形参）的写检查点 |

> **实施口径**：`v0.2` 一律执行 `KA` `retain` / `release` 与 `KB` 登记，暂不启用 `E-2` / `E-3` 静态消除；后续开启消除优化时必须严格满足上述三条规则。

**健全性论证**：设别名写入 ρ 在 β 的区间内改动了被借位置 π。

1. 由引理 W，ρ 在 O 上经过某个写检查点 c；
2. 若 ρ 来自用户代码，β 的区间含用户代码，`E-2` 不允许 β 省略登记；
3. 若 ρ 来自白盒原语，由足迹义务，ρ 只能写该原语的 `mut` / `own` 形参子树，而这些形参的入口就是 O 上的检查点 c，c 落在 β 的区间内，`E-2` 不允许 β 省略登记；
4. 因此 β 已登记；由 `E-1`，c 的检查执行，读写冲突在破坏之前被检出，报 `RUNTIME_BORROW_VIOLATION`。∎

`E-2` 以“类型可能相等”而非全程序别名分析为条件，满足 `A15` 判定分层原则；编译器若能静态证明两者不是同一对象，可进一步消除，属 L2 实现优化。

**典型例**：`g1.items.extend_from(g2.items)`（`g1` 与 `g2` 为同一托管对象的别名）——实参 `g2.items` 的读借用区间内包含 `g1.items` 的 `mut` 入口且类型相同，`E-2` 禁止省略登记，`mut` 入口执行 `E-1` 检查并检出冲突，防止先取缓冲指针再扩容造成 UAF。

### 12.3 白盒足迹登记

下表按标准库与内建容器的签名与实现登记白盒足迹分类，泛型化后按同一口径由静态校验工具核查“只读方法无隐藏写入、写方法足迹仅含接收者与 `mut` / `own` 形参”：

| 类型 | 只读方法（`self`，足迹为空） | 写方法（足迹 = 接收者） | 双操作数方法 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| `Vec` | `len`、`capacity`、`is_empty`、`get`、`first`、`last`、`contains`、`index_of`、`binary_search` | `reserve`、`push`、`pop`、`set`、`insert_at`、`remove_at`、`clear`、`swap_remove`、`swap`、`truncate`、`resize`、`fill`、`reverse`、`sort_asc`、`shrink_to_fit`、`dedup_sorted`、`drop_vec` | `extend_from(mut self, other)`、`equals(self, other)` | `extend_from` 是 `E-2` 的典型对象 |
| `HashMap` | `len`、`capacity`、`is_empty`、`get`、`contains_key`、`get_or_default` | `rehash_to`、`insert`、`try_insert`、`upsert_add`、`remove`、`clear`、`reserve`、`shrink_to_fit`、`drop_map` | `extend_from(mut self, other)`、`equals(self, other)` | 泛型化后，按实例化类型判断 `hash` / `eq` 是否为用户代码 |
| `LruCache` | `len`、`is_full`、`contains_key`、`peek`、`peek_mru_key`、`peek_lru_key` | `put`、`get_promote`、`promote_slot`、`remove`、`pop_lru`、`clear`、`reset_stats`、`drop_cache` | — | 改动最近使用链表的查询签为 `mut self`（`get_promote`）；`peek` 只读缓冲 |
| `VecDeque` | 随 `std.collections` 泛型化按同口径登记 | 同左 | 同左 | — |
| `SlotBuf` | `is_occupied`、`len`、`cap` | `put`、`take`、`set`、`swap_slots`、`clear` | — | `R05 §7.2` |
| `T?` / `heap? T` | — | `take()`（写检查点第 3 类） | — | `R13 §8.5` |
| 编译器内建 | `__get_unchecked`、`__slot_cap`、`__is_slot_occupied`、`__slot_key_unchecked`、`__slot_val_unchecked`（`for` 脱糖，仅服务 `R13 §8.3` 的 `gc` 路径；裸 `SlotBuf<T>` 不直接支持 `for` 遍历） | — | — | 只读；每轮提取后不持借用 |
