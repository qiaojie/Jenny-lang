# P-35：废除 Arena 品牌系统（`'a`）与 `@safe` 运行期校验直访提案

- **编号：** P-35
- **状态：** **`v2` 定点复核不通过，待修订到 `v3`**（2026-11-23 `v1` 独立评审见[附录 A](#附录-a独立评审)：1 Blocker / 5 Major / 9 Minor；同日用户就 A-B1 给出说明见附录 A.4；`v2` 修订对账见[附录 C](#附录-cv2-修订对账表)；2026-11-24 定点复核见[附录 D](#附录-dv2-定点复核claude-acceptance2026-11-24)：1 Blocker / 1 Major / 3 Minor，Q8 侧表方案的前提有误；同日用户说明见 D.4，D-B1 改按 (ii) 补文本）
- **级别：** A 级语言变更（删减 next/00 `Brand` 文法与词法、改写 next/04 第四/五/六/十一/十二轮品牌条款、部分推翻 2026-10-26 abort 盘点 R8 与 P-07 §3.4 两条原则、扩充 next/09 `@safe` 放行 `E0329`、退役 7 个品牌与逃逸诊断码、恢复可恢复级运行期故障 `ARENA_STALE_ACCESS`）
- **来源：** `S2.3-1b` 品牌规则缺口集中复盘（`B-20261122-s2-wave1` 规则缺口汇总报告 G1～G10、台账 `D243`～`D246`、`G-34`）与用户 2026-11-23 战略取舍讨论（交接单 [`T-20261123-p35-v2-revision`](../../../handoff/T-20261123-p35-v2-revision.md)）
- **取代：** [`P-34`（带品牌参数的用户类型 `struct AstNode<'a>` 提案）](./arena_brand_parameterized_types_proposal.md)（本提案拍板后，`P-34` 撤回/归档，不再修订 `v2` 或开 `S2.3-1c`）
- **拍板前：** 不改现行规范、真值源、编译器、语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）

---

## 1. 动机、现状实测与被推翻裁定复核

### 1.1 为什么废除 Arena 品牌系统（`'a`）

在 `S2.3-1b`（品牌规则落地）第 0 步核对与 `P-34` 独立评审期间，Arena 静态品牌体系集中暴露出 **10 项规范缺口（G1～G10）**，其中 4 项为 **L0 健全性（UAF）缺口**：

1. **G1（kill 途径不完备与调用期存活证明缺失）**：现行第 25 条靠零散列举 kill 点，漏掉 `mut` 传入宿主整值重建（含泛型 `fn replace<T>(mut dst: T, own src: T)`，`D244`）与调用 `mut` 捕获域所有者的闭包；而节点类型 `AstNode<'a>` 的方法若要免传 `BumpArena<'a>`（P-34 B8），就必须再引入全语言级的“调用点隐式冻结所有者根”规则，否则触发 CE-1 / CE-2 纸面 UAF。若删去 B8、强制每个节点方法都显式传 `a: BumpArena<'a>`，则 `'a` 付出了接近 Rust 生命周期的语法复杂度却失去了主要书写便利。
2. **G2 / G3（品牌集合与类型擦除）**：规范从未形式定义 `Brands(v)` / `ContainsBrand`，混淆了“自由品牌”与“宿主封装品牌”；`copy` 捕获闭包（CE-3）与含品牌复合类型进 `dyn` / `heap fn` / `gc fn` / 冷 `Fiber`（CE-4）会丢失 kill 追踪，迫使全语言新增擦除载体禁令与泛型两阶段检查。
3. **G4（可别名/长寿路径）**：宿主处于 `gc` / `handle` / `@tls static` 时，读出嵌套品牌字段 `arena('x) AstNode<'x>` 无法通过简单展宽保证安全。
4. **G5～G10（语法与心智膨胀）**：为写出一棵最基础的 `AstNode` 树，语言被迫引入 `BumpArena<'a>`、`struct AstNode<'a>`、`impl<'a>`、`arena(mut, 'a)? AstNode<'a>`、`narrow_to()`、与 P-29 包形参 `...T` 混写顺序规则、存在性开箱品牌 `val r = d.root` 报 `E0311` 特例、多个新诊断码，且不同域的节点无法放进同一个 `Vec`（GhostCell 固有边界）。

归根结底：**为了静态省掉每次解引用一次 L1 命中非原子 `(owner_domain, gen)` 查表（理论估算 ~1–2 ns/次，目标值待 C99 原型实测），语言前端正在长出一套复杂度逼近 Rust 生命周期的静态品牌系统**，直接违背 Jenny“保 A（低心智负担）+ B（分层安全），C（零成本）降级为实现期优化目标”的总体取舍（[`lessons.md`](../../../rules/lessons.md) 第 1、3 条）。

### 1.2 核心替代方案：无品牌双轨（默认 `get()?` + `@safe` 运行期校验直访）

彻底去掉 `'a` 品牌后，单靠**纯 `get()?`**（现行第十一轮）虽然零 `<'a>`、100% 健全，但在 `Document`/AST 内部级联递归遍历时会把所有纯计算函数的签名染上 `! ArenaError`。

本提案采用**无品牌双轨访问**，在简化写法、控制签名污染与守住 L0 健全性之间重新平衡：

- **默认轨（显式 `get()` / `get_opt()` / `get_mut()`）**：无 `@safe` 时，直接访问 `arena` 指针报 **`E0329_ARENA_ACCESS_UNPROVEN`**，引导使用显式 `get()?` / `get_opt()` / `get_mut()?`（零隐式故障，适合边界接口与可能失效的弱观察）。
- **审计直访轨（函数级 / 语句级 `@safe("理由")`）**：在顶层已确认域存活（如 `Document` 内部私有遍历函数）处，用现行 `P-07 §3.4` 的函数级或语句级 `@safe("非空理由")` 显式放行 `E0329`，允许直接写 `p.kind`、`*p.text`、`p.children[i].parent = p`，**零 `<'a>` 且零 `! ArenaError` 签名污染**。
- **L0 内存安全绝不打折**：`@safe` **不关闭任何运行期检查**；其覆盖下的每次直接访问（含只读借用 `foo(*p)` / `p.m()`，按 R3 推荐方案入活跃只读侧表 `active_reads` 并持 `KR`，实现与 `heap`/`handle`/`gc` 一致的零拷贝原地借用与逐对象读写互斥）均先执行 `(owner_domain, gen)` 与非空校验，失配时触发确定性的可恢复级故障 **`ARENA_STALE_ACCESS`**（纳入 `FaultCode`，与数组越界 `INDEX_OUT_OF_BOUNDS`、写独占冲突 `RUNTIME_BORROW_VIOLATION` 同级；MVP 下无隔离单元，按 `core/04 §7.4` L471 终止进程），诊断事件附带 `(idx, gen)` 与对应 `@safe` 申明，**结构性不可能 UAF**。

### 1.3 现状实测

探针归档在 [`docs/tests/2026-11-23_p35_brandless_arena_probes/`](../../../tests/2026-11-23_p35_brandless_arena_probes/README.md)（作者探针 19 个 + 独立评审探针 `review/` 14 个），在新基线 `develop` = `701eb079`（含 `S2.3-1a`）下全部重跑，结果与 `5d45eb40` / `c20c9d41` 逐行一致：

| 探针 | 写法要点 | 默认 | `--allow-vnext` | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| `p01_get_explicit` | 无品牌 `AstNode` + `get()?` + `@safe` 消 `W0306` | 零诊断 | 零诊断 | 默认轨现行已通 |
| `p02_safe_fn_direct_read` | `@safe("...")` 函数内 `p.kind`、`(*p.text).len()` | `E0329,W0307` | `E0329,W0307` | `@safe` 尚不放行 `E0329` |
| `p03_safe_fn_direct_mut` | `@safe("...")` 函数内 `p: arena(mut) AstNode` 写 `p.children[i].parent = p` | `E0106,E0329,W0307` | `E0106,E0329,W0307` | **独立缺陷 `D246`**：经 `review/v01`～`v03c` 核实，根因是可变性检查在 arena 切片下标路径中间段推不出类型、按保守只读失败关闭，与 `val`/`var` 及品牌无关（`v01` 只读形参单字段写不报 `E0106`，`v03b` `mut s` / `v03c` `var s` 写切片元素同样报 `E0106`） |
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

另：独立评审 14 个探针（`review/run_review_probes.mjs`，`develop` @ `701eb079` `--allow-vnext`）重跑全部一致，关键事实：`cx01` 报 `W0204,E0329`（验证只读方法调用 `p.m()` 必须定明运行期语义）；`v05`（`p.k()`）与 `v06`（`(*p).k()`）均报 `E0329,W0307`；`v08`/`v09` 均报 `E0515`（现行编译器无论是否带品牌均未开放 `Hash`）；`v10` 报 `E0202`（现行已实现局部域派生借用与 `drop a` 冲突检查）。

### 1.4 被推翻裁定的复核（A-B1）

本提案明确**部分推翻两项既有用户裁定**。按铁律 1 与铁律 8 纪律，此处原文引出原裁定及其理由，并说明在“废除品牌”这一新前提下推翻的依据：

#### 裁定一：2026-10-26 abort 盘点 R8 / Q8（第十一轮）

- **原裁定原文**（[`abort_inventory_and_alternatives.md`](../../../plan/archive/abort_inventory_and_alternatives.md) §2.5 L133、L135、L149、L155 与 §3 Q8 L211）：
  - 用户原话（L133）：“第 8 项可以修改一下，`arena T` 语义上是个可空的指针，解引用前需要检查有效性，或者使用者先判断有效性后拿到一个非空的引用。”
  - 推演总口径（L135）：“失效是 `arena T` / 句柄表的**正常状态**，不是程序缺陷；把隐式检查后 abort 改为显式检查、失败返回错误。”
  - R8 关键前提（L149、L155）：“品牌或宿主同寿能证明域存活时（§4.5 消除条件），编译器允许直接 `node.name`，不插检查也不要求 `get()`……代价（A）：AST / IR 遍历代码的每次未证明访问都要写 `get()?`，函数签名多一个 `! ArenaError`。缓解靠品牌：典型的 `Document` 模式（宿主持 `BumpArena<'a>`，节点字段是 `arena('a) Node`）在宿主存活时全部可静态免检。”
  - Q8（L211）：“采纳方向（用户提出），先推演品牌免检的覆盖面。”
  - 现行落地：`ARENA_STALE_ACCESS` 退役（`next/08 §4` L217、`next/04 §4.1` L344）；`next/04 §4.3` L398 子原则 2 由“证明不了就隐式留运行期检查”改为报 `E0329`。
- **为什么现在可以部分推翻**：
  1. **R8 依赖的品牌免检前提已撤销**：用户 2026-11-23 说明（[附录 A.4](#a4-用户说明2026-11-23评审后) 原话）：“arena 之前主要由品牌免检来承载访问，现在去掉品牌之后每次访问都要求用户做可空检查，代码会显得繁琐，所以改成由运行期检查来简化写法；`@safe` 申明是用来提示使用者如何正确使用、避免运行期错误。”
  2. **违反 `@safe` 申明属于程序缺陷，与现行保留故障同类**：不写 `@safe` 时，直接访问仍按 R8 报 `E0329`；只有用户主动写明 `@safe("存活理由")` 断言此处域存活且非空，才启用运行期校验直访。违反该使用条件属于程序逻辑错误，与 `INDEX_OUT_OF_BOUNDS`、`CONTRACT_VIOLATION` 同类——后者在 abort 盘点 §2.3 L121 正是以“程序逻辑错误；已有或可有不 abort 的写法（`get_opt`、`requires ... else E`）”为由保留的。
  3. **零故障替代写法完备**：凡不接受运行期故障或面向不可信/可能失效引用的代码，仍可直接写 `get()?` / `get_opt()` / `get_mut()?` 走 `ArenaError.Invalid`。
  4. **MVP 下终止进程（明确告知后果）**：按 `core/04 §7.4` L471，“MVP：只有根域，没有隔离单元，可恢复故障一律按致命处置（终止进程）”。因此 `@safe` 直访在 MVP 下遇空或失效指针即终止进程（与原 abort 同果），vNext 下在发布配置 `panic = contain` 隔离拆除所属域；**用户已于 2026-11-23 表示接受这一后果**（见交接单“用户已定”第 3 点）。

#### 裁定二：P-07 §3.4（2026-11-02 拍板，2026-11-22 合入）

- **原裁定原文**（[`P-07 §3.4`](./compile_time_spin_and_syntax_tail_proposal.md) L292、L304 与 [`next/09`](../next/09_attributes_registry.md) L27）：
  - P-07 §3.4 L292：“不涉及 C，标注不影响代码生成和运行期检查。”
  - P-07 §3.4.1 L304：“可消除的集合是封闭的，在 next/08 的警告行上标明，新增警告默认不可消除。`@safe` 不影响任何错误诊断，比如 `E0322`、`E0202`。”
  - `next/09` L27：“不豁免任何错误诊断（`E0202`/`E0227`/`E0322`/`E0335` 等）与其他警告。”
- **部分推翻后的精确改写口径**：
  - 将 `@safe` 的定位统一为“**使用条件申明**”：既可消除封闭集内“编译器证不出”的警告（`W0201`、`W0306`），亦作为**唯一受控例外**放行 `E0329_ARENA_ACCESS_UNPROVEN`（选择“带运行期 `(owner_domain, gen)` 校验的直访 + 失配报 `ARENA_STALE_ACCESS`”）；
  - P-07 §3.4 与 `next/09` 的铁律改写为：**“除 `E0329` 外不影响任何错误诊断”**（`E0202`、`E0216`、`E0227`、`E0322`、`E0324`、`E0325`、`E0327`、`E0328`、`E0335` 等一切其他错误仍绝对不可豁免）；且 `@safe` 依然**绝不关闭任何运行期检查**，不打开 UB。

---

## 2. A / B / C 三角取舍

按 [`lessons.md`](../../../rules/lessons.md) 第 1 条与 [`design_principles.md`](../../../rules/design_principles.md)，本提案在三者间明确取舍（含收益与如实列出的代价）：

| 维度 | 取舍、收益与已接受的代价 |
| :--- | :--- |
| **A（AI / 人类心智负担）— 净受益（保），伴明确局部代价** | **收益**：全语言彻底回到 **0 个 `<'a>`**（取消 `next/00 §9` 第 2 条的唯一 `<'a>` 受控例外）。结构体、枚举、`impl`、容器、`dyn`、闭包、`gc`、`handle`、`typeid` 对 `arena` 零特殊规则；`@safe("...")` 复用现行属性零新语法，避免 AST 级联遍历被 `! ArenaError` 染红。默认轨与 `handle` 同用显式 `get()?`，但两者**不对称**：`handle` 无 `@safe` 直访通道（直访一律 `E0339`），而 `arena` 为 AST/IR 高频访问额外提供 `@safe` 审计直访轨。<br>**已接受代价**：① 相比品牌体系下 `Document` 模式零标注直访，本提案下**每处直访（含 `n12` 中同函数刚分配的局部指针）都必须写 `@safe("...")` 或 `get()?`**（详见 Q2）；② **能力回退（A-M4）**：无品牌后全部 arena 指针按 `next/01 §1.2` L102/L107 走 C15 规范化 `Eq`（含失效后单调跳变例外）并禁 `Hash`/`Ord`（`v08`、`v09` 实测均报 `E0515`），AST/IR 的“节点 → 侧表”映射与去重集合不能直接以 `arena Node` 作 `HashMap`/`HashSet` 键（处置见 §9 Q9）。 |
| **B（分层 L0 安全性）— 显著强化（保），伴一项静态检出退让** | **收益**：取消静态存活免检（含品牌与单函数 L0 局部免检）后，**G1～G4 四项红色 UAF 漏洞结构性消失**。一切访问（含只读方法调用 `p.m()`，见 R3）均先走 `(owner_domain, gen)` 运行期校验；`@safe` 仅在显式申明使用条件后将失效报告方式由 `ArenaError.Invalid` 切换为可恢复级故障 `ARENA_STALE_ACCESS`（MVP 下终止进程），绝不打开 UB/UAF，也不豁免除 `E0329` 外的任何编译期错误。<br>**已接受代价（A-m9）**：**跨域链接失去原 `E0321` 的编译期静态检出**——把另一域的指针写入 `p.children[i].parent = q` 可以编译通过，若另一域提前销毁，错误推迟到后续访问该指针时才报 `Invalid` / `ARENA_STALE_ACCESS`，且报错点远离写入点。 |
| **C（运行期零成本）— 明确降级为实现期优化目标（让）** | 每次 `arena` 访问在语义层保留一次非空与全局表 `(owner_domain, gen)` 非原子比较（同一域表项热驻 L1，**理论估算 ~1–2 ns/次，目标值待阶段 2 C99 原型实测**）；只读借用（`foo(*p)` / `p.m()` / `p.get()?`）按 R3 推荐方案走首块头部非原子 `active_reads` 侧表 + `KR`（读-读不冲突，纯读热路径为 `mut_count == 0` 一次比较 + 栈顶 $O(1)$ push/pop，无原子指令与 OS 锁；单字段读取 `p.kind` 不入侧表、不加 `KR`、免整结构值拷贝）。未来 C99 后端可在**严格满足健全性前提的无中断区间内**（无非纯内建调用、无 `.await`、对可能含 `BumpArena` 的位置无 `drop`/赋值/`own`/`mut` 借出，详见 R2 与 `next/04 §9.2` 改写）经 CSE / LICM 消除同 `(idx, gen)` 的重复校验、嵌套 `KR` 与 `active_reads` 进出，不向语言类型系统转嫁复杂度。 |

---

## 3. 设计与完整语义

### 3.1 核心规则（R1～R6）

**R1　彻底移除 Arena 品牌系统。**
- 删除词法记号 `Brand`（`'Ident`）与全部品牌类型写法：`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a)? T`、`arena(mut, 'a)? T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`。
- **迁移友好诊断（A-m3）**：词法层在遇到 `'` 后紧跟标识符且其后不是 `'`（而非闭合字符字面量，对照 `review/v07_lexer_unterminated_char.jn`）时，仍报 `E0105`，但给出专门迁移提示（“Arena 品牌语法已由 P-35 移除，请删去 `'a`”），避免只报模糊的“未闭合的字符字面量”。
- `BumpArena` 与 5 种 Arena 胖指针（`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T`）均只有**唯一无品牌形态**，均内建 `null`（`idx = u32::MAX`）；外层叠加 `?`（如 `arena? T`、`arena? []T`、`arena(mut)? []T`）一律报 `E0331_REDUNDANT_ARENA_NULLABLE`（不再有 `arena('a)? T` 例外）。
- 删除 `narrow_to()` 方法与 `ArenaError.BrandMismatch` 变体；`ArenaError` 只保留 `Invalid`。
- 删除宿主结构体的品牌专属限制：同一 `struct` 允许持有多个 `BumpArena` 字段（废 `E0332`）；`BumpArena` 字段按普通 `UniqueMove` 字段走现行 `core/02` 规则，不再额外加“写一次三件套”（废 `E0333`）与“禁部分解构”（废 `E0334`）。
- 删除全语言对 `ContainsBrand(T)` 谓词的引用：`typeid<T>()` 仅禁止 `IsView(T)`（`E0340`），`typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()` 均合法（同步关闭台账 `D243` 的 `type_id.ts:183` 误报）。
- `next/01 §4.3` 擦除载体谓词封闭表删除“品牌”一行；`next/04 §4.5` 经 `gc` 路径的“品牌展宽”特例删除（已无品牌，全部路径天然一致）；`P-21 丙`（阶段 3 跨线程移交）中的品牌闭合措辞随阶段 3 实施时同步简化为无品牌形态。

**R2　取消单函数 L0 局部静态免检与 `ArenaKillTracker`，并规定后端消除健全性前提。**
- 取消 `next/04 §4.4` 的 L0 同作用域静态消除通道与 `§4.5` 的第 25 条 kill 点实例化溯源规则（不再要求前端追踪重绑定/覆写/`drop`/`mut` 传参/闭包调用的 kill 状态）。
- 在同一函数内刚通过 `new arena(a) T { ... }` 得到的局部指针，访问规则与跨函数传入的指针完全一致：要么用 `get()?`/`get_opt()`/`get_mut()?`，要么在 `@safe("...")` 下直接访问（与当前 `develop` 探针 `n12` 实测行为一致）。
- **后端消除的健全性前提（A-M3，写入 `next/04 §9.2` 取代原静态消除通道）**：校验指令合并/外提与嵌套 `KR` / `active_reads` 进出消除属于实现期优化（L2 目标），但**只允许发生在同时满足以下三条条件的连续区间内**，任一条不满足必须保守保留校验、`KR` 与侧表登记：
  1. 区间内**没有任何用户调用**（含函数、方法、闭包、`dyn`、析构钩子），只放行白名单中确定不可能销毁任何 `BumpArena` 的纯内建操作（算术、比较、`len`、切片索引/边界计算等）；
  2. 区间内**没有 `.await` 挂起点**；
  3. 区间内**对任何类型可能含 `BumpArena` 的位置（含未具化泛型形参、外部不透明类型或含它们的复合值），没有 `drop`、赋值/重绑定、`own` 移交或 `mut` 借出**。

**R3　双轨访问与 `@safe("理由")` 门控 `E0329`。**
- **默认轨（无 `@safe`）**：对任意无品牌 `arena` 胖指针执行以下 6 类直接访问时，一律报编译错误 **`E0329_ARENA_ACCESS_UNPROVEN`**，fix_recipe 同时给出两种路径：① 改写为显式 `get()?` / `get_opt()` / `get_mut()?`；② 在已确认域存活且非空时，在函数或语句上添加 `@safe("理由")` 启用运行期校验直访：
  1. 字段读取与字段写入（`p.f`、`p.f = v`）；
  2. 直接调目标类型 `T` 的只读或 `mut self` 实例方法（`p.m(...)` 或 `(*p).m(...)`，不含 `arena` 胖指针自身闭集内建方法 `get`/`get_opt`/`get_mut`/`set`/`eq`/`len`/`at`/`clone`）；
  3. 显式顶层解引用 `*p`（`arena T` → `T`、`arena str` → `str`、`arena []T` → `[]T`）与整值覆写 `*p = v`；
  4. 切片下标读写 `s[i]`、`s[i].f`、`s[i] = v`、`s[i].f = v` 与 `for x in s` 借用迭代；
  5. 以 `mut` 实参交出单对象或单元素路径（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`f(mut s[i].f)`）；
  6. 闭包 `mut` 捕获单对象或单元素路径（`fn[mut p.f]`、`fn[mut s[i]]`）。
  - *注*：仅读取胖指针本身元数据且不解引用底层块的操作——`s.len()`、`s[i..j]`（零拷贝子串/子切片）、`s.at(i)`（范围检查后构造子元素胖指针）、`p == q` / `p != null`（C15 胖指针身份比较）、`p.get()` / `p.get_opt()` / `p.get_mut()` / `p.set(v)`——**不触发 `E0329`，无需 `@safe`**。
- **审计直访轨（合法 `@safe("非空理由")` 覆盖下）**：
  - **作用域规则（沿用 `next/09` 与 `P-07 §3.4`，并明确闭包边界 A-m1）**：
    - 函数级 `@safe("...")`（仅允许附着在 `.jn` 有函数体的实现声明上，写在 `.jni` 报 `E0112`）覆盖该函数体内的全部语句；**对内部嵌套闭包体 `ClosureExpr.body`（待裁定 §9 Q10，推荐 (a)）**：与语句级一致，**不进入内部嵌套闭包体**（闭包可能逃逸到函数返回后执行，其存活条件与外围函数不同，闭包体内直访须自写语句级 `@safe`）；
    - 语句级 `@safe("...")` 仅允许附着在 6 类简单语句（`val`/`var`/赋值/`return`/`drop`/非 `if` 非 `match` 表达式语句），**不进入内部嵌套的 `ClosureExpr.body`**（探针 `n02`）；
    - 空标注 `@safe` 或空串 `@safe("")` 报 `E0112`（探针 `n03`）；
    - 覆盖范围内既未放行任何 `E0329`，也未消除任何可消警告（`W0201` / `W0306`）时，报 **`W0307_UNUSED_SAFE_ATTR`**（探针 `n04`）。
  - **运行期语义（L0 兜底绝不关闭）**：
    - 放行上述 6 类直接访问，**每处访问均先按 `next/04 §4.1` 校验 `x.idx != u32::MAX && entry.owner_domain == current_domain && entry.gen == x.gen`**；
    - 校验失败触发可恢复级运行期故障 **`ARENA_STALE_ACCESS`**（纳入 `FaultCode.ArenaStaleAccess`；MVP 无隔离单元，按 `core/04 §7.4` L471 终止进程；诊断事件携带逻辑点位、`(idx, gen)` 与所处 `@safe` 申明的位置和理由；若为 `null` 则注记 `idx = null`）；
    - **只读访问、只读借用与只读方法调用（A-M1，待裁定 §9 Q8，推荐 (a) 只读借用入侧表）**：
      - **侧表结构扩展（`next/04 §3.1` 首块头部 `JnArenaHeader`）**：在现有活跃 `mut` 集合 `active_muts` 旁增设非原子 **`active_reads`** 活跃只读借用侧表（按根对象首地址 `void* obj` 登记，默认头内联小栈如 16 槽、深递归溢出扩容，超过阈值如 32 项切小哈希表防止边读边写线性退化），并附极小的活跃切片区间表 `active_slice_reads`（记录 `(ptr, byte_len)`，无活跃切片视图借用时 `slice_read_count == 0` 零开销），仍保持对象本体零对象头与 bump 分配；
      - **四类只读借用入口（零拷贝原地借用，与 `heap`/`handle`/`gc` 心智一致）**：① 只读 `self` 方法调用 `p.m(...)` / `(*p).m(...)`（`@safe` 下允许点号穿透，无 `@safe` 均报 `E0329`，与 `review/v05`/`v06` 实测一致）；② 只读形参实参 `foo(*p)`；③ 显式局部只读借用绑定 `val r = p.get()?`（与 `val g = p.get_mut()?` 完全对称，离开作用域自动退表；若直接流入 `return p.get()?` 等值位则拷贝 `TrivialCopy` 后立即退表）；④ 视图借用 `*s` / `for x in s` / `s.get()?`（`arena str` / `arena []T`，登记切片区间并持 `KR`，派生视图逃出函数报 `E0328`）。进入序列：校验 `(owner_domain, gen)` 与非空 → 查 `borrow < u32::MAX` → **仅查 `active_muts`**（读-读不冲突，无需扫 `active_reads`；`mut_count == 0` 为 1 条快路径比较，命中报 `RUNTIME_BORROW_VIOLATION`）→ 将 `p.obj` 压入 `active_reads`（或切片区间入 `active_slice_reads`）并 `KR++` → 直接传 8B 指针；退出严格逆序（同步调用 99% LIFO 栈顶 $O(1)$ 弹出，跨 `.await` 乱序按值摘除，再 `KR--`，归零且 `pending == 1` 时延迟释放旧块）。由此同时关闭 `cx01` 销毁宿主 UAF（§4.1 T12）与回调写同对象破坏 `T?`/`enum` 窄化漏洞（§4.1 T12b），且支持同域“读着节点 A、同时改写无关节点 B”，并允许进入只读借用后的 `self.opt` / `param.opt` / `r.opt` 照常可空窄化；
      - **单字段读取 `p.f`**：不入 `active_reads`、不持 `KR`；校验 `(owner_domain, gen)` 后，若 `mut_count > 0` 查 `p.obj ∉ active_muts`（命中报 `RUNTIME_BORROW_VIOLATION`），直接按偏移加载单个字段；
      - **一般右值拷贝位置**：`val v: T = *p`、`return *p`、字段初值与 `p.get_opt()` 严格对齐 `core/02 §2.3.1` 第 4 条（与 `heap`/`borrow` 一致）——校验并过 `mut_count` 读检查后按位复制得独立 `TrivialCopy` 值 `T`，不持借用；
      - **统一 `E0216` / `E0329` 边界**：普通值/实参位置（如 `take(p)` 传 `: T`、`take(p.text)` 传 `: str`）仍须显式写 `*p` / `p.get()?`，否则报 `E0216`；方法接收者位置优先匹配胖指针闭集内建方法，其余目标类型 `T` 的方法在 `@safe` 下直接穿透、无 `@safe` 报 `E0329`（同步修订 `next/04 §4.2` L351 与 `core/02 §2.3`）；
      - *备选*：按位副本调用（不持 `KR`、无 `active_reads`）与域级读写锁详见 §9 Q8；
    - **可写访问（与 `active_reads` 协同实现逐对象读写互斥）**：写字段、写元素、`*p = v`、`mut self` 方法、`mut` 实参、`mut` 捕获沿用 `next/04 §4.2` 6 类封闭写独占协议（写权限由 `arena(mut)` 类型承载，不按绑定 `val`/`var` 区分；单对象/单元素 1～4 类入 `active_muts` 并持 `KR`），并将进入检查与第 6 类单次写检查点快路径统一扩为 `mut_count == 0 && read_count == 0 && slice_read_count == 0`——非零时同时检查目标地址不在 `active_muts`、`active_reads` 及不落入 `active_slice_reads` 区间，命中即先于写入报 `RUNTIME_BORROW_VIOLATION`；同时在第 1 步修复 `D246`（可变性检查在 arena 切片下标路径中间段推不出类型而误报 `E0106`，见 `p03`、`review/v02`～`v03c`）；
    - 整段可写切片 `arena(mut) []T` 经 `*s` 或 `for` 借出只读视图时，按 `next/04 §6.6` 产生 `W0306`，同一覆盖范围的 `@safe` 可同时满足 `E0329` 放行与 `W0306` 消警。
  - **永不豁免的编译期错误（`@safe` 绝对边界）**：
    - `E0216`（普通值/实参位置的隐式脱壳：即使在 `@safe` 下，把 `arena T` / `arena str` / `arena []T` 传给 `: T` / `: str` / `: []T` 仍须显式写 `*p`，探针 `n10`）；
    - `E0322`（返回或外存当前函数局部 `BumpArena` 的必然失效产物，探针 `n05`）；
    - `E0324`（经只读 `arena T` / `arena []T` 写入或调 `mut self`，探针 `n06`）；
    - `E0325`（从平凡对象取内联视图，或把整段可写切片以 `mut` 交出）；
    - `E0327` / `E0515`（不满足 `ArenaStorable`）；
    - `E0328`（从 arena 派生的视图逃出函数，探针 `n07`）；
    - 可空窄化禁令（A-m5）：经 `arena` 胖指针字段路径（`if p.opt != null`）与切片下标路径（`s[i].opt`）**永不开放可空窄化**，使用处按 `T?` 报 **`E0345`**（同步修改 `next/04 §4.2` L360 第 ① 类原记 `E0329` 的表述，防止 `@safe` 放行 `E0329` 时字面上误放行窄化禁令；探针 `n11`；需要窄化时进入已登记侧表的借用绑定 `val r = p.get()?` / `val g = p.get_mut()?`、在只读/可变方法体内经 `self.opt` 访问，或先拷贝到局部值 `val v: T = *p`）。

**R4　退役逃逸警告 `W0204`，封闭定义保留的局部域产物溯源（`E0322` 与 `E0202`，A-M2）。**
- **退役 `W0204`**：废除 `'a` 后，无品牌 `arena` 胖指针是唯一正常形态；将 `arena` 胖指针（或含它的结构体/容器）经 `return` 返回、存入 `Document` 字段、存入堆/`gc`/容器、被闭包捕获，不再报 `W0204`（`W0204` 按 `next/08 §5` 退役，不复用码号）。
- **明确区分“取消的 kill 点消除”与“保留的局部域产物溯源”**：
  - 取消的是用于**静态免除运行期检查**的 kill 点实例化溯源（R2）；
  - 保留的是单函数内的**局部域产物溯源**，定位为 **lint 级编译期防呆规则**（健全性由运行期 100% 保证：**允许漏报，不允许误报**）。
- **封闭定义（局部域产物溯源）**：
  1. **来源**：当前函数局部拥有的绑定 `a: BumpArena`（非形参）上直接产出的 `new arena(a) ...`、`a.alloc_str(...)`、`a.alloc_slice(...)`、`a.alloc_slice_fill(...)`、`a.alloc_slice_mut(...)`、`a.empty_slice()`；
  2. **传播范围**：仅在当前函数内经**局部绑定复制/赋值**、**局部 `struct` / 元组 / 数组字面量字段**传播；**不跨函数调用**（如 `p05` 中 `make_node(a, src)` 返回的指针与 `a` 无静态关联）、**不跨容器存取**（如 `Vec.push`）；
  3. **`E0322` 判定（`@safe` 不可豁免）**：携带局部域 `a` 标记的产物到达 `return` 或写入比当前函数长寿的位置（外部 `mut` 形参、堆/`gc`/外部容器、逃逸闭包捕获），且 `a` 在当前函数出口必然析构（未被 `own a` 移交出函数）时，报 `E0322`。**打包移出豁免**：当 `a` 随复合值打包移交出函数（如 `return Document { arena: own a, root: r }` 或 `val d = Document { arena: own a, root: r }; return d`）或经 `own a` 移出当前函数时，域并未在出口必然销毁，不报 `E0322`（探针 `p05`）；
  4. **arena 情形 `E0202` 的去留（保留）**：保留 `next/04 §4.2` L385 的单函数词法冲突拒绝（`review/v10_e0202_local_owner_drop.jn` 现行已实测报 `E0202`）——同一函数内经上述局部 `a` 产物派生的视图或借用绑定（`get()`/`get_mut()`/`@safe *s`）存活期间，直接对局部所有者 `a` 执行 `drop` / 重绑定 / 覆写时报 `E0202`；无法局部溯源（如跨调用）的情形由第 45 条运行期延迟释放兜底。

**R5　诊断码、属性与内建蓝图收口。**
- **退役编译期码（共 7 码，状态改 `退役`，全名入 `next/08 §3`，码号永不复用）**：
  - `E0303_BRAND_OUTSIDE_BUMPARENA`
  - `E0321_BRAND_MISMATCH`
  - `E0330_ARENA_NARROW_REQUIRES_CALL`
  - `E0332_MULTIPLE_BRAND_FIELDS`
  - `E0333_BRAND_HOST_ARENA_FIELD_WRITE`
  - `E0334_BRAND_HOST_PARTIAL_DESTRUCTURE`
  - `W0204_ARENA_ESCAPE`
- **修订既有码（含 A-m4 补齐项）**：`E0301`、`E0304`、`E0322`、`E0329`、`E0331`、`E0340`、`E0216`、`E0325`、`E0345`、`W0306`、`W0307`（清理全部品牌与 `W0204` 措辞；`E0329` 补 `@safe` 放行指引；`W0307` 将“放行 `E0329`”纳入有效使用）。
- **修订 `next/09` `@safe` 登记行**：作用列改为“显式申明使用条件与安全理由：① 消除封闭集合内警告（`W0201` 句柄 guard 逃逸、`W0306` `arena(mut) []T` 窄化/取视图）；② 放行 `E0329_ARENA_ACCESS_UNPROVEN`（启用 Arena 指针的运行期校验直访，失效触发可恢复故障 `ARENA_STALE_ACCESS`，MVP 下终止进程）；除 `E0329` 外不豁免任何错误诊断（`E0202`/`E0216`/`E0227`/`E0322`/`E0324`/`E0325`/`E0328`/`E0335` 等）与其他警告；覆盖范围内既无上述警告也无 `E0329` 放行时报 `W0307`；闭包体边界按 §9 Q10 拍板结果写明”。
- **恢复运行期故障与内建枚举**：
  - `next/08 §4`：`ARENA_STALE_ACCESS` 由 `退役` 恢复为 **`可恢复` / `vnext`**（定义处 `next/04 §4.1`；触发：`@safe` 直接访问空或已销毁/归属域不匹配的 `arena` 胖指针；MVP 按 `core/04 §7.4` 终止进程）；
  - `library/builtin/marker.jni`：`FaultCode` 新增变体 `ArenaStaleAccess`（总计 16 项），`core/04 §7.5` 同步更新；
  - `library/builtin/domains.jni`：`ArenaError` 移除 `BrandMismatch` 变体；
  - `library/builtin/arena.jni`：清理文档表中所有品牌形态（`BumpArena<'a>`、`arena('a) T`、`narrow_to` 等）说明。

**R6　`new arena(a) ...` 声明处类型可见性（`next/00 §2.1`）。**
- 取消品牌化结果后，所有 `new arena(a) T { ... }` 的结果类型恒为 `arena(mut) T`（可由 `new arena(a) T` 本身在声明行直接看出），统一满足 `next/00 §2.1` 规则一第 5 条（L203）免标注条件，删除“品牌化结果必须标注”的特例。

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

同步删除产生式 `ArenaArgs` 与词法项 `Brand = "'" , Ident`；词法层在遇 `'` + 标识符 + 非 `'` 时按 R1 报 `E0105` 并附 P-35 迁移提示（A-m3）。`next/00 §9` 第 2 条恢复为无例外的“严禁 `view struct` 与 `<'a>` 生命周期标注”。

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

// 默认轨：对外容错接口，显式 ArenaError，无须 @safe
pub fn root_kind(doc: Document) -> i64 ! ArenaError {
    val n: AstNode = doc.root.get()?
    return n.kind
}

// @safe 审计直访轨：Document 内部级联遍历，零 <'a>、零 ! ArenaError、运行期校验兜底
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

### 4.1 对原 G1～G4 及评审反例（含 `cx01`）的纸面推演

> 口径：以下涉及 `@safe` 放行 `E0329` 与 `jrt` 运行期 `BumpArena` 的推演均为**纸面推演**（当前 `jrt` 尚无 `BumpArena`，随 `S2.3-2` 落地实跑）。

| 编号 | 对抗场景 | 原品牌体系 / 缺口后果 | 本提案（无品牌 + `@safe` 运行期校验 + R3 侧表只读借用）推演结论 |
| :---: | :--- | :--- | :--- |
| **T1** | `D244`：泛型 `replace<T>(mut dst: T, own src: T)` 重建宿主后读 `r.kind` | 🔴 纸面 UAF | **成立（安全）**：旧域析构时表项 `gen++`；之后 `r.get()?` 返回 `ArenaError.Invalid`，`@safe` 下 `r.kind` 校验 `entry.gen != r.gen` 先于读块触发 `ARENA_STALE_ACCESS` |
| **T2** | CE-1：`n.peek(mut self)` 方法内重建宿主后读 `*self.text` | 🔴 纸面 UAF | **成立（安全）**：重建宿主触发 `gen++`；随后 `*self.text` 校验失败触发 `ARENA_STALE_ACCESS`；若之前已借出 `str` 视图持 `KR`，旧块延迟到视图释放后再回收（第 45 条），无 UAF |
| **T3** | CE-2：`fn[mut a]() { a = BumpArena.new(64) }` 闭包重绑后访问 `p.kind` | 🔴 纸面 UAF | **成立（安全）**：重绑旧 `a` 触发 `gen++`；随后访问 `p` 必检 `gen` 失配（`Invalid` 或 `ARENA_STALE_ACCESS`） |
| **T4** | CE-3：`val c = fn[copy n]() { ... }; drop a; c()` 闭包 `copy` 捕获 | 🔴 纸面 UAF | **成立（安全）**：`drop a` 触发 `gen++`；调用 `c()` 时每次解引用必过表项校验 |
| **T5** | CE-4：`Pair<AstNode>` 擦除进 `dyn Tr` 后 `drop a; d.m()` | 🔴 纸面 UAF | **成立（安全）**：`vtable` 内的 `m()` 同样带运行期 `(owner_domain, gen)` 校验，不再有免检机器码 |
| **T6** | A-M1（P-34）：`gc` 对象内联 `Document`，经别名替换后读 `g.doc.root` 再访问子节点 | 🔴 嵌套品牌 UAF | **成立（安全）**：无品牌概念，读取 `g.doc.root` 及递归访问子节点每层均走 `(owner_domain, gen)` 校验 |
| **T7** | `D245`：`@tls static` 域结束逆序析构后访问 | 🔴 悬垂 | **成立（安全）**：已析构的 `BumpArena` 已 `gen++`（且域结束封闭期访问 `@tls` 自身报 `DOMAIN_SEALED_ACCESS`），残留胖指针访问得 `Invalid` / `ARENA_STALE_ACCESS` |
| **T8** | `@safe` 下并发别名写：`if p.opt != null { alias_write(); return p.opt }` | 潜在窄化 UB | **成立（安全）**：R3 与 `next/04 §4.2`（A-m5 改码后）保持经 arena 胖指针字段路径永不开放可空窄化（编译期 `E0345`，探针 `n11`） |
| **T9** | `@safe` 下派生视图逃逸：`return *p.text` | 视图悬垂 | **成立（安全）**：`@safe` 不豁免 `E0328`，编译期拒绝（探针 `n07`） |
| **T10** | `@safe` 下局部域逃逸：`var a = BumpArena.new(64); return new arena(a) Node { ... }` | 必败指针逃逸 | **成立（安全）**：`@safe` 不豁免 `E0322`（R4 局部域产物溯源），编译期拒绝（探针 `n05`） |
| **T11** | 语句级 `@safe` 包裹含闭包语句：`@safe("...") val c = fn[copy p]() { return p.kind }` | 误扩大审计范围 | **成立（安全）**：沿用 `P-07 §3.4.3`，语句级 `@safe` 排除内部 `ClosureExpr.body`，闭包体内 `p.kind` 仍报 `E0329`（探针 `n02`） |
| **T12** | **A-M1 评审反例 `review/cx01_ro_method_kill.jn`（纸面反例）**：`@safe` 函数中 `val p = d.root; return p.peek(fn[mut d]() { d = make_doc() })`，`peek(self, f)` 先调 `f()` 再读 `(*self.text).len()` | 若 `self` 直指块内存且不持 `KR`：`f()` 释放旧块后读 `self.text` 胖指针本身即为 🔴 UAF | **成立（安全）**：按 R3 推荐方案 (a)，`p.peek(...)` 进入前先校验 `p` 并过 `active_muts` 检查，将 `p.obj` 压入 `active_reads` 且 `KR++`，传 8B 指针作 `self`；`f()` 重建 `d` 使旧域 `gen++`、标 `pending = 1`（因 `KR > 0` 旧块延迟至 `peek` 返回后再释放）；随后 `peek` 读取 `self.text` 内存完好无 UAF，对 `*self.text` 执行 `(owner_domain, gen)` 校验时检出旧 `gen` 失配，确定性触发 `ARENA_STALE_ACCESS`（退栈时 LIFO 摘除 `active_reads` 并 `KR--` 归零释放旧块）；若改选备选 (b) 按位副本调用同样无 UAF |
| **T12b** | **纸面反例（只读方法内回调经别名写同对象破坏 `T?` / `enum` 窄化）**：`struct Leaf { opt: i64? }`，`ro.check(fn[mut d]() { d.root.opt = null })`，`check(self, f)` 内 `if self.opt != null { f(); return self.opt }` | 若仅沿用 `next/04` L382“持 `KR` 延迟释放但不拦截同对象写入”：`f()` 可在 `self.opt` 窄化区间内把同对象改写为 `null`（或换 `enum` 变体），🔴 破坏窄化与只读借用不变式 | **成立（安全）**：按 R3 推荐方案 (a)，进入 `ro.check(...)` 时 `ro.obj` 已登记入 `active_reads`；`f()` 试图执行 `d.root.opt = null` 时，写检查点查得 `read_count > 0` 且 `d.root.obj ∈ active_reads`，在覆盖内存前确定性触发 `RUNTIME_BORROW_VIOLATION`；与此同时，若 `f()` 改写的是同域**另一个**无关节点 `other.opt = null`（`other.obj ∉ active_reads`），则合法放行不误杀 |

### 4.2 四张正交微矩阵（无品牌形态全检，防边界盲区）

> 注：本提案不新增类型构造器，但为杜绝边界遗漏，补齐全部四张正交微矩阵及 `jrt` 检出方式。

#### 矩阵 1：`arena` 构造器 × 参数三态 × 接收者穿透

| 形态 | 只读形参 `x: T` | `mut` 形参 `mut x: T` | `own` 形参 `own x: T` | 方法接收者穿透与脱壳（A-M1 统一口径） | `jrt` 检出 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `arena T` / `arena(mut) T` | 按位复制传入（`TrivialCopy`）；写权限由 `arena(mut)` 类型携带，不要求绑定为 `var`/`mut` | 允许（**改写调用方的胖指针槽位**，不修改目标对象；A-m2） | 允许（`W0203` 多余 `own`，`TrivialCopy` 按位复制） | 普通值/实参位不自动脱壳（`E0216`；显式传 `foo(*p)` 入 `active_reads` + `KR` 零拷贝原地借用，一般右值拷贝位 `val v = *p` 按位复制）。方法接收者位优先解析胖指针闭集内建方法（`get`/`get_opt`/`get_mut`/`set`/`eq`/`clone`，无需 `@safe`）；目标类型 `T` 的方法在 `@safe` 下允许穿透 `p.m(...)`（等价于 `(*p).m(...)`，只读 `self` 入 `active_reads` + `KR` 零拷贝原地借用、`mut self` 入 `active_muts` + `KR`，`arena T` 调 `mut self` 报 `E0324`），无 `@safe` 均报 `E0329` | `gen` / `owner_domain` 失配报 `ARENA_STALE_ACCESS`；同对象读写/写写冲突报 `RUNTIME_BORROW_VIOLATION` |
| `arena str` | 按位复制 24B 胖指针 | 同上（改写调用方槽位） | 同上（`W0203`） | 普通值/实参位不自动脱壳（`E0216`）；内建 `len()`/`eq()`/`get()`/`get_opt()` 直接可用，转 `str` 须 `get()?` 或 `@safe` 下 `*s`（持 `KR`） | 失配报 `ArenaError.Invalid` / `ARENA_STALE_ACCESS`；`KR` 溢出报 `BORROW_COUNT_OVERFLOW` |
| `arena []T` / `arena(mut) []T` | 按位复制 24B 胖指针 | 同上（改写调用方槽位）；注意整段解引用视图 `*s` / `get_mut()?` 禁以 `mut` 交出（`E0325`） | 同上（`W0203`） | 普通值/实参位不自动脱壳（`E0216`）；内建 `len()`/`at(i)`/`eq()`/`get()`/`get_opt()`/`get_mut()` 直接可用，下标 `s[i]` 与 `*s` 须 `@safe`（否则 `E0329`） | `at(i)` / `s[i]` 越界报 `INDEX_OUT_OF_BOUNDS`；失效报 `ARENA_STALE_ACCESS`；活跃写冲突报 `RUNTIME_BORROW_VIOLATION` |

#### 矩阵 2：`arena` × 可空提升、`!` / `?` / `catch`、`dyn` 擦除、泛型与特化 `impl`

| 维度 | 规则 | `jrt` 检出 |
| :--- | :--- | :--- |
| 可空提升 `T → T?` | `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 均内建 `null`（`idx = u32::MAX`），禁止再套外层 `?`（`E0331`）；禁止内层 `T?`（`E0304`/`E0305`） | `null` 解引用与失效不可区分（C15）：`get()` 返回 `Invalid`，`@safe` 直访报 `ARENA_STALE_ACCESS` |
| 错误传播 `!` / `?` / `catch` | `get()` / `get_mut()` / `set()` 返回 `... ! ArenaError`（`Invalid`），常规 `?` / `catch` 传播；`ArenaError` 满足 `TrivialCopy ∧ Send`；`arena T` 本身 16B 且 `!Send`，禁作错误载荷（`E0217`）；`@safe` 直访不经错误通道，失配走可恢复故障（MVP 下终止进程） | `ArenaError.Invalid` 走结果通道；`ARENA_STALE_ACCESS` 走可恢复故障展开（MVP 终止进程；vNext 隔离拆除按 LIFO，拆除中再故障升格 `FAULT_DURING_TEARDOWN`） |
| `dyn` 擦除 | 无品牌 `arena` 指针或含 `arena` 字段的结构体**完全允许**擦除为栈 `dyn` / `heap dyn` / `gc dyn`（以及进 `heap fn` / `gc fn` / `Fiber`），不设任何品牌擦除禁令 | vtable 内的方法照常携带运行期校验，域销毁后调用触发 `Invalid` 或 `ARENA_STALE_ACCESS` |
| 泛型约束与特化 `impl` | 泛型形参进 `arena T` 须 `Boxable + ArenaStorable`，进 `arena []T` 须 `ArenaStorable`（`E0515`，P-33 §9 不变）；引用构造器自身不得作 `impl` 目标（`E0516`）；`struct AstNode` 无品牌形参，P-24 不相交特化与 `typeid` 零额外规则；`Hash`/`Ord` 禁止（`E0515`，见 §9 Q9） | 字典模式与单态化行为一致，无品牌实例膨胀问题 |

#### 矩阵 3：`arena` × 模式借用绑定、窄化锁、块出口寿命归属（`Locals(B)`）

| 维度 | 规则 | `jrt` 检出 |
| :--- | :--- | :--- |
| 模式借用绑定 | `arena` 胖指针自身为 `TrivialCopy`，`match` / `if is` / `for`（在 `Vec<arena T>` 上）按位复制不锁宿主；在 `@safe` 下对 `arena []T` 执行 `for x in s` 持 `KR` 并按元素按位复制（`ArenaStorable ⟹ TrivialCopy`） | `for` 期间 `KR > 0`，若域析构则触发第 45 条延迟释放，循环结束释放 `KR` 后再回收块 |
| 窄化锁 | `p != null` 仅是普通 C15 布尔判等（不改静态类型、不加窄化锁）；经 `arena` 胖指针字段路径（`p.opt`）与切片下标路径（`s[i].opt`）**永不开放可空窄化**（使用处按 `T?` 报 `E0345`，A-m5）；已登记入 `active_reads` 或 `active_muts` 侧表的单对象借用路径（`val r = p.get()?`、`val g = p.get_mut()?`、方法内 `self.opt`、形参 `param.opt`）照常窄化 | 若窄化期内别处试图写同对象，写检查点查得命中 `active_reads` / `active_muts` 先于写入报 `RUNTIME_BORROW_VIOLATION` |
| 块出口 `Locals(B)` | `arena` 胖指针本身非视图（`¬IsView`），可自由离开块与函数（除 R4 局部 `BumpArena` 必死报 `E0322`）；由 `get()` / `get_mut()` / `@safe *s` 派生的 `str`/`[]T` 视图及局部绑定来源为局部令牌 `{b}`，离开当前函数报 `E0328`，同函数内局部所有者 `drop`/重绑报 `E0202`（R4），块出口与作用域析构按 LIFO 释放 `KR` 与活跃借用登记项 | 退出严格逆序：先从 `active_reads` / `active_slice_reads` / `active_muts` 摘除对应项，再 `borrow--`，归零且 `pending == 1` 时释放块 |

#### 矩阵 4：跨模块同名异源、类型别名展开、包内外可见性

| 维度 | 规则 | `jrt` 检出 |
| :--- | :--- | :--- |
| 跨模块同名异源 | `a.Node` 与 `b.Node` 按全限定声明身份键区分，`arena a.Node` 与 `arena b.Node` 不兼容（`E0345`），无品牌 α-等价复杂度 | 类型检查已拦截，运行期不发生跨类型混淆 |
| 类型别名展开 | `type NodeRef = arena AstNode`、`type NodeSlice = arena(mut) []AstNode` 透明展开：`NodeRef?` 展开后仍报 `E0331`；经 `NodeRef` 直接访问仍按 `E0329` / `@safe` 规则检查；泛型别名 `type AP<T> = arena T` 实例化点按 `E0305`/`E0327`/`E0515` 检查（不变） | 展开后与直接写法生成完全一致的运行期校验代码 |
| 包内外可见性 | `@safe` 为 `实现` 类属性（`next/09 §3 第 6 条`），只写在 `.jn` 函数体上、不进 `.jni` 蓝图签名，不影响调用方可见性与 `jni_abi_hash`；配对 `.jni` / `.jn` 不再需要品牌名 α-归一化 | 运行期行为仅取决于 `.jn` 实现体内的校验指令 |

---

## 5. 正反例表

“现状”一栏取自 §1.3 新基线实测（`develop` @ `701eb079`，探针见 [`2026-11-23_p35_brandless_arena_probes/`](../../../tests/2026-11-23_p35_brandless_arena_probes/README.md) 与 [`review/`](../../../tests/2026-11-23_p35_brandless_arena_probes/review/)）。`jrt` 尚无 `BumpArena`（随 `S2.3-2` 实现），现状 `jrt` 均不可执行。

| # | 探针 / 写法 | 现状（检查器 / `jrt`） | 落地后（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| **P1** | `p01_get_explicit`（默认 `get()?` 遍历 + `@safe` 消 `W0306`） | 零诊断 / 不可执行 | 零诊断 / 正常返回求和结果（断言精确值） |
| **P2** | `p02_safe_fn_direct_read`（函数级 `@safe` 内 `p.kind`、`(*p.text).len()`） | `E0329,W0307` / 不可执行 | 零诊断 / 正常返回求和结果；若传入已销毁域的 `p`，触发 `ARENA_STALE_ACCESS` |
| **P3** | `p03_safe_fn_direct_mut`（函数级 `@safe` 内 `p: arena(mut) AstNode` 写 `p.children[i].parent = p`） | `E0106,E0329,W0307` / 不可执行 | 零诊断（修复 `D246` 后）/ 原地改写生效（断言子节点 `parent == p` 且 `inferred == p.kind`） |
| **P4** | `p04_safe_stmt_direct`（语句级 `@safe` 护单条 `val k: i64 = p.kind`） | `E0329,W0307` / 不可执行 | 零诊断 / 返回精确 `kind`；若 `p == null` 触发 `ARENA_STALE_ACCESS` |
| **P5** | `p05_doc_return_no_w0204`（不贴 `@safe` 返回 `Document` 与 `arena(mut) AstNode`） | `W0204` / 不可执行 | 零诊断（`W0204` 退役，打包 `own a` 入 `Document` 不误报 `E0322`）/ 返回后可正常 `get()?` 读出字段 |
| **P6** | `p06_dyn_closure_typeid`（两域节点同 `Vec`、`dyn` 擦除、`fn[copy p1]` 闭包、`typeid<Doc>()`） | `W0204,E0329,E0340,W0307` / 不可执行 | 零诊断（`@safe` 放行 `Wrap.k` 内 `E0329`，`typeid<Doc>()` 合法）/ 返回非零指纹，销毁其中一域后经 `dyn`/闭包访问该域触发 `ARENA_STALE_ACCESS` |
| **P7** | `p07_get_opt_null_check`（`get_opt()` 判空与失效兜底） | 零诊断 / 不可执行 | 零诊断 / 有效返回 `kind`，`null` 或域销毁后返回 `0` |
| **P8** | 语句级/函数级 `@safe` 同时放行 `E0329` 并消除 `W0306`（如 `(*p.children).len()`） | —（实施单补测） | 零诊断（不报 `W0307`）/ 正常返回长度 |
| **P9** | `review/v05_ro_method_direct`、`v06_ro_method_deref`（`@safe` 下 `p.k()` 与 `(*p).k()`） | `E0329,W0307` / 不可执行 | 零诊断（R3 方案 (a) 入 `active_reads` + `KR` 零拷贝原地借用）/ 正常返回精确值；配合 `review/cx01` 销毁旧域触发 `ARENA_STALE_ACCESS`（延迟释放无 UAF）；配合 T12b 回调写同对象报 `RUNTIME_BORROW_VIOLATION`，写同域不同节点合法放行 |
| **N1** | `n01_direct_without_safe`（无 `@safe` 直接读 `p.kind`） | `E0329` / — | `E0329`（提示改用 `get()?`/`get_opt()` 或加 `@safe("...")`）/ — |
| **N2** | `n02_safe_stmt_closure_escape`（语句级 `@safe` 不进入内部闭包体） | `E0329,W0307` / — | `E0329`（闭包体内拒绝，外层语句级 `@safe` 未使用报 `W0307`）/ — |
| **N3** | `n03_safe_empty_reason`（`@safe("")` 或 `@safe`） | `E0112,E0329` / — | `E0112`（且不放行 `E0329`）/ — |
| **N4** | `n04_unused_safe`（`@safe("...")` 下全用 `get()?` 无直访、无 `W0306`） | `W0307` / — | `W0307` / — |
| **N5** | `n05_local_arena_escape`（`@safe` 函数返回局部必死 `BumpArena` 的产物） | 零诊断 / — | `E0322`（R4 局部域产物溯源，`@safe` 不可豁免）/ — |
| **N6** | `n06_safe_readonly_write`（`@safe` 下写只读 `arena Node`） | `E0324,W0307` / — | `E0324`（`@safe` 不可豁免）/ — |
| **N7** | `n07_safe_view_escape`（`@safe` 下 `return *p.text`） | `E0207,E0329,W0307` / — | `E0328`（`@safe` 不可豁免）/ — |
| **N8** | `n08_brand_bumparena_removed`（`var a: BumpArena<'a> = ...`） | `E0109`（vnext 零诊断）/ — | `E0105`（默认与 vnext 均报文法错误，附 P-35 移除品牌迁移提示，A-m3）/ — |
| **N9** | `n09_brand_ref_removed`（`arena('a) Node` / `arena(mut, 'a) Node`） | `E0109`（vnext 零诊断）/ — | `E0105`（默认与 vnext 均报文法错误，附迁移提示）/ — |
| **N10** | `n10_safe_implicit_deref`（`@safe` 下 `take(p.text)` 漏写 `*`） | `E0216,E0329,W0307` / — | `E0216`（`@safe` 不可豁免）/ — |
| **N11** | `n11_safe_narrowing_forbidden`（`@safe` 下 `if p.opt != null { return p.opt }`） | `E0329,E0345,W0307` / — | `E0345`（经 arena 胖指针字段永不窄化，A-m5）/ — |
| **N12** | `n12_local_no_l0_bypass`（同函数刚 `new arena(a)` 出来直接 `p.kind`） | `E0329` / 不可执行 | `E0329`（无 L0 局部免检，须 `get()?` 或 `@safe`）/ — |
| **N13** | 写 `@safe("...")` 在 `.jni` 蓝图声明上 | —（已由 `next/09 §3` 规定 `E0112`） | `E0112` / — |
| **N14** | 写 `arena? Node` 或别名展开 `type R = arena Node; R?` | —（`S2.3-1a` 已报 `E0331`） | `E0331` / — |
| **N15** | 写 `p.narrow_to(doc)` | — | `E0339`（无此方法）/ — |
| **N16** | `review/v10_e0202_local_owner_drop`（同函数 `get()?` 视图存活时 `drop a`） | `E0202` / — | `E0202`（R4 保留局部域产物溯源）/ — |
| **N17** | `review/v08_hash_unbranded`（`arena Node` 作 `<K: Hash>` 实参） | `E0515` / — | `E0515`（若 Q9 选 (a)）/ — |

> 按 SOP §3 第 5 步，落地实施单须为关键反例（N1、N2、N5、N6、N7、N10、N11、N14、N16）补齐**类型别名展开、括号包裹与跨模块同构变体**，并在 `S2.3-2` 为 P2～P6、P9 及 T1～T7、T12、T12b 补齐 `jrt` 运行期故障与正常值断言测试（含开关优化差分测试）。

---

## 6. 落地触点清单

| 类别 | 位置 | 改动内容 |
| :--- | :--- | :--- |
| **真值源 1（文法）** | [`next/00`](../next/00_syntax_and_control_flow.md) §1.3、§1.7（L154～L155）、§1.7.1（L166 外层 `?` 合法表删 `arena('a)`、L175～L176、L184）、§2.1（L203）、§5.2、§9 第 2 条、附录 A | 移除 `Brand` 词法项、`ArenaArgs`、`TypeArg` 中的 `Brand` 分支；`RefCtor` 改为 `"arena" , [ "(" , "mut" , ")" ]`；清理 §1.7 / §1.7.1 / §2.1 全部品牌条款与外层 `?` 例外；§9 第 2 条恢复无 `<'a>` 例外；运行 `grammar-sync` |
| **真值源 2（诊断）** | [`next/08`](../next/08_diagnostics_registry.md) §2、§3、§4 | 退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`、`W0204`（全名入 §3）；更新 `E0301`、`E0304`、`E0322`、`E0329`、`E0331`、`E0340`、`E0216`、`E0325`、`E0345`、`W0306`、`W0307`（A-m4 补齐 `E0301`/`E0304`/`E0322`）；§4 恢复 `ARENA_STALE_ACCESS`（可恢复 / `vnext`）；运行 `diag-sync` |
| **真值源 3（属性）** | [`next/09`](../next/09_attributes_registry.md) §2 `@safe` 行 | 删 `W0204`，新增“放行 `E0329_ARENA_ACCESS_UNPROVEN`（运行期校验失效报可恢复故障 `ARENA_STALE_ACCESS`，MVP 下终止进程）”，改写为“除 `E0329` 外不豁免任何错误诊断”；按 §9 Q10 写明函数级 `@safe` 闭包体边界；同步 `W0307` 判定口径；运行 `attr-sync` |
| **真值源 4（内建）** | [`library/builtin/arena.jni`](../../../../library/builtin/arena.jni)、[`domains.jni`](../../../../library/builtin/domains.jni)、[`marker.jni`](../../../../library/builtin/marker.jni) | `arena.jni` 清理全部品牌措辞，若 Q8 采推荐 (a) 同步更新 `arena T.get` / `arena(mut) T.get` 说明为入 `active_reads` 局部只读借用绑定（与 `get_mut` 对称）；`domains.jni` 删 `ArenaError.BrandMismatch`；`marker.jni` `FaultCode` 增 `ArenaStaleAccess`（15→16）；运行 `builtin-sync`（同步 `next/10`、`builtins.gen.ts`、`builtins_ast.gen.ts`） |
| **核心与扩展规范卷** | [`next/04`](../next/04_arena.md) §0.1、§1.2、§1.3、§3.1、§4.1、§4.2（**L351、L360、L361**）、§4.3～§4.7、§5、§6.1、§6.5、§6.6、§9.2、附录 D | §0.1 新增第十三轮“废除 Arena 品牌系统与 `@safe` 运行期校验直访（P-35）”，对第四/五/六/十一/十二轮品牌与 R8 条款加 supersede 注记；§3.1 首块头部增非原子 `active_reads` 与 `active_slice_reads`（按 Q8 裁定）；§4.2 L351 按 R3 统一方法接收者穿透与侧表只读借用口径（A-M1）、L360 第 ① 类窄化禁令改码为 `E0345`（A-m5）、L361 删品牌 `Eq + Hash` 支；重写 §4.1、§4.3～§4.7、§5、§6.5、§6.6；**§9.2 改写为后端校验、`KR` 与侧表进出消除的三条健全性前提（A-M3）** |
| | [`core/00`](../core/00_memory_model.md)、[`core/01`](../core/01_types.md)、[`core/02`](../core/02_ownership_and_borrowing.md) **§2.3**、[`core/03`](../core/03_views_and_origin.md)、[`core/04`](../core/04_errors_and_effects.md) §7.5、[`core/05`](../core/05_storage_classes.md) | 清理品牌与 `ContainsBrand` 措辞；`core/02 §2.3` 同步 `arena` 接收者穿透与普通值位 `E0216` 边界（A-M1 / A-m4）；`core/04 §7.5` 补 `ARENA_STALE_ACCESS` 与 `FaultCode.ArenaStaleAccess`（15→16） |
| | [`next/01`](../next/01_traits_and_generics.md) §1.2、§2.2、§4.1、§4.3；[`next/02`](../next/02_concurrency_and_fiber.md) §5.1；[`next/03`](../next/03_gc_and_managed_heap.md)；[`next/05`](../next/05_handle_and_runtime_borrow.md)；[`P-07 §3.4`](./compile_time_spin_and_syntax_tail_proposal.md) | `next/01` 删 `ContainsBrand(T)` 与 §4.3“品牌”行、更新 `arena` 族 `Eq`/`Hash`（全无品牌 C15 `Eq`、禁 `Hash`）；`P-07 §3.4` 原则文字加注由 P-35 局部修订（“除 `E0329` 外不影响任何错误诊断”）；其余卷清理品牌旁注 |
| **编译器前端** | `lexer.ts`、`rd_parser.ts`、`surface_ast.ts`、`core/ast.ts`、`ast_printer.ts`、`blueprint_signature.ts`、`surface_terms.ts`、`type_terms.ts`、`syntax/types/`、`syntax/new_expr/`、`grammar/*` | 移除 `Brand` token、`TypeRef.brand` / `TypeArg` 品牌分支与打印/解析逻辑；在 `lexer.ts` 为 `'` + 标识符 + 非 `'` 增加 P-35 迁移提示（A-m3）；重新生成 grammar 表 |
| **编译器语义与检查** | `verify/safe_attr.ts`、`verify/arena/arena_typing.ts`、`verify/arena/arena_ownership.ts`、`verify/decl_check/*`、`verify/ownership_checker.ts`、`verify/type_wellformed.ts`、`sema/type_id.ts`、`backend/js/gen.ts` | ① `safe_attr.ts` 移除 `W0204`，支持在合法 `@safe` 作用域内放行 `E0329` 并计入 `used`（防误报 `W0307`），按 Q10 落实函数级闭包边界；② 修复 `D246`（arena 切片下标中间段类型推导，消除 `p03`/`v02`～`v03c` 误报 `E0106`），落实 `@safe` 下的成员/方法/下标/解引用/`for`/写检查（保留 `E0216`/`E0324`/`E0325`/`E0328`/`E0345` 窄化禁令）；③ 按 R4 封闭定义实现局部域产物溯源的 `E0322`（打包 `own a` 入 `Document` 不误报，`@safe` 不豁免）并保持 `E0202`（`v10`）；④ 关闭 `D243`（`type_id.ts` 去掉 `~brand` 误判、修正 `arena []T` 24B 布局） |
| **测试与语料** | `compiler/tests/spec_corpus/{E0303,E0321,E0322,E0329,E0330,E0332,E0333,E0334,W0204}`、`E0109-N18.jn`、`tests/{lexer,parser,c1_gate,diagnostics,sema}/`、`docs/design/specs/tests/regression_catalog.md` | 退役码语料按既有退役惯例归档/移除，补齐 §5 全部正反例与同构变体；更新 `regression_catalog.md` §1～§3 |
| **台账与提案索引** | `docs/ledger/spec_gap_ledger.md`（`G-34`）、`docs/ledger/compiler.md`（`D243`～`D246`、`T13`）、`docs/design/specs/proposal/README.md`、`P-34` | `G-34`、`D244` 随 P-35 落地关闭；`T13` 退役（无 `@safe` 报 `E0329` 转为正式规则）；`P-34` 标明“已由 P-35 取代撤回”；`D243`、`D246` 随 `S2.3-1b` 修复关闭 |

---

## 7. 实施拆分、批次收口与基线缺陷 B1～B6 去向

本提案分两步落地，直接衔接当前 `B-20261122-s2-wave1` 批次，**取消原 `S2.3-1c`**：

1. **第 1 步（重构 `S2.3-1b`：`T-20261123-s2-3-1b` 转为无品牌清理 + `@safe` 直访门控）**：
   - 同批切换四大真值源（`grammar/diag/attr/builtin-sync`）、受影响规范卷、编译器前端/语义/检查器与语料；
   - 实现 `@safe` 放行 `E0329`、R3 接收者穿透与只读借用语义（按 Q8 裁定）与 `D246` 修复、R4 局部域产物溯源（`E0322` + `E0202`）与 `D243` 修复，并退役 `T13`；
   - 关闭暂停中的 `S2.3-1b` 决策单 Q2、`G-34`、`D244` 并撤回归档 `P-34`。
2. **第 2 步（原 `S2.3-2`：`jrt` Arena 运行期实现与后续 C99 后端优化）**：
   - 在 `jrt` 实现 `BumpArena`、全局 `ArenaTable`（`owner_domain` / `gen` / `borrow` / `pending`）、首块活跃 `mut` 集合与活跃只读侧表（`active_reads` + `active_slice_reads`，按 Q8 裁定）、`ARENA_STALE_ACCESS`（携带 `(idx, gen)` 与 `@safe` 申明信息）、`FaultCode.ArenaStaleAccess`，跑通 §5 全部 `jrt` 正反例与 T1～T7、T12、T12b 运行期验证；
   - **差分测试（A-M3）**：`S2.3-2` 与阶段 4 C99 后端各自配一组“开启校验/`KR`/侧表消除 vs 关闭消除”的差分对抗测试（覆盖 `cx01`、`T12b`、`D244` 泛型 `replace<T>`、`fn[mut a]` 闭包重绑等场景），确保后端优化不违背 `next/04 §9.2` 三条健全性前提。
3. **原规则缺口报告中全部基线缺陷 B1～B6 的逐项去向（A-m6）**：

| 基线缺陷 | 内容 | 台账 | 去向 |
| :-: | :--- | :-: | :--- |
| **B1** | `sema/type_id.ts:183` 误拒无品牌 `typeid<BumpArena>()`（`E0340`）；`:512` 将 `arena []T` 误算为 16B（应 24B） | `D243` | 并入第 1 步（`S2.3-1b`）修复关闭（§9 Q7） |
| **B2** | `decl_rules.ts:702` 把 `@tls static` 与 `ThreadLocal<T>` 合并报 `E0713`（与 `next/04 §6.1` L555 矛盾） | `D245` | 与品牌无关，独立裁定并排单修复 |
| **B3** | `@tls static` 只读方法误报 `E0348`（`@tls static` 未接入只读方法宿主解析） | `D245` | 与 B2 不同项、与品牌无关，独立排单修复 |
| **B4** | `static G: shared(mutex) Doc` 漏报 `!Send` 的 `E0704`（`decl_rules.ts:692` 漏查 `Send`） | `D245` | 与品牌无关，独立排单修复 |
| **B5** | 读品牌节点字段时品牌丢失（`q10`） | — | **随品牌系统废除自然消失**，不再需要修复 |
| **B6** | 类型位裸泛型名不查实参个数（`r03`：`struct P<T>` 配 `fn f(p: P)` 零诊断） | 待补登 | 与品牌无关，独立登记台账并排单修复 |
| **新增（A-M5）** | 可变性检查在 arena 切片下标路径中间段推不出类型，误报 `E0106`（`p03`、`review/v02`～`v03c`） | **`D246`** | 并入第 1 步（`S2.3-1b`）修复关闭（§9 Q7） |

---

## 8. 回测反查（对照 `regression_catalog.md` §2）

按 [`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md) §2 反查本次改动触及的章节、公理、用例与回归项：

| 改动位置 | 对应公理 | 须回测的回归项与用例 |
| :--- | :--- | :--- |
| `next/00`（删 `Brand` / `ArenaArgs`、`RefCtor`、`TypeArg`） | 按改动的构造 | **E1**（文法同步）、**E4**（C1 门禁）、**E5**（解析器）、**E6**（词法器）、**E8**（打印往返）、**E12**、**E13**、**E14** |
| `next/04 §4.1、§4.2`（`@safe` 直访、副本方法调用、KR、`E0328`、窄化改码 `E0345`） | **A4、A9、A10** | **E14**、35 号 A4/A9/A10 用例、29/31 号 C-02/C-03/C-10/C-58/C-59、`E0328` 语料 |
| `next/04 §4.4、§4.5、§6.2、§9.2`（取消品牌与 kill 点、保留局部溯源与 `ArenaStorable`、新增后端消除前提） | **A5、A11、A12、A15** | **E14**、**E25**；原 [04 号品牌推演](../tests/04_arena_brand_dry_run.md) 与 [16 号推演](../tests/16_abort_inventory_delta_dry_run.md) 16/D-2 涉及品牌与 `E0329` 的条目在本提案 §4.1 重推替换 |
| `next/01 §1.2、§2.2、§4.1、§4.3`（删 `ContainsBrand` 与擦除表“品牌”行、无品牌 `Eq`/禁 `Hash`） | **A4、A12、A14**（含 K5 **J14**） | **E14**、**E25**、**E16**（`E0340` / `E0515` 语料）；K5 J14 随品牌撤出自然平凡成立（所有擦除载体均走运行期校验） |
| `next/08`（退役 7 码、更新 11 码、恢复 `ARENA_STALE_ACCESS`） | 按诊断归属 | **E2**（`diag-check`）、**E11**、**E16**（35 号与诊断语料）、**E29** |
| `next/09`（`@safe` 扩放行 `E0329`、删 `W0204`、明确闭包边界） | — | **E3**（`attr-check`）、`W0307` / `W0201` / `W0306` 语料 |
| `library/builtin/*.jni` / `next/10`（`FaultCode`、`ArenaError`、`arena.jni`） | **A1、A4、A12** | **E9**（语义与内建测试，含 `FaultCode` 枚举基线更新 15→16）、**E16**、**E25**、**E26**（`builtin-check`） |
| 跨卷规范示例与审计 | — | **E15**（`spec_audit.ts`，`next/04` 全部示例改写后须可干净解析） |

---

## 9. 待裁定项

> 说明：以下 Q1～Q10 均待定点复核通过后由用户一次拍板；其中 Q1、Q2、Q4 的推荐方案已对齐用户 2026-11-23 说明（[附录 A.4](#a4-用户说明2026-11-23评审后)）。

| # | 议题 | 推荐方案 | 备选方案 |
| :-: | :--- | :--- | :--- |
| **Q1** | **总体方向：废除 Arena 品牌系统（`'a`），部分推翻 2026-10-26 abort 盘点 R8 与 P-07 §3.4 两条原则（详见 §1.4），撤回 `P-34` 并取消 `S2.3-1c`** | **采纳**（全语言回归 0 个 `<'a>`，一次性清零 G1～G10；`@safe` 作为使用条件申明放行 `E0329`，仍不豁免其余错误、不关闭运行期检查） | 保留 `'a` 并按“甲 + 乙调用点根冻结”补齐 G1～G10 与 `P-34 v2` |
| **Q2** | **无 `@safe` 时直接访问 `arena` 指针的处置** | **A（推荐，对齐 A.4 第 3 点）：保持编译错误 `E0329`**，由函数级/语句级 `@safe("理由")` 显式放行 | ① **维持 R8 原线**：不开放直访，全部只用 `get()?` / `get_opt()`（代价：AST 级联遍历函数签名普遍染上 `! ArenaError`）；② **B**：改为默认警告 `Wxxxx`，`@safe("...")` 纯消警；③ **记录备选 C（A-m7，不作推荐）**：默认允许直访，运行期校验失败报故障（同 `v[i]`） |
| **Q3** | **单函数内 L0 局部静态免检是否一并取消** | **A（推荐）：一并取消**（不维护前端 `ArenaKillTracker`，保留 R4 lint 级局部域产物溯源；后端校验/`KR` 消除须严守 `next/04 §9.2` 三条健全性前提并配差分测试） | B：仅保留单块无分支/无调用的极简局部直访 |
| **Q4** | **部分推翻 2026-10-26 R8 退役决议，恢复失效运行期故障 `ARENA_STALE_ACCESS` 为可恢复级并入 `FaultCode`** | **采纳**（`FaultCode.ArenaStaleAccess`，15→16 项；空指针与已销毁域统一触发，与 C15 一致；**明示 MVP 无隔离单元，按 `core/04 §7.4` L471 触发即终止进程**，用户 2026-11-23 已表示接受） | 拆为 `ARENA_NULL_DEREF` 与 `ARENA_STALE_ACCESS` 两项 |
| **Q5** | **退役逃逸警告 `W0204`，仅保留局部域产物溯源的硬错误 `E0322` 与 `E0202`（R4）** | **采纳**（无品牌是唯一正常形态，工厂函数与 `Document` 打包返回不再贴无意义逃逸 `@safe`；`E0322`、`E0202` 均不可由 `@safe` 豁免） | 保留 `W0204`，所有返回/存储 `arena T` 均须贴 `@safe` |
| **Q6** | **7 个品牌与逃逸诊断码按 `next/08 §5` 退役，且移除 `ArenaError.BrandMismatch`** | **采纳**（退役 `E0303`/`E0321`/`E0330`/`E0332`/`E0333`/`E0334`/`W0204`，码号永不复用；词法层对 `'a` 报 `E0105` 附 P-35 迁移提示） | — |
| **Q7** | **将 `D243`（`type_id.ts` 两处）与 `D246`（arena 切片下标路径中间段定型失败误报 `E0106`）并入第 1 步（`S2.3-1b`）** | **采纳**（第 1 步同批关闭 `D243`、`D246` 并退役 `T13`；`D245` 非品牌三项 B2/B3/B4 与 B6 独立排单） | `D243` 单独开单 |
| **Q8** | **只读借用（`p.m()` / `foo(*p)` / `p.get()?`）的运行期语义与接收者穿透口径（A-M1）** | **(a)（推荐）：只读借用入非原子侧表 `active_reads` + 持 `KR`（零拷贝原地借用、逐对象读写互斥）+ `@safe` 下允许 `p.m()` 与 `(*p).m()` 等价穿透**（与 `heap`/`handle`/`gc` 心智完全对齐，保留零对象头 bump 分配，纯读热路径 $O(1)$，支持同域“读 A 改 B”与借用期内 `self.opt`/`r.opt` 窄化，堵死 `cx01` 与 `T12b`；普通值/实参位仍须 `*p` 否则 `E0216`，一般右值位 `val v = *p` 按 `core/02 §2.3.1` 第 4 条按位复制；同步修订 `next/04 §3.1/§4.2`、`arena.jni` 与 `core/02 §2.3`） | **(b)**：按位副本调用（校验后按位复制 `*p.obj` 到栈副本上调用，零 `active_reads`、不持 `KR`，关闭 `cx01` 与 `T12b`，但 `arena` 成为全语言唯一在只读借用时整值拷贝的内存域）；**(c)**：`BumpArena` 域级读写锁（零侧表、零拷贝，但只读借用任意节点期间禁写同域所有节点，不适合“读 A 改 B”）。*注*：原 `next/04` L382“仅持 `KR` 延迟释放而不拦截同对象写入”对含 `T?`/`enum` 的对象存在 `T12b` 窄化篡改漏洞，不作健全备选 |
| **Q9** | **无品牌后 arena 指针禁 `Hash` 的能力回退处置（A-M4）** | **(a)（推荐）：接受回退**，维持全无品牌 C15 `Eq`、禁 `Hash`/`Ord`，AST/IR 侧表以节点内 `id` 字段或平行切片索引作键（零新增内建类型/API） | **(b)**：新增不做 C15 规范化的不透明身份键 `p.key() -> ArenaKey`（包装 `(idx, gen, obj)` 原位模式，满足 `Eq + Hash` 且失效后不跳变；若选此项须补 `arena.jni` 登记与正反例）；**(c)**：由标准库提供显式包装器 |
| **Q10** | **函数级 `@safe("...")` 是否进入内部嵌套闭包体（A-m1）** | **(a)（推荐）：不进入内部嵌套闭包体**（与语句级 `@safe` 保持一致；闭包可能逃逸到函数返回后执行，闭包体内直访须在闭包内自写语句级 `@safe`） | **(b)**：覆盖整个函数体（含内部嵌套闭包体），并在 `next/09` 明文写清此口径 |

---

## 附录 A：独立评审

**评审人：** `claude-acceptance`（独立评审，非提案作者）　**日期：** 2026-11-23　**基线：** `develop` @ `c20c9d41`（相对 `5d45eb40` 只多了本提案两次文档提交）　**结论：不通过**（1 Blocker / 5 Major / 9 Minor）。方向上没有结构性障碍，问题都能在文本层修掉，不需要重做推演；按 SOP §3 第 2 步修订到 `v2` 后做定点复核，再交拍板。

### A.1 方法

- 重跑 `node docs/tests/2026-11-23_p35_brandless_arena_probes/run_probes.mjs`，19 行与 §1.3、探针 README 逐行一致。
- 自写评审探针 14 个，归档在 [`review/`](../../../tests/2026-11-23_p35_brandless_arena_probes/review/)，用 `node docs/tests/2026-11-23_p35_brandless_arena_probes/review/run_review_probes.mjs` 复跑（均为 `--allow-vnext`）：

  ```text
  cx01_ro_method_kill                    W0204,E0329
  v01_ro_param_field_write               E0329,W0307
  v02_slice_elem_write_via_field         E0106,E0329,W0307
  v03_slice_param_elem_write             E0106,E0329,W0307
  v03b_slice_mut_param_elem_write        E0106,E0329,W0307
  v03c_slice_var_local_elem_write        E0106,E0329,W0307
  v04_get_mut_write                      零诊断
  v05_ro_method_direct                   E0329,W0307
  v06_ro_method_deref                    E0329,W0307
  v07_lexer_unterminated_char            E0105
  v08_hash_unbranded                     E0515
  v09_hash_branded                       E0515
  v10_e0202_local_owner_drop             E0202
  v11_branded_slice_ro_binding_write     E0106
  ```

- 引文逐条 grep 核对（next/04、next/08、next/09、next/01、core/04、P-07 §3.4、归档的 abort 盘点提案）。依赖尚未落地语义的反例（`@safe` 放行 `E0329`、`jrt` 的 `BumpArena`）一律标“纸面反例”，只实测其中能在现行检查器上单独验证的前提。
- **核实无误的部分**：`gen` 饱和即退役（next/04 §3.2），不存在 ABA；派生视图持 `KR`、域销毁遇读者延迟释放块（§2 第 3 步）。在这两条之上，凡是 §3.1 R3 写明了运行期语义的访问形态，T1～T11 的结论都成立。`FaultCode` 现为 15 项、`ArenaError` 现含 `BrandMismatch`、next/00 §9 第 2 条的受控例外、next/09 §3 第 6 条（`@safe` 属实现类）、`ARENA_STALE_ACCESS` 现为退役，这些引述都与原文一致。

### A.2 发现

#### Blocker

**A-B1　提案推翻了两项用户裁定，却没有点名、也没有复核原裁定理由。**

- **裁定一：2026-10-26 abort 盘点 R8 / Q8（第十一轮，用户提出）。**
  - 用户原话是“`arena T` 语义上是个可空的指针，解引用前需要检查有效性”。提案据此定下方向：“失效是 `arena T` 的正常状态，不是程序缺陷；把隐式检查后 abort 改为显式检查、失败返回错误”（[归档提案](../../../plan/archive/abort_inventory_and_alternatives.md) §2.5）。
  - 这条裁定落地为三处：`ARENA_STALE_ACCESS` 退役（next/08 §4、next/04 L344）；§4.3 子原则 2 由“证明不了就隐式留运行期检查”改为报 `E0329`（next/04 L398）。
  - 本提案的 Q4 把 `ARENA_STALE_ACCESS` 恢复为可恢复级。按 core/04 §7（L471），MVP 只有根域，可恢复故障一律终止进程。所以 `@safe` 直访遇到失效指针，在 MVP 下就是进程终止，正是 R8 去掉的那个 abort。`@safe` 直访在实质上恢复了第十一轮之前的“隐式运行期检查”，区别只是多了一个标注门。
- **裁定二：P-07 §3.4（2026-11-02 用户拍板，2026-11-22 合入）。**
  - L292：“标注不影响代码生成和运行期检查”。
  - L304：“可消除的集合是封闭的……`@safe` 不影响任何错误诊断”。
  - next/09 L27：“不豁免任何错误诊断”。
  - 本提案让 `@safe` 放行错误 `E0329`，并决定一处访问能否编译成“校验后故障”的形态。`@safe` 的性质由此从“消警”变成“选择失败的报告方式”。
- **问题所在：** §1、§2 与 Q1～Q7 都没有提到这两项裁定。Q4 写成登记层面的“恢复”，Q2 写成诊断级别的选择，用户在拍板时看不出自己是在推翻先前的裁定。这与铁律 1 和铁律 8 的精神不符。P-34 §2 先复核被推翻的否决理由再提方案，可作先例。
- **建议修法：**
  1. 新增一节“被推翻裁定的复核”，原文引出两项裁定及其理由，逐条说明为什么现在可以推翻。可用的论据有三条：
     - `@safe` 是用户写明的存活断言，违反它属于程序缺陷，与 `INDEX_OUT_OF_BOUNDS`、`CONTRACT_VIOLATION` 同类；abort 盘点 §2.3 也正是以“程序逻辑错误，且已有不 abort 的写法”为由保留这两项故障；
     - 不想要故障的代码仍可写 `get()?` / `get_opt()`；
     - 品牌免检这一前提（R8 中“静态免检靠品牌”）已随本提案撤销。
  2. 写明 MVP 下 `ARENA_STALE_ACCESS` 等同终止进程。
  3. Q1、Q4 的措辞改为“部分推翻 2026-10-26 R8 与 P-07 §3.4 两条原则”。
  4. Q2 的备选里补上“维持 R8 原线：不开放直访，只用 `get()?`”，并给出它的代价（§1.2 所说的签名染色）。

#### Major

**A-M1　只读方法调用 `p.m()` 的运行期语义没有写，按现文可以构造 UAF；与 next/04 §4.2 的 `E0216` 口径也冲突。**

- **规则缺口：** R3 第 2 类（L95）把 `p.m(...)`（只读或 `mut self`）列为 `@safe` 可放行的直访，但运行期语义（L110～L111）只写了：
  - 单字段读取不持 `KR`；
  - `*p` 按位复制；
  - `*s` 与 `for` 持 `KR`；
  - 可写访问入集并持 `KR`。

  只读 `self` 方法调用不在其中：没写 `self` 是一份复制，还是指向块内存并在调用期间持 `KR`。
- **与现行条文冲突：**
  - next/04 L351 要求“只读传参/方法调用显式写 `*p` / `p.get()?`（不写 `*` 报 `E0216`），复制消除必须同时证明调用期无其他副本写入且持 `KR`”；
  - L382 要求“只读方法调用在调用期间持有读计数”；
  - 矩阵 1（L247）在同一格里既写“不自动脱壳（`E0216`）”又写“直调 `T` 的方法需 `@safe`（否则 `E0329`）”，自相矛盾；
  - 编译器现状：`v05` 的 `p.k()` 报 `E0329`（不是 `E0216`），`v06` 的 `(*p).k()` 也报 `E0329`。
- **纸面反例：** 见 `cx01`。
  - `Leaf.peek(self, f: fn() -> void)` 先调 `f()`，再读 `(*self.text).len()`；
  - 调用方在 `@safe` 函数里写 `p.peek(fn[mut d]() -> void { d = make_doc() })`，其中 `p` 是 `d.root` 的副本。
  - 若实现让 `self` 直接指向块内存、又不持 `KR`：闭包整体重建宿主时旧域没有读者，块立即释放；之后读 `self.text` 这个胖指针本身就是读已释放内存，发生在任何 `gen` 校验之前。
  - 现状实测：`cx01` 只报 `W0204` 与两处 `E0329`，没有 `E0202` / `E0106`，因为 `p` 是副本，不是 `d` 的借用。`E0329` 一旦被 `@safe` 放行，就没有别的规则挡住。“结构性不可能 UAF”的结论（L33）要等这一条写明后才成立。
- **建议修法：** 两种取一种，写进 R3 运行期语义，并同步改矩阵 1：
  - (a) `p.m()` 等价于 `(*p).m()`，在栈上的按位副本上调用（`ArenaStorable ⟹ TrivialCopy`，实现最简单）；
  - (b) `self` 指向块内存，调用期间持 `KR`（沿用 L382）。

  两种都要明确 `p.m()` 是 `@safe` 下的合法写法，还是必须写 `(*p).m()`；若是前者，L351 的 `E0216` 口径要改。建议选 (a)，与 R3 的 `*p` 按位复制同口径。

**A-M2　R2 取消了 kill 追踪，但保留的两条“词法可判”拒绝（`E0322`、arena 情形的 `E0202`）需要局部溯源分析，判定口径没有写。**

- **规则缺口：**
  - R2（L88）取消第 25 条，“不再要求前端追踪重绑定/覆写/`drop`/`mut` 传参/闭包调用的 kill 状态”。
  - R4（L124）保留 `E0322`，判定方式只有一句“经局部 origin/溯源静态可判”，N5 依赖它。
  - next/04 L385 的 `E0202`（同一函数内派生借用存活时 `drop` / 重绑定 / 覆写域所有者）提案没有提到。
- **现状实测：** `v10` 说明现行检查器已经能把 `a.alloc_str` → `get()?` 得到的视图 `t` 关联到 `a`，并在 `drop a` 处报 `E0202`。这是一套“局部域产物”溯源分析，与要取消的 kill 点消除不是一回事。没有品牌之后，溯源过不了调用：p05 的 `make_node(a, src)` 返回的指针与 `a` 之间没有任何静态关联。
- **建议修法：** 写一节封闭定义，区分“取消的”与“保留的”：
  - **来源：** `new arena(a) …`、`a.alloc_*`、`a.empty_slice()`，其中 `a` 是当前函数拥有的局部 `BumpArena`；
  - **传播：** 只经局部复制、局部 `struct` 字段，不过调用、不过容器；
  - **`E0322`：** 上述产物到达 `return` 或比当前函数长寿的位置，且 `a` 在出口必然销毁时报错，并写明“随 `own a` 一起打包移出”的豁免；
  - **`E0202`：** 沿用现行局部规则。

  同时写明这是 lint 级规则，健全性由运行期保证：允许漏报，不允许误报。

**A-M3　校验与 `KR` 的消除交给了后端，但没写后端消除必须满足的健全性前提，G1 的漏网路径会在优化器里复现。**

- **问题：** §2 C 行（L71）与 R2 第 3 点（L90）说 C99 后端可经 CSE / LICM 消除同一 `(idx, gen)` 的重复校验与嵌套 `KR` 增减。消除两次访问之间的校验，前提是这段区间里域不会被 kill。这正是 G1 的问题：任何调用都可能经 `mut` 宿主实参、`mut` 捕获所有者的闭包、可别名路径（`@tls static`、`gc`）kill 掉域。
- **后果：** 后端若用比规范弱的分析去消除校验，G1 的 UAF 就会回到优化器里，而且不再经过规范评审。
- **建议修法：** 把 next/04 §9.2（静态轨）改写成实现约束。消除只允许发生在满足下列条件的区间内：
  - 没有调用，只放行白名单中不可能销毁域的纯内建；
  - 没有 `.await`；
  - 对任何类型可能含 `BumpArena` 的位置，没有 `drop`、赋值、`own` 移交或 `mut` 借出。

  不满足时保留校验。`S2.3-2` / C99 后端各配一组差分测试（开关优化对照）。

**A-M4　无品牌后 arena 指针永远不能作 `Hash` 键；这是能力回退，§2 与待裁定项都没写。**

- **现行规则：** next/01 L102 规定带品牌版满足 `Eq + Hash`；无品牌版按 C15 规范化满足 `Eq`、禁 `Hash` / `Ord`（作 `<K: Hash>` 报 `E0515`）。R1 之后只剩无品牌版。
- **实测：**
  - `v08`：无品牌 `need<K: Hash>(p)` 报 `E0515`，与规范一致；
  - `v09`：带品牌版现在也报 `E0515`。编译器还没实现品牌版 `Hash`，所以这是规范层面的回退，现有代码不受影响。
- **影响：** arena 的主要场景是 AST、IR、图，常见“节点 → 附加信息”表和按节点身份去重的访问集合，这些都写不出来了。next/01 L107 的 `Eq`“单调跳变”例外也从此覆盖全部 arena 指针。§6 触点（L322）只顺带一句“全无品牌 C15 `Eq`、禁 `Hash`”，没有作为取舍列出。
- **建议修法：** 在 §2 写进取舍，并新增一项待裁定，三种做法供选：
  - (a) 接受回退，用户以节点内的 `id` 字段作键；
  - (b) 新增不做 C15 规范化的身份键，如 `p.key()`，返回 `(idx, gen, obj)` 原位模式的不透明值，满足 `Eq + Hash`；失效后键不变，因此不跳变；
  - (c) 其他方案。

  建议 (a) 或 (b)。

**A-M5　`p03` 的 `E0106` 归因错了，Q7 据此要用户裁定的内容不成立。**

- **提案的说法：** §1.3（L43）与探针 README 说 `p03` 的 `E0106` 是“只读形参持 `arena(mut)` 被误报（违背 §4.2‘写权限由类型承载，不按 `val`/`var` 区分’）”；R3（L111）与 Q7 据此提出修复。
- **实测否定这一归因：**
  - `v01`：只读形参 `p: arena(mut) Node` 写 `p.kind = 2`，只报 `E0329`，没有 `E0106`；
  - `v02`、`v03` 报 `E0106`，原文是“位置 p（s）的路径中间段类型推不出，无法确认是否经过只读视图，按保守只读拒绝”；
  - `v03b`（`mut s`）、`v03c`（`var s` 局部）同样报 `E0106`。

  所以根因是可变性检查在 arena 切片下标的中间段推不出类型，按失败关闭处理，与 `val` / `var`、与品牌都无关。
- **附带发现：** `v11` 中带品牌只读形参的切片元素写（`s[0].x = 1`）报“不能给只读绑定 s 赋值”，这才是按绑定判写权限的偏差。它随品牌一起删除，不需要另修。
- **建议修法：** 改正 §1.3 与探针 README；把中间段推不出类型这一项登记为编译器台账的独立缺陷（登记前复核最大 D 号），由落地 `@safe` 直访的那一单修；Q7 改写为“`D243` 与上述新缺陷并入第 1 步”。

#### Minor

- **A-m1　函数级 `@safe` 覆盖嵌套闭包体是新口径。** L103 写“含嵌套闭包体”。P-07 §3.4.3（L327）只写“写在函数上 不变，覆盖整个函数体”，next/09 L27 也没有涉及闭包体。闭包可能在函数返回后才执行，审计理由的适用范围随之扩大。要么在 next/09 写明，要么改为与语句级一致，不进入闭包体。
- **A-m2　矩阵 1 中 `mut x: arena T` 一格写“改写局部胖指针槽位”（L247），不准确。** `mut` 形参重绑写的是调用方的槽位，应改为“改写调用方的胖指针槽位，不修改目标对象”。
- **A-m3　N8 / N9 的落地诊断质量差。** 删去 `Brand` 后，`'a` 会进入字符字面量扫描，报 `E0105`“[词法] 未闭合的字符字面量”（`v07` 为同一路径）。建议在词法层识别“`'` + 标识符 + 非 `'`”，给出迁移提示（“Arena 品牌已由 P-35 移除，删去 `'a`”）。
- **A-m4　触点清单有遗漏。**
  - next/08：`E0301`、`E0304`、`E0322` 的文案也提到品牌，L136 的“修订既有码”没有列；
  - next/00：§1.7 诊断表 L154～L155；§1.7.1 外层 `?` 合法表 L166 中的 `arena('a)`；L175～L176、L184、L203；
  - 其他：core/02 §2.3（`E0216`）、P-07 §3.4 原则文字、next/04 §4.2 的 L351、L360、L361。
- **A-m5　next/04 §4.2 第 ① 类窄化禁令目前记作 `E0329`（L360）。** `@safe` 放行 `E0329` 后，若不改码，字面上就连窄化禁令一起放行了。应改为“不窄化，使用处按 `T?` 报 `E0345`”，与 R3（L120）一致。
- **A-m6　基线缺陷 B1～B6 的去向不全。**
  - L340 把 `E0713` 误报记为“B2/B3”，但 B3 是 `@tls static` 只读方法误报 `E0348`，是另一项；
  - B6（类型位裸泛型名不查实参个数，`r03`）没有提到；
  - B5 随品牌删除自然消失，应写明。
- **A-m7　§2 A 行高估了心智负担的收益。** 品牌体系下 `Document` 模式的直访不需要任何标注；本提案下每处直访（含 N12 中刚分配的局部指针）都要写 `@safe` 或 `get()?`。建议如实写出这一代价，并在 Q2 补一个备选 C：默认允许直访，运行期校验，失败即故障，与 `v[i]` 的 `INDEX_OUT_OF_BOUNDS` 同类，不想要故障时写 `get_opt()`（abort 盘点 §2.3 先例）。它在 A 上最省，由用户权衡。
- **A-m8　“默认 `get()?` 与 `handle` 完全对称”（L69）不准确。** 句柄没有 `@safe` 直访通道，直接访问一律报 `E0339`（next/05 L262、L345）。要么说明为何不对称，要么删去这句。
- **A-m9　跨域链接失去静态检出。** 原 `E0321` 能拦下 `p.children[i].parent = q` 这类跨域写入，其中 `q` 属于另一个域；现在可以编译，失败推迟到之后的访问才暴露，且远离出错点。应在 §2 B 行写明这是已接受的代价。

### A.3 修订建议汇总

| # | 处置 | 改动位置 |
| :-: | :--- | :--- |
| A-B1 | 新增“被推翻裁定的复核”一节，改写 Q1 / Q2 / Q4 的措辞与备选 | §1、§2、§9 |
| A-M1 | 定下 `p.m()` 的运行期语义（建议按副本调用），统一 `E0216` / `E0329` 口径 | R3、矩阵 1、§6（next/04 L351） |
| A-M2 | 封闭定义保留的局部溯源分析（`E0322`、`E0202`） | R2、R4、§6 |
| A-M3 | 后端校验与 `KR` 消除的健全性前提写进 next/04 §9.2，并配差分测试 | §2 C 行、R2、§6、§7 |
| A-M4 | 列出 `Hash` 能力回退，新增待裁定项 | §2、§9 |
| A-M5 | 改正 `p03` 归因，新缺陷登记台账，改写 Q7 | §1.3、R3、§9、探针 README |
| A-m1～m9 | 按各条处理 | 见各条 |

### A.4 用户说明（2026-11-23，评审后）

> 用户原话：“arena 之前主要由品牌免检来承载访问，现在去掉品牌之后每次访问都要求用户做可空检查，代码会显得繁琐，所以改成由运行期检查来简化写法；`@safe` 申明是用来提示使用者如何正确使用、避免运行期错误。”

据此，A-B1 的实质问题（推翻两项旧裁定的理由）已由用户给出，A-B1 降为文本修订。`v2` 的“被推翻裁定的复核”一节按以下口径写：

1. **R8 的前提已不存在。** 2026-10-26 R8 能接受“显式检查、失败返回错误”，前提是品牌免检承担了典型遍历的直接访问，显式检查只落在逃逸指针上（abort 盘点 R8“静态免检”一条、16/D-2 用户负担的处置）。去掉品牌后显式检查会落到每一次访问上，所以改由运行期校验承担，以简化写法。
2. **`@safe` 的定位是“使用条件申明”。** 理由串写明这段代码依赖的存活条件（如“仅在 Document 存活期间调用”），提示使用者怎样用才不会触发运行期故障。由此 P-07 §3.4“`@safe` 不影响任何错误诊断”一句改为“除 `E0329` 外”，next/09 `@safe` 行的封闭集合相应扩充。
3. **默认仍是编译错误。** 不写 `@safe` 的直访仍报 `E0329`（Q2 取 A）。A-m7 提出的备选 C（默认放开直访）不再作为推荐，`v2` 可只在备选栏留一行记录。
4. **MVP 下终止进程（用户 2026-11-23 接受）：** MVP 只有根域，可恢复故障按致命处置（core/04 §7，L471），`@safe` 直访遇失效即终止进程；`v2` 要把这一后果写进 Q4。

修订由 [`T-20261123-p35-v2-revision`](../../../handoff/T-20261123-p35-v2-revision.md) 交 `agy-design` 执行。

A-M1～A-M5 与 Minor 各条不受影响，照常修订。

---

## 附录 C：`v2` 修订对账表

**修订人：** `agy-design`　**日期：** 2026-11-23　**任务：** [`T-20261123-p35-v2-revision`](../../../handoff/T-20261123-p35-v2-revision.md)　**基线：** `develop` @ `701eb079`

### C.1 逐条对账（对应附录 A）

| 编号 | 附录 A 发现摘要 | `v2` 处置 | 落点 |
| :-: | :--- | :--- | :--- |
| **A-B1** | 推翻 2026-10-26 abort 盘点 R8 / Q8 与 P-07 §3.4 两条原则却未点名复核 | 新增 §1.4“被推翻裁定的复核”，逐字照录两项原裁定与理由，按附录 A.4 用户说明论证推翻依据并明示 MVP 下 `ARENA_STALE_ACCESS` 终止进程（`core/04 §7.4` L471）；P-07 §3.4 与 `next/09` 改写为“除 `E0329` 外不影响任何错误诊断”；Q1 / Q4 标明部分推翻，Q2 补“维持 R8 原线”与 A-m7 备选记录 | §1.4、R5、§6、§9 Q1 / Q2 / Q4 |
| **A-M1** | 只读方法调用 `p.m()` 缺运行期语义（`cx01` 纸面 UAF）且与 `next/04` L351 `E0216` 口径冲突 | 经进一步推演发现原 `next/04` L382“仅持 `KR` 不拦写”对 `T?`/`enum` 存在别名篡改窄化漏洞（新增 `T12b`），且整值拷贝会令 `arena` 成为唯一在只读借用时拷贝的异类域；故在 R3 与 §9 Q8 将推荐方案 (a) 定为**只读借用入非原子侧表 `active_reads`（及切片区间表）+ `KR` 零拷贝原地借用**（与 `heap`/`handle`/`gc` 心智一致，支持同域读 A 改 B 并同时关闭 `cx01` 与 `T12b`），备选列 (b) 按位副本调用与 (c) 域级读写锁；统一 `E0216`（普通值/实参位）与 `E0329`（方法接收者位，`@safe` 下 `p.m()` 与 `(*p).m()` 等价穿透）口径；改正矩阵 1/3；新增 §4.1 T12 / T12b 与 §5 P9；将 `next/04` §3.1/L351、`arena.jni` 与 `core/02 §2.3` 列入 §6 触点 | R3、§4.1 T12/T12b、矩阵 1/3、§5 P9、§6、§7、§9 Q8 |
| **A-M2** | 取消 kill 追踪后，保留的 `E0322` 与 arena 情形 `E0202` 缺局部溯源封闭定义 | 在 R4 明确区分“取消的 kill 点消除”与“保留的 lint 级局部域产物溯源”（允许漏报、不允许误报）；封闭定义来源（局部 `a: BumpArena` 直接产物）、传播范围（仅局部复制与局部复合字面量字段，不过调用、不过容器）、`E0322` 打包 `own a` 豁免与保留 `E0202`（参照 `review/v10`）；新增 §5 N16 | R4、§5 N16、§6、§9 Q5 |
| **A-M3** | 后端校验与 `KR` 消除未写健全性前提，G1 漏网路径可能回流优化器 | 在 R2 与 §2 C 行写明后端消除的三条健全性前提（无非纯内建调用、无 `.await`、对可能含 `BumpArena` 位置无 `drop`/赋值/`own`/`mut` 借出）；写入 §6 `next/04 §9.2` 改写口径；在 §7 要求 `S2.3-2` 与 C99 后端各配开关优化差分对抗测试 | §2 C 行、R2、§6、§7、§9 Q3 |
| **A-M4** | 去掉品牌后全部 arena 指针禁 `Hash` 属能力回退，未进取舍与待裁定 | 在 §2 A 行明确列出无品牌禁 `Hash`（`v08`、`v09` 均 `E0515`）及 C15 `Eq` 单调跳变覆盖全体 arena 指针的代价；新增 §9 Q9（推荐 (a) 接受回退用节点 `id` 作键；备选 (b) `p.key() -> ArenaKey` 与 (c) 标准库包装）；新增 §5 N17 | §2 A 行、矩阵 2、§5 N17、§9 Q9 |
| **A-M5** | `p03` 的 `E0106` 归因错误（实为 arena 切片下标路径中间段定型失败关闭，与 `val`/`var` 无关） | 改正 §1.3、R3、§5 P3 与探针 README 归因（援引 `review/v01`～`v03c`，并说明 `v11` 随品牌删除消失）；复核 `develop`（最大 `D242`）与暂停 `1b` 分支（已占 `D243`～`D245`）后，在 `docs/ledger/compiler.md` 追加独立缺陷 **`D246`**；改写 §9 Q7 为“`D243` 与 `D246` 并入第 1 步” | §1.3、R3、§5 P3、§6、§7、§9 Q7、探针 README、`docs/ledger/compiler.md` |
| **A-m1** | 函数级 `@safe` 是否进入嵌套闭包体属新口径 | 新增待裁定 §9 Q10（推荐 (a) 与语句级一致不进入内部闭包体；备选 (b) 覆盖函数体内闭包并在 `next/09` 明文写清），同步改 R3 与 §6 `next/09` 触点 | R3、§6、§9 Q10 |
| **A-m2** | 矩阵 1 `mut x: arena T` 写“改写局部胖指针槽位”不准确 | 改为“改写调用方的胖指针槽位，不修改目标对象” | 矩阵 1 |
| **A-m3** | 删 `Brand` 后 `'a` 只报“未闭合的字符字面量”诊断差 | 在 R1、§3.2、§5 N8/N9、§6 明确词法层识别 `'` + 标识符 + 非 `'` 报 `E0105` 并附 P-35 迁移提示 | R1、§3.2、§5 N8/N9、§6 |
| **A-m4** | 触点清单漏列 `next/08`（`E0301`/`E0304`/`E0322`）、`next/00` 行号、`core/02 §2.3`、`P-07 §3.4`、`next/04` L351/L360/L361 | 全部逐项补入 R5 与 §6 落地触点清单 | R5、§6 |
| **A-m5** | `next/04 §4.2` L360 第 ① 类窄化禁令原记 `E0329`，会被 `@safe` 误放行 | 在 R3 与 §6 明确将 `next/04 §4.2` L360 第 ① 类改码为“不窄化，使用处按 `T?` 报 `E0345`” | R3、矩阵 3、§6 |
| **A-m6** | 基线缺陷 B1～B6 去向不全且 B2/B3 混记 | 在 §7 新增 B1～B6 + `D246` 完整去向表：分开 B2（`E0713`）与 B3（`E0348`），标明 B5 随品牌废除自然消失，补列 B6（`r03`）独立登记排单 | §7 |
| **A-m7** | §2 A 行未如实写出每处直访须标注 `@safe` 或 `get()?` 的代价 | 在 §2 A 行如实写出该代价（含 `n12` 刚分配局部指针）；Q2 备选栏补记备选 C（默认放开直访，不作推荐） | §2 A 行、§9 Q2 |
| **A-m8** | “默认 `get()?` 与 `handle` 完全对称”不准确 | 删去“完全对称”表述，改为如实说明两者差异（`handle` 无 `@safe` 直访通道、直访一律 `E0339`） | §2 A 行 |
| **A-m9** | 跨域链接失去原 `E0321` 静态检出未写入取舍 | 在 §2 B 行如实写出该已接受代价（跨域写入推迟到后续访问报错且远离出错点） | §2 B 行 |

### C.2 新基线重测带来的变化

- **新基线**：`develop` @ `701eb079`（分支 `P35-v2` 起点）。
- **重跑范围**：作者探针 `node docs/tests/2026-11-23_p35_brandless_arena_probes/run_probes.mjs`（19 个）+ 评审探针 `node docs/tests/2026-11-23_p35_brandless_arena_probes/review/run_review_probes.mjs`（14 个），共 33 个探针。
- **变化**：**0 处变化**，全部 33 行结果与 `5d45eb40` / `c20c9d41` 逐行一致，已同步记入探针 [`README.md`](../../../tests/2026-11-23_p35_brandless_arena_probes/README.md)。

## 附录 D：`v2` 定点复核（claude-acceptance，2026-11-24）

**结论：不通过。** 附录 A 的 15 项里有 13 项已闭合，A-M1 和 A-M3 未闭合，问题出在 `v2` 补充修订（`a0679521`）新加的 Q8 侧表方案。本轮发现 1 Blocker、1 Major、3 Minor，全部可以只改文本解决。

### D.1 方法与实测

- **基线：** 分支 `P35-v2` @ `a0679521`（起点 `develop` @ `701eb079`）。
- **探针重跑：** 作者探针 19 个、评审探针 14 个全部重跑，结果与附录 C.2 一致，没有变化。另补 2 个纸面反例：
  - [`review/cx02_get_borrow_default_track.jn`](../../../tests/2026-11-23_p35_brandless_arena_probes/review/cx02_get_borrow_default_track.jn)，现状零诊断；
  - [`review/cx03_elide_borrow_entry_alias_write.jn`](../../../tests/2026-11-23_p35_brandless_arena_probes/review/cx03_elide_borrow_entry_alias_write.jn)，现状零诊断。
  
  两者都是现行默认轨下的合法程序。`jrt` 还没有 `BumpArena`，所以运行期后果只能纸面推演。
- **引文核对：** §1.4 引用的每一处都逐行 grep 核对过：
  - abort 盘点 L121、L133、L135、L149、L155、L211；
  - P-07 L292、L304；
  - next/09 L27；
  - core/04 L471；
  - next/08 L217；
  - next/04 L344、L398。
  
  原文与引文一致。
- **其他检查：**
  - 附录 A 正文与 `701eb079` 字节一致，只在 A.4 后多了一行分隔线；
  - `docs_audit` 报失效链接 0 个；
  - `D246` 的编号经核对无冲突：`develop` 最大到 `D242`，暂停分支占用 `D243`～`D245`。

| 附录 A | 状态 | 说明 |
| :-: | :-: | :--- |
| A-B1 | ✅ | §1.4 已补；引文逐字核对通过 |
| A-M1 | ❌ | `cx01` 在两种方案下都能关闭，但推荐方案换成了侧表，见 D-B1 |
| A-M2 | ✅ | R4 的封闭定义已写；允许漏报、不许误报的口径明确 |
| A-M3 | ❌ | 三条前提只防住域销毁，没防住别名写，见 D-M1 |
| A-M4 | ✅ | 已入 §2 A 行，新增 Q9 |
| A-M5 | ✅ | 归因已改正，已登记 `D246` |
| A-m1～A-m9 | ✅ | 逐项落实，附录 C.1 对账表与正文一致 |

### D.2 发现

#### Blocker

**D-B1　Q8 推荐的侧表方案建立在错误前提上，并且没有点名就推翻了 P-07 §3.3.1 的已拍板规则。**

`v2` 把 Q8 的推荐从评审建议的“按位复制后调用”换成了 `active_reads` 侧表加 `KR`，并写进了 §1.2、§2 C 行、R3、矩阵 1 和矩阵 3、T12、T12b、P9、§6、§7。附录 C.1 给出的理由有两条，都站不住。

1. **理由一：“原 next/04 L382 仅持 `KR` 不拦写，对 `T?`/`enum` 存在 T12b 漏洞”。** 这与现行条文不符：
   - next/04 L351 写的是：“单对象读一律按位复制……只读传参/方法调用显式写 `*p` / `p.get()?`……复制消除必须同时证明调用期无其他副本写入且持 `KR`”；
   - next/04 L317 写的是：“`x.get()` …… 单对象按位复制得 `T`”。
   
   这两处出自已拍板的 P-07 §3.3：
   - L175：“只读方法、只读实参 | 按位复制后传入”；
   - L180：复制消除的义务，“否则被调方里的字段窄化会重新暴露上面的缺口（37 号 🟠-1，39 号）”，说的正是 T12b；
   - L456：“KB 也登记读访问，本方案只登记 `mut`，要说明为什么只读一侧不需要：读是按位复制”。
   
   L382 那句“只读方法调用在调用期间持有读计数”挂在“读者：从**非平凡** arena 对象派生的借用”条目下。L348 之后，arena 中已经没有非平凡对象。所以 T12b 在现行规则下不成立。它驳倒的是交接单列出的另一个选项：`self` 直接指向块内存、调用期间只持 `KR`。
2. **理由二：“整值拷贝使 `arena` 成为唯一在只读借用时拷贝的内存域”。** 这是 P-07 §3.3 已经接受的代价，见 L219：“`get()` 和只读调用都是按位复制。AST 节点的复制成本为目标值（待实测）”。

**后果：**

- **(a) 实际推翻了 P-07 §3.3.1“只登记 `mut`、读按位复制”这一已拍板规则，§1.4 却只复核了 R8 和 P-07 §3.4。** 这与 A-B1 是同一类问题。
- **(a) 把默认轨的 `val r = p.get()?` 从副本改成了原地借用，默认轨因此多出一类读写冲突故障。** 以 `cx02` 为例：

  ```jenny fragment
  fn bump(p: arena(mut) Node) -> i64 ! ArenaError {
    val prev: Node = p.get()?
    val next: Node = Node { kind: prev.kind + 1 }
    p.set(next)?
    return prev.kind
  }
  ```

  - 现行规则：返回旧值，没有故障。
  - 按 (a)：`prev` 还在侧表里，`p.set(next)?` 的写检查点命中，触发 `RUNTIME_BORROW_VIOLATION`，MVP 下终止进程。

  这与 §1.2 说的“默认轨……零隐式故障”和 §1.4 第 3 点“零故障替代写法完备”相矛盾。而后者是推翻 R8 的论据之一，也对应附录 A.4 第 3 点。

**修订要求（二选一，复核建议选 (i)）：**

- **(i) Q8 推荐改回按位复制。** 也就是沿用现行 L351、L317 和 P-07 §3.3.1，不需要推翻任何裁定。具体写法：
  - `@safe` 下的 `p.m()` 是“校验 → 按位复制 → 在副本上调用”，复制消除沿用 L351 的两条义务；
  - `cx01` 和 T12b 都能关闭；
  - 侧表方案降为备选，如实写出它的代价。
- **(ii) 仍推荐侧表。** 需要补齐：
  - §1.4 增加“裁定三：P-07 §3.3.1 模型乙”的原文复核；
  - 改正 T12b 的归因：它反驳的是“只持 `KR` 的原地调用”，不是现行规则；
  - 在 §1.2、§2 和 §1.4 第 3 点如实写出默认轨新增的 `RUNTIME_BORROW_VIOLATION`，附 `cx02`；
  - 写出写路径的成本：只读借用非零时，每次写都要查侧表；
  - 写出 `S2.3-2` 的 `jrt` 工作量变化；
  - §6 增加 `core/02 §2.3.1` 与 P-07 §3.3 两个触点。

任务日志说 Q8 是“经与用户讨论升级推荐”。本复核无法核对这次讨论。如果用户已经倾向侧表，可以直接拍 Q8，D-B1 就按 (ii) 补文字。

#### Major

**D-M1　A-M3 的三条前提不足以支撑借用登记项的消除。**

R2 第 3 段和 §2 C 行允许在三条前提下消除“`KR` / `active_reads` 进出”，§7 的差分测试也把“侧表消除”列了进去。但三条前提只保证区间内域不会被销毁。借用登记的作用不同，它要拦截同一对象上的写入，以保护第 ③ 类窄化（next/04 L353～L360），三条前提防不住别名写。

以 `cx03` 为例。这是默认轨程序，现状零诊断：

```jenny fragment
fn f(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g: Leaf = p.get_mut()?
  if g.opt != null {
    val z: Leaf = Leaf { opt: null }
    q.set(z)?
    return g.opt
  }
  return 0
}
```

- 这段区间没有用户调用，没有 `.await`，也不碰 `BumpArena`，三条前提全部满足。
- 如果后端据此消去 `g` 的 `active_muts` 登记，那么 `p == q` 时 `q.set(z)` 不再触发 `RUNTIME_BORROW_VIOLATION`，已经窄化的 `g.opt` 随后会读到 `null`。
- 这个问题与 Q8 选哪种方案无关：`active_muts` 本来就存在，侧表方案只会再加一处同类问题。

**修订要求：** 把消除分成两类分别写前提。

1. `(idx, gen)` 校验与 `KR` 的消除：现有三条前提已经够用。
2. `active_muts`、`active_reads`、`active_slice_reads` 登记项的消除：还需要满足下列条件之一：
   - 区间内没有任何 arena 对象写入，包括 `set`、`*x = v` 和单次写入临时左值；
   - 能证明每处写入的目标都不与登记对象别名。

§6 中 next/04 §9.2 的改写口径要同步，§7 的差分测试也要加入 `cx03`。

#### Minor

- **D-m1　接收者同名时，`p.m()` 与 `(*p).m()` 并不等价。** R3 和矩阵 1 说 `@safe` 下 `p.m()` “等价于 `(*p).m()`”，同时又说接收者位“优先解析胖指针闭集内建方法”。`arena.jni` 的 `ArenaRef` / `ArenaMutRef` 带有 `get`、`get_opt`、`get_mut`、`set`、`eq`、`clone`。如果 `T` 自己也有同名方法，例如实现了 `Eq` 或 `Clone`：
  - `p.eq(q)` 比较的是胖指针身份；
  - `(*p).eq(*q)` 比较的是内容；
  - 两者结果不同，却没有任何诊断。
  
  **要求：** 写明同名时 `p.m()` 解析到内建方法，调用 `T` 的方法必须写 `(*p).m()`；评估同名时是否给警告；补一组正反例。
- **D-m2　单字段读多了一项运行期检查，既非健全性所需，也没有交代。** R3 规定，单字段读取 `p.f` 时“若 `mut_count > 0` 查 `p.obj ∉ active_muts`（命中报 `RUNTIME_BORROW_VIOLATION`）”。现行 next/04 L358 只给写入设检查点，读取不查；L362 的“已知边界”也只谈写入。读同一对象不会破坏第 ③ 类窄化，所以这项检查不是健全性所需，却新增了一类故障，MVP 下会终止进程。
  
  **要求：** 删去；或者写明动机，并列入 §6 的 next/04 §4.2 触点。
- **D-m3　`D243`～`D245` 合入后会成为悬空编号。** 这三条只存在于暂停分支 `orch/T-20261123-s2-3-1b-arena-brand-rules`。`develop` 和 `P35-v2` 的台账只到 `D242`，另有新加的 `D246`。卷首“来源”行、§6、§7 和 Q7 都引用了它们，`P35-v2` 合入 `develop` 后，这几处引用都找不到对应条目。
  
  **要求：** 在 §7 或 Q7 写明，这三条要随 1b 分支的规则缺口报告提交一起合入 `develop`，或者先在 `develop` 上补登。合入顺序写进拍板后的实施单。

### D.3 修订建议汇总

| 编号 | 级别 | 落点 | 改法 |
| :-: | :-: | :--- | :--- |
| D-B1 | Blocker | §1.2、§1.4、§2 C 行、R3、矩阵 1/3、§4.1 T12/T12b、§5 P9、§6、§7、§9 Q8、附录 C.1 A-M1 行 | 按 (i) 改回按位复制作推荐（建议），或按 (ii) 补“裁定三”复核与默认轨代价；两种做法都要改正 T12b 的归因 |
| D-M1 | Major | R2 第 3 段、§2 C 行、§6 next/04 §9.2、§7 | 校验和 `KR` 的消除与借用登记项的消除分开写前提；后者补“无 arena 写或可证不别名”；差分测试加 `cx03` |
| D-m1 | Minor | R3、矩阵 1、§5 | 写明同名解析规则，补正反例 |
| D-m2 | Minor | R3 | 删去单字段读的 `active_muts` 检查，或说明动机并列入触点 |
| D-m3 | Minor | 卷首来源、§7、§9 Q7 | 写明 `D243`～`D245` 的合入路径 |

### D.4 用户说明（2026-11-24，复核后）

> 用户：“按位复制的问题是只有arena的只读解引用是按位复制的，这会让使用者感到迷惑”

核对现行规范后，这一说法成立：

- `handle`：`h.get()` 返回 `borrow T`，带读锁，计数加 1（next/05 L251、L310）；
- `gc`：借用期间用 KB 登记读访问（next/03 L570、L581）；
- `heap`：只读实参 `foo(*h)` 由静态借用承载（core/02 §2.3.1）。

三者的只读借用都是原地借用，在 P-07 §3.3.1 之下只有 arena 按位复制。一般右值 `val v: T = *e` 的按位复制则是全语言统一的（core/02 §2.3.1 第 4 条），不受影响。

据此，D-B1 的修订要求改按 (ii) 执行，不再建议 (i)。Q8 仍推荐侧表方案，推荐理由改为“只读借用心智与 `handle`/`gc` 一致”。`v3` 需补下列文本：

1. **§1.4 增“裁定三：P-07 §3.3.1 模型乙”。**
   - 照录 P-07 L175、L180、L219、L456；
   - 以用户的上述说明作推翻理由；
   - 在 Q8 写明“部分推翻 P-07 §3.3.1”。
2. **改正 T12b 的归因。** T12b 反驳的是“只持 `KR` 的原地调用”，不是现行规则。按位复制方案也能关闭 T12b，但心智不统一，这才是不选它的理由。
3. **如实写出默认轨的新增故障（`cx02`）。**
   - 范围：`val r = p.get()?` 存活期间，对同一对象 `set` 或 `get_mut`。
   - 改写措辞：§1.2 的“零隐式故障”和 §1.4 第 3 点的“零故障替代写法完备”，都改为“零失效故障”。现行默认轨的写写冲突本来就会报 `RUNTIME_BORROW_VIOLATION`（next/04 L359）。
   - 新增一项待裁定，推荐写法由 `v3` 给出：默认轨的读写冲突是否像 `handle` 那样返回错误（`ArenaError.Borrowed`，对照 next/05 的 `HandleError.Borrowed`），故障只留给没有错误通道的 `@safe` 直访？
4. **写明 `p.get()?` 的绑定类型与语义边界。**
   - 借用绑定的入口列表要列入 `p.get()?`（core/02 §2.3.1 第 4 条、§4.1）；
   - 写清何处借用、何处复制：`val r = p.get()?` 是借用，`return p.get()?` 和 `val v: T = *p` 是复制；
   - 说明 `arena.jni` 的 `get` 签名是否要随之改变。
5. **D-M1 照原要求修订，可直接对照 next/03 L584 的 KB 消除条件 E-2。** E-2 的原文是：“借用可以不登记 KB，当且仅当其区间内不运行用户代码，且不含任何类型可能等于 O 的类型的 `gc` 对象上的写检查点”。arena 的登记项消除照此写法补上“无写检查点”这一前提。
6. **D-m1～D-m3 不变。**

### D.5 用户裁定（2026-11-24）

> 用户：“冲突返回错误，交给 agy-design 修订 v3”

即 D.4 第 3 点所提问题的答案：默认轨入口有错误通道，在这些入口检出同对象借用冲突时，返回 `ArenaError.Borrowed`（对照 next/05 的 `HandleError.Borrowed`），不触发故障。`RUNTIME_BORROW_VIOLATION` 只留给没有错误通道的 `@safe` 直访。修订单见 [`T-20261124-p35-v3-revision`](../../../handoff/T-20261124-p35-v3-revision.md)。

## 附录 B：拍板结论

（待拍板）
