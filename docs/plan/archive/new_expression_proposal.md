# 对象创建统一提案：`new <类型头> <值>`

> **状态**：**修订稿 v3.1**（2026-10-25；v2 / v3 处置两轮评审与复审 Round 2，已通过实施闸口；v3.1 处置 S1 L0 推演 [`../tests/2026-10-25_surface_unification_l0_dry_run.md`](../../tests/archive/2026-10-25_surface_unification_l0_dry_run.md)）。方向与细节已于 2026-10-24 拍板（§10），修订内容见 §11。实施前不改现行规范与编译器。
> **动因**：用户评审 surface/03 时指出创建写法混乱、缺少明确动词。现行写法有四种形态：分配字面量 `heap T{...}`、模块函数 `shared.new(v)` / `handle.alloc(v)` / `stack.alloc<T>(n)`、类型静态函数 `Vec.new()` / `BumpArena.new(cap)`、实例方法 `arena.alloc(T{...})`；动词 `new` / `alloc` 混用，`heap` 只能分配 struct。
> **关联**：[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md)（结果类型本行可见、构造表达式文法 §3）；[`./drop_statement_proposal.md`](./drop_statement_proposal.md)（对称的释放侧）；[`./dot_path_unification_proposal.md`](./dot_path_unification_proposal.md)；[`./naming_unification_proposal.md`](../backlog/naming_unification_proposal.md) §5.2 / §6.2 / §6.3（本提案取代其中的分配字面量、工厂函数表与“必须支持 `handle gc T`”）。
> **诊断码**：本提案只给诊断**名称**；码号按修订计划 D10 在诊断码注册表建立后按码族分配（`new` 相关归 `E03xx` 良构族）。

---

## 1. 核心规则

**把对象创建到某个存储域，统一写成 `new`，后接与类型标注相同的类型头，再接一个值：**

```
new [ "(" 运行期选项 ")" ] <类型头> <值>
```

| 结果类型 | 创建 | 取代的现行写法 |
| :--- | :--- | :--- |
| `heap Packet` | `new heap Packet { id: 1, ttl: 64 }` | `heap Packet { ... }` |
| `gc DomNode` | `new gc DomNode { id: 1, children: Vec.new() }` | `gc DomNode { ... }` |
| `shared AppConfig` | `new shared own raw`（`raw: heap AppConfig`，消费式解壳，§2.2） | `shared.new(own raw)` |
| `shared(mutex) Account` | `new shared(mutex) own acct` | `shared.new_mutex(acct)` |
| `shared(rwlock) Table` | `new shared(rwlock) own t` | `shared.new_rwlock(t)` |
| `shared(atomic) i64` | `new shared(atomic) i64 { 0 }` | `shared.new_atomic(0)` |
| `handle Session` | `new handle own sess` | `handle.alloc(sess)` |
| `arena Node` / `arena('a) Node` | `new arena(mut a) Node { kind: 1 }` | `a.alloc(Node { ... })`（🔬 候选） |
| `heap i64` | `new heap i64 { 42 }` | 无（现行写不出） |
| `heap [3]i64` | `new heap [3]i64 { 1, 2, 3 }` | 无 |
| `heap fn() -> void` | `new heap fn[own p]() -> void { use(own p) }` | `heap fn[own p]() -> void { ... }` |
| `[]u8`（运行期长度栈数组） | `new stack [n]u8 { fill: 0 }` | `stack.alloc<u8>(n)`（🔬 候选） |
| 带层级的锁 | `new(level: 3) shared(mutex) own acct` | `shared.new_mutex(acct, 3)` |

**三条原则：**

1. **类型头与类型标注同形**：`val c: shared(mutex) Account = new shared(mutex) own acct`。会写类型就会写创建，不需要另记工厂函数名。
2. **类型头里只放类型里出现的东西**（模式 `mutex`、品牌对应的 arena 实例）；**运行期附加参数放 `new(...)` 选项括号**（当前只有 `level`）。
3. **`new` 统一显式存储域对象的创建**：堆、托管堆、共享、句柄池、arena、栈动态数组上的对象都经 `new` 创建，搜 `new ` 可找到全部显式的域对象创建。**这不是“找全部内存分配”**：`Vec.with_capacity`、`String.from_str`、`BumpArena.new`、字符串拼接同样会分配，它们是值类型自己的构造或运算（§4）。

## 2. 结果类型与操作数

### 2.1 操作数的传递

`new` 接管操作数（不是普通传参：普通传参对 `SharedValue` 会隐式 retain，`new` 不会）：

- **`TrivialCopy` 值按位复制**：`new shared(atomic) i64 { 0 }`、`new heap n`（`n: i64`）；
- **其余值一律须为临时值或写 `own`**：临时值（struct 字面量、类型构造、函数返回值）直接移入，编译器可原地构造；具名绑定须写 `new heap own p`，之后 σ(p) = Moved，漏写报现有的 `own` 缺失诊断；**不做隐式 retain**。这一条覆盖 `UniqueMove`、`SharedValue`（共享值也不能默认复制进新对象），也覆盖“有自定义 `drop` 但不含唯一资源”的 `NeedsDrop` 类型——后者若按位复制会让钩子执行两次（core/02 §1 特征分类的既有缺口，不在此处放宽）；
- **声明处的类型可见性由声明规则统一裁定**（[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md) §1）：`new` 不再另设操作数白名单。操作数是名义构造时声明可免标注；是变量、函数返回、`Vec.new()`、运算表达式时，声明必须标注，例如 `val q: heap Packet = new heap own p`、`val v: heap Vec<i64> = new heap Vec.new()`。操作数类型与期望类型是否匹配由语义检查判定。

### 2.2 逐类型头的结果类型

记操作数类型为 `V`，**按定义处的静态类型解释**。结果类型还须通过 §5 构造器组合矩阵；不通过即报矩阵对应诊断。

| 类型头 | `V` 为值类型 / 容器 / `fn` | `V = heap T`（须 `own`） | `V` 为其他引用构造器类型、视图、guard | 附加前提 |
| :--- | :--- | :--- | :--- | :--- |
| `heap` | `heap V` | **错误** `NEW_REDUNDANT_HEAP_BOX`：已经在堆上，无需再装盒 | 错误（§5 不得直接嵌套） | — |
| `gc` | `gc V` | **消费式解壳**：内容移入新托管对象、旧壳释放，结果 `gc T` | 错误 | `V` / `T` 可追踪（next/03） |
| `shared` / `shared(m)` | `shared(m) V` | 消费式解壳，结果 `shared(m) T` | 错误 | `Send` ∧ `¬ContainsManaged`；`atomic` 限原子可用标量（next/02 §5–§6） |
| `handle` | `handle V` | 消费式解壳，结果 `handle T` | 错误 | 池为 `T` 的拥有者（[`./drop_statement_proposal.md`](./drop_statement_proposal.md) §5） |
| `arena(mut a)` | `arena V`（品牌规则见 §3.3） | 消费式解壳，结果 `arena T` | 错误 | `a: BumpArena` 为命名绑定 |
| `stack` | 仅 `[n]T { fill: v }`，结果 `[]T`（§4.1） | 错误 | 错误 | 元素 `TrivialCopy` ∧ `¬IsView` |

- **消费式解壳**与 core/02 §2.5 第 3 条 `own self` 的消费式解壳同义：`heap T` 的内容按值移入新对象，堆壳随即释放。**顺序**（L0 推演 S-9）：先分配新对象（可能触发 GC 或池扩容，此时内容仍在旧壳中，按旧壳既有的根登记可达），再按位移入，最后释放旧壳；移入与释放之间不得有分配点。这一条使旧写法 `shared.new(own raw)`（`raw: heap AppConfig` → `shared AppConfig`，next/02 §6.1）可以机械迁移为 `new shared own raw`，结果类型不变。
- **`V` 为泛型形参 `T`**（修订计划 §8.3 E1）：按“值类型”列解释——不解壳、不判重复装盒，`new heap own x`（`x: T`）结果恒为 `heap T`，`new gc own x` 恒为 `gc T`；消费式解壳只作用于定义处已知的具体 `heap T`。实例化不重新解释 `new`；以 `heap U` 实例化得到的 `heap heap U` / `gc heap U` 由 §5.4 实例化后检查拒绝。
- **`dyn` 由声明处隐式向上擦除得到**（next/01 §2.1）：`val s: heap dyn Shape = new heap own circle`，`new` 本身不写 `dyn`。

### 2.3 不能用 `new` 创建的构造器

文法为错误恢复接受这些类型头（§3.1 `NewHeadRecovery`），由语义阶段报 `NEW_NOT_CONSTRUCTIBLE`：

| 写法 | 诊断名 | 正确途径 |
| :--- | :--- | :--- |
| `new gc(weak) …`、`new shared(m, weak) …` | `NEW_NOT_CONSTRUCTIBLE` | 只经 `.weak()` 降级（命名统一提案 §6.3 规则 2） |
| `new borrow …`、`new borrow(mut) …` | 同上 | 只经 `h.get()` / `h.get_mut()` 或运行期借用围栏 |
| `new raw …` | 同上 | 只来自 FFI |

## 3. 文法

### 3.1 产生式

```ebnf
UnaryExpr   = ( "!" | "-" | "~" | "own" ) , UnaryExpr
            | NewExpr
            | PostfixExpr ;
NewExpr     = "new" , [ "(" , NewOption , { "," , NewOption } , ")" ] , NewHead , NewOperand ;
NewOption   = Ident , ":" , Expr ;                       (* 具名；当前只有 level *)
NewHead     = "heap"
            | "gc"
            | "shared" , [ "(" , SharedMode , ")" ]
            | "handle"
            | "arena" , "(" , "mut" , Ident , ")"
            | "stack"
            | NewHeadRecovery ;
NewHeadRecovery
            = "gc" , "(" , "weak" , ")"                  (* 仅为错误恢复：语义阶段报 NEW_NOT_CONSTRUCTIBLE *)
            | "shared" , "(" , [ SharedMode , "," ] , "weak" , ")"
            | "borrow" , [ "(" , "mut" , ")" ]
            | "raw" ;
NewOperand  = UnaryExpr ;                                (* own 由 UnaryExpr 提供；含 ClosureExpr、构造表达式 *)
```

- **`own` 只出现一次**：`NewOperand = UnaryExpr`，`own` 来自 `UnaryExpr` 的前缀分支。`new heap own own p` 文法可达，由通用良构规则“`own` 不得连续叠用”拒绝（不限于 `new`，`f(own own p)` 同样拒绝）。
- **`NewHeadRecovery`**：`gc(weak)` / `shared(…, weak)` / `borrow` / `raw` 只为给出针对性诊断而进入文法，语义阶段一律报 `NEW_NOT_CONSTRUCTIBLE`（§2.3），不会产生结果类型。`new` 的上下文关键字判定（§3.2）把这些词也算作 `NewHead` 首词。
- **删除** `AllocLiteral`；`ClosureExpr` 去掉 `[ "heap" | "gc" ]` 前缀——堆闭包写 `new heap fn[...]`，经 `UnaryExpr → PostfixExpr → PrimaryExpr → ClosureExpr` 到达。
- **构造表达式**（struct / 变体记录字面量、类型构造 `T { v }`、数组构造 `[N]T { … }`、`new stack` 的动态长度头）的产生式统一在 [`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md) §3 给出，本提案引用之。

### 3.2 消歧

- **`new` 为上下文关键字**：仅当其后紧跟 `NewHead` 首词，或紧跟 `(` 且其配对 `)` 之后紧跟 `NewHead` 首词时生效。前瞻范围为“配对 `)` 之后一个 Token”，**不跨语句终结**（next/00 §1.4 ASI）；未闭合括号内跨行时两种解释都不合法，只影响诊断文案。`Vec.new()`、方法声明 `pub fn new(...)` 不受影响（AGENTS.md §4 第 11 条）。
- **括号归属**：`shared(` 与 `arena(` 后的 `(` 恒为构造器参数；`heap` / `gc` / `handle` / `stack` 不接受参数，其后的 `(` 属于操作数，例如 `new heap (a + b)`。
- **优先级**：`NewExpr` 与一元前缀同级（§1.5 第 2 级）：`new heap a + b` 解析为 `(new heap a) + b`。
- **条件位置**：`new … { … }` 与其他构造表达式一样，在条件位置（next/00 附录 B.2 第 7 条）不解析为构造，需加括号。

### 3.3 选项与 arena 参数

- **选项一律具名**，当前只有 `level: u16`，只对 `shared(mutex)` / `shared(rwlock)` / `shared(atomic)` 有效；未知选项或对其他类型头写选项报 `NEW_UNKNOWN_OPTION`。新增选项须经提案。
- **arena 参数**（修订计划 D5）：只接受**命名绑定**，必须写 `mut`——分配推进 bump 游标，是对域所有者的 `mut` 借用，按调用点三态显式书写；借用只在本次 `new` 求值期间。品牌来自**该实例**（next/04 §0.1 第 21 条 F-01：品牌身份是每次求值新鲜的名义常量，随实例而非随本次 `new`；第 23 条：参数 `mut a: BumpArena<'a>` 在调用处实例化），不是本次 `new` 新铸。**结果类型只由 `a` 的类型决定**（修订计划 §8.2 E2）：`a: BumpArena<'a>` → `arena('a) V`；`a: BumpArena` → 16B 胖指针 `arena V`。目标位置只做 branded → unbranded 展宽等既有转换，不参与结果类型判定。**品牌化结果必须标注**：`val x: arena('a) Node = new arena(mut a) Node { kind: 1 }`——`'a` 只出现在 `a` 的声明处，不在本行（类型可见提案 §1 第 5 条）。临时值（`new arena(mut BumpArena.new(4096)) …`）因非命名绑定被文法拒绝，避免语句末析构后只剩可预期 panic 的引用。
- **求值次序**：选项 → 类型头参数 → 操作数，各求值一次，自左向右。

## 4. 不收进 `new` 的创建

- **值类型自己的构造**：`Vec.new()`、`Vec.with_capacity(cap)`、`SlotBuf.new(cap)`、`String.from_str(s)`、`BumpArena.new(cap)` 造的是**值**，不变。把容器本身装盒写 `val v: heap Vec<i64> = new heap Vec.new()`（少见）。
- **容器是值**：MVP（core/00 §3.2）的模型——`Vec<T>` / `String` 的头部放在持有者所在处（栈、字段），缓冲区由容器自己管理、固定在原生堆，元素类型决定 GC 是否追踪。next/01 §4.2 “容器正交组合矩阵”中 `heap Vec<...>` / `gc Vec<...>` 的写法与“`gc Vec<gc User>` 缓冲区在托管堆”的说法，与此模型及 next/03 §3 复合根机制矛盾，落地时按此模型重写。arena 内容器的缓冲区归属仍以 next/04 §8.2 与附录第 20 条为准，本提案不默认 `new arena(mut a) Vec.new()` 已闭合。

### 4.1 `new stack`：运行期长度的栈数组（取代 next/07 `stack.alloc<T>(n)`）

```jenny
fn process_request(req: Request) -> Response ! ProcessError {
    var scratch = new stack [req.hint]u8 { fill: 0 }   // 结果 []u8，Origin = {LocalFrame}
    fill_scratch(mut scratch, req.body)?
    return build_response(scratch)
} // 帧出口整块回拨；循环体内分配则每次迭代回拨（next/07 §3/§4 机制不变）
```

1. **唯一合法操作数**：`[n]T { fill: v }`——长度 `n: i64` 为运行期值，填充值 `v` 必写，结果类型 `[]T`（切片视图，不是 `[n]T`）。头部 `stack` 表示分配域；产出切片而非引用，是与其他类型头唯一的不同。
2. **动态长度只在此处允许**：`[req.hint]u8` 仅在 `new stack` 操作数中合法；其他位置的 `[N]T` 要求编译期常量（构造文法见类型可见提案 §3）。
3. **元素限定 `TrivialCopy(T) ∧ ¬IsView(T)`**（修订计划 D1）：填充按位复制，元素不得需要析构，也不得是视图或含视图的聚合。理由：若视图元素按位复制，结果 Origin 只写 `{LocalFrame}` 会丢失 `fill` 的视图源，`drop s` 后仍可经元素访问已释放的 `s`（UAF）；scratch 缓冲用不到视图元素，且“视图是否 `TrivialCopy`”本身是已登记缺口（next/tests/02 §153–159），首版不叠加依赖。
4. **求值次序**：`n` 求值一次，再求值 `v` 一次，然后检查 `n >= 0`，再按位填充。
5. **其他操作数**：
   - 非数组（`new stack Packet {...}`、`new stack i64 { 1 }`）或逐元素列表（`new stack [n]u8 { 1, 2 }`）→ 错误 `NEW_STACK_REQUIRES_FILL_ARRAY`，fix_recipe：单对象用 `val` / `var`；
   - 元素需要析构或含视图 → 错误 `NEW_STACK_ELEMENT_NOT_PLAIN`；
   - 长度是编译期常量（`new stack [256]u8 { fill: 0 }`）→ 警告 `NEW_STACK_CONSTANT_LENGTH`，fix_recipe：改写 `var buf = [256]u8 { fill: 0 }`。语义仍然正确，只是定长数组更直接。
6. **不变项**：逃逸拦截（core/03 既有公理）、save/restore 织入、循环折叠、线程亲和沿用 next/07 §3–§6；仍待拍板的是帧容量预算数值（附录第 2 条）、超预算处置（附录第 3 条前半）、跨 `.await` 核验（附录第 5 条）。
7. **关闭的 next/07 待决项**：附录第 1 条（定名）、第 3 条后半（元素初始化，填充值必写）、第 4 条（`NeedsDrop` 析构织入，元素已排除）。

## 5. 构造器组合矩阵（类型良构，L1）

> 命名统一提案 P7 定下“文法允许递归组合、语义层阻止病态组合”，但病态组合一直没有写成规则；本节补全（用户 2026-10-25 裁定）。

### 5.1 结构规则：引用构造器不得直接嵌套

**引用构造器的直接内层只能是值类型（标量、struct、enum、数组、元组、容器）、`dyn P` 或 `fn`（后两者仅限 `heap` / `gc`），不能是另一个引用构造器类型。** 跨域组合一律经**具名类型的字段或容器元素**表达，由 core/00 §4.1 “持有矩阵”与 `Send` / `ContainsManaged` 等谓词裁定。违反报 `NESTED_REF_CTOR`（`E03xx`）。

理由：逐一检查后，直接嵌套没有一种是经字段表达不了的——
- 外层拥有、内层 `heap U`（`handle heap T`、`shared heap T`、`gc heap T`、`heap heap T`）：纯多一层指针；按 §2.2 消费式解壳，正常写法也产生不出这些类型；
- 内层为可平凡复制的引用（`heap gc(weak) T`、`heap raw T`、`shared handle T`、`heap arena T`）：把 8B / 16B 可复制值装盒，无意义；
- 内层为 guard 或视图：已被作用域与溯源规则禁止；
- `handle gc T`（可失效句柄指向托管对象）：写成 `handle NodeRef`、`struct NodeRef { node: gc Node }` 语义相同、意图更清楚，`h.get()` 返回 `borrow NodeRef` 而非 `borrow gc Node`。**取代命名统一提案 §5.2 “必须支持 `handle gc T`”的表述。**

**检查范围**：源码写出的类型（类型别名展开后）在定义处检查，报 `NESTED_REF_CTOR`；泛型实例化产生的类型在实例化后再检查一次，报 `NESTED_REF_CTOR_IN_INSTANTIATION`（§5.4）。任何途径都产生不了直接嵌套。

### 5.2 矩阵（外层构造器 × 直接内层）

| 外层 ↓ \ 内层 → | 值类型 | 容器 `Vec` / `String` | 视图 `str` / `[]T` | `dyn P` | `fn` | 另一引用构造器 | `T?` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `heap` / `heap?` | ✅ | ✅（少见） | ❌ `E0203` | ✅ | ✅ | ❌ `NESTED_REF_CTOR` | ⚠️ `W0301` |
| `gc` / `gc?` | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ⚠️ `W0301` |
| `gc(weak)` | ✅ 只经 `.weak()` | ✅ | ❌ | 🔬 | ❌ | ❌ | ⚠️ |
| `raw` | ✅（C 布局） | ❌ | ❌ | ❌ | 🔬 C 函数指针另议 | ❌ | 🔬 可空表示未定 |
| `arena` / `arena('a)` | ✅ | 🔬 next/04 §8.2 | ❌ | 🔬 | ❌ | ❌ | 🔬 |
| `handle` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ⚠️ `W0301`（`handle? T` 为 `E0301`） |
| `borrow` / `borrow(mut)` | ✅ 只经 `get()` 或围栏 | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `shared(m)` | ✅ 需 `Send ∧ ¬ContainsManaged` | ✅ 同左 | ❌ | 🔬 | ❌ | ❌ | ✅ 锁保护的可空槽位 |
| `shared(m, weak)` | ✅ 只经 `.weak()` | ✅ | ❌ | 🔬 | ❌ | ❌ | ✅ |

附加约束沿用现行规则：`shared(atomic)` 的内层限原子可用标量；`gc` 的内层须可追踪；`arena('a)` 的品牌规则不变。🔬 均为各卷已登记的未决项，矩阵只汇总指向，不替其拍板。

### 5.3 落位

完整矩阵写入 next/00 §1.7“类型良构规则”（良构规则单一真值源）；MVP 只有 `heap` 一行，写入 core/01 §6；core/00 §4.1 持有矩阵补 `arena` / `shared` / `borrow` 三列，并注明它管的是“经字段 / 容器组合”。实现并入 `compiler/src/verify/type_wellformed.ts`（N2.5 已有结构检查器）。

### 5.4 泛型实例化后检查（用户 2026-10-25 裁定，修订计划 §8.3 E1）

> 用户原话：“编译器应该在泛型类型实例化之后做一次检查，出现病态组合予以报错，这能防止用户无意识中写出不合理的代码”。

1. **检查对象**：类型实参代入后，实例化签名、函数体中出现的每个类型（含 `new` 结果类型、局部绑定类型、字段类型）以及泛型类型实例的字段类型，都须通过 §5.2 矩阵。
2. **报告位置**：违者报 `NESTED_REF_CTOR_IN_INSTANTIATION`（`E03xx`），**报在实例化点**（调用方或类型实参所在处），附实例化链：泛型定义位置、出问题的类型表达式、代入关系（`T := heap U`）。嵌套实例化逐层列出。
3. **与编译模式无关**：单态化、字典传递、擦除三种泛型编译模式（next/01 §3）一律在类型层检查。
4. **派生约束公开（E1′）**：类型形参只要直接出现在引用构造器之下（`heap T`、`new gc own x` 中 `x: T` 等），编译器即为它派生事实“`T` 不得为引用构造器类型”，按 core/04 §5“推导诊断事实”先例写入蓝图摘要与 `--ai-json`；不进签名，不要求作者手写约束。调用方在写调用前即可看到限制，实例化点的诊断引用该事实。派生事实沿调用传递：泛型函数 `f<T>` 以 `T` 实例化另一个带该事实的泛型时，`f` 的 `T` 同样获得该事实。
5. **求解与口径**（L0 推演 S-10）：派生事实是逐类型形参的单调布尔量，在调用图上求最小不动点（互递归泛型必然终止）；实例化后检查在关联类型投影归一化**之后**进行（`heap T.Output` 中 `T.Output` 归一化为 `heap U` 时报错）；带参类型别名的实参是源码写出的类型，展开后按 `NESTED_REF_CTOR` 在定义处检查，不归本节。
6. **派生事实属于对外契约**（S-7）：它不进签名，但与 core/04 §5 推导诊断事实同性质，必须出现在蓝图摘要差分中；泛型函数体改动使派生事实变化时，下游重新检查，`--ai-json` 与变更提示标出“新增派生约束”。
7. **R3 关闭**：`handle gc T`、`heap gc T` 等在源码、别名、泛型任一途径都不可产生。经字段组合的等价拓扑（`handle NodeRef`、`heap Wrapper` 含 `gc` 字段）仍然存在，故 next/05 附录 A-14 改述为“池载荷含 `gc` 内容时的复合根登记”而保留；next/03 F-1 维持 🔬 原状。

```jenny
fn boxed<T>(own x: T) -> heap T {          // 派生事实：T 不得为引用构造器类型
    return new heap own x                  // 定义处：结果 heap T，不报错
}
fn forward<T>(own x: T) -> void { ... }

val a: heap i64 = boxed(i64 { 1 })         // ✅ T := i64
val p = new heap Packet { id: 1, ttl: 64 }
forward(boxed(own p))                      // ❌ NESTED_REF_CTOR_IN_INSTANTIATION：报在 boxed(own p)，T := heap Packet，boxed 的 heap T 成为 heap heap Packet
val q = new heap Packet { id: 2, ttl: 64 }
val b: heap heap Packet = boxed(own q)     // ❌ NESTED_REF_CTOR：标注本身就是源码嵌套，定义处检查先报
```

## 6. MVP 门禁

MVP 只放行 `new heap` 的非闭包操作数；`new heap fn` 随堆闭包轨道 deferred。`new gc` / `new shared` / `new handle` / `new arena` / `new stack` 与 `new(...)` 选项由 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 拦截，与现行 `gc T{...}`、`heap fn` 门禁一致。

## 7. 影响面

| 对象 | 改动 |
| :--- | :--- |
| next/00 | 附录 A：删 `AllocLiteral`，增 `NewExpr` / `NewHead` / `NewOption` / `NewOperand`；`ClosureExpr` 去前缀；§1.2 上下文关键字增 `new`、`stack`；§1.5 第 2 级说明；§1.7 增 §5 矩阵；附录 B.2 第 7 条抑制清单；正文示例 |
| core/00 | §1 域表与 §9 全域创建写法；§4.1 持有矩阵补列 |
| core/01、core/02、core/03 | 示例 `heap T{...}` → `new heap T{...}`；core/01 §6 `heap` 行矩阵；core/03 栈分配衔接 |
| surface/03 | §1 改为“`new` 表达式”（MVP 内 `new heap`），标题去掉“`heap T` 创建”；附录 A 衔接承诺改写 |
| next/01 | §4.2 容器矩阵按 §4 重写；§3 泛型补 §5.4 实例化后检查与派生事实 |
| core/04 | §5 推导诊断事实增“类型形参不得为引用构造器类型”一类 |
| next/02 | §6 工厂函数改为 `new shared(...)`；§6.4 `level` 改为 `new(level: n)`；堆闭包 `new heap fn`；`lock_pair` / `lock_all` 迁入 `std.sync`（路径提案 D9） |
| next/03 | `gc T{...}` → `new gc T{...}` |
| next/04 | §1.3 分配 API 改为 `new arena(mut a) T{...}`，附录第 4 条关闭；§8.2 与附录第 20 条加注 |
| next/05 | `handle.alloc(v)` → `new handle own v`，补创建示例与 §2.2 结果类型；附录 A-14 改述为“池载荷含 `gc` 内容时的复合根登记” |
| next/07 | 全卷 `stack.alloc<T>(n)` → `new stack [n]T { fill: v }`，附录第 1 / 3 后半 / 4 条关闭 |
| 命名统一提案 | §5.2 / §6.2 / §6.3 加注“已由本提案取代” |
| 编译器 | `closures` 的 `heap` / `gc` 构造前缀 nud 换成 `new` nud（含 `NewHeadRecovery`）；`ast_printer`、`desugar`、`type_terms`（`NewExpr` 位点）、`ebnf_sync` 上下文白名单；`type_wellformed` 增 `NESTED_REF_CTOR`；§5.4 实例化后检查与派生事实（随泛型实例化交付，进蓝图摘要与 `--ai-json`）；`own` 连续叠用良构检查；§2.2 / §2.3 / §4.1 诊断；`E0109` 门禁映射 |
| 语料 | 规范中分配字面量约 14 处、工厂 / 释放调用约 47 处、`heap` / `gc` 闭包约 12 处；seed_10 无 |

## 8. 正反例（随迁移切片落入编译器测试）

```jenny
val p = new heap Packet { id: 1, ttl: 64 }              // ✅ 结果类型本行可见
val q: heap Packet = new heap own p                     // ✅ 变量操作数，声明标注
val r = new heap own p                                  // ❌ 声明类型不可见
val v: heap Vec<i64> = new heap Vec.new()               // ✅
val c: shared AppConfig = new shared own raw            // ✅ raw: heap AppConfig，消费式解壳
val b: heap Packet = new heap own p2                    // ❌ p2: heap Packet，NEW_REDUNDANT_HEAP_BOX
val h: handle heap Packet = new handle own p3           // ❌ NESTED_REF_CTOR（写 handle Packet）
var s = new stack [n]u8 { fill: 0 }                     // ✅ []u8
val t = new stack [n]str { fill: line.as_str() }        // ❌ NEW_STACK_ELEMENT_NOT_PLAIN（视图元素）
val u = new stack [256]u8 { fill: 0 }                   // ⚠️ NEW_STACK_CONSTANT_LENGTH
val w = new gc(weak) Node { id: 1 }                     // ❌ NEW_NOT_CONSTRUCTIBLE（NewHeadRecovery）
val w2: raw Packet = new raw own p4                     // ❌ NEW_NOT_CONSTRUCTIBLE
val o: heap Packet = new heap own own p5                // ❌ own 不得连续叠用
val x = new arena(mut a) Node { kind: 1 }               // ✅ a: BumpArena，结果 arena Node 本行可见
val x2: arena('a) Node = new arena(mut ba) Node { kind: 1 } // ✅ ba: BumpArena<'a>，品牌化结果须标注
val x3 = new arena(mut ba) Node { kind: 1 }             // ❌ DECL_TYPE_NOT_VISIBLE（'a 不在本行）
val y = new arena(mut BumpArena.new(64)) Node { kind: 1 } // ❌ 文法：arena 参数须为命名绑定
val z = new(level: 3) heap Packet { id: 1, ttl: 1 }     // ❌ NEW_UNKNOWN_OPTION
```

联合正反例全集见修订计划 §4；消费式解壳后旧壳恰好释放一次、`new handle own p` → `invalidate` → 池销毁的析构恰好一次，须在 L0 推演中覆盖（drop 提案 §8）。

## 9. 关闭与取代

- 关闭 next/04 附录第 4 条（`arena.alloc` 方法形态）、next/07 附录第 1 / 3 后半 / 4 条；
- 取代命名统一提案 §5.2（`handle gc T`）、§6.2（分配字面量）、§6.3（工厂函数表）；
- 关闭复审 R3（`handle gc T` 经泛型产生）：§5.4 实例化后检查使其不可产生。

## 10. 拍板结论（2026-10-24，用户裁定）

> 用户原话：“我倾向于都装到 new 里去，这样比较有一致性”；对无括号形态与选项括号：“可以，这样看起来干净，跟类型的定义也保持一致了，未来要查代码哪里创建了对象，只要搜 `new ` 就可以了”。

1. **总方向**：所有存储域的对象创建统一为 `new`。
2. **形态**：`new <类型头> <值>`，类型头与类型标注同形，不加括号（不采用 `new(heap) T`、`new(shared(mutex)) T` 的嵌套形态）。
3. **运行期选项**：`level` 等非类型参数放在 `new(...)` 选项括号中，例如 `new(level: 3) shared(mutex) own acct`。
4. **栈动态分配**（用户原话：“就用 new stack，只允许创建大小未知的数组，其他类型要么报错要么警告，你决定吧”）：`new stack [n]T { fill: v }` 取代 `stack.alloc<T>(n)`，结果 `[]T`；填充标记 `fill:`；非数组与不合格元素报错，编译期常量长度给警告。
5. **细节按建议采纳**（2026-10-24）：堆闭包写 `new heap fn[...]`；arena 实例对应品牌；选项一律具名、未知选项报错；取代的工厂函数不保留别名；与路径分隔符统一、声明处类型可见、`drop` 语句合并为同一迁移切片。

## 11. 修订记录

**v2（2026-10-25）**，依据修订计划（D1–D11 用户 2026-10-25 “其他建议都没有问题”；构造器组合矩阵用户 2026-10-25 “同意”）：

- 删除 `new` 操作数的独立“类型可见”白名单，声明可见性统一由类型可见提案裁定（评审 B1 / 自评 🟠-1）；
- 新增 §2.2 逐类型头结果类型矩阵：消费式解壳（D4）、`new heap own p`（`p: heap T`）报错（M1）；
- 操作数规则改为“`TrivialCopy` 按位复制，其余须临时值或 `own`”，覆盖自定义 `drop` 的 `NeedsDrop` 类型（M7）；示例补 `own`（🟠-4）；
- `new stack` 元素限定加 `¬IsView`（D1 / B2），补求值次序（N1），诊断改名并合并（逐元素列表并入 `NEW_STACK_REQUIRES_FILL_ARRAY`），常量长度改法不重复类型（🟡-4）；
- arena 参数限命名绑定、显式 `mut`、品牌来自实例（D5 / M2 / 🟠-3）；
- 文法：`NewOption` 具名、`NewOperand`、`arena(mut Ident)`；前瞻边界与条件位置抑制写明（🟡-1 / 🟡-5）；构造表达式文法移交类型可见提案 §3（M3）；
- 新增 §5 构造器组合矩阵与“引用构造器不得直接嵌套”结构规则，取代命名统一提案 §5.2 关于 `handle gc T` 的表述（用户 2026-10-25）；
- 新增 §6 MVP 门禁（🟠-7）；
- 原则 3 措辞改为“统一显式存储域对象创建”，不承诺“找全部分配”（N2 / 🟡-3）；
- 诊断只给名称，码号待注册表（D10）；影响面补 core/00、core/03、next/07、next/00 正文、next/04 §8.2（N6）。

**v3（2026-10-25）**，依据修订计划 §8（复审 Round 2；E1 用户 2026-10-25 裁定实例化后重检，E1′ / E2–E4 用户 2026-10-25 “按建议实施”）：

- §2.2 结果矩阵按定义处静态类型解释，泛型形参 `T` 不解壳、不判重复装盒（R1 / E1）；
- §5.1 撤回“泛型实例化产生的嵌套不报错”，新增 §5.4 实例化后检查 `NESTED_REF_CTOR_IN_INSTANTIATION`（报在实例化点，附实例化链）与派生约束公开（E1′）；R3 关闭，next/05 A-14 改述保留（R1 / R3 / E1）；
- §3.3 arena 结果类型只由 `a` 的类型决定，删除“品牌宿主语境”，品牌化结果须标注（R4 / E2）；
- §3.1 `NewHeadRecovery` 使 `NEW_NOT_CONSTRUCTIBLE` 可达（N1）；`NewOperand = UnaryExpr`，`own own` 由通用良构规则拒绝（N2）；
- §2.1 改述为“`new` 接管操作数，不做隐式 retain”（N3）；
- §8 正反例补 arena 品牌、`new raw`、`own own`；影响面补 core/04、next/01、next/05。

**v3.1（2026-10-25）**，依据 S1 L0 推演：

- §2.2 消费式解壳顺序：先分配、再移入、后释放，中间无分配点（S-9）；
- §5.4 补派生事实最小不动点、投影归一化后检查、带参别名归定义处检查（S-10），派生事实纳入蓝图摘要差分（S-7）。
