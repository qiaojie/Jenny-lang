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
| **S5b** | `checkExprWithWant`（§4）和 `coerce`。7 类去向改走这个入口，`E0203`、`E0512`、`E0515` 的校验移到叶子 | 诊断可能有变化。每条差异逐条列出依据，只允许出现在转换相关的码上 |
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
- [ ] S5a：`ty_audit` 的数字；`zero_diff` 为 0。
- [ ] S5b～S5e：每步的差异表，每一条都写明依据。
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
