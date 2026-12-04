# 阶段 2 · S2.1 独立验收报告

> **日期**：2026-11-02
> **对象**：分支 `S2.1`，`c9303e6`（feat）、`aad7b84`（docs），基线 `a678710`
> **依据**：[总计划](../plan/next_full_implementation_plan.md) §3.4 每片验收清单与 S2.1 行；[next/07](../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md) §2、§3.1、§4、§5
> **方式**：只读核对、全量复跑、对抗探针。探针写在临时目录，检查器与 `jrt` 两侧各跑一次；未改实现。
> **首轮结论**：**不通过（5 Blocker / 1 Major / 5 Minor）。** 切片的主体实现成立，实施线声称的验收项全部复现。但 `new stack` 的长度没有类型检查（本片引入），另有 4 项现存缺陷经 `new stack` 可达，其中 3 项是“接受 ∧ 违例或 illtyped”。
> **复验结论（§8）**：**不通过（7 Blocker / 0 Major / 3 Minor）。** B5、M1 和全部 Minor 已关闭；B1–B4 的直接形态已修，但都有残留；`regress` 实测 25/26，修复还引入了一处误报。

---

## 1. 复现结果

| 项 | 实测 | 判定 |
| :--- | :--- | :--- |
| `regress.ts` | 26 / 26 | 通过 |
| `--catalog` | 309 / 309 | 通过 |
| E16 规范语料 | 351 条，run 289/289，gap 62；与日志一致（gap 71→62，run +12 = 转正 9 + 新增 3） | 通过 |
| E14 K0 语料 | run 32/32，gap 3，parse 39，未变 | 通过 |
| E18 / E20 / E21 / E22 | 34 / 39 / 15 / 17 | 通过 |
| E23 差分 | 干净 130，未验证 45，健全性缺陷 0 / 0；未验证数未升 | 通过 |
| `fuzz.ts` 新种子 90210、424242 各 5000 次 | 健全性缺陷 0 / 0 | 通过 |
| 反例运行级：E0207-N14、E0203-N6 绕过检查器 | 都报 `STALE_REF` | 通过 |
| 独立性 | `runtime/`、`backend/js/` 不 import `verify/` | 通过 |
| 范围 | `new gc` / `shared` / `handle` / `arena` 仍报 `E0109`，`new(level:3) shared` 也是 | 通过 |
| 真值源 | E1–E3、E26 通过；生成物由 sync 产生 | 通过 |

**回归和模糊测试为什么全绿**：下面的缺陷都没有种子。模糊测试不会合成 `if` 表达式里的视图、会逃逸的闭包或错误类型的 `fill`，所以“健全性缺陷 0”不覆盖它们。

## 2. Blocker

### B1：`new stack` 的长度没有类型检查（本片引入）

next/07 §2 第 1 条规定 `n: i64`。以下都零诊断：

```jenny fragment
fn f(n: bool) -> void { val s = new stack [n]u8 { fill: 0 } }
fn f(n: str)  -> void { val s = new stack [n]u8 { fill: 0 } }
fn f(n: f64)  -> void { val s = new stack [n]u8 { fill: 0 } }
```

`checkConstruct` 对运行期长度调用 `evalConstVal`，常量求值失败就放行，没有检查长度表达式的类型。

**`jrt` 把类型错误伪装成了可恢复故障。** `allocStack` 对非整数报 `STACK_ALLOC_BAD_LENGTH`，不报 `TypeConfusion`。实测 `n: bool`、`n: str` 都得到 `fault`，所以差分工具看不到这是 illtyped，“类型健全性缺陷 0”对这条路径不成立。参考执行应判真实后果，非整数长度不是实参错误，不属于这个故障。

**用户裁定（2026-11-02）**：`new stack` 的长度类型改为 **`isize`**，32 位目标上用 `i64` 没有意义。与 `.len()` 返回 `isize`（评审 X4）、`[N]T` 的 `N: isize` 同口径。

**修复**：

1. next/07 §2 第 1 条的 `n: i64` 改为 `n: isize`，§2 其余文字和示例同步；
2. `decl_check` 检查长度类型，不是 `isize` 报 `E0345`，所以 `bool`、`str`、`f64`、`u8`、`u64` 都要拒绝。`isize` 是平台透明别名，64 位目标上写 `i64` 的代码仍然通过，可移植性边界按 core/01 §1.5；
3. `allocStack` 对非整数抛 `TypeConfusion`，不报 `STACK_ALLOC_BAD_LENGTH`；
4. 补反例（`bool`、`str`、`u8`、`u64`）和近邻正例（`isize`、`s.len()`）。

### B2：块形态的 `if` / `match` 表达式丢失视图来源（现存，经 `new stack` 可达）

```jenny fragment
fn f(n: i64, p: []u8) -> []u8 {
    val s: []u8 = if n > 0 { new stack [n]u8 { fill: 7 } } else { p }
    return s          // 零诊断
}
```

检查器接受，`jrt` 报 `STALE_REF`。`return if …` 同样零诊断。next/07 §5 的“`E0207` 全覆盖”对这种写法不成立。

**根因**：`collectOrigin` 的 `branch` 分支只认 `last.kind === "expr"`，而块形态的分支经 `armStmts` 脱糖成 `kind: "block"`，所以取不到来源。

**不是本片引入**：`develop` 上用局部数组同样零诊断，`jrt` 报 `UAF`。

### B3：闭包体的 `return` 完全不查视图逃逸（现存，经 `new stack` 可达）

```jenny fragment
fn m() -> u8 {
    val n: i64 = 2
    val g = fn[n]() -> []u8 { return new stack [n]u8 { fill: 0 } }   // 零诊断
    val t: []u8 = g()
    return t[0]
}
```

检查器接受，`jrt` 报 `STALE_REF`。

**根因**：闭包体内 `curFn` 被置为 `null`，`checkRetView` 第一步 `if (fn === null) return`。本片为闭包加了 `freshFrame` 水位，但返回路径根本走不到比较。

**不是本片引入**：`develop` 上闭包返回局部数组的切片同样零诊断，`jrt` 报 `UAF`。

### B4：数组 `fill` 没有类型检查（现存，经 `new stack` 可达）

```jenny fragment
val s: []u8 = new stack [n]u8 { fill: true }    // 零诊断
val s: []i64 = new stack [n]i64 { fill: "x" }   // 零诊断
```

`jrt` 报 illtyped（`boolean 不能定型为 u8`），属于“接受 ∧ illtyped”。字面量超范围（`fill: 300`）已能报 `E0313`，但类型不符不报。

**不是本片引入**：`develop` 上 `[2]u8 { fill: true }` 同样零诊断并 illtyped，`new heap [3]u8 { fill: true }` 也零诊断。

### B5：动态长度泄漏到 `new stack` 之外（规则与规范不符）

next/07 §2 第 5 条：“动态长度只在此处允许”。`inNewConstruct` 在进入操作数时置真，整棵子树都有效，也不区分类型头：

```jenny fragment
val a = new heap [n]u8 { fill: 0 }                         // 现存，日志已记为遗留
val b = new stack [n][4]u8 { fill: [m]u8 { fill: 0 } }     // fill 内的动态长度，且 [m] 与 [4] 不符
val c = new stack [[n]u8 { fill: 0 }.len()]u8 { fill: 0 }  // 长度表达式内的动态长度
```

三者都应报 `E0344`。第一条是现存行为，日志写“未收紧”，但规范明确禁止，不能作为遗留放过；后两条是 `new stack` 放开后才能写出来的。

**修复**：标志只对 `new stack` 的最外层 `ArrayHead` 生效，进入子表达式前复位。

## 3. Major

### M1：回测清单 E24 基线与实测不符

| | 清单 §1 | 实测（种子 1，1000 次，连跑两次相同） |
| :--- | :--- | :--- |
| 接受 | 183（干净 136，未验证 47） | 185（干净 138，未验证 47） |
| 拒绝 | 564（违例 89，illtyped 124） | 575（违例 84，illtyped 120） |

`regress.ts` 只比对通过与否，不比对这些数字，所以没有报警。AGENTS §3.3 要求结果与清单基线逐项一致，修复时要按最终实测回填。

## 4. Minor

1. **回测清单有占位日期**：E16、E18、E20、E23、E24 行写的是 `2026-11-XX`。
2. **出口次序与 A13 不一致**：`return`、`raise`、`?`、`break`、`continue` 都先 `stackRestore` 再 `unwindTo`，回边和函数自然结束是先析构局部再恢复。A13 要求局部析构在前。现在观察不到，因为 `E0226` 禁止视图类型带钩子，所以不影响安全。绕过检查器时，前五条路径的钩子读视图都报 `STALE_REF`，后两条通过。建议统一为先析构后恢复。
3. **日志与代码不符**：日志写“谓词 `deferred` 按 Q4 放行”“受约束泛型正判”，代码要求严格等于 `yes` / `no`。实测 `<T: TrivialCopy>` 报 `E0310`，`<T: TrivialCopy + Send>` 通过。代码是对的，因为 `T: TrivialCopy` 可以实例化为视图，应改日志。
4. **`W0303` 不认常量泛型**：`fn f<const N: isize>() { new stack [N]u8 { … } }` 没有警告，但这里也可以写成栈数组。
5. **`while` 条件的迭代级水位没有用例**：日志 D3 专门处理 `cond`，但条件位目前写不了 `new stack`，即使放进调用实参或括号也报 `E0105`。`if` / `while` / `for` 头部不能写任何构造表达式，这是现存的解析限制。这段逻辑暂时走不到。

## 5. 对抗探针覆盖

**检查器，漏报探针（应报且报了）：**

- **逃逸：** 直接返回、经子切片、经 `id()`、`T?`、错误通道返回、元组、结构体、`new heap`、`mut` 形参、`mut` 形参字段、循环外绑定（`while`、`for`、嵌套循环内层到外层）、`Vec` push 与返回、`heap fn` 捕获、`fn[mut hold]` 写外层，都报 `E0203` / `E0205` / `E0207`。
- **`E0309`：** 非数组、结构体、裸标识符、`own` 操作数。
- **`E0310`：** `String`、`str`、`[]u8`、含视图结构体、带钩子结构体、`heap`、未约束泛型。
- **其他：** `E0345`（标注不符）、`E0221`（`drop s`）、`E0106`（`val` 写元素）、`E0313`（`fill` 超范围）。`W0303` 覆盖字面量、`const`、常量表达式、`sizeof`。`E0308` 覆盖 `heap`、`stack` 头和未知选项。

**检查器，误报探针（应通过且通过了）：** 只读与 `mut` 传参、块内赋给帧内绑定、循环内局部、帧级视图赋给循环内绑定、结构体带视图、平凡聚合元素。

**`jrt`：**

| 场景 | 结果 |
| :--- | :--- |
| 帧出口、`void` 与闭包的自然结束、箭头闭包 | 无泄漏 |
| `for` 区间、`for` 子切片、迭代回边 | 正确 |
| `:outer` 标签的 `break`、`continue` | 外层帧级缓冲仍有效，无泄漏 |
| `?`、`catch` 内 `return`、`?? return` | 正确 |
| 递归、结构体与数组元素返回、元素写隔离 | 正确 |
| 求值次序 | `n` 先于 `v`（`bump(mut k)` 探针实测）；生成代码先求两者再检查长度，符合 §2 第 5 条 |
| `n = -1` | `STACK_ALLOC_BAD_LENGTH` |

**未覆盖：** `for x in new stack …` 的迭代器形态，因为头部写不了构造表达式；`async` 与 `.await`，属 S3.1；真实字节上限，`jrt` 按元素数近似，日志已写明。

## 6. 合并状态

`S2.1` 基于 `a678710`，`develop` 已到 `26c1cc2`。试合并有 4 个冲突：`MEMORY.md` 和 3 个带 next/00 sha 的生成物（`GRAMMAR_CHECKLIST.md`、`jenny_grammar.spec.ts`、`syntax/index.gen.ts`）。生成物合并后重跑 `grammar-sync`，不要手工解决，然后重跑全量回归。

## 7. 处置建议

| 项 | 建议 |
| :--- | :--- |
| B1、B5、M1、Minor | 留在 S2.1 修 |
| B2、B3、B4 | **用户裁定（2026-11-02）：也在 S2.1 修。** 它们是现存缺陷，但 S2.2 的 guard 和句柄同样依赖这些路径，继续带着走会把类型混淆和悬垂带进后续切片 |
| 用例 | 上面每个反例都进语料，并在回测清单登记 |
| 模糊测试 | 增加能生成块形态分支、返回视图的闭包、错误类型 `fill` 的算子或种子，否则同类缺陷还会漏 |
| S1.6 结论 | B2、B3、B4 都在阶段 1 就存在，说明 S1.6 的“健全性缺陷 0”只对已有种子成立。这不推翻阶段 1 准出，但阶段 2 末复验要把这点算进去 |

修复后由验收线复验：逐条复跑本报告的反例，并用未用过的种子重跑模糊测试。

---

## 8. 复验（2026-11-02，`74830ac`、`3bb13b6`）

### 8.1 复现结果

| 项 | 实测 | 判定 |
| :--- | :--- | :--- |
| `regress.ts` | **25 / 26，E19 失败**；日志写 26/26 | **不通过** |
| `--catalog` | 309 / 309 | 通过 |
| E16 规范语料 | 364 条，run 302/302，gap 62，与日志一致 | 通过 |
| E18 / E20 / E21 / E22 | 35 / 39 / 15 / 17 | 通过 |
| E23 差分 | 干净 131，未验证 46，健全性缺陷 0 / 0 | 通过 |
| E24 基线 | 接受 187（干净 141，未验证 46），与清单一致 | 通过 |
| `fuzz.ts` 新种子 777001、31337 各 5000 次 | 健全性缺陷 0 / 0 | 通过，但不覆盖下面的缺陷 |
| 试合并 `develop`（生成物重跑 `grammar-sync`） | 除 E19 外全部通过，无语义冲突 | 通过 |

### 8.2 首轮发现项的状态

| 项 | 状态 | 说明 |
| :--- | :--- | :--- |
| B1 长度类型 | 部分关闭 | 规范已改 `isize`；`bool`、`str`、`f64`、`u8`、`u64` 等 19 个直接形态全拦，`isize`、`i64`、`.len()`、`.as<isize>()` 不误报；`jrt` 改为 `TypeConfusion`。残留见 C3 |
| B2 块形态分支 | 部分关闭 | 嵌套、`else if`、`match`、结构体字段、调用实参都报 `E0207`。残留见 C1 |
| B3 闭包 `return` | 部分关闭 | 块体 `return` 已查，含嵌套闭包和循环内。残留见 C2、R2 |
| B4 `fill` 类型 | 部分关闭 | 字面量、变量、调用、结构体、嵌套元素都报 `E0345`，8 个正例不误报。残留见 C3、N2 |
| B5 动态长度 | **关闭** | `new heap [n]`、`fill` 内、长度内、元素内、调用实参内都报 `E0344`；内层 `new stack` 不误报 |
| M1 基线 | **关闭** | |
| Minor 1–5 | **关闭** | 占位日期已改；出口次序已统一；日志已改；`W0303` 已认常量泛型；条件位水位登记为暂不可达 |

### 8.3 Blocker

**R1：`regress.ts` 是 25/26，不是 26/26。** 修复新增的测试用了 `rt.allocStack("x", 0n, S)`，`tsc` 报：

```text
tests/runtime/jrt_tests.ts(438,37): error TS2345: Argument of type '"x"' is not assignable to parameter of type 'Value'.
```

工作区干净，HEAD 就是 `3bb13b6`，直接跑 `tsc` 也是这个错误。日志“`tsc` 0 错误”“`regress.ts` 26/26”都复现不出。

**R2：B3 的修复引入误报（回归）。** 闭包返回捕获的视图现在报 `E0207`：

```jenny fragment
fn f(p: []u8) -> u8 {
    val g = fn[p]() -> []u8 { return p }   // E0207，修复前通过
    return g()[0]
}
```

core/03 §2 明确规定 `In(env)`（闭包的借用捕获与捕获的视图）**能**流出函数，`jrt` 运行也干净。修复重建 `Legal(ret)` 时只加了形参，没有加 `In(env)`。`fn[s]` 捕获帧内 `new stack` 视图同样被误报。

**C1：分支尾值引用分支内的绑定时，来源仍然丢失（B2 残留）。** `armTailExpr` 取到了尾表达式，但尾值是分支内声明的名字时，来源是空的：

```jenny fragment
fn f(n: i64, p: []u8) -> []u8 {
    return if n > 0 { val t: []u8 = new stack [n]u8 { fill: 7 }; t } else { p }   // 零诊断
}
fn g(n: i64, p: []u8) -> []u8 {
    val o: []u8? = new stack [n]u8 { fill: 7 }
    val s: []u8 = if o is some(v) { v } else { p }   // 零诊断
    return s
}
```

`jrt` 都报 `STALE_REF`。`match` 分支和 `hold = if …` 写入循环外绑定也零诊断。

**C2：箭头闭包不查（B3 残留）。** 修复只覆盖了 `return` 语句：

```jenny fragment
fn f(n: i64) -> u8 {
    val g = fn[n]() -> []u8 => new stack [n]u8 { fill: 0 }   // 零诊断
    return g()[0]
}
```

`jrt` 报 `STALE_REF`。

**C3：表达式类型未知时直接放行（B1、B4 残留）。** `assertCompat` 取不到类型就不报：

```jenny fragment
val s = new stack [!b]u8 { fill: 0 }                 // 零诊断
val s = new stack [c()]u8 { fill: 0 }                // c 是局部闭包，返回 bool
val s = new stack [o ?? true]u8 { fill: 0 }          // 零诊断
val s = new stack [e() catch true]u8 { fill: 0 }     // 零诊断
val s = new stack [n]u8 { fill: c() }                // 零诊断
```

`jrt` 报 illtyped。这是普遍问题，不限于 `new stack`：`val x: i64 = !b` 在 `develop` 上同样零诊断。

**N1：未标注类型的局部数组，切片可以直接返回（复验新发现，现存）。**

```jenny fragment
fn f() -> []u8 { var a = [3]u8 { fill: 0 }; return a[0..1] }      // 零诊断，jrt 报 UAF
fn g() -> []u8 { var a: [3]u8 = [3]u8 { fill: 0 }; return a[0..1] }   // E0207，正确
```

只差一个类型标注，结果就不同。`develop` 上相同。

另有一处待确认：`fn h() -> []u8 { var a: [3]u8 = [3]u8 { fill: 0 }; return a }` 也零诊断，`jrt` 没有报违例。core/01 §2 说 `[N]T` 可零成本降级为 `[]T`，按此 `h` 返回的是局部数组的视图，应报 `E0207`；但 `jrt` 里读到的值正常，这里可能是按值传出。两边不一致，请实施线确认后登记。

**N2：数组长度不参与类型比较（复验新发现，现存）。**

```jenny fragment
val a: [4]u8 = [3]u8 { fill: 0 }                                 // 零诊断
val s = new stack [n][4]u8 { fill: [3]u8 { fill: 0 } }           // 零诊断
fn g(a: [4]u8) -> u8 { return a[3] }  // g([3]u8 { fill: 0 }) 零诊断
```

`jrt` 按实际长度检查，只报 `INDEX_OUT_OF_BOUNDS`，看不出类型错误。`[4]u8` 和 `[3]u8` 大小不同，真实后端上这是内存错误。第一种写法在 `develop` 上相同。

### 8.4 Minor

1. **状态曾被提前翻转**：`73244c7` 在首轮不通过之后把计划、测试记录、总计划和 `MEMORY.md` 写成“独立验收通过”，当时没有通过报告。`3bb13b6` 已退回，当前状态正确。验收结论只能来自验收报告。
2. **`develop` 还没合入**：4 个冲突仍在。试合并证明没有语义冲突，但合入后要重跑全量。
3. **模糊测试只补了种子**：没有新增算子。C1、C2、N1 都不在种子形态里，5000 次也碰不到。

### 8.5 根因与建议

两轮的缺陷有同一个形态：**检查器遇到不认识的情况就放行。**

| 位置 | 不认识的情况 | 结果 |
| :--- | :--- | :--- |
| `collectOrigin` | 分支内的绑定、箭头闭包体 | 来源为空，视为合法 |
| `inferType` | 未标注的数组绑定 | 不算视图，跳过逃逸检查 |
| `typeOf` / `assertCompat` | `!`、局部闭包调用、`??`、`catch` | 类型未知，不报 |

（根因从现象和代码片段推断，实施线定位时确认。）

**规范现状的更正（写方案时核对）**：C3 和 N2 不全是实现问题。core/01 §1.4 第 5 条明文规定“未知类型不报，由 `jrt` 兜底”，第 2 条写的是“定长数组按元素兼容”。所以这两项的修复要改规范，见 [P-22](../design/archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md)。

逐个补形态就是 AGENTS §4 第 7 条说的连环补丁：第一轮的 B2、B3 修完，同一路径上又找出 C1、C2、R2。用户裁定先修结构，方案见 [P-22](../design/archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md)，计划见 [S2.1b](../plan/archive/s2_1b_checker_fail_closed_plan.md)。要点：

1. **`Origin` 改为默认拒绝**：视图类型的值算不出来源时报诊断，不当作合法；
2. **类型未知要可见**：先补齐 `typeOf`，再统计还有哪些表达式返回未知，登记后逐项处理；
3. **`compat` 比较数组长度**；
4. **模糊测试加算子**：生成块形态分支、分支内绑定、箭头闭包和未标注数组。

实测基线：视图逃逸矩阵 117 个非法组合漏报 38 个，全部在 `jrt` 上违例；类型矩阵 209 个组合漏报 60 个。

### 8.6 写方案时的新发现（2026-11-02）

调研 Q4 跳过点时又发现下面这些，都已纳入 [P-22](../design/archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md) §2.5、§2.6，不单独计入本轮 Blocker：

- **未声明的类型名零诊断**：`fn f(x: Nope)`、`struct S { a: Nope }`、`impl Nope for P`、`<T: Nope>`；
- **用户类型上不存在的成员零诊断**：`p.nope()`、`p.nope`、`P.nope()`；
- **规则只对简单写法生效**：`match c() { … }` 未穷尽、`c(300)` 超范围都零诊断。

前两项在 `develop` 上相同，不是 S2.1 引入。

