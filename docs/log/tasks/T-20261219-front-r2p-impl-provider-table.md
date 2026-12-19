# 任务日志与第 0 步结构设计卡：`T-20261219-front-r2p-impl-provider-table`

- **任务**：前端重构前置单 `R2p`——统一只读提供者解析表 `ImplProviderTable` 生产与五层消费同批切换（P1–P4 闭环）
- **所属批次**：`B-20261219-front-r2p-impl-provider-table`
- **工作分支**：`orch/T-20261219-front-r2p-impl-provider-table`
- **基准 `HEAD` 短哈希**：`94a39b431`（对照基准 `develop`）
- **权威上位依据**：
  - 已拍板架构设计：[`docs/plan/2026-12-19_impl_provider_table_design.md`](../../plan/2026-12-19_impl_provider_table_design.md)（2026-12-19 用户拍板 **P1–P5 全选 A**）
  - 任务交接单：[`docs/handoff/T-20261219-front-r2p-impl-provider-table.md`](../../handoff/T-20261219-front-r2p-impl-provider-table.md)
  - 现行规范：[`R03 §1.2 / §1.5 IT-4`](../../design/specs/reference/03_traits_and_generics.md)、[`R05 §1`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R15 §2`](../../design/specs/reference/15_diagnostics_registry.md)
  - 承接台账：`D190`、`D477`、`D478`、`D521`、`D522`、`D526`、`D528`、`D529`、`D530`、`D531`、`G-66`（共 11 条）
- **当前阶段**：第 0 步结构设计卡（尚未编码）

---

## 1. 现状实测与强制第 0 步五项问答

### 1.1 结算点 `declKey` 完备性实测（交接单 §3 第 1 项）

**实测方法与命令**：在基准 `94a39b431` 上，以 Node 进程加载 `fv_h2`、`library/std/mem.jn`、`library/std/slice/ops.jn`、[`2026-12-19_impl_provider_table_probes/cases.jnp`](../../tests/2026-12-19_impl_provider_table_probes/cases.jnp)（49 格）及 [`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp)（328 格）共 **380 个包**，对每个 `LoadedPackage` 调用 `stampPackage(pkg)` 后遍历全部 `pkg.modules` 的 `coreOf(m.file)`，检查每个 `ImplDecl` 的 `target` 与 `forType`（排除内建名、`impl` 类型形参与 `m.canonical?.bpErroredTypes`）。

**实测输出**：
- `totalPkgs`: **380**
- `totalImpls`: **827**（其中不在 `externalView` 中的隐藏私有 `impl` 共 **192** 个）
- `stampPackage(pkg)` 返回 `unstamped` 总数：**0**
- 缺失 `declKey` 的 `ImplDecl` 头部总数：**0**

**静态审计识别的补戳与保护入口**：
1. `compiler/src/resolve/stamp_package.ts:63-80`（`stampPackage`）：
   - `m.canonical !== undefined` 的模块在 Phase 2c 已分别对 `.jni` / `.jn` 写戳，`:78` 调用 `stampTypes(allMods[i]!, rest, scope)` 对 `canonical.core` 二次遍历时，当前未向 `resolveModule` 透传 `m.canonical.bpErroredTypes`。需补传 `skipTypeNames = m.canonical.bpErroredTypes`（防止 `.jni` 已报 `E0347` 的坏头节点被同模块 `.jn` 同名私有类型复活盖戳，守住 R2a F1 不变量）。
   - 外部手动构造（`m.canonical === undefined`）的兼容包（实扫全仓共 3 处：`compiler/src/verify/effect_inferencer.ts:2277` `inferSingle`、`compiler/tests/sema/dropeff_tests.ts:264` `buildStdMemPkg`、`compiler/tests/c99/p06_2_fmt_interp_tests.ts:274,771`）已由 `stampPackage` `:72-78` 的 `resolveModule` + `stampTypes` 补齐 `declKey`。
2. **统一结算入口自保补戳**：在 `sema/impl_providers.ts` 提供唯一整包结算入口 `ensurePackageImplProviders(pkg)`（实现上放一个薄包装在 `resolve/stamp_package.ts` 或由 `sema/check.ts`、`effect_inferencer.ts`、`gen.ts`、`check_file.ts` 在调用 `stampPackage(pkg)` 后立即调用 `settlePackageImplProviders(pkg)` 并挂载到 `pkg.implProviderTable`；`settlePackageImplProviders` 仅依赖中立层，绝不反向导入 `resolve/`），确保任何消费入口拿到 `LoadedPackage` 时 `stampPackage(pkg)` 已执行且表已结算。
3. **`frontend/blueprint_signature.ts:728`（`checkBlueprintPairing`）时机说明**：
   - `checkBlueprintPairing` 位于 `module/package.ts:1625` Phase 2c，早于 `buildCanonicalModule` 与 `LoadedPackage` 成型（此时单模块 `bp` 与 `imCore` 已各自完成 `resolveModule` 定戳，但整包尚未汇总）。本处不构建整包 `ImplProviderTable`，改调 `sema/impl_providers.ts` 无状态纯辅助函数判定 `impl` 是否提供 2 参 `@operator("==")`（含公开/导入/私有 trait 声明与 `impl` 成员）及轻量关联类型投影，删除对 `decl_index.ts#buildIndex` 的重复依赖。

---

### 1.2 `impl_pat.ts` 下沉与 `E43` 依赖拓扑图（交接单 §3 第 2 项）

**当前耦合实测**：
- `compiler/src/verify/decl_check/impl_pat.ts:1-16` 唯一对 `verify/` 的依赖仅为 `./type_utils.ts:346` 的 `keyOf(x: unknown)`（纯结构序列化，仅依赖 `core/ast.ts` 的 `NON_CHILD_KEYS` 与 `SYNTAX_MARK_KEYS`）。
- 全仓引用 `verify/decl_check/impl_pat.ts` 的位置实扫（检索命令：`rg -n 'impl_pat' compiler/src compiler/tools compiler/tests compiler/runtime`）：
  - `compiler/src/verify/decl_check.ts:34`、`decl_check/{bounds,call_sig,ctfe,decl_index,decl_rules,operators,post_inst,solver,synth}.ts`（注：经第 0 步核对更正，`context`/`member_access`/`patterns` 不导入 `impl_pat`）
  - `compiler/src/verify/borrow_cfg/build.ts:25`
  - `compiler/src/verify/gc/gc_cycle_graph.ts:52`
  - `compiler/src/backend/js/gen.ts:116`（当前靠 `BACKEND_JS_WHITELIST` 第 2 条豁免）
  - `compiler/tools/lower_import_guard.ts:59,734`
  - `compiler/tests/sema/solver_tests.ts:24`、`tests/c99/{d494_alias_head_args_tests,d495_fn_type_impl_overlap_tests,d512_jrt_rpat_slice_dyn_tests}.ts`
  - `compiler/tools/decl_split_manifest.ts`（历史 codemod 清单，不入 `regress`，不需保留旧路径转发壳）

**目标无环 DAG 依赖拓扑（零值循环、零类型循环、零转发壳）**：

```mermaid
flowchart TD
  AST["core/ast.ts<br/>(删 inherentMethodCoversTraitImpl；<br/>CallInst 增 providerFn；删 hiddenExplicit*DeclKeys)"]
  OP["core/operator_attr.ts & core/drop_hook.ts"]
  TN["sema/type_names.ts"]
  BA["sema/bound_alias.ts"]
  TS["sema/type_subst.ts<br/>(删 inherentImplCoversTraitImpl；<br/>projTrait 稳定化匹配 traitDeclKey)"]
  IP["sema/impl_pat.ts (新建，自 verify/decl_check/impl_pat.ts 下沉)<br/>内联 astStructuralKey，零 verify/ 依赖"]
  PT["sema/impl_providers.ts (新建，吸收替代 sema/user_eq.ts)<br/>唯一保有 inherentMethodCoversTraitImpl / inherentImplCoversTraitImpl<br/>单次结算 ImplProviderTable + 查询函数 + P1/P2/P4 规则"]
  CE["sema/const_eval.ts<br/>(删 explicitEqTypes，改为消费 ImplProviderTable)"]

  AST --> TN --> BA --> TS --> IP --> PT
  OP --> PT
  PT --> CE

  V["verify/* (decl_check / effect_inferencer / borrow_cfg / gc)"] --> PT
  FE["frontend/blueprint_signature.ts"] --> PT
  LO["backend/lower/* (index / gc_guards / mono)"] --> PT
  C99["backend/c99/* (context / emit_call / emit_decl)"] --> PT
  JS["backend/js/gen.ts"] --> PT
  FV["fv/* (adt / call_graph / vir_lower)"] --> PT
  JRT["runtime/jrt.ts<br/>(零导入 sema/impl_providers.ts；仅消费 gen.ts 下发的预解析槽位)"]
  JS -.代码生成下发预解析槽位与 providerFn.-> JRT
```

**具体结构改动点**：
1. **下沉 `sema/impl_pat.ts` 并删除 `verify/decl_check/impl_pat.ts`**（零转发壳）：
   - 将 `verify/decl_check/impl_pat.ts` 全部内容迁入 `compiler/src/sema/impl_pat.ts`，把 `astStructuralKey`（原 `type_utils.ts:346` `keyOf`）内联至 `sema/impl_pat.ts` 并由 `type_utils.ts` 直接调用；全仓 11 处导入改指 `sema/impl_pat.ts`；
2. **新建 `sema/impl_providers.ts` 并删除 `sema/user_eq.ts`**（零转发壳）：
   - 将 `core/ast.ts:278` `inherentMethodCoversTraitImpl` 与 `sema/type_subst.ts:973` `inherentImplCoversTraitImpl` 迁入 `sema/impl_providers.ts` 作为模块内部私有函数（不对外导出），删除原两处定义与导出；
   - 按设计文档 §3.2–§3.5 导出：`ImplKey`、`FnKey`、`ImplEntry`、`ProviderSlot`、`ImplProviderTable`、`ImplProviderLookup`（含 `fnByKey` / `implByKey` 内存旁挂映射，不进可序列化表体）、`settleImplProviders`、`providerOf`、`selectImpl`、`selectOperator`、`autoDeriveBlocked`、`resolveAssocFromTable`（带 `matchPat` 泛型实参代换）、`implDeclProvidesOpEq`（供 Phase 2c `blueprint_signature.ts` 复用）、`typeTreeContainsUserEqHead`（供 `fv/adt.ts` 复用，取代 `buildConservativeUserEqHeads`）；
   - **`const_eval.ts` 单向 DAG**：`impl_providers.ts` 不导入 `const_eval.ts`（常量长度求值以可选回调 `evalConstInt` 注入），`const_eval.ts` 单向导入 `sema/impl_providers.ts`；
3. **`compiler/tools/lower_import_guard.ts`（`E43`）同步升级**：
   - 将 `"src/sema/impl_pat.ts"` 与 `"src/sema/impl_providers.ts"` 加入 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`；
   - **退役** `BACKEND_JS_WHITELIST` 第 2 条（`gen.ts -> verify/decl_check/impl_pat.ts`），白名单从 2 项降为 1 项；
   - **新增规则 10（覆盖判定单文件 AST 守卫）**：基于 TS AST 遍历 `src/**` 与 `runtime/**` 全部 `.ts` 文件（天然免疫注释与字符串字面量），断言标识符 `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 全仓仅允许出现在 `src/sema/impl_providers.ts` 这 **1 个文件**中，并补齐 `--self-test` 正反例；
4. **`runtime/jrt.ts` 零直接导入方案**：
   - `runtime/jrt.ts` 严格守在 `JRT_ALLOWED_SRC_FILES` 内，删除 `import { inherentMethodCoversTraitImpl } from "../src/core/ast.ts"`（`:18`）；
   - `backend/js/gen.ts` 查 `ImplProviderTable` 遍历每个 `ImplEntry.slots`：
     - `kind === "own"`：发射原方法体与 `rt.defineMethod` / `rt.defineOperator`（携带 `providerFn: slot.providerFn`）；
     - `kind === "inherent"`：不再发射 `coverInh` 占位桩（`() => { throw new J.Unrunnable("coverInh bridge"); }`），改为直接生成真实转发函数（非泛型直接绑定覆盖固有 JS 函数；泛型固有 `impl` 用 `matchPat` 产出的 `theta` 通过 `this.dictCode(...)` 计算固有层 `__td` 并调用覆盖固有 JS 函数），同时若 `slot.op !== null`（P4）用同一真实函数调用 `rt.defineOperator(...)`；
     - `kind === "default"`：发射 trait 默认方法体及 `slot.op` 对应算符；
     - `kind === "missing"`：不注册可执行槽位；
   - `runtime/jrt.ts` 删除 `ImplMeta.coverInh`（`:767`）、`derefCover`（`:9706-9720`）、`callStatic` 中的 `coverInh` 跳转（`:9906`）与 `:9763` 对 `inherentMethodCoversTraitImpl` 的调用；`DispatchHint` 新增可选 `providerFn?: string`（直达 `methodByProviderFn` / `opByProviderFn`）与 `pkgId?: string`（仅在无 `providerFn` 且无 `traitKey` 的动态调用回落时按 `m.impl.vis !== null || m.impl.modKey === hint.modKey || (m.impl.pkgId !== "" && m.impl.pkgId === hint.pkgId)` 过滤跨包私有固有方法，不改变 `D76`）。

---

### 1.3 `D521` / `D526` 控瘦评估（交接单 §3 第 4 项）

**基准复现（`run_probes.mjs --only=A03,A07,T22,T50,T51` 实测）**：
- `A03`、`A07`（`D521`）：`check` 零诊断，`jrt` 通过，C99 报 `[ASSOC_PROJ_UNRESOLVED] 无法解析具体关联类型投影 P.It`；
- `T22`、`T51`（`D526`）：`check` 零诊断，`jrt` 通过，C99 报 `[ASSOC_PROJ_UNRESOLVED] 无法解析具体关联类型投影 P.Item（trait=It）`；`T50`（不同名 trait）双端通过。

**精确根因定位（已查代码核实）**：
1. **`D521`**：`compiler/src/sema/type_subst.ts:1093` `buildAssocTypeIndex` 写死了 `if (item.kind !== "ImplDecl" || item.forType === null) continue;`，直接跳过了固有 `impl`（`forType === null`）的 `AssocTypeBinding`。
2. **`D526`**：`compiler/src/sema/type_subst.ts:1094` 用 `nomName(item.target)` 建键（受当前 `activeNames` 影响），且 `projTrait` 在依赖单模块检查时写入裸短名 `"It"`，而 C99 侧 `backend/c99/context.ts:908-910` 对全程序文件重跑 `installNameTable` 后两个包的 `It` 分别变成 `"It~dep"` / `"It~app"`，导致 `traitKeyMatchesFilter("It~dep", "It", ...)` 失配报 `ASSOC_PROJ_UNRESOLVED`。

**评估结论：不拆单，留在本单自然闭环！**
- 两条问题均**不牵涉** C99 独立 `assoc_proj` 深改，完全是“未统一读 `ImplProviderTable`”的直接后果：`ImplProviderTable` 的 `ImplEntry.assoc` 天然同时收录固有 `impl`（`traitDeclKey: null`）与 trait `impl`（稳定 `traitDeclKey`），并且 `resolveAssocFromTable` 在匹配时以 `matchPat` 代换泛型形参、以稳定 `traitDeclKey` 过滤 trait（同时兼容旧短名回落至唯一 `declKey` 或把 `projTrait` 统一写入稳定 `traitDeclKey`）。改动高度局部且干净，预计 < 60 行，直接将 `D521` 与 `D526` 留在 `R2p` 一次闭环，无需发 `NEED_HUMAN(SCOPE_CHANGE)`。

---

### 1.4 整单跨度评估（交接单 §3 第 5 项）

- 现状全仓覆盖判定散落在 14 个文件，5 层消费围绕同一套 `ImplProviderTable` 数据契约与 `E43` 规则 10 强耦合（不可拆成“先建表、后切换”的半成品）。
- 所有 4 项语言裁定（P1–P4）均已由用户拍板，无悬而未决规范问题；`D521`/`D526` 经评估无需深改 C99；全量 11 条台账（含 `D190`/`D477`/`D478`/`D521`/`D522`/`D526`/`D528`/`D529`/`D530`/`D531`/`G-66`）共享同一根因，一单同批切换可控且边界清晰，**无需拆分、不触发 `NEED_HUMAN`**。

---

## 2. 改什么 / 不改什么与规则落地细则

### 2.1 规范与生成物同步（`R03` / `R05` / `R15`）

| 文件与条款 | 改什么（依据 P1–P4 已拍板结论） |
| :--- | :--- |
| `docs/design/specs/reference/03_traits_and_generics.md` §1.2 | **P2（`D528`=A）**：明确禁止下游包经自定义 trait（含默认体或 `impl` 写出体）为外部包类型或内建/原语/非名义类型提供 2 参 `@operator("==")`，违者同直接 `impl Eq` 报 `E0513`（其余 13 个算符不受影响）。<br>**P4（`D477`=A）**：明确当 trait 成员带 `@operator` 且在 `impl` 块中由不带 `@operator` 的固有方法（`IT-4` 第 ② 顺位）满足时，算符属性随 trait 声明，算符调用该固有方法。 |
| `docs/design/specs/reference/03_traits_and_generics.md` §1.5 `IT-4` | **P1（`G-66`=A）**：将“跨包时模块私有固有方法不充当另一包 trait `impl` 的提供者”扩展为“跨包时模块私有与 `pkg` 固有方法均不充当另一包 trait `impl` 的提供者（仅同包内参与提供者次序与重叠判定）”。<br>**P4（`D477`=A）**：补充第 ② 顺位固有覆盖继承 trait 成员的 `@operator` 属性。 |
| `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` §1 | **P3（`D531`=A）**：修订 Q8 `E0115` 规则：对对外可见名义类型（经别名展开且目标不含 `.jn` 私有类型）提供 2 参 `@operator("==")` 的 `impl`（无论 trait 为公开/导入/内建/`Eq`/私有，亦无论 trait 泛型实参是否含 `.jn` 私有类型）均须在 `.jni` 声明，仅写 `.jn` 报 `E0115`（消除与 `R03 §1.2` 的文字冲突）。 |
| `docs/design/specs/reference/15_diagnostics_registry.md` §2 | 同步更新 `E0115` 行（P3）与 `E0513` 行（P2），运行 `cd compiler && node src/jenny.ts diag-sync` 同步 `compiler/src/diagnostics/registry.gen.ts`（不手改 `.gen.ts`）。 |

### 2.2 `ImplProviderTable` 核心数据结构与算法（`compiler/src/sema/impl_providers.ts`）

- **稳定键算法（不含 AST 引用，兼容 `.jnsum` v3）**：
  - `ImplKey = "${pkgModKey}|${canonicalImplPairKey(d, typeAliases, declKeySerializer)}${canonImplBoundsSuffix(d, boundAliasCtx)}"`（与 `GlobalImplEntry.canonicalKey` 同算法；按 `pkgModKey` + 排序确定性生成，换入口/换模块扫描顺序结果逐键 100% 恒等）；
  - `FnKey`：写在 `impl` 内的提供者为 `"${implKey}#${methodName}"`；回落到 trait 默认体时为 `"${traitDeclKey}#${methodName}"`；
  - 内存旁挂映射（不进可序列化 `ImplProviderTable` 本体）：`ImplProviderRuntimeLookup` 持有 `fnByKey: ReadonlyMap<FnKey, FnDecl>`、`implByKey: ReadonlyMap<ImplKey, ImplDecl>`、`entryMeta: ReadonlyMap<ImplKey, ImplRuntimeMeta>`（含 `decl`、`targetPat`、`tps`、`forType`、`traitDecl`、`inherentCoverEnv` 映射，供各消费层零重算取得 `FnDecl` 与泛型实参代换）。
- **单次结算算法（在 `stampPackage(pkg)` 之后，首个模块 `decl_check` 之前）**：
  1. **输入**：有包模式下取 `pkg.modules` 全集（按 `pkgModKey` 字典序排序以锁定确定性）的 `coreOf(m.file)`（即 `CanonicalModule.core`），同时识别每条 `ImplDecl` 的 `exposure`:
     - 若模块有 `m.canonical`：该 `ImplDecl` 属于 `m.canonical.externalView.items`（或按配对键对应 `externalView` 成员）→ `"external"`；仅存在于 `.jn` 私有侧 → `"hidden"`；
     - 无 `m.canonical` 时按可见性及 `.jni`/`.jn` 来源判定。
  2. **毒化 / 坏头判定（`status: "reported"`）**：
     - 模块存在阻断解析错误（`m.parseDiags.length > 0`）；或 `d.bpTargetUnresolved === true`；或 `d.bpHeadUnresolved === true`；或 `d.target` / `d.forType` 命中 `m.canonical.bpErroredTypes`；或 `d` 违反 `E0115`（命中 `m.canonical.pairDiagnostics` 中 `code === E0115` 且 `span` 落在该 `ImplDecl` 上）；或 `d` 违反 P2 `E0513`（给非本包类型/内建类型经自定义 trait 提供 2 参 `@operator("==")`）；或 `d` 违反 `IT-1` `malformed`；
     - 标为 `status: "reported"` 的条目仍保留在 `byImpl` 供检查侧识别“已报错不重复级联”，但**不参与提供者解析、不写入 `autoDeriveBlocked`、执行侧命中即失败关闭**。
  3. **固有覆盖与 P1 / P4 / `D522` 结算**：
     - 私有函数 `inherentMethodCoversTraitImpl(inherentModKey, inherentVis, traitImplModKey)` 按 **P1（`G-66`=A）**：
       - `inherentVis === "pub"` → `true`；
       - `inherentVis === "pkg"` 或 `null`/`undefined` → 仅当 `inherentModKey === traitImplModKey` 或同非空 `pkgId`（`splitPkgModKey` 相等且非 `""`）时返回 `true`，跨包返回 `false`；
     - 对每个 `status === "ok"` 的 trait `impl` 逐个 trait 成员 `tm` 按 `IT-4` 次序结算 `ProviderSlot`：
       - **① `own`**：`impl` 块内存在同名 `FnDecl` **且 `m.body !== null`**（**关闭 `D522`**：配对后仍无函数体的 `.jni` 声明桩不计为 `own`，继续回落 ②/③！例外：纯 `.jni` 无实现模块的外部蓝图桩无默认体时保留为 `own` 桩或 `missing`）；算符 `op` 取 `operatorOf(m, tm)`；
       - **② `inherent`**：未命中 ① 且非 `@builtin(builtin_default)` 时，在全包 `status === "ok"` 的固有 `impl` 中按 `inherentImplCoversTraitImpl`（单向涵盖 `rigidForType` 且满足 P1）找涵盖固有方法 `hfn`（且 `hfn.body !== null`）；命中后 `providerFn = "${inhImplKey}#${tm.name}"`，**按 P4（`D477`=A）`op` 取 `operatorOf(hfn, tm)`（算符属性随 trait 声明 `tm`）**，并记录 `matchPat` 产出的 `theta` 映射；
       - **③ `default`**：未命中 ①② 且 `tm.body !== null`（或 `@builtin(builtin_default)`）时，`kind = "default"`、`providerFn = "${traitDeclKey}#${tm.name}"`、`op = ownOperatorOf(tm)`；
       - **④ `missing`**：以上均未命中时 `kind = "missing"`、`providerFn = null`、`op = null`。
  4. **`autoDeriveBlocked`（关闭 `D529` / `D530` / `D478`）**：
     - 遍历整包全部 `status === "ok"` 的 `ImplEntry`（含 `exposure === "hidden"` 及下游未导入模块！）：
       - 若 `entry.traitDeclKey === "Eq"`，或 `entry.slots` 中任一非 `missing` 槽位具有 `slot.op = { symbol: "==", arity: 2 }` → 置 `autoDeriveBlocked[entry.targetHead].eq = true`；
       - 若 `entry.traitDeclKey === "Debug"` → 置 `autoDeriveBlocked[entry.targetHead].debug = true`。
  5. **双入口查询接口**：
     - **检查入口**（带查询方 `viewer: { pkgId, modKey, visibleModKeys? }`）：只返回 `exposure === "external"` 或对查询方可见（同模块/同包内合法可见）的条目，以及任意 `targetHead` 的 `autoDeriveBlocked` 布尔标记（绝不外泄私有类型/私有 trait 名字）；
     - **执行入口**（`view: "exec"`）：返回全部 `status === "ok"` 条目（含 `hidden`）；
     - **四个核心查询函数**：
       - `providerOf(table, implKey, method)`：O(1) 读 `byImpl.get(implKey)?.slots.get(method)`；
       - `selectImpl(table, ty, traitDeclKey, opts)`：按 `byHead` 分桶 + `matchPat`（含 `mut []T -> []T` 只读方法回退），返回 `{ entry, theta }`；
       - `selectOperator(table, ty, op, arity, from)`：2 参 `==` 忽略 `from` 全程序唯一；其余算符保留 Q3=A 按 `from` 过滤跨包私有固有算符（不改变 `D76` 直接调用 `pkg` 行为）；
       - `isAutoDeriveBlocked(table, targetHead, "Eq" | "Debug")`：`IT-8` 布尔查询（按稳定 `declKey` 建键，兼容 `unameOfKey` 查找）。
     - **关联类型查询（核验约束 #3，关闭 `D521` / `D526`）**：
       - `resolveAssocInTable(table, hostTy, assocName, traitDeclKey?)`：同时查固有 `impl`（`traitDeclKey === null`）与 trait `impl`，按稳定 `traitDeclKey` 过滤并用 `matchPat` 产出的 `theta` 代换绑定右值中的 `impl` 泛型形参及 `Self`。

### 2.3 五层消费全量切换与逐文件删除清单（交接单 §3 第 3 项）

**逐文件检索口径（供验收线同口径复核）**：
- 检索目录：`compiler/src`、`compiler/runtime`、`compiler/tools`、`compiler/tests`
- 检索正则 1（覆盖判定）：`rg -n 'inherentMethodCoversTraitImpl|inherentImplCoversTraitImpl' compiler/src compiler/runtime compiler/tools compiler/tests`
- 检索正则 2（平行推算与旧桥接）：`rg -n 'samePkgInherentFilesFor|samePkgPrivateInherents|constPrivateExplicitEq|explicitEqTypes|hiddenExplicitEqDeclKeys|hiddenExplicitDebugDeclKeys|recordHiddenExplicitImpl|findCoveringInherent|samePkgInherents|coverInh|derefCover|buildConservativeUserEqHeads|enumerateImplProviders' compiler/src compiler/runtime compiler/tools compiler/tests`
- 检索正则 3（`impl_pat` 下沉）：`rg -n 'decl_check/impl_pat' compiler/src compiler/runtime compiler/tools compiler/tests`

#### 逐阶段流水线核对表（对照 `compiler_architecture_guide.md §1`）

| 流水线阶段 | 涉及文件 | 替换前（平行推算） | 替换后（读 `ImplProviderTable`） | 删除项 |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 2c 前端配对与合并** | `frontend/blueprint_signature.ts` (`:49,:728,:954-989`)<br>`module/canonical_merge.ts` (`:654-736`)<br>`core/ast.ts` (`:114,:278,:1227-1229`) | `blueprint_signature.ts` 自建 `buildIndex`；Q8 漏掉公开 trait 带私有实参的 `==`（P3/`D531`）；`canonical_merge.ts` 写 `hiddenExplicitEqDeclKeys`/`hiddenExplicitDebugDeclKeys`（`D530`） | `blueprint_signature.ts` 用 `implDeclProvidesOpEq`（覆盖公开/导入/私有 trait 及 `impl` 成员）落实 P3 `E0115`，关联类型归一用中立 `resolveAssoc`；`canonical_merge.ts` 零标记收集 | 删 `recordHiddenExplicitImpl`、`hiddenExplicitEqDeclKeys`、`hiddenExplicitDebugDeclKeys`（含 `core/ast.ts` 与 `NON_CHILD_KEYS`）；删 `core/ast.ts#inherentMethodCoversTraitImpl` |
| **Phase 2d 写戳与结算** | `resolve/stamp_package.ts` (`:63-80`)<br>`module/package.ts` (`:157-190,:1851-1900`)<br>`sema/check.ts` (`:239-340,:588`) | `sema/check.ts` 4 处调用 `samePkgInherentFilesFor` 透传全模块 Core；`checkOrphanImpls` 未拦截下游经自定义 trait 给外部/内建类型加 `==`（P2/`D528`） | `stampPackage` 补传 `skipTypeNames = bpErroredTypes`；`stampPackage` 后单次结算 `ImplProviderTable` 挂于 `LoadedPackage.implProviderTable`；`checkOrphanImpls` + `decl_rules.ts` 查表落实 P2 `E0513` | 删 `sema/check.ts#samePkgInherentFilesFor` 及全部 4 处透传；删 `sema/user_eq.ts` |
| **Layer 1：检查器 / 常量求值** | `verify/decl_check/decl_index.ts` (`:23,:102,:440-815,:1180-1210`)<br>`verify/decl_check/decl_rules.ts` (`:260,:595-690`)<br>`verify/decl_check/bounds.ts` (`:575-890`)<br>`verify/decl_check/operators.ts` (`:320-480`)<br>`verify/decl_check/call_sig.ts` (`:514-995,:1555-1710`)<br>`verify/decl_check/context.ts` (`:218`)<br>`verify/decl_check/solver.ts` (`:1545`)<br>`sema/const_eval.ts` (`:593,:725,:839,:879,:1096`) | `decl_index` 自行维护 `samePkgPrivateInherents`、`inherentCover`、`constPrivateExplicitEq`、`explicitEq`/`explicitDebug`；`const_eval.ts` 维护第 3 份 `explicitEqTypes`（`D478`）；`CallInst` / `opCall` 不带 `providerFn`（`D190`） | `DeclIndex` 持只读 `providerTable`（检查入口），`pickProvider`/`inherentProviderFor`/`explicitEqFor` 直接查表；`decl_rules.ts` 补单文件/内建类型 P2 `E0513`；`call_sig.ts`/`operators.ts`/`solver.ts` 向 `CallInst.providerFn` 写入静态确定的 `FnKey`（泛型形参接收者留空）；`const_eval.ts` 读 `autoDeriveBlocked` | 删 `samePkgPrivateInherents`、`samePkgInherentFiles` 参数、`constPrivateExplicitEq`、`inherentCover`、`samePkgInherentCover`、`const_eval.ts#explicitEqTypes`、`verify/decl_check/impl_pat.ts` |
| **Layer 2：效果 / 借用 / GC** | `verify/effect_inferencer.ts` (`:16,:26,:435-455,:621-690,:1945`)<br>`verify/borrow_cfg/build.ts` (`:23,:1643,:1810-1855`)<br>`verify/borrow_cfg/types.ts` (`:1036,:1221,:1252,:1474`)<br>`verify/gc/gc_cycle_graph.ts` (`:46,:52,:424`) | `effect_inferencer` 自行算固有覆盖、默认体织入，且 `selectImplNodes` 筛空时退回全部候选；`borrow_cfg` 自算固有覆盖与默认体织入；`gc_cycle_graph` 自建 `buildIndex` 且**漏传同包固有方法** | 三者均从 `LoadedPackage.implProviderTable`（执行入口）或单文件表直读 `slots` 与 `CallInst.providerFn` 映射 `FnNode`/签名；`selectImplNodes` 有 `providerFn` 直达精确 `FnNode`，无时按 `selectImpl`/`selectOperator` 精确解析、不筛空回退全候选 | 删 `effect_inferencer.ts` 默认体覆写扫描、`inherent*CoversTraitImpl` 与 `selectImplNodes` 筛空回退全候选分支；删 `borrow_cfg/build.ts` 固有覆盖扫描；删 `gc_cycle_graph.ts` 平行覆盖推算 |
| **Layer 3：降级与 C99** | `backend/lower/index.ts` (`:467-510`)<br>`backend/lower/gc_guards.ts` (`:45,:581-598`)<br>`backend/lower/mono.ts` (`:16,:67,:777-790,:1069-1340,:1412,:1552,:1699,:2120,:2190`)<br>`backend/c99/context.ts` (`:908-975`)<br>`backend/c99/emit_call.ts` (`:11,:219-285,:1495-1555`)<br>`backend/c99/emit_decl.ts` (`:8,:1164-1215`) | `lower/index` 二遍扫描手动织入默认体；`gc_guards` 按可见性重选；`mono.ts` 含 `findCoveringInherentInMono` 与 `\|inh\|`/`\|priv\|` 槽位重复推导；`emit_call`/`emit_decl` 再调 `inherentMethodCoversTraitImpl`；`assocIndex` 跳过固有 `impl` 且按不稳定 `nomName` 匹配（`D521`/`D526`） | 降级与 C99 统一接收 `providerTable`（执行入口）：`lower/index` 按表 `slots` 注册方法；`gc_guards` 优先按 `ci.providerFn` 直查；`mono.ts` 方法/算符/虚表/内建派生全部经 `providerFn` 或 `selectImpl`/`selectOperator` 单源入队，关联类型经 `resolveAssocFromTable`（含固有 `impl` + 稳定 `traitDeclKey`）；`emit_call`/`emit_decl` 直接按 `providerFn` / 单态化结果查找 | 删 `findCoveringInherentInMono`、`operatorFns` 的 `\|inh\|`/`\|priv\|` 多键槽推导、`lower/index` 手动默认体二遍扫描、`gc_guards`/`emit_call`/`emit_decl` 中全部 `inherentMethodCoversTraitImpl` 调用 |
| **Layer 4：`jrt` 生成与运行时** | `backend/js/gen.ts` (`:17,:100,:116,:623,:855-861,:1195,:2415-2560,:7455-7525`)<br>`runtime/jrt.ts` (`:18,:740-770,:9675-9775,:9906`) | `gen.ts` 维护 `inherentMethodEntries`、`findCoveringInherent`、`samePkgInherents`，发射 `coverInh bridge` 占位桩（`CA1`–`CA4`/`CA6` 回归）；`jrt.ts` 含 `derefCover` 与 `inherentMethodCoversTraitImpl` | `gen.ts` 读 `ImplProviderTable`（执行入口）发射所有非 `missing` 槽位（`inherent` 槽位发真实转发函数 + P4 `defineOperator`），`dispatchHintCode` 下发 `providerFn` + `traitKey` + `pkgId`；`jrt.ts` 按 `providerFn` 直达或按预解析槽位 `selectDef`，零导入 `sema/impl_providers.ts` | 删 `findCoveringInherent`、`inherentMethodEntries`、`samePkgInherents`、`coverInh` 桥接占位、`jrt.ts#derefCover`、`jrt.ts` 中 `inherentMethodCoversTraitImpl` 导入与调用 |
| **Layer 5：形式化验证 `fv/`** | `fv/index.ts` (`:657`)<br>`fv/adt.ts` (`:36,:217,:377,:1497`)<br>`fv/call_graph.ts` (`:427-510`)<br>`fv/vir_lower.ts` (`:896-915,:1074`) | `fv/adt.ts` 调用 `buildConservativeUserEqHeads` 省略 `inherentCover` 兜底 `D477`；`call_graph` 自行配对 `impl` 方法 | `fv/index.ts` 将 `checked.pkg?.implProviderTable`（或单文件结算表）传入 `fv/adt`、`fv/call_graph`、`fv/vir_lower`；统一读执行入口 `autoDeriveBlocked` 与 `providerOf` / `CallInst.providerFn`，保留 `fv/vir_lower.ts` 对用户 `==`（含 `opCall`）失败关闭防线 | 删 `buildConservativeUserEqHeads` 独立保守口径；删 `fv/adt.ts` 对 `sema/user_eq.ts` 的引用 |
| **常驻架构守卫与无需改动的阶段** | `compiler/tools/lower_import_guard.ts` (`E43`)<br>`verify/ownership/origin.ts`（不改，只消费借用侧结果） | `E43` 未守卫覆盖判定单文件归属；`BACKEND_JS_WHITELIST` 留 2 条 | 登记 `impl_pat.ts`/`impl_providers.ts`；退役白名单第 2 条；新增规则 10 + 自测 | 删 `BACKEND_JS_WHITELIST` 第 2 条 |

**确认无新增平行状态表**：
- 全仓新增唯一只读表 `ImplProviderTable`，挂载于 `LoadedPackage.implProviderTable`（零模块级可变状态，过 `E37`）；
- 删除 6 处平行/侧信道表：`DeclIndex.samePkgPrivateInherents`、`DeclIndex.constPrivateExplicitEq`、`ConstIntIndex.explicitEqTypes`、`ModuleFile.hiddenExplicitEqDeclKeys` / `hiddenExplicitDebugDeclKeys`、`JsGen.inherentMethodEntries`、`fv` 独立 `buildConservativeUserEqHeads`；预期 `patch_census` 指标 `T`/`W`/`F` 净减。

### 2.4 AST 字段变更与全仓构造/浅拷贝触点矩阵（`implementation_sop.md §4.2` #3）

**AST 变更**：
1. `compiler/src/core/ast.ts:68` `CallInst` 新增可选字段 `readonly providerFn?: string;`（稳定 `FnKey`，检查期可确定时写入；依赖外层泛型形参或 `dyn` 时省略，由单态化/运行期代入具体类型后经同一组查询函数解析）；
2. `compiler/src/core/ast.ts:114,1227,1229` 从 `ModuleFile` 与 `NON_CHILD_KEYS` 删除 `hiddenExplicitEqDeclKeys`、`hiddenExplicitDebugDeclKeys`。

**检索命令（导出副本可复跑）**：
- `rg -n 'CallInst|writeCallInst|opCall:' compiler/src`
- `rg -n '\.\.\.[a-zA-Z0-9_?.]*inst\b|\.\.\.[a-zA-Z0-9_?.]*callInst\b|\.\.\.[a-zA-Z0-9_?.]*opCall\b' compiler/src`
- `rg -n 'NON_CHILD_KEYS|CLONE_STRIP_KEYS' compiler/src compiler/tools compiler/tests`

| 命中文件 | 触点说明 | 改 / 不改与理由 |
| :--- | :--- | :--- |
| `compiler/src/core/ast.ts` | `CallInst` 定义（`:68`）、`NON_CHILD_KEYS`（`:114`）、`ModuleFile`（`:1227,1229`）、`CLONE_STRIP_KEYS`（`:1383`） | **改**：`CallInst` 增 `providerFn?: string`（位于 `inst` / `iterFn` 内，`inst`/`iterFn` 已在 `NON_CHILD_KEYS` 与 `CLONE_STRIP_KEYS`）；删 `hiddenExplicit*DeclKeys` 及其 `NON_CHILD_KEYS` 项 |
| `compiler/src/verify/decl_check/call_sig.ts` | `writeCallInst` 构造 `CallInst`（`:245,:254,:260,:293,:354,:514,:529,:553,:571,:704,:918,:957,:984,:1555,:1633,:1706,:2069,:2089`） | **改**：具体 `impl` 方法/关联函数/迭代器调用点写入 `providerFn`；自由函数、`dyn`、泛型形参约束调用（`:514,:529,:553,:571,:704`）保持 `providerFn: undefined` |
| `compiler/src/verify/decl_check/operators.ts` | `memberCallSig`（`:330,:356`）与 `opCallOf`（`:433,:461`）构造 `CallInst` | **改**：具体提供者命中时写入 `providerFn: slot.providerFn`（关闭 `D190`）；泛型形参约束算符（`:461`）留空 `providerFn` |
| `compiler/src/verify/decl_check/solver.ts` | `stepInstCall`（`:1545`）构造 `CallInst`、`:2117,:2161,:2170` 浅拷贝 `inst` | **改**：`:1545` 选定具体关联函数 `impl` 时写入 `providerFn`；`:2117/:2161/:2170` 使用对象展开 `...slot.inst` 自动保留 `providerFn` |
| `compiler/src/verify/decl_check/synth.ts` | `:799` `writeCallInst` | **改**：具体成员/关联调用同步写入 `providerFn` |
| `compiler/src/verify/decl_check/context.ts` | `:439-453` `writeCallInst` 等浅拷贝 `...e.inst` | **不改**：`...e.inst` 自动透传 `call`/`opCall` 内的 `providerFn` |
| `compiler/src/verify/decl_check/check.ts` | `:1326,:1368,:1413,:1718` 浅拷贝 `...e.inst` | **不改**：对象展开自动保留 `providerFn` |
| `compiler/src/verify/decl_check/unprovable.ts` | `:324` 自由函数 `writeCallInst` | **不改**：自由函数无 `impl` 提供者，`providerFn` 保持省略 |
| `compiler/src/sema/type_subst.ts` | `:1990-2004` `subCallInst` / `subInst` 浅拷贝 `...ci` / `...inst` | **不改**：`...ci` 自动保留 `providerFn`（且具体提供者在 `IT-4(e)` 下与实参无关；泛型形参留空时保持空） |
| `compiler/tests/core/typed_core_tests.ts` | `:61` 断言 `[...NON_CHILD_KEYS].sort()` 全等 | **改**：移除 `hiddenExplicitDebugDeclKeys` 与 `hiddenExplicitEqDeclKeys` |
| `compiler/src/sema/impl_pat.ts`（原 `verify/decl_check/impl_pat.ts`） | `OpResolution.inst?: CallInst`（`:2,:464`） | **改**：随下沉迁至 `sema/impl_pat.ts`，继续引用 `core/ast.ts#CallInst` |
| `compiler/src/sema/check.ts` | `collectInst` / `instAt`（`:562-576`）收集 `inst.call` 与 `inst.opCall` 传给 `effect_inferencer`；`:573` 读 `NON_CHILD_KEYS` | **不改（`collectInst`/`instAt`）**：按对象引用直接传递完整 `CallInst`（自动携带新增 `providerFn`）；`:573` 动态消费 `NON_CHILD_KEYS` |
| `compiler/src/verify/effect_inferencer.ts` | 消费 `CallInst`（`:621,:812,:864,:874,:960,:1114,:1127`）与 `NON_CHILD_KEYS` | **改**：优先消费 `inst.providerFn` 精确定位目标 `FnNode`，无时走 `ImplProviderTable` 执行入口 |
| `compiler/src/backend/lower/mono.ts` | 消费 `e.inst?.call` / `e.inst?.opCall` / `s.inst?.opCall`（`:1209,:2435-2709`） | **改**：优先消费 `providerFn` 与 `ImplProviderTable` 执行入口入队方法/算符，删旧键槽推算 |
| `compiler/src/backend/c99/emit_call.ts`、`emit_decl.ts` | 消费 `CallInst` / `opCall`（`emit_call.ts:219,:239,:280,:1495`；`emit_decl.ts:1164`） | **改**：按 `providerFn` / `mono` 单源表查算符与方法，删 `inherentMethodCoversTraitImpl` |
| `compiler/src/backend/js/gen.ts` | `dispatchHintCode`（`:7455`）与 `pickMethodInfo`（`:7470`）消费 `CallInst`；多处读 `NON_CHILD_KEYS` | **改**：`dispatchHintCode` 下发 `providerFn`/`traitKey`/`pkgId`；`pickMethodInfo` 改按 `providerFn` 与表槽位查找 |
| `compiler/src/sema/const_eval.ts` 及全部 `buildConstIntIndex` 调用方（`decl_index.ts:514`、`c99/context.ts:911`、`fv/vir_lower.ts:2897`、`tests/c99/d494_alias_head_args_tests.ts:695`、`tests/c99/p1a_lower_tests.ts:723,860`、`tests/sema/canonical_module_tests.ts:2191`） | `buildConstIntIndex` 与 `explicitEqTypes` | **改**：删除 `explicitEqTypes`，`buildConstIntIndex` 接收可选 `providerTable`（未显式传入时内部调用 `settleImplProvidersFromFiles` 现算，绝不静默假定无用户 `==`），全部调用方同步传入或验证 |
| 其余只读消费 `NON_CHILD_KEYS` 的文件（`core/lower.ts`、`core/safe_scope.ts`、`frontend/{ast_printer,blueprint_signature,feature_gate,surface_ast,surface_terms,type_terms}.ts`、`grammar/production_probes.ts`、`resolve/resolver.ts`、`sema/{spin_prune,type_subst}.ts`、`check_file.ts`、`verify/{type_wellformed,ty_coverage}.ts`、`verify/decl_check/{check,synth}.ts`、`verify/gc/{gc_policy,gc_cycle_graph}.ts`、`backend/lower/{iter_inline,gc_typeinfo}.ts`、`backend/c99/emit_domains.ts`、`tools/{solver_diff,ty_audit,ty_audit_lib}.ts`、`tests/sema/solver_tests.ts`） | 仅以 `NON_CHILD_KEYS.has(k)` 动态跳过非子树元数据字段 | **不改**：动态读取 `core/ast.ts#NON_CHILD_KEYS`，移除 `hiddenExplicit*DeclKeys` 后自动生效且 `CallInst.providerFn` 位于已登记的 `inst` / `iterFn` 内 |

### 2.5 不做什么（范围边界）

- 不做 `R2b`（Phase 3 五步顺序、4 类毒化模块状态机、`TestUnit`、`.jnsum` v3 磁盘格式或磁盘缓存）；
- 不做 `R2c`（`resolveEffectiveFnContracts`、`D493`、`D525`、跨文件 `@safe` 清理）；
- 不做 `sigCompat` 签名比较缺陷（`D523`、`D527`、`D223`、`D518`）与 `D76`（跨包直接调用 `pkg` 方法/算符/关联函数可见性）；
- 严禁修改 `library/**`、`formal/**`、`docs/design/archive/**` 与手改 `*.gen.ts`。

---

## 3. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 覆盖的 AST 消费点与场景 | 防线规则与预期失败关闭行为 |
| :--- | :--- | :--- |
| **FC-1** | **结算点 `ImplDecl` 头部写戳与毒化态**（`ImplDecl.target`、`ImplDecl.forType`） | `stampPackage` 对 `canonical` 模块透传 `skipTypeNames = bpErroredTypes` 禁止 `.jn` 私有同名复活坏头；任一 `ImplDecl` 命中 `parseDiags > 0`、`bpTargetUnresolved`、`bpHeadUnresolved`、`bpErroredTypes`、`IT-1 malformed`、`E0115` 或 P2 `E0513` 时标 `status: "reported"`——检查侧不追加级联诊断且不写入 `autoDeriveBlocked`，执行侧命中 `status === "reported"` 抛内部/不可执行失败关闭，绝不静默滑入自动合成或默认体。 |
| **FC-2** | **P1（`G-66`=A）跨包 `pkg`/私有固有方法覆盖**（`CallExpr` 实例/关联调用、二元/一元/下标算符、`dyn Trait` 虚表、泛型 `<T: Tr>`） | `inherentMethodCoversTraitImpl` 对 `vis === "pkg"` 与 `vis === null` 一律要求同模块或同非空 `pkgId`；跨包时返回 `false`，不得遮蔽下游 trait 默认体、不得触发假 `E0511`；`E43` 规则 10 强制此判定仅存于 `sema/impl_providers.ts`。 |
| **FC-3** | **P2（`D528`=A）跨包/内建类型 2 参 `@operator("==")` 孤儿防线**（`BinaryExpr("==" / "!=")`, `ImplDecl`） | 无论有包（`checkOrphanImpls`）还是单文件/内建目标（`decl_rules.ts`），对经别名展开后目标头不属于当前包（含外部包名义类型、`i64`/`str`/`String`/`Vec` 等内建与原语、切片/数组/元组/可空/函数/`dyn`）的任意 `impl`（含自定义 trait 默认体或 `impl` 写出体），只要该 `impl` 提供 2 参 `@operator("==")` 即报 **`E0513`** 且标记 `status: "reported"`（仅限 2 参 `==`，不误伤 `+` 等其余 13 算符）。 |
| **FC-4** | **P3（`D531`=A）对外名义类型 `==` 蓝图声明防线**（`blueprint_signature.ts`） | 配对模块中，对经别名展开后目标为对外可见名义类型且目标自身不含 `.jn` 私有类型的任意 `.jn` 未配对 `impl`（无论 trait 公开/导入/私有，无论 trait 实参是否含 `.jn` 私有类型），经 `implDeclProvidesOpEq` 判定提供 2 参 `@operator("==")` 即报 **`E0115`**，不因 trait 实参含私有类型豁免。 |
| **FC-5** | **P4（`D477`=A）固有覆盖继承 trait `@operator` 与 `D522` 无体桩回落**（`BinaryExpr`/`UnaryExpr`/`IndexExpr`/`AssignStmt`、点调用 `FieldExpr+CallExpr`、泛型 `<T: Eq>`/`<T: Q>`、元组/结构体聚合比较） | `impl` 内无函数体的 `FnDecl` 桩不计为 `own`（关闭 `D522`），继续回落 ② 固有 / ③ 默认；命中 ② 固有覆盖时 `ProviderSlot.op` 继承 trait 声明 `tm` 的 `@operator`，使检查器、`mono`/C99、`gen`/`jrt`、`fv` 四端 100% 指向同一覆盖固有函数，且 `==` 与 `.eq()` 语义完全一致；`gen.ts` 零 `coverInh` 占位桩。 |
| **FC-6** | **双入口可见性隔离与 `IT-8` 防漏防泄**（`BinaryExpr("==")`、`TypeParam` 约束 `E0515`、`const {}` 与数组长度 `[N]T` CTFE） | 检查入口严格按查询方 `(pkgId, modKey)` 过滤隐藏 `impl`，绝不在诊断文案中泄露 `.jn` 私有类型/trait 名；同时向所有查询方暴露整包 `autoDeriveBlocked(head, "Eq" \| "Debug")`（覆盖未导入模块 `D529` 与公开/私有 trait 默认体 `D530`）；`const_eval.ts` 直接消费 `autoDeriveBlocked` 拒绝自动 `Eq`（`E0355`/`E0344`，关闭 `D478`）。 |
| **FC-7** | **`CallInst.providerFn` 缺失/泛型/多态分发与无静默回落**（`CallExpr`、`BinaryExpr`、`UnaryExpr`、`IndexExpr`、`AssignStmt("[]=" / "op=")`、`ForStmt.iterFn`、`MatchExpr`/模式比较、效果/借用/GC/双后端） | 具体单态调用写入 `providerFn` 后，下游直接按 `providerFn` 精确定位；泛型形参接收者或 `dyn` 接收者 `providerFn` 留空，在单态化（`mono.ts`）或运行期（`jrt.ts`）代入具体类型后经同一组规则（`selectImpl` / `selectOperator`）解析；**`effect_inferencer.ts#selectImplNodes` 删除筛空退回全候选分支**（查不到时按已知具体目标空集或显式保守 bound 边处理，不静默混入跨包私有/无关 impl）。 |
| **FC-8** | **关联类型投影带泛型代换与稳定 `traitDeclKey`**（类型位 `TypeName` 投影 `P.It`、`T.Item`、`Self.Name`、多跳 `A.B.C`） | `ImplEntry.assoc` 同时收录固有 `impl`（`traitDeclKey: null`）与 trait `impl`（稳定 `traitDeclKey`）；`resolveAssocFromTable` 用 `matchPat` 产出的 `theta` 代换泛型实参与 `Self`；命中 0 个或 >1 个歧义候选时严格返回 `null` / 抛 `ASSOC_PROJ_UNRESOLVED`（绝不盲取首个，关闭 `D521`/`D526`）。 |
| **FC-9** | **形式化验证 `fv/` 健全性防线**（`fv/vir_lower.ts`、`fv/adt.ts`、`fv/call_graph.ts`） | `fv` 改读 `ImplProviderTable` 执行入口后，对任一直接 `==`（含 `inst.opCall`）或聚合体分量命中 `autoDeriveBlocked(head, "Eq")` 的类型继续严格失败关闭为 `unverified`（绝不误将用户自定义 `==` 当结构相等证明）。 |
| **FC-10** | **确定性与架构边界常驻锁**（`E37`、`E43`、`E15`、`E19`） | 整包结算前按 `pkgModKey` 确定性排序，换入口文件、换模块扫描顺序产出的 `ImplProviderTable` 逐键恒等；`ImplProviderTable` 挂于 `LoadedPackage` 零模块级可变状态（过 `E37`）；`E43` 新增规则 10 锁死覆盖判定仅剩 `src/sema/impl_providers.ts` 1 个文件，`runtime/jrt.ts` 零直接导入 `sema/impl_providers.ts`。 |

---

## 4. `impact-predict`

全仓检索（`rg` 覆盖 `compiler/tests/spec_corpus/`、`library/`、`benchmarks/` 及 `docs/tests/` 非归档区全部 `.jn`/`.jni`）确认：
- 现行语料、标准库、基准中**无**跨包 `impl` `pkg fn` 覆盖、**无**自定义 trait 给外部/内建类型加 2 参 `==`、**无** P3 豁免漏洞样本；
- 唯一预期发生诊断变化的文件为 [`docs/tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn`](../../tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn)（基准 0 错误 → P2 `D528`=A 下准确报 `E0513`）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 5. 探针、验收矩阵与 Fuzz 规划

1. **现有探针全量闭环**：
   - [`2026-12-19_impl_provider_table_probes/cases.jnp`](../../tests/2026-12-19_impl_provider_table_probes/cases.jnp)（49 格）：按 P1–P4 更新期望（`GA2` 经 `g(P)` 为 `42`、`GA3` 转 `ok`、`BA1`/`BA2`/`BA4`/`BA5`/`BA6b`/`BA9` 转 `E0513`、`CA1`–`CA6` 按固有 `false` 断言转 `ok`、`CA7`/`OA3`–`OA5` 转 `ok`；`GA1`/`GA7`/`GA9` 与 `GA8` 直接调用侧保持 `known:D76`）；
   - [`2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn`](../../tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn)：准确报 `E0513`；
   - [`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp)（328 格）：`A03`/`A07`（`D521`）、`C04`/`C08`（`D522`）、`T22`/`T51`（`D526`）、`V23`（`D528` → `E0513`）、`V05`（`D529` → `E0339`）、`V02`/`V04`/`V07`/`V31`–`V33`（`D530` → `E0339`/`E0515`）、`V12`/`V13`/`V35`/`V36`（`D531` → `E0115`）全部转正闭合；
2. **既有单测同步调整（均落 `compiler/tests/**`）**：
   - `compiler/tests/sema/canonical_module_tests.ts`：第 26 项（P1 跨包 `pkg` 不覆盖）、第 33 项④（`impl PrivEq for i64` 改断言 `E0513`）、第 34 项④（改消费 `ImplProviderTable`）；
   - `compiler/tests/fv/unit_tests.ts`：第 13 项（P4 落地后检查器视图 `C` 同入 `explicitEq`，期望从 `false` 改为 `true`）；
   - `compiler/tests/core/typed_core_tests.ts`：`:61` 同步移除 `NON_CHILD_KEYS` 中退役的 `hiddenExplicit*DeclKeys`；
3. **新增常驻回归与不变量锁（落在 `compiler/tests/sema/` 与 `compiler/tools/lower_import_guard.ts`）**：
   - P1–P4 正反例 + 隐藏 `impl` `IT-8`（`D529`/`D530`）+ `D522`/`D477`/`D478`/`D190`/`D521`/`D526`；
   - **确定性锁**：同一多模块包换入口文件、逆序打乱 `pkg.modules` 输入顺序，断言 `ImplProviderTable` 全部 `byImpl`/`byHead`/`autoDeriveBlocked` 键与槽位逐键一致；
   - **`E43` 规则 10 自测**：覆盖判定标识符出现在 `src/sema/impl_providers.ts` 之外任一文件即报错，注释/字符串内出现不误报；
   - **G4 撤回变异自证（导出副本上执行）**：至少对 4 刀（① 撤回 P1 跨包 `pkg` 过滤、② 撤回 P2 `E0513`、③ 撤回 P4 固有覆盖算符继承、④ 任一消费层改回绕过表自行推算）验证常驻回归 100% 变红击杀；
4. **新种子 Fuzz 规划（编排批次号段隔离）**：
   - 本批次号段 `[190116000, 190117000)`，已与全局 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json) 去重且本批次表尚未创建；
   - 实施阶段（`IMPLEMENTING`）拟新建 `docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/fuzz_seeds.json` 登记种子 `190116000`（`phase: "IMPLEMENTING"`），运行 `node tools/fuzz.ts --n 3000 --seed 190116000 --show 0`，严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

## 待用户裁定项

无。

（P1–P5 已于 2026-12-19 经用户全部选 A 拍板；`D521`/`D526` 经源码核查确认随 `ImplProviderTable` 与稳定 `traitDeclKey` 自然闭环，无需拆单或范围变更。）

---

## 请验收线确认项

1. **`V12`/`V13`/`V35`/`V36`（P3/`D531`）与 `status: "reported"` 零级联口径**：依据 [`2026-12-19_impl_provider_table_design.md`](../../plan/2026-12-19_impl_provider_table_design.md) §3.4 第 4 条，当 `.jn` 中的 `impl` 命中 `E0115`（或 P2 `E0513`）时，对应 `ImplEntry` 标为 `status: "reported"` 且不写入 `autoDeriveBlocked`。由此 `V12`/`V13`/`V35`/`V36` 均干净单报 `E0115`（消除现状 `V13` 叠报的级联 `E0339`）。请核对线确认此口径。
2. **`GA2` / `GA8` 与 `D76` 的边界（P1/`G-66`）**：依据 [`2026-12-19_impl_provider_table_design.md`](../../plan/2026-12-19_impl_provider_table_design.md) §1 “P1 的依据”及交接单 §4，P1=A 不触碰 `D76`（下游直接调用依赖 `pkg` 方法/算符/关联函数）。因此更新 `cases.jnp` 时：`GA2` 经 trait 分派 `g(P)` 断言 `42`（直接 `P.hid()` 仍因 `D76` 返回 `5`）；`GA8` 中 `g(P, P)` 经 trait 默认体返回 `7`，而直接 `P + P` 受 `D76` 影响仍保持 `known:D76`（与 `GA1`/`GA7`/`GA9` 同归 `D76`）。请核对线确认。
3. **零转发壳直迁与既有单测同步更新**：依据 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) 坑 9，`verify/decl_check/impl_pat.ts` 与 `sema/user_eq.ts` 直接删除并全仓迁移至 `sema/impl_pat.ts` 与 `sema/impl_providers.ts`（不留 `export ... from` 转发壳）；同步更新 `tests/fv/unit_tests.ts` 第 13 项（P4 落地后检查器视图 `C` 进入 `explicitEq`，与 `fv` 视图一致，消除 `D477` 分叉）及 `tests/core/typed_core_tests.ts:61`（`NON_CHILD_KEYS` 移除已退役的 `hiddenExplicit*DeclKeys`）。请核对线确认。

---

## 6. 实施记录（IMPLEMENTING，2026-12-19，`agy-code`）

### 6.1 做了什么（全部为根本解决，零临时补丁）

1. **规范同步与单一真值源（P1–P4）**：
   - 更新 [`docs/design/specs/reference/03_traits_and_generics.md`](../../design/specs/reference/03_traits_and_generics.md)（P1 `IT-4` 跨包 `pkg` 固有不充当提供者、P2 §1.2 禁经自定义 trait 为外部/内建类型新增 2 参 `==` 报 `E0513`、P4 `IT-4` `@operator` 随 trait 声明继承）；
   - 更新 [`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)（P2 孤儿规则例外行 + P3 §1 Q8 对外目标类型 2 参 `==` 不得仅因 trait 实参私有而豁免）；
   - 更新 [`docs/design/specs/reference/15_diagnostics_registry.md`](../../design/specs/reference/15_diagnostics_registry.md)（`E0513`、`E0115` 判定口径）与 [`docs/design/specs/reference/17_builtins_registry.md`](../../design/specs/reference/17_builtins_registry.md)（§1 第 3 条手写正文 P2 例外，未动自动回填区）；
   - `diag-check`（163 码 / 29 别名 / 29 panic 名）与 `builtin-check`（64 类 / 4 错误 / 50 常量 / 714 方法）零漂移；
   - 同步更新 `compiler/src/module/package.ts` `FIX_E0513` 与 `compiler/src/frontend/blueprint_signature.ts` `E0115` 文案。
2. **下沉 `impl_pat.ts` 与新建单次结算只读表 `impl_providers.ts`（直迁零转发壳）**：
   - `compiler/src/verify/decl_check/impl_pat.ts` 直迁至 `compiler/src/sema/impl_pat.ts`（同步全仓实际 grep 命中的导入方，含第 0 步核对补充 #3 补列的 `synth.ts`、`post_inst.ts`、`solver.ts`、`ctfe.ts` 与 4 份测试文件，更正设计卡 §1.2 旧清单）；
   - 删除 `compiler/src/sema/user_eq.ts` 与 `compiler/src/core/ast.ts` 中的 `inherentMethodCoversTraitImpl`、`hiddenExplicitEqDeclKeys`、`hiddenExplicitDebugDeclKeys`；在 `CallInst` 新增 `providerFn?: string`；
   - 新增 `compiler/src/sema/impl_providers.ts` 作为 `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 唯一私有定义点，实现 4-Pass 单次确定性结算（Pass 1 固有 `impl` 槽位 → Pass 2 trait `impl` 四级槽位 ① `own` / ② `inherent` [含 P1 + P4] / ③ `default` [含 `D522`] / ④ `missing` → Pass 3 P2 `E0513` 三边界 (a)/(b)/(c) 判定 → Pass 4 只读 `byImpl`/`byHead`/`autoDeriveBlocked` [含整包未导入与隐藏 `impl`，关 `D529`/`D530`]），并按 `targetPtrBytes: 4 | 8` 独立缓存于 `LoadedPackage.implProviderTables`；
   - `compiler/src/resolve/stamp_package.ts` 提供 `ensurePackageImplProviders`、`ensurePackageImplProvidersForFiles`、`ensurePackageImplProvidersForCheck`、`ensurePackageImplProvidersForBpSelfCheck`，并补传 `bpErroredTypes` 防坏头复活；结算期 `evalConstInt` 遇用户 `==` 失败关闭，杜绝结算-CTFE 先后循环；
   - 退役 `type_subst.ts#buildAssocTypeIndex` 全部 4 个调用方（`decl_index.ts`、`lower/index.ts`、`c99/context.ts`、`js/gen.ts`）以及 `const_eval.ts` 自建 `explicitEqTypes`、`decl_index.ts` `constPrivateExplicitEq` 与 `samePkgPrivateInherents`；通过 `assocIndexFromProviderTable` 与稳定 `traitDeclKey` 同批闭环 `D521`、`D526`、`D478`。
3. **五层消费同批切换（零平行覆盖逻辑残留）**：
   - **层 1（检查器与蓝图）**：`canonical_merge.ts`、`blueprint_signature.ts`（P3 `implDeclProvidesOpEq`）、`decl_index.ts`（消费 `ImplProviderTable`；优先绑定当前检查单元同构 `FnDecl` 保持 `CallInst.fn` 身份一致；对 `e0115`/`malformed`/`parse` `reported` 实施抗级联而不污染 `autoDeriveBlocked` 与执行视图）、`decl_rules.ts`（P2 `p2ViolationByDecl` 去重单报 `E0513`、`Hash`/`Ord` 经 `explicitEqFor(..., true)` 防新级联）、`operators.ts`/`call_sig.ts`/`synth.ts`/`bounds.ts`/`post_inst.ts`/`solver.ts`/`ctfe.ts`/`check.ts`（挂接 `CallInst.providerFn`）；
   - **层 2（效果 / 借用 / GC）**：`effect_inferencer.ts`（经 `providerFn` 与 `ImplProviderTable` 槽位精确织入跨包与默认体/固有覆盖效果）、`borrow_cfg/build.ts`、`gc/gc_cycle_graph.ts`；
   - **层 3（C99 降级与发射）**：`backend/lower/{index,gc_guards,mono}.ts`、`backend/c99/{context,emit_call,emit_decl,emit_stmt,types}.ts`（删除 `findCoveringInherentInMono`，经 `providerTable` + `providerFn` + `selectOperator` 统一单态化与发射，`C99CodegenCtx` 校对 `inputTableMatchesFiles` 保 AST 对齐）；
   - **层 4（`jrt` JS 生成与运行时）**：`backend/js/gen.ts`（删除 `inherentMethodEntries` / `findCoveringInherent`，彻底退役 `coverInh` 桥接与 `Unrunnable("coverInh bridge")`，对 `slot.kind === "inherent"` 发射真实转发函数，对 `slot.kind === "default"` 不再被无体 `written` 遮挡，对 `rt.defineAssoc`/`rt.dictOfAssoc` 统一使用稳定 `traitDeclKey`，包模式 `jenny_test` 复用 `ensurePackageImplProvidersForFiles`）、`runtime/jrt.ts`（删除 `derefCover` 旁路，`DispatchHint` 支持 `providerFn` 精确命中）；
   - **层 5（形式化验证 `fv`）**：`fv/{adt,vir_lower,index}.ts`（删除 `sema/user_eq.ts` 依赖，直接消费 `ImplProviderTable` 与 `typeTreeContainsUserEq`，遇 `reported` 目标匹配即保守失败关闭）。
4. **`E43` 守卫升级（`compiler/tools/lower_import_guard.ts`）**：
   - 将 `src/sema/impl_pat.ts` 与 `src/sema/impl_providers.ts` 登记入 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`；
   - 退役 `BACKEND_JS_WHITELIST` 第 2 项（`gen.ts -> verify/decl_check/impl_pat.ts`），现仅剩 1 项白名单；
   - 新增**第 10 条规则**（TypeScript AST 标识符扫描 `src/**` + `runtime/**`）：`inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 仅允许出现在 `src/sema/impl_providers.ts`，规则自检升级至 **52 / 52**。
5. **触点矩阵补全核对（落实第 0 步核对补充 #10）**：
   - `CallInst` 全仓命中：`emit_call.ts`、`emit_decl.ts`、`js/gen.ts`、`mono.ts`、`effect_inferencer.ts`、`sema/check.ts` 均已同步透传/消费 `providerFn`；`impl_pat.ts` 仅含类型定义注释，无需改；
   - `NON_CHILD_KEYS` 全仓命中：仅 `core/ast.ts` 与 `tests/core/typed_core_tests.ts` 维护键集，其余文件（遍历器/克隆器/打印器）均只读引用该常量集，自动随 `ast.ts` 同步；
   - `buildConstIntIndex` 全仓命中：`fv/vir_lower.ts`、`c99/context.ts`、`decl_index.ts` 及 `d494`、`p1a_lower`、`canonical_module` 等全部调用方均已改为显式传入 `{ providerTable, targetPtrBytes }`，无静默缺省。
6. **新增常驻测试、G2 语料与探针更新**：
   - 新增常驻单测 `compiler/tests/sema/impl_provider_table_tests.ts`（7 组，注册于 `tests/sema/run_tests.ts`），覆盖 P2 三边界 (a)/(b)/(c) + 单 `E0513` 去重、P4 非泛型/泛型双端一致、`reported` 按目标模式精确失败关闭（正反双锁 + `fv`）、`reported` Eq 对 `Hash`/`Ord` 零新级联、32/64 位 `isize`/`usize` 独立结算与缓存、反序模块确定性锁、以及 `D521`/`D522`/`D526`/`D478`/`D190` 综合双端 + `fv` 回归；
   - 新增 9 条单分支 G2 语料：`E0513-N19.jn`、`E0513-N20/`、`E0513-N21/`、`E0513-N22/`、`E0513-P3/`、`E0115-N25/`、`E0115-N26/`、`E0511-P5/`、`E0339-P71.jn`；
   - 更新 [`docs/tests/2026-12-19_impl_provider_table_probes/cases.jnp`](../../tests/2026-12-19_impl_provider_table_probes/cases.jnp)（按核对补充 #2 将 `GA8` 拆分为 `GA8a` 泛型 `ok` 与 `GA8b` 直接 `known:D76`，共 50 格）与 [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp)（328 格）；
   - 同步更新 11 项台账待验收状态：`docs/ledger/compiler.md`（`D190`、`D477`、`D478`、`D521`、`D522`、`D526`、`D528`、`D529`、`D530`、`D531`）与 `docs/ledger/spec_gap_ledger.md`（`G-66`）。

### 6.2 失败关闭（FC-1..FC-10）落点清单

| 编号 | 落点（`file:line`） | 防线说明 |
| :-: | :--- | :--- |
| FC-1 | `sema/impl_providers.ts:1118,1159,1259,1359,1441`；`fv/adt.ts:1497` | 执行侧（`selectImpl`/`selectOperator`/`providerOf`/`typeTreeContainsUserEq`）按目标模式精确命中 `status === "reported"` 时返回 `reported` 失败关闭，不误伤无关实例；`assocIndexFromProviderTable` 默认跳过 `reported` |
| FC-2 | `sema/impl_providers.ts:183-192` | `inherentMethodCoversTraitImpl` 唯一私有定义，跨包 `pkg`/私有方法一律返回 `false`（P1） |
| FC-3 | `sema/impl_providers.ts:915-965`；`verify/decl_check/decl_rules.ts:650` | P2 三边界 (a) 拒 / (b) 沿用外部 `pub @operator("==")` 放 / (c) 外部 trait + 本地类型放，同 `impl` 单报 `E0513` |
| FC-4 | `frontend/blueprint_signature.ts:1002`；`sema/impl_providers.ts:1545` | P3 对外名义目标（别名展开后目标自身不含私有类型）提供 2 参 `==` 必报 `E0115`，不因 trait 实参私有豁免 |
| FC-5 | `sema/impl_providers.ts:819-833`；`verify/decl_check/decl_index.ts:742`；`backend/js/gen.ts:2553`；`backend/lower/mono.ts:779` | P4 固有覆盖带 `@operator` trait 时继承 trait 算符，检查器/C99/`jrt`（真实转发，零 `coverInh`）/`fv` 四方一致 |
| FC-6 | `sema/impl_providers.ts:798`；`backend/js/gen.ts:2610` | `D522` 无函数体 trait 方法在 trait 有默认体时不记 `own` 直落 `default`，无默认体时保留声明桩防误覆 |
| FC-7 | `sema/impl_providers.ts:971-1037`；`verify/decl_check/decl_index.ts:617` | 整包 `autoDeriveBlocked` 收录全部已装载模块（含隐藏 `impl` 与未导入模块），关 `D529`/`D530` |
| FC-8 | `resolve/stamp_package.ts:158-218`；`sema/const_eval.ts` | 按 `targetPtrBytes: 4 | 8` 独立结算缓存；结算期 `evalConstInt` 遇用户 `==` 失败关闭，破除循环依赖 |
| FC-9 | `verify/decl_check/decl_index.ts:670-706` | `reported` 抗级联分流：`bad_head`/`p2_e0513` 零入表；`e0115`/`malformed`/`parse` 保留检查视图 `memberCands`（及 `e0115`/`parse` 保留 `assocCands`、`parse` 保留 `memberAll`），零污染 `autoDeriveBlocked` 与执行视图；`Hash`/`Ord` 经 `explicitEqFor(..., true)` 零新增级联 |
| FC-10 | `compiler/tools/lower_import_guard.ts`（规则 10） | TS AST 扫描全仓 `src/**` + `runtime/**`，锁死覆盖判定函数仅存 `src/sema/impl_providers.ts` 单点 |

### 6.3 本分支提交记录

- `18e0e0f50` `[agy-code] feat(spec+compiler): 落地统一只读提供者解析表 ImplProviderTable 与五层同批切换（P1–P4 + 11 台账闭环）`
- `0973efd90` `[agy-code] fix(sema): 修复 reported(e0115/parse) 抗级联与固有声明桩槽位消除 impact_scan 8 处偏移`
- `8139e676f` `[agy-code] fix(js): 包模式 jrt 复用 ensurePackageImplProvidersForFiles 覆盖 jenny_test 段局部 impl`
- `08965a990` `[agy-code] fix(sema): decl_index 优先绑定当前检查单元内同构 FnDecl 对象保持 CallInst.fn 与 fv/c99 身份一致`（**`verify` 验证通过并由主控入账的最终代码提交**）
- `d6344420d` `[agy-code] fix(js): rt.defineAssoc / rt.dictOfAssoc 统一使用稳定 traitDeclKey 对齐 D526`
- （本提交）文档与台账收口（仅改 `docs/log/`、`docs/handoff/`、`docs/ledger/`，零代码变更以复用 `verify` 入账结果）

### 6.4 验证实测（全部基于提交态 `08965a990`）

1. **主控自检 `node tools/orchestrator.ts verify`（提交 `08965a990`，耗时 1030.1s，退出码 0，已由主控入账）**：
   - `preflight`：通过（跳过第 2 项三件套闭环留待 PREFLIGHT 核对）；
   - `impact_scan`（第 6 项）：**PASS**，唯一变化为 `impact-predict` 已预测的 `docs/tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn`（预测外 0 处）；
   - `patch_census`（第 8 项，当前树 vs `develop` 合计）：`S=108 F=45 T=7 R=212(-1) W=171(-2) K=41(+1) G=13`（`R -1`、`W -2` 来自删迁 `impl_pat.ts` 与清理旧补丁；`K +1` 为 `backend/js/gen.ts` 以单个只读语义句柄 `private providerTable: ImplProviderTable | null = null` 替换旧可变数组 `inherentMethodEntries`，仅在 `generate()` 入口赋值一次，零跨调用侧信道状态）；
   - `regress.ts`：**52 / 52 全通过**（其中 E16 `spec_corpus` **3672 条：run 3650/3650、gap 18、known 4，覆盖 137/137 码**；E43 `lower_import_guard` 扫描 190 文件、0 违规、白名单 1 项、规则自检 **52/52**；E49 `c99_abi_lower_tests` **28/28**；E50 `c99_diff` clang `91+4` + GCC 通过；E51 `fv` 纯 Node **30/30**；E52 `fv` Z3 **75/75**）；
   - `regress.ts --catalog`：**一致**（314/314）。
2. **新种子 Fuzz（批次隔离登记表 `docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/fuzz_seeds.json`，种子 `190116000`，`phase: "IMPLEMENTING"`）**：
   - `cd compiler && node tools/fuzz.ts --n 3000 --seed 190116000 --show 0`：**0 健全性缺陷（0 内存 / 0 类型）**、**0 审计缺陷**、**0 R5b 不可达**（语料种子 3176；变异体 2004 / 跳过 996；接受 290 / 拒绝 1714；参考执行累计 515371 步）。
3. **专项探针与复现包全量实测**：
   - [`docs/tests/2026-12-19_impl_provider_table_probes/cases.jnp`](../../tests/2026-12-19_impl_provider_table_probes/cases.jnp)：**50 / 50 通过，待验侧不符 0**（`GA8` 拆分为 `GA8a` `ok` 与 `GA8b` `known:D76`，仅 `D76` 既有直接调用项 `GA1`/`GA7`/`GA8b`/`GA9` 记 `known:D76`）；
   - [`docs/tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn`](../../tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn)：`jenny check` 稳定报 **1 条 `E0513_ORPHAN_IMPL`**（1 错误，0 警告）；
   - [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp)：**328 / 328 通过，待验侧不符 0**；
   - `node tools/formal_check.ts`：X1–X6 全部 PASS（Lean 12 文件 0 sorry、226 定理、向量字节一致、TLA+ 0 违规 + 14/14 变异击杀）。
4. **G4 撤回变异自证（全部在 `git archive 08965a990` 独立导出副本上执行，12 / 12 击杀）**：

| 变异编号 | 撤回目标 | 击杀用例 | 结果 |
| :--- | :--- | :--- | :-: |
| `M1_P1` | `impl_providers.ts` 放开跨包 `pkg` 固有覆盖 trait | `spec_corpus --only E0511`（`E0511-P5` 多 `E0511`） | ✅ KILLED |
| `M2_P2` | `impl_providers.ts` 禁用 `introducesNewOpEq` P2 `E0513` | `impl_provider_table_tests.ts` #1（边界 (a) 缺 `E0513`） | ✅ KILLED |
| `M3_P3` | `blueprint_signature.ts` 禁用 `implDeclProvidesOpEq` 对外目标 `E0115` | `spec_corpus --only E0115`（`E0115-N25` 缺 `E0115`） | ✅ KILLED |
| `M4_P4` | `impl_providers.ts` 固有覆盖槽位退回 `ownOperatorOf`（不继承 trait `@operator`） | `impl_provider_table_tests.ts` #1/#2（边界 (a) 与 P4 算符失败） | ✅ KILLED |
| `M5_D522` | `impl_providers.ts` 无体 trait 方法仍记 `own` 不落 `default` | `impl_provider_table_tests.ts` #7（`d522` `jrt` 报未定义方法 `rec.f`） | ✅ KILLED |
| `M6_exec_reported` | `impl_providers.ts` `selectOperator` 执行侧忽略 `reported` | `impl_provider_table_tests.ts` #3（`reported` 断言失败） | ✅ KILLED |
| `M7_D530_hidden_autoDerive` | `impl_providers.ts` `autoDeriveBlocked` 跳过 `hidden` 条目（原标 `M7_D529`，首轮验收指出实锁 `D530`；真正锁 `D529`“只收已导入模块”的 `R3_D529_imported_only` 见 §7.3） | `canonical_module_tests.ts` #34（`W<K>` IT-8 断言失败） | ✅ KILLED |
| `M8a_L1_checker` | 层 1 检查器 `decl_index.ts` 跳过 `providerTable` 固有覆盖算符登记 | `impl_provider_table_tests.ts` #2（P4 静态检查失败） | ✅ KILLED |
| `M8b_L2_effect` | 层 2 效果推导 `effect_inferencer.ts` 跳过 `providerTable` 槽位织入 | `canonical_module_tests.ts` #27/#32（跨包效果传播失败） | ✅ KILLED |
| `M8c_L3_c99` | 层 3 C99 `mono.ts` 跳过 `providerTable` 固有覆盖与 `selectOperator` 消费 | `impl_provider_table_tests.ts` #2（抛 `C99CodegenError`） | ✅ KILLED |
| `M8d_L4_jrt` | 层 4 `jrt` `gen.ts` 跳过 `providerTable` `inherent` 转发函数发射 | `impl_provider_table_tests.ts` #2（`jrt` 返回值 0 ≠ 1） | ✅ KILLED |
| `M8e_L5_fv` | 层 5 `fv` `adt.ts` `typeHasConservativeUserEq` 绕过 `providerTable` | `impl_provider_table_tests.ts` #3（`fv` 遇 `reported Eq` 未失败关闭） | ✅ KILLED |

### 6.5 未做 / 交接

- 按交接单范围边界，未触碰 `R2b`、`R2c`、`sigCompat` 既有缺陷（`D523`/`D527`/`D223`/`D518`）、`D76`（下游直接调用依赖 `pkg` 成员）、`library/**`、`formal/**`、`docs/design/archive/**` 与全局 `docs/tests/fuzz_seeds.json`；
- 已交付独立验收（`ACCEPTING`）。

---

## 7. 返工记录（2026-12-19，`agy-code`，针对首轮验收报告 `2026-12-19_front_r2p_impl_provider_table_acceptance.md`）

### 7.1 四项必改落地（全部为根本解决，零临时补丁）

1. **必改一（健全性，`fv` 同头嵌套泛型去重键）**：
   - 在 `compiler/src/sema/impl_providers.ts` 新增 `serializeStableTypeKey(t, aliases)`，递归序列化完整类型头与全部类型实参（含 `TypeName`、`TypeNullable`、`TypeTuple`、`TypeArray`、`TypeSlice`、`TypeRef`、`TypeConstArg`），替换 `typeTreeContainsUserEq` 中仅取“类型头 + 实参个数”的窄去重键（同步补齐 `TypeArray` 在 `replaceSelfInTypeExpr` 与 `typeTreeContainsUserEq` 中的递归分支）；
   - 常驻锁双处落地：`compiler/tests/sema/impl_provider_table_tests.ts` #8（`lowerProgramToVir` 锁定 `f1`–`f4` 全报 `FV_UNSUPPORTED_CONSTRUCT`、`f5` 正常进入证明，且 `jrt` 执行 `main` 触发 `CONTRACT_VIOLATION`）与 `compiler/tests/fv/z3_soundness_tests.ts` 第 76 项（Z3 实跑锁定 `f1`–`f4` 均为 `unsupported`/`FV_UNSUPPORTED_CONSTRUCT`，`f5` `Box<Box<i64>>` 实证 `verified`）。
2. **必改二（无体声明桩按 `IT-4` 回落 ② 固有 → ③ 默认）**：
   - `compiler/src/sema/impl_providers.ts` Pass 2 将 ② 固有覆盖守卫由 `written === undefined` 放宽为 `(written === undefined || written.body === null)`：当 trait 有默认体（`tm.body !== null || isBuiltinDef`）时，无体声明桩先在 ① 放行、依次回落 ② 固有方法 → ③ 默认体；当 trait 无默认体（`H34`/`C09a`）时仍在 ① 收口为 `own`，与 `H31`/`H33` 完全隔离，维持现状等 `G-67` 裁定；
   - 同批对齐检查、借用、效果、`jrt` 消费点：`decl_rules.ts#checkTraitImpl` 优先检查 `ownWithBody ?? inherentCand ?? ownStub`；`borrow_cfg/build.ts` 与 `effect_inferencer.ts` 跳过已结算为 `inherent`/`default` 的无体声明桩，仅消费真实提供者；`gen.ts` 跳过已结算为 `inherent`/`default` 的无体桩发射 `Unrunnable`；
   - 在 `compiler/tests/sema/impl_provider_table_tests.ts` #9 新增常驻锁：覆盖 `H31`（私有固有，双端得 5、直检 `bx.jn` 零错）、`H33`（公开固有，双端得 5、直检 `bx.jn` 零错）、效果同口径（固有方法做 `IO` 时 `invariant` 报 `E0801`）、借用同口径（固有方法返回 `self` 视图时局部返回报 `E0207`），并锁定 `H34`（无默认体）维持 `E0104`+`E0317`。
3. **必改三（`D529` 常驻测试与真实 `X1` 撤回变异）**：
   - 在 `compiler/tests/sema/impl_provider_table_tests.ts` #10 新增常驻锁：依赖包未导入配对模块 `c3` 写 `impl Eq for W<K>`，下游仅导入 `bx.{W}`，直比 `W<i64> == W<i64>` 报 `E0339`、聚合分量 `struct Outer { w: W<i64> }` 比较报 `E0339`，无关类型 `Other<i64>` 零诊断且双端通过；
   - 已更正 §6.4 `M7` 说明（明确首轮 `M7` 实锁 `D530`，真实锁 `D529` 的“只收已导入模块”变异见 §7.3 `R3_D529_imported_only`）并同步更新 `impl_provider_table_tests.ts` 文件头注释。
4. **必改四（换入口文件确定性测试）**：
   - 在 `compiler/tests/sema/impl_provider_table_tests.ts` #6 补齐四模块包分别从 `a.jn`/`b.jn`/`c.jn`/`d.jn` 四入口装载结算的确定性锁，断言全部共有 `ImplKey` 的 `ImplEntry` 与 `autoDeriveBlocked` 逐键完全一致。

### 7.2 返工提交记录

- `b831c8a97` `[agy-code] fix(sema+fv): 返工修复 typeTreeContainsUserEq 全实参去重、无体桩回落固有与 D529/换入口常驻锁`
- `f9889012b` `[agy-code] test(fv): 修正 Z3 嵌套泛型 Eq 健全性锁的函数级 errors 断言字段`（**返工轮 `verify` 验证通过并由主控入账的最终代码提交**）
- （本提交）返工文档与台账轨迹收口（仅改 `docs/`，零代码变更以复用 `verify` 入账结果）

### 7.3 返工验证实测（全部基于提交态 `f9889012b`）

1. **主控自检 `node tools/orchestrator.ts verify`（提交 `f9889012b`，耗时 723.1s，退出码 0，已由主控入账）**：
   - `preflight`：通过；`impact_scan`：**PASS**（唯一变化 `fv_h2/app/h2.jn`，预测外 0 处）；
   - `patch_census`（vs `develop` 合计）：`S=108 F=45 T=7 R=212(-1) W=171(-2) K=41(+1) G=13`；
   - `regress.ts`：**52 / 52 全通过**（含 E16 `spec_corpus` 3650/3650、E43 52/52、E49 28/28、E50 clang 91+4 + GCC、E51 30/30、E52 Z3 **76 / 76**）；
   - `regress.ts --catalog`：**一致**。
2. **验收线指定复跑命令**：
   - `node docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/run_fv.mjs compiler`：**PASS**（`f1=不支持 f2=不支持 f3=不支持 f4=不支持 f5=证毕 | jrt main CONTRACT_VIOLATION`）；
   - `node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --file=$PWD/docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/cases.jnp`：**合计 51 格，待验侧不符 0**（41 通过、`H31`/`H33` 转绿，10 格 `known` 含 `H34` `G-67` 及基线 `D501`/`D532`/`D533`）；
   - `cd compiler && node tests/sema/impl_provider_table_tests.ts`：**10 / 10 通过**。
3. **返工撤回变异自证（在 `git archive f9889012b` 独立导出副本上执行，3 / 3 击杀）**：

| 变异编号 | 撤回目标 | 击杀用例 | 结果 |
| :--- | :--- | :--- | :-: |
| `R1_fv_dedup_key` | `impl_providers.ts#typeTreeContainsUserEq` 去重键改回“类型头 + 实参个数” | `impl_provider_table_tests.ts` #8（`f1` 含同头嵌套用户 `==` 分量必须失败关闭） | ✅ KILLED |
| `R2_stub_inherent` | `impl_providers.ts` Pass 2 撤回无体桩回落 ② 固有（改回 `written === undefined`） | `impl_provider_table_tests.ts` #9（`H31` 直检 `bx.jn` 报 `E0317` 失败） | ✅ KILLED |
| `R3_D529_imported_only` | `decl_index.ts` `autoDeriveBlocked` 改为仅收集当前 `files` 可见/已导入模块（真正 `X1` 变异） | `impl_provider_table_tests.ts` #10（`D529` 直比 `W<i64>` 缺 `E0339`） | ✅ KILLED |

---

## 需留意事项（告知）

1. **`fv/unit_tests.ts` 第 13 项已随 P4 同步更新**：原断言锁的是 `D477` 裁定前的旧分歧（检查器视图 `false`、`fv` 保守视图 `true`）；P4 拍板选 A 后两视图统一为 `true`，已同步更新断言锁定一致性。
2. **`impact_scan` 唯一变化为已预测的 `fv_h2/app/h2.jn`**：基准 `develop` 为 0 错（`D528` 漏洞复现），落地 P2 后稳定报 `E0513`，`impact_scan` 预测外 0 处。
3. **`reported` 抗级联与固有声明桩边界**：为避免对带文件级 `parseDiags`（如 `domains.jni` `@builtin` `E0112`、`archive/v2.0_std/spin/*.jni` `E0105`）或配对失配（`H04_pair` `E0115`、`h03_solo_pair` `E0114`）的既有文件引入新级联错误，`decl_index.ts` 对 `e0115`/`malformed`/`parse` 保留检查视图自身方法签名与 `assocCands`（及 `parse` 的 `memberAll`），且固有声明桩在 `ImplProviderTable` 记为 `own` 但无体非纯蓝图桩绝不进入 `okInherentsByMethod`；全部 `reported` 条目在 `autoDeriveBlocked` 与执行/`fv` 视图中严格保持失败关闭。
4. **探针期望按 P1–P4 / `D529` 同步与 `GA8` 拆分**：`2026-12-19_impl_provider_table_probes/cases.jnp` 已按核对补充 #2 将 `GA8` 拆为 `GA8a`（泛型 `ok`）与 `GA8b`（直接 `known:D76`），50 格全绿；`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp` 中 `V16`（`D529` → `E0339`）与 `V22`/`V23`/`V24`（P2 → `E0513`）已更新为拍板后期望，328 格全绿。
5. **`E43` 白名单净减与第 10 条上线**：退役 `BACKEND_JS_WHITELIST` 第 2 项（现余 1 项），新增第 10 条 TS AST 守卫锁死覆盖判定单源（52/52 自检全通过）；`patch_census` 合计 `R -1 / W -2 / K +1`（`gen.ts` 单只读句柄替换旧可变数组）。
6. **范围外保留项**：`D76`（下游直接调用 `pkg` 成员）、`sigCompat` 相关项（`D523`/`D527`/`D223`/`D518`），以及首轮验收新登记的 `G-67`（`H34` trait 无默认体无体声明桩规范矛盾，已独立隔离维持现状）和基线既有 `D501`/`D532`/`D533` 均按交接单与验收报告边界留待后续独立单处理。

---

## 流程摩擦

无。
