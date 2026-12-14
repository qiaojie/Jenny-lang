# 任务日志：T-20261214-fvm-3b-views-generics-std-slice-ops（FVM-3b）

- **任务 ID**：`T-20261214-fvm-3b-views-generics-std-slice-ops`（`FVM-3b`）
- **当前状态**：🔎 自检通过，待独立验收
- **所属批次**：`B-20261214-fvm-3b`（形式化验证 MVP 线第 4 刀；与 `B-20261214-p06-1` 物理 0 文件重叠并行）
- **工作分支**：`orch/T-20261214-fvm-3b-views-generics-std-slice-ops`
- **基准 `HEAD`**：`55bc24fa0`（对照基准：`develop` @ `5b52b5d2d`，已确认 `develop` 为 `HEAD` 祖先）
- **执行方**：`agy-code`（实施线，第 0 步 + 编码实施）
- **交接单**：[`docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md`](../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)
- **权威上位依据**：
  - [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md)（§3.2、§3.3、§3.4、§3.5、§4.1–§4.2、§5.1、§6.3 `FVM-3b`、§7 `S3`/`S6`/`S9`、§8 `MVP-Q2`/`MVP-Q4`/`MVP-Q6`/`MVP-Q8` 与附录 D `MC1`/`MC3`/`MC4` 整案拍板）
  - [`fv_hardening_and_contract_audit_design.md`](../../design/tools/fv_hardening_and_contract_audit_design.md)（§1.1 F1 停机采样缺陷修复与 §1.3 / §2.1 组件 1C F3 视图路径门控铁律；待裁定项 F2/F4 明确不在本单范围）
  - [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md)（整案拍板）
  - [`R02 §1.3 / §1.4 / §2`](../../design/specs/reference/02_type_system.md)（`P-42` 整数算术原语、`mut []T ⪯ []T` 单向降级、序列三级模型）、[`R03 §1.2`](../../design/specs/reference/03_traits_and_generics.md)（`Eq`/`Ord`/`Clone`/`Hash` 契约与 `!=` 脱糖）、[`R04 §6.5`](../../design/specs/reference/04_errors_and_effects.md)（`INDEX_OUT_OF_BOUNDS` vs `BAD_LENGTH`）、[`R17`](../../design/specs/reference/17_builtins_registry.md)（`compiler/src/sema/builtins.gen.ts`）
  - 前序验收报告：[`2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md`](../../tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)
  - 待实证参考源（只读对照，绝不修改）：[`library/std/slice/ops.jn`](../../../library/std/slice/ops.jn)、[`library/std/slice/ops.jni`](../../../library/std/slice/ops.jni)、[`library/std/slice/search.jn`](../../../library/std/slice/search.jn)

---

## 1. 第 0 步触点扫描与实测盘点

### 1.1 基线环境、现有测试与门禁实测

- **Z3 环境实测**：`which z3` → `/home/ubuntu/.local/bin/z3`；`z3 --version` → `Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（满足 `>= 4.12.0`）。
- **既有 `fv` 双层套件实测**：`cd compiler && node tests/fv/run_tests.ts` 退出码 `0`（总耗时 54s）：
  - 纯 Node 单元套件：**13 / 13 通过**；
  - 真实 Z3 健全性套件：**45 / 45 通过**（非线性乘除 5 目标：证毕 4、证伪 1、unknown 0，耗时 1048ms）。
- **基线定向守卫实测**：`cd compiler && node tools/regress.ts --only E8,E19,E37,E38,E43` 退出码 `0`（总耗时 32.6s）：
  - `E8` 解析 35/35（1.8s）；
  - `E19` `tsc` **0 错误**（19.9s）；
  - `E37` `src` 扫描 9 项 / 登记 9 项（复位 6、豁免 3），`runtime` 0/0，一致（8.4s）；
  - `E38` 5 探针全在 CPU 阈值内（1.2s）；
  - `E43` 扫描 **155 个文件**，**0 处违规**（白名单 2 项命中 2 处），规则自检 **47/47**（1.3s）。

### 1.2 全仓触点检索清单（逐文件结论，可供验收线同口径复核）

实际检索命令与目录：
1. `rg -n "src/fv|\./fv" compiler/src/ compiler/tools/ compiler/tests/`
2. `wc -l compiler/src/fv/*.ts`（现状 15 文件共 9,999 行）
3. `rg -n "VirViewDesc|VirRootStorage|RootId|opaque_param|slice_bad_length|slice_index_bounds|index_bounds" compiler/src/fv/`
4. 核对 `compiler/src/sema/builtins.gen.ts` 的 `BUILTIN_METHODS_RAW`（691 项）与 `compiler/src/verify/decl_check/{call_sig,operators,type_utils}.ts` 的 `inst.callee` / `recvKeyOf` 口径。

| 命中文件 / 目录 | 现状规模 / 行号 | 处置 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/fv/types.ts` | 197 行 | **不改** | `GoalKind` 已含 `index_bounds`/`slice_index_bounds`/`slice_bad_length`，`TcbEntry`/`InlineRecord`/`VerificationReport` 已完备且向后兼容 |
| `compiler/src/fv/vir.ts` | 303 行 | **改** | 已预留 `RootId`/`VirRootStorage`/`VirViewDesc`/`opaque_param`；补 `ViewRootTree`、`VirUfDecl`、`array_storage`、新 `VirExpr`（`array_select`/`array_store`/`array_const`/`int_wrap`/`uf_call`/`opaque_dummy`/`bit_op`）、`VirFn` 元数据（`roots`/`viewVarRoots`/`opaqueParams`/`ufDecls`）及纯构建辅助 `buildViewBoundsExpr` |
| `compiler/src/fv/adt.ts` | 1,159 行 | **改** | 支持 `TypeSlice`（注册规范 2 字段 `ViewSlice` ADT，禁嵌套视图元素）、`TypeArray`（常量长度求值，禁嵌套视图元素）、`opaque_param` 与 `typeParamSubst`、内建枚举 `Ordering` ADT 注册、以及 `virTypeContainsView`/`virTypeContainsArray`/`virTypeContainsOpaqueParam` 谓词 |
| `compiler/src/fv/call_graph.ts` | 787 行 | **改** | `scanExprFacts` 已遍历全部表达式与调用边；核对 `pubOutputsS` 覆盖默认模式 `mut []T` 含不变式结构体元素（如有）并确保泛型私有助手 `reverse_halves<T>` 正确进入 `inlineEligible` |
| `compiler/src/fv/tcb.ts` | 84 行 | **不改** | `trusted_stmt`/`unverified_ensures`/`assumes_termination` 聚合与 `--tcb-report` 渲染已完备 |
| `compiler/src/fv/vir_ctx.ts` | 383 行 | **改** | 扩展 `LocalVarEntry`（`rootTree`/`arrayRoot`）与 `FnLowerCtx`（`roots`/`viewVarRoots`/`exprRoots`/`ufDecls`/`opaqueFnParams`/`oldRootElems`/`specRootSubst`/`specElemAssumes`/`inlineTypeSubstStack`/`inlineRetRootsStack`）；`coerceExprToType` 支持 `mut []T -> []T` 单向降级；`applyCoercions` 在 `NullLift` 时无损透传 `ViewRootTree` |
| `compiler/src/fv/views.ts` | 新增 | **增** | 独立视图别名描述符与根存储子模块：`ViewRootTree` 合并/跨根失败关闭、`VirRootStorage` 分配、`S6` 路径局部元素值域 `assume` 合成、`IndexExpr` 读写与 `s[lo..hi]` 区间切分、`slice`/`slice_mut`/`split_at_mut`/`swap`/`as_slice`/`as_mut_slice`/`get_opt` 降级 |
| `compiler/src/fv/builtins_model.ts` | 新增 | **增** | 单一封闭 `R17` & `P-42` 内建建模表（373 个已校对键）：序列/视图原语、`char` 纯标量原语（自 `vir_call.ts` 迁入消除双处分散）、`P-42` 整数算术与位原语；导出 `CLOSED_BUILTIN_MODEL_KEYS` 供单测反向校对 `builtins.gen.ts`；未入表一律 `FV_UNSUPPORTED_CONSTRUCT` |
| `compiler/src/fv/vir_pat.ts` | 829 行 | **改** | 模式解构（`val (h, t) = ...`、`if opt is some((h, t))`、`guard is`、`match`、`??`）无损透传与分支合并 `ViewRootTree`，跨根合并立即报 `FV_UNSUPPORTED_CONSTRUCT` |
| `compiler/src/fv/vir_call.ts` | 927 行 | **改（瘦身）** | 删除原内联 `char` 表改调 `builtins_model.ts`；打通泛型函数调用实例化（`dictArgs` + `substTypeParamsStatic`）、默认模式 `mut []T` 纯函数化写回/havoc（`x15`/`S3`）、返回视图唯一根溯源与 F3 路径局部 `assume`、私有助手内联描述符透传、以及 `Elem_T` 协议 Trait 方法（`Eq`/`Clone`/`Ord`/`Hash`）零公理未解释函数与 `full` 档 `assumes_termination` TCB |
| `compiler/src/fv/vir_lower.ts` | 2,172 行（80.8 KB） | **改（控体积，不膨胀）** | 放行函数级泛型形参 `implFn.typeParams`；切片/数组参数与局部 `[N]T` 根分配及 `x15` 入口快照；`IndexExpr` / `AssignStmt(index)` / `ArrayLitExpr` / `ConstructExpr(ArrayHead)` 委托 `views.ts`；`IfExpr` 值分支与视图重绑跨根拦截；`BinaryExpr` 支持 `Elem_T` 的 `==`/`!=`/`<`/`<=`/`>`/`>=`（UF）并拒绝 `slice`/`array`/含不透明分量聚合体 `==`/`!=`；语句级 `@trusted` 在保留缺陷 B 的前提下支持顶层 `ExprStmt(CallExpr)` 对 `mut []T` 根段保长度 havoc；**保留 `D474` 遮蔽防线** |
| `compiler/src/fv/loop_cut.ts` | 779 行 | **改** | ① **闭环 F1**：将 `d0_i := dec.expr` 采样前移至 Step 2 `Havoc + assume(I)` 之后、Step 3a `condStmts` 之前，仍仅在进入 `bodyBlock` 时发射 `assert(0 <= d0_i)`；② Havoc 被重绑的视图变量后，按 `fn.viewVarRoots` 发射路径局部 `assume(0 <= off && 0 <= len && off + len <= rootLen)`（满足 F3） |
| `compiler/src/fv/vcgen.ts` | 408 行 | **改** | `substExpr` 覆盖全部新增 `VirExpr` 变体；入参根存储 `lenVar`（标 `nonNegInt: true` + `enforceRange: true`）与 `elemsVar` 进 `entryEnv`/`inputVars` |
| `compiler/src/fv/smt_emit.ts` | 466 行 | **改** | 发射 `(declare-sort Elem_T 0)`、`__jn_dummy_Elem_T` 与 `(declare-fun uf_...)`；支持 `ViewSlice` ADT、`(Array IndexSort ElemSort)`（Int 档 `Int`、BitVec 档 `(_ BitVec P)`）、入口根长度 `0 <= len <= ISIZE_MAX` 双档断言（`S6`）、以及全部新增 `VirExpr` 节点（含 `int_wrap`、`bit_op`、`array_const` 等） |
| `compiler/src/fv/solver_proc.ts` | 423 行 | **不改** | Z3 增量会话、版本校验、rlimit 与看门狗重发已完备 |
| `compiler/src/fv/counterexample.ts` | 312 行 | **改** | S-expr 解码器扩展支持 `ViewSlice`（`slice(off=..., len=...)`）、`Ordering`、`Elem_T` 符号与 `s.len()` 展示 |
| `compiler/src/fv/index.ts` | 770 行 | **不改** | 拓扑序逐函数求解、TCB 汇总、`--target-bits=32\|64` 重跑类型检查与退出码语义已完备 |
| `compiler/tests/fv/unit_tests.ts` | 815 行 | **改** | 更新 `FC` 矩阵中已放开项（切片/数组/泛型函数），新增 `ViewDesc` / `Array Int Elem_T` 快照、`slice_bad_length` vs `slice_index_bounds`、373 键内建表与 `builtins.gen.ts` 反向校对、跨根视图合并与未入表内建失败关闭单测 |
| `compiler/tests/fv/z3_soundness_tests.ts` | 1,661 行 | **改** | 保留全部 45 项 `FVM-2`/`FVM-3a` 锁，新增 `FVM-3b` 全部里程碑正例（含 64/32 双字长 `binary_search` 与 `std.slice.ops` 副本清单、`[N]T`、`P-42`）与负例锁（`N1`/`N2`/`S9`(`x10`)/`x15`/`x19`/`S6`/F1 `cs03`/F3 视图无泄漏/`cs01`/`cs02`/跨根合并/未入表内建） |
| `compiler/src/jenny_cli.ts` | `:109, :1474` | **不改** | `E43` 9c 懒加载已完备，交接单严禁触碰 |
| `compiler/tools/lower_import_guard.ts` | `:24-30, :288-326` | **不改** | 规则 9a/9b/9c 已覆盖 `compiler/src/fv/**` 全部新增子模块，交接单严禁触碰 |
| `compiler/src/{frontend,syntax,verify,sema,backend}/**`、`compiler/tools/regress.ts`、`library/**`、`runtime/**`、`formal/**`、`docs/design/specs/**` | — | **不改** | 严格遵守交接单 §1 文件边界红线（与并行批 `B-20261214-p06-1` 物理 0 重叠） |

### 1.3 `CoreModuleFile` 切片 / 数组 / 泛型 / `P-42` AST 形态实测核查

在 `/tmp` 临时夹具上调用 `prepareCheckedCoreProgram(..., { targetPtrBytes: 8 })` 实测确认以下关键前端标注（不凭猜测）：
1. **内建 `inst.callee.label` 与 `BUILTIN_METHODS_RAW` 1:1 对齐**：`type_utils.ts#recvKeyOf` 对 `TypeSlice` 返回 `bt.mutable ? "mut []T" : "[]T"`、对 `TypeArray` 返回 `"[N]T"`、对整型/`char` 返回标量名；实测 `s.slice` → `"[]T.slice"`、`s.split_at_mut` → `"mut []T.split_at_mut"`、`a.as_slice` → `"[N]T.as_slice"`、`a.as_mut_slice` → `"[N]T.as_mut_slice"`、`a.widening_mul` → `"u64.widening_mul"`、`c.checked_div` → `"i64.checked_div"`、`a.rotate_left` → `"u64.rotate_left"`。
2. **泛型调用实例化标注**：实测 `rotate_left<T>` 调 `reverse_halves(s, mid)` 与 `reverse_halves<T>` 调 `reverse(head)` 时，`e.typeArgs` 为 `undefined`，而 `e.inst.call.dictArgs` 精确给出 `[TypeName("T")]`，`e.inst.callParamModes` 为 `[null, null]` / `[null]`（验证默认模式 `mut []T` 形参 `mode === null`）。
3. **`mut []T -> []T` 单向降级与 `NullLift`**：实测 `val ro: []i64 = ms` 的 `coerce` 为 `undefined`（无独立 `Coercion` 节点，由 `coerceExprToType` 直接支持单向降级）；`split_first_mut` 的 `return s.split_at_mut(1)` 挂 `coerce: ["NullLift"]`。
4. **数组构造与区间下标**：`[4]i64 { fill: x }` 为 `ConstructExpr(head: ArrayHead, init: FillInit)`；`[2]i64 { 10, 20 }` 为 `ConstructExpr(head: ArrayHead, init: PosInits)`；`[1, 2, 3]` 为 `ArrayLitExpr`；`a[0..2]` 为 `IndexExpr(index: BinaryExpr(op: ".."), ty: TypeSlice)`；`a[1] = 5` / `a[1] += 2` 为 `AssignStmt(target.path: [LValueSeg(kind: "index")])`。
5. **`Elem_T` 协议 Trait 方法与比较算符**：实测 `s[0] == target`（`T: Eq`）为 `BinaryExpr(op: "==", inst.callee: { kind: "builtin", label: "==" })`；`s[0].clone()`（`T: Clone`）为 `CallExpr(inst.callee: { kind: "trait_method", fn: clone, traitKey: "Clone", isDyn: false })`。

---

## 2. 模块拆分方案与严格无环 DAG（回答交接单 §3 #1）

新增 **`views.ts`** 与 **`builtins_model.ts`** 两个职责清晰的子模块，将 `char` 内建表从 `vir_call.ts` 迁入 `builtins_model.ts`，避免继续膨胀 80.8 KB 的 `vir_lower.ts`。全目录 **17 个模块**构成严格无环 DAG（**0 值循环、0 类型循环、0 模块级可变状态**），100% 满足 `E43` 第 9 条与 `E37`：

| 层 | 模块 | 新增/改动 | 精确出向导入（全在 E43 9a 白名单内） | 模块级可变状态 |
| :-: | :--- | :---: | :--- | :-: |
| L0 | `fv/types.ts` | 不改 | `../frontend/span.ts` | **0** |
| L1 | `fv/vir.ts` | 改 | `../frontend/span.ts`、`./types.ts` | **0** |
| L2 | `fv/adt.ts` | 改 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/{type_names,type_subst,user_eq}.ts`、`./{types,vir}.ts` | **0** |
| L3 | `fv/call_graph.ts` | 改 | `../core/{ast,drop_hook}.ts`、`../frontend/span.ts`、`../sema/{type_names,type_subst}.ts`、`./{types,adt}.ts` | **0** |
| L4 | `fv/tcb.ts` | 不改 | `./types.ts` | **0** |
| L5 | `fv/vir_ctx.ts` | 改 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/const_eval.ts`、`./{types,vir,adt,call_graph}.ts` | **0** |
| L5b | `fv/views.ts` | **新增** | `../core/ast.ts`、`../frontend/span.ts`、`./{types,vir,adt,vir_ctx}.ts` | **0** |
| L6a | `fv/builtins_model.ts` | **新增** | `../core/ast.ts`、`../frontend/span.ts`、`./{types,vir,adt,vir_ctx,views}.ts` | **0** |
| L6b | `fv/vir_pat.ts` | 改 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/type_names.ts`、`./{vir,adt,vir_ctx,views}.ts` | **0** |
| L6c | `fv/vir_call.ts` | 改 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/type_subst.ts`、`./{types,vir,adt,call_graph,vir_ctx,views,builtins_model}.ts` | **0** |
| L7 | `fv/vir_lower.ts` | 改 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/{const_eval,type_names,type_subst}.ts`、`./{types,vir,adt,call_graph,vir_ctx,views,vir_pat,vir_call}.ts` | **0** |
| L8 | `fv/loop_cut.ts` | 改 | `../frontend/span.ts`、`./{types,vir}.ts` | **0** |
| L9 | `fv/vcgen.ts` | 改 | `../frontend/span.ts`、`./{types,vir}.ts` | **0** |
| L10 | `fv/smt_emit.ts` | 改 | `./{types,vir,vcgen}.ts` | **0** |
| L11 | `fv/solver_proc.ts` | 不改 | `node:*`、`./{types,smt_emit}.ts` | **0** |
| L12 | `fv/counterexample.ts` | 改 | `./{types,vir,vcgen}.ts` | **0** |
| L13 | `fv/index.ts` | 不改 | `node:*`、`../check_file.ts`、`./{types,tcb,vir_lower,loop_cut,vcgen,smt_emit,solver_proc,counterexample}.ts` | **0** |

**无平行状态表核查结论**：不新增平行类型推导表或平行内建签名表；内建建模表 373 个键在单测中与单一真值源 `sema/builtins.gen.ts#BUILTIN_METHODS_RAW` 逐键反向校对；泛型实参代换复用 `sema/type_subst.ts#substTypeParamsStatic`；定长数组常量长度复用 `sema/const_eval.ts`；用户 `Eq` 检查继续复用 `sema/user_eq.ts`。

---

## 3. 核心机制详细设计

### 3.1 视图别名描述符状态机、循环 Havoc、F3 路径门控与 SMT `Array` 编码（回答交接单 §3 #2）

#### 3.1.1 双层表示：SMT `ViewSlice(off, len)` + 静态根溯源树 `ViewRootTree`

1. **底层根存储 `VirRootStorage`**：
   - 每个底层序列存储——切片形参 `[]T` / `mut []T`、数组形参 `[N]T`、局部定长数组 `[N]T`——分配唯一 `RootId`，关联 `(lenVar: isize, elemsVar: Array IndexSort ElemSort, fixedLen?: number, isParam?: boolean)`。
   - **切片形参**：`isParam = true`；入口 `lenVar` 标记 `enforceRange = true, nonNegInt = true`，仅此一处作为顶层静态类型边界约束 `0 <= lenVar <= ISIZE_MAX`（双档一致，闭环 `S6` 且严守 F3）；`elemsVar` 为入口符号数组变量。
   - **默认模式 `mut []T` 纯函数化（闭环 `x15`）**：凡形参类型为 `mut []T`（即使 `p.mode === null`）或 `p.mode === "mut"`，入口均建立快照 `old$root_elems$<root> := elemsVar` 与 `old$<p> := <p>`，供 `ensures` 引用 `old(s.len())` / `old(s[i])`。
   - **定长数组 `[N]T`**：`fixedLen = N`（`0 <= N <= ISIZE_MAX`），`lenVar` 恒为 `N`；`[N]T { fill: v }` 经 `array_const` 编码为无量词 `((as const (Array IndexSort ElemSort)) v)`；`[e0, ...]` / `[N]T { e0, ... }` 经链式 `array_store` 初始化；按值复制 `val b: [N]T = a` 为 `b` 分配独立 `RootId` 并做 O(1) 函数式数组赋值 `elemsVar[b] := elemsVar[a]`，确保写 `b[i]` 不污染 `a`，而 `a.as_slice()` / `a.as_mut_slice()` 共享 `a` 的 `RootId` 实现立即写穿。
2. **运行时值与静态根溯源**：
   - 任何 `[]T` / `mut []T` 在 SMT 中均编码为规范 2 字段 ADT `ViewSlice = (mk_ViewSlice (view_off IndexSort) (view_len IndexSort))`，从而**天然无损穿透** `Tuple`（`(mut []T, mut []T)`）、`Option`（`(mut []T, mut []T)?`）、`ValStmt` 解构、`if`/`match`/`guard`/`??` 与 `vcgen` SSA Phi 节点。
   - 同步在 `views.ts` 中维护结构化静态根溯源树 `ViewRootTree`：
     - `none`（非视图值）、`slice(root: RootId)`、`tuple(items)`、`option(inner)`、`option_none`（`null` 字面量通配，可与任意 `option(X)` 无损合一）。
   - **分支合并与视图重绑失败关闭**：
     - `if`/`match`/`??` 汇合或 `rest = tail` 重绑时调用 `unifyViewRootTrees(a, b)`：同根（或一侧发散/`option_none`）则合并成功；只要存在任一视图分量指向不同 `RootId`，立即报 `FV_UNSUPPORTED_CONSTRUCT`。
3. **读写立即落根、子视图切分与故障精准分账（闭环 `S9`/`x10`/`MC1`/`x19`）**：
   - `v[i]`：发射 `Goal(index_bounds, 0 <= i && i < view_len(v))`，读 `array_select(elemsVar[root], view_off(v) + i)`；
   - `v[i] = val` / `v[i] op= val`：发射 `index_bounds`，立即更新 `assign elemsVar[root] := array_store(elemsVar[root], view_off(v) + i, newVal)`（`lenVar` 不变，写穿立即可见，且 `assign elemsVar[root]` 自动纳入 `loop_cut` `Modifies(body)`）；
   - `v.swap(i, j)`：发射两条 `index_bounds`，先读 `ei`/`ej` 再原子双 `store` 落回 `elemsVar[root]`；
   - `v.slice(start, count)` / `v.slice_mut(start, count)`：先发射 `Goal(slice_bad_length, 0 <= count)`（对应 `BAD_LENGTH`），再发射 `Goal(slice_index_bounds, 0 <= start && start <= v.len && math(start + count) <= v.len)`（对应 `INDEX_OUT_OF_BOUNDS`），返回 `mk_ViewSlice(view_off(v) + start, count)`（同 `root`）；
   - `v.split_at_mut(mid)`：发射 `Goal(slice_index_bounds, 0 <= mid && mid <= v.len)`，返回互斥双描述符 `(mk_ViewSlice(v.off, mid), mk_ViewSlice(v.off + mid, v.len - mid))`（同 `root`）；
   - `v[lo..hi]` / `a[lo..hi]`：发射 `Goal(slice_index_bounds, 0 <= lo && lo <= hi && hi <= v.len)`，返回只读 `mk_ViewSlice(v.off + lo, hi - lo)`（同 `root`）。
4. **`S6` 数组元素值域无量词路径局部注入 + F3 路径门控铁律**：
   - **SMT `Array` 声明**：`Int` 档为 `(Array Int <ElemSort>)`；`BitVec` 档为 `(Array (_ BitVec P) <ElemSort>)`（`P = targetBits`，绝不混用 `Int` 与 `BitVec`）。
   - **元素值域（闭环 `S6` 且不引入 `forall` 量词）**：在任意基本块读取 `select(elems, idx)`（`IndexExpr` / `get_opt` / 复合赋值读）时，若 `elemTy` 为整型（`Int` 档）、`char`（双档）或含整型/`char` 的纯值 ADT，立即将读值绑定临时量 `$elem_k` 并在当前块 `out` 发射路径局部 `VirStmt { kind: "assume", expr: elemRange($elem_k, elemTy) }`；规约表达式内产生的 `select` 项同步收集到 `ctx.specElemAssumes`，由调用点在 `assert`/`assume` 前以路径局部 `VirStmt { kind: "assume" }` 注入。这样在循环 Havoc `elemsVar` 后读出的 `i8`/`char` 依然精确守住值域，既不产假反例，也不漏算术溢出，且 100% 走 `curReach` 路径链。
   - **F3 路径局部视图门控铁律**：
     - 除函数入口参数根的 `0 <= rootLen <= ISIZE_MAX` 外，**严禁**将任何块内新产生的视图偏移/长度关系挂入顶层 `enforceRange` 或顶层无条件公理；
     - 以下三类视图区间约束**一律发射为 `VirStmt`/`VirCfgOp { kind: "assume", expr }` 走 `vcgen.ts` `curReach` 路径链**：
       1. 循环 `loop_cut.ts` Havoc 被重绑的视图变量 `v`（查阅 `fn.viewVarRoots`）后，在 Havoc 块内重注入 `0 <= v.off && 0 <= v.len && math(v.off + v.len) <= rootLen[v.root]`；
       2. 模块化调用返回视图（如 `split_first_mut(s)` 或 `sub_slice(s, p)`）后，在调用点基本块内发射 `0 <= r.off && 0 <= r.len && math(r.off + r.len) <= rootLen[root]`（`T?` 内用 `adt_is(some, r) ==> ...` 守卫）；
       3. 模块化调用含 `mut s: mut []T`（重绑头）实参 Havoc 后，在调用点基本块内发射同构路径局部 `assume`。
5. **调用摘要、有界内联与 `@trusted` 视图效应（闭环 `S3`/`MM10`/`x15`）**：
   - **私有助手有界内联**（如 `rotate_left<T>` 内联 `reverse_halves<T>`）：透传调用方 `ViewSlice` 与 `ViewRootTree`（及泛型实参代换 `inlineTypeSubstStack`），内联体内 `split_at_mut`/`reverse` 直接在同一 `RootId` 上保持精确偏移与长度；若内联体返回视图，校验所有 `return` 路径的 `ViewRootTree` 一致。
   - **模块化调用摘要**（如 `reverse(head)` / `zero_first(s)`）：① 以调用方描述符与当前 `elemsVar[root]` 检查 `callee_requires`；② 对所有 `mut []T` 实参（含默认传参模式！）发射 `havoc elemsVar[root]`（保 `lenVar[root]` 不变，自动进循环 `Modifies(body)` 闭环 `S3`）；③ `oldSubst` 绑定入前 `ViewSlice` 与 `$pre_elems` 快照、`postSubst` 绑定新 `elemsVar[root]` 降级 `callee.ensures`；④ 若返回视图，从调用实参视图根集合静态确定唯一 `RootId`（0 根或 $\ge 2$ 不同根一律失败关闭），并按 F3 发射路径局部区间 `assume`。
   - **语句级 `@trusted` 调用**（如 `chunks_mut` 内 `@trusted("...") f(head)`）：保留 FVM-2 缺陷 B（赋值/声明右侧含调用仍一律失败关闭），仅放行顶层 `ExprStmt(CallExpr)`：实参须通过 `checkTrustedExpr`（无嵌套调用/无 `static`），对全部 `mut` 实参根及含 `mut []T` 实参的 `elemsVar[root]` 执行保长度 `havoc`（保持 `rootLen` 与 `rest` 偏移/长度不变），并记入 `trusted_stmt` TCB。

### 3.2 `Elem_T` 透明元素泛型（闭环 `MVP-Q4`）

1. **类型与 SMT 编码**：
   - 放行顶层函数（及模块内非泛型 `impl` 上带方法级类型形参的函数）的普通类型形参 `T`（常量泛型 `const N` 与参数包继续失败关闭）；
   - 在 SMT-LIB2 头部（`declare-datatype` 之前）为每个引用的类型形参发射 `(declare-sort Elem_<T> 0)` 与非空占位常量 `(declare-const __jn_dummy_Elem_<T> Elem_<T>)`（供 `defaultDummyExpr` 支撑 `if`/`match`/`T?` 临时槽初始化）；
   - 支持 `T`、`[]T`、`mut []T`、`[N]T`、`T?`、元组与非递归聚合体中的多态读取、写入、`swap`、返回及跨泛型函数调用/内联（调用点从 `e.inst.call.dictArgs` 取实参经 `substTypeParamsStatic` 实例化）。
2. **`T` 上协议 Trait 方法边界（零假通过防线）**：
   - 当泛型函数内对 `opaque_param` `T` 执行内建协议 Trait 运算/方法时：
     - `Eq`：`a == b` / `a.eq(b)` → `(declare-fun uf_eq_Elem_<T> (Elem_<T> Elem_<T>) Bool)`；`a != b` → `(not (uf_eq_Elem_<T> a b))`（`R03 §1.2`）；绝不编码为 SMT 恒等 `=`；
     - `Clone`：`a.clone()` → `(declare-fun uf_clone_Elem_<T> (Elem_<T>) Elem_<T>)`；
     - `Ord`：`a.cmp(b)` → `(declare-fun uf_cmp_Elem_<T> (Elem_<T> Elem_<T>) E_builtin_Ordering)`；`<`/`<=`/`>`/`>=` 归约到 `uf_cmp_Elem_<T>` 与 `Ordering` 变体比较；
     - `Hash`：`a.hash()` → `(declare-fun uf_hash_Elem_<T> (Elem_<T>) <u32Sort>)`（Int 档附路径局部 `u32` 值域 `assume`）；
   - 以上全部按**零公理未解释函数**处理（对依赖 `T` 具体语义的 `ensures` 绝不假通过），且在 `"full"` 档自动记录 `TcbEntry { kind: "assumes_termination", ... }`（`MM4`）；
   - `dyn Trait`（`isDyn === true`）与任意非协议用户 Trait 方法继续失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`。

### 3.3 `loop_cut.ts` 根治 F1（`while` 条件副作用 `decreases` 采样切面修复）

- **现状根因**（`compiler/src/fv/loop_cut.ts:270-324`）：`cutLoop` 先执行 `cutStmts(spec.condStmts, ctx)`（L284），再于 `bodyBlock`（L309）采样 `d0_i := dec.expr`，导致 `while bump(mut x) decreases x { x = x - 1 }` 中 `d0` 采到副作用后递增的值 $x+1$，使死循环被误判为 `unsat`。
- **根本修法**（唯一定义处 `loop_cut.ts#cutLoop`）：
  1. 在 Step 2 `Havoc + assume(implicitInvariants) + assume(userInvariants)` **之后**、Step 3a `cutStmts(spec.condStmts, ctx)` **之前**，统一采样快照 `d0_i := dec.expr`（Loop Head 切面）；
  2. 仍**仅在进入 `bodyBlock`（`cond == true`）后**发射 `assert(0 <= d0_i)`（避免 `cond == false` 直接退出时误报非负）；
  3. `latchBlock` 保持不变，校验 `0 <= D_next` 与 `lex_lt(D_next, d0)`。
- 对无副作用条件（含全部 `for_range`），`d0` 与原位置 100% 语义等价，现有 45 项 Z3 套件零退化；对 `cs03` 死循环，Z3 立即产出 `decreases_strict` `sat` 反例。

### 3.4 封闭 `R17` 内建建模表与 `P-42` `Int`/`BitVec` 分档及 Z3 耗时实测预判（回答交接单 §3 #4）

#### 3.4.1 封闭建模表全集（共 **373 键**，已脚本实测 **373/373 全部存在于 `BUILTIN_METHODS_RAW`**，0 缺失）

> **校对发现**：`R02 §1.3`、`library/builtin/scalars.jni` 与 `builtins.gen.ts` 中并无 `saturating_neg`（饱和族为全体整数 `saturating_add`/`saturating_sub`/`saturating_mul` 与有符号 `saturating_abs`）；严格以真值源为准，不虚构 `saturating_neg`。

| 类别 | 宿主与方法键（全量精确键） | 键数 | 触发档位 | 精确数学 / SMT 语义 |
| :--- | :--- | --: | :---: | :--- |
| **切片只读视图** | `[]T.{len, is_empty, slice, get_opt}` | 4 | 保持 `Int`（双档兼容） | `len`/`is_empty` 读 `view_len`；`slice` 发 `slice_bad_length` + `slice_index_bounds` 产新描述符；`get_opt` 界内 `some(select)`（附 `S6` 范围 `assume`）否则 `none` |
| **切片可变视图** | `mut []T.{len, is_empty, as_slice, slice, slice_mut, split_at_mut, get_opt, swap}` | 8 | 保持 `Int`（双档兼容） | `as_slice` 透传同描述符；`split_at_mut` 发 `slice_index_bounds` 产双描述符；`swap` 发两条 `index_bounds` 原地双 `store` |
| **定长数组** | `[N]T.{len, as_slice, as_mut_slice, get_opt, swap}` | 5 | 保持 `Int`（双档兼容） | `len` 返常量 `N`；`as_slice`/`as_mut_slice` 产 `(arrRoot, 0, N)`；`swap` 原地双 `store` |
| **`char` 标量** | `char.{from_u32, len_utf8, is_ascii, is_ascii_digit, is_ascii_alphabetic, is_ascii_whitespace}` | 6 | 保持 `Int`（双档兼容） | 自 `vir_call.ts` 迁入统一管理，保持 `R02 §1.3` #9 精确定义 |
| **`P-42` 受检算术** | 10 整数 × `{checked_add, checked_sub, checked_mul, checked_div, checked_rem, checked_neg}` | 60 | 保持 `Int`（双档兼容） | 越界 / 除零 / 有符号 `MIN / -1` / 无符号 `checked_neg(a != 0)` 返 `none`，否则 `some(res)`；零故障目标 |
| **`P-42` 环绕算术** | 10 整数 × `{wrapping_add, wrapping_sub, wrapping_mul, wrapping_neg}` | 40 | 保持 `Int`（双档兼容） | `Int` 档按 `int_wrap`（无符号 `mod 2^W`，有符号二补码折返）；`BitVec` 档直接 `bvadd`/`bvsub`/`bvmul`/`bvneg`；零故障目标 |
| **`P-42` 饱和算术** | 10 整数 × `{saturating_add, saturating_sub, saturating_mul}` | 30 | 保持 `Int`（双档兼容） | `math(a op b)` 夹逼至 `[MIN(T), MAX(T)]`（`BitVec` 档经 130 位有符号扩展精确比较）；零故障目标 |
| **`P-42` 溢出标记算术** | 10 整数 × `{overflowing_add, overflowing_sub, overflowing_mul, overflowing_neg}` | 40 | 保持 `Int`（双档兼容） | 返回 `(wrapping_res, overflow_bool)`（无符号 `overflowing_neg` 仅 `a == 0` 为 `false`，有符号仅 `a == MIN` 为 `true`） |
| **`P-42` 有符号安全绝对值** | 5 有符号整数 × `{checked_abs, wrapping_abs, saturating_abs, overflowing_abs, unsigned_abs}` | 25 | 保持 `Int`（双档兼容） | 对齐 `R02 §1.3` #4 与 `jrt.ts:10842-10861`（`MIN` 处溢出/环绕回 `MIN`/饱和到 `MAX`/`unsigned_abs` 精确返回 `2^{W-1}`） |
| **`P-42` 无符号宽乘与进借位** | 5 无符号整数 × `{widening_mul, carrying_add, borrowing_sub}` | 15 | 保持 `Int`（双档兼容） | `widening_mul` 返回 `(low, high)`（`Int` 档 `mod/div 2^W`，`BitVec` 档 `2W` 位 `bvmul` 切片）；`carrying_add`/`borrowing_sub` 精确进借位 |
| **`P-42` 位移与循环移位** | 10 整数 × `{checked_shl, checked_shr, wrapping_shl, wrapping_shr, overflowing_shl, overflowing_shr, rotate_left, rotate_right}` | 80 | **触发 `BitVec`** | 自动置 `ctx.usesBitwise = true`；移位量 `u32` 按 `rhs >= BITS` 判越界、按 `rhs & (BITS - 1)` 掩码循环/环绕移位（`BitVec` 精确位模式） |
| **`P-42` 位计数** | 10 整数 × `{count_ones, count_zeros, leading_zeros, trailing_zeros, leading_ones, trailing_ones}` | 60 | **触发 `BitVec`** | 自动置 `ctx.usesBitwise = true`；`leading/trailing` 采用无量词 ITE 链、`count_ones` 采用 `W` 位零扩展求和，返回 `isize`（`0..=BITS`） |

**严格封闭规则**：以上 373 键以外的任意内建调用（含 `to_le_bytes`/`reverse_bits`/`encode_utf8`/`get`/`as_ptr`/`Vec.*`/`String.*`/`str.*`/`f32.*`/`f64.*` 等）一律在 `builtins_model.ts` 失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`。

#### 3.4.2 Z3 5.4.1 64 位 `BitVec` / 乘除 / `Array` 混合场景耗时实测

在当前宿主机（Linux `aarch64`，Z3 5.4.1）直接运行 10 组真实 SMT-LIB2 探针实测如下：

| 场景探针 | SMT 编码特征 | Z3 5.4.1 实测结果 | 实测耗时 |
| :--- | :--- | :---: | --: |
| `Int_Array_ElemT_swap` | `Array Int Elem_T` + `swap` | `unsat` | 10 ms |
| `Int_S9_write_through` | 子视图写穿后读父切片除零 | `sat` | 5 ms |
| `Int_widening_mul_comm_and_bounds` | `u64` 符号 `widening_mul` 恒等式（`Int` 档） | `unsat` | 6 ms |
| `BV64_widening_mul_const` | `u64` 常量宽乘（128 位 `bvmul`） | `unsat` | 6 ms |
| `BV64_widening_mul_comm` | `u64` 符号宽乘交换律（128 位 `bvmul`） | `unsat` | 5 ms |
| `BV64_Array_plus_sym_mul` | `Array (_ BitVec 64) (_ BitVec 64)` + 64 位符号 `bvmul` | `unsat` | 14 ms |
| `BV64_Array_div_sym` | `Array (_ BitVec 64) (_ BitVec 64)` + 64 位符号 `bvudiv` | `unsat` | 28 ms |
| `BV64_leading_zeros_bounds` | 64 位无量词 ITE `leading_zeros` 值域与定值 | `unsat` × 2 | 11 ms |
| `BV64_count_ones_bounds` | 64 位 `count_ones` 值域与定值 | `unsat` × 2 | 74 ms |
| `BV64_rotate_left_id` | 64 位符号移位量 `rotate_left`/`rotate_right` 往返恒等 | `unsat` | 521 ms |

**预判结论**：线性切片/数组操作与绝大多数 64 位 `BitVec` 算术/数组混合查询均在 5–75 ms 区间，64 位符号量循环移位往返恒等在 ~520 ms 内证毕，远低于默认 10,000 ms 单目标超时与 5,000,000 rlimit；`widening_mul` / 算术类 `P-42` 默认保持在 `Int` 档可彻底避免无关位爆破，仅位移/循环移位/位计数触及 `BitVec` 档。

### 3.5 `std.slice.ops` 与 `binary_search` 副本实证逐函数推演（回答交接单 §3 #3）

全部实证用例放置在 `compiler/tests/fv/` 独立副本中，**严禁修改冻结的 `library/std/**`**。逐函数推演如下：

| 函数（对照源码位置） | 副本最小 `requires` / `invariant` / `decreases` / `@trusted` | 触及原语与核心能力 | 64 位 & 32 位预期验证目标 |
| :--- | :--- | :--- | :--- |
| **`binary_search`**（受检切片版，参照 `search.jn:78`） | 无入口 `requires`；`while lo < hi invariant 0 <= lo && lo <= hi && hi <= haystack.len() decreases hi - lo`；`ensures match result { some(idx) -> 0 <= idx && idx < haystack.len() && haystack[idx] == target, null -> true }` | `[]T.len`、`haystack[mid]`、`NullLift`、`match` in `ensures` | `hi - lo` / `(hi - lo) / 2` / `lo + ...` / `mid + 1` 无溢出、无除零、`haystack[mid]` 零越界、`invariant` 基例+归纳步、`decreases` 非负+严格递减、`ensures` 全部 `unsat`（64/32 位双过）；变异 `N1`/`N2` 必 `sat` |
| **`split_at<T>`**（`ops.jn:77-82`） | `requires 0 <= mid && mid <= s.len()`；`ensures result.p0.len() == mid && result.p1.len() == s.len() - mid` | `Elem_T`、`[]T.len`、`[]T.slice`、元组描述符穿透 | 两次 `slice` 的 `slice_bad_length` + `slice_index_bounds`、`s.len() - mid` 无溢出、`ensures` 全证毕（64/32 位） |
| **`reverse<T>`**（`ops.jn:109-117`） | 无 `requires`；`while i < j invariant 0 <= i && j < s.len() && j >= -1 decreases s.len() - i`（注：用 `s.len() - i` 而非 `j - i`，防止相邻交换后 `j' - i' == -1` 触发收尾 `decreases_nonneg` 假失败） | `Elem_T`、默认模式 `mut []T`（`x15`）、`mut []T.len`、`mut []T.swap`、循环 `Modifies(elemsVar)` | `s.len() - 1` 无溢出（空切片为 `-1`）、`s.swap(i, j)` 双 `index_bounds`、`i += 1`/`j -= 1` 无溢出、不变式与停机全证毕（64/32 位） |
| **`rotate_left<T>` + 私有 `reverse_halves<T>`**（`ops.jn:122-131`） | `rotate_left`：`requires 0 <= mid && mid <= s.len()`；`reverse_halves` 无契约 | `Elem_T`、泛型私有助手有界内联（depth 1）、`mut []T.split_at_mut`、元组解构描述符、调用已证 `reverse<T>` | `reverse_halves` 内联透传 `root_s` 与 `requires`，`split_at_mut(mid)` `slice_index_bounds` 及三次 `reverse` 调用 0 TCB 全证毕（64/32 位） |
| **`rotate_right<T>`**（`ops.jn:133-138`） | `requires 0 <= k && k <= s.len()` | `Elem_T`、`mut []T.slice`、`[]T.len`、调用已证 `rotate_left<T>` | `s.slice(0, k)` 检界（`slice_bad_length` + `slice_index_bounds`）、`s.len() - count` 零减法溢出、`rotate_left` `callee_requires` 全证毕（64/32 位） |
| **`split_first_mut<T>`**（`ops.jn:84-89`） | 无 `requires`；`ensures match result { null -> s.is_empty(), some((h, t)) -> !s.is_empty() && h.len() == 1 && t.len() == s.len() - 1 }` | `Elem_T`、`mut []T.is_empty`、`mut []T.split_at_mut`、`NullLift` 包裹双视图元组、`if opt is some((h, t))` 调用侧解构 | 非空分支由 `0 <= s.len() && s.len() != 0` 推出 `1 <= s.len()`，`split_at_mut(1)` `slice_index_bounds` 与 `ensures` 全证毕（64/32 位）；调用方写 `h[0]` 写穿可证 |
| **`chunks_mut<T>`**（`ops.jn:91-107`） | `requires chunk_size > 0`；`while rest.len() > 0 invariant 0 <= rest.len() && rest.len() <= s.len() decreases rest.len()`；对 `f(head)` 标 `@trusted("opaque user callback")` | `Elem_T`、不可达分支 `s.slice(0, -1)` 空真、视图重绑 `rest = tail`、`loop_cut` Havoc 后重注入合法区间不变式（F3）、`@trusted` 对 `head` 根保长度 havoc | `s.slice(0, -1)` 因 `requires chunk_size > 0` 不可达证毕、`split_at_mut(n)` 零越界、`rest.len()` 严格递减停机、1 条 `trusted_stmt` 精确记入 TCB（64/32 位） |

---

## 4. 改什么 / 不改什么

### 4.1 改什么

1. 按 §2 的 17 模块严格无环 DAG 演进 `compiler/src/fv/**`（新增 `views.ts`、`builtins_model.ts`，其余 11 个相关模块定向增强，`types.ts`/`tcb.ts`/`solver_proc.ts`/`index.ts` 不改），完整交付交接单 §2.1～§2.3 全部能力（视图别名描述符与立即写穿、默认模式 `mut []T` 纯函数化、切片两类故障精准分账、F3 路径门控、F1 `loop_cut` 停机采样根治、`Elem_T` 透明泛型、373 键封闭 `R17`/`P-42` 内建建模表）。
2. 保留 `FVM-2` / `FVM-3a` 全部既有健全性锁（含 `D474` 返回点形参遮蔽失败关闭防线、缺陷 B 语句级 `@trusted` 右侧调用拦截、`x13`/`x16`、`H01`/`R02`/`R03`/`R1`/`R5`）。
3. 扩充 `compiler/tests/fv/unit_tests.ts` 与 `compiler/tests/fv/z3_soundness_tests.ts`，覆盖交接单 §4 #2 全部正反例、64/32 双字长实证与 6 刀撤回变异验证。

### 4.2 不改什么

- ❌ 严禁修改 `library/std/**`、`library/builtin/**`、`compiler/src/{frontend,syntax,verify,sema,backend}/**`、`compiler/src/jenny_cli.ts`、`compiler/src/check_file.ts`、`compiler/src/state_reset.ts`、`compiler/tools/regress.ts`、`runtime/**`、`formal/**`、`docs/design/specs/**`（参见确认项 4）。
- ❌ 不提前放宽 `D474` 返回点形参遮蔽失败关闭防线。
- ❌ 不修改全局 `docs/tests/fuzz_seeds.json`；本单仅改 `fv/` 不改检查器/`jrt`，若后续需要跑 fuzz，从本批 `docs/orchestrator/batches/B-20261214-fvm-3b/fuzz_seeds.json` 的 `[1049648000, 1049649000)` 顺序领号 `1049648000`。
- ❌ 不实现 F2（规约良定义性，待 `FVH-Q1` 裁定）、F4（空洞检测，待 `FVH-Q2` 裁定）、`E51`/`E52` 接入 `regress.ts`（留待 `FVM-4`）以及 `Vec`/`String`/`str`/浮点/闭包/量词（留待 Phase 2）。

---

## 5. 必做失败关闭（FC）防线清单（按 AST 消费点系统清点）

| 编号 | AST 消费点 / 边界类别 | `FVM-3b` 精确处置与失败关闭防线 |
| :-: | :--- | :--- |
| **`FC-1`** | **`TypeExpr` 全量 10 种（新增 `TypeSlice`/`TypeArray`/`opaque_param`）** | 放行标量、`bool`、`char`、`void`、内建 `Ordering`、纯值 `struct`/`enum`/`T?`/元组、`[]T`/`mut []T`（元素递归禁止含视图，否则 `FV_UNSUPPORTED_CONSTRUCT`）、`[N]T`（常量长度 `0 <= N <= ISIZE_MAX` 且元素禁含视图，否则 `FV_UNSUPPORTED_CONSTRUCT`）、函数级非 const/非 pack 类型形参 `T`；`TypeRef`/`TypeConstArg`/`TypeDyn`/`TypeResult` 一律 `FV_UNSUPPORTED_CONSTRUCT`；`TypeFn` 仅允许作函数不透明形参（见 `FC-14`），用于返回/局部/字段/容器一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-2`** | **视图根溯源与跨根合并（`IfExpr`/`MatchExpr`/`??`/`AssignStmt`/返回视图）** | 凡视图（及含视图的元组/`T?`）在 `if`/`match`/`??` 分支汇合、变量重绑 `rest = tail`、内联助手多 `return` 汇合、或模块化调用返回视图时无法静态解析唯一 `RootId`（含 0 候选根或 $\ge 2$ 不同候选根），一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-3`** | **视图写入与 `S9`/`x10` 立即写穿防线** | `AssignStmt` 含 `index` 段仅放行底层为 `mut []T` 或局部可变 `[N]T`；只读 `[]T` 写或非支持 `LValueSeg`（`PlaceCall`/`deref`）及存在 `inst.opCall` 一律 `FV_UNSUPPORTED_CONSTRUCT`；所有子视图写与 `swap` 必须落根 `elemsVar[root]` |
| **`FC-4`** | **切片故障双目标精确分账（`MC1`/`x19`）** | `slice`/`slice_mut` 必须独立发射 `slice_bad_length`（`0 <= count`）与 `slice_index_bounds`（`0 <= start && start <= v.len && math(start + count) <= v.len`），绝不合并成单目标或错归 `start + count > len` 至 `slice_bad_length` |
| **`FC-5`** | **F3 路径局部视图门控防线** | 除入口参数根 `0 <= rootLen <= ISIZE_MAX` 外，任何循环 Havoc 后重注入的视图区间不变式、返回视图区间约束、以及 `select` 元素 `S6` 值域约束，一律发射为 `VirStmt`/`VirCfgOp { kind: "assume" }` 经 `vcgen` `curReach` 门控，严禁写入顶层无条件公理或 `enforceRange` |
| **`FC-6`** | **`S6` 切片长度非负与元素值域防线** | 入口切片根 `lenVar` 强制注入 `0 <= lenVar <= ISIZE_MAX`（Int/BitVec 双档）；读整型/`char`/含整型或 `char` 的 ADT 切片/数组元素时路径局部注入元素类型值域（含循环 Havoc `elemsVar` 后的读取），既不产假反例，也不漏算术溢出 |
| **`FC-7`** | **F1 `while` 停机度量 Loop Head 采样防线** | `loop_cut.ts#cutLoop` 必须在 Step 2 `Havoc + assume(I)` 之后、Step 3a `condStmts` 之前采样 `d0_i`，并仅在 `bodyBlock` 入口发射 `assert(0 <= d0_i)`，彻底堵死条件副作用导致的死循环假证毕 |
| **`FC-8`** | **`IndexExpr` 与数组构造（`ArrayLitExpr`/`ConstructExpr(ArrayHead)`）** | `IndexExpr` 仅放行整数下标 `v[i]`（含 `index_bounds`）与半开区间 `v[lo..hi]`（含 `slice_index_bounds`）；`v[lo..=hi]`、非序列下标或存在 `inst.opCall` 一律 `FV_UNSUPPORTED_CONSTRUCT`；`ConstructExpr(ArrayHead)` 仅放行 `FillInit` 与 `PosInits`（元素数须等于 `N`） |
| **`FC-9`** | **`BinaryExpr` 相等与比较防线（`Elem_T` 与视图/数组）** | `==`/`!=` 遇 `slice`/`array` 或递归含 `slice`/`array`/`opaque_param` 的聚合体（`opt == null` / `opt != null` 除外）一律 `FV_UNSUPPORTED_CONSTRUCT`；顶层 `opaque_param` 的 `==`/`!=`/`<`/`<=`/`>`/`>=` 必须编码为零公理未解释函数 `uf_eq`/`uf_cmp`（`full` 档记 `assumes_termination`），绝不降为 SMT 恒等 `=`；保留 `FVM-3a` 对用户自定义 `Eq`（`sema/user_eq.ts`）的全部拦截 |
| **`FC-10`** | **封闭 `R17`/`P-42` 内建表防线（`MM6`）** | `CallExpr(callee.kind === "builtin")` 仅放行 `builtins_model.ts` 登记的 373 键（单测反向校对 `BUILTIN_METHODS_RAW`）；任意未入表内建（含 `get`/`as_ptr`/`encode_utf8`/`to_le_bytes`/`reverse_bits`/`Vec.*`/`String.*` 等）一律 `FV_UNSUPPORTED_CONSTRUCT`；位级 `P-42` 必须置 `ctx.usesBitwise = true` 整函数切 `BitVec` 档 |
| **`FC-11`** | **默认模式 `mut []T` 调用摘要与 `S3` 写回防线（`x15`）** | 调用方传入 `mut []T`（即使 `param.mode === null`）走模块化摘要时，必须对 `elemsVar[root]` 执行保长度 `havoc`（自动纳入 `loop_cut` `Modifies(body)`）；绝不假定被调方未修改元素 |
| **`FC-12`** | **`CallExpr` 泛型与 `trait_method` 边界** | 泛型 `fn` 调用要求 `dictArgs.length === callee.typeParams.length` 且无 `isConst`/`isPack`（否则失败关闭）；`trait_method` 仅放行 `isDyn === false` 且接收者为 `opaque_param` 的 4 个内建协议 Trait 方法（`Eq.eq`/`Clone.clone`/`Ord.cmp`/`Hash.hash`）为零公理 UF（`full` 档记 `assumes_termination`）；`isDyn === true`、用户 Trait 方法、`fns`、`indirect`（非 `@trusted` 顶层调用）一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-13`** | **`Pattern` 全量 8 种与 `Coercion` 全量 8 种** | `Pattern` 透传 `ViewRootTree` 并继续拒绝 `PatternOk`/`PatternErr`；`Coercion` 放行 `NumWiden`/`LitWiden`/`NullLift`（无损透传 `ViewRootTree`），继续拒绝其余 5 类 `Coercion` |
| **`FC-14`** | **语句级 `@trusted` 与 `opaqueFnParams` 防线（保缺陷 B）** | `opaqueFnParams`（`TypeFn` 形参）在任何非 `@trusted` 表达式/语句中一律 `FV_UNSUPPORTED_CONSTRUCT`；`@trusted` 赋值/声明/复合赋值右侧含调用继续失败关闭（保缺陷 B）；仅顶层 `ExprStmt(CallExpr)` 允许在 `@trusted` 中出现，要求实参经 `checkTrustedExpr` 封闭且对所有 `mut` 与 `mut []T` 实参根执行 `havoc` 并记 `trusted_stmt` TCB |
| **`FC-15`** | **既有防线全保留（`D474`/`x13`/`x16`/其余未支持 AST）** | 完整保留 `D474` 返回点遮蔽形参失败关闭、`x13`/`x16`、`ForStmt` 仅放行单绑定整型区间、带标签 `break`/`continue` 与 `??` 内 `DivergeExpr` 失败关闭，以及其余未支持 `Expr`/`Stmt`（`OptChainExpr`/`PropagateExpr`/`CatchExpr`/`ClosureExpr`/`NewExpr`/`SpinExpr`/`ConstBlockExpr`/`RaiseStmt`/`YieldStmt`/`MaskStmt`/`UncheckStmt`/`RcheckStmt`/`DropStmt` 等）的 `FV_UNSUPPORTED_CONSTRUCT` |

---

## 6. 探针维度、双层测试矩阵与 6 刀撤回变异计划

### 6.1 层 1：纯 Node 单元与 SMT-LIB2 快照（`compiler/tests/fv/unit_tests.ts`，无 Z3 恒跑）

1. `VirViewDesc` / `ViewSlice` ADT 与 `Array Int Elem_T` / `Array (_ BitVec 64) (_ BitVec 64)` SMT-LIB2 黄金快照；
2. `slice_bad_length` vs `slice_index_bounds` 双目标独立拆分快照；
3. 封闭内建表 373 键与 `sema/builtins.gen.ts#BUILTIN_METHODS_RAW` 100% 反向一致性核验 + 未入表内建调用（如 `u64.reverse_bits`、`s.get(0)`、`s.as_ptr()`、`c.encode_utf8(dst)`）失败关闭；
4. 跨根视图 `if`/`match`/重绑/多根返回视图、切片元素嵌套视图（`[][]i64`）、切片 `==` 比较、`opaqueFnParams` 在非 `@trusted` 位置使用、用户非协议 Trait 方法与 `dyn Trait` 失败关闭矩阵；
5. `loop_cut` F1 单元测试：验证 `d0` 赋值操作出现在 `condStmts` 之前且 `decreases_nonneg` 位于 `loop_body` 块内；
6. `counterexample.ts` 对 `ViewSlice`、`Ordering`、`Elem_T` 的反例还原单测。

### 6.2 层 2：真实 Z3 健全性套件（`compiler/tests/fv/z3_soundness_tests.ts`）

1. **里程碑正例证毕（64 位 + `--target-bits=32` 双字长）**：
   - 完整切片版受检 `binary_search`（`full` 档 64/32 位双证毕，另测泛型 `binary_search<T: Ord>` 记 `assumes_termination` TCB 证毕）；
   - `std.slice.ops` 副本清单 64/32 位全证毕：`split_at<T>`、`reverse<T>`、`rotate_left<T>`（内联 `reverse_halves<T>`）、`rotate_right<T>`、`split_first_mut<T>`（含调用侧 `if opt is some((h, t))` 写穿）、`chunks_mut<T>`（视图重绑循环 + `@trusted` callback havoc + 不可达 `s.slice(0, -1)`）；
   - `[N]T` 定长数组构造（`fill` / 字面量 / 位置构造）、下标读写、`as_slice()`/`as_mut_slice()` 写穿、`a[lo..hi]` 与值复制隔离；
   - `P-42` 代表原语全族正反例（`checked_*`/`wrapping_*`/`saturating_*`/`overflowing_*`/`widening_mul`/`carrying_add`/`borrowing_sub`/`rotate_left`/`rotate_right`/`leading_zeros`/`trailing_zeros`/`count_ones`/`checked_abs`/`unsigned_abs`）。
2. **强制变异负例 `sat` / 失败关闭锁**：
   - 切片版 `N1`（`(lo + hi) / 2` 溢出）与 `N2`（`lo = mid` 死循环）双字长必 `sat`；
   - **`S9`（`x10` 子视图写穿除零）**：`s[1] = 1; { val r = s.slice_mut(1, 1); r[0] = 0 }; 10 / s[1]` 必报 `div_by_zero` `sat`；
   - **`x15` 默认模式 `mut []T` 写回**：调 `fn zero_first(s: mut []i64)` 后断言 `s[0] == 1` 必 `sat`（含循环内调用触发 `S3` `Modifies`）；
   - **`x19` 切片故障精准归类**：`v.slice(3, 2)`（长 4）必报 `slice_index_bounds` 而非 `slice_bad_length`；`v.slice(0, -1)` 必报 `slice_bad_length`；
   - **`S6` 切片长度非负与元素值域**：`s.len() >= 0` 不产假反例，读 `[]i8`/`[]char` 经循环 Havoc 后既证毕 `-128 <= s[0]` 又抓出 `s[0] + 1` 溢出 `sat`；
   - **F1 & F3 健全性锁**：`cs03` `while bump(mut x) decreases x { x = x - 1 }` 在 `full` 档必报 `decreases_strict` `sat`；`f3_no_branch_leak` 分支内子视图约束不得向分支外泄漏；补齐 `cs01`（`if x / 0 == 1 { 5 } else { 5 }` 必报 `div_by_zero`）与 `cs02`（分支内取余不向分支外泄漏）；
   - **`Elem_T` 零假通过锁**：`fn bad<T: Eq>(x: T) -> bool ensures x == x { return x == x }`（依赖 `Eq` 自反公理的规约）或 `fn bad2<T: Clone>(x: T) -> T ensures result == x` 不得被错误编码为恒等而假通过；
   - **既有锁回归**：全部 45 项 `FVM-2`/`FVM-3a` 锁（含 `D474` 与缺陷 B）保持通过。
3. **6 刀强制撤回变异（在导出副本上逐刀自证击杀）**：
   - M1：撤回 `slice_mut` 立即写穿落根 → 击杀 `S9` (`x10`)；
   - M2：撤回默认模式 `mut []T` 进模块化调用 havoc / 写回 → 击杀 `x15` / `S3`；
   - M3：撤回 `slice_bad_length` 独立目标（混归 `slice_index_bounds`）→ 击杀 `x19` 与单元快照；
   - M4：撤回循环 Havoc 后视图区间不变式重注入 → 击杀 `chunks_mut` 视图重绑循环；
   - M5：撤回跨根视图合并失败关闭 → 击杀单元与 Z3 跨根失败关闭锁；
   - M6：撤回 F1 `d0` 前移至 `condStmts` 前采样 → 击杀 `cs03` 死循环负例锁。

---

## 7. 影响面预判（`impact-predict`）

本单仅新增/修改 `compiler/src/fv/**` 与 `compiler/tests/fv/**`，常规 `jenny check` 不导入 `fv/`，预期对全仓 `.jn`/`.jni` 语料诊断结果 0 变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`saturating_neg` 不存在于现行内建真值源，按真值源收口为 373 键封闭表**：
   - **依据**：`R02 §1.3` 第 4 条（`02_type_system.md:83,88`）、`library/builtin/scalars.jni` 与 `compiler/src/sema/builtins.gen.ts#BUILTIN_METHODS_RAW` 实测确认，饱和算术仅含 `saturating_add`/`saturating_sub`/`saturating_mul` 与有符号 `saturating_abs`，不存在 `saturating_neg`；交接单 §2.3 #2 明确要求“单测须反向核验建模表中每个键均真实存在于现行内建真值源（防止手写拼错名）”。
   - **拟采口径**：封闭内建建模表严格以 `BUILTIN_METHODS_RAW` 为真值源，收录全部 373 个已核验键（不含不存在的 `saturating_neg`，同时补齐真值源中已有的 `checked_abs`/`wrapping_abs`/`saturating_abs`/`overflowing_abs`/`unsigned_abs`/`carrying_add`/`borrowing_sub` 与 `[]T`/`mut []T`/`[N]T` `get_opt`/`as_slice`/`swap`）。
2. **`chunks_mut` 的 `f: fn(mut []T) -> void` 不透明回调形参与顶层 `@trusted` 调用边界**：
   - **依据**：`formal_verifier_mvp_design.md` MM10（L570：“`chunks_mut` 调用函数值 `f(head)`……只能对该语句标 `@trusted`，并按 P-41 PM5 havoc `head` 所指根段”）与交接单 §2.1 #4（明确举例 `chunks_mut` 内 `@trusted("...") f(head)`）。
   - **拟采口径**：允许 `TypeFn` 仅作为函数不透明形参登记在 `ctx.opaqueFnParams`，在任何非 `@trusted` 位置（调用/赋值/返回/比较）一律报 `FV_UNSUPPORTED_CONSTRUCT`；在 `@trusted` 内保留 FVM-2 缺陷 B（禁止赋值/声明右侧含调用），仅放行顶层 `ExprStmt(CallExpr)` 且对其全部 `mut` 与 `mut []T` 实参执行保长度 `havoc` 并记 `trusted_stmt` TCB。
3. **`Elem_T` 协议 Trait 方法与 `==`/`!=` 的零公理未解释函数编码边界**：
   - **依据**：`formal_verifier_mvp_design.md` §3.3 #3、§3.5 #1（MM4）、`R03 §1.2` 与交接单 §2.2 #3。
   - **拟采口径**：对 `opaque_param` `T` 的 `Eq`（`==`/`!=`/`eq`）、`Clone`（`clone`）、`Ord`（`cmp`/`<`/`<=`/`>`/`>=`）、`Hash`（`hash`）统一编码为零公理未解释函数 `uf_*_Elem_<T>`（绝不将 `T: Eq` 的 `==` 编码为 SMT 恒等 `=`），并在 `"full"` 档记录 `assumes_termination` TCB；对 `[]T`/`mut []T`/`[N]T` 及含 `slice`/`array`/`opaque_param` 的聚合体 `==`/`!=`（`opt == null` 除外）以及 `dyn Trait` / 用户非协议 Trait 方法一律失败关闭。
4. **交接单 §1 红线（严禁触碰 `docs/design/specs/**`）与 §4 #3（同步提案状态行）的实施期执行口径**：
   - **依据**：交接单 §1 L29 严禁触碰 `docs/design/specs/**`，且 `docs/orchestrator/batches/B-20261214-fvm-3b/batch.json:60` 将 `docs/design/specs/` 列入 `regress_affecting_paths`（修改即导致 `regress_only` 回退全量且破坏并行零重叠）；前序 `FVM-2` 与 `FVM-3a` 均由独立验收收口统一回填 `user_formal_verification_proposal.md` 与 `proposal/README.md`。
   - **拟采口径**：实施期严守 §1 红线，不触碰 `docs/design/specs/**`，将提案状态行同步交由验收收口处理。

---

## 8. 实施完成记录（2026-12-14）

### 8.1 做了什么（逐项标明根本解决 / 临时补丁）

全部 7 项交付均为**根本解决**（0 项临时补丁，无需退役计划），并严格遵守物理边界红线（仅改动 `compiler/src/fv/**`、`compiler/tests/fv/**` 及本单日志/交接单，零触碰 `library/**`、`compiler/src/{frontend,syntax,verify,sema,backend,jenny_cli.ts}`、`compiler/tools/regress.ts`、`docs/design/specs/**`、`runtime/**`、`formal/**`）：

| 交付项 | 涉及文件 | 性质 | 关键实现摘要 |
| :--- | :--- | :---: | :--- |
| 1. 视图别名描述符 `(root, off, len)` 与立即写穿（`S9`/`x10`/`MC1`/`x19`） | `compiler/src/fv/{vir,adt,vir_ctx,views,vir_pat,vir_lower}.ts` | **根本解决** | 新增无环模块 `views.ts`（L5b），落地 `ViewRootTree` 静态根溯源树（跨根合并失败关闭）、`VirRootStorage`、`ViewSlice(off, len)` ADT、下标读写立即落根 `elemsVar[root]`、`slice_bad_length` vs `slice_index_bounds` 故障双目标分账、元组/`T?`/`match`/`if`/`??` 视图描述符穿透、以及 `S6` 路径局部元素值域 `assume`；同步按第 0 步核对补充封堵元素含不变式结构体的切片/数组、非根 `[N]T` 消费与 `s[i].f = v` 混合左值写 |
| 2. 默认模式 `mut []T` 纯函数化写回与 `call_graph` 覆盖（`x15`/`S3`） | `compiler/src/fv/{call_graph,vir_call,vir_lower}.ts` | **根本解决** | 模块化调用对默认模式 `mut []T` 实参根存储的 `elemsVar` 自动执行入前快照（供 `old(...)`）与保长度 `havoc`（绝不 havoc `rootLen`，并自动并入 `loop_cut` `Modifies(body)`）；同步补齐 `call_graph.ts#pubOutputsS` 覆盖默认模式 `mut []S` |
| 3. F3 路径局部视图门控 & 循环 Havoc 重注入 | `compiler/src/fv/{vir,views,vir_call,loop_cut,vcgen,smt_emit}.ts` | **根本解决** | 除入口切片根 `0 <= lenVar <= ISIZE_MAX`（Int/BitVec 双档）外，所有返回视图边界、循环 Havoc 视图边界与 `select` S6 元素值域全部发射为经 `vcgen` `curReach` 门控的路径局部 `assume` |
| 4. F1 `loop_cut` 停机度量采样修复（`cs03`） | `compiler/src/fv/loop_cut.ts` | **根本解决** | 在 `cutLoop` 中将 `d0_i := dec.expr` 采样前移至 Step 2（Havoc + 不变式假设）之后、Step 3a（`condStmts`）之前，并将 `decreases_nonneg` 严格保留在 `bodyBlock` 内 |
| 5. `Elem_T` 透明泛型与零公理协议 Trait UF（`MVP-Q4`） | `compiler/src/fv/{adt,vir_call,vir_lower,smt_emit,counterexample}.ts` | **根本解决** | 放行非 const/非 pack 函数级类型形参 `T`，在 SMT-LIB2 发射 `(declare-sort Elem_T 0)` 与哑元，支持泛型调用/内联实例化（`dictArgs` + 嵌套代换）；`T` 上 `Eq`/`Clone`/`Ord`/`Hash` 严格降为零公理 UF（`full` 档记 `assumes_termination` TCB），绝不注入反射/传递公理；同步支持 `Ordering` 内建枚举与反例解码 |
| 6. 373 键封闭内建与 `P-42` 原语建模表（`MM6`） | `compiler/src/fv/{builtins_model,smt_emit}.ts` | **根本解决** | 新增无环模块 `builtins_model.ts`（L6a），以 `sema/builtins.gen.ts#BUILTIN_METHODS_RAW` 为单一真值源收敛 373 键（17 序列/视图 + 6 `char` + 350 `P-42`，剔除不存在的 `saturating_neg`）；算术类保 `Int` 档，位级/移位/循环移位/位计数自动置 `usesBitwise = true` 切 `BitVec` 档；未入表内建一律 `FV_UNSUPPORTED_CONSTRUCT` |
| 7. 语句级 `@trusted` 顶层回调调用与 `opaqueFnParams`（确认 2 + 保缺陷 B） | `compiler/src/fv/vir_lower.ts` | **根本解决** | `TypeFn` 仅记入 `ctx.opaqueFnParams`，非 `@trusted` 使用一律失败关闭；保留缺陷 B（禁止 `@trusted` 赋值/声明右值含调用），仅放行顶层 `ExprStmt(CallExpr)` 且对其 `mut` / `mut []T` 实参根 `elemsVar` 执行保长度 `havoc` 并记 1 条 `trusted_stmt` |

- **台账与提案状态**：无需更新台账（本单未新开或关闭 D/T/G 台账；`D474` 返回点遮蔽防线继续完整保留）。按第 0 步核对补充确认项 4 裁定，实施期不触碰 `docs/design/specs/proposal/**`，提案状态行留待独立验收收口统一回填。

### 8.2 `std.slice.ops` 副本实证相对 `library/std/slice/ops.jn` 差异清单

全部副本写在 `compiler/tests/fv/z3_soundness_tests.ts`（只读对照 `library/std/slice/ops.jn`，绝不修改冻结标准库），差异逐条列明如下：
1. 为 6 个公开函数添加 `@verify("full")` 与最小 `requires`/`ensures`（`split_at`、`reverse`、`rotate_left`、`rotate_right`、`split_first_mut`、`chunks_mut`）；
2. `reverse<T>` 循环添加 `invariant 0 <= i && 0 <= j && j < n && i + j == n - 1` 与 `decreases n - i`（用 `n - i` 替代 `j - i` 避免相邻交换后掉入 `-1` 触发收尾非负检查假失败）；
3. `rotate_left<T>` 通过私有无契约泛型助手 `reverse_halves<T>` 有界内联（depth 1）展开；
4. `chunks_mut<T>` 使用 `invariant 0 <= rest.len()`（省略引用 `s` 的 `rest.len() <= s.len()` 以遵守前端 `E0106` 借用检查，其余合法区间由 F3 循环 Havoc 重注入保证）、`decreases rest.len()`，并在回调 `visit(head)` 标注语句级 `@trusted("visit callback writes chunk elements only and terminates")`（精确记 1 条 `trusted_stmt` TCB）。

### 8.3 提交记录

1. `05e56f78a`：`[agy-code] docs(tasks): FVM-3b 第 0 步触点扫描与设计卡`
2. `3b7da2296`：`[agy-code] feat(compiler): FVM-3b 视图别名描述符、Elem_T 透明泛型与封闭内建建模表`（15 文件：`compiler/src/fv/**` 13 文件 + `compiler/tests/fv/{unit_tests,z3_soundness_tests}.ts`）
3. `de66b380a`：`[agy-code] test(compiler): 补齐循环视图重绑 Havoc 区间重注入专属锁`（`compiler/tests/fv/z3_soundness_tests.ts`）
4. 本次文档收尾提交：仅更新本任务日志与交接单“完成情况汇总”。

### 8.4 实测验证结果（全部为提交态实测数字）

- **Z3 版本**：`Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（`/home/ubuntu/.local/bin/z3`）
- **TypeScript 编译检查**：`cd compiler && npm run typecheck` → **0 错误**
- **`compiler/tests/fv/run_tests.ts` 双层套件**（提交 `de66b380a` 实测）：
  - 纯 Node 单元与 SMT-LIB2 快照套件：**19 / 19 通过**（含 373 键 `BUILTIN_METHODS_RAW` 反向校对 + 禁 `saturating_neg`、`ViewSlice`/`Ordering`/`Elem_T` 反例解码、`loop_cut` F1 锁、`call_graph` 默认模式 `mut []S` 锁、完整 FC 失败关闭矩阵）；
  - 真实 Z3 健全性套件：**57 / 57 通过**（含全部 45 项 `FVM-2`/`FVM-3a` 回归锁 + 12 项 `FVM-3b` 新里程碑与健全性锁；非线性乘除 5 目标：证毕 4、证伪 1、unknown 0，耗时 2297ms）；
  - **`std.slice.ops` 副本 6 公开函数逐函数求解耗时实测（`@verify("full")`，共 40 目标/字长）**：
    - **64 位**：`chunks_mut=65ms(6g)`、`reverse=70ms(12g)`、`rotate_left=52ms(6g)`、`rotate_right=43ms(7g)`、`split_at=22ms(6g)`、`split_first_mut=26ms(3g)`（全 6 项 `verified`，`trusted_stmt=1`，`inlinedHelpers` 含 `reverse_halves`）；
    - **32 位（`--target-bits=32`）**：`chunks_mut=74ms(6g)`、`reverse=79ms(12g)`、`rotate_left=27ms(6g)`、`rotate_right=43ms(7g)`、`split_at=16ms(6g)`、`split_first_mut=24ms(3g)`（全 6 项 `verified`）。
- **编排器门禁自检 `node tools/orchestrator.ts verify`**（提交 `de66b380a`，耗时 46.0s，已由主控入账）：
  - `preflight`：通过（跳过第 2 项三件套闭环留待 PREFLIGHT 核对）；
  - `impact_scan` 预测比对：**PASS**（0 项预期外变化）；
  - `patch_census` 自动实跑：**PASS**（`S=108 F=45 T=7 R=214 W=171 K=39 G=13`）；
  - `formal/` 门禁：SKIP（未触及 `formal/` 路径）；
  - `regress`：**5 / 5**（`--only E8,E19,E37,E38,E43`）；
  - `regress --catalog`：**一致**。
- **文档审计**：`node compiler/tools/docs_audit.ts` → 见提交前实测（退出码 `0`）。

### 8.5 隔离导出副本撤回变异实测（10 / 10 全部击杀）

全部变异均在 `/tmp` 下 `git archive HEAD` 隔离导出副本上执行（零污染工作区）：

| 编号 | 对应要求 | 变异内容（撤回目标防线） | 实测结果 | 击杀用例 |
| :-: | :--- | :--- | :---: | :--- |
| M1 | 交接单必做 ① | `views.ts#lowerIndexAssign` 撤回 `array_store` 立即写穿落根 | **KILLED** (`rc=1`) | `[N]T` + `S9/x10/N1/N2` |
| M2 | 交接单必做 ② | `vir_call.ts#lowerModularOrSelfCall` 撤回默认模式 `mut []T` `elemsVar` havoc | **KILLED** (`rc=1`) | `x15/S3` |
| M3 | 交接单必做 ③ | `views.ts#lowerViewSliceOp` 将 `slice_bad_length` 混归 `slice_index_bounds` | **KILLED** (`rc=1`) | `MC1/x19` |
| M4 (H4) | 交接单必做 ④ | `loop_cut.ts#cutLoop` 撤回循环 Havoc 后视图区间不变式重注入 | **KILLED** (`rc=1`) | `view_rebind_bounds_preserved` |
| M5 (H5) | 交接单必做 ⑤ | `views.ts#unifyViewRootTrees` 撤回跨根视图合并失败关闭 | **KILLED** (`rc=1`) | `unit_tests.ts` #16 FC 矩阵 |
| M6 | 交接单必做 ⑥ | `loop_cut.ts#cutLoop` 将 F1 `d0` 采样回退到 `condStmts` 之后 | **KILLED** (`rc=1`) | `unit_tests.ts` #15 F1 锁 |
| M7 | 核对线建议 ⑦ | `vcgen.ts#generatePassiveVc` 将路径局部 `assume` 提升为顶层公理 | **KILLED** (`rc=1`) | `F3` `f3_no_branch_leak` |
| M8 | 核对线建议 ⑧ | `views.ts#emitSelectWithS6Range` 去掉规约与函数体 `select` S6 元素值域 assume | **KILLED** (`rc=1`) | `S6` `i8`/`char` 正例锁 |
| M9 | 额外自证 | `smt_emit.ts` 对 `uf_eq_Elem_T` 注入自反公理 `(forall ((_x Elem_T)) (uf_eq_Elem_T _x _x))` | **KILLED** (`rc=1`) | `Elem_T` 零公理 UF 锁 |
| M10 | 额外自证 | `builtins_model.ts` 混入不存在的 `i64.saturating_neg` | **KILLED** (`rc=1`) | `unit_tests.ts` #18 373 键校对 |

### 8.6 没做 / 交接给独立验收与后续批次

- 未修改 `docs/design/specs/proposal/user_formal_verification_proposal.md` 与 `docs/design/specs/proposal/README.md`（按第 0 步核对补充确认项 4 裁定由验收线收口统一回填）。
- `E51`/`E52` 接入 `compiler/tools/regress.ts` 留待 `FVM-4`；F2/F4 待 `FVH-Q1`/`FVH-Q2` 裁定；`Vec`/`String`/`str`/浮点/闭包/量词留待 Phase 2。

---

## 9. 返工轮记录（2026-12-14，纯测试补强）

### 9.1 做了什么（根本解决，0 临时补丁）

按独立验收返工清单（仅补强测试锁，不改动 `compiler/src/fv/**` 实现逻辑），在 [`compiler/tests/fv/z3_soundness_tests.ts`](../../../compiler/tests/fv/z3_soundness_tests.ts) 末尾新增 2 组双位宽（64 位 + `--target-bits=32`）健全性锁（共 18 个函数，均为**根本解决**）：
1. **非零父偏移成对锁（`V1`/`V7`/`V8`/`V9` 杀手，64/32 双位宽）**：
   - 嵌套子切片偏移累加写穿（`s.slice_mut(2, 3).slice_mut(1, 2)` 写 `[1]` 落根 `s[4]` 证毕、宣称 `s[3]` 证伪，参考 `H02`）；
   - 非零偏移子视图直接下标读（`s.slice(2, 3)[1] == s[3]` 证毕、`== s[1]` 证伪）及模块化调用 `clear_at(t, 1)` 对子视图实参 `ensures` 偏移平移（`s[2] == 0` 证毕、`s[1] == 0` 证伪）与返回视图未知偏移保护（参考 `H20`）；
   - 非零偏移子视图 `swap(0, 1)`（`s[1]`/`s[2]` 互换且 `s[0]` 不变证毕、宣称 `s[0] == old(s[1])` 证伪）及私有助手有界内联绑定非零偏移子视图（参考 `H21`）；
   - 非零偏移子视图上 `split_at_mut(1)` 的尾视图写穿（落根 `s[2]` 证毕、宣称 `s[1]` 证伪，参考 `H32`）。
2. **`BitVec` 档 `slice`/`slice_mut` `start + count` 数学求和溢出锁（`V4` 杀手，64/32 双位宽）**：
   - 含位运算强制走 `BitVec` 档，分别在 64 位（`cnt > 9223372036854775807 - st`）与 `--target-bits=32`（`cnt > 2147483647 - st`）下对根切片与非零偏移子视图触发 `start + count` 数学溢出，断言 `encoding === "bitvec"` 且精确报 `slice_index_bounds` 证伪（参考 `H24`/`H25`）。
- **台账说明**：无需更新台账。

### 9.2 返工提交记录

1. `b2c2ac286`：`[agy-code] test(compiler): 补齐非零父偏移成对锁与 BitVec 切片数学溢出锁`（仅修改 `compiler/tests/fv/z3_soundness_tests.ts`）
2. 本次文档收尾提交：仅更新本任务日志与交接单文末 `## 完成情况汇总（返工）`。

### 9.3 提交态实测结果（`b2c2ac286`，Z3 `5.4.1`）

- `cd compiler && npm run typecheck`：**0 错误**；
- `cd compiler && node tests/fv/run_tests.ts`：
  - 纯 Node 单元与 SMT-LIB2 快照套件：**19 / 19 通过**；
  - 真实 Z3 健全性套件：**59 / 59 通过**（非线性乘除 5 目标：证毕 4、证伪 1、unknown 0，耗时 1577ms）；
  - `std.slice.ops` 副本实测：64 位 `chunks_mut=16ms(6g)`、`reverse=10ms(12g)`、`rotate_left=9ms(6g)`、`rotate_right=10ms(7g)`、`split_at=7ms(6g)`、`split_first_mut=7ms(3g)`；32 位 `chunks_mut=17ms(6g)`、`reverse=10ms(12g)`、`rotate_left=10ms(6g)`、`rotate_right=9ms(7g)`、`split_at=8ms(6g)`、`split_first_mut=7ms(3g)`；
- `node tools/orchestrator.ts verify`（提交 `b2c2ac286`，耗时 128.7s，已由主控入账）：
  - `preflight`：通过（已跳过第 2 项三件套闭环留待 PREFLIGHT 核对）；
  - `impact_scan` 预测比对：**PASS**（0 项预期外变化）；
  - `patch_census` 自动实跑：**PASS**（`S=108 F=45 T=7 R=214 W=171 K=39 G=13`）；
  - `formal/` 门禁：SKIP；
  - `regress`：**5 / 5**（`--only E8,E19,E37,E38,E43`）；
  - `regress --catalog`：**一致**；
- `node compiler/tools/docs_audit.ts`：退出码 `0`。

### 9.4 验收脚本 `mutate.py` 隔离导出副本撤回变异实测（5 / 5 全部击杀）

在 `/tmp` 隔离导出副本（`git archive HEAD` @ `b2c2ac286`）上使用 [`mutate.py`](../../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/mutate.py) 逐刀变异并运行完整 `node tests/fv/run_tests.ts`：

| 变异编号 | 撤回目标（`mutate.py`） | 实测结果 | 击杀测试块 |
| :-: | :--- | :---: | :--- |
| **`V1`** | `views.ts#lowerViewSliceOp` 撤回父偏移累加（`newOff = startVal`） | **KILLED** (`rc=1`) | `FVM-3b 非零父偏移成对锁` |
| **`V4`** | `views.ts#lowerViewSliceOp` `start + count` 去掉 `mathOnly: true` | **KILLED** (`rc=1`) | `FVM-3b BitVec 档 slice/slice_mut start+count 数学求和溢出锁` |
| **`V7`** | `views.ts#lowerIndexExpr` 读下标撤回父偏移（`absIdx = idxVal`） | **KILLED** (`rc=1`) | `FVM-3b 非零父偏移成对锁` |
| **`V8`** | `views.ts#lowerViewSplitAtMut` 尾视图撤回父偏移（`tailOff = midVal`） | **KILLED** (`rc=1`) | `FVM-3b 非零父偏移成对锁` |
| **`V9`** | `views.ts#lowerViewSwap` 交换下标撤回父偏移（`absI = iVal; absJ = jVal`） | **KILLED** (`rc=1`) | `FVM-3b 非零父偏移成对锁` |

---

## 需留意事项（告知）

- **真值源核对**：交接单 §2.3 提及的 `saturating_neg` 经查不在现行 `R02 §1.3` / `library/builtin/scalars.jni` / `builtins.gen.ts` 中，已按真值源收口为 373 键封闭表并通过 `unit_tests.ts` #18 反向校对与禁 `saturating_neg` 断言。
- **提案状态行留待验收收口**：按第 0 步核对补充确认项 4 裁定，本单实施期不触碰 `docs/design/specs/**`，提案卷首状态行与 `proposal/README.md` 留待独立验收收口回填。
- **门禁覆盖面提醒**：`E51`/`E52` 留待 `FVM-4` 接入 `regress.ts`，本单 `regress_only`（`E8,E19,E37,E38,E43`）不执行 `fv/` Z3 验证，独立验收须实跑 `cd compiler && node tests/fv/run_tests.ts`。
- **台账说明**：无需更新台账（`D474` 返回点遮蔽防线继续完整保留）。

---

## 流程摩擦

无（第 0 步已上报的交接单 §1 红线与 §4 #3 提案状态行口径冲突已由核对线确认项 4 裁定解决，本阶段不重复上报）。
