# 形式化验证线已知问题与滞后台账（`formal/`）

> **定位：** 记录 `formal/` 形式化模型缺陷与 `formal_lags` 待追同步项（编号前缀 `FMxx`），由 [`compiler/tools/formal_diff.ts`](../../compiler/tools/formal_diff.ts)（`FC-8`）与 [`tools/preflight.ts`](../../tools/preflight.ts) 第 7 项联合守卫。
> **治理规则：** 遵循 [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §3.3 三向分诊协议与 [`docs/ledger/README.md`](./README.md) §2 卡片模式维护铁律（状态轨迹只许追加，波次出口前 `formal_lags` 须清零或逐条经用户批准延期）。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**FM01**](#fm01) | `handle`/`handle(own)`/`borrow`/`borrow(mut)` 套 `dyn`/`fn` 在 Lean 侧按书面矩阵报 `E0304`，待 `D126` ① 规范回填后同步改为 `E0203` | `A1` 第 0 步核对（`T-20261127-formal-a1-f1-oracle`） | `formal/JennyCore/Predicates.lean` | 🟡 Minor | 已验收 | `T-20261128-next00-matrix-sync`（10 格清零，已验收） |
| [**FM2**](#fm2) | Lean 模型尚未同步 `P-38` 新增的 `mut []T` 类型构造与 `IsExclusiveView` 谓词（含 `¬IsExclusiveView` 泛型实参禁令与 `arena mut []T` 组合格） | `P-38` 第 1 步（`T-20261204-p38-1-mut-slice-core`） | `formal/JennyCore/` | 🟡 Minor | 已验收 | `T-20261204-p38-2-jrt-oracle-and-formal`（16 槽位 + 133/238 向量零漂移） |

## 条目详情

### FM01

> **`handle` / `handle(own)` / `borrow` / `borrow(mut)` 套 `dyn P` / `fn` 在 Lean 侧保持现行书面 `next/00 §1.7.1` 的 `E0304`，与编译器 `E0203` 暂差（关联 `D126` ①）**

- **来源**：`T-20261127-formal-a1-f1-oracle` 第 0 步对账与核对补充第 8 条（2026-11-28）
- **归属**：`formal/JennyCore/Predicates.lean`（`cell` / `ForbiddenAt` 的 `dyn`/`fn` 行）与 `compiler/tools/formal_diff.gaps.json`
- **现象**：用户已于 2026-11-17 在 [`compiler.md#d126`](./compiler.md#d126) ① 拍板将 `handle`/`handle(own)`/`borrow`/`borrow(mut)` × `dyn P` / `fn` 的矩阵诊断码由 `E0304` 改为 `E0203`（不改编译器），但 `docs/design/specs/next/00_syntax_and_control_flow.md` §1.7.1 现行书面文本尚未回填。按铁律 1（书面规范仍是真值源），`Predicates.lean` 暂保持与书面文本一致（报 `E0304`），在 `formal_diff.gaps.json` 中以 `direction: "formal_lags"`、`owner: "FM01"` 冻结编译器当前实测 `["E0203"]`。
- **复现**：`cd compiler && node tools/formal_diff.ts --no-formal-lags`（列出 8 格 `FM01` 条目：`{handle, handle(own), borrow, borrow(mut)} × {dyn P, fn(i64) -> void}`）
- **修法 / 关闭条件**：`D126` ① 规范回填并 `spec-sync` 之后，同批改 `formal/JennyCore/Predicates.lean`（将上述 8 格由 `E0304` 同步改为 `E0203`）、重新导出 `formal/vectors/f1_predicates.json`，并删掉 `compiler/tools/formal_diff.gaps.json` 中对应的 8 条 `FM01` 豁免。
- **状态轨迹**：
  - 开放（2026-11-28，`T-20261127-formal-a1-f1-oracle` 新建；等待 `D126` ① 规范回填后同批同步清零）
  - → 验收补记（2026-11-28，`claude-acceptance`，报告 2026-11-27_formal_a1_f1_oracle_acceptance.md）：`formal_diff.gaps.json` 实际挂 **10 格** `FM01` 豁免（上文“8 格”漏了 `handle(own)? × {dyn P, fn}` 两格，`--no-formal-lags` 实测列出 10 条）；关闭时按 10 格同步清零。仍开放
  - → **已修，待独立验收**（2026-11-28，`agy-code`，`T-20261128-next00-matrix-sync`：`Predicates.lean` 10 格源码期由 `E0304` 改为 `E0203`，`formal_check.ts sync` 重导向量，删除 `formal_diff.gaps.json` 全部 10 条 `FM01` 豁免，`formal_lags=0`）
  - → **已验收（根本，报告 2026-11-28_next00_matrix_sync_acceptance_rework.md）**

### FM2

> **Lean 形式化模型暂缺 `P-38` 新增的 `mut []T` 独占可变切片与 `IsExclusiveView` 谓词（归 `P38-2` 同步清零）**

- **来源**：`T-20261204-p38-1-mut-slice-core` 第 0 步核对确认 #1（2026-12-04，按 `P-38` §7.1 与形式化设计 §3.3 第 2 行登记）
- **归属**：`formal/JennyCore/Predicates.lean` 及对应类型/向量导出
- **现象**：`P38-1` 已在规范卷与编译器中落地显式 `mut []T` 与 `IsExclusiveView`（含 `¬IsExclusiveView` 泛型实参约束、`arena mut []T` 组合格拒收等）；按 `P38-1` 交接单 §3“不修改 `formal/` Lean 文件”，`formal/` 尚未补入 `mut []T` 节点及 `IsExclusiveView` 谓词（现行 `E42` 既有 120 条矩阵格 + 198 条 `f1` 向量与编译器零差异，故不向 `formal_diff.gaps.json` 加豁免条目）。
- **修法 / 关闭条件**：`P38-2` 同步扩展 `formal/JennyCore/` 加入 `mut []T` 与 `IsExclusiveView` 谓词、`formal_check.ts sync` 重导向量并扩充对应矩阵格与 `E42` 差分验证通过后关闭 `FM2`。
- **状态轨迹**：
  - 开放（2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core` 新建；`E42` 既有矩阵 0 差异，无 `gaps.json` 豁免，排期 `P38-2` 同步清零）
  - → **已修，待独立验收**（2026-12-04，`agy-code`，`T-20261204-p38-2-jrt-oracle-and-formal`：`Predicates.lean` 补入 `STy.mutSlice` / `STy.mutDyn`、`isExclusiveView` / `isExclusiveView3`、第 16 槽 `SlotName.isExclusiveView` 与 `GroundSubst` 的 `isExclusiveView (σ i) = false` 不变量，新增公开定理 `mutSlice_row` / `mutDyn_row` / `exclusiveView_not_arena` 并同步 `audit_axioms.lean`（226/226），`formal_diff.ts` 扩展至 16 槽，`formal_check.ts sync` 重导 `f1_predicates.json`，`formal_check.ts check --mode all`（X1–X6）全绿，`formal_diff.ts --no-formal-lags` 实测 `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`）
  - → **已验收（根本，报告 2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md）**（2026-12-04，`claude-acceptance` 返工复核：`E42` `predicate 133/133, matrix 238/238 (formal_lags=0)`，`formal_check` X1–X5 通过，撤回 `formal_diff` 第 16 槽即变红）
