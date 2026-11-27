# T-20261127-jrt-strict-eq-binop：`jrt` 比较 / 算术跨族哨兵收紧 + E28 控制流壳矩阵 + 严格 `jrt` 全仓扫雷（B2a）

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步设计卡修订完成，已合入 Q1 选 A，待核对）
- **来源：** [交接单](../../handoff/T-20261127-jrt-strict-eq-binop.md) · [Wave 1 尾部加固方案 §2 B2a](../../plan/2026-11-27_wave1_tail_hardening_plan.md) · [批次计划](../../orchestrator/batches/B-20261127-jrt-strict/plan.md)
- **分支和起点：** `orch/T-20261127-jrt-strict-eq-binop`，基准 `HEAD` `2f71b4fc`（`origin/develop` `5d2a8a06`）

---

## 0. 第 0 步结构设计卡

### 0.1 现行规范依据（逐字摘录，不改规范）

1. **[`core/01 §1`](../../design/specs/core/01_types.md)（标量类型与转换铁律）**：
   - “同符号无损拓宽自动完成（`u8→u16→…`、`i8→…→i64`、`f32→f64`）；”
   - “窄化、浮点转整、跨符号转换**必须显式** `.as<T>()`（或带检查的 `.try_as<T>()?`）；两者的结果规则见 §1.3；”
   - “布尔/字符：`bool` 1B；`char` 4B（Unicode 标量值）”（与整数、浮点互为独立标量族，无隐式互转）。
2. **[`core/01 §1.1`](../../design/specs/core/01_types.md)（字面量定型，G-41 后）**：
   - 第 2 条：“对于比较运算（`==`, `!=`, `<`, `<=`, `>`, `>=`），外层期望类型为 `bool`，不向操作数传播数值类型——操作数类型先由另一侧已定型操作数（或对侧对应分量 / 元素）提供（对侧定向优先于自然型，越界只报 `E0313`）；两侧均无约束时按下方‘自然型兜底’款定型”
   - 第 4 条：“浮点字面量只能定型为浮点类型，出现在整数上下文报 `E0313`；整数字面量可定型为浮点类型，前提是其值能被目标类型**精确表示**（`val x: f64 = 3`），否则报 `E0313`”。
3. **[`core/01 §1.3`](../../design/specs/core/01_types.md)（算术与转换故障语义）**：
   - 整数运算按补码定宽检查溢出（`INTEGER_OVERFLOW`）与除零（`DIVIDE_BY_ZERO`）；浮点按 IEEE 754 不产生故障；显式转换走 `.as<T>()` / `.try_as<T>()`。
4. **[`core/01 §1.4`](../../design/specs/core/01_types.md)（类型兼容）**：
   - 第 1 条：“算术、位与比较运算的两侧须有公共无损拓宽类型（移位量除外，定义了 `@operator` 的类型按其签名）”。
   - 第 3 条：“`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）……类型集约束形参 `T` 上的字面量对每个候选逐个按本条判，全部成立才接受”。
   - 第 5 条：“`jrt`（JavaScript 参考执行）是参考执行的裁判，不是检查器漏报的运行期兜底：检查器接受的程序 `jrt` 可证其运行时形态”。
5. **[`next/00 §5.1`](../../design/specs/next/00_syntax_and_control_flow.md)（模式匹配与字面量模式）**：
   - 字面量模式与被匹配位置按类型兼容与字面量定型规则校验：异族不兼容报 `E0345`，数值字面量越界 / 浮点进整数位 / 整数字面量无法被目标浮点精确表示报 `E0313`；可空类型 `T?` 允许直接用 `T` 的字面量模式匹配非空分支（与 `null` 臂并列）；`T ! E` 必须经 `ok(...)` / `err(...)` 解包，不能裸写字面量模式。
6. **[`next/01 §1.2`](../../design/specs/next/01_traits_and_generics.md)（`Eq`/`Ord`/`Hash`/`Default` 矩阵与指针 `==` 总则）**：
   - 10 个整数标量、`bool`、`char` 各自独立满足 `Eq`/`Ord`（`pub fn eq(self, other: Self) -> bool`、`pub fn cmp(self, other: Self) -> Ordering`），`char` 仅与 `char` 按 Unicode 码点比较，不与整数跨族比较；
   - 浮点数 `f32`/`f64` 支持表达式层 IEEE 754 `==`/`!=`/`<`/`<=`/`>`/`>=` 与 `.total_cmp(self, other: Self) -> Ordering`；
   - `T?` 允许与 `null` 比较；弱柄 `handle T`、`arena` 族按 C15 规范化仅与同族或 `null` 判等，与值类型混写 `==`/`!=` 报 `E0345`；
   - 匿名元组 `(T0, T1, ...)` 递归满足 `Default`/`Eq`/`Ord`/`Hash`。

---

### 0.2 触点扫描与流水线核对（零新增平行状态表）

按 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段逐阶段核对（已反映用户决策 **Q1 选 A**）：

| 流水线阶段 | 本单是否修改 | 下游消费与平行状态核对 |
| :--- | :---: | :--- |
| 1. 前端解析与门禁（`frontend/`） | 不改 | 零改动 |
| 2. Core AST 定义（`core/ast.ts`） | **修改（1 行）** | `PatternLiteral` 增加 `readonly ty?: TypeExpr;`；`"ty"` 已在 `NON_CHILD_KEYS`（`ast.ts:88`），不改变 AST 遍历与比较键 |
| 3. 类型检查（`verify/decl_check/patterns.ts`） | **修改（Q1 选 A / `D309`）** | `checkPatternShape` `PatternLiteral` 分支复用既有 `literalCompatCo` + `litRangeCheck` + `literalTyOf`，经 `effect()` 回写 `p.ty`；不新增模块级状态（E37 零变化）、不新增旁注表或第二套推导，E36 `ty_audit --gate` 0 写入冲突 |
| 4. 参考后端与运行时（`backend/js/gen.ts`、`runtime/jrt.ts`） | **修改** | `gen.ts` `LiteralExpr` 读 `e.ty`、`pat()` `PatternLiteral` 读 `p.ty`（不建影子推导）；`jrt.ts` 收紧运行期 `eq()`/`binop()`/`valCmp()`/内建/`cast` 跨族判定并修正 `defaultOfType("tup")` 标签 |
| 5. 规范语料、测试与门禁（`tests/spec_corpus/`、`tools/soundness_matrix.ts`、`tests/runtime/jrt_tests.ts`、`tests/runtime/exec_tests.ts`） | **修改** | 补 `D309` 字面量模式正反语料（`E0345` / `E0313`）；E28 新增 80 格 `SH/` 控制流壳矩阵并入 `--matrix=type`；`jrt_tests.ts` / `exec_tests.ts` 补齐跨族哨兵、`valCmp`、`FC-11`、`Ev.V(1)` 构造、`<T: Numeric>` 与 `Tuple.default()` 回归断言 |

**检索口径（供验收线同口径复核）：**
- 检索目录：`compiler/runtime/`（含 `jrt.ts`、`arena_rt.ts` 共 2 个文件）与 `compiler/src/verify/decl_check/patterns.ts`、`compiler/src/backend/js/gen.ts`
- 检索命令 1（跨族数值/类型谓词与强转）：
  `grep -nE 'isInt\(|Number\(|BigInt\(|typeof [a-zA-Z0-9_.]+ === "(number|boolean|string|bigint)"|isChar\(|isStr\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`（命中 208 行）
- 检索命令 2（值比较与 Math/String 隐式转换）：
  `grep -nE '==|!=|Math\.|parseFloat|parseInt|String\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
- 检索命令 3（`gen.ts` 发射点与 `PatternLiteral` 路径）：
  `grep -nE 'rt\.(eq|binop|binopForType|unop|unopForType|coerce|int|lit|char|cast|decl|assign|store|lwrite|ret|retOk|retBinding)\(|PatternLiteral|matchAt' compiler/src/backend/js/gen.ts compiler/runtime/jrt.ts compiler/src/verify/decl_check/patterns.ts`

---

### 0.3 运行时跨族强转点与模式字面量路径完整清单

全量逐处归类为两类：**A. 语言层面的跨族点与模式字面量路径（本单收紧/修复）**、**B. 合法内部换算或 B2b 槽位边界（本单不改）**。

#### A. 本单收紧 / 修复点（共 10 处）

| # | 文件:行号 | 函数 | 现状问题 | 本单收紧 / 修复方案 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `jrt.ts:3202` | `Runtime.eq` | `if (isInt(a) || isInt(b)) return Number(...) === Number(...)` 把 `IntV` 与 `boolean`/`number`/`StrV`/`CharV`/`Rec`/`EnumV` 静默强转比较 | 删除强转，直接抛 `TypeConfusion`（文案标明双侧值族与 `site`） |
| 2 | `jrt.ts:3203,3218,3242` | `Runtime.eq` | `if (typeof a !== "object" || typeof b !== "object") return a === b` 与末尾兜底 `return a === b` 对 `number==bool`、`bool==StrV`、`CharV==StrV`、`Rec==EnumV`、`View==Rec` 静默返回 `false`；`L3218` 对 `a.t !== b.t`（不同 `struct`/`enum` 类型）静默返回 `false` | 按同族显式分派：`number&number`、`boolean&boolean`、`bigint&bigint`、`CharV&CharV`、`isText&isText`、同类型 `Rec`/`EnumV`（`a.t !== b.t` 抛 `TypeConfusion`）；其余一切落入末尾抛 `TypeConfusion` |
| 3 | `jrt.ts:3197,1383` | `Runtime.eq` / `handleEq` | `handleEq` 内 `norm(x)` 把任意非 `HandleV`（如 `IntV`/`bool`/`StrV`）静默归一成 `null`，致失效句柄 `== 1` 返回 `true` | `eq()` 进入 `handleEq` 前校验另一侧只能是 `HandleV` 或 `null`，否则抛 `TypeConfusion` |
| 4 | `jrt.ts:3199,4437` + `arena_rt.ts:680` | `Runtime.eq` / `builtin("eq")` / `arenaPtrEq` | `arenaPtrEq` 内 `norm(x)` 把任意非 `ArenaPtrV` 静默归一成 `null`，致失效 arena 指针 `== 1` 返回 `true`；且 `builtin()` `L4437` `.eq()` 直调 `arenaPtrEq` | `eq()` 与 `builtin()` `arena_ptr.eq` 均校验另一侧只能是 `ArenaPtrV` 或 `null`，否则抛 `TypeConfusion` |
| 5 | `jrt.ts:3070–3093` | `Runtime.binop` | `(typeof a === "number" || isInt(a)) && (typeof b === "number" || isInt(b))` 把 `IntV` 与 `number` 静默转浮点混算/混比（`+ - * / % < <= > >=`） | 先显式拦截 `(isInt(a) && typeof b === "number") || (typeof a === "number" && isInt(b))` 抛 `TypeConfusion`；浮点分支严格收紧为 `typeof a === "number" && typeof b === "number"` |
| 6 | `jrt.ts:4748–4761,4783–4793` | `Runtime.builtin`（浮点 `min`/`max`/`clamp`/`total_cmp`） | 直接 `Number(this.val(a0, site))` 把 `boolean`/`null`/`IntV` 强转为 `1`/`0`/`NaN` | 仅接受 `typeof === "number"`（`total_cmp` 额外放行无位宽整数字面量 `isInt(v) && v.w === null` 以支撑 `<T: Float>` 体内 `x.total_cmp(1)`，已定宽 `IntV` 仍拒）；其余抛 `TypeConfusion` |
| 7 | `jrt.ts:4800–4819,4028` | `Runtime.builtin`（整数 `bVal`/`clamp`）& `callStatic`（`f32`/`f64.from_bits`） | 非 `IntV` 实参静默兜底为 `0n`（`isInt(x) ? x.v : 0n`） | `!isInt(x)` 时抛 `TypeConfusion` |
| 8 | `jrt.ts:5281–5285` | `Runtime.cast`（`-> f32/f64`） | 非 `IntV` 且非 `number` 的值（如 `bool`/`StrV`/`Rec`）静默变成 `NaN` | 仅允许 `isInt(v) || typeof v === "number"`，其余抛 `TypeConfusion` |
| 9 | `jrt.ts:3281–3309` | `Runtime.valCmp` | `Rec`/`EnumV` 分支未校验 `a.t === b.t`：带用户 `cmp` 方法时异类型值会直达 `cmp`；`Ordering` 分支（`L3304`）只查 `a.t === "Ordering"`、不查 `b.t` | 与 `eq()` `FC-4` 统一为同一条规则：进入 `Rec`/`EnumV` 分支即判 `if (a.t !== b.t) throw new TypeConfusion(...)`，不引入第二套口径 |
| 10 | `patterns.ts:265–267` → `gen.ts:2801–2803` → `jrt.ts:5138–5139` | `checkPatternShape` / `pat()` / `matchAt("lit")` | **台账 [`D309`](../../ledger/compiler.md#d309)（Q1 选 A）**：`checkPatternShape` 对非空 `PatternLiteral` 零校验且不记 `p.ty`；`gen.ts` `pat()` 恒按 `literal(p.litKind, p.value)` 发射，整数字面量在浮点模式位（`match x: f64 { 1 -> }` 等）发射为 `IntV`，在 `matchAt` `lit` → `eq()` 处触发跨族 `TypeConfusion` | `checkPatternShape` 按被匹配位置类型做家族（`E0345`）与范围/精度（`E0313`）校验并经 `effect()` 回写 `p.ty`；`gen.ts` `pat()` 仅读 `p.ty` 传给 `this.literal(p.litKind, p.value, p.ty)`（`f32`/`f64` 发射浮点，类型集形参 `T` 发射 `rt.litForType(__tdN.name, raw)`） |

> **联动同步点（非放宽口径）：** `jrt.ts:3145–3188` `binopForType` / `unopForType` 及新增 `litForType` 共用唯一辅助 `coerceFloatLitForType(typeName, v)`，仅对 `typeName === "f32" | "f64"` 下的**无位宽整数字面量**（`isInt(v) && v.w === null`）按目标浮点定型；**已定宽 `IntV`（`w !== null`）绝不转换**，依然落入 `eq()`/`binop()` 抛 `TypeConfusion`。

#### B. 合法的内部换算与非本单边界（全部核对，本单不动）

| 类别 | 文件:行号 | 函数 | 用途与不改原因 |
| :--- | :--- | :--- | :--- |
| 内部 JS 数组/切片/字符串下标与容量 | `jrt.ts:985,1482,1716,1736,2431,2450,2465,2483,2599–2652,2781,3455–3480,3505,3620,3887–3916,3980,3985,4032,4223,4229,4253,4534,4552,4661,4689–4691,4836–4956,5276,5369`；`arena_rt.ts:324,615,724,748–759,907` | `allocStack`、`subSlice`、`elemLoc`、`indexAt`、`uindexAt`、`reserveVec`、`truncateVec`、`insertVec`、`removeVec`、`slotTake`、`decodeUtf8Bytes`、`extractBytesArray`、`arenaNew`、`arenaAllocSliceFill`、`arenaPtrAt`、`arenaSubSlice`、`resolveObjSlot` 等 | 先已由 `isInt` / `checkBuiltinSize` / `checkBuiltinIndex` 校验为整数，再取 `Number(i.v)` 作 JS 数组/字符串索引或 `DataView` 位宽；属合法内部换算 |
| 显式 `.as<T>()` / `.try_as<T>()` 与字符串解析 | `jrt.ts:2713,4677,5252–5285` | `floatToInt`、`parse_float`、`cast` | 规范明文显式转换（`core/01 §1.3` 第 7、8 条）与 `str.parse_float()` |
| `to_string()` 文本化 | `jrt.ts:4963–4967` | `builtin("to_string")` | `surface/03` 标量转字符串方法 |
| `undefined` 与 `null` 判等前置 | `jrt.ts:3200` | `Runtime.eq` | `null` 支撑 `T? == null` 与 `T? == T`；`undefined` 支撑蓝图断言 `gen.ts:1996` 失败分支 `rt.isFail(...) ? undefined : ...` |
| 槽位/边界定型（B2b 范围） | `jrt.ts:1612–1619,2953–2973` | `checkScalarWrite`、`coerce` | 涉及槽位写入（`i64` 槽装 `2.5`、已定宽 `i64` 进 `f64` 槽）与返回边界，按交接单范围边界留给 **B2b**（详见 §“B2b 输入”，含 `coerce()` 复用 `coerceFloatLitForType` 建议） |

---

### 0.4 收紧后判定表（值族 × 值族 + 模式字面量）

#### 表 1：`Runtime.eq(a, b, site)`（`==` / `!=` 及 `matchAt("lit")`）

| 左值族 \ 右值族 | `null` / `undef` | `IntV` | `number` (`f32`/`f64`) | `bool` | `CharV` | `Text` (`StrV`/`str`) | `Slice` (`View`) | `Rec(t)` | `EnumV(t)` | `HandleV` | `ArenaPtrV` | `ResV` | 其余 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **`null` / `undef`** | `===` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | C15 (`null` 仅) | C15 (`null` 仅) | **TC** | `false` |
| **`IntV`** | `false` | `a.v === b.v` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`number`** | `false` | **TC** | `a === b` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`bool`** | `false` | **TC** | **TC** | `a === b` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`CharV`** | `false` | **TC** | **TC** | **TC** | `a.c === b.c` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`Text`** | `false` | **TC** | **TC** | **TC** | **TC** | 文本相等 | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`Slice` (`View`)** | `false` | **TC** | **TC** | **TC** | **TC** | **TC** | 逐元素 `eq` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`Rec(t1)`** | `false` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | `t1===t2` 放行，否则 **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |
| **`EnumV(t1)`** | `false` | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | `t1===t2` 放行，否则 **TC** | **TC** | **TC** | **TC** | **TC** |
| **`HandleV`** | C15（`null` 仅；`undef` 报 **TC**） | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | C15 `handleEq` | **TC** | **TC** | **TC** |
| **`ArenaPtrV`** | C15（`null` 仅；`undef` 报 **TC**） | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | C15 `arenaPtrEq` | **TC** | **TC** |
| **`ResV`** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |

> 注：**TC** = 抛 `TypeConfusion`（文案包含双侧值族与 `@site`）；`bigint` 仅与 `bigint` 同族比较（兼容 `jrt_tests.ts` 直接传裸 `bigint` 历史单测）。

#### 表 2：`Runtime.binop(op, a, b, site)` 与 `Runtime.valCmp(a, b, site)`

| 入口 / 运算符组 | 放行条件 | 跨族 / 跨类型结果 |
| :--- | :--- | :--- |
| `binop` `+ - * / %` | 用户 `@operator`；或 `isInt(a) && isInt(b)`；或 `typeof a === "number" && typeof b === "number"`；或 `+` 且 `isText(a) && isText(b)` | 其余（含 `IntV` × `number`、`IntV` × `bool`、`number` × `bool`、`CharV` × `IntV`）全部抛 **TC** |
| `binop` `<< >> & \| ^` | 用户 `@operator`；或 `isInt(a) && isInt(b)`；或 `& \| ^` 且 `typeof a === "boolean" && typeof b === "boolean"` | 其余（含 `number` 位运算、`IntV` × `bool`）全部抛 **TC** |
| `binop` `< <= > >=` | 用户 `@operator` / `cmp`；或 `isInt(a) && isInt(b)`；或 `typeof a === "number" && typeof b === "number"`；或 `isChar(a) && isChar(b)`；或同族 `valCmp` | `IntV` × `number`、`CharV` × `IntV` 等跨族直接抛 **TC** |
| `valCmp` `Rec(t1)` / `EnumV(t1)` | 须先满足 `a.t === b.t`（含用户 `cmp`、元组 `t === "[]"` 与 `Ordering` 分支），与 `eq()` `FC-4` 共享同一规则 | `a.t !== b.t`（含 `Rec(A)` vs `Rec(B)`、`EnumV(EA)` vs `EnumV(EB)`、`Ordering` vs 非 `Ordering` 枚举）直接抛 **TC** |

#### 表 3：`PatternLiteral` 静态校验与后端发射（`D309` / Q1 选 A / `FC-11`）

| 被匹配位置静态类型 `ty` | `null` 模式 | 非空字面量模式（`int` / `float` / `bool` / `char` / `string`） | `p.ty` 回写与 `gen.ts` `pat()` 发射 |
| :--- | :--- | :--- | :--- |
| `i8`..`u64` / `isize` / `usize` | 报 `E0345` | `int` 查范围（越界报 `E0313`）；`float` 报 `E0313`；其余族报 `E0345` | `p.ty = target` → `rt.lit(raw)` |
| `f32` / `f64` | 报 `E0345` | `float` 接受；`int` 查浮点精确表示（不能精确表示报 `E0313`）；其余族报 `E0345` | `p.ty = f32\|f64` → `int` 发射 `Math.fround(n)` / `String(n)`（JS `number`） |
| `bool` / `char` / `str` / `String` / `literal` | 报 `E0345` | 仅同族接受，异族报 `E0345` | `p.ty = bool\|char\|literal` → 原值发射 |
| `T?`（`TypeNullable`） | 接受 | 剥一次 `TypeNullable` 取 `inner` 按上表判（如 `f64?` 接受 `2` 臂并写 `p.ty = f64`；`u8?` 写 `300` 报 `E0313`；`f64?` 写 `true` 报 `E0345`） | 与内层 `inner` 同规则 |
| 类型集形参 `<T: Float\|Numeric\|...>` | 报 `E0345`（`needNullable`） | 经 `literalCompatCo` + `litRangeCheck` 逐候选判（任一候选不兼容报 `E0345` 并点名候选，任一候选越界/不精确报 `E0313`） | `p.ty = T` → `int` 发射 `rt.litForType(__tdN.name, raw)` |
| 刚性形参 `<T>` / `TypeResult` (`T ! E`) / `TypeDyn` / `TypeSlice` (`[]u8`) / `TypeArray` / `TypeTuple` / `TypeFn` / `TypeRef` / 具名 `struct`/`enum` | 仅 `TypeRef` 走既有 `needNullable` 规则 | `arena` 已由前置 L225 报 `E0216`；其余一律报 `E0345`（不放行表达式层的 `ResultLift`、`ToDyn`、`"s" -> []u8`） | 拒绝不发射 |
| `<opaque>` / `<ext_opaque>` / `never` | 跳过 | 跳过不误报 | 不回写 |

---

### 0.5 导出副本原型实测结果与归类表

**原型改动摘要（仅在导出临时副本 `/tmp/jenny_b2a_proto` 与 `/tmp/jenny_b2a_optA` 上验证，未修改本 worktree 源码）：**
1. `compiler/src/core/ast.ts`（1 行）：`PatternLiteral` 新增 `readonly ty?: TypeExpr;`。
2. `compiler/src/verify/decl_check/patterns.ts`（约 36 行）：`checkPatternShape` `PatternLiteral` 分支实现表 3 全部静态校验（拒 `TypeResult`/`TypeDyn`/`TypeSlice`/异族报 `E0345`，剥 `TypeNullable` 复用 `literalCompatCo` + `litRangeCheck` 报 `E0345`/`E0313`），并经 `effect()` 回写 `p.ty`。
3. `compiler/src/backend/js/gen.ts`（约 12 行）：
   - `gpPlain()` `case "LiteralExpr"` 改为 `this.literal(e.litKind, e.value, e.ty)`；
   - `pat()` `case "PatternLiteral"` 改为 `this.literal(p.litKind, p.value, p.ty)`；
   - `literal(kind, raw, ty?)`：`kind === "int"` 时读取 `this.scalarOf(ty)`，若为 `f32`/`f64` 直接发射 `Math.fround(n)` / `String(n)`；若 `this.bareTypeParamIdx(ty) >= 0` 发射 `rt.litForType(__tdN.name, raw)`。
4. `compiler/runtime/jrt.ts`：
   - 新增 `coerceFloatLitForType(typeName, v)` 与 `litForType(typeName, raw)`（仅 `w === null` 无位宽整数字面量转目标浮点）；
   - `binop()`：拦截 `IntV` × `number` 抛 `TypeConfusion`；浮点分支收紧为双侧 `typeof === "number"`；
   - `eq()`：删除 `Number(...) === Number(...)` 强转；`HandleV`/`ArenaPtrV` 限制对侧仅同族或 `null`；删除 `typeof !== "object"` 与末尾 `return a === b` 兜底，改为逐同族分派、`a.t !== b.t` 及跨族均抛 `TypeConfusion`；
   - `valCmp()`：`Rec`/`EnumV` 分支入口新增 `if (a.t !== b.t) throw new TypeConfusion(...)`（与 `eq()` `FC-4` 统一）；
   - `binopForType()` / `unopForType()`：复用 `coerceFloatLitForType()`；
   - `builtin()`：浮点 `min`/`max`/`clamp` 严格要求 `typeof === "number"`，`total_cmp` 仅接受 `number` 或无位宽 `IntV(w=null)`；整数 `bVal`/`clamp` 与 `from_bits` 非 `IntV` 抛 `TypeConfusion`；`arena_ptr.eq` 校验对侧仅同族或 `null`；`cast(-> f32/f64)` 非数值抛 `TypeConfusion`；
   - `defaultOfType("tup")`：将 `{ k: "rec", t: "()" }` 对齐为 `this.arr(items)`（`t: "[]"`）。

#### 阶段 1：仅收紧 `jrt.ts`（尚未改 `gen.ts` / `patterns.ts`）时的全仓扫雷归类

| 入口 | 实测结果 | 新暴露 `TypeConfusion` / `illtyped` | 归类 |
| :--- | :--- | :--- | :-: |
| `regress.ts --only E18,E20..E24,E27..E29,E32,E33,E39,E41` | 12 / 13 通过，仅 E23 报 2 例类型缺陷 | `E0312/E0312-P10.jn`（`1 < 2.5`、`1 * 2.5`、`(if c { 1 } else { 2.5 }) == 1.0` 等）、`E0312/E0312-P11.jn`（`P { a: 1, b: 2.5 }.a == 1.0`） | **(a) `gen.ts` 发射缺陷**：`LiteralExpr(int)` 未看 `e.ty = f32/f64`，恒发射 `rt.lit(raw)`（`IntV`） |
| 批次号段 3 种子 × `fuzz --n 3000` | `114320000` 4 例、`114320001` 0 例、`114320002` 3 例 | 全部 7 例均为 `E0312-P10.jn` / `E0312-P11.jn` 的变异体，同一报错 `int < number` / `int == number` | **(a) `gen.ts` 发射缺陷**（与上同源） |
| `benchmarks/seed_10`（10 项 `.jn`/`.jni` 经 `jenny run`） | 10/10 项、19/19 蓝图测试全 `pass`（`--all` 下 9/9 自由函数全 `pass`） | 0 | — |
| `library/std/`（`mod` + 7 子模块经 `jenny run`） | 6 子模块（`env`/`fs`/`io`/`math`/`net`/`process`）6/6 蓝图测试 `pass`；`mem` 为基线既有 `unrunnable`（“泛型函数 swap 缺检查器实例化注解”，非 `illtyped`）；`--all` 下 14 自由函数 `pass`、`mem` 3 `unrunnable`、`process` 2 `timeout`（外部进程阻塞循环，基线既有） | 0（注：`library/patterns/*.jnp` 为模板非 `.jn`/`.jni`；`library/builtin/*.jni` 为声明蓝图无执行体，已由 E26 `builtin-check` 全量校验） | — |
| 自拟对抗探针 [`edge_probes.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn) | `<T: Numeric>` / `<T: Float>` 体内 `x + 1`、`x == 1`、`x < 2`、`x.total_cmp(1)` 报 `number + int` | `binopForType("f64", ...)` 未对无位宽 `rt.lit("1")` 定型；且检查器对类型集体内整数字面量写 `e.ty = i64` 而非 `T` | **(c) 运行时内部**（`binopForType` 漏浮点字面量定型）+ **基线 Minor 登记 [`D308`](../../ledger/compiler.md#d308)** |
| 自拟探针 [`tup_default_eq.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/tup_default_eq.jn) | 基线返回 `false`；收紧 `a.t !== b.t` 后报 `TypeConfusion` | `jrt.ts:4262` `defaultOfType("tup")` 返回 `t: "()"`，与 `TupleExpr` `t: "[]"` 不一致 | **(c) 运行时内部**（1 行修正） |
| 第 0 步核对补充：`PatternLiteral` 路径（`D309`） | 基线 `match x: i64` 写 `true`/`"a"`/`2.5`/`'c'` 与 `match x: u8` 写 `300` 均零诊断；`match x: f64 { 1 -> }` 在严格 `jrt` 报 `number == int` | `checkPatternShape` 对非空 `PatternLiteral` 零校验且不记 `p.ty`；`gen.ts` `pat()` 未读 `p.ty` | **(b) 检查器健全性缺陷 [`D309`](../../ledger/compiler.md#d309) + (a) `gen.ts` `pat()`**（用户决策 **Q1 选 A**，本单合修） |
| 探索性实验：临时开启 `IntV` 跨符号检查 | `E0312/E0312-P9.jn:23` 报 `i64 < u8` | `gen.ts:2521` `for i in 0..n`（`n: u8`）自增丢失 `u8` 位宽变 `i64` | **基线 Minor 登记 [`D307`](../../ledger/compiler.md#d307)**（不属 B2a 跨族范围，留待 B2b / 清债池） |
| (d) 测试 / 工具自身假设 | **0 条** | `jrt_tests` 97/97、`exec_tests` 104/104、`E27`–`E29`、`E32`、`E33`、`E39`、`E41` 零失效 | — |

#### 阶段 2：合入完整 B2a + Q1 选 A 原型后的全量实测

- **`impact_scan.ts` 实测（`/tmp/jenny_b2a_base` vs `/tmp/jenny_b2a_optA`）：**
  - 默认模式：可比文件 **5997** 个，**相同 5997；新增拒绝 0；新增接受 0；其他诊断变化 0**（耗时 56.6s）。
  - `--allow-vnext` 模式：可比文件 **5997** 个，**相同 5997；新增拒绝 0；新增接受 0；其他诊断变化 0**（耗时 54.8s）。
- **核心门禁与 `tsc` 实测（`/tmp/jenny_b2a_optA`）：**
  - `tsc --noEmit`（E19）：**0 错误**
  - E16 `spec_corpus`：`run 2516/2516`、`gap 25`、`known 4`（零变化）
  - E18 `jrt_tests`：`97 passed`；E20 `exec_tests`：`104 passed`
  - E23 `ref_exec`：2629 单元，`接受且干净 499`，**健全性缺陷 `0（内存）/ 0（类型）`**
  - E24 `fuzz`（seed 1, n=1000）：**健全性缺陷 `0（内存）/ 0（类型）`**
  - E27 `1206`、E28、E29 `960`、E32 `3143`、E33 `1145`、E34 `2629`、**E36 `ty_audit --gate`（7130 单元，644497 次求值，写入冲突 0）**、E39 `73`、E41 `75` 全部通过
  - （此前无 `D309` 改动版亦跑通全量 E1–E41 41/41 通过及批次号段 3 种子 `114320000`–`114320002` × `fuzz --n 3000` 全部 `0/0`；实施阶段将在最终代码上全量重跑 E1–E41 与 3 种子 × `n=3000`）
- **Q1 选 A（`FC-11` / `D309` / `Ev.V(1)` / `valCmp`）与控制流壳探针实测：**
  - [`pattern_lit_probes.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/pattern_lit_probes.jn)：`check` 0 诊断，`test_fc11_all` 返回 `100`（全部 5 格 `FC-11` + `<T: Float>` 通过），`test_ev_ctor`（`Ev.V(1)` 构造）返回 `42`；
  - 13 条 `D309` 反例（`i64` × `true`/`"a"`/`2.5`/`'c'`、`u8` × `300`、`f32` × `16777217`、`is true`、`i64 ! E` × `1`、`(i64, bool)` × `(1, 2)`、`E.V("a")`、`[]u8` × `"abc"`、`f64?` × `true`、`u8?` × `300`）全部精准报 `E0345` / `E0313`；
  - `Runtime.valCmp` 3 组跨类型（`Rec A vs B`、`Enum EA vs EB`、`Ordering vs EB`）全部精准抛 `TypeConfusion`；
  - **撤回变异 4 实测**：在 `/tmp/jenny_b2a_optA` 撤回 `gen.ts` `pat()` 传 `p.ty` → 5 格 `FC-11` 浮点字面量模式全部立即转红为 `illtyped: jrt：跨族比较 number == int`；
  - [`edge_probes.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn)：`check` 0 诊断，`test_all` / `test_more` 均 `pass`；
  - [`run_sh_probe.ts`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts)：`108 cases`（80 格 `SH/` + 28 格 `ADV/`），`0 mismatches`；
  - `H10`（S1）`s1a`/`s1c`/`s1d`/`s1e` 与 `H13`（S3）`s3a` `drv` 在 `--unchecked` 下立即被严格 `jrt` 捕为 `illtyped`；`s2a`/`s2b`/`s3e`/`s3f`/`s3g` 停在 `return` 边界 `coerce()`，归入 §“B2b 输入”。

---

### 0.6 改什么 / 不改什么（含 Q1 选 A 与 SOP §4.3 门槛判定）

#### 改什么（全部为“根本”修法，零 `TEMP` 补丁）

1. **`compiler/runtime/jrt.ts`（核心收紧）**：
   - `eq()`：删除 `Number(...) === Number(...)` 跨族强转与末尾 `return a === b` 兜底；`HandleV`/`ArenaPtrV` 校验对侧只能同族或 `null`；按值族严格分派，跨族与 `Rec`/`EnumV` 不同名类型（`a.t !== b.t`）一律抛 `TypeConfusion`（含双侧值族与 `@site`）。
   - `binop()`：删除 `IntV` 与 `number` 混算/混比强转；先显式拦截 `IntV` × `number` 抛 `TypeConfusion`，浮点分支严格收紧为 `typeof a === "number" && typeof b === "number"`。
   - `valCmp()`（L3281–3309）：与 `eq()` `FC-4` 统一为同一条规则，`Rec`/`EnumV` 分支入口即判 `if (a.t !== b.t) throw new TypeConfusion(...)`（同时覆盖用户 `cmp` 与 `Ordering` 分支）。
   - 其余语言层面跨族点（§0.3 A #6–#8）：收紧浮点 `min`/`max`/`clamp`/`total_cmp`、整数 `bVal`/`clamp`、`from_bits`、`cast(-> f32/f64)` 与 `builtin()` 的 `arena_ptr.eq` 入口。
2. **台账 [`D309`](../../ledger/compiler.md#d309) 修复（用户决策 Q1 选 A，并入本单）**：
   - `compiler/src/core/ast.ts`（1 行）：`PatternLiteral` 新增 `readonly ty?: TypeExpr;`（`"ty"` 已在 `NON_CHILD_KEYS`）。
   - `compiler/src/verify/decl_check/patterns.ts`（约 36 行）：`checkPatternShape` `PatternLiteral` 分支对非空字面量模式按被匹配位置类型做家族（`E0345`）与范围/精度（`E0313`）校验（拒绝 `TypeResult`/`TypeDyn`/`TypeSlice`/异族，剥一次 `TypeNullable`，复用 `literalCompatCo` + `litRangeCheck`），并经 `effect()` 回写 `p.ty`（类型集形参保留 `T`，具体标量经 `literalTyOf` 定型）。
   - `compiler/src/backend/js/gen.ts` `pat()` `PatternLiteral`（1 行）：只读前端写好的 `p.ty`，调用 `this.literal(p.litKind, p.value, p.ty)`。
3. **SOP §4.3 连带修复项（全部满足 4 项门槛：同触点、规范明文、小改动 ≤30 行、边界可控）**：
   - **(a) `compiler/src/backend/js/gen.ts` `gpPlain` `LiteralExpr` / `literal()`（约 11 行）**：整数字面量读取 `ty`，若 `scalarOf(ty)` 为 `f32`/`f64` 直接按浮点发射（依据 `core/01 §1.1` 第 4 条），若为类型集形参 `T` 发射 `rt.litForType(__tdN.name, raw)`，根治 `E0312-P10`/`P11` 及 `Ev.V(1)` / `FC-11` 整浮字面量发射错族；
   - **(c-1) `compiler/runtime/jrt.ts` `coerceFloatLitForType` / `litForType` / `binopForType` / `unopForType` / 浮点 `total_cmp`（约 22 行）**：仅在 `typeName === "f32" | "f64"` 时把无位宽整数字面量（`w === null`）定型为目标浮点，保障 `<T: Numeric>` / `<T: Float>` 合法程序（依据 `core/01 §1.4` 第 3 条）同时绝不放过已定宽 `IntV`；
   - **(c-2) `compiler/runtime/jrt.ts` `defaultOfType("tup")`（1 行）**：返回 `this.arr(items)`（`t: "[]"`）取代 `t: "()"`，与 `TupleExpr`/`valCmp`/`valHash`/`eq` 对齐（依据 `next/01 §1.2` 元组 `Default`/`Eq`）。
4. **`compiler/tests/spec_corpus/`（`D309` 正反语料，当前最大号 `E0313`: N25/P5，`E0345`: N396/P102）**：
   - 负例 `E0345-N397`～`E0345-N402`：`match x: i64` 写 `true` / `"a"` / `'c'`、`x: i64 is true`、`match g(): i64 ! E { 1 -> }`、`(i64, bool)` 写 `(1, 2)`、`E.V("a")`（`f64` 载荷）、`[]u8` 写 `"abc"`、`f64?` 写 `true`；
   - 负例 `E0313-N26`～`E0313-N29`：`match x: i64 { 2.5 -> }`、`match x: u8 { 300 -> }`、`match x: f32 { 16777217 -> }`、`match x: u8? { 300 -> }`；
   - 正例 `E0345-P103`～`E0345-P104`、`E0313-P6`：`match x: f64 { 1 -> }`、`if x is 1`、`(1, 2)` 对 `(f64, i64)`、`f64?` 含 `2` 臂、`Ev.V(1)` 浮点载荷模式与构造、`<T: Float>` 泛型 `match`。
5. **`compiler/tools/soundness_matrix.ts`（E28 新增 `SH/` 段）**：
   - 新增 `shellTypeCells()` 并入 `--matrix=type` 与 `--show=` 列表，严格覆盖 §0.7 所列 **80 格**（`if` 20 + `match` 19 + `catch` 19 + `??` 22，含全部 4×4×4=64 基础正交格 + 16 格正反细分与全部接受格的 `expectRet` 精确断言）。
6. **`compiler/tests/runtime/jrt_tests.ts` 与 `compiler/tests/runtime/exec_tests.ts`**：
   - `jrt_tests.ts`：新增跨族 `eq()` / `binop()` / `valCmp()`（`Rec A vs B`、`Enum EA vs EB`、`Ordering vs EB`）/ `handleEq` / `arenaPtrEq` / 浮点与整数内建 / `cast` / `defaultOfType("tup")` / `coerceFloatLitForType`（放行 `w=null`、拒绝 `w="i64"`）必报与不报单测；
   - `exec_tests.ts`：新增 `FC-11` 全部 5 格 + `<T: Float>` 精确返回值回归、`Ev.V(1)` 浮点载荷**表达式构造**精确返回值回归（依赖 `gen.ts` `LiteralExpr` 浮点发射）、`edge_probes.jn`、 `tup_default_eq.jn`、代表性 `ADV/` 探针以及 `--unchecked` 下 S1/S3 跨族比较/运算必报 `illtyped` 测试。
7. **批次 fuzz 登记表**：实施阶段从本批次 `docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json` 号段 `[114320000, 114321000)` 顺序取 3 个未用种子 `114320000`、`114320001`、`114320002`（已与全局 `docs/tests/fuzz_seeds.json` 去重确认无碰撞）各跑 `fuzz --n 3000`，新建该批次表并写入 `allocations`（`phase: "IMPLEMENTING"`），**绝不修改全局 `docs/tests/fuzz_seeds.json`**。

#### 不改什么

- **不做槽位写入 / 函数返回边界动态族标签**（`decl()` / `assign()` / `lwrite()` / `coerce()` 浮点进 `IntTy` 与已定宽 `IntV` 进浮点 / `checkScalarWrite()` / `ret()`）——属 **B2b** 范围，写入 §“B2b 输入”。
- **不改规范、诊断码、文法与生成物**；检查器仅按 Q1 选 A 修 `patterns.ts` `checkPatternShape` `PatternLiteral`（`D309`），不触碰其余检查器模块。
- **不在 B2a 开启跨符号整数（`i64` vs `u64`）运行期拦截**：发现的基线 `for i in 0..n`（`n: u8`）丢失位宽问题已领号登记为 [`D307`](../../ledger/compiler.md#d307)；`<T: Numeric>`/`<T: Float>` 体内整数字面量 `e.ty` 落成 `i64` 问题已领号登记为 [`D308`](../../ledger/compiler.md#d308)。
- **不修改 `soundness_matrix.known.json`**（E28 `SH/` 全部 0 异常，绝不把漏报写入 `known.json`）。

---

### 0.7 E28 `SH/` 段控制流壳格子清单与数量对账

#### 数量对账（消除 §0.5 / §0.6 / §0.7 口径歧义）

- **并入 E28 `--matrix=type` 的 `SH/` 正式矩阵：严格 80 格**（全部对应 [`run_sh_probe.ts`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts) Part A）：
  - `SH/if/*`：**20 格**（`exp` 6 + `noexp` 6 + `top_disc` 4 + `nest_disc` 4）
  - `SH/match/*`：**19 格**（`exp` 6 + `noexp` 5 + `top_disc` 4 + `nest_disc` 4）
  - `SH/catch/*`：**19 格**（`exp` 6 + `noexp` 5 + `top_disc` 4 + `nest_disc` 4）
  - `SH/coal/*`（`??`）：**22 格**（`exp` 6 + `noexp` 8 + `top_disc` 4 + `nest_disc` 4）
  - 小计：`20 + 19 + 19 + 22 = 80` 格（覆盖全部 4×4×4 = 64 基础正交组合，零不可表达跳过格 + 16 格 `exp`/`noexp` 的 `lit`/`mix_cont`/`cross_fam` 正反细分对照）。
- **第 0 步额外 `ADV/` 对抗探针：28 格**（对应 `run_sh_probe.ts` Part B，测试 `??` / `catch` 已定型变量右操作数、数组/元组容器、浮点/布尔异族对照，不计入 E28 `SH/` 80 格；`run_sh_probe.ts` 总计 = **80 `SH/` + 28 `ADV/` = 108 格**）。

#### 80 格 `SH/` 矩阵明细

四维正交：`{if, match, catch, ??}` × `{exp(有期望), noexp(无期望值位), top_disc(顶层语句丢弃位), nest_disc(嵌套丢弃位)}` × `{lit(字面量), typed(已定型), mix_cont(混合容器), cross_fam(异族)}`。

> **形式说明（无整格跳过）：** `catch` 左操作数按规范必为 `T ! E`（可失败调用），`??` 左操作数按规范必为 `T?`（或 `null`），故在 `lit` / `mix_cont` 维以“左为 `T ! E` / `T?`、右恢复/回退臂为字面量或字面量容器”表达（所有 4 × 4 × 4 = 64 个基础组合均可合法表达，无不可表达跳过格）。

| 壳（格数） | 位置 | `lit`（正例 `expectRet` / 反例码） | `typed`（正例 `expectRet`） | `mix_cont`（正例 `expectRet` / 反例码） | `cross_fam`（预期与码/值） |
| :-: | :-: | :--- | :--- | :--- | :--- |
| `if` (20) | `exp` (6) | 正 `7`；反 `u8` 装 `300` → `E0313` | 正 `9` | 正 `(i64,i64)` 混 `(3,4)` → `3`；反 `(2.5,4)` → `E0313` | 拒 `E0345`（`1` vs `true`） |
| `if` | `noexp` (6) | 正 `8`（`+1`） | 正 `10`（`+1`） | 正 `.p0` → `3`；反 `(2.5,4)` → `E0313`；反 `(300,4)` 进 `(u8,u8)` → `E0313` | 拒 `E0345`（`== true`） |
| `if` | `top_disc` (4) | 正 `11` | 正 `12` | 正 `13` | **接受** `14`（`D306` 丢弃位允许异族） |
| `if` | `nest_disc` (4) | 正 `21` | 正 `22` | 正 `23` | **接受** `24`（`D306` 嵌套丢弃位允许异族） |
| `match` (19) | `exp` (6) | 正 `8`；反 `300` → `E0313` | 正 `3` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `match` | `noexp` (5) | 正 `9` | 正 `4` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `match` | `top_disc` (4) | 正 `31` | 正 `32` | 正 `33` | **接受** `34` |
| `match` | `nest_disc` (4) | 正 `41` | 正 `42` | 正 `43` | **接受** `44` |
| `catch` (19) | `exp` (6) | 正 `7`；反 `(300,1)` → `E0313` | 正 `9` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `catch` | `noexp` (5) | 正 `8` | 正 `10` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `catch` | `top_disc` (4) | 正 `51` | 正 `52` | 正 `53` | **接受** `54` |
| `catch` | `nest_disc` (4) | 正 `61` | 正 `62` | 正 `63` | **接受** `64` |
| `??` (22) | `exp` (6) | 正 `7`；反 `300` → `E0313` | 正 `9` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `??` | `noexp` (8) | 正 `8` | 正 `10` | 正 `5`；反 `(2.5,6)` → `E0313`；反 `(300,6)` → `E0313` | 拒 `E0345`（`==10` / `+1` / `(1,2).p1` 3 格） |
| `??` | `top_disc` (4) | 正 `71` | 正 `72` | 正 `73` | **接受** `74` |
| `??` | `nest_disc` (4) | 正 `81` | 正 `82` | 正 `83` | **接受** `84` |

> 注：所有接受格均经 `checkerVerdict` 零诊断前置校验（SOP §5 G2 ③），并启用 `expectRet` 精确断言返回值、`forbid` 锁禁止诊断码；所有拒绝格均锁定 `E0313` / `E0345`。

---

### 0.8 必做失败关闭（FC）清单（按 AST / 运行时消费点系统清点）

| 编号 | 消费点 / 入口 | 失败关闭断言与预期异常 |
| :-: | :--- | :--- |
| **FC-1** | `jrt.ts` `eq()` 整数分支 | 一侧 `IntV`、另一侧非 `IntV` 且非 `null`/`undefined`（含 `number`/`boolean`/`CharV`/`StrV`/`View`/`Rec`/`EnumV`/`HandleV`/`ArenaPtrV`）→ 必抛 `TypeConfusion`（含双侧族名与 `@site`），不经 `Number()` 强转 |
| **FC-2** | `jrt.ts` `eq()` 原始值与末尾兜底 | `number` 仅与 `number`、`boolean` 仅与 `boolean`、`bigint` 仅与 `bigint`、`CharV` 仅与 `CharV`、`isText` 仅与 `isText`、切片 `View` 仅与切片 `View` 比较；其余全部抛 `TypeConfusion`，禁止 `return a === b` 静默返回 `false` |
| **FC-3** | `jrt.ts` `eq()` 的 `HandleV` / `ArenaPtrV` 与 `builtin()` `arena_ptr.eq` | 一侧为 `HandleV`（或 `ArenaPtrV`）时，另一侧只能是同族或 `null`；遇到其他任何值族（含 `IntV`/`boolean`/`number`/`undefined`）必抛 `TypeConfusion`，不得经 `norm()` 静默归一为 `null` |
| **FC-4** | `jrt.ts` `eq()` 与 `valCmp()` 的 `Rec` / `EnumV` 比较 | 两者统一按同一规则执行：`a.t !== b.t` 时必抛 `TypeConfusion`（含用户 `cmp` 与 `Ordering` 分支，禁止异型值进入用户 `cmp` 或只查 `a.t === "Ordering"`；同时 `defaultOfType("tup")` 统一使用 `t: "[]"` 防止合法元组误伤） |
| **FC-5** | `jrt.ts` `binop()` 数值运算与大小比较 | `(isInt(a) && typeof b === "number") || (typeof a === "number" && isInt(b))` 对所有算符（`+ - * / % < <= > >=` 及位/移位）一律抛 `TypeConfusion`；浮点分支严格为 `typeof a === "number" && typeof b === "number"` |
| **FC-6** | `jrt.ts` `coerceFloatLitForType` / `litForType` / `binopForType` / `unopForType` 浮点分支 | `typeName === "f32" | "f64"` 仅对无位宽整数字面量（`isInt(v) && v.w === null`）按目标浮点定型；**已定宽 `IntV`（`v.w !== null`）与其他跨族值严禁转换**，必透传至 `eq()`/`binop()` 抛 `TypeConfusion` |
| **FC-7** | `jrt.ts` `builtin()` 浮点方法（`min`/`max`/`clamp`/`total_cmp`） | 禁止 `Number(this.val(...))` 隐式强转；非 `number` 实参（`total_cmp` 除 `w === null` 整数字面量外）必抛 `TypeConfusion` |
| **FC-8** | `jrt.ts` `builtin()` 整数方法（`bVal`/`clamp`）与 `callStatic` `from_bits` | 禁止 `isInt(x) ? x.v : 0n` 静默兜底；非 `IntV` 必抛 `TypeConfusion` |
| **FC-9** | `jrt.ts` `cast(-> f32/f64)` | 禁止非数值静默产出 `NaN`；非 `IntV` 且非 `number` 必抛 `TypeConfusion` |
| **FC-10** | `gen.ts` `gpPlain` `LiteralExpr`（`litKind === "int"`） | 仅读取前端 `e.ty`（不建第二套推导）；`scalarOf(e.ty)` 为 `f32`/`f64` 时直接发射对应 JS 浮点（覆盖 `E0312-P10`/`P11` 与 `Ev.V(1)` 浮点载荷构造），类型集形参 `T` 发射 `rt.litForType(__tdN.name, raw)`，其余保持 `rt.lit(raw)` |
| **FC-11** | `patterns.ts` `checkPatternShape` → `gen.ts` `pat()` `PatternLiteral` → `jrt.ts` `matchAt("lit")`（`D309` / Q1 选 A） | ① 检查器校验非空字面量模式类型与范围/精度（拒 `TypeResult`/`TypeDyn`/`TypeSlice`/异族报 `E0345`，浮点进整数位/越界/浮点精度丢失报 `E0313`，可空位剥一次 `TypeNullable`），经 `effect()` 回写 `p.ty`；② `gen.ts` `pat()` 仅读 `p.ty` 发射浮点（不建影子推导）；③ 必含 5 格正例精确值断言：`match x: f64 { 1 -> }`、`if x is 1`、元组 `(1, 2)` 对 `(f64, i64)`、`f64?` 含 `2` 臂、变体载荷 `Ev.V(1)`（`f64` 载荷），另加 `<T: Float>` 泛型 `match` |

---

### 0.9 探针与撤回变异计划（实施阶段 G4 必跑）

1. **撤回变异 1（`eq()` 收紧）**：导出副本上恢复 `jrt.ts` `eq()` 的 `Number(...) === Number(...)` 强转 → `jrt_tests.ts` 跨族 `Int` vs `bool`/`number` 断言与 `exec_tests.ts` S1 `--unchecked` 测试必转红。
2. **撤回变异 2（`binop()` 收紧）**：导出副本上恢复 `jrt.ts` `binop()` 的 `(typeof a === "number" || isInt(a))` 混算分支 → `jrt_tests.ts` `Int` × `number` 算术/比较断言与 `exec_tests.ts` S3 `--unchecked` 测试必转红。
3. **撤回变异 3（`gen.ts` `LiteralExpr` 浮点发射）**：导出副本上撤回 `gen.ts` `gpPlain` `LiteralExpr` 传 `e.ty` → `E23` `ref_exec` 的 `E0312-P10.jn` / `E0312-P11.jn` 与 `exec_tests.ts` `Ev.V(1)` 构造回归格立即转红。
4. **撤回变异 4（`gen.ts` `pat()` `PatternLiteral` 浮点发射，`FC-11`）**：导出副本上撤回 `gen.ts` `pat()` 传 `p.ty` → 5 格 `FC-11` 浮点字面量模式正例（`match f64`、`is f64`、`(1, 2)`、`f64?` `2` 臂、`Ev.V(1)`）全部立即转红为 `illtyped`（已在第 0 步导出副本实测验证 5/5 必红）。

---

## 待裁定项

无。

> **已拍板裁定记要**：
> - **用户决策 Q1 = 选 A（2026-11-28）**：本单合并修复字面量模式漏检（台账 [`D309`](../../ledger/compiler.md#d309)）——检查器校验非空字面量模式类型（异族 `E0345`）与数值范围/精度（`E0313`）并回写 `p.ty`，`gen.ts` `pat()` 仅读 `p.ty` 发射浮点，同步补齐 `FC-11`、`impact-predict` 与正反语料。
> - 其余核查项：① `char` 与整数比较在现行规范 [`core/01 §1`](../../design/specs/core/01_types.md)、`§1.4` 与 [`next/01 §1.2`](../../design/specs/next/01_traits_and_generics.md) 中已有明确条文禁止跨族比较；② `valCmp()` 收紧 `a.t !== b.t` 与 `eq()` `FC-4` 保持同一口径；③ 其余 (a)/(c) 类修正均满足 SOP §4.3 四项门槛，无需拆单。

---

## 影响面预测

经 `node compiler/tools/impact_scan.ts /tmp/jenny_b2a_base /tmp/jenny_b2a_optA` 在全仓 **5997** 个可比 `.jn` / `.jni` 文件上实测（默认模式与 `--allow-vnext` 模式均为：**相同 5997；新增拒绝 0；新增接受 0；其他诊断变化 0**），既有语料/库/基准零静态诊断变化（新增正反例位于本单新建语料文件，不属既有文件变化）：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## B2b 输入

第 0 步扫描与 `--unchecked` 实测（`H11`/`H13`）确认，以下**槽位写入与函数返回边界**层面的越族情形无法由 `eq()`/`binop()`/`valCmp()` 捕获，供后续起草 **B2b** 交接单与第 0 步设计卡直接引用：

1. **`jrt.ts` `coerce(v, ty, site)`（L2953–2973）的两处盲区与规则统一**：
   - **浮点写入整数槽不报错**（复现：`H13` `s3e`/`s3f`/`s3g`）：`isIntTy(ty)` 时收到 JS `number`（如 `2.5`），`coerce` 直接 `return v`，导致 `i64` 返回值/变量槽装入浮点 `2.5` 未报 `TypeConfusion`；
   - **已定宽整数静默转浮点与单一规则统一**（复现：`H11` `s2a`/`s2b`）：B2a 新增的 `coerceFloatLitForType` 仅将 `v.w === null` 的无位宽整数字面量定型为浮点，而 `coerce()` L2962 `if ((ty === "f32" || ty === "f64") && isInt(v))` 仍把已定宽 `IntV`（`v.w !== null`）静默转成浮点，两者目前是两套口径——**B2b 应让 `coerce()` 的浮点分支直接复用 `coerceFloatLitForType`，并对已定宽 `IntV` 进浮点槽抛 `TypeConfusion`**，全运行时只保留这一份字面量定型规则；
   - **此外 `NON_SCALAR_KINDS`（L5423）漏列 `"char"` / `"handle"` / `"guard"` / `"hfn"` / `"res"`**，且 `ty === "char"` 分支缺失，`char` 与整数/浮点/布尔互进 `coerce()` 均未拦截。
2. **`jrt.ts` `checkScalarWrite(old, v, what, site)`（L1612–1619）**：
   - 将 `IntV` 与 `number` 合并为同一布尔标志 `oldNum`，导致向已有 `i64` 字段写入 `2.5`、或向已有 `f64` 字段写入已定宽 `IntV` 均不报 `TypeConfusion`；且仅覆盖字段路径写入（`lwrite` `path.length > 0`），不覆盖 `assign()` / 顶层槽 `lwrite`（`path.length === 0`）与 `decl()`。
3. **`jrt.ts` `decl()`（L1424）/ `assign()`（L1541）/ `ret()`（L2826）与 `gen.ts` 发射点**：
   - `decl(name, value, owned, site)` 无类型族参数；`gen.ts` 仅在部分标量边界调用 `this.coerce()`（`gen.ts:922–963`、`1551`、`1628`、`2515`、`4464`、`4471`），对非标量复合类型（元组分量、结构体字段、数组元素、枚举载荷）以及泛型擦除/单态化边界不发射槽位族标签。
   - B2b 设计需同步评估：① `decl`/`assign`/`lwrite`/`ret` 携带轻量动态族标签（如 `int`/`float`/`bool`/`char`/`str`/`rec:<T>`/`enum:<T>`/`arr`/`view`/`box`/`handle`/`arena`/`guard`/`fn`/`nullable:<F>`）；② 泛型未具化形参 `T` 经 `__td` 字典取标签的策略；③ 与已登记台账 [`D307`](../../ledger/compiler.md#d307)（`for i in 0..n` 循环计数器丢失 `u8` 位宽）和 [`D308`](../../ledger/compiler.md#d308)（类型集泛型体内整数字面量 `e.ty = i64`）的协同处理。

---

## 做了什么

- **第 0 步初版（2026-11-28）**：完成 `compiler/runtime/`（`jrt.ts`、`arena_rt.ts`）与 `gen.ts` 全量跨族触点检索；在导出副本 `/tmp/jenny_b2a_proto` 上完成严格 `jrt` 原型实测（含全量 41 项 `regress.ts`、`ref_exec` 2629 单元、`benchmarks/seed_10` 10 项、`library/std/` 7 模块、批次号段 3 种子 `114320000`–`114320002` × `fuzz --n 3000`、以及 `SH/` 与对抗探针）；领号登记范围外既有 Minor 台账 `D307`、`D308`；沉淀第 0 步探针集 [`docs/tests/2026-11-28_jrt_strict_eq_binop_step0/`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/README.md) 与本设计卡。
- **第 0 步修订（2026-11-28，响应核对意见与用户决策 Q1 选 A）**：领号登记 [`D309`](../../ledger/compiler.md#d309)（🔴 Major，已排单本单）并纳入“改什么”；补全 `PatternLiteral` 触点、`FC-11` 与撤回变异 4；收紧 `valCmp()` `a.t !== b.t` 与 `FC-4` 统一；对账 `SH/` 80 格 + `ADV/` 28 格 = 108 格；补 `Ev.V(1)` 浮点载荷构造回归格与 B2b `coerce()` 复用 `coerceFloatLitForType` 说明；在导出副本 `/tmp/jenny_b2a_optA` 上实测 `impact_scan`（默认与 `--allow-vnext` 均 5997/5997 零变化）、`tsc` 0 错误、E16/E18/E20/E23/E24/E27/E28/E29/E32/E33/E34/E36/E39/E41 全部通过及撤回变异 4（5/5 必红）。

## 提交

- 第 0 步设计卡与探针提交：见 `git log --grep='^Task: T-20261127-jrt-strict-eq-binop'`。

## 验证

- 第 0 步原型导出副本实测（详见 §0.5）：
  - `impact_scan.ts`（`/tmp/jenny_b2a_base` vs `/tmp/jenny_b2a_optA`）：默认与 `--allow-vnext` 均 `相同 5997；新增拒绝 0；新增接受 0；其他诊断变化 0`；
  - 选项 A 原型：`tsc --noEmit` 0 错误；E16 `2516/2516`、E18 `97 passed`、E20 `104 passed`、E23 `ref_exec` `0/0`、E24 `fuzz` `0/0`、E27/E28/E29/E32/E33/E34/E36（0 写入冲突）/E39/E41 全部通过；`run_pattern_lit_probe.ts` 18/18 通过；撤回变异 4（drop `p.ty` in `gen.ts` `pat()`）5/5 `FC-11` 格转红；
  - 全量 `regress.ts`（41/41）与批次种子 `114320000`–`114320002` × `fuzz --n 3000`（均 `0/0`）已在第 0 步初版实测通过，实施阶段将在最终代码上全量重跑回填；
  - `run_sh_probe.ts` 108/108 通过（80 `SH/` + 28 `ADV/`）；`docs_audit.ts` 0 失效链接。
- 实施阶段提交态自检数字：待 `IMPLEMENTING` 阶段实测回填。

## 没做 / 交接

- 本阶段仅为第 0 步，未改本工作区任何编译器/运行时源码；待第 0 步修订核对通过后进入 `IMPLEMENTING` 阶段按 §0.6 实施并完成全量门禁与 4 项撤回变异。

## 需留意事项（告知）

- **用户决策 Q1 选 A 扩大本单触点并登记 Major 台账 [`D309`](../../ledger/compiler.md#d309)**：本单除收紧 `jrt.ts` 与 `gen.ts` 外，合并修复 `verify/decl_check/patterns.ts` `checkPatternShape` 对非空 `PatternLiteral` 漏做类型/范围校验及不回写 `p.ty` 的健全性缺陷（同步 `core/ast.ts` `PatternLiteral.ty` 1 行与 `gen.ts` `pat()` 读 `p.ty`），并补 `FC-11` 与 `E0345`/`E0313` 正反语料；导出副本 `impact_scan` 实测全仓 5997 文件零新增拒绝/接受/诊断变化。
- **`valCmp()` 同步收紧**：`jrt.ts:3281–3309` `Rec`/`EnumV` 分支入口同步增加 `a.t !== b.t` 抛 `TypeConfusion`，与 `eq()` `FC-4` 统一为单一规则（一并保护用户 `cmp` 与 `Ordering` 分支）。
- **已登记 2 条范围外基线既有 Minor 台账**：[`D307`](../../ledger/compiler.md#d307)（`gen.ts` `forStmt` 区间循环 `for i in 0..n` 丢失 `u8` 端点位宽）与 [`D308`](../../ledger/compiler.md#d308)（`decl_check` 在 `<T: Numeric>` / `<T: Float>` 体内给整数字面量写 `e.ty = i64` 而非 `T`），归入 B2b / 清债输入。
- **按 SOP §4.3 纳入 3 项小改动连带修复**：① `gen.ts` `LiteralExpr(int)` 按 `e.ty` 发射浮点与类型集字面量（解 `E0312-P10`/`P11` 与 `Ev.V(1)` 构造）；② `jrt.ts` `coerceFloatLitForType` / `litForType` / `binopForType` / `unopForType` / 浮点 `total_cmp` 仅对 `w === null` 无位宽整数字面量定型为浮点；③ `jrt.ts` `defaultOfType("tup")` 返回 `t: "[]"` 对齐 `TupleExpr`。
- **E28 `SH/` 格数已对账**：正式并入 E28 `--matrix=type` 的 `SH/` 段为严格 **80 格**（`if` 20 + `match` 19 + `catch` 19 + `??` 22）；`run_sh_probe.ts` 另含 **28 格** `ADV/` 第 0 步对抗探针，合计 108 格。
- **`library/std/` 运行覆盖面说明**：`library/std/mem/mod.jn` 在 `jenny run` 下因基线泛型实例化注解缺失为 `unrunnable`（非 `illtyped`）；`library/std/process/mod.jn --all` 的外部阻塞函数基线 `timeout`；其余 6 模块蓝图测试与 `seed_10` 19 条蓝图测试在严格 `jrt` 下全通过。
- **B2b 衔接输入已更新**：除槽位写入/返回边界动态族标签外，已明确要求 B2b 让 `coerce()` 浮点分支（`jrt.ts:2962`）直接复用本单新增的 `coerceFloatLitForType`，消除两套规则。
- **批次 fuzz 种子规划**：将在 `IMPLEMENTING` 阶段新建 `docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json` 并登记 `114320000`、`114320001`、`114320002`（号段 `[114320000, 114321000)`，已与全局表去重）。

## 流程摩擦

无。
