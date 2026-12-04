# R15 S5 设计：带类型的 Core、唯一转换入口、检查器重写

> **归档（2026-11-10，验收线）**：✅ 已验收（R15 S5，[R15 验收报告](../../tests/2026-11-06_r15_acceptance.md) §7～§11）。
> **状态：** ✅ 用户已确认（2026-11-06，见 §10）。开工条件不变：`r15-s4-accepted`。
> - 定点复核已完成（[`T-20261106-r15-s5-recheck`](../../handoff/T-20261106-r15-s5-recheck.md)，附录 T），本线回复见附录 U，正文已按回复修订。外部成员的保守规则由用户裁定为候选 B（2026-11-06，§3.3）。
> - antigravity 独立评审见文末附录 R，本线回复见附录 S。正文已按回复修订。
> - 评审期间暂存的两项修订已经并入：`decl_check` 骨架与补丁退役（§4.1、§4.2），修法性质与补丁指标（§8、§9）。
> **作者：** `claude-acceptance`，2026-11-06。
> **依据：**
> - [不收敛报告](../../tests/2026-11-05_s2_1b_3_convergence_report.md) §4（结构原因）、§9.1 第二步、§9.3 第 2 条、§9.4；
> - [R15 计划](./s2_1b_r15_structural_plan.md) §3 Q1、Q4，§4 S5 行，§9.3（`P-25` 组 2 检查器部分、组 3、S0 移交项）；
> - [`P-25`](../../design/archive/v0.2-working-specs/proposals/view_conversion_and_dyn_origin_proposal.md) `v2.2`；
> - [S4 设计](./s2_1b_r15_s4_design.md)（S5 在 S4 的新 Core 上做）；
> - [R15 已知问题台账](../../tests/2026-11-06_r15_deferred_issues.md)。
> - **开工条件：** `r15-s4-accepted`。
> - **代码数字：** 都是 `8280a9e` 上的实测；开工时按 G0 重测。

## 1. 目标与不做

**目标：** 关掉不收敛报告 §4 的三个结构原因。

| 结构原因（报告 §4） | S5 的做法 |
| :--- | :--- |
| §4.1 类型推了三遍，转换不是节点 | 类型只由 `decl_check` 推一次，写到 Core 节点的 `ty` 字段；隐式转换写成 `coerce`，只在 `checkExprWithWant` 这一个入口产生（§3、§4）。`ownership_checker`、`gen` 只读不推 |
| §4.2 检查器按形状枚举，没有规则命中就接受 | `Origin` 合并为一个递归 `originOf`，按类型和转换记录计算；拿不到类型就拒绝（§5） |
| §4.3 补丁链 | 前两条落地后，5 张注解表、`exprDeclType`、`inferType`、`viewOnlyRecord` 这些补丁载体全部删除（§7 grep 门禁） |

另外还有两项：
- 落地 `P-25` 组 2 的检查器部分和组 3，规范卷同批切换（计划 §9.3）；
- 清掉台账里归属 S5 的全部条目。

**不做：**
- 不改 §9 以外的语言规则。
- 不做 C99 后端。
- 不改 `jrt.ts`：它在 S3 已经定为判定基准。如果 S5 发现 `jrt` 本身有错，登记后交用户，不在本段改。
- 不做 R3-B、R5-A（计划“不做”）。

## 2. 现状（`8280a9e` 实测）

| 位置 | 自己推类型 | 规模 |
| :--- | :--- | :--- |
| `decl_check.ts` | `typeOf(e, env): TypeExpr \| null`（`:4059`），调用 91 次。结果只用于检查，算完大部分丢弃 | 8064 行 |
| `ownership_checker.ts` | `inferType`（`sema/types.ts`），调用 42 处；类型表示是旧 Core 的 `CoreType` | 3058 行 |
| `gen.ts` | `exprDeclType` 13 处；向下传 `want`；`demoteSlice` 由 S2 删除；`storeDyn`、`argDemoted` 共 6 处 | 3398 行 |
| `sema/types.ts` | 只有 `ownership_checker`、`flow_summary` 和测试 `type_tests` 在用 | 1125 行 |
| `sema_notes` | 5 张表，以节点为键 | — |

**`Origin` 相关的方法：** `dynEraseOrigin`（`:270`）、`destViewOrigin`（`:284`）、`collectOriginIn`（`:301`）、`viewOrigin`、`viewOriginTracked`、`collectOrigin`（`:1300`）、`hostViewOrigin`、`reserveOriginRoots`、`calleeOrigin`、`reserveSiblingOrigin`，以及 `armOrg`、`armOrgArr` 两张表。

**拿不到类型时默认放行：** 比如 `ownership_checker.ts:857`，类型推不出就 `skip`，计数进 `unknownSites`。

## 3. 带类型的 Core

### 3.1 字段

Q1 已经确认“节点字段”，具体如下：

```ts
// core/ast.ts（S5 新增字段；只有 decl_check 写，写一次）
interface ExprBase {
  ty?: Ty;                       // 该表达式求值所得的类型，转换之前的
  coerce?: readonly Coercion[];  // 进入去向时的隐式转换链，从内向外依次应用；没有转换就不写
  inst?: Inst;                   // 调用点、构造点的实例化，取代 callInst、ctorInst
}
// 每一步都带目标类型 to；到达去向的类型 = effectiveTy(e) = e.coerce?.at(-1)?.to ?? e.ty
type Coercion =
  | { kind: "NumWiden"; to: Ty }                                        // 同符号无损拓宽（core/01 §1.4 第 2 条）
  | { kind: "LitWiden"; to: Ty }                                        // literal → str、literal → String（P-25 VC-2 两条都保留）
  | { kind: "NullLift"; to: Ty }                                        // S → T?、null → T?
  | { kind: "ResultLift"; to: Ty }                                      // S → T ! E、S ! E → T ! E
  | { kind: "ToDyn"; trait: TraitRef; mut: boolean; eraseTy: Ty; to: Ty }  // 栈 dyn / mut dyn
  | { kind: "ToHeapDyn"; trait: TraitRef; eraseTy: Ty; to: Ty };
```

- **转换写成字段，不写成包装节点：** Q1 原文是“显式的 `coerce` 节点”。这里改成挂在叶子上的字段，语义和包装节点等价：值先按 `ty` 求出，再按 `coerce` 依次转换后进入去向。
  - **好处：** 不用改写父节点的子指针，节点身份、span 都不变；S4 的 `coreOf` 缓存和测试也不受影响。
  - **请用户确认**（§10 第 1 项）。
- **为什么是数组（附录 R S5-R3）：** 规范允许转换组合，例如：
  - `val x: i64? = small_i8`：`NumWiden` 加 `NullLift`；
  - `val d: (dyn Tr)? = v`：`ToDyn` 加 `NullLift`；
  - `return small_i8`，返回类型为 `i64 ! E`：`NumWiden` 加 `ResultLift`。
- **不放进 `Coercion` 的三种：**
  - `never → T`：不需要运行时动作，`ty` 写 `never`；
  - 接收者自动解盒 `heap T → T`（core/02 §2.5）：记在调用节点的 `inst` 上；
  - 管道左端的 `mut`、`own` 合成（next/00 §8.1）：`check` 解析出被调签名后，直接写进 `CallArg.mode`，`borrow_cfg` 和 `gen` 都只读 `mode`。
- **`Coercion` 的种类以现行规范为准。** 上表来自附录 R 问题 6 的对照，本线核对了 core/01 §1.4 第 2 条。G1 时实施方再对照 core/01 §3、§4、core/02 §2.5、`P-25` §2.4 复核一遍；有没对应上的，停下登记，不自己加。
- **两阶段写入（附录 R S5-R2）：** “写一次”只有在探测和提交分开时才成立。下面几种情况都要先看子表达式，才能求出期望类型：泛型实参联合求解（core/01 §1.1 第 2 条，与实参顺序无关）、二元运算的公共类型、没有外层期望类型的分支合流、区间两端互推、闭包形参推导。
  - **探测：** `probeType(e, env)` 是纯函数，不写 `ty`、`coerce`、`inst`，也不报诊断；
  - **提交：** 求出期望类型后，对每个子表达式只调用一次 `check(e, want, env)`，由它写字段、报诊断；
  - **同一节点被提交两次就是内部错误。**
  - 现在的 `checkReturnExits`（`decl_check.ts:7419`）在 `blockLits` 之前就用函数入口的 `env` 求值，导致 8 个节点前后结果不同（附录 R 实测）。改为在 `check` 之后执行，直接读 `ty`。
  - **怎么做到“纯”**（附录 T 问题 5）：现在的 `typeOf`、`sigOf`、`instantiateSig`、`memberSig` 求类型时有四类副作用，即报诊断、`noteCall` / `noteCtor`、写模块级状态（`instUndet`、`assocAmbig`、`assocOverlap`）、`skip()` 计数。`synth` 和 `probeType` 共用一套实现，用一个 `probing` 标志区分：探测时这四类副作用全部屏蔽，提交时才落盘。G1 时实施方列出全部副作用点，逐一说明怎么屏蔽。
- **新字段不能被当成子树**（附录 T S5-T1，本线已核实）：`keyOf`（`decl_check.ts:7722`）、`type_wellformed` 的两处遍历等，用 `Object.keys` / `Object.entries` 反射遍历 AST，只跳过 `span`。挂上 `ty`、`coerce`、`inst` 以后，这些遍历会走进类型对象：
  - 例一：`.jn` 里的 `impl` 契约有 `ty`，配对 `.jni` 里的 `trait` 契约没有，`keyOf` 两边不等，误报 `E0507`；
  - 例二：`type_wellformed` 走进 `new heap x` 上挂的合成类型，多报 `W0301`。

  所以 **S5a 的同一个提交里**，要在 `core/ast.ts` 定义 `NON_CHILD_KEYS`（至少包括 `span`、`ty`、`coerce`、`inst`），全部反射遍历改为跳过它；G1 时列出全部反射遍历点（附录 T 给出了 10 处以上，以实测为准）。
  - S4 的 `grouped`、`pipe` **不放进** `NON_CHILD_KEYS`：它们是 S4 零差异基准的一部分，改动它们的遍历方式要单独评估，不在 S5a 做。

### 3.2 类型表示

现在有两套类型表示：`decl_check` 用的 `TypeExpr`（Surface 类型语法），`ownership_checker` 用的 `CoreType`（旧 Core）。

- **建议：** `Ty` 就用 `decl_check` 现有的 `TypeExpr`，但必须规范化。`CoreType` 改为由 `Ty` 经纯函数 `toCoreType(ty)` 得到，这个函数就是 `desugar.ts:96` 的 `coreType`，S4 时已经迁到 `core/types.ts`。
- **规范化的要求：**
  - 别名已经展开，包括所有路径段上的类型实参和 `dyn` 目标上的类型实参；
  - `Self` 已经代入；
  - 泛型实例化后的类型形参已经代入，这样台账里的 J15、J20p 自然关闭；
  - 比较类型时不看 span。
- **现有规范化函数的三处缺陷，在 S5b0 修**（附录 R S5-R5，本线已核实；评审建议放在 S5a，但修复可能改变诊断，放进 S5a 会破坏它的零差异要求）：
  1. `substSelf`（`decl_check.ts:1203`）没有处理 `TypeFn`、`TypeDyn`，落进 `default` 原样返回；
  2. 数组长度没有统一：`[0x3]i64`、`[3]i64`、`[1 + 2]i64`、`[N]i64` 的 `len` 形态各不相同，`coreType` 只认十进制串。规范化时按编译期常量求值，统一写成十进制串（core/01 §1.4 第 2 条：`[0x3]T` 与 `[3]T` 相等）；
  3. `typeSame` 带通配捷径（`:5228` 对未绑定名返回真，`:5240`、`:5244` 对空实参返回真），不满足等价关系。另写严格的 `tyEquals(a, b)` 供 `Ty` 比较，能力域的宽松比较保留原名，二者不混用。
- **还要一起修的三处**（附录 T 问题 2）：
  - `NewExpr` 定型时把 `params`、`brand` 写死成空（`decl_check.ts:4318`、`:4322`，本线已核实）。收紧比较之前必须先改成保留原值，否则 `shared(mutex)` 这类写法会误报 `E0345`；
  - 泛型代换后得到的 `[N]T`，长度也要统一成十进制串；
  - `TypeFn` 返回类型里的错误规格也要展开别名。

  这三处都放进 S5b0。
- **理由：**
  - `decl_check` 有 8000 行，换掉它的类型表示风险最大；
  - `gen` 本来就用 `TypeExpr`；
  - `ownership_checker` 只需要 `CoreType` 的形状判定，派生一次就够了。

这样做仍然是“只推一次”：派生是纯函数，不推导。

### 3.3 覆盖不变式（默认拒绝）

> **`decl_check` 结束时，只要它没有报错，每个产出值的 Core 表达式都必须带有 `ty`，并且不是未知类型。**

- `decl_check` 推不出类型的地方必须报诊断，例如 `E0348`、`E0345`，不允许静默跳过。
- 下游（`ownership_checker`、`gen`）遇到缺 `ty` 的节点：
  - 如果 `decl_check` 已经报过错，程序反正会被拒绝，可以跳过；
  - 否则就是内部错误，抛异常。语料和矩阵会把它记为崩溃，不算接受。
- `unknownSites` 和 `skip_audit` 里“类型未知”那一类应当降到 0。
- **基线（附录 R 问题 1，`cf2b22a` 实测）：** 200 个被接受的单元，1927 个值位置里，就地调用 `typeOf` 能拿到类型的占 72.2%；正常检查流程中从没对它调用过 `typeOf` 的占 31.6%（这是全部 2181 个表达式节点的比例）。主要缺口是字面量（`typeOf` 对 `LiteralExpr` 一律返回 `null`）、`null`、无 `else` 的 `if`、`void` 调用，以及从来不走 `typeOf` 的 `match`、`catch`。这些都要靠 S5b 的 `check` 补上。
- **不适用的节点**（附录 R S5-R1）：
  - **非值的语法位置：** `CallExpr.callee` 上的静态被调者、`FieldExpr.target` 上的类型、枚举或模块名（`Vec.new()` 的 `Vec`）、`ForStmt.iter` 上的 `iter fn` 调用（next/00 §7.2：不是值）。这些节点不要求有 `ty`。
  - **没有值的表达式：** `void` 调用、无 `else` 的语句级 `if`，`ty` 写 `void`，不写空。
- **外部成员按规范保留例外，显式标记**（2026-11-06 用户裁定，§10 第 3 项）：
  - **现行规范：** core/01 §1.4 第 5 条在 2026-11-02 已经改为“类型推不出一律拒绝”，取代了 M2 的 Q4 口径，同时保留三处例外：外部成员（本编译单元看不到的跨模块类型、导入别名等，不在本单元的证明义务内）、未放开的特性、已由姊妹门禁覆盖的情形。语料 `E0315-P2`（引用未装载包里的 `Point`）属于外部成员例外，**仍然接受**。
  - **S5 的做法：** 例外的节点也不能留空。`decl_check` 给它写一个明确的“外部不透明”类型（`Ty` 里的一个专门形态，带来源模块），覆盖不变式对它同样成立。
  - **保守规则（2026-11-06 用户裁定，附录 T 问题 9 的候选 B）：**
    1. 外部不透明的值处在有期望类型的位置时（比如 `return m.sqrt(x)` 在 `-> f64` 函数里，或者 `val v: T = ext()`），按期望类型定型，参与后续的所有权、移动、擦除检查；
    2. 没有期望类型，或者期望类型本身是视图（`str`、`[]T`）或 `heap dyn` 时，不允许把它作为视图返回，也不允许装进 `heap`、`shared`，分别报 `E0207`、`E0203`。

    附录 T 实测，现有语料里 68 个外部节点没有一处会被这条规则误伤。不允许静默跳过。
  - **附录 T.4 记载的“用户裁定候选 A”与本线的记录不符。** 本线向用户核实，用户选的是候选 B，以本节为准。
  - **单独计数：** `ty_audit` 和准出报告列出“外部不透明”节点的数量和出处，便于看出这个口子有没有被滥用。
  - **装载：** `corpus.ts:44` 没有装载子目录里的 `.jni`，导致 `E0504-P2` 等单元里的 `lib.W` 解析不了。这是工具缺陷，S5b0 修；修好以后能装载的包都要装载，不能用“外部不透明”掩盖装载问题。
    - 附录 T 问题 9 另外发现：`import std.io` 这类标准库模块限定调用（如 `io.println(...)`）解析不到签名，语料里有 33 处因此落进外部节点。S5b0 一并补上，让它们得到真实类型。
  - **C 动态库导入**（`E0204-P1`～`P8` 的 `m.sqrt(x)`）：按去向的期望类型定型，没有期望类型时写 `void`。G1 时核对 core/01 §1.4 第 5 条和 next/00 对 `import c` 的规定，有不符的停下登记。
- **断言什么时候打开**（附录 R S5-R6 第 2 点）：
  - S5a 只用 `ty_audit` 统计缺口，不抛异常，保证零差异；
  - S5b 落地 `check` 之后，缺口应降为 0；
  - S5d 起，`borrow_cfg` 和 `gen` 遇到缺 `ty` 的节点就抛内部错误。

## 4. 唯一转换入口 `checkExprWithWant`

裁定 9.3 第 2 条：`decl_check` 里只留一个按期望类型向下推的入口。

```
checkExprWithWant(e, want, env):
  控制流的壳（if / match / catch / ?? / 块尾）：把 want 推给每个不发散分支的尾值
  元组 / 数组字面量：按元素位型推（want 是元组就逐位，是数组就推元素类型）
  结构 / 枚举构造：按字段、载荷的声明类型推，类型实参已代入
  叶子：e.ty = 推出的类型；需要隐式转换就写 e.coerce，并在这里校验 E0203、E0512、E0515
```

- **全部值位置都改走这个入口。** 原稿只列了裁定 9.3 第 2 条的 7 类去向，评审（附录 R S5-R4、问题 5）按 next/00 文法补全为 12 类：

| # | 位置 | 期望类型从哪来 |
| :-: | :-- | :-- |
| 1 | `val` / `var` 初值 | 标注类型；没有标注时 `want` 为空，用推出的类型作绑定类型 |
| 2 | `const` / `static` 的值 | 声明的类型 |
| 3 | 字段默认值（结构体、枚举记录变体、错误记录变体）、形参默认值 | 字段类型、形参类型 |
| 4 | `=`、复合赋值的右值，左值里的下标 | 左值类型；重载的 `op=`、`[]=` 取对应形参类型；下标取 `isize` |
| 5 | 函数、方法、关联函数、闭包、函数值、管道的实参 | 对应形参类型（类型实参、`Self` 已代入） |
| 6 | `return`、`?? return e`、块尾、闭包箭头体 | 函数或闭包的返回类型 |
| 7 | `raise`、`requires … else e`、`yield` | 错误规格、`iter fn` 的产出类型 |
| 8 | 构造：记录字段、变体载荷、`T { e }`、`[len]T { … }` | 字段或载荷类型；标量构造取 `T`；数组构造的长度取 `isize`，元素和填充值取元素类型 |
| 9 | 数组、元组字面量的元素，`new` 的选项和操作数 | 按外层期望类型拆分；`new heap` 去掉 `heap` 一层；选项名未知时（已报 `E0308`）选项值仍要定型 |
| 10 | 类型里内嵌的常量表达式（数组长度、常量实参） | `isize`、对应常量形参的类型 |
| 11 | 条件：`if`、`while`、`guard`、`match` 守卫、契约子句（含结构体成员的 `invariant`）、`!`、`&&`、`\|\|`；`.jni` 的单行断言 `test a == b` | `bool`；`is` 左端和 `match` 被测式不给期望类型；单行断言两侧对称定型 |
| 12 | 其余算子内部：下标、区间、`??`、强制转换、`?`、`catch`、可选链、`for` 迭代源、`drop` 目标、表达式语句 | 各算子自己的规则；`for x: T in a..b` 把 `T` 推给区间两端（core/01 §1.1 约束 ⑬）。区间端点没有约束时**不设默认类型**（core/01 §1.1：孤立字面量报 `E0312`），只有顶层 `for` 的区间和下标里的区间按现行代码取 `i64`、`isize`（附录 T S5-T3） |

- **这张表由评审给出，本线没有逐行核对。** G1 时实施方对照 next/00 附录 A 再核一遍，有遗漏或不符的写进日志；第 2、3、7、10 类原稿没有列，尤其要核。
  - 附录 T 自查补了 5 处，已并入第 3、9、11、12 行。
  - `match` 和 `is` 里的字面量模式受被测式类型约束（core/01 §1.1 第 ⑦ 条），它们是模式，不在本表的值位置里。
- **结构体成员的 `invariant` 现在没有检查**（`decl_check.ts:7453` 只查了函数契约和循环不变式）。S5 补上以后会出现新的诊断，放进 S5b0，逐条列出。
- **`check` 往下推期望类型的节点**（附录 T S5-T2）：
  - 控制流的壳（`if`、`match`、`catch`、`??`、块尾）；
  - 字面量、`null`、数组和元组字面量、闭包；
  - 一元的 `-`、`~`，同类型的算术、位运算和移位；
  - `new`、`own`。

  其余节点先 `synth`，再在叶子上求转换链。**没有外层期望类型的壳**，先用 `probeType` 求出各分支的公共类型，再对每个分支尾执行一次 `check`，转换记在分支尾的叶子上，不记在壳上。
- **台账里的 S0-B2 由这一条关闭：** 嵌套元组的内层、调用实参位、返回位的元组和数组，以及泛型结构以 `dyn` 实例化，去向类型都能拿到，同级预约按 `originOf` 计算（§5.1）。

### 4.1 `decl_check` 内部结构：一个 `synth`、一个 `check`

> 2026-11-06 用户指示：“这些补丁要在重构中逐步替换掉，可以分步骤实施。”

**现状**（`8280a9e` 实测）：推导和检查拆成几套平行的遍历，各自递归整棵表达式树：
- `typeOf(e, env)`（`:4059`）自下而上推类型，不接收期望类型；
- `checkLit(e, expected, env)`（`:6099`）自上而下，名字是字面量检查，体内实际报 15 种诊断码，还写 3 张注解表、做 `match` 穷尽检查；
- `assertCompat`（`:5663`）、`sigOf`（`:3031`）各自再推一遍；
- 处理 `if` 的函数近 10 个：`typeOf`、`checkLit`、`assertCompat`、`literalValued`、`containsIterCall`、`exprDiverges`、`assertProvableOperand`、`checkIndexExpr`、`loopHasBreak` 等；
- “是不是字面量”有 5 个平行的判定函数：`literalOnly`、`literalValued`、`literalNaturalType`、`scalarLiteralOnly`、`litFits`；
- 带验收轮次或复验修复标记的注释，`decl_check` 有 153 行，`gen` 有 58 行，`ownership_checker` 有 23 行。

**目标结构：**

| 部件 | 职责 | 规则 |
| :-- | :-- | :-- |
| `synth(e, env)` | 推出 `e` 本身的类型，写 `e.ty` | 由 `typeOf` 改造而来 |
| `check(e, want, env)` | 就是 `checkExprWithWant`：把期望类型下推进控制流的壳，在叶子上做兼容判定、记录 `coerce` | 控制流的壳（`if`、`match`、`catch`、`??`、块尾）**只在这里处理**，`synth` 遇到壳也调用这里 |
| 派生判定 | 字面量、发散、含 `iter` 调用、可证操作数等 | 改读 `ty` 和 `coerce`，或者用一个通用的遍历工具（`fold`）实现；**不再各自手写对壳的递归**。5 个字面量判定合并为一个 |
| 规则检查 | 字面量范围（`E0312`、`E0313`）、`E0349`、`match` 穷尽、成员查找（`E0339`）等 | 从 `checkLit` 里拆出来，作为带类型 Core 上的独立检查，读 `ty`，不自己推导 |

**发散判定不能简单改成“`ty` 是不是 `never`”**（附录 T S5-T4，`exprDiverges` 的分支本线已核实）。全量语料上两者有 11 处不一致：
- `catch` 的处理块发散时，`exprDiverges` 算整个表达式发散，但它的值类型是成功分支解包后的 `T`，不能定为 `never`。所以块尾隐式返回的判定要单独保留这一种情形；
- 不穷尽的 `match`，所有臂都发散，`typeOf` 给 `never`，`exprDiverges` 不算发散。S5 统一为：穷尽并且所有臂都是 `never`，才定为 `never`；
- `DivergeExpr`（`?? return e`）在 `typeOf` 里是 `never`，`exprDiverges` 漏了这一种。

**`checkLit` 里各诊断码的归属：** 附录 T 问题 1 给出了一张表，哪些码和定型分不开、留在 `synth` / `check` 里，哪些可以拆成定型以后的独立检查。G1 时以这张表为起点核实。附录 T 说本节“列出的 15 个码”有误，但本节原文只写了“报 15 种诊断码”这个数量，没有列码，详见附录 U。

**完成标志：** 控制流的壳只出现在 `check`（以及通用遍历工具）里。S5f 用 grep 门禁核对：按函数统计对 `IfExpr`、`MatchExpr`、`CatchExpr`、`??`、`Block` 的分派，除这两处以外为 0。

### 4.2 补丁退役

补丁不一次性删除，在 S5 各步里逐步替换，`decl_check`、`gen`、`ownership_checker` 三个模块都包括在内。

1. **退役表：** G0 时实施方按标记（`R*`、`复验`、`验收修复` 等）和按形状的特判，列出三个模块的补丁，每个补丁一行，内容包括：位置、来源（哪一轮的哪个发现）、对应的用例（探针、矩阵格或语料）、由哪一步替换、状态。
2. **退役前先确认用例在：** 每个补丁都是为某个缺陷加的。替换它之前，那个缺陷的用例必须已经在门禁里。没有用例的，先补用例（G2），再替换。替换以后用例保持符合。
3. **每次只退役一组：** 一个提交只替换同一来源或同一种形状的补丁，附上本次的差异表。
4. **不允许“保留观察”：** 新结构已经覆盖的补丁，就要删掉。确实要保留的，比如它表达的是规则本身而不是形状特判，在退役表里写明理由，交验收线判定。
5. **S5f 准出：** 退役表里每一行都是“已替换”或者“保留且有理由”。

## 5. 检查器重写

### 5.1 `originOf`：一个递归

```
originOf(e) : Set<Token>      // 按 e.ty 和 e.coerce 计算，不看形状猜
  e.coerce 是 ToDyn：PlaceRoot(e) ∪ Origin(e)        // P-25 组 2；字面量取 Static，其余临时值取 Temp_stmt
  e.ty 不是视图类型，而且没有转换：∅
  其余情况按 Core 节点的种类递归，控制流壳取各分支的并集
```

- **合并掉的方法：** `dynEraseOrigin`、`destViewOrigin`、`collectOriginIn`、`collectOrigin`、`viewOrigin`、`viewOriginTracked`、`hostViewOrigin`、`calleeOrigin`、`armOrg`、`armOrgArr`。
- **按 `P-25` 删除的豁免：** `recordHasStorage`、`viewOnlyRecord`（计划 §9.3）。
- **同级预约（core/02 §2 第 2 条）：** 每个同级字段的 `originOf` 根进入预约，标量字段的 `Origin` 是空集，自然不进预约（R15-M1）。S0 的 `reserveSiblingOrigin`、`seqWant` 和 S4 留下的 `literalSlotTypes` 都删除。

### 5.2 块出口拦截局部令牌（`P-25` 组 3）

- 每个词法块（包括 `if` 臂和 `match` 臂）出口，计算块尾值的 `originOf`。命中本块声明的局部令牌，就报：块尾值经 `return` 或函数尾离开时报 `E0207`，其余报 `E0202`（Q4）。
- 删除按声明序号 `seq` 比较“谁活得更久”的放行路径（报告 §4.2 的 `NKlL6` 一类）。

### 5.3 `borrow_cfg` 拿类型的方式

- `borrow_cfg` 的节点带上对应 Core 节点的引用（`src`）。类型一律读 `toCoreType(src.ty)`，转换一律读 `src.coerce`。
- 删除 `inferType` 的全部 42 处调用，删除 `sema/types.ts`；`flow_summary` 和测试 `type_tests` 迁移到新的读法。
- **管道并入普通调用**（附录 R S5-R6 第 1 点，本线已核实）：`checkPipe`（`ownership_checker.ts:2738`）只调了 `checkCallModes`，没有调 `checkCall`（`:2639`）里的 `applyCallAbsorb`，所以 `x |> f(mut 视图去向)` 漏了来源吸收。这是起点就有的缺陷，登记为台账 D11。S4 之后管道已经是带 `pipe` 标记的 `CallExpr`，S5d 让 `borrow_cfg` 对它走普通的调用路径，删除 `checkPipe`，并补上回归探针。

### 5.4 `gen`

- 擦除代码只在带 `coerce` 的叶子处发出；`storeDyn`、`argDemoted` 和各个去向上的 `dyn` 特判全部删除（关闭 R15-B1、B4、B6）。
- 删除 `exprDeclType`，类型一律读 `ty`；`sema_notes` 的 5 张表改成读节点字段（`inst`、`ty`、`coerce`、`ForStmt` 上的 iter 标记），然后删除这个模块。

## 6. 规范和期望同批切换

按计划 §9.3 逐项执行，这里不重复列。补充两点：

- 规范卷 core/03 §3.1、§3.2，以及 next/01 §2.1，按 `P-25` §2.4 (4)、(5) 逐字替换，和检查器在同一个提交里切换（S5e）。
- 期望值的修改（矩阵、探针、语料）逐条写明依据。探针的期望由验收线给（计划 §2 第 6 条）：S5e 开工前，验收线把 `r15_probes.cases` 里 `ND*`、`NK*` 按 `P-25` 改好的期望交给实施方。
- **括号透明（台账 D12，2026-11-06 用户裁定）：** 分组括号只决定优先级，不改变判定。
  - **改判的 3 处：** `val x = (Pt { a: 1 })` 不再报 `E0311`；`for i in (0..3)` 按语法区间处理；`while (true)` 和 `while true` 一样算作发散。
  - **例外的 4 处：** `-(128)`（core/01 §1.1“直接作用于整数字面量”）、`heap (T?)`（`W0301` 文案）、`iter fn` 调用作迭代源和管道流源（next/00 §7.2、§8）。这 4 处条文已经明写了括号的作用，保持不变。
  - **落地：** 规范里目前没有这条一般规则，按[规范变更 SOP](../../rules/spec_change_sop.md) 写进 next/00 的表达式一节，并在上面 3 处条文旁注明。语料为 3 处各补一条正例；删除 S4 的临时措施 T4 对应的 3 个读取点。和检查器在同一个提交里切换（S5e）。

## 7. 分步

| 步 | 内容 | 行为 |
| :-: | :--- | :--- |
| **S5a** | `ty`、`inst` 写到 Core（§3），`sema_notes` 保留，但同时写节点字段。同一个提交里定义 `NON_CHILD_KEYS`，全部反射遍历改为跳过它（§3.1，附录 T S5-T1）。新增 `tools/ty_audit.ts`：在全部输入集上比较 `ty` 和 `inferType`、`exprDeclType` 的结果，列出不一致的位置，也就是三套推导分歧的实测证据；同时统计违反覆盖不变式（§3.3）的节点数，**只统计、不抛异常** | **零差异**（用 S4 的 `zero_diff` 证明）；`ty_audit` 的数字写进日志，只登记，不修 |
| **S5b0** | 规范化修复：`normalizeTy`、`tyEquals`、`toCoreType`，§3.2 的缺陷和“还要一起修的三处”；`corpus.ts` 装载子目录里的 `.jni`；`std` 模块限定调用的签名解析；结构体成员 `invariant` 的检查。每项一个提交 | 允许有差异，逐条列出依据。从 S5a 里拆出来，是为了让 S5a 保持零差异 |
| **S5b1** | `synth` / `check` 骨架（§4.1）和 `coerce`。7 类去向**逐类**改走 `check`，每类一个提交；`E0203`、`E0512`、`E0515` 的校验移到叶子 | 诊断可能有变化。每个提交附差异表，每条写明依据，只允许出现在转换相关的码上 |
| **S5b2** | 平行遍历退役（§4.1 第 3 行）：`literalValued`、`containsIterCall`、`exprDiverges`、`assertProvableOperand` 等改读 `ty` 或改用通用遍历；5 个字面量判定合并。每个函数一个提交，同时退役对应的补丁（§4.2） | 预期零差异。有差异，说明原来几套遍历本来就结论不一，逐条列出，并写明新结论的依据 |
| **S5b3** | 规则检查从 `checkLit` 拆出（§4.1 第 4 行），每一族规则一个提交；`checkLit` 最后只剩定型，并入 `check` 后删除 | 预期零差异；差异处理同 S5b2 |
| **S5c** | `gen` 改读 `ty`、`coerce`、`inst`（§5.4）；删除 `exprDeclType`、`sema_notes` | `jrt` 结论有变化，应当只是违例减少。列出每一条变化 |
| **S5d** | `borrow_cfg` 改读 `ty`、`coerce`（§5.3）；删除 `inferType`、`sema/types.ts`；落实覆盖不变式 | 诊断有变化（拿不到类型不再放行）。逐条列出 |
| **S5e** | `originOf`（§5.1）、块出口拦截（§5.2）；规范卷切换和期望迁移（§6、计划 §9.3） | 语义变更 |
| **S5f** | 清掉台账里归属 S5 的条目；网格 v2、R15 探针、留出探针全量复跑 | 准出 |

**验收节奏：** 按 2026-11-06 用户裁定，验收不退回。验收线在 S5a 之后和 S5f 之后各做一次独立验收，发现的问题记入台账；能在本段后续步骤里解决的，就在后续步骤里解决。

**S5a 是硬关口：** 它应该零差异。如果有差异，说明写 `ty` 时改了 `decl_check` 的行为，属于停止条件（§9 第 1 条），不能登记放行。

## 8. 检查清单

- [x] G0：在 `r15-s4-accepted` 上重测 §2 的数字，以及 `unknownSites`、`skip_audit` 里“类型未知”的数量。
- [x] G1：
  - 隐式转换种类的复核（§3.1）；
  - 12 类值位置表的复核（§4），原稿没有的第 2、3、7、10 类重点核；
  - 两阶段写入：哪些位置先 `probeType`、在哪里提交（§3.1）；
  - 类型规范化规则的核实：别名、`Self`、类型形参、数组长度（§3.2）。
- [x] G0 补充：
  - 补丁退役表（§4.2 第 1 条），覆盖 `decl_check`、`gen`、`ownership_checker`；
  - 形状普查：每种控制流的壳被哪些函数各自递归，作为 §4.1 的替换清单。
- [x] S5a：`ty_audit` 的数字；`zero_diff` 为 0。
- [ ] S5b1～S5e：每个提交的差异表，每一条都写明依据；退役的补丁在退役表里改状态，并附提交号。
- [ ] 补丁退役：没有用例的补丁先补用例再替换（§4.2 第 2 条）；S5f 时退役表每一行都是“已替换”或“保留且有理由”。
- [ ] 结构门禁：控制流的壳只在 `check` 和通用遍历工具里分派（§4.1 完成标志）；`checkLit`、`typeOf` 这两个名字不再出现。
- [ ] grep 门禁：
  - `inferType`、`exprDeclType`、`viewOnlyRecord`、`recordHasStorage`、`storeDyn`、`argDemoted`、`reserveSiblingOrigin`、`seqWant`、`semaNotesOf` 的出现次数为 0；
  - `sema/types.ts`、`sema/sema_notes.ts` 已删除；
  - `collectOriginIn`、`collectOrigin`、`dynEraseOrigin`、`destViewOrigin` 都并进了 `originOf`。
- [ ] 覆盖不变式：在全部输入集上，被接受的程序里缺 `ty` 的节点数为 0；`unknownSites` 为 0。
- [ ] 计划 §9.3 的全部项，包括“S0 移交项”。
- [ ] 台账里归属 S5 的条目全部关闭，每条附关闭它的提交。
- [ ] 修法性质（[实施 SOP](../../rules/implementation_sop.md) §4.1）：每个提交的修复表填“修法性质”；每步跑 `patch_census.py`，与 `r15-s4-accepted` 比较，增减写进日志。§4.2 的补丁退役表和修复表共用一套编号：退役表里的每一行，就是一项“补丁”或“临时措施”。

## 9. 准出

这里只列本设计新增的几条，原有准出见计划 §4 S5 行和 §9.3：
1. 网格 v2 的运行违例为 0，`illtyped` 为 0。
2. R15 探针、`p25_review` 探针、S0 留出探针两节全部符合。
3. 台账里归属 S5 的条目全部关闭。
4. 覆盖不变式成立，`unknownSites` 为 0。
5. `regress --full`、`--catalog` 全过；跑一个新种子的 fuzz，健全性缺陷为 0。
6. 台账里的临时措施 T1～T3 全部退役；S4 新登记的 T4（`grouped` 的读取方）按用户对 D12 的裁定处理完。
7. 补丁指标达到 G1 时定下的目标值：S5 的 G1 由实施方按 §4.1 的完成标志估出，验收线确认。R（轮次标记注释）只作参考，不作硬性考核：附录 T 估计其中八九十处会随旧分支删除自然消失，参考区间“226 → 130 以下”。

**停止条件：**
1. S5a 出现行为差异。
2. G1 发现规范没写到的隐式转换或去向（铁律 1）。
3. `jrt` 判定本身有问题，这一条不在本段改。

这三种情况都停下问用户，不登记放行。

## 10. 待用户确认

> **2026-11-06 用户确认：** 第 1、2、4、5 项按建议执行。第 3 项先按建议回复，随后本线发现建议的前提有误，更正后重新请示，用户选择“保留例外，显式标记”。正文已按此修订。

1. **转换写成叶子上的字段（§3.1），不写成包装节点。** 语义等价，节点身份不变。按评审意见改成了有序数组，用来表达组合转换。
2. **类型表示（§3.2）：** `Ty` 用规范化后的 `TypeExpr`，`CoreType` 由它派生；不另起第三套类型表示。规范化函数的三处缺陷在 S5b0 修。
3. **拿不到类型就拒绝（§3.3）；外部成员保留规范例外，显式标记。**
   - **更正：** 上一版把这一项写成“推翻 M2 的 Q4 裁定”，前提是错的。core/01 §1.4 第 5 条在 2026-11-02 已经取代了 Q4，并保留了“外部成员”例外。本线当时没有核对现行条文。
   - 用户在看到更正以后，选择**保留例外、显式标记**（§3.3）。
4. **验收节奏（§7）：** S5a 之后、S5f 之后各验收一次，问题记入台账，不退回；只有 S5a 必须零差异。
5. **`decl_check` 内部改为 `synth` / `check` 骨架（§4.1），补丁按 §4.2 逐步退役。** 2026-11-06 用户已给出方向（“逐步替换掉，可以分步骤实施”），这里请确认具体的拆法：S5b 拆成 S5b1～S5b3 三步，`checkLit` 里的规则检查拆成独立检查。代价是 S5 的工作量明显变大，接近重写 `decl_check` 的检查部分。

---

## 附录 R：独立评审（antigravity，2026-11-06）

> **评审任务：** [`T-20261106-r15-s45-review`](../../handoff/T-20261106-r15-s45-review.md)
> **评审基线：** 分支 `S2.1b-r15` HEAD `cf2b22a`（代码基线 `8280a9e` / `6f68988`），实测数据在 `git archive cf2b22a` 导出副本上采集。
> **评审结论：** **改后再交**（发现 **2 项 Blocker、3 项 Major、1 项 Minor**；修完下表 `S5-R1`～`S5-R5` 的设计缺陷与缺口后即可交用户确认并进入实施）。

### R.1 发现表

| 编号 | 级别 | 位置 | 问题 | 依据（`文件:行` 或实测） | 建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `S5-R1` | **Blocker** | §3.3、§7 | **§3.3 覆盖不变式（“每个产出值的 Core 表达式都必须带有 `ty`，并且不是未知类型”）在现行接受语料上存在 3 类结构性例外，未在设计中界定边界**：<br>1. **C-FFI 导入与未装载跨包类型**：`spec_corpus` 接受单元 `E0204-P1..P8` 含 `import c "libm.so" as m; return m.sqrt(x)`（C 动态库无 Jenny 签名声明）；`E0315-P2.jn` 含 `import geo.shapes.{Point}; val p: Point = ...; return p.x` 与 `val q = Foo { kind: 1 }; return q.kind`（专门测试未知名不透明 Q4）；`E0504-P2`、`E0505-P1`、`E0513-P1`、`E0514-P1` 因 `corpus.ts:44` 未加载子目录 `lib/mod.jni` 导致 `lib.W` 未解析；<br>2. **`void` 调用与无 `else` 的语句级 `IfExpr`**：现行 `sigOf` 对 `void` 函数/方法返回 `ret: null`（实测 38 处 `CallExpr` 如 `v.push`、`v.clear`、`assert` 返回 `null`），`IfExpr` 在 `elseBranch === null` 时返回 `null`（28 处）；<br>3. **语法上同为 `CoreExpr` 但非值的节点**：`CallExpr.callee`（直接函数名 `IdentExpr`、方法/关联函数/元组变体 `FieldExpr`）、`FieldExpr.target`（类型/枚举/模块宿主名如 `Vec.new()` 中的 `Vec`、`i64.MAX` 中的 `i64`）、以及 `ForStmt.iter` 上的 `iter fn` 调用（`next/00 §7.2` 规定 `iter fn` 调用不是值、无值类型）。 | `cf2b22a` 导出副本实测（见下 §R.2 问题 1）、[`compiler/tests/spec_corpus/E0204/E0204-P1/case.jn:11`](../../../compiler/tests/spec_corpus/E0204/E0204-P1/case.jn#L11)、[`compiler/tests/spec_corpus/E0315/E0315-P2.jn:11-20`](../../../compiler/tests/spec_corpus/E0315/E0315-P2.jn#L11)、[`compiler/src/backend/js/corpus.ts:44-46`](../../../compiler/src/backend/js/corpus.ts#L44)、[`compiler/src/verify/decl_check.ts:4423,4441`](../../../compiler/src/verify/decl_check.ts#L4423) | 1. 在 §3.3 明确排除上述第 3 类“非值语法节点”（`CallExpr.callee` 静态被调者、`FieldExpr.target` 类型/模块宿主、`ForStmt.iter` 的 `iter fn` 调用）；<br>2. 规定 `void` 调用和无 `else` 的 `IfExpr` 的 `e.ty` 写入 `VOID`（`TypeName "void"`），而非 `null`；<br>3. 修复 `corpus.ts` 加载子包 `.jni`；对 `import c` 外部调用按去向 `want` 定型（无 `want` 置 `VOID`）；明确 `E0315-P2.jn` 在 S5d 随“拿不到类型就拒绝”迁移或淘汰。 |
| `S5-R2` | **Blocker** | §3.1、§4 | **§3.1“同一节点 `ty` 只写一次”与规范要求的“按约束收集后统一求解（实参顺序无关）”存在冲突，缺乏显式的“纯探测（Probe）vs 提交写入（Commit）”两阶段协议**：<br>实测现行 `decl_check.ts` 在 200 个接受单元上对 `1,491` 个节点调用 `typeOf` 共 `3,062` 次（单节点最高 `12` 次），在 8 个节点上前后返回不同结果（因 `checkReturnExits` 在 `:7419` 用不含局部 `val`/`var` 的初始 `env` 提前调 `sigOf`），且 `notes.callInst` 发生 **93 次优先级覆盖（`prio 1 → 2`）** 与 **113 次同优先级归并**。<br>即便改为 `checkExprWithWant`，以下 5 类场景仍须先观察子表达式才能算出 `want`：① 泛型实参联合定型（`max(3, i64 { 5 })` 与 `max(i64 { 3 }, 5)` 等价，`core/01 §1.1` 第 2 条）；② 二元运算联合定型与拓宽（`val x: i16 = small_i8 + 200`）；③ 无外层 `want` 的 `if`/`match` 分支最小公共类型合流（`if c { 1 } else { x_i32 }`）；④ 区间两端互推（`for i in 0..n`）；⑤ 闭包形参/返回双向推导。 | `cf2b22a` 导出副本实测（见下 §R.2 问题 2）、[`compiler/src/verify/decl_check.ts:1502-1542,7419`](../../../compiler/src/verify/decl_check.ts#L1502)、[`docs/design/specs/core/01_types.md:39-44,86-88`](../../design/archive/v0.2-working-specs/specs/core/01_types.md#L39) | 1. 在 §3.1 与 §4 明确规定**两阶段协议**：约束收集期调用纯函数 `probeType(e, env): Ty \| null`（不写 `e.ty`/`e.coerce`/`e.inst`、不发诊断），求解出目标类型 `solvedWant` 后，仅调用一次 `checkExprWithWant(e, solvedWant, env)` 唯一写入 `e.ty`、`e.coerce`、`e.inst`；<br>2. 将 `checkReturnExits` 移到 `checkExprWithWant` 之后执行，直接读 `e.ty`，消除空 `env` 提前求值。 |
| `S5-R3` | **Major** | §3.1、§5.4 | **§3.1 的 `Coercion` 枚举遗漏 3 类现行规范隐式转换，且单值 `coerce?: Coercion` 无法表达复合转换链**：<br>1. **遗漏数值无损拓宽 `NumWiden`（`core/01 §1.4` 第 2 条）与二元运算位宽**：`i8→i16→i32→i64`、`u8→u16→u32→u64`、`u8→i16..i64`、`f32→f64`。§5.4 删除 `sema_notes`（含 `notes.binopTy`）后，若无 `NumWiden`（或 `BinaryExpr.ty`），`gen.ts` 将丢失算术位宽与拓宽信息；<br>2. **遗漏结果抬升 `ResultLift`（`core/01 §1.4` 第 2 条）**：`S → T ! E` 及 `S ! E → T ! E`（当 `S <= T`）；<br>3. **遗漏接收者自动解盒 `UnboxRecv`（`heap T → T`，`core/01 §4:220`）与管道左端 `mut` 合成（`next/00 §8.1`）**；<br>4. **§3.1 第 65 行注释笔误**：`P-25` §2.4 已废除 `literal → String`（须写 `.to_string()`），仅保留 `literal → str`；<br>5. **复合转换丢失**：规范允许转换组合（如 `val x: i64? = small_i8` 需 `NumWiden(i8→i64) + NullLift(i64→i64?)`；`val s: str? = "hi"` 需 `LitWiden + NullLift`；`val d: (dyn Tr)? = v` 需 `ToDyn + NullLift`）。单字段 `coerce?: Coercion` 只能记一步。 | [`docs/design/specs/core/01_types.md:74-82,193-220`](../../design/archive/v0.2-working-specs/specs/core/01_types.md#L74)、[`docs/design/archive/v0.2-working-specs/proposals/view_conversion_and_dyn_origin_proposal.md:148-165`](../../design/archive/v0.2-working-specs/proposals/view_conversion_and_dyn_origin_proposal.md#L148)、[`compiler/src/sema/sema_notes.ts:50`](../../../compiler/src/sema/sema_notes.ts#L50) | 1. 将 `ExprBase.coerce` 改为有序数组 `coerce?: readonly Coercion[]`（按从内向外顺序应用，无转换时不写），并规定 `effectiveTy(e) = e.coerce?.at(-1)?.to ?? e.ty`；<br>2. 在 `Coercion` 联合中补入 `NumWiden`、`ResultLift`（并在调用节点或接收者上记录 `UnboxRecv` 与管道 `mut` 合成）；<br>3. 修正 `LitWiden` 注释为仅 `literal → str`。 |
| `S5-R4` | **Major** | §4 | **§4 的 7 类去向未完整覆盖 `next/00` 文法中的另外 8 类值位置，若漏走 `checkExprWithWant` 将直接触发 §3.3 内部错误**：<br>未列入 7 类主表的语法值位置包括：① `ConstDecl.value` / `StaticDecl.value`；② `FieldDecl.default`（结构体与记录变体字段默认值）；③ `Param.default`（形参默认值）；④ `ConstructExpr` 的 `ScalarHead`（`i64 { e }`）、`ArrayHead`（`[len]T { ... }` 含 `len` 与 `fill`）、`NewExpr`（`options` 与 `operand`）、以及类型内嵌表达式 `TypeArray.lenExpr` / `TypeConstArg.expr`；⑤ `ClosureExpr.captures` 初值（`fn[k = e]`）；⑥ 布尔条件与契约位（`if`/`while`/`guard` 条件、`match` 守卫 `if g`、`requires`/`ensures`/`invariant`、`!`/`&&`/`\|\|`）、`RequiresClause.elseExpr`、`match` 被测式与 `is` 左端；⑦ `DivergeExpr.value`（`?? return e`）、闭包箭头体 `=> e`、`RaiseStmt.value`、`YieldStmt.value`；⑧ 运算符重载复合赋值 `a += b` / `a[i] = b`、下标 `a[i]`、以及 `for x: T in a..b` 的区间端点反向推导（`core/01 §1.1` 约束 ⑬）。 | [`docs/design/specs/next/00_syntax_and_control_flow.md:543-736`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L543)、[`docs/design/specs/core/01_types.md:55,68-73`](../../design/archive/v0.2-working-specs/specs/core/01_types.md#L55)、[`compiler/src/verify/decl_check.ts:7085-7465`](../../../compiler/src/verify/decl_check.ts#L7085) | 将 §4 扩展为完整的“语法值位置 → 期望类型 `want` 映射总表”（见下 §R.2 问题 5），确保 AST 中每一个值位置节点均由 `checkExprWithWant` 走过。 |
| `S5-R5` | **Major** | §3.2 | **现行 `decl_check.ts` 的类型规范化函数存在 3 处缺陷，直接复用会破坏 §3.2 的 `Ty` 唯一性与等价关系**：<br>1. **`substSelf` 漏掉 `TypeFn` 与 `TypeDyn`**：`decl_check.ts:1203-1229` 的 `switch` 未处理 `TypeFn`（落入 `default: return t`），导致 `fn(Self) -> Self` 中的 `Self` 未被代入；<br>2. **`normalize` 与 `toCoreType` 未统一折叠 `TypeArray.len`**：`[0x3]i64`、`[3]i64`、`[1 + 2]i64` 与 `[N]i64`（`const N: isize = 3`）在 `TypeArray` 上的 `len`/`lenExpr` 形态各异，且 `desugar.ts:110` 的 `coreType` 无编译期常量环境，无法将 `[N]T` 转为定长 `array`；<br>3. **`typeSame` 含通配符捷径（非等价关系）**：`decl_check.ts:5228,5240,5244` 将空 `segArgs`（如裸 `Vec`）和 `unknownTypeName` 当作任意实例化的通配符（`typeSame(Vec<i32>, Vec) === true`），破坏传递性。 | [`compiler/src/verify/decl_check.ts:307-408,1203-1229,5024-5052,5206-5292`](../../../compiler/src/verify/decl_check.ts#L1203)、[`compiler/src/hir/desugar.ts:96-143`](../../../compiler/src/hir/desugar.ts#L96) | 在 S5a 中建立统一的 `normalizeTy(t, ctx)`：① 补齐 `substSelf` 的 `TypeFn`/`TypeDyn` 分支；② 对 `TypeArray` 用 CTFE 求值并将 `len` 规范化为十进制数字串（如 `"3"`），供 `toCoreType` 直接读取；③ 提供严格结构等价函数 `tyEquals(a, b)`，与通配符容错分离。 |
| `S5-R6` | **Minor** | §5.1、§7 | **1. `ownership_checker.ts:2760` 的 `checkPipe` 漏调 `applyCallAbsorb`**：`checkCall`（`:2639`）依次调用 `checkCallModes` 和 `applyCallAbsorb`，而 `checkPipe`（`:2760`）只调了 `checkCallModes`，导致 `x \|> f(mut view_dest)` 漏掉 `mut` 视图形参的来源吸收；<br>**2. §7 中 `S5a` 与 `S5b` 的边界表述需澄清**：§7 写 `S5a` 统计违反 §3.3 覆盖不变式的节点数且保持零差异，而 `checkExprWithWant` 在 `S5b` 才落地——需明确 **§3.3 覆盖不变式抛内部错误的强断言在 `S5b`/`S5d` 开启**，`S5a` 仅由 `ty_audit.ts` 统计缺口基线而不抛异常。 | [`compiler/src/verify/ownership_checker.ts:2639-2642,2738-2761`](../../../compiler/src/verify/ownership_checker.ts#L2639)、S5 设计 §3.3 与 §7 | 1. S5d/S5e 将 `borrow_cfg` 的 `pipe` 与 `call` 合并（或补调 `applyCallAbsorb`），并新增 `x \|> f(mut view_dest)` 回归探针；<br>2. 在 §7 `S5a` 行注明：`S5a` 仅记录 `ty_audit` 基线（不开启缺 `ty` 抛错断言），`S5b` 切换 `checkExprWithWant` 后 `ty` 覆盖率达 100%，`S5d` 开启强断言。 |

---

### R.2 交接问题逐条回答（S5 相关：问题 1、2、5、6、7、8、9）

#### 问题 1：`typeOf` 覆盖率（S5 §3.3 的实证基线）

在 `git archive cf2b22a` 导出副本上对 `decl_check.ts` 的 `typeOf(e, env)` 注入探针，跑完 `spec_corpus`（182 个接受单元）、`library/`（8 个单元）、`benchmarks/`（10 个单元）共 **200 个检查器接受的单元**（函数/方法体内共 **2,181 个 `Expr` 节点**，其中剔除静态被调名 `CallExpr.callee`、`PipeExpr.callee` 与 `for` 的 `iter fn` 调用后共 **1,927 个值位置 `Expr` 节点**）。

同时测量两项指标：
- **指标 A（现行 `check()` 正常执行期间的真实调用覆盖率）**：`checkDeclRules` 正常跑完时，实际被传给 `typeOf` 并返回非 `null`、返回 `null`、以及**从未被传给 `typeOf`** 的节点占比；
- **指标 B（在每个节点的词法作用域 `env` 下直接调用 `typeOf(e, env)` 的推导能力覆盖率）**：对函数体内每个 `Expr` 节点就地调用 `typeOf(e, env)` 时返回非 `null` 与 `null` 的占比。

##### 1.1 按数据集汇总表（`cf2b22a` 实测）

| 数据集 | 接受单元数 | 函数体内 `Expr` 总数 | 值位置 `Expr` 数 | 指标 A：正常执行 `typeOf` 非 `null` | 指标 A：正常执行 `typeOf` 为 `null` | 指标 A：正常执行**从未调用 `typeOf`** | 指标 B：全节点就地 `typeOf` 非 `null` | 指标 B-Val：**值位置**就地 `typeOf` 非 `null` | 指标 B-Val：**值位置**就地 `typeOf` 为 `null` |
| :--- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| `spec_corpus`（接受） | 182 | 1,708 | 1,479 | 967 (**56.6%**) | 197 (11.5%) | 544 (**31.9%**) | 1,179 (**69.0%**) | 1,062 (**71.8%**) | 417 (**28.2%**) |
| `library/` | 8 | 141 | 120 | 76 (**53.9%**) | 10 (7.1%) | 55 (**39.0%**) | 100 (**70.9%**) | 87 (**72.5%**) | 33 (**27.5%**) |
| `benchmarks/` | 10 | 332 | 328 | 220 (**66.3%**) | 21 (6.3%) | 91 (**27.4%**) | 246 (**74.1%**) | 242 (**73.8%**) | 86 (**26.2%**) |
| **合计（Combined）** | **200** | **2,181** | **1,927** | **1,263 (57.9%)** | **228 (10.5%)** | **690 (31.6%)** | **1,525 (69.9%)** | **1,391 (72.2%)** | **536 (27.8%)** |

> 注：全部 `1,525` 个非 `null` 返回值均为具体 `TypeExpr`，其中 `<opaque>` 哨兵占比为 **0**（`OPAQUE` 在现行 `decl_check.ts` 中只写入局部绑定 `env` 与 `checkLit` 期望位，未被 `typeOf` 在接受单元上直接返回）。

##### 1.2 全量 2,181 个 `Expr` 节点按 `Expr.kind` 分布表（`cf2b22a` 实测）

| `Expr.kind` | 总节点数 | 值位置节点数 | 指标 A：正常非 `null` | 指标 A：正常 `null` | 指标 A：未调用 | 指标 B：全节点非 `null` | 指标 B：全节点 `null` | 指标 B-Val：值位置非 `null` 率 | 常年返回 `null` 或未调用的原因（代码位置） |
| :--- | --: | --: | --: | --: | --: | --: | --: | --: | :--- |
| `IdentExpr` | 768 | 673 | 607 (79.0%) | 32 | 129 | 698 (90.9%) | **70** | 92.3% | 70 个 `null` 中：18 个为 `CallExpr.callee`（如 `assert`），**52 个为 `FieldExpr.target` 中的类型/枚举/模块宿主名**（如 `Vec.new()` 的 `Vec`、`Color.Red` 的 `Color`、`i64.MAX` 的 `i64`、`m.sqrt` 的 `m`） |
| `LiteralExpr` | 392 | 392 | 0 (0.0%) | 127 | 265 | 0 (0.0%) | **392** | **0.0%** | `decl_check.ts:4499` 硬编码 `case "LiteralExpr": return null`（无期望类型不推导） |
| `FieldExpr` | 236 | 96 | 75 (31.8%) | 34 | 127 | 130 (55.1%) | **106** | 95.8% | 106 个 `null` 中：**102 个为方法调用的 `CallExpr.callee`**（如 `v.push`）；其余 **4 个值位置 `FieldExpr`** 来自未装载外部类型字段访问（`E0315-P2.jn` 的 `p.x`/`q.kind`/`r.y` 与 `E0513-P1` 的 `w.n`） |
| `CallExpr` | 234 | 215 | 160 (68.4%) | 27 | 47 | 196 (83.8%) | **38** | 82.3% | 38 个 `null` 包括：① **`void` 返回函数/方法调用**（`v.reserve`/`v.push`/`v.clear`/`assert` 等，`sigOf` 返回 `ret: null`）；② **多候选 `IT-5` 关联函数 `W.mk()`**（`E0518-P1.jn:15,17`，`typeOf` 传 `expected = null` 无法筛选候选）；③ **C-FFI 调用 `m.sqrt(x)`**（`E0204-P1..P5`）与跨包未装载类型方法调用（`E0204-P7`、`E0502-N2`、`E0504-P2` 等） |
| `BinaryExpr` | 212 | 212 | 200 (94.3%) | 0 | 12 | 212 (100.0%) | 0 | 100.0% | 12 个未调用位于语句顶层或带标注初值 |
| `ConstructExpr` | 74 | 74 | 67 (90.5%) | 0 | 7 | 74 (100.0%) | 0 | 100.0% | — |
| `IfExpr` | 54 | 54 | 1 (1.9%) | 0 | **53** | 26 (48.1%) | **28** | 48.1% | 53/54 从未被 `typeOf` 调用；28 个 `null` 为**无 `else` 的语句级 `if`**（`decl_check.ts:4423`）或分支含未定型字面量/`return` 发散块 |
| `SelfExpr` | 48 | 48 | 48 (100.0%) | 0 | 0 | 48 (100.0%) | 0 | 100.0% | — |
| `IndexExpr` | 19 | 19 | 19 (100.0%) | 0 | 0 | 19 (100.0%) | 0 | 100.0% | — |
| `CastExpr` | 16 | 16 | 16 (100.0%) | 0 | 0 | 16 (100.0%) | 0 | 100.0% | — |
| `UnaryExpr` | 16 | 16 | 6 (37.5%) | 2 | 8 | 6 (37.5%) | **10** | **37.5%** | 10 个 `null` 全为一元负号作用于整数字面量（如 `-1`、`-128`），因 `typeOf(e.operand)` 对 `LiteralExpr` 返回 `null`（`decl_check.ts:4103`） |
| `NewExpr` | 15 | 15 | 15 (100.0%) | 0 | 0 | 15 (100.0%) | 0 | 100.0% | — |
| `TypeQueryExpr` | 15 | 15 | 14 (93.3%) | 0 | 1 | 15 (100.0%) | 0 | 100.0% | — |
| `NullExpr` | 12 | 12 | 0 (0.0%) | 6 | 6 | 0 (0.0%) | **12** | **0.0%** | `decl_check.ts:4087` 硬编码 `case "NullExpr": return null` |
| `ClosureExpr` | 12 | 12 | 12 (100.0%) | 0 | 0 | 12 (100.0%) | 0 | 100.0% | — |
| `IsTestExpr` | 11 | 11 | 1 (9.1%) | 0 | **10** | 11 (100.0%) | 0 | 100.0% | 位于 `if`/`while`/`guard` 条件位时走 `bindCond`/`checkLit`，未调 `typeOf` |
| `MatchExpr` | 8 | 8 | 0 (0.0%) | 0 | **8** | 8 (100.0%) | 0 | 100.0% | 8/8 在正常检查中从未调 `typeOf`（只走 `checkLit`） |
| `ArrayLitExpr` | 8 | 8 | 1 (12.5%) | 0 | **7** | 8 (100.0%) | 0 | 100.0% | 空数组 `[]` 若出现，`decl_check.ts:4491` 亦返回 `null` |
| `OwnExpr` | 8 | 8 | 1 (12.5%) | 0 | **7** | 8 (100.0%) | 0 | 100.0% | 实参位 `own x` 由 `CallArg.mode` 承载，表达式位 `OwnExpr` 多数只走 `checkLit` |
| `OptChainExpr` | 8 | 8 | 8 (100.0%) | 0 | 0 | 8 (100.0%) | 0 | 100.0% | — |
| `GroupExpr` | 6 | 6 | 6 (100.0%) | 0 | 0 | 6 (100.0%) | 0 | 100.0% | S4 去糖后消除 |
| `PropagateExpr` | 5 | 5 | 5 (100.0%) | 0 | 0 | 5 (100.0%) | 0 | 100.0% | — |
| `CatchExpr` | 3 | 3 | 0 (0.0%) | 0 | **3** | 3 (100.0%) | 0 | 100.0% | 3/3 在正常检查中从未调 `typeOf` |
| `PipeExpr` | 1 | 1 | 1 (100.0%) | 0 | 0 | 1 (100.0%) | 0 | 100.0% | S4 去糖后消除 |

---

#### 问题 2：`CoreExpr.ty` 唯一写入一次的不变量是否成立（S5 §3.1）

**结论：只有在将“无副作用的约束探测（`probeType`）”与“带期望类型的最终定型提交（`checkExprWithWant`）”显式分离的前提下，唯一写入一次的不变量才成立（见 `S5-R2`）。**

1. **现行多次求值与覆写的实测证据（`cf2b22a`）**：
   - 在 200 个接受单元的 `1,491` 个被调用节点上，`typeOf` 共被调用 **`3,062` 次**（平均 `2.05` 次/节点；调用次数分布：`0次:690, 1次:790, 2次:402, 3次:142, 4次:24, 5次:23, 6次:35, 7次:39, 8次:14, 9次:6, 11次:10, 12次:6`）。
   - 有 **8 个节点**在同一次检查的不同 `typeOf` 调用中返回了不同结果（`E0339-P1.jn` 7 处、`library/std/env/mod.jn` 1 处）：原因是 `decl_check.ts:7419` 的 `checkReturnExits` 在 `blockLits` 之前用函数入口的初始 `env`（不含块内 `val`/`var`）调用 `sigOf`，导致块内变量 `v` 第一次求得 `null`、第二次在 `blockLits` 中求得 `Vec<i64>`。
   - `SemaNotes` 实测写入统计：
     - `notes.callInst`：首次写入 `140` 次，**优先级升级覆写（`prio 1 → 2`）`93` 次**，**同优先级归并 `113` 次**；
     - `notes.ctorInst`：首次写入 `61` 次，**优先级升级覆写 `2` 次**，**同优先级归并 `16` 次**。
2. **为什么单趟自顶向下 `checkExprWithWant` 仍需两阶段“探测 + 提交”**：
   - **泛型实参联合推导（`core/01 §1.1` 第 2 条）**：规范要求 `max(3, i64 { 5 })` 与 `max(i64 { 3 }, 5)` 等价，“实现按约束收集后统一求解，而非自左向右逐个锁定”。若在扫描第 1 个实参 `3`（或 `Box { v: 1 }`）时就调用 `checkExprWithWant` 写入 `e.ty`，此时 `T = i64` 尚未从第 2 个实参 `i64 { 5 }` 推出，第 1 个实参会误报 `E0312` 或写入未实例化类型；
   - **二元运算操作数互推与拓宽（`core/01 §1.1` 第 2 条）**：如 `1 + x_i8` 或 `val y: i16 = x_i8 + 200`，必须先探测两侧操作数的固有类型（或字面量属性），求出公共运算类型 `opTy`（如 `i8` 或 `i16`），再以 `want = opTy` 对左、右操作数分别执行一次 `checkExprWithWant`（从而在 `x_i8` 上一次性写入 `ty = i8` 与 `coerce = [NumWiden(i16)]`，在 `200` 上一次性写入 `ty = i16`）；
   - **无外层 `want` 的 `if` / `match` 分支合流（`core/01 §1.1` 第 2 条）**：如 `if cond { 1 } else { x_i32 }` 或 `if cond { a_i8 } else { b_i16 }`，必须先探测各非 `never` 分支的尾值类型，求最小公共无损拓宽类型 `lubTy`（`i32` 或 `i16`），再以 `want = lubTy` 对各分支尾执行 `checkExprWithWant`；
   - **区间端点互推（`core/01 §1.1` 约束 ⑬）**：`for i in 0..n`（`n: i32`）需先探测右端点 `n` 的类型 `i32`，再以 `want = i32` 定型左端点 `0`；
   - **闭包双向推导（`next/00 §6.3`）**：当闭包作为泛型高阶函数实参（如 `v.map(fn(x) => x + 1)`）时，需先由接收者/其余实参解出闭包形参类型，再进入闭包体一次性写入 `e.ty`。
3. **建模要求**：在设计中明确规定 `probeType(e, env): Ty | null` 是**纯只读查询**（不写 AST 字段、不报诊断），只在局部约束求解完毕后调用一次 `checkExprWithWant(e, solvedWant, env)` 完成唯一写入。

---

#### 问题 5：`checkExprWithWant` 的 7 类去向是否穷尽所有值位置（S5 §4）

**结论：S5 §4 现有的 7 类主表未穷尽 `next/00_syntax_and_control_flow.md` 附录 A 文法中的全部值位置，遗漏了 8 类位置（见 `S5-R4`）。**

完整对照 `next/00` 附录 A EBNF 与 `core/01 §1.4` 第 1 条后，建议将 §4 整理为如下 **12 类完整值位置与期望类型 `want` 映射表**：

| 序号 | 语法位置（AST 节点字段） | 期望类型 `want` 来源 | 草案 §4 原归类 |
| :-: | :--- | :--- | :--- |
| 1 | `ValStmt.value`、`VarStmt.value` | 声明标注类型 `s.type`（未标注时 `want = null`，校验 `isNominal` 后用推导出的 `value.ty` 回填绑定类型） | 第 1 类 |
| 2 | `ConstDecl.value`、`StaticDecl.value` | 声明必选标注类型 `d.type`（`const` 同时过 CTFE） | **遗漏（需补）** |
| 3 | `FieldDecl.default`（结构体与枚举记录变体字段默认值）、`Param.default`（函数形参默认值） | 字段类型 `f.type` / 形参类型 `p.type` | **遗漏（正文顺带提及，未入表）** |
| 4 | `AssignStmt.value`（`=` 与复合赋值 `+=` 等）及 `LValue` 下标段 `seg.index` | 普通 `=` 取左值类型 `lt`；重载 `op=` 取 `substSelf(opFn.params[1].type, lt)`；重载 `[]=` 取 `params[2].type`；左值路径中所有 `index` 段取 `want = isize` | 第 2 类（需补重载 `op=`/`[]=` 与左值下标） |
| 5 | `CallExpr.args[i].value`（函数、方法、关联函数、闭包、函数值、管道注入实参） | 对应形参类型 `param.type`（泛型已代入 `theta` 及 `Self`） | 第 3 类 |
| 6 | `ReturnStmt.value`、`DivergeExpr.value`（`?? return e`）、块尾值、闭包箭头体 `ClosureExpr.body`（`=> e`） | 当前函数/闭包的返回类型（`T ! E` 时允许 `T` 或 `T ! E`） | 第 4 类（需补 `DivergeExpr` 与箭头体） |
| 7 | `RaiseStmt.value`、`RequiresClause.elseExpr`、`YieldStmt.value` | `raise` 与 `requires ... else e` 取当前函数错误规范类型 `ret.error`；`yield e` 取 `iter fn` 产出负载类型 | **遗漏（需补）** |
| 8 | `ConstructExpr`：`RecordHead` 字段、`ScalarHead`（`T { e }`）、`ArrayHead`（`[len]T { items / fill }`），以及枚举元组变体构造 `E.V(e)` | 记录字段/变体载荷取声明类型（代入 `theta`）；`ScalarHead` 取标量类型 `T`；`ArrayHead` 的 `len` 取 `isize`、`items`/`fill` 取 `elem` | 第 5、6 类（需补 `ScalarHead` 与 `ArrayHead`） |
| 9 | `ArrayLitExpr.items`、`TupleExpr.items`、`NewExpr.options`、`NewExpr.operand` | 数组/元组按外层 `want` 拆解元素位型（无外层 `want` 时先探测首元素/各元）；`NewOption(level: e)` 取 `u16`；`new heap op` 取脱掉 `heap` 后的内层 `want` | 第 7 类（需补 `NewExpr`） |
| 10 | 类型内嵌常量表达式：`TypeArray.lenExpr`、`TypeConstArg.expr` | `TypeArray.lenExpr` 取 `isize`；`TypeConstArg.expr` 取对应常量泛型形参类型 `constParam.type` | **遗漏（需补）** |
| 11 | 布尔与条件位置：`IfExpr.cond`、`WhileStmt.cond`、`GuardStmt.cond`、`MatchArm.guard`、`ContractClause.expr`（`requires`/`ensures`/`invariant`）、`UnaryExpr(!)`、`BinaryExpr(&& / \|\|)` | 除 `is` 模式测试子句外，一律 `want = bool`；`is` 测试左端 `IsTestExpr.target` 与 `MatchExpr.scrutinee` 取 `want = null`（须可证非空） | **遗漏（需补）** |
| 12 | 其余内层算子与控制流：`ClosureExpr.captures` 初值（`fn[k = e]`）、`IndexExpr`、`BinaryExpr`（含 `..`/`..=`/`??`）、`UnaryExpr`、`CastExpr.target`、`PropagateExpr.inner`、`CatchExpr`、`OptChainExpr`、`ForStmt.iter`、`DropStmt.target`、`ExprStmt.expr` | 按算子各自规则传递或探测 `want`（其中 `for x: T in a..b` 将 `T` 作为区间端点 `want` 向下传递，`core/01 §1.1` 约束 ⑬） | **遗漏（需补）** |

---

#### 问题 6：隐式转换集合的完备性（S5 §3.1）

**结论：S5 §3.1 的 4 种 `Coercion` 不完备（缺 `NumWiden`、`ResultLift` 及接收者解盒/管道模式合成），且必须支持有序复合转换链 `readonly Coercion[]`（见 `S5-R3`）。**

对照 `core/01_types.md` §1.4 第 2 条、§3、§4、`core/02` §2.5、`next/00` §6.3/§8.1 与 `P-25`（`view_conversion_and_dyn_origin_proposal.md` `v2.2`）§2.4，现行规范允许的全部隐式转换完整清单如下：

| 规范章节 | 转换名称 | 源类型 → 目标类型 | `P-25` 状态 | S5 `Coercion` 建模建议 |
| :--- | :--- | :--- | :--- | :--- |
| `core/01` §1.4 (2) | 标量无损拓宽 | `i8→i16→i32→i64`、`u8→u16→u32→u64`、`u8→i16→i32→i64`、`u16→i32→i64`、`u32→i64`、`f32→f64` | 保留 | **`{ kind: "NumWiden"; to: Ty }`**（草案 §3.1 遗漏；`gen.ts` 靠它和 `BinaryExpr.ty` 替代被删的 `notes.binopTy`） |
| `core/01` §1.4 (2)、`P-25` §2.4 | 字符串字面量转借用切片 | `literal → str` | **唯一保留的视图转换**（`[N]T→[]T`、`Vec<T>→[]T`、`String→str`、`literal→String` 已由 `P-25` 组 1 废除） | `{ kind: "LitWiden"; to: Ty }`（修正 §3.1 注释：不含 `String`） |
| `core/01` §1.4 (2) | 可空抬升 | `S → T?`（当 `S <= T`）及 `null → T?` | 保留 | `{ kind: "NullLift"; to: Ty }`（`NullExpr` 本身 `e.ty` 直接定为 `T?`） |
| `core/01` §1.4 (2) | 结果抬升 | `S → T ! E`、`S ! E → T ! E`（当 `S <= T`） | 保留 | **`{ kind: "ResultLift"; to: Ty }`**（草案 §3.1 遗漏） |
| `core/01` §3.1、`P-25` §2.4 (4) | 栈借用 `dyn` 擦除 | 具体类型 `T → dyn Trait` / `mut dyn Trait` | 保留（`Origin = PlaceRoot(p) ∪ Origin(p)`） | `{ kind: "ToDyn"; trait: TraitRef; mut: boolean; eraseTy: Ty; to: Ty }` |
| `core/01` §3.1、`P-25` §2.4 | 堆所有权 `dyn` 擦除 | `heap T → heap dyn Trait` | 保留 | `{ kind: "ToHeapDyn"; trait: TraitRef; eraseTy: Ty; to: Ty }` |
| `core/01` §1.4 (2) | 底类型兼容 | `never → T` | 保留 | 发散表达式 `e.ty = never`，无需运行期转换动作 |
| `core/01` §4、`core/02` §2.5 | 方法接收者自动解盒 | `heap T → T`（当方法形参为 `self` / `mut self` / `own self`） | 保留 | 在接收者 `c.target` 上记 `{ kind: "UnboxRecv"; to: Ty }` 或记入 `CallExpr.inst` |
| `next/00` §8.1 | 管道左端 `mut` 模态合成 | `x \|> f()` 当目标形参为 `mut` 时合成 `mut` 借用 | 保留 | 在 `checkExprWithWant` 解析出被调签名后，直接将 `CallExpr.args[e.pipe.leftIndex].mode` 置为 `"mut"`（或 `"own"` 见 `gen.ts:2361`），使 `borrow_cfg` 与 `gen` 直接读 `CallArg.mode`！ |
| `next/00` §6.3 | 堆闭包向借用闭包子类型退化 | `heap fn(A)->B <: fn(A)->B` | `heap fn` 属 deferred | 预留设计槽位，MVP 已由 `E0109` 门禁拦截 |

- **为什么 `coerce` 必须是数组 `readonly Coercion[]`**：
  `core/01 §1.4` 第 2 条定义的相容关系 `S <= T` 支持传递组合，例如：
  - `val x: i64? = small_i8`：先 `NumWiden(i8 → i64)`，再 `NullLift(i64 → i64?)`；
  - `val s: str? = "hello"`：先 `LitWiden(literal → str)`，再 `NullLift(str → str?)`；
  - `val d: (dyn Tr)? = v`：先 `ToDyn(T → dyn Tr)`，再 `NullLift(dyn Tr → (dyn Tr)?)`；
  - `return small_i8`（在 `fn() -> i64 ! Err` 中）：先 `NumWiden(i8 → i64)`，再 `ResultLift(i64 → i64 ! Err)`。
  将字段定义为 `coerce?: readonly Coercion[]`，每个元素带目标类型 `to: Ty`，则转换前源类型为 `e.ty`，转换后到达去向的类型恒为 `e.coerce?.at(-1)?.to ?? e.ty`，`originOf` 与 `gen` 按数组顺序逐层处理即可，零歧义。

---

#### 问题 7：类型表示与规范化（S5 §3.2）

**结论：同意以规范化后的 `CoreTypeExpr` 作为 `Ty`（`CoreType` 由纯函数 `toCoreType(ty)` 派生），但必须在 S5a 修复现行 `decl_check.ts` 规范化函数中的 3 个缺陷（见 `S5-R5`）。**

核查 `decl_check.ts` 的 `expandAliasWithMap`（`:307-353`）、`substTypeParamsStatic`（`:355-408`）、`substSelf`（`:1203-1229`）、`expandTargetAlias`（`:5024-5048`）与 `typeSame`（`:5206-5292`）发现：
1. **`substSelf`（`:1203-1229`）漏掉 `TypeFn` 与 `TypeDyn`**：`switch (t.kind)` 处理了 `TypeName`、`TypeNullable`、`TypeRef`、`TypeArray`、`TypeSlice`、`TypeTuple`、`TypeResult`，未写 `case "TypeFn"`（直接走 `default: return t`），导致 `impl` 块或 `trait` 内方法签名含 `fn(Self) -> Self` 时 `Self` 未被替换。
2. **`TypeArray.len` 与常量泛型实参未规范化**：`[0x3]i64`、`[3]i64`、`[1 + 2]i64` 与 `[N]i64`（`const N: isize = 3`）在 `TypeArray` 上分别保存原文字面量串或 `lenExpr`，`normalize`（`:5050`）未调用 `evalArrayLenExpr` 将 `len` 统一折算为十进制整数串；同时 `desugar.ts:110` 的 `coreType(t)` 只认十进制 `/^\d+$/`，遇到 `[N]T` 或 `[1 + 2]T` 会将 `len` 算成 `null`（导致 `toCoreType` 退化）。因此 `normalizeTy` 必须在 `decl_check` 侧把已求值的数组长度写回 `TypeArray.len`（十进制串）。
3. **`expandAliasWithMap`（`:315`）只展开末段 `segArgs` 且忽略 `TypeDyn.target` 的泛型实参**：需递归展开所有路径段实参与 `TypeDyn.target.segArgs`。
4. **`typeSame`（`:5206-5292`）混有未实例化通配符逻辑**：`:5228` 对 `unknownTypeName` 返回 `true`，`:5240, 5244` 对 `aa.length === 0 || ba.length === 0` 返回 `true`。在 S5 中应提供纯结构等价函数 `tyEquals(a, b)`（在已规范化的 `Ty` 上做严格结构比较，忽略 `span`），不得混用通配符。

---

#### 问题 8：与 R15 结构收敛计划、已知问题台账（`D1`～`D7`）的一致性

逐项核对 [`s2_1b_r15_structural_plan.md`](./s2_1b_r15_structural_plan.md) §3（Q1～Q6）、§4 S5 行、§9.3 与 [`2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md)（`D1`～`D7`）：

| 来源项 | 内容 | S5 设计落点 | 核对结论 |
| :--- | :--- | :--- | :--- |
| 计划 Q1～Q6 | 显式转换字段、去糖集、视图转换收窄、块出口局部令牌拦截、J13/J16 在 S3 落地、旧 Core 改 `borrow_cfg` | S4 §3/§4、S5 §3/§4/§5 | 完全对齐 |
| 台账 `D1`（`R15-B5`） | `gen.ts` `storeDyn` 字段位/载荷位用 `rt.dynOf` 擦除 | S5 §5.4（`S5c`：擦除只在带 `coerce` 叶子发出，删 `storeDyn`） | 已覆盖 |
| 台账 `D2`（`R15-B6`） | `gen.ts` `val d: dyn Tr = m` 绑定重借用走 `rt.dynOf` | S5 §5.4（`S5c`：已定型 `dyn` 绑定无 `ToDyn` 转换，不发 `rt.dynOf`） | 已覆盖 |
| 台账 `D3`（`R15-B7`） | 块尾表达式逃逸块内局部借用（`P-25` 组 3） | S5 §5.2（`S5e`：块出口拦截局部令牌） | 已覆盖 |
| 台账 `D4`（`R15-B8`） | 返回路径穿透结构体字段追踪栈 `dyn` 局部源（`P-25` 组 2） | S5 §5.1（`S5e`：`originOf` 统一递归 + 删 `recordHasStorage`/`viewOnlyRecord`） | 已覆盖 |
| 台账 `D5`（`R15-M2`） | `decl_check` 算术能力检查只拦 `struct`/`enum`，漏拦切片/数组/元组/`dyn`/`fn`/`T?` | S5 §4（`S5b`/`S5f`） | **需在 §4 显式写出**：二元/一元算术与位运算在 `checkExprWithWant` 中统一改为白名单肯定条件（仅数值标量、满足候选集的类型形参、或声明了 `@operator` 的名义类型合法，其余一律报 `E0339`）。 |
| 台账 `D6`（`R15-M3`） | 泛型函数名作 `fn` 值缺类型实参 | S5 §3.3、§4（`S5b`/`S5f`） | 已覆盖（`IdentExpr` 落入 `TypeFn` 去向时由 `want` 推导 `inst`，无 `want` 报 `E0312`/`E0345`） |
| 台账 `D7`（`R15-m1`） | `r15_s0_holdout.ts` 硬编码源码快照漂移 | S5 §9（`S5f`） | 已覆盖 |
| **评审新发现** | `ownership_checker.ts:2760` `checkPipe` 漏调 `applyCallAbsorb` | S5 §5.3（`S5d`） | 见 `S5-R6`：管道在 S4 去糖为 `CallExpr`（且在 S5 §4 合成 `CallArg.mode`）后，`borrow_cfg` 可直接走 `checkCall`，自然补齐 `applyCallAbsorb`。 |

---

#### 问题 9：S5 分步（`S5a`～`S5f`）的切分粒度与顺序（S5 §7）

**结论：`S5a → S5b → S5c → S5d → S5e → S5f` 的顺序合理（`S5c` 先迁 `gen`、再在 `S5d` 迁 `borrow_cfg` 可行），但需澄清 `S5a` 与 `S5b` 的工作边界。**

1. **为什么 `S5c`（`gen`）可以先于 `S5d`（`borrow_cfg`）**：
   - `gen.ts` 与 `borrow_cfg`（`ownership_checker.ts`）是 `CoreModule` 的两个互不依赖的下游消费者（`gen` 不读 `borrow_cfg` 的任何输出）。
   - 在 `S5b` 完成 `checkExprWithWant` 并把 `ty`、`coerce`、`inst` 挂上 `CoreExpr` 后，先在 `S5c` 把 `gen` 切到读 `ty`/`coerce`/`inst`，可以立刻通过 `jrt` 参考执行验证 `decl_check` 写出的类型与转换是否正确（关闭 `R15-B1/B4/B5/B6`），再在 `S5d`/`S5e` 重写 `borrow_cfg` 与 `originOf`，故障隔离非常清晰。
2. **`S5a` 与 `S5b` 的边界澄清（见 `S5-R6`）**：
   - §7 写 `S5a` 把 `ty`、`inst` 写到 Core 且保持**零差异**，同时用 `ty_audit.ts` 统计违反 §3.3 覆盖不变式的节点数。
   - 如问题 1 实测所示，在 `S5b`（`checkExprWithWant`）落地前，现行 `decl_check` 在接受单元上有 `27.8%` 的值位置节点（如无 `typeOf` 调用的 `IfExpr`/`MatchExpr`/`LiteralExpr` 等）未写入 `ty`。因此应在 §7 中明确：
     - **`S5a`**：在 `core/ast.ts` 上增加 `ty`/`coerce`/`inst` 字段与 `normalizeTy`/`toCoreType`，在现有 `typeOf`/`checkLit`/`noteCall`/`noteCtor` 顺手记录 `e.ty` 与 `e.inst`，编写 `tools/ty_audit.ts` 实测分歧数与缺 `ty` 节点基线，**此时不开启“缺 `ty` 抛内部错误”断言**，确保 100% `zero_diff`；
     - **`S5b`**：落地 `checkExprWithWant` 与 `coerce?: readonly Coercion[]`，使接受程序的值位置 `e.ty` 缺失数降为 `0`；
     - **`S5d`**：在 `borrow_cfg` 与 `gen` 侧正式开启 §3.3“缺 `ty` 即抛内部错误”的强断言。

---

### R.3 待用户确认项（S5 §10 第 1～4 项）评审意见

1. **S5 §10 第 1 项（转换写成叶子上的字段 `coerce`，不写成包装节点）：**
   - **同意（附修改要求）。** 挂在表达式节点字段上可保持 AST 节点身份、`span` 与 `coreOf` 缓存不变，语义与包装节点等价；但必须按 `S5-R3` 将类型从单个 `Coercion` 改为有序数组 **`coerce?: readonly Coercion[]`**，以表达 `NumWiden + NullLift`、`LitWiden + NullLift`、`ToDyn + NullLift`、`NumWiden + ResultLift` 等复合隐式转换。
2. **S5 §10 第 2 项（`Ty` 用规范化后的 `TypeExpr`，`CoreType` 由它经纯函数 `toCoreType(ty)` 派生）：**
   - **同意（附修改要求）。** 不引入第三套类型表示能大幅降低 8,000 行 `decl_check` 与 3,400 行 `gen` 的迁移风险；但必须在 S5a 按 `S5-R5` 修复 `substSelf` 漏 `TypeFn`/`TypeDyn`、`TypeArray.len` 未经 CTFE 规范化为十进制串、以及 `typeSame` 通配符污染结构相等的问题。
3. **S5 §10 第 3 项（拿不到类型就拒绝，§3.3）：**
   - **同意（附边界界定）。** 将“推不出类型就 `skip` 放行”改为 fail-closed 是根治漏报的核心举措；需按 `S5-R1` 在 §3.3 明确排除非值语法节点（`CallExpr.callee` 静态被调者、`FieldExpr.target` 类型/模块宿主、`ForStmt.iter` 的 `iter fn` 调用），并将 `void` 调用与无 `else` 的 `IfExpr` 定型为 `VOID`。
4. **S5 §10 第 4 项（验收节奏：S5a 之后、S5f 之后各验收一次，只有 S5a 必须零差异）：**
   - **同意。** `S5a` 是连接 S4 零差异基线与 S5 重写的锚点，必须零差异；`S5b`～`S5e` 涉及 `P-25` 组 2/组 3 语义切换与旧漏报/误拒收口，在 `S5f` 统一按新规范与矩阵/探针准出最为高效。


---

## 附录 S：本线对附录 R 的回复（claude-acceptance，2026-11-06）

**方法：** 每条会改动设计的论断都先对代码或条文核实，再决定是否采纳。核实用的是当前 HEAD 的源码，代码与评审基线相同；行为探针在 `f9cab00` 的导出副本上跑。

### S.1 逐条处理

| 编号 | 核实 | 处理 | 正文改动 |
| :-- | :-- | :-- | :-- |
| S5-R1 | 成立：`typeOf` 对 `LiteralExpr`（`decl_check.ts:4483`）、`NullExpr`（`:4087`）一律返回 `null` | **采纳。** 外部成员的处理交用户裁定。**更正：** 本行原来写的是“与 M2 的 Q4 直接冲突”，这不对。core/01 §1.4 第 5 条在 11-02 已经取代 Q4，并保留了外部成员例外。用户在看到更正后裁定保留例外、显式标记 | §3.3 写入实测基线、不适用的节点、`void` 定型、外部成员的处理；§10 第 3 项改写 |
| S5-R2 | 成立：`checkReturnExits` 在 `blockLits` 之前用函数入口的 `env` 求值（`:7419` 前后） | 采纳 | §3.1 加入两阶段写入（`probeType` 只探测，`check` 只提交一次） |
| S5-R3 | 第 1～3、5 点成立：core/01 §1.4 第 2 条列了数值拓宽、可空提升、结果提升。**第 4 点不成立：** 评审说 `P-25` 废除了 `literal → String`，但 `P-25` VC-2 和 Q2 都写明保留（提案第 84、88、361、653 行） | 第 1～3、5 点采纳；第 4 点不采纳 | §3.1：`coerce` 改为有序数组，补 `NumWiden`、`ResultLift`；`LitWiden` 保留 `literal → str` 和 `literal → String` 两条；解盒记在 `inst` 上，管道模态写进 `CallArg.mode` |
| S5-R4 | 本线没有逐行核对 | 采纳评审的 12 类表，**注明由评审给出**，G1 时实施方复核 | §4 用 12 类表替换原来的 7 类列表 |
| S5-R5 | 成立：`substSelf` 的 `switch` 没有 `TypeFn`、`TypeDyn`；`typeSame` 在 `:5228`、`:5240`、`:5244` 有通配捷径 | 采纳，**但修复时机从 S5a 改到新的 S5b0**：修复可能改变诊断，放进 S5a 会破坏它的零差异要求 | §3.2；§7 新增 S5b0 |
| S5-R6 | 成立：`checkPipe` 只调了 `checkCallModes`，没调 `applyCallAbsorb`。这是起点就有的缺陷 | 采纳；登记台账 D11；S5d 让管道走普通调用路径 | §5.3；§3.3 写明断言的打开时机 |

### S.2 评审回答里不采纳的部分

1. **问题 8 的台账对照表：** 表里的 D1～D7 和评审基线 `cf2b22a` 上的台账对不上。
   - 表里写的是 D1 = `storeDyn`、D2 = 绑定重借用、D3 = 块尾逃逸、D4 = 返回路径、D5 = 算术能力检查、D6 = 泛型函数名作值、D7 = 探针快照。
   - 台账实际是 D1 = S0-B2（同级 `dyn` 擦除边）、D2 = 泛型结构 `Origin`、D3 = `E0211` 疑似误报、D4 = R15-B7、D5 = 方法调用的约束校验、D6 = 52 条探针、D7 = `docs_audit` 误报。
   - 所以这张表和据此提出的“§4 写出算术能力白名单”都不采纳。
   - 本线自己的对照：D1、D2、D4 由 §4、§5.1 关闭；D3 由 §5.1 按网格 v2 的期望关闭；D5 由 S5b1 统一约束校验关闭；D6 在 S5f 逐条复核；D7 不属于 S5。
   - 同一张表里的“计划 Q1～Q6 …… J13/J16 在 S3 落地”也和计划 §3 不符，不采纳。
2. **问题 6 表格里“`literal→String` 已由 `P-25` 组 1 废除”这一句：** 理由同 S5-R3 第 4 点。

### S.3 评审没有覆盖、本线补充的

- **修法性质与补丁指标：** 用户在评审期间新增了要求（[实施 SOP](../../rules/implementation_sop.md) §4.1）。已并入 §8、§9。
- **`decl_check` 骨架与补丁退役（§4.1、§4.2）：** 也是评审期间暂存的修订，这次一起并入。这部分没有经过评审，原本打算提的第 11 问没有发出。第 11 问的四个子问题由 S5 的 G0、G1 实测回答：形状普查、补丁退役表、`checkLit` 拆分清单。

---

## 附录 T：定点复核（antigravity，2026-11-06）

**复核基线与实测方法：**
- 仓库分支 `S2.1b-r15`，基线提交 `9734257`（`[claude-acceptance] docs(r15): T-20261106-r15-s5-recheck 派发 S5 定点复核`）。
- 所有实测与反例复现均在 `git archive HEAD | tar -x -C <scratch>/s5_recheck` 导出的独立副本（提交 `9734257`）上执行，工作区源码、语料与真值源零改动。

### T.1 发现表

| 编号 | 级别 | 位置 | 问题 | 依据 | 建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `S5-T1` | **Blocker** | §3.1 (`:31–44`)、§7 `S5a` (`:252–255`) | **`S5a` 在零拷贝 `CoreExpr`（与 `SurfaceExpr` 同一对象引用）上直接挂载 `ty?: TypeExpr`、`coerce?: readonly Coercion[]`、`inst?: CallInst` 时，编译器内 10 处使用 `Object.keys`/`Object.entries`/`Object.values` 反射遍历 AST（仅跳过 `k === "span"`）的通道会把 `e.ty`/`e.inst`/`e.coerce` 当成语法子树遍历或序列化，直接打破 `S5a` 全量回归零差异要求** | 在 `9734257` 导出副本上实测复现两类必现回归：<br>1. `decl_check.ts:7726` 的 `keyOf`（被 `checkTraitImpl` 在 `:7806, 7835, 7861` 调用比较 `requires`/`ensures`）：当 `TraitDecl` 在配对 `.jni` 蓝图（不进 `checkDeclRules` 的 `file.items` 循环，`trait` 契约表达式无 `ty`）、`ImplDecl` 在 `.jn`（`:7587` 先跑 `visitFn` 给 `impl` 契约挂 `ty`，`:7592` 再调 `checkTraitImpl`）时，`keyOf(traitExpr) !== keyOf(implExpr)`，合法的等式契约（如 `requires x >= 0`、`requires x % 2 == 0`）从 `[]` 变成误报 `E0507_IMPL_PRECONDITION_STRENGTHENED`；<br>2. `sema/check.ts:103–104` 在 `checkDeclRules` (`:81`) 之后运行的 `checkForbiddenTypes` (`type_terms.ts:152`) 与 `checkTypeWellformed` (`type_wellformed.ts:134, 151`) 会递归进 `e.ty`/`e.inst` 中的新建 `TypeExpr`：实测 `val x: i64? = 1; val p: heap (i64?) = new heap x` 在 `new heap x` 上挂 `e.ty = TypeRef("heap", TypeNullable(i64))` 后，诊断从 1 条 `W0301` 变为 2 条 `W0301`；若写 `val p = new heap x` 则从 0 条变为误报 `W0301`。<br>全部 10 处通用反射点：`feature_gate.ts:72`、`surface_terms.ts:157`、`type_terms.ts:152`、`type_wellformed.ts:134 & 151`、`decl_check.ts:2699` (`scanTypeidParams`)、`:5501` (`probeRef`)、`:6963` (`checkLit` default)、`:7688 & 7702` (`R9-M5` `scan` & `boundNames`)、`:7726` (`keyOf`)、`bounds_prover.ts:291, 464, 517, 654`、`effect_inferencer.ts:1006` | 在 `S5a`（或 S4 的 `core/ast.ts`）统一定义 `NON_CHILD_KEYS = new Set(["span", "ty", "coerce", "inst", "grouped", "pipe"])`，在全部通用反射遍历与 `keyOf` 中跳过 `NON_CHILD_KEYS` |
| `S5-T2` | **Major** | §3.1 (`:75–84`)、§4.1 (`:177`) | **`coerce` 挂点与 `check(e, want, env)` 下推列表矛盾：** ① §3.1 (`:83`) 规定控制流壳（`if`、`match`、`catch`、`??`）本身不挂 `coerce`，转换记在各分支尾叶子上；但 §4.1 (`:177`) 的 `check(e, want, env)` 下推列表漏掉了 `CatchExpr`、`BinaryExpr("??")`、`UnaryExpr("-"/"~")`、`BinaryExpr(算术/位/移位)`、`NewExpr`、`OwnExpr`。若它们走“其余走 `synth(e)` 再算 `e.coerce = solveCoerce(act, want)`”，不仅会在 `CatchExpr`/`??` 壳上挂 `coerce`（违反 §3.1），还会使 `x ?? 0`、`f() catch 0` 在 `i32`/`dyn Tr` 位无法向分支下传 `want`；② 无 `want` 的控制流壳（如 `val x = if c { a_i8 } else { b_i16 }`）走 `synth` 合流为 `i16` 时，若不回头对各分支尾执行 `check(armTail, lubTy)`，窄分支尾叶子上的 `[NumWiden(i16)]` 会丢失 | `core/01_types.md` §1.1 (`:19–25`)、§1.4 (`:145–155`)；`decl_check.ts:5718–5761, 6367–6418` | 1. 在 §4.1 将 `CatchExpr`、`BinaryExpr("??")`、`UnaryExpr("-"/"~")`、`BinaryExpr(算术/位/移位)`、`NewExpr`、`OwnExpr` 补入 `check` 下推分支；<br>2. 明确控制流壳在 `want === null`（走 `synth`）合流求出 `lubTy` 后，须对各分支尾执行 `check(armTail, lubTy)` 写入分支尾叶子的 `coerce` |
| `S5-T3` | **Major** | §4 第 10 类 (`:166`) | **§4 第 10 类对区间 `a..b` 与 `for` 绑定类型下传的描述有两处偏离规范与现行代码：** ① 写“同为无标注字面量落默认 `i64`”，但 `core/01_types.md` §1.1 (`:39`) 规定“Jenny 不为无约束字面量设定默认类型……孤立出现报 `E0312`”，现行 `decl_check.ts:6257–6263` 对一般 `BinaryExpr(".."/"..=")` 不设默认 `i64`（故 `for i in (0..3)` 报 `E0312`，即 S4 §2 括号敏感表 `#5`），仅在 `ForStmt` 顶层未加括号 `iter.kind === "BinaryExpr" && !iter.grouped` (`:7166–7171`) 和下标切片 `a[0..3]` (`:6051`) 给无类型端点赋予 `i64`/`isize`；② 写“`for x: T in iter`：`iter` 无 `want`”，但当 `for x: T in a..b` 或 `for x: T in (a..b).iterate()` 有单绑定类型标注 `T` 时，`decl_check.ts:7171, 7195`（P-23 §2.3 第 7 条）会将 `T` 作为 `want` 下传给区间端点（如 `for x: u8 in 0..200` 定型为 `u8`） | `core/01_types.md` §1.1 (`:39`)、`decl_check.ts:6257–6263, 7166–7200`、`s2_1b_r15_s4_design.md:62` (`#5`) | 修正 §4 第 10 类：一般 `BinaryExpr(".."/"..=")` 的端点 `want = probeType(left) ?? probeType(right) ?? elemOfRange(want)`（无约束报 `E0312`）；`ForStmt` 顶层 `!iter.grouped` 区间端点 `want = (second === null ? itemType : null) ?? probeType(left) ?? probeType(right) ?? i64`；`(a..b).iterate()` 在 `second === null && itemType !== null` 时向 `callee.target` 传 `want = Range<itemType>` |
| `S5-T4` | **Major** | §4.2 (`:218`) | **§4.2 写“`exprDiverges(e)` 退化为 `isNever(e.ty)`”在全量语料上存在 11 处实测分叉：** ① **9 处** `exprDiverges = true` 但 `typeOf != never`（全为 handler 块发散的 `CatchExpr`：`E0347-P1.jn:36:16`、`E0707-N1.jn:15:5`、`W0708-N1.jn:15:5`、`library/std/{fs,io,net,process}/mod.jni` 共 6 处），因 `decl_check.ts:4891` 把 handler 发散的 `CatchExpr` 算作发散，而 `CatchExpr.ty` 是成功分支解包类型 `T`（如 `i64`）；若退化为 `isNever(e.ty)`，`E0347-P1.jn:36`（函数体为 `compute(21) catch err { panic(...) }` 且无 `return` 关键字）会因 `blockDiverges = false` 在 `:7637` 误报 `E0345`（缺少返回语句）；② **2 处** `isNeverTy(typeOf) = true` 但 `exprDiverges = false`（`E0337-N1.jn:10:3`、`E0337-N2.jn:8:3`），因 `typeOf` (`:4438`) 对非穷尽但全臂发散的 `MatchExpr` 未查 `matchExhaustive` 即返回 `never`，而 `exprDiverges` (`:4887`) 要求 `matchExhaustive` 为真；③ `DivergeExpr` 在 `typeOf` (`:4391`) 返回 `never`，在 `exprDiverges` (`:4881–4900`) 却返回 `false` | `decl_check.ts:4207–4212, 4391, 4438, 4881–4900` 及 `9734257` 导出副本全量 5,206 个表达式节点实测（详见问题 4） | 1. `MatchExpr` 在 `synth`/`check` 中须满足 `matchExhaustive(e, env)` 且全臂 `never` 才定型为 `never`（非穷尽时定型 `OPAQUE`）；<br>2. 切勿把 handler 发散的 `CatchExpr` 定型为 `never`（其值类型是 `T`），在 `checkReturnExits`/`blockDiverges` 中保留对尾位 `CatchExpr` handler 发散的单独判定（或在 `S5b0` 修正 `E0347-P1.jn:36` 的隐式尾位返回） |
| `S5-T5` | **Minor** | §4.1 (`:192`) | **§4.1 所列 `checkLit` 的 15 个诊断码与 `decl_check.ts` 实际代码不完全吻合：** `E0215`、`E0223` 在 `decl_check.ts` 中出现 0 次（在 `ownership_checker.ts`/`feature_gate.ts`），`E0342` 仅在顶层别名/常量环检测（`:1599, 1700`），`E0109` 实际由 `feature_gate.ts`/`type_wellformed.ts` 报；而 `checkLit`（`:6099–6974`）及直接辅助函数实际还发射 `E0203`、`E0205`、`E0307`、`E0309`、`E0310`、`W0303`、`E0319`、`E0340`、`E0343`、`E0344`、`E0346`、`E0347`、`E0512`、`E0515` 共 14 个码 | `decl_check.ts:2070, 2089, 2953, 3640, 4500, 4760, 6099–6974` | 按问题 1 的完整归属表更新 §4.1，明确 9 个留在 `synth`/`check` 的内生码与 13 个抽为定型后只读 `e.ty`/`e.coerce`/`e.inst` 的独立节点规则码 |
| `S5-T6` | **Minor** | §4 12 类表 (`:153–168`) | **对照 `next/00` 附录 A 全产生式逐条自查，12 类表漏列 5 处细节：** ① 第 3 类漏写 `ErrorDecl` 记录变体字段默认值（`ErrorVariant` `:553` 复用 `FieldList -> FieldDecl`，`decl_check.ts:7458` 已检查）；② 第 9 类 `NewOption` (`:680`) 在未知选项名报 `E0308` 后，现行 `decl_check.ts:6748–6754` 未递归 `o.value`，S5 须以 `want = OPAQUE` 定型 `o.value` 以满足 §3.3 覆盖断言；③ 第 11 类未单列结构体成员 `InvariantClause.expr` (`:560`) 与 `InvariantBlock.exprs` (`:561`)（现行 `decl_check.ts:7453` 漏检了结构体 `invariant` 表达式）；④ `.jni` 单行断言 `BlueprintTest` (`:750`) 的左右表达式；⑤ `PatternLiteral` (`:743`) 在 `match`/`is` 中按 `core/01 §1.1` 第⑦条受 `scrutinee.ty` 约束 | `next/00_syntax_and_control_flow.md:553–750`、`decl_check.ts:6748, 7453–7462` | 在 §4 表中补齐上述 5 处；结构体 `invariant` 补检若触发诊断变化归入 `S5b0` |
| `S5-T7` | **Minor** | §2 (`:21`)、§9 (`:287–296`) | **§9 未给 `patch_census.py` 的 `R` 类（226 处）设参考演进区间：** 实测抽样 20 处（及全量 69 个唯一标签）证实所有 `R` 虽均有回归测试守住，但 `decl_check.ts` 的 148 处 `R` 中有约 80～90 处直接写在即将被 S5 整块删除的 `literalOnly`/`literalValued`/`assertCompat`/`checkLit` 分支上 | `patch_census.py` 实测与问题 3 抽样 | 在 §9 表中补充 `R` 的参考演进区间（如 `226 → ≤ 130`，注明随旧分支删除自然消解、不作硬性削减考核，由回归与矩阵守住行为） |

---

### T.2 问题 1～11 逐条回答

#### 问题 1：`checkLit` 诊断码拆解（§4.1）

对 `decl_check.ts:6099–6974`（`checkLit` 本体）及其直接调用的 `checkConstruct` (`:4681`)、`checkMatchExhaustive` (`:4825`)、`checkPatternShape` (`:4485`)、`checkErasure` (`:2038`)、`instantiateSig` (`:2935`)、`memberSig` (`:3609`) 进行全量梳理，§4.1 列出的 15 个码与漏列的 14 个码归属如下：

1. **根本不在 `checkLit` 中的码（4 个，应从 §4.1 删除）：**
   - `E0109`：由 `feature_gate.ts` / `type_wellformed.ts` 发射；`decl_check.ts` 仅在 `:5611` 用 `moduleGated` 抑制衍生错。
   - `E0215`、`E0223`：在 `decl_check.ts` 中出现 **0 次**（分别在 `ownership_checker.ts` 与 `feature_gate.ts`）。
   - `E0342`：在 `decl_check.ts` 仅出现在 `:1599, 1700`（顶层 `type` 别名循环与模块级 `const` 环检测），不在 `checkLit` 内。

2. **与 `synth`/`check` 定型及 `want` 传播内生耦合，必须留在 `synth`/`check` 内的码（9 个）：**

| 诊断码 | 现行位置 | 留在 `synth`/`check` 的原因 |
| :--- | :--- | :--- |
| `E0312` | `:6159, 6190, 6257, 6732` | 整数字面量/浮点字面量/空关联字面量在 `want === null` 时无约束报错，本身就是 `synth(LiteralExpr)` 的终结分支 |
| `E0313` | `:6169, 6174, 6208, 6213, 6404` | 字面量对 `want` 的值域校验与移位右操作数位宽校验；注意 `:6404` 移位位宽上界依赖 `check(BinaryExpr)` 向左操作数下推 `want` 后求出的 `lhsWant` 位宽（如 `val x: u8 = 1 << 8` 必须在 `u8` 下报 `E0313`） |
| `E0314`、`E0315` | `:4681–4823, 6569` | `ConstructExpr` / 名义类型构造调用：查找类型声明、校验可构造性、按字段名查字段 `want` 并递归 `check(f.value, fieldWant)` 是同一个遍历过程 |
| `E0339` | `:3566, 3640–3842, 6290–6365, 6591, 6879` | 字段/方法/关联成员/运算符 trait 查找失败，定型本身即查签名 |
| `E0345` | `:5652, 6155, ...` | `solveCoerce(act, want) === null`、分支合流冲突、泛型实参合一冲突 |
| `E0346` | `:6533, 6555, 6950` | 调用值实参个数不符、显式类型实参个数不符（与按形参位下推 `want` 同步） |
| `E0347` | `:2953` | `instantiateSig` 中显式类型实参引用未定义类型名（值位置的未定义标识符由 `resolver.ts` 报） |
| `E0348` | `:5660, 7651` | 定型推不出时的能力缺口收口 |
| `E0515` | `:2935–3045, 3204, 6265, 6503, 6707` | 调用/构造/`new` 头/区间 `Ord` 的泛型约束求解与 `CallInst` 生成 |

3. **可抽为定型后独立节点规则函数（只读 `e.ty`、`e.coerce`、`e.inst`，不重算类型、不传 `want`）的码（13 个）：**

| 诊断码 | 现行位置 | 独立规则函数只读的 Core IR 字段 |
| :--- | :--- | :--- |
| `E0203`、`E0512` | `:2038–2093` (`checkErasure`) | 只读 `e.ty`、`e.coerce` 中的 `ToDyn(Trait)` 以及容器位类型注解 |
| `E0205` | `:6783–6791` | `NewExpr(heap)`：只读 `e.operand`（`ClosureExpr`）捕获绑定的模式与类型 |
| `E0306` | `:6806–6814` | `NewExpr(heap)`：当 `e.operand` 为 `OwnExpr(inner)` 时，直接只读 `inner.ty` 是否已为 `heap T`（消除了 `:6809` 重调 `typeOf`） |
| `E0307` | `:6743–6746` | `NewExpr`：只读 `e.head.ctor` 是否为 `borrow`/`raw`/`weak` |
| `E0308` | `:6748–6753` | `NewExpr`：只读 `e.head.ctor` 与 `e.head.options` 选项名白名单 |
| `E0309`、`E0310`、`W0303` | `:6756–6781` | `NewExpr(stack)`：只读 `!e.operand.grouped`、`e.operand` 的 `ArrayHead` 长度表达式与元素 `e.ty` 的 `isTrivialCopy` |
| `E0319`、`E0337` | `:4485–4529, 4825–4855` | `MatchExpr`/`IsExpr`：只读 `scrutinee.ty` 校验模式形状与穷尽性 |
| `E0340` | `:6112, 6130, 6520` | `SizeofExpr`/`AlignofExpr`/`TypeidExpr` 只读目标类型；泛型调用 `typeid` 透传直接只读 `e.inst.dictArgs` |
| `E0343` | `:3640, 3773` | `FieldExpr`/`CallExpr`：只读静态宿主是否为类型集别名 |
| `E0344` | `:4760, 4765` | `ConstructExpr(ArrayHead)`：只读 `head.len` 是否编译期常量（保留 `NewExpr(stack)` 直接操作数豁免） |
| `E0349` | `:6463, 6863` | `CallExpr`：只读被调签名是否 `isIter` 且当前节点不在 `ForStmt.iter` 或管道左端 |

---

#### 问题 2：3 处类型规范化与 `S5b0` 的衔接（§3.2、§6、§7）

在 `S5a` 写入 `e.ty` 时调 `normalize(t)` 统一展开用户 `type` 别名与 `isize`/`usize` 目标别名，方向完全成立，但逐行核对 `decl_check.ts:5100–5210` 后发现 **3 处必须精确衔接的细节**：

1. **`TypeArray.len`（`decl_check.ts:5201`）：**
   - 现行 `walkTypes` (`:2568`) 对语法树上的类型注解、`:4386` 对 `ConstructExpr(ArrayHead)` 已将 `len` 归一为十进制字符串，但**泛型代换 `substTypeParams` (`:430–465`) 将 `const N: usize` 实参（如 `0x10` 或常量名 `LEN`）代入 `[N]T` 时，生成的 `TypeArray.len` 未经十进制归一**。
   - **衔接要求：** `S5a` 的 `normalize(t)` 在遇到 `TypeArray` 时，必须调用 `evalArrayLenExpr(t.lenExpr) ?? intLitValue(t.len)` 将 `len` 归一为标准十进制串；归一后，`S5b0` 在 `typeSame` (`:5201`) 直接改为 `w.len === a.len && typeSame(w.elem, a.elem)` 即可根本解决 `D3`。
2. **`TypeFn.ret.error`（`decl_check.ts:5104–5108`）：**
   - 现行 `expandAliasWithMap` (`:345`) 与 `expandTargetAlias` (`:5041`) 在处理 `TypeFn` 时，**只递归了 `t.params` 和 `t.ret.type`，漏掉了 `t.ret.error`（`ErrorSingle` / `ErrorUnion`）中的错误类型别名**。
   - **衔接要求：** `S5a` 的 `normalize(t)` 须一并展开 `t.ret.error` 内的类型别名；`S5b0` 在 `compat` (`:5104`) 和 `typeSame` (`:5204`) 中补上 `errorCompat(w.ret.error, a.ret.error)` 即可直接基于已规范化的 `e.ty` 闭合 `D2`。
3. **`TypeRef.ctor/params`（`decl_check.ts:5185`）：**
   - **关键发现：** 现行 `typeOf` 在 `NewExpr` (`decl_check.ts:4317, 4321`) 构造 `TypeRef` 时，硬编码了 `params: [], brand: null`（**把 `e.head.params` 如 `new(level: 3) shared(mutex) Account` 中的 `["mutex"]` 和 `new arena('a)` 的 `brand` 丢弃了**），仅在 `checkLit` (`:6823–6834`) 中作了临时比对！
   - **衔接要求：** `S5b0` 在收紧 `typeSame` (`:5185`) 比较 `w.ctor === a.ctor && paramsEqual(w.params, a.params) && w.brand === a.brand` 时，**必须同步把 `NewExpr` 定型 (`:4317, 4321`) 修为 `params: e.head.params, brand: e.head.brand`**，否则 `val s: shared(mutex) Account = new(level: 3) shared(mutex) Account { ... }`（如 `E0308-P1.jn:16`）会因 `[] !== ["mutex"]` 误报 `E0345`。

---

#### 问题 3：`patch_census.py` 中 `R` 类的归宿（§2、§8、§9）

- **实测环境与命令：** 于 `HEAD` (`9734257`) 导出副本运行 `python docs/tests/patch_census.py` 及抽样核查脚本 `node compiler/tools/recheck_q3_q10.mjs`。
- **实测基线数据：**
  - 全仓 `R = 226` 处（`decl_check.ts` **148 处 / 130 行**、`gen.ts` **56 处 / 38 行**、`ownership_checker.ts` **17 处 / 23 行**、`type_id.ts` **5 处 / 5 行**），共涉及 **69 个唯一标签**（前 6 大标签：`R7-B2` 29 处、`R-B3` 14 处、`R9-B2` 8 处、`复验 B6` 8 处、`R3-B2` 7 处、`复验 B1` 7 处）。
- **均匀抽样 20 处 `R` 标记核查表（`decl_check.ts` 13 处 + `gen.ts` 4 处 + `ownership_checker.ts` 3 处）：**

| # | 文件与行号 | 标签 | 内容摘要 | 锁定回归测试 | S5 归宿 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `decl_check.ts:363` | `R-B1` | 顶层 `type` 别名循环展开防无限递归 | `E0342-N1.jn`、`E0342-P1.jn` | 保留于 `normalize` |
| 2 | `decl_check.ts:1945` | `R12-B1` | 枚举变体 `isTrivialCopy` 递归载荷 | `soundness_matrix.ts`、`E0211` 语料 | 保留于类型属性查询 |
| 3 | `decl_check.ts:2946` | `R12-M1` | 泛型关联调用推导失败记 `instUndet` | `E0515-N4.jn`、`E0515-N5.jn` | 随 `synth(CallExpr)` 合一 |
| 4 | `decl_check.ts:3204` | `R6-B2` | 关联调用 `Type::f()` 校验接收者 `Self` 约束 | `E0515-N6.jn`、`soundness_matrix.ts` | 合入 `S5b1` 统一约束校验 |
| 5 | `decl_check.ts:3924` | `R11-B1` | 整数乘除模按两侧最大值域与符号防溢出提升 | `E0313` / 算术边界回归 | 随算术定型消解 |
| 6 | `decl_check.ts:4314` | `R8-B2` | `new region` 块返回 `heap/shared` 逃逸拦截 | `E0206` 语料、`soundness_matrix.ts` | 保留于 `NewExpr(region)` |
| 7 | `decl_check.ts:4525` | `R4-B2` | `MatchExpr`/`IsExpr` 模式形状与被匹配类型核查 | `E0319-N1..N5.jn` | 抽为定型后模式规则 |
| 8 | `decl_check.ts:4828` | `R2-B1` | `match` 穷尽性检查（含可空、错误并集、布尔、枚举） | `E0337-N1..N6.jn` | 抽为定型后穷尽性规则 |
| 9 | `decl_check.ts:5238` | `R3-B2` | `assertCompat` 对复合字面量表达式跳过顶层比较 | `E0312`/`E0313`/`E0345` 语料 | **随 `assertCompat` 整块删除** |
| 10 | `decl_check.ts:5755` | `R7-B2` | `assertCompat` 中对 `IfExpr` 混合分支递归下推 `want` | `E0345-N4.jn`、`soundness_matrix.ts` | **随 `check(IfExpr)` 合一删除** |
| 11 | `decl_check.ts:6248` | `R-B3` | `checkLit` 比较运算一侧有类型、一侧为字面量的双向传播 | `E0312-P1.jn`、`E0313-N1.jn` | **随 `check(BinaryExpr)` 合一删除** |
| 12 | `decl_check.ts:6783` | `R6-B1` | `new heap fn` 禁止借用捕获 `E0205` | `E0205-N1..N3.jn` | 抽为 `NewExpr(heap)` 独立规则 |
| 13 | `decl_check.ts:7213` | `R5-B2` | `ForStmt` 范围迭代变量遮蔽与可变性检查 | `E0201`/`E0312` 语料 | 保留于 `ForStmt` 规则 |
| 14 | `gen.ts:819` | `R2-B2` | 关联方法调用 `Type::method` JS 发射路径 | `jrt` 全量语料回归 | 保留于 `gen.ts` |
| 15 | `gen.ts:1192` | `R8-B3` | 逻辑与/或短路求值与解盒发射 | `jrt` 全量语料回归 | 随 `S5e` `gen.ts` 消费 `inst` 简化 |
| 16 | `gen.ts:1543` | `R10-B1` | 错误并集 `catch` 分支匹配发射 | `E0707`/`jrt` 回归 | 保留于 `gen.ts` |
| 17 | `gen.ts:1985` | `R12-B3` | 泛型关联常量/字典参数传递发射 | `jrt` 泛型回归 | 随 `S5e` 消费 `e.inst` 简化 |
| 18 | `ownership_checker.ts:696` | `R7-B1` | 借用视图跨分支合并源追踪 | `E0204`/`E0207` 语料 | 保留于 `ownership_checker.ts` |
| 19 | `ownership_checker.ts:1522` | `R9-B1` | 循环体内移动唯一资源报错 `E0209` | `E0209` 语料、`soundness_matrix.ts` | 保留于 `ownership_checker.ts` |
| 20 | `ownership_checker.ts:2441` | `R11-B2` | 方法调用接收者隐式 `mut`/`own` 消费检查 | `E0201`/`E0209` 语料 | 随 `S5c` 读 `e.inst` 简化 |

- **结论：** 抽样 20/20（100%）均有回归用例覆盖，无“未锁定野生补丁”；但 `decl_check.ts` 的 148 处 `R` 中有约 80～90 处直接依附在即将被 S5 删掉的 `literalOnly`/`literalValued`/`assertCompat`/`checkLit` 分支上。因此建议在 §9 表中为 `R` 增列参考演进区间 **`226 → ≤ 130`**（注明随旧三叉分支删除自然消解，由回归测试与矩阵守住行为）。

---

#### 问题 4：6 个字面量函数与 `exprDiverges` 的合并前提（§4.2）

- **实测环境与命令：** 于 `HEAD` (`9734257`) 导出副本运行 `node compiler/tools/recheck_q3_q8_q9_q10.ts`，对全量 v2.1 活跃语料（`tests/spec_corpus` 492 文件 + `seed_10` 10 文件 + `library/std` 28 文件 + `benchmarks` 40 文件，共 **5,206 个唯一表达式节点**；若含只读归档 `library/archive/v2.0_std` 则为 **13,629 个节点**）逐节点比对 6 个字面量函数、`typeOf` 与 `exprDiverges`。

1. **6 个字面量函数的实测分布与分叉点（5,206 个 v2.1 表达式节点）：**
   - 命中计数：`literalOnly = true` **1,170 处**；`scalarLiteralOnly = true` **1,163 处**；`literalValued = true` **1,173 处**；`literalFamily !== null` **1,139 处**；`literalNaturalType !== null` **1,558 处**；`inferLiteralTargetType !== null` **1,099 处**。
   - **分叉点 1（`literalOnly = true` 且 `typeOf !== null`）：26 处**，仅含 3 种表达式：
     - `0..3` 区间（`BinaryExpr(".."/"..=")`）：`typeOf` 返回 `Range<i64>`，而 `literalNaturalType` 返回无参 `Range`；
     - `[1, 2]` 数组字面量（`ArrayLitExpr`）：两者均返回 `[N]i64`；
     - `1 < 2` 字面量比较（`BinaryExpr("<"/"==")`）：两者均返回 `bool`。
   - **分叉点 2（`literalValued = true` 但 `literalOnly = false`）：10 处**，全部是各分支均为字面量的 `IfExpr`/`MatchExpr`（如 `E0345-N4.jn:9:16`、`B02_http_parser.jn:15:24`）。在 S5 中，`IfExpr`/`MatchExpr` 直接在 `check` 中向各分支下推 `want`，在 `synth` 中若全分支为无约束字面量则无 `lubTy` 报 `E0312`，完全无需 `literalValued`。
   - **分叉点 3（`literalOnly = true` 但 `scalarLiteralOnly = false`）：7 处**，全部是 `ArrayLitExpr`（如 `E0226-P3.jn:12:19`）。`scalarLiteralOnly` 在现行代码中仅用于阻止 `[1, 2] + [3, 4]` 被当成标量算术折叠；在 S5 中，`ArrayLitExpr` 在算术二元运算下无 `Add` 实现直接报 `E0339`/`E0345`，无需 `scalarLiteralOnly`。
   - **分叉点 4（`literalNaturalType` 与 `typeOf` 均非 null 但结果不同）：22 处**，除 `0..3` 外，其余全部是**一侧已定型、一侧为字面量的二元运算**（如 `E0342-P1.jn:9:20` 的 `n + 1`，其中 `n: usize`，`typeOf` 正确返回 `usize`，而 `literalNaturalType` 盲目递归到右操作数 `1` 返回 `i64`）。这恰恰证明 `literalNaturalType` 本身是有缺陷的补丁，在 S5 双向定型中由左操作数 `probeType(left) = usize` 作为右操作数 `want` 彻底消除。
   - **分叉点 5（`literalFamily !== null` 但 `inferLiteralTargetType === null`）：40 处**，全部为 `NullExpr` 与负整数字面量 `UnaryExpr("-", intLit)`。在 S5 中，无约束字面量统一在 `synth` 末尾报 `E0312`，唯一仍需默认落 `i64`/`f64`/`String` 的位置只剩 **未加注解的 `const NAME = expr`**（`core/01 §1.1` 第①条）与 **`ForStmt` 顶层未加括号区间 `for i in 0..n`**，直接写在这两处产生式入口即可，6 个函数可 100% 退役。

2. **`exprDiverges(e)` vs `isNeverTy(typeOf(e))` 的实测分叉（5,206 个节点，详见发现 `S5-T4`）：**
   - `exprDiverges = true` 共 **19 处**，`isNeverTy(typeOf) = true` 共 **12 处**，两者相等仅 **10 处**，分叉 **11 处**：
     - **9 处** `exprDiverges = true` 而 `typeOf != never`：全部是 handler 块发散的 `CatchExpr`（`E0347-P1.jn:36:16` `typeOf = i64`、`E0707-N1.jn:15:5`、`W0708-N1.jn:15:5`、`library/std/{fs,io,net,process}/mod.jni` 6 处）。原因是 `decl_check.ts:4891` 把 `blockDiverges(e.handler)` 的 `CatchExpr` 算作整条表达式发散，以放行 `fn main() -> i64 { compute(21) catch err { panic(...) } }`（无 `return` 关键字）；但 `CatchExpr` 本身的值类型是成功路径解包后的 `i64`，绝不能定型为 `never`。
     - **2 处** `isNeverTy(typeOf) = true` 而 `exprDiverges = false`：`E0337-N1.jn:10:3` 与 `E0337-N2.jn:8:3`（非穷尽 `MatchExpr`，唯一分支为 `return 1`）。原因是 `typeOf` (`:4438`) 未检查 `matchExhaustive` 即返回 `never`，而 `exprDiverges` (`:4887`) 检查了 `matchExhaustive`。
     - **潜在分叉（`DivergeExpr`）：** `typeOf` (`:4391`) 返回 `never`，`exprDiverges` (`:4881–4900`) 漏了 `DivergeExpr` 分支返回 `false`。
   - **合并前提：** ① `MatchExpr` 在 `synth`/`check` 中必须滿足 `matchExhaustive` 且全臂 `never` 才定型为 `never`（非穷尽定型为 `OPAQUE`）；② 块尾隐式返回检查（`blockDiverges`）对 `isNever(e.ty)` 之外保留尾表达式为 handler 发散 `CatchExpr` 的兼容分支（或在 `S5b0` 修正 `E0347-P1.jn` 等语料）。

---

#### 问题 5：`probeType` 的无副作用保证（§3.1、§4.1）

逐行审计 `decl_check.ts` 中 `typeOf` (`:4195–4470`)、`sigOf` (`:3064–3596`)、`instantiateSig` (`:2935–3062`)、`memberSig` (`:3609–3845`)，现行代码在求类型过程中共有 **4 类副作用**：

1. **直接发射诊断 `diag(...)`（8 处代码点，实测在 `spec_corpus` 单次探测触发 11 次）：**
   - `instantiateSig`：`:2947` (`E0515` 显式类型实参不满足约束)、`:2953` (`E0347` 显式类型实参未定义)、`:2998` (`E0345` 实参类型冲突)、`:3025/3032/3042` (`E0515` 推导实参不满足约束)；
   - `sigOf`：`:3204` (`E0515` 关联调用接收者约束)、`:3566` (`E0339` trait 方法不存在)；
   - `typeOf`：`:4245` (`E0345` 逻辑与/或非 `bool`)、`:4413` (`E0345` 一元 `!` 非 `bool`)。
   - 实测触发文件：`E0339-N3..N7.jn`、`E0345-N4.jn`、`E0345-N13.jn`、`E0511-N5.jn`、`E0515-N4..N5.jn`、`E0516-N3.jn`。
2. **调用图与构造记录 `noteCall` / `noteCtor`（15 处代码点，实测在 v2.1 活跃语料单次探测触发 `noteCall` 192 次、`noteCtor` 2 次）：**
   - 位于 `:3074, 3080, 3088, 3093, 3097, 3233, 3241, 3259, 3551, 3580, 3816, 4291, 4340, 4383`。虽然 `callGraph` 使用 `Set` 去重，但 `probeType` 若在分支试探中途调 `noteCall` 会污染调用图。
3. **模块级可变状态写入（3 处）：**
   - `instUndet = true` (`:2918`)、`assocAmbig.set(...)` (`:3385`)、`assocOverlap.add(...)` (`:3381`)。
4. **审计计数 `skip(...)`（1 处）：** `:3271`。

**S5 无副作用实现方案（不复制代码）：**
- `synth` 与 `probeType` 共享同一套实现，通过上下文标志 `probing: boolean`（或 `mode: "probe" | "commit"`）区分：
  - 当 `probing === true` 时：不写入 `e.ty`/`e.coerce`/`e.inst`、屏蔽 `diag(...)` / `noteCall(...)` / `noteCtor(...)` / `skip(...)` / `assocAmbig.set(...)`；
  - 探测完成后，父节点选定唯一目標类型 `want`，对子节点执行唯一一次 `commit` 模式的 `check(child, want, env)`（或 `synth(child, env)`），所有诊断、调用图记录与 `e.ty`/`e.coerce`/`e.inst` 均在此唯一 `commit` 遍落盘。

---

#### 问题 6：`coerce?: readonly Coercion[]` 的复合链与挂点（§3.1）

1. **规范与现有语料中的复合转换链：**
   - **规范依据：** `core/01_types.md` §1.4 第 2 条 (`:145–155`) 明确定义类型兼容关系 $S \preceq T$ 为偏序（自反、反对称、**传递**），包含数值拓宽、字面量窄化/定型、数组到切片视图转换、`T -> T?`（可空提升）、`T -> T!E` / `E -> T!E`（结果提升）、`T -> dyn Trait`（动态擦除）。
   - **常见 2～3 步复合链实例：**
     - `[LitWiden(i64), NullLift(i64?)]`：`val x: i64? = 1`（`E0337-P2.jn` 等）；
     - `[LitWiden(i64), ResultLift(i64!MyErr)]`：在 `-> i64 ! MyErr` 函数中 `return 0`（`E0707` 语料）；
     - `[NumWiden(i64), NullLift(i64?)]` / `[NumWiden(i64), ResultLift(i64!E)]`：`val x: i64? = a_i8`；
     - `[ArrayToSlice([]u8), NullLift(([]u8)?)]`：`soundness_matrix.ts:98` 中的 `val ov: ([]u8)? = a`（其中 `a: [4]u8`）；
     - `[LitWiden(i64), ToDyn(Trait)]`：将整数字面量直接赋给 `dyn Trait` 位（当 `i64` 实现 `Trait`）。
2. **控制流壳（`if`、`match`、`catch`、`??`）不挂 `coerce` 的完备性核查：**
   - **存在两个边界情况（已登记为 `S5-T2`）：**
     - **边界 A（`check` 下推缺失）：** 若外层有 `want`（如 `val x: i64? = a_opt_i8 ?? b_i8`），`BinaryExpr("??")` 和 `CatchExpr` 必须在 `check(e, want)` 中把 `want` 下推给左路解包类型与右路分支尾；若按 §4.1 现文漏了下推而在壳上算 `solveCoerce`，就会把 `coerce` 挂在 `??` / `catch` 壳上。
     - **边界 B（`synth` 合流回填缺失）：** 若外层无 `want`（如 `val x = if c { a_i8 } else { b_i16 }`），`synth(IfExpr)` 探出 `lubTy = i16` 后，必须回头对 then 尾执行 `check(thenTail, i16)` 以在 `a_i8` 叶子上挂 `[NumWiden(i16)]`；若外层随后又有 `want = i64?`（如直接走 `check(IfExpr, i64?)`），则直接将 `i64?` 下推到两个分支尾，then 尾叶子一次挂上 `[NumWiden(i64), NullLift(i64?)]`，壳本身始终不挂 `coerce`。

---

#### 问题 7：12 类值位置表的自复核（§4）

对照 `next/00_syntax_and_control_flow.md` 附录 A（`:534–762`）全部 EBNF 产生式逐条核对 §4 的 12 类表：

1. **产生式逐项核查结果：**
   - **`NewOption`（`:680`，`NewOption = Ident ":" Expr`）：** 归在第 9 类（`:165` `new(level: l, align: a)` 选项 `want = usize`）。**边界发现：** 当选项名未知（如 `new(foo: 1) heap x`）时，现行 `decl_check.ts:6748–6754` 报 `E0308` 后未检查 `o.value`；S5 为满足 §3.3“所有值表达式 `e.ty` 均非空”断言，对未知选项的 `o.value` 须以 `want = OPAQUE`（或走 `synth`）定型。
   - **`ErrorVariant` 字段默认值（`:553`，`ErrorVariant = Ident [ FieldList ]`，其中 `FieldList -> FieldDecl = ... [ "=" Expr ]`）：** 第 3 类（`:159`）只写了“`StructDecl` 字段默认值 `f: T = e`”，漏写了 `ErrorDecl` 记录变体的字段默认值（现行 `decl_check.ts:7458` 对 `ErrorDecl` 的 `v.fields` 已执行相同的默认值检查）。
   - **`PatternLiteral`（`:743`，`PatternLiteral = [ "-" ] IntLit | [ "-" ] FloatLit | StringLit | BoolLit | "null"`）：** 在 AST 中属于 `Pattern` 而非 `Expr`（故不在 §3.3 `CoreExpr.ty` 断言范围内），但在语义上受 `core/01_types.md` §1.1 第⑦条（`:29`“`match` 分支模式字面量由被匹配表达式的类型约束”）支配，现行由 `checkPatternShape` (`:4485`) 对照 `scrutinee.ty` 校验，建议在 §4 第 6 类或表注中点明。
   - **结构体成员 `InvariantClause` / `InvariantBlock`（`:560–561`）：** 第 11 类（`:167`）写了“`requires` / `ensures` / `invariant` / `assert`：`want = bool`”，但现行 `decl_check.ts` 只检查了函数 `contracts` (`:7504`) 和循环 `invariants` (`:7160, 7252`)，**在 `StructDecl` (`:7453`) 中漏检了结构体成员 `InvariantDecl` 的表达式**！S5 必须遍历结构体 `InvariantDecl`（`want = bool`），否則其内部表达式 `e.ty === undefined` 会触发 §3.3 断言失败。
   - **`.jni` 单行契约测试 `BlueprintTest`（`:750`，`BlueprintTest = "test" Expr ( "==" | "!=" | "throws" ) Expr ";"`）：** 顶层声明项，左表达式走 `synth`，右表达式在 `==`/`!=` 下与左表达式对称定型、在 `throws` 下为错误类型/值，需在 §4 第 11 类补列。
   - **`OldExpr`（`:705`，`"old" "(" Expr ")"`）：** 已在第 11 类（`:167`）列出，`e` 走 `synth(e)`（在 `ensures` 契约上下文内），`OldExpr.ty = e.ty`。
2. **第 10 类区间与 `for` 绑定描述修正：** 见发现 `S5-T3`。

---

#### 问题 8：`S5a` 零 diff 与 3 处规范化搬家的关系（§3.2、§7）

- **结论：** 把 3 处规范化改动（`D1`、`D2`、`D3`）从 `S5a` 移到 `S5b0` 是守住 `S5a` 零 diff 的**必要条件，但不是充分条件**。
- **实测反例（于 `9734257` 导出副本复现，证明若不修 `S5-T1` 的反射遍历，`S5a` 只挂 `e.ty` 也会破坏零 diff）：**
  1. **反例 1（`.jni` `TraitDecl` + `.jn` `ImplDecl` 误报 `E0507`）：**
     - 代码：配对 `.jni` 中定义 `pub trait Validator { fn check(x: i64) -> bool requires x >= 0; }`，`.jn` 中定义 `impl Validator for MyVal { fn check(x: i64) -> bool requires x >= 0 { return x > 0; } }`。
     - 原因：`checkDeclRules` 只遍历 `.jn` 的 `file.items`（`:7587` 先对 `ImplDecl` 的方法运行 `visitFn` 挂上 `e.ty`，`:7592` 再调 `checkTraitImpl`），而配对 `.jni` 中的 `TraitDecl` 通过 `findTrait` (`:7761`) 从 `pairedBlueprint` 取得，其 `requires` AST 从未被遍历挂 `ty`。`decl_check.ts:7726` 的 `keyOf` 用 `Object.keys(n).sort()` 序列化两侧契约 AST 时，只跳过了 `k === "span"`，导致 `impl` 侧序列化出 `ty:{kind:"TypePrim",name:"bool"}` 而 `trait` 侧无 `ty`，`keyOf` 不相等，在 `:7806` **凭空误报 `E0507_IMPL_PRECONDITION_STRENGTHENED`**！
  2. **反例 2（`new heap x` 在 `val x: i64?` 上重复报或误报 `W0301`）：**
     - 代码：`val x: i64? = 1; val p: heap (i64?) = new heap x;`（同 `W0301-P1.jn` 模式）。
     - 原因：`sema/check.ts:81` 先运行 `checkDeclRules`，在 `NewExpr` 上挂合成类型节点 `e.ty = { kind: "TypeRef", name: "heap", args: [{ kind: "TypeNullable", inner: i64 }] }`（该合成节点无外层 `TypeTuple` 括号包装）；随后 `sema/check.ts:104` 运行 `checkTypeWellformed(core)`，其 `walk` (`type_wellformed.ts:134, 151`) 用 `Object.values(node)` 遍历整棵 `CoreFile`，走进 `NewExpr.ty` 并把合成的 `TypeRef("heap", [TypeNullable])` 当作源码中未加括号的 `heap i64?` 类型注解，**多报出第 2 条 `W0301_PREC_AMBIGUOUS_TYPE`**！若源码写的是类型推导 `val p = new heap x;`，则从 **0 条诊断变成误报 1 条 `W0301`**！
- **修复成本：** 极低且完全确定——只需在 `S5a` 按 `S5-T1` 建议，在 10 处通用反射遍历与 `keyOf` 中统一跳过 `NON_CHILD_KEYS = new Set(["span", "ty", "coerce", "inst", "grouped", "pipe"])`，即可 100% 保证 `S5a` 全量语料、矩阵、探针零 diff。

---

#### 问题 9：外部不透明值的安全边界（§3.3、§5.1、§10）

- **实测环境与命令：** 于 `HEAD` (`9734257`) 导出副本运行 `node compiler/tools/recheck_q3_q8_q9_q10.ts` 与 `node compiler/tools/recheck_details.ts`，统计全仓 `typeOf(e, env) === null` 且属于外部模块成员访问/调用（`external` 桶）的精确分布。
- **全仓实测数据：**
  1. **`library/std/`（14 对 `.jn`/`.jni`，1,630 个表达式节点）：`external = 0` 处**（标准库内部无任何未解析外部成员）。
  2. **`benchmarks/seed_10`（10 对）与 `benchmarks/corpus_25`（25 对）：`external = 0` 处**。
  3. **`benchmarks/stage3_spin` 与 `stage4_native`（`B20`、`B21`、`B24`）：`external = 29` 处**（根因是这 3 个基准的 `.jni` 使用了旧版 `@apply(codec::binary)` 语法，解析 `.jni` 报 `E0105` 导致 `checkFile` 未挂载配对蓝图，使 `types.Span` 等同模块导出类型落入未解析分支）。
  4. **`tests/spec_corpus/`（492 个文件，1,829 个表达式节点）：`external = 68` 处（分布在 22 个文件）**，按成因精确分为 3 类：
     - **第 I 类（33 处，11 个文件）：`import std.{io,fiber,net,sync}` 标准库模块限定调用**（`E0204-N2..N9, P7` 中的 `fiber.spawn(...)`、`E0224-N1, P1`、`E0506-N1`、`W0708-P1` 中的 `io.println(...)`）。根因是 `package.ts:572, 703` 未替测试包自动挂载 `library/std/*/mod.jni`，且 `decl_check.ts` 仅识别 `use std.io.{println}` 直接导入，未解析模块名限定调用 `io.println(...)`。
     - **第 II 类（20 处，8 个文件）：`import c "..." as m` C FFI 外部调用与字段访问**（`E0204-N1, N3, N4, P1..P3`、`E0505-N1, N2, P1`、`W0710-N1`，如 `return m.sqrt(x)`、`audit.log(x.id)`）。按 `surface/02_modules_and_blueprint.md` §3.4 / §7 第 7 条，无配对契约的 `import c` 属于单模块证明边界外的外部 C 符号。
     - **第 III 类（15 处，3 个文件）：专门测试模块缺失/循环依赖的用例**（`E0502-N2` 6 处 `a.x()`、`E0315-P2` 3 处故意导入不存在的 `geo.shapes.{Point}` 测试 `return p.x`、`E0204-N5..N8` 6 处多文件子目录 `worker.submit`）。
  5. **`corpus.ts:44–46` (`specCorpus()`) 装载器缺口：14 个多文件目录用例**（`E0204-N2, N5..N9, P7, P8`、`E0504-N1, P1`、`E0513-N1, P1`、`E0514-N1, P1`）含有 `dep/`、`worker/`、`b/` 等子目录 `.jni`/`.jn`，`specCorpus()` 仅用 `readdirSync(p)` 扫顶层而未递归子目录（`package.ts` 的 `checkProject` 会递归加载，但 `jrt` 独立调 `specCorpus()` 时漏装了子目录 `.jni`）。

- **供用户裁定的 3 个候选保守规则及其实测代价（本复核不代选）：**

| 候选方案 | 规则定义 | 安全性质 | 实测需调整的现有用例数（`9734257`） |
| :--- | :--- | :--- | :--- |
| **候选 A（维持现行 `surface/02 §7` 第 7 条豁免 + 补齐装载缺口）** | 外部 `OPAQUE` 节点在无显式类型矛盾时放行类型兼容与移动/借用检查；同时在 `S5b0` 补齐 `corpus.ts` 子目录递归与 `std` 模块限定签名解析（将第 I 类 33 处转为真实已知类型） | 符合 `surface/02 §7` 第 7 条“单模块证明边界”；但 `import c` 外部函数返回值若直接赋给视图类型（如 `val s: str = c_fn()`）仍不被拦截 | **0 个**（`spec_corpus`、`library/std`、`benchmarks` 均无需改用例） |
| **候选 B（按上下文 `want` 定向约束 + 禁止无类型外部值流入视图逃逸/堆擦除位）** | 1. 若外部 `OPAQUE` 值处于有显式 `want` 的位置（如 `return m.sqrt(x)` 在 `-> f64` 函数内，或 `val v: T = ext()`），采纳 `want` 作为该节点的有效类型参与后续所有权/移动/擦除检查；<br>2. 若无 `want`（或 `want` 本身是借用视图 `str`/`[]T` 或 `heap dyn`），禁止未知外部值直接作为视图返回或装入 `heap`/`shared`（报 `E0207`/`E0203`） | 既允许 `return m.sqrt(x): f64`、`audit.log(x)` 等标量/void FFI 正常通过，又堵住外部 `OPAQUE` 值伪造静态视图逃逸或绕过 `dyn` 擦除拦截的漏洞 | **0 个**（实测现存 68 处 `spec_corpus` 外部节点无一处将外部值当作视图返回或装入 `heap dyn`，误伤数 = 0） |
| **候选 C（一刀切最严保守：凡 `OPAQUE` 一律视为 `View=yes ∧ UniqueMove=yes ∧ TrivialCopy=no`）** | 任何 `e.ty === OPAQUE` 的值一律按“含借用视图 + 唯一移动资源 + 非平凡拷贝”处理：禁止从函数返回（`E0207`）、禁止装入 `heap`/`shared`（`E0203`）、禁止二次使用（`E0209`）、禁止赋给 `TrivialCopy` 约束位 | 绝对 fail-closed，无需区分上下文 `want` | **7 个正例文件（20+ 处节点）将被误伤报错**，包括 `E0204-P1..P3.jn`、`E0505-P1.jn`（`return m.sqrt(x)` 误报 `E0207`）、`E0315-P2.jn`（`return p.x` 误报 `E0207`）、`W0708-P1.jn`；且局部已报 `E0311` 的 `OPAQUE` 变量会级联爆出 `E0207`/`E0209` |

---

#### 问题 10：`grouped?: true` 与 S5 定型规则的边界（S4 §2、S5 §4）

1. **S4 §2 的 7 处在 S5 中的落点：**
   - **落在 S5 `decl_check` 内的有 5 处：**
     - `#1` `ForStmt` 迭代源 `!iter.grouped`（`decl_check.ts:7166`）：决定 `(r).iterate()` 与 `iter fn` 调用是否合法；
     - `#2` `CallExpr(pipe: true)` 左端流源 `!left.grouped`（`decl_check.ts:6862`）：决定 `(gen()) |> take(3)` 报 `E0349`；
     - `#3` `VarStmt` `isNominal(s.value)` `!e.grouped`（`decl_check.ts:7319`）：决定 `val x = (Point { x: 1 })` 报 `E0311`；
     - `#4` `synth`/`check` 中 `UnaryExpr("-")` 拼合整数字面量 `!e.operand.grouped`（`decl_check.ts:4406, 6162, 6423`）：决定 `-(128)` 在 `i8` 下不拼合为 `-128` 而报 `E0313`；
     - `#5` `ForStmt` 顶层区间 `a..b` 默认 `i64` `!iter.grouped`（`decl_check.ts:7166`）：决定 `for i in (0..3)` 不享默认 `i64` 而报 `E0312`。
   - **不在 S5 `synth`/`check` 内的有 2 处：**
     - `#6` `diverges` 中 `while (true)` 的 `!s.cond.grouped`（在 `decl_check.ts:4905` 控制流发散判定中）；
     - `#7` `type_wellformed.ts:54` 的 `heap (T?)`（在 `TypeExpr` 的单元素 `TypeTuple` 上，不在 `CoreExpr` 上）。
2. **全仓扫描发现的额外括号敏感点（第 8、9 处及 3 处历史漏剥括号 bug）：**
   - **额外点 #8（需守住零 diff）：`new stack ([n]T { fill: v })`（`decl_check.ts:4309, 6757`）：** 现行代码直接检查 `e.operand.kind === "ConstructExpr" && e.operand.head.kind === "ArrayHead"` 而未剥括号，因此 `new stack ([10]i64 { fill: 0 })` 加括号会报 `E0309`。S4 剥掉 `GroupExpr` 后，S5 必须在 `NewExpr(stack)` 检查 `!e.operand.grouped` 才能保持行为不变。
   - **额外点 #9（下标切片加括号）：`a[(0..3)]`（`decl_check.ts:4294, 6052, 7039`）：** 现行 `a[0..3]` 合法，但 `a[(0..3)]` 因 `:6052` 在 `ixU` 剥括号前先调了 `checkLit(ix, ISIZE)`，落入 `GroupExpr -> BinaryExpr("..")` 报 `E0312`。S5 若将 `want = Range<isize>`（或切片下标端点 `isize`）统一传入 `BinaryExpr(".."/"..=")`，将自然消除这一不对称（在全量语料中无锁死 `a[(0..3)]` 报错的负例，零回归冲击）。
   - **3 处因现行忘剥 `GroupExpr` 导致的漏检（S4/S5 剥除 `GroupExpr` 后自动修复）：**
     - `1_i64 << (-1)`（`:6408` 直接查 `e.right.kind === "UnaryExpr"` 未剥括号，导致负移位位宽加括号后漏报 `E0313`）；
     - `new heap (fn[x]() => x)`（`:6783` 直接查 `e.operand.kind === "ClosureExpr"` 未剥括号，导致堆闭包借用捕获加括号后漏报 `E0205`）；
     - `new heap (own p)`（`:6808` 直接查 `e.operand.kind === "OwnExpr"` 未剥括号，导致冗余装箱加括号后漏报 `E0306`）。

---

#### 问题 11：`D1`～`D13`、`T1`～`T4` 延后问题逐项核对（§6）

对照 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md) 逐项核对 S5 §6（`:236–249`）：

| 台账编号 | 台账问题摘要 | S5 §6 子步与机制核对 | 复核结论与实施注意点 |
| :--- | :--- | :--- | :--- |
| `D1` | `substSelf` 漏递归 `TypeFn`/`TypeDyn` (`decl_check.ts:291–312`) | `S5b0`：补齐 `TypeFn`/`TypeDyn` 分支 | **完全闭合** |
| `D2` | `TypeFn` 兼容性忽略错误域 (`decl_check.ts:5104–5108`) | `S5b0`：`compat`/`typeSame` 补 `errorCompat(w.ret.error, a.ret.error)` | **闭合**（需按问题 2 在 `normalize` 中同步展开 `ret.error` 内的类型别名） |
| `D3` | `typeSame` 3 处通配 (`:5185, 5201, 5205`) | `S5b0`：删通配，比较规范化后的 `ctor/params/brand`、`len`、`error` | **闭合**（**注意：** 必须按问题 2 同步修 `NewExpr` `:4317, 4321` 保留 `params: e.head.params, brand: e.head.brand`） |
| `D4` | 泛型关联调用 `Box::make(b)` 漏传形参模态 (`:7016`) | `S5d`：管道与普通/泛型关联调用统一走 `CallExpr` 形参模态路径 | **完全闭合** |
| `D5` | 复合字面量遮蔽外层不兼容 (`:5238, 5672`) | `S5b2`：删除 `literalOnly`/`literalValued` 豁免，由 `check(e, want)` 统一比较 | **完全闭合** |
| `D6` | `dyn Trait` 擦除漏检字段/构造/元组/数组初始化位 (`:2070`) | `S5b2`：擦除改为 `ToDyn(Trait)` 转换规则，在任何产生 `ToDyn` 处统一跑 `checkErasure` | **完全闭合** |
| `D7` | 跨作用域同名局部 `struct` 缓存碰撞 (`:1926`) | `S5a`（或 `S5b0`）：`trivialCopyStructCache` 改用 `StructDecl` AST 引用作 `WeakMap` 键 | **完全闭合**（若改缓存键影响极少数跨作用域负例诊断，放 `S5b0` 更稳妥） |
| `D8` | 泛型方法内移动泛型字段及借用调用实参移动漏检 | `S5c`：`ownership_checker` 消费 `e.ty`/`e.inst` | **闭合**（**注意：** 除删 `typeParamNames` 豁免外，`ownership_checker.ts:2425` `checkCallArgs` 需消费 `e.inst`/`e.ty` 取得方法形参模态，替代手写 `inferType`） |
| `D9` | 视图字段经可空链/解包投影后 `Origin` 降级为 `Unknown` | `S5c`：投影链（`FieldExpr`、`IndexExpr`、`UnwrapExpr`、`OptionalChain`）保留根 `Origin` | **完全闭合** |
| `D10` | `match` 不可反驳绑定模式整包吸收静默吞掉部分移动 (`:2322`) | `S5c`：删除 `patternBindsWholeValue` 整包豁免，先跑 `checkExprConsume(scrutinee)` | **完全闭合** |
| `D11` | `checkPipe` 漏调 `applyCallAbsorb` (`:6938`) | `S5d`：删除 `checkPipe`，管道在 `Core` 层即为 `CallExpr(pipe: true)`，复用统一调用吸收路径 | **完全闭合** |
| `D12` | `TypeApp` 缺 `implementsTrait` 致泛型容器 `==` 恒 `false` (`gen.ts:1388`) | `S5b1` + `S5e`：`CallInst` 挂字典，后端按 `inst` 走结构相等/字典派发 | **完全闭合** |
| `D13` | `&&`/`||` 短路右操作数未解盒 (`gen.ts:1192`) | `S5b1` + `S5e`：`LogicalUnbox` 记入 `inst`，后端统一按 `inst` 解盒 | **完全闭合** |
| `T1` | `jrt` 独立实现第 2 套 `collectProjectJni`/`extractImplMethods` (`corpus.ts:154, 487`) | `S5e`：`jrt` 复用前端模块图与 `CoreFile` | **完全闭合** |
| `T2` | `soundness_matrix.ts` 靠 `includes("Error:")` 判负例 | `S5b0`：改为精确断言期望诊断码集合 | **完全闭合** |
| `T3` | `patch_census.py` 漏扫 `compiler/src/` 下其他文件與 `P-25` 标签 | `S5b0`：扫描范围扩至 `compiler/src/**/*.ts`，正则纳入 `P-\d+` | **完全闭合** |
| `T4` | `regress.ts` 未接入 `soundness_matrix.ts` 与 `patch_census.py` | `S5b0`：并入 `regress.ts` 主流程 | **完全闭合** |

---

### T.3 复核结论

- **结论：改后实施（`S5-T1`～`S5-T7` 均无需大改架构，可在 S5 文档微调与对应子步实施中直接收口；问题 9 的外部不透明值保守规则用户已裁定先采用候选 A）。**
- **必须守住的实施硬约束：**
  1. **`S5a` 零 diff 前提（`S5-T1`）：** 在挂载 `e.ty`/`e.coerce`/`e.inst` 的同批提交中，必须将 10 处通用 AST 反射遍历与 `decl_check.ts:7726` 的 `keyOf` 改为跳过 `NON_CHILD_KEYS`；
  2. **`S5b0` 规范化前提（问题 2）：** 在收紧 `typeSame` (`:5185`) 比较 `TypeRef.params/brand` 时，必须同步修复 `NewExpr` (`:4317, 4321`) 保留 `params: e.head.params, brand: e.head.brand`；
  3. **`S5b2` 控制流与发散前提（`S5-T2`、`S5-T3`、`S5-T4`）：** 补齐 `check` 下推列表与无 `want` 控制流合流后的分支尾 `check(armTail, lubTy)` 回填；`MatchExpr` 仅在穷尽且全臂 `never` 时定型为 `never`；保留尾位 `CatchExpr` handler 发散的返回出口判定。

---

### T.4 类型判断补丁盘点与五层结构化根治方案（含问题 9 用户裁定）

#### 1. 问题 9 用户裁定（2026-11-07）

- **用户裁定：** **先用候选 A**——维持现行 `surface/02 §7` 第 7 条“单模块证明边界”对外部未解析成员/C FFI（`OPAQUE` 外部节点）的豁免；同时在 `S5b0` 补齐 `corpus.ts:44–46` 子目录 `.jni` 递归加载与 `std` 模块限定签名解析（将 `spec_corpus` 中 33 处 `import std.*` 假外部节点转为真实已知类型）。

#### 2. 现行“类型判断”补丁规模定量盘点

按 `python docs/tests/patch_census.py compiler` 全仓扫描与源码行级统计，当前围绕“类型判断”的补丁共分为**显式补丁标记**与**四类结构性重复/分叉代码（约 3,800～4,000 行）**：

1. **显式补丁与旁路计数（基线 `9734257`）：**

| 指标类别 | 全仓合计 | `decl_check.ts` (8,064 行) | `ownership_checker.ts` (3,058 行) | `gen.ts` (3,398 行) | 其他文件 | 结构成因与 S5 目标区间 |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| **`R`（历史回归修补标记）** | **226** | **148** (65%) | 17 | 56 | 5 | `decl_check.ts` 中约 80～90 处直接打在字面量分支与兼容特判上；随旧分支删除参考演进为 **`226 → ≤ 130`** |
| **`S`（推不出类型就 `skip`）** | **121** | **55** | 11 | 20 | 35 | `if (!ty) return;` 静默放行；S5 建成 `e.ty` 覆盖断言后压至 **`≤ 25`** |
| **`W`（通配捷径 / 兜底放行）** | **97** | **29** | 10 | 13 | 45 | 含 `typeSame` `:5185, 5201, 5205` 3 处通配符；S5 压至 **`≤ 20`** |
| **`K`（按下标/名字硬编码猜类型）** | **33** | 0 | **23** | **10** | 0 | 下游拿不到前端定型结果而硬猜；S5 消费 `e.ty`/`e.inst` 后压至 **`≤ 5`** |
| **`F` / `T`（临时回退 / TODO）** | **50** | 17 | 9 | 9 | 15 | 局部未闭合分支；S5 压至 **`F ≤ 10`、`T = 0`** |

2. **四类结构性补丁本体（合计约 3,800 行，必须在 S5 中整块退役）：**

| 结构性病灶 | 现行代码位置与规模 | 为什么会不断长出连环补丁 | S5 退役方式 |
| :--- | :--- | :--- | :--- |
| **① 三叉分裂的定型引擎** | `typeOf` (`:4195–4470`，91 次调用) + `assertCompat`/`compat` (`:5055–6097`，1,042 行，47 次调用) + `checkLit` (`:6099–6974`，875 行，75 次调用)，**约 2,150 行** | `typeOf` 对字面量/`null` 返 `null`；`assertCompat` 在外围对 `if`/`match`/`catch`/`??`/二元做半套下推；`checkLit` 自顶向下查值域又踢回 `assertCompat`。同一表达式写三遍 `switch`，修一处须改三处（如 `R7-B2` 29 处、`R-B3` 14 处） | **合三为一：** 统一为 `synth(e, env)` + `check(e, want, env)` 两函数互递归，删除 `assertCompat` 与 `checkLit` 的类型下推大 `switch` |
| **② 6 个字面量形状判定拐杖函数** | `literalOnly`、`scalarLiteralOnly`、`literalValued`、`literalFamily`、`literalNaturalType`、`inferLiteralTargetType` (`:3849–4150`)，**约 300 行，80 次调用** | 为在 `assertCompat` 与 `checkLit` 间分工而造出的 6 个互有分叉的谓词（全量语料实测存在 26 / 10 / 7 / 22 / 40 处分叉），直接导致 `D5`（复合字面量豁免吞掉类型错误）与 `n + 1`（`n: usize`）被误判为 `i64` | **100% 整块删除：** 孤立无后缀字面量在 `synth` 直接报 `E0312`，有 `want` 字面量在 `check` 直接定型并验 `E0313` |
| **③ 未规范化的类型表示与散落展开** | `expandAlias`/`expandTargetAlias`（9 处散落调用）、`substSelf` (`:291–312`)、`typeSame` 3 处通配 (`:5185, 5201, 5205`)，**约 250 行** | 直接拿表面 `TypeExpr` 比较，漏展 `TypeFn.ret.error`（`D2`）、漏代换 `TypeFn`/`TypeDyn`（`D1`）、为迁就 `[0x10]T` vs `[16]T` 和 `NewExpr` 丢参而写通配符（`D3`） | **入口唯一规范化：** 写入 `e.ty` 前统一走 `normalize(t, env)`，`typeSame` 退化为纯 1:1 结构相等 |
| **④ 下游 3 套“影子类型推导”** | `ownership_checker.ts` 的 `inferType`/`resolveCall`、`gen.ts` 的 `exprType`/`isStringExpr`/重载分派、`bounds_prover.ts` 局部推导，**约 1,100 行** | 前端定型结果不落盘，下游各自重写简化版推导；遇泛型方法、管道、解包链即退化为 `Unknown` 放行（产生 `D8`～`D13` 及 33 处 `K`） | **单源只读消费：** 下游删除自建 `inferType`/`exprType`，统一只读 `e.ty`、`e.coerce`、`e.inst` |

#### 3. 五层结构化根治方案（S5 实施收敛蓝图）

为防止实施时“在新双向骨架里继续保留旧分支兜底”，S5 须严格按以下 **五层架构边界** 收口：

1. **第一层：规范化语义类型层（Canonical Type Layer，对应 `S5a` + `S5b0`）**
   - 任何写入 `e.ty` 或参与比较的类型必须经过 `normalize(t, env)`：展开全部用户 `type` 别名与 `isize`/`usize` 目标别名（含 `TypeFn.ret.error`）、将 `TypeArray.len`（含泛型 `const N` 代换结果）统一求值为十进制字符串、补齐 `substSelf` 的 `TypeFn`/`TypeDyn` 分支、保留 `NewExpr` 的 `ctor/params/brand`。
   - `typeSame(w, a)` 删掉全部 3 处通配捷径，只做规范化后的结构相等。
2. **第二层：双向定型核心层（Bidirectional Typing Core，`synth` + `check` 控制在 ≤ 1,000 行，对应 `S5b1` + `S5b2`）**
   - **`synth(e, env) -> TypeExpr`：** 只处理自底向上可唯一确定类型的节点；无后缀字面量/`null` 走到 `synth` 直接报 `E0312` 并返回 `OPAQUE`；无 `want` 控制流壳（`if`/`match`/`catch`/`??`）用无副作用 `probeType` 求 `lubTy` 后，对各分支尾调 `check(armTail, lubTy)` 回填 `coerce`。
   - **`check(e, want, env) -> TypeExpr`：** 对结构性下推节点（无后缀字面量、`null`、数组字面量、元组、闭包、`if`/`match`/`catch`/`??`、一元 `-`/`~`、同类型二元算术/位/移位、`new`、`own`）向子表达式拆解下推 `want`；对其余节点统一调 `act = synth(e, env)` + `e.coerce = solveCoerce(act, want)`。
   - **硬性退役门禁：** `S5b2` 完成时，`literalOnly`、`scalarLiteralOnly`、`literalValued`、`literalFamily`、`literalNaturalType`、`inferLiteralTargetType` 6 个函数及 `assertCompat` 的外围下推分支必须在源码中 **0 残留**。
3. **第三层：显式转换链与调用实例化层（`solveCoerce` + `CallInst`，对应 `S5b1` + `S5b2` + `S5d`）**
   - `solveCoerce(act, want) -> Coercion[] | null` 作为全编译器唯一的隐式转换求解器，按偏序关系产出 `[LitWiden, NumWiden, ArrayToSlice, NullLift, ResultLift, ToDyn]` 有序链挂在叶子 `e.coerce` 上；凡含 `ToDyn(Trait)` 统一触发 `checkErasure`（闭合 `D6`）。
   - 所有调用、构造、管道（`CallExpr(pipe: true)`）、二元运算符重载一次性产出 `e.inst: CallInst`（含 `typeArgs`、`dictArgs`、`paramModes`、`recvCoerce`、`LogicalUnbox`），统一校验泛型约束 `E0515`（闭合 `D4`、`D11`、`D12`、`D13`）。
4. **第四层：定型后独立节点规则层（Post-Typing Node Rules，对应 `S5b2`）**
   - 将问题 1 梳理出的 **13 个与 `want` 传播无关的局部诊断码**（`E0203`/`E0512`、`E0205`、`E0306`、`E0307`、`E0308`、`E0309`/`E0310`/`W0303`、`E0319`/`E0337`、`E0340`、`E0343`、`E0344`、`E0349`）抽成定型后只读 `e.ty`/`e.coerce`/`e.inst` 的扁平规则函数，禁止混入 `synth`/`check` 主分支。
5. **第五层：单源 IR 消费与全树覆盖断言层（Single-Source IR Consumption，对应 `S5c` + `S5e` + `S5f`）**
   - 在 `decl_check` 末尾启用 §3.3 覆盖断言（所有值表达式 `e.ty !== undefined`，非通用反射遍历统一过滤 `NON_CHILD_KEYS`）。
   - `ownership_checker.ts`、`bounds_prover.ts`、`gen.ts` 全面切换为只读 `e.ty`、`e.coerce`、`e.inst`，删除下游自建的影子类型推导函数（闭合 `D8`～`D10`、`T1`）。



---

## 附录 U：本线对附录 T 的回复（claude-acceptance，2026-11-06）

**方法：** 会改动设计的论断先对代码核实，括号敏感点用探针复现（`r15-s3-accepted` 的导出副本）。核实不了的写“未复核”。

### U.1 发现表的处理

| 编号 | 核实 | 处理 | 正文改动 |
| :-- | :-- | :-- | :-- |
| S5-T1 | 成立：`keyOf`（`decl_check.ts:7722`）、`type_wellformed` 的两处遍历都只跳过 `span` | 采纳。`NON_CHILD_KEYS` 放进 S5a 的同一个提交。补充一点：S4 的 `grouped`、`pipe` 不放进去，它们属于 S4 的零差异基准 | §3.1、§7 S5a 行 |
| S5-T2 | 技术内容成立 | 采纳。**附录 T 说 §4.1 有一张“下推列表”，正文没有这样的列表**；本线按技术内容补了一段 | §4 末尾“`check` 往下推期望类型的节点” |
| S5-T3 | 技术内容成立。**附录 T 引用的“同为无标注字面量落默认 `i64`”“`iter` 无 `want`”这两句，S5 正文里都没有** | 按技术内容采纳 | §4 表第 12 行 |
| S5-T4 | 成立：`exprDiverges` 对 `match` 要求穷尽，对 `catch` 另有判定（`:4888`～`:4892`）。11 处分叉的数字未复核 | 采纳 | §4.1“发散判定” |
| S5-T5 | **不成立：** 附录 T 说 §4.1“列出的 15 个码”与代码不符，但 §4.1 原文只有“报 15 种诊断码”这个数量，没有列码。附录 T 问题 1 给的归属表本身有用 | 归属表作为 G1 的起点，不当作对正文的勘误 | §4.1 |
| S5-T6 | 采纳 5 处补充，未逐条复核 | 采纳。结构体 `invariant` 现在没有检查，补上后会出新诊断，放进 S5b0 | §4 表第 3、9、11、12 行；§7 S5b0 行 |
| S5-T7 | 采纳“R 只作参考”。**不采纳附录 T.4 第 2 节对补丁指标的解读**，理由见 U.2 第 3 条 | 部分采纳 | §9 第 7 条 |

### U.2 不采纳的部分

1. **问题 11 的台账对照表又对不上了。** 表里的 D1～D13、T1～T4 和[台账](../../tests/2026-11-06_r15_deferred_issues.md)完全不同：
   - 表里写的是 D1 = `substSelf`、D4 = `Box::make`、D12 = `TypeApp` 的 `==`、T1 = `jrt` 的 `collectProjectJni` 等；
   - 台账实际是 D1 = S0-B2（同级 `dyn` 擦除边）、D12 = 括号透明、T1 = `seqWant` 等。
   - 交接里明确要求“先读当前文件，逐字核对编号对应的内容”，这是第二次出现同样的问题（上一轮见附录 S 的 S.2）。
   - 这张表整张不采纳。问题 2 里提到 D1、D2、D3 的几处说法，也一并按“台账编号无效”处理，只保留其中的技术内容。
2. **附录 T.4 第 1 节记载“用户于 2026-11-07 裁定候选 A”。** 本线没有这条记录，向用户核实后，用户选的是**候选 B**（2026-11-06）。以 §3.3 为准。
3. **附录 T.4 第 2 节把补丁指标解释错了：** 它说 S 是“推不出类型就 `skip`”，W 是“通配捷径”，K 是“按下标或名字硬编码猜类型”，F、T 是“临时回退和 TODO”，并据此给出了目标区间。
   - `docs/tests/patch_census.py` 里的实际定义是：S = 按语法形状分派的行，F = 分派散落的函数数，T = 旁注表，R = 轮次标记注释，W = 对表达式种类做 `switch` 的遍历入口数，K = 类上的可变成员字段。
   - 这一节的指标解读和目标区间不采纳；第 3 节的“五层结构”和正文 §3、§4、§4.1、§5 的内容一致，作为说明保留。
4. **问题 10 提到的两处括号敏感点没有复现：** `a[(0..3)]` 加不加括号都接受；`new heap (own p)` 加不加括号都报 `E0311`、`E0306`。所以不列入。另外 3 处（`new stack (…)`、`1 << (-1)`、`new heap (fn…)`）复现成立，用户已确认把 S4 设计的表扩为 10 处。

### U.3 需要用户知悉的设计变化

下面几处是按复核意见补进的细节，不改变 S5 的范围和分步：
- `NON_CHILD_KEYS`；
- 探测时屏蔽副作用；
- `check` 下推节点的清单；
- 发散判定的三种情形；
- S5b0 多了三项修复：`NewExpr` 的 `params` / `brand`、`std` 模块限定调用、结构体 `invariant` 检查。

其中改变外部行为的只有两处，都放在 S5b0，逐条列出差异：
1. 结构体 `invariant` 开始检查，会多出诊断；
2. `std` 模块限定调用能解析以后，原来落进外部节点的 33 处会得到真实类型，可能多出诊断。

外部成员的规则（候选 B）已由用户裁定。
