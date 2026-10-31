# `S1.4b` 实施日志（阶段 1 规范缺口专项论证与规范/编译器同批落地）

> **日期**：2026-10-31
> **分支**：`S1.4b`
> **依据计划**：[`docs/plan/s1_spec_gaps_argumentation_plan.md`](../plan/s1_spec_gaps_argumentation_plan.md) §6

---

## 1. 子切片 `S1.4b-1`（`T-1` + `T-5` + `G-22`）

### 1.1 规范回填
1. **[`docs/design/specs/core/04_errors_and_effects.md`](../design/specs/core/04_errors_and_effects.md) §5.3（`T-1` / `G-23`）**：
   - 回填 `BoundsProver` 规则 A（列出序列 `s ∈ S` 在围栏内只读冻结，元素写 `s[i] = v` 不改长度放行，结构修改与 `mut`/`own` 出借、整绑定覆写、`drop` 报 `E0202_VIEW_INVALIDATION`）；
   - 回填规则 B（`K1`～`K5` 封闭失效规则表：赋值/重绑、分支合流、循环回写、序列结构修改、以及 `K5` 闭包捕获可变变量在**闭包构造点**与**调用点**双杀 + 未知可调用值保守失效）；
   - 回填规则 C（循环单调步进引理：`i += C (C >= 0)` 仅作废上界边、保留入口下界，`i -= C` 等非单调写全杀）。
2. **[`docs/design/specs/core/01_types.md`](../design/specs/core/01_types.md) §1.1（`T-5`）**：
   - 回填同质二元算术/位运算（`+`、`-`、`*`、`/`、`%`、`&`、`|`、`^`）与移位运算（`<<`、`>>`）的期望类型自顶向下下传规则；
   - 回填移位运算右操作数为编译期整数字面量且左操作数目标类型 `T` 已知时的位宽范围检查 $0 \le b < \text{bitwidth}(T)$，越界报 `E0313_LITERAL_OUT_OF_RANGE`。
3. **[`docs/design/specs/next/01_traits_and_generics.md`](../design/specs/next/01_traits_and_generics.md) §1.1（`T-5` / `G-16`）**：
   - 回填 `trait` 内 `type Name` 关联类型声明、`impl Trait for T` 内 `type Name = ConcreteType` 绑定（缺失报 `E0511_IMPL_TRAIT_METHOD_MISSING`）、以及 `Self.Name` / `T.Name` 关联类型投影归一规则。
4. **[`docs/design/specs/next/04_arena.md`](../design/specs/next/04_arena.md) §0.1 #43、§6.5（`T-5` / `G-13`）**：
   - 将 `new arena(a) str { s }` 统一改写为 `a.alloc_str(s)`，消解与 `core/01 §1.2`（`str` 不可构造 `E0315`）的跨卷冲突（`spec_audit.ts` D3 从 8 降至 7）。
5. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §6 与 [`docs/design/specs/next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md)（`G-22`）**：
   - 正式退役 `E0905`（`E0905_TEST_LITERAL_OVERFITTING` 入 §3 退役名），反硬编码审计职责移交构建与合入流水线 Code Review；同步更新双语介绍文章。

### 1.2 编译器与语料落地
1. **[`compiler/src/verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)**：
   - 实现 `K5` 闭包构造点与调用点双杀（`closureWrites` 追踪局部闭包变量可变捕获集，`allClosureWrites` 追踪函数内全部闭包可变捕获并集；已知闭包调用精确作废其捕获集，未知可调用值调用保守作废 `allClosureWrites`）；
   - 补齐 `collectAssigned` / `collectAssigns` 对序列结构修改（`MUT_METHODS`、`mut`/`own` 实参、`own`、`drop`）的收集；
   - 新增 [`compiler/tests/spec_corpus/E0711/E0711-N9/case.jn`](../../compiler/tests/spec_corpus/E0711/E0711-N9/case.jn)（`b7`：闭包在 `guard` 前构造、在 `guard` 后调用）与 [`E0711-N10/case.jn`](../../compiler/tests/spec_corpus/E0711/E0711-N10/case.jn)（`b8`：闭包在 `guard` 后构造）。
2. **[`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts)**：
   - 在 `typeOf` 与 `checkLit` 中实现同质二元算术/位运算与移位运算的期望类型下传，以及编译期字面量移位位宽检查（`E0313`）；
   - 在 [`compiler/tests/sema/type_tests.ts`](../../compiler/tests/sema/type_tests.ts) 新增 `T24` 覆盖 `val x: i64 = 1 + 2`、`val m: u64 = (1 << 8) - 1`、`1 << 64`（`E0313`）、`1 >> -1`（`E0313`）。
3. **退役 `E0905` 清理**：
   - 删除 `compiler/src/verify/test_literal_audit.ts` 与 `compiler/tests/spec_corpus/E0905/`（5 例），移除 `compiler/src/jenny.ts` 引用并运行 `diag-sync`。

### 1.3 回测结果
- `node compiler/tools/regress.ts`：**25 / 25 全部通过**（`E9` 141 通过，`E11` 14 通过，`E15` D3 降至 7，`E16` 291 条中 `run` 216/216、`gap` 75、覆盖 101/101 码，`E19` `tsc` 0 错误）；
- `node compiler/tools/regress.ts --catalog`：309 / 309 一致。

---

## 2. 子切片 `S1.4b-2`（`T-3`：包/模块装载器核心、`[modules]` 可见性、`pub import` 与跨模块 `FlowImpl`）

### 2.1 规范回填
1. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §4、附录 A（`P-13`）**：
   - 确立 `Tapestry.toml` 为唯一包根标识，从入口文件所在目录向上搜索 `Tapestry.toml`，未找到时进入“无清单单文件模式”（本地跨文件 `import` 报 `E0504_UNEXPORTED_MODULE`）；
   - 确立包身份唯一性（`pkg_id`：路径包取 `path:<canonical_abs_dir>`，版本包取 `<name>@<version>`），所有包均可声明 `[package]`，`pkg` 可见性与 `E0513` 孤儿规则一律按 `pkg_id` 判定；
   - 定义 `[modules]` 显式模块表与模块级可见性（根模块默认 `vis = "pub"`，子模块默认 `vis = "pkg"`，可由 `[modules]` 显式覆写为 `"pub"` 或 `"pkg"`）；
   - 定义 `pub import` 门面重导出与结构体/枚举/错误的伴随 `impl` 块及变体可见性；
   - 定义 `.jni` + `.jn` + `.jnsum` 三平面契约与跨模块 `FlowImpl` / `EffectSummary` 传递规则。
2. **[`docs/design/specs/core/03_views_and_origin.md`](../design/specs/core/03_views_and_origin.md) §3.6 & [`docs/design/specs/core/04_errors_and_effects.md`](../design/specs/core/04_errors_and_effects.md) §5.1**：
   - 回填跨模块 `FlowImpl` 按模块依赖 DAG 拓扑逆序推导注入，纯 `.jni` 蓝图回退 `FlowContract` 并触发 `"此处使用签名契约"` 诊断注明。
3. **[`docs/design/specs/next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md)**：
   - 将 `E0514` 更名为 `E0514_INVALID_PACKAGE_MANIFEST`（原名 `E0514_PKG_TABLE_IN_NON_ROOT_MANIFEST` 移入 §3 退役别名）。

### 2.2 编译器与语料落地
1. **[`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)**：
   - 实现 `findPkgRoot` 向上搜索 `Tapestry.toml` 及无清单单文件模式 `isManifestLess`；
   - 实现同干 `.jni` 与 `.jn` 配对合并装载（`parsePairedModule` / `mergePairedAst`），兼顾 `.jni` 可见性与 `.jn` 函数体；
   - 实现 `[modules]` 表解析与 `E0514_INVALID_PACKAGE_MANIFEST` 校验、两级可见性（模块级 `vis` + 符号级 `pub`/`pkg`/私有）、以及 `collectImportedModules` 拓扑逆序依赖收集。
2. **[`compiler/src/hir/desugar.ts`](../../compiler/src/hir/desugar.ts)、[`compiler/src/sema/types.ts`](../../compiler/src/sema/types.ts)、[`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)、[`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts)**：
   - `desugarModule` 第 1 遍纳入同干蓝图与跨模块导入声明（含模块限定函数名注册）；
   - `sema/check.ts` 按拓扑逆序为含 `.jn` 实现的依赖模块推导 `FlowImpl` 注入 `externalImpls`，纯 `.jni` 模块回退 `FlowContract`；
   - 在 [`compiler/tests/sema/flow_summary_tests.ts`](../../compiler/tests/sema/flow_summary_tests.ts) 新增 `T26`～`T31` 覆盖全部 6 项准出验收场景，并为多文件规范语料补齐 `Tapestry.toml`。

### 2.3 回测结果
- `node compiler/tools/regress.ts`：**25 / 25 全部通过**（`E2` 109 码 / 18 别名，`E9` 147 通过，`E15` D2=0，`E16` 291 条 `run` 216/216 通过，`E19` `tsc` 0 错误）；
- `node compiler/tools/regress.ts --catalog`：309 / 309 一致。
