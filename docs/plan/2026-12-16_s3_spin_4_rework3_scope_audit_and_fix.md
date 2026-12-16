# 第 3 轮返工精简修复卡与编织器作用域清点表（v2 终稿，`S3-Spin-4`）

> **状态**：✅ 已按验收线快审意见完整吸收 **B1～B3 统一修法 + 10 条随单订正**（验收线明确“写进卡即可直接启动第 3 轮返工，不必再送审”）
> **任务 ID**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`（批次 `B-20261215-s3-spin-4`）
> **基准 `HEAD`**：`98e10a20e`（代码提交 `35c3eb45`，复核报告 [`2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework.md`](../tests/2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework.md)，快审意见 [`2026-12-16_s3_spin_4_rework3_design_review.md`](./2026-12-16_s3_spin_4_rework3_design_review.md)）
> **用户已定（2026-12-16）**：
> 1. 严守本单边界，只修 `@spin fn`（S7/S8/F15/F16/F17 + B1～B3 + 随单订正 #1～#10），**新登记基线缺陷 `D493` 不扩入本单**，留待另开独立小单。
> 2. 继续执行第 3 轮返工收官，全部修法须为**根本解决**（不新增平行表或按名字兜底，`patch_census` 七列不增）。

---

## 1. 编织器按名字查找表全量清点与作用域归属（含 B1～B3 补全）

> **核心事实（B1～B3 同根）**：`sema/check.ts` 4 个入口传给 `weaveSpinModule` 的 `templateImplFiles` 均已包含原始 `.jn`，但**跨模块依赖只以合并文件 `dep.file` 传入（`check.ts:185`），且合并文件 `span.file` 取自 `.jn`（`package.ts:778`），并不以 `.jni` 结尾**。因此凡用 `.endsWith(".jni")` 找蓝图的位置在跨模块依赖下全部失效。
> **统一根治**：在 `collectTemplates` 内不改 `check.ts`、不加平行表，为每个模块 `mk` 确定唯一“**蓝图视图**” `bpViewFilesForMod(mk)`：该模块有 `.jni` 文件就用 `.jni`；否则取该模块不在 `rawImplFiles` 中的合并文件（`!rawImplFiles.has(f)`）。

| 序号 | 表 / 映射（`文件:行号`） | 名字归属作用域 | 当前漏洞（为何错位 / 丢失） | 根治收口口径 |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `TemplateDef.fn` / `ownerImpl`（`spin_weaver.ts:550-710`） | **原始 `.jn` 实现侧** | `allExternalDecls` 中 `mergePairedAst` 拼接体（`.jni` 签名 + `.jn` 函数体）排在 `templateImplFiles` 之前抢占 `byKey`，致函数体错绑 `.jni` 形参名（**S7 / F15**） | 建立 `rawImplFiles = new Set([opts.core, ...opts.templateImplFiles].filter(!.jni))`；排序优先级 `原始 .jn (0) < 合并文件 (1) < 纯 .jni (2)`，原始 `.jn` 永占 `TemplateDef`，拼接体与 `.jni` 仅写 `byFnObj` 并经 `maxVis` 合并可见性（随单订正 #3） |
| 2 | `bpContractsByKey`（`spin_weaver.ts:535,615-632`） | 源头属 **蓝图视图 `bpViewFilesForMod(mk)`** → 必须重绑到 **原始 `.jn` 侧** | ① 只扫 `.jni` 致跨模块依赖切换为原始 `.jn` 后契约静默全丢（**B1**）；② 裸贴契约未按位置改名（**S8**） | 改为遍历 `bpViewFilesForMod(mk)` 存 `{ contracts, bpFn, bpImpl, bpFile }`；织入原始 `.jn` 前经共源 `rebindTraitContractExpr` 按位置重绑 `impl` + `fn` 形参及值形参 |
| 3 | `ExpandEnv.typeParamSubst` / `constParamEnv` / `tpNames`（`spin_weaver.ts:2040-2085`） | **原始 `.jn` 实现侧** | 被 #1 污染拿到 `.jni` 签名形参名 | #1 + #2 收口后 100% 同属原始 `.jn` 作用域 |
| 4 | `ExpandEnv.metaEnv`（`@spin for $k`） | **`.jn` 函数体局部作用域** | 无双侧错位 | 保持不变 |
| 5 | `TemplateDef.defAliases`（`spin_weaver.ts:565-575`） | **定义模块全集**（同 `defModKey` 全部文件） | 无双侧错位 | 保持不变 |
| 6 | 常量求值环境 `evalConstKey`（`spin_weaver.ts:576`） | 调用方 `opts.idx`（已含四个入口传入的 `.jn` `constPrivateConsts`，`decl_index.ts:420`） | 保持与 `decl_rules.ts` 同口径（随单订正 #10：**不**另建编织器独立常量表） | 保持不变 |
| 7 | `TemplateDef.defDeclRefs`（`spin_weaver.ts:585-596`） | **原始 `.jn`（配 `bpViewFilesForMod`）+ 合并文件契约解析结果** | ① `sameModBps` 只认 `.jni` 丢掉跨模块 `.jni` 导入（**B2**）；② `resolver.ts:1184-1194` 会丢弃蓝图参数侧 `declRefs` | `getDefDeclRefs(rawJn)` 传入 `bpViewFilesForMod(mk)`；蓝图契约自身的 `declRefs` 取自对 `bpFile`（合并文件或独立解析的 `.jni`）的 `resolveModule` 结果，并随重写节点透传并入 `TemplateDef.defDeclRefs` |
| 8 | `resolveBareNameDeclKeyInMod`（`spin_weaver.ts:1321,1371`） | **整个定义模块文件集 + 精确导入路径** | ① 只查 `defFile` 致 `.jni`-only 声明的 `P` 在 `T is P` 中查不到恒为假（**B3**）；② 导入分支用 `endsWith(":" + name)` 遇同名异源类型会取错 | 改为查定义模块全集 `modFilesByKey.get(defModKey)`（含 `bpViewFilesForMod`）；导入分支废除 `endsWith` 模糊匹配，改为按定义模块真实 `ImportDecl` 路径与导入/别名精确解析 |
| 9 | `ExpandEnv.alphaStack` / `callerTopNames`（`spin_weaver.ts:624-665`） | `.jn` 局部名避让调用方顶层名 | 无双侧错位 | 保持不变 |
| 10 | `ExpandEnv.tDepOriginals` / `w0203ExemptSpecNodes` | **原始 `.jn` 实现侧** | 无双侧错位 | 保持不变 |
| 11 | `constMemberVis`（`decl_rules.ts:735`） | **定义模块 `origin.defModKey` 固有 `impl` 与 `StructDecl` 关联常量** | 表已建好但阶段 2 `walk` 未读取（**F16**） | 阶段 2 `walk` 补齐 `FieldExpr` 关联常量查表（含 `StructDecl.members` 常量、完整展开调用方+定义方别名、不排除 `CallExpr.callee`） |

---

## 2. 精确修复方案

### 2.1 S7 / F15 + B1～B3（`h43`～`h46` 及跨模块蓝图视图统一）

在 `compiler/src/sema/spin_weaver.ts#collectTemplates`：
1. 定义 `rawImplFiles = new Set<CoreModuleFile>([opts.core, ...opts.templateImplFiles].filter((f) => !f.span.file.endsWith(".jni")))`。
2. 对每个模块 `mk` 定义蓝图视图 `bpViewFilesForMod(mk)`：
   - 若 `modFilesByKey.get(mk)` 中存在 `.jni` 文件，返回这些 `.jni` 文件；
   - 否则返回 `modFilesByKey.get(mk)` 中满足 `!rawImplFiles.has(f)` 的合并文件（`dep.file`）。
3. `orderedFiles` 按三级排序：`moduleKey` → 来源优先级（`0` = `rawImplFiles.has(f)` 原始 `.jn`、`1` = 合并文件、`2` = `.jni` 蓝图）。
4. **4 处统一消费 `bpViewFilesForMod(mk)`**：
   - **① 契约收集（B1）**：遍扫各模块 `bpViewFilesForMod(mk)`，记录 `{ contracts, bpFn, bpImpl, bpFile }` 到 `bpContractsByKey`；
   - **② `getDefDeclRefs`（B2）**：对 `rawJn` 调 `resolveModule(rawJn, bpViewFilesForMod(mk), ...)` 保留 `.jni` 导入；契约自身 `declRefs` 取自对 `bpFile` 单独 `resolveModule(bpFile, [], ...)` 的结果，在重绑契约表达式时按原节点→新节点映射透传进 `TemplateDef.defDeclRefs`；
   - **③ `resolveBareNameDeclKeyInMod`（B3）**：查 `modFilesByKey.get(defModKey)` 全集（覆盖只在 `.jni` 声明的类型 `P`）；导入解析严格依据 `ImportDecl` 的模块路径与成员/别名，删除 `endsWith(":" + name)` 模糊查找；
   - **④ 有效可见性（随单订正 #3）**：`effectiveSpinTemplateVis` 传入 `bpViewFilesForMod(mk)`；且在 `collectTemplates` 的 `else` 分支（L681 / L731，后扫到合并文件或蓝图文件时），**必须更新 `prev.templateVis = maxVis(prev.templateVis, effVis)`**（防止 `.jn` 省略 `pub` 时被误判为 `"private"` 导致阶段 2 漏报 `E0521`）。
5. **防线（FC-R9）**：确认 `sema/check.ts` 4 处 `weaveSpinModule` 入口均保留完整 `templateImplFiles`，原始 `.jn` 永占 `TemplateDef` 权威体，合并体与 `.jni` 均经 `byFnObj` 指向同一 `TemplateDef`。

### 2.2 S8（`h47` & `h46` & 跨模块契约违约）：复用 `rebindTraitContractExpr` 按位置重绑定蓝图契约

在 `compiler/src/sema/type_subst.ts` 新增 `buildPairedFnContractRebindOptions`（驱动既有唯一重写引擎 `rebindTraitContractExpr`，不另写遍历）：
1. **按名字去重 + 词法遮蔽优先级（随单订正 #1）**：
   - `substTypeParamsStatic` 用 `findIndex` 取首命中，因此**必须先用 `Map<string, { tp: TypeParam; arg: TypeExpr }>` 按名字覆写去重**，最后再生成 `typeParams` / `typeArgs` 数组（严禁直接往数组末尾追加导致外层压倒内层！）；
   - 同步构建 `paramRename: Map<string, string>`（因为 `rebindTraitContractExpr` 对 `IdentExpr` 只查 `paramRename`，`type_subst.ts:1764-1767`）；
   - 写入顺序（内层覆写外层）：
     1. 外层 `impl` 形参：`bpImpl.typeParams[i]` → `implDecl.typeParams[i]`（写入 `typeParamMap` 与 `paramRename`，同名时 `paramRename` 删除/恒等）；
     2. 内层函数/方法 `typeParams`：`bpFn.typeParams[i]` → `implFn.typeParams[i]`（覆写 `typeParamMap` 与 `paramRename`，天然支持 `<A, B>` ↔ `<B, A>` 单遍并行互换）；
     3. 值形参：`bpFn.params[i]` → `implFn.params[i]`（跳过 `self`，覆写 `paramRename`；若值形参同名则从 `paramRename` 设为恒等/删除，防止被外层同名常量形参误改）。
2. **名字捕获检测（随单订正 #2 / FC-R11）**：
   - 重绑契约前/中检测：若契约内部引入的局部绑定名（如 `o is some(v) && v > N` 中的 `v`、闭包形参、`for` 绑定、`match` 臂绑定）遮蔽了重绑后的**新形参名**（即原自由引用的形参 `N` 在改名为 `v` 后会被局部绑定 `v` 捕获），立即登记 **`E0355_SPIN_EVAL_ERROR`** 失败关闭（防静默语义错绑）。
3. 重写每条 `RequiresClause`（含 `expr` 与可选 `elseExpr`）与 `EnsuresClause`（`expr`），并将 `bpFile` 的 `declRefs` 随重写前后节点映射透传进 `TemplateDef.defDeclRefs`。
4. **防线（FC-R10）**：若 `.jni` 与 `.jn` 的 `impl.typeParams` 或 `fn.typeParams` 长度不等，不越界配对，报 **`E0355_SPIN_EVAL_ERROR`** 失败关闭。

### 2.3 F16（`h49`）：阶段 2 关联常量 `E0521` 复查（含随单订正 #4～#8）

在 `compiler/src/verify/decl_check/decl_rules.ts#checkSpunInstancePrivateRefs`：
1. **完整收集定义模块关联常量（随单订正 #5）**：
   - 收集 `defModFiles` 中全部非 `.spun` **固有 `impl` 成员 `ConstDecl`** 以及 **`StructDecl.members` 中的 `ConstDecl`**，按 `${ownerHeadDeclKey}:${m.name}` 合并 `.jni`/`.jn` 最高可见性存入 `constMemberByHead`（删除未使用的旧 `constMemberVis` 孤表；注：同头多 `impl` 同名关联常量在访问处已由 `synth.ts:782` 报 `E0518`，随单订正 #7）。
2. **阶段 2 `walk` 校验所有 `FieldExpr` 关联常量引用（随单订正 #4、#6）**：
   - **不排除 `CallExpr.callee`**（防止函数类型的私有关联常量如 `P.F()` 漏报 `E0521`，随单订正 #6）；
   - 对每个 `FieldExpr`：提取 `fe.target` 的静态类型头（兼容跨模块两层 `FieldExpr` `__jn_mod$<enc>.P.C` 经 `dc.in.declRefs.get(fe.target)` 命中类型/别名，以及同模块单段 `IdentExpr` `P.C` / `SI.C` 经 `fe.target.declKey` 或 `dc.in.idx` 命中）；
   - **完整展开别名（含调用方别名与定义方别名，随单订正 #4）**：对取到的类型复用定型器 `expandTypeAlias(dc, targetType)`（迭代展开调用方如 `type SI = lib.P` 及定义方别名）得到最终宿主 `declKey`；
   - 查 `constMemberByHead.get(\`${hostDeclKey}:${fe.name}\`)`：若命中且 `visRankOf(entry.vis) < reqRank`，立调 `emitStage2E0521("关联常量", entry.displayName, entry.vis, fe.span)`。
   - （注：`@spin if T.C` 与 `[T.C]i64` 折叠路径当前已报 `E0344` 失败关闭，无需处理，随单订正 #8。）

### 2.4 F17（`h48`）+ 姊妹键 `canonicalTypeArgKey`（随单订正 #9）

1. **`compiler/src/sema/type_subst.ts#canonicalImplTargetKey` 内部 `serType`（L2474–2525）**：对 6 类前缀/后缀复合构造统一加无歧义括号：
   - `TypeNullable`：`(${inner.key})?`
   - `TypeRef`：`(${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""} ${inner.key})`
   - `TypeArray`：`([${lenKey}]${elem.key})`
   - `TypeSlice`：`(${t.mutable ? "mut " : ""}[]${elem.key})`
   - `TypeDyn`：`(${t.mode !== null ? "mut " : ""}dyn ${target.key})`
   - `TypeResult`：`(${ok.key}!${err.key})`
2. **`compiler/src/sema/spin_weaver.ts:441` `canonicalTypeArgKey` 的 `TypeFn` 分支（随单订正 #9）**：
   - 补上返回错误域 `t.ret.error` 的规范序列化（无错误域 / `ErrorAny` / `ErrorSingle` / 排序 `ErrorUnion`），确保 `fn(i64) -> i64` 与 `fn(i64) -> i64 ! E` 生成不同实例符号、绝不串用。

---

## 3. 必补用例与准出要求

1. **先跑红再修（在 `98e10a20e` 改代码前确认复现）**：
   - 原 7 格失败探针：`h43`～`h49`；
   - **B1～B3 必补跨模块红灯用例**：
     - 跨模块违反 `.jni` `requires` 与 `ensures`（形参改名与不改名各一组）；
     - 只在 `.jni` 导入的 `m.K` / `m.f()`，函数体与契约各一处；
     - `T is P` 中 `P` 只在 `.jni` 声明，外加一组同名异源 `P` 跨模块用例；
   - **随单订正必补用例**：
     - 随单订正 #2：契约形参改名触发局部绑定捕获报 `E0355`；
     - 随单订正 #3：`.jn` 省略 `pub` 靠 `.jni` 公开的模板，阶段 2 仍能报 `E0521`；
     - 随单订正 #4/#5/#6：调用方别名 `type SI = lib.P` + `StructDecl` 私有 `const` + 函数类型私有 `const` `P.F()` 报 `E0521`；
     - 随单订正 #9：`fn(i64) -> i64` 与 `fn(i64) -> i64 ! E` 实参生成两份独立 `@spin fn` 实例。
2. **修后全绿实测**：
   - `node docs/tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_probes/run_probes.mjs`：**89/89 全绿**；
   - 上述所有新增用例纳入 `spin_template_tests.ts` 与 `spec_corpus`（单分支单文件）；S7（`h43`/`h44`）、S8（`h47` + 跨模块契约违约）进入 `c99_diff.ts` `G8:spin_template`；
   - **MB3 口径**：如能构造 `check.ts` 接线测试则补齐；否则在日志中如实说明 MB3 仅锁 `findUnwovenSpinSites` 辅助函数，不夸大为端到端击杀；
   - `node tools/orchestrator.ts verify`（`regress` 52/52、`impact_scan` 0 预测外、`patch_census` 七列不增、`E40`/`E43` 0 违规）及 `spec_corpus --cross-check` 全绿；
   - 日志回填 FC-R9、FC-R10、FC-R11 实测 `文件:行号`，并在“需留意事项”单列两项单外待排查事项（不扩本单）：① `buildTraitContractRebindOptions` 方法级常量形参未进 `paramRename`（建议与 `D493` 同批查）；② `blueprint_signature.ts` 自身 `ser` 的 `[]i64?` 歧义（`:214`, `:222`）。
