# T-20261122-d233-readonly-view-write：修复只读视图经转存或结构体转手后可写（台账 `D233`）

- **Agent：** agy-code（第 0 步设计卡 + 编码实现）
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261122-d233-readonly-view-write.md) · [编译器台账 `D233`](../../ledger/compiler.md) · [复核探针 `q1`～`q5`](../../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/results.txt) · [P-07 附录 D.2 / F 探针 `p11`～`p17b`](../../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt) · [用户决策 Q1](../../orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q1.md)（`§拍板记录`，提交 `9205d4b3`）
- **分支和起点：** `orch/T-20261122-d233-readonly-view-write`，基准 `origin/develop` `36e1a33a`（Q1 拍板提交 `9205d4b3`；初版实现 `a7fbf270`；返工 1 实现 `bd899094`）

---

## 1. 现状分析与全链路触点扫描

### 1.1 复现基线实测（`af23f26e`）

对复核探针与 P-07 附录 D.2 / F M1 探针逐一运行 `node compiler/src/jenny.ts check <文件>` 实测结果：

| 探针文件 | 核心写法 | 基线实测 | 原因定位 |
| :--- | :--- | :--- | :--- |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q1_ro_param_write.jn` | `fn h(xs: []i64) { xs[0] = 9 }` | 报 `E0106`（`不能给只读绑定 xs 赋值`） | `checkAssign`（`ownership_checker.ts:1228`）查 `!b.mutable` 命中只读形参 `xs` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q5_ro_param_mut_arg.jn` | `fn f(xs: []i64) { return g(mut xs) }` | 报 `E0106`（`mut 实参必须是 var 或 mut 形参`） | `checkArg`（`ownership_checker.ts:2812`）调 `placeMutable(eff.expr)` 命中 `!b.mutable` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn` | `fn h(xs: []i64) { var l: []i64 = xs; l[0] = 9 }` | **0 诊断通过** | `checkAssign:1228` 只看当前绑定 `l.mutable`（`var` 为 `true`），不检查视图绑定 `l.origin`（`{in:xs}`）中的根 `xs` 是否可写 |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn` | `k(v.as_slice())` 内 `var w = xs; w[0] = 9` | **0 诊断通过**（`run` 失败：调用方 `v[0]` 被改写为 9） | 同 `q2` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn` | `struct W { s: []i64 }; fn g(mut w: W) { w.s[0] = 9 }` | **0 诊断通过** | `checkAssign:1228` 只看根绑定 `w.mutable`（`mut` 形参为 `true`），不检查左值路径经过了视图字段 `w.s`（`core/02 §3.5` 第 276 行“视图路径默认只读”） |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn` | `m: []Node` → `var m2 = m; m2[0] = ...; g(mut m2)` | **0 诊断通过** | `checkAssign:1228` 与 `placeMutable:2721-2738` 均只查 `m2.mutable` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn` | `m: []Node` → `var sub = m[1..3]; g(mut sub)`（另含 `mut m` 的 `g(mut m[1..3])`） | **0 诊断通过** | `placeMutable:2721-2738` 沿 `index` 下钻只看 `sub.mutable` / `m.mutable`，不看 `sub.origin`（`{in:m}`） |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn` | `m: []Node` → `var m3 = id_slice(m); g(mut m3)` | **0 诊断通过** | `m3.origin` 已有 `{in:m}`（经 `FlowImpl(id_slice)` 传播），但 `placeMutable` 不检查 `m3.origin` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15b/p16b/p17b_*_writable.jn` | 同上三例，但外层形参为可写 `mut m: []Node` | **0 诊断通过** | 按 Q1 = A 拍板口径继续放行 |

### 1.2 根因定位（`ownership_checker.ts` 与 `borrow_cfg/build.ts`）

当前编译器里“位置是否可写”的判定分散在 `compiler/src/verify/ownership_checker.ts` 的 **5 处消费点**，且存在四层缺口：

1. **判定未收口成单一入口**：
   - `checkAssign`（`ownership_checker.ts:1228-1240`）直接写 `if (!b.mutable)` + `this.guardAccess(...)`，未走 `placeMutable`；
   - `checkArg`（`ownership_checker.ts:2812`）、`checkReceiver`（`ownership_checker.ts:3168`）、`checkExpr` 的 `mut dyn` 擦除（`ownership_checker.ts:3325`）和 `mut` 闭包捕获（`ownership_checker.ts:3426`）调 `placeMutable`（`ownership_checker.ts:2721-2738`）；
   - `placeMutable` 只剥除 `field` / `index` / `unwrap` / `deref` 到根绑定并返回 `b.mutable`，且查不到绑定时竟返回 `true`（`ownership_checker.ts:2736`，fail-open 漏洞）。
2. **缺失复合值视图字段只读检查与 `PlaceCall` 后置路径检查**：
   - 沿路径经过复合值（结构体、元组、定长数组、可空值）的视图字段/视图元素时（`w.s[0] = 9`、`g(mut w.s)`、`arr[0][0] = 9`、`tup.0[0] = 9`），`checkAssign` 与 `placeMutable` 从不逐段检查前缀类型是否为视图；
   - `checkAssign` 的 `st.placeCall !== undefined` 早退分支（`ownership_checker.ts:1155-1164`）与 `borrow_cfg/build.ts:854-880` 在遇到第一个 `PlaceCall` 后不再记录后续字段/下标段，导致 `h.get_mut()?.s[0] = 9` 漏检。
3. **缺失顶层视图绑定的 `Origin` 可写根检查与 `own` 视图形参旁路防护**：
   - 对顶层视图绑定（如 `var l: []i64 = xs`）执行经视图写入（`l[0] = 9`、`l[0].f = 9`、`l[0].mut_m()`）或作 `mut` 交出（`g(mut l)`、`l.mut_m()`、`val d: mut dyn T = l`、`fn[mut l]`）时，未检查 `l.origin` 中每个根是否可写；
   - `own xs: []T` 形参的调用点按 `core/02 §2.1` 视图免 `own` 规则（`ownership_checker.ts:2775-2780`）走 `readArg()`，可接收任意只读视图实参，但 `paramBinding:544` 令 `xs.mutable = true`，形成另一条静默改写只读视图的旁路（须在 FC-9 封堵）。
4. **零平行状态表确认**：
   - `Binding.origin`（`ownership_checker.ts:178`）已通过 `checkBind`（`:1108-1118`）、`absorbAssign`（`:1417-1425`）、`applyCallAbsorb`（`:2525-2542`）、`phiMoved`（`:705-710` 分支合流并集）、`originOf`（`:1639-1811`）完整维护视图来源令牌集；
   - 复合值视图字段的只读属性直接复用现有 `Origin` 字符串令牌编码（尾部 `!ro` 标记，仅由 `tokInfo` 解析、由 `tokRootForm` 剥离，对冻结、逃逸与 `FlowImpl` 完全透明），**不新增任何平行状态表、旁注表或模块级可变状态**。

### 1.3 全流水线逐阶段核对（对照 `compiler_architecture_guide.md` §1）

| 流水线阶段 | 涉及模块 | 核对结论 | 是否需改动 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `fence_extractor.ts`、`lexer.ts`、`rd_parser.ts`、`feature_gate.ts`、`syntax_checker.ts` | 仅做语法、特性门禁与 `ensures` 形态检查；无 `E0106` 与位置可写判定 | 不改 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts` | 仅做去糖与 `DeclKey` 身份解析；无平行表，不涉及位置可写性 | 不改 |
| 3a. 类型良构与类型检查 | `verify/type_wellformed.ts`、`verify/decl_check/*.ts` | `decl_check/call_sig.ts:774` 仅判 `PlaceCall` 只读 guard `get()` 报 `E0106`；`decl_check/check.ts:2168` 仅判 `mut g: borrow T` 形参报 `E0106`；`AssignStmt`（`:1770-1895`）只判类型兼容与 `[]=` 存在性，不判绑定/视图来源可写性 | 不改（不改生成物、`builtins.gen.ts`、`registry.gen.ts`） |
| 3b. 借用 CFG 构造 | `verify/borrow_cfg/ir.ts`、`verify/borrow_cfg/build.ts` | `BcStmt` 的 `assign` 节点全仓唯一构造点在 `build.ts:882-894`（grep `kind: "assign"` 实测仅 `ir.ts:152` 定义与 `build.ts:883` 构造 1 处，无浅拷贝点）。在 `assign.placeCall` 上追加只读字段 `afterPath`（记录第一个 `PlaceCall` 之后的有序字段/下标段，不触碰 Core AST 与 `NON_CHILD_KEYS`） | 小改（1 处构造点补 `afterPath`） |
| 3b. 所有权与借用检查 | `verify/ownership_checker.ts` | 本单唯一主战场：将 5 处位置可写检查收敛到单一入口 `checkPlaceWritable` / `placeWriteError`，复用现有 `Binding` 与 `originOf`，不增模块级状态（E37 无新增）、不增旁注表 | **修改（核心）** |
| 3c. 边界证明与效果推导 | `verify/bounds_prover.ts`、`verify/effect_inferencer.ts` | 独立于位置可写判定，无平行表 | 不改 |
| 4. 参考后端与运行时 | `backend/js/gen.ts`、`backend/js/run.ts`、`runtime/jrt.ts` | 仅在检查器通过后执行代码生成与运行；不改后端即可使 `q3` 在检查阶段被拒 | 不改 |
| 5. 真值源与库 | `docs/design/specs/`、`library/builtin/*.jni`、`library/std/` | 本单不改规范卷、诊断码登记、内建蓝图与 `library/std` | 不改 |

---

## 2. 核定口径（已拍板）

1. **复合值中的视图字段一律只读（已拍板：P-07 §3.3.6 `S4` 选项 a，2026-11-22）**：
   - 复合值（结构体、元组、定长数组、可空值）中的视图字段/元素一律按 `core/02 §3.5` 第 276 行“视图路径默认只读”处理，不论视图来源是否可写，经视图字段写入元素（`w.s[0] = 9`、`w.s[0].f = 9`、`w.s[0].mut_m()`、`tup.0[0] = 9`、`arr[0][0] = 9`、`h.get_mut()?.s[0] = 9`）、将视图字段作 `mut` 交出（`g(mut w.s)`、`w.s.mut_m()`、`val d: mut dyn T = w.s`、`g(mut arr[0])`、`g(mut tup.0)`），以及把复合值视图字段取出转存到顶层 `var` 绑定后再写（`var l = w.s; l[0] = 9`，FC-7），一律报 `E0106_READONLY_PARAM_MUTATION`。
   - 修改复合值的非视图字段照常允许；对 `var`/`mut` 视图绑定整体重绑（`l = other_slice`，如 `E0711-N6`、`E0202-N10`、`E0202-N16`、`E0203-N6`）或对 `var`/`mut` 复合值的视图字段/数组元素槽本身整体覆写（`h.s = s`、`arr[0] = s`，见 `core/03 §3.3a` 第 177 行正例）改的是 16B 描述符槽而非写底层数据，照常允许（并按 `absorbAssign` 并入新源 `Origin`）。
2. **顶层视图绑定的可写条件（已拍板：用户决策 Q1 选 A，原文见 [`docs/orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q1.md`](../../orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q1.md) §4 与 §拍板记录，提交 `9205d4b3`）**：
   - 经顶层视图绑定（不经复合值视图字段）写入元素/元素字段/调元素 `mut self` 方法，或将顶层视图绑定作 `mut` 实参、`mut self` 接收者、`mut dyn` 擦除、`mut` 闭包捕获，合法当且仅当：
     1. 当前绑定自身可写（`var` 局部、`mut` 裸视图形参，或 `mut`/`own` 非视图拥有根经 `as_slice()` / 子切片派生）；
     2. 视图的 `Origin` 非空，且 `Origin` 中的**每一个**来源令牌均指向可写根（`var` 局部、`mut` 裸视图形参、`mut`/`own` 非视图形参、`var`/`mut`/`own` 写 guard `borrow(mut) T`、或 `new stack` 帧栈根 `local:<stack>@seq`），且不带复合视图字段只读标记 `!ro`；
     3. 只要任一根是只读形参、`val` 局部、借用模式绑定、只读 guard `borrow T`、`own` 视图形参（FC-9）、复合值视图字段（`!ro`）、或 `static`/`temp`/`env`/`ext`/`unknown` 等非可写令牌，一律报 `E0106_READONLY_PARAM_MUTATION`，消息点名该只读根并给出修复提示。
   - 依 Q1 = A：`var w = v.as_slice()`（`v` 为 `var Vec` / `var [N]T`）、`var l = xs` / `var sub = xs[1..3]` / `var m3 = id_slice(xs)`（`xs` 为 `mut []T`）、`g(mut m[1..3])`（`m` 为 `mut []T`）与 `var s = new stack [n]T { fill: 0 }` 均放行；`as_slice(self)` 与 `var m2 = m` 的同源可写/只读别名独占缺口不混入本单，另案作为观察项登记。

---

## 3. 结构设计卡

### 3.1 改什么 / 不改什么

- **改什么：**
  1. `compiler/src/verify/ownership_checker.ts`：
     - 建立唯一的位置可写判定入口 `placeWriteError(...)`（及薄报错包装 `checkPlaceWritable(...)`），把现有 5 处消费点（`checkAssign` 含 `placeCall` 分支、`checkArg`、`checkReceiver` 含 `@operator("[]=")` 路径、`checkExpr` 的 `mut dyn`、`checkExpr` 的 `mut` 捕获）全部收口到这一处，删除旧的 `placeMutable` 与 `checkAssign` 中的分散检查；
     - 在现有 `Origin` 令牌编码中支持只读视图字段后缀 `!ro`（`tokInfo` 解析 `ro: boolean`，`tokRootForm` 剥离 `!ro` 以保持冻结、`legalRet`、`FlowImpl`、`absorbDest` 完全透明）；在复合值构造（`struct` / `alloc` / `arrlit` / tuple `seq` / 枚举变体 `call` / 可空包装）与复合值视图投影（`field`、`index` on `[N]View`、复合宿主模式 `bind`）产出视图来源时附着 `!ro`；
     - 诊断消息使用 `E0106_READONLY_PARAM_MUTATION`，明确点名视图绑定名、只读来源根名及原因（只读形参 / `val` 绑定 / 只读 guard / `own` 视图形参 / 复合值视图字段 / 不可证来源），并更新 `FIX[E0106]` 兼顾“改形参为 `mut`，或先复制成拥有值（如 `Vec`）再写”。
  2. `compiler/src/verify/borrow_cfg/ir.ts` 与 `compiler/src/verify/borrow_cfg/build.ts`：
     - 给 `BcStmt.assign.placeCall` 增加 `afterPath: readonly ({ kind: "field"; name: string } | { kind: "index" })[]`（在唯一构造点 `build.ts:854-880` 填充），覆盖 `h.get_mut()?.s[0] = 9`。
  3. 语料与台账（`IMPLEMENTING` 阶段）：
     - 在 `compiler/tests/spec_corpus/E0106/` 新增正反例与运行级断言；
     - 在 `docs/ledger/compiler.md` 给 `D233` 状态列末尾追加 ` → **已修，待独立验收**`。
- **不改什么：**
  - 不改规范卷、不改诊断码登记（复用 `E0106`）、不改文法与内建蓝图（`library/builtin/*.jni`、`builtins.gen.ts`）；
  - 不改 `decl_check`、`bounds_prover`、`effect_inferencer`、`backend/js/`；
  - 不做 Arena 相关规则（随 `S2.3`）；不改 `tools/` 下的编排器与钩子脚本；
  - 不在本单修改 `borrowRoots(e, "mut")` 的同源别名独占模型。

### 3.2 单一位置可写判定逻辑（`placeWriteError`）

对任意写/可变借用位置 `(target, kind: "assign" | "mut_use")`：

1. **左值 `placeCall` 分支（`kind === "assign"` 且 `st.placeCall !== undefined`）**：
   - `h.get_mut()?` 覆盖的初始类型为 `autoDeref(tyOf(recv))`（内层 `T`，已在 `decl_check` 校验为 `borrow(mut)`）；
   - 逐段扫描 `placeCall.afterPath`（除末段重绑本身外）：遇到视图字段/视图元素（`pureViewTy(ty)` 或经非切片复合体进入视图后继续投影）或只读 guard `borrow T` 即返回 `E0106` 错误原因（FC-6）。
2. **常规根绑定与绑定自身可变性**：
   - 下钻取得根绑定 `b`（找不到路径或 `lookup(name) === null` → 按 FC-1 返回不可写）；
   - 若 `!b.mutable`（`val` 局部、默认只读形参、借用模式绑定）→ 报 `E0106`。
3. **路径逐段扫描（`st.path` 或 `BcExpr` 链自根向外）**：
   - 从 `ty = b.ty` 开始，穿透 `heap T` / `borrow(mut) T`（遇 `borrow T` 只读 guard 立即报 `E0106`，统一取代原先散落的 `guardAccess`）：
   - 对每一段投影（`field` / `index`）：
     - 若**已进入复合值内部**（`step > 0`，即 `b` 本身不是裸切片，经过字段/非切片下标/可空内层后拿到视图类型 `pureViewTy(ty)`）且：
       - `kind === "assign"` 且仍有后续段（即写入该视图字段的元素/子字段，如 `w.s[0] = 9`、`arr[0][0] = 9`、`tup.0[0] = 9`，而非覆写槽本身 `w.s = new_s`、`arr[0] = new_s`）；或
       - `kind === "mut_use"`（即使视图字段正是末端，如 `g(mut w.s)`、`w.s.mut_m()`、`val d: mut dyn T = w.s`、`g(mut arr[0])`、`g(mut tup.0)`）；
       - → 一律返回不可写（S4 选项 a，报 `E0106`）。
     - 若路径推进中某中间段类型 `ty === null` 或含 `unknown` / 无约束泛型形参而后续仍有投影段 → 按 FC-5 失败关闭，不静默放行。
4. **顶层视图绑定的 `Origin` 逐根校验**：
   - 触发条件（排除整绑定重绑 `l = other` 与覆写复合值字段槽 `w.s = other`）：
     - `kind === "assign"`：根类型 `peelNullable(b.ty)` 为裸视图（如 `[]T`）且存在投影（`st.path.length > 0` 或 `st.indexed` 或 `st.deref === true`）；
       - 注：若 `b.ty` 为可空视图 `([]T)?`（`b.ty.kind === "nullable"` 且内层为视图），即使经窄化，写入其元素亦属可空复合值内视图（S4(a)），报 `E0106`。
     - `kind === "mut_use"`：根类型（或路径终点）为顶层裸视图（如 `g(mut l)`、`l.mut_m()`、`val d: mut dyn T = l`、`fn[mut l]`、`g(mut l[0])`、`l[0].mut_m()`）。
   - 校验规则（`checkOriginWritable(b)`）：
     - 若 `b.origin.size === 0` → 报 `E0106`（FC-2）；
     - 逐个令牌 `t ∈ b.origin`，调 `inf = this.tokInfo(t)`：
       - `inf === null` → 报 `E0106`（FC-3）；
       - `inf.ro === true`（来自复合值视图字段/元素/可空内层）→ 报 `E0106`（FC-7）；
       - `inf.kind === "local"` 且 `inf.name === "<stack>"` → 合法（`new stack` 帧栈根，且 `b.mutable` 已验证为 `var`）；
       - `inf.kind === "local" | "place" | "in"`：
         - 在当前栈中查匹配根绑定 `src`（`local` 匹配 `name && seq`，`place`/`in` 匹配 `isParam && name`）；`src === null` → 报 `E0106`（FC-3）；
         - 若 `!src.mutable` → 报 `E0106`，点名 `${b.name} 的视图来源 ${src.name} 是只读${src.isParam ? "形参" : "绑定"}`；
         - 若 `src.ty`（或其 `inf.path` 前缀）经只读 guard `borrow T` → 报 `E0106`；
         - 若 `inf.kind === "in"`：
           - 若 `src.ty === null || src.ty.kind !== "slice"`（即 `src` 是复合值形参如 `mut w: W`，不是裸切片形参）→ 报 `E0106`（FC-7 兜底）；
           - 若 `src.mode === "own"`（即 `own xs: []T` 视图形参，调用点免 `own` 可传只读视图）→ 报 `E0106`（FC-9）；
       - 其余令牌（`static` / `temp` / `env` / `ext` / `unknown` / 未识别种类）→ 报 `E0106`（FC-4）。

### 3.3 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线 | 触发条件 | 失败关闭动作（不许静默放行） |
| :--- | :--- | :--- | :--- |
| **FC-1** | 未知根绑定禁写 | `placeWriteError` 中路径为空或 `this.lookup(name) === null`（修复现行 `placeMutable:2736` 返回 `true` 的漏洞） | 返回不可写，报 `E0106` |
| **FC-2** | 空 `Origin` 视图禁写 | 对顶层视图绑定写元素或 `mut` 交出时 `b.origin.size === 0` | 返回不可写，报 `E0106` |
| **FC-3** | 作用域外/无法解析的令牌根禁写 | `tokInfo(t)` 返回 `null`，或按 `name`/`seq` 查不到对应绑定 | 返回不可写，报 `E0106` |
| **FC-4** | 非可写令牌种类一律禁写 | 令牌为 `static`、`temp`、`env`、`ext`、`unknown` 或任意未列举种类 | 返回不可写，报 `E0106` |
| **FC-5** | 路径中间段类型缺失禁滑过 | 逐段扫描路径时某中间前缀类型 `ty === null` 且后续仍有投影段 | 直接报 `E0106`（原因“路径中间段类型推不出，无法确认是否经过只读视图，按保守只读拒绝”），**不记 `skip(..., "capability")`**（守住 E34 零 capability 跳过） |
| **FC-6** | `PlaceCall` 后置路径禁穿透视图字段 | `h.get_mut()?.s[0] = 9`（`st.placeCall !== undefined`） | 检查 `placeCall.afterPath`，穿过视图字段/元素或只读 guard 即报 `E0106` |
| **FC-7** | 视图字段转存禁洗白（S4(a) 闭合） | `fn g(mut w: W) { var l = w.s; l[0] = 9 }`、`var w = W { s: v.as_slice() }; var l = w.s; l[0] = 9`、`var l = get_s(mut w); l[0] = 9`、`arr[0]` / `tup.0` / `[]? T` 解包转存 | 复合值内视图令牌带 `!ro` 且非裸切片 `in:` 形参禁授写权限，转存后写元素或 `g(mut l)` 仍报 `E0106` |
| **FC-8** | 全部写/`mut` 消费点收敛单一入口 | `checkAssign`、`@operator("[]=")`、`checkArg`、`checkReceiver`、`mut dyn`、`mut` 捕获 | 全部经唯一入口 `checkPlaceWritable` / `placeWriteError`，删除分散的旧 `placeMutable` |
| **FC-9** | `own xs: []T` 视图形参禁越权写 | `fn sneak(own xs: []i64) { xs[0] = 9 }`（因 `core/02 §2.1` 调用点可传只读切片 `sneak(ro)`） | `in:` 来源的根若为 `own` 裸视图形参，禁止经视图写入或作 `mut` 交出（报 `E0106`）；`own v: Vec<T>` / `own a: [N]T` 拥有型形参经 `place:v` 照常可写 |

### 3.4 探针与语料规划（`IMPLEMENTING` 阶段执行）

- **反例（`compiler/tests/spec_corpus/E0106/`）**：
  1. `q2`（只读形参转存 `var l = xs; l[0] = 9`）与 `q3`（调用方传 `v.as_slice()`，检查器拒绝）；
  2. `q4`（结构体视图字段 `mut w: W; w.s[0] = 9`）、元组视图字段 `t.0[0] = 9`、定长数组视图元素 `arr[0][0] = 9`、可空视图内层写入、`h.get_mut()?.s[0] = 9`、视图字段转存洗白 `var l = w.s; l[0] = 9`（含 `var w = W { s: v.as_slice() }` 与 `mut w: W`）、`g(mut w.s)`；
  3. 只读来源经子切片 `var sub = xs[1..3]; sub[0] = 9`、函数返回 `var m3 = id_slice(xs); m3[0] = 9`、分支合流 `var l = if c { mut_xs } else { ro_xs }; l[0] = 9`、先可写后重绑只读 `var l = mut_xs; l = ro_xs; l[0] = 9`、复合赋值 `l[0] += 1`、元素 `mut self` 方法 `l[0].bump()`、只读 guard `var g: borrow Vec<i64> = h.get()?; var s = g.as_slice(); s[0] = 9`、`own xs: []i64` 写 `xs[0] = 9`（FC-9）；
  4. 作 `mut` 实参 `g(mut l)`、`mut self` 接收者、`val d: mut dyn Tm = l`、`fn[mut l]` 闭包捕获。
- **正例（断言运行值）**：
  1. `mut xs: []i64` 直接写、转存后写、子切片后写（断言调用方值更新）；
  2. `var v: Vec<i64>` / `var a: [3]i64` / `own v: Vec<i64>` 派生的 `var w = v.as_slice(); w[0] = 9`（断言值更新，Q1 = A）；
  3. `var scratch = new stack [n]i64 { fill: 0 }; scratch[0] = 42`（断言值）；
  4. 整绑定重绑 `var l = ro_xs; l = ro_xs2`、结构体视图字段重绑 `w.s = ro_xs`、修改结构体非视图字段 `w.n = 2`（断言值）。
- **五维探针**：本地、成员导入、模块限定、跨包同名、纯 `.jni` 蓝图（被调方声明只读形参，验证定义处拒绝写、跨模块导入结构体视图字段同样拒绝）。

---

## 4. 全仓影响面扫描与 `impact-predict`

### 4.1 实扫范围与结果（实测，基准 `af23f26e`，按 Q1 = A 口径）

对全仓全部 4,185 个受追踪 `.jn` / `.jni` 文件（与 `compiler/tools/impact_scan.ts` 同口径，排除 `docs/design/archive/`）进行扫描与基线核验：

- **`library/std/`（16 文件）、`benchmarks/seed_10/`（20 文件）、`benchmarks/stage*`（30 文件）**：0 处切片/视图写入 → **0 影响**。
- **`library/archive/`（129 文件）**：仅 3 个文件含可解析段（`fiber/parallel.jn`、`slice/sort.jn`、`slice/sort.jni`），其切片写入全部直接作用于 `mut xs: []i64` 形参，`sort.jni` 测试段未通过解析 → **0 影响**。
- **`compiler/tests/spec_corpus/`**：`E0106-P3.jn`、`E0106-N4.jn`（`var v: Vec<i64>; var s = v.as_slice(); val d: mut dyn Tm = s`）及重绑类 `E0202-N9/N10/N16`、`E0203-N6`、`E0711-N6`、`E0339-N120` 在 Q1 = A 下均不变 → **0 影响**。
- **`compiler/tests/runtime/exec_tests.ts`**：第 939–942 行走 `compile()` 不经所有权检查器 → **0 影响**。
- **`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/`（5 文件）**：`q2`、`q3`、`q4` 由 0 诊断变为报 `E0106`（`expected_new_reject`）；`q1`、`q5` 保持同位置报 `E0106`（`same`）。
- **`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/`（10 文件）**：`p15`、`p16`、`p17`（均含只读形参 `m: []Node` 暴露 D233）由 0 诊断变为报 `E0106`（`expected_new_reject`）；`p15b`、`p16b`、`p17b`（可写源 `mut m: []Node`）在 Q1 = A 下保持 0 诊断（`same`）；同目录其余 4 个探针 **`p11_whole_slice_mut.jn`（`E0202`）、`p12_local_get_mut_narrow.jn`（`E0106`）、`p13_diff_index_ok.jn`（`E0106`）、`p14_same_index_conflict.jn`（`E0106`）均预期为 `same`**（`p11` 的 `var xs = v.as_slice(); whole(mut xs, mut v[2])` 在 Q1 = A 下 `mut xs` 合法，仍按原冻结冲突报 `E0202`）。

### 4.2 影响面预测清单（已按 Q1 = A 定稿）

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 5. 编码实现与第 0 步补充核对落地（提交 `a7fbf270`）

### 5.1 做了什么与修法性质

| 改动文件 | 改动内容 | 修法性质 | 临时补丁登记 |
| :--- | :--- | :--- | :--- |
| `compiler/src/verify/ownership_checker.ts` | 建立唯一位置可写判定入口 `placeWriteError`（`:2866-2989`）/ `checkPlaceWritable`（`:2991-3002`）与 `checkOriginWritable`（`:2815-2859`），收口 5 处写/`mut` 消费点并删除旧 `placeMutable`；支持 `!ro` 复合值视图宿主只读标记（按静态类型附着，全令牌消费点统一经 `tokInfo`/`tokRootForm`/`stripRo` 剥离）；更新 `FIX[E0106]` | **根本解决** | 无（`patch_census` 0/0/0/0/0/0/0） |
| `compiler/src/verify/borrow_cfg/ir.ts`、`build.ts` | `BcStmt.assign.placeCall` 新增只读字段 `afterPath`（`ir.ts:166`，唯一构造点 `build.ts:851-895` 填充）支持 `h.get_mut()?.s[0] = v` 视图字段检查（FC-6） | **根本解决** | 无 |
| `compiler/tests/spec_corpus/E0106/`、`E0203/` | 新增 19 个语料单元：`E0106-N34`～`N46`、`E0106-N47/`（五维反例包）、`E0106-P8`～`P10`、`E0106-P11/`（五维正例运行断言包）、`E0203-N26`（`curImpl.dests` 剥离 `!ro` 回归护栏） | 语料补齐 | 无 |
| `compiler/tools/soundness_matrix.ts` | `E27` 视图逃逸矩阵 `mut_param` 去向当 `vt === "[]u8"` 时形参改为 `mut p: []u8`（`:216-220`）：原夹具用只读 `p: []u8` 初始化 `var d = p; setv(mut d, e)` 违反 D233，修改后使 `E27` 聚焦测试视图逃逸（`E0203`/`E0207`）而非被 `E0106` 误伤 | 测试夹具同步 | 无 |
| `compiler/tools/probe_conform.ts` | 沿 `D114`（提交 `51055e56`）先例，不改验收线维护的 `docs/tests/2026-11-05_r15_probes.cases`，在 `FILES`（`:48`）为 3 条受 D233 / S4(a) 影响的旧探针登记精确豁免（`got: "拒绝 E0106"`）：`NM1`（`bk(mut h.s)` 结构体视图字段作 `mut`）、`NM5`（`fn bk2(s: []i64) { var t = s; bk(mut t) }` 只读形参转存作 `mut`）、`NRb6`（`val s: []i64 = ...; var d: dyn Tq = s; g(mut d, s)` 只读 `val` 擦除作 `mut`）；待验收线更新原文件期望后撤除 | 回归期望豁免（沿 D114 先例） | 无 |
| `docs/ledger/compiler.md` | `D233` 状态列末尾只追加 ` → **已修，待独立验收**`（第 254 行） | 台账闭环 | 无 |

> **关键设计细节（实现期修正）：**
> 1. **可变裸视图判定 `isMutableViewTy`（`:2803-2807`）**：仅包含 `[]T`、`dyn`、`mutdyn`，排除不可变字节视图 `str`（`str` 无元素写语法，`mut d: str` 仅重绑 16B 描述符，保住 `E27` `str_lit/*/mut_param` 22 格）；在 `checkOriginWritable` 的 `in:` 分支允许 `mut d: dyn Tm` 与 `d: mut dyn Tm`（`src.mutable` 已先行拦住只读 `d: dyn Tm`，`src.mode === "own"` 拦住 `own d: dyn Tm`）。
> 2. **复合值 `ToDyn` 擦除（`erasedOrigin:362-372`、`originOf:1655`）**：当 `var r: Rc = Rc { s: a.as_slice(), n: 0 }` 擦除为 `dyn Tm` / `mut dyn Tm` 时，`dyn` 指向的是复合宿主 `r` 本身（可写性由 `PlaceRoot(r)` 决定），`r` 内部视图字段的 `Origin` 仅用于逃逸与冻结跟踪；剥离内层视图字段的 `!ro` 避免把 `d.inc()`（改非视图字段 `r.n`，见 `r14/K5`、`K24`、`r15/NM9`）误拒，同时 `Rc` 的 `impl` 内写 `self.s[0]` 仍由 S4(a) 拦截，直接擦除视图字段 `h.s`（`tyOf(h.s) = []i64`，非复合宿主）则保留 `!ro` 并继续拒绝。
> 3. **可空未窄化左值不叠报**：移除 `placeWriteError` 中重复的 `b.ty.kind === "nullable"` 分支（`E0345-N25` 只期望 `E0345`）；可空视图解包/模式绑定已由 `isCompositeViewHolder(([]T)?) === true` 附着 `!ro` 守住（`E0106-N42` 实测覆盖）。

### 5.2 失败关闭防线落点核对（FC-1～FC-9，`a7fbf270`）

| 编号 | 防线 | 精确落点（`文件:行号`） |
| :--- | :--- | :--- |
| **FC-1** | 未知根绑定禁写（`lookup === null` 失败关闭） | `ownership_checker.ts:2934-2936`（`placeWriteError`） |
| **FC-2** | 空 `Origin` 顶层视图禁写 | `ownership_checker.ts:2816-2818`（`checkOriginWritable`） |
| **FC-3** | 作用域外/不可解析令牌根禁写 | `ownership_checker.ts:2820-2823`、`2830-2832`（`checkOriginWritable`） |
| **FC-4** | 非可写令牌种类（`static`/`temp`/`env`/`ext`/`unknown` 等）禁写 | `ownership_checker.ts:2820-2823`、`2856`（`checkOriginWritable`） |
| **FC-5** | 路径中间段类型缺失禁滑过（直接报 `E0106`，不记 `capability` skip） | `ownership_checker.ts:2964-2967`、`2973-2976`（`placeWriteError`） |
| **FC-6** | `PlaceCall` 后置路径禁穿透视图字段 / 只读 guard | `borrow_cfg/ir.ts:166`、`build.ts:851-895`、`ownership_checker.ts:1179`、`2872-2889` |
| **FC-7** | 复合值视图字段转存禁洗白（按静态类型附 `!ro` + `in:` 兜底） | `ownership_checker.ts:560`、`1071-1072`、`1126-1127`、`1480-1481`、`1655-1658`、`1670`、`1706-1710`、`1742`、`1752`、`2824-2826`、`2847-2849` |
| **FC-8** | 全部写/`mut` 消费点收敛唯一入口 `checkPlaceWritable` | `checkAssign:1179,1246`、`checkArg:3076`、`checkReceiver:3423`（含 `@operator("[]=")` `:1195`）、`mut dyn:3581`、`mut` 捕获 `:3683` |
| **FC-9** | `own xs: []T` 裸视图形参禁越权写 | `ownership_checker.ts:2850-2852`（`checkOriginWritable`） |

### 5.3 第 0 步核对补充（5 项）逐条闭环

1. **补充 1（按目标/表达式静态类型附 `!ro`）**：
   - 落地处：`paramBinding:560`、`checkBind` 借用分支 `:1071-1072`、普通分支 `:1126-1127`、`absorbDest:1480-1481`、`originOf:1655-1658`（覆盖调用返回值 `mk(v.as_slice())` 与泛型实例化 `Pair<[]i64>`）及宿主/字段/数组下标分支 `:1670,1706-1710,1742,1752`。
   - 语料覆盖：`E0106-N42.jn`（`mk → get_s`、`put → get_s`、可空视图 `[]? i64` 解包）与 `E0106-N43.jn`（泛型 `Pair<T>` + `first<T>` 实例化为 `[]i64`，含具名绑定与内联构造）。
2. **补充 2（全部字符串令牌消费点逐行核对 + `flow_summary.ts` + 撤回变异）**：

| 原行号（`99e83545`） | 新行号（`a7fbf270`） | 所在函数 | 处理方式 |
| :--- | :--- | :--- | :--- |
| `1113` | `1129-1130` | `checkBind` | `origin.has("temp")` / `via.has("temp")` 改为经 `stripRo(t) === "temp"` 比对 |
| `1442` | `1450-1454` | `absorbDest` | `bad` 过滤与诊断输出统一经 `tokRootForm(t)` / `stripRo(t)` 剥离 `!ro` |
| `1449` | `1459-1461` | `absorbDest` | 写入 `curImpl.dests` 前先 `r = this.tokRootForm(t)` 再按 `r` 过滤并 `d.add(r)`，确保 `curImpl.dests` 不含 `!ro` |
| `1454` | `1465` | `absorbDest` | `org.has("temp")` 改为 `[...org].some((t) => this.stripRo(t) === "temp")` |
| `1462` | `1473` | `absorbDest` | `!t.startsWith("local:")` 改为经 `inf = this.tokInfo(t)` 判 `inf === null \|\| inf.kind !== "local"` |
| `1586` | `1598-1604` | `checkRetView` | 已走 `tokRootForm(t)`；`unknown` 检测与诊断展示同走 `stripRo(t)` |
| `1596` | `1608-1610` | `checkRetView` | 写入 `curImpl.ret` 前先 `r = this.tokRootForm(t)` 再过滤并 `curImpl.ret.add(r)`，确保 `curImpl.ret` 不含 `!ro` |
| `2434-2435` | `2495-2496` | `callApply.mapTok` | 仅接收字面量联合类型 `"in" \| "place" \| "env" \| "static"`（来自 `applyTok` / `FlowContract`），永不出现原始字符串令牌 |
| `2480-2484`、`2490-2494` | `2540-2551` | `callApply`（`impl.ret` 与 `impl.dests`） | 合并为统一 `applyTok(t, d)`，先 `inf = this.tokInfo(t)` 解析 `kind` 与无 `!ro` 的 `inf.name` 再映射实参 |
| `3474` | `3731` | `checkExpr`（`closure` `clLegal`） | 已走 `r = this.tokRootForm(t)` 剥离 `!ro` 再入 `clLegal` |
| `verify/flow_summary.ts` | `:33-65, 81-135` | `contractEdges` / `implWithinContract` / `buildSummaries` / `diffSummaries` | 只消费 `FlowImpl.ret` 与 `FlowImpl.dests`；因两处写入点（`:1459`、`:1608`）均经 `tokRootForm` 剥离 `!ro`，`flow_summary.ts` 永不见到 `!ro`，与契约边集及增量差分完全兼容 |

   - 护栏语料与撤回变异：新增 `compiler/tests/spec_corpus/E0203/E0203-N26.jn`（`copy_slot(mut dst: W, src: W) { dst.s = src.s }`）；导出副本 Cut 4 撤掉 `curImpl.dests` 与 `callApply` 的 `!ro` 剥离后，`E0203-N26.jn` 立即从报 `E0203` 变为 0 诊断（RED）。
3. **补充 3（FC-1 `lookup === null` 形态盘点 + 闭包捕获正例）**：
   - 形态盘点：进入 `checkClosureBody`（`:954-968`）时 `this.stack = this.cloneOf(savedStack)`，故闭包体内 `mut` / 默认借用捕获的外层绑定与外层 `self` 都在栈上并原样携带外层 `origin` 与 `mutable`；`own` / `copy` 捕获由 `capBinds`（`:3750-3771`）推入栈顶并复制 `b.origin`；闭包形参由 `paramBinds`（`:3773`）推入栈顶。真正会落入 `lookup(base) === null` 的只有三类：① 未解析标识符（`decl_check` 已报 `E0313`）；② 模块级 `const`（本就不可变）；③ 误写在左值/`mut` 位的类型/模块/函数名（本就不可写）。将 `lookup === null` 改为失败关闭不误拒任何合法写法。
   - 正例语料：`compiler/tests/spec_corpus/E0106/E0106-P10.jn` 覆盖 `var w = v.as_slice(); val f = fn[mut w]() { w[0] = 1 }` 与 `fn[w]() { w[0] = 2 }`，经 `jenny run` 实测断言调用方 `v[0]` 值更新通过。
4. **补充 4（FC-5 明确口径）**：
   - `placeWriteError`（`:2964-2967`、`:2973-2976`）在路径投影遇 `ty === null` 时**直接报 `E0106`（原因“类型推不出，无法确认是否经过只读视图，按保守只读拒绝”），不记 `skip(..., "capability")`**。无约束泛型 `T` 不支持字段/下标投影（若写投影在 `decl_check` 阶段已被类型检查拦下），不触发 FC-5；实测 `E34` 门禁 0 次 capability 跳过。
5. **补充 5（引用 Q1 原文与闭合 `p11`–`p14`）**：
   - 已在文首、§2 第 2 条标明 Q1 决策原文位置（[`T-20261122-d233-readonly-view-write_Q1.md`](../../orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q1.md) §4 与 §拍板记录，提交 `9205d4b3`）；已在 §4.1 补齐 `p11`–`p14` 均为 `same` 并经实测验证。

---

## 6. 提交、验证与交接

### 提交（分支 `orch/T-20261122-d233-readonly-view-write`，均未 `git push`）
- `0a1c6bbd`：`docs(tasks)` 第 0 步初稿与 Q1 请示；
- `9205d4b3`：用户决策 Q1 拍板（选 A）；
- `99e83545`：`docs(tasks)` 第 0 步设计卡定稿；
- `11306a0c`：`docs(handoff)` 验收线第 0 步核对补充（`PASS_WITH_NOTES`）；
- `a7fbf270`：`fix(compiler)` D233 实现、19 个新增语料与 `E27`/`E33` 夹具同步；
- 本轮收尾提交：`docs(tasks,handoff,ledger)` 写全任务日志实测数字、交接单完成情况汇总与台账 `D233` 状态追加。

### 实测验证
1. **G2 先红验证（改编译器前）**：14 个新增 `E0106-N34`～`N47` 反例在修改编译器前实测全部 0 诊断通过（RED）；实现后全部翻绿报 `E0106`；4 个正例 `E0106-P8`～`P11` `check` 与 `run` 断言全部通过。
2. **复核与 Arena 探针（`a7fbf270` 实测）**：
   - `q2`（`l 的来源 xs 是只读形参，经视图不能写入`）、`q3`（`w 的来源 xs 是只读形参，经视图不能写入`）、`q4`（`不能经复合值 w 中的视图字段写入`）、`p15`、`p16`、`p17`：**全部报 `E0106`**（由 0 诊断转为拒绝）；
   - `q1`（`E0106`）、`q5`（`E0106`）、`p11`（`E0202`）、`p12`（`E0106`）、`p13`（`E0106`）、`p14`（`E0106`）、`p15b`（0 诊断）、`p16b`（0 诊断）、`p17b`（0 诊断）：**全部 `same`**。
3. **G4 提交态门禁（`git archive a7fbf270` 导出副本实跑）**：
   - `npm run typecheck`：`tsc` **0 错误**；
   - `node tools/regress.ts`：**40 / 40 项全部通过**（总耗时 108.7s）：
     - `E16` 规范语料：共 1826 条，run **1771 / 1771** 通过（gap 51、known 4）；
     - `E23` 差分：接受且干净 389，**0 内存 / 0 类型健全性缺陷**；
     - `E24` 差分模糊：接受 150，**0 内存 / 0 类型健全性缺陷**；
     - `E27` 视图逃逸矩阵：1169 组合（接受 376），**异常 0**；
     - `E28` 类型矩阵：3229 组合（接受 1449，跳过 1），**异常 0**；
     - `E29` 规则矩阵：856 组合（接受 317），**异常 0**；
     - `E32` 转换网格 v2：3143 格（正向 2483/2483，负向 660/660）；
     - `E33` R15 探针：14 文件，计分 1145 条，**符合 1145（含豁免 16），不符 0**；
     - `E34` 能力缺口门禁：1910 单元，接受 540，**capability 跳过 0 次**；
     - `E36` `typeOf` 写入冲突：6411 单元，**冲突 0 个**；
     - `E37` 模块级状态登记守卫：14 / 14 一致；
   - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
4. **G4 模糊差分（`a7fbf270` 导出副本）**：
   - `node tools/fuzz.ts --n 3000 --seed 20261122 --show 0`：种子 `1722`，变异体 2350（跳过 650），参考执行累计 310,412 步，R5b 不可达变多 **0**，**健全性缺陷 0（内存）/ 0（类型）**。
5. **G4 补丁普查（`a7fbf270` vs `origin/develop` 导出副本）**：
   - `python3 docs/tests/patch_census.py`：S=0、F=0、T=0、R=0、W=0、K=0、G=0（全零）。
6. **G4 撤回变异（4 切口，独立导出副本）**：
   - Cut 1（撤掉 `placeWriteError` 中 `checkOriginWritable` 调用）：**10 / 10** 顶层只读源反例（`E0106-N34, N36, N37, N38, N39, N41, N42, N43, N44, N45`）全部转为 0 诊断（RED）；
   - Cut 2（撤掉 `placeWriteError` 中复合值视图字段路径检查）：**2 / 3**（`E0106-N35`、`q4_struct_slice_field_mut`）转为 0 诊断（`N40` 含 `mut dyn` 另由 `checkOriginWritable` 守住）；
   - Cut 3（停用 `markRo`）：**2 / 3**（`E0106-N42`、`E0106-N43`）转为 0 诊断（`N41` 含 `mut w: W` 另由 `in:` 兜底守住）；
   - Cut 4（撤掉 `absorbDest` 写入 `curImpl.dests` 与 `callApply` 的 `!ro` 剥离，第 0 步补充 2）：**1 / 1**（`E0203-N26.jn`）转为 0 诊断（RED），证实 `!ro` 剥离防 `E0203` 漏报护栏有效。

### 没做 / 交接
- 另案观察项（按 Q1 = A 边界不混入本单）：`as_slice(self)` 与 `var m2 = m` 派生的可写视图同源多视图别名独占缺口（`borrowRoots(e, "mut")` 不收集视图实参 `Origin` 根）；
- `docs/tests/2026-11-05_r15_probes.cases` 中的 `NM1` / `NM5` / `NRb6` 原探针文件未改（由验收线维护），已在 `compiler/tools/probe_conform.ts` 按 `D114` 先例登记精确豁免（`got: "拒绝 E0106"`），待验收线核对后改期望并撤除对应 3 条豁免；
- 本单未改规范卷、诊断码登记、文法、内建蓝图、`backend/js/` 与顶层 `tools/`，状态止于 **🔎 自检通过，待独立验收**。

---

## 7. 验收返工 1（提交 `bd899094`：修复 H10/H12/H14 同名遮蔽 + Q4 台账登记 `D234`/`D235`）

独立验收（[`2026-11-22_d233_readonly_view_write_acceptance.md`](../../tests/2026-11-22_d233_readonly_view_write_acceptance.md)，提交 `ede395f7`）在维度 4 留出探针 `H10` / `H14` / `H12` 测出 1 个健全性缺陷（闭包形参与外层形参同名时，`in:` / `place:` 令牌不带身份导致 `lookupParam(name)` 命中闭包形参），用户 Q4 拍板选 A（“记录台账即可”，提交 `5421fbec`）。本轮返工同时**彻底根治该健全性缺陷**并将验收报告 §6 其余两项观察项记入台账：

### 7.1 改动与修法性质

| 改动文件 | 改动内容 | 修法性质 |
| :--- | :--- | :--- |
| `compiler/src/verify/ownership_checker.ts` | ① `paramBinding`（`:560`）、`originOfCore(host)`（`:1670`）、`placeRoots`（`:1878`）产出的 `in:` / `place:` 令牌统一附着 `@seq`（与 `local:<name>@<seq>` 同形）；② `tokInfo`（`:1910-1953`）解析可选 `@seq`，`tokRootForm`（`:1956-1961`）剥离 `!ro`、`@seq` 与 `:path` 保持 `FlowImpl` 与诊断输出不变；③ 新增唯一按身份查找入口 `lookupTokenBinding`（`:2787-2790`），替换 `checkOriginWritable`、`paramOutlivesSource`、`noteStmtHook` / `stmtHookBlocks`、`frozenHit`、`exclusiveHit`、`tokenHitsBinding`、`tokKey`、`ownHitsMutReserve` 中按裸名匹配形参的 9 处消费点（删除无用 `lookupBySeq`） | **根本解决**（0 临时补丁，`patch_census` 增量 0/0/0/0/0/0/0） |
| `compiler/tests/spec_corpus/E0106/` | 新增 5 个单函数语料：`E0106-N48`（H10）、`E0106-N49`（H14）、`E0106-N50`（H11 改名对照）、`E0106-P12`（H12 正例断言调用方值）、`E0106-P13`（H13 改名对照断言调用方值） | 语料补齐 |
| `docs/ledger/compiler.md` | `D233` 状态列末尾追加返工 1 状态；新增开放条目 `D234`（H05 `[][]T` / `Vec<[]T>` 路径中段只读口径待确认）与 `D235`（H20 跨包同名模块 `FlowImpl` 摘要建键串号） | 台账闭环（只追加） |

### 7.2 返工 1 实测验证（提交 `bd899094` 导出副本）

1. **G2 先红验证（改 `ownership_checker.ts` 前）**：`E0106-N48`（H10）0 诊断、`E0106-N49`（H14）0 诊断、`E0106-P12`（H12）误报 `E0106`；修复后 `N48` / `N49` / `N50` 全部报 `E0106`，`P12` / `P13` `jenny run` 断言全部通过。
2. **验收留出探针全套复跑（`node docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/run_probes.mjs .`）**：`H01`～`H21` 全部命中预期——`H10` 报 `E0106`（`l 的来源 xs 是只读形参`）、`H14` 报 `E0106`（`s 的来源 v 是只读形参`）、`H12` 0 诊断且 `run` 断言 `v[0] == 9` 通过，与改名对照 `H11` / `H13` 结论完全一致。
3. **G4 提交态门禁（`git archive bd899094` 导出副本）**：
   - `npm run typecheck`：0 错误；
   - `node tools/regress.ts`：**40 / 40 项全部通过**（总耗时 105.6s；`E16` 1831 条 run **1776 / 1776** 通过；`E23` / `E24` 0 健全性缺陷；`E27` 1169 格 0 异常；`E28` 3229 格 0 异常；`E29` 856 格 0 异常；`E32` 3143 格全过；`E33` 1145 / 1145 含豁免 16；`E34` 1915 单元 0 capability 跳过；`E36` 6416 单元 0 冲突；`E37` 14 / 14 一致）；
   - `node tools/regress.ts --catalog`：**309 / 309 一致**。
4. **G4 模糊差分（`bd899094` 导出副本）**：`node tools/fuzz.ts --n 3000 --seed 20261122 --show 0`——种子 `1727`，变异体 2361（跳过 639），参考执行累计 591,487 步，R5b 不可达变多 **0**，**健全性缺陷 0（内存）/ 0（类型）**。
5. **G4 补丁普查与 Cut 5 撤回变异（`bd899094` 导出副本）**：
   - `patch_census.py`（`bd899094` vs `origin/develop`）：7 类增量全部为 **0 / 0 / 0 / 0 / 0 / 0 / 0**；
   - **Cut 5**（将 `lookupTokenBinding` 对 `in:` / `place:` 退回按裸名 `lookupParam(inf.name)`）：`E0106-N48.jn` 翻转为 0 诊断（RED）、`E0106-N49.jn` 翻转为 0 诊断（RED）、`E0106-P12.jn` 翻转为误拒（RED）——**3 / 3 全部变红**。
