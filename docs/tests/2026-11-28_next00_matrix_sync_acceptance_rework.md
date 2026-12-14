# next/00 §1.7.1 构造器组合矩阵回填（D126 ①、G-45）与 FM01 清零：返工复核报告

- **任务**：`T-20261128-next00-matrix-sync`（批次 `B-20261128-next00-matrix-sync`），返工第 1 轮复核
- **验收线**：`claude-acceptance`，2026-11-28
- **验收对象**：`f9a50d61`（返工实现 `7ebc24ca`，返工日志 `4c79b9ad`）；对照基线 merge-base `324684f8`（只读副本 `/tmp/jenny_orch_export_kBn0Gk`）；首轮报告 [`2026-11-28_next00_matrix_sync_acceptance.md`](./2026-11-28_next00_matrix_sync_acceptance.md)
- **结论**：**已验收**（首轮三项必改全部落实；编译器零改动；本单健全性缺陷 0；没有新登台账）

## 1. 门禁实测（主控在导出副本上实测，照录）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **42 / 42 通过**（E16 规范语料 2579 条，run `2550/2550`、gap 25 误报 0、known 4；E42 `predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=0)`；E19 `tsc` 0 错误；E23 / E24 健全性缺陷 `0 / 0`；E16x 2579 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `54 / 22 / 7 / 283 / 113 / 38 / 9`（与首轮相同） |
| `impact_scan` | 可比文件 6118 个，预测外变化 **0** 处 |
| 新种子 `fuzz` | 种子 `484658001`，退出码 0，健全性缺陷 `0（内存）/ 0（类型）`，R5b 不可达语句变多 0 |
| `formal_check`（X1–X5） | 复用 PREFLIGHT 同提交 `cb5ed3de` 实测：`--mode lean` X1–X5 全部通过 |

**核对实施方的数字**：返工日志 §4.2 写的 regress 42/42、E16 `2579` 条 run `2550/2550`、E42 `formal_lags=0`，与主控实测一致；`--catalog` 309/309 与主控“一致”相符。首轮日志里不是实测值的 `preflight` 行已改为“`e39f192c` 退出码 0（9/9）”，与首轮主控 PREFLIGHT 通过的事实相符。

## 2. 返工改动核对（相对首轮验收对象 `c93285cf`）

增量只涉及规范文字、语料和文档：`next/08` `E0327` 一行、新增 `E0327-N7` / `N8`、`regression_catalog.md` E16 行、`G-45` 状态列追加、任务日志与交接单汇总，另有编排器文件与首轮验收产出；`compiler/src`、`library/`、`formal/` 零改动。

| 首轮必改 | 返工结果 | 判定 |
| :--- | :--- | :-: |
| 1. next/08 `E0327` 判定：`E0305` 例外只限 `arena T` / `arena(mut) T` 对象位，元素位仍报本码，去掉“非视图”限定 | 已去掉“非视图”；末句改为“`E0305` 例外仅限无约束泛型别名在 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型（如 `AP<str>`、`AliasArena1<ViewS>`），`arena []T` / `arena(mut) []T` 元素位代入（如 `AS<str>`、`AS<ViewS>`）仍报本码，见 next/00 §1.7.1 第 3 条、`G-45`”。与 next/00 §1.7.1 第 3 条（`AP<str>` → `E0305`，`AS<str>` → `E0327`）、`P-33 §9.3` 及编译器实测一致；E2 `diag-check` 零漂移 | ✅ |
| 2. 补语料 `AS<str>`、`AS<ViewS>` → `E0327` | `E0327-N7`（`AS<str>`）、`E0327-N8`（`AS<ViewS>`）各一文件，`expect: E0327`；`regression_catalog.md` E16 更新为 2579 条 | ✅ |
| 3. 日志 `preflight` 行改为实测 | 已改 | ✅ |

## 3. 留出探针（追加到首轮目录 [`2026-11-28_next00_matrix_sync_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/)，`bash docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/run_probes.sh <仓根>` 复现）

首轮 17 个探针（L01–L12、M1–M3、P1–P2）在新基线副本与待验两侧重跑，结果与首轮完全相同、两侧逐字相同。复核轮新增 2 个格，专门对准返工措辞的边界：

| 探针 | 维度 | 写法 | 期望（返工后 next/08 + next/00 第 3 条） | 实测（`check` 与 `--allow-vnext` 同，两侧同） | 判定 |
| :--- | :--- | :--- | :--- | :--- | :-: |
| L13 | 本地·泛型别名对象位 / 元素位 | `AP<str>`、`AP<(i64, str)>`、`AP<ViewS>`；`AS<str>`、`AS<ViewS>`、`AM<ViewS>`（`type AM<T> = arena(mut) []T`）；`AS<S>`（`S` 可存，正例） | 前三个 `E0305`，后三个 `E0327`，`AS<S>` 0 诊断 | 逐行：`E0305` ×3（第 7–9 行）、`E0327` ×3（第 10–12 行），`AS<S>` 无诊断 | ✅ |
| M4 | 模块限定·跨模块泛型别名 | `ext.AP<ext.ViewS>`、`ext.AS<ext.ViewS>`、`ext.AS<str>`（别名与结构体都在 `ext` 的 `.jni` 里定义） | `E0305`、`E0327`、`E0327` | `E0305`、`E0327`、`E0327` | ✅ |

全部 19 个探针都符合规范，基线与待验两侧输出一致（编译器零改动，符合预期）。

## 4. 撤回变异（在 `/tmp` 临时副本上做，做完已删除）

| # | 变异 | 结果 |
| :-: | :--- | :--- |
| ⑤ | `compiler/src/verify/arena/arena_typing.ts` `checkArenaStorableArg`：切片元素位遇视图类型改报 `E0305`（模拟元素位按返工前 next/08 末句的写法实现） | `spec_corpus --only=E0327`：新增 `E0327-N7`、`N8` **2/2 变红**（该变异另外触发检查器内部异常“`E0305` 没有修复建议”，是变异本身不完整，不影响变红判定）；其余 7 条 `E0327` 语料仍过 |

首轮 ①–④（矩阵 10 格回退、向量回退、恢复 `FM01` 豁免、`G-45` 对象位回退）的结论不变：返工只改了 next/08 文字与新增语料，不影响那几刀依赖的代码与向量。

## 5. 修法性质（独立判定）

| 改动 | 判定 | 唯一定义处 |
| :--- | :--- | :--- |
| next/00 §1.7.1 矩阵 10 格、第 2 条例外句、`G-45` 两行视图列与第 3 条 | **根本**（首轮已核） | next/00 §1.7.1 |
| next/08 `E0203` 判定补 `D126` ① | **根本**（首轮已核） | next/08 `E0203` |
| next/08 `E0327` 判定（返工后） | **根本**：例外范围与 `G-45` 裁定原文（只涉及 `AliasArena1<ViewS>` 即 `arena T` 对象位）一致，不再越界 | next/08 `E0327` |
| `Predicates.lean` 10 格、向量重导、`FM01` 10 条豁免清零 | **根本**（首轮已核；定理陈述零改动） | `formal/JennyCore/Predicates.lean` |
| 新增语料 16 条（`E0203-N50`～`N59`、`E0327-N4`～`N8`、`E0305-N40`） | 锁现行行为（两侧实测同码） | `compiler/tests/spec_corpus/` |

## 6. 台账核对与收尾

- 实施方的台账改动只做了追加：`G-45` 状态列追加“→ 返工修订，待独立验收”，`D126` / `FM01` 返工轮没动。
- 验收线收尾（本提交）：
  - `D126`（`compiler.md`）：状态轨迹末尾追加“→ ① **已验收（根本，报告 2026-11-28_next00_matrix_sync_acceptance_rework.md）**；② 仍开放”；总览行“状态”保持“部分关闭”（② vNext 各行仍开放，交接单要求保持），“下一步”短状态由“① 待验收”改为“① 已验收”。
  - `FM01`（`formal.md`）：状态轨迹末尾追加“→ **已验收（根本，报告 …）**”，总览行状态改为“已验收”。
  - `G-45`（`spec_gap_ledger.md`）：状态列末尾追加“→ **已验收（根本，报告 …）**”。
- 交接单没有点名提案（“落地的提案：无”），不改提案状态。

## 7. 需留意事项（告知）

1. `D126` 只关了 ①；② vNext 各行漏检（`gc(weak)` × `dyn` / `fn`、`shared`、`raw` 等，`compiler_lags=20`）仍开放，按交接单留给 `S2.4-1` 和后续切片，所以总览状态保持“部分关闭”。
2. `formal_lags` 已清零（E42 `formal_lags=0`），满足验收 SOP §7 第 6 条对 Wave 2 出口的要求。
3. 首轮告知的 `H<dyn P>` 实例化时编译器在 `E0305` 外并报 `E0335`（next/05 §5.3），基线相同，本单不改实例化期，仍只作告知。

## 8. 流程摩擦

无。

## 9. 结论

**已验收**。首轮三项必改全部落实，next/08 `E0327` 现在与 next/00 §1.7.1 第 3 条、`P-33 §9.3`、`G-45` 裁定和编译器行为一致；19 个五维探针全部符合规范，新增语料能被撤回变异抓住；门禁 42/42、`formal_lags=0`、`impact_scan` 0 变化、fuzz `0 / 0`。
