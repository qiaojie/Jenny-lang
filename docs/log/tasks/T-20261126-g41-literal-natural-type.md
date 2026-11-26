# 任务日志：T-20261126-g41-literal-natural-type

- **任务：** `G-41` 字面量定型统一——约束求解后仍无约束的数值字面量取自然型（整数 `i64`、浮点 `f64`），标量、元组、数组与嵌套同一规则（规范同批改；关 `G-41`、`D288`、`D295`）
- **交接单：** [`docs/handoff/T-20261126-g41-literal-natural-type.md`](../../handoff/T-20261126-g41-literal-natural-type.md)
- **拍板依据：** 用户 2026-11-26 批前审阅确认（口径 (a) 全部统一；不另写提案，规范变更 SOP §3 第 1 步的正反例表与回测反查并入本第 0 步设计卡）
- **分支 / 基准：** `orch/T-20261126-g41-literal-natural-type`；第 0 步基准 `HEAD` = `37dbaf9b`（对照 `origin/develop` = `580e16bc`，`P-29` 第一步已合入）
- **当前阶段：** 第 0 步（`STEP0_IMPL`）——现状矩阵重测、正反例表、结构设计卡、影响面预测与回测反查（不写实现代码）

---

## G0 基线实测（`HEAD` `37dbaf9b`）

| 门禁项 | 实测结果 |
| :--- | :--- |
| `cd compiler && node tools/regress.ts` | **41 / 41 通过**（耗时 123.8s；E2 141 码 / 28 别名 / 25 panic 名；E14 74 条 run 41/41；E15 220 条；E16 2426 条 [run 2397/2397、gap 25、known 4]；E19 `tsc` 0 错；E23 健全性缺陷 0/0；E24 0/0；E26 56 类 / 3 错误 / 50 常量 / 352 方法；E34 2510 单元 capability 跳过 0；E36 7011 单元冲突 0；E37 15 项一致；E39 71 格不符 0；E40 0 绕过） |
| `node tools/regress.ts --catalog` | **309 / 309 一致** |
| `python3 docs/tests/patch_census.py compiler` | 合计 **S 51 / F 21 / T 7 / R 298 / W 111 / K 38 / G 9**（其中 `decl_check/literals.ts` S1/F1/R5/W3、`decl_check/synth.ts` S3/F1/R12/W3、`decl_check/check.ts` R43/W3/G5、`decl_check/call_sig.ts` R22/W2、`decl_check/operators.ts` R8） |

---

## 第 0 步：现状矩阵重测与正反例表（交接单 §5 #1 & SOP §3 第 1 步）

复测脚本已提交至 [`docs/tests/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs`](../../tests/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs)（说明见 [`README.md`](../../tests/2026-11-27_g41_literal_natural_type_step0/README.md)），仓库根执行 `node docs/tests/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs` 可一键复现以下全 127 格实测。

### 1.1 起草探针全量重测（`docs/tests/2026-11-26_g41_drafting_probes/`，32 支）

在 `P-29` 第一步合入后基线 `37dbaf9b` 上实测，全部 32 支结果与 `b41639ca` 逐项一致：

| 探针文件 | 写法 | 现状实测（`37dbaf9b`） | 落地后期望（检查器 / `jrt`） | 依据 |
| :--- | :--- | :--- | :--- | :--- |
| `s_int_eq.jn` | `1 == 2` | `E0312` | **OK** / `false` | 目标规则 #1、#2（自然型 `i64`） |
| `s_int_lt.jn` | `1 < 2` | `E0312` | **OK** / `true` | 目标规则 #1、#2 |
| `s_flt_eq.jn` | `1.0 == 2.0` | `E0312` | **OK** / `false` | 目标规则 #1（自然型 `f64`；标量浮点 IEEE 754 例外） |
| `t_int_eq.jn` | `(1, 2) == (1, 2)` | `OK` | **OK** / `true` | 目标规则 #2（统一入口接管） |
| `t_int_lt.jn` | `(1, 2) < (1, 3)` | `OK` | **OK** / `true` | 目标规则 #2 |
| `t_flt_eq.jn` | `(1.0, 2.0) == (1.0, 2.0)` | `E0339` | **`E0339`** / — | 目标规则 #7（`next/01 §1.2` 浮点不满足 `Eq`） |
| `t_narrow.jn` | `a == (1, 2)`（`a: (u8, u16)`） | `OK` | **OK** / `true` | 目标规则 #3（对侧定向优先） |
| `a_int_eq.jn` | `[1, 2] == [1, 2]` | `OK` | **OK** / `true` | 目标规则 #2 |
| `a_int_lt.jn` | `[1, 2] < [1, 3]` | `OK` | **OK** / `true` | 目标规则 #2 |
| `a_flt_eq.jn` | `[1.0, 2.0] == [1.0, 2.0]` | `E0339` | **`E0339`** / — | 目标规则 #7 |
| `a_narrow.jn` | `a == [1, 2]`（`a: [2]u8`） | `E0345` | **OK** / `true` | 目标规则 #3（关 `D288`） |
| `a_narrow_r.jn` | `[1, 2] == a`（`a: [2]u8`） | `E0345` | **OK** / `true` | 目标规则 #3（顺序无关，关 `D288`） |
| `a_oob.jn` | `a == [1, 300]`（`a: [2]u8`） | `E0313,E0345` | **`E0313`**（单码）/ — | 目标规则 #3（不叠报 `E0345`） |
| `nest_at.jn` | `[(1, 2)] == [(1, 2)]` | `CRASH:TyCoverageError` | **OK** / `true` | 目标规则 #2（关 `D295`） |
| `nest_ta.jn` | `([1, 2], 3) == ([1, 2], 3)` | `OK` | **OK** / `true` | 目标规则 #2 |
| `nest_narrow.jn` | `a == [(1, 2)]`（`a: [1](u8, i16)`） | `E0345` | **OK** / `true` | 目标规则 #3（关 `D288`） |
| `mix_scalar_t.jn` | `(x, 2) == (1, 3)`（`x: i32`） | `OK` | **OK** / `true` | 目标规则 #1、#3（跨侧分量约束） |
| `val_t.jn` | `val t = (1, 2)` | `E0311` | **`E0311`** / — | 目标规则 #5（规则一不变） |
| `val_a.jn` | `val a = [1, 2]` | `E0311` | **`E0311`** / — | 目标规则 #5（规则一不变） |
| `for_a.jn` | `for x in [1, 2, 3]` | `OK` | **OK** / 正确求和 | 目标规则 #2 |
| `match_t.jn` | `match (1, 2) { _ -> { return 0 } }` | `CRASH:TyCoverageError` | **OK** / `0` | 目标规则 #2（关 `D295`） |
| `arg_generic.jn` | `val a: (i64, i64) = id((1, 2))` | `OK` | **OK** / `(1, 2)` | 目标规则 #1（期望类型传播） |
| `generic_noexp.jn` | `eqq((1, 2), (1, 2))` | `E0345` | **OK** / `true` | 目标规则 #1、#2 |
| `generic_noexp_a.jn` | `eqq([1, 2], [1, 2])` | `OK` | **OK** / `true` | 目标规则 #1、#2 |
| `generic_scalar.jn` | `eqq(1, 2)` | `OK` | **OK** / `false` | 目标规则 #1、#2 |
| `gen2.jn` | `mx(3, 5) == 5` | `OK` | **OK** / `true` | 目标规则 #1、#2 |
| `range_noann.jn` | `for i in 0..10` | `OK` | **OK** / 正确迭代 | 目标规则 #6 |
| `if_merge_lit.jn` | `(if c { 1 } else { 2 }) == 3` | `OK` | **OK** / 正确分支 | 目标规则 #1、#2 |
| `null_t.jn` | `(null, 1) == (null, 1)` | `E0312` | **`E0312`** / — | 目标规则 #4（`null` 无自然型） |
| `empty_arr.jn` | `[] == []` | `CRASH:TyCoverageError` | **`E0312`** / — | 目标规则 #4（关 `D295`，`[]` 无自然型） |
| `slice_cmp.jn` | `s == [1, 2]`（`s: []i64`） | `E0345` | **`E0345`**（不变）/ — | `core/01 §1.4` 第 2、3 条（见 §1.4 核对） |
| `vec_cmp.jn` | `v == [1, 2]`（`v: Vec<u8>`） | `E0339,E0345` | **`E0339,E0345`**（不变）/ — | `core/01 §1.4` + `next/01 §1.2`（见 §1.4 核对） |

### 1.2 全正交矩阵：7 种字面量形态 × 10 种位置（70 格，现状 → 落地后）

每格记为 `现状实测 → 落地后期望`（相同则写 `现状（不变）`）。形态代表式：`int = 1`（对侧 `u8`）、`float = 1.5`（对侧 `f32`）、`null = null`（对侧 `i64?`）、`empty = []`（对侧 `[0]u8`）、`tuple = (1, 2)`（对侧 `(u8, u16)`）、`array = [1, 2]`（对侧 `[2]u8`）、`nested = [(1, 2)]`（对侧 `[1](u8, i16)`）。

| 形态 \ 位置 | 比较无约束 `e == e` | 对侧有型 `p == e` | 算术 `(e + e) == e` | `if` 合流 `(if c {e} else {e}) == e` | `match e` 被匹配值 | `for x in e` 遍历源 | 区间 `for i in e..e` | 泛型 `eqq<T:Eq>(e, e)` | 实参有期望 `take(e)` | 返回值 `return e` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`int` (`1`)** | `E0312` → **OK** | OK（不变） | `E0312` → **OK** | OK（不变） | `E0312` → **OK** | `E0312` → **`E0345`**（`i64` 不可迭代） | OK（不变） | OK（不变） | OK（不变） | OK（不变） |
| **`float` (`1.5`)** | `E0312` → **OK** | OK（不变） | `E0312` → **OK** | OK（不变） | `E0312` → **OK** | `E0312` → **`E0345`**（`f64` 不可迭代） | `E0515`（不变） | `E0515`（不变） | OK（不变） | OK（不变） |
| **`null`** | `OK`（漏报）→ **`E0312`** | OK（不变） | `E0345` → **`E0312`**（无约束）或 `E0345`（见下注） | `OK`（漏报）→ **`E0312`** | `OK`（漏报）→ **`E0312`** | `OK`（漏报）→ **`E0312`** | `OK`（漏报）→ **`E0312`** | `E0345`（`D122` 不可推 `T`，不变） | OK（不变） | OK（不变） |
| **`empty` (`[]`)** | `CRASH` → **`E0312`** | OK（不变） | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `E0345`（不可推 `T`）+ `E0312`（或 `E0345`，见 FC-10） | OK（不变） | OK（不变） |
| **`tuple` (`(1, 2)`)** | OK（不变） | OK（不变） | `E0345` → **`E0339`**（或 `E0345`，元组不支持 `+`） | OK（不变） | `CRASH` → **OK** | `CRASH` → **`E0345`**（元组不可迭代） | `CRASH` → **`E0515`**（元组不满足 `Int`） | `E0345` → **OK** | OK（不变） | OK（不变） |
| **`array` (`[1, 2]`)** | OK（不变） | `E0345` → **OK** | `E0339,E0345` → **`E0339`**（不叠报 `E0345`） | OK（不变） | OK（不变） | OK（不变） | `E0515`（不变） | OK（不变） | OK（不变） | OK（不变） |
| **`nested` (`[(1, 2)]`)** | `CRASH` → **OK** | `E0345` → **OK** | `E0345` → **`E0339`**（或 `E0345`，数组不支持 `+`） | OK（不变） | `CRASH` → **OK** | `CRASH` → **OK** | `CRASH` → **`E0515`**（数组不满足 `Int`） | `E0345` → **OK** | OK（不变） | OK（不变） |

> 注：算术位 `null + null` / `(1, 2) + (1, 2)` / `[1, 2] + [1, 2]` / `[(1, 2)] + [(1, 2)]` 均已由现行 `checkBinaryCompat` / `builtinLacksOperator` 拒绝（`null` 无自然型且非数值，容器无内建 `+`）；本表确认这些位置在落地后继续拒绝且零崩溃。

### 1.3 25 项嵌套 / 无自然型 / 越界 / 顺序无关边界探针（现状 → 落地后）

| 探针名 | 写法 | 现状实测（`37dbaf9b`） | 落地后期望 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `nested_ta_cmp_both` | `([1, 2], 3) == ([1, 2], 3)` | `OK` | **OK** | 元组套数组 |
| `nested_ta_cmp_peer` | `p == ([1, 2], 3)`（`p: ([2]u8, i16)`） | `E0345` | **OK** | 对侧逐层定向（`D288`） |
| `nested_ta_gen_arg` | `eqq(([1, 2], 3), ([1, 2], 3))` | `E0345` | **OK** | 泛型嵌套兜底 |
| `nested_ta_match` | `match ([1, 2], 3) { _ -> { return 0 } }` | `CRASH:TyCoverageError` | **OK** | `D295` 同类 |
| `nested_at_for_p0` | `for x in [(1, 2)] { return x.p0 }` | `E0348` | **OK** | 迭代源嵌套自然型 + P-29 `.p0` |
| `nested_at_peer_rev` | `[(1, 2)] == p`（`p: [1](u8, i16)`） | `E0345` | **OK** | 反向对侧定向（顺序无关） |
| `tup_null_cmp` | `(null, 1) == (null, 1)` | `E0312` | **`E0312`** | 无自然型分量 |
| `arr_null_cmp` | `[null] == [null]` | `CRASH:TyCoverageError` | **`E0312`** | 无自然型元素，消崩溃 |
| `arr_empty_nest_cmp` | `[[]] == [[]]` | `CRASH:TyCoverageError` | **`E0312`** | 嵌套空数组，消崩溃 |
| `tup_empty_nest_cmp` | `([], 1) == ([], 1)` | `E0312` | **`E0312`** | 元组含空数组 |
| `flt_tup_cmp` | `(1.0, 2.0) == (1.0, 2.0)` | `E0339` | **`E0339`** | 浮点元组不满足 `Eq` |
| `flt_arr_cmp` | `[1.0, 2.0] == [1.0, 2.0]` | `E0339` | **`E0339`** | 浮点数组不满足 `Eq` |
| `flt_gen_id` | `id(1.5) == 1.5`（`fn id<T>(x: T) -> T`） | `OK` | **OK** | 无 `Eq` 约束泛型取 `f64` |
| `arr_peer_oob` | `a == [1, 300]`（`a: [2]u8`） | `E0313,E0345` | **`E0313`**（单码） | 越界不叠报 `E0345` |
| `nest_peer_oob` | `a == [(300, 1)]`（`a: [1](u8, i16)`） | `E0313,E0345` | **`E0313`**（单码） | 嵌套越界不叠报 `E0345` |
| `if_lit_u8_lr` | `(if c { 1 } else { x }) == x`（`x: u8`） | `E0345` | **OK** | 约束先于自然型（顺序无关） |
| `if_lit_u8_rl` | `(if c { x } else { 1 }) == x`（`x: u8`） | `E0345` | **OK** | 与上条对称 |
| `range_0_to_u8` | `for i in 0..n`（`n: u8`） | `E0345` | **OK** | 修复 `check.ts:2237` 顺序缺陷 |
| `range_u8_to_10` | `for i in n..10`（`n: u8`） | `OK` | **OK** | 与上条对称 |
| `arr_lit_u8_lr` | `[1, x] == [1, x]`（`x: u8`） | `CRASH:TyCoverageError` | **OK** | 兄弟元素约束先于自然型 |
| `arr_lit_u8_rl` | `[x, 1] == [x, 1]`（`x: u8`） | `OK` | **OK** | 与上条对称 |
| `meth_gen_lit_u8_lr` | `s.eqq(1, x)`（`x: u8`，方法泛型） | `E0345` | **OK** | 两阶段 `instantiateSig` 顺序无关 |
| `meth_gen_lit_u8_rl` | `s.eqq(x, 1)`（`x: u8`，方法泛型） | `OK` | **OK** | 与上条对称 |
| `gen_arr_u8_lr` | `eqq([1, 2], a)`（`a: [2]u8`） | `E0345` | **OK** | 容器字面量不抢占硬实参绑定 |
| `gen_neg_int` | `eqq(-1, -1)` | `E0345` | **OK** | 一元负整数字面量走同一兜底入口 |

### 1.4 `slice_cmp` / `vec_cmp` 现行规范条文核对（交接单“不做什么”第 2 条）

- **`slice_cmp.jn`（`s == [1, 2]`，`s: []i64`）**：`core/01 §1.4` 第 2 条（P-25）明文规定 `[N]T` 与 `Vec<T>` **不**隐式兼容 `[]T`；第 3 条明文规定“位置数组字面量 `[e1, ..., eN]` 定型为 `[N]T`，只兼容长度相等的 `[N]T`（不直接兼容 `[]T`）”；第 1 条要求比较两侧具公共无损拓宽类型。报 `E0345` 与规范完全一致，**无规范缺口**。
- **`vec_cmp.jn`（`v == [1, 2]`，`v: Vec<u8>`）**：`next/01 §1.2` 第 2 条明文规定 `Vec<T>` **严禁自动合成 `Eq`**（报 `E0339`），且 `Vec<u8>` 与 `[2]u8`/`[2]i64` 不兼容（报 `E0345`）。报 `E0339 + E0345` 与规范完全一致，**无规范缺口**。

### 1.5 没有自然型的字面量全集（写入 core/01 §1.1 与 next/08 `E0312`）

逐项核对 `core/ast.ts` 全部 29 种 `Expr` 后，**没有自然型、约束求解后仍无约束即报 `E0312_LITERAL_TYPE_UNDETERMINED` 的字面量形态**封闭如下：

1. **空值字面量 `null`**（`NullExpr`）：仅能由可空上下文（`T?`、`heap? T`、`handle(own)? T`、内建可空的弱柄 `handle T` 与 `arena` 族）定型；
2. **空数组字面量 `[]`**（`ArrayLitExpr` 且 `items.length === 0`）：元素类型 `T` 无来源；
3. **含上述无约束元素的容器字面量**：任意层级的元组或数组字面量中，只要存在一个无约束的 `null` 或 `[]` 分量 / 元素（如 `(null, 1)`、`[null]`、`[[]]`、`([], 1)`、`[(null, 1)]`），整体即无法定型；
4. **全部参与方均无约束且无自然型的复合字面量表达式**：如 `null == null`、`if c { null } else { null }`、`if c { [] } else { [] }`、`null ?? null`。

（其余标量字面量均自带类型或有自然型：整数 → `i64`、浮点 → `f64`、`bool` → `bool`、`char` → `char`、字符串 → `literal`。）

---

## 第 0 步：结构设计卡（SOP §4.2 & 交接单 §5 #2）

### 2.1 唯一入口设计与 P-29 后元组路径

- **根本原则：分离“纯约束合成（`synth`）”与“约束求解后唯一兜底入口（`resolveExprType`）”**。
  - `synth`（`verify/decl_check/synth.ts`）只返回表达式**已有约束的静态类型**，绝不对无约束的数值字面量、容器字面量、区间、分支合流抢先套用 `i64` / `f64` 自然型（因此 `synth` 绝不会污染约束求解排序，也自然保持 `val (a, b) = (1, 2)` 报 `E0311` 不放开无标注绑定）。
  - **唯一兜底入口：`compiler/src/verify/decl_check/literals.ts` 导出 `resolveExprType(dc, e, env, opts)`**，接受 `{ hint?: TypeExpr | null; peer?: Expr | null; allowFallback: boolean; depth?: number }`：
    1. **阶段 1（`allowFallback = false` 或进入函数首步）**：先看 `synth(dc, e, env)`；若为 `null`，按表达式形态用 `hint` / `peer` / 内部已定型兄弟约束递归定型（`TupleExpr` 按 `TypeTuple` `hint` 或对侧 `TupleExpr` 分量定向；`ArrayLitExpr` 按 `TypeArray` `hint` 定向，长度不符时不强塞，或先合并全部非 `null` 的兄弟元素 `synth`；`IfExpr` / `MatchExpr` 合并已定型臂；`BinaryExpr` 算术/位/移位/区间/`??` 用已定型对侧约束；`UnaryExpr` `-`/`~` 穿透操作数；`NewExpr` 穿透内层）。
    2. **阶段 2（仅当 `allowFallback === true` 且阶段 1 仍为 `null`）**：对仍无约束的叶子与复合节点统一兜底：
       - `LiteralExpr`：`int → i64`、`float → f64`、`bool → bool`、`char → char`、`string → literal`；
       - `NullExpr` / 空 `ArrayLitExpr` (`items.length === 0`)：返回 `null`（无自然型）；
       - `UnaryExpr`（`-`/`~`）：递归 `operand`（`!` 返回 `bool`）；
       - `TupleExpr`：逐分量递归 `resolveExprType(it, { hint: peerItemTy, peer: peerItemExpr, allowFallback: true })`，任一分量为 `null` 则返回 `null`；
       - `ArrayLitExpr`（非空）：若已有合法同长 `TypeArray` 提示且各元素相容该元素类型，直接取 `hint`；否则先用全部有约束兄弟元素的最小公共无损拓宽类型定元素类型，若全部元素均无约束则对各元素调用 `resolveExprType(..., allowFallback: true)` 求公共类型；任一元素返回 `null`（如 `[null]`、`[[]]`）则返回 `null`；
       - `BinaryExpr`（`+ - * / % & | ^ << >> .. ..= ??`）与控制流壳（`if` / `match` / `catch`）：按同一“先约束、后兜底”规则递归。
    - 注：`resolveExprType` 纯读不发射诊断、不写 `e.ty`（可安全在 `probeType` 和决策期调用）；实际诊断发射与 `commitTy` 仍在 `checkRulesAt` / `checkNode` 唯一一次提交（守 E36 零写入冲突）。
- **P-29 第一步后的元组路径**：经核实（`grep -rn TypeTuple compiler/src/verify/decl_check/`），P-29 第一步在 `library/builtin/scalars.jni` 声明了 `struct Tuple<...T> { pub ...p: T, }` 并经 `parseTupleFieldIndex` 支持 `.pN` 与 `PatternTuple`，Core AST 类型表示仍为 `TypeTuple`。因此 `TupleExpr` 与 `ArrayLitExpr` 在 `resolveExprType`、`checkNode`、`checkRulesAt` 中完全对称、共用一套逐层定向与兜底递归，无额外表示转换。

### 2.2 现有分散默认完整清单与逐处收口方案

检索命令：`grep -rnE 'inferLiteralTargetType|resolveCmpTupleOperand|literalNaturalType|E0312' compiler/src/verify/decl_check/`

| # | 位置（`文件:行号`） | 函数 / 分支 | 现状行为（分散默认 / 缺陷） | 收口方案（删 / 改） |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `decl_check/synth.ts:667–673` | `synthRaw` `ArrayLitExpr` | 无条件调 `inferLiteralTargetType(e.items[0])` 默认 `[N]i64`（**`D288` 根因**；`[1, x]` 崩溃） | **删除** `inferLiteralTargetType`；仅当 `items.length > 0` 且**全部**元素 `synth !== null` 并具公共无损拓宽类型时返回 `TypeArray`，否则返回 `null` |
| 2 | `decl_check/check.ts:451–490, 885–886, 1095–1098` | `resolveCmpTupleOperand` + `BinaryExpr` 元组特判 | `D164` 仅在比较位对 `TupleExpr` 单独写了一套递归默认与 `E0312` 特判 | **整函删除** `resolveCmpTupleOperand` 及 `:1095–1098` 元组专用 `E0312`；`BinaryExpr` 全部运算统一改为两步调用 `resolveExprType`（先 `allowFallback: false` 收集两侧约束，再带对侧 `hint` / `peer` 调 `allowFallback: true`） |
| 3 | `decl_check/call_sig.ts:136, 183, 235, 286, 314, 349, 408, 450, 551, 578, 1256` | `sigOf` / `typeSetMethodSig`（11 处泛型实参） | 逐处手写 `synth(a) ?? inferLiteralTargetType(a)`（只认裸标量，不认元组/数组/负数；除自由/模块函数外均未传 `argHard`，致方法泛型顺序相关） | **删除**全部 11 处手写，收口为统一辅助 `callArgTys(dc, args, env)`：产出 `constrained`（`allowFallback: false`）与 `fallback`（`allowFallback: true`）两列传给 `instantiateSig` |
| 4 | `decl_check/operators.ts:102–199` | `instantiateSig` | 依赖调用方手传 `argHard` 区分字面量软绑定 | 接收可选 `fallbackArgTys`：步骤 3a 仅用 `argTys`（纯约束）合一（全路径天然顺序无关），步骤 3′ `liftedWant`，步骤 3b 仅对仍 `undefined` 的 `tp` 用 `fallbackArgTys` 合一 |
| 5 | `decl_check/call_sig.ts:205, 676, 725, 932`、`member_access.ts:100` | 方法接收者 `bt0` | `synth(c.target) ?? inferLiteralTargetType(c.target)` | 统一改为 `resolveExprType(dc, c.target, env, { allowFallback: true })` |
| 6 | `decl_check/synth.ts:272–273, 286, 297` | `synthShell`（`if` / `match` / `??`） | `litTy` 抢先调 `literalNaturalType`，`??` 抢先调 `inferLiteralTargetType`（致 `if c { 1 } else { x }` 对 `u8` 报 `E0345`） | `synthShell` 仅合流有约束臂（全未约束臂返回 `null`，由外层或 `resolveExprType` 兜底）；`??` 左已有 `T?` 时直接取 `T`，左未约束时 `right` 先取约束再交兜底 |
| 7 | `decl_check/synth.ts:387` & `check.ts:2236–2238` | `BinaryExpr` `..`/`..=` 与 `ForStmt` 区间 | `check.ts:2237` 顺序写反（`synth(left) ?? inferLiteralTargetType(left) ?? synth(right)`），致 `for i in 0..n`（`n: u8`）误报 `E0345` | **删除**两处 `inferLiteralTargetType`：`synthRaw` 仅用 `synth(left) ?? synth(right)`；`ForStmt` 严格按 `标注 > synth(left) > synth(right) > resolveExprType(..., allowFallback: true)` |
| 8 | `decl_check/synth.ts:523, 601, 627` & `check.ts:1181, 1302, 1339, 1393` & `patterns.ts:596` | `IndexExpr`、`ConstructExpr` 泛型字段、`CallExpr` 约束预检、`fill` 判定 | 散落调用 `inferLiteralTargetType` | 统一改走 `resolveExprType`（泛型结构体/变体构造同走两阶段：约束优先、兜底其次；`CallExpr:1181` 优先取实例化后 `sig.params[i]` 避免对被约束成窄整型的字面量误按 `i64` 查类型集） |
| 9 | `decl_check/check.ts:733–790` | `checkRulesAt` `LiteralExpr` / `NullExpr` / `UnaryExpr(-N)` | `expected === null` 时数值字面量报 `E0312`、`NullExpr` 静默通过 | 数值字面量与 `-N` 在 `expected === null` 时取自然型 `i64`/`f64` 并照常执行 `litRangeCheck`/`negLitRangeCheck` 与 `commitTy`；`NullExpr` 在 `expected === null` 时报 `E0312` |
| 10 | `decl_check/check.ts:1675–1694` | `checkRulesAt` `TupleExpr` / `ArrayLitExpr` | `expected === null` 时 `wants[i] ?? OPAQUE` 吞掉错误并跳过 `ty` 提交（**`D295` 根因**） | `expected === null`（或非同形）时调 `resolveExprType(..., allowFallback: true)`；有解则 `commitTy` 并下推元素期望，无解则空数组直接报 `E0312`、非空向子节点传 `null`（绝不传 `OPAQUE`）让内层 `null`/`[]` 精确报 `E0312` |
| 11 | `decl_check/check.ts:842–852, 1745–1752, 2303–2333` & `synth.ts:765` | `IsTestExpr`、`match` 被匹配值、`for` 非区间迭代源 | 只调 `synth` 推不出字面量容器，`match (1, 2)` 崩溃、`for x in [(1, 2)]` 报 `E0348` | 统一经 `resolveExprType(..., allowFallback: true)` 定型并作为期望传给 `checkRules`（`checkShellRules`、`matchExhaustive`、`shellArmEnv` 共用同一口径） |

> 清理结果：`inferLiteralTargetType` 不再被 `literals.ts` 之外的任何文件 import（保留为 `literals.ts` 内部原子映射或直接内联进 `resolveExprType`）；`resolveCmpTupleOperand` 整函删除；预期 `patch_census` 的 `F` / `W` / `T` / `K` 均不增（或净减）。

### 2.3 改什么 / 不改什么

#### 改什么
1. **规范与生成物（铁律 3 同批切换）**：`core/01_types.md` §1.1 & §1.4 第 3 条、`next/00_syntax_and_control_flow.md` §2.1、`next/08_diagnostics_registry.md`（`E0312` 一行 + `diag-sync`）、`surface/01_syntax_control_flow.md`（:18）、`surface/02_modules_and_blueprint.md`（:70）；四套 `*-check` 零漂移。
2. **编译器**：按 §2.1、§2.2 在 `verify/decl_check/{literals,synth,check,call_sig,operators,member_access,patterns,unprovable}.ts` 收口唯一入口 `resolveExprType`，删除全部散落默认与 `resolveCmpTupleOperand`，彻底修复 `G-41`、`D288`、`D295` 及 §1.3 暴露的顺序无关性与无约束 `null` 漏报。
3. **语料、矩阵与文档**：按 §3.2 翻转 `E0312-N1`、更新 `E0311-N20`、补齐新正反例（`jrt` 真跑断言返回值）、更新 E28 `CMP/` 与核对 E39、更新 `regression_catalog.md`、更新台账 `G-41` / `D288` / `D295`。

#### 不改什么
- **不改** `next/00 §2.1` 规则一（声明处类型可见，`E0311`），不放开任何无标注绑定（含 `val t = (1, 2)`、`val a = [1, 2]`、`val x = 1`、`val (a, b) = (1, 2)`）。
- **不改** `[]T` / `Vec<T>` 与数组字面量之间的类型兼容与 `Eq` 规则（`slice_cmp` / `vec_cmp` 已核对无规范缺口）。
- **不改** 浮点 `Eq` / `Ord` 规则（标量例外保持，容器/泛型仍 `E0339`/`E0515`）。
- **不新增、不退役**诊断码；**不改**文法产生式、属性表、内建蓝图。
- **不改** `core/ast.ts`、`resolve/resolver.ts`、`verify/ownership_checker.ts`、`verify/bounds_prover.ts`、`backend/js/gen.ts`、`compiler/runtime/jrt.ts`（值表示不变，均经下游只读消费 `e.ty`/`e.coerce`/`e.inst`）；**不新增**模块级可变状态（`state_reset.ts` 零变动）；**不碰**全局 `docs/tests/fuzz_seeds.json`。

### 2.4 全链路流水线与 AST 触点核对（SOP §4.2 #2、#3）

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段流水线逐阶段核对：

| 流水线阶段 | 涉及模块 | 核对结论 | 平行状态表核查 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `lexer.ts`、`rd_parser.ts`、`feature_gate.ts`、`syntax_checker.ts` | 无改动 | 无 |
| 2. Core 去糖与名字解析 | `core/ast.ts`、`core/lower.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts` | 无新增 AST 节点或字段，全仓构造/浅拷贝点零变动 | 无 |
| 3. 语义类型与证明 | `verify/decl_check/{literals,synth,check,call_sig,operators,member_access,patterns,unprovable}.ts`；下游 `ty_coverage.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`bounds_prover.ts`、`effect_inferencer.ts` | 唯一入口 `resolveExprType` 收口在 `literals.ts`，不增 `DeclCheckCtx` 字段；所有下游只读前端写入的 `e.ty`/`e.coerce`/`e.inst`，`ty_coverage` 保证全值节点覆盖 | 无平行表，无新增模块级状态（E37 守卫） |
| 4. 参考执行与优化 | `backend/js/gen.ts`、`backend/js/arena_elide.ts`、`compiler/runtime/jrt.ts` | `gen.ts:2992,3296,3568` 已直接发射 `rt.lit` / `rt.arr` / `rt.binopForType(e.inst.binop)`，`jrt.ts:3138,3194` 已支持 `IntV` 与 `Lit` 比较及元组/数组递归判等，值表示不变 | 无 |

### 2.5 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点与触发情形 | 必做失败关闭动作（诊断码或内部断言） |
| :---: | :--- | :--- |
| **FC-1** | `LiteralExpr`（整数 / 浮点 / `bool` / `char` / `string`） | 有期望时按期望定型并跑 `litRangeCheck`；无期望时数值取自然型 `i64`/`f64` 并**仍跑 `litRangeCheck`**（如超 `i64` 范围仍报 `E0313`），必提交非 `OPAQUE` 的 `e.ty` |
| **FC-2** | `UnaryExpr`（直接作用于字面量的 `-N` / `~N` / `-1.0`；带括号 `-(128)`；`!` / `*`） | `-N` 无期望取 `i64` 并跑 `negLitRangeCheck`（保留 `-(128)` 括号例外）；`*1` / `*null` 仍由 `derefOf` / `NullExpr` 报 `E0345` / `E0312`；禁止静默漏写 `e.ty` |
| **FC-3** | `NullExpr`（裸 `null` 在比较、算术、`match`、`is`、`for`、区间、`??`、表达式语句、`cast`、容器内） | `expected === null` 时**一律报 `E0312`**（除非同行已由上级报错如 `D34`/`D122` 覆盖防叠报）；有期望但不兼容（`i64 == null`、`val x: i64 = null`）仍报 `E0345`；绝不静默零诊断放行 |
| **FC-4** | `ArrayLitExpr`（空数组 `[]` 与非空 `[e1, ..., eN]`） | 无期望且 `items.length === 0` 时**一律报 `E0312`**（绝不抛 `TyCoverageError`）；非空有同长 `TypeArray` 对侧时逐层定向，元素越界**只报 `E0313`** 不叠报 `E0345`，长度不符报 `E0345`；无对侧时先合流有约束兄弟元素再兜底自然型，异构不兼容元素（如 `[1, "a"]`）报 `E0345`，含无自然型元素（`[null]`、`[[]]`）报 `E0312` |
| **FC-5** | `TupleExpr`（含与 `ArrayLitExpr` 任意深度互套） | 删除 `check.ts:1690` `wants[i] ?? OPAQUE` 静默吞空；有对侧 `TypeTuple`（含可空剥 `?`）或对侧 `TupleExpr`（跨侧 `(x, 2) == (1, y)`）时逐分量递归定向；仍无约束数值分量取自然型；含无约束 `null` / `[]` 分量时报 `E0312`；浮点容器比较经 `satisfiesTrait` 报 `E0339`；绝不抛 `TyCoverageError` |
| **FC-6** | `BinaryExpr`（比较 / 算术 / 位 / 移位 / 区间 / `??`） | 统一两阶段解析（约束优先，自然型仅作兜底），结果与左右顺序无关；`1 << 64` / `1 << -1` 无期望时按 `i64` 位宽报 `E0313`；`0.0..1.0` 报 `E0515`；`null ?? null` 与 `null == null` 报 `E0312`；一侧已报语法/未知名错误时按 `D34` 不级联 `E0312`；标量运算写入 `e.inst.binop` 供 `jrt` 精确按位宽求值 |
| **FC-7** | 控制流壳（`IfExpr` / `MatchExpr` / `CatchExpr`） | `if`/`match` 先合流全部已定型臂（顺序无关），全未约束臂才由 `resolveExprType` 兜底；`match` 被匹配值经唯一入口定型并同步供 `checkPattern`、`checkPatternShape`、`checkExhaustive`、`matchExhaustive`、`shellArmEnv` 五处消费，消解 `match (1, 2)` 崩溃与模式绑定落 `OPAQUE`；全 `null` / 全 `[]` 臂无期望时报 `E0312` |
| **FC-8** | `IsTestExpr`（`1 is 1`、`(1, 2) is (1, 2)`、`null is null`、`[] is _`） | 被测目标经 `resolveExprType(..., allowFallback: true)` 定型并提交 `ty`；有解时按该类型走 `checkPattern` / `checkPatternShape`，无解时由目标报 `E0312`，不崩溃 |
| **FC-9** | `ForStmt`（区间 `a..b` / `a..=b`、`.iterate()` 与一般迭代源） | 区间端点约束序严格为 `循环变量标注 > 左端约束 > 右端约束 > 自然型兜底`（`for i in 0..10` 取 `i64`，`for i in 0..n` [`n: u8`] 取 `u8`，`for i in 0.0..1.0` 报 `E0515`，`for i in null..null` 报 `E0312`）；非区间迭代源经 `resolveExprType` 定型（`[1, 2, 3]` / `[(1, 2)]` 合法，`1` / `(1, 2)` 报 `E0345` 不可迭代，`[]` / `[null]` / `null` 报 `E0312`） |
| **FC-10** | `CallExpr` / `ConstructExpr`（全 6 类调用与泛型构造） | `instantiateSig` 与泛型构造统一两阶段合一（显式 > 期望 > 约束实参 > `liftedWant` > 自然型兜底），所有调用路径（自由函数 / 模块限定 / 实例方法 / `dyn` / trait 约束 / 变体构造 / 关联函数 / `BumpArena` / 类型集）天然顺序无关；实参全无自然型（`eqq(null, null)`、`eqq([], [])`）维持失败关闭（`D122` / 实例化未定 `E0345` 及/或 `E0312`，不崩溃、不放行）；实参约束检查不抢先拿未约束自然型误拒被约束成窄整型的实参 |
| **FC-11** | `FieldExpr` / `IndexExpr` / `NewExpr` / `CastExpr` / `ExprStmt` / `ValStmt` / `VarStmt` | 字段宿主 `(1, 2).p0`、下标宿主 `[(1, 2)][0]`、方法宿主 `3.hash()`、转换源 `1.as<u8>()`、表达式语句 `1;` / `(1, 2);` 经 `resolveExprType` 定型并提交 `ty`；`null;` / `[];` / `null.as<i64>()` 报 `E0312`；`ValStmt` / `VarStmt` 规则一保持不变（`val x = 1`、`val t = (1, 2)`、`val a = [1, 2]`、`val (a, b) = (1, 2)` 仍报 `E0311`） |
| **FC-12** | 下游覆盖与不变量（`ty_coverage`、`ownership_checker`、`gen.ts`、`jrt.ts`） | 全部新接受写法均通过 `assertTyCoverage`（零 `OPAQUE` 缺口）、`E36` 零写入冲突、`E34` 零新增 `capability` 跳过、`E37` 零新增模块级状态、`jrt` 实跑返回值精确 |

### 2.6 撤回变异与批次 Fuzz 种子规划（实施阶段）

- **撤回变异（5 刀，导出副本上逐刀单独验证）**：
  1. 撤回 `resolveExprType` 阶段 2 自然型兜底（令 `allowFallback` 分支对数值字面量返回 `null`）：标量/嵌套/`match`/泛型等全部新正例回到 `E0312` 或失败；
  2. `synthRaw` `ArrayLitExpr` 恢复无条件 `inferLiteralTargetType`：`D288` 三条对侧定向正例（`a == [1, 2]`、`[1, 2] == a`、`a == [(1, 2)]`）转红；
  3. 仅在比较运算处特判元组、绕开统一入口：嵌套 `[(1, 2)] == [(1, 2)]`、`match (1, 2)`、`for x in [(1, 2)]`（`D295`）转红；
  4. 自然型抢先参与联合定型排序（`instantiateSig` 跳过阶段 3a 或 `ForStmt`/`synthShell` 抢先兜底）：`mx(i64 { 3 }, 5)` vs `mx(3, i64 { 5 })`、`s.eqq(1, x)` vs `s.eqq(x, 1)`、`for i in 0..n`（`n: u8`）、`if c { 1 } else { x }` 等顺序无关用例转红；
  5. `NullExpr` / 空 `ArrayLitExpr` 也给自然型：`E0312-N2` 及新增 `[] == []` / `null == null` 反例转红。
- **批次 Fuzz 种子规划**：从 [`docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json`](../../orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json)（号段 `311762000..311763000`，已分配至 `311762006`）顺序取下一未用种子 **`311762007`**，实施阶段跑 `node tools/fuzz.ts --n 3000 --seed 311762007 --show 0`，确认健全性缺陷 0 / 0 后追加进该表 `allocations`（`phase: "IMPLEMENTING"`），绝不修改全局 `docs/tests/fuzz_seeds.json`。

---

## 第 0 步：影响面预测与逐文件清理清单（交接单 §5 #3）

### 3.1 规范卷受影响条文与示例清单

- **实际检索目录与正则**：
  - 目录：`docs/design/specs/core/`、`docs/design/specs/surface/`、`docs/design/specs/next/`、`docs/design/specs/tests/`（排除 `docs/design/archive/`）
  - 正则：`E0312|不设默认|不默认|默认类型|纯字面量区间|未定型字面量|1 < 2|1 > 2|1 == 2|LITERAL_TYPE_UNDETERMINED`
- **逐文件清理清单**：

| 文件 | 命中行号 | 改动内容 |
| :--- | :--- | :--- |
| `docs/design/specs/core/01_types.md` | `:29, :33, :35, :40, :42, :43, :84` | §1.1 标题与首段改为“按上下文约束求解，无约束时取自然型”；补“自然型兜底”款与无自然型字面量全集（§1.5）；“比较运算”、“分支合流”、“泛型实参”、第 ⑩ 条改按目标规则；第 ⑬ 条删“纯字面量区间须标注”；§1.4 第 3 条（:84）“无上下文归 `E0312`”收窄为无自然型的字面量；注明来源“`G-41`，用户 2026-11-26 裁定” |
| `docs/design/specs/next/00_syntax_and_control_flow.md` | `:208, :209`（`:327` 仅引用正例 `E0312-P4`，核对不变） | §2.1 删第 208 行“纯字面量区间必须标注（规则二）”；第 209 行规则二改写为“先约束、后自然型（`i64` / `f64`），无自然型的报 `E0312`”，注明来源“`G-41`，用户 2026-11-26 裁定”；规则一不变 |
| `docs/design/specs/next/08_diagnostics_registry.md` | `:93` | `E0312` 说明收窄为“没有自然型的字面量（`null`、空数组字面量 `[]` 及含此类无约束元素的容器等）无任何类型约束（已实现）”；跑 `diag-sync` 同步 `compiler/src/diagnostics/registry.gen.ts` |
| `docs/design/specs/surface/01_syntax_control_flow.md` | `:18` | 摘要句“字面量不设默认类型”同步改为“字面量按上下文约束定型，无约束的数值字面量取自然型（`i64` / `f64`）” |
| `docs/design/specs/surface/02_modules_and_blueprint.md` | `:70` | 摘要句“规则二（字面量不设默认类型）”同步改为“规则二（字面量约束定型与自然型兜底）” |
| `docs/design/specs/tests/35_k0_axiom_examples.md` 及 `docs/design/specs/tests/` 推演报告 | 0 处命中 | **不受影响**（仅 `regression_catalog.md` 随实施期基线数字同步更新） |
| `docs/ledger/spec_gap_ledger.md`、`docs/ledger/compiler.md` | `G-41`、`D288`、`D295` | 实施完成时只追加状态轨迹为“已落地 / 已修，待独立验收” |

### 3.2 既有测试与矩阵改写清单

- **实际检索目录与关键词**：
  - 目录：`compiler/tests/`、`compiler/tools/`、`library/`（非 archive）、`benchmarks/`
  - 关键词：`E0312`、`CMP/`、`lit_tup`、`op_method_parity`
- **逐文件改写清单**：

| 文件 | 现状 | 实施期处理 |
| :--- | :--- | :--- |
| `compiler/tests/spec_corpus/E0312/E0312-N1.jn` | `return 1 > 2` 期望 `E0312` | **翻转**：改为正例 `E0312-P5.jn`（保留来源注释，断言 `!(1 > 2)` 且 `1 < 2` 真跑）；同时在 `E0312/` 补齐独立分支反例（`[] == []`、`null == null`、`match null`、`for x in []`、`[null] == [null]`、`[[]] == [[]]`、`if c { null } else { null }`）保证每类无自然型单分支单文件 |
| `compiler/tests/spec_corpus/E0312/E0312-N2.jn` | `(null, true) == (null, true)` 期望 `E0312` | **保持反例**（文件内容不动；诊断列号将更精准落到 `null` 处，见 `impact-predict`） |
| `compiler/tests/spec_corpus/E0311/E0311-N20.jn` | `// expect: E0311,E0312` | 期望改为 `// expect: E0311`（更新头注释说明规则一不变、数值字面量不再报 `E0312`） |
| `compiler/tests/spec_corpus/E0311/E0311-N21.jn` | `val (a, b) = (1, 2)` 期望 `E0311` | **保持反例**（规则一不变，不放开无标注绑定） |
| `compiler/tests/sema/syntax_tests.ts:38` | `INCIDENTAL` 过滤表含 `E0312_LITERAL_TYPE_UNDETERMINED` | 保持过滤（无直接 `E0312` 断言，无需改） |
| `compiler/tools/soundness_matrix.ts`（E28 `CMP/`） | `CMP/lit_tup/*` 21 格（仅覆盖元组） | 扩充标量字面量、数组字面量、窄整型对侧定向（`D288`）、嵌套容器（`[(1, 2)]` / `([1, 2], 3)`）、越界仅 `E0313` 与无自然型 `E0312` 格（均 `jrt` 断言返回值） |
| `compiler/tools/op_method_parity.ts`（E39） | 71 格（仅 `null 进可空形参` 1 格涉字面量，带明确期望 `W<T>?`） | 核对 71 格零受影响；增补用户算符/方法接收无约束数值字面量与对侧定向的成对同构格 |
| 新增语料（`E0312` / `E0313` / `E0339` 等目录） | — | 覆盖起草探针全部“不一致”写法（标量/元组/数组/两层嵌套比较、`for x in [1,2,3]`、`for x in [(1,2)]`、`match (1,2)`、泛型全字面量实参标量/元组/数组/嵌套、`for i in 0..10`、窄整型对侧定向与顺序无关性、`jrt` 断言精确返回值）及反例（越界仅 `E0313`、无自然型 `E0312`、浮点容器 `E0339`） |

### 3.3 `impact_scan` 影响面预测（默认门禁与 `--allow-vnext`）

全仓实测检索口径：在 `HEAD` `37dbaf9b` 上用与 `impact_scan.ts` 完全相同的全仓扫描逻辑（5713 个 `.jn` / `.jni` 文件，排除 `.git/`、`node_modules/`、`docs/design/archive/`），分别在 `allowVnext = false` 与 `allowVnext = true` 下逐文件跑 `checkFile`，得到所有含 `E0312` 或 `TyCoverageError` 的文件全集（默认门禁 48 个，`--allow-vnext` 49 个——多出的 1 个为无关的 `E0109-N6/case.jn`），并结合 32 支起草探针与全仓 `null`/`[]` 扫描结果精确划类：

- **现行 `library/`（`builtin/`、`std/`、`patterns/`）与 `benchmarks/`**：**0 变化**。
- **`expected_new_reject`**：**0 个**（全仓无既有零诊断文件含无约束 `null` 或 `[]`）。
- **`expected_new_accept`**：**9 个**，全部落在 `docs/tests/2026-11-26_g41_drafting_probes/`（标量比较 3、`D288` 窄整型数组/嵌套 3、`D295` 崩溃 2、泛型全字面量元组 1）。
- **`expected_other_change`**：**38 个**（`compiler/tests/` 3 个 [含 `E0312-N2.jn` 列号从 `(` 精准移至 `null`]、`docs/tests/` 11 个 [8 个历史探针去掉多余 `E0312` + `a_oob.jn` 去多余 `E0345` + `empty_arr.jn` 崩溃转 `E0312` + `null_t.jn` 列号移至 `null`]、只读归档 `library/archive/v2.0_std/` 24 个既有报错文件去掉其中 `E0312`）。
- 注：`E0312-N1.jn` 与 `E0311-N20.jn` 将在实施阶段修改文件内容，`impact_scan` 按 sha256 不同自动跳过，不计入差异；`--allow-vnext` 下的预期差异集合与默认门禁**完全一致**。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-26_g41_drafting_probes/a_narrow.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/a_narrow_r.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/generic_noexp.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/match_t.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/nest_at.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/nest_narrow.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/s_flt_eq.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/s_int_eq.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/s_int_lt.jn"
  ],
  "expected_other_change": [
    "compiler/tests/lexer/corpus/mvp_sample.jn",
    "compiler/tests/parser/corpus/full_constructs.jn",
    "compiler/tests/spec_corpus/E0312/E0312-N2.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a2_loop_drop.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a3_ok.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/e312_a.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/e312_b.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/e312_d.jn",
    "docs/tests/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn",
    "docs/tests/2026-11-19_checker_paired_minors_acceptance_probes/q05_both_parse_err/case.jn",
    "docs/tests/2026-11-20_p32_1_acceptance_probes/q08_mix_in_param.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/a_oob.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/empty_arr.jn",
    "docs/tests/2026-11-26_g41_drafting_probes/null_t.jn",
    "library/archive/v2.0_std/core/any.jn",
    "library/archive/v2.0_std/core/cmp.jni",
    "library/archive/v2.0_std/core/error.jn",
    "library/archive/v2.0_std/core/tuple.jn",
    "library/archive/v2.0_std/core/tuple.jni",
    "library/archive/v2.0_std/ffi/c_abi.jn",
    "library/archive/v2.0_std/fiber/parallel.jn",
    "library/archive/v2.0_std/hash/fnv.jni",
    "library/archive/v2.0_std/hash/siphash.jn",
    "library/archive/v2.0_std/io/buf_io.jn",
    "library/archive/v2.0_std/math/float.jn",
    "library/archive/v2.0_std/net/addr.jn",
    "library/archive/v2.0_std/prim/limits.jn",
    "library/archive/v2.0_std/prim/scalar.jni",
    "library/archive/v2.0_std/process/command.jn",
    "library/archive/v2.0_std/process/exit.jn",
    "library/archive/v2.0_std/slice/sort.jn",
    "library/archive/v2.0_std/spin/emit.jn",
    "library/archive/v2.0_std/spin/tokens.jn",
    "library/archive/v2.0_std/str/str_view.jn",
    "library/archive/v2.0_std/thread/os_sync.jn",
    "library/archive/v2.0_std/time/clock.jn",
    "library/archive/v2.0_std/time/duration.jn",
    "library/archive/v2.0_std/time/instant.jn"
  ]
}
```

---

## 第 0 步：回测反查（交接单 §5 #4 & `regression_catalog.md` §2）

| 触及规范位置 | 反查公理（§2） | 必回测套件 |
| :--- | :--- | :--- |
| `core/01 §1.1`、`§1.4`（字面量定型、类型兼容） | `A4`（L0 静态类型与来源边界；本单只放宽无约束数值字面量自然型，不涉及视图/借用/所有权公理修改） | **E9**、**E16**（`E0311`/`E0312`/`E0313`/`E0339`/`E0345`/`E0515` 语料）、**E23**、**E24**、**E28**（`CMP/`）、**E29**（`E0313_*`）、**E31**、**E32**、**E34**、**E36**、**E39** |
| `next/00 §2.1`（规则二，不动规则一与文法） | — | **E1**、**E4**、**E8**、**E12**、**E13**、**E14**、**E15**、**E16**、**E35** |
| `next/08`（`E0312` 说明收窄） | 按诊断归属（K0 §6） | **E2**（`diag-check`）、**E11**（诊断格式与计数快照）、**E16**、**E29** |
| `surface/01`、`surface/02`（同步措辞） | — | **E4**、**E8**、**E12**、**E13**、**E15** |
| 通用门禁与不变量 | 全公理回归锁 | **E3**、**E18**、**E19**、**E20**、**E26**、**E37**、**E38**、**E40**、**E41** + 批次新种子 `fuzz --seed 311762007 --n 3000` |

> 纸面反例核查：`35_k0_axiom_examples.md` 与 `docs/design/specs/tests/` 既有推演报告均不依赖“无约束数值字面量报 `E0312`”，推导链不受触及。

---

## 待裁定项

无。

（用户 2026-11-26 批前审阅已拍板口径 (a) 与不另写提案；交接单四条 `NEED_HUMAN` 触发条件经第 0 步全仓扫描核验均未触发：① 规范卷与 K0 公理语料无依赖无约束 `E0312` 的推演结论；② 不会改变既有合法程序的定型结果；③ 现行 `library/` 与 `benchmarks/` 预测 0 变化；④ 唯一入口 `resolveExprType` 收口在 `literals.ts`，不需重构定型主流程。）

---

## 需留意事项（告知）

1. **`val (a, b) = (1, 2)` 保持 `E0311`（与 P-29 `E0311-N21` 对齐）**：设计卡保持 `synth` 为纯约束合成、不做自然型兜底，因此无标注解构右值为无约束字面量元组时仍命中 `check.ts:1953–1963` 报 `E0311`，与交接单“不改 next/00 §2.1 规则一、不放开无标注绑定”及刚合入的 `E0311-N21.jn` 完全一致。
2. **同根因顺带清障（目标规则“先约束、后自然型，顺序无关”与“无自然型报 `E0312`”的必然收口）**：第 0 步正交扫描在基线上额外照出 5 类同根因问题，均由本次统一入口 `resolveExprType` 一次根治：① `for i in 0..n`（`n: u8`）因 `check.ts:2237` 抢先默认 `i64` 误报 `E0345`（与 `n..10` 不对称）；② `if c { 1 } else { x }`（`x: u8`）因 `synthShell` 抢先默认 `i64` 误报 `E0345`；③ `[1, x] == [1, x]`（`x: u8`）抛 `TyCoverageError`；④ 方法泛型 `s.eqq(1, x)` 与 `s.eqq(x, 1)` 因未传 `argHard` 结论不对称及 `eqq(-1, -1)` 误报 `E0345`；⑤ 裸 `null` 在无约束位置（`null == null`、`match null`、`for x in null`、`null;`）基线竟零诊断放行，收口后统一报 `E0312`。
3. **`slice_cmp` 与 `vec_cmp` 无规范缺口**：经核对 `core/01 §1.4` 第 2、3 条与 `next/01 §1.2` 第 2 条，`s == [1, 2]`（`E0345`）与 `v == [1, 2]`（`E0339,E0345`）均与现行规范一致，无需新登台账。
4. **`library/archive/v2.0_std/` 只读归档**：现行 `library/` 与 `benchmarks/` 预测 0 变化；仅只读历史归档 `library/archive/v2.0_std/` 下 24 个既有报错文件会消除其多重错误中的 `E0312`（仍保持拒绝，已全量列入 `impact-predict` `expected_other_change`）。

---

## 流程摩擦

无。
