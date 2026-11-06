# R15 S5 设计：带类型的 Core、唯一转换入口、检查器重写

> **状态：** 📝 草案。先由 antigravity 独立评审（[`T-20261106-r15-s45-review`](../handoff/T-20261106-r15-s45-review.md)），再交用户确认（计划 §4：S5 开工前设计文档和检查清单要经用户确认）。
> **作者：** `claude-acceptance`，2026-11-06。
> **依据：**
> - [不收敛报告](../tests/2026-11-05_s2_1b_3_convergence_report.md) §4（结构原因）、§9.1 第二步、§9.3 第 2 条、§9.4；
> - [R15 计划](./s2_1b_r15_structural_plan.md) §3 Q1、Q4，§4 S5 行，§9.3（`P-25` 组 2 检查器部分、组 3、S0 移交项）；
> - [`P-25`](../design/specs/proposal/view_conversion_and_dyn_origin_proposal.md) `v2.2`；
> - [S4 设计](./s2_1b_r15_s4_design.md)（S5 在 S4 的新 Core 上做）；
> - [R15 已知问题台账](../tests/2026-11-06_r15_deferred_issues.md)。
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
  ty?: Ty;            // 该表达式求值所得的类型，转换之前的
  coerce?: Coercion;  // 该值进入去向时的隐式转换；没有转换就不写
  inst?: Inst;        // 调用点、构造点的实例化，取代 callInst、ctorInst
}
type Coercion =
  | { kind: "ToDyn"; trait: TraitRef; mut: boolean; eraseTy: Ty }   // 栈 dyn / mut dyn
  | { kind: "ToHeapDyn"; trait: TraitRef; eraseTy: Ty }
  | { kind: "NullLift"; to: Ty }                                     // T → T?
  | { kind: "LitWiden"; to: Ty };                                    // literal → str / String（P-25 保留的那一条）
```

- **转换写成字段，不写成包装节点：** Q1 原文是“显式的 `coerce` 节点”。这里改成挂在叶子上的字段，语义和包装节点等价：值先按 `ty` 求出，再按 `coerce` 转换后进入去向。
  - **好处：** 不用改写父节点的子指针，节点身份、span 都不变；S4 的 `coreOf` 缓存和测试也不受影响。
  - **请用户确认**（§10 第 1 项）。
- **`Coercion` 的种类以现行规范为准。** G1 时实施方要对照 core/01 §1.4、§3 和 `P-25` §2.4，列出现行规范允许的全部隐式转换，逐一对应到上面的某一种。没有对应的，停下登记，不自己加。
- **写一次：** 字段只由 `decl_check` 写，同一节点写第二次就是内部错误。期望类型可能要回溯重算，所以写入在节点的最终定型时做，G1 时实施方要说明是在哪个时刻。

### 3.2 类型表示

现在有两套类型表示：`decl_check` 用的 `TypeExpr`（Surface 类型语法），`ownership_checker` 用的 `CoreType`（旧 Core）。

- **建议：** `Ty` 就用 `decl_check` 现有的 `TypeExpr`，但必须规范化。`CoreType` 改为由 `Ty` 经纯函数 `toCoreType(ty)` 得到，这个函数就是 `desugar.ts:96` 的 `coreType`，S4 时已经迁到 `core/types.ts`。
- **规范化的要求：**
  - 别名已经展开；
  - `Self` 已经代入；
  - 泛型实例化后的类型形参已经代入，这样台账里的 J15、J20p 自然关闭；
  - 比较类型时不看 span。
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
- `unknownSites` 和 `skip_audit` 里“类型未知”那一类应当降到 0。S5a 先实测现在的数量（§8）。

## 4. 唯一转换入口 `checkExprWithWant`

裁定 9.3 第 2 条：`decl_check` 里只留一个按期望类型向下推的入口。

```
checkExprWithWant(e, want, env):
  控制流的壳（if / match / catch / ?? / 块尾）：把 want 推给每个不发散分支的尾值
  元组 / 数组字面量：按元素位型推（want 是元组就逐位，是数组就推元素类型）
  结构 / 枚举构造：按字段、载荷的声明类型推，类型实参已代入
  叶子：e.ty = 推出的类型；需要隐式转换就写 e.coerce，并在这里校验 E0203、E0512、E0515
```

- **7 类去向全部改走这个入口：**
  1. `val` / `var` 初值；
  2. `=` 右值；
  3. 函数、方法、闭包、函数值的实参；
  4. `return` 和块尾；
  5. 结构体字段；
  6. 枚举载荷；
  7. 数组、元组元素。
- **G1 要交一张表：** 实施方按文法（next/00）列出全部“值进入有类型的位置”，每一个都对应到上面 7 类中的一类。字段默认值、`??` 右侧、`new heap` 的操作数、`yield`、`raise` 等不在 7 类里的，要么并入某一类，要么写明理由。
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

### 5.4 `gen`

- 擦除代码只在带 `coerce` 的叶子处发出；`storeDyn`、`argDemoted` 和各个去向上的 `dyn` 特判全部删除（关闭 R15-B1、B4、B6）。
- 删除 `exprDeclType`，类型一律读 `ty`；`sema_notes` 的 5 张表改成读节点字段（`inst`、`ty`、`coerce`、`ForStmt` 上的 iter 标记），然后删除这个模块。

## 6. 规范和期望同批切换

按计划 §9.3 逐项执行，这里不重复列。补充两点：

- 规范卷 core/03 §3.1、§3.2，以及 next/01 §2.1，按 `P-25` §2.4 (4)、(5) 逐字替换，和检查器在同一个提交里切换（S5e）。
- 期望值的修改（矩阵、探针、语料）逐条写明依据。探针的期望由验收线给（计划 §2 第 6 条）：S5e 开工前，验收线把 `r15_probes.cases` 里 `ND*`、`NK*` 按 `P-25` 改好的期望交给实施方。

## 7. 分步

| 步 | 内容 | 行为 |
| :-: | :--- | :--- |
| **S5a** | `ty`、`inst` 写到 Core（§3）。`sema_notes` 保留，但同时写节点字段。新增 `tools/ty_audit.ts`：在全部输入集上比较 `ty` 和 `inferType`、`exprDeclType` 的结果，列出不一致的位置，也就是三套推导分歧的实测证据；同时统计违反覆盖不变式（§3.3）的节点数 | **零差异**（用 S4 的 `zero_diff` 证明）；`ty_audit` 的数字写进日志，只登记，不修 |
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

- [ ] G0：在 `r15-s4-accepted` 上重测 §2 的数字，以及 `unknownSites`、`skip_audit` 里“类型未知”的数量。
- [ ] G1：
  - 隐式转换种类的对照表（§3.1）；
  - 值位置到 7 类去向的映射表（§4）；
  - `ty` 写入时刻的说明（§3.1）；
  - 类型规范化规则的核实：别名、`Self`、类型形参（§3.2）。
- [ ] G0 补充：
  - 补丁退役表（§4.2 第 1 条），覆盖 `decl_check`、`gen`、`ownership_checker`；
  - 形状普查：每种控制流的壳被哪些函数各自递归，作为 §4.1 的替换清单。
- [ ] S5a：`ty_audit` 的数字；`zero_diff` 为 0。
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

## 9. 准出

这里只列本设计新增的几条，原有准出见计划 §4 S5 行和 §9.3：
1. 网格 v2 的运行违例为 0，`illtyped` 为 0。
2. R15 探针、`p25_review` 探针、S0 留出探针两节全部符合。
3. 台账里归属 S5 的条目全部关闭。
4. 覆盖不变式成立，`unknownSites` 为 0。
5. `regress --full`、`--catalog` 全过；跑一个新种子的 fuzz，健全性缺陷为 0。

**停止条件：**
1. S5a 出现行为差异。
2. G1 发现规范没写到的隐式转换或去向（铁律 1）。
3. `jrt` 判定本身有问题，这一条不在本段改。

这三种情况都停下问用户，不登记放行。

## 10. 待用户确认

1. **转换写成叶子上的字段（§3.1），不写成包装节点。** 语义等价，节点身份不变。
2. **类型表示（§3.2）：** `Ty` 用规范化后的 `TypeExpr`，`CoreType` 由它派生；不另起第三套类型表示。
3. **拿不到类型就拒绝（§3.3）。** 未标注位置里，现在“推不出就放行”的写法会改为被拒绝或报内部错误，S5d 会把影响逐条列出。
4. **验收节奏（§7）：** S5a 之后、S5f 之后各验收一次，问题记入台账，不退回；只有 S5a 必须零差异。
5. **`decl_check` 内部改为 `synth` / `check` 骨架（§4.1），补丁按 §4.2 逐步退役。** 2026-11-06 用户已给出方向（“逐步替换掉，可以分步骤实施”），这里请确认具体的拆法：S5b 拆成 S5b1～S5b3 三步，`checkLit` 里的规则检查拆成独立检查。代价是 S5 的工作量明显变大，接近重写 `decl_check` 的检查部分。

---

## 附录 R：独立评审（antigravity，2026-11-06）

> **评审任务：** [`T-20261106-r15-s45-review`](../handoff/T-20261106-r15-s45-review.md)
> **评审基线：** 分支 `S2.1b-r15` HEAD `cf2b22a`（代码基线 `8280a9e` / `6f68988`），实测数据在 `git archive cf2b22a` 导出副本上采集。
> **评审结论：** **改后再交**（发现 **2 项 Blocker、3 项 Major、1 项 Minor**；修完下表 `S5-R1`～`S5-R5` 的设计缺陷与缺口后即可交用户确认并进入实施）。

### R.1 发现表

| 编号 | 级别 | 位置 | 问题 | 依据（`文件:行` 或实测） | 建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `S5-R1` | **Blocker** | §3.3、§7 | **§3.3 覆盖不变式（“每个产出值的 Core 表达式都必须带有 `ty`，并且不是未知类型”）在现行接受语料上存在 3 类结构性例外，未在设计中界定边界**：<br>1. **C-FFI 导入与未装载跨包类型**：`spec_corpus` 接受单元 `E0204-P1..P8` 含 `import c "libm.so" as m; return m.sqrt(x)`（C 动态库无 Jenny 签名声明）；`E0315-P2.jn` 含 `import geo.shapes.{Point}; val p: Point = ...; return p.x` 与 `val q = Foo { kind: 1 }; return q.kind`（专门测试未知名不透明 Q4）；`E0504-P2`、`E0505-P1`、`E0513-P1`、`E0514-P1` 因 `corpus.ts:44` 未加载子目录 `lib/mod.jni` 导致 `lib.W` 未解析；<br>2. **`void` 调用与无 `else` 的语句级 `IfExpr`**：现行 `sigOf` 对 `void` 函数/方法返回 `ret: null`（实测 38 处 `CallExpr` 如 `v.push`、`v.clear`、`assert` 返回 `null`），`IfExpr` 在 `elseBranch === null` 时返回 `null`（28 处）；<br>3. **语法上同为 `CoreExpr` 但非值的节点**：`CallExpr.callee`（直接函数名 `IdentExpr`、方法/关联函数/元组变体 `FieldExpr`）、`FieldExpr.target`（类型/枚举/模块宿主名如 `Vec.new()` 中的 `Vec`、`i64.MAX` 中的 `i64`）、以及 `ForStmt.iter` 上的 `iter fn` 调用（`next/00 §7.2` 规定 `iter fn` 调用不是值、无值类型）。 | `cf2b22a` 导出副本实测（见下 §R.2 问题 1）、[`compiler/tests/spec_corpus/E0204/E0204-P1/case.jn:11`](../../compiler/tests/spec_corpus/E0204/E0204-P1/case.jn#L11)、[`compiler/tests/spec_corpus/E0315/E0315-P2.jn:11-20`](../../compiler/tests/spec_corpus/E0315/E0315-P2.jn#L11)、[`compiler/src/backend/js/corpus.ts:44-46`](../../compiler/src/backend/js/corpus.ts#L44)、[`compiler/src/verify/decl_check.ts:4423,4441`](../../compiler/src/verify/decl_check.ts#L4423) | 1. 在 §3.3 明确排除上述第 3 类“非值语法节点”（`CallExpr.callee` 静态被调者、`FieldExpr.target` 类型/模块宿主、`ForStmt.iter` 的 `iter fn` 调用）；<br>2. 规定 `void` 调用和无 `else` 的 `IfExpr` 的 `e.ty` 写入 `VOID`（`TypeName "void"`），而非 `null`；<br>3. 修复 `corpus.ts` 加载子包 `.jni`；对 `import c` 外部调用按去向 `want` 定型（无 `want` 置 `VOID`）；明确 `E0315-P2.jn` 在 S5d 随“拿不到类型就拒绝”迁移或淘汰。 |
| `S5-R2` | **Blocker** | §3.1、§4 | **§3.1“同一节点 `ty` 只写一次”与规范要求的“按约束收集后统一求解（实参顺序无关）”存在冲突，缺乏显式的“纯探测（Probe）vs 提交写入（Commit）”两阶段协议**：<br>实测现行 `decl_check.ts` 在 200 个接受单元上对 `1,491` 个节点调用 `typeOf` 共 `3,062` 次（单节点最高 `12` 次），在 8 个节点上前后返回不同结果（因 `checkReturnExits` 在 `:7419` 用不含局部 `val`/`var` 的初始 `env` 提前调 `sigOf`），且 `notes.callInst` 发生 **93 次优先级覆盖（`prio 1 → 2`）** 与 **113 次同优先级归并**。<br>即便改为 `checkExprWithWant`，以下 5 类场景仍须先观察子表达式才能算出 `want`：① 泛型实参联合定型（`max(3, i64 { 5 })` 与 `max(i64 { 3 }, 5)` 等价，`core/01 §1.1` 第 2 条）；② 二元运算联合定型与拓宽（`val x: i16 = small_i8 + 200`）；③ 无外层 `want` 的 `if`/`match` 分支最小公共类型合流（`if c { 1 } else { x_i32 }`）；④ 区间两端互推（`for i in 0..n`）；⑤ 闭包形参/返回双向推导。 | `cf2b22a` 导出副本实测（见下 §R.2 问题 2）、[`compiler/src/verify/decl_check.ts:1502-1542,7419`](../../compiler/src/verify/decl_check.ts#L1502)、[`docs/design/specs/core/01_types.md:39-44,86-88`](../design/specs/core/01_types.md#L39) | 1. 在 §3.1 与 §4 明确规定**两阶段协议**：约束收集期调用纯函数 `probeType(e, env): Ty \| null`（不写 `e.ty`/`e.coerce`/`e.inst`、不发诊断），求解出目标类型 `solvedWant` 后，仅调用一次 `checkExprWithWant(e, solvedWant, env)` 唯一写入 `e.ty`、`e.coerce`、`e.inst`；<br>2. 将 `checkReturnExits` 移到 `checkExprWithWant` 之后执行，直接读 `e.ty`，消除空 `env` 提前求值。 |
| `S5-R3` | **Major** | §3.1、§5.4 | **§3.1 的 `Coercion` 枚举遗漏 3 类现行规范隐式转换，且单值 `coerce?: Coercion` 无法表达复合转换链**：<br>1. **遗漏数值无损拓宽 `NumWiden`（`core/01 §1.4` 第 2 条）与二元运算位宽**：`i8→i16→i32→i64`、`u8→u16→u32→u64`、`u8→i16..i64`、`f32→f64`。§5.4 删除 `sema_notes`（含 `notes.binopTy`）后，若无 `NumWiden`（或 `BinaryExpr.ty`），`gen.ts` 将丢失算术位宽与拓宽信息；<br>2. **遗漏结果抬升 `ResultLift`（`core/01 §1.4` 第 2 条）**：`S → T ! E` 及 `S ! E → T ! E`（当 `S <= T`）；<br>3. **遗漏接收者自动解盒 `UnboxRecv`（`heap T → T`，`core/01 §4:220`）与管道左端 `mut` 合成（`next/00 §8.1`）**；<br>4. **§3.1 第 65 行注释笔误**：`P-25` §2.4 已废除 `literal → String`（须写 `.to_string()`），仅保留 `literal → str`；<br>5. **复合转换丢失**：规范允许转换组合（如 `val x: i64? = small_i8` 需 `NumWiden(i8→i64) + NullLift(i64→i64?)`；`val s: str? = "hi"` 需 `LitWiden + NullLift`；`val d: (dyn Tr)? = v` 需 `ToDyn + NullLift`）。单字段 `coerce?: Coercion` 只能记一步。 | [`docs/design/specs/core/01_types.md:74-82,193-220`](../design/specs/core/01_types.md#L74)、[`docs/design/specs/proposal/view_conversion_and_dyn_origin_proposal.md:148-165`](../design/specs/proposal/view_conversion_and_dyn_origin_proposal.md#L148)、[`compiler/src/sema/sema_notes.ts:50`](../../compiler/src/sema/sema_notes.ts#L50) | 1. 将 `ExprBase.coerce` 改为有序数组 `coerce?: readonly Coercion[]`（按从内向外顺序应用，无转换时不写），并规定 `effectiveTy(e) = e.coerce?.at(-1)?.to ?? e.ty`；<br>2. 在 `Coercion` 联合中补入 `NumWiden`、`ResultLift`（并在调用节点或接收者上记录 `UnboxRecv` 与管道 `mut` 合成）；<br>3. 修正 `LitWiden` 注释为仅 `literal → str`。 |
| `S5-R4` | **Major** | §4 | **§4 的 7 类去向未完整覆盖 `next/00` 文法中的另外 8 类值位置，若漏走 `checkExprWithWant` 将直接触发 §3.3 内部错误**：<br>未列入 7 类主表的语法值位置包括：① `ConstDecl.value` / `StaticDecl.value`；② `FieldDecl.default`（结构体与记录变体字段默认值）；③ `Param.default`（形参默认值）；④ `ConstructExpr` 的 `ScalarHead`（`i64 { e }`）、`ArrayHead`（`[len]T { ... }` 含 `len` 与 `fill`）、`NewExpr`（`options` 与 `operand`）、以及类型内嵌表达式 `TypeArray.lenExpr` / `TypeConstArg.expr`；⑤ `ClosureExpr.captures` 初值（`fn[k = e]`）；⑥ 布尔条件与契约位（`if`/`while`/`guard` 条件、`match` 守卫 `if g`、`requires`/`ensures`/`invariant`、`!`/`&&`/`\|\|`）、`RequiresClause.elseExpr`、`match` 被测式与 `is` 左端；⑦ `DivergeExpr.value`（`?? return e`）、闭包箭头体 `=> e`、`RaiseStmt.value`、`YieldStmt.value`；⑧ 运算符重载复合赋值 `a += b` / `a[i] = b`、下标 `a[i]`、以及 `for x: T in a..b` 的区间端点反向推导（`core/01 §1.1` 约束 ⑬）。 | [`docs/design/specs/next/00_syntax_and_control_flow.md:543-736`](../design/specs/next/00_syntax_and_control_flow.md#L543)、[`docs/design/specs/core/01_types.md:55,68-73`](../design/specs/core/01_types.md#L55)、[`compiler/src/verify/decl_check.ts:7085-7465`](../../compiler/src/verify/decl_check.ts#L7085) | 将 §4 扩展为完整的“语法值位置 → 期望类型 `want` 映射总表”（见下 §R.2 问题 5），确保 AST 中每一个值位置节点均由 `checkExprWithWant` 走过。 |
| `S5-R5` | **Major** | §3.2 | **现行 `decl_check.ts` 的类型规范化函数存在 3 处缺陷，直接复用会破坏 §3.2 的 `Ty` 唯一性与等价关系**：<br>1. **`substSelf` 漏掉 `TypeFn` 与 `TypeDyn`**：`decl_check.ts:1203-1229` 的 `switch` 未处理 `TypeFn`（落入 `default: return t`），导致 `fn(Self) -> Self` 中的 `Self` 未被代入；<br>2. **`normalize` 与 `toCoreType` 未统一折叠 `TypeArray.len`**：`[0x3]i64`、`[3]i64`、`[1 + 2]i64` 与 `[N]i64`（`const N: isize = 3`）在 `TypeArray` 上的 `len`/`lenExpr` 形态各异，且 `desugar.ts:110` 的 `coreType` 无编译期常量环境，无法将 `[N]T` 转为定长 `array`；<br>3. **`typeSame` 含通配符捷径（非等价关系）**：`decl_check.ts:5228,5240,5244` 将空 `segArgs`（如裸 `Vec`）和 `unknownTypeName` 当作任意实例化的通配符（`typeSame(Vec<i32>, Vec) === true`），破坏传递性。 | [`compiler/src/verify/decl_check.ts:307-408,1203-1229,5024-5052,5206-5292`](../../compiler/src/verify/decl_check.ts#L1203)、[`compiler/src/hir/desugar.ts:96-143`](../../compiler/src/hir/desugar.ts#L96) | 在 S5a 中建立统一的 `normalizeTy(t, ctx)`：① 补齐 `substSelf` 的 `TypeFn`/`TypeDyn` 分支；② 对 `TypeArray` 用 CTFE 求值并将 `len` 规范化为十进制数字串（如 `"3"`），供 `toCoreType` 直接读取；③ 提供严格结构等价函数 `tyEquals(a, b)`，与通配符容错分离。 |
| `S5-R6` | **Minor** | §5.1、§7 | **1. `ownership_checker.ts:2760` 的 `checkPipe` 漏调 `applyCallAbsorb`**：`checkCall`（`:2639`）依次调用 `checkCallModes` 和 `applyCallAbsorb`，而 `checkPipe`（`:2760`）只调了 `checkCallModes`，导致 `x \|> f(mut view_dest)` 漏掉 `mut` 视图形参的来源吸收；<br>**2. §7 中 `S5a` 与 `S5b` 的边界表述需澄清**：§7 写 `S5a` 统计违反 §3.3 覆盖不变式的节点数且保持零差异，而 `checkExprWithWant` 在 `S5b` 才落地——需明确 **§3.3 覆盖不变式抛内部错误的强断言在 `S5b`/`S5d` 开启**，`S5a` 仅由 `ty_audit.ts` 统计缺口基线而不抛异常。 | [`compiler/src/verify/ownership_checker.ts:2639-2642,2738-2761`](../../compiler/src/verify/ownership_checker.ts#L2639)、S5 设计 §3.3 与 §7 | 1. S5d/S5e 将 `borrow_cfg` 的 `pipe` 与 `call` 合并（或补调 `applyCallAbsorb`），并新增 `x \|> f(mut view_dest)` 回归探针；<br>2. 在 §7 `S5a` 行注明：`S5a` 仅记录 `ty_audit` 基线（不开启缺 `ty` 抛错断言），`S5b` 切换 `checkExprWithWant` 后 `ty` 覆盖率达 100%，`S5d` 开启强断言。 |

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

逐项核对 [`s2_1b_r15_structural_plan.md`](./s2_1b_r15_structural_plan.md) §3（Q1～Q6）、§4 S5 行、§9.3 与 [`2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)（`D1`～`D7`）：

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

