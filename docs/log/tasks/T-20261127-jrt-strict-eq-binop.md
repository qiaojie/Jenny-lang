# T-20261127-jrt-strict-eq-binop：`jrt` 比较 / 算术跨族哨兵收紧 + E28 控制流壳矩阵 + 严格 `jrt` 全仓扫雷（B2a）

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步设计卡完成，待核对）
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
5. **[`next/01 §1.2`](../../design/specs/next/01_traits_and_generics.md)（`Eq`/`Ord`/`Hash`/`Default` 矩阵与指针 `==` 总则）**：
   - 10 个整数标量、`bool`、`char` 各自独立满足 `Eq`/`Ord`（`pub fn eq(self, other: Self) -> bool`、`pub fn cmp(self, other: Self) -> Ordering`），`char` 仅与 `char` 按 Unicode 码点比较，不与整数跨族比较；
   - 浮点数 `f32`/`f64` 支持表达式层 IEEE 754 `==`/`!=`/`<`/`<=`/`>`/`>=` 与 `.total_cmp(self, other: Self) -> Ordering`；
   - `T?` 允许与 `null` 比较；弱柄 `handle T`、`arena` 族按 C15 规范化仅与同族或 `null` 判等，与值类型混写 `==`/`!=` 报 `E0345`；
   - 匿名元组 `(T0, T1, ...)` 递归满足 `Default`/`Eq`/`Ord`/`Hash`。

---

### 0.2 触点扫描与流水线核对（零新增平行状态表）

按 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段逐阶段核对：

| 流水线阶段 | 本单是否修改 | 下游消费与平行状态核对 |
| :--- | :---: | :--- |
| 1. 前端解析与门禁（`frontend/`） | 不改 | 零改动 |
| 2. Core 去糖与名字解析（`core/`、`resolve/`） | 不改 | 零改动 |
| 3. 类型、所有权与证明（`verify/`） | 不改 | 不改检查器；不新增模块级状态（E37 零变化）；不新增旁注表或按裸名索引的第二张表 |
| 4. 参考后端与运行时（`backend/js/gen.ts`、`runtime/jrt.ts`） | **修改** | `gen.ts` `LiteralExpr` 直接读取前端已定型的 `e.ty`（不建影子推导）；`jrt.ts` 仅收紧运行期跨族判定与修正 `defaultOfType("tup")` 标签 |
| 5. 测试与门禁（`tools/soundness_matrix.ts`、`tests/runtime/jrt_tests.ts`、`tests/runtime/exec_tests.ts`） | **修改** | E28 新增 `SH/` 控制流壳矩阵并入 `--matrix=type`；`jrt_tests.ts` / `exec_tests.ts` 补齐跨族哨兵与 `<T: Numeric>` / `Tuple.default()` 回归断言 |

**检索口径（供验收线同口径复核）：**
- 检索目录：`compiler/runtime/`（含 `jrt.ts`、`arena_rt.ts` 共 2 个文件）
- 检索命令 1（跨族数值/类型谓词与强转）：
  `grep -nE 'isInt\(|Number\(|BigInt\(|typeof [a-zA-Z0-9_.]+ === "(number|boolean|string|bigint)"|isChar\(|isStr\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`（命中 208 行）
- 检索命令 2（值比较与 Math/String 隐式转换）：
  `grep -nE '==|!=|Math\.|parseFloat|parseInt|String\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
- 检索命令 3（`gen.ts` 发射点）：
  `grep -nE 'rt\.(eq|binop|binopForType|unop|unopForType|coerce|int|lit|char|cast|decl|assign|store|lwrite|ret|retOk|retBinding)\(' compiler/src/backend/js/gen.ts`

---

### 0.3 运行时跨族强转点完整清单（`compiler/runtime/jrt.ts` + `arena_rt.ts`）

全量逐处归类为两类：**A. 语言层面的跨族运算/比较（本单收紧）**、**B. 合法内部换算或 B2b 槽位边界（本单不改）**。

#### A. 语言层面的跨族点（本单收紧，共 8 处，全部在 `compiler/runtime/jrt.ts`）

| # | 文件:行号 | 函数 | 现状问题 | 本单收紧方案 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `jrt.ts:3202` | `Runtime.eq` | `if (isInt(a) || isInt(b)) return Number(...) === Number(...)` 把 `IntV` 与 `boolean`/`number`/`StrV`/`CharV`/`Rec`/`EnumV` 静默强转比较 | 删除强转，直接抛 `TypeConfusion`（文案标明双侧值族与 `site`） |
| 2 | `jrt.ts:3203,3242` | `Runtime.eq` | `if (typeof a !== "object" || typeof b !== "object") return a === b` 与末尾兜底 `return a === b` 对 `number==bool`、`bool==StrV`、`CharV==StrV`、`Rec==EnumV`、`View==Rec` 静默返回 `false`；`L3218` 对 `a.t !== b.t`（不同 `struct`/`enum` 类型）静默返回 `false` | 按同族显式分派：`number&number`、`boolean&boolean`、`bigint&bigint`、`CharV&CharV`、`isText&isText`、同类型 `Rec`/`EnumV`（`a.t !== b.t` 抛 `TypeConfusion`）；其余一切落入末尾抛 `TypeConfusion` |
| 3 | `jrt.ts:3197,1383` | `Runtime.eq` / `handleEq` | `handleEq` 内 `norm(x)` 把任意非 `HandleV`（如 `IntV`/`bool`/`StrV`）静默归一成 `null`，致失效句柄 `== 1` 返回 `true` | `eq()` 进入 `handleEq` 前校验另一侧只能是 `HandleV` 或 `null`，否则抛 `TypeConfusion` |
| 4 | `jrt.ts:3199` + `arena_rt.ts:680` | `Runtime.eq` / `arenaPtrEq` | `arenaPtrEq` 内 `norm(x)` 把任意非 `ArenaPtrV` 静默归一成 `null`，致失效 arena 指针 `== 1` 返回 `true`；且 `builtin()` `L4437` `.eq()` 直调 `arenaPtrEq` | `eq()` 与 `builtin()` `arena_ptr.eq` 均校验另一侧只能是 `ArenaPtrV` 或 `null`，否则抛 `TypeConfusion` |
| 5 | `jrt.ts:3070–3093` | `Runtime.binop` | `(typeof a === "number" || isInt(a)) && (typeof b === "number" || isInt(b))` 把 `IntV` 与 `number` 静默转浮点混算/混比（`+ - * / % < <= > >=`） | 先显式拦截 `(isInt(a) && typeof b === "number") || (typeof a === "number" && isInt(b))` 抛 `TypeConfusion`；浮点分支严格收紧为 `typeof a === "number" && typeof b === "number"` |
| 6 | `jrt.ts:4748–4761,4783–4793` | `Runtime.builtin`（浮点 `min`/`max`/`clamp`/`total_cmp`） | 直接 `Number(this.val(a0, site))` 把 `boolean`/`null`/`IntV` 强转为 `1`/`0`/`NaN` | 仅接受 `typeof === "number"`（`total_cmp` 额外放行无位宽整数字面量 `isInt(v) && v.w === null` 以支撑 `<T: Float>` 体内 `x.total_cmp(1)`，已定宽 `IntV` 仍拒）；其余抛 `TypeConfusion` |
| 7 | `jrt.ts:4800–4819,4028` | `Runtime.builtin`（整数 `bVal`/`clamp`）& `callStatic`（`f32`/`f64.from_bits`） | 非 `IntV` 实参静默兜底为 `0n`（`isInt(x) ? x.v : 0n`） | `!isInt(x)` 时抛 `TypeConfusion` |
| 8 | `jrt.ts:5281–5285` | `Runtime.cast`（`-> f32/f64`） | 非 `IntV` 且非 `number` 的值（如 `bool`/`StrV`/`Rec`）静默变成 `NaN` | 仅允许 `isInt(v) || typeof v === "number"`，其余抛 `TypeConfusion` |

> **联动同步点（非放宽口径）：** `jrt.ts:3145–3188` `binopForType` / `unopForType` 对 `typeName === "f32" | "f64"` 仅将**无位宽整数字面量**（`isInt(v) && v.w === null`，即 `<T: Numeric>` / `<T: Float>` 体内尚未具化的字面量 `rt.lit("1")`）按目标浮点定型；**已定宽 `IntV`（`w !== null`）绝不转换**，依然落入 `eq()`/`binop()` 抛 `TypeConfusion`。

#### B. 合法的内部换算与非本单边界（全部核对，本单不动）

| 类别 | 文件:行号 | 函数 | 用途与不改原因 |
| :--- | :--- | :--- | :--- |
| 内部 JS 数组/切片/字符串下标与容量 | `jrt.ts:985,1482,1716,1736,2431,2450,2465,2483,2599–2652,2781,3455–3480,3505,3620,3887–3916,3980,3985,4032,4223,4229,4253,4534,4552,4661,4689–4691,4836–4956,5276,5369`；`arena_rt.ts:324,615,724,748–759,907` | `allocStack`、`subSlice`、`elemLoc`、`indexAt`、`uindexAt`、`reserveVec`、`truncateVec`、`insertVec`、`removeVec`、`slotTake`、`decodeUtf8Bytes`、`extractBytesArray`、`arenaNew`、`arenaAllocSliceFill`、`arenaPtrAt`、`arenaSubSlice`、`resolveObjSlot` 等 | 先已由 `isInt` / `checkBuiltinSize` / `checkBuiltinIndex` 校验为整数，再取 `Number(i.v)` 作 JS 数组/字符串索引或 `DataView` 位宽；属合法内部换算 |
| 显式 `.as<T>()` / `.try_as<T>()` 与字符串解析 | `jrt.ts:2713,4677,5252–5285` | `floatToInt`、`parse_float`、`cast` | 规范明文显式转换（`core/01 §1.3` 第 7、8 条）与 `str.parse_float()` |
| `to_string()` 文本化 | `jrt.ts:4963–4967` | `builtin("to_string")` | `surface/03` 标量转字符串方法 |
| `undefined` 与 `null` 判等前置 | `jrt.ts:3200` | `Runtime.eq` | `null` 支撑 `T? == null` 与 `T? == T`；`undefined` 支撑蓝图断言 `gen.ts:1996` 失败分支 `rt.isFail(...) ? undefined : ...` |
| 槽位/边界定型（B2b 范围） | `jrt.ts:1612–1619,2953–2973` | `checkScalarWrite`、`coerce` | 涉及槽位写入（`i64` 槽装 `2.5`、已定宽 `i64` 进 `f64` 槽）与返回边界，按交接单范围边界留给 **B2b**（详见 §2“B2b 输入”） |

---

### 0.4 收紧后判定表（值族 × 值族）

#### 表 1：`Runtime.eq(a, b, site)`（`==` / `!=`）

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

#### 表 2：`Runtime.binop(op, a, b, site)`（算术 / 位 / 移位 / 有序比较）

| 运算符组 | 放行条件 | 跨族结果 |
| :--- | :--- | :--- |
| `+ - * / %` | 用户 `@operator`；或 `isInt(a) && isInt(b)`；或 `typeof a === "number" && typeof b === "number"`；或 `+` 且 `isText(a) && isText(b)` | 其余（含 `IntV` × `number`、`IntV` × `bool`、`number` × `bool`、`CharV` × `IntV`）全部抛 **TC** |
| `<< >> & \| ^` | 用户 `@operator`；或 `isInt(a) && isInt(b)`；或 `& \| ^` 且 `typeof a === "boolean" && typeof b === "boolean"` | 其余（含 `number` 位运算、`IntV` × `bool`）全部抛 **TC** |
| `< <= > >=` | 用户 `@operator` / `cmp`；或 `isInt(a) && isInt(b)`；或 `typeof a === "number" && typeof b === "number"`；或 `isChar(a) && isChar(b)`；或同族 `valCmp`（`bool`/`Text`/`Slice`/同类型 `Rec`/`Ordering`/`null`） | `IntV` × `number`、`CharV` × `IntV` 等跨族直接抛 **TC** |

---

### 0.5 导出副本原型实测结果与归类表

**原型改动摘要（仅在导出临时副本 `/tmp/jenny_b2a_proto` 上验证，未修改本 worktree 源码）：**
1. `compiler/runtime/jrt.ts`：
   - `binop()`：拦截 `IntV` × `number` 抛 `TypeConfusion`；浮点分支收紧为双侧 `typeof === "number"`；
   - `eq()`：删除 `Number(...) === Number(...)` 强转；`HandleV`/`ArenaPtrV` 限制对侧仅同族或 `null`；删除 `typeof !== "object"` 与末尾 `return a === b` 兜底，改为逐同族分派、`a.t !== b.t` 及跨族均抛 `TypeConfusion`；
   - `binopForType()` / `unopForType()`：新增辅助 `coerceFloatLitForType()`，仅对 `typeName === "f32" | "f64"` 下的无位宽整数字面量（`isInt(v) && v.w === null`）按目标浮点定型，已定宽 `IntV` 不转换；
   - `builtin()`：浮点 `min`/`max`/`clamp` 严格要求 `typeof === "number"`，`total_cmp` 仅接受 `number` 或无位宽 `IntV(w=null)`；整数 `bVal`/`clamp` 与 `from_bits` 非 `IntV` 抛 `TypeConfusion`；`cast(-> f32/f64)` 非数值抛 `TypeConfusion`；
   - `defaultOfType("tup")`（探针复核）：将 `{ k: "rec", t: "()" }` 对齐为 `this.arr(items)`（`t: "[]"`）。
2. `compiler/src/backend/js/gen.ts`：
   - `gpPlain()` `case "LiteralExpr"` 与 `literal()`：`litKind === "int"` 时读取 `this.scalarOf(e.ty)`，若静态定型为 `f32`/`f64`，直接发射 `Math.fround(num)` / `String(num)`（JS `number`），而非 `rt.lit(raw)`。

#### 阶段 1：仅收紧 `jrt.ts`（尚未改 `gen.ts`）时的暴露清单与四类归因

| 入口 | 实测结果 | 新暴露 `TypeConfusion` / `illtyped` | 归类 |
| :--- | :--- | :--- | :-: |
| `regress.ts --only E18,E20..E24,E27..E29,E32,E33,E39,E41` | 12 / 13 通过，仅 E23 报 2 例类型缺陷 | `E0312/E0312-P10.jn`（`1 < 2.5`、`1 * 2.5`、`(if c { 1 } else { 2.5 }) == 1.0` 等）、`E0312/E0312-P11.jn`（`P { a: 1, b: 2.5 }.a == 1.0`） | **(a) `gen.ts` 发射缺陷**：`LiteralExpr(int)` 未看 `e.ty = f32/f64`，恒发射 `rt.lit(raw)`（`IntV`） |
| 批次号段 3 种子 × `fuzz --n 3000` | `114320000` 4 例、`114320001` 0 例、`114320002` 3 例 | 全部 7 例均为 `E0312-P10.jn` / `E0312-P11.jn` 的变异体，同一报错 `int < number` / `int == number` | **(a) `gen.ts` 发射缺陷**（与上同源） |
| `benchmarks/seed_10`（10 项 `.jn`/`.jni` 经 `jenny run`） | 10/10 项、19/19 蓝图测试全 `pass`（`--all` 下 9/9 自由函数全 `pass`） | 0 | — |
| `library/std/`（`mod` + 7 子模块经 `jenny run`） | 6 子模块（`env`/`fs`/`io`/`math`/`net`/`process`）6/6 蓝图测试 `pass`；`mem` 为基线既有 `unrunnable`（“泛型函数 swap 缺检查器实例化注解”，非 `illtyped`）；`--all` 下 14 自由函数 `pass`、`mem` 3 `unrunnable`、`process` 2 `timeout`（外部进程阻塞循环，基线既有） | 0（注：`library/patterns/*.jnp` 为模板非 `.jn`/`.jni`；`library/builtin/*.jni` 为声明蓝图无执行体，已由 E26 `builtin-check` 全量校验） | — |
| 自拟对抗探针 [`edge_probes.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn) | `<T: Numeric>` / `<T: Float>` 体内 `x + 1`、`x == 1`、`x < 2`、`x.total_cmp(1)` 报 `number + int` | `binopForType("f64", ...)` 未对无位宽 `rt.lit("1")` 定型；且检查器对类型集体内整数字面量写 `e.ty = i64` 而非 `T` | **(c) 运行时内部**（`binopForType` 漏浮点字面量定型）+ **基线 Minor 登记 `D308`**（`decl_check` 写 `e.ty = i64`） |
| 自拟探针 [`tup_default_eq.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/tup_default_eq.jn) | 基线返回 `false`；收紧 `a.t !== b.t` 后报 `TypeConfusion` | `jrt.ts:4262` `defaultOfType("tup")` 返回 `t: "()"`，与 `TupleExpr` `t: "[]"` 不一致 | **(c) 运行时内部**（1 行修正） |
| 探索性实验：临时开启 `IntV` 跨符号检查 | `E0312/E0312-P9.jn:23` 报 `i64 < u8` | `gen.ts:2521` `for i in 0..n`（`n: u8`）自增丢失 `u8` 位宽变 `i64` | **基线 Minor 登记 `D307`**（不属 B2a 跨族范围，留待 B2b / 清债池） |
| (b) 检查器健全性缺陷 | **0 条** | 2629 单元 `ref_exec` + 9000 次 fuzz + 108 格 `SH/` 探针均未暴露新检查器漏报 | — |
| (d) 测试 / 工具自身假设 | **0 条** | `jrt_tests` 97/97、`exec_tests` 104/104、`E27`–`E29`、`E32`、`E33`、`E39`、`E41` 零失效 | — |

#### 阶段 2：合入 `gen.ts` 6 行修复 + `jrt.ts` `binopForType`/`total_cmp` 同步后的全量实测

- **全量 `regress.ts`（E1–E41）：41 / 41 全部通过（总耗时 150.6s）**
  - E16 `spec_corpus`：`run 2516/2516`、`gap 25`、`known 4`（零变化）
  - E18 `jrt_tests`：`97 passed`；E19 `tsc`：`0 错误`；E20 `exec_tests`：`104 passed`；E21 `15 passed`；E22 `17 passed`
  - E23 `ref_exec`：2629 单元，`接受且干净 499`，**健全性缺陷 `0（内存）/ 0（类型）`**
  - E24 `fuzz`（seed 1, n=1000）：**健全性缺陷 `0（内存）/ 0（类型）`**
  - E27 `1206`、E28、E29 `960`、E32 `3143`、E33 `1145`、E39 `73`、E41 `75` 全部 0 异常
- **批次号段 3 种子 × `fuzz --n 3000`（全部 0 / 0）：**
  - `114320000`：变异体 `2109`（跳过 `891`），接受 `323`（干净 `238`），**健全性缺陷 `0（内存）/ 0（类型）`**
  - `114320001`：变异体 `2014`（跳过 `986`），接受 `287`（干净 `206`），**健全性缺陷 `0（内存）/ 0（类型）`**
  - `114320002`：变异体 `2040`（跳过 `960`），接受 `337`（干净 `247`），**健全性缺陷 `0（内存）/ 0（类型）`**
- **对抗探针实测：**
  - [`edge_probes.jn`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn)：`check` 0 诊断，`test_all` `pass`，`test_more` `pass`
  - [`run_sh_probe.ts`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts)：`108 cases, 0 mismatches`
  - `H10`（S1）`s1a`/`s1c`/`s1d`/`s1e` 与 `H13`（S3）`s3a` `drv` 在 `--unchecked` 下立即被严格 `jrt` 捕为 `illtyped`（`int == boolean` / `int == str` / `number > int`）；`s2a`/`s2b`/`s3e`/`s3f`/`s3g` 停在 `return` 边界 `coerce()`，归入 §2“B2b 输入”。

---

### 0.6 改什么 / 不改什么（含 SOP §4.3 门槛判定）

#### 改什么（全部为“根本”修法，零 `TEMP` 补丁）

1. **`compiler/runtime/jrt.ts`（核心收紧）**：
   - `eq()`：删除 `Number(...) === Number(...)` 跨族强转与末尾 `return a === b` 兜底；`HandleV`/`ArenaPtrV` 校验对侧只能同族或 `null`；按值族严格分派，跨族与 `Rec`/`EnumV` 不同名类型（`a.t !== b.t`）一律抛 `TypeConfusion`（含双侧值族与 `@site`）。
   - `binop()`：删除 `IntV` 与 `number` 混算/混比强转；先显式拦截 `IntV` × `number` 抛 `TypeConfusion`，浮点分支严格收紧为 `typeof a === "number" && typeof b === "number"`。
   - 其余语言层面跨族点（§0.3 A #6–#8）：收紧浮点 `min`/`max`/`clamp`/`total_cmp`、整数 `bVal`/`clamp`、`from_bits`、`cast(-> f32/f64)` 与 `builtin()` 的 `arena_ptr.eq` 入口。
2. **SOP §4.3 连带修复项（全部满足 4 项门槛：同触点、规范明文、小改动 ≤30 行、边界可控）**：
   - **(a) `compiler/src/backend/js/gen.ts` `gpPlain` / `literal()`（约 8 行）**：整数字面量在 `e.ty` 静态定型为 `f32`/`f64` 时直接按浮点发射（依据 `core/01 §1.1` 第 4 条），根治 `E0312-P10`/`P11` 整浮字面量发射错族；
   - **(c-1) `compiler/runtime/jrt.ts` `binopForType()` / `unopForType()` / 浮点 `total_cmp`（约 18 行）**：仅在 `typeName === "f32" | "f64"` 时把无位宽整数字面量（`w === null`）定型为目标浮点，保障 `<T: Numeric>` / `<T: Float>` 合法程序（依据 `core/01 §1.4` 第 3 条）同时绝不放过已定宽 `IntV`；
   - **(c-2) `compiler/runtime/jrt.ts` `defaultOfType("tup")`（1 行）**：返回 `this.arr(items)`（`t: "[]"`）取代 `t: "()"`，与 `TupleExpr`/`valCmp`/`valHash`/`eq` 对齐（依据 `next/01 §1.2` 元组 `Default`/`Eq`）。
3. **`compiler/tools/soundness_matrix.ts`（E28 新增 `SH/` 段）**：
   - 新增 `shellTypeCells()` 并入 `--matrix=type` 与 `--show=` 列表，覆盖 §0.7 所列 4 壳 × 4 位置 × 4 来源（共 80 格，含正反例细分与全部接受格的 `expectRet` 精确断言）。
4. **`compiler/tests/runtime/jrt_tests.ts` 与 `compiler/tests/runtime/exec_tests.ts`**：
   - `jrt_tests.ts`：新增跨族 `eq()` / `binop()` / `handleEq` / `arenaPtrEq` / 浮点与整数内建 / `cast` / `defaultOfType("tup")` 必报与不报单测；
   - `exec_tests.ts`：新增 `edge_probes.jn`（`<T: Numeric>` / `<T: Float>` / 负整数字面量进浮点）与 `tup_default_eq.jn` 端到端测试，以及 `--unchecked` 下 S1/S3 跨族比较/运算必报 `illtyped` 测试。
5. **批次 fuzz 登记表**：实施阶段从本批次 `docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json` 号段 `[114320000, 114321000)` 顺序取 3 个未用种子 `114320000`、`114320001`、`114320002`（已与全局 `docs/tests/fuzz_seeds.json` 去重确认无碰撞）各跑 `fuzz --n 3000`，新建该批次表并写入 `allocations`（`phase: "IMPLEMENTING"`），**绝不修改全局 `docs/tests/fuzz_seeds.json`**。

#### 不改什么

- **不做槽位写入 / 函数返回边界动态族标签**（`decl()` / `assign()` / `lwrite()` / `coerce()` 浮点进 `IntTy` 与已定宽 `IntV` 进浮点 / `checkScalarWrite()` / `ret()`）——属 **B2b** 范围，写入 §2“B2b 输入”。
- **不改检查器（`verify/`）、规范、诊断码、文法与生成物**。
- **不在 B2a 开启跨符号整数（`i64` vs `u64`）运行期拦截**：发现的基线 `for i in 0..n`（`n: u8`）丢失位宽问题已领号登记为 [`D307`](../../ledger/compiler.md#d307)；`<T: Numeric>`/`<T: Float>` 体内整数字面量 `e.ty` 落成 `i64` 问题已领号登记为 [`D308`](../../ledger/compiler.md#d308)。
- **不修改 `soundness_matrix.known.json`**（E28 `SH/` 全部 0 异常，绝不把漏报写入 `known.json`）。

---

### 0.7 E28 `SH/` 段控制流壳格子清单（并入 `--matrix=type`）

四维正交：`{if, match, catch, ??}` × `{exp(有期望), noexp(无期望值位), top_disc(顶层语句丢弃位), nest_disc(嵌套丢弃位)}` × `{lit(字面量), typed(已定型), mix_cont(混合容器), cross_fam(异族)}`。

> **形式说明（无整格跳过）：** `catch` 左操作数按规范必为 `T ! E`（可失败调用），`??` 左操作数按规范必为 `T?`（或 `null`），故在 `lit` / `mix_cont` 维以“左为 `T ! E` / `T?`、右恢复/回退臂为字面量或字面量容器”表达（所有 4 × 4 × 4 = 64 个基础组合均可合法表达，无不可表达跳过格；另对 `exp`/`noexp` 的 `lit`/`mix_cont`/`cross_fam` 细拆正反对照格，共 **80 格**，已在 [`run_sh_probe.ts`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts) 100% 实测通过）。

| 壳 | 位置 | `lit`（正例 `expectRet` / 反例码） | `typed`（正例 `expectRet`） | `mix_cont`（正例 `expectRet` / 反例码） | `cross_fam`（预期与码/值） |
| :-: | :-: | :--- | :--- | :--- | :--- |
| `if` | `exp` | 正 `7`；反 `u8` 装 `300` → `E0313` | 正 `9` | 正 `(i64,i64)` 混 `(3,4)` → `3`；反 `(2.5,4)` → `E0313` | 拒 `E0345`（`1` vs `true`） |
| `if` | `noexp` | 正 `8`（`+1`） | 正 `10`（`+1`） | 正 `.p0` → `3`；反 `(2.5,4)` → `E0313`；反 `(300,4)` 进 `(u8,u8)` → `E0313` | 拒 `E0345`（`== true`） |
| `if` | `top_disc` | 正 `11` | 正 `12` | 正 `13` | **接受** `14`（`D306` 丢弃位允许异族） |
| `if` | `nest_disc` | 正 `21` | 正 `22` | 正 `23` | **接受** `24`（`D306` 嵌套丢弃位允许异族） |
| `match` | `exp` | 正 `8`；反 `300` → `E0313` | 正 `3` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `match` | `noexp` | 正 `9` | 正 `4` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `match` | `top_disc` | 正 `31` | 正 `32` | 正 `33` | **接受** `34` |
| `match` | `nest_disc` | 正 `41` | 正 `42` | 正 `43` | **接受** `44` |
| `catch` | `exp` | 正 `7`；反 `(300,1)` → `E0313` | 正 `9` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `catch` | `noexp` | 正 `8` | 正 `10` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `catch` | `top_disc` | 正 `51` | 正 `52` | 正 `53` | **接受** `54` |
| `catch` | `nest_disc` | 正 `61` | 正 `62` | 正 `63` | **接受** `64` |
| `??` | `exp` | 正 `7`；反 `300` → `E0313` | 正 `9` | 正 `5`；反 `(2.5,6)` → `E0313` | 拒 `E0345` |
| `??` | `noexp` | 正 `8` | 正 `10` | 正 `5`；反 `(2.5,6)` → `E0313`；反 `(300,6)` → `E0313` | 拒 `E0345`（`==10` / `+1` / `(1,2).p1` 3 格） |
| `??` | `top_disc` | 正 `71` | 正 `72` | 正 `73` | **接受** `74` |
| `??` | `nest_disc` | 正 `81` | 正 `82` | 正 `83` | **接受** `84` |

> 注：所有接受格均经 `checkerVerdict` 零诊断前置校验（SOP §5 G2 ③），并启用 `expectRet` 精确断言返回值、`forbid` 锁禁止诊断码；所有拒绝格均锁定 `E0313` / `E0345`。

---

### 0.8 必做失败关闭（FC）清单（按 AST / 运行时消费点系统清点）

| 编号 | 消费点 / 入口 | 失败关闭断言与预期异常 |
| :-: | :--- | :--- |
| **FC-1** | `jrt.ts` `eq()` 整数分支 | 一侧 `IntV`、另一侧非 `IntV` 且非 `null`/`undefined`（含 `number`/`boolean`/`CharV`/`StrV`/`View`/`Rec`/`EnumV`/`HandleV`/`ArenaPtrV`）→ 必抛 `TypeConfusion`（含双侧族名与 `@site`），不经 `Number()` 强转 |
| **FC-2** | `jrt.ts` `eq()` 原始值与末尾兜底 | `number` 仅与 `number`、`boolean` 仅与 `boolean`、`bigint` 仅与 `bigint`、`CharV` 仅与 `CharV`、`isText` 仅与 `isText`、切片 `View` 仅与切片 `View` 比较；其余全部抛 `TypeConfusion`，禁止 `return a === b` 静默返回 `false` |
| **FC-3** | `jrt.ts` `eq()` 的 `HandleV` / `ArenaPtrV` 与 `builtin()` `arena_ptr.eq` | 一侧为 `HandleV`（或 `ArenaPtrV`）时，另一侧只能是同族或 `null`；遇到其他任何值族（含 `IntV`/`boolean`/`number`/`undefined`）必抛 `TypeConfusion`，不得经 `norm()` 静默归一为 `null` |
| **FC-4** | `jrt.ts` `eq()` 的 `Rec` / `EnumV` 比较 | `a.t !== b.t` 时必抛 `TypeConfusion`（同时 `defaultOfType("tup")` 统一使用 `t: "[]"` 防止合法元组误伤） |
| **FC-5** | `jrt.ts` `binop()` 数值运算与大小比较 | `(isInt(a) && typeof b === "number") || (typeof a === "number" && isInt(b))` 对所有算符（`+ - * / % < <= > >=` 及位/移位）一律抛 `TypeConfusion`；浮点分支严格为 `typeof a === "number" && typeof b === "number"` |
| **FC-6** | `jrt.ts` `binopForType()` / `unopForType()` 浮点分支 | `typeName === "f32" | "f64"` 仅对无位宽整数字面量（`isInt(v) && v.w === null`）按目标浮点定型；**已定宽 `IntV`（`v.w !== null`）与其他跨族值严禁转换**，必透传至 `eq()`/`binop()` 抛 `TypeConfusion` |
| **FC-7** | `jrt.ts` `builtin()` 浮点方法（`min`/`max`/`clamp`/`total_cmp`） | 禁止 `Number(this.val(...))` 隐式强转；非 `number` 实参（`total_cmp` 除 `w === null` 整数字面量外）必抛 `TypeConfusion` |
| **FC-8** | `jrt.ts` `builtin()` 整数方法（`bVal`/`clamp`）与 `callStatic` `from_bits` | 禁止 `isInt(x) ? x.v : 0n` 静默兜底；非 `IntV` 必抛 `TypeConfusion` |
| **FC-9** | `jrt.ts` `cast(-> f32/f64)` | 禁止非数值静默产出 `NaN`；非 `IntV` 且非 `number` 必抛 `TypeConfusion` |
| **FC-10** | `gen.ts` `gpPlain` `LiteralExpr`（`litKind === "int"`） | 仅读取前端 `e.ty`（不建第二套推导）；`scalarOf(e.ty)` 为 `f32`/`f64` 时直接发射对应 JS 浮点，其余保持 `rt.lit(raw)` |

---

### 0.9 探针与撤回变异计划（实施阶段 G4 必跑）

1. **撤回变异 1（`eq()` 收紧）**：导出副本上恢复 `jrt.ts` `eq()` 的 `Number(...) === Number(...)` 强转 → `jrt_tests.ts` 跨族 `Int` vs `bool`/`number` 断言与 `exec_tests.ts` S1 `--unchecked` 测试必转红。
2. **撤回变异 2（`binop()` 收紧）**：导出副本上恢复 `jrt.ts` `binop()` 的 `(typeof a === "number" || isInt(a))` 混算分支 → `jrt_tests.ts` `Int` × `number` 算术/比较断言与 `exec_tests.ts` S3 `--unchecked` 测试必转红。
3. **撤回变异 3（`gen.ts` `LiteralExpr` 浮点发射）**：导出副本上撤回 `gen.ts` `literal()` 的 `f32`/`f64` 发射 → `E23` `ref_exec` 的 `E0312-P10.jn` / `E0312-P11.jn` 立即转红。

---

## 待裁定项

无。

> 核查确认：① `char` 与整数比较在现行规范 [`core/01 §1`](../../design/specs/core/01_types.md)（转换铁律）、`§1.4`（公共无损拓宽类型）与 [`next/01 §1.2`](../../design/specs/next/01_traits_and_generics.md)（`char` 独立实现 `Eq`/`Ord`，仅接受 `Self`）中已有明确条文禁止跨族比较，无规范歧义；② 原型实测全仓 0 条 (b) 类检查器缺陷；③ (a)/(c) 类修正量小（`gen.ts` ~8 行、`jrt.ts` 辅助 ~19 行），全部满足 SOP §4.3 四项门槛，无需拆单。

---

## 影响面预测

本单不改检查器，预期静态诊断零变化。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## B2b 输入

第 0 步扫描与 `--unchecked` 实测（`H11`/`H13`）确认，以下**槽位写入与函数返回边界**层面的越族情形无法由 `eq()`/`binop()` 捕获，供后续起草 **B2b** 交接单与第 0 步设计卡直接引用：

1. **`jrt.ts` `coerce(v, ty, site)`（L2953–2973）的两处盲区**：
   - **浮点写入整数槽不报错**（复现：`H13` `s3e`/`s3f`/`s3g`）：`isIntTy(ty)` 时收到 JS `number`（如 `2.5`），`coerce` 直接 `return v`，导致 `i64` 返回值/变量槽装入浮点 `2.5` 未报 `TypeConfusion`；
   - **已定宽整数静默转浮点**（复现：`H11` `s2a`/`s2b`）：`L2962` `if ((ty === "f32" || ty === "f64") && isInt(v))` 未区分 `v.w === null`（无位宽字面量）与 `v.w !== null`（已定宽 `i64` 变量），将已定宽 `i64` 静默宽化为 `f64`；
   - **此外 `NON_SCALAR_KINDS`（L5423）漏列 `"char"` / `"handle"` / `"guard"` / `"hfn"` / `"res"`**，且 `ty === "char"` 分支缺失，`char` 与整数/浮点/布尔互进 `coerce()` 均未拦截。
2. **`jrt.ts` `checkScalarWrite(old, v, what, site)`（L1612–1619）**：
   - 将 `IntV` 与 `number` 合并为同一布尔标志 `oldNum`，导致向已有 `i64` 字段写入 `2.5`、或向已有 `f64` 字段写入已定宽 `IntV` 均不报 `TypeConfusion`；且仅覆盖字段路径写入（`lwrite` `path.length > 0`），不覆盖 `assign()` / 顶层槽 `lwrite`（`path.length === 0`）与 `decl()`。
3. **`jrt.ts` `decl()`（L1424）/ `assign()`（L1541）/ `ret()`（L2826）与 `gen.ts` 发射点**：
   - `decl(name, value, owned, site)` 无类型族参数；`gen.ts` 仅在部分标量边界调用 `this.coerce()`（`gen.ts:922–963`、`1551`、`1628`、`2515`、`4464`、`4471`），对非标量复合类型（元组分量、结构体字段、数组元素、枚举载荷）以及泛型擦除/单态化边界不发射槽位族标签。
   - B2b 设计需同步评估：① `decl`/`assign`/`lwrite`/`ret` 携带轻量动态族标签（如 `int`/`float`/`bool`/`char`/`str`/`rec:<T>`/`enum:<T>`/`arr`/`view`/`box`/`handle`/`arena`/`guard`/`fn`/`nullable:<F>`）；② 泛型未具化形参 `T` 经 `__td` 字典取标签的策略；③ 与已登记台账 [`D307`](../../ledger/compiler.md#d307)（`for i in 0..n` 循环计数器丢失 `u8` 位宽）和 [`D308`](../../ledger/compiler.md#d308)（类型集泛型体内整数字面量 `e.ty = i64`）的协同处理。

---

## 做了什么

- **第 0 步（2026-11-28）**：完成 `compiler/runtime/`（`jrt.ts`、`arena_rt.ts`）与 `gen.ts` 全量跨族触点检索；在导出副本 `/tmp/jenny_b2a_proto` 上完成严格 `jrt` 原型实测（含全量 41 项 `regress.ts`、`ref_exec` 2629 单元、`benchmarks/seed_10` 10 项、`library/std/` 7 模块、批次号段 3 种子 `114320000`–`114320002` × `fuzz --n 3000`、以及 108 格 `SH/` 与对抗探针）；领号登记范围外既有 Minor 台账 `D307`、`D308`；沉淀第 0 步探针集 [`docs/tests/2026-11-28_jrt_strict_eq_binop_step0/`](../../tests/2026-11-28_jrt_strict_eq_binop_step0/README.md) 与本设计卡。

## 提交

- 第 0 步设计卡与探针提交：见 `git log --grep='^Task: T-20261127-jrt-strict-eq-binop'`。

## 验证

- 第 0 步原型导出副本实测（详见 §0.5）：`regress.ts` 41/41 通过；`ref_exec` 健全性缺陷 0/0；批次种子 `114320000`、`114320001`、`114320002` × `fuzz --n 3000` 均 0/0；`run_sh_probe.ts` 108/108 通过；`docs_audit.ts` 0 失效链接。
- 实施阶段提交态自检数字：待 `IMPLEMENTING` 阶段实测回填。

## 没做 / 交接

- 本阶段仅为第 0 步，未改任何编译器/运行时源码；待第 0 步核对通过后进入 `IMPLEMENTING` 阶段按 §0.6 实施并完成门禁与撤回变异。

## 需留意事项（告知）

- **新登记 2 条基线既有 Minor 台账**：[`D307`](../../ledger/compiler.md#d307)（`gen.ts` `forStmt` 区间循环 `for i in 0..n` 丢失 `u8` 端点位宽，第 2 轮起变为 `i64`）与 [`D308`](../../ledger/compiler.md#d308)（`decl_check` 在 `<T: Numeric>` / `<T: Float>` 体内给整数字面量写 `e.ty = i64` 而非 `T`）；两者均不属 B2a 跨族缺陷范围，已归入 B2b / 清债输入。
- **按 SOP §4.3 纳入 3 项小改动连带修复**：① `gen.ts` `LiteralExpr(int)` 按 `e.ty = f32/f64` 发射浮点（约 8 行，解 `E0312-P10`/`P11`）；② `jrt.ts` `binopForType`/`unopForType`/浮点 `total_cmp` 对浮点分支放行无位宽整数字面量 `w === null`（约 18 行，解 `<T: Numeric>`/`<T: Float>`）；③ `jrt.ts` `defaultOfType("tup")` 返回 `t: "[]"` 对齐 `TupleExpr`（1 行，修 `def<(i64,i64)>() == (0,0)` 基线返 `false`）。
- **`library/std/` 运行覆盖面说明**：`library/std/mem/mod.jn` 在 `jenny run` 下因基线泛型实例化注解缺失为 `unrunnable`（非 `illtyped`）；`library/std/process/mod.jn --all` 的外部阻塞函数基线 `timeout`；其余 6 模块蓝图测试与 `seed_10` 19 条蓝图测试在严格 `jrt` 下全通过。
- **B2b 衔接输入已单列 §“B2b 输入”**：明确 `coerce()` 浮点进整数槽、已定宽整数静默转浮点、`checkScalarWrite()` 混同 `Int`/`number` 及 `decl`/`assign`/`ret` 缺动态族标签等具体触点。
- **批次 fuzz 种子规划**：将在 `IMPLEMENTING` 阶段新建 `docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json` 并登记 `114320000`、`114320001`、`114320002`（号段 `[114320000, 114321000)`，已与全局表去重）。

## 流程摩擦

无。
