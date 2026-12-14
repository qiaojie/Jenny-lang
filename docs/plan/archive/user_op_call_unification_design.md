# 结构设计卡：用户算符调用按成员调用统一判定（台账 `D180` / `D181` / `D179` / `D184` / `D185` / `D186`，收口 `D175` / `D176` 一类）

- **任务 ID：** `T-20261118-user-op-call-design`（v1 起草）；[`T-20261118-user-op-call-design-v2`](../../handoff/T-20261118-user-op-call-design-v2.md)（v2 修订，即本版）。编码任务等第 2 轮评审通过、用户确认后另派
- **起草 / 评审：** v1 由 `claude-acceptance` 起草；第 1 轮评审 `claude-code`（附录 A，结论需修订）；v2 由 `claude-code` 修订，逐条答复见附录 B；第 2 轮评审交 `claude-acceptance`，只评修订处
- **分支与基准提交：** 分支 `D180-v2`，基准 `develop` = `cf6622ba`（含 `D174` 实现与第 1 轮评审）。`git diff --stat 85757488 cf6622ba -- compiler/src` 只有 `verify/decl_check.ts` 一个文件（+10 / −2，`D174`），行号漂移为：`:6172` 之前不变，`:6173`～`:7789` +1，`:7790`～`:7802` +7，`:7803` 起 +8；`compiler/` 下其他文件与 `85757488` 相同。**本卡所有 `文件:行号` 与实测输出都取自 `cf6622ba`**
- **合规依据：** [实施 SOP](../../rules/implementation_sop.md) §4 第 4 条（停止规则）、§4.1 第 7 条（真结构方案判据）、§4.2 第 3 条；[规范变更 SOP](../../rules/spec_change_sop.md)（`R6` 的措辞修订）；`AGENTS.md` §3 铁律 3、5
- **关联：** [D176 / D177 验收报告](../../tests/2026-11-18_d176_d177_acceptance.md) §5；台账 [`D175`、`D176`、`D179`～`D181`、`D183`～`D189`](../../tests/2026-11-06_r15_deferred_issues.md)；探针 [v1](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_probes)、[D176 / D177 验收](../../design/archive/v0.2-acceptance-probes/2026-11-18_d176_d177_acceptance_probes)（`h1`、`h1m`、`k1`）、[第 1 轮评审](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review_probes)（`r*`）、[v2 补测](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_v2_probes)（`v*`，原样输出见同目录 `results_runs.txt`）
- **状态：** v2 + 附录 C 小修，编码中（[`T-20261118-user-op-call-impl`](../../handoff/T-20261118-user-op-call-impl.md)）。第 2 轮评审（`claude-acceptance`，附录 C）结论为小修后通过；`C-M1`、`C-m1`、`C-m2` 已在正文补写，补写处标“附录 C”出处，待验收线定点核对
- **用户裁定：** §9 的 `R1`～`R4`、附录 A.10 的 `R5`～`R8`，用户 2026-11-18 均按建议取 A；`R9`（附录 B.6）用户 2026-11-18 取 A

---

## 0. 问题一句话

用户算符调用（`a + b`、`-a`、`a[i]`、`a[i] = v`、`a += b`）在语义上就是调用带 `@operator` 的成员函数，但检查器没有给它一个统一的定义：9 个站点各自拼出方法调用检查的一部分（选提供者、代入、impl 约束、实参判定、存在性、与内建拦截的先后），提供者又登记在两张口径不同的表里，还有四处按**名字**而不是按**实例**判断。每轮修复只补上被报出来的那一块，于是同类问题连续复发：

| 轮次 | 台账 | 算符路径漏掉或做错的那块（方法调用早已有或做对） |
| :--- | :--- | :--- |
| 2026-11-18 | `D175` | 右操作数不走实参位兼容判定 |
| 2026-11-18 | `D176` | 签名不代入 `impl<T>` 的类型实参 |
| 2026-11-18 | `D177` | 用户算符仍进内建公共类型判定 |
| 本卡 | `D180` | 不校验 impl 形参约束（`E0515`），二元、一元、下标、复合赋值都漏 |
| 本卡 | `D181`（含 3 个变体） | 一元存在性按裸名查表；一元门控按未展开别名的名字（`r05`）；类型集候选只存头名（`r08c`、`v05`） |
| 本卡 | `D179` | 内建切片拼接拦截排在用户算符之前 |
| 本卡（v2 并入） | `D184` | 带方法级类型形参的 `@operator` 被接受（`R5`：声明处报 `E0112`） |
| 本卡（v2 并入） | `D185` | `op=` 的“返回 `Self`”按头名比较（含别名两向：`v09` 漏拒、`v11` 误拒） |
| 本卡（v2 并入） | `D186` | trait 默认体的 `@operator` 不算提供者，方法调用算（`R6`：算） |

`D187`（`@operator` 返回 `! E`）按 `R7` 另开单；`D188`（算符提供者唯一性只在同名时查）是否并入待 `R9`；`D189`（类型集候选的非算符消费方）另行登记，理由见附录 B.4。

## 1. 基准定位、规范条文与现状实测（SOP §4.2 第 1 项）

### 1.1 规范依据（`cf6622ba`，整行或整句原样摘录，标“节选”的只截句中一段）

1. **impl 只对匹配的实例生效，约束匹配后校验，无匹配报 `E0339`：** `docs/design/specs/next/01_traits_and_generics.md` §1.5 IT-2：
   - 第 194 行：
     > 一个 `impl` 只对**匹配**其目标模式的实例生效：
   - 第 197 行：
     > 2. **脱壳**：先按 [core/02 §2.5](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 脱壳再匹配。
   - 第 200 行：
     > 5. **impl 约束**：匹配后再校验（`E0515`，语义不变）。
   - 第 201 行：
     > 6. 无匹配 impl 时：方法或算符调用报 `E0339`（文案指出已有 `impl` 目标与接收者实例）；`<T: Tr>` 实参报 `E0515`；擦除为 `dyn Tr` 报 `E0512`。
2. **`E0515` 覆盖 impl 形参约束：** `docs/design/specs/next/08_diagnostics_registry.md` 第 141 行（节选）：
   > 亦含 impl 目标模式匹配后 impl 形参约束不满足（2026-10-31 S1.4c-1 登记，S1.4c-3 升格为现行；2026-11-04 P-24 扩充）
3. **`E0339` 覆盖算符调用无匹配 impl：** 同卷第 115 行（节选）：
   > 亦含方法/算符调用没有任何 impl 目标模式匹配接收者实例（含部分特化、交换、嵌套、数组、非线性目标；2026-10-31 S1.4b-3 登记，2026-11-04 P-24 扩充）
4. **算符操作数按签名判定：** `docs/design/specs/core/01_types.md` §1.4 第 1 条（第 74 行，节选）：
   > 算术、位与比较运算的两侧须有公共无损拓宽类型（移位量除外，定义了 `@operator` 的类型按其签名）
5. **`@operator` 的位置与签名形态：** next/01 §1.2 第 3 条：
   - 第 90 行（节选）：
     > `@operator` 仅允许附着在 `impl` 块内的 `FnDecl` 上，参数必须属于以下 **14 个合法算符字符串字面量**之一（非法位置、非白名单字符串或签名形态违例统一报 **`E0112_UNKNOWN_ATTRIBUTE`**；对未定义对应算符的类型使用运算符报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**）：
   - 第 91 行（节选）：
     > 恰好 2 个形参 `(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`（严禁 `mut self`），返回非 `void` 且无 `! E` 错误通道；
6. **算符提供者唯一，trait 默认体是提供者：** next/01 §1.5 IT-4：
   - 第 213 行：
     > | (c) | 算符沿用 §1.2 第 3 条，"同一目标类型"解释为"目标可合一" → `E0317` |
   - 第 217 行（节选）：
     > **提供者次序**：trait `impl` 中方法 `m` 的提供者依次为 ① 该 `impl` 写出的方法体 → ② 涵盖 `τ` 的固有方法 → ③ trait 默认方法体。
7. **`op=` 的返回类型：** `docs/design/specs/core/02_ownership_and_borrowing.md` §3.1 第 7 条（第 187 行，两处节选）：
   > 仅当该算符接收者为默认只读借用 `self` 且返回类型为 `T` 时允许使用 `lv op= rhs`

   > 并调用 `val __new: T = (*p).<op_method>(rhs)`
8. **类型形参接收者与类型集候选：** next/01 §3.3：
   - 第 422 行（节选）：
     > 仅允许调用 `T` 的 Trait Bounds（含 `Ord` 自动蕴含的 `Eq`）中声明的实例方法、关联函数（`T.f(...)`）与 `@operator` 运算符
   - 第 429 行（节选）：
     > 将 `<T: ...>` 展开为按 `(PkgModKey, CanonicalTypeKey)` 字典序去重排序的确定性序列 $S = [\tau_0, \dots, \tau_{n-1}]$

**是否改规范：** 判定规则本身规范都已覆盖。唯一要改的是 `R6` 涉及的措辞：第 5 条“仅允许附着在 `impl` 块内的 `FnDecl` 上”与第 6 条“③ trait 默认方法体”、第 8 条“trait bounds 中声明的 `@operator`”不一致。修订草案和受影响位置见 §3.8，由编码任务按规范变更 SOP 与代码同批切换。

### 1.2 现状代码位置（`compiler/src/verify/decl_check.ts`，`cf6622ba`）

**方法调用（参照实现）：** `sigOf`（`:3335`）的成员提供者分支 `:3553`～`:3612`。其中 `:3558`～`:3601` 是“选中提供者之后”的部分，抽成 `memberCallSig`；`:3603`～`:3611` 是“没选中提供者”的 `E0339` 分支，不进 `memberCallSig`。

| 步骤 | 位置 |
| :--- | :--- |
| 接收者规范化：剥 `heap` / `borrow`、展开别名（`bt0` / `bt`），`recvKey = nomName(bt)` | `:3430`、`:3433`、`:3438` |
| 按完整目标模式选提供者 `selectMemberProvider` | `:3556`（定义 `:1214`～`:1232`） |
| impl 实例实参 `implInstOf`（`D176` 已与算符共用） | `:3560`（定义 `:1266`） |
| impl 约束校验 `implBoundFailures` → `E0515` | `:3563`～`:3567` |
| 签名代入：impl 形参 → `Self` | `:3568`～`:3576` |
| 方法级类型形参统一实例化 + `noteCall` 注解（实参类型只在此时求，`:3581`） | `:3577`～`:3594` |
| 非泛型 `noteCall`（`implId` 定位发射体） | `:3597` |
| 返回值统一包装 `fullRet` | `:3590`、`:3600` |
| 实参逐个 `check(a.value, want, …)`（`CallExpr`，含 `nullArgTypeParamHint`） | `:8031`～`:8043` |

**用户算符的 9 个站点：**

| 站点 | 位置 | 选提供者 | 代入 | impl 约束 | 实参判定 | 存在性判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 统一查找 `userOpFor` / `userBinaryOp` | `:7039`～`:7048` / `:7030` | `selectOpProvider`（`:1240`），类型形参取 `findTraitBoundOperator`（`:7046`） | 有（`D176`） | **无** | — | — |
| 二元 `synth` | `:5075`～`:5088`（`:5079`） | `userOpFor` | 有 | **无** | — | — |
| 二元 `checkRulesAt` | `:7706`～`:7741` | `userBinaryOp`（`:7709`） | 有 | **无** | `check`（`:7739`，`D175`） | 切片拼接拦截 `:7714`～`:7719` 排在用户算符返回 `:7734`～`:7741` 之前（**`D179`**） |
| 一元 `synth` | `:5044`～`:5060`（`:5049`） | `userOpFor` | 有 | **无** | — | 无提供者时**原样返回操作数类型**（`:5059`） |
| 一元 `checkRulesAt` | `:7624`～`:7651`；回填 `:7654`～`:7658` | — | — | — | — | 类型形参 `:7628`～`:7637`；名义类型 **`idx.operators.has(裸名.op.1)`**（`:7639`，**`D181`**），门控 `:7644` 用 `valueOperand` 给的未展开别名的名字（**`r05`**） |
| 一元 `!`（`synth`） | `:5025`～`:5043`（`:5032`） | `userOpFor` | 有 | 无 | — | `!` 不在白名单（声明处报 `E0112`，`:9099`），属死分支 |
| 下标读 `synth` | `:5204` | `userOpFor` | 有 | **无** | — | — |
| 下标读 `checkRulesAt` | `:8326`～`:8339`（`:8332`） | `userOpFor` | 有 | **无** | `check`（`:8337`） | — |
| 下标路径段 `lvalueType` | `:4354` | `userOpFor` | 有 | **无** | — | — |
| 下标写 `[]=` `stmtCheck` | `:8744`～`:8754` | `userOpFor` | 有 | **无** | `check`（`:8751`、`:8752`） | — |
| 复合赋值 `op=` `stmtCheck` | `:8776`～`:8825`（`:8780`） | `userOpFor` | 有 | **无** | `check`（`:8801`） | 返回判定 `:8791` 只比 `nomName(retTy) === tname`（**`D185`**）；类型形参候选 `:8805`～`:8816` |

**其余回答“接收者有没有某个用户算符”或“算符签名是什么”的位置（附录 A.2 的 7 组，按本版逐项定去留）：**

| # | 位置 | 回答的问题 | v2 处理 | 理由 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `:713`～`:723`：裸名表写入 `idx.operators.set`（`:717`），同块的 `idx.impls["Eq"]`（`:719`、`:720`）与 `idx.explicitEq.add`（`:721`） | 类型头有没有某个算符 | **删** `:717`、`:719`、`:720`；`:721` 移进统一登记（§3.1） | `idx.operators` 的 5 处读（`:5953`、`:5961`、`:7396`、`:7397`、`:7639`）全部改走 `opCallOf`。`idx.impls` 在 `decl_check.ts` 里只有写入（`:719`、`:720`、`:729`、`:730`），没有读处，删 `:719`、`:720` 不改行为；`:727`～`:732` 的 trait 关系写入不属于算符，本卡不动 |
| 2 | `:886`～`:890` `opCands` 登记；`:892`～`:903` 默认体织入，只进 `memberCands`（`:898`～`:900`） | 哪些成员是算符提供者 | **并入**统一登记（§3.1，`R6`） | 两张表口径不同是 `D186` 的根；所有权检查（`borrow_cfg/build.ts:1324`）、效果推导（`effect_inferencer.ts:343`～`:349`）、`jrt`（`r01` `pass = 7`）都已把默认体当提供者 |
| 3 | `:1214` `selectMemberProvider`、`:1240` `selectOpProvider` | 选哪个提供者 | **合并**为 `pickProvider`（§3.2，`m9`） | 两份“分桶 + `matchPat` + 非默认优先”，结果相同（§3.2 论证） |
| 4 | `:1323`～`:1325` `explicitEqFor`、`:2374` `satisfiesTrait` 的 `Eq` 分支 | 类型是否满足 `Eq` | **不并入** `opCallOf`；改调 `pickProvider` | 这是谓词，不是调用：不要签名、不校验约束、不报 `E0515`（`:1281` 注释：`explicitEqFor` 有意只看目标模式）。登记口径随 §3.1 统一，所以默认体的 `==` 也算（`v18`） |
| 5 | `:2384`、`:2394`、`:2413`、`:2424` 读 `idx.explicitEq` | 类型头是否已显式提供 `Eq` | **保留** | IT-8（next/01 第 237 行）规定“对 `H` 的任一实例显式写了……`H` 的全部实例都不再自动合成”，按类型头登记是规定的语义，不是平行表。写入点收成统一登记里的一处，覆盖默认体的 `==` |
| 6 | `:3043` `findTraitBoundOperator`（调用 `:7046`、`:7634`） | 类型形参的约束里有没有该算符 | **并入**：只在 `opCallOf` 的类型形参分支调用（§3.3，`m10`） | `:7634` 留在外面等于第二个入口 |
| 7 | `:7396`、`:7397` `checkBinaryCompat` 的裸名提前返回；`:7398` 类型形参提前返回 | 是否跳过内建公共类型判定 | **删** `:7396`、`:7397`；`:7398` 保留 | 用户算符已在调用 `checkBinaryCompat` 之前分流（`:7713` 只在无用户算符时调用），附录 A.8 `mutA` 实测删掉这两行报码不变。`:7398` 管的是类型形参在公共类型判定里的豁免，存在性已由 `opCallOf` 判过 |
| 8 | `:5952`～`:5957` `candidateSupportsUnaryOp`、`:5959`～`:5976` `candidateSupportsBinaryOp`（裸名 `:5953`、`:5961`，按名重建 `:5968`） | 类型集候选是否支持该算符 | **并入**：用户算符部分改为对候选的完整 `TypeExpr` 调 `opCallOf`；内建标量部分保留（§3.6，`M5`） | 按名重建会误拒 `r08d`（附录 A `mutB`） |
| 9 | `:7628`～`:7637`、`:7742`～`:7756`、`:7765`～`:7769`、`:8805`～`:8816` | 类型形参接收者有没有该算符 | **收成一个谓词**：`opCallOf` 的类型形参分支（§3.3，`m10`） | 现在三类站点各自组合 `candidateSupports*`、`findTraitBoundOperator`、`hasUnresolvedTraitBound` |
| 10 | `:8791` `op=` 的返回判定 | 返回是否就是接收者类型 | **改**按 `compat` 判（§3.5，`M4`） | 头名比较两向都错（`r04`、`v09` 漏拒，`v11` 误拒） |
| 11 | `:9081`～`:9153` `validateOperatorMethod`（impl 成员 `:9402`、trait 成员 `:9429`） | 签名形态 | 形态判定抽成纯谓词 `operatorShapeErrors`，声明处与 `opCallOf` 共用；补“方法级类型形参”一条（§3.7，`R5`、`m6`） | 防线 4 原写的“形参个数 ≠ 元数”不可达（`opCands` 键含 `m.params.length`，`:889`） |
| 12 | `:2503`～`:2555` `computeCandidateSet` 及其消费方 | 类型集候选是谁 | 表示改为保留每个候选的完整类型（§3.6，第 1 段，行为不变）；算符消费方随第 2 段改；非算符消费方语义不变，另登记 `D189` | 附录 B.4 |
| 13 | `:9368`～`:9382` `E0317` 成员重叠 | 提供者是否唯一 | 只按成员名，不按 `(算符, 元数)`（`v16` 接受）；见 `R9` | `opCallOf` “至多一个提供者”的前提 |

### 1.3 现状实测（`cf6622ba`，`vrun.ts`：检查结论 + `--unchecked` 送进 `jrt` 的结果）

v1 §1.3 的 11 个探针、第 1 轮评审的 28 个探针在 `cf6622ba` 上重跑，结论与 `85757488` 上**逐条相同**（`D174` 的改动没有碰到算符路径）。全部原样输出见 [v2 探针目录](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_v2_probes) 的 `results_runs.txt`。

| 探针 | 写法 | 检查 | `jrt` | 对照 / 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `h1`、`b2`～`b4` | `impl<T: Act> W<T>` 的 `+` / `-` / `[]` / `+=`，接收者 `W<bool>` | **接受** | `illtyped` | `h1m`（方法）报 `E0515`（`D180`） |
| `a1` / `a2` | 只有 `impl W<i64>` 的 `-` / `+`，接收者 `W<bool>` | **接受** / `E0339` | `illtyped` | 一元按裸名、二元按实例（`D181`） |
| `v19` | 同 `a1`，写进 `val c: i64` | `E0345`（**无 `E0339`**） | `illtyped` | `synth` 回退成操作数类型（`:5059`） |
| `r05` | `type WB = W<bool>` 上的 `-a` | **接受** | `illtyped` | 门控 `:7644` 不展开别名 |
| `r08c` / `v05` | `T: W<bool> \| i64`，只有 `impl W<i64>` 的 `+` / `-` | **接受** | `illtyped` | 裸名表 `:5961` / `:5953` |
| `r08d` | `impl<T> W<T>` 的 `+`，`T: W<i64> \| i64` | 接受 | `pass = 4` | 守卫：必须仍接受 |
| `k1` | 用户 `+` 的形参 `[]i64`，`a + s` | `E0339`（误拒） | `pass = 0` | `D179` |
| `c1` | `impl W<i64>`、`impl W<i32>` 各有 `+` | 接受 | `pass = 2` | 运行期按值选对 impl |
| `r01` / `r01m` | trait 默认体 `+` / 同签名方法 | `E0345`、`E0339` / 接受 | `pass = 7` / `pass = 7` | `D186`；`v14`（一元）、`v15`（下标）同 |
| `v13` | 默认体 `+`，`impl<T: Act> Addable for W<T> {}`，`W<bool>` | `E0345`、`E0339` | `pass = 7` | `R6` 后应为 `E0515` |
| `r03` | `@operator("+") fn add<U>(self, o: U)` | **接受** | `illtyped` | `D184` |
| `r04` / `r04b` | `impl<T> W<T>` 的 `+` 返回 `W<i64>`；`W<bool>` 上 `a += b` / `a = a + b` | **接受** / `E0345` | `illtyped` | `D185`；`v09`（别名接收者）同 |
| `v11` | `impl W<i64>` 的 `+` 返回别名 `WI = W<i64>`，`a += …` | `E0339`（误拒） | `pass = 8` | `D185` 的反方向 |
| `r09` | `+` 返回 `V2 ! MyErr` | 接受 | `pass = 0` | `D187`，另开单 |
| `v16` | `impl<T> W<T>` 的 `add` 与 `impl W<i64>` 的 `plus` 都标 `+` | **接受** | `pass = 1` | `D188`（`R9`） |
| `v01` / `v04` | 类型集候选的 trait 过滤 / 方法调用 | `E0515`（误拒） / **接受** | `pass = 5` / `illtyped` | `D189`，不在本卡 |

原样输出（从 `results_runs.txt` 整段摘取，未改动任何一行）：

```text
== h1_bound_unsat.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:5:60

== b2_unary_bound_unsat.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 boolean.act @t.jn:4:69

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

== r01_trait_default_op.jn
CHECK rejected E0345_TYPE_MISMATCH,E0339_UNKNOWN_MEMBER_OR_METHOD 
main pass = 7

== r01m_trait_default_method.jn
CHECK accepted  
main pass = 7

== r03_method_tparam_op.jn
CHECK accepted  
main illtyped = ? jrt：调用实参 2 个，形参 3 个 @t.jn:2:30

== r04_opassign_ret_inst.jn
CHECK accepted  
main illtyped = ? jrt：int 不能定型为 bool @t.jn:2:85

== r04b_assign_ret_inst_ctrl.jn
CHECK rejected E0345_TYPE_MISMATCH 
main illtyped = ? jrt：int 不能定型为 bool @t.jn:2:85

== r05_alias_unary_wrong_inst.jn
CHECK accepted  
main illtyped = ? jrt：不支持的一元运算 -rec @t.jn:6:15

== r08c_typeset_wrong_inst_call.jn
CHECK accepted  
main illtyped = ? jrt：不支持的运算 rec + rec @t.jn:3:50

== r08d_typeset_generic_cand_call.jn
CHECK accepted  
main pass = 4

== r09_op_err_ret.jn
CHECK accepted  
main pass = 0

== v01_typeset_trait_filter.jn
CHECK rejected E0515_TRAIT_BOUND_UNSATISFIED 
main pass = 5

== v04_typeset_method_wrong_inst.jn
CHECK accepted  
main illtyped = ? jrt：未定义的方法 rec.m @t.jn:5:44

== v05_typeset_unary_wrong_inst.jn
CHECK accepted  
main illtyped = ? jrt：不支持的一元运算 -rec @t.jn:3:44

== v09_alias_opassign_ret.jn
CHECK accepted  
main illtyped = ? jrt：int 不能定型为 bool @t.jn:3:85

== v11_opassign_ret_alias_ok.jn
CHECK rejected E0339_UNKNOWN_MEMBER_OR_METHOD 
main pass = 8

== v13_trait_default_op_bound_unsat.jn
CHECK rejected E0345_TYPE_MISMATCH,E0339_UNKNOWN_MEMBER_OR_METHOD 
main pass = 7

== v14_trait_default_op_unary.jn
CHECK rejected E0345_TYPE_MISMATCH,E0339_UNKNOWN_MEMBER_OR_METHOD 
main pass = 9

== v16_overlap_ops_diff_names.jn
CHECK accepted  
main pass = 1

== v19_unary_wrong_inst_into_i64.jn
CHECK rejected E0345_TYPE_MISMATCH 
main illtyped = ? jrt：不支持的一元运算 -rec @t.jn:5:16
```

## 2. 根因与目标结构

**根因：** “用户算符调用”没有唯一的定义处，具体落在三层：

1. **调用判定分散（v1 已指出）：** 方法调用的完整判定写在 `sigOf` 成员分支里，算符站点只复用了选提供者和代入两步，约束校验、存在性、内建拦截顺序各站点各写一份（`D180`、`D179`）。
2. **提供者登记两套口径、选择两份实现：** `opCands` 不收 trait 默认体，`memberCands` 收；`selectOpProvider` 与 `selectMemberProvider` 各写一遍（`D186`）。另有按裸名的 `idx.operators` 与按实例的 `opCands` 平行。
3. **四处按名字判、不按实例判：** 裸名表 `idx.operators`（`D181`）；一元门控用未展开别名的名字（`r05`）；`op=` 返回比头名（`D185`、`v11`）；类型集候选只存头名（`r08c`、`v05`）。

**目标：** 一条登记规则（§3.1）、一个提供者选择函数（§3.2）、一个算符入口并由它给出全部分类（§3.3）、一个成员调用签名（§3.4）、一个实参判定（§3.9）；类型集候选保存完整类型（§3.6）。算符站点只做两件事：把语法形状映射成“接收者 + 算符 + 实参表达式”，以及按 `opCallOf` 给出的分类决定报码与定型。

## 3. 设计

### 3.1 提供者统一登记（`M6`、`R6`、`m9`）

把 `:871`～`:904` 的循环改成：每个 impl 实体先求出它的**提供者列表**，再由同一段代码写进两张表。

1. **提供者列表：** ① impl 自己写出的 `FnDecl`（`viaDefault: false`）；② trait 里有默认体、impl 没写、也没有被固有方法覆盖（`inherentCover`，`:897`）的成员（`viaDefault: true`）。这与现在 `memberCands` 的口径完全相同，与 IT-4 第 217 行的提供者次序一致（② 固有方法由 `inherentCover` 排除默认体，`pickProvider` 的非默认优先实现 ① 先于 ③）。
2. **写表：** 对列表里每个提供者写 `memberCands`（`${head}.${name}`）与 `memberAll`；**若该 `FnDecl` 带 `@operator("op")`，同时写 `opCands`（`${head}.${op}.${params.length}`）**。默认体的 `@operator` 因此也进 `opCands`（`R6`）。
3. **`explicitEq`：** 提供者带 `@operator("==")` 且元数 2 时 `explicitEq.add(owner)`，也在这一处写（含默认体）；`:731` 的 `impl Eq for` 写入不动。删除 `:713`～`:723` 整块（`idx.operators` 与只写不读的 `idx.impls["Eq"]`），`DeclIndex.operators` 字段与 `OperatorInfo` 类型一并删除。
4. **签名形态非法的提供者照常登记**：调用点由 `opCallOf` 判为 `declBad`（§3.3），不报级联错误。不在登记处过滤，是因为登记在 `buildIndex` 里，拿不到诊断；过滤会让 `a + b` 在已报 `E0112` 的声明之外再叠一个 `E0339`。

**`R9` 取 A 时追加：** 在 `:9368`～`:9382` 的成员重叠判定旁，按同一个 `unifyPat` 对 `opCands` 的同键提供者两两判，目标可合一报 `E0317`（IT-4(c)）。因为默认体已进 `opCands`，两个 trait 默认体都提供 `+`（`v17`）也由这一处报。

### 3.2 提供者选择只有一个函数 `pickProvider`（`m9`）

```ts
type ProvKey = { kind: "member"; name: string } | { kind: "op"; op: string; arity: number };
// 分桶粗筛（recvBucketOf 与 "*" 桶）→ 完整目标模式匹配 → 非默认提供者优先
function pickProvider(idx: DeclIndex, key: ProvKey, recvTy: TypeExpr):
  { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> } | null
```

- **算法就是现在 `selectMemberProvider`（`:1214`～`:1232`）的算法**：收集全部命中，取第一个非默认命中，没有则取第一个命中。
- **对方法调用行为不变：** `key.kind === "member"` 时，候选列表的来源（`memberCands` 的同两个键）、遍历次序、匹配函数、挑选规则与现在逐字相同；`memberCands` 的内容在 §3.1 下不变（只有 `opCands` 多了默认体）。第 1 段的 `impact_scan` 零差异验证这一点。
- **对算符等价：** `selectOpProvider`（`:1240`～`:1260`）是两遍循环：先在非默认候选里找第一个命中，再在全部候选里找第一个命中，结果就是“第一个非默认命中，否则第一个命中”，与上面相同。第 1 段里 `opCands` 还没有默认体，两份实现给出同一结果。
- 调用点：`:3556`、`:4049`、`:4163`、`:4265`（原 `selectMemberProvider`）；`:1324`、`:2374` 与 `opCallOf`（原 `selectOpProvider`）。`selectMemberProvider`、`selectOpProvider` 删除。

### 3.3 唯一的算符入口 `opCallOf`，它同时给出失败关闭的分类（`M2`、`M3`、`m5`、`m10`、`m12`）

```ts
type OpResolution =
  | { k: "user"; fn: FnDecl; params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } // 提供者命中（impl 或 trait 约束），签名已代入
  | { k: "declBad" }                     // 命中的提供者签名形态非法，声明处已报 E0112：站点不再报，类型取 OPAQUE
  | { k: "missing"; recv: TypeExpr; msg: string } // 失败关闭：站点报 E0339（文案由 opCallOf 生成），synth 给 null
  | { k: "tpOk" }                        // 类型形参：候选集全部支持该算符，交站点按 T 定型
  | { k: "builtin"; recv: TypeExpr }     // 不是用户名义类型：交内建规则
  | { k: "opaque" };                     // <opaque> / Self（无约束命中）/ 推不出 / 有未解析 trait 约束：不判
function opCallOf(recv0: TypeExpr | null, op: string, arity: 1 | 2 | 3, span: SourceSpan,
  opts?: { probe?: boolean }): OpResolution // probe：只判不报（附录 C `C-m1`），供 candOk 用
```

判定次序（每一步只在这里写一次）：

1. `recv0 === null` → `opaque`。
2. **规范化：** 剥一层 `heap`（与现在各站点 `ot0.ctor === "heap"` 相同；`borrow` 不剥，P-28 规定的分歧，见 §7.2）；展开别名（`expandTypeAlias`）；`!=` 映射为 `==`。之后所有判断都用规范化后的 `recv`，**站点手里的名字不再参与判断**（`M2`）。
3. `recv` 不是 `TypeName` → `builtin`（防线 2：内建规则或 `TEMP(D169 / D172)` 报 `E0339`）。
4. `pickProvider(idx, {kind: "op", op, arity}, recv)` 命中：
   - `operatorShapeErrors(prov.fn).length > 0`（§3.7）→ `declBad`；
   - 否则 → `memberCallSig(sel, {ty: recv}, {node: null, …}, span)` → `user`（`E0515` 在 `memberCallSig` 里报，关闭 `D180`）。
5. **约束里的算符：** `recv` 的名字是 `Self` 或当前上下文的类型形参（`ctx.typeParams`），且约束里有该算符（`findTraitBoundOperator`，只在这里调用）→ `boundMemberSig` → `user`。没有命中时，`Self` → `opaque`（现在各站点都豁免 `Self`：`:7638`、`:7750`、`:8347`、`:8759`、`:8812`）。
6. **类型形参，约束里没有该算符：** 按算符分三类，各自沿用现在的规则，只把“候选是否支持”统一成 `candOk`：
   - 比较算符 `==` `<` `<=` `>` `>=` → `builtin`，交站点的比较判定 `judge`（`satisfiesTrait(T, "Eq" / "Ord")`，`D144` 定的单一规则）；`judge` 里的候选判定 `typeSetOk`（`:7765`～`:7769`）改用 `candOk`；
   - `[]` / `[]=` → 有未解析 trait 约束（`hasUnresolvedTraitBound`）时 `opaque`，否则 `missing`（现在 `:8353`、`:8765` 不看候选集，保持）；
   - 其余（一元 `-` `~`、二元算术与位运算、`op=`）→ 候选集非空且**每个候选** `c` 都满足 `candOk` 时 `tpOk`；否则有未解析约束时 `opaque`（有文档的例外，不扩大）；否则 `missing`（沿用现有三处“类型形参 `T` 的候选集或 Trait 约束未定义……”文案）。
   - `candOk(c, op, arity)` = `opCallOf(c 的完整类型, op, arity, span)` 为 `user`，或为 `builtin` 且内建规则支持该算符（现 `:5954`、`:5955`、`:5962`～`:5974` 的内建部分；比较算符的内建部分用 `satisfiesTrait(c 的完整类型, …)`，不再按名重建 `:5968`）。
   - **`candOk` 只判不报（附录 C `C-m1`，取 (a)）：** `candOk` 以 `opts.probe = true` 调 `opCallOf`。`opCallOf` 本身从不报诊断，唯一会报的是 `memberCallSig` 里的 `E0515`；probe 模式下 `memberCallSig` 照常用同一个 `implBoundFailures` 判约束，但不报，有失败就返回“约束不满足”，`opCallOf` 把这个命中当作“该候选不支持”（给 `missing`）。所以候选的 impl 约束不满足时，结论是候选集不全支持，由站点报 `E0339`（与“候选集全部支持才可用”的现行口径一致），不在类型形参站点报 `E0515`。判定只有一份，probe 只关掉报告。例：`q2`（`fn h<T: W<bool> \| W<i64>>` 里 `val c: i64 = a + b`，提供者 `impl<T: Act> W<T>`，`bool` 没有 `impl Act`）由现在的 `E0345` 变为只报 `E0339`（`missing` 时 `synth` 给 `null`，赋值处不再叠报 `E0345`）。
7. `<opaque>` → `opaque`。
8. **失败关闭：** `recv` 是用户名义类型（`idx.structs` / `idx.enums` 有该名）且算符不是比较算符 → `missing`。比较算符 → `builtin`（结构体、枚举可以自动合成 `Eq`，由 `judge` 判；IT-8 的 `explicitEq` 也在那里生效，`r06` 现报 `E0339` 即此路径）。`missing` 的文案按 IT-2 第 6 条：`opCands` 在该桶有候选时写“类型 `W<bool>` 没有算符 `+`（已声明的 impl 目标不覆盖本实例）”，与方法路径 `:3609` 对齐（`m12`）；没有候选时沿用现有“未定义 / 未实现”文案。接收者名一律由 `showType(recv)` 生成（`m5`），同一个表达式上 `synth` 与 `checkRulesAt` 的诊断逐字相同，由 `diag` 的同码同文同位去重（`:1613`～`:1619`）。
9. 其余 `TypeName`（内建标量、`Vec`、`String` 等内建宿主）→ `builtin`。

`userOpFor`、`UserOp`、`userBinaryOp` 删除。`opCallOf` 与站点都在 `checkDeclRules` 的同一个闭包里（与 `userOpFor` 现在的位置相同），能读 `ctx` 与 `instUndet`。

### 3.4 成员调用签名 `memberCallSig` / `boundMemberSig`（方法调用行为不变；`m3`、`m4`、`m5`）

```ts
// 选中提供者之后：impl 约束（E0515）→ impl 形参代入 → Self 代入 → 方法级类型形参实例化 → 注解 → fullRet
memberCallSig(
  sel: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> },
  recv: { ty: TypeExpr; noteTy?: TypeExpr | null },       // ty 已规范化（剥 heap / borrow、展开别名）；noteTy 只给 noteCall 的 recvTy 回退（现 bt ?? bt0）
  call: {
    node: CallExpr | null;                                // null：算符调用，不写 noteCall
    typeArgs: readonly TypeExpr[] | undefined;
    argTys: () => readonly (TypeExpr | null)[];           // 惰性：只在 m.typeParams.length > 0 时求（现 :3581）
    expected: TypeExpr | null;
  },
  span: SourceSpan,
  report: boolean,                                        // false：只判不报，约束不满足返回 null（附录 C `C-m1`）
): { fn: FnDecl; params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null
```

- **抽取范围：** `:3558`～`:3601` 原样搬进函数体。`E0515` 文案与 `instantiateSig` 标签里的接收者名，在函数内由 `nomName(recv.ty)` 生成。这正是现在 `recvKey` 的来源（`:3438`：`recvKey = nomName(bt)`，`bt` 已规范化），所以方法调用的文案也不变；`impact_scan` 本来就只比“文件:行:列 码”。
- **`argTys` 惰性（`m3`）：** 现在只有 `m.typeParams.length > 0` 时才对实参 `synth`（`:3581`）。改成预先算好的数组，会让每个方法调用多 `synth` 一遍实参，诊断入列的先后可能变化，第 1 段零差异就有风险。改成闭包后，求值时机与现在相同。
- **`instUndet`：** 模块级 `let`（`:3170`），由 `instantiateSig` 在 `effect` 里写（`:3309`）。`memberCallSig` 定义在同一个闭包内，读写仍在同一函数的相邻位置，侧信道指标 `K` 不增。
- **`report` 参数（附录 C `C-m1`）：** 签名再加 `report: boolean`（方法调用与 `opCallOf` 的普通调用为 `true`）。为 `false` 时 `implBoundFailures` 有结果就返回 `null`（“约束不满足”），不调 `diag`、不调 `noteCall`；约束判定仍是同一处。
- **`node === null`：** 不写 `noteCall`。算符节点现在本来也没有 `callInst`，`mergeArgs`（`:1695`）与 `recvDicts` 冲突检查（`:1697`）都不受影响。
- **`fullRet`（`m4`）：** 返回统一经 `fullRet` 包装：带 `! E` 的给 `TypeResult`，`ret === null` 给 `void`。算符站点不再手写 `TypeResult` 包装（`:5036`、`:5053`、`:5083`、`:5208` 四处删除）。`[]=` 的提供者返回 `void`，`[]=` 站点**不读** `ret`。
- **`boundMemberSig(fn, recv)`：** 类型形参接收者的约束成员，只代入 `Self`，与现在 `userOpFor` 的 `:7047` 相同；方法侧 `findTraitBoundMethod` 的签名构造同样改调它。

### 3.5 站点改写规则（`M2`、`M4`、`m11`、`D179`）

每个站点只调一次 `opCallOf`，按分类处理。下表“synth”列是定型，“checkRulesAt / stmtCheck”列是报码与实参判定。

| 站点 | synth（定型） | checkRulesAt / stmtCheck（报码） |
| :--- | :--- | :--- |
| 二元 `a op b` | `user` → `ret`；`declBad` → `OPAQUE`；`missing` → `null`；其余走现有内建定型 | **先** `opCallOf`。`user` → 左操作数 `checkRules`，右操作数按实参判定（§3.9），**返回**；`declBad` → 两侧 `checkRules(…, null)`，返回；`missing` → 报 `E0339`，两侧 `checkRules(…, null)`，返回；`tpOk` / `builtin` / `opaque` 才进入切片拼接拦截、`checkBinaryCompat`、`TEMP(D169 / D172)`、比较的 `satisfiesTrait`（**关闭 `D179`**：切片拦截移到 `opCallOf` 之后）。**用户算符命中时不写 `inst.binop`**（`:7836`、`:7863`、`:7891` 都在内建路径，`user` 已提前返回；防线 8，`m11`） |
| 一元 `-a` / `~a` | `unaryOpType(ot, op)`，见下 | `unaryOpType` 为 `null` 且操作数类型已知 → 报 `E0339`（文案取自分类）；回填见下 |
| 一元 `!a` | 删掉 `:5030`～`:5041` 的用户算符分支，恒为 `bool` | 不变（`D183` 不在本卡，附录 B.5） |
| 下标读 `a[i]`（`synth`、`checkRulesAt`、`lvalueType`） | 同二元 | `user` → 下标按实参判定；`missing` → `E0339`；其余走现有内建规则 |
| 下标写 `a[i] = v` | — | 同上，下标与值按实参判定；不读 `ret` |
| 复合赋值 `a op= v` | — | `user` 时三条：`own self` → `E0211`（不变）；**返回判定改为 `!compat(lt, call.ret) ‖ ret 带 ! E` → `E0339`**（`M4`，见下）；右值按实参判定。`missing` → `E0339`；`tpOk` / `builtin` 走现有内建规则 |
| `candidateSupports*` | — | 删除，由 `opCallOf` 第 5 步的 `candOk` 取代（§3.6） |
| `checkBinaryCompat` `:7396`、`:7397` | — | 删除 |

**一元的单一谓词（`M2`）：** `synth` 与 `checkRulesAt` 共用一个函数，不再各写一份判断：

```ts
// null = 该操作数不支持这个一元算符（失败关闭）
function unaryOpType(ot: TypeExpr, op: "-" | "~", span): TypeExpr | null {
  const r = opCallOf(ot, op, 1, span);
  switch (r.k) {
    case "user": return r.ret;
    case "declBad": return OPAQUE;
    case "missing": return null;
    case "tpOk": case "opaque": return ot;
    case "builtin": return builtinUnaryOk(r.recv, op) ? ot : null; // 现 :7640～:7643 与 :7649 的内建判定，按展开别名后的类型
  }
}
```

- `checkRulesAt` 报 `E0339` 的条件就是 `unaryOpType(...) === null`，`synth` 返回的也就是它，两边不可能不一致。`r05`（别名）与 `a1` 走同一条路。
- **回填（`:7654`～`:7658`）：** `e.ty` 未写时，`!` 写 `bool`；`-` / `~` 写 `unaryOpType(...)`（命中用户算符时就是 `ret`）；为 `null` 时**不回填**。此时一定已报 `E0339`（同一谓词），覆盖断言（`ty_coverage.ts:55`～`:59`）只在零错误时检查，不受影响；万一将来有人让两边分叉，零错误而 `ty` 缺失会被覆盖断言抓到。
- **“`synth` 回退成操作数类型”这一半怎么守（附录 A.7 第 2 刀）：** 靠用例 `v19` 的形态：`val c: i64 = -a`（`a: W<bool>`，只有 `impl W<i64>` 的 `-`）。修复后 `synth` 给 `null`，只报 `E0339`；如果 `synth` 回退成 `W<bool>`，赋值处会多出 `E0345`（现状正是如此，见 §1.3）。语料 `run` 模式要求“给出且只给出 expect”（`compiler/tools/spec_corpus.ts:12`），所以这一刀会红（§7.3 第 ② 刀 b）。

**`op=` 的返回判定（`M4`，二选一取“赋值兼容”）：** `retOk = !opFn.ret?.error && compat(lt, call.ret)`，`lt` 是左值类型。理由：

1. core/02 §3.1 第 7 条把 `lv op= rhs` 定义为 `val __new: T = (*p).<op_method>(rhs)` 再写回，判定对象就是“返回值进 `T` 位置”，即 `val` 标注初值的兼容判定。用 `compat` 是照规范的脱糖判，不另造一个比较。
2. `compat` 已处理别名（深展开）与用户名义实例的不变性：`W<i64>` 不进 `W<bool>`（`r04b` 的 `a = a + b` 报 `E0345` 即此判定），返回别名 `WI` 与 `W<i64>` 相容（修 `v11` 误拒）。若改用身份键 `keyOf` 相等，就得另写一套深展开别名的规范化，等于新增一个比较口径。
3. 用户名义类型之间没有拓宽，`T?`、`heap T` 都不进 `T`，所以 `compat` 与“返回类型为 `T`”在用户类型上等价，不会放宽。

码仍报 `E0339`，文案不变（现有“返回非可失败的 `Self`”）。`! E` 一条保持现状；`D187` 落地后它由声明处 `E0112` 先拦（§3.7）。

### 3.6 类型集候选保留完整类型（`M5`）

**表示：** `computeCandidateSet` 的结果由 `ReadonlySet<string>`（类型头名）改为

```ts
type CandSet = ReadonlyMap<string, TypeExpr>; // 键：规范化后候选的 keyOf（对应 next/01 §3.3 第 429 行的 CanonicalTypeKey）；值：完整类型
const candHeads = (cs: CandSet): ReadonlySet<string> => new Set([...cs.values()].map(typeHeadName));
```

- `unionBounds` 的成员存 `expandTypeAlias(ub) ?? ub`（`:2517` 的 `resolved`）；类型集别名（`idx.typeSets`，成员是字符串）存 `TypeName [m]`，内建标量没有实参，与现在等价；与类型集求交（`:2531`）按 `candHeads` 过滤，结果与现在相同。
- `candHeads(cs)` 与现在的 `Set<string>` 逐元素相同（同名不同实参的候选在键上分开，在 `candHeads` 上合并，与现在的去重一致）。

**消费方（查清“只有名字”这一表示的全部依赖，`grep` `typeParamSets`、`computeCandidateSet`、`extractCandidateSets`、`satisfiesCandidateSet`）：**

| 消费方 | 位置 | 本卡怎么改 |
| :--- | :--- | :--- |
| 算符：一元 / 二元 / 比较 / `op=` 的候选判定 | `:7633`、`:7746`、`:7768`、`:8809`（经 `:5952`、`:5959`） | **第 2 段改**：`opCallOf` 第 5 步对每个候选的**完整类型**调 `candOk`（关闭 `r08c`、`v05`；守住 `r08d`、`v07`） |
| 类型形参的 `satisfiesTrait` 分支、trait 过滤 | `:2339`～`:2345`、`:2538`～`:2545`（按名重建 `:2341`、`:2542`） | 第 1 段机械改成遍历 `candHeads`，**语义不变**；两处加 `// TEMP(D189)` 注释（性质见下方 `C-m2` 一段） |
| 实参准入 `satisfiesCandidateSet` | `:2570`～`:2587`（调用 `:2613`、`:2812`、`:3288`、`:7975`、`:8182`、`:8900`、`:8901`、`:8942`、`:8975`） | 同上，用 `candHeads`；加 `TEMP(D189)` |
| 方法 / 关联函数 / 关联常量 / 字段 | `:3510`～`:3530`、`:3670`～`:3680`、`:4003`～`:4010`、`:4026`～`:4033`、`:4131`～`:4136`、`:4193`～`:4200`、`:4244`～`:4250`、`:4615`～`:4622`、`:5140`～`:5150` | 同上，用 `candHeads`；`:4004` 加 `TEMP(D189)` |
| 右操作数整数候选 | `:7850`～`:7856` | 同上，用 `candHeads` |

**三处 `TEMP(D189)` 的性质（附录 C `C-m2`）：** 它们是给既有缺陷 `D189` 做的定位标记，代码行为不变，不是本卡新增的补丁；**不另登记临时措施编号**，由 `D189` 单在修复时退役（删去标记）。

**`:2542` 等非算符消费方不并入，另登记 `D189`**（`v01`～`v04` 实测，含一处接受后 `illtyped` 的 `v04`）。理由见附录 B.4：它们是方法、trait 满足、实参准入的判定，不是算符调用；并入会让第 2 段的 `impact_scan` 混进与算符无关的新增接受 / 拒绝，无法逐条归因。第 1 段换好表示后，`D189` 只剩逐个消费方从 `candHeads` 换成完整类型，代价很小。

### 3.7 签名形态只有一个谓词（`R5`、`m6`，以及与 `D187` 的先后）

把 `validateOperatorMethod`（`:9081`～`:9153`）里判“签名形态”的部分（白名单之后、`validSig` 之前后的判断）抽成纯函数：

```ts
// 空数组 = 形态合法；每项是一条 E0112 文案
function operatorShapeErrors(m: FnDecl, selfT: TypeExpr | null, ownerName: string): readonly string[]
```

- 声明处 `validateOperatorMethod` 对每条报 `E0112`（文案不变）；`opCallOf` 第 4 步用同一函数判 `declBad`。两边由一个定义给出，不存在“声明处没报、调用点却当非法”的情况。
- **新增一条（`R5` 取 A，关闭 `D184`）：** `m.typeParams.length > 0` → “`@operator("op")` 方法不能带方法级类型形参（算符调用点没有写类型实参的位置，next/01 §1.2 第 3 条的签名形态）”。`r03` 由“接受、`jrt` 报 `illtyped`”变为声明处 `E0112`，调用点 `a + true` 不叠报。
- **内部断言：** `opCallOf` 命中的提供者若 `typeParams.length > 0` 而 `operatorShapeErrors` 为空，说明谓词被改坏，抛内部错误（不让它带着缺字典的签名继续定型）。
- **防线 4 的旧写法删除：** “形参个数 ≠ 站点元数”不可达（`opCands` 键含 `m.params.length`，`:889`）。
- **`E0317` 的 `seenOps` 不在谓词里**：它是同一 impl 内的重复判定，留在 `validateOperatorMethod`。
- **与 `D187`（`R7`，另开单）的先后：** 本卡删掉的是各站点手写的 `TypeResult` 包装（§3.4），包装改由 `memberCallSig` 的 `fullRet` 统一给出，行为不变，**两单没有先后约束**。建议 `D187` 排在本卡之后：那时它只需在 `operatorShapeErrors` 里加“返回带 `! E`”一条，`opCallOf` 自动把这类提供者判为 `declBad`；`op=` 的 `!opFn.ret?.error` 一条随之不可达，由 `D187` 单删除。若 `D187` 先做，它要在 `validateOperatorMethod` 里加，本卡抽谓词时一起搬进去。

### 3.8 `R6` 的规范措辞草案（本卡只写草案，编码任务按规范变更 SOP 与代码同批切换）

**next/01 §1.2 第 3 条第 90 行**，把“`@operator` 仅允许附着在 `impl` 块内的 `FnDecl` 上，”改为：

> `@operator` 仅允许附着在 `impl` 块或 `trait` 块内的 `FnDecl` 上：`trait` 中带默认体的 `@operator` 成员与普通默认方法一样，经 `impl Trait for τ` 织入后作为 `τ` 的算符提供者（提供者次序与重叠判定按 §1.5 IT-4），不带体的作为约束 `T: Trait` 下可用的算符（§3.3）；

其余部分（14 项白名单、签名形态、报码）不变。

**next/01 §1.2 规则 1（第 83 行，附录 C `C-M1`）**，在“若用户为名义类型 `T` 显式编写了 `impl Eq for T`（或 `@operator("==")`）”之后补“（含经 `trait` 默认体织入的 `@operator("==")`）”，写明织入的默认体同样关闭自动 `Hash`。这是 `R6` 的直接推论：默认体 `==` 进统一登记后写 `explicitEq`（§3.1 第 3 条），`Hash` 的自动合成判定（`:2394`、`:2424`）随之不再成立。

**受影响的规范与登记位置：**

| 位置 | 现文 | 改动 |
| :--- | :--- | :--- |
| next/01 第 90 行 | 见上 | 按草案改 |
| next/01 第 82 行（相等比较桥接） | “在 `impl T` 中编写 `@operator("==")` ……与显式编写 `impl Eq for T` 语义完全等价” | 补一句：经 trait 默认体织入的 `@operator("==")` 同样等价（`v18` 现在检查侧按自动合成判 `Eq`、`jrt` 调默认体，`R6` 后两侧一致） |
| next/01 第 83 行（§1.2 规则 1，附录 C `C-M1`） | “若用户为名义类型 `T` 显式编写了 `impl Eq for T`（或 `@operator("==")`），编译器**停止为 `T` 自动合成 `Hash`**” | 按上文补“含经 `trait` 默认体织入的 `@operator("==")`”（`q1` 由接受变为 `E0515`，与 `q1b` 同判） |
| next/01 第 75 行、第 237 行（IT-8） | “显式写了 `impl Eq for H<…>`（或 `@operator("==")`）” | 不改字；“显式写了 `@operator("==")`”按新第 90 行含织入的默认体，在第 90 行草案里已写明提供者口径 |
| next/09 第 28 行 `@operator` 登记 | 附着位置 `FnDecl`；说明“把 `impl` 中的方法绑定到运算符” | 说明改为“把 `impl` 或 `trait` 中的方法绑定到运算符”（附着位置一栏不变） |
| next/08 `E0112`（第 50 行）、`E0339`（第 115 行）、`E0317` | — | 不改：报码与触发条件不变 |
| `proposal/operators_and_overloading_proposal.md` 第 104 行 | 提案原文 | 不改：提案是历史记录，现行口径以规范卷为准 |

### 3.9 实参判定只有一处（同 v1 §3.4）

从 `CallExpr` 分支 `:8031`～`:8043` 抽出 `checkArgs(params, args, env, label)`（含 `nullArgTypeParamHint` 与 `check`），`CallExpr` 与 4 个算符实参站点（二元右操作数 `:7739`、`[]` 下标 `:8337`、`[]=` 下标与值 `:8751` / `:8752`、`op=` 右值 `:8801`）共用。现在这 4 处各自直接调 `check`，判定相同，标签文案与提示各写一份。

### 3.10 下游：本卡不改（`R2` 取 A）

检查器以外还有三处各自选算符提供者（路径按附录 A `m8` 更正）：

- `compiler/src/verify/borrow_cfg/types.ts:746` 的 `selectOperator`，按 `CoreType` 匹配；`operators` 表在 `borrow_cfg/build.ts:1108`～`:1114` 建，默认体在 `:1324` 织入；所有权检查 `compiler/src/verify/ownership_checker.ts:1138`、`:1168`、`:1201`、`:3486`、`:3498` 使用；
- 后端 `compiler/src/backend/js/gen.ts:1245`～`:1252` 的 `rt.defineOperator` 下发 impl 画像，`:3031` 读 `inst.binop`；
- `compiler/runtime/jrt.ts:636` `defineOperator`，`:2615` 起 `binop` / `unop` / 下标，运行期按接收者值选 impl。

按 `R2` 取 A 要另登记的台账（“算符调用没有 `implId` 注解”），一并写明附录 A.5 的三处口径差异：(a) `autoDeref` 剥可空与 `borrow`，检查器只剥 `heap`（P-28 规定的分歧，被拒程序不进下游）；(b) 默认体算符——**`R6` 后消除**；(c) `effect_inferencer` 按 `拥有者.算符` 取并集（过近似）。该台账由编码任务第 2 段登记。

## 4. 流水线逐阶段核对（SOP §4.2 第 2 项，对照 [架构图纸](../../rules/compiler_architecture_guide.md) §1）

| 阶段 | 涉及算符的消费方 | 本卡是否改动 | 平行表 / 裸名表 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | 解析 `@operator` 属性；白名单与签名形态在检查器 `validateOperatorMethod`（`decl_check.ts:9081`）判 `E0112` / `E0317` | 否（形态判定抽成 `operatorShapeErrors` 在阶段 3a 内） | 无 |
| 2. Core 去糖与名字解析 | `core/lower.ts` 不改写算符；`resolver.ts` 不涉及算符 | 否 | 无 |
| 3a. `decl_check` | §1.2 全部位置 | **是** | 删 `idx.operators`（裸名）与只写不读的 `idx.impls["Eq"]`；`opCands` 与 `memberCands` 由同一段登记；两份选择合成 `pickProvider`；候选集改存完整类型 |
| 3b. `borrow_cfg` / 所有权检查 | `compiler/src/verify/borrow_cfg/build.ts:1108`～`:1114` 建 `operators` 表、`:1324` 织入默认体；`compiler/src/verify/borrow_cfg/types.ts:746` `selectOperator`；`compiler/src/verify/ownership_checker.ts` 的 5 个调用点 | 否（`R2`-A） | 按 `CoreType` 的另一份选择，属于现有架构（方法同样有 `selectMethod`）。`R6` 后与检查器的提供者口径一致（默认体都算） |
| 3c. `bounds_prover` | 不涉及算符 | 否 | 无 |
| 3d. `effect_inferencer` | `compiler/src/verify/effect_inferencer.ts:182` `extractOperatorSymbol`；`:325` 按 `拥有者.算符` 并入调用图；`:343`～`:349` 已登记 trait 默认体的算符 | 否 | 裸名并集（过近似，偏保守），只影响效果推导精度，不影响类型健全 |
| 4. 后端 / `jrt` | `compiler/src/backend/js/gen.ts:1245`～`:1252`、`:2976`、`:3031`（读 `inst.binop`）；`compiler/runtime/jrt.ts:636`、`:2615` 起 | 否（`R2`-A） | 运行期按值选择，见 §3.10；`inst.binop` 只在内建路径写（防线 8） |

**新增拒绝对下游的影响：** checked 模式下被检查器拒绝的程序不进后端。本卡的新增拒绝（§5）不会让任何程序新进入下游。新增接受只有三类：`D179`（`k1`）、`D185` 的反方向（`v11`）、`R6` 的默认体算符（`r01`、`v14`、`v15`）。它们在 `--unchecked` 下 `jrt` 都已跑通（`k1` `pass = 0`、`v11` `pass = 8`、`r01` `pass = 7`、`v14` `pass = 9`、`v15` `pass = 5`），所有权检查侧也已有对应的选择（默认体由 `build.ts:1324` 织入），没有新的下游通道。

**约束不满足时两个选择入口会不会选到不同 impl：** 两边都只按目标模式选、不看约束；“任何实例至多匹配一个提供者”依赖 IT-4(c) 的唯一性。附录 A.5 当时以 `r02` 为证，但 `r02` 的两个算符恰好同名，报的是成员名重叠；不同名时没有判定（`v16` 接受，`D188`）。两边在 `v16`、`v16c` 上都取先声明的那个，没有观察到选错，但这是巧合而不是保证，所以提出 `R9`。

**结论：** 改完后检查器内只剩一条提供者登记规则、一个选择函数（`pickProvider`）、一个算符入口（`opCallOf`）、一个成员调用签名（`memberCallSig`）、一个签名形态谓词（`operatorShapeErrors`）；不新增表，删除 `idx.operators`。预期补丁指标 `T`、`W`、`F`、`K` 不增；`S`（按形状分派的行）因删掉站点内重复的“剥 `heap` + 选提供者 + 包装 `TypeResult`”而净减（目标值，待实测）。

## 5. 影响面（SOP §4.2 第 3 项）

**AST：** `R2` 取 A，本卡**不给任何 AST 节点加字段**，不改节点构造。同类节点的全仓构造触点（`grep 'kind: "BinaryExpr"\|kind: "UnaryExpr"\|kind: "IndexExpr"'`）备查：`compiler/src/frontend/rd_parser.ts:777`、`compiler/src/syntax/errors_propagation/index.ts:49`、`:62`、`:65`、`compiler/src/syntax/feature.ts:143`、`compiler/src/syntax/expr_core/index.ts:76`、`:228`。

**内部数据结构：** `DeclIndex.operators` 与 `OperatorInfo` 删除；候选集类型 `ReadonlySet<string>` → `CandSet`（`typeParamSets`、`extractCandidateSets`、`satisfiesCandidateSet` 的签名随之改）。只在 `decl_check.ts` 内，不跨文件。

**规范与登记：** `R6` 的措辞（§3.8 表）；`R3` 的常驻矩阵加进 `regress` 时同步 `docs/design/specs/tests/regression_catalog.md`。诊断码不新增、不改登记。

**预期判定变化（第 2 段的 `impact_scan` 只许出现这些；第 1 段必须零差异）：**

| 变化 | 写法 | 现状（`cf6622ba`） | 新结论 | 台账 / 依据 |
| :--- | :--- | :--- | :--- | :--- |
| 新增拒绝 | 约束不满足的 impl 上的二元 / 一元 / `[]` / `[]=` / `op=`（`h1`、`b2`～`b4`） | 接受 | `E0515`（与方法调用同一处报） | `D180` |
| 新增拒绝 | 一元算符用在无匹配 impl 的实例上（`a1`）、别名接收者（`r05`） | 接受 | `E0339` | `D181` |
| 诊断变化 | `v19`：`val c: i64 = -a` | `E0345` | 只报 `E0339` | `D181`（`synth` 不再回退） |
| 新增拒绝 | 类型集候选的错实例：二元（`r08c`）、一元（`v05`） | 接受 | `E0339` | `D181` |
| 新增拒绝 | 带方法级类型形参的 `@operator`（`r03`） | 接受 | 声明处 `E0112`（调用点不叠报） | `D184`、`R5` |
| 新增拒绝 | `op=` 返回错实例（`r04`、别名接收者 `v09`） | 接受 | `E0339` | `D185` |
| 新增接受 | `op=` 返回别名写法的同一实例（`v11`） | `E0339` | 接受，`jrt` `pass = 8` | `D185` |
| 新增接受 | 用户 `+` 的形参是 `[]T`，右操作数是切片（`k1`）；`[]T + []T` 仍 `E0339` | `E0339` | 接受 | `D179` |
| 新增接受 | trait 默认体的二元 / 一元 / 下标算符（`r01`、`v14`、`v15`） | `E0345`、`E0339` | 接受，`jrt` 分别 `pass = 7`、`9`、`5` | `D186`、`R6` |
| 诊断变化 | 默认体算符、impl 约束不满足（`v13`） | `E0345`、`E0339` | `E0515` | `D186` + `D180` |
| 新增拒绝（附录 C `C-M1`） | trait 默认体的 `@operator("==")` 使类型不再自动满足 `Hash`：`q1`（`impl EqT for S {}`，`need<K: Hash>(s)`） | 接受 | `E0515`，与固有 `@operator("==")` 的 `q1b` 同判 | `D186`、`R6`；next/01 §1.2 规则 1（第 83 行） |
| 诊断变化（附录 C `C-m1`） | 类型集候选的 impl 约束不满足：`q2`（`fn h<T: W<bool> \| W<i64>>` 里 `val c: i64 = a + b`） | `E0345` | 只报 `E0339` | `D181`（`M5`）；`candOk` 只判不报 |
| 新增拒绝（`R9` 取 A 时） | 可合一目标上同一 `(算符, 元数)` 的两个提供者，方法名不同（`v16`、`v17`） | 接受 | `E0317` | `D188` |
| **不变（守卫）** | 类型集候选是正确的泛型实例：`r08`、`r08d`（`pass = 4`）、`v07`（`==`，`pass = 1`）；`op=` 返回同实例 `v10`（`pass = 9`）；impl 覆写默认体 `v12`（`pass = 3`）；`c1`～`c3`；`r06`（`E0339`）、`r10`、`r12`（`pass = -3`）；`v18`（接受、`pass = 1`，`Eq` 来源由自动合成变为默认体 `==`） | — | — | `M5` 等 |
| **不变** | 其余全部，含 `library/`、`benchmarks/`、既有语料、历次验收探针；`D189` 的 `v01`～`v04`（不在本卡） | — | — | — |

## 6. 必做失败关闭防线清单（SOP §4.2 第 4 项）

G4 时日志逐号填 `文件:行号`。

1. **用户名义类型无提供者：** `opCallOf` 对**展开别名后**是 `struct` / `enum` 的接收者、非比较算符、无提供者，一律给 `missing`；五类站点见 `missing` 一律报 `E0339`，`synth` 一律给 `null`，不回退成操作数类型。一元站点的 `synth` 与 `checkRulesAt` 共用 `unaryOpType`；回填只在非 `null` 时写（§3.5）。
2. **接收者不是 `TypeName`**（数组、元组、可空、`handle`、`borrow`、切片……）：`builtin`，交内建规则；内建不支持时由 `TEMP(D169 / D172)` / `builtinLacksBinaryOp` 报 `E0339`（附录 A `r13` / `r14`：`impl []i64`、`impl [2]i64` 解析即报 `E0105`，用户算符的接收者只能是 `TypeName`）。
3. **提供者命中但 impl 约束不满足：** 在 `memberCallSig` 内报 `E0515`，签名照常用于定型（与方法调用一致），不因报错改走内建分支叠报。
4. **提供者签名形态非法**（含 `R5` 的方法级类型形参）：`operatorShapeErrors` 非空 → `declBad`，声明处已报 `E0112`，站点不叠报、类型取 `OPAQUE`；命中的提供者带类型形参而谓词为空 → 内部断言。
5. **类型形参接收者：** 只在 `opCallOf` 第 5、6 步判；比较算符交 `judge`；未解析 trait 约束维持现状不报，这是有文档的例外，不扩大。
6. **`op=`：** `own self` → `E0211`；返回 `!compat(lt, ret)` 或带 `! E` → `E0339`。
7. **删表与单入口核查（`grep`，多出任何一处，评审按补丁退回）：**
   - `grep -n "idx.operators\|OperatorInfo" compiler/src` 为 0；
   - `grep -n "userOpFor\|userBinaryOp\|UserOp\b\|selectOpProvider\|selectMemberProvider" compiler/src` 为 0；
   - `findTraitBoundOperator(` 只出现在 `opCallOf` 内；
   - `idx.opCands` 只出现在统一登记处与 `pickProvider`；
   - `pickProvider(` 的调用点只有：`opCallOf`、`sigOf` 成员分支、三处成员存在性判定（现 `:4049`、`:4163`、`:4265`）、`explicitEqFor`、`satisfiesTrait` 的 `Eq` 分支；
   - `idx.explicitEq.add` 只出现在统一登记处与 `impl Eq for` 写入（现 `:731`）；`idx.explicitEq` 的读处保留（IT-8）；
   - 候选按名重建 `{ kind: "TypeName", path: [c…], segArgs: [[]]` 只剩带 `TEMP(D189)` 注释的三处（现 `:2341`、`:2542`、`:4004`）。
8. **内建拦截顺序与注解：** 二元 `checkRulesAt` 中，切片拼接拦截、`checkBinaryCompat`、`TEMP(D169 / D172)` 只在 `opCallOf` 给出 `tpOk` / `builtin` / `opaque` 之后执行；**用户算符命中（`user` / `declBad`）的 `BinaryExpr` 不得带 `inst.binop` 注解**（`gen.ts:3031` 见到 `binop` 就按内建宽度发射）。
9. **候选集：** 算符的候选判定只经 `candOk`，用候选的完整类型调 `opCallOf`；不得从 `candHeads` 重建类型。
10. **登记口径：** `opCands` 与 `memberCands` 由同一个提供者列表写入；默认体进 `opCands` 时带 `viaDefault: true`，`pickProvider` 的非默认优先保证 impl 写出的算符覆盖默认体（`v12`）。

## 7. 用例与门禁

### 7.1 先红用例（G2）

| 组 | 用例（语料 `run` 模式，“给出且只给出 expect”） | 期望 | 现状 |
| :--- | :--- | :--- | :--- |
| `D180` | 二元、一元、`[]`、`[]=`、`op=` 各一条约束不满足（`h1`、`b2`～`b4` 形态 + `[]=`） | `E0515` | 接受（红） |
| `D180` 正例 | 约束满足，断言具体值 | 接受 | 接受 |
| `D181` | `-`、`~` 用在无匹配 impl 的实例上（`a1` 形态）；别名接收者（`r05`）；类型集候选一元（`v05`）、二元（`r08c`） | `E0339` | 接受（红） |
| `D181` 守卫 | `v19`（错实例写进 `i64` 位置） | **只有** `E0339` | `E0345`（红） |
| `D179` | 形参 `[]i64` 的正例（断言具体值）；守卫 `[]T + []T` | 接受 / `E0339` | `E0339`（红）/ `E0339` |
| `D184` | `r03` | 声明处 `E0112`（仅此一条） | 接受（红） |
| `D185` | `r04`、`v09`；对照 `r04b`（`a = a + b`）保持 `E0345` | `E0339` / `E0345` | 接受（红）/ `E0345` |
| `D185` 正例 | `v10`、`v11` | 接受，断言 `9`、`8` | `v11` `E0339`（红） |
| `D186` | `r01`、`v14`、`v15` 正例；`v12` 覆写正例；`v13` | 接受（断言 `7`、`9`、`5`、`3`）/ `E0515` | `r01`、`v13`～`v15` 红 |
| `C-M1` | `q1`；对照 `q1b` | `E0515` / `E0515` | 接受（红）/ `E0515` |
| `C-m1` | `q2` | **只有** `E0339` | `E0345`（红） |
| `M5` 守卫 | `r08`、`r08d`（断言 `4`）、`v07`（`==`） | 接受 | 接受 |
| `R9` 取 A 时 | `v16`、`v17` | `E0317` | 接受（红） |

### 7.2 成对同构矩阵（`R3` 取 A：`tools/op_method_parity.ts`，加入 `regress`）

按“站点（二元 / 一元 / `[]` / `[]=` / `op=`）× 形态”生成每一格的两个版本：算符写法，以及同签名的方法调用写法（`a.add2(b)`；`op=` 的对照写成 `a = a.add2(b)`）。断言两版的接受 / 拒绝结论与报码一致，**预期分歧表里的格子除外**：这些格子按表断言“不同”，并断言各自的码。

**同构格（断言一致）的形态维度：** 错实例；约束不满足；实参类型不符；`null` 进可空形参；别名接收者（含一元，`r05`）；部分具体 impl；形参名交叉；嵌套泛型；调用方类型形参；`T?` / `Result` 返回进非可空位置（`[]` 返回 `i64?` 进 `i64`，两边都 `E0345`）；trait 约束里的算符（类型形参接收者，有 / 无该算符，`r12`）；`==` / `!=` 错实例（`r06`）与 IT-8“任一实例显式 `==`，全族不再自动合成”；trait 默认体提供者（`r01` / `r01m`，`R6` 后同构）；默认体 + 约束不满足（`v13`）；`op=` 返回实例（`r04` 对 `a = a.add2(b)`，`v11`）。

**不生成的格：** 方法级类型形参（`R5` 后声明处即拒，算符侧没有可比的调用）；`! E` 返回（`R7`，声明处拒，归 `D187`）；类型集候选（`r08*`、`v05`、`v07`：没有方法对照，单列语料，见 §7.1）。

**预期分歧表（每格引规范条文；工具按表断言“不同”）：**

| 格 | 算符写法 | 方法写法 | 规范依据 |
| :--- | :--- | :--- | :--- |
| `own self` 接收者、调用点不写 `own`（`r11s` / `r11sm`） | `a + b` 报 `E0211` | `a.add2(b)` 接受 | 方法接收者 `own self` 按值移入，调用点不写 `own`（core/02 §2.5 第 3 条，第 121～125 行的表）；算符操作数不是接收者，按实参位：“漏写仍报 `E0211`”（core/02 §2.1 第 46 行）；`op=` 同理，core/02 §3.1 第 7 条（第 187 行）“须显式写 `lv = (own lv) op rhs`” |
| `own self`、写 `own a + b` 后再用 `a`（`r11o` / `r11m`） | 第二次使用报 `E0201` | 同 | **同构格**（两边都 `E0201`），列在这里是为了和上一格对照 |
| `heap T` 接收者 | `E0216` | 接受（自动脱壳） | core/02 §2.3 第 107 行“唯一例外：方法接收者——`p.method()` 允许在调用点自动脱壳一层……普通参数（含自由函数、闭包实参）无任何例外”；P-28 §1.1 实测 `14a`。P-28 / `S2.2b` 落地 `*p` 后算符侧写 `*p + b`，本格不变 |
| `borrow T` 接收者（`r07` / `r07m`） | `E0345`、`E0339` | 接受 | core/02 §2.5 第 7 条（第 132 行）“`borrow T` 透明投射 `T` 的字段读取与 `self` 方法调用”，只对方法；P-28 §1.1 实测 `14b` |

### 7.3 撤回变异（G4，每刀独立，写明预期变红的用例）

1. **`memberCallSig` 去掉 `implBoundFailures`：** `D180` 五条 `E0515` 用例、方法调用的 `E0515` 既有语料、`v13` 同时变红（证明两者共用一处）。
2. **a. 一元存在性恒真**（`unaryOpType` 的 `missing` 分支改回返回 `ot` 且不报）：`D181` 的 `a1`、`r05`、`v05` 形态用例变红。**b. 只让 `synth` 回退成操作数类型**（`checkRulesAt` 照报 `E0339`）：`v19` 变红（多出 `E0345`）。
3. **切片拼接拦截移回 `opCallOf` 之前：** `D179` 正例变红。
4. **`memberCallSig` 不代入 impl 形参：** `D176` 语料 `E0345-N250`～`N268` 变红。
5. **`candOk` 改回按候选名重建 `TypeName`：** `r08d` 守卫变红（误拒）；**`candOk` 改回查头名**（用 `candHeads` 与 `opCands` 的桶键判有无）：`r08c`、`v05` 变红。
6. **`op=` 返回判定改回 `nomName(ret) === tname`：** `r04`、`v09`、`v11` 变红。
7. **`opCallOf` 第 2 步不展开别名**（只剥 `heap`）：`r05` 变红。
8. **用户算符命中后不返回、落进内建路径**（删去二元 `checkRulesAt` `user` 分支的 `return`）：右操作数又进 `checkBinaryCompat`，预期 `D177` 的正例（`E0345-P75`～`P77` 中 `null` 进可空形参的那条）变红。至于“命中后写了 `inst.binop`”：三处写入（`:7836`、`:7863`、`:7891`）都以 `scalarOf(…) !== null` 为条件，用户算符的接收者是名义类型，现有用例里 `scalarOf` 都是 `null`，这一形态在语料层构造不出来，由防线 8 在代码审查里核对（`binop` 写入只在 `user` / `declBad` 返回之后）。
9. **统一登记不收默认体**（`opCands` 只写 `viaDefault: false`）：`r01`、`v14`、`v15` 正例与 `v13` 变红；`R9` 取 A 时 `v17` 也变红。

## 8. 提交与派单

编码一张单，交 `claude-code`（默认），分三段提交，每段单独过门禁：

**第 1 段：抽取与换表示，行为不变**

- 内容：`pickProvider`（`selectMemberProvider` / `selectOpProvider` 合一，`opCands` 仍按旧口径登记）；`memberCallSig`、`boundMemberSig`、`checkArgs` 抽出，方法调用与 `CallExpr` 改用；`operatorShapeErrors` 抽出（只抽不加条）；候选集改为 `CandSet`，全部消费方机械改用 `candHeads`，`:2341`、`:2542`、`:4004` 标 `TEMP(D189)`。
- 先红格：无（行为不变）。
- 门禁：`regress` 38 / 38；`impact_scan` 对基准**零差异**（四类都为 0，含“其他诊断变化”）。
- 撤回变异：不适用（无行为变化）；以 `impact_scan` 零差异代替。
- `patch_census` 预期：`T`、`W`、`K` 不增；`F` 不增（两个选择函数合一，`-1`）；`S` 不增（目标值，待实测）。`R` 列可能因三处 `TEMP(D189)` 注释增加（至多 +3），这是给既有缺陷的标记，不另登记临时措施（附录 C `C-m2`）。

**第 2 段：算符统一（关闭 `D179`、`D180`、`D181` 含三个变体、`D184`、`D185`、`D186`；`R9` 取 A 时含 `D188`）**

- 内容：统一登记（§3.1，含 `R6` 默认体）；`opCallOf` 与 9 个站点改写（§3.3、§3.5）；`unaryOpType`；`op=` 改 `compat`；`candOk` 取代 `candidateSupports*`；`operatorShapeErrors` 加 `R5` 一条；删 `idx.operators`、`OperatorInfo`、`userOpFor`、`UserOp`、`userBinaryOp`、`:7396`、`:7397`、`:5030`～`:5041` 与四处手写 `TypeResult` 包装；**同批**按规范变更 SOP 改 §3.8 表中的 next/01、next/09 措辞；登记 `R2`-A 的下游台账（§3.10）。
- 先红格：§7.1 全部，相对第 1 段提交先跑红再修。
- 门禁：`regress` 38 / 38；`impact_scan`（相对第 1 段）**只出现 §5 表中的变化**，逐条对上台账；多出的任何一条都要停下来查。
- 撤回变异：§7.3 第 1～9 刀，每刀在导出副本上做，记录变红的用例。
- `patch_census` 预期：`S` 净减（站点内重复的剥 `heap`、选提供者、包装 `TypeResult` 删除）；`T`（旁注表）净减 1（`idx.operators`）；`W`、`K` 不增；`F` 不增（目标值，待实测）。

**第 3 段：常驻成对同构矩阵（`R3`）**

- 内容：`tools/op_method_parity.ts` 与 §7.2 的预期分歧表；加入 `regress`，同步 `regression_catalog.md`。
- 先红格：在第 1 段提交上跑，`D180`、`D181`（别名、错实例）、`D185`（`op=` 返回实例）、`D186`（默认体）各维度的格应红；在第 2 段提交上全绿。
- 门禁：`regress` 39 / 39（新增一项；目标值，待实测）。
- 撤回变异：把第 2 段的第 1、9 刀在矩阵上各重跑一次，确认矩阵本身能抓到（不只靠语料）。
- `patch_census`：只动 `tools/`，按 SOP §4.1 第 4 条不用跑。

**关闭：** `D179`、`D180`、`D181`（含 `r05`、`r08c`、`v05` 三个变体）、`D184`、`D185`、`D186`；`R9` 取 A 时加 `D188`。修法性质预期为**根本**：唯一定义处是统一登记、`pickProvider`、`opCallOf`、`memberCallSig`、`operatorShapeErrors`。留下的 `TEMP(D189)` 三处由 `D189` 单退役。

## 9. 待裁定

| 编号 | 问题 | 选项 | 建议 | 裁定 |
| :--- | :--- | :--- | :--- | :--- |
| `R1` | 评审线 | A：`claude-code` 评审（持有代码上下文）；B：另一个独立 Agent | A | **A**（用户 2026-11-18） |
| `R2` | 下游范围 | A：只收口检查器，下游三处另登记台账；B：同批给算符节点写 `implId` 注解，后端与所有权检查改读注解 | A（没有观察到 wrong-code；B 要改 AST、后端和 `jrt`，范围大约翻倍） | **A**（用户 2026-11-18） |
| `R3` | 成对同构矩阵 | A：做成 `tools/op_method_parity.ts` 并加入 `regress`；B：只做一次性探针 | A（本类已连续复发三轮，需要常驻门禁） | **A**（用户 2026-11-18） |
| `R4` | 排期 | A：排在 `D174` 之前；B：排在 `D174` 之后 | A（`D174` 是 `dyn` 值兼容，与本卡不重叠；本卡关闭两条 Major 健全性漏洞） | **A**（用户 2026-11-18） |

`R5`～`R8` 见附录 A.10（用户 2026-11-18 均取 A，对 v2 的要求见[修订交接单](../../handoff/T-20261118-user-op-call-design-v2.md)）；`R9` 见附录 B.6，待裁定。

---

## 附录 A：第 1 轮评审（`claude-code`，2026-11-18）

- **评审基准：** 分支 `D180`，`HEAD` = `85757488`。`git diff --stat fabeacde HEAD -- compiler` 为空，本卡引用的 `compiler/` 行号与 `HEAD` 相同。
- **交接单：** [`T-20261118-user-op-call-design-review`](../../handoff/T-20261118-user-op-call-design-review.md)；任务日志 [`T-20261118-user-op-call-design-review`](../../log/tasks/T-20261118-user-op-call-design-review.md)。
- **评审探针：** [`2026-11-18_user_op_call_design_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review_probes)，原样输出见同目录 `results_runs.txt`。命令都是 `node docs/design/archive/v0.2-acceptance-probes/2026-11-17_s2_2_exit_fixes_acceptance_probes/vrun.ts <compiler> <file> main --unchecked`。变异实验在 `git archive HEAD compiler` 导出的副本上做，没有改工作区。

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

---

## 附录 B：v2 修订对照（`claude-code`，2026-11-18）

- **修订基准：** 分支 `D180-v2`，`cf6622ba`（`develop`，含 `D174` 与第 1 轮评审）。正文全部 `文件:行号` 在此提交上重新打开核对；`D174` 带来的漂移见卷首。
- **交接单：** [`T-20261118-user-op-call-design-v2`](../../handoff/T-20261118-user-op-call-design-v2.md)；任务日志 [`T-20261118-user-op-call-design-v2`](../../log/tasks/T-20261118-user-op-call-design-v2.md)。
- **补测探针：** [`2026-11-18_user_op_call_design_v2_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_v2_probes)，21 个 `.jn`；v1 §1.3 的 11 个、第 1 轮评审的 28 个与 `D183` 自检探针也在 `cf6622ba` 上重跑，原样输出都在同目录 `results_runs.txt`。v1 与第 1 轮的探针结论与 `85757488` 上逐条相同。
- **附录 A 的文字未改。** 附录 A 中需要更正的地方写在 B.3。

### B.1 `M1`～`M7`

| 编号 | 附录 A 的意见（摘要） | v2 改了什么 | 在哪 |
| :--- | :--- | :--- | :--- |
| `M1` | 站点表补全 A.2 的 7 组，逐组写去留；`idx.explicitEq` 明确保留；`idx.impls["Eq"]` 定去留 | §1.2 新增第二张表，13 行逐项写“并入 / 不并入 / 删 / 保留”与理由。`idx.explicitEq` 的读处保留（IT-8 第 237 行的规定语义），写入收进统一登记；`idx.impls["Eq"]` 在 `decl_check.ts` 只写不读（`grep`：`:719`、`:720`、`:729`、`:730`），随 `idx.operators` 一并删除；`idx.impls` 的 trait 关系写入（`:727`～`:732`）不属算符，不动 | §1.2；§3.1 第 3 条 |
| `M2` | 一元失败关闭按展开别名后的类型判；`synth` 返回 `null` 与报 `E0339` 共用谓词；回填规则；`r05` 进 G2；写明“`synth` 回退”这一半靠什么守 | `opCallOf` 第 2 步统一规范化（剥 `heap`、展开别名），站点的名字不再参与判断；一元 `synth` 与 `checkRulesAt` 共用 `unaryOpType`，报 `E0339` 的条件就是它返回 `null`；回填改为写 `unaryOpType(...)`，为 `null` 不回填；`r05`、`a1`、`v05` 进 G2；“`synth` 回退”靠 `v19` 形态的语料守（回退时多出 `E0345`，`run` 模式要求码集合完全相等），对应第 ② 刀 b | §3.3 第 2 步；§3.5“一元的单一谓词”；§6 防线 1；§7.1；§7.3 第 2 刀 |
| `M3` | 提供者带方法级类型形参：按 `R5` 声明处拒并在 `opCallOf` 断言；写明 `D184` 并入与否 | `R5` 取 A：签名形态抽成 `operatorShapeErrors`，声明处与 `opCallOf` 共用，新增“方法级类型形参”一条（`E0112`）；`opCallOf` 命中这类提供者给 `declBad`，调用点不叠报；谓词为空却带类型形参时抛内部断言。`D184` 并入第 2 段 | §3.7；§3.3 第 4 步；§6 防线 4；§8 |
| `M4` | `op=` 的返回按完整实例比较（身份键相等或按 `a = a op v` 走赋值兼容），二选一写理由；`r04` 进 G2，`r04b` 对照 | 取**赋值兼容**：`retOk = !ret.error && compat(lt, ret)`。理由三条：core/02 §3.1 第 7 条本身把 `op=` 脱糖为 `val __new: T = …`；`compat` 已处理深层别名与名义实例不变性，`keyOf` 相等要另写一套规范化；用户名义类型上两者等价、不放宽。另补两个别名形态：`v09`（漏拒）、`v11`（现误拒，改后接受）。`r04`、`v09` 进 G2，`r04b` 作对照（保持 `E0345`） | §3.5“`op=` 的返回判定”；§5；§7.1；§7.3 第 6 刀 |
| `M5` | 候选集保留完整 `TypeExpr`，用它调 `opCallOf`；`r08c` 进 G2、`r08d` 守卫；查清依赖“只有名字”的消费方；`:2542` 写明并入或另行登记 | 候选集改为 `CandSet = ReadonlyMap<keyOf, TypeExpr>`（键对应 next/01 第 429 行的 `CanonicalTypeKey`），名字视图 `candHeads` 与现在的集合逐元素相同；`candOk` 用完整类型调 `opCallOf`；列出全部 5 组消费方及行号。算符消费方随第 2 段改；`:2542` 等非算符消费方**另行登记 `D189`**（理由见 B.4），三处按名重建标 `TEMP(D189)`。`r08c`、`v05` 进 G2，`r08`、`r08d`、`v07` 作守卫 | §3.6；§3.3 第 6 步；§6 防线 7、9；§7.1；§7.3 第 5 刀 |
| `M6` | `opCands` 登记口径按 `R6` 与 `memberCands` 等一致；两张表的登记与选择合一，给出 `pickProvider` 签名与“方法调用不变”的论证；说明 `R6` 的新增接受落在哪一段 | 统一登记：每个 impl 实体先求提供者列表（含织入的默认体），同一段代码写 `memberCands` 与 `opCands`；`pickProvider(idx, key, recvTy)` 取代两份选择，算法即 `selectMemberProvider` 现行算法，论证方法调用逐字不变、算符等价。第 1 段 `opCands` 仍按旧口径（零差异）；`R6` 带来的新增接受（`r01`、`v14`、`v15`）与诊断变化（`v13`）全部落在第 2 段，已列进 §5 | §3.1；§3.2；§5；§8 |
| `M7` | 成对同构矩阵带完整的预期分歧表，每格引条文；按 A.7 补维度；`own self`、`heap`、`borrow` 按表断言“不同” | §7.2 写出同构格维度（含 A.7 补的 `T?` / `Result`、trait 约束、`==` 与 IT-8、默认体、别名一元、`op=` 返回实例）、不生成的格及理由、预期分歧表 3 格（`own self` 不写 `own`、`heap`、`borrow`）各引 core/02 条文与 P-28 实测；`own a + b` 后再用 `a` 一格两边都 `E0201`，列为同构格 | §7.2 |

### B.2 `m1`～`m12`

| 编号 | v2 处理 | 在哪 |
| :--- | :--- | :--- |
| `m1` | IT-2 改为逐行引：第 194、197、200、201 行（“impl 约束”在第 200 行） | §1.1 第 1 条 |
| `m2` | 原第 5 条改为第 90、91 行的原样节选；补引 IT-2 第 2 条（第 197 行）、第 6 条（第 201 行）；另补 IT-4(c)、提供者次序、core/02 §3.1 第 7 条、next/01 §3.3 第 422、429 行 | §1.1 |
| `m3` | `memberCallSig` 的实参类型改为闭包 `argTys: () => …`，只在有方法级类型形参时求 | §3.4 |
| `m4` | 写明返回统一经 `fullRet`；`[]=` 得 `void`，站点不读 `ret`；四处手写 `TypeResult` 包装删除 | §3.4 |
| `m5` | `E0515` / `E0339` 文案中的接收者名由 `memberCallSig`（`nomName(recv.ty)`，与现 `recvKey` 同源）与 `opCallOf`（`showType(recv)`）从规范化后的接收者生成，站点不传 | §3.3 第 8 步；§3.4 |
| `m6` | 防线 4 重写为“签名形态非法 → `declBad`；带类型形参而谓词为空 → 内部断言”；删去不可达的“形参个数 ≠ 元数” | §6 防线 4；§3.7 |
| `m7` | 防线 7 扩为 7 条 `grep` 判据：删表、旧入口为 0，`findTraitBoundOperator(` 只在 `opCallOf`，`idx.opCands` 只在登记与 `pickProvider`，`pickProvider(` 调用点白名单，`explicitEq.add` 位置，按名重建只剩 `TEMP(D189)` 三处 | §6 防线 7 |
| `m8` | 路径更正为 `compiler/runtime/jrt.ts`、`compiler/src/verify/ownership_checker.ts`（另补全 `borrow_cfg`、`gen.ts`、`effect_inferencer.ts` 的完整路径） | §3.10；§4 |
| `m9` | `pickProvider` 合并两份选择；两张表由同一提供者列表登记 | §3.1；§3.2 |
| `m10` | 类型形参接收者的存在性收进 `opCallOf` 第 5、6 步，`candOk` 是唯一的候选判定。比较算符仍交 `judge`：它是 `D144` 定的单一比较规则（`satisfiesTrait(T, Eq / Ord)`），只把其中的 `typeSetOk` 换成 `candOk`；`[]` / `[]=` 现在不看候选集（`:8353`、`:8765`），保持 | §3.3 第 5、6 步 |
| `m11` | 防线 8 补“用户算符命中的 `BinaryExpr` 不得带 `inst.binop`”；第 2 刀改写为 a / b 两刀；补 ⑤～⑨。原建议的第 ⑧ 刀（“命中后仍写 `binop`，正例 `jrt` 结果变化”）在语料层构造不出来：三处写入都以 `scalarOf(…) !== null` 为条件，用户算符的名义接收者上为 `null`。改为“命中后不返回、落进内建路径”一刀（预期 `D177` 正例变红），`binop` 一条由防线 8 在代码审查里核对 | §6 防线 8；§7.3 |
| `m12` | 算符路径无匹配 impl 时按 IT-2 第 6 条写“已声明的 impl 目标不覆盖本实例”，与方法路径 `:3609` 对齐 | §3.3 第 8 步 |

### B.3 附录 A 需要更正的地方（附录 A 原文不改）

1. **A.5 第 2 点“IT-4(c) 保证……`r02` 实测重叠的算符 impl 报 `E0317`”：** 前提不成立。`r02` 的两个算符方法都叫 `add`，`E0317` 来自成员名重叠判定（`:9368`～`:9382` 按 `memberAll` 的成员名遍历）。方法名不同时没有任何判定：`v16`（`add` / `plus`）接受，检查与 `jrt` 都取先声明的那个；`v16c` 调换次序后取另一个（`pass = 2`）；`v16b` 先声明的返回 `bool`，`val c: i64 = a + a` 报 `E0345`。没有观察到检查与运行期选得不一样，但“至多一个提供者”不是被保证的。新登记 `D188`，提出 `R9`（B.6）。A.5 其余结论（两边都只按目标模式选、约束不满足时程序被拒）不受影响。
2. **A.2 第 1 行“`selectOpProvider` 两遍循环里的 `viaDefault` 过滤（`:1251`）实际是死代码”：** 在 `cf6622ba` 上仍成立；`R6` 后默认体进 `opCands`，这段逻辑由 `pickProvider` 的非默认优先承担，变为有效（`v12` 守）。
3. **A.4 第 2 点“`:2542` 的 trait 过滤……有同样的问题，但不在本卡范围”：** 补测确认，并发现同根的另外三处（`v01`～`v04`），其中 `v04` 是接受后 `illtyped` 的健全性漏洞，已登记 `D189`（Major）。
4. **A.1、A.4 等处的 `decl_check.ts` 行号** 取自 `85757488`；`:6172` 之后的在 `cf6622ba` 上有漂移（如一元门控 `:7643` → `:7644`、`op=` 返回判定 `:8783` → `:8791`）。正文已全部换成 `cf6622ba` 的行号。

### B.4 类型集候选的非算符消费方另行登记（`D189`），不并入本卡

- **范围不同：** `:2339`～`:2345`、`:2542` 判“候选是否满足 trait”，`:2570`～`:2587` 判“实参是否在候选集内”，`:4003`～`:4010` 等判“候选是否有某方法 / 常量 / 字段”。它们都不是算符调用。并入会让第 2 段的 `impact_scan` 混进与算符无关的新增接受（`v01`、`v03`）与新增拒绝（`v02`、`v04`），无法逐条对到本卡的台账。
- **代价已经降到最低：** 第 1 段把候选集换成 `CandSet` 后，`D189` 只需逐个消费方把 `candHeads` 换成完整类型，并按消费方补正反例；三处按名重建标了 `TEMP(D189)`，`grep` 可找。
- **不是缩小范围：** `R8` 定的范围是 `D185`、`D181` 两个变体、`D184`、`D186`，本卡全部覆盖；`D189` 是 v2 修订时新发现的、不在 `R8` 范围内的问题。建议排在本卡第 2 段之后。

### B.5 `D183`（一元 `!` 的操作数不判 `bool`）不并入

- `!` 不在 `@operator` 白名单（`:9099` 报 `E0112`），`!a` 永远是内建算符。`D183` 的修法是在一元 `checkRulesAt` 的 `!` 分支对操作数做 `check(operand, BOOL)`（core/01 §1.4 第 1 条，第 74 行“`&&` / `||` / `!` 操作数须为 `bool`”），新增的是 `E0345`，判定的是内建规则，不属于“算符站点 ≠ 方法调用”这一类。
- 本卡对 `!` 只删 `synth` 里不可达的用户算符分支（`:5030`～`:5041`），结论不变；`D183` 在 `cf6622ba` 上重跑仍是接受、`jrt` 报 `illtyped`（`results_runs.txt`）。
- 两者改的是同一个 `UnaryExpr` 分支，建议 `D183` 另开单、排在本卡第 2 段之后，避免同一段代码两单并行改。因此不列 `R9` 给 `D183`。

### B.6 新的待裁定事项

| 编号 | 问题 | 选项 | 建议 |
| :--- | :--- | :--- | :--- |
| `R9` | `D188`：算符提供者的 `(算符, 元数)` 唯一性只在方法同名时才查（`v16` 接受；规范 next/01 §1.2 第 3 条、IT-4(c) 要求 `E0317`） | A：并入本卡第 2 段：统一登记之后，按 `(算符, 元数)` 对 `opCands` 的提供者两两做与成员重叠同一个 `unifyPat` 判定，报 `E0317`；`v16`、`v17` 进 G2（§3.1 末段、§5、§7.1）。B：另开单，本卡不动 | **A**。`pickProvider` / `opCallOf` “至多一个提供者”的前提就是这条；而且 `R6` 把默认体加进 `opCands` 后，`v17`（两个 trait 默认体都提供 `+`）会从“方法写法与算符写法都靠方法名区分”变成新的算符歧义，最好在同一段关掉。改动只在声明处，判定复用成员重叠的合一函数 |

### B.7 自检

- 交接单“评审最看重的 9 点”：第 1～8 点对应 B.1 的 `M1`～`M7` 与 B.2 的 `m11`；第 9 点：正文所有 `文件:行号` 在 `cf6622ba` 上打开核对，§1.1 的每段引文在规范文件里逐字检索命中（第 197 行引文中的相对链接按本卡所在目录改了路径，显示文字不变），§1.3 的原样输出是从 `results_runs.txt` 整段摘取（只删整段、不改行，脚本逐行比对过）。
- 交接单“完成标准”：附录 A 的 `M1`～`M7`、`m1`～`m12` 在 B.1、B.2 逐条有答复；SOP §4.2 四项必含内容在 §1（基准与现状断言）、§4（逐阶段核对）、§5（AST 触点）、§6（失败关闭防线）齐全，并覆盖 `D184`（§3.7、防线 4）、`D185`（§3.5、防线 6）、`D186`（§3.1、防线 10）；§5 表与 §7.1 覆盖 `r01`、`r03`、`r04`、`r05`、`r08c` 的新结论与 `r08d` 守卫，以及 v1 原有各项；§8 按新范围重写为三段，每段写了先红格、撤回变异、`patch_census` 预期与 `impact_scan` 判据。
- 状态：自检通过，待独立评审（第 2 轮，`claude-acceptance`）。


## 附录 C：第 2 轮评审（`claude-acceptance`，2026-11-18，只评修订处）

- **评审基准：** `develop` = `4909e8c3`（含 v2 `0593f6b6`）；`git diff --stat cf6622ba 4909e8c3 -- compiler` 为空，v2 引用的行号与实测都以 `cf6622ba` 为准，在 `git archive cf6622ba` 导出副本上核对。
- **评审探针：** [`2026-11-18_user_op_call_design_review2_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review2_probes)（`q1`、`q1b`、`q2`）。命令同附录 A。

### C.0 结论：**小修后通过**

附录 A 的 7 项 `M`、12 项 `m` 在附录 B 都有对应答复，修订落在正文的对应小节。核对结果：

- 抽查的 18 处 `decl_check.ts` 行号全部属实：`:871`、`:904`、`:1214`、`:1240`、`:2341`、`:2542`、`:3438`、`:3609`、`:4004`、`:4049`、`:4163`、`:4265`、`:7644`、`:7836`、`:7863`、`:7891`、`:8791`、`:9081`。
- v2 的 21 个补测探针在 `cf6622ba` 上重跑，结论与 `results_runs.txt` 逐条一致。
- 方向和结构判断不变：统一登记、`pickProvider`、`opCallOf`、`memberCallSig`、`operatorShapeErrors` 各是一个定义处，满足 SOP §4.1 第 7 条。
- `M4` 取赋值兼容的理由成立：`compat(want, act)` 定义在 `:6089`，依据是 core/02 §3.1 第 7 条的脱糖。
- `D189` 另行登记的理由成立：`v04` 接受后 `illtyped`，确属非算符消费方。

需要小修的有 1 项 `M`、2 项 `m`，都是补写文字，不改结构。修完由验收线定点核对，不再开第 3 轮全面评审。

### C.1 意见

| 编号 | 意见 | 依据 |
| :--- | :--- | :--- |
| `C-M1` | **`R6` 还带来一类新增拒绝，§5 没有列：** trait 默认体的 `@operator("==")` 进入统一登记后，按 §3.1 第 3 条会写 `explicitEq`；再按 next/01 §1.2 规则 1（第 83 行“显式编写了 `impl Eq for T`（或 `@operator("==")`），编译器停止为 `T` 自动合成 `Hash`”），这个类型就不再自动满足 `Hash`。§5 必须把它列为新增拒绝，并进 §7.1：`q1` 由接受变为 `E0515`，与 `q1b` 同判。§3.8 的措辞草案也要写明规则 1 对织入的默认体同样适用（第 83 行补一句，或在第 90 行草案的提供者口径里点明）。否则第 2 段的 `impact_scan` 会出现表外变化，规范也没有写清 | `q1`：trait 默认体 `==`，`impl EqT for S {}`，`need<K: Hash>(s)`，现在**接受**；`q1b`：固有 `@operator("==")`，同样写法报 `E0515` |
| `C-m1` | **`candOk` 要写明不报诊断。** `candOk` 经 `opCallOf` → `memberCallSig`，候选的 impl 约束不满足时会在类型形参站点报出 `E0515`，这是谓词带副作用。要写明二选一：(a) 约束不满足算“该候选不支持”，站点报 `E0339`，`candOk` 本身不报诊断（`opCallOf` 加一个只判不报的参数，不另写一份）；(b) 有意在类型形参站点报 `E0515`，并在 §5、§7.1 列出。建议取 (a)，与“候选集全部支持才可用”的现行口径一致 | `q2`：`fn h<T: W<bool> \| W<i64>>` 里 `a + b`，提供者 `impl<T: Act> W<T>`；现在报 `E0345`，`jrt` 报 `illtyped`；v2 没有写明它在新设计下报什么 |
| `C-m2` | **三处 `TEMP(D189)` 要写明性质：** 它们是给既有缺陷做的标记，不是本卡新增的补丁。要写明不另登记临时措施编号，由 `D189` 单退役；或者按 SOP §4.1 第 3 条在台账“临时措施”一节登记。建议前者，并在 §8 第 1 段说明 `patch_census` 的 `R` 列可能因此 +3 | SOP §4.1 第 3 条 |

### C.2 `R9`

同意附录 B.6 的建议 **A**。next/01 §1.2 第 3 条（第 96 行）已经规定同一 `(算符字面量, 形参个数)` 在可合一目标上至多声明一次，`D188` 是规范与实现不一致，不是新规则。`pickProvider` 的“至多一个提供者”前提依赖这条；`R6` 之后 `v17` 会成为新的算符歧义。待用户裁定。

### C.3 小修怎么做

建议不单独出 v3：`C-M1`、`C-m1`、`C-m2` 作为编码交接单的第 0 步，由实施方先在本卡正文补写并单独提交，验收线定点核对后再进第 1 段。这三项只补文字，不改结构。
