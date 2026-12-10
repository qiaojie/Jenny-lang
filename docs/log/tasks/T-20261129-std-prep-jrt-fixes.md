# T-20261129-std-prep-jrt-fixes：`jrt` / 代码生成三处缺口——`arena str` 读出值判等（`D321`）、`arena` 族泛型实参字典（`D322`）、蓝图测试 `=> err(E.Variant)`（`D323`）

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261129-std-prep-jrt-fixes.md) · [Phase 1.0 `std` 计划 §3 B-2～B-4](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) · [台账 `D321`](../../ledger/compiler.md#d321) / [`D322`](../../ledger/compiler.md#d322) / [`D323`](../../ledger/compiler.md#d323)
- **分支和起点：** `orch/T-20261129-std-prep-jrt-fixes`，基准 `HEAD` `4c5bf11b`（`origin/develop` `395aa38a`）；首轮代码提交 `6132f759`，返工测试补锁提交 `44d9f4b6`

---

## 0. 第 0 步设计卡

### 0.1 现行规范依据（不改规范）

1. **`D321`（`arena str` / `arena []T` / `arena(mut) []T` 读出视图与判等）**：
   - [`next/04 §4.1`、`§4.2`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)（L325–350、L357–399）：`s.get()?`、`s.get_opt()`、`@safe *s` 与 `s.get_mut()?` 产出 `str` / `[]T` 视图并登记 `active_slice_reads` + 持域读者计数 `KR`，离开词法作用域时释放；单对象借用登记 `active_reads`/`active_muts` + `KR`。
   - [`next/04 §6.5`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)（L549–556）与 [`§6.6`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)（L562–572）：`arena str` / `arena []T` 胖指针本身按 C15 规范化比较身份，**按内容比较须写 `p.get()? == t.get()?` / `*p == *t`**；读取出的视图是普通 `str` / `[]T`，存活期内持 `KR`。
   - [`core/01 §1.4`、`§3`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 与 B2a/B2b 跨族收紧（[`T-20261127-jrt-strict-eq-binop`](../../handoff/T-20261127-jrt-strict-eq-binop.md)、[`T-20261128-jrt-slot-family-tags`](../../handoff/T-20261128-jrt-slot-family-tags.md)）：`str` 与 `literal`/`str` 同属文本族（`isText`），`[]T` 与 `[]T` 同属切片视图族（`isView && sb === null`），跨族比较（如 `str == i64`、`str == []i64`、显式 `borrow T` guard 与值比较）必须继续报 `TypeConfusion`（`illtyped`）。
2. **`D322`（`arena` 族泛型类型实参字典）**：
   - [`next/04 §1.2`、`§6.5`、`§6.6`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) 与 [`library/builtin/arena.jni`](../../../library/builtin/arena.jni)（L12–16、L73–164）：`arena T`、`arena(mut) T`（64 位 16B / 对齐 8B）、`arena str`、`arena []T`、`arena(mut) []T`（64 位 24B / 对齐 8B）均满足 `TrivialCopy ∧ ¬NeedsDrop ∧ ¬IsView ∧ ArenaStorable`，实现 `Eq` 与 `Clone`，可作为 `Vec<T>`、`SlotBuf<T>`、泛型结构体/枚举与泛型函数的 `NonView` / `Boxable` 类型实参。
   - [`compiler/src/sema/type_id.ts`](../../../compiler/src/sema/type_id.ts)（L431–446、L700–703）：静态布局 `evalLayout` 与 `canonicalTypeParts` 已完整覆盖 `arena` 族全部形态。
3. **`D323`（蓝图测试 `=> err(E.Variant)` 与 `=> err(E)`）**：
   - [`surface/02 §2`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)（L65）：`jenny_test` 围栏支持单行断言 `<expr> => <expected>` / `<expr> => err(E.Variant)`；[`§5`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)（L206、L212）将 `RingBuffer.with_capacity(0) => err(RingError.InvalidCapacity)` 与 `is err(RingError.BufferFull)` 并列作为同口径断言。
   - [`next/00` 附录 A `BlueprintTest`、`§844`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)（L803、L844）：保留 `<expr> => err(E)`（只写错误类型，最外层错误类型为 `E` 即成立）。
   - [`core/04 §2.3`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)：含 `String` 或 `parent` 链的错误值属拥有资源，断言结束必须正常析构，不得泄漏。

---

### 0.2 触点扫描、检索口径与流水线核对（零新增平行状态表）

按 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 逐阶段核对：

| 流水线阶段 | 本单是否修改 | 下游消费与平行状态核对 |
| :--- | :---: | :--- |
| 1. 前端解析与门禁（`frontend/`） | 不改 | 零改动（`rd_parser.ts:356–379` `parseBlueprintAssertTail` 已将 `err(TypePath)` 完整解析为 `BlueprintAssert.errorType: TypeName`） |
| 2. Core 去糖与名字解析（`core/`、`resolve/`） | 不改 | 零改动（`resolver.ts:929–930` 已通过 `walkChildren` 对用户 `BlueprintAssert.errorType` 写入 `declKey` / `declSegs`；不改 AST 字段或 `NON_CHILD_KEYS`） |
| 3. 类型、所有权与证明（`verify/`） | 不改 | 零改动（静态诊断零变化；`err(...)` 操作数静态校验缺口已领号登记为 [`G-47`](../../ledger/spec_gap_ledger.md)，本单不新增诊断） |
| 4. 参考后端与运行时（`runtime/jrt.ts`、`backend/js/gen.ts`） | **修改** | 不新增模块级可变状态（E37 15/15 不变）、不新增旁注表或第二套判定逻辑：① `D321` 统一收口于 `jrt.ts` 唯一私有方法 `unwrapArenaGuard`；② `D322` 在 `gen.ts` `dictCode` 补放 `r.ctor === "arena"` 并对齐 `jrt.ts` 字典存储类/布局查询；③ `D323` 在 `gen.ts` `emitAssert` 经 `variantPathOf` 复用 `this.pat(...)` + `rt.match(...)` 与 `is err(...)` 同源判定，并用 `this.gplace(...)` 消除拥有错误载荷泄漏 |
| 5. 测试与门禁（`tests/runtime/jrt_tests.ts`、`tests/runtime/exec_tests.ts`） | **修改** | 新增 `D321`/`D322`/`D323` 回归用例（全部正例前置 `jenny check` 零诊断校验），在 `exec_tests.ts:2498` `tsDictKeyOf` 同构单测补齐 5 种 `arena` 形态 |

**实际检索目录与关键词/正则（供验收线同口径复核）：**
- 检索目录：`compiler/runtime/`、`compiler/src/backend/js/`、`compiler/src/resolve/`、`compiler/src/verify/`、`compiler/src/sema/`、`compiler/tests/`、`library/`、`benchmarks/`
- 命令 1（`D321` 全部 `guard` / `isGuard` / `this.val(` 消费点）：
  - `grep -n '"guard"' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts compiler/src/backend/js/gen.ts compiler/src/backend/js/run.ts`
  - `grep -n 'isGuard\|isArenaGuard\|arenaGuardAt' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts compiler/src/backend/js/gen.ts`
  - `grep -n 'this\.val(' compiler/runtime/jrt.ts`
- 命令 2（`D322` 全部字典生成与消费点）：
  - `grep -n -E 'dictCode|dictTmpl|tsDictKeyOf|ctorDicts|dictOfInst|dictOfType|dictSlotTy|nameStorage|valueStorage|valueTypeName|layoutOfName|defaultOfType' compiler/src/backend/js/gen.ts compiler/runtime/jrt.ts`
- 命令 3（`D323` 全部 `BlueprintAssert`、`emitAssert`、`errType`、`variantPathOf` 与全仓 `=> err(`）：
  - `grep -n 'BlueprintAssert' compiler/src/ -r`
  - `grep -n 'errType\|emitAssert\|variantPathOf' compiler/src/backend/js/gen.ts compiler/src/backend/js/run.ts compiler/src/verify/type_names.ts`
  - `grep -n '=> err(' compiler/tests/ benchmarks/ library/ -r`

---

### 0.3 三处触点清单与根因设计

#### 1. `D321`：`ArenaGuardV` 唯一解包入口与 `jrt.ts` 全消费点清点

- **问题根因**：
  - `arena str` / `arena []T` / `arena(mut) []T` 经 `s.get()?`、`s.get_opt()`、`@safe *s`、`s.get_mut()?` 产出隐式守卫 `ArenaGuardV { k: "guard", chan: "arena", view: View, ... }`（`arena_rt.ts:1085–1099`、`1152–1166`）。
  - 局部绑定槽直接保存该 `ArenaGuardV` 并在作用域退出时由 `dropGuard` 释放 `KR` 与 `active_slice_reads`；与单对象 `ArenaGuardV`（`v.view === null`，`jrt.ts:5964` `place(c)` 直接返回 `v.at`）不同，切片/串守卫因 `v.view !== null`，`place(c)` 返回 `Loc(c)`，导致 `this.val(Loc(c), site)` 读出 `ArenaGuardV` 本身。
  - `deref(v, site)`（`jrt.ts:2299–2307`）已经会解开 `ArenaGuardV` 并校验 `arenaChunk.freed`，但 `eq(a0, b0, site)`（`jrt.ts:3945–3946`）为防自动解引用 `box`/`gc`/`handle`/`borrow` 故意不调 `deref`，只调了 `this.val(...)`，因此 `ArenaGuardV` 落入 `eq()` L4029 报 `TypeConfusion: jrt：跨族比较 guard == str / guard == view / guard == guard`。
- **为何不能直接改 `val()`**：
  - 经全文件 `this.val(` 审计，以下入口**必须拿到未解包的 `GuardV` 本身**以取 `v.at` 位置引用或守卫元信息：
    - `arenaGuardAt`（`jrt.ts:1311`）：`isArenaGuard(d) ? (d.view ?? d.at) : g`——若 `val()` 把单对象 `ArenaGuardV` 解成值而非 `Loc`，会破坏 `f(mut *p)` / `p.m()` 的位置传递；
    - `call`（`jrt.ts:4871,4913`）与 `callForType`（`jrt.ts:4976,5007`）：`isGuard(v0) ? v0.at : recvPlace`；
    - `copy`（`jrt.ts:2763`）、`dropValue`（`jrt.ts:2910`）、`retBinding`（`jrt.ts:3484`）、`storage`（`jrt.ts:5986`）、`place`（`jrt.ts:5964`）、`bindPayload`（`jrt.ts:6028`）均操作槽内原值/资源句柄，保持原样。
- **唯一解包入口（`compiler/runtime/jrt.ts`）**：
  - 在 `Runtime` 新增唯一私有方法 `unwrapArenaGuard(v: Value, site: string): Value`：
    - **仅匹配** `isArenaGuard(v)`（即 `v.k === "guard" && v.chan === "arena"`）；**绝不解包** `HandleGuardV`（`chan: "handle"`）、`FenceGuardV`（`chan: "fence"`）、`ArenaPtrV`、`Box`、`GcRefV`、`GcWeakV`；
    - 先校验 `if (!v.res.live) throw new Violation("UAF", ...)`（守卫已释放必拦）；
    - 若 `v.view !== null`：校验 `v.view.arenaChunk?.freed`（已释放报 `Violation("UAF")`），返回 `v.view`；
    - 否则（单对象 `v.view === null`）：返回 `this.lread(v.at, site)`（照常执行 `checkLoc` 代际校验）；
    - 只读取值、**不修改槽位、不提前释放 `KR` 与侧表**，作用域退出仍经 `dropGuard` → `dropArenaGuard` 正常释放。
  - **全部消费点收口清点（`jrt.ts`）**：

| 消费点（`jrt.ts` 基线行号） | 现行取值方式 | 本单处理 | 覆盖的语言构造 |
| :--- | :--- | :--- | :--- |
| `deref`（`:2299–2307`） | 内联 `v.chan === "arena" && v.view !== null`（漏 `!v.res.live`） | 改调 `this.unwrapArenaGuard(v, site)`（消除重复逻辑并补 `!v.res.live`） | `binop`（`+`/`<`/`<=`/`>`/`>=`）、`unop`、`valCmp`、`valHash`、`text`、`asStr`、`len`、`index`、`slice`、`call`、`callForType`、`field`、`iterView` |
| `eq`（`:3945–3946`） | `this.val(a0)` / `this.val(b0)`（未解包） | 改为 `this.unwrapArenaGuard(this.val(a0, site), site)`（两侧同） | `==`、`!=`、`g.eq(...)`、`match` 字面量模式、`g is "..."`、`o == "..."`（`str?`）、`arena str` / `arena []T` / `arena(mut) []T` 全部判等 |
| `binopForType`（`:3892–3893,3907–3908`） | `this.val(a0)` / `this.val(b0)` | 经 `unwrapArenaGuard` | 类型集泛型内 `==`/`!=`/算术收到 `ArenaGuardV` |
| `unopForType`（`:3933`） | `this.val(a0)` | 经 `unwrapArenaGuard` | 类型集泛型内一元运算收到 `ArenaGuardV` |
| `ltVal`（`:5070–5071`） | `this.val(a0)` / `this.val(b0)` | 经 `unwrapArenaGuard` | `Range.is_empty`/`contains` 等比较收到浮点 `ArenaGuardV` |
| `truth`（`:3716`） | `this.val(v)` | 经 `unwrapArenaGuard` | `if` / `while` 条件收到 `arena bool` 守卫 |
| `cast`（`:6188`） | `this.val(v0)` | 经 `unwrapArenaGuard` | `.as<T>()` / `.try_as<T>()` 收到标量 `ArenaGuardV` |
| `valClone`（`:5142`） | `this.val(v)` | 经 `unwrapArenaGuard` | `.clone()` 收到单对象 `ArenaGuardV` |
| `builtin` `isArenaPtr` `case "eq"`（`:5314`） | `this.val(a0)` | 经 `unwrapArenaGuard` | `p.eq(q)` 中右参来自 `arena (arena T)` 读守卫（仍严查 `isArenaPtr(rhs) \|\| rhs === null`，不放行视图） |
| `matchAt` `case "lit"`（`:6052`） | 调 `this.eq(v, pat.v, site)` | 自动覆盖（无额外改动） | `match g { "item" -> ... }`、`g is "item"` |
| `builtin` 通用 `eq`/`cmp`/`hash`/`clone`（`:5384–5395`） | 调 `this.eq`/`valCmp`/`valHash`/`valClone` | 自动覆盖（无额外改动） | `g.eq("item")`、`g.cmp("z")`、`g.hash()` |

#### 2. `D322`：`arena` 族泛型实参字典发射与消费点清点

- **问题根因**：
  - `compiler/src/backend/js/gen.ts:4307–4315` `dictCode` 的 `TypeRef` 分支写着：
    `if (r.ctor !== "heap" && r.ctor !== "handle" && r.ctor !== "borrow" && r.ctor !== "gc") return null;`
    唯独漏列 `"arena"`。因此 `ctorDicts`（L4488）与 `callDicts` 对 `arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 全部返回 `null` 并抛 `Unrunnable`。
- **代码生成与运行时全链路触点核对**：

| 触点（文件:行号） | 现状 | 本单改动 |
| :--- | :--- | :--- |
| `gen.ts:4310` `dictCode` `case "TypeRef"` | 白名单缺 `"arena"`，返回 `null` | 放行 `r.ctor === "arena"`；`head` 为 `"arena"` / `"arena(mut)"`，发 `rt.dictOfInst(head, [inn], st, allowed, null, dictTmpl(r, null))` |
| `gen.ts:147–148` `dictTmpl` `case "TypeRef"` | 已通用输出 `{ kind: "TypeRef", ctor: r.ctor, params: r.params, inner: h() }` | 不改（`arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 均与 `type_id.ts` 同构） |
| `gen.ts:262–265` `tsDictKeyOf` `case "TypeRef"` | 已输出 `arena<T>` / `arena(mut)<T>` / `arena<str>` / `arena<[]<T>>` / `arena(mut)<[]<T>>` | 不改（与 `dictOfInst` 完全同构；在 `exec_tests.ts:2498` 补齐 5 种形态同构锁定） |
| `sema/type_id.ts:431–446,700–703` | `evalLayout`（16B/24B）与 `canonicalTypeParts`（`arena<...>`/`arena_mut<...>`）已实现 | 不改（`rt.withTy` 经 `typeQuery` 直接复用唯一真值） |
| `jrt.ts:2673–2693` `valueStorage` | **缺 `isArenaPtr(raw)` 分支**，若经值构造字典会落入 `default: return "unique"`（误标 `trivialCopy=false, needsDrop=true`） | 补 `if (isArenaPtr(raw)) return "trivial";`（与 `storage()` L6006 与 `isGcWeak` L2676 对齐） |
| `jrt.ts:2612–2634` `nameStorage` | `arena<...>`/`arena(mut)<...>` 靠末尾默认回落 `"trivial"`；`BumpArena` 未显式列 `"unique"` | 显式 `if (name.startsWith("arena<") \|\| name.startsWith("arena(mut)<") \|\| name.startsWith("arena ")) return "trivial";` |
| `jrt.ts:2348–2412` `typeId` / `layoutOfName` | 无 `typeQuery` 兜底时把 `arena` 归 `<main>` 与 8B | 兜底分支补齐 `arena` 识别（`arena<str>` / `arena<[]` / `arena(mut)<[]` → 24B/8B，其余 `arena<` / `arena(mut)<` → 16B/8B，归 `builtin`） |
| `jrt.ts:2065–2080` `dictSlotTy` | `normalizeSlotTy("arena<...>")` 返回 `null`（同 `handle`/`gc`，不触发标量强转） | 不改 |
| `jrt.ts:2711,2920,3958,5210,5307,6006` | `copy` 原样按位复制、`dropValue` 空操作（不析构域或对象）、`eq` 走 C15 `arenaPtrEq`、`valClone` 浅拷贝胖指针、`storage` 为 `"trivial"` | 不改（经逐处核对：绝不把 `arena` 胖指针误当拥有者复制或析构） |

#### 3. `D323`：`=> err(E.Variant)` 复用 `pat()` + `rt.match()` 与根因完整更正

- **第 0 步实测揭露的完整根因**：
  - `gen.ts:2088–2091` `emitAssert` 原代码：
    ```ts
    const want = JSON.stringify(nomName(a.errorType));
    this.emit(`const $ok = rt.isFail(${got}, ${this.site(span)}) && J.errType(rt.unwrap(${got}, ${this.site(span)})) === ${want};`);
    ```
  - `nomName(t)`（`verify/type_names.ts:48–50`）为 `t.declKey !== undefined ? unameOfKey(t.declKey) : t.path[t.path.length - 1]!`。这导致**两个相反方向的缺陷**：
    1. **内建错误（如 `ArenaError.Invalid`、`HandleError.Invalid`）**：`resolver.ts:394` 不给 `prelude` 内建写 `declKey`，`nomName` 退回末段 `"Invalid"`，拿 `"ArenaError" === "Invalid"` 比较 → **恒 `fail`（假阴性）**；
    2. **用户错误（如 `MyErr.Other`、`MyErr.Nope`）**：`resolver.ts:396` 写入 `declKey = "case:MyErr"`、`declSegs = 1`，`nomName` 返回 `"MyErr"` 完全无视变体名 → **`ret_single(1)` 抛 `MyErr.Bad` 时，`=> err(MyErr.Other)`、`=> err(MyErr.Nope)` 竟全部 `pass`（假阳性）**！
  - **额外发现（SOP §4.3 连带修复）**：`emitAssert` L2087 使用 `this.gp(a.expr).code`（非 `this.gplace(a.expr)`），右值未入语句临时 `rt.tmp`，当错误变体含拥有载荷（如 `MyErr.Msg { text: String }`）或 `parent` 链含拥有值时，单行断言结束触发 **`leak: [LEAK] strbuf String 结束时仍存活`**（实测 `d323_str_payload` 3/3 报 `leak`）。
- **修法设计（`compiler/src/backend/js/gen.ts` `emitAssert` L2087–2097）**：
  1. `const got = this.gplace(a.expr);`（使右值进入 `rt.tmp`，随 `rt.unwindTo(d0)` 正常析构，与 `IsTestExpr` L3587 同构；`a.expected !== null` 分支同步用 `const exp = this.gplace(a.expected)`）。
  2. 当 `a.errorType !== null` 时：
     - **多余段失败关闭（FC-8）**：若 `(a.errorType.declSegs !== undefined && a.errorType.path.length > a.errorType.declSegs + 1) || (a.errorType.declSegs === undefined && a.errorType.path.length > 2)`，发射 `const $ok = false;`；
     - 否则调全仓唯一路径拆分函数 `const pv = variantPathOf(a.errorType)`（`verify/type_names.ts:171–180`，与 `pat()` L3118 同一入口）：
       - **`pv.owner !== null`（`=> err(E.Variant)` / `=> err(mod.E.Variant)` / `=> err(Alias.Variant)`）**：构造 `PatternErr { inner: PatternVariant { type: a.errorType, tuple: null, record: null } }`，**直接调用 `this.pat(errPat)` 与 `rt.match(${got}, ..., ${st}) !== null`**，与 `assert(<expr> is err(E.Variant))` 走完全同一条判定与运行期路径：校验结果是 `ResV(ok=false)`、最外层 `EnumV` 的 `e.t === owner && e.v === member`，载荷（含元组/记录载荷与 `parent` 链）不参与比较，不向 `parent` 链下钻；
       - **`pv.owner === null`（`=> err(E)` / `=> err(mod.E)` / `=> err(Alias)`）**：保持现行最外层错误类型判定 `rt.isFail(${got}, ${st}) && J.errType(rt.unwrap(${got}, ${st})) === ${want}`，其中 `want = JSON.stringify(this.resolveOwnerName(nomName(a.errorType)))`（同时支持模块限定名与错误类型别名；`null` 与 `ok(...)` 均判 `false`）。
  3. **不加静态诊断**：按交接单 §3 第 4 条，不对 `err(...)` 操作数新增静态校验，缺口已按 `ledger_seq.ts alloc` 登记为 [`G-47`](../../ledger/spec_gap_ledger.md)。

---

### 0.4 现状矩阵实测（基线 `4c5bf11b` / `origin/develop` `395aa38a`）

#### A. `D321` 矩阵（`arena str` / `arena []T` / `arena(mut) []T` / `arena T` 读出值判等与比较）

| # | 写法 | 基线 `check` | 基线 `run` 实测 | 修后预期 |
| :-: | :--- | :---: | :--- | :---: |
| 1 | `val g: str = s.get()?; g == "item"` | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 2 | `val g: str = s.get()?; g != "other"` | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 3 | `val g: str = s.get()?; g < "banana"` | `[]` | `pass` (`valCmp` 已走 `deref`) | `pass` (`true`) |
| 4 | `@safe *s == "item"` | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 5 | `s.get()? == "item"`（内联不绑定） | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 6 | `val g: str = s.get()?; helper(g)`（被调方 `x == "item"`） | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 7 | `helper(s.get()?)`（内联传参，被调方 `x == "item"`） | `[]` | `pass` (`arg` 走 `arenaGuardAt`) | `pass` (`true`) |
| 8 | `val g: str = s.get()?; match g { "item" -> 1, _ -> 0 }` | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`1`) |
| 9 | `val g: str = s.get()?; g is "item"` | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 10 | `if s.get_opt() is some(g) { return g == "item" }` | `[]` | `illtyped: 跨族比较 guard == str` | `pass` (`true`) |
| 11 | `val o: str? = s.get_opt(); o == "item"` / `o != null` | `[]` | `o != null` `pass`；`o == "item"` `illtyped: guard == str` | 均 `pass` (`true`) |
| 12 | `g1 == g2`（双侧均 `arena str.get()?`） | `[]` | `illtyped: 跨族比较 guard == guard` | `pass` (`true`) |
| 13 | `g == owned.as_str()`（`arena str` vs `String.as_str()`） | `[]` | `illtyped: 跨族比较 guard == view` | `pass` (`true`) |
| 14 | `g.eq("item")` / `g.cmp("banana") == Ordering.Less` | `[]` | `.eq` `illtyped: guard == str`；`.cmp` `pass` | 均 `pass` (`true`) |
| 15 | `val g: []i64 = sl.get()?; g == arr.as_slice()`（`arena []T`） | `[]` | `illtyped: 跨族比较 guard == view` | `pass` (`true`) |
| 16 | `val g: []i64 = sl.get()?; g < arr2.as_slice()`（`arena []T`） | `[]` | `pass` | `pass` (`true`) |
| 17 | `@safe *sl == arr.as_slice()`（`arena []T`） | `[]` | `illtyped: 跨族比较 guard == view` | `pass` (`true`) |
| 18 | `val m: []i64 = mut_sl.get_mut()?; m == arr.as_slice()`（`arena(mut) []T`） | `[]` | `illtyped: 跨族比较 guard == view` | `pass` (`true`) |
| 19 | `g1 == g2`（双侧均 `arena []i64.get()?`） | `[]` | `illtyped: 跨族比较 guard == guard` | `pass` (`true`) |
| 20 | `val g: []i64 = sl.get()?; helper(g, arr.as_slice())` | `[]` | `pass` | `pass` (`true`) |
| 21 | `arena(mut) []i64`：`g == arr.as_slice()` 后在 `g` 存活期调 `s.at(0).get_mut()` | `[]` | `illtyped: guard == view`（卡在判等） | `pass`（判等 `true` 且 `get_mut()` 返 `ArenaError.Borrowed`，证明 `KR`/侧表仍持有） |
| 22 | `arena Node` / `arena i64`：`val g = p.get()?; g == ...`、`p.get()? == ...`、`@safe *p == ...` | `[]` | 均 `pass`（`place()` 已返 `v.at` / 复制位走 `read_copy`） | 维持 `pass` |
| 23 | 跨族反例（`--unchecked`）：`g == 42`（`str` vs `i64`）、`sl_g == "item"`（`[]i64` vs `str`）、`handle` `borrow Node` 守卫直比 `==` | 静态拒 `E0345` | `illtyped` | **维持 `illtyped`**（B2a/B2b 不放松） |

#### B. `D322` 矩阵（`arena` 族 vs `handle` / `gc` 族对照）

| # | 写法 | 基线 `check` | 基线 `run` 实测 | 修后预期 |
| :-: | :--- | :---: | :--- | :---: |
| 1 | `Vec<arena Node>`（`new`/`push`/遍历 `for p in v`/读取 `p.get()?`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 2 | `Vec<arena(mut) Node>`（`new`/`push`/下标读取 `v[0].get_mut()?.x = 99`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 3 | `Vec<arena str>`（`new`/`push`/`len`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 4 | `Vec<arena []i64>`（`new`/`push`/`len`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 5 | `Vec<arena(mut) []i64>`（`new`/`push`/`len`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 6 | `SlotBuf<arena Node>`（`SlotBuf.new(4)` / `put` / `take`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 7 | 用户泛型结构体 `W<arena Node>`（`W<arena Node> { v: n }`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 8 | 用户泛型枚举 `Opt<arena Node>`（`Opt.Just(n)`） | `[]` | `unrunnable: 泛型构造注解实参无法发射字典` | `pass` |
| 9 | 泛型函数 `id<T: NonView>(own x: T) -> T` 以 `arena Node` 实例化 | `[]` | `unrunnable: 泛型函数 id 的第 1 个泛型实参无法发射字典` | `pass` |
| 10 | 泛型函数 `same<T: NonView + Eq + Clone>`、`sz<T: NonView>() -> sizeof<T>()`、`tid<T: NonView>() -> typeid<T>()` 以 `arena` 5 形态实例化 | `[]` | `unrunnable: 泛型函数 ... 的第 1 个泛型实参无法发射字典` | `pass`（`sizeof`：16/16/24/24/24，`typeid` 互异） |
| 对照 1–5 | `handle` 族：`Vec<handle Node>`、`Vec<handle(own) Node>`、`SlotBuf<handle Node>`、`W<handle Node>`、`id<handle Node>` | 均 `[]` | **5/5 全部 `pass`**（`gen.ts:4310` 已放行 `handle`） | 维持 `pass`（不动） |
| 对照 6–10 | `gc` 族：`Vec<gc Node>`、`Vec<gc(weak) Node>`、`SlotBuf<gc Node>`、`W<gc Node>`、`id<gc Node>` | 均 `[]` | **5/5 全部 `pass`**（`gen.ts:4310` 已放行 `gc`） | 维持 `pass`（不动） |

> **对照结论**：`handle` 族与 `gc` 族在全部 5 类泛型实参位置均已 `pass`，无遗留字典缺口需另行登记；`raw` / `shared` 仍处 deferred 门禁内，不在本单范围。

#### C. `D323` 矩阵（`=> err(E)` 与 `=> err(E.Variant)` × 四类返回签名）

| # | 签名 | 实际结果 | 断言 | 基线 `check` | 基线 `run` 实测 | 修后预期 |
| :-: | :--- | :--- | :--- | :---: | :--- | :---: |
| 1 | `i64 ! MyErr` | `raise MyErr.Bad` | `=> err(MyErr)` | `[]` | `pass` | `pass` |
| 2 | `i64 ! MyErr` | `raise MyErr.Bad` | `=> err(MyErr.Bad)` | `[]` | `pass`（巧合：忽略 `.Bad`） | `pass` |
| 3 | `i64 ! MyErr` | `raise MyErr.Bad` | `=> err(MyErr.Other)` | `[]` | **`pass`（假阳性！）** | **`fail`** |
| 4 | `i64 ! MyErr` | `return 1` (`ok`) | `=> err(MyErr.Bad)` | `[]` | `fail` | `fail` |
| 5 | `i64 ! MyErr` | `raise MyErr.Code(99)`（元组载荷） | `=> err(MyErr.Code)` | `[]` | `pass`（巧合） | `pass` |
| 6 | `i64 ! MyErr` | `raise MyErr.Msg { text: String.from_str("boom") }`（拥有载荷） | `=> err(MyErr)` / `=> err(MyErr.Msg)` / `=> err(MyErr.Other)` | `[]` | **`leak`（3/3 泄漏 `String`！）** | `pass` / `pass` / `fail`（零泄漏） |
| 7 | `i64 ! MyErr` | `raise MyErr.Wrap { parent: MyErr.Other.to_any_error() }` | `=> err(MyErr.Wrap)` / `=> err(MyErr.Other)` | `[]` | `pass` / **`pass`（假阳性！）** | `pass` / **`fail`**（只看最外层） |
| 8 | `i64 ! (MyErr \| ArenaError)` | `raise ArenaError.Invalid` | `=> err(ArenaError)` | `[]` | `pass` | `pass` |
| 9 | `i64 ! (MyErr \| ArenaError)` | `raise ArenaError.Invalid` | `=> err(ArenaError.Invalid)` | `[]` | **`fail`（假阴性！）** | **`pass`** |
| 10 | `i64 ! (MyErr \| ArenaError)` | `raise ArenaError.Invalid` | `=> err(ArenaError.Borrowed)` | `[]` | `fail` | `fail` |
| 11 | `i64 ! (MyErr \| ArenaError)` | `raise MyErr.Bad` / `MyErr.Code(99)` / `return 1` | `=> err(MyErr.Bad)` / `=> err(MyErr.Code)` / `=> err(ArenaError.Invalid)` | `[]` | `pass` / `pass` / `fail` | `pass` / `pass` / `fail` |
| 12 | `i64 ! (MyErr \| AnyError)` | `raise ArenaError.Invalid` | `=> err(ArenaError)` / `=> err(ArenaError.Invalid)` | `[]` | `pass` / **`fail`（假阴性！）** | `pass` / **`pass`** |
| 13 | `i64 ! (MyErr \| AnyError)` | `raise MyErr.Wrap { parent: ArenaError.Invalid.to_any_error() }` | `=> err(MyErr.Wrap)` / `=> err(ArenaError.Invalid)` | `[]` | `pass` / `fail` | `pass` / `fail` |
| 14 | `i64!` | `raise MyErr.Bad` / `raise ArenaError.Invalid` | `=> err(MyErr.Bad)` / `=> err(ArenaError.Invalid)` | `[]` | `pass` / **`fail`（假阴性！）** | `pass` / **`pass`** |
| 15 | 旁证（`G-47`） | `raise MyErr.Bad` | `=> err(MyErr.Nope)` / `=> err(ArenaError.Invalid)` / `=> err(ArenaError.Nope)` | `[]` | `MyErr.Nope` **`pass`（假阳性！）**；其余 `fail` | 全部 **`fail`**（`check` 维持零诊断） |

---

### 0.5 改什么 / 不改什么 / 连带修复（SOP §4.3）

- **改什么（全部为“根本”修法，零 `TEMP`）**：
  1. **`D321`**（`compiler/runtime/jrt.ts`）：新增唯一私有解包入口 `unwrapArenaGuard(v, site)`；让 `deref`、`eq`、`ltVal`、`truth`、`cast`、`valClone`、`binopForType`、`unopForType`、`builtin`（`isArenaPtr` `eq`）复用此唯一入口。
  2. **`D322`**（`compiler/src/backend/js/gen.ts` + `compiler/runtime/jrt.ts`）：`gen.ts` `dictCode` L4310 放行 `r.ctor === "arena"`；`jrt.ts` `valueStorage` 补 `isArenaPtr(raw) -> "trivial"`，`nameStorage` / `layoutOfName` / `typeId` 补齐 `arena` 族兜底一致性。
  3. **`D323`**（`compiler/src/backend/js/gen.ts`）：`emitAssert` 改用 `variantPathOf(a.errorType)` 拆分，多余路径段失败关闭；`pv.owner !== null` 构造 `PatternErr(PatternVariant(a.errorType))` 复用 `this.pat(...)` + `rt.match(...)`；`pv.owner === null` 保持最外层类型判定并经 `resolveOwnerName` 展开别名。
  4. **连带修复项（满足 SOP §4.3 全部 4 项门槛）**：`gen.ts` `emitAssert` L2087 / L2092 将 `this.gp(a.expr).code` / `this.gp(a.expected).code` 改为 `this.gplace(...)`，消除带拥有载荷错误（如 `MyErr.Msg { text: String }`）在单行断言中的 `[LEAK]`。门槛核对：① 同触点（`emitAssert` 同函数）；② 规范明文（`core/04 §2.3` 拥有载荷须析构、交接单 §3 第 3 条要求测带载荷变体）；③ 小改动（2 行 + 2 条断言）；④ 边界可控（零静态诊断影响，与并行批次无架构扩散）。
  5. **测试**：`compiler/tests/runtime/jrt_tests.ts` 与 `compiler/tests/runtime/exec_tests.ts` 补齐全部覆盖格（正例全部内置 `jenny check` 零诊断前置校验），并在 `exec_tests.ts:2498` 补 `arena` 5 形态 `tsDictKeyOf` 同构断言。
- **不改什么**：
  - 不改任何现行语言规范、诊断码、文法与检查器（`frontend/`、`core/`、`resolve/`、`verify/` 零改动）；
  - 不放松 B2a / B2b 跨族比较检查（`HandleGuardV`、`FenceGuardV`、`ArenaPtrV`、`Box`、`GcRefV`、`GcWeakV` 与跨族标量/视图比较一律保持 `TypeConfusion`）；
  - 不给 `=> err(...)` 操作数加静态诊断（已登记 [`G-47`](../../ledger/spec_gap_ledger.md)）；
  - 不碰 `handle` / `gc` 字典代码（对照实测 10/10 均已 `pass`）；
  - 不碰关联函数单范围（`D290`、`D320`、`D318`）；
  - 不改全局 `docs/tests/fuzz_seeds.json`。

---

### 0.6 失败关闭防线清单（Fail-Closed Checklist）

按 AST / 运行期值族消费点系统清点：

| 编号 | 防线内容 | 检查点与拒绝/失败关闭行为 | 对应验证用例 |
| :-: | :--- | :--- | :--- |
| **FC-1** | `unwrapArenaGuard` 严禁解包非 `ArenaGuardV` | 只对 `isArenaGuard(v)`（`k === "guard" && chan === "arena"`）生效；`HandleGuardV`、`FenceGuardV`、`ArenaPtrV`、`Box`、`GcRefV`、`GcWeakV` 原样返回并在 `eq` 跨族时抛 `TypeConfusion` | `--unchecked`：`borrow Node == Node`、`arena str == "item"`、`g: str == 42`、`g: []i64 == "item"` 均报 `illtyped` |
| **FC-2** | `unwrapArenaGuard` 守卫与底层块存活校验不可旁路 | `!v.res.live` 或 `v.view.arenaChunk.freed` 必抛 `Violation("UAF")`；单对象 `v.view === null` 走 `lread(v.at, site)` 执行 `checkLoc` 代际校验 | `jrt_tests.ts`：已释放守卫或已释放底层块上调 `rt.eq` 必抛 `Violation("UAF")` |
| **FC-3** | `D321` 解包后守卫继续持有 `KR` / 侧表，并在作用域退出正常释放 | `unwrapArenaGuard` 只读不移交、不释放；`eq` 后原绑定槽仍持 `ArenaGuardV`，冲突 `get_mut()` 返回 `ArenaError.Borrowed`；`drop g` / 作用域退出后 `entry.borrow === 0`、`activeSliceReads.length === 0`、`leaks() === []` | `jrt_tests.ts` + `exec_tests.ts`：判等后冲突检测 + 退出后 `KR=0` & 零泄漏 + 延迟释放用例 |
| **FC-4** | `val()` 保持原样不解包 `ArenaGuardV` | `arenaGuardAt`、`call`、`callForType` 继续拿到 `ArenaGuardV` 以提取 `v.at`，保障 `mut` 实参 / 方法调用位置引用完整 | 既有 `arena` 套件（`exec_tests.ts`、`jrt_tests.ts`、E41）全绿 |
| **FC-5** | `dictCode` 对未知 `TypeRef.ctor` 继续失败关闭 | 仅放行 `heap` / `handle` / `borrow` / `gc` / `arena`；`raw` / `shared` 等未支持构造器仍返回 `null`（由调用方报 `Unrunnable`），不静默发伪字典 | 静态检查 `dictCode` 分支覆盖 |
| **FC-6** | `arena` 胖指针字典存储类与布局绝不误判为拥有者 | `valueStorage` 显式判 `isArenaPtr(raw) -> "trivial"`；`nameStorage` 显式判 `arena<` / `arena(mut)<` → `"trivial"`；`copy` 不加计数、`dropValue` 不释域/对象；`sizeof` 精确得 16B（单对象）/ 24B（`arena str` / `arena []T`） | `exec_tests.ts`：`Vec<arena T>` / `SlotBuf<arena T>` / `W<arena T>` / `id<arena T>` / `sizeof<T>()` / `typeid<T>()` + `tsDictKeyOf` 5 形态同构断言 |
| **FC-7** | `D323` `=> err(E.Variant)` 仅匹配最外层类型与变体，忽略载荷 | 经 `this.pat(PatternErr(PatternVariant))` + `rt.match` 校验 `k==="res" && !ok && inner.k==="enum" && inner.t===owner && inner.v===member`；`ok(...)` / `null` / 错类型 / 错变体 / 不存在变体 / 仅在 `parent` 链内层出现均判 `fail` | `exec_tests.ts`：4 种签名 × 命中 / 错变体 / 不存在变体 / `ok` / 元组载荷 / `String` 记录载荷 / `parent` 链 |
| **FC-8** | `D323` `err(...)` 多余路径段失败关闭 | `declSegs !== undefined && path.length > declSegs + 1` 或 `declSegs === undefined && path.length > 2` 时，发射 `$ok = false`，不静默截断尾部段误放行 | `exec_tests.ts`：`=> err(MyErr.Bad.Extra)` 报 `fail` |
| **FC-9** | `D323` 单行断言拥有资源零泄漏 | `emitAssert` 经 `this.gplace(a.expr)`（与 `a.expected`）将右值入 `rt.tmp`，`rt.unwindTo(d0)` 析构 `ResV` 内 `String` / `parent` 载荷 | `exec_tests.ts`：`MyErr.Msg { text: String.from_str("boom") }` 在 `=> err(MyErr)` / `=> err(MyErr.Msg)` / `=> err(MyErr.Other)` 下均零 `LEAK` |

---

### 0.7 探针维度、撤回变异与批次 fuzz 规划

1. **实施期撤回变异计划（在导出副本上逐刀验证，每刀只动一处，必须变红）**：
   - **M1（撤回 `D321` 解包）**：将 `jrt.ts` `eq()` 改回直接 `this.val(a0)` / `this.val(b0)` → `arena str` / `arena []T` 判等正例变回 `illtyped: 跨族比较 guard == ...`。
   - **M2（撤回 `D321` 解包后的守卫释放）**：在 `jrt.ts` `dropGuard` 对 `arena_slice_read` 跳过释放（或在 `unwrapArenaGuard` 提前释放守卫）→ 守卫存活期 `get_mut()` 冲突断言与退出后 `entry.borrow === 0` / `leaks()` 断言（`[LEAK] guard arena_slice_read`）变红。
   - **M3（撤回 `D322` `arena` 字典分支）**：将 `gen.ts` `dictCode` L4310 移去 `r.ctor !== "arena"` → `Vec<arena T>` / `SlotBuf<arena T>` / `W<arena T>` / `id<arena T>` 变回 `unrunnable`。
   - **M4（撤回 `D323` 变体判定）**：将 `gen.ts` `emitAssert` 改回 `J.errType(...) === nomName(a.errorType)` → `=> err(ArenaError.Invalid)` 变回 `fail` 且 `=> err(MyErr.Other)` 变回假阳性 `pass`（反例断言变红）。
   - **M5（撤回 `D323` `gplace` 清理）**：将 `emitAssert` 的 `this.gplace(a.expr)` 改回 `this.gp(a.expr).code` → `MyErr.Msg { text: String }` 单行断言变回 `leak`。
2. **批次 fuzz 种子规划**：
   - 批次号段：`[1018516000, 1018517000)`；已核对全局 `docs/tests/fuzz_seeds.json`（`historical_used_seeds` 与 `allocations` 均无落入此区间的种子），批次目录当前尚无 `fuzz_seeds.json`。
   - 实施期取首号 **`1018516000`** 执行 `node compiler/tools/fuzz.ts --n 3000 --seed 1018516000 --show 0`，要求健全性缺陷 `0 / 0`，并按编排格式新建 `docs/orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json` 写入 `allocations`（`phase: "IMPLEMENTING"`），不触碰全局表。

---

### 0.8 影响面预测（`impact-predict`）

本单不修改前端、去糖、名字解析与静态检查器（`verify/` 零改动），**静态诊断预期零变化**；现有 `library/`（`library/archive/v2.0_std/` 为只读归档，不参与检查与执行门禁）与 `benchmarks/` 零变化。受影响的运行期回测项预期仅限新增用例覆盖的 E18（`jrt_tests.ts`）与 E20（`exec_tests.ts`），E23/E24 健全性缺陷维持 `0 / 0`，E41 维持 `0` 分歧。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **`D321` 唯一解包入口选型（`unwrapArenaGuard` 而非改 `val()` 本身）**：
   - 依据：全文件 `this.val(` 审计确认 `arenaGuardAt`（`jrt.ts:1311`）、`call`（`jrt.ts:4871,4913`）、`callForType`（`jrt.ts:4976,5007`）依赖 `val()` 返回 `ArenaGuardV` 以提取 `v.at` 位置引用；交接单 §1 第 1 条亦明确“解包放在唯一入口（如 `rt.val` 一类的取值函数或判等前的统一规范化）”。因此新增 `Runtime.unwrapArenaGuard(v, site)` 作为唯一解包定义点，由 `deref`、`eq`、`ltVal`、`truth`、`cast`、`valClone`、`binopForType`、`unopForType`、`builtin(isArenaPtr.eq)` 共用，绝不解包 `HandleGuardV`/`FenceGuardV`。
2. **`D322` 同步补齐 `jrt.ts` `valueStorage` / `nameStorage` / `layoutOfName` / `typeId` 的 `arena` 族分支**：
   - 依据：交接单 §2 第 1 条要求“字典内容与 `jrt` 消费方（复制、析构、判等等按类型分派的地方）对齐，`arena` 引用复制不得误当成拥有者复制”。扫描发现 `jrt.ts:2673` `valueStorage` 缺 `isArenaPtr(raw) -> "trivial"`（现落入 `default: "unique"`），一并补齐以消除值推导字典时的拥有者误判风险。
3. **`D323` 同触点连带修复 `emitAssert` `this.gp` → `this.gplace` 消除拥有载荷泄漏（SOP §4.3）及多余路径段失败关闭（FC-8）**：
   - 依据：交接单 §3 第 3 条要求覆盖“带载荷变体一条”，基线实测 `MyErr.Msg { text: String.from_str("boom") }` 在 `emitAssert` 因 `this.gp(a.expr).code` 未入 `rt.tmp` 而 3/3 报 `leak`；改用 `this.gplace` 仅 2 行且与 `IsTestExpr`（`gen.ts:3587`）同构，满足 SOP §4.3 全部 4 项门槛；对多余路径段（如 `err(MyErr.Bad.Extra)`）失败关闭判 `$ok = false`。

---

## 1. 实施与修复表（修法性质与补丁指标）

所有改动落在 `6132f759`（`compiler/runtime/jrt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/runtime/exec_tests.ts`），前端 / 去糖 / 名字解析 / 静态检查器零改动，未新增模块级可变状态，未新增临时措施（`TEMP = 0`）。

| 项 | 对应台账 | 触点文件与函数（提交 `6132f759` 行号） | 根因与修法摘要 | 修法性质 | 临时补丁退役计划 |
| :-: | :-: | :--- | :--- | :-: | :--- |
| 1 | `D321` | `compiler/runtime/jrt.ts` `unwrapArenaGuard`（`:2290`）、`deref`（`:2317`）、`truth`（`:3739`）、`binopForType`（`:3915–3916,3930–3931`）、`unopForType`（`:3956`）、`eq`（`:3968–3969`）、`ltVal`（`:5093–5094`）、`valClone`（`:5165`）、`builtin(isArenaPtr.eq)`（`:5337`）、`cast`（`:6211`） | 新增唯一私有解包入口 `unwrapArenaGuard(v, site)`（只匹配 `isArenaGuard(v)`，校验 `!v.res.live` 与 `v.view.arenaChunk?.freed` 抛 `Violation("UAF")`，不修改槽位、不释放 `KR` / 侧表，不解包 `HandleGuardV`/`FenceGuardV`/`ArenaPtrV`/`Box`/`GcRefV`/`GcWeakV`）；替换 `deref` 内联 arena 分支并收口其余消费点；`val()` 原样保留供 `arenaGuardAt`/`call`/`callForType` 提取 `v.at` | **根本** | 不适用 |
| 2 | `D322` | `compiler/src/backend/js/gen.ts` `dictCode` `case "TypeRef"`（`:4329`）；`compiler/runtime/jrt.ts` `typeId`（`:2383`）、`layoutOfName`（`:2426–2430`）、`nameStorage`（`:2650`）、`valueStorage`（`:2699`） | `dictCode` 白名单放行 `r.ctor === "arena"`；`jrt.ts` `valueStorage` 补 `isArenaPtr(raw) -> "trivial"`，`nameStorage` 显式判 `arena` 族 `"trivial"`；`typeId` / `layoutOfName` 仅在无 `typeQuery` 时提供与 [`sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) `evalLayout`（单对象 16B/对齐 8，`arena str` / `arena []T` / `arena(mut) []T` 24B/对齐 8）同口径的**兜底分支**（以 `sema/type_id.ts` 为唯一真值，由 `jrt_tests.ts` #110 与 `exec_tests.ts` #125 双向锁死不分叉） | **根本** | 不适用 |
| 3 | `D323` | `compiler/src/backend/js/gen.ts` `emitAssert`（`:2088–2108`） | 先检查多余路径段失败关闭（FC-8：`const $ok = false;`）；再经唯一路径拆分函数 `variantPathOf(a.errorType)` 分流：`pv.owner !== null`（`=> err(E.Variant)` / `=> err(mod.E.Variant)` / `=> err(Alias.Variant)`）构造 `PatternErr(PatternVariant(a.errorType))` 直接复用 `this.pat(...)` + `rt.match(...) !== null`（与 `is err(E.Variant)` 完全同源，一并根治用户错误假阳性与内建错误假阴性）；`pv.owner === null`（`=> err(E)` / `=> err(mod.E)` / `=> err(Alias)`）经 `this.resolveOwnerName(nomName(a.errorType))` 判定最外层错误类型 | **根本** | 不适用 |
| 4 | `D323` 连带（SOP §4.3） | `compiler/src/backend/js/gen.ts` `emitAssert`（`:2087,2110,2115–2117`） | 将 `a.expr` 与 `a.expected` 从 `this.gp(...).code` 改为 `this.gplace(...)` 使右值入 `rt.tmp`，并将 `rt.unwindTo(d0)` / `rt.stackRestore(smark)` 提前至 `if (!$ok) throw new J.TestFail(...)` 之前，确保带 `String` / 拥有载荷或 `parent` 链的错误值与拥有期望值在单行断言通过**与失败**两条路径上均零 `LEAK` | **根本** | 不适用 |

**`patch_census` 补丁指标（`python3 tools/patch_census.py compiler "$BASE/compiler"` 对照 `origin/develop` `395aa38a`）：**

| 指标 | S（临时跳过/豁免） | F（兜底/回退） | T（TODO/FIXME/临时） | R（轮次补丁标记） | W（变通/规避） | K（已知缺口标记） | G（放宽门禁） |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 基准 `origin/develop` | 57 | 23 | 7 | 281 | 114 | 39 | 9 |
| 本单提交 `6132f759` | 57 | 23 | 7 | 281 | 114 | 39 | 9 |
| 净增减 | **0** | **0** | **0** | **0** | **0** | **0** | **0** |

---

## 2. 失败关闭防线逐条落实对照（FC-1～FC-9）

| 编号 | 落点（提交 `6132f759`） | 验证覆盖（全部正例前置 `checkFile(p, false).totalDiags === 0`） |
| :-: | :--- | :--- |
| **FC-1** | `jrt.ts:2290–2298` `unwrapArenaGuard` 仅判 `isArenaGuard(v)`；非 arena 守卫与指针原样返回至 `eq`（`:3968–4053`）跨族抛 `TypeConfusion` | `jrt_tests.ts` #108（`HandleGuardV` 与 `str`/`i64` 跨族拒）；`exec_tests.ts` #124 `--unchecked` 4 条反例（`g == 42`、`sl_g == "item"`、`s == "item"`、`borrow Node == Node` 均报 `illtyped`） |
| **FC-2** | `jrt.ts:2292–2297` `!v.res.live` 与 `v.view.arenaChunk?.freed` 必抛 `Violation("UAF")`；单对象走 `lread(v.at, site)` | `jrt_tests.ts` #108 覆盖底层块已释放（`dropCell(aCell)` 后守卫退出触发 `arenaChunk.freed` 路径）；返工新增 **`jrt_tests.ts` #109**（提交 `44d9f4b6`）在 **arena 与底层块均保持存活、仅让守卫退出作用域**的场景下锁死 `!v.res.live` 路径（视图守卫 `arena str` 与单对象守卫 `arena Node` [`view === null`] 各一条，断言 `rt.eq` 抛 `Violation("UAF")` 且消息含“读/写守卫”，撤回 `!v.res.live` 即红，见 M6）；全量 `regress` 42/42 无既有正例误杀 |
| **FC-3** | `jrt.ts:2290–2298` 只读不移交、不释放 `KR` / 侧表；退出作用域走 `dropGuard` → `dropArenaGuard` | `jrt_tests.ts` #108（判等后 `borrow===1` & `activeSliceReads.length===1`，延迟释放 `pending===true`，退出后 `borrow===0` & `activeSliceReads.length===0` & `leaks()===[]`）；`exec_tests.ts` #124（`arena(mut) []i64` 判等后 `try_get_mut_i64` 返回 `ArenaError.Borrowed`，离开作用域后 `get_mut()` 成功写入且零泄漏） |
| **FC-4** | `jrt.ts` `val()` 未改；`arenaGuardAt` / `call` / `callForType` 照常读取 `ArenaGuardV.at` | 既有 `jrt_tests.ts`、`exec_tests.ts` 与 `E41`（75 例 0 分歧）全绿 |
| **FC-5** | `gen.ts:4329` 仅放行 `heap` / `handle` / `borrow` / `gc` / `arena`；其余返回 `null` 由调用方报 `Unrunnable` | `dictCode` 静态分支审查 + 既有 `E20` 126 项全绿 |
| **FC-6** | `gen.ts:4329–4333`、`jrt.ts:2383,2426–2430,2650,2699` | `jrt_tests.ts` #110（无 `typeQuery` 兜底 `layoutOfName` 16B/24B、`typeId` `builtin`、`nameStorage`/`valueStorage` `"trivial"`）；`exec_tests.ts:2519` `tsDictKeyOf` 5 形态同构锁定 + #125（`Vec` 5 形态、`SlotBuf`、`W<T>`、`Opt<T>`、`id`/`same`/`sizeof`(16/16/24/24/24)/`typeid`(5 形态两两不等)） |
| **FC-7** | `gen.ts:2096–2107` 经 `variantPathOf` 复用 `this.pat(PatternErr(PatternVariant))` + `rt.match`；`=> err(E)` 经 `resolveOwnerName(nomName(...))` | `exec_tests.ts` #126（35 条单模块断言：4 种签名 `i64 ! MyErr` / `i64 ! (MyErr \| ArenaError)` / `i64 ! (MyErr \| AnyError)` / `i64!` × 命中/错变体/不存在变体/`ok`/元组载荷/`String` 记录载荷/`parent` 链/错误别名 + 与 `is err(...)` 同构对照 + 跨模块 `Tapestry.toml` 包 `=> err(sub.SubErr)` / `err(sub.SubErr.Oops)` / `err(sub.SubErr.Other)`，返工 `44d9f4b6` 补齐 `checkFile(mainJn)` 与 `checkFile(subJn)` 零诊断前置校验覆盖 `.jn` 实现体）；`tests/sema/type_identity_tests.ts`（`D56` `=> err(Msg)`）全绿 |
| **FC-8** | `gen.ts:2089–2094` `declSegs !== undefined ? path.length > declSegs + 1 : path.length > 2` 发射 `const $ok = false;` | `exec_tests.ts` #126：`=> err(MyErr.Bad.Extra)` 与 `=> err(ArenaError.Invalid.Extra)` 均 `check` 零诊断、运行期判 `fail` |
| **FC-9** | `gen.ts:2087,2110,2115–2117` `gplace` + 先 `unwindTo`/`stackRestore` 后抛 `TestFail` | `exec_tests.ts` #126：`MyErr.Msg { text: String.from_str("boom") }` 在 `=> err(MyErr)`（`pass`）、`=> err(MyErr.Msg)`（`pass`）、`=> err(MyErr.Other)`（`fail`）下均零 `LEAK`；带拥有 `String` 的 `ret_owned_str() => String.from_str("hello")`（`pass`）与 `=> String.from_str("world")`（`fail`）均零 `LEAK` |

---

## 3. 提交态实测、批次 Fuzz 与撤回变异

所有数字均在提交态代码上实测（首轮代码 `6132f759`，返工补锁测试 `44d9f4b6`，其中 G4 回归均在 `git archive` 干净导出副本上执行）：

1. **G2 先写用例跑红（修改实现前实测）**：
   - `jrt_tests.ts` #108 红：`TypeConfusion: jrt：跨族比较 guard == str @t`；#110（首轮 #109）红：`AssertionError [ERR_ASSERTION]: 24n !== 8n`；
   - `exec_tests.ts` #124 红：`illtyped: jrt：跨族比较 guard == str`；#125 红：`unrunnable: 泛型构造注解实参无法发射字典`；#126 红：第 3 条断言 `=> err(MyErr.Other)` 期望 `fail` 实得 `pass`（假阳性）、第 6 条 `MyErr.Msg{String}` 报 `leak`、第 11 条 `=> err(ArenaError.Invalid)` 期望 `pass` 实得 `fail`（假阴性）。
2. **G4 导出副本提交态全量回归（返工最新 `git archive 44d9f4b6`）**：
   - `npm run typecheck`：`tsc 0 错误`；
   - `node tools/regress.ts`：**42 / 42 项通过**（总耗时 145.8s；首轮 `6132f759` 实测同为 42/42，`E18` 109、`E20` 126）：
     - `E18`（参考执行运行时）：**110 passed**（基准 107 → 首轮 109 → 返工 110，+3）；
     - `E19`（类型检查）：`tsc 0 错误`；
     - `E20`（参考执行）：**126 passed**（基准 123 → +3，#126 跨模块段补 `checkFile(mainJn)` 与 `checkFile(subJn)` 均零诊断）；
     - `E23`（参考执行·差分）：`接受且干净 533；接受但未验证 225；健全性缺陷 0（内存）/ 0（类型）；已知缺口 0`；
     - `E24`（差分模糊）：`接受 106（干净 76，未验证 30，健全性缺陷 0（内存）/ 0（类型））`；
     - `E28`（健全性矩阵·类型）：通过；
     - `E37`（模块级状态登记守卫）：`扫描 15 项模块级状态，登记 15 项（复位 12、豁免 3），一致`；
     - `E41`（Arena 检查消除差分对抗）：`75 例（对抗 52 + 语料正例 23）分歧 0`；
     - `E42`（形式化预言机差分）：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
   - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**；
   - `node --experimental-strip-types tests/sema/type_identity_tests.ts`：全部通过（含 `D56` `=> err(Msg)`）。
3. **批次新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 1018516000 --show 0`）**：
   - 号段 `[1018516000, 1018517000)`，实施线取首号 **`1018516000`**，已登记至批次表 [`docs/orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json`](../../orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json)（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`；
   - 实测结果：`变异体 2027，接受 304（干净 215，未验证 89），健全性缺陷 0（内存）/ 0（类型），R5b 0，拒绝 1723`（首轮验收主控另跑 `1018516001` 亦 0/0；返工轮未改动编译器实现代码）。
4. **影响面扫描（`node tools/impact_scan.ts` 对照 `origin/develop` `395aa38a`）**：
   - `共对比 6617 / 6617 个可比文件，完全一致；新增拒绝 0，新增接受 0，其他诊断变化 0`（与 `impact-predict` 完全吻合，`library/` 与 `benchmarks/` 零变化）。
5. **撤回变异自验（在 `/tmp` 独立导出副本上逐刀验证，每刀仅改一处，全部变红，均已清理临时目录）**：
   - **M1（撤回 `D321` `eq()` 解包：`unwrapArenaGuard` → `this.val`）**：`jrt_tests.ts` 退出码 `1`，报错 `TypeConfusion: jrt：跨族比较 guard == str @t`；
   - **M2（撤回 `D321` 守卫保持：在 `unwrapArenaGuard` 视图分支提前 `this.dropGuard(v, site)`）**：
     - `jrt_tests.ts` 退出码 `1`，报错 `Violation: [DOUBLE_DROP] guard（arena_slice_read，分配于 t）被重复析构 @t`；
     - `exec_tests.ts` 退出码 `1`，报错 `Violation: [UAF] Arena 读/写守卫（分配于 p35_suite.jn:42:11）已释放 @p35_suite.jn:43:3`；
   - **M3（撤回 `D322` `dictCode` `arena` 分支）**：`exec_tests.ts` 退出码 `1`，报错 `AssertionError: 形态 arena S：发射侧运行应 pass，实际 unrunnable: 泛型函数 probe 的第 1 个泛型实参无法发射字典`；
   - **M4（撤回 `D323` `emitAssert` `pv.owner !== null` 变体判定）**：`exec_tests.ts` 退出码 `1`，报错 `AssertionError: 断言 #3（case.jni:24）期望 fail，实得 pass`；
   - **M5（撤回 `D323` `emitAssert` `gplace` → `gp`）**：`exec_tests.ts` 退出码 `1`，报错 `AssertionError: 断言 #6（case.jni:27）期望 pass，实得 leak: [LEAK] strbuf String（分配于 case.jn:8:42）结束时仍存活`；
   - **M6（返工新增，撤回 `D321` `unwrapArenaGuard` 中 `!v.res.live` 防线：`if (!v.res.live)` → `if (false)`，`git archive 44d9f4b6` 实测）**：
     - 全撤回：`jrt_tests.ts` 退出码 `1`，#109 视图守卫分支变红：`AssertionError [ERR_ASSERTION]: Missing expected exception: 视图守卫释放后调 rt.eq 须由 !v.res.live 抛 Violation(UAF) 且消息含“读/写守卫”`；
     - 仅撤回单对象子分支（`if (!v.res.live && v.view !== null)`）：`jrt_tests.ts` #109 单对象守卫分支独立变红：`AssertionError [ERR_ASSERTION]: Missing expected exception: 单对象守卫释放后调 rt.eq 须由 !v.res.live 抛 Violation(UAF) 且消息含“读/写守卫”`。

---

## 4. 没做 / 交接

- **未做（按交接单范围有意留空）**：
  - 未新增 `=> err(...)` 操作数的静态校验或诊断码（规范缺口已登记 [`G-47`](../../ledger/spec_gap_ledger.md)）；
  - 未修改 `handle` / `gc` 字典发射（第 0 步实测 10/10 已全绿）；
  - 未触碰关联函数单范围（`D290`、`D320`、`D318`）、首轮验收范围外新登 [`D324`](../../ledger/compiler.md#d324) 与全局 `docs/tests/fuzz_seeds.json`。
- **台账与清单状态**：
  - [`docs/ledger/compiler.md`](../../ledger/compiler.md)：`D321`、`D322`、`D323` 标为 `已修复，待独立验收`（保留全部既有轨迹，末尾追加首轮 `6132f759` 与返工补锁 `44d9f4b6` 记录）；
  - [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)：已登记 [`G-47`](../../ledger/spec_gap_ledger.md)（提交 `d52a1dd0`）；
  - [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)：已按 `44d9f4b6` 提交态实测更新 `E18`（`110 passed`）与 `E20`（`126 passed`）；
  - [`docs/orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json`](../../orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json)：已登记 `1018516000`（实施线）与 `1018516001`（首轮验收主控）。
- **提交记录**：
  - `d52a1dd0`：第 0 步设计卡与 `G-47` 登记；
  - `6132f759`：首轮代码与运行期测试实现（`jrt.ts`、`gen.ts`、`jrt_tests.ts`、`exec_tests.ts`）；
  - `6b39af75`：首轮文档收口提交；
  - `44d9f4b6`：返工测试补锁（`jrt_tests.ts` #109 FC-2 视图/单对象守卫 UAF + `exec_tests.ts` #126 `main.jn`/`sub.jn` 前置校验）；
  - 本次返工文档收口提交（任务日志、交接汇总、台账、回测清单）。

---

## 需留意事项（告知）

1. **新登记规范缺口台账 [`G-47`](../../ledger/spec_gap_ledger.md)**：按交接单 §3 第 4 条，已通过 `node tools/ledger_seq.ts alloc G 1 --task T-20261129-std-prep-jrt-fixes` 领号并登记 `G-47`（`.jni` `jenny_test` 单行断言 `expr => err(...)` 操作数的静态校验规则与诊断码未定，本单不新增静态诊断，仅对多余路径段在运行期失败关闭判 `fail`）。
2. **`D323` 基线假阳性根治**：除交接单记录的内建错误（如 `ArenaError.Invalid`）恒 `fail` 外，实测发现用户错误（如 `MyErr.Other`、`MyErr.Nope`）因 `resolver` 写过 `declKey` 使 `nomName` 丢弃变体名，在基线上存在**假阳性误放行**；修复后此类错变体/不存在变体断言均正确判 `fail`。
3. **`D323` 同触点连带修复（SOP §4.3，第 0 步核对已同意）**：实施时进一步发现失败路径（如 `ret_single(4) => err(MyErr.Other)` 抛 `TestFail`）若在 `rt.unwindTo(d0)` 之前抛出同样泄漏拥有错误载荷，故一并将 `rt.unwindTo(d0)` / `rt.stackRestore(smark)` 提前至 `if (!$ok) throw new J.TestFail(...)` 之前；已覆盖带 `String` 载荷错误与带 `String` 期望值的通过/失败双路径零 `LEAK`。
4. **`D322` `handle` / `gc` 对照结论**：第 0 步实测 `Vec` / `SlotBuf` / 泛型结构体 `W<T>` / 泛型函数 `id<T>` 在 `handle` 族（`handle T`、`handle(own) T`）与 `gc` 族（`gc T`、`gc(weak) T`）共 10 格上已全部 `pass`，无遗留字典缺陷需另登台账；`jrt.ts` `layoutOfName` / `typeId` 中的 `arena` 分支仅为无 `typeQuery` 时的兜底，唯一真值仍在 `sema/type_id.ts`。

---

## 流程摩擦

无
