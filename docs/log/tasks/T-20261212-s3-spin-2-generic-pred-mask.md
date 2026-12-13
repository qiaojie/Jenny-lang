# 任务日志与第 0 步设计卡：T-20261212-s3-spin-2-generic-pred-mask

- **任务 ID**：`T-20261212-s3-spin-2-generic-pred-mask`
- **所属批次**：`B-20261212-s3-spin-2`（车道 C）
- **主题**：`P-30` 切片 2（`S3-Spin-2`）——普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>`、分支所有权精化与 `JnTypeDict.pred_mask`（`jrt` / `C99` 双端等价）
- **执行方**：`agy-code`（实施线）
- **独立验收方**：`claude-acceptance`
- **工作分支**：`orch/T-20261212-s3-spin-2-generic-pred-mask`（对照基准 `develop`）
- **基线 `HEAD` 短哈希**：`07fa31f20`
- **当前阶段**：第 0 步（触点扫描与设计卡，不写实现代码）
- **交接单**：[`docs/handoff/T-20261212-s3-spin-2-generic-pred-mask.md`](../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md)
- **权威规范与提案**：[`R19`](../../design/specs/reference/19_comptime_and_spin.md)、[`R03 §3.2`/`§3.3`/`§4.1`/`§4.2`](../../design/specs/reference/03_traits_and_generics.md)、[`P-30 v2`](../../design/specs/proposal/spin_metaprogramming_proposal.md)（§3.2.1–§3.2.3、附录 E 拍板 1A、附录 F.3 / F.4 / G.2）

---

## 1. 现状基线复现（交接单 §3 #1，基线 `07fa31f20` 实测）

在 `compiler/` 下执行 `node src/jenny.ts check` 对探针 `p03`、`p04`、`p05`、`p06`、`p15` 与混合条件样本实测输出如下：

| 样本 | 基线实测输出 | 原因定位（`文件:行号`） |
| :--- | :--- | :--- |
| `docs/tests/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn` | `check：零诊断通过。` | 探针写的是第一类静态常量 `@spin if true { 42 } else { "hello" }`，由 `sema/spin_prune.ts:938-979` 在 `resolveModule` 前静态裁剪掉未选中的 `else` 块，符合已拍板的 `R19 §2.2` / `P-30` 拍板 3A |
| `docs/tests/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn` | `check：零诊断通过。` | 同上，条件为 `@spin if true`，未选中 `else` 块（`undeclared_ident + "bad_type"`）在 `resolveModule` 前已裁剪 |
| `docs/tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn` | `4:14 [E0109_DEFERRED_FEATURE_NOT_IN_MVP] 第二类泛型类型谓词 @spin if T is <Pred> 暂未在当前版本开放（R19 §2.6，留待 S3-Spin-2）` | `sema/spin_prune.ts:594-601` 遇到 `IsTestExpr` 直接发 `E0109` |
| `docs/tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn` | `8:14 [E0109_DEFERRED_FEATURE_NOT_IN_MVP]`（同上） | `sema/spin_prune.ts:594-601` 在进入 `resolver`/`decl_check` 前即被 `E0109` 拦截，尚未按普通泛型规则报 `E0344` + `E0339` |
| `docs/tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn` | `18:12 [E0201_USE_AFTER_OWN] 绑定 p 已移交，不能再复制` | 条件为静态 `@spin if true`，已裁剪后正确报 `E0201` |
| 混合条件 `@spin if spin.target_os == "windows" && T is TrivialCopy`（默认 Linux 目标） | `check：零诊断通过。` | `sema/spin_prune.ts:727-733` 左操作数折为 `false` 直接短路跳过右侧 `T is TrivialCopy` |
| 混合条件 `@spin if spin.target_os == "windows" && T is TrivialCopy`（`--target-os=windows`） | `2:45 [E0109_DEFERRED_FEATURE_NOT_IN_MVP]` | 左操作数折为 `true`，继续求值右侧 `T is TrivialCopy` 命中 `spin_prune.ts:594` 报 `E0109` |

---

## 2. 改什么与不改什么

### 2.1 改什么（核心实施清单，均为根本解决，零平行状态表）

#### A. 单一真值源：`compiler/src/sema/predicates.ts`（已在 `E43` 白名单 `LOWER_ALLOWED_SEMA_FILES` 中）
1. **固定 10 位 `pred_mask` 位序常量与名表**（严守 `P-30` §3.2.1 / §3.2.3 / 附录 F.3）：
   - `PRED_MASK_BITS` 与 `SPIN_GENERIC_PREDICATE_BIT: ReadonlyMap<SpinGenericPred, number>`：
     - `bit 0` (`0x001`): `TrivialCopy`
     - `bit 1` (`0x002`): `UniqueMove`
     - `bit 2` (`0x004`): `SharedValue`
     - `bit 3` (`0x008`): `NeedsDrop`
     - `bit 4` (`0x010`): `GcTrace`（与 `R03 §4.1` `MayContainStrongGc` 同源）
     - `bit 5` (`0x020`): `Send`
     - `bit 6` (`0x040`): `Sync`
     - `bit 7` (`0x080`): `ArenaStorable`
     - `bit 8` (`0x100`): `TreeOnly`
     - `bit 9` (`0x200`): `DomainBound`
   - 高 22 位预留恒为 `0`。
2. **唯一 `computePredMask(ix: PredIndex, ty: TypeExpr): number`**：
   - 直接复用本文件既有的 `classifyStorage`（`trivial`/`unique`/`shared`）、`needsDropType`、`mayContainStrongGcType`、`sendType`、`syncType`、`arenaStorableType`、`treeOnlyType`、`domainBoundType`，返回无符号 32 位掩码（`0..0x3ff`）；
   - 擦除载体（`dyn Trait` / `fn(...)` / `heap dyn` / `heap fn` / `gc dyn` / `gc fn`）直接按 `R03 §4.2` 保守策略输出（与 `predicates.ts` 现行各谓词表完全一致，零第二套逻辑）。
3. **唯一泛型谓词条件纯求值器 `evalSpinGenericCond(cond, typeEnv, predIx): boolean | null`**（供 `backend/lower/mono.ts` 与 `backend/c99/emit_expr.ts` 共用，彻底消除重复逻辑）：
   - 对仅含 `IsTestExpr(T, Pred)`、`!`、`&&`、`||`、`LiteralExpr(bool)` 的化简条件，从 `typeEnv` 查具体类型并调 `computePredMask` 按位与求值；无法解析或含非法节点返回 `null`（触发调用方失败关闭）。
4. **唯一分支所有权精化纯提取器 `extractSpinPredRefinements(cond)`**（供 `verify/borrow_cfg/build.ts` 调用）：
   - 基于声音的德摩根双递归 `mustHoldWhenTrue(cond)` / `mustHoldWhenFalse(cond)`：
     - `IsTestExpr(T, Pred)`：真时产出 `{ T => {Pred} }`，假时产空；
     - `!x`：真 ↔ 假互换（使 `!(T is TrivialCopy)` 的 `else` 分支获得 `TrivialCopy`）；
     - `a && b`：真取并集，假取交集；
     - `a || b`：真取交集（保证 `A || T is TrivialCopy` 绝不错误精化 `T`），假取并集（`!(a || b) ≡ !a && !b`）。
   - 仅提取对所有权有精化意义的拷贝类别：`TrivialCopy` → `["TrivialCopy", "NonView"]`、`SharedValue` → `["SharedValue", "NonView"]`。

#### B. 预处理混合条件短路部分求值与门禁放开：`compiler/src/sema/spin_prune.ts` + `compiler/src/sema/check.ts`
1. **三态部分求值模型**（`spin_prune.ts`）：
   - 扩展 `EvalVal` 增加 `{ kind: "pred"; expr: S.Expr }`，仅在函数体/表达式位（`allowGenericPred = true`）启用；
   - 顶层声明位 `TopSpinIf`（`selectTopSpinBranch`）及编译期常量求值位（`evalConstDecl`、嵌套于条件表达式内部的 `SpinExpr`）保持 `allowGenericPred = false`，遇到 `IsTestExpr` 报 **`E0344_NON_CONST_EXPR`**（而非 `E0109`）；
   - `.jni` 蓝图仍由 `checkSpinIfInBlueprint` 无条件报 `E0105_JNI_PARSE_ERROR`；
   - 保留 `spin.feature(...)`、`sizeof<T>()`/`alignof<T>()`/`typeid<T>()`、`const fn`、`const { ... }`、跨模块导入常量的 `E0109` 门禁完全不变；
   - **布尔短路化简**：
     - `false && rhs => false`（不求值 `rhs`）；`true || rhs => true`（不求值 `rhs`）；
     - `true && pred(re) => pred(re)`；`false || pred(re) => pred(re)`；
     - `pred(le) && true => pred(le)`；`pred(le) || false => pred(le)`；
     - `pred(le) && false => false`（先求值 `rhs` 为 `bool(false)` 后吸收裁剪）；`pred(le) || true => true`；
     - `!pred(pe) => pred(UnaryExpr("!", pe))`；`pred(le) && pred(re) => pred(BinaryExpr("&&", le, re))`；`pred(le) || pred(re) => pred(BinaryExpr("||", le, re))`；
     - `pred` 参与算术/比较等其他运算符（`==`/`!=`/`<`/`+` 等）一律报 **`E0344_NON_CONST_EXPR`**。
   - **`else @spin if` 链部分求值**：
     - 条件折为 `bool(true)`：直接选中 `then` 块裁剪其余分支（沿用 `S3-Spin-1`）；
     - 条件折为 `bool(false)`：丢弃 `then` 块，递归部分求值 `elseBranch`；
     - 条件折为 `pred(P)`：保留该 `SpinExpr`（写入化简后 `cond: P`，递归对 `then` 与 `elseBranch` 内部做静态 `@spin if` 裁剪；若 `elseBranch` 为嵌套 `SpinExpr` 且静态折叠为 `Block` 或 `null`，直接收缩为对应 `Block` 或 `null`）；值位置缺最终 `else` 仍报 `E0345`。
2. **更新零残留断言**（`spin_prune.ts:128` `assertNoUnprunedSpinIf`）：
   - 仍断言零 `SpinIfDecl` 残留；
   - 对残留的 `SpinExpr(form === "if")`，断言其 `cond` 仅由 `IsTestExpr`、`UnaryExpr("!")`、`BinaryExpr("&&" | "||")`、`GroupExpr` 构成（零静态 `spin.*` / 整型常量残留，FC-1）。

#### C. 名字解析、类型定型与覆盖不变式：`resolve/resolver.ts` + `verify/decl_check/*` + `verify/ty_coverage.ts`
1. **`resolve/resolver.ts`**：
   - `walkExpr` 新增 `case "SpinExpr":`：当 `e.form === "if"` 时，对 `e.cond` 走 `walkSpinPredCond`（递归遍历 `!`/`&&`/`||`，对 `IsTestExpr`：若 `target` 为 `IdentExpr` 且未声明报 `E0347`，已声明为类型/形参/值则**放行**不报 `E0347: T 是类型，不是值`，交 `decl_check` 校验必须为当前泛型作用域类型形参；`pattern` 不绑定为局部变量也不报 `E0347`，交 `decl_check` 校验 10 项闭合谓词）；对 `e.then` 与 `e.elseBranch` 正常 `walkBlock`/`walkExpr`（**严禁**对 `SpinExpr.cond` 调用 `isPatterns` 绑定模式变量！）。
2. **`verify/decl_check/`**（严禁修改 `core/ast.ts`）：
   - 在 `verify/decl_check/type_utils.ts` 新增薄包装 `exprShellOf(e: Expr): Shell | null`：对 `SpinExpr(form === "if")` 拆成与 `IfExpr` 同构的 `Shell`（`then` 臂 `scope: { kind: "outer" }`，避免 `bindCond` 把 `T is TrivialCopy` 误绑为变量）；
   - 将 `decl_check` 中 6 个消费 `shellOf` 的模块（`synth.ts`、`check.ts`、`solver.ts`、`literals.ts`、`call_sig.ts`、`unprovable.ts`）统一改调 `exprShellOf`；
   - 在 `decl_check/check.ts`（`collectShell`）中对 `SpinExpr(form === "if")` 条件调用 `checkSpinPredCond(dc, e.cond)`：
     - 校验每个 `IsTestExpr` 的 `target` 必为裸 `IdentExpr` 且属于当前外围泛型作用域类型形参（`dc.state.ctx.typeParams.has(name) && !dc.state.ctx.constParams.has(name)`），否则报 **`E0344_NON_CONST_EXPR`**；
     - 校验 `pattern` 必为裸 `PatternBinding { mode: null, name }` 且 `SPIN_GENERIC_PREDICATE_BIT.has(name)`，否则报 **`E0344_NON_CONST_EXPR`**（文案明确提示普通泛型仅支持 10 项闭合内建谓词，具体类型/用户 Trait 分流请改用 Trait 约束或后续 `@spin fn` 模板，闭环 `p06`）；
     - 校验条件结构仅限 `IsTestExpr`/`!`/`&&`/`||`/`LiteralExpr(bool)`，并为条件中每个 `IsTestExpr`/`UnaryExpr`/`BinaryExpr` 提交 `commitTy(..., BOOL)`；
   - 值位置缺 `else`、双分支类型不匹配（排除 `never` 吸收后）由 `exprShellOf` 复用现有 `synthShell` / `collectShell` 报 **`E0345_TYPE_MISMATCH`**，语句位置允许省略 `else`（定型为 `void`）；
   - `decl_check/unprovable.ts:118` 仅对 `x.kind === "SpinExpr" && x.form !== "if"` 按 deferred 跳过；
   - `decl_check/synth.ts:959` 仅 `SpinExpr(form !== "if")` 返回 `null`，`form === "if"` 经 `exprShellOf` 进 `synthShell`。
3. **`verify/ty_coverage.ts`**：
   - `tyCoverageGaps` 传 `inSpinCond: boolean`，仅对 `SpinExpr(form === "if").cond` 内的 `IsTestExpr.target`（类型位置，非值位置）免填 `ty`；`IsTestExpr` 自身、逻辑算符、`SpinExpr` 自身及两分支全部仍受 100% `ty` 覆盖硬断言。
4. **其他静态验证 AST 消费者**：
   - `verify/bounds_prover.ts`：`scanExpr`（`L583` 旁）与 `collectAssigned` 增加 `case "SpinExpr":`，对 `then`/`elseBranch` 扫描并在合流点作废臂内被赋值变量事实（与 `IfExpr` 对称）；
   - `verify/effect_inferencer.ts`：`inferExprType`（`L700`）与 `scanExpr`（`L944`）确认覆盖 `SpinExpr`（`scanExpr` 走通用子遍历或显式分支扫描两臂效果，绝不漏算分支内调用与 `AllocGC`/`Unsafe` 效果）。

#### D. 分支所有权精化与 σ 汇合守恒：`verify/borrow_cfg/` + `verify/ownership/`
1. **`verify/borrow_cfg/ir.ts` & `build.ts`**：
   - `BcExpr("branch")` 新增可选字段 `readonly spinRefinements?: readonly (Readonly<Record<string, readonly string[]>> | null)[]`（与 `arms` 一一对应）；
   - `build.ts:1016` `case "SpinExpr":`：
     - `cond` 设为 `{ kind: "literal", lit: "bool", span: e.cond.span }`（绝不把 `T is <Pred>` 里的 `T` 建成 `ident("T")`）；
     - 调用 `extractSpinPredRefinements(e.cond)` 分别生成 `then` 臂与 `else` 臂（含嵌套 `else @spin if` 链累积 `else` 精化）的 `spinRefinements`。
2. **`verify/ownership/context.ts`、`flow.ts`、`move.ts`、`bind.ts`**：
   - `OwnershipState` 新增 `readonly refinedBoundsStack: Readonly<Record<string, readonly string[]>>[]`（并在 `tests/sema/run_tests.ts` `FC-10` 清单登记进 `exempt`，与 `fences` 一样在 `checkBranch` 内 `try { push } finally { pop }` 严格成对恢复并在 `checkFn` 出入口清空）；
   - `ctx.in.env.typeParamBounds` 与 `viewScope(ctx)` 合并函数签名约束 `ctx.fn.curFn?.typeParamBounds` 与 `ctx.state.refinedBoundsStack` 全部活动层（同时动态更新有效 `viewParams`：在当前精化栈中获得 `NonView` 的形参从 `viewParams` 中排除，使 `T is TrivialCopy` / `T is SharedValue` 分支内 `return x` 不误报 `E0207`）；
   - 新增唯一查询函数 `bindingStorage(ctx, b): Storage`（当 `ctx.state.refinedBoundsStack.length > 0 && b.ty !== null` 时动态调 `classify(ctx, b.ty)`，否则返回 `b.storage`）；统一替换全目录 6 处直读 `b.storage`（`context.ts:866, 908`、`move.ts:277, 449`、`bind.ts:397`、`flow.ts:846`）；
   - `checkBranch`（`flow.ts:641`）：逐臂压入对应的 `e.spinRefinements?.[i]`（`try/finally` 弹出），臂出口仍走既有 `phiMoved(ctx, parent, normal)` 汇合 $\sigma_{\text{out}} = \sigma_{\text{then}} \sqcup \sigma_{\text{else}}$（例如 `else` 消费 `x` 后，汇合点 `x` 为 `Moved`，后续访问报 `E0201`）。

#### E. 双后端等价：`jrt` 字典 `predMask` + `C99` 单态化折叠与 `rt_core.h` 十一元组
1. **`runtime/c99/rt_core.h` & `runtime/c99/tests/test_rt_core.c` & `compiler/src/backend/lower/layout.ts`**：
   - `rt_core.h:281`：在 `jn_type_dict_t` 末尾紧接 `bool is_direct_gc;` 追加 `uint32_t pred_mask; /* 槽 10 */`，并定义 `JN_PRED_MASK_TRIVIAL_COPY` (`1u << 0`) ～ `JN_PRED_MASK_DOMAIN_BOUND` (`1u << 9`) 共 10 个常量宏；
   - 保持 64 位 `sizeof(jn_type_dict_t) == 80`、32 位 `sizeof(jn_type_dict_t) == 56` 的 `_Static_assert` **不变**，追加 `offsetof(jn_type_dict_t, pred_mask) == 76`（64 位）/ `52`（32 位）静态断言；
   - `test_rt_core.c` 与 `layout.ts:1315-1339` 同步补充槽 10 `pred_mask` 偏移静态断言及位序常量单测（`E48`/`E49`）。
2. **`compiler/src/backend/js/gen.ts` & `compiler/runtime/jrt.ts` & `compiler/src/backend/js/arena_elide.ts`**：
   - `RtTypeQuery`（`gen.ts:178` & `jrt.ts`）新增 `predMask(ty: unknown): number`，由 `gen.ts:843` 直接调 `computePredMask(predIx, keyed(ty))` 注入（`jrt.ts` 零新增 `import`，100% 过 `E43`）；
   - `jrt.ts`：`TypeDict` 追加 `predMask?: number`、`predMaskKnown?: boolean`；`withTy` 计算并随 `tyMetaCache` 缓存 `predMask`；新增 `tdPredMask(d: TypeDict, site: string): number`（`!d.predMaskKnown` 时抛 `Unrunnable` 失败关闭）；
   - `gen.ts`：
     - 新增 `spinIfExpr`（类比 `ifExpr`），生成基于 `((rt.tdPredMask(__td<idx>, st) & MASK) !== 0)` 及 `!`/`&&`/`||` 的条件求值代码，支持值位置（`out` 接收结果与 `want` 下推）与语句位置（省略 `else` 合法）；
     - `gen.ts` 中复用 `shellOf` 的 8 处（`L4550, L5295, L5307, L5323, L5324, L5336, L5380, L5407`）封装私有 `genShellOf(e)` 同口径识别 `SpinExpr(form === "if")`，保证分支尾 `dyn` 擦除不落空；
     - **连带修复（符合 SOP §4.3 四项门槛）**：`gen.ts:6074` `dictCode` 补齐 `TypeRef` 的 `r.ctor === "raw"`（此前仅含 `heap`/`handle`/`borrow`/`gc`/`arena`，漏 `raw` 会导致 `RawPtr<i64>` / `raw i64` 作泛型实参时无法发出运行期字典），`jrt.ts:5914` 同步识别 `raw`/`raw(mut)` 为 `"trivial"`，服务 `E50` 矩阵 `RawPtr<i64>` 格；
   - `backend/js/arena_elide.ts:1380, 2193`：补充 `case "SpinExpr":`（与 `IfExpr` 对称，汇合清空 `provenValid`，避免遗漏分支内 Arena 消检安全性校验）。
3. **`compiler/src/backend/lower/{mono,cleanup,gc_roots}.ts` & `compiler/src/backend/c99/emit_expr.ts`**：
   - `mono.ts:2130` `case "SpinExpr":`：当 `e.form === "if"` 时，调用 `evalSpinGenericCond(e.cond, item.typeEnv, ctx.input.predIndex)` 静态折叠为布尔常量，**仅扫描选中分支**（绝不扫描死分支、不把死分支中的类型/调用/GC 用量拉入 `mono.usage` 与 `buildCfg`）；若 `form !== "if"` 或求值失败（`null`），抛 `LowerUnsupportedError` 失败关闭；
   - `cleanup.ts:1039` `case "SpinExpr":`：当 `e.form === "if"` 时按与 `IfExpr` 对称的双分支清理分析（推 `branch_arm` 作用域 + `reconcilePhiJoin`，跳过 `e.cond` 谓词测式），`form !== "if"` 维持抛 `LowerUnsupportedError("CLEANUP_UNSUPPORTED_EXPR")`；
   - `gc_roots.ts:550` `exprMayHitSafepoint`：对 `SpinExpr(form === "if")` 改为递归检查 `blockMayHitSafepoint(u, e.then)` 与 `e.elseBranch`（修复原恒返回 `false` 的安全点漏判隐患！）；
   - `c99/emit_expr.ts:215, 327`：`discardResult` 壳列表纳入 `SpinExpr(form === "if")`；新增 `emitSpinIfExpr`，在当前单态实例 `ctx.activeFn.typeEnv` 下调同一真值函数 `evalSpinGenericCond(e.cond, typeEnv, ctx.predIndex)`，**直接内联发射唯一选中分支块（无任何 C `if` 与死分支代码）**；`form !== "if"` 或求值返回 `null` 抛 `C99UnsupportedError` / `C99CodegenError` 失败关闭。

#### F. 规范正文与常驻测试/门禁同步
- 更新 [`docs/design/specs/reference/03_traits_and_generics.md`](../../design/specs/reference/03_traits_and_generics.md)（`§1.5 IT-9`、`§3.2` 升格为十一元组槽 0–10 含 `pred_mask: u32`、64 位 80B / 32 位 56B 零膨胀与 `type_id` 零影响、`§3.3`/`§4.1`/`§4.2` 同步 10 项闭合谓词与分支所有权精化）；
- 更新 [`docs/design/specs/reference/19_comptime_and_spin.md`](../../design/specs/reference/19_comptime_and_spin.md)（第二类普通泛型 `@spin if T is <10 项闭合内建谓词>` 由“门禁中（`E0109`）”升格为“现行（已落地）”，补全 10 项谓词与 `pred_mask` 位序表、混合条件短路部分求值、`E0344` 禁止具体类型/用户 Trait 规则，并保留第 3/4 类及 `spin.feature` 门禁）；
- 同步 `docs/design/specs/tests/regression_catalog.md`（若基线/引用有需更新处），保持 `spec_audit.ts` `D1=0`/`D2=0` 与 `docs_audit.ts` 退出码 `0`；
- 同步更新 `compiler/tests/spec_corpus/E0109/E0109-N23.jn` 与 `compiler/tests/lower/c99_abi_lower_tests.ts:1029-1041`，并在 `compiler/tests/sema/spin_if_tests.ts`、`compiler/tests/spec_corpus/`、`compiler/tools/c99_diff.ts`（`E50`）、`runtime/c99/tests/test_rt_core.c`（`E48`）补齐完整正反例、双后端 10 项谓词 × 13 类型矩阵差分与 C99 死分支消除断言。

### 2.2 不改什么（严禁扩 scope & 车道 C 并发隔离红线，交接单 §2.4 & §3 #5）

- ❌ 不实现 `const fn`、`const { ... }`、`ConstEval` 升级（留待 `S3-Spin-3`）；
- ❌ 不实现 `@spin fn<T>`、`@spin for $k`、`@spin error`、`.spun/` 两阶段管线（留待 `S3-Spin-4`）；
- ❌ 不实现 `spin.feature(...)` 与 `G-65`；
- ❌ 不在 `decl_check` 中对 `T is <Pred>` 分支放宽 Trait 方法、字段访问或 `<U: Send>` 等 `E0515` 约束（分支精化按交接单 §2.2 精确落在 `verify/borrow_cfg/` + `verify/ownership/` 的 `TrivialCopy`/`SharedValue` 拷贝分类精化）；
- ❌ **车道 C 严格零触碰红线（与 `B-20261212-fvm-1` 物理隔离）**：
  - `docs/design/specs/reference/14_grammar_reference.md`（`R14`）
  - `docs/design/specs/reference/15_diagnostics_registry.md`（`R15`）
  - `docs/design/specs/reference/16_attributes_registry.md`（`R16`）
  - 全部 `*-sync` 生成物（`compiler/src/syntax/index.gen.ts`、`compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/diagnostics/registry.gen.ts`、`compiler/src/attributes/registry.gen.ts`、`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`）
  - `library/builtin/*.jni`
  - `compiler/src/frontend/{lexer,rd_parser,surface_ast,ast_printer}.ts`
  - `compiler/src/core/ast.ts`
  - `compiler/src/fv/`
  - `compiler/tools/lower_import_guard.ts`
  - `library/std/`
  - `formal/`
  - 全局 `docs/tests/fuzz_seeds.json`（仅追加本批次表 `docs/orchestrator/batches/B-20261212-s3-spin-2/fuzz_seeds.json`）。

---

## 3. 全流水线触点核查矩阵（`implementation_sop.md` §4.2 #2–#3）

### 3.1 检索口径（供验收线同口径复核）
- 检索命令 1（`SpinExpr` 全仓消费点）：`rg -l "SpinExpr" compiler/src/`（命中 20 个文件）
- 检索命令 2（`jn_type_dict_t` 全仓引用点）：`rg -l "jn_type_dict_t" compiler/ runtime/`（命中 3 个文件）
- 检索命令 3（`shellOf` 全仓消费点）：`rg -l "shellOf" compiler/src/`（命中 8 个文件）
- 检索命令 4（`\.storage|typeParamBounds|storageClass` 所有权层消费点）：`rg -l "\.storage|typeParamBounds|storageClass" compiler/src/verify/ownership/ compiler/src/verify/borrow_cfg/`（命中 7 个文件）

### 3.2 全部命中文件逐一核对表（无遗漏，确认零平行表 / 零裸名第二张表）

| 流水线阶段 | 文件路径 | 改 / 不改 | 原因与具体处理 |
| :--- | :--- | :---: | :--- |
| 1. 前端/文法 | `compiler/src/frontend/surface_ast.ts` | 不改 | 车道 C 禁触碰；既有 `SpinExpr` 结构已完整承载 `form: "if"`, `cond`, `then`, `elseBranch` |
| 1. 前端/文法 | `compiler/src/frontend/ast_printer.ts` | 不改 | 车道 C 禁触碰；已完整打印 `SpinExpr` |
| 1. 前端/文法 | `compiler/src/syntax/spin_meta/index.ts` | 不改 | 已解析 `SpinIfExpr` 且仅对 `SpinFnDecl` 与 `SpinExpr(form === "for")` 挂 `E0109` 门禁 |
| 1. 前端/文法 | `compiler/src/syntax/core_stmt/index.ts` | 不改 | 已将 `SpinExpr` 与 `IfExpr`/`MatchExpr` 同口径视作块尾免分号语句 |
| 1. 前端/文法 | `compiler/src/grammar/ebnf_sync.ts`、`jenny_grammar.spec.ts`、`production_probes.ts` | 不改 | 车道 C 禁触碰 `R14` 及 `*-sync` 生成物 |
| 2. Core IR | `compiler/src/core/ast.ts` | 不改 | 车道 C 禁触碰；`SpinExpr` 节点已存在，控制流壳复用经 `decl_check/type_utils.ts:exprShellOf` 封装 |
| 2. 预处理裁剪 | `compiler/src/sema/spin_prune.ts` | **改** | 实现三态部分求值（`pred` 变体）、混合条件布尔短路化简、`else @spin if` 链收缩、保留泛型 `SpinExpr`、更新 `assertNoUnprunedSpinIf` |
| 2. 模块调度 | `compiler/src/sema/check.ts` | 不改（或仅核对） | 已调用 `pruneSpinModule` 与 `assertNoUnprunedSpinIf`，通过更新 `spin_prune.ts` 内部语义即自动衔接 |
| 2. 名字解析 | `compiler/src/resolve/resolver.ts` | **改** | `walkExpr` 新增 `SpinExpr(form === "if")` 专用分支：条件位 `T` 按类型身份放行不报 `E0347`，不调用 `isPatterns` 绑定谓词名，正常检查两分支 |
| 3. 中立语义层 | `compiler/src/sema/predicates.ts` | **改** | 新增 `PRED_MASK_BITS`、`SPIN_GENERIC_PREDICATE_BIT`、`computePredMask`、`evalSpinGenericCond`、`extractSpinPredRefinements` 单一真值源 |
| 3. 中立语义层 | `compiler/src/sema/type_subst.ts` | 不改 | `L1816` 已完整递归代换 `SpinExpr` 的 `cond`/`then`/`elseBranch` |
| 4. 定型验证 | `compiler/src/verify/decl_check/type_utils.ts` | **改** | 新增 `exprShellOf(e)` 将 `SpinExpr(form === "if")` 映射为与 `IfExpr` 同构的 `Shell`（`then` 臂 `scope: { kind: "outer" }`） |
| 4. 定型验证 | `compiler/src/verify/decl_check/{synth,check,solver,literals,call_sig,unprovable}.ts` | **改** | 6 文件统一改调 `exprShellOf`；`check.ts` 增加 `checkSpinPredCond`（校验类型形参 `T` 与 10 项闭合谓词，违者报 `E0344`）；`unprovable.ts:118` 与 `synth.ts:959` 放开 `SpinExpr(form === "if")` |
| 4. 覆盖守卫 | `compiler/src/verify/ty_coverage.ts` | **改** | `SpinExpr(form === "if").cond` 内 `IsTestExpr.target` 记为非值类型位置免检 `ty`，其余 100% 严格覆盖 |
| 4. 借用与所有权 | `compiler/src/verify/borrow_cfg/{ir,build}.ts` | **改** | `BcBranch` 加可选 `spinRefinements`；`build.ts:1016` 消费 `extractSpinPredRefinements` 且将 `cond` 置布尔字面量占位 |
| 4. 借用与所有权 | `compiler/src/verify/borrow_cfg/types.ts` | 不改 | 既有 `storageClass` / `isView` 已消费 `scope.typeParamBounds` 与 `scope.viewParams`，无须改 |
| 4. 借用与所有权 | `compiler/src/verify/ownership/{context,flow,move,bind}.ts` | **改** | `OwnershipState` 增 `refinedBoundsStack`；新增 `bindingStorage(ctx, b)` 替换 6 处直读 `b.storage`；`viewScope` / `typeParamBounds` 合并精化栈；`checkBranch` 成对压栈/弹出 |
| 4. 借用与所有权 | `compiler/src/verify/ownership/origin.ts` | 不改 | 通过 `ctx.in.env.typeParamBounds` 与 `isViewTy` 自动复用精化后作用域 |
| 4. 边界/效应/FFI | `compiler/src/verify/bounds_prover.ts` | **改** | `scanExpr` / `collectAssigned` 增加 `SpinExpr` 双分支扫描与赋值合流作废 |
| 4. 边界/效应/FFI | `compiler/src/verify/effect_inferencer.ts` | **改** | 确认/补全 `SpinExpr` 两分支效果扫描与 `inferExprType`（确保不漏 `AllocGC`/`Unsafe`/调用边） |
| 4. 边界/效应/FFI | `compiler/src/verify/ffi/unsafe_boundary.ts` | 不改 | `L533` 已完整递归扫描 `SpinExpr` 的 `cond`/`then`/`elseBranch` |
| 5. 共用降级层 | `compiler/src/backend/lower/layout.ts` | **改** | `renderAbiStaticAssertC`（`L1315-1339`）补充槽 10 `pred_mask` 偏移静态断言（64 位 `76` / 32 位 `52`） |
| 5. 共用降级层 | `compiler/src/backend/lower/mono.ts` | **改** | `L2130` `SpinExpr(form === "if")` 调 `evalSpinGenericCond` 编译期折叠，仅扫描选中分支，绝不拉入死分支依赖 |
| 5. 共用降级层 | `compiler/src/backend/lower/cleanup.ts` | **改** | `L1039` 放开 `SpinExpr(form === "if")` 走双分支清理计划，`form !== "if"` 维持抛 `CLEANUP_UNSUPPORTED_EXPR` |
| 5. 共用降级层 | `compiler/src/backend/lower/gc_roots.ts` | **改** | `L550` `exprMayHitSafepoint` 对 `SpinExpr(form === "if")` 递归检查两分支是否含安全点（修复原恒 `false` 隐患）；`L1154` 已有双分支 `walkExprRoots` |
| 5. 共用降级层 | `compiler/src/backend/lower/gc_guards.ts` | 不改 | `L483` 与 `L1745` 已完整处理 `SpinExpr` 投影与双分支守卫扫描 |
| 6. JS/jrt 后端 | `compiler/src/backend/js/gen.ts` | **改** | `RtTypeQuery` 增 `predMask` 回调（调 `computePredMask`）；新增 `spinIfExpr` 按 `rt.tdPredMask(__td, st)` 位掩码分流；`genShellOf` 识别 `SpinExpr(form === "if")`；连带修复 `dictCode:6074` 补 `r.ctor === "raw"` |
| 6. JS/jrt 后端 | `compiler/src/backend/js/arena_elide.ts` | **改** | `L1380`、`L2193` 增 `case "SpinExpr":` 与 `IfExpr` 对称保守汇合清空 `provenValid` |
| 6. JS/jrt 后端 | `compiler/runtime/jrt.ts` | **改** | `TypeDict` 增 `predMask` / `predMaskKnown`；`withTy` 缓存 `predMask`；增 `tdPredMask` 失败关闭访问器；`nameStorage` 识别 `raw`/`raw(mut)` 为 `"trivial"` |
| 6. C99 后端 | `compiler/src/backend/c99/emit_expr.ts` | **改** | `L215` `discardResult` 纳入 `SpinExpr(form === "if")`；`L327` 新增 `emitSpinIfExpr` 调 `evalSpinGenericCond` 折叠并仅发射唯一选中分支块（零死分支 C 代码） |
| 6. C99 运行时 | `runtime/c99/rt_core.h`、`runtime/c99/tests/test_rt_core.c` | **改** | `jn_type_dict_t` 追加槽 10 `uint32_t pred_mask` 与 `JN_PRED_MASK_*` 宏；保 80B/56B 尺寸不变，新增偏移 76/52 `_Static_assert` 与单测 |

---

## 4. `computePredMask` 10 位真值表与双端对齐核查（交接单 §3 #4）

固定位序：`bit 0 = TrivialCopy (0x001)`、`bit 1 = UniqueMove (0x002)`、`bit 2 = SharedValue (0x004)`、`bit 3 = NeedsDrop (0x008)`、`bit 4 = GcTrace / MayContainStrongGc (0x010)`、`bit 5 = Send (0x020)`、`bit 6 = Sync (0x040)`、`bit 7 = ArenaStorable (0x080)`、`bit 8 = TreeOnly (0x100)`、`bit 9 = DomainBound (0x200)`。

经核查 `compiler/src/sema/predicates.ts` 现行 10 项谓词实现，13 个核心矩阵类型（含交接单 §4 #2 全部类型）的确定性 `pred_mask` 真值如下：

| 类型 | b0 `Triv` | b1 `Uniq` | b2 `Shr` | b3 `Drop` | b4 `GcTr` | b5 `Send` | b6 `Sync` | b7 `Arena` | b8 `Tree` | b9 `Dom` | `pred_mask` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| `i64` | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | `0x0E1` |
| `String` | 0 | 0 | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | `0x06C` |
| `heap i64` | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | `0x06A` |
| `gc Box`（`struct Box { v: i64 }`） | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | `0x21C` |
| `arena i64` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 1 | `0x281` |
| `handle(own) i64` | 0 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | `0x20A` |
| `handle i64`（弱柄） | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 1 | `0x281` |
| `Vec<i64>` | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | `0x06A` |
| `InlineBuf<i64, 4>` | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | `0x06A` |
| `raw i64`（`RawPtr<i64>`） | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | `0x081` |
| `Phantom<i64>` | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | `0x0E1` |
| `[]i64` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | `0x000` |
| `dyn Trait`（擦除栈视图，保守值） | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 1 | 1 | `0x310` |
| `fn(i64) -> i64`（擦除栈闭包，保守值） | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 1 | 1 | `0x318` |
| `heap dyn Trait`（擦除堆多态，保守值） | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | `0x21A` |
| `gc dyn Trait`（擦除托管多态） | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | `0x21C` |

**`jrt` 字典路径复制/析构安全性证明（交接单 §3 #3）**：
- `jrt.ts:7630` `use(p, site)` 对左值调用 `this.copy(this.lread(p, site), site)`：
  - 实参为 `TrivialCopy` 时，`copy()` 返回独立平凡副本（`res === null`），源槽保持 `alive`，作用域退出 `rt.exit` 对无资源平凡值零操作，**绝不会误触发重复 `drop` 或 `release`**；
  - 实参为 `SharedValue`（`String` / `gc T`）时，`copy()` 对称递增 `rc`（`v.sb.res.rc++` / `gcRetain`），源与副本各自在出口 `release` 一次，引用计数严格守恒；
- `jrt.ts:7648` `take(p, site)` 入口显式检查 `if (this.storage(this.lread(p, site)) === "trivial") return this.copy(...)`，因此即使在 `T is TrivialCopy` 分支中对 `x: T` 执行 `own x` 或 `return x`（对 `own` 形参），源槽仍保持 `alive` 不被置 `moved`，也不触发 `DOUBLE_DROP`。

---

## 5. 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 触发位置 / AST 消费点 | 失败关闭动作（诊断码或内部断言） |
| :--- | :--- | :--- |
| **FC-1** | `sema/spin_prune.ts:assertNoUnprunedSpinIf` | 进入 `resolveModule` 前断言零 `SpinIfDecl` 残留，且所有残留 `SpinExpr(form === "if").cond` 仅含 `IsTestExpr`/`!`/`&&`/`||`/`GroupExpr`（零未折叠 `spin.*` / 整型常量残留）；违反直接抛内部错误 |
| **FC-2** | `sema/spin_prune.ts`（顶层 `TopSpinIf` 与常量求值位） | 顶层声明位、`const` 初值、`[N]T` 长度、常量泛型实参或嵌套条件内出现 `T is <Pred>` 时拒绝保留，报 `E0344_NON_CONST_EXPR` |
| **FC-3** | `sema/spin_prune.ts`（`.jni` 蓝图与既有 `E0109` 门禁） | `.jni` 任何位置写 `@spin if` 仍报 `E0105_JNI_PARSE_ERROR`；未短路侧 `spin.feature(...)`、`sizeof<T>()`/`alignof<T>()`/`typeid<T>()`、`const fn`、`const {}`、跨模块常量仍报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` |
| **FC-4** | `sema/spin_prune.ts`（混合条件算符边界） | 残余谓词 `pred` 参与 `!`/`&&`/`||` 之外的任何运算符（`==`/`!=`/`<`/`+` 等）一律报 `E0344_NON_CONST_EXPR` |
| **FC-5** | `resolve/resolver.ts`（`SpinExpr` 条件与模式隔离） | `SpinExpr.cond` 中 `IsTestExpr` 未声明的左操作数报 `E0347`；绝不对 `SpinExpr.cond` 调用 `isPatterns` 绑定局部名（防止 `TrivialCopy` 泄漏为分支内变量名） |
| **FC-6** | `verify/decl_check/check.ts:checkSpinPredCond` | 左操作数非当前泛型作用域类型形参（含普通局部变量、具体类型、常量形参 `const N`、非 `IdentExpr`）或右操作数非 10 项闭合内建谓词（含 `T is i32`、`T is MyTrait`、带 `val`/`own` 修饰或复合模式），一律报 `E0344_NON_CONST_EXPR` |
| **FC-7** | `verify/decl_check/{synth,check,solver}.ts` & `verify/ty_coverage.ts` | 值位置 `@spin if` 缺最终 `else` 或两分支类型不合一（非 `never`）报 `E0345_TYPE_MISMATCH`；`SpinExpr` 自身、条件 `IsTestExpr` / 布尔算符与两分支 100% 受 `ty_coverage` 覆盖断言保护（仅豁免 `SpinExpr.cond` 中 `IsTestExpr.target` 类型位） |
| **FC-8** | `verify/borrow_cfg/build.ts` & `verify/ownership/{context,flow,move,bind}.ts` | 反分支、未覆盖析取 `A || T is TrivialCopy` 绝不授予精化（二次移动准确报 `E0201_USE_AFTER_OWN` / 隐式复制报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）；全 6 处 `b.storage` 读取统一走 `bindingStorage(ctx, b)`；分支出口经 `phiMoved` 合并（单分支消费后后续访问报 `E0201`）；`refinedBoundsStack` 成对压栈/弹出并纳入 `run_tests.ts` `FC-10` 核查 |
| **FC-9** | `backend/lower/gc_roots.ts:exprMayHitSafepoint` & `cleanup.ts` & `arena_elide.ts` | `exprMayHitSafepoint` 递归检查 `SpinExpr(form === "if")` 双分支（防安全点漏判导致过早置空活根）；`cleanup.ts` 对 `SpinExpr(form !== "if")` 仍抛 `LowerUnsupportedError("CLEANUP_UNSUPPORTED_EXPR")`；`arena_elide.ts` 对 `SpinExpr` 分支汇合清空 `provenValid` |
| **FC-10** | `backend/lower/mono.ts` & `backend/c99/emit_expr.ts` | 单态化折叠调用唯一 `evalSpinGenericCond`：求值为 `null` 或遇到 `SpinExpr(form !== "if")` 时显式抛 `LowerUnsupportedError` / `C99UnsupportedError` / `C99CodegenError` 失败关闭，绝不静默退化为运行期 `if` 或漏发死分支 |
| **FC-11** | `compiler/runtime/jrt.ts:tdPredMask` & `backend/js/gen.ts` | `TypeDict.predMaskKnown !== true` 时 `tdPredMask` 抛 `Unrunnable` 失败关闭，绝不返回默认 `0`；`gen.ts` `dictCode` 覆盖 `raw` 构造器，遇未支持 `TypeRef` 仍返回 `null` 失败关闭 |
| **FC-12** | `runtime/c99/rt_core.h`、`test_rt_core.c`、`backend/lower/layout.ts` | 64 位 `sizeof(jn_type_dict_t) == 80 && offsetof(pred_mask) == 76`、32 位 `sizeof(jn_type_dict_t) == 56 && offsetof(pred_mask) == 52` 双字长 `_Static_assert` 锁死零膨胀 |

---

## 6. 探针维度、验证规划与本批次 fuzz 种子

1. **静态语义与所有权精化矩阵**（`compiler/tests/sema/spin_if_tests.ts` + `compiler/tests/spec_corpus/`）：
   - 合法 10 项谓词单测、`!` / `&&` / `||` / 括号组合、`else @spin if` 链、语句位省略 `else`、值位带 `else`（含 `never` 吸收）、固有 `impl<T>` 与 Trait `impl<T>` 方法内使用；
   - 混合条件短路裁剪：`false && T is TrivialCopy`、`true || T is TrivialCopy`、`spin.target_os == "windows" && T is TrivialCopy`（Linux 裁剪 / Windows 保留）；
   - 双分支全检反例：值位两分支类型不匹配 `E0345`（`p03` 泛型语义）、反分支含未声明名/类型错误 `E0347`/`E0345`（`p04` 泛型语义）、值位缺 `else` 报 `E0345`；
   - 非法谓词与非法左操作数反例：`T is MyTrait`（`p06`）、`T is i32`、`T is String`、`T is Vec<i32>`、`T is UnknownPred`、非泛型值变量 `x is TrivialCopy`、具体类型 `i64 is TrivialCopy`、常量形参 `N is TrivialCopy`、顶层 `@spin if T is TrivialCopy`、常量初值位 `@spin if T is TrivialCopy` 均准确报 `E0344`；
   - 所有权精化正反例：
     - 正例：`T is TrivialCopy` 的 `then` 分支、`!(T is TrivialCopy)` 的 `else` 分支、`A && T is TrivialCopy` 的 `then` 分支内多次复制 `x: T`（`val a = x; val b = x`）与返回借用形参 `x` 零诊断；`T is SharedValue` 分支内共享复制 `val a = x; val b = x` 零诊断（`own x` 后再用仍报 `E0201`）；
     - 反例：反分支二次移动/隐式复制报 `E0201`/`E0211`；析取 `T is Send || T is TrivialCopy` 不精化仍报 `E0211`/`E0201`；单分支消费 `own x` 后汇合点外访问 `x` 准确报 `E0201`；`T is TrivialCopy` 分支内调用未约束方法或字段访问仍报 `E0339`。
2. **双后端差分（`E50` `jrt` ↔ `C99`）与死分支消除验证**：
   - 10 项谓词 × 13 典型类型矩阵（`i64`、`String`、`heap i64`、`gc Box`、`arena i64`、`handle(own) i64`、`Vec<i64>`、`InlineBuf<i64, 4>`、`raw i64`、`Phantom<i64>`、`[]i64`、`dyn Trait`、`fn(i64) -> i64`）在 `jrt` 字典 `predMask` 与 `C99` 单态化折叠双端运行比对返回掩码及所有权复制/析构行为 100% 等价；
   - 检查 `generateC99Program` 产出的 C99 源码：验证单态化具体函数体内**不含**未选中死分支代码与运行期条件分支；
   - `E48`（`test_rt_core.c`）与 `E49`（`layout.ts`）验证 64 位 `80B / offset 76` 与 32 位 `56B / offset 52` 静态断言与 `JN_PRED_MASK_*` 宏值。
3. **本批次 fuzz 种子规划（实施阶段执行，严禁修改全局 `docs/tests/fuzz_seeds.json`）**：
   - 本批次 `docs/orchestrator/batches/B-20261212-s3-spin-2/fuzz_seeds.json` 号段为 `[418049000, 418050000)`，当前 `allocations: []`；经核对全局 `docs/tests/fuzz_seeds.json` 无冲突，规划实施阶段领用种子 **`418049000`**（`phase: "IMPLEMENTING"`）跑 `node compiler/tools/fuzz.ts --n 3000 --seed 418049000 --show 0`。
4. **撤回变异锁规划（实施阶段 G4 在导出副本执行）**：
   - 变异 1：撤回 `ownership/flow.ts` 分支精化压栈 → 验证 `T is TrivialCopy` 多次使用正例转红（误报 `E0211`）；
   - 变异 2：将 `extractSpinPredRefinements` 析取 `||` 改为 `union` → 验证 `A || T is TrivialCopy` 反例转红（漏报 `E0211`）；
   - 变异 3：将 `computePredMask` 中 `GcTrace` 位翻错 → 验证 `E50` 双后端矩阵差分转红；
   - 变异 4：撤回 `decl_check/check.ts` 对 `T is MyTrait` 的 `E0344` 拦截 → 验证 `p06` 反例转红。

---

## 7. 影响面预测（`impact-predict`）

检索口径：`rg -n "@spin if.* is |T is " compiler/tests/ docs/tests/ library/ benchmarks/ --glob '*.jn' --glob '*.jni'`。
- `compiler/tests/spec_corpus/E0109/E0109-N23.jn` 将在实施阶段更新内容（内容变更文件不计入 `impact_scan` 同内容对比集合）；
- `docs/tests/2026-11-17_p30_spin_probes/p03`、`p04` 为第一类 `@spin if true`，基准与实施后均为零诊断（无变化）；
- `docs/tests/2026-11-17_p30_spin_probes/p18` 与 `library/archive/v2.0_std/str/fmt.jn` 在解析阶段已报 `E0105` 阻断语义（无变化）；
- 以下两份未改动探针预期发生变化：
  - `docs/tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn`：由 `E0109` 变为零诊断通过；
  - `docs/tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn`：由 `E0109` 变为 `E0344` + `E0339`。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn"
  ],
  "expected_other_change": [
    "docs/tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn"
  ]
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **历史探针 `p03`/`p04` 与第二类泛型双检的对应口径**
   - **依据**：`docs/tests/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn` 与 `p04_spin_if_unselected_branch_err_neg.jn` 为 `2026-11-17` 历史文件，源码写的是第一类常量条件 `@spin if true`。按已拍板并落地的 `R19 §2.2` 与 `P-30 v2` 拍板 3A，第一类未选中死分支在 `resolveModule` 前静态裁剪、零诊断通过（基线 `07fa31f20` 实测如此）。
   - **确认口径**：本单保持第一类 `@spin if true` 静态裁剪行为不变（不破坏原 `p03`/`p04` 历史文件结果），而在 `compiler/tests/sema/spin_if_tests.ts` 与 `compiler/tests/spec_corpus/` 中为第二类普通泛型 `@spin if T is <Pred>` 新增对应正反例，闭环值位置双分支类型不匹配（`E0345`，`p03` 语义）与双分支全检（`E0347`/`E0345`，`p04` 语义）。
2. **既有语料 `E0109-N23.jn` 与 `c99_abi_lower_tests.ts:1029` 的升级口径**
   - **依据**：`compiler/tests/spec_corpus/E0109/E0109-N23.jn` 原锁死 `T is TrivialCopy` 报 `E0109`（`S3-Spin-1`），`compiler/tests/lower/c99_abi_lower_tests.ts:1029-1041` 原用 `SpinExpr(form: "if")` 验证 `CLEANUP_UNSUPPORTED_EXPR`。
   - **确认口径**：随本单正式开放第二类普通泛型 `T is <Pred>`，将 `E0109-N23.jn` 替换为测试仍受 `E0109` 门禁的 `@spin for` 或 `const {}` 语料（同时新增第二类正反例语料），并将 `c99_abi_lower_tests.ts:1029` 改为用 `SpinExpr(form: "for")` 验证 `CLEANUP_UNSUPPORTED_EXPR` 并补充 `SpinExpr(form: "if")` 正常清理计划测试。
3. **严守车道 C 不改 `core/ast.ts` 下的控制流壳包装与 `ty_coverage.ts` 口径**
   - **依据**：交接单 §1 红线严禁触碰 `compiler/src/core/ast.ts`；`verify/ty_coverage.ts:39-44` 仅对值位置表达式要求非空 `ty`。
   - **确认口径**：在 `verify/decl_check/type_utils.ts` 新增薄包装 `exprShellOf(e)` 将 `SpinExpr(form === "if")` 统一拆为 `Shell`（`then` 臂 `scope: { kind: "outer" }` 防误建模式绑定），并使 `ty_coverage.ts` 仅跳过 `SpinExpr(form === "if").cond` 中 `IsTestExpr.target`（类型形参名，属类型位非值位），其余全部节点维持 100% `ty` 覆盖硬断言。
4. **连带修复 `gen.ts:6074` `dictCode` 补 `raw` 构造器与精化边界**
   - **依据**：`docs/rules/implementation_sop.md` §4.3 四项门槛 + 交接单 §2.2 / §4 #2（`E50` 矩阵要求覆盖 `RawPtr<i64>` / `raw i64`）。
   - **确认口径**：① `gen.ts:6074` `dictCode` 补上 `r.ctor === "raw"`（及 `jrt.ts:5914` 识别 `raw` 为 `"trivial"`）作为本单同触点小改动一并纳入；② 分支内谓词精化按交接单 §2.2 精确落在 `verify/borrow_cfg/` + `verify/ownership/` 对 `TrivialCopy`/`SharedValue`（含隐含 `NonView`）的拷贝分类精化，不在 `decl_check` 中向 Trait 方法/字段访问或 `<U: Send>` 等 `E0515` 约束放宽。

---

## 需留意事项（告知）

- `backend/js/gen.ts:6074` 基线 `dictCode` 遗漏 `TypeRef` 的 `raw` 构造器（仅支持 `heap`/`handle`/`borrow`/`gc`/`arena`），拟按 SOP §4.3 作为同触点小改动一并补齐以支撑 `E50` 13 类型矩阵中的 `raw i64`（`RawPtr<i64>`）。
- `backend/lower/gc_roots.ts:550` 基线 `exprMayHitSafepoint` 对 `SpinExpr` 恒返回 `false`，若未同步改为递归检查两分支会在含 GC 分配的泛型 `@spin if` 中漏判安全点；已纳入本单防线 FC-9 一并修正。
- 本机为 Linux `aarch64`（无 32 位 C 工具链，`MEMORY.md §5` 已记录），实施阶段 64 位原生 `E48`/`E49`/`E50` 全量验真，32 位 `jn_type_dict_t`（`56B` / `offsetof(pred_mask) == 52`）通过 `rt_core.h`/`test_rt_core.c` 静态断言与 `layout.ts` 32 位布局生成单测 + `--target-bits=32` 前端与 `jrt` 路径验证。

---

## 流程摩擦

无
