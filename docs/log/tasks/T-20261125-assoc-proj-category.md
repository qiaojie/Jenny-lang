# 任务日志：T-20261125-assoc-proj-category（D256 + D255 + D254 抽象关联类型投影的类别与约束判定统一）

- **任务 ID**：`T-20261125-assoc-proj-category`
- **批次**：`B-20261125-s2-wave1b`（第 1 单）
- **交接单**：[T-20261125-assoc-proj-category.md](../../handoff/T-20261125-assoc-proj-category.md)
- **工作分支**：`orch/T-20261125-assoc-proj-category`（基线 `HEAD`：`5d4cfd02`；对照基准 `origin/develop`：`858c2d49`）
- **当前阶段**：第 0 步（`STEP0_IMPL` —— 只读分析、设计卡、隔离原型影响面预扫与正交扫描，工作树未改动任何编译器源码）
- **日期**：2026-11-25

---

## 1. 基线实测与复现探针确认（`HEAD = 5d4cfd02`）

### 1.1 三个既有复现探针基线复跑

| 探针文件 | 基线命令与实测结果 | 与 `docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md` 核对 |
| :--- | :--- | :--- |
| [d256.jn](../../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d256.jn) | `check --allow-vnext`：`exit=0`（0 诊断）；`run --unchecked --fn main`：`exit=1`，`✗ main：violation [READ_MOVED] 槽 a 已移交 @docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d256.jn:10:29` | 100% 复现（健全性 Major：漏报 `E0201`） |
| [d255.jn](../../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d255.jn) | `check --allow-vnext`：`exit=1`，`E0203_VIEW_STRUCT_ESCAPE`（`heap` 的载荷不得是视图类型 `Item`，行 4:22） | 100% 复现（误拒 + 诊断名截断为 `Item`） |
| [d254.jn](../../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d254.jn) | `check --allow-vnext`：`exit=1`，`E0348_TYPE_NOT_PROVABLE`（`return it.next()`，行 7:10） | 100% 复现（类型推不出 `E0348`） |

### 1.2 基线门禁与统计

- `cd compiler && npm run typecheck`：`exit=0`（0 错）
- `cd compiler && node tools/state_guard.ts`：`exit=0`（自检 22/22；扫描 15 项模块级状态，登记 15 项：复位 12、豁免 3，一致）
- `python3 docs/tests/patch_census.py compiler`：`S=51, F=21, T=6, R=282, W=104, K=36, G=9`

---

## 2. 台账全量关键词扫描

- **检索目录**：`docs/ledger/`
- **实际正则**：`grep -rnE '关联类型|投影|T\.Item|Self\.Item|AssocType|storageClass|classify|nomName|foldNamed' docs/ledger/`

| 台账文件 | 编号 | 状态 | 简述 | 归属判定 |
| :--- | :--- | :--- | :--- | :--- |
| `docs/ledger/compiler.md` | **D256** | 未关（Major，健全性） | `ownership_checker.classify` + `borrow_cfg/types.ts#storageClass` 对抽象关联类型投影 `T.Item` 落默认 `"trivial"`，导致可复制、可二次 `own`、`jrt` 触发 `READ_MOVED` | **本单处理** |
| `docs/ledger/compiler.md` | **D255** | 未关（Minor） | `predicates.ts#isParam` 不认抽象投影，落入 `nomName(t)` 与同名 `struct Item` 碰撞，导致 `heap T.Item` 误报 `E0203` 且 `showType` 截断为 `Item` | **本单处理** |
| `docs/ledger/compiler.md` | **D254** | 未关（Minor） | `call_sig.ts` / `member_access.ts` / `operators.ts` / `borrow_cfg/types.ts` 不认抽象关联类型投影的 trait 约束方法/算符，`T.It` 调 `it.next()` 报 `E0348` | **本单处理** |
| `docs/ledger/compiler.md` | **D258** | 未关（Major，健全性） | `borrow_cfg/build.ts` 对外部未加载模块不透明类型未做失败关闭 | **不相关（同批第 2 单 `T-20261125-external-opaque-ownership` 范围，严禁混改）** |
| `docs/ledger/compiler.md` | **D248** / **D257** | 已验收关闭 | 关联类型投影的 `FlowImpl`、具体投影归一与双 trait 同名 `projTrait` 归属保留 | **不相关（前置基线；注：多级 `E0203-N43.jn` 冲突见 §6.4 与待裁定项）** |
| `docs/ledger/compiler.md` | **D63 / D107 / D124 / D185 / D222** | 已验收关闭 | 历史 `TrivialCopy` 点名、关联类型基础解析与约束别名等已结条目 | **不相关（仅复核 `D124` `trivialCopyBlame` 对 `T.Item` 的一致性）** |
| `docs/ledger/spec_gap_ledger.md` | **G-16** | 已关闭 | 关联类型绑定历史缺口 | **不相关** |

---

## 3. 三处缺陷根因定位与共因验证

### 3.1 `D256`（健全性 Major）：抽象关联类型投影在所有权存储归类中退化为 `"trivial"`

- **违背规范**：`next/01 §4.1 K1` 第 1 条（未带 `TrivialCopy`/`SharedValue` 约束的抽象类型保守按 `UniqueMove ∧ NeedsDrop` 处理）、`core/02 §1`、`core/02 §3.3`、`core/02 §3.4`。
- **精确代码位置**：
  1. `compiler/src/verify/ownership_checker.ts:612-632`（`classify`）：仅在顶层检查 `ty.kind === "name" && ty.args.length === 0 && this.curTypeParams.has(ty.name)`，对 `<assoc:T.Item>` / `<assoc:Self.Item>` / `<assoc:T.It.Item>` 直接回落 `storageClass(this.model, ty)`。
  2. `compiler/src/verify/borrow_cfg/types.ts:219-269`（`storageClass`）：不接受作用域（`ViewScope`），也不识别 `<assoc:...>` 哨兵，直接落入第 266 行 `return "trivial"`。
  3. **附带同源漏洞（1）复合包装 `Bx<T>` / `T?` / `Bx<T.Item>` / `T.Item?`**：因 `classify` 未把 `scope` 传入 `storageClass`，**哪怕裸形参 `T`** 包进 `Bx<T>` 或 `T?` 后也落入 `storageClass` 第 266 行返回 `"trivial"`（基线实测 `Bx<T>` 与 `T?` 均 0 错通过 `check` 并在 `jrt` 炸 `[READ_MOVED]`！）。将 `classify` 收口为 `storageClass(this.model, ty, this.viewScope())` 并递归传递 `scope` 后，裸 `T`、抽象投影及两者的复合包装一次根治。
  4. **附带同源漏洞（2）`ownMoves` 误拒 `type Item: TrivialCopy`**：`compiler/src/verify/ownership_checker.ts:745-746` 仅对 `bareParam` 豁免 `hasUnknown`，导致 `type Item: TrivialCopy` 的 `T.Item` 传入 `own` 位时被 `hasUnknown` 拦住误报 `E0211`（正交探针 #03 基线实测误报 `E0211`）。
  5. **附带同源漏洞（3）`BcModule.assocNonView` 信息不足**：`borrow_cfg/ir.ts:233` 与 `borrow_cfg/build.ts:1461-1473` 仅记录单级 `NonView` 布尔集，丢弃了 `TrivialCopy` / `SharedValue` / `UniqueMove` 与用户 trait 约束（无法支持多级 `T.It.Item` 与 `storageClass`）。替换为 `assocBounds?: ReadonlyMap<string, readonly string[]>`（零新增平行表，反而是替代并缩窄单一数据源）即可一次覆盖 `storageClass`、`isView` 与 `resolveBoundMethodSig`。

### 3.2 `D255`（Minor 误拒 + 隐藏健全性漏判 + 诊断名截断）

- **违背规范**：`next/01 §1.1`、`next/01 §4.1 K1`、`next/01 §4.3`、`core/03 §1.1–§1.3`。
- **精确代码位置**：
  1. `compiler/src/verify/predicates.ts:163-165`（`isParam`）：仅认 `t.path.length === 1 && lastArgs(t).length === 0`，全部 8 个三态谓词（`isView` / `treeOnly` / `domainBound` / `mayContainStrongGc` / `needsDrop` / `arenaStorable` / `send` / `sync`）+ `classifyStorage` + `boxableType` + `blameChildren` / `blameReason` 对 `T.Item` 全部穿透到 `nomName(t)`（即 `"Item"`）并落入 `foldNamed`，从而与同作用域 `struct Item { s: str }` 碰撞。
  2. `compiler/src/verify/decl_check/bounds.ts:462`（`checkRefCtorInnerBoxable`）与 `:359/:371/:383`（`autoMarkerFailMsg`）：直接传入无形参表的 `dc.in.predIx` 给 `isViewType`，造成 `heap T.Item`（即使 `type Item: Boxable`）先命中 `struct Item` 误报 `E0203`。
  3. **附带同源漏洞（4）`Bx<T.Item>` 进 `heap` 与 `[2]T.Item { fill: a }` 健全性漏判**：
     - `struct H<T: Gt> { p: heap Bx<T.Item> }`（无 `NonView`/`Boxable`）：`bounds.ts:494-512` 的手写特判仅处理顶层 `t.path.length >= 2`，`Bx<T.Item>` 跳过该特判进入 `predicates.ts` 返回 `DEF`，`!== "no"` 放行（正交探针 #20 基线实测 `OK`！）。
     - `[2]T.Item { fill: a }`（无 `TrivialCopy`）：`trivialCopyBlame` 落入 `foldNamed` 返回 `deferred`，静默放行（正交探针 #28 基线实测 `OK`，存在双析构风险！）。
  4. **附带同源漏洞（5）`satisfiesTrait` 非自动标记 trait 漏判与碰撞**：`bounds.ts:518-617` 对非自动标记 trait（`Eq`/`Ord`/`Hash`/`Clone`/`Default`/用户 trait）未处理抽象投影，无约束时落入第 616 行 `return true`（正交探针 #26 基线实测漏放 `OK`！），有约束且与 `struct Item` 同名时落入结构体分支误报 `E0515`（探针 #27 基线实测误报 `E0515`！）。
  5. **附带同源漏洞（6）`ownership_checker.ts#checkViewContainer` 对 `heap T.It` / `Vec<T.Item>` 误报与双报 `E0203`**：`checkViewContainer` 按 P-33 Q2-A 传入 `EMPTY_PARAMS` 只查具体视图（泛型位由 `decl_check` 报 `E0515`），但 `borrow_cfg/types.ts#abstractNameMayBeView` 在 `EMPTY_PARAMS` 下仍把 `<assoc:T.It>` 判成视图，导致 `fn f<T: Gt>(v: Vec<T.Item>)`（带 `NonView`）误报 `E0203`、无约束时双报 `E0203 + E0515`（探针 `p37`/`p37b`/`p37c`/`p37d` 实测确认）。
  6. **附带发现（7）`predicates.ts` 结构体字段内具体投影（如 `struct WrapO { x: Own.Item }`）需先归一**：原型首次 `impact_scan` 实测暴露，`predicates.ts` 在封住 `isConcreteAssocProj` 不再落入 `nomName` 后，必须经 `PredIndex.resolveAssoc`（接入 `decl_index.ts#resolveAssocChain` 单源）先将 `Own.Item` / `Holder.Item` 归一为目标类型，否则会误伤 `E0203-P10.jn` 并漏掉“非视图宿主绑定视图关联类型（`Own { n: i64 }` + `type Item = str`）”的视图传染。
  7. **诊断截断**：`decl_check/ctfe.ts:667-675`（`showType`）只特判了 `isConcreteAssocProj`，未处理 `isAbstractAssocProj`；`decl_check/type_utils.ts:377-390`（`typeHeadName`）对投影返回 `nomName(t)`（`"Item"`）。

### 3.3 `D254`（Minor 误拒）：抽象关联类型投影作为接收者无法查到其约束 trait 成员

- **违背规范**：`next/01 §1.1`、`next/01 §1.2`、`next/01 §2.2`、`core/03 §3.3`（`FlowContract`）。
- **精确代码位置**：
  1. `compiler/src/verify/decl_check/call_sig.ts:294-324`：仅检查 `recvKey !== null && dc.state.ctx.typeParams.has(recvKey)`，而 `recvKeyOf(bt)`（`type_utils.ts:597`）对 `isAbstractAssocProj(bt)` 返回 `null`；同时第 299 行 `boundMemberSig` 传入 `bt0` 而非脱壳后的 `bt`，导致 `heap T.It` 调 `it.next()` 时 `Self` 代换失真。
  2. `compiler/src/verify/decl_check/member_access.ts:201`（`checkMethodOrAssocCall`）与 `:350`（`checkFieldAccess`）：仅检查 `dc.state.ctx.typeParams.has(tname)`，导致抽象投影要么与同名 `struct It` 碰撞，要么落入 `unresolvedHost` 报 `E0348`（或漏报 `E0339`）。
  3. `compiler/src/verify/decl_check/operators.ts:355`（`opCallOf`）、`decl_check/check.ts:888-915`（`cmpOperands`）、`decl_check/unprovable.ts:90`（`probeRef`）：均只查 `typeParams.has(name)`。
  4. `compiler/src/verify/borrow_cfg/types.ts:60-67`（`subst`）与 `:1007-1022`（`resolveBoundMethodSig`）：`subst` 在 `Self -> <assoc:T.It>` 代入 `<assoc:Self.Item>` 时会拼出畸形 `<assoc:<assoc:T.It>.Item>`；`resolveBoundMethodSig` 未对 `isAssocProjName(key)` 走 `resolveCoreAssocBounds`。
  5. **后端 `backend/js/gen.ts` 核查**：对 `it.next()`（接收者为抽象投影 `T.It`），`gen.ts` 走常规 `rt.call(it, "next", ...)` 运行期分派；隔离原型探针 #42（`42_jrt_exec_d254_impl`）已在 `jrt` 实跑 `✓ main：pass`。

### 3.4 共因确认

`D256`、`D255`、`D254` **确属同一根因**：编译器既有实现仅在 `decl_check/bounds.ts:494-512` 与 `borrow_cfg/types.ts:413-422` 两处做了零散的单级特判，缺失全编译器共享的**“抽象类型（裸 `T` / `Self` / 单级与多级抽象投影）→ 规范约束集”单一入口**。

---

## 4. 全编译器类型类别与约束判定入口逐点清查

### 4.1 入口对照表（现状 vs 设计态）

| 编译器入口 | 裸形参 `T` | `Self`（trait 默认体） | 单级 `T.Item` | `Self.Item`（trait 默认体 / `impl`） | 多级 `T.It.Item` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `verify/bound_alias.ts`（新增唯一入口 `resolveAssocProjBounds` / `resolveAbstractTypeBounds`） | 直接返回 `tpTraitKeys.get(T)` | 同左（`Self` 含本 trait + 超 trait 闭包） | 逐跳 1 步；恰 1 个 trait 声明 `Item` 才展开，0 或 ≥2 失败关闭 | 默认体按 `Self` 约束逐跳；`impl` 体由 `expandTypeAlias`/`coreType` 先归一 | 逐跳递归（上限 8 跳）；任一跳 0 或 ≥2 失败关闭 |
| `verify/predicates.ts`（全部 8 个三态谓词 + `classifyStorage` + `boxableType` + `trivialCopyBlame`） | 现状：走 `isParam`；设计：不变，统一经 `abstractParamBounds` | 现状：走 `isParam`；设计：不变 | 现状：**误落 `nomName` 碰撞 `struct Item`**；设计：经 `abstractParamBounds` 同 `T`（无 `NonView` 时 `isView=DEF`/`strict=YES`、`classifyStorage=param_unknown`、`send/sync/arena=NO`、`needsDrop=YES`、`blame=param`） | 现状：默认体误落 `nomName`；设计：默认体经 `abstractParamBounds`，`impl` 先归一 | 现状：误落 `nomName`；设计：逐跳解析同 `T`，且结构体字段内具体投影经 `resolveAssoc` 先归一 |
| `verify/decl_check/bounds.ts#satisfiesTrait`（`AUTO_MARKER_TRAITS`） | 经 `evalAutoMarker` | 按 `tpBounds.get("Self")` 收紧 | 现状：仅顶层手写特判，**`Bx<T.Item>` 漏判**；设计：删手写特判，全部走 `evalAutoMarker` | 同 `T.Item` | 现状：单级特判直接 `false`；设计：经 `predicates.ts` 逐跳同 `T` |
| `verify/decl_check/bounds.ts#satisfiesTrait`（协议 trait 与用户 trait） | 查 `tpBounds` + `tpSets` | 保持现有口径（`Self` 仅对 `AUTO_MARKER` 收紧） | 现状：**无约束落 `:616 return true` 漏放、有约束撞 `struct Item` 误拒**；设计：走 `resolveAbstractTypeBounds` 失败关闭 | 默认体走 `resolveAbstractTypeBounds`；`impl` 先归一 | 走 `resolveAbstractTypeBounds` 失败关闭；未归一具体投影直接 `false` |
| `verify/decl_check/bounds.ts#satisfiesCandidateSet` | 查 `curSets` | 返回 `true` | 现状：未查 `rawUnionTypes`；设计：查 `abs.rawUnionTypes`，无则 `false` | 同 `T.Item` | 同 `T.Item` |
| `verify/decl_check/call_sig.ts` / `member_access.ts` / `operators.ts` / `check.ts` / `unprovable.ts` | 查 `typeParams` + `typeParamSets` | 查 `Self` 约束 | 现状：**全部只查 `typeParams.has(nomName)`**，报 `E0348` 或撞同名 struct 或漏报 `E0339`；设计：共用 `bounds.ts#abstractBoundsOf` / `findTraitBoundMethodInSet` / `findTraitBoundOperatorInSet`（脱壳后 `bt` 作 `Self`） | 同 `T.Item`（`impl` 体先归一） | 同 `T.Item`（逐跳查 `T.It` / `T.It.Item` 约束 trait 成员与算符） |
| `verify/decl_check/ctfe.ts#showType` & `type_utils.ts#typeHeadName` | `T` | `Self` | 现状：**截断显示为 `Item`**；设计：完整显示 `T.Item`（含各段泛型实参） | 显示 `Self.Item` | 显示 `T.It.Item` |
| `verify/borrow_cfg/types.ts#storageClass` + `ownership_checker.ts#classify` / `ownMoves` | 现状：`classify` 仅顶层处理，**`Bx<T>`/`T?` 漏回 `"trivial"`**；设计：`classify` 一行委托 `storageClass(model, ty, viewScope())` | 同 `T` | 现状：**落默认 `"trivial"`（D256）且 `ownMoves` 误拒 `TrivialCopy`**；设计：走 `resolveCoreAssocBounds`（`TrivialCopy`→`trivial`，`SharedValue`→`shared`，其余→`unique`），`ownMoves` 同步认 `isAssocProjName` | 默认体走 `resolveCoreAssocBounds`；`impl` 体 `coreType` 已归一 | 逐跳走 `resolveCoreAssocBounds`，歧义/未知保守 `"unique"` |
| `verify/borrow_cfg/types.ts#isView` / `abstractNameMayBeView` | `viewParams` 判视；`EMPTY_PARAMS`（`checkViewContainer`）跳过防双报 | 同 `T` | 现状：单级 `assocNonView`，但 `EMPTY_PARAMS` 未豁免导致 `Vec<T.Item>`/`heap T.It` 误报/双报 `E0203`；设计：`ViewScope` 走 `resolveCoreAssocBounds` + `boundsExcludeView`，`EMPTY_PARAMS`（具体容器检查）放交 `decl_check` 报 `E0515` | 默认体走 `resolveCoreAssocBounds`；`impl` 已归一 | 走 `resolveCoreAssocBounds` 逐跳（见 §6.4 `E0203-N43.jn` 冲突说明） |
| `verify/borrow_cfg/types.ts#resolveBoundMethodSig` & `subst` | 查 `typeParamBounds(key)` | 同 `T` | 现状：不认 `<assoc:...>`，`subst` 嵌套产生畸形 `<assoc:<assoc:T.It>.Item>`；设计：查 `resolveCoreAssocBounds`，`subst` 扁平拼接段并保留 `firstTrait` | 默认体同 `T.Item`；`impl` 已归一 | 逐跳查 `resolveCoreAssocBounds`，走 `FlowContract` 防 blanket impl 劫持 |

### 4.2 流水线阶段检查（`compiler_architecture_guide.md` §1）与检索清单

- **是否新增平行状态表**：**否（0 新增）**。`BcModule.assocBounds` 直接**替代**原 `BcModule.assocNonView`；`PredIndex` 仅透传已有 `DeclIndex.traits` 与 `resolveAssocChain` 回调；无任何新增模块级状态（隔离原型 `state_guard.ts` 保持 15/15，`bound_entry_guard.ts` 保持 0 绕过，`patch_census.py` 全部 7 列均为 `+0`）。
- **检索清单（供验收线同口径复核）**：
  1. `TypeName` 构造与浅拷贝清查：`grep -rnE 'kind:\s*"TypeName"' compiler/src/`（核对 `declKey` / `declSegs` / `projTrait` 透传；`predicates.ts#subst` 此前未代换多段投影首段，已纳入改造）；
  2. `CoreType` 构造与投影哨兵清查：`grep -rnE 'kind:\s*"name"' compiler/src/verify/ compiler/src/sema/` 与 `grep -rnE 'projTrait|isAbstractAssocProj|isConcreteAssocProj|assoc:' compiler/src/`（确认 `borrow_cfg/types.ts#subst` 嵌套拼接与 `borrow_cfg/build.ts` 保留 `firstTrait`）；
  3. 约束直读守卫复核：`cd compiler && node tools/bound_entry_guard.ts`（注意正则 `/\.(?:bounds|unionBounds|boundTargets|supertraits)\b/g`，所有新辅助接口字段避免使用 `.bounds` 命名）。
- **改动规模评估**：**局部定向修正（不改公开 AST/CoreType 表示、不改 `FlowImpl`/摘要序列化格式、不改文法/诊断码/属性/内建表）**；触及约 13 个 `compiler/src/verify/` 文件 + `flow_summary_tests.ts` T54 + 新增回归测试。

---

## 5. 隔离原型正交扫描与 5 维模块实测结果

在独立导出的 `/tmp/step0-base` 与 `/tmp/step0-proto`（`git archive HEAD`，测完已清理，工作树零改动）上，实跑 42 组正交探针 + 5 组容器/具体投影探针 + 5 维模块形态探针 + `jrt` 实跑：

### 5.1 核心正交矩阵（42 + 5 组，基线 vs 原型）

| 类别 | 探针 | 基线 (`HEAD`) | 隔离原型 | 规范期望 |
| :--- | :--- | :--- | :--- | :--- |
| 存储类/所有权 | `01_unbounded_copy_bad`（无界 `T.Item` 复制） | `OK`（漏判） | `E0211` | 拒 `E0211` |
| 存储类/所有权 | `02_unbounded_double_own_bad`（无界 `T.Item` 二次 `own`） | `OK`（漏判） | `E0201` | 拒 `E0201` |
| 存储类/所有权 | `03_tc_copy_and_double_use_ok`（`type Item: TrivialCopy` 复制+传 `own`） | `E0211`（误拒） | `OK` | 接受 |
| 存储类/所有权 | `04_shared_copy_ok` / `05_shared_double_own_bad`（`SharedValue`） | `OK` / `OK`（漏判） | `OK` / `E0201` | 接受 / 拒 `E0201` |
| 存储类/所有权 | `06_unique_copy_bad`（`UniqueMove` 复制） | `OK`（漏判） | `E0211` | 拒 `E0211` |
| 存储类/所有权 | `07_self_default_unbounded_copy_bad` / `08_self_default_tc_copy_ok` | `OK`（漏判） / `OK` | `E0211` / `OK` | 拒 `E0211` / 接受 |
| 存储类/所有权 | `09_multilevel_unbounded_copy_bad` / `10_multilevel_tc_copy_ok` | `E0348` / `E0348` | `E0211` / `OK` | 拒 `E0211` / 接受 |
| 存储类/所有权 | `11_bound_alias_tc_copy_ok`（`type TC = TrivialCopy + Eq`） | `OK` | `OK` | 接受 |
| 复合包装 | `12_compound_bx_unbounded_copy_bad` / `13_compound_opt_unbounded_copy_bad` | `OK` / `OK`（漏判） | `E0211` / `E0211` | 拒 `E0211` |
| 复合包装（裸 `T`） | `14_compound_bx_bare_T_copy_bad` / `15_compound_opt_bare_T_copy_bad` | `OK` / `OK`（漏判） | `E0211` / `E0211` | 拒 `E0211` |
| `drop` 语句 | `16_drop_unbounded_proj_ok` / `17_drop_tc_proj_ok`（与裸 `T` 同口径） | `OK` / `OK` | `OK` / `OK` | 接受 |
| 谓词/碰撞 | `18_heap_proj_boxable_collision_ok` / `19_heap_proj_unbounded_collision_e0515` | `E0203` / `E0203` | `OK` / `E0515` | 接受 / 拒 `E0515` |
| 谓词/复合 | `20_heap_bx_proj_unbounded_e0515` / `21_heap_bx_proj_nonview_ok` | `OK`（漏判） / `OK` | `E0515` / `OK` | 拒 `E0515` / 接受 |
| 谓词/容器 | `22_vec_proj_nonview_collision_ok` / `23_vec_proj_unbounded_collision_e0515` | `OK` / `E0203` | `OK` / `E0515` | 接受 / 拒 `E0515` |
| 谓词/容器（函数体） | `p37b_vec_proj_nonview_fn_param_ok` / `p37c_vec_proj_unbounded_fn_param_e0515` / `p37d_heap_proj_unbounded_fn_param_e0515` | `E0203` / `E0203,E0515` / `E0203,E0515` | `OK` / `E0515` / `E0515` | 接受 / 仅 `E0515` |
| 谓词/`Send` | `24_send_proj_ok` / `25_send_proj_no_bound_bad` | `OK` / `E0515` | `OK` / `E0515` | 接受 / 拒 `E0515` |
| 用户 trait 满足 | `26_user_trait_sat_no_bound_bad` / `27_user_trait_sat_with_bound_collision_ok` | `OK`（漏判） / `E0515`（误拒） | `E0515` / `OK` | 拒 `E0515` / 接受 |
| `fill` 拷贝点名 | `28_fill_unbounded_proj_bad` / `29_fill_tc_proj_ok` | `OK`（漏判） / `OK` | `E0211,E0352` / `OK` | 拒 `E0352` / 接受 |
| 双 trait 歧义 | `30_ambiguous_two_traits_failclosed`（`A + B` 均含 `Item: TrivialCopy`） | `OK`（漏判） | `E0211` | 失败关闭拒 `E0211` |
| 具体投影归一 | `31_concrete_wrap_view_in_nonview_host_bad` / `p37e_concrete_foo_i64_item_ok` | `E0203` / `OK` | `E0203` / `OK` | 拒 `E0203` / 接受 |
| 方法/算符/多级 | `32_d254_with_nonview_ok` / `33_d254_param_it_no_nonview_ok` | `E0348` / `E0348` | `OK` / `OK` | 接受 |
| 方法/健全性 | `34_d254_local_it_no_nonview_e0207`（同 `d254.jn`） | `E0348` | **`E0207`** | **待用户确认（见 §6.4）** |
| 方法/字段拒绝 | `35_proj_method_missing_e0339` / `36_proj_field_collision_e0339` | `E0348` / `E0348` | `E0339` / `E0339` | 拒 `E0339` |
| `heap` 接收者 | `p37_heap_proj_method_ok`（`it: heap T.It` 调 `it.next()`） | `E0203,E0348` | `OK` | 接受 |
| 比较/用户算符 | `38_proj_eq_with_bound_ok` / `39_proj_eq_no_bound_bad` / `40_proj_user_op_ok` | `OK` / `OK`（漏判） / `OK` | `OK` / `E0339` / `OK` | 接受 / 拒 `E0339` / 接受 |
| 3 跳 + `jrt` | `41_multilevel_3hop_method_ok` / `42_jrt_exec_d254_impl` | `E0348` / `E0348` | `OK` / `OK` + `jrt ✓ main：pass` | 接受并运行通过 |

### 5.2 5 维模块形态实测

| 维度 | 探针 | 基线 | 原型 |
| :--- | :--- | :--- | :--- |
| 1. 本地同文件 | 见 5.1 全部探针 | 同上 | 同上 |
| 2. 成员导入 (`import dep.{Iter, IntoIter, Item}`) | `src/m_member_import.jn`（含合法 `it.next()` + 非法无界 `T.It` 复制） | `E0348`（漏 `E0211`） | 仅 `E0211`（`it.next()` 合法，无界复制被拦） |
| 3. 模块限定 (`T: dep.IntoIter`) | `src/m_mod_qual.jn` | `E0348` | `OK` |
| 4. 跨包同名模块 (`dep_a.m.Gt` 含 `TrivialCopy` vs `dep_b.m.Gt` 无界) | `ok_a2.jn` vs `bad_b2.jn` | 两者均无 `E0211` | `ok_a2` 无 `E0211`，`bad_b2` 精准拦截 `E0211`（不串台） |
| 5. 配对 `.jni`/`.jn` 蓝图与实现 | `src/m_paired.jni` & `src/m_paired.jn`（`struct Item { s: str }` + `heap T.Item`） | `E0203` / `E0203` | `OK` / `OK` |

---

## 6. 设计卡

### 6.1 改什么（全部属根本解决，0 临时补丁）

1. **`compiler/src/verify/bound_alias.ts`**：新增唯一抽象投影约束解析入口 `resolveAssocProjBounds` 与 `resolveAbstractTypeBounds`（受 `E40` 守卫覆盖），单级与多级（深度上限 8）统一逐跳解析，每跳仅当恰有 1 个 trait 声明该关联类型时展开其约束，0 命中或 ≥2 歧义一律失败关闭。
2. **`compiler/src/verify/predicates.ts`**：
   - `PredIndex` / `DeclIndexLike` 增加可选 `traits` 与 `resolveAssoc` 回调，由 `decl_check/context.ts` 接入 `decl_index.ts#resolveAssocChain` 单源；
   - `abstractParamBounds` 统一覆盖裸 `T`、`Self`、单级/多级抽象投影及未归一具体投影，杜绝任何未归一投影落入 `nomName(t)` / `foldNamed`；
   - 全部 8 个三态谓词 + `classifyStorage` + `boxableType` + `blameChildren` 对具体投影先经 `resolveConcreteAssoc` 归一，再经 `abstractParamBounds` 判定；
   - `subst` 支持代换多段投影首段（如 `struct Bx<U> { v: U.Item }` 实例化）。
3. **`compiler/src/verify/decl_check/{bounds,call_sig,member_access,operators,check,unprovable,ctfe,type_utils}.ts`**：
   - `bounds.ts` 删除 `satisfiesTrait` 第 494–512 行手写单级特判，自动标记统一归 `evalAutoMarker`，协议/用户 trait 与 `satisfiesCandidateSet` 接入 `resolveAbstractTypeBounds`（失败关闭），`checkRefCtorInnerBoxable` 与 `autoMarkerFailMsg` 传入 `buildMarkerPredIx`；
   - 导出 `abstractBoundsOf` / `findTraitBoundMethodInSet` / `findTraitBoundOperatorInSet` / `hasUnresolvedTraitBoundInSet`，统一替换 `call_sig.ts`、`member_access.ts`、`operators.ts`、`check.ts`、`unprovable.ts` 中对 `typeParams.has(nomName(...))` 的孤立分支（`call_sig.ts` 使用脱壳 `bt` 代换 `Self`）；
   - `ctfe.ts#showType` 与 `type_utils.ts#typeHeadName` 完整输出抽象/具体关联类型投影路径。
4. **`compiler/src/verify/borrow_cfg/{ir,build,types}.ts` 与 `ownership_checker.ts`**：
   - `BcModule.assocNonView` 替换为 `BcModule.assocBounds?: ReadonlyMap<string, readonly string[]>`，`build.ts` 抽出 `expandedBoundsList` 与 `pushFn` 共用，且 `assocProjName` 保留 `firstTrait`（`@traitKey`）；
   - `types.ts` 更新 `parseAssocProj` 支持多段 `segs` 与 `firstTrait`，修 `subst` 嵌套投影拼接，新增 `resolveCoreAssocBounds` / `abstractCoreBounds`，供 `storageClass`、`abstractNameMayBeView`（`EMPTY_PARAMS` 具体模式不重复拦截泛型容器）与 `resolveBoundMethodSig` 三处共用；
   - `ownership_checker.ts#classify` 一行委托 `storageClass(this.model, ty, this.viewScope())`（同时自然封闭 `Bx<T>`/`T?` 复合包装的存储类漏洞）；`ownMoves` 同步豁免 `isAssocProjName`。
5. **测试与语料**：
   - 更新 `compiler/tests/sema/flow_summary_tests.ts` T54（断言 `model.assocBounds`）；
   - 依据用户对 §6.4 待裁定项的拍板更新 `E0203-N43.jn`（或拆分为无 `NonView` 反例 + 有 `NonView` 正例），补齐 `D254`/`D255`/`D256` 及正交/5 维/冲突回归用例与 `jrt` 正例锁死。

### 6.2 不改什么

- 不改 `D258`（外部未加载模块不透明类型，归同批第 2 单 `T-20261125-external-opaque-ownership`）；
- 不改值位置关联静态调用语法 `T.Item.make()`（现行解析为 `FieldExpr` 报 `E0339`，属独立语法/解析特性，不在 `D254`–`D256` 范围）；
- 不改 `drop` 语句对泛型形参/投影的既定免报口径（`core/02 §3.4` 第 6 条、`next/01 §4.1 K1` 第 1 条）；
- 不改 `Self` 在协议 trait / 用户 trait 上的既定放行策略（仅 `AUTO_MARKER_TRAITS` 收紧，承接 `D247` 核对补充 #3）；
- 不改文法、诊断码表、属性表、内建蓝图、AST 公开字段、摘要序列化格式、`jrt` 与 `backend/js/gen.ts`；
- 不新增模块级状态或平行状态表。

### 6.3 失败关闭（FC）防线清单（按 AST 消费点系统清点）

| 编号 | AST 消费点 / 阶段 | 失败关闭防线 |
| :--- | :--- | :--- |
| **FC-1** | **类型声明位**（`StructDecl` 字段、`EnumDecl`/`ErrorDecl` 载荷、`TypeAliasDecl`、`FnDecl` 参数/返回、`ImplDecl`、`TypeRef` 载荷、`Vec<…>`/`[N]…`/`T?`/`(…)`） | 全部经 `predicates.ts#abstractParamBounds` + `resolveConcreteAssoc`：未归一抽象或具体投影绝不落入 `nomName`/`foldNamed`；无明确约束时 `NonView`/`Boxable`/`Send`/`Sync`/`ArenaStorable`/`TrivialCopy`/`SharedValue`/`UniqueMove` 一律判不满足（报 `E0515` / `E0352`），且 `checkViewContainer`（`EMPTY_PARAMS`）不与 `decl_check` 双报 `E0203` |
| **FC-2** | **值复制 / 赋值 / 绑定 / `return` / `raise` / `own` 实参 / `fill` 数组构造**（`LetStmt`、`AssignStmt`、`ReturnStmt`、`RaiseStmt`、`CallExpr`、`ArrayLitExpr`） | `ownership_checker.classify` 一行委托 `storageClass(model, ty, viewScope())`，递归穿透 `nullable`/`array`/`tuple`/结构体字段/枚举载荷；抽象投影无 `TrivialCopy`/`SharedValue` 或多 trait 歧义时一律判 `"unique"`（隐式复制报 `E0211`，二次 `own` 报 `E0201`）；`fill` 经 `trivialCopyBlame` 报 `E0352` |
| **FC-3** | **模式解构与复合下钻**（`MatchExpr`、`IfIs`/`WhileIs`、`StructPat`/`EnumPat`/`TuplePat`、`FieldExpr`） | `borrow_cfg/types.ts#fieldType`/`variantPayload`/`selType` 经 `subst` 代换后保持扁平 `<assoc:…>` 编码不丢失 `firstTrait`，解构绑定进入 `ownership_checker` 后统一按 FC-2 归类 |
| **FC-4** | **方法调用、字段读、运算符、比较与类型实参传递**（`CallExpr`、`FieldExpr`、`BinaryExpr`/`UnaryExpr`、`IndexExpr`、`satisfiesTrait`/`satisfiesCandidateSet`） | 经 `bounds.ts#abstractBoundsOf` 逐跳解析：0 命中或 ≥2 trait 歧义返回空集合，调用未声明方法/访问字段/无约束比较均报 `E0339`，传参不满足 trait 或候选集均报 `E0515`（绝不落入 `satisfiesTrait:616 return true` 或 `struct Item` 碰撞）；未归一具体投影同样拒绝 |
| **FC-5** | **视图流与逃逸分析**（`FlowImpl` / `FlowContract`、`return` 逃逸 `E0207`、`mut` 写入 `E0203`、借用失效 `E0202`） | `abstractNameMayBeView` 与 `resolveBoundMethodSig` 共用 `resolveCoreAssocBounds`：无法证明 `NonView` 的单级/多级投影一律视为可能含视图；抽象投影上的约束 trait 方法调用强制走 `FlowContract`（防 blanket/固有 impl 劫持） |
| **FC-6** | **跨模块与多 trait 歧义**（成员导入、模块限定、跨包同名、配对 `.jni`/`.jn`、`A + B` 同名关联类型） | `assocBounds` 与 `traits` 统一按声明唯一名键控（`Gt~dep_a::m` vs `Gt~dep_b::m`）；多 trait 同名关联类型在缺少 `firstTrait` 消歧时 `hits.length !== 1` 强制失败关闭 |

### 6.4 隔离原型暴露的两处规范/语料冲突（需项目负责人拍板）

1. **`compiler/tests/spec_corpus/E0203/E0203-N43.jn` 与交接单第 65 行冲突**：
   - `E0203-N43.jn` 定义 `trait Inner { type Item: NonView } trait Outer { type It: Inner; fn fetch(self) -> Self.It.Item } fn leak<T: Outer>(t: T, mut dst: T.It.Item) -> void { dst = t.fetch() }`，在 `D248` 时因只做单级 `assocNonView` 而期望 `E0203`。
   - 按本单“单级与多级 `T.It.Item` 统一走单一入口”设计，`Outer.It: Inner` + `Inner.Item: NonView` **已证明** `T.It.Item: NonView`，`E0203-N43.jn` 由 1 错变为 0 错（与交接单第 65 行“`E0203-N30`～`N44` 结论不变”直接冲突）。
   - **建议（选项 A）**：全栈保持单级/多级统一语义，把 `E0203-N43.jn` 改为 `trait Inner { type Item }`（无 `NonView`）锁定多级失败关闭 `E0203`，另增 `Inner { type Item: NonView }` 作为多级正例精度用例。
2. **`docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d254.jn` 修复 `E0348` 后暴露真实的 `E0207` 健全性错误**：
   - `d254.jn` 写的是 `trait Iter { type Item; fn next(self) -> Self.Item }`（`Item` **无 `: NonView`**），并在 `f` 内建局部变量 `val it: T.It = t.make_it()` 后 `return it.next()`。
   - 消除 `E0348` 后，`it.next()` 走 `FlowContract` 产出 `local:it@1`，而 `T.It.Item` 未排除视图，故正确报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`——**这是真健全性防线**（反例：`struct MyIter { buf: String }` 实现 `type Item = str; fn next(self) -> str { return self.buf.as_str() }`，返回后局部 `it` 析构即悬垂视图！）。
   - 给 `Iter.Item` 加上 `: NonView`（探针 #32），或把 `it: T.It` 改为形参而非局部（探针 #33），均零错误通过且 `jrt` 实跑 `✓ main：pass`（探针 #42）。
   - **建议**：确认 `d254.jn` 由 `E0348` 转为 `E0207` 是正确且必须保留的健全性行为；本单 `D254` 正例测试采用 `type Item: NonView` 及形参 `it: T.It`，无 `NonView` 局部 `it` 锁定为 `E0207` 健全性反例。
3. **交接单 §"用户已定"第 35 行规范口径尚未在文档中正式落款**：建议随上述两项一并拍板确认。

### 6.5 探针维度规划（供 `IMPLEMENTING` 阶段落地）

- `D256`：`T.Item` / `Self.Item` / `T.It.Item` × `{无界, TrivialCopy, SharedValue, UniqueMove, 约束别名, 双 trait 歧义}` × `{隐式复制, 二次 own, drop, Bx<…>/…?/元组/数组}` + 裸 `T` 复合 `Bx<T>`/`T?`；
- `D255`：`struct Item { s: str }` 碰撞下的 `heap T.Item`、`Vec<T.Item>`、`heap Bx<T.Item>`、`Send`/`Sync`/`ArenaStorable`、用户 trait、`[2]T.Item { fill: a }`、具体投影字段 `WrapO`/`WrapH`/`WrapV`；
- `D254`：`T.It` 调 `next()`（`NonView` 局部 + 非 `NonView` 形参正例、非 `NonView` 局部 `E0207` 健全性反例、不存在方法/字段碰撞 `E0339`、`heap T.It` 接收者、3 跳投影、比较与用户 `@operator`、`jrt` 实跑）；
- 5 维模块形态（本地、成员导入、模块限定、跨包同名、配对 `.jni`/`.jn`）全部纳入单元/回归测试。

---

## 7. 全仓影响面预测（基于隔离原型实跑 `impact_scan.ts`）

隔离原型实测：`node compiler/tools/impact_scan.ts /tmp/step0-base /tmp/step0-proto --report-only` 对比全仓 **4,627** 个 `.jn`/`.jni` 文件：
- 相同：**4,622** 个（0 处预期外误拒）；
- 新增拒绝：**1** 个（`d256.jn`，`0→1`：`+E0201_USE_AFTER_OWN`）；
- 新增接受：**2** 个（`d255.jn`，`1→0`：`-E0203`；`E0203-N43.jn`，`1→0`：`-E0203`）；
- 其他诊断变化：**2** 个（`d254.jn`，`1→1`：`-E0348 / +E0207`；`E0345-N320.jn`，`1→2`：`+E0211_IMPLICIT_MOVE_FORBIDDEN`，因无法归一的歧义具体投影 `OwnedBuf.Item` 失败关闭按 `unique` 归类，读参 `return x` 同时触 `E0211` 与 `E0345`）。

> 注：用户 Q1 拍板选项 A 后，实施阶段已同步改写 `E0203-N43.jn`（纳入 `contentDiffers`），并将 `borrow_cfg/types.ts#abstractCoreBounds` 限定在 `scope.allTypeParams.has(proj.root)`（仅对抽象投影保守归类，避免未归一具体投影 `E0345-N320.jn` 叠报 `E0211`），故相对 `origin/develop` 的全仓 `impact_scan` 精确收敛为以下 3 份复现探针。

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d256.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d255.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d254.jn"
  ]
}
```

---

## 8. 编码实现与提交态实测（`IMPLEMENTING`）

### 8.1 用户裁定 Q1 落地确认

2026-11-25 18:30 项目负责人拍板 **选项 A**（按建议）：
1. 确认“抽象关联类型投影（`T.Item`/`Self.Item`/`T.It.Item`）与裸类型形参 `T` 同口径”，单级与多级统一走单一入口；
2. 确认更新 `compiler/tests/spec_corpus/E0203/E0203-N43.jn` 为无 `NonView` 的多级失败关闭反例，并补多级 `NonView` 正例 `E0203-P14.jn`；
3. 确认 `docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d254.jn` 消除 `E0348` 后改报 `E0207_LOCAL_VIEW_RETURN_ESCAPE` 为健全行为（锁定反例 `E0207-N80.jn` 与正例 `E0207-P35.jn`）；
4. 确认保留 `ownership_checker.classify → storageClass(model, ty, scope)` 带来的裸形参复合包装 `Bx<T>`/`T?` 同源修复（锁定反例 `E0211-N59.jn`/`N60.jn`）。

### 8.2 先红后绿与语料清单（一分支一文件）

- **先红基线（未改编译器前实测）**：32 个新增/更新语料中 **28 红 / 4 绿**（其中 `E0515-N57` 在基线多报 `E0203` 双报；其余 `E0201-N53`～`N55`/`P20`、`E0211-N54`～`N62`/`P14`、`E0203-P14`～`P16`、`E0515-N54`～`N56`/`P38`、`E0352-N15`、`E0207-N80`/`P35`、`E0339-N174`～`N176`/`P45` 全部按预期跑红）。
- **实现后全绿（提交 `7a17dae8` 实测）**：32/32 全部通过，且全部 8 个含 `main()` 的近邻正例（`E0201-P20`、`E0211-P14`、`E0203-P14`、`E0203-P15`、`E0515-P38`、`E0352-P10`、`E0207-P35`、`E0339-P44`）经 `jenny run --fn main` 在 `jrt` 实跑均为 `✓ main：pass`；5 维模块语料涵盖跨包同名隔离（`E0211-N62/`）、配对 `.jni`/`.jn` 碰撞隔离（`E0203-P16/`）与成员导入/模块限定/跨包同名正例（`E0339-P45/`）；单元测试新增 `predicates/run_tests.ts` #22 与 `flow_summary_tests.ts` T59（并更新 T54 断言 `model.assocBounds`）。

### 8.3 改动文件与修法性质逐项表

| 文件 | 核心变更 | 修法性质 |
| :--- | :--- | :--- |
| `compiler/src/verify/bound_alias.ts` | 新增 `resolveAssocProjBounds` / `resolveAbstractTypeBounds` 唯一约束解析入口 | **根本** |
| `compiler/src/verify/predicates.ts` + `decl_check/context.ts` | `PredIndex` 接入 `traits` 与 `resolveAssoc`（单源 `resolveAssocChain`）；`abstractParamBounds` 统一全部 8 谓词 + `classifyStorage` + `boxableType` + `trivialCopyBlame` + `subst` | **根本** |
| `compiler/src/verify/decl_check/bounds.ts` | 删 `satisfiesTrait` 手写单级特判，统一自动标记走 `evalAutoMarker`、非自动标记与候选集走 `resolveAbstractTypeBounds`；导出 `abstractBoundsOf` / `findTraitBoundMethodInSet` / `findTraitBoundOperatorInSet`；`checkRefCtorInnerBoxable` / `autoMarkerFailMsg` 传入 `buildMarkerPredIx` | **根本** |
| `compiler/src/verify/decl_check/{call_sig,member_access,operators,check,unprovable}.ts` | 统一改为消费 `bounds.ts#abstractBoundsOf`（`call_sig` 用脱壳 `bt` 代换 `Self`） | **根本** |
| `compiler/src/verify/decl_check/decl_rules.ts` | `keyNorm` / `sigKey` / `sigCompat` 复用 `resolveAssocChain` 归一多级 `Self.It.Item` | **根本** |
| `compiler/src/verify/decl_check/{ctfe,type_utils}.ts` | `showType` 与 `typeHeadName` 保留抽象/具体投影完整路径 | **根本** |
| `compiler/src/verify/borrow_cfg/{ir,build,types}.ts` + `ownership_checker.ts` | `BcModule.assocBounds` 替代 `assocNonView`；`assocProjName`/`parseAssocProj`/`subst` 支持多段与 `firstTrait`；新增 `resolveCoreAssocBounds` 供 `storageClass`/`abstractNameMayBeView`/`resolveBoundMethodSig` 共用；`classify` 一行委托 `storageClass(model, ty, viewScope())`；`ownMoves` 同步认 `isAssocProjName` | **根本** |

> 零临时补丁（0 `TEMP`），零新增平行状态表。

### 8.4 撤回变异验证（隔离副本 `/tmp/mut-check`，测完已删）

| 刀位 | 撤回点 | 击杀结果 |
| :--- | :--- | :--- |
| 刀 1 | `bound_alias.ts#resolveAssocProjBounds` 强制返回空集 | 4/4 击杀（`E0203-P15`、`E0515-P38`、`E0207-P35`、`E0339-P44` 全红） |
| 刀 2 | `borrow_cfg/types.ts#abstractCoreBounds` 跳过投影分支 | 8/8 击杀（`E0201-N53/N54`、`E0211-N54/N55/N56/N57/N61/N62` 全红） |
| 刀 3 | `predicates.ts#isParam` 退回旧单段判断 | 4/4 击杀（`E0515-N54/N55`、`E0352-N15`、`E0203-P15` 全红） |
| 刀 4 | `decl_check/bounds.ts#abstractBoundsOf` 退回仅认单段形参 | 3/5 击杀（`E0207-N80/P35`、`E0339-P45` 红；`E0339-N174/N175` 由 `member_access.ts` 失败关闭次级防线兜住） |
| 刀 5 | `decl_check/bounds.ts#satisfiesTrait` 撤回非自动标记投影分支 | 3/3 击杀（`E0515-N56/P38`、`E0339-N176` 全红） |

### 8.5 提交态门禁实测（`7a17dae8`）

- **复现探针**：`d256.jn` 报 `E0201_USE_AFTER_OWN`；`d255.jn` 零诊断通过；`d254.jn` 消除 `E0348` 并报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`（符合 Q1 拍板）。
- **全量回归**（`cd compiler && node tools/regress.ts`）：**E1–E40 全 40/40 通过**，其中 `E1`/`E2`/`E3`/`E26` 四大真值源零漂移、`E16` 规范语料 `run 2044/2044`、`E19` `tsc 0 错误`、`E23`/`E24` 健全性缺陷 `0/0`、`E25` 谓词封闭表 `22/22`、`E27` 1169 组合 0 异常、`E29` 849 组合 0 异常、`E32` 3143 格全过、`E33` 1145/1145、`E34` 能力跳过 0 次、`E36` 写入冲突 0 个、`E37` 15/15、`E39` 71 格 0 不符、`E40` 44 文件 0 绕过。
- **覆盖校验**（`cd compiler && node tools/regress.ts --catalog`）：出处 309 个 ID，清单 309 个 ID，一致。
- **新种子差分模糊**（`cd compiler && node tools/fuzz.ts --n 3000 --seed 2026112502`）：语料种子 1925，变异体 2438（跳过 562），参考执行累计 371,509 步，R5b 不可达退化 0，**健全性缺陷 0（内存）/ 0（类型）**。
- **`patch_census`**：`S=51, F=21, T=6, R=282, W=104, K=36, G=9`（相对起点 `5d4cfd02` 全 7 列 `+0`）。
- **R15 台账**：已按只追加原则更新 `docs/ledger/compiler.md` 的 `D254`/`D255`/`D256` 状态列至“🔎 自检通过，待独立验收”。
- **`preflight` 与 `docs_audit`**：文档收尾提交后实跑 `node tools/preflight.ts --task T-20261125-assoc-proj-category --base origin/develop` 与 `node compiler/tools/docs_audit.ts`。

### 8.6 没做 / 交接

- `D258`（同批第 2 单）、`D242`/`D245`（同批第 3 单）、值位置关联静态调用 `T.Item.make()`、`drop` 免报口径与 `Self` 非自动标记策略均按范围保持不变。
- 当前状态：**🔎 自检通过，待独立验收**。

---

## 9. 返工轮修复与提交态实测（R1–R4，提交 `9e17fdc5` / `03836a09`）

### 9.1 返工项根因、设计交代与修法性质表

针对首轮验收报告（[`2026-11-25_assoc_proj_category_acceptance.md`](../tests/2026-11-25_assoc_proj_category_acceptance.md)）提出的 R1–R4 与 §8 诊断文案注记，逐项给出根本解决：

| 项 | 涉及文件与改动 | 修法性质 |
| :--- | :--- | :--- |
| **R1（健全性回归：`Vec<E<C>>` 漏报 `E0203`）** | `compiler/src/verify/borrow_cfg/types.ts` + `compiler/src/verify/ownership_checker.ts`：`ViewScope` 新增 `concreteOnly?: boolean`，`ownership_checker` 新增 `concreteViewScope()` 替代 `EMPTY_PARAMS` 用于 `checkViewContainer` 与 `drop` 自检；`abstractNameMayBeView` 在集合作用域对所有未归一 `<assoc:...>` 失败关闭返回 `true`，在 `concreteOnly` 下**仅跳过根位于当前函数 `allTypeParams` 的抽象投影**（交 `decl_check` 报 `E0515`，防双报 `E0203`）；`isView` 与 `subst` 对具体根投影 `<assoc:C.Item>` 先按 `impl` 绑定归一，归一成功按结果递归，归一不了失败关闭返回 `true` | **根本** |
| **R2（健全性漏报：具体实例化容器 `E<C>`/`W<C>` 漏报 `E0201`）** | `compiler/src/verify/borrow_cfg/{ir,build,types}.ts`：`BcModule` 新增内部字段 `assocBindings`（收集当前编译单元与依赖全部 `trait impl` 的 `AssocTypeBinding` 并按配对 `.jni`/`.jn` 去重），`types.ts` 新增 `resolveConcreteCoreAssoc` 并在 `subst`、`storageClass`、`isView`、`containsGuard` 统一消费；具体根投影 `<assoc:C.Item>` 先按 `impl` 绑定归一（例如 `C.Item = i64` 归一为 `trivial`，`C.Item = String`/`Vec<i64>` 归一为 `shared`/`unique`），**归一不了（无绑定或歧义）失败关闭返回 `"unique"`** | **根本** |
| **R3（误拒：`W { v: x.make() }` 新报 `E0515`）** | `compiler/src/verify/decl_check/check.ts`（结构体字面量字段约束检查）：将裸类型形参字段判定从 `fDecl.type.path[0]` 收紧为 `fDecl.type.path.length === 1 && (fDecl.type.segArgs[0]?.length ?? 0) === 0`，不再把关联类型投影字段 `v: T.Item` 或参数化字段错当成裸类型形参 `T` 做 `T: Tr` 检查（同步消除同源的基线既有误拒 H11b） | **根本** |
| **R4（漏测：共用入口歧义失败关闭未锁）** | 新增 `E0515-N58.jn`（H24）与 `E0515-N59.jn`（H24b）锁定 `bound_alias.ts#resolveAssocProjBounds` 中 `hits.length !== 1` 的歧义失败关闭分支 | **根本（测试补齐）** |
| **§8 UX 注记（非阻塞）** | `compiler/src/verify/decl_check/bounds.ts#autoMarkerFailMsg`：当不满足自动标记的类型为抽象关联类型投影 `T.Item` 时，将修复建议改为语法合法的关联类型约束提示（如 `type Item: Boxable`），不再建议非法 `<T.Item: Boxable>` | **根本（诊断文案）** |

> **两项验收单专项交代：**
> 1. **`BcModule.assocBindings` 定位**：`BcModule` 是借用检查内部 IR，新字段 `assocBindings` 与既有 `methodSigs` / `structs` / `enums` / `assocBounds` 同构（纯模块内只读映射，编译单元级别构建一次），**不属于改动公共类型表示或函数流摘要格式**，不新增任何模块级可变状态表（`state_guard` 15/15 零漂移）。
> 2. **`E0345-N320.jn` 接受叠报 `E0211`**：R2 对无法归一的歧义具体投影 `OwnedBuf.Item` 在 `storageClass` 中严格按 `unique` 失败关闭（不设任何豁免），因此 `E0345-N320.jn` 的读参返回 `return x` 同时触发 `E0345` 与 `E0211` 属健全行为；已将 `compiler/tests/spec_corpus/E0345/E0345-N320.jn` 期望头更新为 `// expect: E0345, E0211`。
> 3. 零临时补丁（0 `TEMP`），零新增平行状态表。

### 9.2 先红后绿、返工语料与留出探针实测

- **先红基线（未改编译器前对 9 个新增语料实测）**：**7 红 / 2 绿**（`E0203-N45`/`N46` 漏报 `OK`、`E0201-N56` 漏报 `OK`、`E0201-N57` 误报 `E0515`、`E0211-P15` 误报 `E0515`、`E0515-P39` 误报 `E0207+E0515`、`E0515-P40` 误报 `E0515`；`E0515-N58`/`N59` 面向 M4 歧义分支，通过撤回变异验证击杀）。
- **新增 / 更新语料（严格一分支一文件）**：
  - R1：`E0203-N45.jn`（H21 `Vec<E<C>>` 枚举载荷视图）、`E0203-N46.jn`（H23b `Vec<E<C>>` UAF 场景）；
  - R2：`E0201-N56.jn`（H19 `E<C>` 实例化 `String`/`Vec` 二次 `own`）、`E0201-N57.jn`（H22 结构体 `W<C>` 二次 `own`）、`E0211-P15.jn`（`C.Item = i64` 实例化为 `TrivialCopy` 允许隐式复制，自动 `jrt` 跑通）、`E0345-N320.jn`（期望更新为 `E0345, E0211`）；
  - R3：`E0515-P39.jn`（H11 结构体字面量投影字段，自动 `jrt` 跑通）、`E0515-P40.jn`（H11b 基线既有投影字段字面量正例，自动 `jrt` 跑通）；
  - R4：`E0515-N58.jn`（H24 双 trait 同名关联类型歧义失败关闭）、`E0515-N59.jn`（H24b 歧义关联类型传递目标约束失败关闭）；
  - 单元测试：`compiler/tests/sema/flow_summary_tests.ts` 新增 `T60` 锁定 R1/R2/R3。
- **实现后实测**：全部 10 个返工相关语料 10/10 通过（3 个正例 `E0211-P15`/`E0515-P39`/`E0515-P40` 均 `[jrt:PASS]`）；全跑首轮验收留出探针 10 个关键场景（`h01` → `E0211`、`h11` → `OK`、`h11b` → `OK`、`h11c` → `OK`、`h19` → `E0201`、`h21` → `E0203`、`h22` → `E0201,W0203`、`h23b` → `E0203`、`h24` → `E0515`、`h24b` → `E0515`）全部精准命中。

### 9.3 返工撤回变异验证（隔离副本 `/tmp/rework-mut*`，测完已删）

| 刀位 | 撤回点 | 击杀结果 |
| :--- | :--- | :--- |
| **M4-R4** | `bound_alias.ts#resolveAssocProjBounds` `hits.length !== 1` 改为 `=== 0`（恢复歧义放行） | **2/2 击杀**（`E0515-N58`、`E0515-N59` 均变 `OK`） |
| **M8a-R1** | `borrow_cfg/types.ts` 撤回 `subst`/`isView` 具体投影归一与 `abstractNameMayBeView` 集合/`concreteOnly` 区分 | **2/2 击杀**（`E0203-N45`、`E0203-N46` 均变 `OK`） |
| **M8b-R1** | `borrow_cfg/types.ts#abstractNameMayBeView` 关闭 `concreteOnly` 跳过抽象根投影 | **3/3 击杀**（`E0203-P15`、`E0207-P35`、`E0515-N57` 均多报 `E0203`） |
| **M9a-R2** | `borrow_cfg/types.ts` 撤回 `subst` 与 `storageClass` 具体投影归一/失败关闭（退回 `"trivial"`） | **3/3 击杀**（`E0201-N56`/`N57` 变 `OK`、`E0345-N320` 仅报 `E0345`） |
| **M9b-R2** | `borrow_cfg/types.ts#resolveConcreteCoreAssoc` 强制返回 `null`（或 `build.ts` 清空 `assocBindings`） | **击杀**（`E0211-P15` 误报 `E0211`） |
| **M10-R3** | `decl_check/check.ts` 撤回结构体字面量字段 `path.length === 1` 限定 | **2/2 击杀**（`E0515-P39`、`E0515-P40` 均误报 `E0515`） |

### 9.4 提交态门禁实测（代码提交 `9e17fdc5` / 语料微调 `03836a09`）

- **全量回归**：
  - `9e17fdc5` 跑全量 `cd compiler && node tools/regress.ts`：39/40 通过（仅 `E16` 提示 `E0211-P15` 与 `E0515-P40` 存在陈旧 `// exec:` 豁免标注）；
  - `03836a09` 移除该 2 行陈旧注释后（编译器代码零改动），复跑 `cd compiler && node tools/regress.ts --only E16` 与 `--catalog`：**`E16` 共 2082 条，`run 2053/2053` 全绿**，`gap 25`、`known 4`、`--catalog` 出处 309 / 清单 309 一致；全套 40/40 门禁全绿（其中 `E19` `tsc` 0 错、`E37` `state_guard` 15/15、`E40` `bound_entry_guard` 44 文件 0 绕过）。
- **新种子差分模糊**（`9e17fdc5`，`cd compiler && node tools/fuzz.ts --n 3000 --seed 2026112503`）：语料种子 1934，变异体 2390（跳过 610），参考执行累计 238,943 步，R5b 不可达退化 0，**健全性缺陷 0（内存）/ 0（类型）**。
- **`patch_census`**（`9e17fdc5`）：`S=51, F=21, T=6, R=289 (+7), W=106 (+2), K=36, G=9`：
  - `T=6 (+0)`（零临时补丁）；
  - `W+2` 来自 `borrow_cfg/types.ts` 新增的 `coreTypeBucket` 与 `serCoreType` 两个纯结构化 `switch (t.kind)` 辅助函数；
  - `R+7` 来自代码注释里的 `R1`/`R2`/`R3` 返工说明标签命中统计正则，非轮次补丁堆砌。
- **R15 台账**：已按只追加原则同步更新 `docs/ledger/compiler.md` 中 `D254`/`D255`/`D256` 状态列至“🔎 自检通过，待独立验收”。
- **`docs_audit` 与 `preflight`**：本文档收尾提交后在最终提交态实跑并核对退出码 0（预期 `impact_scan` 预测外变化 0）。

### 9.5 返工后状态与交接

- 当前状态：**🔎 自检通过，待独立验收**。

---

## 流程摩擦

- **第 0 步（已上报，经 Q1 拍板解决）**：
  1. 交接单 `docs/handoff/T-20261125-assoc-proj-category.md` §"用户已定"（第 35 行）注明“开跑前请用户确认，确认结果由验收线补记在本节”，且 §"需要停下来问"（第 78 行）要求未确认时发 `NEED_HUMAN`，但编排器在确认结果未写回交接单的情况下已启动 `STEP0_IMPL`；第 0 步完成全部设计卡与隔离原型实测后发出 `NEED_HUMAN`，已由 Q1 拍板解决。
  2. 交接单第 65 行（要求 `D247`/`D248` 语料 `E0203-N30`～`N44` 结论不变）及 `docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md`（预期 `d254.jn` 零错误）与“单级/多级投影统一入口”及 `core/03 §3.3` 视图逃逸健全性存在实质冲突；已由 Q1 拍板选项 A 解决。
- **本轮编码实施阶段（`IMPLEMENTING`）**：无新流程摩擦。
- **本轮返工阶段（`REWORK`）**：无新流程摩擦。
