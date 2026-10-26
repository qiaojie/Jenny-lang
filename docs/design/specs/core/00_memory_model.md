# Jenny 规范 · core/00：内存模型（Memory Model）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L0 安全公理层 · **总纲卷**——规范家族的入口地图与跨域一致性仲裁点
> **验证状态**：v1.0（2026-10-23 立项）；整合已裁定内容，未发现的新缺口登记于附录 B
> **计划**：[`../../../../plan/archive/memory_model_volume_plan.md`](../../../plan/archive/memory_model_volume_plan.md)
> **性质与纪律**：本卷定义域分类、跨域规则与统一词汇表；各域详细机制**不重述**，委托专卷——栈/`heap T` → [`02_ownership_and_borrowing.md`](./02_ownership_and_borrowing.md)；类型底座 → [`01_types.md`](./01_types.md)；视图 → [`03_views_and_origin.md`](./03_views_and_origin.md)；错误/parent 链 → [`04_errors_and_effects.md`](./04_errors_and_effects.md)；创建 API → [`../surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)；托管堆 → [`../../../next/specs/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md)；线程 → [`../../../next/specs/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md)；Handle/运行期借用 → [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md) §7/§8。
> **Tier 标注**：每节标注 **【MVP】**（生效，实现义务）/ **【vNext】**（候选规范，非实现依据）/ **【deferred】**（未排期）。MVP 实现义务仅来自【MVP】节。

---

## 1. 存储域总览

Jenny 的全部数据居住在**六个存储域**与一类**池化子结构**中。每个域由四个属性刻画：分配者、死亡触发、活性追踪机制、线程亲和。

| 域 | 语法/形态 | 分配者 | 死亡触发 | 活性追踪 | 线程亲和 | Tier |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **栈**（Stack） | `val`/`var` 绑定、函数帧；栈动态分配 `new stack [n]T { fill: v }` → `[]T`（vNext：alloca 替代物，返回 `Origin = {LocalFrame}` 栈视图——**零新类型构造器**，单对象用 `var`，动态尺寸用切片） | 进入词法作用域 | **词法出口**（LIFO 级联析构；动态分配帧返回时 `restore` 批量回拨） | σ 状态机（编译期，零运行期成本） | 帧私有，天然 `!Send`（借用可跨线程传址，受 Send 规则约束） | 【MVP】；栈动态分配【vNext】（专卷草案 next/07） |
| **原生独占堆**（Native Heap） | `heap T`、`heap? T` | `new heap T { … }`（`jn_alloc_box`） | **唯一所有者死亡**（出口析构 / `own` 消费 / `drop p`） | σ 状态机 + 位置级立法（core/02 §3.3） | 随所有者；`Send` 按结构归纳 | 【MVP】 |
| **Arena**（显式，`BumpArena`） | `arena T`（**16B 胖指针** `{idx, gen, obj}`，自描述借用；记号更名自 `*in(arena) T`，2026-10-24 随命名提案拍板追认） | 显式 `BumpArena` 分配（`new arena(mut a) T{...}`） | **域销毁**：`BumpArena` 值析构（`reset()` 已移除，复用 = 销毁 + 重绑定新值）；先 `gen++`，读者计数为 0 即释放全部块，否则延迟到最后一个读者释放（2026-10-26）；不执行任何析构（对象类型须 `ArenaStorable`：不需要析构、不含 `gc` 内容，2026-10-25）；对象无个体析构权 | **单所有者 + 批量借用，运行期校验**：元数据在首块头部，域销毁后只留可复用的 8B 表项（2026-10-25）；不带品牌的可空，访问前 `get()` 比较表项代际号，失效返回 `ArenaError.Invalid`；带品牌的非空，品牌作用域内直接访问（2026-10-26）；非平凡对象创建后只读、平凡对象经 `arena(mut) T` 可写且不可取视图；派生借用持域级读者计数（普通对象运行期借用的特例，根对象 = 域）；容器冻结进 arena；不带品牌的指针逃逸须 `@safe`；静态分析与品牌只用于检查消除；非空拥有字段同寿 | 域私有 `!Send`；arena 表挂执行载体 | 【vNext】（候选卷 next/04） |
| **托管堆**（Managed Heap） | `gc T`、`gc? T`、`gc(weak) T` | `new gc T{...}` 分配于 `JnGcHeapDomain` 域（非移动；分配器为实现候选） | 统一引用计数：**最后一个强引用消失即析构**；不可达的环由后备追踪回收（2026-10-26） | 对象头 `rc` + 影子帧根枚举 + 五类复合根登记（next/03 §3.2）；`weak` 侧表 ABA | **域 `!Send`**——对象与引用不得跨线程 | 【vNext】 |
| **外来内存**（Foreign / FFI） | `raw T`（C 裸指针；定名已拍板——命名统一提案；🔬 可空表示待拍板） | 外部（C `malloc` / 第三方库 / OS API） | **外部约定**（Jenny 从不自动释放外来内存） | 无——用户担保区（§2.3） | 外部约定 | 【deferred】（白盒桥接 `E0505`/`E0510` 条文骨架见 surface/02；`CStr` 溯源见 core/03 附录 A；细则随 FFI 专章回归，附录 B 第 5 条） |
| **静态区**（Static） | `static`、`@tls static` | 程序启动 | 进程终止（`@tls static`：域终止） | 编译期常量 / `shared(mode) T` 自身机制 / `@tls` 槽位 | `static` 全局共享（限常量或 `shared(mode) T`）；`@tls static` 域私有（随 Strand 迁移，`E0704` 强制分流） | `static` 常量【MVP】；`shared(mode) T`/`@tls`【vNext】 |
| **池化子结构** | `SlotBuf<T>`（MVP）/ `handle T` 句柄表（vNext） | `SlotBuf`：用户显式创建（`SlotBuf.new(cap)`，堆上定容量 + 占用位图）；`handle T`：每域一张统一句柄表，表项 `{ptr, gen, type_id, borrow}` 间接指向单独分配的对象（2026-10-25） | `take` 腾空；`invalidate` 逻辑失效（gen++）并**即时回收对象** | `SlotBuf`：占用位图；`handle T`：表项的 gen、`type_id` 校验与借用计数 | `SlotBuf`：无线程亲和特判（按结构归纳）；句柄表随域 `!Send` | `SlotBuf`【MVP】；`handle T`【vNext】 |

**裁决要点**：

1. **无全局共享可变堆**：MVP 的原生堆与 vNext 的托管域都不承担"默认跨线程共享"职责；跨线程共享只有一条通道（§7 `shared(mode) T`）。
2. **死亡确定性谱系**：词法确定性（栈/`heap T`/Arena）→ 计数当场性（`String` RC、`gc T` 统一 RC）→ 可达性回收（`gc` 环，后备追踪）→ 显式失效（`h.invalidate()`）。越靠右越晚确定，成本与灵活性递增——Jenny 的默认在谱系最左端，右移一律显式 opt-in。
3. **原生错误链是原生堆对象图**：parent 链 `ErrorNode`（core/04 §2.4）是原生堆独占树，不依赖任何 GC 机制。
4. **外来内存零元数据前提**：`raw T` 无对象头（半径限制 c，附录 B 第 4 条），Jenny 的三条元数据通道（对象头/域级侧表/编译期槽位）对其一律不适用——无计数、无析构、无活性追踪，活性与释放时机由外部约定担保；诊断构建如需追踪只能走**地址键侧表** opt-in，且必须与正常对象头方案解耦。
5. **Arena 语义分裂与栈动态分配（2026-10-23 前两轮拍板）**：原"Arena 双轨"概念解散——**栈动态分配**（原 `*in(local) T`）蒸发为零新类型的栈分配形态（`[]T` 栈视图；2026-10-24 定名为 `new stack [n]T { fill: v }`，`new` 提案 §4.1；逃逸安全由 core/03 既有公理全覆盖；专卷草案 next/07）；**显式 arena**（`arena T`）= 单所有者批量借用域。配套：E0203 从"位置禁令"精化为"寿命比较禁令"（§4.1 铁律 1）；`arena T` 记号为命名提案 P1 局部先行（2026-10-24 随提案拍板追认）。**第三轮（同日）：自引用结构困境的运行期解**——静态溯源难以表达"struct 拥有 arena 且字段持其借用"（IsView 传染误杀自包含 struct、Origin 根坍缩冻结过度），裁定 `arena T` 为 **16B 运行期校验胖指针** `{ctrl, obj}`：离开 `IsView` 家族、自引用模式零标注合法、变异互斥走控制块域级借用计数；静态 Origin 分析降级为检查消除优化。分档定位：**Handle = 细粒度个体失效（gen + 槽位复用），arena = 粗粒度批量失效（域销毁翻标志位）**，两者互补。**第四轮（同日）**：静态标注 = 检查消除优化通道（三级溯源体系 L0 推导 / L1 `from` / L2 字段锚定，next/04 §4.3–§4.6；verified-not-trusted，虚假标注 = 编译错误）。**第五轮（同日）**：`reset()` API 移除（第 18 条：域唯一死亡触发 = `BumpArena` 值析构，复用 = 销毁 + 重绑定）；非空拥有字段同寿（第 19 条：`BumpArena` 作 struct 非空拥有字段则宿主活 = arena 活）。**第六轮（2026-10-24）**：品牌参数与瘦指针拍板落地（next/04 第 20–26 条）——品牌 = token 式类型染色 `BumpArena<'a>`（`<'a>` 为品牌染色位受控例外、非生命周期参数；每求值新鲜铸造 + 调用级实例化；宿主 arena 字段写一次三件套）；品牌字段瘦存储 8B、边界 ABI 恒 16B；标注家族分工 = arena 场景品牌 / 视图场景 `from`（core/03 §3.3 deferred 维持）。第七至十二轮的修订（表项代际号取代控制块、只读化、`ArenaStorable`、可空与显式检查、单品牌宿主）见 next/04 §0.1，本段前文的 `{ctrl, obj}`、控制块与写者计数为当时措辞。
6. **创建与释放写法统一**（2026-10-24 拍板，2026-10-25 表面统一 S4 / S5 落地）：显式存储域对象的创建一律写 `new <类型头> <值>`，类型头与类型标注同形——`new heap T { … }`、`new gc T { … }`、`new shared(mode) own v`、`new handle own v`、`new arena(mut a) T { … }`、`new stack [n]T { fill: v }`，运行期选项写 `new(level: n) …`；值类型自己的构造（`Vec.new()`、`String.from_str(s)`、`BumpArena.new(cap)`）不归 `new`。提前释放一律写语句 `drop x`（= 提前执行作用域出口动作，后果由类型决定）；句柄失效写 `h.invalidate()`。规则见 [core/02 §2.2.1 / §3.4](./02_ownership_and_borrowing.md)，构造器组合矩阵见 [next/00 §1.7.1](../next/00_syntax_and_control_flow.md)。

## 2. 统一对象生命周期

### 2.1 全域统一状态机【MVP】

所有域的**绑定级**状态由同一个 σ 自动机管辖（core/02 §3）：

$$\sigma(x) \in \{\texttt{Alive},\; \texttt{Borrowed}(k),\; \texttt{MutBorrowed}(k),\; \texttt{FrozenByView}(s),\; \texttt{Moved}\}$$

转移规则（初始化 / 借用 / `mut` / `own` 消费 / 分支汇合 φ-Join / 覆写三步 / 视图冻结）对栈绑定、`heap T`、`String`、`Vec` 一致适用；vNext 的 `gc T`（`SharedValue`）、`handle T`（`TrivialCopy`）、`borrow T`（`UniqueMove`）进入同一自动机，**零状态扩展**。

### 2.2 死亡与析构【MVP + vNext】

- **析构两阶段**（core/02 §3.2）：先跑用户 `drop` 体，再按声明逆序自动析构残余字段；`heap T` 追加"释放堆壳"；Arena 对象类型不需要析构（`ArenaStorable`，2026-10-25），域销毁只释放块；`gc T` 对象在最后一个强引用消失时立即析构，不可达的环由后备追踪回收（next/03 §4、§6）；含 `gc` 的类型不得定义用户 `drop` 钩子（`E0213`，next/03 §11）。
- **死槽纪律**（core/02 §2.2，F8）：`Moved` 死槽在**移交点**置 NULL——这是 vNext 影子帧正确性的前提（旧槽残留指针会被 GC 追踪，而新主可能已释放对象）；`Alive` 绑定无置 NULL。
- **分支汇合零成本**：条件移出经 φ-Join 静态补齐 `drop`（core/02 §3.1.6），不要运行期 drop flag。

### 2.3 活性判定的静态/动态边界【MVP + vNext】

Jenny 内存模型的一条根本分界：**「能不能这么写」全静态（合法性），「那个对象还在不在」按需运行期（活性）**。

| 判定对象 | 判定方式 | 机制 |
| :--- | :--- | :--- |
| 绑定级所有权状态 | **编译期**（保守 may-分析，汇合取并） | σ 自动机；分支汇合静态补齐 |
| 运行期索引位置的逐元素所有权 | 静态**禁令** + 运行期**位图** | core/02 §3.3 第一类禁移；`SlotBuf` 占用位 |
| 共享/池化对象的 pointee 活性 | **运行期计数**（静态算不出"还有谁在用"） | `String` RC；`gc T` RC；`handle T` 表项 gen / `type_id` 校验 + 借用计数；`arena T` 表项代际号 + 域级读者计数（2026-10-25 改；原为控制块存活标志，2026-10-23 第三轮） |
| 动态类型分派（`AnyError` 载荷） | 运行期描述符 | `__jn_error_registry` 的 `drop_payload_fn` |
| 用户担保区 | 检查器信任，责任移交 | `uncheck` 围栏 / `mask [Unsafe]` / FFI |

静态算不出不是缺陷而是分层点：语言把不可判定的共享问题推给显式 opt-in 的运行期机制，静态分析只面对它注定能判定的树形所有权——这正是两阶段迭代纪律在内存模型上的投影。

## 3. 所有权特征与物理表示矩阵

### 3.1 特征四分全域适用【MVP】

`TrivialCopy` / `UniqueMove` / `SharedValue` / `NeedsDrop` 四分法（core/02 §1）按字段递归判定、零用户标注，对所有存储域的类型一致适用。传参三态（默认只读借用 / `mut` / `own`）与存储域正交（core/02 §2）。

### 3.2 表示矩阵

| 类型/域 | 物理表示 | 特征 | 计数机制 | Tier |
| :--- | :--- | :--- | :--- | :--- |
| 标量 / 纯标量 struct / `[N]i64` | 值（栈内联 / 寄存器） | `TrivialCopy` | 无 | 【MVP】 |
| `heap T` | 8B 裸指针（非空） | `UniqueMove` | 无（唯一所有者） | 【MVP】 |
| `heap? T` | 8B，`0x0` = `null` | `UniqueMove` | 无 | 【MVP】 |
| `raw T`（FFI 裸指针） | 8B 地址值；可空表示 🔬 待定 | `TrivialCopy`（可自由拷贝，区别于 `heap T`） | 无——无所有权、无析构；解引用/调外部函数须 `mask [Unsafe]`（core/04 §5.3），获取后禁逃逸出 mask 作用域 | 【deferred】 |
| `String` | 16B 三态（字面量态 / RC 堆母串 / SSO） | `SharedValue` | `0b01` 态头 `rc: u32`（原子增减，core/01 §3.2） | 【MVP】 |
| `Vec<T>` / `SlotBuf<T>` | 24B `{buf,len,cap}` / 槽位表 + 位图 | `UniqueMove` | 无 / 占用位图 | 【MVP】 |
| `str` / `[]T` / 栈闭包 | 16B `{ptr,len}` / 胖指针 | 视图（`IsView`） | 无（Origin 静态溯源） | 【MVP】 |
| `gc T` | 8B 裸指针（域内） | `SharedValue` | 对象头 `rc`：全部强引用计数（非原子，域私有，2026-10-26） | 【vNext】 |
| `gc(weak) T` | 8B `{entry_idx, gen}` | `TrivialCopy` | 侧表 ABA 代际号 | 【vNext】 |
| `handle T` | 8B `{idx: u32, gen: u32}`；`idx = u32::MAX` 内建 null；失效观测可内部写回当前槽位 | `TrivialCopy`（含 Handle 特有内建内部可变性） | 句柄表项 gen / `type_id` + 读写借用计数 | 【vNext】 |
| `arena T` | **16B 胖指针** `{idx: u32, gen: u32, obj}`（表项挂执行载体，gen 饱和即退役，2026-10-25） | `TrivialCopy` | 不带品牌的可空，`get()` 检查表项代际号，失效返回 `ArenaError.Invalid`；带品牌的非空，品牌作用域内直接访问（2026-10-26）+ 域级读者计数；只读，`arena(mut) T` 仅限平凡类型（2026-10-25）；不带品牌逃逸须 `@safe`；静态分析只用于检查消除 | 【vNext】 |
| `arena('a) T`（品牌，`BumpArena<'a>` 拥有者内） | **字段存储语境 8B**（仅 `obj`，`(idx, gen)` 由品牌拥有者给出）；加载 / 跨边界展宽为 16B，**边界 ABI 恒 16B**（next/04 §0.1 第 26 条） | `TrivialCopy` | 同 `arena T`（品牌静态校验同域，虚假品牌 = 编译错误） | 【vNext】 |
| `arena str` / `arena('a) str`（vNext） | 24B `{idx, gen, ptr, len}`；品牌字段 16B `{ptr, len}` | `TrivialCopy`、`ArenaStorable`、非视图 | 表项代际号；子串同域零拷贝；读取得 `str` 视图并持读者计数（next/04 §6.5） | 【vNext】 |
| `borrow T` | 指针 + 计数槽位（编译器可知） | `UniqueMove`，`!Copy` | 被借对象的读写借用计数 | 【vNext】 |
| `borrow(mut) T` | 同 `borrow T`（guard 物理布局属实现，移入实测档，next/05 附录 A-8，2026-10-25） | `UniqueMove`，`!Copy` | 写锁（计数 := -1，排他）；经 guard 写 `T` 须对 guard 持 `mut` / `own`（next/05 §4，候选 A） | 【vNext】 |
| `shared(mode) T` | 按 Mode（原子 RC / 锁） | `SharedValue` | 原子计数 / 锁 | 【vNext】（deferred 于 MVP） |
| `shared(mode, weak) T` | 指针，指向与强引用相同的 `[strong_rc \| weak_rc \| sync_word \| T]` 块；只经 `s.weak()` 产生 | `SharedValue` | `weak_rc` 原子计数；`upgrade()` 在 `strong_rc > 0` 时成功（next/02 §6.5） | 【vNext】 |

### 3.3 传参物理层【MVP】

统一约定（core/02 §2.6）：`mut` 传调用方位置地址；`own T` 按值移交、`own heap T` 移交 8B 指针；默认借用——`UniqueMove` 与内部地址须调用期有效的类型传地址，`x: heap T` 传 8B 指针，`TrivialCopy` 可进寄存器；要副本显式拷贝/retain。

## 4. 跨域引用规则

### 4.1 合法引用矩阵【MVP + vNext】

「谁可以持有谁」按引用者 × 被引用者裁定；✅ = 合法，❌ = 编译错误，⚠️ = 合法但须申明，🔬 = 规则存在但推演已发现缺口或尚未推演（附录 B）。本矩阵管的是**经字段 / 容器组合**的持有关系；构造器之间的**直接嵌套**（`heap heap T`、`handle gc T` 等）一律禁止，组合矩阵见 [next/00 §1.7.1](../next/00_syntax_and_control_flow.md)（2026-10-25 表面统一 S5 补 `arena` / `shared` / `borrow` 三列；2026-10-26 全量推演 G10 补“句柄载荷”“`shared` 载荷”两行与补充列表；两张矩阵除阶段 4 指针外均无 🔬 格）：

| 引用者 ↓ 持有 → | 栈值 `T` | `heap U` | `String`/`Vec` | 视图 | `gc U`（vNext） | `handle T`（vNext） | `arena T`（vNext） | `shared(mode) T`（vNext） | guard `borrow T`（vNext） |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 栈绑定 | ✅ | ✅ | ✅ | ✅（同帧，视图栈绑定） | ✅（计入 `rc`；复合根登记供后备追踪，next/03 §2.2 / §3.2） | ✅ | ✅（TrivialCopy 胖指针，next/04 §6） | ✅ | ✅ |
| 原生堆对象 `heap T` 字段 | ✅ | ✅（原生对象图，core/02 §3.3 立法） | ✅ | ❌（`E0203`） | ✅（计入 `rc`；03 卷 F-1 已随统一引用计数关闭，next/03 §2.2） | ✅ | ⚠️（不带品牌须 `@safe` 申明，带品牌无法存入非品牌宿主；访问须 `get()` 检查，next/04 §4.1 / §4.7） | ✅ | ⚠️ 逃逸警告 + `@safe` 申明（next/05 §5.2） |
| `gc T` 对象字段（vNext） | ✅ | ✅（8B 裸指针穿透，GC 追踪经 MarkStack） | ✅（GcTrace 容器穿透） | ❌（`E0215`/`E0203`） | ✅（托管字段，计入 `rc`，2026-10-26） | ✅ | ⚠️（同左；不进 `trace_fn`，next/04 §6.1） | ✅ | ❌（`E0335`，2026-10-26 RISK-1 方案 A，next/05 §5.3） |
| Arena 对象字段（vNext） | ✅ 仅 `ArenaStorable`（不需要析构、不含 `gc`；否则 `E0327`） | ❌ `E0327` | `Vec` 冻结只读（元素须 `ArenaStorable`）；`String` ❌ `E0327`，文本用 `arena str` | ✅ 源比域长寿（`E0203` 寿命比较） | ❌ `E0327`（arena 与 gc 解耦） | ✅ | ✅ | ❌ `E0327` | ❌ `E0327` |
| `static` | 仅常量 | ❌（非常量独占资源禁全局） | 仅常量 | ❌（`E0203`；静态文本用 `literal`，core/01） | ❌（域对象禁全局根，`@tls` 例外） | ❌ | ❌（域私有，next/04 §7） | ✅（全局 `static` 限常量或 `shared(mode) T`，next/02 §2.1） | ❌ |
| `@tls static`（vNext） | ✅ | ✅ | ✅ | ❌（`E0203`；静态文本用 `literal`） | ✅（引用照常计数，域结束时析构，next/03 §12） | ✅ | ⚠️（2026-10-26 放行：域局部，与 arena 表同挂堆域；不带品牌须 `@safe`，next/04 §6.1） | ✅ | ❌（`E0335`，next/05 §5.3） |
| 错误载荷（2026-10-25 限定平凡值，core/04 §2.2–§2.3） | 寄存器载荷仅 `TrivialCopy ∧ Send` 的值，≤ 8B | ❌（`E0217`；`parent` 与字符串字段所在的节点 `heap ErrorNode` 由编译器管理，除外） | `String` ✅（进节点）；`Vec` ❌（`E0217`） | ❌（`E0203`，冒泡后悬垂） | ❌（`E0217`） | ❌（`TrivialCopy` 但 `¬Send`，`E0217`） | ❌（`E0217`） | ❌（`E0217`） | ❌（`E0217`） |
| 句柄载荷 `handle T` 的 `T`（vNext，2026-10-26 补） | ✅ | ✅ | ✅ | ❌（`E0203`） | ✅（计入 `rc`；整张句柄表为复合根，next/05 A-14） | ✅ | ⚠️（不带品牌须 `@safe`，next/04 §4.7） | ✅ | ❌（`E0335`，next/05 §5.3） |
| `shared` 载荷（vNext，2026-10-26 补） | ✅ 按模式须 `Send` / `Send ∧ Sync` | ✅ 须 `Send(U)` | ✅ 按元素 | ❌（`E0704`） | ❌（`E0704`） | ❌（`E0704`） | ❌（`E0704`） | ✅ | ❌（`E0704`；`E0335` 重申） |

**补充列**（2026-10-26 全量推演 C-39）：

| 引用者 ↓ 持有 → | `gc(weak) U` | `BumpArena` | `shared(m, weak) T` | `arena str` | `raw U` |
| :--- | :-: | :-: | :-: | :-: | :-: |
| 栈绑定 | ✅ | ✅ | ✅ | ✅ | 【阶段 4】next/06（解引用须 `mask [Unsafe]`） |
| `heap T` 字段 | ✅ | ✅ | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| `gc T` 字段 | ✅（不入 `trace_fn`） | ✅（域结束时 arena 表于第 7 步释放，next/03 §12） | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| Arena 对象字段 | ✅（`ArenaStorable` 基例，next/04 §6.2） | ❌ `E0327` | ❌ `E0327` | ✅（next/04 §6.5） | 【阶段 4】 |
| `static` | ❌ `E0704` | ❌ `E0704` | ❌ `E0704`（限常量或 `shared(mode) T`） | ❌ `E0704` | 【阶段 4】 |
| `@tls static` | ✅ | ✅（2026-10-26 放行，next/04 §6.1） | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| 错误载荷 | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217`（`¬Send`） |
| 句柄载荷 | ✅ | ✅（`invalidate` 即销毁域） | ✅ | ⚠️ 同 `arena T` | 【阶段 4】 |
| `shared` 载荷 | ❌ `E0704` | ❌ `E0704` | ✅ | ❌ `E0704` | ❌ `E0704`（`¬Send`） |

**铁律**：

1. **视图不拥有**（core/03）：视图是零成本编译期借用投影，寿命严格小于 Origin 源——**不得驻留于比源更长寿的位置**（堆驻留、错误载荷、全局 `static`、`return` 给更长寿宿主均为本铁律的推论，core/03 §3.1）；**同域豁免**（vNext，2026-10-23）：`Origin = {arena}` 的引用可存入同一 arena 的对象（同寿命互指）。**注**：第三轮裁定后 `arena T` 转运行期校验胖指针、不再经视图列，本豁免的 arena 动机被吸收，原则保留给未来纯静态场景。
2. **跨域所有权不转移**：`own` 移交只发生在同一表示内部（`heap T`→`heap T`、`gc T`→`gc T`、值→值）；跨域迁移必须经显式构造（如原生对象搬入托管域 = 新分配 + 逐字段拷贝）。
3. **parent 链是原生跨对象引用特例**（core/04 §2.4）：`ErrorNode` 间以 16B `AnyError` 按值嵌套形成独占树，`into_parent` 是唯一拆链通道。
4. **外来内存双向规则**（【deferred】，FFI 专章回归时细化）：(a) Jenny 对象持 `raw T` 字段 ✅——`TrivialCopy` 值、无所有权义务，但解引用须 `mask [Unsafe]` 且指针值不得逃逸出 mask 作用域担保圈（core/04 §5.3）；(b) C 侧持 Jenny 对象地址（回调/异步写回）= 用户担保区——地址稳定性由"非移动"承诺满足（MVP 原生堆与 vNext 托管堆均非移动），**活性担保归用户**（须保证 C 侧使用期间对象存活，如保持词法绑定或持有一个已计数的强引用）；(c) 外来缓冲投影为视图（`[]u8`/`str` over C buffer）走 `Origin = {Temp_ffi}` 局部临时溯源（core/03 附录 A，随 FFI 章节回归）。

### 4.2 引用计数与复合根【vNext】

- **统一引用计数**（next/03 §2.2、§4，2026-10-26 取代原写屏障与 2-bit `HEAP_STATE`）：`gc U` 写入任何持有位置即 `rc++`，覆写按 core/02 §3.1.7 覆写三步；计数函数按类型生成。
- **复合根宿主**（next/03 §3.2，2026-10-25 由四类扩为六类，同日移除 `BumpArena` 后为五类）：栈变量（含栈闭包环境与无名复合值）、异步帧、`@tls static`、句柄表、纤程局部区（`BumpArena` 于 2026-10-25 移除）中的 `GcTrace` 复合体经 `JnGcCompositeRoot` 双链表登记；宿主清单的完备性由 [06 号推演](../tests/06_gc_root_enumeration_dry_run.md) 核验（R1–R7 已落地）。
- ~~**已知缺口** F-1 / F-2 / F-3（复合值绕过入度推进、栈复合体字段计数、两卷元素指令相反）~~：2026-10-26 随统一引用计数关闭（附录 B 第 6 条）。

## 5. 静态借用轨道（视图）【MVP】

零成本编译期借用：视图谓词 `IsView`（`str`、`[]T`、`fn(A)->B`、含视图字段的 struct）、`Origin` 溯源演算、五条封锁公理（禁堆驻留 `E0203` / 活跃期源冻结 `E0202` / 返回分层 `E0207` / 语句级临时封锁 / 栈闭包逃逸 `E0205`）——全部见 core/03，本卷只确立其定位：**这是 Jenny 借用的默认轨道，零运行期成本，覆盖全部词法可判定场景**。

容器元素下标借用（core/01 §2 元素三分流的 `UniqueMove` 分支）与借用绑定（core/02 §4）同属本轨道。

## 6. 动态借用轨道（Handle 与运行期借用）【vNext】

静态轨道理性失效率的显式承接层——现行文本见 [next/05](../next/05_handle_and_runtime_borrow.md)（源自修复方案 §7/§8 与 [04 号推演](../tests/04_handle_runtime_borrow_dry_run.md)；附录 A 已于 2026-10-25 全部拍板，附录 B 第 8 条关闭），本卷固化其内存模型定位：

1. **`handle T`**：8B `{idx: u32, gen: u32}`，索引**每域一张的统一句柄表**（表项 `{ptr, gen, type_id, borrow}`，2026-10-25 拍板）；`idx = u32::MAX` 内建 null，空值与失效值对用户不可区分，观测失效时规范化当前槽位为 null（C15）；`invalidate` 先校验后改状态：gen++、析构并即时回收对象、表项跨类型复用（`get()` 校验 `type_id`）；`get()` / `get_mut()` / `invalidate()` 的失败返回 `HandleError`（`Invalid` / `Borrowed`），有效句柄经**读写借用计数**锁定（读共享写独占）。
2. **`borrow T`**：运行期借用的首等值形态（`UniqueMove`、`!Copy`、`!Send`）；把「`T` 的借用不确定性」转化为「guard 的所有权确定性」——σ 自动机零扩展，全部出口路径（含 `?`）由级联析构机制解锁。
3. **失败语义与确定性诊断**（2026-10-25 改写）：handle 通道的失败是可处理的错误（`HandleError`）——每个操作先校验、后改状态，失败不留半改状态；普通对象通道中无法拒绝执行的隐式冲突为可恢复级故障（`RUNTIME_BORROW_VIOLATION`，core/04 §7）；诊断与错误信息携逻辑点位与句柄逻辑值（不用裸地址），调试构建记录诊断事件。
4. **显式声明制**：运行期借用必须显式标记（`rcheck(x, ...)` 围栏带对象清单，只产生读借用，2026-10-25），逃逸默认警告 + `@safe("安全性申明")` 消除；编译器不做任何静默运行期借用。
5. **健全性五条件**（方案 §8.2，2026-10-25 修订条件 1）：失败不留半改状态（handle 通道返回错误、无法拒绝者为可恢复级故障）、读写分离、计数位置编译期可知（无全民税）、锁粒度 = 根对象、层间相干性（静态知识存在处不许 fallback）。

## 7. 线程模型与跨线程共享【vNext 为主】

### 7.1 域亲和与 `Send`/`Sync`【vNext 为主，含 MVP 栈与 `String` 现状】

- **域即线程边界**：托管堆域（`JnGcHeapDomain`）、`handle T` 句柄表、Arena 均域私有——计数非原子、池域绑定线程；域内对象、句柄、`borrow T`、`arena T`、`BumpArena` 一律不得跨线程（2026-10-22 落锤；2026-10-25 列入 next/02 §5.1 判定表第 3 行，`¬Send ∧ ¬Sync`）。
- **`Send`/`Sync` 判定**（next/02 §5.1，2026-10-25 改为封闭判定）：每类类型构造点名规则；视图、域绑定类型、`raw T` 三个否定来源优先于结构归纳；`Sync` = 可被多线程同时只读访问；`Send` 是许可、交出方式由 `own` 决定。原推演缺口 F-01 / F-02 已关闭。
- **跨线程共享唯一通道**：`shared(mode) T`（原子 RC 或锁，按 Mode 裁定），归 `SharedValue`；全局 `static` 限常量或 `shared(mode) T`（`E0704` 强制分流），线程私有静态必须 `@tls static`。
- **`String` 跨线程**：`String` 为 `Send + Sync`（不可变 + `0b01` 态 RC 原子增减，core/01 §3.2 已写明，2026-10-25）。

### 7.2 同步三层诊断【vNext】

死锁与数据竞争不走 effect 推导集，走三层诊断（next/02）：编译期静态分析（`E0705` 持锁跨 `.await`、`E0706` TLS 借用跨 `.await`、`E0707` 同锁重入，静态确定仍为错误，锁序倒置降级 `W0708` 结构化警告）→ `DeterministicSim` 确定性调度枚举死锁反例 → 运行期等待图兜底；全层 `--ai-json` 结构化输出。`mask [Lock]` 是诚实防火墙（持锁动态区间闭合即截断，守卫零逃逸义务）。

## 8. 可空与空位统一表【MVP + vNext】

| 类型 | `T?` 表示 | 大小 | Tier |
| :--- | :--- | :--- | :--- |
| `heap U` / 函数指针 | 全零地址 `0x0` = `null` | 8B（零膨胀） | 【MVP】 |
| `gc U`（vNext） | `0x0` = `null` | 8B（零膨胀） | 【vNext】 |
| `bool` / 有限 `enum` | 非法位模式 | 与原类型等大 | 【MVP】 |
| `String` / `i64` 等满位宽值 | `{ tag: u8, val: T }` 宽带标签 | 按对齐拓宽 | 【MVP】 |
| `gc(weak) U`（vNext） | `upgrade() -> gc? U` 代际失配得 `null`；`gc(weak)? U` 以保留 `entry_idx` 编码 `null`（具体编码属实现，约束为零位宽膨胀，next/03 §5.1） | 8B | 【vNext】 |
| `handle T`（vNext） | **内建 null**：`idx = u32::MAX`；gen 失效是未规范化中间态，观测发现失效时将当前槽位规范化为 null；空值与失效值对用户不可区分 | 8B（零膨胀，不再另设 `handle? T`） | 【vNext】 |
| 不带品牌的 `arena T` / `arena str`（vNext） | **内建 null**：`idx = u32::MAX`；null 与域已销毁对用户不可区分，访问前 `get()` / `get_opt()`；`arena? T` 冗余（`E0331`） | 16B / 24B | 【vNext】 |
| 带品牌的 `arena('a) T`（vNext） | 本身非空；可空写 `arena('a)? T`，瘦存储以 0 表示 `null` | 8B（字段存储语境） | 【vNext】 |

空位语义铁律（core/02 §2.4）：除 **`handle T` 与不带品牌的 `arena T` / `arena str` 内建可空**这两个显式例外（next/05 §1.2、next/04 §4.1），不带 `?` 的类型编译期强制非空；访问 `T?` 必须窄化（`if p != null` / `guard ... else` / `?.` / `??`）；Handle 的空值比较与支持的可空窄化先执行观测规范化，普通拷贝、赋值、传参和存储不要求立即规范化；窄化区域锁被窄化位置（F8 窄化锁）。Handle 的失效规范化是内建内部可变性，不改变 `val` 语义，也不向用户暴露 `unsafe`。

## 9. 分层合规与引用关系

### 9.1 MVP 生效子集

栈域、原生独占堆 `heap T`、静态常量、静态借用轨道（§5 全部）、`SlotBuf`、§2/§3/§8 的通用规则——实现义务以 core/01–04 为准，本卷为入口叙述。

### 9.2 vNext 候选（非实现依据）

托管堆 `gc T` 全域、栈动态分配（next/07）与 Arena 显式借用域（next/04）、`handle T`/`borrow T`/`rcheck`、`shared(mode) T`、`@tls static`、同步三层诊断——以 next/ 各卷（03 托管堆、04 Arena、05 Handle/借用、06 域际边界草案）为准，本卷为全景定位。

### 9.3 引用关系图

```
core/00（本卷：内存模型总纲）
 ├─ core/01 类型底座（特征、表示、空位）
 ├─ core/02 所有权与借用（σ、三态、位置级立法、物理层）
 ├─ core/03 视图与溯源（静态借用轨道）
 ├─ core/04 错误与 effect（parent 链、载荷、推导事实）
 ├─ surface/03 创建 API（`new heap T{...}`、Vec、SlotBuf）
 ├─ next/03 托管堆（gc T、GC、weak、复合根）
 ├─ next/04 Arena（显式借用域 `arena T`、表项代际号、品牌）
 ├─ next/07 栈动态分配草案（`new stack` 零新类型方案）
 ├─ next/05 Handle/运行期借用（统一句柄表、读写借用锁、`borrow T`、rcheck）
 ├─ next/06 域际边界草案（跨域迁移候选提案、raw T 细则）
 ├─ next/02 并发（Send/Sync、Shared、E0704、同步三层诊断）
 ├─ next/01 Traits（gc dyn、字典传递）
 └─ 修复方案 §7/§8 + next/tests/04（Handle 史证，现行文本见 next/05）
```

冲突仲裁：同一主题在多卷出现时，专卷优先于本卷（本卷是地图不是法条）；专卷间冲突按"MVP 生效卷 > vNext 候选卷"裁决，并登记附录 B 待裁定项。

---

## 附录 A：裁定登记（指针表，内容不重复）

| 主题 | 裁定位置 |
| :--- | :--- |
| σ 状态机、own 易主、死槽移交点置 NULL、φ-Join | core/02 §2.2/§3 + 附录 A |
| 位置级立法三类位置、E0214 一码两档 | core/02 §3.3 + 修复方案 F1 |
| 字符串三态与 RC | core/01 §3.2 |
| parent 链（E0218、into_parent、24B 节点） | core/04 §2.4（规则）+ §2.2（24B 节点布局）+ 修复方案 §2 |
| 托管堆骨架（统一 RC、影子帧、后备追踪、weak ABA；2026-10-26 改） | next/03 全卷 + gc_redesign_validation_plan |
| Handle/`borrow T`（借用锁、失败返回 `HandleError`、故障分级、显式声明、!Send） | next/05 全卷（源自修复方案 §7/§8 + next/tests/04） |
| 线程分流（E0704、@tls static、Shared 通道） | next/02 §5 |
| 静态/动态可判定性边界 | 本卷 §2.3（首次落位） |

## 附录 B：待裁定项登记

**本卷整合中新发现**：

1. **跨域迁移通道未定义**：原生对象 ↔ 托管对象的显式搬迁 API（新分配 + 逐字段拷贝的具体形态）两卷均无（§4.1 铁律 2 只有原则）；候选提案已落 [next/06 Part A](../next/06_domain_boundary.md)（🔬 全节候选，待拍板）。
2. ~~**`String` RC 原子性前提未明文**~~ **已关闭（2026-10-25）**：core/01 §3.2 补写跨线程前提。
3. ~~**Arena 卷缺位**~~ **已关闭（2026-10-25）**：next/04 第七轮批量裁定后升为候选（取消控制块、派生借用按普通对象运行期借用、不带品牌逃逸须申明），next/07 同批升为候选；余项为实测项（next/04 附录第 5 条）；附录第 1 条随第九轮关闭。
4. ~~**对象元信息三通道与负偏移头泛化**~~ **已关闭（2026-10-25，next/05 §7 / C18）**：不做堆全域统一头；运行期借用计数的堆对象侧载体为 (a) 域级侧表 / (b) 类型级头部计数字两种实现候选，源码层不要求类型标记；诊断构建分配头属实现，不进规范。
5. **外来内存域缺位已补骨架、细则待 FFI 专章**：本卷 §1 域表、§3.2 表示矩阵、§4.1 铁律 4 已补外来内存行/条；遗留待裁定——(a) `raw T` 可空表示（默认可空 vs `raw T?`；定名已由命名统一提案 2026-10-24 拍板为 `raw T`）；(b) `CStr`/`Temp_ffi` 溯源细则（core/03 附录 A）；(c) 白盒桥接 `E0505`/`E0510`、`bindgen-c`、`@repr(C)` 细则（surface/02）；(d) `Send`/`Sync` 结构归纳对 `raw T` 的基例（建议默认 `!Send`，显式担保豁免——与 next/tests/02 F-02 显式否定基例同一裁定）。

**推演遗留并入**（详见 next/tests/README.md 综合报告）：

6. ~~03 卷 🔴 F-1/F-2/F-3（复合值写屏障、栈复合体字段计数、两卷指令互斥）~~——2026-10-26 关闭：统一引用计数下“复制即 `rc++`”统一覆盖（[gc 批量裁定单](../../../plan/archive/gc_batch_decisions.md)）；
7. ~~02 卷 🔴 F-01（Send 归纳漏视图）与 F-02（显式否定基例 + `¬Sync`）~~ **已关闭（2026-10-25）**：next/02 §5.1 改为封闭判定；
8. ~~Handle 裁定点 1/2、§8.5 通道拆分、`rcheck` 定名~~ **已关闭（2026-10-25）**：next/05 附录 A 全部拍板（统一句柄表、失败返回错误、两通道常开、`rcheck` 上下文关键字）。
