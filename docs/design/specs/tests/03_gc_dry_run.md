# vNext 03《GC 与托管堆》纸面推演（dry-run）报告

> **推演对象**：[`../specs/03_gc_and_managed_heap.md`](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)（Jenny-Immix vNext：非移动 mark-sweep + 全 8B 裸指针 + 影子帧根枚举 + 对象头 `root_rc` + 按需侧表代际弱引用，640 行）。
> **接口文本**：MVP [`../../mvp/specs/core/01_types.md`](../../archive/v0.2-working-specs/specs/core/01_types.md)、[`../../mvp/specs/core/02_ownership_and_borrowing.md`](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`../../mvp/specs/core/03_views_and_origin.md`](../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`../../mvp/specs/core/04_errors_and_effects.md`](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（2026-10-22 F 批次修订后版本）；[`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md) §5（vNext 衔接评估）；[`../../../plan/backlog/gc_redesign_validation_plan.md`](../../../plan/backlog/gc_redesign_validation_plan.md)（语义骨架与五场景清单）；[`../specs/01_traits_and_generics.md`](../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（`GcTrace` 特征、`JnTypeDict`、容器特征分流伪码）。
> **日期**：2026-10-22。**方法**：通读推演对象与接口卷后，按验证计划 §4 五场景（含修复方案 I2 要求的场景 5 parent 链扩展）构造具体 Jenny 代码做纸面执行，逐条走规范规则，验证能否得出确定结论；F 批次衔接（F1/F2/F8/I2/I3）与 `^T ∈ SharedValue` 织入点完备性、四类复合根宿主枚举单独逐项复核。**纪律**：本文件只记录不修复，不改任何规范/计划/代码。
> **场景清单依据**：推演对象 §10（五场景 dry-run 验证锚点）+ 修复方案 §5（I2 场景 5 扩展覆盖 parent 链、I3 SlotBuf 入 §7 规则 5）。

---

## 0. 结论

**不通过（按阶段 1 准出标准「0 个 🔴」）；条件修复后可达准出。** 发现计数：**🔴 1 / 🟠 2 / 🟡 6**。

骨架本身在「`^T` 直接元素」路径上全部闭环：五场景（双向树 + weak 回指、Fiber 取消、跨堆环、`^dyn` 异构容器、错误载荷 `^T` + parent 链扩展）均能逐条推出确定结论，无内存安全破坏、无语义矛盾；F 批次衔接的六个指定复核点（F1 ⊇ E0208、覆写三步 ≡ 写屏障次序、F2 retain 分流、F8 死槽时机、I2 parent 链、I3 SlotBuf）机制层面均成立。

唯一的 🔴 出在「**`GcTrace` 复合值**」（含 `^T` 字段的 struct / 带 `^T` 载荷的 `AnyError` 等**非 `^T` 元素**）路径：本卷 §4.2 的写屏障、触发点全集、移除族协议全部以「槽位值即 `^T` 指针」为模型，而 `SharedValue` 复合值可浅拷贝、可整体 `push` 入多个容器——其内部 `^T` 边进入第二、第三个堆槽位时**没有任何条款触发 `promote`**，`HEAP_UNIQUE` 单父不变式在复合值路径上不可判定，单父树无环性定理（§4.3）的前提（「第二次强写入必升 `HEAP_SHARED`」）被架空，级联释放可当场误释放仍被另一容器引用的对象（UAF），或按另一实现选择变成 `root_rc` 下溢回绕（泄漏）。修复方向明确（写屏障泛化为复合值递归 promote），不撼动骨架，但规范文本当前给不出确定结论，按准出标准计 1 个 🔴。

---

## 1. 核验通过项（确认闭环，勿误报）

以下机制按条文走完整场景后确认闭环。

| # | 机制 | 条款 | 推演结论 |
| :---: | :--- | :--- | :--- |
| K1 | 双向树 + `weak ^T` 整树释放 | §4.2/§4.3/§5.4 | 见场景 1：`root`（`HEAP_NONE`，`root_rc→0`）当场级联释放 → `child`（`HEAP_UNIQUE`，`root_rc==0`）随父级联；`HAS_WEAK` 对象销毁即弱表项 `gen++`+`obj_ptr=NULL`，`upgrade()` O(1) ABA 失配返回 `null`。0 字节留给 GC，闭环 |
| K2 | 单父树级联无环性定理前提自洽 | §4.3 定理 | 纯两节点环 `{a↔b}`（各 1 条入边）确实存在且保持 `HEAP_UNIQUE`，但它**没有任何外部触发点**：`root_release` 只对 `HEAP_NONE` 级联（§4.3）；写屏障第 3 步 / 移除族的 `try_reclaim` 要求对象曾被写入某槽位，那次写入本身就是一次 promote——环中节点接收外部槽位写入即第 2 次强写入 → 升 `SHARED` → 级联不进入。故「级联可达子图必为无环树」在 **promote 全覆盖前提下**成立（该前提的破口即发现 F-1） |
| K3 | F1 ⊇ E0208 | core/02 §3.3 vs §9 第 5 条 | `own gc_obj.buf`（`buf: *B`）：结构性活位置 + `UniqueMove` 字段 + 宿主存活 → `E0214`；豁免 (a)「`drop` 体内 `own self.f`」正好承接 `finalize_fn` 级联释放。F1 完整覆盖 E0208，且 core/02 §3.3 已写明「本禁令只约束 `UniqueMove` 位置」为 `^T` 字段（`SharedValue`，读取 = retain 拷贝）预留，衔接无缝 |
| K4 | 字段覆写三步 ≡ 写屏障次序铁律 | core/02 §3.1.7（F1）vs §4.2 | `p.child = rhs`（`p: ^T`）：MVP 三步为 ① 求值 `rhs`（`SharedValue` 临时绑定 retain，`root_rc≥1`）② 析构旧值 ③ 写入；写屏障为 1. promote 新值 → 2. 写入 → 3. 旧值 `try_reclaim`。临时绑定活过整个语句（语句级临时量通则），故 promote 恒先于源绑定 release——次序铁律（R1-§3）在两层语义上同构成立。自赋值 `p.child = p.child` 由写屏障第 0 步同址短路 + 临时量 retain/release 净零双重保证 |
| K5 | F2 `SharedValue` 下标 retain 分流 | core/01 §2（F2）vs §8.4 | `Vec<^Node>` 的 `v[i]` / `get(i)` → `SharedValue` 分支 → retain 拷贝（新词法根，影子槽 + `root_rc++`），与 §8.4 脱糖注释「提取即建立词法根」逐字一致；`pop()?` 提取同理（§4.2 移除族第 2 条）。闭环 |
| K6 | F8 死槽时机 = 移交点（影子帧正确性前提） | core/02 §2.2（F8/I1）vs §2.2.6/§3.1.1 | 下界「不得早于词法末次使用」（§2.2.6 引用）与上界「不晚于其后第一个分配安全点」（core/02 §2.2 F8-a）合读构成闭合窗口：`f(own x)` 移交即末次使用，调用发生前置 NULL，则 `f` 内部分配安全点触发 GC 时调用方槽位已 NULL——F8(c) 的「追踪已释放指针 = 崩溃」失败模式封死。两文合读无矛盾（引用方向问题见发现 F-8） |
| K7 | I2 parent 链 `GcTrace=true` 与场景 5 扩展 | core/04 §2.4.6 vs §7 parent 段 | 见场景 5B：catch 持有的含 parent 错误值按复合根登记，`trace_fn` 穿透 `*ErrorNode`（原生节点走规则 2 显式工作栈）直至链尾；`drop_payload_fn` 沿链迭代析构与追踪路径同构。链为独占树（`parent: own err` 移动构造，无浅拷贝通道），不触发发现 F-1 的复合值拷贝破口。闭环 |
| K8 | 异步帧搬移窗口无 GC（裁定项 #8 可判成立） | §3.3.2 vs §6.1 | 窗口 ①–③ 内要发生 GC 只能经 `jn_immix_collect()`，而收集仅在**当前域分配安全点**同步触发（§6.1）；搬移代码为运行时内部纯内存操作（`unlink`/`memcpy`/`link` 均为链表与内存操作，不分配托管对象；帧存储为原生堆，`AllocNative` 不触发收集）。由卷内已有公理演绎即得「窗口内无 GC」，非新增假设——裁定项 #8 可直接判「成立」，无需对抗场景兜底 |
| K9 | E0215 重写与 core/02 §4.4 / core/03 §3.2 一致 | §8.3 | core/03 §3.2 冻结完备性论证恰分两类的栈值/`*T`（唯一所有者，按名冻结完备）与 `String`（不可变 + RC 豁免）；`^T` 是**可变** `SharedValue`（`val b = a` 自由别名，`b.items.push` 绕过名冻结触发 `realloc` 悬垂），正好落在论证覆盖不了的第三类——保留条款的重新论证与原公理严丝合缝，且该悬垂与 GC 移动无关，移动条款删除有据。`E0215` 多别名变体在 next/01 §2.1（`^v` 禁擦除为栈借用 `dyn Trait`）同源一致 |
| K10 | `^dyn` 追踪无需 vtable 扩展 | §1.1/§6.3 vs next/01 §2.2 | `^dyn` 元素追踪：`visit(&slot)` 标记 `data_ptr` 对象后主循环查 `g_jn_gc_type_table[hdr->type_idx].trace_fn`——具体类型描述符从**对象头**取，不经过 vtable，next/01 §2.2 的 VTable 头无需为此加槽。`is` 向下转型绑定 = 借用绑定（next/01 §2.3，锚定 core/02 §4.6），不动 `root_rc`，宿主 `elem` 锁定。闭环 |
| K11 | 借用形参豁免（裁定项 #6）与正确性无关 | §3.1.5 vs §1.2 | 默认借用形参安全性由调用方根覆盖：core/02 §2.1 保证调用后实参 100% 继续有效、`Borrowed` 期间调用方不得 `own`/`mut`，故调用方影子槽覆盖整个调用期；被调方豁免登记只影响根枚举工作量。裁定项 #6 可判「允许豁免，任选」 |
| K12 | 弱引用三操作与状态机隔离 | §5.2 vs §4.2 | `.weak()` 仅置 `HAS_WEAK`，明确列入「保持 `HEAP_NONE`」触发点（§4.2），不动 `root_rc`——双向树回指边免入图成立；`upgrade()` 产物即新词法根（retain + 影子槽）；`weak ^T` 为 8B `TrivialCopy`，`Vec<weak ^T>` 满足 `¬GcTrace` 零复合根登记（§3.2 注）。闭环 |
| K13 | 四类复合根宿主枚举完备（含 catch 错误值可归入） | §3.2 | 逐一排查潜在第五类宿主：全局 `static` 限常量或 `Shared<T,Mode>`（`E0704`），`GcTrace` 全局 static 不存在；catch 持有的 `GcTrace` 错误值是 catch 引入的栈局部复合绑定，可归入第 1 类（「声明时」= catch 入口）；冒泡途中的错误值由 §7 词法根通道覆盖；`@tls static` 第 4 类、异步帧第 2 类、Arena 第 3 类。无漏网宿主类别（明文表述问题见发现 F-4） |

另：附录 B 的 14 项 `【待 dry-run 裁定】` 中，#5（借用形参豁免，见 K11）、#8（搬移窗口无 GC，见 K8）本次推演可直接给出裁定结论；#1/#2/#3/#4/#7/#9/#10/#11 属物理布局与性能取舍，留阶段 2 原型实测；#12（Tier-2 scratch 织入）MVP 仅 Tier-1 时不构成阻塞（见场景 5）；#13（E0215 只读放宽）维持全禁口径安全，放宽评估见发现 F-9 的两轨语义观察。

---

## 2. 场景推演记录

### 场景 1：双向树 + `weak ^T` 回指（§10 场景 1）

```jenny
pub struct DomNode {
    pub id: i64
    pub parent: weak ^DomNode? = null
    pub children: Vec<^DomNode>
}

pub fn build_and_drop_dom() -> i64 {
    val root = ^DomNode { id: 1, parent: null, children: Vec.new() }
    val child = ^DomNode { id: 2, parent: root.weak(), children: Vec.new() }
    root.children.push(own child)
    return root.children.len()
}
```

逐步走规则：

1. `val root = ^DomNode {...}`：`jn_immix_alloc` + 影子槽写入，`root_rc=1`，`HEAP_NONE`（§4.1 表行 1）。
2. `root.weak()`：置 `root` 头 `HAS_WEAK`，域弱表注册 `{obj_ptr=root, gen=0}`，返回 `{idx,0}`；**不推进状态机、不动 `root_rc`**（§5.2.1、§4.2 保持 `NONE` 触发点）——`root` 仍为 `HEAP_NONE` ✓。
3. `val child = ...`：`root_rc=1`，`HEAP_NONE`；`parent` 字段是 8B `TrivialCopy` 弱值，字段初始化不触发写屏障（弱引用不属「强写入」）✓。
4. `root.children.push(own child)`：写屏障 promote `child`（首次强写入 → `HEAP_UNIQUE`），随后源槽位置 NULL（F8 移交点）、`own` 易主 `root_rc` 净零（§1.2）——次序铁律：promote 先于源绑定 release（§4.2）✓。`root.children` 是托管对象内嵌 `Vec`：非复合根宿主（四类不含「托管对象内嵌容器」），由 `root` 的 `trace_fn` 规则 5 穿透 ✓。
5. 函数出口：`root` 逆序 release → `root_rc` 1→0 且 `HEAP_NONE` → 快路径级联（§4.3）：`trace_fn(root)` 经规则 5 遍历 `children` 活跃 `[0..len)` 元素，`visit child`（`HEAP_UNIQUE` 且 `root_rc==0`）压显式工作栈；`destroy(root)`：`HAS_WEAK` → 弱表项 `gen++`、`obj_ptr=NULL`；`finalize_fn` 释放 `children` 缓冲区；`destroy(child)`：弱字段 0 指令。整树 0 字节留给 GC ✓。
6. 事后 `wk.upgrade()`：`entry.gen != w.gen` → `null` ✓。
7. 表膨胀上界：侧表只增不缩 + freelist 复用 + 对象销毁即清项（§5.3），峰值尺寸 = 同时存活弱引用数，有界 ✓。

**结论：闭环。**

### 场景 2：Fiber 取消（§10 场景 2）

```jenny
pub async fn fetch_tree(url: String) -> ^Node ! NetError {
    val scratch = *Buf { cap: 4096 }          // 原生独占，逆序析构对象
    val acc = ^Node { v: 0 }                  // 跨 await 的直接 ^T 局部
    var children = Vec.new()                  // 跨 await 的 GcTrace 复合字段
    val head = http_get(url).await?           // 挂起点 1
    children.push(own acc)
    val body = parse(head).await?             // 挂起点 2 —— 假设 ACTION_CANCEL 在此到达
    return build(body)
}
```

1. 挂起点存活局部 `acc`/`children`/`scratch` 存 `<Fn>_Frame`（§3.3）。`acc` 进帧内影子槽区，经地址稳定登记节点 `{base, count}` 注册当前域 ✓；`children` 内嵌 `JnGcCompositeRoot` 节点链入 ✓。
2. 帧按值搬移：影子槽区只改登记节点 `base`（无邻居改嫁，R3-GAP-2 消除 ✓）；复合字段执行三步搬移协议，窗口 ①–③ 无 GC（K8 演绎成立）。
3. `ACTION_CANCEL`：先摘除全部根登记（影子槽登记节点 + 复合根节点），再逆序析构帧字段（`children` 缓冲区 → 元素无；`scratch: *Buf` 释放），最后释放帧（§3.3.3）——根摘除与帧析构同点，S3-GAP-8 窗口消除 ✓。取消瞬间若 GC 已并发触发？不可能：域私有、收集仅在当前域分配安全点同步触发（§6.1），取消路径代码不分配托管对象 ✓。
4. `ContainsManaged` 帧仅在 `ThreadPinned` 或同一 `StrandSerial` 域恢复（§3.3.3），跨域搬移不存在，`tls_gc_domain` 切换语义自洽 ✓。
5. 死槽时机：挂起点之间 `own acc` 移交后帧内槽位是否置 NULL？帧内 `own` 移交同样受 core/02 §2.2 移交点规则约束（§2.2.6 为其引用方），挂起恢复后槽位不残留悬垂 ✓。

**结论：闭环。** 裁定项 #7（登记节点存纤程控制块 vs 域侧注册表）不影响本场景结论。

### 场景 3：跨堆环 `^A -> *B -> ^A`（§10 场景 3）

```jenny
pub struct A { pub b: *B? }
pub struct B { pub a: ^A? }

pub fn make_cycle() -> void {
    val a = ^A { b: null }
    a.b = own (*B { a: null })
    guard a.b != null else { return }
    a.b?.a = a            // ^A 被写入 *B 载荷槽位：promote → HEAP_UNIQUE
}                         // a 词法根退出：root_rc→0，HEAP_UNIQUE → 留待 GC
```

1. `a.b = own (...)`：`*B` 是 `UniqueMove`，`own` 移交独占所有权，无 GC 计数事件 ✓。窄化锁（F8）内写 `a.b?.a` 合法（窄化的是 `a.b`，写的是其 pointee 字段，不冲突）✓。
2. `a.b?.a = a`：`a` 首次强写入堆槽位 → `HEAP_UNIQUE`。词法根退出 `release` → `root_rc` 0 但非 `HEAP_NONE` → 不快路径（§4.3 末注释），等 GC ✓。阶段 4.4 表第 6 行同 ✓。
3. GC 三阶段：影子帧/复合根无 `a` → `a` 白对象；清扫阶段 `finalize_fn(a)` 释放 `*B`（含其内 `^A` 指针值，原生内存直接 free，无追踪义务），归还行 ✓。同堆环 `^A <-> ^B` 同理（K2 已证级联不进环、清扫兜底）✓。
4. `E0208`（已由 F1 泛化承接，K3）：`own a.b?` 想从 `^A` 拆 `*B` → `E0214` ✓，故 `finalize_fn` 释放 `*B` 无环外所有权、无 Double-Free。`E0213` + `in_finalizer` 双防线：`drop` 体禁托管分配与阻塞副作用，运行期守卫禁重入收集 ✓。
5. 规则 2 工作栈：`A` 的 `trace_fn` 遇 `*B` 非空时 `jn_gc_mark_stack_push_custom` 压栈立即返回，严禁 C 栈递归、严禁对 `*B` 本体调 `visit`（无 `JnGcHeader`）——深盒链 C 栈深度 O(1) ✓。

**结论：闭环。**

### 场景 4：`^dyn Widget` 异构容器（§10 场景 4）

```jenny
pub trait Widget { fn area(self) -> i64 }
pub struct Button { pub w: i64, pub h: i64 }
impl Widget for Button {}

pub fn total_area(mut canvas: ^Canvas) -> i64 {
    var sum: i64 = 0
    for wd in canvas.widgets {            // ^Canvas.widgets: Vec<^dyn Widget>，GcTrace → §8.4 槽位索引脱糖
        if wd is Button(b) {              // O(1) vtable->type_id 比较；b 借用绑定（core/02 §4.6）
            sum += b.w * b.h              // 只读使用 ✓；sink(own b) 报 E0211 绑定变体
        } else {
            sum += wd.area()              // 虚调用：单跳 call vtable->slot[0](data_ptr)
        }
    }
    return sum
}
```

1. `for wd in canvas.widgets`：`^T` 成员路径 + `GcTrace` 容器 → §8.4 线性序列脱糖（`while __idx < len()` + `__get_unchecked`），**不产生视图、不违反 E0215**；每轮 `wd` 提取即词法根（影子槽 + `root_rc++`），轮末 release ✓。循环体内若经别名 `c2 = canvas` 修改 `widgets` 触发 `realloc`：下轮重读 `len()`/槽位，当轮 `wd` 受词法根保护且对象地址恒定 → 安全（§8.4 双重收益论证成立）✓。
2. `^dyn` 16B `{data_ptr, vtable_ptr}` 布局直接成立（S2-GAP-3 消除）✓；追踪经对象头 `type_idx` 查表，vtable 无 GC 槽位需求（K10）✓。
3. 虚调用传参：一律 8B `data_ptr`，无三档 ABI（§1.2）；被调方触发 GC 时实参对象由调用方 `wd` 词法根覆盖 ✓。
4. `if wd is Button(b)`：借用绑定三禁忌，宿主 `wd` 分支体内锁定（next/01 §2.3 + core/02 §4.6 产生点 4）✓；绑定不动 `root_rc`（core/02 附录 B 衔接承诺）✓。

**结论：闭环。**

### 场景 5：错误载荷 `^T` + parent 链扩展（§10 场景 5 + 修复方案 I2）

**5A：普通 Tier-1 `^T` 载荷冒泡与丢弃**

```jenny
pub error StoreError { Failed { pkt: ^Packet } }   // ^T 8B，合规 Tier-1；E -> AnyError 零指令转型

pub fn persist() -> void ! StoreError {
    val pkt = ^Packet { id: 7 }                    // root_rc=1
    raise StoreError.Failed { pkt: pkt }           // SharedValue 载荷：retain 装入 + 建立冒泡词法根
}                                                  // pkt 词法根出口 release：root_rc 2→1（冒泡根持有）

pub fn handler() -> i64! {
    persist() catch err {
        if err is StoreError.Failed(own pkt) {     // 消费型绑定：易主净零；载荷槽需清零（见发现 F-5）
            log(pkt.id)
            return 500
        }
        raise err                                  // 携空槽 re-raise 合法
    }
    return 200
}
```

1. `raise` 构造点：`pkt` 经 `SharedValue` 读取 retain（`root_rc` 1→2），装入 `payload: i64`（8B 裸指针直入寄存器，§2.2 MVP 同构 ABI ✓），同时编译器建立隐藏冒泡词法根（影子槽，§7 错误载荷段）。`pkt` 绑定作用域出口 release（2→1）——冒泡全程对象 `root_rc≥1`，任何分配安全点触发 GC 均经影子槽可达 ✓。
2. `?` 传播跨栈帧：`own` 易主净零（§7），每帧展开时隐藏根随 ABI 槽位迁移——MVP 仅 Tier-1（载荷恒驻 `payload` 寄存器/固定槽），织入位置为编译器直写，裁定项 #12（Tier-2 scratch）在 MVP 切片下不阻塞 ✓。
3. catch 持有期间：`err: AnyError` 本身**不是** `^T` 绑定、不占影子槽；其载荷 `^T` 的保活通道 = 冒泡词法根（§7：「catch/match 消费绑定死亡时正常 release」）✓。
4. `own pkt` 解包：冒泡根易主给 `pkt` 词法绑定（净零），`pkt` 出口正常 release → `root_rc` 0 + `HEAP_NONE` → 当场级联释放，零泄漏 ✓。若不解包直接 `raise err`：载荷槽已清零则下层 catch 的 `drop_payload_fn` 按「载荷已取」处理（机制与 F4 同源，措辞缺口见发现 F-5）✓。
5. catch 丢弃不重新 raise：`catch` 出口 `drop_payload_fn` 对 `^T` 载荷 = `jn_gc_root_release` ✓。

**5B：parent 链扩展（I2 要求）**

```jenny
pub error OrderError { Rejected { reason: i64, parent: AnyError } }

pub fn place() -> void ! OrderError {
    persist() catch err {
        raise OrderError.Rejected { reason: 1, parent: own err }   // err 置 Moved；节点 24B 原生堆
    }
}

pub fn top() -> i64! {
    place() catch err2 {          // err2: AnyError，载荷 = *ErrorNode；OrderError GcTrace=true（I2）
        // catch 持有期间触发 GC：复合根 trace_fn 穿透 *ErrorNode（规则 2 显式工作栈）
        //   → 节点内 AnyError payload（^Packet）→ 标记保活 ✓
        if err2 is OrderError.Rejected(code, own parent) {   // 消耗整枚外层（core/04 §2.4.2b）
            return report(own parent)
        }
        return 503                  // catch 出口 drop_payload_fn 沿链迭代析构：
    }                               // 释放 *ErrorNode、内层 ^Packet 载荷 release → root_rc 0 当场级联，零泄漏
}
```

1. `parent: own err`：独占移动，链为独占树（core/04 §2.4），无浅拷贝通道 → 不触发发现 F-1 ✓。节点内 `AnyError` 载荷按值 16B 移入，载荷 `^Packet` 的保活由冒泡根净零易主延续 ✓。
2. catch 持有 `err2`：按 §7 parent 段登记复合根（可归入 §3.2 第 1 类宿主，K13）；`trace_fn` 读判别式 → 节点类别 → 穿透 `*ErrorNode`（原生节点走规则 2 工作栈，防深链爆栈）→ 链尾载荷标记 ✓。与 `drop_payload_fn` 沿链迭代析构同构（core/04 §2.4.2c）✓。
3. `own parent` 解包消耗整枚外层（禁掏空，`E0214` 同条）✓；`into_parent()` 拆链为唯一通道 ✓。

**结论：闭环**（词法根与复合根双通道分工成立，但规范未明文写出分工边界——发现 F-4）。

---

## 3. 发现清单（按严重度排序）

### 🔴 F-1：`GcTrace` 复合值写入/浅拷贝路径绕过 `promote`，单父树定理前提不成立 → 级联释放 UAF 或计数下溢

**场景代码**：

```jenny
pub struct Handle { pub target: ^Node }      // 含 ^T 字段 → SharedValue ∧ GcTrace

pub fn fill(mut bag1: Vec<Handle>, mut bag2: Vec<Handle>) -> void {
    val h = Handle { target: ^Node { v: 1 } }
    // 构造字面量字段初始化（§4.2 触发点）：promote n → HEAP_UNIQUE；
    // 语句末 ^Node 临时绑定 release → root_rc 0，HEAP_UNIQUE 不快路径 ✓（至此安全）
    val h2 = h                                // SharedValue 浅拷贝：h2.target 指向同一 n
    bag1.push(own h)                          // n 经元素槽位进入第 2 个堆槽位 —— 无 promote 条款
    bag2.push(own h2)                         // n 进入第 3 个堆槽位 —— 仍无 promote 条款
}
// 此后：
bag1.clear()                                  // 元素 Handle 销毁 —— 其 target 字段的处置无任何条款定义：
//   (a) 若按 SharedValue 元素调 release_fn → n.root_rc-- 从 0 下溢回绕 0xFFFFFFFF（永久泄漏）；
//   (b) 若按移除族递归 try_reclaim(target) → HEAP_UNIQUE 且 root_rc==0 → 级联释放 n，
//       bag2[0].target 悬垂 → 后续访问 UAF。
```

**涉及条款**：本卷 §4.2（`jn_gc_write_barrier(void** target_slot, void* new_raw)` 签名与三步、触发点全集、移除族对称协议——全部以「槽位值即 `^T` 指针」为模型）；§4.3（单父树无环性定理，其前提 = 「每次强写入都经 promote」）；§2.2（`root_rc` 不变式「不含堆内边」）；对照 [`../specs/01_traits_and_generics.md`](../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §3.2（`JnTypeDict.retain_fn/release_fn`「`SharedValue` 必载」）与 §4.2（`@spin if T is SharedValue { 槽位写入 = retain_fn + 浅拷贝 }`）。

**问题分析**：§4.2 触发点全集覆盖的是「`^T` 对象自己被写入槽位」的形态（`parent.next = child`、`vec.push(own child)`、构造字面量字段初始化等）。但 `SharedValue` 复合值（含 `^T` 字段的 struct / 带 `^T` 载荷的 `AnyError` / 含 `^T` 的元组）提供两条**绕过**写屏障的通道：

1. **浅拷贝**（`val h2 = h`，`retain_fn + 浅拷贝`）：产生第二个共享同一 `^T` 的值，其字段槽位写入不经过 `jn_gc_write_barrier`（该函数签名只接受单指针槽位）；
2. **整体入容器**（`bag2.push(own h2)`）：元素是 `Handle` 而非 `^T`，写屏障对「元素内部的 `^T` 子边」无递归义务条款。

于是 `n` 实际入度 ≥ 2 而 `HEAP_STATE` 停留 `UNIQUE`，单父树定理「环入口/多父节点必已升 `SHARED`」的前提被架空。容器抹除该元素时，无论实现选择 (a) 还是 (b)（规范对两者都无规定），结果分别是计数下溢泄漏与 UAF——**规范文本对该场景给不出确定结论，且两种自然实现其一必然内存不安全**。这不是旧设计遗留：旧卷同条款在旧推演中未构造过「`SharedValue` 复合值浅拷贝入多容器」的对抗组合（旧 `^T` 句柄时代 `SharedValue` 复合值语义同样未定义）。

**修复建议**：§4.2 增补「**复合值写屏障**」条款——`GcTrace` 复合值写入任何堆/容器槽位（含浅拷贝产生的字段槽位）时，对其内部每条 `^T` 子边递归执行 `jn_gc_promote_heap_state`（遍历形态与 `trace_fn` 同构，可复用同一生成器）；容器/复合值抹除时对内部 `^T` 子边递归 `try_reclaim`，**严禁**走 `release_fn`（堆内边从未 retain，下溢即由此产生）。可接受的保守近似（与 §4.2「保守晋升」已接受先例一致）：复合值浅拷贝 / 入容器时内部 `^T` 一律直接升 `SHARED`——「struct 包装 `^T` 再入容器」范式放弃快路径换 100% 安全，正确性兜底仍由 GC 追踪承担（§2.2.5 承诺不破）。

### 🟠 F-2：栈值复合体内的 `^T` 字段在 `root_rc` 不变式中无归属规则

**场景代码**：

```jenny
pub struct Pair { pub a: ^Node, pub b: ^Node }   // 栈值 SharedValue 复合体
pub fn demo() -> void {
    val n = ^Node { v: 1 }                        // root_rc=1（词法绑定）
    val p = Pair { a: n, b: n }                   // 字段读取 retain？构造后 n 的 root_rc 是几？
    val p2 = p                                    // SharedValue retain_fn：逐字段递归 root_rc++？还是浅拷贝 0 指令？
}                                                 // p/p2 出口：合成析构对 ^T 字段 release 吗？
```

**涉及条款**：§2.2（`root_rc ≡` 存活词法强绑定数，「不含堆内边」）；§3.1（影子槽只登记「直接 `^T` 词法绑定」）；§3.2 第 1 类（栈复合变量登记复合根，`trace_fn` 追踪——**GC 路径**闭环 ✓）；core/02 §1（`SharedValue` 赋值自动 retain）。

**问题分析**：栈值复合体的 `^T` 字段（如 `p.a`）落在三个范畴的缝隙里：不是「直接 `^T` 词法绑定」（影子槽无它）、不是堆内边（不在托管堆/容器槽位）、`root_rc` 不变式未提及它。于是三个相关问题均无判定规则：(i) 构造 `Pair { a: n, b: n }` 时两次字段读取的 retain 是否生效（`root_rc` 终值 1 还是 3？）；(ii) `val p2 = p` 的 `retain_fn` 对 `^T` 字段是逐字段递归 `root_rc++` 还是纯浅拷贝；(iii) 栈复合值析构时其 `^T` 字段是否 `release`。若递归 retain 而析构不 release（或反之），计数漂移；若递归 retain 且对称 release，则 `root_rc` 语义实质变为「词法绑定 + 栈复合值字段」的强引用计数（安全但偏离 §2.2 字面）；若全部 0 指令，则 `n` 的 `root_rc` 在 `p`/`p2` 存活期间不反映其经栈字段的可达性——快路径 `root_rc==0 && HEAP_NONE` 判定会把仍被栈值 `p.a` 引用的对象当场释放（`p.a` 此后访问即 UAF）。GC 路径（复合根 + `trace_fn`，K13）只能兜「推迟回收」，兜不了「提前释放」——§2.2.5 的「绝不提前释放」承诺在此路径上依赖本规则缺口的补齐。

**修复建议**：二选一并写入 §2.2：(a) 栈值复合体的 `^T` 字段视同词法根——构造/拷贝时逐字段 retain、析构时逐字段 release，`root_rc` 不变式措辞扩为「词法强绑定 ∪ 栈值复合体内 `^T` 字段」；(b) 栈值复合体字段 0 计数，但快路径释放判据加前提「对象不经任何存活栈复合值字段可达」——(b) 需要编译期逃逸信息，运行时不可判定，**建议 (a)**。与 F-1 修复同批落地（同属「复合值内 `^T` 边的计数/入度规则」）。

### 🟠 F-3：跨卷接口矛盾——next/01 容器特征分流伪码 vs 本卷「堆内边永不计数」

**涉及条款**：[`../specs/01_traits_and_generics.md`](../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §4.2（`push` 伪码：`@spin if T is GcTrace { 写屏障 + 复合根 }` 与 `@spin if T is SharedValue { 槽位写入 = retain_fn + 浅拷贝 }` 两个分支并列）与 §3.2（`JnTypeDict` 八元组：`retain_fn/release_fn`「`SharedValue` 必载」、`gc_write_barrier_flag`）；本卷 §4.1（「堆内边写入……`root_rc` **0**（堆内边永不计数）」）、§4.2 移除族（`try_reclaim`）、§5.4 范例（`push` 后 `child` `root_rc==0` 是整树当场释放的前提）。

**问题分析**：`^T` 同时满足 `SharedValue ∧ GcTrace`（next/01 §4.1 明文）。若照 next/01 §4.2 伪码两个 `@spin if` 都执行，`Vec<^User>.push(own u)` 将同时 retain（`root_rc++`）与 promote——`root_rc` 从此计入堆内边，§2.2 不变式破，且元素 `root_rc` 永不为 0，§4.4 阶段 2/4 的当场级联快路径整体失效（退化为全 GC），§5.4 范例注释「`root.children.push(own child)` …… 0 字节留给 GC」不再成立。对称地，元素移除/容器销毁走 `release_fn`（next/01 八元组）还是 `try_reclaim`（本卷 §4.2 移除族），两卷给出相反指令。本卷内部自洽（堆内边 0 计数 + `try_reclaim`），矛盾在 next/01 侧的措辞未声明「`GcTrace` 元素的写屏障路径**取代** `SharedValue` 的 retain/release 织入」。

**修复建议**：修订 next/01 §4.2 伪码与 §3.2 八元组注释：`retain_fn/release_fn` 仅服务**词法绑定事件**（`val y = x`、作用域出口）；`GcTrace` 元素的容器槽位写入/抹除路径织入写屏障/`try_reclaim`，跳过 retain/release——「所有权/计数协议」与「追踪/屏障协议」对 `^T` 是**互斥分流**而非叠加（next/01 §4.1 末段「分别响应两个维度」需写明分流的排他点）。

### 🟡 F-4：catch 错误值的保活双通道分工未明文

**涉及条款**：§7 错误载荷段（冒泡词法根通道）、§7 parent 段（catch 复合根登记通道）、§3.2 第 1 类。

**问题分析**：推演（场景 5A/5B）表明双通道分工实质清晰——外层 Tier-1 载荷由冒泡词法根保活（`root_rc`），parent 链**内部深层节点**的载荷由 catch 复合根 `trace_fn` 穿透保活；普通无 parent 的 `GcTrace` 错误值两通道任一皆安全。但规范未写出该分工：§3.2 第 1 类宿主清单未列入「catch 引入的错误值绑定」（例子仅 `Vec<^Node>`），§7 两处表述（「词法根」vs「按复合根登记（或等效追踪通道）」）看似给出两条独立通道而不说明何时走哪条。「或等效追踪通道」属未定义豁免措辞。

**修复建议**：§3.2 第 1 类显式补「catch 持有的 `GcTrace` 错误值绑定」；§7 错误载荷段补一句分工说明（外层载荷 = 冒泡词法根；parent 链深层节点载荷 = 复合根穿透），删除「或等效追踪通道」开放性措辞或将其具体化。

### 🟡 F-5：F4 载荷槽清零条款措辞限 `*T`，未延伸至 `^T` 载荷

**涉及条款**：core/04 §2.3（F4：「`*T` 载荷被 `own` 解包时，错误值的载荷槽物理清零」）；本卷 §7 错误载荷段。

**问题分析**：机制同源成立——`^T` 非空（§1.1/core/02 §2.4），`0x0` 是合法空槽标记，`drop_payload_fn`/`format()` 对空槽按「载荷已取」处理、`raise err` 携空槽不二次释放，场景 5A 推演闭环。但 F4 条文逐字只写 `*T` 载荷；vNext 回归时 `^T` 载荷 `own` 解包的清零义务无条文依托。

**修复建议**：vNext 回归修订 core/04 §2.3 时把「`*T` 载荷」改为「指针载荷（`*T` / `^T`）」；本卷 §7 错误载荷段先行补一句同义引用。

### 🟡 F-6：§4.1 织入点表缺两行；§3.2 第 1 类「内部缓冲原地清零」措辞

**涉及条款**：§4.1（词法根织入点全集表）；§3.2 第 1 类。

**问题分析**：(i) 表内无「词法 `var` 覆写 `y = z`（`^T`）」行——正确次序（先求值 retain 新值 → release 旧值 → 写槽，自赋值净零）可由 core/02 §3.1.7 覆写三步 + `SharedValue` 语义推出，但「织入点全集」自称全集即应列入；(ii) 无「返回值被丢弃的 `^T` 临时量」行（`f()` 返回 `^T` 未绑定，语句末 release——由 `NeedsDrop` 语句级临时量析构通则覆盖，同样宜列入）；(iii) §3.2 第 1 类「中途 `own v` 移交时……仅将 `v` 内部缓冲原地清零」易误读为清零**缓冲区内容**——`own` 移交后缓冲区所有权已属接收方，清零的只能是源栈槽的**控制块**（`buf=NULL, len=0`，使 `trace_fn` 见空即返）。

**修复建议**：§4.1 表补两行；§3.2 第 1 类措辞改为「将源栈槽控制块清零（`buf = NULL, len = 0`）」。

### 🟡 F-7：§7 规则 5 清单未列入 `SlotBuf`（I3 半落地）

**涉及条款**：§7 规则 5（标准库动态容器清单：`Vec` / `VecDeque` / `HashMap` / `LruCache`）vs §7 末段（`SlotBuf<^U>` 说明）；修复方案 §5 I3。

**问题分析**：I3 要求「GC 卷 §7 规则 5 白盒容器清单须补 `SlotBuf`」。当前文本在 §7 末段（parent 链衔接段）写明了 `SlotBuf<^U>` 为 `GcTrace` 复合体、按规则 5 遍历占用槽位——内容已落地，但规则 5 的容器枚举清单本身未补，读者按清单实现时会漏。

**修复建议**：规则 5 清单改为「`Vec<T>` / `VecDeque<T>` / `HashMap<K, V>` / `LruCache<K, V>` / `SlotBuf<T>`（按占用位图遍历活槽位）」。

### 🟡 F-8：§2.2.6 只引死槽下界、未引上界

**涉及条款**：§2.2.6 vs core/02 §2.2（F8-a/c）。

**问题分析**：影子帧正确性实际依赖**上界**（`f(own x)` 后、`f` 内部分配安全点触发 GC 前，调用方槽位必须已 NULL——K6），而 §2.2.6 只引用了下界（「不得早于词法最后一次使用」，防的是优化提前）。两条规则分别在两个文件、各引一个方向，合读闭环但单读本卷会得出「死槽优化只管不提前」的片面印象。

**修复建议**：§2.2.6 补引上界原文（「时机 = 移交点，不晚于其后第一个分配安全点」，core/02 §2.2）。

### 🟡 F-9：§8.4 脱糖与 core/02 §4.4 冻结公理形成两轨 `for` 语义，宜明文

**涉及条款**：§8.4 vs core/02 §4.4。

**问题分析**：脱糖后 `GcTrace` 容器的 `for` 循环**允许**循环体内经别名结构修改容器（每轮重读 `len()`/槽位容量，安全由词法根 + 地址恒定保证，§8.4 双重收益论证成立）；而栈上 `Vec<i64>` 的 `for` 仍受冻结公理（结构修改报 `E0202` 迭代变体）。同一语法 `for item in c` 在两类容器上语义分裂（一个冻结、一个放行），本身是合理设计选择，但与 §8.5 开放问题的裁定直接相关（只读放宽若成立，两轨差异会进一步拉大），且规范未明文指出该差异，易被实现者误将冻结公理织入 `GcTrace` 容器路径（过度拒绝）或反之。

**修复建议**：§8.4 补一句「经本脱糖的 `for` 循环不再适用 core/02 §4.4 迭代冻结公理；冻结公理仅覆盖非 `GcTrace` 容器路径」。

---

## 4. 修复建议优先级

| 优先级 | 发现 | 动作 | 理由 |
| :---: | :--- | :--- | :--- |
| **P0** | F-1（🔴） | §4.2 增「复合值写屏障」条款：复合值写入堆/容器槽位（含浅拷贝字段槽位）递归 promote 内部 `^T` 边；抹除递归 `try_reclaim`；保守近似 = 一律升 `SHARED` | 阶段 1 准出硬性要求 0 🔴；不修则单父树定理前提在复合值路径不成立，级联释放 UAF/计数下溢二选一 |
| **P1** | F-2（🟠） | §2.2 增补栈值复合体 `^T` 字段归属规则（建议方案 (a)：视同词法根，逐字段 retain/release） | 与 F-1 同根（复合值内 `^T` 边的计数/入度规则），应同批落地；不修则 `root_rc==0` 快路径判据在栈复合值路径可提前释放 |
| **P1** | F-3（🟠） | 修订 next/01 §4.2 伪码 + §3.2 八元组注释：`GcTrace` 元素路径跳过 retain/release，两协议互斥分流 | 跨卷矛盾直接决定容器实现的计数正确性；是 F-1/F-2 修复在 next/01 侧的镜像 |
| **P2** | F-4/F-5 | §3.2 第 1 类补 catch 错误值绑定；§7 写明双通道分工；F4 措辞扩至 `^T` 载荷 | 机制已闭环，属条文完整性 |
| **P3** | F-6/F-7/F-8/F-9 | 织入表补两行、控制块清零措辞、规则 5 补 `SlotBuf`、§2.2.6 补引上界、§8.4 明文两轨语义 | 措辞/清单完整性，不阻塞语义闭环 |

**准出复核路径**：P0+P1 落地后，重跑本报告场景 1（整树释放仍应 0 GC——直接 `^T` 元素路径不受影响）与 F-1 场景（`Handle` 双容器——修复后 `n` 升 `SHARED`，`bag1.clear()` 无误释放，`bag2[0].target` 访问合法），并核销 §0.2 旧缺陷对照表（本次推演未发现任何「仍存在」项，K1–K13 确认全部「✅ 消除」项成立）。

---

## 附录 A：本次推演对附录 B 裁定项的裁决建议

| 裁定项 | 本次推演结论 |
| :--- | :--- |
| #5（借用形参豁免影子槽登记） | **可裁定**：允许豁免，任选；正确性由调用方根覆盖保证（K11），仅影响根枚举工作量 |
| #8（帧搬移窗口 ①–③ 无分配安全点） | **可裁定成立**：由「收集仅在当前域分配安全点同步触发」（§6.1）+ 搬移代码纯内存操作演绎得出，非新增假设（K8） |
| #12（Tier-2 scratch 槽位织入位置） | MVP 仅 Tier-1 切片下不阻塞（场景 5A）；Tier-2 回归时须以「槽位所有权绑定错误值」（S2-PATCH-2）为前置重验 |
| #13（E0215 只读放宽） | 维持全禁安全；放宽评估须先解决发现 F-9 的两轨语义表述 |
| #14（parent 链复合根登记细节 + `SlotBuf` trace_fn） | 场景 5B 推演闭环；落地残余 = 发现 F-4（通道分工明文）与 F-7（清单补 `SlotBuf`） |
| #1/#2/#3/#4/#7/#9/#10/#11 | 物理布局与性能取舍，本推演无权裁定，留阶段 2 原型实测 |
