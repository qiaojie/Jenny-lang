# P-35：废除 Arena 品牌系统（`'a`）与 `@safe` 运行期校验直访提案

- **编号：** P-35
- **状态：** `v1` 草案，待独立评审与用户拍板
- **级别：** A 级语言变更（删减 next/00 `Brand` 文法与词法、改写 next/04 第四/五/六/十一/十二轮品牌条款、扩充 next/09 `@safe` 放行 `E0329`、退役 7 个品牌相关诊断码、恢复可恢复级运行期故障 `ARENA_STALE_ACCESS`）
- **来源：** `S2.3-1b` 品牌规则缺口集中复盘（`B-20261122-s2-wave1` 规则缺口汇总报告 G1～G10、台账 `D243`～`D245`、`G-34`）与用户 2026-11-23 战略取舍讨论
- **取代：** [`P-34`（带品牌参数的用户类型 `struct AstNode<'a>` 提案）](./arena_brand_parameterized_types_proposal.md)（本提案拍板后，`P-34` 撤回/归档，不再修订 `v2` 或开 `S2.3-1c`）
- **拍板前：** 不改现行规范、真值源、编译器、语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）

---

## 1. 动机与现状实测

### 1.1 为什么废除 Arena 品牌系统（`'a`）

在 `S2.3-1b`（品牌规则落地）第 0 步核对与 `P-34` 独立评审期间，Arena 静态品牌体系集中暴露出 **10 项规范缺口（G1～G10）**，其中 4 项为 **L0 健全性（UAF）缺口**：

1. **G1（kill 途径不完备与调用期存活证明缺失）**：现行第 25 条靠零散列举 kill 点，漏掉 `mut` 传入宿主整值重建（含泛型 `fn replace<T>(mut dst: T, own src: T)`，`D244`）与调用 `mut` 捕获域所有者的闭包；而节点类型 `AstNode<'a>` 的方法若要免传 `BumpArena<'a>`（P-34 B8），就必须再引入全语言级的“调用点隐式冻结所有者根”规则，否则触发 CE-1 / CE-2 纸面 UAF。若删去 B8、强制每个节点方法都显式传 `a: BumpArena<'a>`，则 `'a` 付出了接近 Rust 生命周期的语法复杂度却失去了主要书写便利。
2. **G2 / G3（品牌集合与类型擦除）**：规范从未形式定义 `Brands(v)` / `ContainsBrand`，混淆了“自由品牌”与“宿主封装品牌”；`copy` 捕获闭包（CE-3）与含品牌复合类型进 `dyn` / `heap fn` / `gc fn` / 冷 `Fiber`（CE-4）会丢失 kill 追踪，迫使全语言新增擦除载体禁令与泛型两阶段检查。
3. **G4（可别名/长寿路径）**：宿主处于 `gc` / `handle` / `@tls static` 时，读出嵌套品牌字段 `arena('x) AstNode<'x>` 无法通过简单展宽保证安全。
4. **G5～G10（语法与心智膨胀）**：为写出一棵最基础的 `AstNode` 树，语言被迫引入 `BumpArena<'a>`、`struct AstNode<'a>`、`impl<'a>`、`arena(mut, 'a)? AstNode<'a>`、`narrow_to()`、与 P-29 包形参 `...T` 混写顺序规则、存在性开箱品牌 `val r = d.root` 报 `E0311` 特例、多个新诊断码，且不同域的节点无法放进同一个 `Vec`（GhostCell 固有边界）。

归根结底：**为了静态省掉每次解引用一次 L1 命中非原子 `(owner_domain, gen)` 查表（理论估算 ~1–2 ns/次，待 C99 原型实测），语言前端正在长出一套复杂度逼近 Rust 生命周期的静态品牌系统**，直接违背 Jenny“保 A（低心智负担）+ B（分层安全），C（零成本）降级为实现期优化目标”的总体取舍（[`lessons.md`](../../../rules/lessons.md) 第 1、3 条）。

### 1.2 核心替代方案：无品牌双轨（默认 `get()?` + `@safe` 运行期校验直访）

彻底去掉 `'a` 品牌后，单靠**纯 `get()?`**（现行第十一轮）虽然零 `<'a>`、100% 健全，但在 `Document`/AST 内部级联递归遍历时会把所有纯计算函数的签名染上 `! ArenaError`。

本提案采用**无品牌双轨访问**，同时解决心智负担、签名污染与 L0 健全性：

- **默认轨（方案 2，`get()` / `get_opt()` / `get_mut()`）**：无 `@safe` 时，直接访问 `arena` 指针报 **`E0329_ARENA_ACCESS_UNPROVEN`**，引导使用显式 `get()?` / `get_opt()` / `get_mut()?`（零隐式故障，适合边界接口与可能失效的弱观察）。
- **审计直访轨（方案 3，函数级 / 语句级 `@safe("理由")`）**：在顶层已确认域存活（如 `Document` 内部私有遍历函数）处，用现行 `P-07 §3.4` 的函数级或语句级 `@safe("非空理由")` 显式放行 `E0329`，允许直接写 `p.kind`、`*p.text`、`p.children[i].parent = p`，**零 `<'a>` 且零 `! ArenaError` 签名污染**。
- **L0 内存安全绝不打折**：`@safe` **不关闭任何运行期检查**；其覆盖下的每次直接访问仍执行 `(owner_domain, gen)` 与非空校验，失配时触发确定性的可恢复级故障 **`ARENA_STALE_ACCESS`**（纳入 `FaultCode`，与数组越界 `INDEX_OUT_OF_BOUNDS`、写独占冲突 `RUNTIME_BORROW_VIOLATION` 同级），诊断事件附带 `(idx, gen)` 与对应 `@safe` 申明，**结构性不可能 UAF**。

### 1.3 现状实测

探针归档在 [`docs/tests/2026-11-23_p35_brandless_arena_probes/`](../../../tests/2026-11-23_p35_brandless_arena_probes/README.md)，基线 `develop` = `5d45eb40`（含 `S2.3-1a`），全部 19 个探针均在默认模式与 `--allow-vnext` 下实跑：

| 探针 | 写法要点 | 默认 | `--allow-vnext` | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| `p01_get_explicit` | 无品牌 `AstNode` + `get()?` + `@safe` 消 `W0306` | 零诊断 | 零诊断 | 方案 2 现行已通 |
| `p02_safe_fn_direct_read` | `@safe("...")` 函数内 `p.kind`、`(*p.text).len()` | `E0329,W0307` | `E0329,W0307` | `@safe` 尚不放行 `E0329` |
| `p03_safe_fn_direct_mut` | `@safe("...")` 函数内 `p: arena(mut) AstNode` 写 `p.children[i].parent = p` | `E0106,E0329,W0307` | `E0106,E0329,W0307` | **发现现行偏差**：只读形参持 `arena(mut)` 被误报 `E0106`（违背 `next/04 §4.2`“写权限由类型承载”） |
| `p04_safe_stmt_direct` | 语句级 `@safe("...")` 护 `val k: i64 = p.kind` | `E0329,W0307` | `E0329,W0307` | 尚不放行 `E0329` |
| `p05_doc_return_no_w0204` | 返回 `Document` 与 `arena(mut) AstNode` 不贴 `@safe` | `W0204` | `W0204` | 现行 `W0204` 强制逃逸警告 |
| `p06_dyn_closure_typeid` | `Vec<arena Node>` 混装两域 + `dyn` + `fn[copy p1]` + `typeid<Doc>()` | `W0204,E0329,E0340,W0307` | `W0204,E0329,E0340,W0307` | `typeid<Doc>()` 触发 `D243` 误报 `E0340` |
| `p07_get_opt_null_check` | `p.get_opt()` 与 `n.next.get_opt()` | 零诊断 | 零诊断 | 现行已通 |
| `n01_direct_without_safe` | 无 `@safe` 直接读 `p.kind` | `E0329` | `E0329` | 现行已拦截 |
| `n02_safe_stmt_closure_escape` | 语句级 `@safe` 包裹含闭包语句，闭包体内直访 `p.kind` | `E0329,W0307` | `E0329,W0307` | 语句级 `@safe` 不进闭包体 |
| `n03_safe_empty_reason` | `@safe("")` 空申明 | `E0112,E0329` | `E0112,E0329` | 现行已拒 |
| `n04_unused_safe` | `@safe("...")` 下仅用 `p.get()?` | `W0307` | `W0307` | 现行已检出过期 `@safe` |
| `n05_local_arena_escape` | `@safe("...")` 函数返回局部 `BumpArena` 产物 | **零诊断** | **零诊断** | **缺口**：`E0322` 尚未实现，且 `@safe` 消了 `W0204` |
| `n06_safe_readonly_write` | `@safe("...")` 下写只读 `arena Node` | `E0324,W0307` | `E0324,W0307` | `@safe` 不豁免 `E0324` |
| `n07_safe_view_escape` | `@safe("...")` 下直接 `return *p.text` | `E0207,E0329,W0307` | `E0207,E0329,W0307` | 落地后由 `E0328` 拦（`@safe` 不豁免） |
| `n08_brand_bumparena_removed` | `var a: BumpArena<'a> = BumpArena.new(4096)` | `E0109` | 零诊断 | 现行文法仍接受 `Brand` |
| `n09_brand_ref_removed` | `fn bad(a: BumpArena<'a>, p: arena('a) Node)` | `E0109` | 零诊断 | 现行文法仍接受 `Brand` |
| `n10_safe_implicit_deref` | `@safe("...")` 下 `take(p.text)` 不写 `*` | `E0216,E0329,W0307` | `E0216,E0329,W0307` | `@safe` 不豁免 `E0216` |
| `n11_safe_narrowing_forbidden` | `@safe("...")` 下 `if p.opt != null { return p.opt }` | `E0329,E0345,W0307` | `E0329,E0345,W0307` | 经 arena 胖指针字段永不窄化 |
| `n12_local_no_l0_bypass` | 局部 `new arena(a)` 后直接 `p.kind` | `E0329` | `E0329` | 现行本就不做 L0 局部免检；`jrt run` 报 `未定义的名字 BumpArena`（随 `S2.3-2`） |

---

## 2. A / B / C 三角取舍

按 [`lessons.md`](../../../rules/lessons.md) 第 1 条与 [`design_principles.md`](../../../rules/design_principles.md)，本提案在三者间明确取舍如下：

| 维度 | 取舍与影响 |
| :--- | :--- |
| **A（AI / 人类心智负担）— 大幅受益（保）** | 全语言彻底回到 **0 个 `<'a>`**（取消 `next/00 §9` 第 2 条的唯一 `<'a>` 受控例外）。结构体、枚举、`impl`、容器、`dyn`、闭包、`gc`、`handle`、`typeid` 对 `arena` 零特殊规则；默认 `get()?` 与 `handle` 完全对称，`@safe("...")` 复用现行属性零新语法，且避免 AST 级联遍历被 `! ArenaError` 染红。 |
| **B（分层 L0 安全性）— 显著强化（保）** | 取消静态存活免检（含品牌与单函数 L0 局部免检）后，**G1～G4 四项红色 UAF 漏洞结构性消失**。一切访问均走 `(owner_domain, gen)` 运行期校验；`@safe` 仅切换“失效报告方式”（从显式 `ArenaError.Invalid` 切换为可恢复级故障 `ARENA_STALE_ACCESS`），绝不打开 UB/UAF，也不豁免任何编译期错误（`E0322`/`E0324`/`E0325`/`E0328`/`E0216`）。 |
| **C（运行期零成本）— 明确降级为实现期优化目标（让）** | 每次 `arena` 访问在语义层保留一次非空与全局表 `(owner_domain, gen)` 非原子比较（同一域表项热驻 L1，**理论估算 ~1–2 ns/次，目标值待阶段 2 C99 原型实测**）。`@safe` 下的单字段读取 `p.kind` 天然只加载目标字段、免整结构值拷贝；未来 C99 后端可在函数/循环内通过 CSE / LICM 自动消除同 `(idx, gen)` 的重复校验与嵌套 `KR` 增减，不向语言类型系统转嫁复杂度。 |

---

## 3. 设计与完整语义

### 3.1 核心规则（R1～R6）

**R1　彻底移除 Arena 品牌系统。**
- 删除词法记号 `Brand`（`'Ident`）与全部品牌类型写法：`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a)? T`、`arena(mut, 'a)? T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`。此后写出 `'a` 不再是合法类型实参或 `arena(...)` 参数，由解析器直接报 `E0105`。
- `BumpArena` 与 5 种 Arena 胖指针（`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T`）均只有**唯一无品牌形态**，均内建 `null`（`idx = u32::MAX`）；外层叠加 `?`（如 `arena? T`、`arena? []T`、`arena(mut)? []T`）一律报 `E0331_REDUNDANT_ARENA_NULLABLE`（不再有 `arena('a)? T` 例外）。
- 删除 `narrow_to()` 方法与 `ArenaError.BrandMismatch` 变体；`ArenaError` 只保留 `Invalid`。
- 删除宿主结构体的品牌专属限制：同一 `struct` 允许持有多个 `BumpArena` 字段（废 `E0332`）；`BumpArena` 字段按普通 `UniqueMove` 字段走现行 `core/02` 规则，不再额外加“写一次三件套”（废 `E0333`）与“禁部分解构”（废 `E0334`）。
- 删除全语言对 `ContainsBrand(T)` 谓词的引用：`typeid<T>()` 仅禁止 `IsView(T)`（`E0340`），`typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()` 均合法（同步关闭台账 `D243` 的 `type_id.ts:183` 误报）。
- `next/01 §4.3` 擦除载体谓词封闭表删除“品牌”一行；`next/04 §4.5` 经 `gc` 路径的“品牌展宽”特例删除（已无品牌，全部路径天然一致）；`P-21 丙`（阶段 3 跨线程移交）中的品牌闭合措辞随阶段 3 实施时同步简化为无品牌形态。

**R2　取消单函数 L0 局部静态免检与 `ArenaKillTracker`。**
- 取消 `next/04 §4.4` 的 L0 同作用域静态消除通道与 `§4.5` 的第 25 条 kill 点实例化溯源规则（不再要求前端追踪重绑定/覆写/`drop`/`mut` 传参/闭包调用的 kill 状态）。
- 在同一函数内刚通过 `new arena(a) T { ... }` 得到的局部指针，访问规则与跨函数传入的指针完全一致：要么用 `get()?`/`get_opt()`/`get_mut()?`，要么在 `@safe("...")` 下直接访问（与当前 `develop` 探针 `n12` 实测行为一致）。
- 校验指令的局部合并与循环外提属于 C99 后端实现期优化（L2 目标），不进入前端语义判定。

**R3　双轨访问与 `@safe("理由")` 门控 `E0329`。**
- **默认轨（无 `@safe`）**：对任意无品牌 `arena` 胖指针执行以下 6 类直接访问时，一律报编译错误 **`E0329_ARENA_ACCESS_UNPROVEN`**，fix_recipe 同时给出两种路径：① 改写为显式 `get()?` / `get_opt()` / `get_mut()?`；② 在已确认域存活且非空时，在函数或语句上添加 `@safe("理由")` 启用运行期校验直访：
  1. 字段读取与字段写入（`p.f`、`p.f = v`）；
  2. 直接调目标类型 `T` 的只读或 `mut self` 实例方法（`p.m(...)`，不含 `arena` 胖指针自身的内建方法 `get`/`get_opt`/`get_mut`/`set`/`eq`/`len`/`at`/`clone`）；
  3. 显式顶层解引用 `*p`（`arena T` → `T`、`arena str` → `str`、`arena []T` → `[]T`）与整值覆写 `*p = v`；
  4. 切片下标读写 `s[i]`、`s[i].f`、`s[i] = v`、`s[i].f = v` 与 `for x in s` 借用迭代；
  5. 以 `mut` 实参交出单对象或单元素路径（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`f(mut s[i].f)`）；
  6. 闭包 `mut` 捕获单对象或单元素路径（`fn[mut p.f]`、`fn[mut s[i]]`）。
  - *注*：仅读取胖指针本身元数据且不解引用底层块的操作——`s.len()`、`s[i..j]`（零拷贝子串/子切片）、`s.at(i)`（范围检查后构造子元素胖指针）、`p == q` / `p != null`（C15 胖指针身份比较）、`p.get()` / `p.get_opt()` / `p.get_mut()` / `p.set(v)`——**不触发 `E0329`，无需 `@safe`**。
- **审计直访轨（合法 `@safe("非空理由")` 覆盖下）**：
  - **作用域规则完全沿用 `next/09` 与 `P-07 §3.4`**：
    - 函数级 `@safe("...")`（仅允许附着在 `.jn` 有函数体的实现声明上，写在 `.jni` 报 `E0112`）覆盖整个函数体（含函数体内部语句与嵌套闭包体）；
    - 语句级 `@safe("...")` 仅允许附着在 6 类简单语句（`val`/`var`/赋值/`return`/`drop`/非 `if` 非 `match` 表达式语句），**不进入内部嵌套的 `ClosureExpr.body`**（探针 `n02`）；
    - 空标注 `@safe` 或空串 `@safe("")` 报 `E0112`（探针 `n03`）；
    - 覆盖范围内既未放行任何 `E0329`，也未消除任何可消警告（`W0201` / `W0306`）时，报 **`W0307_UNUSED_SAFE_ATTR`**（探针 `n04`）。
  - **运行期语义（L0 兜底绝不关闭）**：
    - 放行上述 6 类直接访问，**每处访问均按 `next/04 §4.1` 校验 `x.idx != u32::MAX && entry.owner_domain == current_domain && entry.gen == x.gen`**；
    - 校验失败触发可恢复级运行期故障 **`ARENA_STALE_ACCESS`**（纳入 `FaultCode.ArenaStaleAccess`；诊断事件携带逻辑点位、`(idx, gen)` 与所处 `@safe` 申明的位置和理由；若为 `null` 则注记 `idx = null`）；
    - 单字段读取 `p.f` 在校验后直接按字段加载（不要求整值拷贝整个 `T`、不持 `KR`）；`*p`（`arena T`）按位复制得 `T`；`*s`（`arena str` / `arena []T`）与 `for x in s` 借出只读视图并持 `KR`（来源为局部令牌，逃出函数报 `E0328`）；
    - 可写访问（写字段、写元素、`*p = v`、`mut self` 方法、`mut` 实参、`mut` 捕获）严格沿用 `next/04 §4.2` 6 类封闭写独占协议（写权限由 `arena(mut)` 类型承载，**不按绑定 `val`/`var` 区分**，关闭 `p03` 实测 `E0106`；单对象/单元素 1～4 类入活跃 `mut` 集合并持 `KR`，第 6 类单次写过 `mut_count` 写检查点，冲突报 `RUNTIME_BORROW_VIOLATION`）；
    - 整段可写切片 `arena(mut) []T` 经 `*s` 或 `for` 借出只读视图时，按 `next/04 §6.6` 产生 `W0306`，同一覆盖范围的 `@safe` 可同时满足 `E0329` 放行与 `W0306` 消警。
  - **永不豁免的编译期错误（`@safe` 绝对边界）**：
    - `E0216`（隐式脱壳：即使在 `@safe` 下，把 `arena T` / `arena str` / `arena []T` 传给 `: T` / `: str` / `: []T` 仍须显式写 `*p`，探针 `n10`）；
    - `E0322`（返回或外存当前函数局部 `BumpArena` 的必然失效产物，探针 `n05`）；
    - `E0324`（经只读 `arena T` / `arena []T` 写入或调 `mut self`，探针 `n06`）；
    - `E0325`（从平凡对象取内联视图，或把整段可写切片以 `mut` 交出）；
    - `E0327` / `E0515`（不满足 `ArenaStorable`）；
    - `E0328`（从 arena 派生的视图逃出函数，探针 `n07`）；
    - 可空窄化禁令：经 `arena` 胖指针字段路径（`if p.opt != null`）与切片下标路径（`s[i].opt`）**永不开放可空窄化**（报 `E0345`，探针 `n11`；需要窄化时先拷贝到局部 `val n = p.get()?` 或经 `val g = p.get_mut()?` 入活跃 `mut` 集合）。

**R4　退役逃逸警告 `W0204`，保留必然失效硬错误 `E0322`。**
- 废除 `'a` 后，无品牌 `arena` 胖指针是唯一正常形态；将 `arena` 胖指针（或含它的结构体/容器）经 `return` 返回、存入 `Document` 字段、存入堆/`gc`/容器、被闭包捕获，**不再报 `W0204`**（`W0204` 按 `next/08 §5` 退役，不复用码号）。
- **保留并落实现行 `E0322_ARENA_REF_OUTLIVES_DOMAIN`（`@safe` 不可豁免）**：当局部绑定的 `BumpArena`（不在形参中、也不随 `own` 打包移交给外层）在函数出口必然销毁时，直接 `return` 或外存从该局部 `BumpArena` 派生的 `arena` 指针（经局部 origin/溯源静态可判），编译期报 `E0322`。
  - **不误报 `Document` 打包返回**：当该局部 `BumpArena` 经 `own a` 一起放入返回的复合值（如 `return Document { arena: own a, root: r }` 或 `val d = Document { arena: own a, root: r }; return d`）或经 `own` 移交出函数时，域并未在当前函数出口销毁，**不报 `E0322`**（探针 `p05`）。

**R5　诊断码、属性与内建蓝图收口。**
- **退役编译期码（共 7 码，状态改 `退役`，全名入 `next/08 §3`，码号永不复用）**：
  - `E0303_BRAND_OUTSIDE_BUMPARENA`
  - `E0321_BRAND_MISMATCH`
  - `E0330_ARENA_NARROW_REQUIRES_CALL`
  - `E0332_MULTIPLE_BRAND_FIELDS`
  - `E0333_BRAND_HOST_ARENA_FIELD_WRITE`
  - `E0334_BRAND_HOST_PARTIAL_DESTRUCTURE`
  - `W0204_ARENA_ESCAPE`
- **修订既有码**：`E0329`、`E0331`、`E0340`、`E0216`、`E0325`、`E0345`、`W0306`、`W0307`（清理品牌与 `W0204` 措辞；`E0329` 补 `@safe` 放行指引；`W0307` 将“放行 `E0329`”纳入有效使用）。
- **修订 `next/09` `@safe` 登记行**：作用列改为“显式申明安全理由：① 消除封闭集合内警告（`W0201` 句柄 guard 逃逸、`W0306` `arena(mut) []T` 窄化/取视图）；② 放行 `E0329_ARENA_ACCESS_UNPROVEN`（启用 Arena 指针的运行期校验直访，失效触发可恢复故障 `ARENA_STALE_ACCESS`）；不豁免其余任何错误（`E0202`/`E0216`/`E0227`/`E0322`/`E0324`/`E0325`/`E0328`/`E0335` 等）与其他警告；覆盖范围内既无上述警告也无 `E0329` 放行时报 `W0307`”。
- **恢复运行期故障与内建枚举**：
  - `next/08 §4`：`ARENA_STALE_ACCESS` 由 `退役` 恢复为 **`可恢复` / `vnext`**（定义处 `next/04 §4.1`；触发：`@safe` 直接访问空或已销毁/归属域不匹配的 `arena` 胖指针）；
  - `library/builtin/marker.jni`：`FaultCode` 新增变体 `ArenaStaleAccess`（总计 16 项），`core/04 §7.5` 同步更新；
  - `library/builtin/domains.jni`：`ArenaError` 移除 `BrandMismatch` 变体；
  - `library/builtin/arena.jni`：清理文档表中所有品牌形态（`BumpArena<'a>`、`arena('a) T`、`narrow_to` 等）说明。

**R6　`new arena(a) ...` 声明处类型可见性（`next/00 §2.1`）。**
- 取消品牌化结果后，所有 `new arena(a) T { ... }` 的结果类型恒为 `arena(mut) T`（可由 `new arena(a) T` 本身在声明行直接看出），统一满足 `next/00 §2.1` 规则一第 5 条免标注条件，删除“品牌化结果必须标注”的特例。

---

### 3.2 文法改动（`next/00` 附录 A）

仅做**纯删减**，不引入任何新关键字或新语法：

```ebnf
RefCtor         = "heap"
                | "gc" , [ "(" , "weak" , ")" ]
                | "raw"
                | "arena" , [ "(" , "mut" , ")" ]                     (* 删 ArenaArgs 中的 Brand；仅留 arena / arena(mut) *)
                | "handle" , [ "(" , "own" , ")" ]
                | "borrow" , [ "(" , "mut" , ")" ]
                | "shared" , [ "(" , SharedArgs , ")" ] ;
TypeArg         = TypeExpr , [ "!" , ErrorSpec ] | ConstArgExpr ;     (* 删 Brand 分支 *)
```

同步删除产生式 `ArenaArgs` 与词法项 `Brand = "'" , Ident`（词法器不再识别 `'a` 为品牌 token，仅保留字符字面量 `CharLit`）。`next/00 §9` 第 2 条恢复为无例外的“严禁 `view struct` 与 `<'a>` 生命周期标注”。

---

### 3.3 现行规范示例改写预览

```jenny fragment
struct Ident {
    name: arena str
    line: i64
}

struct AstNode {
    kind: i64
    inferred: i64
    text: arena str
    parent: arena(mut) AstNode
    children: arena(mut) []AstNode
}

pub struct Document {
    arena: BumpArena
    root: arena AstNode
    index: HashMap<String, arena AstNode>
}

pub fn make_group(a: BumpArena, src: str, count: isize) -> arena(mut) AstNode {
    val leaf: AstNode = AstNode {
        kind: 1, inferred: 0, text: a.alloc_str(src), parent: null, children: a.empty_slice()
    }
    return new arena(a) AstNode {
        kind: 2, inferred: 0, text: a.alloc_str(src), parent: null,
        children: a.alloc_slice_fill(count, leaf)
    }
}

// 方案 2（默认）：对外容错接口，显式 ArenaError，无须 @safe
pub fn root_kind(doc: Document) -> i64 ! ArenaError {
    val n: AstNode = doc.root.get()?
    return n.kind
}

// 方案 3（@safe 审计直访）：Document 内部级联遍历，零 <'a>、零 ! ArenaError、运行期兜底
@safe("仅由 Document 构造/遍历入口调用，期间 self.arena 存活")
fn set_parents(p: arena(mut) AstNode) -> void {
    var i: isize = 0
    while i < p.children.len() {
        p.children[i].parent = p
        p.children[i].inferred = p.kind
        set_parents(p.children.at(i))
        i = i + 1
    }
}
```

---

## 4. 纸面推演与四张正交微矩阵

### 4.1 对原 G1～G4 全部对抗场景的纸面推演

| 编号 | 原对抗场景 | 原品牌体系后果 | 本提案（无品牌 + `@safe` 运行期校验）推演结论 |
| :---: | :--- | :--- | :--- |
| **T1** | `D244`：泛型 `replace<T>(mut dst: T, own src: T)` 重建宿主后读 `r.kind` | 🔴 纸面 UAF | **成立（安全）**：旧域析构时表项 `gen++`；之后 `r.get()?` 返回 `ArenaError.Invalid`，`@safe` 下 `r.kind` 校验 `entry.gen != r.gen` 先于读块触发可恢复故障 `ARENA_STALE_ACCESS` |
| **T2** | CE-1：`n.peek(mut self)` 方法内重建宿主后读 `*self.text` | 🔴 纸面 UAF | **成立（安全）**：重建宿主触发 `gen++`；随后 `*self.text` 校验失败触发 `ARENA_STALE_ACCESS`；若之前已借出 `str` 视图持 `KR`，旧块延迟到视图释放后再回收（第 45 条），无 UAF |
| **T3** | CE-2：`fn[mut a]() { a = BumpArena.new(64) }` 闭包重绑后访问 `p.kind` | 🔴 纸面 UAF | **成立（安全）**：重绑旧 `a` 触发 `gen++`；随后访问 `p` 必检 `gen` 失配（`Invalid` 或 `ARENA_STALE_ACCESS`） |
| **T4** | CE-3：`val c = fn[copy n]() { ... }; drop a; c()` 闭包 `copy` 捕获 | 🔴 纸面 UAF | **成立（安全）**：`drop a` 触发 `gen++`；调用 `c()` 时每次解引用必过表项校验 |
| **T5** | CE-4：`Pair<AstNode>` 擦除进 `dyn Tr` 后 `drop a; d.m()` | 🔴 纸面 UAF | **成立（安全）**：`vtable` 内的 `m()` 同样带运行期 `(owner_domain, gen)` 校验，不再有免检机器码 |
| **T6** | A-M1：`gc` 对象内联 `Document`，经别名替换后读 `g.doc.root` 再访问子节点 | 🔴 嵌套品牌 UAF | **成立（安全）**：无品牌概念，读取 `g.doc.root` 及递归访问子节点每层均走 `(owner_domain, gen)` 校验 |
| **T7** | `D245`：`@tls static` 域结束逆序析构后访问 | 🔴 悬垂 | **成立（安全）**：已析构的 `BumpArena` 已 `gen++`（且域结束封闭期访问 `@tls` 自身报 `DOMAIN_SEALED_ACCESS`），残留胖指针访问得 `Invalid` / `ARENA_STALE_ACCESS` |
| **T8** | `@safe` 下并发别名写：`if p.opt != null { alias_write(); return p.opt }` | 潜在窄化 UB | **成立（安全）**：R3 保持 `next/04 §4.2` 禁令，经 arena 胖指针字段路径永不开放可空窄化（编译期 `E0345`，探针 `n11`） |
| **T9** | `@safe` 下派生视图逃逸：`return *p.text` | 视图悬垂 | **成立（安全）**：`@safe` 不豁免 `E0328`，编译期拒绝（探针 `n07`） |
| **T10** | `@safe` 下局部域逃逸：`var a = BumpArena.new(64); return new arena(a) Node { ... }` | 必败指针逃逸 | **成立（安全）**：`@safe` 不豁免 `E0322`，编译期拒绝（探针 `n05`） |
| **T11** | 语句级 `@safe` 包裹含闭包语句：`@safe("...") val c = fn[copy p]() { return p.kind }` | 误扩大审计范围 | **成立（安全）**：沿用 `P-07 §3.4.3`，语句级 `@safe` 排除内部 `ClosureExpr.body`，闭包体内 `p.kind` 仍报 `E0329`（探针 `n02`） |

### 4.2 四张正交微矩阵（无品牌形态全检，防边界盲区）

> 注：本提案不新增类型构造器，但为杜绝 `P-34` 评审指出的边界遗漏（A-M4），仍补齐全部四张正交微矩阵及 `jrt` 检出方式。

#### 矩阵 1：`arena` 构造器 × 参数三态 × 接收者自动脱壳

| 形态 | 只读形参 `x: T` | `mut` 形参 `mut x: T` | `own` 形参 `own x: T` | 方法接收者脱壳 | `jrt` 检出 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `arena T` / `arena(mut) T` | 按位复制传入（`TrivialCopy`）；写权限由 `arena(mut)` 类型携带，不要求绑定为 `var`/`mut` | 允许（改写局部胖指针槽位指向另一节点，不修改目标对象） | 允许（`W0203` 多余 `own`，`TrivialCopy` 按位复制） | **不自动脱壳**（`E0216`）；调 `arena` 内建方法无需 `@safe`，直调 `T` 的方法需 `@safe`（否则 `E0329`），`mut self` 另需 `arena(mut)`（否则 `E0324`） | `gen` / `owner_domain` 失配报 `ARENA_STALE_ACCESS`；`mut self` 同地址冲突报 `RUNTIME_BORROW_VIOLATION` |
| `arena str` | 按位复制 24B 胖指针 | 同上（重指向槽位） | 同上（`W0203`） | 不自动脱壳（`E0216`）；`len()`/`eq()` 直接可用，转 `str` 须 `get()?` 或 `@safe` 下 `*s`（持 `KR`） | 失配报 `ArenaError.Invalid` / `ARENA_STALE_ACCESS`；`KR` 溢出报 `BORROW_COUNT_OVERFLOW` |
| `arena []T` / `arena(mut) []T` | 按位复制 24B 胖指针 | 同上（重指向槽位）；注意整段解引用视图 `*s` / `get_mut()?` 禁以 `mut` 交出（`E0325`） | 同上（`W0203`） | 不自动脱壳（`E0216`）；`len()`/`at(i)`/`eq()` 直接可用，下标 `s[i]` 与 `*s` 须 `@safe`（否则 `E0329`） | `at(i)` / `s[i]` 越界报 `INDEX_OUT_OF_BOUNDS`；失效报 `ARENA_STALE_ACCESS`；活跃写冲突报 `RUNTIME_BORROW_VIOLATION` |

#### 矩阵 2：`arena` × 可空提升、`!` / `?` / `catch`、`dyn` 擦除、泛型与特化 `impl`

| 维度 | 规则 | `jrt` 检出 |
| :--- | :--- | :--- |
| 可空提升 `T → T?` | `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 均内建 `null`（`idx = u32::MAX`），禁止再套外层 `?`（`E0331`）；禁止内层 `T?`（`E0304`/`E0305`） | `null` 解引用与失效不可区分（C15）：`get()` 返回 `Invalid`，`@safe` 直访报 `ARENA_STALE_ACCESS` |
| 错误传播 `!` / `?` / `catch` | `get()` / `get_mut()` / `set()` 返回 `... ! ArenaError`（`Invalid`），常规 `?` / `catch` 传播；`ArenaError` 满足 `TrivialCopy ∧ Send`；`arena T` 本身 16B 且 `!Send`，禁作错误载荷（`E0217`）；`@safe` 直访不经错误通道，失配走可恢复故障 | `ArenaError.Invalid` 走结果通道；`ARENA_STALE_ACCESS` 走可恢复故障展开（析构按 LIFO，拆除中再故障升格 `FAULT_DURING_TEARDOWN`） |
| `dyn` 擦除 | 无品牌 `arena` 指针或含 `arena` 字段的结构体**完全允许**擦除为栈 `dyn` / `heap dyn` / `gc dyn`（以及进 `heap fn` / `gc fn` / `Fiber`），不设任何品牌擦除禁令 | vtable 内的方法照常携带运行期校验，域销毁后调用触发 `Invalid` 或 `ARENA_STALE_ACCESS` |
| 泛型约束与特化 `impl` | 泛型形参进 `arena T` 须 `Boxable + ArenaStorable`，进 `arena []T` 须 `ArenaStorable`（`E0515`，P-33 §9 不变）；引用构造器自身不得作 `impl` 目标（`E0516`）；`struct AstNode` 无品牌形参，P-24 不相交特化与 `typeid` 零额外规则 | 字典模式与单态化行为一致，无品牌实例膨胀问题 |

#### 矩阵 3：`arena` × 模式借用绑定、窄化锁、块出口寿命归属（`Locals(B)`）

| 维度 | 规则 | `jrt` 检出 |
| :--- | :--- | :--- |
| 模式借用绑定 | `arena` 胖指针自身为 `TrivialCopy`，`match` / `if is` / `for`（在 `Vec<arena T>` 上）按位复制不锁宿主；在 `@safe` 下对 `arena []T` 执行 `for x in s` 持 `KR` 并按元素按位复制（`ArenaStorable ⟹ TrivialCopy`） | `for` 期间 `KR > 0`，若域析构则触发第 45 条延迟释放，循环结束释放 `KR` 后再回收块 |
| 窄化锁 | `p != null` 仅是普通 C15 布尔判等（不改静态类型、不加窄化锁）；经 `arena` 胖指针字段路径（`p.opt`）与切片下标路径（`s[i].opt`）**永不开放可空窄化**（`E0345`）；仅 `val g = p.get_mut()?` 入活跃 `mut` 集合后的 `g.opt` 照常窄化 | 若经 `g` 窄化期内别处试图写同对象，写检查点先于写入报 `RUNTIME_BORROW_VIOLATION` |
| 块出口 `Locals(B)` | `arena` 胖指针本身非视图（`¬IsView`），可自由离开块与函数（除局部 `BumpArena` 必死报 `E0322`）；由 `get()` / `get_mut()` / `@safe *s` 派生的 `str`/`[]T` 视图及局部绑定来源为局部令牌 `{b}`，离开当前函数报 `E0328`，块出口与作用域析构按 LIFO 释放 `KR` 与活跃 `mut` 登记项 | 退出严格逆序：先按值移出 `mut_inline`/`mut` 集合中的 `obj`，再 `borrow--`，归零且 `pending == 1` 时释放块 |

#### 矩阵 4：跨模块同名异源、类型别名展开、包内外可见性

| 维度 | 规则 | `jrt` 检出 |
| :--- | :--- | :--- |
| 跨模块同名异源 | `a.Node` 与 `b.Node` 按全限定声明身份键区分，`arena a.Node` 与 `arena b.Node` 不兼容（`E0345`），无品牌 α-等价复杂度 | 类型检查已拦截，运行期不发生跨类型混淆 |
| 类型别名展开 | `type NodeRef = arena AstNode`、`type NodeSlice = arena(mut) []AstNode` 透明展开：`NodeRef?` 展开后仍报 `E0331`；经 `NodeRef` 直接访问仍按 `E0329` / `@safe` 规则检查；泛型别名 `type AP<T> = arena T` 实例化点按 `E0305`/`E0327`/`E0515` 检查（不变） | 展开后与直接写法生成完全一致的运行期校验代码 |
| 包内外可见性 | `@safe` 为 `实现` 类属性（`next/09 §3 第 6 条`），只写在 `.jn` 函数体上、不进 `.jni` 蓝图签名，不影响调用方可见性与 `jni_abi_hash`；配对 `.jni` / `.jn` 不再需要品牌名 α-归一化 | 运行期行为仅取决于 `.jn` 实现体内的校验指令 |

---

## 5. 正反例表

“现状”一栏取自 §1.3 实测（基线 `develop` @ `5d45eb40`，探针见 [`2026-11-23_p35_brandless_arena_probes/`](../../../tests/2026-11-23_p35_brandless_arena_probes/README.md)）。`jrt` 尚无 `BumpArena`（随 `S2.3-2` 实现），现状 `jrt` 均不可执行。

| # | 探针 / 写法 | 现状（检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| **P1** | `p01_get_explicit`（默认 `get()?` 遍历 + `@safe` 消 `W0306`） | 零诊断 / 不可执行 | 零诊断 / 正常返回求和结果（断言精确值） |
| **P2** | `p02_safe_fn_direct_read`（函数级 `@safe` 内 `p.kind`、`(*p.text).len()`） | `E0329,W0307` / 不可执行 | 零诊断 / 正常返回求和结果；若传入已销毁域的 `p`，触发 `ARENA_STALE_ACCESS` |
| **P3** | `p03_safe_fn_direct_mut`（函数级 `@safe` 内 `p: arena(mut) AstNode` 写 `p.children[i].parent = p`） | `E0106,E0329,W0307` / 不可执行 | 零诊断 / 原地改写生效（断言子节点 `parent == p` 且 `inferred == p.kind`） |
| **P4** | `p04_safe_stmt_direct`（语句级 `@safe` 护单条 `val k: i64 = p.kind`） | `E0329,W0307` / 不可执行 | 零诊断 / 返回精确 `kind`；若 `p == null` 触发 `ARENA_STALE_ACCESS` |
| **P5** | `p05_doc_return_no_w0204`（不贴 `@safe` 返回 `Document` 与 `arena(mut) AstNode`） | `W0204` / 不可执行 | 零诊断（`W0204` 退役，打包 `own a` 入 `Document` 不误报 `E0322`）/ 返回后可正常 `get()?` 读出字段 |
| **P6** | `p06_dyn_closure_typeid`（两域节点同 `Vec`、`dyn` 擦除、`fn[copy p1]` 闭包、`typeid<Doc>()`） | `W0204,E0329,E0340,W0307` / 不可执行 | 零诊断（`@safe` 放行 `Wrap.k` 内 `E0329`，`typeid<Doc>()` 合法）/ 返回非零指纹，销毁其中一域后经 `dyn`/闭包访问该域触发 `ARENA_STALE_ACCESS` |
| **P7** | `p07_get_opt_null_check`（`get_opt()` 判空与失效兜底） | 零诊断 / 不可执行 | 零诊断 / 有效返回 `kind`，`null` 或域销毁后返回 `0` |
| **P8** | 语句级/函数级 `@safe` 同时放行 `E0329` 并消除 `W0306`（如 `(*p.children).len()`） | —（实施单补测） | 零诊断（不报 `W0307`）/ 正常返回长度 |
| **N1** | `n01_direct_without_safe`（无 `@safe` 直接读 `p.kind`） | `E0329` / — | `E0329`（提示改用 `get()?`/`get_opt()` 或加 `@safe("...")`）/ — |
| **N2** | `n02_safe_stmt_closure_escape`（语句级 `@safe` 不进入内部闭包体） | `E0329,W0307` / — | `E0329`（闭包体内拒绝，外层语句级 `@safe` 未使用报 `W0307`）/ — |
| **N3** | `n03_safe_empty_reason`（`@safe("")` 或 `@safe`） | `E0112,E0329` / — | `E0112`（且不放行 `E0329`）/ — |
| **N4** | `n04_unused_safe`（`@safe("...")` 下全用 `get()?` 无直访、无 `W0306`） | `W0307` / — | `W0307` / — |
| **N5** | `n05_local_arena_escape`（`@safe` 函数返回局部必死 `BumpArena` 的产物） | 零诊断 / — | `E0322`（`@safe` 不可豁免）/ — |
| **N6** | `n06_safe_readonly_write`（`@safe` 下写只读 `arena Node`） | `E0324,W0307` / — | `E0324`（`@safe` 不可豁免）/ — |
| **N7** | `n07_safe_view_escape`（`@safe` 下 `return *p.text`） | `E0207,E0329,W0307` / — | `E0328`（`@safe` 不可豁免）/ — |
| **N8** | `n08_brand_bumparena_removed`（`var a: BumpArena<'a> = ...`） | `E0109`（vnext 零诊断）/ — | `E0105`（默认与 vnext 均报文法错误）/ — |
| **N9** | `n09_brand_ref_removed`（`arena('a) Node` / `arena(mut, 'a) Node`） | `E0109`（vnext 零诊断）/ — | `E0105`（默认与 vnext 均报文法错误）/ — |
| **N10** | `n10_safe_implicit_deref`（`@safe` 下 `take(p.text)` 漏写 `*`） | `E0216,E0329,W0307` / — | `E0216`（`@safe` 不可豁免）/ — |
| **N11** | `n11_safe_narrowing_forbidden`（`@safe` 下 `if p.opt != null { return p.opt }`） | `E0329,E0345,W0307` / — | `E0345`（经 arena 胖指针字段永不窄化）/ — |
| **N12** | `n12_local_no_l0_bypass`（同函数刚 `new arena(a)` 出来直接 `p.kind`） | `E0329` / 不可执行 | `E0329`（无 L0 局部免检，须 `get()?` 或 `@safe`）/ — |
| **N13** | 写 `@safe("...")` 在 `.jni` 蓝图声明上 | —（已由 `next/09 §3` 规定 `E0112`） | `E0112` / — |
| **N14** | 写 `arena? Node` 或别名展开 `type R = arena Node; R?` | —（`S2.3-1a` 已报 `E0331`） | `E0331` / — |
| **N15** | 写 `p.narrow_to(doc)` | — | `E0339`（无此方法）/ — |

> 按 SOP §3 第 5 步，落地实施单须为关键反例（N1、N2、N5、N6、N7、N10、N11、N14）补齐**类型别名展开、括号包裹与跨模块同构变体**，并在 `S2.3-2` 为 P2～P6 及 T1～T7 补齐 `jrt` 运行期故障与正常值断言测试。

---

## 6. 落地触点清单

| 类别 | 位置 | 改动内容 |
| :--- | :--- | :--- |
| **真值源 1（文法）** | [`next/00`](../next/00_syntax_and_control_flow.md) §1.3、§1.7、§1.7.1、§2.1、§5.2、§9 第 2 条、附录 A | 移除 `Brand` 词法项、`ArenaArgs`、`TypeArg` 中的 `Brand` 分支；`RefCtor` 改为 `"arena" , [ "(" , "mut" , ")" ]`；§1.7.1 删 `arena('a)` 行与外层 `?` 例外；§2.1 删品牌化结果须标注特例；§9 第 2 条恢复无 `<'a>` 例外；运行 `grammar-sync` |
| **真值源 2（诊断）** | [`next/08`](../next/08_diagnostics_registry.md) §2、§3、§4 | 退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`、`W0204`（全名入 §3）；更新 `E0329`、`E0331`、`E0340`、`E0216`、`E0325`、`E0345`、`W0306`、`W0307`；§4 恢复 `ARENA_STALE_ACCESS`（可恢复 / `vnext`）；运行 `diag-sync` |
| **真值源 3（属性）** | [`next/09`](../next/09_attributes_registry.md) §2 `@safe` 行 | 删 `W0204`，新增“放行 `E0329_ARENA_ACCESS_UNPROVEN`（运行期校验失效报可恢复故障 `ARENA_STALE_ACCESS`）”；同步 `W0307` 判定口径；运行 `attr-sync` |
| **真值源 4（内建）** | [`library/builtin/arena.jni`](../../../../library/builtin/arena.jni)、[`domains.jni`](../../../../library/builtin/domains.jni)、[`marker.jni`](../../../../library/builtin/marker.jni) | `arena.jni` 清理全部品牌措辞；`domains.jni` 删 `ArenaError.BrandMismatch`；`marker.jni` `FaultCode` 增 `ArenaStaleAccess`；运行 `builtin-sync`（同步 `next/10`、`builtins.gen.ts`、`builtins_ast.gen.ts`） |
| **核心与扩展规范卷** | [`next/04`](../next/04_arena.md) §0.1、§1.2、§1.3、§4.1～§4.7、§5、§6.1、§6.5、§6.6、§9、附录 D | §0.1 新增第十三轮“废除 Arena 品牌系统与 `@safe` 运行期校验直访（P-35）”，对第四/五/六/十一/十二轮品牌条款加 supersede 注记；重写 §4.1、§4.3～§4.7、§5、§6.5、§6.6 示例与条款；§9.2 删静态品牌消除与 kill 点行 |
| | [`core/00`](../core/00_memory_model.md)、[`core/01`](../core/01_types.md)、[`core/03`](../core/03_views_and_origin.md)、[`core/04`](../core/04_errors_and_effects.md) §7.5、[`core/05`](../core/05_storage_classes.md) | 清理品牌与 `ContainsBrand` 措辞；`core/04 §7.5` 补 `ARENA_STALE_ACCESS` 与 `FaultCode.ArenaStaleAccess`（15→16） |
| | [`next/01`](../next/01_traits_and_generics.md) §1.2、§2.2、§4.1、§4.3；[`next/02`](../next/02_concurrency_and_fiber.md) §5.1；[`next/03`](../next/03_gc_and_managed_heap.md)；[`next/05`](../next/05_handle_and_runtime_borrow.md) | `next/01` 删 `ContainsBrand(T)` 与 §4.3“品牌”行、更新 `arena` 族 `Eq`/`Hash`（全无品牌 C15 `Eq`、禁 `Hash`）；其余卷清理品牌旁注 |
| **编译器前端** | `lexer.ts`、`rd_parser.ts`、`surface_ast.ts`、`core/ast.ts`、`ast_printer.ts`、`blueprint_signature.ts`、`surface_terms.ts`、`type_terms.ts`、`syntax/types/`、`syntax/new_expr/`、`grammar/*` | 移除 `Brand` token、`TypeRef.brand` / `TypeArg` 品牌分支与打印/解析逻辑，重新生成 grammar 表 |
| **编译器语义与检查** | `verify/safe_attr.ts`、`verify/arena/arena_typing.ts`、`verify/arena/arena_ownership.ts`、`verify/decl_check/*`、`verify/ownership_checker.ts`、`verify/type_wellformed.ts`、`sema/type_id.ts`、`backend/js/gen.ts` | ① `safe_attr.ts` 移除 `W0204`，支持在合法 `@safe` 作用域内放行 `E0329` 并计入 `used`（防误报 `W0307`）；② 放行 `E0329` 后补齐 `@safe` 下的成员/下标/解引用/`for`/写检查（关闭 `p03` `E0106`、保留 `E0216`/`E0324`/`E0325`/`E0328`/`E0345` 窄化禁令）；③ 实现 `E0322`（局部 `BumpArena` 产物必死逃逸，`Document { arena: own a, root: r }` 打包不误报，`@safe` 不豁免）；④ 清理 `type_id.ts` 的 `~brand` 误判（关闭 `D243` `typeid` 与 `arena []T` 24B 布局） |
| **测试与语料** | `compiler/tests/spec_corpus/{E0303,E0321,E0322,E0329,E0330,E0332,E0333,E0334,W0204}`、`E0109-N18.jn`、`tests/{lexer,parser,c1_gate,diagnostics,sema}/`、`docs/design/specs/tests/regression_catalog.md` | 退役码语料按既有退役惯例归档/移除，补齐 §5 全部正反例与同构变体；更新 `regression_catalog.md` §1～§3 |
| **台账与提案索引** | `docs/ledger/spec_gap_ledger.md`（`G-34`）、`docs/ledger/compiler.md`（`D243`～`D245`）、`docs/design/specs/proposal/README.md`、`P-34` | `G-34`、`D244` 随 P-35 落地关闭；`P-34` 标明“已由 P-35 取代撤回”；`D243` 随 `S2.3-1b` 修复；`D245` 中与品牌无关的两项基线缺陷（`@tls static` `E0713` 与 `static shared(mutex)` `E0704`）保留独立跟进 |

---

## 7. 实施拆分与批次收口

本提案分两步落地，直接衔接当前 `B-20261122-s2-wave1` 批次，**取消原 `S2.3-1c`**：

1. **第 1 步（重构 `S2.3-1b`：`T-20261123-s2-3-1b` 转为无品牌清理 + `@safe` 直访门控）**：
   - 同批切换四大真值源（`grammar/diag/attr/builtin-sync`）、受影响规范卷、编译器前端/语义/检查器与语料；
   - 实现 `@safe` 放行 `E0329`、`p03` `arena(mut)` 写权限修复、`E0322`、`E0328` 与 `D243`（`type_id.ts` 两处修复）；
   - 关闭现行暂停中的 `S2.3-1b` 决策单 Q2、`G-34`、`D244` 并归档 `P-34`。
2. **第 2 步（原 `S2.3-2`：`jrt` Arena 运行期实现）**：
   - 在 `jrt` 实现 `BumpArena`、全局 `ArenaTable`（`owner_domain` / `gen` / `borrow` / `pending`）、首块活跃 `mut` 集合、`ARENA_STALE_ACCESS`（携带 `(idx, gen)` 与 `@safe` 申明信息）、`FaultCode.ArenaStaleAccess`，并跑通 §5 全部 `jrt` 正反例与 T1～T7 运行期对抗验证。
3. **独立于本提案的基线遗留（不混入第 1 步）**：
   - `D245` 中的两处非品牌缺陷——`decl_rules.ts:702` 把 `@tls static` 与 `ThreadLocal<T>` 合并报 `E0713`（B2/B3）以及 `static shared(mutex) Doc` 漏报 `!Send` `E0704`（B4）——独立排单处理。

---

## 8. 回测反查（对照 `regression_catalog.md` §2）

按 [`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md) §2 反查本次改动触及的章节、公理、用例与回归项：

| 改动位置 | 对应公理 | 须回测的回归项与用例 |
| :--- | :--- | :--- |
| `next/00`（删 `Brand` / `ArenaArgs`、`RefCtor`、`TypeArg`） | 按改动的构造 | **E1**（文法同步）、**E4**（C1 门禁）、**E5**（解析器）、**E6**（词法器）、**E8**（打印往返）、**E12**、**E13**、**E14** |
| `next/04 §4.1、§4.2`（`@safe` 直访、KR、`E0328`） | **A4、A9、A10** | **E14**、35 号 A4/A9/A10 用例、29/31 号 C-02/C-03/C-10/C-58/C-59、`E0328` 语料 |
| `next/04 §4.4、§4.5、§6.2`（取消品牌与 kill 点、保留 `ArenaStorable`） | **A5、A11、A12、A15** | **E14**、**E25**；原 [04 号品牌推演](../tests/04_arena_brand_dry_run.md) 与 [16 号推演](../tests/16_abort_inventory_delta_dry_run.md) 16/D-2 涉及品牌与 `E0329` 的条目在本提案 §4.1 重推替换 |
| `next/01 §2.2、§4.1、§4.3`（删 `ContainsBrand` 与擦除表“品牌”行） | **A4、A12、A14**（含 K5 **J14**） | **E14**、**E25**、**E16**（`E0340` 语料）；K5 J14 随品牌撤出自然平凡成立（所有擦除载体均走运行期校验） |
| `next/08`（退役 7 码、更新 8 码、恢复 `ARENA_STALE_ACCESS`） | 按诊断归属 | **E2**（`diag-check`）、**E11**、**E16**（35 号与诊断语料）、**E29** |
| `next/09`（`@safe` 扩放行 `E0329`、删 `W0204`） | — | **E3**（`attr-check`）、`W0307` / `W0201` / `W0306` 语料 |
| `library/builtin/*.jni` / `next/10`（`FaultCode`、`ArenaError`、`arena.jni`） | **A1、A4、A12** | **E9**（语义与内建测试，含 `FaultCode` 枚举基线更新）、**E16**、**E25**、**E26**（`builtin-check`） |
| 跨卷规范示例与审计 | — | **E15**（`spec_audit.ts`，`next/04` 全部示例改写后须可干净解析） |

---

## 9. 待裁定项

| # | 议题 | 推荐方案 | 备选方案 |
| :-: | :--- | :--- | :--- |
| **Q1** | **总体方向：废除 Arena 品牌系统（`'a`），撤回 `P-34` 并取消 `S2.3-1c`** | **采纳**（全语言回归 0 个 `<'a>`，彻底清零 G1～G10） | 保留 `'a` 并按“甲 + 乙调用点根冻结”补齐 G1～G10 与 `P-34 v2` |
| **Q2** | **无 `@safe` 时直接访问 `arena` 指针的诊断级别** | **A（推荐）：保持编译错误 `E0329`**，由函数级/语句级 `@safe("理由")` 显式放行（强门禁，防止 AI 忽略警告引入隐式故障） | B：改为默认警告 `Wxxxx`，`@safe("...")` 纯消警 |
| **Q3** | **单函数内 L0 局部静态免检是否一并取消** | **A（推荐）：一并取消**（不维护前端 `ArenaKillTracker`，规则 100% 统一；消除留给 C99 后端优化器） | B：仅保留单块无分支/无调用的极简局部直访 |
| **Q4** | **失效运行期故障 `ARENA_STALE_ACCESS` 恢复为可恢复级并入 `FaultCode`** | **采纳**（`FaultCode.ArenaStaleAccess`，15→16 项；空指针与已销毁域统一触发，与 C15 一致） | 拆为 `ARENA_NULL_DEREF` 与 `ARENA_STALE_ACCESS` 两项 |
| **Q5** | **退役逃逸警告 `W0204`，仅保留局部必死硬错误 `E0322`** | **采纳**（无品牌是唯一正常形态，工厂函数与 `Document` 打包返回不再贴无意义逃逸 `@safe`；`E0322` 由 `@safe` 不可豁免） | 保留 `W0204`，所有返回/存储 `arena T` 均须贴 `@safe` |
| **Q6** | **7 个品牌诊断码按 `next/08 §5` 退役，且移除 `ArenaError.BrandMismatch`** | **采纳**（退役 `E0303`/`E0321`/`E0330`/`E0332`/`E0333`/`E0334`/`W0204`，码号永不复用） | — |
| **Q7** | **修复 `p03` 实测发现的 `val`/`var` 写权限偏差与 `D243`（`type_id.ts` 两处）并入 `S2.3-1b`** | **采纳**（严格落实 `next/04 §4.2`“写权限由 `arena(mut)` 类型承载，不按绑定 `val`/`var` 区分”，同步关闭 `D243`；`D245` 非品牌两项 B2/B4 另单修） | `D243` 单独开单 |

---

## 附录 A：独立评审

（待独立评审）

## 附录 B：拍板结论

（待拍板）
