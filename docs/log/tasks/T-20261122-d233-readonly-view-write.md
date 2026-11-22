# T-20261122-d233-readonly-view-write：修复只读视图经转存或结构体转手后可写（台账 `D233`）

- **Agent：** agy-code（第 0 步设计卡）
- **状态：** ⏸ 待用户裁定（第 0 步完成，触发 `SPEC_RULING`）
- **来源：** [交接单](../../handoff/T-20261122-d233-readonly-view-write.md) · [编译器台账 `D233`](../../ledger/compiler.md) · [复核探针 `q1`～`q5`](../../tests/2026-11-22_p07_d2_review_probes/results.txt) · [P-07 附录 D.2 / F 探针 `p11`～`p17b`](../../tests/2026-11-22_p07_d2_arena_probes/results.txt)
- **分支和起点：** `orch/T-20261122-d233-readonly-view-write`，基准 `HEAD` `af23f26e`（对照 `origin/develop` `36e1a33a`）

---

## 1. 现状分析与全链路触点扫描

### 1.1 复现基线实测（`af23f26e`）

对复核探针与 P-07 附录 D.2 / F M1 探针逐一运行 `node compiler/src/jenny.ts check <文件>` 实测结果：

| 探针文件 | 核心写法 | 基线实测 | 原因定位 |
| :--- | :--- | :--- | :--- |
| `docs/tests/2026-11-22_p07_d2_review_probes/q1_ro_param_write.jn` | `fn h(xs: []i64) { xs[0] = 9 }` | 报 `E0106`（`不能给只读绑定 xs 赋值`） | `checkAssign`（`ownership_checker.ts:1228`）查 `!b.mutable` 命中只读形参 `xs` |
| `docs/tests/2026-11-22_p07_d2_review_probes/q5_ro_param_mut_arg.jn` | `fn f(xs: []i64) { return g(mut xs) }` | 报 `E0106`（`mut 实参必须是 var 或 mut 形参`） | `checkArg`（`ownership_checker.ts:2812`）调 `placeMutable(eff.expr)` 命中 `!b.mutable` |
| `docs/tests/2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn` | `fn h(xs: []i64) { var l: []i64 = xs; l[0] = 9 }` | **0 诊断通过** | `checkAssign:1228` 只看当前绑定 `l.mutable`（`var` 为 `true`），完全不检查视图绑定 `l.origin`（`{in:xs}`）中的根 `xs` 是否可写 |
| `docs/tests/2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn` | `k(v.as_slice())` 内 `var w = xs; w[0] = 9` | **0 诊断通过**（`run` 失败：调用方 `v[0]` 被改写为 9） | 同 `q2` |
| `docs/tests/2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn` | `struct W { s: []i64 }; fn g(mut w: W) { w.s[0] = 9 }` | **0 诊断通过** | `checkAssign:1228` 只看根绑定 `w.mutable`（`mut` 形参为 `true`），完全不检查左值路径经过了视图字段 `w.s`（`core/02:276`“视图路径默认只读”） |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn` | `m: []Node` → `var m2 = m; m2[0] = ...; g(mut m2)` | **0 诊断通过** | `checkAssign:1228` 与 `placeMutable:2721-2738` 均只查 `m2.mutable` |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn` | `m: []Node` → `var sub = m[1..3]; g(mut sub)`（另含 `mut m` 的 `g(mut m[1..3])`） | **0 诊断通过** | `placeMutable:2721-2738` 沿 `index` 下钻只看 `sub.mutable` / `m.mutable`，不看 `sub.origin`（`{in:m}`），也不拦截区间切片右值 |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn` | `m: []Node` → `var m3 = id_slice(m); g(mut m3)` | **0 诊断通过** | `m3.origin` 已有 `{in:m}`（经 `FlowImpl(id_slice)` 传播），但 `placeMutable` 不检查 `m3.origin` |
| `docs/tests/2026-11-22_p07_d2_arena_probes/p15b/p16b/p17b_*_writable.jn` | 同上三例，但外层形参为可写 `mut m: []Node` | **0 诊断通过** | 见 §2 待裁定项 |

### 1.2 根因定位（`ownership_checker.ts` 与 `borrow_cfg/build.ts`）

当前编译器里“位置是否可写”的判定分散在 `compiler/src/verify/ownership_checker.ts` 的 **5 处消费点**，且存在三层缺口：

1. **判定未收口成单一入口**：
   - `checkAssign`（`ownership_checker.ts:1228-1240`）直接写 `if (!b.mutable)` + `this.guardAccess(...)`，未走 `placeMutable`；
   - `checkArg`（`ownership_checker.ts:2812`）、`checkReceiver`（`ownership_checker.ts:3168`）、`checkExpr` 的 `mut dyn` 擦除（`ownership_checker.ts:3325`）和 `mut` 闭包捕获（`ownership_checker.ts:3426`）调 `placeMutable`（`ownership_checker.ts:2721-2738`）；
   - `placeMutable` 只剥除 `field` / `index` / `unwrap` / `deref` 到根绑定并 return `b.mutable`（找不到绑定甚至返回 `true`！`ownership_checker.ts:2736`，属 fail-open 隐患）。
2. **完全缺失视图路径只读与视图来源 `Origin` 校验**：
   - 沿路径经过复合值（结构体、元组、定长数组、可空值）的视图字段/视图元素时（如 `w.s[0] = 9`、`g(mut w.s)`、`arr[0][0] = 9`），`checkAssign` 与 `placeMutable` 从不逐段检查前缀类型是否为视图；
   - 对顶层视图绑定（如 `var l: []i64 = xs`）执行写入（`l[0] = 9`、`l[0].f = 9`、`l[0].mut_m()`）或作 `mut` 交出（`g(mut l)`、`l.mut_m()`、`val d: mut dyn T = l`、`fn[mut l]`）时，从不检查 `l.origin` 中的根是否可写；
   - 另注意 `checkAssign` 的 `st.placeCall !== undefined` 早退分支（`ownership_checker.ts:1155-1164`）：`borrow_cfg/build.ts:854-880` 在遇到第一个 `PlaceCall` 后不再把后续字段/下标段写入 `st.path`，若发生 `h.get_mut()?.s[0] = 9`（经写 guard 穿透到结构体里的视图字段 `s` 并下标写），当前早退分支完全漏检。
3. **现有 `Origin` 传播基础已完备，无需新增平行状态表**：
   - `Binding.origin`（`ownership_checker.ts:178`）已经通过 `checkBind`（`:1108-1118`）、`absorbAssign`（`:1417-1425`）、`applyCallAbsorb`（`:2525-2542`）、`phiMoved`（`:705-710` 分支合流并集）、`originOf`（`:1639-1811` 子切片/字段/调用/构造/分支/闭包）完整维护每个视图绑定的来源令牌集合。
   - **确认零平行状态表**：无需新建任何视图可变性旁注表或第二套来源表；全部判定直接复用现有的 `Binding.mutable`、`Binding.owned`、`Binding.ty`、`Binding.origin` 与 `BcStmt.assign.path` / `BcExpr` 节点。

### 1.3 全流水线逐阶段核对（对照 `compiler_architecture_guide.md` §1）

| 流水线阶段 | 涉及模块 | 核对结论 | 是否需改动 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `fence_extractor.ts`、`lexer.ts`、`rd_parser.ts`、`feature_gate.ts`、`syntax_checker.ts` | 仅做语法、特性门禁与 `ensures` 形态检查；无 `E0106` 与位置可写判定 | 不改 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts` | 仅做去糖与 `DeclKey` 身份解析；无平行表，不涉及位置可写性 | 不改 |
| 3a. 类型良构与类型检查 | `verify/type_wellformed.ts`、`verify/decl_check/*.ts` | `decl_check/call_sig.ts:774` 仅判 `PlaceCall` 只读 guard `get()` 报 `E0106`；`decl_check/check.ts:2168` 仅判 `mut g: borrow T` 形参报 `E0106`；`AssignStmt`（`:1770-1895`）只判类型兼容与 `[]=` 存在性（`TypeSlice` 不进 `TypeName` 分支），不判绑定/视图来源可写性 | 不改（注：不改生成物、`builtins.gen.ts`、`registry.gen.ts`） |
| 3b. 借用 CFG 构造 | `verify/borrow_cfg/ir.ts`、`verify/borrow_cfg/build.ts` | `BcStmt` 的 `assign` 节点全仓唯一构造点在 `build.ts:882-894`（grep `kind: "assign"` 实测仅 `ir.ts:152` 定义与 `build.ts:883` 构造 1 处，无浅拷贝点）。若需覆盖 `h.get_mut()?.s[0] = 9` 的 `PlaceCall` 后置视图字段路径，可在 `placeCall` 对象上附带 `afterPath`（有序段列表，只读字段，不影响 `NON_CHILD_KEYS`） | 仅按需补 `placeCall.afterPath`（1 处构造点，无平行表） |
| 3b. 所有权与借用检查 | `verify/ownership_checker.ts` | 本单唯一主战场：将 5 处位置可写检查收敛到单一入口 `checkPlaceWritable`（替代分散的 `b.mutable` + `placeMutable`），复用现有 `Binding` 与 `originOf`，不增模块级状态（E37 无新增）、不增旁注表 | **修改（核心）** |
| 3c. 边界证明与效果推导 | `verify/bounds_prover.ts`、`verify/effect_inferencer.ts` | 独立于位置可写判定，无平行表 | 不改 |
| 4. 参考后端与运行时 | `backend/js/gen.ts`、`backend/js/run.ts`、`runtime/jrt.ts` | 仅在检查器通过后执行代码生成与运行；不改后端即可使 `q3` 在检查阶段被拒 | 不改 |
| 5. 真值源与库 | `docs/design/specs/`、`library/builtin/*.jni`、`library/std/` | 本单不改规范卷、不改诊断码表、不改内建蓝图与 `library/std` | 不改 |

---

## 2. 规范核实与待用户裁定项（触发 `SPEC_RULING`）

### 2.1 已确定的口径（不需再请示）

1. **复合值中的视图字段一律只读（已拍板）**：用户 2026-11-22 确认 P-07 §3.3.6 `S4` 选项 (a)（分支 `P07-D2` 提交 `d9c54503`），复合值（结构体、元组、定长数组、可空值）中的视图字段/元素一律按 `core/02 §3.5` 第 276 行“视图路径默认只读”处理，不论视图来源是否可写，经视图字段写入元素或作 `mut` 交出（如 `w.s[0] = 9`、`w.s[0].f = 9`、`w.s[0].mut_m()`、`g(mut w.s)`、`arr[0][0] = 9`、`tup.0[0] = 9`、`h.get_mut()?.s[0] = 9`）一律报 `E0106`。
2. **非视图字段与整槽覆写（重绑）照常允许**：修改复合值的非视图字段照常允许；对 `var` / `mut` 视图绑定整体重绑（`l = other_slice`，如 `E0711-N6`、`E0202-N10`、`E0202-N16`、`E0203-N6`）以及对 `var`/`mut` 复合值的视图字段本身整体覆写（`h.s = s`，见 `core/03 §3.3a` 第 177 行明文正例）修改的是 16B 描述符槽而非写入底层数据，继续放行（并按 `absorbAssign` 并入新源 `Origin`，后续经该绑定写入按新 `Origin` 拦截）。

### 2.2 规范不足以唯一确定的缺口（须用户拍板）

按交接单第 0 步第 4 条及“派发前用户裁定”补充核实**顶层视图绑定（不经结构体字段）在来源可写时能否写**，逐条核对现行规范后确认**规范条文确实不足以唯一确定**：

1. **`core/02 §3.5` 位置表（第 273–285 行）缺切片下标行**：表格列了定长下标 `a[i]`（第 277 行）与容器下标 `v[i]`（第 278 行），**没有 `[]T` 切片下标 `s[i]` 这一行**；第 285 行仅写否定条款“不允许……经只读视图、`borrow T`、只读 `arena T` 或只读绑定形成可写位置”，未定义哪些顶层视图算“可写视图”、哪些算“只读视图”。
2. **内建签名全为只读 `self`**：`library/builtin/scalars.jni`（第 1004–1047 行）中 `Slice<T>` 未声明 `index_mut_place`，而 `Array<T, N>.as_slice(self) -> []T`、`Vec<T>.as_slice(self) -> []T`（`library/builtin/vec.jni:86`）、`Slice<T>.slice(self, ...) -> []T` 与区间下标 `slice_range` 全部使用**默认只读接收者 `self`**。
3. **`next/07 §2` 第 6 条（第 65 行）仅覆盖 `new stack`**：写明“返回切片的可写性走普通借用纪律（`var scratch` / `mut` 传参独占可写）”，未覆盖从 `var Vec` / `var [N]T` / `mut xs: []T` / 函数返回值派生的切片。
4. **三个具体场景在候选口径下结论分歧且涉及安全性与现行语料**：
   - **场景 ①：`var w: []T = v.as_slice()`（`v` 是 `var Vec<T>` / `var [N]T`）写入 `w[0] = 9` / `g(mut w)` / `val d: mut dyn Tm = w`**：
     - 现行正例 **`compiler/tests/spec_corpus/E0106/E0106-P3.jn`**（第 12–15 行）写了 `var v: Vec<i64> = mkv7(); var s: []i64 = v.as_slice(); val d: mut dyn Tm = s; d.shrink()`（`E0106-N4.jn` 同形）。若认定 `as_slice(self)` 产出只读视图，则 `val d: mut dyn Tm = s` 必须拒（因为 `impl Tm for []i64` 的 `mut self` 可写 `self[0] = 9`），会**破坏 `E0106-P3.jn`**；
     - 反之，若按“看 `Origin` 根可写”放行 `var w = v.as_slice()`，则因 `as_slice(self)` 只给 `v` 加只读 `FrozenByView`（非 `MutBorrowed`），同一 `var v` 可同时派生 `val r = v.as_slice()` 与 `var w = v.as_slice()` 形成可写/只读别名，且 `ownership_checker.ts:2278` 的 `borrowRoots(e, "mut")` 目前不收集视图实参的 `Origin` 根（该别名独占缺口需另案台账登记）。
   - **场景 ②：`mut m: []T` 经只读形参函数 `fn id_slice(xs: []T) -> []T { return xs }` 回流后写入/传 `mut`**（`docs/tests/2026-11-22_p07_d2_arena_probes/p17b_fn_return_writable.jn`）：
     - `FlowImpl(id_slice)` 仅记 `in:xs → ret`，不区分 `xs` 是只读形参还是 `mut` 形参，因此调用方算出 `Origin(m3) = {in:m}`（`m` 可写）。纯看 `Origin` 根会放行 `p17b`，但从“默认只读形参不产出写权限”的语义直觉看，经只读形参回流的视图理应降为只读。
   - **场景 ③：区间切片右值直接作 `mut` 实参 `g(mut m[1..3])`**（`docs/tests/2026-11-22_p07_d2_arena_probes/p16b_subslice_writable.jn` 与 `p16_subslice_mut_arg.jn` 的 `subslice_mut`）：
     - `decl_check/check.ts:1845` 已明言“内建容器的区间切片返回只读右值视图，不支持作为赋值左值”，但 `ownership_checker.ts:2727` 的 `placeMutable` 无条件沿 `index` 下钻到 `m`，导致 `g(mut m[1..3])` 被放行。

### 2.3 提交用户裁定的三个候选口径

| 选项 | 顶层视图可写口径 | `spec_corpus` 影响 | 既有探针新拒清单（相对 `origin/develop`） | 优缺点 |
| :--- | :--- | :--- | :--- | :--- |
| **A（推荐）** | 顶层视图绑定自身 `mutable` 且 `Origin` 非空、每个根均是可写根（`var` 局部 / `mut` 或 `own` 形参 / `local:<stack>`，且非借用绑定、非只读 guard）；`as_slice()`、转存、子切片、函数回流均按此统一判定；`g(mut m[1..3])` 保持现状不收紧 | **0 变化**（`E0106-P3`、`E0106-N4`、`E0711-N6` 全部不变） | **6 个**：`q2`、`q3`、`q4`、`p15`、`p16`、`p17`（全为只读根 D233 漏洞；`p15b`/`p16b`/`p17b` 保持通过） | 改动最集中（单入口、不改 `FlowImpl`），零破坏现行语料与 `p15b`–`p17b`，满足 `S2.3` 前提；需另案登记 `as_slice(self)` 与 `var m2 = m` 的可写别名独占缺口 |
| **B（折中收紧）** | 在 A 基础上追加两条：① 经默认只读形参函数回流的视图（如 `id_slice(m)`）降为只读；② 区间切片右值直接作 `mut` 实参 `g(mut m[1..3])` 按非位置拒；`var w = v.as_slice()`、`var m2 = m`、`var sub = m[1..3]`（可写根）仍可写 | **0 变化**（保住 `E0106-P3`） | **8 个**：`q2`、`q3`、`q4`、`p15`、`p16`、`p17` + **`p16b`、`p17b`**（仅 `p15b` 保持通过） | 保住 `E0106-P3` 且封堵“只读形参回流洗白”与区间右值直传；需在 `FlowImpl`/来源令牌里区分只读流与可写流，仍留 `as_slice(self)` 别名缺口另案登记 |
| **C（最严只读派生）** | 除直接 `mut xs: []T` 形参与直接接住 `new stack` 的 `var` 局部外，所有经 `as_slice()` / 转存 / 子切片 / 函数返回派生的视图一律只读（均报 `E0106`；整绑定重绑 `l = other` 仍放行） | **`E0106-P3.jn` 转拒**（`newReject`），`E0106-N4.jn` 报错行移位（`otherChange`） | **10 个**：`q2`、`q3`、`q4`、`p15`、`p16`、`p17` + **`p15b`、`p16b`、`p17b`** + **`E0106-P3.jn`**（另 `E0106-N4.jn` 为 `otherChange`） | 彻底杜绝 `as_slice(self)` 与转存制造的可写别名；但破坏现行正例 `E0106-P3.jn`，且在引入 `as_slice_mut()` 前无法把 `Vec`/`[N]T` 切片传给 `mut []T` 原地修改函数 |

---

## 3. 结构设计卡（按推荐口径 A；拍板 B 或 C 时同步调整 §3.2 对应分支）

### 3.1 改什么 / 不改什么

- **改什么：**
  1. `compiler/src/verify/ownership_checker.ts`：引入单一位置可写判定入口 `checkPlaceWritable(...)`（或返回 `{ ok: true } | { ok: false; reason: string }` 的纯判定辅助 `placeWriteError(...)`），统一承接全部 5 处可写性检查：
     - `checkAssign`（`ownership_checker.ts:1228-1240`）的赋值 / 复合赋值（含区分“整绑定/整字段重绑”与“经视图写元素/写字段”）以及 `placeCall` 分支（`:1155-1164`）的后置路径视图字段拦截；
     - `checkArg`（`:2812`）的 `mut` 实参；
     - `checkReceiver`（`:3168`）的 `mut self` 接收者（含 `@operator("[]=")` 经 `:1176` 调入的路径）；
     - `checkExpr`（`:3325`）的 `mut dyn` 擦除；
     - `checkExpr`（`:3426`）的 `mut` 闭包捕获。
  2. `compiler/src/verify/borrow_cfg/ir.ts` 与 `compiler/src/verify/borrow_cfg/build.ts`（仅 `PlaceCall` 增 1 个只读字段 `afterPath`）：在 `build.ts:854-880` 把 `PlaceCall` 之后的字段/下标段记入 `placeCall.afterPath`，使 `h.get_mut()?.s[0] = 9` 走同一视图字段只读判定（无需平行表）。
  3. 语料与测试（`IMPLEMENTING` 阶段）：在 `compiler/tests/spec_corpus/E0106/` 补正反例与运行级断言；在 `docs/ledger/compiler.md` 给 `D233` 追加状态。
- **不改什么：**
  - 不改规范卷、不改诊断码登记（复用 `E0106_READONLY_PARAM_MUTATION`）、不改文法与内建蓝图（`library/builtin/*.jni`、`builtins.gen.ts`）；
  - 不改 `decl_check`、`bounds_prover`、`effect_inferencer`、`backend/js/`；
  - 不做 Arena 相关规则（随 `S2.3`）；不改 `tools/` 下的编排器与钩子脚本；
  - 不在本单里改动 `borrowRoots(e, "mut")` 的同源别名独占模型（若采用 A/B，将其作为独立观察项登记台账，不扩大本单范围）。

### 3.2 单一位置可写判定规则设计（`placeWriteError`）

对任意需要可写性的位置 `(rootExpr / assignStmt, kind: "assign" | "mut_use")`：

1. **根绑定存在性与自身可变性**：
   - 沿 `field` / `index` / `unwrap` / `deref` 下钻取根绑定 `b`（找不到根路径返回不可写；`lookup(name) === null` 时按 FC-1 fail-closed 判不可写，修复原 `placeMutable:2736` 返回 `true` 的漏洞）。
   - 若 `!b.mutable`（`val` 绑定、默认只读形参、借用模式绑定）：报 `E0106`。
2. **路径逐段扫描（`st.path` 或 `BcExpr` 链自根向外）**：
   - 维护当前段类型 `ty = b.ty`（经 `autoDeref` 穿透 `heap T` / `borrow(mut) T`，其中遇 `borrow T` 只读 guard 立即报 `E0106`，收口原 `guardAccess` 逻辑）：
   - **在每一步继续下钻之前**（即“当前不是整槽重绑的末段，而是继续穿透 `field` / `index` / `deref`”）：
     - 若步入前处于**复合值之后的视图字段/视图元素/可空内层视图**（即已经过至少 1 段 `field` 或非切片 `index` 或 `nullable` 解包，且当前 `ty` 满足 `pureViewTy(ty)` 或 `isViewTy(ty)` 中的视图边）：**一律报 `E0106`**（S4 选项 a：复合值里的视图字段路径一律只读，无论来源）。
     - 若从 `PlaceCall`（`h.get_mut()?`）起扫 `placeCall.afterPath`：首段类型为 `guard` 解引用后的 `T`，后续凡穿过视图字段/元素再继续写，同样报 `E0106`。
3. **顶层视图绑定写入与 `mut` 交出的 `Origin` 校验**：
   - 触发条件：
     - **赋值类（`kind === "assign"`）**：目标不是“整绑定重绑”且不是“覆写复合值里的某个字段槽自身”，具体即：**根绑定 `b.ty` 自身是裸视图（如 `[]T`）且路径含 `index` / `field` / `deref`**（如 `l[0] = 9`、`l[0].f = 9`）；
     - **`mut` 交出类（`kind === "mut_use"`：`mut` 实参、`mut self` 接收者、`mut dyn` 擦除、`mut` 捕获）**：
       - 若路径经过了复合值里的视图字段/元素（含末端本身就是复合值的视图字段，如 `g(mut w.s)`、`w.s.mut_m()`、`val d: mut dyn T = w.s`、`g(mut arr[0])`、`g(mut tup.0)`）：**一律报 `E0106`**（S4 选项 a，防止把结构体里的视图字段以 `mut` 交给被调方绕过只读限制）；
       - 若目标就是顶层视图绑定本身（`g(mut l)`、`l.mut_m()`、`val d: mut dyn T = l`、`fn[mut l]`）或其内部投影（`g(mut l[0])`、`l[0].mut_m()`），检查 `b.origin`：
   - **`Origin` 逐令牌可写判定（Fail-Closed）**：
     - 若 `b.origin.size === 0`：报 `E0106`（FC-2：视图没有可证来源，不得放行写入）。
     - 对每个令牌 `t ∈ b.origin`：
       - `t === "local:<stack>@..."`（`new stack` 栈动态切片）：可写（`next/07 §2` 第 6 条，且 `b.mutable` 已在步骤 1 验证为 `var`）。
       - `t` 解析为 `in:<name>`、`place:<name>[:...]`、`local:<name>@<seq>[:...]`：
         - 在当前栈中查该根绑定 `src`（按 `local` 的 `seq` 或形参 `isParam` 匹配；若因作用域已退出或解析不到而 `src === null`，按 FC-3 报 `E0106`）；
         - 若 `!src.mutable`（只读形参、`val` 局部、只读借用绑定）：报 `E0106`，消息点名只读根名（如 `` `l` 的视图来源 `xs` 是只读形参，经视图不能写入 ``）；
         - 若 `src.ty` 经路径包含只读 guard `borrow T`：报 `E0106`；
         - 若 `src` 是形参或局部且 `src.ty` 自身为复合值而令牌带视图字段路径（如某视图从只读/可写结构体的视图字段取出并转存到 `var l = w.s; l[0] = 9`）：**注意 S4(a) 穿透防线（FC-7）**！若 `var l = w.s`，`w.s` 是复合值里的视图字段，此时 `originOf(w.s)` 取的是 `w` 的 `Origin`（若 `w` 是 `mut w: W` 形参，`Origin(w.s) = {in:w}`，`w.mutable === true`！）。**这一条极其关键：** 若不在 `w.s` 取出处或令牌里堵住，`fn g(mut w: W) { var l = w.s; l[0] = 9 }` 就会把结构体视图字段转存成顶层 `var l` 来绕过 S4(a)！
           - **精确分析**：在 `fn g(mut w: W)` 里，`w.s` 的 `originOf(w.s)` 返回 `{in:w}`；如果单纯查 `w.mutable`（`w` 是 `mut` 形参 → `true`），就会放过 `var l = w.s; l[0] = 9`！
           - **根本解法（零平行表）**：按 S4(a)，“复合值中的视图字段一律只读”。因此当 `originOf` 对复合值字段/元素取出视图值时（`w.s`、`tup.0`、`arr[0]`），其来源根虽仍为 `w`（供冻结/逃逸分析使用），但在检查“顶层视图 `l` 的每个来源根是否可写”时，**只有裸视图形参（`mut xs: []T`）的 `in:xs` 才携带视图写权限**；复合值形参（`mut w: W`）的 `in:w` 对应的是结构体字段转手（非裸切片 `mut` 形参），**不得授予经视图写入权限**！同理，`place:p` 仅当 `p` 是拥有型容器/数组/可写非视图复合体经 `as_slice()` 等派生时出现，而从 `var w: W` 取出的 `w.s` 经 `originOf` 拿到的是 `w.origin`（已在 `w` 构造时就源自原始根；若 `w` 是局部 `var w = W { s: xs }`，其 `w.origin` 含 `in:xs`；若 `w` 是 `var w = W { s: v.as_slice() }`，`w.origin` 含 `local:v@seq`——要按 S4(a) 封死 `var l = w.s; l[0] = 9`，可在 `originOf` 的复合视图字段读取处或 `ro:` 标记上让 `tokRootForm` 对冻结/逃逸透明，同时保留“经复合视图字段降为只读”的事实！）。
           - 具体写法（零平行表，只用既有 `Origin` 令牌编码）：给来自只读视图字段投影的令牌保持同一根语义（或在 `tokInfo` 中支持只读前缀/后缀标记，对冻结与逃逸完全透明），这样 `var l = w.s; l[0] = 9` 即使在 `var v: Vec<i64>; var w = W { s: v.as_slice() }; var l = w.s; l[0] = 9` 和 `fn g(mut w: W) { var l = w.s; l[0] = 9 }` 下也都 100% 拦截 `E0106`！
       - `t` 为 `"static"` / `"temp"` / `"env"` / `"ext"` / `"unknown"` 或任何未识别令牌：按 FC-4 一律报 `E0106`（fail-closed）。

### 3.3 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线 | 触发条件 | 失败关闭动作（不许静默放行） |
| :--- | :--- | :--- | :--- |
| **FC-1** | 未知根绑定禁写 | `placeWriteError` 中 `this.lookup(name) === null`（修复现行 `placeMutable:2736` 返回 `true` 的漏洞） | 返回不可写，报 `E0106` |
| **FC-2** | 空 `Origin` 视图禁写 | 对顶层视图绑定写元素或 `mut` 交出时 `b.origin.size === 0` | 返回不可写，报 `E0106`（提示视图来源不可证） |
| **FC-3** | 作用域外/无法解析的令牌根禁写 | `tokInfo(t)` 返回 `null`，或按 `name`/`seq` 查不到对应绑定 | 返回不可写，报 `E0106` |
| **FC-4** | 非可写令牌种类一律禁写 | 令牌为 `static`、`temp`、`env`、`ext`、`unknown` 或任意未列举种类 | 返回不可写，报 `E0106` |
| **FC-5** | 路径类型中断禁写 | 逐段扫描左值或 `mut` 实参路径时，某前缀类型 `ty === null` 或为 `unknown` / 无约束泛型形参（可能含视图或只读 guard） | 若存在后续投影段（字段/下标/解引用），不得跳过视图/guard 判定；未知类型按 `E0106` 拒绝或视场景显式 `skip(..., "capability")`（不静默放行，E34 门禁守住） |
| **FC-6** | `PlaceCall` 后置路径禁穿透视图字段 | `h.get_mut()?.s[0] = 9`（`st.placeCall !== undefined`） | 检查 `placeCall.afterPath`，穿过视图字段/元素即报 `E0106` |
| **FC-7** | 视图字段转存禁洗白（S4(a) 闭合） | `fn g(mut w: W) { var l = w.s; l[0] = 9 }` 或 `var w = W { s: v.as_slice() }; var l = w.s; l[0] = 9` | 经复合值视图字段读出的视图不可恢复写权限，转存后写元素或 `g(mut l)` 仍报 `E0106` |
| **FC-8** | 全部 `mut` 消费点走同一入口 | 赋值、`@operator("[]=")`、`mut` 实参、`mut self`、`mut dyn`、`mut` 闭包捕获 | 全部调用唯一的 `checkPlaceWritable` / `placeWriteError`，不保留任何绕过该入口的旧 `b.mutable` 单独分支 |

### 3.4 探针与语料规划（`IMPLEMENTING` 阶段执行）

- **反例（`compiler/tests/spec_corpus/E0106/`）**：
  1. `q2`（只读形参转存 `var l = xs; l[0] = 9`）与 `q3`（调用方传 `v.as_slice()`，运行级原漏洞被静态拒）；
  2. `q4`（结构体视图字段 `mut w: W; w.s[0] = 9`）+ 元组视图字段 `t.0[0] = 9` + 定长数组视图元素 `arr[0][0] = 9` + 可空视图 / `h.get_mut()?.s[0] = 9` + 结构体视图字段转存洗白 `var l = w.s; l[0] = 9` + `g(mut w.s)`；
  3. 只读来源经子切片 `var sub = xs[1..3]; sub[0] = 9`、函数返回 `var m3 = id_slice(xs); m3[0] = 9`、分支合流 `var l = if c { mut_xs } else { ro_xs }; l[0] = 9`（一方只读即整绑定不可写）、复合赋值 `l[0] += 1`、元素方法 `l[0].mut_m()`；
  4. 作 `mut` 实参 `g(mut l)`、`mut self` 接收者、`val d: mut dyn Tm = l`、`fn[mut l]` 闭包捕获。
- **正例（断言值）**：
  1. `mut xs: []i64` 直接写 `xs[0] = 9`、按拍板口径的转存/子切片/可写来源 `var Vec` 派生视图写入并断言结果；
  2. 整绑定重绑 `var l = ro_xs; l = ro_xs2` 与结构体视图字段重绑 `w.s = ro_xs`、修改结构体非视图字段 `w.n = 2`（含运行断言）；
  3. `var scratch = new stack [n]i64 { fill: 0 }; scratch[0] = 42`（运行断言）。
- **五维探针**：本地、成员导入、模块限定、跨包同名、纯 `.jni` 蓝图（被调方只给 `.jni` 只读形参，以及被调方实现处直接拒写）。

---

## 4. 全仓影响面扫描与 `impact-predict`

### 4.1 实扫范围与结果（实测，基准 `af23f26e`）

对全仓全部 4,185 个受追踪 `.jn` / `.jni` 文件（与 `compiler/tools/impact_scan.ts` 同口径，排除 `docs/design/archive/`）进行静态扫描与抽样实跑：

- **`library/std/`（16 文件）**：0 处视图写入 → **0 影响**。
- **`benchmarks/seed_10/`（20 文件）与 `benchmarks/stage*`（30 文件）**：0 处切片/视图写入 → **0 影响**。
- **`library/archive/`（129 文件）**：实测仅 3 个文件含可解析段（`fiber/parallel.jn`、`slice/sort.jn`、`slice/sort.jni`），其全部切片写入均直接作用在 `mut xs: []i64` 形参上，`sort.jni` 的测试段在解析期即因 v2.0 `!` 语法报错未进入所有权检查 → **0 影响**。
- **`compiler/tests/spec_corpus/`**：
  - 含 `var` 切片重绑的 `E0202-N9/N10/N16`、`E0203-N6`、`E0711-N6`、`E0339-N120` 均不经视图写元素也不交出 `mut` → **0 影响**；
  - `E0106-P3.jn` / `E0106-N4.jn` 含 `var v: Vec<i64>; var s: []i64 = v.as_slice(); val d: mut dyn Tm = s`：**选项 A / B 下 0 影响**；选项 C 下 `E0106-P3.jn` 转拒、`E0106-N4.jn` 报错位置变化。
- **`compiler/tests/runtime/exec_tests.ts`**：第 939–942 行（`val s: []i64 = new stack [n]i64 { fill: 0 }; s[i] = i`）走 `compile()` 直接生成 JS，不经过 `ownership_checker`，不受影响。
- **`docs/tests/2026-11-22_p07_d2_review_probes/`（5 文件）**：`q2`、`q3`、`q4` 预期由 0 诊断变为报 `E0106`（`newReject`）；`q1`、`q5` 保持报 `E0106`（同位置同码，`same`）。
- **`docs/tests/2026-11-22_p07_d2_arena_probes/`（10 文件）**：`p15`、`p16`、`p17` 均含只读形参 `m: []Node` 转存/派生后写入或传 `mut`，预期全部变为 `newReject`；`p15b`、`p16b`、`p17b` 的变化随用户对 §2.3 的拍板结果（A：全保持通过；B：`p16b`、`p17b` 转拒；C：全转拒）。

### 4.2 影响面预测清单（暂按推荐口径 A；若用户拍板 B 或 C，进入 `IMPLEMENTING` 时同步更新）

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
- 本阶段（第 0 步）仅提交本任务日志（不改实现代码）。

### 验证
- 实测复现 `q1`～`q5`（5 文件）与 `p15`～`p17b`（6 文件）基线输出，与 `results.txt` 完全一致；
- 实扫全仓 4,185 个受追踪 `.jn` / `.jni` 文件并核验 `library/archive/` 可解析段，确认无遗漏影响面。
- 未改任何代码，故不跑 `regress` / `typecheck`（`IMPLEMENTING` 阶段实跑）。

### 没做 / 交接
- **状态**：第 0 步已完成，按交接单第 0 步第 4 条及铁律 1 停下请求用户对“顶层视图绑定在来源可写时的可写性口径”（§2.3 选项 A / B / C）拍板；
- 拍板后由实施线进入 `IMPLEMENTING`，按拍板口径更新（如需）`impact-predict` 并落地单一入口实现与语料测试。
