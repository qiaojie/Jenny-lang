# 结构设计卡：用户算符调用按成员调用统一判定（台账 `D180` / `D181` / `D179`，收口 `D175` / `D176` 一类）

- **任务 ID：** `T-20261118-user-op-call-design`（本卡）；编码任务等评审通过、用户确认后另派
- **起草 / 评审：** `claude-acceptance` 起草 v1（用户 2026-11-18 指示“写结构方案”）。按 [实施 SOP](../rules/implementation_sop.md) §4.2，评审须由起草线以外的独立线对照 `HEAD` 进行，建议 `claude-code`（编码线，持有 `D175` / `D176` 的代码上下文），由用户指定
- **分支与基准提交：** 分支 `D180`，基准 `develop` = `fabeacde`（已合入 `D176`；`compiler/` 与 `f2cf9e0a` 相同，`git diff --stat f2cf9e0a fabeacde -- compiler` 为空）。本卡所有 `文件:行号` 与实测输出都取自 `fabeacde`
- **合规依据：** [实施 SOP](../rules/implementation_sop.md) §4 第 4 条（停止规则）、§4.1 第 7 条（真结构方案判据）、§4.2 第 3 条；`AGENTS.md` §3 铁律 5
- **关联：** [D176 / D177 验收报告](../tests/2026-11-18_d176_d177_acceptance.md) §5；台账 [`D175`、`D176`、`D179`、`D180`、`D181`](../tests/2026-11-06_r15_deferred_issues.md)；本卡探针 [`2026-11-18_user_op_call_design_probes/`](../tests/2026-11-18_user_op_call_design_probes/)，以及 [D176 / D177 验收探针](../tests/2026-11-18_d176_d177_acceptance_probes/)（`h1`、`h1m`、`k1`）
- **状态：** 草案 v1；第 1 轮评审（`claude-code`，附录 A）结论需修订。用户 2026-11-18 定 v2 交 `claude-code` 修订（[`T-20261118-user-op-call-design-v2`](../handoff/T-20261118-user-op-call-design-v2.md)），第 2 轮评审交 `claude-acceptance`；评审通过并经用户确认后再派编码
- **用户裁定：** §9 的 `R1`～`R4`、附录 A.10 的 `R5`～`R8`，用户 2026-11-18 均按建议取 A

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


---

## 附录 A：第 1 轮评审（`claude-code`，2026-11-18）

- **评审基准：** 分支 `D180`，`HEAD` = `85757488`。`git diff --stat fabeacde HEAD -- compiler` 为空，本卡引用的 `compiler/` 行号与 `HEAD` 相同。
- **交接单：** [`T-20261118-user-op-call-design-review`](../handoff/T-20261118-user-op-call-design-review.md)；任务日志 [`T-20261118-user-op-call-design-review`](../log/tasks/T-20261118-user-op-call-design-review.md)。
- **评审探针：** [`2026-11-18_user_op_call_design_review_probes/`](../tests/2026-11-18_user_op_call_design_review_probes/)，原样输出见同目录 `results_runs.txt`。命令都是 `node docs/tests/2026-11-17_s2_2_exit_fixes_acceptance_probes/vrun.ts <compiler> <file> main --unchecked`。变异实验在 `git archive HEAD compiler` 导出的副本上做，没有改工作区。

### A.0 结论：**需修订**

方向成立，可以保留：用 `memberCallSig` 作成员调用签名的唯一定义处，用 `opCallOf` 作算符到成员的唯一入口，删除 `idx.operators`。现状断言基本属实：§1.2 的 `decl_check.ts` 行号逐个打开核对，全部对得上；§1.3 的 11 个探针在 `HEAD` 上重跑，结论与本卡一致。

不能按 v1 直接编码，原因有 7 项 `M`。其中 3 项是 v1 的改写规则本身有缺口：

- 按 v1 的构造方式改 `candidateSupports*`，会误拒原本正确的程序（`M5`，变异副本实测）；
- 一元算符的失败关闭依赖一个按别名前名字判断的门控，别名接收者照样漏过（`M2`）；
- `op=` 的“返回 `Self`”判定按裸头名比较，v1 原样保留了它（`M4`）。

另有 2 项是评审新发现的同类健全性漏洞（`M3`、`M4`，已登记 `D184`、`D185`），还有 2 项要先请用户裁定（`R5`、`R6`）。修订后建议只针对修订处再评一轮。

### A.1 第 1 问：现状断言属实吗

**§1.2 行号（`decl_check.ts`）：** 全部核对，均属实。下面只列需要补充的地方：

| 卡中位置 | 实际 | 说明 |
| :--- | :--- | :--- |
| 成员分支 `:3553`～`:3609` | `:3553`～`:3612` | `:3603`～`:3611` 是“没选中提供者”的 `E0339` 分支，不属于“选中之后”，不进 `memberCallSig` |
| 一元 `synth` `:5047`～`:5059` | 分支从 `:5044` 起 | 无实质影响 |
| `:3335`、`:3556`、`:3560`/`:1266`、`:3563`～`:3567`、`:3568`～`:3574`、`:3577`～`:3595`、`:3597`、`:8023`～`:8035`、`:7038`、`:7029`、`:1240`、`:5079`、`:7708`～`:7738`、`:7713`、`:7623`～`:7644`、`:7638`、`:5032`、`:5204`、`:8324`、`:4354`、`:8736`、`:8772`、`:717`、`:5953`、`:5961`、`:7395`、`:7396`、`:1324`、`:2374`、`:5968`、`:7633`、`:9073` | 一致 | — |

**§3.5 / §4 的下游行号：** `borrow_cfg/types.ts:746`、`build.ts:1109`（块为 `:1108`～`:1114`）、`gen.ts:1245`～`:1252`、`:2976`、`effect_inferencer.ts:182`、`:325`、`:343` 都属实。另外两处需要更正（`m8`）：

- `ownership_checker.ts` 在 `compiler/src/verify/` 下，不在 `borrow_cfg/` 下，行号 `:1138`、`:1168`、`:1201`、`:3486`、`:3498` 属实；
- `jrt.ts` 的实际路径是 `compiler/runtime/jrt.ts`，`:636` 是 `defineOperator`，`binop` 从 `:2615` 起，属实。

**§1.3 重跑（`HEAD` = `85757488`，原样输出）：** 11 个探针的结论与本卡表格**全部一致**，没有不一致项。

```text
== h1_bound_unsat.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:5:60

== h1m_bound_unsat_method.jn
CHECK rejected E0515_TRAIT_BOUND_UNSATISFIED 
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:5:46

== b2_unary_bound_unsat.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:4:69

== b3_index_bound_unsat.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:4:78

== b4_compound_bound_unsat.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:4:85

== a1_unary_wrong_inst.jn
CHECK accepted  
main illtyped = ? jrt：不支持的一元运算 -rec @t.jn:5:20

== a2_binary_wrong_inst_ctrl.jn
CHECK rejected E0339_UNKNOWN_MEMBER_OR_METHOD 
main illtyped = ? jrt：不支持的运算 rec + rec @t.jn:5:20

== k1_d179_slice_param.jn
CHECK rejected E0339_UNKNOWN_MEMBER_OR_METHOD 
main pass = 0

== c1_two_impls_op.jn
CHECK accepted  
main pass = 2

== c1m_two_impls_method.jn
CHECK accepted  
main pass = 2

== c3_two_impls_index.jn
CHECK accepted  
main pass = 2
```

**§1.1 引文逐字核对：**

- **第 2、3、4 条：** next/08 第 141 行、第 115 行，core/01 §1.4 第 1 条（第 74 行），摘录与原文逐字一致。
- **第 1 条：** “一个 `impl` 只对**匹配**其目标模式的实例生效：”在第 194 行，属实。但“5. **impl 约束**：匹配后再校验”在**第 200 行**；第 199 行是第 4 条“非线性目标”（`m1`）。
- **第 5 条：** 这一条是转述，不是原样摘录，与卡头“整行或整句原样摘录”的说法不符。内容实质一致（`m2`）。另外建议补引 IT-2 两条：
  - 第 2 条“脱壳：先按 core/02 §2.5 脱壳再匹配”；
  - 第 6 条“无匹配 impl 时：方法或算符调用报 `E0339`（文案指出已有 `impl` 目标与接收者实例）”。这一条是 `D181` 报码最直接的依据，也决定了算符路径的 `E0339` 文案应与方法路径 `:3609` 对齐（`m12`）。

### A.2 第 2 问：站点清单全吗——不全（`M1`）

自己 grep 了 `operator`、`opCands`、`idx.operators`、`explicitEq`、`idx.impls`、`findTraitBoundOperator`、`selectOpProvider`、`validateOperatorMethod`。凡是回答“接收者有没有某个用户算符”或“算符签名是什么”的代码，以下几处不在 §1.2 表里：

| 位置 | 回答的问题 | 卡里的情况 | 建议 |
| :--- | :--- | :--- | :--- |
| `:886`～`:890` `opCands` 登记 | 哪些成员是算符提供者 | 未列 | **登记规则与 `memberCands` 不同：** trait 默认体只进 `memberCands`（`:898`～`:900`），不进 `opCands`。所以 `selectOpProvider` 两遍循环里的 `viaDefault` 过滤（`:1251`）实际是死代码。`r01` 实测：算符写法报 `E0345`、`E0339`，同签名的方法写法 `r01m` 接受；`--unchecked` 下 `jrt` 是 `pass = 7`。所有权检查侧会织入默认体（`build.ts:1324` → `:1112`），两边不一致。**并入 `opCallOf` 的登记口径**，先请用户裁定 `R6` |
| `:3043` `findTraitBoundOperator` 及其直接调用点 `:7045`、`:7633` | 类型形参接收者的约束里有没有该算符 | 只在表头顺带提到 | `:7045` 随 `userOpFor` 删除；`:7633`（一元 `checkRulesAt` 类型形参分支）在防线 5 中保留，等于在 `opCallOf` 外又留了一个入口。**建议改为 `opCallOf(...) !== null`**（`m10`） |
| `:1323` `explicitEqFor`、`:2374` `satisfiesTrait` 的 `Eq` 分支 | 类型是否满足 `Eq` | 只在防线 7 中提到 | 同意**不并入**：这是谓词，不是调用。但要列进表，并写明理由 |
| `:713`～`:723` 同一块内的 `idx.explicitEq.add(owner)`（`:721`）与 `idx.impls["Eq"]`（`:719`～`:720`） | 类型头有没有显式 `==` | 未列 | `explicitEq` 按**类型头**登记，是 IT-8 明文规定的语义（“任一实例……全部实例都不再自动合成”），不是平行表。读处在 `:2384`、`:2394`、`:2413`、`:2424`。**删 `idx.operators` 时这几行要保留**，v2 要写明。`idx.impls["Eq"]` 在 `decl_check.ts` 里没有读处（grep 只有写入 `:719`、`:720`、`:729`、`:730`），v2 要说明是保留还是清理 |
| `:9073` `validateOperatorMethod` | 签名形态 | 只在 §4 中提到 | 防线 4 依赖它保证签名形态，但实测有三个缺口：**① 不检查方法级类型形参**（`r03`，见 `M3`）；**② 不检查 `! E` 返回**（`r09` 接受，但 next/01 §1.2 第 3 条要求“无 `! E`”，见 `R7`）；**③ 判 `E0112` 以后，提供者仍登记在 `opCands`**（`:889` 不看 `validSig`） |
| `:7397` `checkBinaryCompat` 的类型形参提前返回；`:7741`～`:7751`、`:8797`～`:8808` 的类型形参候选集判定 | 类型形参接收者有没有该算符 | 只列了 `candidateSupports*` 本身 | 与 `:7633` 合起来，就是类型形参接收者的存在性判定分散在三处。建议收成一个谓词（`m10`） |
| `:8783` `op=` 的“返回 `Self`”判定 | 返回类型是不是接收者实例 | 列在 `op=` 行，但卡写的是“保留” | **按裸头名比较，有健全性漏洞**，见 `M4` |

### A.3 第 3 问：`memberCallSig` 的签名装得下吗

| 闭包变量 | 在方法分支里的用途 | `memberCallSig` 怎么拿 |
| :--- | :--- | :--- |
| `bt` | `Self` 代入（`:3573`）；`noteCall` 的 `recvTy`。已剥 `heap` / `borrow` 并展开别名（`:3430`、`:3433`） | 卡里的 `recv.ty`；要求调用方传**已规范化**的接收者 |
| `bt0` | 只用作 `noteCall` 的 `recvTy` 回退（`bt ?? bt0`） | 加一个可选的 `noteRecv`；`node === null` 时不需要 |
| `recvKey` | `E0515` 文案（`:3565`、`:3566`）与 `instantiateSig` 标签（`:3579`） | `recv.label`。建议由 `memberCallSig` / `opCallOf` 从规范化后的接收者生成，不由站点传（`m5`，见 A.4 第 3 点） |
| `expected` | `instantiateSig`；`noteCall` 的优先级（`notePrio` `:1637`） | `call.expected`，装得下 |
| `instUndet` | 模块级 `let`（`:3170`），由 `instantiateSig` 在 `effect` 里写（`:3309`），在 `:3587` 读 | `memberCallSig` 定义在同一个闭包里就能读，不用传参。抽取后读和写仍在同一个函数的相邻位置，侧信道指标 `K` 不增 |
| `e` | `span`、`typeArgs`；实参类型 `synth(a.value, env) ?? inferLiteralTargetType(a.value)`（`:3581`），**只在 `m.typeParams.length > 0` 时才求** | 卡里的 `call.argTys` 是预先算好的数组。如果 `sigOf` 为此对所有方法调用都预先 `synth` 实参，`synth` 的次数和诊断入列的先后都会变，第 1 段“`impact_scan` 零差异”有风险。建议改成惰性的 `argTys: () => …`，或者传 `args` 加 `env`（`m3`） |
| `fullRet`（`:3590`、`:3600`） | 统一包装 `T ! E`；`ret === null` 时给 `void` | 抽取后算符站点不再手写 `TypeResult` 包装（`:5036` 等四处），这一点是好的。但 `[]=` 没有返回，`fullRet` 给 `void`，现在的 `inst(null)` 给 `null`，要写明 `[]=` 站点不读 `ret`（`m4`） |

**`noteCall`：** 算符站点传 `node: null` 就不写注解，方法调用的注解路径不受影响。算符节点现在本来也没有 `callInst`，所以优先级合并（`mergeArgs` `:1695`）和 `recvDicts` 冲突检查（`:1697`）都不会变。结论：不改变。

**`instantiateSig` 对算符恒为空吗——不是：**

- `validateOperatorMethod`（`:9073`～`:9145`）不检查 `m.typeParams`。
- `r03`：`@operator("+") pub fn add<U>(self, o: U) -> i64`，`a + true` 检查**接受**，`jrt` 报 `illtyped`（“调用实参 2 个，形参 3 个”）。后端给方法级类型形参多留了一个字典形参，但算符调用点没有注解来传这个字典。
- 这是现存的健全性漏洞，已登记 **`D184`**，见 `M3`。
- v1 的 `opCallOf` 不写注解，即使做了实例化，后端照样缺字典，所以挡不住它。

建议声明处报 `E0112`（`R5` 取 A）。`opCallOf` 在提供者 `typeParams.length > 0` 时：声明处已报 `E0112` 的跳过；没报的抛内部断言。如果 `R5` 取 B，就要写注解，落进 `R2` 的 B 范围。

### A.4 第 4 问：§3.3 的改写有没有新的失败关闭缺口

1. **一元 `synth` 返回 `null` 与覆盖断言：**
   - 覆盖断言（`ty_coverage.ts:55`～`:59`）只在 `decl_check` **零错误**时检查，而表达式的 `ty` 只由 `check` / `checkRules` 提交。
   - 一元 `checkRulesAt` 末尾 `:7653`～`:7657` 有一段 `effect`：在 `e.ty` 未写时，把**操作数类型**写进去。所以 `synth` 返回 `null` 也不会触发覆盖断言。失败关闭**完全依赖**同一分支 `:7643` 报 `E0339`。
   - “报错和返回 `null` 谁先谁后”不是问题：只 `synth`、不经 `checkRules` 的表达式本来就没有 `ty`，与本卡无关。**真正的问题是两处判定条件是否一致。**
   - `:7643` 的门控是 `idx.structs.has(tname) || idx.enums.has(tname) || BUILTIN_HOSTS.has(tname)`，其中 `tname` 来自 `valueOperand`，**没有展开别名**。
   - `r05`（`type WB = W<bool>`，只有 `impl W<i64>` 的 `-`）在 `HEAD` 上**接受**，`jrt` 报 `illtyped`。这是 `D181` 的别名变体，已补进台账。v1 只把存在性改成 `opCallOf`、门控不动，这个漏洞仍在。
   - 二元的同形写法 `r05b` 在 `HEAD` 上已报 `E0339`。
   - → `M2`。

2. **`candidateSupports*` 只用候选名构造 `TypeName`：**
   - **同名异源没问题。** 候选是唯一名字符串（`computeCandidateSet` `:2518` 用 `typeHeadName`，`:1414` 对 `TypeName` 返回 `nomName`）。没有 `declKey` 的 `TypeName` 经 `nomName` 取 `path` 末段，就是这个唯一名，`recvBucketOf`（`:1203`）和 `matchPat`（`:1091`，`normHead(nomName(x))` 与模式名比较）都能区分同名异源。
   - **但 `typeHeadName` 丢掉了类型实参。** `T: W<i64> | i64` 的候选只剩 `"W"`。按 `:5968` 构造出的 `W` 没有实参，和目标 `W<T>` 匹配时实参个数不等（`:1093`），所以永远不命中。
   - **变异副本 `mutB` 实测：** `r08` / `r08d` 在 `HEAD` 上接受（`r08d` 的 `jrt` 是 `pass = 4`），改成卡里的写法后变成 `E0339`，**误拒**。
   - 反方向：`r08c`（`T: W<bool> | i64`，只有 `impl W<i64>` 的 `+`）在 `HEAD` 上**接受**，`jrt` 报 `illtyped`。这是 `idx.operators` 裸名表造成的现存漏洞，已补进 `D181`。
   - **正确的构造方式：** 候选集要保留每个候选的 `TypeExpr`（`:2517` 的 `resolved`，以及 `idx.typeSets` 成员的原类型），`candidateSupports*` 用这个 `TypeExpr` 调 `opCallOf`，不能按名字重建。`:2542` 的 trait 过滤用的是同样的构造，有同样的问题，但不在本卡范围。
   - → `M5`。

3. **`E0515` 去重：**
   - `synth` 与 `checkRulesAt` 都以同一个 `e.span` 报。只要文案由 `opCallOf` / `memberCallSig` 按规范化后的接收者生成，就逐字相同，`diag` 的同码、同文、同位去重（`:1615`～`:1617`）能生效。
   - 如果文案里的接收者名由站点传入（站点手里的 `tname` 有展开别名和没展开别名两种），就会出现同位不同文的叠报（`m5`）。
   - `lvalueType`（`seg.span`）、`[]=`、`op=`（`s.span`）分属不同的语句位置，不会和表达式站点叠报。`lvalueType` 在 `:8722` 和 `:8767` 对同一路径段各调一次，两次的 `span` 和文案都相同，靠去重即可。

4. **`op=` / `[]=` 传 `node: null`：**
   - 下游没有依赖。gen 读 `e.inst?.call` 的地方都在调用和静态路径节点上（`gen.ts:3336`、`:3394`、`:3442`、`:3549`、`:3608`、`:3062`），`AssignStmt` 上没有。
   - `BinaryExpr` 上唯一的注解是 `inst.binop`。它只在内建路径写（`decl_check.ts:7828`、`:7855`、`:7883`），由 `gen.ts:3031` 读：只要有 `binop`，就按内建宽度发射 `rt.binopForType`。
   - 现在用户算符命中时，会在这三处之前返回。v2 要在防线 8 里明写一条：**用户算符命中的 `BinaryExpr` 不得带 `binop` 注解**，并加一刀变异来守（`m11`）。

### A.5 第 5 问：§4 的流水线核对全吗

- **新增拒绝对下游的影响：** checked 模式下，被检查器拒绝的程序不进后端。`D180`、`D181`（以及 `M2`～`M5`）只会新增拒绝，不会让任何程序新进入下游。除 `effect_inferencer` 的裸名并集（过近似、偏保守）外，没有别的消费方会受影响。
- **约束不满足时，两个选择入口会不会选到不同的 impl：** 不会。`selectOperator`（`types.ts:746`）和 `selectOpProvider` 都**只按目标模式**选，都不看约束。IT-4(c) 保证同一 `(算符, 元数)` 在可合一的目标上至多一个提供者：`r02` 实测重叠的算符 impl 报 `E0317`，方法版 `r02m` 同样报。所以任何实例至多匹配到一个提供者，两边选中的是同一个 impl，模态也一致。约束不满足时，检查器报 `E0515`，程序被拒。
- **两边仍有三处口径差异，建议写进 `R2` 取 A 后要登记的那条台账：**
  - (a) `autoDeref`（`types.ts:30`～`:36`）会剥可空和 `borrow` guard，检查器的算符站点只剥 `heap`。`r07`：`g + b`（`g: borrow V2`）报 `E0345`、`E0339`，方法版 `r07m` 接受。这是 P-28 已裁定的方向（提案 §1.1：算符不经调用点隐式脱壳，改写 `*g + b`），被拒的程序不进下游，所以不构成不一致；
  - (b) 所有权检查侧织入 trait 默认体算符，检查器不登记（`r01`，见 `R6`）；
  - (c) `effect_inferencer` 按 `拥有者.算符` 取并集。

### A.6 第 6 问：是真结构方案吗

- **满足的部分：**
  - 改完后，用户算符的**选择**入口只剩 `opCallOf` 一个；
  - 成员调用签名只剩 `memberCallSig` 一个；
  - 删掉 `idx.operators` 后，“裸名有无”与“按实例有无”两张平行表只剩一张。
  - 这三点满足 SOP §4.1 第 7 条。
- **残留：**
  1. **`selectOpProvider`（`:1240`）与 `selectMemberProvider`（`:1214`）是两份几乎相同的“分桶 + `matchPat` + 非默认优先”**，背后两张候选表的登记规则也不同（`opCands` 不收默认体）。这正是 `r01` 分歧的根。建议两张表在同一个循环里按同一规则登记，选择逻辑合成一个 `pickProvider(cands, recvTy)`（`m9`；与 `R6` 一起定）。
  2. **类型形参接收者的存在性**仍分散在 `:7633`、`:7741`～`:7751`、`:8797`～`:8808` 三处，各自组合 `candidateSupports*`、`findTraitBoundOperator`、`hasUnresolvedTraitBound`（`m10`）。
  3. **`op=` 的返回实例判定**仍是站点里的裸头名比较（`M4`）。
- **防线逐条评估：**

| 防线 | 评估 |
| :--- | :--- |
| 1 | **不够。**“用户名义类型”要按展开别名后的类型判，`synth` 返回 `null` 与 `checkRulesAt` 报 `E0339` 要共用一个谓词；`:7655` 的回填，命中时改用 `opCallOf(...).ret`，未命中时不回填（`M2`） |
| 2 | **成立。** `r13` / `r14`：`impl []i64`、`impl [2]i64` 在解析阶段就报 `E0105`，用户算符的接收者只能是 `TypeName`（数组、元组只能作嵌套实参出现在目标里） |
| 3 | 成立 |
| 4 | **不可达。** `opCands` 的键里带 `m.params.length`（`:889`），不会出现“形参个数 ≠ 站点元数”。要换成两条：签名形态非法（已报 `E0112`）的提供者怎么处理；方法级类型形参非空时怎么处理（`M3`，`m6`） |
| 5 | 可用，但 `:7633` 留在 `opCallOf` 外（`m10`） |
| 6 | **不够。** “返回非可失败 `Self`”要按完整实例比较（`M4`） |
| 7 | 要扩：`findTraitBoundOperator(` 只允许出现在 `opCallOf`；`idx.opCands` 只允许出现在登记处和 `selectOpProvider`；明确保留 `idx.explicitEq`（IT-8）（`m7`） |
| 8 | 成立；补上“用户算符命中时不写 `binop` 注解”（`m11`） |

### A.7 第 7 问：用例与门禁够吗

**成对同构矩阵要补的维度。** 有几格的结论按规范本来就不同，工具必须带一张“**预期分歧表**”，每一格引规范条文。否则矩阵要么第一天就红，要么诱导后来者把规定的分歧“修”成一致（`M7`）：

| 维度 | 算符写法 | 方法写法 | 处理 |
| :--- | :--- | :--- | :--- |
| `own self` 接收者（`r11s`、`r11o`、`r11`、`r11sm`、`r11m`） | 不写 `own` 报 `E0211`；写 `own a + b` 后，第二次使用报 `E0201` | `a.add2(b)` 接受；第二次使用报 `E0201` | 预期分歧（运算数位置的移交要显式写 `own`），列进分歧表 |
| `heap` 接收者 | P-28 §1.1 实测报 `E0216` | core/02 §2.5 自动脱壳 | 预期分歧，在 `S2.2b` 落地前列表 |
| `borrow` 接收者（`r07` / `r07m`） | `E0345`、`E0339` | 接受 | 同上 |
| `T?` / `Result` 返回 | `[]` 返回 `i64?` 进 `i64` 位置应报 `E0345` | 同 | 同构格；`! E` 返回按规范应在声明处拒（`R7`），矩阵不生成 |
| trait 约束里的算符（类型形参接收者，`r12`） | `pass = -3` | — | 同构格：约束里有该算符 / 没有该算符（`E0339`）各一格 |
| `==` / `!=`（`r06`） | 错实例报 `E0339` | — | 同构格；另加 IT-8“任一实例显式 `==`，全族不再自动合成”一格 |
| trait 默认体提供者（`r01` / `r01m`） | `E0345`、`E0339` | 接受 | 等 `R6` |
| 方法级类型形参（`r03`） | 接受，`jrt` 报 `illtyped` | — | 等 `R5` |
| 别名接收者 × 一元（`r05`） | 接受，`jrt` 报 `illtyped` | — | 新增格（`M2`） |
| `op=` 返回实例（`r04` / `r04b`） | 接受，`jrt` 报 `illtyped` | `a = a + b` 报 `E0345` | 新增格；对照写成 `a = a.add2(b)`（`M4`） |
| 类型集候选（`r08c` / `r08d`） | — | — | 没有方法对照，单列语料（`M5`） |

**撤回变异 4 刀能否各自独立变红：**

- **第 1 刀：** 能。方法调用与算符的 `E0515` 一起变红，正好证明两者共用一处。
- **第 2 刀（“一元存在性改回裸名查表”）：** 删表以后，这不再是“撤回”，而是要重建一张表。建议改成“一元 `checkRulesAt` 存在性恒真”。另外，“`synth` 回退成操作数类型”（恢复 `:5059` 的 `return ot`）没有任何用例会变红（`E0339` 照报），v2 要说明这一半靠什么守，或者明确不守。
- **第 3 刀：** 能。
- **第 4 刀：** 能。

**建议补的刀（`m11`）：**

- ⑤ `candidateSupports*` 改回按名字判，`r08c` 形态的语料变红；
- ⑥ `op=` 的返回判定改回裸头名，`r04` 变红；
- ⑦ 一元门控不展开别名，`r05` 变红；
- ⑧ 用户算符命中后仍写 `binop` 注解，用户算符正例的 `jrt` 结果变化；
- ⑨ `R6` 取 A 时，`opCands` 不收默认体，`r01` 变红。

**§5“预期判定变化”表要补**：`r04`、`r05`、`r08c` 三类新增拒绝；`r08d` 一类必须**不变**（守住 `M5`）；`r03` 随 `R5`、`r01` 随 `R6`。

### A.8 评审自补探针（28 个，`HEAD` = `85757488`）

| 探针 | 写法 | 检查 | `jrt`（`--unchecked`） | 判断 |
| :--- | :--- | :--- | :--- | :--- |
| `r01` / `r01m` | trait 默认体 `@operator("+")`，`impl Addable for V2 {}`；`a + b` / `a.add(b)` | `E0345`、`E0339` / 接受 | `pass = 7` / `pass = 7` | 算符与方法分歧，新登记 **`D186`**（`R6`） |
| `r02` / `r02m` | `impl<T> W<T>` 与 `impl W<i64>` 都有 `+` / `add2` | `E0317` / `E0317` | — | IT-4(c) 已落实；A.5 的结论以此为前提 |
| `r03` | `@operator("+") fn add<U>(self, o: U)`，`a + true` | **接受** | `illtyped`（调用实参 2 个，形参 3 个） | **新缺陷 `D184`**（`M3`、`R5`） |
| `r04` / `r04b` | `impl<T> W<T>` 的 `+` 返回 `W<i64>`；`W<bool>` 上 `a += b` / `a = a + b` | **接受** / `E0345` | `illtyped`（`int` 不能定型为 `bool`） | **新缺陷 `D185`**（`M4`） |
| `r05` / `r05b` | `type WB = W<bool>`，只有 `impl W<i64>` 的 `-` / `+` | **接受** / `E0339` | `illtyped` | `D181` 的别名变体（`M2`） |
| `r06` | 只有 `impl W<i64>` 的 `==`，`W<bool> == W<bool>` | `E0339` | — | 正确 |
| `r07` / `r07m` | `g: borrow V2`，`g + b` / `g.add2(b)` | `E0345`、`E0339` / 接受 | `pass` | P-28 规定的预期分歧（`M7`） |
| `r08` / `r08d` | `impl<T> W<T>` 的 `+`，`fn g<T: W<i64> \| i64>` 里 `a + b` | 接受 / 接受 | — / `pass = 4` | 正确；**按 v1 的构造改写后误拒 `E0339`**（`mutB`，`M5`） |
| `r08b` / `r08c` | 只有 `impl W<i64>` 的 `+`，`fn g<T: W<bool> \| i64>` | **接受** / **接受** | — / `illtyped` | `D181` 同根（裸名表），已补进台账 |
| `r09` | `+` 返回 `V2 ! MyErr` | 接受 | — | 规范要求 `E0112`，新登记 **`D187`**（`R7`） |
| `r10` | 只有 `impl W<i64>` 的 `+`，`W<bool> + W<i64>` | `E0345`、`E0339` | — | 正确 |
| `r11s` / `r11o` / `r11` | `own self` 的 `+`：只用一次 / 写 `own a` 用两次 / 不写 `own` 用两次 | `E0211` / `E0201` / `E0211` | — | 运算数位置的移交要显式写（`M7`） |
| `r11sm` / `r11m` | 同上，换成方法 | 接受 / `E0201` | `pass = 3` / — | 对照 |
| `r12` | `fn g<T: Neg>(a: T) -> T { return -a }` | 接受 | `pass = -3` | 正确 |
| `r13` / `r13m`、`r14` / `r14m` | `impl []i64`、`impl [2]i64` 上的算符 / 方法 | 解析 `E0105` | — | 防线 2 成立 |

**变异实验（导出副本，原样输出见 `results_runs.txt`）：**

- **`mutA`**（删 `:7395`、`:7396`）：`r10`、`r06`、`r05b`、`a2` 的报码都不变。§3.3 说这两行在用户算符分流之后失去作用，至少在这些形态上属实。
- **`mutB`**（`candidateSupportsBinaryOp` 按 v1 的构造改走 `selectOpProvider`）：`r08`、`r08d` 由接受变为 `E0339`（误拒），`r08b`、`r08c` 由接受变为 `E0339`（正确）。

### A.9 意见汇总

**`M`（必须改）：**

| 编号 | 意见 | 依据 |
| :--- | :--- | :--- |
| `M1` | §1.2 站点表要补全 A.2 列出的 7 组位置，每组写明“并入 `opCallOf` / 不并入 + 理由”；`idx.explicitEq`（IT-8）明确保留 | A.2；`r01`、`r03`、`r09` |
| `M2` | 防线 1 改为：“用户名义类型”按**展开别名后**的类型判，`synth` 返回 `null` 与 `checkRulesAt` 报 `E0339` 共用一个谓词；`:7653`～`:7657` 的回填，命中时改用 `opCallOf(...).ret`，未命中时不回填；`r05` 进 G2 先红用例 | A.4 第 1 点；`r05` |
| `M3` | `opCallOf` 要处理提供者带方法级类型形参的情形：按 `R5` 在声明处拒绝，并在 `opCallOf` 里加断言；`D184` 并入本卡或另开单，在 v2 里写明 | A.3；`r03` |
| `M4` | `op=` 的“返回非可失败 `Self`”要按**完整实例**比较（与接收者实例 `keyOf` 相等，或者按 `a = a op v` 走赋值兼容判定），不能只比头名；`D185` 并入本卡，`r04` 进 G2 | `:8783`；`r04` / `r04b` |
| `M5` | `candidateSupports*` 改用 `opCallOf` 时，要拿**候选的完整 `TypeExpr`** 去调（候选集保留 `resolved`），不能按 `:5968` 用名字重建；`r08c` 进 G2，`r08d` 作守卫 | A.4 第 2 点；`mutB` |
| `M6` | `opCands` 登记口径（是否收 trait 默认体）要与 `memberCands`、`borrow_cfg`、`jrt` 一致，按 `R6` 定，写进 v2 | `:886`～`:900`；`build.ts:1324`；`r01` |
| `M7` | `op_method_parity` 要带“预期分歧表”（`own self`、`heap`、`borrow` 接收者等，每格引条文），并按 A.7 补维度 | A.7；`r07`、`r11*` |

**`m`（建议改）：**

| 编号 | 意见 |
| :--- | :--- |
| `m1` | §1.1 第 1 条：“impl 约束”在第 200 行，不是第 199 行 |
| `m2` | §1.1 第 5 条是转述，要标明，或改为原样摘录；补引 IT-2 第 2、6 条 |
| `m3` | `memberCallSig` 的实参类型改成惰性求值，保证第 1 段零差异 |
| `m4` | 写明 `fullRet` 对 `[]=` 给 `void`，站点不读 `ret` |
| `m5` | `E0515` / `E0339` 的文案里的接收者名，由 `opCallOf` / `memberCallSig` 从规范化后的接收者生成 |
| `m6` | 防线 4 按 A.6 表中的意见重写 |
| `m7` | 防线 7 的 grep 范围按 A.6 表中的意见扩充 |
| `m8` | §3.5 / §4 的文件路径更正（`compiler/runtime/jrt.ts`、`compiler/src/verify/ownership_checker.ts`） |
| `m9` | `selectOpProvider` 与 `selectMemberProvider` 的选择逻辑合一 |
| `m10` | 类型形参接收者的存在性收成一个谓词，`:7633` 改走 `opCallOf` |
| `m11` | 防线 8 补“用户算符命中时不写 `binop` 注解”；撤回变异第 2 刀改写，补 ⑤～⑨ |
| `m12` | 算符路径的 `E0339` 文案按 IT-2 第 6 条指出已有 impl 目标与接收者实例，与方法路径 `:3609` 对齐 |

### A.10 新的待裁定事项（`R5` 起）

| 编号 | 问题 | 选项 | 建议 |
| :--- | :--- | :--- | :--- |
| `R5` | `@operator` 方法能否带方法级类型形参（`D184`） | A：声明处报 `E0112`。next/01 §1.2 第 3 条给出的签名形态是 `(self, rhs: Rhs)`，而算符调用点没有地方写类型实参。B：允许，算符调用点写 `noteCall` 传字典（要改 AST 和后端，落进 `R2` 的 B 范围） | **A** |
| `R6` | trait 里带默认体的 `@operator` 成员算不算提供者（`D186`） | A：算，与 IT-4“提供者次序 ③ trait 默认方法体”、方法调用、所有权检查、`jrt` 一致；要修订 next/01 §1.2 第 3 条“仅允许附着在 `impl` 块内的 `FnDecl` 上”的措辞（同卷 §3.3 第 422 行已经在用 trait 约束里的 `@operator`），走规范变更流程。B：不算，trait 内带体的 `@operator` 报 `E0112` | **A** |
| `R7` | `@operator` 返回 `! E`：规范禁止，实现接受（`D187`，`r09`） | A：按规范，在 `validateOperatorMethod` 补 `E0112`，删掉算符站点的 `TypeResult` 包装；另开单，不并入本卡。B：修改规范，允许 `! E` | **A** |
| `R8` | v2 的范围 | A：`D185`、`D181` 的两个变体（`r05`、`r08c`）并入本卡，属于同一类“算符站点 ≠ 方法调用”；`D184` 按 `R5` 取 A 后，以“声明处拒绝 + `opCallOf` 断言”并入；`D186` 随 `R6`；`D187` 另开单。B：只做 v1 的范围，其余另开单 | **A**（再拆单会让本类第 4 轮复发） |
