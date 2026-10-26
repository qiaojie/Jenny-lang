# Jenny vNext 规范 · 03：GC 与托管堆（`Jenny-Immix vNext`：非移动 Mark-Sweep + 影子帧根枚举 + 对象头 `root_rc`）

> **成熟度**：候选（推演结论“不通过”，见缺陷台账）（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **回收策略未定**（2026-10-25）：§2.2 与 §4 的计数、写屏障、级联释放是路线 A 的现行文本，已知不完备；候选路线 A–E 并列于本卷附录 C，待阶段 2 原型实测后裁定。
> **层级**：vNext 候选（deferred 特性回归时的目标文本），节内标注 L0（公理）/ L1（表面）/ L2（性能目标）。**MVP 准出前编译器不实现本卷任何特性。**
> **验证状态**：**全卷草案**——待阶段 1 纸面 dry-run + 阶段 2 C99 原型实测，不阻塞 MVP；L2 性能数字一律为**目标值（待实测）**；每章附本节验证状态行。
> **语义骨架权威来源**：[`docs/plan/gc_redesign_validation_plan.md`](../../../plan/backlog/gc_redesign_validation_plan.md)（用户已裁定：放弃可移动性与句柄/裸指针双表示；非移动 mark-sweep + 全 8B 裸指针 + 影子帧根枚举 + 对象头 `root_rc` + 按需侧表代际弱引用）。骨架未覆盖的细节一律标 **`【待 dry-run 裁定】`**，本卷不发明具体数值承诺。
> **旧卷出处映射**：
> - 主体选材：[`archive/v2.0/specs/16_immix_gc_and_managed_heap_architecture.md`](../../archive/v2.0/specs/16_immix_gc_and_managed_heap_architecture.md)（已归档冻结，只读）；
> - 缺陷证据：[`archive/v2.0/review/16_immix_gc_architecture.review1.md`](../../archive/v2.0/review/16_immix_gc_architecture.review1.md)、[`archive/v2.0/review/16_immix_gc_architecture.review2.md`](../../archive/v2.0/review/16_immix_gc_architecture.review2.md)（下称 R1 / R2）；
> - 痛点裁定：[`archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md`](../../archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md) 痛点 2 与 §6 Q4。
> **回归前置条件**（= 验证计划三阶段）：① 阶段 1：五场景纸面 dry-run 0 个 🔴 且旧 GAP 对照表无"仍存在"项；② 阶段 2：~500–800 行 C99 运行时原型三指标全绿（10⁶ 混合负载 fuzz 零泄漏零双释、暂停/吞吐对照、长稳碎片堆膨胀比 < 1.5× 目标值）；③ 阶段 3：持证据回写 `mvp/specs/` 定稿。本卷在此之前仅为评审与推演对象。
> **MVP 边界衔接**：MVP 无 `gc T`（见 [`mvp/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md) 页首边界声明）；本卷与 MVP 不一致处以 MVP 裁定为准重写，改写处加脚注"原设计 / 改写理由"。

---

## 0. 全卷裁定总览（L0）

> **本节验证状态**：誊写自验证计划 §1/§3（已拍板裁定，无需再推演）；待阶段 1 dry-run 复核旧缺陷对照表无"仍存在"项。

### 0.1 四项设计取舍（已拍板，冻结依据）

1. **放弃可移动性**：Immix 退化为**标记-清扫（mark-sweep）**，不做疏散/压缩。对象地址恒定 ⟹ 跨分配安全点驻留裸指针天然安全，旧设计第二类失败模式（移动瞬间存在非追踪指针）**整类消除**。
2. **放弃句柄/裸指针双表示**：`gc T` 在**一切场合**（栈局部、参数、返回值、结构体字段、容器元素、错误载荷、`gc dyn`）统一为 **8B 裸指针**。旧设计第一类失败模式（表示转换无协议）**整类消除**。
3. **保留三个在旧推演中表现最好的机制**：
   - `composite_roots` 复合根双链表（§3.2，原四类宿主保留，2026-10-25 补入句柄表与纤程局部区为六类；同日 next/04 第九轮移除第 3 类 `BumpArena`，现为五类，编号不重排）；
   - `HEAP_NONE / HEAP_UNIQUE / HEAP_SHARED` 2-bit 单父树当场级联释放（§4.2/§4.3，语义逐字保留，仅 `root_rc` 读取位置从句柄槽位改为对象头）；
   - `gc(weak) T` 的 ABA 代际号思想（§5，改为按需侧表 `JnGcWeakTable` 实现，不再占用句柄槽位空隙）。
4. **域隔离不变**：每线程/每 `StrandSerial` 私有 `JnGcHeapDomain`、全部托管类型无条件 `!Send`（`E0704`）、全局 `static` 与 `@tls static` 分流（§2.4），全部原样保留。

### 0.2 旧缺陷消除对照表

| 旧缺陷（出处） | 状态 | 消除方式 |
| :--- | :--- | :--- |
| S2-GAP-3（`gc dyn` 无句柄槽位可绑） | ✅ 消除 | 统一 8B 裸指针，`gc dyn` 16B `{ data_ptr, vtable_ptr }` 自然成立（§1） |
| S1-GAP-3 案例 B（模式绑定隐式 acquire 无协议） | ✅ 消除 | 绑定即指针拷贝入影子槽 + `root_rc++` 统一词法根纪律，无任何 acquire 协议（§4.1） |
| R3-GAP-2（异步帧搬移邻居改嫁） | ✅ 消除 | 帧 `gc T` 字段区 = 影子槽数组；搬移 = 摘除/重注册，无指针改嫁（§3.3） |
| S3-GAP-8（取消路径"先摘根再析构"GC 窗口） | ✅ 消除 | 根在帧上，帧析构与根摘除同点（§3.3） |
| 三档传参 ABI 全部边界规则（含 R2-§2.2 间接调用保守档） | ✅ 删除 | 地址恒定，一律传 8B 裸指针（§1.2） |
| 句柄池 4B/8B 尺寸歧义（S6-GAP-13） | ✅ 消除 | 无句柄 |
| R1-§2.1（复合根挂在 C 栈 vs 无栈帧冲突） | ✅ 消除 | 异步帧直接 `gc T` 字段走影子槽；复合字段节点搬移协议见 §3.3 |
| R1-§2.3（疏散回写无通道）/ R2-§2.3（LOS 与"100% 可移动"矛盾） | ✅ 消除 | 无疏散、无转发指针；LOS 语义随非移动天然一致（§2.3） |
| R2-§2.1（`!Send` 限定词自相矛盾） | ✅ 已在旧卷修复并继承 | 无条件 `!Send`（§2.4） |
| `E0215` 移动条款 | ✅ 删除 | §8（保留并重论证多别名条款） |
| 碎片与长期运行驻留 | ⚠️ **新风险引入** | 阶段 2 指标 3 实测裁定（§6.5）；超标时压缩以可选 `^in(compact)` 域形式加回，不作全局默认 |

---

## 1. 统一表示与 ABI（L0 表示公理 / L1 表面）

> **本节验证状态**：骨架 §2.1 直接展开；`gc dyn` 布局经 S2-GAP-3 修复确认；待阶段 1 场景 4（`gc dyn Widget` 异构容器）复核。

### 1.1 唯一表示公理

**`gc T` = 8B 裸指针（64-bit 目标），全语言唯一表示。** 栈局部变量、函数参数、返回值、结构体字段、容器元素、~~`pub error` 错误载荷~~（2026-10-25 起错误载荷不含 `gc T`，§7）、`gc dyn Trait` 的 `data_ptr`，物理上均为指向 Immix 块内（或 LOS）对象载荷的 8B 地址，**无任何场合使用句柄索引或双表示**。可空 `gc? T` 以全零地址 `0x0` 空位优化（与 [`mvp/specs/core/01_types.md`](../core/01_types.md) §6 空位表一致，8B 零膨胀）。

推论：

- **地址稳定**：对象地址终身恒定，裸指针跨分配安全点不会失效，旧设计“跨 `AllocGC` 安全点零裸指针驻留铁律”中**防搬迁**的派生规则（先求值右值后解引用左值槽位、容器原地方法地址重算等）全部删除。[^abi]
- **可达性由根登记保证，不由地址稳定保证**（2026-10-25，[06 号推演](../tests/06_gc_root_enumeration_dry_run.md) R1）：旧铁律同时承担“保可达”职责——跨安全点存活的引用必须在根里。该职责由 §3.1 第 6 条“安全点活跃集公理”承接：一个 `gc` 值驻留在寄存器或未登记的栈临时里时，指针本身有效，但对象可能在其间的收集中被判为不可达而回收。
- **生命周期安全改由根枚举承接**：裸指针值的安全性不再靠"句柄间接 + 搬迁回写"，而靠"每个存活词法绑定都在影子帧槽位中可见"（§3）——只要对象仍有任何存活引用，它必定从某个影子槽或复合根经 `trace_fn` 可达，GC 不会回收它；地址恒定则保证该指针值永不过期。
- **`gc dyn Trait`**：16B `{ data_ptr: 8B 裸指针, vtable_ptr }`（特征体系见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md)），无需任何特殊槽位协议。

### 1.2 传参 ABI：三档删除，一律 8B

旧设计按被调函数副作用闭包分三档传参（纯函数传裸指针 / 含 `AllocGC` 传句柄 / 间接调用保守传句柄）。**本卷全部删除**：直接调用、间接调用（`fn` 指针）、`dyn` 虚调用、热替换边界一律传 8B 裸指针，调用约定与 `heap T` 完全同构。

- **默认借用传参零计数不变**：`f(x)` / `f(mut x)`（`x: gc T`）在调用期间由调用方词法根覆盖（调用方绑定在调用期间必然存活，见 [`mvp/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2 三态语义），被调方对参数 **0 次 `root_rc` 加减**——Lean 4 / Swift ARC 同款借用优化保留。
- **`own` 移交零计数不变**：`f(own x)` / `return x` 是**根的易主**而非"先释放再获取"（MVP core/02 §2.2 已裁定为公理），`root_rc` 净零变化。
- 间接调用与 `dyn` 调用的安全性论证从"保守传句柄"改为"地址恒定 + 调用方根覆盖"：无论被调实现是否触发 GC，实参对象因调用方影子槽存活而不被回收，且地址永不改变。[^abi]

---

## 2. 托管堆拓扑与核心数据结构（L0 布局）

> **本节验证状态**：对象头/影子帧/弱侧表为骨架 §2.2–§2.4 展开（新写）；Immix 块/行拓扑誊写自旧卷 §2.3（删除疏散相关字段）；头部 12B vs 16B 对齐、块拓扑在纯 mark-sweep 下的最终形态均 **`【待 dry-run 裁定】`**。

### 2.1 托管对象头 `JnGcHeader`（12B，或 16B 对齐）

每个托管对象载荷前方存放对象头：

```c
#define JN_GC_FLAG_MARKED        0x01U  /* bit 0: GC 追踪存活标记位（含 LOS 大对象） */
#define JN_GC_HEAP_STATE_MASK    0x06U  /* bits 1..2: 强引用堆写入次数单调状态机 */
#define JN_GC_HEAP_NONE          0x00U  /* 00: 从未被强引用写入任何堆字段或容器 */
#define JN_GC_HEAP_UNIQUE        0x02U  /* 01: 全生命周期仅被写入唯一一个堆/容器槽位（严格单父树节点） */
#define JN_GC_HEAP_SHARED        0x04U  /* 10: 粘性态：曾被强写入 >= 2 次（多父 DAG / 强环，交由 GC） */
#define JN_GC_FLAG_HAS_WEAK      0x10U  /* bit 4: 曾通过 .weak() 创建弱引用（销毁时弱表项 gen++） */
#define JN_GC_RC_IMMORTAL        0x80000000U  /* @tls static 永生根水位（存于 root_rc） */
#define JN_GC_LOS_LINE_SPAN      0xFFU  /* line_span 哨兵：对象位于 >8KB 大对象空间 LOS */

typedef struct JnGcHeader {
    uint32_t root_rc;    /* 词法根持有计数（存活的直接 gc T 词法绑定数；借用参数期不计） */
    uint16_t type_idx;   /* 编译器生成的静态类型描述符表 g_jn_gc_type_table 下标 */
    uint8_t  line_span;  /* 占用的 128B Immix 行数（0xFF = LOS） */
    uint8_t  flags;      /* JN_GC_FLAG_* 与 JN_GC_HEAP_* 位域 */
} JnGcHeader;            /* 逻辑 12B；载荷起始按 16B 对齐 */
```

与旧设计的差异（逐项理由见附录 A）：

- `root_rc` 从句柄池槽位迁入对象头——**引用计数与对象同址**，释放判定无需间接寻址；
- `handle_idx` 字段删除（无句柄池）；`JN_GC_FLAG_FORWARDED` 删除（无疏散）；
- **载荷对齐**：头部逻辑 12B、载荷起始按 16B 对齐（即载荷位于 `header + 16`，留 4B 冗余）。该 4B 冗余位的用途（候选：弱表项反向索引 `weak_entry_idx`，见 §5.3）与"12B 紧凑头部 + 8B 对齐载荷"之间的取舍为 **`【待 dry-run 裁定】`**。

### 2.2 `root_rc` 语义不变式（L0 公理）

$$\text{root\_rc}(obj) \equiv \#\{\,obj\text{ 的存活词法强绑定}\,\} \quad (\text{不含借用参数期、不含堆内边、不含 }weak)$$

1. **建立绑定**：`val y = x`（`x: gc T`）、模式绑定 `if x is some(v)`、`for` 元素绑定、错误载荷捕获绑定——凡产生新的存活词法 `gc T` 绑定，织入 `jn_gc_root_retain`（`root_rc++`）；绑定死亡（词法作用域出口）织入 `jn_gc_root_release`（`root_rc--`）。织入位置与旧设计 `raii_weaver` 完全一致，仅目标从句柄槽位改为对象头。
2. **借用参数期不计数**：默认借用形参 `x: gc T` / `mut x: gc T` 在调用期间不动 `root_rc`（调用方绑定覆盖整个调用期，§1.2）。
3. **`own` 易主不计数**：所有权移交是根的易主，`root_rc` 净零（MVP core/02 §2.2）。
4. **永生短路**：`@tls static` 直接根置 `root_rc = JN_GC_RC_IMMORTAL`，`retain`/`release` 对 `root_rc >= JN_GC_RC_IMMORTAL` 对称短路返回，绝不发生计数漂移（机制同旧设计，仅存储位置随迁）。
5. **`root_rc == 0` ≠ 死亡**：仅表示"无词法根直接持有"；对象仍可能被堆内父槽位（`HEAP_UNIQUE`/`HEAP_SHARED`）持有而存活。`root_rc` 只服务**确定性快路径释放**（§4.3），**正确性兜底永远由影子帧 + GC 追踪承担**——即使 `root_rc` 快路径不触发，对象也只会推迟到 GC 回收，绝不泄漏、绝不提前释放。
6. **死槽置 NULL 时机前提**：编译器对影子槽的死槽优化（提前置 NULL）**不得早于词法最后一次使用**，此规则已在 [`mvp/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2.2 裁定，是本卷影子帧正确性的 MVP 侧前提。
7. **计数饱和**（2026-10-26，abort 盘点 P2）：`root_rc` 达到位宽上限后饱和，之后增减都不再改变计数，对象按“有根”对待、不再当场释放，记录轻微级诊断事件 `REFCOUNT_SATURATED`（core/04 §7）；不回绕，因此不会在仍有根时被释放。

### 2.3 Immix 块/行拓扑与 LOS（非移动）

中小型对象（≤ 8KB）物理存储保留 **64KB 宏块 × 512 个 128B 行** 架构与洞内碰撞分配：

```c
typedef struct JnImmixBlock {
    uint16_t             live_lines;       /* 当前存活行数 */
    uint8_t              state;            /* EMPTY / RECYCLABLE / FULL（EVAC_SOURCE 已删除） */
    uint8_t             reserved;
    uint16_t             hole_line_cursor; /* 当前空闲洞起始行 */
    uint16_t             hole_line_limit;  /* 当前空闲洞结束行 */
    uint8_t*             bump_ptr;
    uint8_t*             bump_limit;
    struct JnImmixBlock* next;
    uint8_t              line_marks[512];  /* 每行 1B：0 = Free, 1 = Live */
} JnImmixBlock;
```

- **分配**：当前洞内碰撞指针分配（目标值：3 条指令，待实测）；洞耗尽时在 `RECYCLABLE` 块中找下一个洞，全堆无洞则触发收集（§6.1）。
- **无疏散、无转发指针**：块状态机删除 `EVAC_SOURCE`；清扫后死行复位为洞供复用。清扫后空闲洞的复用策略细节（洞合并、游标复位顺序）为 **`【待 dry-run 裁定】`**。
- **LOS（> 8KB，`line_span == 0xFF`）**：挂独立块链表；标记直接置 `MARKED` 位（跳过 `line_marks`）；回收时整块归还。旧设计"LOS 不搬迁"与"100% 可移动"声明的矛盾（R2-§2.3）随非移动裁定**整类消除**——本卷无任何对象移动。
- **块/行拓扑在纯 mark-sweep 下是否保留 Immix 原形，还是退化为更简单的自由表**，留待阶段 2 原型对照实测（碎片率与分配速度两项指标共同裁定），**`【待 dry-run 裁定】`**。

### 2.4 逻辑堆域 `JnGcHeapDomain`、无条件 `!Send`（`E0704`）与 `static` 分流

```c
typedef struct JnGcHeapDomain {
    JnGcShadowFrame*    shadow_top;       /* 影子帧链头（GC 阶段一扫描起点 1，§3） */
    JnGcCompositeRoot*  composite_roots;  /* 复合根双链表头（GC 阶段一扫描起点 2，§3.2） */
    JnGcWeakTable       weak_table;       /* 弱引用按需侧表（§5） */
    JnImmixHeap         heap;             /* 块链表 + LOS 链表 + 水位线状态 */
    uint8_t             in_finalizer;     /* 终结/级联释放期重入守卫（§6.4） */
} JnGcHeapDomain;
```

以下条款**逐字继承旧设计**（两轮评审均确认正确，本卷仅改表述对齐新表示）：

- **堆域私有与零原子开销**：`JnGcHeapDomain` 为单个 `ThreadPinned` OS 线程或单个 `SyncContext.StrandSerial` 逻辑串行域私有（纤程恢复时 `tls_gc_domain` 切换指向其专属域，见 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md)）。`root_rc++/--`、影子帧链操作、洞内碰撞分配全部使用**普通非原子指令**；收集仅在当前域自身的分配安全点同步触发，无跨线程信号（无 Stop-The-World）。
- **无条件 `!Send`（`E0704`）**：所有 `gc T`、`gc(weak) T` 与传递性包含它们的复合类型（无论字段只读还是可变）**一律无条件 `!Send`**。理由（R2-§2.1 修复版）：裸指针与弱表项索引均严格绑定所属私有域，跨线程发送即跨域 UAF；`root_rc` 的非原子增减也会踩穿线程私有不变量。跨线程传递的唯一合法路径：独占 `own heap T`、纯值 `T`、不可变原子 RC 的 `String`、`shared(mode) T` 同步句柄。
- **模块级 `static` 分流**：全局 `static` 仅限编译期常量或 `shared(mode) T`（违者 `E0704`）；`@tls static` 变量在每个域首次访问时懒初始化该域专属实例（直接根 `root_rc = JN_GC_RC_IMMORTAL` 或复合根注册在当前域），并受 `E0706_TLS_BORROW_ACROSS_AWAIT` 静态保护（条款见 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md)）。

---

## 3. 根枚举协议：影子帧 + 复合根（L0）

> **本节验证状态**：影子帧为骨架 §2.2 展开（新写，核心新机制）；复合根誊写自旧卷 §2.1/§3.1（机制保留，删除句柄池耦合）；异步帧协议为骨架 §2.2 展开（新写）；影子帧与寄存器分配冲突、异步帧根节点存储位置为 **`【待 dry-run 裁定】`**；待阶段 1 场景 2（Fiber 取消）重点复核。

**根枚举公理（0% 盲扫）**：GC 阶段一的根集合 = 当前域 `shadow_top` 影子帧链的全部槽位 ∪ `composite_roots` 链表经 `trace_fn` 穿透的全部槽位。**严禁任何形式的保守式调用栈扫描**；该公理与旧设计句柄池的"0% 盲扫"性质等价承接，且热路径解引用**零间接**（影子槽存的就是裸指针本身，无需经句柄池二次寻址）。

### 3.1 直接根：影子帧 `JnGcShadowFrame`

编译器将函数内**全部直接 `gc T` 词法绑定**（局部变量、模式绑定、`own` 接收的形参）集中布局到栈帧的 root 区，函数入口织入一次注册、出口织入一次摘除：

```c
typedef struct JnGcShadowFrame {
    struct JnGcShadowFrame* prev;   /* 链接到 tls_gc_domain->shadow_top */
    uint32_t count;                 /* 本帧 gc T 槽位数 */
    void*    slots[];               /* count 个槽位，存当前裸指针值（死槽置 NULL） */
} JnGcShadowFrame;

/* 函数序言（编译器织入，O(1)） */
__shadow.prev = tls_gc_domain->shadow_top;
tls_gc_domain->shadow_top = &__shadow;
/* ... 函数体：每个 gc T 绑定的写入同时更新对应 slots[i] ... */
/* 函数尾声（含 return / ? 传播 / 分支汇合全部退出边，O(1)） */
tls_gc_domain->shadow_top = __shadow.prev;
```

1. **槽位即绑定**：每个 `gc T` 词法绑定对应固定槽位（无名值的临时槽见第 6 条）；绑定写入/覆写时同步写槽；绑定死亡或 `own` 移走后槽位置 NULL（时机遵守 §2.2 第 6 条）。
2. **单向 LIFO 链**：C 栈帧物理地址稳定（C 栈帧不移动），故单链足够；摘除严格发生在帧销毁点，与帧同生共死。
3. **同步栈帧零搬迁问题**：R1-§2.1 指出的"复合根挂 C 栈地址 vs 无栈可搬迁帧"冲突，对**同步帧**不成立（C 帧不动），对**异步帧**由 §3.3 的独立协议解决。
4. **与寄存器分配的冲突**：影子帧要求 `gc T` 局部在槽位中有最新值，可能与寄存器分配冲突。缓解原则（验证计划 §6）：原型阶段先手工模拟；编译器落地时允许"优化掉已死槽位"但必须保持槽位值语义正确（死槽位置 NULL）。具体逃逸分析规则为 **`【待 dry-run 裁定】`**。
5. **借用形参可豁免登记**：默认借用形参 `x: gc T` 的安全性由调用方的根覆盖（§1.2），编译器**允许**（非必须）将其排除在本帧 `slots[]` 之外以缩小帧。**前提**：调用方实参已在根中——实参为具名绑定时由其槽位覆盖；实参为临时值时由调用方按第 6 条登记（06 号推演 R1，S4）。
6. **安全点活跃集公理**（2026-10-25，06 号推演 R1，L0）：在每个分配安全点，所有仍然存活的 `gc` 值——包括没有名字的值：表达式临时值、实参求值的中间值、正在返回的值、方法链上的临时接收者、构造中已求值但复合值尚未成形的字段、作借用实参或模式 / 遍历宿主的临时值——都必须位于已登记的根中。编译器为跨越安全点的无名 `gc` 值分配帧内临时槽（与影子槽同区登记，生命期到其最后一次使用），含 `gc` 的无名复合值同理登记为复合根。**跨越安全点**指该值的定义与最后一次使用之间存在至少一个分配安全点（含被调函数内部的安全点）。
7. **析构与摘根的次序**（2026-10-25，06 号推演 R5，L0）：作用域退出时，按 LIFO **逐个变量先析构、再摘除其根**（影子槽置 NULL 或复合根摘除），两步之间不得出现分配安全点；不得在析构其余变量之前整体摘除根登记。理由：析构钩子可能分配并触发收集，尚未析构的变量此时必须仍在根中；“析构后的对象仍挂在根上”由“析构后立即摘除”排除。异步帧的取消路径同此规则（§3.3 第 3 条）。

### 3.2 复合根 `JnGcCompositeRoot`（宿主清单，2026-10-25 由四类扩为六类，同日移除第 3 类，现五类）

凡内部传递性包含强托管引用 `gc U` 的复合类型（满足特征约束 `GcTrace(T)`，见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md)；如 `Vec<gc Node>`、`HashMap<K, gc Node>`、`heap BoxWithGc`），其内部 `gc U` 槽位全语言统一存 8B 裸指针，且**不增减 `root_rc`**（堆内边语义，§4.2），由编译器生成的 `trace_fn` 穿透追踪。注：仅含 `gc(weak) U` 的复合体（如 `Vec<gc(weak) Observer>`）满足 $\neg\text{GcTrace}$，**0 复合根登记**。

```c
typedef void (*JnGcVisitFn)(void** slot_addr);
typedef void (*JnGcTraceFn)(void* obj_or_var, JnGcVisitFn visit);

typedef struct JnGcCompositeRoot {
    void*                     var_addr; /* 复合变量/帧/句柄表等宿主地址（提前 drop/own 移走则宿主负责清空内容，trace_fn 见空即返） */
    JnGcTraceFn               trace_fn; /* 编译器为该宿主类型生成的精确穿透追踪函数（§7） */
    struct JnGcCompositeRoot* prev;     /* 双向链表前驱 */
    struct JnGcCompositeRoot* next;     /* 双向链表后继 */
} JnGcCompositeRoot;
```

宿主登记协议（第 1–4 类誊写自旧卷 §3.1 操作 1，经 R1-§4 修复的任意顺序摘除语义；第 5–6 类 2026-10-25 补入）：

1. **同步栈帧局部复合变量**（如 `var v: Vec<gc Node>`）：声明时 `jn_gc_link_composite_root` 头插入链；词法退出边（`}`、`return`、`?`、`break`、`continue`）或终态 `drop v` 处 `jn_gc_unlink_composite_root` 经 `prev/next` **O(1) 独立摘除当前节点**（绝不误剪内层仍活跃节点——R1-§4 修复语义保留）。中途 `own v` 移交时**不摘节点**，仅将 `v` 内部缓冲原地清零（`trace_fn` 见空即安全空操作），由接收方复合根接力；覆写 `v = rhs` 遵循 MVP core/02 §3.1 第 7 条三步协议，右值求值完毕前旧缓冲区全程受追踪保护。
2. **异步续体帧复合字段**：见 §3.3。
3. ~~**`BumpArena` 区域宿主**~~ **已移除（2026-10-25，next/04 第九轮第 41 条）**：arena 对象类型须满足 `ArenaStorable`（不含 `gc` 内容），arena 不再登记复合根；编号保留不重排，其余各类引用不变。
4. **`@tls static`**：复合变量在当前域首次初始化时永久挂入 `composite_roots`；**直接 `gc T` 的 `@tls static`** 同样在域初始化时登记为永久根（2026-10-25，06 号推演 R3），不依赖计数保活。
5. **句柄表**（2026-10-25，06 号推演 R2；同日随 next/05 方案二改为统一句柄表）：域的句柄表在创建时整体登记；追踪时遍历被占用的表项，按表项 `type_id` 取该类型的 `trace_fn` 追踪其对象（不含 `gc` 的类型 `trace_fn` 为空）；句柄表销毁时摘除（next/05 §2.2.1）。
6. **纤程局部区**（2026-10-25，06 号推演 R3）：`FiberLocal<T>` 中 `T` 满足 `GcTrace` 时，纤程控制块的局部区作为复合根随纤程登记、随纤程结束摘除；`ThreadLocal<T>` 禁止含托管引用（`E0713`，next/02 §7.2）。

**栈闭包环境**（06 号推演 R4）：编译器为栈闭包生成的环境结构在含 `gc` 捕获（复制或移入）时，按第 1 类宿主在构造点登记、生命期同闭包值；无名的含 `gc` 复合值按 §3.1 第 6 条同样登记。

### 3.3 异步续体帧：影子槽数组 + 摘除/重注册协议（替代旧"改嫁"）

跨越 `.await` 挂起点的局部变量存储在扁平状态机帧 `<Fn>_Frame` 内（绝不指向挂起后即失效的 C 栈槽）：

1. **直接 `gc T` 字段区 = 一段影子槽数组**：编译器将帧内全部直接 `gc T` 字段连续布局为槽区；该槽区经一个**地址稳定的登记节点**（存于纤程控制块等不随帧搬移的存储中，节点内记录 `{ base: 槽区地址, count }`）注册到当前域根集合。帧按值 `memcpy` 搬移时**只需把登记节点的 `base` 改写为新地址**——槽内指针值不受影响，**无邻居指针改嫁**（R3-GAP-2 消除）。登记节点的具体存储位置（纤程控制块内嵌 vs 域侧注册表）为 **`【待 dry-run 裁定】`**。
2. **帧内复合字段（`GcTrace` 的 `Vec` 等）**：其内嵌 `JnGcCompositeRoot` 节点随帧搬移时执行**三步搬移协议**：① 搬移代码在旧地址先 `jn_gc_unlink_composite_root` 摘除全部根节点；② `memcpy` 帧；③ 在新地址重新 `jn_gc_link_composite_root` 并更新 `var_addr`。窗口 ①–③ 内**严禁出现分配安全点**（搬移代码为运行时内部纯内存操作，此性质 **`【待 dry-run 裁定】`** 由阶段 1 场景 2 对抗验证）。
3. **取消路径（`ACTION_CANCEL`）的析构与摘根**（2026-10-25 按 06 号推演 R5 改写）：纤程正常结束或取消释放帧时，按 §3.1 第 7 条对帧内字段**逐个先析构、再摘除其根**，最后摘除帧的影子槽登记节点并释放帧；两步之间不得出现分配安全点。原写法“先摘除全部根登记，再逆序析构”在某个字段的析构钩子触发收集时，会让尚未析构的字段失去根（06 号推演 S7）；旧设计“先析构后摘根”的窗口（S3-GAP-8）由“析构后立即摘除”排除。`ContainsManaged` 局部变量作为 `!Send` 仅允许在 `ThreadPinned` 或同一 `StrandSerial` 域内恢复（见 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md)）。
4. **状态感知追踪**：`<Fn>_Frame` 的追踪按 `switch (frame->__state)` 仅追踪当前挂起状态下存活的字段（誊写自旧设计，语义不变）。
5. **冷纤程的登记时机**（2026-10-25，06 号推演 R7）：调用 `async fn` 得到冷纤程时，帧在创建（实参打包进帧）时即登记影子槽与复合根，不等首次驱动。

### 3.4 根种子化（GC 阶段一入口）

```c
static void jn_gc_seed_roots(JnGcHeapDomain* dom) {
    /* 1. 影子帧链：逐帧逐槽标记（0% 盲扫） */
    for (JnGcShadowFrame* f = dom->shadow_top; f != NULL; f = f->prev) {
        for (uint32_t i = 0; i < f->count; i++) {
            if (f->slots[i] != NULL) jn_gc_visit_slot(&f->slots[i]);
        }
    }
    /* 2. 复合根双链表：trace_fn 精确穿透 */
    for (JnGcCompositeRoot* r = dom->composite_roots; r != NULL; r = r->next) {
        if (r->var_addr != NULL) r->trace_fn(r->var_addr, jn_gc_visit_slot);
    }
}
```

复杂度为 $O(|\text{影子槽总数}| + |\text{复合根数}| + \text{根首次触边数})$，与 C 调用栈深度及非 GC 原生堆大小无关（R1-§6 对"阶段一 < 100ns"错误复杂度表述的修正保留：常数时间承诺**不成立**，本卷不作此类承诺）。

---

## 4. 生命周期与确定性释放（L0）

> **本节验证状态**：`HEAP_STATE` 三态机、写屏障、级联释放誊写自旧卷 §3.2/§3.3（机制原样保留，按对象头 `root_rc` 改写）；`root_rc` 织入点为骨架 §2.3 展开；待阶段 1 场景 1（双向树整树释放）复核。

### 4.1 词法根织入点全集（`raii_weaver` 目标改写）

旧设计的全部织入位置保留，目标从句柄槽位改为对象头 + 影子槽：

| 事件 | 织入动作 | `root_rc` 变化 |
| :--- | :--- | :--- |
| 创建对象 `val n = new gc Node { ... }` | `jn_immix_alloc` + 写入影子槽 | 初始 1 |
| 新别名 `val y = x` / 模式绑定 / `for` 元素绑定 | 影子槽写入 + `jn_gc_root_retain` | `++` |
| 借用传参 `f(x)` / `f(mut x)` | 无 | 0（调用方根覆盖） |
| `own` 移交 `f(own x)` / `return x` | 源槽位置 NULL（词法末次使用后） | 净零（易主） |
| 作用域退出（`}` / `return` / `?` / 分支汇合） | 逆序 `jn_gc_root_release` + 摘除影子帧 | `--` |
| 提前释放 `drop x`（2026-10-25 表面统一 S5） | 与作用域退出同一动作：`jn_gc_root_release` + 影子槽置 NULL；σ(x) = Moved，出口跳过 | `--` |
| `@tls static` 直接根初始化 | 置 `JN_GC_RC_IMMORTAL` | 永生短路 |
| 堆内边写入（字段/容器） | `jn_gc_write_barrier`（§4.2） | **0**（堆内边永不计数） |

- **`drop x` 的语义**（[core/02 §3.4](../core/02_ownership_and_borrowing.md)）：放掉的是这个词法根，不是对象本身——对象可能当场级联释放（无根且单父树，§4.3），也可能由其他根 / 父槽位继续持有，或留给 mark-sweep。`gc(weak) T` 不持有对象，对它写 `drop` 报 `E0221`。
- **池载荷含 `gc` 内容时**（2026-10-25 表面统一 S5，与 [next/05](./05_handle_and_runtime_borrow.md) §2.2 / 附录 A-14 衔接）：`handle T` 池槽中的 `T` 含 `gc` 字段时，池作为复合根宿主登记；槽位析构（`invalidate` 第 3 步或池销毁）对这些字段按 §4.2 移除族协议做堆内边移除与写屏障，与普通对象字段覆写同一协议。`handle gc T` 这类直接嵌套已被结构规则禁止（[next/00 §1.7.1](./00_syntax_and_control_flow.md)），只剩经字段组合的拓扑。

### 4.2 `HEAP_STATE` 2-bit 单调入度状态机与写屏障（逐字保留语义）

**三态流转准则**（编译期 100% 静态可判定触发点）：

- **保持 `HEAP_NONE`**：创建、栈别名、借用传参、**创建弱引用**（`gc(weak) T` 仅置 `HAS_WEAK`，绝不推进状态机）；
- **`HEAP_NONE → HEAP_UNIQUE`**：对象首次被强写入堆/容器槽位（结构体/枚举构造字面量字段初始化、`parent.next = child`、`vec.push(own child)`、`map.insert`、`set`、下标赋值、`mem.replace`——R1-§5 修复的触发点全集保留）；
- **`HEAP_UNIQUE → HEAP_SHARED`（粘性）**：第二次强写入堆槽位（多父 DAG、强环）。保守晋升（如跨槽 `swap`、移除再插入）属已接受静态近似，仅将该对象转为 GC 回收，100% 内存安全。

```c
static inline void jn_gc_promote_heap_state(void* obj) {
    if (obj == NULL) return;
    JnGcHeader* hdr = jn_gc_hdr(obj);
    uint8_t state = hdr->flags & JN_GC_HEAP_STATE_MASK;
    if (state == JN_GC_HEAP_NONE) {
        hdr->flags = (hdr->flags & ~JN_GC_HEAP_STATE_MASK) | JN_GC_HEAP_UNIQUE;
    } else if (state == JN_GC_HEAP_UNIQUE) {
        hdr->flags = (hdr->flags & ~JN_GC_HEAP_STATE_MASK) | JN_GC_HEAP_SHARED;
    }
}

static inline void jn_gc_write_barrier(void** target_slot, void* new_raw) {
    void* old_raw = *target_slot;
    if (new_raw == old_raw) return;    /* 0. 同址自赋值短路：不误升 SHARED、不自毁 */
    jn_gc_promote_heap_state(new_raw); /* 1. 先推进新对象入度（必须先于源绑定可能的 release） */
    *target_slot = new_raw;            /* 2. 写入 8B 裸指针，root_rc 绝不增减 */
    if (old_raw != NULL) {             /* 3. 旧对象若为 HEAP_UNIQUE 且 root_rc == 0，当场级联释放 */
        jn_gc_try_reclaim_unique_subtree(old_raw);
    }
}
```

**次序铁律（R1-§3 修复保留）**：写屏障第 1 步的入度推进必须先于源临时绑定的 `release`——若先将源 `root_rc` 减到 0 再推进入度，快路径会先释放对象、槽里留下悬垂指针。

**容器槽位移除族对称协议**（`pop`/`remove`/`swap_remove`/`truncate`/`clear`，誊写保留）：

1. **直接丢弃型移除**：对被抹除元素 `elem` 立即 `jn_gc_try_reclaim_unique_subtree(elem)`（`HEAP_UNIQUE` 且 `root_rc == 0` 则当场级联释放，绝不留浮动垃圾）；
2. **提取返回型移除**（`val x = vec.pop()?`）：元素提取即建立新词法根（影子槽 + `root_rc++`），后续随词法作用域正常释放。

### 4.3 快路径：`HEAP_NONE` / `HEAP_UNIQUE` 当场 O(1) 级联释放

```c
static inline void jn_gc_destroy_single_obj(void* obj, JnGcHeader* hdr) {
    if (hdr->flags & JN_GC_FLAG_HAS_WEAK) {
        jn_gc_weak_table_invalidate(obj);  /* 弱表项 gen++ 且 obj_ptr = NULL（§5），O(1) 失效全部 gc(weak) T */
    }
    const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
    if (desc->finalize_fn != NULL) {
        desc->finalize_fn(obj); /* 逆序释放内部 heap B / Vec 缓冲区 / String（E0208/E0213 保证无环外所有权与无重入） */
    }
    jn_immix_free_immediate(obj, hdr->line_span);
}

static void jn_gc_reclaim_visit_child(void** child_slot) {
    void* child = *child_slot;
    if (child == NULL) return;
    JnGcHeader* chdr = jn_gc_hdr(child);
    if ((chdr->flags & JN_GC_HEAP_STATE_MASK) == JN_GC_HEAP_UNIQUE && chdr->root_rc == 0) {
        jn_gc_mark_stack_push(child);   /* 显式工作栈，防 C 栈溢出 */
    }
}

static void jn_gc_reclaim_unique_cascade(void* root_obj) {
    uint8_t prev = tls_gc_domain->in_finalizer;
    tls_gc_domain->in_finalizer = 1;     /* 终结期重入守卫：抑制 jn_immix_collect */
    jn_gc_mark_stack_push(root_obj);
    while (!jn_gc_mark_stack_empty()) {
        void* curr = jn_gc_mark_stack_pop();
        JnGcHeader* hdr = jn_gc_hdr(curr);
        const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
        if (desc->trace_fn != NULL) desc->trace_fn(curr, jn_gc_reclaim_visit_child);
        jn_gc_destroy_single_obj(curr, hdr);
    }
    tls_gc_domain->in_finalizer = prev;
}

static inline void jn_gc_try_reclaim_unique_subtree(void* obj) {
    JnGcHeader* hdr = jn_gc_hdr(obj);
    if ((hdr->flags & JN_GC_HEAP_STATE_MASK) == JN_GC_HEAP_UNIQUE && hdr->root_rc == 0) {
        jn_gc_reclaim_unique_cascade(obj);
    }
}

static inline void jn_gc_root_release(void* obj) {
    if (obj == NULL) return;
    JnGcHeader* hdr = jn_gc_hdr(obj);
    if (hdr->root_rc >= JN_GC_RC_IMMORTAL) return;  /* @tls static 永生根短路 */
    if (--hdr->root_rc > 0) return;
    /* root_rc 归零：若从未进堆（HEAP_NONE），当场级联释放其单父子树，0 GC 介入 */
    if ((hdr->flags & JN_GC_HEAP_STATE_MASK) == JN_GC_HEAP_NONE) {
        jn_gc_reclaim_unique_cascade(obj);
    }
    /* HEAP_UNIQUE / HEAP_SHARED：仍被堆内父槽位或共享图持有，留待父槽位覆写或 GC 追踪 */
}
```

> **单父树无环性定理（`HEAP_UNIQUE` Tree Invariant，逐字保留）**：任何从 `HEAP_NONE` 根节点（或刚失去唯一父槽位的 `HEAP_UNIQUE` 节点）沿 `HEAP_UNIQUE` 且 `root_rc == 0` 的边可达的子图，数学上 100% 是有限无环严格树。证明：若子图内有环，环入口节点 $u$ 要么是根本身（接收后代回边后已离开 `HEAP_NONE`），要么是内部节点（接收树父边 + 回边共 2 次写入，必已升为粘性 `HEAP_SHARED`）。故级联释放绝不死循环、绝不误释放共享节点。

### 4.4 对象全生命周期流转表

| 阶段与事件 | `root_rc` | 堆/容器强入边 | `HEAP_STATE` | 运行时行为 |
| :--- | :---: | :---: | :---: | :--- |
| 1. 刚创建 / 仅词法绑定 + `gc(weak) T` 持有 | > 0 | 0 次写入 | `HEAP_NONE` | 经影子槽访问；任意多 `gc(weak) T` 回指不推进状态机 |
| 2. 最后词法绑定退出（`HEAP_NONE`） | → 0 | 0 次写入 | `HEAP_NONE` | ⚡ 快路径 1：当场 O(1) 级联释放整棵单父子树，0 GC |
| 3. 首次强写入堆槽位（`p.child = b` / `vec.push(own b)`） | ≥ 0 | 唯一父槽位 | → `HEAP_UNIQUE` | 堆槽位存 8B 裸指针；`b` 标记为严格单父树节点 |
| 4. 父销毁/槽位覆写/容器移除时 `b` 为 `HEAP_UNIQUE` 且 `root_rc == 0` | 0 | 唯一父槽位移除 | `HEAP_UNIQUE` | ⚡ 快路径 2：当场 O(1) 级联释放 `b` 及其子树，0 GC |
| 5. 第二次强写入（多父 / 强环） | ≥ 0 | ≥ 2 次写入 | → `HEAP_SHARED`（粘性） | 进入共享图，由 `trace_fn` 追踪保活 |
| 6. `HEAP_SHARED` 子图或跨堆环 `gc A <-> heap B` 脱离全部词法根 | 0 | 仅死环内部互指 | `HEAP_SHARED` | 下次收集追踪不到：`finalize_fn` 释放 `heap B`、弱表项 `gen++`、批量回收行 |

---

## 5. 代际弱引用 `gc(weak) T`：按需侧表（L1）

> **本节验证状态**：骨架 §2.4 展开（ABA 思想保留，实现从句柄槽位空隙改为侧表——新写）；对象→表项反向定位、空位编码为 **`【待 dry-run 裁定】`**；待阶段 1 场景 1（弱引用失效）复核。

### 5.1 类型与表示

- **`gc(weak) T`**：8B 纯值 `JnWeakGcRef { entry_idx: u32, gen: u32 }`，满足 `TrivialCopy`（拷贝/销毁 0 指令、0 RC 开销）；可空 `gc(weak)? T` 以保留 `entry_idx` 值表示 `null`（具体编码 **`【待 dry-run 裁定】`**，零位宽膨胀为约束）；
- **默认零开销**：从未调用过 `.weak()` 的对象无任何弱引用成本（无表项、无标记）。

```c
typedef struct JnGcWeakEntry {
    void*    obj_ptr;   /* 目标对象载荷地址；对象销毁时置 NULL 且 gen++ */
    uint32_t gen;       /* 32 位 ABA 代际号 */
    uint32_t next_free; /* 空项 freelist 链 */
} JnGcWeakEntry;        /* 16B */

typedef struct JnGcWeakTable {
    JnGcWeakEntry* entries;  /* 只增不缩；空项 freelist 复用 */
    uint32_t       capacity;
    uint32_t       free_head;
} JnGcWeakTable;

typedef struct JnWeakGcRef {
    uint32_t entry_idx;  /* 所属域弱侧表项下标 */
    uint32_t gen;        /* 创建时快照的代际号 */
} JnWeakGcRef;           /* 精确 8B，TrivialCopy */
```

### 5.2 三个内建操作

1. **降级 `obj.weak() -> gc(weak) T`**：置对象头 `HAS_WEAK`；在所属域 `JnGcWeakTable` 注册（或复用该对象已有）表项 `{ obj_ptr, gen }`；返回 `{ entry_idx, gen }` 快照。**绝不推进 `HEAP_STATE`、绝不改变 `root_rc`**——这是双向树/观察者回指边免入图的关键（§4.2）。
2. **升级 `w.upgrade() -> gc? T`**：O(1) ABA 校验 `entry.gen == w.gen && entry.obj_ptr != NULL`；存活则 `jn_gc_root_retain(obj)` 并绑定新词法根（影子槽），返回该对象（非 `null`）；已释放返回 `null`。
3. **活性探测 `w.is_alive() -> bool`**：同一校验的只读版，不动 `root_rc`。

```c
void* jn_gc_upgrade_weak(JnWeakGcRef w) {
    JnGcWeakEntry* e = &tls_gc_domain->weak_table.entries[w.entry_idx];
    if (e->gen != w.gen || e->obj_ptr == NULL) return NULL;  /* ABA：对象销毁后 gen 已递增 */
    jn_gc_root_retain(e->obj_ptr);   /* 升级产物是新的词法根 */
    return e->obj_ptr;
}
```

### 5.3 架构性质与边界

- **对象销毁时 O(1) 失效**：无论级联释放（§4.3）还是 GC 清扫（§6.4），销毁带 `HAS_WEAK` 的对象即 `entry->gen++`、`entry->obj_ptr = NULL`，表项回收进 freelist；全部现存 `gc(weak) T` 因 `gen` 失配瞬间失效，**0% 弱表扫描**。
- **1:1 表项不变量**：一个对象任一时刻至多一个弱表项（多次 `.weak()` 复用同项、快照同一 `gen`）。对象→表项的反向定位机制（候选：§2.1 头部 16B 对齐冗余 4B 存 `weak_entry_idx`；或域侧哈希索引）为 **`【待 dry-run 裁定】`**。
- **免复合根登记**：`Vec<gc(weak) T>` 等纯弱容器 $\neg\text{GcTrace}$（§3.2）。
- **同域绑定**：`gc(weak) T` 与 `gc T` 同为无条件 `!Send`（`E0704`，§2.4），`.upgrade()` 全程无锁零原子。
- **32 位 `gen` 回绕边界声明（继承 R3-GAP-8 已接受限制）**：仅带 `HAS_WEAK` 的对象销毁才 `gen++`；同一表项经历整整 $2^{32}$ 次"创建 → `.weak()` → 销毁"完整周期后发生回绕，对标 Unity DOTS / Flecs 代际句柄工业惯例，属**已接受理论边界**。
- **极端多弱场景的表膨胀**：侧表只增不缩 + freelist 复用 + 对象销毁即清项；膨胀上界由阶段 1 场景 1 覆盖验证。

### 5.4 典型范式（双向树免入图）

```jenny
// 带 parent 弱回指的 DOM / AST 树：整树走 HEAP_UNIQUE 当场级联释放，0 GC 介入
pub struct DomNode {
    pub id: i64
    pub parent: gc(weak)? DomNode = null  // 弱回指：不推进父节点 HEAP_STATE
    pub children: Vec<gc DomNode>        // 强引用持有子节点：每个子节点仅写入 1 次，HEAP_UNIQUE
}

pub fn build_and_drop_dom() -> i64 {
    val root = new gc DomNode { id: 1, parent: null, children: Vec.new() }
    val child = new gc DomNode { id: 2, parent: root.weak(), children: Vec.new() }
    root.children.push(own child)   // child 升为 HEAP_UNIQUE；root 仍为 HEAP_NONE
    return root.children.len()
} // 函数退出：root（HEAP_NONE，root_rc→0）当场释放 → 级联当场释放 child（HEAP_UNIQUE），0 字节留给 GC
```

---

## 6. Mark-Sweep 收集流水线（L0 机制 / L2 性能目标）

> **本节验证状态**：三阶段框架誊写自旧卷 §4（删除疏散/转发分支）；触发水位线数值、堆增长策略为 **`【待 dry-run 裁定】`**；碎片率为新引入风险，阶段 2 指标 3 实测裁定；待阶段 1 场景 3（跨堆环）复核。

### 6.1 触发策略

1. **水位线触发**：分配路径上当前洞耗尽且无 `RECYCLABLE` 块可复用时，在当前域**分配安全点**同步触发 `jn_immix_collect()`（仅当前域、无跨线程信号、无 STW 协调）。具体水位线阈值与堆增长策略（向 OS 申请新块 vs 先收集的判定）为 **`【待 dry-run 裁定】`**，本卷不承诺数值。[^effects]
2. **终结期禁重入双防线（誊写保留）**：① 编译期 `E0213`——任何可进入 `gc T` 的类型，其 `pub fn drop(own self)` 静态禁止含 `IO | FileSystem | Net | Process | Sync` 与托管分配副作用（MVP core/04 的 effect 推导体系承载该判定）；② 运行期 `in_finalizer` 守卫——级联释放与清扫期间 `jn_immix_alloc` 绝不触发收集。

### 6.2 阶段一：精确根种子化

按 §3.4：影子帧链逐槽 + 复合根 `trace_fn` 穿透，0% 盲扫。所有待深入追踪的工作项压入显式堆工作栈 `MarkStack`，C 栈深度严格 $O(1)$。

### 6.3 阶段二：MarkStack 穿透追踪（无疏散、无转发）

```c
static void jn_gc_visit_slot(void** slot_addr) {
    void* obj = *slot_addr;
    if (obj == NULL) return;
    JnGcHeader* hdr = jn_gc_hdr(obj);
    if (hdr->flags & JN_GC_FLAG_MARKED) return;   /* 已标记 */
    hdr->flags |= JN_GC_FLAG_MARKED;
    if (hdr->line_span != JN_GC_LOS_LINE_SPAN) {
        jn_immix_mark_lines(obj, hdr->line_span);
    }
    jn_gc_mark_stack_push(obj);
}
```

主循环弹出工作项 `{ ptr, trace_fn }`：`trace_fn != NULL`（`heap B` 盒链、嵌套容器经 `jn_gc_mark_stack_push_custom` 压入的非 GC 复合节点）则直接调用；否则查 `g_jn_gc_type_table[hdr->type_idx].trace_fn`。与旧设计的差异：**删除情况 1（转发自愈）与情况 3（疏散搬迁）全部分支**——地址恒定，槽位值永不失效、永不改写。

### 6.4 阶段三：清扫与级联终结

**两遍清扫**（2026-10-25 按 06 号推演 R6 改写，L0）：同一轮的白对象可能互相引用（死环），任何一个对象的钩子运行时，本轮其他白对象都必须仍可读。

1. 置 `in_finalizer = 1`；
2. **第一遍——执行钩子，不回收**：遍历块 / LOS 中全部未标记白对象（含同堆死环 `gc A <-> gc B`、跨堆死环 `gc A -> heap B -> gc A` / `gc A -> Vec<gc A> -> gc A`）：若带 `HAS_WEAK` 则弱表项 `gen++` 失效；执行用户 `drop` 钩子与 `finalize_fn` 中释放原生资源（内部 `heap B`、容器缓冲区、`String`）的部分。本遍不归还任何托管内存；
3. **第二遍——回收**：全部钩子执行完毕后，统一归还白对象占用的行 / 块；死行复位为洞、全空块归还空闲块池；清 `MARKED` 位；恢复 `in_finalizer`。
4. **禁止复活**：钩子不得把本轮白对象（含 `self`）存入任何可达位置；静态诊断随 `E0213` 重定一并写入（next/02 附录 B-5），运行期由 `in_finalizer` 守卫配合检测。

> **🔬 已知未闭合（2026-10-26，台账 GC-R6 / IR-B2）**：上述两遍清扫不能兑现“任何钩子运行时本轮其他白对象仍可读”——第一遍逐对象释放原生字段，用户钩子自身也可以 `drop self.f`，后运行的钩子经 `gc` 引用仍能读到已释放的原生资源。问题与候选方案见附录 D，论证完成前本节是待修订文本。

### 6.5 L2 性能目标（全部为目标值，待阶段 2 实测）

| 指标 | 目标值（待实测） | 备注 |
| :--- | :--- | :--- |
| 分配快路径 | 洞内碰撞 3 条指令 | 与旧设计相同 |
| 根枚举开销 | 0% 盲扫；热路径解引用零间接 | 结构性性质，优于句柄池一次间接 |
| 单父树/容器释放 | 100% 当场 O(1) 级联、0 GC 介入 | `HEAP_UNIQUE` 定理保证（§4.3） |
| 暂停时间 / 吞吐 | 待原型与旧设计推演复杂度对照 | 阶段 2 指标 2 |
| **长稳碎片堆膨胀比** | **< 1.5×**（分配/释放抖动 30 分钟等效量） | 阶段 2 指标 3；**超标则评估以可选 `^in(compact)` 域形式加回压缩，不作全局默认**（验证计划 §6 风险表） |
| 弱引用默认开销 | 未调用 `.weak()` 的对象 0 成本 | 侧表按需 |

---

## 7. `trace_fn` 全类型合成法则（L0）

> **本节验证状态**：誊写自旧卷 §3.4（经 R1-§5 修复的闭包完备性），按新表示改写；待阶段 1 场景 3/4 复核。

编译器对所有满足 `GcTrace(T)` 的类型自动生成 `T_trace(void* ptr, JnGcVisitFn visit)`。`trace_fn` 与 `visit` 均为**纯只读内存遍历器**：绝不分配托管对象、绝不修改根链表结构、绝不重入触发 GC。五条归纳规则：

1. **直接托管引用（`gc U` 与 `gc? U`）**：槽位非空（`gc? U` 空位为 `0x0`）时 `visit((void**)slot_addr)`；只有真正指向托管对象的槽位才能传给 `visit`；
2. **独占原生盒（`heap B` / `heap? B`）—— 显式工作栈防 C 栈溢出**：严禁 C 栈递归调用 `B_trace(self->b, visit)`；非空时 `jn_gc_mark_stack_push_custom(self->b, B_trace)` 压入 `MarkStack` 立即返回（绝不对 `malloc` 的 `heap B` 本体地址调 `visit`——其前方无 `JnGcHeader`）；
3. **内联结构体/元组/定长数组**：对内部所有 `GcTrace` 成员依次调用各自 `trace_fn`（嵌套层数编译期有限，C 栈深度 $O(1)$）；
4. **带标签 `enum` / `Option<T>` / `Result<T, E>`**：先读判别式，仅追踪当前活跃变体中含 `GcTrace` 的载荷字段；
5. **标准库动态容器（`Vec<T>` / `VecDeque<T>` / `HashMap<K, V>` / `LruCache<K, V>`）**：遍历活跃 `[0..len)` 元素（或已占用桶位）：元素为 `gc U` 时 `visit(&buf[i])`；元素为嵌套复合类型时将元素工作项压入 `MarkStack`（或扁平内联类型直接内联展开），严禁把内层容器结构体头当成托管对象指针传给 `visit`。

6. **栈闭包环境**（2026-10-25，06 号推演 R4）：编译器生成的环境结构按其捕获项逐项适用规则 1–5；含 `gc` 捕获时环境登记为复合根（§3.2 栈闭包环境）。
7. **擦除类型**（2026-10-25，06 号推演 R4；合并 01 推演 🟠-5）：`heap fn` 的环境盒头部与 `heap dyn Trait` 的 vtable 头部携带具体类型的 `trace_fn`（不含 `gc` 时为 null，追踪零成本）；持有擦除类型值的位置一律按“可能含 `gc`”处理，经头部描述符追踪（next/01 §2.2 vtable 头部表）。

**`String` 按位语义保留**：`String` 字段不是托管边（其 RC 堆母串在原生堆），`trace_fn` 不追踪 `String` 内部指针；对象无搬迁，`String` 的 16B 按位语义天然不受 GC 影响。

**错误值不含托管引用**（2026-10-25 改写，[错误载荷提案](../../../plan/archive/error_payload_plain_value_proposal.md)）：错误载荷限定为 `TrivialCopy ∧ Send` 的平凡值（core/04 §2.2），`gc T` 不能作载荷；带 `parent` 的错误经 `heap ErrorNode` 持有的也只是平凡载荷的链，因此错误类型**不满足 `GcTrace`**，无需冒泡词法根、catch 复合根登记或 `trace_fn` 穿透（原“`pub error` 载荷中的 `gc T`”与“parent 链衔接”两段作废；03 推演 F-4 / F-5、附录 B 第 12 条随之作废）。

**`SlotBuf<gc U>`**（MVP 白盒槽位缓冲）是 `GcTrace` 复合体，按规则 5 遍历占用槽位。

---

## 8. `E0215` 重写：托管对象禁创视图（L0）

> **本节验证状态**：按验证计划 §2.5 重写（删除移动条款、保留并重论证多别名条款）；开放问题 **`【待 dry-run 裁定】`**。

### 8.1 条款全文

**`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**：禁止从 `gc T` 托管对象（含经 `gc T` 路径到达的字段与内部容器，如 `gc_obj.items.as_slice()`、`gc_obj.title.as_str()`）创建任何 `IsView` 视图（切片 `[]T`、`str` 及一切栈绑定视图，视图谓词与 Origin 演算见 [`mvp/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md)）。

### 8.2 删除条款：GC 搬迁悬垂

原条款"视图可能因 GC 疏散搬迁宿主对象而悬垂"**整条删除**——本卷对象地址终身恒定，该失败模式已不存在。[^e0215]

### 8.3 保留条款：多别名绕过冻结（重新论证，对接 MVP 冻结公理）

保留理由与移动无关，源于 MVP 已裁定的两条公理在 `gc T` 别名下的不完备性：

1. **`gc T ∈ SharedValue`，词法名冻结对有别名宿主不完备**。[`mvp/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md) §3.2 的冻结完备性论证依赖"视图源为唯一所有者（栈值 `T` / 独占 `heap T`），按变量名静态冻结即完备（无别名绕过）"；`String` 因不可变 + RC 保活而豁免。但 `gc T` 是**可变** SharedValue（`val b = a` 自动 `retain`，§2.2）：视图 `s = gc_obj.items.as_slice()` 将 `gc_obj` 冻结，别名 `b = gc_obj` 却可执行 `b.items.push(own n)` 绕过冻结，触发 `Vec` 缓冲区 `realloc`，使 `s` 指向已释放内存——**该悬垂路径与 GC 是否移动对象完全无关**，故条款必须保留。
2. **for 循环容器冻结公理同样按名冻结**。[`mvp/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §4.4 裁定 `for item in c` 期间容器 `c` 结构只读；该冻结作用于容器绑定名。对栈上 `Vec<gc Node>`（`UniqueMove`，无别名）名冻结完备；但 `gc_obj.items`（经 `gc T` 路径到达的容器）可被 `gc_obj` 的任意别名绕过——同一不完备性。

### 8.4 合规遍历范式：`GcTrace` 容器的槽位索引 `for` 脱糖

为让 `for child in gc_obj.items { ... }` / `for (k, v) in gc_obj.table { ... }` 自然可用（且不向宿主函数注入虚假错误通道），编译器在 SurfaceAST → CoreAST 降级阶段对满足 `GcTrace` 的容器及 `gc T` 成员路径上的 `for` 循环，自动执行**免视图、免错误通道的槽位索引脱糖**（每次迭代重新读取 `len()`/槽位容量，当轮元素经操作提取绑定为词法根）：

```jenny fragment
// 1. 线性序列容器脱糖（单堆域串行下 __idx < c.len() 与取元素之间无挂起点，0 <= __idx < len 恒成立）：
var __idx: i64 = 0
while __idx < gc_obj.items.len() {
    val child: gc Node = gc_obj.items.__get_unchecked(__idx)  // 提取即建立词法根（影子槽 + root_rc++）
    process(child)
    __idx += 1
} // 本轮迭代末尾释放 child 词法根

// 2. 关联容器脱糖：按物理桶槽位扫描已占用槽位，0 视图、0 临时堆分配、0 错误通道：
var __slot: i64 = 0
while __slot < gc_obj.table.__slot_cap() {
    if gc_obj.table.__is_slot_occupied(__slot) {
        val k: K     = gc_obj.table.__slot_key_unchecked(__slot)
        val v: gc Node = gc_obj.table.__slot_val_unchecked(__slot)
        process_kv(k, v)
    }
    __slot += 1
}
```

**双重安全收益（重新论证）**：脱糖全程不产生 `IsView` 视图；即便循环体内经别名 `b = gc_obj` 修改容器导致缓冲区 `realloc`，下一次迭代仍通过最新 `len()`/`__slot_cap()` 读取槽位，当轮 `child`/`v` 受词法根保护（GC 不回收且地址恒定），100% 内存安全。

### 8.5 开放问题（`【待 dry-run 裁定】`）

是否可放宽为："允许从 `gc T` 借视图，但要求视图活跃区间内源对象存在词法根且容器结构只读"（只读遍历场景）——留待阶段 1 dry-run 结合别名分析可行性裁定。裁定前规范口径维持 §8.1 全禁。

---

## 9. 编译期静态防线与运行时协同总结（L0）

> **本节验证状态**：誊写自旧卷 §5（按新表示与 MVP 裁定改写）；待阶段 1 全场景复核。

| 编号 | 规则 | 机制 | 解决的问题 |
| :---: | :--- | :--- | :--- |
| 1 | **统一 8B 裸指针 + 影子帧/复合根精确根枚举** | `JnGcShadowFrame` 链 + `JnGcCompositeRoot` 双链表 + `trace_fn` | 0% 盲扫；破除 `gc A <-> gc B` 同堆环与 `gc A <-> heap B` / `gc A <-> Vec<gc A>` 跨堆死锁；热路径零间接 |
| 2 | **借用传参零 RC + `own` 易主零 RC** | 调用方词法根覆盖调用期；MVP core/02 §2.2 | 绝大多数调用 0 计数操作；间接/`dyn` 调用因地址恒定天然安全 |
| 3 | **2-bit 堆入度单父树当场级联释放** | `HEAP_NONE → HEAP_UNIQUE → HEAP_SHARED` + 写屏障 + 移除族对称协议 | 孤立对象与单父树/容器元素当场 O(1) 释放，免进 GC |
| 4 | **8B 代际弱引用（按需侧表）** | `JnWeakGcRef { entry_idx, gen }` + `JnGcWeakTable` ABA 校验 | 回指边免入图（整树当场释放）；拷贝 0 开销；对象销毁 O(1) 失效、0% 弱表扫描；默认零开销 |
| 5 | **跨堆所有权隔离（`E0208`）** | `own` 的操作数路径经过 `gc` 引用时，任何字段都不能单独移出（共享宿主的其他别名仍能看到它）；宿主独占时归 MVP `E0214`，两码按宿主是否共享划分、不会同时触发（2026-10-25 所有权细则提案 D2）；经 `gc` 路径对 `heap? U` 字段 `take()` 是否允许待阶段 2a | `finalize_fn` 级联释放 `heap U` 时无 Double-Free |
| 6 | **禁阻塞/分配析构进 GC（`E0213`）+ `in_finalizer` 守卫** | effect 推导静态判定 + 运行期重入守卫 | `finalize_fn` 纯非重入内存释放，不阻塞、不死锁、不重入 GC |
| 7 | **托管对象禁创视图 + 槽位索引 `for` 脱糖（`E0215` 重写版）** | §8：删移动条款，保留多别名绕过冻结条款 | 杜绝别名绕过冻结公理导致的视图悬垂；遍历无需宿主函数错误通道 |
| 8 | **显式存储（`E0216`）、无条件 `!Send` 与 `static` 分流（`E0704`/`E0706`）** | 签名显式区分 `T`/`heap T`/`gc T`/`gc(weak) T`；全局 `static` 限常量或 `shared(mode) T`；托管静态根强制 `@tls static` | 封死跨线程通道传递与全局 `static` 环境式跨域穿透 |

---

## 10. 阶段 1 五场景 dry-run 验证锚点

> **本节验证状态**：誊写自验证计划 §4 阶段 1（场景清单已拍板）；本卷条款与场景的映射供 dry-run 执行时逐条核对。2026-10-26 现状：阶段 1 推演由 [06 号根枚举完备性推演](../tests/06_gc_root_enumeration_dry_run.md) 承接（R1–R7 已落地；R6 两遍清扫经[独立评审](../../../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md) B2 重开）；下表场景 5 随错误载荷限定平凡值作废。

| 场景 | 覆盖的本卷条款 |
| :--- | :--- |
| 1. 双向树 + `gc(weak) T` 回指：构造/遍历/整树释放/弱失效 | §4.2 状态机、§4.3 级联释放、§5 侧表（含表膨胀上界） |
| 2. Fiber 取消：`ACTION_CANCEL` 中途帧影子槽 + 复合根 + 局部 `heap T` 逆序析构序 | §3.3 异步帧协议（含搬移窗口无安全点裁定项）、§3.1 死槽时机 |
| 3. 跨堆环 `gc A <-> heap B <-> gc A`：finalize 级联与 GC 追踪闭环 | §6.2–6.4 三阶段、§7 规则 2（工作栈防溢出）、`E0208`/`E0213` |
| 4. `gc dyn Widget` 异构容器：虚调用 + `is` 向下转型 + 转型绑定借用锚定 | §1.1 `gc dyn` 布局、§3 根枚举、MVP core/02 §4.6 借用绑定（对接 [`./01_traits_and_generics.md`](./01_traits_and_generics.md)） |
| ~~5. 错误载荷 `gc T`：Tier-1 内联 8B 指针 + 跨栈冒泡 + 捕获丢弃析构~~ | **作废（2026-10-25）**：错误载荷限定平凡值，不含 `gc T`（§7、core/04 §2.3） |

**准出**：0 个 🔴，且 §0.2 对照表无"仍存在"项；随后进入阶段 2（C99 原型，三指标见页首回归前置条件）。

---

## 附录 A：与旧 Immix 设计差异逐项列表

| # | 机制 | 旧设计（archive v2.0 分卷 16） | vNext 设计（本卷） | 理由 |
| :---: | :--- | :--- | :--- | :--- |
| 1 | 对象移动性 | Immix 单趟标记-疏散；碎片率 > 65% 块机会主义搬迁；旧载荷首 8B 转发指针 + `FORWARDED` 自愈 | 非移动 mark-sweep；地址终身恒定；无转发指针 | 用户裁定放弃可移动性；第二类失败模式（移动瞬间非追踪指针）整类消除；R1-§2.3 疏散回写通道缺陷、R2-§2.3 LOS 矛盾随之消除 |
| 2 | `gc T` 物理表示 | 词法根 4B 句柄索引 / 堆内边 8B 裸指针**双表示** | **一切场合 8B 裸指针** | 第一类失败模式（表示转换无协议）整类消除；S2-GAP-3（`gc dyn` 无槽位）、S6-GAP-13（句柄尺寸歧义）消除 |
| 3 | 根枚举 | `JnGcHandlePool` 非搬迁分页句柄池 + `active_head` 活跃链表 | `JnGcShadowFrame` 影子帧链（O(1) 注册/摘除）+ 复合根 | 句柄原始动机（免盲扫根枚举）由影子帧等价承接，且热路径解引用零间接 |
| 4 | `root_rc` 存储 | 句柄池槽位 `slot->root_rc`（24B 槽位） | 对象头 `JnGcHeader.root_rc`（对象同址） | 无句柄池；释放判定免间接寻址 |
| 5 | 传参 ABI | 三档：Tier-1 纯函数裸指针 / Tier-2 含 `AllocGC` 传句柄 / Tier-3 间接·`dyn`·热插拔保守传句柄 | 一律 8B 裸指针（与 `heap T` 同构） | 地址恒定 ⟹ 跨安全点裸指针天然安全；R2-§2.2 间接调用约定缺失问题整类消除 |
| 6 | 跨安全点规则 | "零裸指针驻留铁律" + 先求值右值后解引用左值 + 容器原地方法地址重算 | 全部删除 | 地址恒定 |
| 7 | 异步帧根 | 帧内嵌复合根节点，按值搬移须 `jn_gc_relocate_composite_root` 邻居改嫁 | 直接 `gc T` 字段 = 影子槽数组（稳定登记节点改 `base`）；复合字段 = 摘除/重注册三步协议 | R3-GAP-2（搬移改嫁）、S3-GAP-8（取消路径 GC 窗口）消除 |
| 8 | 弱引用实现 | 复用句柄槽位尾 4B 空隙存 `gen`（零膨胀依赖句柄池存在） | 按需侧表 `JnGcWeakTable { obj_ptr, gen }`；未调 `.weak()` 零成本 | 无句柄槽位可复用；ABA 代际思想保留 |
| 9 | `E0215` | 移动悬垂条款 + 多别名绕过冻结条款 | 删移动条款；保留多别名条款并对接 MVP core/02 §4.4 / core/03 §3.2 重新论证 | 移动不存在；多别名绕过与移动无关、依然成立（§8） |
| 10 | `HEAP_STATE` 三态机 + 级联释放 | `NONE → UNIQUE → SHARED` + 写屏障 + 当场级联 | **逐字保留**（仅 `root_rc == 0` 判定从句柄槽改读对象头） | 推演中表现最好的机制，用户裁定保留 |
| 11 | `composite_roots` 四类宿主 | 栈复合变量 / 异步帧复合字段 / `BumpArena`（2026-10-25 移除，next/04 第九轮） / `@tls static` 双链表 | **原样保留**（含 R1-§4 任意顺序摘除、arena 三步析构序） | 同上 |
| 12 | 域隔离 | `JnGcHeapDomain` 私有、无条件 `!Send`（`E0704`）、`static`/`@tls static` 分流 | **原样保留** | 同上；R2-§2.1 限定词修复已继承 |
| 13 | 永生根 | `JN_GC_RC_IMMORTAL` 于句柄槽位 `root_rc` | 同值于对象头 `root_rc`，对称短路不变 | 机制随迁 |
| 14 | LOS 语义 | 不搬迁（与"100% 可移动"声明矛盾，R2-§2.3） | 非移动下天然一致；无"可移动"声明 | 矛盾随非移动裁定消除 |
| 15 | 标记/清扫流水线 | 单趟标记-疏散（4 情况分支）+ 源块回收 | 纯标记-清扫（2 情况分支）+ 洞复位 | 疏散分支删除；洞复用细节 `【待 dry-run 裁定】` |

## 附录 B：`【待 dry-run 裁定】` 清单（汇总）

| # | 位置 | 待定项 |
| :---: | :--- | :--- |
| 1 | §2.1 | 对象头 12B 紧凑 vs 16B 对齐载荷的最终取舍 |
| 2 | §2.1 / §5.3 | 对象→弱表项反向定位：头部冗余 4B 存 `weak_entry_idx` vs 域侧哈希索引 |
| 3 | §2.3 | 纯 mark-sweep 下是否保留 Immix 块/行拓扑原形（碎片率与分配速度共同裁定，阶段 2） |
| 4 | §2.3 | 清扫后空闲洞复用策略（洞合并、游标复位顺序） |
| 5 | §3.1 | 影子帧槽位与寄存器分配冲突的逃逸分析规则（死槽置 NULL 边界） |
| 6 | §3.1 | 借用形参豁免影子槽登记的具体规则 |
| 7 | §3.3 | 异步帧影子槽登记节点的存储位置（纤程控制块内嵌 vs 域侧注册表） |
| 8 | §3.3 | 帧搬移三步协议窗口 ①–③ 内无分配安全点的对抗验证（场景 2） |
| 9 | §5.1 | `gc(weak)? T` 空位的具体编码（约束：零位宽膨胀） |
| 10 | §6.1 | 收集水位线阈值与堆增长策略（禁止预设数值） |
| 11 | §6.5 | 碎片率新风险：堆膨胀比 < 1.5× 目标值的实测裁定（阶段 2 指标 3；超标预案 = 可选 `^in(compact)` 域） |
| 12 | §7 | ~~错误载荷 `gc T` 跨 Tier-2 scratch 槽位期间的根登记织入位置~~ **作废（2026-10-25）**：错误载荷限定平凡值，不含 `gc T` |
| 13 | §8.5 | `E0215` 只读放宽条款（词法根 + 容器只读前提下的借视图） |
| 14 | §7 | `SlotBuf<gc U>` 的 trace_fn 形态（parent 链部分 2026-10-25 作废：错误值不含托管引用） |
| 15 | §6.4 | 终结期同轮白对象的可见性：两遍清扫下的原生资源悬垂（附录 D，2026-10-26 用户暂缓裁定） |

## 附录 C：回收策略候选路线（🔬 待裁定，2026-10-25）

> **定位**：本卷 §2.2（`root_rc` 不变式）与 §4（`HEAP_STATE`、写屏障、单父树级联释放）是**路线 A 的现行文本**。03 号推演（F-1 / F-2 / F-3）、审计 🔴-3 与 05 号核查（SI-6 / SI-7）表明它的计数规则不完备；用户 2026-10-25 裁定：回收策略是重大决策，先把可行路线并列写入本卷，比较后再定。裁定前 §2.2 / §4 保持原文不动，候选路线只在本附录描述。
> **分析与过程**：[`gc_structural_route_decision.md`](../../../plan/gc_structural_route_decision.md)；根枚举推演：[06 号](../tests/06_gc_root_enumeration_dry_run.md)。

### C.1 各路线共用的部分（不随路线变化）

- **根枚举**（§3）及 06 号推演的修复 R1–R7（2026-10-25 已落地于 §1.1、§3.1 第 5–7 条、§3.2 第 4–6 类与栈闭包环境、§3.3 第 3、5 条、§6.4、§7 规则 6–7）：安全点活跃集公理、句柄表作为第五类宿主、`FiberLocal` / `@tls` 登记、闭包环境与擦除类型的追踪描述、析构与摘根次序、两遍清扫、冷纤程登记。任何路线的内存安全都建立在这一层上。
- **非移动 mark-sweep**（§6）作为回收不可达对象（含环）的机制；Immix 块 / 行拓扑、LOS、水位线等布局与性能项（附录 B 第 1–4、10、11 条）。
- **`gc(weak) T` 代际侧表**（§5）、`E0215`（§8）、`trace_fn` 合成法则（§7）、域隔离与 `¬Send ∧ ¬Sync`（§2.4、next/02 §5.1）。

### C.2 候选路线

| 路线 | 计数的对象 | 写入堆字段时 | 释放时机 | 环 |
| :--- | :--- | :--- | :--- | :--- |
| **A 修补**（现行设计补全） | `root_rc` 只数栈上具名绑定；堆内入度由 2 位 `HEAP_STATE` 近似（0 / 1 / 多） | 写屏障推进 `HEAP_STATE`；复合值写入时对其中每条 `gc` 子边递归推进 | 无栈根且处于单父树中的对象当场级联释放 | mark-sweep |
| **B 逃逸位** | `root_rc` 只数栈上具名绑定；`HEAP_STATE` 收缩为一个粘性“已逃逸”位 | 存到具名局部以外的任何位置即置位 | 无栈根且从未逃逸的对象当场释放 | mark-sweep |
| **C 纯追踪** | 不计数 | 无写屏障 | 收集时 | mark-sweep |
| **D 统一引用计数** | 全部强引用（局部、字段、元素、环境、池载荷），与 `String` 同一机制 | 覆写三步（retain 新值、release 旧值，core/02 §3.1 第 7 条） | 计数归零当场释放（迭代级联） | mark-sweep；回收时对指向存活对象的出边 release |
| **E 延迟引用计数** | 只数堆内引用（字段、元素、环境、池载荷）；栈上引用不计 | 同 D，但只对存入堆的位置计数 | 堆计数归零的对象进入零计数表；在回收点扫描根，未被根引用者释放 | mark-sweep |

E 是 Deutsch–Bobrow 延迟引用计数，工业界高性能实现（如 Immix 上的 LXR）采用这一族做法：栈上读写最频繁，不计数；需要判断“无人引用”时，借助精确根枚举一次性确认。Jenny 已有精确根枚举，具备这一前提。

### C.3 各路线对已知缺陷的处置

| 缺陷 | A | B | C | D | E |
| :--- | :--- | :--- | :--- | :--- | :--- |
| F-1 复合值绕过入度推进 | 补“复合值写屏障”（递归推进） | 消失（任何存出即置位） | 消失 | 消失（复制即逐字段 retain） | 消失（存入堆即逐字段计数） |
| F-2 栈复合值字段的计数归属 | 补规则：字段计入 `root_rc` | 消失（字段初始化即置位） | 消失 | 消失（与其他引用同样计数） | 消失（栈上不计，由根扫描覆盖） |
| F-3 容器元素 retain 与屏障冲突 | 规定只走屏障 | 只置位 | 消失 | 只 retain | 只计堆计数 |
| 审计 🔴-3 模式绑定是否计数 | 须裁定 | 须裁定 | 消失 | 借用绑定不计，复制 / 消费绑定计（与 `String` 相同） | 消失（栈上不计） |
| SI-6 / SI-7 | 同 F-1 / F-3 | 同左 | 消失 | 消失 | 消失 |

### C.4 比较

| 维度 | A | B | C | D | E |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 规则的组织方式 | 逐语法点列举触发点，须维护“`gc` 边位置 × 转移方式”封闭表 | 列举“存出”触发点 | 无计数规则 | 类型驱动，复用 `SharedValue` / `retain_fn` | 类型驱动（只在存入堆时），另需零计数表与回收点协议 |
| 规则遗漏的后果 | UAF | UAF | 无计数类风险 | 计数由类型统一生成，不存在逐点遗漏 | 同 D |
| 无环对象的释放 | 单父树当场 | 仅未逃逸者当场 | 收集时 | 当场 | 下一个回收点 |
| 写入期成本（L2，待实测） | 绑定计数 + 屏障 + 复合值递归 | 绑定计数 + 置位 | 无 | 每次复制 / 存入 / 销毁计数（借用与移动可消除） | 只在存入堆时计数 |
| 回收期成本（L2，待实测） | 少量 mark-sweep | mark-sweep | 全部靠 mark-sweep，堆峰值最高 | 只为环 mark-sweep | 回收点扫描根 + 环 mark-sweep |
| 析构钩子时机 | 部分即时 | 少量即时 | 全部推迟 | 无环即时 | 推迟到回收点 |
| 与 `String` 心智模型一致 | 否 | 否 | 否 | 是 | 部分 |
| 规范改写量 | 大（三卷联动扩写） | 中 | 中（以删减为主） | 中（改写 §2.2 / §4 为 `String` 同机制） | 大（零计数表、回收点协议为新机制） |

### C.5 裁定依据与实测计划

纸面比较可以排除结构上不可靠的路线，但 C / D / E 之间的取舍取决于实测数据。建议把验证计划阶段 2 的 C99 微原型改为**同一底座、多路线对照**：

1. **共同底座**：Immix 分配器、影子帧与复合根（含 R1–R7）、mark-sweep、弱侧表；
2. **路线插件**：C（无计数）、D（全引用计数）、E（堆计数 + 零计数表）；A / B 仅在 D / E 表现不佳时补测；
3. **负载**：
   - W1 树的构建与整体丢弃（单父结构）；
   - W2 有环图的持续增删；
   - W3 大量只在局部使用的短命对象；
   - W4 长寿共享缓存与短命对象混合；
   - W5 异步帧挂起与取消；
4. **指标**：吞吐、最大暂停、堆峰值与存活比、计数指令数、析构钩子从“最后引用消失”到执行的延迟；正确性指标沿用阶段 2 原准出项（10⁶ 次混合负载零泄漏、零双释）。

裁定时机：阶段 2 原型数据回填后，按“是否需要无环对象即时释放”与实测成本在 C / D / E 中选定；选定后删除本附录其余路线，回写 §2.2 / §4。


---

[^abi]: **原设计**：旧卷 §3.1 操作 2——按 `effects [AllocGC]` 传递闭包分三档传参 + "跨安全点零裸指针驻留铁律"。**改写理由**：① 可移动性已裁定放弃，地址恒定使裸指针跨安全点天然安全；② MVP core/04 已裁定 `effects` 不进签名（推导诊断事实），按签名副作用分档的前提不复存在。
[^effects]: **原设计**：旧卷以显式 `effects [AllocGC]` 签名子句标注分配安全点。**改写理由**：MVP core/04 §4 裁定 `AllocGC` 降级为推导诊断事实、不进签名；安全点改由编译器对函数体的分配副作用推导闭包识别，语义等价。
[^e0215]: **原设计**：旧卷 `E0215` 双条款（GC 搬迁悬垂 + 多别名绕过冻结）。**改写理由**：验证计划 §2.5 裁定——移动已不存在，搬迁条款删除；多别名条款与移动无关，对接 MVP core/02 §4.4 冻结公理与 core/03 §3.2 冻结完备性论证重新论证保留。

## 附录 D：终结期同轮白对象的可见性（🔬 待论证，2026-10-26）

> **状态**：用户 2026-10-26 裁定暂不决策，待进一步论证（[阶段评审处置计划](../../../plan/stage_report_review_followup.md) §6 第 1 条）。台账 GC-R6、IR-B2。

### D.1 问题

§6.4 承诺：同一轮的白对象可能互相引用，任何一个对象的钩子运行时，本轮其他白对象都必须仍可读。现行两遍清扫只推迟了**托管内存**的回收，原生资源仍会提前释放，有两条路径：

1. **第一遍逐对象释放原生字段**（[阶段报告独立评审](../../../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md) B2）：`A ↔ B` 为同轮死环，`A` 有 `native: heap Native` 字段。先终结 `A`，`finalize_fn` 释放 `A.native`；随后 `B` 的钩子读 `self.a.native.value`，触及已释放的原生盒。`E0213` 只禁副作用标签，不禁这种读取。
2. **用户钩子主动释放字段**（处置计划 §4.2.2 A）：core/02 §3.4 第 5 条允许钩子内 `drop self.f`、`own self.f`，`heap?` 字段可 `.take()`，经 `mut self` 方法还可间接整体覆写。即使把原生释放统一推迟到全部钩子之后，先运行的钩子仍可释放自己的字段，后运行的钩子照样读到悬垂资源。合成析构的第二阶段若复用普通完整析构，字段自身的用户钩子也会再运行用户代码（处置计划 §4.2.2 B）。

### D.2 候选方案

| | **A：保留“完整可读”** | **B：钩子不经 `gc` 引用读其他对象** |
| :--- | :--- | :--- |
| 思路 | 终结期间不释放任何白对象的任何资源，直到全部用户代码结束 | 让同轮白对象在钩子里互不可见，释放次序就不影响安全 |
| 规则 | ① 标记结束后冻结白集合 W，各遍只处理 W；② 第一遍执行 W 的终结闭包内全部用户钩子（含独占子对象、容器元素的钩子）；③ 静态禁止这些钩子释放、覆写或破坏性修改 owning 字段，经方法间接实施的路径也须拦截；④ 第二遍是**不执行任何用户代码**的纯原生 teardown，不复用普通完整析构；⑤ 快路径（§4.3）与清扫路径拆分“用户钩子 / 原生 teardown”职责，钩子与原生释放各恰好一次；⑥ 终结期 panic 或宿主释放失败即 abort；⑦ 任何钩子运行前统一失效 W 的全部弱项 | 新增推导事实 `AccessGC`（解引用 `gc U` / `gc? U`，或升级 `gc(weak) U` 后解引用；按调用图传递，间接调用保守取有），并入 `E0213`：可进入 `gc T` 的类型（与现行 `E0213` 同一适用范围，含其独占子对象与容器元素）的 `drop` 推导集含 `AccessGC` 即报错。钩子仍可读写 `self` 的字段（含 `drop self.f`）。A 的 ①⑥⑦ 照收；清扫维持“逐对象钩子 + 原生释放 → 统一回收托管内存”两遍 |
| 代价 | 规则面大：要追踪钩子经方法间接的破坏性修改；快路径与清扫路径的终结拆成两套 | 表达力损失：钩子不能顺 `gc` 邻居做清理（如从仍存活的父对象注销自己），这类需求要改为显式的 `close()` API |
| 开放问题 | ③ 的“破坏性修改”能否用推导事实闭合，还是要限制钩子可调用的方法 | `AccessGC` 对擦除调用（`heap fn`、`dyn`）保守取有的误报面；与回收路线（附录 C）的交互，如路线 D 下无环对象当场释放、钩子即时运行时是否仍需此限制 |

### D.3 论证要求

裁定前须完成：两方案各自对 D.1 两条路径与“白对象死环 + 原生字段 + 后续钩子读取”的对抗推演；与附录 C 回收路线的交叉评估（不同路线下钩子的运行时机不同）；`E0213` 重定（next/02 附录 B-5）的同批条文。

