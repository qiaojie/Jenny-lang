# `DropEff` 基线探针（`T-20261112-dropeff-inference` 设计卡 §1.3）

每个子目录是一个根包（`[package] allow_effects = []`），依赖同级 `lib`（`allow_effects = ["IO"]`）。`lib.io.Res` 的 `drop` 钩子执行 `io.println`（`IO`）。

复现：在子目录内执行 `node <仓库>/compiler/src/jenny.ts check case.jn`。

| 探针 | 析构点（core/04 §5.4） | 基准 `cfec213f` 实测 | 期望（规则落地后） |
| :-- | :-- | :-- | :-- |
| `p01_scope` | 第 1 行：块尾 | 零诊断 | `E0204` |
| `p02_temp` | 第 1 行：语句级临时值 | 零诊断 | `E0204` |
| `p03_branch` | 第 1 行：一边 `own` 移走、另一边没有 | 零诊断 | `E0204` |
| `p04_overwrite` | 第 3 行：覆写旧值 | 零诊断 | `E0204` |
| `p05_drop` | 第 2 行：`drop x` | 零诊断 | `E0204` |
| `p06_vec_clear` | 第 4 行：`Vec<T>.clear()`（`drops(T)`） | 零诊断 | `E0204` |
| `p07_generic` | 第 5 行：泛型 `T` 在被调方析构，实例化 `T = Res` | 零诊断 | `E0204` |
| `p08_member` | 成员：`Box1<Res>` 的字段 | 零诊断 | `E0204` |
| `n01_moved` | 反例：值经 `return own` 移出，本包不析构 | 零诊断 | 零诊断 |
