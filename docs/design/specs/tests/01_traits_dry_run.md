# vNext 纸面推演 · 01：Trait 契约、泛型系统与容器适配

> **推演对象**：[`../specs/01_traits_and_generics.md`](../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（344 行全量）
> **推演日期**：2026-10-22
> **推演方法**：与项目既往 dry-run 一致——通读推演对象 → 通读接口相关的 MVP core 卷（[`../../mvp/specs/core/01_types.md`](../../archive/v0.2-working-specs/specs/core/01_types.md)、[`../../mvp/specs/core/02_ownership_and_borrowing.md`](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`../../mvp/specs/core/03_views_and_origin.md`](../../archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`../../mvp/specs/core/04_errors_and_effects.md`](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)）与 [`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)（F 批次）、[`../../../plan/backlog/gc_redesign_validation_plan.md`](../../../plan/backlog/gc_redesign_validation_plan.md)、[`../specs/03_gc_and_managed_heap.md`](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 相关节 → 设计 8 个具体代码场景逐条走规范规则做纸面执行 → 记录发现与核验通过项。
> **交叉核对重点**：里氏法则一推导集子集律的跨模块可判定性；`^dyn Trait` 16B 布局与全裸指针 ABI 一致性；`JnTypeDict` 八元组完备性；泛型单态化 × effect 推导交互；泛型形参所有权谓词实例化点归类；容器适配 × core/01 F2 元素三分流。
> **严重度约定**：🔴 内存安全破坏/语义矛盾；🟠 规则缺失/歧义/无法判定；🟡 措辞/小问题。

---

## 0. 结论先行

**有条件通过**。发现计数：**🔴 0 / 🟠 5 / 🟡 6**。

S2 推演的六个 PATCH（PATCH-1/3/4/5/6/9）在本卷全部落地且与 MVP F 批次修订（位置级立法 F1、解包三分流 F3、闭包谓词两分 F5、调用内进入序 F7）无冲突；`^dyn` 16B 布局与 GC vNext 全裸指针裁定闭环；`*dyn` 消费型向下转型的双释放通道由 core/02 F3 规则结构性封死。无内存安全级缺陷。

五个 🟠 集中在**同一条主轴：effect 推导制与「编译期不可闭合的调用边」的接口规则未写全**——`dyn` 虚调用点的推导规则（🟠-1）、泛型跨模块参数化元数据（🟠-2）、字典模式的 trait bound 方法分派（🟠-3）；外加两条泛型层缺口：抽象形参 `T` 的所有权判定层级（🟠-4）、vtable 头部缺 GC 追踪描述（🟠-5）。附录 B 已登记的三条待裁定（E0509 归宿、效果上限粒度、`dyn`×`for` 交互）经本批场景复核确认为**真实开放点**，维持待裁定，其中上限粒度（B.2）与 🟠-1 强耦合，建议合并裁定。

---

## 1. 核验通过项（确认闭环，勿误报）

| # | 核验点 | 场景与结论 |
| :--- | :--- | :--- |
| V1 | **里氏推导集子集律（E0506）同包/跨包基本场景可判定** | 场景 1：上限=trait 包 grant（产物元数据携带）⊇ 实现侧推导集（mask 消解后）的判定在两个方向均得出确定结论；与 E0204 职责正交（E0204 管实现方自己的 grant，E0506 管 trait 方上限），不漏不重 |
| V2 | **效果上限的跨模块载体与 core/04 §5.1 产物元数据模型同源** | 01 卷 §1.4.3「不读函数体、不回写 `.jni`」与 core/04 §5.1「`.jni` 防火墙不破」逐句一致；发布时安全性校验条款两侧互引 |
| V3 | **`^v → dyn Trait` 禁止（S2-PATCH-1）理由更替自洽** | GC 计划 §1 放弃可移动性后旧理由消亡，新理由（`^T` 多别名绕过借用锚定/冻结公理）与 core/02 §4.4、core/03 §3.2 冻结完备性论证、next/03 §8 E0215 多别名条款同源。场景：`val a = gc_obj; val b = a; render(a); b.field = ...`——擦除物不构成对词法变量的可追踪借用，冻结公理确实被绕过，禁止必要 ✅ |
| V4 | **`^dyn Trait` 16B `{data_ptr, vtable_ptr}` 与全裸指针 ABI 一致（S2-PATCH-3）** | 01 卷 §2.1 与 next/03 §1（line 53/59）逐字吻合：data_ptr 为 8B 裸指针、地址恒定、跨 AllocGC 安全点驻留合法；虚调用 ABI 单跳间接 `call vtable->slot[i](data_ptr, ...)` 无句柄池解引用，S2-GAP-3 整类消除确认 |
| V5 | **向下转型借用绑定（S2-PATCH-4）直接落于 core/02 §4.6** | core/02 §4.6 产生点表第 4 行即为 `dyn` 向下转型预留；`b` 的三禁忌、宿主锁定、`own` 消费绑定的合法性前提全部现成，本卷零新增规则的承诺成立 |
| V6 | **`*dyn Trait` 消费型向下转型无双释放** | 场景 4：`if pbox is Button(own b)`——`*dyn`（16B，无已定义空位）按 core/02 §4.3 F3 规则「无空位类型宿主必须整体 `Moved`」处理：宿主 `pbox` 置 `Moved`，作用域出口跳过 `*dyn` 自动析构（vtable `drop_fn` 不触发），`b` 作为新根独占堆对象，出口唯一析构。F3 规则自动覆盖本场景，双释放通道结构性封死 ✅ |
| V7 | **`JnTypeDict` 八元组对内存管理协议完备（S2-GAP-6 闭环）** | 场景 5 逐实例推演 `Vec3`（TrivialCopy：copy=memcpy、drop=null、retain/release=null、trace=null、flag=0）、`String`（SharedValue：retain/release 必载 `jn_str_retain` 配对）、`*AudioChunk`（UniqueMove→NeedsDrop：drop_fn 必载）、`^Node`（SharedValue∧GcTrace：retain=root_rc++、trace_fn 必载、flag=1）——四类实例的复制/析构/计数/屏障义务均有着落，无协议空洞 |
| V8 | **泛型 × 闭包的 effect 推导裁定与本卷兼容** | core/04 §5.1「单态化实例各自独立推导（同一泛型函数配不同闭包实参 = 不同推导集）」是语义分析层裁定，与 §3 三位一体的后端代码份数（字典 1 份 vs 单态化 N 份）正交：推导按实例/调用点进行，机器码合并不影响推导粒度。`for_each(v, fn(x){ net::send(x) })` 的 Net 沿「闭包体推导 → 实例推导集」通道高阶透传 ✅ |
| V9 | **五特征表与 core/02 §1 四分法对齐** | 逐格比对：TrivialCopy/UniqueMove/SharedValue/NeedsDrop 定义与典型成员一致（含 `String ∈ SharedValue` S1-PATCH-12）；`Mutate` 已删且 core/04 §5.2 标签集 11→6 同步；`GcTrace` 与前四者正交的声明（`^T` = SharedValue ∧ GcTrace）与 next/03 §3.2 的 GcTrace 用法一致 |
| V10 | **容器矩阵 × core/01 F2 元素三分流兼容** | 场景 7：`*Vec<*Node>` 下标 `v[0]` 返回借用绑定（宿主=容器，禁 own）+ 拿走只走 `pop`/`.take()`/`for own`——与本卷 §4.2 矩阵的 `*Vec<*AudioChunk>` 格、core/01 §2 三分流表、core/02 §4.5 消费式遍历三方一致；`Vec<String>` 下标 retain 拷贝由八元组 retain_fn 承载 ✅ |
| V11 | **trait 方法接收者三态与 core/02 §2.5 闭环** | §1.1 `fn reset(mut self)` 默认实现、`render_element(elem: dyn Drawable)` 调用处隐式擦除（栈值/`*v` 直接传入、借用锚定唯一词法宿主、宿主调用期 Borrowed 锁定）与 core/02 §2.5 语义矩阵逐行对应；E0216 普通参数无例外不被 `dyn` 擦除破坏（擦除只发生在实参→形参的类型转换，不脱壳存储域） |
| V12 | **闭包谓词两分（F5）对高阶泛型函数直接适用** | `fn for_each<T>(v: Vec<T>, f: fn(T) -> void)`：参数层规则（被调方不得 return/存入 `f`）由 core/03 §1.1(b) 承载；`Vec<fn(T)->void>` 存入被类型层 IsView 保守拒绝（E0203），零捕获闭包构造点存入豁免——两条均无需本卷新增规则 ✅ |
| V13 | **delegate 合成转发的里氏校验可判定** | `delegate StorageEngine to self.engine` 合成方法的推导集 = 被委托方法推导集（经产物元数据可读），E0506/E0204 照常适用，无判定盲区 ✅（但见 🟠-1：若 `engine` 侧方法是虚调用则落入同一缺口） |
| V14 | **文法闭环** | next/00 §A.2 已有 `DelegateClause`、`dyn` 三态类型产生式（line 426/461，标 deferred 随本卷回归），无 S2-GAP-7 式文法缺口残留 |

---

## 2. 发现清单（按严重度排序）

### 🟠-1 `dyn` 虚调用点的 effect 推导规则缺失，两个候选解释一个误拒一个漏检

**场景代码**：

```jenny
// ── 包 gfx（Tapestry.toml: allow_effects = ["FileSystem"]）──
pub trait Drawable {
    fn draw(self, mut canvas: Canvas) -> i64        // 抽象方法：上限 = {FileSystem}
}

// ── 包 app（Tapestry.toml: allow_effects = []）——纯计算模块 ──
pub struct Pixel { pub v: u8 }
impl Drawable for Pixel {
    fn draw(self, mut canvas: Canvas) -> i64 {      // 推导集 = ∅（纯计算），E0506：∅ ⊆ {FileSystem} ✅
        canvas.set(0, 0, self.v)
        return 1
    }
}

pub fn render_all(elems: Vec<Pixel>, mut canvas: Canvas) -> i64 {
    var n: i64 = 0
    for own p in own elems {
        n = n + p.draw(mut canvas)      // 静态分派：推导集 = ∅ ✅
    }
    return n
}

pub fn render_dyn(elem: dyn Drawable, mut canvas: Canvas) -> i64 {
    return elem.draw(mut canvas)        // ← 虚调用：推导集 = ???
}
```

**涉及条款**：本卷 §1.4.3 法则一、§2.1；[core/04 §5.1](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（推导沿调用图、唯一检查点 grant 边界）、core/04 附录 B（动态缝「运行期强制」裁定）。

**问题分析**：`elem.draw(...)` 经 vtable 分派，编译期调用图在此**不可闭合**——具体实现集合对调用方模块不可知（依赖方可随时新增 impl）。core/04 §5.1 的推导模型（沿调用图 + 产物元数据）没有覆盖这条边；本卷 §1.4.3 只定义了 impl **定义处**的子集校验（E0506），没有定义**虚调用点**注入什么效果集。两个候选解释都有不可接受的后果：

- **(a) 注入 trait 方法上限 ε_max**：`render_dyn` 推导集 = {FileSystem}，而包 app 的 grant = [] → **E0204 误拒**——尽管所有现存实现都是纯函数。这正是 core/04 §5.1 否定声明制时点名要消灭的「上限语义诱导保守过度授予」：为调用一个纯实现，应用模块被迫授予 FileSystem。跨包组合时该传染逐层放大（任何经 `dyn` 调用某 trait 的模块，grant 必须 ⊇ 该 trait 包的整包 grant）。
- **(b) 注入 ∅（或忽略此边）**：实现方完全可以写出推导集 = {FileSystem} 的合法 impl（通过 E0506），调用方 grant 不含 FileSystem 也照常编译——**E0204 漏检**，grant 边界在 `dyn` 缝上失效。

core/04 附录 B 给出过大方向（「动态缝走运行期强制：加载期 manifest 校验 + PAL mediation」），但**未落到 `dyn` 虚调用的具体推导规则**，且运行期强制与「推导集为空即可常量折叠的纯函数优化」（core/04 §5.2 末条）的交互未定义——含虚调用的函数能否算纯函数？

**修复建议**：三选一，随附录 B.2（上限粒度）**合并裁定**：
1. 显式裁定 (a) 并把「上限粒度」从整包 grant 细化为逐方法上限（否则误拒不可接受），虚调用注入方法级上限；
2. 裁定 (a) + 调用点显式豁免通道（类似 `mask` 的反向：调用方声明确认上限）；
3. 裁定「虚调用注入上限，但上限推导可收窄」：全程序链接期（或包图闭包）收集全部可见 impl 的推导集取并集作为收紧后的实际上限，纯实现生态下 app 不被误拒。
无论哪种，都需要在本卷 §2.1 或 §1.4.3 补一条「虚调用点推导规则」明文，并在 core/04 §5.1 登记 dyn 边为该模型的显式扩展点。

### 🟠-2 泛型函数的跨模块 effect 元数据形态未规定，E0204 在不读函数体的前提下无法闭合

**场景代码**：

```jenny
// ── 包 stdalgo ──
pub fn for_each<T>(v: Vec<T>, f: fn(T) -> void) -> void {
    for item in v { f(item) }           // 推导集依赖：T 的 drop/retain + 闭包 f 的推导集
}

// ── 包 app（Tapestry.toml: allow_effects = []）──
fn audit(logs: Vec<String>) -> void {
    for_each(logs, fn(s: String) -> void { net::send(s) })   // 实例推导集应含 Net
}
```

**涉及条款**：本卷 §3（字典传递/单态化）；[core/04 §5.1](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（「跨模块推导只读依赖模块的产物元数据，不读函数体」「同一泛型函数配不同闭包实参 = 不同推导集」）。

**问题分析**：core/04 §5.1 的产物元数据模型按**具体函数**设计（每函数一份推导集）。泛型函数的推导集是**类型实参与闭包实参的函数**：包 app 编译 `audit` 时需要 `for_each<String, 该闭包>` 的推导集来校验 E0204，但 `for_each` 的函数体在包 stdalgo 内，`.jni` 防火墙禁止读体。stdalgo 的产物元数据里 `for_each` 只能存**一个**条目——存什么？存「∅」（定义处按抽象 T 推导）则 Net 漏检；存「全部可能实例的并集」则不可计算（实例集开放）。唯一自洽的形态是**参数化推导集**（推导 recipe：如「`drop_fn(T)` 的效果 ∪ 形参 `f` 指向闭包的推导集」），由实例化方代入具体实参求值——但此形态、其元数据 schema、求值时机在两卷中均未规定。注意这与 🟠-1 叠加：若 `for_each` 体内还有虚调用，参数化 recipe 还需携带虚调用上限项。

另注意与本卷 §3 的关系：字典传递模式下 `for_each` 全局仅 1 份机器码，但推导仍须按实例分别进行（V8 已核验两机制正交）——**产物元数据必须能表达「同一份机器码、N 个推导结论」**，这进一步排除「元数据挂在编译产物函数符号上」的朴素实现。

**修复建议**：在 core/04 §5.1（或本卷 §3）补「泛型/高阶函数的产物元数据 = 参数化推导 recipe」条款：recipe 以类型形参的特征谓词与函数值形参为自由变量；实例化模块代入求值后并入调用方推导集，照常走 E0204。附一条正反例锚点（上例 Net 透传被 E0204 拦截为正例）。此条是 MVP effect 模型向 vNext 泛型回归时的**必备前置**，建议在 MVP 阶段即将 core/04 §5.1 的元数据条款标注「泛型扩展点」。

### 🟠-3 字典传递模式缺 trait bound 方法分派载体（witness dictionary），`JnTypeDict` 八元组只闭环了内存管理协议

**场景代码**：

```jenny
pub fn sort<T: Comparable>(mut v: Vec<T>) -> void {
    // ... 内层循环：if v[j] < v[j+1] { ... }
    //                 ↑ Debug 字典模式单份机器码：比较经什么分派？
}

pub fn index_of<K: Hash + Equatable, V>(m: Map<K, V>, key: K) -> i64 {
    // key.hash() 与 == 的分派载体？
    return -1
}
```

**涉及条款**：本卷 §1.2（`Comparable`/`Equatable`/`Numeric` 约束、自动合成 `==`/`.hash()`）、§3.1.2（字典传递单份机器码）、§3.2（八元组）。

**问题分析**：S2-GAP-6 的八元组（`size/align/copy/drop/retain/release/trace/barrier_flag`）经 V7 核验对**内存管理协议**完备，但 `sort` 在 Debug 单份机器码下执行 `v[j] < v[j+1]` 需要 `T` 的比较函数指针——八元组中没有；`Map<K,V>.insert` 需要 `K` 的 `hash`/`eq` 函数指针——也没有。`@operator` 绑定的方法（§1.2）与 trait bound 方法的调用在字典模式下**没有任何分派载体**。经典解法是每 trait bound 一张 witness table（方法字典）随调用隐式传入——这正是「字典传递」一词的本义，但本卷只规范了**类型**字典（JnTypeDict），未规范**约束**字典。后果：要么字典模式对带 bound 的泛型不可用（§3.1.2「值类型泛型默认采用字典传递」的承诺对 `sort`/`Map` 落空），要么实现者各自发明、与 `Comparable` 等约束的合成底座（core/01 §8 `Eq`/`Ord`/`Hash` 白盒）脱节。

**修复建议**：§3.2 增补「**约束字典（JnWitnessDict）**」条款：每个 trait bound 对应一张按方法声明序排列的函数指针表（含自动合成方法的合成体地址），与 JnTypeDict 配对传入；`TrivialCopy` 类型的 `==` 可由编译器合成按位比较填入。同时明确：单态化模式下 witness 全部静态内联，双模式逐指令等价不变式（§3.2 末段）的适用范围声明为「内存管理事件」并扩一句「方法分派目标两模式同一（静态直调 vs witness 间调）」。

### 🟠-4 泛型形参 `T` 在定义处的所有权/特征判定层级缺失，与「定义处 100% 静态检查」承诺相抵

**场景代码**：

```jenny
pub fn dup<T>(x: T) -> (T, T) {
    val y = x              // ← T=TrivialCopy/SharedValue 合法；T=UniqueMove 报 E0211
    return (x, y)          // ← 定义处如何判定？
}

pub fn sink_two<T>(a: T, b: T) -> void {
    consume(own a)
    consume(own b)         // own 对 TrivialCopy 是否合法/是否多余？
}
```

**涉及条款**：本卷 §3 首段（「保证泛型函数在定义处即可完成 100% 静态类型检查」）、§4.1（五特征判定「全部可由字段递归判定」——只覆盖**具体类型**）；[core/02 §3.1.5](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（E0211 独占/共享分流）。

**问题分析**：§4.1 的判定规则回答「给定具体类型 τ，它属于哪个特征」，但**没有回答「定义处对抽象形参 T 按什么特征假设判定」**。`dup` 的 `val y = x` 在定义处：若按 UniqueMove 保守判定 → E0211 误拒 `dup<i64>` 的**定义**（连合法实例的定义都编译不过）；若按 TrivialCopy 放行 → `dup<Vec<i32>>` 实例化后 move-after-move 漏检。「定义处 100% 检查」与「特征在实例化点归类」直接相抵，规范未给出调和规则。同理 `@spin if T is SharedValue { val y = x }`（§4.2 容器实现示例）分支体内是否按收窄后的特征假设判定，也未写明——§4.2 的示例代码只有在「`@spin if` 分支体收窄特征假设」规则成立时才可编译。

**修复建议**：在 §4.1 增补「抽象形参判定层级」三条：
1. 定义处对无特征约束的 `T`，所有权操作按**最保守假设（UniqueMove）**判定：`val y = x` 拒、`own` 移交放行（移交后绑定置 Moved 照旧）；
2. `@spin if T is <特征>` 分支体内按收窄后的特征假设判定（容器实现示例即依赖此条）；
3. 实例化点对全部特征相关判定**复核**（定义处保守误拒的合法写法由 `@spin if` 分流表达，实例化点不再新增诊断——与「定义处 100%」承诺对齐为「定义处按保守假设 100% 检查」）。
另需裁定是否引入特征 bound 语法（如 `<T: TrivialCopy>`）作为定义处放行通道；若否，写明「特征分流唯一通道 = `@spin if`」。

### 🟠-5 vtable 头部无 GC 追踪/终结描述，与 §2.1「`data_ptr` 经虚表头部类型描述参与 GC 追踪」不符

**场景代码**：

```jenny
pub struct Widget { pub title: String, pub icon: *RawFrame, pub child: ^Widget? }
val w: ^dyn Drawable = my_widget      // GC 追踪 my_widget 内部的 ^Widget? 与终结 *RawFrame 的信息在哪？
```

**涉及条款**：本卷 §2.1（`^dyn` 行：「`data_ptr` 经虚表头部类型描述参与 GC 追踪」）、§2.2（vtable 头部布局）；[next/03 §2.1/§3](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)（`JnGcHeader.type_idx: u16`、trace_fn 穿透机制）。

**问题分析**：§2.2 的 vtable 头部 = `{ type_id: u64, drop_fn, size, align, 方法槽… }`：`type_id` 是 FNV-1a **哈希指纹**（不可反查字段布局），全表**没有 `trace_fn`**——而 §2.1 宣称 `^dyn` 的追踪「经虚表头部类型描述」。两边对不上。同时 `^dyn` 对象若含 `*U` 原生字段（如上 `icon: *RawFrame`），GC 回收时的终结需要 `finalize_fn`，同样无载体（`drop_fn` 按 §2.1/§2.2 是 `*dyn` 的「析构 + 原生堆释放」指针，其释放目标是**原生堆壳**；对 GC 堆对象调用它会错放堆域）。实际上 next/03 已有自洽机制：对象头 `type_idx` 查全局类型表得 trace/finalize——即追踪**根本不需要经虚表**。那么 §2.1 的措辞是把 next/03 的机制错挂到了虚表上；反之若真要求虚表承载，则 §2.2 缺 `trace_fn`/`finalize_fn` 两槽。两卷必改其一。

**修复建议**：裁定追踪/终结走对象头 `type_idx` 全局类型表（与 next/03 一致，虚表保持纯分派 + `*dyn` 析构职责），修订 §2.1 `^dyn` 行措辞为「`data_ptr` 指向的对象经对象头 `type_idx` 参与 GC 追踪」；同时明确 `*dyn` 的 `drop_fn`（析构 pointee + `jn_free_box` 原生壳）与 GC 堆对象的 finalize 是两条通道，禁止互用。

### 🟡-1 三态 `dyn` 的可空形式（`*dyn Trait?` / `^dyn Trait?`）空位表示未定义

core/01 §6 空位表只覆盖 8B 的 `*U`/函数指针；16B 胖指针的全零是否为空位未写。直接影响 V6 的消费型向下转型：`F3` 规则下 `*dyn` 因无已定义空位而归「宿主整体 Moved」（当前闭环成立），但一旦将来为 `*dyn Trait?` 定义空位（`data_ptr == 0`），own 向下转型是否可「置 null 留空槽」需同步裁定。**建议**：core/01 §6 空位表（或本卷 §2.1）补一行：三态 dyn 胖指针以 `data_ptr == 0x0` 为空位，保持 16B 零膨胀；并注明该裁定对 F3 空位特例的延伸。

### 🟡-2 vtable `type_id` 的构建期唯一性扫描未规定

§2.2 规定 `type_id = [PkgHash32 | TypeHash32]`（64 位复合 FNV-1a），但未规定碰撞防护。core/04 §1.1 对错误码同款结构已有「构建期执行全图 `TypeHash32` 唯一性扫描，静态拦截哈希碰撞」的先例——vtable `type_id` 承担向下转型判别（§2.3，O(1) 比较），碰撞 = **类型混淆（误窄化）**，属安全攸关，应享同等条款。**建议**：§2.2 补「构建期全图 type_id 唯一性扫描」一句，与 core/04 §1.1 措辞对齐。

### 🟡-3 `dyn Trait`（栈借用胖指针）的合法位置集合与 `^dyn` 的特征归类未显式划定

1. §2.1 注明 `dyn Trait`「用于函数参数」，但局部绑定（`val d: dyn Drawable = ...`）、struct 字段、容器元素是否允许未写。栈借用胖指针语义上是借用投影，若允许入字段/容器则绕过借用锚定。**建议**：声明 `IsView(dyn Trait)` 或其等价条款（禁堆驻留、禁字段、绑定寿命 ≤ 宿主），挂入 core/03 §1.1 谓词定义的 vNext 扩展。
2. §4.1 五特征表：`GcTrace` 行含 `^dyn Trait`，但 `SharedValue` 行只列 `^T`——`val b = a`（`a: ^dyn Drawable`）按 next/03 §2.2 规则 1 须 `root_rc++`，即 `^dyn ∈ SharedValue ∧ GcTrace` 与 `^T` 同。**建议**：SharedValue 行典型成员补 `^dyn Trait`（及 `*dyn Trait ∈ UniqueMove ∧ NeedsDrop` 顺带写明）。

### 🟡-4 next/03 §2.2 规则 1 与本卷 §2.3「借用绑定不动 `root_rc`」存在字面张力

next/03 §2.2 规则 1 把「模式绑定 `if x is Some(v)`」笼统列入 `root_rc++` 织入点；本卷 §2.3（脚注 5 引 core/02 附录 B）规定 `^dyn` 向下转型的借用绑定 `b` **不动** `root_rc`。推演结论：两者**语义上不冲突**——借用绑定的宿主 `elem` 在分支期被锁定存活（词法根覆盖），`b` 非新根，与「借用参数期不计数」同构；规则 1 针对的是 retain 拷贝式新根绑定。但字面上一卷说「模式绑定要 ++」、一卷说「模式绑定（向下转型）不动」，读者无法自行分辨。**建议**：next/03 §2.2 规则 1 补注「借用绑定（core/02 §4.6 三禁忌适用者）豁免，宿主根覆盖」。

### 🟡-5 §4.2 容器矩阵未覆盖 SharedValue 元素列，`pop` 的计数协议未逐点规定

1. 矩阵四格覆盖 TrivialCopy / UniqueMove / GcTrace / 托管×原生混合，但缺 `*Vec<String>`（原生堆容器 × RC 共享元素）格——其销毁路径（遍历 `release_fn`）与下标 retain（F2 三分流）由八元组可推，但矩阵自称「四种精准的内存拓扑」易读成完备枚举。**建议**：矩阵补 SharedValue 元素行，或注明「SharedValue 元素的计数义务由 §3.2 retain/release_fn 维度正交叠加，不单独成格」。
2. `pop(mut self) -> T?` 对 `T ∈ SharedValue`：是「retain 新根 + 槽位 release」（净零但有两次计数操作）还是「零计数易主」（与 own 移交同理）？core/02 F3 解包三分流说 `??`/`?` 的 some 路径 SharedValue → retain，但 pop 的槽位**腾空**语义（F1 第三类位置）意味着源槽死亡，retain+release 净零正确但非最优。**建议**：写明 pop 语义 = 槽位移交新根（零计数易主），F3 的 retain 分支只适用于「源槽仍存活」的解包场景；双模式逐指令等价不变式（§3.2）对此点照兜。

### 🟡-6 trait 包 `allow_effects` 收紧后的跨包失效传播无机制

E0506 的上限取自 trait 定义包 grant 的**编译期快照**（产物元数据）。若上游包发布新版本收紧 grant，下游已编译产物中曾合法的 impl 变为违例，只能依赖全量重建发现；产物元数据一致性校验（core/04 §5.1「模块发布时」）只覆盖单包内部。**建议**：登记为 `spindle semver-check` 的工具侧职责（与附录 B.1 E0509 归宿裁定合并处理），规范侧补一句「grant 收紧属破坏性变更，下游须重建重验」。

---

## 3. 发现汇总表

| 编号 | 严重度 | 位置 | 缺陷 | 修复建议 |
| :--- | :---: | :--- | :--- | :--- |
| 🟠-1 | 🟠 | §1.4.3/§2.1 ↔ core/04 §5.1/附录 B | `dyn` 虚调用点 effect 推导规则缺失：注入上限则纯调用方被 E0204 误拒（过度授予传染），注入 ∅ 则 E0204 漏检 | 与附录 B.2 合并裁定：方法级上限 / 显式豁免通道 / 链接期 impl 并集收窄，三选一；两卷各补明文 |
| 🟠-2 | 🟠 | §3 ↔ core/04 §5.1 | 泛型跨模块 effect 元数据形态未规定：按函数一份推导集无法表达「按实例分别推导」，E0204 在不读函数体前提下不闭合 | 产物元数据改为参数化推导 recipe（自由变量 = 类型形参特征 + 函数值形参），实例化方代入求值 |
| 🟠-3 | 🟠 | §3.1.2/§3.2 ↔ §1.2 | 字典模式缺 trait bound 方法分派载体：八元组只有内存管理协议，`Comparable`/`Hash` 等约束方法无分派通道 | §3.2 增补 JnWitnessDict（每 bound 一张方法表，自动合成方法填入）；等价不变式扩至分派目标同一 |
| 🟠-4 | 🟠 | §3 首段 ↔ §4.1 ↔ core/02 §3.1.5 | 抽象 `T` 的定义处所有权判定层级缺失，`dup<T>` 的 `val y = x` 无法判定，与「定义处 100% 检查」相抵；`@spin if` 分支收窄规则未写明 | §4.1 补判定层级三条（保守 UniqueMove / `@spin if` 收窄 / 实例化点复核）；裁定是否要特征 bound 语法 |
| 🟠-5 | 🟠 | §2.1 `^dyn` 行 ↔ §2.2 ↔ next/03 §2.1 | vtable 头部无 trace_fn/finalize_fn，「经虚表头部类型描述参与 GC 追踪」与虚表布局不符；`*dyn` drop_fn 与 GC finalize 通道混用风险 | 裁定追踪走对象头 `type_idx`（next/03 机制），修 §2.1 措辞；写明两条析构通道禁止互用 |
| 🟡-1 | 🟡 | §2.1/§2.3 ↔ core/01 §6 | 三态 dyn 的 `T?` 空位表示未定义 | 空位表补 `data_ptr == 0x0`，16B 零膨胀；同步裁定对 F3 空位特例的延伸 |
| 🟡-2 | 🟡 | §2.2 | vtable `type_id` 无碰撞防护（误窄化 = 类型混淆） | 补构建期全图唯一性扫描，对齐 core/04 §1.1 |
| 🟡-3 | 🟡 | §2.1/§4.1 | `dyn Trait` 合法位置集合未划定；`^dyn` 未列入 SharedValue 行 | 声明 `IsView(dyn Trait)` 等价条款；§4.1 补 `^dyn ∈ SharedValue ∧ GcTrace`、`*dyn ∈ UniqueMove ∧ NeedsDrop` |
| 🟡-4 | 🟡 | §2.3 ↔ next/03 §2.2 规则 1 | 「模式绑定 root_rc++」与「向下转型借用绑定不动 root_rc」字面张力 | next/03 规则 1 补借用绑定豁免注 |
| 🟡-5 | 🟡 | §4.2 ↔ core/01 §2/core/02 F3 | 矩阵缺 SharedValue 元素列；`pop` 对 SharedValue 元素的计数协议未逐点规定 | 补行或补注；写明 pop = 零计数易主，F3 retain 仅限源槽存活场景 |
| 🟡-6 | 🟡 | §1.4.3 ↔ core/04 §5.1 | 上游 grant 收紧的跨包失效传播无机制 | 登记 semver-check 工具侧职责（与附录 B.1 合并裁定），规范补「grant 收紧 = 破坏性变更」 |

---

## 4. 修复建议优先级

1. **先行（阻塞 effect 模型闭环，建议合并为一次裁定）**：🟠-1 + 附录 B.2 + 🟠-2——三者同为「推导制 × 编译期不可闭合调用边」的接口规则，分开裁定会互相返工。裁定结果需同时回写本卷 §1.4.3/§2.1/§3 与 core/04 §5.1（MVP 侧至少登记扩展点）。
2. **泛型层配套（随 vNext 泛型回归前必修）**：🟠-3（witness dict，否则字典模式对带 bound 泛型不可用）、🟠-4（抽象 T 判定层级，否则 §4.2 自带的容器示例都编译不过）。
3. **GC 接口对齐（随 next/03 dry-run 场景 4 一并处理）**：🟠-5 + 🟡-1 + 🟡-3 + 🟡-4——均为 `^dyn`/vtable/GC 追踪接口的措辞与布局对齐，改动小但跨两卷。
4. **收尾（不阻塞，随回归批次顺手落地）**：🟡-2（一行扫描条款）、🟡-5（矩阵补注 + pop 计数协议）、🟡-6（semver-check 登记，与附录 B.1 合并）。

**对附录 B 既有待裁定项的本批复核意见**：B.1（E0509 归宿）维持待裁定，本批场景未触发新证据；B.2 升级为与 🟠-1 合并裁定（证据见 🟠-1 场景）；B.3（`dyn` × `for` 放宽）维持保守禁止，V3 的多别名绕过论证在本批推演中再次成立，未见可放宽的反证。

---

## 附：本批 8 个推演场景索引

| # | 场景 | 覆盖发现/核验 |
| :--- | :--- | :--- |
| S1 | 三包链：trait 包 grant / impl 包推导 / E0506×E0204 分工 | V1、V2、🟡-6 |
| S2 | `render_dyn` 虚调用 × 纯实现 × 空 grant | 🟠-1 |
| S3 | `^v` 多别名绕过冻结（`val b = a` + 迭代期经别名结构修改） | V3 |
| S4 | `*dyn Trait` own 向下转型接管的析构路径 | V6、🟡-1 |
| S5 | `push_log<T>` 四实例（Vec3/String/`*AudioChunk`/`^Node`）× 八元组逐字段 | V7、🟠-5 |
| S6 | `for_each<T>(v, f)` 跨模块 × Net 闭包 vs 纯闭包 | V8、🟠-2 |
| S7 | `Vec<*Node>`/`Vec<String>`/`^Vec<^User>` 下标/pop/`for own` | V10、🟡-5 |
| S8 | `dup<T>` 与 `sort<T: Comparable>` 定义处判定 | 🟠-3、🟠-4 |
