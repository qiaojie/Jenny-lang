# Jenny 类型记号统一提案 v2：存储与引用构造器的关键字化

> **状态**：**已拍板，N0 / N1 / N2 / N2.5 完成；N3 指标实测（TCR、混淆率）按 2026-10-24 用户裁定暂缓，先聚焦规范自洽性与完备性**（2026-10-23 初稿；2026-10-24 v2 评审修订；2026-10-24 v2.1 补入拍板建议；**2026-10-24 用户拍板**：§9 全部按建议采纳，第 3 条选 `borrow(mut) T`，第 4 条选候选 A，第 11 条选差分路线）。N2 规范迁移完成前，现行规范记号仍为 `*T` / `^T` / `Handle<T>` 等，见 §10。
> **修订依据**：初稿评审 + Arena 第六轮拍板（品牌参数、瘦指针）+ Handle/Shared/dyn/闭包全量盘点。v2.1 补入：命名空间边界与表达式消歧（P1）、`heap T?` / `handle T?` 误用 lint（P3）、写 guard 候选 `borrow(mut) T` 与 guard 写权限决策项（§4.2、§9 第 4 条）、Shared 规范形（§4.2）、工厂 API 函数级映射草案（§6.3）、迁移路线备选（§8.1）。
> **迁移时序**：拍板后、编译器 C3/C4 开工前完成；迁移计划见 §8。
> **关联**：[`./archive/memory_model_volume_plan.md`](../archive/memory_model_volume_plan.md)、[`../design/mvp/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md)、[`../design/next/specs/04_arena.md`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)、[`../design/命名.md`](../../design/命名.md)。

---

## 1. 目标与范围

### 1.1 目标

统一当前并存的三种类型记号：符号（`*T` / `^T`）、关键字（`weak` / `mut`）和泛型（`Handle<T>` / `Shared<T, Mode>`），使**存储与引用构造器**在类型声明和值构造两侧使用一致、可读、可由编译器数据驱动识别的拼写。

### 1.2 范围

拍板后的迁移覆盖：

- MVP 现行规范：core/00–04、surface/01–03；
- vNext 候选规范：next/00–07；
- `benchmarks/seed_10/` 中的现行 `.jni` / `.jn` 语料；
- 编译器真值源：next/00 EBNF → `compiler/src/grammar/` 生成物、词法/语法特性模块、AST、printer、迁移与验收测试。

**不批量改写历史材料**：`archive/`、开发日志、既有评审和 dry-run 报告保留当时记号；必要时只加现行映射注记。新文档一律使用拍板后的记号。

### 1.3 非目标

- 不改变所有权、析构、GC、Send/Sync、Origin、空位或 ABI 语义；
- 不因新组合在文法上可拼写，就自动承认新类型组合；
- 不借命名统一拍板 FFI 可空表示、guard 布局、Arena 容器缓冲区归属等独立 🔬；
- 不讨论参数三态、控制流关键字和 effect 语法。

---

## 2. 为什么统一，以及初稿需要修正的地方

### 2.1 保留初稿的基本判断

1. **同一语义层级记号分裂**：`*T`、`Handle<T>`、`weak ^T` 都是指向对象/槽位的类型构造，却使用三套拼写。
2. **符号空间已经不够**：`*raw T`、`*in(arena) T` 必须拼装关键字，说明继续增加 sigil 没有可扩展性。
3. **泛型外形会误导**：`Handle<T>`、`Shared<T, Mode>` 具有编译器内建立法，并非普通用户容器。
4. **AI/HCS 收益**：`heap T`、`gc T` 比 `*T`、`^T` 更具自描述性；迁移后须在 seed_10 上实测 TCR 与诊断质量，不把预期当实测。

### 2.2 v2 对初稿的修正

1. **不再主张全局保留所有新词**：改为**类型上下文关键字**，避免普通变量、字段、方法名被批量破坏。
2. **P1/P2 边界收窄**：只统一“存储与引用构造器”，不把所有编译器可见类型都关键字化。
3. **修正可空论证**：旧规范已明确 `*T? ≡ (*T)?`，旧文法也能写 `*(T?)`；新写法收益是省略括号、显化挂载点，不是消除既有歧义或增加表达能力。
4. **放弃“一域一词”**：`Shared` 也分配在原生堆；`BumpArena` 是域所有者，`arena T` 是域内引用；静态区还存在不同局部性。改为“按语义角色命名，与内存模型对应”。
5. **纳入第六轮 Arena**：`BumpArena<'a>`、`arena('a) T`、字段 8B / 边界 16B、展宽/收窄、元数据义务全部保留。
6. **范围从 TypeExpr 扩到完整使用链**：分配字面量、闭包构造、关联工厂函数、跨域迁移 API、类型谓词和 ABI 消费者均在迁移面内。

---

## 3. 统一原则 v2

### P1 内建存储/引用构造器 → 类型上下文关键字

`heap`、`gc`、`raw`、`arena`、`handle`、`borrow`、`shared` 等只在**类型表达式与对应构造表达式的规定位置**具有内建含义。

- 不建议把它们加入全局保留字表；`val arena = ...`、`obj.handle`、`shared.read()` 等普通标识符/模块路径是否合法由词法与表达式文法独立决定。seed_10 已有 `val raw = ...`（B03），全局保留会直接破坏现行语料。
- **命名空间边界（2026-10-24 拍板）**：这些词在**类型命名空间保留**——不得用作类型名、类型别名、泛型参数名；在**值命名空间不保留**——可作局部变量、字段、方法与模块路径。类型位置因此无需前瞻消歧。
- **表达式位置消歧（2026-10-24 拍板）**：只有 `heap` / `gc` 具有值构造形态（§6.2），需在表达式中识别。规则：表达式起始的 `heap` / `gc` 后随类型起始 token（大写标识符、`fn`、`dyn`）时按构造器解析，否则按普通标识符解析（如 `val heap = PriorityQueue...` 后的 `heap.push(x)`）。N1 须加歧义回归用例。
- 编译器在类型 AST 中为它们设置独立节点，不将它们伪装成 `TypePath` 泛型别名。
- `weak`、`mut`、`dyn`、`own` 等现有关键字保持原义，不与新规则混用。

### P2 库类型 → 保持泛型/名义类型

`Vec<T>`、`SlotBuf<T>`、`String`、`Atomic<T>`、锁与锁 guard、`Fiber<T ! E>`、completion 类型、`ThreadLocal<T>`、`FiberLocal<T>` 等保持不动。

即使某库类型被编译器白盒识别或参与 Send/Sync 基例，也不仅因此关键字化。**是否进入 P1 的依据是它是不是存储/引用构造器，而不是编译器是否认识它。**

### P3 可空 `?` 绑定到紧邻的完整引用构造器；无引用构造器时绑定到原子类型

设 `Option<T>` 是 `T?` 的白盒语义，`heap T` 是引用构造器。构造器的能力/模式参数放在括号内，`?` 放在整个构造器之后：

| 新写法 | 语义 | 对应旧写法 |
| :--- | :--- | :--- |
| `heap? T` | `Option<heap T>`——引用值本身可空 | `*T?` |
| `heap T?` | `heap Option<T>`——引用指向可空值 | `*(T?)` |
| `gc(weak)? T` | `Option<gc(weak) T>`——弱引用值可空 | `weak ^T?` |
| `handle T` | 内建 null，不再叠加 Option | `Handle<T>` |
| `handle T?` | `handle Option<T>`，仅在语义允许时成立 | `Handle<T?>` |
| `borrow? T` | `Option<borrow T>`，如 `get()` 的失败返回 | `BorrowGuard<T>?` |
| `borrow(mut)? T` | `Option<borrow(mut) T>`，如 `get_mut()` 的失败返回 | `MutBorrowGuard<T>?` |
| `arena('a)? T` | `Option<arena('a) T>`——品牌引用值可空 | 新增拼写，语义与空位须另行确认 |
| `shared(mutex)? T` | `Option<shared(mutex) T>` | `Shared<T, Mutex>?` |
| `i64?` | `Option<i64>` | 不变 |

规则要点：

1. `?` 是 **Option 构造的位置标记**，不是泛化的“可空指针后缀”；
2. `weak` 是 `gc(...)` / `shared(...)` 的**构造器能力参数**，不再作为独立前缀：`gc(weak)? T` 表示整个弱引用可空；
3. 函数返回类型仍按原优先级解析：`fn(A) -> B?` 是返回 `B?`；整个函数类型可空须写 `(fn(A) -> B)?`；
4. `T ! E` 与 `?` 的优先级保持 core/04 现行规定，并加入差分测试；
5. **文法允许不等于语义允许**。无定义的 `gc(weak) T?`、`heap(weak) T` 等由良构规则拒绝，见 §5。
6. **静默误用 lint（2026-10-24 拍板）**：Kotlin/Swift/TS 习惯中 `Foo?` 即“可空引用”，模型表达“可空堆指针”时极易写成 `heap T?`；该写法合法（指向 Option 的盒子），**不报错但语义错**。`handle T?` 同理——句柄已内建 null，再挂 pointee Option 几乎总是误写。建议：
   - 新增警告：`heap T?` / `handle T?`（及 `gc T?`）提示“该类型装箱的是 `Option<T>`；是否想写 `heap? T`？”，附 fix_recipe；确有需要时写分组形式 `heap (T?)` 消除警告（N2.5 修正：原写 `heap Option<T>`，但 `Option<T>` 是 `E0107` 禁用写法）；
   - N3 在 seed_10 上实测该混淆的发生率，作为准出数据（§8.3）；
   - 不定长类型的 Option（如 `heap dyn Trait?`）由语义层拒绝，可空胖指针写 `heap? dyn Trait`。

### P4 参数三态与借用标注不动

`own` / `mut` / 默认只读借用、`from`、Origin 根、`stack.alloc`、`rcheck` 均不属于本次改名对象。

- Arena 使用品牌参数；
- 视图签名溯源的 `-> str from x` 继续走 core/03 的 deferred 决策；
- 不恢复 `arena(a)` 或 `arena(self.x)` 旧候选。

### P5 按语义角色命名，不追求“一域一词”

- `heap`：原生独占堆引用；
- `gc`：托管堆引用；
- `raw`：外来地址；
- `arena`：Arena 域内引用；
- `handle`：池槽句柄；
- `borrow`：运行期借用 guard；
- `shared`：跨线程共享所有权包装。

域所有者、库容器和声明修饰词不必与上述构造器同名或同层。

### P6 纯拼写迁移，不扩张语义

所有迁移项必须能映射回现行类型 AST、类型谓词和 ABI。尚无现行语义的组合保持未定义；未决表示继续标 🔬，不为了完成矩阵而临时发明规则。

### P7 文法允许递归组合，语义层判定良构（2026-10-24 用户拍板）

**语法层面不强行禁止嵌套写法，编译器在语义层阻止病态组合。** Parser 只负责构造递归类型 AST，不硬编码两两组合白名单；类型检查器按构造器引入规则和递归谓词判定良构，并对违规位置给出针对性诊断。

---

## 4. 完整映射提案

### 4.1 存储域与引用

| 现行 | 提案 | 说明 |
| :--- | :--- | :--- |
| `*T` / `*T?` / `*(T?)` | `heap T` / `heap? T` / `heap T?` | `heap` 备选 `box` 不推荐；`own T` 与参数三态撞词，否决 |
| `^T` / `^T?` | `gc T` / `gc? T` | `managed T` 过长，暂不采用 |
| `weak ^T` / `weak ^T?` | **`gc(weak) T` / `gc(weak)? T`** | 域词在前、`weak` 为能力参数；空位编码 🔬 原样保留 |
| `*raw T` / `*raw T?` | `raw T` / `raw? T` | 只改拼写；默认可空、空位、Send/Sync 仍是独立 🔬 |
| `*in(arena) T` | `arena T` | 已在 next/04 局部先行，本提案拍板后追认 |
| `*in(local) T` | 不映射 | 已蒸发为 `stack.alloc<T>(n) -> []T`，无类型构造器 |

### 4.2 Handle、运行期 guard 与跨线程共享

| 现行 | 提案 | 说明 |
| :--- | :--- | :--- |
| `Handle<T>` | `handle T` | **内建 null（`idx = -1`）**，不引入 `handle? T`；空值与 gen 失效值观测等价，语义由 next/05 C15 独立拍板 |
| `BorrowGuard<T>` / `BorrowGuard<T>?` | `borrow T` / `borrow? T` | 读 guard；`UniqueMove/!Send` 不变 |
| `MutBorrowGuard<T>` / `MutBorrowGuard<T>?` | **`borrow(mut) T`** / **`borrow(mut)? T`**（2026-10-24 拍板；否决 `mut borrow T`） | 初稿遗漏的写 guard；`mut` 是锁种类参数，不是参数模式 |
| `Shared<T>` | `shared T` | 默认 `ReadOnly` 不变 |
| `Shared<T, Mutex>` | `shared(mutex) T` | 内联锁与 API 语义不变 |
| `Shared<T, RwLock>` | `shared(rwlock) T` | 不额外发明缩写 |
| `Shared<T, Atomic>` | `shared(atomic) T` | 仍是 `Shared<Atomic<T>>` 语法糖 |
| `WeakShared<T>` | **`shared(weak) T`** | 默认 `ReadOnly` 弱共享 |
| `WeakShared<T, Mode>` | **`shared(mode, weak) T`** | 四种 Mode 全覆盖；`weak` 固定为最后一个参数 |

`gc(weak)` 与 `shared(mode, weak)` 使用同一“域词 + 括号参数”规则；不再保留 `weak gc` / `weak shared` 前缀拼写。

**Shared 规范形（2026-10-24 拍板）**：每个类型只有一种 printer 输出形态，保证 TCR 测量与 AI 输出稳定：

- 显式 `shared(readonly) T` / `shared(readonly, weak) T` 文法接受，printer 规范化为 `shared T` / `shared(weak) T`；
- `shared(atomic) T` 与 `shared Atomic<T>` 等价，printer 统一输出 `shared(atomic) T`；
- 非规范形可给 info 级提示，不作为错误。

**写 guard 定名 `borrow(mut) T`（2026-10-24 拍板）**；否决 `mut borrow T`，不采用 `guard T`，避免与 `guard ... else` 的控制流心智混淆。理由：

1. **与 weak 形式一致**：§9 第 2、5 条已否决 `weak gc` / `weak shared` 前缀，统一为“域词 + 括号参数”；写 guard 同理，否则 `mut` 成为唯一前缀例外。
2. **两轴视觉分离**：参数模式轴（`own` / `mut` / 默认，管 guard 值本身如何传递）与锁种类轴（读 / 写，管 guard 对 `T` 的权限）正交，可任意组合。`mut g: borrow T`（可原地改写的读 guard 绑定）与 `g: borrow(mut) T`（只读借入的写 guard）语义完全不同；括号把锁种类框在类型内部，`mut g: borrow(mut) T` 的两个 `mut` 不相邻，比 `mut g: mut borrow T` 更难被人和模型混读。拼写只能做到视觉分离，概念混淆仍须由 guard 写权限规则（下条）与诊断兜底。
3. **可空形态规整**：`borrow(mut)? T` 直接套用 P3；`mut borrow? T` 的 `?` 落在构造器中间。
4. `mut dyn Trait` 不构成反例：它是栈绑定借用的模式标注，不是存储/引用构造器，保持不动。

**guard 写权限规则（2026-10-24 拍板：候选 A）**：原 next/05 §4 未规定“经默认只读借用持有的写 guard 能否写 `T`”。两个候选：

- **候选 A：写 `T` 需对 guard 有 `mut` 权限**（Rust `&RefMut<T>` 只得 `&T` 的类比）。与“参数默认只读借用”总则一致；代价是写入方参数须写 `mut g: borrow(mut) T` 或 `own g: borrow(mut) T`，`g: borrow(mut) T` 作为参数近乎无用（仅可读，却占着写锁）。
- **候选 B：guard 自带写权限，与借入方式无关**。参数签名更短；代价是参数模式在 guard 上失效，与默认只读借用总则冲突，需在 core/02 增设例外。

**裁定：采纳候选 A**——经 `borrow(mut) T` 写 `T` 须对 guard 持有 `mut` 或 `own` 权限（`mut g: borrow(mut) T`、`own g: borrow(mut) T`、局部 `val g = h.get_mut() ?? ...` 的所有者绑定）；默认只读借入的写 guard 只能读 `T`。对“只读借入写 guard 却从未写入”给出警告（建议改为 `borrow T` 或调整参数模式）。写入方会出现双 `mut`，这正是选 `borrow(mut)` 拼写的理由之一。N0 回填 next/05 §4（沿用现行记号 `MutBorrowGuard<T>`）。

### 4.3 dyn、闭包与品牌 Arena

| 现行 | 提案 | 说明 |
| :--- | :--- | :--- |
| `dyn Trait` / `mut dyn Trait` | 不动 | 栈绑定借用胖指针，不是新存储域 |
| `*dyn Trait` / `^dyn Trait` | `heap dyn Trait` / `gc dyn Trait` | 16B `{data_ptr,vtable_ptr}` 不变 |
| `fn(A) -> B` | 不动 | 栈闭包接口；IsView 规则不变 |
| `*fn(A) -> B` / `^fn(A) -> B` | `heap fn(A) -> B` / `gc fn(A) -> B` | 24B/16B ABI 不变 |
| `*in(arena) fn` | **暂不映射** | own 捕获、`drop_fn` 与清理链语义未定，不能机械改写成 `arena fn` |
| `BumpArena` / `BumpArena<'a>` | 不动 | 域所有者；品牌不是普通泛型或生命周期 |
| `arena('a) T` | 不动 | 字段瘦存储 8B、边界 16B、品牌元数据与展宽/收窄规则不变 |
| `arena('a) T` 的可空形式 | 候选 `arena('a)? T` | 仅登记文法形态；语义/空位按 §6.4 验收，不新增默认可用承诺 |

### 4.4 明确不动的类型与标注

- `literal`、`String`、`str`、`[]T`、`[N]T`、元组、`T?` 白盒 Option、`T ! E`、`T!`；
- `Vec<T>`、`SlotBuf<T>`、`RawBuf`、`StringBuf`、`Map<K,V>`、`HashMap<K,V>` 等容器；
- `Atomic<T>`、`CachePadded<T>`、各 OS/Fiber 锁与 guard、`AsyncMutex`、`Fiber<T ! E>`、completion 类型；
- `ThreadLocal<T>`、`FiberLocal<T>`、`@tls static`；
- 关联类型投影 `T.Item` / `Self.Item`、泛型 bounds、`@repr(C)`、`@dynamic`、`@non_suspendable`；
- `from`、`stack.alloc`、`rcheck`、`@safe`。

### 4.5 暂不纳入统一映射

| 项目 | 处置 |
| :--- | :--- |
| `ThreadLocal<T>` / `FiberLocal<T>` → `tls` / `fls` | **不建议采纳**：保留库形态；`@tls static` 是堆域局部，不等于 OS TLS；`fls` 易与 OS Fiber Local Storage 混淆 |
| `^in(compact) T` | 仅为未来压缩域预案；特性未拍板前不定名 |
| `*in(arena) fn` | 单列为闭包 × Arena 所有权/ABI 语义裁定点，不随命名批次强行闭合 |

---

## 5. 文法组合与语义良构（P7）

### 5.1 Parser 与类型检查器分工

- **Parser**：接受符合类型文法的递归组合并构造 AST，例如 `heap gc T`、`Vec<heap T>`、`shared heap T`；只拒绝 malformed token 序列，不判断领域语义。
- **类型检查器**：按构造器引入规则和递归谓词判定良构。合法与否由类型结构推导，不在 parser 中维护两两组合白名单。
- **诊断**：指出失败的外层构造器、递归类型路径和未满足的谓词。例如 `shared heap gc T` 应诊断为“`shared` 不允许包含托管引用：内层 `gc T`”，而不是笼统的“类型解析失败”。

递归谓词的现有规则可按以下形式组合（具体定义仍以各专卷为准）：

```text
Send(heap T)             = Send(T)
ContainsManaged(heap T)  = ContainsManaged(T)
ContainsManaged(gc T)    = true

shared U 合法要求：
    Send(U) 且 非 ContainsManaged(U)
```

因此 `shared heap gc T` 无需专门的组合禁令，也能由 `ContainsManaged(heap gc T) = true` 推出拒绝。

### 5.2 嵌套示例的地位

> **已由 [`new` 提案](../archive/new_expression_proposal.md) 取代**（2026-10-24 拍板，2026-10-25 表面统一 S4 / S5 落地）：分配字面量、工厂函数表与“必须支持 `handle gc T`”的表述不再有效，见该提案 §2 / §5 / §9。

- `heap gc T`：原生堆盒子中存放托管引用。**不是普通合法示例**；其复合值 GC 追踪依赖 next/03 dry-run F-1 等问题修复，修复前保持 🔬。
- `gc heap T`：托管对象持有原生独占指针；托管对象回收时必须经 finalizer 释放内部原生对象。
- `shared heap T`：跨线程 Shared 单元持有原生独占指针；只有 `Send(heap T)` 且 `¬ContainsManaged(heap T)` 时才可能合法，内层独占值不能经共享别名随意 `own` 移出。
- 更常见且必须支持的组合是 `Vec<heap T>`、`handle gc T`、`heap dyn Trait`、`heap? T` / `heap T?`；它们足以说明递归文法的必要性，不需要靠罕见的多域堆叠证明价值。

### 5.3 构造器与修饰词约束

1. `weak` 目前只允许作为 `gc(weak)` 与 `shared(..., weak)` 的构造器参数；`heap(weak) T`、`raw(weak) T`、`handle(weak) T` 等由类型检查器拒绝，独立前缀 `weak gc T` / `weak shared T` 不再使用。
2. `shared T` / `shared(mode) T` / `shared(mode, weak) T` 继续要求 `Send(T)` 且 `¬ContainsManaged(T)`；参数顺序错误（如 `shared(weak, mutex) T`）是文法/构造器参数错误，不是谓词错误。
3. `borrow T` 与 `borrow(mut) T` 是 guard 类型族；`mut` 在这里是锁种类参数，不构成参数三态，`borrow` 的参数表只接受 `mut`；`mut borrow T` 不是合法拼写。
4. `arena('a) T` 的品牌名义相等、每求值新鲜、调用级实例化、写一次三件套、瘦元素容器禁离宿主等规则原样保留。
5. `raw T`、`borrow T`、`shared T`、`arena T` 的可空表示尚未全部裁定；**命名迁移只登记形式，不替这些 🔬 选择空位。** `handle T` 不在此列：next/05 C15 已独立拍板内建 null（`idx = -1`），因此 `handle? T` 是语义层拒绝的冗余叠加，不进入类型 AST 的合法组合；`handle T?` 仍表示指向 `Option<T>` 的句柄，与句柄自身空值正交。

---

## 6. 表面文法与 API 同步项

### 6.1 类型 AST 与 EBNF

不能只把 `BaseType` 中的 `*` / `^` 换成单词。类型 AST 至少区分：

- 原子/具名类型与外层 Option；
- 引用构造器与“引用值可空”；
- 构造器参数表中的 `weak` 能力参数；
- `shared` Mode 与固定尾置的 `weak` 参数；
- `arena` 品牌参数；
- `dyn` / `fn` 的返回类型和分组；
- `T ! E` 的错误通道。

next/00 的 `TypeExpr = BaseType ["?"]` 必须改成能表达上述嵌套的递归文法，并同步 `AllocLiteral`、`ClosureExpr`、关联类型投影与 `.jni` 元数据。

### 6.2 值构造与表达式

> **已由 [`new` 提案](../archive/new_expression_proposal.md) 取代**（2026-10-24 拍板，2026-10-25 表面统一 S4 / S5 落地）：分配字面量、工厂函数表与“必须支持 `handle gc T`”的表述不再有效，见该提案 §2 / §5 / §9。

类型与值构造必须使用同一域词：

- `*T{...}` → `heap T{...}`；
- `^T{...}` → `gc T{...}`；
- `*fn[...]` / `^fn[...]` → `heap fn[...]` / `gc fn[...]`；
- Arena 继续走 `BumpArena` 的分配 API，不发明 `arena T{...}` 所有者语义；
- next/06 的 `^Node.from(...)` / `*Node.from(...)` 跨域迁移候选必须先定新表面，不能假定 `gc Node.from(...)` 已自动合法。

### 6.3 关联工厂函数与模块命名空间

> **已由 [`new` 提案](../archive/new_expression_proposal.md) 取代**（2026-10-24 拍板，2026-10-25 表面统一 S4 / S5 落地）：分配字面量、工厂函数表与“必须支持 `handle gc T`”的表述不再有效，见该提案 §2 / §5 / §9。

`handle T` / `shared T` 不再是 `TypePath`，原有 `Handle<T>.alloc`、`Shared.new/new_atomic/lock_pair` 不能直接照搬。

**建议方向**：类型构造器不承担值命名空间职责，工厂函数移入明确模块/内建 API 命名空间；类型拼写与库模块路径可以同名但处于不同语法位置（依赖 P1 的命名空间边界：值命名空间中 `handle` / `shared` 是普通模块路径）。具体路径与兼容别名是批量迁移前的阻塞项，不得留给实现者自由发挥。

**规则（2026-10-24 拍板）**：

1. **带括号参数的构造器没有表达式字面量**：`shared(mutex) T{...}`、`gc(weak) T{...}` 不合法——`shared(mutex)` 在表达式位置与函数调用同形。这类值一律经模块函数构造。
2. **弱引用只经降级获得**：`gc(weak)` / `shared(..., weak)` 值仅由内建降级方法 `.weak()` 产生（下表 B），不提供直接构造。
3. **仅 `heap` / `gc` 保留字面量构造**（§6.2），二者是最高频分配形态。

**函数级映射表（N0 定稿，2026-10-24 用户确认 A / B）**。规则已拍板；入口逐条核对 next/02 §6、next/03 §5.2、next/05 §2：

| 现行 | 迁移后 | 出处 | 备注 |
| :--- | :--- | :--- | :--- |
| `Handle<T>.alloc(v)` | `handle.alloc(v) -> handle T` | next/05 §2.1 | 池仍以当前域为隐式上下文 |
| `h.release()` | 不变 | next/05 §2.2 | |
| `h.get()` / `h.get_mut()` | 不变；返回 `borrow? T` / `borrow(mut)? T` | next/05 §2.3 | |
| `Shared.new(v)` | `shared.new(v) -> shared T` | next/02 §6.1 | |
| `Shared.new_mutex(v[, level])` | `shared.new_mutex(v[, level]) -> shared(mutex) T` | next/02 §6.4 | |
| `Shared.new_rw(v[, level])` | **`shared.new_rwlock(v[, level]) -> shared(rwlock) T`** | next/02 §6.4 | **已确认 A**：随类型参数 `rwlock` 改名，不保留 `new_rw`；N2 执行 |
| `Shared.new_atomic(v[, level])` | `shared.new_atomic(v[, level]) -> shared(atomic) T` | next/02 §6.1/§6.4 | |
| `Shared.lock_pair(a, b, f)` / `lock_all` | `shared.lock_pair(a, b, f)` / `shared.lock_all(...)` | next/02 §6.1/§6.4 | |
| `obj.weak() -> weak ^T` | **`obj.weak() -> gc(weak) T`** | next/03 §5.2 | **已确认 B**：沿用现行 `.weak()`，不改名为 `.downgrade()` |
| （未定义）`WeakShared` 的获得方式 | **`s.weak() -> shared(mode, weak) T`** | next/02 §5.1/§6 | **已确认 B**：N0 发现的规范缺口，已以现行记号 `s.weak() -> WeakShared<T, Mode>` 回填 next/02 §6.5 |
| `w.upgrade()` / `w.is_alive()` | 不变；返回 `gc? T` / `shared(mode)? T` | next/03 §5.2；next/02 | `WeakShared` 的 `upgrade` / `is_alive` 已回填 next/02 §6.5 |
| `*Node.from(...)` / `^Node.from(...)` | **暂不迁移，保留 🔬** | next/06 | 跨域迁移表面未定，不阻塞 N2 |

**A（`new_rw` → `new_rwlock`，2026-10-24 确认）**：工厂名与类型参数 `shared(rwlock)` 同词，模型从类型推工厂名不需要记缩写。

**B（降级方法名，2026-10-24 确认）**：§9 第 8 条原拍板文字写的是 `.downgrade()`，但 next/03 §5.2 早已定义 `obj.weak() -> weak ^T`。**统一用 `.weak()`**：沿用现行规范、比 `.downgrade()` 短、与构造器参数 `gc(weak)` / `shared(..., weak)` 同词；Shared 降级入口同名补入 next/02 §6.5；§9 第 8 条措辞已同步。

### 6.4 空位、ABI 与元数据

- core/00 §3.2 表示矩阵补齐品牌字段 8B / 边界 16B，以及读写 guard、`WeakShared` 等当前缺行；
- core/00 §8 空位表用新拼写重写，未决项继续标 🔬；
- `BumpArena<'a>` / `arena('a) T` 的单态化、`.jni` 元数据与 `jni_abi_hash` 义务不变；
- 不因新语法自动开放品牌引用可空、瘦元素容器逃逸等新场景。

---

## 7. 编译器与规范消费者清单

迁移不能只查文本。以下消费者必须切换为识别新类型 AST：

- `IsView`、`TrivialCopy`、`UniqueMove`、`SharedValue`、`NeedsDrop`；
- `GcTrace`、`ContainsManaged`、`Send/Sync`、`NonSuspendable`；
- Tier-1 错误载荷尺寸、`JnTypeDict`、GC `trace_fn` / 写屏障；
- Origin、跨域引用矩阵、跨域迁移 API；
- 堆/闭包分配表达式、`ast_printer` 往返、特性门禁、诊断 fix_recipe；
- next/00 中的 `*in(local)` / `*in(arena)` 残留、next/03 的 `arena.reset()` 旧述、core/02 与 surface/03 的 Arena 回归承诺——先按现行裁定清理，再迁移，禁止把旧语义换个名字继续保留。

---

## 8. 迁移计划与验收

### 8.1 分批执行

采用**差分路线**（2026-10-24 拍板；否决 N1 双读窗口：项目无外部用户，语料只有规范与 seed_10，兼容词法代码迟早要删）。

1. **N0：规范清理与工厂 API 定稿**
   清理旧 Arena/reset 与 `*in(local)` / `*in(arena)` 残留（§7 末条）；回填 §9 第 4 条 guard 写权限规则到 next/05 §4；核对工厂入口（`shared(rwlock)` 入口实为现行 `Shared.new_rw`）并补 `WeakShared` 降级/升级入口；定稿 §6.3 函数表并交用户确认。**（2026-10-24 完成：`d638bfe` + 本次回填）**N0 只做现行记号下的语义清理，不引入新拼写。
2. **N1：基线快照**
   给现行编译器补“规范化类型项导出”（把类型 AST 投影为与拼写无关的语义项，如 `Ref(heap, Option(i64))`，新旧编译器共用同一投影格式），对全量语料（seed_10 + 规范代码块）导出基线后打 git tag `pre-naming-unification`。
3. **N2：一次性迁移**
   next/00 EBNF → 生成物 → 词法/语法/AST/printer 切到新拼写，旧记号入口直接删除；机械脚本改写 core/surface 现行卷、next/01–07、seed_10 与诊断文案；脚本无法机械处理的项逐条人工处置并入日志。
4. **N3：差分验收**
   新编译器导出语义项，与 tag 基线做结构差分，零差异（或差异逐条有据）才准出；跑 §8.2 新增用例与 §8.3 指标后开始 C3/C4。

### 8.2 必测差分用例

- `heap T` / `heap? T` / `heap T?` 三者的 AST 与 ABI；
- `gc T` / `gc? T` / `gc(weak) T` / `gc(weak)? T` 及非法 `heap(weak)` 等组合拒绝；
- `handle T` / `handle T?`：内建 null 与 pointee Option 的 AST 区分；`handle? T` 必须被语义层拒绝；null、失效观测规范化与只读接收者行为不因改名漂移；
- `borrow T` / `borrow(mut) T` 及其可空返回；`mut g: borrow T` 与 `g: borrow(mut) T` 的 AST 区分；按拍板的 guard 写权限规则，只读借入写 guard 后写 `T` 的接受/拒绝；
- `heap T?` / `handle T?` / `gc T?` 误用警告与 fix_recipe；分组 `heap (T?)` 不告警；`heap dyn Trait?` 被拒；
- Shared 非规范形（`shared(readonly) T`、`shared Atomic<T>`）的 printer 规范化；
- 表达式位置 `heap` / `gc` 消歧：同名局部变量的方法调用与构造字面量共存；带括号参数构造器的字面量被拒；
- Shared 四种 Mode 与全部 `shared(weak)` / `shared(mode, weak)` 组合，含参数顺序错误的拒绝用例；
- 嵌套良构：`heap gc T`、`gc heap T`、`shared heap T` 能形成递归 AST；`shared heap gc T` 由递归谓词拒绝，诊断包含外层构造器、类型路径和失败谓词；
- 裸 `dyn`、三态 `dyn`、三轨闭包及函数返回 `B?`；
- `BumpArena<'a>`、`arena('a) T` 的品牌元数据、8B/16B 存储语境、展宽/收窄和容器逃逸；
- `T?` / `T ! E` 优先级、泛型与关联类型投影；
- 分配字面量、闭包构造、工厂 API、`ast_printer` 往返；
- seed_10 全量：解析、配对、C2 准出诊断与退出码不得因改名漂移。

### 8.3 验收口径

- 迁移后语料的规范化语义项与 `pre-naming-unification` 基线结构等价；不是仅比较替换后的文本；
- `node src/jenny.ts grammar-check` 通过，checklist 由真值源重新生成；
- 项目现有标准测试命令全绿；
- 在 seed_10 上记录 TCR、token 增量与诊断变化；预期 SHR/HCS 收益必须实测，不预先宣称达成；
- 单列 `heap T?` / `heap? T` 混淆发生率（模型生成样本），作为 P3 第 6 条 lint 的有效性数据。

---

## 9. 拍板结论（2026-10-24）

用户裁定：全部按建议采纳；第 3 条选 `borrow(mut) T`，第 4 条选候选 A，第 11 条选差分路线。

1. **总方向**：采纳 P1/P2/P6/P7；P1 为**类型上下文关键字**，不做全局保留；域词在类型命名空间保留、值命名空间不保留；表达式位置仅 `heap` / `gc` 按“后随类型起始 token”消歧（§3 P1）。P7“文法允许递归组合、语义层阻止病态组合”此前已确认。
2. **核心域词与 weak 形式**：`heap` / `gc` / `raw` / `arena` 定稿；`box` / `managed` 不采用；弱 GC 引用为 **`gc(weak) T` / `gc(weak)? T`**，不采用 `weak gc` / `weak? gc`。
3. **Handle/guard 定名**：`handle T`、`borrow T`、**`borrow(mut) T` / `borrow(mut)? T`** 定稿；否决 `mut borrow T` 与 `guard T`（§4.2）。Handle 内建空值由 next/05 C15 独立拍板，不引入 `handle? T`。
4. **guard 写权限规则：候选 A**——经写 guard 写 `T` 须对 guard 持有 `mut` / `own` 权限；默认只读借入的写 guard 只能读；“只读借入写 guard 却未写入”给警告（§4.2）。N0 回填 next/05 §4。
5. **Shared**：`shared T`、`shared(mutex) T`、`shared(rwlock) T`、`shared(atomic) T`、**`shared(weak) T` / `shared(mode, weak) T`** 定稿，`weak` 固定为最后一个参数；printer 规范形省略 `readonly`，`shared Atomic<T>` 统一为 `shared(atomic) T`（§4.2）。
6. **可空与嵌套规则**：采纳 §3 P3“紧邻完整引用构造器”与 §5 递归良构规则；增设 `heap T?` / `handle T?` / `gc T?` 误用警告与 fix_recipe，N3 实测混淆率（§3 P3 第 6 条）。
7. **库边界**：`ThreadLocal` / `FiberLocal` 保持泛型，不引入 `tls` / `fls`；其余 §4.4 类型保持不动。
8. **构造与工厂 API**：§6.2 值构造映射与 §6.3 三条规则拍板（带括号参数的构造器无表达式字面量、弱引用只经内建降级方法 `.weak()` 获得、仅 `heap` / `gc` 保留字面量）。**函数级映射表已于 N0 定稿**（2026-10-24 用户确认：A `new_rw` → `new_rwlock`；B 降级方法统一 `.weak()`，不用 `.downgrade()`）；next/06 跨域迁移表面标 🔬 暂不迁移。
9. **品牌叙事**：保留 `docs/design/命名.md` 的“经线 / 纬线”双股意象为历史典故，意象改挂域词（原生堆 / 托管堆），不再绑定 `*` / `^`；随 N2 修订。
10. **暂不映射项**：`^in(compact)` 保持未来预案；`*in(arena) fn` 单独立项，不阻塞本次统一。
11. **迁移时序与路线**：在 C3/C4 前完成；采用**差分路线**（§8.1），不设双读窗口。
12. **`c` / `weak` 降为上下文关键字（2026-10-24 补充拍板）**：`c` 只在 `import c` 中是关键字；`weak` 只在 `gc(weak)` / `shared(..., weak)` 参数表中是关键字，`.weak()` 方法名因此可解析。§1.2 保留字 54 → 52。执行见 [`./naming_n2_migration_plan.md`](../archive/naming_n2_migration_plan.md)。

---

## 10. 规范效力（2026-10-24 N2 完成后）

- **新记号即现行规范**：MVP core/surface、next/00–07、seed_10 与编译器均已切换为 `heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared` 新拼写；旧符号 `*T` / `^T` / `weak ^T` / `*in(...)` 与 `Handle<T>` / `Shared<T, M>` / `BorrowGuard<T>` 等的解析入口已删除。
- 旧记号只保留在历史语境（“更名自”“原设计”等）、物理布局描述（C 风格 `*const u8`）与暂不迁移项（next/06 `.from` 跨域表面、`^in(compact)` 预案）中，逐条见 N2 日志。
- `archive/`、开发日志、既有评审与 dry-run 报告、`README.md` / `ROADMAP.md` / `library/std/` 不在本次迁移范围（N2 计划 §4）。
- 所有 🔬 保持原归属与拍板流程，不因本提案自动解决。
