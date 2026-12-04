# 开发日志：Stage 1 · `S1.5` 独立复验修复与 `next/01` 升格现行（2026-11-01）

- **计划**：[`docs/plan/archive/s1_5_review_fixes_and_promotion_plan.md`](../plan/archive/s1_5_review_fixes_and_promotion_plan.md)
- **验收报告**：[`docs/tests/2026-11-01_s1_5_stage1_independent_review.md`](../tests/2026-11-01_s1_5_stage1_independent_review.md)
- **范围**：修复 `S1.5` 独立复验发现的全部问题（`B1`、`B2`、`M1`、`Minor 1/2`），完成 `next/01_traits_and_generics.md` 升格为 **`现行`**，正式闭环 Stage 1。

---

## 1. 修复明细

### 1.1 `B1`：泛型类型参数 `T` 的 Trait Bound 成员/运算符/接收者模态静态校验与运行期见证拦截

1. **`compiler/src/verify/decl_check.ts`**：
   - 新增 `expandTypeParamBounds`（收集泛型形参的显式 Trait 约束，并编码 `Ord => Eq` 超特征继承）；
   - 在 `CallExpr`（`x.m(...)` 实例方法与 `T.f(...)` 关联函数）、`FieldExpr`（拒绝裸类型形参 `x.field` 字段读取）、`UnaryExpr`（`-x`、`!x`、`~x`）、`BinaryExpr`（`==`/`!=` 要求 `Eq`，`<`/`<=`/`>`/`>=` 要求 `Ord`，其余算符查 Bound Trait 的 `@operator`）、`IndexExpr`（`x[i]` 查 `@operator("[]")`）与 `AssignStmt`（`x.f = v`、`x[i] = v`、`x op= v`）中，移除对 `typeParams.has(T)` 的无条件早退跳过，未在 `T` 的 Trait Bound 中声明的方法/算符/字段访问统一报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**。
2. **`compiler/src/hir/core_ast.ts`、`compiler/src/hir/desugar.ts`、`compiler/src/sema/types.ts`、`compiler/src/verify/ownership_checker.ts`**：
   - 在 `CoreFn` 中携带 `typeParamBounds: Readonly<Record<string, readonly string[]>>`；
   - 在 `InferEnv` 中提供 `typeParamBounds(tp)`，使 `builtinSig` / `callSig` 在接收者为泛型形参 `T` 时按其 Trait Bound 解析到 `${Trait}.${method}` 签名；
   - 在 `Checker.classify` 中按 `next/01 §4.1` 将未标 `TrivialCopy`/`SharedValue` 的抽象类型形参 `T` 归类为 `"unique"`，使 `T` 上调用 `mut self` / `own self` Trait 方法时严格执行 `E0106`（只读绑定调 `mut self`）、`E0211` 与 `E0201`（`own self` 消费后再次使用）。
3. **`compiler/runtime/jrt.ts` 与 `compiler/src/backend/js/gen.ts`**：
   - 扩展 `TypeDict`（`JnWitnessDict`）携带 `allowedMethods?: ReadonlySet<string>`；
   - 新增 `rt.callBound(recv, td, method, args)` 与 `rt.callBoundStatic(td, method, args)`，在泛型函数体内对类型形参 `T` 的方法/关联函数调用生成见证字典受约束分派，若 `method` 不在 `td.allowedMethods` 中则抛出 `TypeConfusion("unbound generic method ...")`，与静态 `E0339` 构成双重闭环（同时落地 `01/🟠-3`）。

### 1.2 `B2`：`next/01` 升格 `现行` 全部前置项闭环

1. **销项台账 5 条未决缺陷（`01/🟠-1`、`01/🟠-2`、`01/🟠-3`、`01/🟡-1`、`01/🟡-6`）落卷与实装**：
   - **`01/🟠-1`（`dyn` 虚调用点 effect 推导规则）**：写入 [`next/01 §1.4.3`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`core/04 §5.1`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)，并在 `effect_inferencer.ts` 中实现 `addDynCallEffects`（对 `dyn Trait` 接收者的方法调用并入已知实现方法或 Trait 定义包 `allow_effects` 上限集）；
   - **`01/🟠-2`（泛型 `<T: Trait>` 参数化效果摘要）**：写入 [`next/01 §1.4.3`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`core/04 §5.1`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)，并在 `effect_inferencer.ts` 中实现 `boundCalls` + `genericCalls` 参数化实例化传播；
   - **`01/🟠-3`（字典传递模式下的 Trait Bound 见证字典 `JnWitnessDict`）**：写入 [`next/01 §3.3`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)，并在 `jrt.ts` / `gen.ts` 实装；
   - **`01/🟡-1`（可空多态胖指针 `heap? dyn Trait` / `gc? dyn Trait` 的 16B 空位优化）**：写入 [`next/01 §2.1`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`core/01 §6`](../design/archive/v0.2-working-specs/specs/core/01_types.md)，并在 `type_id.ts` `evalLayout` 中支持；
   - **`01/🟡-6`（Trait 定义包 `allow_effects` 变更的 SemVer Major 与重编义务）**：写入 [`next/01 §1.4.3`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`surface/02 §4.4`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)。
2. **关闭 `next/01` 附录 B 开放项与 `E0509` 退役**：
   - 将 `E0509_SEMVER_BEHAVIORAL_REGRESSION` 从 [`next/08 §2.5`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 现行诊断码表移入 §4 历史退役别名表（下沉至 `spindle semver-check` 工具侧文档），将 `E0506`–`E0508` 与 `E0512` 状态更新为 `现行`，运行 `node compiler/src/jenny.ts diag-sync` 同步生成物；
   - 关闭 [`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.4.3 与附录 B 第 1、2 条的全部 `【待裁定】` 标记；
   - 将 [`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 页首成熟度及 [`docs/design/specs/README.md`](../design/archive/v0.2-working-specs/specs/README.md) §2 总索引更新为 **`现行`**，并在 [`defect_ledger.md`](../design/specs/tests/defect_ledger.md) 中将 `next/01` 全部条目更新为 `已修`。

### 1.3 `M1`：消除 `effect_inferencer.ts` 对结构体字段读取的同名方法误污染

- 在 [`compiler/src/verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts) 中移除 `case "FieldExpr"` 下无条件遍历 `ctx.allMethods.get(x.name)` 的粗糙逻辑（Jenny 无隐式 getter 属性语法，方法调用必为 `CallExpr`），并为 `CallExpr` 引入局部类型环境 `TypeEnv` 与按接收者具体类型 `methodsByType` 的精确分派。

### 1.4 `Minor 1` & `Minor 2`

- **`Minor 1`（`G-05`）**：将 [`next/01 §5`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 混合正反例代码块拆分为 `§5.1`（正例块）与 `§5.2`（独立反例块 `E0215`），消去 `spec_audit.ts` 中 `next/01` 的 D3 项；
- **`Minor 2`**：修正 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) §1 E5 描述中的产生式计数笔误（`135` $\rightarrow$ `134`）。

---

## 2. 验证结果

1. **全量 26 项回归套件（`node compiler/tools/regress.ts`）**：**26 / 26 全部通过**（含新增 `flow_summary_tests.ts` `T37`–`T39` 后 E9 181 项通过、E20 33 项通过、E15 D3 6 $\rightarrow$ 5 & D5 78 $\rightarrow$ 76、E23/E24 健全性缺陷 `0 / 0`）；
2. **回测目录一致性（`node compiler/tools/regress.ts --catalog`）**：出处 309 个 ID ↔ 清单 309 个 ID，100% 一致；
3. **多组随机种子 Fuzz 复验（`seeds = [29, 37, 20261031, 43]`，共 4,000 次变异）**：
   - `seed=29`：接受 271，拒绝 460，**健全性缺陷 `0（内存）/ 0（类型）`**（原 #335 变异体已由 `E0339` 静态拦截）；
   - `seed=37`：接受 264，拒绝 465，**健全性缺陷 `0（内存）/ 0（类型）`**；
   - `seed=20261031`：接受 232，拒绝 467，**健全性缺陷 `0（内存）/ 0（类型）`**；
   - `seed=43`：接受 249，拒绝 469，**健全性缺陷 `0（内存）/ 0（类型）`**。
