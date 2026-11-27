# T-20261128-jrt-slot-family-tags：`jrt` 槽位写入与函数返回边界类型族核对 + `coerce` 规则统一 + `D307`（B2b）

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步结构设计卡待核对）
- **来源：** [交接单](../../handoff/T-20261128-jrt-slot-family-tags.md) · [Wave 1 尾部加固方案 §2 B2b](../../plan/2026-11-27_wave1_tail_hardening_plan.md) · [批次计划](../../orchestrator/batches/B-20261128-jrt-slot-family/plan.md) · [B2a 日志](./T-20261127-jrt-strict-eq-binop.md)
- **分支和起点：** `orch/T-20261128-jrt-slot-family-tags`，基准 `HEAD` `38319040`（`origin/develop` `b05bf27a`）

---

## 0. 第 0 步结构设计卡

### 0.1 现行规范依据（逐字引证，不改规范）

1. **[`core/01 §1`](../../design/specs/core/01_types.md)（标量类型与转换铁律，L13–27）**：
   - “同符号无损拓宽自动完成（`u8→u16→…`、`i8→…→i64`、`f32→f64`）；”
   - “窄化、浮点转整、跨符号转换**必须显式** `.as<T>()`（或带检查的 `.try_as<T>()?`）；两者的结果规则见 §1.3；”
   - “平台字长：`isize` `usize`，与指针等宽的平台条件透明类型别名（`@builtin(target_alias)`：64 位下展开为 `i64`/`u64`，32 位下展开为 `i32`/`u32`）”；
   - “布尔/字符：`bool` 1B；`char` 4B（Unicode 标量值）”。
2. **[`core/01 §1.1`](../../design/specs/core/01_types.md)（字面量定型，G-41 后，L29–48）**：
   - 第 1 条约束来源：① 绑定标注、② 形参类型、③ 二元运算另一操作数、④ 返回类型、⑤ 字段类型、⑥ `if`/`match` 分支合流、⑦ `match` 模式、⑧ 下标 `isize`、⑨ 类型构造 `i64 { 42 }`、⑩ 数组/元组字面量逐元素递归定型、⑪ 数组构造元素、⑫ 变体位置载荷、⑬ 区间端点取循环变量标注或另一端点的类型（`for i in 0..n` 取 `n` 的类型）；
   - 第 3 条：“超出范围报 `E0313_LITERAL_OUT_OF_RANGE`，不做隐式截断”；
   - 第 4 条：“浮点字面量只能定型为浮点类型，出现在整数上下文报 `E0313`；整数字面量可定型为浮点类型，前提是其值能被目标类型**精确表示**（`val x: f64 = 3`），否则报 `E0313`”。
3. **[`core/01 §1.3`](../../design/specs/core/01_types.md)（算术与转换的故障语义，L55–67）**：
   - 整数溢出报 `INTEGER_OVERFLOW`；浮点遵循 IEEE 754 不产生故障；显式转换走 `.as<T>()` / `.try_as<T>()`。
4. **[`core/01 §1.4`](../../design/specs/core/01_types.md)（类型兼容，L69–92）**：
   - 第 1 条检查位置：`val`/`var` 标注初值、赋值、实参、`return` 值、构造字段与位置初始化项、字段默认值、模式类型头、条件、`&&`/`||`/`!`、算术/位/比较（“**移位量除外**，定义了 `@operator` 的类型按其签名”）、下标、可迭代源；
   - 第 2 条兼容关系 $S \preceq T$：相同类型；`never` 兼容任何类型；`isize`/`usize` 按目标展开比较；**转换铁律（§1）的同符号无损拓宽**；`S ⪯ T?`、`null ⪯ T?`、`S? ⪯ T?`；`S ⪯ T ! E`、`S ! E ⪯ T ! E`；元组逐分量；定长数组须长度相等且元素类型相同；
   - 第 3 条字面量规则：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点；`null` 只兼容可空类型；
   - 第 5 条：“`jrt`（JavaScript 参考执行）是参考执行的裁判，不是检查器漏报的运行期兜底：检查器接受的程序 `jrt` 可证其运行时形态”。
5. **[`surface/03 §6.1`](../../design/specs/surface/03_std_library.md)（`std.mem` 原语）**：`swap<T>(mut a: T, mut b: T)`、`replace<T>(mut dest: T, own src: T) -> T`、`take<T>(mut dest: T?) -> T?` 均为同类型槽位写入（不析构旧值直接交回）。

> **规范与交接单措辞核对（重要）**：交接单前言与 §3 第 1 项第 3 条简写为“按‘整型之间不隐式转换’收紧”，但现行规范 [`core/01 §1`](../../design/specs/core/01_types.md) 与 [`§1.4`](../../design/specs/core/01_types.md) 第 2 条明确规定**同符号无损拓宽自动完成**（`i8→i16→i32→i64/isize`、`u8→u16→u32→u64/usize`），仅禁止**窄化**（如 `i64→i32`/`u64→u8`）与**跨符号**（如 `i64→u8`/`u8→i64`/`i8→u16`）。第 0 步导出副本实测（见 §0.5）证实：若禁止同符号拓宽（策略 E），`E0345-P1.jn`、`E0345-P74.jn` 与 `B05_order_pipeline` 3 处合法规范语料/基准直接误报 `illtyped`；按现行规范放行同符号无损拓宽并拦截窄化与跨符号（策略 W），全仓 0 误报，且交接单所举 `IntV(w="i64") → u8` 与 `D307` 均 100% 拦为 `TypeConfusion`。按 `AGENTS.md` 铁律 1 与 `agent_collaboration.md` §4，设计严格遵循现行规范（策略 W）。

---

### 0.2 触点扫描、检索口径与流水线核对（零新增平行状态表）

按 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 逐阶段核对：

| 流水线阶段 | 本单是否修改 | 下游消费与平行状态核对 |
| :--- | :---: | :--- |
| 1. 前端解析与门禁（`frontend/`） | 不改 | 零改动 |
| 2. Core 去糖与名字解析（`core/`、`resolve/`） | 不改 | 零改动（无新 AST 字段，不改 `NON_CHILD_KEYS`） |
| 3. 类型、所有权与证明（`verify/`） | 不改 | 零改动（实测 `D308` 在严格原型下 0 误报，见 §0.4.4；静态诊断零变化） |
| 4. 参考后端与运行时（`runtime/jrt.ts`、`runtime/arena_rt.ts`、`backend/js/gen.ts`、`backend/js/run.ts`） | **修改** | `Cell.ty`、`TypeDesc.fieldTypes`、`Rec.fieldTys`/`elemTy` 为值/元数据自身属性，**不新增模块级状态（E37 15/15 不变）、不新增旁注表或平行 Map**；全部核对统一收敛到 `Runtime.coerce()` 单一入口，删除 `checkScalarWrite()` 第二套判定；原型实测 `patch_census` 7 列零净增（`R` 净减 1） |
| 5. 测试与门禁（`tests/runtime/jrt_tests.ts`、`tests/runtime/exec_tests.ts`、`tools/soundness_matrix.ts`） | **修改** | E28 `SH/` 补浮点族接受格、新增槽位写入段 `SL/`；`jrt_tests.ts`/`exec_tests.ts` 补 `coerce`、槽位写入、H11/H13 `--unchecked`、泛型 `__td`、`D307` `u8.MAX` 断言；修正 `exec_tests.ts` L1046/L1087 两处绕过检查器的非法 `u8 -> i64` 旧夹具 |

**检索口径（供验收线同口径复核）：**
- 检索目录：`compiler/runtime/`（`jrt.ts`、`arena_rt.ts`）、`compiler/src/backend/js/`（`gen.ts`、`run.ts`、`corpus.ts`）
- 检索命令 1（`Cell` 构造与直接 `.value =` 写点）：
  `grep -nE '\.value\s*=|checkScalarWrite|new Cell\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
- 检索命令 2（`gen.ts` 全部边界发射点）：
  `grep -nE 'rt\.(decl|assign|lwrite|lwriteDyn|store|coerce|retOk|retBinding|swapWriteLoc|memSwap|memReplace|memTake|bindPayload|envCell|rec|arr|enumv|box|newHandle|allocStack|arenaAllocObj|indexSet|compoundAssign|ok|err|propagate)\(' compiler/src/backend/js/gen.ts`
- 检索命令 3（`NON_SCALAR_KINDS`、`Value` 与 `TypeDict`）：
  `grep -nE 'NON_SCALAR_KINDS|export type Value|isIntTy|coerceFloatLitForType|__td' compiler/runtime/jrt.ts compiler/src/backend/js/gen.ts`

---

### 0.3 边界点完整清单（槽位写入与函数返回全部运行时入口与 `gen.ts` 发射点）

#### A. 槽位声明入口（`decl` / `bindPayload` / `envCell`）

| # | 位置 / 语义 | `gen.ts` 发射点（基线行号） | 运行时入口（基线行号） | 现行是否经 `coerce` | 目标类型来源 | B2b 方案 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| 1 | `ValStmt` 带注解 | `gen.ts:2070–2106` | `jrt.ts:1424` `decl` | 是（标量/`borrow`/数组/裸 `T`） | `s.typeAnn` | `coerce` + `decl(..., slotTy)`；支持可空标量 `"T?"` |
| 2 | `ValStmt` 无注解 | `gen.ts:2082–2106` | `jrt.ts:1424` `decl` | **否**（`s.typeAnn === null`） | `this.tyOf(s.value)` | 改用 `bindTy = s.typeAnn ?? this.tyOf(s.value)`，`coerce` + `decl(..., slotTy)` |
| 3 | `VarStmt` 带注解 / 无注解 | `gen.ts:2109–2147` | `jrt.ts:1424` `decl` | 仅带注解时是 | `s.typeAnn ?? this.tyOf(s.value)` | 同上；`Cell.ty` 记下供后续 `assign`/`store` 核对 |
| 4 | 模式解构绑定（`val`/`match`/`if is`/`guard is`/`while is`/`for`） | `gen.ts:2061,2441,2558,2591,2646,2676,2701–2716,2760–2792` | `jrt.ts:5166` `bindPayload` → `decl` | **否** | `patNames(p, hostTy)`（补齐 `PatternVariant` 位置载荷 `v.tupleTypes` 及泛型实参代换） | `bindPayload(..., slotTy)` 透传 `decl` 核对并记 `Cell.ty` |
| 5 | 函数 / 闭包形参（只读 / `mut` / `own` / `self`） | `gen.ts:1602–1644` | `jrt.ts:1424` `decl` | 仅只读标量、类型集全标量、`borrow` | `p.isSelf ? this.implSelf : p.type`（含泛型 `__tdN.name`） | 全部形参 `decl(..., slotTy)`；`own` 标量与只读泛型标量入槽即 `coerce`；`mut`/`self` 保持 `Loc` 但先校验所指现值 |
| 6 | `const` 泛型形参 | `gen.ts:1545–1553` | `jrt.ts:1424` `decl` | 是 | `tp.constType ?? "isize"` | `decl(..., JSON.stringify(s))` |
| 7 | `for` 区间循环项（**`D307`**） | `gen.ts:2503–2531` | `jrt.ts:1424` `decl` | 仅带 `s.itemType` 时 | `s.itemType ?? tyOf(left) ?? tyOf(right)` | 初值/上界 `coerce` 定宽、步进经 `binopForType`、`decl(..., rangeSlot)` |
| 8 | `for` 借用 / `enumerate` / `for own` 项 | `gen.ts:2560–2605,2649–2653` | `bindPayload` / `decl` | **否** | `s.itemType ?? s.itemTy`、`s.secondType ?? s.secondTy`、枚举索引 `"isize"` | 全部传 `slotTy` 入 `bindPayload`/`decl` |
| 9 | 闭包捕获（栈 `copy` / `heap fn` `envCell` / 借用） | `gen.ts:1803,1812,1827,1868` | `jrt.ts:1785` `envCell`、`decl` | **否** | `capTypes.get(c.name)` | `envCell(..., slotTy)` 与 `decl(..., slotTy)` 均传族标签 |
| 10 | `catch` 绑定 / `old` / `result` / 内部临时 | `gen.ts:1903,1929,3161,2544,2631,4674` | `decl` | 否 | 内部槽或 `error`（非标量） | 非标量或内部句柄槽，标签 `null`（见 §0.4.3） |

#### B. 槽位与路径写入入口（`assign` / `store` / `lwrite` / `swapWriteLoc` / `arena`）

| # | 位置 / 语义 | `gen.ts` 发射点（基线行号） | 运行时入口（基线行号） | 现行是否核对 | 目标类型来源 | B2b 方案 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| 11 | 顶层变量赋值 `x = e` | `gen.ts:2382–2391` | `jrt.ts:5115` `store` → `assign`/`lwrite` | **否** | 宿主 `Cell.ty`（兜底：现值标量族） | `assign` 调 `coerceCellWrite(c, v, site)` → 统一 `coerce` |
| 12 | 顶层位置写（`mut` 形参、`*p = v`、`vec[i] = v`、`stack[i] = v`） | `gen.ts:2400,2409,4777,4780` | `jrt.ts:1588` `lwrite`（`path.length === 0`） | **否** | `l.cell.ty`（兜底：现值标量族） | `lwrite` `path.length === 0` 调 `coerceCellWrite` → 统一 `coerce` |
| 13 | 字段 / 元组分量 / 定长数组元素写（`s.f = v`、`t.p0 = v`、`a[i] = v`） | `gen.ts:2400,2409,4777,4780` | `jrt.ts:1588` `lwrite`（`path.length > 0`） | 旧 `checkScalarWrite`（混整型/浮点，漏 `char`、漏可空） | `resolveRecFieldTy(r, key)`（`TypeDesc.fieldTypes` + 泛型 `r.dicts` / `Rec.elemTy` / `Rec.fieldTys`，兜底现值） | 删除 `checkScalarWrite`；统一调 `coerceFieldWrite` → `coerce` |
| 14 | 复合赋值 `lv op= rhs` | `gen.ts:2412–2423,4785` | `jrt.ts:3584` `compoundAssign` → `store`/`lwrite` | 间接经 `store`/`lwrite` | 同 #11–#13 | 经统一后的 `store`/`lwrite` 自动核对 |
| 15 | `std.mem.swap` / `replace` / `take` | `gen.ts:4044–4066` | `jrt.ts:1632` `swapWriteLoc` | 仅做 `w===null` 整数 `fit` | `l.cell.ty` / `resolveRecFieldTy`（兜底现值） | 统一改调 `coerceCellWrite` / `coerceFieldWrite` → `coerce` |
| 16 | `@safe` Arena 单次写（`p.set(v)`、`*p = v`、`p.f = v`、`s[i] = v`） | `gen.ts:4802–4836` | `arena_rt.ts:1166–1189` `write_single` | `fp.length === 0` **无核对**；`fp.length > 0` 走旧 `checkScalarWrite` | `cell.ty` / `resolveRecFieldTy`（兜底现值） | 统一改调 `host.coerceCellWrite` / `host.coerceFieldWrite` → `coerce` |

#### C. 复合构造、容器写入与载荷边界

| # | 位置 / 语义 | `gen.ts` 发射点（基线行号） | 运行时入口（基线行号） | 现行是否经 `coerce` | 目标类型来源 | B2b 方案 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| 17 | 元组分量 `(e0, e1, ...)` | `gen.ts:3296–3301` | `jrt.ts:3443` `arr` | **否** | `want ?? this.tyOf(e)`（含控制流壳下推 `want`） | 逐分量 `coerce` 并给 `rt.arr(items, { fieldTys })` 挂分量标签 |
| 18 | 数组字面量 `[e0, e1, ...]` | `gen.ts:3296–3301` | `jrt.ts:3443` `arr` | 仅外层 `val` 注解有 `mapArr` | `want ?? this.tyOf(e)` | 逐元素 `coerce` 并挂 `{ elemTy }` |
| 19 | 数组构造 `[N]T { ... }` / `{ fill: v }` | `gen.ts:4476–4494` | `jrt.ts:3443` `arr` / `run.ts:55` `fillArr` | 是（标量与裸 `T`） | `h.elem` | 统一经 `slotTyCode(h.elem)` 覆盖可空标量/类型集，并挂 `{ elemTy }` |
| 20 | 结构体构造 `S { f: v }` & 省略默认值 | `gen.ts:4514–4548` | `jrt.ts:1685` `rec` | 是（非泛型字段） | `fd.type`（补齐泛型实参 `e.inst.ctor` 代换） | 补齐泛型实参代换；`emitType` 同步发 `fieldTypes`（含泛型形参下标） |
| 21 | 枚举位置变体构造 `E.V(a, b)` | `gen.ts:4074–4080` | `jrt.ts:1691` `enumv` | **否**（`argOwned` 漏 `coerce`） | `v.tupleTypes[i]`（补齐泛型实参 `e.inst.ctor` 代换） | `argOwned` 补 `this.coerce(..., pt, span)` |
| 22 | 枚举记录变体构造 `E.V { f: v }` & 省略默认值 | `gen.ts:4497–4513` | `jrt.ts:1691` `enumv` | **否**（L4505 漏 `coerce`；仅省略默认值经 `fillOmitted`） | `v.recordTypes`（补齐泛型实参代换） | 书写字段补 `this.coerce(..., ft, f.span)` |
| 23 | `Vec` 元素写（`push` / `insert`） | `gen.ts:4287` | `jrt.ts:2384` `push`、`2461` `insertVec` | **否** | `v.dicts?.[0]`（`TypeDict.name`） | 入槽前 `coerce(val, elemTy)` 且新元素 `Cell` 继承 `elemTy`（`reserveVec` 同步保留 `c.ty`） |
| 24 | `SlotBuf` 元素写（`put`） | `gen.ts:4287` | `jrt.ts:4249` `slotPut` | **否** | `base.dicts?.[0]`（`TypeDict.name`） | 入槽前 `coerce` 并写 `Cell.ty` |
| 25 | `new stack` / `new heap` / `new handle` / `new arena` | `gen.ts:3303–3343` | `allocStack` / `box` / `newHandle` / `arenaAllocObj` | 仅操作数自身构造头 | `op.head.elem` / `tyOf(e).inner` | 传 `innerSlot` 写入内部 `Cell.ty` 并在入盒时 `coerce` |
| 26 | `T?` 的 `some` 载荷（隐式提升） | 各 `TypeNullable` 边界 | `coerce(v, "T?", site)` | **否** | `TypeNullable.inner` | `slotTyCode` 发 `"i64?"` / `(__tdN?.name ? __tdN.name + "?" : null)`，非 `null` 走同一 `coerce` |
| 27 | `T ! E` 的 `ok` / `err` 载荷 | `gen.ts:1565,1924,1939,2162` | `jrt.ts:3430` `err`、`3438` `retOk` | `ok` 转发 `ResV` 时与收紧冲突；`err` 无 | `f.ret.type`（`ok`） | `retOk(v, retSlot, site)` 拆箱 `ResV(ok=true).v` 或裸值统一过 `coerce`；`err` 保持 `EnumV` 路径 |

#### D. 函数返回边界

| # | 返回路径 | `gen.ts` 发射点（基线行号） | 运行时入口 | 现行是否经 `coerce` | 目标类型来源 | B2b 方案 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| 28 | 显式 `return e` | `gen.ts:2155–2157,1912–1940` | `emitReturnCode` → `coerce`/`retOk` | 是（但 `f.fallible` 转发 `ResV` 需先拆箱） | `f.ret?.type` | 可失败走 `rt.retOk(code, retSlot, st)`，否则 `this.coerce(code, retTy, span)` |
| 29 | `?? return e`（`DivergeExpr`） | `gen.ts:3542` | 同上 `emitReturn` | 是 | `f.ret?.type` | 经同一 `emitReturnCode` 覆盖 |
| 30 | 闭包表达式体与块尾值（含 `heap fn`） | `gen.ts:1851–1880` | 同上 `emitReturn` / `emitReturnCode` | 仅显式写 `e.ret` 时 | `e.ret ?? (tyOf(e) as TypeFn)?.ret` | 补齐省略 `e.ret` 时从 `e.ty` 取返回类型，经同一 `emitReturnCode` |
| 31 | Trait 默认方法（`viaDefault`） | `gen.ts:1473,1505–1588` | `emitFn` → `emitReturnCode` | 漏 `Self` 展开（`resolveType` 未调 `substSelfTy`） | `this.substSelfTy(f.ret.type)` | `slotTyCode` / `coerce` 入口先调 `substSelfTy`，`Self` 自动展开为具体标量 |
| 32 | 泛型函数 / 类型集形参函数返回 | `gen.ts:1510–1544,1924` | `emitReturnCode` → `coerce` | 是（标量与裸 `T`） | `__tdN.name`（含可空 `T?`） | 经统一 `slotTyCode` 覆盖 `T`、`T?` 与类型集形参 |
| 33 | `retBinding(c, site)` | `gen.ts:3356` | `jrt.ts:2835` `retBinding` → `emitReturnCode` | 下游经 `emitReturnCode` | `f.ret?.type` | 经 `emitReturnCode` 核对；`call()` 多层 `Loc` 解引连带修复保证 `return self` 交出真实标量 |
| 34 | `?` 提前传播（`PropagateExpr` / `lvalueSeg` / `emitArenaPropagate`） | `gen.ts:2352–2357,3140–3149,4562–4571` | `jrt.ts:5309` `propagate` | 否（只传出 `null` 或 `ResV(ok=false)`） | `f.fallible` / `f.ret?.type` | 传出 `null` 时对非可空非可失败函数由 `propagate` / 返回核对拦住；`err` 转发保持原样 |
| 35 | 普通函数块尾（`fallOffEnd`） | `gen.ts:1573–1574,1594–1599` | `fallOffEnd` | 非 `void` 落尾直接抛 `TypeConfusion` | `ret?.type` | 保持不变（Jenny 普通函数须显式 `return`） |
| 36 | 顶层 `const` / `impl const` | `gen.ts:1199,1228` | `emitConst` / `emitImplConst` → `coerce` | 是 | `d.type` | 自动受益于统一 `coerce`（含可空标量、`Self` 展开） |

---

### 0.4 槽位族标签结构设计、单一判定表与泛型擦除策略

#### 0.4.1 表示与单一判定架构（零第二张判定表）

1. **轻量族标签 `SlotTy = string | null`**，由唯一规范化函数 `normalizeSlotTy(ty)` 收敛为闭集：
   - 10 种整数：`"i8" | "i16" | "i32" | "i64" | "isize" | "u8" | "u16" | "u32" | "u64" | "usize"`
   - 2 种浮点：`"f32" | "f64"`
   - 布尔与字符：`"bool" | "char"`
   - 守卫：`"guard"`（`borrow T` / `borrow(mut) T`，维持原有前置分支）
   - 可空标量：上述 14 种标量 + `"?"`（如 `"i64?"`、`"u8?"`、`"f64?"`、`"f32?"`、`"bool?"`、`"char?"`）
   - 其余类型名（结构体、枚举、容器、字符串、泛型擦除不可知位等）一律归一为 `null`，热路径只需一次 `c.ty !== null` 判空。
2. **元数据附着在现有运行期对象上（零平行表）**：
   - `Cell.readonly ty: string | null`（由 `decl`/`envCell`/`bindPayload`/`box`/`newHandle`/`allocStack`/`arenaAllocObj`/`push`/`insertVec`/`slotPut` 传入）；
   - `TypeDesc.fieldTypes?: Readonly<Record<string, string | number | { readonly tp: number; readonly nullable: true }>>`（由 `emitType` 一次性登记，泛型字段记形参下标 `tp`，运行期从 `r.dicts?.[tp]` 取 `.name`）；
   - `Rec.fieldTys?: readonly (string | null)[]` / `Rec.elemTy?: string | null`（仅 `t === "[]"` 元组/数组在含标量分量/元素时由 `rt.arr` / `J.fillArr` 挂上）。
3. **删除 `checkScalarWrite`，全运行时只保留 `coerce()` 一张判定表**：
   - `assign()`、顶层 `lwrite()`、`swapWriteLoc()`、`arena_rt.ts` `write_single(fp=[])` 统一调 `coerceCellWrite(cell, v, site)` → 调 `coerce()`；
   - 字段/元组/数组 `lwrite()`、`swapWriteLoc()`、`arena_rt.ts` `write_single(fp≠[])` 统一调 `coerceFieldWrite(rec, key, v, site)` → 调 `coerce()`；
   - 当手调 4 参数 `rt.decl` 或无标签容器槽的 `ty === null` 时，兜底函数 `coerceAgainstExisting(old, v, site)` 仅根据 `old` 推导标量族后**仍调用同一个 `coerce()`**（对 `v === null` 保守放行防误杀未标注可空槽）；
   - `coerce()` 浮点分支**直接复用 B2a 唯一的 `coerceFloatLitForType(base, v)`**，全运行时只保留这一份“仅转 `w === null` 无位宽整数字面量”的规则；
   - `NON_SCALAR_KINDS` 按交接单补齐 `"char"`、`"handle"`、`"guard"`、`"hfn"`、`"res"`（及 `"tdict"`）；同时 `coerce()` 采用**肯定式白名单判定**，确保任何非目标族的值（含 `function`、非桩 `undefined`、`null`、`Loc` 等）均 fail-closed 抛 `TypeConfusion`。

#### 0.4.2 收紧后的单一判定表（`coerce(v, ty, site)`：槽位族 × 值族）

| 目标槽位族 `ty` \ 输入值 `v` | `IntV(w=null)` 无位宽字面量 | `IntV(w≠null)` 同符号且 `bits(w)≤bits(ty)` | `IntV(w≠null)` 窄化或跨符号 | `number` (`f32`/`f64`) | `boolean` | `CharV` | `null` | `undefined`（非外部桩 / 调过外部桩 `D103`） | `GuardV` | 其他非标量对象 / `function` / `Loc` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **整数槽 `i8..usize`** | `fit` 定宽（越界报 `Fault(INTEGER_OVERFLOW)`） | 放行并定宽为 `ty`（`core/01 §1`） | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **浮点槽 `f32`/`f64`** | 复用 `coerceFloatLitForType` 转为 `number`（`f32` `fround`） | **TC** | **TC** | 放行（`f32` `fround`） | **TC** | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **`bool` 槽** | **TC** | **TC** | **TC** | **TC** | 放行 | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **`char` 槽** | **TC** | **TC** | **TC** | **TC** | **TC** | 放行 | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **可空标量 `"T?"`** | 同 `T` | 同 `T` | **TC** | 同 `T` | 同 `T` | 同 `T` | **放行** | **TC** / 透传 `D103` | **TC** | **TC** |
| **`"guard"` (`borrow`)** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | 放行 | `Loc→GuardV` 放行，余 **TC** |
| **`null` / 非标量名** | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 |

> 注：表中 **TC** = `throw new TypeConfusion(...)`（`corpus.ts` `unitOutcome` 计为类型健全性缺陷 `illtyped`）；`isize`/`usize` 按 `core/01 §1.5` 64 位模型分别等价 `i64`/`u64`；`f32` 与 `f64` 在 JS 抽象机中同以 `number` 表示（`f32` 写入经 `Math.fround` 截断单精度），抽象机不单独区分 `f64` 值进入 `f32` 槽的 JS 载体族（该检查由静态 `E0345` 承担，见下方“不核对”清单）。

#### 0.4.3 泛型擦除策略与“不核对”位置逐处清单

- **泛型有字典位（全部核对）**：
  - 泛型函数/方法裸形参 `T`、`T?` 及类型集形参 `<T: Numeric>` / `<T: Float>` / `<T: A | B>`：均有前导字典 `__tdN`，`slotTyCode` 直接发射 `(__tdN?.name ?? null)` 或 `(__tdN?.name ? __tdN.name + "?" : null)`，运行期若实例化为标量即自动核对，实例化为结构体/非标量则 `normalizeSlotTy` 归 `null` 不误报；
  - 泛型结构体字段 `struct S<T> { x: T }`、`Vec<T>`、`SlotBuf<T>`：`r.dicts` / `v.dicts` 保存实例实参字典，写入时按 `dictSlotTy` 实时取标量族核对；
  - 泛型结构体/枚举构造式 `S<f64> { x: ... }`、`E.V(...)`：从 `e.inst.ctor` 代换具体实参后在构造边界即核对。
- **逐处显式列明“不核对”位置与原因（不静默放行未列出的位置）**：
  1. **非标量名义/结构槽**（`struct`/`enum`/`String`/`str`/`literal`/`Vec`/`[]T`/`heap T`/`handle T`/`arena T`/`fn`）：本单聚焦标量族与 `borrow` 守卫边界，名义记录与枚举跨类型比较已由 B2a `eq()`/`valCmp()` 覆盖，方法/字段/句柄/arena 访问已有各自 `recOf`/`vecOf`/`handlePointee`/表项 `typeId` 运行期校验；
  2. **栈 `dyn Trait` / `heap dyn Trait` 槽**：值类型在静态处被擦除为 Trait 对象（槽内为 `Loc` 胖指针或 `Box`），动态类型核对在方法分派 `recvNode` 与向下转型 `matchAt`/`dynCast` 处完成；
  3. **泛型复合嵌套内层**（如 `struct S<T> { pair: (T, i64) }` 的深层嵌套无现成扁平 `tp` 下标，或未传 `dicts` 的 `Vec.new()` 外部构造）：仅 `T` / `T?` 顶层字段记下标，其余嵌套位写 `fieldTypes` 跳过并依赖现值兜底 `coerceAgainstExisting`；
  4. **外部函数桩 `rt.extern(...)` 返回 `undefined`（`this.externCalls > 0`）**：依据台账 `D103`，外部桩返回 `undefined` 不是抽象机真实值，须透传给 `decl` 标 `uninit` 并在读取时走 `READ_UNINIT (viaExtern)` 归入 `unverified`，避免误计健全性缺陷；
  5. **`f64` 值进入 `f32` 槽的窄化区分**：`jrt` 将 `f32` 与 `f64` 统一表示为 JS `number`（无装箱标签，避免浮点算术性能回归），`coerce(v, "f32")` 仅做 `Math.fround`，`f64 → f32` 窄化仍由检查器 `E0345` 拦截；
  6. **未经过检查器的无注解 `val x = e` 且初值为 `null` / 不可知动态值**：`s.typeAnn` 与 `tyOf(s.value)` 均为 `null` 且初值无标量信息时，`Cell.ty = null` 不核对；
  7. **`--unchecked` 绕过检查器时省略 `e.ret` 的闭包与未单态化函数**：若 `e.ret === null` 且 `e.ty` 缺失，返回边界目标类型为 `null`，不核对。

#### 0.4.4 `D308` 实测结论（交接单 §3 第 6 条）

在导出副本严格原型上运行 [`run_step0_probes.ts`](../../tests/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts) §3（覆盖 `<T: Numeric>` 与 `<T: Float>` 泛型体内的带注解 `val a: T = 1`、变量 `var b: T = 2`、赋值 `b = x + 1`、`b = 2`、元组 `(1, x)`、数组 `[1, 2]`、比较 `x == 1`、浮点方法 `x.total_cmp(1)`、泛型结构体 `BoxN<T> { v: 1 }`，并分别以 `i64` / `u8` / `f64` / `f32` 实例化）：
- **实测结果：`check: accepted []`，`run: pass`（零误报，精确值断言全通过）**。
- **原因**：`D308` 使整数字面量在 AST 上落成 `e.ty = i64`，`gen.ts` `LiteralExpr` 对 `i64` 仍发射**无位宽** `rt.lit("1")`（`w === null`），因此到达槽位/算术/容器/返回边界时，统一经 `coerce()` / `coerceFloatLitForType()` 按 `__tdN.name` 正确定型为 `f64`/`f32`/`u8`/`i64`，不会触发已定宽 `IntV` 误报。
- **结论**：本单**不修改检查器**，`D308` 保持开放（后续由切片 C `D41` 推导引擎重构一并根治）。

---

### 0.5 第 0 步导出副本原型改动摘要、全仓扫雷实测与归类表

#### 0.5.1 原型改动摘要（仅在 `/tmp/jenny_b2b_proto` 验证，已清理未提交；探针已提交至 `docs/tests/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts`）

- `compiler/runtime/jrt.ts`：`Cell` 增 `ty: string | null`；`Rec` 增可选 `fieldTys`/`elemTy`；`TypeDesc` 增可选 `fieldTypes`；新增 `normalizeSlotTy`、`canWidenInt`、`resolveRecKey`、`coerceCellWrite`、`coerceFieldWrite`、`resolveRecFieldTy`、`dictSlotTy`、`coerceAgainstExisting`；重写 `coerce()`（肯定式分派 + 复用 `coerceFloatLitForType` + `D103` `externCalls` 保护 + `char` 与可空标量）；删除 `checkScalarWrite`；`decl`/`assign`/`lwrite`/`swapWriteLoc`/`envCell`/`bindPayload`/`box`/`newHandle`/`allocStack`/`arenaAllocObj`/`push`/`reserveVec`/`insertVec`/`retOk`/`arr`/`field`/`moveField` 全部接入；`NON_SCALAR_KINDS` 补齐；连带修 `binopForType` 移位右操作数与 `call()` 多层 `Loc` 解引。
- `compiler/runtime/arena_rt.ts`：`ArenaHost` 用 `coerceCellWrite`/`coerceFieldWrite` 替换 `checkScalarWriteField`；`arenaAllocObj` 传 `innerTy`；`write_single` 的 `fp.length === 0` 与 `fp.length > 0` 均经统一入口核对并写回定型值。
- `compiler/src/backend/js/gen.ts`：新增 `slotTyCode()`（含 `substSelfTy`）统一服务 `coerce()` 与全部声明/构造/返回边界；`emitType` 发射 `fieldTypes`；`declParams`/`ValStmt`/`VarStmt`/`forStmt`（含 **`D307`** 端点定宽与步进）/`declareMatches`/`patNames`/`closure`/`emitReturnCode`/`TupleExpr`/`ArrayLitExpr`/`NewExpr`/`call`（位置变体）/`construct`（记录变体、数组、泛型结构体）全部接入。
- `compiler/src/backend/js/run.ts`：`J.fillArr` 透传可选 `elemTy` 至 `rt.arr`。
- `compiler/tests/runtime/exec_tests.ts`：仅修正 L1050/L1089 两处绕过检查器的非法 `u8 -> i64` 返回签名。

#### 0.5.2 策略 E（严格等宽）vs 策略 W（规范同符号无损拓宽）对照实测

| 对比策略 | `E23` `ref_exec` 健全性缺陷 | 具体命中项 |
| :--- | :---: | :--- |
| 策略 E（`norm(from) === norm(to)`，禁止同符号拓宽） | 0（内存）/ **5（类型）** | 3 处合法同符号无损拓宽误报：`E0345-P1.jn:15`（`i8→i64`）、`E0345-P74.jn:11`（`i32→i64`）、`B05_order_pipeline:18`（`i32→i64`）+ 2 处 (c) 类移位量 bug（`E0339-P20`/`P26`） |
| 策略 W（`core/01 §1` 同符号无损拓宽放行，窄化/跨符号 **TC**）+ (c) 类移位修复 | **0（内存）/ 0（类型）** | `接受且干净 501`、`接受但未验证 199`、`拒绝且 illtyped 321`（较基线 `284` **+37 条**） |

#### 0.5.3 全仓扫雷实测汇总（策略 W 原型）

| 扫雷入口 | 实测结果 | 备注 |
| :--- | :--- | :--- |
| `node tools/regress.ts` 全量 | **42 / 42 全部通过** | E16 `2534/2534`（2563 条）；E18 `99 passed`；E19 `tsc 0 错误`；E20 `105 passed`；E21 `15 passed`；E22 `17 passed`；E23 `0/0`（`拒绝且 illtyped 284→321`）；E24 `0/0`（`拒绝且 illtyped 163→184`）；E28 `异常 0`（3420 组合）；E36 `冲突 0`；E37 `15/15`；E41 `75 例分歧 0` |
| `benchmarks/seed_10`（10 项全量） | **19 / 19 tests `pass`**，`0 illtyped`、`0 violation` | 入口：B01～B10 全部 `.jni`+`.jn` 配对，参考执行总步数 **344 步** |
| `library/std/`（7 个模块） | **6 / 6 非 `mem` 模块 `pass`**，`0 illtyped`、`0 violation` | 覆盖 `env`/`fs`/`io`/`math`/`net`/`process`（各 1 test 均 `pass`）；`mem` 仍为基线既有 `unrunnable`（泛型 `swap` 缺检查器实例化注解） |
| 批次号段 3 种子 × `fuzz --n 3000` | **全部 `0（内存）/ 0（类型）` 健全性缺陷** | `506477000`：变异 2041、接受 324（干净 228）、`0/0`、R5b=0；`506477001`：变异 2045、接受 318（干净 225）、`0/0`、R5b=0；`506477002`：变异 2049、接受 319（干净 232）、`0/0`、R5b=0 |
| `H11` / `H13` `--unchecked`（坏分支实参） | 跨族 8 例全部 **`illtyped`**；越界 `s3c` 报 **`fault (INTEGER_OVERFLOW)`** | 详见下表（实施期将在 `if`/`match` 壳出口补合流 `want` 下推以使 `s3d` 同样触发 `INTEGER_OVERFLOW`） |

**H11 / H13 `--unchecked` 基线 vs 原型对照实测（显式传坏分支实参）：**

| 探针 | 触发实参 | 基线结果 | 原型结果 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `H11/s2a` | `s2a(1_i64)` | `pass` | **`illtyped`**（`int 不能定型为 f64`） | 命中返回边界 `coerce` + 元组 `p0` 键归一 |
| `H11/s2b` | `s2b(true, 1_i64)` | `pass` | **`illtyped`**（`int 不能定型为 f64`） | 同上 |
| `H11/s2c` | `s2c(1_i64)` | `illtyped`（误读 `undefined cmp number`） | **`illtyped`**（`跨族运算 int > number`） | 元组 `p0` 读出真实 `i64` 后命中 B2a 跨族比较 |
| `H13/s3a` | `s3a(false, (0, 0))` | `pass`（`drv` 延迟在 `r > 2` 才报） | **`illtyped`**（`number 不能定型为 i64`） | 在 `s3a` 返回边界即拦截 |
| `H13/s3b` | `s3b(false, (0, true))` | `illtyped`（`int 不能定型为 bool`） | **`illtyped`**（`int 不能定型为 bool`） | 返回边界拦截 |
| `H13/s3c` | `s3c(false, [1, 2])` | `fault`（`INTEGER_OVERFLOW: 300 超出 u8`） | **`fault`**（`INTEGER_OVERFLOW: 300 超出 u8`） | `w===null` 字面量越界按 §3.1 走 `fit`，报故障而非 `TC` |
| `H13/s3d` | `s3d(false, (1, 2))` | `pass` | `pass`（实施期补壳下推 `want` 后为 `fault: INTEGER_OVERFLOW`） | 返回 `bool`，坏臂 `(300, 2)` 须经 `if` 壳合流类型下推给 `TupleExpr` |
| `H13/s3e` | `s3e(false, (0, 0))` | `pass` | **`illtyped`**（`number 不能定型为 i64`） | 返回边界拦截（注意 `--all` 默认对 `bool` 只传 `true`，单测须显式传 `false`） |
| `H13/s3f` | `s3f(true, (0, 0))` | `pass` | **`illtyped`**（`number 不能定型为 i64`） | 返回边界拦截（`--all` 亦可直接命中） |
| `H13/s3g` | `s3g(false, [0, 0])` | `pass` | **`illtyped`**（`number 不能定型为 i64`） | 返回边界拦截（同 `s3e`，须显式传 `false`） |

#### 0.5.4 扫雷新发现逐条归类表与 SOP §4.3 四项门槛判定

| # | 类别 | 发现位置与现象 | 根因与修法 | 修法性质 | SOP §4.3 四项门槛判定 |
| :-: | :-: | :--- | :--- | :-: | :--- |
| 1 | **(c) 运行时内部** | `jrt.ts` `binopForType()`（L3179–3185）：`E0339-P20.jn:20`（`a << s`，`s: u32`）与 `E0339-P26.jn:16`（`a >> m`，`m: usize`）报 `u32/usize 不能隐式进入 i64` | `binopForType` 对移位运算 `<<`/`>>` 的右操作数也做了 `coerce(b0, typeName)`，违背 `core/01 §1.4` 第 1 条“移位量除外”；改为 `isShift && !(isInt(bv0) && bv0.w === null)` 时保持右操作数原样交给 `binop` 校验 | **根本** | **全满足（纳入本单连带修复）**：① 同文件 `jrt.ts` 同入口；② `core/01 §1.4` 明文；③ ~6 行；④ 边界完全可控、0 静态影响 |
| 2 | **(c) 运行时内部** | `jrt.ts` `call()`（L4245）：E28 6 格 `r15s0/sib/sdyn/arr/*` 报 `loc 不能定型为 i64` | `g: [2]dyn Tq` 上调 `g[1].q()` 时 `recv` 为两层 `Loc`（外层指向数组元素，内层为 `dyn` 胖指针），`call()` 此前只解 `Box`/`Guard` 未解内层 `Loc`，导致 `impl Tq for i64` 的 `self` 拿到 `Loc`；改为循环解开多层 `Loc` 链至宿主位置 | **根本** | **全满足（纳入本单连带修复）**：① 同文件 `jrt.ts`；② `next/01 §2.1` 明文；③ ~8 行；④ 边界可控、0 静态影响 |
| 3 | **(d) 测试自身假设** | `exec_tests.ts` L1046（J1 `keep`/`viaParam`/`viaField`）与 L1087（J2 `f`/`caller`）报 `u8 不能隐式进入 i64` | 两处旧单测绕过检查器（用 `compile()`），把 `[]u8` 下标元素（`u8`）直接返回给 `-> i64`（检查器本应报 `E0345`）；返回类型改为 `-> u8`（保持原 `as_slice`/`stabilize` 存活性验证语义不变） | **根本** | 属本单范围测试夹具修正（不改语言/检查器） |
| — | **(a) `gen.ts` / (b) 检查器** | **除既定 `D307` 外，0 条新发现** | 全仓 `spec_corpus`、`seed_10`、`library/std` 与 3×3000 fuzz 零新增 `(a)`/`(b)` 缺陷 | — | — |

---

### 0.6 性能实测对比（基线 vs 严格原型）

| 指标 | 基线（`38319040`） | 严格原型 | 变化幅度 | 是否超过 15% 阈值 |
| :--- | --: | --: | --: | :-: |
| `regress` 42 项总耗时（分项和） | 277.2s（276.6s） | **272.8s** | -1.6% | 否 |
| E18 `jrt_tests` | 1.5s | **1.4s** | -6.7% | 否 |
| E20 `exec_tests` | 8.1s | **8.0s** | -1.2% | 否 |
| E23 `ref_exec` | 18.2s | **17.7s** | -2.7% | 否 |
| E24 `fuzz`（seed 1, n=1000） | 12.5s | **12.1s** | -3.2% | 否 |
| E28 `soundness_matrix --matrix=type` | 20.0s | **18.7s** | -6.5% | 否 |
| E41 Arena 检查消除差分 | 4.1s | **3.7s** | -9.8% | 否 |
| `benchmarks/seed_10` 墙钟（连续 3 轮中位） | 292.6 ms（288.4 / 292.6 / 296.8） | **306.0 ms**（304.9 / 306.0 / 321.4） | **+4.6%** | 否 |
| `benchmarks/seed_10` 参考执行步数 | 344 步 | **344 步** | **+0.0%** | 否 |

> **补丁指标预览（`patch_census.py` 原型 vs 基线）**：合计 `S=54 F=22 T=7 R=284(-1) W=112 K=38 G=9`（7 列零净增，`R` 净减 1）。

---

### 0.7 新增矩阵格子与测试规划（交接单 §3 第 7 条 & 完成标准 2）

1. **E28 `SH/` 段补浮点族接受格**（响应 B2a 验收告知）：
   - 在 `compiler/tools/soundness_matrix.ts` `shellTypeCells()` 新增 **8 格**浮点族接受格（4 壳 `{if, match, catch, ??}` × `{有期望浮点字面量/整数字面量混写, 无期望浮点值与整数字面量混写}`），全部用 `expectRet` 断言精确浮点返回值（`SH/` 由 80 格增至 88 格）。
2. **E28 新增槽位写入矩阵段 `SL/`**（并入 `--matrix=type` 与 `--show=`）：
   - 维度：**9 位置** `{带注解 decl, 无注解 decl, assign, 字段写, 元组分量, 数组元素, 枚举载荷, 形参, 返回}` × **6 槽位族** `{i64, u8, f64, f32, bool, char}` × **3 来源** `{同族字面量, 同族已定型, 异族}` = **162 格**：
     - 其中 `无注解 decl` × `{u8, f32}` × `同族字面量` 共 2 格、`无注解 decl` × 6 槽 × `异族` 共 6 格（无声明注解的绑定其类型直接由右值决定，规范上不存在“无注解声明自身发生异族写入”或无标注定型为 `u8`/`f32`）：**显式标记为跳过并写明原因**（其余 `无注解 decl` 的 `异族` 检验集中在先声明无注解 `var` 再经 `assign` 写入异族的格子里覆盖）；
     - 全部接受格均用 `expectRet` 断言精确返回值（区分 `i64`/`u8`/`f64`/`f32`/`bool`/`char` 结果），全部异族拒绝格锁定 `E0313` / `E0345`；
     - 同步补充同符号无损拓宽（`i8→i64`、`u8→u64`）接受格与窄化/跨符号（`i64→u8`、`i64→i32`、`u8→i64`）拒绝格。
3. **运行时独立兜底测试（`jrt_tests.ts`、`exec_tests.ts` 与 `jenny run --unchecked`）**：
   - `jrt_tests.ts`：覆盖 `coerce()` 判定表全格（整数拒 JS `number`、浮点拒已定宽 `IntV` / 放行 `w===null`、窄化与跨符号拒 / 同符号拓宽放行、`char` 槽、`bool` 槽、可空标量 `"i64?"`/`"f64?"`、补齐后的 `NON_SCALAR_KINDS` 全部 15 类）；`decl`/`assign`/`lwrite`（顶层 + 字段 + 元组 + 数组）/`swapWriteLoc`/`Vec.push`/`allocStack`/`retOk` 槽位族核对；
   - `exec_tests.ts` & `jenny run --unchecked`：断言 H11 `s2a`/`s2b`（及 `s2c`）、H13 `s3a`/`s3b`/`s3e`/`s3f`/`s3g` 在 `--unchecked` 下各自报 `illtyped`（`s3e`/`s3g` 显式传 `c=false` 触发坏臂），`s3c`/`s3d` 报 `fault: INTEGER_OVERFLOW`；补泛型 `__td` 位的正反格（含 `T` 与 `T?`、结构体泛型字段）；补 `D307` `for i in 0..n` 与 `0..=u8.MAX`（256 轮精确计数与 `u8` 位宽断言）。
4. **6 刀撤回变异规划（交接单完成标准 2，实施期在导出副本上逐刀实测）**：
   - M1：撤回 `coerce()` 整数槽拒收 JS `number` → H13 `s3e` 格转红；
   - M2：撤回 `coerce()` 浮点槽拒收已定宽 `IntV` → H11 `s2a` 格转红；
   - M3：撤回 `assign()` / 顶层 `lwrite()` 的 `coerceCellWrite` 核对 → `jrt_tests`/`exec_tests` 槽位写入格转红；
   - M4：撤回字段写入 `coerceFieldWrite` 整型/浮点分族 → `jrt_tests` 字段写入格转红；
   - M5：撤回 `emitReturnCode` 某条返回路径（如非可失败或 `retOk`）的核对 → 返回边界格转红；
   - M6：撤回 `D307` `forStmt` 端点定宽与步进修法 → `u8.MAX` 与 `for i in 0..n` 边界格转红。

---

### 0.8 必做失败关闭（FC）清单（按 AST 消费点与运行时入口系统清点）

| 编号 | 消费点 / 运行时入口 | 失败关闭断言与预期行为 |
| :-: | :--- | :--- |
| **FC-1** | `jrt.ts` `coerce()` 整数分支（`isIntTy(base)`） | 非 `IntV`（含 JS `number`、`boolean`、`CharV`、`null`、非标量对象、`function`、非桩 `undefined`）一律抛 `TypeConfusion`；已定宽 `IntV` 窄化或跨符号一律抛 `TypeConfusion`；无位宽 `w===null` 走 `fit`（越界 `Fault(INTEGER_OVERFLOW)`） |
| **FC-2** | `jrt.ts` `coerce()` 浮点分支（`f32`/`f64`） | 唯一复用 `coerceFloatLitForType`：仅 `number` 与 `IntV(w===null)` 放行，已定宽 `IntV(w!==null)` 及一切非浮点值一律抛 `TypeConfusion` |
| **FC-3** | `jrt.ts` `coerce()` `bool` / `char` / `guard` / 可空标量 `"T?"` | 肯定式判定：`bool` 仅收 `boolean`、`char` 仅收 `CharV`、`guard` 仅收 `GuardV`（或指向它的 `Loc`）、`"T?"` 仅额外放行 `null`；`NON_SCALAR_KINDS` 补齐 `char`/`handle`/`guard`/`hfn`/`res`/`tdict` |
| **FC-4** | `jrt.ts` `decl()` / `envCell()` / `bindPayload()` | 凡带可核对 `slotTy` 的声明（`ValStmt` 带/无注解、`VarStmt` 带/无注解、全部形参、模式解构绑定、`for` 项、闭包捕获），入槽即经 `coerce` 核对并固化 `Cell.ty`（`mut`/`self` 保持 `Loc` 但先验现值） |
| **FC-5** | `jrt.ts` `assign()` / `lwrite(path=[])` / `swapWriteLoc(path=[])` / `arena_rt.ts` `write_single(fp=[])` | 全部顶层槽位写入统一经 `coerceCellWrite` → `coerce()`，禁止绕过核对直接覆盖 `cell.value` |
| **FC-6** | `jrt.ts` `lwrite(path≠[])` / `swapWriteLoc(path≠[])` / `arena_rt.ts` `write_single(fp≠[])` | 删除旧 `checkScalarWrite`；全部字段/元组分量/数组元素写统一经 `coerceFieldWrite`（查 `TypeDesc.fieldTypes` + 泛型 `dicts` / `Rec.elemTy` / `Rec.fieldTys` / 现值兜底）→ `coerce()` |
| **FC-7** | `jrt.ts` 容器写入（`Vec.push`/`insertVec`、`SlotBuf.put`、`allocStack`、`box`、`newHandle`、`arenaAllocObj`） | 带元素/内层 `slotTy`（或 `dicts[0]`）时入槽即 `coerce` 并写入 `Cell.ty`，后续下标/解引用写入自动受护 |
| **FC-8** | `gen.ts` 复合构造（`TupleExpr`、`ArrayLitExpr`、`ConstructExpr` 数组/结构体/记录变体、`call` 位置变体） | 补齐位置变体与记录变体漏掉的 `coerce`；结构体/枚举泛型构造经 `e.inst.ctor` 代换后 `coerce`；元组/数组向 `rt.arr`/`J.fillArr` 传入 `fieldTys`/`elemTy`；`if`/`match` 壳将合流 `e.ty` 下推给臂尾以覆盖 `s3d` |
| **FC-9** | `gen.ts` `emitReturnCode` & `jrt.ts` `retOk` & `closure` & `viaDefault` | 非可失败经 `coerce`，可失败经 `rt.retOk(code, retSlot, st)` 拆箱 `ResV(ok=true)` 后核对；闭包省略 `e.ret` 从 `e.ty` 补齐；`slotTyCode` 先调 `substSelfTy` 展开 trait 默认方法的 `Self` |
| **FC-10** | `gen.ts` `forStmt` 区间循环（**`D307`**） | 按 `s.itemType ?? tyOf(left) ?? tyOf(right)` 定宽初值与上界并经 `binopForType` 计步，`..=` 先判出口防 `u8.MAX` 溢出，循环变量槽记录 `rangeSlot` |
| **FC-11** | `jrt.ts` `binopForType` 移位右操作数 & `call()` 多层 `Loc` 解引（§4.3 连带修复） | 移位 `<<`/`>>` 已定宽右操作数不被强转成左操作数宽度（`core/01 §1.4`）；`call()` 解开 `dyn` 数组/字段元素的多层 `Loc` 链再传 `self` |
| **FC-12** | `D103` 外部桩保护与未列泛型擦除位审计 | 仅 `v === undefined && this.externCalls > 0` 透传 `undefined`；所有“不核对”位置限于 §0.4.3 明确列出的 7 类，不得隐式放行未列出的标量位 |

---

### 0.9 批次 fuzz 种子使用规划

本批次号段为 `[506477000, 506478000)`，已与全局 `docs/tests/fuzz_seeds.json`（`historical_used_seeds` 与 `allocations`）核对零重叠；实施阶段（`IMPLEMENTING`）将顺序取 `506477000`、`506477001`、`506477002` 各跑 `fuzz --n 3000` 并新建 `docs/orchestrator/batches/B-20261128-jrt-slot-family/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），不触碰全局表。

---

## 待裁定项

无阻塞性待裁定项（规范明文已覆盖，且全部实测均符合门槛）。以下两项口径核对请第 0 步核对线复核确认：

1. **定宽整数进入不同宽度整数槽遵循现行规范 `core/01 §1` 与 `§1.4`（策略 W）**：同符号无损拓宽（`i8→…→i64/isize`、`u8→…→u64/usize`）放行并定宽为目标宽度，窄化（`i64→i32`/`u64→u8`）与跨符号（`i64→u8`/`u8→i64`）一律抛 `TypeConfusion`（注：交接单 §3.1 简写为“整型之间不隐式转换”，但 §0.5.2 实测证实策略 E 会误拒 3 处现行合法规范语料/基准；按 `AGENTS.md` 铁律 1 以现行规范为准）。
2. **`H13` `s3c`/`s3d` 在 `--unchecked` 下的预期归类**：`s3c`（`[300, 2]` 进 `u8`）与 `s3d`（`(300, 2)` 进 `u8`，实施期补壳下推 `want` 后触发）属无位宽整数字面量（`w === null`）越界，按交接单 §3.1“`w === null` 字面量仍按目标宽度 `fit`（越界照旧报）”抛 **`Fault("INTEGER_OVERFLOW")`**（`kind: "fault"`），而非 `TypeConfusion`（`kind: "illtyped"`）；其余 8 例（`H11` `s2a`～`s2c`、`H13` `s3a`/`s3b`/`s3e`/`s3f`/`s3g`）全部报 **`TypeConfusion`（`illtyped`）**，其中无 `drv()` 的 `s3e`/`s3g` 须显式传入 `c = false` 触发坏臂。

---

## 影响面预测

本单不修改检查器（`D308` 实测零误报，不纳入检查器改动），静态诊断预期零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 做了什么

- 完成第 0 步触点扫描、全部槽位写入与函数返回边界点清点、结构设计卡（含单一 `coerce()` 判定表与泛型擦除清单）、导出副本全仓原型扫雷与性能对比实测，以及探针脚本 [`run_step0_probes.ts`](../../tests/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts) 提交。

## 提交

- 见 `git log --grep='^Task: T-20261128-jrt-slot-family-tags'`。

## 验证

- 第 0 步导出副本原型实测（详情见 §0.5、§0.6）：
  - `node tools/regress.ts`：**42 / 42 通过**，总耗时 **272.8s**（基线 277.2s，-1.6%）；E23 `0/0`（`拒绝且 illtyped 284→321`）、E24 `0/0`（`拒绝且 illtyped 163→184`）、E28 异常 `0`、E41 75 例分歧 `0`；
  - `benchmarks/seed_10`：**19 / 19 `pass`**，3 轮中位墙钟 **306.0 ms**（基线 292.6 ms，+4.6%），参考执行 **344 步**（基线 344 步，+0.0%）；
  - `library/std/`：6/6 非 `mem` 模块 `pass`（`mem` 为基线既有 `unrunnable`）；
  - 批次号段 3 种子 × `fuzz --n 3000`（`506477000`～`506477002`）：健全性缺陷全部 **0 / 0**，R5b=0；
  - `patch_census` 预览：合计 `S=54 F=22 T=7 R=284(-1) W=112 K=38 G=9`（7 列零净增）。
- 本提交工作区基线自检：`docs_audit` 与 `run_step0_probes.ts` 在提交前实测确认。

## 没做 / 交接

- 当前为第 0 步（`STEP0_IMPL`），未提交编译器源码修改；待第 0 步核对通过后进入实施阶段（`IMPLEMENTING`）按本设计卡落地代码、矩阵、撤回变异与批次 `fuzz_seeds.json` 登记。

## 需留意事项（告知）

- **规范与交接单措辞差异核对（策略 W）**：现行规范 `core/01 §1` 与 `§1.4` 允许同符号无损拓宽（`i8→i64`、`u8→u64` 等）、禁止窄化与跨符号；原型实测证实若按交接单简写禁止同符号拓宽（策略 E），会误拒 `E0345-P1`、`E0345-P74`、`B05_order_pipeline` 3 处合法程序；设计卡按规范采用策略 W。
- **两项 SOP §4.3 连带修复与两处旧测试夹具修正**：扫雷发现 `jrt.ts` `binopForType` 误对移位量强转（违反 `core/01 §1.4`）与 `call()` 漏解 `dyn` 数组元素多层 `Loc`，均满足 §4.3 四项门槛并纳入设计卡；`exec_tests.ts` L1046/L1087 两处绕过检查器的旧单测非法返回 `u8` 给 `-> i64`，将在实施期修正为 `-> u8`。
- **`D308` 实测零误报，不改检查器**：类型集泛型体内整数字面量经 `rt.lit` 无位宽路径在槽位与返回边界均能按 `__tdN.name` 正确定型，`D308` 保持开放。
- **`H13` `s3c`/`s3d` 归类与 `s3e`/`s3g` 驱动说明**：`s3c`/`s3d` 为无位宽字面量 `300` 进 `u8` 越界，按 `fit` 规则报 `Fault("INTEGER_OVERFLOW")` 而非 `TypeConfusion`；`s3e`/`s3g` 无 `drv()` 且 `--all` 默认对 `bool` 只传 `true`，单测须显式传 `c = false` 触发坏臂；实施期将在 `if`/`match` 壳下推合流类型以使 `s3d` 同步触发 `INTEGER_OVERFLOW`。

## 流程摩擦

无。
