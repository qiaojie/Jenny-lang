# `S2.6` 结构设计卡：共用降级层 `backend/lower/`、`jrt` 审计模式与四项独立审计

> **状态：** v3（`agy-code`，2026-11-30 第 2 轮返工修订，按用户决策 Q1 选 A 将 R2/R7 升级为结构性不变式 `JRT-INV-1`、单一入口登记与 `FC-17` 诊断隔离，并修正 R6 措辞勘误），**待独立复审**（`claude-acceptance` `opus-high` 按[实施 SOP](../../rules/implementation_sop.md) §4.2 对照 `HEAD` 复审）。评审通过并经用户确认拆单后，另行起草 `S2.6` 各实施单。
> **基准 `HEAD`：** `b00515e9`（分支 `orch/T-20261129-s2-6-lower-design`，对照基准 `origin/develop` @ `5ccdce49`，已含 `S2.4`、`S2.5` 与形式化 `B2` `0c854b22`；v2/v3 返工增补行号已同步在 `fd81fbca` 上逐行核对，代码文件相对 `b00515e9` 零变动）。
> **任务交接与日志：** 交接单 [`T-20261129-s2-6-lower-design.md`](../../handoff/T-20261129-s2-6-lower-design.md) · 任务日志 [`docs/log/tasks/T-20261129-s2-6-lower-design.md`](../../log/tasks/T-20261129-s2-6-lower-design.md)（双向链接）。
> **规范与形式化依据：** [`next/03`](../../design/specs/reference/13_gc_and_managed_heap.md)（§2.4、§3、§6、§7、§8.6 第 10 条、§11 第 1 条、§12、附录 B 第 5–6 条）、[`runtime/04`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3、[`core/05`](../../design/specs/reference/07_storage_classes.md) §7、[`Wave 2 GC 排雷报告`](./2026-11-26_wave2_gc_readiness.md) §6（`W2-4`）与 §9、[`形式化协同设计`](../../design/tools/formal_pipeline_integration_design.md) §5–§6、[`formal/JennyCore/GcCycleAudit.lean`](../../../formal/JennyCore/GcCycleAudit.lean)（7,691 行）与 [`formal/vectors/gc_cycle_audit_cases.json`](../../../formal/vectors/gc_cycle_audit_cases.json)（24 条向量）。
> **上级计划与先例：** [`全局实施计划`](../next_full_implementation_plan.md)（`S2.6`/`S2.7`、§3.4 护栏 `G1`/`G2`、§4.2 `C99-0`/`C99-1`）、[`S2 收官计划`](./s2_closure_execution_plan.md) §5、[`S2.3-2` 共用设计卡](./s2_3_2_arena_jrt_design.md)、[`S2.5` 任务日志](../../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md) §3。

---

## 0. 一页结论

1. **后端中立的共用降级层 `compiler/src/backend/lower/`**：抽出四文件（`index.ts`、`gc_typeinfo.ts`、`gc_roots.ts`、`gc_guards.ts`），作为 JS 参考后端（`S2.6`）与 C99 原生后端（`M0.2.3`）的**唯一 GC 降级真值源**——统一产出类型描述符 `GcTypeDesc`（同源覆盖 `trace_fn` 与 `detach_fn`）、函数/闭包/测试块影子帧布局 `FnShadowPlan`（含 `W2-4` 借用形参全进槽、6 类跨安全点无名临时、`KA` 守卫槽、返回中值槽、死槽急切置 `NULL` 与逐变量先析构后摘根序），以及 `next/03 §8.6` 第 10 条的守卫点位审计报告。
2. **彻底清除 `verify/` 反向依赖，建立 `E43` 常驻导入方向守卫**：将 `verify/` 中 3 个零诊断的纯语义数据模块（`type_names.ts`、`bound_alias.ts`、`predicates.ts`）下沉至 `sema/`，并抽出 `core/gc_type.ts`（约 25 行）与 `sema/type_subst.ts`（约 220 行，含 `expandAliasWithMap`、`substTypeParamsStatic` 及其全部依赖 `isAbstractAssocProj`/`isConcreteAssocProj`/`ProjTraitLookup`/`replaceProjHead`/`intLitValue`）；新增常驻守卫 `compiler/tools/lower_import_guard.ts` 接入 `regress.ts` **`E43`**，硬性禁止 `backend/lower/` 导入 `verify/`、`sema/check.ts`、`backend/js/` 与 `runtime/`，同时禁止 `runtime/` 导入 `verify/` 与 `backend/`（`runtime/arena_rt.ts` 既有来自 `src/core/**` 的 `import type` 按类型级白名单显式放行，锁死护栏 `G1`）。
3. **`jrt` 独立真值四项审计（严格满足护栏 `G1` 与结构性不变式 `JRT-INV-1`）**：在 `compiler/runtime/gc_rt.ts` 补齐 `next/03 §2.4` `JnGcHeapDomain` 缺失字段（`shadowTop` 含 `jrt` 侧 `boundCells`、`compositeRootsHead`、`markStack`、`typeTable`）；在 `jrt.ts` 以结构性不变式 `JRT-INV-1`（五处互斥且完备的自有登记处：`scopes`、`temps`、`htab`、`liveObjs`、`inFlightOwners`）由单一入口（`exit`/`tend` 先析构再移出 + `dropValue`/`dropDetachedCells` 自动登记与 `finally` 移出标记）覆盖全部在途与析构中持有者；在 `compiler/runtime/gc_audit.ts` 先执行 `FC-17` 真值守恒前置断言（失配即报 `GC_AUDIT_TRUTH_INCONSISTENT`，绝不误报为 `GC_AUDIT_*`），再比对得出**漏根、悬根（对齐 `TrueReachable` + `jrt` 侧 `boundCells` 核对）、漏追踪、漏拆边**四项均为 `0`，偏差直接抛对应 `Violation` 并在 `ref_exec.ts` / `fuzz.ts` 独立归入 `auditDefects`（绝不计入 `CAPTURE_TAGS` 或 `rejectedBad`）；`E18`（`jrt_tests.ts`）100% 消费 `B2` 导出的 24 条向量 `gc_cycle_audit_cases.json`（`GCA-01`～`GCA-24`）。
4. **单一共用标记/拆边引擎衔接 `S2.7`，`T17` 不动**：`gc_rt.ts` 提供唯一 `gcMarkFromRoots` 与 `detachByDesc` 原语；`S2.6` 以 `clearMarksAfter: true` 与非破坏性槽位校验模式复用；`S2.7` 直接以 `clearMarksAfter: false` + 真实拆边接入后备清扫与域结束第 2–7 步并退役 `T17`，绝不写出两套标记遍历。
5. **冻结标准黄金事件流 `schema_version: 1`（NDJSON）**：`compiler/runtime/golden_stream.ts` 冻结 13 类无裸地址（`C9` 合规）事件，供 `C99-3` 双后端差分复用；默认关闭，零常态回归开销。
6. **四单清晰拆解、零待用户裁定项**：拆为 `S2.6-1`（中立层下沉 + `E43` 纯重构）→ 并行 `S2.6-2a`（`backend/lower/` 与单测）与 `S2.6-2b`（`runtime/` 审计模式默认先设 `"off"` + `jrt.ts` 析构路径重构与 `JRT-INV-1` 单一入口登记〔触及 `E18`、`E20`～`E24` 全量执行路径〕+ 黄金流 + `B2` 24 向量消费，零文件重叠）→ `S2.6-3`（`gen.ts`/`run.ts`/`jenny.ts` 全量接入、`ref_exec.ts`/`corpus.ts`/`fuzz.ts` `GC_AUDIT_*` 分类、同步将 `gcAuditMode` 含 `jenny run` CLI 默认切换为 `"normal"` + 复合根全矩阵 + 压力审计 + 7 刀撤回变异）。无规范矛盾或未定项（`## 待用户裁定项` 为“无”）。

---

## 1. 基准与现状盘点（对应交接单 A.1～A.3 与 SOP §4.2 第 1 项）

### 1.1 基准 `HEAD` 与核心文件基线行数（实测）

- **基准 `HEAD`：** `b00515e950c7fb28c793e334f80307408fb99a02`（父提交 `origin/develop` = `5ccdce49`）
- **实测命令：** `wc -l ...`（2026-11-30 于 `orch/T-20261129-s2-6-lower-design`）

| 文件路径 | 实测行数 | 当前角色 |
| :--- | ---: | :--- |
| `compiler/src/backend/js/gen.ts` | 6,130 | JS 参考代码生成器（含 S2.4/S2.5 GC 发射与 O 定位） |
| `compiler/src/backend/js/run.ts` | 700 | `jrt` 装载、单测试域生命周期与自动驱动 |
| `compiler/src/backend/js/arena_emit.ts` | 187 | Arena 后端单一发射出口（先例） |
| `compiler/runtime/gc_rt.ts` | 744 | 托管堆抽象机运行时（S2.4 RC/弱表 + S2.5 KA/KB） |
| `compiler/runtime/jrt.ts` | 6,551 | `jrt` 运行时总控（`scopes`/`temps`/`htab`/`dropValue`） |
| `compiler/src/verify/predicates.ts` | 909 | `MayContainStrongGc` 等八谓词封闭表 |
| `compiler/src/verify/bound_alias.ts` | 763 | Trait 约束别名展开单一真值入口（`E40` 守卫） |
| `compiler/src/verify/type_names.ts` | 180 | 声明身份键 → 唯一名表（`E37` 复位登记） |
| `compiler/src/verify/gc/gc_typing.ts` | 475 | GC 定型与 `isGcRef`/`isStrongGc`/`isGcWeak`（`:41-53`） |
| `compiler/src/verify/decl_check/type_utils.ts` | 585 | 含 `expandAliasWithMap`（`:86-144`）与 `substTypeParamsStatic`（`:185-256`） |
| `compiler/src/core/ast.ts` | 1,110 | Core AST 定义与 `NON_CHILD_KEYS`（`:88`） |
| `formal/JennyCore/GcCycleAudit.lean` | 7,691 | `B2` 形式化定理（已合入 `0c854b22`） |
| `formal/vectors/gc_cycle_audit_cases.json` | 893 | `B2` 导出的 24 条审计向量（`GCA-01`～`GCA-24`） |

---

### 1.2 A.1 盘点：`gen.ts` 现行 GC 发射与迁留边界

在 `HEAD = b00515e9` 上实测 `compiler/src/backend/js/gen.ts` 中全部 `gc` 相关运行期原语调用点统计：

```text
gen.ts GC rt.* emission counts:
  rt.gcAlloc(: 1 (gen.ts:3793)        rt.gcFn(: 1 via ctorCall (gen.ts:3780-3781)
  rt.gcRefVal(: 15                    rt.gcPlaceLoc(: 5
  rt.gcEnterGuard(: 14                rt.gcEnterMethodGuard(: 2
  rt.gcUpgradeGuard(: 2               rt.gcAssignWrite(: 1 (gen.ts:5677)
  rt.gcAssignInPlace(: 1 (:5661)      rt.gcIndexSet(: 1 (:5671)
  rt.gcCompoundAssign(: 1 (:5689)     rt.stackFn(: 1 (:1972)
```

逐项现状断言（全部基于 `HEAD = b00515e9`）：

1. **函数帧与局部/形参**：
   - `emitFn`（`gen.ts:1567-1653`）仅发射 `rt.enter()` / `this.declParams(...)` / `this.block(...)` / `this.fallOffEnd(...)`，**尚未发射任何影子帧注册（`JnGcShadowFrame`）或复合根注册（`JnGcCompositeRoot`）**；
   - `declParams`（`gen.ts:1667-1711`）统一将所有形参放入 `rt.decl(...)`（`mut`/`self` 存 `Loc`，只读/消费形参经 `rt.stabilize`/`rt.stabilizeOwn` 进槽），不区分 `gc` 影子槽；
   - `ValStmt` / `VarStmt`（`gen.ts:2169-2270`）通过 `rt.decl(name, v, true, st, slotTy)` 入槽，析构统一依赖 `jrt.ts` 的 `exit`（`jrt.ts:1885-1905`）与 `unwindTo`（`jrt.ts:1908-1910`）调用 `dropValue`（`jrt.ts:2802-2954`），`dropValue` 的 `case "gc"`（`jrt.ts:2936-2938`）调用 `gcRelease`、`case "gc_guard"`（`jrt.ts:2939-2941`）调用 `gcExitGuard`；
   - `emitReturn` / `emitReturnCode`（`gen.ts:2001-2037`）先算返回值 `v`，再跑 `ensures`，再 `rt.unwindTo(f.d0, st)` 析构局部，最后 `return v`——期间 `v` 若为 `gc T` 或含 `gc` 复合值且 `unwindTo` 中非 `gc` 钩子分配触发收集，当前**尚无返回中值影子槽保护**；
   - `emitTest` / `emitAssert`（`gen.ts:2041-2090`）在生成期构造合成 `FnDecl` 调用 `emitFn`，不经过 `ModuleFile.items` 的 `FnDecl` 顶层列表。
2. **无名临时值与对象分配**：
   - `NewExpr` 中 `new gc T { ... }` 走 `rt.gcAlloc(tn, v, st, innerSlotArg)`（`gen.ts:3793`），`new gc fn[...]` 走 `rt.gcFn(cl.fn, cl.env, st)`（`gen.ts:3778-3781`）；**均未传入 `type_idx` 或 `GcTypeDesc`**；
   - `held()`（`gen.ts:3815-3818`）与各子表达式通过 `rt.tmp(...)` 存入 `rt.temps`、语句末 `rt.tend(m, st)`（`gen.ts:2159, 2350`）清理，**尚未将跨安全点无名 `gc` / 复合临时登记进影子帧或复合根链**。
3. **闭包环境与擦除载体**：
   - `closure()`（`gen.ts:1850-1975`）：`boxed = true`（`new heap fn` / `new gc fn`）把 `[own]`/`[copy]` 捕获打包进 `rt.envCell(...)` 数组，分别传给 `rt.boxFn`（`jrt.ts:2352`，`Box` 内包 `HfnV`）或 `rt.gcFn`（`jrt.ts:1358`，`GcObj` 内包 `HfnV`）；`boxed = false`（栈闭包）将 `[copy x]` 发射为外层作用域的 `rt.decl("<copy x>", ...)`（`gen.ts:1883, 1909`），将经 `gc` 路径借用捕获的守卫打包为 `rt.stackFn(fjs, gEnv)`（`gen.ts:1970-1972`）。**均尚未生成 `closure_env` 的 `trace_fn` / `detach_fn` 描述符**；
   - `heap dyn Trait` 走 `Box`（`gen.ts:2195, 2237, 4938`），`gc dyn Trait` 保持原 `GcRefV`（`gen.ts:4939`），**`Box` 与 `GcObj` 均尚未携带具体类型的 `GcTypeDesc` / `typeIdx`**。
4. **S2.5 隐式守卫 `KA` / `KB` 与写检查点**：
   - 纯后端中立的引理 W 路径分析与方法模态判定位于 `gen.ts:5218-5378`（`asStrongGcForProjection`、`peelLastGcEdge`、`peelGcForIter`、`peelGcForPrefix`）、`gen.ts:5440-5515`（`resolveMethodSelfMode`、`findTraitNamesMethodSelfMode`）、`gen.ts:5585-5645`（`advanceLValueTy`、`peelLastGcEdgeInLValue`）、`gen.ts:5694-5729`（`isNarrowPlacePath`、`extractGcNarrowTarget`）与 `gen.ts:5763-5770`（`closureHasGcBorrowCaptures`）；
   - JS 发射胶水位于 `gen.ts:5381-5437`（`emitGcSuffixFromObj`、`emitGcReadArg`）、`gen.ts:5518-5582`（`emitGcMethodReceiver`）、`gen.ts:5648-5691`（`tryEmitGcDirectAssign`）、`gen.ts:5732-5761`（`anchorGcTargetForMatch`、`emitGcPatGuardIfBorrowed`）及 `gen.ts:5912-5987`（`guardListCode` / `wrapCallWithGuards`）。

**迁入 `backend/lower/` vs 留驻 `backend/js/` 职责划分表**：

| 逻辑类别 | 归属 | 理由 |
| :--- | :---: | :--- |
| `MayContainStrongGc` 查询、`next/03 §7` 全类型 `GcTypeDesc`（`trace_fn`/`detach_fn` 同源描述符）与 5 类复合宿主分类 | **迁入 `backend/lower/gc_typeinfo.ts`** | 100% 后端中立；JS（`jrt`）与 C99（`JnGcTypeDesc` 表）共用同一套描述符树 |
| 函数/闭包/测试块影子帧槽位布局、安全点识别、6 类跨安全点无名临时、`W2-4` 借用形参入槽、`KA` 守卫槽、`__ret_slot`、死槽置 `NULL` 点位、逐变量先析构后摘根序 | **迁入 `backend/lower/gc_roots.ts`** | 100% 后端中立；JS 发射 `rt.gcShadow*`、C99 发射 `JnGcShadowFrame` 结构体与 `slots[i] = NULL` 共用同一份 `FnShadowPlan` |
| 引理 W `O` 定位（`peelLastGcEdge` / `peelLastGcEdgeInLValue` / `extractGcNarrowTarget` / `peelGcForIter`）、方法 `self` 模态判定（`resolveMethodSelfMode`）与 `next/03 §8.6 #10` 守卫点位调试审计报告 | **迁入 `backend/lower/gc_guards.ts`** | 消除 JS 与 C99 的第二份 `O` 定位逻辑，并由单一后端中立源产出守卫审计报告 |
| JS 语法拼装（`const $t = rt.gcShadowSet(...)`、`rt.defineGcType(...)`、`try/finally rt.dropTempCells`、`node:vm` 驱动、`rt.tmp`/`rt.decl`/`rt.exit` JS 表达式模板） | **留驻 `backend/js/gen.ts`** | JS 目标语言与 `jrt` 抽象机特有的代码发射形态 |

---

### 1.3 A.2 盘点：`gc_rt.ts` / `jrt.ts` vs `next/03 §2.4` `JnGcHeapDomain` 逐项对照

对照 `next/03 §2.4`（L145-156）、`§3.1`（L179-183）、`§3.2`（L209-214）、`§6.2-§6.3`（L440-456）与 `compiler/runtime/gc_rt.ts:102-163`：

| `next/03 §2.4` / `§3` / `§6` 结构体字段 | `gc_rt.ts` 现状（`HEAD = b00515e9`） | `S2.6` 审计模式变更 | 供 `C99-1` 原型对应 |
| :--- | :--- | :--- | :--- |
| `JnGcHeapDomain.shadow_top`（`JnGcShadowFrame*`） | ❌ 无（`gc_rt.ts:143-163` 未定义） | ✅ 新增 `shadowTop: JnGcShadowFrame \| null`（LIFO 单链，槽数组 `slots: (GcObj \| null)[]` + `slotNames` + `slotKinds`） | `JnGcShadowFrame* shadow_top` |
| `JnGcHeapDomain.composite_roots`（`JnGcCompositeRoot*`） | ❌ 无 | ✅ 新增 `compositeRootsHead: JnGcCompositeRoot \| null`（`prev`/`next` 双向链表，O(1) 任意顺序摘除，R1-§4） | `JnGcCompositeRoot* composite_roots` |
| `JnGcHeapDomain.weak_table`（`JnGcWeakTable`） | ✅ 已有（`gc_rt.ts:136-140, 147`，`entries`/`free`/`genMax`） | 保留不变 | `JnGcWeakTable weak_table` |
| `JnGcHeapDomain.heap`（活对象集） | ✅ 已有抽象机等价：`liveObjs: Set<GcObj>` + `allObjs: GcObj[]`（`gc_rt.ts:150-151`） | 保留（`liveObjs` 作为全量存活托管对象集，独立真值直接遍历它） | `JnImmixHeap` / 块遍历 |
| `JnGcHeapDomain.destroy_queue` | ✅ 已有（`gc_rt.ts:152`） | 保留（静止安全点审计前断言 `destroyQueue.length === 0`） | `JnGcObjQueue destroy_queue` |
| `JnGcHeapDomain.pending_free` | ✅ 已有（`gc_rt.ts:153`） | 保留（`T17` 窗口不动，由 `S2.7` 接管） | `JnGcObjQueue pending_free` |
| `JnGcHeapDomain.destroying` / `in_finalizer` | ✅ 已有（`gc_rt.ts:158-159`） | 保留（置位期间分配不触发安全点审计与收集，符合 `next/03 §6.1 #2`） | `uint8_t destroying, in_finalizer` |
| `JnGcHeapDomain` 访问侧表与守卫栈（`§8.6 #5`） | ✅ 已有（`gc_rt.ts:155-157`：`accessTable`、`activeGuards`） | 保留 | 域级 `KB` 侧表 |
| `MarkStack` 显式堆工作栈（`§6.2-§6.3`） | ❌ 无 | ✅ 新增 `markStack: GcMarkWorkItem[]`（`{ kind: "gc_obj", obj }` \| `{ kind: "custom", value, desc }`，迭代循环零 C/JS 栈递归） | `JnGcMarkStack mark_stack` |
| `g_jn_gc_type_table` 与 `JnGcHeader.type_idx`（`§2.1`, `§6.3`） | ❌ 无（`GcObj` 仅有 `typeName: string`，`gc_rt.ts:104`） | ✅ `GcObj` 新增 `typeIdx: number`；`JnGcHeapDomain` 新增 `typeTable: RuntimeGcTypeDesc[]`（索引 `0` 保留给 `none`） | `g_jn_gc_type_table[hdr->type_idx]` |
| 第 5 类复合根：句柄表接入（`§3.2 #5`） | ⚠️ `htab` 在 `jrt.ts:848` 已有（含 `Live`/`Deferred` 表项 `jrt.ts:790-800`），但未注册为域复合根 | ✅ 在 `beginGcDomain` 时将 `htab` 注册为 `hostKind: "handle_table"` 域级复合根（追踪 `Live` 与 `Deferred` 表项，忽略 `Free`/`Retired`） | 域级句柄表复合根 |
| 审计配置、统计与黄金事件流 | ❌ 无 | ✅ `GcDomainOptions` 新增 `gcAuditMode`、`goldenStream`；域上新增 `auditMode`、`auditStats`、`goldenEvents`（零模块级状态，`E37` 安全） | `C99-1` 审计宏开关与 NDJSON 流 |

---

### 1.4 A.3 盘点：`lower/` 输入依赖与中立层下沉方案

#### A. 现状依赖诊断

`backend/lower/` 需要的全部纯语义输入，当前分布如下：

| 输入类别 | 现行位置 | 当前依赖方向 | 能否直接被 `lower/` 导入？ |
| :--- | :--- | :--- | :---: |
| Core AST（`ModuleFile`、`FnDecl`、`Expr`、`Stmt`、`TypeExpr`、`ty`/`coerce`/`inst`） | `compiler/src/core/ast.ts` | 只依赖 `frontend/span.ts` 与 `frontend/surface_ast.ts` 类型 | ✅ 可直接导入 |
| 内建元数据（`BUILTIN_TRAITS`、`AUTO_MARKER_TRAITS`、`BASE_BUILTIN_INDEX`、`evalTypeId`） | `compiler/src/sema/{builtins,builtins.gen,builtin_index,type_id}.ts` | `sema/type_id.ts:6` 反向导入了 `verify/type_names.ts` | ⚠️ 下沉 `type_names.ts` 后即纯化 |
| 纯 `gc` 类型谓词（`GcRefType`、`isGcRef`、`isStrongGc`、`isGcWeak`） | `compiler/src/verify/gc/gc_typing.ts:41-53` | 混在含 `DeclCheckCtx` 的验证文件里 | ❌ 须抽出至 `core/gc_type.ts` |
| 唯一名映射（`nomName`、`unameOfKey`、`declKeyOfDecl`、`installNameTable`） | `compiler/src/verify/type_names.ts`（180 行） | **零 `verify/` 依赖**（只导 `core/ast.ts`、`sema/builtins.ts`）；当前已被 `frontend/`、`sema/`、`backend/js/` 跨层导入 | ❌ 须迁至 `sema/type_names.ts` |
| Trait 约束别名展开（`expandTypeParamConstraints`、`BoundAliasContext`） | `compiler/src/verify/bound_alias.ts`（763 行） | 只导 `core/ast.ts`、`type_names.ts`、`sema/builtins*.ts`、`frontend/ast_printer.ts`（**零检查器依赖**） | ❌ 须迁至 `sema/bound_alias.ts` |
| `MayContainStrongGc` 等八谓词封闭表（`mayContainStrongGcType`、`PredIndex`、`WHITE_BOX`、`STRUCTURAL_BUILTIN`） | `compiler/src/verify/predicates.ts`（909 行） | 只导 `core/ast.ts`、`sema/builtins.ts`、`type_names.ts`、`bound_alias.ts`（**零检查器依赖**） | ❌ 须迁至 `sema/predicates.ts` |
| 纯类型别名展开、投影头替换与静态实参代换（`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead`、`substTypeParamsStatic`、`intLitValue`） | `compiler/src/verify/decl_check/type_utils.ts:86-152, 164-254, 447-450` | 全部 7 个符号只导 `core/ast.ts`、`type_names.ts`（`substTypeParamsStatic` 内部调用 `replaceProjHead` 与 `intLitValue`，`replaceProjHead` 内部调用 `isAbstractAssocProj`/`isConcreteAssocProj`；`gen.ts:81` 当前反向导入） | ❌ 须连同全部 7 个符号一并抽出至 `sema/type_subst.ts` |

#### B. 中立层下沉方案（零行为变化、`impact_scan = 0`）

将上述 3 个纯语义数据模块整体 `git mv` 至 `compiler/src/sema/`，并抽出 2 个纯小模块（**不留旧路径转发层，严守单一定义处**）：

1. **新增 `compiler/src/core/gc_type.ts`**（约 25 行）：从 `verify/gc/gc_typing.ts:41-53` 迁出 `GcRefType`、`isGcRef`、`isGcWeak`、`isStrongGc`（仅 `import type { TypeExpr } from "./ast.ts"`，保持 `core/` 零 `sema/` / `verify/` 依赖）。
2. **移动 `verify/type_names.ts` → `sema/type_names.ts`**（180 行）：同步更新 `compiler/src/state_reset.ts:21, 45`（`E37` 模块级 `activeNames` 复位登记，因触及 `state_reset.ts`，`S2.6-1` G4 按实施 SOP §5 须跑 `regress --full --with-cli`）。
3. **移动 `verify/bound_alias.ts` → `sema/bound_alias.ts`**（763 行）：同步更新 `compiler/tools/bound_entry_guard.ts:27`（`E40` 唯一入口路径更新为 `src/sema/bound_alias.ts`，并将 `src/sema` 加入扫描目标目录，防 `sema/` 新增绕过）。
4. **移动 `verify/predicates.ts` → `sema/predicates.ts`**（909 行）：同步更新 `compiler/tools/formal_diff.ts:39`（`E42` 预言机导入路径）。
5. **抽出 `sema/type_subst.ts`**（约 220 行）：从 `verify/decl_check/type_utils.ts:86-152, 164-254, 447-450` 完整迁出 **`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead`（改为导出，供 `type_utils.ts:311` 复用）、`substTypeParamsStatic`、`intLitValue`** 共 7 个符号（仅依赖 `core/ast.ts` 与 `sema/type_names.ts`，零 `verify/` 依赖；`type_utils.ts` 改为直接从 `../../sema/type_subst.ts` 导入并消费，不保留重复实现，也不留旧路径 re-export 转发层）。

下沉完成后，编译器目录分层严格满足单向有向无环图（DAG）：

```text
frontend/ → core/ → sema/{builtins*, builtin_index, type_names, bound_alias, predicates, type_subst, type_id}
                         ├──→ resolve/
                         ├──→ verify/  ──→ sema/check.ts
                         └──→ backend/lower/ ──→ backend/js/ , backend/c99/
runtime/（仅依赖 runtime/*；arena_rt.ts 与 jrt.ts 仅类型导入 core/，jrt.ts 另读 sema/builtins.gen.ts；零 verify/、零 backend/）
```

#### C. 全部受影响引用点清单（实测 grep 全量盘点，`HEAD = b00515e9` / `5f469358`）

| 迁移源 | 需更新导入路径的全部文件（共 38 个不重复文件，含 2 个随之迁入 `sema/` 的内部引用文件） |
| :--- | :--- |
| **`verify/gc/gc_typing.ts` (`isGcRef`/`isStrongGc`/`isGcWeak`) → `core/gc_type.ts`** | `src/verify/gc/gc_typing.ts`、`src/verify/gc/index.ts`、`src/backend/js/gen.ts:67`（3 处） |
| **`verify/type_names.ts` → `sema/type_names.ts`** | `src/frontend/blueprint_signature.ts:57`、`src/sema/type_id.ts:6`、`src/state_reset.ts:21,45`、`src/backend/js/gen.ts:19`、`src/backend/js/run.ts:31`、`src/verify/bound_alias.ts:24`、`src/verify/predicates.ts:24`、`src/verify/ownership_checker.ts:42`、`src/verify/effect_inferencer.ts:17`、`src/verify/borrow_cfg/build.ts:46`、`src/verify/arena/arena_typing.ts:33`、`src/verify/gc/gc_typing.ts:39`、`src/verify/gc/gc_cycle_graph.ts:41`、`src/verify/decl_check/{bounds,call_sig,check,compat,context,ctfe,decl_index,decl_rules,impl_pat,literals,member_access,operators,patterns,post_inst,synth,type_utils,unprovable}.ts`（30 处） |
| **`verify/bound_alias.ts` → `sema/bound_alias.ts`** | `src/frontend/blueprint_signature.ts:50`、`src/backend/js/gen.ts:54`、`src/verify/predicates.ts:30`、`src/verify/borrow_cfg/build.ts:20`、`src/verify/effect_inferencer.ts:19`、`src/verify/decl_check/{bounds,check,ctfe,decl_index,decl_rules,operators,post_inst}.ts`、`tools/bound_entry_guard.ts:27`、`tests/builtins/run_tests.ts:34`（14 处） |
| **`verify/predicates.ts` → `sema/predicates.ts`** | `src/resolve/resolver.ts:20`、`src/verify/type_wellformed.ts:15`、`src/verify/ownership_checker.ts:44`、`src/verify/borrow_cfg/{build,types}.ts`、`src/verify/arena/arena_typing.ts:31`、`src/verify/gc/{gc_typing,gc_cycle_graph}.ts`、`src/verify/decl_check/{bounds,check,context,ctfe,decl_rules,operators,patterns,post_inst,unprovable}.ts`、`tools/formal_diff.ts:39`、`tests/{builtins,predicates}/run_tests.ts`（20 处；另 `tools/tests/preflight_hooks_tickets_test.ts:907` 仅含一个非触发路径字面量，可选同步） |
| **`verify/decl_check/type_utils.ts` (7 符号：`expandAliasWithMap`/`isAbstractAssocProj`/`isConcreteAssocProj`/`ProjTraitLookup`/`replaceProjHead`/`substTypeParamsStatic`/`intLitValue`) → `sema/type_subst.ts`** | `src/verify/decl_check/type_utils.ts`、`src/verify/decl_check/{bounds,call_sig,check,context,ctfe,decl_index,decl_rules,impl_pat,literals,member_access,patterns}.ts`、`src/verify/gc/gc_cycle_graph.ts:57-58`、`src/frontend/blueprint_signature.ts:56`、`src/backend/js/gen.ts:81`（共 15 处，均已含于上方 `type_names.ts` 30 文件集合内） |

> **说明**：
> - `gen.ts:80` 导入 `verify/decl_check.ts`（`checkDeclRules`, `typedCore`）仅用于 `jenny run` 未先跑检查器时就地写入 AST 注解 `ty`/`coerce`/`inst`（`gen.ts:468-477`，忽略全部诊断）；`gen.ts:82` 导入 `verify/decl_check/impl_pat.ts` 用于 P-24 字典分派模式匹配。二者均留在 `backend/js/gen.ts`，**`backend/lower/` 绝不导入它们**。
> - `compiler/tools/decl_split_manifest.ts:125-126, 150` 是 `fix-1118` 历史一次性拆分清单脚本（不接入 `regress.ts` 或 `preflight.ts`，且 `:124` 已含历史退役符号 `builtinLacksBinaryOp`），`S2.6-1` **不改动**该历史文件。

---

## 2. 流水线逐阶段核对与 AST 触点清单（SOP §4.2 第 2、3 项）

### 2.1 按 `compiler_architecture_guide.md §1` 逐阶段消费方核对

| 流水线阶段 | 模块 | `S2.6` 改动 | 平行表 / 裸名索引核查 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁 | `frontend/`、`syntax/` | 仅更新 `blueprint_signature.ts` 3 行 import | 无新表，零语义变化 |
| 2. Core 去糖与名字解析 | `core/`、`resolve/` | 新增 `core/gc_type.ts`（13 行）；`resolve/resolver.ts:20` 更新 1 行 import；**不改 `core/ast.ts` 与 `NON_CHILD_KEYS`** | 保持 `core/` 零 `sema/`/`verify/` 依赖 |
| 3. 共享语义数据层 | `sema/{type_names,bound_alias,predicates,type_subst}.ts` | 从 `verify/` 下沉 3 文件 + 抽出 1 小文件（`sema/check.ts` 不改逻辑） | 全仓类型索引统一按 `DeclKey` → `unameOfKey` / `nomName`，**零裸名索引表** |
| 4. 静态验证通道 | `verify/` | 仅更新机械 import 路径（`verify/gc/gc_typing.ts` 删 13 行重复谓词，改导 `core/gc_type.ts`） | `MayContainStrongGc` 唯一定义在 `sema/predicates.ts`，`verify/` 与 `backend/lower/` 共用同一函数，零平行谓词 |
| 5. **共用降级层（新增）** | `backend/lower/{index,gc_typeinfo,gc_roots,gc_guards}.ts` | **新增**：消费定型 Core AST + `sema/` 纯数据层，产出 `LoweredGcProgram`（`GcTypeTable`、`FnShadowPlan`、`GcGuardSitePlan`、`GcGuardAuditReport`） | 零模块级可变状态（`E37` 安全）；全部表键为 `DeclKey`/唯一名或 AST 节点对象 `WeakMap`/`Map`（不按裸名建表）；受 `E43` 守卫禁止 import `verify/` 与 `backend/js/` |
| 6. 参考后端代码生成 | `backend/js/{gen,run}.ts`、`src/jenny.ts` | 消费 `LoweredGcProgram` 发射 `rt.defineGcType`、`rt.gcShadow*`、`rt.gcComp*`、`rt.gcSafepoint`；删除 `gen.ts` 中迁入 `lower/gc_guards.ts` 的重复分析函数；`run.ts`/`jenny.ts` 透传 `gcAuditMode` / `--gc-guard-audit` / `--golden-events` | `gen.ts` 不再保留第二份 `MayContainStrongGc`、根布局或引理 W `O` 定位逻辑 |
| 7. 参考运行时 | `runtime/{gc_rt,gc_audit,golden_stream,jrt}.ts` | `gc_rt.ts` 补齐影子帧链、复合根双链、`MarkStack`、`typeTable` 及共用 `gcMarkFromRoots`/`detachByDesc`；新增 `gc_audit.ts`（四项独立审计 + `FC-17` 真值失配隔离）与 `golden_stream.ts`（v1 NDJSON）；`jrt.ts` 落地 `JRT-INV-1` 析构路径语义重构（`exit`/`tend` 先析构再移出、`dropValue`/`dropDetachedCells` 单一入口登记与 `finally` 移出标记、脱离复合旧值瞬态保根）+ 新增 4 个 `ViolationKind` | **零 `verify/`、零 `backend/` 依赖（`E43` 守卫）**；零模块级可变状态（`E37` 安全）；审计真值仅从 `jrt` 自身五处互斥登记处（`scopes`/`temps`/`htab`/`liveObjs`/`inFlightOwners`）算出（护栏 `G1`） |
| 8. 门禁与测试 | `tools/{lower_import_guard,regress,bound_entry_guard,formal_diff,ref_exec,fuzz}.ts`、`backend/js/corpus.ts`、`tests/{lower,runtime}/` | 新增 `E43` 导入方向守卫、`tests/lower/gc_lower_tests.ts`、`E18` 消费 `B2` 24 向量、`E20` 复合根全矩阵与压力审计；`corpus.ts`/`ref_exec.ts`/`fuzz.ts` 将 `GC_AUDIT_*` 独立归入 `auditDefects`（严禁计入 `CAPTURE_TAGS`/`rejectedBad`） | 不改 `library/`、`benchmarks/`、`docs/design/specs/` |

### 2.2 全仓 AST 节点构造与浅拷贝触点清单（SOP §4.2 第 3 项）

**身份字段不变声明**：`S2.6` **不向 `core/ast.ts` 任何 AST 节点新增字段，也不修改 `NON_CHILD_KEYS`（`core/ast.ts:88`）**；`backend/lower/` 的所有降级产物均以不可变外部数据结构（`LoweredGcProgram`）返回，内部按节点引用或 `DeclKey`/唯一名索引。

但为防“合成 AST 节点或浅拷贝节点在 `Map<AstNode, ...>` 中找不到键（丢根/漏守卫）”，以下为 `HEAD = b00515e9` 上对 `compiler/src/{core,resolve,backend}/` 实测 grep 得到的全量 AST 构造与浅拷贝触点清单及应对策略：

| 触点位置（`文件:行号`） | 构造 / 浅拷贝形态 | 对 `backend/lower/` 的影响与应对 |
| :--- | :--- | :--- |
| `core/lower.ts:46-47, 59-63, 74-80` | `FieldInit` 简写展开、`copyFields` 浅拷贝（保 `NON_CHILD_KEYS`）、`PipeExpr → CallExpr` 构造 | `coreOf(file)` 经 `WeakMap` 记忆化（`core/lower.ts:21`），`gen.ts` 与 `lower/` 均在 `coreOf` + `checkDeclRules` 之后读取同一批 Core 节点，引用恒等 |
| `backend/js/gen.ts:572-585` | 合成内建 `Range` / `RangeInclusive` 的 `StructDecl`（`fakeSpan`） | `lower/gc_typeinfo.ts` 对 `STRUCTURAL_BUILTIN`（含 `Range`/`RangeInclusive`，`predicates.ts:127`）按类型实参直接规则化生成 `GcTypeDesc`，不依赖 `gen.ts` 的合成 `StructDecl` |
| `backend/js/gen.ts:589, 1340, 1417, 3099, 3754, 4318, 5197` | 合成 `TypeName` / `TypeRef` / `TypeNullable`（用于 `typeSets`、`declTypeExpr`、`gc dyn` 下转型、`OptChainExpr` 类型推导） | `lower/gc_typeinfo.ts` 按规范化类型键（`canonicalGcTypeKey(ty)`，基于 `nomName` 与递归结构，跳过 `NON_CHILD_KEYS`）索引 `GcTypeDesc`，**绝不按 `TypeExpr` 对象身份建表** |
| `backend/js/gen.ts:2042-2090` | `emitTest` / `emitAssert` 为 `BlueprintTestBlock` / `BlueprintAssert` 现场合成 `FnDecl`（`:2043`）与空 `Block`（`:2066`） | **`lower/gc_roots.ts` 必须同时遍历 `BlueprintTestBlock` 与 `BlueprintAssert`**，按原始 `BlueprintTestBlock` / `BlueprintAssert` 节点（或通用 `lowerBody(bodyKey, params, body, retTy)` 接口）索引 `FnShadowPlan`，避免蓝图测试块漏挂影子帧！ |
| `backend/js/gen.ts:994-1001, 1035-1042, 5117, 5142` | 泛型实参 / `Self` 替换时的 `TypeExpr` / `FieldDecl` 浅拷贝（`{ ...x, ... }`） | 同上：类型表按结构化 `canonicalGcTypeKey` 索引，浅拷贝不丢键（且展开 `declKey` 均随 `...x` 保留） |
| `backend/js/run.ts:332-345, 492, 512` | 自动驱动对 `TypeExpr` 的 `substTy` 浅拷贝与合成 `TypeName` | 仅用于驱动合成测试实参，不进入 `lower/` |
| `backend/js/arena_emit.ts:78, 87`、`arena_elide.ts:373-388` | Arena 侧的 `TypeRef` / `TypeExpr` 浅拷贝 | 与 GC 降级正交，不改写原始 Core AST |
| `resolve/resolver.ts:311, 326` | 合成 `FieldExpr`（属性/导入路径展开） | 发生在 `resolveModule` 阶段，早于 `lower/` |

---

## 3. 共用降级层 `compiler/src/backend/lower/` 模块设计（对应交接单 B.1～B.5）

### 3.1 目录、文件划分与对外签名级 API（B.1）

```text
compiler/src/backend/lower/
├── index.ts         # 统一入口 lowerModuleGc() + 公共类型再导出
├── gc_typeinfo.ts   # MayContainStrongGc 唯一消费、next/03 §7 全类型 GcTypeDesc 合成、5 类宿主分类
├── gc_roots.ts      # 影子帧槽位布局、安全点识别、6 类跨安全点无名临时、死槽清零与先析构后摘根序
└── gc_guards.ts     # 引理 W O 定位、方法 self 模态判定、next/03 §8.6 #10 守卫点位调试审计报告
```

核心对外 API（签名级，供 `backend/js/` 与将来 `backend/c99/` 共用）：

```ts
// ---- compiler/src/backend/lower/index.ts ----
export interface LowerGcInput {
  readonly files: readonly CoreModuleFile[];
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly methods: ReadonlyMap<string, ReadonlyMap<string, readonly LowerMethodInfo[]>>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly userTraitSupertraits: ReadonlyMap<string, readonly string[]>;
  /** 仅用于确定性判定 hasUserDrop（调用 core/drop_hook.ts 单一判定） */
  readonly hasUserDrop: (typeName: string) => boolean;
  /** 可选：具体关联类型投影解析回调 */
  readonly resolveAssoc?: (t: TypeName) => TypeExpr | null;
  /** 可选：gc_policy 档位（默认 "cyclic"） */
  readonly gcPolicy?: "cyclic" | "rc_only" | "forbid";
}

export interface LoweredGcProgram {
  /** 确定性排序的全局类型描述符表（索引 0 固定为 { kind: "none" }，对应 next/03 §6.3 g_jn_gc_type_table） */
  readonly typeTable: readonly GcTypeTableEntry[];
  /** canonicalTypeKey → typeIdx 索引 */
  readonly typeIdxByKey: ReadonlyMap<string, number>;
  /** 闭包表达式 → 合成 closure_env 的 typeIdx（涵盖栈闭包、heap fn、gc fn） */
  readonly closureEnvTypeIdx: ReadonlyMap<Extract<Expr, { kind: "ClosureExpr" }>, number>;
  /** 函数 / impl 方法 / 闭包 / 蓝图测试与断言的影子帧与复合根布局计划 */
  readonly fnPlans: ReadonlyMap<FnDecl | Extract<Expr, { kind: "ClosureExpr" }> | BlueprintTestBlock | BlueprintAssert, FnShadowPlan>;
  /** 全部隐式守卫点位分析结果（供 gen.ts / c99 消费，消除重复 peelLastGcEdge） */
  readonly guardSites: GcGuardSiteIndex;
  /** next/03 §8.6 #10 调试构建守卫点位审计报告 */
  readonly guardAuditReport: GcGuardAuditReport;
  /** 类型查询助手：供后端对泛型实例化或内联构造查 typeIdx 与 GcTypeDesc */
  readonly lookupTypeIdx: (ty: TypeExpr | null, typeParams?: readonly TypeParam[]) => number;
  readonly mayContainStrongGc: (ty: TypeExpr | null, typeParams?: readonly TypeParam[]) => PredAnswer;
}

export function lowerModuleGc(input: LowerGcInput): LoweredGcProgram;
```

---

### 3.2 `gc_roots.ts`：影子帧槽位布局、安全点活跃集与析构摘根序（B.2）

#### A. 影子帧槽位模型与数据结构

```ts
export type ShadowSlotKind =
  | "direct_param"     // 形参（含 own / 默认只读借用 / mut / self；v0.2 一律进本帧槽，W2-4）
  | "direct_local"     // 具名局部 val / var 与模式绑定（强 gc / gc? / gc dyn / gc fn）
  | "temp_arg"         // 跨安全点的调用实参中间值（§3.1 #6）
  | "temp_recv"        // 跨安全点的方法链临时接收者（§3.1 #6）
  | "temp_ctor_field"  // 构造事务中已求值但复合值未成形的字段/元素（§3.1 #6）
  | "temp_ret"         // 正在返回的值（跨越 ensures 与 unwindTo 局部析构钩子，§3.1 #6）
  | "temp_host"        // 跨安全点的 match / if is / for 无名宿主临时（§3.1 #6）
  | "temp_ka_guard";   // KA 隐式守卫槽（持有 O 的强 rc 引用，§8.6 #1）

export interface ShadowSlotSpec {
  readonly slotIdx: number;
  readonly name: string;
  readonly kind: ShadowSlotKind;
  /** 对应 AST 节点或绑定身份，便于后端绑定到具体 JS/C 变量 */
  readonly astNode: object | null;
  readonly isBorrowedParam: boolean;
  readonly isMutParam: boolean;
  readonly span: SourceSpan;
}

export interface CompositeRootSpec {
  readonly rootSlotId: number;
  readonly name: string;
  readonly hostKind: "stack_local" | "stack_param" | "stack_temp" | "stack_closure_env";
  readonly typeIdx: number;          // 指向 typeTable 中对应的 GcTypeDesc
  readonly astNode: object;
  readonly span: SourceSpan;
}

export interface FnShadowPlan {
  readonly fnName: string;
  readonly needsShadowFrame: boolean; // directSlots.length > 0 || compositeRoots.length > 0 || isPolymorphicGc
  readonly directSlots: readonly ShadowSlotSpec[];
  readonly compositeRoots: readonly CompositeRootSpec[];
  /** 返回值若为强 gc 或 GcTrace 复合，记录专用返回中值槽（direct slotIdx 或 composite rootSlotId） */
  readonly returnTransitRoot: { readonly kind: "direct"; readonly slotIdx: number }
    | { readonly kind: "composite"; readonly rootSlotId: number }
    | null;
  /** 表达式/语句 → 对应的槽位或安全点动作映射 */
  readonly tempRootByExpr: ReadonlyMap<Expr, { readonly kind: "direct"; readonly slotIdx: number } | { readonly kind: "composite"; readonly rootSlotId: number }>;
  /** 分配安全点集合（供审计与后端验证） */
  readonly safepoints: readonly SafepointSite[];
}
```

#### B. 逐条规则落地（对齐 `next/03 §3.1` 第 1–7 条与 `W2-4`）

1. **具名 `gc T` 局部与模式绑定**（§3.1 第 1 条）：
   - 凡 `ValStmt`、`VarStmt`、模式绑定（`match` / `if is` / `while is` / `guard is` / `for` 迭代变量）的规范化静态类型为强 `gc`（含 `gc T`、`gc? T`、`gc dyn Trait`、`gc fn(...)`；排除 `gc(weak) T`），各分配一个固定 `slotIdx`（`kind: "direct_local"`）；
   - 泛型形参 `T` 在 `jrt` 字典传递模式下无法静态排除 `gc`（`mayContainStrongGc(T) === "deferred"`）：统一走 `compositeRoots` 的 `type_param` 槽位（按运行期 `__td{i}.gcDesc` 决定是空操作、直接 `gc_ref` 还是复合追踪），**绝不静默漏根**（C99 单态化后为具体类型，零 `"deferred"`）。
2. **借用形参 `v0.2` 一律进本帧影子槽**（§3.1 第 5 条、`W2-4`）：
   - `own`、默认只读借用、`mut` 与 `self` 形参，只要类型为强 `gc`，一律在函数序言分配 `direct_param` 槽位并写入当前托管对象指针（若形参类型为 `MayContainStrongGc != "no"` 的非视图复合类型，一律在序言登记为 `stack_param` 复合根）；
   - **`mut` 形参写穿同步不变式（防悬根）**：在 `jrt` 中 `mut p: gc T` 槽内保存指向调用方 `Cell` 的 `Loc`。函数序言将 `*p` 的当前 `GcObj`（空为 `null`）写入本帧 `direct_param` 槽；当函数体内通过 `p = new_gc`（`AssignStmt`）覆写该 `mut` 形参，或通过子调用传递 `mut p` 返回后，**必须立即刷新本帧 `p` 对应影子槽为 `*p` 的最新值**（或在 `jrt` 中 `direct_param` 影子槽直接绑定到该 `mut` 形参 `Loc` 的实时视图读取，而在 C99 中 `mut p` 传 `void**` 指针，更新 `*p` 时同步更新槽或直接读 `*p`）。这保证 `p` 原先指向的旧对象释放后绝不会在本帧影子槽留成悬根！
   - **标记幂等性说明**：借用形参不递增 `rc`（不产生新所有权份额），但将其加入影子帧仅标记本就经调用方可达的对象（$M' \subseteq \text{Reachable}(s)$），绝不引发过标记；帧退出时随影子帧一并弹出，零残留。
3. **跨越分配安全点的无名临时值**（§3.1 第 6 条安全点活跃集公理）：
   - **分配安全点判定（v0.2 保守健全口径）**：`gc_roots.ts` 按自底向上分析定义 `mayHitSafepoint(expr)`：
     - `NewExpr`（`ctor === "gc"`）→ `true`；
     - 任意用户函数调用、实例方法调用、关联函数调用、闭包/`fn` 值调用、`dyn` 虚调用、自定义 `@operator` 调用、`for` 迭代调用 → `true`（保守假设可能分配 `gc`）；
     - 含非 `gc` 用户 `drop` 钩子的隐式/显式析构（`drop x`、作用域退出、覆写旧值）→ `true`（与 `GcCycleAudit.lean` 定理 ③ 一致：不含 `gc` 的字段钩子可分配并触发收集）；
     - 仅限纯标量算术/比较/字面量/内建零分配观测（`len`、`is_empty`、`weak`、`is_alive`、`eq`、`hash`、`as_slice`）为 `false`。
   - **六类无名临时逐类识别算法**（严格遵循 `core/02 §2.1` 从左到右求值序）：
     1. **实参中间值（`temp_arg`）**：对 `CallExpr(callee, [a_0, ..., a_{k-1}])`，若 `a_i` 类型为强 `gc` 或 `MayContainStrongGc != "no"`，且存在 `j > i` 使 `mayHitSafepoint(a_j)` 或调用本身为安全点（v0.2 所有非纯内建调用均为安全点），为 `a_i` 分配临时根，生命期从 `a_i` 求值结束至控制权转交被调方/调用 `finally` 结束；
     2. **方法链临时接收者（`temp_recv`）**：对 `CallExpr(FieldExpr(recv, m), args)`，当 `recv` 为非具名右值（非裸 `IdentExpr`/`SelfExpr` 位置）且类型为强 `gc` / `MayContainStrongGc != "no"`，为 `recv` 分配 `temp_recv`，生命期覆盖全部 `args` 求值与方法调用；
     3. **构造中已求值字段/元素（`temp_ctor_field`）**：对 `ConstructExpr`、`ArrayLitExpr`、`TupleExpr`、`NewExpr`（外层为 `heap`/`gc`/`handle`），按求值序检查第 `i` 个成员：若成员含强 `gc` 且后续任一成员 `j > i` 或外层 `new gc` 本身是安全点，为成员 `i` 分配 `temp_ctor_field`，待宿主构造完成并交接给目标槽后立即置 `NULL`；
     4. **正在返回的值（`temp_ret`）**：若函数返回类型（含 `T ! E` 的 `ok` 侧）为强 `gc` 或 `MayContainStrongGc != "no"`，在函数帧中预留唯一 `__ret_slot`；`emitReturnCode` 在求值完返回值 `v` 后**立即写入 `__ret_slot`**，使其在 `ensures` 求值与 `rt.unwindTo(f.d0)` 逐变量析构局部（可能触发用户 `drop` 钩子分配！）的全程保持在根中；全部局部析构完毕、弹掉本帧影子帧（此时与调用方接收槽之间零安全点）后返回；
     5. **模式 / 遍历无名宿主（`temp_host`）**：`match expr`、`if expr is P`、`for x in expr` 中若 `expr` 为无名右值且含强 `gc`，为其分配 `temp_host` 覆盖整个匹配/循环体；
     6. **`KA` 隐式守卫根槽（`temp_ka_guard`）**：凡由 `gc_guards.ts` 识别的经 `gc` 路径借用点（调用级、作用域级、`guard` 语句、栈闭包捕获），其 `GcGuardV` 持有 `O` 的强引用（`KA`），`gc_roots.ts` 为其分配直接影子槽（`next/03 §8.6 #1`），在 `gcEnterGuard` 成功后立即写入 `O`，在 `gcExitGuard` 释放 `KA` 后立即置 `NULL`（两步间零安全点）。
   - **重要边界**：`for` 循环的 `next/03 §8.4` 脱糖中每轮迭代产出的循环元素绑定按 `direct_local` / `stack_local` 在迭代内层块结束时先析构再摘根；外层稳定根（`gen.ts:2770` `<gc for root>`）按 `temp_host` 在循环外层作用域结束时摘根。
4. **死槽置 `NULL` 时机**（§3.1 第 1、4 条，`W2-4`）：
   - 规范下界：`Moved` 死槽与离开词法生命期的槽位**不晚于其后首个分配安全点置 `NULL`**；
   - **v0.2 急切清零策略（零悬根窗口）**：
     - **`own x` 移交**：先把值写入目标槽（目标槽先受根保护），紧接着将 `x` 的影子槽置 `NULL`（复合宿主清空内部指针/缓冲，`trace_fn` 见空即返），两步间无安全点；
     - **三步覆写 `x = rhs`**（`core/02 §3.1 #7`）：① 求值 `rhs` 到临时根（旧 `x` 全程仍在根中）；② 将新值写入 `x` 并同步更新 `x` 的影子槽为新指针（若写 `null` 则置 `NULL`）；③ 析构旧值——若旧值为直接 `gc T`，影子槽已不含旧指针且 `gcRelease` 归零时进入非静止 `inFinalizer`，绝不成悬根；若旧值为含强 `gc` 的复合值（其用户 `drop` 钩子或非 `gc` 字段钩子可能触发静止安全点分配），在析构旧值期间须先为脱离的旧值挂接瞬态临时复合根（同 C99 `T old = x; x = rhs; T_drop(&old); unroot(&old);`），待 `dropValue(old)` 完毕后再原子摘除！
     - **临时值转交**：`rt.take(tempLoc)` / `rt.tend` / `rt.dropTempCells` 消费或析构临时槽后立即置对应临时影子槽 `NULL`；
     - **`drop x`**：先完成 `dropValue`，紧接着将 `x` 的影子槽置 `NULL` 或摘除复合根（零安全点间隔）。
5. **作用域退出逐变量先析构再摘根**（§3.1 第 7 条、06 号推演 R5、`B2` 定理 ③）：
   - 严禁在块头/函数尾声提前批量摘除影子帧或复合根！
   - 每个词法作用域退出（正常 `}`、`return`、`raise`、`?`、`break`、`continue`、`rt.unwindTo`）严格按声明逆序（LIFO）逐变量 `c` 执行两步原子序列：
     1. 若 `c.owned && c.state === "alive"`：执行 `dropValue(c.value, site)`（此期间 `c` 自身未析构的字段以及所有尚未轮到的前序变量**全部仍在根中**，若 `c` 的某个非 `gc` 字段钩子触发分配与收集，绝不会提前漂白任何未析构对象！）；
     2. 紧接着（**两步之间禁止任何分配安全点**）：若 `c` 绑定了直接影子槽则置 `slots[slotIdx] = null`；若 `c` 绑定了复合根则调用 `gcCompUnlink(rootNode)` 从双向链表 O(1) 摘除；
   - 仅当函数最外层作用域的全部变量都完成“先析构后摘根”之后，函数尾声才弹出整帧 `JnGcShadowFrame`（`shadow_top = frame.prev`）。

---

### 3.3 `gc_typeinfo.ts`：单一谓词、全类型合成法则与五类复合根宿主（B.3）

#### A. 单一谓词源（`next/03 §11` 第 1 条 GC-16）

`gc_typeinfo.ts` **唯一调用 `mayContainStrongGcType(predIdx, ty)`**（来自下沉后的 `sema/predicates.ts`），严禁在 `backend/lower/` 或 `backend/js/` 中另写第二套递归“是否含 `gc`”判定。

- `"no"` → `typeIdx = 0`（`{ kind: "none" }`），不生成 `trace_fn`/`detach_fn`，不登记复合根；
- `"yes"` → 按下列 7 条合成法则构造确定性 `GcTypeDesc`，按 `canonicalGcTypeKey` 去重登记进 `typeTable`；
- `"deferred"` → 对裸泛型形参 `T` 生成 `{ kind: "type_param", paramName, paramIdx }`（`jrt` 运行期查 `__td{i}.gcDesc`；C99 单态化后出现 `"deferred"` 直接抛内部断言失败关闭）；对未解析具体关联投影或未知外部名直接失败关闭（**绝不静默退化为 `"no"`**）。

#### B. 统一代数描述符 `GcTypeDesc`（`trace_fn` 与 `detach_fn` 100% 同源覆盖）

按 `next/03 §7` 规则 1–7 定义后端中立描述符 IR（同时作为 `jrt` 序列化到运行时的 `RuntimeGcTypeDesc` 契约，与 `C99` 生成静态 `T_trace` / `T_detach` C 函数的输入）：

```ts
export type GcTypeDesc =
  | { readonly kind: "none" }
  | { readonly kind: "gc_ref"; readonly nullable: boolean }                                   // 规则 1: gc U / gc? U / gc dyn / gc fn
  | { readonly kind: "heap_box"; readonly innerIdx: number }                                  // 规则 2: heap B / heap? B -> push_custom 到 MarkStack（严禁对 Box 本体调 visit！）
  | { readonly kind: "struct"; readonly typeKey: string; readonly fields: readonly { readonly name: string; readonly descIdx: number }[] } // 规则 3: 仅列 GcTrace 字段
  | { readonly kind: "tuple"; readonly items: readonly { readonly index: number; readonly descIdx: number }[] }                            // 规则 3: 仅列 GcTrace 分量
  | { readonly kind: "array"; readonly len: number | null; readonly elemIdx: number }         // 规则 3: [N]T
  | { readonly kind: "enum"; readonly typeKey: string; readonly variants: readonly { readonly name: string; readonly payloadKind: "tuple" | "record"; readonly fields: readonly { readonly key: string | number; readonly descIdx: number }[] }[] } // 规则 4: 按判别式仅追踪活跃变体
  | { readonly kind: "nullable"; readonly innerIdx: number }                                  // 规则 4: 非 gc 复合体的 T?（如 (gc A, i64)?）
  | { readonly kind: "result"; readonly okIdx: number }                                       // 规则 4: T ! E（错误载荷 TrivialCopy ∧ Send，永不含 gc，仅追踪 ok 分支）
  | { readonly kind: "whitebox"; readonly container: "Vec" | "SlotBuf" | "VecDeque" | "HashMap" | "LruCache"; readonly elemIdx: number; readonly valIdx?: number } // 规则 5: 活跃槽 [0..len) / 已占用槽位
  | { readonly kind: "closure_env"; readonly closureId: string; readonly slots: readonly { readonly envIdx: number; readonly name: string; readonly descIdx: number }[] } // 规则 6: 栈闭包 / heap fn / gc fn 环境槽
  | { readonly kind: "erased_heap_dyn"; readonly traitKey: string }                           // 规则 7: heap dyn Trait（读 Box/vtable 头具体 typeIdx；为 0 即空操作）
  | { readonly kind: "erased_heap_fn" }                                                       // 规则 7: heap fn（读 HfnV/环境盒头具体 closure_env typeIdx；为 0 即空操作）
  | { readonly kind: "type_param"; readonly paramName: string; readonly paramIdx: number };   // jrt 泛型字典位（__td{i}.gcDesc）；C99 单态化后禁现
```

**同源双用保证（`next/03 §7`）**：同一份 `GcTypeDesc` 同时驱动 `traceByDesc` 与 `detachByDesc`：
- `traceByDesc` 到达 `gc_ref` 叶子槽位时调用 `visit(slot)`；到达 `heap_box` / 嵌套容器元素时调用 `pushCustom(val, innerDesc)` 入显式 `MarkStack`（$O(1)$ 调用栈深度）；
- `detachByDesc` 沿**完全相同的结构路径**（同样使用显式工作栈，不靠递归防深 `heap` 链爆栈）到达每个 `gc_ref` 叶子槽位时调用 `onEdge(slotRef)`：若槽指向黑集 $M$ 则 `rc--` 并置槽 `null`，若指向白集 $W$ 则只置槽 `null` 不动 `rc`；**绝不释放 `heap B` / `Vec` / `SlotBuf` 原生壳**（原生壳留给第 5 步原生 teardown）；
- **非拥有视图类型（`TypeSlice` `[]T`、栈 `TypeDyn`、借用 `TypeFn` 形参）**：因 `E0203` 禁止视图驻留 `struct`/`enum`/`heap`/`gc`，它们永远不会出现在对象内部；在栈局部/形参位，它们是借用视图、不拥有 `rc` 份额（其所有权宿主已在对应帧登记为根），`gc_typeinfo` 对其栈槽映射为 `kind: "none"`（唯独栈闭包构造 `ClosureExpr` 的环境本身按规则 6 生成 `closure_env` 并登记为第 1 类复合根）；若 `--unchecked` 绕过 `E0203` 令视图进入 `detach_fn` 目标，抛内部断言失败关闭。
- **`String`、错误类型、`gc(weak) T`、`handle(own) T` / `handle T`、`BumpArena` / `arena` 族、`raw T`**：`mayContainStrongGcType` 均为 `"no"` → `typeIdx = 0`（不追踪、不拆边）。

#### C. `next/03 §3.2` 五类复合根宿主 `v0.2` 范围与失败关闭矩阵

| 编号 | 宿主类别（`next/03 §3.2`） | `v0.2`（`S2.6`）是否在范围 | 实现机制 / 范围外失败关闭方式 |
| :-: | :--- | :---: | :--- |
| **1** | **同步栈帧局部复合变量**（含结构体、元组、定长数组、`enum`、`T?`、`T ! E`、`Vec`/`SlotBuf`、栈闭包环境、无名跨安全点复合临时） | **✅ 范围内** | 声明/构造时 `gcCompLink(cell, typeIdx)` 头插入 `compositeRootsHead`；`own` 移走时宿主置空（`trace_fn` 见空即返）；作用域出口逐变量先 `dropValue` 后 `gcCompUnlink`（O(1) 双向链表摘除，不误剪内层节点） |
| **2** | **异步续体帧复合字段**（`async fn` 状态机帧） | **❌ 范围外（`v0.4`）** | 前端 `E0109` 门控；`lower/gc_roots.ts` 遇 `FnDecl.isAsync === true` 或 `AwaitExpr` 抛 `LowerUnsupportedError("async 帧复合根属 v0.4")` 失败关闭 |
| ~~**3**~~ | ~~`BumpArena` 区域宿主~~ | **已移除（规范）** | `ArenaStorable ⟹ ¬GcTrace`（`E0327`），编号保留不重排；`gc_typeinfo` 恒返回 `typeIdx = 0` |
| **4** | **`@tls static`**（直接 `gc T` 与复合 `GcTrace`） | **❌ 范围外（依赖 `D274` 与 `v0.4`）** | 当前 `jrt` 未实现 `StaticDecl` 代码生成（台账 `D274` 开放）；`lower/` 扫描到 `StaticDecl` 若带 `@tls` 且 `MayContainStrongGc != "no"` 时记录 `unsupportedHost`，后端拒绝静默跳过并抛 `Unrunnable` 失败关闭 |
| **5** | **域级统一句柄表**（`HandleTable`，含 `Live` 与 `Deferred` 表项） | **✅ 范围内** | `beginGcDomain` 时自动挂入域级单一复合根节点 `hostKind: "handle_table"`；追踪时遍历 `htab.entries` 中全部 `state === "Live" \|\| state === "Deferred"` 项（严格对齐 `B2` `isHandleRootB`），按 `HandleEntry.gcTypeIdx` 穿透追踪；主柄 `handle(own) T` 本身 `typeIdx = 0` 不二次追踪 |
| **6** | **纤程局部区**（`FiberLocal<T>`） | **❌ 范围外（`v0.4`）** | 前端 `E0109` 门控（`DEFERRED_HOSTS`）；`lower/gc_typeinfo.ts` 遇 `FiberLocal` 宿主或类型名抛 `LowerUnsupportedError("FiberLocal 复合根属 v0.4")` 失败关闭 |

#### D. 栈闭包环境与四类擦除载体处理细则

| 载体 | 持有位置表现 | 内部对象 / 环境追踪方式 | `detach_fn` 行为 |
| :--- | :--- | :--- | :--- |
| **栈闭包** `fn[copy g, mut x = o.f](...)` | 所在栈帧第 1 类复合根（或 `copy` 捕获已拆为外层帧 `direct_local`/`stack_local` 槽 + `rt.stackFn` 的 `KA` 守卫槽） | 对 `copy` 捕获槽按各自类型登记进外层影子帧/复合根；对 `stackFn` 环境中的 `GcGuardV`（`hasKa: true`）按 `temp_ka_guard` 登记为直接根 | 栈闭包不驻留托管堆（`E0203` 禁入 `gc`），若 `--unchecked` 绕过则失败关闭断言 |
| **`heap fn(...)`** | `Box` 包裹 `HfnV`；外层描述符为 `erased_heap_fn` | `Box` 创建时（`rt.boxFn(fn, env, site, envTypeIdx)`）在 `HfnV` 上附着合成 `closure_env` 的 `envTypeIdx`；`trace_fn` 遇 `erased_heap_fn` 读 `hfn.envTypeIdx`（为 `0` 即空操作），非 `0` 则将 `{ value: hfn.env, desc: typeTable[envTypeIdx] }` 压入 `MarkStack` | 沿同一 `envTypeIdx` 拆清 `hfn.env` 中的强 `gc` 槽，不释放 `Box` 与非 `gc` 捕获（留给原生 teardown） |
| **`gc fn(...)`** | `GcRefV`（直接 `gc_ref` 槽） | `rt.gcFn(fn, env, site, envTypeIdx)` 将 `GcObj.typeIdx` 设为合成 `closure_env` 的 `envTypeIdx`；从 `MarkStack` 弹出该 `GcObj` 时直接查 `typeTable[obj.typeIdx]` 追踪 `hfn.env` | 沿 `typeTable[obj.typeIdx]` 拆清 `hfn.env` 中的强 `gc` 槽 |
| **`heap dyn Trait`** | `Box`；外层描述符为 `erased_heap_dyn` | `rt.box(tn, v, site, innerTy, concreteGcTypeIdx)` 在 `Box` 上记录具体类型 `concreteGcTypeIdx`（对应 C99 vtable 头部 `trace_fn`/`detach_fn`；不含 `gc` 时为 `0`）；`trace_fn` 遇 `erased_heap_dyn` 读 `box.gcTypeIdx`，非 `0` 则 `pushCustom(box.cell.value, typeTable[box.gcTypeIdx])` | 沿同一 `box.gcTypeIdx` 拆清 `box.cell.value` 中的强 `gc` 槽，不释放 `Box` 本身 |
| **`gc dyn Trait`** | `GcRefV`（直接 `gc_ref` 槽） | 擦除不改变底层 `GcObj`，`GcObj.typeIdx` 在 `rt.gcAlloc` 创建时已固定为具体类型 `T` 的 `typeIdx`；从 `MarkStack` 弹出时直接查 `typeTable[obj.typeIdx]`，零额外间接 | 同左，直接按 `typeTable[obj.typeIdx]` 拆边 |

---

### 3.4 导入方向常驻守卫（B.4）

- **落点**：新增独立只读门禁脚本 **`compiler/tools/lower_import_guard.ts`**，接入 `compiler/tools/regress.ts` 作为常驻项 **`E43`（降级层与运行时导入方向守卫）**，同步登记至 `docs/design/specs/tests/regression_catalog.md` §1（与 `E37` `state_guard.ts`、`E40` `bound_entry_guard.ts` 同架构；`jrt_tests.ts:1915` 既有测试保留或委托同口径断言）。
- **扫描方式**：剥离 `//` 与 `/* ... */` 注释后，扫描全部静态 `import ... from "..."`、`import type ... from "..."`、`export ... from "..."` 与动态 `import("...")`（覆盖相对路径与目录穿越，按规范化仓库相对路径判定，防止 `../verify` / `../../verify` 绕过），并**区分值导入与纯类型导入（`import type`）**。
- **强制规则矩阵**：

| 目标目录 / 文件 | 禁止导入的目标（违规即报错） | 允许导入范围 |
| :--- | :--- | :--- |
| **`compiler/src/backend/lower/**`** | `src/verify/**`、`src/sema/check.ts`、`src/backend/js/**`、`src/backend/c99/**`、`runtime/**`（值导入与 `import type` 一律禁止） | `src/core/**`、`src/frontend/{span,ast_printer}.ts`、`src/sema/{builtins*,builtin_index,type_names,bound_alias,predicates,type_subst,type_id}.ts`、`src/backend/lower/**` |
| **`compiler/runtime/{gc_rt,gc_audit,golden_stream}.ts`** | `src/**`（任何编译器源码，含 `import type`）、`node:*`（除纯类型/无副作用需要外） | 仅 `runtime/*.ts` 互导（锁死护栏 `G1`：`gc_audit.ts` 在模块级就不可能接触 `backend/lower/`！） |
| **`compiler/runtime/arena_rt.ts`** | 所有来自 `src/**` 的**值导入**；以及来自 `src/verify/**`、`src/backend/**`、`src/sema/**` 的**全部导入（含 `import type`）** | `runtime/*.ts` 互导 + 仅限来自 `src/core/**` 的纯类型导入 `import type`（兼容既有 `compiler/runtime/arena_rt.ts:30` `import type { ArenaOpKind } from "../src/core/arena_access.ts"`） |
| **`compiler/runtime/jrt.ts`** | `src/verify/**`、`src/backend/**`、`src/sema/check.ts`（值导入与 `import type` 一律禁止） | `runtime/*.ts`、`src/core/{ast,arena_access,builtin_precond_hosts}.ts`、`src/sema/{builtins.gen,builtin_index}.ts` |
| **`compiler/src/core/**`** | `src/verify/**`、`src/sema/**`、`src/backend/**`、`runtime/**` | `src/core/**`、`src/frontend/{span,surface_ast}.ts` |
| **`compiler/src/backend/js/**`** | `src/verify/{safe_attr,arena,ownership_checker,borrow_cfg,gc}/**`（禁止导入任何检查器规则/结论模块） | `src/backend/lower/**`、`src/core/**`、`src/sema/**`、`runtime/jrt.ts` 等（既有 `gen.ts:80,82` 显式白名单登记，附理由） |

- **失败报错格式**（退出码 `1`，`regress.ts` `E43` 变红）：
  ```text
  lower_import_guard：发现 N 处违反架构导入方向的导入：
    - src/backend/lower/gc_roots.ts:12 -> ../../verify/ownership_checker.ts（规则：backend/lower/ 禁止导入 verify/）
  ```

---

### 3.5 `backend/js/gen.ts` 消费 `lower/` 的方式与单一真值源清理（B.5）

1. **调用时机**：在 `JsGen.generate()`（`gen.ts:445-485`）完成 `collect()`、`classifyTypeAliases()` 与就地定型 `checkDeclRules`（`gen.ts:467-478`）之后、开始发射任何代码之前，**调用一次 `this.gcLower = lowerModuleGc(...)`**；
2. **模块头发射**：遍历 `this.gcLower.typeTable`，在 `install(rt, J)` 开头发射 `rt.defineGcType(idx, descJson)`（与现有 `rt.defineType` 并列，位于 `gen.ts:482` 附近）；
3. **函数/闭包/测试块消费 `FnShadowPlan`**：
   - `emitFn`（`gen.ts:1567`）、`closure`（`gen.ts:1850`）与 `emitTest`/`emitAssert`（`gen.ts:2041-2090`）从 `this.gcLower.fnPlans.get(node)` 取 `plan`；
   - 若 `plan.needsShadowFrame`：序言发 `const $sf = rt.gcShadowPush(fnName, count, slotNames, st)`；每处绑定/覆写/移交/临时根同步发 `rt.gcShadowSet($sf, slotIdx, val)`（并调用 `rt.gcShadowBindCell($sf, slotIdx, cell)` 登记 `jrt` 侧宿主 `Cell`，供 §4.2.B 悬根死槽核对）或 `rt.gcCompLink(cell, typeIdx, hostKind, name, st)`；
   - 作用域退出不手工批量拆根——`jrt.ts` 的 `Cell` 附着其绑定的 `{ shadowFrame, slotIdx }` 或 `{ compRoot }`，`rt.exit`（`jrt.ts:1885-1905`）、`rt.unwindTo`（`:1908`）、`rt.tend`（`:3399-3411`）、`rt.dropCell`（`:1982-1992`）一律改为“先析构、再在 `finally` 置 `moved`/`dead`、移出作用域/临时栈并立即原位摘除该变量的根”（天然保证逐变量先析构后摘根，覆盖 `}`/`return`/`raise`/`?`/`break`/`continue` 全部出口零遗漏）；对 `assign`/`lwrite`/`gcOverwriteInPlace`/`dropDetachedCells`/`finishHandleDestroy` 中脱离原宿主的含 `gc` 复合旧值，在 `dropValue` 期间同步以瞬态 `stack_temp` 复合根（沿用原 `typeIdx`）保活并在 `finally` 摘除；
   - `emitReturnCode`（`gen.ts:2008-2037`）：若 `plan.returnTransitRoot !== null`，计算 `v` 后**同步执行两侧双轨保活**：① `jrt` 侧调用 `rt.pushReturnTransit(v, st)` 将 `v` 压入 `jrt` 唯一在途登记栈 `rt.inFlightOwners`（供 `gc_audit.ts` 独立真值扫描，绝不读取 `lower/` 的 `__ret_slot`）；② `lower/` 侧同步把 `v` 挂入本帧 `__ret_slot`（或返回复合根）；待 `ensures` 与 `rt.unwindTo` 全部退出完毕、执行 `rt.gcShadowPop($sf, st)`（此时至调用方接收槽之间零分配安全点）后，调用 `rt.popReturnTransit(st)` 取回并返回 `v`；
4. **分配点消费 `typeIdx`（与 `JRT-INV-1` 对齐）**：
   - `new gc T { ... }`（`gen.ts:3793`）：若载荷 `v` 自身可能含强 `gc`，先暂存入 `rt.tmp(v)`（同时受 `jrt` `rt.temps` 与 `lower/` `temp_ctor_field` 根保护），再调用 `rt.gcAllocFromLoc(tn, vLoc, st, innerSlotArg, typeIdx)`——运行时先在静止安全点跑压力审计（此时 `v` 完好位于 `rt.temps` 与 `lower/` 临时根中），再原子执行 `rt.take(vLoc)` 移入新 `GcObj`；纯单测直调 `rt.gcAlloc(tn, v, st, innerSlotArg, typeIdx)` 时，`gcAlloc` 在审计期间将 `v` 临时压入 `rt.inFlightOwners`；
   - `new gc fn[...]`（`gen.ts:3780-3781`）：同理将 `{ k: "hfn", fn, env }` 暂存进 `rt.tmp(...)`（受 `rt.temps` 与 `lower/` `temp_ctor_field` 保护）后调用 `rt.gcFnFromLoc(hfnLoc, st, envTypeIdx)`，先审计再移动入新 `GcObj`；纯单测直调 `rt.gcFn(fn, env, st, envTypeIdx)` 时，`gcFn` 将 `env` 单元临时压入 `rt.inFlightOwners`；
   - `rt.box(tn, v, st, innerSlotArg, concreteGcTypeIdx)`（`gen.ts:3794`）与 `rt.boxFn(cl.fn, cl.env, st, envTypeIdx)`（`gen.ts:3780-3781`）；
   - `rt.newHandle(tn, v, st, innerSlotArg, payloadGcTypeIdx)`（`gen.ts:3791`）；
5. **单一真值源清理**：删除 `gen.ts` 中迁入 `lower/gc_guards.ts` 的 `asStrongGcForProjection`、`peelLastGcEdge`、`peelGcForIter`、`peelGcForPrefix`、`resolveMethodSelfMode`、`findTraitNamesMethodSelfMode`、`advanceLValueTy`、`peelLastGcEdgeInLValue`、`isNarrowPlacePath`、`extractGcNarrowTarget`、`closureHasGcBorrowCaptures`（共约 260 行），`gen.ts` 仅读取 `this.gcLower.guardSites` 发射 JS 守卫调用；**`gen.ts` 中严禁残留第二份 `MayContainStrongGc` 判定、影子槽布局或 `O` 定位代码**。

---

## 4. `jrt` 审计模式、四项独立审计与 `B2` 衔接（对应交接单 C.1～C.6）

### 4.1 审计模式数据结构与开关策略（C.1）

在 `compiler/runtime/gc_rt.ts` 中扩展（全部归属每 `test` 独立的 `JnGcHeapDomain`，零模块级可变状态，`E37` 安全）：

```ts
export interface JnGcShadowFrame {
  readonly id: number;
  readonly fnName: string;
  readonly site: string;
  readonly prev: JnGcShadowFrame | null;
  readonly count: number;
  readonly slots: (GcObj | null)[];       // 长度 === count；死槽置 null
  readonly slotNames: readonly string[];
  readonly slotKinds: readonly string[];
  /** jrt 侧可选槽位绑定（指向对应的 jrt Cell：局部、形参 Loc、临时、KA 守卫或返回途中 Cell）；
   *  仅由 jrt 自身维护，绝不读取 lower/ 产物，供悬根判据 ③ 独立核对死槽与 mut 覆写同步 */
  readonly boundCells: (Cell | null)[];
  popped: boolean;
}

export type CompositeRootHostKind = "stack_local" | "stack_param" | "stack_temp" | "stack_closure_env" | "handle_table";

export interface JnGcCompositeRoot {
  readonly id: number;
  readonly hostKind: CompositeRootHostKind;
  readonly hostName: string;
  readonly site: string;
  /** 第 1 类为持有值的 Cell；第 5 类为 HandleTable 引用 */
  readonly target: Cell | HandleTableAuditView;
  readonly typeIdx: number;               // 第 5 类句柄表固定为 -1（按表项各自的 gcTypeIdx 分派）
  prev: JnGcCompositeRoot | null;
  next: JnGcCompositeRoot | null;
  unlinked: boolean;
}

export type GcMarkWorkItem =
  | { readonly kind: "gc_obj"; readonly obj: GcObj }
  | { readonly kind: "custom"; readonly value: Value; readonly typeIdx: number };

export type GcAuditMode = "off" | "normal" | "stress";

export interface GcAuditStats {
  safepointChecks: number;
  totalMarkedCount: number;
  missedRoots: number;
  danglingRoots: number;
  missedTraces: number;
  missedDetaches: number;
}
```

- **默认模式、分单切换与 CLI 耗时影响**：
  - **分单切换节奏**：在 `S2.6-2b` 单独合入阶段（此时 `gen.ts` 尚未接通影子帧发射），`RuntimeOptions.gcAuditMode` 先默认为 **`"off"`**，并在 `S2.6-2b` 单测与 `E18` `B2` 24 向量回放中显式启用 `"normal"`/`"stress"`，确保既有回归在 `S2.6-2b` 单独落地时 100% 全绿；在 **`S2.6-3`** 接通 `gen.ts` 与 `ref_exec.ts`/`fuzz.ts` 分类的同一批次里，将 `RuntimeOptions.gcAuditMode` 的默认值统一翻转为 **`"normal"`**；
  - **包含 `jenny run` CLI 在内的统一默认口径**：`S2.6-3` 落地后，`regress`、`ref_exec`、`fuzz` 与 **`jenny run` CLI** 共享同一默认 **`gcAuditMode: "normal"`**，CLI 同时提供 `--gc-audit=off|normal|stress` 显式覆盖开关；
  - **零非 GC 税快路径**：对未分配任何 `gc` 对象的程序（`domain.allObjs.length === 0`），快路径直接跳过（0 次遍历、0 ms 开销，无全民税）；
  - 对含 `gc` 对象的程序：`"normal"` 模式在每第 $2^k$ / 每 64 次 `gcAlloc`、显式 `rt.gcAuditNow()` 以及 `endGcDomain` 之前触发完整四项独立审计；对全量 `regress` 耗时增量：**目标值（待实测）< 5%（预计 < 0.3 秒）**；
  - `"stress"` 模式在**每一次静止分配安全点（每次 `gcAlloc`/`gcAllocFromLoc`/`gcFn`/`gcFnFromLoc`）**运行完整四项独立审计，用于 `S2.6` 复合根全矩阵、撤回变异与 GC 模糊测试；耗时：**目标值（待实测）专项矩阵 < 3 秒**。

---

### 4.2 四项独立审计精确定义与独立真值来源（C.2，护栏 `G1`）

#### A. 独立真值来源（零复用 `lower/` 产物）

`compiler/runtime/gc_audit.ts`（受 `E43` 禁止导入 `backend/`）仅通过只读快照视图 `RuntimeAuditView` 读取 `jrt` 自身的抽象机内存状态：

1. **全量存活托管对象集**：`LiveGc = domain.liveObjs`（由 `gcAlloc` / `gcRelease` 独立维护）；
2. **独立结构遍历器 `jrtExtractTrueGcSlots(v: Value, ownerPath: string)`**（只按 `jrt.ts` 运行期值标签 `v.k` 分派，绝不查 `typeTable` / `GcTypeDesc`）：
   - `v.k === "gc"` → 产出一个强边槽位 `{ slotId, target: v.obj, path }`（**停止深入 `v.obj.cell`**）；
   - `v.k === "gc_guard"` → 若 `!v.released && v.hasKa`，产出强边槽位 `{ slotId, target: v.obj, path }`；
   - `v.k === "box"` → 若 `v.res.live && v.cell.state === "alive"`，递归进入 `v.cell.value`（自动穿透 `heap B` / `heap dyn` / `heap fn`）；
   - `v.k === "rec"` → 遍历 `!v.mv.has(k)` 的全部字段值递归；
   - `v.k === "enum"` → 遍历 `v.mv?.has(String(i)) !== true` 的全部载荷元素递归；
   - `v.k === "vec"` → 若 `v.buf.res.live`，遍历 `v.buf.cells` 中 `c.state === "alive"` 元素递归；
   - `v.k === "slotbuf"` → 若 `v.res.live`，遍历 `v.cells` 中 `c !== null && c.state === "alive"` 槽位递归；
   - `v.k === "res"` → 若 `v.mv !== true`，递归进入 `v.v`；
   - `v.k === "hfn"` → 遍历 `v.env` 中 `c.owned && c.state === "alive"` 单元递归；
   - `v.k` ∈ `{"handle", "gc_weak", "arena", "arena_ptr", "guard", "str", "view", "loc", "int", "char", "tdict"}` 或原始值 → 0 条强边（`handle(own)` 不在此处深入，其载荷由下方句柄表根直接覆盖，与 `GcCycleAudit.lean` 完全同构）；
   - 任何未识别 `v.k` → **立即抛 `assertion` 失败关闭**。
3. **结构性不变式 `JRT-INV-1`（`jrt` 强边所有权单一归属分区公理，取代逐窗口列举；严格保持护栏 `G1`）**：
   > **不变式声明（`JRT-INV-1`）**：在任意静止安全点（`!domain.closed && !domain.destroying && !domain.inFinalizer && domain.destroyQueue.length === 0`），每一个仍持有强 `gc` 引用计数（`rc`）份额的存活 `Value`（无论位于落定变量、参数交接、返回中值还是正在析构/等待析构的局部变量、临时值、覆写旧值、容器元素或句柄载荷），**必须且只能归属于 `jrt` 自身以下五个互不相交、合起来完备的自有登记处之一**（绝不读取 `backend/lower/` 产物）：
   > - **登记处 ① `rt.scopes`**：所有仍在作用域栈内且 `c.owned && !c.dead && c.state === "alive"` 的单元；
   > - **登记处 ② `rt.temps`**：所有仍在语句临时栈内且 `c.owned && !c.dead && c.state === "alive"` 的单元；
   > - **登记处 ③ `rt.htab`**：所有 `(e.state === "Live" || e.state === "Deferred") && e.cell !== null && e.cell.state === "alive"` 的句柄表项；
   > - **登记处 ④ `domain.liveObjs`**：所有 `o ∈ domain.liveObjs` 的托管对象载荷 `o.cell.value`（作为堆内出边 `TrueOutEdges(o)`）；
   > - **登记处 ⑤ `rt.inFlightOwners`（`jrt` 唯一在途持有登记栈）**：条目为 `{ kind: "value", value } | { kind: "cells", cells: readonly Cell[] }`，仅收录**已脱离 ①～④、但尚未交接给新宿主且尚未析构完毕**的存活值。
   >
   > **互斥（零重复计数）铁律**：任一存活值在同一时刻只能处于 ①～⑤ 中的唯一一处——凡仍停留在原宿主（①～④ 或父容器）内的值，**不得重复压入 ⑤**；凡已脱离原宿主的值，**必须经单一入口压入 ⑤** 直到析构完毕或交接给新宿主。

   **`jrt` 从单一入口强制保证 `JRT-INV-1` 的四条机制（零散调用点无需逐个打补丁）**：
   - **机制 1（栈与临时退出改为“先析构再移出”——覆盖 `exit` / `tend` / `dropCell`）**：
     - `exit`（`jrt.ts:1885-1905`）：不再于 `:1886` 先 `this.scopes.pop()`，而是先读栈顶 `top = this.scopes[this.scopes.length - 1]`，先跑 `this.tend(top.tmp0, site)`（此时 `top` 内全部变量仍在登记处 ①），再按声明逆序循环处理栈顶单元 `c = top.cells[top.cells.length - 1]`——先以 `alreadyTracked = true` 调用 `this.dropValue(c.value, site, true)`（此期间 `c` 自身与前序尚未轮到的 `top.cells[0..i-1]` 全部保持在登记处 ①，且用户 `drop` 钩子自建的内层作用域压在 `top` 之上、退出时弹回 `top`），仅在 `finally` 中置 `c.state = "moved"; c.dead = true; c.gen++`、弹出 `top.cells.pop()` 并原子摘除 `c` 的影子槽/复合根；待 `top.cells` 清空后再从 `this.scopes` 弹出 `top` 并执行 `top.fence` 审计（异常退栈亦在 `finally` 中按引用安全摘除 `top`）；
     - `tend`（`jrt.ts:3399-3411`）：不再于 `:3401` 先 `this.temps.pop()`，而是先读 `c = this.temps[this.temps.length - 1]`，以 `alreadyTracked = true` 调 `this.dropValue(c.value, site, true)`（钩子内 `tmark()` 落在 `c` 之上，退出时弹回 `c`），仅在 `finally` 中置 `moved`/`dead`、弹出 `c` 并摘除临时根；
     - `dropCell`（`jrt.ts:1982-1992`）：`c` 在 `dropValue(c.value, site, true)` 期间保持于 `rt.scopes`，`finally` 中置 `c.state = "moved"; c.gen++` 并摘除根。
   - **机制 2（单一析构入口 `dropValue` + 批量单元入口 `dropDetachedCells`——无遗漏覆盖全部脱离值析构）**：
     - `dropValue(v: Value, site: string, alreadyTracked = false)`（`jrt.ts:2802-2954`）：**默认 `alreadyTracked = false`**——凡脱离原宿主后调用 `dropValue(v, site)` 的任意路径，都由 `dropValue` 自身在入口自动执行 `rt.inFlightOwners.push({ kind: "value", value: v })` 并在 `finally` 中弹出！由此自动覆盖 `assign`（`:1995-2005`）、`lwrite`（`:2043-2063`）、`gcOverwriteInPlace`（`gc_rt.ts:612`）、`finishHandleDestroy`（`:1759-1767`）、`copyValue` 回滚（`:2747, 2768`）、`discard`（`:6177`）、`dropVal`（`:3515`）、`enum` 局部移动丢弃（`:5931`）、内建前置条件清理（`:4810, 5306`）、复合赋值失败清理（`:1609, 1624`）以及未来新增的任何脱离值析构点；
     - `dropDetachedCells(cells: readonly Cell[], site: string)`：统一承载批量 `splice` 脱离容器的单元数组——覆盖 `dropValue` `case "vec"`（`:2882`）、`clearVec`（`:3073`）与 `truncateVec`（`:3110`）。入口将 `{ kind: "cells", cells }` 压入 `rt.inFlightOwners` 一次，逐项对 `c.state === "alive"` 调 `this.dropValue(c.value, site, true)` 并在每项 `finally` 置 `c.state = "moved"; c.dead = true; c.gen++`，循环结束在 `finally` 弹出批次；
     - **镜像保根（`lower/` 侧同步闭环）**：对脱离原宿主的含强 `gc` 复合值（`assign`/`lwrite`/`gcOverwriteInPlace` 旧值、`dropDetachedCells` 元素数组、`finishHandleDestroy` 载荷），在 `dropValue` 期间同步挂接瞬态 `stack_temp` 复合根（沿用原 `typeIdx`）并在 `finally` 摘除，与 C99 栈上保留旧值至析构完毕完全同构。
   - **机制 3（非析构在途交接与零安全点边界）**：
     - `emitReturnCode`（`gen.ts:2008-2037`）：`rt.pushReturnTransit(v, st)` / `rt.popReturnTransit(st)` 直接复用同一 `rt.inFlightOwners`（绝不读 `lower/` 的 `__ret_slot`）；
     - `new gc` / `new gc fn` 分配载荷：`gen.ts` 经 `rt.tmp(...)` 停放进登记处 ② 后调用 `rt.gcAllocFromLoc` / `rt.gcFnFromLoc`，先在静止安全点审计再原子 `rt.take` 移入新 `GcObj`（登记处 ④）；单测直调 `rt.gcAlloc` / `rt.gcFn`（`gc_rt.ts:301-315`、`jrt.ts:1358`）时，在审计调用前后将直传载荷/环境临时压入 `rt.inFlightOwners`（登记处 ⑤）；
     - 零安全点边界：`rt.box` / `rt.boxFn` / `rt.newHandle`（`gen.ts:3791, 3794`、`jrt.ts:2352`）不是 GC 分配安全点；`own` 实参在兄弟实参求值期驻留 `rt.temps`（`gen.ts:3815`），最终 `rt.take` 与被调方 `rt.decl` 之间零分配安全点。
   - **机制 4（部分析构值的精确计数口径——全分支统一“先传 `alreadyTracked = true` 递归、再在 `finally` 置移出标记”）**：
     - **第 1 阶段（用户钩子运行期，`rec` `:2818-2821` / `enum` `:2860-2865`）**：任何字段/载荷尚未析构，全部未移出字段仍持有 `rc` 份额，`jrtExtractTrueGcSlots` 全量计入；
     - **第 2 阶段（逐字段/逐元素析构期）**：对 `dropValue` 内所有复合分支统一规则——递归子析构时一律传 `alreadyTracked = true`（不重复压入 `inFlightOwners`），且**将移出标记放在 `finally`（子 `dropValue` 返回或抛 `Fault` 之后）**：
       - `rec`（`jrt.ts:2836-2852`）：将原 `:2839` 提前执行的 `v.mv.add(name)` 移入 `this.dropValue(v.f[name], site, true)` 后的 `finally { v.mv.add(name); }`（由此嵌套复合字段的钩子运行期间，该字段既在真值中被父 `v` 精确计入一次，又在 `lower/` 侧被 `traceByDesc` 继续保根，且异常退栈仍保证标记移出）；
       - `enum`（`:2866`）：补齐 `v.mv ??= new Set()`，递归 `this.dropValue(v.p[i], site, true)` 并在 `finally { v.mv.add(String(i)); }`；
       - `box`（`:2871-2874`）：递归 `this.dropValue(v.cell.value, site, true)` 并在 `finally { v.cell.state = "moved"; v.cell.dead = true; v.cell.gen++; }`；
       - `slotbuf`（`:2894-2903`）：递归 `this.dropValue(c.value, site, true)` 并在 `finally { c.state = "moved"; c.dead = true; c.gen++; v.cells[i] = null; }`；
       - `res`（`:2912`）：递归 `this.dropValue(v.v, site, true)` 并在 `finally { v.mv = true; }`；
       - `hfn`（`:2916-2924`）：递归 `this.dropValue(c.value, site, true)` 并在 `finally { c.state = "moved"; c.dead = true; c.gen++; }`；
       - `vec`（`:2882-2888`）：`buf.cells.splice(0)` 后父 `vec` 扫描产出 0 边，剩余未析构元素全部由 `dropDetachedCells(elems)` 经登记处 ⑤ 精确计入，每项完成后在 `finally` 置 `moved`/`dead` 扣除；
       - `gc_guard`（`:2939-2941`）：`gcExitGuard` 原子置 `v.released = true` 并减 `rc`，`jrtExtractTrueGcSlots` 即刻产出 0 边。
     - 以上全部移出标记（`rec.mv`、`enum.mv`、`box.cell.state`、`slotbuf.cells[i]`、`res.mv`、`hfn` `c.state`、`vec` `c.state`、`gc_guard.released`）均与第 2 条 `jrtExtractTrueGcSlots` 识别条件 100% 一一对应，确保部分析构的任意瞬间**零漏计、零重复计数**。

4. **三份独立真值集合与前置守恒断言（`FC-17` 诊断隔离）**：
   - **`TrueDirectRootEdges`（真实直接根边多重集）** = `jrtExtractTrueGcSlots` 扫描四处非堆 `jrt` 自有登记处：① `rt.scopes`；② `rt.temps`；③ `rt.htab`（`Live` 与 `Deferred`）；⑤ `rt.inFlightOwners`（逐项扫描 `value` 或 `cells` 中 `c.state === "alive"` 单元）。令 `TrueDirectRoots = set(TrueDirectRootEdges)`；
   - **`TrueOutSlots(o)` / `TrueOutEdges(o)`**：对登记处 ④ 的每个 `o ∈ LiveGc`，运行 `jrtExtractTrueGcSlots(o.cell.value)`；
   - **`TrueReachable`**：从 `TrueDirectRoots` 出发沿 `o → TrueOutEdges(o)` 做独立 BFS 所得闭包；
   - **步进守恒前置校验与诊断隔离（`B2` 定理 ①、`FC-14` + `FC-17`）**：在执行四项 `GC_AUDIT_*` 比对**之前**，先对每个 `o ∈ LiveGc` 计算 `TrueTotalInDeg(o) = countIn(TrueDirectRootEdges, o) + Σ_{g ∈ LiveGc} countIn(TrueOutEdges(g), o)` 并断言 `o.rc === TrueTotalInDeg(o)`。**一旦失配立即中断审计并抛 `host.assertion("GC_AUDIT_TRUTH_INCONSISTENT: ...")`**（附对象 ID、`rc`、`TrueTotalInDeg`、各登记处边数拆分，明确区分 `TrueTotalInDeg < rc`〔`jrt` 真值登记漏记在途持有者〕与 `TrueTotalInDeg > rc`〔`jrt` 真值重复计数/移出标记滞后或 `rc` 计数器偏差〕），**绝不继续输出任何 `GC_AUDIT_*` 违例**，防止把 `jrt` 真值侧缺口误报成 `backend/lower/` 降级缺陷！

#### B. 四项独立审计精确判据（新增 4 个 `ViolationKind`）

在 `compiler/runtime/jrt.ts:129` 的 `ViolationKind` 中新增：
`"GC_AUDIT_MISSED_ROOT" | "GC_AUDIT_DANGLING_ROOT" | "GC_AUDIT_MISSED_TRACE" | "GC_AUDIT_MISSED_DETACH"`（属 `jrt` 内部审计违例，不改 `next/08` `FaultCode`）。

| 审计项 | 被审计对象（`lower/` 产物） | 与独立真值的比对公式 | 失败条件与报告内容 |
| :--- | :--- | :--- | :--- |
| **1. 漏根**<br>`GC_AUDIT_MISSED_ROOT` | `domain.shadowTop` + `domain.compositeRootsHead` 经 `gcMarkFromRoots` 得到的 `DescDirectRoots` 与标记集 $M'$ | ① `MissedDirect = TrueDirectRoots \ DescDirectRoots`；<br>② 令 $U' = \text{LiveGc} \setminus M'$，按 `B2` 定理 ② 核查守恒方程：`∀ o ∈ U', TrueInternalInDeg(U', o) === o.rc` 且 `o ∉ TrueReachable` | `MissedDirect.size > 0` 或存在 `o ∈ U'` 满足 `TrueInternalInDeg(U', o) < o.rc`（排除已归类为漏追踪的情形）→ 抛 `Violation("GC_AUDIT_MISSED_ROOT")`，输出对象 ID、分配点与真实持有槽名 |
| **2. 悬根**<br>`GC_AUDIT_DANGLING_ROOT` | `domain.shadowTop` 全部非空槽位（连同 `jrt` 侧 `boundCells`）+ `domain.compositeRootsHead` 全部节点（含 `trace_fn` 首层返回） | 逐槽检查四条件：<br>① **已死/跨域目标**：`(o.flags & DEAD) !== 0 \|\| o.rc <= 0 \|\| o.domain !== domain \|\| !LiveGc.has(o)`；<br>② **过标记 / 不可达悬根（对齐 `B2` `M' ⊆ Reachable(s)` 与 `GCA-19/20`）**：`!TrueReachable.has(o)`（既兼容 `W2-4` 借用形参如 `f(a.b)` 与借用模式绑定所指的“间接可达但非 `TrueDirectRoots`”对象，又 100% 锁死 $M' \subseteq \text{TrueReachable}$，杜绝 `OVERMARK_MASKED_CYCLE`）；<br>③ **`jrt` 侧 `boundCells[i]` 死槽与写穿一致性核对（零 `lower/` 依赖）**：对每个 `slots[i] !== null && boundCells[i] !== null`，读取 `jrt` 自身 `cell = boundCells[i]`：<br>　- 若 `cell.dead \|\| cell.state === "moved" \|\| cell.state === "uninit"` → 死槽未置 `NULL`（即使 `o` 仍借他处可达亦当场拦截！）；<br>　- 若 `cell.state === "alive"`，解析该 `cell` 当前真实指向的 `GcObj`（`Loc` 经 `lread` 追踪、`GcGuardV` 在 `!g.released` 时取 `g.obj`、`GcRefV` 取 `v.obj`，其他非空/已释放为 `null`），若 `slots[i] !== actualObj` → 槽值陈旧失同步（同时严捉 `mut p: gc T` 覆写后漏刷影子槽！）；<br>④ **复合宿主失活/移交未清**：`r.hostKind !== "handle_table"` 时，若 `(r.target as Cell).dead === true` → `DEAD_COMPOSITE_HOST`；若 `(r.target as Cell).state === "moved"` 且 `trace_fn` 仍返回非空强边 → `STALE_COMPOSITE_NOT_CLEARED` | 任一条件命中 → 抛 `Violation("GC_AUDIT_DANGLING_ROOT")`，精确标明子码 `DEAD_TARGET` / `UNREACHABLE_TARGET` / `STALE_SLOT_NOT_NULLED` / `STALE_SLOT_MISMATCH` / `DEAD_COMPOSITE_HOST` / `STALE_COMPOSITE_NOT_CLEARED`、帧名、槽名与对象 ID |
| **3. 漏追踪**<br>`GC_AUDIT_MISSED_TRACE` | `domain.typeTable[o.typeIdx]` 与每个复合根 `r` 的 `traceByDesc` | 对**每个 `o ∈ LiveGc`**（含不可达环对象）与每个活复合根 `r`：<br>以多重集比较 `T = TrueOutEdges(host)` 与 `D = DescOutEdges(host)`（经 `MarkStack` 穿透 `heap_box`/`whitebox`/`erased_*` 产出） | `∃ x, count_T(x) > count_D(x)` → 抛 `Violation("GC_AUDIT_MISSED_TRACE")`（漏边）；`∃ x, count_D(x) > count_T(x)` → 抛 `Violation("GC_AUDIT_MISSED_TRACE", "多余伪边")` |
| **4. 漏拆边**<br>`GC_AUDIT_MISSED_DETACH` | `domain.typeTable[o.typeIdx]` 驱动的 `detachByDesc` | ① **每安全点非破坏性槽位对账**：对每个 `o ∈ LiveGc`，以只读回调 `onEdge(slotRef)` 跑 `detachByDesc(o)`（记录精确槽位标识 `(containerRef, fieldOrIdx)` 与 `targetObj`，不改写槽也不减 `rc`），与 `TrueOutSlots(o)` 逐槽精确比对集合相等性与无重复访问；<br>② **专项沙箱真拆演练**（`jrt_tests` / `GCA-03`）：在不可达环图上真实运行 `detachByDesc` 后，断言 `jrtExtractTrueGcSlots(o)` 为空（0 残留强边）、原生 `Box`/`Vec` 资源仍 `res.live === true`（未误拆原生壳），且黑集 $M$ 中每个对象 `rc > 0` | 存在真实强 `gc` 槽未被 `detachByDesc` 访问、误触非强 `gc` 槽或重复访问同一槽 → 抛 `Violation("GC_AUDIT_MISSED_DETACH")` |

> **为什么第 2 项（悬根）要拆成“条件 ② `o ∈ TrueReachable` + 条件 ③ `boundCells` 槽绑定核对”两道闸？**
> - 一方面，`W2-4` 要求所有强 `gc` 借用形参进本帧影子槽（如 `a: gc A` 后调用 `f(a.b)`，其中 `b: gc T` 由 `a` 拥有；`jrt` 在 `gen.ts:1702` / `jrt.ts:3210` 以 `Loc` 传借用形参，`jrtExtractTrueGcSlots` 对 `loc` 产出 0 条直接根边）。此时 `*a.b` 属于 `TrueReachable`（经 `a` 可达）但**不属于 `TrueDirectRoots`**；借用模式绑定（`match g.opt { some(x) => ... }`）同理。条件 ② 按 `o ∈ TrueReachable` 判齐，既零误报 `W2-4`，又严格满足 `GcCycleAudit.lean` 定理 ②（`:5863`）与反例定理 6（`:6865`，`GCA-19`/`GCA-20`）的数学前提 $M' \subseteq \text{Reachable}(s)$；
> - 另一方面，若某具名局部 `own x` 移走后未将影子槽置 `NULL`，即便其目标对象仍通过别处可达（满足条件 ②），条件 ③ 通过 `jrt` 侧 `boundCells[i]` 检查 `cell.state === "moved"` 或 `slots[i] !== actualObjOfCell(cell)`，依然 **100% 当场拦住**死槽未清零（`STALE_SLOT_NOT_NULLED`）与 `mut p: gc T` 覆写漏刷槽（`STALE_SLOT_MISMATCH`），同时全程零依赖 `lower/` 描述符！

#### C. `GC_AUDIT_*` 在差分测试与 Fuzz 中的分类口径（`ref_exec.ts` / `corpus.ts` / `fuzz.ts`）

`GC_AUDIT_MISSED_ROOT`、`GC_AUDIT_DANGLING_ROOT`、`GC_AUDIT_MISSED_TRACE`、`GC_AUDIT_MISSED_DETACH` 属于**编译器降级层或运行时审计自身的实现缺陷**，绝不是“负例语言程序被运行时成功拦截的内存违例”。在 `S2.6-3` 落地以下四条硬规则：

1. **绝不加入 `CAPTURE_TAGS` / `ARENA_CAPTURE_TAGS`**：`compiler/tools/ref_exec.ts:62, 65` 的捕错标签集合严禁收录任何 `GC_AUDIT_*` 前缀；
2. **共用判定助手**：在 `compiler/src/backend/js/corpus.ts` 新增导出 `isGcAuditViolation(o: TestOutcome): boolean`（`o.kind === "violation" && /^\[GC_AUDIT_[A-Z_]+\]/.test(o.detail)`）；
3. **`tools/ref_exec.ts` 主差分与 `--neg` / `--neg-arena`**：
   - 主差分（`E23`，`ref_exec.ts:208-211`）：无论检查器对该用例的结论是 `accepted`、`rejected` 还是 `knownGap`，只要参考执行出现任一 `isGcAuditViolation(o)`，一律抢先分流进独立的 **`auditDefects`** 桶并强制退出码 `1`——**严禁被 `:211` 的 `rejectedBad` 吞掉，也不得被 `:209` 的 `knownGap` 豁免**；
   - `--neg` / `--neg-arena` 负例门禁：`GC_AUDIT_*` 不算 `captured`，按审计缺陷计入失败并强制退出码 `1`；
4. **`tools/fuzz.ts`（`E24`）**：在 `fuzz.ts:1364-1375` 无论变异体为 `accepted` 还是 `rejected`，只要运行期出现 `isGcAuditViolation(o)`，**不得归入 `:1375` 的 `stat.rejectedBad`**，一律记入独立 `auditDefects` 列表并强制退出码 `1`。

---

### 4.3 触发点（C.3）

- **静止安全点前提（对齐 `next/03 §6.1 #2`、`GcCycleAudit.lean` `DestroyQueueEmpty` 与 `JRT-INV-1`）**：
  - 仅在 `!domain.closed && !domain.destroying && !domain.inFinalizer && domain.destroyQueue.length === 0` 时触发自动安全点审计（归零级联析构中途堆处于瞬态，不允许触发收集或审计，符合 `next/03 §6.1 #2`）；
  - 析构钩子内部执行新的 `gcAlloc` 时（无论是来自 `exit` 作用域退出、`tend` 语句临时、`dropCell`、`assign`/`lwrite` 覆写旧值、`clearVec`/`truncateVec`/`dropValue("vec")`、`finishHandleDestroy` 还是嵌套复合字段的用户 `drop` 钩子）：因触发者并非 `gc` 对象归零队列中的对象，`domain.inFinalizer === false && domain.destroyQueue.length === 0` —— **栈上/容器/覆写旧值用户 `drop` 钩子内的 `gcAlloc` 均是完全合法的静止安全点**，压力模式会在此处立即执行 `FC-17` 真值守恒前置检查（由 `JRT-INV-1` 保证真值零漏计、零重复计数）并运行四项审计，精确检验 `next/03 §3.1 #7` 与 `B2` 定理 ③（正确先析构后摘根时 0 报告通过；错误先摘根再析构时当场抓出 `GC_AUDIT_MISSED_ROOT`）！
- **压力模式（`gcAuditMode === "stress"`）**：在**每一次 `gcAllocFromLoc` / `gcFnFromLoc` 分配前**（载荷/环境已驻留 `rt.temps` 与 `lower/` 临时根、`rt.take` 尚未移走之前），以及单测直调 `gcAlloc` / `gcFn` 时（由 `jrt` 临时压入 `rt.inFlightOwners`），加上显式 `rt.gcSafepoint` 处，按“先 `FC-17` 守恒校验、再四项审计”顺序执行完整独立审计。
- **正常模式（`gcAuditMode === "normal"`，`S2.6-3` 起为 `Runtime`、`regress`、`ref_exec`、`fuzz` 与 `jenny run` CLI 的统一默认模式；CLI 支持 `--gc-audit=off|normal|stress` 覆盖）**：在 ① `gcAlloc`/`gcFn` 计数达 $1, 2, 4, 8, 16, 32, 64, 128, \dots$（前 8 次加每 64 次抽样）；② `endGcDomain` 进入清理前；③ 显式 `rt.gcAuditNow(site)` 调用处执行四项审计。

---

### 4.4 与 `B2`（`GcCycleAudit.lean` & `gc_cycle_audit_cases.json`）的衔接（C.4）

#### A. 审计判据与已证定理逐条对应表（`formal/JennyCore/GcCycleAudit.lean` @ `HEAD = b00515e9`）

| `GcCycleAudit.lean` 定理名与行号 | 定理数学陈述摘要 | `S2.6` 运行时审计判据对应 |
| :--- | :--- | :--- |
| `rc_step_preserves_cross_domain_indegree` (`:5856`) | 对任意可达状态 `s` 与活对象 `o`，`rcFieldOf s o = totalInDeg s o`（涵盖影子槽、栈复合、`GcObj`、`UniqueBox`、`Live`/`Deferred` 句柄表 5 类持有位置） | `gc_audit.ts` 前置步进守恒校验：`∀ o ∈ LiveGc, o.rc === TrueTotalInDeg(o)` |
| `audit_equation_characterizes_unreachable_cycles` (`:5863`) | 在 `ReachableState s ∧ AllLiveRooted s` 且 `M' ⊆ Reachable(s)` 下，`∀ o ∈ U', rc(o) = internalInDeg(U', o)` 当且仅当 `∀ o ∈ U', ¬Reachable(s, o)` | `gc_audit.ts` 审计方程总判据：`allBalanced ↔ unreachableClean`（前提 `allMarkedReachable` 由悬根审计锁住） |
| `audit_imbalance_of_missed_reachable` (`:5871`) | 只要存在可达对象落入 `U'`，必存在 `u ∈ U'` 满足 `internalInDeg(U', u) < rc(u)` | 漏根 / 漏追踪必然检出严格失衡对象（非空 `imbalanced`） |
| `missed_root_implies_strict_imbalance` (`:5879`) | 遗漏任何直接根（影子槽 / 栈复合 / 活跃句柄或其直属盒）进入 `U'`，该对象本身严格失衡 | **审计 1（漏根）**：覆盖向量 `GCA-14`、`GCA-15`、`GCA-17` |
| `missed_deferred_handle_implies_strict_imbalance` (`:5893`) | 遗漏 `Deferred` 句柄槽（直接边或句柄所属独占盒载荷边）必导致严格失衡 | 第 5 类复合根必须同时扫描 `Live` 与 `Deferred` 表项；覆盖向量 `GCA-12`、`GCA-13`、`GCA-16`、`GCA-24` |
| `missed_box_penetration_implies_strict_imbalance` (`:5923`) | 遗漏穿透活独占盒（宿主为栈复合 / 活跃句柄 / 可达 `GcObj`）必导致 `U'` 存在严格失衡对象 | **审计 3（漏追踪）** + `MarkStack` `heap_box` 穿透；覆盖向量 `GCA-07`～`GCA-10`、`GCA-18` |
| `fallback_sweep_surviving_rc_pos` (`:5996`) | 静止全入根安全点上，`detachWhiteEdges` 拆完白集 `W` 及其所属盒强边后，所有黑集存活对象 `u ∈ M` 仍满足 `0 < rcFieldOf u` | **审计 4（漏拆边）** 沙箱真拆验证 + `S2.7` 清扫后置不变式；覆盖向量 `GCA-03` |
| `counterexample_overmark_breaks_audit_iff` (`:6865`) | 破坏 `M' ⊆ Reachable(s)` 的过标记会使审计充要性失效（半环失衡 `GCA-19`、全环掩盖垃圾环 `GCA-20` `OVERMARK_MASKED_CYCLE`） | **审计 2（悬根）** 独立校验 `o ∈ TrueReachable`（锁死 `M' ⊆ TrueReachable`）与 `jrt` 侧 `boundCells` 死槽/写穿核对 |
| `unroot_after_drop_necessary_and_sound` (`:6712`，合 `:6606`/`:6639`/`:6687`) | `dropThenUnroot` 对任意作用域退出计划零故障且 `noPrematureWhiteSweep = true`；`bulkUnrootThenDrop` 与单复合局部 `unrootBeforeDrop` 均触发 `useAfterFree` + `doubleFree` | `jrt.ts` `exit`/`tend`/`dropCell` 逐变量先 `dropValue` 后即时摘根（零安全点间隔）；覆盖向量 `GCA-21`～`GCA-23` |

> **抽象映射说明（`B2` `shadowInDeg` 与 `W2-4` 借用影子槽的关系）**：
> - 在 `formal/JennyCore/GcCycleAudit.lean:338, 354` 中，`totalInDeg` 计入 `shadowInDeg`——即形式化模型里的每条 `shadowSlots` 槽位与 `stackComps` 边都代表 **1 份拥有权（贡献 1 份 `rc`）**。它对应 `jrt` 运行时中所有实际持有非 `Loc` 拥有值的单元（`rt.scopes`、`rt.temps`、`KA` 守卫与 `rt.inFlightOwners` 中的拥有值），这些强边多重集与 `B2` 定理 ①（`rc = totalInDeg`）精确一一对应；
> - `W2-4` 登记进本帧影子槽的**借用形参**与**借用模式绑定**不持有独立 `rc` 份额：在 `jrt` 中，只读借用形参的 `Cell` 实际是 `owned = true`、槽值为 `Loc`（见 `gen.ts:1702` `rt.stabilize` 与 `gen.ts:1704` `owns` 计算），`mut` / `self` 形参为 `owned = false`、槽值为 `Loc`；因 `jrtExtractTrueGcSlots` 对 `v.k === "loc"` 恒产出 0 条强边，两者在 `jrt` 独立真值中均不计入 `TrueDirectRootEdges`，也不会虚增 `totalInDeg`，因此**落在 `B2` 的 `shadowInDeg` 计数模型之外**；同时，因为其所指目标必被调用方或外层宿主拥有（恒满足 `o ∈ TrueReachable`，由悬根判据 ② 强制锁死）且可达标记是幂等的，将其纳入运行期影子帧扫描仍严格保持 `M' ⊆ Reachable(s)`，完全满足 `B2` 定理 ② 与反例定理 6 的适用前提。

#### B. `formal/vectors/gc_cycle_audit_cases.json` 在 `tests/runtime/`（`E18`）的消费方案

仿照 `S2.5` 在 `compiler/tests/runtime/jrt_tests.ts:2986` 回放 `formal/vectors/gc_rc_guard_traces.json`（20 条、0 跳过）的范式，在 `jrt_tests.ts`（`E18`）新增专项测试块 **`S2.6 形式化审计向量回放：gc_cycle_audit_cases.json 全部 24 条（GCA-01～GCA-24，0 跳过）`**：

1. **校验元信息**：断言 `schemaVersion === 1`、`caseCount === 24`、`cases.length === 24`（向量数变动即感知）；
2. **图构建器（`B2` 拥有槽同步回放规则）**：按每条向量的 `graph`（`gcObjs`、`uniqueBoxes`、`handleSlots`、`shadowRoots`、`compositeRoots`）在全新 `Runtime` + `JnGcHeapDomain` 上构造真实 `GcObj`、`Box`、`HandleEntry`（`Live`/`Deferred`）、`JnGcShadowFrame` 与 `JnGcCompositeRoot` 及对应 `RuntimeGcTypeDesc`；**每条 `shadowRoots` 与 `compositeRoots` 表项在写入影子帧/复合根链的同时，必须在 `rt.scopes` 中同步创建对应的 `owned = true` 拥有 `Cell`（并将该 `Cell` 绑定到 `boundCells[i]`）**——确保 `jrt` 独立真值算出的 `TrueTotalInDeg(o)`（含 `shadowInDeg` 份额）与向量预设的 `gcObj.rc` 严格一致，令 `FC-14` 步进守恒前置校验在全部 24 条向量上零偏差通过；
3. **变体注入**：按 `auditorVariant` 驱动 `gc_audit.ts` 的单点测试开关（`full` / `omit_shadow_root` / `omit_composite_root` / `omit_deferred_handles` / `omit_all_handles` / `omit_box_penetration` / `overmark`），断言结果与 `expected` 逐字段精确一致：`marked`、`unmarked`、逐对象 `(rc, internalInDeg, balanced)`、`allBalanced`、`unreachableClean`、`uEmpty`、`allMarkedReachable`、`verdict`（对齐 JSON `verdictRules` 四值枚举）、`imbalanced`、`survivingMinRcAfterDetach`；
4. **退出序向量（`GCA-21`～`GCA-23`）**：按 `exitOrder`（`dropThenUnroot` / `bulkUnrootThenDrop` / `unrootBeforeDrop`）与 `exitPlan` 执行作用域退出模拟并触发钩子安全点清扫，断言 `scopeFaults`（`[]` vs `["use_after_free:gc0", "double_free:gc0"]`）与 `noPrematureWhiteSweep` 100% 一致。

---

### 4.5 守卫点位调试审计报告（C.5，`next/03 §8.6` 第 10 条）

- **产出方**：由 **`compiler/src/backend/lower/gc_guards.ts`** 在后端中立阶段直接产出（**不在 `gen.ts` 中拼凑**），保证 JS 后端与未来 C99 后端的守卫点位审计报告 100% 同构；
- **报告数据结构**（对应 `next/03 §8.6` 第 10 条“列出全部隐式守卫点位——路径、能力、是否已消除”）：

```ts
export type GcGuardSiteKind =
  | "method_recv"        // 方法接收者（含自动脱壳与 T?.take()）
  | "call_arg_read"      // 默认只读实参
  | "call_arg_mut"       // mut 实参（Reserve -> Write）
  | "match_pat_borrow"   // match / if is / while is / guard is / val 解构借用绑定
  | "nullable_narrow"    // if / while / guard 经 gc 路径可空窄化（M-K3-06）
  | "closure_capture"    // 栈闭包经 gc 路径只读 / mut 捕获
  | "for_unique_iter"    // §8.4 UniqueMove 元素 for 遍历
  | "write_checkpoint";  // E-1 全写路径 KB 检查点（字段写 / 下标写 / *g = rhs / op=）

export type GcGuardCapability = "KA" | "KB_Read" | "KB_Reserve" | "KB_Write" | "KB_WriteCheck";

export interface GcGuardAuditEntry {
  readonly fnName: string;
  readonly site: string;                          // 逻辑源码位置 file:line:col（C9 零地址）
  readonly kind: GcGuardSiteKind;
  readonly pathText: string;                      // 源码路径文本（经 ast_printer 渲染，如 "g.items"）
  readonly targetGcType: string;                  // 末个 gc 对象 O 的类型文本
  readonly capabilities: readonly GcGuardCapability[];
  readonly elided: boolean;                       // v0.2（W2-2 / G2）恒为 false
  readonly elideReason: "v0.2_no_elision" | "e1_never_elided" | "e2_proven_no_alias_write" | "e3_owning_local";
}

export interface GcGuardAuditReport {
  readonly schemaVersion: 1;
  readonly entries: readonly GcGuardAuditEntry[];
  readonly summary: { readonly total: number; readonly elided: number; readonly active: number };
}
```

- **输出形式与入口**：
  - 程序化入口：`LoweredGcProgram.guardAuditReport` 与 `GenResult.gcGuardAuditReport`（供测试与 `--ai-json` 消费）；
  - CLI 调试开关：`jenny run --gc-guard-audit <file>`（按确定性源码位置排序输出人类可读表格，加 `--json` 输出严格 JSON，默认关闭不影响现有 CLI 输出）。

---

### 4.6 标准黄金事件流格式冻结（C.6，供 `C99-3` 双后端差分）

- **格式与规范位置**：
  - 编码：**UTF-8 NDJSON**（每行一个 JSON 对象，键序固定，零原始指针地址——严格遵守 `core/00` C9，仅使用单调逻辑 ID `seq`/`objId`/`frameId`/`rootId`/`guardId` 与逻辑位置 `site: "file:line:col"`），使 C99 `libjenny_rt` 可用极简 `fprintf` 零依赖输出与 `jrt` 逐行可比对的流；
  - Schema 定义、类型与校验器落于 **`compiler/runtime/golden_stream.ts`**（纯 `runtime/` 模块，零 `verify/`/`backend/` 依赖）；
  - 黄金基线样本存放位置（供 `C99-3` 对比）：`compiler/tests/golden_events/<suite>/<case>.ndjson`（`S2.6` 仅落 2～3 份 schema 合同夹具，完整双后端差分在 `C99-3` 动态双跑比对）。
- **版本与封闭事件集（`schema_version: 1`）**：
  - 第 1 行固定流头：`{"schema_version":1,"kind":"stream_header","backend":"jrt"|"c99","unit":"<name>","gc_policy":"cyclic"|"rc_only"|"forbid"}`
  - 后续事件统一含 `"seq": <u64 单调递增自 1>`、`"kind"`、`"site"`（适用时），共 **13 类**：
    1. `gc_alloc`：`{ seq, kind, objId, typeName, typeIdx, rc: 1, site }`
    2. `gc_retain`：`{ seq, kind, objId, rcAfter, reason: "copy"|"upgrade"|"ka"|"other", site }`
    3. `gc_release`：`{ seq, kind, objId, rcAfter, site }`
    4. `gc_dead`：`{ seq, kind, objId, typeName, cause: "rc_zero"|"sweep", site }`
    5. `gc_weak`：`{ seq, kind, op: "create"|"invalidate"|"upgrade", objId, entryIdx, gen, ok?, site }`
    6. `gc_guard`：`{ seq, kind, op: "enter"|"upgrade"|"exit", guardId, objId, mode: "Read"|"Reserve"|"Write", site }`
    7. `gc_shadow`：`{ seq, kind, op: "push"|"set"|"pop", frameId, fnName?, slotIdx?, objId?, site }`（`op: "set", objId: null` 记录死槽清零）
    8. `gc_comp_root`：`{ seq, kind, op: "link"|"unlink", rootId, hostKind, hostName, typeIdx, site }`
    9. `gc_safepoint_audit`：`{ seq, kind, liveCount, markedCount, unmarkedCount, missedRoots, danglingRoots, missedTraces, missedDetaches, site }`
    10. `gc_sweep`（预留给 `S2.7` / `C99-1`，确保 v1 跨 `S2.6 → S2.7 → C99-3` 不破版）：`{ seq, kind, phase: "begin"|"detach"|"end", whiteCount?, objId?, targetId?, site }`
    11. `drop_event`：`{ seq, kind, what, type, site }`（统一现有 `Runtime.events`）
    12. `diag_event`：`{ seq, kind, level: "minor"|"fault"|"violation", code, site }`
    13. `domain_end`：`{ seq, kind, residualCount, leakedGuardCount, outcome: "pass"|"fail"|"fault"|"violation" }`
- **`jrt` 何时输出**：
  - 默认 `RuntimeOptions.goldenStream = false`（零内存分配、零序列化开销）；
  - 仅在 `RuntimeOptions.goldenStream === true` 或 CLI 传入 `jenny run --golden-events[=<out.ndjson>]` 时记录，经 `rt.getGoldenEvents()` / `serializeGoldenStream(...)` 导出。

---

## 5. 与 `S2.7` 的边界（对应交接单 D）

### 5.1 单一共用标记/拆边引擎（严禁两套标记遍历）

| 能力 | `S2.6` 实现范围 | `S2.7` 复用方式 |
| :--- | :--- | :--- |
| **精确根种子化 + `MarkStack` 迭代追踪**（`next/03 §3.4, §6.2, §6.3`） | 在 `compiler/runtime/gc_rt.ts` 实现**唯一** `gcMarkFromRoots(domain, opts)`：扫描 `shadowTop` + `compositeRootsHead`（含句柄表 `Live`/`Deferred`）→ 经 `MarkStack` + `typeTable` 迭代置位 `JN_GC_FLAG_MARKED`。`S2.6` 审计以 `{ clearMarksAfter: true }` 调用（只读收集 `marked` 后立刻复原全部 `MARKED` 位，**不冻结白集、不修改堆**） | `S2.7` 后备追踪 `gcCollectCycles(host, domain, site)` **直接调用同一 `gcMarkFromRoots(domain, { clearMarksAfter: false })`**，拿完 `MARKED` 位后计算白集 $W$，再清扫并清 `MARKED` 位 |
| **拆边遍历引擎**（`next/03 §6.4 #4, §7`） | 在 `compiler/runtime/gc_rt.ts` 实现**唯一** `detachByDesc(domain, obj, desc, onEdge)`（与 `traceByDesc` 共用 `typeTable` 与显式工作栈）：`S2.6` 安全点审计传只读 `onEdge` 回调核对精确槽位，专项单测传真实拆边回调验证 `GCA-03` | `S2.7` 第 4 步直接传入真实 `onEdge` 回调（指向黑集 $M$ 则 `rc--` 并置 `null`，指向白集 $W$ 只置 `null` 不动 `rc`），随后运行第 5 步原生 teardown |
| **两遍清扫、同步域结束第 2–7 步、`rc_only` 第 5 步查环** | **不在 `S2.6` 范围** | 全部由 `S2.7`（前置 `B3` `GcTeardownK7.tla`）落地 |

### 5.2 `T17` 边界声明

- `compiler/runtime/gc_rt.ts:247` 与 `compiler/src/backend/js/run.ts:195-214` 的 **`// TEMP(T17)` 在 `S2.6` 期间原样保留不动**，不提前退役；
- `S2.6` 验收测试中涉及不可达强环的用例（`GCA-01`～`GCA-08` 与运行级环矩阵）：① `E18` 向量回放直接调 `gcAuditSnapshot()` + `closeGcDomain()` 断言审计结果；② `E20` 端到端 `.jn` 压力审计用例在循环中触发多次安全点审计（验证漏根/悬根/漏追踪/漏拆边均为 0）后，在测试退出前显式置 `null` 拆开环（或单测验证 `T17` 仍按原口径拦住未拆环），确保不与 `T17` 冲突。

---

## 6. 必做失败关闭防线清单（SOP §4.2 第 4 项，`FC-1`～`FC-17`）

后续实施单在 G4 自检时须逐号回填落地 `文件:行号`；任何一条不得静默省略或滑进放行。

| 编号 | 防线领域 | 必须拦截的失败形态 | 失败关闭动作（报错 / 断言） |
| :-: | :--- | :--- | :--- |
| **`FC-1`** | `E43` 导入方向守卫 | `backend/lower/` 导入 `verify/`、`sema/check.ts`、`backend/js/`、`runtime/`；`runtime/{gc_rt,gc_audit,golden_stream}.ts` 导入 `src/`；`runtime/arena_rt.ts` 值导入 `src/**` 或（含 `import type`）导入 `src/{verify,backend,sema}/**` | `lower_import_guard.ts`（区分 `import type` 与值导入）退出码 `1`，打印精确 `file:line -> specifier` |
| **`FC-2`** | `gc_typeinfo` 单一谓词 | `mayContainStrongGcType` 返回未识别答案，或 `lower/` 内出现第二份手写 `hasGc` 递归 | 编译期单测与代码审查禁止；未识别 `TypeExpr.kind` 抛 `Error("gc_typeinfo: 未知 TypeExpr")` |
| **`FC-3`** | `gc_typeinfo` 未知/未归一投影 | `MayContainStrongGc` 遇未解析具体关联投影、未注册名义类型或非穷尽 `TypeRef.ctor` | 抛内部断言 / `LowerUnsupportedError`（绝不静默返回 `typeIdx = 0` 漏追踪） |
| **`FC-4`** | `gc_typeinfo` 范围外宿主 | `v0.2` 范围外的第 2 类（`async fn` / `AwaitExpr`）、第 4 类（含强 `gc` 的 `@tls static`）、第 6 类（`FiberLocal`） | 显式抛 `LowerUnsupportedError` / `Unrunnable`（绝不静默跳过复合根登记） |
| **`FC-5`** | `gc_typeinfo` 白盒容器完备 | `WHITE_BOX` 新增容器或未知白盒容器名在 `gc_typeinfo` 缺少对应分支 | `switch (container)` 穷尽校验 + `default` 抛内部断言（防新增容器漏追踪） |
| **`FC-6`** | `gc_typeinfo` 擦除与泛型字典 | `heap dyn` 的 `Box` 缺 `gcTypeIdx`、`heap fn`/`gc fn` 缺 `envTypeIdx`，或 `jrt` 泛型形参 `type_param` 运行期缺 `__td{i}.gcDesc` | 运行期 `traceByDesc`/`detachByDesc` 抛 `host.assertion`（绝不静默当无 `gc` 跳过） |
| **`FC-7`** | `gc_roots` 蓝图测试/闭包全覆盖 | `BlueprintTestBlock`、`BlueprintAssert`、`ClosureExpr` 漏生成 `FnShadowPlan` | `gen.ts` 查 `fnPlans.get(node)` 缺失时抛内部断言（不降级为无影子帧） |
| **`FC-8`** | `gc_roots` 借用形参与 `mut` 同步 | `W2-4` 强 `gc` 借用形参未进本帧影子槽，或 `mut p: gc T` 改写后旧指针残留槽内（`boundCells[i]` 失同步） | 分别被 `GC_AUDIT_MISSED_ROOT`（或 `gc_lower_tests` 布局断言）与 `GC_AUDIT_DANGLING_ROOT`（`STALE_SLOT_MISMATCH`）拦截 |
| **`FC-9`** | `gc_roots` 死槽与返回中值 | `own` 移交 / 覆写 / 临时消费后死槽未置 `NULL`；`return` 返回中值在 `ensures`/`unwindTo` 期间未入 `__ret_slot` | 压力审计在首个安全点报 `GC_AUDIT_DANGLING_ROOT` 或 `GC_AUDIT_MISSED_ROOT` |
| **`FC-10`** | `gc_roots` 先析构后摘根 | 任何作用域出口在变量 `dropValue` 之前提前摘除该变量或批量摘除整帧的影子槽/复合根 | 钩子安全点压力审计 + `GCA-22`/`GCA-23` 触发 `GC_AUDIT_MISSED_ROOT` / `UAF` / `DOUBLE_DROP` |
| **`FC-11`** | `gc_rt` `MarkStack` 迭代深度 | `traceByDesc`/`detachByDesc` 禁止对 `heap B` 链或嵌套容器做 JS/C 栈递归；严禁对 `Box` 本体地址调用 `visit` | 统一压入 `domain.markStack`；`visit` 入口断言参数必为 `GcObj`（非 `Box`） |
| **`FC-12`** | `gc_rt` 第 5 类句柄表 `Deferred` | `HandleTable` 复合根遗漏 `state === "Deferred"` 表项或漏设表项 `gcTypeIdx` | `GCA-12`/`GCA-13`/`GCA-16`/`GCA-24` 与压力审计报 `GC_AUDIT_MISSED_ROOT` |
| **`FC-13`** | `gc_audit` 独立真值完备（`G1`） | `jrtExtractTrueGcSlots` 遇到未识别的 `Value.k` 标签 | `default` 分支立即抛 `host.assertion`（防止未来新增 `Value` 形态被独立真值漏扫） |
| **`FC-14`** | `gc_audit` `JRT-INV-1` 静止安全点、部分析构与步进守恒 | 任一静止安全点（含 `exit`/`tend`/`dropCell`/`assign`/`lwrite`/`vec`/`finishHandleDestroy` 与嵌套字段析构钩子内）出现 `o.rc !== TrueTotalInDeg(o)`，或在 `inFinalizer`/`destroyQueue` 非空时误触审计 | 由 `JRT-INV-1`（五互斥登记处 + 单一入口 `dropValue`/`dropDetachedCells` + `finally` 移出标记）保障守恒；非静止态跳过并记统计，绝不产出假阳性 |
| **`FC-15`** | `gc_audit` 过标记、死槽与差分分类拦截 | 影子槽/复合根出现 `o ∉ TrueReachable`、`boundCells` 失活/失同步，或 `trace_fn`/`detach_fn` 漏槽/多槽/重槽；或 `ref_exec.ts`/`fuzz.ts` 将 `GC_AUDIT_*` 误归为 `CAPTURE_TAGS`/`rejectedBad` | 运行期立即抛 `Violation("GC_AUDIT_DANGLING_ROOT" \| "GC_AUDIT_MISSED_TRACE" \| "GC_AUDIT_MISSED_DETACH")`；`ref_exec.ts`/`fuzz.ts` 抢先归入 `auditDefects` 并强制退出码 `1` |
| **`FC-16`** | `golden_stream` 无地址与模式守卫 | 黄金事件流出现原始内存地址字段或未定义事件 `kind`；`gc_rt`/`gc_audit`/`lower` 新增未登记模块级可变状态 | `validateGoldenEvent` 严格 schema 校验失败抛错；`E37` `state_guard.ts` 拦未登记模块级状态 |
| **`FC-17`** | `gc_audit` 真值失配 vs 降级缺陷诊断隔离 | `jrt` 独立真值登记不全（`TrueTotalInDeg < rc`）或重复计数/移出标记滞后（`TrueTotalInDeg > rc`）时，继续往下跑四项比对并误报成 `GC_AUDIT_*` 降级缺陷 | 守恒前置校验优先于四项比对执行；失配立即中断并抛 `host.assertion("GC_AUDIT_TRUTH_INCONSISTENT: ...")`（打印对象 ID、`rc` 与五登记处边数拆分、标明漏记或重记方向），绝不产出任何 `GC_AUDIT_*` 违例 |

---

## 7. 拆单与验证计划（对应交接单 E.1～E.3）

### 7.1 建议拆单方案（4 张实施单，2a/2b 可并行，零文件重叠）

| 实施单 | 范围 | 文件归属（精确不重叠） | 依赖与并行性 | 特殊门禁要求 |
| :--- | :--- | :--- | :--- | :--- |
| **`S2.6-1`**<br>中立层下沉与 `E43` 导入守卫 | 迁移 `type_names`/`bound_alias`/`predicates` 至 `sema/`；抽出 `core/gc_type.ts` 与 `sema/type_subst.ts`（含 `expandAliasWithMap`/`isAbstractAssocProj`/`isConcreteAssocProj`/`ProjTraitLookup`/`replaceProjHead`/`substTypeParamsStatic`/`intLitValue` 共 7 符号）；更新全仓 38 个文件引用（不动历史文件 `tools/decl_split_manifest.ts`）与 `E37`/`E40`/`E42`；落地 `tools/lower_import_guard.ts`（区分 `import type` 与值导入，放行 `arena_rt.ts` 来自 `src/core/**` 的类型导入）并接入 `regress.ts` **`E43`** 与 `regression_catalog.md` | `src/core/gc_type.ts`、`src/sema/{type_names,bound_alias,predicates,type_subst}.ts`、`src/verify/**`（仅 import）、`src/frontend/blueprint_signature.ts`、`src/resolve/resolver.ts`、`src/backend/js/{gen,run}.ts`（仅 import）、`src/state_reset.ts`、`tools/{bound_entry_guard,formal_diff,lower_import_guard,regress}.ts`、`tests/{builtins,predicates}/run_tests.ts`、`docs/design/specs/tests/regression_catalog.md` | **第 1 单（前置）**；纯重构，0 语义变化 | 因触 `state_reset.ts`，按 SOP §5 本单 G4 须跑 `regress --full --with-cli`；`impact_scan` 必须 0 差异 |
| **`S2.6-2a`**<br>共用降级层 `backend/lower/` 与单测 | 实现 `backend/lower/{index,gc_typeinfo,gc_roots,gc_guards}.ts`（完整 `GcTypeDesc`、`FnShadowPlan`、引理 W `O` 定位与 `next/03 §8.6 #10` 守卫审计报告）；新增 `tests/lower/gc_lower_tests.ts` 并接入 `regress`（或由 `E18`/新单测运行） | `src/backend/lower/**`（全新建）、`tests/lower/gc_lower_tests.ts`（新建） | 依赖 `S2.6-1`；**可与 `S2.6-2b` 完全并行**（零重叠文件） | 常规实施期回归 + `E43` 零违规 + `gc_lower_tests.ts` 全绿 |
| **`S2.6-2b`**<br>`jrt` 审计模式、`jrt.ts` 析构路径重构、共用标记引擎、黄金流与 `B2` 24 向量 | 扩展 `runtime/gc_rt.ts`（影子帧链含 `boundCells`、复合根双链、`MarkStack`、`typeTable`、共用 `gcMarkFromRoots` 与 `detachByDesc`；`T17` 不动）；新建 `runtime/gc_audit.ts`（四项独立审计 + `FC-17` `GC_AUDIT_TRUTH_INCONSISTENT` 诊断隔离，含 `TrueReachable` + `boundCells`）与 `runtime/golden_stream.ts`（v1 NDJSON）；**`runtime/jrt.ts` 析构路径语义层重构**（落地 `JRT-INV-1`：`exit` `:1885-1905` 与 `tend` `:3399-3411` 改为先析构再移出；`dropValue` `:2802-2954` 单一入口 `alreadyTracked` + `inFlightOwners` + 全分支 `finally` 移出标记；`dropDetachedCells` 统一 `vec`/`clearVec`/`truncateVec`；`gcAllocFromLoc`/`gcFnFromLoc`/`pushReturnTransit`/`popReturnTransit`、脱离复合旧值瞬态保根 + 4 个 `ViolationKind`；**本单 `RuntimeOptions.gcAuditMode` 默认先设 `"off"`** 以保既有回归全绿）；`tests/runtime/jrt_tests.ts`（`E18`）显式开启审计并接入 `B2` 全部 24 条向量（`GCA-01`～`GCA-24`，同步建 `rt.scopes` 拥有 `Cell`） | `runtime/{gc_rt,gc_audit,golden_stream,jrt}.ts`、`tests/runtime/jrt_tests.ts` | 依赖 `S2.6-1`；**可与 `S2.6-2a` 完全并行**（按本文 §3.3 / §4.1 / §4.6 冻结的 `RuntimeGcTypeDesc` 与事件流契约对接） | **`jrt.ts` 析构路径改动触及 `E18`、`E20`～`E24` 全量执行路径与 `fuzz`**；本单 G4 须全量通过 `regress.ts`（含 `E18` 24/24 `B2` 向量 0 跳过、`E20`～`E24` 零行为退化、`E43` 零违规）及钩子安全点 `JRT-INV-1` 专项单测 |
| **`S2.6-3`**<br>`gen.ts`/`run.ts` 全量接入、`GC_AUDIT_*` 差分分类、全矩阵压力审计与撤回变异 | 改造 `backend/js/gen.ts` 消费 `lowerModuleGc`（含 `gcAllocFromLoc`/`gcFnFromLoc`/`pushReturnTransit`/`gcShadowBindCell`）并删除重复 `O` 定位逻辑；`backend/js/run.ts` 与 `src/jenny.ts` 接入 `gcAuditMode`、`--gc-audit`、`--gc-guard-audit`、`--golden-events` 并**将默认模式（含 `jenny run` CLI）统一翻转为 `"normal"`**；`backend/js/corpus.ts`、`tools/ref_exec.ts` 与 `tools/fuzz.ts` 落地 `isGcAuditViolation` 与 `auditDefects` 硬失败分流（严禁计入 `CAPTURE_TAGS`/`rejectedBad`）；`tests/runtime/exec_tests.ts`（`E20`）落复合根全矩阵、6 类无名临时、`W2-4`、`KA` 根与钩子安全点压力审计；跑 7 刀撤回变异与批次新种子 Fuzz | `src/backend/js/{gen,run,corpus}.ts`、`src/jenny.ts`、`tools/{ref_exec,fuzz}.ts`、`tests/runtime/exec_tests.ts`、`tests/golden_events/**`（2～3 份合同夹具） | 依赖 `S2.6-2a` 与 `S2.6-2b` 均合入 | 全量回归 + `E23` 差分 + 压力模式 0 偏差 + 7 刀撤回变异全红 + 批次新种子 `fuzz` |

> **说明**：若 `S2.6-2a` 的 `tests/lower/gc_lower_tests.ts` 需挂进 `regress.ts`，可放在 `S2.6-3` 统一挂入或由 `S2.6-2a` 先独立挂进 `regress.ts`（此时 `S2.6-2b` 不改 `regress.ts`，依然零文件冲突）。

### 7.2 G2 先红矩阵（复合根宿主与根场景全覆盖）

每张实施单先写红格再实现，总矩阵须覆盖以下 **20 格**：

1. **直接根与 `W2-4`**：① 具名 `val`/`var` `gc T` 与 `gc? T`；② 默认只读借用形参 `f(x: gc T)` 与 `mut` 形参 `f(mut x: gc T)` 覆写刷新；③ 模式绑定（`match`/`if is`/`val` 解构）；④ `KA` 隐式守卫跨别名覆写保活期间触发安全点；
2. **复合根宿主全矩阵（第 1 类）**：⑤ 内联 `struct { a: gc T, b: i64 }` 与嵌套 `struct`；⑥ 元组 `(gc T, i64)`；⑦ 定长数组 `[3]gc T`；⑧ `Vec<gc T>` 与 `Vec<Box<gc T>>`；⑨ `SlotBuf<gc T>`（稀疏占用槽位）；⑩ 带标签 `enum`（多变体切换，含 `gc` 变体与无 `gc` 变体）；⑪ 非 `gc` 复合体的 `T?`（如 `(gc A, i64)?`）与 `T ! E`（仅追踪 `ok` 侧）；⑫ 多层独占盒 `heap heap Node` 跨堆环 `gc → heap → heap → gc`；⑬ 栈闭包环境 `fn[copy g, x = o.f]`；
3. **擦除载体与第 5 类句柄表**：⑭ `heap fn[copy g]` 与 `gc fn[copy g]` 闭包盒；⑮ `heap dyn Trait` 与 `gc dyn Trait`（含不含 `gc` 具体类型的 `typeIdx = 0` 对照）；⑯ 句柄表 `Live` `handle(own) WrapperWithGc` 载荷；⑰ 句柄表 `Deferred`（主柄已析构、活跃 `borrow` guard 保活）载荷含 `gc`；
4. **安全点活跃集与退出序**：⑱ 6 类跨安全点无名临时（实参中间值、方法链接收者、构造已求值字段、`return` 返回中值跨越 `ensures`/局部析构、`match`/`for` 无名宿主、`KA` 守卫）；⑲ 死槽置 `NULL`（`own x` 移交、覆写 `x = new_gc`、显式 `drop x` 后紧接分配安全点）；⑳ **析构钩子静止安全点正例矩阵（必须 0 报告通过，证明 `JRT-INV-1` 与逐变量先析构后摘根零误报）**：① 作用域内先声明 `a: gc T` 再声明 `{ g: gc T, f: NonGcResWithDropHook }`，退出时 `f.drop()` 内分配 `gc` 触发压力审计（校验前序 `a` 与 `g` 均在真值与根中且 0 报告）；② 语句临时 `tend` 析构钩子内分配 `gc`（0 报告）；③ `assign` 覆写含 `gc` 复合旧值触发旧值钩子内分配 `gc`（0 报告）；④ 嵌套复合结构体 `Outer { inner: Inner { h: gc T, f2: Res }, f1: Res }` 在 `f2.drop()` 内分配 `gc`（验证部分析构计数口径，0 报告）。

### 7.3 撤回变异计划（在导出副本上验证，每刀必红）

| 变异编号 | 撤回内容（模拟真实回归 bug） | 预期精准变红的门禁与错误 |
| :-: | :--- | :--- |
| **`M1`** | 撤回某类影子槽登记（如 `W2-4` 借用形参或 `temp_ctor_field` 或 `KA` 守卫槽） | 压力审计立即报 **`Violation("GC_AUDIT_MISSED_ROOT")`** |
| **`M2`** | 撤回某复合宿主 `trace_fn` 的一条边（如 `heap_box` 穿透或 `SlotBuf` 槽位） | 压力审计与 `GCA-18` 立即报 **`Violation("GC_AUDIT_MISSED_TRACE")`** / `AUDIT_IMBALANCE_DETECTED` |
| **`M3`** | 撤回 `own x` 移交、覆写 `x = new_gc` 或 `mut p` 改写后的死槽置 `NULL`/刷新（留旧指针在影子槽） | 压力审计立即报 **`Violation("GC_AUDIT_DANGLING_ROOT")`**（旧对象已死报 `DEAD_TARGET`；旧对象不可达报 `UNREACHABLE_TARGET`；旧对象仍借他处可达但槽宿主已移交/失同步，由 `boundCells` 核对精准报 `STALE_SLOT_NOT_NULLED` / `STALE_SLOT_MISMATCH`） |
| **`M4`** | 撤回 `detach_fn` 对某强 `gc` 字段的槽位访问 | 压力审计立即报 **`Violation("GC_AUDIT_MISSED_DETACH")`** |
| **`M5`** | 撤回句柄表复合根对 `Deferred` 表项的扫描 | `E18` `GCA-12`/`GCA-13`/`GCA-16` 与 `E20` 句柄矩阵报 **`GC_AUDIT_MISSED_ROOT`** / `AUDIT_IMBALANCE_DETECTED` |
| **`M6`** | **正反配对验证**：先确认未变异正例（正确先析构后摘根：`E18` `GCA-21` 与 `E20` 矩阵第 ⑳ 格全部 4 个钩子安全点用例）压力审计 **0 报告通过**；再撤回变异，将作用域退出改为先批量摘根再 `dropValue` | 正例 **0 报告通过**（无真值误报、无悬根误报）；撤回变异后 `E18` `GCA-22`/`GCA-23` 与 `E20` 钩子安全点用例精准报 **`GC_AUDIT_MISSED_ROOT`** / `use_after_free` / `double_free` |
| **`M7`** | 在 `backend/lower/` 中临时插入 `import ... from "../../verify/..."` 或在 `runtime/gc_audit.ts` 中插入 `import ... from "../src/backend/lower/..."` | **`E43` `lower_import_guard.ts`** 立即退出码 `1` 变红 |

### 7.4 `impact_scan` 与 `library/`、`benchmarks/` 影响预测（E.2～E.3）

- **预计 `impact_scan`（四单合计）**：**0 静态诊断变化**（本切片只做纯代码下沉、后端中立降级与 `jrt` 审计模式，不修改任何词法、解析、名字解析、定型、所有权或 `gc_policy` 诊断规则）；
- **预计改动 `library/`**：**0 文件**；
- **预计改动 `benchmarks/`**：**0 文件**；
- **预计改动 `docs/design/specs/`**：**0 文件**（本卡不改规范；`docs/design/specs/tests/regression_catalog.md` 在 `S2.6-1` 新增 `E43` 登记行属测试清单索引，不属语言规范条款变更）。

---

## 待用户裁定项

无。

（核查说明：`next/03`、`runtime/04`、`core/05` 在 `W2-1`～`W2-4`、`W2-8`、`Q1`～`Q11` 经 `S2.4-0` 同步后，关于影子帧、五类复合根宿主、`MayContainStrongGc` 与审计判据无相互矛盾；`B2` `GcCycleAudit.lean` 与 24 条导出向量已合入 `origin/develop`；中立层下沉仅涉及 3 个零诊断纯数据文件的 `git mv` 与 2 个小工具抽取，全部为机械 import 更新、`impact_scan = 0`，处于 `S2.6` 合理范围内。注：发现一处与 `S2.7` 相关的细微表述差异——`next/03 §6.4` 将置 `DEAD` 写在清扫第 6 步，而 `runtime/04 §3.2` 写在清扫第 1 阶段与弱项失效同批——不影响 `S2.6`，已记入任务日志“需留意事项”供 `S2.7` 前核对。）

## 请验收线确认项

以下 5 项均有现行规范或交接单明确依据，请验收线（`claude-acceptance` `opus-high`）在评审报告中确认工程口径（不触发 `NEED_HUMAN`）：

1. **中立下沉落点选 `compiler/src/sema/`**（v1 评审已确认，v2 已按 R4 补全 `sema/type_subst.ts` 全部 7 符号与 15 处消费方；依据：交接单 A.3 要求把纯类型/谓词下沉到中立位置使 `lower/` 禁导 `verify/`；`sema/` 已有 `builtins.ts`、`builtin_index.ts`、`type_id.ts`，同步消除现有 `sema/type_id.ts → verify/type_names.ts` 反向依赖）。
2. **导入方向守卫落为独立 `regress.ts` 项 `E43`（`compiler/tools/lower_import_guard.ts`）**（v1 评审已确认，v2 已按 R3 补明区分 `import type` 与值导入、放行 `arena_rt.ts:30` 来自 `src/core/**` 的类型导入；参照 `E37` `state_guard.ts` 与 `E40` `bound_entry_guard.ts`，放进 `regress.ts` `E43` 成本 < 0.2s 且每次回归必跑）。
3. **默认开启 `gcAuditMode: "normal"`（涵盖 `Runtime`、`regress`、`ref_exec`、`fuzz` 与 `jenny run` CLI；CLI 提供 `--gc-audit=off|normal|stress` 覆盖），对非 `gc` 用例零成本跳过，`S2.6` 全矩阵与 GC 模糊开 `"stress"`**（v2 已按 R1 关闭悬根误报，v3 已按用户决策 Q1 与 R7 建议以结构性不变式 `JRT-INV-1`、单一入口登记与 `FC-17` 诊断隔离彻底关闭析构途中与全部在途值空窗，并明确分单切换：`S2.6-2b` 默认先设 `"off"` 且如实注明 `jrt.ts` 析构路径重构影响面、`S2.6-3` 随 `gen.ts` 与 `ref_exec.ts` 分类同步翻转默认 `"normal"`；请复审确认本项）。
4. **将 `gen.ts` 中纯分析型 `peelLastGcEdge` / `resolveMethodSelfMode` 等迁入 `backend/lower/gc_guards.ts`**（v1 评审已确认；依据：交接单 C.5 要求明确 `next/03 §8.6 #10` 守卫点位审计报告由 `lower/` 还是 `gen.ts` 产出；迁入 `lower/gc_guards.ts` 使 JS 与未来 C99 共用同一 `O` 定位分析，并由单一源直接产出审计报告）。
5. **四单拆分方案（`S2.6-1` → 并行 `S2.6-2a` / `S2.6-2b` → `S2.6-3`）**（v1 评审已确认，v2 已按 R5 将 `corpus.ts`、`tools/ref_exec.ts`、`tools/fuzz.ts` 明确归入 `S2.6-3`；2a 与 2b 因护栏 `G1` 天然零文件重叠且以冻结的 `RuntimeGcTypeDesc` / NDJSON v1 schema 衔接，每单均独立可编译、门禁全绿；评审通过后提交用户确认拆单再起草实施单）。

---

## 勘误（2026-12-01）

- §4.2 A 机制 2 的调用点标签对错了（[第 2 轮复核报告](../../tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md) §4）：“`discard`（`:6177`）、`dropVal`（`:3515`）”应为“`discard`（`:3514-3515`）、`consumeMatchHost`（`:6177`）”；`jrt.ts` 里没有名为 `dropVal` 的函数。两处都是脱离宿主后再析构，按机制 2 走默认 `alreadyTracked = false`，方案不变。已写入 `S2.6-2b` 交接单 [`T-20261201-s2-6-2b-jrt-audit`](../../handoff/T-20261201-s2-6-2b-jrt-audit.md)“勘误”节。
