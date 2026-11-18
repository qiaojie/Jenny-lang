# 结构设计卡：用户算符调用按成员调用统一判定（台账 `D180` / `D181` / `D179`，收口 `D175` / `D176` 一类）

- **任务 ID：** `T-20261118-user-op-call-design`（本卡）；编码任务等评审通过、用户确认后另派
- **起草 / 评审：** `claude-acceptance` 起草 v1（用户 2026-11-18 指示“写结构方案”）。按 [实施 SOP](../rules/implementation_sop.md) §4.2，评审须由起草线以外的独立线对照 `HEAD` 进行，建议 `claude-code`（编码线，持有 `D175` / `D176` 的代码上下文），由用户指定
- **分支与基准提交：** 分支 `D180`，基准 `develop` = `fabeacde`（已合入 `D176`；`compiler/` 与 `f2cf9e0a` 相同，`git diff --stat f2cf9e0a fabeacde -- compiler` 为空）。本卡所有 `文件:行号` 与实测输出都取自 `fabeacde`
- **合规依据：** [实施 SOP](../rules/implementation_sop.md) §4 第 4 条（停止规则）、§4.1 第 7 条（真结构方案判据）、§4.2 第 3 条；`AGENTS.md` §3 铁律 5
- **关联：** [D176 / D177 验收报告](../tests/2026-11-18_d176_d177_acceptance.md) §5；台账 [`D175`、`D176`、`D179`、`D180`、`D181`](../tests/2026-11-06_r15_deferred_issues.md)；本卡探针 [`2026-11-18_user_op_call_design_probes/`](../tests/2026-11-18_user_op_call_design_probes/)，以及 [D176 / D177 验收探针](../tests/2026-11-18_d176_d177_acceptance_probes/)（`h1`、`h1m`、`k1`）
- **状态：** 草案 v1，待评审（交 `claude-code`，[`T-20261118-user-op-call-design-review`](../handoff/T-20261118-user-op-call-design-review.md)）；评审通过并经用户确认后再派编码
- **用户裁定：** §9 的 `R1`～`R4` 用户 2026-11-18 均按建议取 A

---

## 0. 问题一句话

用户算符调用（`a + b`、`-a`、`a[i]`、`a[i] = v`、`a += b`）在语义上就是调用 `impl` 里带 `@operator` 的成员函数，但检查器没有给它一个统一的定义。9 个站点各自拼出方法调用检查的一部分：选提供者、代入、impl 约束、实参判定、存在性判定，以及和内建算符拦截的先后顺序。每轮修复只补上被报出来的那一块，于是同类问题连续复发：

| 轮次 | 台账 | 算符路径漏掉的那块（方法调用早已有） |
| :--- | :--- | :--- |
| 2026-11-18 | `D175` | 右操作数不走实参位兼容判定 |
| 2026-11-18 | `D176` | 签名不代入 `impl<T>` 的类型实参 |
| 2026-11-18 | `D177` | 用户算符仍进内建公共类型判定 |
| 本卡 | `D180` | 不校验 impl 形参约束（`E0515`），二元、一元、下标、复合赋值都漏 |
| 本卡 | `D181` | 一元算符的存在性按裸名查表，不按实例匹配 |
| 本卡 | `D179` | 内建切片拼接拦截排在用户算符之前 |

## 1. 基准定位、规范条文与现状实测（SOP §4.2 第 1 项）

### 1.1 规范依据（`fabeacde`，整行或整句原样摘录）

1. **impl 只对匹配的实例生效，约束匹配后校验：** `docs/design/specs/next/01_traits_and_generics.md` §1.5 IT-2（第 194、199 行）：
   > 一个 `impl` 只对**匹配**其目标模式的实例生效：

   > 5. **impl 约束**：匹配后再校验（`E0515`，语义不变）。
2. **`E0515` 覆盖 impl 形参约束：** `docs/design/specs/next/08_diagnostics_registry.md` 第 141 行（节选）：
   > 亦含 impl 目标模式匹配后 impl 形参约束不满足（2026-10-31 S1.4c-1 登记，S1.4c-3 升格为现行；2026-11-04 P-24 扩充）
3. **`E0339` 覆盖算符调用无匹配 impl：** 同卷第 115 行（节选）：
   > 亦含方法/算符调用没有任何 impl 目标模式匹配接收者实例（含部分特化、交换、嵌套、数组、非线性目标；2026-10-31 S1.4b-3 登记，2026-11-04 P-24 扩充）
4. **算符操作数按签名判定：** `docs/design/specs/core/01_types.md` §1.4 第 1 条（节选）：
   > 算术、位与比较运算的两侧须有公共无损拓宽类型（移位量除外，定义了 `@operator` 的类型按其签名）
5. **算符是 impl 成员函数，签名形态受限：** next/01 §1.2 第 3 条（第 89～95 行）：`@operator` 只能标在 `impl` 块内的 `FnDecl` 上，14 项白名单，二元 `(self, rhs: Rhs)` / `(own self, rhs: Rhs)`，一元 `(self)` / `(own self)`，`[]` 为 `(self, idx: Idx)`，`[]=` 为 `(mut self, idx: Idx, val: Val)`；“对未定义对应算符的类型使用运算符报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**”。

规范已经覆盖本卡需要的全部判定（impl 适用性、约束、签名判定、报码），**不需要改规范**。本卡只改实现结构。

### 1.2 现状代码位置（`compiler/src/verify/decl_check.ts`，`fabeacde`）

**方法调用（参照实现）：** `sigOf`（`:3335`）的成员提供者分支 `:3553`～`:3609`：

| 步骤 | 位置 |
| :--- | :--- |
| 按完整目标模式选提供者 `selectMemberProvider` | `:3556` |
| impl 实例实参 `implInstOf`（`D176` 已与算符共用） | `:3560`（定义 `:1266`） |
| impl 约束校验 `implBoundFailures` → `E0515` | `:3563`～`:3567` |
| 签名代入：impl 形参 → `Self` | `:3568`～`:3574` |
| 方法级类型形参统一实例化 + `noteCall` 注解 | `:3577`～`:3595` |
| 非泛型 `noteCall`（`implId` 定位发射体） | `:3597` |
| 实参逐个 `check(a.value, want, …)`（`CallExpr`） | `:8023`～`:8035` |

**用户算符（9 个站点 + 6 处裸名查表）：**

| 站点 | 位置 | 选提供者 | 代入 | impl 约束 | 实参判定 | 存在性判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 统一查找 `userOpFor` / `userBinaryOp` | `:7038` / `:7029` | `selectOpProvider`（`:1240`）或 `findTraitBoundOperator` | 有（`D176`） | **无** | — | — |
| 二元 `synth`（返回类型） | `:5079` | `userOpFor` | 有 | **无** | — | — |
| 二元 `checkRulesAt` | `:7708`～`:7738` | `userBinaryOp` | 有 | **无** | `check`（`D175`） | 先查切片拼接拦截 `:7713`（**`D179`**），再查用户算符 |
| 一元 `synth` | `:5047`～`:5059` | `userOpFor` | 有 | **无** | — | 无提供者时**原样返回操作数类型**（`:5059`） |
| 一元 `checkRulesAt` | `:7623`～`:7644` | — | — | — | — | **`idx.operators.has(裸名.op.1)`**（`:7638`，**`D181`**） |
| 一元 `!`（`synth`） | `:5032` | `userOpFor` | 有 | 无 | — | `!` 不在白名单（声明处报 `E0112`），属死分支 |
| 下标读 `synth` | `:5204` | `userOpFor` | 有 | **无** | — | — |
| 下标读 `checkRulesAt` | `:8324` | `userOpFor` | 有 | **无** | `check` | — |
| 下标路径段 `lvalueType` | `:4354` | `userOpFor` | 有 | **无** | — | — |
| 下标写 `[]=` `stmtCheck` | `:8736` | `userOpFor` | 有 | **无** | `check` | — |
| 复合赋值 `op=` `stmtCheck` | `:8772` | `userOpFor` | 有 | **无** | `check` | — |

**裸名查表 `idx.operators`**（键 `${owner}.${op}.${arity}`，写入 `:717`，同名多个 impl 时后写覆盖前写）：读处 `:5953`（`candidateSupportsUnaryOp`）、`:5961`（`candidateSupportsBinaryOp`）、`:7395` / `:7396`（`checkBinaryCompat` 里“自定义算符按其签名判定”的提前返回）、`:7638`（一元存在性）。它和按实例选提供者的 `idx.opCands` / `selectOpProvider` 是**两张平行表**，回答的是同一个问题：类型有没有这个算符。

### 1.3 现状实测（`fabeacde`，`vrun.ts`：检查结论 + `--unchecked` 送进 `jrt` 的结果）

| 探针 | 写法 | 检查 | `jrt` | 对照（同签名写成方法调用） |
| :--- | :--- | :--- | :--- | :--- |
| `h1`（D176/D177 探针） | `impl<T: Act> W<T>` 的 `+`，`W<bool> + W<bool>` | **接受** | `illtyped`（未定义的方法 `boolean.act`） | `h1m`：`E0515` |
| `b2` | 同上，一元 `-a` | **接受** | `illtyped` | — |
| `b3` | 同上，`a[0]` | **接受** | `illtyped` | — |
| `b4` | 同上，`a += b` | **接受** | `illtyped` | — |
| `a1` | 只有 `impl W<i64>` 的 `-`，`val c: W<bool> = -a`（`a: W<bool>`） | **接受** | `illtyped`（不支持的一元运算 `-rec`） | — |
| `a2` | 同上换成二元 `+` | `E0339` | — | 二元站点按实例判，一元站点按裸名判 |
| `k1`（D176/D177 探针） | 用户 `+` 的形参 `[]i64`，`a + s` | `E0339`（误拒） | — | — |
| `c1` / `c1m` / `c3` | `impl W<i64>` 与 `impl W<i32>` 各有 `+` / `[]`，接收者 `W<i32>` | 接受，`pass = 2` | 选对 impl | 方法调用同样 `pass = 2` |

`b2`、`b3`、`b4`、`a1` 在 `8e5027b3`（D176 修复前）上结果相同，都是起点就有的问题。`c1`～`c3` 说明运行期按值选 impl 目前没有选错（见 §3.5）。

## 2. 根因与目标结构

**根因：**“用户算符调用”没有唯一定义处。方法调用的完整判定写在 `sigOf` 的成员分支里，算符站点只复用了其中的选提供者和代入两步（`D176` 抽出 `implInstOf`），约束校验、存在性、内建拦截顺序仍在各站点各写一份；另有一张按裸名索引的 `idx.operators` 和按实例选择的 `selectOpProvider` 平行。

**目标：** 算符调用就是对 `@operator` 成员的调用。检查器里只保留**一个**成员调用签名入口，方法调用与算符调用共用；算符站点只负责两件事：把语法形状映射成“接收者 + 算符名 + 实参表达式”，以及在没有用户算符时走内建算符规则。

## 3. 设计

### 3.1 抽出成员调用签名 `memberCallSig`（方法调用行为不变）

把 `sigOf` 成员分支 `:3553`～`:3609` 中“选中提供者之后”的部分原样抽成一个函数：

```ts
// 选中提供者之后的成员调用签名：impl 约束（E0515）→ impl 形参代入 → Self 代入 → 方法级类型形参实例化 → 注解
memberCallSig(
  sel: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> },
  recv: { ty: TypeExpr; label: string },
  call: { node: Expr | null; typeArgs: readonly TypeExpr[] | undefined; argTys: readonly (TypeExpr | null)[]; expected: TypeExpr | null },
  span: SourceSpan,
): { fn: FnDecl; params: readonly (TypeExpr | null)[]; ret: TypeExpr | null }
```

- 方法调用 `sigOf` 改为 `selectMemberProvider` → `memberCallSig`，**行为不变**（第 1 段提交的 `impact_scan` 须零差异）。
- 类型形参接收者的 trait 约束路径（方法 `findTraitBoundMethod`、算符 `findTraitBoundOperator`）同样抽成一个 `boundMemberSig`，只代入 `Self`，与现状一致。
- `call.node === null` 时不写 `noteCall` 注解（算符站点在 R2 选 A 时不写注解，见 §3.5）。

### 3.2 唯一的算符入口 `opCallOf`

```ts
// 用户算符调用的唯一入口：null = 该接收者实例没有用户算符（交内建规则）
opCallOf(recv0: TypeExpr | null, op: string, arity: 1 | 2 | 3, span: SourceSpan):
  { fn: FnDecl; params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null
```

1. 接收者规范化只在这里做一次：剥 `heap`（现各站点各写 `ot0.ctor === "heap" ? ot0.inner : ot0`）、展开别名；`!=` 映射到 `==`。
2. `selectOpProvider` 命中 → `memberCallSig`（约束校验随之生效，关闭 `D180`）。
3. 未命中且接收者是类型形参 → `findTraitBoundOperator` → `boundMemberSig`。
4. 都未命中 → `null`。
5. `userOpFor`、`UserOp`、`userBinaryOp` 删除。

### 3.3 站点改写规则

| 站点 | 改写后 |
| :--- | :--- |
| 二元 `synth` / 一元 `synth` / 下标 `synth` / `lvalueType` | 类型 = `opCallOf(...).ret`；`null` 时只对**内建**接收者走内建规则；用户名义类型（`struct` / `enum`）接收者返回 `null`，不再原样返回操作数类型（关闭 `D181` 的 `:5059` 一半） |
| 二元 `checkRulesAt` | **先** `opCallOf`；命中 → 左操作数 `checkRules`、右操作数按实参判定（§3.4），返回。未命中才进入切片拼接拦截、`checkBinaryCompat`、`TEMP(D169 / D172)`、比较的 `satisfiesTrait`（关闭 `D179`） |
| 一元 `checkRulesAt` | 存在性 = `opCallOf(...) !== null`，删 `idx.operators.has`（关闭 `D181` 的 `:7638` 一半） |
| 下标读 `checkRulesAt`、`[]=`、`op=` | 签名取 `opCallOf`；下标、值、右值按实参判定（§3.4）；`op=` 的 `own self` → `E0211`、返回须为 `Self` 两条判定保留，返回类型取 `opCallOf(...).ret` |
| `checkBinaryCompat` `:7395` / `:7396` | 删除。用户算符已在调用前分流，这两行的提前返回失去作用 |
| `candidateSupportsUnaryOp` / `BinaryOp` `:5953` / `:5961` | 改为 `opCallOf(候选类型, …) !== null`。候选类型的 `TypeName` 按同函数 `:5968` 已有的构造方式生成 |
| 一元 `!` `:5032` | 删除特殊分支。`!` 不在白名单，声明处已报 `E0112` |

### 3.4 实参判定只有一处

从 `CallExpr` 分支 `:8023`～`:8035` 抽出 `checkArgs(params, args, env, label)`（含 `nullArgTypeParamHint` 与 `check`），`CallExpr` 与 4 个算符实参站点（二元右操作数、`[]` 下标、`[]=` 下标与值、`op=` 右值）共用。现在这 4 处各自直接调 `check`，判定本身相同，但标签文案和提示各写一份。

### 3.5 下游：本卡不改，待裁定 R2

检查器以外还有三处各自选算符提供者：

- `borrow_cfg/types.ts:746` 的 `selectOperator`，按 `CoreType` 匹配，所有权检查 `ownership_checker.ts:1138`、`:1168`、`:1201`、`:3486`、`:3498` 使用；
- 后端 `gen.ts:1252` 的 `rt.defineOperator` 下发 impl 画像；
- `jrt.ts:2615` 起 `binop` / `unop` / 下标，运行期按接收者值 `selectDef` 选 impl。

方法调用由检查器写 `noteCall`（`implId`），后端按注解定位发射体（`:3596` 注释：“杜绝「检查器证 impl A、生成器发 impl B」的 wrong-code 通道”）；算符调用没有这条注解。`c1`～`c3` 实测运行期目前选对了，没有观察到 wrong-code。

- **A（建议）：** 本卡只收口检查器内部。下游三处保持不变，另登记一条台账，跟踪“算符调用没有 `implId` 注解”。这样改动面只在 `decl_check.ts`，不改 AST、后端、`jrt`。
- **B：** 同批给算符节点写注解，后端改为按 `implId` 直接发射，所有权检查读注解。这要改 AST：`[]=` 与 `op=` 是 `AssignStmt`，没有 `inst` 字段，要新增字段并处理浅拷贝触点。还要改 `gen.ts` 和 `jrt.ts`，范围大约翻倍。

## 4. 流水线逐阶段核对（SOP §4.2 第 2 项，对照 [架构图纸](../rules/compiler_architecture_guide.md) §1）

| 阶段 | 涉及算符的消费方 | 本卡是否改动 | 平行表 / 裸名表 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | 解析 `@operator` 属性；白名单与签名形态在检查器 `validateOperatorMethod`（`decl_check.ts:9073`）判 `E0112` / `E0317` | 否 | 无 |
| 2. Core 去糖与名字解析 | `core/lower.ts` 不改写算符；`resolver.ts` 不涉及算符 | 否 | 无 |
| 3a. `decl_check` | §1.2 全部站点 | **是** | `idx.operators`（裸名）与 `idx.opCands`（按实例）平行 → **删 `idx.operators`**，只留 `opCands` |
| 3b. `borrow_cfg` / 所有权检查 | `build.ts:1109` 建 `operators` 表，`types.ts:746` `selectOperator` | 否（R2-A） | 跨阶段的另一份选择，按 `CoreType`；方法调用同样有 `borrow_cfg` 自己的 `selectMethod`，属于现有架构，不是算符特有 |
| 3c. `bounds_prover` | 不涉及算符（`grep` 为 0） | 否 | 无 |
| 3d. `effect_inferencer` | `:182` `extractOperatorSymbol`，`:325` / `:343` 按 `拥有者.算符` 并入调用图（同名多 impl 取并集，过近似，偏保守） | 否 | 裸名，但只影响效果推导的精度，不影响类型健全 |
| 4. 后端 / `jrt` | `gen.ts:1245`～`:1252`、`:2976` `binary`；`jrt.ts:636` `defineOperator`、`:2615` 起运行期选择 | 否（R2-A） | 运行期按值选择，见 §3.5 |

结论：改完后检查器内只剩**一个**算符选择入口（`opCallOf` → `selectOpProvider`）和**一个**成员调用签名定义（`memberCallSig`）；不新增任何表，删除 `idx.operators`。预期补丁指标 `T`、`W`、`F` 不增；`S`（按形状分派的行）因删掉站点内重复的“剥 heap + 选提供者”而净减。

## 5. 影响面（SOP §4.2 第 3 项）

**AST：** R2 选 A 时，本卡**不给任何 AST 节点加字段**，不改节点构造。同类节点的全仓构造触点如下（`grep 'kind: "BinaryExpr"\|kind: "UnaryExpr"\|kind: "IndexExpr"'`），列出来备查：`frontend/rd_parser.ts:777`、`syntax/errors_propagation/index.ts:49`、`:62`、`:65`、`syntax/feature.ts:143`、`syntax/expr_core/index.ts:76`、`:228`。R2 选 B 时这些触点要逐一处理，还要加上 `AssignStmt` 的构造触点和 `core/ast.ts` 的 `NON_CHILD_KEYS`。

**预期判定变化（`impact_scan` 须只出现这些）：**

| 变化 | 写法 | 新结论 |
| :--- | :--- | :--- |
| 新增拒绝 | `D180`：约束不满足的 impl 上的二元 / 一元 / `[]` / `[]=` / `op=` | `E0515`（与方法调用同文案） |
| 新增拒绝 | `D181`：一元算符用在无匹配 impl 的实例上 | `E0339` |
| 新增接受 | `D179`：用户 `+` 的形参是 `[]T`，右操作数是切片 | 接受；`[]T + []T`（左操作数是切片）仍报 `E0339` |
| 不变 | 其余全部，含 `library/`、`benchmarks/`、既有语料、历次验收探针 | — |

## 6. 必做失败关闭防线清单（SOP §4.2 第 4 项）

G4 时日志逐号填 `文件:行号`。

1. **`opCallOf` 未命中、接收者是用户名义类型**（`struct` / `enum`，含泛型实例）：二元、一元、`[]`、`[]=`、`op=` 五类站点一律报 `E0339`。`synth` 返回 `null`，不得回退成操作数类型。
2. **`opCallOf` 未命中、接收者不是 `TypeName`**（数组、元组、可空、`handle`、`borrow`、切片……）：交内建规则。内建规则不支持时，由现有 `TEMP(D169 / D172)` / `builtinLacksBinaryOp` 报 `E0339`，不得静默接受。
3. **提供者命中但 impl 约束不满足：** 在 `memberCallSig` 内报 `E0515`。签名照常用于定型（与方法调用一致），不得因报错返回 `null` 而让站点改走内建分支叠报。
4. **提供者命中但签名形参个数 ≠ 站点元数：** 声明处已报 `E0112` 的跳过；声明处没报的抛内部断言（签名形态由 `validateOperatorMethod` 保证，走到这里就是不变式被破坏）。
5. **类型形参接收者：** trait 约束里有该算符 → `boundMemberSig`。约束里没有、候选类型集也不全支持 → `E0339`（保留 `:7633` 现有判定）。约束含未解析 trait（`hasUnresolvedTraitBound`）时维持现状不报，这是有文档的例外，不扩大。
6. **`op=`：** 接收者 `own self` → `E0211`；返回不是非可失败的 `Self` → 现有码，判定改用 `opCallOf(...).ret`。
7. **删表核查：** `grep -n "idx.operators" compiler/src` 须为 0；`grep -n "userOpFor\|userBinaryOp\|selectOpProvider(" compiler/src/verify/decl_check.ts`，`selectOpProvider` 只允许出现在 `opCallOf` 与 `explicitEqFor` / `satisfiesTrait` 的 `Eq` 判定（`:1324`、`:2374`，那是“类型是否满足 `Eq`”的谓词，不是调用）。多出任何一处，评审按补丁退回。
8. **内建拦截顺序：** 二元 `checkRulesAt` 中，切片拼接拦截、`checkBinaryCompat`、`TEMP(D169 / D172)` 只在 `opCallOf(...) === null` 之后执行。

## 7. 用例与门禁

**先红（G2）：**
- `D180` 反例 5 条（二元、一元、`[]`、`[]=`、`op=`，各一条约束不满足，期望 `E0515`）；正例 1 条（约束满足，断言具体值）。
- `D181` 反例 2 条（`-`、`~` 用在无匹配 impl 的实例上、绑定类型与操作数相同，期望 `E0339`）。
- `D179` 正例 1 条（形参 `[]i64`，断言具体值）；守卫 1 条（`[]T + []T` 仍 `E0339`）。

**成对同构矩阵（SOP §5 G2 第 ① 类，待裁定 R3）：** 新增工具 `tools/op_method_parity.ts`，按“站点（二元 / 一元 / `[]` / `[]=` / `op=`）× 形态”生成每一格的两个版本：算符写法，以及同签名的方法调用写法（`a.add2(b)`）。形态包括：错实例、约束不满足、实参类型不符、`null` 进可空形参、别名接收者、部分具体 impl、形参名交叉、嵌套泛型、调用方类型形参。断言两版的接受 / 拒绝结论与报码一致。这条矩阵直接针对本类复发：今后算符路径再漏掉方法调用的任何一项检查，矩阵会变红。

**撤回变异（G4，至少 4 刀）：**
1. `memberCallSig` 去掉 `implBoundFailures`：方法调用与五类算符的 `E0515` 用例同时变红；
2. 一元存在性改回裸名查表：`D181` 用例变红；
3. 切片拼接拦截移回 `opCallOf` 之前：`D179` 正例变红；
4. `memberCallSig` 不代入 impl 形参：`D176` 语料 `E0345-N250`～`N266` 变红。

## 8. 提交与派单

编码一张单，交 `claude-code`，分两段提交：

1. **抽取，行为不变：** `memberCallSig`、`boundMemberSig`、`checkArgs` 抽出，方法调用与 `CallExpr` 改用它们。`regress` 38 / 38，`impact_scan` 对基准**零差异**。
2. **算符统一：** `opCallOf`，按 §3.3 改写 9 个站点，删 `idx.operators` 与 `userOpFor`，加 §7 的语料（和 R3 选 A 时的矩阵）。`impact_scan` 只出现 §5 表中的变化。

关闭：`D180`、`D181`、`D179`。修法性质预期为**根本**：唯一定义处是 `memberCallSig`（成员调用签名）和 `opCallOf`（算符 → 成员）。

## 9. 待裁定

| 编号 | 问题 | 选项 | 建议 | 裁定 |
| :--- | :--- | :--- | :--- | :--- |
| `R1` | 评审线 | A：`claude-code` 评审（持有代码上下文）；B：另一个独立 Agent | A | **A**（用户 2026-11-18） |
| `R2` | 下游范围 | A：只收口检查器，下游三处另登记台账；B：同批给算符节点写 `implId` 注解，后端与所有权检查改读注解 | A（没有观察到 wrong-code；B 要改 AST、后端和 `jrt`，范围大约翻倍） | **A**（用户 2026-11-18） |
| `R3` | 成对同构矩阵 | A：做成 `tools/op_method_parity.ts` 并加入 `regress`；B：只做一次性探针 | A（本类已连续复发三轮，需要常驻门禁） | **A**（用户 2026-11-18） |
| `R4` | 排期 | A：排在 `D174` 之前；B：排在 `D174` 之后 | A（`D174` 是 `dyn` 值兼容，与本卡不重叠；本卡关闭两条 Major 健全性漏洞） | **A**（用户 2026-11-18） |
