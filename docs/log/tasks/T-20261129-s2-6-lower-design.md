# T-20261129-s2-6-lower-design 任务日志（`S2.6` 结构设计卡——共用降级层 `backend/lower/`、`jrt` 审计模式与四项独立审计）

- **任务 ID：** `T-20261129-s2-6-lower-design`（批次 `B-20261129-s2-6-lower-design`，纯文档）
- **交接单：** [`docs/handoff/T-20261129-s2-6-lower-design.md`](../../handoff/T-20261129-s2-6-lower-design.md)
- **结构设计卡：** [`docs/plan/archive/s2_6_lower_layer_design.md`](../../plan/archive/s2_6_lower_layer_design.md)（双向链接）
- **工作分支：** `orch/T-20261129-s2-6-lower-design`（对照基准 `origin/develop` @ `5ccdce49`，起草基准 `HEAD` = `b00515e9`）
- **设计卡提交：** v1 `760c8533`；v2 返工 `b37e0764`；v3 第 2 轮返工 `eea9f4cd`（`[agy-code] docs(plan): S2.6 结构设计卡 v3 返工修订——按 Q1 落地 JRT-INV-1 结构性不变式、FC-17 与 R6 勘误`）
- **当前状态：** 🔎 自检通过，待独立验收（第 2 轮返工完成，待 `claude-acceptance` `opus-high` 按实施 SOP §4.2 复审）
- **执行方：** `agy-code`（2026-11-30）

---

## 1. 做了什么

在基准 `HEAD = b00515e9`（已合入 `S2.4`、`S2.5` 与形式化 `B2` `0c854b22`）上逐项盘点编译器源码、运行时、规范卷（`next/03`、`runtime/04`、`core/05`）与 `B2` 定理/向量，完成并提交 `S2.6` 结构设计卡 [`docs/plan/archive/s2_6_lower_layer_design.md`](../../plan/archive/s2_6_lower_layer_design.md)（746 行，`760c8533`），完整回答交接单 A～F 与实施 SOP §4.2 四项必备内容：

1. **现状盘点（§1，对应 A.1～A.3 + SOP §4.2 第 1 项）**：
   - 核实并逐行验证 60+ 处 `文件:行号` 断言与 `gen.ts`（6,130 行）全部 `gc` 运行期调用统计，明确迁入 `backend/lower/` 与留驻 `backend/js/` 的边界；
   - 将 `gc_rt.ts`（744 行）与 `jrt.ts`（6,551 行）同 `next/03 §2.4` `JnGcHeapDomain` 逐字段对照，列出已有项与审计模式新增项（`shadowTop`、`compositeRootsHead`、`markStack`、`typeTable`、句柄表第 5 类复合根接入）；
   - 给出不违反“`lower/` 禁止 import `verify/`”的中立层下沉方案：`verify/{type_names,bound_alias,predicates}.ts` 迁至 `sema/`、抽出 `core/gc_type.ts`（13 行）与 `sema/type_subst.ts`（约 140 行），列出全仓全部 36 个不重复引用点文件及 `E37` / `E40` / `E42` 同步点。
2. **流水线核对与 AST 触点清单（§2，对应 SOP §4.2 第 2、3 项）**：
   - 按 `compiler_architecture_guide.md §1` 逐阶段核对消费方，确认零平行表、零裸名索引；
   - 明确 `S2.6` 不改 `core/ast.ts` / `NON_CHILD_KEYS`，并附全仓 `core/`、`resolve/`、`backend/` AST 节点构造与浅拷贝 grep 触点清单（重点锁定 `gen.ts:2042-2090` `emitTest`/`emitAssert` 合成 `FnDecl` 必须由 `lower/gc_roots.ts` 覆盖）。
3. **共用降级层 `backend/lower/` 设计（§3，对应 B.1～B.5）**：
   - 划分 `index.ts`、`gc_typeinfo.ts`、`gc_roots.ts`、`gc_guards.ts` 四文件及签名级 API；
   - `gc_roots.ts` 覆盖具名局部、`W2-4` 借用形参全进槽（含 `mut` 形参写穿同步防悬根）、6 类跨安全点无名临时、`KA` 守卫直接根槽（`next/03 §8.6 #1`）、`__ret_slot` 返回中值槽、急切死槽置 `NULL` 与逐变量先析构后摘根序；
   - `gc_typeinfo.ts` 唯一调用 `sema/predicates.ts` 的 `mayContainStrongGcType`，产出 `trace_fn`/`detach_fn` 同源的 14 形态代数描述符 `GcTypeDesc`（覆盖 `next/03 §7` 7 条法则、五类复合根宿主及范围外第 2/4/6 类失败关闭、栈闭包与 `heap dyn`/`heap fn`/`gc dyn`/`gc fn`）；
   - 定义常驻导入方向守卫 `compiler/tools/lower_import_guard.ts` 接入 `regress.ts` **`E43`**；明确 `gen.ts` 消费方式与约 260 行重复分析逻辑的清理。
4. **`jrt` 审计模式、四项独立审计与 `B2` 衔接（§4，对应 C.1～C.6）**：
   - 严格落实护栏 `G1`：`runtime/gc_audit.ts` 经 `jrtExtractTrueGcSlots` 仅按 `jrt.ts` 自身 `scopes`/`temps`/`htab`/`liveObjs` 与 `Value.k` 标签算出独立真值，零读取 `lower/` 描述符；给出漏根 / 悬根 / 漏追踪 / 漏拆边四项精确定义与 4 个新增 `ViolationKind`；
   - 逐条映射 `formal/JennyCore/GcCycleAudit.lean` 全部核心定理（`:5856`、`:5863`、`:5871`、`:5879`、`:5893`、`:5923`、`:5996`、`:6606`/`:6639`/`:6687`/`:6712`、`:6865`），并设计 `E18`（`jrt_tests.ts`）消费 `formal/vectors/gc_cycle_audit_cases.json` 全部 24 条向量（`GCA-01`～`GCA-24`，0 跳过）；
   - 由 `lower/gc_guards.ts` 产出 `next/03 §8.6 #10` 守卫点位调试审计报告；冻结 `schema_version: 1` NDJSON 标准黄金事件流（13 类事件、`C9` 零裸地址、`runtime/golden_stream.ts`）。
5. **`S2.7` 边界、失败关闭清单与四单拆分（§5～§7，对应 D、E、SOP §4.2 第 4 项）**：
   - 锁定 `gc_rt.ts` 单一共用标记引擎 `gcMarkFromRoots` 与拆边引擎 `detachByDesc` 供 `S2.7` 复用；明确 `T17` 在 `S2.6` 保持不动；
   - 给出 16 条编号失败关闭防线清单（`FC-1`～`FC-16`）；
   - 拆为 4 张不重叠实施单（`S2.6-1` → 并行 `S2.6-2a` / `S2.6-2b` → `S2.6-3`），附 20 格复合根全矩阵与 7 刀撤回变异计划（`M1`～`M7`）；预计 `impact_scan` 0 静态诊断变化，`library/`、`benchmarks/` 0 改动。
6. **台账与提案**：本单为纯设计文档，交接单未点名任何台账条目或待落地提案，**无需更新台账**。

---

## 2. 提交记录

1. `760c8533`：`[agy-code] docs(plan): S2.6 结构设计卡——共用降级层 backend/lower/、jrt 独立真值四项审计、B2 衔接、黄金流 v1 与四单拆分`（`docs/plan/archive/s2_6_lower_layer_design.md`，v1）
2. `5b18c357`：`[agy-code] docs(tasks): T-20261129-s2-6-lower-design 任务日志与交接单完成情况汇总`（v1 日志与交接汇总）
3. `b37e0764`：`[agy-code] docs(plan): S2.6 结构设计卡 v2 返工修订——关闭评审 R1～R6 与 CLI 默认审计口径`（`docs/plan/archive/s2_6_lower_layer_design.md`，v2，782 行）
4. `0aaceffb`：`[agy-code] docs(tasks): T-20261129-s2-6-lower-design 返工日志与交接单返工汇总`（v2 日志与交接汇总）
5. `eea9f4cd`：`[agy-code] docs(plan): S2.6 结构设计卡 v3 返工修订——按 Q1 落地 JRT-INV-1 结构性不变式、FC-17 与 R6 勘误`（`docs/plan/archive/s2_6_lower_layer_design.md`，v3，808 行）
6. 本轮返工日志提交（`docs(tasks)`）：`docs/log/tasks/T-20261129-s2-6-lower-design.md`、`docs/handoff/T-20261129-s2-6-lower-design.md`

---

## 3. 返工修订（响应评审 [`2026-11-30_s2_6_lower_design_acceptance.md`](../../tests/2026-11-30_s2_6_lower_design_acceptance.md)）

对照独立验收报告提出的 `R1`～`R6` 与确认项 #3 补充，先对源码（`arena_rt.ts:30`、`gc_rt.ts:301-315`、`jrt.ts:1358, 2352, 3210`、`type_utils.ts:86-254, 447-450`、`ref_exec.ts:62, 65, 208-211`、`fuzz.ts:1364-1375`、`GcCycleAudit.lean:338, 354`）逐行复核，再于 `b37e0764` 完成设计卡 v2 修订（纯文档返工，全部属设计口径根本修正，无临时补丁）：

| 评审编号 | 原问题 | v2 修正方案与落点 |
| :-: | :--- | :--- |
| **R1** | 悬根判据 ② 按 `!TrueDirectRoots.has(o)` 判齐过严，误报 `W2-4` 借用形参（如 `f(a.b)`） | §4.1 `JnGcShadowFrame` 新增 `jrt` 侧 `boundCells: (Cell \| null)[]`；§4.2.B 悬根条件 ② 改为 `!TrueReachable.has(o)`（对齐 `B2` `:5863`/`:6865` `M' ⊆ Reachable(s)`），并增设条件 ③ `boundCells` 核对（`STALE_SLOT_NOT_NULLED` / `STALE_SLOT_MISMATCH`）及条件 ④ 复合宿主失活/移交未清；同步更新 `FC-8`、`FC-15`、`M3` |
| **R2** | 独立真值漏途中值（`gcAlloc` 载荷 `gc_rt.ts:301-315`、`gcFn` 环境 `jrt.ts:1358` 等），压力点步进守恒误断言 | §3.5、§4.2.A、§4.3 全量盘点 5 类途中持有窗口（`gcAlloc` 载荷、`gcFn` `env`、`rt.box`/`rt.newHandle`、`emitReturnCode` 返回中值、`own` 实参移交）：`gen.ts` 改走 `rt.gcAllocFromLoc`/`rt.gcFnFromLoc` 先入 `rt.temps` 再审计，`Runtime` 自建独立 `returnTransitStack`（绝不读 `lower/` `__ret_slot`，保 `G1`），直调 `gcAlloc`/`gcFn` 经 `pendingValues` 纳入真值；同步更新 `FC-14` |
| **R3** | `E43` 规则与 `runtime/arena_rt.ts:30` 既有 `import type` 冲突 | §3.4 与 `FC-1` 明确 `lower_import_guard.ts` 区分 `import type` 与值导入：`runtime/{gc_rt,gc_audit,golden_stream}.ts` 仍零 `src/**`；`runtime/arena_rt.ts` 禁一切 `src/**` 值导入及 `src/{verify,backend,sema}/**` 全部导入，仅放行来自 `src/core/**` 的纯 `import type` |
| **R4** | `sema/type_subst.ts` 抽取漏 `replaceProjHead`（`type_utils.ts:166`）与 `intLitValue`（`:447`）及关联辅助 | §1.4 与 `S2.6-1` 完整迁出全部 7 符号（`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead`、`substTypeParamsStatic`、`intLitValue`，仅依赖 `core/ast.ts` + `sema/type_names.ts`），更新全仓 38 个不重复文件（含 15 处 `type_subst` 消费方），注明不改历史脚本 `tools/decl_split_manifest.ts` |
| **R5** | 新增 `GC_AUDIT_*` 在 `tools/ref_exec.ts` / `fuzz.ts` 差分分类未定义、文件未归单 | §2.1、§4.2.C、§4.1、§7.1 明确 `GC_AUDIT_*` 严禁进 `CAPTURE_TAGS`/`ARENA_CAPTURE_TAGS`，`corpus.ts` 增 `isGcAuditViolation`，`ref_exec.ts:208-211`（含 `--neg`/`--neg-arena`）与 `fuzz.ts:1364-1375` 抢先分流进 `auditDefects` 并强制退出码 `1`（绝不归入 `rejectedBad`/`knownGap`）；明确 `S2.6-2b` 默认先设 `"off"`、`S2.6-3` 归属 `corpus.ts`/`ref_exec.ts`/`fuzz.ts` 并同步翻转默认 `"normal"` |
| **R6** | `B2` `shadowInDeg` 计入 `rc` 与 `W2-4` 借用槽不持 `rc` 的抽象映射及 `E18` 回放构图未写明 | §4.4.A 增抽象映射说明（引 `GcCycleAudit.lean:338, 354`：`shadowSlots` 对应 `jrt` 拥有单元，`W2-4` 借用槽落在计数模型之外但恒满足 `o ∈ TrueReachable` 保定理 ②）；§4.4.B 明确 `E18` 回放每条 `shadowRoots`/`compositeRoots` 须同步在 `rt.scopes` 建 `owned = true` `Cell` 并绑定 `boundCells` |
| **确认项 #3 + 细微行号** | 需显式确认 `jenny run` CLI 默认 `gcAuditMode`；`gen.ts:5912` 为 `guardListCode` 起点 | §4.1、§4.3 与确认项 #3 显式明确 `S2.6-3` 起 `jenny run` CLI 同步默认 `"normal"`（支持 `--gc-audit=off\|normal\|stress`）；§1.2 细化为 `gen.ts:5912-5987（guardListCode / wrapCallWithGuards）` |

### 3.2 第 2 轮返工（响应复核 [`2026-11-30_s2_6_lower_design_acceptance_rework.md`](../../tests/2026-11-30_s2_6_lower_design_acceptance_rework.md) 与用户决策 Q1 选 A）

用户就 Q1（同根因返工上限）拍板选 A（按建议处理后续跑）。先对 `compiler/runtime/jrt.ts` 全部 `dropValue(` 调用点（共 27 处）与 `exit`/`tend`/`dropCell`/`assign`/`lwrite`/`finishHandleDestroy`/`clearVec`/`truncateVec`/`dropValue` 全分支（`:1759-1767`、`:1885-1905`、`:1982-2005`、`:2043-2063`、`:2802-2954`、`:3073`、`:3110`、`:3399-3411`）、`gc_rt.ts:612` 及 `gen.ts:1702, 1704` 逐行核对，再于 `eea9f4cd` 完成设计卡 v3 结构性方案修订（根本解决，无临时补丁）：

| 复核条目 | 原问题 | v3 结构性修正方案与落点 |
| :-: | :--- | :--- |
| **R7（结构性不变式）** | v2 仍采用逐窗口列举，遗漏 `exit` `:1886`、`tend` `:3401`、`assign` `:1999-2004`、`dropValue` `rec` 钩子等析构途中窗口 | §4.2.A 改写为单一结构性不变式 **`JRT-INV-1`**（五处互斥且完备的 `jrt` 自有登记处：`rt.scopes`、`rt.temps`、`rt.htab`、`domain.liveObjs`、`rt.inFlightOwners`，零 `lower/` 依赖）；单一入口保障：① `exit`/`tend`/`dropCell` 改为先析构再移出（drop-then-pop，传 `alreadyTracked = true`）；② `dropValue(v, site, alreadyTracked = false)` 默认自动压入/弹出 `rt.inFlightOwners`（覆盖全仓全部脱离值析构点），`dropDetachedCells` 统一覆盖 `vec`/`clearVec`/`truncateVec`，同步在 `lower/` 侧为脱离复合旧值挂瞬态复合根；③ 非析构在途交接统一复用 `rt.inFlightOwners` |
| **R7（部分析构计数口径 + `FC-17`）** | 钩子期与字段释放后计数口径及真值失配 vs 降级缺陷未隔离 | §4.2.A 机制 4 统一全分支“先传 `alreadyTracked = true` 递归、再在 `finally` 置移出标记”（`rec` `:2839` 移至 `finally`、`enum` `:2866` 补 `v.mv` + `finally`、`box`/`slotbuf`/`res`/`hfn` 同步 `finally` 标记），与 `jrtExtractTrueGcSlots` 已识别标记完全对齐；§4.2.A & §6 新增 **`FC-17`**（守恒前置校验优先执行，失配立即中断并抛 `GC_AUDIT_TRUTH_INCONSISTENT`，绝不误报 `GC_AUDIT_*`），同步更新 `FC-14` 与 §4.3 |
| **R7（正例与影响面）** | 矩阵第 ⑳ 格与 `M6` 缺正例证明零误报；`S2.6-2b` 将 `jrt.ts` 改动称为“薄接线” | §7.2 第 ⑳ 格补齐 4 类析构钩子正例（含同域前序变量、`tend`、`assign` 覆写复合旧值、嵌套复合字段）均须压力审计 0 报告；§7.3 `M6` 改为正反配对校验；§0、§2.1、§7.1 如实将 `S2.6-2b` 标注为“`jrt.ts` 析构路径语义层重构，触及 `E18`、`E20`～`E24` 全量执行路径与 `fuzz`” |
| **R6 勘误** | §4.4.A 写借用形参 cell 为 `owned = false` | §4.4.A 修正为“只读借用形参 `Cell` 实际为 `owned = true`、值为 `Loc`（`gen.ts:1702, 1704`），`mut`/`self` 为 `owned = false`、值为 `Loc`，经 `jrtExtractTrueGcSlots` 均产出 0 条强边，落在 `B2` `shadowInDeg` 模型之外” |

---

## 4. 验证实测

本单为纯文档单（不改规范、真值源、编译器、运行时、语料），按交接单完成标准第 3 条不跑 `regress` 与 `fuzz`，验证 `文件:行号` 核对、`docs_audit` 与 `preflight`：

- **v1 `文件:行号` 核对（基准 `HEAD = b00515e9`）**：70 处核心 `文件:行号` 经 Node 逐行校验全部匹配一致。
- **v2 返工增补 `文件:行号` 与消费方核对（`HEAD = 5f469358`）**：实测验证 `arena_rt.ts:30`、`gc_rt.ts:301-315`、`jrt.ts:1358, 2352, 3210`、`type_utils.ts:86-254, 311, 380-381, 447-450, 478, 547`、`ref_exec.ts:62, 65, 208-211`、`fuzz.ts:1364-1375`、`gen.ts:5912, 5931, 5987`、`GcCycleAudit.lean:338, 354` 全部精确一致；`git grep` 确认 `type_subst` 7 符号全仓消费方为 15 个编译源文件（全量下沉共 38 个不重复文件，另 1 处为历史脚本 `tools/decl_split_manifest.ts`）。
- **v3 第 2 轮返工增补 `文件:行号` 核对（`HEAD = fd81fbca`）**：实测验证 `jrt.ts` 30 处行号（`:1759, 1762-1763, 1885-1886, 1889, 1894, 1982, 1988, 1995, 1999, 2004, 2043, 2051, 2062, 2802, 2818, 2839, 2841, 2866, 2871, 2882, 2897, 2912, 2918, 3073, 3110, 3399, 3401, 3405`）、`gc_rt.ts:612` 与 `gen.ts:1702, 1704` 全部精确一致，全仓 `dropValue(` 调用点经 `git grep` 全量核实。
- **`cd compiler && node tools/docs_audit.ts`（v3 返工后实测）**：实测退出码 `0`，`核心文档链接：失效链接 0 个（183 个文件）`，`T-20261129-s2-6-lower-design.md` 已闭环（不在缺汇总清单中）。
- **`node tools/preflight.ts --task T-20261129-s2-6-lower-design --base origin/develop`**：本返工日志提交后立即于干净提交态执行校验退出码 `0`。

---

## 5. 没做 / 交接

- **按交接单“不做什么”未做**：未编写任何实现代码，未改规范、真值源、编译器、运行时与语料，未起草 `S2.6` 后续实施单（待 `claude-acceptance` 独立复审通过并经用户确认拆单后再起草）。
- **交接给独立验收线（`claude-acceptance` `opus-high`）**：
  - 交付物：[`docs/plan/archive/s2_6_lower_layer_design.md`](../../plan/archive/s2_6_lower_layer_design.md)（v3 `eea9f4cd`，808 行）；
  - `## 待用户裁定项`：**无**；
  - `## 请验收线确认项`：第 1、2、4、5 项已确认；第 3 项（默认 `gcAuditMode: "normal"`，含 `jenny run` CLI 与 `S2.6-2b ("off") → S2.6-3 ("normal")` 切换）在 R7 以 `JRT-INV-1` + `FC-17` 关闭后请于复审确认；
  - **无需更新台账**（本单纯设计文档，无新增/修改台账编号或提案状态）。

---

## 需留意事项（告知）

1. **`next/03 §6.4` 与 `runtime/04 §3.2` 关于清扫置 `DEAD` 时机的措辞差异（供 `S2.7` 前核对）**：`next/03 §6.4` 将白集合 `W` 置 `JN_GC_FLAG_DEAD` 写在清扫第 6 步（拆边与原生 teardown 之后），而 `runtime/04 §3.2` 写在清扫第 1 阶段（与弱表项失效同批）。因 `S2.6` 只做只读审计标记与槽位校验、不执行后备清扫，本差异不影响 `S2.6`；建议在 `S2.7`（或 `B3` `GcTeardownK7.tla`）开工前核对统一。
2. **`S2.6-1` 触发 SOP §5 例外门禁**：`S2.6-1` 将 `verify/type_names.ts` 迁至 `sema/type_names.ts` 时需同步更新 `compiler/src/state_reset.ts:21, 45`；按 `implementation_sop.md §5`，触及 `state_reset.ts` 的切片在实施期 G4 须跑 `regress --full --with-cli`，起草 `S2.6-1` 交接单时请注明。
3. **`KA` 隐式守卫计入直接影子槽根**：核对 `next/03 §8.6 #1` 与 `gc_rt.ts:435` 后，设计卡已显式将活跃 `GcGuardV`（`hasKa = true`）纳入 `gc_roots` 的 `temp_ka_guard` 槽位与 `jrtExtractTrueGcSlots` 独立真值，防止别名覆写期间安全点触发漏根误报或真实漏根。
4. **`TEMP(T17)` 原样保留**：`gc_rt.ts:247` 与 `run.ts:195-214` 的 `T17` 在 `S2.6` 不动，待 `S2.7` 落地后备追踪与同步域结束第 2–7 步时退役。
5. **v2/v3 分单默认开关、`GC_AUDIT_*` 差分硬规则与 `S2.6-2b` 析构路径影响面（起草 `S2.6-2b` / `S2.6-3` 交接单须注明）**：`S2.6-2b` 包含 `runtime/jrt.ts` 析构路径语义层重构（`exit`/`tend` 先析构再移出、`dropValue` `alreadyTracked` + `inFlightOwners` + 全分支 `finally` 移出标记、`dropDetachedCells`），触及 `E18`、`E20`～`E24` 全量执行路径与 `fuzz`，本单默认先设 `gcAuditMode: "off"`（单测与 `E18` 24 向量显式启用）以保既有回归全绿；`S2.6-3` 接通 `gen.ts`、同步在 `corpus.ts`/`ref_exec.ts`/`fuzz.ts` 将 `GC_AUDIT_*` 抢先分流进 `auditDefects`（绝不进 `CAPTURE_TAGS`/`rejectedBad`）的同时，将默认值（含 `jenny run` CLI）统一翻转为 `"normal"`。

## 流程摩擦

无。
