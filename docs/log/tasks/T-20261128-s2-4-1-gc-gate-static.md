# 任务日志：T-20261128-s2-4-1-gc-gate-static

- **任务**：`S2.4-1` 放开 `gc` 族门禁，补全定型与静态规则（`Q1`～`Q6`、`Q10`、`Q11`、`E0208` / `E0213` / `E0215` / `E0335` / `E0353`、`D297`、`G-43` 回填、`G-44`）
- **批次**：`B-20261128-s2-4-1-gc-gate-static`
- **工作分支**：`orch/T-20261128-s2-4-1-gc-gate-static`（起点基线 `origin/develop` = `d2975cdd`）
- **交接单**：[docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../handoff/T-20261128-s2-4-1-gc-gate-static.md)
- **当前状态**：第 0 步设计卡修订完成（已落盘用户裁定 A 与第 0 步复核全部 18 项返工/口径补充），待独立验收线复核（`STEP0_REVIEW`）；本阶段未修改任何编译器源码、规范、内建或语料。

---

## 0. 设计卡总览（改什么 / 不改什么 / 连带修复项 / Fuzz 种子规划）

### 0.1 改什么

1. **全族门禁放开（2 处语法规则）**：
   - `compiler/src/syntax/types/index.ts`（L25）：`TypeRef` 门禁排除 `gc`（整族放开 `gc T` / `gc? T` / `gc(weak) T` / `gc dyn Trait` / `gc? dyn Trait` / `gc fn(...)` / `gc? fn(...)`）。
   - `compiler/src/syntax/new_expr/index.ts`（L126）：`NewExpr` 门禁排除 `gc`（放开 `new gc ...` 与 `new gc fn[...] ...`）。
   - 保持 `NewHeadRecovery`（`new gc(weak) ...`，`syntax/new_expr/index.ts:113-118`）在默认模式下仍报 `E0109`、`--allow-vnext` 下报 `E0307`（不动 `ebnf_sync.ts` 文法与产生式门禁）。
2. **新建独立子目录 `compiler/src/verify/gc/`（结构防线）**：
   - 集中承载 `gc` / `gc(weak)` / `gc dyn` / `gc fn` 的定型、内建方法、自动特征、Q1～Q6/Q10/Q11、`E0208`/`E0213`/`E0215`/`E0335`/`E0353` 与运行时 fail-closed 判别逻辑；`ownership_checker.ts`、`decl_check/*`、`borrow_cfg/*`、`backend/js/gen.ts` 仅加薄调用钩子，不向大文件堆砌大块新逻辑。
3. **补全 `gc` 静态语义、定型与所有权规则**：
   - **Q1**（[core/02 §2.5](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 矩阵、[core/02 §2.3.1](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 第 3 条、[next/03 §9](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)）：默认只读绑定 `g: gc T`（含收窄后 `gc? T`、`@tls static` 根——`@tls static` 语料属 vnext 按 `--allow-vnext` 标注）允许通过字段写、下标写 `g[i] = v`、`mut self`、`bar(mut *g)`、`*g = rhs`、`*g op= rhs` 修改目标对象内容，但 `g = other` / `bar(mut g)` / 只读外层结构体的 `outer.f = other_gc` 仍报 `E0106`；穿过 `gc` 后的只读卫兵/视图子路径仍报 `E0106`。
   - **Q2**（`CopyLike` + `*g` 解引用 + `E0208_MOVE_OUT_OF_SHARED_GC`）：`gc T` / `gc(weak) T` / `gc dyn` / `gc fn` 在 `borrow_cfg` 与 `ownership_checker` 中均纳入 `CopyLike`（`own` 形参实参免 `own` 关键字、不触发 `E0201`/`E0211`）；非空 `gc T` 的 `*g` 解引用允许只读借出 `foo(*g)`、可变借出 `bar(mut *g)`（`val g` 与默认只读形参均零诊断）、原位覆写 `*g = rhs` / `*g op= rhs`（零诊断），同调用静态同根 `f(mut *g, *g)` 报 `E0106`，`gc dyn` 上 `*d = ...` 报 `E0345`（`core/02 §2.3.1` 第 2、3 条）；对 `*g` 或经 `gc` 路径字段/下标执行 `own` 移出（含 `for own x in own *g`）、模式载荷标 `own`（`if *g is Node { u: own b }`）或一般右值 `UniqueMove` 读出（`val x = *g`、`return *g`）一律报 **`E0208_MOVE_OUT_OF_SHARED_GC`**；对已成立的非拥有借用绑定 `b`（`if *g is Node { u: b }`）在体内写 `own b` 沿用既有 `E0211`（`core/02 §3.1` 第 4 条），不自行改码。
   - **Q3 + `G-43` + `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**（三个检查点全覆盖）：
     - ① 经 `gc` 路径调用返回视图的内建方法（如 `d.title.as_str()`、`gc_obj.items.as_slice()`，`selfPlace` 路径）→ `E0215`；
     - ② `gc` 对象、经 `gc` 路径到达的任何位置（含字段 `g.btn`、下标 `g.arr[i]`、`*g`、模式解构借用绑定 `b`、`for` 的 `UniqueMove` 借用元素）、`gc dyn Trait` 擦除为栈 `dyn Trait` / `mut dyn Trait`，以及 `*gc_fn` / `gc fn → fn(...)` → `E0215`（`*gc_dyn` 报 `E0345`；`for` 遍历本身按 `next/03 §8.4` 在静态层不报 `E0215`）；
     - ③ 调用点变体（`core/03 §3.7`、`next/03 §8.1`）：同步调用的实参路径穿过 `gc`（含 `foo(*g)`、`foo(g.f)`），且被调方摘要（`flowImpls` / `flowContractEdges`）存在 `Place(p) → d` 边时在调用点报 `E0215`；不流出视图的调用（如 `len(g.items)`）零诊断；`async` 调用改由见证锚定根 `{w}` 处理，不在本单报 `E0215`。
   - **Q4**（身份语义与自动特征）：`gc T`（含 `gc? T`、`gc dyn`、`gc fn`）按底层托管指针身份实现 `Clone + Eq + Hash`（非 `Default`、非 `Ord`），作为泛型实参时按 `gc U` 自身的 `Eq + Hash` 满足约束、不经 `U` 脱壳（`next/01 §1.2` 第 3′ 条）；`gc(weak) T` 实现 `Clone + Default + Eq`（非 `Hash`、非 `Ord`）；`==`/`!=` 仅允许同型 `gc`/`gc(weak)` 间或与 `null` 比较，禁止 `gc T == T`（`E0345`，提示 `*a == *b`）；有序比较 `<`/`<=`/`>`/`>=` 报 `E0339`，作 `<K: Ord>` 泛型实参报 `E0515`（`next/01` L100）。
   - **Q5**（`gc(weak)` 内置可空 + `E0353_REDUNDANT_GC_WEAK_NULLABLE` + `E0304` + `E0305`）：源码及单目标非泛型别名展开的 `gc(weak)? T` 报 **`E0353_REDUNDANT_GC_WEAK_NULLABLE`**；源码位 `gc(weak) dyn Trait` / `gc(weak) fn(...)` / `gc(weak) T?`（内层可空）报 `E0304`；无约束泛型外层 `T?` 代入 `gc(weak) U` 与 `struct W<T> { w: gc(weak) T }` 代入 `dyn`/`fn`/`T?` 在泛型实例化点均走现有 `post_inst.ts` 的 `outer_nullable` / `ref_ctor_matrix` 行报 **`E0305`**（依据 `next/03 §5.1`、`next/08 E0353/E0305`、`formal/JennyCore/Predicates.lean` `gcWeakOptDiag .inst → E0305`）；`null` 可直接赋给 `gc(weak) T` 及作默认字段值；`gc(weak) T` 上 `is null` 保持 `E0345` 并加 `G-40` 提示（改用 `== null` / `upgrade()`）。
   - **Q6 + `D297` + `G-44`**（`core/02 §2.5` 矩阵、`next/01 §2.1` L363）：
     - 在 `library/builtin/domains.jni` 中将 `GcRef<T>` 拆分为 `impl<T: Boxable> GcRef<T> { pub fn weak(self) -> gc(weak) T }` 与 `impl<T> GcRef<T> { clone, eq, hash }`，运行 `builtin-sync` 同步 `next/10` 与 `builtins.gen.ts`；
     - **`gc T` 与 `gc dyn Trait`** 方法分派：先查内建闭集（`GcRef`：`weak`/`clone`/`eq`/`hash`，其中 `gc dyn` 调 `.weak()` 校验 `T: Boxable` 失败报 `E0515`），未命中再自动脱壳一层（`gc T` 查 `T` 的 `self`/`mut self` 方法，`gc dyn Trait` 走 trait 虚表方法）；`own self` 一律报 `E0211`；两层都未命中报 `E0339`；同名冲突报 `E0345`/`E0346` 时附 `(*g).m(...)` 提示；
     - **`gc(weak) T` 与 `gc fn(...)`** 方法分派：只查内建闭集，不自动解引用，未知方法直接报 `E0339`（根治 `D297`），`gc fn` 调 `.weak()` 报 `E0515`（`G-44`）；
     - **下标穿透**：`g[i]` / `g[i] = v` 同 `heap` 自动穿透一层（`core/02 §3.5` L289）。
   - **Q10**（`new gc fn[...]` 捕获）：完全对齐 `new heap fn[...]`（`next/00` 脚注）——裸捕获报 `E0205`；`[copy x]` 不满足 `TrivialCopy ∨ SharedValue` 报 **`E0225`**（不新造码）；`[own x]` 对 `TreeOnly` 报 `E0335`（含泛型实例化后 `POST_INST_EXPR_RULES`）。
   - **Q11**（`new gc own p` / `new handle own p`）：`p: heap T` 时因 `heap T` 非 `Boxable` 报 `E0515` 并提示改写 `own *p`。
   - **`E0213_DROP_HOOK_ON_GC_TYPE`**（`Drop` 钩子排斥 `MayContainStrongGc ∨ TreeOnly`，以 `next/03 §11` 第 2 条为准）：在 `decl_rules.ts`（具体类型定义处）与 `post_inst.ts`（`POST_INST_DECL_RULES` 泛型单态化后）检查，覆盖含 `gc T` / `gc? T` / `Vec<gc T>` / `gc dyn` / `gc fn` / `heap dyn` / `heap fn`（保守为真）以及仅含 `TreeOnly` 字段的宿主，命中报 **`E0213_DROP_HOOK_ON_GC_TYPE`**。
   - **`E0335_TREE_ONLY_IN_NON_TREE_STORAGE`**（按用户裁定 A 与现行 `handle` 严格对齐）：构造位 `new gc`、`gc dyn` 擦除、`new gc fn[own ...]` 捕获（具体直写 + 泛型 `POST_INST_EXPR_RULES`）以及泛型实例化类型位（`POST_INST_TYPE_RULES` 新增 `gc_tree_only`）报 `E0335`；具体非泛型类型标注位（如 `struct S { c: gc Cache }`）暂不拦截，统一留待 `D301` 与 `handle` 一并收口。
4. **§2.7 运行时 Fail-Closed 防线（临时措施，随 `S2.4-3` 退役）**：
   - 复用 `compiler/src/backend/js/gen.ts` 既有的 `Unsupported` 异常与 `this.unsupported: string[]` 通道（生成 `throw new J.Unrunnable(...)`，绝不另起旁路），在 `emitFn` / `emitConst` / `emitTest` 等生成入口覆盖全部 `inputs`（含 `run.ts:557` `dependencyInputs` 带进来的依赖模块），对任何真正进入运行时的 `gc` 构造/值/签名（含跨模块含 `gc` 类型的声明）报错，跳过编译期常量 `TypeQueryExpr`（如 `sizeof<gc fn(...)>()`）。实施阶段通过 `node tools/ledger_seq.ts alloc T 1 --task T-20261128-s2-4-1-gc-gate-static` 取号，以 `// TEMP(Txx)` 标注并在 `docs/ledger/compiler.md` 登记退役计划（`S2.4-3` 退役）。
5. **规范、生成物、台账、形式化差距表与测试同步（按交接单 §2.4 第 1～5 条与铁律 2、6）**：
   - ① `docs/design/specs/next/03_gc_and_managed_heap.md §8.6` 第 1 条「适用的借用」删去「擦除为栈 `dyn`」，并加来源注（`G-43` 方案 A，用户 2026-11-28）；
   - ② `docs/design/specs/next/08_diagnostics_registry.md` `E0215` 判定列补「经 `gc` 路径到达的位置（含字段，如 `use_dyn(g.btn)`）擦除为栈 `dyn` / `mut dyn`」，然后跑 `diag-sync`；
   - ③ `docs/design/specs/next/01_traits_and_generics.md §2.1` 同步一句交叉说明与反例；
   - ④ `docs/design/specs/next/08_diagnostics_registry.md` 状态列 `E0353` 改为 `vnext`，`E0208` / `E0213` / `E0215` / `E0335` 判定列标「已实现」（跑 `diag-sync` 同步 `registry.gen.ts` 与 `compiler/tests/diagnostics/run_tests.ts`）；
   - ⑤ 台账只追加状态、绝不写「关闭」（铁律 6）：`docs/ledger/spec_gap_ledger.md` 中 `G-43` 追加「`→ 已回填并实现，待独立验收`」、`G-44` 追加「`→ 已回填并实现，待独立验收`」；`docs/ledger/compiler.md` 中 `D297` 卡片状态轨迹末尾追加「`→ 已修，待独立验收`」且总览行改为「待验收」，`D126` 卡片状态轨迹补记 ② 中 `gc(weak) dyn/fn` 两格随本单推进、待独立验收，另登记新 `TEMP(Txx)`；
   - `docs/design/specs/tests/35_k0_axiom_examples.md`：`A9-N1`（`E0215`）与 `A10-N1`（`E0335`）切为 `mode=run` 并更新覆盖表与实测表；
   - `compiler/tools/formal_diff.gaps.json`：移除 4 条 `compiler_lags`（`mat.opt.gcWeak`、`mat.alias.opt.gcWeak`、`mat.gcWeak.dyn`、`mat.gcWeak.fn`），要求 `E42` 全绿且不改形式化向量；
   - 既有语料迁移与升级：`E0109-N1/N4/N5/N6/N15/P3`、`E0207-N65.jn` 将占位 `gc` 切为仍门禁的 `shared` 并同步更新语料头注释（同步刷新 `E0301-N3/case.jn`、`E0301-N4/case.jn` 头注释里“改用仍 deferred 的 `gc`”的过时历史说明）；`E0208-N1/P1`、`E0213-N1/P1`、`E0215-N1/P1`、`E0335-N6` 去掉 `vnext: true` 并切 `mode: run`；`E0305-N33.jn`、`E0307-P1.jn` 去掉 `vnext: true`；更新 `c1_gate/run_tests.ts` 与 `diagnostics/run_tests.ts`；补齐全部五维新语料（一格一文件）。

### 0.2 不改什么

- **不做 `S2.4-2`**：不实现跨 `gc` 循环引用静态检测（`W0308`、`gc_policy` / `gc_cycles` 与 `E0520` 保留给 `S2.4-2`）。
- **不做 `S2.4-3`**：不实现 `jrt` 托管堆运行时（RC 分配/释放/弱表/循环检测、`GC_CYCLE_LEAK_DETECTED`、`gen.ts` `gc` 代码生成）。
- **不做 `S2.5`**：不实现 `KA`/`KB` 运行期守卫织入与静态消除，以及泛型体内未实例化类型形参的 `KA`/`KB` 检查，但在 §4.2 显式列出全量清单并靠 `gen.ts` 守卫挡住执行。
- **不改 `shared` / `raw` / `@tls` / `NewHeadRecovery` 门禁**：仍由 `E0109` 拦截。
- **不顺手改 `handle` 的既有 `D301` 行为**：按用户裁定 A，`gc` 与 `handle` 严格对齐，不触碰 `handle` 类型位既有 `E0335` 语义及 `E0106-N63`、`E0227-N35..N37`，统一留待 `D301` 收口。

### 0.3 连带修复项（已获验收线确认纳入，修法：**根本**）

- **基线小漏洞：`new handle own p`（`p: heap T`）遗漏 `E0515`（Q11 同源）**
  - **实测证据**：基线对 `fn f(own p: heap A) -> handle(own) A { return new handle own p }` 实测输出 `OK(0)`（静默通过）。
  - **根因**：`compiler/src/verify/decl_check/check.ts:1556-1567` 调用 `checkRefCtorInnerBoxable`，而 `bounds.ts:483` 对 `isRefCtor(innerResolved)` 直接 `return`（假设 `walkTypes` 已对类型标注报 `E0304`，但 `NewExpr` 表达式位置没有 `walkTypes` 报 `E0304`）；同时 `compat.ts` 把 `handle(own) heap A` 与期望 `handle(own) A` 的内层 `heap A → A` 误判为 `HeapUnbox` 通过。
  - **修法性质**：**根本解决**（在 `NewExpr` 载荷 `Boxable` 检查入口直接拒收非 `Boxable` 载荷并提示 `own *p`，不留临时补丁；满足 `implementation_sop.md §4.3` 全部 4 项门槛，依据 `core/02 §2.2.1` 第 3 条明文）。

### 0.4 Fuzz 种子规划（编排模式 §4b）

- 本批次号段：`[420293000, 420294000)`；经查全局 `docs/tests/fuzz_seeds.json`，`420293000` 未被占用。
- **实施阶段（`IMPLEMENTING`）计划**：新建批次表 `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/fuzz_seeds.json`，顺序分配 `420293000`（`phase: "IMPLEMENTING"`），绝不修改全局 `docs/tests/fuzz_seeds.json`。

---

## 1. 结构设计卡（`compiler/src/verify/gc/` 与 `post_inst.ts` 接入）

### 1.1 文件拆分与公开接口

参照 `compiler/src/verify/arena/` 建独立目录 `compiler/src/verify/gc/`，**严禁导入 `compiler/src/backend/`**（反向仅由 `backend/js/gen.ts` 单向导入只读 AST 判定辅助函数）：

| 文件 | 职责 | 导出接口 | 调用方 |
| :--- | :--- | :--- | :--- |
| `compiler/src/verify/gc/gc_typing.ts` | Q4/Q5/Q6/Q11/`D297`/`G-44`/`E0353`/`E0304`/`E0335` 定型与内建查询（直接读取 `BASE_BUILTIN_INDEX`，**零平行状态表**） | `isStrongGcType(t)`、`isGcWeakType(t)`、`isGcDynType(t)`、`isGcFnType(t)`、`isGcFamilyType(t)`、`checkGcNullableRedundancy(t, aliasMap, report)`（源码位 `E0353`）、`checkGcWeakInner(t, report)`（源码位 `E0304`：`dyn`/`fn`/`T?`）、`checkGcTraitImpl(t, traitName)`（Q4 `Clone`/`Eq`/`Hash`/`Default`/`Ord`，不经内层 `U` 脱壳）、`checkGcEqOperands(op, lt, rt, report)`（Q4）、`checkGcMethodCall(hostTy, methodName, ...)`（Q6/`D297`/`G-44`：`gc T`/`gc dyn` 先内建后脱壳一层、`gc(weak)`/`gc fn` 仅内建、同名冲突附 `(*g).m(...)` 提示）、`checkNewRefOwnPayloadBoxable(ctor, payloadTy, span, report)`（Q11） | `decl_check/bounds.ts`、`decl_check/compat.ts`、`decl_check/literals.ts`、`decl_check/member_access.ts`、`decl_check/check.ts`、`decl_check/synth.ts`、`decl_check/patterns.ts`、`decl_check/post_inst.ts` |
| `compiler/src/verify/gc/gc_ownership.ts` | Q1/Q2/Q3/Q10/`G-43`/`E0208`/`E0213`/`E0215`/`E0335` 所有权、借用来源与 `Drop` 钩子规则 | `isGcCopyLike(t)`（Q2）、`pathCrossesGcEdge(place, env)`（Q1 穿透写判定，含 `g.f`/`g[i]`/`*g`/`mut self`，区分重绑并续查 `gc` 后只读卫兵）、`isGcOriginPath(expr, env)`（`G-43`/`E0215`/`E0208` 统一来源判别，覆 `*g`、字段/下标链、经 `gc` 产生的借用绑定 `lockSrc`）、`checkGcMoveForbidden(expr, env, report)`（`E0208`）、`checkGcViewFromBuiltinOrCall(call, argIdx, isAsync, env, report)`（`E0215` 第 ①/③ 检查点）、`checkGcEraseToStackDynOrFn(expr, targetTy, env, report)`（`E0215` 第 ② 检查点）、`checkDropHookNoGcOrTreeOnly(typeExpr, predIx, span, report)`（`E0213`）、`checkGcClosureCaptures(expr, env, predIx, report)`（Q10 `E0205`/`E0225`/`E0335`） | `borrow_cfg/types.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`decl_check/decl_rules.ts`、`decl_check/check.ts`、`decl_check/call_sig.ts`、`decl_check/post_inst.ts` |
| `compiler/src/verify/gc/gc_runtime_guard.ts` | §2.7 `S2.4-3` 前运行时 Fail-Closed 判定（只读 AST/类型检查，不导入 `backend/`） | `findRuntimeGcUsageInItem(item, allDeclTypes)`（检查单个函数/常量/测试及其跨模块引用类型中真正进入运行时的 `gc` 构造/值/签名，自动跳过 `TypeQueryExpr` 如 `sizeof<gc fn(...)>()`） | `backend/js/gen.ts`（`TEMP(Txx)` 守卫，复用 `Unsupported` 通道） |
| `compiler/src/verify/gc/index.ts` | 统一桶导出 | 重导出上述 3 个模块的公开符号 | 同上 |

### 1.2 `post_inst.ts` 规则表接入点（不修改遍历框架）

复核 `compiler/src/verify/decl_check/post_inst.ts`（S2.4-prep 已抽象三张声明式规则表），本单**只往规则表追加必要行**，不重复既有 `E0305` 规则：

1. **`POST_INST_DECL_RULES` 新增 1 行**：
   - `drop_hook_gc_or_tree_only`：对实例化后的具体类型检查若该类型定义了用户 `fn drop(own self)` 钩子，则调用 `predicates.ts` 的 `mayContainStrongGc` 与 `treeOnly`；任一为 `"yes"` 时报 `E0213_DROP_HOOK_ON_GC_TYPE`。
2. **`POST_INST_TYPE_RULES` 新增 1 行（不新增 Q5 的两行）**：
   - `gc_tree_only`（**用户裁定 A 已拍板**）：参照既有 `handle_tree_only`（`post_inst.ts:219`）对实例化后 `gc T` 检查 `treeOnly(T) === "yes"` 报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`（具体非泛型类型标注位暂与 `handle` 对齐留待 `D301` 统一收口）。
   - **Q5 泛型实例化点直接复用既有两行，报 `E0305`**：现有 `post_inst.ts` 的 `outer_nullable` 行（`isForbiddenOuterNullable` 已含 `gc(weak)`）与 `ref_ctor_matrix` 行（`allowsErasedInner` 对 `weak` 不豁免 `dyn`/`fn`/`T?`）已经覆盖 `type Opt<T> = T?` 代入 `gc(weak) S` 与 `struct W<T> { w: gc(weak) T }` 代入 `dyn`/`fn`/`T?`，并在实例化点报 `E0305`——严格符合 `next/03 §5.1`、`next/08`（`E0353`/`E0305`）与 `formal/JennyCore/Predicates.lean`（`gcWeakOptDiag .inst → E0305`）；门禁放开后用专门语料验证生效。
3. **`POST_INST_EXPR_RULES` 新增 2 行**：
   - `new_expr_gc_tree_only`：参照 `new_expr_handle_tree_only`（`post_inst.ts:275`），泛型函数内 `new gc ...`（含 `gc dyn` 擦除）实例化后载荷为 `TreeOnly` 报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`。
   - `new_gc_fn_capture_tree_only`：泛型函数内 `new gc fn[own x](...)` 实例化后 `x` 类型为 `TreeOnly` 报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`。

### 1.3 架构红线核查（E37 / E40 / 零平行状态表）

- **零平行状态表**：`gc T` / `gc(weak) T` 内建方法集合与 `T: Boxable` 约束完全来自 `library/builtin/domains.jni` → `builtin-sync` → `BASE_BUILTIN_INDEX.methods["gc T"]` / `["gc(weak) T"]`；`gc` 谓词真值表复用 `compiler/src/verify/predicates.ts`；诊断常量严格以 `diag-sync` 生成的 `registry.gen.ts` 为单一真值源（铁律 2）。
- **无模块级可变状态（E37）**：`verify/gc/*` 所有函数纯输入参数驱动，零模块级 `let` / 可变 `Map` / 缓存。
- **Trait 边界展开（E40）**：所有泛型形参边界校验统一走 `expandTypeParamConstraints`。

---

## 2. 全链路触点清单与检索口径

### 2.1 检索口径（供验收线同口径复核）

- **检索目录**：`compiler/src/`、`library/builtin/`、`compiler/tools/`、`compiler/tests/`、`docs/design/specs/`、`docs/tests/`、`docs/ledger/`（排除 `docs/design/archive/`、`node_modules/`、`.git/`）。
- **检索关键词 / 正则**：
  1. 全库 `.jn`/`.jni` 语法/语义影响面：`rg -l '\bgc\b' compiler/ library/ docs/tests/ docs/design/specs/tests/`（实测 60 个文件，另含 `E0109-P3/case.jn` 及多文件用例依赖 `lib/mod.jni` 共 65 份全量检查）。
  2. 编译器内所有 `gc` / `E0109` 延迟门禁假设注释：`grep -rn "E0109\|门禁\|vnext\|gc" compiler/src/verify/ compiler/src/sema/ compiler/src/syntax/ compiler/src/backend/ compiler/runtime/ | grep -E "gc|E0109"`。
  3. 全库 `Drop` 钩子影响面：`rg -l 'fn drop\s*\(' compiler/ library/ docs/tests/`，再对每个文件用 `predicates.ts` 的 `baseIndex` + `predicate(ix, "mayContainStrongGc"|"treeOnly", ...)` 实测。

### 2.2 全链路触点清点表

| 阶段 / 模块 | 文件与位置 | 动作 | 说明 |
| :--- | :--- | :--- | :--- |
| 语法门禁 | `compiler/src/syntax/types/index.ts:25` | **改** | `ref.ctor !== "gc"` 放开 `gc` 全族类型 |
| 语法门禁 | `compiler/src/syntax/new_expr/index.ts:126` | **改** | `ctor !== "gc"` 放开 `new gc` / `new gc fn`；L113 `NewHeadRecovery` **不改**（`new gc(weak)` 仍门禁） |
| 语法 / EBNF | `compiler/src/grammar/ebnf_sync.ts` | **不改** | `gc` 产生式与 `NewHeadRecovery` 已在 S2.4-0 对齐 |
| 内建蓝图 | `library/builtin/domains.jni:11-50` | **改** | `G-44`：拆出 `impl<T: Boxable> GcRef<T> { pub fn weak }`；跑 `builtin-sync` 同步 `builtins.gen.ts` 与 `next/10` |
| 内建索引 | `compiler/src/sema/builtin_sync.ts`、`builtin_index.ts` | **不改** | 已原生支持同宿主多 `impl` 块不同 `typeParamBounds`（`builtin_sync.ts:1936-1944`、`builtin_index.ts:266-325`） |
| 布局 / TypeId | `compiler/src/sema/type_id.ts:236,255,425,429` | **不改** | 已完整支持 `gc T` / `gc(weak) T` / `gc fn` / `gc dyn` 尺寸对齐与强指针排布 |
| 良构性 | `compiler/src/verify/type_wellformed.ts` | **不改** | `gc` 无属主具名类型名，无额外门禁名需撤除 |
| 谓词表 | `compiler/src/verify/predicates.ts:449,480,508,516,551,588,621` | **不改** | `treeOnly`、`mayContainStrongGc`、`needsDrop`、`isTrivialCopy`、`canPassToArena`、`isBoxable` 对 `gc`/`gc(weak)` 已完备 |
| 跳过审计 | `compiler/src/verify/skip_audit.ts:44` | **改** | 从 `DEFERRED_CTOR_SLICE` 移除 `gc: "S2.4"`（保留 `shared`、`raw`） |
| 诊断常量 | `compiler/src/verify/decl_check/codes.ts` | **改** | 引入 `E0208_MOVE_OUT_OF_SHARED_GC`、`E0213_DROP_HOOK_ON_GC_TYPE`、`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`、`E0353_REDUNDANT_GC_WEAK_NULLABLE`（以 `diag-sync` 生成物为准）及中文修复建议（`D113`） |
| 边界与类型校验 | `compiler/src/verify/decl_check/bounds.ts` | **改** | ① 源码位 `gc(weak)` 内层 `dyn`/`fn`/`T?` 报 `E0304`（L1091）；② 源码位及单目标非泛型别名 `gc(weak)?` 报 `E0353`（L1109）；③ Q4 `gc`/`gc(weak)` 自动 Trait 判定（`Clone`/`Eq`/`Hash`/`Default`，不经 `U` 脱壳，`<K: Ord>` 报 `E0515`）；④ `gc dyn` 擦除查 `E0203`（视图）与 `E0335`（`TreeOnly`）；⑤ `bounds.ts:483` 保持 `walkTypes` 口径，由 `check.ts` 调 `gc_typing` 处理 `NewExpr` Q11 |
| 兼容与子类型 | `compiler/src/verify/decl_check/compat.ts:190-220` | **改** | 移除 `gc` 的 `return OK` 门禁兜底，接入强 `gc` / `gc(weak)` / `gc dyn` / `gc fn` 精确兼容、`NullLift`（`gc T → gc? T`、`null → gc(weak) T`）、禁止 `gc T ↔ T` / `gc T ↔ heap T` / `gc T ↔ gc(weak) T`、`gc dyn → dyn` 与 `gc fn → fn` 报 `E0215` |
| 字面量 / `null` | `compiler/src/verify/decl_check/literals.ts:154` | **改** | 允许 `null` 赋给 `gc(weak) T`（与 `gc? T`）作为合法初值与比较右值 |
| 成员与方法 | `compiler/src/verify/decl_check/member_access.ts` | **改** | 接入 `gc_typing.checkGcMethodCall`：① `gc T` 与 `gc dyn` 先查 `GcRef` 闭集（`gc dyn.weak()` 报 `E0515`），未命中再脱壳一层（`gc T` 查 `T` 方法、`gc dyn` 查 trait 虚表方法），同名冲突报 `E0345`/`E0346` 附 `(*g).m(...)` 提示，两层未命中报 `E0339`；② `gc(weak)` 与 `gc fn` 仅查内建闭集（`gc fn.weak()` 报 `E0515`，其余未知方法报 `E0339`，`D297`） |
| 类型合成 | `compiler/src/verify/decl_check/synth.ts:1000` | **改** | 保留 `gc`/`gc(weak)`/`gc dyn`/`gc fn` 构造器；支持 `*g`（强 `gc T`）解引用与下标 `g[i]` 自动穿透一层；`*gc_dyn` / `*gc_weak` 报 `E0345`；`*gc_fn` 报 `E0215`；`new gc` / `new gc fn` 合成对应 `TypeRef` |
| 表达式与语句检查 | `compiler/src/verify/decl_check/check.ts:1056,1536,1556` | **改** | ① 二元 `==`/`!=`/`<`..`>=` 接入 Q4；② `new gc` 载荷 `TreeOnly` 报 `E0335`、`own p`（`heap T`）报 `E0515`（Q11，连带根本修 `new handle own p`）；③ `new gc fn[...]` 接入 Q10（裸捕获 `E0205`、`[copy]` 非 `TrivialCopy ∨ SharedValue` 报 `E0225`、`own` 捕获 `TreeOnly` 报 `E0335`）；④ `dyn Trait` / `fn(...)` 实参/赋值/返回处调用 `gc_ownership` 检查 `E0215`（第 ② 检查点） |
| 模式匹配 | `compiler/src/verify/decl_check/patterns.ts:163` | **改** | `gc(weak) T` 上 `is null` 保持 `E0345` 并加 `G-40` 提示；`gc dyn` 向下转型复核复用 `dyn_downcast.ts` |
| 声明级规则 | `compiler/src/verify/decl_check/decl_rules.ts` | **改** | 具体类型 `fn drop(own self)` 调 `gc_ownership.checkDropHookNoGcOrTreeOnly` 报 `E0213_DROP_HOOK_ON_GC_TYPE` |
| 单态化后检查 | `compiler/src/verify/decl_check/post_inst.ts` | **改** | 按 §1.2 追加 `drop_hook_gc_or_tree_only`、`gc_tree_only`、`new_expr_gc_tree_only`、`new_gc_fn_capture_tree_only`；复用既有 `outer_nullable` / `ref_ctor_matrix`（`E0305`） |
| 未证归因 | `compiler/src/verify/decl_check/unprovable.ts:76,84,110` | **改** | 从延迟域 `gated` 判定集合中移除 `gc`（仅保留 `shared`/`raw`/`FiberLocal`） |
| 借用 CFG | `compiler/src/verify/borrow_cfg/types.ts`、`build.ts:175,826` | **改** | ① 为 `CoreType` 补 `gc` / `gc_weak` / `gc_dyn` / `gc_fn` 存储类（取代 `unknown`）；② `builtinSig` 在 `autoDeref` 前识别 `GC_REF` 内建方法（`weak`/`clone`/`eq`/`hash` 均为 `self`，防 `g.clone()` 误报 `E0211`）；③ `gc` 族归入 `CopyLike`；④ `build.ts:826` 仅保留 `shared`/`raw` 为 deferred |
| 所有权与借用检查 | `compiler/src/verify/ownership_checker.ts` | **改** | 薄钩子调 `verify/gc/gc_ownership.ts`：① Q1 `placeWriteError` 穿透写豁免（含 `g.f`/`g[i]`/`*g = rhs`/`mut *g`/`mut self`，保留 `f(mut *g, *g)` 同根 `E0106`）；② Q2 `*g`/`g.f` 移出、模式载荷 `own`、`UniqueMove` 读 `*g` 报 `E0208_MOVE_OUT_OF_SHARED_GC`，`gc T`/`gc dyn` 调 `own self` 报 `E0211`；③ **`E0215` 第 ① 检查点**（`callApply` L3054-3058 `rv === "selfPlace"`，拦 `d.title.as_str()`、`gc_obj.items.as_slice()`）；④ **`E0215` 第 ③ 检查点**（`callApply` L3061-3095 读 `this.impls`/`flowImpls` 与 `flowContractEdges`，同步调用实参穿过 `gc` 且摘要有 `Place(p) → d` 边时在调用点报 `E0215`，`len(g.items)` 零诊断，`async` 调用跳过不报）；⑤ **`E0215` 第 ② 检查点**（`ToDyn` / `dyn` / `fn` 传入 `gc` 及经 `gc` 的字段/借用绑定报 `E0215`）；⑥ L808/L1471/L3029/L3273/L4324/L4633 从 deferred `unknown` 口径移除 `gc` |
| 向下转型 | `compiler/src/verify/dyn_downcast.ts:3` | **核对** | 已支持 `gc dyn Tr`，随门禁放开验证正反例 |
| 效应推断 | `compiler/src/verify/effect_inferencer.ts:8` | **核对** | 已支持 `new gc → AllocGC`，补单测确认门禁放开后生效 |
| 覆盖与类型审计 | `compiler/src/verify/ty_coverage.ts`、`compiler/tools/ty_audit.ts` | **核对** | `gc` 放开后受 `ty_coverage` 与 `ty_audit --gate`（`regress E36`）硬守护；评估见 §4.3 |
| JS 代码生成 | `compiler/src/backend/js/gen.ts` | **改（TEMP）** | §2.7 运行时 Fail-Closed：复用既有 `Unsupported` / `this.unsupported` 通道覆盖全部 `inputs`（含 `run.ts` `dependencyInputs` 依赖模块），跳过 `TypeQueryExpr`（`TEMP(Txx)`，归 `S2.4-3` 退役） |
| 运行时与驱动 | `compiler/runtime/jrt.ts`、`compiler/src/backend/js/run.ts:474` | **核对 / 归 S2.4-3** | `run.ts:474` 对 `t.ctor === "gc"` 已抛 `NoDriver` 归 `unrunnable`；`jrt` 托管堆运行时归 `S2.4-3` |
| 形式化差距表 | `compiler/tools/formal_diff.gaps.json` | **改** | 清除 4 条 `compiler_lags`（`mat.opt.gcWeak`、`mat.alias.opt.gcWeak`、`mat.gcWeak.dyn`、`mat.gcWeak.fn`），要求 `E42` 全绿且不改向量 |
| 循环诊断 / 策略 | `W0308` / `E0520` / `gc_policy` | **归 S2.4-2** | 不在本单实现 |
| `KA` / `KB` 与泛型未实例化体 | `KA` / `KB` 隐式守卫 | **归 S2.5** | 见 §4.2 清单，本单靠 `gen.ts` 守卫挡住执行 |

### 2.3 `decl_check` / `verify` 中涉及 `gc` 被 `E0109` 门禁的既有注释清单

1. `compiler/src/verify/decl_check/literals.ts:154` → **更新实现与注释**：放行 `null` → `gc(weak) T` / `gc? T`。
2. `compiler/src/verify/decl_check/compat.ts:190,194,195,220` → **更新实现与注释**：移除 `gc` 豁免，补全 `gc` 族兼容规则，注释仅留 `raw`/`shared`。
3. `compiler/src/verify/decl_check/unprovable.ts:76,84,110` → **更新实现与注释**：移除 `gc`，仅保留 `raw`/`shared`/`FiberLocal`。
4. `compiler/src/verify/skip_audit.ts:44` → **删除 `gc: "S2.4"`**。
5. `compiler/src/verify/borrow_cfg/build.ts:175,826` → **移除 `gc`**，接入实 `CoreType`。
6. `compiler/src/verify/ownership_checker.ts:808,1471,3029,3273,4324,4633` → **逐处移除 `gc`**，字段移出（L3273）改为调 `gc_ownership` 报 `E0208_MOVE_OUT_OF_SHARED_GC`。
7. `compiler/src/verify/decl_check/bounds.ts:1109`、`post_inst.ts:7,178`、`synth.ts:1000`、`check.ts:1056,1556`、`decl_check/context.ts:215` → 接入具体检查并刷新注释。

### 2.4 `library/builtin/domains.jni` 中 `GcRef<T>` / `GcWeak<T>` 全部方法消费点表

| 宿主类型 | 内建方法 | 签名与约束 | 消费点与检查位置 |
| :--- | :--- | :--- | :--- |
| `GcRef<T>`（`gc T`） | `weak(self)` | `impl<T: Boxable>` → `gc(weak) T`（`G-44`） | `member_access.ts`（`gc_typing.checkGcMethodCall`：校验 `T: Boxable`，`gc dyn`/`gc fn` 报 `E0515`）；`borrow_cfg/types.ts`（`self`） |
| `GcRef<T>`（`gc T`） | `clone(self)` | `impl<T>` → `gc T` | `member_access.ts`（`gc T`/`gc dyn`/`gc fn` 均可用，同名冲突附 `(*g).clone(...)` 提示）；`borrow_cfg/types.ts`（显式识别 `self`，防误报 `E0211`） |
| `GcRef<T>`（`gc T`） | `eq(self, other: gc T)` | `impl<T>` → `bool` | `member_access.ts` + `check.ts`（Q4 `==`/`!=`）+ `bounds.ts`（`Eq` 自动满足，不脱壳） |
| `GcRef<T>`（`gc T`） | `hash(self)` | `impl<T>` → `u64` | `member_access.ts` + `bounds.ts`（`Hash` 自动满足，不脱壳） |
| `GcWeak<T>`（`gc(weak) T`） | `default()` | `impl<T: Boxable>` → `gc(weak) T` | `member_access.ts`（静态方法 `default()`）+ `bounds.ts`（`Default` 自动满足） |
| `GcWeak<T>`（`gc(weak) T`） | `clone(self)` | `impl<T: Boxable>` → `gc(weak) T` | `member_access.ts` + `bounds.ts`（`Clone`）+ `borrow_cfg/types.ts` |
| `GcWeak<T>`（`gc(weak) T`） | `eq(self, other: gc(weak) T)` | `impl<T: Boxable>` → `bool` | `member_access.ts` + `check.ts`（Q4 `==`/`!=`/`== null`）+ `bounds.ts`（`Eq`） |
| `GcWeak<T>`（`gc(weak) T`） | `upgrade(self)` | `impl<T: Boxable>` → `gc? T` | `member_access.ts` + `borrow_cfg/types.ts`（返回可空强 `gc? T`） |
| `GcWeak<T>`（`gc(weak) T`） | `is_alive(self)` | `impl<T: Boxable>` → `bool` | `member_access.ts` + `borrow_cfg/types.ts` |

---

## 3. 规则 × 位置 × 五维矩阵与起点实测

### 3.1 规则 × 官方五维矩阵（遵循 `acceptance_sop §3`、`implementation_sop §5 G2 ②`）

严格采用交接单 §2.6 与 `acceptance_sop §3` 定义的五维（**每条规则的每个适用格落独立文件，一格一个文件**；不适用格注明理由；第 ⑥ 列为附加组合交互格）：

- **① 本作用域直接声明**
- **② 成员导入与重命名**（`use pkg.{Item as Alias}`、`type` 别名）
- **③ 模块限定路径**（`pkg.Type`、`pkg.Tr`、限定变体模式）
- **④ 同名异源与局部遮蔽**（写成**成对同构探针**）
- **⑤ `.jni` 蓝图与 `.jn` 配对，以及泛型实例化**
- **⑥（附加列）组合交互**（分支收窄 / 模式解构 / 闭包捕获 / 多跳链路）

| 规则 / 诊断码 | ① 本作用域直接声明 | ② 成员导入与重命名 / `type` 别名 | ③ 模块限定路径 | ④ 同名异源与局部遮蔽（成对同构） | ⑤ `.jni` 配对 + 泛型实例化 | ⑥（附加）组合交互 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Q1** 穿透可写（`core/02 §2.5`、`§2.3.1`） | `val g: gc S` 改 `g.x = 1` / `g[i] = v` / `g.mut_m()` / `bar(mut *g)` / `*g = rhs` / `*g op= rhs` 通过；`g = g2` / `bar(mut g)` / 只读 `outer.g = g2` 报 `E0106`；`@tls static G: gc S`（`--allow-vnext`）改 `G.x = 1` 通过、重绑报 `E0106` | `type G = gc S` / `use p.{S as S2}`：`val g: G` 改 `g.x = 1` 通过、重绑报 `E0106` | `val g: gc p.S` 改 `g.x = 1` 通过、重绑报 `E0106` | 成对：内层局部 `val g: gc S`（可穿透改）vs 外层 `val g: S`（改字段报 `E0106`） | `.jni` 声明 `pub fn set(g: gc S)` 配 `.jn`；泛型 `fn set<T>(g: gc Box<T>, own v: T)` | 收窄 `if opt != null { opt.x = 1 }` 通过；穿过 `gc` 后的只读 `borrow T` 写字段仍报 `E0106` |
| **Q2 + `E0208`**（`core/02 §2.3.1` 第 2～4 条、`next/03 §9`） | 正例：`val g` / 只读形参 `bar(mut *g)` / `*g = rhs` / `*g op= rhs` / `Vec.push(g)` 零诊断；反例：`own *g` / `own g.u` / `val x = *g`（`UniqueMove`）/ `for own x in own *g` / `if *g is Node { u: own b }` 报 `E0208`；`f(mut *g, *g)` 报 `E0106`；`*gc_dyn = ...` 报 `E0345` | `type G = gc Node` + `use p.{Node as N}`：`own *g` / `own g.u` 报 `E0208` | `pkg.Node` 经 `gc pkg.Node` 写 `own g.u` / `if *g is pkg.E.A(own x)` 报 `E0208` | 成对：局部遮蔽 `g: gc Node`（`own *g` 报 `E0208`）vs 同名 `g: heap Node`（`own *g` 合法拆盒） | `.jni` 声明 `pub struct Node` + 泛型 `fn take<T>(g: gc Box<T>) -> T { return own g.v }` 实例化 `UniqueMove` 报 `E0208` | `if *g is Node { u: b }` 后体内写 `own b` 沿用既有 `E0211`（`core/02 §3.1` 第 4 条，非拥有绑定，不扩码） |
| **Q3 + `G-43` + `E0215`**（第 ①②③ 检查点） | ① `d.title.as_str()` / `g.items.as_slice()` 报 `E0215`；② `use_dyn(g)` / `use_dyn(*g)` / `use_dyn(g.btn)` / `gc dyn → dyn` / `*gc_fn` / `gc fn → fn` 报 `E0215`（`*gc_dyn` 报 `E0345`）；③ `foo(*g)`（被调摘要有 `Place(p)→ret`）报 `E0215`，正例 `len(g.items)` 零诊断；`async` 同步调不报 | `use p.{Widget as W}` + `type GN = gc Node`：`use_dyn(g.btn)` / `foo(*g)` 报 `E0215` | `use_dyn(g.btn)` 参数为 `dyn pkg.Widget`；`pkg.view_of(*g)` 摘要流出报 `E0215` | 成对：局部遮蔽 `g: gc Node`（`use_dyn(g.btn)` 报 `E0215`）vs 同名 `g: Node`（合法擦除） | `.jni` 暴露 `pub fn view(x: Node) -> str`（契约 `Place→ret`）配调用 `view(*g)` 报 `E0215`；泛型 `fn f<T: Widget>(g: gc T)` 实例化后 `use_dyn(*g)` 报 `E0215` | `if *g is Node { btn: b } { use_dyn(b) }` 报 `E0215`；`for item in g.items` 本身零诊断（`§8.4`），循环体内把 `UniqueMove` 借用 `item` 传 `use_dyn(item)` 报 `E0215` |
| **Q4** 身份语义与自动特征（`next/01 §1.2`） | `g1 == g2` / `w1 == null` / `w1 == w2` 通过；`g == v` 报 `E0345`；`g1 < g2` / `w1 < w2` 报 `E0339`；`gc U` 满足 `Eq + Hash` 而不要求 `U: Eq/Hash` | `type G = gc Item` + `use p.{Item as I}`：`G` 满足 `Eq + Hash + Clone`、`gc(weak) I` 满足 `Default + Clone + Eq` | `gc pkg.Item` 作 `pkg.check_eq_hash` 实参通过；作 `pkg.check_ord`（`<K: Ord>`）报 `E0515` | 成对：自定义局部 `trait Eq` 遮蔽 vs 内建 `Eq`（验证不走错 Trait 边界） | `.jni` 泛型 `fn check<K: Eq + Hash>(a: K, b: K)` 实例化 `gc Item` 通过；`<K: Ord>` 实例化 `gc Item` / `<K: Hash>` 实例化 `gc(weak) Item` 报 `E0515` | `gc dyn Tr` / `gc fn(...)` `==` 与 `hash` 通过；`HashMap<gc Item, i64>` 零诊断 |
| **Q5 + `E0353` + `E0304` + `E0305`** | `gc(weak)? S` 报 `E0353`；`gc(weak) dyn Tr` / `gc(weak) fn()` / `gc(weak) S?` 源码位报 `E0304`；`val w: gc(weak) S = null` 通过；`w is null` 报 `E0345`（带 `G-40` 提示）；`new gc(weak) S` 默认 `E0109` / vnext `E0307` | `type W = gc(weak) S; fn f(x: W?)` 报 `E0353`；`use p.{W as W2}; fn f(x: W2?)` 报 `E0353` | `fn f(x: pkg.W?)`（`pkg.W = gc(weak) S`）报 `E0353`；`gc(weak) dyn pkg.Tr` 报 `E0304` | 成对：局部 `type W = gc S`（`W?` 合法）vs 模块 `p.W = gc(weak) S`（`p.W?` 报 `E0353`） | `.jni` 签名含 `gc(weak)? S` 报 `E0353`；泛型实例化 `type Opt<T> = T?` 代入 `Opt<gc(weak) S>` 报 **`E0305`**，`struct W<T> { w: gc(weak) T }` 实例化 `dyn`/`fn`/`S?` 报 **`E0305`** | `Vec<gc(weak)? S>` 报 `E0353`；结构体默认字段 `parent: gc(weak) S = null` 通过 |
| **Q6 + `D297` + `G-44`**（`core/02 §2.5`、`next/01 §2.1` L363） | `gc T` / `gc dyn` 先查 `GcRef` 闭集、未命中脱壳一层（`gc dyn` 走 trait 虚表 `self`/`mut self`），`own self` 报 `E0211`，两层未命中报 `E0339`；`gc(weak)` / `gc fn` 只查内建闭集，未知方法报 `E0339`；`gc dyn.weak()` / `gc fn.weak()` 报 `E0515`；同名冲突（如 `T.clone(i64)`）报 `E0345`/`E0346` 附 `(*g).m(...)` 提示；下标 `g[i]` / `g[i] = v` 穿透一层 | `use p.{Node as N, Tr as T2}`：`gc N` / `gc dyn T2` 方法分派与 `.weak()` `E0515` 同判 | `gc pkg.Node` / `gc dyn pkg.Tr` 调 `self` / `own self` / `.weak()` / 未知方法 | 成对：同名 `struct A` 含 `clone(self, n: i64)`（与 `GcRef.clone` 同名冲突附 `(*g).clone` 提示）vs 不冲突方法 `foo(self)` | `.jni` 声明 `pub fn mk<T: Boxable>(g: gc T) -> gc(weak) T` 通过；无 `Boxable` 边界调 `g.weak()` 报 `E0515` | `g.clone()` 优先命中 `GcRef.clone(self)` 不误报 `E0211`；`gc T` 含 `T.weak(self)` 同名冲突时 `(*g).weak()` 合法穿透 |
| **Q10** `new gc fn[...]` 捕获 | 裸捕获 `new gc fn[c]` 报 `E0205`；`[copy u]`（`UniqueMove`）报 **`E0225`**；`[copy g]` / `[own h]` 通过；`[own tree_only]` 报 `E0335` | `use p.{Cache as C}`：`new gc fn[own c]`（`c: C` 为 `TreeOnly`）报 `E0335` | `new gc fn[own c]`（`c: pkg.Cache`）报 `E0335` | 成对：局部 `struct Cache { x: i64 }`（合法 `own` 捕获）vs `pkg.Cache`（`TreeOnly`，报 `E0335`） | `.jni` 返回 `gc fn(...)`；泛型 `fn mk<T>(own x: T) -> gc fn()` 实例化 `TreeOnly` 报 `E0335` | `new gc fn[copy c]() { c.count += 1 }`（Q1+Q10）通过；`new gc fn[copy w]() { w.upgrade() }` 通过 |
| **Q11** `new gc/handle own p` | `new gc own p` 与 `new handle own p`（`p: heap A`）报 `E0515` 并提示 `own *p`；`new gc own *p` / `new handle own *p` 通过 | `type HA = heap A`：`new gc own p` / `new handle own p` 报 `E0515` | `p: heap pkg.A` 写 `new gc own p` 报 `E0515` | 成对：局部 `type HA = A`（值类型，`new gc own p` 通过）vs `pkg.HA = heap A`（报 `E0515`） | `.jni` 返回 `heap A` 后构造；泛型 `fn wrap<T: Boxable>(own x: T) -> gc T` 实例化 `heap A` 报 `E0515` | `p: heap? A` 收窄后 `new gc own p` 仍报 `E0515`，`new gc own *p` 通过 |
| **`E0213`** `Drop` 钩子（`MayContainStrongGc ∨ TreeOnly`） | 含 `gc T` / `gc? T` / `Vec<gc T>` / `gc dyn` / `gc fn` / **`heap dyn`** / **`heap fn`** / **仅含 `TreeOnly`** 字段且定义 `drop` 均报 `E0213`；仅含 `gc(weak) T` 允许定义 `drop` | `type G = gc S` / `use p.{Cache as C}`：字段类型经别名含强 `gc` 或 `TreeOnly` 且定义 `drop` 报 `E0213` | `struct H { f: gc pkg.S }` / `struct H2 { c: pkg.Cache }` 定义 `drop` 报 `E0213` | 成对：局部 `struct Cache { x: i64 }`（可定义 `drop`）vs `pkg.Cache`（`TreeOnly`，定义 `drop` 报 `E0213`） | `.jni` 声明泛型 `struct Box<T> { x: T }` 有 `drop`，实例化 `Box<gc S>` / `Box<heap dyn Tr>` / `Box<Cache>` 报 `E0213`，`Box<gc(weak) S>` 通过 | `enum E { G(gc S), N }` 定义 `drop` 报 `E0213`；间接多层结构体嵌套含 `gc` 定义 `drop` 报 `E0213` |
| **`E0335`** `TreeOnly` 禁入 `gc`（裁定 A 与 `handle` 对齐） | `new gc Cache {}`、`new gc fn[own c]`、`gc dyn` 擦除 `Cache` 报 `E0335`（具体非泛型类型标注位暂与 `handle` 对齐留待 `D301`） | `use p.{Cache as C}` / `type W = Wrap`：`new gc C {}` 报 `E0335` | `new gc pkg.Cache {}` 报 `E0335` | 成对：局部 `struct Cache { x: i64 }`（`new gc Cache` 通过）vs `pkg.Cache`（`TreeOnly`，报 `E0335`） | `.jni` 暴露 `pub struct Cache`；泛型 `fn box_it<T: Boxable>(own x: T) -> gc T` 与 `struct W<T> { g: gc T }` 实例化 `Cache` 均报 `E0335`（`POST_INST_EXPR_RULES` + `POST_INST_TYPE_RULES` `gc_tree_only`） | `struct Wrap { c: Cache }` 传递 `TreeOnly` 报 `E0335`；`gc(weak)` 本身非 `TreeOnly` 不误报 |

> 注：以上全部 10 行 × 5 维均适用（无 `N/A` 格）；实施阶段按「一格一个文件」补齐语料。

### 3.2 起点基线实测数字（HEAD `d2975cdd`，未改任何代码）

1. **跳过门禁摸底**（`node compiler/tools/skip_gate.ts --census`）：总计 `2647` 单元（`700` 通过）；`reported: 133 (6 acc)`、`gated: 31 (0 acc)`、`external: 130 (79 acc)`、`capability: 125 (0 acc)`。
2. **补丁结构摸底**（`python3 compiler/tools/patch_census.py compiler`）：总计 `S=54 / F=22 / T=7 / R=283 / W=113 / K=38 / G=9`。
3. **关键大文件基线行数**：`ownership_checker.ts`: `4652` 行；`backend/js/gen.ts`: `5026` 行；`decl_check/check.ts`: `2601` 行；`borrow_cfg/build.ts`: `1668` 行。
4. **全库既有 `fn drop(` 受 `E0213` 影响摸底**：全库仅命中 **1 个文件**——`compiler/tests/spec_corpus/E0213/E0213-N1.jn`，**零泛型或既有正例误伤**。
5. **既有 `gap` 语料在 `--allow-vnext` 下的基线红态（4/4 全红）**：`E0208-N1.jn`、`E0213-N1.jn`、`E0215-N1.jn`、`E0335-N6.jn` 均返回 `OK(0)`。
6. **25 条定向基线探针（`--allow-vnext` 实测）**：全部按预期红态（误拒 / 漏报 / 错码，详数据与首版一致，已核实）。

---

## 4. 编号必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

### 4.1 按 AST 消费点系统清点（FC-1～FC-10）

- **FC-1（类型位良构性与构造器边界）**：
  - 源码位及单目标非泛型别名 `gc(weak)? T` 一律报 **`E0353_REDUNDANT_GC_WEAK_NULLABLE`**；
  - 源码位 `gc(weak) dyn Trait` / `gc(weak) fn(...)` / **`gc(weak) T?`（内层可空）** 一律报 **`E0304`**；
  - 泛型实例化点 `T?` 代入 `gc(weak) U` 与 `gc(weak) T` 代入 `dyn`/`fn`/`U?` 由现有 `post_inst.ts`（`outer_nullable` / `ref_ctor_matrix`）一律报 **`E0305`**；
  - 泛型实例化点 `gc T` 载荷为 `TreeOnly` 在 `POST_INST_TYPE_RULES`（`gc_tree_only`，裁定 A）报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`；
  - `skip_audit` 移除 `gc` 后不再允许 `gc` 落入 `unknown` 静默放行，受 `ty_coverage` 硬断言守护。
- **FC-2（`NewExpr` 分配与擦除消费点）**：
  - `new gc T { ... }` / `new gc own expr` 载荷含 `TreeOnly` 报 `E0335`（直写 + 泛型 `POST_INST_EXPR_RULES`）；
  - `new gc own p` / `new handle own p` 当 `p: heap T` 时在 `NewExpr` 入口直接报 `E0515`（提示 `own *p`），禁止被 `compat.ts` 的 `HeapUnbox` 静默吞掉；
  - `new gc` 擦除为 `gc dyn Trait` 时检查视图禁擦（`E0203`）与 `TreeOnly` 禁入（`E0335`）；
  - `new gc(weak) ...` 保持语法级拦截（默认 `E0109`、`--allow-vnext` `E0307`）。
- **FC-3（闭包构造 `ClosureExpr` 消费点）**：
  - `new gc fn[...]` 禁止裸捕获（`E0205`）；
  - `[copy x]` 不满足 `TrivialCopy ∨ SharedValue` 报 **`E0225`**（对齐 `new heap fn`）；
  - `[own x]` 校验非 `TreeOnly`（直写 + 泛型 `POST_INST_EXPR_RULES`，违者 `E0335`）。
- **FC-4（解引用与赋值 / 写目标 `UnaryExpr(*)`、`AssignStmt`、`CompoundAssignStmt`、`MutArg`、`IndexExpr`）**：
  - `*g` 仅对强 `gc T` 允许（产出借用位置）；`*gc_weak` / `*gc_dyn`（含 `*d = rhs`）报 `E0345`；`*gc_fn` 报 `E0215`；
  - `placeWriteError` 仅在路径**真正穿过 `GC_REF` 边**（`g.f = v`、`g[i] = v`、`*g = rhs`、`*g op= rhs`、`bar(mut *g)`、`g.mut_m()`）时豁免 `!b.mutable`（含 `@tls static` 与收窄后 `gc? T`）；整个 `val g` 重绑、`bar(mut g)`、只读外层结构体 `outer.g = other` 一律 `E0106`；穿过 `gc` 后继续向内扫描，遇只读卫兵/视图仍报 `E0106`；同调用静态同根 `f(mut *g, *g)` 报 `E0106`（`core/02 §2.3.1` 第 3 条）。
- **FC-5（移出消费点 `OwnExpr`、`CallExpr(own)`、`ReturnStmt`、`StructLit`、`ArrayLit`、`MatchExpr`、`IsExpr`）**：
  - `gc T` / `gc(weak) T` / `gc dyn` / `gc fn` 自身作为值传入 `own` 位置按 `CopyLike` 复制引用，不触发 `E0201`/`E0211`；
  - 对 `*g`、`g.f`、`g[i]` 执行 `own` 移出（含 `for own x in own *g`）、对 `*g` 的模式载荷标 `own`（`if *g is Node { u: own b }` / `match *g { Arm(own x) }`，依据 `core/02 §2.3.1` 第 4 条）或一般右值 `UniqueMove` 读出 `*g`（`val x = *g`、`return *g`），一律报 **`E0208_MOVE_OUT_OF_SHARED_GC`**；
  - 对不带 `own` 产生的借用绑定 `b`（`if *g is Node { u: b }`）在体内写 `own b` 或隐式移出，严格按 `core/02 §3.1` 第 4 条走既有 **`E0211`** 非拥有绑定变体（`ownership_checker.ts:3241-3246`），不自行扩码。
- **FC-6（视图与栈动态分发消费点——`E0215` 全部 3 个检查点）**：
  - **检查点 ①（内建返回视图方法，`next/03 §8.1`）**：`d.title.as_str()`、`gc_obj.items.as_slice()` 等 `selfPlace` 内建视图返回（`ownership_checker.ts:3054-3058`），实参路径穿过 `gc` 一律报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**；
  - **检查点 ②（擦除为栈 `dyn`/`fn`，`G-43` 方案 A + `Q3`）**：`gc` 对象、经 `gc` 路径到达的任何位置——含字段 `g.btn`、下标 `g.arr[i]`、`*g`、模式解构借用绑定 `b`（`if *g is Node { btn: b } { use_dyn(b) }`，依据 `G-43` 方案 A + `core/02 §2.3.1` 第 4 条 + `lockSrc`）、以及 `for item in g.items` 循环体内的 `UniqueMove` 借用元素（依据 `G-43` 方案 A + `next/03 §8.4` L565；注意 `for` 遍历本身静态层**不报 `E0215`**）——擦除为栈 `dyn Trait` / `mut dyn Trait` 或 `gc dyn → dyn` / `*gc_fn` / `gc fn → fn(...)`，一律报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**；
  - **检查点 ③（调用点变体，`core/03 §3.7`、`next/03 §8.1`）**：在 `ownership_checker.ts:3061-3095`（`callApply` 读取 `this.impls`/`flowImpls` 与 `flowContractEdges`）检查：同步调用的实参路径穿过 `gc`（含 `foo(*g)`、`foo(g.f)`）且被调方摘要有 `Place(p) → d` 边时，在调用点报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**；不流出视图的调用（如 `len(g.items)`）零诊断；`async` 调用改由见证锚定根 `{w}` 处理，不在本单报 `E0215`。
- **FC-7（方法调用、下标与二元运算消费点 `MethodCallExpr`、`IndexExpr`、`BinaryExpr`、`TypeBounds`）**：
  - `gc T` 与 `gc dyn Trait` 先查 `BASE_BUILTIN_INDEX` 封闭内建集，未命中再自动脱壳一层（`gc T` 查 `T` 方法、`gc dyn` 走 trait 虚表方法）；`g.clone()` 优先命中 `GcRef.clone(self)` 不误报 `E0211`；同名冲突报 `E0345`/`E0346` 附 `(*g).m(...)` 提示；`own self` 报 `E0211`；两层未命中报 `E0339`；
  - `gc(weak) T` 与 `gc fn(...)` 只查内建闭集、不脱壳，未知方法直接报 `E0339`（`D297`）；
  - `gc dyn` / `gc fn` 调 `.weak()` 校验 `T: Boxable` 失败报 `E0515`（抑制级联 `E0304`/`E0305`/`E0339`）；
  - `g[i]` / `g[i] = v` 自动穿透一层；
  - `==`/`!=` 禁止 `gc T == T`（`E0345`）；`<`/`<=`/`>`/`>=` 报 `E0339`；`gc U` 按自身 `Eq + Hash` 满足泛型边界、不经 `U` 脱壳，作 `<K: Ord>` 报 `E0515`；`gc(weak) T` 满足 `Default`/`Clone`/`Eq`、不满足 `Hash`/`Ord`（`E0515`）。
- **FC-8（模式匹配与条件收窄消费点 `IsExpr`、`MatchExpr`、`IfStmt`、`ForStmt`）**：
  - `if g != null` / `match` 收窄 `gc? T → gc T` 后，Q1 穿透写与 `gc` 来源传播保持有效；
  - `if *g is Pat { f: b }` / `match *g` 产出的借用绑定通过既有 `lockSrc` 保留 `gc` 宿主来源（供 FC-6 检查点 ② 与 FC-5 区分 `E0215` vs `E0211`）；
  - `gc(weak) T` 上 `is null` 保持 `E0345` 并带 `G-40` 修复建议；`gc dyn` 向下转型保持与 `dyn_downcast.ts` 一致。
- **FC-9（声明级析构消费点 `Drop` 钩子 `FnDecl`/`ImplBlock`）**：
  - 所有含 `fn drop(own self)` 的结构体/枚举（直写 `decl_rules.ts` + 泛型单态化 `POST_INST_DECL_RULES`），凡 `mayContainStrongGc === "yes" || treeOnly === "yes"`（含 `heap dyn`/`heap fn` 与仅含 `TreeOnly` 字段的宿主，以 `next/03 §11` 第 2 条为准）一律报 **`E0213_DROP_HOOK_ON_GC_TYPE`**；仅含 `gc(weak) T` 允许定义 `drop`。
- **FC-10（§2.7 运行时 Fail-Closed 防线，`backend/js/gen.ts` + `run.ts`）**：
  - **复用既有 `Unsupported` / `this.unsupported` 通道（绝不另起旁路）**：在 `gen.ts` 代码生成阶段对全部 `inputs`（天然覆盖 `run.ts:557` `dependencyInputs` 装载的全部依赖模块）检查 `emitFn` / `emitConst` / `emitTest` 及跨模块引用的含 `gc` 声明，只要真正进入运行时即抛出既有 `Unsupported("gc 托管堆运行时未实现，随 S2.4-3 落地", span)`，进入 `this.unsupported` 并生成 `throw new J.Unrunnable(...)`，运行期统一归类为 `unrunnable`；
  - **显式豁免编译期类型查询**：跳过 `TypeQueryExpr`（保护 `compiler/tests/builtins/run_tests.ts:674` 的 `sizeof<gc fn(i64) -> i64>()`）；
  - 实施阶段通过 `node tools/ledger_seq.ts alloc T 1 --task T-20261128-s2-4-1-gc-gate-static` 取号，以 `// TEMP(Txx)` 标注并在 `docs/ledger/compiler.md` 登记退役计划（`S2.4-3` 退役）。

### 4.2 §2.7 第 3 条：`check` 接受但运行期需 `KA/KB` 守卫的写法清单（`S2.4-3` / `S2.5` 之前由 `gen.ts` 守卫挡住执行）

按 `G-43` 删改后的 `next/03 §8.6` 第 1 条逐项清点，以下 8 类写法在门禁放开后会被 `check` 合法接受，运行期安全依赖 `KA`（保活）+ `KB`（动态读写独占），**本单靠 FC-10 的 `gen.ts` `Unsupported` 守卫挡住执行，`KA/KB` 织入与静态消除随 `S2.5` 落地**：

1. **方法接收者**（含对 pointee 整体）：`g.m()`、`g.mut_m()`、`g.f.m()`（含 `gc dyn` 虚表调用）。
2. **默认只读传参与 `foo(*g)`**：`foo(*g)`、`foo(g.f)`（非视图流出调用，如 `len(g.items)`）。
3. **`mut` 传参与 `bar(mut *g)`**：`bar(mut *g)`、`bar(mut g.f)`。
4. **模式借用绑定**：`match *g { ... }`、`if *g is Node { f: b }`、`guard *g is ...` 产出的非 `CopyLike` 借用绑定。
5. **经 `gc` 路径的可空窄化**：`if g.opt != null { ... }`、`if p != null { p.x = 1 }`（窄化区间即借用区间）。
6. **闭包借用捕获**：栈闭包借用捕获经 `gc` 路径到达的位置或局部借用绑定。
7. **`for` 借用遍历**（`next/03 §8.4`）：`for item in g.items { ... }` 当元素为 `UniqueMove` 时跨越循环体的借用绑定。
8. **经 `gc` 路径的写检查点**：`g.f = rhs`、`g[i] = rhs`、`*g = rhs`、`*g op= rhs`、`g.slot.take()`。

### 4.3 `compiler/tools/ty_audit.ts` 对 `gc` 语料的影响评估

- 门禁放开后，所有新增被接受的 `gc` 语料与探针将纳入 `ty_audit.ts --gate`（`regress E36`），该门禁硬检查 `writes.conflict === 0`（同一 AST 表达式节点不可在两阶段被写入不同 `Expr.ty`），同时审计 `exprMissing` / `opaqueTy` 缺口。
- 实施时要求 `new gc`、`new gc fn`、`*g`、`g[i]`、`g.weak()`、`w.upgrade()`、`w.is_alive()`、`g.clone()`、以及 `gc` 上自动脱壳字段/方法调用全部写入唯一、稳定、非 `<opaque>` 的 `TypeExpr`；另顺手核对 `ty_audit.ts:100-104` `tyCoreKey` 是否补充 `gc` 分支以免审计统计归入 `unknown`。

---

## 5. `G-44` 方案与报码依据（已获验收线确认）

- **方案（零平行表）**：将 `library/builtin/domains.jni` 中 `GcRef<T>` 拆分为 `impl<T: Boxable> GcRef<T> { pub fn weak(self) -> gc(weak) T }` 与 `impl<T> GcRef<T> { clone, eq, hash }`，运行 `builtin-sync` 自动同步 `compiler/src/sema/builtins.gen.ts` 与 `docs/design/specs/next/10_builtin_and_std_signatures.md`。
- **报码依据**：`gc dyn Trait` / `gc fn(...)` 调用 `.weak()` 报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（并抑制级联 `E0304`/`E0305`/`E0339`），依据 `next/01 §1.5 IT-2` 第 5 条（先匹配再校验 impl 约束，不满足报 `E0515`）、`next/08 E0515`（内建方法实例化点）与现有先例 `member_access.ts:247-255`。

---

## 6. 规范回填（`G-43`）与示例可解析核对

### 6.1 回填清单（严格对齐交接单 §2.4 第 1～5 条与铁律 6）

1. `docs/design/specs/next/03_gc_and_managed_heap.md §8.6` 第 1 条「适用的借用」：删去「擦除为栈 `dyn`」，并加来源注（`G-43` 方案 A，用户 2026-11-28）。
2. `docs/design/specs/next/08_diagnostics_registry.md` `E0215` 判定列：补「经 `gc` 路径到达的位置（含字段，如 `use_dyn(g.btn)`）擦除为栈 `dyn` / `mut dyn`」，随后跑 `diag-sync`。
3. `docs/design/specs/next/01_traits_and_generics.md §2.1`：同步一句交叉说明与 `G-43` 反例。
4. `docs/design/specs/next/08_diagnostics_registry.md`：状态列 `E0353` 改为 `vnext`，`E0208` / `E0213` / `E0215` / `E0335` 判定列标「已实现」；运行 `diag-sync` 更新 `registry.gen.ts` 与 `compiler/tests/diagnostics/run_tests.ts`（`landing.E0353 = "vnext"`，`used.size` 目标值 `117` [待实测，新增 4 码全名]）。
5. 台账只追加状态，绝不写「关闭」（铁律 6）：
   - `docs/ledger/spec_gap_ledger.md`：`G-43`、`G-44` 各追加「`→ 已回填并实现，待独立验收`」；
   - `docs/ledger/compiler.md`：`D297` 卡片状态轨迹末尾追加「`→ 已修，待独立验收`」且总览行改为「待验收」；`D126` 卡片状态轨迹补记 ② 中 `gc(weak) dyn/fn` 两格随本单推进、待独立验收；新增 §2.7 运行时防线 `TEMP(Txx)`。
6. `docs/design/specs/tests/35_k0_axiom_examples.md`：`A9-N1`（`E0215`）与 `A10-N1`（`E0335`）切为 `mode=run`，更新覆盖矩阵与实测表。

### 6.2 示例可解析实测（遵循 `lessons.md #9`）

当前基线编译器 `checkFile(..., true)` 实测计划写入的 `G-43` 规范示例：
- 字段直传 `fn bad(g: gc Node) { use_dyn(g.btn) }`：**0 语法错误（无 `E0105`）**，基线 `--allow-vnext` 返回 `OK(0)`（确认当前漏报 `E0215`）。
- 模式解构借用绑定 `if *g is Node { btn: b } { use_dyn(b) }`：**0 语法错误（无 `E0105`）**，基线 `--allow-vnext` 仅因 `*g` 尚未实现而报 `E0345`。

---

## 7. 影响面预测（`impact-predict`）

### 7.1 预测口径说明

全库检索 `\bgc\b`（排除 `docs/design/archive/`、`node_modules/`、`.git/`）共扫出 60 个 `.jn`/`.jni` 文件（加上 `E0109-P3/case.jn` 与多文件包 `lib/mod.jni` 共 65 份完成默认与 `--allow-vnext` 双模式基线实测）。验收线已明确：`impact_scan` 门禁一遍出现**预测之外**的变化才停单。

1. **本单实施阶段将直接修改内容的文件（`impact_scan` 归入 `contentDiffers`，不列进下方 JSON 三数组）**：
   - `library/builtin/domains.jni`（`G-44`）
   - `compiler/tests/spec_corpus/E0109/{E0109-N1.jn,E0109-N4/{case.jn,lib/a.jn},E0109-N5/{case.jn,lib/a.jn},E0109-N6/{case.jn,lib/a.jn},E0109-N15/{case.jn,case.jni},E0109-P3/{case.jn,lib/a.jn}}`（`gc → shared` 并更新头注释）
   - `compiler/tests/spec_corpus/E0301/{E0301-N3/case.jn,E0301-N4/case.jn}`（同步更新头注释中“改用仍 deferred 的 `gc`”的历史说明，诊断不变）
   - `compiler/tests/spec_corpus/E0207/E0207-N65.jn`（`gc i64 → shared i64` 并更新注释）
   - `compiler/tests/spec_corpus/E0208/{E0208-N1.jn,E0208-P1.jn}`、`E0213/{E0213-N1.jn,E0213-P1.jn}`、`E0215/{E0215-N1.jn,E0215-P1.jn}`、`E0335/E0335-N6.jn`（去 `vnext: true`、切 `mode: run`）
   - `compiler/tests/spec_corpus/E0305/E0305-N33.jn`、`E0307/E0307-P1.jn`（去 `vnext: true`）
2. **默认门禁模式（`impact_scan.ts` 默认口径）未改动文件的预期变化**（2026-11-28 用户决策 Q2 选 A 修订分桶：将 `01_gc_weak_dom_node.jn` 与 `03_a16_dom_node.jn` 由 `expected_new_accept` 移入 `expected_other_change`，因其第 12 行 `parent.children.push(child)` 按 `core/02 §2.1` 合法报 `E0211`；2026-11-28 用户决策 Q3 选 A 追加并行单 `next00-matrix-sync` 新合入探针 `l10_generic_alias_inst.jn` 至 `expected_other_change`，因 `post_inst.ts` `handle_tree_only` 去除与 `E0305` 叠报的冗余 `E0335` 符合预期）：
   - `expected_new_reject`：**空数组 `[]`**（零误拒）。
   - `expected_new_accept`（11 个既有探针文件）：基线仅因 `gc` 门禁 `E0109`（及未建模引发的次生错）报错，放开门禁并补全静态规则后转为 `0` 错误。
   - `expected_other_change`（26 个既有语料/探针文件）：基线报错数 > 0，改动后仍 > 0，但 `E0109` 消除、转为真实静态诊断码或去除冗余叠报。
3. **`--allow-vnext` 模式附加预测（供验收线 `impact_scan --allow-vnext` 复核）**：
   - 上述 11 个 `expected_new_accept` 中 8 个已在 `--allow-vnext` 零报错（`p8.jn`、`H05`、`H06`、`gc_new`、`gc_run`、`gc_sig`、`gc_weak`、`06_gc_fn_capture.jn`）无变化，其余 3 个（`ex2.jn`、`02`、`07`）由报错转零报错（`new_accept`）；`01_gc_weak_dom_node.jn` 与 `03_a16_dom_node.jn` 经 Q2 选 A 归入 `other_change`（1 错 `E0211@12:26`）；
   - 6 个在基线 `--allow-vnext` 下因漏报而零报错的反例探针将转为正确报错（`--allow-vnext` 下 `new_reject`，均为预期负例）：`a1_new_unwrap_gc.jn`、`a1_unwrap_run.jn`、`ex1.jn`、`H07_vnext_redundant_nullable.jn`、`H08_vnext_unknown_method.jn`、`gc_bogus.jn`。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p04_v4_review_probes/ex2.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p04_v4_review_probes/p8.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H05_gc_default_gate.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H06_vnext_weak_ops.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/gc_new.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/gc_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/gc_sig.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/gc_weak.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/02_gc_policy_cycles.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/06_gc_fn_capture.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/07_gc_traits_and_eq.jn"
  ],
  "expected_other_change": [
    "compiler/tests/naming/corpus_old.jn",
    "compiler/tests/parser/corpus/full_constructs.jn",
    "compiler/tests/surface/corpus_old.jn",
    "compiler/tests/spec_corpus/E0307/E0307-N1.jn",
    "compiler/tests/spec_corpus/E0704/E0704-N5.jn",
    "compiler/tests/spec_corpus/E0713/E0713-P2.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_mis.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_mis2.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_new_unwrap_gc.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_new_unwrap_shared.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_unwrap_run.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/e307_gw2.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p04_v4_review_probes/ex1.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_d242_d245_rework_probes/a6_neg_gc.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_step0/d_shared_modes.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_pattern_head_spec_backfill_probes/h08_gc_shell_pattern.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H07_vnext_redundant_nullable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H08_vnext_unknown_method.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/gc_bogus.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/gc_mismatch.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/01_gc_weak_dom_node.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/03_a16_dom_node.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/04_new_own_deref.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/05_gc_deref_and_methods.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/F_fnval/f4_shadow_alias.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn"
  ]
}
```

---

## 8. 规模评估

- **估算体量**：新建 `compiler/src/verify/gc/` 4 个文件约 `500～650` 行；既有验证器与 `gen.ts` 薄钩子分散改动约 `180～250` 行；`domains.jni` / 规范回填 / `formal_diff.gaps.json` / 五维新旧语料约 `70～90` 个文件（以一格一文件的小语料为主）。
- **结论：建议不拆单，保持 `S2.4-1` 单任务闭环**。理由：`gc` 门禁放开是原子切换，放开后 `ty_coverage`、`ty_audit --gate`、全部静态规则与 §2.7 运行时防线必须同批到位；`S2.4-prep` 已提前完成 `post_inst.ts` 规则表与 `ownership_checker` 瘦身，无需二次拆单。

---

## 待用户裁定项

无（原 `E0335` / `D301` 裁定已由用户拍板选 A；局部借用绑定 `own b` 走 `E0211` 有 `core/02 §3.1` 第 4 条明文依据，无需新增裁定）。

---

## 请验收线确认项

无（首版 4 项均已获验收线答复同意并并入设计卡正文与下方告知节）。

---

## 9. 实施阶段记录（`IMPLEMENTING`，2026-11-28）

### 9.1 实施顺序与先红记录（TDD，遵循实施 SOP §5 G2）

1. **先改真值源与规范回填并跑 `*-sync`**（铁律 2）：
   - `library/builtin/domains.jni`：拆分 `impl<T: Boxable> GcRef<T> { pub fn weak(self) -> gc(weak) T }` 与 `impl<T> GcRef<T> { clone, eq, hash }`（`G-44`，零平行表）；运行 `node compiler/src/jenny.ts builtin-sync` 同步 `builtins.gen.ts`、`builtins_ast.gen.ts` 与 `docs/design/specs/next/10_builtins_registry.md`。
   - `docs/design/specs/next/03_gc_and_managed_heap.md` §8.6、`docs/design/specs/next/01_traits_and_generics.md` §2.1、`docs/design/specs/next/08_diagnostics_registry.md`：按 `G-43` 方案 A 删除 §8.6「擦除为栈 `dyn`」并补字段位置 `E0215` 条款；`E0353` 状态由 `已分配` 转 `vnext`，`E0208`/`E0213`/`E0215`/`E0335` 标「已实现」；运行 `node compiler/src/jenny.ts diag-sync` 同步 `registry.gen.ts`。
2. **先红记录（未改任何编译器实现代码前）**：
   - 新增 `E0353-N1.jn` / `E0353-P1.jn`，将既有 `E0208-N1.jn`、`E0213-N1.jn`、`E0215-N1.jn`、`E0335-N6.jn` 切为 `mode: run` 后实测：**6/6 全红**（默认模式下全被 `E0109` 拦截；`--allow-vnext` 下既有 4 条 `gap` 返回 `OK(0)`）。
3. **代码实现与修法性质分级（遵循实施 SOP §4.1）**：

| 改动点 | 文件 | 修法性质 | 说明 |
| :--- | :--- | :-: | :--- |
| 放开 `gc` 整族门禁并重生成 `GRAMMAR_CHECKLIST.md` | `syntax/types/index.ts`、`syntax/new_expr/index.ts`、`verify/skip_audit.ts`、`verify/decl_check/context.ts`、`GRAMMAR_CHECKLIST.md` | **根本** | 放开 `gc T` / `gc? T` / `gc(weak) T` / `gc dyn` / `gc fn` / `new gc` / `new gc fn`，保留 `new gc(weak)` `NewHeadRecovery` 拦截，跑 `grammar-sync` 零漂移 |
| 新建 `verify/gc/` 独立子模块（843 行，零平行表，零模块级可变状态，零 `backend/` 导入） | `verify/gc/{gc_typing.ts,gc_ownership.ts,gc_runtime_guard.ts,index.ts}` | **根本** | 集中承载 `gc` 定型/内建方法/比较/解引用/`new gc`/捕获、所有权穿透与 `gc` 边追踪、运行期 `gc` 扫描；全部内建方法与 trait impl 经 `BASE_BUILTIN_INDEX` 消费 `domains.jni` |
| `gc` 定型、正相容表、良构性与 `post_inst` 规则表 | `sema/builtin_index.ts`、`verify/type_wellformed.ts`、`verify/decl_check/{codes,bounds,compat,literals,member_access,call_sig,patterns,synth,check,decl_rules,post_inst,unprovable}.ts` | **根本** | 补全 Q2–Q6、Q10、Q11（含 SOP §4.3 连带根本修复 `new handle own p` 与 `new arena(a) own p` 遗漏 `E0515`，对应 `E0515-N71.jn`）、`E0213`（具体 + `post_inst`）、`E0335`（裁定 A 与 `handle` 对齐，且 `gc_tree_only` 与 `handle_tree_only` 均跳过 `TypeDyn`/`TypeFn`——前者保全 `AliasGc<dyn/fn>` 与 `E42`，后者去除与 `E0305` 叠报的冗余 `E0335`）、`E0353`、`D297`、`G-44`；`check.ts` 抽离 `checkNewExprRules` 保持 `checkRulesAt` 栈帧精简（守护 `E38 add500`） |
| 连带修复 `D316`：`typeSame` `TypeRef` 参数区分（SOP §4.3，返工 R2 选 (a)） | `verify/decl_check/compat.ts` `typeSame`（`TypeRef` 分支） | **根本** | 在 `typeSame` 新增 `gc(weak)` 区分的同时，同触点补齐 `handle(own)`/`handle` 与 `borrow(mut)`/`arena(mut)` 区分（符合 P-20 / `next/04 §2` / `next/05 §2.1,§4.1`）；返工补 `E0345-N411.jn`～`N415.jn` 逐格锁死 |
| `gc` 所有权、穿透可写、拆盒/视图拦截（`Q1` / `E0208` / `E0215` / `G-43`） | `core/types.ts`、`verify/borrow_cfg/{types,build}.ts`、`verify/ownership_checker.ts` | **根本** | `GC_REF`/`GC_WEAK`/`GC_DYN`/`GC_FN` 进 CoreType；Q1 跨 `gc` 边豁免 `!b.mutable`（含 `@tls static` 与 `__narrow_` 窄化穿透）；Q2 `*g` 按存储类分流（`TrivialCopy`/`SharedValue` 合法、`UniqueMove` / `own *g` / `own g.f` 报 `E0208` 且 `redundantOwn` 不降级 `W0203`）；`E0215` 三检查点 + `G-43`（含 `mut dyn` 实参位、区间切片、模式借用绑定、`async` 跳过） |
| 连带修复 `D315`：`return *p` 对 `deref` 的右值读出分流（SOP §4.3，返工 R1） | `verify/ownership_checker.ts` 返回值检查（`isWhole(path) && value.kind !== "deref"` + 投影分支 `|| value.kind === "deref"`，约 6 行） | **根本** | `core/02 §2.3.1` 第 4 条明文：一般右值位置 `return *e` 中 `TrivialCopy` 按位复制、`SharedValue` retain、`UniqueMove` 报 `E0211`（`heap`）/ `E0208`（`gc`）；同触点顺带修正基线 `heap` 误拒（只读 `heap i64`/`heap String`）与 `[UAF]` 误放（`own p: heap U`），返工补 `E0211-P17.jn` 与 `E0211-N94.jn` 锁死 |
| §2.7 运行期失败关闭守卫 | `backend/js/gen.ts`（`// TEMP(T15)`） | **临时措施（T15）** | 复用既有 `Unsupported` 通道，在 `emitFn`/`emitConst`/`emitImplConst`/`emitAssert` 扫描运行期 `gc` 用法与跨模块含 `gc` 名义型声明（覆盖 `dependencyInputs`）并豁免 `TypeQueryExpr`（`sizeof<gc fn>`）；已登记 `docs/ledger/compiler.md` `T15`，由 `exec_tests.ts` #108 锁死，计划随 `S2.4-3` 退役 |

### 9.2 核对补充落位与语料矩阵实测

- **五维矩阵与控制流壳语料**：新增 74 条规范语料（含 11 个跨包/配对 `.jni` 目录用例），将 7 条既有 `gap` 升 `run`，迁 7 条门禁/未知占位用例 `gc → shared`（含 `tests/sema/type_identity_tests.ts` `T4-M4`），35 号 `A9-N1` / `A10-N1` 翻 `run`。
- **第 0 步核对补充 3 项逐条落地**：
  1. **Q2 防 `E0208` 报宽**：已分别落独立文件 `E0208-P2.jn`（`gc i64` `TrivialCopy`）、`E0208-P3.jn`（`gc String` `SharedValue`）、`E0208-P4.jn`（`val x: i64 = g.n`）；并将撤回 `UniqueMove` 分支列入下方撤回变异 `M4b`。
  2. **Q4 维 ④ 替换说明**：经现行编译器实测，用户声明局部 `trait Eq` 本身直接触发 `E0317_DUPLICATE_NAME`（内建 trait 禁止重定义）；按核对补充约定，改为合法成对同构探针 `E0515-P44`（本地 `struct Item` vs 跨包 `a.Item` 同名异源，均通过 `gc` 满足 `Eq + Hash`）。
  3. **E0215 第 ③ 检查点 `async` 正例**：落独立文件 `E0215-P3.jn`（`vnext: true`），锁住同步调用 `async fn` 传入 `d.items` 不误报 `E0215`；矩阵 10×5 全部适用格均已落独立文件（无空壳格）。
- **控制流壳正交核查（SOP §5 G2 ④）**：`if`/`??`/默认字段/实参位中 `gc(weak)` 与 `gc?` 接收 `null`、非空 `gc` 拒 `null` 分别落入 `E0345-P105.jn` 与 `E0345-N410.jn`，另已探针验证 `gc dyn` / `gc?` 在 `if` 壳合流零诊断。

### 9.3 撤回变异实测（在 `/tmp` 导出副本上执行，9/9 全杀）

| 编号 | 撤回点 | 靶标用例 | 撤回前 | 撤回后 | 结果 |
| :--- | :--- | :--- | :--- | :--- | :-: |
| `M1` | `ownership_checker.ts` `G-43` 栈 `dyn` 检查 | `E0215-N8.jn` | `E0215` | 零诊断 | ✅ 变红 |
| `M2` | `member_access.ts` `checkGcMethodCall`（`D297`） | `E0339-N195.jn` | `E0339` | 无 `E0339` | ✅ 变红 |
| `M3` | `ownership_checker.ts` `pathCrossesGcEdge`（Q1） | `E0106-P19.jn` | 零诊断 | `E0106` | ✅ 变红 |
| `M4a` | `ownership_checker.ts` `ownPlace` 经 `gc` 投影 | `E0208-N1.jn` | `E0208` | `E0214` | ✅ 变红 |
| `M4b` | `ownership_checker.ts` `copyPlace` `UniqueMove` 分支 | `E0208-N3.jn` | `E0208` | `E0211` | ✅ 变红 |
| `M5` | `post_inst.ts` `drop_hook_gc_or_tree_only`（`E0213`） | `E0213-N9.jn` | `E0213` | 零诊断 | ✅ 变红 |
| `M6` | `type_wellformed.ts` `E0353` 分流 | `E0353-N1.jn` | `E0353` | `E0304` | ✅ 变红 |
| `M7` | `gc_typing.ts` `new gc fn` 裸捕获 `E0205`（Q10） | `E0205-N7.jn` | `E0205` | 零诊断 | ✅ 变红 |
| `M8` | `gen.ts` `TEMP(T15)` `Unsupported` 守卫（§2.7） | `TEMP(T15)` 探针 | `unsupported` 含 `S2.4-3` | 空（静默执行） | ✅ 变红 |

### 9.4 门禁、影响面、补丁结构与模糊测试实测

1. **四个 `*-check` + `typecheck`**：`grammar-check`、`diag-check`、`attr-check`、`builtin-check`、`tsc -p .` 全部 0 错误 / 零漂移。
2. **`formal_diff`（`E42`）**：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=10)`（删除 `S2.4` 2 条 + `D126` 2 条共 4 条 `compiler_lags`，未改动任何向量文件）。
3. **批次模糊测试（种子 `420293000`，`n=3000`）**：`语料种子 2376；变异体 2081（跳过 919）；参考执行累计 188285 步；R5b 不可达语句变多 0；接受 321（干净 228，未验证 93），健全性缺陷 0（内存）/ 0（类型）`。已登记于 `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/fuzz_seeds.json`（未碰全局 `docs/tests/fuzz_seeds.json`）。
4. **`impact_scan` & `preflight.ts`（对比 `origin/develop`）**：
   - 首跑 `09c97dc6` 时 `preflight.ts` 第 1～5、7、8 项均 `PASS`，第 6 项因 `docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/{01_gc_weak_dom_node.jn,03_a16_dom_node.jn}` 在第 0 步误列进 `expected_new_accept`（实测由 12/10 错降为 1 错 `E0211_IMPLICIT_MOVE_FORBIDDEN@12:26`，因其第 12 行 `parent.children.push(child)` 按 `core/02 §2.1` 与 `next/03 §5.4` 缺 `own`/`.clone()`）返回 `EXIT2`；经用户决策 Q2 选 A 确认两处 `E0211` 符合规范，授权将这两项由 `expected_new_accept` 移至 `expected_other_change`（不改历史探针与编译器行为）。
   - **默认模式**：可比 `6095` 个文件 → `相同 6059；新增拒绝 0；新增接受 11；其他诊断变化 25`，全部命中修订后的 `impact-predict`，**预测外影响 0**（`preflight.ts` 1～8 项全 `PASS`，退出码 0）。
   - **`--allow-vnext` 模式**：可比 `6095` 个文件 → `相同 6079；新增拒绝 7；新增接受 3；其他诊断变化 6`（全部预期内）。
5. **`patch_census.py compiler`**：起点 `S=54 / F=22 / T=7 / R=283 / W=113 / K=38 / G=9` → 终态 `S=54 / F=22 / T=7 / R=282 (-1) / W=113 / K=39 (+1) / G=9`（`S/F/T/W/G` 零增；`R` 净减 1 来自 `verify/decl_check/unprovable.ts`；`K` 增 1 来自 `backend/js/gen.ts` `TEMP(T15)` 守卫；`ownership_checker.ts` 各项 `+0`）。
6. **`skip_gate --census` & 关键文件行数**：`2752` 单元（`724` 接受），`reported 136 (6 acc)`、`gated 31 (0 acc)`、`external 130 (79 acc)`、`capability 125 (0 acc)`；行数 `ownership_checker.ts` `4652 → 4753 (+101)`、`gen.ts` `5026 → 5042 (+16)`、`decl_check/check.ts` `2601 → 2634 (+33)`、`borrow_cfg/build.ts` `1668 → 1684 (+16)`，新增 `verify/gc/` 4 文件共 `843` 行。
7. **`docs_audit`**：核心文档失效链接 `0` 个（167 个文件）。
8. **全量回归 `regress.ts` + `--catalog`**：实测 `42 / 42` 项全部通过（总耗时 168.4s；`E16` `2668` 条 `run 2646/2646`、`E14` `run 43/43`、`E20` `108 passed`、`E23` 接受且干净 `501` / 缺陷 `0/0`、`E24` 种子 1 接受 `113` / 缺陷 `0/0`、`E36` 冲突 `0`、`E37` `15/15`、`E38` `3/3`、`E40` 绕过 `0`、`E42` `120/120, 198/198 (compiler_lags=16, formal_lags=10)`）；`--catalog` 出处 `309` 个 ID、清单 `309` 个 ID 一致。

---

## 10. 返工轮记录（2026-11-28，应对验收报告 R1～R4）

本轮返工**零编译器源码改动**（`gc` 主体与三项连带根本修复均已在首轮实现并经独立验收 66/66 + 5/5 + 6 刀撤回变异验证），逐项收口验收报告 §8 必改清单 R1～R4：

1. **R1（`D315`，SOP §4.3 根本连带修复补登与补锁）**：
   - 在上方 §9.1 修法性质表补登 `ownership_checker.ts` 返回值检查对 `deref` 的分流改动（`isWhole(path) && value.kind !== "deref"` 与投影分支 `|| value.kind === "deref"`，约 6 行，依据 `core/02 §2.3.1` 第 4 条明文，标**根本**）；
   - 新增独立语料锁死 `heap` 半边：正例 `compiler/tests/spec_corpus/E0211/E0211-P17.jn`（只读 `heap i64` / `heap String` 形参 `return *p` 零诊断，`jrt` 实跑断言 `n == 41` 与 `s.len() == 3`）、反例 `compiler/tests/spec_corpus/E0211/E0211-N94.jn`（`own p: heap U` `return *p` 报 `E0211`）；
   - 在 `docs/ledger/compiler.md` `D315` 总览改「待验收」并在状态轨迹末尾追加「`→ 已修，待独立验收`」。
2. **R2（`D316`，选择方案 (a)——SOP §4.3 根本连带修复补登与逐格补锁）**：
   - 明确选择 **(a)** 保留 `compat.ts` `typeSame` `TypeRef` 分支对 `handle(own)`/`handle` 与 `borrow(mut)`/`arena(mut)` 的参数区分（同触点 2 行，符合 P-20 / `next/04 §2` / `next/05 §2.1,§4.1`，标**根本**）；
   - 按“一分支一文件”新增 5 条独立反例语料：`E0345-N411.jn`（`Vec<handle(own) Node>` → `Vec<handle Node>`）、`E0345-N412.jn`（`Vec<handle Node>` → `Vec<handle(own) Node>`）、`E0345-N413.jn`（`Vec<arena(mut) Node>` → `Vec<arena Node>`）、`E0345-N414.jn`（`Vec<arena Node>` → `Vec<arena(mut) Node>`）、`E0345-N415.jn`（`fn(borrow(mut) Node) -> i64` 传给 `fn(borrow Node) -> i64`）；
   - 在 `docs/ledger/compiler.md` `D316` 总览改「待验收」并在状态轨迹末尾追加「`→ 已修，待独立验收`」。
3. **R3（Q11 `arena` 头补登与补锁）**：
   - 在 §9.1 与下方告知节补记 `checkNewRefOwnPayloadBoxable` 对 `core/02 §2.2.1` 第 3 条全部非 `heap` 头（`gc` / `handle` / `arena`）统一生效，同步修正基线 `new arena(a) own p` 放行；
   - 新增 `compiler/tests/spec_corpus/E0515/E0515-N71.jn`（`new arena(a) own p`，`p: heap Node`，报 `E0515`）锁死。
4. **R4（`impact-predict` 说明、回测清单与全量回归实测）**：
   - **`impact-predict` 说明**：返工轮零编译器源码改动，仅新增 8 条独立语料文件（非既有文件修改），对 `origin/develop` 全仓既有文件的 `impact_scan` 结果无任何新增变化（仍保持可比 6095 项、预测外影响 0）；
   - **返工 4 刀撤回变异实测（`/tmp` 副本，4/4 全杀）**：
     - `M-R1`（撤回 `ownership_checker.ts` 返回值 `deref` 分流）：`E0211-N94` 缺 `E0211`、`E0211-P17` 多 `E0211`（2/2 变红 ✅）；
     - `M-R2a`（撤回 `compat.ts` `typeSame` `handle` `own` 行）：`E0345-N411`、`E0345-N412` 缺 `E0345`（2/2 变红 ✅）；
     - `M-R2b`（撤回 `compat.ts` `typeSame` `borrow`/`arena` `mut` 行）：`E0345-N413`、`E0345-N414`、`E0345-N415` 缺 `E0345`（3/3 变红 ✅）；
     - `M-R3`（撤回 `gc_typing.ts` `arena` 头分支）：`E0515-N71` 缺 `E0515`（1/1 变红 ✅）。
   - **回测清单与全量回归实测**：已同步 `docs/design/specs/tests/regression_catalog.md` `E16` 行；实测 `regress.ts` **`42 / 42` 全部通过**（耗时 134.7s；`E16` `2676` 条 `run 2654/2654`、`E23` 接受且干净 `502` / 缺陷 `0/0`、`E24` 种子 1 接受 `113` / 缺陷 `0/0`、`E34` `2760` 单元 `capability 0`、`E36` 冲突 `0`、`E42` `120/120, 198/198 (compiler_lags=16)`），`--catalog` 出处 `309` 个 ID、清单 `309` 个 ID 一致。

---

## 11. 返工 2 记录（2026-11-28，按用户决策 Q3 选 A 收口并行单新探针）

- **背景**：并行单 `next00-matrix-sync` 新合入 `origin/develop` 并新增探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn`，其泛型别名实例化产生 `handle(own) dyn`/`handle fn`；本单在 `compiler/src/verify/decl_check/post_inst.ts` 的 `handle_tree_only` 行与 `gc_tree_only` 同构跳过 `inner.kind === "TypeDyn" || inner.kind === "TypeFn"`，去除与 `E0305_ILLEGAL_INSTANTIATION` 叠报的冗余 `E0335_TREE_ONLY_IN_HEAP`（拒绝结论不变，不放宽语义），故该新探针在主控 `impact_scan` 中落入 `otherChange`。
- **处置（零编译器源码改动）**：按用户决策 Q3 选 A，已将 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn` 补入 §7 `impact-predict` 的 `expected_other_change`（25 → 26），并在 §9.1 修法性质表与下方需留意事项补记 `handle_tree_only` 去冗余叠报说明，重跑 `preflight.ts` 验证全项通过。

---

## 需留意事项（告知）

- **业务裁定补记（用户决策 Q3 选 A）**：确认并行单 `next00-matrix-sync` 新合入探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn` 落入 `otherChange` 是因为 `post_inst.ts` `handle_tree_only` 跳过 `TypeDyn`/`TypeFn` 去除了与 `E0305` 叠报的冗余 `E0335`（仍保持 `E0305` 拒绝），符合预期，已补入 `impact-predict` 的 `expected_other_change` 并在日志补记。
- **业务裁定补记（用户决策 Q2 选 A）**：确认 `S2.4-0` 两份仅解析探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/{01_gc_weak_dom_node.jn,03_a16_dom_node.jn}` 第 12 行 `parent.children.push(child)` 报 `E0211` 符合 `core/02 §2.1` 与 `next/03 §5.4`，已按授权在 `impact-predict` 中将二者由 `expected_new_accept` 移至 `expected_other_change`（不改历史探针与编译器行为）。
- **业务裁定补记（用户决策 Q1 / `D301` 选 A）**：`E0335` 在 `gc` 宿主上的检查粒度与现行 `handle` 严格对齐——构造/擦除/捕获位（具体 + 泛型）与泛型实例化类型位（`gc_tree_only`）均报 `E0335`；具体非泛型类型标注位暂不拦，统一留待 `D301` 收口。
- **连带根本修复同源问题汇总（SOP §4.3，已补语料锁死与台账推进）**：
  1. **`D315`（🔴 Major，基线 `heap` `return *p` 误拒/误放 `[UAF]`）**：`ownership_checker.ts` 返回值检查对 `deref` 改走 `copyPlace`（`core/02 §2.3.1` 第 4 条），已落 `E0211-P17` / `E0211-N94` 锁死并推进 `D315` 至「待验收」；
  2. **`D316`（🟡 Minor，基线 `typeSame` 引用构造器参数混同，返工 R2 选 (a)）**：`compat.ts` `typeSame` `TypeRef` 区分 `handle(own)`/`handle`、`borrow(mut)`/`borrow`、`arena(mut)`/`arena`，已落 `E0345-N411`～`N415` 逐格锁死并推进 `D316` 至「待验收」；
  3. **Q11 非 `heap` 头（`handle` 与 `arena`）**：基线 `new handle own p` 与 `new arena(a) own p`（`p: heap T`）遗漏 `E0515`，同入口一并根本修复并提示 `own *p`，已落 `E0515-N70`（`handle`）与 `E0515-N71`（`arena`）锁死。
- **形式化差距表 `compiler_lags` 净减 4 条（已获验收线确认）**：已删去 `S2.4` 2 条（`mat.opt.gcWeak`、`mat.alias.opt.gcWeak`）与 `D126` 2 条（`mat.gcWeak.dyn`、`mat.gcWeak.fn`），`E42` 实测 `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=10)`，未改任何向量，已在 `D126` 卡片状态轨迹补记。
- **新登记临时措施 `T15`（§2.7 失败关闭防线）**：`compiler/src/backend/js/gen.ts` 接入 `// TEMP(T15)` 复用 `Unsupported` 通道拦截运行期 `gc` 用法（含跨模块 `dependencyInputs`，显式豁免编译期 `TypeQueryExpr`），已在 `docs/ledger/compiler.md` 登记退役计划（随 `S2.4-3` 退役），由 `exec_tests.ts` #108 锁死。
- **`next/08` `E0213` 判定列口径漏写 `TreeOnly` 提醒**：`docs/design/specs/next/08_diagnostics_registry.md` L66 仅写了 `MayContainStrongGc(T)`，遗漏了 `next/03 §11` 第 2 条规定的 `TreeOnly(T)`；本单实现严格以 `next/03 §11` 第 2 条（`MayContainStrongGc ∨ TreeOnly`）为准，记录备查。
- **Q4 维 ④ 语料替换说明**：经现行编译器实测，局部声明 `trait Eq` 触发 `E0317_DUPLICATE_NAME`（内建 trait 禁止重定义），按第 0 步核对补充改落合法成对同构探针 `E0515-P44`（本地 `struct Item` vs 跨包 `a.Item`）。
- **既有占位语料与头注释同步更新**：`E0207-N65`、`E0109-N1/N4/N5/N6/N15/P3` 与 `tests/sema/type_identity_tests.ts` `T4-M4` 将占位 `gc` 切为 `shared` 并更新头注释，同时刷新 `E0301-N3/N4` 头注释里的过时历史说明。
- **运行期 `KA/KB` 与后续切片边界提醒**：§4.2 列出的 8 类经 `gc` 借用与写检查点在 `S2.4-3`/`S2.5` 之前由 `gen.ts` `T15` 守卫挡住执行，`KA/KB` 织入归 `S2.5`，`W0308`/`E0520` 循环策略归 `S2.4-2`，`jrt` 托管堆运行时与 35 号 `A16-P1`/`A16-N1` 归 `S2.4-3`。

---

## 流程摩擦

无
