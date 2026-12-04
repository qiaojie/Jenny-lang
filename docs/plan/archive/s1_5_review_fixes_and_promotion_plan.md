# 阶段 1 · `S1.5` 独立复验修复与 `next/01` 升格实施计划

> **状态**：✅ 已完成（2026-11-01，全部修复与复核通过，对应日志 [`docs/log/2026-11-01_s1_5_review_fixes_and_promotion.md`](../../log/2026-11-01_s1_5_review_fixes_and_promotion.md) 与验收报告 [`docs/tests/2026-11-01_s1_5_stage1_independent_review.md`](../../tests/2026-11-01_s1_5_stage1_independent_review.md) §9）
> **前置完成**：[`S1.4c` 第一批提案实施计划](./s1_4c_batch1_implementation_plan.md)
> **目标**：清零 `S1.5` 独立验收报告中的全部阻塞项（`B1`、`B2`）、重要问题（`M1`）与次要问题（`Minor 1`、`Minor 2`），关闭 [`01_traits_dry_run.md`](../../design/specs/tests/01_traits_dry_run.md) 与 [`defect_ledger.md`](../../design/specs/tests/defect_ledger.md) 中 `next/01` 关联的全部未决项，将 [`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 正式升格为 **`现行`**。

---

## 1. 问题拆解与修复方案

### 1.1 `B1`（Blocker）：泛型定义处类型形参 `T` 方法 / 字段 / 运算符静态门禁与运行期字典见证对齐

- **根因**：
  1. `compiler/src/verify/decl_check.ts` 的 `checkMethodOrAssocCall` 仅在接收者 `recvKey` 属于 `structs` / `enums` / `BUILTIN_HOSTS` 时校验成员存在性；当接收者为泛型类型形参 `T`（`ctx.typeParams.has(recvKey)`）时直接跳过，导致泛型函数体内对 `x: T` 调用未在 `T` 的 Trait Bound（及其父 Trait）中声明的方法时静态放行，运行期抛 `illtyped`。
  2. 独立 `FieldExpr`（非调用位置 `x.field`）及一元/二元/下标运算（`-x`、`~x`、`x + y`、`x == y`、`x < y`、`x[i]`）在 `ctx.typeParams.has(tname)` 时存在豁免守卫，未按 `T` 的 Trait Bound 校验。
  3. `decl_check.ts` 的 `sigOf` / `typeOf` 及 `ownership_checker.ts` 未从 `ctx.typeParams` 的 Trait Bound 声明中解析方法签名（含 `Self -> T` 代换与接收者三态 `self` / `mut self` / `own self`）。
  4. `jrt` 泛型字典传递（`rt.dictOf`）仅包含类型元数据（`type_id` / `trivialCopy` / `needsDrop`），未携带该类型形参由 Trait Bound 授权的见证方法表（`JnWitnessDict`，对应 `01/🟠-3`），若静态检查被绕过（如 `ref_exec` 反例通道）会直接落入具体类型的固有方法表。
- **修复**：
  1. **静态定义处门禁（`decl_check.ts` & `ownership_checker.ts`）**：
     - 展开 `ctx.typeParams` 中每个类型形参 `T` 的 Trait Bounds 及其传递父 Trait（含内建 `Ord: Eq` 及用户 `trait Sub: Super`）。
     - 在 `checkMethodOrAssocCall` 中：当 `ctx.typeParams.has(recvKey)` 时，仅允许调用 `T` 的 Trait Bound 闭包中声明的实例方法（以及通用内建 `.dyn_type_id()`），否则报 `E0339_UNKNOWN_MEMBER_OR_METHOD`。
     - 在 `sigOf` / `typeOf` / `ownership_checker.ts` 中：当接收者为类型形参 `T` 时，从 `T` 的 Trait Bound 方法签名（将 `Self` 代换为 `T`）推导返回类型、形参类型与接收者借用三态。
     - 独立字段读取 `x.field`（`x: T`）一律报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（Trait 不含字段）。
     - 运算符门禁：`x == y` / `x != y`（`x: T`）要求 `T` 满足 `Eq`；`x < y` / `<=` / `>` / `>=` 要求 `T` 满足 `Ord`；算术/位运算/一元/下标要求 `T` 的 Bound 含对应 `@operator` 方法，否则报 `E0339_UNKNOWN_MEMBER_OR_METHOD`。
  2. **运行期字典见证门禁（`gen.ts` & `jrt.ts`，同步解决 `01/🟠-3`）**：
     - `rt.dictOf(v, allowedMethods, site)` 接收该类型形参的 Bound 方法名集合 `allowedMethods: ReadonlyArray<string> | null`。
     - 新增 `rt.callBound(td, recv, name, args, site)`：在泛型函数体内对类型形参 `T` 的绑定发起方法调用时发射 `rt.callBound(__td_i, ...)`；若 `td.allowedMethods` 不含 `name`，立即抛 `TypeConfusion`（`illtyped`）拦截。

### 1.2 `M1`（Major）：普通 `struct` 字段读取误继承跨包同名方法效果（`E0204` 假阳性）

- **根因**：
  1. `compiler/src/verify/effect_inferencer.ts` 在 `case "FieldExpr"` 中对一切非模块别名的属性访问 `x.name` 无条件遍历全包闭包 `ctx.allMethods.get(x.name)` 添加调用边。在 Jenny 中，不带 `()` 的 `x.value` 是字段读取或枚举变体/标量常量，绝不是方法调用。
  2. 在 `case "CallExpr"`（`cal.kind === "FieldExpr"`）中，既无条件向 `ctx.allMethods.get(cal.name)` 全集加边，又递归调用 `scanExpr(..., cal, ...)` 再次触发 `FieldExpr` 分支。
- **修复**：
  1. 移除 `case "FieldExpr"` 中对 `ctx.allMethods` 的无条件加边（仅保留模块别名作为一等值引用时的处理）。
  2. 在 `effect_inferencer.ts` 中为函数体维护轻量局部类型环境 `TypeEnv`（记录形参、`self`、`val`/`var` 显式类型标注与初值推导类型、结构体字段类型、函数/方法返回类型）：
     - 当 `cal.target` 为静态类型名 `TypeName.m(...)` 或具名具体类型 `T` 时，仅向 `T` 自身的方法 `T.m`（及 `T` 实现的 Trait 默认方法兜底）添加调用边，不再跨越无关类型误吸同名方法效果。
     - 当 `cal.target` 为 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` 时，按 §1.3 `01/🟠-1` 规则加边。
     - 当 `cal.target` 为泛型类型形参 `T` 时，按 §1.3 `01/🟠-2` 参数化摘要配方加边。

### 1.3 `B2`（Blocker）与 `Minor 1, 2`：`next/01` 悬留项闭合、台账清零与升格

1. **退役 `E0509` 并消除 `next/01` 全部 `【待裁定】` 标记**：
   - 依据 `AGENTS.md` §4 第 4 条（不要求先验完美证明）与 `E0905` 同类裁定先例，跨版本无契约变动下的行为等价性判定属于外部 `semver-check` / 回归测试职责，编译器单模块静态检查无法完备判定。在 [`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 中将 `E0509` 状态改为 `退役`（旧全名 `E0509_SEMVER_BEHAVIORAL_REGRESSION` 移入 §6 退役表），运行 `diag-sync`。
   - 更新 [`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.4 与附录 B.1，移除 `【待裁定】`。
2. **闭合 `01/🟠-1`（`dyn` 虚调用效果推导规则，消除附录 B.2 留白）**：
   - 在 `next/01 §1.4 / §2.1` 与 `core/04 §5.1` 写明并由 `effect_inferencer.ts` 实现：
     - 任一 `impl Trait for T` 在定义点受 `E0506` 约束（$\varepsilon(T.m) \subseteq \text{allow\_effects}(\text{Pkg}(\text{Trait}))$）。
     - 在虚调用点 `d.m(...)`（`d` 为 `dyn Trait` 三态）：效果推导器收集当前装载包闭包 `pkg.modules` 中所有 `impl Trait` 的实现方法 `T.m`（及 `Trait.m` 默认体）并建立调用边；若当前装载闭包内无任何 `impl Trait`（如独立库模块单独检查），则保守并入 $\text{allow\_effects}(\text{Pkg}(\text{Trait})) \cap \text{CAP\_TAGS}$。
     - 该规则在纯实现场景下精准推导为 $\varnothing$（消除 `01_traits_dry_run` S2 假阳性），在有副作用实现场景下精准传播实现效果。
3. **闭合 `01/🟠-2`（泛型 / 高阶参数化 `EffectSummary` 配方）**：
   - 在 `surface/02 §4.4`、`core/04 §5.1` 与 `next/01 §3.1` 写明并由 `effect_inferencer.ts` 实现：
     - 函数效果摘要为参数化三元组 $\text{EffectSummary}(f) = \langle E_{\text{direct}}, P_{\text{fn}}, B_{\text{bound}} \rangle$，其中 $B_{\text{bound}}$ 记录泛型类型形参的方法调用依赖 `(tpIdx, Trait, methodName)`。
     - 泛型函数 `fn f<T: Trait>(x: T)` 定义点仅检验自身直接效果 $E_{\text{direct}}$；在调用点 `f(arg)` 处，根据实参的具体类型 `A` 将 `(tpIdx, m)` 实例化为对 `A.m` 的调用边并计入调用方效果集。
4. **闭合 `01/🟠-3`（字典传递模式的 `JnWitnessDict` 见证方法表）**：
   - 在 `next/01 §3.2` 补齐 `JnWitnessDict` 结构规约（与 9 元组 `JnTypeDict` 并列传递 Bound 见证函数指针表），并在 `gen.ts` + `jrt.ts` 落地 `rt.callBound`。
5. **闭合 `01/🟡-1`（`dyn` 可空类型 Niche 零膨胀布局）**：
   - 在 `core/01 §5` Niche 表与 `next/01 §2.1` 明确：`dyn Trait?`、`mut dyn Trait?`、`heap dyn Trait?`、`gc dyn Trait?` 均以 `vtable_ptr == 0x0`（全零 `{0, 0}`）作为 `null` 判别位，保持 `16B` 零膨胀（`sizeof<dyn Trait?>() == 16`、`sizeof<heap dyn Trait?>() == 16`）。
   - 同步更新 `compiler/src/sema/type_id.ts` 的 `computeLayoutSizeAlign`，使 `TypeNullable` 包裹 `TypeDyn` 或 `heap/gc dyn` 时返回 `{ size: 16, align: 8 }`。
6. **闭合 `01/🟡-6`（Trait 所属包 `allow_effects` 变更的 SemVer 与重编义务）**：
   - 在 `next/01 §1.4` 与 `surface/02 §4.3 / §4.4` 明确：Trait 所属包的 `allow_effects` 纳入 `.jnsum` 摘要哈希；修改 Trait 所属包的 `allow_effects` 属于 SemVer Major 破坏性变更，下游实现包与消费包须重新编译并重验 `E0506` / `E0204`。
7. **闭合 `G-05 / F10`（`next/01 §5` 混合示例块拆分）与台账更新**：
   - 将 `next/01 §5` 混合正反例代码块拆分为独立 `✅` 正例块与 `❌` 反例块，消除 `E15`（`spec_audit.ts`）中 `next/01` 的 D3 解析错误。
   - 更新 [`docs/design/specs/tests/defect_ledger.md`](../../design/specs/tests/defect_ledger.md) §A.2（`01/🟠-1`、`01/🟠-2`、`01/🟠-3`、`01/🟡-1`、`01/🟡-2`、`01/🟡-6`）与 §B（`审计/🟠-6`）状态为 `已修`。
   - 更新 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) E5 描述（`134 条产生式`）。
8. **正式升格 `next/01` 与关联诊断码**：
   - 将 [`docs/design/specs/next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 卷首成熟度改为 **`现行`**，同步更新 [`docs/design/specs/README.md`](../../design/archive/v0.2-working-specs/specs/README.md)。
   - 将 [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 中 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT`、`E0507_TRAIT_PRECOND_STRENGTHENED`、`E0508_TRAIT_POSTCOND_WEAKENED`、`E0512_DYN_ERASURE_WITHOUT_IMPL` 状态由 `vnext` 升为 **`现行`**，运行 `diag-sync`。

---

## 2. 交付物与验证指标

1. **编译器与运行时**：`decl_check.ts`、`ownership_checker.ts`、`effect_inferencer.ts`、`type_id.ts`、`gen.ts`、`jrt.ts`。
2. **规范与台账**：`next/01`、`next/08`、`core/01`、`core/04`、`surface/02`、`specs/README.md`、`defect_ledger.md`、`regression_catalog.md`、`spec_gap_ledger.md`。
3. **回归测试与语料**：
   - `compiler/tests/verify/decl_check_tests.ts`：补齐 `B1` 泛型类型形参未绑定方法调用/字段读取/运算符拒绝（`E0339`）、多约束正反例、跨模块变体与 `jrt` 字典见证拦截测试；补齐 `sizeof<dyn Trait?>() == 16` 测试。
   - `compiler/tests/verify/flow_summary_tests.ts`：补齐 `M1` 跨包同名方法不污染普通 `struct` 字段读取（正例）与真实方法调用仍触发 `E0204`（反例），以及 `01/🟠-1`（`dyn` 虚调用效果传播）与 `01/🟠-2`（泛型 Bound 调用效果按实参实例化）正反例。
   - 全量门禁：`node compiler/tools/regress.ts`（26/26 全绿）、`node compiler/tools/regress.ts --catalog`（100% 一致）、多0种子 `fuzz.ts`（`--seed 29, 37, 20261031, 43`）内存/类型健全性缺陷均为 `0`。
