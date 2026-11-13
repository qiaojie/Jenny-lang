# P-28：显式顶层解引用与整点位投影运算符（`*expr`）设计提案

- **编号：** `P-28`
- **版本：** `v1`（2026-11-13）
- **状态：** `候选草案（待评审与用户拍板）`
- **变更等级：** **A 级（语言变更——词法文法、类型检查、所有权与借用、跨内存域位置规则）**（按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §2）
- **起草者：** `antigravity`
- **实测基线：** `develop` 分支 `d6218bae`（2026-11-13，`S2.2-1` 已合入并登记 `D96`）
- **前置阅读：**
  - [`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2.2.1、§2.3（`E0216`）、§2.5（`self` 自动解引用）、§3.1.7（三步覆写）、§3.3（结构性位置 `E0214` / `E0208`）、§3.4（`drop`）、§3.5（位置构成）
  - [`core/03_views_and_origin.md`](../core/03_views_and_origin.md) §2（所有权边 vs 共享边）、§3.1–§3.7（`Origin` 与 `FlowImpl`）
  - [`core/05_storage_classes.md`](../core/05_storage_classes.md) 卡片 3～7（`heap` / `shared` / `arena` / `gc` / `handle`）
  - [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.5（运算符优先级）、附录 A（`UnaryExpr`、`LValue`、`Arg`）
  - [`next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) §8.4–§8.6（`KA` + `KB` 调用边界）
  - [`next/04_arena.md`](../next/04_arena.md) §4.1–§4.3（`E0329`、`E0324`、`E0325`、`E0328`）
  - [`next/05_handle_and_runtime_borrow.md`](../next/05_handle_and_runtime_borrow.md) §4.1（`borrow T` / `borrow(mut) T` 卫兵权限）
  - [`next/06_domain_boundary.md`](../next/06_domain_boundary.md) §B.2–§B.4（`raw T` 与 `mask [Unsafe]`）
  - [`tests/regression_catalog.md`](../tests/regression_catalog.md) §2（变更回测反查表）
- **影响现行规范（拍板后同批切换，拍板前不改）：**
  - [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.5、附录 A（`UnaryExpr`、`LValue`）
  - [`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)（`E0216` 修复建议更新；按 §10 Q4 决定复用 `E0345` 或新增 `E0352`）
  - [`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2.3、§2.5、§3.1.7、§3.3、§3.4.2、§3.5
  - [`core/03_views_and_origin.md`](../core/03_views_and_origin.md) §2、§3.7
  - [`core/05_storage_classes.md`](../core/05_storage_classes.md) 卡片 3、5、6、7 及 §7 汇总表
  - [`next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) §8.6、[`next/04_arena.md`](../next/04_arena.md) §4.1–§4.2、[`next/05_handle_and_runtime_borrow.md`](../next/05_handle_and_runtime_borrow.md) §4.1、[`next/06_domain_boundary.md`](../next/06_domain_boundary.md) §B.2
  - [`surface/01_syntax_control_flow.md`](../surface/01_syntax_control_flow.md)
- **影响编译器与模型文件（拍板后分阶段实施）：**
  - `compiler/src/frontend/surface_ast.ts`、`rd_parser.ts`、`ast_printer.ts`、`syntax/expr_core/index.ts`、`syntax/core_stmt/index.ts`
  - `compiler/src/core/ast.ts`、`lower.ts`
  - `compiler/src/verify/decl_check.ts`、`ownership_checker.ts`、`borrow_cfg/ir.ts`、`borrow_cfg/build.ts`、`effect_inferencer.ts`、`ty_coverage.ts`
  - `compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`
  - 生成物同步入口：`node compiler/src/jenny.ts grammar-sync`、`node compiler/src/jenny.ts diag-sync`
  - `formal/JennyCore/`（独立 `formal` 分支：`HandleBorrow.lean` / `ArenaBrand.lean` 对应位置投影扩展）

---

## 0. 结论摘要

Jenny 的核心价值主张是**不引入引用类型 `&T` / `&mut T` 和生命周期参数，用形参三态（默认只读 `x: T`、`mut x: T`、`own x: T`）统一表达跨存储域的借用与移交意图**。然而现行语法存在一个明显的表达力断层：

1. **子字段能跨壳投影，整对象却不能：** 对 `p: heap Node` 或 `g: borrow Node`，写 `read_inner(p.inner)` / `read_inner(g.inner)` 零诊断通过，`.f` 与方法接收者 `p.m()` 自动穿透外层存储壳；但一旦要把**顶层整对象 `Node` 本身**传给存储无关函数 `fn foo(x: Node)` / `fn bar(mut x: Node)` / `fn sink(own x: Node)`，或做原位整值覆写 `*p = next_node`，语言中**没有任何前缀脱壳语法**（`UnaryExpr` 与 `LValue` 均不含一元 `*`）。
2. **自由函数被迫承受存储染色（$k^N$ 组合爆炸）：** 一个只关心业务类型 `Node` 的双参函数 `fn compare(a: Node, b: Node) -> Ordering`，无法同时接收栈值、`heap Node`、`borrow Node`、`gc Node`、`arena('a) Node`；库作者要么改写成单接收者方法（无法覆盖双参对称运算、泛型算法 `fn swap<T>(mut a: T, mut b: T)`、trait 静态辅助函数），要么按内存域复制多套签名。
3. **`E0216` 悬空承诺：** 现行 `E0216_IMPLICIT_HEAP_DEREF` 诊断提示写着*“显式写解引用或按堆签名传”*（`ownership_checker.ts:2431`），但语法层根本写不出“显式解引用”，对 AI 编码构成自相矛盾的修复指引。

本提案引入**统一的一元前缀位置投影运算符 `*expr`**，一次补齐所有直接指向 `T` 的存储壳与卫兵在顶层整值位置上的脱壳缺口，同时**严格守住 `E0216`（禁止调用点隐式自动脱壳）与“不引入一般位置局部借用引用”两条红线**：

- **语法：** 在 `UnaryExpr`（优先级第 2 级，低于第 1 级后缀 `.` `()` `[]` `?.` `?`）与 `LValue` 中加入前缀 `*`。`*p.f` 解析为 `*(p.f)`（解引用字段 `f`），`(*p).f` 等价于 `p.f`。
- **调用与赋值四位置闭环：**
  - `foo(*p)`：向 `x: T` 只读借出点位 `T`；
  - `bar(mut *p)`：向 `mut x: T` 独占可变借出点位 `T`；
  - `sink(own *p)` / `val x: T = own *p`：对独占拥有盒 `heap T` 执行**消费式拆盒（consumptive unbox）**，迁出内部 `T` 并立即释放外壳，原绑定转 `Moved`；对非独占/非拥有壳（`borrow`、`gc`、`arena`、`raw`）静态拒绝（`E0211` / `E0208`）；
  - `*p = rhs`（及 `*p op= rhs`）：在原地对现有盒/槽执行 [`core/02`](../core/02_ownership_and_borrowing.md) §3.1.7 三步整值覆写（零重分配，盒地址不变）。
- **跨内存域统一口径：**
  - **可 `*` 投影的直接点位壳/卫兵（5 类）：** 非空 `heap T`（含窄化后 `heap? T`）、`borrow T` / `borrow(mut) T`、非空 `gc T`（含窄化后 `gc? T`，受 `KA`+`KB` 与 `core/03` §3.7 视图逃逸门禁约束）、已证存活非空的 `arena('a) T` / `arena(mut, 'a) T`（含 `rcheck` 证明后的 `arena T`，受 `KR`、`E0324`、`E0325`、`E0328` 约束）、`mask [Unsafe]` 内的 `raw T` / `raw(mut) T`。
  - **显式拒绝 `*` 的间接句柄/锁容器/可空壳：** 未窄化 `T?`（须先窄化）、`handle T` / `handle(own) T`（须先 `*(h.get()?)` / `*(h.get_mut()?)` 取卫兵）、`shared(mode) T`（须走 `.lock(...)` 闭包）、弱引用 `gc(weak) T` / `shared(mode, weak) T`（须先 `.upgrade()`）、未证存活的代数 `arena T`（报 `E0329`）。
- **不引入局部借用引用：** `val b = *p` 仅在 `T: TrivialCopy` 或 `SharedValue` 时按值复制/保留引用计数；当 `T: UniqueMove` 时照常报 `E0211`（须写 `val b = own *p` 拆盒移交，或直接传参 `foo(*p)`）。
- **附带检出的 3 项现行 `heap T` 边界健全性/一致性缺陷（§1.4）：** 现状实测在 `develop` 上发现 `S-1`（`val k: i64 = own p` 静默漏检致 `jrt` 崩溃、`val x: Node = own p` 绕过 `E0216`）、`S-2`（被视图冻结的 `var p: heap Node` 调 `mut self` 方法漏检 `E0202` 致 `jrt` 触发 `[UAF]`）、`S-3`（只读形参 `p: heap Node` 调 `mut self` 方法静默改写调用方堆对象）。建议在实施本提案前或同批先行修复。

---

## 1. 动机与现状实测

### 1.1 多参自由函数的“存储染色”与 $k^N$ 组合爆炸

Jenny 在 [`core/02`](../core/02_ownership_and_borrowing.md) §2.5 为单接收者方法 `impl Node` 提供了自动解引用（`p.method()` 可在栈值、`heap Node`、`borrow Node`、`gc Node`、`arena('a) Node` 上复用同一套 `self` / `mut self` 实现），但**自由函数、关联函数与多参算法**没有这一通道：

1. **双参/多参对称运算无法归入单接收者自动解引用：**
   - 比较与等价：`fn eq_node(a: Node, b: Node) -> bool`、`fn merge(a: Node, b: Node) -> Node`；即使把 `a` 做成 `self` 方法 `a.eq_node(b)`，第二个参数 `b: Node` 依然无法接收 `heap Node`、`borrow Node`、`gc Node` 或 `arena('a) Node`！
   - 多对象原地协同修改：`fn swap<T>(mut a: T, mut b: T)`、`fn transfer(mut from: Account, mut to: Account, amt: i64)`；若 `from`、`to` 来自 `Pool<Account>` 的两个不同句柄卫兵 `var g1 = pool.get_mut(h1)?`、`var g2 = pool.get_mut(h2)?`（`borrow(mut) Account`），或来自两个 `heap Account` 节点，现行语法**完全无法调用** `transfer`。
   - 通用容器与泛型算法：标准库或业务库提供 `fn validate<T: Check>(x: T) -> bool` 时，调用方手头持有 `heap Payload`、`borrow Payload`、`gc Payload`、`arena('a) Payload` 均被挡在门外。
   - 若要求按内存域重载函数，$k$ 种内存域 × $N$ 个参数会产生 **$k^N$ 套重复签名**（仅 4 种域 × 2 个参数即 $16$ 套），直接违背 Jenny“函数签名与调用方的存储策略解耦”的设计初衷。

### 1.2 子字段 `p.f` 能穿透，顶层整值 `*p` 却缺失的结构性不对称

在 `develop`（`d6218bae`）上实测，同一对象内部的**子字段**与**顶层整对象**呈现尖锐的不对称：

```jenny
pub struct Inner { pub v: i64 }
pub struct Node  { pub x: i64, pub inner: Inner }

pub fn read_inner(i: Inner) -> i64 { return i.v }
pub fn mut_inner(mut i: Inner)     { i.v += 1 }
pub fn read_node(n: Node) -> i64   { return n.x }
pub fn mut_node(mut n: Node)       { n.x += 1 }

pub fn demo(mut p: heap Node, mut g: borrow(mut) Node) -> i64 {
    val a = read_inner(p.inner)      // ✅ 现状零诊断通过（.inner 自动穿透 heap 壳）
    mut_inner(mut p.inner)           // ✅ 现状零诊断通过
    val b = read_inner(g.inner)      // ✅ 现状零诊断通过（.inner 自动穿透 borrow 壳）
    mut_inner(mut g.inner)           // ✅ 现状零诊断通过

    // 但只要操作粒度上升到顶层 Node 本身，全部卡死：
    // read_node(p)                  // ❌ E0216_IMPLICIT_HEAP_DEREF
    // read_node(g)                  // ❌ E0345_TYPE_MISMATCH（borrow Node 不能进入 Node 位置）
    // read_node(*p)                 // ❌ E0105_JN_PARSE_ERROR（期望表达式，得到 '*'）
    // mut_node(mut *p)              // ❌ E0105_JN_PARSE_ERROR
    // *p = Node { x: 2, inner: Inner { v: 3 } } // ❌ E0105_JN_PARSE_ERROR
    return a + b
}
```

此外，对 `var p: heap Node` 做整对象替换时，现状只能写 `p = new heap Node { ... }`（重新分配新盒、销毁旧盒、改变盒地址），无法对已分配盒做**原位整值覆写**；而对 `mut g: borrow(mut) Node`（如 `Pool<Node>` 槽位的独占借用卫兵），连 `g = ...` 都不能写（`g` 是卫兵不是槽本身），调用方若不逐字段手抄 `g.x = ...; g.inner = ...`（一旦 `Node` 含私有字段则连逐字段赋值都写不出！），就根本无法用新 `Node` 覆写池槽。

### 1.3 悬空的 `E0216` 修复建议与规范内部预设不一致

1. **编译器诊断提示悬空：**
   - [`ownership_checker.ts`](../../../../compiler/src/verify/ownership_checker.ts) 第 94 行与第 2431 行的 `E0216` 消息为：`"heap 值不能隐式解引用传给非堆形参；显式写解引用或按堆签名传"`；
   - [`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) 第 71 行的 `E0216` `fix_recipe` 仅写：`"禁止隐式拆盒；改被调签名为 heap T 或直接传盒子"`；
   - AI 或用户按消息尝试写 `*p` 立即遭遇 `E0105` 语法错误。
2. **规范条文已多处预设顶层点位访问能力，但语法未落槌：**
   - [`core/02`](../core/02_ownership_and_borrowing.md) §2.5 第 3–4 条明确规定了 `heap T` 上 `own self` 方法的**拆盒消费语义**（迁出 `T`、立即释放外壳、原绑定标 `Moved`），但自由函数 `fn sink(own x: T)` 没有对应的调用点写法 `sink(own *p)`；
   - [`next/04_arena.md`](../next/04_arena.md) §4.2 写道：*“写槽位（`*p = v` 或字段写 `p.f = v`）无需活跃借用计数；经 `mut` 形参外借槽位内容（`foo(mut p.f)`）时……”*——规范正文甚至直接写出了 `*p = v`，而 [`next/00`](../next/00_syntax_and_control_flow.md) 附录 A 的 `LValue` 并不支持 `*p`；
   - [`next/06_domain_boundary.md`](../next/06_domain_boundary.md) §B.2 将“解引用 `raw T` 指针”列为 `Unsafe` 操作，但语法同样没有 `*p`。

### 1.4 现状实测附带检出的 3 项 `heap T` 边界健全性/一致性缺陷

在 `develop`（`d6218bae`）上对 `heap T` 与各内存域现状做逐项实测时，检出 **3 项现行编译器实现缺陷**（其中 2 项可在零 `unsafe` 下直接打穿类型健全性或触发 `jrt` `[UAF]`）：

| 编号 | 触发最小复现（零 `unsafe`） | `develop` 现状实测（`check` / `jrt`） | 根因定位 | 严重度 |
| :--- | :--- | :--- | :--- | :--- |
| **`S-1`** | `val p: heap Node = new heap ...`<br>① `val k: i64 = own p`<br>② `fn f() -> i64 { ... return p }`<br>③ `val x: Node = own p` / `sink_node(own p)` | ①② **`check` 0 诊断通过**，`jrt` 运行时崩溃：`illtyped: box 不能定型为 i64`！<br>③ **`check` 0 诊断静默通过**，绕过 `core/02` §2.3（`E0216`）把盒子直接塞进 `Node` 槽！ | `decl_check.ts:5782–5789` 的 `compatCo` 在 `act` 为 `heap T` 且 `want` 非 `TypeRef` 时**无条件返回 `OK`**（注释假设后续由 `ownership_checker` 报 `E0216`），既未核对 `T` 与 `want` 是否兼容，又漏掉了 `own` 实参、绑定初始化与 `return` 位置（`implicitStorageDeref` 仅在只读/`mut` 实参调用） | **P0（类型健全性洞）** |
| **`S-2`** | `var p: heap Node = new heap ...`<br>`val v: str = p.view_s()`（借出内部 `String` 视图）<br>`p.reset_s()`（`mut self` 方法重赋 `self.s`）<br>`return v.len()` | **`check` 0 诊断通过**（漏报 `E0202`），`jrt` 运行时直接爆炸：**`violation [UAF] 字符串缓冲已释放`**！ | `ownership_checker.ts:2540–2544` 的 `checkReceiver(expr, "mut")` 用 `if (!this.receiverIsStar(expr))` 包裹了整段可变接收者检查，在跳过 `placeMutable` 的同时**把 `reserveConflict` 与 `checkFrozen`（`E0202` 冻结检查）也一并跳过了**（违反 `core/02` §2.5 第 6 条） | **P0（内存安全 UAF 洞）** |
| **`S-3`** | `pub fn f(p: heap Node)`（默认**只读借入**形参！）<br>`{ p.set_x(10) }`（调用 `mut self` 方法） | `p.x = 10` 报 `E0106`、`mut_inner(mut p.inner)` 报 `E0106`，唯独 **`p.set_x(10)` 0 诊断通过**并在 `jrt` 中静默篡改调用方堆对象！（对比 `g: borrow(mut) Node` 只读形参调 `g.set_x(10)` 则正确报 `E0106`） | 同上 `ownership_checker.ts:2540`：`receiverIsStar(expr)` 无条件豁免了 `placeMutable(expr)`，导致 `heap T` 在“字段写 / `mut` 子字段传参”与“`mut self` 方法调用”之间自相矛盾，且违背只读形参不可改写调用方数据的铁律（`A4`） | **P1（只读契约击穿 / 规则分裂）** |

> [!WARNING]
> 缺陷 `S-1`、`S-2`、`S-3` 与本提案正交但紧邻同一批函数（`compatCo`、`implicitStorageDeref`、`checkReceiver`、`placeMutable`）。若不在落地 `*expr` 前或同批收口，`*p` 与 `p.m()` 的冻结和可变性判定将继续分裂。全仓扫描 `develop` 全部 `1334` 个 `.jn`/`.jni` 文件后确认：`val ... = new heap` 共出现 `19` 处，其中 **0 处**在该 `val` 绑定上调用 `mut self` 方法——收紧 `S-3` 对现有语料、标准库与基准为**零破坏**。

---

## 2. 设计取舍与方案对比

### 2.1 三方取舍声明（对齐 `design_principles.md` §1）

- **A（低心智负担 / AI 编码可预测性）：** 最高优先级。调用方只在需要“跨壳取整值”时写一个前缀 `*`（`*p`、`mut *p`、`own *p`、`*p = v`），视觉上与形参三态一一对应，彻底消除多参自由函数的存储染色，同时保持 `p.f` / `p.m()` 的零噪音后缀直达体验不变。
- **B（分层形式化安全保证）：** 绝不退让。`*expr` 不引入任何新的值类别或悬垂指针载体：在所有权边（`heap`、`borrow`）上复用现行 `PlaceRoot` 与 `Origin` 静态追踪；在共享边（`gc`、`arena`）上复用各域既定的动态计数/借用卫兵（`KA`+`KB`、`KR`）与 `core/03` §3.7 视图逃逸禁令；在 `raw` 上严格关在 `mask [Unsafe]` 笼内。
- **C（零成本实现目标）：** 编译期全静态消解。对 `heap`、`borrow`、`arena('a)`、`raw` 的只读与 `mut` 传参，`*p` 在后端与直接传底层槽引用完全同构（零额外分配、零拷贝）；`*p = rhs` 在现有内存槽原位执行三步覆写，相比 `p = new heap rhs` **省去一次堆分配与一次堆释放**。

### 2.2 候选方案对比

| 维度 | **方案 A（推荐）：统一前缀运算符 `*expr`** | 方案 B：内建方法族（`.deref()` / `.deref_mut()` / `.unbox()` / `.set()`） | 方案 C：废除 `E0216`，允许调用点隐式自动脱壳 `foo(p)` |
| :--- | :--- | :--- | :--- |
| **成员名遮蔽冲突** | **零冲突。** 前缀 `*` 不占任何标识符空间；`Node` 自定义任意同名方法（如 `deref`、`get`、`value`、`set`）均不受干扰 | **严重冲突。** 因 `p.m()` 会自动解引用到 `T` 的方法，任何内建方法名（`.deref()`、`.unbox()`、`.set()`）都会与用户类型 `T` 的同名方法发生遮蔽或二义性（重演 Rust `Deref` 不敢做方法的原因） | 泛型函数 `fn id<T>(x: T)` 传入 `p: heap Node` 时，`T` 究竟推断为 `heap Node` 还是 `Node` 产生根本二义性 |
| **四位置语法统一性** | **单一符号贯通四位置：** `foo(*p)`、`bar(mut *p)`、`sink(own *p)`、`*p = rhs`（含 `*p += 1`） | 裂成 3～4 个不同名字，且左值赋值若不引左值方法就只能写 `p.set(rhs)`，无法支持复合赋值 `*p += 1` | 只能解决只读/`mut` 传参，**仍无法表达**原位整值覆写 `*p = rhs`（`p = ...` 已是重绑盒子本身），也无法区分重绑盒 vs 覆写盒内值 |
| **成本透明度（`core/02` §2.3）** | 显式 `*` 标明跨壳点位投影；`own *p` 显式标明拆盒并释放堆壳 | 冗长，嵌套传参 `cmp(a.deref(), b.deref())` 噪音高 | 隐式吞掉拆盒/跨壳边界；一旦 `Node` 较大且按值复制或触发 `KB`/`KR` 卫兵，调用点看不出任何信号 |
| **与现行规范的衔接** | 直接兑现 `E0216` 消息、`next/04` §4.2 已写的 `*p = v` 及 `next/06` §B.2 的 `raw` 解引用 | 需推翻 `next/04` §4.2 草拟写法并为 5 类域分别造内建签名 | 直接推翻已冻结的 `core/02` §2.3 与 `E0216` 语料 |

**结论：** 采用**方案 A（统一前缀运算符 `*expr`）**，保留 `E0216`（禁止调用点隐式脱壳），不引入任何 `.deref()` 类内建方法名。

---

## 3. 文法、语义规约与 L0 纸面推演

### 3.1 词法、优先级与文法（`next/00` §1.5 与附录 A）

1. **词法零新增：** 复用现有星号记号 `*`（表达式前缀位置为一元解引用，中缀位置仍为乘法）。
2. **运算符优先级（[`next/00`](../next/00_syntax_and_control_flow.md) §1.5）：**
   - 一元前缀 `*` 位于**第 2 级（一元前缀，右结合）**，与 `!`、`-`、`~`、`own` 同级，**低于第 1 级（后缀 `.`、`()`、`[]`、`?.`、`?`）**。
   - 结合消歧规则（与 C / Rust / Go 完全一致，AI 零陌生感）：
     - `*p.f` 解析为 `*(p.f)`：先取字段 `p.f`，再对字段值解引用（例如 `p.next` 类型为 `heap Node` 时，`*p.next` 取下一节点 `Node`）；
     - `(*p).f` 解析为对 `*p` 取字段 `f`（在 `heap` / `borrow` / `gc` / 已证 `arena` 上与自动解引用 `p.f` 等价；在 `raw T` 等无后缀自动解引用的域上提供显式字段访问路径）；
     - `*(h.get()?)` / `*h.get()?`：后缀 `.get()?` 属第 1 级先求值得到 `borrow T`，外层第 2 级 `*` 再解引用为 `T` 位置！
     - `own *p`：在 `Arg` 位置由 `Arg = [ Ident , ":" ] , [ "mut" | "own" ] , Expr` 解析为 `mode = "own", expr = *p`；在一般值位置（如 `val x: Node = own *p`、`return own *p`）由 `UnaryExpr` 右结合递归解析为 `OwnExpr(DerefExpr(p))`。两处无任何文法冲突。
     - **禁止误写顺序 `*own p` / `*mut p`：** `mut` 不是一般前缀表达式运算符（`*mut p` 语法直接报 `E0105`）；`*own p` 虽可解析为 `*(own p)`，但 `own p` 是右值消费表达式而非位置，语义检查按“对非左值消费结果解引用”拒绝并在修复建议中提示改写为 `own *p`。
3. **EBNF 精确修订（[`next/00`](../next/00_syntax_and_control_flow.md) 附录 A）：**

```ebnf
(* 原：LValue = ( "self" | Ident ) , { "." , Ident | "[" , Expr , "]" | PlaceCall } ; *)
LValue     = "*" , LValue
           | ( "self" | Ident | "(" , LValue , ")" ) ,
             { "." , Ident | "[" , Expr , "]" | PlaceCall } ;

(* 原：UnaryExpr = ( "!" | "-" | "~" | "own" ) , UnaryExpr | NewExpr | PostfixExpr ; *)
UnaryExpr  = ( "!" | "-" | "~" | "*" | "own" ) , UnaryExpr
           | NewExpr
           | PostfixExpr ;
```

   - 该 `LValue` 产生式支持所有正交左值形态：
     - 顶层覆写：`*p = rhs`、`*p += 1`；
     - 复合路径解引用覆写：`*p.next = rhs`（即 `*(p.next) = rhs`）、`*arr[i] = rhs`（即 `*(arr[i]) = rhs`）；
     - 括号分组后下钻：`(*p).x = rhs`；
     - 内联可变卫兵直写：`*h.get_mut()? = rhs` / `*(h.get_mut()?) = rhs`（卫兵临时值按 `core/02` §3.1.7 ①′–③ 活过整条赋值语句）。
   - **`DropStmt` 保持不变**（`DropStmt = "drop" , PostfixExpr ;`，且语义维持 `core/02` §3.4.2 仅接受局部绑定名 `Ident`）：`drop *p` 在语法上即不合法（报 `E0105`），因为对盒子提前析构应写 `drop p`（连壳带值一并析构），对卫兵提前释放应写 `drop g`（归还借用锁而非析构池槽对象）。

### 3.2 全内存域 × 六种使用位置完整语义矩阵

设操作数 `e` 的静态类型为 $S$，点位内层类型为 $T$：

| 操作数静态类型 $S$ | ① 只读实参 `foo(*e)`（形参 `x: T`） | ② 可变实参 `bar(mut *e)`（形参 `mut x: T`） | ③ 消费实参/值 `sink(own *e)` / `val x = own *e` | ④ 左值覆写 `*e = rhs`（及 `*e op= rhs`） | ⑤ 一般右值读取 `val c = *e` / 算术运算 | ⑥ 后缀组合 `(*e).f` / `(*e)[i]` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`heap T`**（非空） | ✅ 只读借出；调用期冻结 `e` 根；`Place(x) ↦ PlaceRoot(e)` | ✅ 须 `e` 位置可变（`var` / `mut` / `own` 绑定）且未冻结（否则 `E0106` / `E0202`）；独占预约 `e` 根 | ✅ **拆盒消费**（见 §3.3.2）：顶层拥有绑定迁出 `T`、释放外壳、`e` 标 `Moved`；若 `e` 是结构性子位置（如 `s.box_f`）报 `E0214` | ✅ 须 `e` 可变且未冻结；在现有盒内原位执行 §3.1.7 三步覆写（不重分配盒） | `T: TrivialCopy` 按位复制；`T: SharedValue` 保留计数；`T: UniqueMove` ❌ `E0211`（提示写 `own *e`） | ✅ 与 `e.f` / `e[i]` 同义 |
| **窄化期内 `heap? T`** | ✅ 只读借出（窄化成立保证非空） | ❌ 窄化锁保护判别式不被改空：`var p` 报 `E0202`，只读 `p` 报 `E0106`（须用 `if p is some(own q)` 取非空盒） | ❌ 同左：`var p` 报 `E0202`，只读形参报 `E0211`（须用 `if (own p) is some(own q)` 后 `own *q`） | ❌ 同左（`E0202` / `E0106`） | 同 `heap T`（只读复制/保留计数可，`UniqueMove` 报 `E0211`） | ✅ 只读同 `e.f` |
| **`borrow T`**（只读卫兵） | ✅ 只读借出；`Place(x)` 锚在局部卫兵绑定（或语句级临时卫兵 `Temp`），派生视图禁越过卫兵作用域（`E0207`/`E0203`） | ❌ `E0106`（只读卫兵不可写） | ❌ `E0211`（卫兵不拥有点位，不可移出） | ❌ `E0106` | 同 `heap T` | ✅ 只读同 `e.f` |
| **`borrow(mut) T`**（独占可变卫兵） | ✅ 只读借出；调用期在当前调用预约域记读借用，防同调 `f(mut *g, *g)` 别名（`E0106`） | ✅ 须卫兵绑定具写权限（`var g` / `mut g` / 内联 `PlaceCall` 临时卫兵，对齐 `next/05` §4.1），否则 `E0106` | ❌ `E0211`（卫兵不拥有池槽对象所有权；替换池槽请用 `*g = rhs` 或 `mem.replace`） | ✅ 须卫兵具写权限且未被局部视图冻结（`E0106` / `E0202`）；原位三步覆写池槽内 `T` | 同 `heap T` | ✅ 读写同 `e.f` |
| **`gc T`**（非空，含窄化后 `gc? T`；`S2.4`） | ✅ **共享边**（`next/03` §8.6）：调用期自动插入 `KA` 保活 + `KB` 共享读登记；被调若经 `Place(x)` 派生逃逸视图报 `E0215` | ✅ 调用期自动插入 `KA` 保活 + `KB` 独占写登记（运行期动态别名冲突触发 `RUNTIME_BORROW_VIOLATION`；同调用静态同根 `f(mut *g, *g)` 报 `E0106`）；内部可变，不要求 `var g` | ❌ `E0208_MOVE_OUT_OF_SHARED_GC`（共享托管对象禁止拆出移走） | ✅ 插入 `KA` + `KB` 独占写检查后原位三步覆写 `T`（写屏障照常维护代际记忆集） | 同 `heap T` | ✅ 读写同 `e.f` |
| **`arena('a) T`**（品牌存活非空，或 `rcheck` 已证 `arena T`；`S2.3`） | ✅ **共享边**（`next/04` §4.1）：调用期持有 `KR` 活跃读计数；派生视图不越过调用方局部帧（`E0328`） | ❌ `E0324_ARENA_WRITE_THROUGH_READONLY`（只读 arena 指针禁写） | ❌ `E0211`（arena 块统一释放，单对象无独立所有权） | ❌ `E0324` | `T` 平凡时按值复制；`T` 非平凡 `SharedValue` 保留计数；`UniqueMove` 不得入 arena（`F1` 已禁） | ✅ 只读同 `e.f` |
| **`arena(mut, 'a) T`**（品牌存活非空，或 `rcheck` 已证 `arena(mut) T`；`S2.3`；仅平凡非视图 `T`） | ✅ 按值或只读借出；若被调从平凡 arena 槽派生视图则按 `next/04` §4.3 / `core/03` §3.7 拦截（`E0325` / `E0215`） | ✅ 调用期持有 `KR` 计数以防重入 `reset`（对齐 `next/04` §4.2 `foo(mut p.f)` 规则）；`arena(mut)` 本身为写能力，不要求 `var p` | ❌ `E0211` | ✅ 原位写槽（无需持跨调用 `KR`；须品牌 `'a` 存活或处于 `rcheck` 块内） | ✅ `T` 必为 `TrivialCopy`，按位复制 | ✅ 读写同 `e.f` |
| **未证存活 `arena T` / `arena(mut) T`**（`S2.3`） | ❌ `E0329_ARENA_ACCESS_UNPROVEN`（提示用 `p.get()?` / `p.get_mut()?` 或 `rcheck`） | ❌ `E0329` | ❌ `E0329` | ❌ `E0329` | ❌ `E0329` | ❌ `E0329` |
| **`raw T` / `raw(mut) T`**（`S4.1`，`T` 为 C 布局 `TrivialCopy`） | ✅ 须处于 `mask [Unsafe]` 内（否则 `E0204`）；调用期由程序员承担指针有效性契约；禁从 `raw` 形参派生逃逸视图 | ✅ 仅 `raw(mut) T` 且在 `mask [Unsafe]` 内允许（只读 `raw T` 报 `E0106`；无 `mask [Unsafe]` 报 `E0204`） | ❌ `E0211`（外部裸内存无 Jenny 所有权，只读拷贝直接写 `*p` 即可） | ✅ 仅 `raw(mut) T` 且在 `mask [Unsafe]` 内允许原位写 `*p = rhs` | ✅ 在 `mask [Unsafe]` 内按位读取 `T`（否则 `E0204`） | ✅ 在 `mask [Unsafe]` 内读写字段 `(*p).f` |
| **禁止直接 `*` 的类型**<br>未窄化 `T?`、`handle T` / `handle(own) T`、`shared(mode) T`、`*weak*`、视图 `[]T`/`str`、值类型/`Vec`/`String`/`dyn`/`fn` | ❌ 非法解引用诊断（见 §4：未窄化 `T?` 提示先窄化；`handle` 提示写 `*(h.get()?)`；`shared` 提示写 `.lock(...)`） | ❌ 同左 | ❌ 同左 | ❌ 同左 | ❌ 同左 | ❌ 同左 |

> [!NOTE]
> **关于 [`next/04_arena.md`](../next/04_arena.md) §4.1 中代数 `arena T` 的 `.get()?` 返回值衔接：** `next/04` §4.1 已规定代数指针 `p: arena T` 的 `p.get()?` 在代号核验通过后直接产出受限借用（或与 `handle.get()?` 同构的 `borrow T` 卫兵）。无论 `S2.3` 将 `p.get()?` 定型为 `borrow T` 卫兵还是局部借用绑定，`*` 在 `arena('a) T`（品牌零开销路径）与 `*(p.get()?)`（卫兵路径）上完全闭合。

### 3.3 三项关键语义细则

#### 3.3.1 绑定写权限继承规则（与 `S-3` 收口统一）

写权限是否取决于外层绑定本身的 `val` / `var` / `mut`，严格按该存储域属于**独占值/卫兵路径**还是**共享/外部可变指针能力路径**二分（与 [`core/02`](../core/02_ownership_and_borrowing.md) §3.1 第 9 条及 [`next/05`](../next/05_handle_and_runtime_borrow.md) §4.1 完全同口径）：

1. **所有权独占壳与借用卫兵（`heap T`、`borrow(mut) T`）：写权限沿绑定链透传，要求根绑定具写权限**
   - 局部 `var p`、`mut` 形参、`own` 形参（在其体内按可变拥有绑定处理，或赋入 `var`）、以及表达式内联求值的 `PlaceCall` 临时可变卫兵 `*(h.get_mut()?)`：**具有写权限**，允许 `*p = rhs`、`p.f = rhs`、`bar(mut *p)`、`mut_f(mut p.f)`、`p.mut_method()`。
   - 局部 `val p` 与默认只读形参 `p: heap T` / `g: borrow(mut) T`：**只读**，上述五种写操作**一律报 `E0106_READONLY_PARAM_MUTATION`**。
   - 这同时彻底消除了现状 `S-3` 中“`p: heap Node` 只读形参不能写 `p.x = 1`，却能调 `p.set_x(1)`”的自相矛盾。
2. **共享内部可变域与显式可变裸指针能力（`gc T`、`arena(mut, 'a) T`、`raw(mut) T`）：写权限由类型构造器自身承载**
   - `gc T` 的可变性由运行时 `KB` 借用账本裁决（`core/02` §3.1 第 9 条明文将 `gc` 列为内部可变载体），`arena(mut, 'a) T` 与 `raw(mut) T` 已在类型构造器上显式携带 `mut` 写能力（只读版本分别是 `arena('a) T` 与 `raw T`）；因此 `val g: gc Node`、`val p: arena(mut, 'a) i64`、`val r: raw(mut) i64` 均允许 `*g = rhs` / `bar(mut *g)`，而 `arena('a) T` 与 `raw T` 即使绑定为 `var` 也禁止写点位（分别报 `E0324` 与 `E0106`）。

#### 3.3.2 `own *p` 消费式拆盒（Consumptive Unbox）的精确定义

当且仅当操作数 `e` 的类型为非空 **`heap T`** 时，`own *e` 执行消费式拆盒（与 [`core/02`](../core/02_ownership_and_borrowing.md) §2.5 第 3–4 条 `heap T` 上调用 `fn into_inner(own self) -> T` 的语义严格同构）：

1. **前提校验：**
   - **拥有权校验：** 根绑定必须拥有该盒子（`b.owned == true`）；若 `p: heap T` 是只读形参或 `mut` 形参，`own *p` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**（不能拆走借来的盒子）。
   - **存活与冻结校验：** 根绑定未处于 `Moved`（否则 `E0201`），且 `p` 及其任何前缀/子路径未被存活视图或借用绑定冻结（否则 `E0202`）。
   - **结构性活位置保护（自动继承 `core/02` §3.3）：**
     - 若 `e` 是直接局部拥有绑定 `*p`（路径无字段/下标下钻）：拆盒消费的是整只 `p` 绑定，合法，`σ(p) := Moved`；
     - 若 `e` 经过字段或下标投影（如 `own *s.box_field` 或 `own *arr[i]`）：被消费的盒子本身是宿主 `s` / `arr` 的 `UniqueMove` 结构性活位置！除非处于 `s` 所属类型的 `fn drop(own self)` 钩子内拆解 `self.box_field`，否则一律按现行规则报 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**（若外层经 `gc` 共享宿主则报 **`E0208_MOVE_OUT_OF_SHARED_GC`**）。这样宿主 `s` 绝不会留下悬空的空盒指针！
2. **动态执行序列（异常安全）：**
   1. 从盒槽取出内层值 `v: T`；
   2. 立即回收 `heap` 外壳本身（`jrt` 中释放盒子壳标记 box freed，但不运行 `v` 的析构函数——因为 `v` 的所有权已迁出！）；
   3. 将原栈槽 `p` 清零/置 `null`（满足 `next/03` §5.1 Shadow Frame 移动点清零不变量），静态状态置 `σ(p) := Moved`；
   4. 将 `v` 交付给目标消费位（`sink(own *p)` 的被调形参、`val x = own *p` 的新绑定或 `return own *p` 的返回值）。
3. **可空盒 `heap? T` 的拆盒正道：**
   - 窄化分支 `if p != null { ... }` 内 `p` 处于窄化冻结期，不能直接消费；需要消费拆盒时，使用现行消费式模式匹配先拆掉 `?`，再拆 `heap`：
     ```jenny
     if (own p) is some(own q) {
         sink_node(own *q)   // q: heap Node（拥有绑定）→ 拆盒迁出 Node
     }
     ```

#### 3.3.3 `*e = rhs` 原位整值覆写的三步求值序

对 `*e = rhs`（其中 `e` 为可写的 `heap T`、`borrow(mut) T`、`gc T`、`arena(mut, 'a) T` 或 `raw(mut) T`），严格执行 [`core/02`](../core/02_ownership_and_borrowing.md) §3.1.7 三步协议：

1. **步骤 ①（先算右值）：** 完整求值 `rhs` 得到新值 `v_new: T`；若 `rhs` 同时读取了 `e`（如 `*p = Node { x: p.x + 1, ... }`），读取发生在任何析构与写入之前；若 `rhs` 抛错/中止，目标点位 `*e` 保持原值与完整有效状态（强异常安全）。
2. **步骤 ①′（左值定位与动态卫兵）：** 定位 `e` 指向的存储槽（若 `e` 含内联 `PlaceCall` 如 `*(h.get_mut()?) = rhs`，按 §3.1.7 ①′ 求值卫兵并保活至步骤 ③ 之后；若 `e` 为 `gc T`，获取语句级 `KA`+`KB` 写锁）。
3. **步骤 ②（析构旧点位内容，不释放外壳）：** 对槽内旧值 `v_old: T` 执行就地 `drop(v_old)`（释放 `v_old` 内部持有的 `String`/`Vec`/子 `heap` 等资源，但**保留 `heap` 盒子外壳 / 池槽 / `gc` 对象头本身**；`arena(mut)` 与 `raw(mut)` 的 `T` 为 `TrivialCopy` 无析构）。
4. **步骤 ③（写入新值）：** 将 `v_new` 写入同一槽位（盒地址不变；若 `T` 含视图字段且目标为局部 `heap` / `borrow(mut)`，照常触发 `absorbAssign` 校验视图来源合法性 `E0207`/`E0203`）。

复合赋值 `*e += rhs` 等价于先读 `*e` 与 `rhs` 计算新标量值，再原位写回同一槽（仅标量支持算术复合赋值，无析构交错问题）。

### 3.4 `Origin`、`FlowImpl`、`dyn` 擦除与 `drop` 边界

1. **`Place(e)` 与 `PlaceRoot(*e)`（[`core/02`](../core/02_ownership_and_borrowing.md) §3.5、[`core/03`](../core/03_views_and_origin.md) §2）：**
   - 当 `e` 为 `heap T` 或 `borrow T` / `borrow(mut) T`：**`*e` 是一条所有权边（ownership edge）**。
     - 若 `e` 锚在具名绑定 `b`（如 `*p`、`*g`、`*s.box_f`），则 `PlaceRoot(*e) = PlaceRoot(e) = b`（即局部绑定得 `local:b`，外层形参得 `place:b`）。
     - 例：`fn head_str(n: Node) -> str { return n.s.as_str() }` 的 `FlowImpl` 为 `ret = {Place(n)}`。调用 `val sv = head_str(*p)`（`p` 为局部 `heap Node`）时，`Place(n)` 映射为 `local:p`：`sv` 存活期间冻结 `p`（禁 `*p = ...`、禁 `own p`、禁 `own *p`、禁 `mut *p`），且 `sv` 不能从当前函数返回（`E0207`）！若 `p` 是调用方传入的形参 `p: heap Node`，`Place(n)` 映射为 `place:p`，`sv` 可合法作为当前函数返回值继续向上传递！
     - 若 `e` 是内联临时卫兵 `*(h.get()?)`，`PlaceRoot(*e) = Temp`：同一语句内 `read_str(head_str(*(h.get()?)))` ✅ 合法，但 `val sv = head_str(*(h.get()?))` ❌ 报 `E0207`（临时卫兵在分号处释放锁，借出的视图绝不能越过本语句）！
   - 当 `e` 为 `gc T` 或 `arena('a) T`：**`*e` 是一条共享边（shared edge）**（`core/03` §2、`core/03` §3.7）：
     - 调用 `foo(*g)`（`g: gc Node`）时，若 `foo` 的 `FlowImpl` 含 `Place(param)` 逃逸边（向返回值或 `mut` 去向流出从 `param` 派生的视图），调用点直接报 **`E0215`**（与 `g.method()` 在 `gc` 接收者上禁止 `Place(self)` 逃逸完全一致），因为 `KB` 借用卫兵在 `foo(*g)` 返回瞬间即注销，任何逃逸出的裸视图都会脱离 `KB` 保护！
     - 调用 `foo(*a_ptr)`（`a_ptr: arena('a) Node`）时，派生视图携带该 arena 品牌约束，不得逃出品牌存活作用域（`E0328`），也不得从平凡 `arena(mut)` 槽取视图（`E0325`）。
2. **`dyn Trait` / `mut dyn Trait` 隐式擦除配合：**
   - 函数形参为 `d: dyn Draw` 或 `d: mut dyn Draw` 时，写 `render(*p)` / `render_mut(mut *p)`（或 `render(*p)` 目标位擦除）：`*p` 提供类型为 `Node` 的左值位置，按 [`P-25`](./view_conversion_and_dyn_origin_proposal.md) 现行栈 `dyn` 擦除规则生成胖指针，其 `Origin` 取 `PlaceRoot(*p)`（`mut dyn` 同样检查 `placeMutable(*p)` 与 `checkFrozen(*p)`，并在 `mut dyn` 存活期独占锁定 `p`）。
3. **同调用同根借用冲突预约（`callReserve`）：**
   - `both(mut *p, *p)`、`both(mut *p, p.x)`、`p.mut_m(*p)` 均归结到同一根绑定 `p`，由现行 `callReserve` 静态检出 `E0106`（包括 `gc T` 与 `arena(mut, 'a) T` 上的明显词法同根别名，对齐 `core/05` §7 第 8 行）。

### 3.5 L0 根公理（$\Omega_1 \sim \Omega_4$）与工作公理纸面推演

| 公理 | 推演结论 |
| :--- | :--- |
| **$\Omega_1$（释放后零访问 No-UAF）** | 1) `heap T`：`foo(*p)` / `val sv = view_of(*p)` 将 `local:p` 记入 `Origin(sv)`，在 `sv` 死前禁止 `drop p`、`own p`、`own *p`、`*p = rhs`、`bar(mut *p)`（连同修复 `S-2` 后禁止 `p.mut_m()`），杜绝视图悬垂；`own *p` 立即将 `p` 置 `Moved` 并清零栈槽，后续访问报 `E0201`。<br>2) `borrow` / `borrow(mut)`：`PlaceRoot(*g) = local:g`（内联 `*(h.get()?)` 为 `Temp`），视图生命严格短于卫兵 `g`，卫兵死前池槽世代与锁保持有效。<br>3) `gc T`：调用期 `KA` 钉住根引用防回收，`KB` 阻止写操作释放内部缓冲，`E0215` 禁止视图越过调用点逃逸。<br>4) `arena('a) T`：品牌 `'a` 与调用期 `KR` 保证块不提前 `reset`/销毁，`E0328` 禁止视图逃逸。 |
| **$\Omega_2$（独占可变无别名 No-Mutable-Aliasing）** | 1) 同调用同根 `f(mut *p, *p)` / `f(mut *p, p.inner)` 经 `callReserve` 静态报 `E0106`。<br>2) 不同卫兵绑定若指向同一 `Pool` 槽，`h.get_mut()` 在运行期已由借用计数器保证唯一活跃可变卫兵；同一卫兵 `var g` 上的 `f(mut *g, *g)` 由静态 `callReserve` 拦截。<br>3) 不同 `gc T` 引用动态指向同一对象时 `f(mut *g1, *g2)` 在进入调用前依次向两个接收槽做 `KB` 登记，第二个登记即刻触发确定性 `RUNTIME_BORROW_VIOLATION` 故障，绝不进入函数体产生未定义别名。 |
| **$\Omega_3$（确定性单一析构 Single-Drop）** | 1) `own *p` 迁出内层 `v: T` 时**只释放外层 `heap` 空壳、不跑 `v` 的 `drop`**，随后 `p` 标 `Moved`（作用域尾不再析构 `p`），`v` 由新拥有者唯一析构一次。<br>2) `*p = rhs` 先求 `rhs`，成功后再 `drop(v_old)` 一次并覆写 `v_new`，若 `rhs` 抛错则 `v_old` 仍在盒内由栈展开唯一析构一次——无双释、无泄漏。 |
| **$\Omega_4$（Unsafe 边界显式隔离）** | 唯一不受编译器证明保护的 `*r`（`r: raw T` / `raw(mut) T`）强制要求处于 `mask [Unsafe]` 块内，否则静态报 `E0204_UNSAFE_OUTSIDE_MASK`；安全子集零豁免。 |

---

## 4. 诊断设计与 `E0216` 文案闭环

### 4.1 更新 `E0216_IMPLICIT_HEAP_DEREF` 文案（兑现显式 `*` 指引）

| 字段 | 现行 [`next/08`](../next/08_diagnostics_registry.md) 第 71 行 | 修订后 |
| :--- | :--- | :--- |
| **诊断码** | `E0216_IMPLICIT_HEAP_DEREF` | `E0216_IMPLICIT_HEAP_DEREF`（不变） |
| **触发条件** | `heap T` 实参隐式传给非堆形参 `T`（补齐 `S-1` 后含 `own` 实参、`val x: T = own p`、`return p` 等所有 `heap T → T` 隐式位置） | 同左 |
| **`fix_recipe`** | `"禁止隐式拆盒；改被调签名为 heap T 或直接传盒子"` | `"禁止隐式脱壳；按借用/移交意图显式写 *p、mut *p 或 own *p，或将被调签名改为 heap T"` |

### 4.2 非法 `*expr` 操作数的诊断策略（对应 §10 Q4）

当 `*e` 作用在不可直接解引用的类型上时，分两类精准分流：

1. **已有专属域诊断码的场景直接复用专码（零新码）：**
   - 未证存活的代数 `arena T` / `arena(mut) T` 上写 `*p` → 报现行 **`E0329_ARENA_ACCESS_UNPROVEN`**（修复建议：先写 `rcheck(arena) { ... }` 或用 `p.get()?`）；
   - 只读 `arena('a) T` 上写 `mut *p` 或 `*p = rhs` → 报现行 **`E0324_ARENA_WRITE_THROUGH_READONLY`**；
   - `raw T` / `raw(mut) T` 在 `mask [Unsafe]` 外写 `*r` → 报现行 **`E0204_UNSAFE_OUTSIDE_MASK`**；
   - `gc T` 上写 `own *g` → 报现行 **`E0208_MOVE_OUT_OF_SHARED_GC`**；
   - 非拥有壳（`borrow`、`arena`、`raw`、只读/`mut` `heap` 形参）上写 `own *e` → 报现行 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**。
2. **类型本身不支持前缀 `*`（未窄化 `T?`、`handle T`、`shared(mode) T`、弱引用、普通值/切片/标量）：**
   - **选项 Q4-A（推荐，最小诊断表面）：复用 `E0345_TYPE_MISMATCH`**，按操作数种类给出定制中文消息与一行可操作修复提示：
     - 未窄化 `heap? T` / `gc? T` / `arena('a)? T`：`"可空类型 heap? Node 不能直接解引用；请先用 guard p != null else ... 或 if p is some(q) 窄化后再写 *p"`；
     - `handle T` / `handle(own) T`：`"句柄 handle Node 不直接指向内存槽，不能直接写 *h；请先借出卫兵写 *(h.get()?) 或 *(h.get_mut()?)"`；
     - `shared(mode) T`：`"并发共享容器 shared(...) T 不能直接解引用；请通过 s.lock(fn(x) { ... }) 在锁作用域内访问"`；
     - 弱引用 `gc(weak) T` / `shared(mode, weak) T`：`"弱引用不能直接解引用；请先调 .upgrade() 并判空"`；
     - 其他非指针类型（如 `i64`、`Node`、`[]T`、`Vec<T>`）：`"类型 <T> 不是可解引用的指针或借用卫兵，不能使用前缀 '*'"`。
   - **选项 Q4-B（备选）：新增专码 `E0352_INVALID_DEREF_TARGET`**（当前 `develop` 最大 `E03xx` 为 `E0351_OPT_CHAIN_METHOD_CALL`）。优点是语料按专码独立归档；缺点是增加一个 `E03xx` 码位。详见 §10 Q4。

---

## 5. 正反例对账表（现状全部经 `develop` @ `d6218bae` 实测）

公共前置声明（表中各行共享）：

```jenny
pub struct Inner { pub v: i64 }
pub struct Node  { pub x: i64, pub s: String, pub inner: Inner } // SharedValue
pub struct UNode { pub v: Vec<i64> }                              // UniqueMove
impl Node {
    pub fn get_x(self) -> i64 { return self.x }
    pub fn set_x(mut self, v: i64) { self.x = v }
    pub fn view_s(self) -> str { return self.s.as_str() }
    pub fn reset_s(mut self) { self.s = String.from_str("reallocated") }
}
pub fn read_node(n: Node) -> i64     { return n.x }
pub fn mut_node(mut n: Node)         { n.x += 1 }
pub fn sink_node(own n: Node) -> i64 { return n.x }
pub fn head_str(n: Node) -> str      { return n.s.as_str() }
pub fn take_u(u: UNode) -> i64       { return u.v.len() }
pub fn sink_u(own u: UNode) -> i64   { return u.v.len() }
```

| # | 代码片段 | 现状实测（`develop` `d6218bae` 检查器 / `jrt`） | 落地后目标（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| **P1** | `val p: heap Node = new heap ...`<br>`read_node(*p)` | ❌ `E0105`（`期望表达式，得到 '*'`） | ✅ 0 诊断；`jrt` 只读传参返回 `p.x`（零分配零拷贝） |
| **P2** | `var p: heap Node = new heap ...`<br>`mut_node(mut *p)` | ❌ `E0105` | ✅ 0 诊断；`jrt` 原位将盒内 `p.x` 加 1 |
| **P3** | `val p: heap UNode = new heap ...`<br>`sink_u(own *p)` | ❌ `E0105` | ✅ 0 诊断；`jrt` 迁出 `UNode`、立即释放 `heap` 空壳、`p` 置 `Moved` |
| **P4** | `val p: heap UNode = new heap ...`<br>`val u: UNode = own *p` | ❌ `E0105` | ✅ 0 诊断；`u` 获 `UNode` 所有权，`p` 置 `Moved` |
| **P5** | `var p: heap Node = new heap ...`<br>`*p = Node { x: 9, ... }` | ❌ `E0105` | ✅ 0 诊断；`jrt` 先求右值、析构旧 `Node` 字段、原位写入现有盒（盒地址不变） |
| **P6** | `val p: heap? Node = ...`<br>`if p != null { return read_node(*p) }` | ❌ `E0105`（不写 `*` 则报 `E0216`） | ✅ 0 诊断；窄化分支内 `*p` 合法只读借出 |
| **P7** | `if (own p_opt) is some(own q) { return sink_node(own *q) }` | ❌ `E0105`（`is some(own q)` 现状 ✅，缺 `own *q`） | ✅ 0 诊断；先拆 `?` 再拆 `heap` 迁出 `Node` |
| **P8** | `fn f(p: heap Node) -> str { return head_str(*p) }` | ❌ `E0105` | ✅ 0 诊断；`Place(n) ↦ place:p ∈ Legal(ret)`，视图合法随形参返回 |
| **P9** | `val g: borrow Node = h.get()?`<br>`read_node(*g)` / `read_node(*(h.get()?))` | ❌ `E0105`（写 `read_node(g)` 报 `E0345`） | ✅ 0 诊断；`jrt` 卫兵有效期内只读传参 |
| **P10** | `var g: borrow(mut) Node = h.get_mut()?`<br>`mut_node(mut *g)`；`*g = Node { ... }` | ❌ `E0105` | ✅ 0 诊断；`jrt` 原位改写/覆写池槽内 `Node` |
| **P11** | `*(h.get_mut()?) = Node { ... }` | ❌ `E0105` | ✅ 0 诊断；内联临时可变卫兵活过整条三步覆写语句后释放锁 |
| **P12** | `val g: gc Node = new gc ...`<br>`read_node(*g)`；`mut_node(mut *g)`；`*g = Node { ... }` | ❌ `E0105`（写 `read_node(g)` 在 `--allow-vnext` 下因 `DEFERRED_CTORS` 暂豁免） | ✅（`S2.4`）0 诊断；调用期自动包裹 `KA` + `KB` 读/写卫兵 |
| **P13** | `fn f(a: BumpArena<'a>, p: arena('a) Node) -> i64 { return read_node(*p) }` | ❌ `E0105` | ✅（`S2.3`）0 诊断；调用期持 `KR` 读计数 |
| **P14** | `fn f(a: BumpArena<'a>, p: arena(mut, 'a) Inner) { mut_inner(mut *p); *p = Inner { v: 3 } }` | ❌ `E0105` | ✅（`S2.3`）0 诊断；`mut *p` 持 `KR`，`*p = ...` 原位写槽 |
| **P15** | `mask [Unsafe] { val v = *r; *r_mut = Inner { v: 1 } }`（`r: raw Inner`, `r_mut: raw(mut) Inner`） | ❌ `E0105` | ✅（`S4.1`）0 诊断 |
| **P16** | `val p: heap Inner = new heap Inner { v: 7 }`<br>`val c: Inner = *p`（`TrivialCopy` 右值读取） | ❌ `E0105` | ✅ 0 诊断；`c` 按位复制 `Inner`，`p` 保持存活可用 |
| **N1** | `val p: heap Node = ...`<br>`read_node(p)`（漏写 `*`） | ❌ `E0216`（修复建议未写 `*p`） | ❌ `E0216`（修复建议明确提示写 `*p` / `mut *p` / `own *p`） |
| **N2** | `val p: heap UNode = ...`<br>`val c: UNode = *p`（`UniqueMove` 不写 `own`） | ❌ `E0105`（对比子字段 `val c = box_u.u` 现状报 `E0211`） | ❌ `E0211`（不能隐式复制 `*p`，`UniqueMove` 须写 `own *p`） |
| **N3** | `val p: heap UNode = ...`<br>`val u = own *p; take_u(*p)`（拆盒后再用） | ❌ `E0105` | ❌ `E0201_USE_AFTER_MOVE`（`p` 已在 `own *p` 处移交） |
| **N4** | `val p: heap Node = new heap ...`（`val` 绑定）<br>`mut_node(mut *p)` 或 `*p = ...` | ❌ `E0105`（对比 `p.x = 1` / `mut_inner(mut p.inner)` 现状报 `E0106`） | ❌ `E0106_READONLY_PARAM_MUTATION` |
| **N5** | `fn f(p: heap Node) { p.set_x(1); mut_node(mut *p) }`（只读形参） | ⚠️ **缺陷 `S-3`：`p.set_x(1)` 现状 0 诊断漏过**；`mut *p` 报 `E0105` | ❌ 两处均报 `E0106`（彻底收口 `S-3`） |
| **N6** | `var p: heap Node = ...; val sv = head_str(*p); *p = ...; sv.len()` | ❌ `E0105` | ❌ `E0202_VIEW_INVALIDATION`（`p` 被存活视图 `sv` 冻结，禁覆写/禁 `mut *p`/禁 `own *p`/禁 `p.reset_s()`） |
| **N7** | `var p: heap Node = ...; val sv = p.view_s(); p.reset_s(); sv.len()` | ⚠️ **缺陷 `S-2`：现状 `check` 0 诊断，`jrt` 炸 `[UAF]`！** | ❌ `E0202_VIEW_INVALIDATION`（修复 `S-2`） |
| **N8** | `val p: heap Node = ...; val k: i64 = own p` / `val x: Node = own p` | ⚠️ **缺陷 `S-1`：现状 `check` 0 诊断，`jrt` 炸 `illtyped`！** | ❌ 前者报 `E0345`（`heap Node` 不能进入 `i64`），后者报 `E0216`（提示写 `own *p`） |
| **N9** | `fn bad() -> str { val p = new heap ...; return head_str(*p) }` | ❌ `E0105` | ❌ `E0207_BORROW_RETURN_WITHOUT_SOURCE`（视图源为局部盒 `local:p`） |
| **N10** | `val sv: str = head_str(*(h.get()?))`（临时卫兵派生视图存入局部绑定） | ❌ `E0105` | ❌ `E0207`（临时卫兵在分号处销毁，`Temp` 源禁入绑定） |
| **N11** | `fn bad(h: handle Node) -> str { val g = h.get()?; return head_str(*g) }` | ❌ `E0105` | ❌ `E0207`（视图锚在局部卫兵 `local:g`，卫兵在返回前释放） |
| **N12** | `val g: borrow Node = ...; mut_node(mut *g)` / `own *g` | ❌ `E0105` | ❌ `mut *g` 报 `E0106`；`own *g` 报 `E0211` |
| **N13** | `fn f(g: borrow(mut) Node) { mut_node(mut *g) }`（卫兵形参未标 `mut`） | ❌ `E0105`（对比 `mut_inner(mut g.inner)` 现状报 `E0106`） | ❌ `E0106`（须写 `fn f(mut g: borrow(mut) Node)` 或局部 `var g`） |
| **N14** | `struct S { b: heap UNode }; fn f(own s: S) { val u = own *s.b }` | ❌ `E0105`（对比 `val x = own s.b` 现状报 `E0214`） | ❌ `E0214`（结构性子位置盒子不能单独拆空，除非在 `S.drop` 内拆 `self.b`） |
| **N15** | `val g: gc Node = ...; val x = own *g`；`val sv = head_str(*g)` | ❌ `E0105` | ❌（`S2.4`）前者报 `E0208`；后者因 `head_str` 含 `Place(n)` 逃逸边在调用点报 `E0215` |
| **N16** | `fn f(p: arena Node) { read_node(*p) }`（未证存活代数指针） | ❌ `E0105` | ❌（`S2.3`）`E0329_ARENA_ACCESS_UNPROVEN` |
| **N17** | `fn f(r: raw Inner) -> i64 { return (*r).v }`（无 `mask [Unsafe]`） | ❌ `E0105` | ❌（`S4.1`）`E0204_UNSAFE_OUTSIDE_MASK` |
| **N18** | `p: heap? Node`（未窄化）写 `read_node(*p)`；`h: handle Node` 写 `read_node(*h)`；`s: shared(mutex) Node` 写 `read_node(*s)` | ❌ `E0105` | ❌ `E0345`（或 `E0352`，见 §10 Q4），附定制修复提示 |
| **N19** | `drop *p` | ❌ `E0105` | ❌ `E0105`（维持 `DropStmt` 只收局部绑定 `drop p`） |

---

## 6. 落地触点清单（拍板后执行路径）

按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2～5 步，用户拍板后按单一真值源顺序同步：

1. **规范真值源（同批切换）：**
   - [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)：§1.5 优先级第 2 级补前缀 `*` 及 `*p.f` vs `(*p).f` 说明；附录 A 更新 `UnaryExpr` 与 `LValue` 产生式。
   - [`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)：更新 `E0216` 的 `fix_recipe`（若 §10 Q4 选 B 则登记 `E0352_INVALID_DEREF_TARGET`）。
   - [`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md)：§2.3 补 `*p` / `mut *p` / `own *p` 正道示例；§2.5 与 §3.3 补 `own *p` 拆盒消费规则与结构性位置边界；§3.1.7 补 `*e = rhs` 原位覆写；§3.5 位置构成表补 `*e` 行。
   - [`core/03_views_and_origin.md`](../core/03_views_and_origin.md)：§2 与 §3.7 明确 `*e` 在所有权壳（`heap` / `borrow`）上透传 `PlaceRoot(e)`、在共享壳（`gc` / `arena`）上走共享边门禁（`E0215` / `E0328` / `E0325`）。
   - [`core/05_storage_classes.md`](../core/05_storage_classes.md)、[`next/03`](../next/03_gc_and_managed_heap.md) §8.6、[`next/04`](../next/04_arena.md) §4.1–§4.2、[`next/05`](../next/05_handle_and_runtime_borrow.md) §4.1、[`next/06`](../next/06_domain_boundary.md) §B.2、[`surface/01`](../surface/01_syntax_control_flow.md)：同步示例与速查表。
   - 提案与台账：更新 [`proposal/README.md`](./README.md) 索引，在 [`MEMORY.md`](../../../../MEMORY.md) §2 裁定提要追加拍板条目。
2. **生成物同步（`*-sync`，严禁手改生成物）：**
   - 运行 `node compiler/src/jenny.ts grammar-sync` 同步三件套（`compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts`）；
   - 运行 `node compiler/src/jenny.ts diag-sync` 同步 `compiler/src/diagnostics/registry.gen.ts`。
3. **编译器前端与 Core IR：**
   - `compiler/src/frontend/surface_ast.ts`：`UnaryExpr` 操作符加入 `"*"`；`LValue` 支持前缀解引用与括号分组 `(*p).f`（同步更新 `syntax/expr_core/index.ts` 与 `syntax/core_stmt/index.ts` 注册表覆盖声明）。
   - `compiler/src/frontend/rd_parser.ts`：`parseUnaryExpr` 支持星号前缀；`exprToLValue`（第 420–456 行）支持剥离一元 `"*"` 与括号分组，同时保持 `DropStmt` 不接受 `*`。
   - `compiler/src/frontend/ast_printer.ts`：补一元 `*` 与解引用左值的打印及括号优先级还原（保 `E6` 往返幂等门禁）。
   - `compiler/src/core/ast.ts`、`lower.ts`、`verify/ty_coverage.ts`：新增或扩展解引用表达式与左值降级节点并纳入类型覆盖门禁（`E36`）。
4. **类型检查、效果推导与所有权检查：**
   - `compiler/src/verify/decl_check.ts`：
     - 修复 **`S-1`**（`compatCo` 第 5782–5789 行：仅当 `want` 与 `heap T` 的内层 `T` 自身兼容时才交由 `ownership_checker` 报精准 `E0216`，否则直接报 `E0345_TYPE_MISMATCH`）；
     - 实现一元 `*e` 与解引用左值的类型推导、窄化状态识别（非空 `heap? T` / `gc? T` / `arena('a)? T`）及非法解引用目标诊断。
   - `compiler/src/verify/effect_inferencer.ts`：`S4.1` 放开 `raw T` 解引用时将其计入可消解的 `Unsafe` 效果（`E0204`）。
   - `compiler/src/verify/borrow_cfg/ir.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`：
     - 修复 **`S-2`** 与 **`S-3`**（`checkReceiver` 第 2540–2544 行去掉 `receiverIsStar` 对 `placeMutable`、`reserveConflict`、`checkFrozen` 的跳过；`implicitStorageDeref` 扩展覆盖 `own` 实参、绑定初始化与 `return` 位以闭合 `S-1`）；
     - 在 `BcExpr` / `BcStmt` 降级及 `rootPath`、`placeRoots`、`placeMutable`、`guardAccess`、`ownPlace`、`copyPlace`、`checkAssign`、`absorbAssign`、`originOf` 中贯通 `deref` 节点。
5. **后端代码生成与 `jrt`：**
   - `compiler/src/backend/js/gen.ts` & `compiler/runtime/jrt.ts`：
     - `heap T`：`*p` 读写解包盒槽，`*p = rhs` 原位替换盒槽内值并对旧值调析构，`own *p` 取出盒槽值后释放盒壳并将原绑定置 `null`；
     - `borrow T` / `borrow(mut) T`：通过卫兵验证活跃借用后读写目标池槽，卫兵生命周期覆盖整条表达式/赋值语句。
     - `gc` / `arena` / `raw`：随 `S2.3`、`S2.4`、`S4.1` 各自运行时落地接入 `KA`+`KB`、`KR` 与线性内存读写。
6. **形式化模型（`formal/` 分支同步评估）：**
   - `formal/JennyCore/HandleBorrow.lean`（`F2`）与 `ArenaBrand.lean`（`F3`）的表达式/命令语法补顶层解引用读写探针，验证不破坏已证的 43 条公开定理。
7. **语料与覆盖矩阵：**
   - 更新 `compiler/tests/spec_corpus/E0216/`（补 `*p` / `mut *p` / `own *p` 正例与 `own p → T` 负例）；新增 `S-1`～`S-3` 回归用例与 `*expr` 正反例语料；更新 `docs/tests/spec_coverage_matrix.md`。

---

## 7. 实施拆分建议

按路线图当前阶段（`develop` 正处于 **`S2.2` `handle` + `borrow` 实现期**），建议分两步干净推进，不阻塞后续切片，也不为尚未实现的内存域写空头分支：

1. **前置/同批安全收口切片（`S2.2-deref` 或先发 `fix` + `feat` 两提交）：**
   - **提交 1（`fix`）：** 先行修复现行 `heap T` 健全性缺陷 **`S-1`、`S-2`、`S-3`**，补齐 `E0216` / `E0202` / `E0106` 回归测试与撤回变异验证。
   - **提交 2（`feat`，核心落地）：** 完整落地 `*expr` 文法（`UnaryExpr` + `LValue` + `ast_printer`）及**所有已开放域（`heap T`、`heap? T` 窄化、`borrow T`、`borrow(mut) T`、`handle` 拒入指引、未窄化 `T?` 拒入指引）**的类型检查、所有权检查、`gen.ts`/`jrt` 运行时与语料。这直接让正在推进的 `S2.2` `Pool<T>` / `handle T` 拥有完整的 `foo(*g)`、`bar(mut *g)`、`*g = v`、`*(h.get_mut()?) = v` 表达能力！
2. **随各内存域切片自然解锁（零返工扩展）：**
   - **`S2.3`（`BumpArena<'a>` 与代数 `arena`）：** 放开 `arena('a) T` / `arena(mut, 'a) T` 与未证 `arena T`（`E0329`）上的 `*expr` 分支及 `KR` 计数；
   - **`S2.4`（`gc T` 托管堆）：** 放开 `gc T` 上的 `*expr` 分支，接入 `KA`+`KB` 卫兵与 `E0208` / `E0215` 门禁；
   - **`S4.1`（`raw T` 与 C ABI）：** 放开 `mask [Unsafe]` 下 `raw T` / `raw(mut) T` 的 `*expr` 读写。

---

## 8. 回测反查（对照 `regression_catalog.md` §2）

| 命中的变更反查行（[`regression_catalog.md`](../tests/regression_catalog.md) §2） | 受影响公理 | 必跑回归集与门禁 |
| :--- | :--- | :--- |
| **文法、`Token`、运算符优先级、AST 节点（`UnaryExpr`、`LValue`）** | `A13` | `E1`（词法文法）、`E6`（AST 打印往返幂等）、`grammar-sync --check` |
| **`heap` 拆盒与隐式解引用门禁（`E0216`、`own *p`、`*p = rhs`）** | `A1`、`A2`、`A3`、`A14` | `E2`、`E4`、`E15`、`E23`、`E30`（运行期确定性单一析构与零泄漏） |
| **可变性透传与冻结保护（`placeMutable`、`checkFrozen`、`S-2`/`S-3`）** | `A4`、`A5`、`A15` | `E4`、`E5`、`E8`、`E16`、`E30` |
| **视图来源演算与跨调用逃逸（`Origin(*e)`、`PlaceRoot`、`FlowImpl`）** | `A5`、`A6`、`A14` | `E5`、`E8`、`E19`、`E31` |
| **`handle` / `borrow` 卫兵跨函数借用与原位写槽（`S2.2`）** | `A4`、`A5`、`A8`、`A16` | `E9`、`E30`、`formal` `F2`（`HandleBorrow.lean`） |
| **`arena` / `gc` / `raw` 后续分阶段放开（`S2.3` / `S2.4` / `S4.1`）** | `A7`、`A9`、`A10`、`A15`、`A16` | `E10`、`E11`、`E12`、`E17`、`formal` `F3`（`ArenaBrand.lean`） |
| **诊断注册表与能力缺口门禁** | `A13` | `diag-sync --check`、`E18`（错误恢复）、`E34`（零未登记 `skip()`） |

---

## 9. 不做与附带发现

1. **不做隐式调用点自动脱壳（不废除 `E0216`）：** `foo(p)`（`p: heap Node` 传给 `x: Node`）继续静态报 `E0216`，保持跨壳投影与拆盒成本在源码层一眼可见，避免泛型类型推断 `T` 出现 `heap Node` vs `Node` 的二义性。
2. **不引入一般位置局部借用引用绑定：** 不允许对 `UniqueMove` 类型写 `val b: UNode = *p` 造出隐式局部借用别名（报 `E0211`）；局部借用绑定仍只经规范限定的受控入口（`if x is ...`、`for x in ...`、`h.get()?` 卫兵）产生。
3. **不引入取地址运算符 `&expr`：** Jenny 没有裸引用类型 `&T`，只读/可变借用全由形参三态在调用点表达（`foo(x)` / `bar(mut x)`），无需也禁止引入 `&`。
4. **不扩展 `drop *p`：** 提前销毁盒子写 `drop p`，提前归还卫兵写 `drop g`；`drop *p` 保持非法。
5. **不提供 `handle T` 或 `shared(mode) T` 的一步穿透糖：** `handle` 必须显式经 `.get()?` / `.get_mut()?` 校验世代并拿到卫兵后再 `*`；`shared` 必须经 `.lock(...)` 闭包访问，保证运行期可能失败/阻塞的同步点绝不隐藏在单个 `*` 背后。
6. **附带发现登记：** §1.4 实测检出的 `develop` 现行缺陷 `S-1`、`S-2`、`S-3` 已完整记录根因与最小复现，纳入 §10 Q6 请用户裁定修复节奏。

---

## 10. 待裁定项（请用户一次拍板）

为便于审阅，以下列出全部需拍板的设计决策及推荐选项：

### Q1：一般右值位置 `val b = *p`（当 `T: UniqueMove` 时）的处理
- **选项 A（推荐）：维持现行值类别铁律，报 `E0211`。** `T: TrivialCopy` 按位复制、`T: SharedValue` 保留计数；`T: UniqueMove` 报 `E0211`（提示改为拆盒移交 `val b = own *p` 或直接传参 `foo(*p)`），绝不在一般 `val` 位置引入局部借用引用。
- **选项 B：** 允许 `val b = *p` 产生局部只读借用绑定并冻结 `p`。*（不推荐：会打破 `core/02` §4.1“借用绑定只在四类受控语法入口产生”的核心不变量，放大生命周期心智负担。）*

### Q2：`heap T` 绑定的写权限规则（并收口缺陷 `S-3`）
- **选项 A（推荐）：与 `borrow(mut) T`（`next/05` §4.1）完全统一——要求根绑定本身具有写权限（`var` 局部、`mut` 形参或 `own` 形参）。** 局部 `val p: heap T` 与默认只读形参 `p: heap T` 一律只读：写 `p.f = v`、`*p = v`、`bar(mut *p)`、`mut_f(mut p.f)`、`p.mut_method()` 全部报 `E0106`。全仓实测 `1334` 个文件 **0 处受影响**。
- **选项 B：** 仅封堵只读形参 `p: heap T` 的写权限（修掉 `S-3` 的跨函数契约漏洞），但允许局部 `val p = new heap ...` 改盒内内容（把 `val` 解释为浅不可重绑指针）。*（不推荐：与现行 `val p = new heap ...; p.x = 1` 已报 `E0106` 的行为及 `next/05` §4.1 明文规定相冲突。）*

### Q3：`*expr` 允许作用的存储域边界
- **选项 A（推荐）：覆盖全部 5 类直接点位壳/卫兵**——非空 `heap T`（含窄化后 `heap? T`）、`borrow T` / `borrow(mut) T`、非空 `gc T`（含窄化后 `gc? T`）、已证存活非空的 `arena('a) T` / `arena(mut, 'a) T`、`mask [Unsafe]` 下的 `raw T` / `raw(mut) T`；**明确拒绝**未窄化 `T?`、`handle T` / `handle(own) T`、`shared(mode) T`、弱引用与未证 `arena T`（`E0329`）。
- **选项 B：** 仅覆盖所有权边（`heap` + `borrow` + `raw`），不允许在共享边（`gc`、`arena('a)`）上写 `*expr`。*（不推荐：`gc Node` 与 `arena('a) Node` 同样面临双参/多参自由函数 `compare(*a, *b)` 的存储染色问题，且 `next/04` §4.2 已预留 `*p = v`。）*

### Q4：对不可解引用类型（如 `handle T`、`shared T`、未窄化 `T?`、`i64`）写 `*expr` 的诊断码
- **选项 A（推荐）：复用 `E0345_TYPE_MISMATCH`**，按操作数种类输出精准中文修复提示（如 `handle` 提示写 `*(h.get()?)`，`T?` 提示先窄化）。不增加新诊断码。
- **选项 B：** 在 `next/08` 新增专码 **`E0352_INVALID_DEREF_TARGET`**（专属归档非法 `*expr` 语料；已证未过关的 `arena T` 仍报更具体的 `E0329`，无 `Unsafe` 的 `raw T` 仍报 `E0204`）。

### Q5：左值 `LValue` 支持范围
- **选项 A（推荐）：一步到位支持递归 `LValue` 组合**——同时支持 `*p = v`、`*p.next = v`、`*arr[i] = v`、`(*p).f = v`、`*(h.get_mut()?) = v` 及标量复合赋值 `*p += 1`（`DropStmt` 保持不变，禁止 `drop *p`）。
- **选项 B：** 仅支持顶层标识符解引用 `*p = v`，不支持 `*p.next = v` 或 `*(h.get_mut()?) = v`。*（不推荐：链表/树节点指针字段 `*cur.next = ...` 与 `Pool` 单行写槽 `*(pool.get_mut(h)?) = ...` 都是高频自然写法，解析器 `exprToLValue` 递归剥离成本极低。）*

### Q6：现行编译器 `heap T` 健全性缺陷 `S-1`、`S-2`、`S-3`（§1.4）的修复安排
- **选项 A（推荐）：立即在 `develop` 安排前置修复（或作为本提案第一阶段提交的提交 1 同批先行合入）**，先把类型洞（`S-1`）与 `[UAF]` 洞（`S-2`）堵死。
- **选项 B：** 拆为独立缺陷修复任务单列排期，与 `P-28` 解耦。

### Q7：`P-28` 的落地排期切入点
- **选项 A（推荐）：拍板后即刻同步规范，并在当前 `S2.2` 阶段落地 `heap` + `borrow` 完整闭环**（使 `S2.2` 的 `handle` / `borrow` 从第一天起就能调任意 `fn foo(x: T)` / `fn bar(mut x: T)` 并支持 `*g = rhs`），`arena` / `gc` / `raw` 分别随 `S2.3` / `S2.4` / `S4.1` 自然解锁。
- **选项 B：** 排入 `S2.2` 验收完成后的独立子切片 `S2.2b` 再实施。

---

## 附录 B：评审意见（`v1`）

- **评审方：** `claude-acceptance`（2026-11-13，独立于起草者）
- **评审对象：** 提交态 `f16863cd`（正文）与 `ef4827f6`（任务日志）；实测基线 `develop` `ef4827f6`（编译器与 `d6218bae` 相同）
- **结论：** **方向可取，`v1` 文本不能直接进入拍板，须修订到 `v2`。** 2 项 Blocker、5 项 Major、6 项 Minor。
- **正文未改动。** 本附录之外的内容保持 `f16863cd` 原样。

### B.1 独立复验实测核对

探针为评审方自写（前置声明与 §5 相同，`set_x` / `reset_s` 去掉 `pub` 以避开无关的 `E0108`），用 `node compiler/src/jenny.ts check` 与 `run --fn main` 实跑。

**复现属实的断言：**

| 断言 | 实测 |
| :--- | :--- |
| `S-1` ①② `val k: i64 = own p`、`return p`（返回类型 `i64`） | `check` 0 诊断；`run` 报 `illtyped  jrt：box 不能定型为 i64` |
| `S-1` ③ `val x: Node = own p`、`sink_node(own p)` | `check` 0 诊断，`run` 通过（没有报 `E0216`） |
| `S-2` 视图冻结期调 `mut self` 方法 | `check` 0 诊断；`run` 报 `violation [UAF] 字符串缓冲…已释放` |
| `S-3` 只读形参 `p: heap Node` 调 `p.set_x(10)` | `check` 0 诊断；同一形参上 `p.x = 10`、`mut_inner(mut p.inner)` 都报 `E0106` |
| `read_node(*p)`、`*p = …` | `E0105`（`期望表达式，得到 '*'`） |
| `read_node(p)`；`read_node(g)`（`g: borrow Node`） | `E0216`；`E0345` |
| `val c = bu.u`（`UniqueMove` 字段）；`val x = own s.b` | `E0211`；`E0214` |
| 只读形参 `g: borrow(mut) Node` 上 `mut_inner(mut g.inner)`、`g.set_x(10)` | 都报 `E0106` |
| `val … = new heap` 出现次数 | `git grep` 得 19 处 |
| 引用的行号：`ownership_checker.ts:2431`、`2540–2544`，`decl_check.ts:5782–5789`，`rd_parser.ts:420–456` | 与文件一致 |
| 引用的文法原文：`LValue`、`UnaryExpr`、`Arg`、`DropStmt`，优先级表第 1、2 级 | 与 `next/00` 一致 |
| `E0351` 是当前最大的 `E03xx` | 一致 |

**评审方补充的实测（提案没写）：**

1. 局部 `val p: heap Node` 上 `p.set_x(4)` 也是 0 诊断（同一绑定上 `p.x = 3` 报 `E0106`）。`S-3` 不只影响只读形参。
2. 窄化期内的 `var p: heap? Node`：`p.x = 5`、`mut_inner(mut p.inner)` 报 `E0202`（被 `__narrow_0` 冻结），`p.set_x(6)` 0 诊断。与 `S-2` 同一根因（`receiverIsStar` 分支跳过了冻结检查）。
3. `next/05` §4.1 已写明“局部绑定按 core/02 现行 `val` / `var` 规则（与 `heap T` 局部绑定同口径）”，所以 `S-3` 是编译器缺陷，不是规范空白。`core/02` §2.5 第 3 条矩阵的 `heap` 列没写 `var` 前提，落卷时应补上。

### B.2 分级问题清单

#### Blocker

**B1　两处引文在仓库里查不到，其中一处是方案取舍的论据。**

- §1.3 第 2 条引 `next/04` §4.2：“写槽位（`*p = v` 或字段写 `p.f = v`）无需活跃借用计数；经 `mut` 形参外借槽位内容（`foo(mut p.f)`）时……”，并据此说“规范正文甚至直接写出了 `*p = v`”。对 `core/`、`next/`、`surface/`、`runtime/` 全部规范卷检索 `*p = `、`写槽位`，均无命中。`next/04` §4.2 的原文是“可写：字段赋值、`mut self` 方法”，没有整值覆写的写法。
- 这条引文在 §2.2 对比表“与现行规范的衔接”一行、§10 `Q3` 选项 B 的否决理由里又各用了一次。
- §1.3 第 1 条与 §4.1 引 `next/08` 第 71 行的 `fix_recipe`：“禁止隐式拆盒；改被调签名为 heap T 或直接传盒子”。全仓检索无此字符串。`E0216` 在 `next/08` 第 64 行，该表没有 `fix_recipe` 列；修复建议在 `ownership_checker.ts:96`，原文是“heap T 不能隐式解引用传给 T 形参。在实参处显式写解引用，或改签名按 heap 形态传。”
- **要求：** 删掉这两处引文和由它们推出的结论；`Q3` 选项 B 的否决理由只保留能查到出处的部分。

**B2　§3.3.3 的覆写顺序与 `core/02` §3.1 第 7 条相反，却写成“严格执行”。**

- 提案：步骤 ② 先就地析构旧值，步骤 ③ 再写入新值。
- 现行规范（2026-10-26 全量推演 `C-01` 改写）：先把旧值按位移入 `__old`、写入新值，最后才析构 `__old`；理由是“旧值的析构钩子运行时，被覆写的位置已持有完整的新值（§3.2 完整性公理）”。只有外界不可达的局部变量才允许原地析构。
- `*g = rhs`（`g: borrow(mut) T`，池槽）和 `*g = rhs`（`g: gc T`）的目标位置在外界可达。按提案的顺序，旧值的 `drop` 钩子运行时槽里是已析构的值。
- §3.5 的 $\Omega_3$ 推演（“再 `drop(v_old)` 一次并覆写 `v_new`”）建立在同一顺序上，要一并重写。
- **要求：** §3.3.3 改为引用 §3.1 第 7 条的 ①、①′、②、③ 原文，不另写一套顺序。

#### Major

**M1　四个诊断码的全名与注册表不符。**

| 提案写法 | `next/08` 现行全名 |
| :--- | :--- |
| `E0216_IMPLICIT_HEAP_DEREF` | `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` |
| `E0204_UNSAFE_OUTSIDE_MASK` | `E0204_EFFECT_GRANT_VIOLATION` |
| `E0207_BORROW_RETURN_WITHOUT_SOURCE` | `E0207_LOCAL_VIEW_RETURN_ESCAPE` |
| `E0201_USE_AFTER_MOVE` | `E0201_USE_AFTER_OWN` |

§4.1 的表把错误的全名列在“现行”一栏。`E0204` 是效果授予违例，不是 `Unsafe` 专码；`raw` 一行的诊断机制应按效果推导来写。

**M2　§3.3.2 第 3 条推荐的可空盒拆法现状不通过。**

- `if (own p) is some(own q) { … }`（`p` 为 `own` 形参或局部 `val`，类型 `heap? Node`）实测报 `E0201_USE_AFTER_OWN`（“绑定 p 已移交，不能再 own”）。§5 `P7` 的现状栏写的是“`is some(own q)` 现状 ✅”。
- 规范的写法是 `if p_opt is some(own n)`（`core/02` §5 正例，被测绑定不加 `own`），实测 0 诊断。
- §3.2 矩阵“窄化期内 `heap? T`”一行的 ② 格写 `if p is some(own q)`，③ 格写 `if (own p) is some(own q)`，两格不一致。
- **要求：** 统一成规范的写法，`P7` 现状栏按实测改。

**M3　语义矩阵缺两个维度。**

1. **内层类型的形态。** 矩阵只讨论定长的具名 `T`。`heap dyn P` 是现行合法类型（`implicitStorageDeref` 对它有专门分支）。`*p`（`p: heap dyn P`）得到什么、能否传给 `d: dyn P` 形参、`*p = rhs` 在具体类型大小不同时怎么办，都没有规定。泛型 `fn f<T>(p: heap T)` 里的 `*p` 也没提。
2. **使用位置。** 六列之外还有：`match *p { … }`、`if *p is P(x)`、`for x in *p` 的被测位置（这三处正是 `core/02` §4.3 的借用绑定产生点，`UniqueMove` 载荷会产生锁定 `p` 的借用绑定，与 `Q1`“不引入局部借用”的关系要说清）；闭包捕获清单；`*e` 与 `?`、`??`、`catch`、`|>` 的组合；`*p == *q` 走 `@operator` 时的接收者借用。
- **要求：** 补成无空白格的表，或逐项写明“不支持，报哪个码”。

**M4　`arena` 三行与 `next/04` 现行条文对不上。**

- §3.2 矩阵下的说明写 `p.get()?` “直接产出……`borrow T` 卫兵”，并说 `*(p.get()?)` “完全闭合”。`next/04` §4.1 的表是：`x.get()` 得“借用绑定”（类型就是 `T`），平凡对象按值复制。对类型 `T` 写 `*`，按提案自己的 §4.2 是非法解引用。
- `arena('a) T` 的 ① 格写“调用期持有 `KR` 活跃读计数”。`next/04` §4.1 对带品牌且可证存活的访问写的是“直接访问，不插运行期指令”。两者是否矛盾需要对着 §4.2“可写借用持读计数”逐条核。
- `gc`、`arena`、`raw` 三类域今天都被 `E0109` 门禁，这几行的现状无法实测。
- **要求：** 改正 `get()` 的描述。建议把这三类域的行降为“方向性约定，随 `S2.3` / `S2.4` / `S4.1` 落卷前按当时条文复核”，本提案只对 `heap` 与 `borrow` 两类域给规范性规则。

**M5　`S-1`～`S-3` 没有登记到主线台账。**

三项缺陷与本提案是否通过无关，其中两项在零 `unsafe` 下可以打穿类型健全性或触发 `[UAF]`。现在只记录在一份候选提案里，提案搁置时它们会一起被搁置。应按 B.1 的补充实测（含 `val` 局部与窄化期两种变体）登记台账并单独派修。

#### Minor

- **m1　数量不可复现。** “全仓 1334 个 `.jn` / `.jni` 文件”：`git ls-files '*.jn' '*.jni'` 得 1549。统计口径没写。
- **m2　41 组探针没有存档。** 任务日志写“在独立临时目录运行”，提案没有复现件附录（`P-27` 有附录 A）。`v2` 应附探针清单或存放位置。
- **m3　其余引用错误。**
  - 卷首“按 `spec_change_sop.md` §2”：定级在 §1。
  - §1.3 “`ownership_checker.ts` 第 94 行”：第 94 行是 `E0214` 的修复建议，`E0216` 在第 96 行。
  - §3.3.2 “`next/03` §5.1 Shadow Frame 移动点清零不变量”：§5.1 是“类型与表示”，该卷没有“Shadow Frame”字样。
  - §6 第 7 条 `docs/tests/spec_coverage_matrix.md`：文件不存在。
  - §6 第 6 条“已证的 43 条公开定理”：43 是 `F1`（`Predicates.lean`）的定理数；`HandleBorrow.lean`、`ArenaBrand.lean` 是操作序列状态机，没有表达式语法，且 `F2` / `F3` 已裁定按分层结构重做。这一条触点要按 `formal` 线的现状重写。
- **m4　漏引最相关的现行条文。** `core/02` §3.5 的位置表已有“`heap` 解引用”和“`borrow(mut)` guard 解引用”两行（可写条件、活性类别都写了）。触点清单写的是“补 `*e` 行”，实际是改这两行并加上文法入口。
- **m5　续行规则的交互没写。** `next/00` §1.4 规则 2：未闭合的 `(…)`、`[…]` 内换行不结束语句。实参列表里上一行不以逗号结尾、下一行以 `*p` 开头时，会被解析成乘法。另外，独立成行的 `*b` 今天是 `E0105`，落地后变成合法的表达式语句；建议对无效果的 `*e` 表达式语句给诊断。
- **m6　示例本身的小问题。** §1.2 的示例标“零诊断通过”，照抄实测有 `E0311`（`val a = read_inner(p.inner)` 没写类型标注）。§5 的 `N2`、`N3` 等行同样有不带标注的 `val`。`N11` 的函数体用了 `?`，返回类型没有错误通道。

### B.3 对 §10 待裁定项的逐项评审意见

| 项 | 起草者建议 | 评审意见 |
| :-: | :-: | :--- |
| `Q1` | A | **同意 A。** 前提是 M3 第 2 条补完：`match *p` 等三处产生的借用绑定是现行受控入口，不算破例，但要写明。 |
| `Q2` | A | **同意 A。** `next/05` §4.1 已有同口径条文，属于补齐编译器，不是新规则。选项 B 的否决理由里“与 `next/05` §4.1 明文规定相冲突”成立。 |
| `Q3` | A | **有条件同意。** 五类域的方向可以定；规范性规则本轮只写 `heap` 与 `borrow`，其余三类按 M4 处理。选项 B 的否决理由要去掉 B1 的引文。 |
| `Q4` | A | **不反对 A。** 两个选项都可行，由用户定。 |
| `Q5` | A | **同意 A**，条件是 M3 第 1 条（`heap dyn P` 上的 `*p = rhs`）有结论。 |
| `Q6` | A | **建议与 `P-28` 解耦并立即修。** 三项缺陷按 M5 登记台账、单独派单，不等提案拍板，也不绑在提案的第一个提交里。 |
| `Q7` | A | **建议 B。** `S2.2-2` 已派发；A 级语言变更按 `spec_change_sop.md` 第 3 步要同批切换规范、文法、编译器和语料，适合独立切片，不宜插进进行中的切片。 |

### B.4 修订要求汇总

`v2` 至少处理 B1、B2、M1～M4；M5 由主线处理，不属于提案修订。修订后按 `spec_change_sop.md` 第 2 步附对账表，做定点复核。
