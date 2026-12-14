# T-20261117-p28-explicit-deref：P-28 显式顶层解引用 `*expr` 落地（切片 `S2.2b`）

- **来自 / 交给：** claude-acceptance → claude-code（实施方由用户调度，可以改派）
- **分支和起点（2026-11-17 再修订）：** `S2.2` 已于 2026-11-17 快进合入 `develop`（`0c919c58`）。从 `develop` 的最新提交拉新分支 `S2.2b` 做，起点写进日志。若 P-27 的分支还没合回 `develop`，就从 P-27 验收通过的提交拉。
- **开工条件：** P-27 单已验收。两单都改 next/00 附录 A 与 next/08，**不并行**；P-27 占用 `W0304`，本单用 `W0305`。
- **规范变更级别：** A（已拍板）。按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步，在一个切片里同批切换规范、生成物、编译器、`jrt`、语料。
- **依据：**
  - [P-28](../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) `v2`：§3（文法与语义矩阵）、§4（诊断）、§5（正反例 `P1`～`P16`、`N1`～`N17`）、§6（落地触点 1～7）、§8（回测反查）；
  - **附录 C（10 项拍板，正文与附录 C 不一致时以附录 C 为准）**、附录 E.3 / E.5；
  - 台账 `D100`（随本单关闭）；
  - 现状探针 [`2026-11-13_explicit_deref_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-13_explicit_deref_probes/)。
- **必读：** [实施 SOP](../rules/implementation_sop.md) §4.1、§5；core/02 §2.3、§2.5、§3.1 第 7 条、§3.5；next/05 §4.1。

## 1. 起草后基线的变化（开工前先对一遍，不要照抄提案里的行号）

- **台账 `D97`～`D99` 已由 `T-20261113-heap-box-soundness` 修好，`Q2 = A` 已落地**：`heap T` 接收者调 `mut self` 要求可变绑定。本单不再处理这三项，补格守住即可。临时措施 `T8` 已于 `T-20261114-heap-operand-own-receiver` 退役，算符操作数的隐式脱壳现在走 `valueOperand`。
- **`S2.2` 已落地 `borrow T` / `borrow(mut) T`、`rcheck` 与位置调用 `PlaceCall`**。提案写的“`borrow` 侧现状 `E0345`”要按现行实测重写，guard 解引用的写法都用真实 guard 跑 `jrt`：`*g`、`mut *g`、`*g = v`、`*h.get_mut()? = v`。
- 提案里 `decl_check.ts` 等文件的行号都是旧的，以函数名为准。
- `GRAMMAR_CHECKLIST.md` 已改为按证据生成（`D163`）：改完 next/00 并加完语料后跑 `grammar-sync`，`UnaryExpr` / `LValue` 的清单行会变，属预期。
- next/00 §3.1 第 4 条正文写“丢弃型 `*e` 报 `E0105`”，已被附录 C `R1` 改为 `W0305_UNUSED_VALUE`（语义层警告，`@safe` 不消警），**以附录 C 为准**。
- 附录 C.2 的 `R4` 四处引用勘误，写进规范卷时照改。

## 2. 要做什么

### 2.1 规范与生成物

按提案 §6 触点 1、2：
- **next/00：**
  - §1.4：括号内外换行与前缀 `*` 的交互；
  - §1.5：第 2 级加一元 `*`，写明 `*p.f` 与 `(*p).f` 的区别；
  - §3.2：丢弃型 `*e` 报 `W0305`；
  - 附录 A：`UnaryExpr` 加 `"*"`，`LValue` 改为递归形（`"*" , LValue | ( "self" | Ident | "(" , LValue , ")" ) , …`），产生式总数仍为 142。
- **next/08：** 登记 `W0305_UNUSED_VALUE`；补 `E0216` 的修复建议（指向 `*p` / `mut *p` / `own *p`）。
- **core/02 §2.3、§2.5 第 3 条、§3.1 第 7 条、§3.5；core/03 §2；core/05 卡片 3、7；next/05 §4.1；surface/01：** 按 §6 触点 1 同步。
- 跑 `grammar-sync`、`diag-sync`，四个 `*-check` 都要过。

### 2.2 编译器与 `jrt`

按 §6 触点 3～5：
- `UnaryExpr` 的 `*`、递归 `LValue` 的解析、打印、降级；
- `decl_check` 定型；非法目标按附录 C `Q4` 复用 `E0345` 并给定制提示，覆盖未窄化 `T?`、`handle` / `handle(own)`、`heap dyn P`、`shared`、弱引用、非指针；
- 所有权检查贯通 `deref` 节点：`rootPath`、`placeRoots`、`placeMutable`、`ownPlace`、`copyPlace`、`checkAssign`、`originOf` 等；
- `jrt`：读取；`own *p` 拆盒释壳；`*e = rhs` / `*e op= rhs` 按 core/02 §3.1 第 7 条先写后析构。

**规则唯一定义处：** `*e` 的定型、可变性与所有权各只在一处判定，不在每个消费方另开分支。修法性质按 SOP §4.1 写进日志。

### 2.3 附录 C 逐项必须体现

- **`Q1`：** `val b: T = *e` 在 `T: UniqueMove` 时报 `E0211`。
- **`Q3`：** 只做 `heap`（含窄化后的 `heap? T`、`heap fn` 只读借出）与 `borrow` / `borrow(mut)`；`arena` / `gc` / `raw` 不动。
- **`Q5`：** 支持 `*p = v`、`*p.next = v`、`*arr[i] = v`、`(*p).f = v`、`*h.get_mut()? = v`、`*p op= v`；`drop *p` 是 `E0105`。
- **`R1`：** 丢弃型 `*e`（含语句位置块尾）报 `W0305`，`@safe` 不消警。
- **`R2`：** 对 `heap` / `borrow` 包着的枚举或结构体匹配内层模式，必须写 `*p`。不写 `*` 的 `if p is W.Wrap(u)` / `match p { … }` 一律拒绝，关闭 `D100`。外层壳自身的模式（`some(q)` / `null`、`dyn` 向下转型）照旧不写 `*`。
- **`R3`：** `call_it(*p)`（`p: heap fn`）只读借出栈闭包；`mut *p` 报 `E0106`，`own *p` 报 `E0211`，`val` 存储报 `E0205`。
- **指针类型的 `==`（用户 2026-11-17 定的总原则，[P-07 附录 B.6](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)）：** 存储 / 引用构造器类型的 `==` 只比较指针，比较内容必须显式解引用。本单负责：
  - next/01 §1.2 加一行总则；
  - `heap T` 的 `==` / `<` 维持 `E0216`，修复建议改为 `*a == *b`；
  - guard `borrow T` / `borrow(mut) T` 的 `==` / `<` 报 `E0339`，提示写 `*g == *h`，关闭台账 `D168`；
  - 主柄 `handle(own) T` 维持 `E0339`，提示写 `a.weak() == b.weak()`；
  - 弱柄 `handle T` 维持现行身份比较。

  `arena` 族的行随 `S2.3` 前置（P-07 §3.3）落地，本单不碰。`impact_scan` 判据里的“新增拒绝”因此多一类：guard 的 `==` / `<`，逐条列出。

### 2.4 语料与测试

- 提案 §5 的 `P1`～`P16`、`N1`～`N17` 每行一条语料，正例断言返回值。`N17` 拆成 `drop *p`（`E0105`）与独立的 `*p;`（`W0305`）两条。
- `coverage_table` 的 `UnaryExpr` / `LValue` 片段补 `*p`、`own *p`、`*p = v`、`(*p).f = v`。
- **成对同构探针**（SOP G2）：`(*p).f` 与 `p.f`；`*p.next` 与 `*(p.next)`；`*h.get_mut()? = v` 与先绑定 guard 再写。两边结论须一致。
- `exec_tests`：
  - 先写后析构的次序：旧值析构在新值写入之后，盒地址不变；
  - `own *p` 后壳已释放、`p` 是 Moved；
  - guard 上 `*g = v` 之后表项计数归零。

## 3. G4 与验收口径

- **常规：**
  - 提交态导出副本上 `regress`、`--catalog`；
  - 四个 `*-check`；
  - `patch_census` 对本单起点（S / W 增加逐项写理由）；
  - 两个没用过的种子 `fuzz --n 3000`，健全性缺陷 0；
  - `impact_scan` 门禁与 `--allow-vnext` 各一遍。
- **`impact_scan` 判据：**
  - **新增拒绝：** 只能来自 `R2`（`heap` / `borrow` 被测位置不写 `*` 匹配内层模式）。`library/`、`benchmarks/`、既有语料里出现的逐条列出：按 `R2` 改写成 `*p` 的写清楚，拿不准就停；
  - **新增接受：** 0（`*` 是新写法，现有文件里没有）；
  - 判据之外的差异都停下。
- **撤回变异（每刀单独，至少这几刀）：**
  - 先写后析构改成先析构后写；
  - `own *p` 不释放壳；
  - `*e` 的可变性不查根绑定；
  - `R2` 不拒绝；
  - `W0305` 不报；
  - 非法目标（`handle`）放行。

## 不做什么

- 不做 `arena` / `gc` / `raw` 上的 `*`（`Q3`，§3.6 只是方向约定）；
- 不改 next/03、next/04、next/06；
- 不做 `D76`、P-26、`S2.3`；
- 不缩小范围，工作量超出预期先问。

## 停止条件

- `impact_scan` 判据之外的差异；
- 撤回变异有一刀不红；
- 合法程序在 `jrt` 里违例，或被接受单元出现健全性缺陷；
- 提案条文与现行规范冲突：特别是 `S2.2` 以后 core/02 §3.5 的 guard 规则，以及 `D156` / `D158` / `D159` 的 `own` 绑定时序规则与 `match *p` 的交互。

## 完成后

1. 任务日志 `docs/log/tasks/T-20261117-p28-explicit-deref.md`：修复表与修法性质、先红格数、G4、撤回变异、基线变化；按 SOP 更新回测清单与 `regression_catalog.md`。
2. 提案卷首与总表状态改为“已合入，待独立验收”；台账 `D100` 改“已修，待验收线关闭”；本文末写“完成情况汇总”。
3. 提交带 `Agent:`、`Task:`，不推送。状态只写到“自检通过，待独立验收”。

---

## 验收线补记（2026-11-18，开工前读）

来自 [D172 验收报告](../tests/2026-11-18_d172_acceptance.md) §2、§4：

1. **guard 被用户算符隐式接收：** `Pt` 有 `@operator("+")`，`g: borrow Pt` 时 `p + g` 现在零诊断，`jrt` 隐式解引用后通过（探针 [`e1_user_op_rhs_borrow.jn`](../design/archive/v0.2-acceptance-probes/2026-11-18_d172_acceptance_probes/e1_user_op_rhs_borrow.jn)）。按 `Q3`，`borrow` 也要求显式 `*`，这一写法应当拒绝，正确写法是 `p + *g`。请列入成对探针与 `impact_scan` 新增拒绝的说明。
2. **临时措施 `T11` 的文案：** guard 或句柄做左操作数时，`T11` 报 `E0339`（“只对数值标量……开放”）。S2.2b 落地后，请在内层类型有对应算符时，在提示里给出 `*a + *b` 的写法；不要在 `T11` 里加按形状的特判。


---

## 完成情况汇总（`claude-code`，2026-11-18）

- **状态：** 自检通过，待独立验收。分支 `fix-1118`（用户指定“fix-118”，仓库里只有这一个），本批第三单，未推送。提交 `3b56db92`（规范、解析、检查器、所有权、生成与运行时、语料、测试）、`bad33249`（窄化锁语料与 `jrt` 级测试），日志与汇总在其后的 docs 提交。详情见[任务日志](../log/tasks/T-20261117-p28-explicit-deref.md)。
- **做了什么：** 显式顶层解引用 `*expr`（第 2 级前缀）与 `LValue` 的 `deref` 路径段，打通 `foo(*p)`、`bar(mut *p)`、`sink(own *p)`（拆盒释壳）、`*p = rhs`（先写后析构）、`(*p).f`、`*p.next`；类型判定只有 `derefOf` 一处（`heap` / `heap fn` / `borrow` / `borrow(mut)` 取内层，`handle` / `shared` / `heap dyn` / 未窄化 `T?` / 非指针报 `E0345` 附定制提示）；借用 IR 里 `deref` 与 `unwrap` 同为透明节点；`R1` 丢弃型 `*e` 报 `W0305_UNUSED_VALUE`；`R2` `heap` / `borrow` 壳里的内层变体模式必须写 `*`；`R3` `heap fn` 只读借出；guard `==` / `<` 报 `E0339` 提示 `*g == *h`；`E0216` 文案改为“写 `*p` / `mut *p` / `own *p`”。规范 `next/00`、`next/08`、`next/01`、`core/02`、`core/03`、`core/05`、`next/05`、`surface/01` 同批，生成物由 sync 产出。
- **先红：** 起点 `4f6be34c` 上 52 条新语料红 47 条；后补 `E0202-N66` / `N67`。
- **门禁（提交态）：** `regress --full` 39 / 39（`E16` 1674 条、`E18` 84、`E20` 79、`E23` / `E24` 缺陷 0 / 0、`E34` 能力缺口 0、`E35` 63），`--catalog` 一致，四项 `*-check` 通过；两个新种子 `fuzz --n 3000`（20262101、20262102）缺陷 0 / 0；`impact_scan` 新增拒绝 0、新增接受 2（P-28 原型探针，起点 `E0105`）、其他变化 2（`D203` 修复后重复 `E0348` 消失），`library/`、`benchmarks/`、既有语料零变化；`patch_census` S / F / T / W / K / G 不变，R 列 +4（注释里的附录 C 裁定编号 `R1`～`R3` 撞上统计正则，不是修复轮次）。
- **撤回变异：** 10 刀各自变红（先写后析构、拆盒、可变根、`R2`、`W0305`、`handle` 放行、`own *g` 放行、拆盒后不标 `Moved`、guard `==` 放行、`heap fn` 绑定放行），基线与恢复后无红格。
- **请验收线判断：** ① `R2` 限定内层非 `dyn`（`heap dyn` 向下转型不要求 `*`）；② `*own p` 报 `E0211`、`heap fn` 的 `*p` 绑定 / 赋值报 `E0205`，提案没有逐字写这两条；③ `lvalueType` 对 `heap` 宿主剥壳（`D203`，起点就有的误拒，成对同构测试依赖，一并修）；④ `patch_census` R 列 +4 的口径；⑤ guard `own` 绑定在 `borrow-bind` / `borrow-classify` 上的 capability 差异没有被接受单元命中，未登记。
- **验收线补记已落实：** `p + g` 现在报 `E0345`（`E0345-N310`），`p + *g` 零诊断；`E0339` 对 guard 左操作数给出 `*a + *b` 提示，`T11` 没加按形状的特判。
- **同类扫描新登记：** `D203`（`heap` 局部 `p.x = v` 误报 `E0348`，已修）、`D204`（左操作数是 guard 的用户算符叠报 `E0345` + `E0339`，Minor，开放）。
- **台账：** `D100`、`D168` 改“已修，待验收线关闭”；提案卷首与总表改“已合入，待独立验收”。
