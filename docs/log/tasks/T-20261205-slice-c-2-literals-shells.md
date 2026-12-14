# 任务日志：`T-20261205-slice-c-2-literals-shells`（切片 C-2：字面量、容器与控制流四壳统一迁移，退役 `FlexMask`，关 `D327`/`D348`/`D349`）

- **交接单：** [`docs/handoff/T-20261205-slice-c-2-literals-shells.md`](../../handoff/T-20261205-slice-c-2-literals-shells.md)
- **权威共用结构设计卡：** [`docs/plan/archive/slice_c_inference_engine_design.md`](../../plan/archive/slice_c_inference_engine_design.md) `v3`（已验收定案 `0c416d2d` + 2026-12-05 按 `Q3=A` 补齐 `D349`；本单不重写共用设计卡，下述为第 0 步增量核对与 `C-2` 落地设计卡摘要）
- **所属批次：** [`B-20261205-slice-c-solver`](../../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 2 / 4 单，串行，依赖 `C-1`，`step0_required: true`）
- **工作分支与基线：** `orch/T-20261205-slice-c-2-literals-shells`；第 0 步基准 `HEAD` = `cb29a8e5`（`merge-base HEAD develop` = `54ba2fed`；`node --version` = `v26.12.1`；工作区洁净）
- **当前状态：** 🔎 自检通过，待独立验收（首轮 `31a822b4`/`9faf207f`，首轮返工 `39f7ee6b`/`45ae3d1c`，二轮结构返工 `965441b3`；`orchestrator.ts verify` 全绿入账；待独立验收复核）
- **关联台账（本单关闭 3 条）：** [`docs/ledger/compiler.md`](../../ledger/compiler.md) 中的 **`D327`**、**`D348`**、**`D349`**（均已更新总览表并向状态轨迹追加“已修，待独立验收”；本单未新登记台账）
- **落地的提案：** 无（落地用户决策 `Q1=A` [`S-3`] 与 `Q3=A` [`D349`] 两项已拍板按规范改正）

---

## 1. 第 0 步触点扫描与增量核对（相对设计卡基线 `b0381a12`）

### 1.1 规范条款、生成物、库与语料触点

| 触点类型 | 精确位置 / 条款 | 本单关系 |
| :--- | :--- | :--- |
| **规范条款（只读依据）** | [`R02`](../../design/specs/reference/02_type_system.md)（原 `core/01`）§1.1（13 种约束来源、算术/移位/比较/分支合流、自然型兜底、`-(128)` 括号透明、浮点进整型 `E0313`）与 §1.4（类型兼容与转换链）；[`R01`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md)（原 `next/00`）§2.1 & §3.8；[`R03`](../../design/specs/reference/03_traits_and_generics.md)（原 `next/01`）§1.2 & §3.3～§3.5；[`R07`](../../design/specs/reference/07_ownership_and_borrowing.md)（原 `core/02`）§2.3 & §3.5（显式顶层解引用 `*expr`）；[`R15`](../../design/specs/reference/15_diagnostics_and_recovery.md)（`E0312`/`E0313`/`E0345`/`E0339`/`E0515`） | 零规范改动，仅作语义真值源 |
| **四大生成物** | `jenny_grammar.spec.ts` / `registry.gen.ts` / `attributes.gen.ts` / `builtins*.gen.ts` | **不修改** |
| **标准库与内建蓝图** | `library/`、`formal/`、`core/ast.ts`、`backend/lower/`、`runtime/jrt.ts` | **不修改** |
| **语料库** | `compiler/tests/spec_corpus/` | ① 新增单分支语料：`D327`（`*2` 报 `E0345`）、`s03`（`E0313`）、`D349`（`f1` `if`→`i64?`、`f2` `if ?? 2`、`f3` `match ?? 2` 各一文件报 `E0313`）、`D348`（四壳 `if`/`match`/`catch`/`??` 作 `.as<T>()` 接收者正例，含实跑断言）；② **既有语料迁移（见文末“请验收线确认项”第 1 条）**：`E0345/E0345-N376.jn`～`E0345-N379.jn` 4 条在 `G-41` 时期为 `FlexMask` 兜底行为编写的用例在 `Q1=A` 落地后改报 `E0313`，计划迁至 `E0313/E0313-N31.jn`～`E0313-N34.jn` |

### 1.2 相对 `b0381a12` 的 `decl_check/` 增量提交逐项核对

实测命令：`git log --oneline b0381a12..HEAD -- compiler/src/verify/decl_check*` 与 `git diff --stat b0381a12..HEAD -- compiler/src/verify/decl_check*`（共 7 次提交，17 文件，+2,604 / -113 行，其中 `solver.ts` 占 +2,071 行）：

| 提交 | 变更内容（仅 `decl_check/` 触点） | 与 `C-2` 冲突评估与保护措施 |
| :--- | :--- | :--- |
| `c9b3250f`（`D133` 返工） | `operators.ts` `opCallOf`/`unaryOp` 新增 `{ node: e }` 参数写入 `e.inst.opCall`；`check.ts`/`synth.ts` 全部一元 `-`/`~`、二元算符、下标、赋值调用点透传 `e` | **低风险、须显式保底**：`C-2` 将一元 `-`/`~` 与二元算符迁入 `solver.ts` 时，必须继续透传 `{ node: e }` 写入 `e.inst.opCall`（`effect_inferencer.ts` 消费，且 `solver_diff.ts` 会逐节点校验 `inst`） |
| `415bdcc2`（`D339`/`D340`/`D346`） | `check.ts` `leafCompat` 新增模块限定 `FieldExpr` `modFnOf` 泛型函数值；`call_sig.ts` `std.mem` `swap`/`replace`/`take` 记 `noteCall` | **无冲突**：不触及字面量/容器/四壳与 `FlexMask` |
| `1881bba2` & `063d740e`（`Builtin-Prep-1`/`3`，`P-37`） | `check.ts` 新增 `checkWritableIndexHost`/`checkWritableIndexChain`/`methodIsMutSelf`（调用 `resolveExprType(..., { allowFallback: true })`）、`ForStmt` `Range`/`RangeInclusive` 改走统一 `checkBuiltinSigBounds`；`synth.ts` `IndexExpr` 改用 `indexElemOf` + `lookupBuiltinOp` | **无冲突、须保两处契约**：① `C-2` 保留 `resolveExprType` 对外只读签名（内部由 `solver.ts` 驱动），确保 `checkWritableIndexChain`/`methodIsMutSelf` 等 54 处调用点无缝衔接；② `ForStmt` 区间迁移时完整保留 `checkBuiltinSigBounds` 校验与 `iter.span` 报点 |
| `b2642995`（`P-38` `mut []T`） | `compat.ts` `compatCo` 新增单向降级 `mut []T ⪯ []T`、`typeSame` 区分 `mutable`；`literals.ts` `literalCompatCo` 拒绝字符串字面量进 `mut []T`；`check.ts` 比较运算新增 `degradeMutSliceForCmp`（允许 `mut []T == mut []T` 经只读降级查 `Eq`/`Ord`）；`operators.ts`/`check.ts` 新增 `isExclusiveViewType` `E0515`；`synth.ts` `new stack` 定型为 `mut []T` | **无冲突、须显式保底两项**：① `compat.ts:50-54` `joinCompatTy` 对 `mut []T ⊔ []T` 与 `[]T ⊔ mut []T` 均天然对称返回 `[]T`，`solver.ts` 直接复用 `joinCompatTy`；`literals.ts` 的 `!want.mutable` 已由 `solver.ts` 复用 `literalCompatCo` 继承；② **`C-2` 迁移比较运算至求解器时必须完整保留 `degradeMutSliceForCmp`**（含 `TypeSlice` / `TypeNullable` / `TypeTuple` 递归降级），防止 `P-38` 切片比较回归 |
| `9482757a` & `87803a91`（`C-1`） | 新建 `solver.ts`（2,071 行，零接入生产流程）、`solver_tests.ts`（`E47` 39/39）、`solver_diff.ts` | **直接依赖**：落实 `C-1` 验收报告留给 `C-2` 的两项注意点——① `commitSession` 合并 `slot.coerce` 与 `pendingCoerces` 为同一节点单一写入；② 接入后用 `solver_diff` 对拍验证 `H13`/`H20`（`?opt_int` 遇 `InferNullable`）口径 |

**结论**：相对 `b0381a12` 的 7 次增量提交均**无未预见结构冲突**，不需重写设计卡。

### 1.3 逐文件 `FlexMask` 清理清单（实测检索口径，供验收线同口径复核）

- **检索目录**：`compiler/src/`（并全仓 `compiler/` 复核，确认 `compiler/tools/` 与 `compiler/tests/` 命中均为 **0**）
- **检索命令与正则**：`git grep -nE 'FlexMask|FlexType|fixedFlex|joinFlexFallbackTy|unifyFlexForParam|resolveExprTypeFlex' compiler/src/`
- **基线实测命中**：共计 **132 处**（与设计卡基线 `b0381a12` 完全一致，0 漂移），`C-2` 提交态目标为 **0 处**：

| 文件 | 当前实测命中数 | 待删除符号与清理方式 |
| :--- | --: | :--- |
| `compiler/src/verify/decl_check/compat.ts` | 14 | 彻底删除 `FlexMask`（`:60-65`）、`FlexType`（`:67-70`）、`fixedFlex`（`:72`）、`joinFlexFallbackTy`（`:81-131`） |
| `compiler/src/verify/decl_check/synth.ts` | 81 | 彻底删除 `resolveExprTypeFlex`（`:354-370`）、`resolveExprTypeFlexInner`（`:381-676`）及辅助 `isDeferrableLitExpr`（`:332-347`）；`resolveExprType`（`:372`）与 `inferCtorFieldArg`（`:279-329`）改为委托 `solver.ts` 只读求解；`synthShell`（`:682-756`）收口到求解器 |
| `compiler/src/verify/decl_check/check.ts` | 22 | 删除 `resolveBinaryOperands`（`:554-592`）、`checkLitContainer`（`:608-672`）、`BinaryExpr(..)`（`:1158-1160`）、`ConstructExpr` 变体（`:1652`）、`checkShellRules`（`:1967-2007`）、`ForStmt` 区间（`:2528-2530`）全部 `FlexType`/`resolveExprTypeFlex`/`joinFlexFallbackTy` 样板，统一迁入 `solver.ts` |
| `compiler/src/verify/decl_check/operators.ts` | 11 | 彻底删除 `unifyFlexForParam`（`:103-131`）；`instantiateSig` 步骤 `3b`（`:234-253`）改为接收 `solver.ts` 探阶段收集的 `InferTy` 列表并经同一 `SolveSession` + `unifyJoin` 合并（保留 `D41` 调用框架至 `C-3`） |
| `compiler/src/verify/decl_check/call_sig.ts` | 4 | 删除 `FlexType`/`resolveExprTypeFlex` 导入与使用；`callArgTys`（`:65-75`）的 `fallback` 改为返回 `solver.ts` 探阶段收集的 `InferTy`（供 `instantiateSig` 步骤 `3b` 在 `C-3` 前无缝衔接） |
| **合计** | **132** | **清零至 0** |

### 1.4 平行状态表、补丁指标基线与本批次 Fuzz 种子规划

1. **零新增平行状态表与模块级可变状态（`E37` / `FC-12`）**：
   - `SolveSession` 仅在单语句/单表达式调用栈上分配、语句末销毁，使用线性数组 `slots: ExprSlot[]`（零 `Map` 旁注表 `T +0`、零类侧信道字段 `K +0`、零模块顶层可变状态）。
   - 当前全仓 `patch_census.py compiler` 实测基线：`S=78 / F=28 / T=9 / R=264 / W=128 / K=47 / G=12`（其中 `decl_check*` 合计：`S=6 / F=4 / T=4 / R=124 / W=31 / K=0 / G=8`）。`C-2` 退役 `FlexMask` 与 `resolveExprTypeFlexInner` 后预期 `decl_check*` 的 `S`/`F`/`W` 均净减或持平、`T` 维持 4（`D41` 四表留给 `C-3` 清零）。
2. **本批次 Fuzz 种子规划（编排规则 4b）**：
   - 核查 [`docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json`](../../orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json)（号段 `[464971000, 464972000)`）：已分配 `464971000`、`464971001`（均属 `C-1` `ACCEPTING`），全局 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json) 未命中该号段；
   - `C-2` `IMPLEMENTING` 阶段规划顺序取未用种子 **`464971002`** 执行 `node tools/fuzz.ts --n 3000 --seed 464971002 --show 0`，届时仅追加至本批次 `fuzz_seeds.json` 的 `allocations`（`phase: "IMPLEMENTING"`），严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

## 2. 设计卡摘要：改什么与不改什么

### 2.1 改什么

1. **将字面量、容器与控制流四壳全面迁入 `solver.ts`（权威设计卡 §3.1–§3.3）**：
   - **标量与负号字面量**：`LiteralExpr`、`NullExpr`、`-N` 与 `-(128)` 括号透明规则统一经 `freshIntVar`/`freshFloatVar`/`freshNullVar` 收集与 `LiteralCheck` 校验；
   - **二元运算与区间**：算术/位运算（数值期望下推、窄值无损拓宽、`inst.binop` 一次落盘、用户 `@operator` 优先并透传 `{ node: e }` 写 `e.inst.opCall`）、移位运算（`Shift` 约束 + 常量移位量位宽校验）、比较运算（`PeerEq` + `hasNaturalType` 整侧门控 + 保留 `P-38` `degradeMutSliceForCmp` 与 `arena` 比较规则）、区间 `..`/`..=`（含 `ForStmt` 隐式/显式 `.iterate()` 透传与 `checkBuiltinSigBounds`）；
   - **容器字面量**：`TupleExpr`、`ArrayLitExpr`（含空数组 `[]` 自由 `empty_array_elem` 报 `E0312`、同形可空位剥 `?` 整体记 `NullLift`、数组长度 CTFE 校验、元素 `Join` 与反向 `Compat`）；
   - **控制流四壳统一收口**：在 `solver.ts` 建立单一入口 `collectShell(session, e, sh, ctx, env)` 与三态 `ShellContext`（`expected(want, where)` / `value(where)` / `discard`），取代散落在 `checkShellRules`、`checkNode`、`synthShell`、`resolveExprTypeFlexInner` 的重复分派；`shellArmEnv` 继续作为唯一臂作用域入口；
   - **`UnaryExpr("*")` 失败关闭（`FC-9`，关闭 `D327`）**：移除 `check.ts:1091-1094` 的 `if (!literalOnly(e.operand))` 静默早退，任意非引用操作数（含 `*2`、`*1.5`、`*true`、`*null`）统一经 `derefOf` 稳定报 `E0345` 并落哨兵，零 `TyCoverageError`；
   - **`CastExpr`（`.as<T>()`）壳接收者支持（`FC-11` 前半，关闭 `D348`）**：在 `checkRulesAt`/`solver.ts` 为 `CastExpr` 建显式分支（不再落入 `default`），以 `ShellContext = value` 收集任意接收者（含四壳 `if`/`match`/`catch`/`??`）并同步提交接收者与 `CastExpr` 自身 `e.ty`，零 `TyCoverageError`；
   - **落实 `C-1` 验收交接注意点**：`commitSession` 合并 `slot.coerce` 与 `pendingCoerces` 为每节点单一写入，杜绝 `ToDyn` + `InferNullable` 场景下的 `coerce` 覆写风险；并用 `solver_diff` 核对 `H13`/`H20`。
2. **落实已拍板两项按规范改正**：
   - **`S-3`（`Q1=A`）**：`Fixed(Int) ⊔ Free(?float)` 在 `unifyJoin`（`FC-3`）中统一报 **`E0313`**（覆盖壳内含字面量元组 `s03_tuple_lit_float_join.jn`、`E0345-N378`/`N379`、`H11/s2b` 及其共用 `Join` 的数组字面量孪生 `E0345-N376`/`N377`、`H11/s2a`/`s2c`）；
   - **`D349`（`Q3=A`）**：`null` 与浮点字面量同壳合流进入可空整数去向（`i64?`、`??` 产整数）经规则 N.1 对浮点叶子报 **`E0313`**；
   - 其余非白名单程序（含 `s04` 保持 2 条 `E0345`、`a3` 保持 1 条 `E0345` 等级联细节）经 `solver_diff.ts` 逐节点与诊断对拍对齐 `HEAD` **100% 零差异**。
3. **彻底退役 `FlexMask`（132 → 0）**：
   - 全部删除 §1.3 所列 5 文件 132 处符号；`callArgTys` / `instantiateSig` 步骤 `3b` / `inferCtorFieldArg` / 变体 `ConstructExpr` 在 `C-3` 到来前改用 `solver.ts` 只读探阶段 `SolveSession` + `InferTy` + `unifyJoin` 衔接（零 `FlexMask`、零新旁注表、零 `TEMP(Txx)`）。
4. **测试、语料与台账**：
   - 先红后绿补齐 `D327`/`s03`/`D349`（一分支一文件）反例与 `D348`（四壳 `.as<T>()` 含实跑断言）正例语料，按验收确认口径迁移 `E0345-N376`～`N379`；
   - 在 `docs/ledger/compiler.md` 为 `D327`/`D348`/`D349` 追加“已修，待独立验收”。

### 2.2 不改什么

1. **不删除 `D41` 四张归并表**（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）及 `noteCall`/`noteCtor`/`post_inst.ts`/`decl_rules.ts:874-923`——留给 `C-3`；
2. **不提前关闭或混修范围外台账**：不动 `D41`/`D308`/`D282`/`D331`/`D347`/`D139`（归 `C-3`/`C-4`），严禁顺手混修不同根台账（`D381`/`D318`/`D313`/`D293`/`D249`）；
3. **不修改禁止触及边界**：不改 `core/ast.ts`、`backend/lower/`、`backend/js/gen.ts`、`runtime/jrt.ts`、`docs/design/specs/`、`library/`、`formal/`；
4. **零临时措施与零双跑开关**：严禁新增 `TEMP(Txx)` 或生产期新旧双跑开关。

---

## 3. 必做失败关闭（FC）清单——按 AST 消费点系统清点

### 3.1 设计卡编号防线映射（`C-2` 必核防线，G4 逐号回填 `文件:行号`）

| 编号 | 防线名称 | `C-2` 落地要求与未识别分支处理 | 违反结果 |
| :-: | :--- | :--- | :--- |
| **`FC-1`** | 零 `InferVar` 泄露入 Core AST | `commitSession` 写入前对全部 `e.ty`/`e.coerce`/`e.inst` 执行 `assertNoInferVar` | 抛内部断言错误 |
| **`FC-2`** | 单节点单次提交冲突检测 | `commitSession` 比较既有 `e.ty` 与新规范化类型，不一致立即中止；合并 `slot.coerce` 与 `pendingCoerces` 单一写入 | 抛内部错误 + `E36` 冲突 = 0 |
| **`FC-3`** | `Fixed(Int) ⊔ Free(?float)` 禁宽化 `f64` | `unifyJoin` / `bindNumericClassToFixed` 直接对浮点叶子报 `E0313`（覆盖标量、元组/数组分量、四壳与数组字面量） | 稳定报 **`E0313`** |
| **`FC-4`** | 无自然型字面量必报 `E0312` 且零叠报 | Phase 2b 严禁默认化 `hasNaturalType === false` 的侧（`?null`/`?opt_int`/`?opt_float`/`empty_array_elem`）；Phase 2c 仅对未置 `errored` 的残余无自然型叶子报 `E0312`，不回落 `void`/`OPAQUE` | 稳定报 **`E0312`**，与 `E0345` 零叠报（`r04`～`r08`/`s01`/`s02`/`s04`/`a3` 精确匹配） |
| **`FC-6`** | 丢弃位严格复位防漏检 | `ShellContext = discard` 仅沿四壳的值臂（块尾与表达式臂）透传；进入条件、被测式、守卫、二元/一元/调用/构造/下标/`.as<T>()` 操作数时强制复位为 `value` | 未复位则嵌套值位漏报 `E0345`/`E0313`（由 `SH/` 与 `M2-1` 锁死） |
| **`FC-7`** | 转换链 `coerce` 仅挂叶子 | `collectShell` 严禁在 `IfExpr`/`MatchExpr`/`CatchExpr`/`BinaryExpr("??")` 壳节点自身写 `ToDyn`/`ToHeapDyn`/`NullLift`/`ResultLift` | 违者触发 `E32` 网格 `UAF`/`DOUBLE_DROP` 或 `E31` 断言 |
| **`FC-8`** | `MatchExpr` 穷尽与 `never` 分离 | `MatchExpr` 仅在 `matchExhaustive === true` 且全非守卫臂发散时定型为 `never`；`CatchExpr` 值类型恒为成功侧解包类型 | 违者误拒 `E0345` 或漏报 `E0336` |
| **`FC-9`** | 非引用一元 `*` 强制失败关闭（关 `D327`） | `UnaryExpr("*")` 移除 `literalOnly` 早退，任意非引用操作数（含 `*2`、`*1.5`、`*true`、`*null`）统一走 `derefOf` 报 `E0345` 并写哨兵 | 稳定报 **`E0345`**，零 `TyCoverageError` |
| **`FC-11`** | `CastExpr` 壳接收者覆盖（前半，关 `D348`） | `CastExpr` 显式经求解器以 `ShellContext = value` 收集任意接收者（含四壳），提交接收者与 `CastExpr` 自身 `e.ty`（后半 `NewExpr`/`ConstructExpr` 归 `C-3`） | 零 `TyCoverageError` |
| **`FC-12`** | 零模块级可变状态与探阶段零副作用 | `SolveSession` 栈上局部分配，全部写入经 `effect()` 受 `probing()` 屏蔽 | `E37 state_guard` 0 违规，`probeSelfCheck` 0 违例 |

### 3.2 按 AST 消费点系统清点（表达式全 29 种 + 语句 + 模式解构 + 下游分析）

1. **全部 29 种 `EXPR_KINDS` 消费点逐类核对**：
   - **标量与空字面量（`LiteralExpr`、`NullExpr`）**：`C-2` 全部由求解器管理；无约束有自然型走 Phase 2b（`i64`/`f64`）并执行 `LiteralCheck`（防超界漏检），无约束 `null` 报 `E0312`；`null` 进可空/弱柄/弱 `gc`/`arena` 走 `literalCompatCo`。
   - **一元与解引用（`UnaryExpr`、`OwnExpr`）**：
     - `-N`（`!operand.grouped`）共享 `?int` 并带 `negLit` 做任意精度 `E0313`；`-(128)` 拆为两节点；
     - `-x` / `~x` 走 `unaryOp(..., e)` 保留 `e.inst.opCall` 写入；
     - `!x` 强制条件位 `bool`（复位 `discard → value`）；
     - `*x` 强制走 `derefOf`（`FC-9`，关 `D327`），同时保留 `*own p` 报 `E0211` 与 `reportArenaMutSliceDirectRead`；
     - `OwnExpr` 透明透传 `ShellContext` 并将内层 `ty` 回写至 `OwnExpr`。
   - **二元运算（`BinaryExpr`：算术/位/移位/比较/逻辑/区间/`??`）**：
     - 逻辑 `&&`/`||` 强制两侧 `bool`（复位 `discard → value`）并保留 `&&` 右侧条件窄化 `bindCond`；
     - `??` 归入四壳 `collectShell`；
     - `..`/`..=` 两端点 `Join` + `Ord` 约束（浮点端点报 `E0515`）；
     - 算术/位/移位：用户 `@operator` 先行且透传 `{ node: e }` 写 `e.inst.opCall`（不写 `inst.binop`）；内建走 `Join`/`Shift` 并写 `inst.binop`；
     - 比较运算：走 `PeerEq` + `hasNaturalType` 整侧门控，保留 `checkArenaComparison`、`degradeMutSliceForCmp`（`P-38`）与浮点标量 `hasBuiltinIeeeCmp` 例外。
   - **容器字面量（`TupleExpr`、`ArrayLitExpr`）**：同形可空位剥 `?` 整体记 `NullLift`；定长数组 CTFE 长度比对；无期望/部分约束时逐分量/逐元素进入 `InferTuple`/`InferArray` + `Join`（`FC-3`/`FC-4`），`[]` 无约束报 `E0312`。
   - **控制流四壳（`IfExpr`、`MatchExpr`、`CatchExpr`、`BinaryExpr("??")`）**：全部走单一 `collectShell` 三态 `ShellContext`（`FC-6`/`FC-7`/`FC-8`）；`match` 被测值、条件、守卫强制复位 `value`；`CatchExpr.binderTy` 照旧写入。
   - **显式转换（`CastExpr`）**：强制以 `value` 收集 `e.target`（复位 `discard`），提交 `e.target.ty` 与 `CastExpr.ty`（含 `checked` 包装 `CastError`，`FC-11` 关 `D348`）。
   - **其余非 `C-2` 迁移表达式（`IdentExpr`/`SelfExpr`/`ResultExpr`/`OldExpr`/`IsTestExpr`/`DivergeExpr`/`CallExpr`/`IndexExpr`/`FieldExpr`/`OptChainExpr`/`PropagateExpr`/`AwaitExpr`/`ClosureExpr`/`ConstructExpr`/`NewExpr`/`SpinExpr`/`TypeQueryExpr`/`ErrorExpr`）**：作为求解器叶子边界时，内部子表达式一律复位 `discard → value`（`FC-6`）；调用/构造实例仍走现行 `sigOf`/`instantiateSig`/`noteCall`/`noteCtor`（仅将原 `FlexMask` 兜底替换为 `solver.ts` 探阶段 `InferTy`），且保持 `e.ty`/`e.ext`/`e.inst` 完整落盘（留 `C-3` 统一迁入单趟 `InstCall`/`InstCtor`）。
2. **语句（`Stmt`）消费点**：
   - `ValStmt`/`VarStmt` 初值：有标注传 `expected(ann)`，无标注传 `value`；
   - `AssignStmt` 右值：普通赋值传 `expected(lhsTy)`，复合赋值 `op=` 保留用户 `@operator` `{ node: s }` 写入与 `checkWritableIndexHost`；
   - `ReturnStmt` / `DivergeExpr("return")`：传 `expected(retTy ! retErr)`；
   - `ExprStmt` / 块尾丢弃位：传 `ShellContext = discard`（触发 `FC-6` 与 `W0305`）；
   - `WhileStmt` / `GuardStmt` 条件：强制传 `expected(bool)`；
   - `ForStmt` 迭代源：区间 `a..b` 透传绑定注解期望至端点、保留 `checkBuiltinSigBounds` 与 `ForStmt.{iterFn,itemTy,secondTy}` 落盘；非区间迭代源以 `value` 求解（`for x in []` 报 `E0312`、`for x in [1, 2]` 定型 `[2]i64`）。
3. **模式解构（`Pattern`）消费点**：
   - `MatchExpr` 被测值与 `IsTestExpr` 目标在进入臂/模式检查前先以 `value` 求解定型，再交给 `checkPattern`/`checkPatternShape`/`bindPattern`（保留 `PatternLiteral.ty` 写入、`E0319` 与 `E0337` 穷尽性）。
4. **下游分析与后端消费点（零契约破坏）**：
   - `verify/ty_coverage.ts`：覆盖率 100.0%，`D327`/`D348` 消除崩溃后无新增缺 `ty` 节点；
   - `verify/borrow_cfg/` & `verify/ownership_checker.ts`：只读 `e.ty`、`e.coerce`（`FC-7` 保证壳节点不挂转换链）、`CatchExpr.binderTy`、`ForStmt.itemTy`/`secondTy`；
   - `verify/effect_inferencer.ts`：只读 `e.inst.opCall`（本单显式保护）与 `e.inst.call`；
   - `backend/lower/` & `backend/js/gen.ts`：只读 `e.ty`、`e.coerce`、`e.inst.binop`、`PatternLiteral.ty`（不修改任何下游文件）。

---

## 4. 探针维度、语料锁与撤回变异计划

1. **控制流四壳正交核查（SOP §5 G2 ④，32 格 + `SH/` 88 格）**：
   - 全覆盖 **4 壳**（`if`/`match`/`catch`/`??`）× **4 位置**（有期望 / 无期望值位 / 顶层丢弃位 / 嵌套丢弃位）× **2 来源**（字面量 / 已定型值），由 `SH/` 88 格 + `E28` 3,601 格 + `E29` 960 格 + `E32` 3,143 格锁定。
2. **设计卡 14 探针 + 对抗探针全量回归**：
   - `rework/r01`～`r10`、`s01`～`s04`、`rework2/a3`、`rework2/a8`、`d348`、`d349`、`C-1` 留出探针 `H01`～`H20`（特别是 `H13`/`H20`）逐格核对。
3. **新增与迁移 `spec_corpus` 语料（先红后绿，一分支一文件）**：
   - 新增反例（`E0345/`）：`D327`（`*2` 报 `E0345`，零崩溃）；
   - 新增反例（`E0313/`）：`s03`（`(if c { (x, 1) } else { (2.5, 3) }).p1` 报 `E0313`）、`D349` 三分支各一文件（`f1`: `val r: i64? = if c { null } else { 1.5 }`、`f2`: `(if c { null } else { 1.5 }) ?? 2`、`f3`: `(match c { true -> { null } false -> { 1.5 } }) ?? 2`，均报 `E0313`）；
   - 新增正例（`E0345/` 或 `E0313/`，含 `test` 实跑断言）：`D348` 四壳（`if`/`match`/`catch`/`??`）直接作 `.as<T>()` 接收者；
   - 迁移既有语料（待核对线确认）：`E0345-N376`～`N379` 迁至 `E0313-N31`～`N34`（详见“请验收线确认项”第 1 条）。
4. **导出副本 6 刀撤回变异计划（设计卡 §5.4 `M2-1`～`M2-5` + `D349` 撤回刀）**：
   - `M2-1`：撤回 `collectShell` 中 `discard` 向嵌套值臂透传 → `SH/*/nest_disc/cross_fam` 4 格变红；
   - `M2-2`：撤回 Phase 2b 残余 `?int`/`?float` 自然型默认化 → `G-41` 正例与 `SH/*/noexp/lit` 变红；
   - `M2-3`：撤回 `FC-9`（恢复 `UnaryExpr("*")` 对 `literalOnly` 早退静默 `return`）→ `D327` 反例变红（`TyCoverageError`）；
   - `M2-4`：撤回 `FC-3`（`Fixed(Int) ⊔ Free(?float)` 改宽化 `f64` 或退回 `E0345`）→ `SH/*/noexp/mix_cont_bad_f` 与 `s03` 变红；
   - `M2-5`：撤回 `FC-11`（`CastExpr` 不再经求解器收集壳接收者并提交 `ty`）→ `D348` 正例变红（`TyCoverageError`）；
   - `M2-6`（`D349` 撤回刀）：撤回规则 N.1 中 `Free(?opt_float)` 遇可空整型 `i64?` 对浮点叶子报 `E0313` 的检查 → `D349` 三条单分支语料全部变红（零诊断误收）。

---

## 5. `impact-predict` 预测清单

> **说明**：基于 `HEAD = cb29a8e5` 全仓 `.jn`/`.jni` 实测检索。`expected_*` 仅列两棵树路径与内容均相同的可比文件；拟在 `C-2` 中从 `E0345/` 迁至 `E0313/` 的 4 条既有语料（`E0345-N376`～`N379`）因路径/内容变更会被 `impact_scan` 归入“只在一边有”而非可比集合，不列于下表（若核对线要求原地保留 `E0345-N376..N379` 仅改 `expect`，同样归“内容不同”跳过比较）。

- **`expected_new_reject`（2 文件）**：
  - `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/d349_null_float_into_nullable_int.jn`：基线零诊断（`jrt` `illtyped`）→ 按 `Q3=A`（`D349`）报 3 条 `E0313`；
  - `docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/unchk/u15_nullable_slot_float.jn`：`var o: i64? = null; o = 2.5`，与 `D349` 同根（`litRangeCheck` 原漏解包 `TypeNullable`，基线零诊断并在 `jrt` 触发 `illtyped`）→ 按 `Q3=A`（`D349`）稳定报 1 条 `E0313`。
- **`expected_new_accept`（1 文件）**：
  - `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn`：基线抛 `TyCoverageError`（`errors = 1`）→ 按 `FC-11`（`D348`）零诊断通过。
- **`expected_other_change`（5 文件）**：
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_paired_minors_acceptance_probes/q05_both_parse_err/case.jn`：基线抛 `TyCoverageError`（`1 +* 2`）→ 按 `FC-9`（`D327`）稳定报 `E0345`；
  - `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/s03_tuple_lit_float_join.jn`：基线报 `E0345` → 按 `Q1=A`（`S-3`）统一报 `E0313`；
  - `docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2a.jn`：基线报 `E0345`（`[(x, 1), (2.5, 2)][0].p0`）→ 按 `Q1=A` / `FC-3` 共用 `unifyJoin` 统一报 `E0313`；
  - `docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2b.jn`：基线报 `E0345`（`(if c { (x, 1) } else { (2.5, 2) }).p0`）→ 按 `Q1=A`（`S-3`）统一报 `E0313`；
  - `docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2c.jn`：基线报 `E0345`（`[(x, 1), (2.5, 2)][0].p0 > 1.0`）→ 按 `Q1=A` / `FC-3` 共用 `unifyJoin` 统一报 `E0313`。

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/unchk/u15_nullable_slot_float.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/d349_null_float_into_nullable_int.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_paired_minors_acceptance_probes/q05_both_parse_err/case.jn",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2a.jn",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2b.jn",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2c.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/s03_tuple_lit_float_join.jn"
  ]
}
```

---

## 待用户裁定项

无。

> 用户决策 `Q1=A`（`S-3` 与 `D347`）、`Q2=A`（`?opt_*` 模型与保 `s04` 2 条）、`Q3=A`（`D349` 报 `E0313` 与 `a3` 等级联对齐 `HEAD`）均已拍板定案；相对设计卡基线 `b0381a12` 的 7 次增量提交经逐项核对无规范空白或矛盾。

## 请验收线确认项

1. **既有语料 `E0345-N376`～`E0345-N379` 迁移至 `E0313-N31`～`N34` 及 `S-3` 白名单涵盖数组字面量孪生（`H11/s2a..s2c`）**：
   - **依据**：`core/01 §1.1 #4`（浮点字面量出现在整型上下文报 `E0313`）、用户决策 `Q1=A`（`Fixed(i64) ⊔ ?float` 统一报 `E0313`，不再按 `FlexMask` 兜底报 `E0345`）、权威设计卡 `v3` §3.1.3 表 1（"壳臂与容器元素内部合流 `unifyJoin(a, b)`" 共用同一 `FC-3` 规则），以及 `HEAD` 上标量 `[x, 2.5]` 与 `E0313-N24` 已报 `E0313`。
   - **现状实测**：扫描全仓发现 4 条在 `G-41` 时期为 `FlexMask` 编写的既有语料 `compiler/tests/spec_corpus/E0345/E0345-N376.jn`～`N379.jn`（`N376`/`N377` 为 `[(x, 1), (2.5, 2)]` 正反序、`N378`/`N379` 为 `(if c { (x, 1) } else { (2.5, 2) }).p0` 正反序，均写 `// expect: E0345`）以及只读留出探针 `docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/{s2a,s2b,s2c}.jn`。按 `Q1=A` 与 `FC-3` 落地后，上述 7 个文件均统一改报 `E0313`。
   - **请确认口径**：同意在 `C-2` 实施时将 `E0345-N376`～`N379` 迁至 `compiler/tests/spec_corpus/E0313/E0313-N31.jn`～`N34.jn`（`expect: E0313`），并将 `H11_tuple_i64_to_f64/{s2a,s2b,s2c}.jn` 列入 `impact-predict` 与 `solver_diff` `S-3` 白名单（若核对线判断数组字面量孪生 `N376`/`N377` 需由用户二次确认，请按 SOP §4.2 转 `NEED_HUMAN`）。
2. **`C-2` 过渡期 `callArgTys` / `instantiateSig`（步骤 `3b`） / `inferCtorFieldArg` 退役 `FlexMask` 的衔接口径**：
   - **依据**：交接单 §1 第 3 条要求 `C-2` 将 `FlexMask`/`FlexType`/`fixedFlex`/`joinFlexFallbackTy`/`unifyFlexForParam`/`resolveExprTypeFlex` 彻底清零（`git grep` 0 命中），同时 §2 第 1 条规定 `D41` 四张归并表与单趟 `InstCall`/`InstCtor` 留给 `C-3`。
   - **请确认口径**：在 `C-2` 中将上述 4 处原消费 `FlexType` 的调用/构造实参兜底路径改用 `solver.ts` 只读探阶段 `SolveSession` + `InferTy` + `unifyJoin` 实现，零 `FlexMask` 残留、零新增平行状态表、零 `TEMP(Txx)`，待 `C-3` 整体切入单趟 `InstCall`/`InstCtor`。
3. **`C-1` 验收报告留给 `C-2` 的两项收口事项同步落地**：
   - **依据**：[`B-20261205-slice-c-solver/plan.md`](../../orchestrator/batches/B-20261205-slice-c-solver/plan.md) 附 3 `C-1` 验收告知第 6、7 条。
   - **请确认口径**：`C-2` 在 `solver.ts` `commitSession` 合并 `slot.coerce` 与 `pendingCoerces` 为每节点单一写入；并在全量 `solver_diff.ts` 对拍中确认 `H13`/`H20`（`?opt_int` 遇 `InferNullable`）与基线一致。

---

## 6. 实施记录与提交态实测验证（G2 先红后绿 → G4 提交态全绿）

### 6.1 提交记录

| 提交 | 内容 | 修复性质 |
| :--- | :--- | :--- |
| `c0b7f72f` | 第 0 步触点扫描、设计卡摘要与 `impact-predict` | 规划文档 |
| `31a822b4` | 切片 C-2 实施主体：字面量/容器/二元/移位/比较/区间与控制流四壳统一迁入 `solver.ts`、`collectShell` 三态 `ShellContext` 收口、彻底退役 `FlexMask`（132 → 0）、`FC-9` 关 `D327`、`FC-11` 关 `D348`、`literals.ts` `unwrapLitTarget` + 规则 N.1 关 `D349`、`Q1=A` `S-3` 报 `E0313`、`commitSession` 单节点多路 `coerce` 合并单次写入、语料迁移与新增、批次 fuzz 种子 `464971002` 与 `docs/ledger/compiler.md` 状态轨迹更新 | 根本解决（主迁移） + 过渡衔接（`callArgTys`/`instantiateSig` 3b/`inferCtorFieldArg`/变体 `ConstructExpr` 经 `solver.ts` 只读探阶段 `SolveSession`+`InferTy` 衔接，零 `FlexMask`/零新旁注表，随 `C-3` 单趟实例化自然退场） |
| `9faf207f` | 算术/位运算禁止隐式提升字面量至 `TypeNullable`/`TypeResult`（修复 `impact_scan` 检出的 `e9_lit_plus_nullable.jn`）并补齐与 `D349` 同根的 `u15_nullable_slot_float.jn` 至 `impact-predict` | 根本解决 |

### 6.2 G2 先红后绿记录（编码前基线 `a39e0691` 实测）

1. **语料锁 10 条（先红 0/10 → 实施后全绿 10/10）**：
   - 迁移 4 条（删除 `E0345-N376`～`N379`，迁至 `E0313-N31`～`N34`，`spec` 改引 `R02 §1.1 第 4 条与 S-3（Q1=A）`，`expect: E0313`）：基线均报 `E0345`（红）→ 提交态全报 `E0313`（绿）；
   - 新增单分支反例 5 条：`E0313-N35.jn`（`s03`，基线报 `E0345` 红 → 提交态 `E0313` 绿）、`E0313-N36.jn`（`D349` f1 `if`→`i64?`，基线 `-` 红 → `E0313` 绿）、`E0313-N37.jn`（`D349` f2 `if ?? 2`，基线 `-` 红 → `E0313` 绿）、`E0313-N38.jn`（`D349` f3 `match ?? 2`，基线 `-` 红 → `E0313` 绿）、`E0345-N431.jn`（`D327` `1 +* 2`，基线抛 `TyCoverageError` 红 → `E0345` 绿）；
   - 新增正例 1 条：`E0345-P117.jn`（`D348` 四壳 `if`/`match`/`catch`/`??` 直接作 `.as<T>()` 接收者，含 `test` 实跑断言；基线抛 `TyCoverageError` 红 → 提交态零诊断且 `jrt` 跑通绿）。
2. **`E47` 单测新增 #40（确认项 3）**：在 `compiler/tests/sema/solver_tests.ts` 新增“同一叶子同时有 `ToDyn`（`pendingCoerces`）与 `InferNullable`/`NullLift`（`slot`）→ 断言 `Object.defineProperty` 写入计数 = 1、无覆写、`FC-2` 不误报”：修复前实测写入次数 `2 !== 1`（红）→ 修复后 `1 === 1`（绿，40/40 通过）。

### 6.3 G4 提交态实测结果（基于代码提交 `9faf207f`）

| 门禁 / 验证项 | 实测命令 | 提交态实测结果 |
| :--- | :--- | :--- |
| **`FlexMask` 清零核查** | `git grep -nE 'FlexMask\|FlexType\|fixedFlex\|joinFlexFallbackTy\|unifyFlexForParam\|resolveExprTypeFlex' compiler/src/` | **0 处命中**（从 132 清零） |
| **TypeScript 类型检查** | `cd compiler && npm run typecheck` | **0 错误** |
| **主控统一自检** | `node tools/orchestrator.ts verify` | **✅ 通过（提交 `9faf207f`，耗时 604.0s，已由主控入账）** |
| **全量回归（47 项）** | `cd compiler && node tools/regress.ts`（经 `verify`） | **47 / 47 全部通过**（含 `E16` 3,099/3,099、`E27`、`E28` 3,601/3,601 含 `SH/` 88/88、`E29`、`E32`、`E36` `ty_audit --gate` 7,711 单元 / 772,144 次求值 / 写入冲突 **0** / 覆盖率 **100.0%**、`E37` `state_guard` 0 违规、`E38`、`E47` 40/40） |
| **回归目录一致性** | `cd compiler && node tools/regress.ts --catalog`（经 `verify`） | **一致**（314 / 314 ID，零改动 `docs/design/specs/`） |
| **全仓影响扫描** | `impact_scan`（经 `verify`） | **预测外变化 0 处**（精确命中 `impact-predict` 8 文件：`expected_new_reject` 2 + `expected_new_accept` 1 + `expected_other_change` 5） |
| **离线双树全量逐节点对拍** | `cd compiler && node tools/solver_diff.ts --base 54ba2fed` | **10,967 单元、306,486 Core 节点，白名单命中 0，预测外差异 0**（`spec_corpus` 3,111 / `k0` 79 / `library` 23 / `benchmarks` 50 / `matrix` 4,561 / `grid` 3,143 全部 0 差异；含 `E0312-P11`、`E0339-N191` 0 差异） |
| **确认项 2/3 定向逐节点对拍（`H06`、`H13`/`H20`）** | `54ba2fed` vs `9faf207f` 逐节点比对脚本（`coreOf` + 全量 `ty`/`coerce`/`inst` + 诊断） | **`G-41 H06 gen_l`（7/7 节点、0/0 诊断）、`gen_r`（7/7 节点、0/0 诊断）100% 零差异**；**`H13`/`H20` 场景（`match`/`if` 含 `?opt_int` 臂与 `o: i64?`、`[if c { null } else { 1 }, o]` 两序，30/30 节点、6/6 诊断）100% 零差异**；`C-1` 探针脚本 `solver_probes.ts` 20/20 符合（含 `H13`/`H20`） |
| **设计卡与 G-41 62 探针** | 逐文件 `jenny check` | `r01`～`r03` OK、`r04`～`r06` `E0312 ×2`、`r07`～`r08` `E0345 ×1`、`r09`～`r10` OK、`s01` `E0345 ×1`、`s02` `E0345 ×2`、`s03` `E0313 ×1`、`s04` `E0345 ×2`、`a3` `E0345 ×1`、`a8` OK、`d348` OK、`d349` `E0313 ×3`、`q05` `E0345,E0105`、`H11 s2a/s2b/s2c` `E0313 ×1`、`H06 gen_l/gen_r` OK |
| **本批次新种子 Fuzz** | `cd compiler && node tools/fuzz.ts --n 3000 --seed 464971002 --show 0` | 变异体 2,044（跳过 956），接受 301（干净 222，未验证 79），拒绝 1,743，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，R5b = 0，参考执行 240,771 步（已登记至本批次 `fuzz_seeds.json`） |

### 6.4 失败关闭防线回填（`9faf207f` 精确 `文件:行号`）

| 编号 | 防线名称 | 提交态 `文件:行号` |
| :-: | :--- | :--- |
| **`FC-1`** | 零 `InferVar` 泄露入 Core AST | [`solver.ts:1921`](../../../compiler/src/verify/decl_check/solver.ts#L1921)（`assertNoInferVar`）、[`solver.ts:1986,2027,2038-2041,2064,2079`](../../../compiler/src/verify/decl_check/solver.ts#L2027-L2079) |
| **`FC-2`** | 单节点单次提交冲突检测与 `coerce` 合并单写 | [`solver.ts:1991`](../../../compiler/src/verify/decl_check/solver.ts#L1991)（`combineCoerces`）、[`solver.ts:2012-2078`](../../../compiler/src/verify/decl_check/solver.ts#L2012-L2078)（`commitSession`）；`E47` #40 锁死 |
| **`FC-3`** | `Fixed(Int) ⊔ Free(?float)` 禁宽化 `f64` 稳定报 `E0313` | [`solver.ts:640-645`](../../../compiler/src/verify/decl_check/solver.ts#L640-L645)（`bindNumericVarToFixed`）、[`solver.ts:896-906`](../../../compiler/src/verify/decl_check/solver.ts#L896-L906)（`bindNumericClassToFixed`） |
| **`FC-4`** | 无自然型字面量必报 `E0312` 且零叠报 | [`solver.ts:480-492`](../../../compiler/src/verify/decl_check/solver.ts#L480-L492)（`hasNaturalType`）、[`solver.ts:1824-1870`](../../../compiler/src/verify/decl_check/solver.ts#L1824-L1870)（Phase 2b/2c） |
| **`FC-6`** | 丢弃位严格复位防漏检 | [`check.ts:1910-2020`](../../../compiler/src/verify/decl_check/check.ts#L1910-L2020)（`collectShell` 三态 `ShellContext`，条件/被测式/守卫/`catch`/`??` 左侧复位 `false`）、[`check.ts:1858-1872`](../../../compiler/src/verify/decl_check/check.ts#L1858-L1872)（`CastExpr` 复位 `false`） |
| **`FC-7`** | 转换链 `coerce` 仅挂叶子，不挂壳节点 | [`check.ts:1910-2020`](../../../compiler/src/verify/decl_check/check.ts#L1910-L2020)（`collectShell`）、[`check.ts:2087`](../../../compiler/src/verify/decl_check/check.ts#L2087)（`checkNode` 下推至臂叶子） |
| **`FC-8`** | `MatchExpr` 穷尽与 `never` 分离；`CatchExpr` 取成功解包型 | [`patterns.ts:539`](../../../compiler/src/verify/decl_check/patterns.ts#L539)（`checkExhaustive`）、[`synth.ts:393-396,896-915`](../../../compiler/src/verify/decl_check/synth.ts#L393-L396)、[`check.ts:1928,1948-1958`](../../../compiler/src/verify/decl_check/check.ts#L1928-L1958) |
| **`FC-9`** | 非引用一元 `*` 强制失败关闭（关 `D327`） | [`check.ts:1044-1068`](../../../compiler/src/verify/decl_check/check.ts#L1044-L1068)（移除 `literalOnly` 静默早退，统一经 [`compat.ts:565`](../../../compiler/src/verify/decl_check/compat.ts#L565) `derefOf` 报 `E0345`） |
| **`FC-11`** | `CastExpr` 壳接收者覆盖（前半，关 `D348`） | [`check.ts:1858-1872`](../../../compiler/src/verify/decl_check/check.ts#L1858-L1872)、[`synth.ts:562-567`](../../../compiler/src/verify/decl_check/synth.ts#L562-L567)、[`solver.ts:2299-2304`](../../../compiler/src/verify/decl_check/solver.ts#L2299-L2304) |
| **`FC-12`** | 零模块级可变状态与探阶段零副作用 | [`solver.ts:253`](../../../compiler/src/verify/decl_check/solver.ts#L253)（`createSolveSession` 栈上分配）、[`solver.ts:2154-2162`](../../../compiler/src/verify/decl_check/solver.ts#L2154-L2162)（`withProbe`）、`E37 state_guard` 0 违规 |
| **`D349`（`Q3=A`）** | 可空整型去向中浮点字面量报 `E0313` | [`literals.ts:76-85,103-105`](../../../compiler/src/verify/decl_check/literals.ts#L76-L85)（`unwrapLitTarget` 解包 `TypeResult`/`TypeNullable`）+ [`solver.ts:640-645,741-752`](../../../compiler/src/verify/decl_check/solver.ts#L741-L752)（规则 N.1） |

### 6.5 导出副本撤回变异实测（7 刀，全部在 `git archive 9faf207f` 临时副本执行并清理）

| 变异编号 | 撤回内容 | 实测变红结果 |
| :-: | :--- | :--- |
| **`M2-1`** | 撤回 `collectShell` 中 `discarded` 透传（置 `discarded = false` / `blockLits(..., false)`） | **`SH/` `E28` exit=1 变红**：`SH/if/top_disc/cross_fam`、`SH/if/nest_disc/cross_fam`、`SH/match/top_disc/cross_fam`、`SH/match/nest_disc/cross_fam`、`SH/catch/top_disc/cross_fam`、`SH/catch/nest_disc/cross_fam` 6 格（仅撤回块透传时 3 个 `nest_disc/cross_fam` 格）均误报 `E0345` |
| **`M2-2`** | 撤回 Phase 2b `defaultNaturalVarsIn` 自然型默认化（首行 `return false`） | **`E0312-P11.jn` 变红**（原 OK → 报 10 条 `E0313`），**`SH/` exit=1 变红** |
| **`M2-3`** | 撤回 `FC-9`（恢复 `UnaryExpr("*")` `literalOnly` 早退不调 `derefOf`） | **`E0345-N431.jn`（`D327`）变红**：退出码 1，零诊断且抛 **`TyCoverageError`** |
| **`M2-4a`** | 撤回 `FC-3` 变体 ①：`bindNumericClassToFixed` 中 `Fixed(Int) ⊔ Free(?float)` 宽化返回 `f64` | **迁移语料 `E0313-N31.jn`、`E0313-N32.jn`（数组孪生）、`E0313-N33.jn` 与 `E0313-N35.jn`（`s03`）全部变红**（期望 `E0313`，实得 `E0345`；`spec_corpus` 判定全部失败） |
| **`M2-4b`** | 撤回 `FC-3` 变体 ②：`bindNumericVarToFixed` 中 `Fixed(Int) ⊔ Free(?float)` 退回发射 `E0345` | **`E0313-N31.jn`、`E0313-N33.jn` 与 `E0313-N35.jn`（`s03`）全部变红**（期望 `E0313`，实得 `E0345`） |
| **`M2-5`** | 撤回 `FC-11`（移除 `CastExpr` 显式分支与 `synthRaw` `CastExpr` `resolveExprType` 兜底） | **`E0345-P117.jn`（`D348`）变红**：退出码 1，零诊断且抛 **`TyCoverageError`** |
| **`M2-6`** | `D349` 撤回刀：撤回 `literals.ts` `unwrapLitTarget` 对 `TypeNullable` 的解包 | **`E0313-N36.jn`（f1 `if`→`i64?`）、`E0313-N37.jn`（f2 `if ?? 2`）、`E0313-N38.jn`（f3 `match ?? 2`）三条单分支语料全部同时变红**（均退化为退出码 0、零诊断误收） |

### 6.6 `patch_census.py` 提交态对比（`9faf207f` vs `54ba2fed`）

- **全仓合计**：`S=78 (+0) / F=29 (+1) / T=9 (+0) / R=262 (-2) / W=127 (-1) / K=47 (+0) / G=12 (+0)`
- **`decl_check/` 关键变化**：
  - `check.ts`: `R=36 (-1)`；`synth.ts`: `S=3 (-1) / R=9 (-1) / W=3 (-1)`；
  - `solver.ts`: `S=1 (+1) / F=1 (+1)`（来自四壳收口对 `sh.form === "coalesce"` 的结构分派，同时 `synth.ts` 同步 `S -1`）；
  - `decl_check/` 合计 `T=4 (+0)`（`context.ts` 既有 `D41` 四表留给 `C-3`）、`K=0 (+0)`，完全满足确认项 2 条件 ①。

### 6.7 没做 / 交接给后续切片

1. `D41` 四张归并表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）及 `callArgTys`/`instantiateSig` 步骤 `3b`/`inferCtorFieldArg`/变体 `ConstructExpr` 的只读探阶段衔接保留至 **`C-3`** 整体切入单趟 `InstCall`/`InstCtor` 并同步清零 `T=4 → 0`；
2. `D41`/`D308`/`D282`/`D331`/`D347`/`D139` 留待 **`C-3`/`C-4`** 关闭，本单未触碰。

---

## 7. 返工记录与提交态实测验证（针对首轮独立验收 `83e0d9e0`）

> 对应验收报告 [`2026-12-06_slice_c_2_literals_shells_acceptance.md`](../../tests/2026-12-06_slice_c_2_literals_shells_acceptance.md) §7 的 4 条返工项，均在 `solver.ts` 根因处根本修复，零语法形状特判。

### 7.1 返工提交与修复性质

| 提交 | 内容 | 修复性质 |
| :--- | :--- | :--- |
| `39f7ee6b` | `solver.ts` 新增 `pendingShiftsForRoot`（`:480-488`），使 `hasNaturalType`（`:490-516`）与 `defaultNaturalVarsIn`（`:1650-1695`）统一看穿挂起 `Shift` 约束的左操作数自然型（支持嵌套移位并排斥 `?float` / `?opt_int`）；`runPhase2a` `Shift`（`:1791-1799`）支持由 `Shift.res` 反向传播具体整型至 `lhs`；`cloneInferInto`（`:2664-2677`）在克隆 `general` 变量时同步克隆挂起 `Shift` 约束，从而一次性修通 `solveInferExpr`、`solveArrayLitInfer`、`solveShellValueJoin`、`solveParamFallbackInfer` 与 `solveSession`；`solver_tests.ts` 补单测 #41；`spec_corpus/E0345/` 新增 `E0345-P118`～`P121`（4 条带 `test` 实跑断言的单分支正例）与 `E0345-N432`（`9faf207f` 算术不提升可空守卫反例锁） | 根本解决（条目 1）；测试锁（条目 2、3） |
| `45ae3d1c` | 为 `E0345-P121.jn` 泛型辅助函数 `id<T>` 补齐 `// exec: driver` 标注（同 `E0312-P11.jn` 惯例，`test` 仍实跑） | 语料标注修正 |

### 7.2 返工 G2 先红后绿（在修改 `solver.ts` 前的 `a277d7b3` 实测）

- `E0345-P118.jn`（`.as<T>()` 接收者：`(1 << 3).as<i64>()`、链式 `.as<f64>().as<i64>()`、`(-(1 << 2)).as<i64>()`）：基线抛 **`TyCoverageError`**（3 个 `CastExpr` 缺 `ty`）→ 修复后零诊断、`test` 实跑通过；
- `E0345-P119.jn`（元组分量：`(1 << 3, 2).p0`、`(x << 1, 1 << 1).p1`）：基线误报 **`E0348 ×2`** → 修复后零诊断、`test` 实跑通过；
- `E0345-P120.jn`（双移位数组字面量：`[1 << 1, 2 << 1][0/1]`、`[(1 << 1, 2)][0].p0`）：基线误报 **`E0348 ×3`** → 修复后零诊断、`test` 实跑通过；
- `E0345-P121.jn`（泛型实参元组：`id((1 << 3, 2)).p0`）：基线误报 **`E0348 + E0345`** → 修复后零诊断、`test` 实跑通过；
- `E0345-N432.jn`（`val c: i64? = 1 + a`，`a: i64?`）：基线报 `E0345 ×1`，撤回守卫变异 `M2-R2` 精准转红（`E0339`）。

### 7.3 返工提交态实测（基于代码提交 `45ae3d1c`，merge-base `2fac4229`）

| 验证项 | 实测命令 | 提交态实测结果 |
| :--- | :--- | :--- |
| **主控统一自检** | `node tools/orchestrator.ts verify` | **✅ 通过（提交 `45ae3d1c`，耗时 360.2s，已由主控入账）** |
| **全量回归（47 项）** | `cd compiler && node tools/regress.ts`（经 `verify`） | **47 / 47 全部通过**（`E16` 3,126 条、run **3,104 / 3,104** 通过；`E36` 7,716 单元 / 772,379 次求值 / 写入冲突 **0**；`E47` **41 / 41** 通过） |
| **回归目录一致性** | `cd compiler && node tools/regress.ts --catalog`（经 `verify`） | **一致** |
| **全仓影响扫描** | `impact_scan`（经 `verify`） | **预测外变化 0 处** |
| **`patch_census` 实测** | `verify` 第 8 项（`45ae3d1c` vs `2fac4229`） | **`S=78 F=29(+1) T=9 R=262(-2) W=127(-1) K=47 G=12`**（与首轮持平，零补丁增长） |
| **离线双树全量逐节点对拍** | `cd compiler && node tools/solver_diff.ts --base 2fac4229` | **10,967 单元、306,486 Core 节点，白名单命中 0，预测外差异 0**（6 集全 0，耗时 133.0s） |
| **验收留出探针全集** | `bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/run.sh "$(pwd)"` | **退出码 0，79 / 79 全部 OK**（`H34`、`M07`、`M10`、`R01`～`R09` 全绿，`R09` 恢复精确报 `E0345`） |

### 7.4 返工撤回变异实测（`git archive 45ae3d1c` 临时导出副本，测完已清理）

| 变异编号 | 撤回内容 | 实测变红结果 |
| :-: | :--- | :--- |
| **`M2-R1`** | 撤回条目 1：`solver.ts` `pendingShiftsForRoot` 首行 `return []` | **`E0345-P118` 抛 `TyCoverageError`、`E0345-P119` 报 `E0348 ×2`、`E0345-P120` 报 `E0348 ×3`、`E0345-P121` 报 `E0348+E0345`、`E47`（`solver_tests.ts`）exit=1 —— 全部精准变红** |
| **`M2-R2`** | 撤回 `9faf207f` 算术不提升可空守卫（`solveBinaryOperandsInfer` 去掉 `resExp.kind !== "TypeNullable" && resExp.kind !== "TypeResult"`） | **`E0345-N432.jn` 从 `E0345` 退化为 `E0339`，`spec_corpus --only E0345-N432` exit=1 精准变红** |

---

## 8. 二轮返工记录与提交态实测验证（决策 Q1=A / 铁律 5 结构修法）

> 对应复核报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework.md`](../../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework.md) §8 与已拍板决策单 [`T-20261205-slice-c-2-literals-shells_Q1.md`](../../orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q1.md)（用户选择 `A`：按建议处理后续跑）。

### 8.1 铁律 5 结构方案、真值表与报码依据（`E0339` vs `E0345` / `E0313`）

1. **同根剖析**：首轮回归（`R01`–`R09` 推不出自然型）与二轮健全性缺陷（`S01`–`S10`/`S12`–`S14` 整数字面量移位进浮点去向零诊断放行）来自同一结构缺陷：`collectExprInfer` 给 `<<`/`>>` 分配了独立脱钩的 `general` 结果变量 `resVar`，且 `runPhase2a` `Shift` 丢弃了浮点 `optWant`（`f64`/`f32`）。
2. **结构修法（退掉首轮补强，净删 47 行）**：
   - 彻底删除 `pendingShiftsForRoot`、`hasNaturalType`/`defaultNaturalVarsIn` 看穿分支以及 `cloneInferInto` 克隆 `Shift` 的补强；
   - `collectExprInfer` 对 `<<`/`>>` 直接复用并返回左操作数的 `InferTy`（直接表达 `R02 §1.1`“移位结果类型 = 左操作数类型”）；
   - `runPhase2a` `Shift` 将数值标量期望（含 `INT_RANGES` 与 `FLOATS`）统一下推至 `lhs` 并同步结算浮点 `res`；
   - `solveBinaryOperandsInfer` 移位分支在左操作数已定整型、右操作数为浮点字面量（如 `1 << 2.5`）时保持 `rt1 = null`，由 `check.ts` 将整型期望下推至 `litRangeCheck` 报 `E0313`。
3. **浮点移位报 `E0339` 与浮点移位量报 `E0313` 的规范依据**：
   - **权威设计卡（用户已拍板 `v3`）§3.1.4（第 358 行）** 明文写明 `core/01 §1.1 #2` 移位运算规则为“**数值期望下推 `lhs`**；`lhs` 整数类型下推 `rhs`；常量移位量静态查 $0 \le b < \text{bitwidth}(T)$（`E0313`）”；
   - **`R03 §1.2` 第 1 条第三类（算术/位/移位算符）**：`<<`/`>>` 与 `&`/`|`/`^` 同属整型专用第三类算符（`f32`/`f64` 无内建实现），`val a: f64 = 1 & 2` 与 `val a: f64 = 1 << 1` 在数值期望 `f64` 下推至 `lhs` 后均报 **`E0339`**（`类型 f64 不支持内建二元运算符 <<`），与基线 `23dbe008`（`S01`–`S08`/`S12`–`S14` 全报 `E0339`）及交接单 §1.2“非白名单程序零漂移”口径 100% 一致；
   - **`[1 << 1, 2.5]`（`S09`）与 `if x > 0 { 1 << 1 } else { 2.5 }`（`S10`）**：`1 << 1` 复用 `?int(1)` 后与 `?float(2.5)` 合流为 `f64` 并下推至 `1 << 1`，同样由 `R03 §1.2` 第三类稳定报 **`E0339`**（`f64` 不支持 `<<`）；`val a: f64? = 1 << 1` 因 `f64?` 非标量数值期望，`1 << 1` 兜底 `i64` 后由 `leafCompat` 报 **`E0345`**（与 `val a: f64? = 1 & 2` 同构）；
   - **`1 << 2.5`（`S15`）**：按 `R02 §1.1` 第 4 条（浮点字面量进入整型上下文）稳定报 **`E0313`**，恢复与基线一致（具名浮点变量 `x << c` 仍由 `E0345-N222` 报 `E0345`）。
4. **移位全组合真值表**：

| 场景 | 代表写法 | 结果 | 依据 |
| :--- | :--- | :--- | :--- |
| 整型期望（`u8`/`u64`/`i64`） | `val x: u8 = 1 << 3`、`[1 << 2, u][0]`（`S11`） | 接受（`u8`，实跑 `8`/`4`） | `R02 §1.1` 第 2 条 |
| 无期望只读位（`.as`/元组/数组/泛型） | `(1 << 3).as<i64>()`、`(1 << 3, 2).p0`、`[1 << 1, 2 << 1][0]`、`id((1 << 3, 2)).p0`（`R01`–`R08`） | 接受（`i64`，实跑通过） | `R02 §1.1` 自然型兜底 |
| 无期望后赋窄整型 | `val u: u8 = (1 << 2, 3).p0`（`R09`） | 拒绝 `E0345` | `R02 §1.4` 禁隐式窄化 |
| 浮点期望（`f64`/`f32`/算术/形参/元组/数组/跨包/配对） | `S01`–`S08`、`S12`–`S14`、`E0339-N206`～`N212` | 拒绝 **`E0339`** | 设计卡 §3.1.4 + `R03 §1.2` 第三类 |
| 无期望与 `2.5` 数组/壳合流 | `[1 << 1, 2.5]`、`if c { 1 << 1 } else { 2.5 }`（`S09`/`S10`、`E0339-N213`/`N214`） | 拒绝 **`E0339`** | 结果=左操作数 + `R03 §1.2` 第三类 |
| 可空浮点期望 | `val a: f64? = 1 << 1` | 拒绝 `E0345` | `R02 §1.4`（同 `1 & 2`） |
| 浮点字面量移位量 | `1 << 2.5`、`(1 << 2.5, 1).p1`（`S15`、`E0313-N39`） | 拒绝 **`E0313`** | `R02 §1.1` 第 4 条 |
| 具名浮点变量移位量 | `x << c`（`c: f64`，`E0345-N222`） | 拒绝 `E0345` | `R02 §1.1` 移位右操作数须为整型 |

### 8.2 提交与修复性质

| 提交 | 内容 | 修复性质 |
| :--- | :--- | :--- |
| `965441b3` | `solver.ts` 退掉 `pendingShiftsForRoot` 与克隆补强（净删 47 行）、`collectExprInfer` 移位直接复用左操作数 `InferTy`、`runPhase2a` `Shift` 下推浮点/整型数值期望至 `lhs` 并同步结算浮点 `res`、`solveBinaryOperandsInfer` 浮点移位量保持 `rt1 = null` 交由 `litRangeCheck` 报 `E0313`；更新 `E47` 单测 #41；新增 10 条单分支反例语料（`E0339-N206`～`N214`、`E0313-N39`） | **根本解决**（条目 1、3）+ **测试锁**（条目 2） |

### 8.3 二轮返工 G2 先红后绿（修改 `solver.ts` 前在 `6e1f01c7` 实测）

- `E0339-N206`～`N214`（9 条覆盖 `val f64`、`return f64`、`val f32`、浮点算术混用、浮点形参实参、元组浮点分量、浮点数组元素、与 `2.5` 数组合流、与 `2.5` 壳合流）：修复前全部 `-`（**0/9 通过，红**）→ 修复后全部精确报 `E0339`（**9/9 通过，绿**）；
- `E0313-N39`（`return 1 << 2.5`）：修复前报 `E0345`（**红**）→ 修复后精确报 `E0313`（**绿**）。

### 8.4 二轮返工提交态实测（基于代码提交 `965441b3`，merge-base `23dbe008`）

| 验证项 | 实测命令 | 提交态实测结果 |
| :--- | :--- | :--- |
| **主控统一自检** | `node tools/orchestrator.ts verify` | **✅ 通过（提交 `965441b3`，耗时 376.4s，已由主控入账）** |
| **全量回归（47 项）** | `cd compiler && node tools/regress.ts`（经 `verify`） | **47 / 47 全部通过**（`E16` 3,136 条、run **3,114 / 3,114** 通过；`E47` **41 / 41** 通过） |
| **回归目录一致性** | `cd compiler && node tools/regress.ts --catalog`（经 `verify`） | **一致** |
| **全仓影响扫描** | `impact_scan`（经 `verify`） | **预测外变化 0 处** |
| **`patch_census` 实测** | `verify` 第 8 项（`965441b3` vs `23dbe008`） | **`S=78 F=29(+1) T=9 R=262(-2) W=127(-1) K=47 G=12`**（与首轮持平，零补丁增长） |
| **离线双树全量逐节点对拍** | `cd compiler && node tools/solver_diff.ts --base 23dbe008` | **10,968 单元、306,486 Core 节点，白名单命中 0，预测外差异 0**（6 集全 0，耗时 134.5s） |
| **验收留出探针全集** | `bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/run.sh "$(pwd)"` | **退出码 0，94 / 94 全部 OK**（`rework/S01`～`S10`/`S12`～`S14` 均 `E0339`、`S11` 实跑通过、`S15` `E0313`；首轮 `R01`～`R09`/`H34`/`M07`/`M10` 79 项全绿） |

### 8.5 二轮返工撤回变异实测（`git archive 965441b3` 临时导出副本，测完已清理）

| 变异编号 | 撤回内容 | 实测变红结果 |
| :-: | :--- | :--- |
| **`M2-R3a`** | 撤回 `runPhase2a` `Shift` 的浮点期望下推（`sn in INT_RANGES \|\| FLOATS.has(sn)` 改回 `sn in INT_RANGES`） | **`E0339-N206`～`N214` 全部 9/9 变红**（均退化为 `-` 零诊断放行，run `0/9` 通过），**`E47` 单测 #41 exit=1 变红** |
| **`M2-R3b`** | 撤回 `collectExprInfer` 移位直接复用左操作数 `InferTy`（改回独立 `freshGeneralVar`） | **`E0345-P118`（`TyCoverageError`）、`P119`（`E0348 ×2`）、`P120`（`E0348 ×3`）、`P121`（`E0348,E0345`）全部 4/4 变红** |
| **`M2-R3c`** | 撤回 `solveBinaryOperandsInfer` 浮点移位量 `rt1 = null` 保护 | **`E0313-N39` 变红**（从 `E0313` 退化为 `E0345`，`spec_corpus` exit=1） |

---

## 需留意事项（告知）

1. **`E0345-N376`～`N379` 历史口径说明（确认项 1）**：这 4 条用例在 `G-41` 时期写成 `expect: E0345` 是旧 `FlexMask` 实现的兜底产物，并非用户裁定的结果；按现行规范 `R02 §1.1 第 4 条`与用户决策 `Q1=A`（`S-3`），本单已将其迁至 `E0313-N31`～`N34`（删除旧文件），并将 `H11_tuple_i64_to_f64/{s2a,s2b,s2c}.jn` 纳入 `impact-predict`（`solver_diff` 6 集内白名单外差异已清零至 0）。
2. **`impact_scan` 检出同根 `D349` 探针 `unchk/u15_nullable_slot_float.jn`**：`docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/unchk/u15_nullable_slot_float.jn`（`var o: i64? = null; o = 2.5`）与 `D349` 属同一根因（`literals.ts` `litRangeCheck` 原漏解包 `TypeNullable`，导致基线零诊断放行、`jrt` 触发 `illtyped`）；本单统一用 `unwrapLitTarget` 修复后，该文件稳定报 `E0313@3:7`，已补入 `impact-predict` `expected_new_reject` 并经 `orchestrator.ts verify` 全绿通过。
3. **`M2-4a` 与 `SH/if/noexp/mix_cont_bad_f` 的门禁口径提醒**：`soundness_matrix.ts` 中 `SH/if/noexp/mix_cont_bad_f` 仅校验 `expect: "reject"`（未锁死必须为 `E0313` 而非 `E0345`），故 `M2-4a`/`M2-4b` 下 `SH/` 仍拒，实际由 `spec_corpus` 新增/迁移单分支语料 `E0313-N31`～`N35` 精准锁死必须报 `E0313`（均精准变红）。
4. **台账更新**：`docs/ledger/compiler.md` 中 `D327`、`D348`、`D349` 三条已更新总览状态与状态轨迹为“已修，待独立验收”，待验收线核验关闭；批次 `B-20261205-slice-c-solver/fuzz_seeds.json` 已登记新种子 `464971002`（未改全局 `docs/tests/fuzz_seeds.json`）。

---

## 流程摩擦

无。
