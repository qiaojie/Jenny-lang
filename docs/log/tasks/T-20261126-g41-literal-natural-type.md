# 任务日志：T-20261126-g41-literal-natural-type

- **任务：** `G-41` 字面量定型统一——约束求解后仍无约束的数值字面量取自然型（整数 `i64`、浮点 `f64`），标量、元组、数组与嵌套同一规则（规范同批改；关 `G-41`、`D288`、`D295`）
- **交接单：** [`docs/handoff/T-20261126-g41-literal-natural-type.md`](../../handoff/T-20261126-g41-literal-natural-type.md)
- **拍板依据：** 用户 2026-11-26 批前审阅确认（口径 (a) 全部统一；不另写提案，规范变更 SOP §3 第 1 步的正反例表与回测反查并入本第 0 步设计卡）
- **分支 / 基准：** `orch/T-20261126-g41-literal-natural-type`；对照基准 `origin/develop` = `580e16bc`（`P-29` 第一步已合入）；第 0 步基线 `37dbaf9b`
- **当前阶段：** 实施完成（`IMPLEMENTING`）——🔎 自检通过，待独立验收

---

## G0 基线实测（`HEAD` `37dbaf9b`）

| 门禁项 | 实测结果 |
| :--- | :--- |
| `cd compiler && node tools/regress.ts` | **41 / 41 通过**（耗时 123.8s；E2 141 码 / 28 别名 / 25 panic 名；E14 74 条 run 41/41；E15 220 条；E16 2426 条 [run 2397/2397、gap 25、known 4]；E19 `tsc` 0 错；E23 健全性缺陷 0/0；E24 0/0；E26 56 类 / 3 错误 / 50 常量 / 352 方法；E34 2510 单元 capability 跳过 0；E36 7011 单元冲突 0；E37 15 项一致；E39 71 格不符 0；E40 0 绕过） |
| `node tools/regress.ts --catalog` | **309 / 309 一致** |
| `python3 docs/tests/patch_census.py compiler` | 合计 **S 51 / F 21 / T 7 / R 298 / W 111 / K 38 / G 9**（其中 `decl_check/literals.ts` S1/F1/R5/W3、`decl_check/synth.ts` S3/F1/R12/W3、`decl_check/check.ts` R43/W3/G5、`decl_check/call_sig.ts` R22/W2、`decl_check/operators.ts` R8） |

---

## 第 0 步：现状矩阵重测与正反例表（交接单 §5 #1 & SOP §3 第 1 步）

复测脚本已提交至 [`docs/design/archive/v0.2-acceptance-probes/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs`](../../design/archive/v0.2-acceptance-probes/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs)（说明见 [`README.md`](../../design/archive/v0.2-acceptance-probes/2026-11-27_g41_literal_natural_type_step0/README.md)），仓库根执行 `node docs/design/archive/v0.2-acceptance-probes/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs` 可一键复现以下全 127 格实测。

### 1.1 起草探针全量重测（`docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/`，32 支）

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
| **`null`** | `OK`（漏报）→ **`E0312`** | OK（不变） | `E0345` → **`E0312,E0345`**（`core/01 §1.1` + `§1.4` 第 1、3 条） | `OK`（漏报）→ **`E0312`** | `OK`（漏报）→ **`E0312`** | `OK`（漏报）→ **`E0312`** | `OK`（漏报）→ **`E0312`** | `E0345`（`D122` 不可推 `T`，不变） | OK（不变） | OK（不变） |
| **`empty` (`[]`)** | `CRASH` → **`E0312`** | OK（不变） | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | `CRASH` → **`E0312`** | **`E0345`**（`core/01 §1.4` 第 4 条，同 `D122`） | OK（不变） | OK（不变） |
| **`tuple` (`(1, 2)`)** | OK（不变） | OK（不变） | `E0345` → **`E0339`**（`next/01 §1.2` 第 1、3 条） | OK（不变） | `CRASH` → **OK** | `CRASH` → **`E0345`**（元组不可迭代） | `CRASH` → **`E0515`**（元组不满足 `Int`） | `E0345` → **OK** | OK（不变） | OK（不变） |
| **`array` (`[1, 2]`)** | OK（不变） | `E0345` → **OK** | `E0339,E0345` → **`E0339`**（`next/01 §1.2` 第 1、3 条） | OK（不变） | OK（不变） | OK（不变） | `E0515`（不变） | OK（不变） | OK（不变） | OK（不变） |
| **`nested` (`[(1, 2)]`)** | `CRASH` → **OK** | `E0345` → **OK** | `E0345` → **`E0339`**（`next/01 §1.2` 第 1、3 条） | OK（不变） | `CRASH` → **OK** | `CRASH` → **OK** | `CRASH` → **`E0515`**（数组不满足 `Int`） | `E0345` → **OK** | OK（不变） | OK（不变） |

> 注（Q1 补充 #3，全表已去除全部“或”字、定死单一规范诊断码）：
> - `null` 算术 `(null + null) == null` 锁定 **`E0312,E0345`**：`null` 无自然型按 `core/01 §1.1` 报 `E0312`，且 `+` 两侧无公共数值类型按 `core/01 §1.4` 第 1、3 条报 `E0345`；
> - 元组 / 数组 / 嵌套数组算术 `(1, 2) + (1, 2)`、`[1, 2] + [1, 2]`、`[(1, 2)] + [(1, 2)]` 锁定单码 **`E0339`**：容器字面量经自然型兜底为 `(i64, i64)` / `[2]i64` / `[1](i64, i64)` 后，按 `next/01 §1.2` 第 1 条第三类与第 3 条（`D204` `builtinLacksOperator`，同现行 `E0339-N103` / `E0345-N206`）单报 `E0339`，不叠报 `E0345`；
> - 空数组泛型实参 `eqq([], [])` 锁定单码 **`E0345`**：与 `eqq(null, null)` 同属 `core/01 §1.4` 第 4 条 / `D122`（全部实参无自然型、无法推出泛型类型形参 `T`）。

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
  - **唯一兜底入口：`compiler/src/verify/decl_check/synth.ts`（第 4 层）导出 `resolveExprType(dc, e, env, opts)`**（实施落位注记：第 0 步初稿拟置于第 3 层 `literals.ts`，实施核对 `decl_split_manifest.ts` 分层 DAG 发现 `resolveExprType` 需调用第 4 层 `synth` / `commonType`，迁至 `synth.ts` 可在**零新增上行边**的前提下保持 `literals.ts` 为纯叶工具、`inferLiteralTargetType` 仅由 `synth.ts` 唯一导入），接受 `{ hint?: TypeExpr | null; peer?: Expr | null; allowFallback: boolean; depth?: number }`：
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
- **`expected_new_accept`**：**10 个**——9 个落在 `docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/`（标量比较 3、`D288` 窄整型数组/嵌套 3、`D295` 崩溃 2、泛型全字面量元组 1），以及实施期全仓 `impact_scan` 实测补录的 1 个历史探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d03_methods.jn`（`return (1, 2).eq((1, 2))`，基线因方法接收者只认标量报 `E0348`，本单设计卡 §2.2 #5 将方法接收者 `bt0` 收口至 `resolveExprType` 后按目标规则接受；第 0 步仅按 `E0312` / `TyCoverageError` 检索故未预先命中，详见文末“需留意事项”）。
- **`expected_other_change`**：**38 个**（`compiler/tests/` 3 个 [含 `E0312-N2.jn` 列号从 `(` 精准移至 `null`]、`docs/tests/` 11 个 [8 个历史探针去掉多余 `E0312` + `a_oob.jn` 去多余 `E0345` + `empty_arr.jn` 崩溃转 `E0312` + `null_t.jn` 列号移至 `null`]、只读归档 `library/archive/v2.0_std/` 24 个既有报错文件去掉其中 `E0312`）。
- 注：`E0312-N1.jn` 与 `E0311-N20.jn` 已在实施阶段翻转/更新文件内容，`impact_scan` 按 sha256 不同自动跳过，不计入差异；`--allow-vnext` 下的实际差异集合与默认门禁**完全一致**（均为 `newReject 0 / newAccept 10 / otherChange 38`）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d03_methods.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/a_narrow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/a_narrow_r.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/generic_noexp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/match_t.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/nest_at.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/nest_narrow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/s_flt_eq.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/s_int_eq.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/s_int_lt.jn"
  ],
  "expected_other_change": [
    "compiler/tests/lexer/corpus/mvp_sample.jn",
    "compiler/tests/parser/corpus/full_constructs.jn",
    "compiler/tests/spec_corpus/E0312/E0312-N2.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a2_loop_drop.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a3_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/e312_a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/e312_b.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/e312_d.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_paired_minors_acceptance_probes/q05_both_parse_err/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-20_p32_1_acceptance_probes/q08_mix_in_param.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/a_oob.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/empty_arr.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/null_t.jn",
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

已裁定完结（用户 2026-11-26 批前审阅确认口径 (a) 与不另写提案；第 0 步复核期间经决策单 [`T-20261126-g41-literal-natural-type_Q1.md`](../../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q1.md) 选定 **Q1 = A** 放行进入编码）。

### Q1 补充 #1：既有合法程序“抢先取 `i64` → 改取已定型对侧类型”完整盘点

第 0 步初稿曾误称“② 不会改变既有合法程序的定型结果”，现按 Q1 = A 补充要求更正并逐处列清全部会改变既有可编译程序静态定型结果（及 `jrt` 溢出位宽）的触点：

| # | 位置（基线 `580e16bc`） | 触发写法（`x: i32` / `i8` / `i16` / `u8` / `u16` / `u32`） | 基线定型（抢先默认） | 改后定型（先约束、后自然型） | 运行期（`jrt`）行为变化 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `synth.ts` `synthShell`（`if` / `match` 分支合流） | `if c { 1 } else { x }` / `match k { 0 -> 1, _ -> x }`（无外层期望、`x: i32` 等可无损拓宽进 `i64` 的有符号窄整型，如作 `(if c { 1 } else { x }) + y` 或 `id(if c { 1 } else { x })`） | 臂 1 抢先取 `i64`，与 `x: i32` 公共拓宽得 **`i64`** | 忽略无约束字面量臂，先取已定型臂 `x` 得 **`i32`**（左右分支顺序完全对称） | 后续算术（如 `+ 1` 当 `x = 2147483647`）改按 `i32` 检查溢出触发 `INTEGER_OVERFLOW`，不再按 `i64` 静默通过 |
| 2 | `call_sig.ts` 未传 `argHard` 的泛型调用位（实例方法 / `dyn` 方法 / trait 约束方法 / 关联函数 / 变体构造 / 类型集方法） | `s.mx(1, x)`（`fn mx<T>(a: T, b: T) -> T`，无外层期望、`x: i32` 等可无损拓宽进 `i64` 的窄整型） | 实参 1 抢先取 `i64` 锁定 `T = i64`，与 `s.mx(x, 1)`（`T = i32`）不对称 | 两阶段 `instantiateSig` 阶段 3a 先由硬实参 `x` 绑定 **`T = i32`**，`s.mx(1, x)` 与 `s.mx(x, 1)` 均得 `i32` | 返回值按 `i32` 定型，对返回值做 `+ 1` 当 `x = 2147483647` 时两种实参顺序一致触发 `INTEGER_OVERFLOW` |
| 3 | `synth.ts` `synthRaw` `ArrayLitExpr` | `[1, x]`（无外层期望、`x: i32` 等可拓宽进 `i64` 的窄整型，如 `id([1, x])` 或 `[1, x][1] + 1`） | 首元素 `1` 无条件取 `i64`，整体定型 **`[2]i64`**，与 `[x, 1]`（`[2]i32`）不对称 | 仅按有约束兄弟元素合流，整体定型 **`[2]i32`**，`[1, x]` 与 `[x, 1]` 顺序完全对称 | 元素 `[1, x][1]` 改按 `i32` 读出，`+ 1` 当 `x = 2147483647` 时两种元素顺序一致触发 `INTEGER_OVERFLOW` |
| 4 | `check.ts` `ForStmt` 区间端点 | `for i in 0..n`（无循环变量标注、`n: i32` / `i16` / `i8`） | `synth(0)` 失败后抢先调 `inferLiteralTargetType(0)` 得 **`i64`**（与 `n..10` 取 `i32` 不对称） | 严格按 `标注 > synth(left) > synth(right) > 兜底`，定型 **`i32`**（且 `n: u8` 不再误报 `E0345`） | 循环变量 `i` 类型由 `i64` 变为与 `n` 同型（`i32` 等）；若循环体内把 `i` 与 `i32` 做算术则按 `i32` 位宽求值 |
| 5 | `synth.ts` `synthShell` 空合并 `??` | `opt ?? 1`（`opt: i32?` 在无外层期望且左端未定型时；若 `opt` 已定型则基线已先取 `i32`，仅当左端为含无约束字面量的可空表达式时受影响） | 基线右端 `1` 抢先取 `i64` | 仅当左端已定型取其内层型，全无约束才由 `resolveExprType` 兜底 `i64` | 与左侧真实可空内层型一致，消除抢先 `i64` 拓宽 |

- 上述 5 类均属**消除基线抢先默认造成的顺序不对称与规范违背**；经 Q1 = A 用户拍板接受为按规范收口的行为变化，且已在 `compiler/tests/runtime/exec_tests.ts` 第 #99 项加配成对 `i32` 溢出/求值验证（详见下文 Q1 补充 #2），全仓现行语料/`library/`/`benchmarks/` 的 `jrt` 差分实测 **0 分歧**（详见下文 Q1 补充 #4）。
- 其余三条交接单停单条件均未触发：① 规范卷与 K0 公理语料无依赖无约束 `E0312` 的推演结论；③ 现行 `library/` 与 `benchmarks/` 零变化；④ 唯一入口 `resolveExprType` 收口在 `synth.ts`（第 4 层），无需重构定型主流程。

---

## 实施与验证记录（`IMPLEMENTING`）

### 4.1 做了什么（提交清单与修法性质）

| 提交 | 说明 |
| :--- | :--- |
| `574f26fd` | 第 0 步：现状矩阵复测脚本、正反例表、结构设计卡与 `impact-predict` |
| `6b9baa9f` | 第 0 步探针 `run_matrix.mjs` 脚本修正 |
| `4d72d0e6` | 规范 + 生成物 + 编译器唯一入口 `resolveExprType` + 语料 + `exec_tests` #99 + E28/E39 矩阵 + 台账 `G-41`/`D288`/`D295` + 批次 fuzz 种子 `311762007` |
| `f471857c` | 恢复被覆写的 P-29 `E0339-N182..N184.jn`，将本单新增 3 条 `E0339` 反例顺延改号为 `E0339-N188..N190.jn` 并更新 `regression_catalog.md` |

- **修法性质逐项标注（SOP §4.1）：** 全部为**根本解决**，零临时补丁、零新增平行状态表、零新增模块级可变状态：
  1. **`G-41` 规范与生成物同批切换（根本解决）**：修订 `core/01_types.md`、`next/00_syntax_and_control_flow.md`、`next/08_diagnostics_registry.md`、`surface/01_syntax_control_flow.md`、`surface/02_modules_and_blueprint.md`，运行 `grammar-sync` 与 `diag-sync`，四套 `*-check` 零漂移。
  2. **唯一纯读兜底入口 `resolveExprType`（根本解决）**：在 `compiler/src/verify/decl_check/synth.ts:303`（第 4 层）收口唯一兜底逻辑（顶层包 `probeBegin()`/`probeEnd()`，零 `e.ty` 写、零诊断、零新增 `decl_split_manifest.ts` 上行边）；删除 `literals.ts` 的 `literalNaturalType`（仅留叶函数 `inferLiteralTargetType` 供 `synth.ts` 调用），整函删除 `check.ts` 的 `resolveCmpTupleOperand`。
  3. **`D288` 窄整型对侧定向与顺序无关性（根本解决）**：`synth.ts:661` `synthRaw`（`ArrayLitExpr`、`..`/`..=`、`ConstructExpr`）与 `synth.ts:584` `synthShell` 全面改为“纯约束优先、不抢先默认”；`operators.ts:102` `instantiateSig`（及 `memberCallSig:272` 转发）拆分为两阶段合一（3a 纯约束实参 → 3′ `liftedWant` → 3b `fallbackArgTys`）；`call_sig.ts:64` `callArgTys` 统一全部 11 处泛型调用；`check.ts:449` `resolveBinaryOperands` 统一二元运算两阶段求解，`check.ts:508` `checkBinaryCompat` 越界返回 `"badLit"` 消除 `E0313+E0345` 叠报。
  4. **`D295` 容器覆盖崩溃与无约束 `null`/`[]`（根本解决）**：`check.ts:472` `checkLitContainer` 与 `check.ts:1716` 删除 `wants[i] ?? OPAQUE` 静默跳过，改为经 `resolveExprType(..., allowFallback: true)` 定型或向子元素下推 `null` 精确报 `E0312`；`check.ts:774` `NullExpr` 在 `expected === null` 时统一报 `E0312`；`unprovable.ts:180–183` 区分 `scalarLiteralOnly`/`literalValued` 防止 `[1, 2]` 进标量槽漏报 `E0345`；提取 `resolveBinaryOperands` / `checkLitContainer` 保持 `checkRulesAt` 栈帧紧凑以稳过 E38 `add500`。

### 4.2 先红后绿（G2 跑红实测）

在 `4d72d0e6` 实现前，先将新用例写入基线代码运行实测跑红：
- `spec_corpus`：**19 条跑红**（翻转后的 `E0312-P5`、`E0311-N20`、`E0312-N3..N10`、`E0312-P6..P9`、`E0313-N15..N17` 及新增反例，含 `TyCoverageError` 崩溃、缺 `E0312`、多 `E0345`）；
- `compiler/tests/runtime/exec_tests.ts` #99（Q1 补充 #2 成对 `i32` 溢出探针）：基线上 `if_lr_ovf` / `arr_lr_ovf` / `meth_lr_ovf` 按 `i64` 静默通过而非 `INTEGER_OVERFLOW`，实测跑红；
- `compiler/tools/soundness_matrix.ts` 新增 18 格 `CMP/lit_*`：基线上触发 `TyCoverageError` / `E0345` 异常跑红。

### 4.3 失败关闭防线逐项落位核对（FC-1 ～ FC-12）

| 编号 | 落位（`file:line`） | 验证用例 / 门禁 |
| :---: | :--- | :--- |
| **FC-1** | `check.ts:747`（`LiteralExpr`）、`synth.ts:303`（`resolveExprType`） | `E0312-P5`、`E0313-N17`、`E0313-N18`、E28 `CMP/lit_*` |
| **FC-2** | `check.ts:747` 旁 `UnaryExpr(-N)`、`synth.ts:303` | `E0312-P9`（`eqq(-1, -1)`）、既有 `E0313` 负字面量语料 |
| **FC-3** | `check.ts:774`（`NullExpr`）、`check.ts:508`（`checkBinaryCompat` `"badNull"`） | `E0312-N2`、`E0312-N4`、`E0312-N5`、`E0312-N8`、`E0312-N9` |
| **FC-4** | `check.ts:472`（`checkLitContainer`）、`check.ts:1716`、`synth.ts:661` | `E0312-N3`、`E0312-N6`、`E0312-N7`、`E0312-N10`、`E0312-P8`、`E0313-N15` |
| **FC-5** | `check.ts:472`、`check.ts:1716`、`synth.ts:303` | `E0312-P6`、`E0312-P8`、`E0313-N16`、`E0339-N188`～`N190` |
| **FC-6** | `check.ts:449`（`resolveBinaryOperands`）、`check.ts:508`、`check.ts:873` | `E0312-P5`～`P8`、`E0313-N18`、E28 `CMP/lit_*`、E33 `R5` |
| **FC-7** | `synth.ts:584`（`synthShell`）、`check.ts:1756`（`checkShellRules`）、`patterns.ts:480` | `E0312-P7`、`E0312-N8`、`E0312-N9`、`exec_tests.ts` #99 |
| **FC-8** | `check.ts:861`（`IsTestExpr`） | `E0312-P7`、`run_matrix.mjs` |
| **FC-9** | `check.ts:2251`（`ForStmt`）、`synth.ts:661` | `E0312-P7`、`E0312-N10`、`run_matrix.mjs`（`for i in 0..n`、`for x in [(1, 2)]`） |
| **FC-10** | `operators.ts:102,272`、`call_sig.ts:64,119..1286`、`check.ts:1130,1290` | `E0312-P9`、`exec_tests.ts` #99、E39 73/73、`run_matrix.mjs` |
| **FC-11** | `check.ts:1600`（`IndexExpr`）、`check.ts:1659`（`FieldExpr`）、`member_access.ts:99,354`、`patterns.ts:596` | `E0311-N20`、`E0311-N21`、`E0312-P7`、`d03_methods.jn` |
| **FC-12** | `ty_coverage.ts`、`unprovable.ts:180–183`、`probe_guard.ts` | E23/E24/E34/E36/E37/E38/E40 全绿 |

### 4.4 实测验证结果（提交态 `f471857c`）

#### （1）全量回归与目录校验（`cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`）
- **`regress.ts`：41 / 41 项通过**（耗时 123.7s）：
  - 四套 `*-check`：E1 `grammar-check` 零漂移；E2 `diag-check` 141 码 / 28 别名 / 25 panic 名一致；E3 `attr-check` 11 属性一致；E26 `builtin-check` 56 类 / 3 错误 / 50 常量 / 352 方法一致。
  - 核心语料与执行：E14 74 条（run 41/41）；E15 220 条（D1 22、D2 0、D3 20、D3f 35、D4 68、D5 75）；**E16 2445 条（run 2416/2416、gap 25、known 4，覆盖 125/125 码）**；E19 `tsc` **0 错误**；**E20 参考执行 99 passed**（含新增 #99）。
  - 健全性与矩阵：E23 接受干净 491 / 未验证 194 / **健全性缺陷 0（内存）/ 0（类型）**；E24 seed 1×1000 接受 122 / **健全性缺陷 0 / 0**；E27 1206 格 0 异常；**E28 3340 格（+18 格 `CMP/lit_*`）0 异常**；E29 960 格 0 异常；E32 3143/3143；E33 1145/1145（0 不符）；E34 2529 单元 0 capability 跳过；**E36 7030 单元 622,196 次求值 0 冲突**；E37 15/15 一致；E38 3/3 阈值内；**E39 73/73（+2 格，同构 70、预期分歧 3、不符 0）**；E40 0 绕过；E41 74/74。
- **`regress.ts --catalog`**：出处 **309** 个 ID，清单 **309** 个 ID，**完全一致**。

#### （2）批次新种子 Fuzz（`node tools/fuzz.ts --n 3000 --seed 311762007 --show 0`）
- 种子 `311762007` 已从并追加登记到 [`docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json`](../../orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json)（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`。
- 实测：接受 351（干净 254、未验证 97，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 1744（违例 218、illtyped 482、内存规则无违例 161、内存规则未验证 125、非内存规则 758）；疑似误拒率 48.2%（161 / 334）；225,350 步；R5b 0。

#### （3）第 0 步 127 格矩阵复测（`node docs/design/archive/v0.2-acceptance-probes/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs`）
- **127 / 127 格全部精准命中锁定目标**（32 支起草探针全对 + 70 格正交矩阵全对，零“或”字歧义 + 25 项嵌套/无自然型/越界/顺序无关边界全对；零 `TyCoverageError`）。

#### （4）Q1 补充 #2：成对 `jrt` 窄整型溢出 / 求值验证（`compiler/tests/runtime/exec_tests.ts:4097` #99）
- 成对覆盖 `if c { 1 } else { x }` vs `if c { x } else { 1 }`、`[1, x][1]` vs `[x, 1][0]`、`s.mx(1, x)` vs `s.mx(x, 1)`（`x: i32`）：
  - 正常值 `x = 10` → 全部精确返回 `11`（`pass`）；
  - 边界值 `x = 2147483647` 再 `+ 1` → 两种顺序全部触发 `fault: INTEGER_OVERFLOW`（证明定型为 `i32` 而非抢先 `i64`）；
  - 撤回变异 M2 击杀 `arr_lr_ovf`，M4 同时击杀 `E0312-P9` 与 #99。

#### （5）Q1 补充 #4：全仓双接受程序 `jrt` 前后运行差分（对照 `origin/develop` `580e16bc`）

| 语料集合 | 共有文件 | 两边均接受单元 | 对比执行次数（函数变体 / 测试） | 装载错误 | 运行 / 返回值分歧 |
| :--- | --: | --: | --: | --: | --: |
| `compiler/tests/spec_corpus/`（E16） | 2425 | 650 | 6,847 | 0 | **0** |
| `docs/design/specs/tests/35_k0_axiom_examples.md`（E14） | 74 | 20 | 112 | 0 | **0** |
| `benchmarks/seed_10/`（E13） | 10 | 10 | 55 | 0 | **0** |
| `library/`（非归档） | 8 | 8 | 83 | 0 | **0** |
| `benchmarks/`（其余） | 15 | 0 | 0 | 0 | **0** |
| **合计** | **2532** | **688** | **7,097** | **0** | **0** |

#### （6）撤回变异（5 刀，导出副本 `/tmp/jenny_g4_g41` 逐刀单独验证）

| 变异 | 撤回内容 | 实测转红结果 |
| :-: | :--- | :--- |
| **M1** | 禁用 `resolveExprType` 阶段 2 自然型兜底 | `spec_corpus` 转红（`E0106-P4`/`E0114-P1` 等多 `E0345`，`E0112-N21` 抛 `TyCoverageError`）；E28 抛 `TyCoverageError` |
| **M2** | `synthRaw` `ArrayLitExpr` 恢复无条件 `inferLiteralTargetType` | `spec_corpus` 红 3 条（`E0312-P8`/`P9` 多 `E0345`、`E0313-N15` 缺 `E0313` 多 `E0345`）；`exec_tests` #99 `arr_lr_ovf` 未溢出红；E28 `CMP/lit_*` 新异常 4 |
| **M3** | 禁用 `resolveExprType` `ArrayLitExpr` 兜底（模拟仅特判元组） | `spec_corpus` 红 6 条（`E0312-P6`/`P7`/`P9`、`E0339-N188`/`N189` [改号前 `N182`/`N183`]、`E0345-N63` 崩溃或错码）；E28 抛 `TyCoverageError` |
| **M4** | `synthShell` 与 `instantiateSig` 恢复抢先自然型 | `spec_corpus` 红 `E0312-P9`（多 `E0345`）；`exec_tests` #99 报 3 个 `E0345_TYPE_MISMATCH` 转红 |
| **M5** | 给 `NullExpr` / 空 `ArrayLitExpr` 赋予自然型 | `spec_corpus` 红 6 条（`E0312-N2`/`N3`/`N4`/`N5`/`N6`/`N10` 缺 `E0312`）；E28 新异常 2 |

#### （7）`patch_census` 双目录对比（对 `merge-base 580e16bc`）
- 合计：**S 52（+1）/ F 22（+1）/ T 7（0）/ R 288（-10）/ W 112（+1）/ K 38（0）/ G 9（0）**
- 逐项说明：
  - `verify/decl_check/synth.ts`：S +1 / F +1 / W +1 均来自新增唯一递归入口 `resolveExprType`（合法的 AST 递归入口函数及其显式深度护栏 `depth > 32`）；R -2 为删去旧补丁注释；
  - `verify/decl_check/check.ts`：R -5（整函删 `resolveCmpTupleOperand` 及散落 `D164` 补丁）；
  - `verify/decl_check/literals.ts`：R -3（删 `literalNaturalType` 及旧补丁）。
  - 总体旧轮次补丁标记净减 **-10**，`T` / `K` / `G` 零增。

#### （8）`impact_scan` 实测（对照 `merge-base 580e16bc`，默认门禁与 `--allow-vnext`）
- **默认门禁与 `--allow-vnext` 结果完全一致**：可比文件 5,708 个，`same` **5,660**、`newReject` **0**、`newAccept` **10**、`otherChange` **38**；现行 `library/` 与 `benchmarks/` **0 变化**。
- 与更新后的 `impact-predict` **100% 精确一致**（预测外差异 **0**）：`newAccept` 10 项为 9 支 `2026-11-26_g41_drafting_probes` + 1 支 `2026-11-17_p29_probes/cases/d03_methods.jn`（方法接收者 `(1, 2).eq((1, 2))` 按设计卡 §2.2 #5 从 `E0348` 转为合法接受）；`otherChange` 38 项全部命中第 0 步清单。

---

## 返工轮记录（验收发现 F1 / F2，提交 `02d8fdfa`）

- **背景：** 独立验收报告 [`docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md`](../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md) 确认 `G-41` / `D288` / `D295` 主体修法为根本、Q1 选 A 已落实、H01–H05 全过、新种子 `311762009` 健全性缺陷 0/0（Q2 选 A 的基线既有缺陷已由验收线登记为 `D304` / `D305`，本轮未重复登记）；提出两项范围内返工：**F1**（无约束整数与浮点字面量混合时顺序相关）与 **F2**（`instantiateSig` 第 3b 步 `argLitOnly` 分轮漏测）。

### 5.1 做了什么与修法性质

| 项 | 修法性质 | 改动位置与根治说明 |
| :-: | :-: | :--- |
| **F1** | **根本解决** | 在 `compiler/src/verify/decl_check/compat.ts`（第 3 层 `MODULE_LAYER[8]`，零新增上行边）提取对称合并入口 `joinCompatTy` 与 `joinLitFallbackTy`：常规无损拓宽优先；两个无约束自然型兜底候选为 `i64` 与 `f64` 混合时按 `core/01 §1.1` 第 2、4 条统一收口为 `f64`（元组、定长数组逐分量/逐元素递归）。同步收口全部候选收集位：① 比较与二元运算 `check.ts` `resolveBinaryOperands`（双侧无约束时独立求解再经 `joinLitFallbackTy` 合并，消除先锁左侧）；② 算术/位/区间 `synth.ts` `resolveExprTypeInner`（含 `if`/`match` Pass 2、`ArrayLitExpr` Pass 2、`BinaryExpr`、`..`/`..=`）及 `check.ts` `BinaryExpr`/`ForStmt` 区间端点；③ 泛型实参回退 `operators.ts` `instantiateSig` 第 3b 步（去掉命中首实参 `break`，同轮收集全部候选合并）；④ 泛型结构体与记录变体构造字段回退收口为 `synth.ts` 唯一辅助 `inferCtorFieldArg`（由 `synthRaw` 与 `check.ts` `ctorArgs` 共用，先全量合并约束字段，再分轮收集兜底字段合并）。同时顺带消除 `[1, 2.5] == [2.5, 1]` 的 `TyCoverageError` 与 `(if c { 1 } else { 2.5 }) == 1` 的误报 `E0313`。有硬约束 `x: i64` 时仍在约束阶段锁定 `i64`、不触及 `joinLitFallbackTy`，`x < 2.5` / `2.5 > x` 两序均照旧报 `E0313`。 |
| **F1 语料** | **语料补齐** | 改写 `H06_mixed_int_float_order/` 全部 6 对写法为 `jrt` 真跑断言正例：[`E0312-P10.jn`](../../../compiler/tests/spec_corpus/E0312/E0312-P10.jn)（`cmp`、`ar`、`nest`、`if` 及 `(if c { 1 } else { 2.5 }) == 1` 反向对，无豁免纯 `run`）与 [`E0312-P11.jn`](../../../compiler/tests/spec_corpus/E0312/E0312-P11.jn)（`gen`、`con` 及 `id2([1, 2.5], [2.5, 1])`）；补反例 [`E0339-N191.jn`](../../../compiler/tests/spec_corpus/E0339/E0339-N191.jn)（`[1, 2.5] == [2.5, 1]` 单报 `E0339` 不崩溃）。 |
| **F2 语料** | **漏测补锁** | 改写 `H07_generic_partial_tuple_order.jn` 为成对真跑正例 [`E0312-P12.jn`](../../../compiler/tests/spec_corpus/E0312/E0312-P12.jn)（`eqq((2, 3), (1, x))` 与 `eqq((1, x), (2, 3))` 及其真/假返回值断言，`x: u8`），锁住 `instantiateSig` 3b 的 `argLitOnly` 分轮。 |

### 5.2 先红后绿（G2 跑红实测）

在 `02d8fdfa` 实现前先跑 4 条新语料：`E0312-P10` 报 `E0313` 失败，`E0312-P11` 报 `E0345, E0313` 失败，`E0339-N191` 抛 `TyCoverageError` 崩溃失败；`E0312-P12` 为 F2 漏测锁（下表 `F2-M1` 证实撤回即红）。

### 5.3 返工提交态实测（`02d8fdfa`）

- **`cd compiler && node tools/regress.ts`：41 / 41 项通过**（耗时 123.4s）：
  - E1–E3、E26 四套 `*-check` 零漂移（E2 144 码 / 28 别名 / 26 panic 名）；
  - **E16 2449 条（run 2420/2420 通过、gap 25、known 4，覆盖 125/125 码）**；E19 `tsc` 0 错；E20 99 passed；
  - E23 接受干净 492 / 未验证 196 / **健全性缺陷 0（内存）/ 0（类型）**；E24 接受 114 / **健全性缺陷 0 / 0**；
  - E28 3340 格 0 异常；E34 2533 单元 0 capability 跳过；E36 7034 单元 622,577 次求值 **0 冲突**；E37 15/15；E39 73/73；E40 0 绕过；E41 74/74。
- **`node tools/regress.ts --catalog`**：出处 **309** 个 ID，清单 **309** 个 ID，**一致**。
- **`H06_mixed_int_float_order/` 12 支与 `H07` 实测**：12 / 12 全部 `accepted []`；`E0312-P10`/`P11`/`P12` 全部非泛型函数在 `jrt` 下 `pass`；`run_matrix.mjs` 127 / 127 保持全过；边界对称核验 `x < 2.5` / `2.5 > x`、`id2(x, 2.5)` / `id2(2.5, x)`、`P { a: x, b: 2.5 }` / 反序、`9007199254740993 < 2.5` / 反序（均 `E0313`）、`1 & 2.5` / `2.5 & 1`（均 `E0339`）、`null == 1` / `1 == null`（均 `E0345`）、`E.R { a: 1, b: 2.5 }` / 反序（均接受）全部对称。

### 5.4 F1 / F2 撤回变异（导出副本 `/tmp/jenny_rework_mut`，逐刀单独验证）

| 变异 | 撤回内容 | 实测转红结果 |
| :-: | :--- | :--- |
| **F1-M1** | 禁用 `compat.ts` `joinLitFallbackTy` 中的 `i64 + f64 → f64` 规则 | `E0312-P10` 红（多 `E0313`）、`E0312-P11` 红（多 `E0345, E0313`）、`E0339-N191` 红（抛 `TyCoverageError`） |
| **F1-M2** | `check.ts` `resolveBinaryOperands` 恢复左优先回退 | `E0312-P10` 红（多 `E0313`） |
| **F1-M3** | `operators.ts` `instantiateSig` 第 3b 步恢复命中首实参 `break` | `E0312-P11` 红（多 `E0313`） |
| **F1-M4** | `synth.ts` `inferCtorFieldArg` 恢复命中首字段 `break` | `E0312-P11` 红（多 `E0345, E0313`） |
| **F2-M1** | `operators.ts` `instantiateSig` 第 3b 步撤回 `argLitOnly` 分轮（单轮无先后） | `E0312-P12` 红（多 `E0345`） |

---

## 返工轮 2 结构说明与记录（Q3 = A：根治 S1、S2、C1）

### 6.1 一页结构说明（先设计后编码，回应 Q3 选 A 必核三问）

针对复核轮 2 暴露的 S1（`if` 异族字面量臂在比较操作数里逃过校验）、S2（`joinLitFallbackTy` 按类型名把已定型 `i64` 元组分量静默并成 `f64`）与 C1（异族数组字面量兜底失败后无人报错致 `TyCoverageError`），本轮将“兜底合并”升级为**来源感知的代数格**，并收口全部失败关闭归责点：

1. **兜底合并的输入（`FlexType = { ty: TypeExpr; mask: FlexMask }`，落位 `compat.ts` 第 3 层，零上行边）**：
   - 取消仅凭 `TypeExpr` 名字猜测来源的做法，改为 `resolveExprTypeFlex(dc, e, env, opts): FlexType | null` 在一次遍历里同步产出类型与递归来源掩码 `FlexMask`（`resolveExprType` 退化为 `resolveExprTypeFlex(...)?.ty ?? null` 单行薄包装，不增平行状态表、不增 AST 字段）：
     - `"flexInt"`：整棵子表达式由无约束整数字面量决定（标量整数字面量、直接一元 `-`、全无约束整数算术 `+ - * / %`、全 `flexInt` 臂的 `if`/`match`），按 `core/01 §1.1` 第 4 条可适配任意整型或浮点型；
     - `"flexFloat"`：整棵子表达式由无约束浮点字面量决定（标量浮点字面量、直接一元 `-`、含 `flexFloat` 的无约束算术/分支），只可适配浮点型（`f32` / `f64`），**绝不**适配任何整型；
     - `"fixed"`：所有经 `synth` 得出的已定型表达式（变量 `x: i64`、调用、构造、字段/下标）、`bool`/`char`/`string` 字面量、按 `hint` 已定向的字面量、以及按位运算结果；
     - `{ kind: "tuple", items: FlexMask[] }` / `{ kind: "array", elem: FlexMask }`：逐分量 / 逐元素保留每个子位的精确来源（如 `(x, 1)` 产出 `((i64, i64), tuple ["fixed", "flexInt"])`，`(2.5, 2)` 产出 `((f64, i64), tuple ["flexFloat", "flexInt"])`）。
2. **来源感知对称合并规则（`joinFlexFallbackTy(dc, a, b): FlexType | null`，严格交换律、结合律）**：
   - `flexInt` + 另一侧为数值标量（`INT_RANGES` 或 `FLOATS`）→ 取另一侧类型与掩码（`flexInt + flexFloat(f64) → (f64, flexFloat)` 守住 F1；`flexInt + fixed(u8) → (u8, fixed)` 统一吸收 F2 并取代 `instantiateSig` 的冗余 `argLitOnly` 双轮；`flexInt + fixed(bool/literal/struct) → null`）；
   - `flexFloat` + 另一侧为浮点标量（`FLOATS`）→ 取另一侧类型与掩码；**`flexFloat` + `fixed(i64)` → `null`**（从根上消灭 S2，绝不把已定型 `i64` 并入 `f64`）；
   - 同长 `TypeTuple` / 同长 `TypeArray`：逐分量 / 逐元素递归调用 `joinFlexFallbackTy`，任一位返回 `null` 则整体返回 `null`；
   - 双侧均 `"fixed"` 或其余名义/引用/可空类型：仅走 `joinCompatTy`（常规无损拓宽）。
   - 全部 5 处兜底合并消费点（`check.ts` `resolveBinaryOperands`、`synth.ts` `resolveExprTypeInner` [壳 Pass 2 / `BinaryExpr` / `ArrayLitExpr` Pass 2 / `..`]、`check.ts` `ForStmt`、`operators.ts` `instantiateSig` 3b、`synth.ts` `inferCtorFieldArg`）统一消费 `FlexType` 与 `joinFlexFallbackTy`。
3. **兜底失败时的明确报错归责（失败关闭契约，根治 S1 + S2 报错 + C1）**：
   - **叶子字面量（关闭 S1 与浮点→非数值孪生洞）**：`literals.ts:193` `literalCompatCo` 将 `case "float"` 从无条件 `OK` 收紧为 `yes(isInt || isFloat)`（浮点进整型仍报 `E0313`，进 `bool`/`char`/`str`/`String`/结构体报 `E0345`）；`check.ts` `checkRulesAt` 的 `LiteralExpr`（含 `int`/`float`）与 `UnaryExpr(-N)` 统一在 `expected !== null && !literalCompat(dc, expected, fam)` 时报 `E0345`（同 span 去重）。
   - **控制流壳（关闭 S1 全臂形态 + S2 `if` 分支报错）**：`checkShellRules` 在 `!unified` 时分两类闭合——① 若有非空非 `OPAQUE` 非 `void` 的 `armWant`（如比较操作数传下来的 `bool`），对值臂改走 `checkNode(dc, armExpr, armWant, useEnv, ...)` 同步校验臂兼容（覆盖 `1`、`1 + 2`、`(1, 2)` 等全部臂形态）；② 若 `expected === null` 且 `if`/`match` 全部非发散臂均为值表达式但 `resolveExprTypeFlex(..., allowFallback: true) === null`，逐臂检查：若每臂均可独立定型则说明臂间类型不兼容（如 `if c { (x, 1) } else { (2.5, 2) }`、`(if c { 1 } else { true }) == (if c { 1 } else { true })`），由 `checkShellRules` 在壳上直接报 **`E0345`**；若有臂自身定不出（如 `null` / `[]`），下推 `null` 由子叶报 `E0312`。
   - **数组与元组容器（关闭 C1 + S2 数组报错）**：`checkLitContainer` 在三类失败点闭合——① 非空 `ArrayLitExpr` 当 `eff === null` 时，若所有元素各自经 `resolveExprTypeFlex(..., allowFallback: true)` 均有解，说明元素间类型不兼容（如 `[1, true]`、`[(1, 2.5), (true, 1)]`、`[(x, 1), (2.5, 2)]`），由 `checkLitContainer` 在首个冲突元素上报 **`E0345`**（不再无报错留空 `e.ty` 触发 `TyCoverageError`）；若有元素自身定不出（如 `[null]`、`[[]]`），下推 `null` 由子叶报 `E0312`；② 当 `expected !== null && expected !== OPAQUE && eff !== null && !shaped` 且 `!compat(dc, expected, eff)` 时报 `E0345`；③ 元素存在非空非 `OPAQUE` 目标 `w` 时改走 `checkNode(dc, it, w, env, ...)`，既关闭 `a == [1, 2]`（`a: [2]bool`）与 `t == (1, true)`（`t: (bool, bool)`），又为 S2 提供第二层防线。

### 6.2 做了什么、先红后绿与提交态实测（提交 `b13d56a8`）

- **修法性质：** 全部为**根本解决**（零临时补丁、零新增状态表、零新增上行边），用单一的来源感知格 `FlexMask` + `joinFlexFallbackTy` 同时根治 S2、保持 F1 并取代 `instantiateSig` 3b 原有的冗余 `argLitOnly` 双轮；用 `checkShellRules` / `checkLitContainer` 的 `checkNode` 与合并失败报错根治 S1 与 C1。
- **G2 先红后绿（实施前实测）：** 12 条新增单分支反例 [`E0345-N370`～`N381`](../../../compiler/tests/spec_corpus/E0345/) 在实施前 **0 / 12 通过**（S1 `N370..N373, N375` 零诊断漏放、`N374` 错报 `E0313`；S2 `N376..N379` 零诊断漏放；C1 `N380..N381` 抛 `TyCoverageError` 崩溃）。
- **提交态全量验证（`b13d56a8`）：**
  - `cd compiler && node tools/regress.ts`：**41 / 41 项通过**（耗时 124.1s；E1–E3/E26 零漂移；**E16 2461 条 run 2432/2432 通过**、gap 25、known 4，125/125 码；E19 `tsc` 0 错；E20 99 passed；E23 接受干净 492 / 未验证 196 / **健全性缺陷 0/0**；E24 **健全性缺陷 0/0**；E28 3340 格 0 异常；E34 2545 单元 0 capability 跳过；E36 7046 单元 622,925 次求值 **0 冲突**；E37 15/15；E39 73/73；E40 0 绕过；E41 74/74）。
  - `node tools/regress.ts --catalog`：出处 **309** 个 ID，清单 **309** 个 ID，**一致**。
  - 验收留出探针复跑：**H10（`s1a`–`s1e`）、H11（`s2a`–`s2c`）、H12（`c1a`–`c1b`）全部单报 `E0345_TYPE_MISMATCH`**（零崩溃、零放行）；**H06（12 支）与 H07 全部 `accepted []`**；额外对抗 `a == [1, 2]`（`[2]bool`）、`t == (1, true)`、`if c { (1, 2) } else { true } == true`、`if c { -1 } else { true } == true`、`[[(x, 1)], [(2.5, 2)]][0][0].p0`、`id2((x, 1), (2.5, 2))` / 反序、`P { a: (x, 1), b: (2.5, 2) }` / 反序全部拒绝。

### 6.3 Q3 撤回变异（导出副本逐刀单独验证）

| 变异 | 撤回内容 | 实测转红结果 |
| :-: | :--- | :--- |
| **Q3-M1** | `check.ts` `checkShellRules` 禁掉非 unified 路径 `checkNode` | `E0345-N370`/`N371`/`N372`/`N373`/`N375` 共 5 条全红（缺 `E0345`，零诊断放行） |
| **Q3-M2** | `literals.ts` `literalCompatCo` 浮点恢复无条件 `OK` | `E0345-N374` 红（缺 `E0345`、多 `E0313`） |
| **Q3-M3** | 撤回 S2 两层防线（`compat.ts` `joinFlexFallbackTy` 放行 `fixed i64 + flexFloat → f64` + `checkLitContainer` 退回 `checkRules`） | 仅撤回第 1 层时第 2 层 `checkNode` 仍拦住 `i64` 进 `f64` 报 `E0345`（双层纵深）；两层同撤时 `E0345-N376`/`N377` 零诊断放行转红 |
| **Q3-M4** | `check.ts` `checkShellRules` 禁掉 `expected === null` 臂不兼容报 `E0345` | `E0345-N378`/`N379` 转红（缺 `E0345`、多 `E0348`） |
| **Q3-M5** | `check.ts` `checkLitContainer` 禁掉 `eff === null` 元素不兼容报 `E0345` | `E0345-N380`/`N381` 转红（抛 `TyCoverageError` 内部错误） |
| **Q3-M6** | `compat.ts` `joinFlexFallbackTy` 禁掉 `flexInt` 适配 `INT_RANGES`（F2） | `E0312-P12` 红（多 `E0345`） |

---

## 返工轮 3 记录（Q4 = A：根治 S3，提交 `5da4e6c5`）

- **背景：** 独立验收复核轮 3 报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework3.md`](../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework3.md) 确认 S1、S2、C1 均已根治、`FlexMask` 具备双层纵深防线、合入 `origin/develop` `827ffb44` 后门禁 41/41 全绿且新种子 `311762011` 健全性缺陷 0/0；新发现本单引入的类型健全性缺陷 **S3**（探针 `H13_shell_container_arm/s3a..s3g`）：`if` / `match` 壳作字段访问 `.p0`/`.p1` 或下标 `[0]` 的目标（无外层期望 `expected === null`）时，虽然 `resolveExprTypeFlex` 成功合流出容器类型（如 `(i64, i64)`、`(i64, bool)`、`[2]u8`、`(u8, u8)`），但 `checkShellRules` 只处理了 `merged === null` 的合并失败分支、丢弃了非空 `merged.ty`，导致 `armWant` 仍为 `null`，字面量容器臂未被下推校验。经决策单 [`T-20261126-g41-literal-natural-type_Q4.md`](../../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q4.md) 选定 **Q4 = A** 定向返工一轮。

### 7.1 做了什么与修法性质

| 项 | 修法性质 | 改动位置与根治说明 |
| :-: | :-: | :--- |
| **S3 根治** | **根本解决** | 按 Q4 选 A 固定方向修改 `compiler/src/verify/decl_check/check.ts` `checkShellRules`：① 对 `!unified && expected === null` 的 `if` / `match` 壳，求一次 `merged = resolveExprTypeFlex(dc, e, env, { allowFallback: true })`；若 `merged !== null && !isNeverTy(merged.ty) && !voidOk(merged.ty)`，直接将 `armWant = merged.ty`，随后复用统一的 `!unified && armWant !== null` 分支对全部值臂执行 `checkNode`（经 `checkLitContainer` 递归校验元组、定长数组与嵌套容器的每个分量的类型族 `E0345` 与数值范围/浮点进整 `E0313`），不再依赖外层是否提供期望类型；仅当 `merged === null` 时走既有 Q3 臂不兼容报 `E0345` 分支；保留 `expected === null` 时块尾/表达式臂的 `warnDiscardedDeref`（守住 `W0305-N2`）。② 顺带排查同族控制流壳：`??`（`coalesce`）已有 `armWant = lt.inner` 下推、`s3` 同构形态全部已拒；`catch` 在无期望值位存在同源漏检（如 `(mk() catch { (2.5, 2) }).p0` 零诊断），同处补齐非语句位（`where !== "表达式语句"`）按被检式成功类型 `okTy` 置 `armWant` 并纳入 `checkNode` 下推（语句位保留丢弃语义，守住 `E0345-P29`）。零临时补丁、零新增状态表、零新增模块上行边。 |
| **H13 语料与对照正例** | **语料锁死** | 按一分支一文件新增 10 条语料：[`E0313-N19`～`N24`](../../../compiler/tests/spec_corpus/E0313/) 与 [`E0345-N382`](../../../compiler/tests/spec_corpus/E0345/E0345-N382.jn) 锁定全部 7 支 H13 形态（`s3a`～`s3g`）；[`E0313-N25`](../../../compiler/tests/spec_corpus/E0313/E0313-N25.jn) 与 [`E0345-N383`](../../../compiler/tests/spec_corpus/E0345/E0345-N383.jn) 锁定同源无期望位 `catch` 容器臂；[`E0313-P5`](../../../compiler/tests/spec_corpus/E0313/E0313-P5.jn) 为成对对照正例（覆盖 `if` / 反序 `if` / `match` / 嵌套容器 / `catch` 合法字面量容器臂，在 `jrt` 真跑断言精确返回值）。同步更新 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) E16 基线至 2510。 |

### 7.2 先红后绿（G2 跑红实测）

在修改 `check.ts` 前先运行 10 条新增语料：`E0313-N19`～`N25`（7 条）与 `E0345-N382`～`N383`（2 条）**全部 9 / 9 跑红**（实际均为 `-` 零诊断），`E0313-P5` 通过。

### 7.3 返工 3 提交态实测（`5da4e6c5`）

- **`cd compiler && node tools/regress.ts`：41 / 41 项通过**（耗时 126.5s）：
  - 四套 `*-check` 零漂移（E1 文法一致、E2 144 码 / 28 别名 / 26 panic 名一致、E3 11 属性一致、E26 56 类 / 3 错误 / 50 常量 / 352 方法一致）；
  - E14 74 条（run 41/41）；E15 220 条；**E16 2510 条（run 2481/2481 通过、gap 25、known 4，覆盖 125/125 码）**；E18 97 passed；E19 `tsc` **0 错误**；E20 **101 passed**；
  - E23 接受干净 493 / 未验证 198 / **健全性缺陷 0（内存）/ 0（类型）**；E24 接受 117 / **健全性缺陷 0 / 0**；E27 1206 格 0 异常；E28 0 异常；E29 960 格 0 异常；E32 3143/3143；E33 1145/1145；E34 **2594 单元 0 capability 跳过**；E36 **7095 单元 623,696 次求值 0 冲突**；E37 15/15；E38 3/3；E39 73/73；E40 0 绕过；E41 74/74。
- **`node tools/regress.ts --catalog`**：出处 **309** 个 ID，清单 **309** 个 ID，**一致**。
- **`run_probes.sh` 留出探针复测**：H01–H07、H10–H12、**H13（`s3a`–`s3g` 全部 7 支）均 ✅**（`s3a`/`s3c`/`s3d`/`s3e`/`s3f`/`s3g` 单报 `E0313×1`，`s3b` 单报 `E0345×1`；仅 H08/H09 为 Q2 选 A 已由验收线登记的基线既有缺陷 `D304`/`D305`）。`E0313-P5.jn` 经 `jenny run --fn good` 实测 `pass`（1/1）。

### 7.4 Q4 撤回变异（导出副本 `/tmp/jenny_q4_mut` 逐刀单独验证）

| 变异 | 撤回内容 | 实测转红结果 |
| :-: | :--- | :--- |
| **Q4-M1a** | 撤回 `check.ts` `checkShellRules` 中无期望 `if`/`match` 的 `armWant = merged.ty` | **7 / 7 条 H13 反例全部转红**（`E0313-N19`～`N24` 缺 `E0313`、`E0345-N382` 缺 `E0345`，均零诊断放行） |
| **Q4-M1b** | 撤回 `check.ts` `checkShellRules` 中无期望非语句位 `catch` 的 `armWant = okTy` | **2 / 2 条 `catch` 同源反例全部转红**（`E0313-N25` 缺 `E0313`、`E0345-N383` 缺 `E0345`，均零诊断放行） |

---

## 需留意事项（告知）

1. **`impact_scan` 补录 1 支历史探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d03_methods.jn`**：该探针仅含 `fn f() -> bool { return (1, 2).eq((1, 2)) }`，基线因方法接收者 `bt0` 只认裸标量而报 `E0348`；本单按设计卡 §2.2 #5 将方法接收者统一收口到 `resolveExprType` 后按目标规则接受。第 0 步扫描全仓仅按 `E0312` / `TyCoverageError` 过滤未预先命中该 `E0348` 文件，实施期已补录入 `impact-predict` `expected_new_accept` 并在此单列告知。
2. **唯一入口 `resolveExprType` 落位调整至 `synth.ts`（第 4 层）、`joinFlexFallbackTy` 落位 `compat.ts`（第 3 层）**：均严格遵守 `decl_split_manifest.ts` 分层 DAG 规则（零新增上行边），`literals.ts` 保持纯叶工具。
3. **Q1 补充 #1（既有合法程序窄整型定型收口）与 #4（`jrt` 全仓 0 分歧）**：5 类基线抢先默认 `i64` 的位置现已统一改为“约束优先、自然型兜底”（详见“待裁定项”盘点表与 `exec_tests.ts` #99）；对全仓 688 个双接受单元 / 7,097 次 `jrt` 执行对比结果为 **0 分歧**。
4. **`val (a, b) = (1, 2)` 保持 `E0311`（与 P-29 `E0311-N21` 对齐）**：`synth` 保持纯约束合成、不做自然型兜底，无标注绑定与解构（规则一）零放宽。
5. **同根因顺带清障**：首轮清障 5 类（`0..n`、`if c { 1 } else { x }`、`[1, x]`、方法泛型 `s.eqq(1, x)`/`eqq(-1, -1)` 及裸 `null` 漏报）；返工轮 1 同源修复了独立 `(if c { 1 } else { 2.5 }) == 1` 误报 `E0313`、`[1, 2.5] == [2.5, 1]` 崩溃 `TyCoverageError` 及 `for i in 1..2.5` 区间端点顺序不对称；返工轮 3（Q4 = A）同源补齐了无期望非语句位 `catch` 壳按被检式成功类型校验恢复臂（`E0313-N25`、`E0345-N383`）。
6. **`slice_cmp` 与 `vec_cmp` 无规范缺口**、`library/archive/v2.0_std/` 24 个既有报错只读归档仅消除 `E0312`（仍保持拒绝）。
7. **台账状态**：[`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-41` 已追加“已落地，待独立验收”；[`docs/ledger/compiler.md`](../../ledger/compiler.md) `D288` 与 `D295` 已更新总览状态为“待验收”并追加状态轨迹；基线既有缺陷 `D304`、`D305` 已由验收线按 Q2 选 A 登记，本轮未重复登记。

---

## 流程摩擦

无。

---

## 没做 / 交接

- 交接单范围、Q1 = A 四项补充要求、返工轮 1（F1/F2）、返工轮 2（Q3 = A：S1/S2/C1）与返工轮 3（Q4 = A：S3 与 `catch` 同源）均已全部落地并通过实施期自检；无遗留未完成项。
- 交接验收线（`claude-acceptance`）复核建议：
  1. 重跑 `run_probes.sh` 核验 `H13_shell_container_arm/s3a..s3g`（全部 7 支精准报 `E0313` / `E0345`）与 `H01–H07`、`H10–H12` 无回归；
  2. 复核 `Q4-M1a` / `Q4-M1b` 撤回变异及 `E0313-P5` 对照正例真跑；
  3. 核验 `G-41`、`D288`、`D295` 独立验收通过后的状态收口。
