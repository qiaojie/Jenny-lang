# 任务日志：T-20261125-d247-d248-trait-flow-origin

- **Agent**：`agy-code`
- **状态**：🚧 进行中（第 0 步完成，待核对）
- **来源**：[`docs/handoff/T-20261125-d247-d248-trait-flow-origin.md`](../../handoff/T-20261125-d247-d248-trait-flow-origin.md)
- **分支和起点**：`orch/T-20261125-d247-d248-trait-flow-origin`，基线提交 `5c2ac15b`（对照基准 `origin/develop` `60697b92`，含 `S2.3-1d`）
- **目标**：根本修复台账 **`D247`**（trait 默认方法体视图来源丢失 / 静态 `viaDefault` 复用默认方法体 `FlowImpl`）与 **`D248`**（关联类型投影 `T.Item` / `Self.Item` 返回视图来源丢失），两项均为健全性 Major。

---

## 1. 基线实测与复现探针核对

在基线 `5c2ac15b` 上逐项实测（工作区零改动）：

| 检查项 | 命令 | 基线实测结果 |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `cd compiler && npm run typecheck` | `0` 错误（exit=0） |
| 模块级状态守卫 | `cd compiler && node tools/state_guard.ts` | 规则自检 22/22 通过；扫描 14 项模块级状态，登记 14 项（复位 11、豁免 3），一致 |
| 补丁指标基线 | `python3 docs/tests/patch_census.py compiler` | 总计 `S=51, F=21, T=6, R=282, W=104, K=36, G=9` |
| `D247` 复现探针（`check`） | `node compiler/src/jenny.ts check docs/tests/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn` | `exit=0`（0 诊断，与 `README.md` 一致） |
| `D247` 复现探针（`run`） | `node compiler/src/jenny.ts run --unchecked --fn f docs/tests/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn` | `exit=1`，运行期 `[UAF] 字符串缓冲已释放` |
| `D248` 复现探针组 | `node docs/tests/2026-11-24_d236_acceptance_probes/run_probes.mjs . --only=H2` | **8/10 符合**；`H20`/`H22`～`H25`/`H27`～`H29` 均 OK；`H21_assoc_proj_ret_gen`（`check exit=0`，`run` 报 `UAF`）与 `H26_assoc_proj_named_outer`（`check exit=0`，`run` 报 `UAF`）均 100% 复现 `D248` |

---

## 2. 台账扫描

- **检索目录**：`docs/ledger/`
- **检索命令 / 正则**：`grep -rnE '默认方法|viaDefault|关联类型|投影|Self|FlowContract|isView|retMayBeView' docs/ledger/`

| 文件 | 条目 | 现行状态 | 与本单关系 | 处置结论 |
| :--- | :--- | :--- | :--- | :--- |
| `docs/ledger/compiler.md` | `D33` | 已验收关闭 | 旧期 `isView` / 容器视图检查 | **不相关**（已关闭） |
| `docs/ledger/compiler.md` | `D63` | 已验收关闭 | 旧期 `FlowContract` / `FlowImpl` 签名同步 | **不相关**（已关闭） |
| `docs/ledger/compiler.md` | `D176` | 已验收关闭 | 旧期 `Self` 在 `impl` 块内解析 | **不相关**（已关闭） |
| `docs/ledger/compiler.md` | `D185`、`D186` | 已验收关闭 | 旧期 `impl` 签名 / `Self` 替换 | **不相关**（已关闭） |
| `docs/ledger/compiler.md` | `D192` | 已验收关闭 | 旧期关联类型解析 | **不相关**（已关闭） |
| `docs/ledger/compiler.md` | `D222` | 已验收关闭 | `checkTraitImpl` 校验 `AssocTypeDecl.bounds` | **不相关**（已关闭；本单复用其已验证的关联类型约束真值） |
| `docs/ledger/compiler.md` | `D236` | 已验收关闭 | `FlowContract` 唯一真值 `flowContractEdges`；本单复用其架构并补足 `Self` / 投影 | **前置已闭环**（背景参考） |
| `docs/ledger/compiler.md` | **`D247`** | 开放（Major） | `TraitDecl` 默认方法体 `Self` 丢失 + 静态 `viaDefault` 回退 `FlowContract` | **本单处理** |
| `docs/ledger/compiler.md` | **`D248`** | 开放（Major） | 关联类型投影 `T.Item` / `Self.Item` 返回视图来源丢失 | **本单处理** |
| `docs/ledger/compiler.md` | `D249` | 开放（Minor） | 泛型 trait 形参与调用方形参同名误报 `E0345`（`decl_check` 签名代入作用域遮蔽） | **不相关**（按交接单明确排除，根因独立） |
| `docs/ledger/spec_gap_ledger.md` | `G-16`、`G-27`、`G-32` | 均已回填/已验收 | 历史规范条文补齐记录 | **不相关**（背景参考） |

**本轮扫描新登记的既有范围外问题（不同根因，不扩大本单范围）：**
- **`D254`**（Minor，误拒）：多层关联类型投影值上调用关联类型约束所赋予的 trait 方法报 `E0348`（如 `val it: T.It = t.make_it(); return it.next()`）。根因在 `decl_check/call_sig.ts` 未将 `AssocTypeDecl.bounds` 纳入投影接收者的方法查找表，与本单视图来源/归一化根因独立。
- **`D255`**（Minor，误拒/诊断失真）：`verify/predicates.ts` 的 `isView` 等三态谓词（`:338-356`）对抽象关联类型投影 `T.Item` 经 `nomName(t)` 截为末段 `"Item"` 后落入 `foldNamed`，当同模块恰有同名 `struct Item { s: str }` 时，`struct S<T: Gt> { b: heap T.Item }`（其中 `type Item: Boxable`）被误报 `E0203`（实测基线确认）；另 `decl_check/type_utils.ts#showType` / `typeHeadName` 将投影 `A.Out` 渲染为末段 `Out`。根因在 K-2 谓词全表与诊断格式化层，与 `D247`/`D248` 视图来源跟踪独立。

---

## 3. 根因分别定位（`D247` 与 `D248`）

### 3.1 `D247`：trait 默认方法体视图来源丢失 + `viaDefault` 回退 `FlowContract`

违背规范：`core/03 §3.3a`（K1-I0：`Place(self)` 不得经 `mut` 去向逃逸）、`core/03 §3.6` 第 2 行（静态解析到 trait 未覆盖默认方法时复用默认方法体的 `FlowImpl`；默认方法体内调另一 trait 方法按 `FlowContract` 计算，因具体 `impl` 可覆盖该被调方法）、`core/03 §3.7`（`Self` 视为抽象类型形参）。

在基线 `5c2ac15b` 上逐条实测核对台账线索并补全遗漏触点，共 **3 个子根因**：

1. **子根因 `D247-A`：`verify/borrow_cfg/build.ts:1421-1425`（`TraitDecl` 第 2 遍 `pushFn` 未按抽象 `Self` 建模）**
   - 现状：第 1 遍 `registerSig`（`:1379`）已把 trait 方法签名的 `self` 注册为哨兵 `{ kind: "name", name: "Self", args: [] }`；但第 2 遍 `pushFn`（`:1423`）却把 `selfTy` 传成了 `{ kind: "name", name: U(file, item.name), args: [] }`（trait 名 `BadDef`），且未把 `"Self"` 写入 `BcFn.typeParams` 与 `BcFn.typeParamBounds["Self"]`（对照 `decl_check/decl_rules.ts:673` 已通过 `expandTraitSelfBounds` 给 `Self` 写入本 trait 与标记超 trait 闭包）。
   - 基线实测后果：在 `BadDef.leak` 检查期间（`ownership_checker.ts:785-813`）：
     - `curTypeParams` / `viewParams` 均不含 `"Self"`；`self.ty = BadDef`（非视图、非 `typeParams`）；
     - `legalRet` 缺失 `in:self` 与 `place:self`，`self.origin = ∅`；
     - `decl_check` 留在 `self` 表达式上的注解类型是 `TypeName(["Self"])`，故 `self.get()` 进入 `borrow_cfg/types.ts:983` `builtinSig` 时查 `env.typeParamBounds("Self") === undefined`，直接返回 `null`！`callApply` 跳过 `FlowContract`，`self.get()` 的来源集合为空 `∅`；
     - 实测打印 `BadDef.leak` 的 `FlowImpl` 为空（`ret: [], dests: {}`），因此 `dst.s = self.get()` 零诊断放行，运行期发生 `[UAF]`。
   - 关键细节确认：若默认方法 `leak` 调用同 trait 的另一**默认方法** `self.mid()`（即使 `mid` 默认体返回静态字面量 `"static"`），由于具体 `impl` 可覆盖 `mid` 为返回 `self.buf.as_str()`，在 `leak` 体内对 `self: Self` 调 `selectMethodSig(model, Self, "mid")` 恒返 `null`，`calleeKey` 返回 `"Self.mid"`（不在 `this.impls` 中），从而**天然按 `FlowContract(Tr.mid)`（产出 `place:self`）处理**，符合 `core/03 §3.6` 第 2 行，杜绝覆写后的 UAF。

2. **子根因 `D247-B`：`verify/ownership_checker.ts:2745-2746`（静态解析命中 `viaDefault` 时 `calleeKey` 查错键）**
   - 现状：`selectMethodSig` 在 `ms.viaDefault === true` 时返回的是合成的 `implId = "${traitUniqueName}|${target}"`（如 `Tr|OwnedBuf`），`calleeKey` 直接拼成 `"Tr|OwnedBuf#tag"`；但默认方法体的 `FlowImpl` 是以 `"${traitUniqueName}.${member}"`（如 `"Tr.tag"`）存进 `this.impls` 的，必然命不中而回退 `FlowContract`。
   - 基线实测后果：安全默认方法 `fn tag(self) -> str { return "ok" }` 被 `(OwnedBuf { ... }).tag()` 静态调用，或 `fn keep_first(self, other: Self) -> str { return self.get() }` 传临时 `other`，均因回退 `FlowContract` 被保守误拒报 `E0207`。
   - **关键次序依赖**：必须先修复 `D247-A`（保证 `Tr.m` 的 `FlowImpl` 正确包含 `place:self` / `in:self`）再切换 `D247-B`；若顺序反了，原本靠回退 `FlowContract` 误打误撞拦住的 `fn ret_get(self) -> str { return self.get() }` 静态临时调用会从报 `E0207` 退化为静默 UAF！

3. **子根因 `D247-C`：`sema/check.ts:116-157`（配对 `.jni` 中 `pub trait` 默认方法体既未检 K1-I0 也未收集 `FlowImpl`）**
   - 现状：`checkModuleReport` 只对 `.jn` 主文件（`core`）和依赖 `.jn` 实现（`dep.implFile`）运行 `checkDeclRules` + `checkOwnership`；当 `pub trait` 及其默认方法体写在配对 `case.jni` 或依赖 `dep.jni` 中时，`.jni` 仅进入 `allExternalDecls` 供注册签名，其默认方法体从不进入 `buildBorrowCfg` 第 2 遍，导致：① 默认方法体违反 K1-I0 时检查 `.jn` 或 `.jni` 均零诊断（运行期 UAF）；② 安全默认方法在调用方找不到 `FlowImpl` 被 `FlowContract` 误拒 `E0207`。
   - 基线实测确认：`D247_self_paired_body_in_jni` 与 `D247_xmod_paired_dep_leak_bad/dep.jni` / `dep.jn` 在基线均 `exit=0`；`D247_self_paired_safe_tag_in_jni` 在基线误报 `E0207`。

### 3.2 `D248`：关联类型投影（`T.Item` / `Self.Item`）返回视图来源丢失

违背规范：`core/03 §3.6`（`FlowContract` 契约边覆盖“可能含视图，含 `Self`、类型形参、关联类型”的形参和返回类型）、`core/03 §3.3`（返回 / 绑定 / `mut` 去向视图来源追踪）、`next/01 §1.1` 第 3 条（`T.Item` / `Self.Item` 投影并在具体实例化处按 `impl` 绑定归一化）。

在基线 `5c2ac15b` 上逐条实测核对，共 **3 个子根因**：

1. **子根因 `D248-A`：`verify/borrow_cfg/build.ts:94-118`（`coreType` 丢失投影前缀，截为末段裸名）**
   - 现状：`coreType` 对 `TypeName` 无条件调用 `nomName(t)`，只取 `path` 末段：
     - 抽象投影 `T.Item` / `Self.Item` / `T.It.Item`（`declKey === undefined && path.length >= 2`）被截成 `{ kind: "name", name: "Item", args: [] }`，丢掉宿主根 `T` / `Self`，且与同模块声明的 `struct Item` / `type Item` 发生名字碰撞（基线实测：`struct Item { s: str }` 导致 `fn f<T: Gt>(t: T) -> heap T.Item`（即使 `type Item: Boxable`）误报 `E0203`）；
     - 具体泛型投影 `Foo<i64>.Item`（`declKey !== undefined && declSegs < path.length`）被 `unameOfKey` 截成 `"Foo"`，丢掉 `.Item`。
   - 架构契合点：`verify/type_names.ts:35` 生成的名义唯一名统一用 `·` 分隔路径（绝不含 ASCII `.`），哨兵名用 `<...>` 包裹，因此直接在 `CoreType` `kind: "name"` 的 `name` 中保留投影路径（`"T.Item"`、`"Self.Item"`、`"T.It.Item"`、`"Foo.Item"`）与全部名义唯一名天然不相交，**无需改动 `CoreType` 联合结构、无需改动 `FlowImpl` / `FlowSummaryFile` 公开格式**。

2. **子根因 `D248-B`：`verify/borrow_cfg/types.ts`（`isView` / `placeCanEscape` / `subst` / `flowContractEdges`）与 `verify/ownership_checker.ts` 未识别抽象关联类型投影**
   - 现状：
     - `borrow_cfg/types.ts:372` `isView` 只查 `typeParams.has(ty.name)`，对投影名一律落到末尾 `return false`；
     - `ownership_checker.ts` 内部 9 处视图判定（`isViewTy :758`、`paramBinding`、`checkFn :810`、`checkBind :1343`、`checkRetView :1848` 等）只传 `this.viewParams`，因此 `via_gt<T: Gt>(t: T) -> T.Item` 在 `checkRetView` 直接 `return`、不记录 `FlowImpl.ret`（实测 `FlowImpl(via_gt) = { ret: [], dests: {} }`），`flowContractEdges` 的 `retMayBeView` 也判 `false`；
     - `placeCanEscape`（`types.ts:482`）只查 `typeParams.has(p.ty.name)`，未含 `T.Item` 只读形参；
     - `subst`（`types.ts:57-62`）不替换投影前缀（`Self.Item` 在 `Self -> T` 代换后仍是 `Self.Item`，而非 `T.Item`）；
     - 两个极易漏掉的边界：
       1. `T: Gt + NonView` 时 `T` 本身被排除出 `viewParams`，但 `T.Item` 仍可绑定为 `str`（`impl Gt for OwnedBuf { type Item = str }`），因此判定投影是否抽象须查 **`allTypeParams`（含 `NonView` 形参和 `Self`）**，不能只查 `viewParams`；
       2. `trait Gt { type Item: NonView }` 时，关联类型已显式排除视图（经单源 `expandAssocTypeBounds` + `boundsExcludeView`），此时 `T.Item` 应判为非视图，避免误拒 `fn put_nv<T: Gt>(t: T, mut dst: T.Item) { dst = t.get() }`。
     - 另 `ownership_checker.ts:2210` `isCompositeViewHolder` 排除了裸类型形参 `curTypeParams`，也须同步排除抽象关联类型投影，防止裸 `T.Item` 被误标复合只读 `!ro`。

3. **子根因 `D248-C`：`verify/decl_check/` 缺失投影代换与具体实现归一化（直接牵涉非视图实例化零误拒与 `E34` `skip_gate`）**
   - 基线实测暴露的连锁缺陷：
     - `decl_check/type_utils.ts` 的 `substSelf` 与 `substTypeParamsStatic` 只处理单段 `path.length === 1`，导致调用 `via_gt(Own { n: 42 })`（其中 `Own.Item = i64`）后，表达式注解 `CallExpr.ty` 仍停留在未代换的 `TypeName(["T", "Item"])`（甚至 `a.get()` 停留在 `Self.Out`）；
     - `decl_check/ctfe.ts#normalizeTy` 不按 `impl AssocTypeBinding` 归约 `Own.Item -> i64` / `Holder.Item -> str` / `Foo<i64>.Item -> str`；
     - `decl_check/compat.ts` 把未归约的 `T.Item` 交给 `unknownTypeName` 触发 **`capability` skip**（基线实测 `val x: i64 = via_gt(Own { n: 42 })` 触发 2 次 `capability` skip，正例入语料库必撞 `E34` 门禁！），而若同模块存在 `struct Item`，则会因 `nomName` 撞车直接报 `E0345: Item 不能进入 i64 位置`；
     - 在无显式类型标注的位置（如 `if true { val o = Own { n: 42 }; via_gt(o) } else { 0 }`），调用点若不把 `Own.Item` 归一化为 `i64`，`ownership_checker` 看到 `CallExpr.ty = T.Item`（可能为视图），无法区分 `Own`（非视图，应接受）与 `Holder`（视图，应拒 `E0202`）。
   - 修复依据：完全按 `next/01 §1.1` 第 3 条（交接单明文要求）在 `decl_check` 补齐 `assocCands` 索引 + `resolveAssocBinding` + `substSelf`/`substTypeParamsStatic` 投影头代换 + `normalizeTy` 具体投影归约 + `isRigidAssocProj` 完整路径比较。

---

## 4. 类型类别清点（编译器全部“可能含视图”判定入口）

按交接单要求，逐一清点编译器中所有判定“类型是否视图 / 可能含视图”的入口点及其对 `Self`、裸类型形参 `T`、关联类型投影 `T.Item` / `Self.Item` 的处理口径：

| 入口位置 | 用途 | `Self`（基线 → 设计） | 裸类型形参 `T`（基线 → 设计） | 抽象投影 `T.Item`/`Self.Item`（基线 → 设计） | `type Item: NonView`（基线 → 设计） | 统一方案 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `verify/borrow_cfg/types.ts:372` `isView(model, ty, scope)` | 所有权检查核心视图谓词 | 仅在 `viewParams` 含 `"Self"` 时真（`TraitDecl` 漏注入）→ **经 `ViewScope` 统一判定（`trait Tr: NonView` 自动排除）** | `viewParams.has(T)` → **同左（复用 `boundsExcludeView`）** | 恒 `false` → **查 `allTypeParams` 根 + `assocNonView` 排除表** | 未查 → **`false`（单源 `expandAssocTypeBounds` + `boundsExcludeView`）** | **单源 `ViewScope` + `abstractNameMayBeView`** |
| `verify/ownership_checker.ts:758` `isViewTy` 及内部 8 处 `isView(..., this.viewParams)`（`:763, :810, :1299, :1343, :1848, :1869, :2614, :2854`） | 形参绑定、`legalRet`、绑定初始化、`checkRetView`、闭包 `clLegal`、构造器视图检查 | 漏注入 `Self` → **统一改走 `this.isViewTy`** | `this.viewParams` → **统一改走 `this.isViewTy`** | 恒 `false` → **统一改走 `this.isViewTy`** | 未查 → **自动排除** | **9 处全部收口到 `this.isViewTy`** |
| `verify/ownership_checker.ts:804, :2930` `E0226` / `checkViewContainer`（`isView(..., EMPTY_PARAMS)`） | 具体视图容器禁用（`heap`/`gc`/`Vec` 等） | `false`（刻意，泛型定义处由 `decl_check` 报 `E0515`，防 P-33 双报）→ **保持不变** | `false`（刻意）→ **保持不变** | `false`（刻意；具体化后由 `normalizeTy` 变成 `str` 再拦截，且不再撞同模块 `struct Item`）→ **保持不变** | `false` → **保持不变** | 明确为“仅查具体视图”入口 |
| `verify/borrow_cfg/types.ts:482` `placeCanEscape(model, p, typeParams)` | 判断只读形参是否按地址可能派生 `Place(p)` | `TraitDecl` 缺 `"Self"` 判 `false` → **`typeParams` 含 `"Self"` 判 `true`** | `typeParams.has(T)` → **保持 `true`** | 恒 `false` → **`isAssocProjOf(name, typeParams)` 判 `true`** | 按地址只读形参非视图亦可派生投影地址，保守 `true`（仅在 `retMayBeView` 为真时产出边） | 复用 `isAssocProjOf` |
| `verify/borrow_cfg/types.ts:520` `flowContractEdges`（`retMayBeView` / `mutViewDests` / 形参入边） | `FlowContract` 唯一真值实现（`D236` 产物） | 依赖 `callerViewParams` → **构造 `ViewScope`（含 `traitKey` 补 `"Self"` 约束）** | `viewTp` → **经 `ViewScope`** | 恒 `false` → **经 `ViewScope` 判 `true`（受 `assocNonView` 精化）** | 未查 → **自动排除** | 与 `ownership_checker` 共用 `isView(..., scope)` |
| `verify/ownership_checker.ts:2210` `isCompositeViewHolder` | 区分复合含视图宿主（需标 `!ro`）与裸抽象视图 | `curTypeParams` 漏 `"Self"` → **含 `"Self"` 返回 `false`** | 返回 `false` → **保持** | 落入 `isView` 分支 → **增加 `isAssocProjOf` 排除返回 `false`** | 返回 `false` | 复用 `isAssocProjOf` |
| `verify/borrow_cfg/types.ts:460` `hasUnknown` | 未定型占位检查 | `false` | `false` | `false` | `false` | 无变化（投影不是 `unknown`） |
| `verify/predicates.ts:328` `isView`（及 `decl_check/bounds.ts:462, :494` `satisfiesTrait`） | K-2 静态谓词表与 `NonView` / `Boxable` / `ArenaStorable` 约束检查 | `bounds.ts:490` 已查 `tpBounds.get("Self")` | `predicates.ts:338` `isParam` → `DEF`/`NO` | `bounds.ts:494` 已查 `AssocTypeDecl.bounds`；但 `predicates.ts:356` 截为末段撞同名 `struct Item`（**已另登 `D255`**） | `bounds.ts:502` 已经 `expandAssocTypeBounds` 放行 | 本单不改 `predicates.ts`（`D255` 另案统一处理全部 8 个 K-2 谓词） |

---

## 5. 正交扫描（基线 `5c2ac15b` vs 导出副本原型实测）

为验证设计卡无盲区且零工作区污染，已用 `git archive HEAD` 在独立临时目录搭建原型副本并实跑全部 37 组正交探针（实测完毕已彻底删除临时目录，工作区保持 100% 干净）。

### 5.1 `D247` 正交矩阵（18 组）

| 探针 | 场景 | 规范预期（条款） | 基线 `5c2ac15b` 实测 | 原型实测 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D247_repro_case` | `docs/tests/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn` | 拒 `E0203`（core/03 §3.3a） | `exit=0`（运行 UAF） | `exit=1 E0203` | 预期修复 |
| `D247_req_to_mut_static` | 默认体 `dst = self.get()`，具体类型静态调 | 拒 `E0203`（core/03 §3.3a） | `exit=0` | `exit=1 E0203` | 预期修复 |
| `D247_req_to_ret_static` | 默认体 `return self.get()`，临时值静态调 | 拒 `E0207`（core/03 §3.6） | `exit=1 E0207`（仅靠回退契约） | `exit=1 E0207`（经 `FlowImpl`） | 保持且归因正确 |
| `D247_static_ret_default_ok` | 安全默认体 `return "ok"`，临时值静态调 | 接受（core/03 §3.6 第 2 行） | `exit=1 E0207`（误拒） | `exit=0 -` | 消除保守误拒 |
| `D247_req_to_mut_self` | 默认体 `fn leak(mut self) { self.set(self.get()) }` | 拒 `E0203`/`E0202` | `exit=1 E0106`（漏 `E0203`） | `exit=1 E0106,E0202,E0203` | 补齐 K1-I0 |
| `D247_req_via_local_to_mut` | 默认体经局部变量 `val tmp = self.get(); dst = tmp` | 拒 `E0203` | `exit=0` | `exit=1 E0203` | 预期修复 |
| `D247_def_to_def_override_uaf` | 默认体 `leak` 调另一默认体 `self.mid()`（默认返回 `"static"`），`impl` 覆写 `mid` 返回 `self.buf.as_str()` | 拒 `E0203`（core/03 §3.6：`leak` 内对 `self.mid()` 走 `FlowContract`） | `exit=0` | `exit=1 E0203` | 防覆写 UAF |
| `D247_gen_trait_mut_leak_gen_impl` | 泛型 trait `trait Tr<U>` + `impl<U> Tr<U> for Buf<U>` 默认体漏 | 拒 `E0203` | `exit=0` | `exit=1 E0203` | 预期修复（注：具体 `impl Tr<str>` 命中既有 `D223` `E0511`） |
| `D247_other_self_to_mut` | 默认体 `fn leak(self, other: Self, mut dst: str) { dst = other.get() }` | 拒 `E0203`（`place:other`） | `exit=0` | `exit=1 E0203` | 覆盖非 `self` 的 `Self` 形参 |
| `D247_other_self_to_ret` | 默认体 `fn pick(self, other: Self) -> str { return other.get() }`，传临时 `other` | 拒 `E0207` | `exit=1 E0207` | `exit=1 E0207` | 保持正确 |
| `D247_other_self_ret_first_ok` | 默认体 `fn keep_first(self, other: Self) -> str { return self.get() }`，传具名 `a` + 临时 `other` | 接受（`FlowImpl.ret` 仅含 `place:self`） | `exit=1 E0207`（回退契约误拒） | `exit=0 -` | 消除保守误拒 |
| `D247_xmod_tag_ok` | 跨模块调用安全默认体 `tag()` | 接受 | `exit=1 E0207` | `exit=0 -` | 跨模块 `FlowImpl` 传递正常 |
| `D247_xmod_alias_bad` | 跨模块调用返回 `self.get()` 的默认体传临时值 | 拒 `E0207` | `exit=1 E0207` | `exit=1 E0207` | 保持正确 |
| `D247_self_paired_body_in_jni` | 本模块配对 `.jni` 中 `pub trait` 默认体写 `mut dst = self.get()` | 拒 `E0203` | `exit=0`（运行 UAF） | `exit=1 E0203` | 补齐配对 `.jni` |
| `D247_self_paired_safe_tag_in_jni` | 本模块配对 `.jni` 中安全默认体 `tag()` 临时静态调 | 接受 | `exit=1 E0207` | `exit=0 -` | 补齐配对 `.jni` `FlowImpl` |
| `D247_paired_dep_jni_tag_ok` | 依赖模块配对 `dep.jni` 中安全默认体 `tag()` | 接受 | `exit=1 E0207` | `exit=0 -` | 补齐依赖 `.jni` `FlowImpl` |
| `D247_xmod_paired_dep_leak_bad` | 依赖模块 `dep.jni` 默认体 `dst = self.mid()`，分别检查 `dep.jni` 与 `dep.jn` | 均拒 `E0203` | `dep.jni`: `exit=0`；`dep.jn`: `exit=0` | `dep.jni`: `exit=1 E0203`；`dep.jn`: `exit=1 E0203` | 双入口均拦截 |
| `D247_supertrait_nonview_mut_leak` | `trait BadDef: NonView` 默认体 `dst = self.get()` | 拒 `E0203`（`self: Self` 仍可派生 `place:self`） | `exit=0` | `exit=1 E0203` | `NonView` 不屏蔽 `place:self` |
| `D247_default_ret_nonview_ok` | 默认体返回 `i64`（非视图） | 接受 | `exit=0` | `exit=0 -` | 零误报 |

### 5.2 `D248` 正交矩阵（19 组）

| 探针 | 场景 | 规范预期（条款） | 基线 `5c2ac15b` 实测 | 原型实测 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `H21_assoc_proj_ret_gen` | `via_gt(Holder { s: buf.as_str() })` 临时值返回 `T.Item` 后改 `buf` | 拒 `E0202, E0207` | `exit=0`（UAF） | `exit=1 E0202,E0207` | 预期修复 |
| `H26_assoc_proj_named_outer` | 内层块具名 `h` 经 `v = via_gt(h)` 出块后改 `buf` | 拒 `E0202, E0203` | `exit=0`（UAF） | `exit=1 E0202,E0203` | 预期修复 |
| `H20`/`H22`～`H25`/`H27`～`H29` | `run_probes.mjs --only=H2` 其余 8 条对照 | 全 OK | 8/8 OK | 8/8 OK（整组 **10/10**） | 零回归 |
| `D248_opt_proj_ret` | 返回 `T.Item?`（复合包装含投影） | 拒 `E0202, E0207` | `exit=0` | `exit=1 E0202,E0207` | 复合穿透生效 |
| `D248_slice_proj_ret` | 返回 `[]T.Item` | 拒 `E0202, E0207` | `exit=0` | `exit=1 E0202,E0207` | 复合穿透生效 |
| `D248_bx_proj_ret` | 返回 `Wrap<T.Item>`（泛型结构体含投影字段） | 拒 `E0202, E0207` | `exit=0` | `exit=1 E0202,E0207` | 泛型实参递归生效 |
| `D248_proj_mut_param_def` | `fn bad<T: Gt>(t: T, mut dst: T.Item) { dst = t.get() }` | 拒 `E0203`（`place:t` 禁入 `mut dst`） | `exit=0` | `exit=1 E0203` | `mut` 去向生效 |
| `D248_proj_mut_param_call` | 调用点经 `mut dst: str` 接收 `T.Item` 后改写源 | 拒 `E0202` | `exit=0` | `exit=1 E0202` | 调用点去向生效 |
| `D248_proj_inst_i64_ok` | `via_gt(Own { n: 42 })`（`Own.Item = i64`）含内层块/无标注/赋值 | **接受且 0 `capability` skip** | `exit=0`（但触发 **2 次 `capability` skip**） | `exit=0 -`（**0 skips**） | 归一化零误拒 + 过 E34 |
| `D248_if_tail_view_bad` | `if true { val h = Holder{...}; via_gt(h) } else { "x" }` 无标注块尾 | 拒 `E0202` | `exit=0` | `exit=1 E0202` | 块尾与调用点一致 |
| `D248_proj_ret_dest` | `fn f() -> str { val h = Holder{...}; return via_gt(h) }` | 拒 `E0207` | `exit=0` | `exit=1 E0207` | 局部变量返回逃逸拦截 |
| `D248_self_item_in_default` | trait 默认体 `fn dup(self) -> Self.Item { return self.get() }`，临时值调 | 拒 `E0202, E0207` | `exit=0` | `exit=1 E0202,E0207` | `D247`+`D248` 交叉闭环 |
| `D248_proj_inst_view_struct` | `impl Gt for Holder { type Item = ViewWrap }`（含 `str` 结构体） | 拒 `E0202, E0207` | `exit=0` | `exit=1 E0202,E0207` | 结构传染视图生效 |
| `D248_proj_inst_gc_struct` | `impl Gt for Holder { type Item = ViewWithGc }` | 拒 `E0202, E0207` | `exit=0` | `exit=1 E0202,E0207` | 生效 |
| `D248_concrete_proj_foo_i64` | 泛型宿主具体投影 `Foo<i64>.Item`（归一化为 `str`） | 接受（next/01 §1.1 第 3 条） | `exit=1 E0345`（截成 `Foo` 误拒） | `exit=0 -` | 修复具体泛型投影 |
| `D248_dyn_assoc_trait` | `dyn Gt`（Jenny 无 `dyn Tr<Item = ...>` 语法）调用 `get()` 进 `str` | 拒 `E0345`（`Self.Item` 与 `str` 不兼容） | `exit=1 E0345` | `exit=1 E0345` | 保持失败关闭 |
| `D248_proj_nonview_bound_ok` | `trait Gt { type Item: NonView }`，`fn put_nv<T: Gt>(t: T, mut dst: T.Item) { dst = t.get() }` | 接受（已声明 `NonView`） | `exit=0` | `exit=0 -` | 精准不误拒 |
| `D248_nonview_T_view_item_bad` | `fn f<T: Gt + NonView>(t: T) -> T.Item` 配 `impl Gt for OwnedBuf { type Item = str }` | 拒 `E0207`（`T` 非视图但 `T.Item` 可为视图） | `exit=0` | `exit=1 E0207` | `allTypeParams` 防漏 |
| `D248_struct_Item_collision_ok` | 同模块定义 `struct Item { x: i64 }` + `via_gt(Own { n: 42 })` | 接受 | `exit=1 E0345`（`Item` 撞车） | `exit=0 -` | 消除末段裸名碰撞 |
| `D248_new_heap_unboxed_assoc` | `trait Tk { type Out; fn get(self) -> Self.Out }`，`val x = new heap a.get()` | 拒 `E0515`（`A.Out` 无 `Boxable`） | 无 `E0515`（`Self.Out` 未代换） | `E0515` | 顺带闭合 `substSelf` 漏洞 |

---

## 6. 管线触点与平行状态核查（SOP §4.2 #2、#3）

- **涉及规范条款**（仅对照、不改现行规范）：`core/03 §3.3`、`§3.3a`（K1-I0）、`§3.6`（`FlowContract` 与静态 `viaDefault` 复用规则）、`§3.7`（`Self`）；`next/01 §1.1` 第 3 条（关联类型投影与调用点归一化）。
- **涉及编译器模块（共 9 文件）**：
  1. `compiler/src/verify/borrow_cfg/ir.ts`（`BcModule.assocNonView?: ReadonlySet<string>`）
  2. `compiler/src/verify/borrow_cfg/build.ts`（`TraitDecl` 默认体 `"Self"` 哨兵与 `expandTraitSelfBounds`；`coreType` 保留投影路径；填充 `assocNonView`）
  3. `compiler/src/verify/borrow_cfg/types.ts`（`subst` 投影根代换；单源 `ViewScope` / `isAssocProjOf` / `abstractNameMayBeView`；`isView` / `placeCanEscape` / `flowContractEdges` / `builtinSig` 透传 `traitKey`）
  4. `compiler/src/verify/ownership_checker.ts`（9 处视图判定统一收口 `this.isViewTy`；`isCompositeViewHolder` 排除投影；`calleeKey` 处理 `viaDefault`；`flowContractEdges` 传 `typeParamBounds` / `traitKey`）
  5. `compiler/src/sema/check.ts`（配对 `coreBps` 与依赖 `dep.bpFile` 中含默认方法体的 `TraitDecl` 走 `resolveModule` → `checkDeclRules`（`typedCore` 守卫）→ `checkOwnership`，跨文件诊断走既有 `paired` 通道，注入 `externalImpls`）
  6. `compiler/src/verify/decl_check/type_utils.ts`（`isAbstractAssocProj` / `isConcreteAssocProj` / `replaceProjHead`；`substSelf`、`substTypeParamsStatic` 支持投影头代换）
  7. `compiler/src/verify/decl_check/decl_index.ts`（`DeclIndex.assocCands` 与 `resolveAssocBinding`，复用既有 `matchPat`）
  8. `compiler/src/verify/decl_check/ctfe.ts`（`normalizeTy` 归一化具体投影 `ConcreteT.Item`）
  9. `compiler/src/verify/decl_check/context.ts` & `compat.ts`（`isRigidAssocProj`，抽象投影按完整路径比较、不落 `unknownTypeName` / `capability` skip）
- **生成物 / 语料 / 库**：
  - 生成物：**0** 改动（不增诊断码、不改文法、不改内建表）；
  - 标准库 `library/`：**0** 改动；
  - `CoreType` / `FlowImpl` / `FlowSummaryFile` 公开格式：**0** 改动；
  - `backend/js/gen.ts` / `jrt`：**0** 改动；
  - 语料：第 1 步在 `compiler/tests/spec_corpus/` 与 `compiler/tests/semantics/flow_summary_tests.ts` 新增正反例语料与单测。
- **平行状态表与模块级状态核查**：
  - 不新增任何模块级可变状态（`state_guard.ts` 14/14 不变，`E37` 通过）；
  - 不新增任何平行类型检查表：`assocNonView` 直接复用唯一约束展开入口 `expandAssocTypeBounds`（`E40` 0 绕过）+ 单源 `boundsExcludeView`；`assocCands` 是 `DeclIndex` 内与 `implConsts` 并列的单次声明索引项；`ViewScope` 把原先分散的 9 处 `isView(..., this.viewParams)` 收口为唯一单源判定。

---

## 7. 修复设计卡

### 7.1 改什么
1. **修复性质**：**根本解决**（0 临时措施、0 补丁指标增量，原型实测 `patch_census` 7 列全 `+0`）。
2. **`D247` 实施顺序（强制先后次序）**：
   - **Step A（先落 `FlowImpl` 建模）**：在 `borrow_cfg/build.ts` 中将 `TraitDecl` 第 2 遍 `pushFn` 的 `selfTy` 改为 `"Self"` 哨兵，向 `typeParams` 注入 `"Self"` 并向 `typeParamBounds["Self"]` 写入 `expandTraitSelfBounds(trKey, item, boundCtx)`；同时在 `sema/check.ts` 覆盖配对 `.jni`（本模块 `coreBps` 与依赖 `dep.bpFile`）的 `TraitDecl` 默认方法体定型、K1-I0 检查与 `FlowImpl` 收集。
   - **Step B（后切 `calleeKey`）**：在确认默认方法体 `FlowImpl` 已正确携带 `place:self` / `in:self` 后，在 `ownership_checker.ts#calleeKey` 将 `ms.ms.viaDefault === true` 的静态调用键由 `"${implId}#${name}"` 改为 `"${traitName}.${name}"`（取 `implId` 中 `"|"` 之前的 trait 唯一名），使安全默认方法不再被 `FlowContract` 误拒，且违例默认方法继续经真实 `FlowImpl` 精确报码。
3. **`D248` 实施要点**：
   - **`CoreType` 投影保真**：`borrow_cfg/build.ts#coreType` 保留 `T.Item` / `Self.Item` / `Concrete.Item` 完整投影路径，彻底消除与同模块 `struct Item` 的名字碰撞。
   - **单源 `ViewScope` 视图判定**：`borrow_cfg/types.ts` 新增 `ViewScope` 与 `isAssocProjOf`，统一 `isView`、`placeCanEscape`、`subst`、`flowContractEdges`；`ownership_checker.ts` 内部 9 处全部收口至 `this.isViewTy`（仅 `checkViewContainer` 与 `E0226` 保留 `EMPTY_PARAMS` 查具体视图）；通过 `BcModule.assocNonView`（单源 `expandAssocTypeBounds` + `boundsExcludeView`）精确排除已声明 `: NonView` 的关联类型，同时确保 `T: NonView + Gt` 下的无约束 `T.Item` 仍被保守视为可能含视图。
   - **调用点具体归一化**：在 `decl_check` 补齐 `assocCands` / `resolveAssocBinding`、`substSelf` / `substTypeParamsStatic` 投影头代换、`normalizeTy` 具体投影归约及 `isRigidAssocProj` 完整路径比较，保证 `via_gt(Own { n: 42 })` 归一为 `i64`、**零误拒且 0 次 `capability` skip（过 `E34`）**，而 `via_gt(Holder { ... })` 归一为 `str` 精确触发 `E0202`/`E0207`。

### 7.2 不改什么
- 不改 `CoreType` / `FlowImpl` / `FlowSummaryFile` 数据格式与序列化协议；
- 不改 `backend/js/gen.ts` 与 `jrt` 运行时；
- 不改现行规范文件、诊断码表、文法或生成物；
- 不处理台账 **`D249`**（泛型 trait 形参同名遮蔽 `E0345`，交接单明文排除）、**`D223`**（具体泛型 trait `impl Tr<str>` `E0511`）、**`D254`**（多层投影 `T.It` 接收者方法查找 `E0348`，不同根因已另登台账）、**`D255`**（`predicates.ts` 全部 K-2 谓词对投影的同名 `struct Item` 碰撞及 `showType` 末段展示，不同根因已另登台账）。

### 7.3 规模评估
- 涉及 9 个编译器源文件（均集中在 `verify/borrow_cfg/`、`verify/ownership_checker.ts`、`verify/decl_check/` 与 `sema/check.ts`），预计净改动约 180～220 行；无架构拆分必要，单单可一次闭环实施。

---

## 8. 失败关闭（FC）清单（按 AST 消费点系统清点）

### 8.1 `D247` 失败关闭清单

| 编号 | AST 消费点类别 | 消费位置与行为 | 失败关闭保证 |
| :--- | :--- | :--- | :--- |
| `FC-D247-1` | **声明位：`TraitDecl` 默认方法签名与体** | `borrow_cfg/build.ts` 第 2 遍 `pushFn` | `self` 一律绑定 `"Self"` 哨兵且注入 `typeParams` + `expandTraitSelfBounds`；即使 trait 标 `: NonView`，`placeCanEscape` 仍对 `Self` 只读形参产出 `place:self` |
| `FC-D247-2` | **表达式位：默认体内 `self.m()` / `other.m()` 调用** | `types.ts#builtinSig` + `ownership_checker.ts#calleeKey` + `callApply` | 无论被调是必需方法还是另一默认方法，`selectMethodSig(Self, m)` 恒为 `null`，`calleeKey` 恒不命中 `Tr.m` 的 `FlowImpl`，**强制走 `FlowContract(Tr.m)`**，防止具体 `impl` 覆写引入 UAF |
| `FC-D247-3` | **表达式位：静态 `viaDefault` 方法调用** | `ownership_checker.ts#calleeKey`（`ms.ms.viaDefault === true`） | 仅当 `implId` 含 `"|"` 且能在 `this.impls` 命中 `"${traitName}.${m}"` 时复用默认体 `FlowImpl`；若外部摘要缺失（如无 `.jn`/未解析），自动回退 `FlowContract`（失败关闭） |
| `FC-D247-4` | **语句位：默认体内赋值 / `mut` 实参 / `val` 传递** | `ownership_checker.ts#checkBind` / `checkAssign` / `checkCall` | 经 `val tmp = self.get(); dst = tmp`、直接 `dst.s = self.get()` 或传给 `mut` 实参时，`place:self` 均按 K1-I0 报 `E0203` |
| `FC-D247-5` | **语句位：默认体内 `return` / 块尾出口** | `ownership_checker.ts#checkRetView` | `self.get()` 产出 `place:self` ∈ `legalRet`，写入 `FlowImpl.ret`；局部/临时源不在 `legalRet` 中直接报 `E0207` |
| `FC-D247-6` | **模式解构与嵌套块 / 闭包位** | `ownership_checker.ts` `MatchExpr` / `IfExpr` / `ClosureExpr` | 默认体内 `if`/`match` 分支与闭包捕获均在含 `"Self"` 的 `ViewScope` 下求来源，不丢 `place:self` |
| `FC-D247-7` | **跨模块与配对 `.jni` 入口位** | `sema/check.ts` `dep.bpFile` 与 `coreBps` | 配对 `.jni` 中带默认方法体的 `TraitDecl` 必须跑 `resolveModule` → `checkDeclRules`（`typedCore` 守卫）→ `checkOwnership`；K1-I0 违例无论从 `.jni` 还是 `.jn` 检查均报错 |

### 8.2 `D248` 失败关闭清单

| 编号 | AST 消费点类别 | 消费位置与行为 | 失败关闭保证 |
| :--- | :--- | :--- | :--- |
| `FC-D248-1` | **类型表达式降低位** | `borrow_cfg/build.ts#coreType` | 抽象投影（`declKey === undefined && path.length >= 2`）与具体投影（`declSegs < path.length`）保留完整点分路径，**永不截成末段裸名**，杜绝与同模块同名 `struct`/`type` 撞车 |
| `FC-D248-2` | **表达式位：方法/泛型函数调用返回值** | `decl_check` `substSelf` / `substTypeParamsStatic` / `normalizeTy` + `ownership_checker` `callApply` | 抽象调用保留 `T.Item` / `Self.Item`（`retMayBeView = true`，除非 `assocNonView`）；具体调用归一化为实际绑定类型（`i64` 不误拒，`str`/视图结构体精确追踪来源） |
| `FC-D248-3` | **表达式位：复合包装（`T.Item?`、`[]T.Item`、`Wrap<T.Item>`、`[T.Item; N]`、元组）** | `types.ts#isView` 递归结构归纳 | `ViewScope` 贯穿可空、切片、数组、元组、结构体字段、枚举载荷与泛型实参，不因外层包装丢失投影视图属性 |
| `FC-D248-4` | **表达式位：`if` / `match` / 块尾表达式** | `ownership_checker.ts#checkBlock` / `originSet` | 无类型标注的 `if`/`match`/块尾产出 `via_gt(h)` 时，归一化后的视图类型触发块出借/逃逸检查（`E0202`/`E0203`） |
| `FC-D248-5` | **语句位：`val`/`var` 绑定与覆写赋值** | `ownership_checker.ts#checkBind` / `checkAssign` | 经 `this.isViewTy` 识别 `T.Item` / `Self.Item` 绑定并挂接 `Origin`；外层 `var` 接收内层块投影视图报 `E0203` |
| `FC-D248-6` | **语句位：`return` 出口** | `ownership_checker.ts#checkRetView` | 泛型函数 `-> T.Item` 或 trait 默认体 `-> Self.Item` 的 `return` 走 `this.isViewTy`，把 `place:t` / `in:t` 写入 `FlowImpl.ret`；局部/临时源报 `E0207` |
| `FC-D248-7` | **语句位：`mut` 形参去向写入** | `ownership_checker.ts#checkAssign` + `flowContractEdges` `mutViewDests` | `fn bad<T: Gt>(t: T, mut dst: T.Item) { dst = t.get() }` 定义处报 `E0203`；仅当 `AssocTypeDecl` 声明 `: NonView` 时豁免 |
| `FC-D248-8` | **模式解构位：`is` / `match` 枚举、可空与结构体解构** | `ownership_checker.ts` `checkBind`（模式绑定路径） + `types.ts#subst` | 解构 `Option<T.Item>` / `Wrap<T.Item>` 产出的投影字段绑定经 `this.isViewTy` 继承宿主 `Origin`；`subst` 正确替换 `Self.Item -> T.Item` |
| `FC-D248-9` | **类型兼容与 `E34` 门禁位** | `decl_check/context.ts` + `compat.ts`（`isRigidAssocProj`） | 抽象投影按完整路径精确比较（`T.Item == T.Item`，`T.Item != U.Item`，`T.Item != str`），既不触发 `capability` skip，也不误撞 `struct Item` |
| `FC-D248-10` | **下游分析位：`isCompositeViewHolder` 与引用构造器 `Boxable` 检查** | `ownership_checker.ts:2210` + `decl_check/bounds.ts:494` | 裸抽象投影 `T.Item` 不被误标 `!ro` 复合宿主；`substSelf` 把 `a.get()` 变为 `A.Out` 后，`new heap a.get()` 下游自动命中 `E0515`（不再静默放过） |

---

## 9. 探针维度与撤回变异计划（供第 1 步落地）

### 9.1 语料与单测维度
- **核心复现锁定**：`D247` 复现例（`E0203`）与 `D248` `H21`/`H26`（`E0202`/`E0207`/`E0203`）全部收入 `spec_corpus`（`E0202`/`E0203`/`E0207`）；
- **五维覆盖**：位置形状（`val`/`var`/字段/参数/临时/`if` 块尾）、调用形态（静态 `viaDefault`/泛型 `T: Tr`/trait 默认体内互调/`dyn` 边界）、类型包装（裸 `T.Item`/`Self.Item`/`T.Item?`/`[]T.Item`/`Wrap<T.Item>`/视图结构体/含 `gc` 视图结构体/具体泛型 `Foo<i64>.Item`）、约束组合（`trait Tr: NonView`、`type Item: NonView`、`T: Gt + NonView` 伴视图 `Item`）、同模块同名冲突（`struct Item`）与配对 `.jni` / 跨模块导入；
- **近邻正例**：安全默认体 `tag()`、`keep_first(self, other)` 传临时 `other`、`via_gt(Own { n: 42 })`（`Item = i64`，无标注/块尾/跨模块，且 `E34` 0 `capability` skip）、`type Item: NonView` 写 `mut dst: T.Item`；
- **同构对**：`H21`（泛型 `T: Gt`）vs `H27`（具体 `Holder` 静态调）；`D247` 同文件默认体 vs 配对 `.jni` 默认体 vs 跨模块依赖 `.jni` 默认体；
- **`flow_summary_tests.ts` 单测**：直接断言 `BadDef.leak` 的 `FlowImpl`、安全默认体 `Tr.tag` 的 `FlowImpl` 与静态 `viaDefault` 命中、`via_gt<T: Gt> -> T.Item` 的 `FlowImpl.ret = ["place:t"]`、`type Item: NonView` 的 `assocNonView` 排除。

### 9.2 撤回变异计划（每条独立分支 ≥ 1 刀，第 1 步导出副本逐刀验证全红）
- **M1（`D247-A` `Self` 哨兵与 `expandTraitSelfBounds`）**：在 `borrow_cfg/build.ts` 撤回 `TraitDecl` 的 `"Self"` 与 `traitSelfBounds` → `D247` 复现语料变红（漏报 `E0203`）；
- **M2（`D247-B` `calleeKey` `viaDefault` 分支）**：在 `ownership_checker.ts` 撤回 `ms.ms.viaDefault` 分支 → `D247` 安全默认体正例（`tag()` / `keep_first()`）变红（误报 `E0207`）；
- **M3（`D247-C` 配对 `.jni` 检查与 `FlowImpl` 注入）**：在 `sema/check.ts` 撤回 `coreBps` / `dep.bpFile` 默认方法体检查 → 配对 `.jni` 负例（漏 `E0203`）与正例（误 `E0207`）双双变红；
- **M4（`D248-A` `coreType` 投影保真）**：在 `borrow_cfg/build.ts` 撤回投影分支 → `H21`/`H26` 与 `struct Item` 碰撞正例变红；
- **M5（`D248-B` `ViewScope` 使用 `allTypeParams` 而非 `viewParams`）**：把 `abstractNameMayBeView` 里的 `allTp` 退化为 `viewParams` → `T: Gt + NonView` 配视图 `Item` 负例变红；
- **M6（`D248-B` `assocNonView` 精化）**：撤回 `assocNonView` 排除判断 → `type Item: NonView` 写 `mut dst: T.Item` 正例变红；
- **M7（`D248-B` `subst` 投影根替换）**：撤回 `types.ts#subst` 投影分支 → trait 默认体返回 `Self.Item` 的跨调负例变红；
- **M8（`D248-C` `decl_check` 归一化与 `isRigidAssocProj`）**：撤回 `normalizeTy` 投影归约或 `isRigidAssocProj` → `D248_proj_inst_i64_ok` / `D248_concrete_proj_foo_i64` / `E34` `skip_gate` 变红。

---

## 10. 影响面预判与原型门禁实测

### 10.1 导出副本全仓 `impact_scan` 实测（`5c2ac15b` 基准 vs 原型副本）
- 扫描文件：**4552** 个（可比 4552，内容不同 0），总耗时 114.0 秒；
- **相同**：**4549** 个；
- **新增拒绝**：**1** 个（精确命中 `D247` 复现例）：
  - `docs/tests/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn`（错误 `0 → 1`：`+ :6:44 E0203_VIEW_STRUCT_ESCAPE`）；
- **新增接受**：**0** 个；
- **其他诊断变化**：**2** 个（均为**既有负例**，错误数 `1 → 2`，新增同一规范要求码 `E0515`）：
  - `compiler/tests/spec_corpus/E0515/E0515-N43.jn`（错误 `1 → 2`：`+ :15:30 E0515` on `new heap a.get()`）；
  - `docs/tests/2026-11-15_spec_pending_markers_census_probes/a8_assoc.jn`（错误 `1 → 2`，警告 `1 → 1`：`+ :8:55 E0515` on `new heap own a.get()`）。
  - **原因**：`substSelf` 修复后 `a.get()` 的类型由原先未代换的 `Self.Out` 正确变为 `A.Out`，`checkRefCtorInnerBoxable` 得以命中 `satisfiesTrait` 的关联类型投影分支，补齐了 `new heap a.get()` 原先漏报的 `E0515`；两个文件均为 `expect: E0515` 的负例，`E16` 规范语料 1958/1958 全通过，无任何误拒。

### 10.2 导出副本关键门禁实测（`regress --only E9,E16,E34,E36,E37,E40` + `patch_census`）
- `npm run typecheck`：**0** 错误；
- `E9`（语义）：✅ 52/52 通过；
- `E16`（规范语料）：✅ 1987 条（run 1958/1958，gap 25，known 4）；
- `E34`（能力缺口门禁）：✅ 2071 单元，接受 583，被接受单元 `capability` 跳过 **0** 次；
- `E36`（`typeOf` 写入冲突）：✅ 6572 单元，563687 次求值，冲突 **0** 个；
- `E37`（模块级状态登记守卫）：✅ 14/14 一致；
- `E40`（约束展开唯一入口守卫）：✅ 44 文件，未登记绕过 **0** 处；
- `patch_census.py`（原型相对基线）：7 列全部 **`+0`**（`S=51, F=21, T=6, R=282, W=104, K=36, G=9`）。

### 10.3 `impact-predict` 预判清单

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0515/E0515-N43.jn",
    "docs/tests/2026-11-15_spec_pending_markers_census_probes/a8_assoc.jn"
  ]
}
```

---

## 流程摩擦

无
