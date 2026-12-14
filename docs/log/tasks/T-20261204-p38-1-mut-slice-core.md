# 任务日志：`T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步：`P38-1`）

- **交接单：** [`docs/handoff/T-20261204-p38-1-mut-slice-core.md`](../../handoff/T-20261204-p38-1-mut-slice-core.md)
- **落地提案：** [`P-38 v2.2`](../../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)（2026-12-04 附录 F 已整案拍板 `P38-Q1`～`Q16` 16/16 全选 `A`，附录 G 已签发开工许可）
- **工作分支：** `orch/T-20261204-p38-1-mut-slice-core`
- **基准 `HEAD`：** `d9edba98`（对照基准 `develop` / `origin/develop` @ `4e7a94e6`，含 `T-20261203-controlflow-consume-fixes` 合入提交 `59e3e267`）
- **当前阶段：** 第 0 步（结构设计卡 + 全触点扫描 + `impact-predict`，核对线放行后进入实现）
- **关联台账：** 拟关闭 [`D367`](../../ledger/compiler.md#d367)、[`D369`](../../ledger/compiler.md#d369)、[`D370`](../../ledger/compiler.md#d370)、[`D371`](../../ledger/compiler.md#d371)（4 条 🔴 Major）及 [`AF1`](../../ledger/ai_friction.md#af1)（观察项）；`D372` 与 `P38-2` 均不在本单范围内。

---

## §0 结构设计卡（按 `implementation_sop.md` §4.2 与交接单 §0）

### 0.1 流水线逐阶段触点扫描与零平行状态表确认

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 流水线逐阶段核对全部下游消费方，**确认零新增平行状态表、零按裸名索引的第二张表、零新增模块级可变状态（`E37` `state_reset.ts` 无需新增复位条目）**：

| 阶段 | 文件与精确落点（`d9edba98` 实测） | 职责与改造要点 |
| :--- | :--- | :--- |
| **1. 前端 AST 与解析** | `compiler/src/frontend/surface_ast.ts:25,89,123`、`compiler/src/core/ast.ts:140,155,333` | `TypeSlice` 新增 `readonly mutable?: boolean`（默认只读 `false`/`undefined`，`mut []T` 为 `true`）；`implEntityKey`（`surface_ast.ts:89`）携带 `mutable` 位（`mut[]${ser(t.elem)}` vs `[]${ser(t.elem)}`） |
| **1. 解析器与打印** | `compiler/src/frontend/rd_parser.ts:212,692-735,876-880`、`compiler/src/syntax/new_expr/index.ts:16-34,55-102`、`compiler/src/frontend/ast_printer.ts:114,126`、`compiler/src/frontend/blueprint_signature.ts:217`、`compiler/src/frontend/type_terms.ts:88` | ① `parseBaseType`（`rd_parser.ts:703` 后）：识别 `mut` + `[` + `]` 解析 `TypeSlice { mutable: true, elem }`，支持 `mut []? T` ≡ `(mut []T)?`，`mut []T?` 经 `warnBareNullableElem("mut []", elem, q)` 报 `W0304`；② `parseTypeFn`（`rd_parser.ts:877`）：`isMode` 升级为 **LL(3)**：`this.atAny(["mut", "own"]) && !(this.at("mut") && (this.peek(1).value === "dyn" || (this.peek(1).value === "[" && this.peek(2).value === "]")))`；③ `new_expr/index.ts`：拦截 `new mut []T ...` 与 `new stack mut []T ...` 报 `E0105` 并提示 `new stack [n]T { fill: v }` 本身返回 `mut []T`；④ `ast_printer.ts`、`blueprint_signature.ts`、`type_terms.ts` 全部输出 `mut []` / `mut []? ` 前缀区分 |
| **2. Core IR / 中立语义层** | `compiler/src/core/types.ts:13,98,149`、`compiler/src/core/arena_access.ts:90`、`compiler/src/sema/predicates.ts`（新增 `isExclusiveViewType`）、`compiler/src/sema/type_id.ts:134,280,388,415,442,645`、`compiler/src/sema/type_subst.ts:60,159`、`compiler/src/sema/bound_alias.ts:126,790`、`compiler/src/sema/builtin_index.ts:415,441`、`compiler/src/sema/builtin_sync.ts:1822-1944` | ① `CoreType` `slice` 变体增 `readonly mutable?: boolean`，`coreTypeEq`（`:98`）与 `matchCorePattern`（`:149`）严格比对 `Boolean(mutable)`；② `predicates.ts` 新增封闭函数 `isExclusiveViewType(ix, t)`（`TypeSlice { mutable: true }`、`TypeDyn { mode: "mut" }` 及经元组/可空/`TypeResult`/别名展开结构传染）；③ `type_id.ts:388` `layoutInstKey` 区分 `mut[]${...}` vs `[]${...}`；④ `builtin_index.ts:415` `builtinHostKeyAndArgs` 区分 `t.mutable ? "mut []T" : "[]T"`；⑤ `builtin_sync.ts` 支持 `MutSlice<T>`（`syntax = "mut []T"`）与 `@builtin(..., disjoint_pair = "true")`（同步在 `next/09` 登记） |
| **3. 定型与声明检查** | `compiler/src/verify/decl_check/compat.ts:290-315,458`、`bounds.ts:87,511,705,1028,1204,1331-1375`、`operators.ts:82,261-276`、`impl_pat.ts:132,154,168,230,276,308`、`decl_index.ts:253,431,484-504,574`、`call_sig.ts:401,855,1125,1202`、`member_access.ts:144,177`、`check.ts:221,284,345,1222,1299,2631`、`synth.ts:974,987,996`、`ctfe.ts:535,557,601,638,693,702`、`context.ts:318`、`literals.ts:168-169`、`type_utils.ts:171,232,266,366,392`、`decl_rules.ts:549`、`verify/effect_inferencer.ts:1381,1408,1443` | ① `compat.ts:290-296`：`mut []T ⪯ []T` 单向兼容（`!want.mutable || Boolean(act.mutable)`），反向拒报 `E0345`；`typeSame`（`:458`）严格比对 `Boolean(w.mutable) === Boolean(a.mutable)`；`mut []? T ⪯ []? T` 由可空协变自动支持（核实 `compat.ts` 可空分支支持内层 `compat`）；② `literals.ts:169`：字符串字面量仅兼容只读 `[]u8`（`!want.mutable`），绝不兼容 `mut []u8`；③ `bounds.ts:1331-1375`（类型位泛型实参）与 `operators.ts:261-276`（调用/方法/算符泛型实参）：凡 `isExclusiveViewType(predIx, argResolved) === "yes"` 一律报 `E0515`（`Q10=A`，关 `D370`）；④ `bounds.ts`（`StructDecl` 字段、`EnumDecl` 变体载荷、`walkTypes` `TypeArray.elem`）：凡 `isExclusiveViewType` 报 `E0203`（`Q4=A`），仅允许元组；⑤ `impl_pat.ts`：`slice` 模式携带 `mutable: boolean`，`patBucket` / `recvBucketOf` / `serPat` 区分 `"mut []T"` vs `"[]T"`，保证 `impl Ext for mut []T` 与 `impl Ext for []T` 不撞键且不重叠；⑥ `decl_index.ts#pickProvider`（`:484-504`）与 `call_sig.ts` / `member_access.ts`：`mut []T` 专属 `impl` 优先，无专属时仅回退 **`impl Ext for []T` 的只读 `self` 方法（`p.fn.params[0]?.mode === null`）**，**绝不回退 `mut self` 方法**（`Q6=A`）；⑦ `synth.ts:987,996`：`new stack [n]T { fill: v }` 产出 `{ kind: "TypeSlice", mutable: true, elem }`，全部区间下标 `m[i..j]` 产出 `{ kind: "TypeSlice", elem }`（`mutable: false`，`Q5=A`）；⑧ `ctfe.ts:693,702` / `context.ts:318` / `effect_inferencer.ts:1381` 全部携带 `mutable` 位；⑨ `type_utils.ts:266` / `ctfe.ts:601` 构造/填充 `TypeSlice` 保留 `mutable` 位 |
| **3. 所有权双轨引擎** | `compiler/src/verify/borrow_cfg/build.ts:79,186,208,240`、`borrow_cfg/types.ts:64,80,727`、`verify/ownership_checker.ts`、`verify/flow_summary.ts`、`verify/arena/arena_ownership.ts` | 见 §0.2（双轨令牌 + 16 类流向精确落点）与 §0.4（`!ro`/`!ef` 整块清理与 4 项非切片职责迁出） |
| **4. 降级与参考后端** | `compiler/src/backend/lower/index.ts:188`、`gc_guards.ts:1658`、`gc_roots.ts:1301`、`compiler/src/backend/js/gen.ts`、`run.ts:548,577,663,916`、`arena_emit.ts`、`arena_elide.ts`、`compiler/runtime/jrt.ts`、`compiler/runtime/arena_rt.ts` | ① `gen.ts:159-160,272,377,2146,2251,5241,5742` 与 `lower/index.ts:188`、`gc_guards.ts:1658`、`gc_roots.ts:1301`、`run.ts:548`：区分 `mut[]` vs `[]` 类型键与 `impl` 登记头；② `gen.ts:4115-4130`（及 `gen.ts` 其余 `OwnExpr` 分支）：视图类型施加 `own` 改发 `rt.use(p, st)` 不发 `rt.take`，彻底根治 `D371`；③ `jrt.ts`：`View` 增 `mutable?: boolean`，新增 `slice_mut`/`split_at_mut`/`as_slice`，`recvNode`（`:7690`）返回 `base.mutable ? "mut[]" : "[]"`，扩展方法分派按 `Q6=A` 仅回退 `"[]"` 只读 `self` 方法；④ `arena_rt.ts` + `arena_elide.ts`：新增 `activeSliceMuts` 及全入口反向求交（见 §0.3），移除 `makeSliceView` 逐元素 `arenaSliceMut` 挂载 |

#### `TypeSlice` 构造与浅拷贝点全仓 grep 清单（防复制丢 `mutable` 位）

- **检索目录与命令：** `git grep -n "TypeSlice" -- 'compiler/src/*.ts' 'compiler/src/**/*.ts' ':!*.gen.ts'`（基准 `d9edba98` 实测覆盖 33 个源文件）
- **所有新建 / 浅拷贝 `TypeSlice` 的站点逐一核对：**
  1. `compiler/src/frontend/rd_parser.ts:212`（测试/辅助类型构造）、`:721`（`[]T` 解析，新增 `mut []T` 分支设 `mutable: true`）
  2. `compiler/src/sema/predicates.ts:269`（`{ ...t, elem: subst(t.elem, env) }` — 浅拷贝自动保 `mutable`）
  3. `compiler/src/sema/type_subst.ts:60,159`（核查 `substTypeParams` 是否用 `{ ...t, elem }`，确保保留 `mutable`）
  4. `compiler/src/verify/decl_check/bounds.ts:1028`（`{ ...x, elem: walk(x.elem) }` — 浅拷贝保 `mutable`）
  5. `compiler/src/verify/decl_check/ctfe.ts:535`（`normalizeTy` 构造新节点须保 `mutable`）、`:601`（`fillOpaque` `{ ...act, elem }` 保 `mutable`）、`:638`（`{ ...t, elem }` 保 `mutable`）
  6. `compiler/src/verify/decl_check/synth.ts:987`（区间下标产出只读 `{ kind: "TypeSlice", elem }`，`mutable` 省略/false）、`:996`（`new stack [n]T { fill: v }` 须设 `mutable: true`）
  7. `compiler/src/verify/decl_check/type_utils.ts:266`（`coreToTypeExpr` 从 `CoreType` 还原 `TypeSlice` 须透传 `mutable: t.mutable`）
  8. `compiler/src/verify/effect_inferencer.ts:1408`（`{ ...t, elem }` — 保 `mutable`）
  9. `compiler/src/backend/js/gen.ts:1420,1461`（`{ ...x, elem }` / `{ ...t, elem }` — 保 `mutable`）、`:160`（`dictTmpl` JSON 序列化须包含 `mutable` 位防字典键碰撞）
  10. `compiler/src/backend/js/run.ts:548`（`dictOfInst` 区分 `"mut[]"` vs `"[]"`）、`:577`（`{ ...t, elem }` — 保 `mutable`）
  11. `compiler/src/verify/borrow_cfg/build.ts:79,208,240`（`TypeSlice` → `CoreType { kind: "slice", elem, mutable: t.mutable }` 必须透传 `mutable`！）

---

### 0.2 双轨令牌（`Origin` + `Loan`）、16 类流向与 `D371` 精确落点设计

#### 1. 核心数据结构（全部落在 `ownership_checker.ts` 与 `flow_summary.ts`，零模块级状态）

1. **`Binding` 扩展**（`compiler/src/verify/ownership_checker.ts:220-277`）：
   - 既有 `origin: Set<string>`：严格收窄为**存储令牌集**（`local:<name>@<seq>`、`place:<name>@<seq>`、`in:<name>@<seq>`、`local:<stack>@<frameSeq>`、`static`、`env`、`temp`、`unknown`、`ext`、以及独立 arena 局部根 **`arena_local:<name>@<seq>|<tag>`**）；
   - 新增 `loan: Set<string>`：**借链令牌集**，元素形式为 `loan:<name>@<gen>`，其中 `<name>` 为 `IsExclusiveView` 绑定名，`<gen>` 为该绑定 `loanGen`（每次整体重赋值递进的代际序号）；
   - 新增 `loanGen: number`（初始化为 `0`，对 `IsExclusiveView` 绑定执行规则 3 #4 / #5 整体重赋值时递增 `b.loanGen++`，使所有旧 `loan:<name>@<oldGen>` 自动失效）；
   - `Binding.origin` 与 `Binding.loan` 在 `cloneOf` / `phiMerge`（合流取并集）中对称拷贝与合并；
   - **`arena_local:` 令牌三项隔离规则（落实 `E-M1` 与附录 E.3 #1）**：
     - 在 `verify/arena/arena_ownership.ts` 中将原 `ARENA_TOK_PREFIX = "arena_tok:"` 统一演进为（或沿用并明确语义的）`arena_local:bind:<name>@<bindSeq>|<tag>`（删除 `ARENA_MSLICE_PREFIX = "arena_mslice:"` 与 `!ro`/`!ef` 后缀拆解）；
     - **逃逸判定（`E0328`）**：按令牌**种类**前缀 `isArenaLocalOrigin(t)` 判定（**不看 `seq`/代际**），命中 `return` 或写入 `mut` 形参去向一律报 `E0328`；
     - **块寿命判定（`E0203` / `E0207`）**：解析 `<name>@<bindSeq>` 中的声明序 `bindSeq`（即绑定 `m` 所在词法块的声明序，**不看重赋 `loanGen`**），在 `absorbDest`（`ownership_checker.ts:2321`）中 `ab.seq > b.seq` 报 `E0203`，从而保证内层 `val m: mut []i64 = s.get_mut()?; out = m` 以及回归锚点 `E0203-N47` / `N48` / `N49` 100% 继续报 `E0203`；
     - **绑定锁判定排除（闭环 `C-m3`）**：`frozenHit` / `exclusiveHit` 的“存储宿主命中”分支**显式排除 `arena_local:*`**（对 `m` 自身的借链锁定完全由 `Loan` 轨的 `loan:m@<loanGen>` 承担），确保 `val (h, t) = cur.split_at_mut(1); cur = t; g(h, cur)` 不被旧 `arena_local:cur@...` 误锁。
2. **`FlowImpl` 与 `FlowSummaryFile` 扩展**（`ownership_checker.ts:329-340`、`flow_summary.ts:30-158`）：
   - 删除 `retRo?`、`destsRo?`、`retEf?`、`destsEf?` 四个旧字段；
   - 新增同构字段：
     ```ts
     reborrowRet?: Set<string>;            // 形参名集合（或 "self"）：返回值重借了这些视图形参
     reborrowDests?: Map<string, Set<string>>; // mut 出参名 -> 重借的视图形参名集合
     ```
   - `flow_summary.ts` 的 `FlowImplData`、`buildSummaries`、`parseSummaries`、`diffSummaries`（`W0202` 边集扩大检测）同步序列化/比对 `reborrowRet` / `reborrowDests`；
   - **无 `FlowImpl` 的被调（函数值 `fn(...)`、`dyn` 方法、trait 抽象调用、前向引用）**：按 `C-m2` 规则，返回值与 `mut` 视图出参保守记录所有 `IsView` 形参的重借（在 `callApply` 的 `FlowContract` 分支中，凡返回值或 `mut` 视图出参为视图类型，所有 `IsExclusiveView` 实参绑定均向产物注入 `loan:实参@loanGen ∪ Loan(实参)`）。
3. **统一 `isExclusiveViewCore(model, ty)` 谓词**（`verify/borrow_cfg/types.ts`）：
   - `slice` 且 `ty.mutable === true` → `true`；
   - `name` 且 `ty.name === "mutdyn"` → `true`；
   - `tuple` → `ty.items.some(...)`；`nullable` → `isExclusiveViewCore(ty.inner)`；`Result` → `isExclusiveViewCore(ty.args[0])`；
   - 其余一律 `false`（`[]T`、`str`、`dyn`、`fn` 均为 `false`）。

#### 2. 规则 0（统一锁判定 + 统一祖先冲突原则）精确落点

- **锁判定唯一入口**（重构 `ownership_checker.ts:3145` `frozenHit` 与 `:3517` `exclusiveHit`）：
  - 对绑定 `target`（`name`, `seq`, `loanGen`, `path`）扫描当前存活栈帧中每个 `cand`（`cand !== target && cand.state === "alive"`）：
    - **独占锁 `MutBorrowed`（`exclusiveHit`）**：`cand` 为 `IsExclusiveView` 绑定（或含独占捕获的闭包绑定 `cand.exclusiveLoanCaptures`），且满足：① 存储宿主命中 `target ∈ cand.origin`（仅 `local`/`place`，**排除 `arena_local:*`**，且路径互为前缀）**或** ② 借链命中 `loan:${target.name}@${target.loanGen} ∈ cand.loan`；
    - **冻结锁 `FrozenByView`（`frozenHit`）**：任意存活绑定 `cand` 的 `origin` / `lockSrc` 满足存储命中（排除 `arena_local:*`），**或** `cand.loan` 含 `loan:${target.name}@${target.loanGen}`；
  - 锁命中时的诊断与文案区分（`Q14=A` / `m7`）：
    - 对 `target` 的写 / `mut` 传参 / `own` / `drop` / 独占重借 / **规则 3 #5 后代转移中的 `t`** → 报 **`E0202`**（提示内层块 `{ ... }` 提前结束独占借用作用域）；
    - 对 `target` 的只读访问 / 只读降级命中 `MutBorrowed(cand)` → 报 **`E0106`**（文案显式区分：“位置 `target` 正被独占视图 `cand` 借用，借用期禁只读访问；如需在之后访问请将 `cand` 放入内层块 `{ ... }`”）。
- **同语句多实参 / 元组分量统一祖先冲突原则（重构 `ownership_checker.ts:3554-3659` `CallReserve` / `borrowRoots` / `reserveConflict`）**：
  - 将 `CallReserve` 从单字符串 `Set<string>` 升级为结构化条目表（保持链式 `parent` 支持嵌套调用与两阶段语义 `Q10_swap_len_two_phase`）：
    ```ts
    interface ReserveEntry {
      readonly mode: "mut" | "read" | "reservedMut";
      readonly bindKey: string | null;       // 具名绑定键 `${name}@${seq}`（无绑定临时视图为 null）
      readonly loanSelf: string | null;      // 若为具名 IsExclusiveView 绑定，记 `loan:${name}@${loanGen}`
      readonly loans: ReadonlySet<string>;   // 该实参/分量的 Loan 集合
      readonly tempOrigins: ReadonlySet<string>; // 仅当实参是无绑定临时视图（如 v.as_mut_slice() / v.as_slice()）时，记其底层存储 Origin 绑定键
    }
    ```
  - 两个条目 `A` 与 `B`（至少一方为 `"mut"` 或 `"reservedMut"`，且遵守 `isOwnScope` 两阶段规则）判定冲突（报 `E0106`），**当且仅当满足三者之一**：
    1. **身份重合**：`A.bindKey !== null && A.bindKey === B.bindKey`；
    2. **直接祖先借链关系**：`(A.loanSelf !== null && B.loans.has(A.loanSelf)) || (B.loanSelf !== null && A.loans.has(B.loanSelf))`；
    3. **无绑定临时视图存储根重叠**：`(A.bindKey !== null && B.tempOrigins.has(A.bindKey)) || (B.bindKey !== null && A.tempOrigins.has(B.bindKey)) || (A.tempOrigins ∩ B.tempOrigins ≠ ∅)`。
  - 效果验证：`merge(l, r)`、`g(rl, r)`、`g(h, cur)`、`return (h, t)` 的两方均有各自不同 `bindKey`、互不含对方 `loanSelf`、`tempOrigins` 均为空 → **零冲突放行**；`g(m, m)`、`g(l, l)` 命中条件 1 → `E0106`；`g(m, r)`（`r` 来自 `m`）命中条件 2 → `E0106`；`g(v.as_mut_slice(), v.as_slice())`、`g(v.as_mut_slice(), v)` 命中条件 3 → `E0106`！

#### 3. 规则 3 全 16 条流向精确落点表

| # | 流向 | 精确代码落点 | 实现逻辑 |
| :-: | :--- | :--- | :--- |
| 1 | 局部绑定初始化 `val y = x`（含含独占视图的复合值） | `ownership_checker.ts:1858-1935` (`checkBind`) | 求 `loanSet(st.init)`：若 `isExclusiveViewCore(srcTy)`，要求源 `Alive`（检查 `frozenPlace` + `exclusivePlace`），产出 `Loan(y) = {loan:x@gen} ∪ Loan(x)`、`Origin(y) = Origin(x)` |
| 2 | 只读降级 `val r: []T = m` / `m.as_slice()` / `m[i..j]` / `m[0].as_slice()` / `val d: dyn Tr = m` | `checkBind` + `originOfCore` + 新增 `loanOfCore`（与 `originOfCore` 并行单一递归） | 要求 `m` 非 `MutBorrowed`（`exclusivePlace`）；产出 `Loan(r) = {loan:m@gen} ∪ Loan(m)`，于是 `m` 立即进入 `FrozenByView(r)` |
| 3 | 独占子切片 `m.slice_mut` / `m.split_at_mut` | `checkCallModes` + `callApply` + `loanOfCore` | `m` 为独占接收者须 `Alive`；`ret_view = "selfIn"` 注入 `Origin(m)` 与 `{loan:m@gen} ∪ Loan(m)`；`m` 进入 `MutBorrowed` |
| 4 | 常规重赋值 `x = e`（`x` 为 `var`/`mut`，`loan:x@old ∉ Loan(e)`） | `ownership_checker.ts:2058-2125` (`checkAssign`) | 整绑定重赋对 `IsExclusiveView` 在 `Alive`/`FrozenByView`/`MutBorrowed` 三态均豁免自身 `frozenPlace`/`exclusiveHit` 拦截；`x.loanGen++`（旧 `loan:x@old` 过期）；`x.origin := Origin(e)`（强替换，经 `absorbDest` 查 `E0203`），`x.loan := Loan(e)`（**不参与 `E0203`**） |
| 5 | **借链后代回写转移** `x = e`（`loan:x@old ∈ Loan(e)`） | `ownership_checker.ts:2058-2125` (`checkAssign`) | ① 若 `e` 为具名绑定 `t`（剥 `unwrap` 后为 `ident`/`self`）：检查 `t` 必须 `Alive`（无存活 `loan:t@gen` 命中 `frozenHit`/`exclusiveHit`，且不在当前 `callReserve` 中；否则报 **`E0202`**），检查通过后置 **`t.state = "moved"`**（`t.mayLive = false`）；② 明文豁免 `x` 因持 `loan:x@old` 的同次拆分兄弟及其后代处于 `MutBorrowed`；③ `x.loanGen++`；`x.origin := Origin(e)`（同块内 `Origin` 仍满足 `E0203`，若 `x` 声明在 `arena_local` 块外则照常由 `absorbDest` 报 `E0203` 闭环 `E-M1`）；`x.loan := Loan(e) \ {loan:x@old}` |
| 6 | 元组字面量分量 `(e0, e1, ...)` | `ownership_checker.ts:5517-5540` (`evalSiblings`) | 在 `evalSiblings` 期间开启临时 `CallReserve` 作用域；每个满足 `isExclusiveViewCore(ty)` 的分量按 `"mut"` 查冲突并入预约，其余视图分量按 `"read"` 查冲突并入预约（遵守规则 0 统一祖先冲突原则） |
| 7 | 传参给 `s: mut []T` / `d: mut dyn Tr`（已有独占值，不写 `mut`） | `ownership_checker.ts:4485-4575` (`paramEffMode` + `checkArg`) | **重构 `paramEffMode`（`:4485`）与 `checkArg`（`:4539`）**：区分**调用点标注要求**（`needCallsiteMut = param.mode === "mut" || (isMutDynTy(param.ty) && !isExclusiveViewCore(argTy))`）与**独占预约/冻结检查**（`needExclusive = param.mode === "mut" || isExclusiveViewCore(param.ty)`）；`needCallsiteMut` 缺失报 `E0106`；非 `needCallsiteMut` 却多写 `mut`（如对已有 `m: mut []T` 传给 `s: mut []T` 写了 `mut m`）报 `E0106` 提示直接传 `m`；`needExclusive` 均执行 `reserveConflict(..., "mut")` + `checkFrozen(..., "独占借用")` + `reserveAdd(..., "mut")` |
| 8 | 传参给 `mut s: mut []T` 或从非独占位置隐式擦除至 `mut dyn Tr`（须写 `mut`） | 同 #7 + `applyCallAbsorb` (`:3881`) | 要求调用点写 `mut`；`mut s: mut []T` 经 `applyCallAbsorb` 吸收 `dests`（存储 `Origin`）与 `reborrowDests`（`Loan`）并递增 `s.loanGen++` |
| 9 | 传参给只读 `s: []T` / `d: dyn Tr` | `checkArg` `readArg()` (`:4500`) | 按规则 0 统一祖先冲突原则查 `"read"` 冲突并入预约 |
| 10 | 传参给 `own s: mut []T` / `val _ = own m`（联动关 `D371`） | `ownership_checker.ts:4507-4518` + `gen.ts:4115-4130` | 检查器：`ownMoves` 对所有视图（含 `mut []T` / `mut dyn` / arena 切片守卫）返回 `false`，报 `W0203` 并按重借传参（若形参或目标为 `IsExclusiveView` 走独占重借检查）；**后端 `gen.ts:4115` `OwnExpr`（及 `gen.ts:4592` 辅助路径）**：判定 `isViewType(e.inner.ty)` 为真时**不发射 `rt.take`**（不置 `moved`、不调 `emitClearRoot`/`compUnlinkIfMoved`），统一发 `rt.use(p, st)`，直接根治 `D371`！ |
| 11 | 传参给泛型形参 `u: U` | `decl_check/operators.ts:261-276` + `bounds.ts:1331-1375` | 显式尖括号与隐式推断一律由 `isExclusiveViewType === "yes"` 报 `E0515`（关 `D370`） |
| 12 | `return e` 与 `FlowImpl` / `FlowContract` | `ownership_checker.ts:2583-2645` (`checkRetView`/`recordFlowImplEdge`) + `:3708-3898` (`callApply`/`applyCallAbsorb`) + `flow_summary.ts` | 逃逸 `E0207` / `E0328` **仅查 `Origin(e)`**（完全忽略 `Loan(e)`）；`recordFlowImplEdge` 同步记录形参借链边入 `reborrowRet`/`reborrowDests`；`callApply` 同步返回 `resultLoan` 与 `destLoans`（有 `FlowImpl` 按 `reborrowRet`/`reborrowDests` 映射为 `{loan:arg@gen} ∪ Loan(arg)`；无 `FlowImpl` 按 `FlowContract` 保守映射全部视图形参） |
| 13 | 闭包捕获 `fn[x](...)` | `ownership_checker.ts:2904-2945` (`originOfCore` `closure`) + `:5312-5463` (`checkExpr` `closure`) + 新增 `loanOfCore` `closure` | 捕获列表中任意 `IsExclusiveView` 绑定 `x`（无论默认捕获还是 `mut` 捕获）要求 `x` 处于 `Alive`（查 `checkFrozen` + `exclusivePlace`），并将 `{loan:x@gen} ∪ Loan(x)` 写入闭包值 `Loan`（同时标记该闭包绑定为持独占借链，使其对 `x` 施加 `MutBorrowed` 双向锁，堵死 `Q05`） |
| 14 | `mut dyn` 擦除与转发 `val d: mut dyn Tr = m` / `val d2: mut dyn Tr = d` | `ownership_checker.ts:2711` (`erasedOrigin`) + `loanOfCore` + `consumeInitBody` (`:2380`) | 当源 `d` 已是 `mut dyn`（无 `ToDyn`，DO-2 转发）：`consumeInitBody` 对 `IsExclusiveView` 源要求 `Alive`（查 `checkFrozen` + `exclusivePlace`），`loanOfCore` 产出 `{loan:d@gen} ∪ Loan(d)`，`d` 进入 `MutBorrowed(d2)`（堵死 `Q01`/`Q01c`/`Q01d`） |
| 15 | 控制流合流（`if`/`match`/`catch`/`??`）与循环头 | `ownership_checker.ts:407` (`armOrg` 扩展 `loan: Set<string>`) + `originOfCore` `branch`/`seq` + `loanOfCore` + `phiMerge` | 双轨独立取并集：`Origin = ⋃ Origin_i`，`Loan = ⋃ Loan_i` |
| 16 | 可空窄化 `if opt is some(m)` / `match opt` 与 `for x in m` | `ownership_checker.ts:1761-1856` (`checkBind` `borrow`) | 窄化绑定 `m`（`IsExclusiveView`）：检查 `opt` `Alive`，`Loan(m) = {loan:opt@gen} ∪ Loan(opt)`，臂内对 `opt` 施 `MutBorrowed`；`for x in m`：`lockSrc` / `Loan(x)` 含 `loan:m@gen`，循环体内 `m` 进入 `FrozenByView`（写 `m[i]` 报 `E0202`） |

#### 4. 基线 16 个红队探针 + `D367` / `D371` 纸面推演对照表

| 探针 | 代码关键形态 | 落地 `P38-1` 后纸面推演与预期结论 |
| :--- | :--- | :--- |
| `d367_param_slices_alias.jn` | `g(r: []Vec<i64>, mut s: []Vec<i64>)` 写 `s[0] = own e` | `[]Vec<i64>` 恒只读，`s[0] = own e` 报 **`E0106`**；改为 `mut []Vec<i64>` 后，同源 `r = outer.as_slice()` 存活时 `outer.as_mut_slice()` 报 **`E0202`** → 彻底关闭 `D367` |
| `Q01_mutdyn_copy_alias.jn` | `val d: mut dyn Tw = outer; val d2 = d; val ev = d.peek(); d2.wipe()` | 流向 #14：`d2` 持 `loan:d@0`，`d` 进入 `MutBorrowed(d2)` → `d.peek()` 报 **`E0106`**（关 `D369`） |
| `Q01c_mutdyn_single_peek_wipe.jn` | `val d: mut dyn Tw = outer; val ev = d.peek(); d.wipe()` | 流向 #2/#12：`d.peek()`（`dyn` 无 `FlowImpl` 走 `FlowContract` 保守重借 `self`）使 `ev` 持 `loan:d@0`，`d` 进入 `FrozenByView(ev)` → `d.wipe()` 报 **`E0202`**（关 `D369`） |
| `Q01d_mutdyn_copy_alias_noview.jn` | `val d2: mut dyn Tw = d; d.wipe(); d2.wipe()` | 流向 #14：`d2` 持 `loan:d@0` → `d.wipe()` 报 **`E0202`**（关 `D369`） |
| `Q02_mutdyn_generic_dup.jn` | `twice(both, d)` 隐式推断 `U = mut dyn Tw` | 流向 #11：`operators.ts#instantiateSig` 拦 `IsExclusiveView` → 报 **`E0515`**（关 `D370`） |
| `Q03_mutdyn_param_callsite.jn` | `use1(s)`（`s: []i64` 非独占位置隐式擦除至 `mut dyn Tm` 未写 `mut`） | 流向 #8：非独占位置隐式擦除至 `mut dyn` 须写 `mut` → 仍报 **`E0106`** |
| `Q04_mutdyn_return_flatten.jn` | `fn pass(d: mut dyn Tw) -> mut dyn Tw { return d }; val d2 = pass(mut d); ... d.wipe()` | 流向 #7（已擦除 `d` 多写 `mut` 报 `E0106`）；去掉 `mut` 写 `pass(d)` 后，流向 #12 `FlowImpl.reborrowRet = {"d"}` 令 `d2` 持 `loan:d@0` → `d.wipe()` 报 **`E0202`**（关 `D369`） |
| `Q05_mutdyn_closure_capture.jn` | `val cb = fn[d]() { return d.wipe() }; val ev = d.peek(); cb()` | 流向 #13：`cb` 持 `loan:d@0` 令 `d` 进入 `MutBorrowed(cb)` → `d.peek()` 报 **`E0106`**（关 `D369`） |
| `Q06_tuple_destructure_ro.jn` | `val t: ([]i64, []i64) = (v.as_mut_slice(), w.as_mut_slice()); val (l, r) = t; l[0] = 10` | 原探针显式标 `([]i64, []i64)` 仍报 **`E0106`**；改标 `(mut []i64, mut []i64)` 或 `m.split_at_mut(k)` 后因撤销 S4a（`Q12=A`）合法通过 |
| `Q07_fntype_paren_and_double_mut.jn` | `fn(mut ([]i64))` / `fn(mut mut dyn Tm)` | LL(3) `FnTypeParam` 保持零诊断通过 |
| `Q07b_open_range_index.jn` | `cur[1..]` | 上界必填保持 `E0105` |
| `Q08_generic_explicit_mut_arg.jn` | `Pair<mut dyn Tm, i64>` / `id<mut dyn Tm>(d)` | 流向 #11：`bounds.ts` + `operators.ts` 拦 `IsExclusiveView` 泛型实参 → 报 **`E0515`**（关 `D370`） |
| `Q09_struct_slice_field.jn` | `struct W { s: []i64, n: i64 }` | 只读 `[]i64` 字段保持合法；改为 `mut []i64` 报 **`E0203`**（`Q4=A`） |
| `Q10_swap_len_two_phase.jn` | `s.swap(0, s.len() - 1)` | 改 `s: mut []i64`、`rot(v.as_mut_slice())` 后，接收者 `s` 入 `reservedMut`、嵌套 `s.len()` 在内层 `CallReserve` 走两阶段放行 → 零诊断通过且运行断言正确 |
| `Q11_generic_id_mutdyn.jn` | `val d2 = id(d)` 隐式推断 `U = mut dyn Tw` | 流向 #11 → 报 **`E0515`**（关 `D370`） |
| `Q12_mutdyn_tuple_dup_literal.jn` | `val (a, b) = (d, d)` | 流向 #6：元组字面量同级预约命中同绑定 `d` → 报 **`E0106`** |
| `Q13_mutdyn_generic_dup_tuple.jn` | `dup(d)` 推断 `U = mut dyn Tw` | 流向 #11 新增 **`E0515`**（叠原泛型体 `E0211`/`E0106`） |
| `D371` 探针 | `val m: mut []i64 = s.get_mut()?; match true { _ -> { val __bv: mut []i64 = own m } }; bump(mut m[0])` | 检查器报 `W0203`（`own` 对视图空操作），`gen.ts:4115` 对视图发 `rt.use` 不置 `m` 为 `moved`，离开 `match` 分支后 `m` 解锁、`bump(mut m[0])` 正常执行零 `[READ_MOVED]`（关 `D371`） |

---

### 0.3 `next/04 §4.2` 全入口反向求交 `active_slice_muts` 逐项清单（落实附录 E.3 #2）

#### 1. `ArenaHeader` 与四张侧表对称设计（`compiler/runtime/arena_rt.ts:61-68,288-311,1054-1246,1315-1364`）

- `ArenaHeader` 新增 `readonly activeSliceMuts: ArenaSliceInterval[]`（对应 `next/04 §3.1` `slice_mut_count` + `active_slice_muts: (ptr, byte_len)`；抽象机中以同块槽区间 `{ chunkId, lo, hi }` 精确建模连续字节区间，空切片 `chunkId = -1` 不与任何槽位/区间求交）；
- 四个求交判定函数统一纳入 `activeSliceMuts`：
  - `hasReadConflictForObj(h, id)`：`h.activeMuts.some(objIdEq) || h.activeSliceMuts.some(objIntersectsSlice)`
  - `hasReadConflictForSlice(h, span)`：`span.chunkId >= 0 && (h.activeMuts.some(objIntersectsSlice) || h.activeSliceMuts.some(sliceIntersectsSlice))`
  - `hasWriteConflictForObj(h, id)`：`h.activeMuts.some(objIdEq) || h.activeReads.some(objIdEq) || h.activeSliceReads.some(objIntersectsSlice) || h.activeSliceMuts.some(objIntersectsSlice)`
  - `hasWriteConflictForSlice(h, span)`：`span.chunkId >= 0 && (h.activeMuts.some(objIntersectsSlice) || h.activeReads.some(objIntersectsSlice) || h.activeSliceReads.some(sliceIntersectsSlice) || h.activeSliceMuts.some(sliceIntersectsSlice))`
- **正向登记（`borrow_mut_slice`）**：`arena_rt.ts:1183-1213` 查 `hasWriteConflictForSlice`（四表无重叠），通过后若 `!elideBorrow` 则 `entry.borrow++` 且 `header.activeSliceMuts.push(span)`；`dropArenaGuard`（`:1338`）在 `g.arenaKind === "slice_mut"` 时对称从 `g.header.activeSliceMuts` 按值摘除（未命中抛 FC-3 内部断言），再 `entry.borrow--`；
- **一等 `mut []T` 免逐元素检查点**：`makeSliceView(host, p, header, true, site)` 产出 `{ ..., mutable: true }` 的普通 `View`（**不再挂 `arenaSliceMut`**，彻底退役 `Loc.arenaSliceElem` 的逐元素写检查点与 `arenaSliceElemBorrowMut`，只保留只读 profiling 槽偏移字段 `arenaBase?: number` 供 `JrtProfiler.onArenaSlotAccess` 使用）；
- **`arena_elide.ts` 保守防线**：对 `usageKind === "slice_mut"`，任何区间内有跨函数调用（如 `sort(m)`）或其他 arena 访问时均不得消除 `elideBorrow`（保持 `activeSliceMuts` 与 `KR` 登记常开）。

#### 2. 全部读写与 `@safe` 入口逐项反向求交清单（共 18 类入口，100% 收敛至唯一 `arenaAccess`）

| # | `next/04 §4.2` 语法入口 | 轨 | `gen.ts` / `arena_emit.ts` 落点 | `ArenaOpKind` | 目标槽/字节区间计算 | 反向求交 `active_slice_muts` 落点 | 冲突分流 | 对应 `E46` 运行期反例 |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `s.get()?`（`arena []T` / `arena(mut) []T` / `arena str`） | 默认轨 | `gen.ts:6313` | `borrow_read_slice` | `sliceIntervalOf(s)` = `[s.base, s.base + s.len)` | `hasReadConflictForSlice` → `activeSliceMuts` | `ArenaError.Borrowed` | `e46_arena_mut_slice_vs_get` |
| 2 | `p.get()?`（单对象借用位：`val r = p.get()?`、`foo(p.get()?)`、`p.get()?.m()`） | 默认轨 | `gen.ts:2951,5511,5829,6313` | `borrow_read_obj` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasReadConflictForObj` → `activeSliceMuts` | `ArenaError.Borrowed` | `e46_arena_mut_slice_vs_at_get_borrow` |
| 3 | `p.get()?`（单对象复制位：`return p.get()?`、`var r = p.get()?`、`S{f: p.get()?}`） | 默认轨 | `gen.ts:6313` | `read_copy` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasReadConflictForObj` → `activeSliceMuts` | `ArenaError.Borrowed` | `e46_arena_mut_slice_vs_at_get_copy` |
| 4 | `s.get_opt()`（切片）/ `p.get_opt()`（单对象，如 `s.at(i).get_opt()`） | 可选轨 | `gen.ts:6313` | `borrow_read_slice` / `read_copy` | `sliceIntervalOf(s)` / `resolveObjSlot(p)` | `hasReadConflictForSlice` / `hasReadConflictForObj` → `activeSliceMuts` | `null`（零故障） | `e46_arena_mut_slice_vs_get_opt` |
| 5 | `s.get_mut()?`（整段或子切片 `s[a..b].get_mut()?`） | 默认轨 | `gen.ts:2962,6313` | `borrow_mut_slice` | `sliceIntervalOf(s)` = `[s.base, s.base + s.len)` | `hasWriteConflictForSlice` → `activeSliceMuts`（含部分重叠） | `ArenaError.Borrowed` | `e46_arena_mut_slice_vs_subslice_get_mut` |
| 6 | `p.get_mut()?`（单对象 `s.at(i).get_mut()?` / `p.get_mut()?.m()` / `p.get_mut()?.f = v`） | 默认轨 | `gen.ts:2962,5547,6370,6546` | `borrow_mut_obj` / `write_single` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasWriteConflictForObj` → `activeSliceMuts` | `ArenaError.Borrowed` | `e46_arena_mut_slice_vs_at_get_mut` |
| 7 | `p.set(v)?`（如 `s.at(i).set(5)?`） | 默认轨 | `gen.ts:6313` | `write_single` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasWriteConflictForObj` → `activeSliceMuts` | `ArenaError.Borrowed` | `e46_arena_mut_slice_vs_at_set` |
| 8 | `@safe for x in s` | `@safe` 直访 | `gen.ts:3283` | `borrow_read_slice` | `sliceIntervalOf(s)` = `[s.base, s.base + s.len)` | `hasReadConflictForSlice` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_for_in` |
| 9 | `@safe *p`（值位读 `val v = *p` / 只读实参 `foo(*p)`） | `@safe` 直访 | `gen.ts:4139,5829` | `read_copy` / `borrow_read_obj` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasReadConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_deref_p` |
| 10 | `@safe *s`（切片解引用视图 / `foo(*s)`） | `@safe` 直访 | `gen.ts:4139,5843` | `borrow_read_slice` | `sliceIntervalOf(s)` = `[s.base, s.base + s.len)` | `hasReadConflictForSlice` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_deref_s` |
| 11 | `@safe p.f` / `@safe s[i].f`（单字段读取） | `@safe` 直访 | `gen.ts:4184,4200` | `read_field` | `resolveObjSlot(p/s, index)` = `{chunkId, slot}` | **新增** `read_field` 内按 `objId` 反向查 `header.activeSliceMuts.some(objIntersectsSlice)`（注：对 `activeMuts` 保持 `next/04 §4.2` L367 原语义不查） | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_read_field` |
| 12 | `@safe p.f = v` / `@safe *p = v` / `@safe p.f += v` | `@safe` 直访 | `gen.ts:6590,6602` | `write_single` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasWriteConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_write_field` |
| 13 | `@safe p.m(...)` / `@safe (*p).m(...)` / `@safe s[i].m(...)`（只读 `self` vs `mut self`） | `@safe` 直访 | `gen.ts:5547,5561` | `borrow_read_obj` / `borrow_mut_obj` | `resolveObjSlot(p/s, index)` = `{chunkId, slot}` | `hasReadConflictForObj` / `hasWriteConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_method_call` |
| 14 | `@safe s[i]`（单元素读取 / `foo(s[i])`） | `@safe` 直访 | `gen.ts:4234,5843` | `read_copy` / `borrow_read_obj` | `resolveObjSlot(s, i)` = `{chunkId, slot: s.base + i}` | `hasReadConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_index_read` |
| 15 | `@safe s[i] = v` / `@safe s[i].f = v` / `@safe s[i] += v` | `@safe` 直访 | `gen.ts:6590,6602` | `write_single` | `resolveObjSlot(s, i)` = `{chunkId, slot: s.base + i}` | `hasWriteConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_index_write` |
| 16 | `@safe f(mut *p)` / `@safe f(mut p.f)` | `@safe` 直访 | `gen.ts:5875` | `borrow_mut_obj` | `resolveObjSlot(p)` = `{chunkId, slot: p.base}` | `hasWriteConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_mut_arg_p` |
| 17 | `@safe f(mut s[i])` / `@safe f(mut s[i].f)` | `@safe` 直访 | `gen.ts:5875` | `borrow_mut_obj` | `resolveObjSlot(s, i)` = `{chunkId, slot: s.base + i}` | `hasWriteConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_mut_arg_si` |
| 18 | `@safe fn[mut p.f]` / `@safe fn[mut s[i]]`（闭包 `mut` 捕获） | `@safe` 直访 | `gen.ts:2360-2375` / `gen.ts:2974,3017` | `borrow_mut_obj` | `resolveObjSlot(p/s, i)` = `{chunkId, slot}` | `hasWriteConflictForObj` → `activeSliceMuts` | `RUNTIME_BORROW_VIOLATION` | `e46_arena_mut_slice_vs_safe_mut_capture` |

> **正向补充验证**：不重叠的同一块两个子切片 `val m1 = s[0..2].get_mut()?; val m2 = s[2..4].get_mut()?` 与不重叠单元素 `s.at(3).set(9)?` 均应合法放行；离开 `m` 块后 `active_slice_muts` 摘除且 `KR--`，再调 `s.get()?` / `s.at(0).set(5)?` 均正常放行。

---

### 0.4 `!ro` / `!ef` 逐文件清理清单与 4 项非切片职责迁移核对

- **实际检索目录与正则：**
  ```bash
  git grep -n -E '!ro|!ef|retRo|destsRo|retEf|destsEf|checkOriginWritable|isMutableViewTy|as_mut_slice|elemFrozenHit|markRo|markElemFrozen|parseTokFlags|stripTokFlags|stripRoKeepEf|ARENA_MSLICE_PREFIX|isArenaMutSliceOrigin|isWholeArenaMutSlice|emitArenaMutSlicePassForbidden' -- 'compiler/src/*.ts' 'compiler/src/**/*.ts' ':!*.gen.ts'
  ```
- **逐文件清理清单（全部收敛于 2 个文件）：**
  1. `compiler/src/verify/arena/arena_ownership.ts`：
     - 删除 `ARENA_MSLICE_PREFIX`（`:31`）、`makeFreshArenaMutSliceTok`（`:42`）、`splitArenaTokSuffix` 中的 `!ro`/`!ef` 拆解（`:47-63`）、`isArenaMutSliceOrigin`（`:108`）、`emitArenaMutSlicePassForbidden`（`:190`）；保留 `E0325` 平凡 arena 对象内联数组借用禁令（`emitArenaTrivialBorrowForbidden`）与 `E0328` 逃逸。
  2. `compiler/src/verify/ownership_checker.ts`：
     - 删除 `FlowImpl` 的 `retRo`/`destsRo`/`retEf`/`destsEf`（`:332-339`）与 `recordFlowImplEdge` / `callApply` 中所有读写点（`:2620-2644`, `:3836-3857`）；
     - 删除 `isBuiltinAsMutSliceCall` 与 `rootPath` 中的 `as_mut_slice` 穿透特判（`:855-862`, `:923`, `:4277`）以及 `AF1` 旧冲突建议（`:4466-4469`）；
     - 删除 `parseTokFlags` / `stripTokFlags` / `stripRoKeepEf` / `markRo` / `markElemFrozen`（`:3000-3048`）及 `elemFrozenHit`（`:3185-3221`）；
     - 删除 `checkOriginWritable`（`:4140-4209`）全部切片权限跟随逻辑，并将 `isMutableViewTy`（`:4128`）收窄为仅认 `IsExclusiveView`（`mut []T`、`mut dyn`）；
     - 删除全部 6 处 `!ro`/`!ef` 盖戳点（`:1012` 复合视图形参、`:1772` 模式解构 S4a、`:1831` `for` 锁 `!ef`、`:2686`/`2703`/`2756`/`2792`/`2802`/`2809` 字段与数组/切片下标、`:3819` `as_bytes()`）及 `isWholeArenaMutSlice` 调用点（`:4557`, `:5348`）。
- **4 项非切片职责迁移逐项核对（确保无一遗漏）：**
  1. **只读 guard `borrow T` 不可经视图写（`next/05 §4.1`）**：经只读 guard 投影（如 `g.items.as_mut_slice()`）调用 `as_mut_slice(mut self)` 时，接收者 `mut self` 经过 `placeWriteError`（`:4393-4448`）中保留的 `isReadGuardTy` 逐段扫描直接拒绝报 **`E0106`**；若改为 `g.items.as_slice()` 则返回只读 `[]T`，写元素类型层直报 **`E0106`**；
  2. **`arena []T.get()` vs `arena(mut) []T.get_mut()`**：分别直接返回 `[]T ! ArenaError` 与 `mut []T ! ArenaError`（`arena.jni`），由类型本身完全区分；
  3. **`new stack [n]T { fill: v }` 的 `local:<stack>` 根**：直接定型为 `mut []T`（`synth.ts:996`），天然可写元素；
  4. **`String` / `str` / `literal` 不可变**：`as_bytes()` 返回只读 `[]u8`（`scalars.jni`），任何写元素在类型层直报 **`E0106`**。
- **撤销独占视图 S4a（`Q12=A`）**：
  - `placeWriteError`（`:4235`, `:4417`, `:4449`）中 `pureViewTy(ty)` 检查只阻断只读视图字段（`[]T`/`str`/`dyn`），且结构体/枚举/`[N]T` 已由 `Q4=A` 禁止含 `IsExclusiveView` 字段（`E0203`）；对元组解构 `val (l, r) = t`，`l`/`r` 是独立绑定（`steps.length === 0`），按 `IsExclusiveView` 类型天然允许 `l[i] = v`、`l.swap(...)`、`sort(l)`（无需 `var`，`var` 仅用于重绑头 `l = ...`）。

---

### 0.5 改什么 / 不改什么（范围边界、规范与生成物、`E42`、`std` 清单与 fuzz 号段）

#### 改什么
1. **10 卷规范同批切换**：`next/00`（§1.5/§1.7/附录 A EBNF）、`core/01`（§1.4/§2）、`core/02`（§2.1/§3.5/§4.3）、`core/03`（§1.1/§3.1 L123 `mut dyn` 改独占重借/§3.2/§3.3/§3.7）、`next/01`（§1.2/§4.3 泛型 `¬IsExclusiveView`）、`next/04`（§3.1/§4.1/§4.2 全入口反向查 `active_slice_muts` 与 `m[i]` 免逐元素检查点/§6.6 `Q13=A` 与 `E0325` 退役）、`next/07`（§0–§2 `new stack` 返回 `mut []T`）、`surface/03`（§2）、`next/08`（`E0106` 文案区分只读写与独占借用期只读访问）、`next/09`（`@builtin` 登记 `disjoint_pair = "true"`）；
2. **内建真值源与四大生成物**：更新 `library/builtin/{scalars,vec,arena}.jni`（`Slice<T>` 去 `swap`，新增 `MutSlice<T>` 含 `swap`/`slice_mut`/`split_at_mut(disjoint_pair="true")`/`as_slice`/`index_place`/`index_mut_place`，`[N]T`/`Vec.as_mut_slice -> mut []T`，`char.encode_utf8(self, dst: mut []u8)`，`arena(mut) []T.get_mut -> mut []T ! ArenaError`），运行 `grammar-sync`、`builtin-sync`、`diag-sync`、`attr-sync`（同时更新自动生成的 `next/10`）；
3. **编译器前端、类型系统、双轨所有权检查器与参考后端**：落实 §0.1～§0.4 全部改动与 `D371` 根治；
4. **全仓活跃语料/测试迁移与新回归固化**：
   - `compiler/tests/spec_corpus/` 全部受影响文件（详见 §0.8，含 `E0203-N47`/`N48` 改 `mut []i64`、`E0203-N49` 保持原样、`E0325-P3` 迁移、15 处 `impl ... for []T` 分类迁移），并在任务日志如实记录 **`Q14` 被词法锁迫使新增内层块的精确文件数与处数**；
   - `compiler/tests/runtime/{exec_tests,jrt_tests,ownership_tests,view_tests,fuzz_ops_tests}.ts`、`compiler/tools/soundness_matrix.ts`（含 `E46` 全部 18 类 `next/04 §4.2` 反向求交运行期反例）；
   - `docs/design/specs/tests/{35_k0_axiom_examples,regression_catalog}.md`；
   - 固化 `D367`、`D369`（`Q01`/`Q01c`/`Q01d`/`Q04`/`Q05`）、`D370`（`Q02`/`Q08`/`Q11`）、`D371`、`C-B1`、`C-M1`、`C-M2`、`E-M1`、游标 `while` 推进、`split_at_mut` 解构写与库包装函数为核心回归用例；
5. **`std` 接口清单升版 `v2` → `v3`**：更新 [`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../../plan/2026-12-01_std_modules_and_interfaces_plan.md) 全部 18 个切片写签名至 `mut []T`（`std.slice` 11 项、`std.rand` 2 项、`std.codec.{hex,base64,varint}` 4 项、`std.io` `Read.read` 1 项，明确 `split_at_mut` 归内建、`split_first_mut`/`chunks_mut` 归 `std.slice` 纯库函数）；
6. **提案与台账轨迹更新**：更新 `P-38` 卷首与 `proposal/README.md` 为“第 1 步（`P38-1`）实施完成，待独立验收”；在 `docs/ledger/compiler.md` 追加 `D367`/`D369`/`D370`/`D371`、在 `docs/ledger/ai_friction.md` 追加 `AF1` 轨迹为“已修，待验收线关闭”；
7. **批次 fuzz 种子规划（实施阶段执行）**：新建 [`docs/orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json`](../../orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json)（号段 `[180747000, 180748000)`，已核实与全局 `docs/tests/fuzz_seeds.json` 零重叠），顺序分配 `180747000`（常规档）、`180747001`（`--gc-audit=stress` 档）、`180747002`（`--gc-fault` 档）三枚种子（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。

#### 不改什么
- 不实现 `jrt` 独占借用标签栈与 `EXCLUSIVE_VIOLATION` 故障码（归 `P38-2`）；
- 不修改 `formal/` 下任何 Lean 文件与 `formal/vectors/f1_predicates.json`：**已核实 `E42`（`compiler/tools/formal_diff.ts`）仅检验 `f1_predicates.json` 既有 15 槽向量，`P38-1` 不改变既有 `[]T` 的任何 15 槽谓词值（仅新增导出 `isExclusiveViewType`），因此 `E42` 保持退出码 `0` 零漂移，无需在 `formal_diff.gaps.json` 挂 `formal_lags` 豁免或新登 `FMxx`**；`mut []T` / `IsExclusiveView` 的 Lean 证明与向量同步按批次计划归 `P38-2`；
- 不修改 `.agents/skills/jenny-coding/SKILL.md` 与 `benchmarks/eval/jenny_syntax_card.md`（归 `P38-2`）；
- 不碰 `D372`（`gc? T` `.take()` 非 `gc` 宿主降级，独立排期）；
- 不修改任何历史证据存档文件（`docs/tests/**/*.jn`、`docs/design/archive/`、`library/archive/v2.0_std/`、`compiler/tests/{naming,surface}/corpus_old.jn`）。

---

### 0.6 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点与下游阶段系统清点）

| 编号 | AST 消费点 / 下游阶段 | 防线内容 | 未识别/违例时的失败关闭动作 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `rd_parser.ts:877` (`FnTypeParam`) | LL(3) 精确区分 `mut []T`（类型）、`mut [N]T`（`ParamMode mut` + 数组）、`mut dyn Tr`（类型），`mut []T?` 触发 `W0304` | 歧义或非法前缀报 `E0105`，绝不静默丢 `mut` |
| **FC-2** | `syntax/new_expr/index.ts` | 拦截 `new mut []T` / `new stack mut []T` | 解析期直报 `E0105` 并给 `new stack [n]T` 提示 |
| **FC-3** | 全仓类型键生产点（`surface_ast`、`type_id`、`ctfe`、`context`、`impl_pat`、`effect_inferencer`、`core/types`、`gen`、`run`） | `TypeSlice` 键序列化、判等、模式匹配与 `dictTmpl` 全部携带 `mutable` 位 | 禁止 `mut []T` 与 `[]T` 撞键或跨位合一 |
| **FC-4** | `decl_check/compat.ts` & `literals.ts` | 仅允许单向 `mut []T ⪯ []T` 与 `mut []? T ⪯ []? T`；字符串字面量禁兼容 `mut []u8`；切片元素位保持不变式 | `[]T → mut []T` 与 `"abc" → mut []u8` 直报 `E0345` |
| **FC-5** | `decl_check/bounds.ts` & `operators.ts`（泛型实参双入口） | 类型位（`Struct`/`Enum`/`TypeAlias`/`Trait`/`Impl` 实参）与调用位（自由函数/方法/关联函数/算符的显式与隐式推断实参）统一检查 `¬IsExclusiveView`（含元组/可空/`Result`/别名展开传染） | 命中即报 `E0515`，不允许任何通道绕过（关 `D370`） |
| **FC-6** | `decl_check/bounds.ts`（复合容器字段） | `StructDecl` 字段、`EnumDecl` 变体载荷、`TypeArray.elem` 禁止 `IsExclusiveView`（含别名展开与嵌套复合） | 命中即报 `E0203`（仅放行元组） |
| **FC-7** | `decl_check/decl_index.ts` & `jrt.ts`（扩展 Trait 回退 `Q6=A`） | `mut []T` 方法查找先查 `"mut []T"` 专属 `impl`，未命中仅回退 `"[]T"` 中 `params[0].mode === null` 的只读 `self` 方法 | `impl Ext for []T` 的 `mut self` 方法绝不回退，编译期报 `E0339`/拒匹配，运行期 `recvNode` 按 `"mut[]"` 分派不误派 |
| **FC-8** | `decl_check/synth.ts`（`new stack` & 区间下标） | `new stack [n]T { fill: v }` 产出 `mut []T`；所有区间下标 `v[i..j]`/`a[i..j]`/`s[i..j]`/`m[i..j]` 一律产出只读 `[]T` | `m[i..j]` 尝试写元素在类型层直报 `E0106` |
| **FC-9** | `ownership_checker.ts#placeWriteError` | 对 `[]T`（`mutable !== true`）的任何元素写 / 字段写 / 复合赋值 / `mut` 实参 / `mut self` 直报 `E0106`；保留 `isReadGuardTy` 逐段检查，阻止只读 `borrow T` 经投影调 `as_mut_slice` | 不再依赖 `!ro` 或 `checkOriginWritable`，类型层默认拒绝报 `E0106` |
| **FC-10** | `ownership_checker.ts`（双轨 `Origin` + `Loan` 锁判定） | `exclusiveHit` 与 `frozenHit` 同时检查存储 `Origin`（排除 `arena_local:*`）与当前代际借链 `loan:name@loanGen` | `MutBorrowed` 写/转移/重借报 `E0202`、读报 `E0106`；`FrozenByView` 写/转移/独占重借报 `E0202` |
| **FC-11** | `ownership_checker.ts`（`arena_local:` 三项隔离） | `E0328` 按前缀种类 `isArenaLocalOrigin`（不看代际）；`E0203`/`E0207` 按绑定声明序 `bindSeq`（不看 `loanGen`）；锁判定排除 `arena_local:*` | 内层 `get_mut()?` 赋给外层必报 `E0203`（`E0203-N47/N48/N49`），逃出函数必报 `E0328` |
| **FC-12** | `ownership_checker.ts`（规则 3 #5 后代转移 `C-B1`） | `x = e` 命中 `loan:x@old ∈ Loan(e)` 时，具名绑定 `t` 必须处于 `Alive`（无存活 `loan:t@gen` 且不在 `callReserve`），成功后置 `t.state = "moved"` 并 `x.loanGen++` | `t` 已被借用时（如 `val tv: []T = t; cur = t`）当场报 `E0202`；后续复读 `t` 报 `E0201` |
| **FC-13** | `ownership_checker.ts`（统一祖先冲突原则 `C-M1`） | 调用实参、方法接收者与元组字面量分量共用 `CallReserve` 三条件（同绑定 / 直接祖先 `loan:` / 无绑定临时视图 `tempOrigins`） | `g(m, m)` / `g(r, m)` / `g(v.as_mut_slice(), v.as_slice())` / `(m, m)` / `g(t.p0, t.p1)` 均报 `E0106`；共同祖先兄弟 `merge(l, r)`/`g(h, cur)`/`return (h, t)` 放行 |
| **FC-14** | `ownership_checker.ts`（统一调用点 `mut` 原则 `Q3=3A`） | 拆分 `needCallsiteMut` 与 `needExclusive`；已擦除 `mut dyn` 与 `mut []T` 传同类非 `ParamMode mut` 形参禁写 `mut`，预约由 `IsExclusiveView(paramTy)` 共同触发 | 缺失必需 `mut` 或非 `ParamMode mut` 实参误写 `mut` 均报 `E0106` |
| **FC-15** | `ownership_checker.ts` & `flow_summary.ts`（跨函数与无 `FlowImpl` 保守重借） | `FlowImpl` 持久化 `reborrowRet`/`reborrowDests`；无 `FlowImpl`（函数值/`dyn`/抽象 trait/前向引用）保守将全部视图形参并入重借边 | 跨函数转发 `val d2 = pass(d)` 与闭包捕获 `fn[d]` 必锁定 `d`，报 `E0106`/`E0202`（关 `D369`） |
| **FC-16** | `ownership_checker.ts`（`!ro` / `!ef` 彻底清零） | 整块移除 `!ro`/`!ef`/`retRo`/`destsRo`/`retEf`/`destsEf`/`as_mut_slice` `rootPath` 特判 | `git grep` 残余数为 `0` |
| **FC-17** | `backend/js/gen.ts:4115`（`OwnExpr` 视图分支 `D371`） | `OwnExpr` 对 `isView` 类型不发 `rt.take`、不置 `moved`、不调 `emitClearRoot`，统一发 `rt.use(p, st)` | 视图施加 `own`（`W0203`）运行期 100% 空操作重借，零 `[READ_MOVED]` |
| **FC-18** | `runtime/arena_rt.ts`（`activeSliceMuts` 双向求交 + 逆序平衡） | 全部 7 个 `ArenaOpKind`（含 `read_field`）按槽/区间反向求交 `activeSliceMuts`；`dropArenaGuard` `slice_mut` 先摘 `activeSliceMuts` 再 `KR--` | 默认轨返 `ArenaError.Borrowed`、`get_opt` 返 `null`、`@safe` 抛 `RUNTIME_BORROW_VIOLATION`；摘除未命中抛 FC-3 内部断言 |
| **FC-19** | `backend/js/arena_elide.ts`（`slice_mut` 消除防线） | `slice_mut` 活跃区间内存在跨函数调用（含传出 `m`）或任一别名读写时绝不消除 `elideBorrow` | 保证 `activeSliceMuts` 登记不被误消 |
| **FC-20** | `runtime/jrt.ts`（`slice_mut` / `split_at_mut` 边界前置） | `slice_mut(start, len)` 检 `0 <= start && 0 <= len && start + len <= n`；`split_at_mut(mid)` 检 `0 <= mid && mid <= n` | 越界必抛 `Fault("INDEX_OUT_OF_BOUNDS")`，建立 `I-Disjoint` 运行期底座 |

---

### 0.7 探针维度与撤回变异计划（M1～M6）

1. **核心探针维度**（实现期固化至 `spec_corpus/`、`exec_tests.ts`、`jrt_tests.ts`、`fuzz_ops_tests.ts`）：
   - **语法与类型**：`mut []T` / `mut []? T` / `mut []T?`（`W0304`）、`fn(mut []T)` / `fn(mut [4]i64)` / `fn(mut ([]T))` / `fn(mut mut []T)`、`new mut []T`（`E0105`）、`mut []T ⪯ []T` & `mut []? T ⪯ []? T`、`[]T → mut []T`（`E0345`）、`"abc" → mut []u8`（`E0345`）、`struct`/`enum`/`[N]T` 含 `mut []T`（`E0203`）、泛型实参隐式/显式含 `mut []T` / `mut dyn` / `(mut []T, i64)` / `mut []? T`（`E0515`）、`impl Ext for []T` 只读回退 vs `mut self` 不回退；
   - **双轨 `Origin` + `Loan` 与 16 流向**：`D367`、`D369`（`Q01`/`Q01c`/`Q01d`/`Q04`/`Q05` + `mut []T` 对偶版）、`D370`（`Q02`/`Q08`/`Q11` + `mut []T` 对偶版）、`C-B1`（`val tv: []T = t; cur = t` 报 `E0202` + 多跳借用）、`C-M1`（`merge(l, r)`/`g(rl, r)`/`g(h, cur)`/`return (h, t)` 正例 + `g(m, m)`/`g(v.as_mut_slice(), v.as_slice())`/`g(t.p0, t.p1)` 反例）、`M1`（`fn head` 返回降级 + `while` 游标推进）、`Q3=3A`（`sort(m)`/`use_dyn(d)` 不写 `mut`）、`Q12=A`（`val (l, r) = m.split_at_mut(k); l[0] = 10`）、`D371`（`own m` 视图不触发 `[READ_MOVED]`）、只读 `borrow T` 投影 `as_mut_slice` 报 `E0106`；
   - **`arena` `active_slice_muts` 与 `E-M1`**：§0.3 表全部 18 类入口运行期冲突反例进 `E46`（`fuzz_ops_tests.ts`）+ 不重叠双子切片正例 + `E0203-N47`～`N49` 与内层 `out = m` 报 `E0203`。
2. **撤回变异计划（实施完成后在导出副本上逐刀执行，每刀必红）**：
   - **M1（B1 / `D369`）**：撤回 `Loan` 令牌在 `exclusiveHit`/`frozenHit` 中的匹配 → `Q01c`/`Q01`/`Q04`/`Q05` 与 `mut []T` 对偶反例漏报变红；
   - **M2（B2 / `D370`）**：撤回泛型实参 `¬IsExclusiveView` 检查 → `Q02`/`Q08`/`Q11` 与 `id(m)` 漏报 `E0515` 变红；
   - **M3（C-B1）**：撤回规则 3 #5 中“被转移绑定 `t` 须 `Alive`”检查 → `val tv: []T = t; cur = t; cur[0] = own e` 漏报 `E0202` 变红；
   - **M4（C-M2）**：撤回 `arena_rt.ts` 中 `get()`/`set()`/`@safe` 之一对 `activeSliceMuts` 的反向求交 → 对应 `E46` 反例变红；
   - **M5（E-M1）**：将 `arena_local:` 移出 `E0203` 块寿命检查 → `E0203-N47`/`N48` 与内层 `out = m` 漏报变红；
   - **M6（`D371`）**：将 `gen.ts:4115` 视图 `OwnExpr` 改回发射 `rt.take` → `D371` 回归用例触发 `[READ_MOVED]` 变红。

---

### 0.8 全仓影响面扫描、`spec_corpus/` 迁移归类与 `impact-predict`

#### 1. 活跃语料与代码迁移清点（实际检索目录与正则）

- **`compiler/tests/spec_corpus/` 检索实测（`d9edba98`）**：
  - `mut <id>: []`（正则 `mut[[:space:]]+[A-Za-z_][A-Za-z0-9_]*[[:space:]]*:[[:space:]]*\[\]`）：**34 个文件 / 42 处**（写元素形参改 `s: mut []T`，仅重绑游标保留 `mut cur: []T`）；
  - `new stack `（正则 `new[[:space:]]+stack`）：**29 个文件 / 43 处**（按需要更新为 `val/var buf: mut []T = new stack ...` 或保留只读降级）；
  - `arena(mut) []`（正则 `arena\(mut\)[[:space:]]*\[\]`）：**29 个文件 / 45 处**（含锚点 `E0203-N47`/`N48` 改 `val m: mut []i64 = s.get_mut()?`、`E0203-N49` 保持原样、`E0325-P3` 按 `Q13=A` + `I-MutSlice` 调整 `v_later = m` 顺序至 `bump(mut m[0])` 之后）；
  - `as_mut_slice`：**9 个文件**；`var <id>: []`：**73 个文件**（逐文件甄别写元素改 `val/var m: mut []T = v.as_mut_slice()`，只读游标保留 `var s: []T`）；
  - `mut dyn`：**50 个文件**（核查调用点传已擦除 `mut dyn` 值去掉冗余 `mut`，非独占位置擦除保留 `mut`）；
  - **`impl ... for []T` 15 处精确归类**：
    - 写元素 `mut self`（迁为 `impl ... for mut []i64`，2 处）：`E0106/E0106-N39.jn:8`、`E0106/E0106-N40.jn:8`；
    - 重绑头 `mut self`（保留 `impl ... for []i64`，2 处）：`E0106/E0106-N4.jn:8`、`E0106/E0106-P3.jn:8`；
    - 只读 `self`（保留 `impl ... for []T`，11 处）：`E0202-N9/N10/N11`、`E0207-N24/N25/N26/N27/N83/P14`、`E0339-P60/ext.{jn,jni}`。
- **`spec_corpus/` 之外的活跃代码/测试/文档**：
  - `library/builtin/{scalars,vec,arena}.jni`（随真值源同步）；`library/std/` 与 `benchmarks/**/*.jn{,i}` 实扫均 **0 处**涉及切片写或 `mut dyn`；
  - `compiler/tests/runtime/{exec_tests,jrt_tests,ownership_tests,view_tests,fuzz_ops_tests}.ts`、`compiler/tools/soundness_matrix.ts`；
  - 10 卷规范 + `docs/design/specs/tests/{35_k0_axiom_examples,regression_catalog}.md` + `docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`（18 签名升版 `v3`）。

#### 2. `impact-predict`（针对不改内容、将参与 `impact_scan` 对比的历史 `.jn`/`.jni` 文件）

> **说明**：`impact_scan.ts` 仅比对基准树与当前树中**内容完全相同（sha256 相等）**的 `.jn`/`.jni` 文件；因此我们同批迁移的 `spec_corpus/` 与 `library/builtin/*.jni` 不进入比较，而历史证据存档（`docs/tests/`、`library/archive/v2.0_std/`、`compiler/tests/{naming,surface}/corpus_old.jn`）内容不动但受 `P-38` 规则切换影响，已逐一在基准 `d9edba98` 上实测 `checkFile` 分类如下（75 个基线零错误归 `expected_new_reject`，0 个 `expected_new_accept`，162 个基线已有错误归 `expected_other_change`）：

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/cases/g2_new_stack.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-13_explicit_deref_probes/cases/12a_heap_dyn_direct_pass_ok.jn",
    "docs/tests/2026-11-14_s2_2_2_batch2_probes/pc_val_local.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_d124_fill_probes/s02_stack_i64.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_s2_2_3_batch1_probes/q03_lvalue.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_s2_2_3_batch1_probes/q06_own_rows.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_s2_2_3_batch1_probes/q07_p6_orig.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-18_fix_1118_acceptance_probes/s3_same_dyn_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h03_two_hop_mut_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h09_val_view_copy.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h12_shadow_closure_param_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h13_shadow_closure_param_pos_renamed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h21_pkg/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h21_pkg/lib/mod.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h21_pkg/lib/mod.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15b_copy_mut_writable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p16b_subslice_writable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p17b_fn_return_writable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/r05_test_block_safe.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h10_typeid_alias_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h20_sizeof_composite_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b04_slice_bad_len.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/adv/h06_escape_forms.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/adv2/h08_deref_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d1/h02_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h13_slice_alias_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h14_slice_mut_alias_read.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h15_forin_alias_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h25_slice_read_then_at_set.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h26_slice_read_then_elem_ptr_set.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/h01_bounds.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/h06_arena.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h02_eatm.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h02_sub_eatm.jn",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H08_d304_arena_guard_rebind.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a06_var_reassign_unlock.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a10_copy_then_outer_assign_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c05_indexed_write_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c08_inner_scope_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r03_slice_ext_slice/main.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r05_freeze_state_var_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1a_arr_slice_writeback.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1d_arr_range_slice_writeback.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1h_direct_range_mut_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p2_arena_subslice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_3_next04_cross_sync_probes/A05_safe_index_rw_ok/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_3_next04_cross_sync_probes/A06_get_mut_binding_write_ok/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H14_shadow_user_free_fn_as_bytes_ok/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H15_encode_into_vec_ok/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/R01_runtime_utf8.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H20_scalar_copy_swap_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H21_elem_view_scope_ended_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H22_d233_two_hop_write_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H23_shadow_local_unrelated_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H24_shadow_renamed_pair_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H25_as_mut_slice_pass_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H31_builtin_index_mut_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H35_two_distinct_as_mut_slice_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H37_user_as_mut_slice_shadow_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H43_slice_ext_elem_view/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H43_slice_ext_elem_view/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H44_array_ext_as_mut_slice_ok/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/R01_runtime_swap_d336_slotbuf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/H06_reuse_stack.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q01_mutdyn_copy_alias.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q01c_mutdyn_single_peek_wipe.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q01d_mutdyn_copy_alias_noview.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q02_mutdyn_generic_dup.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q04_mutdyn_return_flatten.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q05_mutdyn_closure_capture.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q07_fntype_paren_and_double_mut.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q08_generic_explicit_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q10_swap_len_two_phase.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q11_generic_id_mutdyn.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/naming/corpus_old.jn",
    "compiler/tests/surface/corpus_old.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-10_s2_1b_stage_recheck_probes/extra/opt_o2.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-10_s2_1b_stage_recheck_probes/extra/opt_o3.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/proto/p9_new_stack_nullable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_d124_fill_probes/s01_stack_vec.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases_v2/v03_d233_struct_view_field.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases_v2/v04_d233_tuple_view_field.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-18_d174_acceptance_probes/p3_ro_dyn_into_mut_dyn.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/cases/r3_02_dyn_position.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h01_two_hop_ro.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h02_loop_merge_ro.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h04_nullable_narrow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h05_nested_slice_mut.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h06_own_self_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h07_closure_own_view_param.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h08_tuple_launder.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h10_shadow_closure_param.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h11_shadow_closure_param_renamed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h14_shadow_place_param.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h15_shadow_closure_return.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h16_shadow_closure_return_renamed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h17_nested_closure_shadow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h18_arm_seq_reuse.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h19_closure_ret_escape.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h20_pkg/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h20_pkg/lib/mod.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h20_pkg/lib/mod.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p11_whole_slice_mut.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q1_ro_param_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q5_ro_param_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v02_slice_elem_write_via_field.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v03_slice_param_elem_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v03b_slice_mut_param_elem_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v03c_slice_var_local_elem_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v11_branded_slice_ro_binding_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h01_readonly_write_paths.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h02_view_escape.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h03_direct_access_failclosed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h04_storable_concrete.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h05_storable_positive.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h06_storable_generic.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h11_e0202_e0325.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h15_e0202_variants.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h22_safe_scopes.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/r03_host_kill_variants.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d3_qualified/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h02_reat.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h02_slice_eat.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h02_slice_sub_eat.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h02_sub_eat.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/h12_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a02_match_bind_escape.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a03_while_escape.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a05_var_reassign_lock.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a09_shadow_inner.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/b01_root_overwrite_view_alive.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/b05_overwrite_mut_guard.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/b06_arr_root_overwrite.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/b09_reassign_root_call_copy_drop.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/b11_call_copy_struct_drop.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c01_mut_arg_overwrite.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c02_loop_carried.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c03_field_host_overwrite.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c04_struct_host_whole_overwrite.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c06a_guard_dead_after_use.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c06b_array_dead_after_use.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c07_get_opt_plain.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p1_d304_assign_escape_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p2_d304_block_tail_escape_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p3_d304_subslice_escape_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l07_arena_slice_view_elem.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l13_generic_alias_obj_vs_elem.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/check/H07_g43_mutdyn.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r03_slice_ext_slice/ext.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r03_slice_ext_slice/ext.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r01a_pat_borrow_two_slices.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r01b_pat_borrow_param_and_temp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r01c_narrow_and_val_item.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r02_dyn_erasure_slice_elem.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r03_closure_and_struct_wrap.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/r04_handle_and_arena_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1e_direct_mut_as_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1g_vec_slice_alias_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1i_range_mut_alias_rejected.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p1k_callee_rebind_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_3_next04_cross_sync_probes/A03_direct_index_write/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_3_next04_cross_sync_probes/A04_direct_index_field_write/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H01_local_encode_utf8_into_as_bytes/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H02_inline_encode_utf8_into_as_bytes/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H03_inline_index_write_literal/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H04_fn_value_contract/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H05_forward_ref_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H06_closure_capture_write/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H07_alias_type_receiver/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H08_branch_merge_vec_or_bytes/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H09_struct_field_holds_bytes/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H16_member_import_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H17_qualified_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H19_paired_jni_method/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H20_dests_out_param_ro/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H21_generic_identity/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H22_own_param_sink/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H23_optional_pattern_bind/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H24_match_option_bind/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H25_vec_of_views/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H26_as_str_chain_trim_bytes/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H27_shadow_local_named_as_bytes/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H28_shadow_renamed_pair/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H29_qualified_mut_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H30_member_import_mut_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H01_match_arm_borrow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H02_nested_index_two_level.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H03_elem_mut_method_push_realloc.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H04_fn_wrapper_ret_ef.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H05_fn_wrapper_two_hop_ef.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H06_same_slice_self_borrow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H07_alias_and_range_hop.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H08_swap_with_elem_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H09_struct_wrap_elem_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H10_for_elem_write_alias.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H11_if_shell_elem_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H12_generic_wrapper_ef.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H13_mut_elem_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H14_elem_field_overwrite.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H15_own_param_elem_view_ret.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H18_closure_mut_capture_frozen.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H19_dests_out_param_ef.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H32_af1_fixrecipe.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H33_two_mut_as_mut_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H34_read_and_mut_as_mut_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H36_val_host_as_mut_slice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H40_member_import_elem_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H41_qualified_elem_wrapper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H42_paired_method_elem_view/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/H43_slice_ext_elem_view/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q03_mutdyn_param_callsite.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q06_tuple_destructure_ro.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q07b_open_range_index.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q12_mutdyn_tuple_dup_literal.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/Q13_mutdyn_generic_dup_tuple.jn",
    "library/archive/v2.0_std/collections/vec.jni",
    "library/archive/v2.0_std/collections/vec_deque.jni",
    "library/archive/v2.0_std/core/tuple.jni",
    "library/archive/v2.0_std/fiber/parallel.jn",
    "library/archive/v2.0_std/fiber/parallel.jni",
    "library/archive/v2.0_std/rand/entropy.jn",
    "library/archive/v2.0_std/rand/entropy.jni",
    "library/archive/v2.0_std/rand/seeded.jn",
    "library/archive/v2.0_std/rand/seeded.jni",
    "library/archive/v2.0_std/slice/ops.jn",
    "library/archive/v2.0_std/slice/ops.jni",
    "library/archive/v2.0_std/slice/sort.jn",
    "library/archive/v2.0_std/slice/sort.jni",
    "library/archive/v2.0_std/str/chars.jn",
    "library/archive/v2.0_std/thread/atomic.jni"
  ]
}
```

---

## 待用户裁定项

无（`P-38 v2.2` 全部 16 项 `P38-Q1`～`Q16` 已于 2026-12-04 附录 F 整案拍板全选 `A`，唯一残余 `E-M1` 已由附录 G 签发闭环；第 0 步全仓扫描未发现新的规范空白或矛盾）。

---

## 请验收线确认项

1. **`E42`（`formal_diff.ts`）零漂移无需挂 `formal_lags`**：经核实 `formal_diff.ts` 仅比对 `formal/vectors/f1_predicates.json` 既有 15 槽向量，`P38-1` 不改动既有 `[]T` 的任何 15 槽谓词值（仅在 `sema/predicates.ts` 新增导出 `isExclusiveViewType`），因此 `E42` 退出码保持 `0`，本单不修改 `formal/` 与 `formal_diff.gaps.json`，亦不新登空 `FMxx`；新增 `mut []T` / `IsExclusiveView` Lean 证明与向量同步按批次计划归 `P38-2`（依据：`formal_pipeline_integration_design.md` §3.1 与交接单 §3）。
2. **`E0325-N2` / `E0325-N4` 迁移口径**：按 `P38-Q13=A`，整段 `arena(mut) []T.get_mut()?` 传给 `mut []T` 形参的 `E0325` 禁令已退役，而平凡 arena 对象内联数组借用（`b.get_mut()?.ids.as_slice()` / `ids.as_mut_slice()` / `ids[0..2]` / `for x in ids`）的 `E0325` 仍有效。拟将 `E0325-N2`/`E0325-N4` 的测试体替换为仍生效的平凡 arena 对象内联数组 `E0325` 负例（例如 `b.get_mut()?.ids.as_mut_slice()` 与闭包/包装函数内联数组取视图），同时另增正例 `E0325-P4`/`P5` 锁定一等 `mut []T` 传参 `take_mut_slice(s.get_mut()?)` 与 `val m: mut []i64 = s.get_mut()?; mut_slice(m)` 合法，保持 `-N` = 负例、`-P` = 正例的语料命名纪律。
3. **`E0325-P3` 迁移口径**：依据 `P38-Q13=A` 与 `I-MutSlice`，将 `val m: mut []i64 = sm.get_mut()?` 升格为一等独占切片后，原 `v_later = m; bump(mut m[0])` 会在只读降级 `v_later` 存活期写 `m` 而撞 `E0202`；拟保持 `D304` 测试目标（同层先声明 `m` 后重绑 `v_later = m` 零 `DOUBLE_DROP`），将两行顺序调整为先 `bump(mut m[0])` 再 `v_later = m; assert(v_later[0] == 11)`。
4. **`makeSliceView` 拆除 `arenaSliceMut` 后保留只读 profiling 基址**：`Q13=A` 退役逐元素写检查点（移除 `View.arenaSliceMut` 与 `Loc.arenaSliceElem`），为保证 `JrtProfiler`（`jrt.ts:6382` `onArenaSlotAccess`）统计 `arena` 切片槽位偏移不退化，拟在 `View` 上仅保留只读数值偏移 `arenaBase?: number`（不参与任何借用或写检查逻辑）。

---

## 实施记录（IMPLEMENTING，2026-12-04，`agy-code`）

### 1. 完成内容总览

按第 0 步设计卡、独立核对线确认答复（4 条确认项 + 补充要求 #1～#5）及交接单范围，全部功能已一次性根本解决落地（**无任何临时补丁 / `TEMP(...)`**）：

1. **规范与真值源同步（12 卷 + 生成物）**：
   - 更新 `docs/design/specs/core/{00_memory_model,01_types,02_ownership_and_borrowing,03_views_and_origin}.md`、`surface/03_stdlib_surface.md`、`next/{00_syntax_and_control_flow,01_traits_and_generics,04_arena,07_stack_dynamic_alloc,08_diagnostics_registry,09_attributes_registry,10_builtins_registry}.md`（含核对线补充 #4 的 `next/04_arena.md` 原 L701 条款）。
   - 更新内建真值蓝图 `library/builtin/{scalars,vec,arena,string}.jni`（新增 `MutSlice<T>` 的 `as_slice`/`slice`/`slice_mut`/`split_at_mut`/`swap`；`Vec.as_mut_slice`/`SlotBuf.as_mut_slice`/`Array.as_mut_slice`/`arena(mut) []T.get_mut` 返回 `mut []T`；`[]T.slice` / 区间下标 `s[a..b]` 恒只读 `[]T`）。
   - 执行 `grammar-sync`、`diag-sync`、`attr-sync`、`builtin-sync`，E1/E2/E3/E26 全部零漂移。
   - 同步 `docs/plan/2026-12-01_std_modules_and_interfaces_plan.md` 至 **`v3`**（全部 18 处签名补齐显式 `mut []T`，明确 `split_at_mut` 为内建、`split_first_mut`/`chunks_mut` 归 `std.slice`）。
2. **前端语法与 `decl_check` 规则**：
   - `lexer`/`parser`/`ast`/`formatter`/`core_type` 支持显式 `mut []T` 与 `mut []? T`（含可空 `mut []T?`）。
   - `sema/predicates.ts` 新增导出 `isExclusiveViewType`（含 `mut []T`、`mut dyn Trait`、含独占视图的元组 / 可空壳）；`sema/bound_alias.ts` `serImplBoundType` 修复 `TypeSlice.mutable` 区分。
   - `decl_check` 落地：`mut []T ⪯ []T` 隐式只读降级（逆向报 `E0345`）；泛型类型实参隐式约束 `¬IsExclusiveView`（`E0515`，同批关 `D370`）；`struct`/`enum`/`[N]T` 字段与元素禁放 `mut []T`（`E0203`）；`typeid<mut []T>()` 报 `E0340`、`sizeof<mut []T>() == 16`；`arena mut []T` / `arena(mut) mut []T` 报 `E0327`；`impl Ext for []T` 对 `mut []T` 接收者走只读降级回退；`mut []T` 与 `[]T` 共享方法名空间且互斥冲突可分派。
3. **双轨 `Origin + Loan` 所有权检查器与 `!ro`/`!ef` 彻底拆除**：
   - `borrow_cfg/{build,types}.ts` 与 `arena/arena_ownership.ts`、`flow_summary.ts`（v2 失败关闭）全面移除 `!ro`/`!ef`（`git grep -n '!ro\|!ef\|retRo\|destsRo\|retEf\|destsEf' compiler/src/ compiler/runtime/` 零代码残留，仅余两行退役说明注释）。
   - `ownership_checker.ts` 落地双轨 `Origin` + `Loan`（`Binding.seq` + `loanGen`/`activeGens`）、规则 0 唯一冻结/排他入口（`frozenHit`/`exclusiveHit`/`ReserveEntry`）、16 条流向表、`mut cur` 重绑、规则 3 #5 借链后代回写转移（`cur = t` + `C-B1`）、控制流壳与元组/结构体/数组字面量 `expectedTy` 贯穿、以及 `checkViewContainer` 补齐 `GC_REF`/`GC_WEAK` `E0203`、`checkAssign` `hasArenaGuardDerived` 守卫（`E0202-N106`）。同批彻底关闭 `D367`、`D369`、`AF1`。
4. **运行时、后端与 `D371` 全入口审计修复**：
   - `compiler/runtime/arena_rt.ts` 落地 `activeSliceMuts` 整段反向求交（覆全 `hasReadConflictForObj`/`hasReadConflictForSlice`/`hasMutConflictForObj`/`hasMutConflictForSlice`、`read_field`、`borrow_mut_slice`、`dropArenaGuard`），保持 `@safe p.x` 单字段读非对称语义；彻底移除 `View.arenaSliceMut` / `Loc.arenaSliceElem`，按确认项 #4 仅在 `View` 保留只读统计字段 `arenaBase?: number` 供 `JrtProfiler` 使用。
   - `compiler/runtime/jrt.ts` 支持 `View.mutable`、`MutSlice.{as_slice,slice,slice_mut,split_at_mut,swap}`、`RPat` `k:"s"` `m?:true` 只读回退匹配；`gen.ts` `coerce` 在 `mut []T -> []T` 处调 `rt.demote`、`rpatCode` 发射 `m:true`。
   - **`D371` 全入口审计与修复**：
     - `compiler/src/backend/js/gen.ts:2248,4138`：`isViewExprType` 精确对齐 `ownership_checker.ts#ownMoves`（`isViewType === "yes" && needsDropType === "no"`），纯视图（含 `arena(mut) []T.get_mut()?` 守卫、`mut []T`、`[]T`、`str`、纯视图结构体）`OwnExpr` 统一发射 `rt.use(p, st)`；含 `gc` 字段的视图结构体（`ViewGc { s: []i64, g: gc Node }`）因 `NeedsDrop = yes` 仍走 `rt.take` + `emitClearRoot`。
     - `compiler/src/backend/lower/gc_roots.ts:705`：`isViewType` 同步收紧为 `isViewType === "yes" && needsDropType === "no"`，确保纯视图 `own` 不误标为消费点而 `ViewGc` 正确清理复合根（已由 `exec_tests.ts` #185 在 `--gc-audit=stress` 下验证）。
     - `compiler/src/backend/lower/gc_guards.ts:473,1390` 与 `compiler/src/backend/js/arena_elide.ts:1209,2088` 复核完毕：纯视图不持 `gc` 守卫且 `arena_elide` 仅消除非逃逸区间，`OwnExpr` 改走 `rt.use` 后与静态 `W0203` 空操作完全一致，无多余清根或错误消除。
     - `compiler/src/backend/js/arena_elide.ts:1716,1733,2139`：`borrow_mut_slice` 计入 `isMut` 冲突防线（M4b 锚点），防止 `s.get_mut()?` 在后续 `s.get()?` 存在时被错误消除。
     - `compiler/src/backend/lower/gc_typeinfo.ts:273`（`canonicalGcTypeKey`）复核记录：`[]T` 与 `mut []T` 共享 16B 胖指针布局（`slice(...)` 不带 `mutable`），视图在栈槽内 `typeIdx = 0` 且禁入 `gc`/`heap` 宿主（`E0203`），共享键不会引发类型信息混淆。
5. **全仓语料与测试迁移 + 新增用例**：
   - 迁移全部既有 `spec_corpus`（44 份受新规则影响文件 + `E0203-N47`/`N48`，保留 `E0203-N49` 原样、`W0306-N2`、`E0325-N2`/`N4` 按确认项 #2 替换为平凡对象内联数组负例、`E0325-P3` 按确认项 #3 调序、`E0339-P60` 补 `MutSliceExt`）。
   - 新增 **42 份 `spec_corpus` 用例**（全部负例严格遵循“一分支一文件”）：`E0106` `N87..N96` + `P27..P28`、`E0202` `N135..N142` + `P32`、`E0203` `N61..N67`、`E0325` `P4..P5`、`E0327` `N9..N10`、`E0340` `N9`、`E0345` `N426..N427`、`E0515` `N80..N85`、`W0203` `N8`。
   - 更新 `jrt_tests.ts`（`D283` 补 `"mut []T"`）、`exec_tests.ts`（新增 #185 `D371` 全场景运行 + `--gc-audit=stress` 回归）、`fuzz_ops_tests.ts`（新增 #20 `C-M2` `active_slice_muts` 全入口反向求交矩阵与 `@safe p.x` 非对称验证）、`arena_elide_diff.ts`（新增 `e2e_p38_slice_get_then_get_mut_borrowed` / `e2e_p38_slice_get_mut_then_get_borrowed`）。
6. **台账与提案状态同步**：
   - `docs/ledger/compiler.md`：`D367`、`D369`、`D370`、`D371` 状态更新为 `已修，待验收线关闭`（仅追加状态轨迹）；经 `ledger_seq.ts alloc D` 领号登记两项 fuzz 检出的 `origin/develop` 基线既有缺陷 `D376`、`D377`。
   - `docs/ledger/ai_friction.md`：`AF1` 更新为 `已修，待验收线关闭`（仅追加状态轨迹）。
   - `docs/ledger/formal.md`：按确认项 #1 经 `ledger_seq.ts alloc FM 1` 领号登记 **`FM2`**（Lean 模型缺 `mut []T` / `IsExclusiveView`，归 `P38-2` 清零，不改 `formal/` 与 `formal_diff.gaps.json`）。
   - `docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md` 与 `docs/design/specs/proposal/README.md` 同步更新为 `第 1 步（P38-1）实施完成，待独立验收`。

### 2. `Q14` 词法锁新增内层块精确统计（交接单专项要求）

基于 `git diff origin/develop -- compiler/tests/spec_corpus/ compiler/tests/runtime/` 实测统计，全仓既有迁移用例中因词法锁（无 NLL）需要新增 `if true { ... }` 内层作用域块的文件共 **9 个文件 / 12 处**：
- `compiler/tests/spec_corpus/E0106/E0106-P8.jn`：1 处（`write_via_subslice`）
- `compiler/tests/spec_corpus/E0106/E0106-P9.jn`：3 处（`from_var_vec`、`from_own_vec`、`from_mut_guard`）
- `compiler/tests/spec_corpus/E0106/E0106-P10.jn`：2 处（`closure_mut_cap`、`closure_borrow_cap`）
- `compiler/tests/spec_corpus/E0106/E0106-P11/case.jn`：1 处（`roapi.id_ro`）
- `compiler/tests/spec_corpus/E0202/E0202-P30.jn`：1 处（`two.b.as_mut_slice`）
- `compiler/tests/spec_corpus/E0202/E0202-P31.jn`：1 处（`outer.as_mut_slice`）
- `compiler/tests/spec_corpus/E0339/E0339-P59.jn`：1 处（`v.as_mut_slice`）
- `compiler/tests/spec_corpus/E0339/E0339-P60/case.jn`：1 处（`v.as_mut_slice`）
- `compiler/tests/runtime/exec_tests.ts`：1 处（`builtin_prep3_swap_d336.jn` 中 `sv2` 拆分至独立块）

### 3. 提交态实测验证汇总

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 全量回归 | `cd compiler && node tools/regress.ts` | **46 / 46 项通过**（E16 `3049/3049`、E18 `141`、E20 `185`、E27 `1206` 0 异常、E29 `960` 0 异常、E41 `79` 例 0 分歧、E42 `120/120` & `198/198`、E45 `14/14`、E46 `20/20`） |
| 覆盖清单 | `cd compiler && node tools/regress.ts --catalog` | **310 / 310 一致**（exit 0） |
| 类型检查 | `cd compiler && npm run typecheck` & `npm --prefix tools run typecheck` | **tsc 0 错误** |
| 文档断链 | `cd compiler && node tools/docs_audit.ts` | **0 断链** |
| 影响扫描 | `node tools/impact_scan.ts` / `preflight.ts`（对照 `origin/develop`） | **预测清单之外 0 处变化**（新增拒绝 0 预测外、新增接受 0、其他诊断变化 0 预测外，`preflight.ts` exit=0） |
| 常规档 fuzz | `cd compiler && node tools/fuzz.ts --n 3000 --seed 180747000` | 健全性缺陷 **0**（内存）/ **0**（类型）、审计缺陷 **0**、R5b **0** |
| GC stress 档 fuzz | `cd compiler && node tools/fuzz.ts --n 3000 --seed 180747004 --gc-audit=stress` | 接受 339（干净 255）/ 拒绝 1697 / 456,210 步；健全性缺陷 **0**、审计缺陷 **0**、R5b **0**（注：前序种子 `180747001` 与 `180747003` 各检出 1 条 `origin/develop` 基线既有缺陷，均 1:1 复现验证并分别登记为 `D376`、`D377`） |
| GC fault 档 fuzz | `cd compiler && node tools/fuzz.ts --n 3000 --seed 180747002 --gc-fault` | 接受 1415（干净 1200）/ 1.29M 步；健全性缺陷 **0**、审计缺陷 **0**、R5b **0** |

（上述批次 fuzz 种子全部登记在批次文件 `docs/orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json`，未碰全局 `docs/tests/fuzz_seeds.json`。）

### 4. 撤回变异自验（全部 7 项，在导出副本 `/tmp/jenny_mut_p38` / `/tmp/jenny_mut_m6` 执行并已清理）

| 变异 | 撤回点 | 执行门禁 | 翻红证据 |
| :--- | :--- | :--- | :--- |
| **M1（B1 / `D369`）** | `ownership_checker.ts` `bindingMatchesLoan` 恒返 `false` | `spec_corpus --strict` | exit=1：`E0106-N88`、`E0202-N106/N112/N114/N118/N123/N136..N142` 均缺诊断翻红 |
| **M2（B2 / `D370`）** | `decl_check/{bounds,check,operators}.ts` 禁用 `isExclusiveViewType` 泛型实参检查 | `spec_corpus --strict` | exit=1：`E0515-N80..N85` 全部缺 `E0515` 翻红 |
| **M3（C-B1）** | `ownership_checker.ts:2512` 禁用 `consumeInitBody` 对独占视图重借/后代回写的 `checkFrozen` | `spec_corpus --strict` | exit=1：`E0202-N112`、`E0202-N139` 缺 `E0202` 翻红 |
| **M4（C-M2）** | `arena_rt.ts:293` 禁用 `activeSliceMuts` 反向求交判断 | `fuzz_ops_tests.ts`（E46） | exit=1：`19 passed, 1 failed`（`clash_at_get 期望 410，实得 20`） |
| **M4b（`arena_elide`）** | `arena_elide.ts:1716,1733` 从 `isMut` 移除 `borrow_mut_slice` | `arena_elide_diff.ts`（E41） | exit=1：`❌ 分歧 e2e_p38_slice_get_mut_then_get_borrowed: OFF=err(ArenaError.Borrowed) vs ON=ok(10:i64)` |
| **M5（E-M1）** | `ownership_checker.ts:2429` 跳过 `parseArenaGuardBind` 的 `E0203` 块寿命检查 | `spec_corpus --strict` | exit=1：`E0203-N47`、`E0203-N48`、`E0203-N49` 缺 `E0203` 翻红 |
| **M6（`D371`）** | `gen.ts:4138` 禁用纯视图 `OwnExpr` 走 `rt.use` 分支（改回 `rt.take`） | `exec_tests.ts`（E20） | exit=1：`Violation [Error]: [READ_MOVED] 槽 m 已移交 @d371.jn:21:5` |

### 5. 没做 / 交接

- `formal/` Lean 形式化模型新增 `mut []T` 与 `IsExclusiveView` 谓词及 `FM2` 清零：按批次拆分交接给 **`P38-2`**。
- 标准库 `std.slice` 实现（`split_first_mut`、`chunks_mut` 等）及 `std` 全仓应用 `mut []T`：按 `v3` 接口计划交接给后续 `std` 批次。
- 两项新检出并登记的基线既有缺陷 `D376`、`D377`：与 `P-38` 根因独立，留待后续独立排期单修复。

---

## 返工记录（REWORK，2026-12-04，`agy-code`）

### 1. 根因与根本修复（无临时补丁）

- **根因**：上一轮 `gen.ts#isViewExprType` 仅读取 `this.gcState.lower?.predIndex`；严格无 `gc` 语法的程序跳过 `lowerModuleGc`，导致 `predIndex` 为 `undefined` 并落入按语法形状手写的回退分支（`TypeTuple.some` 将 `(Vec<i64>, []i64)` 误判为纯视图而发射 `rt.use` 引发 `DOUBLE_DROP`，同时对纯视图结构体 `struct PureView { s: []i64 }` 误判为非视图）。
- **根本修复**：
  1. 在 `compiler/src/backend/lower/gc_typeinfo.ts` 提取并导出 `createPredIndex(input)`（经 `compiler/src/backend/lower/index.ts` 统一再导出，`createGcTypeInfoRegistry` 同步复用，零重复代码）。
  2. 在 `compiler/src/backend/js/gen.ts` 新增实例成员 `this.predIndex: PredIndex | null = null`（零模块级可变状态，E37 零新增），在 `JsGen.generate()` 中**无论程序是否含 `gc` 语法**均调用 `const lowerInput = buildLowerGcInput(genFiles); this.predIndex = createPredIndex(lowerInput)`（含 `gc` 语法时复用同一 `lowerInput` 传入 `lowerModuleGc(lowerInput)`，非 `gc` 程序仍跳过 GC 降级保持零额外代码）。
  3. 彻底删除 `gen.ts#isViewExprType` 全部手写形状回退代码（`TypeSlice`/`TypeDyn`/`TypeFn`/`str`/`TypeNullable`/`TypeTuple.some`），统一仅经检查器同一谓词 `isViewType(ix, resolved) === "yes" && needsDropType(ix, resolved) === "no"` 判定（并补齐 `substSelfType(t, this.implSelf)` 与 `withTypeParams(baseIx, tps)` 作用域化）。

### 2. `for own` 与 `own` 形参/实参路径复核证据

逐点核查 `compiler/src/backend/js/gen.ts` 全部 `own` 入口，均唯一经 `OwnExpr` → `isViewExprType` 谓词判定：
- **`OwnExpr`（`gen.ts:4134-4141`）**：唯一判定位，调用 `this.isViewExprType(innerTy)`；仅当 `isViewType === "yes" && needsDropType === "no"` 时发 `rt.use(p, st)`，否则发 `rt.take(p, st)` + 清理根。
- **`for own x in own c`（`gen.ts:3560`）**：`this.gv({ kind: "OwnExpr", inner: s.iter, span: s.iter.span })` 直接转入 `OwnExpr` 分支；`[2](Vec<i64>, []i64)` 因 `needsDropType === "yes"` 走 `rt.take` 移入 `<for own>` 槽后由 `rt.drainAt` 逐元素消费（零 `DOUBLE_DROP`），`[2]PureView` / `[2]str` 因 `isViewType === "yes" && needsDropType === "no"` 走 `rt.use` 复制入 `<for own>` 槽（原数组保持存活、零 `READ_MOVED`）。
- **`own` 实参路径（`gen.ts:5833-5835` `arg`、`gen.ts:5791` `argPlace`、`gen.ts:5950` `argOwned`、`gen.ts:1121` `shouldDeferCallArg`）**：全部收敛至 `arg()` 中 `this.gv(a.value.kind === "OwnExpr" ? a.value : { kind: "OwnExpr", inner: a.value, span: a.value.span })` → `OwnExpr` → `isViewExprType`；被调侧 `gen.ts:2123` `owned = p.mode === "own" && !(isHook && p.isSelf)` 接管该值并在函数出口析构一次。

### 3. 新增无 `gc` 运行期回归与撤回变异（M6b）

- **新增回归**：`compiler/tests/runtime/exec_tests.ts` #186（`d371_non_gc.jn`，严格零 `gc` 语法并断言 `ld.gcLower === undefined`），固化 5 条非 `gc` 场景并全部断言 0 违例、精确返回值与 0 泄漏：
  - `check_h61_tuple_own_param`（`H61`：`(Vec<i64>, []i64)` 经 `own` 形参，`= 42`）；
  - `check_h63_tuple_local_own`（`H63`：本地 `val t2 = own t`，`= 42`）；
  - `check_h65_nullable_tuple_own_param`（`H65`：`(Vec<i64>, []i64)?` 经 `own` 形参，`= 57`）；
  - `check_h60_h62_pure_view_struct_own`（`H60`/`H62`：非 `gc` 纯视图结构体 `struct PureView { s: []i64 }` 本地 `own` + `own` 形参后仍可读 `w.s[0]`，`= 57`）；
  - `check_for_own_tuple_and_pure_view`（`for own` 消费 `[2](Vec<i64>, []i64)` + `[2]PureView`，`= 53`）。
- **撤回变异 M6b（导出副本 `/tmp/jenny_mut_m6b`，已清理）**：
  - 撤回操作：在导出副本 `compiler/src/backend/js/gen.ts#isViewExprType` 恢复仅查 `this.gcState.lower?.predIndex` + 无 `gc` 形状回退（`TypeTuple.some`）。
  - 执行命令：`cd /tmp/jenny_mut_m6b/compiler && node tests/runtime/exec_tests.ts`（exit=1）。
  - 翻红输出：`AssertionError [ERR_ASSERTION]: check_h61_tuple_own_param 应 0 违例通过，实际：violation [DOUBLE_DROP] Vec 缓冲区（分配于 d371_non_gc.jn:23:3）被重复释放 @d371_non_gc.jn:25:3`。

### 4. 返工提交态实测验证

- `cd compiler && node tools/regress.ts`：**46 / 46 项通过**（202.6s；E16 `3049/3049`、E20 **`186 passed`**、E37 `16/16` 一致、E43 `0` 导入违规、E44 `29/29`、E46 `20/20`）。
- `cd compiler && node tools/regress.ts --catalog`：**310 / 310 一致**。
- `cd compiler && npm run typecheck` & `npm --prefix tools run typecheck`：**tsc 0 错误**。
- `node tools/preflight.ts --task T-20261204-p38-1-mut-slice-core --base develop`：全部通过（exit=0）。

---

## 返工记录（第 2 轮，2026-12-04，`agy-code`）

### 1. 补齐非 `gc` `D371` 原始形态回归（不改实现代码）

- 在 `compiler/tests/runtime/exec_tests.ts` #186（严格不含 `gc` 语法、断言 `ld.gcLower === undefined` 的 `d371_non_gc.jn` 程序）追加 `check_h70_d371_arena_nongc()`（照搬留出探针 `rework/H70_d371_arena_nongc.jn`：`arena(mut) []i64` 经 `s.get_mut()?` 得到守卫 `m: mut []i64`，内层 `if true` 块中 `val k: mut []i64 = own m; k[0] = 55`，内层块结束后外层执行 `m[0] = 99; got = m[0]`，再 `s.get()?` 返回 `got + r[0] + r[1] + 45`），断言 0 违例、返回值 `253n` 与 0 泄漏。
- 编译器实现代码本轮未改动（无需更新台账）。

### 2. 撤回变异 M6c（导出副本 `/tmp/jenny_mut_m6c`，已清理）

- **撤回操作**：在导出副本删除 `compiler/src/backend/js/gen.ts` 中非 `gc` 程序构造 `PredIndex` 的语句 `this.predIndex = createPredIndex(lowerInput);`。
- **执行命令**：`cd /tmp/jenny_mut_m6c/compiler && node tests/runtime/exec_tests.ts`（exit=1）。
- **逐字翻红输出**：
  `AssertionError [ERR_ASSERTION]: check_h70_d371_arena_nongc 应 0 违例通过，实际：violation [READ_MOVED] 槽 m 已移交 @d371_non_gc.jn:85:5`

### 3. 提交态实测验证

- `cd compiler && node tools/regress.ts`：**46 / 46 项通过**（202.7s；E16 `3049/3049`、E20 `186 passed`、E37 `16/16`、E43 `0` 违规、E44 `29/29`、E46 `20/20`）。
- `cd compiler && node tools/regress.ts --catalog`：**310 / 310 一致**。
- `cd compiler && npm run typecheck` & `npm --prefix tools run typecheck`：**tsc 0 错误**。
- `node tools/preflight.ts --task T-20261204-p38-1-mut-slice-core --base develop`：全部通过（exit=0）。

---

## 需留意事项（告知）

1. **运行期文件真实路径与 `E46` 映射核实**：交接单与提案将参考运行期简称为 `jrt.ts` / `arena_rt.ts`，仓库真实路径为 `compiler/runtime/jrt.ts` 与 `compiler/runtime/arena_rt.ts`（配合 `compiler/src/backend/js/{gen,run,arena_emit,arena_elide}.ts`）；`regress.ts` 中 `E46` 对应 `compiler/tests/runtime/fuzz_ops_tests.ts`，全部 `next/04 §4.2` 反向求交 `active_slice_muts` 运行期反例已并入 `E46` #20。
2. **新登记 3 条台账**：
   - `docs/ledger/formal.md` 新增 **`FM2`**（Lean 形式化模型暂缺 `mut []T` / `IsExclusiveView`，不挂 `formal_diff.gaps.json` 棘轮豁免，归 `P38-2` 清零）。
   - `docs/ledger/compiler.md` 新登记两项实施期 `--gc-audit=stress` fuzz 检出的 `origin/develop` 基线既有缺陷（均已 1:1 在 `origin/develop` 独立复现，与 `P-38` 根因独立）：
     - **`D376`**（🔴 Major，`seed=180747001`，`E0207-P38.jn` 变异 `val (c, d) = own tmp` 触发 `[UAF]`）。
     - **`D377`**（🟡 Minor，`seed=180747003`，`W0308-N16.jn` 变异 `make_cb(own c)` 触发 `[GC_AUDIT_DANGLING_ROOT]`）。
3. **`D371` 精确谓词口径**：`gen.ts#isViewExprType` 与 `gc_roots.ts` 对齐 `ownership_checker.ts#ownMoves`，仅对 `isViewType === "yes" && needsDropType === "no"` 走 `rt.use`（不移交、不清根）；同时含视图字段与 `gc` 字段的复合结构体（`ViewGc { s: []i64, g: gc Node }`）因 `NeedsDrop = yes` 仍正常走 `rt.take` + `emitClearRoot`，已在 `exec_tests.ts` #185 `--gc-audit=stress` 下锁死。
4. **`gc_typeinfo.ts` 共享键**：`canonicalGcTypeKey` 对 `[]T` 与 `mut []T` 共享 `slice(...)` 键（两者同为 16B 胖指针且禁入 `gc`/`heap` 宿主）。
5. **额外补迁 7 份既有 `E0106-N*` 语料**：`preflight.ts` 第 6 项 `impact_scan` 检出 `E0106-N39/N40/N47/N74/N82/N83/N86` 含旧 `mut xs: []T` 辅助函数噪声或 `!ro` 注释，已同批迁为干净的 `P-38` 写法，`preflight.ts` 全项退出码 `0`。

---

## 流程摩擦

无。
