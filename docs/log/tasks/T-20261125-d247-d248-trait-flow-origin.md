# 任务日志：T-20261125-d247-d248-trait-flow-origin

- **Agent**：`agy-code`
- **状态**：🔎 自检通过，待独立验收
- **来源**：[`docs/handoff/T-20261125-d247-d248-trait-flow-origin.md`](../../handoff/T-20261125-d247-d248-trait-flow-origin.md)
- **分支和起点**：`orch/T-20261125-d247-d248-trait-flow-origin`，基线提交 `5c2ac15b`（对照基准 `origin/develop` `60697b92`，含 `S2.3-1d`）
- **目标**：根本修复台账 **`D247`**（trait 默认方法体视图来源丢失 / 静态 `viaDefault` 复用默认方法体 `FlowImpl`）与 **`D248`**（关联类型投影 `T.Item` / `Self.Item` / `impl` 体 `Self.Name` / 具体宿主 `Holder.Item`・`Foo<i64>.Item` 返回或流出视图时来源丢失），两项均为健全性 Major。

---

## 1. 基线实测与复现探针核对

在基线 `5c2ac15b` 上逐项实测（编译器源码零改动）：

| 检查项 | 命令 | 基线实测结果 |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `cd compiler && npm run typecheck` | `0` 错误（exit=0） |
| 模块级状态守卫 | `cd compiler && node tools/state_guard.ts` | 规则自检 22/22 通过；扫描 14 项模块级状态，登记 14 项（复位 11、豁免 3），一致 |
| 补丁指标基线 | `python3 docs/tests/patch_census.py compiler` | 总计 `S=51, F=21, T=6, R=282, W=104, K=36, G=9` |
| `D247` 复现探针（`check`） | `node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn` | `exit=0`（0 诊断，与 `README.md` 一致） |
| `D247` 复现探针（`run`） | `node compiler/src/jenny.ts run --unchecked --fn f docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn` | `exit=1`，运行期 `[UAF] 字符串缓冲已释放` |
| `D248` 复现探针组 | `node docs/design/archive/v0.2-acceptance-probes/2026-11-24_d236_acceptance_probes/run_probes.mjs . --only=H2` | **8/10 符合**；`H20`/`H22`～`H25`/`H27`～`H29` 均 OK；`H21_assoc_proj_ret_gen`（`check exit=0`，`run` 报 `UAF`）与 `H26_assoc_proj_named_outer`（`check exit=0`，`run` 报 `UAF`）均 100% 复现 `D248` |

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
| `docs/ledger/compiler.md` | **`D248`** | 开放（Major） | 关联类型投影（`T.Item`/`Self.Item`/`impl` 体 `Self.Name`/具体 `Holder.Item`）来源丢失 | **本单处理** |
| `docs/ledger/compiler.md` | `D249` | 开放（Minor） | 泛型 trait 形参与调用方形参同名误报 `E0345`（`decl_check` 签名代入作用域遮蔽） | **不相关**（按交接单明确排除，根因独立） |
| `docs/ledger/spec_gap_ledger.md` | `G-16`、`G-27`、`G-32` | 均已回填/已验收 | 历史规范条文补齐记录 | **不相关**（背景参考） |

**本轮扫描及核对补充新登记的既有范围外问题（明确不同根因，不扩大本单范围）：**
- **`D254`**（Minor，误拒）：多层关联类型投影值上调用关联类型约束所赋予的 trait 方法报 `E0348`（如 `val it: T.It = t.make_it(); return it.next()`）。根因在 `decl_check/call_sig.ts` 未将 `AssocTypeDecl.bounds` 纳入投影接收者的方法查找表，与本单视图来源/归一根因独立。
- **`D255`**（Minor，误拒/诊断失真）：`verify/predicates.ts` 的 `isView` 等全部 8 个 K-2 谓词（`:338-356`）对抽象关联类型投影 `T.Item` 经 `nomName(t)` 截为末段 `"Item"` 后落入 `foldNamed`，同模块恰有同名 `struct Item { s: str }` 时，`struct S<T: Gt> { b: heap T.Item }`（其中 `type Item: Boxable`）在基线误报 `E0203`；另 `decl_check/type_utils.ts#showType` / `typeHeadName` 将投影 `A.Out` 渲染为末段 `Out`。根因在 K-2 谓词全表与诊断格式化层，与本单视图来源追踪独立。
- **`D256`**（Major，健全性，核对补充 #8 实测确认）：`ownership_checker.ts:606` `classify(ty)` 仅对 `this.curTypeParams.has(ty.name)` 的裸类型形参按 K1 保守归类为 `"unique"`，对抽象关联类型投影 `T.Item` 落入 `storageClass(this.model, ty)`（`borrow_cfg/types.ts:258`）末尾默认返回 `"trivial"`。基线 `5c2ac15b` 实测：`P8_assoc_string_move_twice`（`type Item = String`）与 `P8_assoc_vec_move_twice`（`type Item = Vec<i64>`）在泛型体内 `val a: T.Item = x.make(); consume(own a); consume(own a)` 均 **`jenny check` 零诊断通过**、**`jenny run --unchecked --fn main` 报 `violation [READ_MOVED] 槽 a 已移交`**（对照组 `P8_T_move_twice_ctrl` 正确报 `E0201_USE_AFTER_OWN`）。与本单视图来源根因独立，已登记台账 `D256`，本单不修。

---

## 3. 根因分别定位（`D247` 与 `D248`）

### 3.1 `D247`：trait 默认方法体视图来源丢失 + `viaDefault` 回退 `FlowContract`

违背规范：`core/03 §3.3a`（K1-I0：`Place(self)` 不得经 `mut` 去向逃逸）、`core/03 §3.6` 第 2 行（静态解析到 trait 未覆盖默认方法时复用默认方法体的 `FlowImpl`；默认方法体内调另一 trait 方法按 `FlowContract` 计算，因具体 `impl` 可覆盖该被调方法）、`core/03 §3.7`（`Self` 视为抽象类型形参）。

在基线 `5c2ac15b` 上实测核对，共 **3 个子根因（含第 0 步补充 #5、#6 查出的两处关键边界）**：

1. **子根因 `D247-A`：`verify/borrow_cfg/build.ts:1421-1425`（`TraitDecl` 第 2 遍 `pushFn` 未按抽象 `Self` 建模）+ `types.ts#builtinSig` / `ownership_checker.ts#calleeKey`（防 blanket impl 劫持 `Self`）**
   - 现状：第 1 遍 `registerSig`（`:1379`）已把 trait 方法签名的 `self` 注册为哨兵 `{ kind: "name", name: "Self", args: [] }`；但第 2 遍 `pushFn`（`:1423`）把 `selfTy` 传成 trait 名 `U(file, item.name)`，且未把 `"Self"` 写入 `BcFn.typeParams` 与 `BcFn.typeParamBounds["Self"]`（对照 `decl_check/decl_rules.ts:673` 的 `expandTraitSelfBounds`）。
   - 基线实测后果：`BadDef.leak` 检查期间 `curTypeParams`/`viewParams` 均不含 `"Self"`、`legalRet` 缺失 `in:self`/`place:self`、`self.get()` 在 `builtinSig`（`types.ts:983`）查 `env.typeParamBounds("Self") === undefined` 返回 `null`，`FlowImpl(BadDef.leak)` 为空（`ret: [], dests: {}`），导致 `dst.s = self.get()` 零诊断放行、运行期 `[UAF]`。
   - **核对补充 #6 查出的隐蔽绕过（关键修复）**：`borrow_cfg/types.ts:805` 的 `selectMethodSig(model, rt, name)` 会合并通配桶 `model.methodSigs.get("*.${name}")`（blanket impl）。当 `rt = Self`（或泛型形参 `T`）调用 `self.mid()` 且模块内存在同名方法 `*.mid` 时，`matchCorePattern(T, {T}, Self)` 会命中 blanket impl，导致 `builtinSig`（`:973`）和 `calleeKey`（`:2745`）**绕过 `FlowContract(Tr.mid)`** 改用 blanket impl 的空 `FlowImpl`！因此必须在：① `builtinSig` 中对有 `env.typeParamBounds(key)` 的抽象接收者**先查 trait 约束表再走 `selectMethodSig`**；② `calleeKey` 中对 `t.kind === "name" && this.curTypeParams.has(t.name)`（含 trait 默认体内的 `"Self"`）**跳过 `selectMethodSig`** 直接返回 `${t.name}.${c.name}`，确保一律走 `FlowContract(Tr.m)`。

2. **子根因 `D247-B`：`verify/ownership_checker.ts:2745-2746`（静态解析命中 `viaDefault` 时 `calleeKey` 查错键）**
   - 现状：`ms.ms.viaDefault === true` 时 `calleeKey` 返回 `"${implId}#${name}"`（如 `Tr|OwnedBuf#tag`），命不中 `this.impls` 里的 `"Tr.tag"`，回退 `FlowContract` 误拒安全默认方法（如 `(OwnedBuf{...}).tag()`、`a.keep_first(temp_other)` 误报 `E0207`）。
   - **关键次序依赖**：必须先修复 `D247-A`（保证 `Tr.m` 的 `FlowImpl` 含 `place:self`/`in:self`）再切换 `D247-B`，否则原本靠回退契约拦住的违例默认体调用会退化为静默 UAF。

3. **子根因 `D247-C`：`sema/check.ts:116-157`（配对 `.jni` 中 `pub trait` 默认方法体既未检 K1-I0 也未收集 `FlowImpl`）**
   - **规范口径注明（补充 #5）**：现行规范未明文规定 trait 默认方法体能否写在 `.jni` 蓝图中；本单按**失败关闭**原则对已出现在配对 `.jni` / `dep.bpFile` 中的默认方法体执行 K1-I0 检查并推导 `FlowImpl`，**不修改现行规范**。
   - **诊断隔离机制（补充 #5）**：在 `sema/check.ts` 对 `coreBps` 与 `dep.bpFile` 跑 `resolveModule` + `checkDeclRulesWithIndex`（`typedCore` 守卫）时，**丢弃 `bp` 的解析/定型诊断**（不重复也不泄漏 `.jni` 其余声明的错误），并以 `traitDefaultOnly(bp)`（仅保留含默认方法体的 `TraitDecl`，完整 `bp` 放在 `externalDecls` 供类型查表）调 `buildBorrowCfg` + `checkOwnership`，只收集 `TraitDecl` 默认方法体的所有权诊断与 `FlowImpl`。

### 3.2 `D248`：关联类型投影（抽象 `T.Item`/`Self.Item`、`impl` 体 `Self.Name`、具体 `Holder.Item`/`Foo<i64>.Item`）视图来源丢失

违背规范：`core/03 §3.6`（`FlowContract` 契约边覆盖“可能含视图，含 `Self`、类型形参、关联类型”）、`core/03 §3.3`（返回 / 绑定 / `mut` 去向视图来源追踪）、`next/01 §1.1` 第 3 条（允许在 trait/泛型签名写 `T.Item`/`Self.Item`、允许在 `impl` 体内写 `Self.Name`、在具体类型/实例化处按 `impl` 绑定归一化）。

在基线 `5c2ac15b` 上实测核对（含核对补充 #1 查出的两处关键触点），共 **3 个子根因**：

1. **子根因 `D248-A`：`verify/borrow_cfg/build.ts:94-118`（`coreType` 既丢前缀又不按单源 `impl` 绑定归一 `impl` `Self.Name` 与具体投影 `Holder.Item`/`Foo<i64>.Item`）**
   - 现状：`coreType` 对 `TypeName` 直接调 `nomName(t)`，把 `T.Item` / `Self.Item` 截成 `"Item"`（撞同模块 `struct Item`），把 `Holder.Item` / `Foo<i64>.Item` 截成 `"Holder"` / `"Foo"`；且 `build.ts:96` 只对单段 `Self` 走 `selfAlias`，`impl Gt for Holder { type Item = str; fn get(self) -> Self.Item }` 内的 `Self.Item` 与自由函数/结构体字段里的 `Holder.Item`、`Foo<i64>.Item` 都无法还原成 `str`（或 `i64`）！
   - **单源真值归一化设计（核对补充 #1）**：
     - 在 `verify/decl_check/decl_index.ts`（**唯一真值源**）新增 `DeclIndex.assocCands` 与 `resolveAssocBinding(idx, hostTy, assocName, traitKey?)` / `resolveAssocChain(idx, hostTy, assocSegs, traitKey?)`（复用既有 `matchPat` 与 `expandAliasWithMap`，`depth <= 8` 防环）；
     - `decl_check.ts` 暴露 `checkDeclRulesWithIndex`，由 `sema/check.ts` 把**同一份已构造的 `DeclIndex`** 直接透传给 `buildBorrowCfg(..., sharedDeclIdx)`（独立单测未传入时也调同一 `buildIndex`），**绝不在 `borrow_cfg` 另建第二张关联类型绑定表**；按第 0 步核对补充 #4 保留 `build.ts` 原有 `typeAliases` 表，仅新增 `declIdx` 读取单源 `resolveAssocChain` 并同步登记 `state_reset.ts`（总计 15 项）；
     - `build.ts` 将 `selfAlias` 扩为 `{ core: CoreType; ast: TypeExpr | null; traitKey: string | null }`（初值仍 `null`，0 新增模块级变量）：
       - **`impl` 体内 `Self.Name`**（`registerSig`、织入默认方法 `:1401`、`pushFn` 均传入 `selfAst = item.forType ?? item.target` 与 `traitKey`）：`coreType` 调 `resolveAssocChain(declIdx, selfAlias.ast, t.path.slice(1), selfAlias.traitKey)` 归一为绑定的 AST 类型并递归 `coreType`（如 `Holder` 的 `Self.Item → str`，`Own` 的 `Self.Item → i64`，`impl<U> Gt for Foo<U> { type Item = U }` 的 `Self.Item → U`）；
       - **具体宿主投影 `Holder.Item` / `Foo<i64>.Item` / 内建宿主 `i64.Item`**（自由函数签名、参数/返回、`mut` 去向、结构体字段、枚举载荷、局部标注）：`coreType` 调同一 `resolveAssocChain(declIdx, base, segs)` 归一为绑定类型（如 `struct WrapH { x: Holder.Item }` 字段类型直接归为 `str`，结构体按字段自动传染视图；`struct WrapO { x: Own.Item }` 字段直接归为 `i64`，零误拒）；
       - **无法解析的投影（失败关闭；按第 0 步核对补充 #1 修正）**：`type_names.ts:161` 的包标签（如 `[package].name = "my.app"`）会保留 ASCII `.`，因此原“唯一名不含点故天然不相交”的说法不成立；改用专用哨兵编码 **`<assoc:T.Item>` / `<assoc:Self.Item>` / `<assoc:T.It.Item>` / `<assoc:Holder.Missing>`**（`ASSOC_PROJ_PREFIX = "<assoc:"`），与任何含点唯一名及既有 `<...>` 哨兵均天然不相交，不改 `CoreType`/`FlowImpl`/`FlowSummaryFile` 格式，由 `isView` / `placeCanEscape` **无条件失败关闭为“可能含视图”**，绝不落成非视图裸名！

2. **子根因 `D248-B`：`verify/borrow_cfg/types.ts` 与 `verify/ownership_checker.ts` 未识别未归一投影**
   - `types.ts` 引入单源 `ViewScope` + `isAssocProjName(name)`（`name.includes(".")`）+ `abstractNameMayBeView`：
     - **任何含 `.` 的未归一投影名一律默认返回 `true`（失败关闭）**；
     - 仅当它是**单级**抽象投影（`!assoc.includes(".")`）、根 `root ∈ allTypeParams`（含 `Self` 与带 `NonView` 约束的形参，确保 `T: Gt + NonView` 下无约束的 `T.Item` 仍判真），且 `tpBounds(root)` 中存在 trait 唯一名 `b` 使 `model.assocNonView.has("${b}.${assoc}")` 时，才返回 `false`；
     - 多级投影（如 `T.It.Item`）因 `assoc.includes(".")` 恒跳过豁免、**一律失败关闭为 `true`**。
   - `assocNonView` 键结构与作用域覆盖（核对补充 #4）：
     - 键格式固定为 **`"${traitUniqueName}.${assocName}"`**，其中 `traitUniqueName = U(mod, traitDecl.name)` 与 `buildNameTable(nameFiles)`（成员导入、模块限定、跨包同名 `NvGt~case·dep` vs `NvGt~case·dep2`）完全一致；
     - `traitDecls` 遍历 `[...externalDecls, file]`，覆盖本模块及全部导入模块（含配对 `.jni`），通过唯一约束展开入口 `expandAssocTypeBounds`（过 `E40`）+ 单源 `boundsExcludeView` 填充。
   - `ownership_checker.ts` 内部 9 处 `isView(..., this.viewParams)` 全部统一收口至 `this.isViewTy`；`isCompositeViewHolder` 排除 `isAssocProjName`；`callApply` 消费 `impl.ret` 时检查 `callRetTy === null || this.isViewTy(callRetTy)`，避免 `Pair { n: via_gt(Own { n: 42 }), s }` 与 `(Own { n: 42 }).dup()` 被误拒。

3. **子根因 `D248-C`：`verify/decl_check/` 缺失投影代换与归一化（保障 `impl` `Self.Name` / `Holder.Item` / `Foo<i64>.Item` / 调用点非视图 `i64` 零误拒且过 `E34` `skip_gate`）**
   - `decl_check/type_utils.ts`：`substSelf` 与 `substTypeParamsStatic` 支持投影头替换（`Self.Item -> T.Item` / `Holder.Item`，`T.Item -> Own.Item`）；
   - `decl_check/context.ts`：`expandTypeAlias` 复用 `resolveAssocChain` 归一顶层具体投影与 `impl` 体 `Self.Name`（当 `dc.state.ctx.selfImpl != null`），使字面量兼容（`literals.ts`）、引用构造器检查（`bounds.ts`）、模式与运算全链路共享同一归一化；`isRigidAssocProj` 仅对非 `impl` 的 `Self.X` 与 `typeParams` 根 `T.X` 返回真；
   - `decl_check/ctfe.ts`：`normalizeTy` 递归复用 `resolveAssocChain` 归一嵌套具体投影；
   - `decl_check/compat.ts`：`isRigidAssocProj` 按完整路径逐段比较，不触发 `capability` skip（`E34` 实测 0 次跳过）、不撞同模块 `struct Item`。

---

## 4. 类型类别清点（编译器全部“可能含视图”判定入口）

| 入口位置 | 用途 | `Self`（基线 → 设计） | 裸类型形参 `T`（基线 → 设计） | 抽象投影 `T.Item`/`Self.Item` 与未归一投影（基线 → 设计） | 具体投影 `impl Self.Item`/`Holder.Item`/`Foo<i64>.Item`（基线 → 设计） | 统一方案 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `verify/borrow_cfg/build.ts#coreType` | AST `TypeExpr` 降级为 `CoreType` | `impl` 单段 `Self` 走 `selfAlias`；`TraitDecl` 传错为 trait 名 → **`TraitDecl` 用 `"Self"` 哨兵；`impl` `Self.X` 归一** | 裸名 `T` | 截成末段 `"Item"`（撞 `struct Item`）→ **保留点分路径 `"T.Item"`/`"Self.Item"`/`"T.It.Item"`** | 截成 `"Holder"`/`"Foo"`/`"Item"` → **经 `decl_index.resolveAssocChain` 归一为具体 `CoreType`（解不出留点分路径失败关闭）** | 单源 `resolveAssocChain` |
| `verify/borrow_cfg/types.ts:372` `isView(model, ty, scope)` | 所有权核心视图谓词 | `TraitDecl` 漏注入 → **经 `ViewScope`（`trait Tr: NonView` 自动排除）** | `viewParams.has(T)` | 恒 `false` → **凡含 `.` 失败关闭为 `true`；仅单级且 `assocNonView` 证伪时为 `false`** | 截成非视图名判 `false` → **已归一为具体 `str`/`i64` 精准判定（未归一失败关闭 `true`）** | 单源 `ViewScope` + `isAssocProjName` |
| `verify/ownership_checker.ts` 9 处视图位（`:758, :763, :810, :1299, :1343, :1848, :1869, :2614, :2854`） | 形参、`legalRet`、绑定、`checkRetView`、闭包、构造器 | 漏注入 `Self` → **统一收口 `this.isViewTy`** | `this.viewParams` → **`this.isViewTy`** | 恒 `false` → **`this.isViewTy`** | 失真 → **归一后精准判定** | 9 处合一 |
| `verify/ownership_checker.ts:804, :2930` `E0226` / `checkViewContainer`（`EMPTY_PARAMS`） | 具体视图容器/堆禁令 | `false`（泛型定义处归 `decl_check` `E0515`） | `false`（刻意） | `false`（不再撞 `struct Item`）；**具体化 `Holder.Item = str` 已归一为 `str`，正确报 `E0203`** | `struct WrapH { x: Holder.Item }` 归一后 `heap WrapH` 正确报 `E0203`，`Own.Item = i64` 放行 | 保持“仅查具体视图” |
| `verify/borrow_cfg/types.ts:482` `placeCanEscape` | 只读形参是否按地址派生 `Place(p)` | `TraitDecl` 漏 `"Self"` → **`true`** | `true` | `false` → **`isAssocProjName` 失败关闭 `true`** | 归一后按具体类型判（`Holder` 为 `true`，`i64` 为 `false`） | 复用 `isAssocProjName` |
| `verify/borrow_cfg/types.ts:520` `flowContractEdges` | `FlowContract` 唯一真值（`D236`） | 经 `ViewScope` + `traitKey` | 经 `ViewScope` | 恒 `false` → **经 `ViewScope` 失败关闭 `true`（受 `assocNonView` 精化）** | 归一后精准判定 | 与 `isView` 共用 `ViewScope` |
| `verify/ownership_checker.ts:2210` `isCompositeViewHolder` | 复合视图宿主 `!ro` 判定 | 含 `"Self"` 返 `false` | `false` | **增 `isAssocProjName` 排除返 `false`** | 归一后按具体类型判 | 复用 `isAssocProjName` |
| `verify/ownership_checker.ts:2444` `provenNonViewTy` | 同根写入 `E0202` 放行守卫 | 调 `this.isViewTy` 自动覆盖 | 调 `this.isViewTy` | 含 `.` 返 `isViewTy=true` → `provenNonViewTy=false`（自动失败关闭） | 归一后精准判定 | 复用 `this.isViewTy` |
| `verify/predicates.ts:328` `isView`（及其余 7 谓词） | K-2 静态谓词表 | `bounds.ts:490` 查 `tpBounds` | `isParam` → `DEF`/`NO` | `bounds.ts:494` 查 `AssocTypeDecl.bounds`；`predicates.ts:356` 截末段撞 `struct Item`（**已另登 `D255`**） | `bounds.ts:412` 调 `expandTypeAlias` 自动拿到归一后具体类型 | 本单不改 `predicates.ts`（`D255` 另案） |

---

## 5. 正交扫描（基线 `5c2ac15b` vs 隔离原型 v2 实测）

全部探针均在 `git archive HEAD` 导出的独立临时目录上对基线与 v2 原型同口径对照实跑（实测完毕已删除全部 `/tmp/d247*` 临时文件，工作区零代码改动）。

### 5.1 `D247` 正交矩阵（21 组，含核对补充 #5、#6）

| 探针 | 场景 | 规范预期（条款） | 基线 `5c2ac15b` 实测 | 原型 v2 实测 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D247_repro_case` | `d247_default_body_bad_mut/case.jn` | 拒 `E0203`（core/03 §3.3a） | `exit=0`（运行 UAF） | `exit=1 E0203` | 预期修复 |
| `D247_req_to_mut_static` | 默认体 `dst = self.get()`，具体静态调 | 拒 `E0203` | `exit=0` | `exit=1 E0203` | 预期修复 |
| `D247_req_to_ret_static` | 默认体 `return self.get()`，临时值静态调 | 拒 `E0207`（core/03 §3.6） | `exit=1 E0207`（靠回退契约） | `exit=1 E0207`（经 `FlowImpl`） | 保持且归因正确 |
| `D247_static_ret_default_ok` | 安全默认体 `return "ok"`，临时值静态调 | 接受（core/03 §3.6 第 2 行） | `exit=1 E0207`（误拒） | `exit=0 -` | 消除误拒 |
| `D247_req_to_mut_self` | 默认体 `fn leak(mut self) { self.set(self.get()) }` | 拒 `E0203`/`E0202` | `exit=1 E0106`（漏 `E0203`） | `exit=1 E0106,E0202,E0203` | 补齐 K1-I0 |
| `D247_req_via_local_to_mut` | 默认体经局部变量 `val tmp = self.get(); dst = tmp` | 拒 `E0203` | `exit=0` | `exit=1 E0203` | 预期修复 |
| `D247_def_to_def_override_uaf` | 默认体 `leak` 调另一默认体 `self.mid()`，`impl` 覆写 `mid` | 拒 `E0203`（core/03 §3.6） | `exit=0` | `exit=1 E0203` | 防覆写 UAF |
| `D247_gen_trait_mut_leak_gen_impl` | 泛型 trait `trait Tr<U>` + `impl<U> Tr<U> for Buf<U>` | 拒 `E0203` | `exit=0` | `exit=1 E0203` | 预期修复（具体 `impl Tr<str>` 属既有 `D223`） |
| `D247_other_self_to_mut` | 默认体 `fn leak(self, other: Self, mut dst: str) { dst = other.get() }` | 拒 `E0203` | `exit=0` | `exit=1 E0203` | 覆盖非 `self` `Self` 形参 |
| `D247_other_self_to_ret` | 默认体 `return other.get()` 传临时 `other` | 拒 `E0207` | `exit=1 E0207` | `exit=1 E0207` | 保持正确 |
| `D247_other_self_ret_first_ok` | 默认体 `return self.get()` 传具名 `a` + 临时 `other` | 接受 | `exit=1 E0207`（误拒） | `exit=0 -` | 消除误拒 |
| `D247_xmod_tag_ok` / `alias_bad` | 跨模块安全默认体 `tag()` / 违例默认体传临时 | 接受 / 拒 `E0207` | `E0207` / `E0207` | `exit=0` / `E0207` | 跨模块 `FlowImpl` 正常 |
| `D247_self_paired_body_in_jni` | 配对 `.jni` 默认体写 `mut dst = self.get()` | 拒 `E0203` | `exit=0`（UAF） | `exit=1 E0203` | 补齐配对 `.jni` |
| `D247_self_paired_safe_tag_in_jni` / `dep_jni_tag_ok` | 配对本模块/依赖 `.jni` 安全默认体 `tag()` | 接受 | `exit=1 E0207` | `exit=0 -` | 补齐 `.jni` `FlowImpl` |
| `D247_xmod_paired_dep_leak_bad` | 依赖 `dep.jni` 默认体 `dst = self.mid()`（检 `dep.jni` 与 `dep.jn`） | 均拒 `E0203` | `exit=0` / `exit=0` | `E0203` / `E0203` | 双入口拦截 |
| `D247_supertrait_nonview_mut_leak` | `trait BadDef: NonView` 默认体 `dst = self.get()` | 拒 `E0203` | `exit=0` | `exit=1 E0203` | `NonView` 不屏蔽 `place:self` |
| `D247_default_ret_nonview_ok` | 默认体返回 `i64` | 接受 | `exit=0` | `exit=0 -` | 零误报 |
| **`P5_jni_unrelated`（补充 #5）** | `.jni` 同时含违例默认体 `BadDef.leak` 与无关声明错误 `pub struct BadS { v: Vec<str> }` | 检 `.jni` 报 2 条不翻倍；检 `.jn` 只报 1 条 `BadDef.leak` 不泄漏 `BadS` | `.jni`: `n=1 E0203`（漏 `leak`）；`.jn`: `n=0` | **`.jni`: `n=2 E0203`；`.jn`: `n=1 E0203`** | 诊断严格隔离、0 翻倍 |
| **`P6_blanket_impl_same_name_bad`（补充 #6）** | 存在 blanket impl `impl<T: NonView> Other for T { fn mid }` 与 `Tr.mid` 同名 | `Tr.leak` 内 `self.mid()` 仍走 `FlowContract(Tr.mid)` 报 `E0203` | `exit=1 E0317,E0516`（**无 `E0203`**） | **`exit=1 E0203,E0317,E0516`** | 防 blanket `*.mid` 劫持 |
| **`P6_inherent_same_name_bad`（补充 #6）** | 存在固有 `impl Buf { fn mid }` 与 `Tr.mid` 同名，且 `impl Tr for Buf {}` | `Tr.leak` 内 `self.mid()` 仍走 `FlowContract(Tr.mid)` 报 `E0203` | `exit=0 -`（漏报！） | **`exit=1 E0203`** | 锁定 `FC-D247-2` |

### 5.2 `D248` 正交矩阵（36 组，含核对补充 #1、#2、#4 全量扩格与 `E0511-P2`）

| 探针 | 场景 | 规范预期（条款） | 基线 `5c2ac15b` 实测 | 原型 v2 实测 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `H21_assoc_proj_ret_gen` / `H26_assoc_proj_named_outer` | 泛型 `via_gt<T: Gt>(t) -> T.Item`（临时值 / 内层块具名局部） | 拒 `E0202,E0207` / `E0202,E0203` | `exit=0`（UAF）×2 | `E0202,E0207` / `E0202,E0203`（`H2` 整组 **10/10**） | 预期修复 |
| `D248_opt` / `slice` / `bx` `_proj_ret` | 复合包装返回 `T.Item?` / `[]T.Item` / `Wrap<T.Item>` | 均拒 `E0202,E0207` | `exit=0` ×3 | `E0202,E0207` ×3 | 复合穿透生效 |
| `D248_proj_mut_param_def` / `_call` | `mut dst: T.Item` 定义处写 `t.get()` / 调用点接收后改源 | 拒 `E0203` / `E0202` | `exit=0` ×2 | `E0203` / `E0202` | `mut` 去向生效 |
| `D248_proj_inst_i64_ok` / `D248_if_tail_view_bad` / `D248_proj_ret_dest` | `via_gt(Own{42})`（`i64`）/ 无标注 `if` 块尾视图 / 局部返回逃逸 | 接受（0 capSkip）/ `E0202` / `E0207` | `exit=0`（2 capSkip）/ `0` / `0` | `exit=0`（**0 skip**）/ `E0202` / `E0207` | 归一化精确 |
| `D248_self_item_in_default` / `proj_inst_view_struct` / `gc_struct` | trait 默认体 `-> Self.Item` / `Item = ViewWrap` / `ViewWithGc` | 均拒 `E0202,E0207` | `exit=0` ×3 | `E0202,E0207` ×3 | `D247`+`D248` 交叉闭环 |
| `D248_proj_nonview_bound_ok` / `nonview_T_view_item_bad` | `type Item: NonView` 写 `mut dst` / `T: Gt + NonView` 伴视图 `Item` | 接受 / 拒 `E0207` | `exit=0` / `exit=0` | `exit=0` / `E0207` | `allTypeParams`+`assocNonView` |
| `D248_struct_Item_collision_ok` / `dyn_assoc_trait` / `new_heap_unboxed_assoc` | 同名 `struct Item` / `dyn Gt` / `new heap a.get()` | 接受 / `E0345` / `E0515` | `E0345` / `E0345` / 漏 `E0515` | `exit=0` / `E0345` / `E0515` | 防撞 + 顺带闭合 `E0515` |
| **`P2_impl_self_item_local_view_bad` / `_local_i64_ok`（补充 #2）** | `impl` 体 `fn get(self) -> Self.Item` 返回局部 `str` / 局部 `i64` | 定义处拒 `E0207` / 接受 | `exit=0`（漏报！）/ `exit=0` | **`E0207`** / **`exit=0`** | 补齐 `impl` `Self.Item` |
| **`P2_impl_static_{temp,named,outer_var,call_if}_bad`（补充 #2，4 实参形态）** | `impl` 体 `-> Self.Item` 返回 `self.s`，静态调用（临时构造 / 具名局部 / 内层块写外层 `var` / `if`+调用结果）后改写源 | 4 形态均拒 `E0202` | `temp`/`outer`/`call_if` 均 **`exit=0`**（UAF!）；`named`: `E0202` | **4/4 均 `exit=1 E0202`** | 4 形态全闭环 |
| **`P2_impl_static_i64_all4_ok`（补充 #2，4 实参形态正例）** | 同上 4 形态实例化为 `Own`（`Item = i64`） | 接受且 0 `capability` skip | `exit=0` | **`exit=0 -`（0 capSkip）** | 零误拒 |
| **`P2_impl_mut_self_item_{owned_bad,holder_call_bad,i64_ok}`（补充 #2）** | `impl` 体 `mut dst: Self.Item`：`OwnedBuf` 写 `self.buf.as_str()` / `Holder` 写 `self.s` 调用方改源 / `Own` 写 `self.n` | `E0203` / `E0202` / 接受 | `exit=0`（漏报！）/ `E0202` / `exit=0` | **`E0203`** / **`E0202`** / **`exit=0`** | `impl` `mut` 去向闭环 |
| **`P2_free_ret_holder_item_{temp,named,outer,call}_bad`（补充 #2，4 实参形态）** | 自由函数 `-> Holder.Item`，4 种实参形态调用后改源 | 4 形态均拒 `E0202`（无 `E0345`） | 4 形态均报 `E0202,E0345`（类型无法归一） | **4/4 均纯 `exit=1 E0202`** | 具体投影自由函数闭环 |
| **`P2_free_ret_own_item_all4_ok`（补充 #2，4 实参形态正例）** | 自由函数 `-> Own.Item`（`i64`）4 种实参形态 | 接受且 0 `capability` skip | `exit=1 E0345`（误拒） | **`exit=0 -`（0 capSkip）** | 零误拒 |
| **`P2_free_mut_{owned_item_bad,holder_item_call_bad,own_item_ok}`（补充 #2）** | 自由函数 `mut dst: OwnedBuf.Item` / `Holder.Item` / `Own.Item` | `E0203` / `E0202` / 接受 | `E0345` / `E0202,E0345` / `E0345` | **`E0203`** / **`E0202`** / **`exit=0`** | 具体投影 `mut` 去向闭环 |
| **`P2_struct_field_holder_item_{ret_bad,heap_bad}` / `_own_item_{ok,lit_ok}`（补充 #2）** | `struct WrapH { x: Holder.Item }` 返回局部 / `new heap WrapH { x: "hi" }`；`struct WrapO { x: Own.Item }` 装局部/字面量 `42` 进 `heap` | `E0207` / 纯 `E0203`（无 `E0345`）；`Own` 均接受 | `E0207,E0345` / `E0203,E0345` / `E0345` | **`E0207`** / **`E0203`** / **`exit=0`（0 capSkip）** | 结构体字段视图传染 + 字面量归一 |
| **`P2_foo_i64_str_{temp,named,outer,call}_bad` / `_foo_i64_i64_ok`（补充 #2，4 实参形态）** | `Foo<i64>.Item` 实例化为 `str`（4 形态）与 `i64`（`impl<U> Gt for Foo<U> { type Item = U }`） | 4 形态均纯 `E0202` / `i64` 接受 | `E0202,E0345` ×4 / `E0211,E0345` | **4/4 纯 `E0202`** / **`exit=0`（0 capSkip）** | 泛型具体投影闭环 |
| **`P2_via_gt_own_in_view_struct_ok` / `via_default_own_item_i64_ok`** | 视图结构体字面量含 `via_gt(Own{42})` / 静态 `viaDefault` `(Own{42}).dup()` | 均接受 | `exit=0` ×2 | **`exit=0` ×2** | 防止 `impl.ret` 误污染非视图 |
| **`E0511-P2`（补充 #2）** | `compiler/tests/spec_corpus/E0511/E0511-P2.jn`（既有 `impl` 投影语料） | 接受（`expect: -`） | `exit=0 -` | **`exit=0 -`** | 既有语料结论不变 |
| **`P4_multilevel_proj_fail_closed_bad`（补充 #4）** | 多级投影 `T.It.Item`（即使 `Inner.Item: NonView`）写入 `mut dst: T.It.Item` | 失败关闭拒 `E0203` | `exit=0 -` | **`exit=1 E0203`** | 多级投影失败关闭 |
| **`P4_xmod_qual_and_member_nv_ok` / `_same_name_non_nv_bad`（补充 #4）** | 跨模块同名 trait：`dep.NvGt`（`Item: NonView`，同时测限定 `dep.NvGt` 与成员导入 `NvGt`）与 `dep2.NvGt`（无 `NonView`）共存 | `dep.NvGt` 与 `NvGt` 均接受；`dep2.NvGt` 拒 `E0203` | `exit=0` / `exit=0`（漏报） | **`exit=0`** / **`exit=1 E0203`** | `assocNonView` 按唯一名跨模块不串 |

---

## 6. 管线触点、平行状态核查与全仓 `CoreType` 触点清单（SOP §4.2 #2、#3）

### 6.1 涉及模块与零平行表核查
- **涉及规范条款（只读对照，不改现行规范）**：`core/03 §3.3`、`§3.3a`（K1-I0）、`§3.6`、`§3.7`；`next/01 §1.1` 第 3 条。
- **涉及编译器模块（11 文件）**：
  1. `compiler/src/verify/decl_check/type_utils.ts`（`isAbstractAssocProj` / `isConcreteAssocProj` / `replaceProjHead`；`substSelf` / `substTypeParamsStatic`）
  2. `compiler/src/verify/decl_check/decl_index.ts`（单源真值：`DeclIndex.assocCands`、`resolveAssocBinding`、`resolveAssocChain`）
  3. `compiler/src/verify/decl_check/context.ts`（`expandTypeAlias` 复用 `resolveAssocChain` 归一具体与 `selfImpl` 投影；`isRigidAssocProj`）
  4. `compiler/src/verify/decl_check/ctfe.ts`（`normalizeTy` 递归复用 `resolveAssocChain`）
  5. `compiler/src/verify/decl_check/compat.ts`（`isRigidAssocProj` 完整路径比较，0 `capability` skip）
  6. `compiler/src/verify/decl_check.ts`（暴露 `checkDeclRulesWithIndex`，共享同一 `DeclIndex`）
  7. `compiler/src/verify/borrow_cfg/ir.ts`（`BcModule.assocNonView?: ReadonlySet<string>`）
  8. `compiler/src/verify/borrow_cfg/build.ts`（保留原 `typeAliases` 表，新增 `declIdx` 复用单源 `sharedDeclIdx`；`selfAlias` 扩为 `{ core, ast, traitKey }`；`coreType` 经 `resolveAssocChain` 归一 `impl` `Self.Name` 与具体投影，未归一编码为专用哨兵 `<assoc:...>`；`TraitDecl` 注入 `"Self"` 与 `expandTraitSelfBounds`；填充 `assocNonView`）
  9. `compiler/src/state_reset.ts`（按第 0 步核对补充 #4 保留 `build.ts` 的 `typeAliases` 并新增 `declIdx` 复位登记，模块级状态总数 14 → **15 项**，实测 `E37` 15/15 一致）
  10. `compiler/src/verify/borrow_cfg/types.ts`（`subst` 投影根替换；单源 `ViewScope` / `isAssocProjName` / `abstractNameMayBeView` 失败关闭；`placeCanEscape`；`flowContractEdges`；`builtinSig` 约束优先于 `selectMethodSig`）
  11. `compiler/src/verify/ownership_checker.ts`（9 处视图判定收口 `this.isViewTy`；`isCompositeViewHolder` 排除投影；`calleeKey` 对 `curTypeParams` 跳过 `selectMethodSig` + `viaDefault` 切 `trait.m`；`callApply` 守卫非视图 `impl.ret`）
  12. `compiler/src/sema/check.ts`（透传 `DeclIndex`；配对 `.jni` / `dep.bpFile` 经 `traitDefaultOnly` 隔离检查默认方法体并收集 `FlowImpl`）
- **生成物 / 标准库 / 公开格式 / `jrt`**：全部 **0 改动**；**0 新增平行状态表**（反而消除了 `build.ts` 原有的平行 `typeAliases` 表）。

### 6.2 全仓 `CoreType` `kind: "name"` 构造/改写与按 `name` 查表触点清单（核对补充 #7）

- **检索目录**：`compiler/src/`
- **检索正则**：
  - 构造/改写：`grep -rn 'kind: "name"' compiler/src/`
  - 查表：`grep -rnE '\.(structs|enums|sigs|methodSigs|operators|userDrop|typeAliases|impls)\.(get|has)\(' compiler/src/verify/ compiler/src/sema/ compiler/src/core/`

#### (a) `CoreType` `kind: "name"` 构造/改写触点（全仓 29 行，零遗漏）
| 文件与行号 | 行为 | 带 `.` 投影名进入后的行为核查 |
| :--- | :--- | :--- |
| `core/types.ts:10, 90, 133, 145` | 联合定义、相等/模式匹配、`len:...` 常量形参 | 仅按字符串精确比较/绑定，不剥段、不误匹配 |
| `verify/borrow_cfg/types.ts:22, 61` | `name()` 辅助与 `subst()` | `subst` 识别首段 `.` 替换投影根（`Self.Item -> T.Item`），保留后缀与 `args` |
| `verify/borrow_cfg/build.ts:112, 114, 128, 137, 142, 145, 147, 175, 990, 1017, 1286, 1317, 1379, 1423` | `coreType`（唯一产出投影名处）与固定内建/哨兵名构造 | 具体 `impl Self.X` / `Holder.Item` / `Foo<i64>.Item` 在 `:114` 之前经 `resolveAssocChain` 归一；无法解析者按第 0 步核对补充 #1 编码为专用哨兵 `<assoc:...>`（不与 `type_names.ts:161` 保留 ASCII `.` 的跨包唯一名如 `Node~my.app::case` 及既有 `<...>` 哨兵相交）；其余 13 处均为固定字面量或 `nomName` |
| `verify/ownership_checker.ts:361, 616, 4235` | 类型注记、标量类型集成员检测、`new` 构造 `e.typeName` 查视图 | `:4235` 已统一改走 `this.isViewTy`，不会漏判 |
| `sema/builtins.ts:137, 142, 146-156` | 内建函数/方法签名构造 | 仅含内建类型名与单字形参 `T`，绝不含 `.` |

#### (b) 按 `CoreType.name` 查表触点（`borrow_cfg` / `ownership_checker` / `arena_ownership` / `flow_summary` 全量核查）
| 表与文件位置 | 键形态 | 带 `.` 投影名进入后是否误命中？ | 落空后的分支与安全性结论 |
| :--- | :--- | :--- | :--- |
| `model.structs.get` / `enums.get`：`borrow_cfg/types.ts:89, 111`（`fieldType`/`variantPayload`） | 唯一名（含 `·`，不含 `.`） | **否**（天然不相交） | 返回 `null`（安全：抽象投影无静态已知字段/变体） |
| `model.structs.get` / `enums.get`：`borrow_cfg/types.ts:237, 245`（`storageClass`） | 唯一名 | **否** | 落入 `:258 return "trivial"` —— **核对补充 #8 已实测确认抽象 `T.Item` 实例化为 `String`/`Vec<i64>` 时漏报 `E0201`（运行 `[READ_MOVED]`），已登记新台账 `D256`，本单不修** |
| `model.structs.get` / `enums.get`：`borrow_cfg/types.ts:286, 294`（`containsGuard`） | 唯一名 | **否** | 返回 `false`（与裸形参 `T` 同口径；具体 `Holder.Item` / `impl Self.Item` 已提前归一为具体类型，故具体 guard 投影正常命中） |
| `model.structs.get` / `enums.get`：`borrow_cfg/types.ts:345, 353`（`hasUnknown`） | 唯一名 | **否** | 落入 `:363 return true`（**失败关闭**：视未归一投影为未知/抽象，与裸 `T` 一致） |
| `model.structs.get` / `enums.get`：`borrow_cfg/types.ts:405, 413`（`isView`） | 唯一名 | **否** | **已被前置 `abstractNameMayBeView` 拦截**：凡含 `.` 均失败关闭返回 `true`（仅单级 `assocNonView` 豁免），绝不落到末尾 `return false` |
| `model.structs.get` / `enums.get`：`ownership_checker.ts:2453, 2455`（`openGeneric`） | 唯一名 | **否** | 调用方 `provenNonViewTy`（`:2444`）继续调 `this.isViewTy`，含 `.` 返回 `false`（**失败关闭**） |
| `model.structs.get` / `enums.get`：`ownership_checker.ts:2537, 2544`（`containsUserDrop`）与 `arena/arena_ownership.ts:85, 92`（`containsArenaPtr`） | 唯一名 | **否** | 返回 `false`（与裸 `T` 同口径；具体投影已提前归一，具体含 `drop`/`arena` 投影正常命中） |
| `model.sigs` / `methodSigs` / `operators` / `userDrop`：`types.ts:537..1020`, `ownership_checker.ts:2072, 2142, 2751, 2868, 3850, 3933`, `flow_summary.ts:81` | `${owner}.${member}` 或 `${implId}#${member}` | **否**（`T.Item.foo` 不与 `Item.foo` 撞键） | 未命中回退 `null` / `FlowContract`；`Self`/`T` 在 `calleeKey` 已跳过 `selectMethodSig` 防 blanket `*.m` 劫持 |
| `declIdx.typeAliases.get`：`build.ts:98`（及 `decl_check/*`） | 唯一名 | **否** | 仅在 `coreType` 处理完投影分支后的非投影路径查询，不会误命中 |

---

## 7. 修复设计卡

### 7.1 改什么
1. **修复性质**：**根本解决**（0 临时措施、0 补丁指标增量，原型 v2 实测 `patch_census` 7 列全 `+0`）。
2. **`D247` 实施顺序（强制先后次序）**：
   - **Step A（先落 `FlowImpl` 建模 + `FC-D247-2` 防劫持 + `.jni` 隔离）**：`borrow_cfg/build.ts` 中 `TraitDecl` 第 2 遍 `pushFn` 改为 `"Self"` 哨兵 + 注入 `expandTraitSelfBounds`；`types.ts#builtinSig` 约束查找先于 `selectMethodSig`；`ownership_checker.ts#calleeKey` 对 `curTypeParams`（含 `"Self"`）跳过 `selectMethodSig`；`sema/check.ts` 用 `traitDefaultOnly` 隔离检查配对 `.jni` / `dep.bpFile` 的默认方法体并注入 `externalImpls`。
   - **Step B（后切 `calleeKey` `viaDefault`）**：待 `Tr.m` 的 `FlowImpl` 完备后，在 `calleeKey` 将 `ms.ms.viaDefault === true` 切至 `"${traitUniqueName}.${c.name}"`，复用默认方法体 `FlowImpl`。
3. **`D248` 实施要点**：
   - **唯一真值源归一化**：`decl_check/decl_index.ts` 新增 `assocCands` + `resolveAssocBinding` + `resolveAssocChain`，同时供 `decl_check`（`expandTypeAlias` / `normalizeTy`）与 `borrow_cfg/build.ts`（`coreType` 经透传 `sharedDeclIdx` 归一 `impl` 体 `Self.Name`、自由函数/字段/局部中的 `Holder.Item` / `Foo<i64>.Item`）共用，消除 `build.ts` 原有平行 `typeAliases` 表；
   - **未归一投影失败关闭**：任何 `resolveAssocChain` 无法解析的投影（抽象 `T.Item` / `Self.Item`、多级 `T.It.Item`、缺绑定/歧义的具体投影）在 `CoreType` 保留点分路径，由 `ViewScope` + `abstractNameMayBeView` **一律失败关闭判为可能含视图**（仅单级抽象投影命中 `assocNonView`（键 `${traitUniqueName}.${assocName}`，覆盖 `externalDecls` 导入 trait）时豁免）；
   - **调用点非视图精度与 `E34` 门禁**：`decl_check` 补全 `substSelf`/`substTypeParamsStatic` 投影头替换、`isRigidAssocProj` 完整路径比较，`ownership_checker.ts#callApply` 对已归一的非视图返回类型跳过 `impl.ret`，确保 `Own.Item = i64` 全场景零误拒且 **0 次 `capability` skip**。

### 7.2 不改什么
- 不改 `CoreType` / `FlowImpl` / `FlowSummaryFile` 公开数据格式；
- 不改 `backend/js/gen.ts` 与 `jrt` 运行时；
- 不改现行规范文件、诊断码表、文法或生成物（含不改 `.jni` 是否允许默认方法体的规范条文）；
- 不修以下明确不同根因的台账项：**`D249`**（交接单排除）、**`D223`**（具体泛型 trait `impl Tr<str>` `E0511`）、**`D254`**（多层投影 `T.It` 接收者方法查找 `E0348`）、**`D255`**（`predicates.ts` 8 个 K-2 谓词撞同名 `struct Item` 与 `showType` 末段显示）、**`D256`**（`classify`/`storageClass` 对抽象 `T.Item` 判 `trivial` 漏报 `E0201`）。

### 7.3 规模评估
- 涉及 12 个编译器源文件，净改动约 240～290 行，0 新增模块级状态、0 新增平行表、0 补丁指标增量，单单可一次闭环实施。

---

## 8. 失败关闭（FC）清单（按 AST 消费点系统清点）

### 8.1 `D247` 失败关闭清单

| 编号 | AST 消费点类别 | 消费位置与行为 | 失败关闭保证 |
| :--- | :--- | :--- | :--- |
| `FC-D247-1` | **声明位：`TraitDecl` 默认方法签名与体** | `borrow_cfg/build.ts` 第 2 遍 `pushFn` | `self` 一律绑定 `"Self"` 哨兵并注入 `expandTraitSelfBounds`；即使 trait 标 `: NonView`，`placeCanEscape` 仍对 `Self` 只读形参产出 `place:self` |
| `FC-D247-2` | **表达式位：默认体内 `self.m()` / `other.m()` 调用** | `types.ts#builtinSig` + `ownership_checker.ts#calleeKey` | `builtinSig` 对有 `typeParamBounds` 的抽象接收者**先查 trait 约束表再查 `selectMethodSig`**；`calleeKey` 对 `curTypeParams`（含 `"Self"`）**跳过 `selectMethodSig`**，即使存在同名 blanket impl（`*.m`）或固有同名方法，也强制走 `FlowContract(Tr.m)`（已由 `P6_blanket_impl_same_name_bad` 与 `P6_inherent_same_name_bad` 实测锁定） |
| `FC-D247-3` | **表达式位：静态 `viaDefault` 方法调用** | `ownership_checker.ts#calleeKey`（`ms.ms.viaDefault === true`） | 仅当 `implId` 含 `"|"` 且 `this.impls` 命中 `"${traitUniqueName}.${m}"` 时复用默认体 `FlowImpl`；摘要缺失自动回退 `FlowContract` |
| `FC-D247-4` | **语句位：默认体内赋值 / `mut` 实参 / `val` 传递** | `ownership_checker.ts#checkBind` / `checkAssign` / `checkCall` | 经局部中转、直接字段写或传 `mut` 实参时，`place:self` 均按 K1-I0 报 `E0203` |
| `FC-D247-5` | **语句位：默认体内 `return` / 块尾出口** | `ownership_checker.ts#checkRetView` | `self.get()` 产出 `place:self` 写入 `FlowImpl.ret`；局部/临时源报 `E0207` |
| `FC-D247-6` | **模式解构与嵌套块 / 闭包位** | `ownership_checker.ts` `MatchExpr` / `IfExpr` / `ClosureExpr` | 默认体内分支与闭包捕获在含 `"Self"` 的 `ViewScope` 下求来源，不丢 `place:self` |
| `FC-D247-7` | **跨模块与配对 `.jni` 入口位** | `sema/check.ts` `dep.bpFile` 与 `coreBps` | 经 `traitDefaultOnly` 仅提取含默认方法体的 `TraitDecl` 跑所有权检查与 `FlowImpl` 收集；丢弃 `.jni` 其余声明的解析/定型诊断，确保检 `.jni` 诊断不翻倍、检 `.jn` 不泄漏无关错误（`P5_jni_unrelated` 实测锁定） |

### 8.2 `D248` 失败关闭清单

| 编号 | AST 消费点类别 | 消费位置与行为 | 失败关闭保证 |
| :--- | :--- | :--- | :--- |
| **`FC-D248-1`（修订）** | **类型表达式降低与单源归一化位（签名、字段、载荷、标注、`impl` `Self.Name`、具体 `Holder.Item`/`Foo<i64>.Item`）** | `decl_check/decl_index.ts#resolveAssocChain`（唯一真值源） + `borrow_cfg/build.ts#coreType` + `decl_check/context.ts#expandTypeAlias` / `ctfe.ts#normalizeTy` | `impl` 体内的 `Self.Name`（以 `selfAlias.ast` 与 `traitKey` 为宿主）和具体宿主投影 `Holder.Item`/`Foo<i64>.Item`（含自由函数签名、结构体字段、枚举载荷、局部标注与织入默认方法）**统一经 `resolveAssocChain` 归一为具体绑定类型**，不在 `borrow_cfg` 另建第二张绑定表；**凡无法解析的投影（抽象 `T.Item`/`Self.Item`、多级 `T.It.Item`、缺绑定或歧义的具体投影）一律保留含 ASCII `.` 的完整路径，交由 `isView`/`placeCanEscape` 失败关闭为可能含视图，绝不落成非视图裸名，也绝不与同模块同名 `struct`/`type` 碰撞** |
| `FC-D248-2` | **表达式位：方法/泛型/自由函数调用返回值** | `decl_check` `substSelf` / `substTypeParamsStatic` / `expandTypeAlias` / `normalizeTy` + `ownership_checker#callApply` | 抽象调用保留 `T.Item`/`Self.Item`（`retMayBeView = true`，受 `assocNonView` 精化）；具体调用（`impl` `Self.Item`、自由 `Holder.Item`/`Foo<i64>.Item`、泛型实例化 `via_gt(Own)`）归一为实际绑定类型；`callApply` 仅当 `callRetTy === null \|\| isViewTy(callRetTy)` 时应用 `impl.ret` |
| `FC-D248-3` | **表达式与声明位：复合包装与结构体字段传染（`T.Item?`、`[]T.Item`、`Wrap<T.Item>`、`struct W { x: Holder.Item }`）** | `build.ts#coreType` + `types.ts#isView` | `struct WrapH { x: Holder.Item }` 字段归一为 `str` 自动触发结构体视图传染（`E0207`/`E0203`）；`ViewScope` 贯穿可空、切片、数组、元组、泛型实参 |
| `FC-D248-4` | **表达式位：`if` / `match` / 块尾表达式** | `ownership_checker.ts#checkBlock` / `originSet` | 无标注块尾产出视图投影（含 `impl` `Self.Item` 与 `Holder.Item`）准确触发 `E0202`/`E0203` |
| `FC-D248-5` | **语句位：`val`/`var` 绑定与覆写赋值** | `ownership_checker.ts#checkBind` / `checkAssign` | 经 `this.isViewTy` 识别所有未归一与归一后视图绑定并挂接 `Origin`；内层块逃逸到外层 `var` 报 `E0203`/`E0202` |
| `FC-D248-6` | **语句位：`return` 出口** | `ownership_checker.ts#checkRetView` | `fn via_gt -> T.Item`、trait 默认体 `-> Self.Item`、`impl` 体 `-> Self.Item`、自由函数 `-> Holder.Item` 均走 `this.isViewTy` 记录 `FlowImpl.ret` 并拦截局部逃逸 `E0207` |
| `FC-D248-7` | **语句位：`mut` 形参去向写入** | `ownership_checker.ts#checkAssign` + `flowContractEdges` `mutViewDests` | `mut dst: T.Item` / `impl` `mut dst: Self.Item` / 自由 `mut dst: OwnedBuf.Item` 写 `Place` 报 `E0203`，写 `In` 在调用方改源报 `E0202`；仅单级 `assocNonView` 或具体非视图 `Own.Item` 放行 |
| `FC-D248-8` | **模式解构位：`is` / `match` 枚举、可空与结构体解构** | `ownership_checker.ts` 模式绑定路径 + `types.ts#subst` | 解构 `Option<T.Item>` / `Wrap<T.Item>` / `WrapH` 产出绑定继承宿主 `Origin`；`subst` 正确替换 `Self.Item -> T.Item` |
| `FC-D248-9` | **类型兼容、字面量与 `E34` 门禁位** | `decl_check/context.ts`（`expandTypeAlias` / `isRigidAssocProj`） + `compat.ts` | 抽象投影按完整路径精确比较、0 `capability` skip；具体投影与 `impl` `Self.Name` 经 `expandTypeAlias` 归一，支持 `"hi"` 进 `Holder.Item`、`42` 进 `Own.Item` |
| `FC-D248-10` | **下游分析位：`isCompositeViewHolder`、`provenNonViewTy`、引用构造器 `Boxable`** | `ownership_checker.ts:2210, :2444` + `decl_check/bounds.ts:494` | 裸投影不误标 `!ro`；`provenNonViewTy` 自动失败关闭；`new heap a.get()` 随 `substSelf` 自动命中 `E0515` |

---

## 9. 探针维度与撤回变异计划（供第 1 步落地）

### 9.1 语料与单测维度
- **核心复现**：`D247` 复现例（`E0203`）与 `D248` `H21`/`H26` 收入 `spec_corpus`；
- **`D248` 具体投影与 `impl` `Self.Name` 矩阵**：全部 §5.2 补格（`impl` `Self.Item` 局部返回/静态 4 实参形态/`mut` 去向、自由 `Holder.Item` 4 形态/`mut` 去向、`struct WrapH { x: Holder.Item }` 传染、`Foo<i64>.Item` 4 形态，及对应 `i64` 正例 + `E0511-P2`）；
- **补充 #4/#5/#6 锁定用例**：跨模块同名 trait `dep.NvGt`（`Item: NonView`）vs `dep2.NvGt`（成员导入 + 模块限定）、多级投影 `T.It.Item` 失败关闭、配对 `.jni` 含无关错误不翻倍/不泄漏、同名 blanket impl 与固有方法不劫持 `Self.mid()`；
- **`flow_summary_tests.ts` 单测**：断言 `BadDef.leak` / `Tr.tag` / `via_gt -> T.Item` / `impl` `Self.Item` / `free_get -> Holder.Item` 的 `FlowImpl` 与 `assocNonView` 跨模块唯一名键。

### 9.2 撤回变异计划（每条独立分支 ≥ 1 刀，第 1 步导出副本逐刀验证全红）
- **M1（`D247-A` `Self` 哨兵与 `expandTraitSelfBounds`）**：撤回 `build.ts` `TraitDecl` `"Self"` → `D247` 复现语料变红；
- **M2（`D247-A` `FC-D247-2` 防 blanket/固有劫持）**：撤回 `calleeKey` 的 `curTypeParams` 跳过或 `builtinSig` 约束优先 → `P6` 探针变红；
- **M3（`D247-B` `calleeKey` `viaDefault` 分支）**：撤回 `viaDefault` 切 `trait.m` → `tag()`/`keep_first()` 正例变红；
- **M4（`D247-C` `.jni` `traitDefaultOnly` 隔离检查）**：撤回 `sema/check.ts` `.jni` 块（或去掉 `traitDefaultOnly`）→ 配对 `.jni` 负例/正例/`P5_jni_unrelated` 变红；
- **M5（`D248-A` `coreType` 单源 `resolveAssocChain` 归一 `impl` `Self.Name` 与具体投影）**：撤回 `build.ts#coreType` 对 `selfAlias.ast` 或 `isConcreteAssocProj` 的归一调用 → `P2_impl_self_item_local_view_bad`、`P2_struct_field_holder_item_ret_bad`、`P2_free_ret_own_item_all4_ok` 变红；
- **M6（`D248-B` `abstractNameMayBeView` 失败关闭 + `allTypeParams`）**：退化 `allTp` 为 `viewParams` 或对未解析投影返回 `false` → `D248_nonview_T_view_item_bad`、`P4_multilevel_proj_fail_closed_bad` 变红；
- **M7（`D248-B` `assocNonView` 跨模块唯一名精化）**：撤回 `assocNonView` 或改裸名建键 → `P4_xmod_qual_and_member_nv_ok` / `_same_name_non_nv_bad` 变红；
- **M8（`D248-B/C` `subst` 投影根替换 + `decl_check` 归一 + `callApply` 非视图守卫）**：撤回任一处 → `D248_self_item_in_default`、`D248_proj_inst_i64_ok`（`E34`）、`P2_via_gt_own_in_view_struct_ok` 变红。

---

## 10. 影响面预判与原型 v2 门禁实测（核对补充 #3）

### 10.1 导出副本 v2 全仓 `impact_scan` 实测（`5c2ac15b` 基准 vs 原型 v2 副本）
- 扫描文件：**4552** 个（可比 4552，内容不同 0），总耗时 131.5 秒；
- **相同**：**4549** 个；
- **新增拒绝**：**1** 个（规范本该拒，精确命中 `D247` 复现例，**0 误拒**）：
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn`（错误 `0 → 1`：`+ :6:44 E0203_VIEW_STRUCT_ESCAPE`）；
- **新增接受**：**0** 个；
- **其他诊断变化**：**2** 个（均为既有 `expect: E0515` 负例，错误 `1 → 2`，新增规范本该报的 `E0515`，**0 误拒**）：
  - `compiler/tests/spec_corpus/E0515/E0515-N43.jn`（`+ :15:30 E0515` on `new heap a.get()`）；
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_assoc.jn`（`+ :8:55 E0515` on `new heap own a.get()`）。

### 10.2 导出副本 v2 关键门禁实测（`regress --only E9,E16,E34,E36,E37,E40` + `patch_census`）
- `npm run typecheck`：**0** 错误；
- `E9`（语义）：✅ 52/52 通过；
- `E16`（规范语料）：✅ 1987 条（run 1958/1958，gap 25，known 4；含 `E0511-P2` 通过）；
- `E34`（能力缺口门禁）：✅ 2071 单元，接受 583，被接受单元 `capability` 跳过 **0** 次；
- `E36`（`typeOf` 写入冲突）：✅ 6572 单元，563687 次求值，冲突 **0** 个；
- `E37`（模块级状态登记守卫）：✅ 14/14 一致；
- `E40`（约束展开唯一入口守卫）：✅ 44 文件，未登记绕过 **0** 处；
- `patch_census.py`（原型 v2 相对基线）：7 列全部 **`+0`**（`S=51, F=21, T=6, R=282, W=104, K=36, G=9`）。

### 10.3 `impact-predict` 预判清单

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_repro/d247_default_body_bad_mut/case.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0515/E0515-N43.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_assoc.jn"
  ]
}
```

---

## 11. 编码实施与自检实测（IMPLEMENTING）

### 11.1 先红验证（TDD：先写用例跑红，再实现）
在修改任何编译器源码前，先落入 48 条规范语料（一分支一文件：`E0203-N30`～`N44`、`E0203-P8`～`P12`、`E0207-N67`～`N78`、`E0207-P25`～`P33`、`E0202-N93`～`N99`）与 `compiler/tests/sema/flow_summary_tests.ts` T53～T57，并在基线 `5c2ac15b`（第 0 步纯文档提交 `cd680938`，编译器零改动）上跑红：
- `flow_summary_tests.ts`：新增 **T53～T57 全部 5/5 FAIL**；
- `spec_corpus.ts --only E0202,E0203,E0207`：命中 275 条，run 232/275 通过，**43 条新增用例全红**（所有漏报格均未报预期码、正例误拒 `E0207`/`E0345`）。

### 11.2 落地实现与第 0 步核对补充落实（全部为根本解决，0 临时措施）
严格按 `D247` 默认体 `FlowImpl` → `D247` `calleeKey` 复用 → `D248` 单源归一与 `<assoc:...>` 哨兵编码顺序落地 12 个编译器源文件：
1. **核对补充 #1（专用哨兵编码与跨包带点标签）**：未归一投影改用专用哨兵 `<assoc:...>`（`borrow_cfg/types.ts` `assocProjName` / `isAssocProjName` / `parseAssocProj`），不再依赖 `name.includes(".")`；已修正 §3.2 原表述，并落跨包带点包标签正例 `E0203-P12`（根包 `[package].name = "my.app"`、`module case`、`struct Node` 与依赖包 `lib2` 同模块同名，实测唯一名 `Node~my.app::case` 含 ASCII `.`，检查 **0 错误**，撤回改回 `name.includes(".")` 立即报 `E0203` 变红）。
2. **核对补充 #2（`calleeKey` 与 `builtinSig` 共享解析精度）**：抽取共享函数 `resolveBoundMethodSig`（`borrow_cfg/types.ts`），仅当接收者经其声明的 trait 约束表解析到方法时，`builtinSig` 与 `calleeKey` 同步走 trait 约束 / `FlowContract`；未命中约束 trait 成员（如 blanket-only 方法）则回落 `selectMethodSig` 保留原有 `implId` 行为（`flow_summary_tests.ts` T57 直接断言锁死）。
3. **核对补充 #3（`P6` 干净锁定说明）**：在 Jenny 现行规则下，裸 `impl<T> Other for T` 恒报 `E0516` 且与同名 trait 方法重叠报 `E0317`，无法构成无杂码的 blanket-same-name 程序；因此 `FC-D247-2` 的无杂码实质锁定由 `E0203-N35`（`P6_inherent_same_name_bad`，0 杂码纯报 `E0203`）与 `flow_summary_tests.ts` T57 共同承担。
4. **核对补充 #4（保留 `build.ts` 原 `typeAliases` 表）**：未做等价换表重构，完整保留 `build.ts` 原有 `typeAliases` 模块级表，仅新增 `declIdx` 读取单源 `resolveAssocChain`，同步在 `state_reset.ts` 登记复位（模块级状态 14 → 15 项，E37 15/15 一致）。
5. **核对补充 #5（门禁口径）**：因改动 `src/state_reset.ts` 并新增 `declIdx` 模块级状态，实施期已按 SOP §5 例外条款完整运行 `regress.ts --full --with-cli`（含 2035 条 × 6 遍逐条起进程交叉校验），41/41 全部通过。
6. **核对补充 #6（`D256` 上报）**：`D256`（抽象关联类型投影被 `classify`/`storageClass` 判成 `trivial` 导致 `String`/`Vec` 重复 `own` 移交漏报 `E0201`、运行期 `[READ_MOVED]`，健全性 Major）已登记台账，本单不顺手修，并在交接单汇总与回执 `unexpected_notes` 中显式列出待用户定排期。

### 11.3 `calleeKey` 偏差收口清单（core/03 §3.6 第 2 行）
修复 `D247-B` 后，以下原仅因静态 `viaDefault` 回退 `FlowContract` 而被保守误拒的合法场景均按 core/03 §3.6 第 2 行转为接受，并全部落入规范正例锁定：
- `E0207-P25.jn`：安全默认方法 `fn tag(self) -> str { return "ok" }` 经临时值静态调用（原误报 `E0207` → 现 `exit=0` 且 `jrt` 实跑通过）；
- `E0207-P26.jn`：默认方法 `fn keep_first(self, other: Self) -> str { return self.get() }` 传具名 `a` 与临时 `other`（原误报 `E0207` → 现 `exit=0` 且 `jrt` 实跑通过）；
- `E0207-P27/`：配对 `.jni` 中安全默认方法 `tag()` 静态调用（原误报 `E0207` → 现 `exit=0`）；
- `E0207-P28/`：跨模块依赖 `dep.jni` 中安全默认方法 `tag()` 静态调用（原误报 `E0207` → 现 `exit=0`）。

### 11.4 撤回变异实测（9 刀独立分支，隔离临时副本逐刀全红）

| 变异刀 | 撤回位置 | 变红用例实测 | 结论 |
| :--- | :--- | :--- | :--- |
| `M1` | `build.ts` `TraitDecl` `"Self"` 哨兵与 `expandTraitSelfBounds` | `E0203-N30`/`N31`/`N32`（缺 `E0203`） | ✅ 全红 |
| `M2` | `types.ts` `resolveBoundMethodSig` 直接返 `null` | `E0203-N28`/`N30`/`N31`/`N35`（缺 `E0203`） | ✅ 全红 |
| `M3` | `ownership_checker.ts` `calleeKey` `ms.ms.viaDefault` 分支 | `E0207-P25`/`P26`（多 `E0207`）、`E0207-N71`（缺 `E0207`） | ✅ 全红 |
| `M4` | `sema/check.ts` 配对 `coreBps` 默认方法体检查 | `E0203-N36`（缺 `E0203`） | ✅ 全红 |
| `M5` | `build.ts` `coreType` 撤回 `impl` `Self.Name` 的 `resolveAssocChain` 归一 | `E0203-P10`（多 `E0207`） | ✅ 全红 |
| `M6` | `types.ts` `abstractNameMayBeView` 退化为 `viewParams.has(proj.root)` | `E0207-N72`（缺 `E0207`） | ✅ 全红 |
| `M7` | `types.ts` `abstractNameMayBeView` 撤回 `assocNonView` 精化 | `E0203-P8`/`P9`（多 `E0203`） | ✅ 全红 |
| `M8` | `decl_index.ts` 单源 `resolveAssocChain` 直接返 `null` | `E0207-N67`～`N69`、`E0207-P31`（多 `E0345`） | ✅ 全红 |
| `M10` | `types.ts` `parseAssocProj` 撤回 `<assoc:...>` 改回按普通 `.` 切分 | `E0203-P12`（`Node~my.app::case` 误报 `E0203`） | ✅ 全红 |

### 11.5 全量门禁与自检实测汇总
- **复现探针**：
  - `d247_default_body_bad_mut/case.jn`：`check` 报 1 条 `E0203_VIEW_STRUCT_ESCAPE`（`:6:44`，`place:self`）；
  - `run_probes.mjs . --only=H2`：**10/10 符合**（`H21` 报 `E0202, E0207`；`H26` 报 `E0202, E0203`；`H20`/`H22`～`H25`/`H27`～`H29` 均保持 OK）；
- **TypeScript 类型检查**：`cd compiler && npm run typecheck` → **0 错误**；
- **`flow_summary_tests.ts`**：**57 / 57 全部通过**（含 T53～T57 与 9 条新增正例 `jrt` 实跑通过）；
- **四项 `*-check` + 全量回归 + `--with-cli` 交叉校验**：`cd compiler && node tools/regress.ts --full --with-cli` → **41 / 41 全部通过**（含 `E1 grammar-check`、`E2 diag-check`、`E3 attr-check`、`E26 builtin-check`、`E16` 规范语料 2035 条 `run 2006/2006`、`E34` 能力缺口 2119 单元 `capability` 跳过 **0** 次、`E36` `typeOf` 写入冲突 **0** 个、`E37` 模块级状态 15/15 一致、`E40` 约束展开 0 绕过、`E16x --full --with-cli` 2035 条 × 6 遍含逐条起进程差异 **0**）；
- **覆盖目录核对**：`cd compiler && node tools/regress.ts --catalog` → **309 / 309 一致**；
- **新种子差分模糊**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 2026112501` → 语料种子 1889、变异体 2370、参考执行 358944 步，**健全性缺陷 0（内存）/ 0（类型）**，不可达语句变多 0；
- **全仓影响面对比（`origin/develop` vs 当前树）**：可比 4552 文件（新增语料 60 文件）→ **相同 4549，新增拒绝 1（`d247_default_body_bad_mut/case.jn`），新增接受 0，其他诊断变化 2（`E0515-N43.jn`、`a8_assoc.jn`）**，与 `impact-predict` 100% 吻合，预期外变化 **0**；
- **补丁指标**：`python3 docs/tests/patch_census.py compiler` → `S=51, F=21, T=6, R=282, W=104, K=36, G=9`（相对起点 **7 列全 `+0`**）；
- **文档审计**：`node compiler/tools/docs_audit.ts` → **失效链接 0 个（140 个文件）**；
- **预检门禁**：`node tools/preflight.ts --task T-20261125-d247-d248-trait-flow-origin --base origin/develop` → 提交态实跑确认退出码 `0`（见最终提交后复核）。

### 11.6 没做 / 交接
- 不改现行规范（`core/03`、`next/01`）、不改 `FlowImpl`/`FlowContract` 公开格式、不碰 Arena 与 `jrt`；
- 按交接单排除 `D249`～`D252`、`D242`、`D127`、`D232`；
- 本单扫描/核对中发现并登记的不同根因既有问题不顺手修、留待用户排期：**`D254`**（Minor，多层投影 `T.It` 调约束方法 `E0348`）、**`D255`**（Minor，`predicates.ts` 8 谓词截末段撞同名 `struct Item` 与 `showType` 末段显示）、**`D256`**（**健全性 Major**，抽象关联类型投影 `T.Item` 被 `classify`/`storageClass` 判成 `trivial` 导致 `String`/`Vec` 重复 `own` 移交漏报 `E0201` 并在运行期触发 `[READ_MOVED]`）。

---

## 12. 返工实施与自检实测（REWORK：R1 / R2 / R3）

针对第 1 轮独立验收报告（[`2026-11-25_d247_d248_trait_flow_origin_acceptance.md`](../../tests/2026-11-25_d247_d248_trait_flow_origin_acceptance.md) §7）提出的 R1、R2、R3 返工项，按 `plan → log → tests` 顺序完成先红后绿、根本修复与全量复测。

### 12.1 返工先红验证（在返工前代码 `96d3062e` 上实测）
修改编译器源码前，先新增 7 条单分支规范语料（`E0345-P83.jn`、`E0203-P13.jn`、`E0207-P34/`、`E0207-N79/`、`E0345-N318.jn`、`E0345-N319.jn`、`E0345-N320.jn`，共 9 个 `.jn`/`.jni` 文件）与单测 `flow_summary_tests.ts` T58，并在 `96d3062e` 上实测跑红：
- `flow_summary_tests.ts` **T58 FAIL**（`B27` 期望 `E0345_TYPE_MISMATCH`，实际无诊断）；
- `E0345-P83.jn`（两 trait 同名 `Item` 正例，对应 `B26`）：红（误报 2 条 `E0345`）；
- `E0203-P13.jn`（`HS` 实现 `Gt`/`Gn` 且 `Gn.Item: NonView`，对应 `B01`）：红（误报 `E0345`）；
- `E0207-P34/case.jn`（同模块配对 `.jni`/`.jn` + 泛型投影返回正例，对应 `B24`）：红（误报 `E0345`）；
- `E0207-N79/case.jn`（同模块配对 `.jni`/`.jn` + 临时 `OwnedBuf` 反例，对应 `B25`）：多报无关 `E0345`（由 T58 精确码集断言锁红）；
- `E0345-N319.jn`（两 trait 同名 `Item` 类型混淆，对应 `B27`）：红（零诊断通过）；
- `E0345-N320.jn`（双 trait 真歧义具体投影 `OwnedBuf.Item` 进 `OwnedBuf` 位）：红（零诊断通过，退化为宿主名义类型）；
- `E0345-N318.jn`（单 trait 对照 `B28`）：已报 `E0345`（第 1 轮已修）。

### 12.2 返工改动（全部根本解决，0 临时措施，0 补丁指标增量）
1. **R1（调用点/Self 投影代换保留归属 trait + 同模块配对 `.jni`/`.jn` 绑定去重）**：
   - `compiler/src/core/ast.ts`：`TypeName` 新增只读元信息字段 `projTrait?: string` 并加入 `NON_CHILD_KEYS`（同步更新 `tests/core/typed_core_tests.ts` 的 `NON_CHILD_KEYS` 列表）；
   - `compiler/src/verify/decl_check/decl_index.ts`：
     - 新增 `assocTraitOfParam` / `assocTraitLookup`：经唯一约束展开入口 `expandTypeParamConstraints(tp, idx.boundAliasCtx)`（过 `E40` 守卫）求形参上唯一声明该关联类型的 trait 唯一名（0 或 ≥2 个 trait 声明同一关联类型时返回 `undefined` 保持歧义）；
     - `ImplEntity` 记录声明模块键 `modKey`；`resolveAssocBinding` 在判 `resolved.length !== 1` 前，对同模块配对 `.jni`/`.jn` 重复登记的同一 `(modKey, trait, resolvedTypeKey)` 绑定合并去重（绝不合并不同 trait 如 `Gt`/`Gn`，也不合并 `.jni`/`.jn` 绑定类型不一致的情形）；
   - `compiler/src/verify/decl_check/type_utils.ts`：`replaceProjHead`、`substTypeParamsStatic`/`substTypeParams`、`substSelf` 保留并传播 `projTrait`；
   - `compiler/src/verify/decl_check/bounds.ts`、`call_sig.ts`、`operators.ts`、`check.ts`、`synth.ts`、`unprovable.ts`、`decl_rules.ts`、`context.ts`、`ctfe.ts`、`borrow_cfg/build.ts`：
     - 全部 `substTypeParams` 调用点传入 `assocTraitLookup(dc.in.idx)`；`findTraitBoundMethodWithTrait` / `findTraitBoundOperatorWithTrait` 与 `memberCallSig` / `impl` 关联函数将归属 `traitKey` 传入 `substSelf`；
     - `FnCtx` 补 `selfTraitKey`（由 `decl_rules.ts#visitFn` 从 `impl Tr for S` 传入），使 `expandTypeAlias`、`normalizeTy` 与 `borrow_cfg/build.ts#coreType` 统一将 `projTrait` / `selfTraitKey` 透传给 `resolveAssocChain`。
2. **R2（未归一具体投影全面失败关闭，一并收口 `D257`）**：
   - `type_utils.ts#isUnresolvedConcreteProj`、`context.ts#isUnresolvedImplSelfProj`：识别经 `normalizeTy` 仍未归一的具体宿主投影（如双 trait 真歧义 `OwnedBuf.Item` 或缺绑定的 `Host.Missing` / `i64.Missing` / `impl` 体未解 `Self.Missing`）；
   - `compat.ts#compatCo` / `typeSame` 与 `context.ts#unknownTypeName`：对未归一具体投影一律失败关闭（返回 `null`/`false` 报 `E0345`，不跳过 `capability`，绝不退化成 `nomName` 宿主名义类型）；
   - `impl_pat.ts#matchPat` / `recvBucketOf`、`type_utils.ts#recvKeyOf`、`call_sig.ts#memberTyOf` / `lvalueType`、`context.ts#tyNoteKey`、`ctfe.ts#showType`：阻止未归一具体投影在方法解析、字段解析、实例化键和诊断显示中退化为宿主类型（诊断清晰显示 `OwnedBuf.Item`）。
   - `D257` 已随本单返工一并根本修复（不留遗留，待独立验收复核关闭）。
3. **R3（文档与注释修正）**：
   - 已修正本日志 §11.1（明确 `5c2ac15b` / `cd680938` 关系）、§6.1 第 8～9 条与 §3.2（统一为保留原 `typeAliases`、新增 `declIdx`、`state_reset` 15 项）、§6.2(a) `build.ts` 行（改为 `<assoc:...>` 专用哨兵说明）；
   - 已将 `compiler/src/verify/decl_check/decl_index.ts` 中错挂在 `resolveAssocBinding` 上方的 `/** 固有 impl 提供者：覆盖 forType 的固有 impl 中名为 mem 的方法 */` 注释挪回 `inherentProviderFor` 上方。

### 12.3 返工撤回变异实测（`M11`～`M13`，隔离临时副本逐刀全红）

| 变异刀 | 撤回位置 | 变红用例实测 | 结论 |
| :--- | :--- | :--- | :--- |
| `M11` | `type_utils.ts#replaceProjHead` 撤回 `projTrait` 写入 | `E0345-P83.jn` 误报 2 条 `E0345`（`Holder.Item` 不能进入 `str`/`i64`） | ✅ 红 |
| `M12` | `decl_index.ts#resolveAssocBinding` 撤回配对 `.jni`/`.jn` `seenPaired` 去重 | `E0207-P34/case.jn` 误报 `E0345`（`Holder.Item` 不能进入 `str`） | ✅ 红 |
| `M13` | `compat.ts#compatCo` 撤回 `isUnresolvedConcreteProj` 失败关闭支 | `E0345-N320.jn` 零诊断通过（退化为 `OwnedBuf`） | ✅ 红 |

### 12.4 返工全量实测汇总（提交前终态实测）
- **独立验收 50 格留出探针**：`node docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs --verbose` → **50 / 50 与期望一致**（`A01`～`A18` 20/20、`B01`～`B28` 30/30；`B01`/`B24`/`B26` 零诊断且 `jrt` 跑通，`B21`/`B25` 仅报期望码无 `E0345`，`B27`/`B28` 报 `E0345`）；
- **`D236` 留出探针 `--only=H2`**：**10 / 10 与期望一致**；
- **TypeScript 类型检查**：`cd compiler && npm run typecheck` → **0 错误**；
- **`flow_summary_tests.ts`**：**58 / 58 通过**（含 `T58`）；
- **全量回归与覆盖目录**：`cd compiler && node tools/regress.ts && node tools/regress.ts --catalog` → **40 / 40 通过**（`E16` 规范语料 2042 条 `run 2013/2013`、`E31` 带类型 Core 21 passed、`E34` 能力缺口 2126 单元 `capability` 跳过 **0** 次、`E36` `typeOf` 写入冲突 **0** 个、`E37` 模块级状态 15/15 一致、`E40` 约束展开 44 文件 0 绕过；本轮返工未改动 `state_reset.ts` / `spec_corpus.ts` / `regress.ts` 或新增模块级状态，按 SOP §5 跑常规回归），**覆盖校验 309 / 309 一致**；
- **新种子差分模糊**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 2026112502` → 语料种子 1896、变异体 2413、参考执行 418870 步，**健全性缺陷 0（内存）/ 0（类型）**，R5b 不可达语句变多 0；
- **全仓影响面对比（`origin/develop` vs 当前树）**：可比 4552 文件（本单累计新增 `.jn`/`.jni` 语料文件 68 个，含返工新增 9 个）→ **相同 4549、新增拒绝 1（`d247_default_body_bad_mut/case.jn`）、新增接受 0、其他诊断变化 2（`E0515-N43.jn`、`a8_assoc.jn`）**，与 §10.3 `impact-predict` 100% 吻合，预期外变化 **0**；
- **补丁指标**：`python3 docs/tests/patch_census.py compiler` → `S=51, F=21, T=6, R=282, W=104, K=36, G=9`（相对起点 **7 列全 `+0`**）；
- **文档审计**：`node compiler/tools/docs_audit.ts` → **失效链接 0 个（140 文件）**；
- **预检门禁**：`node tools/preflight.ts --task T-20261125-d247-d248-trait-flow-origin --base origin/develop` → 提交态实跑确认退出码 `0`。

---

## 流程摩擦

无
