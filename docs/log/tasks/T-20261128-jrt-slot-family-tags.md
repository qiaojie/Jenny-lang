# T-20261128-jrt-slot-family-tags：`jrt` 槽位写入与函数返回边界类型族核对 + `coerce` 规则统一 + `D307`（B2b）

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261128-jrt-slot-family-tags.md) · [Wave 1 尾部加固方案 §2 B2b](../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) · [批次计划](../../orchestrator/batches/B-20261128-jrt-slot-family/plan.md) · [B2a 日志](./T-20261127-jrt-strict-eq-binop.md)
- **分支和起点：** `orch/T-20261128-jrt-slot-family-tags`，基准 `HEAD` `38319040`（`origin/develop` `b05bf27a`）

---

## 0. 第 0 步结构设计卡

### 0.1 现行规范依据（逐字引证，不改规范）

1. **[`core/01 §1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（标量类型与转换铁律，L13–27）**：
   - “同符号无损拓宽自动完成（`u8→u16→…`、`i8→…→i64`、`f32→f64`）；”
   - “窄化、浮点转整、跨符号转换**必须显式** `.as<T>()`（或带检查的 `.try_as<T>()?`）；两者的结果规则见 §1.3；”
   - “平台字长：`isize` `usize`，与指针等宽的平台条件透明类型别名（`@builtin(target_alias)`：64 位下展开为 `i64`/`u64`，32 位下展开为 `i32`/`u32`）”；
   - “布尔/字符：`bool` 1B；`char` 4B（Unicode 标量值）”。
2. **[`core/01 §1.1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（字面量定型，G-41 后，L29–48）**：
   - 第 1 条约束来源：① 绑定标注、② 形参类型、③ 二元运算另一操作数、④ 返回类型、⑤ 字段类型、⑥ `if`/`match` 分支合流、⑦ `match` 模式、⑧ 下标 `isize`、⑨ 类型构造 `i64 { 42 }`、⑩ 数组/元组字面量逐元素递归定型、⑪ 数组构造元素、⑫ 变体位置载荷、⑬ 区间端点取循环变量标注或另一端点的类型（`for i in 0..n` 取 `n` 的类型）；
   - 第 3 条：“超出范围报 `E0313_LITERAL_OUT_OF_RANGE`，不做隐式截断”；
   - 第 4 条：“浮点字面量只能定型为浮点类型，出现在整数上下文报 `E0313`；整数字面量可定型为浮点类型，前提是其值能被目标类型**精确表示**（`val x: f64 = 3`），否则报 `E0313`”。
3. **[`core/01 §1.3`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（算术与转换的故障语义，L55–67）**：
   - 整数溢出报 `INTEGER_OVERFLOW`；浮点遵循 IEEE 754 不产生故障；显式转换走 `.as<T>()` / `.try_as<T>()`。
4. **[`core/01 §1.4`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（类型兼容，L69–92）**：
   - 第 1 条检查位置：`val`/`var` 标注初值、赋值、实参、`return` 值、构造字段与位置初始化项、字段默认值、模式类型头、条件、`&&`/`||`/`!`、算术/位/比较（“**移位量除外**，定义了 `@operator` 的类型按其签名”）、下标、可迭代源；
   - 第 2 条兼容关系 $S \preceq T$：相同类型；`never` 兼容任何类型；`isize`/`usize` 按目标展开比较；**转换铁律（§1）的同符号无损拓宽**；`S ⪯ T?`、`null ⪯ T?`、`S? ⪯ T?`；`S ⪯ T ! E`、`S ! E ⪯ T ! E`；元组逐分量；定长数组须长度相等且元素类型相同；
   - 第 3 条字面量规则：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点；`null` 只兼容可空类型；
   - 第 5 条：“`jrt`（JavaScript 参考执行）是参考执行的裁判，不是检查器漏报的运行期兜底：检查器接受的程序 `jrt` 可证其运行时形态”。
5. **[`surface/03 §6.1`](../../design/specs/surface/03_std_library.md)（`std.mem` 原语）**：`swap<T>(mut a: T, mut b: T)`、`replace<T>(mut dest: T, own src: T) -> T`、`take<T>(mut dest: T?) -> T?` 均为同类型槽位写入（不析构旧值直接交回）。

> **规范与交接单口径核对（已由第 0 步核对线确认，无需用户裁定）**：
> 1. **策略 W（定宽整数同符号无损拓宽）**：交接单前言与 §3 第 1 项第 3 条简写为“按‘整型之间不隐式转换’收紧”，但现行规范 [`core/01 §1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 转换铁律第 1 条（“同符号无损拓宽自动完成：`u8→u16→…`、`i8→…→i64`、`f32→f64`”）、[`§1.4`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 第 2 条（“转换铁律（§1）的同符号无损拓宽”）与第 5 条（“检查器接受的程序 `jrt` 可证其运行时形态”）并无“整型之间不隐式转换”原文，仅禁止**窄化**（如 `i64→i32`/`u64→u8`）与**跨符号**（如 `i64→u8`/`u8→i64`/`i8→u16`）。第 0 步导出副本实测（见 §0.5.2）证实策略 E 会误拒 `E0345-P1.jn`、`E0345-P74.jn` 与 `B05_order_pipeline` 3 处合法程序；第 0 步核对线已逐字核对规范并确认采用**策略 W**（同符号无损拓宽放行并定宽，窄化与跨符号抛 `TypeConfusion`）。同时按 [`core/01 §1.4`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 第 2 条，**元组支持逐分量同符号无损拓宽**（见 §0.4.1 元组 `coerce()` 重挂标签设计），而**定长数组元素不按拓宽转换**（`[N]T` 的 `elemTy` 保持精确类型）。
> 2. **`H13` `s3c`/`s3d` 在 `--unchecked` 下的精确预期**：两例均为无位宽整数字面量 `300` 进 `u8` 越界，第 0 步核对线已按交接单 §3.1“`w === null` 字面量仍按目标宽度 `fit`（越界照旧报）”确认其应报 **`Fault("INTEGER_OVERFLOW")`**（`kind === "fault"` 且 `fault === "INTEGER_OVERFLOW"`，测试断言须精确锁定这两项，不写成笼统的“非 `pass`”）；其余 8 例（`H11` `s2a`～`s2c`、`H13` `s3a`/`s3b`/`s3e`/`s3f`/`s3g`）全部报 **`TypeConfusion`（`kind === "illtyped"`）**。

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
- 检索命令 1（`Cell` 构造与全部直接 `.value =` / `.f[...] =` 写点）：
  `grep -nE '\.value\s*=|\.f\[[^]]+\]\s*=|checkScalarWrite|new Cell\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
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
| 7 | `for` 区间循环项（**`D307`**） | `gen.ts:2503–2531` | `jrt.ts:1424` `decl` | 仅带 `s.itemType` 时 | `s.itemType ?? s.itemTy ?? nonLitEndTy ?? tyOf(left) ?? tyOf(right)`（优先非字面量端点，见 §0.5.3 5 种写法实测） | 初值/上界 `coerce` 定宽、步进经 `binopForType`、`decl(..., rangeSlot)` |
| 8 | `for` 借用 / `enumerate` / `for own` 项 | `gen.ts:2560–2605,2649–2653` | `bindPayload` / `decl` | **否** | `s.itemType ?? s.itemTy`、`s.secondType ?? s.secondTy`、枚举索引 `"isize"` | 全部传 `slotTy` 入 `bindPayload`/`decl` |
| 9 | 闭包捕获（栈 `copy` / `heap fn` `envCell` / 借用） | `gen.ts:1803,1812,1827,1868` | `jrt.ts:1785` `envCell`、`decl` | **否** | `capTypes.get(c.name)` | `envCell(..., slotTy)` 与 `decl(..., slotTy)` 均传族标签 |
| 10 | `catch` 绑定 / `old` / `result` / 内部临时 | `gen.ts:1903,1929,3161,2544,2631,4674` | `decl` | 否 | 内部槽或 `error`（非标量） | 非标量或内部句柄槽，标签 `null`（见 §0.4.3） |

#### B. 槽位与路径写入入口（`assign` / `store` / `lwrite` / `swapWriteLoc` / `arena` 及全量直接写点审计）

| # | 位置 / 语义 | `gen.ts` 发射点（基线行号） | 运行时入口（基线行号） | 现行是否核对 | 目标类型来源 | B2b 方案 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| 11 | 顶层变量赋值 `x = e` | `gen.ts:2382–2391` | `jrt.ts:5115` `store` → `assign`（`1546`）/`lwrite` | **否** | 宿主 `Cell.ty`（兜底：现值标量族） | `assign` 调 `coerceCellWrite(c, v, site)` → 统一 `coerce`（含元组重挂标签） |
| 12 | 顶层位置写（`mut` 形参、`*p = v`、`vec[i] = v`、`stack[i] = v`） | `gen.ts:2400,2409,4777,4780` | `jrt.ts:1588` `lwrite`（`path=[]`：`1594`） | **否** | `l.cell.ty`（兜底：现值标量族） | `lwrite` `path.length === 0` 调 `coerceCellWrite` → 统一 `coerce`（含元组重挂标签） |
| 13 | 字段 / 元组分量 / 定长数组元素写（`s.f = v`、`t.p0 = v`、`a[i] = v`） | `gen.ts:2400,2409,4777,4780` | `jrt.ts:1588` `lwrite`（`path≠[]`：`1604`） | 旧 `checkScalarWrite`（混整型/浮点，漏 `char`、漏可空） | `resolveRecFieldTy(r, key)`（`TypeDesc.fieldTypes` + 泛型 `r.dicts` / `Rec.elemTy` / `Rec.fieldTys`，兜底现值） | 删除 `checkScalarWrite`；统一调 `coerceFieldWrite` → 统一 `coerce`（含结构体元组字段重挂标签） |
| 14 | 复合赋值 `lv op= rhs`（标量路径） | `gen.ts:2412–2423,4785` | `jrt.ts:3584` `compoundAssign` → `store`/`lwrite` | 间接经 `store`/`lwrite` | 同 #11–#13 | 经统一后的 `store`/`lwrite` 自动核对 |
| 15 | `std.mem.swap` / `replace` / `take` | `gen.ts:4044–4066` | `jrt.ts:1632` `swapWriteLoc`（`1643`/`1656`） | 仅做 `w===null` 整数 `fit` | `l.cell.ty` / `resolveRecFieldTy`（兜底现值） | 统一改调 `coerceCellWrite` / `coerceFieldWrite` → `coerce` |
| 16 | `@safe` Arena 单次写（`p.set(v)`、`*p = v`、`p.f = v`、`s[i] = v`） | `gen.ts:4802–4836` | `arena_rt.ts:1166–1189` `write_single`（`1179`/`1186`） | `fp.length === 0` **无核对**；`fp.length > 0` 走旧 `checkScalarWrite` | `cell.ty` / `resolveRecFieldTy`（兜底现值） | 统一改调 `host.coerceCellWrite` / `host.coerceFieldWrite` → `coerce` |
| 16a | 内部非标量写：弱柄悬空归零（C15） | 运行时内部调用 | `jrt.ts:978,986` `normalizeWeakSlot` | 不核对（非标量） | 宿主恒为 `HandleV`（`weak` 句柄） | **显式列明不核对**：C15 死弱柄内部回写 `null`（不改可观测语义、不递增 `gen`），见 §0.4.3 #8 |
| 16b | 内部非标量写：静态字符串视图归一化 | 运行时内部调用 | `jrt.ts:2898` `dynOf`（`staticStrView`） | 不核对（非标量） | 宿主恒为静态 `string` 文本 | **显式列明不核对**：栈 `dyn` 借用时将命名槽内静态串原地归一化为 `View`，见 §0.4.3 #8 |
| 16c | 内部非标量写：`@operator(own self)` 复合赋值回写 | `gen.ts:2412–2423` | `jrt.ts:3608,3622` `compoundAssign` | 不核对（非标量） | 前置守卫 `(base.k === "rec" \|\| base.k === "enum") && base.t !== "[]"` | **显式列明不核对**：宿主恒为用户自定义名义 `struct`/`enum`（非元组/非标量），属 §0.4.3 #1 |

> **全量直接写点审计闭合（FC-12）**：检索命令 1 命中 `compiler/runtime/jrt.ts` 与 `arena_rt.ts` 全部 **13 处**直接写点（8 处 `.value =`：`jrt.ts:169,978,1546,1594,1643,2898,3608`、`arena_rt.ts:1179`；5 处 `.f[...] =`：`jrt.ts:986,1604,1656,3622`、`arena_rt.ts:1186`）。其中 8 处全部收口进 `coerce`（含 `Cell` 构造调用方），其余 5 处（#16a/#16b/#16c）全为非标量内部写点并已显式登记，零隐式放行。

#### C. 复合构造、容器写入与载荷边界

| # | 位置 / 语义 | `gen.ts` 发射点（基线行号） | 运行时入口（基线行号） | 现行是否经 `coerce` | 目标类型来源 | B2b 方案 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| 17 | 元组分量 `(e0, e1, ...)` | `gen.ts:3296–3301` | `jrt.ts:3443` `arr` | **否** | `want(TypeTuple) ?? this.tyOf(e)`（并修 `armTail` 不泄漏外层函数 `fn.ret`） | 逐分量 `coerce` 并挂 `{ fieldTys }`；流向更宽元组目标位时由统一 `coerce()` 复制并重挂 `fieldTys`（见 §0.4.1） |
| 18 | 数组字面量 `[e0, e1, ...]` | `gen.ts:3296–3301` | `jrt.ts:3443` `arr` | 仅外层 `val` 注解有 `mapArr` | `want(TypeArray) ?? this.tyOf(e)` | 逐元素 `coerce` 并挂精确 `{ elemTy }`（`core/01 §1.4` 定长数组元素不做拓宽转换） |
| 19 | 数组构造 `[N]T { ... }` / `{ fill: v }` | `gen.ts:4476–4494` | `jrt.ts:3443` `arr` / `run.ts:55` `fillArr` | 是（标量与裸 `T`） | `h.elem` | 统一经 `slotTyCode(h.elem)` 覆盖可空标量/元组/类型集，并挂精确 `{ elemTy }` |
| 20 | 结构体构造 `S { f: v }` & 省略默认值 | `gen.ts:4514–4548` | `jrt.ts:1685` `rec` | 是（非泛型字段） | `fd.type`（补齐泛型实参 `e.inst.ctor` 代换） | 补齐泛型实参代换并支持元组字段 `coerce` 重挂标签；`emitType` 同步发标量/可空/元组/泛型 `fieldTypes` |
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
   - **递归元组族标签（与现有 `TypeDict.name` 元组格式完全一致）**：`"(T0, T1, ...)"` 与可空元组 `"(T0, T1, ...)?"`（支持任意层嵌套，如 `"(i64, i64)"`、`"((i64, u16), i64)"`、`"(i64, _)"`、`"(i64, i64)?"`；非标量/不核对分量占位 `"_"`，全 `"_"` 元组归一为 `null`）。因为 `TypeDict.name` 现已将元组类型表示为 `"(i64, i64)"`，泛型形参 `T` 实例化为元组时无需额外机制即可直通同一路径。
   - 其余类型名（结构体、枚举、容器、字符串、泛型擦除不可知位等）一律归一为 `null`，热路径只需一次 `c.ty !== null` 判空。
2. **元数据附着在现有运行期对象上（零平行表）**：
   - `Cell.readonly ty: string | null`（由 `decl`/`envCell`/`bindPayload`/`box`/`newHandle`/`allocStack`/`arenaAllocObj`/`push`/`insertVec`/`slotPut` 传入，含标量、可空标量、元组及可空元组）；
   - `TypeDesc.fieldTypes?: Readonly<Record<string, string | number | { readonly tp: number; readonly nullable: true }>>`（由 `emitType` 一次性登记，含标量、可空标量、**元组字段如 `t: "(i64, i64)"`** 及泛型形参下标 `tp`，运行期从 `r.dicts?.[tp]` 取 `.name`）；
   - `Rec.fieldTys?: readonly (string | null)[]` / `Rec.elemTy?: string | null`（仅 `t === "[]"` 元组/数组在含可核对分量/元素时由 `rt.arr` / `J.fillArr` 挂上；**定长数组 `elemTy` 保持精确类型**，因 `core/01 §1.4` 第 2 条规定定长数组元素不按拓宽转换）。
3. **元组同符号拓宽流入重挂标签（统一纳入单一 `coerce()` 口径）**：
   - 触发场景：`core/01 §1.4` 第 2 条允许元组逐分量同符号无损拓宽（如 `val a: (i32, i32) = (1, 2); var t: (i64, i64) = a; t.p0 = 5000000000`）。若仅在 `rt.arr` 构造时挂一次 `Rec.fieldTys`，则 `t` 仍带 `["i32", "i32"]`，后续写入 `5000000000` 将被误报 `INTEGER_OVERFLOW`。
   - 统一方案：在 `coerce(v, ty, site)` 中识别元组标签 `parseTupleSlotTy(base)`（按平衡括号拆分顶级逗号分量 `parts`，长度 ≥ 2）：
     1. 校验 `v` 必须是 `Rec` 且 `v.t === "[]"` 且 `v.f.length === parts.length`（否则抛 `TypeConfusion`；可空元组 `"(...)?"` 允许 `v === null` 原样返回）；
     2. 对每个分量 `i`：若 `parts[i] !== "_"`，递归调用 `coerce(v.f[i], parts[i], site)`（自动完成同符号无损拓宽定宽、嵌套元组递归重挂，并在窄化/跨符号/跨族时抛 `TypeConfusion`）；若 `parts[i] === "_"`，原样保留该分量；
     3. **复制生成新 `Rec`**（`{ ...v, f: nextFields, fieldTys: nextFieldTys }`，其中 `nextFieldTys[i] = parts[i] === "_" ? (v.fieldTys?.[i] ?? null) : parts[i]`），不原地改写源元组 `a` 的 `Rec.fieldTys`（保证源绑定 `a: (i32, i32)` 若可写或再读仍维持 `["i32", "i32"]`，且浅移非平凡分量不触发额外析构或所有权重复）。
   - `gen.ts` 配合：`slotTyCode(t)` 支持递归编码 `TypeTuple` 与 `TypeNullable(TypeTuple)`（含分量中的裸泛型形参 `T` → `__tdN?.name ?? "_"`，全 `"_"` 返回 `null`），`emitType` 对结构体元组字段发射对应 `fieldTypes` 字符串。
   - **6 类目标位全覆盖**：带注解 `decl`、`assign`/`lwrite`、形参（含只读/`own`）、`return`、结构体字段（构造 + 重赋值）、泛型 `T` 实例化为元组（经 `__tdN.name`）全部经同一 `coerce()` 入口自动完成校验与重挂标签。
4. **删除 `checkScalarWrite`，全运行时只保留 `coerce()` 一张判定表**：
   - `assign()`、顶层 `lwrite()`、`swapWriteLoc()`、`arena_rt.ts` `write_single(fp=[])` 统一调 `coerceCellWrite(cell, v, site)` → 调 `coerce()`；
   - 字段/元组/数组 `lwrite()`、`swapWriteLoc()`、`arena_rt.ts` `write_single(fp≠[])` 统一调 `coerceFieldWrite(rec, key, v, site)` → 调 `coerce()`；
   - 当手调 4 参数 `rt.decl` 或无标签容器槽的 `ty === null` 时，兜底函数 `coerceAgainstExisting(old, v, site)` **仅核对标量族（整数/浮点/`bool`/`char`/非标量），绝不按现值推断位宽与符号**；元组整体写进无标签位或 `coerceTupleRec` 的 `"_"` 未核对分量位时，剥离源 `fieldTys`（不将源窄标签当作目标声明继续核对，返工 F3）；
   - `coerce()` 浮点分支**直接复用 B2a 唯一的 `coerceFloatLitForType(base, v)`**，全运行时只保留这一份“仅转 `w === null` 无位宽整数字面量”的规则；
   - `coerce()` 采用**肯定式白名单判定**，确保任何非目标族的值（含全部 15 类对象、JS `number`、`boolean`、`function`、非桩 `undefined`、`null`、`Loc` 等）均 fail-closed 抛 `TypeConfusion`；原 `NON_SCALAR_KINDS` 黑名单已无消费者，返工 N2 已彻底删除。

#### 0.4.2 收紧后的单一判定表（`coerce(v, ty, site)`：槽位族 × 值族）

| 目标槽位族 `ty` \ 输入值 `v` | `IntV(w=null)` 无位宽字面量 | `IntV(w≠null)` 同符号且 `bits(w)≤bits(ty)` | `IntV(w≠null)` 窄化或跨符号 | `number` (`f32`/`f64`) | `boolean` | `CharV` | `Rec(t="[]")` 元组 | `null` | `undefined`（非外部桩 / 调过外部桩 `D103`） | `GuardV` | 其他非标量对象 / `function` / `Loc` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **整数槽 `i8..usize`** | `fit` 定宽（越界报 `Fault(INTEGER_OVERFLOW)`） | 放行并定宽为 `ty`（`core/01 §1`） | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **浮点槽 `f32`/`f64`** | 复用 `coerceFloatLitForType` 转为 `number`（`f32` `fround`） | **TC** | **TC** | 放行（`f32` `fround`） | **TC** | **TC** | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **`bool` 槽** | **TC** | **TC** | **TC** | **TC** | 放行 | **TC** | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **`char` 槽** | **TC** | **TC** | **TC** | **TC** | **TC** | 放行 | **TC** | **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **可空标量 `"T?"`** | 同 `T` | 同 `T` | **TC** | 同 `T` | 同 `T` | 同 `T` | **TC** | **放行** | **TC** / 透传 `D103` | **TC** | **TC** |
| **元组槽 `"(T0, ...)"` / 可空 `"(...)?"`** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | 校验元数相等 → 逐分量递归 `coerce` → 返回重挂 `fieldTys` 的新 `Rec`（任一分量非法或元数不符 **TC**） | 仅 `"(...)?"` **放行**，余 **TC** | **TC** / 透传 `D103` | **TC** | **TC** |
| **`"guard"` (`borrow`)** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | 放行 | `Loc→GuardV` 放行，余 **TC** |
| **`null` / 其余非标量名（非元组、非 `guard`）** | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 | 原样返回 |

> 注：表中 **TC** = `throw new TypeConfusion(...)`（`corpus.ts` `unitOutcome` 计为类型健全性缺陷 `illtyped`）；`isize`/`usize` 按 `core/01 §1.5` 64 位模型分别等价 `i64`/`u64`；`f32` 与 `f64` 在 JS 抽象机中同以 `number` 表示（`f32` 写入经 `Math.fround` 截断单精度），抽象机不单独区分 `f64` 值进入 `f32` 槽的 JS 载体族（该检查由静态 `E0345` 承担，见下方“不核对”清单）；定长数组 `[N]T` 不走元组拓宽分支，其 `elemTy` 保持精确类型。

#### 0.4.3 泛型擦除策略与“不核对”位置逐处清单

- **泛型有字典位（全部核对）**：
  - 泛型函数/方法裸形参 `T`、`T?`、含 `T` 的元组（如 `(T, i64)`）及类型集形参 `<T: Numeric>` / `<T: Float>` / `<T: A | B>`：均有前导字典 `__tdN`，`slotTyCode` 直接发射 `(__tdN?.name ?? null)`、`(__tdN?.name ? __tdN.name + "?" : null)` 或元组拼接表达式；运行期实例化为标量或含标量元组（`TypeDict.name === "(i64, i64)"`）即自动经 `coerce()` 核对并重挂标签，实例化为非标量结构体则 `normalizeSlotTy` 归 `null` 不误报；
  - 泛型结构体字段 `struct S<T> { x: T }`、`Vec<T>`、`SlotBuf<T>`：`r.dicts` / `v.dicts` 保存实例实参字典，写入时按 `dictSlotTy` 实时取标量/元组族核对；
  - 泛型结构体/枚举构造式 `S<f64> { x: ... }`、`E.V(...)`：从 `e.inst.ctor` 代换具体实参后在构造边界即核对。
- **逐处显式列明“不核对”位置与原因（不静默放行未列出的位置，满足 FC-12；“不核对”指不核对声明位宽与符号——`coerceAgainstExisting` 仅拦跨标量族写入，且元组写入无标签位时剥离源 `fieldTys`，绝不按现值猜测窄位宽）**：
  1. **非标量名义/容器槽**（`struct`/`enum`/`String`/`str`/`literal`/`Vec`/`[]T`/`heap T`/`handle T`/`arena T`/`fn`，不含已纳入 `coerce()` 的标量分量元组与 `guard`）：本单聚焦标量族、元组标量分量与 `borrow` 守卫边界，名义记录与枚举跨类型比较已由 B2a `eq()`/`valCmp()` 覆盖，方法/字段/句柄/arena 访问已有各自 `recOf`/`vecOf`/`handlePointee`/表项 `typeId` 运行期校验；
  2. **栈 `dyn Trait` / `heap dyn Trait` 槽**：值类型在静态处被擦除为 Trait 对象（槽内为 `Loc` 胖指针或 `Box`），动态类型核对在方法分派 `recvNode` 与向下转型 `matchAt`/`dynCast` 处完成；
  3. **泛型结构体字段的深层含参嵌套**（如 `struct S<T> { pair: (T, i64) }` 的 `fieldTypes` 未展开含参复合字段，或未传 `dicts` 的 `Vec.new()` 外部构造）：结构体 `fieldTypes` 覆盖具体标量/可空标量/具体元组字段以及裸 `T`/`T?` 泛型字段；其余深层含参嵌套字段在构造时经 `e.inst.ctor` 代换核对，后续字段写入依赖现值兜底 `coerceAgainstExisting`；
  4. **外部函数桩 `rt.extern(...)` 返回 `undefined`（`this.externCalls > 0`）**：依据台账 `D103`，外部桩返回 `undefined` 不是抽象机真实值，须透传给 `decl` 标 `uninit` 并在读取时走 `READ_UNINIT (viaExtern)` 归入 `unverified`，避免误计健全性缺陷；
  5. **`f64` 值进入 `f32` 槽的窄化区分**：`jrt` 将 `f32` 与 `f64` 统一表示为 JS `number`（无装箱标签，避免浮点算术性能回归），`coerce(v, "f32")` 仅做 `Math.fround`，`f64 → f32` 窄化仍由检查器 `E0345` 拦截；
  6. **未经过检查器的无注解 `val x = e` 且初值为 `null` / 不可知动态值**：`s.typeAnn` 与 `tyOf(s.value)` 均为 `null` 且初值无标量信息时，`Cell.ty = null` 不核对；
  7. **`--unchecked` 绕过检查器时省略 `e.ret` 的闭包与未单态化函数**：若 `e.ret === null` 且 `e.ty` 缺失，返回边界目标类型为 `null`，不核对；
  8. **运行时 3 处非标量内部直接写点（对应 §0.3 B #16a～#16c，共 5 行）**：
     - `jrt.ts:978,986` `normalizeWeakSlot`：C15 死弱柄内部写 `null`（宿主恒为非标量 `HandleV`）；
     - `jrt.ts:2898` `dynOf`（`staticStrView`）：栈 `dyn` 借用时命名槽静态串原地转为 `View`（宿主恒为非标量文本）；
     - `jrt.ts:3608,3622` `compoundAssign` `@operator(own self)` 写回：受 `(base.k === "rec" || base.k === "enum") && base.t !== "[]"` 守卫，宿主恒为用户自定义名义 `struct`/`enum`（属第 1 类非标量名义类型）。

#### 0.4.4 `D308` 实测结论（交接单 §3 第 6 条）

在导出副本严格原型上运行 [`run_step0_probes.ts`](../../design/archive/v0.2-acceptance-probes/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts) §3（覆盖 `<T: Numeric>` 与 `<T: Float>` 泛型体内的带注解 `val a: T = 1`、变量 `var b: T = 2`、赋值 `b = x + 1`、`b = 2`、元组 `(1, x)`、数组 `[1, 2]`、比较 `x == 1`、浮点方法 `x.total_cmp(1)`、泛型结构体 `BoxN<T> { v: 1 }`，并分别以 `i64` / `u8` / `f64` / `f32` 实例化）：
- **实测结果：`check: accepted []`，`run: pass`（零误报，精确值断言全通过）**。
- **原因**：`D308` 使整数字面量在 AST 上落成 `e.ty = i64`，`gen.ts` `LiteralExpr` 对 `i64` 仍发射**无位宽** `rt.lit("1")`（`w === null`），因此到达槽位/算术/容器/返回边界时，统一经 `coerce()` / `coerceFloatLitForType()` 按 `__tdN.name` 正确定型为 `f64`/`f32`/`u8`/`i64`，不会触发已定宽 `IntV` 误报。
- **结论**：本单**不修改检查器**，`D308` 保持开放（后续由切片 C `D41` 推导引擎重构一并根治）。

---

### 0.5 第 0 步导出副本原型改动摘要、全仓扫雷实测与归类表

#### 0.5.1 原型改动摘要（仅在 `/tmp/jenny_b2b_proto` 验证，已清理未提交；探针已提交至 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts`）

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
| `H11` / `H13` `--unchecked`（坏分支实参） | 跨族 8 例全部 **`illtyped`**；越界 `s3c` 报 **`fault (INTEGER_OVERFLOW)`** | 详见下表（已定位 `s3d` 为 `(a)` 类 `gen.ts` `armTail`→`retValue` 泄漏外层 `fn.ret` bug，纳入 §0.5.4 #4 修复后 `s3d` 精确触发 `fault: INTEGER_OVERFLOW`） |
| `D307` 区间 5 种写法端点 `e.ty` 核对（[`run_step0_probes.ts`](../../design/archive/v0.2-acceptance-probes/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts) §2） | **5/5 写法端点与 `itemTy` 均为 `u8`** | 实测 `0..n`、`n..10`、`0..=u8.MAX`、`0..=hi`、`for i: u8 in 0..10` 全部 `check diags: []`、`itemTy=u8`、`left.ty=u8`、`right.ty=u8`；仍采用 `s.itemType ?? s.itemTy ?? nonLitEndTy ?? tyOf(left) ?? tyOf(right)` 兜底防泛型区间退化 |
| 元组同符号拓宽 6 场景探针（[`run_step0_probes.ts`](../../design/archive/v0.2-acceptance-probes/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts) §4） | 检查器 **全部 `accepted []`** | 覆盖 `decl`、`struct` 字段构造+重赋值、`return`、形参、泛型 `id<(i64, i64)>`、嵌套元组 `((i32, u8), i8)→((i64, u16), i64)` 后写入超 `i32` 大数，实施期经 `coerce()` 重挂 `fieldTys` 全绿 |

**H11 / H13 `--unchecked` 基线 vs 原型对照实测（显式传坏分支实参）：**

| 探针 | 触发实参 | 基线结果 | 原型结果 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `H11/s2a` | `s2a(1_i64)` | `pass` | **`illtyped`**（`int 不能定型为 f64`） | 命中返回边界 `coerce` + 元组 `p0` 键归一 |
| `H11/s2b` | `s2b(true, 1_i64)` | `pass` | **`illtyped`**（`int 不能定型为 f64`） | 同上 |
| `H11/s2c` | `s2c(1_i64)` | `illtyped`（误读 `undefined cmp number`） | **`illtyped`**（`跨族运算 int > number`） | 元组 `p0` 读出真实 `i64` 后命中 B2a 跨族比较 |
| `H13/s3a` | `s3a(false, (0, 0))` | `pass`（`drv` 延迟在 `r > 2` 才报） | **`illtyped`**（`number 不能定型为 i64`） | 在 `s3a` 返回边界即拦截 |
| `H13/s3b` | `s3b(false, (0, true))` | `illtyped`（`int 不能定型为 bool`） | **`illtyped`**（`int 不能定型为 bool`） | 返回边界拦截 |
| `H13/s3c` | `s3c(false, [1, 2])` | `fault`（`INTEGER_OVERFLOW: 300 超出 u8`） | **`fault`**（`INTEGER_OVERFLOW: 300 超出 u8`） | `w===null` 字面量越界按 §3.1 走 `fit`，精确锁定 `kind=fault` + `INTEGER_OVERFLOW` |
| `H13/s3d` | `s3d(false, (1, 2))` | `pass` | `pass`（纳入 §0.5.4 #4 修复后精确为 **`fault: INTEGER_OVERFLOW`**） | 根因已定位：`gen.ts:3423` `armTail` 调 `retValue(e)` 把外层 `fn.ret.type`（`bool`）错当 `want` 传给 `(300, 2)`，掩盖了 `TupleExpr.ty = (u8, u8)` |
| `H13/s3e` | `s3e(false, (0, 0))` | `pass` | **`illtyped`**（`number 不能定型为 i64`） | 返回边界拦截（注意 `--all` 默认对 `bool` 只传 `true`，单测须显式传 `false`） |
| `H13/s3f` | `s3f(true, (0, 0))` | `pass` | **`illtyped`**（`number 不能定型为 i64`） | 返回边界拦截（`--all` 亦可直接命中） |
| `H13/s3g` | `s3g(false, [0, 0])` | `pass` | **`illtyped`**（`number 不能定型为 i64`） | 返回边界拦截（同 `s3e`，须显式传 `false`） |

#### 0.5.4 扫雷新发现逐条归类表与 SOP §4.3 四项门槛判定

| # | 类别 | 发现位置与现象 | 根因与修法 | 修法性质 | SOP §4.3 四项门槛判定 |
| :-: | :-: | :--- | :--- | :-: | :--- |
| 1 | **(c) 运行时内部** | `jrt.ts` `binopForType()`（L3179–3185）：`E0339-P20.jn:20`（`a << s`，`s: u32`）与 `E0339-P26.jn:16`（`a >> m`，`m: usize`）报 `u32/usize 不能隐式进入 i64` | `binopForType` 对移位运算 `<<`/`>>` 的右操作数也做了 `coerce(b0, typeName)`，违背 `core/01 §1.4` 第 1 条“移位量除外”；改为 `isShift && !(isInt(bv0) && bv0.w === null)` 时保持右操作数原样交给 `binop` 校验 | **根本** | **全满足（纳入本单连带修复）**：① 同文件 `jrt.ts` 同入口；② `core/01 §1.4` 明文；③ ~6 行；④ 边界完全可控、0 静态影响 |
| 2 | **(c) 运行时内部** | `jrt.ts` `call()`（L4245）：E28 6 格 `r15s0/sib/sdyn/arr/*` 报 `loc 不能定型为 i64` | `g: [2]dyn Tq` 上调 `g[1].q()` 时 `recv` 为两层 `Loc`（外层指向数组元素，内层为 `dyn` 胖指针），`call()` 此前只解 `Box`/`Guard` 未解内层 `Loc`，导致 `impl Tq for i64` 的 `self` 拿到 `Loc`；改为循环解开多层 `Loc` 链至宿主位置 | **根本** | **全满足（纳入本单连带修复）**：① 同文件 `jrt.ts`；② `next/01 §2.1` 明文；③ ~8 行；④ 边界可控、0 静态影响 |
| 3 | **(d) 测试自身假设** | `exec_tests.ts` L1046（J1 `keep`/`viaParam`/`viaField`）与 L1087（J2 `f`/`caller`）报 `u8 不能隐式进入 i64` | 两处旧单测绕过检查器（用 `compile()`），把 `[]u8` 下标元素（`u8`）直接返回给 `-> i64`（检查器本应报 `E0345`）；返回类型改为 `-> u8`（保持原 `as_slice`/`stabilize` 存活性验证语义不变） | **根本** | 属本单范围测试夹具修正（不改语言/检查器） |
| 4 | **(a) `gen.ts` 发射** | `gen.ts` `armTail`（L3423）→ `retValue`（L3350–3357）& `TupleExpr`/`ArrayLitExpr`（L3296–3301）：`H13/s3d` 在 `--unchecked` 下未按合流类型 `(u8, u8)` 对 `(300, 2)` 触发 `INTEGER_OVERFLOW` | AST 实测确认 `IfExpr.ty = (u8, u8)`、`else` 臂 `TupleExpr.ty = (u8, u8)`，但 `armTail(e)` 误调 `retValue(e)` 把外层函数返回类型 `this.fn.ret.type`（`s3d` 为 `bool`）错当 `want` 传给 `gv(e, rt0)`，覆盖了 `TupleExpr` 自身的 `(u8, u8)`；改为 `retValue(e, want = null)` 仅在 `emitReturn` 传 `fn.ret.type`、`armTail` 传壳合流 `want`（或 `null`），且 `TupleExpr`/`ArrayLitExpr` 仅接受同构容器 `want`、其余回退 `this.tyOf(e)` | **根本** | **全满足（纳入本单连带修复）**：① 同文件 `gen.ts` 同入口（`TupleExpr`/`ArrayLitExpr` 发射）；② `core/01 §1.1` 第 6/10 条明文；③ ~8 行；④ 边界可控、0 静态影响（且使 `s3d` 精确命中 `kind=fault, INTEGER_OVERFLOW`） |
| — | **(b) 检查器** | **0 条新发现** | 全仓 `spec_corpus`、`seed_10`、`library/std` 与 3×3000 fuzz 零新增 `(b)` 缺陷（`D308` 实测零误报，保持开放） | — | — |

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
     - 同步补充同符号无损拓宽（`i8→i64`、`u8→u64`）接受格、**元组同符号拓宽流入后写分量接受格**（至少覆盖：`val a: (i32, i32) = (1, 2); var t: (i64, i64) = a; t.p0 = 5000000000` 精确返回 `5000000000`、`struct` 字段 `(i64, i64)` 用 `(i32, i32)` 构造与重赋值后再写分量、返回 `(i64, i64)` 的函数 `return` `(i32, i32)` 绑定后再写分量、嵌套元组 `((i32, u8), i8) → ((i64, u16), i64)` 再写各分量，全部用 `expectRet` 锁精确返回值）以及窄化/跨符号（`i64→u8`、`i64→i32`、`u8→i64` 与元组窄化/跨符号）拒绝格。
3. **运行时独立兜底测试（`jrt_tests.ts`、`exec_tests.ts` 与 `jenny run --unchecked`）**：
   - `jrt_tests.ts`：覆盖 `coerce()` 判定表全格（整数拒 JS `number`、浮点拒已定宽 `IntV` / 放行 `w===null`、窄化与跨符号拒 / 同符号拓宽放行、`char` 槽、`bool` 槽、可空标量 `"i64?"`/`"f64?"`、**元组标签 `"(i64, i64)"` / `"((i64, u16), i64)"` / `"(i64, i64)?"` 重挂 `fieldTys` 且不污染源元组 `a` 及窄化/跨符号/元数不符抛 `TypeConfusion`**、补齐后的 `NON_SCALAR_KINDS` 全部 15 类）；`decl`/`assign`/`lwrite`（顶层 + 字段 + 元组 + 数组）/`swapWriteLoc`/`Vec.push`/`allocStack`/`retOk` 槽位族核对；
   - `exec_tests.ts` & `jenny run --unchecked`：断言 H11 `s2a`/`s2b`（及 `s2c`）、H13 `s3a`/`s3b`/`s3e`/`s3f`/`s3g` 在 `--unchecked` 下各自报 `kind === "illtyped"`（`s3e`/`s3g` 显式传 `c=false` 触发坏臂），`s3c` 与 `s3d` 精确锁定 **`kind === "fault"` 且 `fault === "INTEGER_OVERFLOW"`**（不写笼统的“非 `pass`”）；补泛型 `__td` 位的正反格（含 `T`、`T?`、**泛型 `T` 实例化为 `(i64, i64)` 拓宽流入后写分量**、结构体泛型字段）；补元组拓宽 6 场景全链路精确返回值断言；补 `D307` 5 种写法（`0..n`、`n..10`、`0..=u8.MAX`、`0..=hi`、`for i: u8 in 0..10`）256 轮精确计数与 `u8` 位宽断言。
4. **7 刀撤回变异规划（交接单完成标准 2 + 第 0 步核对补充，实施期在导出副本上逐刀实测）**：
   - M1：撤回 `coerce()` 整数槽拒收 JS `number` → H13 `s3e` 格转红；
   - M2：撤回 `coerce()` 浮点槽拒收已定宽 `IntV` → H11 `s2a` 格转红；
   - M3：撤回 `assign()` / 顶层 `lwrite()` 的 `coerceCellWrite` 核对 → `jrt_tests`/`exec_tests` 槽位写入格转红；
   - M4：撤回字段写入 `coerceFieldWrite` 整型/浮点分族 → `jrt_tests` 字段写入格转红；
   - M5：撤回 `emitReturnCode` 某条返回路径（如非可失败或 `retOk`）的核对 → 返回边界格转红；
   - M6：撤回 `D307` `forStmt` 端点定宽与步进修法 → `u8.MAX` 与 `for i in 0..n` 边界格转红；
   - M7：撤回 `coerce()` 的元组分量标签重挂（复制并更新 `fieldTys`）→ `SL/` 与 `exec_tests` 的元组同符号拓宽写入格（`var t: (i64, i64) = a; t.p0 = 5000000000`、结构体元组字段、`return` 元组、嵌套元组）转红。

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
| **FC-8** | `gen.ts` 复合构造（`TupleExpr`、`ArrayLitExpr`、`ConstructExpr` 数组/结构体/记录变体、`call` 位置变体）与 `armTail`→`retValue` | 补齐位置变体与记录变体漏掉的 `coerce`；结构体/枚举泛型构造经 `e.inst.ctor` 代换后 `coerce`；元组/数组向 `rt.arr`/`J.fillArr` 传入 `fieldTys`/精确 `elemTy`；修 `armTail`→`retValue` 不再把外层 `fn.ret.type` 错当 `want` 传给内部 `if`/`match` 臂尾，使 `s3d` 精确触发 `kind=fault, INTEGER_OVERFLOW` |
| **FC-9** | `gen.ts` `emitReturnCode` & `jrt.ts` `retOk` & `closure` & `viaDefault` | 非可失败经 `coerce`，可失败经 `rt.retOk(code, retSlot, st)` 拆箱 `ResV(ok=true)` 后核对；闭包省略 `e.ret` 从 `e.ty` 补齐；`slotTyCode` 先调 `substSelfTy` 展开 trait 默认方法的 `Self` |
| **FC-10** | `gen.ts` `forStmt` 区间循环（**`D307`**） | 按 `s.itemType ?? s.itemTy ?? nonLitEndTy ?? tyOf(left) ?? tyOf(right)`（优先非字面量端点，防泛型区间字面量退化为 `i64`）定宽初值与上界并经 `binopForType` 计步，`..=` 先判出口防 `u8.MAX` 溢出，循环变量槽记录 `rangeSlot` |
| **FC-11** | `jrt.ts` `binopForType` 移位右操作数 & `call()` 多层 `Loc` 解引（§4.3 连带修复） | 移位 `<<`/`>>` 已定宽右操作数不被强转成左操作数宽度（`core/01 §1.4`）；`call()` 解开 `dyn` 数组/字段元素的多层 `Loc` 链再传 `self` |
| **FC-12** | `D103` 外部桩保护与全量未核对位置/直接写点闭合审计 | 仅 `v === undefined && this.externCalls > 0` 透传 `undefined`；所有“不核对”位置限于 §0.4.3 明确列出的 8 类（含全部 3 处 / 5 行非标量内部直接写点 `jrt.ts:978,986,2898,3608,3622`），不得隐式放行未列出的标量位或直接写点 |
| **FC-13** | `jrt.ts` `coerce()` 元组同符号无损拓宽重挂 `fieldTys` 与定长数组精确 `elemTy` | 元组目标位（带注解 `decl`、`assign`/`lwrite`、结构体字段构造与重赋值、形参、`return`、泛型 `T` 经 `__tdN.name` 实例化为元组、嵌套元组）入槽均经同一 `coerce()` 逐分量递归核对并**复制返回重挂 `fieldTys` 的新 `Rec`**（不污染源元组 `Rec.fieldTys`）；窄化/跨符号/元数不符/非元组均抛 `TypeConfusion`；定长数组 `[N]T` 不按拓宽转换，`elemTy` 保持精确类型 |

---

### 0.9 批次 fuzz 种子使用规划

本批次号段为 `[506477000, 506478000)`，已与全局 `docs/tests/fuzz_seeds.json`（`historical_used_seeds` 与 `allocations`）核对零重叠；实施阶段（`IMPLEMENTING`）将顺序取 `506477000`、`506477001`、`506477002` 各跑 `fuzz --n 3000` 并新建 `docs/orchestrator/batches/B-20261128-jrt-slot-family/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），不触碰全局表。

---

## 待裁定项

无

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

## 1. 实施落地与提交态实测

### 1.1 改动文件与修法性质逐项标注（零临时补丁）

| 文件 | 改动摘要 | 修法性质 | 备注 / 对应台账 |
| :--- | :--- | :-: | :--- |
| `compiler/runtime/jrt.ts` | 新增 `parseTupleSlotTy`/`normalizeSlotTy`/`canWidenInt`/`resolveRecKey`；`Cell` 增 `ty`、`Rec` 增 `fieldTys`/`elemTy`、`TypeDesc` 增 `fieldTypes`；重写唯一 `coerce()`（含元组重挂 `fieldTys`、已匹配快路径不分配、借用 `Loc` 原样返回、复用 `coerceFloatLitForType`、`D103` 外部桩保护、`char` 与可空标量）；补齐 `NON_SCALAR_KINDS` 15 类；删除 `checkScalarWrite` 并以 `coerceCellWrite`/`coerceFieldWrite` 收口全部写入与容器/返回入口；连带修 `binopForType` 移位右操作数与 `call`/`callForType` 多层 `Loc` 链 | **根本** | 关闭 [`D310`](../../ledger/compiler.md#d310)、[`D311`](../../ledger/compiler.md#d311)（待独立验收） |
| `compiler/runtime/arena_rt.ts` | `ArenaHost` 以 `coerceSlot`/`coerceCellWrite`/`coerceFieldWrite` 替换 `checkScalarWriteField`；`arenaAllocObj` 与 `write_single`（`fp=[]` 与 `fp≠[]`）全部经统一 `coerce` 核对 | **根本** | 设计卡 FC-5/FC-6/FC-7 |
| `compiler/src/backend/js/gen.ts` | 新增 `slotTyCode()`（先调 `substSelfTy`）、`structFieldTypeSpec()`、`substTypeParams()` 与 `shellContainerWant()`；`emitType`/`declParams`/`ValStmt`/`VarStmt`/`forStmt`/`declareMatches`/`patNames`/`closure`/`emitReturnCode`/`TupleExpr`/`ArrayLitExpr`/`NewExpr`/`call`（位置变体）/`construct` 全部接入；修 `D307` `forStmt` 区间定宽与步进；连带修 `D312` `armTail`→`retValue` 泄漏外层 `fn.ret.type` | **根本** | 关闭 [`D307`](../../ledger/compiler.md#d307)、[`D312`](../../ledger/compiler.md#d312)（待独立验收） |
| `compiler/src/backend/js/run.ts` | `J.fillArr`/`J.mapArr` 透传并保留精确 `elemTy` | **根本** | 设计卡 FC-8/FC-13 |
| `compiler/tools/soundness_matrix.ts` | E28 `SH/` 补 8 格浮点族接受格（80→88）；新增 `SL/` 槽位写入段 173 格（9×6×3=162 全格可执行零跳过 + 5 整型拓宽/窄化/跨符号 + 6 元组拓宽/窄化/跨符号），接入 `--matrix=type` 与 `--show=` | **根本** | 响应 B2a 验收告知与交接单 §3 第 7 条 |
| `compiler/tests/runtime/jrt_tests.ts` | 新增 B2b 单元测试（100 passed）：`coerce()` 全表、槽位声明与写入、`retOk`、元组重挂/快路径/源不污染/借用 `Loc` 及 `TypeDict.name` 拼写归一锁 | **根本** | 第 0 步核对补充 #1/#2/#4 |
| `compiler/tests/runtime/exec_tests.ts` | 修正 L1046/L1087 两处绕过检查器的非法 `u8→i64` 旧夹具；新增 B2b 端到端测试（106 passed）：H11/H13 10 例 `--unchecked` 精确断言（`s3c`/`s3d` 锁定 `kind=fault, INTEGER_OVERFLOW`）、`D307` 5 写法、元组拓宽 6 场景 + 只读借用形参 + `own (i32, String)` 非平凡分量所有权、泛型 `__td` 正反格与 9 例 `--unchecked` 槽位/返回负例 | **根本** | 交接单 §3 第 5/7 条与第 0 步核对补充 #1/#2 |

### 1.2 E23 接受类计数 & E41 差分前后对照（核验 `D312` `armTail`→`retValue` 零合法程序行为变化）

| 门禁指标 | 改动前（基线 `38319040`） | 改动后（提交态实测） | 变化说明 |
| :--- | --: | --: | :--- |
| E23 接受且干净 | `501` | **`501`** | **+0（零变化）** |
| E23 接受但未验证 | `199` | **`199`** | **+0（零变化）** |
| E23 健全性缺陷（内存 / 类型） | `0 / 0` | **`0 / 0`** | 零缺陷 |
| E23 拒绝且 `illtyped`（类型层） | `284` | **`323`** | **+39 条**（更早/更多拦截反例） |
| E41 对抗 + 正例总数 / 分歧数 | `75 / 0` | **`75 / 0`** | **分歧 0**（访问点 144，消除 ① 31 / ② 12，站点碰撞 0） |

### 1.3 提交态性能与补丁指标实测

| 指标 | 基线（`38319040`） | 提交态实测 | 变化幅度 | 是否超过 15% 阈值 |
| :--- | --: | --: | --: | :-: |
| E18 `jrt_tests` | 1.5s（99 passed） | **1.6s**（100 passed） | +6.7% | 否 |
| E20 `exec_tests` | 8.1s（105 passed） | **8.9s**（106 passed） | +9.9% | 否 |
| E23 `ref_exec` | 18.2s | **19.6s** | +7.7% | 否 |
| E24 `fuzz`（seed 1, n=1000） | 12.5s | **12.6s** | +0.8% | 否 |
| E28 `soundness_matrix --matrix=type` | 20.0s（3420 格） | **19.2s**（3601 格，+181 格） | -4.0% | 否 |
| E41 Arena 检查消除差分 | 4.1s | **3.7s** | -9.8% | 否 |
| `benchmarks/seed_10` 独立 3 轮中位墙钟 | 292.6 ms | **206.1 ms**（203.0 / 206.1 / 219.5） | -29.6% | 否 |
| `benchmarks/seed_10` 参考执行步数 | 344 步 | **344 步** | **+0.0%** | 否 |

- **`patch_census.py` 提交态实测**：合计 **`S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9`**（基线 `S=54 F=22 T=7 R=285 W=112 K=38 G=9`）：
  - `R -2`：清理 `jrt.ts` 旧补丁注释；
  - `W +1`：仅 `gen.ts` 新增纯结构类型形参代换辅助函数 `substTypeParams` 中的 1 处 `switch (x.kind)`（用于泛型结构体/枚举构造式实参代换）；
  - `S / F / T / K / G` 全部 **+0**（零新增语法形状分派、零新增旁注表、零新增可变成员字段）。

### 1.4 8 刀撤回变异实测（导出副本 `/tmp/jenny_b2b_mut`，已清理）

| 编号 | 撤回内容 | 命中测试与实测转红现象 | 结果 |
| :-: | :--- | :--- | :-: |
| **M1** | 撤回 `coerce()` 整数槽拒收 JS `number` | `exec_tests.ts`：`s3a 期望 illtyped，实际 pass`（退出码 1） | ✅ 转红 |
| **M2** | 撤回 `coerce()` 浮点槽拒收已定宽 `IntV` | `exec_tests.ts`：`s2a 期望 illtyped，实际 pass`（退出码 1） | ✅ 转红 |
| **M3** | 撤回 `assign()` / 顶层 `lwrite()` `coerceCellWrite` 核对 | `jrt_tests.ts`：`Missing expected exception (TypeConfusion): assign number -> i64 cell`（退出码 1） | ✅ 转红 |
| **M4** | 撤回字段写入 `coerceFieldWrite` 核对 | `jrt_tests.ts`：`Missing expected exception (TypeConfusion): String 写进整数字段`（退出码 1） | ✅ 转红 |
| **M5** | 撤回 `emitReturnCode` 非可失败返回 `coerce` | `exec_tests.ts`：`ret_bool` 失败（退出码 1） | ✅ 转红 |
| **M6** | 撤回 `D307` `forStmt` 区间端点定宽与步进 | `exec_tests.ts`：`b2b_d307` 抛 `TypeConfusion: 整数 i64 不能隐式进入 u8 @b2b_d307.jn:5:5`（退出码 1） | ✅ 转红 |
| **M7** | 撤回 `coerce()` 元组分量标签重挂 | `exec_tests.ts`：`b2b_tuple_widen` 抛 `Fault: INTEGER_OVERFLOW: 5000000000 超出 i32 @b2b_tuple_widen.jn:21:3`（退出码 1） | ✅ 转红 |
| **M8** | 撤回 `D312` `armTail`→`retValue` 及容器 `want` 过滤修法 | `exec_tests.ts`：`s3d 期望 fault，实际 pass`（退出码 1） | ✅ 转红 |

### 1.5 批次号段 fuzz 实测与台账清单

- **批次 `fuzz_seeds.json`（`docs/orchestrator/batches/B-20261128-jrt-slot-family/fuzz_seeds.json`，`phase: "IMPLEMENTING"`，未改全局表）**：
  - 种子 `506477000`（n=3000）：变异体 2041，接受 324（干净 228、未验证 96），健全性缺陷 **0（内存）/ 0（类型）**，R5b=0；拒绝 1717（违例 245，illtyped 552）。
  - 种子 `506477001`（n=3000）：变异体 2045，接受 318（干净 225、未验证 93），健全性缺陷 **0（内存）/ 0（类型）**，R5b=0；拒绝 1727（违例 213，illtyped 533）。
  - 种子 `506477002`（n=3000）：变异体 2049，接受 319（干净 232、未验证 87），健全性缺陷 **0（内存）/ 0（类型）**，R5b=0；拒绝 1730（违例 245，illtyped 538）。
- **台账编号清单（[`docs/ledger/compiler.md`](../../ledger/compiler.md)）**：
  - [`D307`](../../ledger/compiler.md#d307)：同批修复，状态更新为 `已修，待独立验收`；
  - [`D308`](../../ledger/compiler.md#d308)：B2b 实测零误报，维持开放（留切片 C `D41` 推导引擎重构）；
  - 新领号登记（`node tools/ledger_seq.ts alloc D 3 --task T-20261128-jrt-slot-family-tags`）并同批连带修复为 `已修，待独立验收`：[`D310`](../../ledger/compiler.md#d310)（`binopForType` 移位量强转）、[`D311`](../../ledger/compiler.md#d311)（`call()`/`callForType()` 多层 `Loc` 解引）、[`D312`](../../ledger/compiler.md#d312)（`gen.ts` `armTail`→`retValue` 泄漏 `fn.ret.type`）；
  - 返工轮新领号登记（`node tools/ledger_seq.ts alloc D 1 --task T-20261128-jrt-slot-family-tags`）并同批根本修复为 `已修，待独立验收`：[`D314`](../../ledger/compiler.md#d314)（`gen.ts` `fieldKeyFor()` / `memberTy()` 未展开泛型元组别名导致 `.p0`/`.p1` 生成字面键 `"p0"`，连带统一 `jrt.ts` `resolveRecKey()` 复用 `core/ast.ts` `parseTupleFieldIndex`）。

---

## 2. 返工轮改动与提交态实测（响应验收报告 F1 / F2 / F3 / N1 / N2）

对照独立验收报告 [`2026-11-27_jrt_slot_family_tags_acceptance.md`](../../tests/2026-11-27_jrt_slot_family_tags_acceptance.md) 中的 3 项阻断（F1、F2、F3）、2 项非阻断（N1、N2）与留出探针固化要求，逐项根本修复如下（全部先跑留出探针与新增测试红灯，再修复转绿）：

### 2.1 返工修复明细

| 编号 | 文件 | 改动说明 | 根本 / 临时 | 关联探针 / 台账 |
| :-: | :--- | :--- | :-: | :--- |
| **F1** | `compiler/src/backend/js/gen.ts` | `slotTyCode()`、`structFieldTypeSpec()`、`coerce()`、`TupleExpr`/`ArrayLitExpr` 将 `resolveType()` 切为 `resolveTypeFull()`，彻底展开含参泛型别名（含跨模块限定 `units.G<i64>`） | **根本** | 留出探针 `h02`/`h03`/`h04`、`mod/case.jn:qualified_generic_alias` |
| **F2** | `compiler/runtime/jrt.ts`、`compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/runtime/exec_tests.ts` | `parseTupleSlotTy()` / `normalizeSlotTy()` / `dictSlotTy()` / `unwrapDictNullable()` 识别真实运行期 `dictOfInst("tup"/"T?"/"nul", ...)` 拼写（`tup<i64,i64>`、`tup<i64,tup<u8,i32>>`、`T?<tup<i64,i64>>`）并递归支持 `instanceDicts`；`jrt_tests.ts` 拼写锁改用真实 `rt.dictOfInst(...)` 断言；`exec_tests.ts` 固化 `Vec<(i64, i64)>` / `SlotBuf<(i64, i64)>` / `Bx<(i64, i64)>` 拓宽与 `Vec<(u8, u8)>` 推 `(i64, i64)` `--unchecked` 负例（`u23`） | **根本** | 留出探针 `h05`、`unchk/u23` |
| **F3** | `compiler/runtime/jrt.ts`、`docs/log/tasks/T-20261128-jrt-slot-family-tags.md` | 无标签槽位（`ty === null`）不再用旧值猜位宽/符号：`coerceAgainstExisting()` 仅核对标量族（`int`/`float`/`bool`/`char`/非标量）；新增 `stripTupleFieldTys()`，写入无标签槽位或 `coerceTupleRec()` 遇 `"_"` 未声明分量时剥离陈旧 `fieldTys`（`tag = null`）而非继承源值旧标签；任务日志 §0.4.3 补注明“无标签槽仅不核对位宽/符号，仍保留族核对” | **根本** | 留出探针 `h06`/`h07` |
| **N1** | `compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`、`docs/ledger/compiler.md` | `fieldKeyFor()` / `memberTy()` 改用 `resolveTypeFull()`，泛型元组别名 `.p0`/`.p1` 在代码生成期稳定产出 `"0"`/`"1"`；`jrt.ts` `resolveRecKey()` 复用 `core/ast.ts` `parseTupleFieldIndex()`（与前后端同源、拒绝前导零 `p00`/`p01`）；领号登记 [`D314`](../../ledger/compiler.md#d314)（`已修，待独立验收`） | **根本** | 留出探针 `pair/case.jni`（7/7）、[`D314`](../../ledger/compiler.md#d314) |
| **N2** | `compiler/runtime/jrt.ts`、`docs/log/tasks/T-20261128-jrt-slot-family-tags.md` | 删除 0 处引用的死代码 `export const NON_SCALAR_KINDS`；同步 §0.4.1 说明以 `coerce()` 正向白名单为单一真值源 | **根本** | 验收报告 N2 |

### 2.2 验收留出探针与返工 3 刀撤回变异实测

- **验收留出探针回归**（`bash docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/run.sh compiler`）：
  - 返工前：`合计 67 格，不符 18`；
  - 返工后：**`合计 67 格，不符 0`（67 / 67 全通过）**，其中 `h02`–`h07`、`mod/case.jn`、`pair/case.jni`（7/7）、`unchk/u23` 全部固化进 `compiler/tests/runtime/exec_tests.ts`（第 107 项测试 `B2b 返工（F1/F2/F3/N1）`）与 `compiler/tests/runtime/jrt_tests.ts`。
- **返工 3 刀撤回变异（导出副本 `/tmp/jenny_b2b_rwmut`，已清理）**：

| 编号 | 撤回内容 | 命中固化测试与实测转红现象 | 结果 |
| :-: | :--- | :--- | :-: |
| **MF1** | `slotTyCode()` 撤回为 `resolveType()`（不展开泛型别名） | `exec_tests.ts`：`b2b_rework_f1_alias` 抛 `Fault: INTEGER_OVERFLOW: 5000000000 超出 i32 @b2b_rework_f1_alias.jn:27:3`（退出码 1） | ✅ 转红 |
| **MF2** | `parseTupleSlotTy()` 撤回对 `tup<...>` 拼写的识别 | `exec_tests.ts`：`b2b_rework_f2_f3` 抛 `Fault: INTEGER_OVERFLOW: 5000000000 超出 i32 @b2b_rework_f2_f3.jn:17:3`（退出码 1） | ✅ 转红 |
| **MF3** | `coerceCellWrite()` 无标签槽位撤回 `stripTupleFieldTys` | `exec_tests.ts`：`b2b_rework_f2_f3` 抛 `Fault: INTEGER_OVERFLOW: 5000000000 超出 i32 @b2b_rework_f2_f3.jn:53:3`（退出码 1） | ✅ 转红 |

### 2.3 返工提交态全量回归与补丁指标实测

- `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**42 / 42 全通过**（总耗时 `296.5s`），`--catalog` **309 / 309 一致**：
  - E18 `jrt_tests`：`100 passed`（`1.6s`）
  - E19 `tsc`：`0 错误`（`13.5s`）
  - E20 `exec_tests`：`107 passed`（`9.1s`）
  - E23 `ref_exec`：`接受且干净 501；接受但未验证 199；健全性缺陷 0（内存）/ 0（类型）；拒绝且 illtyped 324`（`17.8s`，较一轮 `323` 多拦截 1 例非法类型且合法程序零变化）
  - E24 `fuzz`：`0/0`（`12.6s`）
  - E28 `soundness_matrix --matrix=type`：`3601 组合（接受 1666、拒绝但码不符 0、显式跳过 1），异常 0`（`19.3s`）
  - E37：`15/15`（`7.6s`）
  - E41：`75 例分歧 0`（`3.7s`）
- `patch_census.py compiler`：**`S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9`**（返工轮全项净增 0）。

---

## 做了什么

- 第 0 步：完成触点扫描、全量 13 处 `.value =`/`.f[...] =` 直接写点审计闭合、单一 `coerce()` 判定表与元组同符号拓宽重挂 `fieldTys` 设计卡，以及探针脚本 [`run_step0_probes.ts`](../../design/archive/v0.2-acceptance-probes/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts) 提交并通过第 0 步独立核对（`PASS_WITH_NOTES`）。
- 一轮实施（先写红灯用例再实现）：
  - 在 `jrt.ts` / `arena_rt.ts` 实现统一 `coerce()` 判定、槽位/字段/容器/返回边界族标签、递归元组重挂（含快路径与借用 `Loc` 保护）并删除 `checkScalarWrite`；
  - 在 `gen.ts` / `run.ts` 接入 `slotTyCode()`、结构体 `fieldTypes`、泛型构造实参代换、修 `D307` 及 3 项 §4.3 连带修复（`D310`～`D312`）；
  - 在 `soundness_matrix.ts` 补 `SH/` 8 格浮点接受格与 `SL/` 173 格槽位写入矩阵，在 `jrt_tests.ts`/`exec_tests.ts` 补全运行时兜底断言与 `TypeDict.name` 拼写锁；
  - 完成 8 刀撤回变异实测、3 组批次 fuzz（各 n=3000）与台账更新。
- 返工轮（响应独立验收 F1 / F2 / F3 / N1 / N2）：
  - `gen.ts` `slotTyCode()` / `structFieldTypeSpec()` / `coerce()` / `TupleExpr` / `ArrayLitExpr` / `fieldKeyFor()` / `memberTy()` 统一改用 `resolveTypeFull()`，根治泛型元组别名（含跨模块限定）槽位标签与 `.p0`/`.p1` 字段键缺失（F1、N1 / [`D314`](../../ledger/compiler.md#d314)）；
  - `jrt.ts` 支持真实 `dictOfInst("tup"/"T?"/"nul", ...)` 拼写与 `instanceDicts` 递归（F2）；`coerceAgainstExisting()` 收窄为仅核对标量族并用 `stripTupleFieldTys()` 在无标签槽位 / `"_"` 分量剥离陈旧源标签（F3）；`resolveRecKey()` 复用 `core/ast.ts` `parseTupleFieldIndex()`（N1）；删除死代码 `NON_SCALAR_KINDS`（N2）；
  - 在 `jrt_tests.ts` 改用真实 `rt.dictOfInst(...)` 锁定拼写，在 `exec_tests.ts` 固化验收留出探针 `h02`–`h07`、`mod/case.jn`、`pair/case.jni` 与 `unchk/u23`，完成返工 3 刀撤回变异与全量回归自检。

## 提交

- 见 `git log --grep='^Task: T-20261128-jrt-slot-family-tags'`。

## 验证

- 验收留出探针 `bash docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/run.sh compiler`：**67 / 67（不符 0）**；
- `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**42 / 42 全通过**（`296.5s`），`--catalog` **309 / 309 一致**；四个 `*-check` 全过；`npm run typecheck`（E19）0 错误；
- E18 `jrt_tests`：`100 passed`；E20 `exec_tests`：`107 passed`；E23 `ref_exec`：`接受且干净 501 / 接受但未验证 199 / 健全性缺陷 0/0 / 拒绝且 illtyped 324`；E24 `fuzz`：`0/0`；E28 类型矩阵：`3601 组合（接受 1666、拒绝但码不符 0、显式跳过 1），异常 0`；E37：`15/15`；E41：`75 例分歧 0`；
- CLI `jenny run --unchecked` 抽查：`H11/s2a`、`H13/s3f` 与 `unchk/u23` 均输出 `"kind": "illtyped"`；
- `benchmarks/seed_10` 独立 3 轮中位 **206.1 ms**（344 步，19/19 `pass`）；`library/std/` 6/6 非 `mem` 模块 `pass`（`mem` 为基线既有 `unrunnable`）；
- 批次号段 3 种子 × `fuzz --n 3000`（`506477000`～`506477002`）：健全性缺陷全部 **0 / 0**，R5b=0；
- 导出副本撤回变异：一轮 8 刀（M1～M8）**8 / 8 转红**，返工轮 3 刀（MF1～MF3）**3 / 3 转红**；
- `patch_census.py compiler`：`S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9`（返工轮净增 0）；
- `node tools/preflight.ts --task T-20261128-jrt-slot-family-tags --base origin/develop` 退出码 `0`；`node compiler/tools/docs_audit.ts` 失效链接 `0`。

## 没做 / 交接

- `D308` 经严格原型与提交态实测零误报，按交接单 §3 第 6 条保持开放，不改检查器，留切片 C `D41` 推导引擎重构根治；
- 验收报告顺带登记的基线既有缺陷 `D313`（泛型数组元素 `[T; N]` 单字面量推为 `i32` 漏判宽化）属独立基线问题，不属本单范围，保持开放；
- 返工轮全部修复与自检已完成，状态为 **🔎 自检通过，待独立验收**，交由 `claude-acceptance` 复验。

## 需留意事项（告知）

- **已确认口径 1（策略 W 与元组/定长数组拓宽边界）**：第 0 步核对线已按 `core/01 §1` 与 `§1.4` 第 2/5 条确认采用策略 W（同符号无损拓宽放行并定宽，窄化与跨符号报 `TypeConfusion`，无需用户裁定）；元组支持逐分量同符号无损拓宽（纳入单一 `coerce()` 重挂 `fieldTys`，已匹配走快路径不分配，借用 `Loc` 校验后原样返回），定长数组 `elemTy` 保持精确不拓宽。
- **已确认口径 2（`H13` `s3c`/`s3d` 精确预期与 `s3e`/`s3g` 驱动）**：第 0 步核对线已按交接单 §3.1 确认 `s3c`/`s3d` 精确锁定 `kind === "fault"` 与 `fault === "INTEGER_OVERFLOW"`，其余 8 例锁定 `kind === "illtyped"`（`s3e`/`s3g` 须显式传 `c = false` 触发坏臂）。
- **新登记并同批修复的 4 项台账（`D310`～`D312`、`D314`）与 `D307` 关闭待验**：经 `ledger_seq.ts` 领号登记 [`D310`](../../ledger/compiler.md#d310)（`binopForType` 移位右操作数免强转）、[`D311`](../../ledger/compiler.md#d311)（`call()`/`callForType()` 解多层 `Loc` 链）、[`D312`](../../ledger/compiler.md#d312)（`gen.ts` `armTail`→`retValue` 不泄漏 `fn.ret.type`）与返工轮新登记的 [`D314`](../../ledger/compiler.md#d314)（`gen.ts` `fieldKeyFor()` / `memberTy()` 未展开泛型元组别名导致 `.p0`/`.p1` 产出字面键 `"p0"`，连带统一 `jrt.ts` `resolveRecKey()` 复用 `core/ast.ts` `parseTupleFieldIndex()`），连同 [`D307`](../../ledger/compiler.md#d307) 全部根本修复待验收；另修正 `exec_tests.ts` L1046/L1087 两处绕过检查器的非法 `u8 → i64` 旧夹具。
- **`D308` 实测零误报，不改检查器**：类型集泛型体内整数字面量经 `rt.lit` 无位宽路径在槽位与返回边界均能按 `__tdN.name` 正确定型，`D308` 保持开放。
- **`SL/` 矩阵按 `E0311` 可见类型规则实现 162/162 全格可执行（0 跳过）**：`unann_decl` 改用合法的无注解显式类型头写法（`val x = T { lit }`、`val x = T { v }`、`var x = T { init }; x = bad`），比设计卡初稿的 8 格跳过覆盖更全且无 `E0311` 干扰。
- **无标签槽位（`ty === null`）语义澄清**：无标签槽仅不核对位宽/符号（不再用旧值 `old.w` 猜声明宽，并剥离写入元组的陈旧源 `fieldTys`），但仍经 `coerceAgainstExisting()` 守住标量族边界（拦截跨族如 `int` ↔ `float` ↔ `bool` ↔ `char` ↔ 非标量）。

## 流程摩擦

无。
