# T-20261117-p26-field-visibility 任务日志与第 0 步设计卡

- **任务：** P-26 结构体字段可见性落地：`E0519` 七类站点、变体载荷 `VariantField`、配对 `struct` 一致性与 `.jni` 无修饰符顶层声明检查（关 `D61`、`D77`）
- **批次：** `B-20261126-p26-field-visibility`
- **工作分支：** `orch/T-20261117-p26-field-visibility`
- **对照基准：** `origin/develop` @ `26794597`（本分支初始提交 `d876aab7`）
- **当前状态：** 第 0 步完成（设计卡、触点扫描、导出副本原型与影响面实测），待只读核对
- **依据：**
  - [交接单](../../handoff/T-20261117-p26-field-visibility.md)（含 2026-11-26 派发前基线核对与用户已定两项）
  - [P-26 `v2` 提案](../../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md)（§3 `FV-1`～`FV-13`、§4、§6、§7、附录 C 12 项拍板与 C.2 执行约束、附录 E.3 `E-N1`～`E-N3`）
  - 现行规范：[`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §1 / §4.3、[`next/00`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 附录 A、[`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)、[`next/10`](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)

---

## 1. 触点与全仓扫描

### 1.1 规范、真值源与生成物触点

| 层 | 文件 | 现行位置 / 现状 | 本单改动 |
| :--- | :--- | :--- | :--- |
| 规范 | [`docs/design/specs/surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) | §1:16-31 仅有顶层声明可见性表与配对一致性规则；§4.3:105-106 门面重导出提“公开字段”未定义；附录 A:227-240 诊断表 | ① §1 表补字段可见性行，并将“`.jni` 严禁出现（`E0118`）”限定到顶层声明（`struct` 内私有字段除外）；② §1“类型体”条目补字段可见性（`.jn` 可省略沿用 `.jni`，两侧写出含 `.jni` 私有 vs `.jn` 公开须一致）、字段默认值（须在 `.jni`，`.jn` 可省略但不可单方面新增或不一致）与 `invariant`（`.jn` 可省略，写出须与 `.jni` 一致且不可单方面新增）均按 `E0114` 核对（不改用提案第 12 项的 `E0317`）；③ 新增字段可见性小节（`FV-1`～`FV-13`，对齐用户已定 `12a` + `E0114`/`E0115`）；④ §4.3 门面重导出补“字段仍按声明模块判”；⑤ 附录 A 补 `E0118` 与 `E0519` |
| 规范 | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) | 附录 A `:595-601`：`ErrorVariant` / `EnumVariant` 共用 `FieldList`，`FieldList` 引用 `FieldDecl`（带 `[ Visibility ]`） | 按 `E-N1` 最简改法：`FieldList = VariantField , { ( "," \| "\n" ) , VariantField } , [ "," ]`，新增 `VariantField = Ident , ":" , TypeExpr , [ "=" , Expr ]`；`FieldDecl` 不改并加旁注指向 `surface/02` |
| 真值源 | [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) | `:53` 末号 `E0115`（`E0116`/`E0117` 由 P-29 拍板预定）；`:146` 末号 `E0518` | 新增两码：`E0118_PRIVATE_ITEM_IN_BLUEPRINT`（`现行`，`surface/02 §1`）与 `E0519_FIELD_NOT_VISIBLE`（`现行`，`surface/02 §1 / P-26`）；核实 P-29 附录 E `#2/#7` 未占用 `E0118` |
| 规范 | [`docs/design/specs/next/10_builtins_registry.md`](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md) | 散文区（标记 `<!-- BUILTIN_*_START/END -->` 之外） | §0 加一句说明：表 1 布局栏与 `library/builtin/*.jni` 中无修饰符字段即模块内私有字段，不改生成标记内表格（保 `builtin-check` 零漂移） |
| 生成物 | `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts`、`compiler/src/diagnostics/registry.gen.ts` | 当前 141 条产生式（P-35 已删 `ArenaArgs`、`Brand`） | 由 `grammar-sync`、`diag-sync` 生成，禁止手改；产生式数 `141 → 142` |
| 提案与台账 | `docs/design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md`、`docs/ledger/compiler.md`、`docs/design/specs/tests/regression_catalog.md` | 提案“已拍板”、台账 `D61`/`D77` “已拍板” | 实施完成后更新提案状态为“已合入，待独立验收”，台账 `D61`/`D77` 改“已修，待验收线关闭”，同步回测清单（保留 `D76` 开放不动） |

### 1.2 编译器全链路流水线与精确触点（`HEAD` @ `26794597`）

逐阶段对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 核对下游消费方，确认**零平行状态表、零模块级可变状态（E37 安全）、零 `DeclCheckCtx` 叶字段新增（维持 29/32）**：

| 阶段 | 文件与精确行号 | 现状与改动 | 平行状态核对 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与文法门禁 | `compiler/src/syntax/core_decl/index.ts:85-157, 472-477` | `parseVariant` (`:138`) 调 `parseFieldDecl` 静默吞掉 `pub`/`pkg` → 改调 `parseVariantField`，遇 `pub`/`pkg` 调 `p.noteParseError` 报 `E0105` 并恢复；`covers` 加 `"VariantField"` | 无状态 |
| | `compiler/src/grammar/production_probes.ts:56-57`、`compiler/tests/parser/coverage_table.ts:33-34`、`compiler/tests/grammar/run_tests.ts:38-39`、`compiler/tests/parser/run_tests.ts:54-57` | `FieldDecl` 谓词细化为 `StructDecl` 成员字段，新增 `VariantField` 谓词（`VariantDecl` 含非空 `recordPayload`）；`coverage_table` 补 `VariantField` 正例；产生式数断言 `141 → 142` | 无状态 |
| | `compiler/src/frontend/forbid.ts:19, 39` | 登记 `E0118 = "E0118_PRIVATE_ITEM_IN_BLUEPRINT"` 与 `FIX_E0118` | 常量 |
| | `compiler/src/verify/syntax_checker.ts:152`、`compiler/src/check_file.ts:204`、`compiler/src/sema/check.ts:208-224` | `syntax_checker.ts` 新增唯一定义 `checkPrivateInBlueprint(file)`（覆盖全部 8 类顶层声明：`FnDecl`/`StructDecl`/`EnumDecl`/`ErrorDecl`/`TraitDecl`/`TypeAliasDecl`/`ConstDecl`/`StaticDecl`，豁免带 `@builtin` 属性的声明）；当前 `.jni` 由 `check_file.ts` 按 `isBlueprintFence` 段检出（使用段内 span，避免与 `parseRawModuleFile` 的文件行号叠偏移双报），非当前 `.jni` 的已装载包内 `m.bpFile`（含配对 `.jn` 检入口与导入依赖模块）由 `sema/check.ts` 检出，无包内存配对由 `sema/check.ts` 对 `coreBps` 检出 | 无状态 |
| | `compiler/src/frontend/blueprint_signature.ts:491-502` | 配对 `StructDecl` 一致性（`E0114`）：① 字段可见性改为 `mf.vis !== null && bf.vis !== mf.vis`（封住 `.jni` 私有 vs `.jn` 写 `pub`/`pkg` 的漏报）；② 补字段默认值比较（`.jn` 可省略沿用 `.jni`，写了则 `.jni` 必须有且 `serAny` 一致，禁止 `.jn` 单方面补默认值）；③ 补 `invariant` 比较（展平 `InvariantClause`/`InvariantBlock`，`.jn` 可省略沿用 `.jni`，写了则 `.jni` 必须有且逐条一致，禁止 `.jn` 单方面新增） | 无状态 |
| | `compiler/src/module/package.ts:522-590` (`mergePairedAst`) | 核实现状：`:542-544, 577` 已以 `.jni` 的 `StructDecl` 为准并跳过 `.jn` 同名类型，`D77` ②③ 已就位，**无需修改** | — |
| 2. 路径与可见性单一真值源 | `compiler/src/resolve/module_paths.ts:23, 154-159` | 导出唯一可见性判定 `canSeeInModule(vis, declModKey, useModKey, sharedPackage = false)`：`pub` 恒真；`declModKey === useModKey`（同时比较 `pkg_id` 与 `mod_path`，FV-2）恒真；`pkg` 要求 `sharedPackage` 或两边 `splitPkgModKey(...).pkgId` 非空且相等；其余 `false`。`ModulePaths.canSee` 复用到此函数 | 无状态 |
| 3. 声明索引与检查上下文 | `compiler/src/verify/decl_check/codes.ts:93, 194` | 登记 `E0519 = "E0519_FIELD_NOT_VISIBLE"` 与封闭表 `FIX[E0519]` | 常量 |
| | `compiler/src/verify/decl_check/decl_index.ts:46-47, 162-165, 202-206` | `DeclIndex` 新增 `readonly structModKeys: Map<string, string>`（与 `idx.structs` 同键 `U(f, d.name)`、同循环写入 `modKeyOf(f)`；内建 `Range`/`RangeInclusive` 记 `"<builtin>"`） | 归属既有 `DeclIndex`，非平行表 |
| | `compiler/src/verify/decl_check/context.ts:705` | 新增 `isFieldVisible` 与 `checkFieldVisible` 薄封装，只调 `canSeeInModule` 与 `diag(dc, E0519, ...)`；`memberVisible` 保持纯存在性判定不混入可见性；**不新增 `DeclCheckCtx` 字段** | 无状态 |
| 4. 七类 `E0519` 站点 | `compiler/src/verify/decl_check/member_access.ts:161, 261-285, 362-421` | ① `checkFieldAccess`：用户结构体分支（`:414-420`）先判存在（`E0339`）再 `checkFieldVisible`（`E0519`），对 `arena` 宿主仍保留 `reportArenaDirectFieldRead` 使 `@safe` 仅消 `E0329` 而保留唯一 `E0519`（无多余 `W0307`）；② 类型集分支（`:378-388`）：全部候选存在该字段时，逐候选 `isFieldVisible`，任一不可见即报 `E0519`（FV-6）；③ `checkMethodOrAssocCall`（`:278-285`）：结构体宿主被调名命中 `FieldDecl` 时调 `checkFieldVisible`（覆 `e.f(args)` 与去糖后的 `(e.f)(args)`）；④ 两函数对 `Self` 在 `selfImpl != null` 时展开为 `selfImpl`（FV-6） | 纯调用单一入口 |
| | `compiler/src/verify/decl_check/check.ts:1946-1986` (`AssignStmt`) | 保持 `lvalueType`（`call_sig.ts:867-929`）与 `memberTyOf`（`call_sig.ts:1020-1061`）**100% 纯定型**（E-N2，保 E36）；在 `AssignStmt` 单趟段循环里：① 对 `cur` / `heap` 内层补 `expandTypeAlias` 并展开 `Self`→`selfImpl`；② `isArenaRef(bareCur)` 的 `seg.kind === "field"` 分支与非 arena 的 `seg.kind === "field"` 分支，均在 `E0339` 存在判定之后调 `checkFieldVisible`（单条赋值单次报出，且不因 `E0519` 跳过 `reportArenaDirectFieldWrite`/`Read`） | 纯调用单一入口 |
| | `compiler/src/verify/decl_check/patterns.ts:54-75, 583-610` | ① `checkPattern` 结构体记录分支（`:64-73`）：先判不存在/重复（`E0319`），再对点名字段调 `checkFieldVisible`（`11a`：省略不可见字段不报且保持穷尽）；`bindPattern`（`synth.ts:718-728`）照常按声明类型定型；② `checkConstruct`（`:594-609`，覆 `ConstructExpr` / `NewExpr` / `FillInit`）：先判不存在/重复（`E0314`），再对命名字段调 `checkFieldVisible`；省略且无默认值字段优先检不可见字段报 `E0519`（`FV-5(b)`，取代 `E0314`），其余可见缺省仍报 `E0314` | 纯调用单一入口 |
| | `compiler/src/verify/decl_check/decl_rules.ts:504-508, 669-684` | `StructDecl` 与 `ImplDecl` 成员循环处理 `DelegateClause`：先判目标字段存在（`E0339`），在 `ImplDecl` 中再调 `checkFieldVisible`（FV-3 #7，兼容默认门禁 `E0109` 与 `--allow-vnext`） | 纯调用单一入口 |
| 5. 下游分析与后端 | `borrow_cfg/build.ts`、`ownership_checker.ts`、`bounds_prover.ts`、`effect_inferencer.ts`、`backend/js/gen.ts`、`runtime/jrt.ts` | **全部不改**（FV-11：可见性为纯静态属性，所有权/代码生成/运行期完全透明；已拒节点仍定型保 E36） | — |

### 1.3 全仓 AST 构造与浅拷贝触点核查（SOP §4.2 第 3 项）

- **检索目录与正则：** `compiler/src/`（排除 `*.gen.ts`），正则 `kind: "FieldDecl"|kind: "StructDecl"|kind: "VariantDecl"|recordPayload`。
- **实测结果：**
  - `FieldDecl` 构造点仅 2 处：`syntax/core_decl/index.ts:99`（`parseFieldDecl`）与 `backend/js/gen.ts:572-573`（内建 `Range` 合成）；新增 `parseVariantField` 后为 3 处。
  - `StructDecl` 构造点仅 2 处：`syntax/core_decl/index.ts:297` 与 `backend/js/gen.ts:566`。
  - `VariantDecl` 构造点仅 2 处：`syntax/core_decl/index.ts:156` 与 `verify/decl_check/decl_index.ts:183`。
  - `recordPayload` 下游消费点共 28 处，**本单不改变 `FieldDecl` / `StructDecl` / `VariantDecl` 的 AST 结构字段**（`VariantDecl.recordPayload` 仍为 `readonly FieldDecl[] | null` 且由 `parseVariantField` 保证 `vis: null`），故零复制丢键风险。

### 1.4 全仓静态清扫（`D77` ① / FV-10 / 配对重述 `struct`）

- **检索目录与口径：** 仓库根全树排除 `docs/design/archive/`、`node_modules/`、`.git/`（与 `compiler/tools/impact_scan.ts` 的 `listSources` 完全同口径，共 **5,184** 个源码文件：`514` 个 `.jni` + `4,670` 个 `.jn`），用编译器自身 `extractSegments` + `lex` + `parseTokens` 解析 AST 统计：
  1. **`.jni` 蓝图（`isBlueprintFence`）无修饰符顶层声明（8 类）：**
     - `library/builtin/*.jni`：**18** 处（`arena.jni` 5、`domains.jni` 4、`marker.jni` 4、`scalars.jni` 5），**全部 18 处均带 `@builtin(...)` 属性**（此前交接单手算 19 处，实测精确为 18 处），按用户已定规则全部豁免；
     - 非内建 `.jni`：**2** 处，均为 P-26 历史探针目录（只读不改）：`docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/c.jni`（`struct Priv`）与 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/pj.jni`（`struct Priv`）；
     - `library/std/`、`library/archive/`、`benchmarks/`、`compiler/tests/`：**0** 处。
  2. **变体记录载荷写 `pub` / `pkg`（FV-10）：**
     - 全仓 5,184 文件仅 **1** 个文件 2 处：`docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/a.jn:17`（`VE.V { pub x: i64, pkg y: i64 }`，历史探针不改）；其余全部为 **0**。
  3. **配对 `.jni` / `.jn` 重述 `struct`：**
     - `compiler/tests/`、`library/std/`、`benchmarks/`、`docs/tests/` 中全部重述 `struct` 无一存在 `invariant` 或默认值差异；仅历史探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/pa.jni` / `pa.jn` 的 `Box2` 存在 `.jni` 私有 `x` vs `.jn` `pub x`（本单修好漏报后正确报 `E0114`）。

---

## 2. 设计卡：改什么、连带修复项与不改什么

### 2.1 改什么（核心交付）

1. **规范与生成物同批切换（A 级变更）：** `surface/02`、`next/00` 附录 A（`VariantField`）、`next/08`（`E0118`、`E0519`）、`next/10` 布局栏说明；运行 `grammar-sync`、`diag-sync`，四项 `*-check` 全过；更新 `production_probes.ts`、`coverage_table.ts`、`core_decl/index.ts` `covers`、`tests/grammar/run_tests.ts` 与 `tests/parser/run_tests.ts`（141 → 142）。
2. **单一可见性真值源与七类 `E0519` 站点：** `resolve/module_paths.ts:canSeeInModule`、`decl_index.ts:structModKeys`、`context.ts:isFieldVisible/checkFieldVisible`，挂载至读/写/构造/模式/函数字段调用/类型集投影/`delegate` 七类站点（§1.2）。
3. **配对 `struct` 补缺与 `D77` ① 落地：** `blueprint_signature.ts` 补字段默认值与 `invariant` 核对（`E0114`）；`syntax_checker.ts:checkPrivateInBlueprint` 统一检查 `.jni` 全部 8 类无修饰符顶层声明（`E0118`，`@builtin` 豁免），经 `check_file.ts` 与 `sema/check.ts` 覆盖单检 `.jni`、配对 `.jn`、包导入依赖与无包内存单元。
4. **变体载荷文法收紧（FV-10）：** `syntax/core_decl/index.ts:parseVariantField` 拒绝 `enum` / `error` 变体载荷的 `pub` / `pkg`（`E0105`）。
5. **语料与现有资产调整：**
   - 改 `compiler/tests/spec_corpus/E0513/E0513-P1/lib/ty.jn` 给 `W.n` 补 `pub`（该用例测孤儿规则，按 P-26 附录 C 与交接单 §2.3 处理）；
   - 新增 `compiler/tests/spec_corpus/E0519/`（覆盖七类站点、全部宿主形态、成对同构探针、单分支单文件、真实 `handle(own)` 与 `handle(own)?` 覆写与 `.take()`、`new heap`、`fill` 字段名、门面重导出、同名异源）；
   - 新增 `compiler/tests/spec_corpus/E0118/`（覆盖 `.jni` 顶层 8 类无修饰符声明反例与 `pub`/`pkg`/私有结构体字段正例）；
   - 在 `E0114/` 补配对 `struct` 字段可见性（`.jni` 私有 vs `.jn` `pub`/`pkg`）、字段默认值（`.jn` 单方面补 / 双端不一致 / `.jn` 省略合法）与 `invariant`（`.jn` 单方面补 / 双端不一致 / `.jn` 省略合法）正反例；
   - 在 `E0105/` 补 `enum` 与 `error` 变体记录载荷写 `pub`/`pkg` 反例。

### 2.2 连带修复项（按实施 SOP §4.3 四项门槛核对，一并纳入）

| # | 问题与位置 | 同触点 | 规范明文 | 小改动 | 边界可控 | 修法 |
| :-: | :--- | :-: | :-: | :-: | :-: | :--- |
| C1 | `verify/decl_check/check.ts:1946`：`AssignStmt` 段循环对 `heap` 内层与 `cur` 未调 `expandTypeAlias`，导致 `type SA = a.S; mut h: heap SA; h.x = 9` 跳过字段存在性与可见性检查 | ✅ 同函数 | ✅ FV-6 / `surface/02 §7` | ✅ 2 行 + 2 例 | ✅ 已入 FC-4 与探针 `H-heap-wr` | `bareCur` 对 `cur` 与 `heap.inner` 补调 `expandTypeAlias` |
| C2 | `frontend/blueprint_signature.ts:499`：结构体字段可见性比较写成 `bf.vis !== null && mf.vis !== null && bf.vis !== mf.vis`，漏报 `.jni` 私有（`null`）vs `.jn` 写 `pub`/`pkg` | ✅ 同行 | ✅ `surface/02 §1` + 用户 2026-11-26 #1 | ✅ 1 行 + 2 例 | ✅ 已入 `impact-predict`（`pa.jn`）与 FC-9 | 改为 `mf.vis !== null && bf.vis !== mf.vis` |
| C3 | `verify/decl_check/member_access.ts:161,362` 与 `check.ts:1946`：`impl` 内 `other: Self` 的 `Self` 未展开为 `dc.state.ctx.selfImpl`，会被 `tname === "Self"` 早退跳过字段可见性 | ✅ 同入口 | ✅ P-26 FV-6（“`Self` 在 `impl` 内指向的类型也按声明模块判定”） | ✅ 3 行 + 2 例 | ✅ 已入 FC-1/FC-3/FC-4 | 当 `tname === "Self"` 且 `dc.state.ctx.selfImpl != null` 时展开为 `selfImpl` |

### 2.3 不改什么

- 不做 `D76`（方法 / 关联函数 / 结构体 `const` 可见性，另案）；
- 不做 `invariant` 全公开字段警告（P-26 附录 C `#10` 后续再定）；
- 不改 `library/`（`builtin`、`std`、`archive`）与 `benchmarks/` 源码；
- 不改 `ownership_checker.ts`、`borrow_cfg/`、`backend/js/gen.ts`、`runtime/jrt.ts`；
- 不改历史证据目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/`。

---

## 3. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

每一项均在实施 G4 时逐号回填精确 `文件:行号` 与实测证据；禁止任何分支静默滑进 `external` 或早退放行：

| 编号 | AST 消费点 / 语义路径 | 必守规则与失败关闭口径 | 预期诊断 / 断言 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `FieldExpr` / `OptChainExpr` 读字段（含 `old(e.f)`、`mut e.f`、`own e.f`、`drop e.f`、`e.f.take()`、`e?.f`、`heap`/`borrow`/`arena` 宿主、别名、泛型、`Self`、`pub import` 重导出） | `checkFieldAccess` 在存在性判定（`E0339`）之后统一调 `checkFieldVisible`；`idx.structModKeys` 缺键时 `isFieldVisible` 返回 `false`（失败关闭，不静默放行）；`@safe` 仅消 `E0329`，绝不豁免 `E0519`；`memberTyOf` 保持纯定型，被拒节点仍按声明类型定型 | 不存在 `E0339`；存在但不可见 `E0519`；E36 冲突 0、E34 `capability` 0 |
| **FC-2** | `FieldExpr` / `OptChainExpr` 类型集约束形参投影（`<T: S1 \| S2>`、类型集别名 `type TS = S1 \| S2`、退化 `<T: S1 \| S1>`） | `checkFieldAccess` 类型形参分支在 `allHaveField` 成立后，遍历 `cands` 中**每一个**候选结构体的该字段调用 `isFieldVisible`；任一候选不可见即报 `E0519`（不可只查首个候选） | 任一候选不可见 `E0519`；缺失字段 `E0339` |
| **FC-3** | `CallExpr` 且 `callee` 为 `FieldExpr`（含去糖后的 `(e.f)(args)`，`core/lower.ts` 已剥 `GroupExpr`） | `checkMethodOrAssocCall` 结构体宿主分支先判存在（`E0339`，`memberVisible` 不混入可见性），存在且命中 `StructDecl` 的 `FieldDecl` 时调 `checkFieldVisible`；覆盖直接值、`heap`、`borrow` guard、别名、泛型、`Self` | 私有/`pkg` 函数字段跨边界调用 `E0519`；私有方法（`D76`）不误伤 |
| **FC-4** | `AssignStmt` 左值段循环（`s.f = v`、`s.f += v`、`p.f = v`、`(*p).f = v`、`g.f = v`、`h.get_mut()?.f = v`、`a.get_mut()?.f = v`、链式 `s.a.b = v`、`heap Alias`、`@safe` 下 `arena(mut)`） | `lvalueType` 保持 100% 纯定型（E-N2，避免单条赋值重复报 2～3 条 `E0519` 及级联 `E0348`）；`AssignStmt` 单趟段循环的 **arena 分支**与**非 arena 分支**两处均先对 `cur`/`heap.inner` 展开别名与 `Self`，先判字段存在（`E0339`），再调 `checkFieldVisible`（`E0519`）；`@safe` 不豁免 `E0519` | 不存在 `E0339`；不可见单次 `E0519` |
| **FC-5** | `ConstructExpr` 结构体构造（含 `FieldInits`、字段简写、`FillInit` `T { fill: v }`、`NewExpr` 如 `new heap T { ... }` / `new handle T { ... }` / `new arena(a) T { ... }`） | `checkConstruct` 先判不存在/重复（`E0314`），再对命名字段调 `checkFieldVisible`；省略字段中存在**不可见且无默认值**的字段时优先报 `E0519`（取代 `E0314`）；不可见字段全有默认值则允许省略（`FV-5(b)`）；变体记录构造不触发 `E0519`（FV-10） | 命名不可见或省略无默认不可见字段 `E0519`；可见缺省 `E0314` |
| **FC-6** | `PatternVariant` 结构体记录模式（遍历全部模式消费点：`MatchExpr`、`ValStmt`、`IsTestExpr` [`if`/`while`/`guard is`]、嵌套子模式 `some`/`ok`/`err`/变体载荷内层） | `checkPattern` 结构体记录分支先判不存在/重复（`E0319`），再对每个显式点名字段（含 `f: _` 与简写 `f` / `own f`）调 `checkFieldVisible`；省略不可见字段不报且保持不可反驳与穷尽（`11a`）；`bindPattern` 照常按声明类型定型（保 E36）；变体记录模式不触发 `E0519`（FV-10） | 不存在 `E0319`；点名不可见 `E0519`；省略不可见合法穷尽 |
| **FC-7** | `DelegateClause`（`StructDecl` 与 `ImplDecl` 中 `delegate Trait to self.f`） | `decl_rules.ts` 检查目标字段存在性（`E0339`），在 `ImplDecl` 中进一步调 `checkFieldVisible`（`E0519`）；默认模式保持 `E0109` 门禁，`--allow-vnext` 下由 `E0519` 拦截跨模块委托私有字段 | 跨模块委托私有字段 `--allow-vnext` 报 `E0519` |
| **FC-8** | 变体记录载荷语法（`EnumVariant` / `ErrorVariant` 共用 `FieldList` → `VariantField`） | `next/00` 附录 A 与 `parseVariantField` 同批禁止 `pub`/`pkg` 修饰符；`enum` 与 `error` 变体记录载荷写 `pub`/`pkg` 均报 `E0105` 并恢复解析；`production_probes` / `coverage_table` / `core_decl` `covers` 覆盖 `VariantField` 且产生式总数 141 → 142 | 变体载荷写 `pub`/`pkg` 报 `E0105`；`grammar-check` 过 |
| **FC-9** | 配对 `.jni` / `.jn` `StructDecl` 一致性（`blueprint_signature.ts`） | 合并方向保持 `.jni` 为准；重述 `struct` 在字段可见性（含 `.jni` 私有 `null` vs `.jn` `pub`/`pkg`）、字段默认值（`.jn` 不可单方面新增，双端写出须 `serAny` 一致，`.jn` 可省略沿用 `.jni`）或 `invariant`（展平 `InvariantClause`/`InvariantBlock`，`.jn` 不可单方面新增，双端写出须逐条一致，`.jn` 可省略沿用 `.jni`）不一致时统一报 `E0114` | 不一致报 `E0114`；`.jn` 合法省略沿用 `.jni` 零诊断 |
| **FC-10** | `.jni` 无修饰符顶层声明（`D77` ①，`E0118_PRIVATE_ITEM_IN_BLUEPRINT`） | `syntax_checker.ts:checkPrivateInBlueprint` 统一检查全部 8 类顶层声明（`FnDecl`/`StructDecl`/`EnumDecl`/`ErrorDecl`/`TraitDecl`/`TypeAliasDecl`/`ConstDecl`/`StaticDecl`），仅豁免带 `@builtin` 属性的声明，且不误伤 `struct` 内私有字段与 `jenny_test` 区；单检 `.jni`、配对 `.jn`、导入依赖 `.jni` 与无包内存单元均恰好报一次且文件行号精确无叠偏移 | 非 `@builtin` 私有顶层项单次 `E0118`；`library/builtin/*.jni` 零新增诊断 |
| **FC-11** | 同包 `pkg` 边界与 `impl` 无特权（`FV-2`、`FV-7`） | `canSeeInModule` 严格按 `splitPkgModKey(...).pkgId` 判同包（非空且相等，不以路径首段近似）；同包异模块 `impl a.P` 无权读/写/委托 `a.P` 的无修饰符字段，仅可访问 `pkg`/`pub` 字段；不同路径同名包互不穿透 | 同包异模块私有字段 `E0519`，`pkg` 合法；跨包 `pkg` `E0519` |

---

## 4. 正交探针维度、语料与自检规划

### 4.1 正交矩阵维度

1. **站点（7 类）：** 读（`e.f`、`e?.f`、`old(e.f)`、`mut e.f`、`own e.f`、`drop e.f`）、写（`=`、`+=`）、构造（`T { ... }`、`new heap T { ... }`、`T { fill: v }`、省略无默认/有默认私有字段）、模式（`match`、`val`、`if/guard is`、`f: _`/简写/嵌套）、函数字段调用（`r.cb(x)`、`(r.cb)(x)`）、类型集投影（全私 / 混合 / 全公 / 别名）、`delegate`（`--allow-vnext`）。
2. **访问路径（6 类）：** 同模块（含 `.jni` `jenny_test` 与契约）、同包异模块（`pkg` vs 无修饰符）、跨包（`pub` vs `pkg` vs 无修饰符）、成员导入 `import lib.a.{S}` vs 模块限定 `a.S` / `lib.a.S`、`pub import` 门面重导出（仍按声明模块判）、不同路径同名包隔离（同 `module` 路径不同 `pkg_id`）。
3. **宿主形态（8 类）：** 直接值、`heap T`（含 `heap Alias`）、`borrow T` / `borrow(mut) T` guard、`@safe` 下 `arena T` / `arena(mut) T`、`handle(own)` / `arena(mut)` 位置调用 `get_mut()?`、可空链 `T?`（`p?.f`）、泛型 `Box<i64>` 与类型别名 `type A = a.S`、真实 `handle(own) T` / `handle(own)? T` 字段覆写与 `.take()`（附录 C.2 第 3 条）。
4. **G2 成对同构探针与单分支单文件：**
   - 每个站点一对“可见（`pub`/`pkg`）vs 不可见（无修饰符/`pkg` 跨包）”同构语料，且每个 `E0519` / `E0118` / `E0114` / `E0105` 子分支**单独一目录/一文件**（防单文件叠码掩盖撤回变异）；
   - 另加一对“同包异模块 `pkg` vs 无修饰符”在 `impl sib.L` 中验证 `FV-7`；
   - `E0118` 按 8 类顶层声明各设独立反例 + `struct` 内私有字段正例。

### 4.2 撤回变异规划（G4 必做，导出副本逐刀单独执行）

1. 读站点不判 `E0519`（`checkFieldAccess` 结构体分支撤回）；
2. 写站点不判 `E0519`（`AssignStmt` 字段段撤回）；
3. 构造改按 `FV-5(a)`（不可见字段一律禁省略，即使有默认值）；
4. 模式点名不可见字段不报 `E0519`（`checkPattern` 撤回）；
5. `mergePairedAst` 退回以 `.jn` 为准（验证 `E0114` / 跨模块导入一致性门禁变红）；
6. `impl` 带跨模块特权（`FV-7` 撤回）；
7. 类型集投影不判 `E0519`（`checkFieldAccess` 类型形参分支撤回）；
8. 另加验证：`checkPrivateInBlueprint`（`E0118`）撤回、`parseVariantField`（`VariantField` `E0105`）撤回、函数字段调用（`checkMethodOrAssocCall`）撤回。

### 4.3 实施期 `fuzz` 种子规划（编排模式）

- 本批次 `B-20261126-p26-field-visibility` 经 `tools/orchestrator/store.ts:batchSeedRange` 派生的确定性号段为 **`[941491000, 941492000)`**。
- 实施期 G4 需自跑 2 个新种子 `node tools/fuzz.ts --n 3000 --seed <seed> --show 0`，规划顺序取 **`941491000`** 与 **`941491001`**，创建/追加登记至本批次 `docs/orchestrator/batches/B-20261126-p26-field-visibility/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），**绝不修改全局 `docs/tests/fuzz_seeds.json`**。

---

## 5. 原型改动摘要与导出副本实测（Step 0 探针与影响面）

### 5.1 Step 0 干净探针集（已提交）

按交接单“派发前基线核对”第 9 条，在不修改历史证据目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/` 的前提下，于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-26_p26_step0/`](../../design/archive/v0.2-acceptance-probes/2026-11-26_p26_step0/README.md) 建立干净多包夹具与 59 条探针（50 行 `rows_step0.txt` + 5 组 `paired_cases` + 2 组 `jni_priv_cases` 覆盖 8 类顶层声明 + 2 组 `variant_vis_cases` 覆盖 `enum`/`error`）。

### 5.2 导出副本原型改动摘要（原型本身不提交）

在 `git archive HEAD` 导出的临时副本上按 §1.2 实施最小原型，共改动 12 个源码文件：
- `compiler/src/resolve/module_paths.ts`：新增并导出 `canSeeInModule`，`ModulePaths.canSee` 复用到此函数；
- `compiler/src/verify/decl_check/codes.ts`：登记 `E0519` 与 `FIX[E0519]`；
- `compiler/src/verify/decl_check/decl_index.ts`：`DeclIndex` 与 `buildIndex` 增 `structModKeys`；
- `compiler/src/verify/decl_check/context.ts`：增 `isFieldVisible`、`checkFieldVisible`；
- `compiler/src/verify/decl_check/member_access.ts`：`checkFieldAccess`（结构体 + 类型集 + `Self`）与 `checkMethodOrAssocCall`（函数字段调用 + `Self`）接入 `checkFieldVisible`；
- `compiler/src/verify/decl_check/check.ts`：`AssignStmt` 单趟段循环（arena 与非 arena 分支 + `bareCur` 别名/`Self` 展开）接入 `checkFieldVisible`，`lvalueType` 保持纯定型；
- `compiler/src/verify/decl_check/patterns.ts`：`checkPattern` 结构体记录分支（`11a`）与 `checkConstruct`（`FV-5(b)`）接入 `checkFieldVisible`/`isFieldVisible`；
- `compiler/src/verify/decl_check/decl_rules.ts`：`StructDecl` / `ImplDecl` 的 `DelegateClause` 补 `E0339` / `E0519`；
- `compiler/src/frontend/blueprint_signature.ts`：`typeBodyDiffs` 补字段可见性 `mf.vis !== null && bf.vis !== mf.vis`、字段默认值与 `invariant` 核对；
- `compiler/src/frontend/forbid.ts`、`compiler/src/verify/syntax_checker.ts`、`compiler/src/check_file.ts`、`compiler/src/sema/check.ts`：登记 `E0118` 与 `checkPrivateInBlueprint`（修复首版原型 `c.jni`/`pj.jni` 双报行号叠偏移问题，确认 `c.jni` 单报 1 条 `E0118`）；
- `compiler/src/syntax/core_decl/index.ts`：新增 `parseVariantField` 替换 `parseVariant` 对 `parseFieldDecl` 的调用。

### 5.3 导出副本实测结果

- **类型检查：** `npm run typecheck`（`tsc -p .`）0 错误。
- **补丁指标（`patch_census.py`）：** 原型与基线相比 `S=51`、`F=21`、`T=6`、`R=301`、`W=107`、`K=38`、`G=9`（零新增旁注表、零新增形状分派、零新增遍历入口、零新增侧信道字段）。
- **59 条 Step 0 探针基线 vs 原型实测：**
  - 基线（`26794597`）：除 `R10` (`E0339`)、`M1-b` (`E0319`，D82 基线变化)、`M1-c` (`E0319`)、`C10` (`E0314`)、`m3-d28` (`E0317`) 外，其余 54 条均 `err=0` 放行；
  - 原型：全部 59 条与目标完全吻合——跨包/异模块私有及跨包 `pkg` 读/写/构造/模式/函数字段调用/类型集投影/`delegate`(`--allow-vnext`)/`heap`+别名/`borrow` guard/`@safe` 下 `arena`/`get_mut()?`/真实 `handle(own)` 覆写与 `.take()`/门面重导出均精确报 `E0519`；`C10` 由 `E0314` 转为 `E0519`；`C11`/`M1-a`/`R2`/`R6-pkg`/`R8`/`R9-pkg`/`R11`/`R15`/`B1-1pub`/`B1-2pub`/`C12`/`H-ho-wr-pub`/`H-hoq-take-pub` 均 `err=0`；`paired_cases` 4 组不一致报 `E0114`、`inv_ok_omit` `err=0`；`jni_priv_cases` 8 类全部报 `E0118`；`variant_vis_cases` `enum` 与 `error` 均报 `E0105`；
  - **额外发现并修入设计：** 首版原型在 `E0519` 后跳过 `reportArenaDirectFieldRead/Write` 会使 `@safe` 函数对私有字段直访额外产出 `W0307_UNUSED_SAFE_ATTR`；正式实施时保留 `reportArenaDirectFieldRead/Write`（使 `@safe` 正常消费 `E0329`，对外仅留唯一 `E0519`，无多余 `W0307`）。
- **全仓 `impact_scan`（默认与 `--allow-vnext` 两遍，5,184 个可比文件，完全同构）：**
  - `相同 5165`；`新增拒绝 9`；`新增接受 0`；`其他诊断变化 10`；
  - `library/`（`builtin`、`std`、`archive`）：**0 处变化**；
  - `benchmarks/`（`seed_10`、`stage1`～`stage4`）：**0 处变化**；
  - `compiler/tests/`：仅 `E0513-P1/case.jn` 1 处命中 `E0519`（实施期改 `E0513-P1/lib/ty.jn` 给 `W.n` 加 `pub` 后，`lib/ty.jn` 进入 `contentDiffers`，`case.jn` 回到 `same`，故 `compiler/tests/` 届时新增拒绝为 **0**）；
  - 其余 8 处 `新增拒绝` 与 10 处 `其他诊断变化` 全部位于保持只读的 P-26 历史探针目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/`，逐条对应 `E0519`、`E0118`、`E0114`（`Box2.x`）与 `E0105`（`VE.V`）。

---

## 6. 影响面预测清单（`impact-predict`）

实施期将按交接单 §2.3 修改 `compiler/tests/spec_corpus/E0513/E0513-P1/lib/ty.jn`（`W.n` 改 `pub n: i64`），因此 `E0513-P1/case.jn` 届时两侧均为 0 错误（`same`），不列为 `expected_new_reject`。其余 18 处预期变化全部来自只读历史探针目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/`：

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/app/app.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/b.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/c.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/c.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/mod.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/same/mod.jni"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/app.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/mod.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/pa.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/pa.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/pj.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/pj.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/ps.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/ps.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/sib.jn"
  ]
}
```

---

## 待裁定项

无。P-26 `v2` 全部 12 项已于 2026-11-12 拍板（附录 C）；基线核对发现的 2 项口径（配对 `struct` 沿用现行 `surface/02 §1` 的 `E0114`/`E0115` 规则；`D77` ① 对全部 8 类 `.jni` 顶层声明统一检查、`@builtin` 豁免并取 `E0117` 之后空号 `E0118_PRIVATE_ITEM_IN_BLUEPRINT`）已于 2026-11-26 由用户在交接单“用户已定”一节拍板；3 项扫描发现的同源小问题全部满足实施 SOP §4.3 四项门槛，已作为连带修复项纳入 §2.2。

---

## 需留意事项（告知）

1. **三项同源小问题按 SOP §4.3 连带修复纳入本单（§2.2）：** `AssignStmt` 中 `heap Alias` 未展开别名（`check.ts`）、`blueprint_signature.ts` 漏检 `.jni` 私有字段 vs `.jn` 写 `pub`/`pkg`、`impl` 内 `other: Self` 未展开 `selfImpl`（`member_access.ts`），均满足同触点、规范明文、小改动、边界可控四项门槛，已全部落地为根本解决。
2. **`M1-b`（空字段结构体模式 `a.S {}`）基线行为已随 `D82` 变化：** P-26 `v2` 起草（2026-11-11）后，2026-11-16 落地的 `D82` 规定静态类型为结构体 `R` 时 `R {}` 属恒真类型测试报 `E0319`；本单落地后 `a.S {}` 维持 `E0319` 且不叠报 `E0519`（符合 FV-12）。
3. **`library/builtin/` 无修饰符顶层声明实测为 18 处（全部带 `@builtin`）：** 交接单派发前核对写作 19 处，全仓 AST 扫描实测精确为 18 处（`arena.jni` 5、`domains.jni` 4、`marker.jni` 4、`scalars.jni` 5），全部带 `@builtin(...)` 并被 `E0118` 豁免，`library/` 零新增诊断。
4. **只读历史探针目录的预期 `impact_scan` 变化：** `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/` 保持只读不改，提交态 `67b077a4` 双遍 `impact_scan`（默认与 `--allow-vnext`）实测结果均为 8 个 `newReject`（`E0519` 1 + `E0118` 7）、0 个 `newAccept`、10 个 `otherChange`（`E0114`/`E0118`/`E0105`），与 `impact-predict` 逐文件精确一致；`library/`、`benchmarks/`、`compiler/tests/`（改完 `E0513-P1/lib/ty.jn` 后）均为 0 新增拒绝、0 新增接受。
5. **`delegate` 目标字段新增 `E0339` 存在性检查（第 0 步核对 #2）：** 依 FV-3“先判存在（`E0339`）、再判可见（`E0519`）”，在 `decl_rules.ts` 的 `StructDecl` 与 `ImplDecl` 的 `DelegateClause` 上补充了目标字段存在性检查（缺字段报 `E0339`）；提交态 `--allow-vnext` `impact_scan` 全仓 5,183 可比文件实测命中 0 处。
6. **`ModulePaths.canSee` 保留原式等价说明（第 0 步核对 #4）：** `ModulePaths.canSee(vis, f)` 服务于外部模块导入成员导出（无修饰符恒返回 `false`，`pkg` 按 `this.currentPkg !== null && f.pkgId !== undefined && f.pkgId === this.currentPkg` 判定）；本单在同文件 `resolve/module_paths.ts` 新增导出 `canSeeInModule(vis, defModKey, useModKey, sharedPackage)` 供字段可见性消费，同时保留 `ModulePaths.canSee` 原判定式逐字不变，避免无清单模式或未盖章文件在空串/null 边界上引入任何语义漂移。
7. **`jrt` 既有能力边界（非本单回归）：** `jrt` 暂未实现结构体 `match`/`val` 解构执行与函数类型字段直接方法式调用（`r.pub_cb(10)`），对应正例（`E0519-P4`、`E0519-P6`）已按 `spec_corpus` 规范写明 `exec: skip` / `exec: driver` 并在 E23 差分中保持 0 类型缺陷；不影响已通过检查程序的 `jrt` 行为（FV-11）。

---

## 流程摩擦

1. （第 0 步已报，不重复计入实施期）提示词 4b 与编排器延迟建表行为存在小缺口：提示词 4b 要求第 0 步从 `docs/orchestrator/batches/B-20261126-p26-field-visibility/fuzz_seeds.json` 的号段顺序取未用种子并规划追加，但该文件在 `STEP0_IMPL` 阶段尚未生成（仅在首次 `allocateFuzzSeed` 时延迟创建）；实施期已按确定性号段 `[941491000, 941492000)` 新建该批次表并登记 `941491000`、`941491001`（`phase: "IMPLEMENTING"`），未改动全局 `docs/tests/fuzz_seeds.json`。
2. 实施期无新增流程摩擦。

---

## 实施记录（IMPLEMENTING，2026-11-26）

### 5.1 做了什么与修复性质清单

本单全部改动均为**根本解决**，**零临时补丁**（无 `TEMP`/`WORKAROUND`）：

| 类别 | 文件与核心符号 | 改动摘要 | 性质 |
| :--- | :--- | :--- | :-: |
| 规范真值源 | `docs/design/specs/surface/02_modules_and_blueprint.md` | §1 表加 `E0118`；类型体补 `struct` 字段可见性（2026-11-26 #1）、默认值（P-26 `12a`）、`invariant`（契约免重复）；新增 §1.1 `FV-1`～`FV-13`；§4.3 重导出改指 §1.1；附录 A 补 `E0118`/`E0519` | 根本 |
| 规范真值源 | `docs/design/specs/next/00_syntax_and_control_flow.md` | 附录 A 新增 `VariantField`（不带 `Visibility`），`FieldList` 改引 `VariantField`（同时覆盖 `EnumVariant` 与 `ErrorVariant`），`FieldDecl` 加旁注 | 根本 |
| 规范真值源 | `docs/design/specs/next/08_diagnostics_registry.md` | 登记 `E0118_PRIVATE_ITEM_IN_BLUEPRINT`（`E0117` 后空号）与 `E0519_FIELD_NOT_VISIBLE`，扩展 `E0114` 结构体一致性说明 | 根本 |
| 规范真值源 | `docs/design/specs/next/10_builtins_registry.md` | §0 第 5 条补记内建蓝图结构体无修饰符布局字段语义与 `@builtin` 豁免 `E0118` | 根本 |
| 生成物 | `jenny_grammar.spec.ts`、`index.gen.ts`、`GRAMMAR_CHECKLIST.md`、`registry.gen.ts` | 由 `grammar-sync`、`diag-sync` 自动生成，未手改 | 根本 |
| 可见性底座 | `compiler/src/resolve/module_paths.ts` (`canSeeInModule`) | 新增模块间可见性单一判定函数（严格比非空 `pkg_id`）；保留 `ModulePaths.canSee` 原式逐字不变 | 根本 |
| 索引与判定 | `decl_index.ts` (`structModKeys`)、`context.ts` (`curModKey`、`isFieldVisible`、`checkFieldVisible`)、`codes.ts` (`E0519`) | 在 `DeclIndex` 记录结构体定义模块键；`curModKey` 兼顾无清单 `.jni` `jenny_test` 段沿用同文件蓝图模块键；`isFieldVisible` 对 `pub` 先短路、非 `pub` 缺键失败关闭 | 根本 |
| `E0519` 7 站点 | `member_access.ts`、`check.ts`、`patterns.ts`、`decl_rules.ts` | ① 读字段（含 `Self` 展开、arena `@safe` 保持触发防 `W0307`）；② 写字段（`AssignStmt` 单趟段循环 + 连带修 C3 `heap Alias` 展开，`lvalueType` 纯定型）；③ 构造 `FV-5(b)`（含 `new heap`/`new stack`/`fill` 命名）；④ 解构 `11a`；⑤ 函数类型字段调用；⑥ 类型集全候选投影；⑦ `delegate` 先判 `E0339` 再判 `E0519` | 根本 |
| `VariantField` | `syntax/core_decl/index.ts` (`parseVariantField`)、`production_probes.ts`、`coverage_table.ts` | 变体记录载荷字段遇 `pub`/`pkg` 报 `E0105`，更新覆盖表与产生式计数（141→142） | 根本 |
| 配对 `E0114` | `frontend/blueprint_signature.ts` (`typeBodyDiffs`) | 补齐 `struct` 字段可见性（禁 `.jn` 对 `.jni` 私有字段单方面加修饰符）、字段默认值、以及 `invariant` 一致性（`.jn` 可省略沿用 `.jni`，不可单方面新增或矛盾） | 根本 |
| 蓝图 `E0118` | `frontend/forbid.ts`、`verify/syntax_checker.ts` (`checkPrivateInBlueprint`)、`sema/check.ts`、`check_file.ts` | 拦截 `.jni` 蓝图 8 类无修饰符顶层声明（`@builtin` 与结构体私有字段豁免），按文件级坐标去重保证直检 `.jni` 单报且行号零偏移 | 根本 |
| 语料与测试 | `spec_corpus/{E0519,E0118,E0114,E0105}`、`E0513-P1/lib/ty.jn`、`tests/{grammar,parser,diagnostics}/run_tests.ts`、`regression_catalog.md` | 新增 75 条语料（每分支独立文件），迁移 `E0513-P1/lib/ty.jn` 补 `pub`，新增直检 `.jni` 与 `jenny_test` 单测，同步计数快照与回测清单 | 根本 |

### 5.2 第 0 步核对补充（8 项）逐条落实

1. **撤回变异 #5（`mergePairedAst`）**：新增跨模块配对省略锚点 `E0519-P8`（`.jn` 合法省略 `.jni` 的 `pub` 与默认值，下游读写与省略默认值构造零诊断）；变异 M5 实测 `E0519-P8` 变红（`0/1`）。
2. **`delegate` 撤回变异与 `E0339` 口径**：新增 `E0519-N42` / `P10`（`vnext: true`），变异 M8 实测 `E0519-N42` 变红（`0/1`）；`delegate` 目标 `E0339` 存在性检查已登记至告知项 #5，`--allow-vnext` `impact_scan` 实测命中 0 处。
3. **使用点模块键与两组补充探针**：`curModKey` 取自当前文件 `moduleKeyOf`（无清单 `.jni` `jenny_test` 无 `module` 头时沿用同文件蓝图段模块键）；① `diagnostics/run_tests.ts` 新增包模式（`Tapestry.toml`）与无清单直检（`pkg === null`）双入口 `.jni` `jenny_test` 读写私有字段测试（均零诊断）；② `E0519-P9` 验证依赖模块自身 `impl` 访问自身私有字段（零诊断且 `jrt` 实跑断言通过）。
4. **`ModulePaths.canSee` 等价性**：保留 `ModulePaths.canSee` 原式不动，新增 `canSeeInModule` 专供字段可见性；双遍 `impact_scan` 零意外佐证无语义漂移。
5. **`isFieldVisible` `pub` 短路**：`if (field.vis === "pub") return true;` 置于 `structModKeys.get` 之前，缺键失败关闭仅作用于非 `pub` 字段。
6. **内嵌 `.ts` 测试改写登记**：见下方 §5.5“测试改写”（除计数快照同步与 1 处预期的 `E0513-P1/lib/ty.jn` 外，其余 `compiler/tests/**/*.ts` 均零变红、无需改写）。
7. **`surface/02 §1` 引用出处**：类型体细化条文精确分别引用用户 2026-11-26 #1（字段可见性）、P-26 §4.5 `12a`（字段默认值）与本节“契约免重复”条款（`invariant`）。
8. **`new stack` 探针**：新增成对语料 `E0519-N27`（`new stack [n]a.WithDef { fill: a.WithDef { pub_v: 1, priv_d: 9 } }` 报 `E0519`）与 `E0519-P11`（省略带默认值的私有字段，零诊断且 `jrt` 实跑通过）。

### 5.3 G2 跑红实测与 FC 防线行号映射

- **G2 先写用例跑红（实现前基线 `a03387cd`）**：75 条新增语料实跑 `spec_corpus.ts --only=...`：**run 16/75 通过，59 条失败跑红**（全部 42 条 `E0519-N1`～`N42` 缺 `E0519`［其中 `N24` 误报 `E0314`］、全部 8 条 `E0118-N1`～`N8` 缺 `E0118`、5 条 `E0114-N36/N38`～`N41` 缺 `E0114`、全部 4 条 `E0105-N22`～`N25` 缺 `E0105`；15 条新增正例与 1 条既有逻辑已覆盖的 `E0114-N37` 均绿）。实现后同一命令实测 **75/75 全部通过**。
- **FC-1～FC-11 落地行号映射**：
  - `FC-1`（所有读/借用形态）：`compiler/src/verify/decl_check/member_access.ts:407-432`
  - `FC-2`（写/复合赋值/唯一所有者覆写与 `.take()`）：`compiler/src/verify/decl_check/check.ts:1946-1988` + `member_access.ts:427`
  - `FC-3`（构造 `FV-5(b)` / `new heap` / `new stack` / `fill`）：`compiler/src/verify/decl_check/patterns.ts:599-622`
  - `FC-4`（模式 `11a` 全部位置）：`compiler/src/verify/decl_check/patterns.ts:64-76`
  - `FC-5`（函数类型字段直接/括号调用）：`compiler/src/verify/decl_check/member_access.ts:278-281`
  - `FC-6`（类型集约束全候选投影）：`compiler/src/verify/decl_check/member_access.ts:384-392`
  - `FC-7`（`delegate` 存在性与可见性）：`compiler/src/verify/decl_check/decl_rules.ts:508-514, 687-698`
  - `FC-8`（配对 `struct` `E0114` 与 `mergePairedAst`）：`compiler/src/frontend/blueprint_signature.ts:491-525`、`compiler/src/module/package.ts:547-550`
  - `FC-9`（`.jni` 8 类无修饰符顶层声明 `E0118`）：`compiler/src/verify/syntax_checker.ts:178-209`、`compiler/src/sema/check.ts:210-226`、`compiler/src/check_file.ts:204-224`
  - `FC-10`（变体载荷 `VariantField` `E0105`）：`compiler/src/syntax/core_decl/index.ts:102-122, 158`
  - `FC-11`（`isFieldVisible` `pub` 短路 + 缺键失败关闭）：`compiler/src/verify/decl_check/context.ts:770-791`、`compiler/src/resolve/module_paths.ts:25-44`

### 5.4 G4 提交态实测验证（提交 `67b077a4` 导出副本）

全部门禁均在 `git archive 67b077a4` 的独立导出副本上实测（对比基准 `origin/develop` @ `26794597`）：

1. **`regress.ts` + `--catalog`**：**41 / 41 项全部通过**（总耗时 452.0s，并发执行）；`--catalog` 覆盖校验 **309 / 309 一致**：
   - `E1` `grammar-check`：通过，零漂移（142 条产生式）；
   - `E2` `diag-check`：通过（139 码 / 28 别名 / 24 panic 名）；
   - `E3` `attr-check`：通过（11 属性）；
   - `E26` `builtin-check`：通过（56 类 / 3 错误 / 50 常量 / 352 方法）；
   - `E5` `grammar` 17/17、`E8` `parser` 33/33、`E11` `diagnostics` 22/22（编译器使用名 111）、`E19` `tsc` 0 错误；
   - `E16` `spec_corpus --strict`：**2288 条（run 2259/2259，gap 25，known 4）**；
   - `E23` 参考执行差分：**0（内存）/ 0（类型）健全性缺陷**，已知缺口 0；
   - `E24` 差分模糊（默认种子 1）：**0（内存）/ 0（类型）健全性缺陷**；
   - `E34` 能力缺口门禁：2372 单元，0 次 `capability` 跳过；`E37` 模块级状态守卫：15/15 一致（零新增模块级可变状态）。
2. **`patch_census.py`（`67b077a4` vs `origin/develop`）**：全表合计 `S:51 F:21 T:6 R:301 W:107 K:38 G:9` vs 基准 `S:51 F:21 T:6 R:301 W:107 K:38 G:9`，**全部 7 列净变化均为 0**。
3. **双新种子 Fuzz（`n=3000`，批次号段 `[941491000, 941492000)`，已写入本批次 `fuzz_seeds.json`）**：
   - 种子 `941491000`：变异体 2150（跳过 850），参考执行 288,083 步，R5b 不可达变多 0，接受 376（干净 266 / 未验证 110），**健全性缺陷 0（内存）/ 0（类型）**；
   - 种子 `941491001`：变异体 2167（跳过 833），参考执行 327,312 步，R5b 不可达变多 0，接受 354（干净 259 / 未验证 95），**健全性缺陷 0（内存）/ 0（类型）**。
4. **双遍 `impact_scan`（默认 & `--allow-vnext`，可比文件 5,183，当前树 5,349）**：
   - 默认与 `--allow-vnext` 结果完全一致：**相同 5165；新增拒绝 8；新增接受 0；其他诊断变化 10**；内容不同 1（`E0513-P1/lib/ty.jn`）；
   - 全部 8 条新增拒绝与 10 条其他诊断变化 100% 命中 `impact-predict`（均在只读历史目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/`），**意外变化 0**，`library/` 与 `benchmarks/` 均 **0 新增诊断**，`delegate` 目标 `E0339` **0 命中**。
5. **11 项撤回变异自证（导出副本逐一注入、单测后还原，11/11 全部变红）**：
   - `M1` 读站点跳过 `checkFieldVisible` → `E0519-N1/N3/N6` `0/3` ❌ RED
   - `M2` 写站点跳过 `checkFieldVisible` → `E0519-N14/N16/N19` `0/3` ❌ RED
   - `M3` 构造改 `FV-5(a)`（省略带默认值私有字段也拒）→ `E0519-P3/P11` `0/2` ❌ RED
   - `M4` 模式解构跳过 `checkFieldVisible` → `E0519-N30/N31/N32` `0/3` ❌ RED
   - `M5` `mergePairedAst` 退回以 `.jn` 覆盖 `.jni` → `E0519-P8` `0/1` ❌ RED
   - `M6` `impl` 块赋予跨模块特权（违反 `FV-7`）→ `E0519-N12` `0/1` ❌ RED
   - `M7` 类型集投影跳过 `checkFieldVisible` → `E0519-N38..N41` `0/4` ❌ RED
   - `M8` `ImplDecl` `DelegateClause` 跳过 `checkFieldVisible`（`--allow-vnext`）→ `E0519-N42` `0/1` ❌ RED
   - `M9` 函数类型字段调用跳过 `checkFieldVisible` → `E0519-N35/N37` `0/2` ❌ RED
   - `M10` `checkPrivateInBlueprint` 跳过 `E0118` → `E0118` `1/9` ❌ RED
   - `M11` `parseVariantField` 退回 `parseFieldDecl` → `E0105-N22..N25` `0/4` ❌ RED

### 5.5 测试改写（第 0 步核对 #6）

- **既有语料迁移（1 处，提案 §2.4 预定）**：`compiler/tests/spec_corpus/E0513/E0513-P1/lib/ty.jn` 中 `pub struct W { n: i64 }` 改为 `pub struct W { pub n: i64 }`（该用例测包级孤儿规则，跨包读 `w.n` 非字段可见性反例）。
- **单测计数快照同步（3 处，常规基线更新）**：`compiler/tests/grammar/run_tests.ts`（141→142）、`compiler/tests/parser/run_tests.ts`（141→142）、`compiler/tests/diagnostics/run_tests.ts`（137→139 码、109→111 编译器使用名，另新增 1 组 P-26/D61/D77 `.jni` 直检与 `jenny_test` 单测）。
- 其余 `compiler/tests/**/*.ts` 全部内嵌源码测试在 `E0519`/`E0118` 落地后零变红，无额外测试改写。

### 5.6 提交记录

- `da125cb2`：`docs(tasks): P-26 字段可见性第 0 步设计卡、impact-predict 与探针复现件`
- `7694ee33`（`claude-acceptance`）：第 0 步核对补充
- `67b077a4`：`[agy-code] feat(spec+compiler): P-26 结构体字段可见性落地（E0519 / VariantField / E0114 / E0118）`
- 收尾文档提交（紧随本日志更新后提交，含台账、提案状态、批次 `fuzz_seeds.json`、任务日志与交接单汇总）

### 5.7 没做 / 交接

- `D76`（方法 / 关联函数 / 结构体常量可见性）：按 P-26 `#6` 拆出另案，台账保持开放未改；
- 带 `invariant` 且全 `pub` 字段的警告：按 P-26 `#10` 本切片不加；
- `regress.ts --full` / `--with-cli`：按交接单第 10 条与实施 SOP §5 留由独立验收线执行；
- `D61`、`D77` 台账已推进至 `待验收`（轨迹追加“已修，待验收线关闭”），`P-26` 提案状态已标为“实施完成，自检通过，待独立验收”，由验收线核验后关闭并改写“已验收”。
