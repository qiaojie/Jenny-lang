# P-32 现状实测探针与复现件（Trait 约束别名 `type EH = Eq + Hash`）

- **基线**：分支 `P32` 起点 `678b1b3b`（从 `T-20261119-d221-trait-bound-alias-proposal` 所在提交拉出，2026-11-19）
- **关联提案**：[`docs/design/specs/proposal/trait_bound_alias_proposal.md`](../../design/specs/proposal/trait_bound_alias_proposal.md)（`P-32 v1`）
- **关联台账**：`D221`、`D220`

## 目录结构

| 文件 / 目录 | 数量 | 说明 |
| :--- | :-: | :--- |
| `cases/c01`～`c07` | 7 | **现状对照组**：内联 `Eq + Hash`、`TrivialCopy + Eq`、`Int + Hash`（正例 `mode: run` 验证展开后行为现行 `jrt` 已可执行）；`Int` 类型集别名在值位/`dyn`/`impl`/`sizeof`/`typeid` 的报错行为；现行 `AssocTypeDecl` 约束与泛型 trait 的检查器现状；裸 trait 名 `Eq` 用在值位与 `sizeof<Eq>()` 的现状 |
| `cases/s01`～`s04` | 4 | **语法与混写**：基本 `type EH = Eq + Hash`（正例 `mode: run`）、`i32 \| i64 + Hash`、`Hash + i32 \| i64`、`[2]i64 + Eq` |
| `cases/r1_01`～`r1_07` | 7 | **规则 1（展开）**：6 类泛型形参约束位、trait 关联类型约束正反例、嵌套别名展开与幂等、直接/间接循环 `E0342`、约束别名进 `\|` 并集 |
| `cases/r2_01`～`r2_07` | 7 | **规则 2（成员）**：用户 trait + 内建协议 trait、内建标记 trait `TrivialCopy` 正反例、类型集别名 + trait、已绑定实参泛型 trait、具体值类型进 `+`、裸泛型 trait |
| `cases/r3_01`～`r3_05` | 5 | **规则 3（禁止位置）**：值类型位置、`dyn`/`mut dyn`/`heap dyn`、`impl EH for S`、`impl EH` / `impl MyTr for EH`、`sizeof`/`alignof`/`typeid` |
| `cases/r4_01`～`r4_04` | 4 | **规则 4（单成员别名与 `D220`）**：`type E = Eq` 正例、`type Key = EH` 链正例、`E` 用在值位与 `dyn`/`impl` 反例 |
| `cases/r5_01`～`r5_03` | 3 | **规则 5（带类型形参别名）**：约束别名带形参反例、普通泛型值类型别名形参受约束别名约束的正反例对照 |
| `cases/r6_01`～`r6_04` | 4 | **规则 6（空集）**：声明处空集、使用处叠加为空、过滤后非空正例（`Numeric + Ord`）与被过滤类型实参反例 |
| `cases/r7_01`～`r7_04b` | 5 | **规则 7（模块与可见性）**：跨模块导出/成员导入/模块限定正例、跨模块同名异源 `a.B` vs `b.B`、导入私有别名反例、`pub` 别名引用私有 trait（配对与单文件各一） |
| `cases/r8_01`～`r8_04` | 4 | **规则 8（配对 `.jni` / `.jn`）**：顺序不同/别名与展开形混写等价正例、重述不同 `E0114`、函数约束不同 `E0114`、`.jn` 漏蓝图 `pub type` 报 `E0115` |
| `cases/r9_01`～`r9_02` | 2 | **规则 9（诊断显示）**：`OnlyEq` 缺 `Hash` 的实例化点 `E0515` 与泛型定义处误用 `<` 的 `E0339` |
| `run_probes.mjs` | 1 | 实测脚本：对全部 52 个探针逐一执行 `jenny check`，对含 `fn good()` 且检查通过的探针执行 `jenny run --fn good`，结果写入 `results_current.txt` |
| `results_current.txt` | 1 | 基线 `678b1b3b` 上的完整实测输出 |

## 复现命令

在仓库根目录执行：

```bash
node docs/tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs
```

单跑某一个探针（在 `compiler/` 目录下）：

```bash
cd compiler
node src/jenny.ts check ../docs/tests/2026-11-19_p32_trait_alias_probes/cases/s01_plus_basic.jn
node src/jenny.ts run ../docs/tests/2026-11-19_p32_trait_alias_probes/cases/c01_ctrl_inline_plus.jn --fn good
```
