# 第 11 章：Arena 批量分配域（Arena Domain: `BumpArena` & `arena T`）

> **短代号**：`R11` ｜ **所属篇**：第三篇 · 动态存储域与托管堆 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：显式单所有者批量分配域 `BumpArena` 与无品牌运行期校验胖指针族（`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T`）的权威规范；同步条款现行，与 `StrandSerial` / `WorkStealing` / `@tls static` 的并发衔接随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：本章为 Arena 域操作语义、物理表示、全局表与双轨借用纪律的权威正文；存储卡片见 [`R07 §6`](./07_storage_classes.md)，内存公理见 [`R06 §9`](./06_memory_model_and_axioms.md)（`A4`、`A5`、`A9`、`A11`、`A15`），运行期借用体系见 [`R12`](./12_handle_and_runtime_borrow.md)，底层运行期库设计见 [`runtime/03`](../runtime/03_arena_and_handle_rt.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 域定义、分配 API 与物理表示

### 1.1 定位：单所有者与批量分配域

1. **唯一所有者**：`var arena = BumpArena.new(cap)` 绑定是域内存的唯一所有者（`UniqueMove` 句柄，§3.1）；域内对象无个体所有权、无个体析构权，死亡统一发生在域销毁点（§2）。`BumpArena` 作为 `struct` 非空拥有字段时与宿主同寿（字段不可置空、不可单独销毁）。
2. **分配产物为运行期校验胖指针**：`new arena(a) T { ... }` 一律产出 16B 胖指针 `arena(mut) T` = `{ idx, gen, obj }`（§1.2），可隐式降级为只读 `arena T`（§4.2）。全部 `arena` 族胖指针均为 `TrivialCopy`、非视图（`¬IsView`）、内建可空，可自由拷贝、跨函数返回与存入结构体或堆容器（局部必死域逃逸报 `E0322`，§4.6）。
3. **全体对象平凡可写与动态切片**：全部 Arena 对象满足 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`（§6.2），域销毁不逐对象执行析构。文本使用只读 24B `arena str`（§6.5），动态列表使用 24B `arena []T` / `arena(mut) []T`（§6.6）。
4. **运行期兜底不可旁路**：胖指针的有效性由访问时的表项代际号与归属域校验担保（§4.1），读写冲突由首块头部活跃读写侧表与域级读者计数 `KR` 保护（§4.2）；后端检查消除纯属编译优化，不改变语言可见语义（§4.3、§4.4）。
5. **批量死亡与显式传递**：内存峰值等于域存活期累计分配量，域内对象不可单独提前释放；`BumpArena` 经 `a: BumpArena`（只读借用）或 `mut a: BumpArena` 形参显式传递。

### 1.2 物理表示

```c
typedef struct JnArenaRef {
    uint32_t idx;           /* 全局分段 arena 表项序号（§3.2） */
    uint32_t gen;           /* 代际号：与表项 gen 相等即域存活 */
    void*    obj;           /* 指向域内对象载荷 */
} JnArenaRef;               /* 16B（32 位 12B），TrivialCopy；一切存储语境统一 16B */

typedef struct JnArenaSliceRef {
    uint32_t idx;           /* 全局分段 arena 表项序号（§3.2） */
    uint32_t gen;           /* 代际号 */
    void*    ptr;           /* 指向切片首元素或字符串首字节 */
    size_t   len;           /* 元素数（arena []T / arena(mut) []T）或字节数（arena str） */
} JnArenaSliceRef;          /* 24B（32 位 16B，R02 §1.5），TrivialCopy；arena str / arena []T / arena(mut) []T 共用 */
```

### 1.3 分配 API、结果类型与示例

```jenny
pub struct AstNode { kind: i64 }
pub error ParseError { Bad }
fn count_nodes(root: arena AstNode) -> i64 { return 1 }

pub fn parse_expr(arena: BumpArena, src: str) -> arena AstNode ! ParseError {
    val node: arena AstNode = new arena(arena) AstNode { kind: 1 }
    return node
}

fn compile_unit(src: str) -> i64 ! ParseError {
    var arena: BumpArena = BumpArena.new(4096)       // 句柄 = 域内存唯一所有者
    val root: arena AstNode = parse_expr(arena, src)?
    return count_nodes(root)                         // 只读共享：自由拷贝传参
} // arena 词法作用域结束：gen++ → 读者计数为 0 即释放全部块，否则延迟释放（§2）
```

- **分配形态与只读借用**：写作 `new arena(a) T { ... }`，类型头参数 `a` 只接受命名绑定 `a: BumpArena`（临时值如 `new arena(BumpArena.new(4096)) ...` 被文法拒绝）。分配只写入从未分配过的字节与分配器游标、不修改任何既有对象的值，按 [`R07 §6`](./07_storage_classes.md) 第 3 行的追加型内部状态处理，因此对 `a` 只需只读借用；写 `new arena(mut a)` 报 `E0105` 并提示删去 `mut`。
- **结果类型与求值次序**：`new arena(a) V` 一律产出 16B 胖指针 `arena(mut) V`（可隐式降级为 `arena V`）；结果类型在声明行可见，名义构造 `val x = new arena(a) Node { … }` 可免显式标注（[`R01 §1.1`](./01_declarations_expressions_and_control_flow.md)）。求值时类型头参数 `a` 先于操作数，各求值一次。

---

## 2. 域销毁与延迟释放语义

**域销毁（Domain Destruction）**是 Arena 域唯一的死亡触发：`BumpArena` 值析构——包括词法作用域出口织入 `BumpArena_drop(&arena)`、显式 `drop arena` 语句（[`R08 §3.4`](./08_ownership_and_borrowing.md)）、以及 `own` 移交终点（字段覆写或变量重绑定导致的旧值析构）。规范**不设原地重置 API**，域生命期严格等于所有者生命期（词法可知）。

**销毁前提**：销毁不需要静态独占访问；逻辑失效经表项 `gen++` 即时完成，此后对残存胖指针的 `get()` / `get_mut()` 返回 `ArenaError.Invalid`（§4.1）。由于对象类型满足 `ArenaStorable`（§6.2），不存在需要析构的内容，也不含托管堆引用，域销毁不遍历对象、不运行用户代码。

**销毁序**：

1. **逻辑失效**：表项 `gen++`（1 条写指令，$O(1)$）；`gen` 达到饱和上限 `u32::MAX` 的表项标记永久退役（§3.2）。
2. **读者计数为 0**：释放全部底层块（含首块，首块头部元数据随之消失）；表项未退役则归还执行载体本地 freelist。时间复杂度为 $O(\text{块数})$，无逐对象访问，不运行用户代码。
3. **读者计数非 0（延迟释放）**：当仍有派生借用存活时，表项记录首块头部地址（`pending_head`）并置 `pending = 1`，块暂不释放、表项暂不归还 freelist；最后一个借用退出并释放计数时（§4.2）见到 `pending == 1` 即执行第 2 步。延迟期间新访问一律按已翻转的 `gen` 失效，已存活的派生借用仍安全读取有效内存。同一函数内词法可判的“派生借用存活期销毁所有者”仍在编译期报 `E0202` 拒绝。

**重新使用模式**：需要清空复用时，销毁旧域并重绑定新值（`a = BumpArena.new(cap)` 或字段覆写），旧域即刻析构失效、新域分配新表项或复用表项。规范不暴露底层块复用 `recycle` API，运行时实现可在执行载体内部透明缓存释放的底层块供后续 `BumpArena.new` 复用。

---

## 3. 域级元数据：句柄、首块头部与全局分段 Arena 表

### 3.1 `BumpArena` 句柄（可移动）与首块头部（地址稳定）

```c
/* 用户侧句柄：UniqueMove，可自由移动或作为 struct 字段 */
typedef struct BumpArena {
    struct JnArenaHeader* head;   /* 首块头部，地址稳定 */
    uint32_t              idx;    /* 全局 arena 表项序号 */
    uint32_t              gen;    /* 本域的代际号 */
} BumpArena;

typedef struct JnArenaHeader {                /* 位于首块起始处，随首块释放 */
    uint8_t*             bump_ptr;
    uint8_t*             bump_limit;
    uint32_t             mut_count;           /* 活跃 mut 根对象 / 单切片元素首地址计数 */
    void*                mut_inline[4];       /* 内联活跃 mut 首地址小多重集（按条目值匹配删除，超 4 项扩小数组） */
    uint32_t             read_count;          /* 活跃只读借用根对象首地址计数 */
    void*                active_reads[16];    /* 内联非原子活跃只读借用侧表（超阈值切小哈希表，零对象头） */
    uint32_t             slice_read_count;    /* 活跃切片只读视图区间计数（0 时零开销） */
    /* active_slice_reads: (ptr, byte_len) 活跃切片只读区间表，防止写检查点与活跃切片只读视图冲突 */
    uint32_t             slice_mut_count;     /* 活跃切片独占可变视图区间计数（0 时零开销） */
    /* active_slice_muts: (ptr, byte_len) 活跃独占可变切片区间表；全部读写与 @safe 入口按字节区间反向求交 */
    /* ... 底层块链表（布局属实现，§3.4） ... */
} JnArenaHeader;
```

设计要点：

- **句柄可移动、头部不动**：`BumpArena` 句柄可自由移动（存入 `Document` 字段、`own` 移交、随 `struct` 整体搬迁）；首块头部位于首块起始处，地址终身稳定；**已发出的胖指针既不引用句柄也不引用头部**，只持有 `(idx, gen)` 与对象地址 `obj`。
- **借用存活期间允许移动句柄**：读者计数保存在全局表项（§3.2），移动句柄不改变表项位置与代际，因此在派生借用存活期间移交句柄本身合法。

### 3.2 进程级全局分段 `ArenaTable`：销毁后唯一留存的元数据

```c
#define JN_DOMAIN_UNBOUND  0ull  /* 跨线程移交在途（远期扩展）或表项已销毁空闲 */
#define JN_IDX_NONE        0xFFFFFFFFu

typedef struct JnArenaEntry {
    uint64_t owner_domain;       /* 当前独占拥有该 Arena 的并发域 ID（64 位单调不回绕、终身不复用） */
    uint32_t gen;                /* 代际号：域销毁时 gen++，饱和 (u32::MAX) 即永久退役 */
    uint32_t borrow;             /* 活跃读者 / 可写借用计数 KR（仅在 owner_domain == current_domain 上非原子增减） */
    uint32_t pending;            /* 延迟释放标记（1 = 销毁时 borrow > 0，待最后一个借用退出时释放块） */
    uint32_t prev_owned;         /* 本载体活跃 Arena 侵入式双向链表前驱 idx（JN_IDX_NONE 表示无） */
    uint32_t next_owned;         /* 本载体活跃 Arena 侵入式双向链表后继 idx（供域退出 O(本域残留数) 清理） */
    uint32_t _pad;
    void*    pending_head;       /* 待释放的首块头部指针 JnArenaHeader* */
} JnArenaEntry;
```

- **两级分段全局表与确定性复用**：进程维护全局唯一分段页数组 `JnArenaEntry* pages[MAX_PAGES]`（已分配页终身不搬移、不释放，`pages[idx >> 12][idx & 0xFFF]` 无锁寻址）；每个执行载体维护本地确定性空闲 `idx` 栈（local LIFO freelist）与本载体活跃 Arena 双向链表头 `owned_arena_head: u32`，保证单域及确定性仿真下表项复用顺序确定，且域结束协议（[`R13 §10`](./13_gc_and_managed_heap.md) 第 7 步）仅需遍历本载体链表以 $O(\text{本域残留数})$ 完成清理。
- **并发域身份 `current_domain_id: u64`**：进程维护从 `1` 起的全局单调递增计数器，每个新建堆域或 worker 领取唯一非零 64 位 `domain_id`（终身不复用、不回绕）。在 `v0.2` 单线程规范下，`BumpArena` 与 `arena` 族保持 `Send = false`（§7.1），`owner_domain == current_domain` 恒成立。
- **`gen` 饱和即永久退役**：胖指针的 `obj` 直接指向域内存而不经表项间接寻址，`gen` 回绕会导致误把已释放内存判为存活；因此 `gen == u32::MAX` 的表项永久退役且永不归还 freelist，彻底消除回绕可能。
- **按需分配零全民税**：首次调用 `BumpArena.new` 时按需分配首页；不使用 Arena 的程序零内存与运行期开销。

### 3.3 逐对象零计数与谱系定位

- **逐对象零元数据**：域内对象无对象头、无引用计数、无标记位；存活单元是整个域，销毁成本与对象数量无关（**目标值（待实测）**）。
- **谱系定位**：域内存的物理回收位于死亡确定性谱系最左端的词法确定性档（[`R06 §1.1`](./06_memory_model_and_axioms.md)）；胖指针的有效性判定采用运行期表项代际号与借用计数校验，与 `handle T` 同属显式失效机制族。

### 3.4 底层块管理

- `BumpArena.new(cap: isize)` 的 `cap` 指定**首块容量**（`requires cap >= 0`）；`cap < 0` 或超过单次分配上限（含溢出）触发统一可恢复级故障 **`BAD_LENGTH`**（始终检查，Release 不关闭；编译器静态可证合法时可省去检查）。首块用尽后自动追加新块，已分配对象永不移动。
- 底层内存不足触发致命级故障 **`OUT_OF_MEMORY`**，与原生堆同类（[`R04 §6`](./04_errors_and_effects.md)、[`R05 §6`](./05_modules_blueprints_and_stdlib_surface.md)）。
- 块大小增长策略、块缓存与复用策略属实现期性能参数，详见 [`runtime/03`](../runtime/03_arena_and_handle_rt.md)。

---

## 4. 双轨借用纪律：运行期兜底与后端消除边界

### 4.1 访问、显式检查与 `@safe` 直访门控

**内建可空与不可嵌套规则**：

- **全部** `arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 均为**内建可空、可能失效**的胖指针——值可为 `null`（`idx = u32::MAX`），也可因所属域已销毁而失效；对用户侧二者经 C15 规范化不可区分（与 [`R12 §1`](./12_handle_and_runtime_borrow.md) 同口径）。判空统一写 `p == null` / `p != null`（布尔判等，不触发类型窄化）；`null` / `some(...)` 模式仅限 `T?`，写 `p is null` 或 `match p { null -> ... }` 报 `E0345_TYPE_MISMATCH`。
- 禁止冗余可空包装：`arena? T` / `arena(mut)? T` / `arena? []T` / `arena(mut)? []T` 报 `E0331_REDUNDANT_ARENA_NULLABLE`。
- 禁止直接内层可空：`arena T?`（含分组 `arena (T?)`）报 `E0304`（[`R02 §8`](./02_type_system.md)）；需要指向可空值时经具名 `struct` 字段表达。

**默认轨显式检查接口**：

```jenny_decl
pub error ArenaError {
    Invalid,          // null、归属域不匹配或所属域已销毁
    Borrowed,         // 目标对象 / 切片处于冲突的活跃读 / 写借用中（默认轨零隐式故障）
}
```

| 调用 | 返回类型 | 语义说明 |
| :--- | :--- | :--- |
| `x.get()` | `T ! ArenaError` / `[]T ! ArenaError` / `str ! ArenaError` | 单对象在借用位置（直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)`、方法接收者 `p.get()?.m(...)`）原地只读借用并登记 `active_reads` + `KR`，在复制位置（`return p.get()?`、`S { f: p.get()? }` 等）按位复制得 `T`；`arena str` / `arena []T` / `arena(mut) []T` 产出只读视图并登记 `active_slice_reads` + `KR`（可写切片另发 `W0306`）；失效返 `ArenaError.Invalid`，冲突返 `ArenaError.Borrowed` |
| `x.get_opt()` | `T?` / `[]? T` / `str?` | 同上，失效或借用冲突均返回 `null`（零故障） |
| `x.get_mut()` | `T ! ArenaError`（单对象可写借用绑定） / `mut []T ! ArenaError` | 单对象 `arena(mut) T` 校验四表无冲突后登记入首块头部 `active_muts` 并持 `KR`；整段切片 `arena(mut) []T` 校验四表（`active_muts` / `active_reads` / `active_slice_reads` / `active_slice_muts`）无字节区间重叠后整段登记入 `active_slice_muts` 并持 `KR`，返回一等独占可变切片 `mut []T`（`Origin = {arena_local:m@seq}`，§4.2、§6.6）；失效返 `ArenaError.Invalid`，冲突返 `ArenaError.Borrowed` |

```jenny
struct Node {
    kind: i64
    next: arena Node
}

fn title_of(node: arena Node) -> i64 ! ArenaError {
    val n: Node = node.get()?            // n 非空且已校验
    if n.next.get_opt() is some(m) {     // 不想传播错误时
        return m.kind
    }
    return n.kind
}
```

- **校验条件**：先判 `x.idx != u32::MAX`，再查全局表项 `entry.owner_domain == current_domain && entry.gen == x.gen`（`v0.2` 单线程下 `owner_domain == current_domain` 恒成立），失配返回 `ArenaError.Invalid`（`get_opt()` 返回 `null`）。
- **来源根与防逃逸**：`get()`（含单对象借用位置与切片/字符串）与 `get_mut()` 产出的局部借用绑定（[`R08 §4.1`](./08_ownership_and_borrowing.md)）**是自己的来源根**：`Origin = {b}`，属局部令牌，从它派生的视图不得离开所在函数（逃出报 `E0328`）；存活期间持有域读者计数 `KR`（§4.2），确保绑定结束前块不被释放。
- **禁止隐式脱壳**：`arena T` / `arena []T` / `arena str` 传入期望 `: T` / `: []T` / `: str` 位置时不得隐式脱壳，必须显式写 `p.get()?`（或在合法 `@safe` 覆盖下写 `*p`），否则报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（`@safe` 永不豁免 `E0216`）。子串/子切片 `s[i..j]` 与 `s.len()` 只读取胖指针自身字段，不查表项。

**直接访问双轨门控**：

- **无前端局部静态免检**：全部 6 类直接访问——① 字段读/写（`p.f`、`p.f = v`）、② 非同名方法穿透（`p.m(...)` / `(*p).m(...)`）、③ 显式解引用读/写（`*p`、`*s`、`*p = v`）、④ 切片单元素下标与 `for` 迭代（`s[i]`、`s[i] = v`、`for x in s`）、⑤ `mut` 实参（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`）、⑥ 闭包 `mut` 捕获（`fn[mut p.f]`、`fn[mut s[i]]`）——在无合法 `@safe("非空理由")` 覆盖时**一律报 `E0329_ARENA_ACCESS_UNPROVEN`**，提示改用 `get()?` / `get_opt()` / `get_mut()?` / `set(v)?` 或标注 `@safe("理由")`。
- **接收者同名解析**：`p.m(...)` 优先解析为 `arena` 胖指针内建闭集方法（`get`、`get_opt`、`get_mut`、`set`、`len`、`at`、`eq`、`clone`），非闭集方法在 `@safe` 覆盖下透明穿透至目标类型 `T`。当 `p.m(...)` 命中内建闭集且实参个数不符报 `E0346` 或实参类型不符报 `E0345` 时，若目标类型 `T` 存在同名方法，诊断附提示“当前解析为 `arena` 内建方法，若需调用目标类型同名方法请写 `(*p).m(...)`”。
- **`@safe("非空理由")` 放行与闭包边界**：函数级 `@safe("…")`（仅限 `.jn` 有体实现，写于 `.jni` 报 `E0112`）覆盖函数体但**不进入内部嵌套闭包体**；语句级 `@safe("…")` 仅覆盖简单语句且不进入嵌套闭包体；空串 `@safe("")` 报 `E0112`；覆盖范围内既未放行 `E0329` 也未消除 `W0201` / `W0306` 时报 `W0307_UNUSED_SAFE_ATTR`（[`R16 §2`](./16_attributes_registry.md)）。
- **运行期兜底与诊断**：`@safe` 放行的每次直访在运行期仍先校验 `x.idx != u32::MAX && entry.owner_domain == current_domain && entry.gen == x.gen`，失配触发可恢复级运行期故障 **`ARENA_STALE_ACCESS`**（同步单线程基线下终止进程，[`R04 §6`](./04_errors_and_effects.md)；诊断事件携带逻辑点位、`(idx, gen)` 与所处 `@safe` 申明位置及理由）。默认轨 `get()` / `get_mut()` / `set()` 的失效与借用冲突全部走错误通道（`ArenaError.Invalid` / `ArenaError.Borrowed`），零隐式故障。

### 4.2 写入、活跃读写侧表写独占与域级读者计数 `KR`

**全体 Arena 对象平凡可写**：

- `new arena(a) T { … }` 一律产出 `arena(mut) T`，可隐式降级为只读 `arena T`，反向赋值或经只读 `arena T` / `arena []T` 写入报 `E0324`；`arena(mut) str` 报 `E0323`。
- 写权限由类型承载（`TrivialCopy`，不按 `val` / `var` 区分）。
- **四类只读借用入口与复制位置界线**：
  - **四类只读借用入口**（零拷贝原地借用，登记 `active_reads` / `active_slice_reads` 并持 `KR`，与活跃 `active_muts` 及 `active_slice_muts` 互斥；读-读不冲突）：① 只读 `self` 方法调用 `p.m(...)` / `(*p).m(...)`（`@safe` 放行）；② 只读实参 `foo(*p)` 及默认轨 `foo(p.get()?)`、`p.get()?.m(...)`；③ 显式局部只读借用绑定 `val r = p.get()?`（`val r: T = p.get()?`）；④ 视图借用 `*s` / `for x in s` / `s.get()?`（`arena str` / `arena []T` / `arena(mut) []T` 登记切片字节区间入 `active_slice_reads` 并持 `KR`，派生视图逃出函数报 `E0328`）。
  - **复制位置与单字段读不对称规则**：`return p.get()?`、`val v: T = *p`、`return *p`、`S { f: p.get()? }` 等不形成借用绑定的整值复制槽位，校验并检查 `active_muts` 与 `active_slice_muts` 冲突后按位复制 `T` 并立即结束临时借用（不留存 `active_reads`）；`p.get_opt()` 遇失效或与 `active_muts` / `active_slice_muts` 冲突统一返回 `null`。**单字段读取 `p.f` / `s[i].f`** 不入 `active_reads`、不持 `KR`、不查单对象 `active_muts`，**但必须按对象/元素字节区间反向求交 `active_slice_muts`**（命中则报 `RUNTIME_BORROW_VIOLATION`），确保一等 `mut []T` 活跃期间经任意 `arena` 入口的并发读均被拦截。平凡 Arena 对象内联定长数组取视图报 `E0325`；隐式脱壳报 `E0216`。

**逐对象活跃读写借用侧表写独占（零对象头）**：首块头部 `JnArenaHeader`（§3.1）维护 `active_muts`（活跃 `mut` 根对象/单切片元素首地址）、`active_reads`、`active_slice_reads` 与 `active_slice_muts`（活跃一等 `mut []T` 字节区间表）。从 `arena(mut)` 产生可写访问的 6 类封闭入口为：

1. **单对象或单切片元素的 `mut self` 方法接收者**：`@safe` 直访 `p.m(...)` / `s[i].m(...)`，以及默认轨临时链式 `p.get_mut()?.m(...)` / `p.get_mut()?.f.m(...)` / `s.get_mut()?[i].m(...)`（默认轨与活跃借用冲突返回 `ArenaError.Borrowed`，调用返回即释放计数与侧表项；只读 `p.get()?.m(...)` 调用 `mut self` 报 `E0106`）→ 校验四表（含 `active_slice_muts` 反向求交）后登记 `p.obj` / `&s.ptr[i]` 入 `active_muts` 并持 `KR`，允许 `self.o` 可空窄化。
2. **单对象或单切片元素的 `mut` 实参**（含字段路径 `f(mut p.f)` / `f(mut s[i].f)` 登记根首地址，含 `v0.4` `async fn` 原地借用）→ 校验四表后入 `active_muts` 并持 `KR`，允许 `param.o` 窄化。
3. **单对象或单切片元素的闭包 `mut` 捕获** → 校验四表后入 `active_muts` 并持 `KR`，允许 `g.o` 窄化。
4. **单对象局部 `val g = p.get_mut()?`**（含 `s.at(i).get_mut()?`）→ 校验四表后入 `active_muts` 并持 `KR`，允许 `g.o` 窄化。
5. **整段切片局部 `val m: mut []T = s.get_mut()?`** → 进入前校验 `active_muts`、`active_reads`、`active_slice_reads`、`active_slice_muts` 四表无字节区间重叠（任一重叠返回 `ArenaError.Borrowed`），随后整段登记 `(s.ptr, s.len * sizeof(T))` 入 `active_slice_muts` 并持 `KR`，产出**一等独占可变切片 `mut []T`**（`Origin = {arena_local:m@seq}`，仅排除在普通绑定锁外、照常参与 `E0203` / `E0207` 块寿命与 `E0328` 函数逃逸判定）。`m` 可直接传给 `mut []T` 形参、调用 `swap` / `slice_mut` / `split_at_mut`，且 `m` 自身单元素写入免逐元素检查点（排他性由静态双轨 `Origin` + `Loan` 锁与运行期 `active_slice_muts` 共同保证）；下标路径仍不窄化（`E0345`）。
6. **单次写入临时左值**（`n.f = v`、`s[i].f = v`、`p.get_mut()?.x = v`、`*x = v`、`x.set(v)`）→ **不入 `active_muts`**，在右值与下标求值后、按位写入前必过 `active_muts`、`active_reads`、`active_slice_reads` 与 `active_slice_muts` 四表写检查点（计数为 0 快路径零侧表查找）。冲突分流：默认轨 `p.get_mut()?.x = v` / `x.set(v)?` 先于写入返回 **`ArenaError.Borrowed`**，`@safe` 直访 `n.f = v` / `s[i].f = v` / `*x = v` 先于写入报可恢复故障 **`RUNTIME_BORROW_VIOLATION`**。

- **进入 / 退出保序与内部子路径**：第 1～5 类写借用进入时先校验 `owner_domain` 与 `gen`、检查 `borrow < u32::MAX`、再按字节区间查四表（默认轨返回 `ArenaError.Borrowed`，`@safe` 直访先于修改报 `RUNTIME_BORROW_VIOLATION`），未命中再 `borrow++` 并入集；只读借用与单字段读进入时按字节区间查 `active_muts`（单字段读不查 `active_muts`）与 `active_slice_muts`（默认轨 `get()` 返回 `ArenaError.Borrowed`、`get_opt()` 返回 `null`，`@safe` 直访报 `RUNTIME_BORROW_VIOLATION`），未命中再 `borrow++` 并入 `active_reads` / `active_slice_reads`（单字段读与整值复制不留存侧表）；退出严格逆序（先移出侧表项，再 `borrow--`）。已跨入的 `self` / `param` / `g` / `r` / `m` 内部子操作走普通所有权路径或双轨 `Origin` + `Loan` 锁由 `A3` 把关，不重复入集。
- **可空窄化三类对齐**：① 经 `arena` 胖指针字段路径（`if n.next != null`）永不窄化，按未窄化 `T?` 报 `E0345`（`@safe` 不可豁免）；② 切片下标路径（`s[i]`、`m[i].o`）永不窄化（`E0345`）；③ 已入集的单对象只读/可写借用路径（`self.o`、`param.o`、`r.o`、`g.o`）照常窄化。
- **相等 / 哈希总原则**：`p == t` 统一按 C15 规范化比较胖指针身份（满足 `Eq`，禁 `Hash` / `Ord`，[`R03 §1.2`](./03_traits_and_generics.md)），与值类型混写报 `E0345`；按内容比较写 `p.get()? == t.get()?` / `*p == *t`。
- **已知边界**：无活跃 `mut` 借用时的多副本单次交错写只影响读到的值，按 [`R06 §8.4`](./06_memory_model_and_axioms.md) 登记为已接受边界；存在同对象活跃 `mut` 借用时由上述四表侧表拦截。

```jenny
struct Block {                         // 平凡：只含 arena 指针与标量
    succ: arena Block                  // arena T 本身可空（§4.1），缺省为 null
    pred: arena Block
    id: i64
}

fn link(a: arena(mut) Block, b: arena(mut) Block) -> void ! ArenaError {
    a.get_mut()?.succ = b              // 平凡对象经 arena(mut) 写入：校验归属域与代际，过四表写检查点
    b.get_mut()?.pred = a
}
```

**派生借用与域级读者计数 `KR`**：

域级读者计数是普通对象运行期借用（[`R12 §6.2`](./12_handle_and_runtime_borrow.md)）的特例，根对象为整个 Arena 域：计数由借用点生成的隐式守卫（`KR` 能力，[`R08 §3.2`](./08_ownership_and_borrowing.md)、[`R13 §8.5`](./13_gc_and_managed_heap.md)）持有，在守卫的每个运行析构的出口恰好释放一次（[`R08 §4.7`](./08_ownership_and_borrowing.md)）；守卫仅为本函数局部，**读者计数不跨函数移交**。

- **持计数范围**：四类只读借用入口与 `get_mut()` 产出的局部可写借用在其存活区间内持有域读者计数 `KR`；单次字段读取与整值复制槽位不持续持有；读者之间不冲突。
- **延迟释放**：`BumpArena` 析构时计数非零则延迟释放底层块，直到最后一个借用退出并释放计数时见到 `pending == 1` 再释放（§2 第 3 步）。
- **计数溢出保护**：读者数上限为 `u32::MAX`；已为 `u32::MAX` 时再递增触发可恢复级故障 **`BORROW_COUNT_OVERFLOW`**，绝不回绕（避免回绕到 0 触发提前释放），覆盖全部取计数点（派生视图、借用绑定、只读与可写方法调用）。
- **词法可判拒绝**：同一函数内派生借用存活时对域所有者执行重绑定 / `drop` / 覆写，编译期报 `E0202`（[`R06 §9.4`](./06_memory_model_and_axioms.md) `A15`）。
- **禁止派生视图逃出调用**：从 Arena 派生的来源（借用绑定 `{b}`、切片 `get_mut()?` 令牌 `{arena_local:m@seq}`、直接访问的域所有者位置）一律为局部令牌，派生视图经返回或写入外部 `mut` 去向逃出所在函数报 **`E0328_ARENA_VIEW_ESCAPES_CALL`**（[`R09 §3.3`](./09_views_and_origin.md)、[`R09 §3.4`](./09_views_and_origin.md)）。需要向调用方传递域内内容时，返回 `arena T` / `arena str` / `arena []T` 胖指针或复制为拥有值。
- **分配不触碰计数**：`new arena(a) …` 只推进 bump 游标或追加块，已分配对象不移动，不涉及借用计数。
- **与句柄域的差异**：Arena 无需 `rcheck` 围栏（`arena T` 类型本身即声明）；派生借用保持普通视图并受 [`R09`](./09_views_and_origin.md) 视图公理约束，无可逃逸 guard，长期持有直接存胖指针本身；变异密集场景应选用 [`R12`](./12_handle_and_runtime_borrow.md) 的 `handle T`。

### 4.3 双轨总原则：运行期兜底不可旁路，后端消除纯优化

1. **运行期校验不可旁路**：默认轨（`get()?` / `get_opt()` / `get_mut()?` / `set()?`）与审计直访轨（`@safe` 放行 `E0329`）在运行期均执行空值、归属域与代际号校验（§4.1）以及活跃读写侧表与 `KR` 维护（§4.2）；区别仅在于异常处理通道（默认轨走 `ArenaError.Invalid` / `ArenaError.Borrowed`，直访轨走 `ARENA_STALE_ACCESS` / `RUNTIME_BORROW_VIOLATION`）。
2. **无前端静态免检，ABI 恒定**：前端不提供绕过 `E0329` 的自动免检；后端仅按 §4.4 两类前提在优化层消除冗余检查指令，表示、传参、签名语义零变化——`arena T` / `arena(mut) T` **全语境恒 16B**，`arena str` / `arena []T` / `arena(mut) []T` **全语境恒 24B**。
3. **默认显式，直访留痕**：无 `@safe` 直接访问一律报 `E0329`，由调用者显式选择 `get()?` 检查或以 `@safe("非空理由")` 申明直访并纳入审计。

### 4.4 溯源边界与后端检查消除前提

判定分层服从 [`R06 §9.4`](./06_memory_model_and_axioms.md) `A15`：编译期可判必然失效的局部必死域逃逸（R4 封闭局部域溯源）报 `E0322`（§4.6），同函数派生借用存活期销毁域报 `E0202`（§4.2）；前端不做免检放行，后端优化消除严格服从以（绑定，实例版本）为单位的 kill 点溯源与以下两类前提（CFG 汇合与循环回边保守判不等；将 `BumpArena` 以 `mut` 传入被调方在调用方按 kill 点处理）：

| 运行期检查 | 后端消除前提（纯优化，语义零变化） | 无法证明时的回退 |
| :--- | :--- | :--- |
| 表项代际号与空值校验 | 证明同一区间内前导校验已支配当前访问，且区间内无 `BumpArena` kill 点（重绑定、字段覆写、`drop`、`mut BumpArena` 传参或未知用户调用） | 保留运行期校验 |
| 借用侧表登记项与 `KR`（`active_reads` / `active_muts` / 切片侧表） | 除满足上述无 kill 点、无未知调用、无 `.await` 外，**必须额外证明区间内无任何可能别名的写检查点**（如 `q.set(z)?`、`q.f = v`） | 保留侧表登记与 `KR` |
| 表示与 ABI | **全语境恒 16B**（`arena str` / `arena []T` 恒 24B，§1.2）；消除仅发生在使用点指令 | — |

### 4.5 视图 `from` 边界、诊断标识与泛型 / `dyn`

- **与视图 `from` 脱钩**：Arena 不设签名级域标注；视图场景的签名级 `from` 逃生舱（[`R09 §3.3`](./09_views_and_origin.md)、[`R09 附录 A`](./09_views_and_origin.md)）独立维持，与 Arena 无关。
- **逻辑诊断标识**：`ArenaError.Invalid` 与 `ARENA_STALE_ACCESS` 的诊断事件携带 Arena 逻辑身份 `(idx, gen)` 与逻辑源代码点位，不使用裸内存地址。
- **泛型 / `dyn` 边界**：`arena T` / `arena []T` / `arena str` 均为普通 16B / 24B 胖指针，泛型实例化与 `dyn` 擦除零额外变换。

### 4.6 自由返回、存储与局部必死域拒绝（`E0322`）

`arena` 胖指针可自由随返回值、`Document` 结构体、堆对象或容器跨函数传递与存储，无需在返回或存储处附加 `@safe`（安全性由默认轨 `get()?` 校验与 `@safe` 直访轨 `ARENA_STALE_ACCESS` 运行期兜底保证）。

**必然失效情形编译期拒绝（封闭局部域溯源，`@safe` 不可豁免）**：

- **来源（封闭）**：仅限当前函数局部 `val` / `var` 绑定的 `BumpArena`（不含形参、`own` 形参与宿主字段）。
- **传播（封闭）**：直接产物（`new arena(a) ...`、`a.alloc_str(...)`、`a.alloc_slice*`、`a.empty_slice()`）仅沿局部绑定复制/重赋值与局部 `struct` / 元组 / 数组字面量字段传播（不跨 `at()` / 子切片 / 函数调用 / `Vec.push`）。
- **移出豁免**：只要该局部 `BumpArena` 在当前函数体内存在任意 `own` 移出（例如先外存 `r` 再 `return Document { arena: own a, root: r }`、`sink(own a)` 或存入外部字段），则 `a` 在出口不必然销毁，豁免 `E0322`；仅当 `a` 全程从未被 `own` 移出且其产物经 `return` 或存入更长寿位置（`mut` 形参、`heap` / `handle`、外部容器、逃逸闭包）逃出时，报 **`E0322_ARENA_REF_OUTLIVES_DOMAIN`**，`@safe` 不可豁免：

```jenny expect=E0322
struct Node { kind: i64 }

fn make() -> arena Node {
    var a: BumpArena = BumpArena.new(4096)
    return new arena(a) Node { kind: 1 }   // ❌ E0322：a 在出口必然销毁，返回的指针必然失效
}
```

---

## 5. 自引用结构：Document 模式

当一个结构体同时拥有 `BumpArena` 与大量指向该域对象的字段（如 `Document` 拥有 `arena` 及 `root` / `index` 引用）时，静态视图路径会因 `IsView` 传染与 `Origin` 根坍缩导致自包含结构无法构造或移动。由于 `arena T` 是离开 `IsView` 家族的运行期校验胖指针，自引用 `Document` 模式天然合法：

```jenny
pub struct AstNode { kind: i64 }
impl AstNode {
    pub fn title(self) -> str { return "node" }
}
pub error ParseError { Bad }
pub struct HashMap<K: NonView, V: NonView> {
    keys: Vec<K>
    vals: Vec<V>
}
impl<K: NonView, V: NonView> HashMap<K, V> {
    pub fn new() -> HashMap<K, V> {
        return HashMap<K, V> { keys: Vec.new(), vals: Vec.new() }
    }
    pub fn insert(mut self, k: K, v: V) -> void {}
}

pub struct Document {
    arena: BumpArena                     // 拥有域（UniqueMove 字段，句柄可移动，首块头部不动）
    root: arena AstNode                  // 自引用：字段持有从自身 arena 分配的胖指针
    index: HashMap<String, arena AstNode>
}

pub fn parse_document(src: str) -> Document ! ParseError {
    var arena: BumpArena = BumpArena.new(4096)
    val root: arena AstNode = new arena(arena) AstNode { kind: 1 }
    var index: HashMap<String, arena AstNode> = HashMap.new()
    index.insert(String.from_str("root"), root)   // TrivialCopy 16B：自由拷贝入容器
    return Document { arena: own arena, root: root, index: own index }  // own arena 同返豁免 E0322，无需 @safe
}

pub fn serve(doc: heap Document) -> String ! ArenaError {
    return String.from_str(doc.root.get()?.title())   // 显式检查（§4.1）；返回副本——经 arena 指针派生的视图不可逃出调用（§4.2）
}
```

`Document` 模式成立的四条结构理由：

1. **自携带域定位**：胖指针自带 `(idx, gen)`，有效性判定不依赖词法关系；`arena` 句柄随 `Document` 任意移动、返回或堆驻留均不改变首块头部与表项，已发出胖指针全部有效。
2. **非视图可移交**：`Document` 不含 `IsView` 字段，可自由 `own` 移交、`return` 与存入 `heap Document`。
3. **析构安全不依赖字段顺序**：`index` / `root` 仅持有 `TrivialCopy` 胖指针（无析构体、无隐式解引用），`arena` 字段析构触发域销毁（§2）；此后任何残存胖指针副本经 `get()` 均得 `ArenaError.Invalid`（§4.1）。
4. **双轨访问可控**：默认轨每次访问写 `get()?` / `get_opt()`，无 `@safe` 直访报 `E0329`；在已确认域存活的内部遍历函数上可通过 `@safe("非空理由")` 放行 6 类直访并保留运行期校验（`ARENA_STALE_ACCESS`）。

---

## 6. 引用规则与 `ArenaStorable`

### 6.1 `arena T` 的被持有（谁可存 Arena 胖指针）

`arena` 族胖指针均为 `TrivialCopy` 值，存放在常规宿主中一律合法，有效性统一由运行期校验兜底；存入比当前函数更长寿的位置服从 §4.6：

| 引用者 | 裁定 | 语义 |
| :--- | :-: | :--- |
| 栈绑定 / `struct` 字段 / 容器元素 | ✅ | 访问走 §4.1 校验；长寿宿主服从 §4.6 |
| `heap U` 原生堆对象字段 | ✅ | 同上；宿主可能比域长寿，失效后 `get()` 得 `ArenaError.Invalid` |
| `gc U` 托管对象字段 | ✅ | 不进 `trace_fn`（`idx` / `gen` / `obj` 均非托管指针）；`gc` 对象比域长寿时访问按 §4.1 得 `Invalid` |
| 错误载荷 | ❌ | 16B 超出错误载荷 ≤ 8B 平凡值上限，报 `E0217`（[`R04 §2.2`](./04_errors_and_effects.md)） |
| 同一 / 其他 Arena 的对象字段 | ✅ | Arena 内互指天然合法（`arena T` 非视图，不受 `E0203` 视图禁令约束） |
| 全局 `static` | ❌ | `E0704` 分流：域私有 `!Send`（§7.1），违反全局 `static` 分流规则（[`R06 §6.2`](./06_memory_model_and_axioms.md)） |
| `@tls static`（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*） | ✅ | `@tls static` 为堆域局部，`StrandSerial` / `ThreadPinned` 域活跃链表随堆域迁移（`WorkStealing` 无 `@tls`）。存入 `@tls` 按长寿宿主处理（§4.6）；`@tls static` 也可直接持 `BumpArena`。域结束时 `@tls` 在 [`R13 §10`](./13_gc_and_managed_heap.md) 第 2 步析构，Arena 表在第 7 步清理 |

### 6.2 Arena 对象字段的持有与 `ArenaStorable`

| 被引用者 | 裁定 | 机制与理由 |
| :--- | :-: | :--- |
| 栈值 `T`（内联字段） | ✅ 仅 `ArenaStorable` | 不需要析构、不含 `gc` 内容且非视图；否则报 `E0327` |
| `heap U` | ❌ `E0327` | 需要析构（`NeedsDrop`） |
| `String` | ❌ `E0327` | 需要析构（RC 母串）；文本改用 `arena str`（§6.5） |
| `arena str` | ✅ | 24B Arena 字符串，无析构（§6.5） |
| `arena []U` / `arena(mut) []U` | ✅ `U` 须 `ArenaStorable` | 24B Arena 动态切片，无析构（§6.6） |
| `Vec<U>` | ❌ `E0327` | 按 `NeedsDrop` 拒收；域内动态列表改用 `arena []U` / `arena(mut) []U` |
| `arena U`（同域或他域） | ✅ | 胖指针值存储；失效由运行期代际校验兜底 |
| 视图（`str` / `[]T` / `mut []T`） | ❌ `E0327`（`literal` 除外） | `ArenaStorable ⟹ ¬IsView`（[`R06 §9.3`](./06_memory_model_and_axioms.md) `A12`）；Arena 对象不逐个析构，承载视图会使视图寿命脱离 `Origin` 约束 |
| `gc U` | ❌ `E0327` | Arena 与托管堆完全解耦（§7.2） |
| 弱柄 `handle T` | ✅ | `TrivialCopy`、无析构，域销毁不触及句柄表 |
| 主柄 `handle(own) T` | ❌ `E0327` | `UniqueMove ∧ NeedsDrop`：Arena 整块释放不逐个析构，主柄入域会导致句柄表对象泄漏；主柄留在外部管理寿命，域内节点只存弱柄 |
| `borrow T` / `shared(m) T` | ❌ `E0327` | 需要析构（解锁 / RC） |

**`ArenaStorable(T)` 形式定义（结构归纳）**：恒有 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`：

- **基例**：标量、`literal`、`arena U`、`arena(mut) U`、`arena str`、`arena []U`、`arena(mut) []U`（要求 `U` 满足 `ArenaStorable`）、弱柄 `handle U`、`gc(weak) U`；`Vec<U>`、主柄 `handle(own) U`、视图（`literal` 除外）、`raw U` 不在基例中。
- **复合类型**：`struct` / `enum` / 元组 / 定长数组 `[N]U` / `U?` / `U ! E` / `Range<U>` / `RangeInclusive<U>` / `SlotPut<U>` 当且仅当全部成员满足 `ArenaStorable` 且无自定义 `drop` 钩子时满足；其余类型构造与自定义 `drop` 类型均不满足。
- **检查点与诊断**：检查点为 `new arena(a) T` 的 `T` 以及 `arena T` / `arena(mut) T` / `arena []T` / `arena(mut) []T` 中的 `T`（`arena str` 与 `arena []T` / `arena(mut) []T` 本身作为检查点例外，不因内层为 `str` / `[]T` 报 `E0327`）。源码写出的具体类型（含 `BumpArena` 泛型方法的具体实参）违例报 `E0327`；泛型形参经 `ArenaStorable` 自动标记约束在定义处检查，缺约束与泛型实参违例报 `E0515`（[`R03 §4.1`](./03_traits_and_generics.md)）。

### 6.3 视图元素容器边界

`arena T` 离开 `IsView` 家族不影响 [`R09 §1.3`](./09_views_and_origin.md) 的视图元素容器规则（元素为视图的容器整体传染为视图并传播 `Origin` 并集）。Arena 不承载可增长堆容器的缓冲区，`Vec<U>` 统一按 `NeedsDrop` 报 `E0327`；域内动态列表使用 `arena []T` / `arena(mut) []T`（§6.6），`Vec<str>` 等视图元素容器在堆上分配，帧内动态尺寸临时缓冲见 [`R10`](./10_stack_dynamic_alloc.md)。

### 6.4 范畴事实

`arena T` 为 `TrivialCopy` 值，无 `own` 移交形态；跨域迁移须显式构造新分配并逐字段拷贝（候选扩展设计见 [`C02 Part A`](../candidate/02_domain_boundary_and_ffi.md)）。

### 6.5 `arena str`：Arena 字符串

```jenny
struct Ident {
    name: arena str              // 24B {idx, gen, ptr, len}
    line: i64
}

fn intern_ident(a: BumpArena, raw: str) -> arena str {
    val s: arena str = a.alloc_str(raw)               // 字节复制进 arena 一次
    return s[0..raw.len()]                            // 子串：同域、零拷贝、O(1)
}
```

| 性质 | 规则 |
| :--- | :--- |
| 表示 | 24B `{ idx: u32, gen: u32, ptr, len }`（32 位 16B），一切存储语境相同 |
| 类型谓词 | `TrivialCopy`、`ArenaStorable`、`¬IsView`、`!Send`（同 `arena T`） |
| 创建 | `a.alloc_str(s)`（`BumpArena.alloc_str(self, s: str) -> arena str`），`s` 为 `str`（字面量或 `String` 借用为 `str`），复制字节一次；空串不分配块内存。`new arena(a) str { ... }` 按 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 禁止 |
| 子串 | `s[i..j]` → 同域 `arena str`，零拷贝、$O(1)$，只用 `len` 不访问字节，无需表项校验；越界触发 `INDEX_OUT_OF_BOUNDS`（同 `str`，[`R02 §2`](./02_type_system.md)） |
| 读取 | 写 `s.get()?`（失效返 `ArenaError.Invalid`，冲突返 `ArenaError.Borrowed`；或在合法 `@safe` 覆盖下写 `*s`），所得 `str` 视图按 §4.2 持 `active_slice_reads` 与 `KR`；隐式脱壳报 `E0216` |
| 可写性 | 只读；`arena(mut) str` 报 `E0323` |
| 相等 / 哈希 | 按 C15 规范化比较胖指针身份 `{ idx, gen, ptr, len }`，不读块内存；满足 `Eq`、禁 `Hash` / `Ord`；与 `str` / 字面量混写 `==` / `!=` 报 `E0345`；按内容比较写 `p.get()? == t.get()?` / `*p == *t` |
| 逃逸 | 同 `arena T`（§4.6） |

### 6.6 `arena []T` 与 `arena(mut) []T`：Arena 动态切片

物理表示与 `arena str` 同构（24B `{ idx, gen, ptr, len }`，32 位 16B，§1.2）：

| 性质 | 规则 |
| :--- | :--- |
| 类型谓词 | `TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`、`¬Send`、`¬Sync`；元素 `T` 须满足 `ArenaStorable`（`E0327`） |
| 创建（只读） | `a.alloc_slice(src: []T)` → `arena []T`，按位复制；空切片不分配块内存但保留 `{ idx: a.idx, gen: a.gen }`，结果非空 |
| 创建（可写） | `a.alloc_slice_fill(n: isize, fill: T)`（`requires n >= 0`；`n < 0` 或超单次上限/溢出触发统一可恢复级故障 **`BAD_LENGTH`**，始终检查）、`a.empty_slice()`（元素类型 `T` 由绑定标注或字段类型给出，消除递归节点构造循环依赖）、`a.alloc_slice_mut(src: []T)` → `arena(mut) []T`；`new arena(a) []T { ... }` 报 `E0315` |
| 空值 / 子切片 / 长度 | 内建可空（`arena? []T` / `arena(mut)? []T` 报 `E0331`）；`s[i..j]` 零拷贝产出同域同可变性子切片（越界触发 `INDEX_OUT_OF_BOUNDS`）；`s.len()` 只读胖指针，空值得 `0` |
| 元素读写与 `s.at(i)` | 直接对 `arena []T` / `arena(mut) []T` 执行 `s[i]`、`for x in s`、`s[i] = v`、`s[i].f = v` 及单元素 `mut` 借用均属 §4.1 第 ④ 类直接访问，须处于合法 `@safe("非空理由")` 覆盖下（否则报 `E0329`）：`s[i]` 校验并反向查 `active_slice_muts` 后按位复制元素，`for x in s` 反向查 `active_muts` / `active_slice_muts` 后登记 `active_slice_reads` 并持 `KR`、每趟按位复制元素，`s[i] = v` / `s[i].f = v` 过 `&s.ptr[i]` 四表写检查点（冲突报 `RUNTIME_BORROW_VIOLATION`），单元素 `mut self` / `mut` 实参 / `mut` 捕获校验四表后入 `active_muts`。经 `val m: mut []T = s.get_mut()?` 得到的一等独占切片 `m` 上执行 `m[i] = v`、`m[i].f = v`、`m.swap`、`m.slice_mut`、`m.split_at_mut` 及传给 `mut []T` 形参均走默认轨且**免逐元素检查点**。`s.at(i: isize)` 校验 `0 <= i < s.len()`（越界 `INDEX_OUT_OF_BOUNDS`）并返回指向第 `i` 个元素的单对象胖指针 `arena(mut) T` / `arena T` |
| 一等 `mut []T` 与 `active_slice_muts` | `s.get_mut()?` 正向检查四表无字节区间重叠并整段登记 `(s.ptr, s.len * sizeof(T))` 入 `active_slice_muts` + `KR`，产出 `mut []T`（`Origin = {arena_local:m@seq}`，仅排除在普通绑定锁外、照常参与 `E0203` / `E0207` 块寿命与 `E0328` 函数逃逸判定）；全部 §4.2 读写与 `@safe` 入口按字节区间反向求交 `active_slice_muts`（默认轨返 `ArenaError.Borrowed`、`get_opt()` 返 `null`、`@safe` 报 `RUNTIME_BORROW_VIOLATION`） |
| 窄化警告与全语言约束 | `arena []T` 经 `s.get()?` / `*s` 借出 `[]T` 持 `KR` 且**零警告**；`arena(mut) []T` 隐式窄化为 `arena []T` 或借出只读 `[]T` 发默认警告 **`W0306_ARENA_MUT_SLICE_NARROWING`**（可用语句级/函数级 `@safe("…")` 消除）。配套两项全语言实现约束：① 原生/C99 后端不得对只读 `[]T` 形参标 `restrict` / `noalias`；② 切片下标路径 `v[i]` / `v[i].field` 永不开放可空窄化（`E0345`） |
| 相等 / 哈希 / 逃逸 | 与 `arena str` 同：按 C15 规范化胖指针身份比较（[`R03 §1.2`](./03_traits_and_generics.md)），按内容比较写 `p.get()? == t.get()?` / `*p == *t`；逃逸按 §4.6 |

```jenny
struct AstNode {
    kind: i64
    inferred: i64
    text: arena str
    parent: arena(mut) AstNode
    children: arena(mut) []AstNode
}

fn make_group(a: BumpArena, src: str, count: isize) -> arena(mut) AstNode {
    val leaf: AstNode = AstNode {
        kind: 1,
        inferred: 0,
        text: a.alloc_str(src),
        parent: null,
        children: a.empty_slice()
    }
    return new arena(a) AstNode {
        kind: 2,
        inferred: 0,
        text: a.alloc_str(src),
        parent: null,
        children: a.alloc_slice_fill(count, leaf)
    }
}

fn set_parents(a: BumpArena, p: arena(mut) AstNode) -> void ! ArenaError {
    val node: AstNode = p.get()?
    val kids: arena(mut) []AstNode = node.children
    var i: isize = 0
    while i < kids.len() {
        val child: arena(mut) AstNode = kids.at(i)
        child.get_mut()?.parent = p
        child.get_mut()?.inferred = node.kind
        set_parents(a, child)?
        i = i + 1
    }
}
```

语句级 `@safe` 消除 `W0306` 正例：

```jenny
fn demo_stmt_safe_ok(a: BumpArena, levels: isize) -> void {
    val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
    @safe("填充已完成，此后没有 arena(mut) 副本写入")
    val ro: arena []i32 = curve
}
```

未贴 `@safe` 的窄化告警反例（`W0306`）：

```jenny expect=W0306
fn demo_stmt_safe_warn(a: BumpArena, levels: isize) -> void {
    val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
    val other: arena []i32 = curve
}
```

---

## 7. 线程亲和、与托管堆解耦及防线汇总

### 7.1 线程亲和：域私有 `!Send`

- **无条件 `¬Send ∧ ¬Sync`**：托管堆域、句柄表与 Arena 均域私有 `!Send`——`BumpArena` 句柄与全部 `arena` 族胖指针均判定为 `¬Send ∧ ¬Sync`（[`R06 §6.1`](./06_memory_model_and_axioms.md)），不得跨线程发送。
- **非原子性依据**：表项读者计数 `borrow` 与首块头部四张借用侧表均使用普通非原子指令（§3.1、§3.2），跨线程访问会直接破坏域私有不变量。
- **并发调度衔接**（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）：
  - `StrandSerial` 迁移时整个堆域（含本载体活跃 Arena 链表与不变的 `domain_id`）随行，挂起帧中的胖指针与 `BumpArena` 保持有效；单串行载体 `async fn` 中跨 `.await` 持有的 Arena `mut` 借用（如局部 `val g = p.get_mut()?` 或异步 `mut` 实参），其隐式守卫驻留异步帧字段，挂起期间持续留在首块头部活跃 `mut` 集合并持 `KR`，完成、取消或展开时按条目值移除；
  - `WorkStealing` 不拦截任务内创建 Arena：因 `BumpArena` 与 `arena T` 均为 `!Send`，跨 `.await` 或作为任务结果返回均被投递入口静态拒绝，因此任务内 Arena 仅在单次连续执行内创建、使用并销毁，归属当前 worker 的本地链表与表项（§3.2）。

### 7.2 与托管堆完全解耦

Arena 与托管堆（[`R13`](./13_gc_and_managed_heap.md)）保持单向完全解耦：

- **域内不含托管对象**：Arena 对象必须满足 `ArenaStorable`（§6.2），禁止持有 `gc U`（`E0327`），因此不登记任何追踪链、不内嵌复合根，Arena 不是 [`R13 §3.2`](./13_gc_and_managed_heap.md) 的复合根宿主。
- **域销毁零用户代码**：域销毁只执行表项 `gen++` 与块内存释放（§2），**不运行任何用户代码，不触碰托管堆析构与 `in_finalizer`**。
- **反方向允许**：`gc U` 托管对象的字段可自由持有 `arena T` / `arena str` / `arena []T` 胖指针，不进入 `trace_fn`（§6.1）；若托管对象比域长寿，访问时按 §4.1 校验失败。

### 7.3 防线汇总

**运行期轨（L0 安全兜底，不可旁路）**：

| 机制 | 内容 | 诊断纪律 |
| :--- | :--- | :--- |
| 访问检查 | `get()` / `get_opt()` / `get_mut()` / `set()` 校验空值、全局表项 `owner_domain` 与代际号，失败返 `ArenaError.Invalid`（`get_opt()` 返 `null`）；无 `@safe` 直接访问一律报 `E0329`；`@safe` 放行的直访保留完整运行期校验，失配触发可恢复级故障 **`ARENA_STALE_ACCESS`** | 逻辑点位、Arena 身份 `(idx, gen)`、不用裸地址；默认轨走错误通道零隐式故障；直访故障事件携带对应 `@safe` 申明位置与理由 |
| 域级读者计数与四表侧表 | 派生借用、四类只读借用入口与活跃 `mut` 借用存活期间持 `KR`（销毁时不为 0 则延迟释放块，溢出报 `BORROW_COUNT_OVERFLOW`）；首块头部维护 `active_muts`、`active_reads`、`active_slice_reads`、`active_slice_muts` 四张侧表，默认轨冲突返 **`ArenaError.Borrowed`**（`get_opt()` 返 `null`），`@safe` 直访冲突先于访问报 **`RUNTIME_BORROW_VIOLATION`** | 同上；计数为 0 快路径零侧表查找 |
| 写入限定与切片协议 | 全体对象平凡可写；`arena(mut) str` 报 `E0323`，经只读写入报 `E0324`，平凡 Arena 对象内联数组取视图报 `E0325`；可写切片窄化/借视图报 `W0306`（`@safe` 消警）；`BumpArena.new` 与 `alloc_slice_fill` 非法长度报 **`BAD_LENGTH`** | 编译期 + 运行期 |
| 全局表项留存 | 全局分段 `ArenaTable`，`gen` 饱和即永久退役；失效检测永不读已释放内存 | 结构性质（§3.2） |

**静态轨（纯优化通道与保留静态约束）**：

| 规则 | 地位 | 出处 |
| :--- | :--- | :--- |
| 两类后端检查消除前提 | **纯优化，正确性零承担**：① 代际/空值校验消除须前导校验支配且区间内无 kill 点或未知调用；② 借用侧表登记项与 `KR` 消除须额外证明区间内无任何可能别名的写检查点（如 `q.set(z)?`、`q.f = v`）；消除率属 L2 **目标值（待实测）** | §4.3–§4.4 |
| `ArenaStorable`（`E0327` / `E0515`） | Arena 对象不需要析构、不含 `gc` 内容且非视图 | §6.2 |
| 域私有 `!Send`（`E0704`） | `BumpArena` 与 `arena` 族胖指针禁跨线程 | [`R06 §6.1`](./06_memory_model_and_axioms.md)、§7.1 |
| 视图公理（`E0203` / `E0207` / `E0202` / `E0328`） | 不适用于 `arena` 胖指针本身（非视图）；从 Arena 对象派生的视图照常受约束，持 `KR` 且禁逃出调用（`E0328`） | [`R09 §3`](./09_views_and_origin.md)、§4.2 |
| 封闭局部必死域拒绝（`E0322`） | 局部 `val` / `var` `BumpArena` 全程未 `own` 移出时产物逃逸报 `E0322`（`@safe` 不可豁免） | §4.6 |
