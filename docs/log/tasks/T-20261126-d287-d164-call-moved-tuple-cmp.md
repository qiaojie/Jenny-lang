# T-20261126-d287-d164-call-moved-tuple-cmp：`D287` 释放或移交 `heap fn` 闭包后再调用漏报 + `D164` 字面量元组作比较操作数崩溃 / 误报 任务日志

- **任务 ID**：`T-20261126-d287-d164-call-moved-tuple-cmp`（批次 `B-20261126-wave1-tail` 第 1 单）
- **实施方 / 验收方**：`agy-code` → `claude-acceptance`（`opus-high`）
- **工作分支**：`orch/T-20261126-d287-d164-call-moved-tuple-cmp`（起点基线 `origin/develop` @ `538c63ca`，决策 Q1 拍板后 `48eef7e9`）
- **交接单**：[`T-20261126-d287-d164-call-moved-tuple-cmp.md`](../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md)
- **状态**：🔎 **自检通过，待独立验收**
- **实现提交**：
  - `D287`：`4c798998`（`[agy-code] feat(compiler): 修复 D287——调用被调表达式统一走值读与同调用读预约`）
  - `D164`：`29a43b87`（`[agy-code] feat(compiler): 修复 D164——比较算符元组字面量操作数联合定型与 Ord 比较放行`）
- **G0 基线实测**：`cd compiler && node tools/regress.ts` **41 / 41 通过**（124.2 秒；E16 2288 条 run 2259/2259、E23 / E24 健全性缺陷 0/0、E19 `tsc` 0 错）。
- **用户决策 Q1（2026-11-26，规范裁定）**：选 **B**——放宽字面量元组比较按自然型默认 `i64`/`f64`，使 `d01` / `d08` / `d09` 原样零诊断通过。

---

## 1. `D287`：根因定位与正交扫描

### 1.1 根因定位

- **规范依据**：[core/02 §2.1、§3.1、§3.4](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)——已 `drop` 或已 `own` 移交的绑定处于 `Moved`，再使用一律报 `E0201_USE_AFTER_OWN`；调用求值从左到右，被调表达式在实参之前求值并立即进入只读借用（`Borrowed`），同一调用后续实参对其 `own` 报 `E0201`、对其 `mut` 报 `E0106`。
- **代码定位**：
  1. `compiler/src/verify/borrow_cfg/build.ts` `buildBcExprNode`（`case "CallExpr"`，第 722–735 行）：已将调用的被调者降级为 `callee: buildBcExpr(e.callee)`，对局部 / 形参绑定产出 `{ kind: "ident", name }`，IR 信息完整，**无需改动 `borrow_cfg` IR**。
  2. `compiler/src/verify/ownership_checker.ts` `Checker.checkCallModes`（第 4133–4146 行）：函数值 / 自由函数分支写死 `if (call.callee.kind !== "ident") this.checkExpr(call.callee);`（两处：有签名路径与无签名兜底路径）。原本意在跳过顶层具名函数，但实际连同局部 / 形参 / 解包后的 `heap fn` 值绑定（同样是 `kind === "ident"`）一并跳过，导致不走 `checkExpr` → `rootPath` → `noteMoved` / `exclusivePlace` / `captureGuard`，已 `drop` / 已 `own` 移交后再调用零诊断放行，运行期触发 `[READ_MOVED]`。
  3. **同入口同根因缺陷（`checkCallModes` 缺少被调表达式的同调用读预约）**：在 `checkCallModes` 的字段非方法调用分支（`h.f(...)`）与函数值调用分支（`cb(...)`、`a[0](...)`），被调表达式未在 `callReserve` 作用域内登记 `this.reserveAdd(..., "read")`，导致 `cb(consume(own cb))`、`h.f(eat(own h))`、`a[0](eat(own a))` 在 `check` 均零诊断放行，但在 `jrt` 运行期均触发 `violation [STALE_REF]`。

### 1.2 正交扫描（起点实测，一格一个文件）

| 格 | 维度（被调形态 × 失效方式 × 调用形态） | 起点 `check` 实测 | 起点 `jrt` / 预期 | 终态与语料 |
| :-- | :-- | :-- | :-- | :-- |
| 01 | 局部 `heap fn` × `drop cb` × `return cb()` | 漏报（0 诊断） | `READ_MOVED` → `E0201` | 已修，`E0201-N59` |
| 02 | 局部 `heap fn` × `drop cb` × `cb()?` | 漏报（0 诊断） | `READ_MOVED` → `E0201` | 已修，`E0201-N60` |
| 03 | `own` 形参 `heap fn` × `drop cb` × `return cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N61` |
| 04 | 结构体字段 `h.f()` × `drop h` × `return h.f()` | 正确报 `E0201` | 已覆盖 | 保持通过 |
| 05 | 可空 `heap? fn` 经 `if opt is some(own cb)` 解包 × `drop cb` × `return cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N62` |
| 06 | 局部 `heap fn` × `own` 实参移交 `take(own cb)` × `cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N63` |
| 07 | 局部 `heap fn` × 绑定移交 `val c2 = own cb` × `cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N64` |
| 08 | 局部 `heap fn` × 闭包 `own` 捕获 `new heap fn[own cb]` × `cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N65` |
| 09 | 局部 `heap fn` × 条件分支一侧 `drop cb` 合流后 × `cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N66` |
| 10 | 局部 `heap fn` × 循环体内 `drop cb` 回边 × `cb()` | 正确报 `E0201` | 循环回边检出 | 保持通过 |
| 11 | 局部 `heap fn` × `drop cb` × 表达式语句 `cb()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N67` |
| 12 | 局部 `heap fn` × `drop cb` × 作实参 `h(cb())` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N68` |
| 13 | 局部 `heap fn` × `drop cb` × 链式 `cb().get()` | 漏报（0 诊断） | `E0201` | 已修，`E0201-N69` |
| 14 | 局部 `heap fn` 接不同绑定实参 `cb(own cb2)` | 正常接受 | 正例 | 保持通过 |
| 15 | 局部 `var cb: heap fn` × 同调用 `mut` 借用 `cb(take_mut(mut cb))` | 漏报（0 诊断） | `E0106` | 已修，`E0106-N64` |
| 16 | 局部 `heap fn` × 同调用实参消费 `cb(consume(own cb))` | 漏报（0 诊断） | `jrt` `STALE_REF` → `E0201` | 已修，`E0201-N70` |
| 17 | 结构体字段 `h.f()` × 宿主 `own` 移交 `eat(own h)` × `h.f()` | 正确报 `E0201` | 已覆盖 | 保持通过 |
| 18 | 局部 `heap fn` × 隐式移交 `val c2 = cb` | 正确报 `E0211` | UniqueMove 隐式复制已拦 | 保持通过 |
| 19 | `heap? fn` 经 `if opt != null` 窄化区内 `drop opt` | 正确报 `E0202` | 窄化冻结锁已拦 | 保持通过 |
| 20 | 定长数组 `[2]heap fn` × `drop arr` × `arr[0]()` | 正确报 `E0201` | `index` 已走 `checkExpr` | 保持通过 |
| 21 | 栈 `fn` 形参 `apply(f: fn() -> i64)` 正常调用 `f()` | 正常接受 | 正例（其余可调用形态为顶层函数与栈 `fn` 形参；`gc fn` 属 deferred `E0109`） | 保持通过 |
| 22 | 结构体字段 `h.f` × 同调用实参消费 `h.f(eat(own h))` | 漏报（0 诊断） | `jrt` `STALE_REF` → `E0201` | 已修，`E0201-N71` |
| 23 | 定长数组元素 `a[0]` × 同调用实参消费 `a[0](eat(own a))` | 漏报（0 诊断） | `jrt` `STALE_REF` → `E0201` | 已修，`E0201-N72` |

对照正例：`E0201-P22`（失效前调用含 `?` 与嵌套 `cb(cb(1)?)?`、调用后 `drop`、仅在不调用分支 `drop`）与 `E0201-P23`（`own` 形参、可空解包、定长数组 `heap fn` 失效前调用）均零诊断且 `jrt` 真跑断言通过。

---

## 2. `D164`：根因定位与正交扫描

### 2.1 根因定位

- **规范与决策依据**：[core/01 §1.4、§7](../../design/archive/v0.2-working-specs/specs/core/01_types.md)、[next/01 §1.2](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（元组按分量递归满足 `Eq` / `Ord`）+ **用户决策 Q1（选 B）**：放宽字面量元组比较按自然型默认 `i64`/`f64`，使 `d01` / `d08` / `d09` 原样零诊断通过。
- **代码定位**：
  1. `compiler/src/verify/decl_check/synth.ts` `synthRaw`（`case "TupleExpr"` 第 357–362 行、`case "LiteralExpr"` 第 677 行）：`TupleExpr` 逐分量调 `synth`，但 `LiteralExpr`（含 `bool`/`char`/`string`/`int`/`float`）均返回 `null`，导致两侧均为字面量元组或含未定型分量时 `lt0` / `rt0` 为 `null`。
  2. `compiler/src/verify/decl_check/check.ts` `checkBinaryCompat`（`badLitOperand` 第 469–481 行）：早于 `D144` 编写，仅豁免 `==`/`!=`，将 `<`/`<=`/`>`/`>=` 硬判为“仅数值类型可用”，一刀切用 `E0345` 拦下所有非数值 `literalOnly` 操作数。
  3. `compiler/src/verify/decl_check/check.ts` `BinaryExpr`（第 831–832、1040–1045 行）：未在比较运算符的通用定型入口对 `TupleExpr` 操作数按对侧类型 / 自身分量自然型联合定型，导致 `==` 落空触发 `TyCoverageError`、`a == (1, 2)`（`a: (u8, u16)`）误报 `E0345`、`(x, 2) == (1, y)` 与 `(1, s1) < (1, s2)` 误报 `E0348`、`(1.0, 2.0) == (1.0, 2.0)` 暴露内部哨兵 `<opaque>`。

### 2.2 正交扫描（起点实测，一格一个文件）

| 格 | 维度（运算符 × 操作数形态 × 位置） | 起点实测 | 终态与用例 |
| :-- | :-- | :-- | :-- |
| 01 | `==` × `(1, 2) == (1, 2)` × `return` | 崩溃 `TyCoverageError` | 接受，`E0339-P46` / `CMP/lit_tup/both_int/eq` |
| 02 | `!=` × `(1, true) != (1, false)` × `return` | 崩溃 `TyCoverageError` | 接受，`E0339-P46` / `CMP/lit_tup/both_mixed/ne` |
| 03 | `<` × `(1, 2) < (1, 3)` × `return` | 误报 `E0345` | 接受，`E0339-P46` / `CMP/lit_tup/both_int/lt` |
| 04 | `<=` × `(1, 2) <= (1, 2)` × `return` | 误报 `E0345` | 接受，`E0339-P46` / `CMP/lit_tup/both_int/le` |
| 05 | `>` × `(2, 1) > (1, 9)` × `return` | 误报 `E0345` | 接受，`E0339-P46` / `CMP/lit_tup/both_int/gt` |
| 06 | `>=` × `(1, 2) >= (1, 2)` × `return` | 误报 `E0345` | 接受，`E0339-P46` / `CMP/lit_tup/both_int/ge` |
| 07 | `==` × `a: (i64, i64)` 与 `(1, 2)` | 正常接受 | 保持通过 |
| 08 | `<` × `a: (i64, i64)` 与 `(1, 2)` | 误报 `E0345` | 接受 |
| 09 | `<` × `(1, 2)` 与 `a: (i64, i64)` | 误报 `E0345` | 接受 |
| 10 | `==` × `a: (u8, u16)` 与 `(1, 2)` | 误报 `E0345` | 接受，`E0339-P47` / `CMP/lit_tup/typed_u8/eq` |
| 11 | `<` × `(1, 2)` 与 `a: (u8, u16)` | 误报 `E0345` | 接受，`E0339-P47` / `CMP/lit_tup/typed_u8/rev_lt` |
| 12 | `==` × 嵌套 `((1, true), "a") == ((1, true), "a")` | 崩溃 `TyCoverageError` | 接受，`E0339-P46` / `CMP/lit_tup/nested/eq` |
| 13 | `<` × 嵌套 `((1, false), "a") < ((1, true), "b")` | 误报 `E0345` | 接受，`E0339-P46` / `CMP/lit_tup/nested/lt` |
| 14 | `<` × `a: ((u8, bool), str)` 与 `((1, true), "b")` | 误报 `E0345` | 接受，`E0339-P47` |
| 15 | `==` × `("a", true) == ("a", true)` | 崩溃 `TyCoverageError` | 接受 |
| 16 | `<` × `("a", false) < ("a", true)` | 误报 `E0345` | 接受，`E0339-P46` / `CMP/lit_tup/both_mixed/lt` |
| 17 | `==` × `a: (i64?, bool)` 与 `(null, true)` | 正常接受 | 保持通过，`E0339-P47` / `CMP/lit_tup/opt/eq` |
| 18 | `<` × `a: (i64?, bool)` 与 `(null, true)` | 正确报 `E0339` | 保持报 `E0339`，`CMP/lit_tup/opt/lt` |
| 19 | `==` × 两侧无约束 `(null, true) == (null, true)` | 崩溃 `TyCoverageError` | 失败关闭报 `E0312`，`E0312-N2` |
| 20 | `==` × `(1.0, 2.0) == (1.0, 2.0)` | 暴露 `<opaque>` 报 `E0313` | 报 `E0339`，`E0339-N178` / `CMP/lit_tup/float/eq` |
| 21 | `<` × `(1.0, 2.0) < (1.0, 3.0)` | 误报 `E0345` + `<opaque>` `E0313` | 报 `E0339`，`E0339-N179` / `CMP/lit_tup/float/lt` |
| 22 | `<` × `if (1, 2) < (1, 3)` | 误报 `E0345` | 接受，`E0339-P46` |
| 23 | `==` × `val b: bool = (1, 2) == (1, 2)` | 崩溃 `TyCoverageError` | 接受，`E0339-P46` |
| 24 | `<=` × 实参 `id_b((1, 2) <= (1, 3))` | 误报 `E0345` | 接受，`E0339-P46` |
| 25 | `==` × 跨侧 `(x, 2) == (1, y)`（`x: i64, y: i64`） | 误报 `E0348` | 接受，`E0339-P47` / `CMP/lit_tup/cross_typed/eq` |
| 26 | `<` × 跨侧 `(x, 2) < (1, y)`（`x: u8, y: u16`） | 误报 `E0348` | 接受，`E0339-P47` / `CMP/lit_tup/cross_typed/lt` |
| 27 | `==` × `a: (u8, u8)` 与 `(300, 1)` | 误叠报 `E0345` + `E0313` | 仅报 `E0313`，`E0313-N14` |
| 28 | `<` × `(1, s1) < (1, s2)`（无 `Ord`） | 误报 `E0348` | 报 `E0339`，`E0339-N180` / `CMP/lit_tup/struct_no_ord/lt` |
| 29 | `==` × `(1, s1) == (1, s2)`（自动 `Eq`） | 误报 `E0348` | 接受，`E0339-P47` / `CMP/lit_tup/struct_eq/eq` |

---

## 3. 修复表与修法性质汇总（实施 SOP §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 / 矩阵 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `D287` | 调用被调表达式跳过值读检查与同调用读预约 | `ownership_checker.ts` `checkCallModes` 全部 3 条路径（`closure`、`field`/`opaque`、`ident`/函数值） | 唯一定义处 `checkCallModes` 删去 `callee.kind !== "ident"` 豁免，全部被调表达式复用普通值读 `checkExpr` 与 `reserveAdd(..., "read")` | **根本**（删除特判、复用唯一值读与预约入口、零新增旁注表或 IR 字段） | `E0201-N59`～`N72`、`E0106-N64`、`E0201-P22`～`P23`（共 17 条） |
| `D164` | 比较算符对元组字面量操作数缺统一联合定型 + `badLitOperand` 把有序比较硬当仅数值 | `decl_check/check.ts` `BinaryExpr`（全 6 比较运算符）与 `checkBinaryCompat` `badLitOperand` | ① 新增递归辅助 `resolveCmpTupleOperand` 在比较入口统一按对侧类型 / 自身分量自然型（Q1=B）定型后汇入既有 `checkBinaryCompat` + `satisfiesTrait("Eq"/"Ord")` 唯一路径；② `badLitOperand` 放行有序比较走 `satisfiesTrait("Ord")`；③ 无约束 `null` 分量报 `E0312` 失败关闭 | **根本**（不依赖元组内部声明表示、汇入既有比较与 `satisfiesTrait` 唯一路径、删去过时特判） | `E0339-P46`～`P47`、`E0339-N178`～`N181`、`E0313-N14`、`E0345-N350`～`N351`、`E0312-N2`（共 10 条）+ E28 `CMP/lit_tup/*` 21 格 |

- **修法性质汇总**：根本 **2** 项，补丁 **0** 项，临时措施 **0** 项（无新登记、无退役）。
- **`patch_census.py` 指标对比（`29a43b87` vs `origin/develop`）**：

| 指标 | 基线（`origin/develop`） | 本单后（`29a43b87`） | 净增减 | 说明 |
| :-- | --: | --: | --: | :-- |
| S（按语法形状分派行） | 51 | 51 | **0** | 无新增 |
| F（分派散落函数数） | 21 | 21 | **0** | 无新增 |
| T（旁注表） | 6 | 6 | **0** | 无新增 |
| R（轮次标记注释） | 300 | 300 | **0** | 无新增 |
| W（遍历入口） | 108 | 108 | **0** | 无新增 |
| K（侧信道成员字段） | 38 | 38 | **0** | 无新增 |
| G（生成/守卫项） | 9 | 9 | **0** | 无新增 |

---

## 4. 影响面预测与实测（`impact_scan`）

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/d287_drop_heap_closure_call.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d01_eq.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d08_cmp_literal.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d09_cmp_literal_lt.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_s2_2_4_acceptance_probes/d144/lit_tup_f_eq.jn"
  ]
}
```

**导出副本全仓 `impact_scan` 实测（`origin/develop` vs `29a43b87`，5362 个可比文件，耗时 108.1s）：**
- **相同**：5357；**只在当前有**：27（本单新增语料）；**预测外差异**：**0**。
- **新增拒绝（1）**：`docs/design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/d287_drop_heap_closure_call.jn`（`0 → 2`，两处 `E0201_USE_AFTER_OWN`，均来自 `D287`）。
- **新增接受（3）**：`d01_eq.jn`（`TyCoverageError → 0`）、`d08_cmp_literal.jn`（`TyCoverageError → 0`）、`d09_cmp_literal_lt.jn`（`E0345 → 0`），全部来自 `D164`。
- **其他诊断变化（1）**：`docs/design/archive/v0.2-acceptance-probes/2026-11-17_s2_2_4_acceptance_probes/d144/lit_tup_f_eq.jn`（`E0348 × 2 → E0339 × 1`：“类型 `(F, i64)` 不满足 `Eq`”），属 `D164` 同根因改进。

---

## 5. 验证实测（G2 先红 / G4 导出副本 / 撤回变异 / fuzz）

### 5.1 G2 先红实测

- **`D287` 修复前**：`E0201-N59`～`N72`（14/14）全部失败缺 `E0201`（`E0201` run `64/79`）；`E0106-N64` 失败缺 `E0106`（`E0106` run `81/82`）。
- **`D164` 修复前**：`E0339-N178`～`N181` 与 `E0339-P46`～`P47`（6/6）全部失败（`E0339` run `219/225`）；`E0313-N14` 多报 `E0345`（`17/18`）；`E0312-N2` 抛 `TyCoverageError`（`4/5`）；E28 抛 `TyCoverageError` 崩溃（`CMP/lit_tup/both_int/eq`）。

### 5.2 G4 提交态实测（导出副本 `git archive 29a43b87`）

| 门禁 | 实测结果 |
| :-- | :-- |
| `node tools/regress.ts` | **41 / 41 通过**（193.2 秒） |
| 四个 `*-check`（E1/E2/E3/E26） | 全部通过零漂移 |
| E16 规范语料 | 2315 条（+27）：run **2286 / 2286** 通过；gap 25；known 4 |
| E19 类型检查 `tsc` | **0 错误** |
| E23 参考执行·差分 | 接受且干净 471（+4），拒绝且违例 259（+14），**健全性缺陷 0（内存）/ 0（类型）** |
| E24 差分模糊 | **健全性缺陷 0（内存）/ 0（类型）** |
| E28 健全性矩阵·类型 | 通过（含新增 `CMP/lit_tup/*` 21 格全绿且 `jrt` 返回值断言全过） |
| E34 能力缺口门禁 | 2399 单元，capability 跳过 **0** |
| E36 `typeOf` 写入冲突 | 6900 单元，冲突 **0** |
| E37 状态登记守卫 | 15 项全一致 |
| `node tools/regress.ts --catalog` | **309 / 309 一致** |
| `fuzz.ts --n 3000 --seed 20280030` | 变异体 2162，接受 386（干净 285，未验证 101），**健全性缺陷 0（内存）/ 0（类型）**，R5b 不可达变多 0 |
| `fuzz.ts --n 3000 --seed 311762000` | 变异体 2172，接受 332（干净 238，未验证 94），**健全性缺陷 0（内存）/ 0（类型）**，R5b 不可达变多 0（已登记本批次 `fuzz_seeds.json`） |

### 5.3 导出副本撤回变异（4 刀全红，在 `git archive 29a43b87` 副本上执行）

| 刀 | 撤回内容 | 实测结果 |
| :-: | :-- | :-- |
| M1 | 撤回 `ownership_checker.ts` `checkCallModes` 中 `ident` 被调者 `checkExpr(call.callee)` | ✅ 转红：`d287_drop_heap_closure_call.jn` 回到 0 诊断，`E0201-N59`～`N69`（11 条）全部失败（`E0201` run `68/79`） |
| M2 | 撤回 `ownership_checker.ts` `checkCallModes` 中被调表达式 `reserveAdd(..., "read")` | ✅ 转红：`E0201-N70`～`N72`（3 条）失败（`E0201` run `76/79`）且 `E0106-N64` 失败（`E0106` run `81/82`） |
| M3 | 撤回 `decl_check/check.ts` `BinaryExpr` 中 `resolveCmpTupleOperand` 与无约束 `null` `E0312` 守卫 | ✅ 转红：`d01_eq.jn` 回到 `TyCoverageError`（4 处缺型），`E0339-N178`～`N181` / `P46`（`TyCoverageError`） / `P47` 全部失败（`219/225`），`E0312-N2` 回到 `TyCoverageError`（`4/5`），E28 抛 `TyCoverageError` 失败 |
| M4 | 撤回 `decl_check/check.ts` `badLitOperand` 中 `!BINARY_ARITH_BIT_OPS.has(e.op)` 放行 | ✅ 转红：`d09_cmp_literal_lt.jn` 回到 `E0345`，`E0339-N179` / `P46` / `P47` 失败（`222/225`），E28 失败（`CMP/lit_tup/typed_u8/rev_lt` 出现禁止码 `E0345`） |

---

## 需留意事项（告知）

1. **`D287` 同入口顺手根治的同源健全性问题**：`verify/ownership_checker.ts:checkCallModes` 除漏检 `ident` 被调者的移交状态外，还缺少被调表达式的同调用读预约（`cb(consume(own cb))`、`h.f(eat(own h))`、`a[0](eat(own a))` 在基线均 `check` 零诊断而 `jrt` 报 `violation [STALE_REF]`）；已在 `4c798998` 同入口一并根治并补 `E0201-N70`～`N72` 与 `E0106-N64`。
2. **业务裁定补记（用户决策 Q1 选 B）**：`D164` 按用户 2026-11-26 决策 Q1 选 B 放宽“字面量元组比较按自然型默认 `i64`/`f64`”，使 `d01`/`d08`/`d09` 原样零诊断通过；后续如同步修订 `core/01 §1.1` 措辞，另走规范变更单（本单未改规范卷）。
3. **新登记台账（2 条基线既有 Minor，与本单根因独立，未顺手修）**：
   - [`D288`](../../ledger/compiler.md#d288)：数组字面量 `[1, 2]` 在 `decl_check/synth.ts:ArrayLitExpr` 无条件默认 `[2]i64`，导致 `a: [2]u8; a == [1, 2]` 误报 `E0345`。
   - [`D289`](../../ledger/compiler.md#d289)：结构体字段闭包调用 `h.f(4)` 在 `backend/js/gen.ts` / `jrt` 被按方法生成，运行报 `illtyped jrt：未定义的方法 rec.f`。

## 流程摩擦

- 编排器与交接单 §2.5 / `IMPLEMENTING` 提示词要求实施方从本批次 `docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json` 号段取未用种子并追加登记，但批次首次进入 `IMPLEMENTING` 时该文件尚未创建，文档未说明需按 `tools/orchestrator/store.ts` `batchSeedRange` 算法自行新建该文件；本次已按 `store.ts` 同口径计算号段 `[311762000, 311763000)` 新建该文件并登记种子 `311762000`。

## 没做 / 交接

- **提交号**：`D287` 实现 `4c798998`、`D164` 实现 `29a43b87`（文档收口见本单末次 `docs(tasks)` 提交）。
- **声称关闭（待独立验收）**：`D287`（🔴 Major，健全性）、`D164`（🟡 Minor）。
- **新登记未修（范围外基线既有 Minor）**：`D288`（数组字面量窄整型比较）、`D289`（`jrt` 结构体字段闭包调用）。
- **未触及范围**：未改现行规范 / 文法 / 诊断码 / 生成物；未碰 `val` 解构所有权（`D165`/`D167`，归同批第 2 单 `P-29` 第一步）与元组声明 / 分量访问。
- **台账更新**：`docs/ledger/compiler.md` 已推进 `D287`、`D164` 至“待验收”并追加轨迹，新登记 `D288`、`D289`。
