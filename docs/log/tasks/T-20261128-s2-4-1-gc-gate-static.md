# 任务日志：T-20261128-s2-4-1-gc-gate-static

- **任务**：`S2.4-1` 放开 `gc` 族门禁，补全定型与静态规则（`Q1`～`Q6`、`Q10`、`Q11`、`E0208` / `E0213` / `E0215` / `E0335` / `E0353`、`D297`、`G-43` 回填、`G-44`）
- **批次**：`B-20261128-s2-4-1-gc-gate-static`
- **工作分支**：`orch/T-20261128-s2-4-1-gc-gate-static`（起点基线 `origin/develop` = `d2975cdd`）
- **交接单**：[docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../handoff/T-20261128-s2-4-1-gc-gate-static.md)
- **当前状态**：第 0 步设计卡完成，因 `E0335` 在 `gc` 宿主上的检查粒度碰撞既有未决台账 `D301`，按交接单「需要停下来问」第 4 条挂起等待用户裁定（`NEED_HUMAN / SPEC_RULING`）；未修改任何编译器源码、规范、内建或语料。

---

## 0. 设计卡总览（改什么 / 不改什么 / 连带修复项 / Fuzz 种子规划）

### 0.1 改什么

1. **全族门禁放开（2 处语法规则）**：
   - `compiler/src/syntax/types/index.ts`（L25）：`TypeRef` 门禁排除 `gc`（整族放开 `gc T` / `gc? T` / `gc(weak) T` / `gc dyn Trait` / `gc? dyn Trait` / `gc fn(...)` / `gc? fn(...)`）。
   - `compiler/src/syntax/new_expr/index.ts`（L126）：`NewExpr` 门禁排除 `gc`（放开 `new gc ...` 与 `new gc fn[...] ...`）。
   - 保持 `NewHeadRecovery`（`new gc(weak) ...`，`syntax/new_expr/index.ts:113-118`）在默认模式下仍报 `E0109`、`--allow-vnext` 下报 `E0307`（不动 `ebnf_sync.ts` 文法与产生式门禁）。
2. **新建独立子目录 `compiler/src/verify/gc/`（结构防线）**：
   - 集中承载 `gc` / `gc(weak)` / `gc dyn` / `gc fn` 的定型、内建方法、自动特征、Q1～Q6/Q10/Q11、E0208/E0213/E0215/E0335/E0353 与运行时 fail-closed 判别逻辑；`ownership_checker.ts`、`decl_check/*`、`borrow_cfg/*`、`backend/js/gen.ts` 仅加薄调用钩子，不向大文件堆砌大块新逻辑。
3. **补全 `gc` 静态语义、定型与所有权规则**：
   - **Q1**（[next/03 §9](../../design/specs/next/03_gc_and_managed_heap.md)）：默认只读绑定 `g: gc T`（含收窄后 `gc? T`、`@tls static` 根）允许通过字段写/索引写/`mut self` 修改目标对象字段，但 `g = other` / `bar(mut g)` / 只读外层结构体的 `outer.f = other_gc` 仍报 `E0106`；穿过 `gc` 后的只读卫兵/视图子路径仍报 `E0106`。
   - **Q2**（`CopyLike` + `*g` 解引用 + `E0208`）：`gc T` / `gc(weak) T` / `gc dyn` / `gc fn` 在 `borrow_cfg` 与 `ownership_checker` 中均纳入 `CopyLike`（`own` 形参实参免 `own` 关键字、不触发 `E0201`/`E0211`）；`*g` 解引用仅产出非拥有借用视图，对 `*g` 或 `*g` 派生路径执行 `own` 移出、`UniqueMove` 拷贝或 `match *g` 移出均报 `E0208`（`E0208_GC_OBJECT_CANNOT_MOVE`）。
   - **Q3 + `G-43` + `E0215`**：禁止从 `gc` 对象、经 `gc` 穿透的字段/索引/模式解构局部绑定（含 `for` 迭代元素）、`gc dyn` / `gc fn` 擦除或构造栈上 `dyn Trait` / `fn(...)` 裸指针/借用视图（`core/03 §3.5`、`next/00 §6.3`、`next/01 §2.1`、`next/03 §9`），一律报 `E0215`（`E0215_GC_OBJECT_CANNOT_BORROW_TO_VIEW`）；`*gc_dyn` 报 `E0345`、`*gc_fn` 及 `gc fn → fn(...)` 报 `E0215`。
   - **Q4**（身份语义与自动特征）：`gc T` 实现 `Clone + Eq + Hash`（非 `Default`、非 `Ord`）；`gc(weak) T` 实现 `Clone + Default + Eq`（非 `Hash`、非 `Ord`）；`==`/`!=` 仅允许同型 `gc`/`gc(weak)` 间或与 `null` 比较，禁止 `gc T == T`（`E0345`）；`<`/`<=`/`>`/`>=` 报 `E0339`（无 `Ord`）。
   - **Q5**（`gc(weak)` 内置可空 + `E0353` + `E0304`）：`gc(weak)? T` 与类型别名展开后的 `A?` 报 `E0353`（含 `post_inst.ts` 泛型实例化后检查）；`gc(weak) dyn Trait` / `gc(weak) fn(...)` 报 `E0304`；`null` 可直接赋给 `gc(weak) T` 及作默认字段值；`gc(weak) T` 上 `is null` 保持 `E0345` 并加 `G-40` 提示（建议改用 `== null` 或 `upgrade()`）。
   - **Q6 + `D297` + `G-44`**：在 `library/builtin/domains.jni` 中将 `GcRef<T>` 拆分为 `impl<T: Boxable> GcRef<T> { pub fn weak(self) -> gc(weak) T }` 与 `impl<T> GcRef<T> { clone, eq, hash }`，运行 `builtin-sync` 同步 `next/10` 与 `builtins.gen.ts`；强 `gc` / `gc(weak)` 方法分派走内建封闭集（`weak`/`clone`/`eq`/`hash` 与 `default`/`clone`/`eq`/`upgrade`/`is_alive`），`gc T` 上未知方法继续自动解引用查 `T` 的 `self`/`mut self` 方法，拒绝 `own self`（`E0211`）；`gc(weak) T` / `gc dyn` / `gc fn` 不自动解引用，未知方法报 `E0339`（根治 `D297`）；`gc dyn` / `gc fn` 调用 `.weak()` 报 `E0515`（`G-44`）。
   - **Q10**（`new gc fn[...]` 捕获）：沿用 `new heap fn[...]` 的显式捕获禁令（裸变量报 `E0205`）；`own` 捕获对 `TreeOnly` 报 `E0335`（含泛型实例化后 `post_inst.ts` 检查）。
   - **Q11**（`new gc own p` / `new handle own p`）：`p: heap T` 时因 `heap T` 非 `Boxable` 报 `E0515` 并提示改写 `own *p`。
   - **`E0213`**（`Drop` 钩子排斥 `MayContainStrongGc` / `TreeOnly`）：在 `decl_rules.ts`（具体类型定义处）与 `post_inst.ts`（`POST_INST_DECL_RULES` 泛型单态化后）检查，命中报 `E0213_DROP_CONTAINS_GC_OR_TREE_ONLY`。
   - **`E0335`**（`TreeOnly` 禁入 `gc` 宿主）：构造位 `new gc`、`gc dyn` 擦除、`new gc fn[own ...]` 捕获（具体 + 泛型 `POST_INST_EXPR_RULES`）报 `E0335`；类型位是否随 `D301` 同步拦截待用户在「## 待用户裁定项」拍板。
4. **§2.7 运行时 Fail-Closed 防线（临时措施，随 `S2.4-3` 退役）**：
   - `compiler/src/backend/js/gen.ts` 与 `compiler/runtime/jrt.ts` 在 `S2.4-3` 前若收到真正进入运行时的 `gc` 构造/值/签名，显式抛 `Unsupported`（`"gc 托管堆运行时未实现，随 S2.4-3 落地"`），跳过编译期常量 `TypeQueryExpr`（`sizeof<gc fn(...)>()` 等）。实施阶段通过 `node tools/ledger_seq.ts alloc T 1 --task T-20261128-s2-4-1-gc-gate-static` 取号并在 `docs/ledger/compiler.md` 登记 `TEMP(Txx)`。
5. **规范、生成物、形式化差距表与测试同步**：
   - 规范回填：`next/01 §2.1`（`G-43`）、`next/03 §9`（补充交叉引用）、`next/08`（`E0353` 由 `已分配` → `vnext` 并运行 `diag-sync`）、`docs/design/specs/tests/35_k0_axiom_examples.md`（`A9-N1` / `A10-N1` 转 `mode=run` 并更新覆盖表与实测表）、`docs/ledger/spec_gap_ledger.md`（`G-43`/`G-44` 关闭）、`docs/ledger/compiler.md`（`D297` 关闭 + 登记新 `TEMP(Txx)`）。
   - `compiler/tools/formal_diff.gaps.json`：移除因本单落实而清零的 4 条 `compiler_lags`（`mat.opt.gcWeak`、`mat.alias.opt.gcWeak`、`mat.gcWeak.dyn`、`mat.gcWeak.fn`）。
   - 既有语料迁移与升级：`E0109` 语料（`N1`/`N4`/`N5`/`N6`/`N15`/`P3`）与 `E0207-N65.jn` 将占位的 `gc` 切到仍延期门禁的 `shared`；既有 `gap` 语料（`E0208-N1/P1`、`E0213-N1/P1`、`E0215-N1/P1`、`E0335-N6`）去掉 `vnext: true` 并升格为 `mode: run`；`E0305-N33.jn`、`E0307-P1.jn` 去掉 `vnext: true`；更新 `c1_gate/run_tests.ts` 与 `diagnostics/run_tests.ts`；补齐全部五维新语料。

### 0.2 不改什么

- **不做 `S2.4-2`**：不实现跨 `gc` 循环引用静态检测（`W0308`、`gc_policy` / `gc_cycles` 与 `E0520` 保留给 `S2.4-2`）。
- **不做 `S2.4-3`**：不实现 `jrt` 托管堆运行时（RC 分配/释放/弱表/循环检测、`GC_CYCLE_LEAK_DETECTED`、`gen.ts` `gc` 代码生成）。
- **不做 `S2.5`**：不实现泛型体内类型形参边界未实例化时的 `KA`/`KB`（例如 `fn f<T>(g: gc T)` 内借用字段）全覆盖，但在本设计卡与任务日志中显式划清边界。
- **不改 `shared` / `raw` / `@tls` / `NewHeadRecovery` 门禁**：仍由 `E0109` 拦截。
- **不顺手改 `handle` 的既有 `D301` 行为**：除非用户在「## 待用户裁定项」显式要求扩大范围，否则不触碰 `handle` 类型位既有 `E0335` 语义及 `E0106-N63`、`E0227-N35..N37`。

### 0.3 连带修复项（满足 `implementation_sop.md §4.3` 四项门槛）

- **基线小漏洞：`new handle own p`（`p: heap T`）遗漏 `E0515`（Q11 同源）**
  - **实测证据**：基线对 `fn f(own p: heap A) -> handle(own) A { return new handle own p }` 实测输出 `OK(0)`（静默通过）。
  - **根因**：`compiler/src/verify/decl_check/check.ts:1556-1567` 调用 `checkRefCtorInnerBoxable`，而 `bounds.ts:483` 对 `isRefCtor(innerResolved)` 直接 `return`（假设 `walkTypes` 已对类型标注报 `E0304`，但 `NewExpr` 表达式位置没有 `walkTypes` 报 `E0304`）；同时 `compat.ts` 把 `handle(own) heap A` 与期望 `handle(own) A` 的内层 `heap A → A` 误判为 `HeapUnbox` 通过。
  - **四项门槛核对**：① **同触点**（与 `new gc own p` 同在 `check.ts:1556` `NewExpr` `Boxable` 校验入口）；② **规范明文**（`core/02 §2.2.1` 第 3 条明确要求 `new gc/handle own p` 在 `p: heap T` 时拒收并提示 `own *p`，零待裁定）；③ **小改动**（约 10 行代码 + 2 条正反例）；④ **边界可控**（已扫全库 `E0335-N8..N13` 均为泛型 `x: T` 而非 `heap T`，`corpus_old.jn:35` 的 `sess` 未声明；零预测外影响）。纳入本单随 Q11 一并根治。

### 0.4 Fuzz 种子规划（编排模式 §4b）

- 本批次号段：`[420293000, 420294000)`；当前 `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/fuzz_seeds.json` 尚未创建；经查全局 `docs/tests/fuzz_seeds.json`，`420293000` 未被占用。
- **实施阶段（`IMPLEMENTING`）计划**：新建批次表 `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/fuzz_seeds.json`，顺序分配 `420293000`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。

---

## 1. 结构设计卡（`compiler/src/verify/gc/` 与 `post_inst.ts` 接入）

### 1.1 文件拆分与公开接口

参照 `compiler/src/verify/arena/`（`arena_typing.ts` / `arena_check.ts` / `index.ts`）建独立目录 `compiler/src/verify/gc/`，**严禁导入 `compiler/src/backend/`**（反向仅由 `backend/js/gen.ts` 单向导入只读 AST 判定辅助函数，符合单向依赖）：

| 文件 | 职责 | 导出接口 | 调用方 |
| :--- | :--- | :--- | :--- |
| `compiler/src/verify/gc/gc_typing.ts` | Q4/Q5/Q6/Q11/`D297`/`G-44`/`E0353`/`E0304`/`E0335` 定型与内建查询（全部直接读取 `BASE_BUILTIN_INDEX`，**零平行状态表**） | `isStrongGcType(t)`、`isGcWeakType(t)`、`isGcDynType(t)`、`isGcFnType(t)`、`isGcFamilyType(t)`、`checkGcNullableRedundancy(t, aliasMap, report)`（`E0353`）、`checkGcWeakInner(t, report)`（`E0304`）、`checkGcTraitImpl(t, traitName)`（Q4 `Clone`/`Eq`/`Hash`/`Default`/`Ord`）、`checkGcEqOperands(op, lt, rt, report)`（Q4）、`checkGcMethodCall(hostTy, methodName, ...)`（Q6/`D297`/`G-44`）、`checkNewRefOwnPayloadBoxable(ctor, payloadTy, span, report)`（Q11） | `decl_check/bounds.ts`、`decl_check/compat.ts`、`decl_check/literals.ts`、`decl_check/member_access.ts`、`decl_check/check.ts`、`decl_check/synth.ts`、`decl_check/patterns.ts`、`decl_check/post_inst.ts` |
| `compiler/src/verify/gc/gc_ownership.ts` | Q1/Q2/Q3/Q10/`G-43`/`E0208`/`E0213`/`E0215`/`E0335` 所有权、借用来源与 `Drop` 钩子规则 | `isGcCopyLike(t)`（Q2）、`pathCrossesGcEdge(place, env)`（Q1 穿透写判定，区分重绑与字段写并继续扫描 `gc` 后只读卫兵）、`isGcOriginPath(place, env)`（`G-43` / `E0215` / `E0208` 统一来源判别，覆盖 `*g`、字段/索引链、模式解构绑定 `fromGc`）、`checkGcMoveForbidden(expr, env, report)`（`E0208`）、`checkGcBorrowToViewOrDyn(expr, targetTy, env, report)`（`E0215`，覆盖形参传递/赋值/返回/数组/结构体字段/视图方法/`gc fn → fn`）、`checkDropHookNoGcOrTreeOnly(typeExpr, predIx, span, report)`（`E0213`）、`checkGcClosureCaptures(expr, env, predIx, report)`（Q10 `E0205`/`E0335`） | `borrow_cfg/types.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`decl_check/decl_rules.ts`、`decl_check/check.ts`、`decl_check/call_sig.ts`、`decl_check/post_inst.ts` |
| `compiler/src/verify/gc/gc_runtime_guard.ts` | §2.7 `S2.4-3` 前运行时 Fail-Closed 判定（只读 AST/类型检查，不导入 `backend/`） | `findRuntimeGcUsage(mod)`（返回首个真正进入运行时的 `gc` 构造/值/签名 span，自动跳过 `TypeQueryExpr` 如 `sizeof<gc fn(...)>()`） | `backend/js/gen.ts`（`TEMP(Txx)` 守卫） |
| `compiler/src/verify/gc/index.ts` | 统一桶导出 | 重导出上述 3 个模块的公开符号 | 同上 |

### 1.2 `post_inst.ts` 规则表接入点（不修改遍历框架）

复核 `compiler/src/verify/decl_check/post_inst.ts`（S2.4-prep 已抽象三张声明式规则表），本单**只往规则表追加行**，不新增平行遍历器：

1. **`POST_INST_DECL_RULES` 新增 1 行**：
   - `drop_hook_gc_or_tree_only`：对实例化后的具体类型检查若该类型定义了 `fn drop(mut self)`（或带泛型实参的 `impl<T> Drop` / `fn drop` 方法），则调用 `predicates.ts` 的 `mayContainStrongGc` 与 `treeOnly`；任一为 `"yes"` 时报 `E0213_DROP_CONTAINS_GC_OR_TREE_ONLY`。
2. **`POST_INST_TYPE_RULES` 新增 2～3 行**：
   - `gc_weak_nullable_redundant`：实例化后若 `NullableType` 剥离单层后命中 `gc(weak)`（如 `type Maybe<T> = T?` 实例化 `Maybe<gc(weak) Node>`），报 `E0353_REDUNDANT_NULLABLE_ON_GC_WEAK`。
   - `gc_weak_erased_forbidden`：实例化后若 `gc(weak)` 内层落入 `dyn Trait` / `fn(...)`，报 `E0304`。
   - `gc_tree_only`（**视「## 待用户裁定项」选项 A/B/C 决定是否添加**）：若选 A 或 B，参照既有 `handle_tree_only`（`post_inst.ts:219`）对实例化后 `gc T` 检查 `treeOnly(T) === "yes"` 报 `E0335`；若选 C 则不加此行，只走下述 `POST_INST_EXPR_RULES`。
3. **`POST_INST_EXPR_RULES` 新增 2 行**：
   - `new_expr_gc_tree_only`：参照 `new_expr_handle_tree_only`（`post_inst.ts:275`），泛型函数内 `new gc ...`（含 `gc dyn` 擦除）实例化后载荷为 `TreeOnly` 报 `E0335`。
   - `new_gc_fn_capture_tree_only`：泛型函数内 `new gc fn[own x](...)` 实例化后 `x` 类型为 `TreeOnly` 报 `E0335`。

### 1.3 架构红线核查（E37 / E40 / 零平行状态表）

- **零平行状态表**：`gc T` / `gc(weak) T` 内建方法集合与 `T: Boxable` 约束完全来自 `library/builtin/domains.jni` → `builtin-sync` → `BASE_BUILTIN_INDEX.methods["gc T"]` / `["gc(weak) T"]`；`gc` 谓词真值表复用 `compiler/src/verify/predicates.ts`（`mayContainStrongGc` / `treeOnly` / `needsDrop` / `isTrivialCopy` / `canPassToArena` 均已就位，无需新建副本）。
- **无模块级可变状态（E37）**：`verify/gc/*` 所有函数纯输入参数驱动，零模块级 `let` / 可变 `Map` / 缓存。
- **Trait 边界展开（E40）**：所有泛型形参边界校验（如 `T: Eq`、`T: Boxable`、超 Trait 传递）统一走 `expandTypeParamConstraints`，不手写平铺比较。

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
| 内建蓝图 | `library/builtin/domains.jni:11-50` | **改** | `G-44`：拆出 `impl<T: Boxable> GcRef<T> { pub fn weak }`；随后跑 `builtin-sync` 同步 `builtins.gen.ts` 与 `next/10` |
| 内建索引 | `compiler/src/sema/builtin_sync.ts`、`builtin_index.ts` | **不改** | 已原生支持同宿主多 `impl` 块不同 `typeParamBounds`（`builtin_sync.ts:1936-1944`、`builtin_index.ts:266-325`） |
| 布局 / TypeId | `compiler/src/sema/type_id.ts:236,255,425,429` | **不改** | 已完整支持 `gc T` / `gc(weak) T` / `gc fn` / `gc dyn` 尺寸对齐与强指针排布 |
| 良构性 | `compiler/src/verify/type_wellformed.ts` | **不改** | `gc` 无属主具名类型名，无额外门禁名需撤除 |
| 谓词表 | `compiler/src/verify/predicates.ts:449,480,508,516,551,588,621` | **不改** | `treeOnly`、`mayContainStrongGc`、`needsDrop`、`isTrivialCopy`、`canPassToArena`、`isBoxable` 对 `gc`/`gc(weak)` 已完备 |
| 跳过审计 | `compiler/src/verify/skip_audit.ts:44` | **改** | 从 `DEFERRED_CTOR_SLICE` 移除 `gc: "S2.4"`（保留 `shared`、`raw`） |
| 诊断常量 | `compiler/src/verify/decl_check/codes.ts` | **改** | 引入 `E0208`、`E0213`、`E0215`、`E0353` 全名与中文修复建议（`D113`） |
| 边界与类型校验 | `compiler/src/verify/decl_check/bounds.ts` | **改** | ① `gc(weak)` 内层 `dyn`/`fn` 报 `E0304`（L1091）；② `gc(weak)?`（含别名）报 `E0353`（L1109）；③ Q4 `gc`/`gc(weak)` 自动 Trait 判定（`Clone`/`Eq`/`Hash`/`Default`，拒 `Ord`）；④ `gc dyn` 擦除查 `E0203`（视图）与 `E0335`（`TreeOnly`）；⑤ `bounds.ts:483` 保持 `walkTypes` 口径，由 `check.ts` 调 `gc_typing` 处理 `NewExpr` Q11 |
| 兼容与子类型 | `compiler/src/verify/decl_check/compat.ts:190-220` | **改** | 移除 `gc` 的 `return OK` 门禁兜底，接入强 `gc` / `gc(weak)` / `gc dyn` / `gc fn` 精确兼容、`NullLift`（`gc T → gc? T`、`null → gc(weak) T`）、禁止 `gc T ↔ T` / `gc T ↔ heap T` / `gc T ↔ gc(weak) T`、`gc fn → fn(...)` 报 `E0215` |
| 字面量 / `null` | `compiler/src/verify/decl_check/literals.ts:154` | **改** | 允许 `null` 赋给 `gc(weak) T`（与 `gc? T`）作为合法初值与比较右值 |
| 成员与方法 | `compiler/src/verify/decl_check/member_access.ts` | **改** | 接入 `gc_typing.checkGcMethodCall`：封闭内建集分派、强 `gc T` 自动解引用查 `T` 方法、`gc(weak)` / `gc dyn` / `gc fn` 不自动解引用报 `E0339`（`D297`）、`gc dyn`/`gc fn` 调 `.weak()` 报 `E0515`（`G-44`） |
| 类型合成 | `compiler/src/verify/decl_check/synth.ts:1000` | **改** | 保留 `gc`/`gc(weak)`/`gc dyn`/`gc fn` 构造器；支持 `*g`（强 `gc T`）解引用合成 `T`，`*gc_dyn` 报 `E0345`，`*gc_fn` 报 `E0215`，`*gc_weak` 报 `E0345`；`new gc` / `new gc fn` 合成对应 `TypeRef` |
| 表达式与语句检查 | `compiler/src/verify/decl_check/check.ts:1056,1536,1556` | **改** | ① 二元 `==`/`!=`/`<`..`>=` 接入 Q4；② `new gc` 载荷 `TreeOnly` 报 `E0335`、`own p`（`heap T`）报 `E0515`（Q11，连带修 `new handle own p`）；③ `new gc fn[...]` 接入 Q10（裸捕获 `E0205`、`own` 捕获 `TreeOnly` `E0335`）；④ `dyn Trait` / `fn(...)` 实参/赋值/返回处调用 `gc_ownership` 检查 `E0215` |
| 模式匹配 | `compiler/src/verify/decl_check/patterns.ts:163` | **改** | `gc(weak) T` 上 `is null` 保持 `E0345` 并加 `G-40` 提示；`gc dyn` 向下转型复核复用 `dyn_downcast.ts` |
| 声明级规则 | `compiler/src/verify/decl_check/decl_rules.ts` | **改** | 具体类型 `fn drop(mut self)` 调 `gc_ownership.checkDropHookNoGcOrTreeOnly` 报 `E0213` |
| 单态化后检查 | `compiler/src/verify/decl_check/post_inst.ts` | **改** | 按 §1.2 向规则表追加行（`E0213`、`E0353`、`E0304`、`E0335`） |
| 未证归因 | `compiler/src/verify/decl_check/unprovable.ts:76,84,110` | **改** | 从延迟域 `gated` 判定集合中移除 `gc`（仅保留 `shared`/`raw`/`FiberLocal` 等），使未决 `gc` 类型如实归因 |
| 借用 CFG | `compiler/src/verify/borrow_cfg/types.ts`、`build.ts:175,826` | **改** | ① 为 `CoreType` 补 `gc` / `gc_weak` / `gc_dyn` / `gc_fn` 存储类（取代 `unknown`）；② `builtinSig` 在 `autoDeref` 前识别 `GC_REF` 内建方法（`weak`/`clone`/`eq`/`hash` 均为 `self`，避免 `g.clone()` 误报 `E0211`）；③ `gc` 族归入 `CopyLike`；④ `build.ts:826` 仅保留 `shared`/`raw` 为 deferred |
| 所有权与借用检查 | `compiler/src/verify/ownership_checker.ts` | **改** | 薄钩子调 `verify/gc/gc_ownership.ts`：① Q1 `placeWriteError` 穿透写豁免；② Q2 `*g` 移出/拷贝 `UniqueMove` 报 `E0208`、`gc T.own_self()` 报 `E0211`；③ Q3+`G-43` `*g`/字段/索引/模式绑定 `fromGc` 流向视图或 `dyn`/`fn` 报 `E0215`；④ L808/L1471/L3029/L3273/L4324/L4633 从 deferred `unknown` 口径移除 `gc` |
| 向下转型 | `compiler/src/verify/dyn_downcast.ts:3` | **核对** | 已支持 `gc dyn Tr`，随门禁放开验证正反例，无需重构 |
| 效应推断 | `compiler/src/verify/effect_inferencer.ts:8` | **核对** | 已支持 `new gc → AllocGC`，补单测确认门禁放开后生效 |
| 覆盖断言 | `compiler/src/verify/ty_coverage.ts` | **不改** | `gc` 不再命中门禁，受覆盖不变式硬守护（如漏覆会直接暴露） |
| JS 代码生成 | `compiler/src/backend/js/gen.ts` | **改（TEMP）** | §2.7 运行时 Fail-Closed：入口调 `gc_runtime_guard.findRuntimeGcUsage`，命中抛 `Unsupported`（`TEMP(Txx)`，归 `S2.4-3` 退役） |
| 运行时 | `compiler/runtime/jrt.ts` | **归 S2.4-3** | 不实现托管堆；若有遗漏调用点则同口径 fail-closed 报错 |
| 形式化差距表 | `compiler/tools/formal_diff.gaps.json` | **改** | 清除 4 条 `compiler_lags`（`mat.opt.gcWeak`、`mat.alias.opt.gcWeak`、`mat.gcWeak.dyn`、`mat.gcWeak.fn`） |
| 循环诊断 / 策略 | `W0308` / `E0520` / `gc_policy` | **归 S2.4-2** | 不在本单实现 |
| 泛型未实例化体 | `KA` / `KB` | **归 S2.5** | 泛型体内未具体化 `T` 的 `gc T` 借用分析推迟至 `S2.5` |

### 2.3 `decl_check` / `verify` 中涉及 `gc` 被 `E0109` 门禁的既有注释清单

以下为本次 grep 全量检出的每一条历史门禁假设注释及处置结论：

1. `compiler/src/verify/decl_check/literals.ts:154`（`// vnext 引用（arena / gc …）的可空规则归各卷，S2 放开门禁时再比较；此处 E0109 已拦`）→ **更新实现与注释**：放行 `null` → `gc(weak) T` / `gc? T`。
2. `compiler/src/verify/decl_check/compat.ts:190,194,195,220`（`其余未放开存储域（gc/raw/shared）归各卷规则` / `特性门禁（E0109）已拦`）→ **更新实现与注释**：移除 `gc` 豁免，补全 `gc` 族兼容规则，注释仅留 `raw`/`shared`。
3. `compiler/src/verify/decl_check/unprovable.ts:76,84,110`（`延迟存储域（gc/raw/shared）宿主 → gated`）→ **更新实现与注释**：移除 `gc`，仅保留 `raw`/`shared`/`FiberLocal`。
4. `compiler/src/verify/skip_audit.ts:44`（`gc: "S2.4", shared: "S3.3", raw: "S4.1"`）→ **删除 `gc: "S2.4"`**。
5. `compiler/src/verify/borrow_cfg/build.ts:175,826`（`gc / shared / raw 仍 deferred，按未知处理`）→ **移除 `gc`**，接入实 `CoreType`。
6. `compiler/src/verify/ownership_checker.ts:808,1471,3029,3273,4324,4633`（多处 `gc / shared / raw` 按 `unknown`/deferred 处理注释）→ **逐处移除 `gc`**，字段移出（L3273）改为调 `gc_ownership` 报 `E0208`。
7. `compiler/src/verify/decl_check/bounds.ts:1109`、`post_inst.ts:7,178`、`synth.ts:1000`、`check.ts:1056,1556`、`decl_check/context.ts:215` → 均已为 `gc` 预留正确语义结构，按 §2.2 接入具体检查并刷新注释。

### 2.4 `library/builtin/domains.jni` 中 `GcRef<T>` / `GcWeak<T>` 全部方法消费点表

| 宿主类型 | 内建方法 | 签名与约束 | 消费点与检查位置 |
| :--- | :--- | :--- | :--- |
| `GcRef<T>`（`gc T`） | `weak(self)` | `impl<T: Boxable>` → `gc(weak) T`（`G-44` 新增约束） | `member_access.ts`（`gc_typing.checkGcMethodCall`：校验 `T: Boxable`，`gc dyn`/`gc fn` 报 `E0515`）；`borrow_cfg/types.ts`（`self` 借用，不触发 `autoDeref`） |
| `GcRef<T>`（`gc T`） | `clone(self)` | `impl<T>` → `gc T` | `member_access.ts`（`gc T`/`gc dyn`/`gc fn` 均可用）；`borrow_cfg/types.ts`（显式识别 `self`，防落入 `T.clone(own self)` 误报 `E0211`） |
| `GcRef<T>`（`gc T`） | `eq(self, other: gc T)` | `impl<T>` → `bool` | `member_access.ts` + `check.ts`（Q4 `==`/`!=` 身份相等）+ `bounds.ts`（`Eq` 自动满足） |
| `GcRef<T>`（`gc T`） | `hash(self)` | `impl<T>` → `u64` | `member_access.ts` + `bounds.ts`（`Hash` 自动满足） |
| `GcWeak<T>`（`gc(weak) T`） | `default()` | `impl<T: Boxable>` → `gc(weak) T`（空弱引用） | `member_access.ts`（静态方法 `T.default()` / `gc(weak) T.default()`）+ `bounds.ts`（`Default` 自动满足） |
| `GcWeak<T>`（`gc(weak) T`） | `clone(self)` | `impl<T: Boxable>` → `gc(weak) T` | `member_access.ts` + `bounds.ts`（`Clone` 自动满足）+ `borrow_cfg/types.ts` |
| `GcWeak<T>`（`gc(weak) T`） | `eq(self, other: gc(weak) T)` | `impl<T: Boxable>` → `bool` | `member_access.ts` + `check.ts`（Q4 `==`/`!=` 及 `== null`）+ `bounds.ts`（`Eq` 自动满足） |
| `GcWeak<T>`（`gc(weak) T`） | `upgrade(self)` | `impl<T: Boxable>` → `gc? T` | `member_access.ts` + `borrow_cfg/types.ts`（返回可空强 `gc? T`，需判空收窄后解引用） |
| `GcWeak<T>`（`gc(weak) T`） | `is_alive(self)` | `impl<T: Boxable>` → `bool` | `member_access.ts` + `borrow_cfg/types.ts` |

---

## 3. 规则 × 位置 × 五维矩阵与起点实测

### 3.1 规则 × 位置 × 五维矩阵

五维定义：**① 单态直写**、**② 泛型函数 / 结构体单态化**、**③ 嵌套复合类型（别名 / `Option` / `Vec` / 结构体字段）**、**④ 跨文件 `.jni` + `.jn` / 依赖包**、**⑤ 组合交互（分支收窄 / 模式解构 / 闭包捕获 / 多跳链路）**。

| 规则 / 诊断码 | 核心触发位置 | ① 单态直写 | ② 泛型单态化 | ③ 嵌套复合 / 别名 | ④ 跨文件 `.jni`/`.jn` | ⑤ 组合交互 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Q1** 穿透可写 | `g.f = v`、`g.arr[i] = v`、`g.mut_m()` vs `g = g2`、`bar(mut g)`、`outer.f = g2` | `val g: gc S` 改字段通过；重绑 `g` 报 `E0106` | `fn set<T>(g: gc Box<T>, own v: T)` | `val o: Outer`（含 `g: gc S`）：`o.g.x = 1` 通过，`o.g = g2` 报 `E0106` | `.jni` 声明 `fn f(g: gc S)` | 收窄 `if p != null { p.x = 1 }`；穿过 `gc` 后的只读卫兵子路径仍报 `E0106` |
| **Q2 + `E0208`** | `*g` 移出、`own g.f`、`UniqueMove` 读拷贝、`match *g` 移出、`gc` 实参传 `own` | `val x = own *g` / `own g.u` 报 `E0208`；`push(g)` 无需 `own` | `fn take<T>(g: gc Box<T>) -> T { return own g.v }` 报 `E0208` | `Vec<gc S>` 传值免 `own`；`own g.inner.u` 报 `E0208` | 跨文件 `pub struct` 字段移出报 `E0208` | `if *g is Node { u: x }` 后 `own x` 报 `E0208`；`g.clone()` 不报 `E0211` |
| **Q3 + `G-43` + `E0215`** | `gc` / `g.f` / `*g` / 局部绑定 → `dyn Trait` / `fn(...)` / 视图（`Str`/`Slice`）；`*gc_fn` / `gc fn → fn` | `use_dyn(g)`、`use_dyn(g.btn)`、`g.s.as_str()`、`*gf` 报 `E0215` | `fn f<T: Widget>(g: gc T)` 实例化后 `use_dyn(*g)` 报 `E0215` | 结构体字段/数组元素/返回值带视图来源 `g` 报 `E0215` | 跨文件 trait + `gc` 对象擦除报 `E0215` | `if *g is Node { btn: b } { use_dyn(b) }`、`for item in g.items { use_dyn(item) }` 报 `E0215` |
| **Q4** 身份语义与自动特征 | `==`/`!=`、`<`..`>=`、泛型边界 `Clone`/`Eq`/`Hash`/`Default`/`Ord` | `g1 == g2` 通过；`g == v` 报 `E0345`；`g1 < g2` 报 `E0339` | `check<gc Item>` 满足 `Eq+Hash+Clone`；`gc(weak)` 满足 `Default+Eq+Clone`、不满足 `Hash`（`E0515`） | `HashMap<gc Item, i64>` / `Vec<gc(weak) Item>` | `.jni` 泛型函数 `T: Eq + Hash` | `w1 == null` / `w1 != w2` 通过；`gc dyn` / `gc fn` `==` 与 `hash` 通过 |
| **Q5 + `E0353` + `E0304`** | `gc(weak)? T`、别名 `Maybe<gc(weak) T>`、`gc(weak) dyn/fn`、`w == null`、`w is null` | `gc(weak)? S` 报 `E0353`；`gc(weak) dyn Tr` 报 `E0304`；`val w: gc(weak) S = null` 通过 | `type Opt<T> = T?; Opt<gc(weak) S>` 报 `E0353`；`struct W<T> { w: gc(weak) T }` 实例化 `dyn` 报 `E0304` | `Vec<gc(weak)? S>` 报 `E0353`；字段默认 `= null` 通过 | `.jni` 返回 `gc(weak)? S` 报 `E0353` | `w is null` 报 `E0345` 并带 `G-40` 提示；`new gc(weak) S` 默认 `E0109` / vnext `E0307` |
| **Q6 + `D297` + `G-44`** | `gc` / `gc(weak)` / `gc dyn` / `gc fn` 方法分派与 `.weak()` | `w.bogus()`/`gd.bogus()`/`gf.bogus()` 报 `E0339`；`g.own_m()` 报 `E0211`；`gd.weak()`/`gf.weak()` 报 `E0515` | `fn mk<T: Boxable>(g: gc T) -> gc(weak) T { return g.weak() }` 通过；无 `Boxable` 报 `E0515` | 嵌套 `g.inner.weak()`；`gc dyn Tr` 调 trait `self` 方法通过、调 `own self` 报 `E0211` | `.jni` 暴露 `gc dyn Tr` 调用 `.weak()` 报 `E0515` | `g.clone()` 优先命中 `GcRef.clone(self)` 而非 `T.clone(own self)` |
| **Q10** `new gc fn` 捕获 | 裸捕获 `[c]`、`[copy c]`、`[own r]` | 裸捕获 `new gc fn[c]` 报 `E0205`；`[copy g]` 通过；`[own tree_only]` 报 `E0335` | `fn mk<T>(own x: T) -> gc fn() { return new gc fn[own x]() {} }` 实例化 `TreeOnly` 报 `E0335` | 嵌套闭包捕获 `gc` 与 `gc(weak)` | `.jni` 返回 `gc fn(...)` | `new gc fn[copy c]() { c.count += 1 }`（Q1+Q10 组合）通过 |
| **Q11** `new gc/handle own p` | `p: heap T` 直接传 `new gc own p` / `new handle own p` | `new gc own p` 与 `new handle own p` 均报 `E0515`（提示 `own *p`）；`own *p` 通过 | `fn wrap<T: Boxable>(own x: T) -> gc T` 实例化 `heap A` 报 `E0515` | `p: heap? A` 收窄后仍为 `heap A`，报 `E0515` | 跨文件返回 `heap A` 后构造 `new gc own p` | `new gc own *p` 正常转移内层 `T` 入 `gc` 堆 |
| **`E0213`** `Drop` 钩子 | `fn drop(mut self)` 宿主含强 `gc` 或 `TreeOnly` | 含 `gc T` / `gc? T` / `Vec<gc T>` / `gc fn` / `gc dyn` / `TreeOnly` 字段且定义 `drop` 报 `E0213`；仅含 `gc(weak) T` 通过 | `struct Holder<T> { x: T }` 有 `drop`，实例化 `Holder<gc S>` 报 `E0213`，`Holder<i64>` / `Holder<gc(weak) S>` 通过 | 间接嵌套 `struct A { b: B }`, `struct B { g: gc S }` 且 `A` 有 `drop` 报 `E0213` | 跨文件结构体含 `gc` 字段的 `drop` | `enum E { G(gc S), N }` 定义 `drop` 报 `E0213` |
| **`E0335`** `TreeOnly` 禁入 `gc` | `new gc`、`gc dyn`、`new gc fn[own]`（以及类型位视 `D301` 裁定） | `new gc Cache {}`、`new gc fn[own c]`、`gc dyn` 擦除 `Cache` 报 `E0335` | `fn box_it<T: Boxable>(own x: T) -> gc T { return new gc own x }` 实例化 `Cache` 报 `E0335` | `struct Wrap { c: Cache }` 传递 `TreeOnly`，`new gc Wrap` 报 `E0335` | 跨文件 `pub struct Cache`（含 `handle(own)`/`@tree_only`） | `gc(weak)` 本身非 `TreeOnly`，但 `Cache` 内含 `handle(own)` 为 `TreeOnly` 仍拒 |

### 3.2 起点基线实测数字（HEAD `d2975cdd`，未改任何代码）

1. **跳过门禁摸底**（`node compiler/tools/skip_gate.ts --census`）：
   - 总计 `2647` 单元（`700` 通过）；`reported: 133 (6 acc)`、`gated: 31 (0 acc)`、`external: 130 (79 acc)`、`capability: 125 (0 acc)`。
2. **补丁结构摸底**（`python3 compiler/tools/patch_census.py compiler`）：
   - 总计 `S=54 / F=22 / T=7 / R=283 / W=113 / K=38 / G=9`。
3. **关键大文件基线行数**：
   - `ownership_checker.ts`: `4652` 行；`backend/js/gen.ts`: `5026` 行；`decl_check/check.ts`: `2601` 行；`borrow_cfg/build.ts`: `1668` 行。
4. **全库既有 `fn drop(` 受 `E0213` 影响摸底**：
   - 扫描全部 `.jn` 文件中的 `fn drop(` 并用 `predicates.ts` 计算 `mayContainStrongGc || treeOnly`：全库仅命中 **1 个文件**——`compiler/tests/spec_corpus/E0213/E0213-N1.jn`（既有 `E0213` 负例），**零泛型或既有正例误伤**。
5. **既有 `gap` 语料在 `--allow-vnext` 下的基线红态（4/4 全部漏报）**：
   - `E0208-N1.jn`：`OK(0)`（预期 `E0208`）
   - `E0213-N1.jn`：`OK(0)`（预期 `E0213`）
   - `E0215-N1.jn`：`OK(0)`（预期 `E0215`）
   - `E0335-N6.jn`：`OK(0)`（预期 `E0335`）
6. **25 条定向基线探针（`--allow-vnext` 实测）**：
   - `Q1_val_gc_write`：`E0106,E0348,E0345`（误拒）
   - `Q2_own_deref_gc` / `Q2_copy_unique_deref_gc` / `Q2_match_own_deref_gc`：均报 `E0345`（错码，应为 `E0208`）
   - `Q3_gc_to_stack_dyn` / `Q3_gc_dyn_to_stack_dyn` / `G43_gc_field_to_stack_dyn`：均 `OK(0)`（漏报 `E0215`）
   - `Q3_deref_gc_fn`：`E0345`（错码，应为 `E0215`）；`Q3_deref_gc_dyn`：`E0311,E0345`
   - `Q4_gc_eq_val` / `Q4_gc_ord`：`OK(0)`（漏报 `E0345` / `E0339`）；`Q4_gc_weak_hash`：`E0515`
   - `Q5_gc_weak_nullable` / `Q5_gc_weak_dyn`：`OK(0)`（漏报 `E0353` / `E0304`）；`Q5_gc_weak_is_null`：`E0345`
   - `Q6_D297_unknown_method` / `Q6_gc_own_self`：`OK(0)`（漏报 `E0339` / `E0211`）；`G44_gc_dyn_weak`：`E0311`（应为 `E0515`）
   - `Q10_new_gc_fn_bare_cap`：`OK(0)`（漏报 `E0205`）；`Q10_new_gc_fn_own_treeonly`：`W0201,E0345`（漏报 `E0335`）
   - `Q11_new_gc_own_heap` / `Q11_new_handle_own_heap`：均 `OK(0)`（漏报 `E0515`）
   - `E0208_field_own` / `E0213_generic_inst_drop` / `E0215_call_place_flow` / `E0335_new_gc_treeonly`：均 `OK(0)`（全红）

---

## 4. 编号必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

按 AST 中所有消费 `gc` / `gc(weak)` / `gc dyn` / `gc fn` 类型与值的节点系统清点：

- **FC-1（类型位良构性与构造器边界）**：
  - `TypeRef(gc(weak))` 外层套 `?`（直写、类型别名展开、泛型实参实例化）一律 `E0353`；
  - `TypeRef(gc(weak))` 内层为 `TypeDyn` / `TypeFn`（直写与实例化）一律 `E0304`；
  - `TypeRef(gc)` 嵌套 `gc`/`heap`/`handle` 等非 `Boxable` 内层走既有 `E0304`/`E0515` 路径不放水；
  - 绝不允许出现未落类的 `unknown` 静默放行（`skip_audit` 移除 `gc` 后受 `ty_coverage` 硬断言守护）。
- **FC-2（`NewExpr` 分配与擦除消费点）**：
  - `new gc T { ... }` / `new gc own expr` 载荷含 `TreeOnly` 报 `E0335`（直写 + 泛型 `POST_INST_EXPR_RULES`）；
  - `new gc own p` / `new handle own p` 当 `p: heap T` 时在 `NewExpr` 入口直接报 `E0515`（提示 `own *p`），禁止被 `compat.ts` 的 `HeapUnbox` 静默吞掉；
  - `new gc` 擦除为 `gc dyn Trait` 时检查视图禁擦（`E0203`）与 `TreeOnly` 禁入（`E0335`）；
  - `new gc(weak) ...` 保持语法级拦截（默认 `E0109`、`--allow-vnext` `E0307`）。
- **FC-3（闭包构造 `ClosureExpr` 消费点）**：
  - `new gc fn[...]` 禁止裸捕获（`E0205`）；
  - `own` 捕获校验非 `TreeOnly`（直写 + 泛型 `POST_INST_EXPR_RULES`，违者 `E0335`）；
  - `copy` 捕获校验目标类型满足 `CopyLike`（`gc` / `gc(weak)` / `TrivialCopy` 放行，非 `CopyLike` 按既有捕获规则报错）。
- **FC-4（解引用与赋值 / 写目标 `UnaryExpr(*)`、`AssignStmt`、`CompoundAssignStmt`、`MutArg`）**：
  - `*g` 仅对强 `gc T`（具体 `Boxable` 类型）允许，产生借用视图而非拥有权；`*gc_weak` / `*gc_dyn` 报 `E0345`；`*gc_fn` 报 `E0215`；
  - 写检查 `placeWriteError` 仅在路径**真正穿过 `GC_REF` 边**（`steps.length > 0 || deref || indexed || mutSelfRecv`）时豁免 `!b.mutable`（含 `@tls static` 与收窄后 `gc? T`）；整个 `val g: gc T` 重绑、`bar(mut g)`、只读外层结构体改写 `outer.g = other` 一律 `E0106`；穿过 `gc` 后继续向内扫描，遇只读卫兵/只读视图仍报 `E0106`。
- **FC-5（移出消费点 `OwnExpr`、`CallExpr(own)`、`ReturnStmt`、`StructLit`、`ArrayLit`、`MatchExpr`）**：
  - `gc T` / `gc(weak) T` / `gc dyn` / `gc fn` 自身作为值传入 `own` 位置按 `CopyLike` 复制引用，不触发 `E0201`/`E0211`；
  - 对 `*g`、`g.f`、`g.arr[i]` 或从 `*g` 模式解构出的借用绑定（`fromGc`）执行 `own` 移出、或触发 `UniqueMove` 读拷贝/返回/字段填充/match 移出，一律报 `E0208`（绝不漏成 `OK` 或错报 `E0345`）。
- **FC-6（视图与栈动态分发消费点 `CallExpr`、`AssignStmt`、`ReturnStmt`、`MethodCall`、`LetStmt`）**：
  - 任何 `fromGc` 来源（`g`、`*g`、`g.f`、`g.arr[i]`、模式解构局部绑定、`for` 迭代借用元素）流入栈上 `dyn Trait` / `fn(...)` / 视图类型（`Str`、`Slice<T>`、含视图字段结构体）或在字段上调用返回栈视图的内建方法（如 `g.s.as_str()`），一律报 `E0215`；
  - `gc dyn Trait` 传给 `dyn Trait`、`gc fn(...)` 传给 `fn(...)` 一律报 `E0215`（不静默脱壳）；
  - 明确边界：泛型体内未实例化类型形参 `T` 上的 `KA`/`KB` 借用分析不在本单强行猜测，登记并推迟至 `S2.5`。
- **FC-7（方法调用与二元运算消费点 `MethodCallExpr`、`BinaryExpr`、`TypeBounds`）**：
  - `gc T` / `gc(weak) T` / `gc dyn` / `gc fn` 先查 `BASE_BUILTIN_INDEX` 封闭内建集；`gc T.clone()` 先命中 `GcRef.clone(self)` 不触发 `T.clone(own self)` 误报 `E0211`；
  - `gc dyn` / `gc fn` 调 `.weak()` 校验 `T: Boxable` 失败报 `E0515`（并抑制后续级联 `E0339`/`E0304`/`E0305`）；
  - `gc(weak)` / `gc dyn` / `gc fn` 禁止自动解引用，未知方法一律 `E0339`（`D297`）；`gc T` 调 `T` 的 `own self` 方法报 `E0211`；
  - `==`/`!=` 禁止 `gc T == T`（`E0345`）；`<`/`<=`/`>`/`>=` 报 `E0339`；`gc(weak) T` 满足 `Default`/`Clone`/`Eq` 但不满足 `Hash`/`Ord`（`E0515`）。
- **FC-8（模式匹配与条件收窄消费点 `IsExpr`、`MatchExpr`、`IfStmt`、`ForStmt`）**：
  - `if g != null` / `match` 收窄 `gc? T → gc T` 后，Q1 穿透写与 `fromGc` 传播均保持有效；
  - `if *g is Pat { f: b }` / `match *g` 产出的非 `CopyLike` 绑定标记 `fromGc = true`，防止绕过路径直写检查（`G-43`）；
  - `gc(weak) T` 上 `is null` 保持 `E0345` 并带 `G-40` 修复建议；`gc dyn` 向下转型保持与 `dyn_downcast.ts` 一致。
- **FC-9（声明级析构消费点 `Drop` 钩子 `FnDecl`/`ImplBlock`）**：
  - 所有含 `fn drop(mut self)` 的结构体/枚举（直写 `decl_rules.ts` + 泛型单态化 `post_inst.ts`）若 `mayContainStrongGc === "yes" || treeOnly === "yes"`，一律报 `E0213`；仅含 `gc(weak) T` 允许定义 `drop`。
- **FC-10（§2.7 运行时 Fail-Closed 防线，`backend/js/gen.ts` + `jrt`）**：
  - `S2.4-3` 落地前，`gen.ts` 代码生成入口调用 `gc_runtime_guard.findRuntimeGcUsage(mod)`，只要程序真正实例化/创建/传递/持有运行时 `gc` 值即显式抛出 `Unsupported("gc 托管堆运行时未实现，随 S2.4-3 落地", span)`，**绝不允许生成坏 JS 或在 `jrt` 中崩溃成 `ReferenceError`/`TypeError`**；
  - **显式豁免编译期类型查询**：跳过 `TypeQueryExpr`（如 `compiler/tests/builtins/run_tests.ts:674` 中的 `sizeof<gc fn(i64) -> i64>()`），不破坏已有 `builtins` 回归测试；
  - 实施阶段通过 `node tools/ledger_seq.ts alloc T 1 --task T-20261128-s2-4-1-gc-gate-static` 取号，以 `// TEMP(Txx)` 标注并在 `docs/ledger/compiler.md` 登记退役计划（`S2.4-3` 退役）。

---

## 5. `G-44` 方案与报码依据

- **问题**：现行 `library/builtin/domains.jni:11-29` 将 `weak(self) -> gc(weak) T`、`clone`、`eq`、`hash` 全部放在无约束的 `impl<T> GcRef<T>` 中；一旦放开 `gc` 门禁，`gc dyn Trait` 与 `gc fn(...)` 作为 `GcRef<T>` 宿主会合法看到 `.weak()`，与 Q5 禁 `gc(weak) dyn/fn` 冲突。
- **方案（零平行表）**：
  1. 实测确认 `compiler/src/sema/builtin_sync.ts:1936-1944` 与 `compiler/src/sema/builtin_index.ts:266-325` 原生支持同一宿主类型存在多个带不同 `typeParamBounds` 的 `impl` 块。
  2. 将 `library/builtin/domains.jni` 拆分为：
     - `impl<T: Boxable> GcRef<T> { pub fn weak(self) -> gc(weak) T }`
     - `impl<T> GcRef<T> { pub fn clone(self) -> gc T; pub fn eq(self, other: gc T) -> bool; pub fn hash(self) -> u64 }`
  3. 运行 `node compiler/tools/builtin_sync.ts --write` 自动同步 `compiler/src/sema/builtins.gen.ts` 与 `docs/design/specs/next/10_builtin_and_std_signatures.md`（`gc T.weak` 泛型约束列自动更新为 `T: Boxable`）。
- **调用点报码依据（`E0515_TRAIT_BOUND_UNSATISFIED`）**：
  - `docs/design/specs/next/01_traits_and_generics.md §1.5 IT-2` 第 5 条明文规定：先按宿主类型匹配方法，**匹配后再校验 impl 泛型约束，不满足时报 `E0515`**。
  - `docs/design/specs/next/08_diagnostics_registry.md` 中 `E0515_TRAIT_BOUND_UNSATISFIED` 明确覆盖「内建方法实例化点的类型不满足所需的 Trait 或自动标记约束」。
  - 编译器既有内建条件 `impl` 已有相同先例（`compiler/src/verify/decl_check/member_access.ts:247-255`）。
  - 触发 `E0515` 时同时抑制由此推导出的 `gc(weak) dyn/fn` 产生的级联 `E0304`/`E0305`/`E0339`，保证单点清晰诊断。

---

## 6. 规范回填（`G-43`）与示例可解析核对

### 6.1 计划回填范围（实施阶段同批落地）

1. `docs/design/specs/next/01_traits_and_generics.md §2.1`（及 `next/03 §9` 交叉引用）：补充 `G-43` 规则——经由 `gc` 指针穿透得到的字段/索引/模式解构局部绑定禁止隐式擦除为栈上 `dyn Trait`（与 `gc` 对象本身擦除同属 `E0215`），并附字段直传与 `if *g is Node { btn: b }` 两段反例。
2. `docs/design/specs/next/08_diagnostics_registry.md`：将 `E0353_REDUNDANT_NULLABLE_ON_GC_WEAK` 状态由 `已分配` 更新为 `vnext`，运行 `diag-sync` 更新 `registry.gen.ts` 与 `compiler/tests/diagnostics/run_tests.ts`（`landing.E0353 = "vnext"`，`used.size` 由 `113` 更新为目标值 `117` [待实测，新增 `E0208`/`E0213`/`E0215`/`E0353`，`E0335` 基线已计入]）。
3. `docs/design/specs/tests/35_k0_axiom_examples.md`：`A9-N1`（`E0215`）与 `A10-N1`（`E0335`）由 `mode=parse` 切为 `mode=run`，更新覆盖矩阵与实测表。
4. `docs/ledger/spec_gap_ledger.md`：关闭 `G-43`、`G-44`；`docs/ledger/compiler.md`：关闭 `D297`、登记 §2.7 运行时防线 `TEMP(Txx)`。

### 6.2 示例可解析实测（遵循 `lessons.md #9`）

在当前基线编译器上用 `checkFile(..., true)` 对计划写入 `next/01 §2.1` 的两段 `G-43` 规范示例进行了实测：
- 示例 1（字段直传 `fn bad(g: gc Node) { use_dyn(g.btn) }`）：**0 语法错误（无 `E0105`）**，基线 `--allow-vnext` 返回 `OK(0)`（确认当前漏报 `E0215`）。
- 示例 2（模式解构局部绑定 `if *g is Node { btn: b } { use_dyn(b) }`）：**0 语法错误（无 `E0105`）**，基线 `--allow-vnext` 仅报 `E0345`（因 `*g` 尚未实现解引用），实施 Q2 + `G-43` 后将精确报 `E0215`。

---

## 7. 影响面预测（`impact-predict`）

### 7.1 预测口径说明

全库检索 `\bgc\b`（排除 `docs/design/archive/`、`node_modules/`、`.git/`）共扫出 60 个 `.jn`/`.jni` 文件（加上 `E0109-P3/case.jn` 与多文件包 `lib/mod.jni` 共 65 份全部在默认与 `--allow-vnext` 双模式下完成基线实测）。

1. **本单实施阶段将直接修改内容的文件（`impact_scan` 归入 `contentDiffers`，不列进下方 JSON 三数组）**：
   - `library/builtin/domains.jni`（`G-44` 拆分 `impl<T: Boxable>`）
   - `compiler/tests/spec_corpus/E0109/{E0109-N1.jn,E0109-N4/{case.jn,lib/a.jn},E0109-N5/{case.jn,lib/a.jn},E0109-N6/{case.jn,lib/a.jn},E0109-N15/{case.jn,case.jni},E0109-P3/{case.jn,lib/a.jn}}`（`gc` 迁为仍门禁的 `shared`，保持 `E0109` 门禁覆盖，且 `lib/mod.jni` 诊断保持不变）
   - `compiler/tests/spec_corpus/E0207/E0207-N65.jn`（占位延迟域字段 `gc i64` 迁为 `shared i64`，保住 `mapTok("in")` fail-closed 覆盖）
   - `compiler/tests/spec_corpus/E0208/{E0208-N1.jn,E0208-P1.jn}`、`E0213/{E0213-N1.jn,E0213-P1.jn}`、`E0215/{E0215-N1.jn,E0215-P1.jn}`、`E0335/E0335-N6.jn`（移除 `vnext: true`、由 `mode: gap` 切为 `mode: run`）
   - `compiler/tests/spec_corpus/E0305/E0305-N33.jn`、`E0307/E0307-P1.jn`（移除 `vnext: true`）
2. **默认门禁模式（`impact_scan.ts` 默认口径）未改动文件的预期变化**：
   - `expected_new_reject`：**空数组 `[]`**（零误拒；`E0213` 扫描已验证全库无既有正例触发）。
   - `expected_new_accept`（13 个既有探针文件）：基线仅因 `gc` 门禁 `E0109`（以及 `gc` 未建模引发的 `E0106`/`E0211`/`E0348`/`E0515`）报错，放开门禁并补全 Q1/Q2/Q4/Q5/Q6/Q10 后将转为 `0` 错误。
   - `expected_other_change`（23 个既有语料/探针文件）：基线报错数 > 0，改动后仍 > 0，但 `E0109` 消除或由 `E0109` 转为对应真实静态诊断码（`E0205`/`E0304`/`E0339`/`E0353`/`E0515` 等）。
3. **`--allow-vnext` 模式附加预测（供验收线 `impact_scan --allow-vnext` 复核）**：
   - 在 `--allow-vnext` 模式下，上述 `expected_new_accept` 中 8 个已在 `--allow-vnext` 零报错的探针（`p8.jn`、`H05_gc_default_gate.jn`、`H06_vnext_weak_ops.jn`、`gc_new.jn`、`gc_run.jn`、`gc_sig.jn`、`gc_weak.jn`、`06_gc_fn_capture.jn`）无变化，其余 5 个（`ex2.jn`、`01_gc_weak_dom_node.jn`、`02_gc_policy_cycles.jn`、`03_a16_dom_node.jn`、`07_gc_traits_and_eq.jn`）由报错转零报错（`new_accept`）；
   - 同时 6 个在基线 `--allow-vnext` 下因漏报而返回 `0` 错误的反例探针将由 `0` 错误转为正确报错（`--allow-vnext` 下 `new_reject`，均为预期负例）：`docs/tests/2026-11-15_spec_pending_markers_census_probes/{a1_new_unwrap_gc.jn,a1_unwrap_run.jn}`（Q11 `E0515`）、`docs/tests/2026-11-23_p04_v4_review_probes/ex1.jn`（Q10 `E0205`）、`docs/tests/2026-11-26_s2_4_0_gc_spec_probes/{H07_vnext_redundant_nullable.jn,H08_vnext_unknown_method.jn}`（`E0353`/`E0304`/`E0339`）、`docs/tests/2026-11-26_wave2_gc_probes/gc_bogus.jn`（`D297` `E0339`）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-23_p04_v4_review_probes/ex2.jn",
    "docs/tests/2026-11-23_p04_v4_review_probes/p8.jn",
    "docs/tests/2026-11-26_s2_4_0_gc_spec_probes/H05_gc_default_gate.jn",
    "docs/tests/2026-11-26_s2_4_0_gc_spec_probes/H06_vnext_weak_ops.jn",
    "docs/tests/2026-11-26_wave2_gc_probes/gc_new.jn",
    "docs/tests/2026-11-26_wave2_gc_probes/gc_run.jn",
    "docs/tests/2026-11-26_wave2_gc_probes/gc_sig.jn",
    "docs/tests/2026-11-26_wave2_gc_probes/gc_weak.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/01_gc_weak_dom_node.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/02_gc_policy_cycles.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/03_a16_dom_node.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/06_gc_fn_capture.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/07_gc_traits_and_eq.jn"
  ],
  "expected_other_change": [
    "compiler/tests/naming/corpus_old.jn",
    "compiler/tests/parser/corpus/full_constructs.jn",
    "compiler/tests/surface/corpus_old.jn",
    "compiler/tests/spec_corpus/E0307/E0307-N1.jn",
    "compiler/tests/spec_corpus/E0704/E0704-N5.jn",
    "compiler/tests/spec_corpus/E0713/E0713-P2.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a1_mis.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a1_mis2.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a1_new_unwrap_gc.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a1_new_unwrap_shared.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a1_unwrap_run.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/e307_gw2.jn",
    "docs/tests/2026-11-23_p04_v4_review_probes/ex1.jn",
    "docs/tests/2026-11-25_d242_d245_rework_probes/a6_neg_gc.jn",
    "docs/tests/2026-11-26_d242_d245_step0/d_shared_modes.jn",
    "docs/tests/2026-11-26_pattern_head_spec_backfill_probes/h08_gc_shell_pattern.jn",
    "docs/tests/2026-11-26_s2_4_0_gc_spec_probes/H07_vnext_redundant_nullable.jn",
    "docs/tests/2026-11-26_s2_4_0_gc_spec_probes/H08_vnext_unknown_method.jn",
    "docs/tests/2026-11-26_wave2_gc_probes/gc_bogus.jn",
    "docs/tests/2026-11-26_wave2_gc_probes/gc_mismatch.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/04_new_own_deref.jn",
    "docs/tests/2026-11-27_s2_4_0_gc_spec_step0/05_gc_deref_and_methods.jn",
    "docs/tests/2026-11-27_wave1_tail_mines_acceptance_probes/F_fnval/f4_shadow_alias.jn"
  ]
}
```

---

## 8. 规模评估

- **估算体量**：新建 `compiler/src/verify/gc/` 4 个文件约 `500～650` 行；既有验证器与 `gen.ts` 薄钩子分散改动约 `180～250` 行；`domains.jni` / 规范回填 / `formal_diff.gaps.json` / 测试语料约 `50～65` 个文件（以小语料和规则表行为主）。
- **结论：建议不拆单，保持 `S2.4-1` 单任务闭环**。理由：`gc` 门禁放开是原子切换，一旦 `TypeRef`/`NewExpr` 放开，`ty_coverage` 覆盖不变式、Q1～Q6/Q10/Q11 定型与借用防线、`E0208`/`E0213`/`E0215`/`E0335`/`E0353` 与 §2.7 运行时防线必须同批到位，否则门禁打开后会留下无防护窗口；体量与已顺利闭环的 `S2.3-1a`（`arena` 放开与静态规则）相当，且 `S2.4-prep` 已提前完成 `post_inst.ts` 规则表与 `ownership_checker` 瘦身，无需二次拆单。

---

## 待用户裁定项

### 裁定 1：`E0335` 在 `gc` 宿主上的检查粒度碰撞既有未决台账 `D301`（交接单「需要停下来问」第 4 条明令不得自行择一）

- **冲突与证据**：
  1. 规范文本存在两处不同口径：`docs/design/specs/next/05_handle_and_runtime_borrow.md §5.3`（L447-450）列出 `TreeOnly` 禁止落入「句柄载荷（`new handle T` 的 `T`）；`gc` 对象类型（`new gc T` 的 `T`）」（括号强调构造位）；而 `docs/design/specs/next/01_traits_and_generics.md §4.1`（L531）写「定义处只检查写出的具体类型，涉及形参的部分推迟到实例化后检查」。
  2. 编译器现行 `handle` 实现（已登记未决台账 `docs/ledger/compiler.md` `D301` L1296）处于中间态：具体非泛型类型标注（`struct H2 { h: handle(own) Cache }`、`fn f(x: handle Cache)`）**不报** `E0335`（既有语料 `E0106-N63`、`E0227-N35..N37` 依赖此行为），仅在构造位 `new handle`（`decl_check/check.ts:1536`）以及泛型实例化后的类型位/表达式位（`post_inst.ts:219` `handle_tree_only`、`:275` `new_expr_handle_tree_only`）报 `E0335`。
  3. 交接单「需要停下来问」第 4 条明确要求：`E0335` 落地范围若与既有台账 `D301` 冲突，不得自行择一，须交用户裁定。
- **可选方案**：
  - **选项 A（推荐）——`gc` 与现行 `handle` 严格对齐，统一留待 `D301` 专项收口**：在 `new gc`、`gc dyn` 擦除、`new gc fn[own]` 捕获（具体直写 + 泛型 `POST_INST_EXPR_RULES`）以及泛型实例化类型位（`POST_INST_TYPE_RULES` 新增 `gc_tree_only`）报 `E0335`；具体非泛型类型标注位（如 `struct S { c: gc Cache }`）暂不拦截，与 `handle` 保持同口径，留待 `D301` 一起收口。
  - **选项 B——`gc` 全类型位 + 构造位一律拦截 `E0335`**：除构造/擦除/捕获位外，在 `walkTypes` 具体类型位与 `post_inst` 泛型类型位均拒绝 `gc Cache`（`handle` 暂维持 `D301` 现状，后续补齐）。
  - **选项 C——`gc` 仅拦截构造/擦除/捕获位**：仅在 `new gc`、`gc dyn` 擦除、`new gc fn[own]`（直写 + 泛型 `POST_INST_EXPR_RULES`）报 `E0335`，不往 `POST_INST_TYPE_RULES` 加 `gc_tree_only`（与 `next/05 §5.3` 括号字面严格对齐）。

---

## 请验收线确认项

1. **`G-44` 实现与报码确认**：在 `library/builtin/domains.jni` 拆分 `impl<T: Boxable> GcRef<T> { pub fn weak(self) -> gc(weak) T }` 并同步 `next/10` 与 `builtins.gen.ts`，调用点（`gc dyn` / `gc fn` 调 `.weak()`）按 `next/01 §1.5 IT-2` 第 5 条与 `next/08 E0515` 报 `E0515_TRAIT_BOUND_UNSATISFIED`（并抑制级联 `E0304`/`E0305`/`E0339`），复用既有内建条件 `impl` 机制（`member_access.ts:247-255`），零平行状态表。
2. **`formal_diff.gaps.json` 清零 4 条而非 2 条**：除 `owner: "S2.4"` 的 `mat.opt.gcWeak`、`mat.alias.opt.gcWeak`（`E0353`）外，本单 Q5 落实 `gc(weak) dyn/fn → E0304` 也会同步清零 `owner: "D126"` 的 `mat.gcWeak.dyn`、`mat.gcWeak.fn`，受 `formal_diff.ts` 棘轮约束须同批移除全部 4 条 `compiler_lags`。
3. **既有占位语料迁移 `gc → shared`**：`E0207-N65.jn`（用 `gc i64` 测试延迟域 `unknown` 字段的 `mapTok("in")` fail-closed）以及 `E0109-N1`/`N4`/`N5`/`N6`/`N15`/`P3`（S2.2-1 放开 `handle` 时曾改用 `gc`）在本单切为仍门禁的 `shared`，以维持原测试不变式不退化。
4. **SOP §4.3 连带修复 `new handle own p` Q11 `E0515`**：与 `new gc own p` 同触点（`check.ts:1556`）、同规范明文（`core/02 §2.2.1` 第 3 条）、约 10 行代码 + 2 条语料、零预测外影响，拟随本单根治。

---

## 需留意事项（告知）

- **连带根治同源小漏洞（SOP §4.3）**：扫描发现基线 `new handle own p`（`p: heap T`）静默通过（实测 `OK(0)`），与本单 Q11 `new gc own p` 同源且同入口（`check.ts:1556`），计划在 `IMPLEMENTING` 一并修复为报 `E0515` 并提示 `own *p`。
- **形式化差距表 `compiler_lags` 预计净减 4 条**：除交接单点名的 2 条 `S2.4` 条目（`E0353`）外，Q5 还会一并消除 2 条 `D126` 条目（`mat.gcWeak.dyn`、`mat.gcWeak.fn`）。
- **既有占位语料同步迁移以防覆盖萎缩**：`E0207-N65.jn` 与 `E0109-N1/N4/N5/N6/N15/P3` 将 `gc` 迁为 `shared`；`gen.ts` §2.7 运行时 fail-closed 守卫显式豁免编译期 `TypeQueryExpr`（保护 `builtins/run_tests.ts:674` 的 `sizeof<gc fn(...)>()`）。
- **门禁覆盖面边界提醒**：泛型体内未实例化类型形参的 `KA`/`KB` 借用检查、`W0308`/`E0520` 循环策略、以及 `jrt` 托管堆运行时分别归 `S2.5`、`S2.4-2`、`S2.4-3`，不在本单范围。

---

## 流程摩擦

无
