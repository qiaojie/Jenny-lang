# T-20261127-formal-f1-sync：清理废弃的 F3 ArenaBrand 并将 F1 Predicates 对齐至 2026-11-27 现行规范

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户直接指令（`formal` 分支清理废弃的 `ArenaBrand.lean` 并先修复 `F1` 与现行规范的漂移）
- **分支和起点：** `formal`，`a10e9ce9`（对齐基准：`develop` @ `cafdf7d6`）

## 做了什么

1. **废弃并清理 F3 `ArenaBrand`（对齐主线 `P-35`）**：
   - 删除 `formal/JennyCore/ArenaBrand.lean`（-6,625 行），移除 `formal/JennyCore.lean` 与 `formal/Main.lean` 中的 `F3` / `ArenaBrand` 引用。
   - 移除 `formal/JennyCore/Predicates.lean` 中全部 `STy.arenaBrand` 构造子分支、组合矩阵格、规则与探针。
   - 在 `formal/README.md` 与 `formal/docs/handoff/README.md` 中标注 `F3` / `ArenaBrand` 已随 `P-35` 整体废弃，历史任务单与评审记录保留存档。
2. **对齐 `F1`（`formal/JennyCore/Predicates.lean`）至 `2026-11-27` 现行规范**：
   - **废除 Arena 内冻结 `Vec`（`P-07 §3.3.3` / `next/04 §6.2`）**：`arenaStorable (.vec _) = false`，彻底移除 `inFrozenFragment`；升级为无条件定理 `needsDrop_not_arena`，新增 `arenaStorable_implies_trivialCopy`，替换 `vec_i64_not_arenaStorable`。
   - **补齐 `arena []T` / `arena(mut) []T` 与 `E0327` 诊断码（`P-07 §3.3` / `next/00 §1.7.1`）**：`arena (.slice u)` / `arenaMut (.slice u)` 合法当且仅当 `arenaStorable u = true`，否则返回 `E0327`；`arena`/`arenaMut` 套 `Vec`、`String` 或非 `ArenaStorable` 值统一报 `E0327`；`arena(mut) str` 保持 `E0323`，其他视图保持 `E0203`；同步更新独立规约 `ForbiddenAt` 与完备性/精确性定理。
   - **新增 `gc(weak)? T` 源码期专码 `E0353`（`S2.4-0 Q5` / `next/08`）**：新增 `PDiag.E0353` 与 `gcWeakOptDiag`，源码/别名展开期报 `E0353`，泛型实例化期报 `E0305`。
   - **补齐 `P-33` 标记 trait**：新增 `isResult`、`nonView`、`boxable`、`PDiag.E0515` 及 `boxable_implies_nonView`。
   - 同步更新 `formal/README.md` 中的模块摘要、构建自检数字与 28 条导出定理公理审计清单。

## 提交

- `df987bba`：`[agy-code] feat(formal): 废弃 F3 ArenaBrand 并对齐 F1 Predicates 至现行规范——21 作业 0 warning、F0 17/17、F1 86/86、F2 29/29、28 定理公理仅标准三公理`

## 验证

在 `formal/` 目录（`leanprover/lean4:v4.35.0`）提交态实测：

- `lake build`：退出码 `0`，`21/21` 作业通过，0 warning、0 error。
- `lake exe jenny_proto`：退出码 `0`，`F0 17/17 AND F1 86/86 F2 29/29 PROBES PASSED`（必需探针全过）。
- `#print axioms`：全部 28 条导出核心定理（涵盖 `F0`、`F1`、`F2`）仅依赖 `{propext, Classical.choice, Quot.sound}`，无 `sorryAx`、无 `ofReduceBool`、无自定义 `axiom`。
- 静态审计：9 个 `.lean` 文件共 10,199 行、186 条 `theorem/lemma`；代码级 `sorry = 0`、`axiom = 0`、`arenaBrand`/`inFrozenFragment` 残留 = `0`。

## 没做 / 交接

- `F2`（`formal/JennyCore/HandleBorrow.lean`）维持 11-12 词法锁原版模型（`f2-layered` 细化待后续按需推进）。
- 尚未建立 `Predicates.lean` ↔ `compiler/src/verify/predicates.ts` 的可执行差分测试（Oracle），以及当前 GC 波次（`S2.4`～`S2.7`）对应的 TLA+/TLC 与 Lean 4 证明模块。
