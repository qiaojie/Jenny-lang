# 任务日志：`T-20261127-wave1-tail-mines`

- **任务：** Wave 1 尾部基线地雷清障——`D304` Arena 守卫复制二次析构、`D305` + `D299` 函数值调用检查收成一个入口、`D306` 丢弃位标志下传
- **批次：** `B-20261127-wave1-tail-mines`（加固方案 B1）
- **交接单：** [`docs/handoff/T-20261127-wave1-tail-mines.md`](../../handoff/T-20261127-wave1-tail-mines.md)
- **分支与基准：** `orch/T-20261127-wave1-tail-mines`；对照基准 `merge-base(origin/develop, HEAD)` = `90396617`；实现最终提交 `279d3547`（首轮实现 `98d24041`/`2d399b61`/`ec93e580`/`aea075bf`，返工实现 `b0810ede`/`279d3547`）
- **阶段状态：** 🔎 自检通过，待独立验收（返工完成：首轮验收退回的 `D304` 守卫根覆写冻结与 `branch`/`??` 域锁传播均已根治并补语料/变异，全量 G4 门禁与 25 条验收留出探针实测通过）
- **用户决策记录（Q1，2026-11-27）：** 选 **A**——扩单同修 `ownership_checker` Arena 局部守卫来源根（`next/04 §4.1` `Origin = {b}`）+ `jrt.ts` 候选 **(a)**（派生视图非拥有复制），并确认 `D299` 调用未窄化可空函数值与非函数值统一报 **`E0345`**（本单不改规范）。

---

## 第 0 步结构设计卡

### 0.1 触点扫描与流水线逐阶段核对

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段流水线逐阶段核对：

| 流水线阶段 | 本单触点 | 平行表 / 裸名表核查 |
| :--- | :--- | :--- |
| 1. 前端解析与门禁（`rd_parser.ts`、`feature_gate.ts`、`syntax_checker.ts`） | **不改**。文法、属性、诊断码、内建零变更。 | 无新增表 |
| 2. Core 去糖与名字解析（`core/lower.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts`） | **不改**。`GroupExpr` 已在 `core/lower.ts` 透明剥离，`e.callee` 直接暴露内层节点。 | 无新增表 |
| 3. 语义类型与所有权检查（`verify/decl_check/*.ts`、`verify/ownership_checker.ts`、`verify/arena/arena_ownership.ts`） | - **`D305` + `D299`**：[`compiler/src/verify/decl_check/call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts)（`fnTypeOfBinding`、`sigOf`、`genericArityOf`、`userCallee`）与 [`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts)（`checkRulesAt` `CallExpr`、`leafCompat` 非函数调用分支）。<br>- **`D306`**：[`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts)（`checkShellRules`、`blockLits`、`checkRules`、`checkRulesAt`、`checkNode`、`stmtCheck` `ExprStmt`）。<br>- **`D304` 扩单同修（Q1 选 A）**：[`compiler/src/verify/arena/arena_ownership.ts`](../../../compiler/src/verify/arena/arena_ownership.ts)（`fresh:` / `bind:<name>@<seq>|<tag>` 令牌辅助）与 [`compiler/src/verify/ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts)（`originOf` `:2054-2063/:2129-2166`、`checkBind` `:1369-1386/:1433-1460`、`checkAssign` `:1613-1632`、`blockExit` `:1033-1055`、`absorbDest` `:1809-1824`、`rejectSameRootValue` `:2617-2628`、`arenaDomainLockOfExpr` `:462-505`）。 | 零新增平行状态表；`DeclCheckCtx.state` 维持 28 个叶字段不增；`D306` 删除 `where !== "表达式语句"` 改由显式 `discarded` 布尔参数唯一承载，不与 `where` 平行；`D299`+`D305` 收拢多处被调类型提取到唯一入口，不按裸名建表；`D304` 复用既有 `ARENA_TOK_PREFIX`/`ARENA_MSLICE_PREFIX`，不新增第二套来源表。 |
| 4. 参考后端与运行时（`backend/js/gen.ts`、`runtime/jrt.ts`、`runtime/arena_rt.ts`） | - **`D304`**：[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts)（`Runtime.copy` `:2156-2171`；并核查 `retBinding` `:2828-2835`、`place` `:5044-5049`、`bindPayload` `:5103-5111`、`dropGuard` `:1345-1373`）与 [`compiler/runtime/arena_rt.ts`](../../../compiler/runtime/arena_rt.ts)（`ArenaGuardV` `:117-131`、`dropArenaGuard` `:1262-1295`）。<br>- `gen.ts` 不改（`T-20261127-s2-4-prep-cleanup` 已将 `fnCalleeType` 与右值临时槽收口）。 | 零新增模块级状态（过 E37）；`Runtime.copy` 一处统一处理全族 `ArenaGuardV`。 |
| 生成物 / 库 / 语料 / 基准 | - 生成物：不触及四真值源，零生成物变化。<br>- `library/`、`benchmarks/`：经 `grep` 全仓检索 `heap? fn` / `(fn(`（目录：`library/`、`benchmarks/`、`compiler/tests/spec_corpus/`、`docs/tests/`；正则：`heap\?\s*fn|\)\?\s*fn|\(\s*fn\s*\(`），`library/` 与 `benchmarks/` 零命中。<br>- 语料与测试：新增 `D304`/`D305`/`D299`/`D306` 正反例语料及扩展 [`compiler/tests/runtime/exec_tests.ts`](../../../compiler/tests/runtime/exec_tests.ts) `:4180` “D289 + D291 闭包调用代码生成”矩阵加静态诊断列。 | 无 |

**检索口径（供验收线同口径复核）：**
- Arena 守卫触点检索：`grep -rn 'isArenaGuard\|ArenaGuardV\|arenaKind' compiler/runtime/`；`grep -rn 'k === "guard"\|case "guard"' compiler/runtime/`；
- 函数值调用类型提取检索：`cd compiler && node tools/sym.ts fnTypeOfBinding --callers && node tools/sym.ts userCallee --callers`；`grep -rn 'sigOf(\|值不可调用\|不能调用' compiler/src/verify/decl_check/`；
- 丢弃位传递触点检索：`cd compiler && node tools/sym.ts checkShellRules --callers && node tools/sym.ts blockLits --callers && node tools/sym.ts commitDiscardedTy --callers && node tools/sym.ts warnDiscardedDeref --callers`；`grep -rn '表达式语句\|checkNode' compiler/src/verify/decl_check/`。

---

### 0.2 第一组：`D304` —— Arena 守卫值复制二次析构（含 `ownership_checker` 关键实测发现）

#### 现状与根因定位（`cafdf7d6` 实测）
1. [`compiler/runtime/arena_rt.ts`](../../../compiler/runtime/arena_rt.ts) 构造 4 类 `ArenaGuardV`（`k: "guard", chan: "arena"`）：
   - `obj_read`（`:1043`，`p.get()?` 借用位 / `p.m()` / `foo(*p)`）：`view: null`，持 `KR++` + `activeReads`；
   - `obj_mut`（`:1111`、`:1242`，`p.get_mut()?` / `p.mut_m()` / `f(mut *p)` / 单元素 `mut`）：`view: null`，持 `KR++` + `activeMuts`；
   - `slice_read`（`:1079`，`arena []T` / `arena(mut) []T` / `arena str` 的 `get()?` / `get_opt()` / `@safe *s` / `for`）：`view: View`，持 `KR++` + `activeSliceReads`；
   - `slice_mut`（`:1146`，`arena(mut) []T.get_mut()?`）：`view: View`（带 `arenaSliceMut`），持 `KR++`（无侧表项，元素级写走 `Loc.arenaSliceElem`）。
2. [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `:5044-5049` `place(c)`：当槽里是单对象守卫（`isArenaGuard(v) && v.view === null`）时返回 `v.at`，因此 `val v = r` 读出的是普通 `TrivialCopy` 对象而非 `ArenaGuardV`；当槽里是切片/串守卫（`v.view !== null`，即 `slice_read` / `slice_mut` / `arena str`）时返回槽自身 `Loc`，任何派生读取（`val v = m`、实参 `rf(m)`、构造 `W { f: m }` / `(m, 1)`、`match m { v -> ... }`、赋值 `out = m`）都经 `use` → `Runtime.copy(ArenaGuardV)`。
3. `Runtime.copy`（`jrt.ts:2156-2171`）没有 `case "guard"` 分支，落入 `default: return v`，直接返回同一个 `ArenaGuardV` 对象（共享同一 `v.res`）。派生副本退出作用域时 `dropValue` → `dropGuard` 提前释放 `res`、`activeSliceReads` 与 `KR`，原守卫 `m` 退出时再次释放 → **`DOUBLE_DROP`**。

#### 致命发现：`ownership_checker` 现行实现**保证不了**派生视图不比原守卫长寿
按交接单 §2 第 1 项核查 `ownership_checker.ts`，在基准 `cafdf7d6` 上构造 3 条最小化探针（已提交至 [`docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/`](../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/)）：

| 探针 | 写法摘要 | `jenny check` 实测 | `jenny run` 实测（基线） | 对照普通局部数组 `val arr = [10,20]` |
| :--- | :--- | :--- | :--- | :--- |
| [`p1_d304_assign_escape_uaf.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p1_d304_assign_escape_uaf.jn) | `var out: []i64 = ...; if true { val m = s.get_mut()?; out = m }; drop a; return out[0]` | **零诊断通过** | `violation [UAF]`（块 #1 已释放） | 报 `E0203`（目标比来源更长寿） |
| [`p2_d304_block_tail_escape_uaf.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p2_d304_block_tail_escape_uaf.jn) | `val out = if true { val m = s.get_mut()?; m } else { ... }; drop a; return out[0]` | **零诊断通过** | `violation [UAF]`（块 #1 已释放） | 报 `E0202`（块尾视图局部令牌流出） |
| [`p3_d304_subslice_escape_uaf.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p3_d304_subslice_escape_uaf.jn) | `var out: []i64 = ...; if true { val m = s.get_mut()?; out = m[0..2] }; drop a; return out[0]` | **零诊断通过** | `violation [UAF]`（块 #1 已释放） | 报 `E0203` |

**根因（精确到文件与行号）：**
- 现行规范 `next/04 §4.1`（L342）明文规定：`get()` 与 `get_mut()` 产出的局部借用绑定**是自己的来源根 `Origin = {b}`**（局部令牌，存活期间持 `KR`，绑定死亡前块不释放）；`next/04 §4.2`（L388）规定：读者计数由借用点生成的隐式守卫持有，在守卫的每个运行析构的出口恰好释放一次。
- 但 `ownership_checker.ts:2129-2141` 给 `s.get()?` / `s.get_mut()?` 写入的是 `arena_tok:${rb.name}@${rb.seq}`（指向外层胖指针 `s`，而非局部守卫绑定 `m`），且 `tokInfo`（`:2319-2360`）对 `arena_tok:` 返回 `null`；因此 `blockExit`（`:1039-1055`，只检 `inf.kind === "local" && inf.seq >= armStart`）和 `absorbDest`（`:1818-1823`，只检 `inf.kind === "local" && inf.seq > b.seq`）**均跳过 `arena_tok:`**。
- 同时 `m` 的 `arenaDomainLock`（`:1458`）仅挂在 `m` 绑定上，内层块弹出后即消失，`checkAssign` 不把域锁传给 `out`，于是 `drop a` 也不触发 `E0202`。

#### 定型方案（Q1 已拍板选 A：`ownership_checker` 局部守卫来源根 + `jrt` 候选 (a)）

**第一部分：`ownership_checker` 补齐 `next/04 §4.1` `Origin = {b}` 局部守卫来源根**
1. **区分“新铸守卫右值”与“已入绑定的守卫宿主”**（唯一定义于 [`compiler/src/verify/arena/arena_ownership.ts`](../../../compiler/src/verify/arena/arena_ownership.ts)）：
   - `originOf`（`ownership_checker.ts:2054-2063`、`2129-2142`、`2144-2166`）对新鲜产出的 Arena 视图借用（`s.get()?`、`s.get_opt()`、`s.get_mut()?`、`*s`、`p.get()?.m()`）生成 `arena_tok:fresh:${tag}`（可写切片同步生成 `arena_mslice:fresh:${tag}`）；
   - 新增单一归属盖戳函数 `stampArenaGuardOrigin(origin, ownerName, ownerSeq)` 与解析函数 `parseArenaGuardBind(tok)`：
     - 将 `arena_tok:fresh:${tag}` 改写为 `arena_tok:bind:${ownerName}@${ownerSeq}|${tag}`（同步改写配对的 `arena_mslice:fresh:${tag}` → `arena_mslice:bind:${ownerName}@${ownerSeq}|${tag}`，保留末尾 `!ro`）。
     - 保留 `|${tag}` 后缀确保多 Arena 分支合流（S5，如 `if c { s1.get_mut()? } else { s2.get()? }`）在 `checkOriginWritable`（`:3278-3282`）中的 `arena_tok` / `arena_mslice` 逐源配对不被误合并。
     - 对已带 `bind:` 前缀的令牌（如 `val v = m` 从已有守卫绑定 `m` 复制）**不重盖戳**，`v` 继续指向真正的守卫宿主 `m@seq`。
2. **三处守卫落地盖戳点**：
   - `checkBind` 模式绑定分支（`:1369-1386`，覆盖 `if s.get_opt() is some(m)` / `match s.get_opt() { some(m) -> ... }`）；
   - `checkBind` 常规 `val`/`var` 分支（`:1433-1460`，覆盖 `val m = s.get_mut()?`、`val m = s.get()?`、`@safe val m = *s`、`val out = if true { s.get_mut()? } else { bv }`）；
   - `checkAssign`（`:1613-1632`，覆盖 `out = s.get_mut()?` 直接将新鲜守卫移入 `out`，同时将 `arenaDomainLockOfExpr(st.value, ...)` 写入 `out.arenaDomainLock`，并在 `arenaDomainLockOfExpr` 补 `branch` 递归以覆盖 `val out = if true { s.get_mut()? } else { bv }` 后的 `drop a`）。
3. **三处逃逸与同根覆写拦截消费点**：
   - `blockExit`（`:1033-1055`）：经 `parseArenaGuardBind(t)` 检出 `seq >= armStart` 的块内守卫令牌，报 **`E0202`**（拦截 `p2` 块尾 `m` 及 `if s.get_opt() is some(m) { m }`；`val out = if true { s.get_mut()? } else { bv }` 此时仍为 `fresh:`，不误拒，交由 `out` 接管守卫）；
   - `absorbDest`（`:1809-1824`）：经 `parseArenaGuardBind(t)` 检出 `seq > b.seq` 的更短命守卫令牌，报 **`E0203`**（拦截 `p1` `out = m`、`p3` `out = m[0..2]` 与 `x3` `if s.get_opt() is some(m) { out = m }`；而同层先声明 `m` 后声明 `v` 再 `v = m` 因 `m.seq < v.seq` 合法放行）；
   - `rejectSameRootValue`（`:2617-2628`）：整变量覆写 `var m = s.get_mut()?; m = m[0..1]` 时，右值含 `arena_tok:bind:m@<m.seq>`（覆写旧 `m` 会先析构守卫并释放 `KR`），报 **`E0202`**（单元素写 `m[0] = 99` 的右值为非视图，不受影响）。
   - 既有 `E0328`（`isArenaTokOrigin`）、`E0325`（`isArenaMutSliceOrigin`）、`E0106`（`checkOriginWritable`）与 `frozenPlace`（同作用域 `val v = m; m[0] = 1` 不误拒）全部无缝保持。

**第二部分：`jrt.ts` 候选 (a) —— `Runtime.copy` 一处统一处理全族 `ArenaGuardV`**
- 在 `compiler/runtime/jrt.ts` `Runtime.copy(v)` 增加单一分支 `case "guard":`：
  - 若 `v.chan === "arena"`：
    - `v.view !== null`（`slice_read` / `slice_mut` / `arena str`）：返回非拥有 `View` 副本 `{ ...v.view }`（`dropValue` 为空操作，不释放 `res`、`activeSliceReads` 或 `KR`，但保留 `arenaChunk` / `arenaSliceMut` 存活检查与元素写检查点）；
    - `v.view === null`（`obj_read` / `obj_mut`）：返回 `this.copy(this.deref(v, "<copy>"))`（复制平凡内层值，不复制守卫本身）。
  - 若 `v.chan !== "arena"`（`handle` / `fence` guard 属 `UniqueMove`，检查器已拒复制）：保持原行为返回 `v`，使非法复制触发 `DOUBLE_DROP` 健全性报警（不静默吞掉）。
- **借用登记释放时机（100% 忠实 P-35）**：`active_reads` / `active_slice_reads` / `active_muts` 与 `KR` 仅由唯一原守卫绑定 `m` 在其词法作用域出口经 `dropGuard` → `dropArenaGuard` 严格逆序释放一次；检查器已静态保证任何派生视图均活不过 `m`。

---

### 0.3 第二组：`D305` + `D299` —— 函数值调用静态检查收成一个入口

#### 现状与多处散落路径清点（`cafdf7d6` 实测）
现有“取被调函数类型 + 校验可调用性 + 校验实参个数”分散在 **6 处**：
1. [`call_sig.ts:101-106`](../../../compiler/src/verify/decl_check/call_sig.ts) `fnTypeOfBinding(dc, t0)`：**无条件剥离 `TypeNullable`**（`if (t?.kind === "TypeNullable") t = t.inner`），导致未窄化可空函数值在全部调用形态下被当成非空 `TypeFn` 放行（`D299` 根因）。
2. [`call_sig.ts:140`](../../../compiler/src/verify/decl_check/call_sig.ts) `sigOf`（`IdentExpr` 分支）：对 `env.get(c.name)` 调 `fnTypeOfBinding`。
3. [`call_sig.ts:408`](../../../compiler/src/verify/decl_check/call_sig.ts) `sigOf`（`FieldExpr` 分支）：对 `memberTyOf(dc, bt0, c.name)` 调 `fnTypeOfBinding`，**绕过了 `env.get(placeKey(c))` 的字段路径窄化**（此前 `if h.f != null { h.f(4) }` 仅靠 `fnTypeOfBinding` 盲剥 `?` 碰巧通过！）。
4. [`call_sig.ts:676`](../../../compiler/src/verify/decl_check/call_sig.ts) `sigOf`（任意表达式兜底）：对 `synth(dc, c, env)` 调 `fnTypeOfBinding`。
5. [`call_sig.ts:1426-1440`](../../../compiler/src/verify/decl_check/call_sig.ts) `userCallee(dc, e, env)`：对非 `IdentExpr` 且非 `FieldExpr` 的被调（`IndexExpr` `a[0]()`、`CallExpr` `mk()()`、`h.get_f()()`、`a.mk(k)()` 等）**一律返回 `false`**，使 `check.ts:1324` 的 `E0346` 实参个数校验被整体跳过（`D305` 根因）。
6. 非函数/不可调用报错分散在两处且口径不一：
   - [`check.ts:1305-1314`](../../../compiler/src/verify/decl_check/check.ts)（`checkRulesAt` `CallExpr`）：**仅查 `IdentExpr`**，报 `E0345`；
   - [`check.ts:383-404`](../../../compiler/src/verify/decl_check/check.ts)（`leafCompat`）：仅在有期望类型 `want !== null` 时兜底查 `IdentExpr` / `FieldExpr` / `synth`，报 `E0345`。
   - **连带发现（[`p4_stmt_nonfn_callee_crash.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p4_stmt_nonfn_callee_crash.jn)）**：在语句位（`want === null`）调用非函数字段 `h.x(4)` 或非函数下标 `a[0](4)` 时，上述两处全不触发，`CallExpr.ty` 未写入，直接抛 **`TyCoverageError` 内部崩溃**！

#### 唯一入口收口方案
在 [`compiler/src/verify/decl_check/call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts) 建立**唯一函数值被调解析入口** `resolveCalleeFnValue(dc, callee, env)`：
1. **类型定型与窄化优先**：
   - `IdentExpr` 且 `env.has(c.name)` → `expandTypeAlias(dc, env.get(c.name)!)`；
   - `FieldExpr`（非静态类型宿主 / 非模块函数 `modFnOf`）：先查 `placeKey(c)` 在 `env` 中的窄化类型（与 `synth.ts:888-889` 同口径，支撑 `if h.f != null { h.f(4) }` 与 `if a.b.f != null { a.b.f(4) }`），未命中再取字段静态类型 `memberTyOf(dc, bt0, c.name)`（且对 `handle` / `arena` 闭集内建方法、`TypeTuple`（`D300` 不碰）不抢占方法解析）；
   - 其他表达式（`IndexExpr`、`CallExpr`、括号已去糖的任意表达式等）→ `expandTypeAlias(dc, synth(dc, c, env))`。
2. **三态分类返回**（绝不静默剥 `TypeNullable`）：
   - `{ kind: "callable", fn: TypeFn }`：类型为 `TypeFn`，或 `TypeRef(ctor ∈ {"heap","gc","borrow"}, inner: TypeFn)`（展开别名后）；
   - `{ kind: "nullable_fn", ty: TypeNullable, innerFn: TypeFn }`：类型为 `TypeNullable` 且内层是函数类型（如 `heap? fn(...)`、`(fn(...))?`）——**未窄化，不可调用**；
   - `{ kind: "not_callable", ty: TypeExpr }`：确定是非函数类型（非 `<opaque>`、非外部未知类型、非 `TypeDyn`、非类型形参；含普通 `T?` 如 `i64?`）；
   - `{ kind: "other" }`：非函数值调用（普通命名函数、关联函数、实例方法、类型名、未知/外部名，仍走原有具名函数/方法路径）。
3. **消费方全部收口**：
   - **删除 `fnTypeOfBinding` 剥 `TypeNullable` 的逻辑**（由 `resolveCalleeFnValue` 的 `kind === "callable"` 唯一取代，`sigOf` 的 `IdentExpr` / `FieldExpr` / 兜底三处与 `genericArityOf` 统一消费 `kind === "callable"`）；
   - **`userCallee` 根治 `D305`**：对任意被调表达式，只要 `resolveCalleeFnValue(dc, c, env).kind === "callable"` 即返回 `true`（不再按 `IndexExpr`/`CallExpr` 形状特判！），`check.ts:1324` 对所有非空 `TypeFn` 被调一律执行 `E0346` 个数校验与 `checkArgs` 实参类型校验；
   - **`checkRulesAt` `CallExpr` 唯一报码点（根治 `D299` + 连带修复 P4 `TyCoverageError`）**：
     - 当 `res.kind === "nullable_fn"` 时，按 Q1 裁定统一报 **`E0345`**（提示先窄化：`if f != null` / `match` / `??`）；
     - 当 `res.kind === "not_callable"` 时（且未已由 `E0339`/`E0347`/`E0351` 报错），报 `E0345`（`值不可调用`），覆盖 `IdentExpr`、结构体非函数字段 `h.x(4)`、下标 `a[0](4)`、调用结果 `mk_i64()(4)` 的值位与语句位；同步删去 `leafCompat`（`check.ts:383-404`）中的重复非函数调用判定与 `check.ts:1305-1314` 的局部特判。
   - **注意连带修复符合 SOP §4.3 四项门槛**：同文件同入口（`call_sig.ts` + `check.ts` `CallExpr`）、规范与语料已有明文（`E0345-N5`）、代码量净减（删两处重复分支合为一处）、边界可控（消除 P4 编译器崩溃）。
   - **明确不碰 `D300`**：`member_access.ts:181-186` 的 `TypeTuple` 分支不改，元组分量 `t.p0()` 仍记“既有，`D300`”。

#### `D299` 规范依据逐字核对结果
已逐字核对现行规范卷（`core/01`、`core/02`、`next/00`、`next/04`、`next/08`）：
- **`core/01 §1.4` 第 2 条（L79）**：“`S \preceq T?`（可空提升），`null \preceq T?`，`S? \preceq T?`（当 `S \preceq T`）；**`T?` 不兼容非空 `T`，须先窄化**”；
- **`core/02 §2.4`（L134）**：“`heap? T` 以全零地址 `0x0` 表示 `null`……**访问前必须经 `guard p != null else {...}` / `if p != null` / `p?.field ?? def` 窄化**”；
- **`core/02 §2.3.1`（L114）**：对未窄化 `T?` 解引用 `*e` 报 **`E0345`**；
- **`next/04 §4.2`（L368）**：不可窄化路径“**按未窄化 `T?` 报 `E0345`**”；
- **`compiler/tests/spec_corpus/E0345/E0345-N5.jn`**：标注 `core/01 §1.4 第 1、3 条（……非函数不可调用）`，且现行编译器 `check.ts:401` 与 `:1312` 对不可调用值（含 `TypeNullable`）已统一发射 **`E0345`**；
- **缺失文字与 Q1 裁定**：`core/01 §1.4` 第 1 条“检查位置”列表与 `next/08` `E0345` 卡片正文未显式点名“调用位置 / 未窄化可空函数值调用”；**用户 2026-11-27 决策 Q1 选 A 已明确确认**：本单对未窄化可空函数值（`heap? fn` / `(fn)?`）及所有非函数值的调用位置统一报 **`E0345`**，本单不改规范。

---

### 0.4 第三组：`D306` —— “值被丢弃”做成显式向下传递的布尔标志

#### 现状与根因定位（`cafdf7d6` 实测）
1. 仅 `check.ts:2339`（`ExprStmt`）传入 `where = "表达式语句"`。
2. `checkShellRules`（`check.ts:1812-1855`）对无期望 `if`/`match` 的合流失败关闭（`E0345`）和 `armWant = merged.ty` 下推未排除丢弃位；同函数 `catch` 一支（`:1869`）仅靠 `where !== "表达式语句"` 排除顶层表达式语句。
3. 实测证实三类误拒同根（见 [`p5_d306_fn_tail_and_nested_discard.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/p5_d306_fn_tail_and_nested_discard.jn)）：
   - 顶层 `ExprStmt` 里的 `if`/`match`（`H14` `stmt_1..3`）报 `E0345`；
   - 外壳臂尾的**嵌套丢弃位** `if` / `match` / `catch`（如 `if c { if d { fi() } else { fb() } } else {}`、`if c { fallible() catch _ { fb() } } else {}`）经 `blockLits` → `checkRules` → `checkShellRules(..., where = undefined)` 进入，`where` 丢失，三者全报 `E0345`；
   - **`void` 函数体 / 多行闭包体 / 循环体 / `guard else` 尾部的无分号壳**（如 `fn g(c: bool) -> void { if c { fi() } else { fb() } }`、`fn g() -> void { fallible() catch _ { fb() } }`）经 `blockLits(dc, body, null, env)` 直接进入，`where` 为 `undefined`，`if`/`match`/`catch` 全报 `E0345`！

#### 承载方式与传递路径（**不改 `check` 对外签名、不增平行状态**）
- **承载方式**：用显式布尔参数 `discarded = false` 沿调用链向下传递，**不往 `DeclCheckCtx.state` 加字段，不改 `export function check(dc, e, want, env, where)` 的 5 参数签名**（零外部调用方受波及），并**彻底删除** `checkShellRules` 中 `where !== "表达式语句"` 的字符串比对（`where` 仅作为诊断前缀标签使用，不再承担丢弃位语义，零平行状态）：
  1. `check.ts` 内部拆出 `checkWithDiscard(dc, e, want, env, where, discarded)`；导出函数 `check(dc, e, want, env, where)` 签名不变，固定传 `discarded = false`；
  2. **`ExprStmt`（`check.ts:2339`）**：改为调用 `checkWithDiscard(dc, s.expr, null, env, "表达式语句", true)`（唯一语句丢弃源头 #1）；
  3. **`blockLits(dc, b, tailExpected, env0, discarded = tailExpected === null)`（`check.ts:1949`）**：
     - 全仓 10 处非壳调用方（函数体 `decl_rules.ts:431`、多行闭包块体 `check.ts:1620`、`BlueprintTestBlock` `:783`、`SpinFnDecl` `:786`、`guard else` `:2350`、`for` `:2528/:2570`、`while` `:2578`、`rcheck` `:2591`、`mask`/`uncheck` `:2595`）均传 `tailExpected = null`，默认 `discarded = true`（语句块尾丢弃源头 #2，与 `next/00 §3.2` 完全一致）；
     - 第 11 处调用方 `checkShellRules` 显式传入当前壳的 `discarded`；
     - `blockLits` 内部调用 `checkRules(dc, b.tail, tailExpected, env, discarded)`，且仅当 `discarded`（而非仅 `tailExpected === null`）时调用 `commitDiscardedTy` 与 `warnDiscardedDeref`；
  4. **`checkNode` / `checkRules` / `checkRulesAt`**：新增可选尾参 `discarded = false`：
     - `checkNode` 仅在 `shellOf(e) !== null`（透传给 `checkShellRules`）与 `OwnExpr`（递归 `checkNode`）及叶子的 `checkRules` 向下透传 `discarded`；
     - `checkRules` / `checkRulesAt` 仅在 `shellOf(e) !== null` 时透传 `discarded` 给 `checkShellRules`（进入子表达式如 `BinaryExpr` 左右操作数、`CallExpr` 实参、`IndexExpr` 目标/下标、`if` 条件、`match` 被测值、`catch`/`??` 左侧被解包表达式时，一律不传 `discarded`，恢复默认 `false`——因为它们处于值位！）；
  5. **`checkShellRules(dc, e, sh, expected0, env, where?, discarded = false)`（四壳统一读 `discarded`）**：
     - **`if` / `match`（`:1812`）**：条件改为 `if (!unified && !discarded && expected === null && (sh.form === "if" || sh.form === "match"))`，丢弃位上跳过“合流失败报 `E0345`”与“`armWant = merged.ty` 下推”；值位（`!discarded`）行为 100% 保持不变（S1/S2/S3 与 H10/H13 完整保留）；
     - **`catch`（`:1869`）**：将 `if (where !== "表达式语句")` 替换为 `if (!discarded)`；`a.expr` 左侧仍走 `checkRules(dc, a.expr, expected, env)`（`discarded = false`，因 `catch` 消费 `a.expr` 判断错误）；
     - **`??`（`:1878-1886`）**：当 `discarded === true` 时，`armWant = null`（不按左操作数解包类型强推右操作数）；当 `discarded === false` 时维持原 `armWant` 推导（且值位 `synthShell` 仍检两侧类型一致）；
     - **壳臂递归（`:1937-1945`）**：
       - 块臂：`blockLits(dc, a.block, armWant, useEnv, discarded)`；
       - 表达式臂：`checkRules(dc, a.expr, armWant, useEnv, discarded)`，且当 `discarded && !probing()` 时调用 `commitDiscardedTy` + `warnDiscardedDeref`（与 `commitDiscardedTy` 同口径）；
     - **块尾 `warnDiscardedDeref` 修正**：`:1929`/`:1933` 仅在 `discarded && !probing()` 时发 `W0305`（防止无期望值位 `armWant !== null` 时对值位 `*p` 误发丢弃解引用警告）。

---

### 0.5 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点清点）

| 编号 | 归属 | AST 消费点 / 入口 | 失败关闭不变量与拒绝行为 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `D304` | `jrt.ts` `Runtime.copy`（`val` 重绑 / 只读实参 / 结构体字段 / 元组元素 / `match` 绑定 / 赋值） | 遇到 `v.k === "guard" && v.chan === "arena"` 一律返回非拥有视图（`view !== null`）或复制平凡内层值（`view === null`），绝不返回持同一 `res` 的 `ArenaGuardV`；非 Arena guard（`handle`/`fence`）维持原样以保非法复制触发 `DOUBLE_DROP`。 |
| **FC-2** | `D304` | `jrt.ts` `dropGuard` / `arena_rt.ts` `dropArenaGuard` | 每个 `ArenaGuardV` 生命周期内 `release(g.res)`、侧表摘除（`activeReads`/`activeMuts`/`activeSliceReads`）与 `KR--` 恰好执行一次；侧表未命中或 `KR <= 0` 必抛内部断言（已有 FC-2/FC-3 保持不削弱）。 |
| **FC-3** | `D304`（Q1 选 A） | `arena_ownership.ts` + `ownership_checker.ts` `originOf` / `checkBind` / `checkAssign` / `blockExit` / `absorbDest` / `rejectSameRootValue` / `arenaDomainLockOfExpr` | `s.get()?`、`s.get_opt()`、`s.get_mut()?`、`*s` 经 `fresh:` → `bind:<name>@<seq>\|<tag>` 盖戳为守卫宿主绑定：块尾流出报 `E0202`，赋给比守卫长寿的目标（含子切片 `m[0..2]` 与 `if is` 模式绑定）报 `E0203`，整变量同根覆写 `m = m[0..1]` 报 `E0202`，向函数外 `return`/`mut` 形参逃出仍报 `E0328`，同函数 `drop a` 仍报 `E0202`；多 Arena 合流（S5）保留逐源 `\|<tag>` 配对不误放写权限。 |
| **FC-4** | `D299` | `call_sig.ts` `resolveCalleeFnValue`（覆盖 `IdentExpr`、`FieldExpr`、`IndexExpr`、`CallExpr`、括号剥离后任意表达式、别名展开） | 绝不静默剥离外层 `TypeNullable`；未窄化的 `heap? fn` / `(fn)?`（含别名展开与嵌套字段 `a.b.f`）统一归 `nullable_fn` 并在 `checkRulesAt` `CallExpr` 报 `E0345`（值位与语句位同判），绝不放行至 `jrt` 触发 `illtyped`。 |
| **FC-5** | `D299` | `call_sig.ts` `resolveCalleeFnValue` 的 `FieldExpr` 窄化路径 | `if h.f != null` / `if a.b.f != null` / `guard f != null else` / `if o is some(g)` 窄化后，先读 `env.get(placeKey(c))` 得到非空 `TypeFn` 放行；不跳过 `handle`/`arena` 闭集方法分派；不碰 `TypeTuple`（`D300`）。 |
| **FC-6** | `D305` | `call_sig.ts` `userCallee` + `check.ts` `CallExpr` `E0346` 与 `checkArgs` | 任意被调表达式经 `resolveCalleeFnValue` 判为 `callable`（不论语法形状：`IdentExpr`/`FieldExpr`/`IndexExpr`/`CallExpr`/模块限定调用返回闭包/方法返回闭包/括号），`userCallee` 恒返回 `true`，一律走 `E0346` 实参个数校验与 `checkArgs` 逐参类型校验；绝不静默跳过致 `jrt` `READ_UNINIT`。 |
| **FC-7** | `D299`+`D305` | `check.ts` `CallExpr` 消费非函数值（语句位与值位） | `resolveCalleeFnValue` 判为 `not_callable`（且未已报 `E0339`/`E0347`/`E0351`）时，在 `checkRulesAt` 统一报 `E0345`，覆盖 `h.x(4)`、`a[0](4)`、`mk_i64()(4)` 的语句位与值位，杜绝 `TyCoverageError` 崩溃。 |
| **FC-8** | `D306` | `check.ts` `discarded` 标志传播边界（AST 全消费点） | 仅 `ExprStmt` 与丢弃位块尾（`blockLits`）置 `discarded = true`；向下仅沿控制流壳臂（`if` / `match` / `catch` / `??` 的块臂尾与表达式臂）与透明 `OwnExpr` 传播；进入**任何值位子表达式**（`if` 条件、`match` 被测值、`match` 守卫、`catch`/`??` 左侧被解包式、`BinaryExpr`/`UnaryExpr`/`CallExpr` 实参与被调、`IndexExpr`、`ConstructExpr` 字段/元素、`ValStmt`/`VarStmt`/`AssignStmt`/`ReturnStmt`/`RaiseStmt`）时 `discarded` 强制复位为 `false`。 |
| **FC-9** | `D306` | `check.ts` `checkShellRules` 值位保护与零平行状态 | 彻底删除 `where !== "表达式语句"` 字符串比对；当 `discarded === false` 时，无期望值位 `if`/`match` 的合流失败关闭（`E0345`）、合流后 `armWant` 下推与 `catch` `okTy` 下推（S1/S2/S3、H10、H13）100% 不受影响。 |

---

## 三张正交扫描矩阵设计与起点实测（`cafdf7d6`）

> 全部实测采用“一格一独立 `.jn` 文件”真跑 `node compiler/src/jenny.ts check` 与 `run`，在临时目录执行完即清理。

### 矩阵 1：`D304` Arena 守卫复制（5 类守卫 × 5 种复制途径 × 3 种作用域 = 75 格 + 3 格逃逸探针）

| 守卫种类 | 复制途径 | 内层 `if` 块 | 同层作用域 | `while` 循环体 |
| :--- | :--- | :--- | :--- | :--- |
| **`arena_slice_mut`** (`s.get_mut()?`) | `val` 重绑定 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_mut`** | 作只读实参 `rf(m)` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_mut`** | 存局部结构体/元组 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_mut`** | 块尾值 `if true { m } else { bv }` | `PASS`（`retBinding` 剥守卫） | `PASS` | `PASS` |
| **`arena_slice_mut`** | `match` 绑定 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_read`** (`s.get()?`) | `val` 重绑定 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_read`** | 作只读实参 `rf(m)` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_read`** | 存局部结构体/元组 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_slice_read`** | 块尾值 | `PASS` | `PASS` | `PASS` |
| **`arena_slice_read`** | `match` 绑定 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_str`** (`s.get()?`) | `val` 重绑定 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_str`** | 作只读实参 `rf(m)` | `PASS` | `PASS` | `PASS` |
| **`arena_str`** | 存局部结构体/元组 | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` | 起点违例 `DOUBLE_DROP` |
| **`arena_str`** | 块尾值 | `PASS` | `PASS` | `PASS` |
| **`arena_str`** | `match` 绑定 | `PASS` | `PASS` | `PASS` |
| **`arena_obj` (`obj_mut`)** (`p.get_mut()?`) | 全部 5 种途径 | 均 `PASS`（`place()` 解出 `v.at` 复制平凡值） | 均 `PASS` | 均 `PASS` |
| **`arena_obj` (`obj_read`)** (`p.get()?`) | 全部 5 种途径 | 均 `PASS`（`place()` 解出 `v.at` 复制平凡值） | 均 `PASS` | 均 `PASS` |

- **汇总**：75 格全部 `jenny check` 零诊断；`jrt` 起点实测 **30 格触发 `DOUBLE_DROP`**（`slice_mut` 12 格、`slice_read` 12 格、`arena_str` 6 格），其余 45 格 `PASS`。
- **逃逸加测（P1 / P2 / P3）**：3/3 格 `jenny check` 零诊断、`jrt` 均触发 **`[UAF]`**（见 §0.2）。

### 矩阵 2：`D305` + `D299` 函数值调用静态检查（9 种被调形态 + 元组参照行 × 5 个维度 = 50 格）

| 被调形态 | 少传实参（期望 `E0346`） | 多传实参（期望 `E0346`） | 实参类型不符（期望 `E0345`） | 可空未窄化（期望 `E0345`） | 窄化后正例（期望零诊断） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 局部绑定 `f(...)` | 正确报错 `E0346` | 正确报错 `E0346` | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行 |
| 形参 `f(...)` | 正确报错 `E0346` | 正确报错 `E0346` | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行 |
| 结构体字段 `h.f(...)` | 正确报错 `E0346` | 正确报错 `E0346` | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行 |
| 嵌套字段 `a.b.f(...)` | 正确报错 `E0346` | 正确报错 `E0346` | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行 |
| 下标 `a[0](...)` | **起点漏报**（零诊断） | **起点漏报**（零诊断） | 正确报错 `E0345` | **起点漏报**（零诊断） | 经 `match`/`??` 窄化正例（实施时补齐合法窄化写法） |
| 调用结果 `mk(1)(...)` | **起点漏报**（零诊断） | **起点漏报**（零诊断） | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行（先绑定再窄化） |
| 模块限定 `a.mk(1)(...)` | **起点漏报**（零诊断） | **起点漏报**（零诊断） | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行（先绑定再窄化） |
| 括号 `(f)(...)` | 正确报错 `E0346` | 正确报错 `E0346` | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行 |
| 方法返回闭包 `h.get_f()(...)` | **起点漏报**（零诊断） | **起点漏报**（零诊断） | 正确报错 `E0345` | **起点漏报**（零诊断） | 正确放行（先绑定再窄化） |
| 元组分量 `t.p0(...)`（参照行） | 既有，`D300`（`E0339,E0346`） | 既有，`D300`（`E0339,E0346`） | 既有，`D300`（`E0339,E0345`） | 既有，`D300`（`E0339`） | 既有，`D300`（`E0339`） |

- **汇总**：9 种目标形态中，**`D305` 起点漏报 8 格**（`index`/`call_res`/`mod_qual`/`method_ret` × 少传/多传），**`D299` 起点漏报 9 格**（全部 9 种形态的可空未窄化均零诊断）；元组分量 `t.p0(...)` 命中既有 `D300`，按交接单不修。

### 矩阵 3：`D306` 控制流四壳丢弃位（4 壳 × 5 位置 × 4 臂型 = 80 格 + 函数体尾加测）

| 壳 | 位置 | 同型 (`i64`/`i64`) | `i64` 与 `bool` | `i64` 与 `String` | 一臂发散 `never` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`if`** | 顶层语句丢弃 | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`if`** | 嵌套丢弃（外壳臂尾） | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`if`** | 块中间语句 | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`if`** | 无期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`if`** | 有期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`match`** | 顶层语句丢弃 | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`match`** | 嵌套丢弃（外壳臂尾） | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`match`** | 块中间语句 | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`match`** | 无期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`match`** | 有期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`catch`** | 顶层语句丢弃 | 正确放行 | 正确放行 | 正确放行 | 正确放行 |
| **`catch`** | 嵌套丢弃（外壳臂尾） | 正确放行 | **起点误报 `E0345`** | **起点误报 `E0345`** | 正确放行 |
| **`catch`** | 块中间语句 | 正确放行 | 正确放行 | 正确放行 | 正确放行 |
| **`catch`** | 无期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`catch`** | 有期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`??`** | 顶层语句丢弃 | 正确放行 | 正确放行 | 正确放行 | 正确放行 |
| **`??`** | 嵌套丢弃（外壳臂尾） | 正确放行 | 正确放行 | 正确放行 | 正确放行 |
| **`??`** | 块中间语句 | 正确放行 | 正确放行 | 正确放行 | 正确放行 |
| **`??`** | 无期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |
| **`??`** | 有期望值位 | 正确放行 | 正确报错 `E0345` | 正确报错 `E0345` | 正确放行 |

- **汇总**：80 格中**起点误报 14 格**（`if` 6 格 + `match` 6 格 + `catch` 嵌套丢弃 2 格），另有函数体尾 `if` / `catch` 丢弃位亦为起点误报（见 `p5`）；所有值位（无期望/有期望）异型格 16/16 均正确报错 `E0345`。
- **实施 SOP §5 G2 ④ 控制流壳正交核查清单**：实施阶段同步补齐字面量来源维（双来源：字面量 / 已定型值，32 格全核），锁定 G-41 的 S1/S2/S3 与 H10/H13 不退化。

---

## 影响面预测（`impact-predict`）

- 新增拒绝（1 条）：仅 `docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H09_d305_fnvalue_call_arity.jn`（`D305` 基线漏报收口，`ACCEPT → E0346`）。
- 新增接受（3 条）：仅 `docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_1..3.jn`（`D306` 基线保守误拒收口，`E0345 → ACCEPT`）。
- `not_callable` 补充说明（落实第 0 步核对补充 #4）：`not_callable` 新增的 `E0345` 只来自基线崩溃格（如 `p4` 语句位非函数字段/下标调用）或值位已报 `E0345` 的格；`impact_scan` 若出现别的新增 `E0345` 按预测外影响停单。
- `library/`、`benchmarks/`、`compiler/tests/spec_corpus/`：预测 0 变化（已逐一复核 `E0202`、`E0203`、`E0325`、`E0328`、`W0306` 及 `docs/tests/` 中全部 Arena 守卫用例，无跨块逃逸误伤）。
- 本批次 fuzz 种子规划：号段 `[719674000, 719675000)` 已与全局 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json) 去重，无冲突；计划在 `IMPLEMENTING` 阶段按 `store.ts` schema 新建 `docs/orchestrator/batches/B-20261127-wave1-tail-mines/fuzz_seeds.json`，取首号 `719674000`（`phase: "IMPLEMENTING"`），绝不修改全局表。

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H09_d305_fnvalue_call_arity.jn"
  ],
  "expected_new_accept": [
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_1.jn",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_2.jn",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_3.jn"
  ],
  "expected_other_change": []
}
```

---

## 待裁定项

无（2026-11-27 用户决策 Q1 已拍板选 A：扩单同修 `ownership_checker` Arena 局部守卫来源根 + `jrt.ts` 候选 (a)，并确认 `D299` 统一报 `E0345` 且本单不改规范；见决策单 [`T-20261127-wave1-tail-mines_Q1.md`](../../orchestrator/batches/B-20261127-wave1-tail-mines/decisions/T-20261127-wave1-tail-mines_Q1.md)）。

---

## 实施记录与提交清单

按“先写用例跑红 → 再实现 → 自验转绿”流程，三组根因各自独立提交，并在 `impact_scan` 实测后补一笔 `sig === null` 守卫精修：

| 组别 / 台账 | 提交 | 核心改动文件与要点 | 新增语料与测试 |
| :--- | :--- | :--- | :--- |
| **第一组：`D304`（含 Q1 选 A 扩修 + 第 0 步补充 #1/#2）** | `98d24041` | - [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `:2166-2172`：`Runtime.copy` 增加 `case "guard"`，对 `v.chan === "arena"` 统一返回非拥有 `View` 副本（`view !== null`）或复制平凡内层值（`view === null`）；非 Arena 守卫（`handle`/`fence`）维持原样。<br>- [`compiler/src/verify/arena/arena_ownership.ts`](../../../compiler/src/verify/arena/arena_ownership.ts) `:35-84`：新增 `makeFreshArenaTok`、`makeFreshArenaMutSliceTok`、`stampArenaGuardOrigin`（`fresh:` → `bind:<name>@<seq>|<tag>`，保留 `!ro` 与多 Arena S5 逐源 `|<tag>`）、`parseArenaGuardBind`。<br>- [`compiler/src/verify/ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts)：`originOf` 发新鲜令牌；`checkBind`（模式与常规分支）与 `absorbDest` 完成宿主盖戳；`blockExit`（`E0202`）、`absorbDest`（`E0203`）、`rejectSameRootValue`（`E0202`）拦截逃逸与同根覆写；`arenaDomainLock` 升级为 `arenaDomainLocks` 并在 `arenaDomainLocksOfExpr` 补齐 `struct`/`seq`/`branch`/`coalesce` 递归，使 `W { f: s.get()? }; drop a` 与 `(s.get()?, 1); drop a` 报 `E0202`。 | 语料 7 条：`E0202-N102`、`E0202-N103`、`E0202-N104`、`E0203-N47`、`E0203-N48`、`E0203-N49`、`E0325-P3`；`exec_tests.ts` 新增 `D304` 回归用例（ok 103）。 |
| **第二组：`D305` + `D299`（含 `p4` 连带修复 + `@builtin` 字段方法同名精修）** | `2d399b61`、`aea075bf` | - [`compiler/src/verify/decl_check/call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts) `:108-224`：删除无条件剥 `TypeNullable` 的 `fnTypeOfBinding`，以唯一入口 `resolveCalleeFnValue` 返回四态 `callable` / `nullable_fn` / `not_callable` / `other`，覆盖 `TypeNullable(TypeRef(..., TypeFn))` 与 `TypeNullable(TypeFn)`，不收窄 `TypeRef` 构造子集合；`FieldExpr` 先查 `env.get(placeKey(c))` 窄化再查显式声明字段 `fieldDeclTyOf`；`sigOf`、`genericArityOf`、`userCallee` 全部收口（`IdentExpr` 在 `env.has(c.name)` 时不落入顶层同名函数）。<br>- [`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts) `:1286-1305`：删除 `leafCompat` 与 `checkRulesAt` 两处重复非函数判定，仅在 `sig === null` 时经 `resolveCalleeFnValue` 对 `nullable_fn` 与 `not_callable` 在值位与语句位统一报 `E0345`（避免抢占 `@builtin` 蓝图如 `ArenaSlice.len()` / `SlotBuf.cap()` 的同名字段与方法）。<br>- [`compiler/tools/decl_split_manifest.ts`](../../../compiler/tools/decl_split_manifest.ts)：同步符号清单 `fnTypeOfBinding` → `resolveCalleeFnValue`。 | 语料 16 条：`E0346-N14`～`N19`、`E0346-P3`、`E0345-N384`～`N391`、`E0345-P100`；`exec_tests.ts` 扩展 8 种单文件形态 × 5 维静态矩阵与跨模块 `a.mk(1)()` 5 维校验（ok 102）。 |
| **第三组：`D306`（丢弃位标志下传）** | `ec93e580` | - [`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts) `:1778-1980`、`:2327`：保持导出 `check(dc, e, want, env, where)` 5 参数签名不变（内部委托 `checkWithDiscard`）；`ExprStmt` 传 `discarded = true`，`blockLits` 默认 `discarded = tailExpected === null`；沿 `checkNode`、`checkRules`、`checkRulesAt`、`checkShellRules` 仅向四壳（`if`/`match`/`catch`/`??`）块臂尾与表达式臂及 `OwnExpr` 透传 `discarded`，删除 `where !== "表达式语句"` 字符串比对；进入任何值位子表达式强制复位 `discarded = false`。 | 语料 7 条：`E0345-P101`、`E0345-P102`、`E0345-N392`～`N396`（含 3 条 FC-8 复位边界）；`exec_tests.ts` 新增 32 格 SOP §5 G2 ④ 控制流壳核查清单 + 异型丢弃/值位 + FC-8 复位测试（ok 104）。 |

### 第 0 步核对补充（5 条）逐项落实核查

| 补充条 | 要求 | 本单落地实证 |
| :--- | :--- | :--- |
| **#1 `D304` 所有权语料与变异** | 补 `p1`/`p2`/`p3`/`if is`/`m = m[0..1]` 反例与同层 `m; v = m` 正例，并加 1 刀 `bind:` 盖戳撤回变异 | 已补 `E0203-N47`（p1）、`E0202-N102`（p2）、`E0203-N48`（p3）、`E0203-N49`（`if is`）、`E0202-N103`（`m = m[0..1]`）、`E0325-P3`（同层先 `m` 后 `v = m` 及全场景）；撤回变异 `M1b` 使 `E0202-N102`、`E0203-N47`、`E0203-N48` 全回零诊断。 |
| **#2 `D304` 矩阵 1 补直入构造式/元组列** | 测 `W { f: s.get()? }`、`(s.get()?, 1)` 配 `drop a`；满足 SOP §4.3 顺修 `arenaDomainLocksOfExpr` 并确认 `jrt` 右值移入不提前释放 | 已在 `ownership_checker.ts:466-540` 补齐 `struct`/`seq`/`branch`/`coalesce` 域锁传播并补 `E0202-N104`；6 格（`slice_mut`/`slice_read`/`arena_str` × `struct`/`tuple`）加 `drop a` 均报 `E0202`，不加 `drop a` 均 `check` 零诊断且 `jrt` `PASS`（`exec_tests.ts` ok 103 显式验证右值移入 `W { f: s.get_mut()? }` 后 `KR` 与侧表未提前释放）。 |
| **#3 `D299` 入口分类口径** | `nullable_fn` 覆盖 `TypeNullable(TypeRef(..., TypeFn))`；`callable` 不收窄原 `TypeRef` 构造子集合 | `call_sig.ts:118-128` `classifyFnType`：`TypeRef` 任意构造子包 `TypeFn` 均归 `callable`；`TypeNullable` 剥一层别名与任意 `TypeRef` 后遇 `TypeFn` 均归 `nullable_fn`（覆盖 `heap? fn`、`gc? fn`、`(fn)?` 等）。 |
| **#4 `D299`/`D305` `p4` 语料与预测说明** | `h.x(4)`、`a[0](4)` 各补独立 `E0345` 反例；`impact-predict` 补 `not_callable` 边界句 | 已补 `E0345-N390`（`h.x(4)`）与 `E0345-N391`（`a[0](4)`）两个独立文件；`impact-predict` 已补充边界说明，且默认与 `--allow-vnext` 实测预测外变化均为 `0`。 |
| **#5 `D306` FC-8 复位边界** | 至少补“丢弃位 `if` 条件内含异型 `if`”、“丢弃位 `match` 守卫或被测值内含异型壳”反例 | 已补 3 个独立反例文件 `E0345-N394`（丢弃位 `if` 条件内异型 `if`）、`E0345-N395`（丢弃位 `match` 被测值内异型 `if`）、`E0345-N396`（丢弃位 `match` 守卫内异型 `if`），三者均报 `E0345`，并在 `exec_tests.ts` ok 104 锁定。 |

---

## 修法性质与补丁指标（SOP §4.1 & `patch_census`）

| 改动项 | 修法性质（SOP §4.1） | 理由 |
| :--- | :--- | :--- |
| `D304` `jrt.ts` `Runtime.copy` 候选 (a) + `ownership_checker` 局部守卫来源根、根覆写冻结与域锁传播 | **根本解决**（返工补齐完整前提后成立） | 首轮验收指出 `98d24041` 存在两处缺口：① `bind:` 令牌未接入 `frozenHit` 根冻结，叠加重赋值清锁致 `b09`/`b11` UAF 与 `b01`/`b05` 提前释 KR；② `arenaDomainLocksOfExpr` 的 `branch` 未用 `armTailExpr`、`seq` 未放开 `op === "??"` 致 `a08`/`a12` 未生效。返工提交 `b0810ede`、`279d3547` 将 `bind:` 令牌直接接入既有唯一根冻结入口 `frozenHit`（非下标覆写/整变量 `mut`/`own`/`drop` 报 `E0202`，与普通局部根同口径），并修通 `branch`/`??` 递归且嵌套传 `allowSingleObjGet = false` 保持单对象复制位不误挂锁；候选 (a) 的“派生视图活不过原守卫”静态前提自此闭环，零补丁豁免。 |
| `D305` + `D299` `call_sig.ts` `resolveCalleeFnValue` 唯一入口 + `p4` 语句位非函数调用修复 | **根本解决** | 删除 6 处分散路径与 `fnTypeOfBinding` 盲剥 `TypeNullable`，收口为单一类型分类入口，不按语法形态补分支；同步消除 `p4` `TyCoverageError` 内部崩溃，无新增 `TEMP`。 |
| `D306` `check.ts` `discarded` 显式布尔参数沿四壳与块尾下传 | **根本解决** | 彻底删除脆弱的 `where !== "表达式语句"` 字符串比对，保持导出 `check` 5 参数签名不变，四壳统一读结构性丢弃标志且在值位子表达式强制复位，零平行状态。 |

**`patch_census.py` 对比实测（`HEAD = aea075bf` 对照 `merge-base = cafdf7d6`）：**
- 合计：`S: 54 (+2)`、`F: 22 (0)`、`T: 7 (0)`、`R: 285 (-2)`、`W: 112 (0)`、`K: 38 (0)`、`G: 9 (0)`。
- 逐项说明：
  - **`R: -2`（净减）**：`verify/decl_check/call_sig.ts` `-1`（`22 → 21`）、`verify/decl_check/check.ts` `-1`（`38 → 37`），来自合并非函数/可空调用分支与清理旧补丁注释；
  - **`S: +2`（仅 `verify/ownership_checker.ts` `14 → 16`）**：来自 Q1 选 A 扩修与第 0 步补充 #2 在 `arenaDomainLocksOfExpr`（`struct`/`seq`/`branch` 递归收集域锁）及 `blockExit`/`absorbDest`/`rejectSameRootValue` 对 `parseArenaGuardBind` 局部守卫令牌的分派分支，属新增结构性规则检查而非临时补丁；其余所有文件与指标均为 `0` 增减。

---

## 失败关闭防线核查（FC-1 ～ FC-9）

| 编号 | 落地位置（`file:line`） | 提交态实证 |
| :--- | :--- | :--- |
| **FC-1** | `compiler/runtime/jrt.ts:2166-2172` | `case "guard"` 仅对 `v.chan === "arena"` 产出非拥有视图/内层拷贝；非 Arena guard 维持原样，E18/E21/E22/E23/E24 全绿，撤回 `M1a` 转红。 |
| **FC-2** | `compiler/runtime/jrt.ts:1345-1373`、`compiler/runtime/arena_rt.ts:1262-1295` | 既有 `KR` 与侧表断言完整保留；`E0325-P3`、`H08` 与矩阵 1 全部 81 格零违例。 |
| **FC-3** | `compiler/src/verify/arena/arena_ownership.ts:35-84`、`compiler/src/verify/ownership_checker.ts:466-548,1082-1097,1413-1415,1464-1484,1621,1671-1683,1873-1890,2465-2500,2684-2690,2753-2756,3254` | `p1`/`p3`/`E0203-N49` 报 `E0203`、`p2`/`E0202-N103`/`E0202-N104` 报 `E0202`；返工接入 `frozenHit` 根冻结后 `b01`/`b05`/`b09`/`b11`/`E0202-N105`～`N106` 均报 `E0202` 且 `a06`/`a10`/`E0202-P29`/`E0325-P3` 合法放行；修正 `arenaDomainLocksOfExpr` `branch`（`armTailExpr` + `fallthrough`）与 `seq`（`op === "??"`）且嵌套传 `allowSingleObjGet = false` 后 `a08`/`a12`/`E0202-N107`～`N108` 报 `E0202` 且 `AL/copy/coalesce_get_drop`（E18/E29）不误锁；撤回 `M1b`、`M1c`、`M1d` 全部转红；E41 75/75 全绿。 |
| **FC-4** | `compiler/src/verify/decl_check/call_sig.ts:114-136,177-224`、`compiler/src/verify/decl_check/check.ts:1286-1297` | 全部 9 种形态未窄化 `heap? fn` / `(fn)?` 均报 `E0345`；`E0345-N384`～`N389` 通过；撤回 `M2b` 使 `E0345-N384`～`N387` 归零。 |
| **FC-5** | `compiler/src/verify/decl_check/call_sig.ts:185-210` | `FieldExpr` 先读 `env.get(placeKey(c))` 再查 `fieldDeclTyOf`，放行 `if h.f != null { h.f(4) }` 与 `if a.b.f != null { a.b.f(4) }`（`E0345-P100`）；`handle`/`arena` 闭集与 `TypeTuple`（`D300`）不受干扰。 |
| **FC-6** | `compiler/src/verify/decl_check/call_sig.ts:230-241,1470-1495` | `userCallee` 对任意 `resolveCalleeFnValue(...).kind === "callable"` 返回 `true`；`H09` 与 `E0346-N14`～`N19` 均报 `E0346`；撤回 `M2a` 使 `E0346-N14` 归零。 |
| **FC-7** | `compiler/src/verify/decl_check/check.ts:1286-1305` | 仅在 `sig === null` 时判 `nullable_fn` / `not_callable` 报 `E0345`；`p4`、`E0345-N390`、`E0345-N391` 均报 `E0345`（零崩溃），`library/builtin/arena.jni` 与 `slots.jni` 零误伤。 |
| **FC-8** | `compiler/src/verify/decl_check/check.ts:1778-1980,2327` | 仅 `ExprStmt` 与丢弃位 `blockLits` 置 `discarded = true`，沿四壳臂与 `OwnExpr` 传播，值位子表达式复位 `false`；`E0345-N394`～`N396` 报 `E0345`，`E0345-P101`～`P102` 与 `p5` 放行；撤回 `M3a` 使 `E0345-P102` 转红。 |
| **FC-9** | `compiler/src/verify/decl_check/check.ts:1800-1885` | `where !== "表达式语句"` 已清零；`H10`（5/5 `E0345`）、`H13`（7/7 `E0313`/`E0345`）与 `E0345-N392`～`N393` 全部维持拒绝；撤回 `M3b` 使 `E0345-N382` 与 `H13/s3a`、`s3b` 归零。 |

---

## 修后正交矩阵与复现件实测

1. **复现件与第 0 步探针（`HEAD = aea075bf` 实测）：**
   - `H08_d304_arena_guard_rebind.jn`：`check` 零诊断，`run --fn good` → **`✓ good：pass`**（基线 `DOUBLE_DROP` → 修后通过）。
   - `H09_d305_fnvalue_call_arity.jn`：`check` 报 **`E0346_ARG_COUNT_MISMATCH`**（基线零诊断 → 修后拒绝）。
   - `H14_stmt_shell_discard/stmt_1..3.jn`：3/3 均 **`check` 零诊断通过**（基线 `E0345` → 修后放行）。
   - `p1`（`out = m`）：报 **`E0203`**；`p2`（块尾流出 `m`）：报 **`E0202`**；`p3`（`out = m[0..2]`）：报 **`E0203`**；`p4`（语句位 `h.x(4)` / `a[0](4)`）：报 **`E0345`**（不再 `TyCoverageError` 崩溃）；`p5`（`void` 函数体尾与嵌套丢弃位）：**零诊断通过**。
   - G-41 回归保护：`H10_shell_arm_family` 5/5 仍报 `E0345`；`H13_shell_container_arm` 7/7 仍报 `E0313` / `E0345`。
2. **修后矩阵 1（`D304`，75 格 + 6 格直入构造式/元组 = 81 格）：**
   - 原 75 格（5 类守卫 × 5 种复制途径 × 3 种作用域）：基线 30 格 `DOUBLE_DROP` 全部转绿，**75 / 75 均 `check` 零诊断且 `jrt` `PASS`**；
   - 新增 6 格（`slice_mut` / `slice_read` / `arena_str` × 直入 `W { f: s.get()? }` / `(s.get()?, 1)`）：配 `drop a` **6 / 6 报 `E0202`**，不配 `drop a` **6 / 6 `check` 零诊断且 `jrt` `PASS`**。
3. **修后矩阵 2（`D305` + `D299`，9 形态 × 5 维 + 元组参照行 = 50 格，固化于 `exec_tests.ts` ok 102 + 跨模块单测）：**
   - 9 种目标形态（局部绑定 / 形参 / 结构体字段 / 嵌套字段 / 下标 / 调用结果 / 模块限定 `a.mk(1)()` / 括号 / 方法返回闭包）× 5 维（少传 `E0346` / 多传 `E0346` / 类型不符 `E0345` / 可空未窄化 `E0345` / 窄化后零诊断）：基线 17 格漏报（`D305` 8 格 + `D299` 9 格）全部转绿，**45 / 45 符合预期**；
   - 元组分量参照行 `t.p0(...)`：5 / 5 保持既有 `E0339`（`D300`，按交接单未碰）。
4. **修后矩阵 3（`D306`，80 格 + 32 格 SOP §5 G2 ④ 控制流壳清单 + 3 格 FC-8 复位边界，固化于 `exec_tests.ts` ok 104）：**
   - 原 80 格（4 壳 × 5 位置 × 4 臂型）：基线 14 格丢弃位误报（`if` 6、`match` 6、`catch` 嵌套 2）全部转零诊断，**80 / 80 符合预期**（值位异型 16/16 均维持 `E0345`）；
   - SOP §5 G2 ④ 32 格控制流壳正交核查清单（4 壳 × 2 位置 × 2 臂类 × 2 字面量来源）+ 3 格 FC-8 复位边界（`if` 条件、`match` 被测值、`match` 守卫内含异型壳）：**全绿**。

---

## 撤回变异实测（6 / 6 转红，基于导出副本 `HEAD = aea075bf`）

| 编号 | 归属 | 撤回操作 | 目标探针 / 语料 | 实测结果 |
| :--- | :--- | :--- | :--- | :--- |
| **M1a** | `D304` (`jrt`) | 撤回 `jrt.ts:2169` `Runtime.copy` 的 `v.chan === "arena"` 分支 | `E0325-P3.jn --fn main`、`H08_d304_arena_guard_rebind.jn --fn good` | **转红**：两者均回到 `violation [DOUBLE_DROP] guard（arena_slice_mut）被重复析构` |
| **M1b** | `D304` (`ownership`) | 撤回 `arena_ownership.ts:50` `stampArenaGuardOrigin` 盖戳（直接 `return`） | `E0202-N102.jn`、`E0203-N47.jn`、`E0203-N48.jn` | **转红**：3/3 均从 `E0202`/`E0203` 退回零诊断（`rc=0, codes=[]`） |
| **M2a** | `D305` | 撤回 `call_sig.ts` `userCallee` 的 `resolveCalleeFnValue(...).kind === "callable"` 返回 `true` | `E0346-N14.jn`（`a[0]()` 少传） | **转红**：从 `E0346` 退回零诊断（`rc=0, codes=[]`） |
| **M2b** | `D299` | 撤回 `call_sig.ts:126` `classifyFnType` 的 `nullable_fn` 分类（改回放行 `callable`） | `E0345-N384.jn`、`E0345-N385.jn`、`E0345-N386.jn`、`E0345-N387.jn` | **转红**：4/4 均从 `E0345` 退回零诊断（`rc=0, codes=[]`） |
| **M3a** | `D306` | 撤回 `check.ts:2327` `ExprStmt` 的 `discarded = true` 传入（改为 `false`） | `E0345-P102.jn`（嵌套丢弃位正例） | **转红**：正例误报 `E0345_TYPE_MISMATCH`（`rc=1`） |
| **M3b** | `D306` | 撤回 `check.ts:1800` `checkShellRules` 的 `!discarded` 判值位合流失败关闭（改为 `false`） | `E0345-N382.jn`、`H13/s3a_tuple_float_into_i64.jn`、`H13/s3b_tuple_int_into_bool.jn`、`E0345-N378`～`N379` | **转红**：`E0345-N382`、`H13/s3a`、`H13/s3b` 均退回零诊断（`rc=0, codes=[]`），`N378`～`N379` 的 `E0345` 消失 |

---

## 提交态 G4 门禁实测（`HEAD = aea075bf`，导出副本执行）

1. **`regress.ts` + `regress.ts --catalog`：**
   - **41 / 41 项通过**（总耗时 203.2s）；`--catalog` 出处 **309 个 ID**、清单 **309 个 ID**，一致。
   - 四个 `*-check` 全绿：E1 `grammar-check`、E2 `diag-check`（144 码 / 28 别名 / 26 panic）、E3 `attr-check`（11 属性）、E26 `builtin-check`（56 类 / 3 错误 / 50 常量 / 352 方法）。
   - E16 规范语料：**2540 条**（`run 2511/2511 通过`；`gap 25`；`known 4`）。
   - E19 类型检查：**`tsc 0 错误`**；E20 参考执行：**`104 passed`**。
   - E23 参考执行·差分：接受且干净 `498`、接受但未验证 `198`、**健全性缺陷 `0（内存）/ 0（类型）`**。
   - E24 差分模糊：接受 `104`（干净 `69`、未验证 `35`）、**健全性缺陷 `0（内存）/ 0（类型）`**。
   - E27/E28/E29/E36/E37/E38/E39/E40/E41 全部通过（E36 写入冲突 `0`；E37 15/15 模块级状态一致；E41 Arena 差分 75/75 分歧 `0`）。
2. **本批次 `fuzz --n 3000 --seed 719674000`：**
   - 已新建本批次种子表 [`docs/orchestrator/batches/B-20261127-wave1-tail-mines/fuzz_seeds.json`](../../orchestrator/batches/B-20261127-wave1-tail-mines/fuzz_seeds.json)（号段 `[719674000, 719675000)`，登记 `719674000`、`phase: "IMPLEMENTING"`，未改全局 `docs/tests/fuzz_seeds.json`）。
   - 实测：语料种子 `2250`，变异体 `2070`（跳过 `930`），参考执行累计 `191008` 步，变异后不可达语句变多 `0`，接受 `325`（干净 `242`、未验证 `83`），**健全性缺陷 `0（内存）/ 0（类型）`**，拒绝 `1745`（疑似误拒率 `44.5%`）。
3. **`impact_scan.ts`（对照 `merge-base = cafdf7d6`，两遍均在导出副本实测）：**
   - **默认模式**：当前树 `5950` 个，可比 `5915` 个，只在当前有 `35` 个（30 条新增语料 + 5 条第 0 步探针）；相同 `5911`，新增拒绝 **`1`**（`H09_d305_fnvalue_call_arity.jn` → `E0346`），新增接受 **`3`**（`H14_stmt_shell_discard/stmt_1..3.jn` → 零诊断），其他诊断变化 **`0`**，**预测外变化 `0`**。
   - **`--allow-vnext` 模式**：可比 `5915` 个；相同 `5911`，新增拒绝 **`1`**（`H09`），新增接受 **`3`**（`H14/stmt_1..3`），其他诊断变化 **`0`**，**预测外变化 `0`**。
   - `library/` 与 `benchmarks/` 在两种模式下均 **`0` 变化**。
4. **台账更新：** [`docs/ledger/compiler.md`](../../ledger/compiler.md) 已将 `D299`、`D304`、`D305`、`D306` 总览状态更新为“待验收”，并在对应详情卡片 `- **状态轨迹**：` 末尾追加 `→ **已修，待独立验收**`。

---

---

## 返工轮修复记录与提交态复测（2026-11-27，提交 `b0810ede`、`279d3547`）

### 返工修复表（实施 SOP §4）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增语料与结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 首轮验收 §4.1：`b09`/`b11` 重赋值清锁放行 `drop a` 报 `[UAF]`，`b01`/`b05` 提前析构守卫释放 KR | `D304` 守卫宿主根未接入冻结判定（`bind:` 仅接入块出口/吸收/同根写回，缺根冻结） | 所有可能覆写/销毁局部 arena 守卫宿主槽的操作：`checkAssign` 整变量/字段覆写（`!st.indexed`）、`checkFrozen` 整变量 `mut` 出借（`!path.indexed`）、`consumeMove` 整变量 `own`/`drop`（`!path.indexed`）；同时排除单元素下标 `m[0] = v` / `mut m[0]`（不覆写守卫槽本身，交 `next/04 §4.2` 运行期检查点）与宿主自身（`cand !== b`） | 在唯一冻结判定入口 `ownership_checker.ts:2465` `frozenHit(b, path, indexed)` 接入 `parseArenaGuardBind(t)`（`!indexed && cand !== b && cand.state === "alive"` 命中即返 `cand.name` 报 `E0202`），三处调用方传入 `indexed` | **根本**（规则唯一定义处 `frozenHit`，零新增平行表或按写法特判） | `E0202-N105`（`b09` 形态）、`E0202-N106`（`b05` 形态）、`E0202-P29`（`a06` 正例，`mode: run`）；**已关闭** |
| 首轮验收 §4.2：`a08`（分支块尾构造式）与 `a12`（`s.get_opt() ?? base.as_slice()`）域锁递归未生效 | `arenaDomainLocksOfExpr` 未对齐 BorrowCfg 表示（块臂包在 `block` 里须走 `armTailExpr`，非发散 `??` 降为 `seq { op: "??" }`）；且嵌套递归不得传 `allowSingleObjGet = true` 误伤单对象复制位 `opt ?? p.get()?` | `if`/`match` 块臂与表达式臂、`catch`（`fallthrough` 走 `e.cond`）、发散 `??`（`coalesce`）与非发散 `??`（`seq` `op === "??"`）；单对象 `p.get()?` 复制位统一传 `allowSingleObjGet = false`（`next/04 §4.2` 附录 F E-m1，`s.get_opt()` 在 `next/04 §4.2` L367/L393 明确入 `active_slice_reads` + 持 `KR` 且同函数禁 `drop` 报 `E0202`，无需另登缺口台账） | `ownership_checker.ts:507-548`：`branch` 改调 `armTailExpr(arm)` + `if (e.fallthrough)` 查 `e.cond`；`seq` 放开 `e.op === "??"`；`coalesce`/`seq`/`branch` 递归均传 `allowSingleObjGet = false` | **根本**（对齐 `originOf` 的唯一 BorrowCfg 遍历口径，E18/E29 零误锁） | `E0202-N107`（`a08` 形态）、`E0202-N108`（`a12` 形态）；**已关闭** |

### 返工新增撤回变异（基于导出副本 `HEAD = 279d3547`，2 / 2 转红）

| 编号 | 撤回操作 | 目标语料 | 实测结果 |
| :--- | :--- | :--- | :--- |
| **M1c** | 撤回 `ownership_checker.ts:2474` `frozenHit` 的 `bind:` 根冻结分支（置 `false &&`） | `E0202-N105.jn`（`check` 与 `run --fn bad`）、`E0202-N106.jn` | **转红**：`N105` 与 `N106` 均退回零诊断（`rc=0, codes=[]`），`N105 --fn bad` 运行报 `violation [UAF] Arena 切片视图所属底层块 #1 已释放` |
| **M1d** | 撤回 `ownership_checker.ts:528-542` `arenaDomainLocksOfExpr` 的 `op === "??"` 与 `armTailExpr` | `E0202-N107.jn`（`a08`）、`E0202-N108.jn`（`a12`） | **转红**：`N107` 与 `N108` 均退回零诊断（`rc=0, codes=[]`） |

### 返工提交态实测汇总（`HEAD = 279d3547`，导出副本执行）

- **`run_probes.sh`（25 条独立验收留出探针）：** **25 / 25 全部符合预期**——`a06` 零诊断且 `✓ drv：pass`、`a08` `E0202×1`、`a10` 零诊断且 `✓ drv：pass`、`a12` `E0202×1`、`b01` `E0202×1 W0306×1`、`b05` `E0202×1`、`b06` `E0202×1`、`b09` `E0202×2`、`b11` `E0202×2`；`F_fnval` 与 `S_discard` 全部维持预期。
- **`regress.ts` + `regress.ts --catalog`：** **41 / 41 项通过**（总耗时 201.2s），`--catalog` **309 / 309 一致**；其中 E16 规范语料 **2545 条（`run 2516/2516 通过`）**，E18 参考执行运行时 **`97 passed`**，E19 类型检查 **`tsc 0 错误`**，E20 参考执行 **`104 passed`**，E23 差分（接受且干净 `499`）与 E24 差分模糊（接受 `110`）**健全性缺陷均为 `0（内存）/ 0（类型）`**，E29 规则矩阵 **960 组合 0 异常**（含 `AL/copy/coalesce_get_drop`、`AL/copy/get_opt_drop`），E41 Arena 检查消除差分 **75 例分歧 0**。
- **返工新种子 `fuzz --n 3000 --seed 719674002`：** 已追加登记至本批次 [`fuzz_seeds.json`](../../orchestrator/batches/B-20261127-wave1-tail-mines/fuzz_seeds.json)（`phase: "IMPLEMENTING"`，未改全局表）；实测语料种子 `2255`，变异体 `2074`（跳过 `926`），累计 `485553` 步，不可达语句变多 `0`，接受 `327`（干净 `232`、未验证 `95`），**健全性缺陷 `0（内存）/ 0（类型）`**，拒绝 `1747`（疑似误拒率 `47.8%`）。
- **`patch_census.py`（`279d3547` 对照 `merge-base = 90396617`）：** 合计 `S: 54 (+2)`（`ownership_checker.ts 16 (+2)`）、`R: 285 (-2)`、`F/T/W/K/G` 全 `0` 增减（返工相对首轮 **零净增**）。
- **`impact_scan.ts`（默认与 `--allow-vnext` 两遍，对照 `merge-base = 90396617`）：** 可比 `5915` 个文件，相同 `5911`，新增拒绝 `1`（`H09`），新增接受 `3`（`H14/stmt_1..3`），其他变化 `0`，**预测外变化 `0`**。

---

## 没做 / 交接

- 按交接单范围未碰 `D300`（元组分量闭包调用 `t.p0()` 报 `E0339`）、`D298`、`jrt` 的 `eq()`/`binop()`，未改语言规范、诊断码与文法。
- 后续独立验收线可直接复核提交 `98d24041`、`2d399b61`、`ec93e580`、`aea075bf` 及文档收口提交，重点核查：① 导出副本上 `D304` 81 格与 `p1`/`p2`/`p3`/`E0202-N104`；② `D305`+`D299` 唯一入口覆盖 `heap? fn`/`(fn)?`、`p4` 与 `@builtin` 同名字段/方法；③ `D306` 嵌套丢弃位与 FC-8 复位边界；④ 从本批次号段 `[719674000, 719675000)` 取下一号 `719674001` 跑独立验收 fuzz。

---

## 需留意事项（告知）

1. **Q1 扩单同修 `ownership_checker` Arena 守卫跨块逃逸 UAF（🔴 Major，基线既有）**：实测探针 `p1`/`p2`/`p3` 及 `if s.get_opt() is some(m)` 在 `origin/develop`（`cafdf7d6`）均零诊断并在 `jrt` 报 `[UAF]`；按 Q1 选 A 已并入本单与 `D304` 一次根治，无需另登延迟台账。
2. **D299 报码口径补记**：按 Q1 选 A 确认未窄化可空函数值与非函数值调用统一报 `E0345`（本单不改规范，`core/01 §1.4` 第 1 条与 `next/08` `E0345` 卡片正文可留待后续常规规范维护补写“调用位置”字样）。
3. **SOP §4.3 同触点连带修复项（语句位非函数调用崩溃 `p4`）**：基线在语句位调用非函数字段 `h.x(4)` 或非函数下标 `a[0](4)` 时抛 `TyCoverageError` 内部崩溃；收口函数值调用检查唯一入口后自然在 `checkRulesAt` 报 `E0345`（代码量净减，零规范争议，随本单关闭）。
4. **既有 `D300` 确认未碰**：矩阵 2 参照行 `t.p0(...)` 实测 5/5 格命中既有 `E0339`（`D300`），按交接单范围不修。
5. **D306 矩阵另照出 `void` 函数体尾 `if`/`catch` 误报 `E0345`（`p5`）**：丢弃位显式布尔参数方案一并覆盖全部 10 类语句块尾且不改导出 `check` 签名。

---

## 流程摩擦

无。
