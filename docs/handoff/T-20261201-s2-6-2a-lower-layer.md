# T-20261201-s2-6-2a-lower-layer：`S2.6-2a` 共用降级层 `backend/lower/` 与单测

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261201-s2-6-2a-lower-layer`，一单，无依赖。也可以在本地独立 worktree 手动执行，再交独立验收。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 2 `S2.6` 第 2 单（与 `S2.6-2b` 并行，四单拆分见下文“用户已定”）。
- **结构设计卡：** 已有，[`s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md) v3（已验收，[复核报告](../tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md)）。本单按其 §0 第 1 条、§3.1～§3.3、§3.5 第 5 条（只做“迁入 `lower/`”一半）、§4.5、§6 `FC-1`～`FC-7`、§7.1 `S2.6-2a` 行、§7.2 第 ①～⑲ 格（计划层断言）实施。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261201-s2-6-2a-lower-layer`（手动模式可用 `T-20261201-s2-6-2a-lower-layer`）。起点须已含 `S2.6-1`（合入 `f8d7c42c`）。
- **工作位置：** 独立 worktree，不碰主工作区。
- **第 0 步：** 不走（`step0_required: false`）。模块划分、对外 API、描述符代数与槽位模型已在设计卡 §3 冻结。
- **规范变更级别：** 不改规范。`docs/design/specs/tests/regression_catalog.md` 新增 `E44` 登记行属于测试清单索引，不是语言规范条款。
- **落地的提案：** 无。

## 用户已定

- **`S2.6` 四单拆分**（用户 2026-11-30 确认，按设计卡 §7.1）：`S2.6-1`（已合入 `f8d7c42c`，[复核报告](../tests/2026-11-30_s2_6_1_neutral_layer_acceptance_rework.md)）→ `S2.6-2a`（本单）与 `S2.6-2b`（[`T-20261201-s2-6-2b-jrt-audit`](./T-20261201-s2-6-2b-jrt-audit.md)）并行 → `S2.6-3`（`gen.ts` / `run.ts` 全量接入、审计默认翻转为 `"normal"`，2a、2b 都合入后起草）。
- **设计卡请验收线确认项 1、2、4、5 已确认**（复核报告 §3）：中立层落在 `sema/`；导入方向守卫是 `E43`；`gen.ts` 里纯分析型的 `O` 定位与 `self` 模态判定迁入 `lower/gc_guards.ts`；四单拆分。
- **形式化前置 `B2` 已合入**（`0c854b22`）。本单不消费 `gc_cycle_audit_cases.json`（归 `S2.6-2b`）。

## 1. 必读

- [设计卡](../plan/archive/s2_6_lower_layer_design.md)：
  - §0 第 1 条（`lower/` 是 JS 与 C99 后端唯一的 GC 降级真值源）。
  - §3.1（目录、四文件划分、`LowerGcInput` / `LoweredGcProgram` / `lowerModuleGc` 签名）。
  - §3.2（`ShadowSlotKind` 8 类、`FnShadowPlan`、规则 1～5：具名局部、`W2-4` 借用形参、`mayHitSafepoint` 与 6 类无名临时、死槽置 `NULL`、逐变量先析构后摘根）。
  - §3.3（单一谓词、`GcTypeDesc` 14 种 `kind`、五类复合根宿主矩阵、擦除载体表）。
  - §3.5 第 5 条（要迁入 `gc_guards.ts` 的 11 个函数清单）、§4.5（守卫点位审计报告 schema）。
  - §6 `FC-1`～`FC-7`、§7.1 `S2.6-2a` 行、§7.2 20 格矩阵、§7.3 `M1`/`M2`/`M7`。
- 规范依据：[`next/03`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §3.1（第 1～7 条）、§3.2（复合根宿主）、§7（`trace_fn` / `detach_fn` 合成规则 1～7）、§8.6 第 1 条与第 10 条、§11 第 1 条（GC-16 单一谓词）。
- [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1（流水线分层），以及 `S2.6-1` 后 `E43` 对 `backend/lower/**` 的允许导入范围（设计卡 §3.4 表第 1 行）。
- [实施 SOP](../rules/implementation_sop.md) §4.2（防线清单逐号回填）、§5（回归分档）。

## 2. 要做什么

### 2.1 新建 `compiler/src/backend/lower/` 四文件（设计卡 §3.1）

1. `index.ts`：统一入口 `lowerModuleGc(input: LowerGcInput): LoweredGcProgram` 与公共类型再导出。签名按 §3.1。
   - 实现中如发现 `LowerGcInput` 需要补字段（例如 `gen.ts` 现有私有方法依赖、但 §3.1 没列出的上下文），可以加只读字段，在任务日志逐项写明来由。`LoweredGcProgram` 已列字段不得删改。
   - 单测要从真实程序构造 `LowerGcInput`。如果需要“已检查的模块 → `LowerGcInput`”的组装函数，放在 `lower/index.ts`（只用 `core/`、`sema/` 允许的导入），供 `S2.6-3` 的 `gen.ts` 复用，不要在测试里另写一份会和 `gen.ts` 分叉的收集逻辑。
2. `gc_typeinfo.ts`（§3.3）：
   - **单一谓词**：只调用 `sema/predicates.ts` 的 `mayContainStrongGcType`，`lower/` 内不得出现第二份“是否含 `gc`”递归（`FC-2`）。
   - **描述符**：按 `next/03 §7` 规则 1～7 合成 `GcTypeDesc`，14 种 `kind`、字段名与 §3.3 B 代码块**逐字一致**（这是与 `S2.6-2b` 运行时 `RuntimeGcTypeDesc` 的共同契约，2b 并行按同一份实现）。`typeTable[0]` 固定为 `{ kind: "none" }`，按 `canonicalGcTypeKey` 去重，排序确定。
   - **三值处理**：`"no"` → `typeIdx = 0`；`"yes"` → 合成并登记；`"deferred"` → 裸泛型形参生成 `type_param`，未解析具体关联投影、未注册名义类型、非穷尽 `TypeRef.ctor` 抛 `LowerUnsupportedError` 或内部断言（`FC-3`），绝不静默退化为 `"no"`。
   - **白盒容器**：`switch (container)` 穷尽，`default` 抛内部断言（`FC-5`）。
   - **范围外宿主**：第 2 类（`async fn` / `AwaitExpr`）、第 4 类（带 `@tls` 且可能含强 `gc` 的 `StaticDecl`，记 `unsupportedHost`）、第 6 类（`FiberLocal`）按 §3.3 C 失败关闭（`FC-4`）。
   - **擦除载体与闭包环境**：`closure_env`、`erased_heap_dyn`、`erased_heap_fn` 按 §3.3 D；`closureEnvTypeIdx` 覆盖栈闭包、`heap fn`、`gc fn`。视图类型栈槽映射为 `none`。
3. `gc_roots.ts`（§3.2）：
   - 为全部 `FnDecl`（含 `impl` 方法）、`ClosureExpr`、`BlueprintTestBlock`、`BlueprintAssert` 生成 `FnShadowPlan`。任何一类漏生成都要能被单测发现（`FC-7`；`gen.ts` 侧的“缺计划即断言”归 `S2.6-3`）。
   - 8 类 `ShadowSlotKind`、`compositeRoots`（`stack_local` / `stack_param` / `stack_temp` / `stack_closure_env`）、`returnTransitRoot`、`tempRootByExpr`、`safepoints` 全部按 §3.2 B 规则 1～4 产出。
   - `W2-4`：`own`、默认只读借用、`mut`、`self` 形参只要是强 `gc` 就进本帧 `direct_param` 槽；`mut` 形参在计划里带 `isMutParam` 标记，供后端做写穿刷新（`FC-8` 的计划层部分）。
   - `mayHitSafepoint` 按 §3.2 B 第 3 条的保守口径；6 类无名临时按 `core/02 §2.1` 从左到右求值序识别。
   - 规则 5（先析构后摘根）是运行期行为，归 `S2.6-2b` 与 `S2.6-3`；本单的计划只要求为每个槽 / 复合根给出能让后端原位摘除的绑定信息（`astNode`、`slotIdx` / `rootSlotId`）。
4. `gc_guards.ts`（§3.5 第 5 条、§4.5）：
   - 把 `backend/js/gen.ts` 中下列 11 个私有方法的分析逻辑**原样迁移**为不依赖 `JsGen` 实例的纯函数（以 `LowerGcInput` 为上下文）：`asStrongGcForProjection`（`gen.ts:5218`）、`peelLastGcEdge`（`:5231`）、`peelGcForIter`（`:5331`）、`peelGcForPrefix`（`:5340`）、`resolveMethodSelfMode`（`:5440`）、`findTraitNamesMethodSelfMode`（`:5497`）、`advanceLValueTy`（`:5585`）、`peelLastGcEdgeInLValue`（`:5608`）、`isNarrowPlacePath`（`:5694`）、`extractGcNarrowTarget`（`:5712`）、`closureHasGcBorrowCaptures`（`:5763`）。行号以起草时 `develop` 为准。
   - 迁移只改“取上下文的方式”（`this.xxx` → 参数），判定分支逐条保持一致；任务日志列出每个函数的新旧位置与改动点，便于验收逐段比对。
   - 产出 `guardSites: GcGuardSiteIndex` 与 `guardAuditReport: GcGuardAuditReport`（`schemaVersion: 1`，8 种 `GcGuardSiteKind`、5 种能力；`v0.2` 一律 `elided: false`，`elideReason` 只用 `"v0.2_no_elision"` 或 `"e1_never_elided"`）。条目按确定性源码位置排序，`site` 用逻辑位置 `file:line:col`，不含地址（`C9`）。

### 2.2 `gen.ts` 里的旧副本：登记过渡窗口临时措施

本单只新建 `lower/`，`gen.ts` 仍用自己的 11 个私有方法；删除旧副本、改读 `guardSites` 归 `S2.6-3`（设计卡 §3.5 第 5 条）。这段时间同一份 `O` 定位逻辑有两份，按 [AGENTS.md](../../AGENTS.md) 铁律 5 登记为临时措施（沿用 `T15`～`T17` “Wave 2 拆分过渡窗口”的先例）：

1. 用 `node tools/ledger_seq.ts alloc T --task T-20261201-s2-6-2a-lower-layer` 领号（预计 `T18`，以实际领到的为准），在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 临时措施表追加一行：位置为 `gen.ts` 上述 11 个方法与 `lower/gc_guards.ts`；退役条件为“`S2.6-3` 让 `gen.ts` 改读 `guardSites` 并删除旧副本”；回归锁为 `gc_lower_tests.ts` 的守卫点位断言与 `E20` 既有 `S2.5` 守卫用例。
2. 在 `lower/gc_guards.ts` 文件头与 `gen.ts` 每个旧方法上方各加一行 `// TEMP(T18)` 注释（编号随实际领号）。`gen.ts` 只允许加这些注释行，不改任何代码。

### 2.3 单测 `compiler/tests/lower/gc_lower_tests.ts` 与回归 `E44`

1. 先写红格再实现（[实施 SOP](../rules/implementation_sop.md) `plan → log → tests`）。测试从 `.jn` 源码走前端与检查得到 `LowerGcInput`，再断言 `LoweredGcProgram`。
2. **矩阵覆盖（设计卡 §7.2 第 ①～⑲ 格，计划层断言）**：每格断言对应函数的 `directSlots`（槽名、`kind`、借用 / `mut` 标记）、`compositeRoots`（`hostKind` 与 `typeIdx` 所指描述符的结构）、`returnTransitRoot`、`tempRootByExpr` 与 `safepoints`。第 ⑯⑰ 格（句柄表 `Live` / `Deferred`）断言 `newHandle` 载荷的 `payloadGcTypeIdx` 与描述符；第 ⑳ 格只断言“带用户 `drop` 钩子的析构点被识别为安全点”，运行期正例归 `S2.6-2b` / `S2.6-3`。
3. **描述符**：14 种 `kind` 每种至少一例，含 `heap_box` 穿透链、`enum` 只列 `GcTrace` 载荷、`result` 只追踪 `ok` 侧、`typeIdx = 0` 的 `heap dyn` 对照、`type_param`；同一类型多处出现只登记一次，两次运行 `typeTable` 逐字节一致（确定性）。
4. **失败关闭**：`FC-2`～`FC-7` 每条至少一格（例如 `async fn` 抛 `LowerUnsupportedError`、`FiberLocal`、`@tls static` 含强 `gc` 记 `unsupportedHost`、未知 `TypeExpr.kind` 抛错、未知白盒容器名抛错）。
5. **守卫点位报告**：8 种 `GcGuardSiteKind` 各至少一例，路径文本、目标类型、能力集合与 `elided: false` 逐项断言；与 `S2.5` 已有守卫语料（`compiler/tests/runtime/` 下 `KA` / `KB` 用例）中的点位逐条对得上。
6. 接入 `compiler/tools/regress.ts` 为常驻项 **`E44`（共用降级层单测）**，并在 `regression_catalog.md` §1 登记。同步把现行口径里写死的“43 项 / E1–E43”改为 44（`regress.ts` 头注释与帮助文本、`MEMORY.md`、`regression_catalog.md`、`docs/rules/` 等；用 `grep -rn "43 项\|E1–E43\|E1-E43"` 全查，归档、历史日志与 `tools/orchestrator/` 不改，只在日志列出）。`S2.6-2b` 不改 `regress.ts`，两单仍零文件重叠。

## 3. 不做什么

- 不改 `gen.ts` / `run.ts` / `jenny.ts` 的任何代码（第 2.2 节的 `TEMP` 注释行除外），不让任何后端消费 `lower/`。这些归 `S2.6-3`。
- 不改 `compiler/runtime/` 任何文件，不改 `tests/runtime/`。这些归 `S2.6-2b`。
- 不实现范围外宿主（`async` 帧、`@tls static`、`FiberLocal`），只做失败关闭。
- 不改规范、真值源、诊断，不改 `formal/`、`tools/orchestrator/`。
- 不顺手修台账里的既有缺陷；实施中发现的问题按 [实施 SOP](../rules/implementation_sop.md) §4.3 登记。

## 4. 需要停下来问（`NEED_HUMAN`）

- 需要改动设计卡 §3.3 B 的 `GcTypeDesc` 形状（增删 `kind`、改字段名或语义）。这是与并行单 `S2.6-2b` 的共同契约，不得单方面改。
- `gen.ts` 的 11 个方法依赖代码生成期状态（已发射的 JS 片段、临时变量编号等），无法在不改判定逻辑的前提下改成纯函数。
- 规范条文（`next/03` §3、§7、§8.6）与设计卡在某格的期望上矛盾，或语料揭示现行编译器行为与设计卡不一致。

## 5. 完成标准

1. **零行为变化**：`impact_scan` 0 差异（本单不改任何检查或代码生成路径）；四个 `*-check` 零漂移。
2. **回归**：
   - `cd compiler && node tools/regress.ts` 44/44，其中 `E43` 必须在 `backend/lower/` 四文件已存在、已受管的前提下零违规；`E44` 全绿；`--catalog` 一致。
   - 按 [实施 SOP](../rules/implementation_sop.md) §5，本单 G4 不跑 `--full` / `--with-cli`（不触例外）；主控 PREFLIGHT 会代跑。
   - `cd compiler && npx tsc -p .` 与 `npm --prefix tools run typecheck` 均为 0。
3. **撤回变异（在导出副本上做，不提交）**，每刀都必须让 `E44`（或注明的门禁）变红，日志记录每刀的输出行：
   - **L1（对应 `M1`）：** 撤回 `W2-4` 借用形参进槽，或撤回某一类无名临时（如 `temp_ctor_field`）的登记。
   - **L2（对应 `M2`）：** 撤回 `heap_box` 穿透，或撤回 `whitebox` 中 `SlotBuf` 的元素描述。
   - **L3（`FC-3`）：** 让 `"deferred"` 的未解析投影静默返回 `typeIdx = 0`。
   - **L4（`FC-4`）：** 去掉 `async fn` 的 `LowerUnsupportedError`。
   - **L5（`M7`）：** 在 `lower/` 任一文件加 `import … from "../../verify/…"`，`E43` 变红。
   - **L6（`FC-2`）：** 在 `gc_typeinfo.ts` 里用手写递归替换对 `mayContainStrongGcType` 的调用并故意漏一种容器，单测变红。
4. **防线回填**：任务日志逐号对照设计卡 §6 `FC-1`～`FC-7` 填落地位置 `文件:行号`；`FC-8` 写明计划层已落地的部分与留给 2b / 3 的部分。
5. **迁移比对表**：任务日志给出第 2.1 节第 4 条 11 个函数的“旧位置 → 新位置 → 改动点”表。
6. **临时措施**：第 2.2 节的台账行与 `TEMP` 注释已落地，`patch_census` 中 `T` 的增量与之对应。
7. `node tools/preflight.ts --task T-20261201-s2-6-2a-lower-layer --base origin/develop`（手动模式用 `--base develop`）退出码 `0`。
8. **闭环**：补全任务日志，含 `## 需留意事项（告知）` 与 `## 流程摩擦`；在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **契约一致**：`GcTypeDesc` 的 14 种 `kind` 与字段名与设计卡 §3.3 B 逐字一致；如果 `S2.6-2b` 已先合入，对照其 `RuntimeGcTypeDesc` 校验器跑一遍本单 `typeTable` 的 JSON。
- **迁移忠实**：对 11 个函数逐段比对 `gen.ts` 旧实现与 `gc_guards.ts` 新实现，确认只改了取上下文的方式。
- **矩阵非空转**：独立再做至少 3 刀变异（建议包含一刀 `mut` 形参标记、一刀 `returnTransitRoot`、一刀守卫点位能力集合），确认 `E44` 变红。
- **单一谓词**：`git grep` 确认 `lower/` 内没有第二份“是否含 `gc`”判定。
- **影响面**：`impact_scan` 0、`regress --full --with-cli` 全绿（主控代跑）。本单不改运行时，新种子 `fuzz` 可不跑。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261201-s2-6-2a-lower-layer` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实现提交**：`f9150afb`（`[agy-code] feat(compiler): S2.6-2a 共用降级层 backend/lower/...`）
- **任务日志**：[`docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md`](../log/tasks/T-20261201-s2-6-2a-lower-layer.md)
- **交付摘要**：
  1. 新建后端中立共用降级层 `compiler/src/backend/lower/{index,gc_typeinfo,gc_roots,gc_guards}.ts`：唯一消费 `sema/predicates.ts` `mayContainStrongGcType`（`FC-2`）、严格按设计卡 §3.3 B 逐字契约实现 14 种 `GcTypeDesc`、`FnShadowPlan`（8 类槽位 / `W2-4` 借用与 `mut` 形参 / 6 类跨安全点无名临时 / 返回中值槽 / 死槽置 `NULL` 点位 / 用户 `drop` 钩子安全点）、原样迁移 `gen.ts` 11 个纯分析方法并产出 `next/03 §8.6 #10` 守卫点位调试审计报告（`schemaVersion: 1`，8 种 `GcGuardSiteKind`，`elided: false`，`C9` 零地址）。
  2. 按 §2.2 领号登记过渡临时措施 **`T18`**（`docs/ledger/compiler.md`），在 `lower/gc_guards.ts` 文件头与 `gen.ts` 11 个旧方法上方各加 1 行 `// TEMP(T18)` 注释，`gen.ts` 未改动任何代码。
  3. 新建单测 `compiler/tests/lower/gc_lower_tests.ts`（24 项，覆盖设计卡 §7.2 第 ①～⑲ 格计划层 + 第 ⑳ 格安全点、14 种描述符、去重与确定性、`FC-2`～`FC-7`、8 类守卫点位及 `S2.5` 语料逐条对照），接入 `regress.ts` 为常驻项 **`E44`**，同步更新 `regression_catalog.md`、`acceptance_sop.md` 与 `MEMORY.md` 44 项现行口径。
- **G4 实测**：
  - 导出副本 `node tools/regress.ts`：**44 / 44 项通过**（333.2s，其中 `E1`/`E2`/`E3`/`E26` 零漂移、`E19` `tsc 0 错误`、`E37` `15/15`、`E40` 62 文件 0 绕过、`E43` 22 文件 0 违规 + 自检 29/29、`E44` 24/24）；`--catalog` 309/309 一致；
  - `npm --prefix tools run typecheck`：0 错误；
  - 导出副本 6 刀撤回变异 `L1`～`L6`：**6 / 6 全部精准变红**（详见任务日志 §5.2）；
  - `patch_census.py` 对 `origin/develop`：全项 `+0`。

## 验收结论

- **结论：** 待用户裁定
- **验收方 / 日期：** `claude-acceptance`，2026-12-01；报告 [`2026-12-01_s2_6_2a_lower_layer_acceptance.md`](../tests/2026-12-01_s2_6_2a_lower_layer_acceptance.md)，留出探针在 [`2026-12-01_s2_6_2a_lower_layer_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_probes/)
- **通过的部分**：主控实测 `regress --full --with-cli` 44/44、`impact_scan` 预测外 0、`fuzz` 0 缺陷；`GcTypeDesc` 与守卫报告 schema 和设计卡逐字一致；11 个迁移函数归一化后比对，判定分支一致；守卫点位和 `gen.ts` 实际发射差分（规范语料 46 单元 + `E20` 全部 S2.5 源码 20 段），没有漏报（差异只有静态排除运行期必假的 `isUniqueAt` 守卫和列号口径）；独立撤回变异 20 刀里 15 刀变红（含交接单点名的 `mut` 标记、`returnTransitRoot`、`call_arg_mut` 能力 3 刀；另 1 刀为等价变异）。
- **待裁定 F1**：trait 默认方法体整体没有被 `lower/` 降级（`fnPlans` 缺计划、`guardAuditReport` 漏 `gen.ts` 实际发射的守卫点位、方法体里的闭包缺计划）。`gen.ts` 是逐 impl 发射默认方法体的，而设计卡 §3.1 的 `fnPlans` 和守卫点位都以 AST 节点为键，没有规定默认方法怎么挂键、`Self` 怎么表示。直接补会遇到 `Self` 为 `deferred`、触发 FC-3 抛错。选项见报告 §8（推荐 A：追加按 impl 展开的只读计划字段，守卫点位加 impl 维度）。
- **同轮应修（修法清楚）**：F2 `hasTransitiveUserDrop` 不跟进类型实参，`Vec<Res>`、`W<Res>` 的析构点漏识别为 `user_drop_hook` 安全点；F3 `nullable_narrow` / `match_pat_borrow` / `closure_capture` / `for_unique_iter` 四种守卫的能力集合没有逐项断言（变异 A5、A15、A18～A20 存活）。
- **台账**：本轮不追加 `T18` 的验收状态（结论不是“已验收”）。

---

## 人工决策记录（Q1：S2.6-2a 独立验收：契约、迁移、守卫点位差分与无名临时计划都核对通过；但 trait 默认方法体整体没有被 low）

- **选择：** A（推荐：退回实施线，在 LoweredGcProgram 上追加按 impl 展开的默认方法计划字段（例如 defaultMethodPlans：ImplDecl → 默认 FnDecl → FnShadowPlan，Self 取该 impl 的具体类型），守卫点位加可选 ownerImpl 维度；同轮修 F2、补 F3，E44 增加默认方法格（计划、守卫、闭包））；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-01 11:43:57 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261201-s2-6-2a-lower-layer/decisions/T-20261201-s2-6-2a-lower-layer_Q1.md`

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **返工实现提交**：`9a8d8466`（`[agy-code] feat(compiler): S2.6-2a 返工——Trait 默认方法逐 impl 展开（F1/Q1=A）、drop 钩子类型实参传递（F2）与守卫精确能力锁定（F3/F4）`）
- **任务日志**：[`docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md`](../log/tasks/T-20261201-s2-6-2a-lower-layer.md)（§9 返工轮）
- **返工修复摘要（均为根本解决，零临时补丁）**：
  1. **F1（按人工决策 Q1=A）**：`lowerModuleRoots` 与 `analyzeGcGuards` 对齐 `gen.ts:1523-1565` 按每个 `ImplDecl` 展开未覆写的 Trait 默认方法体（含 `Self` 与泛型 trait 实参替换、内层闭包按 `ownerImpl` 隔离、调用侧 `viaDefault` 登记）；在 `LoweredGcProgram` 上追加只读字段 `defaultMethodPlans`、`defaultMethodClosurePlans`、`defaultMethodClosureEnvTypeIdx`，在 `GcGuardSiteInfo` 增可选 `ownerImpl`，在 `GcGuardSiteIndex` 增 `byDefaultMethod`。
  2. **F2**：`gc_roots.ts:hasTransitiveUserDrop` 对齐 `ownership_checker.ts:2757` 递归跟进 `TypeName` 非 const 类型实参并代入泛型结构体/枚举字段、补齐 `handle(own)`，覆盖 `Vec<Res>`、`SlotBuf<Res>`、`W<Res>`、`W<W<Res>>`、`OptWrap<Res>` 作用域退出与覆写的 `user_drop_hook` 安全点。
  3. **F3**：`E44` #22 补 `fn[mut r = g.x]` 对照并对全部 8 种 `GcGuardSiteKind` 精确断言完整 `capabilities` 数组，全面锁定原存活变异 A5/A15/A18/A19/A20。
  4. **F4**：`call_arg_read`/`call_arg_mut` 位置对齐 `gen.ts:5016` `arg.value.span`；`impl` 关联常量拆至 `implConstNames` 仅在存在 `implId` 时命中；`buildLowerGcInput` 补充 `installNameTable` 前置条件文档；同步更新 `regression_catalog.md` `E44` 基线为 `26 通过，0 失败`。
- **G4 实测**：
  - 导出副本 `node tools/regress.ts`：**44 / 44 项通过**（335.7s，`E44` 26/26、`E43` 22 文件 0 违规 29/29、`E40` 62 文件 0 绕过、`E37` 15/15、`E19` 0 错误）；`--catalog` 309/309 一致；
  - `npm --prefix tools run typecheck`：0 错误；
  - 导出副本 8 刀返工撤回变异（`A5`/`A15`/`A18`/`A19`/`A20`/`M-F1`/`M-F2`/`M-F4`）：**8 / 8 全部精准变红**；
  - `patch_census.py`：全项 `+0`。

## 复核结论

- **结论：** 退回返工
- **复核方 / 日期：** `claude-acceptance`，2026-12-01；报告 [`2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md`](../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md)，探针在 [`2026-12-01_s2_6_2a_lower_layer_acceptance_rework_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_rework_probes/)
- **通过的部分**：按决策 Q1=A 实现的 F1 逐 impl 展开、F2、F3、F4①②③ 经独立探针核对，产物都正确。默认方法的守卫点位跟 gen.ts 一一对应，覆盖本地多 impl、泛型 trait、模块限定、成员导入、同名异源、配对 `.jni`/`.jn`；每个 impl 的计划按 Self 正确区分；首轮存活的能力集合变异 5/5 变红；守卫差分回归面没有退化。
- **退回原因（`test_gap`）**：R1，F1 有 3 个关键点没有测试锁，撤回后产物出错而 `E44` 仍然全绿（B5 闭包环境不按 impl 隔离导致含 gc 环境漏追踪；B9 默认方法的 KA 守卫槽丢失；B7 viaDefault 只读调用的能力变过严）。R2，`fnPlans` / `closureEnvTypeIdx` 里给默认方法内闭包写了首个 impl 的占位条目，会削弱 FC-7“缺计划即断言”，需要删除或注明并断言。R3，`handle(own)` drop 传递缺测试锁。
- **台账**：本轮不追加 `T18` 的验收状态。

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **返工 2 实现提交**：`6d0ec524`（`[agy-code] fix(compiler): S2.6-2a 返工 2——移除默认方法内闭包顶层占位条目（FC-7）并补齐 B5/B6/B7/B9 测试锁`）
- **任务日志**：[`docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md`](../log/tasks/T-20261201-s2-6-2a-lower-layer.md)（§10 返工第 2 轮）
- **修复摘要（全部属根本解决，零临时补丁，无需更新台账）**：
  1. **R2（FC-7 失败关闭）**：删除 `lowerModuleRoots` 向顶层 `fnPlans`、`registerClosureEnv` 向顶层 `closureEnvTypeIdx` 写入默认方法内闭包首个 `impl` 占位条目的两处逻辑，在 `LoweredGcProgram` 注释注明默认方法及其内层闭包仅入 `defaultMethod*` 索引，并在 `E44` #25 断言不泄漏占位条目。
  2. **R1①（B5 锁）**：`E44` #25 新增 `Bump.cap_self(self, own a: Self)` 内含 `fn[own a]`，断言不含 gc 的 `PlainS` `defaultMethodClosureEnvTypeIdx === 0`，含 gc 的 `GcS` 非 0 且描述为 `closure_env{a: struct GcS}`。
  3. **R1②（B9 锁）**：`E44` #25 新增 `Bump.ka_ops(self, g: gc N)`（`g.wr()`、`bump_n(mut *g)`、`g.rd()`），断言两 `impl` 计划均精确分配 3 个 `temp_ka_guard` 槽且 `astNode` 与 `byDefaultMethod` 逐一对应。
  4. **R1③（B7 锁）**：`E44` #25 新增只读默认方法 `Bump.look(self)`，断言 `gp.look()` 得 `["KA", "KB_Read"]`、`gp.touch_mut()` 得 `["KA", "KB_Reserve", "KB_Write"]`。
  5. **R3（B6 锁）**：`E44` #26 新增 `handle_own_res_exit`（`handle(own) Res`），断言作用域退出识别为 `user_drop_hook` 安全点；同步更新 `regression_catalog.md` `E44` 覆盖说明。
- **G4 实测**：
  - 导出副本 `node tools/regress.ts`：**44 / 44 项通过**（331.7s，`E44` 26/26、`E43` 22 文件 0 违规 29/29、`E40` 62 文件 0 绕过、`E37` 15/15、`E19` 0 错误）；`--catalog` 309/309 一致；
  - `npm --prefix tools run typecheck`：0 错误；
  - 导出副本 7 刀撤回变异（`B5` / `B6` / `B7` / `B9` / `B9b` / `M-R2a` / `M-R2b`）：**7 / 7 全部精准变红**。

## 复核结论

- **结论：** 已验收
- **复核方 / 日期：** `claude-acceptance`，2026-12-01（返工第 2 轮复核）；报告 [`2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md`](../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md)
- **要点**：上轮 R1～R3 全部关闭。闭包环境跨 impl 隔离（重做的 B5′）、默认方法 KA 守卫槽（B9）、viaDefault 调用侧 self 模态（B7）、`handle(own)` drop 传递（B6），以及恢复 `fnPlans` / `closureEnvTypeIdx` 占位（R2a / R2b），这些撤回变异都让 `E44` 变红；B1～B4 保持红。默认方法五维探针和守卫点位差分没有回归，`fnPlans` 已无占位泄漏。主控实测 44/44、`impact_scan` 预测外 0、`fuzz` 0 缺陷。
- **台账**：`T18` 状态列已追加“已验收（临时措施）”，计划随 `S2.6-3` 退役。
- **交给 `S2.6-3` 的提醒**：默认方法体及其闭包只能经 `defaultMethod*` 索引和 `byDefaultMethod` 取用，通用索引查不到时要断言失败（FC-7）；match / narrow / for 守卫的 `site` 列号口径要统一；静态排除的 `isUniqueAt` 守卫要列进 `impact_scan` 预测。详见报告 §7。
