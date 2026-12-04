# 任务日志：T-20261128-next00-matrix-sync

> **任务**：`next/00 §1.7.1` 构造器组合矩阵规范回填（`D126` ①、`G-45`），同步 `Predicates.lean` 清零 `FM01`（`formal_lags` 10 → 0）
> **交接单**：[`docs/handoff/T-20261128-next00-matrix-sync.md`](../../handoff/T-20261128-next00-matrix-sync.md)
> **执行者**：`agy-code`（实施线）
> **分支**：`orch/T-20261128-next00-matrix-sync`（对照基准 `origin/develop` @ `324684f8`，编排器预同步提交 `d01c9892`）
> **日期**：2026-11-28
> **状态**：🔎 自检通过，待独立验收

---

## 1. 基线实测与影响面（G0 / G1）

### 1.1 开工前编译器探针实测（`check --allow-vnext`，零修改基线）

- `D126` ① 源码阶段 10 格（`{handle, handle(own), handle(own)?, borrow, borrow(mut)} × {dyn P, fn(i64) -> void}`）：**10/10 精确报 `E0203`**。
- `D126` ① 泛型别名实例化阶段 10 格：
  - `borrow` / `borrow(mut)` 4 格：精确报 `E0305`；
  - `handle` / `handle(own)` / `handle(own)?` 6 格：均报 `E0305`（因 `dyn` / `fn` 属 `TreeOnly` 禁入句柄载荷，同报 `E0335`），与矩阵实例化阶段口径 `E0305` 及 `next/05 §5.3` 一致。
- `G-45` 4 例：
  - `arena ViewS`、`arena(mut) ViewS`、`arena (i64, str)`：精确报 `E0327`；
  - `AliasArena1<ViewS>`：精确报 `E0305`。
- 基线 `formal_diff.ts`：`predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=10)`；`--no-formal-lags` 失败并列出 10 条 `FM01` 豁免。
- 跨卷核查：`next/04 §6.2 / §6.5 / §6.6`、`next/05`、`next/08 E0304 / E0327` 均与拍板口径无冲突。

### 1.2 G2 先红实测

- 删除 `compiler/tools/formal_diff.gaps.json` 全部 10 条 `FM01` 豁免、尚未同步 `Predicates.lean` 与向量前，运行 `cd compiler && node tools/formal_diff.ts`：10/10 格精准变红（`mat.handle.{dyn,fn}`、`mat.handleOwn.{dyn,fn}`、`mat.handleOwnOpt.{dyn,fn}`、`mat.borrow.{dyn,fn}`、`mat.borrowMut.{dyn,fn}` 均失配 `expected=["E0304"], actual=["E0203"]`，摘要 `predicate 120/120, matrix 188/198 (compiler_lags=20, formal_lags=0)`）。

---

## 2. 做了什么

**修法性质**：根本解决（直接同步规范唯一真值源 `next/00` / `next/08`、形式化模型 `Predicates.lean` 唯一定义处 `cell` / `ForbiddenAt` 与派生向量，零临时补丁，编译器源码零语义改动）。

1. **规范回填（`next/00 §1.7.1`）**：[`docs/design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)
   - `D126` ①：矩阵 `handle`（弱柄）、`handle(own)` / `handle(own)?`、`borrow` / `borrow(mut)` 三行的 `dyn P` 列与 `fn` 列由 `❌ E0304` 改为 `❌ E0203`（注明 `D126` ①，2026-11-17）；第 2 条矩阵说明补明上述 10 格源码期按视图列报 `E0203`、实例化期仍为 `E0305`；节标题保留“编译器待补，台账 `D126`”并补注“① 已回填（`T-20261128-next00-matrix-sync`）”。
   - `G-45`：`arena` 行视图列末尾改为“；其余含视图的具体值类型按第 1 列报 ❌ `E0327`（`G-45`，2026-11-28）”；核对 `arena(mut)` 行与 `next/04 §6.2 / §6.5 / §6.6` 一致性，同步在 `arena(mut)` 行视图列末尾补上相同句，并在 `T?` 列补注 `arena(mut)? T` / `arena(mut)? []T` 为 `E0331`；第 3 条源码一款明确 `handle`/`handle(own)`/`handle(own)?`/`borrow`/`borrow(mut)` 内层 `dyn P`/`fn` 同报 `E0203`，`arena` 族外层具体非 `ArenaStorable`（含视图字段结构体/元组与非 `ArenaStorable` 切片元素）统一报 `E0327`，`arena(mut) str` 报 `E0323`。
2. **诊断注册表与真值源生成物（`next/08`）**：[`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)
   - `E0203` 判定补入 `handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 内层为 `dyn P` / `fn`（`D126` ①，2026-11-17）。
   - `E0304` 逐字核对，与改后矩阵无矛盾，未改动。
   - `E0327` 补明含视图字段具体值类型按本码、无约束泛型别名代入视图类型（如 `AliasArena1<ViewS>`）按 `E0305`（`G-45`，2026-11-28），与 `E0305` 口径严格对齐。
   - 运行 `grammar-sync`（同步 `jenny_grammar.spec.ts`、`index.gen.ts`、`GRAMMAR_CHECKLIST.md` 的真值源 sha256：`a6fad5755d62 → 516835907524`，零逻辑变化）与 `diag-sync`（幂等无写入），`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 四个全过零漂移。
3. **形式化同步与清零 `FM01`**：
   - [`formal/JennyCore/Predicates.lean`](../../../formal/JennyCore/Predicates.lean)：新增 `dynFnAsViewCtor` 并在 `cell` 的 `.dyn` / `.fn` 分支中将 `{handle, handleOwn, borrow, borrowMut}`（含复用 `"handleOwn"` 的 `handleOwnOpt`）改为 `some (viewDiag phase)`（源码 `E0203`、实例化 `E0305`）；`ForbiddenAt` 中对应 10 条构造子从 `(nestDiag phase)` 改为 `(viewDiag phase)`；同步更新 `checkNF_complete_no_forbidden` / `checkNF_diag_exact` / `checkNF_some_has_forbidden` 的 `simp` 引理清单（**全部 191 条公开定理陈述零改动**）；同步 `f1Probes` 两条 `handle(own) dyn` / `handle(own) fn` 自测探针为 `E0203`。
   - [`formal/vectors/f1_predicates.json`](../../../formal/vectors/f1_predicates.json)：由 `node tools/formal_check.ts sync` 重新导出（仅上述 10 格 `expectedDiags` 由 `["E0304"]` 变为 `["E0203"]`，137937 字节），与 Lean 源同批提交。
   - [`compiler/tools/formal_diff.gaps.json`](../../../compiler/tools/formal_diff.gaps.json)：删除全部 10 条 `owner: "FM01"` 的 `formal_lags` 豁免，保留既有 20 条 `compiler_lags`。
   - 核查 [`formal/README.md`](../../../formal/README.md)：未写死 `FM01` 或 `formal_lags` 具体计数，无需改动。
4. **规范语料（新增 14 条，一格/一例一文件）**：
   - `D126` ① 10 格：`E0203-N50.jn`～`E0203-N59.jn`（`{handle, handle(own), handle(own)?, borrow, borrow(mut)} × {dyn P, fn}`，均期望 `E0203`）。
   - `G-45` 4 例：`E0327-N4.jn`（`arena ViewS`）、`E0327-N5.jn`（`arena(mut) ViewS`）、`E0327-N6.jn`（`arena (i64, str)`）期望 `E0327`；`E0305-N40.jn`（`AliasArena1<ViewS>`）期望 `E0305`。
5. **回测清单与台账更新**：
   - [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)：同步 `E16`（2577 条：run 2548/2548）与 `E42`（`formal_lags=0`）基线。
   - [`docs/ledger/compiler.md`](../../ledger/compiler.md)：`D126` 状态轨迹末尾追加 `→ ① 已回填规范与语料，待独立验收（T-20261128-next00-matrix-sync；② 仍开放）`，总览状态保持“部分关闭”。
   - [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)：`G-45` 状态列末尾追加 `→ **已回填，待独立验收**`。
   - [`docs/ledger/formal.md`](../../ledger/formal.md)：`FM01` 状态轨迹末尾追加 `→ **已修，待独立验收**`（10 格豁免清零），总览同步。

---

## 3. 提交

- 首轮实现 `7a7789ca`：`[agy-code] feat(spec+compiler): next/00 §1.7.1 构造器组合矩阵回填（D126 ①、G-45）与 Predicates.lean 同步清零 FM01——X1–X5全过/E42 120/120+198/198（formal_lags=0）/新增14语料/regress 42/42`
- 首轮日志 `e39f192c`：`[agy-code] docs(tasks): T-20261128-next00-matrix-sync 实施日志与完成汇总（自检通过，待独立验收）——X1–X5全过/formal_lags=0/regress 42/42/impact_scan 0变化`
- 返工实现 `7ebc24ca`：`[agy-code] docs(spec): 返工收紧 next/08 E0327 判定口径（E0305 例外仅限 arena T 对象位）并补 AS<str>/AS<ViewS> 语料（E0327-N7/N8）`
- 紧随其后的返工 `docs(tasks):` 提交：本任务日志更新与交接单 `## 完成情况汇总（返工）`（以分支末提交为准）。

---

## 4. 验证（全部为提交态实测）

### 4.1 首轮提交态实测（`7a7789ca` / `e39f192c`）

| 检查项 | 命令 / 位置 | 实测结果 |
| :--- | :--- | :--- |
| 四方真值源检查 | `grammar-check` / `diag-check` / `attr-check` / `builtin-check` | 全部通过，零漂移（144 码 / 11 属性 / 56 类 / 352 方法） |
| 形式化门禁 `X1`–`X5` | `node tools/formal_check.ts check --mode lean` | **全部通过**：`X1` 11 文件 0 违规；`X2` `lake build` 退出码 0、0 warning（21 jobs，20.8s）；`X3` `F0 17/17 AND F1 103/103 F2 29/29 PROBES PASSED`；`X4` 8 模块 / 6512 常量 / 191 条公开定理一一对应、零自定义公理；`X5` `f1_predicates.json` 137937 字节逐字节一致 |
| 形式化差分（零滞后） | `cd compiler && node tools/formal_diff.ts --no-formal-lags` | **退出码 0**：`predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=0)` |
| G4 导出副本全量回归 | 导出 `7a7789ca` 副本：`node tools/regress.ts && node tools/regress.ts --catalog` | **42 / 42 项通过**（134.4s）：`E16` 2577 条（run 2548/2548、gap 25、known 4），`E42` `120/120 + 198/198 (compiler_lags=20, formal_lags=0)`；`--catalog` 出处 309 / 清单 309 一致 |
| `impact_scan`（默认门禁） | 导出 `origin/develop` vs `7a7789ca`：`node tools/impact_scan.ts` | **零变化**（60.5s）：当前树 6132 文件，可比 6118 文件，**相同 6118 / 新增拒绝 0 / 新增接受 0 / 其他变化 0**；仅当前有 14 文件（全部为本单新增语料） |
| `impact_scan`（`--allow-vnext`） | 导出 `origin/develop` vs `7a7789ca`：`node tools/impact_scan.ts ... --allow-vnext` | **零变化**（81.7s）：可比 6118 文件，**相同 6118 / 新增拒绝 0 / 新增接受 0 / 其他变化 0** |
| `docs_audit` | `node compiler/tools/docs_audit.ts --all` | **核心文档链接：失效链接 0 个（168 个文件）**（注：基线既有 `MEMORY.md §1 8.0 KB` 触限，本单未动 `MEMORY.md`） |
| 撤回变异 ①（导出副本） | 将 `Predicates.lean` 中 `handle × {dyn, fn}` 改回 `E0304`、`lake build` 并重导 `f1_predicates.json`，跑 `formal_diff.ts` | **退出码 1（E42 变红）**：`mat.handle.dyn` 与 `mat.handle.fn` 失配（`expected=["E0304"], actual=["E0203"]`），`matrix 196/198` |
| 撤回变异 ②（导出副本） | 在 `formal_diff.gaps.json` 恢复一条 `FM01` 豁免（`mat.handle.dyn`），跑 `formal_diff.ts` | **退出码 1（E42 变红）**：报 `FC-9 棘轮过期（matrix mat.handle.dyn，handle dyn P）：两边已精确一致 ["E0203"]`，`matrix 197/198` |
| `preflight`（`e39f192c`） | `node tools/preflight.ts --task T-20261128-next00-matrix-sync --base origin/develop` | **退出码 0（9/9 项全过）**：真值源零漂移、三件套闭环、工作区洁净、临时措施登记、提交标记、`impact_scan` 6118 可比文件 0 变化、台账只追加、`patch_census`、`formal_check --mode lean` `X1`–`X5` 全过 |

### 4.2 返工轮改动与提交态实测（`7ebc24ca`）

针对独立验收报告 [`2026-11-28_next00_matrix_sync_acceptance.md`](../../tests/2026-11-28_next00_matrix_sync_acceptance.md) 的三项小修（文字口径与边界锁定，**修法性质：根本解决**，直接修正 `next/08` 真值源判定措辞并补齐单文件反例语料）：

1. 改写 [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0327` 判定：去掉泛型别名子类的“非视图”限定，明确 `E0305` 例外仅限无约束泛型别名在 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型（如 `AP<str>`、`AliasArena1<ViewS>`），并写明 `arena []T` / `arena(mut) []T` 元素位代入（如 `AS<str>`、`AS<ViewS>`）仍报 `E0327`，与 `next/00 §1.7.1` 第 3 条、`P-33 §9.3` 完全一致。
2. 新增 2 条独立单文件语料锁定切片元素位边界：`compiler/tests/spec_corpus/E0327/E0327-N7.jn`（`type AS<T> = arena []T` 配 `AS<str>`，期望 `E0327`）与 `compiler/tests/spec_corpus/E0327/E0327-N8.jn`（配 `AS<ViewS>`，期望 `E0327`）；同步更新 `regression_catalog.md` `E16` 条数与 `spec_gap_ledger.md` `G-45` 状态轨迹。
3. 提交态 `7ebc24ca` 实测：
   - `diag-sync` 幂等，四个 `*-check` 全部通过零漂移；
   - 导出副本 `regress` **42 / 42 项通过**（165.2s）：`E16` **2579 条**（run **2550/2550**、gap 25、known 4），`E42` `predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=0)`；`--catalog` 出处 **309 / 清单 309** 一致。

> 注：本单不改编译器语义/后端/运行期，不要求跑 `fuzz` 与 `patch_census.py`。

---

## 5. 没做 / 交接

- **提交号**：首轮实现 `7a7789ca` + 首轮日志 `e39f192c` + 返工实现 `7ebc24ca`（后附本返工日志与交接返工汇总的 `docs(tasks):` 提交）。
- **声称达成项**：`D126` ① 规范与 10 格语料回填、`G-45` 规范与 6 例语料回填（含返工收紧 `next/08 E0327` 口径与补齐 `AS<str>` / `AS<ViewS>` 两条 `E0327` 语料）、`FM01` 清零（`Predicates.lean` 10 格同步 + 派生向量重导 + `formal_diff.gaps.json` 10 条 `formal_lags` 全部移除、`formal_lags=0`）。
- **未做（明确不在本单范围）**：
  - `D126` ②（vNext `gc(weak)` / `shared` / `raw` 等 20 条 `compiler_lags`）未触碰，按交接单留归 `S2.4-1` 及后续切片。
  - 编译器源码（`compiler/src/` 非生成物、`compiler/runtime/`）零改动；`docs/design/archive/` 与历史推演报告未动。
- **G5 移交**：状态写至“🔎 自检通过，待独立验收”，交由 `claude-acceptance` 独立验收。

## 需留意事项（告知）

1. 本单同步 `next/00 §1.7.1` 时，按交接单 §2.3 核对 `arena(mut)` 行与 `next/04 §6.2 / §6.5 / §6.6` 一致性，一并在 `arena(mut)` 行视图列末尾补上“其余含视图的具体值类型按第 1 列报 ❌ `E0327`（`G-45`，2026-11-28）”并在 `T?` 列补注 `arena(mut)? T` / `arena(mut)? []T` 为 `E0331`。
2. `docs_audit` 提示 `MEMORY.md §1 8.0 KB（上限 8.0 KB）` 为基线既有问题（本单未改动 `MEMORY.md`），核心文档 168 个文件失效链接为 0。
3. 返工轮按验收报告修订 `next/08 E0327` 判定措辞，将 `E0305` 例外严格限定于无约束泛型别名在 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型，明确 `arena []T` / `arena(mut) []T` 元素位代入（`AS<str>`、`AS<ViewS>`）仍报 `E0327`，去掉“非视图”限定，并新增 `E0327-N7.jn`、`E0327-N8.jn` 锁定现行行为（`E16` 2579 条 run 2550/2550）。

## 流程摩擦

1. （首轮已上报，返工轮不重复上报）`tools/formal_check.ts sync`（`sync` 子命令未支持 `--mode lean`）在仅安装 Lean 工具链、未安装 TLC 后端的执行机上，会先成功写出 `formal/vectors/f1_predicates.json`（137937 字节），随后继续执行 `formal/tla/mutations.json` 登记的 `formal/tla/export_traces.ts` 因缺 TLC 后端返回退出码 1；实际通过 `formal_check.ts sync` 写出 Lean 向量后再运行 `formal_check.ts check --mode lean`（`X5` 逐字节核验一致）绕过完成。本返工轮无新增流程摩擦。
