# 第 12 章：句柄域与运行期借用（Handle Domain & Runtime Borrow）

> **短代号**：`R12` ｜ **所属篇**：第三篇 · 动态存储域与托管堆 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：句柄双轨值语义（唯一所有权主柄 `handle(own) T` 与可拷贝弱柄 `handle T`）、每域统一句柄表、读写借用锁、主柄位置锁、运行期借用守卫 `borrow T` / `borrow(mut) T`、显式围栏 `rcheck` 与非树存储禁令 `TreeOnly` 的权威规范；同步条款现行，与 `StrandSerial` / `WorkStealing` / `FiberLocal` / `shared(mode) T` / `@tls static` 的并发衔接随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：本章为句柄域与运行期借用机制的权威正文；存储卡片见 [`R07 §8`](./07_storage_classes.md)，内存公理见 [`R06 §9`](./06_memory_model_and_axioms.md)（`A9`、`A10`、`A11`、`A13`、`A15`），运行期库实现设计见 [`runtime/03`](../runtime/03_arena_and_handle_rt.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 句柄值语义：主柄 `handle(own) T` 与弱柄 `handle T`

### 1.1 表示公理与双轨对照

句柄填补“无法静态指定唯一词法借用源”的可变图/会话表/实体表场景。两种句柄**同布局**：**8B `{ idx: u32, gen: u32 }`**（64 位与 32 位目标相同），索引当前域的统一句柄表（§2.1），但属于两个独立类型、所有权语义截然不同：

| 维度 | `handle(own) T`（唯一所有权主柄） | `handle T`（默认弱语义观察柄） |
| :--- | :--- | :--- |
| 角色 | 句柄表项与对象 `T` 的**唯一生命周期所有者** | 指向表项的**可拷贝世代弱引用** |
| 类型谓词 | **`UniqueMove ∧ NeedsDrop`**（`¬TrivialCopy`，转移须写 `own`） | **`TrivialCopy ∧ ¬NeedsDrop`** |
| 产生方式 | `new handle T { ... }` / `new handle own v` 返回 `handle(own) T`；冗余写 `new handle(own) ...` 报 `E0308` | 主柄 `owner.weak() -> handle T`，**唯一途径**（§1.4） |
| 空值 | 主柄本身非空；可空形式写 **`handle(own)? T`**（§1.5） | 内建 `null`（`idx = u32::MAX`，C15）；`handle? T` 报 `E0301` |
| 自动清理 | 作用域出口、被覆写、从容器移除、宿主析构或 `drop h` 时自动析构：`gen++`，无存活 guard 时即时析构并释放，否则延迟（§2.2） | 离开作用域无动作；主柄析构后，存量弱柄在下次观测时检出 `gen` 失配，规范化为 `null` 并得 `HandleError.Invalid`（C15） |
| 销毁权限 | 有（RAII 自动析构或 `drop h`） | **无**；`drop w` 报 `E0221`（提示销毁对应主柄） |
| `Eq` | 不实现；主柄与弱柄判等写 `owner.weak() == w` | 内建 C15 规范化 `Eq`（§1.2 第 8 条） |
| `Ord` / `Hash` | 不实现 | 不实现 |
| 自动脱壳 | 无（§4.1） | 无（§4.1） |
| `Send` / `Sync` / 域绑定 | `¬Send ∧ ¬Sync`，`DomainBound`（§6.3） | 同左 |

其他基本规则：

- **弱柄 `TrivialCopy`**：`val h2 = w` 合法，无 retain、无 `E0211`；副本之间无词法关联，因此读写借用锁（§3）是必然要求。`TrivialCopy` 只规定按位复制，不承诺位模式永久不变或可常量折叠（§1.2 内部可变性例外）。
- **弱柄内建空值与判空**：`idx = u32::MAX` 编码 `null`，此时 `gen` 无意义；空值初始化显式写 `var w: handle Session = null`。判空统一写 `w == null` / `w != null`（布尔判等，不窄化）；`null` / `some(...)` 模式仅限 `T?`，写 `w is null` 或 `match w { null -> ... }` 报 `E0345_TYPE_MISMATCH`。
- **禁止进入错误载荷**：主柄与弱柄均域绑定且 `¬Send`，不满足 [`R04 §2.2`](./04_errors_and_effects.md) 的 `TrivialCopy ∧ Send` 错误载荷约束，报 `E0217`（主柄另为 `UniqueMove`）。
- **嵌套与可空良构检查**：引用构造器的直接内层不得为 `T?`——`handle T?`、`handle(own) T?`（含分组 `handle (T?)`、`handle(own) (T?)` 与类型别名展开）源码写出报 **`E0304`**，泛型实参代入后出现报 **`E0305`**（[`R02 §8`](./02_type_system.md)）。`handle? T` 报 `E0301`；`handle(own)? T` 合法（§1.5）；`borrow? T`、`borrow(mut)? T`（含分组与别名展开）报 `E0304` / `E0305`（§4.1）。
- **`impl` 目标禁令**：引用构造器（`heap` / `handle` / `handle(own)` / `borrow` 等）作固有 `impl` 或 trait `impl` 目标时统一报 `E0516_IMPL_TARGET_MALFORMED`；`impl` 目标须为名义类型或其实例（[`R03 §1`](./03_traits_and_generics.md)）。

### 1.2 空值与失效值的观测等价、规范化与内部写回（C15）

**用户可观察状态只有“有效弱柄”与 `null`**。`gen` 失配但尚未规范化的弱柄只是中间态，空值与失效值对用户不可区分。本节规则仅作用于弱柄 `handle T`；**主柄从不写回 `null`**（主柄存活期内表项不会失效，§2.3）。

1. **观测规范化**：观测原语发现 `gen` 或 `type_id` 失配时，将当前弱柄槽位规范化为 `null`（`idx = u32::MAX`），本次及后续观测均按 `null` 处理。未规范化的副本仍必须先执行 `gen` 校验，不得凭位模式假定有效。
2. **观测操作覆盖**：`get()` / `get_mut()`、`is_borrowed()`、空值比较（`w != null` / `w == null`）、弱柄间相等（第 8 条）及调试输出都必须执行相同规范化逻辑，禁止暴露原始 `{idx, gen}` 区分空值与失效值。普通拷贝、赋值、传参与存储仅作值搬运，不要求立即规范化。**`w != null` / `w == null` 仅是普通布尔判等**：不改变 `w` 的静态类型、不触发窄化、不加窄化锁；判空后仍须经 `w.get()?` 取 guard，且 `get()` 仍可能返回 `HandleError.Invalid`。`Hash` 与 `Ord` 均禁止。
3. **空值与失效值同结果**：`get()` / `get_mut()` 对二者一律返回 `HandleError.Invalid`（§2.3），绝不静默吞掉。
4. **逐槽位规范化**：写回仅作用于当前被观测的弱柄槽位或编译器物化的临时槽位；其他副本在各自首次观测时同样得到 `null`，不承诺也不依赖全局副本同步。
5. **Handle 特有的内建内部可变性**：运行时在检出失效时对当前槽位写回 `idx = u32::MAX` 由受控内建原语完成，**不要求 `get(mut self)`、不改变 `val` 绑定语义、不暴露用户级 `unsafe`，亦不构成普通类型绕过只读规则的先例**。
6. **编译器与优化器义务**：需要写回时，命名变量与字段须具合法可写地址，临时值可物化至隐藏槽位；不得将弱柄置于只读内存、对其原始位模式做常量折叠，或假定同一槽位多次读取的原始位模式不变。`!Send` 保证写回无跨线程数据竞争。
7. **语义不依赖写回时机**：无论经值传递副本、只读绑定还是临时值观测，合法程序的返回结果与诊断必须完全一致。
8. **弱柄 `Eq`**：
   - `handle T` 实现内建 `Eq`（`==`、`!=`、`.eq()`，可参与外层 `struct` / `enum` 自动 `Eq` 合成）；`handle(own) T` 不实现 `Eq`；
   - **判等语义**：`w1 == w2` 先按 C15 分别校验并规范化两操作数，再比较 `{ idx, gen }`——空弱柄与已失效弱柄之间恒得 `true`，两个有效弱柄当且仅当 `idx` 与 `gen` 均相同时得 `true`；主柄与弱柄判等写 `owner.weak() == w`；
   - **稳定性例外**：`Eq` 等价关系在同一时刻成立；两个不等的有效弱柄都失效后变为相等，跳变单调（仅从 `false` 变为 `true`），[`R03 §1.2`](./03_traits_and_generics.md) 数学契约已明文登记该例外，自动合成的 `Eq` 继承之；
   - **域结束**：句柄表进入 `Drained` 后全部弱柄均相等（§2.2.1 第 6 条）；
   - `Hash` 与 `Ord` 禁止；`gc(weak) T` 同样实现 C15 规范化 `Eq`（禁 `Hash` / `Ord`，见 [`R13 §5.1`](./13_gc_and_managed_heap.md)）。

### 1.3 与 `gc(weak) T` / `SlotBuf<T>` 的三合一同构

| 性质 | `gc(weak) T`（[`R13 §5`](./13_gc_and_managed_heap.md)） | `handle T`（弱柄，本章） | `handle(own) T`（主柄，本章） |
| :--- | :--- | :--- | :--- |
| 表示 | 8B `{ entry_idx: u32, gen: u32 }`，`TrivialCopy` | 8B `{ idx: u32, gen: u32 }`，`TrivialCopy` | 同左，`UniqueMove ∧ NeedsDrop` |
| ABA 校验 | `entry.gen == w.gen && obj_ptr != NULL` | `entry.gen == h.gen && entry.type_id == T`（§2.3） | 主柄存活期内表项有效，校验必然通过（§2.3） |
| 失效 | 对象销毁 `gen++`，$O(1)$ | 主柄析构 `gen++`，$O(1)$（§2.2） | 自身析构触发 `gen++` |
| 域私有 | 域弱侧表、`!Send` | 域统一句柄表、`!Send` | 同左 |
| `Eq` | 内建 C15 规范化 `Eq`（[`R13 §5.1`](./13_gc_and_managed_heap.md)） | 内建 C15 规范化 `Eq`（§1.2 第 8 条） | 不实现 |
| 角色差异 | 需强根持有者；由强根 `.weak()` 派生 | 弱观察者；由主柄 `.weak()` 派生 | 唯一所有者，对应强根角色但不共享所有权 |

弱侧表与句柄表同属“域级、按索引寻址、代际校验”的间接表，语义同构；是否共用底层数据结构属实现期选择（[`runtime/03`](../runtime/03_arena_and_handle_rt.md)）。

### 1.4 主柄派生弱柄：仅限显式 `.weak()`

1. **显式派生**：`handle(own) T` 提供内建方法 `h.weak(self) -> handle T`（与 `gc T` 的 `.weak()` 对称），只复制 `8B { idx, gen }`，不访问句柄表、无运行期失败分支、不移动 `h` 的所有权。
2. **禁止隐式退化**：`handle(own) T` 与 `handle T` 为两个独立类型，主柄值进入弱柄位置报 `E0345`（修复建议提示写 `.weak()`），反向亦然。禁止隐式退化防止临时主柄立即析构、局部主柄逃逸或经弱柄误改主柄等隐蔽缺陷，与 `E0216` 禁止隐式脱壳保持一致立场。

```jenny
struct Node {
    id: i64
    parent: handle Node              // 默认弱柄（内建 null，TrivialCopy）
    children: Vec<handle(own) Node>  // 树形父子所有权：父节点析构时自动级联销毁全部子节点
}

fn inspect_node(w: handle Node) -> i64 ! HandleError {
    val g: borrow Node = w.get()?
    return g.id
}

fn example() -> void ! HandleError {
    val root: handle(own) Node = new handle Node { id: 1, parent: null, children: Vec.new() }
    val w: handle Node = root.weak()          // 显式派生 8B 弱柄
    val id1: i64 = inspect_node(w)?
    val id2: i64 = inspect_node(root.weak())? // 主柄传给弱柄形参必须写 .weak()
}                                             // root 出作用域：自动析构，gen++，释放 Node 及 children
```

### 1.5 可空主柄 `handle(own)? T`

`handle(own)? T` 与 `heap? T` 同构，复用 `idx = u32::MAX` 空位优化（8B 零膨胀）：

1. **`null` 上的动作为空操作**：作用域出口析构、`drop o`、`o = ...` 覆写旧值、`.take()` 留下的空槽，值为 `null` 时均不触碰句柄表（`gen` 不变）；非空时执行主柄的即时 / `Deferred` 回收协议（§2.2）。
2. **无 `?.` 方法调用**：`o?.weak()` 不合法；对 `o: handle(own)? T` 直接调用 `.weak()` / `.get()` / `.get_mut()` / `.is_borrowed()` 报类型错误。经 `if o != null { ... }` 或 `guard o != null else { ... }` 窄化为 `handle(own) T` 后方可调用；**窄化区内受 [`R08 §4.3`](./08_ownership_and_borrowing.md) 窄化锁约束，禁止 `own o`、`mut o` 或对 `o` 重新赋值，违者报 `E0202`**。
3. **槽位腾空与消费解包**：可变槽位（结构体字段 `s.slot` 或 `var o`）腾空直接复用 [`R17 §4`](./17_builtins_registry.md) 的泛型内建 `T?.take(mut self) -> T?`（原地留 `null` 并返回 `handle(own)? T`）；剥离可空层获得非空 `handle(own) T` 走 [`R02 §6`](./02_type_system.md) 与 [`R08 §4.3`](./08_ownership_and_borrowing.md) 的消费解包三通道：`if o is some(own h)` / `match o { some(own h) -> ... }`（字段写 `if s.slot.take() is some(own h)`）、`o ?? fallback`、`o?`。

```jenny
struct Session { id: i64 }
struct Slot { cur: handle(own)? Session }

fn release_current(mut s: Slot) -> void {
    if s.cur.take() is some(own h) {   // 腾空 + 消费解包：h 为 handle(own) Session，出作用域析构
        // ...
    }
}
```

---

## 2. 句柄表与生命周期操作

### 2.1 每域统一句柄表

每个堆域（`JnGcHeapDomain`：同步单线程域，或 `v0.4` 并发下的 `ThreadPinned` / `StrandSerial` 逻辑串行域）持有**一张统一句柄表**，所有载荷类型共用。表项结构为：

| 字段 | 内容 | 职责 |
| :--- | :--- | :--- |
| `ptr` | 指向单独分配的对象 | 访问对象载荷 |
| `gen: u32` | 代际号 | ABA 校验：陈旧弱柄不可达新对象 |
| `type_id: u32` | 载荷类型序号（链接期常量，§2.1.1） | 类型校验：跨类型复用表项时防止类型混淆 |
| `borrow` | 读写借用计数：正数 = 读者数，`-1`（全 1）= 写者，`0` = 无借用（上限见 §3.1） | 借用冲突的确定性拦截（§3） |

- **确定性复用与按需创建**：空闲表项入 freelist 并按确定顺序复用（诊断确定性前提）；句柄表在域内首次执行 `new handle` 时按需创建，不使用句柄的程序零成本。
- **非原子单线程计数**：`borrow` 为单线程普通增减，跨线程访问由 `!Send` 静态封死（§6.3）。
- **地址稳定**：对象单独分配、从不移动，存活 guard 与析构中的 `self` 指向对象本身；句柄表可扩容搬移，guard 解锁时经 `idx` 重新定位表项，不缓存表项地址。
- **创建与表项状态**：`new handle own v`（`v` 为 `TrivialCopy` 或临时值时无需 `own`）与 `new handle V { ... }` 分配对象并占用空闲表项（沿用原 `gen`、写入 `V` 的 `type_id`），返回唯一所有权主柄 `handle(own) V`。表项状态流转为 `Free` → `Live` → `Deferred`（可选，主柄析构时仍有活 guard）→ `Free`。
- **隐式当前域上下文**：一切句柄操作以当前堆域为隐式上下文；句柄值不携带表指针。`WorkStealing` 任务无堆域，禁止创建句柄（§6.3）。

#### 2.1.1 `type_id` 的唯一性

跨类型复用表项的安全性以“不同载荷类型的 `type_id` 绝不相等”为前提：

1. **唯一单位为具体载荷类型**：泛型按单态化实例计（`Vec<i64>` 与 `Vec<u8>` 不同），泛型定义本身不占号。
2. **跨模块合并与包身份键**：不同模块中出现的**同一实例合并为同一个 ID**，不同实例必须不同；同一实例定义为含 `pkg_id` 的声明键与类型实参完全相同，不同包中同名同路径的类型为不同实例。
3. **链接期分配**：`type_id` 由链接期统一分配，在目标代码中为链接期常量（重定位值），分离编译单元只引用符号，不自行分配。
4. **上限保护**：可分配类型实例数超过 `u32` 时构建失败，不回绕。
5. **共用规则**：运行时其他按类型序号检索的表（如 [`R13 §7`](./13_gc_and_managed_heap.md) 的 `trace_fn` 描述符）若共用本 ID，须遵守同一合并规则。
6. **动态库范围限制**：在跨动态库全局注册/碰撞检测协议确立（[`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)）之前，独立链接的动态库不得共享同一 Jenny 句柄表或运行时堆域。

### 2.2 主柄析构：逻辑失效、即时回收与 `Deferred` 延迟析构

销毁句柄对象的唯一途径是**主柄 `handle(own) T` 的析构**——作用域出口、被覆写、从容器移除（`Vec.clear()` / `remove` 等）、宿主合成析构级联或显式 `drop h`（[`R08 §3.4`](./08_ownership_and_borrowing.md)）。主柄析构不可失败，也不应因借用冲突中断程序：

1. **无存活 guard（`borrow == 0`）**：`gen++`（`gen` 饱和则表项永久退役，不再归还 freelist）→ **完整合成析构对象**（执行 `drop` 钩子与字段级联析构：含 `heap` 字段随之释放，含 `gc` 字段按 [`R13 §4`](./13_gc_and_managed_heap.md) 统一引用计数 `release`，含 `handle(own)` 字段级联析构）→ 释放对象内存并归还表项至 freelist，表项可被任意类型复用。
2. **有存活 guard（`borrow != 0`）**：
   - `gen++`：全部存量弱柄此后观测得 `HandleError.Invalid`，不再产生新 guard；
   - 记录**轻微级**诊断事件 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**（携带主柄析构源码位置、句柄逻辑值 `{ idx, gen }`、各存活 guard 加锁点位与关联 `@safe` 申明）；
   - 表项进入 **`Deferred`** 状态：对象保留，表项暂不归还 freelist；
   - 已有 guard 持续有效，照常读写完好对象。
3. **最后一个 guard 归还**（`borrow` 归零）：在归还点同步执行对象合成析构、释放对象并归还表项。**每个对象恰好析构一次**。
4. **严格模式**：[`R04 §6`](./04_errors_and_effects.md) 的可选严格模式将 `HANDLE_DESTROY_WITH_LIVE_GUARD` 升级为可恢复级故障，便于 CI 拦截。
5. **延迟析构中的故障**：钩子内故障按普通析构路径处理；若处于隔离拆除过程中，按 [`R04 §6.6`](./04_errors_and_effects.md) 规则处置。
6. **通道分界**：本路径不返回错误亦不拆除隔离单元，handle 通道失败面仍为 `HandleError`；`RUNTIME_BORROW_VIOLATION` 仅用于普通对象通道与 Arena 直访轨。
7. **推论**：析构钩子内经弱柄副本访问本对象时 `gen` 已递增，必得 `Invalid`；对象正在析构，绝不会二次销毁。

**延迟析构的语义边界**：析构点后移会导致外部资源（文件、连接等）释放延后至最后一个 guard 归还；`drop` 钩子的能力标签按主柄析构点计入推导集，归还点不重复计入（`DropEff`，[`R04 §5.4`](./04_errors_and_effects.md)）；在 `v0.4` 并发下延迟析构运行于归还 guard 的纤程上，钩子不应依赖 `FiberLocal`。

- **主动查询**：主柄与弱柄均提供 `h.is_borrowed(self) -> bool`。主柄返回 `table[idx].borrow != 0`；弱柄在句柄有效且 `borrow != 0` 时返回 `true`，为空或已失效（触发 C15 规范化）时返回 `false`。单线程域内 `if !owner.is_borrowed() { drop owner }` 无交错竞争。
- **即时回收安全性与 `gen` 饱和退役**：陈旧弱柄必先经表项校验，绝不直接触及对象内存；有活 guard 时表项转入 `Deferred`，不会在借用期释放对象。表项 `gen` 达到 `u32::MAX` 饱和后永久退役、永不复用（[`R06 §9.2`](./06_memory_model_and_axioms.md) `A11`），彻底消除回绕；表头元数据保留至域结束第 7 步（§2.2.1）。
- **`drop` 语句**：对弱柄 `w: handle T` 写 `drop w` 报 `E0221`（提示销毁对应主柄）；对主柄 `drop owner` 合法，立即执行本节析构协议。

#### 2.2.1 句柄表销毁期协议（`Destroying` 与 `Drained`）

域结束协议第 2 步（[`R13 §10`](./13_gc_and_managed_heap.md)）使句柄表进入 `Destroying` 状态：

1. **禁止新建**：进入 `Destroying` 后调用 `new handle` 触发致命级故障 **`HANDLE_POOL_DESTROYING`**（[`R04 §6`](./04_errors_and_effects.md)），确保工作集只减不增、扫描必然终止。
2. **升序工作集与防御跳过**：进入时全部占用表项（含 `Live` 与 `Deferred`）构成工作集，按**表项序号升序**逐项处理并检查当前 `borrow`：
   - `borrow == 0`：`gen++`（`Deferred` 表项已递增则不重复）→ 移出工作集 → 完整合成析构对象 → 释放对象、清空表项；
   - `borrow != 0`（按 §5.3 非树存储禁令，合法程序中不可达，保留为防御分支覆盖运行时缺陷或远期 FFI 路径）：`gen++` → 移出工作集，**不析构、不释放对象**，记录轻微级诊断事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`（句柄逻辑值 + 加锁点位）；跳过即定局，后续即使计数归零也不再补做析构。
3. **确定性顺序**：进入 `Destroying` 后 guard 归还仅递减计数、不再触发析构，所有析构统一由工作集升序推进。
4. **重入级联幂等**：钩子内级联触发另一 `handle(own)` 的合成析构时，若目标仍在工作集中则立即析构并移出工作集；若目标已在前序步骤处理（`gen` 已递增或表已 `Drained`）则静默忽略，确保每个表项至多析构一次。
5. **钩子内访问**：已处理表项 `get()` / `get_mut()` 得 `HandleError.Invalid`，未处理表项照常工作。
6. **两阶段 `Drained` 与续点**：工作集清空后表进入 `Drained`，此后全部句柄操作安全返回且不读已释放内存：`get()` / `get_mut()` 返回 `HandleError.Invalid`，弱柄 `==` 恒得 `true`（§1.2 第 8 条），`is_borrowed()` 返回 `false`，`.weak()` 只复制 `{ idx, gen }`。无跳过表项时，**表头保留至域结束第 7 步**方才释放；存在跳过表项时，表与被跳过对象保留至进程结束。处理过程按表项与当前对象字段两级续点推进，对接 [`R13 §10`](./13_gc_and_managed_heap.md) 三层续点（`A13`）。

**`gc ↔ handle(own)` 跨界强环的域结束兜底与泄漏边界**：当 `gc` 对象持有主柄 `handle(own) T` 且载荷 `T` 反向持有该 `gc` 对象强引用（`gc O → handle(own) T → T → gc O`）时，因整张句柄表整体作为复合根（[`R13 §3.2`](./13_gc_and_managed_heap.md) 第 5 类），域存续期内无论 `gc_policy` 为 `"cyclic"` 或 `"rc_only"`，后备追踪均视 `T` 为根而无法打断该环，环对象会持续占用内存直至域结束第 2.1 步句柄表进入 `Destroying` 析构 `T` 时被动解开（且因第 2.1 步已解开，`rc_only` Debug 第 5 步不会捕获该环）。因此编译期强引用类型图 $G_S$ 将 `handle(own) U` / `handle(own)? U` 纳入强拥有穿透边 $E_{\text{own}}$，在**全部 `gc_policy` 档位**均报 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（[`R13 §11.3`](./13_gc_and_managed_heap.md)、§5.3）。

### 2.3 `get()` / `get_mut()` 与 `HandleError`

```text
pub error HandleError {
    Invalid = "句柄无效（空句柄或已失效）"
    Borrowed = "句柄所指对象正被借用，与本次操作冲突"
}

h.get()     -> borrow Session ! HandleError        // 读借用：校验 + 读锁（计数 +1）
h.get_mut() -> borrow(mut) Session ! HandleError   // 写借用：校验 + 写锁（计数 := -1）
```

`get()` 与 `get_mut()` 对主柄 `handle(own) T` 和弱柄 `handle T` 签名完全相同（[`R17 §4`](./17_builtins_registry.md)）；主柄另有 `weak(self) -> handle T`（§1.4），二者均有 `is_borrowed(self) -> bool`（§2.2）：

- **校验与错误面**：空弱柄、`gen` 失配或 `type_id` 失配返回 `HandleError.Invalid`（`gen` 失配先对弱柄执行 C15 规范化）；借用冲突（读遇写者、写遇任意非零计数）返回 `HandleError.Borrowed`。主柄存活且域未封闭时，`owner.get()` / `owner.get_mut()` 不会返回 `Invalid`，但域结束第 4 步封闭后（[`R13 §10`](./13_gc_and_managed_heap.md)）及 `Destroying` 已处理表项仍返回 `Invalid`，故签名保留 `! HandleError`。
- **失败零副作用**：所有操作先校验、后改状态，失败时不修改计数、不产出 guard。
- **禁止自动脱壳**：句柄不参与接收者自动脱壳——对 `h` 直接写 `h.id` 或 `h.touch()` 报 `E0339`（提示先 `h.get()?` / `h.get_mut()?`）；模式匹配被测位置同样不自动脱壳，对 `handle(own) T` / `handle T` 直接匹配结构或变体模式报 `E0345_TYPE_MISMATCH`（提示先取 guard 再写 `*g` 匹配，[`R08 §2.3.1`](./08_ownership_and_borrowing.md)）。
- **只读接收者与容器多元素借用**：`get()` 与 `get_mut()` 接收者均为只读 `self`；`retView` 统一为 `—`，不产生 `Origin` 视图冻结边，因此 `entities[i].get_mut()?` 后紧接 `entities[j].get_mut()?` 不误报 `E0202`（`i == j` 且含写借用时运行期确定性返回 `HandleError.Borrowed`）。guard 指向句柄表项而非容器缓冲区，容器扩容或移除不会使其悬垂，提前销毁由 §2.2 `Deferred` 兜底；静态拦截范围由 §3.5 主柄位置锁界定。

### 2.4 双窗口互补不变式

对象生命周期被主柄析构点划分为严格不重叠的两个时间窗：

- **窗口 A（锁保护存活 guard）**：有主期内 `gen` 不变；活 guard 存在 ⟹ `borrow != 0` ⟹ 主柄析构转入 `Deferred`（§2.2 第 2 条），对象不释放。不存在“已释放与活 guard 并存”的第三态。
- **窗口 B（`gen` 与 `type_id` 拦截陈旧弱柄）**：对象回收后表项可跨类型复用；陈旧弱柄经 `gen` 与 `type_id` 校验必得 `HandleError.Invalid`，绝不可达新对象内存（`gen` 饱和的表项永久退役，§2.2）。

---

## 3. 读写借用锁、主柄位置锁与失败语义

### 3.1 锁规则与失败语义

1. **计数语义与溢出保护**：物理为 32 位字段——`0` 为无借用，正数为读者数（读共享），`-1`（全 1 编码 `u32::MAX`）为写者哨兵（写独占），最大读者数为 `u32::MAX - 1`。单线程普通增减，取 guard 与 guard 析构各一次（开销为**目标值（待实测）**：常数级且仅由显式使用运行期借用的代码承担）。取读借用时先判冲突（遇写者得 `Borrowed`），再判溢出——读者数已达 `u32::MAX - 1` 再递增触发可恢复级故障 **`BORROW_COUNT_OVERFLOW`**（[`R04 §6`](./04_errors_and_effects.md)），绝不回绕。规则覆盖 handle 通道与普通对象通道（§6.2）全部取计数点。
2. **handle 通道返回 `HandleError`**：`get()` / `get_mut()` 的一切无效句柄与借用冲突均返回 `HandleError`。仅有的非错误事件为：读者计数溢出（`BORROW_COUNT_OVERFLOW`，可恢复级故障）、域销毁期 `new handle`（`HANDLE_POOL_DESTROYING`，致命级故障），以及主柄析构/域销毁遇活 guard 时的轻微级诊断事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`（非失败）。因每项操作均先校验后改状态，错误被 `catch` 恢复后绝无半改状态或悬垂 guard。
3. **普通对象通道报可恢复级故障**：`rcheck` 仅产生读借用，读者之间不冲突；无法经签名返回错误的冲突（guard 存活期间被借根对象遭遇析构、`own` 移交或 `mut` 改写）在运行期触发可恢复级故障 **`RUNTIME_BORROW_VIOLATION`**（[`R04 §6`](./04_errors_and_effects.md)；词法可判情形在编译期以 `E0202` 拦截，§6.1）。
4. **域销毁期 `new handle`**：触发致命级故障 **`HANDLE_POOL_DESTROYING`**（§2.2.1）。

### 3.2 确定性与可追踪

- 诊断与错误信息**严禁依赖裸内存地址或非确定分配序**，一律使用源码逻辑点位与句柄逻辑值 `{ idx, gen }`。
- 句柄表分配与复用顺序确定（§2.1），单域内无调度交错，同一输入恒得同一结果，与 [`C01 §8.3`](../candidate/01_concurrency_and_fiber.md) `DeterministicSim` 兼容。
- **诊断事件**：调试构建中，每次句柄操作失败与每次普通对象通道故障均记录确定性诊断事件（源码位置、句柄逻辑值、相关 guard 加锁点位、最近关联的 `@safe` 申明），即使调用方吞掉 `HandleError` 亦可事后审计；发布构建可关闭事件记录。
- **无误报保证**：不撞锁、不用陈旧句柄的正确程序不会收到 `Borrowed` / `Invalid` 或故障（层间相干性，§6.1 第 5 条）。

### 3.3 定位：须申明的逃生机制

运行期借用是受控逃生通道而非常规首选：逃逸的句柄 guard 必须带 `@safe` 申明文字并纳入审计报告（§5.2）。handle 通道失败交由调用方经 `HandleError` 决定恢复策略；普通对象通道冲突以可恢复级故障确定性暴露缺陷。

### 3.4 诊断可裁剪性

两通道的运行期检查均**常开、不可裁剪**：handle 通道的检查决定可观察返回值，普通对象通道的检查是唯一 UAF 防线；`uncheck` 围栏不豁免运行期借用检查。

### 3.5 主柄位置锁（`A15` 层间相干性）

因主柄位置可静态命名，层间相干性（§6.1 第 5 条、[`R06 §9.4`](./06_memory_model_and_axioms.md) `A15`）对其生效；主柄位置锁沿用 [`R08 §4.3`](./08_ownership_and_borrowing.md) 窄化锁的路径规则：

1. **加锁点**：经主柄取 guard 并绑定时（`val g: borrow T = <路径>.get()?`，`get_mut()` 同），`g` 持有该路径的位置锁直至 `g` 死亡（`borrow T` 非视图，不走 `Origin` 追踪，此为独立规则）。
2. **路径定义**：局部绑定、形参及其字段路径，不经动态下标、不经解引用；判定范围为**同一函数**，与块嵌套深度无关。
3. **静态拦截**：锁存活期间，对该路径或其**持有前缀**执行 `drop`、`own` 移交或覆写，编译期报 **`E0202_VIEW_INVALIDATION`**。
4. **作用域出口与外层槽**：`g` 声明在主柄之后时按 LIFO 次序先析构，无冲突；向声明在主柄之前、寿命长于主柄的外层承载槽赋入该主柄的 guard 时报 `E0202`（条件赋值按“可能持有”保守处理）。
5. **局部主柄 guard 经块尾或 `return` 逃出**：同函数内词法可判的局部主柄 `o: handle(own) T`（或窄化后的局部 `handle(own)? T`）所派生的 guard（含同块可判的 `o.weak().get()?` 链式形态），经词法块尾表达式或 `return` 逃出 `o` 所在词法作用域、导致 `o` 在出口先析构的，静态报 **`E0202`**；形参、容器动态元素、结构体字段或 `heap` 间接持有的主柄由 §2.2 `Deferred` 协议兜底。
6. **不拦截范围（走 §2.2 `Deferred`）**：动态下标与容器方法（`v[i].get()?` 不加锁，故 `v.push` / `v[j].get_mut()` / `v.clear()` 不报静态错）；`mut` 传递（`reset(mut s)` / `self.touch()`，与 `rcheck` 普通对象通道不同——guard 指向句柄表项不随缓冲区搬移悬垂）；未绑定的临时 guard、经弱柄所取 guard、`@safe` 逃逸或跨函数返回/移交的 guard。

正例（动态下标不加锁，冲突走 §2.2 `Deferred`）：

```jenny
struct T { v: i64 }

fn dynamic_index_ok(mut v: Vec<handle(own) T>, i: isize) -> i64 ! HandleError {
    val k: borrow T = v[i].get()?
    v.clear()                            // 合法：动态下标不加锁，撞 guard 时走 §2.2 Deferred
    return k.v
}
```

反例 1（覆写被锁路径，报 `E0202`）：

```jenny expect=E0202
struct T { v: i64 }
struct Holder { owner: handle(own) T }

impl Holder {
    fn overwrite_locked(mut self) -> i64 ! HandleError {
        val g: borrow T = self.owner.get()?
        self.owner = new handle T { v: 1 }   // E0202：覆写被锁路径
        return g.v
    }
}
```

反例 2（移走持有前缀，报 `E0202`）：

```jenny expect=E0202
struct T { v: i64 }
struct Pair { owner: handle(own) T }
fn consume(own p: Pair) -> void {}

fn move_locked_prefix(own pair: Pair) -> i64 ! HandleError {
    val h: borrow T = pair.owner.get()?
    consume(own pair)                        // E0202：移走持有前缀
    return h.v
}
```

反例 3（局部主柄的 guard 经 `return` 逃出，报 `E0202`）：

```jenny expect=E0202
struct T { v: i64 }

fn escape() -> borrow T ! HandleError {
    val o: handle(own) T = new handle T { v: 1 }
    return o.get()?                          // E0202：局部主柄的 guard 经 return 逃出，o 先析构
}
```

---

## 4. `borrow T` / `borrow(mut) T`：运行期借用的首等值

### 4.1 类型谓词、成员投射与解引用

- **`UniqueMove`、`!Copy`、`!Send`**：guard 拷贝报 `E0211`（[`R08 §3.1`](./08_ownership_and_borrowing.md)）；`own g` 易主由 σ 状态机常规跟踪。运行期借用的核心抽象是将“目标 `T` 的借用区间不确定性”转化为“首等值 guard 的所有权确定性”。
- **写权限随 guard 绑定权限**：经 `borrow(mut) T` 写入 `T` 要求对 guard 本身持有 `mut` 或 `own` 权限——`mut g: borrow(mut) T` 与 `own g: borrow(mut) T` 形参可写，局部绑定沿用 [`R08`](./08_ownership_and_borrowing.md) 的 `val` / `var` 规则（与 `heap T` 同口径）；默认只读借入的 `g: borrow(mut) T` 形参仅可读 `T`。
- **只读 guard 禁止 `mut` 形参授权**：`borrow T` 不可经 `mut` 授权写入，声明形参 `mut g: borrow T` 报 **`E0106`**；`borrow T` 形参只允许默认只读借入或 `own` 易主。
- **句柄不自动脱壳，guard 透明投射成员**：
  - `handle(own) T` 与 `handle T` 不参与 [`R08 §2.5`](./08_ownership_and_borrowing.md) 接收者自动脱壳，直接写 `h.id` 或 `h.m()` 报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**；
  - `borrow T` 透明支持 `T` 的字段读取与 `self` 方法调用（调 `mut self` 方法报 `E0106`）；`borrow(mut) T` 在绑定具 `mut` / `own` 权限时透明支持字段读写及 `self` / `mut self` 方法调用；
  - **临时链式调用**：`h.get_mut()?.m(...)`（含后置字段路径 `h.get_mut()?.f.m(...)`）产出语句/调用作用域的可写 `borrow(mut) T` 临时卫兵，允许调用 `mut self` 方法并在语句出口析构解锁（不加静态主柄位置锁，销毁冲突走 §2.2 `Deferred`）；经 `h.get()?.m(...)` 调 `mut self` 或后置路径穿过只读 guard / 复合视图字段均报 `E0106`；非白名单 `PlaceCall` 左值前缀（如句柄上的 `weak` / `is_borrowed` 或非句柄非 Arena 接收者的 `.name()?`）统一报 `E0348_TYPE_NOT_PROVABLE`（[`R08 §3.5`](./08_ownership_and_borrowing.md)）；
  - 经两种 guard 调用 **`own self` 消费方法一律报 `E0211`**（guard 不拥有表内对象，[`R08 §2.5`](./08_ownership_and_borrowing.md)）。
- **整值位置显式 `*g`**：`*g` 指代 guard 覆盖位置上的 `T`（[`R08 §2.3.1`](./08_ownership_and_borrowing.md)）：`foo(*g)` 只读借出（派生视图源为局部卫兵，内联 `*(h.get()?)` 源为语句级临时，存入局部绑定或返回报 `E0207`）；`mut *g` 与 `*g = rhs` 要求 `borrow(mut) T` 且 guard 具 `mut` / `own` 权限（`*g = rhs` 对表项槽原位先写后析构，写完归还卫兵；`*h.get_mut()? = rhs` 的临时卫兵保活至新值写入后、旧值析构前释放）；只读 `borrow T` 写入报 `E0106`，`own *g` 报 **`E0211`**。模式匹配 guard 内层结构或变体（含嵌套于 `some(...)` / 变体载荷内）必须显式写 `*g`，否则报 `E0345`。对 guard 直接使用 `==` / `<` 报 `E0339`，内容比较写 `*g == *h`。
- **禁止可空 guard**：`borrow? T`、`borrow(mut)? T`（含分组 `(borrow T)?`、`(borrow(mut) T)?` 与类型别名展开）源码写出报 **`E0304`**，泛型实参代入后出现报 **`E0305`**（[`R02 §8`](./02_type_system.md)）；禁止显式 `Option<...>`（`E0107`）。需在栈帧局部条件持锁时，可自定义 `TreeOnly` 枚举承载。
- **统一 guard 族**：`h.get()` / `h.get_mut()` 与 `rcheck` 围栏返回同一 guard 类型族（`rcheck` 仅产 `borrow T`），共享同一计数与解锁原语。

### 4.2 σ 自动机零扩展与全出口解锁

guard 是常规 `UniqueMove ∧ NeedsDrop` 绑定，σ 五态（`Alive` / `Borrowed` / `MutBorrowed` / `FrozenByView` / `Moved`）完全够用、**零扩展**；解锁挂接在合成析构上，沿用 [`R08 §3.2`](./08_ownership_and_borrowing.md) LIFO 级联析构通道。

**全出口解锁完备性**：`return`、`?` 提前传播、`??`、`break` / `continue` / `raise` 与分支汇合的全部词法块出口均按 LIFO 级联析构解锁，恰好一次：

```jenny
struct Session { user_id: i64, quota: i64 }
struct Quota { limit: i64 }
error DbError { Fail }
fn load_quota(g: borrow Session) -> Quota ! DbError { return Quota { limit: g.quota } }

fn all_exits(h: handle Session, flag: bool) -> i64 ! DbError {
    val g: borrow Session = h.get() catch e { return 0 }   // 出口 1：失败就地返回，g 未诞生
    if flag {
        return g.user_id                                   // 出口 2：return —— LIFO 析构 g → 解锁
    }
    val q: Quota = load_quota(g)?                          // 出口 3：? 传播 —— 词法块出口同样触发级联析构
    val g2: borrow Session = own g                         // own 易主：σ(g) := Moved，解锁义务随 g2
    return g2.quota + q.limit                              // 出口 4：g2 析构 → 解锁（恰好一次）
}
```

- **`drop g` 提前解锁**：`drop g` 提前执行出口动作（读计数 −1 或写锁复位），随后 $\sigma(g) = \text{Moved}$，块出口不再重复解锁。
- **围栏 guard 存活期内对清单根对象的冲突操作**：`rcheck` 产出的 guard 存活期间，同函数内对其根对象（或持有前缀、内部，锁粒度为根对象，§6.1 第 4 条）执行 `own` 移交、`drop`、整体/内部覆写或 `mut` 出借（含 `mut self` 方法如 `v.clear()`、`v.push(...)`）静态报 `E0202`（与主柄位置锁不拦 `mut` 不同，普通对象的 `mut` 可能搬移缓冲区使 guard 悬垂）；guard 死亡后解除，只读访问不受影响。
- **无双解与故障路径**：`own g` 移交净零（[`R08 §2.2`](./08_ownership_and_borrowing.md)），分支汇合按 φ-join（[`R08 §3.1`](./08_ownership_and_borrowing.md)）统一为 `Moved`。故障路径在开发配置下终止进程，在生产隔离拆除下按 LIFO 析构 guard 照常解锁（[`C01 §11.3`](../candidate/01_concurrency_and_fiber.md)）。
- **锁区间确定性**：解锁点恒等于 guard 析构点，由 σ 跟踪与 LIFO 织入静态确定；逃逸只改变区间长度（容器/宿主/闭包环境/续体帧析构即解锁），不改变确定性。

### 4.3 物理布局与计数访问路径

- **物理布局不进规范**：规范仅承诺 guard 析构恰好解锁一次、出口确定（§4.2），具体物理布局属实现期选择（[`runtime/03`](../runtime/03_arena_and_handle_rt.md)）；guard 为 `UniqueMove`，不得进入错误载荷（[`R04 §2.3`](./04_errors_and_effects.md)）。诊断构建可在 guard 中附加 `gen` 快照做自校验。
- **计数访问路径静态可知**：guard 经 `idx` 寻址句柄表项（Handle 通道）或编译期槽位/堆对象侧载体（普通对象通道，§6.2），其计数目标在类型层面静态可检索（无全民税）。

---

## 5. 显式声明制：`rcheck`、`@safe` 逃逸协议与 `TreeOnly`

### 5.1 两种声明形态与“存储类别即声明”

1. **类型即声明**：`h.get()` / `h.get_mut()` 返回 `borrow T` / `borrow(mut) T`，guard 类型本身在源码中显式可见，可被静态分析与审计报告检索。
2. **普通对象显式围栏 `rcheck(x, ...) { ... }`**：括号内列出被借的根对象清单：
   - `rcheck` 为**上下文关键字**（仅在语句开头且紧跟 `(` 时生效，[`R14 附录 A`](./14_grammar_reference.md) `RcheckStmt`），与 `uncheck(seq1, ..., seqN)`（[`R04 §5.3`](./04_errors_and_effects.md)）反向对偶；
   - **取 guard 的允许路径**：仅对清单内对象的**下标与字段访问路径**（`v[i]`、`v.f`、`v.f[i].g`），在围栏内进入显式标注为 `borrow T` 的绑定位置时产生运行期读借用；清单对象上的只读方法调用不自动包装为 guard，传入 `borrow T` 位置按普通类型不匹配报 `E0345`；
   - **仅允许读借用**：`rcheck` 内不产生 `borrow(mut) T`，标注为 `borrow(mut) T` 报 **`E0326`**（普通对象修改走静态 `mut`，可变图修改走 `handle` 的 `get_mut()`）。

```jenny
struct Session { user_id: i64 }
fn print(x: i64) -> void {}

fn coherence(v: Vec<Session>, i: i64) -> void {
    rcheck(v) {                              // 显式对象清单 = 被借对象集合
        val g: borrow Session = v[i]         // 动态下标：静态知识缺席，运行期借用启用
        print(g.user_id)
    }                                        // 围栏出口：guard 级联析构 → 解锁
}
```

3. **存储类别即声明**：静态类别（栈、异步帧、原生堆）上编译器绝不隐式生成运行期借用，需要时必须以 `rcheck` 或 `borrow T` 显式开启；共享类别（托管堆、Arena）的运行期见证属于该存储类别的定义语义，写出 `gc T` / `arena T` 即声明；句柄见证始终显式。调试构建的审计报告完整列出全部隐式守卫点位、显式 guard 与 `@safe` 申明。

### 5.2 逃逸告警 `W0201` 与 `@safe` 强制申明协议

- **句柄 guard 逃逸默认告警 `W0201_GUARD_ESCAPE`**：句柄 guard 被 `return`、存入堆或更长寿的树形结构（非树存储直接由 §5.3 拒绝）、被闭包捕获或跨 `.await` 存活于续体帧时，默认发警告 **`W0201_GUARD_ESCAPE`**。
- **`rcheck` guard 禁止逃逸出围栏块（`E0227`）**：`rcheck` 产出的普通对象 guard（及包含它的结构体、元组、枚举、数组或捕获它的闭包）被 `return`、存入围栏外位置、经 `own` 实参交给任何被调函数（自由函数、方法或内建容器方法；只读借用传参除外）或被围栏外存活闭包捕获，静态报 **`E0227_RCHECK_GUARD_ESCAPES_FENCE`**，`@safe` 不可豁免（普通对象计数槽位于当前函数栈帧，逃出围栏后外部无法观测）；需跨函数或入容器长期持有时改用 `handle T`。
- **`@safe("非空理由")` 消警与审计协议**（[`R16 §2`](./16_attributes_registry.md)、[`R14 附录 A`](./14_grammar_reference.md) `AnnotatedStmt`）：申明文字为必填非空字符串，空标注 `@safe` 或空串 `@safe("")` 报 `E0112`；可消除警告为封闭集合（`W0201` / `W0306`），覆盖范围内既未放行 `E0329` 也未消除上述警告时报 `W0307_UNUSED_SAFE_ATTR`。支持函数级（`.jn` 有体 `FnDecl`）与语句级（仅覆盖紧跟的一条简单语句，不进入嵌套闭包体，禁止附着 `if` / `match` / `while` / `for` / `guard` 与块尾表达式，违者报 `E0112`）。全部 guard 点位、逃逸点位与关联 `@safe` 申明文字写入审计报告与故障诊断事件（§3.2）。

正例（带必填非空申明文字消除 `W0201`）：

```jenny
struct Session { id: i64 }

@safe("guard 寿命受 session 表约束：连接关闭时先归还全部 guard 再析构主柄")
fn checkout_ok(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?                                // 标注带必填申明文字 → 消警
}
```

反例（空 `@safe` 缺少必填申明文字，报 `E0112`，且 `W0201` 不被消除）：

```jenny expect=E0112,W0201
struct Session { id: i64 }

@safe                                            // ❌ 空标注：缺少必填申明文字，报 E0112，且 W0201 不被消除
fn checkout_bad(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?
}
```

### 5.3 非树存储禁令：`TreeOnly`（`E0335`）

**谓词 $\text{TreeOnly}(T)$**（值必须驻留在树形存储中），按结构归纳定义：

- `borrow T`、`borrow(mut) T` 与冷 `Fiber<T ! E>`（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）为真；
- **`handle(own) T` 与 `handle T` 为假**：因此句柄载荷与 `gc` 对象可持有 `handle(own) Child`，外层析构时级联析构主柄，GC 追踪因整张句柄表为复合根（[`R13 §3.2`](./13_gc_and_managed_heap.md) 第 5 类）而覆盖完整；
- `struct`、`enum`、元组、定长数组、`T?` 按成员归纳；一切带类型实参的类型（如 `heap U`、`Vec<U>`、`SlotBuf<U>`、`HashMap<K, V>`、`LocalChannel<U>`、`CompletionFuture<U, E>`、`CompletionSender<U, E>`）按类型实参归纳；
- 泛型在定义处推迟，实例化后检查（[`R03 §4.1`](./03_traits_and_generics.md)）。

**擦除点拒绝**：从 $\text{TreeOnly}$ 为真的具体类型构造 `heap dyn` / `gc dyn`，或以 `own` / `copy` 捕获 `TreeOnly` 值构造 `heap fn` / `gc fn`，在擦除点报 `E0335`。由此四种擦除类型的 $\text{TreeOnly}$ 恒为假（[`R03 §4.2`](./03_traits_and_generics.md)）。

**非树宿主禁令**：以下受限宿主位置（[`R06 §9.3`](./06_memory_model_and_axioms.md) `A12`）的完整类型必须满足 $\neg\text{TreeOnly}$，违者报 **`E0335_TREE_ONLY_IN_NON_TREE_STORAGE`**，`@safe` 不可豁免：

- 句柄载荷（`handle T` / `handle(own) T` 及可空形态、含 `new handle T`），按类型位置（字段、形参、返回、局部、类型实参、别名展开与构造点）及泛型实例化统一检查；
- `gc` 对象类型（`gc T` / `gc(weak) T` 及可空形态、含 `new gc T`），同上按类型位置与泛型实例化统一检查；
- 以下并发宿主随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效：`shared` 载荷（亦被 `Send` 排除）、`@tls static`、`LocalChannel<T>`、`CompletionFuture<T, E>`、`CompletionSender<T, E>`。

全局 `static` 与 Arena 对象本已分别由 `E0704` 与 `E0327` 排除；`FiberLocal` 在域结束第 1 步随纤程析构（早于句柄表），不在禁令中。

**仍然允许的树形存储**：函数返回值、帧内局部、帧拥有的独占 `heap` 树、栈闭包捕获与帧内跨 `.await`；需长期持有时存弱柄 `handle T` 本身，使用时再 `get()`。由此保证合法程序进入域结束第 2 步时句柄表项借用计数必为 0，截断 `gc ↔ borrow` 跨存储借用环；而 `gc O → handle(own) T → T → gc O` 跨界强环在全部 `gc_policy` 档位均由编译期报 `W0308_GC_POTENTIAL_STRONG_CYCLE` 预警（§2.2.1、[`R13 §11.3`](./13_gc_and_managed_heap.md)）。

---

## 6. 健全性五条件、计数三通道、线程规则与 L2 性能目标

### 6.1 健全性五条件与编译期 / 运行期边界

缺一即破坏内存安全的五条健全性公理：

1. **失败不留半改状态**：handle 通道每个操作先校验、后改状态，失败返回 `HandleError`；普通对象通道无法经签名返回错误的冲突触发可恢复级故障 `RUNTIME_BORROW_VIOLATION`（§3.1）。
2. **读写分离**：读共享、写独占；冲突在 handle 通道返 `HandleError.Borrowed`，在普通对象通道触发可恢复级故障。
3. **计数位置编译期可知**：只有被运行期借用过的绑定或类型承担计数成本，无全民税（§6.2）。
4. **锁粒度为根对象**：借字段锁整对象；锁定期禁止销毁、禁止 `own` 移动（避免 guard 指针悬垂）、禁止 `mut` 改写。
5. **层间相干性（`A15`）**：静态知识存在处不允许 fallback——对处于静态 `Frozen` / `MutBorrowed` 的对象申请冲突运行期借用仍为编译错误；运行期借用仅在静态知识缺席处启用（动态下标、擦除载荷、词法外逃逸），该条件同时保证零误报。

**编译错误与运行期检查边界**：guard 存活期内词法可判的冲突（同函数内对同源绑定 `own` / `mut` / `drop`）一律编译期报 `E0202`；仅别名不确定或逃出词法可判范围的冲突归运行期：

- **弱柄**：无词法根（访问全经 guard），冲突全归运行期返回 `HandleError`；
- **主柄**：位置可静态命名，词法可判的 `drop` / `own` / 覆写及局部主柄 guard 逃出报 `E0202`（§3.5），其余走 §2.2 `Deferred`；
- **普通对象通道（`rcheck`）**：同函数词法可判冲突报 `E0202`（含 `mut`，§4.2），别名不确定情形由运行期检查报 `RUNTIME_BORROW_VIOLATION`。

### 6.2 计数位置三通道

| 通道 | 计数载体 | 适用说明 |
| :--- | :--- | :--- |
| **栈绑定** | **编译期槽位** | 函数内部分配隐式计数槽，无跨模块可见性 |
| **Handle 对象** | **句柄表项** | `borrow` 字段（§2.1），随首次 `new handle` 按需创建 |
| **堆对象侧（`heap T`）** | **(a) 域级侧表**或 **(b) 类型级头部计数字**（二者并列合标） | (a) 地址键稀疏侧表（计数归零即删，不改对象布局，支持分离编译）；(b) 仅限整程序构建。源码层**不要求任何类型标记**；`gc` 对象的访问登记（[`R13 §8.5`](./13_gc_and_managed_heap.md)）复用 (a) 并以对象头标志位作快路径 |

- **并发载体（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）**：`WorkStealing` worker 各自持有独立运行期借用侧表（因 guard `¬Send` 不跨 `.await`，单任务内借用结束即清空）；`WorkStealing` 与跨线程只读共享对象固定采用 (a) 侧表而不得用非原子头部计数字 (b)。
- **冲突操作的运行期检查与跨模块推导**：普通对象通道中别名不确定时，根对象的销毁、`own` 移交与 `mut` 改写在运行期检查计数，非零即报 `RUNTIME_BORROW_VIOLATION`。各模块编译产物将本模块执行运行期借用的类型记录为推导诊断事实（[`R04 §5.1`](./04_errors_and_effects.md)），链接期汇总为按类型的链接期标志——集合外类型的相关检查在链接期整段消除，无全民税。

### 6.3 线程规则：`!Send` 与跨线程出路

1. **无条件 `¬Send ∧ ¬Sync`**：`handle(own) T`、`handle T` 与 `borrow T` / `borrow(mut) T` 均判定为 `¬Send ∧ ¬Sync` 且 `DomainBound`（[`R06 §6.1`](./06_memory_model_and_axioms.md)）；借用计数非原子且索引绑定私有堆域，跨线程发送即跨域 UAF；放入 `ThreadLocal<T>` 报 `E0713`（[`R06 §6.3`](./06_memory_model_and_axioms.md)）。
2. **静态拦截**：全局 `static` 持有句柄报 `E0704`（[`R06 §6.2`](./06_memory_model_and_axioms.md)）；`v0.4` 并发下 `spawn_parallel` 跨线程投递同样报 `E0704`。
3. **并发迁移与投递（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）**：`StrandSerial` 迁移时句柄表随堆域整体迁移，挂起帧内的句柄与 guard 持续有效；`WorkStealing` 任务无堆域，`new handle` 产生的推导诊断事实 `AllocHandle` 在 `spawn_parallel` 投递入口被静态拦截（与 `AllocGC` 同理）。
4. **跨线程共享的唯一合法出路**：使用 `shared(mode) T`（[`C01 §6`](../candidate/01_concurrency_and_fiber.md)）。

反例 1（跨线程借用 guard，`E0704`；*随 `v0.4` 并发与纤程生效，当前受 `E0109` 门禁*）：

```jenny skip=m6
// ❌ 反例 1：跨线程借用 guard（E0704）
async fn leak(h: handle Session) -> void ! AnyError {
    val g: borrow Session = h.get()?
    fiber.scope(fn[g](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[g]() -> void ! AnyError { print(g.user_id) })?   // 拒：只读借用捕获要求 Sync，borrow Session 为 ¬Sync
    }).await?
    return
}
```

反例 2（全局 `static` 持有 Handle，报 `E0704`）：

```jenny expect=E0704
struct Session { id: i64 }

// ❌ 反例 2：全局 static 持有 Handle（E0704 static 分流）
static SESSION: handle Session = null   // 拒：域绑定类型禁止置入全局 static
```

### 6.4 L2 性能目标（目标值，待实测）

- **借用计数开销**：单线程普通增减，`get` 点与 guard 析构点各一次——**目标值（待实测）**：常数级开销，仅由显式 opt-in 的运行期借用承担，不影响其他类型的零成本承诺。
- **`gen` 校验与失效**：主柄析构失效步骤与 `get` 校验均为 $O(1)$、零扫描——**目标值（待实测）**。
- **计数位宽与溢出边界**：`gen` 与读者计数均为 32 位；`gen` 饱和的表项永久退役、永不回绕（§2.2）；读者计数达 `u32::MAX - 1` 再递增报 `BORROW_COUNT_OVERFLOW`（§3.1 第 1 条）。
- **句柄表间接访问**：`get()` 较就地存放多一次指针追随，每次 `new handle` 对应一次对象分配——**目标值（待实测）**。
