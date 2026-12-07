# T-20261208-pre-c99-3-red-majors 任务日志与第 0 步结构设计卡

- **任务 ID**：`T-20261208-pre-c99-3-red-majors`（批次 `B-20261208-pre-c99-3-red-majors`）
- **标题**：C99-3 前红牌清零与用户算符闭环单（关闭 🔴 `D404` + 🔴 `D406` + ⚪ `D405` + 🔴 `D396`）
- **交接单**：[`docs/handoff/T-20261208-pre-c99-3-red-majors.md`](../../handoff/T-20261208-pre-c99-3-red-majors.md)
- **工作分支**：`orch/T-20261208-pre-c99-3-red-majors`（对照基准 `develop` `484c2a53`；当前第 0 步基线 `HEAD`：`a6331d70`）
- **实施方 / 日期**：`agy-code`，2026-12-08
- **状态**：第 0 步结构设计卡待核对（`STEP0_IMPL` → `STEP0_REVIEW`）

---

## 1. 基线实测复现（`HEAD` `a6331d70`）

四项台账均在基线 `a6331d70` 上 1:1 实测复现（只读命令，未改动工作区）：

| 台账 | 严重度 | 复现命令与实测输出 | 精确根因定位（`文件:行号`） |
| :--- | :---: | :--- | :--- |
| [`D404`](../../ledger/compiler.md#d404) | 🔴 Major | `node compiler/src/jenny.ts run docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW11_temp_field_matrix2/m3.jn --backend=c99 --fn main --sanitize=address,undefined` → `SUMMARY: AddressSanitizer: double-free ... in free`（`ABORTING`） | `compiler/src/backend/c99/emit_expr.ts:231-271`（`consumeValOwnership` 仅清 `tempAliveFlag`，对非 `SharedValue` 的 `NeedsDrop` 活局部未清 `sourceLocalAliveFlag` 与 `sourceLocalGcRootRef`）；同文件 `emit_expr.ts:1100-1104`（`??`）、`:1916-1956`（`?`）、`:1985-1992`（`catch`）亦绕过 `consumeValOwnership` 只查 `tempAliveFlag` |
| [`D406`](../../ledger/compiler.md#d406) | 🔴 Major | `node compiler/src/jenny.ts run .../RW12_user_op_safepoint/q1_user_index.jn --fn main` 与 `q2_user_eq.jn --fn main` → 均报 `violation [GC_AUDIT_MISSED_ROOT] 直接根对象 Node#1 ... 真实持有槽 temp[0].<临时> 未被影子帧或复合根登记` | `compiler/src/backend/lower/gc_roots.ts:468-474` 与 `:976-982`（`BinaryExpr` 显式排除 `==`/`!=` 且漏泛化/复合 `Eq`/`Ord`）、`:496-497` 与 `:1021-1029`（`IndexExpr` 未判用户 `@operator("[]")`）、`:535` 与 `:1134-1160`（`AssignStmt` 漏用户 `[]=` 与 `op=`）；同源 `compiler/src/backend/lower/gc_guards.ts:741-749` 与 `:1385-1388`（`hasUserBinaryOperatorInCtx` 同排 `==`/`!=`，`IndexExpr` 漏 `KA`/`KB_Read` 守卫） |
| [`D405`](../../ledger/compiler.md#d405) | ⚪ 能力缺口 | `node compiler/src/jenny.ts run .../RW12_user_op_safepoint/u_eq.jn --backend=c99 --fn main` → `[MONO_METHOD_NOT_FOUND] C99 代码生成内部失败关闭：找不到方法 <main>:Key.eq 的单态化实例` | `compiler/src/backend/lower/mono.ts:1038-1091` / `:1332-1337`（未按 `@operator` 收集入队）与 `:815-842`（`recordDerivedTrait` 遇手写 `impl Eq`/`Ord` 直接 `return` 未入队）；`compiler/src/backend/c99/emit_expr.ts:926-929` / `:1130-1137` / `:1306-1337` / `:1584-1588`（硬编码 `binaryOpMethodName`/`"index"`/`"neg"`、`!=` 未取反、漏 `own self`/`heap` 脱壳/`KA`/`KB` 守卫）；`emit_stmt.ts:483-569`（缺 `[]=` 与复合赋值 `op=`）；`emit_decl.ts:1164`（`ensureEqFn` 漏固有 `@operator("==")`） |
| [`D396`](../../ledger/compiler.md#d396) | 🔴 Major | `node docs/tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs . --only=D` → `D04`–`D09` `got=-`（应 `E0513`）；`D11`/`D12`/`D13` `got=-` 且 `jrt run=1 (illtyped 1)` | 固有 `impl` 目标未统一展开类型别名：`decl_check/decl_rules.ts:544-573`、`decl_index.ts:267-300`（`ImplDecl` 在 `classifyTypeAliases` 前索引）、`module/package.ts:1359-1386`（`checkOrphanImpls`）、`verify/borrow_cfg/build.ts:1337-1340,1607,1694-1698`、`verify/effect_inferencer.ts:380`、`backend/js/gen.ts:383-390,869,1980,1992`、`backend/lower/index.ts:256-261,354,521`、`backend/lower/mono.ts:355-384,681,703,714`、`backend/lower/gc_guards.ts:1654-1660`、`gc_roots.ts:1396-1402`、`cleanup.ts:1171-1172`、`backend/c99/context.ts:585-592,686-715`、`decl_check/bounds.ts:1211-1214` |

> **关键现状澄清（`D404`）**：实测排查表明，基线中空 `Vec`（`k3.jn`）未报 ASan 仅因 `free(NULL)` 掩盖，而非 `val` 局部免受影响（非空 `val Vec` 同样二次释放）；`String`（`m7.jn`）未报 ASan 仅因 `consumeValOwnership` 对 `SharedValue` 走了 `retain` + `emitScopeExitDrops` `release` 抵消。真正根因是 `consumeValOwnership` 对非 `SharedValue` 的 `NeedsDrop` 活局部遗漏失活与清根。

---

## 2. 全流水线触点扫描与检索口径

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 流水线逐阶段核对下游消费方，**确认不新增任何平行状态表，不新增任何模块级可变状态（`E37` 零新增），严格遵守 `E43` 分层导入方向（零 `verify/` 逆向依赖）**。

### 2.1 检索目录与关键词/正则（供验收线同口径复核）

- **全仓 `ImplDecl` 消费点检索**：
  - 目录：`compiler/src/`
  - 命令：`grep -rn '"ImplDecl"' compiler/src/`（命中全部 23 个文件，排除生成物 `builtins_ast.gen.ts` 与文法表 `jenny_grammar.spec.ts` / `production_probes.ts` 后逐一核对）。
- **全仓 `consumeValOwnership` 与 `sourceLocalAliveFlag` 消费点检索**：
  - 目录：`compiler/src/backend/c99/`
  - 命令：`grep -rn 'consumeValOwnership\|sourceLocalAliveFlag' compiler/src/backend/c99/`（命中 47 处调用点，全部核实均为所有权消费位置）。
- **全仓 `opCall` 与 `@operator` 检索**：
  - 目录：`compiler/src/`
  - 命令：`grep -rn 'opCall\|ALLOWED_OPERATORS\|findManualTraitMethod\|recordDerivedTrait' compiler/src/`。
- **全仓 8,557 个 `.jn` / `.jni` 语料影响面检索（`impact_scan` 同口径排除 `docs/design/archive/`、`perf_probes/`、`node_modules/`、`.git/`）**：
  - 正则 1（同文件及配对 `.jni` 别名 + `impl`）：匹配 `^\s*(?:pub\s+|pkg\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?\s*=\s*([^\n]+)` 与 `^\s*impl(?:<[^>]*>)?\s+([^\n{]+)`，提取 `impl` 目标头名求交 → 实测命中 **2** 处，全部在 `docs/tests/2026-11-19_p32_trait_alias_probes/cases/r3_04_impl_for_alias.jn`（`type EH = Eq + Hash`，属 `BoundAlias`，保持 `E0343` 不变）。
  - 正则 2（跨文件包内导入别名 + `impl`）：同目录/子包内所有 `.jn`/`.jni` 别名集合与带 `import` 文件的 `impl` 目标头求交 → 实测命中 **0** 处。
  - 正则 3（固有 `impl <内建名义类型>`）：匹配固有 `impl` 目标头落入 `Vec`/`String`/`SlotBuf`/`BumpArena` 等内建集合 → 实测仅命中 `library/builtin/*.jni`、`library/archive/v2.0_std/*`（均在前端语法/属性阶段提前报错，不进入 `decl_check`）、`H38_user_named_slotbuf_reserved.jn`（已有 `E0513`）及 `h05_arena_names_five_dims/acme/mod.jn`（其为 `module arenamod` 内用户结构体 `BumpArena~arenamod`，不命中内建名 `"BumpArena"`）。

### 2.2 逐阶段触点矩阵（无平行表确认）

| 流水线阶段 | 模块 / 文件 | 涉及台账 | 改动摘要与单一真值源定位 |
| :--- | :--- | :---: | :--- |
| **规范与真值源** | `docs/design/specs/reference/03_traits_and_generics.md`（§1.1 第 2 条）<br>`docs/design/specs/reference/15_diagnostics_registry.md`（`E0513`）<br>`compiler/src/diagnostics/registry.gen.ts`（`diag-sync` 生成） | `D396` | 按用户 2026-12-08 拍板方案 A1 补明固有 `impl` 类型别名展开口径；跑 `diag-sync` + `diag-check` 保持 0 漂移 |
| **1. 前端** | `compiler/src/frontend/blueprint_signature.ts` | `D396` | 已核对：`implBlockInfoOf` / `implKeyOf` 已接受 `aliases` 展开，无需改动（确认无平行表） |
| **2. Core / Sema 中立层** | `compiler/src/sema/type_subst.ts`（新增纯函数 `resolveImplTargetType`）<br>`compiler/src/core/operator_attr.ts`（只读复用） | `D396`, `D405` | 在零 `verify/` 依赖的 `sema/type_subst.ts` 新增唯一入口 `resolveImplTargetType(d, typeAliases)`，统一供所有阶段消费；`D405` 直接复用既有 `core/operator_attr.ts` `operatorOf` / `traitMemberOf` |
| **2.5 包与模块层** | `compiler/src/module/package.ts`（`checkOrphanImpls:1353-1390`） | `D396`（连带） | 展开跨模块 `TypeAliasDecl` 链（防环）后再经 `declOwner` 判包属主，堵住 `type LocalAlias = ForeignStruct; impl LocalAlias {}` 跨包孤儿绕过 |
| **3a. 声明索引与规则** | `compiler/src/verify/decl_check/decl_index.ts`（`:267-395`）<br>`compiler/src/verify/decl_check/decl_rules.ts`（`:542-730`）<br>`compiler/src/verify/decl_check/bounds.ts`（`:1211-1214`） | `D396` | `decl_index.ts` 将 `ImplDecl` 索引移至 `classifyTypeAliases` 之后并统一调 `resolveImplTargetType`；`decl_rules.ts` 按方案 A1 精确分流 `E0513` / `E0516` / `E0343` / `E0342` / `E0347` 且顺带展开 `:554` `impl BuiltinTrait for Alias` 与 `:631` 泛型别名缺实参 `E0516`；`bounds.ts` `nextSelfType` 展开别名 |
| **3b. 借用与效果** | `compiler/src/verify/borrow_cfg/build.ts`（`:1337-1340,1598-1612,1693-1703`）<br>`compiler/src/verify/effect_inferencer.ts`（`:377-399`） | `D396` | 均改经 `resolveImplTargetType` 取展开后的真实名义宿主键与 `selfAst`，确保借用签名、所有权与效果摘要与 `decl_check` 同键 |
| **4a. 共用降级层** | `compiler/src/backend/lower/index.ts`（`:256-261,354-416,517-530`）<br>`compiler/src/backend/lower/gc_roots.ts`（`:450-554,976-1030,1134-1160,1396-1425`）<br>`compiler/src/backend/lower/gc_guards.ts`（`:741-760,1229-1272,1385-1388,1472-1490,1654-1688`）<br>`compiler/src/backend/lower/cleanup.ts`（`:1171-1179`）<br>`compiler/src/backend/lower/mono.ts`（`:355-386,664-720,815-842,1038-1091,1321-1365`） | `D406`, `D405`, `D396` | ① `gc_roots.ts` 抽出单一判定 `isUserOpExpr` / `isUserOpAssign` / `typeMayHaveUserEqOrOrd`，`mayHitSafepoint`/`stmtMayHitSafepoint` 与 `walkExpr`/`walkStmt` 共用同一判定；<br>② `gc_guards.ts` 同步补齐 `==`/`!=`（非指针身份判等）与 `IndexExpr`（`@operator("[]")`）`KA`/`KB_Read` 守卫；<br>③ `mono.ts` 新增 `operatorFns: ReadonlyMap<string, MonoFnInst>` 与 `resolveAndEnqueueOperator` 单一入口，覆盖 14 个 `@operator` 串 / 15 种 `(op, arity)`、trait 继承与默认 `@operator`、泛型 `<T: OpTrait>` 实例化及 `recordDerivedTrait("Eq"/"Ord")` 手写实现入队与复合字段递归；<br>④ 5 个文件全部经 `resolveImplTargetType` 展开 `ImplDecl` 别名 |
| **4b. 参考后端 `jrt`** | `compiler/src/backend/js/gen.ts`（`:383-390,869,1628,1728,1980,1992,4673-4681`） | `D396`, `D406` | `implOwner` / `emitImpl` 统一经 `resolveImplTargetType(d, this.rawTypeAliases)` 展开，消除 `D13` `illtyped`；`IndexExpr` 同步消费 `gc_guards.ts` 产出的 `call_arg_read` 守卫（与 `:5311-5325` 对称） |
| **4c. C99 原生后端** | `compiler/src/backend/c99/context.ts`（`:585-592,686-715`）<br>`compiler/src/backend/c99/emit_expr.ts`（`:231-271,590-596,924-930,1100-1138,1306-1338,1581-1589,1909-2005,3550-3580`）<br>`compiler/src/backend/c99/emit_stmt.ts`（`:206-243,483-569,1142-1146,1210-1281`）<br>`compiler/src/backend/c99/emit_decl.ts`（`:897-905,1164-1174`） | `D404`, `D405`, `D396` | ① **D404**：`consumeValOwnership` 唯一入口为非 `SharedValue` 的 `NeedsDrop` 活局部置 `sourceLocalAliveFlag = false` 并调 `emitGcClearRootRef`；`??`/`?`/`catch` 解包路径统一改经 `consumeValOwnership`；`emitBlock` 跨层 `outerSlot` 在 `MODE == 3` 挂接复合根；<br>② **D405**：删除硬编码 `binaryOpMethodName`，经 `MonoProgram.operatorFns` 单一入口 `findMonoOperator` 分派全部一元/二元/下标读/下标写/复合赋值用户算符，处理 `!=` 取反、`own self`/`mut self`/`own arg`、`heap` 脱壳与共享 `emitArgGcGuards`；`ensureEqFn` 支持固有 `@operator("==")`；<br>③ **D396**：`context.ts` 经 `resolveImplTargetType` 索引 `blueprintContracts` / `assocBindings` / `constDecls` / `userDropTypes` |

---

## 3. 详细结构设计（改什么 / 不改什么）

### 3.1 改什么（四项根本解决 + 同触点连带加固）

#### 项 1 · 🔴 `D404`：C99 所有权消费唯一入口失活源局部（根本解决）

- **唯一定义处**：`compiler/src/backend/c99/emit_expr.ts:231` `consumeValOwnership(ctx, val)`。
- **核心改法**：
  1. 在 `consumeValOwnership(ctx, val)` 中，当 `val.tempAliveFlag === null` 且 `ctx.classifyDrop(t) !== "none"` 且 `sharedValueType(ctx.predIndex, t) !== "yes"`（即 `UniqueMove` / 含用户 `drop` 的非共享拥有类型）且 `val.sourceLocalAliveFlag !== null` 时：
     - 发射 `${val.sourceLocalAliveFlag} = false;`；
     - 调用 `emitGcClearRootRef(ctx, val.sourceLocalGcRootRef, "\"consume_local\"")`（在 `MODE == 3` 下同步清零直接影子槽或摘除局部复合根；对 `emitReturnStmt`，下一句即写入 `__ret_` 并立刻挂载 `returnTransitRoot`，中间零安全点）。
  2. 移除 `emit_stmt.ts:1144`（`for own`）已与 `consumeValOwnership` 重复的 `sourceLocalAliveFlag = false`。
  3. **同触点连带加固（SOP §4.3）**：
     - `emit_expr.ts:1100-1104`（`??` 左侧 `some` 解包）、`:1916-1956`（`?` 的 `Ok`/`Some`/`Err` 解包）、`:1985-2003`（`catch` 的 `Ok` 解包）统一构造内部 `EmittedVal`（透传 `tempAliveFlag` / `tempCompRoot*` / `tempShadowSlotIdx` / `sourceLocalAliveFlag` / `sourceLocalGcRootRef`）并走 `consumeValOwnership`，杜绝 `return opt ?? v`、`return r?`、`return r catch e { ... }` 在局部 `Vec<T>` / `String` 上二次释放；
     - `emit_stmt.ts:212-225`（`emitBlock` 跨作用域 `outerSlot`）在 `MODE == 3 && typeMayContainStrongGc(ctx, tv.ty)` 时镜像 `ownTempVal` 挂接复合根并填入 `tempCompRootAliveFlag` / `tempCompRootAccessExpr`，防止 `if cond { val d = DropChurn{}; var v = Vec<gc Node>…; v }` 在 `emitScopeExitDrops(depth)` 析构 `d` 时 `outerSlot` 漏根；
     - `emit_expr.ts:592-594`（`ToHeapDyn` `heap T → heap dyn`）失活 `sourceLocalAliveFlag` 时同步调 `emitGcClearRootRef`。
- **修法性质**：**根本解决**（规则回到 `consumeValOwnership` 唯一入口，全语言 40+ 所有权消费点一次收敛，不按 `return`/`var`/`Vec` 打局部特判）。

#### 项 2 · 🔴 `D406`：共用 GC 降级层用户算符安全点与守卫唯一判定（根本解决）

- **唯一定义处**：`compiler/src/backend/lower/gc_roots.ts` 内 `isUserOpExpr` / `isUserOpAssign` / `typeMayHaveUserEqOrOrd`，以及 `compiler/src/backend/lower/gc_guards.ts` 内 `hasUserBinaryOperatorInCtx` / `hasUserIndexOperatorInCtx`。
- **核心改法**：
  1. 在 `gc_roots.ts` `lowerUnit` 内抽出单一谓词 `typeMayHaveUserEqOrOrd(ty, seen)` 与 `isUserOpHost(ty)`：
     - `isUserOpHost(ty)`：剥除 `heap`、经 `input.typeAliases` 展开别名（带 `seen` 防环），若结果是 `TypeName` 且属于 `input.structs`、`input.enums`、`allTps`（泛型形参）或 `"Self"`，返回 `true`；
     - `typeMayHaveUserEqOrOrd(ty, seen)`：对标量/`str`/`literal`/`String`/`TypeRef`（除 `heap` 外，因 `gc`/`handle`/`arena` 判等按指针身份，不调用户代码）返回 `false`；对 `TypeName`（用户 `struct`/`enum`/`allTps`/`"Self"`）返回 `true`；对 `TypeNullable`/`TypeArray`/`TypeSlice`/`TypeTuple`/`Range`/`RangeInclusive`/`SlotPut` 递归检查子类型。
  2. 抽出单一 `isUserOpExpr(e)`（同时被 `mayHitSafepoint` 与 `walkExpr` 消费，消除两处重复代码）：
     - `BinaryExpr`：若 `e.inst?.opCall !== undefined` → `true`；若 `e.op ∈ {==, !=, <, <=, >, >=}` → `typeMayHaveUserEqOrOrd(e.left) || typeMayHaveUserEqOrOrd(e.right)`；若 `e.op` 为算术/位/移位算符 → `isUserOpHost(e.left)`；
     - `UnaryExpr`（`e.op !== "*"`）：`e.inst?.opCall !== undefined || isUserOpHost(e.operand)`；
     - `IndexExpr`（非区间切片）：`e.inst?.opCall !== undefined || isUserOpHost(e.target)`。
  3. 抽出单一 `isUserOpAssign(s)`（同时被 `stmtMayHitSafepoint` 与 `walkStmt` 消费）：
     - `s.inst?.opCall !== undefined`；或 `s.op === "="` 且 `s.target.path` 末段为 `index` 且容器宿主满足 `isUserOpHost`；或 `s.op !== "="`（`+=` 等复合赋值）且目标类型满足 `isUserOpHost`。
  4. `walkExpr` 对 `IndexExpr` 命中 `isUserOpExpr` 时登记 `safepoints.push({ reason: "user_op", ... })`，并将 `targetLaterSp` / `indexLaterSp` 并入 `isUserOp`、为非具名 `e.index` 调 `ensureTempRoot`；`walkStmt` 对 `AssignStmt` 命中 `isUserOpAssign` 时登记 `user_op` 安全点并将其并入 `valLaterSp` 与 `laterSegSp`。
  5. **同触点连带加固（SOP §4.3）**：`gc_guards.ts` 同步去掉 `hasUserBinaryOperatorInCtx:742` 对 `==`/`!=` 的错误排除（注意 `==`/`!=` 不剥 `gc`/`handle`/`arena`，仅剥 `heap`/`TypeNullable` 防误伤指针身份判等），并补充 `IndexExpr` 的 `hasUserIndexOperatorInCtx` `call_arg_read` 守卫（`gen.ts:4673` 与 `c99/emit_expr.ts` 同步消费）。
- **修法性质**：**根本解决**（判定函数收口于共用降级层单一真值源，`jrt` 与 C99 同消费，消除 `mayHitSafepoint`/`walkExpr`/`gc_guards` 三处分叉）。

#### 项 3 · ⚪ `D405`：单态化与 C99 后端用户 `@operator` 全集闭环（根本解决）

- **唯一定义处**：`compiler/src/backend/lower/mono.ts`（`MonoProgram.operatorFns` + `resolveAndEnqueueOperator`）与 `compiler/src/backend/c99/emit_expr.ts`（`findMonoOperator` + `emitUserOperatorCall` + `emitArgGcGuards`）。
- **核心改法**：
  1. **`mono.ts` 算符收集与索引**：
     - 复用 `core/operator_attr.ts` 的 `operatorOf` / `traitMemberOf`（兼容固有 `impl`、trait `impl` 省略重写 `@operator`、trait 默认方法 `@operator`、配对 `.jni` 蓝图桩 `@operator`）；
     - 新增 `MonoProgram.operatorFns: ReadonlyMap<string, MonoFnInst>`（键为 `${concreteSelfKey}|${lop}|${arity}`，其中 `!=` 归一为 `==`）；
     - 在 `scanExpr`（`UnaryExpr`、`BinaryExpr`、`IndexExpr`）与 `scanStmt`（`AssignStmt` 的 `[]=` 与 `op=`）中统一调用 `resolveAndEnqueueOperator(recvConcrete, op, arity, explicitImplArgs, item)`（既看 `inst?.opCall`，也对泛型实例化后的具体用户类型生效！）；
     - 修正 `recordDerivedTrait("Eq"/"Ord", concreteType)`：若存在手写 `impl Eq` / `@operator("==")` 或 `impl Ord`，将其 `FnDecl` 入队单态化（而非直接 `return` 丢弃）；若走自动合成，递归对其字段/变体载荷/数组/切片/元组/可空/`SlotPut` 元素调用 `recordDerivedTrait`，确保 `Outer { k: Key }` 自动合成 `Eq` 时嵌套的 `Key.eq` 已入队。
  2. **C99 后端算符代码生成**：
     - 删除硬编码的 `binaryOpMethodName`（`emit_expr.ts:1306-1322`），新增唯一入口 `tryFindMonoOperator` / `findMonoOperator(ctx, recvTy, op, arity, span)`（查 `ctx.mono.operatorFns`，缺失直接抛 `MONO_OPERATOR_NOT_FOUND` 失败关闭）；
     - 覆盖全部 **14 个白名单 `@operator` 字符串 / 15 种 `(op, arity)`**（二元 `+` `-` `*` `/` `%` `&` `|` `^` `<<` `>>`、`==`、`[]`、`[]=`、一元 `-`、`~`）+ `!=`（调 `@operator("==")` 后取反 `(!(${res.expr}))`）+ `impl Eq`/`impl Ord`（`<` `<=` `>` `>=`）+ 复合赋值 `+= -= *= /= %=`；
     - `emitUserOperatorCall`：① 接收者若为 `heap T` 自动解引用一层；② 经共用 `emitArgGcGuards` 消费所有操作数上的 `call_arg_read`/`call_arg_mut` 守卫（复用 `emittedExprVals`，零重复求值）；③ 按目标单态化方法的真实形参模态 `[selfParam.mode, ...argParams.mode]` 调用 `emitMonoFnCall`，完整支持 `self` / `mut self` / `own self` / `own rhs`；
     - `emit_stmt.ts` `emitAssignStmt`：① `s.op === "="` 且目标末段为 `index` 且命中用户 `@operator("[]=")` 时，解析 `path.slice(0, -1)` 宿主地址（含 `rcheck` / `PlaceCall` / `gc KB write_checkpoint`）、求值索引与右值、调用 `@operator("[]=")` 并释放 `PlaceCall` 守卫；② `s.op !== "="` 且命中用户 `@operator(baseOp)` 时，按 `R08 §3.1` 第 7 条“单位置求值 → 调用 `@operator(baseOp)` → 写入新值 → 刷新 GC 覆盖影子槽 → 释放 `PlaceCall` 守卫 → 析构旧值”完整发射；
     - `emit_decl.ts` `ensureEqFn`：`findManualTraitMethod("Eq", "eq", ty)` 未命中时回查 `tryFindMonoOperator(ctx, ty, "==", 2)`，使含 `@operator("==")` 字段的外层结构体/可空/数组/元组自动合成 `Eq` 同样生效。
- **修法性质**：**根本解决**（消除方法名硬编码与双轨查找，单态化产表、C99 唯一查表消费）。

#### 项 4 · 🔴 `D396`：固有 `impl` 目标按方案 A1 展开类型别名全链路收敛（根本解决）

- **唯一定义处**：`compiler/src/sema/type_subst.ts` 新增 `resolveImplTargetType(d: ImplDecl, typeAliases: ReadonlyMap<string, TypeAliasDecl>): TypeExpr`（底层调用 `expandAliasWithMap`，天然支持多级别名、泛型带参别名与 `seen` 防环）。
- **核心改法**：
  1. **规范与真值源**：同步修订 `docs/design/specs/reference/03_traits_and_generics.md` §1.1 第 2 条与 `docs/design/specs/reference/15_diagnostics_registry.md` `E0513`，写明方案 A1 口径（先展开类型别名：本包用户 `struct`/`enum`/`error` 放行；引用构造器维持 `E0516`；外包名义类型、内建名义类型 `Vec`/`String`/`SlotBuf`/`BumpArena` 等、以及原语/切片/非名义类型统一在语义层报 `E0513`；直接写 `impl i64 {}` / `impl mut []T {}` 维持解析期 `E0105`），运行 `diag-sync` + `diag-check`。
  2. **`decl_index.ts`**：将 `ImplDecl` 写入 `methods` / `methodImpls` / `customDrops` / `constDecls` / `impls` / `explicitEq` 的遍历挪至 `classifyTypeAliases` 之后，与 `implEntities` 同按 `resolveImplTargetType` 展开后的真实宿主建表。
  3. **`decl_rules.ts`**：
     - 对固有 `impl`（`d.forType === null`）按以下零重叠分类表判定：
       1) 裸 `impl` 形参（`tpSet.has(rawName)`）→ 跳过 `E0513`，交 `:627` 报 `E0516`；
       2) `typeSets` / `boundAliases` / `traits` → 跳过 `E0513`，维持 `bounds.ts` 既有的 `E0343`（不叠报）；
       3) `expanded = resolveImplTargetType(d, dc.in.idx.typeAliases)`：
          - `TypeRef`（`heap`/`gc`/`gc(weak)`/`arena`/`handle`/`handle(own)`/`borrow`/`shared`/`raw`）→ 跳过 `E0513`，交 `:627` 报 **`E0516_IMPL_TARGET_MALFORMED`**；
          - `TypeName` 且 `en = nomName(expanded)` 仍在 `typeAliases` 中 → 属循环别名（已有 `E0342`）或泛型别名缺实参（在 `:631` 扩查 `dc.in.idx.typeAliases.get(me.target.name)` 报 `E0516`），不叠报 `E0513`；
          - `TypeName` 且 `NOMINAL_BUILTIN_TYPES.has(en) || BUILTIN_HOSTS.has(en) || en === "void" || en === "never"`，或解析到带 `@builtin` 属性的声明 → 报 **`E0513_ORPHAN_IMPL`**；
          - `TypeName` 且命中用户 `structs` / `onlyEnums` / `errors` → 本包合法放行（跨包由 `package.ts` 判）；
          - `TypeName` 且未声明（已有 `E0347`）→ 不叠报 `E0513`；
          - 非名义类型（`TypeSlice` / `TypeArray` / `TypeTuple` / `TypeNullable` / `TypeResult` / `TypeFn` / `TypeDyn`）→ 报 **`E0513_ORPHAN_IMPL`**，并置 `emittedInherentOrphan = true`，阻止 `:627` 对 `TypeDyn`/`TypeResult`（`p.k === "oth"`）叠报 `E0516`。
     - `selfT`、`ownerName`、`ownerDecl`（`E0218`）、`ownerStruct`（字段/方法重名 `E0317`、`delegate` 检查）统一取 `expanded`；
     - **同触点连带加固（SOP §4.3）**：`:554`（`impl BuiltinTrait for Alias`）同样对 `d.forType` 展开别名；`module/package.ts` `checkOrphanImpls` 沿 `pkg.modules` 的 `TypeAliasDecl` 链（带 `seen` 防环）展开后再查 `declOwner`，阻止经本包别名绕过外包孤儿规则。
  4. **全下游统一消费 `resolveImplTargetType`**：`bounds.ts`、`borrow_cfg/build.ts`、`effect_inferencer.ts`、`backend/js/gen.ts`、`backend/lower/{index,mono,gc_guards,gc_roots,cleanup}.ts`、`backend/c99/context.ts` 全部经同一纯函数展开 `ImplDecl` 宿主类型，确保 `type A = S; impl A { ... }`（含多级别名、泛型别名、特化别名、`drop` 钩子、关联常量、`@operator`）在检查器、`borrow_cfg`、`jrt`、C99 四侧行为 100% 一致。
- **修法性质**：**根本解决**（在 `sema/type_subst.ts` 建立单一真值源 `resolveImplTargetType`，全流水线 12 个消费点同源收敛）。

### 3.2 明确不改什么

- 不新建 `c99_diff.ts`（`E50`），不回填 L2 性能基准数据（归后续 `C99-3`）；
- 不处理范围外其他开放 Minor / 结构债（`D394`/`D395`/`D399`/`D400`/`D401` 等）；
- 不修改 `runtime/c99/` 纯 C 源码（四项均在编译器 TS 侧与规范说明内闭合）；
- 不修改全局 `docs/tests/fuzz_seeds.json`（仅在实施阶段新建/追加本批次 `docs/orchestrator/batches/B-20261208-pre-c99-3-red-majors/fuzz_seeds.json`）；
- 不改变直接写 `impl i64 {}` / `impl mut []T {}` 的解析期 `E0105` 行为。

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

> G4 实施自检时逐号回填精确 `文件:行号`；任何一条未落实不得交验。

| 编号 | 归属 | AST 消费点 / 规则 | 失败关闭动作与不变式 |
| :--- | :---: | :--- | :--- |
| **FC-1** | `D404` | `consumeValOwnership`（`emit_expr.ts`）消费全部 40+ 所有权转移点（`ReturnStmt` / `Block.tail` / `IfExpr` / `MatchExpr` / `CatchExpr` / `??` / `NullableWrap` / `ResultLift` / `ConstructExpr` / `ArrayLitExpr` / `TupleExpr` / `NewExpr` / `ClosureExpr` / `CastExpr` / `ok`/`err` / `for own`） | 对 `tempAliveFlag === null ∧ classifyDrop(t) !== "none" ∧ sharedValueType(t) !== "yes" ∧ sourceLocalAliveFlag !== null` 必发射 `${sourceLocalAliveFlag} = false;` 与 `emitGcClearRootRef`；`SharedValue` 仍走 `retain`/`clone` 保持原局部存活，零双重释放 |
| **FC-2** | `D404` | `BinaryExpr("??")`、`PropagateExpr`、`CatchExpr` 解包局部 `T?` / `T ! E` 消费点 | 禁止只检查 `tempAliveFlag !== null` 绕过 `consumeValOwnership`；`Some`/`Ok` 解包一律经 `consumeValOwnership` 传递内部所有权，`PropagateExpr` `Err` 提前返回必失活 `sourceLocalAliveFlag` |
| **FC-3** | `D404` | `emitBlock` 尾表达式跨作用域 `outerSlot`（`emit_stmt.ts`）与 `emitReturnStmt` `returnTransitRoot` | `emitReturnStmt` 在 `consumeValOwnership` 与挂载 `returnTransitRoot` 之间零安全点；`emitBlock` 分配的 `outerSlot` 在 `MODE == 3 && typeMayContainStrongGc` 时必挂载复合根并透传 `tempCompRoot*`，防止块出口析构钩子触发 GC 时漏根 |
| **FC-4** | `D404` | `ToHeapDyn`（`emit_expr.ts`）`heap T → heap dyn` 消费点 | 失活 `sourceLocalAliveFlag` 时同步 `emitGcClearRootRef`，不遗留悬空 GC 根 |
| **FC-5** | `D406` | `gc_roots.ts` `BinaryExpr`（`mayHitSafepoint` 与 `walkExpr` 共享 `isUserOpExpr`） | 去掉 `e.op !== "==" && e.op !== "!="` 排除；对 `==`/`!=`/`<`/`<=`/`>`/`>=` 检查 `e.left` 与 `e.right` 的 `typeMayHaveUserEqOrOrd`（含用户 `struct`/`enum`/泛型形参/`Self` 及包覆它们的 `T?`/`[N]T`/`[]T`/`(A,B)`/`Range`/`SlotPut`），且对标量/`String`/`gc`/`handle`/`arena` 指针判等不误报；算术/位/移位算符按 `e.inst?.opCall !== undefined \|\| isUserOpHost(e.left)` 判 |
| **FC-6** | `D406` | `gc_roots.ts` `UnaryExpr`（`-`/`~`）与 `IndexExpr`（`@operator("[]")`）消费点 | `IndexExpr` 命中 `isUserOpExpr` 时，`mayHitSafepoint` 返回 `true`，`walkExpr` 必登记 `safepoints(user_op)`、把 `isUserOp` 并入 `targetLaterSp`/`indexLaterSp` 并对非具名 `e.index` 调 `ensureTempRoot`；`UnaryExpr` 同用 `isUserOpExpr` |
| **FC-7** | `D406` | `gc_roots.ts` `AssignStmt`（`@operator("[]=")` 与 `+= -= *= /= %=` 复合赋值）消费点 | `stmtMayHitSafepoint` 与 `walkStmt` 共享 `isUserOpAssign`，覆盖 `[]=`、`op=`、`PlaceCall`、`index` 子式与局部用户 `drop` 覆盖，确保 `valLaterSp`/`laterSegSp` 准确传播且登记 `user_op` 安全点 |
| **FC-8** | `D406` | `gc_guards.ts` `BinaryExpr` / `IndexExpr` 与 `gen.ts` / `c99` 守卫消费闭环 | `hasUserBinaryOperatorInCtx` 移除 `==`/`!=` 排除（指针引用判等不剥 `gc`/`handle`/`arena`）；`IndexExpr` 用户 `@operator("[]")` 发射 `call_arg_read` 守卫；`gen.ts` 与 `c99/emit_expr.ts` 均消费该守卫，`verifyShadowPlanClosure` 确认零未消费、零重复 `emitExpr` |
| **FC-9** | `D405` | `mono.ts` 算符收集（`UnaryExpr`、`BinaryExpr`、`IndexExpr`、`AssignStmt`） | 复用 `core/operator_attr.ts` `operatorOf` / `traitMemberOf`，覆盖全部 14 个 `@operator` 白名单字符串（15 种 `(op, arity)`）+ `!=`→`==` + `impl Eq`/`impl Ord` + 复合赋值 `op=`，兼容固有 `impl`、trait `impl`、trait 默认 `@operator`、泛型 `<T: OpTrait>` 实例化、跨模块导入类型 |
| **FC-10** | `D405` | `mono.ts` `recordDerivedTrait("Eq" / "Ord")` | 遇手写 `impl Eq`/`@operator("==")`/`impl Ord` 时必入队单态化（绝不静默 `return` 丢弃）；自动合成时递归入队复合字段/元素的手写 `Eq`/`Ord` |
| **FC-11** | `D405` | C99 `findMonoOperator`（删除 `binaryOpMethodName` 硬编码） | 一元/二元/下标读/下标写/复合赋值与 `ensureEqFn` 统一按 `(concreteSelfKey, lop, arity)` 查 `ctx.mono.operatorFns`；找不到时抛 `C99CodegenError("MONO_OPERATOR_NOT_FOUND", ...)` 失败关闭，绝不猜方法名或滑进标量路径 |
| **FC-12** | `D405` | C99 `emitUserOperatorCall` 语义完整度 | `e.op === "!="` 必对 `@operator("==")` 返回值取反 `!(...)`；`heap T` 接收者自动解引用一层；按目标方法声明真实形参模态传递 `self`/`mut self`/`own self`/`own arg`；经共用 `emitArgGcGuards` 激活 `KA`/`KB` 守卫 |
| **FC-13** | `D405` | C99 `emitAssignStmt`（`[]=` 与复合赋值 `op=`） | `[]=` 仅解析 `path.slice(0, -1)` 宿主指针并触发 `rcheck` / `PlaceCall` / `gc KB write_checkpoint`，调用后释放 `PlaceCall` 守卫；`op=` 单次求值左值地址，调用 `@operator(baseOp)` 后先写新值、刷 GC 影子槽、释放守卫再析构旧值；对非标量且无用户算符的 `op=` 抛 `C99CodegenError` 失败关闭 |
| **FC-14** | `D396` | 单一入口 `resolveImplTargetType`（`sema/type_subst.ts`） | 全流水线 12 个 `ImplDecl` 消费点统一调用，内部调用 `expandAliasWithMap`（带 `seen` 防环），无第二份别名展开逻辑、无裸名回退表 |
| **FC-15** | `D396` | `decl_rules.ts` 固有 `impl` 别名展开诊断矩阵（零叠报、零漏报） | 本包用户 `struct`/`enum`/`error` 放行；引用构造器（`TypeRef`）仅报 `E0516`；内建名义类型/原语/切片/元组/数组/可空/结果/函数/`dyn` 仅报 `E0513`（对 `TypeDyn`/`TypeResult` 抑制叠报 `E0516`）；`TypeSetAlias`/`BoundAlias`/`Trait` 维持 `E0343` 不叠 `E0513`；循环别名维持 `E0342` 不叠 `E0513`；泛型别名缺实参报 `E0516`；直接写 `impl i64 {}` / `impl mut []T {}` 维持解析期 `E0105` |
| **FC-16** | `D396` | `module/package.ts` `checkOrphanImpls` 与 `decl_rules.ts:554` | `checkOrphanImpls` 沿跨模块 `TypeAliasDecl` 链展开（防环）后再判包属主，外包名义类型别名固有 `impl` 与外包 `impl Trait for LocalAlias` 均报 `E0513`；`impl BuiltinTrait for Alias` 同展开报 `E0513` |
| **FC-17** | `D396` | `impl Alias` 与 `impl S` 成员/算符/`drop`/`Eq`/字段重名一致性 | `impl A` 与 `impl S` 同名方法或同算符报 `E0317`；`impl A` 成员与 `S` 字段重名报 `E0317`；`type BoxI = Box<i64>; impl BoxI { fn drop... }` 报 `E0517`；`type E = MyErr; impl E { fn format... }` 报 `E0218`；`impl A { @operator("==") ... }` 与 `impl Eq for S` 报 `E0317` |
| **FC-18** | `D396` | 规范与生成物同步 | `R03 §1.1` 第 2 条与 `R15` `E0513` 补明方案 A1 口径后运行 `diag-sync`，`diag-check` / `grammar-check` / `attr-check` / `builtin-check` 全 0 漂移 |

---

## 5. 探针维度、验证计划与新种子规划

### 5.1 回归锁与探针矩阵（G2 先红 → G3 实现 → G4 提交态自检）

1. **`D404`（`compiler/tests/c99/domains_modules_tests.ts` 或 `core_tests.ts`，由 `E49` 驱动）**：
   - 正交矩阵：`{var, val}` × `{Vec<i64>, Vec<gc Node>, String, 含 Vec 结构体, heap Node, 带 user drop 结构体}` × `{直接 return v, if/match 分支尾 return v, return v (NullableWrap/ResultLift), return opt ?? v, return r?}`；
   - 复跑 `RW11_temp_field_matrix2/{m3,k2,k4,n10_index_temp}`；
   - 全部在 Linux `--sanitize=address,undefined` + `JENNY_RT_AUDIT_ALLOC=1` 下断言 `live_allocs == 0`、0 ASan/UBSan 报错。
2. **`D406`（`compiler/tests/lower/gc_lower_tests.ts`，由 `E44` 驱动）**：
   - 新增计划层回归锁，覆盖 `q1_user_index`（`@operator("[]")`）、`q2_user_eq`（`@operator("==")`）、`!=`、复合 `Key? == k2`、用户 `@operator("[]=")` 与 `+=` 复合赋值，断言匿名临时 `mk(i)` 写入 `tempRootByExpr` 且 `safepoints` 含对应 `user_op`；
   - 断言标量/指针身份 `gc == gc` / `i64 == i64` 不新增多余临时根；
   - 复跑 `RW12_user_op_safepoint/{q1_user_index,q2_user_eq}` 在 `jrt` 默认档与 `--gc-audit=stress` 档 0 漏根。
3. **`D405`（`compiler/tests/c99/domains_modules_tests.ts`，由 `E49` 驱动）**：
   - 覆盖全部 **14 个 `@operator` 白名单字符串（15 种形态）**：二元 `+ - * / % & | ^ << >>`、`==`（及 `!=` 取反）、`[]`、`[]=`、一元 `-`、`~`，自定义任意方法名（如 `plus`/`at`/`put`/`same`/`inv`）；
   - 覆盖 `impl Ord`（`< <= > >=`）、复合赋值（`+= -= *= /= %=`）、`own self` / `own rhs` / `mut self`、`heap T` 接收者自动脱壳、trait `impl`（省略重复 `@operator`）与 trait 默认 `@operator`、泛型结构体 `impl<T>` 与泛型函数 `<T: OpTrait>` 实例化、跨模块导入类型、外层结构体自动 `Eq` 含 `@operator("==")` 字段；
   - 覆盖 `RW12_user_op_safepoint/{u_eq,q1_user_index,q2_user_eq}` 在 C99 默认档、`--gc-audit=stress` 与 `--sanitize=address,undefined` 下 `jrt ↔ C99` 双侧对拍与 `live_allocs == 0`。
4. **`D396`（`compiler/tests/spec_corpus/E0513/` 独立单文件分支语料 + `E49` C99/jrt 对拍）**：
   - 反例单文件（一分支一文件，防撤回变异漏测）：`type V = Vec<i64>; impl V`（`E0513`）、`type BA = BumpArena; impl BA`（`E0513`）、`type I = i64; impl I`（`E0513`）、`type Sx = str; impl Sx`（`E0513`）、`type SL = []i64; impl SL`（`E0513`）、`type MS = mut []i64; impl MS`（`E0513`）、`type Tup = (i64, i64); impl Tup`（`E0513`）、`type Arr = [2]i64; impl Arr`（`E0513`）、`type Opt = i64?; impl Opt`（`E0513`）、`type FnT = fn(i64) -> i64; impl FnT`（`E0513`）、`type DynT = dyn Tr; impl DynT`（`E0513`，无 `E0516` 叠报）、跨包 `type ForeignA = ext.S; impl ForeignA`（`E0513`）；
   - 反例 `E0516`：`type H = heap S; impl H`（`E0516`）、`type G<T> = Box<T>; impl G`（`E0516`）；
   - 反例 `E0317`：`type A = S; impl A { fn n... } impl S { fn n... }`（重叠报 `E0317`）、`impl A { fn field_name... }`（字段重名报 `E0317`）；
   - 正例（`check` 零诊断 + `jrt` 与 C99 双侧运行）：`type A = S; impl A { fn n(self) -> i64 }`、多级别名 `type A1 = S; type A2 = A1; impl A2`、泛型别名 `type BoxA<T> = Box<T>; impl<T> BoxA<T>`、带 `@operator` 与 `drop` 钩子的别名 `impl`；
   - 复跑 `run_probes.mjs . --only=D`：`D04`–`D09`、`D11`、`D12` 均报 `E0513`（无叠报），`D13` 零诊断且 `jrt` + C99 均返回 `7`。

### 5.2 新种子差分模糊规划（批次隔离号段）

- 本批次号段 `[503446000, 503447000)`，全局 `docs/tests/fuzz_seeds.json` 经检无 `503446*` 占用，本批次表尚不存在；
- 实施阶段新建 `docs/orchestrator/batches/B-20261208-pre-c99-3-red-majors/fuzz_seeds.json` 并登记种子 `503446000`（`phase: "IMPLEMENTING"`），实跑 `cd compiler && node tools/fuzz.ts --n 3000 --seed 503446000 --show 0`，严禁修改全局 `docs/tests/fuzz_seeds.json`。

### 5.3 撤回变异自证计划（至少 4 刀，在 `/tmp` 导出副本执行并清理）

- **M1（`D404`）**：撤回 `consumeValOwnership` 对非 `SharedValue` 活局部的 `sourceLocalAliveFlag = false` → `E49` 新增 `var Vec` 回归在 ASan 下变红（`double-free`）；
- **M2（`D406`）**：撤回 `gc_roots.ts` `isUserOpExpr` 对 `==`/`!=` 或 `IndexExpr` 的覆盖 → `E44` 新增计划锁与 `jrt` `q1`/`q2` 变红；
- **M3（`D405`）**：撤回 `mono.ts` `resolveAndEnqueueOperator` 用户 `@operator` 收集 → `E49` 用户算符 C99 回归报 `MONO_OPERATOR_NOT_FOUND` 变红；
- **M4（`D396`）**：分别撤回 `decl_rules.ts` 固有 `impl` 别名展开与 `gen.ts` `implOwner` 别名展开 → `E16` `E0513` 新增语料及 `D13` `jrt` 测试变红。

---

## 6. 语料影响面预测（`impact-predict`）

经 §2.1 对全仓 8,557 个 `.jn` / `.jni` 文件的脚本实扫确认，既有 `.jn` / `.jni` 语料中无受本次改动触发诊断变化的条目（`D04`–`D13` 内嵌在 `run_probes.mjs` 中，`r3_04_impl_for_alias.jn` 属 `BoundAlias` 保持 `E0343` 不变）：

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

## 请验收线确认项

1. **`D405` 算符覆盖超集口径**（依据：`R03 §1.2` 第 3 条与 `compiler/src/verify/decl_check/type_utils.ts:81-83` `ALLOWED_OPERATORS`）：
   - 交接单 §3.3 括号内顺带列了 `+ - * / % == != < <= > >= unary - [] []=`，而规范 `R03 §1.2` 定义的 14 个 `@operator` 白名单字符串为 `+ - * / % & | ^ << >> ~ == [] []=`（含一元 `-` / `~` 共 15 种形态，`!=` 脱糖至 `==`，`< <= > >=` 由 `impl Ord.cmp` 驱动，`+= -= *= /= %=` 脱糖至二元 `@operator`）。本设计卡按规范全集实现并做端到端回归（**同时覆盖**全部 14 个 `@operator` 白名单字符串 / 15 种形态 + `!=` 取反 + `impl Eq`/`impl Ord` `< <= > >=` + 复合赋值 `op=`），请核对线确认该口径。
2. **三处同触点连带加固一并纳入**（依据：[`implementation_sop.md`](../../rules/implementation_sop.md) §4.3 四项门槛：同触点、规范明文、小改动、边界可控且零 `impact-predict` 漂移）：
   - `D404`：同步让 `emit_expr.ts` 的 `??`/`?`/`catch` 解包路径经 `consumeValOwnership`、`ToHeapDyn` 清 GC 根、`emitBlock` `outerSlot` 在 `MODE == 3` 挂复合根；
   - `D406`：同步修正 `gc_guards.ts` `hasUserBinaryOperatorInCtx` 的 `==`/`!=` 排除与 `IndexExpr` 用户 `@operator("[]")` 守卫（及 `gen.ts`/`c99` 消费）；
   - `D396`：同步在 `decl_rules.ts:554`（`impl BuiltinTrait for Alias`）、`decl_rules.ts:631`（泛型别名缺实参 `E0516`）与 `module/package.ts:1353`（`checkOrphanImpls` 跨包别名展开）补齐同源展开。
   请核对线确认上述三处连带加固随本单一次关闭。

---

## 需留意事项（告知）

- **`D404` 影响范围更广于原探针表面现象**：排查确认并非仅 `var Vec` 触发，任何非空 `UniqueMove` 局部（含 `val` 局部、含堆字段结构体、`heap`、`SlotBuf`、及经 `??`/`?`/`catch`/`if`/`match`/可空结果提升隐式移出的局部）都走同一条未失活路径；本设计卡直接从 `consumeValOwnership` 单一入口根治。
- **`D405` 共 5 处同源缺口须同步关闭**：除 `mono.ts` 漏收集外，C99 侧还存在方法名硬编码（`binaryOpMethodName`/`"index"`/`"neg"`）、`!=` 未取反、缺 `[]=` 与复合赋值 `op=`、缺 `own self`/`heap` 脱壳与 `KA`/`KB` 守卫、以及 `recordDerivedTrait` 遇手写 `impl Eq`/`Ord` 直接返回未入队等问题，均已并入统一 `MonoProgram.operatorFns` 方案，避免分次补丁。
- **`D396` 跨包与 `impl BuiltinTrait for Alias` 同源绕过**：`module/package.ts` `checkOrphanImpls` 与 `decl_rules.ts:554` 同样未展开类型别名，已按 SOP §4.3 纳入本单同源闭合；全仓 8,557 个 `.jn`/`.jni` 实扫零预测外变化（`D04`–`D13` 在 `.mjs` 中，不参与 `impact_scan`）。

## 流程摩擦

无。
