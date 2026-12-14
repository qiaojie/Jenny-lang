# 切片 C 结构设计卡：`D41` 局部双向约束求解器重构

> **状态：** ✅ 已验收定案 `v3`（`0c416d2d`，2026-12-02 `claude-acceptance` 第 3 轮复核通过，[复核报告 3](../../tests/2026-12-02_slice_c_solver_design_acceptance_rework3.md)；用户决策 `Q1=A`、`Q2=A`、`Q3=A` 全部拍板；2026-12-05 起草 `C-1`～`C-4` 实施批次 [`B-20261205-slice-c-solver`](../../orchestrator/batches/B-20261205-slice-c-solver/plan.md) 时按 `Q3=A` 将 `D349` 同步补入 §3.5 封闭清单与 §5.1 `C-2` 白名单，关闭台账共计 **9 条**）。
> **基准 `HEAD`：** `b0381a12`（完整 `b0381a12deeb99791eb7a504e5b04dd0a287b5ee`，分支 `orch/T-20261202-slice-c-solver-design`，对照基准 `origin/develop` @ `699aaf6a`；本单未改任何源码，所有代码 `文件:行号` 断言与实测数字均基于 `b0381a12`）。
> **任务交接、日志与决策：** 交接单 [`T-20261202-slice-c-solver-design.md`](../../handoff/T-20261202-slice-c-solver-design.md) · 任务日志 [`T-20261202-slice-c-solver-design.md`](../../log/tasks/T-20261202-slice-c-solver-design.md)（双向链接） · 用户决策单 [`Q1`（选 A）](../../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md) / [`Q2`（选 A）](../../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md) / [`Q3`（选 A）](../../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q3.md)。
> **规范与政策依据：** [`core/01`](../../design/specs/reference/02_type_system.md) §1.1 & §1.4（`G-41` 落地后现行文本）、[`next/01`](../../design/specs/reference/03_traits_and_generics.md)（§1.1、§1.2、§1.5 IT-2/IT-5、§2.1、§3.3～§3.5）、[`next/00`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md) §2.1 & §3.8、[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-41`。
> **上级计划与先例：** [Wave 1 尾部加固方案](./2026-11-27_wave1_tail_hardening_plan.md)（§1、§2 切片 C、§3）、[`S2.8` 升格盘点与拆单方案](./s2_8_promotion_plan.md)、[`S2.6` 结构设计卡](./s2_6_lower_layer_design.md)、[R15 验收报告](../../tests/2026-11-06_r15_acceptance.md) §6 & §11.5～§12、[B2a 验收报告](../../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md)、[编译器架构指南](../../rules/compiler_architecture_guide.md)。
> **定位铁律：** 本重构定位为**不改语言语义的编译器内部架构重构 + 用户决策 `Q1`/`Q3` 选 A 批准的三项按规范与一致性改正**——除①用户 `Q1`/`Q3` 选 A 明确批准的三项改动（S-3 壳内含字面量元组与浮点字面量合流统一报 `E0313`；S-5 / `D347` 比较位泛型 `null` 实参按 `D122` 报 `E0345`；`D349` `null` 与浮点字面量同壳合流进入可空整数去向按规范报 `E0313`）、②消除 4 处未捕获 `TyCoverageError` 内部崩溃（`D282`/`D331`/`D327`/`D348`）与③修正 `D308` 内部 AST 注解 `e.ty` 落点外，语言接受/拒绝集合与诊断码、位置、条数 **100% 保持不变**（含 `s04` 保持现行 2 条 `E0345`，不扩大改动范围；级联条数细节如 `a3` 由 `solver_diff` 兜底对齐 `HEAD`）。切片 C 必须在 `M0.2.3` `C99-0` 开工前合入 `develop`。

---

## 0. 一页结论

1. **用语句级局部双向约束求解器取代单趟试探 + 多趟归并**：在 `compiler/src/verify/decl_check/solver.ts` 建立语句/顶层表达式粒度的 `SolveSession`（局部推断变量 `?int` / `?float` / `?null` / `?opt_int` / `?opt_float` / `?T` + Union-Find 路径压缩 + 约束定点求解 + `hasNaturalType` 门控的残余默认化与校验 + 一次性回写 AST 注解），**严格不向 Core AST 泄露任何推断变量**，零模块级可变状态（`E37` 安全），严格遵守 `next/00 §2.1` 声明处类型可见（无跨语句局部推断）。
2. **彻底退役 `FlexMask`（132 处）与 `D41` 四张跨趟归并记账表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`，38 处）**：将 `resolveExprTypeFlex` / `FlexMask` 的多遍试探合并与 `noteCall`/`noteCtor` 的优先级覆写全部收口为单趟约束收集 + 统一求解；模块末尾 `post_inst.ts` 改为直接遍历 Core AST 上已落定的 `e.inst`，不再依赖跨趟私有旁注表。
3. **统一控制流四壳（`if`/`match`/`catch`/`??`）的值位合流与丢弃位模型**：以单一 `ShellContext`（`expected` / `value` / `discard`）取代散落在 `checkShellRules`、`checkNode`、`synthShell`、`resolveExprTypeFlexInner`、`commitValueTy`、`commitDiscardedTy` 的重复分派，100% 守住 `SH/` 矩阵全部 **88 格**（B2a 80 格 + B2b 8 浮点格）与转换链只挂叶子的铁律（坑 5）。
4. **同根缺陷闭环（共 8 条）与 `D139` 显式栈根治**：重构关闭已纳入范围的 **`D41`**、**`D308`**（类型集泛型体内字面量 `e.ty` 落为 `T` 而非 `i64`）、**`D139`**（显式工作栈将左深二元树可检上限从实测 **544 项**提升至目标 **≥ 2,000 项**），用户决策 `Q1` 选 A 批准关闭的 **`D347`**（比较位泛型 `null` 实参按 `D122` 报 `E0345`），以及 4 条同根 `TyCoverageError` 崩溃缺陷 **`D282`**、**`D331`**、**`D327`**、**`D348`**；其余实测已关闭/已修（`D295`、`D250`）或不同根（`D318`、`D313`、`D293`、`D249`）条目清晰分流，不扩大重构边界。
5. **零生产期双跑 `Txx`、四单串行可验证落地**：采用导出副本双树离线逐节点对拍工具 `compiler/tools/solver_diff.ts` + `tools/impact_scan.ts` 守住零意外语义差异（白名单精确锁定 `Q1` 两项与 4 处崩溃消除），不在生产检查器内留第二套平行推导（恪守 SOP §4.1 第 7 条）。拆为 `C-1`（求解器核心与双树对拍工具）→ `C-2`（字面量/容器/控制流四壳迁移、退役 `FlexMask`、关 `D327`/`D348`）→ `C-3`（单趟实例化、退役 `D41` 四表、关 `D41`/`D308`/`D282`/`D331`/`D347`）→ `C-4`（显式栈根治 `D139`、性能实测与收尾）。**`## 待用户裁定项` 为“无”**（`Q1` 两项已拍板）；拆单与实施窗口（基于已合入的 `S2.8-0` 盘点，推荐**方案 1：与零前端改动的 `S2.8` 并行推进**）在设计卡复核通过后呈报用户拍板。

---

## 1. 现状盘点（对应交接单 A.1～A.6 与 SOP §4.2 第 1 项）

### 1.0 基准 `HEAD` 与 `verify/decl_check/` 模块规模（实测）

- **基准 `HEAD`**：`b0381a12deeb99791eb7a504e5b04dd0a287b5ee`（`origin/develop` = `699aaf6a`）
- **实测命令**：`wc -l compiler/src/verify/decl_check.ts compiler/src/verify/decl_check/*.ts`

| 文件 | 实测行数 | 职责角色 |
| :--- | ---: | :--- |
| `verify/decl_check.ts` | 149 | 薄编排入口 `checkDeclRules` 与包级 `impl` 重叠检查 |
| `verify/decl_check/codes.ts` | 240 | 诊断码常量与修复建议表 `FIX` |
| `verify/decl_check/type_utils.ts` | 427 | 标量/内建常量集、`substSelf`、`keyOf`、`OPAQUE` |
| `verify/decl_check/impl_pat.ts` | 325 | P-24 `impl` 目标模式匹配与合一 |
| `verify/decl_check/decl_index.ts` | 705 | 按 `DeclKey` 唯一名建表 `buildIndex` 与 `pickProvider` |
| `verify/decl_check/context.ts` | 767 | `DeclCheckCtx`（28 叶字段）、`effect`、`diag`、`noteCall`/`noteCtor` 与四张归并表 |
| `verify/decl_check/ctfe.ts` | 818 | 别名环、CTFE、`normalizeTy`、`commitTy`、`showType` |
| `verify/decl_check/bounds.ts` | 1,400 | 泛型约束、类型集、擦除叶子校验、错误声明 |
| `verify/decl_check/literals.ts` | 242 | 字面量家族、范围精度 `litRangeCheck`、`literalCompatCo`、`literalOnly`/`literalValued` |
| `verify/decl_check/compat.ts` | 665 | `compatCo`、`joinCompatTy`、**`FlexMask`/`FlexType`/`joinFlexFallbackTy`**、`derefOf` |
| `verify/decl_check/operators.ts` | 591 | `unifyForParam`、**`unifyFlexForParam`**、`instantiateSig`、`memberCallSig`、`opCallOf` |
| `verify/decl_check/call_sig.ts` | 1,568 | `sigOf`、`callArgTys`、`lvalueType`、`typeSetMethodSig`/`typeSetAssocFuncSig`、`assocAmbig` 写入 |
| `verify/decl_check/synth.ts` | 1,301 | `synth`、`synthSettled`、`probeType`、`commitValueTy`、**`resolveExprType`/`resolveExprTypeFlex`**、`synthShell`、`shellArmEnv`、`inferCtorFieldArg` |
| `verify/decl_check/unprovable.ts` | 324 | `reportUnprovable`、`noteGenericFnValue`、`assertProvableOperand`、`fillExtOpaque`、`commitDiscardedTy` |
| `verify/decl_check/probe_guard.ts` | 69 | 探阶段纯性自检 `probeGuard` / `probeSelfCheck` |
| `verify/decl_check/member_access.ts` | 475 | 成员与字段存在性 `E0339` |
| `verify/decl_check/patterns.ts` | 773 | 模式检查、穷尽性、`PatternLiteral.ty` 回写、`checkConstruct` |
| `verify/decl_check/post_inst.ts` | 996 | 实例化后两阶段复查（`E0305`/`E0340`/`E0515`），消费 `callInst`/`ctorInst` |
| `verify/decl_check/check.ts` | 2,638 | `check`、`checkNode`、`checkShellRules`、`checkRulesAt`、`leafCompat`、`resolveBinaryOperands`、`checkLitContainer`、`stmtCheck` |
| `verify/decl_check/decl_rules.ts` | 971 | 顶层声明检查与模块末尾结算 `settleModuleChecks` |
| **合计（1 入口 + 19 模块）** | **15,444** | — |

---

### 1.1 A.1 现行推导流程盘点（对照架构指南 §5 坑 5、坑 7）

1. **主入口与双向检查流**：
   - 语句级入口 `stmtCheck`（`check.ts:2068`）对值位置调用 `check(dc, e, want, env, where)`（`check.ts:2012`，内部走 `checkWithDiscard` `:1984`）；对无期望或丢弃位（如表达式语句、块尾）调用 `checkWithDiscard(..., discarded = true)` 或 `checkRules`（`check.ts:824`）。
   - `checkNode`（`check.ts:2027-2066`）承担三类结构下推：① 控制流四壳转交 `checkShellRules`（`:2029`）；② `OwnExpr` 透传并复制内层 `ty`（`:2030-2035`）；③ 同形 `TupleExpr`/`ArrayLitExpr` 剥可空层写 `NullLift` 并逐位递归 `checkNode`（`:2036-2062`）。其余叶子先走 `leafCompat`（`:2064`），再走 `checkRules`（`:2065`）。
   - `checkRules`（`check.ts:824`）进入 `inSettleExtent` / `settleOptChains`（`synth.ts:189-216`，`?.` 去糖）后调 `checkRulesAt`（`check.ts:865`），并对 `CallExpr`/`IndexExpr`/`OptChainExpr` 补调 `fillExtOpaque`（`:828, 834`）。
   - 自底向上推导入口 `synth`（`synth.ts:218`）→ `synthSettled`（`synth.ts:223`）→ `synthRaw`（`synth.ts:759`）；无副作用试探入口 `probeType`（`synth.ts:257`）包在 `probeBegin()` / `probeEnd()` 内，通过 `effect()`（`context.ts:290`）屏蔽写入。
2. **字面量提交点与分散写入**：
   - 字面量定型由 `literals.ts` 定义目标类型计算 `literalTyOf`（`:23`）、范围检查 `litRangeCheck`（`:75`）与 `negLitRangeCheck`（`:95`）、兼容链 `literalCompatCo`（`:134`）、形状判断 `literalOnly`/`literalValued`/`scalarLiteralOnly`（`:202-242`）。
   - 实际 AST `e.ty` 写入分散在 **9 个模块 / 11 处直接写点**：`ctfe.ts:615`（`commitTy` 辅助）、`synth.ts:232`（`synthSettled`）、`synth.ts:242-249`（`commitValueTy`）、`check.ts:441`（`leafCompat` 按期望定型兜底）、`check.ts:924`（`LiteralExpr`）、`check.ts:938`（`NullExpr`）、`check.ts:967-968`（`-LiteralExpr`）、`check.ts:993, 1016, 1023, 2033`（一元与 `OwnExpr`）、`check.ts:1244, 1272`（算术与移位）、`context.ts:737`（`commitExtOpaque`）、`unprovable.ts:312-324`（`commitDiscardedTy`）、`patterns.ts:314`（`PatternLiteral.ty`）。
   - **架构问题**：因为 `synth` 是无期望自底向上、`checkRulesAt` 是带单向 `expected` 自顶向下，导致每个表达式经常在 `leafCompat` 跑一遍 `synth`（不带 `expected`）、在 `resolveBinaryOperands`/`resolveExprTypeFlex` 跑 2～4 遍 `probeType` 试探、再在 `checkRulesAt` 跑一遍 `sigOf`/`checkRules` 真正提交。全仓 `ty_audit` 实测 7,380 单元调用 `typeOf`/`synth` **647,867 次**（平均每有效值节点重复求值 **5.67 次**），且 `IdentExpr`/`CallExpr`/`FieldExpr`/`IndexExpr` 在全仓出现 **4,537 次“时而推不出、时而推得出”**。
3. **四种控制流壳的值位与丢弃位（对照架构指南坑 5、坑 7）**：
   - `core/ast.ts:1075` `shellOf(e)` 将 `IfExpr`/`MatchExpr`/`CatchExpr`/`BinaryExpr("??")` 抽象为 `Shell`，各臂作用域统一走 `shellArmEnv`（`synth.ts:134`）。
   - **现状割裂**：控制流壳逻辑仍分布在 **5 处**：
     1. `check.ts:1815-1970` `checkShellRules`：读显式布尔 `discarded`；`unified` 路径逐臂走 `checkNode`（守住坑 5，转换链只挂叶子）；非 `unified` 非 `discarded` 且 `expected === null` 时对 `if`/`match` 先调用 `resolveExprTypeFlex` 试探合流，合流失败再手工重遍历各臂调 `joinFlexFallbackTy` 报 `E0345`（`:1837-1880`），对 `catch`/`??` 单独在 `a.kind === "unwrap"` 分支手算 `armWant`（`:1888-1913`）；然后对 `armWant !== null` 的 `if`/`match`/`catch` 另起一段 `if` 分支调用 `checkNode`（`:1948-1959`），其余落入 `blockLits` / `checkRules` + `commitDiscardedTy`（`:1960-1968`）。
     2. `synth.ts:405-489` `resolveExprTypeFlexInner` 壳分支：独立重实现四壳的两遍试探合流（Pass 1 约束臂、Pass 2 兜底 `joinFlexFallbackTy`）。
     3. `synth.ts:682-748` `synthShell`：第三次实现四壳合流，且在 `coalesce` 分支直接发 `E0345` 诊断（`:700, 704`），打破了 `synth` 与 `check` 职责边界。
     4. `unprovable.ts:265-293` `assertProvableOperand`：第四次拆解 `shellOf` 逐臂判可证性（守坑 7）。
     5. `unprovable.ts:312-314` `commitDiscardedTy` 与 `synth.ts:242-249` `commitValueTy`：兜底给探不出的壳写 `void`。
   - **坑 5 / 坑 7 现状风险**：`checkShellRules` 中 `if`/`match`/`catch` 与 `??` 在 `:1948` 的处理仍不对称（`??` 未进 `:1948` 的 `checkNode` 块，依赖 `synthShell` 在 `:700, 704` 侧向报错）；同时 `checkRulesAt` 对 `UnaryExpr("*")`（`:984-986`）遇字面量直接 `return` 既不报码也不写 `ty`（即 `D327`），`NewExpr`（`:816`）与 `ConstructExpr`（`:1537-1603`）下推后遗漏节点自身 `ty` 写入（即 `D282`、`D331`），均为坑 7 Fail-Closed 边界的裂缝。

---

### 1.2 A.2 补丁清单（精确 `文件:行号` 与实测命中）

#### A.2.1 `FlexMask` 及 `G-41` 相关手写补丁（`git grep` 实测共 132 处，分布 5 个文件）

- **实测命令**：`git grep -nE 'FlexMask|FlexType|fixedFlex|joinFlexFallbackTy|unifyFlexForParam|resolveExprTypeFlex' compiler/src/`

| 文件 | 命中数 | 精确行号与符号 | 它在补哪种缺口 |
| :--- | --: | :--- | :--- |
| `verify/decl_check/compat.ts` | 14 | `FlexMask`（`:60-65`）、`FlexType`（`:67-70`）、`fixedFlex`（`:72`）、`joinFlexFallbackTy`（`:81-131`） | 因缺少真正的局部推断变量，只能给已提前落成 `i64`/`f64` 的 `TypeExpr` 附挂一棵递归平行掩码树 `FlexMask`，再手写交换律/结合律合并函数防止 `fixed i64` 被静默宽化为 `f64`（`S2`） |
| `verify/decl_check/synth.ts` | 81 | `inferCtorFieldArg`（`:279-329`）、`isDeferrableLitExpr`（`:332-347`）、`resolveExprTypeFlex`（`:354-370`）、`resolveExprTypeFlexInner`（`:381-676`） | 在单趟 `synth` 之外平行建立了一套带 `hint`/`peer`/`allowFallback`/`depth` 标志的只读试探解释器（约 300 行），对壳/二元/元组/数组各跑 Pass 1（约束）与 Pass 2（兜底）两趟 |
| `verify/decl_check/check.ts` | 22 | `resolveBinaryOperands`（`:447-485`）、`checkLitContainer`（`:501-565`）、`BinaryExpr(..)`（`:1051-1053`）、`ConstructExpr` 变体（`:1531`）、`checkShellRules`（`:1838-1878`）、`ForStmt` 区间（`:2395-2397`） | 6 处消费点各自手工编写“先查 `allowFallback: false` → 落空再查 `resolveExprTypeFlex` → 调 `joinFlexFallbackTy` → 失败补报 `E0345`”的样板逻辑 |
| `verify/decl_check/operators.ts` | 11 | `unifyFlexForParam`（`:103-131`）、`instantiateSig` 步骤 `3b`（`:234-253`） | 泛型调用实参合一不得不把 `unifyForParam` 同步包装成带 `FlexMask` 定位的 `unifyFlexForParam`，并在 `instantiateSig` 末尾增补 `fallbackArgTys` 二次循环 |
| `verify/decl_check/call_sig.ts` | 4 | `callArgTys`（`:69-74`） | 为配合 `instantiateSig` 两阶段，每个调用点的每个实参都被同时试探 `constrained`（`allowFallback: false`）与 `fallback`（`allowFallback: true`）两遍 |

#### A.2.2 `D41` 残余四张多趟归并记账表（`git grep` 实测共 38 处，另 `noteCall`/`noteCtor` 调用点 21 处）

- **实测命令**：`git grep -nE 'callInst|ctorInst|assocAmbig|assocOverlap' compiler/src/`（38 处）；`git grep -nE 'noteCall\(|noteCtor\(' compiler/src/verify/decl_check/`（21 处：`call_sig.ts` 14、`check.ts` 3、`operators.ts` 2、`synth.ts` 1、`unprovable.ts` 1）

| 文件 | 命中数 | 精确行号 | 读写角色 | 它在补哪种“多次求值”或“下推缺口” |
| :--- | --: | :--- | :--- | :--- |
| `verify/decl_check/context.ts` | 16 | `:56-59`（接口）、`:101-102, 144, 147`（建表，计入 `patch_census` **T = 4**）、`:249-252`（挂载）、`:368, 373`（`putCallInst`/`putCtorInst` 写）、`:383, 413`（`noteCall`/`noteCtor` 读与优先级归并） | 定义 + 读写 | 同一调用/构造节点先在无期望的 `synth`（`prio=1`，带占位掩码 `ph`）求值，又在带期望的 `check`（`prio=2`）再求值；用 `Noted<T>{v, prio, ph}` + `mergeArgs` 做跨趟优先级覆写与占位让位 |
| `verify/decl_check/decl_rules.ts` | 6 | `:874`（`callInst`）、`:876`（`ctorInst`）、`:881-883`（`assocAmbig`/`assocOverlap`/`callInst`）、`:895`（泛型函数作值扫描查 `callInst`） | 模块末尾结算读 | 因早一趟无期望求值必定产生占位或选不出多候选关联函数，不敢当场报 `E0345`/`E0518`，只能延后到 `settleModuleChecks` 遍历四表统一结算；另需全文件再扫一遍 `IdentExpr` 检查无注解的泛型函数值 |
| `verify/decl_check/call_sig.ts` | 4 | `:641`（写 `assocAmbig`）、`:652`（写 `assocOverlap`）；另有 `:639, 769` 注释；以及 `noteCall` 11 处（`:258, 308, 419, 430, 450, 464, 559, 708, 739, 1421, 1437`）与 `noteCtor` 3 处（`:604, 778, 798`） | 写 | `sigOf` 在多趟求值中被无期望路径先调用，遇到多候选 `W.mk()` 选不中时只能先记 `assocAmbig`/`assocOverlap` 而不当场报 `E0518` |
| `verify/decl_check/post_inst.ts` | 2 | `:930`（遍历 `callInst`）、`:938`（遍历 `ctorInst`） | 模块末尾复查读 | `settlePostInstantiations` 借用这两张私有表收集需要做两阶段实例化复查（`E0305`/`E0340`/`E0515`）的调用/构造节点 |
| `verify/decl_check/probe_guard.ts` | 2 | `:47-48` | 纯性监控 | 探阶段自检监控这 4 张表不被 `probeType` 意外写入 |
| `verify/decl_check/unprovable.ts` | 1 | `:179`（读 `assocAmbig.has(e)`）；另有 `:246` 调 `noteCall` | 抑制级联读 | 防止多候选关联函数在无期望那趟先被 `reportUnprovable` 误报成 `E0348`（实为 `E0518` 或待期望消解） |
| `verify/decl_check/check.ts` | 1 | `:1724`（注释）；另有 `noteCtor` 3 处（`:1540, 1542, 1734`） | 写 | 结构体/变体构造及单元变体 `O.N` 按期望记 `ctorInst` |
| `verify/decl_check/operators.ts` | 0（调 `noteCall` 2 处） | `:342, 354`（`memberCallSig` 调 `noteCall`） | 写 | 方法调用经 `memberCallSig` 写入 `callInst` |
| `verify/decl_check/synth.ts` | 1 | `:254`（注释）；另有 `:926` 调 `noteCall` | 写 | 关联常量静态路径经 `noteCall` 记 `implId` |
| `backend/js/gen.ts` / `borrow_cfg/build.ts` | 4 / 1 | `gen.ts:4801, 5276, 5351, 5882`；`build.ts:321` | **仅注释提及** | 下游早已改为只读 Core AST 节点的 `e.inst?.call` / `e.inst?.ctor`，**不访问 `dc.ledger` 四表** |

---

### 1.3 A.3 补丁指标基线（实测对照 `r15-s4-accepted`）

- **基准标签核实**：经 `git rev-parse r15-s4-accepted` 核实，**`r15-s4-accepted` 注释标签在本仓库中存在**（tag 对象 `9a19db583e979625cf7fb7e9eacb54e8893b24ad`，指向 S4 验收文档提交 `3acaaf60`，其 `compiler/` 代码树与 [R15 验收报告](../../tests/2026-11-06_r15_acceptance.md) §6 记载的 `8b6fb48b` 完全一致）。
- **实测命令**：`D=$(mktemp -d) && git archive r15-s4-accepted | tar -x -C "$D" && python3 docs/tests/patch_census.py compiler "$D/compiler" && rm -rf "$D"`

| 统计范围 | S | F | T | R | W | K | G |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| **`r15-s4-accepted`（`3acaaf60`/`8b6fb48b`）全仓基线** | 77 | 25 | 6 | 278 | 98 | 36 | 22 |
| **`D41` 记载的 R15 G1 全仓目标** | ≤ 37 | ≤ 17 | ≤ 1 | — | ≤ 72 | ≤ 28 | ≤ 8 |
| **`HEAD = b0381a12` 全仓实测（对 S4 增减）** | **66（-11）** | **27（+2）** | **9（+3）** | **277（-1）** | **125（+27）** | **41（+5）** | **10（-12）** |
| 其中：**`verify/decl_check*`（1 入口 + 19 模块）实测** | **6** | **4** | **4** | **124** | **35** | **0** | **6** |
| 其中：**`r15-s4-accepted` 原 `verify/decl_check.ts`** | 32 | 4 | 2 | 147 | 29 | 0 | 15 |
| 其中：**S4 之后新增的非 `decl_check` 子系统增量** | +15 | +5 | +1 | +22 | +21 | +5 | -3 |

**增减账目拆解（解释为何全仓高于旧 G1 目标）**：
1. **`decl_check` 自身**：`T = 4`（`context.ts:101, 102, 144, 147`）**100% 是 `D41` 四张归并记账表**（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）；`S = 6`（`synth.ts` 4、`literals.ts` 1、`type_utils.ts` 1）；`W = 35`（拆分 19 模块 + `resolveExprTypeFlexInner` 等新增 6 个 `switch (x.kind)`）；`K = 0`；`G = 6`（条文级 `grouped`/`pipe` 读取：`check.ts` 5、`decl_rules.ts` 1）。
2. **非 `decl_check` 增量（不在切片 C 范围内）**：R15 之后主线落地了 `S2.2`–`S2.7`（句柄、Arena、GC、共用降级层），引入 `backend/lower/`（`S +12, F +5, T +2, W +14, G +1`）、`verify/borrow_cfg/types.ts`（`S +2, F +1, W +11`）、`verify/ownership_checker.ts`（`S +7, T -2, W +4`）、`runtime/jrt.ts`（`W +1, K +5`），另 `sema/types.ts` 已删除（`S -6, F -3, W -9`）。因此切片 C 的补丁指标目标须**同时约束 `decl_check*` 子表净降（`T → 0`）与全仓净降**（见 §4.3）。

---

### 1.4 A.4 注解契约清单（全部生产者与下游消费者，实测）

所有检查器产出、挂载于 Core AST（且全部登记在 `core/ast.ts:90` `NON_CHILD_KEYS` 中）的注解字段及其全部读写方如下（基于 `HEAD = b0381a12` `git grep` 全量盘点）：

| 注解字段（定义位置） | 唯一生产者（`verify/decl_check/`） | 全部下游消费者（`文件` 及用途） | 重构契约要求 |
| :--- | :--- | :--- | :--- |
| **`Expr.ty`**（`core/ast.ts:30`） | `ctfe.ts:615` (`commitTy`)、`synth.ts:232`、`check.ts:441, 993, 1016, 1023, 2033`、`context.ts:737`（重构后收口至 `solver.ts` 唯一提交点） | `verify/ty_coverage.ts`（覆盖断言）、`verify/borrow_cfg/{build,types,ir}.ts`、`verify/ownership_checker.ts`（63 处）、`verify/flow_summary.ts`、`verify/arena/arena_ownership.ts`、`verify/gc/{gc_cycle_graph,gc_ownership}.ts`、`verify/decl_check/post_inst.ts`、`backend/lower/{gc_roots,gc_guards}.ts`、`backend/js/{gen,arena_elide,arena_emit}.ts`、`tools/ty_audit.ts` | **强不变式**：零诊断程序每个值位置节点必带规范化 `TypeExpr`、零 `OPAQUE`、零 `InferVar`、每节点仅提交 1 次（E36 冲突 = 0）；`D308` 修正类型集泛型体内字面量 `e.ty` 落 `T` |
| **`Expr.coerce`**（`core/ast.ts:31`） | `check.ts:293, 315, 328, 703, 2045`、`compat.ts:593, 597` | `verify/borrow_cfg/ir.ts`、`verify/ownership_checker.ts`（6 处：`ToDyn`/`HeapUnbox`/`RcheckGuard`）、`verify/gc/gc_cycle_graph.ts`（2 处：`ToDyn`/`ToHeapDyn`）、`backend/js/gen.ts`（27 处：发射转换与擦除） | **只挂叶子节点**（守坑 5），8 种 `Coercion` 变体定义与顺序不变 |
| **`Expr.inst.call`**（`core/ast.ts:32, 66-72, 79`） | `context.ts:369` (`putCallInst`)，经 `call_sig.ts` / `operators.ts` / `synth.ts` / `unprovable.ts` 调用 | `verify/decl_check/post_inst.ts`（重构后直接读 AST 节点 `e.inst.call`）、`verify/gc/gc_cycle_graph.ts`、`backend/lower/{gc_guards,gc_roots,index}.ts`、`backend/js/{gen,arena_elide}.ts` | `CallInst` 5 字段（`recvTy`/`implArgs`/`dictArgs`/`recvDicts`/`implId`）结构与语义完全保持，改为单趟一次写入 |
| **`Expr.inst.ctor`**（`core/ast.ts:80`） | `context.ts:374` (`putCtorInst`)，经 `call_sig.ts` / `check.ts` 调用 | `verify/decl_check/post_inst.ts`、`verify/borrow_cfg/build.ts`（构造实参判 `IsView`）、`verify/gc/gc_cycle_graph.ts`、`backend/js/gen.ts`（结构体/枚举/内建容器实例字典） | 保持不变，改为单趟一次写入 |
| **`Expr.inst.binop`**（`core/ast.ts:81`） | `check.ts:1243, 1271, 1299` | `backend/js/gen.ts`（标量二元运算宽标签，用户 `@operator` 节点严禁写入） | 保持不变，由求解器结果标量名一次性写入 |
| **`Expr.inst.callParamModes`**（`core/ast.ts:83`） | `context.ts:378` (`putCallParamModes`)，由 `check.ts:364, 1366` 调 | `backend/lower/gc_roots.ts`（3 处：W2-4 借用形参实参入影子槽判定） | 保持不变，随 `InstCall` 求解一次写入 |
| **`Expr.ext`**（`core/ast.ts:37`） | `context.ts:738` (`commitExtOpaque`) | `verify/ownership_checker.ts`（`Tok_ext` 保守视图来源）、`tools/ty_audit.ts`（外部不透明按来源统计） | 保持不变（`"import_c" | "package"`） |
| **`ForStmt.iterFn` / `itemTy` / `secondTy`**（`core/ast.ts:748`） | `check.ts:2436, 2550-2551, 2592-2593` | `verify/ty_coverage.ts`（`iterFn` 豁免）、`verify/borrow_cfg/build.ts`、`backend/lower/{gc_guards,gc_roots}.ts`、`backend/js/{gen,arena_elide}.ts`、`tools/ty_audit.ts` | 保持不变 |
| **`CatchExpr.binderTy`**（`core/ast.ts:504`） | `check.ts:1930` | `verify/borrow_cfg/build.ts`、`backend/lower/{gc_guards,gc_roots}.ts`、`backend/js/arena_elide.ts` | 保持不变 |
| **`PatternLiteral.ty`**（`core/ast.ts:630`） | `patterns.ts:314`（B2a `D309` 落地） | `backend/js/gen.ts`（`pat()` 仅读 `p.ty` 发射标量/浮点/类型集模式匹配） | 保持不变 |

> **关键结论**：切片 C **不改变上述任何一条对外注解契约**（唯一预期变化是 `D308` 将类型集泛型体内整数字面量的 `e.ty` 从误落的 `i64` 修正为规范要求的 `T`，下游 `gen.ts` 已在 B2a 支持按类型集形参发射 `rt.litForType`），且 `verify/effect_inferencer.ts`、`verify/bounds_prover.ts`、`verify/ownership_checker.ts`、`backend/lower/`、`backend/js/gen.ts` **零语义接口破坏**。

---

### 1.5 A.5 同根缺陷分类（14 条逐条在 `HEAD = b0381a12` 实测，含首轮验收新登记 `D347`/`D348`）

- **实测方法**：对每条台账构造最小复现 `.jn`（或直接复跑验收留出探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/`）运行 `node compiler/src/jenny.ts check`（`D308` 另用 `frontendRun` + `coreOf` 打印 Core AST `LiteralExpr.ty`；`D139` 另做 CLI 子进程二分测栈溢出极限）。

| 编号 | 现行台账状态 | `HEAD = b0381a12` 实测结果 | 代码根因定位 | 分类判定 | 切片 C 处置 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **`D41`** | 部分关闭（已排期切片 C） | `patch_census`：`decl_check/context.ts` `T = 4`（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`，共 38 处引用） | 单趟无约束变量导致同一调用/构造被无期望与有期望反复求值，须维护四张优先级归并与延后结算表 | **同根（已纳入）** | **随 `C-3` 根本关闭**（四张跨趟归并表删除） |
| **`D139`** | 开放 | CLI 二分实测 `add` 最大 **544 项**；545 项在 `checkRulesAt` (`check.ts:1246`) ↔ `checkRules` (`:827`) 触发 `RangeError: Maximum call stack size exceeded` | 表达式遍历/求值直接依赖 JS 调用栈深度，栈帧每多局部变量即压缩余量 | **同根（已纳入）** | **随 `C-4` 根本关闭**（显式堆工作栈迭代，目标 ≥ 2,000 项） |
| **`D308`** | 开放 | `generic_numeric<T: Numeric>` 中 `x + 1`、`x == 1` 与 `generic_float<T: Float>` 中 `x.total_cmp(1)` 三个 `LiteralExpr("1")` 的 `e.ty` 实测全为 **`i64`**（非 `T`） | `literals.ts:28-36` `literalTyOf` 中 `scalarOf(T)` 对类型集形参 `T` 返回 `T`，但 `T in INT_RANGES` 为 `false`，回落到 `nameTy("i64")` | **同根（已纳入）** | **随 `C-3` 根本关闭**（`TypeSetLit` 约束通过后将 `?int`/`?float` 绑定为 `T`，并核验 `gen.ts` `litForType` 全绿） |
| **`D347`** | 开放（首轮验收新登记；用户 `Q1` 选 A 拍板随切片 C 关闭） | `d347_generic_null_cmp.jn`：`id(null) == null`、`id(null) == 5`、`id(null) == o`（`o: i64?`）均零诊断放行，仅对照 `eqq(null, null)` 报 1 条 `E0345` | `check.ts:455, 1300` + `call_sig.ts:246-258` + `context.ts:325-326`：比较位早趟 `synth(id(null))` 无期望产出占位字符串 `TypeName("T")`（`prio=1`, `instUndet=[true]`），下一趟 `checkRules(e.left, lt)` 将该占位名 `T` 作为非空 `expected` 回传 `instantiateSig`（`prio=2`），使 `retPat=T` 与 `expected=T` 自绑定为 `instUndet=[false]` 淹没未定标记 | **同根（`Q1` 选 A 纳入）** | **随 `C-3` 根本关闭**（`?T` 为真实 `InferVar` 绝不自绑定、`?null` 按 `FC-5`/`D122` 禁绑 `?T`，`f1`～`f3` 均报 `E0345`，写入 `C-3` 预期差异白名单并补 `spec_corpus` 反例） |
| **`D282`** | 开放 | `var h: heap Vec<i64> = new heap Vec.new()` 抛 `TyCoverageError`（`CallExpr` 缺 `ty`） | `checkNewExprRules` (`check.ts:816`) 对操作数 `Vec.new()` 只走 `checkRules`（无 `leafCompat` 写入 `ty`），`synth` 推出 `Vec<<opaque>>` 且从未把 `expected.inner` 绑定到 `CallExpr.ty` | **同根（自然消失）** | **随 `C-3` 根本关闭**（`NewExpr` 将 `Vec<i64>` 作为约束下推给 `Vec.new()` 的 `?T`，单趟提交 `e.ty = Vec<i64>` 与 `inst.ctor = [i64]`） |
| **`D331`** | 开放 | `var b: Bag<i64> = Bag { items: Vec.new(), n: 1 }` 抛 `TyCoverageError`（`ConstructExpr` 缺 `ty`） | `synth` 对 `Bag { items: Vec.new(), n: 1 }` 因 `items` 无约束而返回 `null`；`checkRulesAt` `ConstructExpr` (`check.ts:1490-1541`) 用 `expected` 推出 `ctorArgs=[i64]` 记 `noteCtor`，却未给 `ConstructExpr` 节点写 `e.ty` | **同根（自然消失）** | **随 `C-3` 根本关闭**（`InstCtor` 单趟用 `Bag<i64>` 求解 `T := i64`，同时提交 `ConstructExpr.ty = Bag<i64>` 并将 `Vec<i64>` 下推给 `items`） |
| **`D327`** | 开放 | `fn f() -> i64 { return 1 +* 2 }` 抛 `TyCoverageError`（`UnaryExpr("*")` 缺 `ty`） | `checkRulesAt` `UnaryExpr("*")` (`check.ts:977, 984-986`)：`synth(dc, 2, env)` 返回 `null`，因 `literalOnly(2)` 为真跳过报错直接 `return`，既不报 `E0345` 也不写 `e.ty` | **同根（自然消失）** | **随 `C-2` 根本关闭**（求解器中 `2` 为 `?int`，解引用约束要求 `TypeRef`，结算时对非引用标量走 `derefOf` 稳定报 `E0345` 并落哨兵） |
| **`D348`** | 开放（首轮验收新登记） | `d348_shell_cast_recv.jn`：`(if c { 1 } else { 2 }).as<i64>()` 抛 `TyCoverageError`（`CastExpr` 缺 `ty`）；`match` / 浮点臂同崩，先绑定再 `.as` 正常 | `synth.ts:856-861` `CastExpr` 调 `synth(e.target)` 对全无约束字面量壳返回 `null` 且 `literalOnly(IfExpr)` 为 `false` 导致 `synth` 返回 `null`；`checkRulesAt` 无 `CastExpr` 专支落入 `default` (`check.ts:1780-1790`) 漏写 `CastExpr.ty` | **同根（自然消失）** | **随 `C-2` 根本关闭**（`CastExpr` 以 `ShellContext = value` 收集 `e.target` 使壳兜底定型并同步提交 `CastExpr.ty`；写入 `C-2` 预期差异白名单并补 `spec_corpus` 正例） |
| **`D295`** | **台账已标注已验收（未归档）** | `[(1, 2)] == [(1, 2)]` / `match (1, 2)` 均 exit 0；`[] == []` 报 2 条 `E0312`（零 `TyCoverageError`） | 已于 2026-11-27 随 `G-41` 根治并验收（报告 `2026-11-27_g41_literal_natural_type_acceptance_rework5.md`），仅尚未迁至 `compiler_archive.md` | **已关闭（无需处理）** | 不进本切片；归档时移入 `compiler_archive.md` |
| **`D250`** | 开放（实测已修待关账） | 原探针 `h12_typeid_view_neg.jn` 实测报 **4 条 `E0340`**、`h13b_shadow_generic_renamed.jn` 报 **1 条 `E0340`**，完全满足关闭条件 | 已由 `post_inst.ts`（`T-20261127-s2-4-prep-cleanup`）统一两阶段实例化复查顺手根治，仅台账未更新关闭 | **不同根（且已修）** | 不进本切片；另起小单核实补语料并关闭台账 |
| **`D318`** | 开放 | `T.mk(v)`（`<T: A \| B>` 用户 `impl` 关联函数）：值位报 `E0348`，语句位抛 `TyCoverageError` | `call_sig.ts:1459` `typeSetAssocFuncSig` 只查 `BUILTIN_FUNCS`，未查用户 `impl` 提供者 `pickProvider`（与约束求解器机制正交） | **不同根** | 不进本切片（宜入模块清债小单）；**注意**：重构后语句位 `T.mk(1)` 若由 `TyCoverageError` 转为 `E0348`（与值位一致），预先记入 §5.1 白名单 |
| **`D313`** | 开放 | `var b: Bx<f32> = Bx { v: 1 }; b.v = 2.5` 报 `E0313`“浮点字面量 `2.5` 不能定型为 `T`” | `call_sig.ts:998-1000` `lvalueType` 取字段类型 `f.type` 时未按 `cur` 的泛型实参 `lastTypeArgs(cur)` 调用 `substTypeParams`（左值类型查询单点遗漏，非约束求解机制问题） | **不同根** | 不进本切片（独立约 8 行修复，宜入 `decl_check` 清债小单，不与切片 C 混单） |
| **`D293`** | 开放 | `pub fn k1(x: Bx<Holder.Item>) -> i64` 报 `E0347`“`Holder.Item` 既不是类型也不是已知的关联常量” | 位于上游名字解析阶段 `resolve/resolver.ts:297, 337`（`resolveTypeArgAsConstExpr` 先于关联投影归一） | **不同根** | 不进本切片（属 `resolve/` 阶段，与 `decl_check` 求解器完全无关） |
| **`D249`** | 开放 | `trait Get<T> { fn get(self) -> T }` 配 `fn via_get<T: Get<str>>(t: T) -> str { return t.get() }` 报 `E0345` | `operators.ts:364-367` `boundMemberSig` 仅调 `substSelf`，未将 trait 级类型形参（`Get<str>` 的 `T := str`）先于调用方同名形参 `T` 做作用域隔离代换 | **不同根** | 不进本切片（属泛型 trait 约束签名实例化作用域污染，宜单开小单修 `boundMemberSig`） |

> **分类汇总（共 14 条）**：切片 C 实施完成时应关闭的台账共 **8 条**：已纳入 3 条（`D41`、`D139`、`D308`）+ `Q1` 选 A 批准关闭 1 条（`D347`）+ 同根自然消失 4 条（`D282`、`D331`、`D327`、`D348`）。不进本切片 6 条：已关闭/已修 2 条（`D295`、`D250`）+ 不同根 4 条（`D318`、`D313`、`D293`、`D249`）。

---

### 1.6 A.6 回归基线数字（全部在 `HEAD = b0381a12` 实测）

| 门禁 / 指标 | 实测命令 | `HEAD = b0381a12` 实测结果 |
| :--- | :--- | :--- |
| **`SH/` 控制流四壳矩阵** | `cd compiler && node tools/soundness_matrix.ts --matrix=type --only=SH/`（核 `soundness_matrix.ts:5460-5558`） | **88 格全绿**（B2a 80 格：`if` 20 + `match` 19 + `catch` 19 + `??` 22；B2b 补 8 个浮点族接受格；0 异常） |
| **E27 视图逃逸矩阵** | `cd compiler && node tools/soundness_matrix.ts` | **1,206 组合**（接受 386、码不符 0、跳过 0、异常 **0**） |
| **E28 类型矩阵** | `cd compiler && node tools/soundness_matrix.ts` | **3,601 组合**（接受 1,666、码不符 0、跳过 1 `r14/Z7 parse`、异常 **0**） |
| **E29 规则矩阵** | `cd compiler && node tools/soundness_matrix.ts` | **960 组合**（接受 371、码不符 0、跳过 0、异常 **0**） |
| **E16 `spec_corpus`** | `cd compiler && node tools/spec_corpus.ts --strict` | **128 / 128 码覆盖**；共 **2,795 条**：`run` **2,773/2,773 通过**、`gap` 18（已命中 0、误报 0）、`known` 4（未修 4、已修 0） |
| **E36 `ty_audit`** | `cd compiler && node tools/ty_audit.ts --gate && node tools/ty_audit.ts` | **7,380 单元**（接受 2,840）：值位置有 `ty` **114,176**、缺 `ty` **0**（覆盖率 **100.0%**）、外部不透明 45（`package` 40 + `import_c` 5）；`typeOf` 求值 **647,867 次**，写入冲突 **0**，时而推不出时而推得出 **4,537**（`IdentExpr` 4,429、`CallExpr` 56、`FieldExpr` 51、`IndexExpr` 1）；检查器/gen 抛异常 **0/0** |
| **`impact_scan` 扫描全集** | 统计非 `docs/design/archive/` / `node_modules/` / `.git/` 的 `.jn`/`.jni` | 共 **6,938 个文件**（本单纯文档未改编译器，相对 `origin/develop` 代码差异 0） |
| **E38 检查耗时守卫** | `cd compiler && node tools/check_perf_guard.ts` | `opt16` **0.75s**（阈值 3s）、`add500` **1.14s**（阈值 2s）、`meth400` **2.94s**（阈值 5s），3/3 通过 |
| **`D139` 左深加法栈深极限** | CLI 子进程二分 `fn f(a: i64) -> i64 { return a + ... + a }` | 最大 **544 项**（545 项 `RangeError: Maximum call stack size exceeded`） |

---

## 2. 流水线逐阶段核对与 AST 触点清单（SOP §4.2 第 2、3 项）

### 2.1 按 `compiler_architecture_guide.md §1` 逐阶段消费方核对

| 流水线阶段 | 模块 | 切片 C 改动 | 平行表 / 裸名索引核查 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁 | `frontend/`、`syntax/` | **无改动** | 不改文法、不改 Surface AST |
| 2. Core 去糖与名字解析 | `core/`、`resolve/` | **无改动**（不增改 `core/ast.ts` AST 节点字段，不改 `NON_CHILD_KEYS`） | `InferVar` 仅存于 `decl_check/solver.ts` 内部类型 `InferTy`，**绝不写入 Core AST** |
| 3. 共享语义数据层 | `sema/{builtins*,type_names,bound_alias,predicates,type_subst,type_id}.ts` | **无改动** | 全仓类型索引继续统一经 `DeclKey` → `unameOfKey` / `nomName`，**零裸名索引表** |
| 4. 静态验证通道——类型检查 | `verify/decl_check/` | **核心重构**：新增 `solver.ts`（局部双向约束求解器）；重构 `check.ts`/`synth.ts`/`call_sig.ts`/`operators.ts`/`literals.ts`/`compat.ts`/`unprovable.ts`/`context.ts`/`decl_rules.ts`/`post_inst.ts`；退役 `FlexMask` 与 `D41` 四张旁注表 | **单一真值源**：`solver.ts` 是语句内表达式推导、合流、实例化与回写的唯一实现；删除 `resolveExprTypeFlex` 平行试探器；删除 `callInst`/`ctorInst`/`assocAmbig`/`assocOverlap` 四张旁注表（`decl_check` `T: 4 → 0`）；零模块级可变状态（`E37` 安全） |
| 5. 静态验证通道——下游检查 | `verify/{ty_coverage,borrow_cfg,ownership_checker,bounds_prover,effect_inferencer,arena,gc}.ts` | **无逻辑改动**（只读 A.4 冻结注解契约） | 零影子类型推导；`ty_coverage.ts` 覆盖断言全程保持开启 |
| 6. 共用降级层 | `backend/lower/` | **无改动**（只读 `e.ty`、`e.inst.callParamModes`、`ForStmt.itemTy`/`secondTy`、`CatchExpr.binderTy`） | 受 `E43` 守卫零 `verify/` 依赖 |
| 7. 参考后端与运行时 | `backend/js/gen.ts`、`runtime/jrt.ts` | **仅核验 `D308`**（`gen.ts` `literal()` 已在 B2a 支持 `TypeName(T)` 走 `rt.litForType`，`C-3` 实测确认零改动或极小对齐；`jrt.ts` **不改**） | 后端只读前端注解，不新增推导分支 |
| 8. 门禁与只读对比工具 | `tools/solver_diff.ts`（新增只读工具）、`tests/`、`spec_corpus` | 新增双树逐节点对拍脚本 `solver_diff.ts`、新增 `D282`/`D331`/`D327`/`D308`/`D139` 正反例语料与单测 | 不改动既有验收线留出探针、不放宽任何既有门禁 |

### 2.2 全仓 AST 节点构造与浅拷贝触点清单（SOP §4.2 第 3 项）

**身份字段不变声明**：切片 C **不向 `core/ast.ts` 任何 AST 节点新增字段，也不修改 `NON_CHILD_KEYS`（`core/ast.ts:90`）**。

**关于会话内“节点 → `InferTy`”映射与 `patch_census` 计数的如实说明**：`SolveSession` 在单条语句的收集—求解—回写期间必然需要保存每个已访问表达式节点对应的 `InferTy`（语句结束即随局部对象销毁，**不是**跨趟持久化旁注表）。实施时有两种等价实现：① 使用 `new Map<Expr, InferTy>()`，则 `patch_census.py:26` 的字面正则会将其计入 `decl_check/solver.ts` `T = 1`——届时须按实施 SOP §4.1 在修复表如实登记“单语句局部会话映射、非跨趟旁注表，且 `decl_check*` 总 `T` 仍从 4 净降至 1”；② 按收集遍历序存进紧凑线性数组 `slots: { expr: Expr; ty: InferTy }[]`，仅出于顺序回写性能与内存局部性考虑，**绝不以“规避 `patch_census` 统计”作为数据结构选型理由**（无论选 ① 还是 ②，设计卡 §5.3 均如实写明口径，不掩盖结构状态）。

同时，为确保 `SolveSession` 收集与回写操作在同一批稳定 AST 节点上，以下为全仓在检查期可能被现场构造或浅拷贝的 `Expr`/`TypeExpr` 触点清单：

| 触点位置（`文件:行号`） | 构造 / 浅拷贝形态 | 对求解器的影响与应对 |
| :--- | :--- | :--- |
| `core/lower.ts:46-47, 59-63, 74-80` | `FieldInit` 简写展开、`copyFields` 浅拷贝、`PipeExpr → CallExpr` 构造 | 发生在 `coreOf(file)` 阶段（早于 `decl_check`），且按 `WeakMap` 记忆化，进入求解器时 AST 节点身份恒定 |
| `verify/decl_check/synth.ts:167-216`（`rewriteOptChain` / `settleOptChains`） | **`?.` 左侧为 `T ! E` 时在检查期原地改写/构造节点**（`OptChainExpr` 降级） | **关键触点**：`settleOptChains`（改显式栈迭代）必须在 `SolveSession.collect` 之前或按作用域进入壳/闭包体时先完成，保证收集与回写看到的是同一批 Core 节点 |
| `verify/decl_check/synth.ts:106` | `closureBodyEnv` 为无 `init` 的捕获临时合成 `{ ...e, kind: "IdentExpr", name: c.name }` | 仅用于查询外层变量 `env.get(c.name)`，直接改读 `env.get(c.name)` 即可，不经求解器、不挂注解 |
| `verify/decl_check/ctfe.ts:485, 517, 525, 529, 539-541, 574-640` | `normalizeTy` / `expandTargetAlias` / `stripOpaque` / `fillOpaque` 对 `TypeExpr` 浅拷贝 | `InferTy` 与 `TypeExpr` 均按结构值比较（`tyEquals` / 结构合一），**不依赖 `TypeExpr` 对象身份** |
| `verify/decl_check/bounds.ts:956-962`、`type_utils.ts:186`、`sema/type_subst.ts` | 泛型实参 / `Self` / 别名替换时对 `TypeExpr` 浅拷贝（均保留 `...x` 上的 `declKey` / `declSegs`） | 同上，按结构值处理且严守保留 `declKey`/`declSegs` |
| `verify/decl_check/context.ts:117-123, 282-283, 429, 437, 501` | 合成 `TypeName`（`declTy`、关联投影基类型切片） | 均附带正确 `declKey`/`declSegs`；`solver.ts` 构造标量 `TypeName` 统一复用 `nameTy` / `declTy` |
| `verify/decl_check/call_sig.ts:608`、`check.ts:358, 1513-1517, 1539`、`operators.ts:278` | 合成带实例实参的 `TypeName`、未定形参占位 `TypeName` | 重构后占位 `TypeName` 彻底由 `InferVar(?T)` 取代，不再靠“未定形参名字符串”伪装占位 |
| `verify/decl_check/check.ts:2131, 2144, 2195, 2200, 2234` | `AssignStmt` 逐段检查时浅拷贝 `{ ...s.target, path: [seg] }` 传给 `lvalueType` | 仅用于左值路径段类型查询，不进求解器回写表 |
| `backend/js/gen.ts:1378-1424, 2042-2090`、`backend/js/run.ts:537-541, 702`、`backend/lower/gc_typeinfo.ts:203` | 后端代码生成与测试块合成 | 发生在 `decl_check` 之后，只读已回写完毕的 Core AST |

---

## 3. 局部双向约束求解器设计（对应交接单 B.1～B.7）

### 3.1 B.1 局部推断变量、约束与合一规则（附规范语义保持证明）

#### 3.1.1 内部类型表示、推断变量种类与 `hasNaturalType`

求解器内部定义 `InferTy`（仅存在于 `decl_check/solver.ts` 局部会话内，回写 AST 前经 `zonk()` 100% 消解为 `TypeExpr`）：

```ts
export type VarId = number;

export type InferVarKind =
  | { readonly tag: "int"; readonly litExpr: Expr; readonly negLit?: { readonly negExpr: Expr; readonly digits: string } }
  | { readonly tag: "float"; readonly litExpr: Expr }
  | { readonly tag: "null"; readonly nullLeaves: readonly Expr[] }
  /** 可空的待定数值（由 Free(?null) 与兄弟 Free(?int)/Free(?float) 在壳臂或数组元素内合流产生；无自然型，绝不在 Phase 2b 默认化） */
  | { readonly tag: "opt_int" | "opt_float"; readonly nullLeaves: readonly Expr[]; readonly numVars: readonly VarId[] }
  | {
      readonly tag: "general";
      readonly expr: Expr;
      readonly origin: "empty_array_elem" | "generic_param" | "shell_result" | "container_elem" | "call_ret";
      /** generic_param 专用：所属形参元信息，用于 E0515 约束检查与 E0345 未定报错 */
      readonly paramMeta?: { readonly label: string; readonly tp: TypeParam; readonly span: SourceSpan };
    };

export type InferTy =
  | TypeExpr                                                        // 具体或含外层刚性形参的 TypeExpr
  | { readonly kind: "InferVar"; readonly id: VarId }               // 局部推断变量
  | { readonly kind: "InferTuple"; readonly items: readonly InferTy[]; readonly span: SourceSpan }
  | { readonly kind: "InferArray"; readonly len: string; readonly elem: InferTy; readonly span: SourceSpan }
  | { readonly kind: "InferNullable"; readonly inner: InferTy; readonly span: SourceSpan }
  | { readonly kind: "InferResult"; readonly ok: InferTy; readonly error: ErrorSpec; readonly span: SourceSpan }
  | { readonly kind: "InferNominal"; readonly base: TypeName; readonly args: readonly InferTy[] };
```

递归谓词 **`hasNaturalType(t: InferTy): boolean`**（Phase 2b 兜底门控）：
- `Fixed(_)` / `Free(?int)` / `Free(?float)` → **`true`**；
- `Free(?null)` / `Free(?opt_int)` / `Free(?opt_float)` / `Free(empty_array_elem)` / `Free(generic_param)` → **`false`**；
- `InferTuple(items)` → `items.every(hasNaturalType)`；`InferArray(_, elem)` → `hasNaturalType(elem)`；`InferNullable(inner)` → `hasNaturalType(inner)`；`InferResult(ok, _)` → `hasNaturalType(ok)`。

> **设计要点**：
> 1. `bool`、`char`、`string`（`literal`）字面量在产生点即有确定静态类型（`bool`/`char`/`literal`），不需要推断变量；`"abc"` 进 `str`/`String` 由 `Compat` 产生 `LitWiden` 转换链。
> 2. 负整数字面量 `-N`（当 `!e.operand.grouped`，遵循 `core/01 §1.1 #3` 与 `next/00 §3.8`）与内层 `LiteralExpr(N)` 共享同一个 `?int` 变量，并携带 `negLit` 以在任意精度整数域按 `-N` 做 `E0313` 检查；加了括号的 `-(128)` 则为两个独立节点，内层 `128` 单独按正数检查 `E0313`。
> 3. **为什么需要独立 `?null` 与 `?opt_int`/`?opt_float`？**
>    - `null` 本身无自然型（自由时报 `E0312`），只能绑定到可空类型 `T?` 或 C15 内建空位构造器，且按 `next/01 §3.5`（`D122`）**不参与泛型形参推断**；
>    - 按 `core/01 §1.1`“自然型只作兜底，不参与联合定型的排序，不抢占兄弟分支或兄弟元素的约束”，同一组兄弟里的数值字面量（壳的臂、数组元素）**绝不用自然型去约束 `null`**。合流产出“可空的待定数值”`?opt_int` / `?opt_float`（`hasNaturalType = false`），将其留在无自然型态，**交由外部约束决定最终结果**：被可空去向（`T?` 或带期望的 `??`）消费则接受并得 `T?`；被非可空数值约束则对 `null` 叶子报 `E0345`；无任何外部约束则对 `null` 叶子报 `E0312`。

#### 3.1.2 约束种类（封闭约束集）

```ts
export type Constraint =
  | { readonly kind: "Equal"; readonly a: InferTy; readonly b: InferTy; readonly span: SourceSpan; readonly where: string }
  | { readonly kind: "Compat"; readonly want: InferTy; readonly act: InferTy; readonly leaf: Expr; readonly where: string }
  | { readonly kind: "Join"; readonly res: VarId; readonly members: readonly InferTy[]; readonly shellForm?: "if" | "match"; readonly hasOuterWant: boolean; readonly span: SourceSpan; readonly where: string }
  | { readonly kind: "PeerEq"; readonly lhs: InferTy; readonly rhs: InferTy; readonly lhsExpr: Expr; readonly rhsExpr: Expr; readonly span: SourceSpan }
  | { readonly kind: "Coalesce"; readonly res: VarId; readonly left: InferTy; readonly right: InferTy; readonly leftExpr: Expr; readonly rightExpr: Expr; readonly span: SourceSpan }
  | { readonly kind: "Shift"; readonly res: VarId; readonly lhs: InferTy; readonly rhs: InferTy; readonly optWant: InferTy | null; readonly span: SourceSpan }
  | { readonly kind: "InstCall"; readonly call: Expr; readonly spec: CallInstSpec; readonly argTys: readonly InferTy[]; readonly expected: InferTy | null }
  | { readonly kind: "InstCtor"; readonly ctor: Expr; readonly spec: CtorInstSpec; readonly fieldTys: readonly (readonly [string, InferTy])[]; readonly expected: InferTy | null }
  | { readonly kind: "TypeSetLit"; readonly tpName: string; readonly candSet: CandSet; readonly litVar: VarId; readonly span: SourceSpan }
  | { readonly kind: "LiteralCheck"; readonly varId: VarId };
```

#### 3.1.3 并查集、对称合一 / `Join` 格、`PeerEq` / `??` 规则与 14 探针逐格手推

每个等价类根 `root(v)` 维护状态 `Solved(ty)` 或 `Free(kind)`，且每个 `null` 叶子（或变量）附带布尔标记 `errored: boolean`（一旦已在叶子位置归责报出 `E0345`/`E0313`，则置为 `true`，防止 Phase 2c 重复叠报 `E0312`）。

**表 1：壳臂与容器元素内部合流 `unifyJoin(a, b)`（严格满足交换律与结合律，顺序无关）**：

| `a` \ `b` | `Free(?int)` | `Free(?float)` | `Free(?null)` | `Free(?opt_int)` | `Free(?opt_float)` | `Free(?T)` | `Fixed(S)` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`Free(?int)`** | `?int` | `?float`（整数无损进浮点） | **`?opt_int`**（可空待定整数，**无自然型**，兄弟自然型不约束 `null`） | **`?opt_int`**（合并 `numVars`） | **`?opt_float`**（合并 `numVars`） | `?int`（`?T` 指向 `?int`） | `S ∈ Int ∪ Float` → `Fixed(S)`；`S` 为类型集 `T` → `TypeSetLit` 并绑 `T`；`S = U?` 且 `U ∈ Int ∪ Float` → `Fixed(S)`（叶子挂 `NullLift`）；否则 `E0345` |
| **`Free(?float)`** | 对称：`?float` | `?float` | **`?opt_float`**（可空待定浮点，**无自然型**） | **`?opt_float`** | **`?opt_float`** | `?float` | `S ∈ Float` → `Fixed(S)`；类型集 `T` → `TypeSetLit`；`S = U?` 且 `U ∈ Float` → `Fixed(S)`（挂 `NullLift`）；**`S ∈ Int`（含 `U?` 且 `U ∈ Int`）→ 直接报 `E0313`（绝不宽化整型，根绝 `S2`）**；否则 `E0345` |
| **`Free(?null)`** | 对称：**`?opt_int`** | 对称：**`?opt_float`** | `?null`（合并 `nullLeaves`，无自然型） | **`?opt_int`**（合并 `nullLeaves`） | **`?opt_float`**（合并 `nullLeaves`） | 若 `?T` 为 `generic_param`：**按 `D122`（`FC-5`）不绑定 `?T`，调用侧报 `E0345` 并置所涉 `null` 叶子 `errored = true`（不叠报 `E0312`）**；其余 `?T` 合并为 `?null` | 见下方 **规则 N（`?null`/`?opt_*` 遇 `Fixed(S)`）** |
| **`Free(?opt_int)`** | 对称：**`?opt_int`** | 对称：**`?opt_float`** | 对称：**`?opt_int`** | **`?opt_int`** | **`?opt_float`** | 若 `?T` 为 `generic_param`：同 `?null`，**按 `D122` 不绑定 `?T`、报 `E0345` 且置 `errored = true`**；其余合并为 `?opt_int` | 见下方 **规则 N** |
| **`Free(?opt_float)`** | 对称：**`?opt_float`** | 对称：**`?opt_float`** | 对称：**`?opt_float`** | 对称：**`?opt_float`** | **`?opt_float`** | 同上（遇 `generic_param` 按 `D122` 报 `E0345` 且置 `errored = true`） | 见下方 **规则 N** |
| **`Free(?T)`** | 对称 | 对称 | 对称 | 对称 | 对称 | 合并等价类（保留更具体 `origin`） | occurs check 通过后绑定 `?T := S` |
| **`Fixed(A)`** | 对称 | 对称 | 对称 | 对称 | 对称 | 对称 | `joinCompatTy(A, B)`；同长 `InferTuple`/`InferArray` **逐分量/逐元素递归调用 `unifyJoin`**；`never` 为底元；无公共类型报 `E0345` |

**规则 N（`Free(?null | ?opt_int | ?opt_float)` 遇外部或同壳 `Fixed(S)`）**：
1. **`S` 可空（`literalCompat(S, "null")`，如 `U?`、弱柄、`gc(weak)`、`arena`）**：
   - 若为 `Free(?null)` → 绑定 `:= Fixed(S)`（零诊断）；
   - 若为 `Free(?opt_int)` → 检查内层 `U` 兼容 `?int`（`U ∈ Int ∪ Float` 或满足对应类型集）→ 绑定为 **`Fixed(S)`**（每个 `null` 叶子得 `S`，每个整数叶子得 `U` 并挂 `NullLift` 转换链，跑 `LiteralCheck`）；不兼容则对数值叶子报 `E0345`；
   - 若为 `Free(?opt_float)` → 检查内层 `U` 兼容 `?float`（`U ∈ Float` 绑定 `Fixed(S)` 并挂 `NullLift`；`U ∈ Int` 对浮点叶子报 `E0313`；其余报 `E0345`）。
2. **`S` 非可空（如 `i64`、`f64`、`str`）**：
   - **经外部约束 `Compat(Fixed(S), act)` 下推**（来自 `val`/`return`/调用实参/有外层 `want` 的壳/`PeerEq` 对侧下推等）：向内部全部叶子下推 `Fixed(S)`——每个 `null` 叶子报 **`E0345`**（如 `if 分支：null 不能进入 i64 位置`）并置 **`errored = true`**（Phase 2c 不叠报 `E0312`）；每个数值叶子继续按 `Fixed(S)` 求解并跑 `LiteralCheck`（如 `1.5` 遇 `i64` 另报 `E0313`）。
   - **无外层 `want` 的 `if` 壳内部臂合流（`Join.shellForm === "if" && !hasOuterWant`，对应 `HEAD` `synth.ts:751` 与 `s04`）**：先在 `if` 壳 span 报 **`E0345`**（`if 两臂类型 \`S\` 与 \`null\` 不相同`），**不置 `null` 叶子 `errored`**，保留未定 `null` 叶子继续接受外层约束——若外层比较/去向再向 `if` 下推非可空 `i64`（如 `s04` `(if c { null } else { x }) == 1`），则 `null` 叶子再报第 2 条 `E0345`（**严格保持 `s04` 现行 2 条 `E0345`**）；若外层下推可空 `i64?`（如 `(if c { null } else { x }) == o`），则 `null` 叶子兼容不追加第 2 条（与 `HEAD` 实测 1 条 `E0345` 一致）；若无任何外层约束（如 `val a = if c { null } else { x }`），则 Phase 2c 在 `null` 叶子报 `E0312`（与 `HEAD` 实测一致）。无外层 `want` 的 `match` 壳与数组元素合流按 `HEAD` 不发壳级双报。

**规则 P（比较运算 `PeerEq(L, R)` 与空合并 `Coalesce(res, left, right)`）**：
1. **`PeerEq(L, R)`（`==` / `!=` / `<` / `<=` / `>` / `>=`）**：
   - **Phase 2a**：若一侧为具体 `Fixed(T)`（可空或非可空），立即将 `Compat(Fixed(T), other)` 下推至另一侧（如 `r09` `o: i64?` 推动左侧 `Free(?opt_int)` 定型为 `i64?`）；若两侧均为有自然型的自由数值（`hasNaturalType(L) && hasNaturalType(R)`），按 `unifyJoin(L, R)` 合流（如 `1 == 1.5` 得 `?float`）；若至少一侧 `hasNaturalType === false` 且另一侧尚未具体化，则**暂不合并两侧**，留待 Phase 2b 按整侧 `hasNaturalType` 决定。
   - **Phase 2b（整侧自然型门控兜底）**：**仅对 `hasNaturalType(side) === true` 的侧执行自然型默认化**（`?int → i64`、`?float → f64`），**绝不对 `hasNaturalType(side) === false` 的侧（含 `?null`、`?opt_int`、`?opt_float`、`empty_array_elem`）执行默认化**；默认化产出新的 `Fixed(T)` 后重跑 Phase 2a，将其通过 `Compat(Fixed(T), other)` 下推给对侧。
     - 由此：一侧有自然型、另一侧含 `null`/`?opt_*`（`r07`/`r08`/`s01`/`s02`）→ 有自然型侧先兜底成非可空 `Fixed(i64)` / `Fixed([i64; 2])` 再下推至对侧 → 仅对侧 `null` 叶子报 **`E0345`** 并置 `errored = true`；
     - 两侧均无自然型（`r04`/`r05`/`r06`）→ **两侧均不默认化** → 进入 Phase 2c 后两侧全部未置 `errored` 的 `null` 叶子各自报 **`E0312`**！
2. **`Coalesce(res, left, right)`（`left ?? right`）**：
   - 若外层已下推期望 `res := Fixed(T)`（来自 `return`、`val x: T = ...`、调用实参、或比较对侧如 `r01`～`r03`、`((if c { null } else { 1 }) ?? 2) == 3`）：向 `left` 下推 `Compat(Fixed(T?), left)`，向 `right` 下推 `Compat(Fixed(T), right)`；`left` 的 `Free(?opt_int)` / `Free(?opt_float)` / `Free(?null)` 经规则 N 第 1 条绑定为 `Fixed(T?)`，零诊断接受。
   - 若 `leftExpr` 为纯字面量 `null`（`literalOnly(leftExpr)`，如 `r10` `(null ?? 1) == 1`）：`res` 直接复用 `right` 的 `InferTy`（`hasNaturalType` 随 `right`）；待 `res` 定型为 `T` 时回推 `Compat(Fixed(T?), left)`（`null` 得 `T?`）。
   - 若既无外层期望且 `!literalOnly(leftExpr)`（如独立 `val a = (if c { null } else { 1 }) ?? 2`）：`left` 无外层约束（与 `HEAD` `synth.ts:425` & `check.ts:1905-1909` 一致），其 `Free(?opt_int)` 保持 `hasNaturalType = false` 并在 Phase 2c 对 `null` 叶子报 `E0312`。

> **关键不变量**：
> - **固定类型永不被自由变量有损篡改**：`Fixed(i64)` 遇 `Free(?float)` 必报 `E0313` 而非宽化为 `f64`；`Fixed(u8)` 遇 `Free(?int)` 必绑定 `?int := u8` 并由 `LiteralCheck` 在 `300` 上报 `E0313`。
> - **递归容器精确到分量（含用户决策 `Q1` 选 A 的 S-3 统一）**：`(1, x) ⊔ (2.5, 3)`（`x: u8`）逐分量求得分量 0 为 `?int ⊔ ?float = ?float`（兜底 `f64`）、分量 1 为 `Fixed(u8) ⊔ ?int = u8`，最终得 `(f64, u8)`；而 `(x, 1) ⊔ (2.5, 3)`（`x: i64`，探针 `s03_tuple_lit_float_join.jn`）分量 0 为 `Fixed(i64) ⊔ ?float` 精准报 **`E0313`**（与矩阵格 `SH/if/noexp/mix_cont_bad_f` 保持一致，已由用户决策 `Q1` 选 A 批准由现行 `E0345` 统一改正为 `E0313`）。完全取代 `FlexMask` 的 5 文件 132 处补丁！

**表 2：14 个复核探针逐格手推验证（`rework/r01`～`r10` + 首轮 `s01`～`s04`，全部在 `HEAD = b0381a12` 实测对照）**：

| 探针 | 代码（摘核心表达式） | 求解器逐步推导 | 手推结果 | `HEAD = b0381a12` 实测 | 一致 |
| :--- | :--- | :--- | :--- | :--- | :-: |
| **`r01`** | `-> i64 { return (if c { null } else { 1 }) ?? 2 }` | `return` 推 `res = Fixed(i64)` 给 `??` → `??` 向 `left` 推 `Compat(Fixed(i64?), left)`、向 `right` 推 `Fixed(i64)`；`if` 内 `Free(?null) ⊔ Free(?int) = Free(?opt_int)`，由规则 N.1 绑定为 `Fixed(i64?)`（`null: i64?`、`1: i64` + `NullLift`），`2: i64` | 零诊断接受（壳 `i64?`） | 零诊断接受 | ✅ |
| **`r02`** | `-> i64 { return (if c { 1 } else { null }) ?? 2 }` | `Free(?int) ⊔ Free(?null) = Free(?opt_int)`（严格交换律），余同 `r01` | 零诊断接受（壳 `i64?`） | 零诊断接受 | ✅ |
| **`r03`** | `-> i64 { return (match c { true -> { null } false -> { 1 } }) ?? 5 }` | `match` 四壳统一路径，臂合流得 `Free(?opt_int)`，`??` 下推 `Fixed(i64?)` 绑定为 `Fixed(i64?)`，`5: i64` | 零诊断接受（壳 `i64?`） | 零诊断接受 | ✅ |
| **`r04`** | `val b: bool = (if c { null } else { 1 }) == null` | `L = Free(?opt_int)`（`hasNaturalType = false`），`R = Free(?null)`（`hasNaturalType = false`）；`PeerEq` 在 Phase 2a/2b 两侧均不默认化；Phase 2c 两侧 2 个未置 `errored` 的 `null` 叶子各报 `E0312` | **`E0312 ×2`** | **`E0312 ×2`** | ✅ |
| **`r05`** | `val b: bool = [null, 1] == [null, 1]` | `L = R = InferArray(2, Free(?opt_int))`（两侧 `hasNaturalType = false`）；Phase 2b 均不默认化；Phase 2c 2 个 `null` 叶子各报 `E0312` | **`E0312 ×2`** | **`E0312 ×2`** | ✅ |
| **`r06`** | `val b: bool = [[null], [1]] == [[null], [1]]` | `[null]` 得 `InferArray(1, Free(?null))`、`[1]` 得 `InferArray(1, Free(?int))`，外层元素 `Join` 递归得 `InferArray(1, Free(?opt_int))`，故 `L = R = InferArray(2, InferArray(1, Free(?opt_int)))`（`hasNaturalType = false`）；Phase 2b 不默认化；Phase 2c 2 个 `null` 叶子各报 `E0312` | **`E0312 ×2`** | **`E0312 ×2`** | ✅ |
| **`r07`** | `val b: bool = [1, null] == [1, 2]` | `L = InferArray(2, Free(?opt_int))`（`hasNaturalType = false`），`R = InferArray(2, Free(?int))`（`hasNaturalType = true`）；Phase 2b 仅 `R → Fixed([2]i64)`；重跑 Phase 2a `PeerEq` 下推 `Fixed([2]i64)` 至 `L` → 规则 N.2 对 `null` 叶子报 `E0345` 并置 `errored = true`（不叠报 `E0312`），`1: i64` | **`E0345 ×1`** | **`E0345 ×1`** | ✅ |
| **`r08`** | `val b: bool = (if c { null } else { 1 }) == 1` | `L = Free(?opt_int)`（`hasNaturalType = false`），`R = Free(?int)`（`hasNaturalType = true`）；Phase 2b `R → Fixed(i64)`；重跑 Phase 2a 下推 `Fixed(i64)` 至 `L` → 规则 N.2 对 `null` 叶子报 `E0345` 并置 `errored = true`，`1: i64` | **`E0345 ×1`** | **`E0345 ×1`** | ✅ |
| **`r09`** | `val b: bool = (if c { null } else { 1 }) == o`（`o: i64?`） | `L = Free(?opt_int)`，`R = Fixed(i64?)`；Phase 2a `PeerEq` 下推可空 `Fixed(i64?)` 至 `L` → 规则 N.1 绑定 `L := Fixed(i64?)`（`null: i64?`、`1: i64` + `NullLift`） | 零诊断接受 | 零诊断接受 | ✅ |
| **`r10`** | `val b: bool = (null ?? 1) == 1` | `??` 左侧为纯字面量 `null`（`literalOnly = true`），`L` 复用右侧得 `Free(?int)`（`hasNaturalType = true`），`R = Free(?int)`；Phase 2b 两侧均默认化为 `Fixed(i64)`，回推 `Fixed(i64?)` 给 `null`、`Fixed(i64)` 给 `1` | 零诊断接受 | 零诊断接受 | ✅ |
| **`s01`** | 同 `r08`：`(if c { null } else { 1 }) == 1` | 同 `r08` | **`E0345 ×1`** | **`E0345 ×1`** | ✅ |
| **`s02`** | `val b: bool = (if c { null } else { null }) == 1` | `L = Free(?null)`（2 个 `null` 叶子，`hasNaturalType = false`），`R = Free(?int)`（`hasNaturalType = true`）；Phase 2b `R → Fixed(i64)`；重跑 Phase 2a 下推 `Fixed(i64)` 至 `L` → 2 个 `null` 叶子各报 `E0345` 并置 `errored = true`（不叠报 `E0312`） | **`E0345 ×2`** | **`E0345 ×2`** | ✅ |
| **`s03`** | `val a = (if c { (x, 1) } else { (2.5, 3) }).p1`（`x: i64`） | 臂 1 `InferTuple(Fixed(i64), Free(?int))`，臂 2 `InferTuple(Free(?float), Free(?int))`；分量 0 `Fixed(i64) ⊔ Free(?float)` 依 `FC-3` 报 **`E0313`**（**`Q1` 选 A 批准改正**，对齐 `SH/if/noexp/mix_cont_bad_f`） | **`E0313 ×1`**（`Q1` 选 A） | `HEAD` `E0345 ×1`（`C-2` 白名单第 1 项） | ✅ (`Q1` 选 A) |
| **`s04`** | `val b: bool = (if c { null } else { x }) == 1`（`x: i64`） | `if` 壳无外层 `want`，臂合流遇 `Free(?null) ⊔ Fixed(i64)` → 依规则 N.2 在 `if` 壳 span 报第 1 条 `E0345`（`if 两臂类型 i64 与 null 不相同`）且不置 `null` 叶子 `errored`；随后 `R = 1` 在 Phase 2b 默认化为 `Fixed(i64)` 并经 `PeerEq` 下推至 `if` 臂 → `null` 叶子再报第 2 条 `E0345`（`if 分支：null 不能进入 i64 位置`） | **`E0345 ×2`**（保持现行 2 条） | **`E0345 ×2`** | ✅ |

#### 3.1.4 规范语义保持逐条对照表（`core/01 §1.1` & `next/01`）

| 规范条款 | 规范要求 | 求解器对应规则 | 语义一致论证 |
| :--- | :--- | :--- | :--- |
| `core/01 §1.1` 13 种约束来源 | 绑定标注、形参、对侧操作数、返回、字段、分支合流、模式、下标 `isize`、类型构造、数组/元组、数组构造元素、变体载荷、区间端点（含 `.iterate()` 透传） | 全部 13 种来源在 `collect` 阶段统一注入 `Compat` / `Equal` / `Join` / `PeerEq` 约束 | 所有来源平等进入同一约束图，无一遗漏；`for x: T in (a..b).iterate()` 仍向 `a..b` 注入 `Range<T>` 期望 |
| `core/01 §1.1 #2` 算术/位运算期望下推 | 外层数值期望 $T$ 向下传播到左右操作数；已定型操作数窄于 $T$ 时无损拓宽（`small(i8) + 200` 进 `i16`） | 数值期望 $T$ 作为算术/位运算的 `want`；当 `peer ⪯ T` 时两边按 $T$ 约束，否则按 `Join(lhs, rhs)` 定型后与外层做 `Compat`；非数值期望（如 `String`）不向 `literal + literal` 传播 | 与现行 `check.ts:458-459, 1232-1244` 逐例等价；`inst.binop` 写入最终求解标量名 |
| `core/01 §1.1 #2` 移位运算 | 数值期望下推 `lhs`；`lhs` 整数类型下推 `rhs`；常量移位量静态查 $0 \le b < \text{bitwidth}(T)$（`E0313`） | 专用 `Shift` 约束先定 `lhs`，再把 `lhs` 整数类型作为 `rhs` 期望（若 `rhs` 含 `?int`），后置检查常量移位量（含 `1 << (-1)` 括号透明） | 精确复现 `check.ts:1250-1293` 全部规则 |
| `core/01 §1.1 #2` 比较运算 | 外层 `bool` 不向下传；操作数先互相对侧定向，再兜底自然型；浮点仅标量例外，元组/数组浮点报 `E0339` | 比较运算给两侧发 `PeerEq(lhs, rhs)`，不向两侧传外层 `bool`；Phase 2b 仅对 `hasNaturalType === true` 侧兜底后回推；求解完成后按 `satisfiesTrait(Eq/Ord)` 校验（浮点标量 `hasBuiltinIeeeCmp` 例外） | 与现行 `check.ts:1121-1206`、`r04`～`r10`、`s01`～`s04` 及 `G-41` 全部语料逐格一致（其中比较位泛型 `null` 实参 `D347` 按 `Q1` 选 A 改正为报 `E0345`） |
| `core/01 §1.1 #2` 分支合流与自然型兜底 | `never` 不参与；自然型只作兜底，不抢占对侧/兄弟约束；求解结束后残余有自然型者 `?int`→`i64`、`?float`→`f64`；无约束且无自然型者报 `E0312`；顺序无关 | `Free(?null) ⊔ Free(?int/?float)` 产出无自然型的 `Free(?opt_int/?opt_float)`（兄弟自然型绝不抢占 `null`）；Phase 2a 先消解具体约束（含可空 `T?` / `??`）；Phase 2b 仅对 `hasNaturalType === true` 的独立表达式/比较侧兜底并重跑 Phase 2a；Phase 2c 对未置 `errored` 的残余 `?null`/`?opt_*`/`empty_array_elem` 的无自然型叶子报 `E0312` | 数学上可证：**约束优先于自然型**、**兄弟自然型不约束 `null`**、**与顺序无关**，与 `r01`～`r10`、`s01`～`s04`、`SH/` 与 `core/01 §1.1` 100% 一致；S-3 经 `Q1` 选 A 批准统一报 `E0313` |
| `core/01 §1.1 #3–#4` 整数/浮点范围与精度 | `-N` 直接作用按任意精度负值查 `E0313`（`-(128)` 除外）；浮点进整型报 `E0313`；整数字面量进浮点需精确表示 | `LiteralCheck` 复用 `litRangeCheck` / `negLitRangeCheck`（任意精度 `BigInt` + `exactInFloat`）；`?float ⊔ Fixed(Int)` 报 `E0313` | 100% 复用既有精确数学判定 |
| `next/01 §3.3`（`D86` + `D308`）类型集字面量 | 字面量进 `<T: A \| B>` 逐候选判，全过才接受，失败点名候选 | `TypeSetLit` 对每个候选 $\tau_i$ 运行 `literalCompatCo` + `litRangeCheck`，全过则绑定 `?int/?float := T`（根治 `D308`） | 外部接受/拒绝与诊断 100% 不变，仅内部 `e.ty` 从错误 `i64` 修正为 `T` |
| `next/01 §3.5`（`D116`、`D122`、`D347`）泛型实参推断优先级 | 显式实参 > 非可空期望（剥 `! E`）> 实参合一（硬类型优先）> 剥 `?` 后期望后备 > 兜底自然型；`null` 不参与推断 | `InstCall`/`InstCtor` 严格按此 5 级序求解 `?T_i`；`?null`/`?opt_*` 遇 `generic_param` 不绑定，按 `D122` 报 `E0345` 并置 `errored = true`（不叠报 `E0312`） | 精确保持现行全部正反例，并按 **`Q1` 选 A** 改正比较位 `id(null) == null/5/o`（`D347`）漏报为 `E0345` |
| `next/01 §1.5 IT-5` 多候选关联函数 | 无实参 `W.mk()` 按期望与返回模式筛选唯一提供者；不唯一报 `E0518`（两两重叠不叠报） | `InstCall` 在外层期望已就位时单趟匹配 `matchPat(retPat, want)`，唯一即绑 `implId`，否则当场判重叠并报 `E0518` | 彻底消除 `assocAmbig`/`assocOverlap` 延迟表且保持诊断完全一致 |

---

### 3.2 B.2 求解范围、两阶段时机与一次性回写

1. **求解范围**：**单条语句 / 顶级表达式树**（包括 `ValStmt`/`VarStmt` 初值、`AssignStmt` 右值、`ReturnStmt` 返回值、`ExprStmt`、`If`/`While`/`Guard` 条件、`ForStmt` 迭代源、闭包箭头体、`ConstDecl`/`StaticDecl`/字段默认值/契约子句）。
   - **依据**：`next/00 §2.1` 规则一要求局部绑定在声明行可见类型（标注或名义构造），语言不存在跨语句的 Hindley-Milner 局部推导。
   - **作用域边界处理**：进入控制流壳条件窄化、`match` 模式绑定、`catch` 绑定、块臂内语句或闭包体时，外层条件/被测式先在本轮子会话（或提前阶段）求解完成，确定窄化/模式被测类型后，再开启臂内语句的 `SolveSession`（外层壳的 `want` 作为已定或未定 `InferTy` 透传至臂尾，由同一外层 `SolveSession` 合并求解）。
2. **完整两阶段时序**：
   ```text
   Statement / Top-Level Expr
     │
     ├─ 0. 入口预处理：settleOptChains（显式栈迭代，完成 T ! E 上的 ?. 去糖）
     │
     ├─ 1. Phase 1（collect，单趟双向遍历，左深链走显式工作栈）
     │     • 为字面量/空数组/未定泛型槽/无期望壳分配 InferVar
     │     • 沿结构节点（四壳、own、同形元组/数组、new、泛型构造）下推 want 与 discarded
     │     • 收集 Equal / Compat / Join / PeerEq / Coalesce / Shift / InstCall / InstCtor / TypeSetLit / LiteralCheck
     │     • 产出语句局部会话映射（节点 → InferTy，语句末即销毁；实现口径见 §2.2）
     │
     ├─ 2. Phase 2a（定点约束求解）
     │     • 迭代消解 Equal / Join / PeerEq / Coalesce / Shift / InstCall / InstCtor / Compat（硬类型与结构约束优先）
     │     • 壳臂/数组内 Free(?null) ⊔ Free(?int/?float) → Free(?opt_int/?opt_float)（无自然型，兄弟自然型不约束 null）
     │     • 可空外部约束（T?、带期望的 ??）将 Free(?opt_int/?opt_float) 绑定为 Fixed(T?)（r01～r03、r09 接受）
     │     • 无外层 want 的 if 壳遇 Fixed(non-Opt) ⊔ Free(?null) 依规则 N.2 在壳 span 报 E0345 且不置 null errored（保 s04）
     │     • 关联函数多候选在此阶段用已知 want 唯一选定 implId
     │
     ├─ 3. Phase 2b（整侧 hasNaturalType 门控的自然型默认化，G-41 兜底）
     │     • 仅对满足 hasNaturalType === true 的独立表达式与 PeerEq 整侧执行默认化（?int → i64、?float → f64）
     │     • 绝不对 Free(?null) / Free(?opt_int) / Free(?opt_float) 及含它们的容器整侧执行默认化
     │       （因此 r04/r05/r06 两侧均不默认化；r07/r08/s01/s02 仅右侧有自然型侧默认化为 Fixed(i64)/Fixed([2]i64)）
     │     • 若有变量被默认化，再跑一轮 Phase 2a 使依赖该变量的 PeerEq / Coalesce / InstCall / InstCtor 收敛
     │       （r07/r08/s01/s02/s04 经 PeerEq 将非可空 Fixed 下推至左侧 null 叶子 → 报 E0345 并置 errored = true）
     │
     ├─ 4. Phase 2c（未解失败关闭 + 规则校验）
     │     • 残余未置 errored 的 Free(?null) / Free(?opt_int) / Free(?opt_float) / Free(empty_array_elem)
     │       → 对其内部每个未定 null 叶子或 [] 报 E0312（r04/r05/r06 各报 E0312 ×2）
     │     • 残余 Free(generic_param) → 报 E0345（同原 reportUndet 文案与去重；涉及的 ?null/?opt_* 置 errored = true，不叠报 E0312）
     │     • 多候选关联函数未唯一选定（且非重叠）→ 报 E0518
     │     • 跑 LiteralCheck（E0313 / E0345）、Compat 叶子转换链 + 擦除校验（E0203/E0512/E0515/E0216）
     │     • 结算挂起的 E0348（已报实体错误如 E0339/E0515/E0518 时抑制级联）
     │
     └─ 5. Phase 2d（zonk + 一次性 commit）
           • 将会话映射中每个 InferTy 经 zonk() 彻底消解为规范化 TypeExpr（断言零 InferVar 残留，FC-1）
           • 经唯一出口 effect() 一次性写入 e.ty、e.coerce、e.inst、e.ext（每节点只写 1 次，E36 = 0）
   ```

---

### 3.3 B.3 控制流四壳统一模型与 `SH/` 矩阵四维对应

所有 4 种控制流壳（`if`/`match`/`catch`/`??`，由 `core/ast.ts` `shellOf(e)` 统一拆解）共享同一个入口 `collectShell(session, e, sh, ctx, env)`，接收三态 `ShellContext`：

| `ShellContext` 模式 | 对应 `SH/` 位置维 | 壳节点 `e.ty` | 各臂处理方式 | 丢弃位向内传播规则 |
| :--- | :--- | :--- | :--- | :--- |
| **`expected(want, where)`** | `exp`（24 格 + 4 浮点格） | `okWant(want)`（剥 `! E`） | • `if`/`match`：每非发散臂直接以 `expected(want, where)` 收集；缺 `else` 且 `want ≠ void` 报 `E0345`<br>• `catch`：成功侧 `unwrap` 收集 `Compat(want, okOf(inner))`；恢复臂以 `expected(want, where)` 收集<br>• `??`：左侧以 `Nullable(okWant(want))` 收集并 `Compat(want, unwrap(left))`；右侧以 `expected(want, where)` 收集 | 子表达式一律非丢弃；转换链 `coerce` **仅挂在各臂叶子上**（守坑 5） |
| **`value(where)`** | `noexp`（24 格 + 4 浮点格） | `resVar` 求解结果（全发散得 `never`；`match` 非穷尽不判 `never`，守坑 6） | • `if`/`match`：分配 `resVar`，各非发散臂以 `value` 收集后发射 `Join(resVar, armTys)`；合流后反向对各臂叶子做 `Compat(resVar, armTy)` + `LiteralCheck`（捕获 `S1`/`S2`/`S3`）<br>• `catch`：成功侧解包出 `okTy`，若非 `void`/`never` 则恢复臂以 `expected(okTy, "catch 分支")` 收集<br>• `??`：左侧解包出 `L`（若左侧是 `?null` 则绑定 `Nullable(R)`），右侧与 `L` 双向约束；跨族如 `o ?? true`（`o: i64?`）在约束阶段直接报 `E0345` | 条件 / 被测式 / 守卫 / 子表达式一律非丢弃 |
| **`discard`** | `top_disc`（16 格）与 `nest_disc`（16 格） | 固定 `void` | • 四壳全部**跳过臂间合流**、**不向臂下推 `armWant`**<br>• `if`/`match`/`catch`/`??` 的块臂尾与表达式臂继续传入 **`discard`**（自动覆盖任意深度的嵌套丢弃位，如 `if c { if d { fi() } else { fb() } } else {}`）<br>• `catch` 内层与 `??` 左侧仍按正常值位（非丢弃）检查其错误/可空通道，但不把其结果类型下推给恢复/右侧臂 | **仅沿壳的值臂（块尾 & 表达式臂）向下透传 `discard`**；进入 `if` 条件、`match` 被匹配值与守卫、二元/调用/构造等任何值位操作数时**强制复位为 `value`**（防线 `FC-6`） |

**四壳手推验算样例（对应 `SH/` 关键对抗格）**：
1. `SH/if/noexp/mix_cont_bad_f`：`(if false { t } else { (2.5, 4) }).p0`（`t: (i64, i64)`）→ 壳处于 `value` 态；臂 0 为 `Fixed((i64, i64))`，臂 1 为 `InferTuple([?float, ?int])`；`Join` 逐分量合一：分量 0 `Fixed(i64) ⊔ ?float` → 报 **`E0313`**，不宽化 `i64`。
2. `SH/if/noexp/cross_fam`：`(if true { 1 } else { true }) == true` → 壳处于 `value` 态；臂 0 `?int`，臂 1 `Fixed(bool)`；`Join` 中 `?int ⊔ Fixed(bool)` 不兼容 → 报 **`E0345`**。
3. `SH/if/nest_disc/cross_fam`：`if true { if false { fi() } else { fb() } } else {}` → 外层 `if` 为 `discard`，向 then 块尾内层 `if` 透传 `discard` → 内层 `if` 跳过合流、`e.ty = void`，零诊断通过。
4. `SH/coal/noexp/flt_mix`：`(o ?? 6) + 0.5`（`o: f64?`）→ `??` 左解包为 `Fixed(f64)`，右为 `?int`；双向约束绑定 `?int := f64`，`LiteralExpr("6").ty = f64`（`gen.ts` 直接发射 JS number `6`），返回 `6.5`。

---

### 3.4 B.4 单趟实例化与退役 `D41` 四表（含 `D308`/`D282`/`D331`）

1. **单趟实例化如何消除 `callInst`/`ctorInst` 归并表**：
   - 过去之所以需要 `noteCall` / `noteCtor` 的 `prio` 覆写与 `mergeArgs`，是因为 `leafCompat` 先调用 `synth`（不带 `expected`，`prio = 1`），`checkRulesAt` 再调用 `sigOf(..., expected)`（带 `expected`，`prio = 2`）。
   - 在新求解器中，**每个 `CallExpr`、`ConstructExpr`、泛型单元变体 `FieldExpr`、泛型函数名作值 `IdentExpr` 全程只收集一次**：
     - 收集时同时拿到该表达式所在位置的 `expected: InferTy | null`、显式 `e.typeArgs`、以及全部实参/字段的 `InferTy`（它们可能本身还含 `?int`/`?float`/`?T`，如 `Vec.new()` 作为 `Bag { items: Vec.new(), n: 1 }` 的字段初值！）；
     - 求解阶段按 `next/01 §3.5` 五级序解出每个形参槽的 `InferTy`，再将代换后的形参类型通过 `Compat` 约束反传给各实参/字段（双向闭环！）：
       - 对 **`D282`**（`var h: heap Vec<i64> = new heap Vec.new()`）：`NewExpr` 剥出 `expected.inner = Vec<i64>` 传给 `Vec.new()` → `InstCtor` 单趟得 `T := i64`，一次提交 `Vec.new().ty = Vec<i64>` 与 `inst.ctor = [i64]`；
       - 对 **`D331`**（`var b: Bag<i64> = Bag { items: Vec.new(), n: 1 }`）：`ConstructExpr` 拿到 `expected = Bag<i64>` → `InstCtor` 单趟得 `T := i64`，将 `Vec<i64>` 作为字段 `items` 的期望下推给 `Vec.new()`，后者单趟得 `Vec<i64>`，且同时提交 `ConstructExpr.ty = Bag<i64>` 与 `inst.ctor = [i64]`；
       - 对 **`assocAmbig`/`assocOverlap`**：`W.mk()` 多候选关联函数在 `InstCall` 求解时已拿到最终收敛的 `expected`（无论是直接标注 `val w: W<i32> = W.mk()`、还是经 `if`/`return`/实参传递），**一次判定唯一提供者**：唯一即绑定 `implId` 写 `e.inst.call`；不唯一时检查候选目标是否两两 `unifyPat` 重叠，非重叠当场报 `E0518`，重叠不叠报。**`assocAmbig` 与 `assocOverlap` 两张表直接删除**。
       - 对 **泛型函数作值 `IdentExpr`**（`decl_rules.ts:887-923`）：过去因为可能漏过 `leafCompat` 而在模块末尾重扫整棵 AST 检查 `!dc.ledger.callInst.has(x)`；重构后在 `collect` 遇到值位置的泛型函数 `IdentExpr` 时直接检查外层 `want` 是否为 `TypeFn` 并发射 `InstCall` 约束（缺 `TypeFn` 期望当场报 `E0345`），**连同 `decl_rules.ts:887-923` 的整文件补扫一并删除**！
       - 对 **`post_inst.ts`**（`:928-944`）：删除 `for (const [e, noted] of dc.ledger.callInst / ctorInst)`，将其并入同文件已有的单次 AST 遍历 `walkOps`（`:974-995`），直接读取已落盘的 `e.inst?.call` 与 `e.inst?.ctor`（若存在未定槽则在 Phase 2c 已报 `E0345`，未定节点不写 `e.inst`，天然跳过复查）。
2. **`D308` 类型集泛型体内字面量 `e.ty` 落 `T`**：
   - 在 `fn generic_numeric<T: Numeric>(x: T) -> T { val y: T = x + 1; if x == 1 ... }` 中，`x` 的类型为刚性类型集形参 `TypeName("T")`，`1` 分配 `?int`。
   - `Join(x, 1)` 或 `Compat(T, 1)`（如 `x.total_cmp(1)` 形参为 `T`）触发 `TypeSetLit("T", candSet, ?int)`：逐候选校验每个 $\tau_i \in \text{candSet}$ 均接受整数字面量 `1` 且范围/精度合法；全部通过后，**将 `?int` 绑定为 `TypeName("T")` 本身**（保留 `T` 的 `span`）。
   - `commit` 阶段直接把 `LiteralExpr("1").ty` 写为 `TypeName("T")`，不再退化成 `i64`。下游 `gen.ts` `literal()` 在 B2a 已实现“当 `e.ty` 是类型集形参 `T` 时发射 `rt.litForType(__ts_T, ...)`”，从而在字面量产生点即按当前实例化候选精确构造值（`i64`/`u8`/`f64`/`f32`）。

---

### 3.5 B.5 诊断不变清单与条数口径（含 `Q1` 选 A 批准的两项预期改正）

本重构遵循“除用户 `Q1` 选 A 批准的两项改正与消除 4 处 `TyCoverageError` 崩溃外，诊断码、Span 位置与条数 **100% 保持不变**”原则：

| 诊断码 | 触发场景 | 保持不变（码 / Span / 条数）的机制 |
| :--- | :--- | :--- |
| **`E0312`** | 无约束 `null`、`[]`、含无约束无自然型元素的容器/壳 | Phase 2c 仅对未置 `errored` 的残余 `Free(?null)` / `Free(?opt_int)` / `Free(?opt_float)` / `Free(empty_array_elem)` 在原无自然型叶子 `e.span` 报 `E0312`（精准保住 `r04`～`r06` 各 `E0312 ×2` 及无期望 `val a = if c { null } else { 1 }`）；当外部非可空约束已报 `E0345`（如 `r07`/`r08`/`s01`/`s02`）或触发泛型 `D122` `E0345` 时已置 `errored = true`，不叠报 `E0312`；一侧已报实体错误（如 `E0347`）时对侧不级联 `E0312`（沿用 `D34`） |
| **`E0313`** | 数值字面量越界、精度不足、浮点进整型、移位量越界 | `LiteralCheck` 在变量定型后复用原 `litRangeCheck`/`negLitRangeCheck`（含 `-(128)` 括号例外、类型集逐候选点名后缀、`?float ⊔ Fixed(Int)` 直接报 `E0313`）；**`Q1` 选 A 批准改正（S-3）**：壳内含字面量元组与浮点字面量合流（如 `s03` `(if c { (x, 1) } else { (2.5, 3) }).p1`）由现行 `E0345` 统一报 `E0313`，与 `SH/if/noexp/mix_cont_bad_f` 对齐 |
| **`E0345`** | 类型不兼容、分支/数组/二元异族、泛型形参冲突/未定、`D122` `null` 进泛型、非引用 `*2` | `Compat`/`Join`/`PeerEq`/`InstCall` 保留既有位置前缀（`where`）、报点与条数（含 `r07`/`r08`/`s01` ×1、`s02` ×2、无外层 `want` 的 `if` 壳 `s04` 保持 2 条 `E0345`）与修复建议（含 `NULL_ARG_FIX`）；**`Q1` 选 A 批准改正（S-5 / `D347`）**：比较位泛型 `null` 实参（`id(null) == null/5/o`）由现行零诊断误收改为报 `E0345`（只报 `E0345`，不叠报 `E0312`）；`D327`（`*2`）由内部崩溃 `TyCoverageError` 转为 `E0345` |
| **`E0346`** | 实参个数不符、显式泛型实参个数不符 | `CallExpr` 在 `collect` 阶段沿用 `userCallee` + `genericArityOf` 校验 |
| **`E0348`** | 能力缺口（`reportUnprovable`） | 保持 `pendingUnprovable` 挂起至 Phase 2c 结算，若同 `span` 已报 `E0339`/`E0515`/`E0518`/`E0345` 则不叠报（`D17`） |
| **`E0305` / `E0340` / `E0515`** | 实例化后引用嵌套违例、视图 `typeid`、trait/类型集/Boxable 约束 | 实例化点 `E0515` 在 `InstCall`/`InstCtor` 求解后立判；两阶段 `E0305`/`E0340`/`E0515` 由 `post_inst.ts` 遍历已落盘 `e.inst` 完整复查 |
| **`E0339`** | 未知成员/方法、缺失算符、非 `Eq`/`Ord` 比较 | 成员访问与 `opCallOf`/`satisfiesTrait` 在约束确定接收者/左操作数后执行，保持早于公共类型判定（`D179`/`D204`） |
| **`E0518`** | 多候选关联函数歧义 | `InstCall` 在 `want` 收敛后单趟判定，重叠不叠报，报点保持 `e.callee.span` |
| **`E0216` / `E0203` / `E0512`** | 隐式脱壳、视图进拥有容器、`dyn` 缺 `impl` | 全部在 Phase 2c 叶子 `Compat` 转换链产出时调用既有 `reportHeapUnbox` / `checkErasureLeaf` |
| **`W0305` / `W0306` / `W0307`** | 丢弃位解引用告警、Arena 窄化、`@safe` 冗余 | `discard` 态叶子保留 `warnDiscardedDeref` 调用，不漏不增 |

**诊断条数严格保持现状（含 `s04` 保持 2 条 `E0345`，按用户决策 `Q2` 选 A 不扩大范围）**：
- 所有非白名单程序的诊断码、Span 位置与**条数**均须与 `HEAD` 100% 一致：`r04`～`r06` 各报 `E0312 ×2`、`r07`/`r08`/`s01` 各报 `E0345 ×1`、`s02` 报 `E0345 ×2`、`eqq(null, null)` 报 `E0345 ×1`；
- 对 **`s04`**（`(if c { null } else { x }) == 1`，`x: i64`）：按 §3.1.3 规则 N.2，无外层 `want` 的 `if` 壳在 `Free(?null) ⊔ Fixed(i64)` 时于壳 span（`3:47`）报第 1 条 `E0345`（`if 两臂类型 i64 与 null 不相同`）且不置 `null` 叶子 `errored`，待 `PeerEq` 下推右侧 `i64` 至 `null` 臂时再于 `null` span（`3:54`）报第 2 条 `E0345`（`if 分支：null 不能进入 i64 位置`）——**精确保持现行 2 条 `E0345`，不引入任何未经批准的条数收敛**。

**本切片全部预期诊断/行为差异封闭清单（仅 6 项 + 1 项非关闭预警，清单外差异必须为 0；2026-12-05 按 `Q3=A` 补入第 6 项 `D349`）**：
1. **S-3（`Q1` 选 A，`C-2`）**：壳内含字面量元组与浮点字面量合流（`s03_tuple_lit_float_join.jn`）由 `E0345` → 统一报 `E0313`；
2. **`D349`（`Q3` 选 A，`C-2`）**：`null` 与浮点字面量同壳合流进入可空整数去向（`d349_null_float_into_nullable_int.jn` `f1`～`f3`：`val r: i64? = if c { null } else { 1.5 }`、`return (if c { null } else { 1.5 }) ?? 2`、`match` 臂同形）由基线零诊断误收（`jrt` `illtyped`）→ 按规范规则 N.1 对浮点叶子报 **`E0313`**；
3. **S-5 / `D347`（`Q1` 选 A，`C-3`）**：比较位泛型 `null` 实参（`d347_generic_null_cmp.jn` `f1`～`f3`）由零诊断误收 → 报 `E0345`；
4. **`D327`（`C-2`）**：`*2` 由内部崩溃 `TyCoverageError` → 稳定报 `E0345`；
5. **`D348`（`C-2`）**：四壳作 `.as<T>()` 接收者（`d348_shell_cast_recv.jn`）由内部崩溃 `TyCoverageError` → 零诊断通过；
6. **`D282` / `D331` / `D308`（`C-3`）**：`new heap Vec.new()` 与 `Bag { items: Vec.new(), n: 1 }` 由内部崩溃 `TyCoverageError` → 零诊断通过；`D308` 仅修正类型集泛型体内字面量内部注解 `e.ty`（`i64` → `T`，外部诊断 0 变化）；
- **非关闭预警项（`C-3`）**：不同根的 **`D318`**（类型集形参上的用户 `impl` 关联函数 `T.mk(...)`）在语句位若命中，可能由 `TyCoverageError` 转为失败关闭 `E0348`（全仓可比文件若零命中则实际差异 0；命中须在 `C-3` 日志单独核对，不关闭 `D318`）。

---

### 3.6 B.6 递归深度重构方案（`D139`）

1. **现状瓶颈（实测）**：`HEAD = b0381a12` 上 `fn f(a: i64) -> i64 { return a + ... + a }` 最大可检 **544 项**；545 项在 `checkRulesAt` (`check.ts:1246`) ↔ `checkRules` (`:827`) 递归约 545 × 4 帧后触发 V8 `RangeError: Maximum call stack size exceeded`。
2. **显式栈迭代方案**：
   - **主路径显式栈（`solver.ts` `collectIter`）**：不再递归调用 `collectExpr(e.left)`，而是维护堆上工作帧栈 `work: CollectFrame[]`（帧类型：`EnterExpr` / `FinishBinary` / `FinishUnary` / `FinishField` / `FinishCall` / `FinishShellArm` / `FinishContainer`）。对左深二元算术/位/逻辑链 `(((a + b) + c) + ...)`、深层方法链 `s.inc().inc()...` 与深层字段链 `a.b.c...`，先以迭代 `while` 沿左脊/接收者脊压入 `work`，再自底向上/双向逐帧弹出处理，**JS 调用栈深度恒为 $O(1)$**。
   - **辅助遍历同步去递归**：
     - `settleOptChains`（`synth.ts:199`）的内部 `visit` 改为显式栈 `const stack: unknown[] = [root]`；
     - `literalOnly` / `scalarLiteralOnly` / `literalValued`（`literals.ts:202-242`）在求解器接管后大部分退役，剩余仍需使用的递归深度护栏（原硬编码 `d > 24`）改为显式迭代避免深树截断误判；
     - `post_inst.ts:974` `walkOps`（合并后的 `walkInstAndOps`）改为显式栈迭代。
3. **目标值（待实测）**：
   - `decl_check` 自身对左深加法链可检最大项数：从 544 项提升至 **≥ 2,000 项**（目标值，待实测，较 `E38 add500` 留 ≥ 4× 余量）；
   - 端到端 `jenny check` 可检最大项数受限于上游 `rd_parser.ts` 与下游 `borrow_cfg/build.ts` / `ownership_checker.ts` 的既有递归深度（不属本切片范围），`C-4` 实施单分别实测 `decl_check` 单独调用极限与端到端 CLI 极限并记入任务日志。

---

### 3.7 B.7 性能预估与实测方法

- **变化预估（目标值，待实测）**：
  - **检查耗时**：现行 `ty_audit` 实测每有效节点平均被 `typeOf`/`synth` 求值 **5.67 次**（647,867 / 114,176）。重构为单趟收集 + Union-Find 摊还 $O(\alpha(n))$ 求解后，每节点求值次数降至 **1 次**（降幅约 80%），预计 `E38`（`opt16`/`add500`/`meth400`）与 `spec_corpus --strict` 总耗时**持平或下降 15%～35%**（目标值，待实测）。
  - **内存占用**：`SolveSession` 按语句创建、语句末即丢弃，单语句约束与槽数组开销预计 **< 100 KB**，全仓检查进程峰值 RSS 变化预计在 **±5% 以内**（目标值，待实测）。
- **实测方法（`C-4` 收尾单必跑）**：在两个独立 `git archive` 导出副本（切片 C 前基线 vs `C-4` 提交态）上同机串行测量并对照：
  1. `cd compiler && node tools/check_perf_guard.ts`（3 次取中位数，对比 `opt16` / `add500` / `meth400`）；
  2. `/usr/bin/time -v node tools/spec_corpus.ts --strict`（对比墙钟耗时与 `Maximum resident set size`）；
  3. `node tools/ty_audit.ts`（对比总耗时、节点求值次数与 `时而推不出、时而推得出` 计数）。

---

## 4. 必做失败关闭防线清单（SOP §4.2 第 4 项）

每张实施单 G4 时须在任务日志中逐号核对并回填实际 `文件:行号`；任何一条不可静默滑进 `external` 或放行：

| 编号 | 防线名称 | 守卫条件与未识别分支处理 | 违反时的结果（诊断码 / 内部断言） |
| :-: | :--- | :--- | :--- |
| **`FC-1`** | 零 `InferVar` 泄露入 AST | `SolveSession.commit()` 对每个写入 `e.ty`/`e.coerce`/`e.inst` 的类型先跑 `assertNoInferVar(ty)` | 抛内部错误 `Error("内部错误：未消解的 InferVar 泄露到 Core AST")` |
| **`FC-2`** | 单节点单次提交不变式 | `commit()` 写入 `e.ty` 前检查冲突（与 `tyWriteAudit` / `E36` 对齐）；同一节点若已写入不同非空规范化类型立即中止 | 抛内部错误 + `E36 ty_audit --gate` 冲突 = 0 |
| **`FC-3`** | 固定整型绝不向浮点隐式宽化 | `unifyJoin(Fixed(Int), Free(?float))` 禁止宽化为 `f64`，直接走范围/族错分支 | 稳定报 **`E0313`**，守住 `SH/*/mix_cont_bad` 与 `S2` 反例 |
| **`FC-4`** | 无自然型字面量必报 `E0312`（且不叠报） | Phase 2b 绝不对 `hasNaturalType === false` 的 `Free(?null)` / `Free(?opt_int)` / `Free(?opt_float)` / `Free(empty_array_elem)` 整侧默认化；Phase 2c 仅对**未置 `errored`** 的残余无自然型叶子报 `E0312`，不得回落 `void`/`OPAQUE`；若该叶子已在外部非可空约束（`r07`/`r08`/`s01`/`s02`）或泛型 `D122`（`d347`）中报过 `E0345` 并置 `errored = true`，严禁叠报 `E0312` | 稳定报 **`E0312`**（`null`、`[]`、`(null, 1)`、`[null]`、`[[]]`、`if c { null } else { null }`、`r04`～`r06` 等全覆盖），且与 `E0345` 零叠报 |
| **`FC-5`** | `?null`/`?opt_*` 绝不参与泛型实参推断（含比较位 `D347`） | `InstCall`/`InstCtor` 遇到 `?null` / `?opt_int` / `?opt_float` 实参落在泛型形参位（含比较运算 `id(null) == null/5/o`，**`Q1` 选 A**）时禁止绑定或自绑定 `?T`，沿用 `D122` 报 `E0345` 并标记所涉 `null` 叶子 `errored = true`（关闭 `D347`） | 稳定报 **`E0345`**（附 `NULL_ARG_FIX` 显式类型实参提示），且不叠报 `E0312` |
| **`FC-6`** | 丢弃位严格复位防漏检 | `ShellContext = discard` 只沿壳的值臂（块尾 & 表达式臂）向下透传；进入条件、被测式、守卫、二元/调用/构造等任何值位操作数时强制复位为 `value` | 若未复位将导致嵌套值位漏报 `E0345`/`E0313`，由 `SH/*/noexp/*` 与撤回刀锁死 |
| **`FC-7`** | 转换链 `coerce` 仅挂叶子 | `checkShellRules` / `collectShell` 严禁在 `IfExpr`/`MatchExpr`/`CatchExpr`/`BinaryExpr("??")` 壳节点自身写 `ToDyn`/`ToHeapDyn`/`NullLift`/`ResultLift` | 转换链只写于各臂产生值的叶子；违者触发 `E32` 网格 `UAF`/`DOUBLE_DROP` 或 `E31` 断言 |
| **`FC-8`** | `MatchExpr` 发散与 `never` 分离 | `MatchExpr` 仅在 `matchExhaustive === true` 且全非守卫臂为 `never` 时才定型为 `never`；`CatchExpr` 值类型恒为成功侧解包类型（架构指南坑 6） | 违者报 `E0345` 误拒或漏报 `E0336` |
| **`FC-9`** | 非引用一元 `*` 强制失败关闭 | `UnaryExpr("*")` 对任意非引用（含整数字面量 `*2`）均经 `derefOf` 校验并写入哨兵，严禁 `literalOnly` 早退静默 `return`（关闭 `D327`） | 稳定报 **`E0345`**，零 `TyCoverageError` |
| **`FC-10`** | 多候选关联函数单趟失败关闭 | `InstCall` 对多候选 `W.mk()` 若在期望收敛后仍不唯一且非两两重叠，当场报 `E0518`；重叠跳过不叠报 | 稳定报 **`E0518`**，零静默放行，不依赖 `assocAmbig` 表 |
| **`FC-11`** | 泛型构造 / `new` / `.as<T>()` 壳接收者双向覆盖 | `NewExpr`（`heap`/`gc`/`handle`/`arena`）向操作数下推内层期望，`ConstructExpr` 求解后同步提交自身 `e.ty` 与 `e.inst.ctor`（关闭 `D282`/`D331`）；`CastExpr`（`.as<T>()`）统一经求解器 `collect` 向任意接收者（含四壳）传值上下文并提交自身与接收者 `e.ty`（关闭 `D348`） | `assertTyCoverage` 零 `TyCoverageError` 崩溃 |
| **`FC-12`** | 探阶段零副作用与零模块级状态 | `SolveSession` 仅存在于单次语句调用栈上（无模块顶层可变变量）；凡经 `effect()` 写入均服从 `probing()` 屏蔽 | `E37 state_guard` 0 违规；`probeSelfCheck` 0 写入违例 |

---

## 5. 迁移与验证策略（对应交接单 C.1～C.4）

### 5.1 C.1 新旧引擎对照策略：离线双树逐节点对拍（零生产期 `Txx`）

对比两种过渡方案：

| 方案 | 做法 | 优点 | 缺点 | 结论 |
| :--- | :--- | :--- | :--- | :---: |
| **方案 A（采用）：导出副本双树离线逐节点对拍 `solver_diff.ts` + `impact_scan.ts`** | 不在生产检查器里保留旧引擎；新增只读工具 `compiler/tools/solver_diff.ts`，在两个独立 `git archive` 导出副本（基准树 vs 当前树）上各自子进程运行，逐单元、逐 Core 表达式节点比对规范化后的 `e.ty`、`e.coerce`、`e.inst`、`ForStmt.{iterFn,itemTy,secondTy}`、`CatchExpr.binderTy`、`PatternLiteral.ty` 与全部诊断多重集 | ① 严格满足 SOP §4.1 第 7 条（零平行实现共存、零 `Txx` 临时债与退役单）；② 独立进程加载两棵树，杜绝共享状态干扰；③ 可直接复用 `impact_scan.ts` 基础设施 | 需要一次约 200 行的只读对拍脚本投入 | **✅ 采用** |
| 方案 B（弃用）：生产检查器内挂 `JENNY_SOLVER_SHADOW=1` 双跑并登记 `Txx` | 在 `decl_check/` 同时维护旧 `synth`/`check` 与新 `solver.ts` | 单进程内随时切换 | 违背 SOP §4.1 第 7 条；`patch_census` `T`/`W`/`F` 短期翻倍；实施期间双份维护成本极高；还需额外开退役单 | ❌ 不采用 |

**`solver_diff.ts` 对照全集覆盖要求**（每张实施单 `C-2`、`C-3`、`C-4` 提交前必跑）：
1. 全部 `spec_corpus`（2,795 条）；
2. 全部 35 号 K0 公理语料（74 条）；
3. `library/` 与 `benchmarks/` 全部 `.jn`/`.jni`（含 `seed_10` 20 文件）；
4. `SH/` 矩阵全 88 格 + `E28` 类型矩阵 3,601 格 + `E29` 规则矩阵 960 格；
5. `E32` 转换网格 v2（3,143 格）；
6. 至少 1 个新随机种子 `fuzz.ts --n 3000` 生成的全部程序。

**允许差异白名单口径（已纳入 `Q1` / `Q2` / `Q3` 选 A 裁定的封闭列表）**：
- **`C-2` 白名单（仅 4 项）**：
  1. **S-3（`Q1` 选 A）**：壳内含字面量元组与浮点字面量合流（如 `s03_tuple_lit_float_join.jn` `(if c { (x, 1) } else { (2.5, 3) }).p1`）由现行 `E0345` → 统一报 **`E0313`**（与 `SH/if/noexp/mix_cont_bad_f` 对齐）；
  2. **`D349`（`Q3` 选 A）**：`null` 与浮点字面量同壳合流进入可空整数去向（`d349_null_float_into_nullable_int.jn` `f1`～`f3`）由现行零诊断误收（`jrt` 运行期 `illtyped`）→ 按规则 N.1 对浮点叶子报 **`E0313`**；
  3. **`D327`**：非引用解引用字面量 `*2` 由内部崩溃 `TyCoverageError` → 稳定报 **`E0345`**；
  4. **`D348`**：四壳（`if`/`match`/`catch`/`??`）作 `.as<T>()` 接收者（`d348_shell_cast_recv.jn`）由内部崩溃 `TyCoverageError` → 零诊断通过且接收者/转换节点 `e.ty` 落定。
- **`C-3` 白名单（仅 3 项 + 1 项非关闭预警）**：
  1. **S-5 / `D347`（`Q1` 选 A）**：比较运算位泛型 `null` 实参（`d347_generic_null_cmp.jn` `f1`～`f3`：`id(null) == null / 5 / o`）由现行零诊断误收 → 按 `next/01 §3.5`（`D122`）报 **`E0345`**（且不叠报 `E0312`）；
  2. **`D282` / `D331`**：`new heap Vec.new()` 与 `Bag { items: Vec.new(), n: 1 }` 由内部崩溃 `TyCoverageError` → 零诊断通过且 `e.ty` / `e.inst.ctor` 落定；
  3. **`D308`**：类型集泛型体内字面量 `e.ty` 由 `i64` → 类型集形参 `T`；
  4. **`D318` 语句位预警（非关闭项）**：不同根的 `D318`（类型集形参上的用户 `impl` 关联函数 `T.mk(...)`）在语句位若命中 `solver_diff` / `impact_scan`，可能从 `TyCoverageError` 崩溃变为失败关闭 `E0348`（若全仓 6,938 文件零命中则实际差异 0；若命中须在 `C-3` 日志单独注记，不关闭 `D318`）。
- **白名单之外**：其余全部节点 `ty`/`coerce`/`inst` 与诊断（含码、位置与条数，包括 `s04` 的 2 条 `E0345`）差异必须为 **0**。

---

### 5.2 C.2 零语义差异门禁（每张实施单硬准出）

每张实施单（`C-1`～`C-4`）均须在导出副本上全部满足：
1. `cd compiler && node tools/regress.ts`（含 `E16`/`E18`/`E20`～`E24`/`E27`～`E38`/`E40`～`E43`）**全绿**，`node tools/regress.ts --catalog` **一致**；
2. `SH/` 矩阵 **88/88 格不退化**（E28 异常 0）；
3. `E23` / `E24` 健全性缺陷 **0 / 0**，且每张改检查器的单另跑一个本批次新种子 `fuzz --n 3000` 健全性缺陷 **0 / 0**；
4. `ty_audit.ts --gate` 写入冲突 **0**，覆盖率 **100.0%**（缺 `ty` 0）；
5. `impact_scan.ts` 全仓 6,938 个可比文件预测外差异 **0**；
6. `solver_diff.ts` 对拍预测外 `ty`/`coerce`/`inst`/诊断差异 **0**；
7. 验收线阶段复跑 `regress --full`（E16x 进程内跨序 6 遍差异 **0**）与合入前 `--with-cli`。

---

### 5.3 C.3 补丁指标目标（目标值，待实测）

对照 A.3 实测基线（`r15-s4-accepted` @ `3acaaf60` vs `HEAD = b0381a12`），重构完成后的 `patch_census.py` 目标如下（均为**目标值，待实测**）：

| 指标 | `r15-s4-accepted` 基线 | `HEAD = b0381a12` 现值 | 切片 C 完成后 `decl_check*` 目标 | 切片 C 完成后全仓目标 | 说明 |
| :--- | --: | --: | --: | --: | :--- |
| **`T`（旁注表）** | 6（`decl_check` 2） | 9（`decl_check` 4） | **`D41` 四表归零（4 → 0）**；总计 **≤ 1**（`Map`）或 **0**（线性数组） | **≤ 6**（`Map`，不高于 S4 基线 6）或 **≤ 5**（线性数组） | **`D41` 四张跨趟记账表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）彻底归零**；全仓其余 5 张属非 `decl_check` 子系统（`gc_roots` 2、`borrow_cfg/build` 2、`ownership_checker` 1）。`SolveSession` 语句局部表达映射按 §2.2 真实计账：若用 `Map<Expr, InferTy>`（计入 `T +1`），在 `C-1` 日志按 SOP §4.1 登记其单语句生命周期与零跨趟语义；若因性能与内存局部性选用线性 `slots` 数组（不计入 `T`），严禁以“规避 `patch_census` 计数”作为选型理由 |
| **`S`（语法形状分派）** | 77（`decl_check` 32） | 66（`decl_check` 6） | **≤ 2** | **≤ 62** | 删除 `synth.ts` 与 `literals.ts` 中的冗余形状分派，仅保留统一 `shellOf` 入口 |
| **`F`（分派函数数）** | 25（`decl_check` 4） | 27（`decl_check` 4） | **≤ 2** | **≤ 25（不高于 S4 基线）** | 消除壳分派跨多函数散落 |
| **`W`（`switch (x.kind)` 入口）** | 98（`decl_check` 29） | 125（`decl_check` 35） | **≤ 24（低于 S4 `decl_check` 29）** | **≤ 114（较 `HEAD` 净减 ≥ 11）** | 注：全仓基线较 S4 多出的 +27 含非 `decl_check` 新增的 `backend/lower/`（+14）、`borrow_cfg/types.ts`（+11）等，不属切片 C 范围；`decl_check` 自身降到低于 S4 基线 29，且较 `HEAD` 净减 ≥ 11 |
| **`K`（类可变侧信道字段）** | 36（`decl_check` 0） | 41（`decl_check` 0） | **0** | **41（不增）** | 求解器用纯函数 + 局部 `SolveSession` 数据对象，严禁新增类可变侧信道字段 |
| **`G`（读 `.grouped`/`.pipe`）** | 22（`decl_check` 15） | 10（`decl_check` 6） | **≤ 6（不增）** | **≤ 10（不增）** | 仅保留规范条文要求的 `grouped`（`-(128)`、`iter fn` 管道/迭代源）与 `pipe` 读取 |

---

### 5.4 C.4 每张实施单的撤回变异计划

每张实施单在 G4 均须在导出副本上执行对应撤回刀，确认门禁或专项测试立即变红并记入任务日志：

| 实施单 | 撤回刀（每刀只改一处） | 预期变红门禁 / 用例 |
| :--- | :--- | :--- |
| **`C-1`** | **M1-1**：把 `unifyJoin(Fixed(Int), Free(?float))` 改为宽化 `f64`；<br>**M1-2**：把 `Free(?null)` 遇 `generic_param` 改为直接绑定 `?T := ?null`（或取消 `errored = true` 导致叠报 `E0312`）；<br>**M1-3**：把 `Free(?null) ⊔ Free(?int)` 改为“当场报 `E0312`”或“Phase 2b 兜底成 `i64` 后强报 `E0345`”（破坏 `Free(?opt_int)` 无自然型与 `hasNaturalType` 整侧门控）；<br>**M1-4**：在 `solver_diff.ts` 故意注入一处 `ty` 差异检查其退出码 | `M1-1` / `M1-2` / `M1-3` 令 `tests/sema/solver_tests.ts` 对应单元测试（含 `r01`～`r10` 与 `s01`～`s04` 14 格约束模型测试）转红；`M1-4` 令 `solver_diff.ts` 退出非 0 |
| **`C-2`** | **M2-1**：撤回 `collectShell` 中 `discard` 态向嵌套值臂透传（改为始终传 `value`）；<br>**M2-2**：撤回 Phase 2b 残余 `?int`/`?float` 自然型默认化；<br>**M2-3**：撤回 `FC-9`（`UnaryExpr("*")` 对字面量跳过报错直接 `return`）；<br>**M2-4**：把 `Join` 对 `Fixed(Int) ⊔ Free(?float)` 改为宽化 `f64`（或回退到 `E0345`）；<br>**M2-5**：撤回 `FC-11` 中 `CastExpr` 经求解器向壳接收者传上下文并写 `e.ty`（回归 `D348`） | `M2-1` 令 `SH/*/nest_disc/cross_fam` 4 格变红；`M2-2` 令 `G-41` 正例语料与 `SH/*/noexp/lit` 变红；`M2-3` 令 `D327` 反例语料变红（`TyCoverageError`）；`M2-4` 令 `SH/*/noexp/mix_cont_bad_f` 与 `s03`（`Q1` 选 A）反例变红；`M2-5` 令 `D348` 正例语料变红（`TyCoverageError`） |
| **`C-3`** | **M3-1**：撤回 `NewExpr` 向操作数下推 `expected.inner`（回归 `D282`）；<br>**M3-2**：撤回 `ConstructExpr` 提交自身 `e.ty`（回归 `D331`）；<br>**M3-3**：撤回 `TypeSetLit` 将 `?int` 绑定为 `T`（改回落 `i64`，回归 `D308`）；<br>**M3-4**：撤回 `InstCall` 多候选关联函数当场报 `E0518`；<br>**M3-5**：撤回 `FC-5` 比较位泛型 `null` 实参禁自绑定与 `D122` 报 `E0345`（回归 `D347`） | `M3-1` 令 `D282` 语料变红；`M3-2` 令 `D331` 语料变红；`M3-3` 令 `D308` 专项 AST 断言单测变红；`M3-4` 令 `E0518` 语料全红；`M3-5` 令 `D347`（`Q1` 选 A）反例语料变红（零诊断误收） |
| **`C-4`** | **M4-1**：将左深二元树显式工作栈切回直接递归 `collectExpr(e.left)`；<br>**M4-2**：在 `settleOptChains` 切回递归并跑深链探针 | `M4-1` 令新增 `D139` 深度单测（≥ 1,500 项）报 `RangeError: Maximum call stack size exceeded`；`M4-2` 令深链单测爆栈或超限 |

---

## 6. 拆单方案、撞车清单与实施窗口（对应交接单 D.1～D.3）

### 6.1 D.1 拆单方案（4 单串行）

| 切片 ID | 范围与核心交付物 | 文件归属 | 依赖与并行性 | 预计规模（目标值，待实测） | 本单关闭台账 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`C-1`**<br>求解器底座 + 离线双树对拍工具 | ① 新建 `verify/decl_check/solver.ts`（`InferTy`、`InferVar` 含 `?opt_int`/`?opt_float`、`hasNaturalType`、Union-Find、封闭约束集、对称 `unifyJoin`、`PeerEq`/`Coalesce`、定点求解、门控残余默认化、`zonk` 与 `FC-1`/`FC-3`/`FC-4`/`FC-5` 断言），不接入主流程；<br>② 补齐求解器独立单元测试 `tests/sema/solver_tests.ts`（覆盖格律交换律/结合律、`r01`～`r10` 与 `s01`～`s04` 14 格约束模型、容器嵌套、类型集、`D116`/`D122`）；<br>③ 新建只读离线对拍工具 `compiler/tools/solver_diff.ts`（覆盖 `spec_corpus`/35 号/`library`/`benchmarks`/`SH/`/网格/`fuzz`） | 新建：`verify/decl_check/solver.ts`、`tests/sema/solver_tests.ts`、`tools/solver_diff.ts`；微改：`tools/regress.ts`（接入求解器单测） | **前置首单**（与现行检查器零侵入，零行为变化） | 约 4 文件，~700 行（目标值，待实测） | —（铺垫） |
| **`C-2`**<br>字面量、容器与控制流四壳统一迁移 + 退役 `FlexMask` | ① 将标量/负号字面量、二元/移位/比较/区间、元组/数组字面量、`UnaryExpr("*")`（关 `D327`）、`CastExpr` 壳接收者（关 `D348`）与四壳（`if`/`match`/`catch`/`??` 统一 `ShellContext`）切入 `solver.ts`；<br>② 落实 **`Q1` 选 A（S-3）** 与 **`Q3` 选 A（`D349`）**：壳内含字面量元组与浮点合流统一报 `E0313`、`null` 与浮点同壳入可空整数去向报 `E0313`；<br>③ 彻底删除 `FlexMask`/`FlexType`/`fixedFlex`/`joinFlexFallbackTy`/`unifyFlexForParam`/`resolveExprTypeFlex`（132 处清零）；<br>④ 全量跑 `solver_diff.ts` + `impact_scan.ts` + `SH/` 88 格，补齐 `D327` / `s03` / `D349` 反例与 `D348` 正例语料 | `verify/decl_check/{solver,check,synth,compat,literals,operators,call_sig,unprovable}.ts`、`tests/spec_corpus/{E0313,E0345,pass}/` | 依赖 **`C-1`** | 约 9 文件，净变动约 -350 行（删旧补丁 > 新增，目标值，待实测） | **`D327`**、**`D348`**、**`D349`** |
| **`C-3`**<br>单趟实例化、退役 `D41` 四表 + 关 `D308`/`D282`/`D331`/`D347` | ① 将 `CallExpr`、`ConstructExpr`、`NewExpr`、单元变体 `FieldExpr`、泛型函数名作值 `IdentExpr` 切入单趟 `InstCall`/`InstCtor`；<br>② 落实 **`Q1` 选 A（S-5 / `D347`）**：比较位泛型 `null` 实参（`id(null) == null/5/o`）按 `D122` 报 `E0345` 且不叠报 `E0312`；<br>③ 彻底删除 `callInst`/`ctorInst`/`assocAmbig`/`assocOverlap` 四张记账表及 `noteCall`/`noteCtor`/`mergeArgs`/`NotePrio` 与 `decl_rules.ts:874-923` 延后结算；<br>④ `post_inst.ts` 改为直接遍历 Core AST `e.inst`；<br>⑤ 落地 `TypeSetLit` 将类型集泛型体内字面量 `e.ty` 提交为 `T`（关 `D308`）并核验 `gen.ts`；<br>⑥ 补 `D282`/`D331`/`D308` 正例与 `D347` 反例语料（一分支一文件）及 AST 断言单测 | `verify/decl_check/{solver,context,call_sig,operators,check,decl_rules,post_inst,probe_guard,unprovable}.ts`、`tests/spec_corpus/`、`tests/sema/` | 依赖 **`C-2`** | 约 11 文件，净变动约 -250 行（`D41` 四表 `4 → 0`，目标值，待实测） | **`D41`**、**`D308`**、**`D282`**、**`D331`**、**`D347`** |
| **`C-4`**<br>显式工作栈根治 `D139` + 性能实测与收尾 | ① 将 `solver.ts` `collect` 主循环（二元链/字段链/方法链）、`settleOptChains`、`post_inst.ts` 遍历改为显式堆工作栈；<br>② 实测 `D139` 栈深极限（目标 `decl_check` ≥ 2,000 项）并补专项单测；<br>③ 实测 B.7 耗时/内存对照与 C.3 最终 `patch_census`；<br>④ 全量清理残留无用辅助函数与注释 | `verify/decl_check/{solver,synth,literals,post_inst}.ts`、`tests/sema/` | 依赖 **`C-3`** | 约 5 文件，~250 行（目标值，待实测） | **`D139`** |

> **串行理由**：`C-1 → C-2 → C-3 → C-4` 均密集修改 `verify/decl_check/` 核心文件，不可互相并行，必须严格串行、每单独立验收合入后再开下一单。

---

### 6.2 D.2 撞车清单（基于 `tickets.ts` 与 `s2_8_promotion_plan.md` 实测盘点）

| 在途 / 待开工任务 | 当前状态（`tickets.ts` / 计划实测） | 触及文件 | 与切片 C 是否撞车 | 建议先后顺序 / 冻结窗口 |
| :--- | :--- | :--- | :---: | :--- |
| **`S2.8-1`～`S2.8-Z`**（`next/07`/`05`/`04` 升格 + `next/03` 同步闭环） | 盘点单 `S2.8-0` 已于 `3f6f3f9c` 合入，待用户拍板 `Q1`–`Q9` | `docs/design/specs/`、`tools/spec_audit.ts`、`tests/runtime/exec_tests.ts`（**取推荐方案时零 `decl_check/` 改动**；仅当 `Q1` 或 `Q3` 选扩展前端检查器时触及 `decl_check`） | **条件零撞车**（取 `Q1`–`Q4` 推荐方案时 **0 重叠**；选扩展方案时与 `C-2`/`C-3` 撞 `check.ts`） | 若 `Q1`–`Q4` 按推荐方案拍板，**可与切片 C 全程并行**；若 `Q1`/`Q3` 选改检查器，则让 `S2.8-2` 错开 `C-2`/`C-3` |
| **`T-20261112-dropeff-inference`**（`Std-Prep-DropEff`，`D133`） | `tickets.ts` 显示“待指派”（`claude-code`） | `verify/effect_inferencer.ts`、`verify/flow_summary.ts`（不改 `decl_check/`） | **低冲突 / 无重叠**（仅消费 `decl_check` 产出的冻结 `e.ty`/`e.inst`） | 可与切片 C 并行（`C-1`～`C-4` 冻结 A.4 注解契约，不改 `effect_inferencer.ts`） |
| **`Builtin-Prep-1`～`3`**（`BG1`～`BG6` + `D170`，标准库前清障） | 待起草（须等 `P-36`/`P-37` 拍板） | `library/builtin/*.jni`、`sema/builtins*.gen.ts`、**`verify/decl_check/member_access.ts`**、`verify/decl_check/call_sig.ts`、`verify/decl_check/check.ts` | **🔴 高冲突**（同改 `call_sig.ts`、`check.ts`、`member_access.ts`） | **严格错峰**：要么 `Builtin-Prep-1`～`3` 全部在 `C-2` 开工前合入，要么排在 `C-4` 合入之后（推荐后者，以免旧 `call_sig` 改动在 `C-3` 被重写） |
| **`D331` / `D282` / `D327` / `D347` / `D348` / `D313` / `D318` / `D249` 等 `decl_check` 清债小单** | 开放待排期 | `verify/decl_check/{check,call_sig,operators,patterns}.ts` | **🔴 高冲突**（同改 `decl_check/`） | `D282`/`D331`/`D327`/`D347`/`D348` 直接由切片 C 关闭，**严禁另开小单重复修**；`D313`/`D318`/`D249` 冻结至 `C-4` 合入后再开清债单 |
| **轨 B `A1`（`jrt` profiler）→ `A2`（`gen.ts` 埋点）** | `A1` 待指派（`agy-code`）；`A2` 待起草 | `A1` 改 `runtime/jrt.ts`；`A2` 改 `backend/js/gen.ts` | **无重叠**（切片 C 不改 `jrt.ts`，`gen.ts` 仅 `C-3` 核验 `D308` 既有 `litForType`） | `A1` 完全可与切片 C 并行；`A2` 若触及 `gen.ts` 仅与 `C-3` 轻错峰即可 |
| **`M0.2.3` `C99-0`**（C99 后端开工） | 阻塞于 Wave 2 出口 + `S2.8` + 切片 C | `backend/c99/`（重度消费 `e.ty`/`e.coerce`/`e.inst`） | **硬前置依赖** | **硬红线（用户 2026-12-02 已定）**：切片 C 全部 4 单（`C-1`～`C-4`）必须在 `C99-0` 开工前合入 `develop` |

---

### 6.3 D.3 两种实施窗口对比（供用户拍板）

基于已合入的 `S2.8-0` 盘点报告（[`s2_8_promotion_plan.md`](./s2_8_promotion_plan.md) §3.2），两种窗口方案对比如下：

| 维度 | 方案 1：与 `S2.8` 并行推进（**推荐**） | 方案 2：排在 `S2.8` 全部合入之后、`C99-0` 之前 |
| :--- | :--- | :--- |
| **前提条件** | 用户对 `S2.8-0` 的 `Q1`–`Q4` 采取推荐方案（零编译器前端改动）；冻结 `Builtin-Prep` 与 `decl_check` 清债小单直至 `C-4` 合入 | 等待 `S2.8-1`～`S2.8-Z` 全部 5 单串行验收合入后启动 `C-1`～`C-4` |
| **文件冲突风险** | **极低**：`S2.8` 改 `docs/design/specs/`、`tools/spec_audit.ts`、`tests/runtime/exec_tests.ts`；切片 C 改 `verify/decl_check/` 与 `tools/solver_diff.ts`（唯一潜在公共文件仅 `tools/regress.ts` 注册行，合并一行解决） | **零文件冲突** |
| **进度与 `C99-0` 阻塞风险** | **大幅缩短关键路径**：`S2.8`（5 单串行）与切片 C（4 单串行）同步推进，`S2.8-Z` 收口时切片 C 基本同步收官，立刻解锁 `C99-0` | **拉长关键路径**：5 + 4 = 9 单全串行，显著推迟 `C99-0` 开工；若 `C-2`/`C-3` 出现返工将直接顺延 C99 里程碑 |
| **回滚 / 排障隔离** | 若 `S2.8-2` 最终用户选择扩改检查器（非推荐项），只需在 `S2.8-2` 与 `C-2`/`C-3` 间短暂串行等待该单合并，不影响 `C-1` 先行 | 每阶段只有一条编译/规范主线变动，归因最简单 |
| **建议** | **✅ 推荐**：`C-1`（纯新建文件）可在用户确认拆单后立刻与 `S2.8-1` 并行起跑；若 `S2.8` `Q1`–`Q4` 走推荐方案，则 `C-2`～`C-4` 全程与 `S2.8` 并行 | 仅在用户决定 `S2.8` `Q1`/`Q3` 大改前端检查器且希望零分支合并协调时选用 |

---

## 待用户裁定项

无。

> **说明**：首轮独立评审提起的语义分歧 `Q1`（S-3 壳内含字面量元组与浮点合流报 `E0313` vs 保持 `E0345`；S-5 / `D347` 比较位泛型 `null` 实参报 `E0345` vs 保持误收）已由用户于 2026-12-02 拍板**选 A**（见 [`Q1`](../../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md)）；第 2 轮返工熔断 `Q2` 已由用户拍板**选 A**（按复核报告修好 `?null` 与数值字面量合流规则并手推 `r01`～`r10`/`s01`～`s04`；删掉 S-4 保持现行 2 条 `E0345`，不扩大范围，见 [`Q2`](../../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md)）。上述裁定已全部落入本 v3 设计卡，除此外未发现新的规范空白或语义分歧。按交接单约定，**§6.1 拆单方案（`C-1`～`C-4`）与 §6.3 实施窗口选择（方案 1 vs 方案 2）**将在本 v3 设计卡通过独立评审复核后、起草切片 C 实施单前呈报用户确认，不阻塞本设计评审流程。

## 请验收线确认项

> v1 原 4 项与 v2 已通过的 7 项（`Q1` 选 A 两项、`noteCall`/`noteCtor` 21、`slots` 诚实计账、`D347`/`D348` 归类、`?null ⊔ ?T` 不叠报 `E0312`）已在[`首轮评审报告`](../../tests/2026-12-02_slice_c_solver_design_acceptance.md)与[`复核报告`](../../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md) §2 确认。本轮 v3 返工请重点复核以下 3 项：

1. **`Free(?null) ⊔ Free(?int/?float)` 重写为无自然型 `Free(?opt_int/?opt_float)` + 14 探针逐格手推**：确认 §3.1.1～§3.1.4、§3.2、§3.5、`FC-4` 与 `M1-3` 已完整落地“兄弟字面量自然型不约束 `null`、整侧 `hasNaturalType` 门控 Phase 2b 兜底、外部约束决定接受/`E0345`/`E0312`”三分支模型，且 §3.1.3 表 2 中 `rework/r01`～`r10` 与 `s01`～`s04` 全部 14 格手推结果与 `HEAD = b0381a12`（及 `s03` 的 `Q1` 选 A）逐格吻合。
2. **删除未经批准的 S-4 条数收敛，保持 `s04` 现行 2 条 `E0345`**：确认卷首定位铁律、§3.1.3 规则 N.2、§3.5 B.5 与 §5.1 `C-2` 白名单已彻底移除 S-4，明确 `s04` 保持 2 条 `E0345`，不扩大本切片语义改动范围。
3. **三处小误修正**：确认 §5.1 `C-2` 白名单第 3 项探针名已修正为 `d348_shell_cast_recv.jn`、§5.1 `C-3` 白名单第 4 项与 §3.5 中 `D318` 描述已修正为“类型集形参上的用户 `impl` 关联函数 `T.mk(...)`”，卷首定位铁律与封闭清单已同步收口。
