# 结构设计卡（v3）：`S3-Spin-4` 第 2 轮返工（模板实体身份统一与遗留收口）

> **状态**：✅ 验收线复核 **`PASS_WITH_NOTES`**（已吸收全部 6 条随单订正，准予立即按本卡启动第 2 轮返工）
> **任务 ID**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`（批次 `B-20261215-s3-spin-4`）
> **触发依据**：`AGENTS.md` §3 铁律 5 + [`implementation_sop.md`](../rules/implementation_sop.md) §4 第 4 条 & §4.2（两轮健全性缺陷均属“以名字/位置代替实体身份”同类复发；复核报告 [`2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework.md`](../tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework.md) 与首轮设计评审 [`2026-12-16_s3_spin_4_rework2_design_review.md`](./2026-12-16_s3_spin_4_rework2_design_review.md)）
> **基准 `HEAD`**：分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 当前 `HEAD` = `3fa52ef84`（待验代码快照 `122d25e9`，merge-base `07e5ac1d`）
> **修法性质承诺**：本卡全部 5 块改动均为**根本解决**（与 `frontend/blueprint_signature.ts` 共用同一套基于 `declKey` 的中立层 `impl` 序列化实现、零新增平行表、净删 2 条名字兜底与 1 套局部名平行豁免，预期 `patch_census` 七列不增或净减）。

---

## 0. 待用户裁定项（已拍板）

### 裁定 1（评审 R5）：`pub`/`pkg @spin fn` 模板体内裸头静态关联成员（如 `Box.ps()`）公私候选并存时的 `E0521` 口径

- **背景**：按 R03 IT-5 文法，静态关联调用不能写 `Box<bool>.ps()`（报 `E0105`），只能写裸头 `Box.ps()` 或类型别名 `SI.ps()`。当 `pub @spin fn` 模板体内含依赖 `T` 的 `Box.ps(...)` 调用，而本模块同时存在多个不相交固有 `impl`（如 `impl Box<i64> { pub fn ps }` 与 `impl Box<bool> { fn ps }`）**公私并存**、定义处无法唯一确定命中哪个 `impl` 时，如何执行 R19 §5.3 的 `E0521` 检查。
- **用户已定（2026-12-16，选 A）**：**两阶段精确检查**——
  1. **定义处（`decl_rules.ts#checkSpinTemplatePrivateRefs`）**：裸头按名义类型身份 `declKey` 收集本模块全部候选固有 `impl` 同名成员（别名先按定义模块展开）；若候选集非空且**全部**候选均可见性不足（`visRank < reqRank`），定义处立即报 `E0521`；若公私并存，定义处放行；
  2. **实例化后复查（对带 `spunOrigin.templateVis` 的展开体）**：`.spun` 展开体完成全量定型后，对实际命中的定义模块成员（按所有带 `inst.callee.fn` 的节点对象身份，含嵌套 `@spin fn` 与 `@operator` 方法）复查可见性，若实际命中了私有/`pkg` 成员则立报 `E0521`（零误报且零漏报）；同时同批修订 `R19 §5.3` 与 `R15` `E0521` 条文并运行 `diag-sync`（规范与实现同批切换）。
- **范围外顺手事项（已确认不扩本单）**：验收线静态审出 `verify/decl_check/decl_index.ts:449-457` `constMethodBodies` 仍按“头名.方法名”建键，可能存在不相交 `impl` 同名 `const fn` 串体风险；本单不扩范围，在任务日志“需留意事项”登记待后续独立核查/登台账。

---

## 1. 现状实证与根因清点（基准 `3fa52ef84` / `122d25e9`）

### 1.1 两轮健全性缺陷的共同根因

| 轮次 | 健全性缺陷 | 实测表现 | 共同根因 |
| :--- | :--- | :--- | :--- |
| 第 1 轮（已根治） | S1 / S2 | 嵌套调用、`@spin for` 各轮串实例、吞外层调用 | 以 `span` / 行号 / 名字代替**调用点身份**（首轮返工已改为节点对象身份，首轮 42 格 42/42 全过） |
| 第 2 轮（本次收口） | **S5 / S6** + F11 / F12 / W0309 隐患 | `impl Box<i64>` 与 `impl Box<bool>`（及 `impl A<1>` 与 `impl A<2>`）各自声明同名 `@spin fn` 时：串用第一个 `impl` 的函数体（`h32`/`h34`）、串用 `.jni`/`.jn` 契约（`h35`/`h36`）、两实例符号撞名报 `E0339` 并漏内部名（`h33`）、`E0521` 漏报（`h41`）与跨宿主误报（`h42`）、`W0309` 漏报 | 以“宿主头名 + 方法名”（甚至仅方法名）代替**固有 `impl` 成员实体身份**，丢弃完整目标模式实参、依赖私有别名及常量形参位置归一 |

### 1.2 全仓问题精确清单（实测 `文件:行号`）

| 编号 | 位置（`文件:行号`） | 当前实现（问题） | 对应复核 / 评审项 |
| :--- | :--- | :--- | :--- |
| **K1** | `compiler/src/sema/spin_weaver.ts:503-508` | `bpContractsByKey.set(\`method:${mk}:${ownerK}:${m.name}\`, ...)`（`ownerK = nomName(ownerT)` 丢目标实参，且别名用调用方 `idx.typeAliases` 缺依赖 `.jn` 私有别名） | **S6**（`h35`）、**R3** |
| **K2** | `compiler/src/sema/spin_weaver.ts:564-590` | `byKey` 用 `method:${mk}:${ownerK}:${m.name}`，第二个 `impl` 撞键走 `byFnObj.set(m, prev)` 绑到第一个 `impl`；另 L558–559 `freeByDeclKey` 多写了一条 `unameOfKey` 副键 | **S5 / S6**（`h32`/`h34`/`h36`）、加固 #4 |
| **K3** | `compiler/src/sema/spin_weaver.ts:469,475,587,2278-2291` | `methodByOwnerAndName` 及 `resolveTemplateForFn` 两条按名字兜底路径（复核插桩命中 0 次，一旦触发必串模板） | 残留死代码（复核 §4 & §6 #5） |
| **K4** | `compiler/src/sema/spin_weaver.ts:2748-2749` | `makeSpunSymbol(defModKey, ownerKey, fnName, allKeys)` 与 `idKey` 仅含 `ownerKey` 裸头名，不含 `impl` 目标模式 | **F11**（`h33` 报 `E0339` 漏内部名） |
| **K5** | `compiler/src/sema/check.ts:671-700` | `W0309` 统计自行拼 `bpPubMethods.add(\`${ok}.${m.name}\`)` 与 `method:${curModKey}:${ok}:${m.name}`；跨编织遍合并 `allInstantiatedTemplates` 时若依赖 `nomName` 还会因名字表漂移误报；告警文案只打 `${ok}.${m.name}` | **W0309** 同源撞键、**R3**、加固 #5 |
| **K6** | `compiler/src/verify/decl_check/decl_rules.ts:440-454` | `effVis` 扫描蓝图时只比 `m.name === d.name && m.isSpin === true`，不区分自由函数 / 固有 `impl` / trait `impl` 宿主，也不核对目标模式 | **F12**（`h42`）、加固 #3 |
| **K7** | `compiler/src/verify/decl_check/decl_rules.ts:458-496,559-568` | `localImplMemberVis` 按 `${ownerName}.${memberName}` 建键取最大可见性；`checkSpinTemplateBodyMin`（L669–692）漏检 `body.tail` | **F12**（`h41`）、**R5** |
| **D1** | `compiler/src/sema/spin_weaver.ts:2323-2328,2348-2355` | ① `impl<T> S<T> { @spin fn all(self) }` 由 `operators.ts:345` 写 `implArgs: [], recvDicts: true`，编织器判未具体化报 `E0355`；② 静态关联 `SI.mk(...)` 无 `recvTy`，回退未代换 `S<T>` 报 `E0347`；③ 具体特化 `impl Box<bool> { @spin fn mk() }` 经 `Box.mk()` 时 `call_sig.ts:851` 写 `implArgs=[bool]` 但 `typeParams.length===0` 误拒 | **F13**（`h37`/`h38`/`h39`）、**R6/R7/R8** |
| **D2** | `compiler/src/sema/spin_weaver.ts:685-698` & `:761-787` | `specializeTypeForSpun` 仅在 `idxSeg === 1` 消歧，第 2 跳及以上（`T.It.Item` / `Self.It.Item`）未推进约束；`substTypeForEval` 连单级消歧都没有；调用 `resolveAssocBindingResult` 不归约嵌套绑定 `type It = X.Item` | **F14**（`h40`、`E0211-P14`）、**R9**、加固 #2 |
| **D3** | `compiler/src/sema/spin_weaver.ts:618,1421,1512,3158-3159` & `verify/ownership/move.ts:33` | `redundantOwn` 共有 **6** 处调用点（`move.ts:87,137,222,342` 与 `call.ts:126,218`）；`f(own x)` 目前因 `CallArg.span` 含 `own` 关键字而依赖 `w0203ExemptLocalNames` 兜底，MB5 存活系缺用例导致 | **MB5**、**R10**；另 MB1/MB3/MB6/MB8 缺仓库杀手用例 |
| **D4** | `compiler/src/sema/check.ts:341-344` | 依赖模块仅在 `depWeave.didWeave === true` 时才合并 `depWeave.diagnostics`，导致失败关闭错误（FC-R2/R4/R5）在依赖模块中会被吞掉 | 加固 #1 |
| **D5** | `docs/log/tasks/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md` §16.1 | 自报 `spin_weaver.ts` “瘦身至约 1230 行”（实测 **3232 行**）与“全部为根本解决”（首轮 F4 为补丁）失真 | 复核 §5 & §6 #7 |

---

## 2. 单一真值源结构方案

### 2.1 块 A：基于 `declKey` 的中立层统一 `impl` 与 `@spin` 模板身份键（解决 K1～K5、R1～R4）

**唯一定义处**：中立纯语义层 `compiler/src/sema/type_subst.ts`（零 `verify/` 依赖，满足 `E43`；`frontend/blueprint_signature.ts`、`sema/spin_weaver.ts`、`sema/check.ts`、`verify/decl_check/decl_rules.ts` 四方均可单向无环导入，**消除 `blueprint_signature.ts` 与编织器之间的平行序列化实现**）。

新增纯函数（与 `frontend/blueprint_signature.ts:267` `implKeyOf` 合并共源）：

1. **`collectModuleAliases(defModFiles, allFiles) -> { byKey: Map<string, TypeAliasDecl>; byName: Map<string, TypeAliasDecl> }`**（定义模块独立别名视图，解决 **R3**）：
   - 先收集全包/全部已装载文件的 `TypeAliasDecl` 按 `declKey` 入 `byKey`；
   - 再仅收集**定义模块自身**（同 `defModKey` 的 `.jn` 与配对 `.jni`，含私有别名如 `type SI = S<i64>`）入 `byName` 与 `byKey`；
   - 常量求值环境同样按**定义模块**的顶层 `const` 声明 + 导入可见 `const` 构造 `evalConstKey(e: Expr): string | null`（复用 `sema/const_eval.ts#evalConstExpr`，将常量求值为 `#<int>` / `#b:<bool>` / `#c:<char>` / `#s:<str>`）。
2. **`canonicalImplTargetKey(d, opts) -> { readonly ok: true; readonly key: string } | { readonly ok: false; readonly reason: string }`**（解决 **R1、R2、R3**，统一返回契约）：
   - **零环约束**：`sema/type_subst.ts` **严禁导入 `sema/const_eval.ts`**（避免与 `const_eval.ts:53` 成环），`evalConstKey` 必须由调用方从外部注入。
   - 参数：`d: ImplDecl`、`opts: { aliases: { byKey; byName }; evalConstKey?: (e: Expr) => string | null; ptrBytes?: 4 | 8; assocResolver?: (t: TypeName) => TypeExpr | null }`。
   - **不含 `canonImplBoundsSuffix`（R2）**：严格遵守 R03 §1.5 IT-4（约束不参与 `impl` 重叠判定）与 R05 配对口径，绝不把约束写进身份键。
   - **不依赖 `nomName` / `installNameTable`（R3）**：具名类型直接按展开别名后的 `@${declKey}` 序列化（无 `declKey` 的内建标量保留原名；当传入 `ptrBytes` 时将 `isize`/`usize` 按 `canonScalarForMatch` 归一为 `i32`/`i64` 与 `u32`/`u64`，`blueprint_signature.ts` 保留 `ptrBytes: undefined` 以维持 `E0114` 对 `isize`≠`i64` 的字面签名校验）。
   - **全位置 α-等价归一（R1）与裸名常量实参**：构造 `posMap = new Map(d.typeParams.map((tp, i) => [tp.name, i]))`：
     - 类型形参 `TypeName`（单段命中 `posMap`）→ `?${idx}`；
     - **裸名常量实参**（如 `impl A<K>` 中解析为 `TypeName["K"]` 的命名常量 `const K: usize = 1`，非类型/非形参）：先按定义模块常量求值器 `evalConstKey({ kind: "IdentExpr", name: K, ... })` 求值归一为 `#1`（与 `impl A<1>` 同键）；
     - 数组长度形参 `TypeArray`（`lenExpr` 为 `IdentExpr` 或 `len` 命中 `posMap`）→ `[#?${idx}]`；常量长度优先经 `evalConstKey` 规范为 `[#<int>]`；
     - `TypeConstArg` 与复合长度 `TypeArray.lenExpr`：先调 `evalConstKey(expr)` 尝试求值（命名常量 `const N = 1` 归一为 `#1`）；若含常量形参无法求值，经确定性纯函数 `canonicalConstAstWithPos(expr, posMap, evalConstKey)` 将所有命中 `posMap` 的 `IdentExpr` 替换为 `#?${idx}` 并规范化二元/一元/括号/字面量节点（如 `{N + 1}` 与 `{M + 1}` 均归一为 `(#?0+1)`）；遇不支持的非常量表达式节点返回 `{ ok: false, reason }`，绝不输出裸形参名。
   - **四调用方失败处理契约**：
     - `spin_weaver.ts`：遇 `{ ok: false }` 按 `FC-R1b` 登记 `E0355_SPIN_EVAL_ERROR` 并跳过该模板入表；
     - `sema/check.ts`（`W0309`）：遇 `{ ok: false }` 跳过该条 `W0309` 告警（已有 `E0355`）；
     - `verify/decl_check/decl_rules.ts`（`E0521`）：遇 `{ ok: false }` 跳过该 `impl` 的键合并（由编织/类型检查报 `E0355`）；
     - `frontend/blueprint_signature.ts`（`implKeyOf`）：保留 `assocIdx` 关联投影归一（D265/D266，经可选 `assocResolver` 透传），且因无 `E0355` 出口，遇 `{ ok: false }` 保留原 `serAny` 兜底。
3. **`spinTemplateIdentityKey(defModKey: string, implTargetKey: string | null, fnName: string): string`**
   - 自由函数：`free:${defModKey}:${fnName}`；
   - 固有 `impl` 成员：`method:${defModKey}:${implTargetKey}:${fnName}`。

**块 A 同步收口清单**：
- `spin_weaver.ts` `TemplateDef`：新增 `implTargetKey: string | null`（身份唯一键，彻底取代裸头名 `ownerKey` 的键职责）；`displayOwner` 仅用于人类可读的错误/告警文案（显示完整目标类型如 `Box<bool>`）；
- `spin_weaver.ts` 全部键同步切至 `spinTemplateIdentityKey` / `implTargetKey`：`bpContractsByKey`（L507）、`byKey`（L569）、`byFnObj`（L586–589）、`makeSpunSymbol(defModKey, implTargetKey ?? "", fnName, allKeys)`（L2748）、`idKey`（L2749）、`instantiatedTemplateKeys`（L2755）；
- **删除死代码与副键**：
  - 彻底删除 `methodByOwnerAndName` 字段/构造/查询（L469/475/587）及 `resolveTemplateForFn` 中的两条按名字兜底路径（L2278–2291）；
  - 删除 `freeByDeclKey` 的 `unameOfKey` 副键（L559，仅保留稳定 `declKeyOf(mk, it.name)`，加固 #4）；
- **`sema/check.ts` 同步收口**：
  - L671–700 `W0309` 统计（`bpPubMethods` 与 `checkPubSpinFn`）改调同一 `spinTemplateIdentityKey`（别名视图取当前模块 `core` + `coreBps` + `allExternalDecls`），并将 `W0309` 告警文案改为完整目标类型如 `Box<bool>.tag`（加固 #5）；
  - L341–344 依赖模块编织诊断**无条件合并** `depWeave.diagnostics`（不再受 `if (depWeave.didWeave)` 门控），同时为 `discoverSpinSitesInRoot` 新增诊断输出列表 `diagnostics: SemaDiagnostic[]`（加固 #1）。
- **跨模块 `.jni` 失配不静默（R4）**：`WeaveModuleOptions` 记录每个定义模块是否加载了实现体（`loadedImplModKeys: ReadonlySet<string>`，或直接判断 `modFilesByKey.get(defModKey)` 中是否含 `.jn` 文件且当前非纯 `.jni` 蓝图独立检查）；详见 `FC-R2` 与 `FC-R8`。

---

### 2.2 块 B（F12 & 拍板 R5 = A）：`E0521` 两阶段精确可见性检查

1. **`visitFn`（`decl_rules.ts:696`）区分三类宿主（加固 #3）**：
   - 将 `ownerImpl` 参数设计为显式宿主标识：`ownerHost: { readonly kind: "free" } | { readonly kind: "inherent"; readonly decl: ImplDecl } | { readonly kind: "trait"; readonly decl: ImplDecl } = { kind: "free" }`；
   - 全部 4 处调用点（均在 `decl_rules.ts` 内）：L823 顶层函数传 `{ kind: "free" }`、L873 固有 `impl` 成员传 `{ kind: "inherent", decl: d }`、L1099 `impl` 成员按 `d.forType === null ? { kind: "inherent", decl: d } : { kind: "trait", decl: d }`、L1140 trait 默认体传 `{ kind: "free" }`（trait 成员本就禁 `@spin fn`，按 R19 §5.1 已有 `E0105`）。
2. **修复 `effVis`（`decl_rules.ts:440-454`，消除 `h42` 跨宿主误报；与 `spin_weaver.ts` 共用同一纯函数）**：
   - 将有效可见性计算抽为共源纯函数 `effectiveSpinTemplateVis(d, ownerHost, sameModFiles, aliases, ...) -> "pub" | "pkg" | "private"`，由 `decl_rules.ts` 与 `spin_weaver.ts` 共用：
     - `ownerHost.kind === "free"`：仅匹配同模块（`.jni` / `.jn` / 合并副本）顶层 `FnDecl`（`it.name === d.name && it.isSpin === true`）取最高 `visRank`；
     - `ownerHost.kind === "inherent"`：用 `canonicalImplTargetKey(ownerHost.decl, defModAliases, ...)` 算出 `myImplKey`，仅匹配同模块内 `it.forType === null` 且 `canonicalImplTargetKey(it, ...) === myImplKey` 下的同名 `@spin fn` 取最高 `visRank`；
     - `ownerHost.kind === "trait"`：直接返回 `"private"`（不走 `effVis` 合并）。
3. **补全 `checkSpinTemplateBodyMin` 对 `d.body.tail` 的定型（R5）**：
   - `decl_rules.ts:669-692` 补上：当 `d.body.tail !== null && !retDependsOnT && !nodeMentions(d.body.tail, depNames)` 时对 `d.body.tail` 调用 `check(dc, d.body.tail, d.ret?.type ?? null, workEnv, "函数尾表达式")`（与 `stmts` 同口径），确保尾表达式里的非依赖调用也能拿到 `inst.callee.fn`。
4. **成员可见性表重构 + 阶段 1（定义处）精确检查（消除 `h41` 漏报、解决 R5）**：
   - 彻底废除按 `${ownerName}.${memberName}` 合并可见性的 `localImplMemberVis`。
   - 收集本模块（`sameModFiles`）全部非 `.spun` 固有 `impl` 成员，构建两张视图（同一数据源，零冲突；`.jni`、`.jn`、合并副本的同一 `FnDecl` 均经 `implTargetKey + memberName` 映射到同一 `LocalImplMemberEntry`）：
     - `memberByFnObj: Map<FnDecl, LocalImplMemberEntry>`（供路径 1 直接按 `FnDecl` 对象身份定位，绕开 `soloProv` 缺 `implId`、`implIdOf` 含形参名等全部问题！）；
     - `membersByName: Map<string, LocalImplMemberEntry[]>`（同一 `implTargetKey + memberName` 合并 `.jni`/`.jn` 配对最高可见性，**绝不跨不同 `implTargetKey` 合并**；每条保留 `{ implTargetKey, targetHeadDeclKey, rawTarget, typeParams, vis, label, displayOwner }`）。
   - **别名展开与裸名常量先归一**：`matchImplTargetPattern` 没有 `keyFn` 参数，且遇到 `TypeName K` 对 `TypeConstArg 1` 会直接返回不匹配（`type_subst.ts:656`）。因此在调用 `matchImplTargetPattern` 前，须先用支持 `keyFn` 的 `expandAliasWithMap` / `resolveImplTargetType`（按定义模块别名表 `byKey`/`byName` 展开）展开目标与接收者，并先将目标里的裸名常量实参 `K` 经 `evalConstKey` 求值归一为 `TypeConstArg`，再送入 `matchImplTargetPattern`（或为 `MatchImplTargetOptions` 显式新增 `keyFn` 与常量归一选项，由块 B 与块 C 统一复用）。
   - 在 `walk` 检查调用点 / `FieldExpr` 时：
     - **路径 1（已定型 `CallExpr`）**：若 `call.inst?.callee?.kind === "fn"` 且 `memberByFnObj.has(call.inst.callee.fn)`，直接取对应唯一条目判 `visRank(entry.vis) < reqRank` 报 `E0521`（并跳过其 `callee` `FieldExpr` 重复检查）；
     - **路径 2（未定型 `FieldExpr`，含依赖 `T` 语句 / 静态关联调用 / 关联常量）**：
       1. 若 `fe.target` 是值接收者（有 `fe.target.ty`、`SelfExpr` 或 `env.get(name)`）：展开别名与脱壳得 `recvTy`；
          - 若 `recvTy` 不含未具体化类型/常量形参：用 `matchImplTargetPattern`（含裸名常量实参 `K` 求值）精确筛出命中候选；
          - 若 `recvTy` 含未具体化类型/常量形参（如 `Box<T>`）：使用**双向合一**（先对 `entry.rawTarget` 的 `entry.typeParams` 做前缀重命名如 `$impl_T`，与接收者侧模板形参 `T` 严格隔离，避免两侧同名 `T` 碰撞）筛选所有可合一的本模块候选；
       2. 若 `fe.target` 是静态类型头或类型别名 `IdentExpr`（如 `SI.ps()`、`Box.ps()`）：
          - 先查本模块别名表（含私有别名）：若 `SI` 展开为带实参具体类型 `S<i64>`，用 `matchImplTargetPattern` 精确匹配出唯一候选；
          - 若是裸泛型类型头（如 `Box`，无实参），按名义 `declKey` 收集本模块所有 `targetHeadDeclKey === boxDeclKey` 的固有 `impl` 中名为 `fe.name` 的全部候选；
       3. 按用户已定 **R5 = A**：候选集非空且**全部**候选均满足 `visRank(c.vis) < reqRank` 时，定义处立即报 `E0521`；若候选集公私并存，定义处放行，交由阶段 2 实例化后复查。
5. **阶段 2（实例化后复查，落实 R5 = A 与 N2 嵌套 `@spin fn` 零漏报闭环）**：
   - `SpunFnOrigin`（`core/ast.ts:1153`）新增**必填**纯元数据字段 **`readonly templateVis: "pub" | "pkg" | "private"`**（在 `NON_CHILD_KEYS` 的 `spunOrigin` 内，无遍历与 `E36` 影响），由 `spin_weaver.ts` 调共源函数 `effectiveSpinTemplateVis` 精确写入（彻底区分私有模板与未写入，解决 **N2**）；
   - 在 `decl_rules.ts#visitFn` 中，当展开体 `d.spunOrigin !== undefined && (d.spunOrigin.templateVis === "pub" || d.spunOrigin.templateVis === "pkg")` 完成正常全量定型（`d.body` 与 `d.contracts` 已全量 `stmtCheck`）后，执行 `checkSpunInstancePrivateRefs(dc, d, d.spunOrigin)`：
     - 构建 `d.spunOrigin.defModKey` 所在定义模块的成员可见性表（顶层项 + 非 `.spun` 固有 `impl` 的 `memberByFnObj`；`.jni`、`.jn` 与合并副本的所有 `FnDecl` 均映射到同一 `LocalImplMemberEntry`）；
     - 扫描展开体 `d.body` 与 `d.contracts` 中**所有带 `inst?.callee?.kind === "fn"` 的 AST 节点**（覆盖普通 `CallExpr` 与私有 `@operator` 运算符方法调用）：
       - **情形 2a（普通方法 / 关联函数 / `@operator`）**：若 `memberByFnObj.has(calleeFn)` 且 `visRank(entry.vis) < reqRank`，报 `E0521`；
       - **情形 2b（嵌套 `@spin fn`，解决 N2）**：若 `calleeFn.spunOrigin !== undefined && calleeFn.spunOrigin.defModKey === origin.defModKey`，直接比较 `visRank(calleeFn.spunOrigin.templateVis) < reqRank`，不足则立报 `E0521`；
       - **去重**：对同一 `(模板源行或调用点, 成员名)` 若定义处阶段 1 已对同一模板源位置报过 `E0521`，阶段 2 不重复报（按 `defModKey + templateSpan + memberName` 或诊断去重键去重）；
     - **关联常量说明**：同头多个 `impl` 有同名关联常量时 `synth.ts:782-785` 本身已报 `E0518`，单 `impl` 关联常量已由阶段 1 按名义头精确覆盖，阶段 2 无需关联常量分支；
     - **依赖模块内部实例现行口径**：依赖模块内部自行实例化的 `E0521` 只在检查该依赖模块时显示（`sema/check.ts:341-344` 仅合并依赖编织诊断），在任务日志中如实注明。
     - 诊断经 `attachSpunRelatedSpans` 自动附带模板源行 + 调用点三段式 `related`。

---

### 2.3 块 C（F13 & R6/R7/R8）：泛型 `impl` 与具体特化 `impl` 的实参恢复与 `concreteSelfType`

在 `compiler/src/sema/spin_weaver.ts:2317-2367`（`discoverSpinSitesInRoot`）：

1. **具体特化 `impl` 实参归一（解决 R8）**：
   - 当 `isMethod && tpl.ownerImpl !== null && tpl.ownerImpl.typeParams.length === 0` 时，强制 `implTypeArgs = []`（因为 `call_sig.ts:851-855` 会为 `impl Box<bool> { @spin fn mk() }` 经 `Box.mk()` 写入 `implArgs = [bool]`，但该 `impl` 自身无类型形参）。
2. **`recvDicts: true` 路径改用中立层 `matchImplTargetPattern` 恢复 `implTypeArgs`（解决 F13 `h37`/`h38` & R6）**：
   - 当 `isMethod && tpl.ownerImpl !== null && tpl.ownerImpl.typeParams.length > 0 && implTypeArgs.length === 0 && ci?.recvDicts === true && recvTy !== null` 时：
     - 对 `recvTy` 做与 `call_sig.ts` 同口径的脱壳（剥 `TypeNullable` 与除 `raw`/`handle`/`gc(weak)` 外的 `TypeRef`），先按定义模块别名表（`byKey`/`byName`，含依赖 `.jn` 私有别名）经 `expandAliasWithMap` / `resolveImplTargetType` 展开目标与接收者，并将目标里的裸名常量实参 `K` 经 `evalConstKey` 求值归一为 `TypeConstArg`；
     - 调用中立层 **`matchImplTargetPattern(normTarget, peeledRecvTy, implTpNames, theta, { typeAliases: defModAliasesNomMap, targetPtrBytes: ptrBytes, evalConstInt })`**（`sema/type_subst.ts:619`，原生把数组长度绑定为 `TypeConstArg` 与 `bindTps` 100% 兼容，并校验非线性绑定）；
     - 校验 `tpl.ownerImpl.typeParams` 每一项均在 `theta` 中绑定，按声明序组装 `implTypeArgs`；失败按 **`FC-R4`** 报 `E0355` 失败关闭。
3. **统一 `concreteSelfType` 构造并开启常量形参代换（解决 F13 `h39` & R7）**：
   - 删除 `concreteSelfType = recvTy ?? tpl.ownerImpl!.target;` 的不安全回退；
   - 对实例方法与静态关联函数统一执行（先按定义模块别名表 `byKey`/`byName` 经 `resolveImplTargetType` 展开，确保依赖私有别名 `impl SI` 正确展开）：
     ```ts
     const rawTarget = resolveImplTargetType(tpl.ownerImpl, defModAliasesByKey, declKeyOfTypeName);
     concreteSelfType = tpl.ownerImpl.typeParams.length > 0
       ? substTypeParamsStatic(rawTarget, tpl.ownerImpl.typeParams, implTypeArgs, undefined, { substConstArgs: true })
       : rawTarget;
     ```
   - 同步增强 `hasUnresolvedTypeParamInType`（`spin_weaver.ts:305`）：对 `TypeConstArg` 与 `TypeArray.lenExpr` 递归遍历表达式内的 `IdentExpr`，若命中模板/外层 `typeParams`（含 `isConst: true` 的常量形参）则返回 `true`；由 **`FC-R5`** 拦截任何残留类型或常量形参。

---

### 2.4 块 D（F14 & R9 & 加固 #2）：复用单源的多级关联投影解析（`T.It.Item` 与 `Self.It.Item`）

在 `compiler/src/sema/spin_weaver.ts` 新增单一纯函数 `resolveTemplateAssocProjection(t: TypeName, env: ExpandEnv)`，**由 `substTypeForEval`（L685）与 `specializeTypeForSpun`（L761）共同调用**（消除两处平行实现）：

1. **复用已有唯一真值源，不重写逐跳约束解析（R9）**：
   - 第 `k` 跳（`idxSeg = 1 .. t.path.length - 1`）前，前缀关联段为 `prefixSegs = t.path.slice(1, idxSeg)`：
     - 当 `idxSeg === 1` 时，当前可用 trait 约束集 `curBounds` 直接取 `headBounds`（经 `E40` 唯一入口 `extractBounds(env.traitCheckDc, allTps).get(head)` 获得）；
     - 当 `idxSeg >= 2` 时，**直接调用 `sema/bound_alias.ts:688` 的唯一入口 `resolveAssocProjBounds(rootBounds, prefixSegs, idx.traits, idx.boundAliasCtx, firstTraitKey)`** 取得当前级的 `traitKeys`（彻底消除手写逐跳循环，并 100% 通过 `E40` 守卫！）。
   - 单跳关联类型求值**直接调用 `verify/decl_check/decl_index.ts:793` 的唯一入口 `resolveAssocChainResult(idx, cur, [segName], traitKey)`**（自动递归归约 `type It = X.Item` 类嵌套关联绑定！）：
     - 若 `curBounds` 中恰有 1 个 trait 声明了 `AssocTypeDecl(name === segName)`，传该 `traitKey` 调 `resolveAssocChainResult`；
     - 否则先不传 `traitKey` 调 `resolveAssocChainResult`：若返回 `ok` 直接推进；若返回 `ambiguous` 且 `curBounds` 无法提供唯一声明该关联类型的 `traitKey`，**严格按 `FC-R6` 立即中止并登记 `E0345_TYPE_MISMATCH`**，绝不猜第一个！
2. **支持 `Self.It.Item` 多级投影（加固 #2）**：
   - `AssocResolveResult` 的 `ok` 变体增可选字段 `readonly traitKey?: string`，在 `resolveAssocChainResult` 中**记录第一跳命中的 `traitKey` 且不被内层递归归约覆盖**；
   - 当 `head === "Self"` 且第 1 跳 `resolveAssocChainResult` 无约束唯一命中具体实现时，将其返回的 `firstTraitKey` 传入 `resolveAssocProjBounds(new Set([firstTraitKey]), prefixSegs, ...)` 推进第 2 跳及以上约束，覆盖 `Self.It.Item` 与 3 级投影 `T.A.B.C`！

---

### 2.5 块 E（MB5 先测后删 + MB1/MB3/MB6/MB8 杀手用例 + 日志订正，解决 R10）

1. **精确对齐全部 6 处 `redundantOwn` 调用点与 `ValStmt.value`（R10）**：
   - 全仓 `redundantOwn` 共 **6** 处（已实测核对）：
     1. `verify/ownership/move.ts:87`：`val y = own x` / `val own y = x`（传 `expr.span`，即 `ValStmt.value` 的 span，`spin_weaver.ts:1857`）；
     2. `verify/ownership/move.ts:137`：`if`/`match` 壳臂尾、`catch`、`??` 里的 `own x`（传 `expr.span`）；
     3. `verify/ownership/move.ts:222`：`return own x`（传 `value.span`）；
     4. `verify/ownership/move.ts:342`：`yield own x`（传 `value.span`）；
     5. `verify/ownership/call.ts:126`：`g(own x)` / `g(v: own x)` / `E.V(own x)`（传 `arg.span`，即 `CallArg` 的 span）；
     6. `verify/ownership/call.ts:218`：结构体/聚合构造槽 `S { f: own x }`（传 `slot.span ?? slot.expr.span`，即 `FieldInit` / `OwnExpr` 的 span）。
   - **先写用例防退步（R10 强制顺序）**：在删除 `w0203ExemptLocalNames` **之前**，先在 `3fa52ef84` 现状下补充并实跑以下 **8 种形态零 `W0203` 回归用例**（现状应全绿，锁定基线行为）：
     - `g(own x)`、`g(v: own x)`、`E.V(own x)`、`val own y = x`、`return own x`、`yield own x`、`if c { own x } else { own x }`（壳臂尾）、`S { f: own x }`（其中 `x: T` 在 `@spin fn<T>` 中代入 `i64`）。
   - **补齐节点级豁免再删局部名兜底**：
     - `spin_weaver.ts#specializeCallArgs`（L1512）：把生成的 `CallArg` 节点本身和 `value` 都加入 `w0203ExemptSpecNodes`；
     - `spin_weaver.ts#specializeStmt`（`ValStmt`，L1857）：当 `stmt.pattern` 含消费型 `own` 绑定且 `exprMentionsTDep(stmt.value, ...)` 时，将 `value` 加入 `w0203ExemptSpecNodes`；
     - `spin_weaver.ts#specializeInitList`（`FieldInits`）：当 `FieldInit.value` 为依赖 `T` 的 `OwnExpr` 时，将 `FieldInit` 与 `OwnExpr` 一并加入 `w0203ExemptSpecNodes`（同时在 `pairAstNodes` 中保持对 `CallArg` 与 `FieldInit` 节点配对覆盖）；
     - 删除 `ExpandEnv.w0203ExemptLocalNames`、`spin_weaver.ts:3158-3159` 的 `local:${fn.name}:${localName}` 写入与 `verify/ownership/move.ts:32-33` 的 `local:` 分支，复跑上述 8 种用例确认仍 **8/8 零 `W0203`**。
2. **补齐全部新探针与 4 刀存活变异杀手用例**：
   - 将原 `h32`～`h42` 及本轮评审新增探针形态（R1 常量形参 `.jni`/`.jn` 改名、R3 依赖 `.jn` 私有别名 `impl SI` 与同名异源 `W0309`、R4 跨模块配对失败、R5 `Box.ps()` 全私有 + 公私并存实例化后报 `E0521`、**N1 配对依赖正例 + 包模式入口正例**、**N2 同模块 & 跨模块嵌套私有 `@spin fn` 反例**、R6 `impl<const N: usize> W<[N]u8>`、R7 `impl<const N: usize> A<{N + 1}>`、R8 `impl Box<bool> { @spin fn mk() }` 单 `impl` 与双 `impl` 经 `Box.mk()`、R9 `type It = X.Item` 与 `Self.It.Item` 与 3 级投影、R10 8 种 `W0203` 形态）全部先在 `3fa52ef84` 跑红/记录现状，再纳入仓库 `spin_template_tests.ts` 与 `spec_corpus`（单分支单文件）；S5/S6 进入 `c99_diff.ts` `G8:spin_template`；
   - 逐刀击杀 4 个存活变异并在 `/tmp` 导出副本实测：
     - **MB1**：模板含 `[]? T`（产生 `W0304` 警告）且实例体内含 `E0201` 二次移动，断言必报 `E0201`；
     - **MB3**：在 `spin_template_tests.ts` 直接单测 `findUnwovenSpinSites`（构造含未编织 `isSpin` 调用/作值点 Core AST 断言非空命中，编织后命中 0）；
     - **MB6**：`spec_corpus` `E0521` 覆盖 `p.pm()`、`Pub.ps()`、`h41` 漏报、`h42` 误报及 R5 两阶段正反例；
     - **MB8**：超限 / `@spin error` 失败实例（`h27` 形态）严格断言不含 `E0347` 与 `__jn_spin$`。
3. **订正任务日志 §16.1**：按提交态实测修正 `spin_weaver.ts` 行数与首轮 F4 修法性质（如实标为首轮补丁、第 2 轮根本解决）。

---

## 3. 流水线逐阶段核对与全仓检索触点矩阵（SOP §4.2 第 2、3 项，解决 R11）

### 3.1 对照 `compiler_architecture_guide.md` §1 六阶段流水线核对

| 流水线阶段 | 下游消费方核查结论 | 是否存在平行表 / 裸名键 |
| :--- | :--- | :--- |
| **1. 前端解析与门禁** | `frontend/blueprint_signature.ts` `implKeyOf` 与中立层 `sema/type_subst.ts#canonicalImplTargetKey` 合并共源；其余前端仅解析/打印 `isSpin` | 合并后清零 |
| **2. Core 去糖与名字解析** | `sema/check.ts` `W0309` 改调唯一 `spinTemplateIdentityKey` 并无条件合并依赖编织诊断；`resolve/resolver.ts` 仅解析声明名 | 改后清零 |
| **3. 中立纯语义层** | `sema/type_subst.ts` 承载唯一 `canonicalImplTargetKey` / `spinTemplateIdentityKey` 与既有 `matchImplTargetPattern` / `substTypeParamsStatic`；`sema/bound_alias.ts` 提供 `resolveAssocProjBounds` / `expandAssocTypeBounds`；`sema/spin_weaver.ts` 删 `methodByOwnerAndName` / 名字兜底 / `w0203ExemptLocalNames` / `freeByDeclKey` 副键 | 改后清零 |
| **4. 静态验证层** | `verify/decl_check/decl_rules.ts` `E0521` 改用同源键 + `FnDecl` 对象身份 + `matchImplTargetPattern` + 实例化后复查；`verify/ownership/move.ts` 删 `local:` 分支 | 改后清零 |
| **5. 共用降级层（`backend/lower/*`）** | `mono.ts`、`cleanup.ts`、`gc_guards.ts`、`gc_roots.ts` 仅跳过 `isSpin === true` 模板声明并正常降级已展开的 `.spun` 非泛型 `FnDecl` | 无 |
| **6. 双后端与运行时** | `backend/js/gen.ts` 与 `backend/c99/{context,emit_stmt}.ts` 仅消费严格单射符号名与 `spunOrigin`（内部链接 `static`），不解析键 | 无 |

### 3.2 全仓检索触点矩阵（基准 `3fa52ef84` 实测，覆盖全 45 个相关文件）

检索命令（只读导出副本无 `.git` 可直接运行）：
```bash
grep -rln "isSpin\|spunOrigin\|instantiatedTemplateKeys\|w0203Exempt\|localImplMemberVis\|methodByOwnerAndName\|resolveTemplateForFn\|ownerTypeName\|makeSpunSymbol\|checkSpinTemplatePrivateRefs" compiler/src/ | sort
```
以下按目录逐一列出全部 40 个检索命中文件 + 5 个本卡显式协作的基础模块（共 45 个文件，零省略）：

| 命中 / 协作文件 | 处置 | 理由 |
| :--- | :--- | :--- |
| `docs/design/specs/reference/19_comptime_and_spin.md` | **改** | 同步修订 `R19 §5.3` `E0521` 条文，纳入已拍板 R5 = A 两阶段精确检查口径（定义处全不可见立报、公私候选并存时实例化后对实际命中成员复查报 `E0521`） |
| `docs/design/specs/reference/15_diagnostics.md`（及 `diag-sync` 生成物 `registry.gen.ts`） | **改** | 同步修订 `E0521` 说明为定义处 + 公私候选并存实例化后复查，并运行 `cd compiler && node src/jenny.ts diag-sync` 保持零漂移 |
| `compiler/src/core/ast.ts` | **改** | `SpunFnOrigin`（L1153）新增**必填**纯元数据 `readonly templateVis: "pub" | "pkg" | "private"`（在 `NON_CHILD_KEYS` `spunOrigin` 内），支撑 R5 = A 与 N2 嵌套 `@spin fn` 实例化后 `E0521` 复查 |
| `compiler/src/sema/type_subst.ts` | **改** | 新增唯一真值源 `collectModuleAliases`、`canonicalImplTargetKey`（含常量形参位置归一、定义模块别名与常量求值、无约束后缀）与 `spinTemplateIdentityKey`；复用既有 `matchImplTargetPattern`（:619）与 `substTypeParamsStatic(..., { substConstArgs: true })`（:333） |
| `compiler/src/frontend/blueprint_signature.ts` | **改** | L267 `implKeyOf` 复用 `sema/type_subst.ts` 的唯一序列化核心（`ptrBytes: undefined` 保持 `E0114` 字面 `isize`≠`i64` 精度），消除与编织器的平行实现（R3）；L324/970 跳过 `.spun` 保持不动 |
| `compiler/src/sema/spin_weaver.ts` | **改** | 落实块 A/C/D/E 全部改动：切统一键、删 `methodByOwnerAndName`/名字兜底/`freeByDeclKey` 副键/`w0203ExemptLocalNames`、写 `templateVis`、加 `discoverSpinSitesInRoot` 诊断出口、用 `matchImplTargetPattern` + `{ substConstArgs: true }` + `typeParams.length===0` 归一、用 `resolveAssocProjBounds` + `resolveAssocChainResult`、补 `CallArg`/`ValStmt.value`/`FieldInit` 节点豁免 |
| `compiler/src/sema/check.ts` | **改** | L341–344 无条件合并 `depWeave.diagnostics`（加固 #1）；L671–700 `W0309` 改调唯一 `spinTemplateIdentityKey` 并输出完整目标类型文案（K5/R3/加固 #5） |
| `compiler/src/verify/decl_check/decl_rules.ts` | **改** | `visitFn`（L696/823/873/1099/1140）区分三类 `ownerHost`；`effVis` 改按 `canonicalImplTargetKey`；`checkSpinTemplateBodyMin` 补 `body.tail`；`checkSpinTemplatePrivateRefs` 改用 `FnDecl` 对象身份 + `matchImplTargetPattern` + R5 = A 两阶段检查并新增展开体 `checkSpunInstancePrivateRefs` |
| `compiler/src/verify/ownership/move.ts` | **改** | 删 L32–33 `local:${fnName}:${cur.name}` 兜底分支（在 8 种 `W0203` 回归用例锁定之后，R10）；其余 4 处 `redundantOwn`（:87/:137/:222/:342）保持不动 |
| `compiler/src/verify/decl_check/decl_index.ts` | **改（小）或只读复用** | 直接复用 `resolveAssocChainResult`（:793）；若需支持 `Self.It.Item` 携带唯一命中 `traitKey`（加固 #2），为 `AssocResolveResult` 的 `ok` 变体增可选字段 `readonly traitKey?: string`（零破坏）；`constMethodBodies`（:449）不扩本单 |
| `compiler/src/sema/bound_alias.ts` | **不改** | 直接复用唯一入口 `resolveAssocProjBounds`（:688）与 `expandAssocTypeBounds`（:641），满足 `E40` |
| `compiler/src/verify/decl_check/impl_pat.ts` | **不改** | 已有 `implIdOf`/`matchPat` 留供定型器内部使用；身份键已迁入更中立的 `sema/type_subst.ts` 供 `blueprint_signature` 等四方共源 |
| `compiler/src/verify/decl_check/call_sig.ts` | **不改** | L851–855/L913/L932 的 `implArgs`/`soloProv` 行为保持稳定，由块 B（按 `FnDecl` 对象身份）与块 C（`typeParams.length===0` 归一）正确消费 |
| `compiler/src/verify/decl_check/operators.ts` | **不改** | L345 `recvDicts: true` 契约保持不变，由块 C 用 `matchImplTargetPattern` 消费 |
| `compiler/src/verify/ownership/call.ts` | **不改** | L126（`arg.span`）与 L218（`slot.span ?? slot.expr.span`）已由 `spin_weaver.ts` 节点级 `CallArg`/`FieldInit` 精确覆盖 |
| `compiler/src/verify/ownership/context.ts` | **不改** | L351 `w0203ExemptSpans` 仅承载位置集合，删 `local:` 键不影响接口 |
| `compiler/src/verify/ownership_checker.ts` | **不改** | 仅透传 `w0203ExemptSpans` |
| `compiler/src/verify/decl_check.ts` | **不改** | L75 跳过 `.spun` 合成容器块的重叠检查，与身份键无关 |
| `compiler/src/verify/decl_check/check.ts` | **不改** | 仅检查普通泛型转发 `@spin fn` 报 `E0344`，不涉及 `impl` 键 |
| `compiler/src/verify/decl_check/unprovable.ts` | **不改** | 仅检查函数作值点泛型转发 `E0344`（MA4 已击杀），不涉及 `impl` 键 |
| `compiler/src/verify/borrow_cfg/build.ts` | **不改** | 仅跳过 `isSpin === true` 模板体，正常处理展开后 `.spun` 函数 |
| `compiler/src/verify/bounds_prover.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/verify/effect_inferencer.ts` | **不改** | 仅跳过 `isSpin === true` 模板体，正常推导展开后 `.spun` 函数 |
| `compiler/src/verify/ffi/unsafe_boundary.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/verify/gc/gc_cycle_graph.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/verify/spec_purity.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/verify/ty_coverage.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/core/safe_scope.ts` | **不改** | L129 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/frontend/ast_printer.ts` | **不改** | 仅打印 `isSpin` 修饰符，单源打印已通过首轮 42 格 |
| `compiler/src/frontend/rd_parser.ts` | **不改** | 仅解析 `@spin fn` 语法 |
| `compiler/src/frontend/surface_ast.ts` | **不改** | 仅声明 `FnDecl.isSpin` |
| `compiler/src/grammar/production_probes.ts` | **不改** | 仅文法探针 |
| `compiler/src/resolve/resolver.ts` | **不改** | 仅解析 `@spin fn` 声明名与 `__jn_mod$` 前缀 |
| `compiler/src/sema/spin_prune.ts` | **不改** | 仅做 `@spin if` / `@spin for` 裁剪，不涉及模板键 |
| `compiler/src/sema/user_eq.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/module/package.ts` | **不改** | L1425 仅跳过 `.spun` 合成容器块的孤儿检查 |
| `compiler/src/check_file.ts` | **不改** | L1104/1116/1141 仅在摘要/过滤时跳过 `isSpin` 与 `spunOrigin` |
| `compiler/src/jenny_cli.ts` | **不改** | L1010/1198 仅在入口查找时排除 `isSpin`/`spunOrigin` |
| `compiler/src/backend/lower/index.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/backend/lower/cleanup.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/backend/lower/gc_guards.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/backend/lower/gc_roots.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/backend/lower/mono.ts` | **不改** | L1549 仅跳过 `isSpin`/`spunOrigin` 入口扫描，正常单态化展开体 |
| `compiler/src/backend/js/arena_elide.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/backend/js/gen.ts` | **不改** | L824/2322 按唯一展开符号发射，不依赖裸头名 |
| `compiler/src/backend/js/run.ts` | **不改** | 仅跳过 `isSpin === true` 模板体 |
| `compiler/src/backend/c99/context.ts` | **不改** | L983/1186 按 `spunOrigin !== undefined` 标记内部链接 `static` |
| `compiler/src/backend/c99/emit_stmt.ts` | **不改** | L4053 仅在顶层入口扫描跳过 `isSpin`/`spunOrigin` |
| `compiler/src/fv/vir_lower.ts` | **不改** | 仅对未编织 `@spin` 节点做最小失败关闭，守住并行批 `FVM-5` 边界 |

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，SOP §4.2 第 4 项，解决 R4 & R11）

| 编号 | 防线位置 | 触发条件 | 失败关闭动作（精确诊断码 / 内部断言，零静默放行） |
| :--- | :--- | :--- | :--- |
| **FC-R1a** | `sema/type_subst.ts#canonicalImplTargetKey` | 传入 `d.forType !== null` 的 trait `impl` 到仅限固有 `impl` 场景（显式校验 `inherentOnly: true`） | `throw new Error("内部错误：canonicalImplTargetKey(inherentOnly) 仅限固有 impl")` |
| **FC-R1b** | `sema/type_subst.ts#canonicalConstAstWithPos` | `impl` 目标的 `TypeConstArg` / `TypeArray.lenExpr` 无法求值且含无法位置归一的复杂表达式节点（如函数调用/闭包） | 返回 `{ ok: false, reason }`，由 `spin_weaver.ts` 登记 **`E0355_SPIN_EVAL_ERROR`**（拒绝构造含裸形参名的键） |
| **FC-R2** | `spin_weaver.ts#discoverSpinSitesInRoot` | `calleeInfo.kind === "fn" && calleeInfo.fn.isSpin === true` 时，① `templates.byFnObj.get(calleeInfo.fn)` 未命中，或 ② 命中但 `tpl.fn.body === null` 且**不满足唯一放行条件**（唯一放行条件：纯 `.jni` 蓝图独立检查，即该定义模块未加载任何配对 `.jn` 实现文件），且该调用点此前未已报 `E0344` 或其他错误级诊断（防级联叠报） | **禁止任何按名字兜底**；立即向 `diagnostics` 写入 **`E0355_SPIN_EVAL_ERROR`**（`内部失败关闭：无法定位 @spin fn 模板定义或配对实现体缺失`），且 `sema/check.ts` 对依赖模块无条件合并该诊断 |
| **FC-R3** | `spin_weaver.ts#collectTemplates` | 同一 `spinTemplateIdentityKey` 下、在**同一个 `ModuleFile` 对象内**（`prev.defFile === f && prev.ownerImpl !== it`）出现两个不同 `ImplDecl` 且均含非空函数体（跨文件副本如配对依赖合并文件 vs 原始 `.jn`、包模式 `entryImpl !== core` 仍按 `byFnObj.set(m, prev)` 绑定到同一模板，防 N1 误报） | **严禁覆盖前者的 `byFnObj`**（不将第二个 `FnDecl` 静默绑到第一个模板）；保留各自对象身份，若 `decl_rules.ts:1032-1046` 尚未对该位置报出重叠则写入 **`E0317_DUPLICATE_NAME`**（`registry.gen.ts:79`，避免与 `decl_rules` 重复叠报） |
| **FC-R4** | `spin_weaver.ts#discoverSpinSitesInRoot` | `isMethod && tpl.ownerImpl.typeParams.length > 0 && ci.recvDicts === true` 时，`matchImplTargetPattern` 返回 `false` 或未能绑定全部 `ownerImpl.typeParams`（且该调用点此前未已报 `E0344`/错误级诊断） | 立即向 `diagnostics` 写入 **`E0355_SPIN_EVAL_ERROR`**（`无法从接收者类型确定泛型 impl 实参`），严禁以空 `implTypeArgs` 跳过 |
| **FC-R5** | `spin_weaver.ts#discoverSpinSitesInRoot` | 经 `substTypeParamsStatic(..., { substConstArgs: true })` 计算后的 `concreteSelfType` 或任意 `implTypeArgs`/`typeArgs` 经增强版 `hasUnresolvedTypeParamInType`（含 `TypeConstArg` 与 `TypeArray.lenExpr` 递归扫描）检出残留类型或常量形参（且该调用点此前未已报 `E0344`/错误级诊断） | 拒绝生成 `.spun` 实例并写入 **`E0355_SPIN_EVAL_ERROR`**（`模板实例化目标仍含未具体化类型或常量形参`），严禁将裸 `S<T>` / `A<{N+1}>` 写入 `.spun` |
| **FC-R6** | `spin_weaver.ts#resolveTemplateAssocProjection` | 多级投影任意一跳 `resolveAssocChainResult` 返回 `kind === "ambiguous"` 且 `resolveAssocProjBounds` 无法提供唯一声明该关联类型的 `traitKey` | 立即中止该投影链解析并写入 **`E0345_TYPE_MISMATCH`**（`关联类型投影存在歧义，无法在模板展开期唯一消歧`），严禁取第一条命中猜测 |
| **FC-R7** | `spin_weaver.ts#enqueueSite` | 不同 `idKey` 碰撞同一 `makeSpunSymbol` | 保持既有 `throw new Error("内部错误：.spun 符号命名碰撞...")` 强断言 |
| **FC-R8** | `sema/check.ts` 编织后 `findUnwovenSpinSites` | 本模块尚无错误级诊断时，非模板体内仍残留指向 `isSpin === true` 模板的调用点或作值点（**不再用 `fn.body !== null` 豁免跨模块 `.jni` 声明**；仅对纯 `.jni` 无实现体检查放行） | 立即报 **`E0355_SPIN_EVAL_ERROR`**，并由 MB3 专项单测永久锁定 |

---

## 5. 验证与准出要求（实施方严格按序执行并写入日志）

1. **先建探针跑红 / 锁定现状（在 `3fa52ef84` 改代码之前）**：
   - 将 R1、R3～R8、R9（含 `Self.It.Item` 与 3 级投影）、R10（8 种 `W0203` 形态）、**N1（配对依赖正例 + 包模式入口正例）**、**N2（同模块 & 跨模块“同头公私并存”嵌套私有 `@spin fn` 反例，例如 `Box<i64>` 公开 `pub @spin fn mk` 配 `Box<bool>` 私有 `@spin fn mk`）** 全部新形态写成探针并记录现状：
     - **防退步锁（现状 `3fa52ef84` 预期为绿）**：R10 的 8 种 `W0203` 形态 + **N1 的配对依赖 / 包模式入口正例**；
     - **先跑红（现状 `3fa52ef84` 预期复现红灯）**：`h32`～`h42` + R1、R3～R9、**N2** 新增缺陷探针。
2. **改后实测全绿**：
   - **全部留出探针 + 新增探针全过**（原 67 格 + R1/R3～R10/N1/N2 全部新增探针 0 失败）；
   - 运行 `cd compiler && node src/jenny.ts diag-check`（及四方同步零漂移）确认 `R15` `E0521` 与 `registry.gen.ts` 同步；
   - `cd compiler && node tests/sema/spin_template_tests.ts` 全过（含 R1～R10 形态与 MB3 直接单测）；
   - `cd compiler && node tools/c99_diff.ts --filter spin_template` 64/32 位双端全过（含 S5/S6）；
   - 在 `/tmp` 导出副本逐刀自证击杀 **MB1、MB3、MB6、MB8**（MB5 已按 R10 在 8 种用例锁定后删除冗余分支）；
   - 复跑 `meta_spin.ts` 确认 332 份中 `E0211-P14` 转绿（`327/332`，其余 5 份为规范拒绝）；
   - `node tools/orchestrator.ts verify`（`preflight` 全绿、`impact_scan` 0 预测外、`patch_census` 七列不增、`E40`/`E43` 0 违规、`regress` 52/52 全绿）；
   - 订正日志 §16.1 行数与首轮 F4 修法性质，按本卡 `FC-R1a`～`FC-R8` 逐号回填实测 `文件:行号`，并在“需留意事项”记入 `constMethodBodies` 待后续核查。
