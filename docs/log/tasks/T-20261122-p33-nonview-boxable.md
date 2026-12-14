# 任务日志：T-20261122-p33-nonview-boxable

- **Agent**：agy-code
- **状态**：🔎 自检通过，待独立验收
- **来源**：[`docs/handoff/T-20261122-p33-nonview-boxable.md`](../../handoff/T-20261122-p33-nonview-boxable.md)（批次 `B-20261122-s2-wave0`，依赖 `T-20261122-d72-d226-cleanup`）
- **分支和起点**：`orch/T-20261122-p33-nonview-boxable`，当前基线 `92f637f8`（对照基准 `origin/develop` `910a192f`）
- **依据**：提案 [`P-33`](../../design/archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md) 附录 F（拍板结论：Q1–Q8 全定，**Q8 统一命名为 `NonView`**，不改提案正文）与正文 §3/§4/§5；台账 [`D125`/`D127`/`D128`/`D231`/`D232`](../../ledger/compiler.md)、[`G-32`](../../ledger/spec_gap_ledger.md)；[`implementation_sop.md`](../../rules/implementation_sop.md) §4.2。

---

## 第 0 步：触点扫描与结构设计卡（`STEP0_IMPL`，未改实现代码）

### 1. 基准实测与触点扫描（SOP §4.2 第 1 项）

#### 1.1 当前基线（`92f637f8`）实测数据

| 检查项 | 命令 | 实测结果（`92f637f8`） |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `cd compiler && npm run typecheck` | 通过（0 错误） |
| 约束入口守卫（E40） | `cd compiler && node tools/bound_entry_guard.ts` | 通过：扫描 39 文件，0 未登记绕过（3 处白名单豁免，命中 5 行） |
| 模块级状态守卫（E37） | `cd compiler && node tools/state_guard.ts` | 通过：自测 22/22；扫描 14 项模块级状态，登记 14（11 重置、3 豁免） |
| 内建真值源校验 | `cd compiler && node src/jenny.ts builtin-check` | 通过：54 类型 / 3 错误 / 50 常量 / 352 方法全部一致 |
| 诊断真值源校验 | `cd compiler && node src/jenny.ts diag-check` | 通过：134 诊断码 / 21 别名 / 23 panic 名称全部一致 |
| `patch_census` 基线 | `python3 docs/tests/patch_census.py compiler` | `S=51, F=22, T=6, R=271, W=103, K=36, G=9` |
| `NonView` / `Boxable` 命名冲突扫描 | 全仓检索 `\b(NonView\|Boxable)\b`（`compiler/src/`、`library/`、`benchmarks/`、`compiler/tests/spec_corpus/`） | **0 命中**（无标识符冲突） |

> 注：本轮仅执行第 0 步，尚未改动编译器实现，全量回归 `node tools/regress.ts` 与 `preflight.ts` 在编码实现阶段提交前实跑，目标值（待实测）为全部通过且退出码 `0`。

#### 1.2 提案 §5 触点逐项核实与漂移/补漏清单

以下全部文件与行号均在 `HEAD` `92f637f8` 逐行核实；**加粗**标出相对提案 §5 的行号漂移或新发现的关键触点：

| 类别 | 文件与当前行号（`92f637f8`） | 核实结论与发现的漂移/遗漏 |
| :--- | :--- | :--- |
| **内建真值源** | `library/builtin/marker.jni:1-58` | 新增 `pub trait NonView {}`、`pub trait Boxable: NonView {}`（`@builtin(marker_trait, auto_derive = "true")`）；`Send`、`Sync`、`SharedValue`、`TrivialCopy` 声明 `: NonView`（Q1 + `G-32`）。 |
| **内建真值源** | `library/builtin/vec.jni:1-210`、`slots.jni:1-145`、`domains.jni:1-155` | 按提案 §3.4 第 1 条补 `NonView` / `Boxable` 约束（命名用 `NonView`）。**注**：`library/builtin/scalars.jni:1070-1074` 中内部占位 `HeapBox<T>` 不在交接单要求改动的蓝图列表中，且独立解析有 149 条 `E0105` 跳过 sema，保持不动。 |
| **内建索引与生成** | `compiler/src/sema/builtin_index.ts:1-432`、`builtins.ts:1-120`、`builtin_sync.ts:840-930` | 由 `builtin-sync` 自动同步 `marker.jni` / `vec.jni` / `slots.jni` / `domains.jni` 进 `BASE_BUILTIN_INDEX.decls.structs/enums` 与 `BUILTIN_TRAIT_SUPERTRAITS`。需核对 `builtin_index.ts` 中自动标记常量集合（含 `NonView`、`Boxable`）是否统一由真值源派生，避免硬编码分叉。 |
| **核心降糖** | `compiler/src/syntax/core_decl/index.ts:341-350` | 当前对非 `.jni` 的任何 `TraitDecl.supertraits` 一律报 `E0105`（P-31 #18）。需放行白名单 `USER_ALLOWED_SUPERTRAIT_MARKERS = new Set(["NonView", "Boxable"])`（仅单段、无类型实参），其余超 trait（用户 trait、协议 trait 如 `Eq`、未放开标记如 `Send`、约束别名、带路径/类型实参）继续报 `E0105`。 |
| **约束闭包唯一入口** | `compiler/src/verify/bound_alias.ts:1-604` | 新增 `userTraitSupertraits?: ReadonlyMap<string, readonly string[]>`（以 `DeclKey` 唯一名为键）到 `BoundAliasContext` 与 `ClassifyOptions`；`addTraitWithSupertraits` 同时对 `getBuiltinSupertraits` 与 `userTraitSupertraits` 做传递 BFS 闭包；导出 `collectUserTraitSupertraits`、`expandTraitSelfBounds`、`expandTraitSupertraits`。**新发现**：须同步更新全部 4 处真实 `BoundAliasContext` 构造点——`decl_check/decl_index.ts:99,240`、`verify/bound_alias.ts:554`（`buildBoundAliasContextFromFiles`）、`verify/effect_inferencer.ts:269`、`backend/js/gen.ts:333,694`。 |
| **约束入口守卫（E40）** | `compiler/tools/bound_entry_guard.ts:1-117` | `PATTERNS` 增加 `supertraits`，强制仅 `verify/bound_alias.ts` 读取 `TraitDecl.supertraits`（既有 `walkTypes` 豁免已覆盖 `bounds.ts:935`）。 |
| **蓝图签名对齐** | **`compiler/src/frontend/blueprint_signature.ts:408`**（新发现） | `traitDiffs` 当前未比对 `TraitDecl.supertraits`，须经 `bound_alias.ts` 辅助函数纳入比对，确保 `.jni` / `.jn` 两侧 `: NonView` / `: Boxable` 声明不一致时报错。 |
| **语义谓词单源** | `compiler/src/verify/predicates.ts:1-765` | 1）`paramAnswer("isView", bounds)` 纳入 `NonView` / `Boxable` / `TrivialCopy`（同步 `G-32` A）与既有 `Send` / `Sync` / `SharedValue`，同步更新 `arenaStorable` 分支注释与判定；2）复用 `isView` 导出 `nonViewType(ix, t, strictParams)` 与 `boxableType(ix, t, strictParams)`（零平行递归）；3）**新发现 `classifyStorage`（`:623-628`）**：无约束类型形参 `T` 当前默认归 `"unique"`，若直接用于 `UniqueMove` 会令 `W<T>` 误满足 `UniqueMove`；改为返回 `"param_unknown"`（仅在约束闭包含 `UniqueMove` 或存在具体 `"unique"` 字段/`hasUserDrop` 时 `uniqueMoveType` 才返 `"yes"`，同时保持 `trivialCopyType` / `sharedValueType` / `trivialCopyBlame` 行为完全不变）。 |
| **泛型约束与定义处检查** | `compiler/src/verify/decl_check/bounds.ts:281-425, 727-939` | **行号漂移与新发现（4 项）**：<br>1）提案提及的 `checkGenericTypeArgs` 并非独立函数，泛型类型实参校验内联在 `walkTypes` 的 `:886-910`；`satisfiesTrait` 在 `:281-425`，`RefType` 检查在 `:777-791`，`inDynTarget` 在 `:839-856`；<br>2）**`Vec`/`SlotBuf` 不在 `idx.structs` 中**（`decl_index.ts:151-165` 仅载入 `Range`/`RangeInclusive`，`SlotPut` 在 `idx.onlyEnums`）。不可把 `Vec`/`SlotBuf` 塞入 `idx.structs`（会破坏 `patterns.ts:399` 的 `E0315` 并令 `predicates.ts:242` 折叠内部 `ptr<T>`），而应在 `bounds.ts:886` 查找 `idx.structs.get(nomName(t)) ?? idx.onlyEnums.get(nomName(t)) ?? idx.typeAliases.get(nomName(t)) ?? (t.path.length === 1 ? BASE_BUILTIN_INDEX.decls.structs[head] : undefined)`（顺带从裸名 `head` 切到 `nomName(t)`，满足多文件 `DeclKey` 隔离）；<br>3）**`bounds.ts:297` `Self` 与关联类型 `A.Out` 绕过**：`if (n === "<opaque>" || n === "Self") return true;` 会放过 `trait Rep { fn all(self) -> Vec<Self> }`，且两段路径 `A.Out` 当前落入未知类型返 `true` 放过 `a8_assoc.jn`；<br>4）**`bounds.ts:291-293` 既有 `TrivialCopy` 缺陷**：误传 `dc.state.ctx.typeParams` 而非形参 `tpBounds`，且跳过 `tpSets`（类型集）。 |
| **`new` 表达式与声明规则** | `compiler/src/verify/decl_check/check.ts:1265`、`decl_rules.ts:214,660`、`type_utils.ts:337` | 1）`check.ts:1265`（无显式类型标注的 `NewExpr`）调用 `bounds.ts` 导出的共享辅助 `checkRefCtorInnerBoxable`；2）`decl_rules.ts:214`（`checkTraitImpl`）对用户 trait 声明的标记超 trait 校验 `d.forType` 满足 `NonView`/`Boxable`（不满足报 `E0515`）；`decl_rules.ts:660` 同步 `Self` 约束；3）`type_utils.ts:337`（`nestedRefAfterSubst`）补充检测经泛型类型别名展开后进入非 `shared` 引用构造器内层的视图（如 `HB<str>`，排除 `heap dyn`/`heap fn`），统一报 `E0305`（Q4-A1）。 |
| **所有权与视图容器检查** | `compiler/src/verify/ownership_checker.ts:565-570, 2547-2577` | 1）`viewParams`（`:565-570`）排除 `NonView`、`Boxable`、`Send`、`Sync`、`SharedValue`、`TrivialCopy`（均由 `bound_alias.ts` 自动闭合进 `fn.typeParamBounds`）及 `BUILTIN_TYPE_SET_ALIASES`；2）`checkViewContainer`（`:2547-2577`）以 `EMPTY_PARAMS` 调用 `isView`，避免泛型位（`Vec<T>`/`heap T`）与 `decl_check` 叠报 `E0203`，同时保持具体 `Vec<str>`/`heap str` 的 `E0203` 诊断码与 span 完全不变。 |
| **谓词单元测试** | **`compiler/tests/predicates/run_tests.ts:366`**（新发现） | 该行当前断言 `expectIn(tc, "isView", "T", "deferred")`，随 `G-32` 裁定 A（`TrivialCopy: NonView`）须同步改为 `"no"`，并补充 `nonViewType` / `boxableType` / `UniqueMove` 单元测试。 |
| **规范卷与诊断文案** | `next/00 §1.7.1:161-189, 附录 A:598-600`、`next/01 §1.1:17-65, §1.2:67-100, §3.1:409, §4.1:494-524`、`core/01 §8:269-282`、`core/02 §1:15-33`、`core/03 §1.3:53-59, §3.1:131`、`core/04 §5.1:231`、`next/08:83,121,141,143` | 按提案 §5.1 与交接单要求同批切换；`core/03 §3.1:131`（交接单笔作 §3.3，实测在 `core/03_ownership_and_borrowing.md:131` 属于 `§3.1`，§3.3 并不存在——**记录行号精确锚点**）回改为“按位复制的值（`TrivialCopy` 或视图，以及由它们组成的记录）”，并核实 `E0207-N25`、`E0207-N28` 经 `borrow_cfg/types.ts:423`（`placeCanEscape` → `storageClass`）保持判定完全不变。 |

---

### 2. 全流水线触点与平行状态核对（SOP §4.2 第 2、3 项）

#### 2.1 全流水线单源核对

| 流水线阶段 | 本单触及内容 | 是否新增平行状态表 / 模块级可变状态 / 裸名表 |
| :--- | :--- | :--- |
| 1. 词法 / 表面语法 (`syntax/`) | 无改动（`TraitDecl.supertraits` 文法已存在） | **否** |
| 2. 核心降糖 (`syntax/core_decl/index.ts`) | 仅把用户 `TraitDecl.supertraits` 门禁从“全拒 `E0105`”放宽为只读常量白名单 `NonView` / `Boxable` | **否** |
| 3. 蓝图签名比对 (`frontend/blueprint_signature.ts`) | `traitDiffs` 经 `bound_alias.ts` 比对 `supertraits` | **否** |
| 4. 名称解析 (`resolve/resolver.ts`) | 仅消费 `BASE_BUILTIN_INDEX` 自动同步新增的 `NonView` / `Boxable`（无需改解析表） | **否** |
| 5. 约束闭包 (`verify/bound_alias.ts`) | 在既有 `BoundAliasContext` 上增加只读 `userTraitSupertraits`（以 `DeclKey` 唯一名为键），所有超 trait 展开仍走唯一入口，由 `E40` 守卫锁死 | **否**（复用现有每次编译构建的不可变上下文，0 模块级可变状态） |
| 6. 语义谓词 (`verify/predicates.ts`) | 新增纯函数 `nonViewType` / `boxableType` 直接复用 `isView`；调整 `paramAnswer("isView")` 与 `classifyStorage` 无约束形参分支 | **否**（0 模块级可变状态，0 平行类型递归） |
| 7. 声明与约束检查 (`verify/decl_check/`) | `bounds.ts` 统一 `satisfiesTrait`、定义处 `walkTypes`、`inDynTarget`、`Q2-A` 去重与泛型别名展开；`check.ts` 复调 `bounds.ts` 共享函数检查 `NewExpr`；`decl_rules.ts` 校验 `impl` 超标记与 `Self`；`type_utils.ts` 补别名展开视图检测 | **否**（`bounds.ts:886` 统一按 `nomName(t)` 查既有索引 + 只读 `BASE_BUILTIN_INDEX`） |
| 8. 所有权与借用 CFG (`verify/ownership_checker.ts`、`borrow_cfg/`) | 仅更新 `viewParams` 标记排除列表与 `checkViewContainer` 传 `EMPTY_PARAMS`；`borrow_cfg/types.ts` 与 `build.ts` 不改 | **否** |
| 9. 效应推理 / JS 后端 (`effect_inferencer.ts`、`backend/js/gen.ts`) | 仅在构造 `BoundAliasContext` 时透传 `userTraitSupertraits` | **否** |

结论：**本单不新增任何模块级可变状态（`E37` 保持 14 项登记不变），不新增任何平行状态表，不新增任何按裸名建表的索引。**

#### 2.2 AST 节点构造与浅拷贝清单（SOP §4.2 第 3 项）

- 本单 **不新增任何 AST 节点种类或字段**。`TraitDecl.supertraits` 已在以下全部节点/降糖/打印位置就绪，经 `grep` 核对无浅拷贝丢失路径：
  - `compiler/src/syntax/surface_ast.ts:775`（表面 AST `TraitDecl.supertraits`）
  - `compiler/src/core/ast.ts:918`（核心 AST `TraitDecl.supertraits`）
  - `compiler/src/syntax/core_decl/index.ts:384`（降糖构造，原样透传 `supertraits`）
  - `compiler/src/syntax/ast_printer.ts:634`（AST 打印，已输出 `supertraits`）
  - `compiler/src/verify/decl_check/bounds.ts:935`（`walkTypes` 已遍历 `supertraits`）

---

### 3. 结构方案（改什么 / 不改什么 / 反平行论证 / 修法性质）

#### 3.1 六项核心结构方案与零平行判定论证

1. **`NonView` / `Boxable` 与 `predicates.ts` 的 `isView` 共用唯一结构递归**
   - `predicates.ts` 保持 `isView` 为视图判定的唯一结构递归；`paramAnswer("isView", bounds)` 判定：若约束闭包含 `NonView`、`Boxable`、`Send`、`Sync`、`SharedValue`、`TrivialCopy` 之一则返回 `"no"`，否则返回 `"deferred"`（与 `G-32` 裁定 A 一致，同时同步更新 `arenaStorable` 中“无 `TrivialCopy` 排除视图”的旧注释）。
   - 新增两个薄包装纯函数，绝不另写一份类型树递归：
     - `nonViewType(ix, t, strictParams = false)`：直接委托 `isView`；当 `strictParams = true` 时，仅把“在 `ix.typeParams` 中已登记但约束未排除视图的泛型形参”从 `"deferred"` 提升为 `"yes"`（从而 `nonViewType` 返回 `"no"`），而**未知/外部/错用 trait 名（如 `Vec<Eq>`、`Vec<NoArg>`）以及自递归结构（`struct Tree { kids: Vec<Tree> }`）仍保持 `"deferred"`**，避免向 `E0343-N3`、`E0347-N3` 叠报假 `E0515`。
     - `boxableType(ix, t, strictParams = false)`：先按防环方式剥离单目标 `typeAlias`；若顶层为 `TypeRef`、`TypeNullable`、`TypeResult` 直接返回 `"no"`；若为 `ix.typeParams` 中的裸类型形参 `T`，要求 `bounds.has("Boxable")`（无则返 `"no"`）；其余全部类型（含具名 `struct`/`enum`、`[N]T`、元组、标量、`String`、容器等）直接委托 `nonViewType(ix, t, strictParams)`。
2. **`satisfiesTrait` 统一 7 项内建自动标记（同批修 `D231`）+ `Self` + 关联类型 `A.Out` + `tpSets`**
   - 在 `bounds.ts` 的 `satisfiesTrait(dc, ty, traitName, tpBounds, tpSets)` 中，把 `NonView`、`Boxable`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync` 收拢到同一内建自动标记派发逻辑：
     - 先用 `tpBounds` 与 `tpSets`（逐候选求交：若 `<T: Int>` 的全部候选均满足某自动标记，则把该标记合入 `predIx.typeParams` 对 `T` 的约束集，顺带修好 `bounds.ts:292` 原 `TrivialCopy` 误读 `dc.state.ctx.typeParams` 且忽略 `tpSets` 的旧缺陷）构造 `predIx`；
     - 分别委托 `nonViewType(..., true)`、`boxableType(..., true)`、`trivialCopyType`、`sharedValueType`、`uniqueMoveType`（基于 `classifyStorage` 区分无约束形参 `"param_unknown"` 与真实 `"unique"`）、`sendType`、`syncType`；判定 `!== "no"`（确保未解名/递归类型不误报，无约束形参与具体违规类型一律 `"no"` 失败关闭）；
     - 修正 `bounds.ts:297`：`n === "Self"` 时若 `tpBounds.has("Self")` 则校验 `tpBounds.get("Self")!.has(traitName)`（在 `walkTypes` 进入 `TraitDecl` 时由 `expandTraitSelfBounds` 注入 `Self` 约束；在 `ImplDecl` 中将 `Self` 替换为实现目标类型），不再无条件放行；
     - 补齐关联类型投影 `A.Out`（`t.kind === "TypeName" && t.path.length >= 2 && tpBounds.has(t.path[0])`）：解析 `A` 约束 trait 上的 `AssocTypeDecl`，经 `expandAssocTypeBounds` 展开约束并检查是否含 `traitName`，封死 `a8_assoc.jn` 绕过路径。
3. **定义处检查单一入口（签名、字段、函数体标注、`NewExpr`）**
   - **类型位置**统一收口于 `bounds.ts` 的 `walkTypes`：
     - 容器/泛型类型实参位（`:886-910`）：按 `nomName(t)` 查 `idx.structs` / `idx.onlyEnums` / `idx.typeAliases`，未命中且单段时回查 `BASE_BUILTIN_INDEX.decls.structs[head]`（读取 `Vec<T: NonView>`、`SlotBuf<T: NonView>` 与 `SlotPut<T: NonView>` 蓝图约束，无需把内部布局塞进 `idx.structs`）；
     - 引用构造器位（`:777-791` `TypeRef`）：调用共享辅助 `checkRefCtorInnerBoxable(dc, ctor, innerTy, span, tpBounds, tpSets, inFnBody)`；明确豁免 `heap dyn`、`heap fn`、`gc dyn`、`gc fn`、`arena str`（合法擦除载体与 arena 字符串）以及 `shared`（`E0109` 门禁内，按 Q3 留待 v0.4）；对内层含泛型形参或 `Self`/`A.Out` 的位置检查 `Boxable`，缺失报 `E0515`（带定制原因与改写/约束别名提示）；对具体视图内层，函数内维持 `ownership_checker` 报 `E0203`，结构体/枚举字段内（`ownership_checker` 不遍历）直接报 `E0203` 防止 `struct Bad { v: heap str }` 漏网。
   - **无显式类型标注的 `NewExpr`**（`check.ts:1265`）：`new heap own x` / `new handle own x`（非 `ClosureExpr` 且非 `dyn` 擦除目标）直接复调 `bounds.ts` 导出的同一个 `checkRefCtorInnerBoxable`，保证零平行逻辑。
4. **Q7-B′ 用户 trait 标记超 trait 进入约束闭包的唯一路径与 `E40` 守卫**
   - `syntax/core_decl/index.ts:341-350` 仅放行单段、无类型实参的 `NonView` / `Boxable`；其余继续报 `E0105`；
   - `verify/bound_alias.ts` 通过 `collectUserTraitSupertraits` 以 `DeclKey` 唯一名建只读映射并合入 `BoundAliasContext`，`addTraitWithSupertraits` 统一闭合内建超 trait 与用户 trait 的标记超 trait；全部 4 处 `BoundAliasContext` 构建点同步透传；
   - `compiler/tools/bound_entry_guard.ts` 把 `supertraits` 加入受控模式，确保全编译器没有第二处读取 `TraitDecl.supertraits`；
   - `decl_check/decl_rules.ts:214`（`checkTraitImpl`）在 `impl Tr for X` 处经 `expandTraitSupertraits` 取出标记超 trait 并调 `satisfiesTrait` 校验 `X`，不满足报 `E0515`；
   - `frontend/blueprint_signature.ts:408`（`traitDiffs`）比对 `.jni` / `.jn` 两侧 `supertraits`。
5. **Q2-A 去重落点（具体 `Vec<str>` 只报 `E0203`，零双报）**
   - 在 `bounds.ts` 泛型类型实参检查点：当目标为内建容器 `Vec` / `SlotBuf` / `SlotPut`、缺失约束为 `NonView` 且实参不含类型形参且是具体视图（`isViewType(dc.in.predIx, argResolved) === "yes"`，空 `typeParams`）时：
     - 在函数/方法/impl 方法体内抑制 `E0515`，由 `ownership_checker.ts` 的 `checkViewContainer`（以 `EMPTY_PARAMS` 调 `isView`）唯一产出 `E0203`；
     - 在 `StructDecl`/`EnumDecl` 字段位（`checkViewContainer` 不覆盖），直接产出 `E0203`（不报 `E0515`），使 `struct Bad { v: Vec<str> }` 同样失败关闭且与 `Vec<str>` 口径一致。
   - 在 `ownership_checker.ts:565-570` 与 `:2547-2577`：`viewParams` 排除 6 个非视图自动标记；`checkViewContainer` 用 `EMPTY_PARAMS` 判定视图，不再对泛型位（`Vec<T>`、`heap T`）重报 `E0203`，从而既解决 `p04` 误报，又避免泛型位叠报 `E0203 + E0515`。
6. **泛型类型别名定义处豁免与展开点全检（提案 §3.4 #4 + Q4-A1）**
   - `walkTypes` 维护局部参数 `inGenericAliasBody`：仅在遍历带 `typeParams.length > 0` 的 `TypeAliasDecl.targets` 时置 `true`，跳过 `NonView`/`Boxable` 定义处检查（保活 `pub type V<T> = Vec<T>`、`type Opt<T> = T?`、`type HB<T> = heap T` 等 19 个既有泛型别名语料）；
   - 在每个泛型 `ValueTypeAlias` 使用点：
     1）先跑既有 `nestedRefAfterSubst`（`type_utils.ts:337`），并补充识别“代入后视图落入非 `shared` 引用构造器内层（排除 `heap dyn`/`heap fn`）”，使 `HB<str>`、`HB<S?>`、`HB<heap U>`、`Opt<borrow S>` 统一报 `E0305`（Q4-A1）；
     2）若该 span 未已报 `E0305`，展开该单目标泛型别名并用当前作用域的 `curBounds`/`curSets` 复走同一 `walkTypes` 类型检查（`V<U>` / `HB<U>` 无约束报 `E0515`；`V<str>` 按 Q2-A 报 `E0203`）。
7. **Q5 `dyn <自动标记>` 禁令与 `G-32` 行为保真**
   - `bounds.ts:839-856`（`inDynTarget`）：若目标为内建自动标记（`NonView`、`Boxable`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`）报 `E0343`（独立分句）；`dyn Eq`、`dyn Sh` 等保持合法；
   - `G-32`：`core/03 §3.1:131` 改写表述为“按位复制的值（`TrivialCopy` 或视图，以及由它们组成的记录）”；经核实 `E0207-N25` 与 `E0207-N28` 由 `borrow_cfg/types.ts:423`（`placeCanEscape` → `storageClass`，视图仍为 `"trivial"` 帧内按位复制）裁定，判定结果 100% 不变。

#### 3.2 不改什么（范围红线）

- **不修 `D127`、`D232`**：函数体内 `T?`（`r06`）、`TreeOnly` 经泛型代入（`r12` 补 `<T: Boxable>` 后的 `H<G>`）、`T?` 实例化成 `handle?`/`dyn?`（`v01`/`v02`）继续留在层 2，不扩张范围；
- **不放开 `shared` / `arena` / `gc` 的 `E0109` 特性门禁**；
- **用户 `trait` 超 trait 只放开 `NonView` / `Boxable`**，`Send`/`Sync`/`TrivialCopy`/`SharedValue`/`UniqueMove` 与用户 trait 间继承仍报 `E0105`；
- **不做签名良构蕴含约束（Q6）**：`fn f<T>(v: Vec<T>)` 仍必须显式写 `<T: NonView>`；
- **不改提案正文**（`docs/design/archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md` 只读）；**不改 `tools/` 下的编排器与钩子脚本**（仅允许同步 `compiler/tools/bound_entry_guard.ts` E40 守卫）。

#### 3.3 修法性质

- **根本解决**（零新增临时措施 / `TEMP(...)` 标记）：从内建真值源 → 约束闭包唯一入口 → 谓词单源递归 → 定义处单一检查入口全链路收口，彻底关闭 `D125`、`D128`、`D231` 与 `G-32`。

---

### 4. 必做失败关闭防线清单（Fail-Closed Checklist，SOP §4.2 第 4 项）

| 编号 | 防线描述 | 失败关闭判定 |
| :--- | :--- | :--- |
| **FC-P33-1** | `NonView`/`Boxable` 递归单源与 `strictParams` 隔离 | 任何含无约束 `T` 的复合类型（`T`、`W<T>`、`[4]T`、`(T, i64)`、`T?` 进 `heap`）及 `Self`/`A.Out` 均在定义处拒绝（`E0515`）；同时 `Vec<Eq>`/`Vec<NoArg>`/`struct Tree { kids: Vec<Tree> }` 不误报 `E0515`。 |
| **FC-P33-2** | `D231` 全 7 个自动标记闭环 + `UniqueMove` 保守判定 | `NonView`/`Boxable`/`TrivialCopy`/`SharedValue`/`UniqueMove`/`Send`/`Sync` 全部经 `tpBounds` + `tpSets` + `predicates.ts` 判定；无约束 `T` 在 `classifyStorage` 归 `"param_unknown"`，不会误满足 `UniqueMove`。 |
| **FC-P33-3** | 定义处单入口覆盖所有类型位与无标注 `NewExpr` | `struct`/`enum` 字段、函数/方法签名与体、`trait` 签名与默认体、无标注 `new heap own x`/`new handle own x` 均走同一检查入口；`Vec`/`SlotBuf` 通过 `BASE_BUILTIN_INDEX.decls.structs` 取约束；`heap dyn`/`heap fn`/`gc dyn`/`gc fn`/`arena str` 显式豁免不误杀。 |
| **FC-P33-4** | Q7-B′ 白名单与单闭包防绕过 | 非 `NonView`/`Boxable` 用户超 trait 一律 `E0105`；`bound_alias.ts` 统一闭合且 `E40` 守卫加入 `supertraits`；`impl Rep for str` 报 `E0515`；`.jni`/`.jn` 蓝图签名比对覆盖 `supertraits`。 |
| **FC-P33-5** | Q2-A 去重零双报且字段位不漏检 | 函数内 `Vec<str>`/`heap str` 仅报 `E0203`（无叠报 `E0515`）；结构体/枚举字段内 `Vec<str>`/`heap str` 报 `E0203`（不静默放行）；泛型位 `Vec<T>`/`heap T` 仅报 `E0515`（无叠报 `E0203`）。 |
| **FC-P33-6** | 泛型类型别名定义处豁免 + 展开点全检 | 定义处 `type V<T> = Vec<T>` / `type Opt<T> = T?` / `type HB<T> = heap T` 零诊断保活；使用点 `V<U>`/`HB<U>` 缺约束报 `E0515`，`HB<str>`/`HB<S?>`/`HB<heap U>`/`Opt<borrow S>` 报 `E0305`；提案 §5.3 全部 33 个保活文件行为零变化。 |
| **FC-P33-7** | Q5 自动标记不可作 `dyn` | `dyn NonView` / `dyn Boxable` / `dyn Send` / `dyn Sync` / `dyn TrivialCopy` / `dyn SharedValue` / `dyn UniqueMove` 均报 `E0343`；`dyn Eq` 与用户 `dyn Sh` 保持通过。 |
| **FC-P33-8** | `G-32` 跨卷一致且 `E0207-N25/N28` 零漂移 | `TrivialCopy: NonView`、`paramAnswer("isView")` 与 `core/03 §3.1:131` 完全自洽，且 `E0207-N25`、`E0207-N28` 诊断码与行为不变（若变则立刻 `NEED_HUMAN`）。 |

---

### 5. 探针维度与撤回变异计划

#### 5.1 语料与探针维度（编码阶段落地）

1. **改写既有语料（5 个文件）**：`E0305-{N1,N2,P1,P2}.jn` 迁为泛型类型别名形态保 `E0305` 覆盖，对应 `struct Box<T: Boxable>` 正反例补入 `E0515/`；`E0517-N4.jn` 补 `<T: NonView>`。
2. **新增 `spec_corpus` 覆盖（正例一律 `jrt` 真执行并断言值）**：
   - 提案 §4 第 1～18 行全场景（`p01`～`p14`、`r02`、`r08`、`w01`、具名包装逃生舱 `Box<Slot>`、裸泛型接视图 `same<T: Eq>("a", "b")`、`impl NonView/Boxable` 报 `E0513`）；
   - Q7-B′ 正反例：`trait Rep: NonView`（签名 + 默认体用 `Vec<Self>`）、`<T: Rep>` 调用方免重复写、`impl Rep for str` 报 `E0515`、`trait Rep: A` / `trait Rep: Eq` / `trait Rep: Send` 报 `E0105`；
   - 约束别名组合：`type Key = NonView + Eq + Hash`；
   - `D231` 四标记（`Send`/`Sync`/`SharedValue`/`UniqueMove`）正反例（具体类型、形参约束闭包、类型集逐候选、`UniqueMove` 拒无约束 `W<T>`）；
   - Q5：`dyn NonView` / `dyn Boxable` / `dyn Send` 报 `E0343`，`dyn Eq` 合法；
   - 五维探针：本地声明、成员导入、模块限定、跨包同名异源（验证 `userTraitSupertraits` 与 `nomName` 跨包隔离）、纯 `.jni` 蓝图（只给 `.jni` 的 `save<T: Boxable>`，调用方传 `str` 在调用点报 `E0515`）；
   - `p14_box_str_uaf` 运行级验证：检查器报 `E0515` 拒绝；绕过检查器送 `jrt` 仍稳定报 `[UAF]`。
3. **回测目录同步**：`regression_catalog.md` 同步登记，验证 `node tools/regress.ts --catalog` 一致。

#### 5.2 撤回变异计划（6 刀，导出副本上实跑，每刀须让新语料变红）

1. 撤回定义处引用构造器 `Boxable` 检查（`checkRefCtorInnerBoxable`）→ `p01`/`p02`/`p05`/`p07`/`p13`/`p14` 相关新用例变红；
2. 撤回内建容器元素 `NonView` 检查（`BASE_BUILTIN_INDEX.decls.structs` 查找或 `nonViewType`）→ `p03`/`p08` 新用例变红；
3. 撤回 `D231` 在 `satisfiesTrait` 中的四个标记分支（`Send`/`Sync`/`SharedValue`/`UniqueMove`）→ `w02`–`w04`/`w08`–`w10` 新用例变红；
4. 撤回 Q7-B′ 在 `bound_alias.ts` 中的用户 trait 标记超 trait 闭包来源 → `trait Rep: NonView` 与 `<T: Rep>` 调用方新用例变红；
5. 撤回 Q2-A 去重逻辑 → `E0203` 具体 `Vec<str>` 用例出现双报变红；
6. 撤回 `predicates.ts` `paramAnswer("isView")` 的 `TrivialCopy` 分支 → `G-32` `TrivialCopy` 排除视图单测与 `Vec<T>`（`<T: TrivialCopy>`）用例变红。

---

### 6. `impact-predict` 影响预测清单

经全仓扫描全部 4,056 个 `.jn`/`.jni` 文件（排除 `docs/design/archive/`）逐一核对：

- **本单将直接修改的既有文件（9 个，因文件内容变更被 `impact_scan` 归入 `contentDiffers`，不列进下方 JSON 数组以免触发 `predictedButUnchanged`）**：
  - 语料改写（5 个）：`compiler/tests/spec_corpus/E0305/E0305-N1.jn`、`E0305-N2.jn`、`E0305-P1.jn`、`E0305-P2.jn`、`compiler/tests/spec_corpus/E0517/E0517-N4.jn`；
  - 内建蓝图（4 个）：`library/builtin/marker.jni`、`library/builtin/vec.jni`、`library/builtin/slots.jni`、`library/builtin/domains.jni`。
- **提案 §5.3 全部 33 个零改动保活文件**（19 个泛型类型别名 + 13 个泛型 `T?` + 1 个 `<T: Int>` 类型集 `E0349-P5`）以及 `p09`、`p10`（Q8 命名 `NonView`，`Owned` 仍报 `E0347`）、`p11`、`p12`、`r02`、`r06`、`v01`–`v04`、`w01`、`w05`–`w07`、`E0207-N25`、`E0207-N28`：全部预期 **`same`（零变化）**。
- **未修改但预期因本单语义变化而改变诊断的历史探针文件（共 33 个，全部位于 `docs/tests/` 下，精确归类如下）**：
  - `expected_new_reject`（13 个）：`a8_assoc.jn`（`Bx<T>`/`A.Out` 缺 `Boxable`）、`a8_body_only.jn`、`a8_body_opt.jn`、`a8_boxed.jn`、`p02_boxed_body_leak.jn`、`p05_handle_generic_def.jn`、`p07_struct_box_view.jn`、`p08_struct_vec_view.jn`、`p13_struct_handle_view.jn`、`p14_box_str_uaf.jn`、`r08_trait_vec_self.jn`（裸 `trait Rep` 缺 `: NonView`）、`r10_dyn_send.jn`（Q5 `dyn Send` 报 `E0343`）、`r12_struct_guard_handle.jn`（原文件 `struct H<T> { h: handle(own) T }` 缺 `: Boxable`，定义处报 `E0515`；补 `: Boxable` 后的 `H<G>` 仍留 `D127`）。
  - `expected_new_accept`（7 个）：`p04_vec_with_send.jn`（修 `checkViewContainer` + `Send: NonView`）及 `D231` 修复转绿的 `w02_alias_user_send.jn`、`w03_send_i64.jn`、`w04_send_struct.jn`、`w08_sync_i64.jn`、`w09_sharedvalue_string.jn`、`w10_uniquemove_vec.jn`。
  - `expected_other_change`（13 个）：原泛型位误报 `E0203` 改报 `E0515` 或新增定义处 `E0515`（`a1_new_generic_T.jn`、`a1_new_generic_ok.jn`、`a8_body_local.jn`、`a8_bound.jn`、`a8_boxed_ret.jn`、`a8_explicit.jn`、`a8_field_inst.jn`、`a8_local.jn`、`a8_nonheap_ok.jn`、`a8_spec_ex.jn`、`p01_boxed_def.jn`、`p03_vec_generic_def.jn`、`p06_struct_box_heap.jn`）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_assoc.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_only.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_opt.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_boxed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p02_boxed_body_leak.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p05_handle_generic_def.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p07_struct_box_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p08_struct_vec_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p13_struct_handle_view.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p14_box_str_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r08_trait_vec_self.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r10_dyn_send.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r12_struct_guard_handle.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p04_vec_with_send.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/w02_alias_user_send.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/w03_send_i64.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/w04_send_struct.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/w08_sync_i64.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/w09_sharedvalue_string.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/w10_uniquemove_vec.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_new_generic_T.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a1_new_generic_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_local.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_bound.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_boxed_ret.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_explicit.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_field_inst.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_local.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_nonheap_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_spec_ex.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p01_boxed_def.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p03_vec_generic_def.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p06_struct_box_heap.jn"
  ]
}
```

---

## 编码实现与实测验证（`IMPLEMENTING`）

### 7. 做了什么（按真值源 → sync → 规范 → 编译器 → 语料 → 台账顺序）

1. **内建真值源与生成物**：
   - [`library/builtin/marker.jni`](../../../library/builtin/marker.jni)：新增 `pub trait NonView {}`、`pub trait Boxable: NonView {}`，为 `TrivialCopy`、`SharedValue`、`Send`、`Sync` 声明 `: NonView`（Q1 + `G-32`）；补文档表行。
   - [`library/builtin/vec.jni`](../../../library/builtin/vec.jni)、[`slots.jni`](../../../library/builtin/slots.jni)、[`domains.jni`](../../../library/builtin/domains.jni)：按提案 §3.4 第 1 条为 `Vec`/`SlotBuf`/`SlotPut`（含固有与条件 `impl`）补 `T: NonView`，为 `OwnedHandle`/`WeakHandle`/`BorrowGuard`/`BorrowMutGuard` 补 `T: Boxable`。
   - 执行 `builtin-sync` / `diag-sync` / `grammar-sync`，同步生成 `builtins.gen.ts`、`builtins_ast.gen.ts`、`next/10_builtins_registry.md`、`jenny_grammar.spec.ts`、`syntax/index.gen.ts`、`GRAMMAR_CHECKLIST.md`；四项 `*-check` 全部零漂移。
   - 实测确认生成物：`AUTO_MARKER_TRAITS` 含全部 7 项（`NonView`/`Boxable`/`TrivialCopy`/`SharedValue`/`UniqueMove`/`Send`/`Sync`），`BASE_BUILTIN_INDEX.traitSupertraits` 含 `Boxable`/`TrivialCopy`/`SharedValue`/`Send`/`Sync -> ["NonView"]` 及 `Ord -> ["Eq"]`。
2. **规范卷同批切换**：
   - 更新 `next/00`（§1.7.1 第 3–5 条、附录 A `TraitDecl`）、`next/01`（§1.1、§1.1.1、§1.2、§3.1 第 4 条、§4.1 第 2/4 条）、`core/01`（§8）、`core/02`（§1）、`core/03`（§1.3，以及 **`G-32` 回改 §3.1 第 131 行（含公式）与 §3.3 第 157 行**，核对 §3.3 第 159 行一致且 `E0207-N25`/`N28` 判定完全不变）、`core/04`（§5.1 废除 `D125` 隐式派生事实）、`next/08`（`E0305`、`E0343` Q5 独立分句、`E0513` 7 项标记、`E0515` 定制原因与改写/约束别名提示）。
3. **编译器实现与第 0 步核对补充（#1～#7）全闭环**：
   - **补充 #1（单一排除视图判据）**：`predicates.ts` 导出唯一辅助 `boundsExcludeView(bounds)`（判闭包是否含 `NonView`），由 `paramAnswer("isView")` 与 `ownership_checker.ts` `viewParams` 共用；`borrow_cfg/build.ts` 对全标量类型集同步并入 `TrivialCopy`/`NonView`/`Boxable`。
   - **补充 #2（生成集驱动 + JS 后端验证）**：`bounds.ts` 的 `satisfiesTrait` 与 `inDynTarget`（Q5 `dyn <AUTO_MARKER_TRAITS>` 报 `E0343`）全部由 `AUTO_MARKER_TRAITS` 驱动，不手写 7 项名单；**顺带发现并修复** `backend/js/gen.ts:874/885/892/902/3876` 的既有运行期缺陷：`coerce()` 原调 `bareTypeParamIdx(rt)` 误把 `heap T` 拆成 `T` 导致 `fn boxed<T: Boxable>(own x: T) -> heap T` 在 `jrt` 报 `box 不能定型为 i64`，现与 `dictCode`（`gen.ts:3399`）统一对 `TypeRef` 不拆盒，`E0515-P28/P29/P30/P31` 全部在 `jrt` 真执行通过。
   - **补充 #3（`Self` 精确收紧）**：`bounds.ts` `satisfiesTrait` 仅对 `AUTO_MARKER_TRAITS` 收紧 `Self`（检查 `tpBounds.get("Self")`），协议 trait 与用户 trait 保持现状不变；关联类型投影 `A.Out` 检查 `AssocTypeDecl` 约束，关闭 `a8_assoc.jn`。
   - **补充 #4（顺带关闭既有漏报：结构体字段与枚举载荷中的具体视图容器/堆盒）**：`bounds.ts` 复用统一入口 `checkRefCtorInnerBoxable` 与 `walkTypes` 容器实参检查，在非函数体位（结构体字段、枚举载荷、无体蓝图）对具体 `Vec<str>` / `heap str` 等直接报 `E0203`，零另起字段遍历器；在函数体内按 Q2-A 去重，由 `ownership_checker.ts` `checkViewContainer`（`EMPTY_PARAMS`）唯一报 `E0203`。
   - **补充 #5（`G-32` + `classifyStorage` `"param_unknown"`）**：`predicates.ts` 明确 `combineStorage` 优先级 `deferred > unique > param_unknown > view > shared > trivial`，防止无约束 `W<T>` 误满足 `UniqueMove`；`trivialCopyBlame` 仍点名 `"param"` 文案不变；`tests/predicates/run_tests.ts` 补齐 `W<T>`（含/不含具体 `unique` 字段）三态单测（21/21 通过）。
   - **补充 #6（全部 `BoundAliasContext` 构造点与 Q7-B′ 闭包）**：`syntax/core_decl/index.ts` 白名单放行用户 trait `: NonView` / `: Boxable`（其余仍 `E0105`）；`verify/bound_alias.ts` 新增 `collectUserTraitSupertraits` / `expandTraitSupertraits` / `expandTraitSelfBounds` 并用 BFS 闭合内建与用户超 trait；`decl_index.ts`、`bound_alias.ts`、`effect_inferencer.ts`、`backend/js/gen.ts` 4 处构造点全透传，`predicates.ts:28` `FALLBACK_BOUND_ALIAS_CTX` 缺省按空表失败关闭；`blueprint_signature.ts` `traitDiffs` 比对 `supertraits`；`decl_rules.ts` `checkTraitImpl` 校验 `impl Tr for X`；`compiler/tools/bound_entry_guard.ts`（E40）纳入 `supertraits`。
   - **补充 #7（泛型类型别名定义处豁免与展开点复用 `expandTypeAlias`）**：`walkTypes` 对泛型 `TypeAliasDecl.targets` 豁免 `NonView`/`Boxable`，使用点先跑 `nestedRefAfterSubst`（对泛型别名启用 `isViewCheck`，使 `HB<str>` 报 `E0305`；已因 `Boxable` 报 `E0515` 的形参不叠报 `E0305`），未报 `E0305` 时直接复用 `expandTypeAlias(dc, t)` 展开复检，零新写代换逻辑。
4. **语料、测试与台账**：
   - 改写 5 个既有语料：`E0305-{N1,N2,P1,P2}.jn`、`E0517-N4.jn`；
   - 新增 20 个 `spec_corpus` 用例（含 `jrt` 运行断言正例、五维探针多文件包 `E0515-N45` 纯 `.jni` 蓝图 / `E0515-N47` 跨包同名异源反例 / `E0515-P31` 五维正例、Q2-A 与结构体/枚举字段正反例 `E0203-{N24,N25,P7}`、Q4-A1 `E0305-N15`、Q5 `E0343-{N8,P5}`、Q7-B′ `E0105-N16`/`E0515-{N41,N42,P29}`、`E0513-N3`、`D231` `E0515-{N44,P30}`）；
   - 同步 `compiler/tests/builtins/run_tests.ts:992`（`Vec.Clone` 现含 `["NonView", "Clone"]`）与 `compiler/tools/soundness_matrix.ts`（为 P-33 下合法泛型 `Vec<T>`/`SlotBuf<T>`/`heap T` 矩阵格补 `NonView`/`Boxable`，并将 `r13d` 中仅 `vec` 格用到的 `struct P5`/`HostV` 从共享前导移回对应 `vec` 格）；
   - R15 台账只追加更新：`docs/ledger/compiler.md` 的 `D125`、`D128`（注明顺带关闭字段/载荷具体视图漏报）、`D231` 追加 ` → **已修，待独立验收**`；`docs/ledger/spec_gap_ledger.md` 的 `G-32` 追加 ` → **已回填，待独立验收**`；`D127`、`D232` 保持不动。
5. **修法性质**：**根本解决**（0 新增 `TEMP(...)` 标记，0 新增模块级可变状态，0 新增平行状态表）。

### 8. 实测验证结果

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 全量门禁回归 | `cd compiler && node tools/regress.ts` | **40 / 40 全部通过**（总耗时 99.1s）：`E1`–`E3`/`E26` 四大真值源零漂移；`E16` 规范语料 `run 1752/1752` 通过；`E19` `tsc 0 错误`；`E23` / `E24` 健全性缺陷 `0（内存）/ 0（类型）`；`E25` 谓词 `21/21` 通过；`E27` / `E28` / `E29` 异常 `0`；`E32` `3143/3143`；`E33` `1145/1145`；`E34` `capability 0`；`E36` `冲突 0`；`E37` `14/14`；`E39` `不符 0`；`E40` `39 文件 0 绕过（豁免 3 项，命中 6 行）` |
| 回测清单核对 | `cd compiler && node tools/regress.ts --catalog` | **通过**：出处 309 个 ID，清单 309 个 ID，一致 |
| P-33 全组探针 + `E0207-N25/N28` | `jenny check`（41 文件） | **41/41 全部吻合**：`E0207-N25/N28` 保持 `E0207`；`p04`/`w02`–`w04`/`w08`–`w10` 零诊断；`p01`–`p03`/`p05`/`p07`/`p08`/`p13`/`p14`/`r08`/`r12` 报 `E0515`；`r10` 报 `E0343`；`p09`–`p12`/`r02`/`r06`/`v01`–`v04`/`w01`/`w05`–`w07` 全部保持不变 |
| `p14_box_str_uaf` 运行级验证 | `jenny check` + `jenny run --unchecked` | `check` 报 `E0515` 拒绝；`run --unchecked` 稳定触发 `violation [UAF]`（`p14_box_str_uaf.jn:9:10`） |
| `patch_census` | `python3 docs/tests/patch_census.py compiler` | 合计 `S=51(0), F=22(0), T=6(0), R=270(-1), W=103(0), K=36(0), G=9(0)` |
| 撤回变异（6 刀，导出隔离副本） | 隔离副本逐刀撤回并跑新用例 | **6 / 6 全部变红**（见下表） |

#### 撤回变异实测明细（隔离副本）

| 刀次 | 撤回目标 | 实测结果 |
| :-: | :--- | :--- |
| 1 | `bounds.ts` `checkRefCtorInnerBoxable`（定义处 `Boxable` 检查） | **RED**：`E0515-N37` 失败 |
| 2 | `bounds.ts` `BASE_BUILTIN_INDEX.decls.structs` 容器元素 `NonView` 查找 | **RED**：`E0515-N38` 失败 |
| 3 | `bounds.ts` `evalAutoMarker` 中 `D231` 四标记分支（`Send`/`Sync`/`SharedValue`/`UniqueMove`） | **RED**：`E0515-P30` 失败 |
| 4 | `bound_alias.ts` `addTraitWithSupertraits` 中用户 trait 超 trait 来源（Q7-B′） | **RED**：`E0515-P29` 失败 |
| 5 | `bounds.ts` Q2-A 具体 `Vec<str>` 去重逻辑 | **RED**：`E0203-N25` 叠报 `E0515` 失败 |
| 6 | `predicates.ts` `paramAnswer("isView")` 对 `TrivialCopy` 的排除（`G-32`） | **RED**：`predicates/run_tests.ts` 与 `E0515-P28` 均失败 |

### 9. 没做 / 交接事项

- **显式不在本单范围**：`D127`（函数体内 `T?` `r06`、`TreeOnly` 经泛型代入 `r12` 补 `: Boxable` 后）与 `D232`（`T?` 实例化为 `handle?`/`dyn?` `v01`/`v02`）保持在层 2 不动；`shared`/`arena`/`gc` 的 `E0109` 门禁未放开；用户超 trait 仅放开 `NonView`/`Boxable`；未实现 Q6 签名良构蕴含约束；未改动提案正文与 `tools/` 编排脚本。
- **待独立验收核对**：提交态 `node tools/preflight.ts --task T-20261122-p33-nonview-boxable --base origin/develop` 于提交后立即实跑验证退出码 `0`。
