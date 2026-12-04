# T-20261112-formal-f1-fix2 任务日志：补强 `F1` 组合矩阵完备性、擦除点 `DropEff`、出口 `DropEff` 与 `T ! E` 对账

- **任务 ID：** `T-20261112-formal-f1-fix2`
- **执行方 / 汇报对象：** `antigravity` → `claude-acceptance`
- **分支与提交：** `formal`，基线 `e3f367ed`，实现提交 `f20c9ccf`
- **交接文档：** [`formal/docs/handoff/T-20261112-formal-f1-fix2.md`](../../handoff/T-20261112-formal-f1-fix2.md)
- **关联评审与结构要求：**
  - [`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../../tests/2026-11-12_f0_f3_independent_review.md) §3 Major-3、Minor m5
  - [`formal/docs/plan/layered_restructure_requirements.md`](../../plan/layered_restructure_requirements.md) §2～§3
- **状态：** 🔎 自检通过，待独立验收

---

## 0. 开工前预先锁定的第 2、3 项（及第 1 项）核心定理陈述

按交接文档第 10 行（“第 2、3 项的定理陈述先写进任务日志开头，再动手”）与 `AGENTS.md` 铁律 4，在修改 [`Predicates.lean`](../../../JennyCore/Predicates.lean) 前先锁定以下值级运行期语义签名与核心定理陈述（下列签名与提交态 [`Predicates.lean`](../../../JennyCore/Predicates.lean) 逐字对齐）：

### 0.1 统一值级析构语义骨架（供第 2、3 项共用，运行期不读取静态 `dropEff`）

```lean
inductive DVal where
  | moved
  | triv
  | prod (l r : DVal)
  | resOk (v : DVal)
  | resErr (e : DVal)
  | optNone
  | optSome (v : DVal)
  | structVal (hook : List Effect) (fields : DVal)
  | enumVal (hook : List Effect) (payload : DVal)
  | seqNil
  | seqCons (head tail : DVal)
  | ownedBox (inner : DVal)
  | gcBox (concreteTy : STy) (payload : DVal)
  | sharedBox (m : SharedMode) (concreteTy : STy) (payload : DVal)
  | erasedHeapDyn (concreteTy : STy) (payload : DVal)
  | erasedGcDyn (concreteTy : STy) (payload : DVal)
  | erasedHeapFn (envTy : STy) (envVal : DVal)
  | erasedGcFn (envTy : STy) (envVal : DVal)
  deriving DecidableEq, Repr, Inhabited

-- ValTyped : DVal → STy → Prop             （良型关系归纳定义，不读取静态 dropEff）
-- execValDrop : DVal → List Effect         （词法拥有者析构：递归跑内联/独占成员与钩子，跳过 .moved 与 .optNone）
-- execCarrierDestroy : DVal → List Effect  （擦除/GC/shared 载体对象最终销毁：跑载体内部真实载荷/环境值的 execValDrop）
```

### 0.2 第 2 项定理陈述（擦除点 / 释放点不可追踪构造的 `DropEff` 健全性与未收费反例）

```lean
def constructSourceTy : Construct → STy
  | .newGc t | .newShared _ t | .eraseHeapDyn t | .eraseGcDyn t => t
  | .newHeapFn env | .newGcFn env => env

def mkConstructVal : Construct → DVal → DVal
  | .newGc t, v => .gcBox t v
  | .newShared m t, v => .sharedBox m t v
  | .eraseHeapDyn t, v => .erasedHeapDyn t v
  | .eraseGcDyn t, v => .erasedGcDyn t v
  | .newHeapFn env, v => .erasedHeapFn env v
  | .newGcFn env, v => .erasedGcFn env v

theorem erased_construct_dropEff_sound
    (c : Construct) (v : DVal) (hv : ValTyped v (constructSourceTy c)) :
    ValTyped (mkConstructVal c v) (erasedCarrier c) ∧
    dropEff (erasedCarrier c) = [] ∧
    (∀ e, e ∈ execCarrierDestroy (mkConstructVal c v) →
      e ∈ constructDrop c ++ dropEff (erasedCarrier c))

def unchargedCarrierBound (c : Construct) : List Effect :=
  dropEff (erasedCarrier c)

theorem erased_construct_uncharged_unsound :
    ∃ (c : Construct) (v : DVal) (e : Effect),
      ValTyped v (constructSourceTy c) ∧
      ValTyped (mkConstructVal c v) (erasedCarrier c) ∧
      e ∈ execCarrierDestroy (mkConstructVal c v) ∧
      e ∉ unchargedCarrierBound c
```

### 0.3 第 3 项定理陈述（值级递归析构与六类受控出口 `DropEff` 健全性）

```lean
inductive CtrlExit where
  | blockEnd
  | ret (retSlot : Option Nat)
  | question (scrut : DVal)
  | raise (errSlot : Option Nat)
  | overwrite (slot : Nat)
  | explicitDrop (slot : Nat)
  deriving DecidableEq, Repr

theorem val_dropEff_sound {v : DVal} {τ : STy} (ht : ValTyped v τ) :
    ∀ e, e ∈ execValDrop v → e ∈ dropEff τ

theorem ctrl_exit_dropEff_sound
    (x : CtrlExit) {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    ∀ e, e ∈ execCtrlExit x frame → e ∈ staticScopeDropEff Γ

theorem explicitDrop_then_blockEnd_sound
    (slot : Nat) {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    ∀ e, e ∈ (execCtrlExit (.explicitDrop slot) frame ++
              execCtrlExit .blockEnd (moveAt frame slot)) →
      e ∈ staticScopeDropEff Γ

-- 同时保留总体计划锚点名 `dropEff_monotone_sound`，定义为上述三条值级健全性定理的合取。
```

> **故障与取消展开边界说明（不写 `[] = []` 定理）：**
> 按 [`P-20` §3.4](../../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)“不计入”条款与交接文档第 21 行，故障（[`core/04`](../../../../docs/design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §7）与纤程取消（[`next/02`](../../../../docs/design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §1.4）展开路径、守卫归还点的延迟析构（主柄析构点已计入）、域结束工作集（持有者已计入）属于语言规范层面的**模块记账豁免约定**（程序级能力集仍受根包依赖边授予约束，但不在单个函数局部账目中按“随时可能故障展开”重复计入）。因此删除原 `faultUnwindAccount := []` 与同义反复定理 `fault_unwind_not_in_account` / `guard_return_not_recounted`，转为代码模块注释与本节显式边界说明。

### 0.4 第 1 项定理陈述（独立 `ForbiddenAt` / `Forbidden`、组合矩阵完备性、代入展开交换保持与诊断码精确性）

```lean
theorem checkNF_complete_no_forbidden (phase : CheckPhase) (t : STy)
    (hok : checkNF phase t = none) :
    ¬ ∃ s, Subterm s t ∧ Forbidden s

theorem checkNF_nf_complete (phase : CheckPhase) (t : STy)
    (_hAf : aliasFree t = true) (_hPf : paramFree t = true)
    (hok : checkNF phase t = none) :
    ¬ ∃ s, Subterm s t ∧ Forbidden s

theorem check_subst_unfold_complete
    (env : AliasEnv) (hEnv : envOk env) (phase : CheckPhase)
    (σ : Nat → STy) (τ : STy)
    (hok : check phase env (subst σ τ) = none) :
    checkNF phase (subst (fun i => unfold env (σ i)) (unfold env τ)) = none ∧
    (¬ ∃ s, Subterm s (unfold env (subst σ τ)) ∧ Forbidden s) ∧
    (¬ ∃ s, Subterm s (subst (fun i => unfold env (σ i)) (unfold env τ)) ∧ Forbidden s)

theorem checkNF_diag_exact (phase : CheckPhase) (t : STy) (d : PDiag)
    (hf : ForbiddenAt phase t d) :
    checkNF phase t = some d

theorem checkNF_eq_none_iff_no_forbidden (phase : CheckPhase) (t : STy) :
    checkNF phase t = none ↔ ¬ ∃ s, Subterm s t ∧ Forbidden s
```

---

## 1. G0 基线实测

- 基线提交：`e3f367ed`（`formal` 分支）
- 工作区保护核查：`jenny.code-workspace` 有用户既有未提交改动，全流程不触碰、不暂存
- 基线 `cd formal && lake build`：退出码 `0`（23 jobs，无 warning）
- 基线 `cd formal && lake exe jenny_proto`：退出码 `0`，`F0 17/17 AND F1 64/64 F2 29/29 F3 74/74 PROBES PASSED`

---

## 2. G1 同类根因修复登记表（实施 SOP §4.1）

| 评审发现 | 根因分类 | 同类路径盘点 | 修复方案 | 修复性质 |
| :--- | :--- | :--- | :--- | :---: |
| Major-3.1：`alias_subst_commutes_combination_check` 仅是 `congrArg` | 缺少独立于检查器实现的声明式禁止形态规约与子项完备性证明 | `optOuter`（可空冗余/嵌套/禁挂）、`cell`（17 个引用构造器分支 × 7 类直接内层）、`shared(atomic)` 非标量分支、泛型代入+别名展开全链路 | 保留交换律，独立定义 `Subterm`、`ForbiddenAt`（96 条归纳规则逐条附规范出处，零调用 `checkNF` / `optOuter` / `cell`）与 `Forbidden`，证明完备性 `checkNF_complete_no_forbidden` / `checkNF_nf_complete`、双向等价 `checkNF_eq_none_iff_no_forbidden`、代入展开完备性 `check_subst_unfold_complete` 与诊断精确性 `checkNF_diag_exact`；同步补齐 `opt .dyn => E0302`（`next/00` §1.7）与 `.alias1` 子项递归 | **根本** |
| Major-3.2：`runtimeDrop` 直接定义为 `constructDrop` | 擦除点模型无运行期载体值与动态析构语义，结论退化为 `A ⊆ A ++ B` | `newGc`、`newShared`、`eraseHeapDyn`、`eraseGcDyn`、`newHeapFn`、`newGcFn` 共 6 类不可追踪释放点构造 | 引入携带真实具体类型与载荷/环境 `DVal` 的运行期载体（`gcBox`、`sharedBox`、`erasedHeapDyn`、`erasedGcDyn`、`erasedHeapFn`、`erasedGcFn`）及不读取静态 `dropEff` 的 `execCarrierDestroy`，由 `val_dropEff_sound` 证明 `erased_construct_dropEff_sound`，并证未收费反例 `erased_construct_uncharged_unsound` | **根本** |
| Major-3.3：`runDropMasked` 基于静态 `dropEff`，`ctrlMask` 六出口同构，`fault_unwind` 为 `[] = []` | 作用域出口模型缺少值级递归析构与局部帧状态，六种出口无语义区分 | `blockEnd`、`ret`、`question`、`raise`、`overwrite`、`explicitDrop` 六出口及部分移走元组/`null` 可空/`ok`·`err` 分支/显式 `drop` 后块尾 | 定义 `DVal`、`ValTyped`、`FrameTyped`、`execValDrop` 与六分支行为各异的 `execCtrlExit`，证明 `val_dropEff_sound`、`ctrl_exit_dropEff_sound`、`explicitDrop_then_blockEnd_sound` 与 `dropEff_monotone_sound`；删除空洞 `fault_unwind_not_in_account` / `guard_return_not_recounted`，转为显式边界文档 | **根本** |
| Minor m5：`STy` 缺 `T ! E`，缺与 `predicates.ts` 逐格对账表 | 类型语法覆盖漏掉 `TypeResult`，对账只记了零散差异 | `STy` 全部 41 个构造器 × 8 个谓词（`Predicates.lean` 与 `ArenaBrand.arenaStorableP07` 最小适配） | 给 `STy` 增加 `result (ok err : STy)`，补齐全部谓词、组合矩阵、`dropEff` 与归纳证明（含 `ArenaBrand.lean` 11 行最小编译适配），并在 §5 产出完整 `41 × 8` 对账真值表与差异汇总表 | **根本** |

---

## 3. G3 提交态构建、探针与公理审计实测

### 3.1 涉及文件与 `ArenaBrand.lean` 最小适配说明

- [`formal/JennyCore/Predicates.lean`](../../../JennyCore/Predicates.lean)：完成第 1～4 项补强，新增 7 条可执行探针（`opt dyn = E0302`、`result i64 str isView and !Send`、`result i64 lit ArenaStorable and Send`、`result handle i64 = E0304`、`carrier destroy runs erased struct hook`、`ctrlExit ret moves returned slot`、`ctrlExit question ok skips frame drop`），`F1` 探针数由 `64` 增至 `71`。
- [`formal/JennyCore/ArenaBrand.lean`](../../../JennyCore/ArenaBrand.lean)（按交接文档“不做什么”第 1 条，仅做第 4 项新增 `STy.result` 所需的最小编译适配，共 `+11` 行）：
  - 第 200 行：`arenaStorableP07` 增加 `| .result a b => arenaStorableP07 a && arenaStorableP07 b`；
  - 第 227～236 行：`arenaStorableP07_implies_trivialCopy` 增加 `| result _ _ iha ihb =>` 分支（与 `prod` 分支同构）。
- [`formal/README.md`](../../../README.md)：同步 `Predicates.lean` 摘要、`F1` 探针计数 `71` 与 `#print axioms` 审计清单。
- [`formal/Main.lean`](../../../Main.lean)：本身通过 `{f1Probes.length}` 动态统计探针数，无需改动即输出 `F1 71/71`。

### 3.2 编译、探针与关键字扫描实测

- `cd formal && lake build`：退出码 `0`（`Build completed successfully (23 jobs).`，0 warning）。
- `cd formal && lake exe jenny_proto`：退出码 `0`，输出：
  `F0 17/17 AND F1 71/71 F2 29/29 F3 74/74 PROBES PASSED`。
- 禁用关键字扫描（`sorry`、`admit`、`axiom`、`unsafe`、`native_decide`、`implemented_by`、`extern`、`opaque`、`partial def`）：`Predicates.lean` 与 `ArenaBrand.lean` 命中 `0` 处。

### 3.3 `#print axioms` 实测结果

对 `JennyCore.Predicates` 全部 **43** 条公开 `theorem` 及 `ArenaBrand.arenaStorableP07_implies_trivialCopy` 执行 `lake env lean` 审计，退出码 `0`，仅出现 Lean 4 标准基础公理（`propext`、`Classical.choice`、`Quot.sound`），无 `sorryAx`、无 `ofReduceBool`、无自定义公理。核心定理摘要如下：

| 定理 | 依赖公理 |
| :--- | :--- |
| `JennyCore.Predicates.k2_implications_sound` | `[propext]` |
| `JennyCore.Predicates.alias_subst_commutes_combination_check` | `[propext]` |
| `JennyCore.Predicates.checkNF_complete_no_forbidden` | `[propext, Classical.choice, Quot.sound]` |
| `JennyCore.Predicates.checkNF_nf_complete` | `[propext, Classical.choice, Quot.sound]` |
| `JennyCore.Predicates.check_subst_unfold_complete` | `[propext, Classical.choice, Quot.sound]` |
| `JennyCore.Predicates.checkNF_diag_exact` | `[propext, Classical.choice, Quot.sound]` |
| `JennyCore.Predicates.checkNF_some_has_forbidden` | `[propext, Classical.choice, Quot.sound]` |
| `JennyCore.Predicates.checkNF_eq_none_iff_no_forbidden` | `[propext, Classical.choice, Quot.sound]` |
| `JennyCore.Predicates.val_dropEff_sound` | `[propext]` |
| `JennyCore.Predicates.ctrl_exit_dropEff_sound` | `[propext]` |
| `JennyCore.Predicates.explicitDrop_then_blockEnd_sound` | `[propext]` |
| `JennyCore.Predicates.dropEff_monotone_sound` | `[propext]` |
| `JennyCore.Predicates.erased_construct_dropEff_sound` | `[propext]` |
| `JennyCore.Predicates.erased_construct_uncharged_unsound` | `[propext]` |
| `JennyCore.Predicates.f1Probes_ok` | `[propext]` |
| `JennyCore.ArenaBrand.arenaStorableP07_implies_trivialCopy` | `[propext]` |

---

## 4. G4 独立导出副本干净构建与两项撤回变异实测

将实现提交 `f20c9ccf` 通过 `git archive --format=zip HEAD` 导出至独立临时目录 `%TEMP%\jenny_f1_fix2_g4`（不动主工作区任何文件，测完已彻底删除）：

1. **干净全量构建与探针实测：**
   - `lake build`（23 个作业从零全量编译）：退出码 `0`，无 warning；
   - `lake exe jenny_proto`：退出码 `0`，`F0 17/17 AND F1 71/71 F2 29/29 F3 74/74 PROBES PASSED`。
2. **撤回变异 1（删除 `checkNF` 组合矩阵禁止规则）：**
   - **变异 1a（外层可空冗余规则）：** 在 `optOuter` 中把 `| .handle _ => some .E0301` 改为 `| .handle _ => none` → `lake build` **编译失败**（退出码 `1`），首个失败定理为 **`checkNF_complete_no_forbidden`**（`JennyCore/Predicates.lean:1520:42: Tactic rfl failed`），同时 **`checkNF_diag_exact`**（`:1645:40`）、`checkNF_some_has_forbidden`（`:1733:35`）与 `f1Probes_ok`（`:2756`）一并编译失败。
   - **变异 1b（引用构造器直接嵌套规则）：** 在 `cell` 中把 `| .ref => some nest` 改为 `| .ref => none` → `lake build` **编译失败**（退出码 `1`），首个失败定理同样为 **`checkNF_complete_no_forbidden`**（`JennyCore/Predicates.lean:1536:70: unsolved goals`），同时 **`checkNF_diag_exact`** 一并编译失败。
3. **撤回变异 2（把构造点前移收费置空）：**
   - 将 `constructDrop` 改为 `| _ => []` → `lake build` **编译失败**（退出码 `1`），失败定理为 **`erased_construct_dropEff_sound`**（`JennyCore/Predicates.lean:2302, 2306, 2310, 2314, 2318, 2322: Application type mismatch`，6 个 `Construct` 分支全部被证伪），同时 `f1Probes_ok`（`:2753, :2755`）一并失败。

---

## 5. 第 5 项：`STy` 全构造器 × 八谓词与 `compiler/src/verify/predicates.ts` 逐格对账表

> **只读对账说明：** 本节只读核对 [`formal/JennyCore/Predicates.lean`](../../../JennyCore/Predicates.lean)（L87–230）与 [`compiler/src/verify/predicates.ts`](../../../../compiler/src/verify/predicates.ts)（L248–563），未修改 `compiler/` 下任何文件。
>
> **缩写约定：**
> - 八谓词列简写：`V` = `isView`，`T` = `treeOnly`，`D` = `domainBound`，`G` = `mayContainStrongGc`，`N` = `needsDrop`，`A` = `arenaStorable`，`Se` = `send`，`Sy` = `sync`。
> - `Predicates.lean` 为二值 `Bool`（`T` = `true`，`F` = `false`）；`predicates.ts` 为三值 `PredAnswer`（`Y` = `"yes"`，`N` = `"no"`，`DEF` = `"deferred"`，`or(u)` / `and(u)` 表示 `orAny` / `andAll` 递归）。
> - 凡存在语义差异或口径边界的单元格以 **`⚠️`** 标出，并在 §5.2 逐项汇总登记给用户。

### 5.1 全量 `41 × 8` 对账主表

| # | `STy` 构造器 | 对应表面语法 / `TypeExpr` | `V` (`isView`) | `T` (`treeOnly`) | `D` (`domainBound`) | `G` (`mayContainStrongGc`) | `N` (`needsDrop`) | `A` (`arenaStorable`) | `Se` (`send`) | `Sy` (`sync`) |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `scalar k` | `TypeName` (`SCALARS`) | `F` / `N` (L307) | `F` / `N` (L340) | `F` / `N` (L375) | `F` / `N` (L407) | `F` / `N` (L439) | `T` / `Y` (L471) | `T` / `Y` (L507) | `T` / `Y` (L548) |
| 2 | `lit` | `TypeName("literal")` | `F` / `N` (L307) | `F` / `N` (L340) | `F` / `N` (L375) | `F` / `N` (L407) | `F` / `N` (L439) | `T` / `Y` (L471) | `T` / `Y` (L507) | `T` / `Y` (L548) |
| 3 | `unit` | 空积 `()` (`TypeTuple([])`) / `"void"` | `F` / `N` (L298,307) | `F` / `N` (L328,340) | `F` / `N` (L358,375) | `F` / `N` (L392,407) | `F` / `N` (L424,439) | ⚠️ `T` / `()`=`Y`(L457),`"void"`=`N`(L472) | `T` / `Y` (L490,507) | `T` / `Y` (L531,548) |
| 4 | `str` | `TypeName("str")` | `T` / `Y` (L305) | `F` / `N` (L340) | `F` / `N` (L375) | `F` / `N` (L407) | `F` / `N` (L439) | `F` / `N` (L472) | `F` / `N` (L508) | `F` / `N` (L549) |
| 5 | `string` | `TypeName("String")` | `F` / `N` (L307) | `F` / `N` (L340) | `F` / `N` (L375) | `F` / `N` (L407) | `T` / `Y` (L440) | `F` / `N` (L472) | `T` / `Y` (L507) | `T` / `Y` (L548) |
| 6 | `slice t` | `TypeSlice(t)` (`[]T`) | `T` / `Y` (L295) | `T(t)` / `T(t)` (L324) | `D(t)` / `D(t)` (L354) | `G(t)` / `G(t)` (L388) | `F` / `N` (L420) | `F` / `N` (L454) | `F` / `N` (L487) | `F` / `N` (L528) |
| 7 | `opt t` | `TypeNullable(t)` (`T?`) | `V(t)` / `V(t)` (L296) | `T(t)` / `T(t)` (L326) | `D(t)` / `D(t)` (L356) | `G(t)` / `G(t)` (L390) | `N(t)` / `N(t)` (L422) | `A(t)` / `A(t)` (L455) | `Se(t)` / `Se(t)` (L488) | `Sy(t)` / `Sy(t)` (L529) |
| 8 | `prod a b` | `TypeTuple([a, b])` | `V(a)\|\|V(b)` / `or` (L298) | `T(a)\|\|T(b)` / `or` (L328) | `D(a)\|\|D(b)` / `or` (L358) | `G(a)\|\|G(b)` / `or` (L392) | `N(a)\|\|N(b)` / `or` (L424) | `A(a)&&A(b)` / `and` (L457) | `Se(a)&&Se(b)` / `and` (L490) | `Sy(a)&&Sy(b)` / `and` (L531) |
| 9 | `result ok err` | `TypeResult` (`T ! E`) | `V(ok)\|\|V(err)` / `or` (L299) | `T(ok)\|\|T(err)` / `or` (L329) | `D(ok)\|\|D(err)` / `or` (L359) | `G(ok)\|\|G(err)` / `or` (L393) | `N(ok)\|\|N(err)` / `or` (L425) | `A(ok)&&A(err)` / `and` (L458) | `Se(ok)&&Se(err)` / `and` (L491) | `Sy(ok)&&Sy(err)` / `and` (L532) |
| 10 | `struct hk f` | `TypeName` (`StructDecl`) | `V(f)` / `fold or` (L317) | `T(f)` / `fold or` (L347) | `D(f)` / `fold or` (L381) | `G(f)` / `fold or` (L413) | `!hk.empty\|\|N(f)` / `userDrop?Y:fold or` (L446–447) | `hk.empty&&A(f)` / `userDrop?N:fold and` (L479–480) | `Se(f)` / `fold and` (L521) | `Sy(f)` / `fold and` (L560) |
| 11 | `enum hk f` | `TypeName` (`EnumDecl` / `ErrorDecl`) | `V(f)` / `fold or` (L317) | `T(f)` / `fold or` (L347) | `D(f)` / `fold or` (L381) | `G(f)` / `fold or` (L413) | `!hk.empty\|\|N(f)` / `userDrop?Y:fold or` (L446–447) | `hk.empty&&A(f)` / `userDrop?N:fold and` (L479–480) | ⚠️ `Se(f)` / `ErrorDecl`恒`Y`(L520),`Enum`=`fold and`(L521) | `Sy(f)` / `fold and` (L560) |
| 12 | `array t` | `TypeArray(t)` (`[N]T`) | `V(t)` / `V(t)` (L297) | `T(t)` / `T(t)` (L327) | `D(t)` / `D(t)` (L357) | `G(t)` / `G(t)` (L391) | `N(t)` / `N(t)` (L423) | `A(t)` / `A(t)` (L456) | `Se(t)` / `Se(t)` (L489) | `Sy(t)` / `Sy(t)` (L530) |
| 13 | `vec t` | `TypeName("Vec", [t])` | ⚠️ `F` / `V(t)` (L314–315) | `T(t)` / `T(t)` (L343–345) | `D(t)` / `D(t)` (L377–379) | `G(t)` / `G(t)` (L409–411) | `T` / `Y` (L443–444) | `A(t)` / `A(t)` (L475) | `Se(t)` / `Se(t)` (L516–517) | `Sy(t)` / `Sy(t)` (L557–558) |
| 14 | `heap t` | `TypeRef("heap", t)`（非擦除规范形） | `F` / `N` (L301) | ⚠️ `T(t)` / `isErased?N:T(t)` (L333–334) | `D(t)` / `isErased?Y:D(t)` (L366) | `G(t)` / `isErased?Y:G(t)` (L398) | `T` / `Y` (L429) | `F` / `N` (L465) | `Se(t)` / `isErased?N:Se(t)` (L495) | `Sy(t)` / `isErased?N:Sy(t)` (L536) |
| 15 | `heapOpt t` | `TypeNullable(TypeRef("heap", t))` | `F` / `N` (L296,301) | ⚠️ `T(t)` / `isErased?N:T(t)` (L326,333) | `D(t)` / `isErased?Y:D(t)` (L356,366) | `G(t)` / `isErased?Y:G(t)` (L390,398) | `T` / `Y` (L422,429) | `F` / `N` (L455,465) | `Se(t)` / `isErased?N:Se(t)` (L488,495) | `Sy(t)` / `isErased?N:Sy(t)` (L529,536) |
| 16 | `handleOwn t` | `handle(own) T`（`P-20` §4 待拆） | `F` / `N` (L301) | ⚠️ `F` / 未拆 `T(t)` (L334) | `T` / `Y` (L363) | `F` / `N` (L400) | ⚠️ `T` / 未拆 `N` (L432) | ⚠️ `F` / 未拆 `Y` (L463) | `F` / `N` (L496) | `F` / `N` (L537) |
| 17 | `handleOwnOpt t` | `handle(own)? T`（`P-20` §4 待拆） | `F` / `N` (L296,301) | ⚠️ `F` / 未拆 `T(t)` (L326,334) | `T` / `Y` (L356,363) | `F` / `N` (L390,400) | ⚠️ `T` / 未拆 `N` (L422,432) | ⚠️ `F` / 未拆 `Y` (L455,463) | `F` / `N` (L488,496) | `F` / `N` (L529,537) |
| 18 | `handle t` | `TypeRef("handle", t)`（弱句柄） | `F` / `N` (L301) | ⚠️ `F` / `T(t)` (L334) | `T` / `Y` (L363) | `F` / `N` (L400) | `F` / `N` (L432) | `T` / `Y` (L463) | `F` / `N` (L496) | `F` / `N` (L537) |
| 19 | `borrow t` | `TypeRef("borrow", [], t)` | `F` / `N` (L301) | `T` / `Y` (L332) | `T` / `Y` (L363) | `F` / `N` (L400) | `T` / `Y` (L431) | `F` / `N` (L465) | `F` / `N` (L496) | `F` / `N` (L537) |
| 20 | `borrowMut t` | `TypeRef("borrow", ["mut"], t)` | `F` / `N` (L301) | `T` / `Y` (L332) | `T` / `Y` (L363) | `F` / `N` (L400) | `T` / `Y` (L431) | `F` / `N` (L465) | `F` / `N` (L496) | `F` / `N` (L537) |
| 21 | `arena t` | `TypeRef("arena", [], t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `T` / `Y` (L363) | `F` / `N` (L400) | `F` / `N` (L432) | ⚠️ `T` / `isErased?N:Y` (L462) | `F` / `N` (L496) | `F` / `N` (L537) |
| 22 | `arenaMut t` | `TypeRef("arena", ["mut"], t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `T` / `Y` (L363) | `F` / `N` (L400) | `F` / `N` (L432) | ⚠️ `T` / `isErased?N:Y` (L462) | `F` / `N` (L496) | `F` / `N` (L537) |
| 23 | `arenaBrand t` | `TypeRef("arena", ["'a",...], t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `T` / `Y` (L363) | `F` / `N` (L400) | `F` / `N` (L432) | ⚠️ `T` / `isErased?N:Y` (L462) | `F` / `N` (L496) | `F` / `N` (L537) |
| 24 | `arenaStr` | `TypeRef("arena", TypeName("str"))` | `F` / `N` (L301) | `F` / `N` (L334,340) | `T` / `Y` (L363) | `F` / `N` (L400) | `F` / `N` (L432) | `T` / `Y` (L462) | `F` / `N` (L496) | `F` / `N` (L537) |
| 25 | `bumpArena` | `TypeName("BumpArena")` | `F` / `N` (L312) | `F` / `N` (L342) | `T` / `Y` (L373) | `F` / `N` (L408) | `T` / `Y` (L441) | `F` / `N` (L473) | `F` / `N` (L511) | `F` / `N` (L552) |
| 26 | `gc t` | `TypeRef("gc", [], t)`（非擦除规范形） | `F` / `N` (L301) | ⚠️ `T(t)` / `isErased?N:T(t)` (L333–334) | `T` / `Y` (L363) | `T` / `Y` (L397) | `T` / `Y` (L430) | `F` / `N` (L464) | `F` / `N` (L496) | `F` / `N` (L537) |
| 27 | `gcOpt t` | `TypeNullable(TypeRef("gc", [], t))` | `F` / `N` (L296,301) | ⚠️ `T(t)` / `isErased?N:T(t)` (L326,333) | `T` / `Y` (L356,363) | `T` / `Y` (L390,397) | `T` / `Y` (L422,430) | `F` / `N` (L455,464) | `F` / `N` (L488,496) | `F` / `N` (L529,537) |
| 28 | `gcWeak t` | `TypeRef("gc", ["weak"], t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `T` / `Y` (L363) | `F` / `N` (L397) | `F` / `N` (L430) | ⚠️ `T` / `isErased?N:Y` (L464) | `F` / `N` (L496) | `F` / `N` (L537) |
| 29 | `dyn` | `TypeDyn` (`dyn P`) | `T` / `Y` (L295) | `T` / `Y` (L325) | `T` / `Y` (L355) | `T` / `Y` (L389) | `F` / `N` (L420) | `F` / `N` (L454) | `F` / `N` (L487) | `F` / `N` (L528) |
| 30 | `fnTy` | `TypeFn` (`fn(...) -> R`) | `T` / `Y` (L295) | `T` / `Y` (L325) | `T` / `Y` (L355) | `T` / `Y` (L389) | `T` / `Y` (L421) | `F` / `N` (L454) | `F` / `N` (L487) | `F` / `N` (L528) |
| 31 | `heapDyn` | `TypeRef("heap", TypeDyn)` | `F` / `N` (L301) | `F` / `N` (L333) | `T` / `Y` (L366) | `T` / `Y` (L398) | `T` / `Y` (L429) | `F` / `N` (L465) | `F` / `N` (L495) | `F` / `N` (L536) |
| 32 | `heapFn` | `TypeRef("heap", TypeFn)` | `F` / `N` (L301) | `F` / `N` (L333) | `T` / `Y` (L366) | `T` / `Y` (L398) | `T` / `Y` (L429) | `F` / `N` (L465) | `F` / `N` (L495) | `F` / `N` (L536) |
| 33 | `gcDyn` | `TypeRef("gc", TypeDyn)` | `F` / `N` (L301) | `F` / `N` (L333) | `T` / `Y` (L363) | `T` / `Y` (L397) | `T` / `Y` (L430) | `F` / `N` (L464) | `F` / `N` (L496) | `F` / `N` (L537) |
| 34 | `gcFn` | `TypeRef("gc", TypeFn)` | `F` / `N` (L301) | `F` / `N` (L333) | `T` / `Y` (L363) | `T` / `Y` (L397) | `T` / `Y` (L430) | `F` / `N` (L464) | `F` / `N` (L496) | `F` / `N` (L537) |
| 35 | `raw t` | `TypeRef("raw", t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `F` / `N` (L365) | `F` / `N` (L400) | `F` / `N` (L432) | `F` / `N` (L465) | `F` / `N` (L496) | `F` / `N` (L537) |
| 36 | `shared m t` | `TypeRef("shared", [m], t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `F` / `N` (L364) | `G(t)` / `G(t)` (L399) | `T` / `Y` (L429) | `F` / `N` (L465) | ⚠️ `atomic`=`isScalar(t)` vs `Y`(L499); `mutex`=`Se(t)`(L500); `ro`/`rw`=`Se&&Sy`(L500) | ⚠️ `atomic`=`isScalar(t)` vs `Y`(L540); `mutex`=`Se(t)`(L541); `ro`/`rw`=`Se&&Sy`(L541) |
| 37 | `sharedWeak m t` | `TypeRef("shared", [m,"weak"], t)` | `F` / `N` (L301) | `T(t)` / `isErased?N:T(t)` (L333–334) | `F` / `N` (L364) | `G(t)` / `G(t)` (L399) | `T` / `Y` (L429) | `F` / `N` (L465) | ⚠️ `atomic`=`isScalar(t)` vs `Y`(L499); `mutex`=`Se(t)`(L500); `ro`/`rw`=`Se&&Sy`(L500) | ⚠️ `atomic`=`isScalar(t)` vs `Y`(L540); `mutex`=`Se(t)`(L541); `ro`/`rw`=`Se&&Sy`(L541) |
| 38 | `fiber` | `TypeName("Fiber", [T])` | `T` / `Y` (L306) | `T` / `Y` (L339) | `T` / `Y` (L372) | `F` / `N` (L406) | `T` / `Y` (L438) | `F` / `N` (L473) | `F` / `N` (L510) | `F` / `N` (L551) |
| 39 | `param i` | 无约束类型形参 `T` (`paramAnswer`) | ⚠️ `F` / `DEF` (L267) | ⚠️ `F` / `DEF` (L270) | ⚠️ `F` / `DEF` (L272) | ⚠️ `F` / `DEF` (L277) | `T` / `Y` (L279) | ⚠️ `F` / `DEF` (L275) | `F` / `N` (L281) | `F` / `N` (L283) |
| 40 | `alias0 id` | 零元 `type A = Target` | ⚠️ 未展开 `F` / 在线展开 `fold` (L231–236,248) | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` |
| 41 | `alias1 id arg` | 泛型 `type A<T> = Target` | ⚠️ 未展开 `F` / 在线展开 `fold` (L231–236,248) | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` | ⚠️ 未展开 `F` / 在线展开 `fold` |

### 5.2 不一致格与建模边界汇总（登记供用户与主线 `S2.2-0` 参考）

| 编号 | 涉及构造器 × 谓词 | `Predicates.lean` | `compiler/src/verify/predicates.ts` | 原因与主线跟进建议 |
| :---: | :--- | :--- | :--- | :--- |
| D-1 | `handleOwn` / `handleOwnOpt` × `treeOnly`、`needsDrop`、`arenaStorable` | `treeOnly = false`，`needsDrop = true`，`arenaStorable = false`（按已拍板 `P-20` §4） | 单一未拆分的 `case "handle"`：`treeOnly(t.inner)`（L334）、`needsDrop = NO`（L432）、`arenaStorable = YES`（L463） | 编译器尚未实施 `S2.2-0`（`handle(own)` 与弱 `handle` 拆分）；`S2.2-0` 落地时需拆出 `handle(own)` 行 |
| D-2 | `handle t`（弱句柄）× `treeOnly` | `false`（`P-20` §4 / `P20-R7`：弱句柄值是 `(idx, gen)` 索引，载荷 `TreeOnly` 改由 `new handle` 报 `E0335`） | `return treeOnly(ctx, t.inner)`（L334，`TypeRef` 默认分支） | 规范 `P-20` 已切断 `handle` 的 `TreeOnly` 结构传染；`S2.2-0` 更新 `predicates.ts:334` 时建议同步对 `t.ctor === "handle"` 返回 `NO` |
| D-3 | `vec t`（`Vec<T>`）× `isView` | `false`（L92；`Vec<T>` 为独占堆缓冲值而非视图） | `orAny(lastArgs.map(isView))`（L314–315，把 `WHITE_BOX` 与 `STRUCTURAL_BUILTIN` 合并处理） | 对良构 `Vec<T>` 两者等价（`Vec<str>` 已由元素检查报 `E0203`）；对病态输入 `Vec<str>`，`predicates.ts` 会算出 `isView = YES` |
| D-4 | `shared .atomic t` / `sharedWeak .atomic t` × `send`、`sync` | `isScalar t`（L209, L226） | `if (m === "atomic") return YES`（L499, L540，不看 `t`） | 对良构类型等价；对病态输入如 `shared(atomic) borrow i64`，`predicates.ts` 返回 `send = YES`，会破坏无前提的 `treeOnly τ → ¬send τ`，故 Lean 端保留 `isScalar t` 门卫（并在组合矩阵记为 `.gapAtomicScalar`） |
| D-5 | `enum`（对应 `ErrorDecl`）× `send` | `send f`（L208，按变体载荷结构合取） | 若 `en.kind === "ErrorDecl"` 直接返回 `YES`（L520），否则 `foldNamed(..., send, andAll)`（L521） | 规范要求错误类型载荷本身须满足约束（由声明检查另行把关），对良构 `ErrorDecl` 两者一致 |
| D-6 | `unit` × `arenaStorable` | `true`（L179，兼作无字段 `struct`/`enum` 的空积基例） | 空元组 `TypeTuple([])` 为 `YES`（L457），但具名 `"void"` 为 `NO`（L472） | `STy.unit` 在 Lean 中代表值位置的单位积 / 空字段列表（对齐 `TypeTuple([])`），不代表函数无返回值的 `"void"` |
| D-7 | `param i`、`alias0`、`alias1`、非规范擦除对（如 `.heap .dyn`、`.arena .dyn`） | 二值 `Bool`，谓词在 `subst` + `unfold` 后求值；擦除载体用专门构造器 `.heapDyn` / `.heapFn` / `.gcDyn` / `.gcFn` | 三值 `PredAnswer`（无约束 `T` 在前五谓词上返 `DEF`，L263–285；`foldNamed` 在线展开单目标 `typeAlias`，L231–236；`isErased(t)` 动态识别内层 `dyn`/`fn`，L333,462,464） | 架构分层差异：Lean 先经 `subst` + `unfold` 归一化为地面 `STy` 再判谓词；规范形 `.heapDyn`/`.gcDyn` 与 `predicates.ts` 完全一致 |
| 附记 | `next/00` §1.7.1 行文细微不一致（组合矩阵，非 `predicates.ts`） | `cell` 对 `arenaMut` + 视图内层返回 `E0203`（按 `next/00` §1.7.1 第 163 行总则，与 `type_wellformed.ts:91` 一致） | `type_wellformed.ts:91` 同样优先报 `E0203_VIEW_ESCAPE` | `next/00` §1.7.1 第 172 行 `arena(mut)` 表第 3 列文字写成了 `❌ E0323`，与同节第 163 行“第 3 列禁止格统一为 `E0203`”及编译器实现不一致，一并登记供用户后续修订规范表文字参考 |
