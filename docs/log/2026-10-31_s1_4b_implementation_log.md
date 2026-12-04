# `S1.4b` 实施日志（阶段 1 规范缺口专项论证与规范/编译器同批落地）

> **日期**：2026-10-31
> **分支**：`S1.4b`
> **依据计划**：[`docs/plan/archive/s1_spec_gaps_argumentation_plan.md`](../plan/archive/s1_spec_gaps_argumentation_plan.md) §6

---

## 1. 子切片 `S1.4b-1`（`T-1` + `T-5` + `G-22`）

### 1.1 规范回填
1. **[`docs/design/specs/core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §5.3（`T-1` / `G-23`）**：
   - 回填 `BoundsProver` 规则 A（列出序列 `s ∈ S` 在围栏内只读冻结，元素写 `s[i] = v` 不改长度放行，结构修改与 `mut`/`own` 出借、整绑定覆写、`drop` 报 `E0202_VIEW_INVALIDATION`）；
   - 回填规则 B（`K1`～`K5` 封闭失效规则表：赋值/重绑、分支合流、循环回写、序列结构修改、以及 `K5` 闭包捕获可变变量在**闭包构造点**与**调用点**双杀 + 未知可调用值保守失效）；
   - 回填规则 C（循环单调步进引理：`i += C (C >= 0)` 仅作废上界边、保留入口下界，`i -= C` 等非单调写全杀）。
2. **[`docs/design/specs/core/01_types.md`](../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.1（`T-5`）**：
   - 回填同质二元算术/位运算（`+`、`-`、`*`、`/`、`%`、`&`、`|`、`^`）与移位运算（`<<`、`>>`）的期望类型自顶向下下传规则；
   - 回填移位运算右操作数为编译期整数字面量且左操作数目标类型 `T` 已知时的位宽范围检查 $0 \le b < \text{bitwidth}(T)$，越界报 `E0313_LITERAL_OUT_OF_RANGE`。
3. **[`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.1（`T-5` / `G-16`）**：
   - 回填 `trait` 内 `type Name` 关联类型声明、`impl Trait for T` 内 `type Name = ConcreteType` 绑定（缺失报 `E0511_IMPL_TRAIT_METHOD_MISSING`）、以及 `Self.Name` / `T.Name` 关联类型投影归一规则。
4. **[`docs/design/specs/next/04_arena.md`](../design/archive/v0.2-working-specs/specs/next/04_arena.md) §0.1 #43、§6.5（`T-5` / `G-13`）**：
   - 将 `new arena(a) str { s }` 统一改写为 `a.alloc_str(s)`，消解与 `core/01 §1.2`（`str` 不可构造 `E0315`）的跨卷冲突（`spec_audit.ts` D3 从 8 降至 7）。
5. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §6 与 [`docs/design/specs/next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)（`G-22`）**：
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
1. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4、附录 A（`P-13`）**：
   - 确立 `Tapestry.toml` 为唯一包根标识，从入口文件所在目录向上搜索 `Tapestry.toml`，未找到时进入“无清单单文件模式”（本地跨文件 `import` 报 `E0504_UNEXPORTED_MODULE`）；
   - 确立包身份唯一性（`pkg_id`：路径包取 `path:<canonical_abs_dir>`，版本包取 `<name>@<version>`），所有包均可声明 `[package]`，`pkg` 可见性与 `E0513` 孤儿规则一律按 `pkg_id` 判定；
   - 定义 `[modules]` 显式模块表与模块级可见性（根模块默认 `vis = "pub"`，子模块默认 `vis = "pkg"`，可由 `[modules]` 显式覆写为 `"pub"` 或 `"pkg"`）；
   - 定义 `pub import` 门面重导出与结构体/枚举/错误的伴随 `impl` 块及变体可见性；
   - 定义 `.jni` + `.jn` + `.jnsum` 三平面契约与跨模块 `FlowImpl` / `EffectSummary` 传递规则。
2. **[`docs/design/specs/core/03_views_and_origin.md`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) §3.6 & [`docs/design/specs/core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §5.1**：
   - 回填跨模块 `FlowImpl` 按模块依赖 DAG 拓扑逆序推导注入，纯 `.jni` 蓝图回退 `FlowContract` 并触发 `"此处使用签名契约"` 诊断注明。
3. **[`docs/design/specs/next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)**：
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

---

## 3. 子切片 `S1.4b-3`（`T-4`：最小 `std` 标准库重建、`E0339` 未知成员/方法拦截与 `dyn` 7 擦除位补齐）

### 3.1 规范回填与旧版标准库归档
1. **旧版 `library/std/` 归档与 Stage 1 最小 `std` 重建**：
   - 将 v2.0 时代的 `library/std/`（含 `borrowed`、`&mut`、`effects [...]` 等失效语法）整体 `git mv` 归档至 [`library/archive/v2.0_std/`](../../library/archive/v2.0_std/)；
   - 按 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 四阶闭环重建 Stage 1 最小 `library/std/`：包清单 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml)、根门面 [`mod.jni`](../../library/std/mod.jni) / [`mod.jn`](../../library/std/mod.jn)，以及 5 个效果承载子模块（`io`、`fs`、`net`、`env`、`process`）+ 1 个纯模块（`math`）的配对 `.jni` + `.jn` 与 `jenny_test` 验收块；
   - 7 个模块经 `node compiler/src/jenny.ts check` 与 `node compiler/src/jenny.ts run` 全部零诊断通过，6 组 `jenny_test` 全部通过。
2. **[`docs/design/specs/surface/03_stdlib_surface.md`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) §2、§4、§6（`T-4` / `G-24`）**：
   - 补齐 `Vec<T>` 的 `is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: i64)`、`truncate(mut self, len: i64)`、`insert(mut self, index: i64, own val: T)`、`remove(mut self, index: i64) -> T`；
   - 补齐 `String` 的 `is_empty(self) -> bool`、`clear(mut self)`，以及 `str` / `literal` / `[]T` 的 `is_empty(self) -> bool`；
   - 新增 §6 规定 Stage 1 最小 `std` 模块表与未知成员/方法访问诊断规则（`E0339_UNKNOWN_MEMBER_OR_METHOD`）。
3. **[`docs/design/specs/core/03_views_and_origin.md`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) §3.1 & [`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.1**：
   - 回填栈上 `dyn Trait` / `mut dyn Trait` 全部 7 类语法擦除落点（`val`/`var` 初始化、赋值右值 `=`、调用实参、函数/闭包返回、结构体字段初始化、枚举/错误变体载荷、元组/定长数组元素）的 `E0512`、`E0106`、`E0202` 与 `Origin` 规则。
4. **[`docs/design/specs/next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)**：
   - 登记现行错误码 `E0339`（`E0339_UNKNOWN_MEMBER_OR_METHOD`）并运行 `diag-sync`。

### 3.2 编译器与语料落地
1. **[`compiler/src/sema/builtins.ts`](../../compiler/src/sema/builtins.ts)、[`compiler/src/verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)、[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)**：
   - 在 `builtins.ts` 注册 `Vec`/`String`/`str`/`literal`/`[]T` 补齐方法签名；
   - 在 `bounds_prover.ts` 的 `MUT_METHODS` 中加入 `reserve`、`truncate`、`insert`、`remove` 以触发 `K4` 序列长度事实失效；
   - 在 `jrt.ts` 实现运行期 `is_empty`、`clear`、`reserve`、`truncate`、`insert`、`remove` 及其对活跃切片视图的 `invalidateElemViews` 失效标记。
2. **[`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) & [`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)**：
   - 在 `decl_check.ts` 实现 `checkMethodOrAssocCall` 与 `checkFieldAccess`（对已知内建类型、`[]T`、`dyn Trait` 拦截未知成员/方法/关联函数报 `E0339`；未知/泛型类型按 Q4 免报），并消除 `TupleExpr`/`ArrayLitExpr` 在 `checkLit` 中的重复 `checkErasure` 调用；
   - 在 `ownership_checker.ts` 的 `collectOriginIn` 与 `consumeInit` 中补齐全部 7 类 `dyn`/`mut dyn` 擦除落点的可变源检查（`E0106`）、冻结检查（`E0202`）与借用求值。
3. **语料与单测**：
   - 新增 [`compiler/tests/spec_corpus/E0339/E0339-N1.jn`](../../compiler/tests/spec_corpus/E0339/E0339-N1.jn)、[`E0339-N2.jn`](../../compiler/tests/spec_corpus/E0339/E0339-N2.jn)、[`E0339-P1.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P1.jn)；
   - 将 [`compiler/tests/spec_corpus/E0711/E0711-N5/case.jn`](../../compiler/tests/spec_corpus/E0711/E0711-N5/case.jn) 中误写为只读切片 `v: []i64` 调用 `v.clear()` 的形参修正为 `mut v: Vec<i64>`；
   - 在 [`compiler/tests/sema/flow_summary_tests.ts`](../../compiler/tests/sema/flow_summary_tests.ts) 新增 `T32`、`T33`。

### 3.3 回测结果
- `node compiler/tools/regress.ts`：**25 / 25 全部通过**（`E2` 110 码 / 18 别名，`E9` 149 通过，`E11` 14 通过，`E16` 294 条 `run` 219/219 通过、覆盖 102/102 码，`E19` `tsc` 0 错误，`E23`/`E24` 健全性缺陷 0/0）；
- `node compiler/tools/regress.ts --catalog`：309 / 309 一致。

---

## 4. 子切片 `S1.4b-4`（`T-2`：全包 `allow_effects`、跨包双重门禁与 `[ffi]` 强制登记 `E0505`）

### 4.1 规范回填
1. **[`docs/design/specs/core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §5.1–§5.2（`T-2` / `G-14` / `G-20` / `G-26`）**：
   - 统一全包 `[package] allow_effects` 自身能力上界（所有包——无论是应用根包还是被依赖库包——均声明自身 `[package] allow_effects`，缺省为空集 `[]`；库包单独执行 `jenny check` 时直接对照自身上界验证，彻底解除 `G-26` 死锁）；
   - 回填跨包调用双重门禁（Gate 1 依赖边配额 $\text{Effects}(g) \cap \text{CAP\_TAGS} \subseteq P.\text{dependencies}[D].\text{allow\_effects}$ + Gate 2 调用方自身上界 $\text{Effects}(f) \cap \text{CAP\_TAGS} \subseteq P.\text{package}.\text{allow\_effects}$）、传递依赖 `A -> B -> C` 逐跳授权，以及高阶回调闭包效果归属构造点规则；
   - 回填 Stage 1 最小 `std` 5+1 子模块能力映射表（`std.io -> IO`、`std.fs -> FileSystem`、`std.net -> Net`、`std.env -> Env`、`std.process -> Process`、`std.math -> ∅`）；
   - 回填 `import c "<header>" as <alias>` 与 `Tapestry.toml` `[ffi]` 表的强制核对规则（缺登记或头文件不匹配报 `E0505_UNDECLARED_FFI_IMPORT`，悬空未使用 `[ffi]` 条目报 `E0514_INVALID_PACKAGE_MANIFEST`），并明确 `[ffi].<alias>.effects` 声明的非 `Unsafe` 能力标签**不受 `mask [Unsafe]` 消解**。
2. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.3、附录 A & [`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.4**：
   - 在 `surface/02 §4.3` 与附录 A 补齐 `[ffi]` 表规则、`E0505` 校验与跨包双重门禁公式；
   - 在 `next/01 §1.4` 明确 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT` 读取 Trait 定义包自身的 `[package] allow_effects`。
3. **[`docs/design/specs/next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)**：
   - 将 `E0505`（`E0505_UNDECLARED_FFI_IMPORT`）由 `预留` 升格为 `现行` 并运行 `diag-sync`。

### 4.2 编译器与语料落地
1. **[`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)**：
   - 在 `parseToml` 中解析 `[ffi]` 表（校验重复别名、未知内联键、非空 `headers` 数组与合法 `effects` 标签，违例报 `E0514_INVALID_PACKAGE_MANIFEST`）；
   - 在 `loadPackage` / `loadPkgDir` 中分离存储各包自身 `[package] allow_effects`（`grants`）与跨包依赖边配额（`depEdgeGrants`、`stdGrantsByPkg`），并递归装载传递依赖 `A -> B -> C`；
   - 在 `checkModuleGraph` 中对无清单模式下的 `import c`、未登记 `[ffi].<alias>` 或 `<header>` 未列入 `headers` 报 `E0505_UNDECLARED_FFI_IMPORT`，对包内未使用的悬空 `[ffi]` 条目报 `E0514_INVALID_PACKAGE_MANIFEST`。
2. **[`compiler/src/verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)**：
   - 在 `scanExpr` 中将 `[ffi].<alias>.effects` 注入调用点（`Unsafe` 可被 `mask [Unsafe]` 消解，其余能力标签不受 `mask [Unsafe]` 消解），并记录跨包调用边 `crossCallSites`；
   - 在 `inferEffects` 中同时执行 Gate 2（包自身 `[package] allow_effects`）、Gate 1a（`[dependencies] std` 配额）与 Gate 1b（跨包 `P -> D` 依赖边配额）。
3. **语料与单测**：
   - 为现有 5 处 `import c` 语料（`E0204-N1`、`E0204-N3`、`E0204-P1`、`E0204-P2`、`W0710-N1`）的 `Tapestry.toml` 补齐 `[ffi]` 登记；
   - 新增 [`compiler/tests/spec_corpus/E0505/E0505-N1/`](../../compiler/tests/spec_corpus/E0505/E0505-N1/case.jn)、[`E0505-N2/`](../../compiler/tests/spec_corpus/E0505/E0505-N2/case.jn)、[`E0505-P1/`](../../compiler/tests/spec_corpus/E0505/E0505-P1/case.jn)；
   - 在 [`compiler/tests/sema/flow_summary_tests.ts`](../../compiler/tests/sema/flow_summary_tests.ts) 新增 `T34`、`T35`、`T36`。

### 4.3 回测结果与 `S1.4b` 总验收结论
- `node compiler/tools/regress.ts`：**25 / 25 全部通过**（`E2` 110 码 / 18 别名，`E9` 152 通过，`E11` 14 通过，`E16` 297 条 `run` 222/222 通过、覆盖 103/103 码，`E19` `tsc` 0 错误，`E23` 384 单元健全性缺陷 0/0，`E24` 健全性缺陷 0/0、疑似误拒率 63.7%）；
- `node compiler/tools/regress.ts --catalog`：309 / 309 一致；
- [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 统计：**已回填 25 条 / 保守暂行 0 条 / 待裁定 0 条 / 待落地 3 条（`G-03`、`G-04`、`G-05` 属后续阶段）**。阶段 1 规范缺口 100% 闭环，正式解锁 `S1.5` 阶段 1 独立复验。
