# 阶段 2 · S2.1 独立验收报告

> **日期**：2026-11-02
> **对象**：分支 `S2.1`，`c9303e6`（feat）、`aad7b84`（docs），基线 `a678710`
> **依据**：[总计划](../plan/next_full_implementation_plan.md) §3.4 每片验收清单与 S2.1 行；[next/07](../design/specs/next/07_stack_dynamic_alloc.md) §2、§3.1、§4、§5
> **方式**：只读核对、全量复跑、对抗探针。探针写在临时目录，检查器与 `jrt` 两侧各跑一次；未改实现。
> **结论**：**不通过（5 Blocker / 1 Major / 5 Minor）。** 切片的主体实现成立，实施线声称的验收项全部复现。但 `new stack` 的长度没有类型检查（本片引入），另有 4 项现存缺陷经 `new stack` 可达，其中 3 项是“接受 ∧ 违例或 illtyped”。在清零前不应进入 S2.2。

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
