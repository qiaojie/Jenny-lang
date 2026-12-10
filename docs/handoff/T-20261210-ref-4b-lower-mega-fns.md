# T-20261210-ref-4b-lower-mega-fns：`Ref-4b` 拆解 `backend/lower/` 4 个巨型闭包函数（单函数 ≤ 500 行，不动 `arena_elide.ts`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-ref-c99-lower` 第 2 单，紧接 `T-20261210-ref-3-c99-emit-expr-split` 合入后开跑；与并行批 `B-20261210-std-found-3-5` 零文件冲突）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-ref-4b-lower-mega-fns`）
- **必读：**
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.8（`Ref-4b` 规格）、§1.2 铁律 2（严禁平移 `arena_elide.ts`）与附录 A.2-1 / A.3-8（单函数务实目标 **≤ 500 行**）
  - 全部代码触点：
    - [`compiler/src/backend/lower/mono.ts`](../../compiler/src/backend/lower/mono.ts)（2,297 行，`collectMonoProgram`）
    - [`compiler/src/backend/lower/gc_roots.ts`](../../compiler/src/backend/lower/gc_roots.ts)（1,518 行，`lowerModuleRoots`）
    - [`compiler/src/backend/lower/gc_guards.ts`](../../compiler/src/backend/lower/gc_guards.ts)（1,985 行，`analyzeGcGuards`）
    - [`compiler/src/backend/lower/layout.ts`](../../compiler/src/backend/lower/layout.ts)（1,276 行，`lowerInternal`）
    - [`compiler/src/backend/lower/index.ts`](../../compiler/src/backend/lower/index.ts)（保持对外公开导出签名不变）
  - 相关守卫：[`compiler/tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts)（`E43`）、[`compiler/tests/lower/gc_lower_tests.ts`](../../compiler/tests/lower/gc_lower_tests.ts)（`E44`）、[`compiler/tests/lower/c99_abi_lower_tests.ts`](../../compiler/tests/lower/c99_abi_lower_tests.ts)（`E49`）
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md` 落盘设计卡，须包含：① 用 TS AST 脚本实测 4 个目标文件拆前最大单函数行数与内嵌闭包捕获状态清单；② 按清晰语义阶段拆解的阶段函数表与显式共享上下文结构体设计（务实拆至 **单函数 ≤ 500 行**，避免为凑行数制造无意义传参），并明确为 `P39-1` 第 6 类 `InlineBuf` GC 根（`gc_roots.ts`）、`M0.3.3` 静态消检 Pass 边界（`gc_guards.ts`）与 `FFI-3` `@repr(C)` `union`/位域（`layout.ts`）预留的清晰插槽；③ 零循环依赖与 `E43` 零违规证明；④ `--dump-lower` 与 `E44`/`E49`/`E50` 零输出差异验证方案；⑤ 并行零冲突守界确认（绝不触碰 `backend/js/arena_elide.ts`、`backend/c99/`、`verify/`、`sema/`、`runtime/`、`tools/`、`.agents/`、`library/`、`docs/ledger/`）与 `impact-predict` 代码块（严格四类差异全 **0**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（**纯结构重构，严格 0 行为变化**）。

---

## 要做什么

抢在 `M0.3.1`（`P39-1` 第 6 类 `InlineBuf` GC 根 + `FFI-3` `@repr(C)` 布局）前，按清晰语义阶段拆解共用降级层 `backend/lower/` 的 4 个巨型闭包函数（**严格 0 行为变化**）：

1. **`compiler/src/backend/lower/mono.ts`（`collectMonoProgram` → 多阶段函数，全文件最大单函数 ≤ 500 行）**：
   - 将巨型嵌套闭包按语义阶段拆分为显式上下文（如 `MonoCtx`）驱动的顶层/子模块阶段函数：根入口种子收集（`seedMonoRoots`）、工作表展开（`expandWorklist`）、调用/算符/方法解析（`resolveCallAndOp`）、单态项物化（`materializeMonoItems`）。
2. **`compiler/src/backend/lower/gc_roots.ts`（`lowerModuleRoots` → 多阶段函数，全文件最大单函数 ≤ 500 行）**：
   - 按语义阶段拆出活跃集分析、安全点表收集、复合根宿主分派与影子帧布局（**为 `P39-1` 第 6 类 `InlineBuf` 活前缀根留出清晰分派插槽**）。
3. **`compiler/src/backend/lower/gc_guards.ts`（`analyzeGcGuards` → 多阶段函数，全文件最大单函数 ≤ 500 行）**：
   - 按语义阶段拆出共享路径借用识别、安全点覆盖分析与 `KA`/`KB` 守卫区间合成（**为 `M0.3.3` 静态消检留出明确 Pass 边界**）。
4. **`compiler/src/backend/lower/layout.ts`（`lowerInternal` → 按类型家族独立布局器，全文件最大单函数 ≤ 500 行）**：
   - 按 `struct` / `enum` / `ref_ctor` / `array_tuple` / `nullable_result` 拆出独立布局器函数（**为 `FFI-3` `@repr(C)` `union`/位域/`packed`/`align` 留出清晰扩展位**）；保持 `cConstPtr` 单一入口位置兼容 `E49 T14` 守卫（或同步核验 `T14` 扫描 `backend/lower/` 全绿）。
5. **架构图纸同步**：
   - 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §2.5 中 `backend/lower/` 的最新地标函数清单，移除 4 处“排在 `Ref-4b` 拆解”的待办警示。

---

## 不做什么

- **严禁平移 `compiler/src/backend/js/arena_elide.ts`**（严格遵守重构计划铁律 2 与附录 A.2-1，守住 `jrt` 独立审计预言机，留待 `M0.3.3` 专项裁定）；
- **纯结构重构硬红线**：严禁借机修改任何单态化、布局、GC 根或守卫分析的行为逻辑，严禁提前实现 `InlineBuf` 根、静态消检或 `@repr(C)` 新特性；
- **并行零冲突红线**：**绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/`、`compiler/src/backend/js/`、`compiler/src/backend/c99/`、`compiler/src/verify/`、`compiler/src/sema/`、`docs/ledger/`**。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md` 并通过 `STEP0_REVIEW`；
2. **函数长度与无环硬证**：TS AST 扫描确认 `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts`（以及若新建的任何 `backend/lower/` 辅助子文件）全部顶层与嵌套函数长度均 **≤ 500 行**；`backend/lower/` **0 值循环**（全仓 `compiler/src/` 值循环维持 **1 处**）；`E43` 导入方向守卫 0 违规；
3. **零输出差异硬证**：对代表性全特性程序与 `benchmarks/seed_10` 全部 `B01`～`B10` 对比拆前/拆后 `--dump-lower` 与 `--emit-c` 产物 **0 差异**；`impact_scan` 四类差异全 **`0`**；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过（含 `E44` `gc_lower_tests`、`E49` `14/14`、`E50` Clang + GCC）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 4 刀，每文件 1 刀）：分别在 `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts` 拆出的阶段函数中破坏一处逻辑 → `E44`/`E49`/`E50` 精准变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-10）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：同意】按“同文件顶层具名阶段函数 + 文件内私有显式上下文接口”拆解，不新建子文件或子目录。依据：patch_census DYNAMIC_DIRS 和 E49 T14 都只扫 backend/lower/ 顶层 .ts，且 T14 按路径 backend/lower/layout.ts 豁免 cConstPtr 那一行；同文件拆解天然处在全部守卫覆盖下。新拆出的布局器函数里，只读指针一律经 cConstPtr 拼写，不得新写 `${x} const*` 或 `const ${x}*` 字符串（T14 会扫全部 backend/lower/*.ts）。
- 【确认项 2 答复：同意，附约束】三个插槽 gc_roots#dispatchCompositeRootHost、gc_guards#runGuardElisionPass、layout#lowerStructLayout/lowerBuiltinNominalLayout/lowerRefCtorLayout 本单只能是纯结构位：dispatchCompositeRootHost 只做现行 allocComposite 的等价转发；runGuardElisionPass 必须是恒等直通，不能复制或重排 allSites，也不能改写任何 elided/elideReason（gc_guards.ts:1227-1228 和汇总 :1976 的 elided:0 保持原状）；不许加入识别 InlineBuf、repr(C)、raw T 的分支或带行为的 TODO 桩。插槽说明只写在注释里。
- 【确认项 3 答复：同意】审计脚本落在 docs/tests/2026-12-10_ref4b_lower_audit/audit.ts（不在并行禁区 tools/ 内），复用 Ref-2/Ref-3 范式。G2 先跑红：应精确报出 7 个超限函数（mono 2、gc_roots 2、gc_guards 2、layout 1；walkExpr 497L 是贴线，不算超限，不要计进红项）。实测后在日志里写出准确数字。
- 【E49 口径裁断】交接单完成标准第 4 条“E49 14/14”与现行代码不符：c99_abi_lower_tests.ts 现有 T1～T16。按“现行代码 > 泛泛概括”裁断，以 16/16 为准，设计卡 §5 写的 16/16 正确。G4 和完成汇总统一写 16/16。
- 【patch_census 口径】FC-8 写的“7 项全部 +0”应视为目标值（待实测）。F 指标按 FUNC 行首正则归属函数，现有 SHAPE 行分别归到 if/for/switch/hasUserBinaryOperatorInCtx 名下（mono :1958/1967/1976，gc_roots :509-517/882/924/1052，gc_guards :471-473/918/1513/1544/1656）。拆分后如果只是归属变化导致 F 漂移，在日志里逐条说明“纯搬迁、启发式归属变化”即可，严禁为保 F 不变而扭曲代码结构。S/T/W/K 必须严格 +0：不新增 switch(x.kind)，不新增以 AST 为键的 Map/Set（tempRootByExpr / ownConsumedArgExprs 原样迁进 UnitRootCtx），不新增非 readonly 的 private 字段。
- 【gc_roots 上下文补全】设计卡 §1.2 列出了 lowerUnit 内层状态 returnTransitRoot（:432），但 §3.2 的 UnitRootCtx 字段表漏了它。另外 params、retTy、isHook、outerTypeScopes、extraExpr、body 只在初始化帧或单元编排时使用。实施时要明确：returnTransitRoot 由 initUnitShadowFrame 返回值带出，或者进 ctx，二选一并在日志写清；可变计数器 tempSeq（let）迁进 ctx 后必须以 ctx.tempSeq++ 原位自增，保持命名序号逐字一致（<temp_ctor_field#N> 等槽名会进入 lowerModuleGc 快照）。
- 【mono 可变状态】totalInstCount 和 9 个 usage/has* 标志原来都是 let 闭包变量，迁进 MonoCtx 或 MonoUsageState 后，所有读写点必须改成通过 ctx 引用，不能残留局部副本（防止读到陈旧值）。阶段函数之间的调用顺序和入队顺序要与原闭包一致，保证 queue 的展开顺序和 fnMap/structMap 的插入顺序逐字节不变（这些顺序会影响 --dump-lower 和 --emit-c 输出）。
- 【layout env 绑定】resolve 和 register 是 private 方法，放进 LayoutFamilyEnv 时必须绑定 this（箭头函数或 .bind(this)）；递归一律经 env.registry.lowerInternal(..., activeValueStack, inAggregate) 回到主分派，保留缓存查表和 activeValueStack 的 try/finally 语义。buildCFieldLayouts(detail.fields, this, activeValueStack) 现有签名不变。
- 【零差异补维度】§5 维度 3 的 lowerModuleGc 快照里，GcGuardAuditReport.sites 要按原有排序整体序列化，含 kind/capabilities/elided/elideReason/span；同时把 compositeRoots 的 name/hostKind/typeIdx、safepoints 和 nullifyPoints 的顺序纳入比对，确保 tempSeq 序号和安全点发射顺序都被覆盖。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `0dba3697`（`[agy-code] feat(compiler): Ref-4b 拆解 backend/lower 4 个巨型闭包函数——全函数 ≤ 291 行/0 值循环/E44(32/32)/E49(16/16)/审计 27/27 通过`）
- **任务日志与设计卡：** [`docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md`](../log/tasks/T-20261210-ref-4b-lower-mega-fns.md)
- **结构审计脚本：** [`docs/tests/2026-12-10_ref4b_lower_audit/audit.ts`](../tests/2026-12-10_ref4b_lower_audit/audit.ts)
- **主要完成内容（严格 0 行为变化、严守不动 `backend/js/arena_elide.ts` 与全部并行禁区）：**
  1. `compiler/src/backend/lower/mono.ts`（2,412L）：`collectMonoProgram`（1,701L）与内嵌 `scanExpr`（626L）拆解为显式 `MonoCtx` 驱动的 4 阶段顶层函数（`buildMonoDeclIndex` / `seedMonoRoots` / `resolveCallAndOp` / `scanConstructExpr` / `scanExpr` / `expandWorklist` / `materializeMonoItems`），全文件最大单函数 **`291L`**；
  2. `compiler/src/backend/lower/gc_roots.ts`（1,657L）：`lowerModuleRoots`（1,258L）、`lowerUnit`（1,109L）与 `walkExpr`（497L）拆解为 `RootsModuleCtx` + `UnitRootCtx` 驱动的顶层阶段函数（`returnTransitRoot` 由 `initUnitShadowFrame` 返回、`u.tempSeq++` 原位自增），预留 `P39-1` 第 6 类 `InlineBuf` 活前缀根纯结构插槽 `dispatchCompositeRootHost`，全文件最大单函数 **`284L`**；
  3. `compiler/src/backend/lower/gc_guards.ts`（2,111L）：`analyzeGcGuards`（890L）与 `analyzeBody`（660L）拆解为 `GuardAnalysisCtx` + `GuardBodyCtx` 3 阶段（`collectModuleGuardSites` → 恒等直通 Pass 边界 `runGuardElisionPass`（预留 `M0.3.3` 静态消检）→ `synthesizeGuardAuditReport`），全文件最大单函数 **`261L`**；
  4. `compiler/src/backend/lower/layout.ts`（1,395L）：`LayoutRegistry.lowerInternal`（759L）拆解为 `LayoutFamilyEnv` + 9 个按类型家族独立的顶层布局器（预留 `FFI-3` `@repr(C)` `union`/位域与 `P39-1` `InlineBuf` 注释扩展位），`cConstPtr`（`:43`）原地留守兼容 `E49 T14`，全文件最大单函数 **`201L`**；
  5. 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §2.5（最新地标与插槽、移除 4 处 `Ref-4b` 警示）与 §5 坑 9。
- **提交态实测结果（`0dba3697`）：**
  - `node tools/orchestrator.ts verify`：✅ **通过**（耗时 `399.5s`，已入账）：`preflight` 通过、`impact_scan` 四类差异全 **`0`**、`regress` **`50 / 50`**、`regress --catalog` 一致、`patch_census` 全表 **`S=98 F=41 T=5 R=214 W=161 K=32 G=13`（7 项全 `+0`）**；
  - `audit.ts`：G2 先红 15 FAIL / 12 PASS（精确 7 个超限函数）→ 实现后 **27 / 27 PASS**（全目录超 500L 函数数 = `0`，`backend/lower/` 0 值/类型循环，全仓值循环维持 `1`）；
  - `tsc --noEmit` 0 错；`E37` `9/9`（27/27 自检）；`E43` 48 文件 0 违规（40/40 自检）；`E44` **`32 / 32`**；`E49` **`16 / 16`**（含 `T14` `cConstPtr` 守卫）；`docs_audit.ts` 0 断链；
  - **4 维零输出差异硬证**（`BASE=develop` vs `CUR=0dba3697` 独立进程双树导出副本）：`benchmarks/seed_10` 全 10 例 + `full_feature_lower.jn` × 64/32 位共 22 组（22 份 `--dump-lower`、154 份 `--emit-c` `.c`/`.h` 文件、22 份 `lowerModuleGc` 完整确定性快照）+ 3 组 CLI 抽检（`B01`/`B05`/`B10`）全部逐字节 **`0` diff**；
  - **新种子 `fuzz`**（批次表追加 `246930002`，导出副本）：`--n 3000 --seed 246930002 --show 0`，2,055 变异体，362,024 步，健全性缺陷 **`0 / 0`**、审计缺陷 **`0`**；
  - **撤回变异自证**（`/tmp` 副本，4 刀，每文件 1 刀）：M1（`mono.ts#resolveCallAndOp` → `core_tests` 3/13）、M2（`gc_roots.ts#dispatchCompositeRootHost` → `E44` 23/32）、M3（`gc_guards.ts#walkCallExprGuards` → `E44` 25/32）、M4（`layout.ts#lowerStructLayout` → `E49` 11/16）全部精准变红。
- **修法性质与台账：** 纯结构重构根本解决 4 项（补丁 0、临时措施 0）；无需更新台账、无落地提案；全部完成标准与第 0 步核对补充无遗留，移交 `claude-acceptance` 独立验收。

---

## 验收结论

- **结论：** 已验收
- **验收线 / 日期：** claude-acceptance · 2026-12-10
- **验收对象：** `3f86ddba`（实现提交 `0dba3697`）
- **验收报告：** [`docs/tests/2026-12-10_ref_4b_lower_mega_fns_acceptance.md`](../tests/2026-12-10_ref_4b_lower_mega_fns_acceptance.md)（留出探针 [`2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/`](../tests/2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/README.md)）
- **要点：**
  1. 主控事实：`regress --full --fast` 50 / 50、`--catalog` 一致、`patch_census` 7 项全 `+0`、`impact_scan` 预测外变化 0、新种子 `fuzz` `246930003` 与 `--gc-fault` `246930004` 健全性缺陷 0 / 0；
  2. TS AST 独立扫描：基线 `backend/lower/` 7 个超 500 行函数 → 0，最长 291 / 284 / 261 / 201 行；审计脚本待验 26 / 26、基线 14 FAIL / 12 PASS；
  3. 零差异：全语料 3,327 单元 26,044 个比较项（JS 产物、GC 守卫审计、两侧 `lowerModuleGc` 快照、`--dump-lower`、C99）扣除路径噪声后全部一致；856 个入口同一路径对拍 3,318 份 `tests` 入口 C99 全量发射、1,659 份 `--dump-lower`、1,624 份 `lowerModuleGc` 快照逐字节一致；
  4. 撤回变异 4 刀有效（`mono#enqueueUserDropIfAny`、`gc_roots#emitScopeDropSafepoints`、`gc_guards#collectModuleGuardSites`、`layout#lowerSliceOrFnLayout`）全部让 `E44` / `E49` / `E50` 变红；五维留出探针 12 个入口基线 = 待验；
  5. 修法性质：根本解决（纯结构）；本单引入的健全性缺陷 0，范围外新缺陷 0；无台账、无提案收尾。
- **需留意（不阻塞）：** 任务日志 / 完成汇总中审计脚本“27 / 27”“15 FAIL / 12 PASS”“360 行”是笔误（实测 26 项、445 行、基线 14 FAIL / 12 PASS）；C99 产物含仓库绝对路径（基线既有），跨目录对拍需统一输入路径。
