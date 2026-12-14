# T-20261208-pre-c99-3-red-majors 任务日志与第 0 步结构设计卡（第 2 版 · 核对返工闭环）

- **任务 ID**：`T-20261208-pre-c99-3-red-majors`（批次 `B-20261208-pre-c99-3-red-majors`）
- **标题**：C99-3 前红牌清零与用户算符闭环单（关闭 🔴 `D404` + 🔴 `D406` + ⚪ `D405` + 🔴 `D396`）
- **交接单**：[`docs/handoff/T-20261208-pre-c99-3-red-majors.md`](../../handoff/T-20261208-pre-c99-3-red-majors.md)
- **工作分支**：`orch/T-20261208-pre-c99-3-red-majors`（对照基准 `develop` `484c2a53`；当前代码基线 `a6331d70`；第 1 版设计卡 `723d294e`）
- **实施方 / 日期**：`agy-code`，2026-12-08
- **状态**：第 0 步结构设计卡已按 `claude-acceptance` 首轮核对意见（R1–R3 与 5 条口径答复）补齐修订，待复核后进入编码

---

## 1. 基线实测复现（`a6331d70`）

四项台账均在基线 `a6331d70` 上 1:1 实测复现（只读命令，未改动源码）：

| 台账 | 严重度 | 复现命令与实测输出 | 精确根因定位（`文件:行号`） |
| :--- | :---: | :--- | :--- |
| [`D404`](../../ledger/compiler.md#d404) | 🔴 Major | `node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW11_temp_field_matrix2/m3.jn --backend=c99 --fn main --sanitize=address,undefined` → `SUMMARY: AddressSanitizer: double-free ... in free`（`ABORTING`） | `compiler/src/backend/c99/emit_expr.ts:231-271`（`consumeValOwnership` 仅清 `tempAliveFlag`，对非 `SharedValue` 的 `NeedsDrop` 活局部未清 `sourceLocalAliveFlag` 与 `sourceLocalGcRootRef`）；同文件 `emit_expr.ts:1100-1104`（`??`）、`:1916-1956`（`?`）、`:1985-1992`（`catch`）亦绕过 `consumeValOwnership` 只查 `tempAliveFlag` |
| [`D406`](../../ledger/compiler.md#d406) | 🔴 Major | `node compiler/src/jenny.ts run .../RW12_user_op_safepoint/q1_user_index.jn --fn main` 与 `q2_user_eq.jn --fn main` → 均报 `violation [GC_AUDIT_MISSED_ROOT] 直接根对象 Node#1 ... 真实持有槽 temp[0].<临时> 未被影子帧或复合根登记` | `compiler/src/backend/lower/gc_roots.ts:468-474` 与 `:976-982`（`BinaryExpr` 显式排除 `==`/`!=` 且漏泛化/复合手写 `Eq`/`Ord`）、`:496-497` 与 `:1021-1029`（`IndexExpr` 未判用户 `@operator("[]")`）、`:535` 与 `:1134-1160`（`AssignStmt` 漏用户 `[]=` 与 `op=`）；同源 `compiler/src/backend/lower/gc_guards.ts:741-749` 与 `:1385-1388`（`hasUserBinaryOperatorInCtx` 同排 `==`/`!=`，`IndexExpr` 漏 `KA`/`KB_Read` 守卫） |
| [`D405`](../../ledger/compiler.md#d405) | ⚪ 能力缺口 | `node compiler/src/jenny.ts run .../RW12_user_op_safepoint/u_eq.jn --backend=c99 --fn main` → `[MONO_METHOD_NOT_FOUND] C99 代码生成内部失败关闭：找不到方法 <main>:Key.eq 的单态化实例` | `compiler/src/backend/lower/mono.ts:1038-1091` / `:1332-1337`（未按 `@operator` 收集入队）与 `:815-842`（`recordDerivedTrait` 遇手写 `impl Eq`/`Ord` 直接 `return` 未入队）；`compiler/src/backend/c99/emit_expr.ts:926-929` / `:1130-1137` / `:1306-1337` / `:1584-1588`（硬编码 `binaryOpMethodName`/`"index"`/`"neg"`、`!=` 未取反、漏 `own self`/`heap` 脱壳/`KA`/`KB` 守卫）；`emit_stmt.ts:483-569`（缺 `[]=` 与复合赋值 `op=`）；`emit_decl.ts:1164`（`ensureEqFn` 漏固有 `@operator("==")`） |
| [`D396`](../../ledger/compiler.md#d396) | 🔴 Major | `node docs/design/archive/v0.2-acceptance-probes/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs . --only=D` → `D04`–`D09` `got=-`（应 `E0513`）；`D11`/`D12`/`D13` `got=-` 且 `jrt run=1 (illtyped 1)`；另实测 `type V = Vec<i64>; impl Eq for V { fn eq(self, other: V) -> bool { return true } }` 基线零诊断放行（直接写 `impl Eq for Vec<i64>` 报单条 `E0513`） | 固有与 trait `impl` 目标未全链路统一展开类型别名：覆盖 `resolve/resolver.ts:214-225,309-323`、`module/package.ts:1359-1386`、`check_file.ts:923-935`、`verify/decl_check/{decl_index,decl_rules,ctfe,bounds}.ts`、`verify/borrow_cfg/build.ts`、`verify/effect_inferencer.ts`、`verify/gc/gc_cycle_graph.ts:1045-1059`、`backend/lower/{index,mono,gc_guards,gc_roots,cleanup}.ts`、`backend/js/{gen,arena_elide}.ts`、`backend/c99/context.ts` |

> **关键现状澄清（`D404`）**：实测排查表明，基线中空 `Vec`（`k3.jn`）未报 ASan 仅因 `free(NULL)` 掩盖，而非 `val` 局部免受影响（非空 `val Vec` 同样二次释放）；`String`（`m7.jn`）未报 ASan 仅因 `consumeValOwnership` 对 `SharedValue` 走了 `retain` + `emitScopeExitDrops` `release` 抵消。真正根因是 `consumeValOwnership` 对非 `SharedValue` 的 `NeedsDrop` 活局部遗漏失活与清根。

---

## 2. 全流水线触点扫描、导入边界与检索口径

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 流水线逐阶段核对下游消费方，**确认不新增任何平行状态表，不新增任何模块级可变状态（`E37` 零新增），严格遵守 `E43` 分层导入方向与 `jrt_tests.ts:1989-1992` 对 `arena_elide.ts` 的导入边界**。

### 2.1 检索目录与关键词/正则（供验收线同口径复核）

- **全仓 `ImplDecl` 消费点检索**：
  - 目录：`compiler/src/`
  - 命令：`grep -rn '"ImplDecl"' compiler/src/`（命中全部 23 个文件，排除生成物 `builtins_ast.gen.ts` 与文法表 `jenny_grammar.spec.ts` / `production_probes.ts` 后全部 20 个源码文件逐一核对并在 §2.2 给出“改”或“不改及理由”）。
- **全仓 `consumeValOwnership` 与 `sourceLocalAliveFlag` 消费点检索**：
  - 目录：`compiler/src/backend/c99/`
  - 命令：`grep -rn 'consumeValOwnership\|sourceLocalAliveFlag' compiler/src/backend/c99/`（命中 47 处调用点，全部核实均为所有权消费位置）。
- **全仓 `opCall` 与 `@operator` 检索**：
  - 目录：`compiler/src/`
  - 命令：`grep -rn 'opCall\|ALLOWED_OPERATORS\|findManualTraitMethod\|recordDerivedTrait' compiler/src/`。
- **全仓 8,557 个 `.jn` / `.jni` 语料影响面检索（`impact_scan` 同口径排除 `docs/design/archive/`、`perf_probes/`、`node_modules/`、`.git/`）**：
  - 正则 1（同文件及配对 `.jni` 别名 + `impl`）：匹配 `^\s*(?:pub\s+|pkg\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?\s*=\s*([^\n]+)` 与 `^\s*impl(?:<[^>]*>)?\s+([^\n{]+)`，提取 `impl` 目标头名求交 → 实测命中 **2** 处，全部在 `docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/cases/r3_04_impl_for_alias.jn`（`type EH = Eq + Hash`，属 `BoundAlias`，保持 `E0343` 不变）。
  - 正则 2（跨文件包内导入别名 + `impl`）：同目录/子包内所有 `.jn`/`.jni` 别名集合与带 `import` 文件的 `impl` 目标头求交 → 实测命中 **0** 处。
  - 正则 3（固有 `impl <内建名义类型>`）：匹配固有 `impl` 目标头落入 `Vec`/`String`/`SlotBuf`/`BumpArena` 等内建集合 → 实测仅命中 `library/builtin/*.jni`、`library/archive/v2.0_std/*`（均在前端语法/属性阶段提前报错，不进入 `decl_check`）、`H38_user_named_slotbuf_reserved.jn`（已有 `E0513`）及 `h05_arena_names_five_dims/acme/mod.jn`（其为 `module arenamod` 内用户结构体 `BumpArena~arenamod`，不命中内建名 `"BumpArena"`）。

### 2.2 逐阶段触点矩阵（全量 `ImplDecl` 消费点逐条给出“改”或“不改及理由”）

| 流水线阶段 | 模块 / 文件 | 涉及台账 | 动作（改 / 不改）与单一真值源定位 |
| :--- | :--- | :---: | :--- |
| **规范与真值源** | `docs/design/specs/reference/03_traits_and_generics.md`（§1.1 第 2 条）<br>`docs/design/specs/reference/15_diagnostics_registry.md`（`E0513`、`E0516`）<br>`compiler/src/diagnostics/registry.gen.ts`（`diag-sync` 生成） | `D396` | **改**：仅按用户 2026-12-08 拍板方案 A1 补明展开口径（本包放行表述限定为“本包用户名义类型（`struct` / `enum` / `error`），按直接写法的现行规则判”，不新增语义）；同步改述 `R15` `E0516` 中“固有 impl 在语法层先报 `E0105`”以与“经类型别名展开为引用构造器时在语义层报 `E0516`”一致；跑 `diag-sync` + `diag-check` 保持 0 漂移 |
| **1. 前端** | `compiler/src/frontend/blueprint_signature.ts`<br>`compiler/src/frontend/ast_printer.ts` / `syntax/core_decl/index.ts` | `D396` | **不改**：`blueprint_signature.ts` 的 `implBlockInfoOf` / `implKeyOf` 已接受 `aliases` 展开；`ast_printer.ts` 与解析器只保留源码表面形态（直接写 `impl i64 {}` / `impl mut []T {}` 维持解析期 `E0105`） |
| **1.5 入口摘要** | `compiler/src/check_file.ts:913-941`（`collectFnSignatures`） | `D396` | **改（R1 ⑤）**：先从 `cores` 收集 `TypeAliasDecl` 映射，对 `ImplDecl` 调 `resolveImplTargetType(it, aliases)` 取展开后的 `ownerTy` 与 `ownerName`，使 `.jnsum` 签名摘要键 `${ownerName}.${m.name}` 与 `isPureViewFn(m, ownerTy)` 均落到真实名义类型 |
| **2. Core / Sema 中立层** | `compiler/src/sema/type_subst.ts`（新增纯函数 `resolveImplTargetType`）<br>`compiler/src/core/operator_attr.ts`（只读复用）<br>`compiler/src/core/safe_scope.ts` | `D396`, `D405` | **改**：在零 `verify/` 依赖且已入 `E43` `LOWER_ALLOWED_SEMA_FILES` 白名单的 `sema/type_subst.ts` 新增唯一入口 `resolveImplTargetType(d, typeAliases)`；`D405` 直接复用既有 `core/operator_attr.ts` `operatorOf` / `traitMemberOf`；`core/safe_scope.ts` 仅按 span 收集 `@safe` 块，与类型别名无关，**不改** |
| **2.2 名字解析** | `compiler/src/resolve/resolver.ts:205-263,309-323`（`collectAssocConsts` 与 `assocConstByKey` 查询） | `D396` | **改（R1 ①）**：将 `collectAssocConsts` 移至 `ImportDecl` 填完 `typeKeys` 后执行，收集 `[...blueprints, file, ...loaded]` 的 `TypeAliasDecl` 映射并调 `resolveImplTargetType`（带模块内/导入 `declKey` 解析与防环）展开固有 `impl` 目标至真实名义 `declKey` 后调用 `addAssocConst`；同步在 `:310` / `:322` 查询 `assocConstByKey` 时对别名头做同一展开，确保 `type A = S; impl A { const K = ... }` 后 `S.K` / `A.K` / `m.S.K` 在表达式位与常量泛型实参位均与 `decl_index`/`ctfe` 同键 |
| **2.5 包与模块层** | `compiler/src/module/package.ts:1353-1390`（`checkOrphanImpls`） | `D396`（连带） | **改**：沿 `pkg.modules` 的 `TypeAliasDecl` 链展开（防环）后再经 `declOwner` 判包属主，堵住 `type LocalAlias = ForeignStruct; impl LocalAlias {}` 与 `impl ForeignTrait for LocalAlias {}` 的跨包孤儿绕过；`package.ts:654-755`（配对 `.jni`/`.jn` 合并与可见性汇总）依赖 `implEntityKey` 与签名核对，不改 |
| **3a. 声明索引与规则** | `compiler/src/verify/decl_check/decl_index.ts:267-395`<br>`compiler/src/verify/decl_check/decl_rules.ts:542-730`<br>`compiler/src/verify/decl_check/ctfe.ts:818-824`<br>`compiler/src/verify/decl_check/bounds.ts:1211-1214`<br>`compiler/src/verify/decl_check.ts:49-107` / `context.ts:163` / `syntax_checker.ts:90` / `bounds_prover.ts:878` | `D396` | **改**：① `decl_index.ts` 将 `ImplDecl` 索引移至 `classifyTypeAliases` 之后并统一调 `resolveImplTargetType`；② `decl_rules.ts` 按方案 A1 精确分流 `E0513` / `E0516` / `E0343` / `E0342` / `E0347` 且顺带展开 `:554` `impl BuiltinTrait for Alias` 与 `:631` 泛型别名缺实参 `E0516`；③ **（R1 ②）** `ctfe.ts:818-824` `checkConstDecls` 的 `ImplDecl` 分支改经 `resolveImplTargetType` 取 `owner`，与 `decl_index.ts` `idx.constDecls` 键完全一致；④ `bounds.ts:1213` `nextSelfType` 改经 `resolveImplTargetType`；⑤ `decl_check.ts`（`checkPackageImplOverlap` 消费已展开的 `idx.implEntities`）、`context.ts:163`（仅遍历方法体）、`syntax_checker.ts:90`（仅检查语法层禁用名与 `ensures`）、`bounds_prover.ts:878`（仅遍历方法体）均不按 `impl.target` 建名义键，**不改** |
| **3b. 借用、效果与 GC 环图** | `compiler/src/verify/borrow_cfg/build.ts:1337-1340,1598-1612,1693-1703`<br>`compiler/src/verify/effect_inferencer.ts:377-399`<br>`compiler/src/verify/gc/gc_cycle_graph.ts:1045-1059` | `D396` | **改**：① `borrow_cfg/build.ts` 与 `effect_inferencer.ts` 均改经 `resolveImplTargetType` 取展开后的真实名义宿主键与 `selfAst`；② **（R1 ④）** `gc_cycle_graph.ts:1048` 改用 `resolveImplTargetType(impl, idx.typeAliases)`（该文件已持 `idx: DeclIndex`），确保 `impl A { ... }` 中 `Self` 与实例可达性分析及 `gc_policy = "forbid"` 扫描均落在真实目标类型 |
| **4a. 共用降级层** | `compiler/src/backend/lower/index.ts:256-261,354-416,517-530`<br>`compiler/src/backend/lower/gc_roots.ts:450-554,976-1030,1134-1160,1396-1425`<br>`compiler/src/backend/lower/gc_guards.ts:741-760,1229-1272,1385-1388,1472-1490,1654-1688`<br>`compiler/src/backend/lower/cleanup.ts:1171-1179`<br>`compiler/src/backend/lower/mono.ts:355-386,664-720,815-842,1038-1091,1321-1365` | `D406`, `D405`, `D396` | **改**：① `gc_roots.ts` 抽出单一判定 `isUserOpExpr` / `isUserOpAssign` / 收窄后的 `typeMayHaveUserEqOrOrd`，`mayHitSafepoint`/`stmtMayHitSafepoint` 与 `walkExpr`/`walkStmt` 同消费；② `gc_guards.ts` 同步补齐 `==`/`!=`（仅可能到达用户 `Eq` 时，不伤指针判等与无字段自动枚举）与 `IndexExpr`（`@operator("[]")`）`KA`/`KB_Read` 守卫；③ `mono.ts` 新增 `operatorFns: ReadonlyMap<string, MonoFnInst>` 与 `resolveAndEnqueueOperator`，覆盖 14 个 `@operator` 串 / 15 种 `(op, arity)`、trait 继承与默认 `@operator`、泛型 `<T: OpTrait>` 实例化及 `recordDerivedTrait("Eq"/"Ord")` 手写实现入队与复合字段递归；④ 5 个文件全部经 `resolveImplTargetType` 展开 `ImplDecl` 别名 |
| **4b. 参考后端 `jrt`** | `compiler/src/backend/js/gen.ts:383-390,869,1628,1728,1980,1992,4673-4681`<br>`compiler/src/backend/js/arena_elide.ts:226-261,347-362,480-489,634-638`<br>`compiler/src/backend/js/run.ts:516` | `D396`, `D406` | **改**：① `gen.ts` `implOwner` / `emitImpl` 经 `resolveImplTargetType(d, this.rawTypeAliases)` 展开，且 `IndexExpr` 消费 `call_arg_read` 守卫；② **（R1 ③ / R2）** `arena_elide.ts` 将 `ImplDecl` 处理挪到 `prepare()` 第二遍并经既有的 `this.expandType`（见 §2.3 导入边界方案）展开宿主登记 `dropHookKeys`/`dropHookBares`/`mutSelfMethods` 与 `selfTy`，遇无法展开到真实名义类型的宿主走失败关闭禁止消除；③ `run.ts:516` 仅用于收集测试入口名，若涉及 trait impl 仅作展示用途，顺查确认不影响运行，**不改** |
| **4c. C99 原生后端** | `compiler/src/backend/c99/context.ts:585-592,686-715`<br>`compiler/src/backend/c99/emit_expr.ts:231-271,590-596,924-930,1100-1138,1306-1338,1581-1589,1909-2005,3550-3580`<br>`compiler/src/backend/c99/emit_stmt.ts:206-243,483-569,1142-1146,1210-1281`<br>`compiler/src/backend/c99/emit_decl.ts:897-905,1164-1174` | `D404`, `D405`, `D396` | **改**：① **D404**：`consumeValOwnership` 唯一入口失活真正拥有的非 `SharedValue` 局部并清 GC 根（不动借用绑定）；`??`/`?`/`catch` 解包统一经 `consumeValOwnership`；`emitBlock` `outerSlot` 在 `MODE == 3` 挂复合根；② **D405**：删除硬编码 `binaryOpMethodName`，经 `MonoProgram.operatorFns` 唯一查表分派全部 14 算符串 / 15 形态 + `!=` 取反 + `impl Ord` + 只读 `self` `op=`，`ensureEqFn` 支持固有 `@operator("==")`；③ **D396**：`context.ts` 经 `resolveImplTargetType` 索引 `blueprintContracts` / `assocBindings` / `constDecls` / `userDropTypes` |

### 2.3 R2 唯一入口落点与 `arena_elide.ts` 导入边界解决方案

经核对 `compiler/src/backend/js/arena_elide.ts:11` 与 `compiler/tests/runtime/jrt_tests.ts:1989-1992`：
- `jrt_tests.ts:1989-1992` 硬性断言 `src/backend/js/arena_elide.ts` **禁止导入 `verify/` 与 `sema/`**（仅允许 `core/`、`frontend/span.ts` 与 `./arena_emit.ts`）；
- `lower_import_guard.ts:56-68`（`E43`）已将 `src/sema/type_subst.ts` 列入 `LOWER_ALLOWED_SEMA_FILES` 白名单，供 `resolve/`、`module/`、`verify/`、`check_file.ts`、`backend/lower/`、`backend/js/gen.ts`、`backend/c99/` 合法导入。

因此采用**回调复用 + 失败关闭兜底**的清晰边界方案（零违规、零复制第二套正式展开实现）：
1. **唯一正式实现落点**：`resolveImplTargetType(d: ImplDecl, typeAliases: ReadonlyMap<string, TypeAliasDecl>): TypeExpr` 置于 `compiler/src/sema/type_subst.ts`（底层调用 `expandAliasWithMap`），由除 `arena_elide.ts` 外的全部 16 个流水线消费点直接调用。
2. **`arena_elide.ts` 零新导入复用同一语义**：
   - `gen.ts:622` 已通过 `this.arenaEmit.preparePolicy(genFiles, this.expandAliasFn)` 将 `expandAliasWithMap(..., this.rawTypeAliases)` 注入到 `arena_elide.ts` 的 `this.expandAlias` 回调中；
   - `arena_elide.ts` **不新增任何导入**，在 `prepare()` 中先扫完所有 `StructDecl`/`EnumDecl`/`ErrorDecl`/`TypeAliasDecl`，再在第二遍扫描 `ImplDecl` 时，对 `it.forType ?? it.target` 调用既有的 `this.expandType(...)`：
     - 在真实 `gen.ts` 路径下，`this.expandType` 第一步即执行注入的 `this.expandAlias`（即 `sema/type_subst.ts` 的 `expandAliasWithMap`，直接共享唯一真值源，支持多级别名、带参泛型别名与防环）；
     - 仅在独立单测传入恒等回调 `(t) => t` 时，`this.expandType` 才回落使用 `arena_elide.ts` 既有的 `aliasesByKey` / `aliasesByBare`（并在 `al.typeParams.length > 0` 时经既有的 `this.substTypeParams` 绑定形参展开）；
     - **失败关闭兜底（FC-19）**：若 `this.expandType(it.forType ?? it.target)` 仍无法归约到已声明的具体 `StructDecl`/`EnumDecl`/`ErrorDecl`（或已知内建名义类型），则含 `drop` 的 `ImplDecl` 置 `this.hasUnresolvedDropImpl = true`，含 `mut self` 方法 `m` 的 `ImplDecl` 将 `m.name` 登记进 `this.unresolvedMutSelfMethods`，保守视作存在未知用户调用 / 析构钩子、绝不消除检查。

---

## 3. 详细结构设计（改什么 / 不改什么）

### 3.1 改什么（四项根本解决 + 经核对确认的同触点连带加固）

#### 项 1 · 🔴 `D404`：C99 所有权消费唯一入口失活源局部（根本解决）

- **唯一定义处**：`compiler/src/backend/c99/emit_expr.ts:231` `consumeValOwnership(ctx, val)`。
- **核心改法**：
  1. 在 `consumeValOwnership(ctx, val)` 中，当 `val.tempAliveFlag === null` 且 `ctx.classifyDrop(t) !== "none"` 且 `sharedValueType(ctx.predIndex, t) !== "yes"`（即 `UniqueMove` / 含用户 `drop` 的非共享拥有类型）且 `val.sourceLocalAliveFlag !== null` 时：
     - **借用绑定不变式（验收线补充 #6）**：只有真正拥有所有权的局部才持有非空 `aliveFlagExpr`（`emitIdentExpr` / `emitSelfExpr` 中 `const_ptr`/`mut_ptr` 借用形参、`isBorrowBinding` 绑定的 `aliveFlagExpr` 均为 `null`，确保只在 `val.sourceLocalAliveFlag !== null` 且非借用绑定时触发失活，绝不误清只读形参或只读 `self`）；
     - 发射 `${val.sourceLocalAliveFlag} = false;`；
     - 调用 `emitGcClearRootRef(ctx, val.sourceLocalGcRootRef, "\"consume_local\"")`（在 `MODE == 3` 下同步清零直接影子槽或摘除局部复合根；对 `emitReturnStmt`，下一句即写入 `__ret_` 并立刻挂载 `returnTransitRoot`，中间零安全点）。
  2. 移除 `emit_stmt.ts:1144`（`for own`）已与 `consumeValOwnership` 重复的 `sourceLocalAliveFlag = false`。
  3. **同触点连带加固（已获核对线按 SOP §4.3 确认）**：
     - `emit_expr.ts:1100-1104`（`??` 左侧 `some` 解包）、`:1916-1956`（`?` 的 `Ok`/`Some`/`Err` 解包）、`:1985-2003`（`catch` 的 `Ok` 解包）统一构造内部 `EmittedVal`（透传 `tempAliveFlag` / `tempCompRoot*` / `tempShadowSlotIdx` / `sourceLocalAliveFlag` / `sourceLocalGcRootRef`）并走 `consumeValOwnership`，杜绝 `return opt ?? v`、`return r?`、`return r catch e { ... }` 在局部 `Vec<T>` / `String` 上二次释放；
     - `emit_stmt.ts:212-225`（`emitBlock` 跨作用域 `outerSlot`）在 `MODE == 3 && typeMayContainStrongGc(ctx, tv.ty)` 时镜像 `ownTempVal` 挂接复合根并填入 `tempCompRootAliveFlag` / `tempCompRootAccessExpr`；
     - `emit_expr.ts:592-594`（`ToHeapDyn` `heap T → heap dyn`）失活 `sourceLocalAliveFlag` 时同步调 `emitGcClearRootRef`。
- **修法性质**：**根本解决**（规则回到 `consumeValOwnership` 唯一入口，全语言 40+ 所有权消费点一次收敛）。

#### 项 2 · 🔴 `D406`：共用 GC 降级层用户算符安全点与守卫唯一判定（根本解决）

- **唯一定义处**：`compiler/src/backend/lower/gc_roots.ts` 内 `isUserOpExpr` / `isUserOpAssign` / 精确收窄后的 `typeMayHaveUserEqOrOrd`，以及 `compiler/src/backend/lower/gc_guards.ts` 内 `hasUserBinaryOperatorInCtx` / `hasUserIndexOperatorInCtx`。
- **核心改法**：
  1. **精确收窄 `typeMayHaveUserEqOrOrd(ty, op, seen)`（采纳验收线补充 #7 建议）**：
     - 在 `lowerModuleGc`（`gc_roots.ts` 与 `gc_guards.ts` 共享输入）预建只读集合 `userEqTypes: ReadonlySet<string>`（存在显式 `impl Eq for T` 或任意 `@operator("==")` 的宿主唯一名，经 `resolveImplTargetType` 展开别名）与 `userOrdTypes: ReadonlySet<string>`（存在显式 `impl Ord for T` 的宿主唯一名）；
     - `typeMayHaveUserEqOrOrd(ty, isOrd, seen)` 仅当 **Eq/Ord 解析可能到达用户代码** 时返回 `true`：
       1) 标量/`str`/`literal`/`String`/`TypeRef`（除 `heap` 外，因 `gc`/`handle`/`arena` 判等按指针身份不调用户代码）→ `false`；
       2) `TypeName`（经 `input.typeAliases` 展开，带 `seen` 防环）：
          - 泛型形参（`allTps`）或 `"Self"` → `true`（实例化后可能落入用户实现）；
          - 若 `isOrd` 为真且 `userOrdTypes.has(n)` → `true`；若 `!isOrd` 且 `userEqTypes.has(n)` → `true`；
          - 否则若 `n` 为用户 `struct` 或 `enum`（走自动合成 `Eq`）：递归检查其全部字段 / 全部变体载荷字段（代入实参）是否存在满足 `typeMayHaveUserEqOrOrd` 的成员——**无字段枚举（如 `enum Color { Red, Blue }`）与纯标量/纯内建字段结构体返回 `false`**，避免无谓新增安全点与 `KA`/`KB` 守卫！
       3) `TypeNullable` / `TypeArray` / `TypeSlice` / `TypeTuple` / `Range` / `RangeInclusive` / `SlotPut` → 递归检查子类型。
  2. 抽出单一 `isUserOpExpr(e)`（同时被 `mayHitSafepoint` 与 `walkExpr` 消费，消除两处重复代码）：
     - `BinaryExpr`：若 `e.inst?.opCall !== undefined` → `true`；若 `e.op ∈ {==, !=}` → `typeMayHaveUserEqOrOrd(e.left, false) || typeMayHaveUserEqOrOrd(e.right, false)`；若 `e.op ∈ {<, <=, >, >=}` → `typeMayHaveUserEqOrOrd(e.left, true) || typeMayHaveUserEqOrOrd(e.right, true)`；若 `e.op` 为算术/位/移位算符 → `isUserOpHost(e.left)`；
     - `UnaryExpr`（`e.op !== "*"`）：`e.inst?.opCall !== undefined || isUserOpHost(e.operand)`；
     - `IndexExpr`（非区间切片）：`e.inst?.opCall !== undefined || isUserOpHost(e.target)`。
  3. 抽出单一 `isUserOpAssign(s)`（同时被 `stmtMayHitSafepoint` 与 `walkStmt` 消费）：
     - `s.inst?.opCall !== undefined`；或 `s.op === "="` 且 `s.target.path` 末段为 `index` 且容器宿主满足 `isUserOpHost`；或 `s.op !== "="`（`+=` 等复合赋值）且目标类型满足 `isUserOpHost`。
  4. `walkExpr` 对 `IndexExpr` 命中 `isUserOpExpr` 时登记 `safepoints.push({ reason: "user_op", ... })`，将 `isUserOp` 并入 `targetLaterSp`/`indexLaterSp` 并为非具名 `e.index` 调 `ensureTempRoot`；`walkStmt` 对 `AssignStmt` 命中 `isUserOpAssign` 时登记 `user_op` 安全点并将其并入 `valLaterSp` 与 `laterSegSp`。
  5. **同触点连带加固（已获核对线按 SOP §4.3 确认）**：`gc_guards.ts` 的 `hasUserBinaryOperatorInCtx` 与 `typeMayHaveUserEqOrOrd` 对齐（`==`/`!=` 仅在可能到达用户 `Eq` 时发射 `call_arg_read` 守卫，且不剥 `gc`/`handle`/`arena` 防误伤指针身份判等），并补充 `IndexExpr` 的 `hasUserIndexOperatorInCtx` `call_arg_read` 守卫（`gen.ts:4673` 与 `c99/emit_expr.ts` 同步消费）。
- **修法性质**：**根本解决**（判定收口于共用降级层单一真值源，精确区分自动合成与用户代码，消除 `mayHitSafepoint`/`walkExpr`/`gc_guards` 三处分叉）。

#### 项 3 · ⚪ `D405`：单态化与 C99 后端用户 `@operator` 全集闭环（根本解决）

- **唯一定义处**：`compiler/src/backend/lower/mono.ts`（`MonoProgram.operatorFns` + `resolveAndEnqueueOperator`）与 `compiler/src/backend/c99/emit_expr.ts`（`findMonoOperator` + `emitUserOperatorCall` + `emitArgGcGuards`）。
- **已获核对线确认的算符口径（补充 #4）**：
  - 以 `R03 §1.2` 第 3 条与 `ALLOWED_OPERATORS`（`type_utils.ts:81-83`）为准，覆盖全部 **14 个 `@operator` 白名单字符串 / 15 种 `(op, arity)`**：二元 `+ - * / % & | ^ << >>`、`==`、`[]`、`[]=`、一元 `-`、`~`；
  - `!=` 按 `!(a == b)` 脱糖；`< <= > >=` 经 `impl Ord.cmp` 驱动；
  - 复合赋值 `+= -= *= /= %=` 仅对默认只读 `self` 的二元 `@operator` 脱糖（`own self` 的 `op=` 已由检查器报 `E0211`，C99 不另开路径）。
- **核心改法**：
  1. **`mono.ts` 算符收集与索引**：
     - 复用 `core/operator_attr.ts` 的 `operatorOf` / `traitMemberOf`（兼容固有 `impl`、trait `impl` 省略重写 `@operator`、trait 默认 `@operator`、配对 `.jni` 蓝图桩 `@operator`）；
     - 新增 `MonoProgram.operatorFns: ReadonlyMap<string, MonoFnInst>`（键 `${concreteSelfKey}|${lop}|${arity}`，`!=` 归一 `==`）；
     - 在 `scanExpr`（`UnaryExpr`/`BinaryExpr`/`IndexExpr`）与 `scanStmt`（`AssignStmt` `[]=` 与 `op=`）统一调用 `resolveAndEnqueueOperator`（既看 `inst?.opCall`，也对泛型 `<T: OpTrait>` 实例化后的具体类型生效）；
     - 修正 `recordDerivedTrait("Eq"/"Ord", concreteType)`：存在手写 `impl Eq` / `@operator("==")` / `impl Ord` 时将其 `FnDecl` 入队单态化；走自动合成时递归对其字段/变体载荷/数组/切片/元组/可空/`SlotPut` 元素调用 `recordDerivedTrait`。
  2. **C99 后端算符代码生成**：
     - 删除硬编码的 `binaryOpMethodName`（`emit_expr.ts:1306-1322`），新增唯一入口 `tryFindMonoOperator` / `findMonoOperator(ctx, recvTy, op, arity, span)`（查 `ctx.mono.operatorFns`，缺失直接抛 `MONO_OPERATOR_NOT_FOUND` 失败关闭）；
     - `emitUserOperatorCall`：① `heap T` 接收者自动解引用一层；② 经共用 `emitArgGcGuards` 消费所有操作数上的 `call_arg_read`/`call_arg_mut` 守卫（复用 `emittedExprVals`，零重复求值）；③ 按目标方法真实形参模态 `[selfParam.mode, ...argParams.mode]` 调用 `emitMonoFnCall`，支持 `self`/`mut self`/`own self`/`own rhs`；
     - `emitBinaryExpr` 对 `e.op === "!="` 命中用户 `@operator("==")` 时取反 `(!(${res.expr}))`；
     - `emit_stmt.ts` `emitAssignStmt` 支持 `[]=`（仅解析 `path.slice(0, -1)` 宿主指针，含 `rcheck`/`PlaceCall`/`gc KB write_checkpoint`，调用后释放守卫）与只读 `self` 复合赋值 `op=`（单次求值左值 → 调用 `@operator(baseOp)` → 写新值 → 刷 GC 覆盖影子槽 → 释放守卫 → 析构旧值）；
     - `emit_decl.ts` `ensureEqFn` 在 `findManualTraitMethod("Eq", "eq", ty)` 未命中时回查 `tryFindMonoOperator(ctx, ty, "==", 2)`。
- **修法性质**：**根本解决**（消除方法名硬编码与双轨查找，单态化产表、C99 唯一查表消费）。

#### 项 4 · 🔴 `D396`：固有 `impl` 目标按方案 A1 展开类型别名全链路收敛（根本解决）

- **唯一定义处**：`compiler/src/sema/type_subst.ts` 新增 `resolveImplTargetType(d, typeAliases)`（以及 `arena_elide.ts` 通过 `gen.ts:622` 注入的同一 `expandAliasFn` 回调消费，见 §2.3）。
- **核心改法**：
  1. **规范与真值源（遵守验收线补充 #8 限制）**：
     - `docs/design/specs/reference/03_traits_and_generics.md` §1.1 第 2 条与 `docs/design/specs/reference/15_diagnostics_registry.md` `E0513` 仅补方案 A1 展开口径（本包放行表述写为“**本包用户名义类型（`struct` / `enum` / `error`），按直接写法的现行规则判**”，不借此新增语义）；
     - 同步改述 `R15` `E0516` 条目中“固有 impl 在语法层先报 `E0105`”的说法，明确直接写出在语法层报 `E0105`、经类型别名展开为引用构造器时在语义层报 `E0516`，保持 `R03` 与 `R15` 两卷一致；
     - 运行 `diag-sync` + `diag-check` 保持零漂移。
  2. **检查器前端到语义全收敛**：
     - `resolve/resolver.ts:205-263,309-323`（R1 ①）：`collectAssocConsts` 移至 `ImportDecl` 之后，按别名展开到真实名义 `declKey` 登记 `assocConstByKey`，查询侧 `:310`/`:322` 同展开；
     - `decl_index.ts:267-395`：`ImplDecl` 索引移至 `classifyTypeAliases` 之后并统一调 `resolveImplTargetType`；
     - `decl_rules.ts:542-730`：
       - 固有 `impl`（`d.forType === null`）零重叠分类表：① 裸 `impl` 形参 → `E0516`；② `typeSets`/`boundAliases`/`traits` → 维持 `E0343` 不叠 `E0513`；③ `expanded = resolveImplTargetType(...)`：`TypeRef` → 仅 `E0516`；未展开的 `typeAliases` → 循环别名维持 `E0342` / 泛型别名缺实参在 `:631` 报 `E0516`；内建名义与原语（`NOMINAL_BUILTIN_TYPES`/`BUILTIN_HOSTS`/`void`/`never`/`@builtin`）→ 仅 `E0513`；本包用户 `struct`/`enum`/`error` → 放行（跨包由 `package.ts` 判）；未声明名 → 维持 `E0347` 不叠 `E0513`；非名义类型（切片/数组/元组/可空/结果/函数/`dyn`）→ 仅 `E0513` 并置 `emittedInherentOrphan = true` 抑制 `:627` 对 `TypeDyn`/`TypeResult` 叠报 `E0516`；
       - `selfT`、`ownerName`、`ownerDecl`（`E0218`）、`ownerStruct`（字段/方法重名 `E0317`、`delegate`）统一取 `expanded`；
       - **连带加固（已获核对线确认，补充 #5）**：`:554` `impl BuiltinTrait for Alias` 同步对 `d.forType` 展开别名报 `E0513`（实测 `type V = Vec<i64>; impl Eq for V { fn eq(self, other: V) -> bool { return true } }` 报单条 `E0513`、无 `E0511` 叠报；空块 `impl Eq for V {}` 与直接写 `impl Eq for Vec<i64> {}` 口径一致并在语料中写清精确报码集合）；
     - `ctfe.ts:818-824`（R1 ②）：`checkConstDecls` 的 `ImplDecl` 分支改经 `resolveImplTargetType` 取 `owner`；
     - `bounds.ts:1211-1214`：`nextSelfType` 改经 `resolveImplTargetType`；
     - `module/package.ts:1353-1390`：`checkOrphanImpls` 沿 `pkg.modules` 的 `TypeAliasDecl` 链展开（防环）后再判包属主；
     - `check_file.ts:913-941`（R1 ⑤）：`collectFnSignatures` 经 `resolveImplTargetType` 取真实名义类型名与 `ownerTy`；
     - `verify/borrow_cfg/build.ts`、`verify/effect_inferencer.ts`、`verify/gc/gc_cycle_graph.ts:1045-1059`（R1 ④）全部经 `resolveImplTargetType` 展开宿主。
  3. **降级层与双后端全收敛**：
     - `backend/lower/{index,mono,gc_guards,gc_roots,cleanup}.ts`、`backend/js/gen.ts`、`backend/c99/context.ts` 全部经 `resolveImplTargetType` 展开宿主；
     - `backend/js/arena_elide.ts:226-261`（R1 ③ / R2）：在 `prepare()` 第二遍对 `ImplDecl` 调 `this.expandType`（复用 `gen.ts:622` 注入的 `expandAliasFn`）登记 `dropHookKeys`/`dropHookBares`/`mutSelfMethods` 与 `analyzeFn` 的 `selfTy`，遇无法展开的宿主按 FC-19 失败关闭禁止消除。
- **修法性质**：**根本解决**（单一真值源 `resolveImplTargetType` + `arena_elide` 回调复用，全流水线 17 处消费点同源收敛）。

### 3.2 明确不改什么

- 不新建 `c99_diff.ts`（`E50`），不回填 L2 性能基准数据（归后续 `C99-3`）；
- 不处理范围外其他开放 Minor / 结构债（`D394`/`D395`/`D399`/`D400`/`D401` 等）；
- 不修改 `runtime/c99/` 纯 C 源码（四项均在编译器 TS 侧与规范说明内闭合）；
- 不修改全局 `docs/tests/fuzz_seeds.json`（仅在实施阶段新建/追加本批次 `docs/orchestrator/batches/B-20261208-pre-c99-3-red-majors/fuzz_seeds.json`）；
- 不改变直接写 `impl i64 {}` / `impl mut []T {}` 的解析期 `E0105` 行为；
- 不改变 `blueprint_signature.ts`、`ast_printer.ts`、`core/safe_scope.ts`、`syntax_checker.ts`、`bounds_prover.ts`、`decl_check.ts`、`backend/js/run.ts`（均已在 §2.2 逐条核实与本单无关或已覆盖）。

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点，共 21 条）

> G4 实施自检时逐号回填精确 `文件:行号`；任何一条未落实不得交验。

| 编号 | 归属 | AST 消费点 / 规则 | 失败关闭动作与不变式 |
| :--- | :---: | :--- | :--- |
| **FC-1** | `D404` | `consumeValOwnership`（`emit_expr.ts`）消费全部 40+ 所有权转移点 | 仅对真正拥有所有权的局部（`tempAliveFlag === null ∧ classifyDrop(t) !== "none" ∧ sharedValueType(t) !== "yes" ∧ sourceLocalAliveFlag !== null`；`const_ptr`/`mut_ptr` 与 `isBorrowBinding` 借用绑定的 `aliveFlagExpr` 恒为 `null`）发射 `${sourceLocalAliveFlag} = false;` 与 `emitGcClearRootRef`；`SharedValue` 仍走 `retain`/`clone` 保持原局部存活，零双重释放、零误清只读形参/只读 `self` |
| **FC-2** | `D404` | `BinaryExpr("??")`、`PropagateExpr`、`CatchExpr` 解包局部 `T?` / `T ! E` 消费点 | 禁止只检查 `tempAliveFlag !== null` 绕过 `consumeValOwnership`；`Some`/`Ok` 解包一律经 `consumeValOwnership` 传递内部所有权，`PropagateExpr` `Err` 提前返回必失活 `sourceLocalAliveFlag` |
| **FC-3** | `D404` | `emitBlock` 尾表达式跨作用域 `outerSlot`（`emit_stmt.ts`）与 `emitReturnStmt` `returnTransitRoot` | `emitReturnStmt` 在 `consumeValOwnership` 与挂载 `returnTransitRoot` 之间零安全点；`emitBlock` 分配的 `outerSlot` 在 `MODE == 3 && typeMayContainStrongGc` 时必挂载复合根并透传 `tempCompRoot*`，防止块出口析构钩子触发 GC 时漏根 |
| **FC-4** | `D404` | `ToHeapDyn`（`emit_expr.ts`）`heap T → heap dyn` 消费点 | 失活 `sourceLocalAliveFlag` 时同步 `emitGcClearRootRef`，不遗留悬空 GC 根 |
| **FC-5** | `D406` | `gc_roots.ts` `BinaryExpr`（`mayHitSafepoint` 与 `walkExpr` 共享 `isUserOpExpr` + 精确 `typeMayHaveUserEqOrOrd`） | 去掉 `e.op !== "==" && e.op !== "!="` 排除；对 `==`/`!=`/`<`/`<=`/`>`/`>=` 检查 `e.left` 与 `e.right` 的 `typeMayHaveUserEqOrOrd`（仅当手写 `impl Eq`/`impl Ord`/`@operator("==")`、字段递归含上述情形、泛型形参或 `Self` 时返 `true`；标量/`String`/`gc`/`handle`/`arena` 指针判等与无字段自动合成 `Eq` 枚举返 `false`）；算术/位/移位算符按 `e.inst?.opCall !== undefined \|\| isUserOpHost(e.left)` 判 |
| **FC-6** | `D406` | `gc_roots.ts` `UnaryExpr`（`-`/`~`）与 `IndexExpr`（`@operator("[]")`）消费点 | `IndexExpr` 命中 `isUserOpExpr` 时，`mayHitSafepoint` 返回 `true`，`walkExpr` 必登记 `safepoints(user_op)`、把 `isUserOp` 并入 `targetLaterSp`/`indexLaterSp` 并对非具名 `e.index` 调 `ensureTempRoot`；`UnaryExpr` 同用 `isUserOpExpr` |
| **FC-7** | `D406` | `gc_roots.ts` `AssignStmt`（`@operator("[]=")` 与 `+= -= *= /= %=` 复合赋值）消费点 | `stmtMayHitSafepoint` 与 `walkStmt` 共享 `isUserOpAssign`，覆盖 `[]=`、`op=`、`PlaceCall`、`index` 子式与局部用户 `drop` 覆盖，确保 `valLaterSp`/`laterSegSp` 准确传播且登记 `user_op` 安全点 |
| **FC-8** | `D406` | `gc_guards.ts` `BinaryExpr` / `IndexExpr` 与 `gen.ts` / `c99` 守卫消费闭环 | `hasUserBinaryOperatorInCtx` 与精确 `typeMayHaveUserEqOrOrd` 同口径（不伤指针身份判等与无字段自动枚举）；`IndexExpr` 用户 `@operator("[]")` 发射 `call_arg_read` 守卫；`gen.ts` 与 `c99/emit_expr.ts` 均消费该守卫，`verifyShadowPlanClosure` 确认零未消费、零重复 `emitExpr` |
| **FC-9** | `D405` | `mono.ts` 算符收集（`UnaryExpr`、`BinaryExpr`、`IndexExpr`、`AssignStmt`） | 复用 `core/operator_attr.ts` `operatorOf` / `traitMemberOf`，覆盖全部 14 个 `@operator` 白名单字符串（15 种 `(op, arity)`）+ `!=`→`==` + `impl Eq`/`impl Ord` + 只读 `self` 复合赋值 `op=`，兼容固有 `impl`、trait `impl`、trait 默认 `@operator`、泛型 `<T: OpTrait>` 实例化、跨模块导入类型 |
| **FC-10** | `D405` | `mono.ts` `recordDerivedTrait("Eq" / "Ord")` | 遇手写 `impl Eq`/`@operator("==")`/`impl Ord` 时必入队单态化（绝不静默 `return` 丢弃）；自动合成时递归入队复合字段/元素的手写 `Eq`/`Ord` |
| **FC-11** | `D405` | C99 `findMonoOperator`（删除 `binaryOpMethodName` 硬编码） | 一元/二元/下标读/下标写/复合赋值与 `ensureEqFn` 统一按 `(concreteSelfKey, lop, arity)` 查 `ctx.mono.operatorFns`；找不到时抛 `C99CodegenError("MONO_OPERATOR_NOT_FOUND", ...)` 失败关闭，绝不猜方法名或滑进标量路径 |
| **FC-12** | `D405` | C99 `emitUserOperatorCall` 语义完整度 | `e.op === "!="` 必对 `@operator("==")` 返回值取反 `!(...)`；`heap T` 接收者自动解引用一层；按目标方法声明真实形参模态传递 `self`/`mut self`/`own self`/`own arg`；经共用 `emitArgGcGuards` 激活 `KA`/`KB` 守卫 |
| **FC-13** | `D405` | C99 `emitAssignStmt`（`[]=` 与只读 `self` 复合赋值 `op=`） | `[]=` 仅解析 `path.slice(0, -1)` 宿主指针并触发 `rcheck` / `PlaceCall` / `gc KB write_checkpoint`，调用后释放 `PlaceCall` 守卫；`op=` 单次求值左值地址，调用 `@operator(baseOp)` 后先写新值、刷 GC 影子槽、释放守卫再析构旧值；对非标量且无用户算符的 `op=` 抛 `C99CodegenError` 失败关闭 |
| **FC-14** | `D396` | 单一入口 `resolveImplTargetType`（`sema/type_subst.ts`）与 `arena_elide.ts` 回调复用边界（R2） | `resolve/`、`module/`、`verify/`、`check_file.ts`、`backend/lower/`、`backend/js/gen.ts`、`backend/c99/` 全部 16 处 `ImplDecl` 消费点统一调用 `sema/type_subst.ts` `resolveImplTargetType`（底层 `expandAliasWithMap`，带 `seen` 防环）；`backend/js/arena_elide.ts` 严守 `jrt_tests.ts:1989-1992` 零 `sema/` / `verify/` 导入边界，生产路径只经 `gen.ts:622` 注入的 `expandAliasFn` 回调（`this.expandType`）；单测恒等回调时复用文件内既有 `aliasesByKey` / `aliasesByBare` 别名表，且仍受 FC-19 失败关闭兜底 |
| **FC-15** | `D396` | `decl_rules.ts` 固有 `impl` 别名展开诊断矩阵（零叠报、零漏报） | 本包用户 `struct`/`enum`/`error` 按直接写法现行规则放行；引用构造器（`TypeRef`）仅报 `E0516`；内建名义类型/原语/切片/元组/数组/可空/结果/函数/`dyn` 仅报 `E0513`（对 `TypeDyn`/`TypeResult` 抑制叠报 `E0516`）；`TypeSetAlias`/`BoundAlias`/`Trait` 维持 `E0343` 不叠 `E0513`；循环别名维持 `E0342` 不叠 `E0513`；泛型别名缺实参报 `E0516`；直接写 `impl i64 {}` / `impl mut []T {}` 维持解析期 `E0105` |
| **FC-16** | `D396` | `module/package.ts` `checkOrphanImpls` 与 `decl_rules.ts:554` | `checkOrphanImpls` 沿跨模块 `TypeAliasDecl` 链展开（防环）后再判包属主，外包名义类型别名固有 `impl` 与外包 `impl Trait for LocalAlias` 均报 `E0513`；`impl BuiltinTrait for Alias`（如 `type V = Vec<i64>; impl Eq for V { fn eq... }`）同展开报单条 `E0513`、不叠 `E0511` |
| **FC-17** | `D396` | `impl Alias` 与 `impl S` 成员/算符/`drop`/`Eq`/字段重名一致性 | `impl A` 与 `impl S` 同名方法或同算符报 `E0317`；`impl A` 成员与 `S` 字段重名报 `E0317`；`type BoxI = Box<i64>; impl BoxI { fn drop... }` 报 `E0517`；`type E = MyErr; impl E { fn format... }` 报 `E0218`；`impl A { @operator("==") ... }` 与 `impl Eq for S` 报 `E0317` |
| **FC-18** | `D396` | 规范与生成物同步（补充 #8） | `R03 §1.1` 第 2 条与 `R15` `E0513` 仅补方案 A1 展开口径（本包名义类型列 `struct / enum / error`，按直接写法现行规则判）；同步改述 `R15` `E0516` 以与“经别名展开为引用构造器在语义层报 `E0516`”一致；运行 `diag-sync`，`diag-check` / `grammar-check` / `attr-check` / `builtin-check` 全 0 漂移 |
| **FC-19** | `D396` | `backend/js/arena_elide.ts` `ImplDecl` 展开与失败关闭（R1 ③ / R3） | `prepare()` 第二遍经 `this.expandType` 展开 `ImplDecl` 宿主后再登记 `dropHookKeys`/`dropHookBares`/`mutSelfMethods` 与 `analyzeFn` 的 `selfTy`；若宿主无法展开到真实名义类型（返回 `null`、非 `TypeName`、仍命中未展开别名或未解析到声明/内建类型），含 `drop` 置 `hasUnresolvedDropImpl = true`（`mayHaveUserDropHook` 恒返 `true`）、含 `mut self` 将方法名入 `unresolvedMutSelfMethods`（`isTargetMethodMutSelf` 恒返 `true`），一律保守按“存在未知用户调用 / 析构钩子”处理，**严禁消除 Arena 检查** |
| **FC-20** | `D396` | 关联常量三端同源键（R1 ①② / R3：`resolver.ts` ↔ `decl_index.ts` ↔ `ctfe.ts`） | `resolve/resolver.ts`（`collectAssocConsts` 与 `:310`/`:322` 查询）、`verify/decl_check/decl_index.ts`（`idx.constDecls`）、`verify/decl_check/ctfe.ts`（`checkConstDecls`）三处全部按 `resolveImplTargetType` 展开别名后的真实名义键索引，杜绝 `type A = S; impl A { const K = ... }` 后 `S.K` / `A.K` / `m.S.K` 在表达式位或常量泛型位键错位 |
| **FC-21** | `D396` | `verify/gc/gc_cycle_graph.ts` 与 `check_file.ts` 同源展开（R1 ④⑤） | `gc_cycle_graph.ts:1048` 经 `resolveImplTargetType(impl, idx.typeAliases)` 取 `selfTy`（防 `gc_policy = "forbid"` 或环分析漏扫经别名写的 `impl` 体内 `Self`）；`check_file.ts:924` `collectFnSignatures` 经 `resolveImplTargetType` 取真实名义类型名与 `ownerTy`（防 `.jnsum` 摘要键漂移） |

---

## 5. 探针维度、验证计划与新种子规划

### 5.1 回归锁与探针矩阵（G2 先红 → G3 实现 → G4 提交态自检）

1. **`D404`（`compiler/tests/c99/domains_modules_tests.ts` 或 `core_tests.ts`，由 `E49` 驱动）**：
   - 正交矩阵：`{var, val}` × `{Vec<i64>, Vec<gc Node>, String, 含 Vec 结构体, heap Node, 带 user drop 结构体}` × `{直接 return v, if/match 分支尾 return v, return v (NullableWrap/ResultLift), return opt ?? v, return r?}`；
   - **只读形参 / 只读 `self` 回归（补充 #6）**：只读形参 `fn f(s: String, g: gc Node, p: Pair) -> (String, gc Node, Pair)` 与只读 `self` 方法经 `return` / 结构体构造消费点流出，断言不会误清借用标记、不漏释放且 `live_allocs == 0`；
   - 复跑 `RW11_temp_field_matrix2/{m3,k2,k4,n10_index_temp}`；
   - 全部在 Linux `--sanitize=address,undefined` + `JENNY_RT_AUDIT_ALLOC=1` 下断言 `live_allocs == 0`、0 ASan/UBSan 报错。
2. **`D406`（`compiler/tests/lower/gc_lower_tests.ts`，由 `E44` 驱动）**：
   - 新增计划层回归锁，覆盖 `q1_user_index`（`@operator("[]")`）、`q2_user_eq`（`@operator("==")`）、`!=`、复合 `Key? == k2`、含 `Key` 字段的自动合成 `Outer == Outer`、用户 `@operator("[]=")` 与 `+=` 复合赋值，断言匿名临时 `mk(i)` 写入 `tempRootByExpr` 且 `safepoints` 含对应 `user_op`；
   - **收窄精度锁（补充 #7）**：新增“无字段枚举 `enum Color { Red, Blue }; mk(i).id >= 0 && c1 == c2` 与指针身份 `gc == gc` 不新增临时根（`tempRootByExpr` 计数为 `0`）”计划锁；若 `E44`/`E48`/`E49` 既有快照/计数断言因精确收窄而变化，提交前逐条记入任务日志作为预测内变化；
   - 复跑 `RW12_user_op_safepoint/{q1_user_index,q2_user_eq}` 在 `jrt` 默认档与 `--gc-audit=stress` 档 0 漏根。
3. **`D405`（`compiler/tests/c99/domains_modules_tests.ts`，由 `E49` 驱动）**：
   - 覆盖全部 **14 个 `@operator` 白名单字符串（15 种形态）**：二元 `+ - * / % & | ^ << >>`、`==`（及 `!=` 取反）、`[]`、`[]=`、一元 `-`、`~`，采用自定义任意方法名（如 `plus`/`at`/`put`/`same`/`inv`）；
   - 覆盖 `impl Ord`（`< <= > >=`）、只读 `self` 复合赋值（`+= -= *= /= %=`）、`own self` / `own rhs` / `mut self`、`heap T` 接收者自动脱壳、trait `impl`（省略重复 `@operator`）与 trait 默认 `@operator`、泛型结构体 `impl<T>` 与泛型函数 `<T: OpTrait>` 实例化、跨模块导入类型、外层结构体自动 `Eq` 含 `@operator("==")` 字段；
   - 覆盖 `RW12_user_op_safepoint/{u_eq,q1_user_index,q2_user_eq}` 在 C99 默认档、`--gc-audit=stress` 与 `--sanitize=address,undefined` 下 `jrt ↔ C99` 双侧对拍与 `live_allocs == 0`。
4. **`D396`（`compiler/tests/spec_corpus/E0513/` 独立单文件分支语料 + `jrt_tests` / `E49` 双侧对拍）**：
   - 反例单文件（一分支一文件，防撤回变异漏测）：`type V = Vec<i64>; impl V`（`E0513`）、`type V = Vec<i64>; impl Eq for V { fn eq... }`（仅 `E0513`，无 `E0511` 叠报，补充 #5）、`type BA = BumpArena; impl BA`（`E0513`）、`type I = i64; impl I`（`E0513`）、`type Sx = str; impl Sx`（`E0513`）、`type SL = []i64; impl SL`（`E0513`）、`type MS = mut []i64; impl MS`（`E0513`）、`type Tup = (i64, i64); impl Tup`（`E0513`）、`type Arr = [2]i64; impl Arr`（`E0513`）、`type Opt = i64?; impl Opt`（`E0513`）、`type FnT = fn(i64) -> i64; impl FnT`（`E0513`）、`type DynT = dyn Tr; impl DynT`（仅 `E0513`，无 `E0516` 叠报）、跨包 `type ForeignA = ext.S; impl ForeignA`（`E0513`）；
   - 反例 `E0516`：`type H = heap S; impl H`（`E0516`）、`type G<T> = Box<T>; impl G`（`E0516`）；
   - 反例 `E0317`：`type A = S; impl A { fn n... } impl S { fn n... }`（重叠报 `E0317`）、`impl A { fn field_name... }`（字段重名报 `E0317`）；
   - 正例（`check` 零诊断 + `jrt` 与 C99 双侧运行）：
     - `type A = S; impl A { fn n(self) -> i64 }`、多级别名 `type A1 = S; type A2 = A1; impl A2`、泛型别名 `type BoxA<T> = Box<T>; impl<T> BoxA<T>`、带 `@operator` 的别名 `impl`；
     - **关联常量 + `drop` 钩子端到端用例（R3）**：`type A = S; impl A { pub const K: i64 = 4; pub fn drop(own self) { ... } }`，以 `S.K` 访问（覆盖表达式位与定长数组长度 `[S.K]i64` 常量泛型位），并在 `jrt` 默认档与 C99 实测触发 `drop` 钩子（断言副作用计数 `== 1`）；
     - **`mut self` / `drop` 与 Arena 检查消除交互用例（R3）**：`type A = S; impl A { pub fn bump(mut self, ...) { ... } }`（及经别名写 `drop` 钩子内释放/修改 Arena），在 `jrt` 开 `elideArenaChecks: true` 下实跑验证不发生错误消除、仍精确检出 `ARENA_STALE_ACCESS` / `RUNTIME_BORROW_VIOLATION` 且与关闭消除对拍一致；
   - 复跑 `run_probes.mjs . --only=D`：`D04`–`D09`、`D11`、`D12` 均报单条 `E0513`，`D13` 零诊断且 `jrt` + C99 均返回 `7`。

### 5.2 新种子差分模糊规划（批次隔离号段）

- 本批次号段 `[503446000, 503447000)`，全局 `docs/tests/fuzz_seeds.json` 经检无 `503446*` 占用，本批次表尚不存在；
- 实施阶段新建 `docs/orchestrator/batches/B-20261208-pre-c99-3-red-majors/fuzz_seeds.json` 并登记种子 `503446000`（`phase: "IMPLEMENTING"`），实跑 `cd compiler && node tools/fuzz.ts --n 3000 --seed 503446000 --show 0`，严禁修改全局 `docs/tests/fuzz_seeds.json`。

### 5.3 撤回变异自证计划（至少 5 刀，在 `/tmp` 导出副本执行并清理）

- **M1（`D404`）**：撤回 `consumeValOwnership` 对非 `SharedValue` 活局部的 `sourceLocalAliveFlag = false` → `E49` 新增 `var Vec` 回归在 ASan 下变红（`double-free`）；
- **M2（`D406`）**：撤回 `gc_roots.ts` `isUserOpExpr` 对 `==`/`!=` 或 `IndexExpr` 的覆盖 → `E44` 新增计划锁与 `jrt` `q1`/`q2` 变红；
- **M3（`D405`）**：撤回 `mono.ts` `resolveAndEnqueueOperator` 用户 `@operator` 收集 → `E49` 用户算符 C99 回归报 `MONO_OPERATOR_NOT_FOUND` 变红；
- **M4（`D396`）**：分别撤回 `decl_rules.ts` 固有 `impl` 别名展开与 `gen.ts` `implOwner` 别名展开 → `E16` `E0513` 新增语料及 `D13` `jrt` 测试变红；
- **M5（`D396` / `arena_elide`）**：撤回 `arena_elide.ts` `ImplDecl` 宿主别名展开 → 新增经别名 `mut self` / `drop` 的 Arena 检查消除交互用例变红。

---

## 6. 语料影响面预测（`impact-predict`）

经 §2.1 对全仓 8,557 个 `.jn` / `.jni` 文件的脚本实扫及 `impact_scan` 实测，既有 `.jn` / `.jni` 语料中仅 1 处归档文件发生预期内的诊断净化（`library/archive/v2.0_std/core/error.jn` 内 `impl AnyError` 因 `decl_index.ts` `knownHead` 补齐 `NOMINAL_BUILTIN_TYPES` 消除了与 `E0513` 叠报的冗余 `E0516`，总错由 `123 → 122`；其余 8,556 文件零变化，`D04`–`D13` 内嵌在 `run_probes.mjs` 中，`r3_04_impl_for_alias.jn` 属 `BoundAlias` 保持 `E0343` 不变）：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "library/archive/v2.0_std/core/error.jn"
  ]
}
```

---

## 待用户裁定项

无。

## 请验收线确认项

无（首轮两项请确认项已获 `claude-acceptance` 全部确认，且 R1–R3 与 5 条口径补充已全部落入本版设计卡）。

---

## 需留意事项（告知）

- **`D404` 影响范围与同源补强**：除修复原探针 `return var v` 双重释放外，实施在单一入口 `consumeValOwnership` 根治所有非 `SharedValue` 活局部隐式移出，并同源补强 `??`/`?`/`catch` 解包、`ToHeapDyn` 清根、`emitBlock` `outerSlot` 复合根、`Vec.push(localVec)` 隐式移出以及 `emitReturnStmt` 接收 `never` 尾表达式（如 `if flag { return a } else { return b }`）时的 C99 生成错误。
- **`D405` 全集闭环**：`MonoProgram.operatorFns` 与 `tryFindMonoOperator` 覆盖 `R03 §1.2` 全 14 个 `@operator` 串（15 形态）+ `!=` 取反 + `impl Eq`/`impl Ord`（含复合类型子字段递归入队）+ `[]=` + 只读 `self` 复合赋值 `op=`，原 `binaryOpMethodName` 硬编码猜表已删除。
- **`D406` 闭世界精确收窄与同源守卫**：`collectManualEqOrdTypes` + `typeMayHaveUserEqOrOrd` 闭世界扫描全 `genFiles`（含 trait 默认 `@operator("==")` 织入与泛型 `impl<T> Eq for W<T>`），未识别类型/防环一律返回 `true`（失败关闭），同时对无字段自动 `Eq` 枚举与 `gc == gc` 指针判等保持零冗余临时根；`gc_guards.ts` 补齐 `IndexExpr` `call_arg_read` 守卫并在 `gen.ts` 与 C99 双侧消费。
- **`D396` 保留用户同名遮蔽 + 归档诊断净化 + 常量位兜底**：
  - 保留 `NOMINAL_BUILTIN_TYPES`（如 `SlotBuf`，`H38_user_named_slotbuf_reserved.jn`）无条件报 `E0513`，而对非保留内建宿主名允许模块内用户自定义同名类型（如 `h05_arena_names_five_dims/acme/mod.jn` 的 `pub struct BumpArena` 与 `library/builtin/domains.jni` 自声明），`impact_scan` 全仓 8,557 文件零回归；
  - 唯一预期内诊断变化：`library/archive/v2.0_std/core/error.jn` 总错由 `123 → 122`（`impl AnyError` 不再与 `E0513` 叠报冗余 `E0516`）；
  - 同源修复 `gen.ts` `staticPath` 对数组长度常量位（如 `[S.K]i64 { fill: 1 }`，未走 `synth` 写 `e.inst.call.implId`）唯一非泛型固有 `impl` 常量兜底（与 `evalConstExpr` 同口径）。

## 流程摩擦

无。

---

## 7. 实施结果与提交态实测记录（G4 / G5）

### 7.1 提交记录

- `723d294e` / `5f6f2af0`：第 0 步设计卡 v1 / v2（`claude-acceptance` 审批 `a59b8fec`）
- `70fdcc55`：`[agy-code] feat(spec+compiler): close D404/D406/D405/D396 red majors and user operators`（4 项实现、规范 `R03`/`R15`、新增 `E0513`/`E0516`/`E0317`/`E44`/`jrt`/`E49` 用例与批次模糊种子 `503446000`）
- `c19bf114`：`[agy-code] fix(decl_check): preserve user-shadowed builtin names in E0513 and record archive error.jn cascade cleanup`
- `033ccf36`：`[agy-code] fix(decl_check): keep NOMINAL_BUILTIN_TYPES unconditional E0513 for reserved prelude names`（`verify` 全绿验证基线提交）
- 文档收口提交：本提交（仅改 `docs/ledger/compiler.md`、`docs/log/tasks/T-20261208-pre-c99-3-red-majors.md`、`docs/handoff/T-20261208-pre-c99-3-red-majors.md`）

### 7.2 修法性质登记（实施 SOP §4.1）

| 台账项 | 修法性质 | 临时措施编号 | 根因解决说明 |
| :--- | :---: | :---: | :--- |
| `D404` | **根本解决** | 无 | `emit_expr.ts` `consumeValOwnership` 单一入口对非 `SharedValue` 活局部统一失活原槽并清零 GC 根，并同源收口 `??`/`?`/`catch`/`ToHeapDyn`/`emitBlock` `outerSlot` |
| `D406` | **根本解决** | 无 | `backend/lower/gc_guards.ts` 单源闭世界 `collectManualEqOrdTypes` + 失败关闭 `typeMayHaveUserEqOrOrd` + `hasUser*` 供 `gc_guards` 与 `gc_roots` 共用，覆盖 `==`/`!=`/`[]`/`[]=`/`op=` |
| `D405` | **根本解决** | 无 | `mono.ts` `MonoProgram.operatorFns` 经 `core/operator_attr.ts` 单源收集全部 14 串 / 15 形态 + `impl Eq`/`Ord`，C99 删 `binaryOpMethodName` 改经 `tryFindMonoOperator`/`findMonoOperator` 失败关闭分派 |
| `D396` | **根本解决** | 无 | `sema/type_subst.ts` `resolveImplTargetType` 唯一入口全流水线 16 处 + `arena_elide.ts` 回调复用与 FC-19 失败关闭，同步 `R03 §1.1` 与 `R15` `E0513`/`E0516` |

### 7.3 失败关闭防线（FC-1～FC-21）逐条落点

- **FC-1**：`compiler/src/backend/c99/emit_expr.ts:232-278`（`consumeValOwnership`）
- **FC-2**：`compiler/src/backend/c99/emit_expr.ts:1100-1114`（`??`）、`2092-2165`（`PropagateExpr`）、`2194-2229`（`CatchExpr`）
- **FC-3**：`compiler/src/backend/c99/emit_stmt.ts:212-240`（`emitBlock` `outerSlot` 复合根）、`1289-1370`（`emitReturnStmt` 含 `never` 尾返）
- **FC-4**：`compiler/src/backend/c99/emit_expr.ts:598-622`（`ToHeapDyn` 失活并清 GC 根）
- **FC-5 / FC-6**：`compiler/src/backend/lower/gc_guards.ts:753-989`（`collectManualEqOrdTypes`、`typeMayHaveUserEqOrOrd`、`hasUserBinaryOperatorInCtx`、`hasUserUnaryOperatorInCtx`、`hasUserIndexTargetInCtx`、`hasUserAssignOpInCtx`）；`compiler/src/backend/lower/gc_roots.ts:470-550, 980-1048`
- **FC-7**：`compiler/src/backend/lower/gc_roots.ts:535-541, 1143-1185`（`AssignStmt` `stmtMayHitSafepoint` 与 `walkStmt` 共用 `hasUserAssignOpInCtx`）
- **FC-8**：`compiler/src/backend/lower/gc_guards.ts:1447-1466`（`BinaryExpr`）、`1601-1622`（`IndexExpr`）；`compiler/src/backend/js/gen.ts:4673-4695`；`compiler/src/backend/c99/emit_expr.ts:1376-1408`
- **FC-9 / FC-10**：`compiler/src/backend/lower/mono.ts:388-445, 871-1035, 1135-1208, 1435-1452`（`operatorIndex`、`resolveAndEnqueueOperator`、`recordDerivedTrait` 复合递归与 `AssignStmt` 入队）
- **FC-11 / FC-12**：`compiler/src/backend/c99/emit_decl.ts:1144-1198`（`tryFindMonoOperator`、`ensureEqFn`）；`compiler/src/backend/c99/emit_expr.ts:942-949, 1141-1166, 1411-1486, 1695-1705`（删除 `binaryOpMethodName`，`MONO_OPERATOR_NOT_FOUND` 失败关闭，`!=` 取反，自动脱壳，真实形参模态与 `emitArgGcGuards`）
- **FC-13**：`compiler/src/backend/c99/emit_stmt.ts:496-609`（`emitAssignStmt` `[]=` 前缀单次解析 + 只读 `self` `op=` 3 步覆盖）
- **FC-14**：`compiler/src/sema/type_subst.ts:188-196`（`resolveImplTargetType`，带可选 `keyFn`）；`compiler/src/backend/js/arena_elide.ts:162-164, 237-279, 360-384`（零 `sema/`/`verify/` 导入）
- **FC-15 / FC-17**：`compiler/src/verify/decl_check/decl_index.ts:285-350`；`compiler/src/verify/decl_check/decl_rules.ts:544-665`（含 `NOMINAL_BUILTIN_TYPES` 无条件 `E0513` 与用户同名遮蔽保护）
- **FC-16**：`compiler/src/module/package.ts:1356-1395`（`checkOrphanImpls`）；`compiler/src/verify/decl_check/decl_rules.ts:582-605`
- **FC-18**：`docs/design/specs/reference/03_traits_and_generics.md:24`、`docs/design/specs/reference/15_diagnostics_registry.md:145,148`（`diag-sync` / `diag-check` 0 漂移）
- **FC-19**：`compiler/src/backend/js/arena_elide.ts:162-163, 240-266, 513, 667`（`hasUnresolvedDropImpl` / `unresolvedMutSelfMethods` 失败关闭）
- **FC-20**：`compiler/src/resolve/resolver.ts:238-303, 309-325`（适配 `resolverAliases` 调 `resolveImplTargetType`/`expandAliasWithMap`，零手写链循环）；`compiler/src/verify/decl_check/ctfe.ts:819-825`
- **FC-21**：`compiler/src/verify/gc/gc_cycle_graph.ts:1048-1052`；`compiler/src/check_file.ts:935-942`

### 7.4 提交态实测结果（全部为实跑数字，基线提交 `033ccf36`）

1. **`node tools/orchestrator.ts verify`（`033ccf36`，总耗时 `397.9s`）**：
   - **preflight**：全部通过（四大真值源 0 漂移、工作区洁净、临时措施 0 违规、提交格式通过）
   - **impact_scan**：0 预测外变化（1 处预测内变化：`library/archive/v2.0_std/core/error.jn` 123 → 122 错，系 `impl AnyError` 消除冗余 `E0516` 叠报）
   - **patch_census（当前树 vs `develop` `484c2a53`）**：`S=79(+1) F=29 T=5 R=243 W=123(+1) K=47 G=12`（`R`/`T`/`K`/`G` 全部 `+0`）
   - **regress**：**`49/49` 全通过**；`regress --catalog`：**一致**
2. **单项专项验证**：
   - `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit`：**0 错误**
   - `cd compiler && node tools/lower_import_guard.ts --self-test`：**37/37（0 违规）**
   - `cd compiler && node src/jenny.ts grammar-check / diag-check / attr-check / builtin-check`：**四方全 0 漂移**
   - `cd compiler && node tests/lower/gc_lower_tests.ts`：**32/32 通过**（含第 32 项 `D406` 单模块+跨模块闭世界锁+零冗余槽锁）
   - `cd compiler && node tests/runtime/jrt_tests.ts`：**146 passed**（含第 146 项 `D396` `arena_elide` 别名 `drop`/`mut self` 禁消锁与 `arena_elide` 零 `verify/`/`sema/` 导入锁）
   - `cd compiler && node tests/c99/domains_modules_tests.ts`：**17/17 通过**（含 `D15` D404 矩阵 ASan+UBSan `live_allocs=0`、`D16` D405+D406 全 14 算符+安全点 jrt stress + C99 默认/压力/ASan `live_allocs=0`、`D17` D396 多级/跨模块/泛型别名+关联常量+`drop` jrt ↔ C99 对拍 `live_allocs=0`）
   - `cd compiler && node tools/spec_corpus.ts --only E0513 / E0516 / E0317`：**`E0513` 19/19、`E0516` 9/9、`E0317` 42/42 全通**
   - `cd compiler && node tools/spec_corpus.ts --cross-check`（因触及 `check_file.ts` 必跑）：**3211 条 × 5 遍 + CLI 壳抽检 16 条，差异 `0`**（耗时 `73.9s`）
3. **原始留出探针复跑**：
   - `RW11_temp_field_matrix2/{m3,k2,k4}.jn`（C99 Linux ASan+UBSan + `auditAlloc`）：**3/3 PASS（`exit=0`, `live_allocs=0`）**
   - `RW12_user_op_safepoint/{u_eq,q1_user_index,q2_user_eq,q3_assign_drop,q4_user_eq_plus}.jn`（`jrt` 默认/压力 + C99 默认/压力/ASan）：**5/5 × 5 档全 PASS（`live_allocs=0`）**
   - `docs/design/archive/v0.2-acceptance-probes/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs . --only=D`：**`D01`–`D03`/`D10` OK，`D04`–`D09`/`D11`/`D12` 均报单条 `E0513`，`D13` 零诊断且 `jrt` 1/1 通过**
4. **新种子差分模糊（批次隔离号段 `[503446000, 503447000)`）**：
   - 登记于 `docs/orchestrator/batches/B-20261208-pre-c99-3-red-majors/fuzz_seeds.json`（`seed=503446000`, `phase="IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`
   - `cd compiler && node tools/fuzz.ts --n 3000 --seed 503446000 --show 0`：语料种子 2798、变异体 2047（跳过 953）、参考执行 255065 步、接受 316（干净 226 / 未验证 90）、**健全性缺陷 `0`（内存）/ `0`（类型）、审计缺陷 `0`、不可达语句变多 `0`**
5. **撤回变异自证（6/6 全部在 `/tmp` `git archive HEAD` 导出副本执行并已清理）**：
   - **M1（`D404`）**：撤回 `emit_expr.ts` `consumeValOwnership` `sourceLocalAliveFlag = false` → `RW11/m3.jn` C99 ASan 崩溃 `exit=128`（变红）
   - **M2a（`D406`）**：撤回 `gc_guards.ts` `==`/`!=` 用户算符识别 → `gc_lower_tests` `31 通过，1 失败`（变红）
   - **M2b（`D406` 跨模块闭世界）**：`collectManualEqOrdTypes` 跳过 `files[0]`（`mkey.jn`）→ `gc_lower_tests` 跨模块锁 `31 通过，1 失败`（变红）
   - **M3（`D405`）**：撤回 `mono.ts` `resolveAndEnqueueOperator` → `RW12/u_eq.jn` 报 `C99CodegenError: [MONO_OPERATOR_NOT_FOUND]`（变红）
   - **M4（`D396`）**：撤回 `decl_rules.ts` `resolveImplTargetType` → `spec_corpus --only E0513` 退化为 `run 7/19`（变红）
   - **M5（`D396` `arena_elide`）**：撤回 `arena_elide.ts` `ImplDecl` 宿主 `this.expandType` → `jrt_tests` #146 报 `AssertionError`（`elidedBorrowEntries` 从 `0` 升至 `2`，变红）

### 7.5 没做 / 交接

- 按交接单 §4 明确未做：未建 `c99_diff.ts`（`E50`）、未回填 L2 基准、未改 `runtime/c99/`、未改全局 `docs/tests/fuzz_seeds.json`、未处理范围外 Minor/结构债。
- 状态：**🔎 自检通过，待独立验收**（等待 `claude-acceptance` 独立验收与留出探针复核）。
