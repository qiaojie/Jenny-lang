# 第 06 章：内存模型总纲、公理层与联合接口表（Memory Model & Axioms）

> **短代号**：`R06` ｜ **所属篇**：第二篇 · 所有权与内存模型 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：内存模型公理层（根公理 $\Omega_1$–$\Omega_4$、元规则 $\Omega_{\text{preserve}}$ / $\Omega_{\text{strat}}$、工作公理 `A1`–`A16`、规则归属总表与联合接口表）的唯一出处，并承接存储类别全景、跨域引用矩阵、同步 `Send` / `Sync` 封闭判定与全局 `static` / `ThreadLocal` 分流；并发与 FFI 衔接条款分别随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 与 `v0.3` / `v0.4` [`C02`](../candidate/02_domain_boundary_and_ffi.md) 生效。
> **引用纪律**：本章公理层（§8–§10、附录 A）与 [`R07`](./07_storage_classes.md) 为内存模型权威法条；所有权与借用见 [`R08`](./08_ownership_and_borrowing.md)，视图与溯源见 [`R09`](./09_views_and_origin.md)，动态存储域与托管堆见 `R10`–`R13`，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 存储类别总览与引用关系

### 1.1 存储类别全景与裁决要点

Jenny 的全部数据居住在**九类存储**中（§8.1“存储类别”）：栈、异步帧、原生堆：独占、原生堆：计数、Arena、托管堆、句柄、静态区、外来内存；每类一张定义卡片（[`R07`](./07_storage_classes.md)），卡片是该类存储定义语义的唯一出处。另有 `FiberLocal`、`ThreadLocal` 两类槽，是可变全局根的访问形态（[`R07 §9.1`](./07_storage_classes.md)、[`R07 §11`](./07_storage_classes.md)）。

**存储类别与执行域分轴**：存储类别回答“谁拥有、何时死亡、靠什么证明存活”；执行域（线程亲和边界）与执行资源宿主（实际挂载运行时表的堆域或 `WorkStealing` worker）回答“在哪个载体上访问”（§6.1）。下表按存储形态给出入口概览（各行细则以 [`R07`](./07_storage_classes.md) 卡片为准）；异步帧与原生堆：计数两类见表后。

| 域 | 语法 / 形态 | 分配者 | 死亡触发 | 活性追踪 | 线程亲和 | 适用范围 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **栈**（Stack） | `val` / `var` 绑定、函数帧；栈动态分配 `new stack [n]T { fill: v }` → `mut []T`（`Origin = {LocalFrame}` 独占可变栈视图，零新类型构造器，`R10`） | 进入词法作用域 | **词法出口**（LIFO 级联析构；动态分配帧返回时 `restore` 批量回拨） | σ 状态机（编译期，零运行期成本） | 帧私有，天然 `!Send`（借用可跨线程传址，受 `Send` / `Sync` 规则约束） | `v0.2` 现行 |
| **原生独占堆**（Native Heap） | `heap T`、`heap? T` | `new heap T { … }`（`jn_alloc_box`） | **唯一所有者死亡**（出口析构 / `own` 消费 / `drop p`） | σ 状态机 + 位置级规则（[`R08 §3.3`](./08_ownership_and_borrowing.md)） | 随所有者；`Send` 按结构归纳 | `v0.2` 现行 |
| **Arena**（显式 `BumpArena`） | `arena T` / `arena(mut) T`（16B 胖指针 `{idx, gen, obj}`）、`arena str` / `arena []T` / `arena(mut) []T`（24B 胖指针 `{idx, gen, ptr, len}`） | 显式 `BumpArena` 分配（`new arena(a) T { … }`、`a.alloc_str`、`a.alloc_slice*`、`a.empty_slice`） | **域销毁**：`BumpArena` 值析构（无原地重置接口，复用即销毁后重绑定新值）；先 `gen++`，读者计数为 0 即释放全部块，否则延迟到最后一个读者释放；不执行对象析构（对象类型须 `ArenaStorable`，恒满足 `TrivialCopy ∧ ¬IsView`）；对象无个体析构权 | **单所有者 + 批量借用，运行期校验**：元数据在首块头部（含活跃读写借用侧表 `active_muts` / `active_reads` / `active_slice_reads` / `active_slice_muts`），表项存于全局分段 `ArenaTable`（单线程下 `owner_domain == current_domain` 恒成立）；全部 `arena` 族胖指针内建可空，默认轨 `get()` / `get_mut()` / `set()` 校验归属域与代际号，失效返 `ArenaError.Invalid`、借用冲突返 `ArenaError.Borrowed`（`get_opt()` 返 `null`）；无 `@safe` 直访报 `E0329`，合法 `@safe("非空理由")` 放行直访并保留运行期校验（失效报 `ARENA_STALE_ACCESS`，借用冲突报 `RUNTIME_BORROW_VIOLATION`）；`arena(mut) []T.get_mut()?` 登记 `active_slice_muts` 并返回一等 `mut []T`；可自由跨函数返回或存储（局部必死域逃逸报 `E0322`）；可写切片窄化或取只读视图报 `W0306`（`@safe` 消警）；后端检查消除纯属优化（`R11 §4`） | 域私有 `!Send`；全局表按 `owner_domain` 绑定当前载体 | `v0.2` 现行 |
| **托管堆**（Managed Heap） | `gc T`、`gc? T`、`gc(weak) T` | `new gc T { … }` 分配于 `JnGcHeapDomain` 域（非移动；分配器实现候选见 `runtime/04`） | 统一引用计数：**最后一个强引用消失即析构**；`cyclic`（默认）下不可达环由后备追踪回收；`rc_only` 下域结束跳过后备回收（Debug 第 5 步报 `GC_CYCLE_LEAK_DETECTED`，Release 第 5 步空操作，属 `A10` 受控例外，`R13 §11`） | 对象头 `rc` + 影子帧根枚举 + 五类复合根登记（`rc_only` Release 裁剪后备追踪，`R13 §3`、`§11`）；`weak` 侧表代际校验 | **域 `!Send`**——对象与引用不得跨线程 | `v0.2` 现行（同步单线程主体；并发耦合随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md)） |
| **外来内存**（Foreign / FFI） | `raw T`（C 裸指针；可空表示与细节见 [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)） | 外部（C `malloc` / 第三方库 / OS API） | **外部约定**（Jenny 从不自动释放外来内存） | 无——用户担保区（§2.3） | 外部约定（默认 `¬Send ∧ ¬Sync`） | 草案（`v0.3` / `v0.4` [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)） |
| **静态区**（Static） | `static`、`@tls static` | 程序启动（`@tls static`：域内首次访问） | 进程终止（`@tls static`：域终止） | `ThreadLocal<T>` / 并发下 `shared(mode) T` / `FiberLocal<T>` 自身机制 / `@tls` 槽位（编译期常量一律用 `const`，见 §6.2） | `static` 全局共享（限 `ThreadLocal<T>` 与并发下 `shared(mode) T` / `FiberLocal<T>`）；`@tls static` 域私有（随 `StrandSerial` 迁移，`E0704` 强制分流） | `static` 基础分流 `v0.2` 现行；`shared(mode) T` / `@tls` 随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) |
| **池化子结构** | `SlotBuf<T>` / 主柄 `handle(own) T` + 弱柄 `handle T`（统一句柄表） | `SlotBuf`：显式 `SlotBuf.new(cap)`（堆上定容量 + 占用位图）；句柄：每域一张统一句柄表，表项 `{cell, gen, type_id, borrow_rc, state}` 间接指向单独分配的对象；`new handle T { … }` 返回唯一所有权主柄 `handle(own) T`，弱柄 `handle T` 只经 `owner.weak()` 派生 | `SlotBuf` 经 `take` 腾空；**主柄析构**（出作用域、覆写、移出容器、`drop h`）使表项逻辑失效（`gen++`）：无存活 guard 时**即时回收对象**，否则延迟到最后一个 guard 归还（`Deferred`，轻微级诊断 `HANDLE_DESTROY_WITH_LIVE_GUARD`，`R12 §2`）；弱柄无销毁权 | `SlotBuf`：占用位图；句柄：表项 `gen`、`type_id` 校验与借用计数 | `SlotBuf`：按结构归纳；主柄与弱柄均 `¬Send ∧ ¬Sync`，句柄表随域 `!Send` | `v0.2` 现行 |

表中未单列的两类：

- **异步帧**（[`R07 §3`](./07_storage_classes.md)，随 `v0.4` [`C01 §1`](../candidate/01_concurrency_and_fiber.md) 生效）：`async fn` 的状态帧，打包即创建、出口释放，自创建至释放地址不变；
- **原生堆：计数**（[`R07 §5`](./07_storage_classes.md)）：`String` 堆母串（`v0.2` 现行）与 `shared(mode) T` 块（随 `v0.4` [`C01 §6`](../candidate/01_concurrency_and_fiber.md) 生效），多所有者、计数精确。

**裁决要点**：

1. **无全局共享可变堆**：原生独占堆与托管域均不承担“默认跨线程共享”职责；跨线程共享只有唯一通道 `shared(mode) T`（[`C01 §6`](../candidate/01_concurrency_and_fiber.md)）。
2. **两段死亡与死亡确定性谱系**（`A11`）：逻辑死亡（此后不得经有效路径访问）与回收（物理归还）可以分离，逻辑死亡之后的访问按 `A11` 的三种情形处理（静态不可能 / 先于访问的确定性检出 / 经存活见证且不可观察）。死亡确定性谱系由左至右依次为：词法确定性（栈、异步帧、`heap T`）→ 计数当场性（`String`、`shared` 计数、`gc T` 统一 RC）→ 可达性回收（`gc` 不可达环，后备追踪）→ 显式失效（主柄析构 / `drop h` 的 `gen++`、`BumpArena` 析构的 `gen++`）。越靠右越晚确定，成本与灵活性递增；Jenny 的默认在谱系最左端，右移一律显式 opt-in。
3. **原生错误链是原生堆对象图**：`parent` 链 `ErrorNode`（`R04 §2.4`）是原生堆独占树，不依赖任何 GC 机制。
4. **外来内存零元数据前提**：`raw T` 无对象头，Jenny 的三条元数据通道（对象头 / 域级侧表 / 编译期槽位）对其一律不适用——无计数、无析构、无活性追踪，活性与释放时机由外部约定担保；诊断构建如需追踪只能走**地址键侧表** opt-in，且必须与正常对象头方案解耦。
5. **栈动态分配与显式 Arena 定位分工**：
   - **栈动态分配**（`new stack [n]T { fill: v }` → `mut []T`，`R10`）：属于栈域的动态尺寸扩展，零新类型构造器，返回 `Origin = {LocalFrame}` 独占可变栈视图，逃逸安全由 [`R09`](./09_views_and_origin.md) 视图公理全覆盖；
   - **显式 Arena**（`BumpArena` 与 `arena` 族胖指针，`R11`）：单所有者批量借用域，为自引用结构提供零生命周期标注解——`arena T` / `arena(mut) T`（16B）与 `arena str` / `arena []T` / `arena(mut) []T`（24B）离开 `IsView` 家族，无品牌系统，活性经全局分段 `ArenaTable` 表项代际号校验，读写冲突由首块头部活跃读写侧表与域级读者计数 `KR` 保护；默认轨经 `get()` / `get_mut()` / `set()` 返回 `ArenaError`，`@safe("非空理由")` 放行直访并保留运行期校验，后端消除纯属优化。无原地重置方法，域唯一死亡触发是 `BumpArena` 值析构；`BumpArena` 作结构体非空拥有字段时与宿主同寿。与 Handle 互补：**Handle = 细粒度个体失效（代际号 + 槽位复用），Arena = 粗粒度批量失效（域销毁翻代际号）**。
6. **创建与释放写法统一**：显式存储域对象的创建一律写 `new <类型头> <值>`，类型头与类型标注同形——`new heap T { … }`、`new gc T { … }`、`new shared(mode) own *p`、`new handle T { … }`、`new arena(a) T { … }`、`new stack [n]T { fill: v }`，运行期选项写 `new(level: n) …`；值类型自身的构造（`Vec.new()`、`String.from_str(s)`、`BumpArena.new(cap)`）不归 `new`。提前释放一律写语句 `drop x`（等于提前执行作用域出口动作，后果由类型决定）；句柄销毁经主柄析构或 `drop h`。规则见 [`R08 §2.2.1`](./08_ownership_and_borrowing.md)、[`R08 §3.4`](./08_ownership_and_borrowing.md)，构造器组合矩阵见 `R02 §8`。
7. **全局 `static` 的生命期是进程**：进程正常结束时不运行全局 `static` 的析构；需要清理的资源须暴露显式关闭 API（[`R07 §9`](./07_storage_classes.md) 第 5 行）。

### 1.2 规范依赖图与冲突仲裁原则

```text
R06（本章：内存模型总纲、公理层与联合接口表）
 ├─ R07 存储类别定义语义卡片与白盒写原语（17 行卡片 + F-4 清单）
 ├─ R08 所有权、参数三态、σ 状态机与借用绑定演算
 ├─ R09 视图、Origin 溯源演算与两层视图流摘要（静态借用轨道）
 ├─ R10 栈动态分配（new stack）
 ├─ R11 Arena 批量分配域（BumpArena 与 arena 族胖指针）
 ├─ R12 句柄域与运行期借用（handle(own) / handle / borrow / rcheck）
 ├─ R13 托管堆与单线程 GC（gc T / gc(weak) / 复合根 / 域结束七步 / gc_policy）
 ├─ R02 类型系统（特征、布局、空位与构造器组合矩阵）
 ├─ R03 Trait、动态分发与泛型（dyn / 谓词封闭表 / 字典传递）
 ├─ R04 错误与 Effect（parent 链、平凡载荷、故障分级与推导事实）
 ├─ R05 模块、蓝图与内建表面（new 入口、Vec、SlotBuf、std.mem）
 ├─ C01 并发、纤程与同步共享（v0.4 候选：async fn、Send/Sync 并发扩展、shared、同步三层诊断）
 └─ C02 域际迁移通道与外来内存 raw T（v0.3 / v0.4 草案）
```

**冲突仲裁原则**：

1. **公理层优先于专卷**：本章 §8–§10、附录 A 与 [`R07`](./07_storage_classes.md) 存储类别卡片为内存模型法条。专卷机制与公理或卡片矛盾时视为规范缺陷，须走提案与规范修订流程修正，不得在专卷中另立冲突规则；
2. **导览与细则冲突时专卷优先**：本章 §1–§7 的入口叙述与跨域矩阵是总览地图，与各专卷的细则条文冲突时以专卷为准，并同步修齐地图；
3. **成熟度优先**：现行正式章（`R01`–`R17`）优先于远期候选卷（[`C01`](../candidate/01_concurrency_and_fiber.md)、[`C02`](../candidate/02_domain_boundary_and_ffi.md)）。

---

## 2. 统一对象生命周期

### 2.1 全域统一状态机

所有存储类别的**绑定级**所有权状态由同一个 σ 自动机管辖（[`R08 §3`](./08_ownership_and_borrowing.md)）：

$$\sigma(x) \in \{\texttt{Alive},\; \texttt{Borrowed}(k),\; \texttt{MutBorrowed}(k),\; \texttt{FrozenByView}(s),\; \texttt{Moved}\}$$

转移规则（初始化 / 借用 / `mut` / `own` 消费 / 分支汇合 φ-Join / 覆写三步 / 视图冻结）对栈绑定、`heap T`、`String`、`Vec`、`gc T`（`SharedValue`）、`handle(own) T`（`UniqueMove ∧ NeedsDrop`）、`handle T`（`TrivialCopy`）、`borrow T`（`UniqueMove`）一致适用，**零状态扩展**。

### 2.2 死亡与析构

- **析构两阶段**（[`R08 §3.2`](./08_ownership_and_borrowing.md)）：先执行用户 `drop` 钩子体，再按声明逆序自动析构残余字段；`heap T` 追加“释放堆壳”；Arena 对象类型无需析构（`ArenaStorable`），域销毁只释放块；`gc T` 对象在最后一个强引用消失时立即析构，`cyclic` 模式下不可达的环由后备追踪回收（`rc_only` 模式下跳过域结束第 2.2 步，Debug 第 5 步检出并拆边清理、Release 第 5 步置空为 `A10` 受控例外，`R13 §4`、`§6`、`§10`、`§11`）；`handle(own) T` 是 `NeedsDrop` 成员，随持有者的合成析构触发表项失效并回收对象（有存活 guard 时延迟到最后一个 guard 归还，`R12 §2`），弱柄 `handle T` 无析构动作；满足 `MayContainStrongGc` 或 `TreeOnly` 的类型不得定义用户 `drop` 钩子（`E0213`，`A12`），满足 `IsView` 的类型同样不得定义（`E0226`，`A6`）；钩子禁令的谓词汇总见 [`R07 §4`](./07_storage_classes.md) 第 13 行。
- **两段死亡**（§1.1 裁决要点 2、`A11`）：逻辑死亡与物理回收分离；回收不早于最后一个存活见证释放；计数与代际号均不回绕。
- **死槽纪律**（[`R08 §2.2`](./08_ownership_and_borrowing.md)）：`Moved` 死槽在**移交点**置 NULL（不晚于其后第一个分配安全点）——这是托管堆影子帧正确性的前提（旧槽残留指针会被 GC 追踪，而新主可能已释放对象）；`Alive` 绑定不做置 NULL。
- **分支汇合零成本**：条件移出经 φ-Join 静态补齐 `drop`（[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 6 条），不引入运行期 drop flag。

### 2.3 活性判定的静态 / 动态边界

Jenny 内存模型的根本分界：**“能不能这么写”全静态（合法性），“那个对象还在不在”按需运行期（活性）**。

| 判定对象 | 判定方式 | 机制 |
| :--- | :--- | :--- |
| 绑定级所有权状态 | **编译期**（保守 may-分析，汇合取并） | σ 状态机；分支汇合静态补齐 |
| 运行期索引位置的逐元素所有权 | 静态**禁令** + 运行期**位图** | [`R08 §3.3`](./08_ownership_and_borrowing.md) 第一类禁移；`SlotBuf` 占用位 |
| 共享 / 池化对象的 pointee 活性 | **运行期计数 / 代际校验**（静态算不出“还有谁在用”） | `String` RC；`gc T` RC；`handle(own) T` / `handle T` 表项 `gen` / `type_id` 校验 + 借用计数；`arena` 族全局表项代际号 + 域级读者计数 `KR` |
| 动态类型分派（`AnyError` 载荷） | 运行期描述符 | `__jn_error_registry` 的 `drop_payload_fn` |
| 用户担保区 | 检查器信任，责任移交 | `uncheck` 围栏 / `mask [Unsafe]` / FFI |

这条分界正是判定分层元规则 $\Omega_{\text{strat}}$ 与工作公理 `A15`（§8.3、§9.4）：可判必拒、不可判交见证、恒真可消。语言将静态不可判定的共享别名与动态生命期交由显式 opt-in 的运行期机制承担，静态分析专注处理树形所有权与词法可判定借用。

---

## 3. 所有权特征与物理表示矩阵

### 3.1 特征四分全域适用

`TrivialCopy` / `UniqueMove` / `SharedValue` / `NeedsDrop` 四分法（[`R08 §1`](./08_ownership_and_borrowing.md)）按字段递归判定、零用户标注，对所有存储类别的类型一致适用。传参三态（默认只读借用 / `mut` / `own`）与存储类别正交（[`R08 §2`](./08_ownership_and_borrowing.md)）。

### 3.2 物理表示矩阵

| 类型 / 域 | 物理表示 | 特征 | 计数 / 校验机制 | 适用范围 |
| :--- | :--- | :--- | :--- | :--- |
| 标量 / 纯标量 `struct` / `[N]i64` | 值（栈内联 / 寄存器） | `TrivialCopy` | 无 | `v0.2` 现行 |
| `heap T` | 8B 裸指针（非空） | `UniqueMove` | 无（唯一所有者） | `v0.2` 现行 |
| `heap? T` | 8B，`0x0` = `null` | `UniqueMove` | 无 | `v0.2` 现行 |
| `raw T` / `raw(mut) T`（原生指针） | $P$（64 位 8B）非空地址值；可空写 `raw? T` / `raw(mut)? T`（`0x0` 空位，$P$ 零膨胀） | `TrivialCopy`、`ArenaStorable`、`¬TreeOnly`、`¬DomainBound`、`¬Send ∧ ¬Sync`（可自由拷贝，区别于 `heap T`） | 无所有权、无析构；不自动脱壳（访问内层字段/方法报 `E0339`、`*p` 报 `E0345`）；`read`/`write`/`offset`/`byte_offset` 须在词法块 `mask [Unsafe] { ... }` 内（否则 `E0611`）；`Eq` / `Hash` / `Clone` 按地址实现 | `v0.3` 现行（`FFI-1`；C99 原生执行与 `std.ffi` 桥接随 `C02 Part B` 补齐） |
| `String` | 16B 两态（字面量态 / RC 堆串，`R02 §3`） | `SharedValue` | `0b01` 态头 `rc: u32`（原子增减，`R02 §3`） | `v0.2` 现行 |
| `Vec<T>` / `SlotBuf<T>` | 24B `{buf, len, cap}` / 槽位表 + 位图 | `UniqueMove` | 无 / 占用位图 | `v0.2` 现行 |
| `str` / `[]T` / `mut []T` / 栈闭包 / 栈 `dyn` / `mut dyn` | 16B `{ptr, len}` / 胖指针 | 视图（`IsView`；`mut []T` 与 `mut dyn` 另满足 `IsExclusiveView`） | 无（`Origin` + `Loan` 双轨静态溯源，[`R09 §3.1`](./09_views_and_origin.md)） | `v0.2` 现行 |
| `gc T` | 8B 裸指针（域内） | `SharedValue` | 对象头 `rc`：全部强引用计数（非原子，域私有） | `v0.2` 现行 |
| `gc(weak) T` | 8B `{entry_idx, gen}` | `TrivialCopy` | 弱表项代际号，到上限即退役、永不回绕（`A11`） | `v0.2` 现行 |
| `handle(own) T`（主柄） | 8B `{idx: u32, gen: u32}`，与弱柄同布局；本身非空，可空写 `handle(own)? T`（`idx = u32::MAX` 空位，8B 零膨胀）；不做观测规范化写回 | `UniqueMove ∧ NeedsDrop`（`¬TrivialCopy`，转移须写 `own`）；`¬ArenaStorable`、`¬TreeOnly`、`DomainBound`、`¬Send ∧ ¬Sync`、`MayContainStrongGc` 假（句柄表自身为第 5 类复合根，`R13 §3.2`） | 句柄表项 `gen` / `type_id` + 读写借用计数；析构时 `gen++`，有存活 guard 则 `Deferred`（`R12 §2`） | `v0.2` 现行 |
| `handle T`（弱柄） | 8B `{idx: u32, gen: u32}`；`idx = u32::MAX` 内建 `null`；失效观测可内部写回当前槽位（C15，仅弱柄） | `TrivialCopy ∧ ¬NeedsDrop`（含 Handle 特有内建内部可变性）；`ArenaStorable`、`DomainBound`、`¬Send ∧ ¬Sync`；只经 `owner.weak()` 派生 | 句柄表项 `gen` / `type_id` + 读写借用计数；无销毁权 | `v0.2` 现行 |
| `arena T` / `arena(mut) T` | 16B 胖指针 `{idx: u32, gen: u32, obj}`（32 位 12B；表项位于全局 `ArenaTable`，`gen` 饱和即退役） | `TrivialCopy`、`ArenaStorable`、非视图 | 内建可空；默认轨 `get()` / `get_mut()` / `set()` 校验归属域与代际号，失效返 `ArenaError.Invalid`、借用冲突返 `ArenaError.Borrowed`（`get_opt()` 返 `null`）；无 `@safe` 直访报 `E0329`，合法 `@safe("非空理由")` 放行直访（失效报 `ARENA_STALE_ACCESS`，冲突报 `RUNTIME_BORROW_VIOLATION`）；首块头部活跃读写侧表 + 域级读者计数 `KR`；局部必死域逃逸报 `E0322`；后端消除纯属优化（`R11 §4`） | `v0.2` 现行 |
| `arena str` | 24B `{idx, gen, ptr, len}`（32 位 16B），一切存储语境相同 | `TrivialCopy`、`ArenaStorable`、非视图 | 表项代际号；恒只读（`arena(mut) str` 报 `E0323`）；子串同域零拷贝；显式 `s.get()?` / `@safe` 下 `*s` 得 `str` 视图持读者计数；`==` 按 C15 规范化指针身份比较（`R11 §6`） | `v0.2` 现行 |
| `arena []T` / `arena(mut) []T` | 24B `{idx, gen, ptr, len}`（32 位 16B），一切存储语境相同 | `TrivialCopy`、`ArenaStorable`、非视图 | `T` 须 `ArenaStorable`（`E0327`）；`alloc_slice*` / `empty_slice` 创建、`s.at(i)` 取单元素指针；`s.get_mut()?` 整段登记 `active_slice_muts` 并返回一等 `mut []T`（自身写免逐元素检查点，所有其他读写入口按字节区间反向求交 `active_slice_muts`）；可写切片窄化或借只读 `[]T` 报 `W0306`（`@safe` 消警，`R11 §6`） | `v0.2` 现行 |
| `borrow T` | 指针 + 计数槽位（编译器可知；具体物理布局属实现） | `UniqueMove`、`!Copy` | 被借对象的读写借用计数 | `v0.2` 现行 |
| `borrow(mut) T` | 同 `borrow T` | `UniqueMove`、`!Copy` | 写锁（计数 := `-1`，排他）；经 guard 写 `T` 须对 guard 持 `mut` / `own`（`R12 §4`） | `v0.2` 现行 |
| `shared(mode) T` | 按 Mode（原子 RC / 锁） | `SharedValue` | 原子计数 / 锁 | 候选（`v0.4` [`C01 §6`](../candidate/01_concurrency_and_fiber.md)） |
| `shared(mode, weak) T` | 指针，指向与强引用相同的 `[strong_rc \| weak_rc \| sync_word \| T]` 块；只经 `s.weak()` 产生 | `SharedValue` | `weak_rc` 原子计数；`upgrade()` 在 `strong_rc > 0` 时经条件原子递增成功（[`C01 §6.5`](../candidate/01_concurrency_and_fiber.md)） | 候选（`v0.4` [`C01 §6.5`](../candidate/01_concurrency_and_fiber.md)） |

### 3.3 传参物理层

统一约定（[`R08 §2.6`](./08_ownership_and_borrowing.md)）：`mut` 传调用方位置地址；`own T` 按值移交、`own heap T` 移交 8B 指针；默认借用——`UniqueMove` 与内部地址须调用期有效的类型传地址，`x: heap T` 传 8B 指针，`TrivialCopy` 可进寄存器，`x: String` 按 16B 值传入（零计数位模式副本，字符由调用方实参保活）；要副本须显式拷贝或 retain。

---

## 4. 跨域引用规则

### 4.1 合法引用矩阵

“谁可以持有谁”按引用者 × 被引用者裁定；✅ = 合法，❌ = 编译错误，⚠️ = 合法但须申明。本矩阵是 `A12` 受限宿主表（§9.3）与擦除载体谓词封闭表（`R03 §4`）在字段 / 容器组合上的展开，二者冲突时以 `A12` 为准；`LocalChannel<T>`、`CompletionFuture`、`CompletionSender` 不得承载 `TreeOnly` 值与视图（`A12`、[`C01 §7.1`](../candidate/01_concurrency_and_fiber.md)），未列入本矩阵。本矩阵管辖的是**经字段 / 容器组合**的持有关系；构造器之间的**直接嵌套**（如 `heap heap T`、`handle gc T`、`heap T?`）的禁止与组合规则见 `R02 §8`（`E0304` / `E0305`）。主柄 `handle(own) T` 与弱柄 `handle T` 在下表分列。

| 引用者 ↓ 持有 → | 栈值 `T` | `heap U` | `String` / `Vec` | 视图 | `gc U` | `handle(own) T`（主柄） | `handle T`（弱柄） | `arena T` | `shared(mode) T`（`v0.4`） | guard `borrow T` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 栈绑定 | ✅ | ✅ | ✅ | ✅（同帧，视图栈绑定） | ✅（计入 `rc`；复合根登记供后备追踪，`R13 §2.2` / `§3.2`） | ✅ | ✅ | ✅（`TrivialCopy` 胖指针，`R11 §6`） | ✅ | ✅ |
| 原生堆对象 `heap T` 字段 | ✅ | ✅（原生对象图，[`R08 §3.3`](./08_ownership_and_borrowing.md)） | ✅ | ❌（`E0203`） | ✅（计入 `rc`，`R13 §2.2`） | ✅ | ✅ | ✅（自由存储；局部必死域逃逸报 `E0322`，访问须 `get()?` 或 `@safe` 直访，`R11 §4`） | ✅ | ⚠️ 逃逸警告 `W0201` + `@safe` 申明（`R12 §5`） |
| `gc T` 对象字段 | ✅ | ✅（8B 裸指针穿透，GC 追踪经 MarkStack） | ✅（`GcTrace` 容器穿透） | ❌（`E0215` / `E0203`） | ✅（托管字段，计入 `rc`） | ✅（不计 `rc`，不入 `trace_fn`；父对象析构级联析构主柄，`R12 §1`） | ✅ | ✅（自由存储，同左；不进 `trace_fn`，`R11 §6`） | ✅ | ❌（`E0335`，`R12 §5`） |
| Arena 对象字段 | ✅ 仅 `ArenaStorable`（无需析构、不含 `gc`；否则 `E0327`） | ❌ `E0327` | ❌ `E0327`（`String` 与 `Vec<U>` 均需析构；文本用 `arena str`，动态列表用 `arena []T` / `arena(mut) []T`） | ❌ `E0327`（`ArenaStorable ⟹ ¬IsView`，`literal` 除外，`A12`） | ❌ `E0327`（Arena 与托管堆解耦） | ❌ `E0327`（`NeedsDrop ⟹ ¬ArenaStorable`，`R11 §6`） | ✅ | ✅ | ❌ `E0327` | ❌ `E0327` |
| `static` | ❌（`E0704`；编译期常量请改用 `const`，见 §6.2） | ❌（`E0704`；独占资源禁全局 `static`） | ❌（`E0704`；静态文本常量用 `const` + `literal`，见 §6.2） | ❌（`E0203`；静态文本常量用 `const` + `literal`，`R02 §3`） | ❌（域对象禁全局根，`@tls` 例外） | ❌（`E0704`；独占资源禁全局 `static`） | ❌ | ❌（域私有，`R11 §7`） | ✅（全局 `static` 仅允许 `ThreadLocal<T>` 及并发下 `shared(mode) T` / `FiberLocal<T>`，见 §6.2 与 [`C01 §5.2`](../candidate/01_concurrency_and_fiber.md)） | ❌ |
| `@tls static`（`v0.4`） | ✅ | ✅ | ✅ | ❌（`E0203`；静态文本用 `literal`） | ✅（引用照常计数，域结束时析构，`R13 §10`） | ✅（`DropEff` 计入声明包的 `allow_effects`，`R04 §5`） | ✅ | ✅（域局部，与 Arena 表同挂堆域；局部必死域逃逸报 `E0322`，访问须 `get()?` 或 `@safe` 直访，`R11 §4` / `§6`） | ✅ | ❌（`E0335`，`R12 §5`） |
| 错误载荷（`R04 §2.2`–`§2.3`） | 寄存器载荷仅 `TrivialCopy ∧ Send` 的值，≤ 8B | ❌（`E0217`；`parent` 与字符串字段所在的节点 `heap ErrorNode` 由编译器管理，除外） | `String` ✅（进节点）；`Vec` ❌（`E0217`） | ❌（`E0203`，冒泡后悬垂） | ❌（`E0217`） | ❌（`E0217`，非 `TrivialCopy`） | ❌（`TrivialCopy` 但 `¬Send`，`E0217`） | ❌（`E0217`） | ❌（`E0217`） | ❌（`E0217`） |
| 句柄载荷（`handle(own) T` / `handle T` 的 `T`） | ✅ | ✅ | ✅ | ❌（`E0203`） | ✅（计入 `rc`；整张句柄表为复合根，`R13 §3.2`） | ✅（载荷析构级联析构主柄） | ✅ | ✅（自由存储，局部必死域逃逸报 `E0322`，访问须 `get()?` 或 `@safe` 直访，`R11 §4`） | ✅ | ❌（`E0335`，`R12 §5`） |
| `shared` 载荷（`v0.4`） | ✅ 按模式须 `Send` / `Send ∧ Sync` | ✅ 须 `Send(U)` | ✅ 按元素 | ❌（`E0704`） | ❌（`E0704`） | ❌（`E0704`） | ❌（`E0704`） | ❌（`E0704`） | ✅ | ❌（`E0704`；`E0335` 重申） |

**补充列**：

| 引用者 ↓ 持有 → | `gc(weak) U` | `BumpArena` | `shared(m, weak) T`（`v0.4`） | `arena str` / `arena []U` / `arena(mut) []U` | `raw U` / `raw(mut) U` |
| :--- | :-: | :-: | :-: | :-: | :-: |
| 栈绑定 | ✅ | ✅ | ✅ | ✅ | ✅（`read`/`write`/`offset`/`byte_offset` 须在词法块 `mask [Unsafe]` 内，`E0611`） |
| `heap T` 字段 | ✅ | ✅ | ✅ | ✅ 同 `arena T`（访问须 `get()?` 或 `@safe` 直访，`R11 §4`） | ✅ |
| `gc T` 字段 | ✅（不入 `trace_fn`） | ✅（域结束时 Arena 表于第 7 步释放，`R13 §10`） | ✅ | ✅ 同 `arena T`（访问须 `get()?` 或 `@safe` 直访，`R11 §4`） | ✅（不入 `trace_fn`） |
| Arena 对象字段 | ✅（`ArenaStorable` 基例，`R11 §6`） | ❌ `E0327` | ❌ `E0327` | ✅（元素须 `ArenaStorable`，`R11 §6`） | ✅（`ArenaStorable` 基例） |
| `static` | ❌ `E0704` | ❌ `E0704` | ❌ `E0704`（全局 `static` 仅允许 `ThreadLocal<T>` 及并发下 `shared(mode) T` / `FiberLocal<T>`；编译期常量请改用 `const`） | ❌ `E0704` | ❌ `E0704`（`¬Send`） |
| `@tls static`（`v0.4`） | ✅ | ✅（`R11 §6`） | ✅ | ✅ 同 `arena T`（访问须 `get()?` 或 `@safe` 直访，`R11 §4`） | ✅ |
| 错误载荷 | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217` | ❌ `E0217`（`¬Send`） |
| 句柄载荷 | ✅ | ✅（持有它的主柄析构即销毁域） | ✅ | ✅ 同 `arena T`（访问须 `get()?` 或 `@safe` 直访，`R11 §4`） | ✅ |
| `shared` 载荷（`v0.4`） | ❌ `E0704` | ❌ `E0704` | ✅ | ❌ `E0704` | ❌ `E0704`（`¬Send`；封装入 `@safe_send`/`@safe_sync` 结构体除外） |

**四条铁律**：

1. **视图不拥有**（[`R09`](./09_views_and_origin.md)）：视图是零成本编译期借用投影，寿命严格小于 `Origin` 源——**不得驻留于比源更长寿的位置**（堆驻留、错误载荷、全局 `static`、`return` 给更长寿宿主均为本铁律的推论，[`R09 §3.1`](./09_views_and_origin.md)）。Arena 对象不承载视图（`literal` 除外，`E0327`），Arena 内互指使用 `arena T` 胖指针。
2. **跨域所有权不转移**：`own` 移交只发生在同一表示内部（`heap T` → `heap T`、`gc T` → `gc T`、值 → 值）；跨域迁移必须经显式构造（如跨存储域移入 `heap T` 须显式拆盒 `new <域头> own *p`，见 [`R08 §2.2.1`](./08_ownership_and_borrowing.md)；整图迁移草案见 [`C02 Part A`](../candidate/02_domain_boundary_and_ffi.md)）。
3. **`parent` 链是原生跨对象引用特例**（`R04 §2.4`）：`ErrorNode` 间以 16B `AnyError` 按值嵌套形成独占树，`into_parent` 是唯一拆链通道。
4. **外来内存双向规则**（草案细则见 [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)）：(a) Jenny 对象可持有 `raw T` 字段（`TrivialCopy` 值、无所有权义务），但解引用与外部调用须在 `mask [Unsafe]` 内且指针值不得逃逸出担保作用域（`R04 §5.3`）；(b) C 侧持 Jenny 对象地址属用户担保区——地址稳定性由非移动承诺满足（`A7`），**活性担保归用户**（须保证 C 侧使用期间对象存活）；(c) 外来缓冲投影为视图走 `Origin = {Temp_ffi}` 局部临时溯源（[`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)）。

### 4.2 托管堆引用计数与复合根

- **统一引用计数**（`R13 §2.2`、`§4`）：`gc U` 写入任何持有位置即 `rc++`，覆写按 [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条覆写三步（先 `retain` 新值、写入、再 `release` 旧值）；计数函数按类型生成。
- **五类复合根宿主**（`R13 §3.2`）：栈变量（含栈闭包环境与无名复合值）、异步帧（`v0.4` [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)）、`@tls static`（`v0.4`）、句柄表、纤程局部区（`v0.4`）中的 `GcTrace` 复合体经 `JnGcCompositeRoot` 双链表登记；`BumpArena` 与托管堆完全解耦，不是复合根宿主（`R11 §7`）。

---

## 5. 静 / 动态借用轨道导览

### 5.1 静态借用轨道（视图）

零成本编译期借用：视图谓词 `IsView`（`str`、`[]T`、`mut []T`、栈 `dyn` / `mut dyn`、`fn(A) -> B`、含视图字段的聚合类型）、`Origin` 溯源演算与独占视图 `Origin` + `Loan` 双轨模型、五条封锁公理（禁超寿命驻留 `E0203` / 活跃期源冻结 `E0202` / 返回视图溯源 `E0207` / 写入 `mut` 位置视图 / 语句级临时封锁 / 栈闭包逃逸 `E0205`）以及两层视图流摘要 `FlowImpl` / `FlowContract`——全部详见 [`R09`](./09_views_and_origin.md)。本轨道是 Jenny 借用的默认轨道，零运行期成本，覆盖全部词法可判定场景。

容器元素下标借用（`R02 §2` 元素三分流的 `UniqueMove` 分支）与借用绑定演算（[`R08 §4`](./08_ownership_and_borrowing.md)）同属本轨道。

**承接公理**：本轨道由 `A3`（借用状态）、`A4`（来源）、`A5`（冻结）、`A6`（寿命）、`A7`（地址稳定）承担（§9.1）；路径分类、目标存储与地址引用定义见 §8.1。

### 5.2 动态借用轨道（Handle、Arena 与运行期借用）

**承接公理**：本轨道由 `A9`（共享边见证）、`A10`（见证持有）、`A11`（两段死亡与失效检出）、`A16`（强共享边守恒）承担（§9.2），何时交给运行期由 `A15` 决定（§9.4）。细则分归 Arena 专章 `R11` 与句柄 / 运行期借用专章 `R12`，本节固化其内存模型定位：

1. **主柄 `handle(own) T` 与弱柄 `handle T`**（`R12 §1`–`§3`）：二者同为 8B `{idx: u32, gen: u32}`，索引**每域一张的统一句柄表**（表项 `{cell, gen, type_id, borrow_rc, state}`）。**主柄**是表项与对象的唯一所有者（`UniqueMove ∧ NeedsDrop`，可空写 `handle(own)? T`）：出作用域、被覆写、从容器移除或 `drop h` 时析构——`gen++`（饱和则表项永久退役），无存活 guard 时同步析构并即时回收对象，有存活 guard 时对象延迟到最后一个 guard 归还（`Deferred`，记轻微级诊断 `HANDLE_DESTROY_WITH_LIVE_GUARD`，严格模式按可恢复级）；对象销毁没有其他入口。**弱柄**是可拷贝的世代观察者（`TrivialCopy`），`idx = u32::MAX` 内建 `null`，空值与失效值对用户不可区分，观测失效时规范化当前槽位为 `null`（C15，仅作用于弱柄）；主柄到弱柄只经显式 `owner.weak()`（无隐式退化，反向亦不成立，错位报 `E0345`）。`get()` / `get_mut()` 失败返回 `HandleError`（`Invalid` / `Borrowed`），有效句柄经**读写借用计数**锁定（读共享、写独占）；主柄存活且域未封闭时只可能得到 `Borrowed`。句柄不自动脱壳，直接访问 `T` 成员报 `E0339`，须先取 guard（[`R08 §2.5`](./08_ownership_and_borrowing.md)）。
2. **守卫 `borrow T` / `borrow(mut) T`**（`R12 §4`）：运行期借用的首等值形态（`UniqueMove`、`!Copy`、`!Send`），把“`T` 的借用不确定性”转化为“guard 的所有权确定性”——σ 自动机零扩展，全部出口路径（含 `?`）由级联析构机制解锁。
3. **Arena 双轨运行期借用**（`R11 §4`）：`arena` 族胖指针默认走显式 `get()` / `get_mut()` / `get_opt()` / `set()`（失败返 `ArenaError.Invalid` / `ArenaError.Borrowed` 或 `null`），合法 `@safe("非空理由")` 放行直访并保留运行期代际校验与活跃读写侧表 / 域读者计数 `KR` 检查（失效报 `ARENA_STALE_ACCESS`，借用冲突报 `RUNTIME_BORROW_VIOLATION`）。
4. **失败语义与确定性诊断**：Handle 与 Arena 默认轨的失败为可处理错误值（`HandleError` / `ArenaError`）——先校验、后改状态，失败不留半改状态；普通对象通道（`rcheck`）、`gc` 访问独占与 `@safe` Arena 直访中无法拒绝执行的隐式冲突为可恢复级故障（`RUNTIME_BORROW_VIOLATION`，`R04 §6`）；诊断与错误信息携带逻辑点位与逻辑句柄值（不暴露裸地址）。
5. **显式声明制（存储类别即声明）**：运行期借用的声明单位是存储类别——
   - (1) 静态类别（栈、异步帧、原生独占堆）上编译器不生成运行期借用，需要时由用户以 `rcheck(x, ...)` 围栏（带对象清单，只产生读借用）或 `borrow T` 显式开启；
   - (2) 共享类别（托管堆、Arena）的见证是该类别定义语义的一部分，写出 `gc T`、`arena T` 类型即声明接受其见证，编译器在借用点生成隐式守卫（`A9`）；
   - (3) 句柄的见证始终显式（主柄与弱柄的 `get()` / `get_mut()` 返回 guard）；guard 逃逸默认报警告 `W0201`（同函数词法可判的局部主柄派生的 guard 经块尾或 `return` 逃出主柄作用域则静态报 `E0202`），`@safe("安全性申明")` 消警；`rcheck` guard 不得逃逸出围栏块；
   - (4) 调试构建的审计报告列出全部隐式守卫点位（路径、能力、是否已消除），与 `@safe` 申明、显式 guard 点位并列，报告格式属实现。
6. **健全性五条件**（`R12 §6.1`）：失败不留半改状态、读写分离、计数位置编译期可知（无全民税）、锁粒度等于根对象、层间相干性（静态知识存在处不许 fallback）。

---

## 6. 线程亲和、`Send` / `Sync` 封闭判定与 `static` / `ThreadLocal` 分流

跨线程与跨域数据竞争的拦截保持**编译期静态硬保证**（L0），不下沉为运行期检查。特征 `Send` / `Sync` 的 trait 化表述与约束文法见 `R03 §1`；本节定义同步世界 `v0.2` 现行的 `Send` / `Sync` 封闭判定规则、全局 `static` 分流与 `ThreadLocal<T>` 规则。并发类型扩展行（`shared(mode) T`、`Fiber`、`Channel`、`SyncContext`、锁原语等）与 `@tls static` / `FiberLocal<T>` 并发分流见 [`C01 §5`](../candidate/01_concurrency_and_fiber.md) 与 [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)。

### 6.1 域亲和、`Send` / `Sync` 封闭判定表与 `DomainBound`

**域即线程边界**：托管堆域（`JnGcHeapDomain`）、句柄表（`handle(own) T` / `handle T`）与 Arena 均域私有——计数非原子、表结构绑定当前执行载体；域内对象、主柄与弱柄、`borrow T` / `borrow(mut) T`、`arena` 族胖指针与 `BumpArena` 一律 `¬Send ∧ ¬Sync`，不得跨线程。

**执行资源宿主不变式**：运行时表（托管堆、句柄表、Arena 表、`@tls static` 实例）挂在执行资源宿主上——有堆域的上下文挂在堆域，`WorkStealing` 挂在 worker；依赖 worker 局部表的状态不跨挂起点，由投递入口拦截帧 `¬Send` 与推导事实 `AllocGC`、`AllocHandle`、`AccessDomainLocal` 保证（[`C01 §2.3`](../candidate/01_concurrency_and_fiber.md)）；推导事实经擦除载体时在擦除点并入（`R03 §4`）。

**`Send` / `Sync` 四项判定原则**：

1. **封闭判定**：下表对同步世界的每一类类型构造给出 `Send` 与 `Sync` 规则（并发扩展类型由 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) 补齐）；新增类型构造必须同批补行。实现遇到无规则的构造报内部错误（规范缺口），不得按任何一路默认放行。
2. **三个否定来源，优先于一切结构归纳**：
   - **视图**：$\text{IsView}(\tau) \Rightarrow \lnot\text{Send}(\tau) \land \lnot\text{Sync}(\tau)$。视图无 retain，离开源所在的帧即悬垂；同域内借给子任务走 `fiber.scope` / `spawn_local` 协议（[`C01 §4`](../candidate/01_concurrency_and_fiber.md)）。
   - **域绑定**：值的有效性依赖所属堆域里的非原子结构（对象头计数、表项、首块头部、复合根链表），基例见下表第 3 行。
   - **外来指针**：`raw U` / `raw(mut) U`（含 `raw? U` / `raw(mut)? U`）默认否定；名义 `struct` 可用声明属性 `@safe_send("审计理由")` / `@safe_sync("审计理由")`（所在包须授予 `"Unsafe"`，否则报 `E0612`）**仅豁免直接字段（含单目标别名展开后）为 `raw`/`raw(mut)`/`raw?`/`raw(mut)?` 的默认否定**，任何非 `raw` 字段（包括 `Phantom<T>`、泛型字段 `T`、`gc U`、`handle U`、未标注的内嵌结构体）必须照常递归检查 `Send` / `Sync`。
3. **`Send` 是许可，不是传递方式**：$\text{Send}(\tau)$ 只回答“`τ` 的值能否交给另一个域”。如何交出由执行点的参数模式决定：内建投递入口接收 `own`，按值特征走 [`R08 §2.1`](./08_ownership_and_borrowing.md) 的 `own` 规则——`UniqueMove` 为所有权移交（发送方置 `Moved`，只交出指针不深拷贝），`TrivialCopy` 按位复制，`SharedValue` 为零计数移动。发送方需保留一份时先赋值得到副本（`String` / `shared` 原子 retain），再 `own` 交出副本，无隐式深拷贝。交出后跨线程仍共享的底层状态（`String` 母串、`shared` 块）必须线程安全。
4. **`Sync` 的含义**：$\text{Sync}(\tau)$ 指同一个 `τ` 值可以被多个线程**同时只读访问**。Jenny 没有跨线程裸共享引用，`Sync` 在语言让多线程共享同一值的位置被要求：`shared(readonly)` / `shared(rwlock)` 载荷（[`C01 §5.1`](../candidate/01_concurrency_and_fiber.md)）以及 `FiberScope.spawn_parallel` 的只读借用捕获（[`C01 §4`](../candidate/01_concurrency_and_fiber.md)）；全局 `static` 不承载普通编译期常量（编译期常量一律用 `const`，见 §6.2）。`Send` 与 `Sync` 分别判定，互不蕴含。

**同步世界 `Send` / `Sync` 封闭判定表**（并发扩展行见 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md)）：

| # | 类型构造 | `Send` | `Sync` |
| :-: | :--- | :--- | :--- |
| 1 | 标量、`bool`、`char`、`literal`、`String` | 是 | 是（`String` 的前提：`0b01` 态 RC 原子增减、`hash_cache` relaxed 原子读写，`R02 §3`） |
| 2 | 视图：`str`、`[]T`、`mut []T`、`fn(A) -> B`（栈接口与栈闭包）、`dyn Trait` / `mut dyn Trait`（栈胖指针）、含视图字段或载荷的聚合 | 否 | 否 |
| 3 | 域绑定：`gc U`、`gc? U`、`gc(weak) U`、`gc fn`、`gc dyn Trait`、`handle(own) U`、`handle U`（主柄与弱柄）、`borrow U`、`borrow(mut) U`、`arena U`、`arena(mut) U`、`arena str`、`arena []U`、`arena(mut) []U`、`BumpArena` | 否 | 否 |
| 4 | `raw U` / `raw(mut) U` / `raw? U` / `raw(mut)? U` | 否（默认；名义 `struct` 可用 `@safe_send("...")` 仅豁免直接 `raw` 字段，非 `raw` 字段仍递归检查） | 否（默认；名义 `struct` 可用 `@safe_sync("...")` 仅豁免直接 `raw` 字段，非 `raw` 字段仍递归检查） |
| 5 | `heap U`、`heap? U` | $\iff \text{Send}(U)$ | $\iff \text{Sync}(U)$ |
| 6 | 聚合与和类型：`struct`、元组、`[N]T`、`enum`、`T?`、`T ! E`、具名 `error`、`Phantom<T>` | 全部字段 / 元素 / 变体载荷（及 `Phantom<T>` 的 `T`）均 `Send`（`@safe_send` 结构体仅豁免直接 `raw` 字段） | 全部均 `Sync`（`@safe_sync` 结构体仅豁免直接 `raw` 字段） |
| 7 | 内建白盒容器：`Vec<T>`、`SlotBuf<T>`、`InlineBuf<T, const N>`（纯 `.jn` 标准库容器按第 6 行普通 `struct` 字段归纳） | 按元素类型实参：`Send(T)`；内部缓冲指针或定容内联数组不参与判定（仅限未被用户同名类型遮蔽的内建容器） | 按元素类型实参的 `Sync` |
| 8 | 擦除类型：`heap fn(A) -> B`、`heap dyn Trait` | 默认否；在内建投递入口的构造点逐个检查捕获项 / 具体类型，全部 `Send`，且被擦除体（闭包体；`dyn` 为该具体类型对该 trait 的全部方法实现）的推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal`，则放行 | 否（独占值，不被共享） |
| 9 | `AnyError` | 是：寄存器载荷限定 `TrivialCopy ∧ Send`（`R04 §2.2`–`§2.3`）；节点（`parent` 与 `String` / `literal` 字符串字段）为 `heap ErrorNode`，字段均 `Send`，按第 5 行可发送 | 是 |
| 10 | 泛型形参 `T` | 定义处仅当声明 `T: Send` 约束时可视为满足；实例化处检查 | 同左（`T: Sync`） |

**`DomainBound` 的封闭定义**（`A14`）：按结构归纳——上表第 3 行的域绑定类型（以及并发扩展 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) 中的 `LocalSender` / `LocalReceiver`）为基例；聚合、`heap U`、`T?`、`T ! E`、内建白盒容器按成员 / 类型实参归纳；擦除载体 `heap fn` / `heap dyn` 保守为真，构造点能证明具体内容不含域绑定值时为假；`gc fn` / `gc dyn` 恒为真；并发下的 `Fiber` 保守为真。恒有 $\text{DomainBound}(\tau) \Rightarrow \lnot\text{Send}(\tau)$。

**泛型约束与静态执行点**：

- `<T: Send>` / `<T: Sync>` 是编译器按本表推导的内建标记特征，用户不得实现或否定（`R03 §1`、`E0513`）；约束检查在泛型实例化点执行，违反报在实例化点；
- 函数接口类型不支持直接书写 `Send` 约束文法；跨线程派发闭包只经内建投递入口；
- 数据竞争自由前提（`A14`）：本表与 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) 扩展行合起来封闭；内建同步原语各自满足协议义务并登记在表；擦除点与帧构造点执行构造点证明。

### 6.2 `E0704` 跨域条款与 `const` / `static` 分流

`E0704_CROSS_DOMAIN_SEND` 的统一语义为 **“跨 `JnGcHeapDomain` 传递不满足 `Send` 的数据，或在全局共享静态声明中放入不允许的状态”**。模块级 `const` 与全局 `static` 按以下分流执行（并发下的 `shared(mode) T`、`FiberLocal<T>` 与 `@tls static` 扩展见 [`C01 §5.2`](../candidate/01_concurrency_and_fiber.md)）：

| 声明 | 允许内容 | 违者 |
| :--- | :--- | :--- |
| 编译期常量 `const` | 顶层 / `struct` / `impl` 编译期常量（`[pub \| pkg] const NAME: T = Expr`），编译期求值折叠、无运行期地址 | 非常量初值报 `E0344`；循环引用报 `E0342` |
| 全局共享 `static` | 同步基线仅允许 `ThreadLocal<T>`（须满足 `¬DomainBound(T)`，见 §6.3）；并发下另允许满足 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) 的 `shared(mode) T` 与 `FiberLocal<T>` | `E0704` / `E0713`（普通标量常量请改用 `const`） |

`static` 绑定在所有语境中均为**只读非拥有绑定**（[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 9 条、[`R07 §9`](./07_storage_classes.md) 第 2 / 7 行）：对其重赋值或 `mut` 借用报 `E0106`，`own` / `drop` 报 `E0211`。

### 6.3 `ThreadLocal<T>` 禁域绑定类型（`E0713`）与同步诊断接口

**`ThreadLocal<T>` 现行基线规则**（存储卡片见 [`R07 §9.1`](./07_storage_classes.md)）：

1. **禁止域绑定类型（`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`）**：`ThreadLocal<T>` 对应 OS 线程局部槽（`__thread` / `FlsAlloc`），与可迁移的堆域不对应。凡类型参数 `T` 满足 $\text{DomainBound}(T)$（包括 `gc U`、`gc(weak) U`、`handle(own) U`、`handle U`、`borrow U`、`arena` 族、`BumpArena` 及含它们的复合类型），一律在编译期报 **`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`**。
2. **闭环访问协议**：`ThreadLocal<T>` 采用“编译期键描述符 + 每 OS 线程一个槽”模式，仅经非 `async` 闭包 `read(fn(T) -> R)` / `write(fn(mut T) -> R)` 访问；返回类型 `R` 必须满足 $\lnot\text{IsView}(R)$（违者报 `E0709_MASKED_LOCK_ESCAPE` 变体），从结构上阻断借用逃出访问闭包；同键重入按混合取向处理（摘要可判冲突报 `E0714_LOCAL_SLOT_SAME_KEY_REENTRY`，不可判冲突在触及值前报可恢复故障 `RUNTIME_BORROW_VIOLATION`）。键自身满足 `Send ∧ Sync`（传递键只表示访问接收方当前 OS 线程自身的槽）。
3. **并发三分与同步三层诊断接口（随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效）**：`ThreadLocal<T>`、`FiberLocal<T>` 与 `@tls static` 的并发三分对比见 [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)。死锁与并发锁序诊断不进入 effect 推导集，而是采用三层递进诊断架构（编译期持锁区间分析 `E0705` / `E0707` / `W0708` + `mask [Lock]` → `DeterministicSim` 确定性调度反例 → 运行期等待图），完整规则见 [`C01 §8`](../candidate/01_concurrency_and_fiber.md)。

---

## 7. 可空与空位统一表

| 类型 | `T?` 表示 | 大小 | 适用范围 |
| :--- | :--- | :--- | :--- |
| `heap U` / `raw U` / `raw(mut) U` / 函数指针 | 全零地址 `0x0` = `null` | $P$（64 位 8B，零膨胀） | `v0.2` / `v0.3` 现行 |
| `gc U` | `0x0` = `null` | 8B（零膨胀） | `v0.2` 现行 |
| `bool` / 有限 `enum` | 非法位模式 | 与原类型等大 | `v0.2` 现行 |
| `String` / `i64` 等满位宽值 | `{ tag: u8, val: T }` 宽带标签 | 按对齐拓宽 | `v0.2` 现行 |
| `gc(weak) U` | **内建 `null`**：`entry_idx = u32::MAX`（`Default = null`）；`upgrade() -> gc? U` 空值或代际失配得 `null`，观测发现失效时按 C15 规范化当前槽位为 `null`；空值与失效值对用户不可区分（`R13 §5`） | 8B（零膨胀；`gc(weak)? U` 冗余，报 `E0353`） | `v0.2` 现行 |
| 弱柄 `handle T` | **内建 `null`**：`idx = u32::MAX`；`gen` 失效是未规范化中间态，观测发现失效时将当前槽位规范化为 `null`；空值与失效值对用户不可区分 | 8B（零膨胀；`handle? T` 冗余，报 `E0301`） | `v0.2` 现行 |
| 主柄 `handle(own) T` | 本身非空；可空写 `handle(own)? T`，以 `idx = u32::MAX` 表示 `null`（与 `heap? T` 同构：`null` 的析构、`drop`、覆写旧值、`.take()` 留下的空槽均为空操作） | 8B（零膨胀） | `v0.2` 现行 |
| `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` | **内建 `null`**：`idx = u32::MAX`；`null` 与域已销毁对用户不可区分，访问前经 `get()` / `get_opt()` 或 `@safe` 直访；`arena? T` / `arena(mut)? T` 冗余（报 `E0331`） | 16B / 24B | `v0.2` 现行 |

**空位语义铁律**（[`R08 §2.4`](./08_ownership_and_borrowing.md)、`R02 §6`）：

1. 除**弱柄 `handle T`、`gc(weak) T` 与 `arena` 族胖指针**这三类内建可空例外（`R12 §1`、`R13 §5`、`R11 §4`），不带 `?` 的类型编译期强制非空；
2. 访问 `T?` 必须经 `if p != null` / `guard p != null else` / `?.` / `??` / `is some(...)` 窄化；窄化区域锁住被窄化位置（窄化锁，[`R08 §4.3`](./08_ownership_and_borrowing.md)）；
3. 内建可空弱引用（`handle T`、`gc(weak) T`）与 `arena` 族胖指针的空值比较（`w != null` / `w == null`）仅为普通布尔判等，不改变静态类型、不加窄化锁；对其写 `is null` 报 `E0345`（`R02 §6`）；
4. 内建可空弱引用（`handle T`、`gc(weak) T`）在空值比较或读取观测发现失效时，先执行 C15 规范化将当前槽位写回 `null`（普通拷贝、赋值、传参和存储不要求立即规范化）；该规范化属内建内部可变性，不改变 `val` 语义，也不向用户暴露 `unsafe`。

---

## 8. 公理层：基本概念、根公理与元规则

### 8.1 基本概念

| 概念 | 定义 |
| :--- | :--- |
| 存储类别 | 九类：栈、异步帧、原生堆：独占、原生堆：计数、Arena、托管堆、句柄、静态区、外来内存。每类一张卡片（[`R07`](./07_storage_classes.md)） |
| 存储类别卡片 | 一类存储的定义语义，固定 17 行：定位与所有者、进入边与路径分类、创建与分配、逻辑死亡、回收、存活见证、内容稳定与写规则、静态消除条件、失效检出、强持有位置与根、承载限制、域与线程、析构与钩子、出口与拆除、诊断与故障、未决与依赖、根公理守恒证明 |
| 执行域、执行资源宿主 | 线程亲和边界；实际挂载运行时表的宿主（堆域或 `WorkStealing` worker） |
| 串行载体 | 对同一非原子状态的全部访问被 happens-before 全序化的执行单位（`ThreadPinned` 线程、`StrandSerial` 串行域、单个 worker 的一次连续执行） |
| 两段死亡 | 逻辑死亡（此后不得经有效路径访问）与回收（物理归还）可以分离 |
| 位置与路径 | 位置是一块存储的归一化描述：根、边序列、活性、读写、目标存储（[`R08 §3.5`](./08_ownership_and_borrowing.md)）。边分三种：所有权边、视图边、共享边 |
| 路径分类 | **全所有权路径**：只经所有权边；**视图路径**：最后一条非所有权边是视图边；**共享路径**：最后一条非所有权边是共享边。边种类只由所有权拓扑与存储类别决定 |
| 目标存储 | 视图的字节实际所在的存储位置，按路径终点计算：经堆间接边到达的在堆上；经 `String` 内容边到达的在静态池或 RC 堆块上（`String` 两态，`R02 §3`）；其余内联于根所在处 |
| 地址恒定 | 用户可经地址引用到达的一切存储单元自创建至逻辑死亡地址不变：同步帧槽位、异步帧槽位（含跨挂起点的无名临时值槽；帧由运行时独立分配，`Fiber` 只持帧指针）、纤程控制块与其中的 `FiberLocal` 槽、原生堆块与 `String` 字符缓冲、Arena 块、托管对象、句柄载荷对象、静态区、`ThreadLocal` 槽。**范围限定**：句柄表、Arena 表、弱侧表、`gc` 访问侧表等运行时内建表不对用户开放，可以扩容搬移（`R12 §2`），语言层与运行时一律经表项下标 `idx` 访问、不保存表项地址，不产生地址引用。语言中没有可搬移用户存储。容器扩容替换缓冲是对容器根的写入，由 `A3` / `A5`（共享路径上由 `A9`）约束 |
| 地址引用 | 不持有所有权份额或代际校验句柄、而直接保存目标存储地址的引用：视图，以及编译器为借用保存的地址（如 `async` 调用中被调帧保存的 `mut` 目标地址） |
| 根的种类 | **词法所有者根**；**见证锚定根**（guard、Arena 借用绑定、`gc` 路径借用绑定）；**不可变全局根**（`static`、`@tls static`，绑定只读）；**可变全局根**（`FiberLocal` 与 `ThreadLocal` 的槽，经键访问） |
| 强持有位置 | 持有共享存储一份所有权份额的位置（`gc` 强引用、`shared` 强引用、`String` 堆母串引用等）。它是所有权，不是见证 |
| 见证 | 运行期保证借用安全的状态：访问登记、读者计数、guard 计数、代际号、锁 |
| 树形存储 | 按所有权与终止语义划分，不按物理位置。**树形宿主**同时满足三条：(1) 有唯一所有者；(2) 在所有出口都确定地逐个运行所承载值的清理；(3) 该清理早于任何见证所依赖的运行时表（句柄表、借用侧表）的销毁。实例：栈、异步帧、`FiberLocal` / `ThreadLocal` 槽、原生独占堆。不满足任一条的是**非树宿主**：`gc` 对象、`shared` 载荷、`LocalChannel`、完成信源对（不满足 (1)：计数共享或追踪回收）；Arena 对象（不满足 (2)：域批量回收不逐个清理）；句柄载荷（不满足 (3)：句柄表是唯一所有者、第 2.1 步确定清理，但这一清理就是句柄表自身的拆除，guard 依赖的正是这张表，清理不早于它的销毁）；`@tls static`（不满足 (3)：域结束第 2.3 步析构，晚于句柄表的第 2.1 步）。[`R07`](./07_storage_classes.md) 各卡片第 11 行注明本类别归属 |
| σ 状态 | `Alive` / `Borrowed` / `MutBorrowed` / `FrozenByView` / `Moved`（[`R08 §3`](./08_ownership_and_borrowing.md)） |
| 来源 | `Origin`；令牌 `In` / `Place` / 局部 / `Temp_stmt` / `Static`（[`R09 §2`](./09_views_and_origin.md)） |
| 形参落点 | 调用方位置 / 被调方副本 / 异步帧 / 被调方所有（[`R08 §2.6`](./08_ownership_and_borrowing.md)；`async` 的 `mut` 形参落点为调用方位置） |
| 借用区间 | 调用期、绑定存活、视图 Live、循环、窄化、临界区、挂起点、闭包存活 / 汇合；`async` 调用的 `mut` 实参按 `A3`（[`R08 §4.7`](./08_ownership_and_borrowing.md)） |
| 求值事件、区间事件 | 借用的预订、激活、写入、释放在求值序列与 CFG 上的位置（[`R08 §2.1`](./08_ownership_and_borrowing.md)、[`R08 §3.1`](./08_ownership_and_borrowing.md)、[`R08 §4.7`](./08_ownership_and_borrowing.md)） |
| 挂起点 | `.await` 与隐含挂起的内建操作（通道收发、`fiber.scope` 汇合）；可能更换载体的点（帧地址不变，[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)） |
| 边界 | 调用、`mut` 写入、异步帧、容器、擦除 |
| 出口 | 正常、错误、取消、冷帧丢弃、故障展开 / 拆除、域结束 |

### 8.2 根公理

设任意目标存储单元为 $O$（承载值 $v$），任意活跃借用或引用区间为 $I$。

**$\Omega_1$　存在与守恒**

> 1. 任何访问触及 $O$ 时，$O$ 物理未回收，且 $v$ 处于构造已完成、析构未开始的完整状态；构造或析构中途的半值对用户代码不可达。唯一例外：$v$ 自身的析构钩子在执行期间可以访问 `self`。
> 2. **类型完整**：访问按 $v$ 的实际类型解释；任何引用都不得把一个存活的值当作另一类型的值访问。
> 3. 每个构造完成的值，在其生命期结束时语义清理恰好执行一次；全部所有权份额与存活见证归零之前，$O$ 的物理内存不得归还或复用。

**$\Omega_2$　观测一致性**（范围限定）

> 设 $O$ 中某位置的改写可能使某个活跃借用或视图违反 $\Omega_1$ 或 $\Omega_3$。在依赖该位置的借用区间 $I$ 内：
> - $I$ 为只读借用区间时，经其他路径改写该位置已有的值、或使 $O$ 逻辑死亡的操作，不得与 $I$ 交叠；
> - $I$ 为排他可写借用区间时，经其他别名路径读取、改写该位置已有的值、或使 $O$ 逻辑死亡的操作，不得与 $I$ 交叠。
>
> 改写不可能使任何借用或视图悬垂、越界或读到半值的别名改写，不属本公理，由 §8.4 的策略决定。

**$\Omega_3$　引用锚定**

> 地址引用 $v$（视图，或编译器为借用保存的地址，§8.1）直接持有目标存储 $S$ 的地址与范围、而不持有所有权份额或代际校验句柄时，在整个 $\text{Live}(v)$ 内：
> 1. $\text{Live}(v) \subseteq \text{Alive}(S)$；
> 2. $S$ 不发生按值物理搬移；
> 3. 访问偏移落在 $S$ 的有效已初始化边界内，且引用非空。

**$\Omega_4$　并发隔离**

> 1. 任何非原子的内存或元数据读写都只在单一串行载体上发生：对同一状态的全部访问被 happens-before 全序化。
> 2. 依赖某个载体局部表的状态，在存活或跨越挂起点期间不得迁移到另一个载体的表下解引用。

### 8.3 元规则

**$\Omega_{\text{preserve}}$　归纳保持**

> 值或引用跨越任何语言构造边界（调用、返回、`mut` 写入、异步帧打包与恢复、容器存取、泛型与擦除、各种出口）时，它在源侧对 $\Omega_1 \sim \Omega_4$ 承担的义务，必须在目标侧有承接者：静态约束传播、运行期见证，或静态拒绝跨越。

**$\Omega_{\text{strat}}$　判定分层**

> 1. **可判必拒**：在编译期（本函数词法或既有函数摘要内）可判定必然违例的，必须编译期拒绝；
> 2. **不可判交见证**：只有静态知识缺席时，才交给运行期见证或失效检出；检出先于对失效目标存储的访问，检出所读的元数据本身满足 $\Omega_1$；
> 3. **恒真可消**：编译期能证明某运行期见证所保护的性质在区间内恒成立时，可消去该见证。

### 8.4 逻辑一致性策略（不属根公理）

是否禁止不影响内存安全的别名改写，是逐项决定的设计策略。代际号回绕不在此表：Arena、句柄、`gc(weak)` 弱表的代际号到上限即退役表项、永不回绕（`A11`），因此不存在“回绕串台”这一边界。

| 项 | 策略 | 承接 |
| :--- | :--- | :--- |
| 无活跃 `mut` 借用时 `arena(mut) T` / `arena(mut) []T` 多副本单次交错写（及可写切片借出只读 `[]T` 期间的外部写入） | 允许（已接受边界；若存在同对象 / 同元素的活跃 `mut` 借用，则由 `A9` 活跃 `mut` 集合先于写入报 `RUNTIME_BORROW_VIOLATION`） | [`R07 §6`](./07_storage_classes.md) 第 7、17 行 |
| `mut` 借用对普通值的独占 | 额外禁止：保持“可写即独占”的心智模型 | `A3` |
| 锁序与死锁（`E0705`、`E0707`） | 诊断，不属内存安全 | [`C01 §8`](../candidate/01_concurrency_and_fiber.md) |

### 8.5 存储的象限

| 维度 | 取值 |
| :--- | :--- |
| C 所有者基数（谁触发死亡） | $1$ / $N$ |
| E 访问通路（别名多少） | 唯一 / 共享 |
| M 存活证明 | 静态词法 / 引用计数 / 代际与状态检出 |
| (P, T) 地址与载体 | 固定（全部存储单元均固定，P 列保留以示对照）；载体局部 / 跨线程安全 |

| 存储 | C | E | M | P | T |
| :--- | :-: | :--- | :--- | :--- | :--- |
| 栈 | 1 | 唯一 | 静态 | 固定 | — |
| 异步帧 | 1 | 唯一 | 静态 | 固定 | 视内容 |
| 原生堆：独占 | 1 | 唯一 | 静态 | 固定 | 跨线程安全 |
| 原生堆：计数 | N | 共享 | 引用计数 | 固定 | 跨线程安全 |
| Arena | 1 | 共享 | 代际检出 + 读者计数；后端可证时纯优化消除 | 固定 | 载体局部 |
| 托管堆 | N | 共享 | 引用计数 + 后备追踪 | 固定 | 载体局部 |
| 句柄 | 1 | 共享 | 代际检出 | 固定 | 载体局部 |
| 静态区 | 1 | 共享（按名，只读） | 静态（全局）/ 状态检出（`@tls`） | 固定 | 视种类 |
| `FiberLocal` 槽 | 1 | 共享（按键） | 状态检出 | 固定（控制块地址不变） | 纤程局部 |
| `ThreadLocal` 槽 | 1 | 共享（按键） | 状态检出 | 固定 | 线程局部 |
| 外来内存 | — | — | 外部契约（`A0`） | — | — |

---

## 9. 工作公理

每条工作公理给出：**陈述 → 服务的根公理与适用象限 → 卡片承接 → 推论 → 规范落点与执行**。“承接”中的“卡片”指 [`R07`](./07_storage_classes.md) 的存储类别卡片；只属于某类存储的细则只写在卡片中。工作公理是各象限（§8.5）上兑现根公理（§8.2）的充分条件。公理编号 **`A1`–`A16`** 永久稳定，严禁重编。

### 9.1 核心层

#### A1　所有权树

> 唯一所有者象限中，每个值由唯一的所有者链拥有，链首是一个根；所有权只经显式 `own` 易主，易主前后根数不变；每个值在其所有者的出口恰好析构一次。

- **服务**：$\Omega_1$；$C = 1$。
- **承接**：栈、异步帧、原生堆：独占卡片（[`R07 §2`](./07_storage_classes.md)、[`R07 §3`](./07_storage_classes.md)、[`R07 §4`](./07_storage_classes.md)）第 1、4、14 行。
- **推论**：`own` 易主净零、`Moved` 死槽置空、φ-Join 补齐析构、`E0201`、`E0211`（显式性部分为策略）。
- **规范落点与执行**：[`R08 §2.2`](./08_ownership_and_borrowing.md)、[`R08 §3.1`](./08_ownership_and_borrowing.md)；静态；`E0201`、`E0211`。

#### A2　完整性

> 任何用户代码运行时，每个可达位置要么持有完整存活的值，要么已腾空；正在构造或析构的值不可被观察。

- **服务**：$\Omega_1$ 第 1 款；构造、覆写、容器变动的瞬态。
- **推论**：覆写三步（先写新值、后析构旧值）、白盒容器先收缩边界再析构元素、构造事务（全部初始化式成功后才分配并移入）、`E0214`。
- **规范落点与执行**：[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条、[`R08 §3.2`](./08_ownership_and_borrowing.md)；静态（代码生成次序）。

#### A3　借用状态

> 被借位置在借用区间内处于 σ 的借用态：只读借用共享；`mut` 借用在唯一访问通路（静态根与全所有权路径）上独占。借用在求值时预订、在入口激活、在区间结束时退出。
>
> 跨越挂起点的 `mut` 借用（`async` 调用的 `mut` 实参）是对调用方位置的原地借用，区间从打包入帧起，到持有该借用的 `Fiber`（含经 `own` 移交后的新持有者）被消费或析构为止。

- **服务**：$\Omega_2$；$E$ = 唯一。共享路径上的别名改写由 `A9` 承担，不在本公理范围（`arena(mut)` 跨入普通 `mut` 借用后，跨共享边入口由 `A9` 首块头部活跃 `mut` 集合把关，跨入后的内部全所有权子路径由本公理把关）。被调帧保存的 `mut` 目标地址是地址引用，其地址不变由 `A7` 给出（调用方帧地址恒定），其寿命由本公理的独占区间与 `A13` 取消次序 `(a′)` 给出。
- **承接**：异步帧卡片（[`R07 §3`](./07_storage_classes.md)）第 2、3、5 行；原生堆：独占卡片（[`R07 §4`](./07_storage_classes.md)）第 7 行。
- **推论**：`f(mut a, mut a)`、`v.push_str(v.as_str())` 被拒；下标接收者的预订与激活作用于容器根；移交冷 `Fiber` 不解除独占。
- **规范落点与执行**：[`R08 §2.1`](./08_ownership_and_borrowing.md)、[`R08 §3.1`](./08_ownership_and_borrowing.md)、[`R08 §4.7`](./08_ownership_and_borrowing.md)（借用区间表）；[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)；静态；`E0106`、`E0202`。

#### A4　来源

> 每个视图的 `Origin` 覆盖它实际引用的全部存储，按路径分类计算：全所有权路径归到根；视图路径归到该视图的 `Origin`；共享路径按该类别卡片；调用边界经 `In` / `Place` 令牌映射。

- **服务**：$\Omega_3$ 第 1 款。
- **承接**：Arena 卡片（[`R07 §6`](./07_storage_classes.md)）第 6 行（Arena 借用绑定是自己的来源根）；托管堆卡片（[`R07 §7`](./07_storage_classes.md)）第 2 行（`E0215`：托管对象不派生视图）。
- **推论**：视图流规则（[`R09 §2`](./09_views_and_origin.md)、[`R09 §3.3`](./09_views_and_origin.md)–[`R09 §4.2`](./09_views_and_origin.md)）、返回视图按合法令牌溯源。
- **规范落点与执行**：[`R09 §2`](./09_views_and_origin.md)、[`R09 §3.3`](./09_views_and_origin.md)；静态；`E0203`、`E0207`、`E0215`、`E0328`。

#### A5　冻结

> 若借用路径是全所有权路径，且其根在借用区间内存活并处于冻结态，则目标在区间内存活，且其中已有的值不变。存储类别卡片可以声明追加型内部状态（只写从未分配过的字节与分配器游标，不改任何已有的值），这一声明只限内建分配器。

- **服务**：$\Omega_2$；$E$ = 唯一，只读借用。
- **承接**：Arena 卡片（[`R07 §6`](./07_storage_classes.md)）第 3、17 行（唯一的追加型内部状态声明）。
- **推论**：路径级冻结、全所有权路径上的窄化锁、`for` 迭代冻结。
- **规范落点与执行**：[`R09 §3.2`](./09_views_and_origin.md)；静态；`E0202`。

#### A6　寿命

> 视图不得驻留在比其 `Origin` 中任一来源更长寿的位置；语句级临时值不得被寿命超出本语句的位置吸收。来源的死亡按形参落点表确定。满足 `IsView` 的类型不得定义用户 `drop` 钩子。

- **服务**：$\Omega_3$ 第 1 款。
- **推论**：视图的堆驻留与静态驻留禁令、返回分层、栈闭包逃逸（`E0205`）、临界区借用不出闭包（`E0709`）、`Temp_stmt` 吸收、`new stack` 禁令；按值入帧的形参与按值复制的 `TrivialCopy` / 视图形参不作返回视图源。
- **规范落点与执行**：[`R09 §3.1`](./09_views_and_origin.md)、[`R09 §3.5`](./09_views_and_origin.md)、[`R09 §3.6`](./09_views_and_origin.md)；[`R08 §3.4`](./08_ownership_and_borrowing.md)；静态；`E0203`、`E0205`、`E0207`、`E0226`。

#### A7　地址稳定

> 用户可经地址引用到达的一切存储单元自创建至逻辑死亡地址不变（§8.1“地址恒定”，含范围限定：运行时内建表经 `idx` 访问、可扩容搬移，不在本公理范围）。地址引用（§8.1）在其 Live 内的有效性因而只取决于目标存储的存活（`A6`、`A13`）与内容稳定（`A3`、`A5`、`A9`），不另设搬移点。容器扩容替换缓冲属于对容器根的写入，不是存储单元的搬移。

- **服务**：$\Omega_3$ 第 2 款。
- **承接**：异步帧卡片（[`R07 §3`](./07_storage_classes.md)）第 1、17 行（帧由运行时独立分配，自创建至释放地址不变）；原生堆：计数卡片（[`R07 §5`](./07_storage_classes.md)）第 2 行（`String` 字符在静态池或 RC 堆块上）；`FiberLocal` 槽卡片（[`R07 §11`](./07_storage_classes.md)）第 14、17 行（纤程控制块地址不变）；原生堆：独占卡片（[`R07 §4`](./07_storage_classes.md)）第 3、17 行（扩容只经 `mut`，视图存活期容器根冻结）。
- **推论**：跨挂起点的地址引用（视图、借用绑定、被调帧保存的 `mut` 目标地址）不需要专门搬移诊断：提前释放由 `A6` / `A13` 拦截，改写源与扩容由 `A3` / `A5`（`E0202`、`E0106`）拦截，`new stack` 跨挂起点由 `A6`（`E0203`）拦截。
- **规范落点与执行**：本章 §8.1（地址恒定）；[`R07 §3`](./07_storage_classes.md)、[`R07 §5`](./07_storage_classes.md)、[`R07 §11`](./07_storage_classes.md)；[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)；运行时实现义务（帧与控制块不得按值搬移），无专属诊断码。

#### A8　空间安全

> 每次按下标或偏移的访问都落在目标的有效范围内：由静态证明保证，或由运行期检查拒绝；非空类型的值不为空，可空值须经窄化方可访问，窄化区间是借用区间。

- **服务**：$\Omega_3$ 第 3 款。窄化期间位置的稳定：全所有权路径归 `A3` / `A5`，共享路径归 `A9`。
- **规范落点与执行**：`R02 §2`、[`R08 §2.4`](./08_ownership_and_borrowing.md)、`R04 §5.3`；静态 + 运行期；`E0711`；`INDEX_OUT_OF_BOUNDS`。

### 9.2 扩展层

#### A9　共享边见证

> 若借用路径是共享路径，其最后一条共享边进入对象 O，则在借用区间内，O 须由其存储类别的见证覆盖（保活与内容稳定，按类别所需），或满足该类别的静态消除条件；否则编译期拒绝。可空窄化是借用。静态消除条件须排除区间内经别名改写 O 的一切操作，包括不运行用户代码的白盒写原语。写出共享类别的类型，即声明接受其见证。

- **服务**：$\Omega_2$；$E$ = 共享。
- **承接**：各共享类别卡片（[`R07`](./07_storage_classes.md)）第 6、7、8 行——托管堆（`KA` / `KB`，写检查点封闭集与消除规则 `E-1` 至 `E-3`，[`R07 §7`](./07_storage_classes.md)、[`R07 §12`](./07_storage_classes.md)）、Arena（域级读者计数 `KR` + 首块头部活跃读写侧表 `active_reads` / `active_slice_reads` / `active_muts` / `active_slice_muts`，跨共享边入口由本公理把关、内部全所有权子路径由 `A3` 把关）、句柄（表项借用锁，对主柄与弱柄同样适用；主柄位置锁由 `A15` 实例化）、`FiberLocal` 与 `ThreadLocal` 槽（槽状态，混合取向 `E-1′` 至 `E-3′`）、原生堆：计数（临界区借用）。
- **推论**：引理 W（见证挂在最后一个共享对象上）；赋值经共享路径时见证在右值求值之后、写入之前获取；`rcheck` guard 不得逃逸出围栏块。
- **规范落点与执行**：本章 §5.2；`R13 §8.5`；`R11 §4`；`R12 §3`–`§5`；运行期机制 + 静态消除；`E0215`、`E0329`；`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`。

#### A10　见证持有

> 每个见证由一个 σ 跟踪的持有者持有，在持有者每个运行析构的出口上恰好释放一次；持有者只能位于树形存储中。

- **服务**：$\Omega_1$（保证 `A9` 的见证终会释放）。
- **承接**：[`R07`](./07_storage_classes.md) 各卡片第 11 行列出本类别是否为非树宿主；`TreeOnly` 值不得进入非树宿主（`E0335`）。可空 guard `borrow? T` 一律不合法（`E0304` / `E0305`），不引入条件持锁的 σ 状态。
- **推论**：guard 全出口解锁；计数共享状态中不会滞留 guard；域结束时句柄表项计数必为 0（`K3-T1`）；主柄析构遇存活 guard 时对象延迟到最后一个 guard 归还，由 `A11` 承接。
- **`rc_only` Release 受控例外**：在 `gc_policy = "rc_only"` 的发布构建中，因关闭后备追踪与域结束第 2.2 / 5 步清扫，存活至域结束的不可达强引用环对象（及其内部持有的 `heap` / `Vec` / `String` 计数份额 / `handle(own)` / `BumpArena` 与非 `gc` 钩子）永不进入析构出口，登记为本公理的显式受控例外；按 `A12` / `E0335`，`TreeOnly` 显式 guard 与冷 `Fiber` 仍被静态禁止进入非树存储，`KA` / `KB` 隐式守卫仍于第 1 步全部释放，绝不滞留活跃借用锁或造成悬垂见证，核心内存安全 $\Omega_1 \sim \Omega_4$ 守恒（详见 `R13 §11`、[`R07 §7`](./07_storage_classes.md) 第 17 行）。
- **规范落点与执行**：[`R08 §3.2`](./08_ownership_and_borrowing.md)；`R13 §11`；`R12 §4`、`§5`；静态 + 代码生成；`E0335`。

#### A11　两段死亡与失效检出

> 对象逻辑死亡之后，对它的任一访问必居以下三种情形之一：
> 1. 静态不可能；
> 2. 被确定性检出，检出先于对失效目标存储的任何访问，检出所读的元数据在检出时有效；
> 3. 经仍存活的见证进行，且其结果不可被任何其他访问观察。
>
> 回收不早于最后一个见证释放。计数与代际号都不得回绕：计数越过上限即撤回并报可恢复故障，代际号到上限的表项退役、不再复用。检出时可以把被观察的槽位就地规范化为空值编码，这不改变其抽象值。

- **服务**：$\Omega_1$；$C = 1$ 且 $E$ = 共享（所有者可在外部引用仍存在时杀死对象），另含多所有者存储的弱引用。
- **承接**：Arena、句柄、`FiberLocal` / `ThreadLocal` 槽、静态区卡片（[`R07 §6`](./07_storage_classes.md)、[`R07 §8`](./07_storage_classes.md)、[`R07 §9`](./07_storage_classes.md)、[`R07 §11`](./07_storage_classes.md)）第 4、5、9 行；托管堆与原生堆：计数卡片（[`R07 §7`](./07_storage_classes.md)、[`R07 §5`](./07_storage_classes.md)）第 5、6、9 行（计数溢出与弱引用退役）。
- **推论**：主柄析构点即逻辑死亡点（`gen++`），回收点为无存活 guard 时的同一点或最后一个 guard 归还点（`Deferred`，情形 3）；弱柄与托管弱引用在观测失效时确定性检出（情形 2）并就地规范化为 `null`（主柄不写回 `null`）；句柄双窗口互补、Arena 延迟释放、表头元数据保留到域结束第 7 步；陈旧句柄与陈旧弱引用永不解析到另一个对象（$\Omega_1$ 第 2 款）。
- **规范落点与执行**：本章 §1.1（两段死亡）、§2.2；`R13 §4`、`§5`；`R11 §2`、`§3`；`R12 §2`；运行期 + 静态；`E0322`；`ArenaError`、`HandleError`；`REFCOUNT_OVERFLOW`。

#### A16　强共享边守恒

> 每个强持有位置在产生（构造的初始份额、弱引用升级成功）、复制、移交、覆写、销毁时，精确增减其目标的计数；对每个活着的共享对象，在没有进行中的递增时，计数等于指向它的活着的强持有位置数。计数越过上限时撤回本次递增并报可恢复故障，新持有位置不产生；跨线程原子计数在撤回前可能暂时多出，但只会多、不会少，不导致提前归零。由追踪回收兜底的存储中，跨越分配安全点仍活跃的强持有位置须能从根集合到达；后备追踪判定为不可达的对象集合内部，拆边只清槽、不维护计数，这些对象随后析构，不再受上述等式约束。白盒容器的内部缓冲、擦除载体、异步帧、临时值与返回值概无例外。

- **服务**：$\Omega_1$；$C = N$。
- **承接**：托管堆卡片（[`R07 §7`](./07_storage_classes.md)）第 6、10 行；原生堆：计数卡片（[`R07 §5`](./07_storage_classes.md)）第 10 行；`FiberLocal` 槽卡片（[`R07 §11`](./07_storage_classes.md)）第 10 行（纤程局部区复合根）。
- **推论**：类型驱动的 `retain` / `release` 织入、`own` 零计数易主、精确根枚举与复合根、`trace_fn` / `detach_fn` 描述符完整性；在 `gc_policy = "rc_only"` 发布构建中关闭后备追踪后，不再需要影子帧与复合根枚举义务，不可达强环对象永不拆边、其 `rc > 0` 维持不变，不破坏任何存活对象的等式（`R13 §11`）。
- **规范落点与执行**：`R13 §2.2`、`§3`、`§7`、`§11`；代码生成 + 运行时 + 描述符。

### 9.3 边界层

#### A12　边界守恒

> 值跨越调用、`mut` 写入、异步帧、容器、擦除任一边界时，它承担的 `A4`–`A11`、`A16` 义务在跨越后都有承担者：静态规则、见证，或拒绝该跨越。
> - **调用**：已验证实现的视图流不超出签名契约；
> - **异步**：视图流来源 $\subseteq \text{FrameBorrows}$；`Fiber` 存活期间只读依赖冻结、`mut` 实参独占（`A3`）；
> - **擦除**：任一类型谓词在载体上的答案不被擦除绕过；
> - **容器与宿主**：宿主不能承接某项义务时，不得承载带该义务的值。值层判定的类型（如 `Fiber`）在类型实参位置按“可能是视图”处理。

- **服务**：$\Omega_{\text{preserve}}$。
- **承接**：[`R07`](./07_storage_classes.md) 各卡片第 11 行。现行受限宿主实例：

  | 宿主 | 不得承载 | 出处 |
  | :--- | :--- | :--- |
  | `LocalChannel<T>`（`v0.4`） | 视图类型、`TreeOnly` 值 | [`R07 §3`](./07_storage_classes.md) 第 11 行；[`C01 §7.1`](../candidate/01_concurrency_and_fiber.md) |
  | `CompletionFuture` / `CompletionSender`（`v0.4`） | `TreeOnly` 值；视图按 `spawn_local` 规则（仅允许 `Static` 视图） | [`R07 §3`](./07_storage_classes.md) 第 11 行；[`C01 §3`](../candidate/01_concurrency_and_fiber.md) |
  | Arena 对象 | 视图（`literal` 除外）、需要析构的值、`gc` 强引用 | [`R07 §6`](./07_storage_classes.md) 第 11 行 |
  | `gc` 对象、句柄载荷、`shared` 载荷、`@tls static` | `TreeOnly` 值；视图按 `A6` | [`R07 §7`](./07_storage_classes.md)、[`R07 §8`](./07_storage_classes.md)、[`R07 §5`](./07_storage_classes.md)、[`R07 §9`](./07_storage_classes.md) 第 11 行 |
  | 擦除类型（`heap dyn`、`gc dyn`、`heap fn`、`gc fn`） | 含 guard 的具体类型（擦除点拒绝） | `R12 §5` |

- **推论**：`K1-T1`（[`R09 §4.1`](./09_views_and_origin.md)）、`K2-T1`（[`R09 §1.1`](./09_views_and_origin.md)）、`DomainBound` 按结构归纳且擦除载体保守为真；`spawn_local` / `spawn_parallel` 子任务闭包体属于异步上下文；满足 `MayContainStrongGc` 或 `TreeOnly` 的类型不得定义用户 `drop` 钩子（`E0213`，承接 [`R07 §4`](./07_storage_classes.md)、[`R07 §7`](./07_storage_classes.md) 第 13 行）。
- **规范落点与执行**：[`R09 §1.1`](./09_views_and_origin.md)、[`R09 §4`](./09_views_and_origin.md)；`R03 §4`；[`C01 §1`](../candidate/01_concurrency_and_fiber.md)、[`C01 §7.1`](../candidate/01_concurrency_and_fiber.md)；`R11 §6`；静态 + 描述符；`E0203`、`E0224`、`E0327`、`E0335`。

#### A13　出口

> 每种出口有确定的清理序列：局部按声明逆序同步析构（无挂起点），见证随之释放，之后才释放帧或进入域结束的下一步。清理途中发生故障时，已完成的清理项不重做，未完成的清理项不跳过。纤程终止按结构化父子次序：子任务先于父帧析构局部。

- **服务**：$\Omega_{\text{preserve}}$ + $\Omega_1$。
- **承接**：[`R07`](./07_storage_classes.md) 各卡片第 14 行；`R13 §10` 三层续点（阶段 → 工作项 → 字段展开）。
- **推论**：取消即隐式 `return`；冷帧丢弃只析构帧拥有的实参；首次可恢复故障完成当前项后继续其余项，再故障即 `FAULT_DURING_TEARDOWN`；后备追踪逐对象提交。已提交的清理项不重做；致命终止时，未完成的项按三层续点确定保留并记录诊断，不承诺所有值都完成语义清理，也不承诺内存全部归还——被保留的值按生命期未结束处理，不伪称已清理。在 `gc_policy = "rc_only"` 下域结束跳过第 2.2 步，Debug 第 5 步报 `GC_CYCLE_LEAK_DETECTED` 后拆边清理，Release 第 5 步置为空操作、残余强环按生命期未结束保留（`R13 §10`、`§11`）。
- **规范落点与执行**：[`R08 §3.2`](./08_ownership_and_borrowing.md)、[`R08 §3.4`](./08_ownership_and_borrowing.md) 第 7 条；[`C01 §1.4`](../candidate/01_concurrency_and_fiber.md)、[`C01 §11.3`](../candidate/01_concurrency_and_fiber.md)；`R13 §10`、`§11`；代码生成 + 运行时协议；`E0222`；`FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS`、`GC_CYCLE_LEAK_DETECTED`。

#### A14　域隔离

> 依赖某载体非原子状态的值（域绑定值）只在该载体上创建、访问、挂起与恢复；跨载体只经 `Send` 许可的 `own` 移交；多线程同时访问只经 `Sync` 值或同步原语。在跨越挂起点后可能更换载体的上下文中，一切跨挂起点的状态——帧字段与纤程控制块内容——都不得含域绑定值。`Send` 是许可，不是生命期证明。

- **服务**：$\Omega_4$；$T$ = 载体局部。
- **承接**：[`R07`](./07_storage_classes.md) 各卡片第 12 行；`FiberLocal` 槽卡片（[`R07 §11`](./07_storage_classes.md)）第 12 行（`WorkStealing` 中访问域绑定槽产生 `AccessDomainLocal`）。
- **推论**：同域不变式；投递入口检查（`AllocGC`、`AllocHandle`、`AccessDomainLocal`）；`ThreadLocal` 不含域绑定值；`@tls` 在 `WorkStealing` 中禁止；worker 表不跨挂起点。数据竞争自由前提为三项不变式：封闭的类型构造表、内建同步原语各自满足协议义务并登记在表、擦除点与帧构造点做构造点证明。
- **规范落点与执行**：本章 §6；[`C01 §2.1`](../candidate/01_concurrency_and_fiber.md)、[`C01 §5`](../candidate/01_concurrency_and_fiber.md)、[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)；静态（类型谓词 + 投递入口）；`E0704`、`E0713`、`E0714`。

### 9.4 判定层

#### A15　判定分层

> 一切由 `A1`–`A14`、`A16` 要求的性质：编译期可判定违例的必须编译期拒绝；只有静态知识缺席处（别名不确定、区间不可词法判定、值层性质离开构造点）才交给运行期见证或检出；运行期检出先于对失效目标存储的访问。

- **服务**：$\Omega_{\text{strat}}$。
- **承接**：[`R07`](./07_storage_classes.md) 各卡片第 8 行“证明不了时的去向”（编译期拒绝 / 显式检查 / 隐式运行期见证 / 运行期检出）。
- **推论**：`E0322`；`R12 §6.1` 条件 5（静态 `FrozenByView` / `MutBorrowed` 对象上申请冲突的运行期借用即编译错误）；同键重入可判即拒（`E0714`）；主柄位置锁边界——同函数词法可判的主柄路径（局部绑定、形参及其字段路径，不经动态下标、不经解引用）派生的具名 guard 存活期间对该路径或其持有前缀做 `drop` / `own` 移交 / 覆写，以及 guard 经块尾或 `return` 逃出局部主柄作用域，静态报 `E0202`；动态下标、`mut` 传递、形参、容器元素、结构体字段、`heap` 间接持有的主柄以及无绑定临时 guard 属静态知识缺席，交由运行期 `Deferred` 处理（`R12 §3`）。
- **规范落点与执行**：本章 §8.3（$\Omega_{\text{strat}}$）与本节；`R13 §8.5`、`R11 §4`、`R12 §6.1`。

### 9.5 公理之间的依赖

| 公理 | 依赖 | 被依赖 |
| :--- | :--- | :--- |
| `A1` | — | `A2`、`A3`、`A5`、`A10`、`A13`、`A16` |
| `A2` | `A1` | `A13` |
| `A3` | `A1`、`A7`（被调帧保存的 `mut` 目标地址） | `A5`、`A9`、`A12`、`A13` |
| `A4` | 路径分类 | `A6`、`A12` |
| `A5` | `A1`、`A3`、路径分类 | `A6` |
| `A6` | `A4`、`A5`、形参落点 | `A12` |
| `A7` | `A1`、目标存储 | `A3`、`A12` |
| `A8` | — | — |
| `A9` | `A3`、路径分类、卡片 | `A10`、`A11` |
| `A10` | `A1`、`A9` | `A11`、`A13` |
| `A11` | `A9`、`A10`、`A16` | — |
| `A12` | `A3`、`A4`、`A6`、`A7`、`A10`、`A16` | — |
| `A13` | `A1`、`A2`、`A3`、`A10` | — |
| `A14` | — | `A12` |
| `A15` | —（元规则） | 全部 |
| `A16` | `A1`、卡片 | `A9`、`A11`、`A12` |

---

## 10. 规则归属总表

“策略”指有意的设计选择，不是安全公理的推论；“冗余”指可由公理推出、另有专门书写以便清晰诊断，诊断码保留。退役诊断码的码号与退役说明统一登记于 [`R15 §3`](./15_diagnostics_registry.md)。

### 10.1 静态诊断

| 码 | 规则 | 归属 |
| :--- | :--- | :--- |
| `E0106` | 只读修改；`mut` 命中借用；静态绑定的 `mut` 借用 | `A3` |
| `E0201` | 使用已移交值 | `A1`、`A2` |
| `E0202` | 视图活跃期改写源；主柄位置锁冲突；窄化锁冲突；`for` 迭代冻结 | `A3`、`A5`、`A15` |
| `E0203` | 视图驻留于更长寿位置 | `A6`；宿主限制部分归 `A12` |
| `E0205` | 栈闭包逃逸 | `A6`（冗余） |
| `E0207` | 返回视图溯源；语句级临时封锁 | `A4`、`A6` |
| `E0208` | 从共享 `gc` 位置移出 | `A1` + `A2` + `A9` |
| `E0211` | 隐式移动；非拥有绑定移出 | `A1` + 策略（显式性） |
| `E0212` | 隐式闭包捕获 | 策略（显式性） |
| `E0213` | 满足 `MayContainStrongGc` 或 `TreeOnly` 的类型定义用户钩子 | `A2` + `A11` + `A12` |
| `E0214` | 部分移出结构性活位置 | `A1`、`A2` |
| `E0215` | 从 `gc` 对象创建视图 | `A9` |
| `E0216` | 隐式脱壳 | 策略（存储显式） |
| `E0217`、`E0218` | 错误载荷平凡、`parent` 链 | `A14` + 策略 |
| `E0219`、`E0220` | 钩子中消费 `self`、直接调用钩子 | `A1` |
| `E0221` | 释放无可释放之物 | 策略（误用提示） |
| `E0222` | 异步析构 | `A13` |
| `E0223` | 重复 `own` | 策略（文法） |
| `E0224` | `spawn_local` / `spawn_parallel` 须闭包字面量 | `A12` |
| `E0225` | `copy` 捕获不可复制 | `A1` |
| `E0226` | 视图类型定义用户 `drop` 钩子 | `A6` |
| `E0301`、`E0302`、`E0331`、`E0353` | 冗余可空（`handle?` / `arena?` / `gc(weak)?`）、可空 `dyn` | 策略（表示） |
| `E0304`、`E0305` | 引用构造器嵌套 | `A12` + 策略 |
| `E0306` | 重复装盒 | 策略 |
| `E0309`、`E0310` | `new stack` 形态 | `A4`、`A6` + 策略 |
| `E0322` | Arena 引用必然失效 | `A15` + `A11` |
| `E0323`–`E0325` | Arena 写入与平凡对象借用 | `A9` + 策略（§8.4） |
| `E0326` | `rcheck` 内可变借用 | 策略（运行期借用只读） |
| `E0327` | Arena 对象类型不可存放 | `A11` + `A12` |
| `E0328` | Arena 派生视图逃出调用 | `A4` |
| `E0329` | Arena 无 `@safe` 直接访问 | `A9`、`A11`；报错而非隐式检查为策略 |
| `E0335` | 树限定值进入非树存储 | `A10` |
| `E0520` | `gc_policy = "forbid"` 禁止托管堆 | 策略（构建策略） |
| `E0704` | 跨域投递；全局 `static` 违规；`WorkStealing` 中访问域绑定槽 | `A14` |
| `E0705`、`E0707` | 持锁跨挂起、同锁重入（`v0.4`） | 不属内存安全（§8.4） |
| `E0709` | 临界区借用逃逸；`ThreadLocal` / `FiberLocal` 访问闭包返回视图 | `A6` + `A9` |
| `E0711` | `uncheck` 下标包含未证明 | `A8` |
| `E0713` | 域绑定值进入 `ThreadLocal` | `A14` |
| `E0714` | `FiberLocal` / `ThreadLocal` 同键重入（可判即拒） | `A9` + `A15` |
| `W0201` | 显式 guard 逃逸警告 | `A10` |
| `W0202` | 上游 `FlowImpl` 扩大告警 | `A4` |
| `W0308` | 强引用类型图 $G_S$ 潜在强环警告（含 `gc ↔ handle(own)` 跨界环） | `A10` / 策略 |

### 10.2 运行期故障与错误

| 名称 | 归属 |
| :--- | :--- |
| `RUNTIME_BORROW_VIOLATION` | `A9`（`A15` 决定哪些冲突交给运行期） |
| `BORROW_COUNT_OVERFLOW` | `A9`（见证容量有界，溢出先于破坏） |
| `HANDLE_POOL_DESTROYING` | `A11`、`A13` |
| `HANDLE_DESTROY_WITH_LIVE_GUARD`（轻微级） | `A11`、`A13`：主柄析构遇存活 guard 的延迟析构是合法程序可达事件，域结束第 2.1 步跳过非零计数表项仍属防御分支 |
| `INDEX_OUT_OF_BOUNDS` | `A8` |
| `REFCOUNT_OVERFLOW`（可恢复级） | `A16` + `A11` |
| `FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS` | `A13` |
| `GC_CYCLE_LEAK_DETECTED`（轻微级） | `A13` / `A10` 策略：`rc_only` Debug / Test 域结束第 5 步残余强环检出 |
| `ArenaError`、`HandleError` | `A11` |
| `OUT_OF_MEMORY`、`STACK_OVERFLOW`、`BAD_LENGTH`、`INTEGER_OVERFLOW`、`DIVIDE_BY_ZERO`、`CONTRACT_VIOLATION` | 不属本公理体系（资源 / 算术 / 契约故障，见 `R04 §6`） |

### 10.3 无诊断码规则

| 规则 | 出处 | 归属 |
| :--- | :--- | :--- |
| 覆写三步、构造事务 | [`R08 §3.1`](./08_ownership_and_borrowing.md)、[`R08 §3.2`](./08_ownership_and_borrowing.md) | `A1` + `A2` |
| φ-Join 补齐析构 | [`R08 §3.1`](./08_ownership_and_borrowing.md) | `A1` |
| 求值即预订、入口激活、赋值先右值后左值 | [`R08 §2.1`](./08_ownership_and_borrowing.md)、[`R08 §3.1`](./08_ownership_and_borrowing.md) | `A3` |
| 可写位置的形成（仅内建位置原语进入可写前缀） | [`R14 附录 A`](./14_grammar_reference.md) `LValue`、[`R08 §3.5`](./08_ownership_and_borrowing.md) | `A3` + `A9` |
| `new arena(a)` 分配走只读借用 | `R11 §1`、[`R07 §6`](./07_storage_classes.md) 第 3 行 | `A3` + `A5`（追加型内部状态） |
| `async mut` 原地借用（`v0.4`） | [`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)、[`R08 §2.1`](./08_ownership_and_borrowing.md) | `A3`（地址不变由 `A7`） |
| `rc` 计数织入、根枚举与复合根、后备追踪 | `R13 §2.2`、`§3`、`§6`、`§7` | `A16`（+ `A11`、`A13`） |
| 计数溢出即可恢复故障；代际号到上限即退役表项 | `R13 §2.2`、`§5`；`R11 §3`；`R12 §2` | `A11` + `A16` |
| 取消协议（含 `(a′)` 等子帧终止，`v0.4`） | [`C01 §1.4`](../candidate/01_concurrency_and_fiber.md) | `A13` |
| 域结束七步、三层续点、句柄表两阶段 | `R13 §10`、`R12 §2` | `A13` + `A11` |
| `Send` / `Sync` 封闭判定表 | 本章 §6.1、[`C01 §5.1`](../candidate/01_concurrency_and_fiber.md) | `A14` |
| `fiber.scope` 规则 4（结构化闭包例外，`v0.4`） | [`C01 §4`](../candidate/01_concurrency_and_fiber.md) | `A12` |
| 借用绑定四分流 | [`R08 §4.1`](./08_ownership_and_borrowing.md) | `A1` + `A3` + `A4` |
| `for` 迭代冻结、窄化锁 | [`R08 §4.3`](./08_ownership_and_borrowing.md)、[`R08 §4.4`](./08_ownership_and_borrowing.md) | `A3` + `A5`（冗余）；共享路径上的窄化归 `A9` |
| 容器视图传染 | [`R09 §1.3`](./09_views_and_origin.md) | `A4` / `A6`（冗余） |
| `FiberLocal` / `ThreadLocal` 槽初始化、封闭与析构 | [`R07 §9.1`](./07_storage_classes.md)、[`R07 §11`](./07_storage_classes.md)、[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) | `A13` + `A16`；`init` 禁访问槽为策略 |
| `FiberLocal` / `ThreadLocal` 同键重入（混合取向） | [`R07 §9.1`](./07_storage_classes.md)、[`R07 §11`](./07_storage_classes.md)、[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) | `A9` + `A15` |
| 层间相干性 | `R13 §8.5`、`R11 §4`、`R12 §6.1` | `A15`（冗余） |

---

## 附录 A：联合接口表

本附录为跨机制接口概念的唯一出处总表，明确每个接口概念的唯一定义处与生产 / 消费关系。

### A.0 填写规则

每一行对应一个跨机制接口概念：

| 列 | 内容 |
| :--- | :--- |
| 概念 | 规范与编译器内部统一使用的术语；同一含义只用一个名字 |
| 唯一定义处 | 权威章节出处（本章 §8–§10、[`R07`](./07_storage_classes.md) 或对应正式 / 候选章） |
| 生产者 / 消费者 | 产生该事实的机制，与依赖该事实的机制 |
| 核对状态 | 三项联合核对结果：**唯一**（无第二处冲突定义）、**完备**（消费者用到的事实均有生产者）、**无特例**（无孤立于公理层的特殊来源、出口或载体） |

### A.1 来源描述

| 概念 | 唯一定义处 | 生产者 | 消费者 | 核对状态 |
| :--- | :--- | :--- | :--- | :--- |
| `Origin` 与令牌 `In` / `Place` / 局部 / `Temp_stmt` / `Static` | 本章 §8.1“来源”；[`R09 §2`](./09_views_and_origin.md) | 视图与溯源演算（[`R09`](./09_views_and_origin.md)） | 异步帧边界（[`C01 §1`](../candidate/01_concurrency_and_fiber.md)）、运行期见证（`R11`–`R13`）、位置与区间事件（[`R08 §3.5`](./08_ownership_and_borrowing.md)）、`A12` 宿主判定 | ✅（经 `gc` 路径的借用实参取见证锚定根 `{w}` 作局部令牌） |
| 路径分类（全所有权 / 视图 / 共享） | 本章 §8.1“路径分类”；[`R09 §2`](./09_views_and_origin.md) | 视图与溯源演算（[`R09 §2`](./09_views_and_origin.md)） | 共享边见证挂点（[`R07`](./07_storage_classes.md)）、`A5`、`A9` | ✅（`String` 内容边以 [`R07 §5`](./07_storage_classes.md) 第 2 行为准，列共享边） |
| 形参落点 | 本章 §8.1“形参落点”；[`R08 §2.6`](./08_ownership_and_borrowing.md) | 参数传递规则（[`R08 §2.6`](./08_ownership_and_borrowing.md)） | 异步 `FrameBorrows`（[`R09 §1.1`](./09_views_and_origin.md)）、`async mut` 原地借用（[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)） | ✅（§8.1、[`R08 §2.6`](./08_ownership_and_borrowing.md)、[`R09 §1.1`](./09_views_and_origin.md) 一致） |
| 两档去向（返回值 / `mut`） | [`R09 §3.3`](./09_views_and_origin.md)、[`R09 §3.4`](./09_views_and_origin.md) | 视图与溯源演算（[`R09`](./09_views_and_origin.md)） | 调用方吸收（[`R09 §4.2`](./09_views_and_origin.md)） | ✅ |
| `FlowImpl` / `FlowContract` 与选用规则 | [`R09 §4.1`](./09_views_and_origin.md) | 视图流摘要推导（构建产物 `.jnsum`，`R05 §3`） | 调用方吸收（[`R09 §4.2`](./09_views_and_origin.md)）、`K2-T1`（[`R09 §1.1`](./09_views_and_origin.md)） | ✅ |
| Arena 借用绑定作来源根 | [`R09 §2`](./09_views_and_origin.md)；[`R07 §6`](./07_storage_classes.md) 第 6 行 | 视图与溯源演算（[`R09 §2`](./09_views_and_origin.md)） | Arena 域读者计数 `KR`（`R11 §4`） | ✅（局部令牌不跨函数，读者计数无跨函数移交） |

### A.2 执行期借用描述

因 `A7` 确立帧地址恒定（§8.1“地址恒定”），语言中不设出借帧固定区间与固定计数；取消协议 `(a′)` 的父子次序保留于 A.5。

| 概念 | 唯一定义处 | 生产者 | 消费者 | 核对状态 |
| :--- | :--- | :--- | :--- | :--- |
| `FrameBorrows(f)` | [`R09 §1.1`](./09_views_and_origin.md) | 异步调用打包边界（[`R09 §1.1`](./09_views_and_origin.md)、[`C01 §1`](../candidate/01_concurrency_and_fiber.md)） | `K2-T1`（[`R09 §1.1`](./09_views_and_origin.md)）、冷 `Fiber` 宿主约束（`R03 §4`）、`A12` | ✅（含 `gc` 路径借用实参的 `{w}` 见证锚定根行） |
| `async mut` 原地借用区间 | 本章 §9.1 `A3` 第 2 段；[`R08 §2.1`](./08_ownership_and_borrowing.md) 第 4 条；[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md) | 异步原地借用协议（[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)） | 运行期见证、域结束 / 取消出口（[`C01 §1.4`](../candidate/01_concurrency_and_fiber.md)）、借用区间终点（[`R08 §4.7`](./08_ownership_and_borrowing.md)） | ✅（终点统一为 `Fiber` 消费或析构，含经 `own` 移交后的新持有者） |
| 零借用豁免 | [`R09 §1.1`](./09_views_and_origin.md)（`FrameBorrows = ∅`） | 异步调用构造点（[`R09 §1.1`](./09_views_and_origin.md)） | 非结构化投递入口（[`C01 §2.3`](../candidate/01_concurrency_and_fiber.md)）、`Send` 判定（[`C01 §5.1`](../candidate/01_concurrency_and_fiber.md)） | ✅（经 `gc` 路径的实参计入借用实参，豁免不被误给） |

### A.3 运行时生命期见证

| 概念 | 唯一定义处 | 生产者 | 消费者 | 核对状态 |
| :--- | :--- | :--- | :--- | :--- |
| 见证（总称）与见证锚定根 | 本章 §8.1“见证”“根的种类” | 共享存储见证协议（[`R07`](./07_storage_classes.md)、`R11`–`R13`） | 位置与区间事件（[`R08 §4.7`](./08_ownership_and_borrowing.md)）、出口协议（`R13 §10`）、`A10` | ✅（`gc` 路径借用绑定列为见证锚定根并作来源令牌 `{w}`） |
| 隐式守卫 `KA` / `KB` / `KR` | [`R07 §6`](./07_storage_classes.md) 第 6 行、[`R07 §7`](./07_storage_classes.md) 第 6–7 行；`R11 §4`、`R13 §8.5` | 托管堆与 Arena 见证协议 | 赋值与求值获取时机（[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条）、出口释放（[`R08 §3.2`](./08_ownership_and_borrowing.md)、`R13 §10`） | ✅（`KA` 可因 `REFCOUNT_OVERFLOW` 失败） |
| 引理 W：见证挂在最后一个共享对象 O 上 | [`R07 §7`](./07_storage_classes.md) 第 7 行、[`R07 §12.1`](./07_storage_classes.md)；本章 §9.2 `A9` 推论 | 共享边见证协议 | 路径分类消费方（[`R09 §2`](./09_views_and_origin.md)） | ✅ |
| 消除条件 `E-1`–`E-3`（托管堆）、`E-1′`–`E-3′`（槽） | [`R07 §12.2`](./07_storage_classes.md)；[`R07 §9.1`](./07_storage_classes.md) / [`R07 §11`](./07_storage_classes.md)；[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) | 卡片与槽访问协议 | 共享边见证消除、`A15` | ✅（两套消除条件同构） |
| 句柄表项锁、Arena 读者计数、槽状态 | [`R07 §8`](./07_storage_classes.md)、[`R07 §6`](./07_storage_classes.md)、[`R07 §11`](./07_storage_classes.md) 第 6 行 | 各存储类别卡片 | 运行期借用、出口与域结束（`R12`、`R11`、`R13 §10`） | ✅（位宽与溢出口径一致：32 位、`BORROW_COUNT_OVERFLOW`） |
| 强持有位置、复合根 | 本章 §8.1“强持有位置”；`A16`；[`R07 §7`](./07_storage_classes.md) 第 10 行 | `A16` | 擦除描述符（`R03 §4`）、后备追踪（`R13 §3`、`§6`） | ✅ |

### A.4 擦除事实

| 概念 | 唯一定义处 | 生产者 | 消费者 | 核对状态 |
| :--- | :--- | :--- | :--- | :--- |
| 谓词封闭表（`IsView`、`TreeOnly`、`DomainBound`、`ArenaStorable`、`MayContainStrongGc`、`NeedsDrop` 与域局部推导事实） | `R03 §4`；`DomainBound` 定义见本章 §6.1 | 擦除与类型谓词系统（`R03 §4`） | 视图流（[`R09`](./09_views_and_origin.md)）、异步边界（[`C01`](../candidate/01_concurrency_and_fiber.md)）、运行期见证（`R11`–`R13`）、`A12`、`A14` | ✅（含域局部推导事实行） |
| 树形存储与树形宿主 | 本章 §8.1“树形存储”；受限宿主实例见 §9.3 `A12` 表 | 本章 | `A10`、擦除载体检查（`R03 §4`）、域结束拆除（`R13 §10`） | ✅（统一以 `A12` 表为准） |
| 冷 `Fiber` 的合法宿主 | 本章 §9.3 `A12` 表；[`R07 §3`](./07_storage_classes.md) 第 11 行 | 擦除与宿主检查（`R03 §4`） | 异步边界（[`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)）、运行期见证 | ✅（检查点以 `A12` 表为准） |
| `trace_fn` / `detach_fn` 描述符 | `R13 §7`、`R03 §4` | 类型与擦除描述符生成 | 复合根登记（`R13 §3`）、后备追踪（`R13 §6`） | ✅（强持有槽全覆盖义务归 `A16`） |
| 载体登记义务与擦除入口清单 | `R03 §4`、[`R09 §3.1`](./09_views_and_origin.md) | 擦除与类型谓词系统 | 新增擦除载体的语言提案 | ✅ |

### A.5 出口契约

| 概念 | 唯一定义处 | 生产者 | 消费者 | 核对状态 |
| :--- | :--- | :--- | :--- | :--- |
| 出口种类（正常、错误、取消、冷帧丢弃、故障展开 / 拆除、域结束） | 本章 §8.1“出口” | 本章 | 异步帧出口（[`C01 §1.4`](../candidate/01_concurrency_and_fiber.md)）、运行期见证释放、域结束协议（`R13 §10`） | ✅ |
| 释放、受控移交、获取失败回滚 | [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条、[`R08 §3.2`](./08_ownership_and_borrowing.md)；`R11`–`R13` | 共享边见证协议 | 位置与区间事件（[`R08 §4.7`](./08_ownership_and_borrowing.md)）、出口协议（`R13 §10`） | ✅ |
| 取消协议 `(a′)`：子帧终止先于父帧析构局部 | [`C01 §1.4`](../candidate/01_concurrency_and_fiber.md)；本章 §9.3 `A13`；`R13 §10` 第 1 步 | 异步取消协议（[`C01 §1.4`](../candidate/01_concurrency_and_fiber.md)） | 运行期见证释放、域结束协议（`R13 §10`） | ✅ |
| 冷帧丢弃只析构帧拥有的实参 | 本章 §9.3 `A13` 推论；[`C01 §1.4`](../candidate/01_concurrency_and_fiber.md) | 异步帧生命周期协议 | 借用区间与守卫释放（[`R08 §4.7`](./08_ownership_and_borrowing.md)）、冷 `Fiber` 宿主约束 | ✅（冷帧不含隐式守卫，无 `mut` 写回） |
| 三层续点与域结束七步 | `R13 §10` | 域结束与故障拆除协议（`R13 §10`） | 运行期见证释放、槽访问协议、[`R07`](./07_storage_classes.md) 各卡片第 14 行 | ✅（第 1 步后无存活见证由 `K3-T1` 保证） |

### A.6 位置与区间事件

| 概念 | 唯一定义处 | 生产者 | 消费者 | 核对状态 |
| :--- | :--- | :--- | :--- | :--- |
| 可写位置与位置形成规则 | [`R08 §3.5`](./08_ownership_and_borrowing.md) | 位置形成规则（[`R08 §3.5`](./08_ownership_and_borrowing.md)） | 托管堆写检查点（[`R07 §7`](./07_storage_classes.md) 第 7 行）、视图路径规则（[`R09 §2`](./09_views_and_origin.md)） | ✅ |
| 求值即预订、入口激活 | 本章 §8.1“求值事件、区间事件”；[`R08 §2.1`](./08_ownership_and_borrowing.md) | 调用求值与进入序规则（[`R08 §2.1`](./08_ownership_and_borrowing.md)） | 视图流（[`R09`](./09_views_and_origin.md)）、运行期见证获取、异步调用打包（[`C01 §1.3`](../candidate/01_concurrency_and_fiber.md)） | ✅ |
| 赋值次序与覆写三步 | [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条；`A2` | 覆写协议（[`R08 §3.1`](./08_ownership_and_borrowing.md)） | 经共享路径赋值时的写侧守卫获取、异步原地借用覆写 | ✅ |
| 借用区间及其终点（`return` / `break` / 回边 / `.await`） | 本章 §8.1“借用区间”；[`R08 §4.7`](./08_ownership_and_borrowing.md) | 借用区间表（[`R08 §4.7`](./08_ownership_and_borrowing.md)） | 视图流（[`R09`](./09_views_and_origin.md)）、异步帧（[`C01 §1`](../candidate/01_concurrency_and_fiber.md)）、运行期见证 | ✅ |
| 挂起点 | 本章 §8.1“挂起点”；[`C01 §1.1`](../candidate/01_concurrency_and_fiber.md) | 本章与 [`C01`](../candidate/01_concurrency_and_fiber.md) | `A14`、异步边界（[`C01 §1`](../candidate/01_concurrency_and_fiber.md)）、同步持锁分析（[`C01 §8`](../candidate/01_concurrency_and_fiber.md)） | ✅ |
