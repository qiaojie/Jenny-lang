# T-20261127-jrt-strict-eq-binop：`jrt` 比较 / 算术跨族哨兵收紧 + E28 控制流壳矩阵 + 严格 `jrt` 全仓扫雷（B2a）

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261127-jrt-strict-eq-binop.md) · [Wave 1 尾部加固方案 §2 B2a](../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) · [批次计划](../../orchestrator/batches/B-20261127-jrt-strict/plan.md)
- **分支和起点：** `orch/T-20261127-jrt-strict-eq-binop`，基准 `HEAD` `2f71b4fc`（`origin/develop` `5d2a8a06`）

---

## 0. 第 0 步结构设计卡

### 0.1 现行规范依据（逐条引证，不改规范）

1. **[`core/01 §1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（标量类型与转换铁律）**：
   - “同符号无损拓宽自动完成（`u8→u16→…`、`i8→…→i64`、`f32→f64`）；”
   - “窄化、浮点转整、跨符号转换**必须显式** `.as<T>()`（或带检查的 `.try_as<T>()?`）；两者的结果规则见 §1.3；”
   - “布尔/字符：`bool` 1B；`char` 4B（Unicode 标量值）”（与整数、浮点互为独立标量族，无隐式互转）。
2. **[`core/01 §1.1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（字面量定型，G-41 后）**：
   - 第 1 条约束来源 ⑦：“`match` 模式取被匹配值的类型”；
   - 第 2 条：“对于比较运算（`==`, `!=`, `<`, `<=`, `>`, `>=`），外层期望类型为 `bool`，不向操作数传播数值类型——操作数类型先由另一侧已定型操作数（或对侧对应分量 / 元素）提供（对侧定向优先于自然型，越界只报 `E0313`）；两侧均无约束时按下方‘自然型兜底’款定型”；
   - 第 4 条：“浮点字面量只能定型为浮点类型，出现在整数上下文报 `E0313`；整数字面量可定型为浮点类型，前提是其值能被目标类型**精确表示**（`val x: f64 = 3`），否则报 `E0313`”。
3. **[`core/01 §1.3`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（算术与转换故障语义）**：
   - 整数运算按补码定宽检查溢出（`INTEGER_OVERFLOW`）与除零（`DIVIDE_BY_ZERO`）；浮点按 IEEE 754 不产生故障；显式转换走 `.as<T>()` / `.try_as<T>()`。
4. **[`core/01 §1.4`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（类型兼容）**：
   - 第 1 条：“算术、位与比较运算的两侧须有公共无损拓宽类型（移位量除外，定义了 `@operator` 的类型按其签名）”。
   - 第 3 条：“`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）；字符串字面量兼容 `literal`/`str`/`String`……字面量不进引用类型位；类型集约束形参 `T` 上的字面量对每个候选逐个按本条判，全部成立才接受”。
   - 第 5 条：“`jrt`（JavaScript 参考执行）是参考执行的裁判，不是检查器漏报的运行期兜底：检查器接受的程序 `jrt` 可证其运行时形态”。
5. **模式字面量与向下转型规则来源（响应第 0 步核对补充 #1，非 `next/00 §5.1` 原文摘录）**：
   - 依据 [`core/01 §1.1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 约束来源 ⑦（“`match` 模式取被匹配值的类型”）与第 4 条（浮点进整数位 / 越界 / 不能精确表示 → `E0313`）；
   - 依据 [`core/01 §1.4`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 第 3 条（`bool` / 整数 / 浮点 / `char` / 字符串字面量兼容规则与类型集逐候选判定）；
   - 依据 [`next/01 §2.3`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 向下转型三条校验 ②③（`dyn` 上向下转型只有 `Concrete(v)` 一种写法，不接受记录形态或限定变体）；
   - 依据用户决策 **Q1 = A**（决策单 [`T-20261127-jrt-strict-eq-binop_Q1.md`](../../orchestrator/batches/B-20261127-jrt-strict/decisions/T-20261127-jrt-strict-eq-binop_Q1.md)）。
   - （注：下表 3 中“`T ! E` 不能用裸字面量模式匹配”与“`dyn` / `[]u8` 拒绝字面量模式”是由上述条款与 `jrt` `matchAt` 语义推导出的结论，不是 `next/00 §5.1` 原文。）
6. **[`next/01 §1.2`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（`Eq`/`Ord`/`Hash`/`Default` 矩阵与指针 `==` 总则）**：
   - 10 个整数标量、`bool`、`char` 各自独立满足 `Eq`/`Ord`（`pub fn eq(self, other: Self) -> bool`、`pub fn cmp(self, other: Self) -> Ordering`），`char` 仅与 `char` 按 Unicode 码点比较，不与整数跨族比较；
   - 浮点数 `f32`/`f64` 支持表达式层 IEEE 754 `==`/`!=`/`<`/`<=`/`>`/`>=` 与 `.total_cmp(self, other: Self) -> Ordering`；
   - `T?` 允许与 `null` 比较；弱柄 `handle T`、`arena` 族按 C15 规范化仅与同族或 `null` 判等，与值类型混写 `==`/`!=` 报 `E0345`；
   - 匿名元组 `(T0, T1, ...)` 递归满足 `Default`/`Eq`/`Ord`/`Hash`。

---

### 0.2 触点扫描与流水线核对（零新增平行状态表）

按 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段逐阶段核对（已反映用户决策 **Q1 选 A** 与第 0 步核对补充）：

| 流水线阶段 | 本单是否修改 | 下游消费与平行状态核对 |
| :--- | :---: | :--- |
| 1. 前端解析与门禁（`frontend/`） | 不改 | 零改动 |
| 2. Core AST 定义（`core/ast.ts`） | **修改（1 行）** | `PatternLiteral` 增加 `readonly ty?: TypeExpr;`；`"ty"` 已在 `NON_CHILD_KEYS`（`ast.ts:88`），不改变 AST 遍历与比较键 |
| 3. 类型检查（`verify/decl_check/patterns.ts`） | **修改（Q1 选 A / `D309`）** | `checkPatternShape` `PatternLiteral` 分支复用既有 `literalCompatCo` + `litRangeCheck` + `literalTyOf`，经 `effect()` 回写 `p.ty`；`dynDowncast` 下传 `dcast.concrete`；`ErrorUnion` 补字面量校验；不新增模块级状态（E37 零变化）、不新增旁注表或第二套推导，E36 `ty_audit --gate` 0 写入冲突 |
| 4. 参考后端与运行时（`backend/js/gen.ts`、`runtime/jrt.ts`） | **修改** | `gen.ts` `LiteralExpr` 读 `e.ty`、`pat()` `PatternLiteral` 读 `p.ty`（不建影子推导，且 `scalarOf` 经 `resolveType` 展开别名）；`jrt.ts` 收紧运行期 `eq()`/`binop()`/`valCmp()`/内建/`cast` 跨族判定、修正 `defaultOfType("tup")` 标签并补 `matchAt` `dyn` 标量向下转型与内层模式递归匹配 |
| 5. 规范语料、测试与门禁（`tests/spec_corpus/`、`tools/soundness_matrix.ts`、`tests/runtime/jrt_tests.ts`、`tests/runtime/exec_tests.ts`） | **修改** | 新增 `D309` 正反语料 18 份（`E0345-N397`～`N406`、`E0345-P103`～`P104`、`E0313-N26`～`N30`、`E0313-P6`）；E28 新增 80 格 `SH/` 控制流壳矩阵并入 `--matrix=type`；`jrt_tests.ts` / `exec_tests.ts` 补齐跨族哨兵、`valCmp`、`FC-11` 7 格、`Ev.V(1)` 构造、`<T: Numeric>` 与 `Tuple.default()` 回归断言 |

**检索口径（供验收线同口径复核）：**
- 检索目录：`compiler/runtime/`（含 `jrt.ts`、`arena_rt.ts` 共 2 个文件）与 `compiler/src/verify/decl_check/patterns.ts`、`compiler/src/backend/js/gen.ts`
- 检索命令 1（跨族数值/类型谓词与强转）：
  `grep -nE 'isInt\(|Number\(|BigInt\(|typeof [a-zA-Z0-9_.]+ === "(number|boolean|string|bigint)"|isChar\(|isStr\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
- 检索命令 2（值比较与 Math/String 隐式转换）：
  `grep -nE '==|!=|Math\.|parseFloat|parseInt|String\(' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
- 检索命令 3（`gen.ts` 发射点与 `PatternLiteral` 路径）：
  `grep -nE 'rt\.(eq|binop|binopForType|unop|unopForType|coerce|int|lit|char|cast|decl|assign|store|lwrite|ret|retOk|retBinding)\(|PatternLiteral|matchAt' compiler/src/backend/js/gen.ts compiler/runtime/jrt.ts compiler/src/verify/decl_check/patterns.ts`

---

### 0.3 运行时跨族强转点与模式字面量路径完整清单

#### A. 本单收紧 / 修复点（共 10 处，全部为“根本”修法，零 `TEMP`）

| # | 文件:行号（基线） | 函数 | 现状问题 | 本单收紧 / 修复方案 | 修法性质 |
| :-: | :--- | :--- | :--- | :--- | :-: |
| 1 | `jrt.ts:3202` | `Runtime.eq` | `if (isInt(a) || isInt(b)) return Number(...) === Number(...)` 把 `IntV` 与 `boolean`/`number`/`StrV`/`CharV`/`Rec`/`EnumV` 静默强转比较 | 删除强转，直接抛 `TypeConfusion`（文案标明双侧值族与 `site`） | 根本 |
| 2 | `jrt.ts:3203,3218,3242` | `Runtime.eq` | `typeof !== "object"` 与末尾 `return a === b` 对跨族静默返回 `false`；`L3218` 对 `a.t !== b.t` 静默返回 `false` | 按同族显式分派；`a.t !== b.t` 及一切跨族落入末尾抛 `TypeConfusion` | 根本 |
| 3 | `jrt.ts:3197,1383` | `Runtime.eq` / `handleEq` | `handleEq` 内 `norm(x)` 把任意非 `HandleV` 静默归一成 `null` | `eq()` 进入 `handleEq` 前校验另一侧只能是 `HandleV` 或 `null`，否则抛 `TypeConfusion` | 根本 |
| 4 | `jrt.ts:3199,4437` + `arena_rt.ts:680` | `Runtime.eq` / `builtin("eq")` / `arenaPtrEq` | `arenaPtrEq` 内 `norm(x)` 把任意非 `ArenaPtrV` 静默归一成 `null` | `eq()` 与 `builtin()` `arena_ptr.eq` 均校验另一侧只能是 `ArenaPtrV` 或 `null`，否则抛 `TypeConfusion` | 根本 |
| 5 | `jrt.ts:3070–3093` | `Runtime.binop` | `(typeof a === "number" || isInt(a)) && (typeof b === "number" || isInt(b))` 把 `IntV` 与 `number` 静默转浮点混算/混比 | 先显式拦截 `IntV` × `number` 抛 `TypeConfusion`；浮点分支严格收紧为 `typeof a === "number" && typeof b === "number"` | 根本 |
| 6 | `jrt.ts:4748–4761,4783–4793` | `Runtime.builtin`（浮点 `min`/`max`/`clamp`/`total_cmp`） | 直接 `Number(this.val(a0, site))` 把 `boolean`/`null`/`IntV` 强转 | 仅接受 `typeof === "number"`（`total_cmp` 额外放行无位宽 `isInt(v) && v.w === null`）；其余抛 `TypeConfusion` | 根本 |
| 7 | `jrt.ts:4800–4819,4028` | `Runtime.builtin`（整数 `bVal`/`clamp`）& `callStatic`（`from_bits`） | 非 `IntV` 实参静默兜底为 `0n` | `!isInt(x)` 时抛 `TypeConfusion` | 根本 |
| 8 | `jrt.ts:5281–5285` | `Runtime.cast`（`-> f32/f64`） | 非 `IntV` 且非 `number` 静默变 `NaN` | 仅允许 `isInt(v) || typeof v === "number"`，其余抛 `TypeConfusion` | 根本 |
| 9 | `jrt.ts:3281–3309` | `Runtime.valCmp` | `Rec`/`EnumV` 分支未校验 `a.t === b.t`；`Ordering` 分支只查 `a.t` 不查 `b.t` | 与 `eq()` `FC-4` 统一口径：进入 `Rec`/`EnumV` 分支即判 `if (a.t !== b.t) throw new TypeConfusion(...)` | 根本 |
| 10 | `patterns.ts:179,265–267,319–323` → `gen.ts:2801–2803` → `jrt.ts:5138–5168` | `checkPatternShape` / `pat()` / `matchAt` | **台账 [`D309`](../../ledger/compiler.md#d309)（Q1 选 A + 核对补充 #2/#3/#4）**：`checkPatternShape` 对非空 `PatternLiteral` 零校验且不记 `p.ty`；`dynDowncast` 下传 `OPAQUE`；`gen.ts` `pat()` 未读 `p.ty`；`matchAt` `dyn` 仅支持 `rec` + `bind` | `checkPatternShape` 校验非空字面量模式族（`E0345`）与范围/精度（`E0313`）、`dynDowncast` 下传 `dcast.concrete`、`ErrorUnion` 补字面量检查并经 `effect()` 回写 `p.ty`；`gen.ts` `pat()` 读 `p.ty` 发射；`jrt.ts` `matchAt` 支持 `dyn` 标量向下转型与内层模式递归匹配 | 根本 |

> **联动同步点（非放宽口径）：** `jrt.ts` `binopForType` / `unopForType` 及 `litForType` 共用唯一辅助 `coerceFloatLitForType(typeName, v)`，仅对 `typeName === "f32" | "f64"` 下的**无位宽整数字面量**（`isInt(v) && v.w === null`）按目标浮点定型；**已定宽 `IntV`（`w !== null`）绝不转换**。

#### B. 合法的内部换算与非本单边界（全部核对，本单不动）

| 类别 | 文件:行号 | 函数 | 用途与不改原因 |
| :--- | :--- | :--- | :--- |
| 内部 JS 数组/切片/字符串下标与容量 | `jrt.ts` 索引/容量/位宽点、`arena_rt.ts:324,615,724,748–759,907` | `allocStack`、`subSlice`、`elemLoc`、`indexAt`、`reserveVec`、`arenaNew` 等 | 先经 `isInt` / `checkBuiltinSize` / `checkBuiltinIndex` 校验为整数再取 `Number(i.v)` |
| 显式 `.as<T>()` / `.try_as<T>()` 与字符串解析 | `jrt.ts:2713,4677,5252–5285` | `floatToInt`、`parse_float`、`cast` | 规范明文显式转换（`core/01 §1.3` 第 7、8 条） |
| `to_string()` 文本化 | `jrt.ts:4963–4967` | `builtin("to_string")` | `surface/03` 标量转字符串方法 |
| `undefined` 与 `null` 判等前置 | `jrt.ts:3200` | `Runtime.eq` | `T? == null` / `T? == T` 与蓝图断言 `gen.ts:1996` 失败分支 |
| 槽位/边界定型（B2b 范围） | `jrt.ts:1612–1619,2953–2973` | `checkScalarWrite`、`coerce` | 留给 **B2b**（详见 §“B2b 输入”，含 `coerce()` 复用 `coerceFloatLitForType` 建议） |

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
| **`HandleV`** | C15（`null` 仅；`undef` **TC**） | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | C15 `handleEq` | **TC** | **TC** | **TC** |
| **`ArenaPtrV`** | C15（`null` 仅；`undef` **TC**） | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | C15 `arenaPtrEq` | **TC** | **TC** |
| **`ResV`** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** | **TC** |

#### 表 2：`Runtime.binop(op, a, b, site)` 与 `Runtime.valCmp(a, b, site)`

| 入口 / 运算符组 | 放行条件 | 跨族 / 跨类型结果 |
| :--- | :--- | :--- |
| `binop` `+ - * / %` | 用户 `@operator`；或 `isInt(a) && isInt(b)`；或 `typeof a === "number" && typeof b === "number"`；或 `+` 且 `isText(a) && isText(b)` | 其余（含 `IntV` × `number`、`IntV` × `bool`、`number` × `bool`、`CharV` × `IntV`）全部抛 **TC** |
| `binop` `<< >> & \| ^` | 用户 `@operator`；或 `isInt(a) && isInt(b)`；或 `& \| ^` 且 `typeof a === "boolean" && typeof b === "boolean"` | 其余全部抛 **TC** |
| `binop` `< <= > >=` | 用户 `@operator` / `cmp`；或 `isInt(a) && isInt(b)`；或 `typeof a === "number" && typeof b === "number"`；或 `isChar(a) && isChar(b)`；或同族 `valCmp` | `IntV` × `number`、`CharV` × `IntV` 等跨族直接抛 **TC** |
| `valCmp` `Rec(t1)` / `EnumV(t1)` | 须先满足 `a.t === b.t`（含用户 `cmp`、元组 `t === "[]"` 与 `Ordering` 分支），与 `eq()` `FC-4` 共享同一规则 | `a.t !== b.t` 直接抛 **TC** |

#### 表 3：`PatternLiteral` 静态校验与后端发射（`D309` / Q1 选 A / `FC-11`）

| 被匹配位置静态类型 `ty` | `null` 模式 | 非空字面量模式（`int` / `float` / `bool` / `char` / `string`） | `p.ty` 回写与 `gen.ts` `pat()` 发射 |
| :--- | :--- | :--- | :--- |
| `i8`..`u64` / `isize` / `usize`（含类型别名如 `type Small = u8`） | 报 `E0345` | `int` 查范围（越界报 `E0313`）；`float` 报 `E0313`；其余族报 `E0345` | 别名展开后 `p.ty = target` → `rt.lit(raw)` |
| `f32` / `f64`（含类型别名如 `type Meters = f64`） | 报 `E0345` | `float` 接受；`int` 查浮点精确表示（不能精确表示报 `E0313`）；其余族报 `E0345` | 别名展开后 `p.ty = f32\|f64` → `int` 发射 `Math.fround(n)` / `String(n)` |
| `bool` / `char` / `str` / `String` / `literal` | 报 `E0345` | 仅同族接受，异族报 `E0345` | `p.ty = bool\|char\|literal` → 原值发射 |
| `T?`（`TypeNullable`） | 接受 | 剥一次 `TypeNullable` 取 `inner` 按上表判 | 与内层 `inner` 同规则 |
| 类型集形参 `<T: Float\|Numeric\|...>` | 报 `E0345` | 经 `literalCompatCo` + `litRangeCheck` 逐候选判（`E0345` / `E0313`） | `p.ty = T` → `int` 发射 `rt.litForType(__tdN.name, raw)` |
| `dyn` 向下转型内层 `Concrete(p)`（`next/01 §2.3`） | 按 `Concrete` 判 | `checkPatternShape` 下传 `dcast.concrete`（如 `f64(1)` 写 `p.ty = f64`，`f64(true)` 报 `E0345`） | 按 `Concrete` 同规则；`jrt.ts` `matchAt` 递归匹配内层模式 |
| `TypeResult` (`T ! E`) / `TypeDyn` / `TypeSlice` (`[]u8`)（**推导结论**，非 `next/00 §5.1` 原文） | 报 `E0345` | 由 `core/01 §1.1` ⑦、`§1.4` 第 3 条、`next/01 §2.3` 与决策 `Q1=A` 推导：不放行表达式层的 `ResultLift`、`ToDyn`、`"s" -> []u8`，一律报 `E0345` | 拒绝不发射 |
| 刚性形参 `<T>` / `TypeArray` / `TypeTuple` / `TypeFn` / `TypeRef` / 具名 `struct`/`enum` | 仅 `TypeRef` 走既有 `needNullable` | `arena` 已由前置 L225 报 `E0216`；其余一律报 `E0345` | 拒绝不发射 |
| `<opaque>` / `<ext_opaque>` / `never` | 跳过 | 跳过不误报 | 不回写 |

---

### 0.5 第 0 步导出副本全仓扫雷归类摘要

第 0 步阶段 1（仅收紧 `jrt.ts`）与阶段 2（合入 `gen.ts` + `D309` 原型）全仓扫雷归类：
- **(a) `gen.ts` 发射缺陷**：`E0312-P10`/`P11` 与 7 条 fuzz 变异体、`Ev.V(1)` 构造、`pat()` `PatternLiteral` 漏读 `ty` → 全部本单根治；
- **(b) 检查器健全性缺陷**：[`D309`](../../ledger/compiler.md#d309)（`checkPatternShape` 对非空 `PatternLiteral` 零校验且不记 `p.ty`）→ 按用户决策 **Q1 选 A** 本单根治；
- **(c) 运行时内部**：`binopForType`/`unopForType`/浮点 `total_cmp` 漏无位宽字面量定型、`defaultOfType("tup")` 标签 `t: "()"` 与 `t: "[]"` 不一致、`matchAt` `dyn` 向下转型漏标量与非 `bind` 内层模式 → 全部本单根治；另登记范围外基线 Minor [`D307`](../../ledger/compiler.md#d307)（`for i in 0..n` `u8` 丢失位宽）与 [`D308`](../../ledger/compiler.md#d308)（类型集体内字面量 `e.ty = i64`）；
- **(d) 测试 / 工具自身假设**：0 条。

---

### 0.6 E28 `SH/` 段控制流壳格子清单与数量对账

- **并入 E28 `--matrix=type` 的 `SH/` 正式矩阵：严格 80 格**（`compiler/tools/soundness_matrix.ts` `shellTypeCells()`）：
  - `SH/if/*`：**20 格**（`exp` 6 + `noexp` 6 + `top_disc` 4 + `nest_disc` 4）
  - `SH/match/*`：**19 格**（`exp` 6 + `noexp` 5 + `top_disc` 4 + `nest_disc` 4）
  - `SH/catch/*`：**19 格**（`exp` 6 + `noexp` 5 + `top_disc` 4 + `nest_disc` 4）
  - `SH/coal/*`（`??`）：**22 格**（`exp` 6 + `noexp` 8 + `top_disc` 4 + `nest_disc` 4）
  - 小计：`20 + 19 + 19 + 22 = 80` 格（覆盖全部 4×4×4 = 64 基础正交组合，零跳过 + 16 格正反细分；接受格全部断言 `expectRet` 并锁 `forbid: ["E0313", "E0345", "E0348"]`，拒绝格锁 `E0313` / `E0345`）。
- **第 0 步额外 `ADV/` 对抗探针：28 格**（[`run_sh_probe.ts`](../../design/archive/v0.2-acceptance-probes/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts) Part B，不计入 E28 `SH/` 80 格；`run_sh_probe.ts` 合计 108 格 0 不符）。

---

### 0.7 必做失败关闭（FC）清单与 `checkPatternShape` 剩余 `OPAQUE` 逐处审计

| 编号 | 消费点 / 入口 | 失败关闭断言与预期异常 |
| :-: | :--- | :--- |
| **FC-1** | `jrt.ts` `eq()` 整数分支 | 一侧 `IntV`、另一侧非 `IntV` 且非 `null`/`undefined` → 必抛 `TypeConfusion`（含双侧族名与 `@site`） |
| **FC-2** | `jrt.ts` `eq()` 原始值与末尾兜底 | `number`/`boolean`/`bigint`/`CharV`/`isText`/`View` 仅同族比较；其余全部抛 `TypeConfusion`，禁止 `return a === b` |
| **FC-3** | `jrt.ts` `eq()` 的 `HandleV` / `ArenaPtrV` 与 `builtin()` `arena_ptr.eq` | 另一侧只能是同族或 `null`；其余必抛 `TypeConfusion` |
| **FC-4** | `jrt.ts` `eq()` 与 `valCmp()` 的 `Rec` / `EnumV` 比较 | 两者统一口径：`a.t !== b.t` 时必抛 `TypeConfusion`（同时 `defaultOfType("tup")` 统一使用 `t: "[]"`） |
| **FC-5** | `jrt.ts` `binop()` 数值运算与大小比较 | `IntV` × `number` 对全部算符抛 `TypeConfusion`；浮点分支严格为 `typeof a === "number" && typeof b === "number"` |
| **FC-6** | `jrt.ts` `coerceFloatLitForType` / `litForType` / `binopForType` / `unopForType` | 仅对 `w === null` 无位宽整数字面量定型为 `f32`/`f64`；已定宽 `IntV`（`w !== null`）绝不转换，必抛 `TypeConfusion` |
| **FC-7** | `jrt.ts` `builtin()` 浮点方法（`min`/`max`/`clamp`/`total_cmp`） | 拒绝非 `number`（`total_cmp` 仅额外放行 `w === null` 整数字面量） |
| **FC-8** | `jrt.ts` `builtin()` 整数方法（`bVal`/`clamp`）与 `callStatic` `from_bits` | 非 `IntV` 必抛 `TypeConfusion`（禁止兜底 `0n`） |
| **FC-9** | `jrt.ts` `cast(-> f32/f64)` | 非 `IntV` 且非 `number` 必抛 `TypeConfusion`（禁止产出 `NaN`） |
| **FC-10** | `gen.ts` `gpPlain` `LiteralExpr`（`litKind === "int"`） | 仅读前端 `e.ty`（含别名展开）；`f32`/`f64` 发射 JS 浮点（覆盖 `Ev.V(1)` 构造等），类型集 `T` 发射 `rt.litForType` |
| **FC-11** | `patterns.ts` `checkPatternShape` → `gen.ts` `pat()` `PatternLiteral` → `jrt.ts` `matchAt`（`D309` / Q1 选 A + 核对补充 #2/#3） | 检查器校验类型/范围并回写 `p.ty`；`gen.ts` 仅读 `p.ty`；覆盖 7 格正例精确返回值：`match f64`、`is f64`、`(1, 2)` 对 `(f64, i64)`、`f64?` `2` 臂、`Ev.V(1)` 载荷、`dyn Shape` `f64(1)`、`type Meters = f64`（`match` & `is`），另加 `<T: Float>` 泛型 `match` |

#### `checkPatternShape` 剩余 `OPAQUE` 逐处审计（响应第 0 步核对补充 #4）

全量检索 `compiler/src/verify/decl_check/patterns.ts` 中全部 `OPAQUE` 下传点（原共 6 处，现已消除 2 处、其余 4 处全部确证无合法浮点字面量模式可达）：

1. **原 L179（`dynDowncast`）→ 已消除**：改为下传具体类型 `dcast.concrete as TypeExpr`，使 `if d is f64(1)` 正确回写 `p.ty = f64`、`if d is f64(true)` 报 `E0345`。
2. **现 L352（原 L310，`ErrorUnion` + 命中 `PatternVariant`）**：前置 L340 已拦截 `!unionNames.has(vi.ownerName) && !unionNames.has("AnyError")`，故 `matched` 与 `AnyError` 必居其一，此处 `OPAQUE` 为不可达兜底；且 `p.inner` 是 `ErrorDecl` 的 `PatternVariant`，不是浮点 `PatternLiteral`。
3. **现 L377（原 L323，`ErrorUnion` + 非变体子模式）→ 已补拦截**：在其前新增 `else if (p.inner.kind === "PatternLiteral")` 分支，遍历 `ty.error.targets` 检查兼容目标，无兼容目标直接报 `E0345`，有兼容目标下传该具体目标类型；因此任何 `PatternLiteral` 均不再落入 L377 `OPAQUE`。
4. **现 L380（原 L326，`PatternErr` 兜底）**：`core/ast.ts:322` 定义 `ErrorSpec = ErrorAny | ErrorSingle | ErrorUnion`，三种形态已由前面三个 `if` 全覆盖（其中 `ErrorSingle` 已下传具体 `ty.error.target`，如 `i64 ! f64` 的 `err(1)`），此行为穷尽性死分支。
5. **现 L484（原 L430，`PatternVariant` 元组载荷 `rawPay ?? OPAQUE`）**：合法已声明变体的每个合法位置均有具体 `rawPay`（并经 `substTypeParams` 代入类型实参）；仅在变体未声明/外部不透明（`vi === null`，已报 `E0339`/`E0319`）或实参个数越界（已由 `checkPattern` 报 `E0319`）时落入 `OPAQUE`，合法程序不可达。
6. **现 L495（原 L441，`PatternVariant` 记录字段 `sf.type : OPAQUE`）**：合法已声明变体记录字段或结构体字段均有具体 `rawFt`（并经 `substTypeParams` 代入）；仅在宿主或字段未声明/外部不透明（已报 `E0319` 或外部跳过）时落入 `OPAQUE`，合法程序不可达。

---

## 待裁定项

无（Q1 已由用户拍板选 A；第 0 步核对补充 #1～#4 均与现行规范一致并已全部落实）。

---

## 影响面预测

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
   - **浮点写入整数槽不报错**（复现：`H13` `s3e`/`s3f`/`s3g`）：`isIntTy(ty)` 时收到 JS `number`（如 `2.5`），`coerce` 直接 `return v`；
   - **已定宽整数静默转浮点与单一规则统一**（复现：`H11` `s2a`/`s2b`）：B2a 新增的 `coerceFloatLitForType` 仅将 `v.w === null` 的无位宽整数字面量定型为浮点，而 `coerce()` 浮点分支仍把已定宽 `IntV`（`v.w !== null`）静默转成浮点，两者目前是两套口径——**B2b 应让 `coerce()` 的浮点分支直接复用 `coerceFloatLitForType`，并对已定宽 `IntV` 进浮点槽抛 `TypeConfusion`**，全运行时只保留这一份字面量定型规则；
   - **此外 `NON_SCALAR_KINDS` 漏列 `"char"` / `"handle"` / `"guard"` / `"hfn"` / `"res"`**，且 `ty === "char"` 分支缺失。
2. **`jrt.ts` `checkScalarWrite(old, v, what, site)`**：将 `IntV` 与 `number` 合并为同一标志 `oldNum`，且仅覆盖 `path.length > 0` 字段路径写入，不覆盖 `assign()` / 顶层 `lwrite` / `decl()`。
3. **`jrt.ts` `decl()` / `assign()` / `ret()` 与 `gen.ts` 发射点**：`decl` 无类型族参数，复合类型（元组分量、结构体字段、数组元素、枚举载荷）与泛型边界不发射槽位族标签；B2b 需同步评估动态族标签、`__td` 字典取标签以及与 [`D307`](../../ledger/compiler.md#d307) / [`D308`](../../ledger/compiler.md#d308) 的协同。

---

## 做了什么

1. **核心运行时收紧（`compiler/runtime/jrt.ts`，根本）**：
   - 收紧 `eq()`、`binop()`、`valCmp()`、`HandleV`/`ArenaPtrV`（含 `builtin("eq")`）、浮点 `min`/`max`/`clamp`/`total_cmp`、整数 `bVal`/`clamp`、`from_bits`、`cast(-> f32/f64)` 跨族与跨类型哨兵；
   - 新增 `coerceFloatLitForType` / `litForType` 并接入 `binopForType` / `unopForType`（仅转 `w === null` 无位宽整数字面量）；
   - 修正 `defaultOfType("tup")` 返回 `this.arr(items)`（`t: "[]"`）；
   - 扩展 `matchAt` `case "variant"` `dyn` 向下转型分支支持标量具体类型及内层模式递归匹配（支撑 `if d is f64(1)`）。
2. **`D309` 修复与 `FC-10`/`FC-11`（`core/ast.ts`、`verify/decl_check/patterns.ts`、`backend/js/gen.ts`，根本）**：
   - `PatternLiteral` 新增 `readonly ty?: TypeExpr;`（`"ty"` 已在 `NON_CHILD_KEYS`）；
   - `checkPatternShape` 实现非空 `PatternLiteral` 族与范围/精度校验并经 `effect()` 回写 `p.ty`；`dynDowncast` 下传 `dcast.concrete`；`ErrorUnion` 补字面量校验；
   - `gen.ts` `LiteralExpr` 与 `pat()` `PatternLiteral` 均只读前端 `ty`（`scalarOf` 已展开别名）发射浮点及类型集字面量。
3. **测试、语料与门禁**：
   - `compiler/tools/soundness_matrix.ts`：新增 80 格 `shellTypeCells()`（`SH/if` 20 + `SH/match` 19 + `SH/catch` 19 + `SH/coal` 22）并入 E28 `--matrix=type` 与 `--show=`；
   - `compiler/tests/spec_corpus/`：新增 18 份单分支语料（`E0345-N397`～`N406`、`E0345-P103`～`P104`、`E0313-N26`～`N30`、`E0313-P6`）；
   - `compiler/tests/runtime/jrt_tests.ts`（+2 组单测，99 passed）与 `compiler/tests/runtime/exec_tests.ts`（+1 组综合端到端测试，105 passed，含 `FC-11` 7 格、`Ev.V(1)` 构造、`edge_probes`、`Tuple.default()` 与 `--unchecked` S1/S3 `illtyped`）；
   - 新建批次 fuzz 登记表 [`docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json`](../../orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json) 并登记 `114320000`～`114320002`；
   - 台账 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 登记 `D307`、`D308`（开放 Minor）与 `D309`（🔴 Major，更新为“待验收”）。

## 提交

- 见 `git log --grep='^Task: T-20261127-jrt-strict-eq-binop'`（第 0 步设计卡、修订与实施提交）。

## 验证（提交态实测）

- **全量回归与真值源**：
  - `cd compiler && node tools/regress.ts`：**41 / 41 全部通过**（总耗时 128.0s）；
  - `cd compiler && node tools/regress.ts --catalog`：**一致通过**；
  - `cd compiler && npm run typecheck`（E19）：**0 错误**；
  - 四个 `*-check`（E1 `grammar-check`、E2 `diag-check`、E3 `attr-check`、E26 `builtin-check`）：**全部通过**；
  - E16 `spec_corpus`：`共 2563 条：run 2534/2534 通过；gap 25；known 4`；
  - E18 `jrt_tests`：`99 passed`；E20 `exec_tests`：`105 passed`；
  - E23 `ref_exec`：`接受且干净 501；接受但未验证 199；健全性缺陷 0（内存）/ 0（类型）`；
  - E24 `fuzz`（seed 1, n=1000）：`健全性缺陷 0（内存）/ 0（类型）`；
  - E28 `soundness_matrix --matrix=type`：`3420 组合（接受 1544、拒绝但码不符 0、显式跳过 1）；异常 0`（含新增 80 格 `SH/` 全部通过）；
  - E36 `ty_audit --gate`：`7148 个单元，typeOf 求值 644687 次，写入冲突 0 个`；
  - E37 `state_guard`：`15/15 一致`（零新增模块级状态）。
- **批次号段 3 种子 × `fuzz --n 3000`（全部 0 / 0）**：
  - `114320000`：变异体 `2142`（跳过 `858`），接受 `339`（干净 `252`），**健全性缺陷 `0（内存）/ 0（类型）`**；
  - `114320001`：变异体 `2035`（跳过 `965`），接受 `310`（干净 `228`），**健全性缺陷 `0（内存）/ 0（类型）`**；
  - `114320002`：变异体 `2043`（跳过 `957`），接受 `324`（干净 `224`），**健全性缺陷 `0（内存）/ 0（类型）`**。
- **严格 `jrt` 全仓扫雷复跑**：
  - `benchmarks/seed_10`：10/10 项全部通过（0 新 `illtyped`）；
  - `library/std/`：6/6 非 `mem` 模块蓝图测试全部 `pass`（`mem` 为基线既有 `unrunnable`“泛型函数 swap 缺检查器实例化注解”，非 `illtyped`）。
- **4 项撤回变异实测（导出临时副本，验后已删除）**：
  - **M1（恢复 `jrt.ts` `eq()` `Number()` 强转）**：`jrt_tests` 与 `exec_tests`（`--unchecked` S1）均立即转红（KILLED）；
  - **M2（恢复 `jrt.ts` `binop()` `IntV` × `number` 混算）**：`jrt_tests` 与 `exec_tests`（`--unchecked` S3）均立即转红（KILLED）；
  - **M3（撤回 `gen.ts` `LiteralExpr` 传 `e.ty`）**：`E23` `ref_exec` 在 `E0345/E0345-P103.jn:50:10`（`Ev.V(1)` 浮点载荷表达式构造）立即报 `illtyped: jrt：跨族比较 int == number`（KILLED）；
  - **M4（撤回 `gen.ts` `pat()` `PatternLiteral` 传 `p.ty`）**：全部 **7 / 7** `FC-11` 格（`match_f64`、`is_f64`、`tup_f64`、`opt_f64`、`ev_f64`、`dyn_f64`、`alias_f64`）全部立即转红为 `illtyped: jrt：跨族比较 number == int`（KILLED）。
- **`docs_audit` 与 `preflight`（提交态实测）**：
  - `node compiler/tools/docs_audit.ts`：**失效链接 0 个**（164 个文件）；
  - `node tools/preflight.ts --task T-20261127-jrt-strict-eq-binop --base origin/develop`：**退出码 0，8 / 8 全部 PASS**：
    - 第 6 项 `impact_scan`：可比文件 **5995** 个，诊断变化均在 `impact-predict` 内（新增拒绝 0、新增接受 0、其他变化 0）；
    - 第 7 项台账只追加：3 份台账 314 条校验通过；
    - 第 8 项 `patch_census`：合计 `S=54 F=22 T=7 R=285 W=112 K=38 G=9`（与基线对照 **7 列全部零净增**：`jrt.ts` `0/0/0/65/1/6/0`、`gen.ts` `9/4/0/54/13/10/1`、`patterns.ts` `0/0/0/3/3/0/0`，未新增任何裸 `R<数字>` 标记、模块级状态或临时绕过）。

## 没做 / 交接

- 槽位写入与函数返回边界的动态族标签、`coerce()` 复用 `coerceFloatLitForType` 与 `checkScalarWrite()` 收紧按交接单范围边界留给 **B2b**（详见上方 `## B2b 输入`）。
- 范围外既有 Minor [`D307`](../../ledger/compiler.md#d307)（`for i in 0..n` 丢失 `u8` 位宽）与 [`D308`](../../ledger/compiler.md#d308)（类型集泛型体内整数字面量 `e.ty = i64`）已领号登记并归入 B2b / 清债池。

## 需留意事项（告知）

- **用户决策 Q1 选 A 落地并修复 🔴 Major 台账 [`D309`](../../ledger/compiler.md#d309)**：除收紧 `jrt.ts` 外，本单合并修复 `patterns.ts` `checkPatternShape` 对非空字面量模式漏检与不回写 `p.ty`，同步落实第 0 步核对补充 #1～#4（修正规范引证、`dynDowncast` 下传 `dcast.concrete` 与 `jrt` 标量向下转型支持、类型别名展开用例、以及 `checkPatternShape` 剩余 `OPAQUE` 逐处审计）。
- **`valCmp()` 同步收紧**：`jrt.ts` `valCmp()` `Rec`/`EnumV` 分支入口新增 `a.t !== b.t` 抛 `TypeConfusion`，与 `eq()` `FC-4` 统一口径。
- **新登记 2 条范围外既有 Minor 台账**：[`D307`](../../ledger/compiler.md#d307) 与 [`D308`](../../ledger/compiler.md#d308)，归入 B2b / 清债输入。
- **SOP §4.3 3 项连带修复与 B2b 规则统一提醒**：`gen.ts` `LiteralExpr` 读 `e.ty`、`jrt.ts` `coerceFloatLitForType` 仅转 `w === null` 无位宽整数字面量、`defaultOfType("tup")` 返回 `t: "[]"`；已在 `## B2b 输入` 中明确要求 B2b 让 `coerce()` 浮点分支复用 `coerceFloatLitForType`，消除两套口径。
- **E28 `SH/` 正式矩阵为 80 格**：`if` 20 + `match` 19 + `catch` 19 + `??` 22（`run_sh_probe.ts` 另含 28 格 `ADV/` 对抗探针，合计 108 格）；`library/std/mem` 基线 `unrunnable` 覆盖面限制已在日志写明。
- **批次 fuzz 种子已入本批次表**：`114320000`、`114320001`、`114320002` 已写入 `docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`。

## 流程摩擦

无。
