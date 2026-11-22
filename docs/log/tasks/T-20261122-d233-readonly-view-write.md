# T-20261122-d233-readonly-view-write：修复只读视图经转存或结构体转手后可写（台账 `D233`）

- **Agent：** agy-code（第 0 步设计卡）
- **状态：** 🔎 第 0 步定稿（用户决策 Q1 已拍板选 A），待验收线核对
- **来源：** [交接单](../../handoff/T-20261122-d233-readonly-view-write.md) · [编译器台账 `D233`](../../ledger/compiler.md) · [复核探针 `q1`～`q5`](../../tests/2026-11-22_p07_d2_review_probes/results.txt) · [P-07 附录 D.2 / F 探针 `p11`～`p17b`](../../tests/2026-11-22_p07_d2_arena_probes/results.txt)
- **分支和起点：** `orch/T-20261122-d233-readonly-view-write`，基准 `HEAD` `af23f26e`（对照 `origin/develop` `36e1a33a`；Q1 拍板提交 `9205d4b3`）

---

## 1. 现状分析与全链路触点扫描

### 1.1 复现基线实测（`af23f26e`）

对复核探针与 P-07 附录 D.2 / F M1 探针逐一运行 `node compiler/src/jenny.ts check <文件>` 实测结果：

| 探针文件 | 核心写法 | 基线实测 | 原因定位 |
| :--- | :--- | :--- | :--- |
| `docs/tests/2026-11-22_p07_d2_review_probes/q1_ro_param_write.jn` | `fn h(xs: []i64) { xs[0] = 9 }` | 报 `E0106`（`不能给只读绑定 xs 赋值`） | `checkAssign`（`ownership_checker.ts:1228`）查 `!b.mutable` 命中只读形参 `xs` |
| `docs/tests/2026-11-22_p07_d2_review_probes/q5_ro_param_mut_arg.jn` | `fn f(xs: []i64) { return g(mut xs) }` | 报 `E0106`（`mut 实参必须是 var 或 mut 形参`） | `checkArg`（`ownership_checker.ts:2812`）调 `placeMutable(eff.expr)` 命中 `!b.mutable` |
| `docs/tests/2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn` | `fn h(xs: []i64) { var l: []i64 = xs; l[0] = 9 }` | **0 诊断通过** | `checkAssign:1228` 只看当前绑定 `l.mutable`（`var` 为 `true`），不检查视图绑定 `l.origin`（`{in:xs}`）中的根 `xs` 是否可写 |
| `docs/tests/2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn` | `k(v.as_slice())` 内 `var w = xs; w[0] = 9` | **0 诊断通过**（`run` 失败：调用方 `v[0]` 被改写为 9） | 同 `q2` |
| `docs/tests/2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn` | `struct W { s: []i64 }; fn g(mut w: W) { w.s[0] = 9 }` | **0 诊断通过** | `checkAssign:1228` 只看根绑定 `w.mutable`（`mut` 形参为 `true`），不检查左值路径经过了视图字段 `w.s`（`core/02 §3.5` 第 276 行“视图路径默认只读”） |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn` | `m: []Node` → `var m2 = m; m2[0] = ...; g(mut m2)` | **0 诊断通过** | `checkAssign:1228` 与 `placeMutable:2721-2738` 均只查 `m2.mutable` |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn` | `m: []Node` → `var sub = m[1..3]; g(mut sub)`（另含 `mut m` 的 `g(mut m[1..3])`） | **0 诊断通过** | `placeMutable:2721-2738` 沿 `index` 下钻只看 `sub.mutable` / `m.mutable`，不看 `sub.origin`（`{in:m}`） |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn` | `m: []Node` → `var m3 = id_slice(m); g(mut m3)` | **0 诊断通过** | `m3.origin` 已有 `{in:m}`（经 `FlowImpl(id_slice)` 传播），但 `placeMutable` 不检查 `m3.origin` |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p15b/p16b/p17b_*_writable.jn` | 同上三例，但外层形参为可写 `mut m: []Node` | **0 诊断通过** | 按 Q1 = A 拍板口径继续放行 |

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
2. **顶层视图绑定的可写条件（已拍板：用户决策 Q1 选 A，提交 `9205d4b3`）**：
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
| **FC-5** | 路径中间段类型缺失禁滑过 | 逐段扫描路径时某中间前缀类型 `ty === null` 且后续仍有投影段 | 不得静默放行，记录 `skip("E0106-path", "capability", ...)` 并按保守只读报 `E0106`（由 E34 守住零 capability skip） |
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
- **`docs/tests/2026-11-22_p07_d2_review_probes/`（5 文件）**：`q2`、`q3`、`q4` 由 0 诊断变为报 `E0106`（`expected_new_reject`）；`q1`、`q5` 保持同位置报 `E0106`（`same`）。
- **`docs/tests/2026-11-22_p07_d2_arena_probes/`（10 文件）**：`p15`、`p16`、`p17`（均含只读形参 `m: []Node` 暴露 D233）由 0 诊断变为报 `E0106`（`expected_new_reject`）；`p15b`、`p16b`、`p17b`（可写源 `mut m: []Node`）在 Q1 = A 下保持 0 诊断（`same`）。

### 4.2 影响面预测清单（已按 Q1 = A 定稿）

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn",
    "docs/tests/2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn",
    "docs/tests/2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn",
    "docs/tests/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn",
    "docs/tests/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn",
    "docs/tests/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 5. 提交、验证与交接

### 提交
- `0a1c6bbd`：`docs(tasks)` 第 0 步初稿与顶层视图可写性请示（触发 Q1）；
- `9205d4b3`：用户决策 Q1 拍板（选 A）；
- 本轮提交：`docs(tasks)` 按 Q1 = A 定稿第 0 步设计卡、FC-1～FC-9 防线清单与 `impact-predict` 清单（不改实现代码）。

### 验证
- 实测复现 `q1`～`q5`（5 文件）与 `p15`～`p17b`（6 文件）基线输出，与 `results.txt` 一致；
- 实扫全仓 4,185 个受追踪 `.jn` / `.jni` 文件并实测 `library/archive/` 可解析段，确认无遗漏影响面；
- 本阶段未改代码，未跑 `regress` / `typecheck`（`IMPLEMENTING` 阶段实跑）。

### 没做 / 交接
- 第 0 步设计卡已按 Q1 = A 与 S4(a) 定稿，交验收线核对后进入 `IMPLEMENTING` 编码阶段；
- 另案观察项（不混入本单）：`as_slice(self)` 与 `var m2 = m` 派生的可写视图同源多视图别名独占缺口（`borrowRoots(e, "mut")` 不收集视图实参 `Origin` 根）。
