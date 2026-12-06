# T-20261201-s2-6-1-neutral-layer：`S2.6-1` 中立层下沉与 `E43` 导入方向守卫（纯重构）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261201-s2-6-1-neutral-layer`，一单，无依赖。也可以在本地独立 worktree 手动执行，再交独立验收。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 2 `S2.6` 第 1 单（四单拆分见下文“用户已定”）。
- **结构设计卡：** 已有，[`s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md) v3（已验收，[复核报告](../tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md)）。本单按其 §1.4、§3.4、§6 `FC-1`、§7.1 `S2.6-1` 行、§7.3 `M7` 实施。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261201-s2-6-1-neutral-layer`（手动模式可用 `T-20261201-s2-6-1-neutral-layer`）。
- **工作位置：** 独立 worktree，不碰主工作区。
- **第 0 步：** 不走（`step0_required: false`）。触点清单已在设计卡 §1.4 C 实测盘点（38 个文件）。实施时若发现清单之外还有引用点，照同一方式改，并在任务日志逐条列出。
- **规范变更级别：** 不改规范。`docs/design/specs/tests/regression_catalog.md` 新增 `E43` 登记行属于测试清单索引，不是语言规范条款。
- **落地的提案：** 无。

## 开跑前待用户确认

- [x] **`S2.6` 拆成四单：** `S2.6-1`（本单）→ `S2.6-2a` 与 `S2.6-2b` 并行 → `S2.6-3`。

## 用户已定

- **`S2.6` 四单拆分**（用户 2026-11-30 确认，按设计卡 §7.1）：
  - `S2.6-1`（本单）：中立层下沉 + `E43`，纯重构。
  - `S2.6-2a`：`backend/lower/` 与单测。
  - `S2.6-2b`：`jrt` 审计模式与 `jrt.ts` 析构路径重构。
  - `S2.6-3`：`gen.ts` / `run.ts` 全量接入，审计默认翻转为 `"normal"`。
  - 2a、2b 的交接单在本单合入后起草。
- **形式化前置 `B2` 已合入**（`0c854b22`）。本单不涉及 `B2` 的定理与向量。

## 1. 必读

- [设计卡](../plan/archive/s2_6_lower_layer_design.md)：
  - §1.4（输入依赖诊断、下沉方案 B 第 1～5 条、受影响引用点清单 C）。
  - §3.4（`E43` 规则矩阵与报错格式）。
  - §6 `FC-1`、§7.1 `S2.6-1` 行、§7.3 `M7`、§7.4。
- [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1（流水线分层）。
- 同架构先例：`compiler/tools/state_guard.ts`（`E37`）、`compiler/tools/bound_entry_guard.ts`（`E40`）。
- [实施 SOP](../rules/implementation_sop.md) §5：本单改到 `src/state_reset.ts`，G4 须跑 `regress --full --with-cli`。

## 2. 要做什么

### 2.1 中立层下沉（设计卡 §1.4 B，零行为变化）

1. **新增 `compiler/src/core/gc_type.ts`**：从 `verify/gc/gc_typing.ts` 迁出 `GcRefType`、`isGcRef`、`isGcWeak`、`isStrongGc`。只允许 `import type { TypeExpr } from "./ast.ts"`，`core/` 保持零 `sema/`、`verify/` 依赖。
2. **`git mv` 三个文件**，保留历史：
   - `verify/type_names.ts` → `sema/type_names.ts`，同步 `src/state_reset.ts` 的 `E37` 复位登记。
   - `verify/bound_alias.ts` → `sema/bound_alias.ts`，同步 `tools/bound_entry_guard.ts` 的 `E40` 唯一入口路径，并把 `src/sema` 加入扫描目录。
   - `verify/predicates.ts` → `sema/predicates.ts`，同步 `tools/formal_diff.ts` 的 `E42` 导入路径。
3. **抽出 `sema/type_subst.ts`**：从 `verify/decl_check/type_utils.ts` 完整迁出 7 个符号，`replaceProjHead` 改为导出。
   - 迁出的符号：`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead`、`substTypeParamsStatic`、`intLitValue`。
   - `type_utils.ts` 改为从新位置导入并消费，不保留重复实现。
4. **不留旧路径转发层**：旧路径不得保留文件，也不得 re-export。全仓（`compiler/`、`tools/`、`docs/rules/compiler_architecture_guide.md`）引用旧路径的地方一律改到新路径。
   - 历史一次性脚本 `compiler/tools/decl_split_manifest.ts` 不改。
   - 归档目录不改。
5. **只改 import 路径和搬家，不改任何函数体逻辑。** 符号签名、导出名、行为全部不变；`backend/js/gen.ts`、`run.ts` 只改 import。

### 2.2 `E43` 导入方向守卫（设计卡 §3.4）

1. **新增只读门禁脚本 `compiler/tools/lower_import_guard.ts`**：
   - **扫描范围：** 剥离注释后，扫描全部静态 `import … from`、`import type … from`、`export … from` 与动态 `import("…")`。
   - **路径判定：** 按规范化后的仓库相对路径判定，`../verify`、`../../verify` 这类目录穿越也要抓到。
   - **区分导入类型：** 区分值导入与纯类型导入。
   - **违规输出：** 逐条打印 `file:line -> specifier（规则：…）`，退出码 `1`。
2. **规则矩阵**照设计卡 §3.4 原表，六类目标全部实现：
   - `backend/lower/**`
   - `runtime/{gc_rt,gc_audit,golden_stream}.ts`
   - `runtime/arena_rt.ts`
   - `runtime/jrt.ts`
   - `core/**`
   - `backend/js/**`
   
   要求：
   - `backend/lower/`、`runtime/gc_audit.ts`、`runtime/golden_stream.ts` 现在还不存在。规则按路径模式生效，文件或目录不存在时跳过，不报错；等 2a、2b 新建后自动受管。
   - `backend/js/gen.ts` 现有对 `verify/decl_check.ts`、`verify/decl_check/impl_pat.ts` 的两处导入（设计卡 §1.4 C 说明）用显式白名单登记，写明理由。白名单是精确到“文件 → 目标”的条目，不是放行整个目录。
   - 现有的 `runtime/arena_rt.ts` → `src/core/arena_access.ts` 纯类型导入按规则放行。
3. **自测**：脚本带 `--self-test`，或在 `compiler/tests/` 下加单测。用内存中的假文件覆盖下面几种情况：
   - 每条规则至少一个违规正例、一个合法反例；
   - 值导入与 `import type` 的区分；
   - 目录穿越；
   - 动态 `import()`；
   - `export … from`；
   - 注释里的 import 不算。
4. **接入 `compiler/tools/regress.ts`** 为常驻项 `E43`（降级层与运行时导入方向守卫），并在 `docs/design/specs/tests/regression_catalog.md` §1 登记。`compiler/tests/runtime/jrt_tests.ts` 里既有的导入方向测试保留，或改为委托同口径断言。
5. **同步把“regress 42 项”改为 43 项**：`MEMORY.md` §5、`regression_catalog.md`，以及 `tools/` 或 `docs/rules/` 里写死项数的地方。用 `grep -rn "42 项\|E1–E42\|E1-E42"` 全查，逐处判断是否属于现行口径。归档与历史日志不改。`tools/orchestrator/` 里的“42 项”字样不改，因为本单不碰编排器，只在日志列出。

## 3. 不做什么

- 不新建 `backend/lower/`，不改 `runtime/` 任何文件。这些归 2a、2b。
- 不改 `gen.ts` / `run.ts` 的逻辑，只改 import。
- 不改规范、真值源、诊断。不改 `formal/`、`tools/orchestrator/`。
- 不顺手修台账里的既有缺陷。实施中发现的问题按 [实施 SOP](../rules/implementation_sop.md) §4.3 登记。

## 4. 需要停下来问（`NEED_HUMAN`）

- 下沉过程中发现被迁符号其实依赖 `verify/` 的运行期状态或检查器结论，即设计卡 §1.4 A“零检查器依赖”的判断不成立，只能改逻辑才能迁。
- 守卫在现有代码上报出设计卡 §3.4 规则矩阵没预料到的违规，而且不在第 2.2 节第 2 条列出的白名单范围内。

## 5. 完成标准

1. **零行为变化**：
   - `impact_scan` 0 差异（任务日志 `impact-predict` 三个列表都为空）。
   - 四个 `*-check` 零漂移。
   - `patch_census` 合计与基线相同；文件搬家导致的逐文件归属变化在日志里说明。
2. **回归**：
   - `cd compiler && node tools/regress.ts` 43/43，其中 `E37`、`E40`、`E42`、`E43` 必须全绿；`--catalog` 一致。
   - 因为改了 `state_reset.ts`，G4 加跑 `node tools/regress.ts --full --with-cli`。
   - `npm --prefix tools run typecheck` 为 0。
3. **守卫有效性（撤回变异，在导出副本上做，不提交）**，以下每刀都必须让 `E43` 变红：
   - **M7a：** 在 `compiler/src/backend/lower/` 下临时建一个文件，`import` 一个 `../../verify/…` 模块。
   - **M7b：** 在 `runtime/gc_rt.ts` 里加 `import type … from "../src/core/ast.ts"`。
   - **M7c：** 在 `runtime/arena_rt.ts` 里把既有的 `import type` 改成值导入。
   - **M7d：** 在 `src/core/` 下某文件里加一个指向 `sema/` 的导入。
   
   日志记录每一刀的输出行。另外要确认：未变异的树上 `E43` 零违规、零误报。
4. **单一定义处**：`git grep` 旧路径的结果为 0（`decl_split_manifest.ts` 与归档除外），旧文件不存在，没有 re-export。
5. `node tools/preflight.ts --task T-20261201-s2-6-1-neutral-layer --base origin/develop`（手动模式用 `--base develop`）退出码 `0`。
6. **闭环**：补全任务日志，含受影响文件清单、`## 需留意事项（告知）` 与 `## 流程摩擦`。在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **纯重构**：对 `git diff -M` 逐个比对被迁文件，确认只有路径与 import 变化。另外核查迁出的 7 个符号与原实现逐字一致（`replaceProjHead` 只多一个 `export`）。
- **守卫**：独立再做至少 3 刀变异，包括一刀目录穿越或动态 `import()` 的绕过写法，确认都变红；核对白名单是否精确到条目。
- **E37 / E40 / E42**：确认复位登记、唯一入口、预言机导入都指向新路径，且这三项仍能抓到它们各自负责的违规。每项各做一刀撤回变异。
- **影响面**：`impact_scan` 0、`regress --full --with-cli` 全绿、新种子 `fuzz` 无新缺陷（主控代跑）。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261201-s2-6-1-neutral-layer` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-01
- **实现提交：** `45b2e790`（`feat(compiler)`，保留 `git mv` 历史；本汇总与任务日志、`MEMORY.md` 在紧随其后的 `docs(tasks)` 提交落盘）
- **核心产出：**
  1. 中立层下沉（纯重构、零行为变化）：新增 `compiler/src/core/gc_type.ts`（迁出 4 符号，同步清除 `verify/gc/index.ts` re-export）、`git mv` 迁移 `type_names.ts`/`bound_alias.ts`/`predicates.ts` 至 `compiler/src/sema/`、抽出 `compiler/src/sema/type_subst.ts`（完整迁出 7 符号，`replaceProjHead` 导出，零重复实现），同步更新全仓引用与 `E37`（`state_reset.ts`）、`E40`（`bound_entry_guard.ts`，新增扫描 `src/sema/` 并登记 5 项内建蓝图精确函数豁免）、`E42`（`formal_diff.ts`）以及 `compiler_architecture_guide.md`、`acceptance_sop.md`、`MEMORY.md`。
  2. 新增常驻导入方向守卫 `compiler/tools/lower_import_guard.ts` 并接入 `regress.ts` **`E43`** 与 `regression_catalog.md` §1：基于 TS AST 解析静态 `import`/`import type`/`export … from`、动态 `import()` 与 `import().T`，规范化路径防目录穿越，落实设计卡 §3.4 六类规则矩阵与 `gen.ts` 两条精确条目白名单，内置 25 项内存规则自检（25/25 通过）。
- **提交态实测（`git archive 45b2e790` 导出副本）：**
  - `node tools/regress.ts --full --with-cli`：**43 / 43 项通过**（`E37` 15/15、`E40` 58 文件 0 违规、`E42` 120/120 + 198/198、`E43` 18 文件 0 违规 + 自检 25/25、`E16x --with-cli` 2795 条 × 6 遍差异 0）；
  - `node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `npm --prefix tools run typecheck`：**0 错误**；
  - 四刀撤回变异（`M7a` / `M7b` / `M7c` / `M7d`）在导出副本上**全部精准退出码 `1` 变红**；
  - `git grep` 旧路径为 **0 条**；`patch_census` 合计无净增（`R -3, W -2` 仅因 `type_subst.ts` 迁出 `type_utils.ts`）。
- **详尽记录：** 见任务日志 [`docs/log/tasks/T-20261201-s2-6-1-neutral-layer.md`](../log/tasks/T-20261201-s2-6-1-neutral-layer.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收方与日期：** `claude-acceptance`，2026-12-01；验收对象 `91f1925c`；报告 [`2026-11-30_s2_6_1_neutral_layer_acceptance.md`](../tests/2026-11-30_s2_6_1_neutral_layer_acceptance.md)
- **合格部分：** 中立层下沉是纯重构。三个 `git mv` 文件只改路径和 import；`core/gc_type.ts` 的 4 个符号、`sema/type_subst.ts` 的 7 个符号与原实现逐字一致，`replaceProjHead` 只多一个 `export`。旧路径与转发层已清零。`E37`/`E40`/`E42` 都指向新路径，各做一刀撤回变异均变红。M7a–M7d 四刀可复现。主控实测 `regress --full --with-cli` 43/43、`impact_scan` 0、新种子 `fuzz` 0 缺陷。修法性质判为根本。
- **退回原因：** `E43` 对 `backend/js/**` 的判定只看规范化后的路径是否以 `src/verify/` 开头。`normalizeTarget` 没有把路径锚定回 compiler 根，所以三种写法漏报：越出根再折回的 `../../../../compiler/src/verify/…`、绝对路径、`file://` URL。见报告留出探针 H04–H06；H04 可通过 tsc 并正常加载。这违反本交接单 §2.2 第 1 条“按规范化后的仓库相对路径判定、目录穿越也要抓到”。
- **返工清单：**
  1. `lower_import_guard.ts` 的 `normalizeTarget` 先解析成绝对路径，再对 compiler 根取相对 POSIX 路径。相对路径、绝对路径、`file:` URL 三种写法统一处理。
  2. 规范化后仍落在 compiler 根外的相对路径或绝对路径（`node:*` 与裸包名除外），在受管文件中一律报违规（失败关闭）。
  3. 自检补 H04、H05、H06 三格违规正例。
  4. 重跑 `--self-test`、`regress --only E43`、tools 与 compiler 类型检查、`preflight`，以及报告探针脚本 `e43_bypass_probes.sh`（H04–H06 须变红）；在任务日志补记。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-01
- **返工实现提交：** `59654fc0`（`feat(compiler)`，仅改 `compiler/tools/lower_import_guard.ts` 与 `docs/design/specs/tests/regression_catalog.md`；零触及 `compiler/src/` 与 `compiler/runtime/`）
- **返工内容（修法性质：根本）：**
  1. 在 `compiler/tools/lower_import_guard.ts` 唯一路径规范化入口 `resolveTarget` / `normalizeTarget` 中，把相对路径（按导入方绝对位置）、绝对路径、`file:` URL（经 `fileURLToPath`）统一先解析为绝对路径，再对 `compilerRoot` 取相对 POSIX 路径，使 `../../../../compiler/src/verify/…`、`<compiler>/src/verify/…`、`file://<compiler>/src/verify/…` 全部精确规范化为 `src/verify/…`。
  2. 在 `checkSingleImport` 入口对六类受管文件中规范化后仍落在 `compilerRoot` 之外的相对/绝对/`file:` 路径以及非法 `file:` URL 统一失败关闭拦截（保留 `node:*` 与裸包名）。
  3. `--self-test` 使用虚拟根 `/repo/compiler` 增补 H04（越根折回）、H05（绝对路径）、H06（`file://` URL）及受管文件越根失败关闭共 4 格（25 → 29 项）。
- **提交态实测（`git archive 59654fc0` 导出副本）：**
  - `node tools/lower_import_guard.ts --self-test`：**29 / 29 通过**；
  - `node tools/regress.ts --only E43`：**通过**（18 文件 0 违规，白名单 2 项命中 2 处，自检 29/29）；
  - `node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `compiler` `tsc -p .` 与 `npm --prefix tools run typecheck`：**均 0 错误**；
  - 验收留出探针 `e43_bypass_probes.sh`：**H00 绿，H01–H08 全红（H04–H06 均精准命规则 6 `backend/js/` 规则），`漏报格数：0`，退出码 `0`**；
  - `node tools/preflight.ts --task T-20261201-s2-6-1-neutral-layer --base origin/develop`：提交本汇总后执行，退出码 `0`（详见任务日志 §5.2）。

---

## 复核结论

- **结论：** 已验收
- **验收方与日期：** `claude-acceptance`，2026-12-01；验收对象 `3eade591`（返工实现 `59654fc0`）；报告 [`2026-11-30_s2_6_1_neutral_layer_acceptance_rework.md`](../tests/2026-11-30_s2_6_1_neutral_layer_acceptance_rework.md)
- **核对要点：**
  - 返工后，`E43` 的路径解析收拢到唯一入口 `resolveTarget`。相对路径、绝对路径和 `file:` URL 统一锚定到 compiler 根；超出根目录的导入失败关闭。修法性质判为根本。
  - 首轮漏报的 H04–H06 已全部变红；新增的 H11（带查询串）、H12（大写 `FILE:` 加 localhost）、H13（`run.ts` 借用白名单）也都变红。
  - H14：白名单目标改用越根折回的写法后，仍精确命中白名单，没有误报。
  - M7 四刀全部变红。
  - 主控实测：`regress --full --with-cli` 43/43；`impact_scan` 无差异；新种子 `fuzz` 741851001 发现健全性缺陷 0 个。
  - 本单引入的健全性缺陷为 0 个。
- **告知：** 写成百分号编码（`verif%79`）的导入，`E43` 不解码、不会报，但 `tsc` 会报 TS2307，由 `E19` 拦下。首轮报告里的告知项仍然有效。
