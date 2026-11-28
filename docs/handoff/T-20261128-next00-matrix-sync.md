# T-20261128-next00-matrix-sync：next/00 §1.7.1 构造器组合矩阵规范回填（`D126` ①、`G-45`），同步 `Predicates.lean` 清零 `FM01`

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261128-next00-matrix-sync`，一单，无依赖。可与 `B-20261128-s2-4-1-gc-gate-static` 并行：两边都会改 next/08（不同行）和 `compiler/tools/formal_diff.gaps.json`（不同条目），后合入的一方解冲突。
- **所属波次：** Wave 2 出口前置。[验收 SOP](../rules/acceptance_sop.md) §7 第 6 条要求波次出口时 `formal_lags` 清零；现有 10 条全部属 `FM01`，本单清零。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261128-next00-matrix-sync`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。执行机需要 Lean 工具链（`elan` `v4.35.0`），`preflight` 第 9 项会跑 `formal_check --mode lean`（`X1`–`X5`）。
- **第 0 步：** 不需要（`step0_required: false`）：口径全部已拍板，改动是规范措辞与形式化同步，编译器预期零改动。
- **规范变更级别：** A（已拍板），按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步落地。
- **结构设计卡：** 不适用。
- **落地的提案：** 无。

## 用户已定

- **`D126` ①**（用户 2026-11-17 按建议裁定 A，[台账](../ledger/compiler.md#d126)）：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 行内层为 `dyn P`、`fn` 时，矩阵码由 `E0304` 改为 `E0203`，与视图列一致；**不改编译器**（编译器今天就报 `E0203`）。
- **`G-45`**（用户 2026-11-28 决策 Q1 选 A，[台账](../ledger/spec_gap_ledger.md) `G-45` 行）：`arena` / `arena(mut)` 外层下含视图字段的具体值类型（如 `arena ViewS`、`arena(mut) ViewS`、`arena (i64, str)`）以 `E0327` 为准；泛型别名代入 `AliasArena1<ViewS>` 保持 `E0305`。`Predicates.lean` 已随 A1 改好，只差 next/00 措辞。
- **`FM01`**（[形式化台账](../ledger/formal.md)）：`D126` ① 回填后同批把 `Predicates.lean` 对应格改成 `E0203`、重新导出向量、删掉全部 `FM01` 豁免。按验收补记，豁免实际是 **10 格**：`{handle, handle(own), handle(own)?, borrow, borrow(mut)} × {dyn P, fn}`。

> **起草实测（2026-11-28，`develop` @ `625ec48d`，`check --allow-vnext`）：** `handle dyn P`、`handle(own) fn(i64) -> void`、`handle(own)? dyn P`、`borrow dyn P`、`borrow(mut) fn(i64) -> void` 都报 `E0203`；`arena ViewS`（`ViewS { s: str }`）报 `E0327`。前提成立。

## 要做什么

### 1. next/00 §1.7.1（`D126` ①）

1. 矩阵 `handle`（弱柄）、`handle(own)` / `handle(own)?`、`borrow` / `borrow(mut)` 三行的 `dyn P` 列与 `fn` 列由 `❌ E0304` 改为 `❌ E0203`，格内注明“`D126` ①，2026-11-17”。
2. 第 2 条矩阵说明“❌ 格的码由第 1 条推出：内层为视图 → `E0203`；内层为 `dyn P` / `fn` / 另一引用构造器 / `T?` → `E0304`”补一句例外：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 外层下 `dyn P` / `fn` 按视图列同报 `E0203`。
3. 只改**源码阶段**的格。泛型实例化后的码（现行写 `E0305`）本单不改；若实测编译器在实例化阶段对这些格报的码与规范不一致，停下问（见“需要停下来问”）。
4. 节标题“编译器待补，台账 `D126`”保留（`D126` ② 仍开放），可在后面补“① 已回填（`T-20261128-next00-matrix-sync`）”。

### 2. next/00 §1.7.1（`G-45`）

按台账 `G-45` 建议列：

1. `arena` 行视图列末尾“；其余 ❌ `E0203`”改为“；其余含视图的具体值类型按第 1 列报 `E0327`”；
2. 第 3 条“源码”一款里“内层为具体视图报 `E0203`”补明：`arena` 族外层下具体非 `ArenaStorable` 类型（含视图字段的结构体 / 元组）统一报 `E0327`（next/04 §6.2、next/08 `E0327`）；
3. 核对 `arena(mut)` 行同列措辞与 next/04 §6.2、§6.5、§6.6 一致，不一致的一并改，改动写进日志。

### 3. next/08（`diag-sync`）

- `E0203` 判定补：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 内层为 `dyn P` / `fn`（next/00 §1.7.1 矩阵，`D126` ①，2026-11-17）。
- `E0304`、`E0327` 的判定逐字核对，与改后的矩阵不矛盾；需要改的写明原因。
- 跑 `diag-sync`，四个 `*-check` 零漂移。

### 4. 形式化同步（关 `FM01`）

1. `formal/JennyCore/Predicates.lean`：上述 10 格的源码阶段诊断由 `E0304` 改为 `E0203`。只改 `cell` / `ForbiddenAt` 里 `dyn` / `fn` 列对这几个外层的取值，不改别的格。文件内自测要同步，例如第 2754～2757 行一带的 `"P20-R2 handle(own) dyn = E0304"`、`"P20-R2 handle(own) fn = E0304"`。
2. 定理全部照常证明通过。若某条定理（如 `checkNF_diag_exact`）因码变化需要改陈述而不只是重证，停下问。
3. `node tools/formal_check.ts sync` 重新导出 `formal/vectors/f1_predicates.json`，与 Lean 源同批提交；**不得手改向量**（`pre-commit` 会拒）。
4. 删掉 `compiler/tools/formal_diff.gaps.json` 里全部 10 条 `owner: "FM01"` 的 `formal_lags`。`cd compiler && node tools/formal_diff.ts` 摘要行应为 `formal_lags=0`，`compiler_lags` 不变（起草时 20；若 `S2.4-1` 先合入会变少，以对齐后的实测为准）。
5. `formal/README.md` 若写了 `FM01` 或与之相关的条数，同步更新；`X4` 定理登记若有变化按 `formal_check` 提示补登。

### 5. 语料

- 确认 `handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` × `dyn P` / `fn` 每格都有期望 `E0203` 的语料；缺的补，一格一个文件（`D126` 修法要求“补语料”）。
- `G-45` 的 `arena ViewS`、`arena(mut) ViewS`、`arena (i64, str)` 期望 `E0327`、`AliasArena1<ViewS>` 期望 `E0305`：确认已有语料覆盖，缺的补。
- 新增语料只锁定编译器**现有**行为；若有哪一格编译器实测不是预期码，停下问。

### 6. 台账

- `D126` 卡片状态轨迹末尾追加 `→ ① 已回填规范与语料，待独立验收（T-20261128-next00-matrix-sync；② 仍开放）`，总览行状态保持“部分关闭”；
- `G-45` 状态列末尾追加 `→ **已回填，待独立验收**`；
- `FM01` 状态轨迹末尾追加 `→ **已修，待独立验收**`（10 格豁免清零），总览行同步。

## 不做什么

- 不改编译器（`compiler/src/`、`compiler/runtime/`）。编译器今天的行为就是目标行为；若 `impact_scan` 出现任何变化，说明前提不成立，停下。
- 不碰 `D126` ②（vNext 各行漏检，含 `gc(weak)` × `dyn` / `fn`、`shared`、`raw` 各行的 `compiler_lags`）。`gc` 部分由 `S2.4-1` 处理，其余随各自切片。
- 不改实例化阶段的码，不改 `gc` 相关规范（`S2.4-1` 在改 next/03、next/08 的 `gc` 行）。
- 不改 `docs/design/archive/`、历史推演报告。

## 需要停下来问（`NEED_HUMAN`）

- 编译器对 10 格中任一格（源码阶段）实测不是 `E0203`，或对 `G-45` 各例不是 `E0327` / `E0305`；
- 实例化阶段这些格的码规范与编译器不一致；
- 改格后 Lean 定理需要改陈述（不只是重证）；
- `impact_scan` 门禁或 `--allow-vnext` 出现任何变化；
- 改后的矩阵与 next/04、next/05、next/08 其他条文冲突，且裁定原文没写以哪边为准。

## 完成标准

1. `grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全部通过（规范只改措辞也会让真值源 sha 漂移，四个都要跑）。
2. `node tools/formal_check.ts check --mode lean` `X1`–`X5` 全部通过；`f1_predicates.json` 由 `sync` 生成，与 Lean 源同提交。
3. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E42` 全绿、`formal_lags=0`）；`node tools/preflight.ts --task T-20261128-next00-matrix-sync --base origin/develop` 退出码 `0`（第 9 项 `X1`–`X5` 通过）；`docs_audit` 失效链接 0；`impact_scan` 门禁与 `--allow-vnext` 两遍零变化。不改检查器与 `jrt`，不要求 `fuzz`。
4. 撤回变异（导出副本）：① 把 `Predicates.lean` 任一格改回 `E0304` 并 `sync`，`E42` 必须变红；② 恢复任一条 `FM01` 豁免，`E42` 必须报 `FC-9 棘轮过期`；结果写进日志。
5. 台账三处按 §6 更新；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
6. 文档闭环：任务日志 `docs/log/tasks/T-20261128-next00-matrix-sync.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261128-next00-matrix-sync`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261128-next00-matrix-sync` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行者：** `agy-code`（2026-11-28）
- **实现提交：** `7a7789ca`（后附任务日志与本汇总的 `docs(tasks):` 提交）
- **任务日志：** [`docs/log/tasks/T-20261128-next00-matrix-sync.md`](../log/tasks/T-20261128-next00-matrix-sync.md)
- **完成内容：**
  1. **规范回填**：`next/00 §1.7.1` 完成 `D126` ①（`handle`/`handle(own)`/`handle(own)?`/`borrow`/`borrow(mut)` × `dyn P`/`fn` 源码期改 `E0203`，实例化期保持 `E0305`）与 `G-45`（`arena` 与 `arena(mut)` 视图列及第 3 条源码款对齐 `E0327`）；`next/08` 同步 `E0203` 与 `E0327`（核对 `E0304` 无冲突）；运行 `grammar-sync` / `diag-sync`，四个 `*-check` 全过零漂移。
  2. **形式化同步清零 `FM01`**：`formal/JennyCore/Predicates.lean` 将上述 10 格源码期由 `E0304` 改为 `E0203`（零定理陈述改动，191 条公开定理公理审计全过）、同步 `f1Probes`；重新导出 `formal/vectors/f1_predicates.json` 并同批提交；删除 `compiler/tools/formal_diff.gaps.json` 全部 10 条 `FM01` 豁免。
  3. **语料与台账**：新增 14 条独立单文件反例语料（`E0203-N50..N59.jn`、`E0327-N4..N6.jn`、`E0305-N40.jn`）；同步 `regression_catalog.md` 与 `D126`、`G-45`、`FM01` 三处台账。
- **提交态验证实测：**
  - `node tools/formal_check.ts check --mode lean`：`X1`–`X5` 全部通过（0 warning、F0 17/17 + F1 103/103 + F2 29/29、191 定理白名单全过、向量 137937B 逐字节一致）；
  - `cd compiler && node tools/formal_diff.ts --no-formal-lags`：`predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=0)`；
  - G4 导出副本 `regress` **42/42 通过**（`E16` 2577 条 run 2548/2548，`E42` `formal_lags=0`）、`--catalog` **309/309 一致**；
  - `impact_scan` 默认门禁与 `--allow-vnext` 两遍均 **6118 可比文件零变化**（仅当前多 14 条新增语料）；`docs_audit` 核心文档 168 文件失效链接 **0**；
  - 导出副本撤回变异：① 改回 `Predicates.lean` `handle × {dyn, fn}` 为 `E0304` 并重导向量，`E42` 退出码 1（2 格失配）；② 恢复 `mat.handle.dyn` 豁免，`E42` 退出码 1（报 `FC-9 棘轮过期`）。

## 验收结论

- **结论：** 退回返工
- **验收线：** `claude-acceptance`（2026-11-28），验收对象 `c93285cf`；报告 [`2026-11-28_next00_matrix_sync_acceptance.md`](../tests/2026-11-28_next00_matrix_sync_acceptance.md)
- **主体合格：** next/00 §1.7.1 的 10 格 `E0203`、`G-45` 两行视图列与第 3 条、next/08 `E0203`、`Predicates.lean`（定理陈述零改动）与向量、`FM01` 豁免清零均核对无误；17 个五维留出探针基线与待验两侧逐字相同且全部符合规范；4 刀撤回变异全部变红；门禁 42/42、`formal_lags=0`、`impact_scan` 0 变化。本单健全性缺陷 0。
- **退回原因（小修，文字口径）：** next/08 `E0327` 判定新措辞把 `G-45` 对 `arena T` 对象位的 `E0305` 例外推广到了 `arena []T` / `arena(mut) []T` 元素位，并给泛型别名子类加了“非视图”限定，与 next/00 §1.7.1 第 3 条点名的 `AS<str>` → `E0327`、`P-33 §9.3` 及编译器现行行为（`AS<str>` / `AS<ViewS>` / `AM<ViewS>` 均报 `E0327`）不一致。
- **必改清单：**
  1. 改写 next/08 `E0327` 判定：`E0305` 例外只限无约束泛型别名在 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型（如 `AP<str>`、`AliasArena1<ViewS>`）；写明 `arena []T` / `arena(mut) []T` 元素位代入（如 `AS<str>`、`AS<ViewS>`）仍报 `E0327`；去掉或改写“非视图”限定。跑 `diag-sync`，四个 `*-check` 零漂移。
  2. 补语料（一例一文件，只锁现行行为）：`type AS<T> = arena []T` 配 `AS<str>`、配 `AS<ViewS>` 均期望 `E0327`；同步 `regression_catalog.md` E16 条数。
  3. 任务日志 §4 `preflight` 行改为实测结论或删去（现为“将于日志提交后执行”，非实测）。
- **台账：** 本轮不追加“已验收”。

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行者：** `agy-code`（2026-11-28）
- **返工实现提交：** `7ebc24ca`（后附任务日志更新与本汇总的 `docs(tasks):` 提交）
- **任务日志：** [`docs/log/tasks/T-20261128-next00-matrix-sync.md`](../log/tasks/T-20261128-next00-matrix-sync.md)
- **返工内容：**
  1. 修订 `docs/design/specs/next/08_diagnostics_registry.md` `E0327` 判定：去掉泛型别名子类的“非视图”限定，明确 `E0305` 例外仅限无约束泛型别名在 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型（如 `AP<str>`、`AliasArena1<ViewS>`），并明确 `arena []T` / `arena(mut) []T` 元素位代入（如 `AS<str>`、`AS<ViewS>`）仍报 `E0327`，与 `next/00 §1.7.1` 第 3 条及 `P-33 §9.3` 一致；运行 `diag-sync`，四个 `*-check` 零漂移。
  2. 新增 2 条独立单文件语料锁定现行行为：`E0327-N7.jn`（`AS<str>` → `E0327`）与 `E0327-N8.jn`（`AS<ViewS>` → `E0327`）；同步 `regression_catalog.md` `E16` 条数与 `spec_gap_ledger.md` `G-45` 状态轨迹。
  3. 更新任务日志 §4（`preflight` 行改为实测结论并补充返工验证）与“需留意事项（告知）”。
- **返工提交态实测（`7ebc24ca`）：**
  - `grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全部零漂移；
  - 导出副本 `regress` **42/42 通过**（165.2s，`E16` 2579 条 run 2550/2550，`E42` `120/120 + 198/198, compiler_lags=20, formal_lags=0`）、`--catalog` **309/309 一致**。

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-11-28），验收对象 `f9a50d61`；报告 [`2026-11-28_next00_matrix_sync_acceptance_rework.md`](../tests/2026-11-28_next00_matrix_sync_acceptance_rework.md)
- **返工核对：** 首轮三项必改全部落实——next/08 `E0327` 的 `E0305` 例外已限在 `arena T` / `arena(mut) T` 对象位，元素位 `AS<str>` / `AS<ViewS>` 写明仍报 `E0327`；新增 `E0327-N7` / `N8` 锁边界，撤回变异 2/2 变红；日志 `preflight` 行已改为实测。
- **实测：** regress 42/42、`--catalog` 一致、E16 2579 条 run 2550/2550、E42 `formal_lags=0`、`impact_scan` 0 变化、fuzz 种子 `484658001` `0 / 0`；五维留出探针 19 个全部符合规范，基线与待验两侧一致。
- **修法性质：** 根本。本单健全性缺陷 0，没有新登台账。
- **台账收尾：** `D126` ① 已验收（② 仍开放，总览保持“部分关闭”）；`FM01` 已验收；`G-45` 已验收。
