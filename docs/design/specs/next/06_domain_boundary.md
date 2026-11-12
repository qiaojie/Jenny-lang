# Jenny vNext 规范 · 06：域际边界（跨域迁移通道 + 外来内存域细则）

> **成熟度**：草案（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：vNext 候选（deferred 特性回归时的目标文本）。**Part A 依赖托管堆 `gc T`，Tier 为【vNext】；Part B 依赖 FFI 章节，Tier 为【deferred】。MVP 准出前编译器不实现本卷任何特性。**
> **验证状态**：**全卷草案**——本卷是**评审与纸面推演对象，不是实现依据**。**Part A（跨域迁移通道）为候选提案：无已落锤裁定，全节 🔬；Part B（外来内存域细则）为 core/00 已有骨架的细化展开，已裁定条款忠实固化、待拍板项 🔬 标注。两部分均无实现义务。**
> **选材出处**：
> - 总纲与铁律：[`../../mvp/specs/core/00_memory_model.md`](../core/00_memory_model.md) §1 域表外来内存行、§2.3 用户担保区行、§4.1 铁律 2（跨域所有权不转移）与铁律 4（外来内存双向规则）、附录 B 第 1 条（跨域迁移通道未定义）与第 5 条（FFI 遗留裁定点）；
> - `mask [Unsafe]` 规则：[`../../mvp/specs/core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §5.3；
> - `CStr`/`Temp_ffi` 溯源：[`../../mvp/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md) 附录 A；
> - FFI 白盒桥接条文骨架：[`../../mvp/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) 附录 B（`E0505`/`E0510`、`bindgen-c`、`@repr(C)`）；
> - 搬迁目标侧（托管堆分配与对象头）：[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §1–§4；
> - `Send`/`Sync` 显式否定基例缺口：[`../tests/02_concurrency_dry_run.md`](../tests/02_concurrency_dry_run.md) F-02。
> **回归前置条件**：① 本卷经评审与纸面 dry-run（产出落 [`../tests/`](../tests/)），Part A 候选形态拍板；② Part B 所引 `mask [Unsafe]`/`Temp_ffi`/FFI 条文以 MVP 各卷现行文本为准复核零冲突；③ 拍板后持证据回写 `mvp/specs/` 定稿（core/00 附录 B 第 1/5 条销号）。在此之前本卷仅为评审与推演对象。
> **纪律声明**：已落锤裁定忠实固化，不发明新语义；待拍板项一律 🔬 标注并指回 core/00 附录 B 条目编号；记号按命名统一提案（[`../../../plan/naming_unification_proposal.md`](../../../plan/backlog/naming_unification_proposal.md)，2026-10-24 拍板并完成 N2 迁移）书写：`heap T`、`gc T`、`arena T`、`handle T`、`borrow T`；**跨域迁移表面 `^Node.from(...)` / `*Node.from(...)`（§1）仍用旧写法登记**——新表面未定，🔬 暂不迁移（提案 §6.3）；性能类措辞一律为"目标值（待实测）"。

---

## Part A：跨域迁移通道（🔬 全节候选提案，均无实现义务）

> **本节验证状态**：**全部内容为新提案**——core/00 附录 B 第 1 条登记"跨域迁移通道未定义：原生对象 ↔ 托管对象的显式搬迁 API（新分配 + 逐字段拷贝的具体形态）两卷均无（§4.1 铁律 2 只有原则）"。本 Part 是该条目的**候选解法**，供评审与纸面推演，每一条 API 形态均待拍板。唯一不可协商的前提是 core/00 §4.1 **铁律 2 本身**（已落锤，见 §A.5）。

### A.0 问题定位

Jenny 的原生独占堆（`heap T`，唯一所有者 + 词法确定性死亡）与托管堆（`gc T`，域私有 + 统一引用计数 / 影子帧 / 后备追踪，见 [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md)）是两个活性追踪机制完全不同的域。core/00 §4.1 铁律 2 裁定：`own` 移交只发生在同一表示内部（`heap T`→`heap T`、`gc T`→`gc T`），**跨域迁移必须经显式构造（新分配 + 逐字段拷贝）**。但该"显式构造"的 API 形态、字段级拷贝规则、错误通道均未定义——本 Part 给出候选方案。

### A.1 候选 API 形态（🔬 core/00 附录 B 第 1 条）

以下两种形态互为备选，**形态本身待拍板**：

```jenny fragment
// 🔬 候选形态甲：自由函数式（对称双向）
pub fn gc_from(own p: heap Node) -> gc Node !     // 原生 → 托管
pub fn heap_from(own g: gc Node) -> heap Node !   // 托管 → 原生

// 🔬 候选形态乙：构造器式（目标域类型承载入口）
val g = ^Node.from(own p)?
val p = *Node.from(own g)?
```

候选要点（两形态语义等价，仅表面语法不同）：

1. **签名三态**：源参数一律 `own`（消费源，见 §A.2）；返回目标域引用；
2. **错误通道**：迁移涉及目标域分配，分配失败经错误通道上报，签名带 `!`（core/04 §1 顶层简写 `T!`）；具体错误类型定名（如 `AllocError` 变体）🔬 待拍板（随附录 B 第 1 条一并裁定）；
3. **命名**：`gc_from` / `heap_from` / `.from` 均为占位候选，最终命名 🔬 待拍板（且受命名统一提案流程约束，本卷不抢先定名）。

### A.2 迁移语义：新分配 + 逐字段深拷贝 + `own` 消费源（🔬）

迁移一次操作的语义定义：

1. **目标域新分配**：在目标域分配新对象——托管方向经 `jn_immix_alloc` 分配并建立 `JnGcHeader`（`rc` 初始 1、影子槽登记，[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §2.1/§4.1）；原生方向经 `jn_alloc_box` 分配堆壳；
2. **逐字段深拷贝**：按 §A.3 的字段规则把源对象图复制到目标域——**不是按位 `memcpy`**，含指针字段的对象图须逐节点穿透复制；
3. **`own` 消费源**：源对象随 `own` 移交死亡——原生方向源 `heap T` 在拷贝完成后按词法级联析构释放（含其原生子图）；托管方向源 `gc T` 失去该强引用（`rc--`），归零即析构，否则按 03 卷规则回收。**迁移后源指针值严禁再使用**（σ 状态机 `Moved` 死槽纪律，core/00 §2.2）。

```jenny fragment
// 例：原生子树整体迁入托管域
struct Node {
    id: i64
    name: String
    next: heap? Node    // 原生子图：穿透深拷贝（§A.3 规则 1）
}

fn migrate(own p: heap Node) -> gc Node ! {
    val g: gc Node = gc_from(own p)?   // 🔬 候选形态甲；p 在此移交死亡
    return g                  // own 易主，rc 净零（03 卷 §2.2 第 1 条）
}
```

### A.3 字段规则的域适配（🔬 除标注"已裁定"外）

逐字段类型 × 迁移方向的适配矩阵（原则性条款引自各卷已裁定规则，组合成本矩阵为 🔬 候选）：

| # | 字段类型 | 迁移规则 | 依据 |
| :-: | :--- | :--- | :--- |
| 1 | `heap U` / `heap? U`（原生堆字段） | **穿透深拷贝**：递归迁移整个原生子图，目标域中重建同构节点 | core/02 §3.3 原生对象图为独占树（已裁定）；穿透复制规则本身 🔬 |
| 2 | `String` | **RC 语义不变**：按 SharedValue 常规拷贝（retain），迁移后两侧各自持有 RC 母串的独立引用 | core/01 §3.2 字符串两态 + RC（已裁定）；跨域场景无特判 🔬 |
| 3 | 视图字段（`str`/`[]T`/栈绑定视图） | **禁迁**：含视图字段的类型不可跨域迁移，编译错误（`E0203` 变体——视图不得堆驻留） | core/03 五条封锁公理之禁堆驻留（已裁定）；诊断码归属 🔬 |
| 4 | `gc U` / `gc(weak) U`（托管字段，GcTrace 相关） | 迁入托管域：作为托管对象字段写入，按统一引用计数 `rc++`（2026-10-26）；迁出托管域：🔬 待拍板（深拷贝为新原生图 vs 禁止） | 03 卷 §2.2 / §4 统一引用计数（2026-10-26 已裁定）；迁出方向规则 🔬 |
| 5 | GcTrace 复合字段（`Vec<gc U>` 等） | 迁入托管域：新宿主按复合根/trace_fn 规则在新域登记 | 03 卷 §3.2/§7（已裁定）；登记织入点 🔬 |
| 6 | `raw T`（外来指针字段） | **指针值拷贝**：`TrivialCopy` 8B 地址值原样复制，无所有权迁移、无活性担保转移（担保仍归用户，Part B §B.3） | core/00 §3.2 表示矩阵（已裁定） |
| 7 | `handle(own) T` / `handle T` / `borrow T` | 🔬 待拍板（Handle 池域绑定，跨域迁移语义未定义） | core/00 §6（方案 §7/§8 已落锤部分未覆盖迁移） |

### A.4 错误通道（🔬）

- 迁移签名携带错误通道（`-> gc T !` / `-> heap Node !`）：目标域分配失败时 `raise`，**源对象不被消费**（`own` 移交在分配成功后才生效——失败路径源保持 `Alive`，调用方可照常使用或降级处理）；
- 失败时序（先分配后消费 vs 先消费后分配回滚）🔬 待拍板，本卷建议"先分配后消费"以保证失败无副作用；
- 错误类型层级（专属 `AllocError` vs 复用现有分配错误通道）🔬 待拍板，随 core/00 附录 B 第 1 条一并裁定。

### A.5 禁止隐式迁移（铁律 2 不变，已裁定）

本 Part 的任何候选形态都**不改变** core/00 §4.1 铁律 2：

- **严禁隐式跨域迁移**：不存在 `heap T` 到 `gc T`（或反向）的隐式转换、自动提升、赋值兼容；把 `heap T` 值传给 `gc T` 形参（或反向）是类型错误；
- 迁移只能经 §A.1 的显式 API 发起，且必须 `own` 消费源——**迁移是所有权事件，不是类型强转**；
- 传参三态语义不受影响：同域内 `own`/借用规则原样适用（core/02 §2），跨域只多出"显式搬迁"这一条新通道。

### A.6 正反例（🔬 候选语料）

```jenny fragment
// ✅ 正例：显式搬迁，own 消费源
fn promote(own p: heap Node) -> gc Node ! {
    val g: gc Node = gc_from(own p)?   // 分配失败时 p 不被消费，? 传播后 p 随帧级联析构
    return g
}

// ❌ 反例 1：隐式迁移（铁律 2）
fn take_gc(n: gc Node) -> void { ... }
fn bad(own p: heap Node) -> void {
    take_gc(p)                // ❌ 编译错误：heap Node 与 gc Node 无赋值兼容
}

// ❌ 反例 2：借用迁移（迁移必须 own 消费源）
fn bad2(p: heap Node) -> void {
    val g: gc Node = gc_from(p)?       // ❌ 编译错误：gc_from 要求 own，默认借用不足
}

// ❌ 反例 3：视图字段禁迁
struct SliceHolder { buf: []u8 }       // 含视图字段
fn bad3(own h: heap SliceHolder) -> void {
    val g: gc SliceHolder = gc_from(own h)?   // ❌ 编译错误（E0203 变体）：视图字段不可跨域迁移
}
```

---

## Part B：外来内存域细则骨架（core/00 骨架细化，【deferred】）

> **本节验证状态**：core/00 §1 域表、§3.2 表示矩阵、§4.1 铁律 4 已补外来内存行/条（**已落锤骨架，本 Part 细化展开、不改语义**）；遗留裁定点全部 🔬 标注并指回 core/00 附录 B 第 5 条。FFI 完整章节（`bindgen-c`/调用约定/回调细节）不在本卷范围（见 [`../../../plan/archive/next_memory_model_volumes_plan.md`](../../../plan/archive/next_memory_model_volumes_plan.md) §5 显式不做）。

### B.1 `raw T` 类型定义

| 属性 | 规则 | 状态 |
| :--- | :--- | :--- |
| 物理表示 | 8B 地址值（64-bit 目标） | 已裁定（core/00 §3.2） |
| 所有权特征 | `TrivialCopy`——可自由拷贝（区别于 `heap T` 的 `UniqueMove`） | 已裁定（core/00 §3.2） |
| 所有权义务 | **无所有权、无析构**：Jenny 从不自动释放外来内存；无计数、无活性追踪（外来内存零元数据前提，core/00 §1 裁决要点 4） | 已裁定 |
| 分配者 / 死亡触发 | 外部（C `malloc` / 第三方库 / OS API）；释放时机由外部约定 | 已裁定（core/00 §1） |
| 可空表示 | 默认可空 vs `raw T?` 独立可空形式 | 🔬 待拍板（core/00 附录 B 第 5 条 (a)） |
| 定名 | `raw T` 记号本身 | ✅ 已拍板（命名统一提案 2026-10-24，[`naming_unification_proposal.md`](../../../plan/backlog/naming_unification_proposal.md)） |
| 线程亲和 | 外部约定；默认 `¬Send ∧ ¬Sync`（§B.4） | 🔬（豁免机制） |
| 诊断构建 | 如需追踪只能走**地址键侧表** opt-in，且必须与正常对象头方案解耦 | 已裁定（core/00 §1 裁决要点 4） |

### B.2 `mask [Unsafe]` 义务（引用 core/04 §5.3，已裁定）

外来内存的两类危险操作**必须**圈入 `mask [Unsafe]`（core/04 §5.3 原文条款，本卷不重述仅落实其 FFI 投影）：

1. **解引用裸 C 指针**；
2. **调外部裸 C 函数**。

围栏规则：

- `mask` 可于函数头或块级圈定，**阻断 `Unsafe` 向上推导**（诚实防火墙定位与 `mask [Lock]` 同构）；
- **`mask` 块内获取的资源（裸指针等）严禁逃逸出作用域，逃逸即编译错误**（core/04 §5.3 原文）；
- `mask` 属用户担保区（core/00 §2.3）：检查器信任，责任移交用户。

```jenny fragment
// 调外部裸 C 函数 + 解引用外来指针，全程圈入 mask [Unsafe]
fn foreign_len(p: raw CBuf) -> i64 {
    mask [Unsafe] {
        return c_buf_len(p)   // 调外部裸 C 函数必须 mask [Unsafe]
    }
}

// ❌ mask 块内资源禁逃逸
fn bad_escape(p: raw CBuf) -> raw u8 {
    mask [Unsafe] {
        val q: raw u8 = c_buf_data(p)
    }
    return q                  // ❌ 编译错误：mask 块内获取的资源逃逸出作用域
}
```

### B.3 外来内存双向规则展开（core/00 §4.1 铁律 4，已裁定骨架 + 🔬 细则）

铁律 4 三条逐向展开：

**(a) Jenny 对象持 `raw T` 字段 ✅（已裁定）**：`raw T` 是 `TrivialCopy` 值、无所有权义务，可作为任何域对象（栈 struct / `heap T` / `gc T` 字段）的成员；但**解引用须 `mask [Unsafe]`，且指针值不得逃逸出 mask 作用域担保圈**（§B.2）。跨域迁移场景下该字段按指针值拷贝（§A.3 规则 6）。

**(b) C 侧持 Jenny 对象地址 = 用户担保区（已裁定骨架）**：回调/异步写回场景下 C 侧持有 Jenny 对象地址时——

- **地址稳定性由"非移动"承诺满足**：MVP 原生堆与 vNext 托管堆均非移动（03 卷 §0.1 取舍 1），对象地址终身恒定，C 侧存址不会因 GC 搬迁失效；
- **活性担保归用户**：用户须保证 C 侧使用期间对象存活——如保持词法绑定（原生 `heap T`：所有者不死亡）或持有一个已计数的强引用（托管 `gc T`：`rc > 0` 期间不析构）；Jenny 不为该担保提供任何自动机制；
- 把 Jenny 对象地址交给 C 侧的 API 形态（取址语法、是否强制 `mask [Unsafe]`）🔬 待拍板（随 FFI 专章，core/00 附录 B 第 5 条）。

**(c) C buffer 投影为视图走 `Origin = {Temp_ffi}`（已裁定骨架）**：外来缓冲投影为 `[]u8`/`str` 视图时，溯源根为 `Origin = {Temp_ffi}` 局部临时（core/03 附录 A，随 FFI 章节回归）——即该视图按局部临时溯源规则冻结与封锁，不得堆驻留、不得 `return` 给比调用点长寿的宿主。`CStr`（C 侧 NUL 结尾字符串）的 `Temp_ffi` 溯源细则 🔬 待拍板（core/00 附录 B 第 5 条 (b)）。

### B.4 `Send`/`Sync` 基例（默认判定 2026-10-25 拍板；豁免机制 🔬）

`raw T` 默认 `¬Send ∧ ¬Sync`（[next/02 §5.1](./02_concurrency_and_fiber.md) 判定表第 4 行；[Send / Sync 补全提案](../../../plan/archive/send_sync_completion_proposal.md) Q4）。理由：`raw T` 虽为 `TrivialCopy` 标量值，但指向的外来内存的线程亲和由外部约定，按结构判为可发送会误判安全。

🔬 待定：显式担保豁免机制（跨线程传递外来指针时由用户担保），随本卷 FFI 部分一并定义。

### B.5 动态库与 Jenny 运行时域（范围限制，2026-10-26 裁定 D-6）

本卷定义跨动态库协议之前，**动态库不得共享 Jenny 句柄表或运行时域**：各自链接的动态库各自分配 `type_id`（[next/05 §2.1.1](./05_handle_and_runtime_borrow.md)），共享同一张句柄表即可能碰撞，使跨类型复用表项的安全论证失效。待定的跨动态库全局注册 / 保留段 / 碰撞检测协议见附录 A 第 13 条。

## 附录 A：待拍板清单（与 core/00 附录 B 双向可追）

| # | 位置 | 待拍板项 | 指回 |
| :-: | :--- | :--- | :--- |
| 1 | §A.1 | 跨域迁移 API 形态（自由函数式 vs 构造器式）与最终命名 | core/00 附录 B 第 1 条 |
| 2 | §A.1 / §A.4 | 迁移错误通道的具体错误类型定名与层级 | core/00 附录 B 第 1 条 |
| 3 | §A.3 规则 3 | 视图字段禁迁的诊断码归属（`E0203` 变体 vs 新码） | core/00 附录 B 第 1 条 |
| 4 | §A.3 规则 4 | 托管 `gc U` 字段**迁出**托管域的规则（深拷贝 vs 禁止） | core/00 附录 B 第 1 条 |
| 5 | §A.3 规则 5 | GcTrace 复合字段迁入时的复合根/trace_fn 登记织入点 | core/00 附录 B 第 1 条 |
| 6 | §A.3 规则 7 | `handle(own) T` / `handle T` / `borrow T` 字段的跨域迁移语义 | core/00 附录 B 第 1 条（与第 8 条 Handle 裁定点联动） |
| 7 | §A.4 | 迁移失败时序（先分配后消费 vs 回滚） | core/00 附录 B 第 1 条 |
| 8 | §B.1 | `raw T` 可空表示（默认可空 vs `raw T?`；定名已拍板） | core/00 附录 B 第 5 条 (a) |
| 9 | §B.3 (b) | Jenny 对象地址交给 C 侧的取址 API 形态与 `mask` 义务 | core/00 附录 B 第 5 条 |
| 10 | §B.3 (c) | `CStr`/`Temp_ffi` 溯源细则 | core/00 附录 B 第 5 条 (b) |
| 11 | §B.4 | `raw T` 显式担保豁免机制（默认 `¬Send ∧ ¬Sync` 已于 2026-10-25 拍板） | core/00 附录 B 第 5 条 (d) + next/tests/02 F-02 |
| 12 | Part B 全节 | FFI 白盒桥接 `E0505`/`E0510`、`bindgen-c`、`@repr(C)` 细则 | core/00 附录 B 第 5 条 (c) + surface/02 附录 B（**本卷显式不做**，随 FFI 专章） |
| 13 | §B.5 | 跨动态库共享句柄表 / 运行时域时 `type_id` 全局唯一的协议（全局注册、保留段或碰撞检测） | next/05 §2.1.1（台账 IR-M5） |

## 附录 B：本卷固化的已落锤裁定索引（非 🔬 部分溯源）

| 裁定 | 出处 | 本卷位置 |
| :--- | :--- | :--- |
| 跨域所有权不转移；跨域迁移必须显式构造（新分配 + 逐字段拷贝） | core/00 §4.1 铁律 2 | §A.0 / §A.2 / §A.5 |
| 禁止隐式迁移（无隐式转换/自动提升） | core/00 §4.1 铁律 2 | §A.5 |
| 视图不得堆驻留（视图字段禁迁的依据） | core/03 封锁公理（`E0203`） | §A.3 规则 3 |
| `raw T`：8B 地址值、`TrivialCopy`、无所有权无析构、无元数据 | core/00 §1/§3.2 | §B.1 |
| 解引用裸 C 指针、调外部裸 C 函数必须 `mask [Unsafe]`；mask 块内资源禁逃逸 | core/04 §5.3 | §B.2 |
| 外来内存双向规则三条（持字段 ✅ / C 侧持址 = 用户担保 / C buffer 投影 `Temp_ffi`） | core/00 §4.1 铁律 4 | §B.3 |
| 地址稳定性 = 非移动承诺（原生堆与托管堆均非移动） | core/00 §4.1 铁律 4 (b) + next/03 §0.1 取舍 1 | §B.3 (b) |
| `own` 易主净零计数、`Moved` 死槽移交点纪律 | core/00 §2.2 + core/02 §2.2 | §A.2 |
| 托管侧分配/对象头/`rc`/复合根登记机制（2026-10-26 写屏障删除） | next/03 §1–§4 | §A.2 / §A.3 |
