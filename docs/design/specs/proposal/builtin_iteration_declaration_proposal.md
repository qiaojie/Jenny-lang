# `enumerate` 与 `iterate` 的内建声明提案（P-23）

> **提案编号**：P-23
> **状态**：论证中（2026-11-03 起草）。本稿不改现行规范，结论以用户裁定为准。
> **来源**：用户 2026-11-03 要求 `enumerate`、`iterate` 在 `builtin` 中显式声明并统一规范；S2.1b-3 验收报告（`docs/tests/2026-11-03_s2_1b_3_acceptance.md`，在 `S2.1` 分支）§10 的 R5-B9、J8
> **影响的规范卷**：next/00 §4.1、§7；next/10 表 1、表 4；next/08；core/01 §1.4；next/04 附录 D；surface/01 §3.1；P-17 §2.3；core/02 §4.5 一句（取决于 D9，属 L0，须纸面推演）。
> **影响的编译器消费者**：`sema/builtin_sync.ts`、`sema/builtins.ts`、`verify/decl_check.ts`、`verify/ownership_checker.ts`、`hir/desugar.ts`、`backend/js/gen.ts`
> **实测基线**：`99c4b90`，在同步生成物后的副本上跑；探针结果见 §6
> **分支说明**：本稿提交在 `develop` 供评估，但调研和实测都基于 `S2.1`。`develop` 上还没有 `S2.1` 的提交（含 `39daae9`、`99c4b90`）、next/10 的 `enumerate` 登记、core/01 的 `String` 例外和 P-22，所以 §1 第 2 行、D1-B、D5-C 和 §6 描述的是 `S2.1` 的现状。

---

## 1. 问题

“迭代”现在有五种说法，互相对不上：

| # | 出处 | 说法 | 问题 |
| :-: | :--- | :--- | :--- |
| 1 | next/00 §7.2 | `enumerate()` 是 `iter fn`，调用**不是值、无类型** | next/10 登记成普通方法 |
| 2 | next/10 表 4（`39daae9`） | `pub fn enumerate(self) -> Vec<(isize, T)>` | `val e = v.enumerate()` 过检查，`jrt` 没有这个方法 |
| 3 | P-17 §2.3（已拍板） | `for x in c` 对应 `marker.jni` 里的内部协议 Trait `Iterable<T>` | 没有落地，全仓库没有这个 Trait |
| 4 | `builtin_sync.ts` 手写 | 蓝图属性 `@builtin(..., iter_elem = "T")` | 不来自 next/10，检查器和 `jrt` 都不读 |
| 5 | `decl_check.ts` 的 `elemOf`、`mayBeIterable` | 手写的可迭代判定 | 和第 4 项不一致 |
| 6 | core/02 §4.5、next/00 附录 A `ForBinding` 注释 | 双绑定的末位可带 `own`，如 `for i, own x in own c.enumerate()` | next/00 §7.3 说消费式移交的唯一合法形态是 `for own x in own c`，并禁止 `yield own` |

另外，next/04 附录 D 和 00 号推演 Q5 用了 `c.iter()`，但 `iter` 是全局关键字，这个写法报 `E0105`；next/00 §7.1 的示例又叫 `items`。规范里没有一个名字是真正声明过的。

## 2. 提案

**主张：可迭代是类型的属性，`iter fn` 是函数的形态，两者分开声明，都以 next/10 为唯一出处。**

### 2.1 声明

`[]T`、`[N]T`、`Vec<T>` 各登记两个内建 `iter fn`：

```jenny fragment
impl<T> Vec<T> {
  /// 按序产出每个元素，语义见 §3.1
  pub iter fn iterate(self) -> T
  /// 按序产出（下标, 元素）二元负载，语义见 §3.2
  pub iter fn enumerate(self) -> (isize, T)
}
```

返回类型沿用 next/00 §7.1 的写法，表示每次 `yield` 的负载，不是容器。蓝图没有函数体，语义由 §3 的等价展开定义。

### 2.2 登记表

- **表 4 加一列“形态”：** `—` 表示普通函数，`iter` 表示内建 `iter fn`，写法仿照现有的 `retView` 列。`builtin-check` 校验蓝图 AST 的 `isIter` 与这一列一致。
- **表 1 加一列“迭代元素”：** 取代 `builtin_sync.ts` 手写的 `iter_elem`：

| 类型 | 迭代元素 |
| :--- | :--- |
| `[]T`、`[N]T`、`Vec<T>`、`SlotBuf<T>`、`Range<T>`、`RangeInclusive<T>` | `T` |
| `str`、`String`、`literal` | `char` |

检查器的 `elemOf`、`mayBeIterable` 和 `jrt` 都读这张表。

### 2.3 规则

1. 用户写 `iter fn` / `yield` 仍报 `E0109`，§7 节首的回归前置条件不变。内建 `iter fn` 现行。
2. 内建 `iter fn` 调用只能作 `for` 的迭代源，其他位置报新诊断码（暂名 `ITER_CALL_NOT_VALUE`）。`|>` 流源继续 deferred。
3. 单绑定配一元负载，双绑定配二元负载，不符报错。
4. 双绑定的迭代源只能是产出二元负载的 `iter fn`。
5. 消费式遍历和 `iter fn` 的关系见 D9，起草建议是不允许。
6. 编译器按解析到的内建条目判断，不再按方法名判断。

## 3. 语义：等价展开

next/00 §7.2 把原位展开定为定义，所以内建 `iter fn` 只要给出展开式，就不必另立语义。

### 3.1 `iterate`

```jenny fragment
for x in c.iterate() { body }
// 恒等于
for x in c { body }
```

### 3.2 `enumerate`

```jenny fragment
for i, x in c.enumerate() { body }
// 恒等于（$n 是不可见的循环内部变量）
var $n: isize = 0
for x in c {
  val i: isize = $n
  $n = $n + 1
  body
}
```

`$n` 先于 `body` 递增，所以 `continue` 不影响下标。由这个展开式可以直接推出：

| 性质 | 推导 | 现状 |
| :--- | :--- | :--- |
| 循环期容器结构冻结 | 外层就是 `for x in c`，core/02 §4.4 适用 | `v.clear()` 报 `E0202` ✅ |
| `x` 是借用绑定，三禁忌适用 | 同上，core/02 §4.3 | `w.push(own x)` 报 `E0211` ✅ |
| `i` 只读 | `val` 绑定 | `i = 3` 报 `E0106` ✅ |
| `UniqueMove` 元素不被移动 | `x` 是借用，没有构造元组 | `Vec<Vec<i64>>` 可遍历 ✅ |
| `break`、`continue`、嵌套都正确 | 普通循环 | `jrt` 干净 ✅ |
| 临时接收者活到循环结束 | 与 `for x in mk()` 相同 | `mk().enumerate()` `jrt` 干净 ✅ |

现有实现（`gen.ts`、`desugar.ts`）走的就是这条路径，所以 §3 主要是把已有行为写成规范。

## 4. 决策点

每项列出备选和建议。**建议只是起草时的判断，供论证。**

### D1：`enumerate` 是什么

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. 内建 `iter fn`（建议）** | 与 next/00 §7.2 一致；零分配；`UniqueMove` 元素可用 | 蓝图上要出现一个用户还不能写的形态 |
| B. 普通方法，返回 `Vec<(isize, T)>`（现状） | 不需要新形态 | 要分配；`UniqueMove` 元素无法放进元组，除非移动；违背 §7.2 |
| C. 取消方法，`for i, x in c` 直接表示带下标遍历 | 少一个名字，写法最短 | 改文法语义；`SlotBuf` 和字符串的下标含义要逐一定义；§7.2 第 5 条要重写 |

### D2：`iterate` 的名字，以及要不要有它

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. `iterate`（建议）** | 不是关键字，不改文法；和 `enumerate` 都是动词，读起来一致 | 比其他语言的习惯写法长；模型容易凭习惯写成 `.iter()` |
| B. `iter`，同时把 `iter` 改成上下文关键字 | 习惯写法；next/04 和 00 号推演不用改 | 改关键字表和文法，为一个方法名付出全局代价 |
| C. 不提供，只保留 `for x in c` | 没有重复写法，符合“同一语义只保留一种写法” | 将来惰性管道的流源要另想办法 |

无论选 A 还是 C，next/04 附录 D 都要改，`.iter()` 的 `E0105` 诊断也可以加一条修复提示。00 号推演是历史记录，不改。

**这一项需要重点论证**，见 §5 第 1 条：`iterate` 在 MVP 里和 `for x in c` 完全等价，它的价值只来自将来的 `|>`。

### D3：怎么声明 `iter fn` 形态

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. 表 4 加“形态”列（建议）** | 机器可读；有 `retView` 的先例 | 340 多行要机械地加一列 |
| B. 方法名单元格写 `iter fn enumerate` | 只动相关的几行 | 一格混两种信息，解析要特判 |
| C. 只写在 `@builtin` 属性或备注里 | 不动表结构 | 备注不进检查，现状就是这样出的问题 |

### D4：怎么声明容器可迭代

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. 表 1 加“迭代元素”列（建议）** | 简单；已有 `iter_elem` 属性可以直接生成 | 泛型约束表达不了“可迭代”，见 §5 第 3 条 |
| B. 落地 P-17 的 `Iterable<T>` Trait | 符合已拍板的提案；能写 `fn g<T: Iterable<E>>` | 要定义 Trait 的方法、用户能否实现、关联类型；范围明显变大 |
| C. 以有 `iterate` 方法作为可迭代的定义 | 只有一个概念 | `Range`、`SlotBuf`、字符串都要登记方法；`for x in c` 反过来依赖方法解析 |

选 A 要同批改写 P-17 §2.3 第 1 行。

### D5：字符串

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. `str`、`String`、`literal` 都能 `for c in s`，产出 `char`（建议）** | 与现有蓝图一致；三者行为统一 | 隐含“按字符不按字节”；UTF-8 解码不是 `len + 下标`，`jrt` 要新实现 |
| B. 都不能直接遍历，登记 `iter fn chars(self) -> char` | 单位写在名字上；将来加 `bytes` 自然 | 要多一个方法；`iter_elem` 要从蓝图删掉 |
| C. 现状：`str`、`literal` 能，`String` 不能 | 无 | `39daae9` 未经裁定写入 core/01；`literal <: String <: str` 中间一环不行 |

不管选哪个，字符串都不登记 `enumerate`：下标是字节还是字符有歧义。

### D6：二元负载怎么写

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. `-> (A, B)`，规定 `iter fn` 返回元组写法即二元负载（建议）** | 不改文法，§7.3 加一条即可 | 看起来像元组，其实不是；用户 `iter fn` 回归时，无法表达“产出一个元组值”，见 §5 第 2 条 |
| B. 新文法 `-> A, B`、`yield a, b` | 一眼能看出不是元组 | 改文法；MVP 用户写不了 `iter fn`，暂时只服务两个内建方法 |
| C. 不给签名，只在规范里写死 `enumerate` | 最省事 | 又回到不可机读的特判，违背本提案目的 |

### D7：非法位置的诊断

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. 新码（建议）** | 这是位置错误，修复方式也不同 | 多登记一个码 |
| B. 复用 `E0345` | 不加码 | 这个调用没有类型，“类型不符”的说法不成立 |

### D8：括号和条件表达式里的 `iter fn` 调用

现状：`for i, x in (v.enumerate())` 和 `for i, x in if c { v.enumerate() } else { w.enumerate() }` 都被接受，`jrt` 跑不了。

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. 迭代源必须直接是调用，括号也不行（建议）** | 规则最简单，语法层就能判 | 括号通常不改变含义，这里是例外 |
| B. 放行括号，`if`、`match` 仍拒 | 不让括号产生特例 | 要规定“括号透明”，`next/00` 目前未定义 |

### D9：`enumerate` 能不能消费式遍历

core/02 §4.5 和 next/00 的 `ForBinding` 注释允许 `for i, own x in own c.enumerate()`；next/00 §7.3 禁止 `yield own`，并说消费式移交只有 `for own x in own c` 一种写法。规范自相矛盾。现状是检查器接受，`jrt` 跑不了。

| 选项 | 优点 | 缺点 |
| :--- | :--- | :--- |
| **A. 不允许，`iter fn` 只产出借用（建议）** | 符合 §7.3；§3.2 的展开式一条就够；`enumerate` 的 `self` 始终只读 | 要改 core/02 §4.5 一句和 `ForBinding` 注释（L0，须纸面推演）；需要消费时自己维护计数 |
| B. 允许，作为 `enumerate` 的特例 | 符合 core/02 现行条文；消费时也能拿下标 | `own c.enumerate()` 里 `own` 修饰的到底是什么要另行定义；§7.3 要开例外；要多一条展开式和一个 `own self` 重载 |
| C. 新增 `for i, own x in own c`，不经过 `enumerate` | 消费和下标都有，不碰 `iter fn` | 和 D1-C 一样，给 `for` 加语义；只为一种少见写法 |

## 5. 需要重点论证的问题

**1. `iterate` 值不值得现在加？** 在 MVP 里，`for x in c.iterate()` 和 `for x in c` 完全等价，只是多一种写法。它的价值全部押在 `c.iterate() |> …` 惰性管道上。但 00 号推演 🟠-2 指出，`iter fn` 进 `|>` 和 §7.2 第 1 条、§8.1 的脱糖有矛盾，修复建议之一就是禁止 `iter fn` 进 `|>`。**如果走那条路，`iterate` 就没有用处了。** 所以 D2 其实依赖 🟠-2 的结论，两者最好一起定。

**2. 二元负载和真元组的边界。** 选 D6-A 后，用户 `iter fn` 回归时，`iter fn pairs(self) -> (K, V)` 是二元负载还是产出元组？如果一律算二元负载，就没法产出“一个元组值”给单绑定；如果按 `yield` 的写法区分，签名就不够用了。现在定 A，等于替将来做了决定。

**3. 泛型函数里的可迭代。** 现状是 `fn g<T>(c: T) { for x in c {} }` 被接受，`g(1)` 也被接受，运行时 illtyped（“期望 Vec，得到 int”）；而 `c.enumerate()` 报 `E0339`。D4-A 不能表达“`T` 可迭代”这个约束，所以这个不一致会留下来。要解决，就得选 D4-B，或者规定类型形参不能直接遍历。这也是 D4 最强的反对理由。

**4. `iter fn` 进蓝图的副作用。** `builtin-check` 解析蓝图时不经过特性门禁，所以 `pub iter fn` 能过；但门禁（`feature_gate.ts`）遇到 `isIter` 会报 `E0109`。其他消费蓝图的路径（包加载、`std-check`）要确认是否会触发，必要时按 `<builtin>` 属主豁免。

**5. `iterate`、`enumerate` 的接收者范围。** 本稿只登记 `[]T`、`[N]T`、`Vec<T>`。`heap Vec<T>` 经方法调用自动解开（现状可用）。`SlotBuf` 的下标是槽位号，含义不同，暂不登记；`Range` 没有需求。如果要加，都要单独论证。

**6. 元素的可变遍历。** 本稿不涉及。core/02 §4.4 引导用户写下标循环。如果将来要 `for mut x in c`，它和 `iter fn` 的关系要另外定。

## 6. 实测现状

全部在 `99c4b90` 上跑，`jrt` 栏只有“干净”才算验证过。

| 写法 | 检查器 | `jrt` | 本提案之后 |
| :--- | :--- | :--- | :--- |
| `for i, x in v.enumerate()`（`Vec`、`[]T`、`[N]T`、`heap Vec`） | 接受 | 干净 | 接受 |
| `for i, x in mk().enumerate()` | 接受 | 干净 | 接受 |
| `val e: Vec<(isize, i64)> = v.enumerate()` | 接受 | illtyped | 新码 |
| `v.enumerate().len()` | 接受 | illtyped | 新码 |
| `for p in v.enumerate()` | 接受 | 跑不了 | 报错（§2.3 第 3 条） |
| `for i, x in a`（`a: [](isize, i64)`） | 接受 | 跑不了 | 报错（§2.3 第 4 条） |
| `for own i, x in own v.enumerate()` | 接受 | 跑不了 | 报错（下标恒为按值绑定） |
| `for i, own x in own v.enumerate()` | 接受 | 跑不了 | 取决于 D9 |
| `for i, own x in v.enumerate()`（只有绑定带 `own`） | 接受 | 干净 | 报 `E0211`（两处 `own` 须同时出现） |
| `for i, own x in own v`（不经 `enumerate`） | `E0345` | — | 取决于 D9 |
| `fn g<T>(c: T) { for x in c {} }`，`g(1)` | 接受 | illtyped | 见 §5 第 3 条 |
| `for i, x in (v.enumerate())` | 接受 | 跑不了 | 取决于 D8 |
| `for i, x in if c { … } else { … }` | 接受 | 跑不了 | 报错 |
| `val g = v.enumerate` | `E0311` | — | 码待定 |
| `for x in c.iter()` | `E0105` | — | 取决于 D2 |
| `for c in s`（`str`、字面量） | 接受 | illtyped | 取决于 D5 |
| `for c in s`（`String`） | `E0345` | — | 取决于 D5 |
| `for x in s { val y: bool = x }`（`SlotBuf<i64>`） | 接受 | 未验证 | `E0345` |
| 用户定义 `fn enumerate(self) -> [2]i64`，`for x in q.enumerate()` | 接受 | 跑不了（被当成内建） | 普通方法 |

## 7. 取舍（AGENTS §4 第 1 条）

- **A（心智负担）：** 变好。查蓝图就能看到 `enumerate`、`iterate`，不用记特判。代价是 D2 选 A 时多一种写法。
- **B（静态安全）：** 变好。R5-B9 和 `SlotBuf` 的漏洞关闭，判定来自单一真值源。
- **C（零成本）：** 不受影响。不产生迭代器对象。

## 8. 不做的事

- 不开放用户 `iter fn` / `yield`；
- 不解决 `iter fn` 进 `|>` 的矛盾，只指出 D2 依赖它；
- 不定义用户类型如何变成可迭代；
- 除 D9 涉及的 core/02 §4.5 一句外，不改 core/02。

## 9. 裁定后的落地清单

论证结束后按结论调整。

1. **规范：** next/10 表 1、表 4；next/00 §4.1、§7；next/08；core/01 §1.4 第 1 条（撤销或确认 `String` 例外，见 D5）；P-17 §2.3 第 1 行；next/04 附录 D；surface/01 §3.1；D9 涉及的 core/02 §4.5 和 `ForBinding` 注释。
2. **生成物：** `builtin-sync`、`diag-sync`，涉及文法时加 `grammar-sync`。
3. **编译器：** `builtin_sync.ts` 读新列；`elemOf`、`mayBeIterable` 读表；三处按名字的判断改成按条目；`jrt` 跟进 D5。
4. **用例：** §6 每一行都进 35 号语料或 E28，并登记回测清单。
