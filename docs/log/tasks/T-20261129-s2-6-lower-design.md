# T-20261129-s2-6-lower-design 任务日志（`S2.6` 结构设计卡——共用降级层 `backend/lower/`、`jrt` 审计模式与四项独立审计）

- **任务 ID：** `T-20261129-s2-6-lower-design`（批次 `B-20261129-s2-6-lower-design`，纯文档）
- **交接单：** [`docs/handoff/T-20261129-s2-6-lower-design.md`](../../handoff/T-20261129-s2-6-lower-design.md)
- **结构设计卡：** [`docs/plan/s2_6_lower_layer_design.md`](../../plan/s2_6_lower_layer_design.md)（双向链接）
- **工作分支：** `orch/T-20261129-s2-6-lower-design`（对照基准 `origin/develop` @ `5ccdce49`，起草基准 `HEAD` = `b00515e9`）
- **设计卡提交：** `760c8533`（`[agy-code] docs(plan): S2.6 结构设计卡——共用降级层 backend/lower/、jrt 独立真值四项审计、B2 衔接、黄金流 v1 与四单拆分`）
- **当前状态：** 🔎 自检通过，待独立验收（`claude-acceptance` `opus-high` 按实施 SOP §4.2 对照 `HEAD` 评审）
- **执行方：** `agy-code`（2026-11-30）

---

## 1. 做了什么

在基准 `HEAD = b00515e9`（已合入 `S2.4`、`S2.5` 与形式化 `B2` `0c854b22`）上逐项盘点编译器源码、运行时、规范卷（`next/03`、`runtime/04`、`core/05`）与 `B2` 定理/向量，完成并提交 `S2.6` 结构设计卡 [`docs/plan/s2_6_lower_layer_design.md`](../../plan/s2_6_lower_layer_design.md)（746 行，`760c8533`），完整回答交接单 A～F 与实施 SOP §4.2 四项必备内容：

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

1. `760c8533`：`[agy-code] docs(plan): S2.6 结构设计卡——共用降级层 backend/lower/、jrt 独立真值四项审计、B2 衔接、黄金流 v1 与四单拆分`（`docs/plan/s2_6_lower_layer_design.md`）
2. 本日志提交（`docs(tasks)`）：`docs/log/tasks/T-20261129-s2-6-lower-design.md`、`docs/handoff/T-20261129-s2-6-lower-design.md`

---

## 3. 验证实测

本单为纯文档单（不改规范、真值源、编译器、运行时、语料），按交接单完成标准第 3 条不跑 `regress` 与 `fuzz`，验证 `文件:行号` 核对、`docs_audit` 与 `preflight`：

- **`文件:行号` 自动化核对（基准 `HEAD = b00515e9`）**：对设计卡引用的 70 处核心 `文件:行号`（覆盖 `gen.ts`、`gc_rt.ts`、`jrt.ts`、`run.ts`、`predicates.ts`、`gc_typing.ts`、`ast.ts`、`state_reset.ts`、`bound_entry_guard.ts`、`formal_diff.ts`、`jrt_tests.ts`、`GcCycleAudit.lean`）执行 Node 逐行校验，全部匹配一致（`gen.ts:3780` 精确对齐 `rt.gcFn`）。
- **`cd compiler && node tools/docs_audit.ts`**：实测退出码 `0`，`核心文档链接：失效链接 0 个（183 个文件）`，`T-20261129-s2-6-lower-design.md` 已闭环（不在缺汇总清单中）。
- **`node tools/preflight.ts --task T-20261129-s2-6-lower-design --base origin/develop`**：本日志提交后立即于干净提交态执行校验退出码 `0`。

---

## 4. 没做 / 交接

- **按交接单“不做什么”未做**：未编写任何实现代码，未改规范、真值源、编译器、运行时与语料，未起草 `S2.6` 后续实施单（待 `claude-acceptance` 独立评审通过并经用户确认拆单后再起草）。
- **交接给独立验收线（`claude-acceptance` `opus-high`）**：
  - 交付物：[`docs/plan/s2_6_lower_layer_design.md`](../../plan/s2_6_lower_layer_design.md)（`760c8533`）；
  - `## 待用户裁定项`：**无**；
  - `## 请验收线确认项`：5 项工程口径确认项（下沉落点 `sema/`、`E43` 独立守卫、`gcAuditMode` 默认 `"normal"`、`peelLastGcEdge` 迁入 `lower/gc_guards.ts`、四单拆分方案），请于评审报告 `docs/tests/<日期>_s2_6_lower_design_review.md` 逐条答复。

---

## 需留意事项（告知）

1. **`next/03 §6.4` 与 `runtime/04 §3.2` 关于清扫置 `DEAD` 时机的措辞差异（供 `S2.7` 前核对）**：`next/03 §6.4` 将白集合 `W` 置 `JN_GC_FLAG_DEAD` 写在清扫第 6 步（拆边与原生 teardown 之后），而 `runtime/04 §3.2` 写在清扫第 1 阶段（与弱表项失效同批）。因 `S2.6` 只做只读审计标记与槽位校验、不执行后备清扫，本差异不影响 `S2.6`；建议在 `S2.7`（或 `B3` `GcTeardownK7.tla`）开工前核对统一。
2. **`S2.6-1` 触发 SOP §5 例外门禁**：`S2.6-1` 将 `verify/type_names.ts` 迁至 `sema/type_names.ts` 时需同步更新 `compiler/src/state_reset.ts:21, 45`；按 `implementation_sop.md §5`，触及 `state_reset.ts` 的切片在实施期 G4 须跑 `regress --full --with-cli`，起草 `S2.6-1` 交接单时请注明。
3. **`KA` 隐式守卫计入直接影子槽根**：核对 `next/03 §8.6 #1` 与 `gc_rt.ts:435` 后，设计卡已显式将活跃 `GcGuardV`（`hasKa = true`）纳入 `gc_roots` 的 `temp_ka_guard` 槽位与 `jrtExtractTrueGcSlots` 独立真值，防止别名覆写期间安全点触发漏根误报或真实漏根。
4. **`TEMP(T17)` 原样保留**：`gc_rt.ts:247` 与 `run.ts:195-214` 的 `T17` 在 `S2.6` 不动，待 `S2.7` 落地后备追踪与同步域结束第 2–7 步时退役。

## 流程摩擦

无。
