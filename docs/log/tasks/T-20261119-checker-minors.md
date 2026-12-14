# T-20261119-checker-minors：检查器小项合单（D205、D200、D204、D191、D202、D206）——任务日志

- **执行：** `claude-code`。分支 `fix-1118`，接在 `cffb58a6`（上一单最后一个提交）之后串行做，起点 `cffb58a6`；不另拉分支，不改写已有提交，不推送。
- **交接单：** [`T-20261119-checker-minors`](../../handoff/T-20261119-checker-minors.md)；**台账：** [R15 台账](../../tests/2026-11-06_r15_deferred_issues.md) `D205`、`D200`、`D204`、`D191`、`D202`、`D206`。
- **环境：** `Linux 7.0.0-43-generic`、`node v26.12.1`、`tsc 5.9.2`。
- **提交：** 实现 `43050c2d`（`feat(compiler)`）；文档提交见文末。
- **状态：** 六项都完成，**自检通过，待独立验收**。本单不改规范，不跑 `*-check` 四项。

## 1. 修复表（§4）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `D205` | 切换 `dc.state.ctx` 时没有同步 `dc.state.activeCandidateSets` | 对 `dc.state.ctx` 整体赋值的站点共 3 处：`visitFn`（`decl_rules.ts:310`）、`ClosureExpr`（`check.ts:1341`）、`StructDecl` 的 `invariant`（`decl_rules.ts:400`）；另 2 处是 `{ ...ctx }` 展开（`decl_rules.ts:655`、`check.ts:2107`）不换 `typeParamSets`，无需同步。只有 `invariant` 漏 | `invariant` 进入时保存并设置，`try / finally` 里恢复（与另两处同一写法） | **补丁**（按交接单指定的写法补第三个站点）。理由：`ctx.typeParamSets` 与 `state.activeCandidateSets` 是两份靠调用点手动同步的状态，根本解法是把后者并入 `ctx`、消除平行状态；本单不动，**建议另立单**（不登记 TEMP：没有“替换它的后续段”，是否做由用户定） | `E0515-P9`（正例，断言构造值）、`E0515-N26`（对照：候选里有不实现 `Tr` 的 `C` 仍报 `E0515`）；探针 `inv.jn` 零诊断、`invbad.jn` 仍 2 条 | 关闭 |
| `D200` | 值位置的 `is` 在借用 IR 里被建成被测值本身，`val` / `var` / 赋值把它当初始化器，`UniqueMove` 被当成隐式复制 | `IsTestExpr` 的 IR 构造点：`borrow_cfg/build.ts` 的 `buildBcExprNode` 里只有 1 处（条件位 `collectCond` / `buildCondBcExpr` 另走作用域路径，不经这里）；消费端 `ownership_checker` 里 `seq` 带 `op` 的分支已是“算符操作数只读求值” | 没有 own 绑定的值位置 `is` 建成 `{ kind: "seq", exprs: [被测值], op: "is" }`（对被测值只读求值，结果不携带来源）；带 own 绑定的仍建 `unscopedOwn`（`D159` 不变） | **根本**：改在 `is` 值位置 IR 的唯一构造处，复用 `seq` 既有的“算符操作数只读求值”语义，不新增分支、侧信道或旁注表 | `E0211-P13`（`val` / `var` / 赋值 / `if` 表达式 / `&&` 的值位置，断言各 bool 值，被测值之后仍可 `own`）、`E0211-N53`（守卫：值位置带 `own` 仍报 `E0211`） | 关闭 |
| `D204` | 内建不开放某算符的左操作数，`E0339` 报过一次之后，结果类型仍定成左操作数类型，下游（绑定初值、返回值、`checkBinaryCompat`）再按它叠报 `E0345` | 判定 `builtinLacksBinaryOp` 的消费点：`BinaryExpr` 的 `checkRules`（唯一报 `E0339` 处，`check.ts`）、复合赋值（`check.ts` 两处）、右操作数（`checkBinaryCompat`）共 3 个站点，**加上结果定型点 `synth` 的 `BinaryExpr`**（这处原来不看这个判定）。实测叠报的不止 guard：`Vec`、元组、`T?`、`handle`、`str` 左操作数 `val s: i64 = a + b` 起点同样 `E0345` + `E0339`，修后都只剩 `E0339` | `synth` 的 `BinaryExpr`：左操作数满足 `builtinLacksBinaryOp` 时结果定型为 `OPAQUE`（失败关闭，与 `declBad` 同口径）；`checkBinaryCompat`：同一判定为真时让位给 `E0339`（它此前只对右操作数有这条让位） | **根本**：规则回到唯一判定 `builtinLacksBinaryOp`，按类型类别而不是按 guard 形状；不新增旁注表。注意两处消费点（`synth`、`checkBinaryCompat`）是新增，`patch_census` 不增 | `E0339-N159`（guard 左操作数，只报 `E0339`）、`E0345-N311`（对照：`p + g` 仍只报一条 `E0345`）；既有 `E0345-N206` 期望改 `E0339`（用户确认，见 §4） | 关闭 |
| `D191` | `sigOf` 成员分支报 `E0339` 后返回“空形参表”而不是“签名不可见”，调用处再按实参个数判 `E0346` | 见 §3 同类扫描：`sigOf` 里“报了找不到成员、又返回非 null 签名”的分支只有这一处 | 该分支返回 `null`（签名不可见；`checkArgs` 对 `null` 形参按 `OPAQUE` 判，个数判定要求 `sig !== null`） | **根本**：改在 `sigOf` 的这一个返回点，调用处不加特判，与算符路径（`missing`）同口径 | `E0339-N160`（只报 `E0339`）、`E0346-N11`（对照：找到匹配 impl 时个数不符仍报 `E0346`）；矩阵 `op_method_parity` 删 `KNOWN_METHOD_EXTRA` 的 `E0346` 项，13 格登记差异恢复同构 | 关闭 |
| `D202` | `E0304` 的修复建议拼 `${ctor}? T`，不看品牌 | 该文案只有 `bounds.ts` 一处；`borrow? T` 那条 `E0304`（文案不含建议）不涉及 | `t.brand !== null` 时建议写 `arena('a)? T`，否则 `arena? T`（其余构造器不变） | **根本**（文案唯一产生处）。未改：注册表里 `E0304` 的 `fixRecipe` 通用文案仍写 `heap? T`（`diag-sync` 生成物，不在本单范围） | `tests/sema/syntax_tests.ts` 新增 1 项：带品牌 / 不带品牌 / `heap` 三种的文案断言（语料只比码） | 关闭 |
| `D206` | `state_scan.declaredReadonly` 只按字面类型名判只读，不认别名 | `declaredReadonly` 唯一；调用点 1 处 | `typeNodeReadonly` 用 `TypeChecker` 解析类型引用的符号（含导入别名、别名链，带环保护）后再判只读 | **根本**（只读判定的唯一定义处） | `state_guard` 自检夹具新增 4 格：别名到 `ReadonlyMap`、别名链、别名到 `readonly T[]`（都不报）、别名到可变 `Map` 且运行期写（报 `container`）；`INT_SET` 的显式标注改回 `CandSet`（可选项，做了，E37 全绿） | 关闭 |

## 2. G2：先红（起点 `cffb58a6` 的导出副本）

| 位置 | 红格数 | 红在哪 |
| :--- | --: | :--- |
| `spec_corpus`（8 条新增） | 4 | `E0515-P9`（多 `E0515`）、`E0211-P13`（多 `E0211`）、`E0339-N159`（多 `E0345`）、`E0339-N160`（多 `E0346`）；其余 4 条（`E0515-N26`、`E0211-N53`、`E0345-N311`、`E0346-N11`）是守卫 / 对照，起点就绿，修后仍绿 |
| `tools/state_guard.ts --self-test` | 3 | `aliasRo`、`aliasRo2`、`aliasList` 应不报、实报 `container` |
| `tests/sema/syntax_tests.ts` | 1 | `D202` 文案断言（带品牌仍建议 `arena? T`） |
| `tools/op_method_parity.ts`（删 `KNOWN_METHOD_EXTRA` 的登记项） | 13 | 起点“已登记差异 13 格”，不登记就不符 13（M5 变异下实测） |
| 合计 | **21** | 修后全绿 |

起点基线（`cffb58a6` 导出副本）：`regress` 39 / 39（`E16` 1674 条、`E35` 63 项、`E39` 已登记差异 13 格、`E23` / `E24` 健全性缺陷 0 / 0）。

## 3. `D191` 同类扫描：“报了找不到成员、又返回空形参表”的分支

`sigOf`（`call_sig.ts`）里返回 `{ params: [], … }` 的点只有 4 个：`:209`、`:235`（`dyn_type_id`，合法的 0 参内建）、`:331`（本项，已改）、`:346`（`hash`，合法）。再按调用形态各写 1 个探针对照起点，**只有本项这一个分支级联**：

| 形态 | 码（起点 → 修后） |
| :-- | :-- |
| 方法无匹配 impl 实例（`impl W<i64>` 的 `m`，接收者 `W<bool>`，带实参） | `E0339` + `E0346` → `E0339` |
| trait impl 只给特化实例（`impl Tr for W<i64>`，接收者 `W<bool>`，带多余实参） | `E0339` + `E0346` → `E0339`（同一分支，顺带关闭） |
| 关联函数（类型名调用）不存在 | `E0339`，无级联 |
| 普通 / 语句位 / 值位置的不存在方法 | `E0339`，无级联 |
| 类型形参无约束 / 约束里无此方法 / 类型集候选里无此方法 | `E0339`，无级联 |
| `dyn Tr`、`heap T`、内建 `Vec` 上不存在的方法 | `E0339`，无级联 |
| 关联函数在特化 impl 上实例不符 | 选中 impl，是合法的 `E0345` + `E0346`，不属于级联 |
| 找到匹配 impl 的个数不符 | `E0346`（合法，守卫 `E0346-N11`） |

## 4. 用户确认的一项语料变化

`D204` 的修法让既有语料 `E0345-N206`（`return a + b`，两个 guard，返回类型 `Pt`）的期望码从 `E0339, E0345` 变成 `E0339`：那条 `E0345` 是“返回值：`borrow Pt` 不能进入 `Pt` 位置”，与 `D204` 的绑定初值叠报同一类。交接单要求既有语料有变化先停下报告，已停下提问，**用户 2026-11-19 选“改 N206 期望”**。`N206` 要锁的“返回类型错误不叠报 `W0201`”仍成立（修后没有 `W0201`）。期望与 `note` 已改。

## 5. G4（提交态，导出 `43050c2d` 的副本）

| 项 | 结果 |
| :-- | :-- |
| `tsc`（`E19`） | 0 错误 |
| `regress` | **39 / 39**；`--catalog` 出处 309 个 ID、清单 309 个 ID，一致 |
| `E16` 规范语料 | 1682 条：run 1626 / 1626、gap 52、known 4（起点 1674 / 1618） |
| `E23` / `E24` | 健全性缺陷 **0 / 0**、**0 / 0**；`E23`：接受且干净 366、未验证 127、拒绝且违例 170、拒绝且 illtyped 224、疑似误拒 125、内存规则拒绝但未验证 38、非内存规则拒绝 601（起点 365 / 126 / 170 / 222 / 124 / 38 / 598；增量合计与新增语料对得上：2 条正例进“接受”（+2），6 条反例进“拒绝”（illtyped +2、疑似误拒 +1、非内存规则 +3），违例数不变，被接受的单元里没有新增故障） |
| 新 fuzz 种子 | `node tools/fuzz.ts --n 3000 --seed 20261120 --show 0`：接受 424（干净 309、未验证 115），健全性缺陷 **0（内存）/ 0（类型）**；R5b（变异后不可达语句变多）0 |
| `E35` | 64 项（+1：`D202` 文案断言） |
| `E37` | 15 项状态，登记 15 项，一致；`--self-test` 22 项（+4 别名夹具） |
| `E39` | 71 格（同构 68、预期分歧 3），**已登记差异 0 格**（起点 13），不符 0；`borrow T 接收者` 预期分歧格的算符侧期望由 `E0339,E0345` 改 `E0339`（`D204`） |
| `impact_scan`（起点导出副本 vs `43050c2d` 导出副本，全仓 3467 个文件） | 可比 3458；相同 3453；**新增拒绝 0**；**新增接受 1**；其他诊断变化 4；只在当前有 8（新增语料）；内容不同 1（`E0345-N206`，见 §4）。`library/`、`benchmarks/` 零变化 |
| `patch_census` | S / F / T / R / W / K / G 合计 51 / 22 / 6 / 271 / 103 / 36 / 9，与起点**逐列完全相同**（没有新增按语法形状分派、旁注表、轮次标记注释、遍历入口、侧信道字段） |

`impact_scan` 逐条对台账：

| 差异 | 对上台账 |
| :-- | :-- |
| 新增接受：`docs/design/archive/v0.2-acceptance-probes/2026-11-19_decl_split_probes/inv.jn`（错 2 → 0） | `D205` 预期 |
| 其他变化：`docs/design/archive/v0.2-acceptance-probes/2026-11-13_explicit_deref_probes/cases/14b_operator_plus_borrow_e0345.jn`、`docs/tests/2026-11-14_s2_2_2_batch2_probes/wf_user_op.jn`、`docs/design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review_probes/r07_borrow_recv_op.jn`（各少 1 条“返回值：`borrow X` 不能进入 `X` 位置”的 `E0345`） | `D204` 同类（`return a + b`，guard 做左操作数），与 `E0345-N206` 同类；三个都是 docs 探针，不是门禁 |
| 其他变化：`docs/design/archive/v0.2-acceptance-probes/2026-11-16_checker_small_probes/d82g_enum_generic.jn`（少 1 条 `E0211`“不能把借用的 x 当作拥有值返回”，`fn g<T>(x: T) -> bool { return x is R }`） | `D200` 同类：值位置 `is` 被当成返回被测值本身，泛型 `T` 上同样误拒；修后接受，是误拒消失，不是漏报（`is` 的结果是 `bool`） |

## 6. 撤回变异（G4 第 2 条，导出副本上做，每刀撤回一处核心修改后跑对应检查）

| # | 撤回的修改 | 变红的检查 |
| :-: | :-- | :-- |
| M1 | `D205`：去掉 `invariant` 里设置 `activeCandidateSets` 的那一行 | `spec_corpus`：`E0515-P9` |
| M2 | `D200`：值位置 `is` 改回返回被测值本身 | `spec_corpus`：`E0211-P13` |
| M3 | `D204`：`synth` 不再定型 `OPAQUE` | `spec_corpus`：`E0339-N159`、`E0345-N206` |
| M4 | `D204`：`checkBinaryCompat` 去掉让位 | `spec_corpus`：`E0339-N159` |
| M5 | `D191`：成员分支改回 `{ params: [], ret: null }` | `spec_corpus`：`E0339-N160`；`E39` 不符 13 格 |
| M6 | `D202`：不分品牌 | `E35`：`D202` 文案断言 |
| M7 | `D206`：不展开别名 | `E37`：`state_guard --self-test` 3 项 |

7 刀全部变红。`M3`、`M4` 各自单独撤回都被抓到，说明 `synth` 定型与 `checkBinaryCompat` 让位两处都需要（`M4` 只有 `N159` 红，`N206` 由 `synth` 定型挡住）。

## 7. 修法性质汇总

- **根本 5 项**（`D200`、`D204`、`D191`、`D202`、`D206`）；**补丁 1 项**（`D205`，理由与根本解法见 §1，建议另立单，未登记 TEMP）。**临时措施 0 项**，新登记 0 项，退役 0 项。
- `patch_census` 七列合计与起点逐列相同（§5），没有任何一项增加。
- 本单没有新增模块级可变状态（E37 15 项不变）。

## 8. 没做 / 交接

- `D205` 的根本解法（把 `activeCandidateSets` 并入 `ctx`，消除“两份状态手动同步”）：建议另立单，本单按交接单只补第三个站点。
- 注册表 `E0304` 的 `fixRecipe` 通用文案（`diag-sync` 生成物）仍写 `heap? T`，没改。
- `tools/decl_split_manifest.ts:44` 里“`INT_SET` 要写成 `ReadonlyMap`”的历史注释没改（它是已验收拆分的归属清单，不是现行规则）；`INT_SET` 现在写回 `CandSet`。
- 不碰配对一致性（`D194`～`D199`、`D201`）与后端候选表示（`D193`），符合交接单。
- 台账 `D205`、`D200`、`D204`、`D191`、`D202`、`D206` 已改为“已修，待独立验收”；`GRAMMAR_CHECKLIST.md` 由 `grammar-sync` 重新生成（`InvariantClause` 有了第一个检查器正例，`E0515-P9`），随实现提交。
- 请验收线：① 核对 `D204` 的两处消费点（`synth`、`checkBinaryCompat`）是否同意判“根本”；② `impact_scan` 的 4 个 docs 探针变化；③ 是否另立 `D205` 根本解法单。
