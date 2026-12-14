# T-20261127-formal-a1-f1-oracle 独立验收报告（A1：`df987bba` 基线复核 + F1 分极性三态定理 + `f1_predicates.json` + `E42`）

- **验收线：** claude-acceptance（独立验收，G5 / `ACCEPTING`）
- **验收对象：** `1146c963`（`orch/T-20261127-formal-a1-f1-oracle`，已与 `develop` 对齐；merge-base `fae5badc`，改动 18 个文件；对齐合并无冲突，本线未做解冲突合并）
- **基线副本（只读）：** `/tmp/jenny_orch_export_hHWaz7`
- **验收副本：** `git archive 1146c963` 导出到 `/tmp/jenny_acc_a1_0wugna`，撤回变异各用独立导出副本，测完删除
- **用户裁定：** 决策 Q1 = A（2026-11-28）：源码具体 `arena ViewS` / `arena(mut) ViewS` / `arena (i64, str)` 报 `E0327`；泛型别名代入 `AliasArena1<ViewS>` 等保持 `E0305`；登记 `G-45`，`next/00 §1.7.1` 第 175、186 行措辞留给后续规范同步单

## 结论

**已验收。** Lean 侧零 `sorry`、零自定义公理，五条新定理有实际约束力（变异后证明会失败），冻结向量与实时导出逐字节一致；`formal_diff.ts` 的失败关闭清单和双向棘轮经 26 项边界探针与 6 刀撤回变异全部触发；向量集之外新构造的 51 个格，Lean 模型与编译器全部一致。本单没有发现健全性缺陷，也没有发现需要新登记的基线既有缺陷。下面“需留意事项”里有 6 条告知，均不阻塞合入。

## 1. 门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 **42/42**（`E42`：`predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=10)`；`E16x` 2545 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `54 / 22 / 7 / 285 / 112 / 38 / 9`（本单未触及 `compiler/src/`） |
| `impact_scan` | 可比文件 5995 个，预测清单外变化 **0** 处（预测为全空） |
| 新种子 `fuzz` | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`，交接单 §5.2 免跑） |

## 2. 验收线补跑（Lean 工具链与真实 CLI，验收副本实测）

主控事实块不含 Lean 侧，以下由验收线在 `/tmp/jenny_acc_a1_0wugna` 实测：

| 命令 | 实测 |
| :--- | :--- |
| `cd formal && lake build` | 退出码 0，21/21 作业，冷构建 3 分 14.8 秒（`Predicates` 103 秒 + `c.o` 89 秒）；重放构建输出 warning 0 条 |
| `lake exe jenny_proto` | 退出码 0，`F0 17/17 AND F1 103/103 F2 29/29 PROBES PASSED`（含 8 条新 `required F1-B*`） |
| `lake exe jenny_proto --dump-f1-vectors` 与 `formal/vectors/f1_predicates.json` | `cmp` 逐字节一致 |
| `lake exe jenny_proto --bad-flag` | 退出码 1（FC-11） |
| `lake env lean tools/audit_axioms.lean` | 退出码 0，185 行；公理集合只有 `[propext]` 87 条、`[propext, Quot.sound]` 28 条、`[propext, Classical.choice, Quot.sound]` 33 条，其余 37 条不依赖公理；无 `sorryAx` / `Lean.ofReduceBool` / `Lean.trustCompiler` |
| 审计覆盖面 | `grep "^theorem"` 统计 `formal/JennyCore/` 共 185 条公开定理，与审计输出逐名一致（无遗漏） |
| `grep sorry/native_decide/axiom/implemented_by/extern` | `formal/JennyCore/`、`Main.lean` 只在注释里出现“零 sorry”字样 |
| `cd compiler && node tools/formal_diff.ts` | 退出码 0，同上摘要行，墙钟 **2.0 秒**（冷启动） |
| `node tools/formal_diff.ts --no-formal-lags` | 退出码 1，FC-10 列出 10 条 `FM01` |
| `node tools/formal_diff.ts --bogus` | 退出码 2 |
| 从仓库根执行 `node compiler/tools/formal_diff.ts` | 退出码 0（路径按脚本位置解析，不依赖 cwd） |

## 3. 撤回变异（各在独立导出副本上做，每次只动一处）

| 编号 | 变异内容 | 结果 |
| :--- | :--- | :--- |
| V1 | `compiler/src/verify/predicates.ts` `boxableType`：删掉 `TypeNullable` 判“否”的分支 | `formal_diff` 退出码 1，`predicate 110/120`：`pred.opt.i64`、`pred.heapOpt.i64`、`pred.alias1.opt.i64`、`pred.open.opt.bare` 等 10 格的 `boxable`/`boxableStrict` 失配 |
| V2 | `compiler/src/verify/decl_check/bounds.ts`：撤回具体 `arena` 内层的 `checkArenaStorableArg`（Q1=A 的 `E0327` 发码点） | 退出码 1，`matrix 186/198`：`mat.arena.viewS`、`mat.arena.prod.view`、`mat.arenaMut.viewS`、`mat.arenaMut.prod.view` 等 12 格 `expected=["E0327"], actual=[]` |
| V3 | 冻结向量 `mat.arena.viewS` 期望码改回 `E0203`（Q1 被否决的口径） | 退出码 1，`matrix 197/198`；`regress --only E42` 同样 ❌、退出码 1 |
| V4 | `gaps.json` 中 `mat.raw.str` 的 owner 改为已验收的 `D61` | 退出码 1，`FC-8 … D61 … 状态已为“已验收”，不可再挂豁免` |
| V5 | `docs/ledger/formal.md` 总览 `FM01` 状态改为“已关闭” | 退出码 1，`FC-8 … FM01 … 已关闭` |
| V6 | 删除豁免 `mat.gcWeak.dyn` | 退出码 1，该格失配 `expected=["E0304"], actual=[]` |
| V7（Lean） | `Predicates.lean` `needsDrop3` 的 `.param` 分支由 `hasTrivialCopy` 改为 `hasNonView`（不健全：`T: NonView` 可代入 `String`） | `lake build` 失败：`Predicates.lean:4000` `needsDrop3_subst_no`（`may_slot_subst_sound` 的支撑引理）`unsolved goals` |

V7 说明分极性健全性定理确实约束住了三态求值器，不是同义反复的空定理。实施方日志里自报的 4 组变异（V1 换了谓词分支、V3 换了格、加上棘轮过期与 `observed` 漂移）验收线没有原样重跑，上表用的是另选的分支与格；棘轮过期另见探针 B22、B23。

## 4. 留出探针（`docs/design/archive/v0.2-acceptance-probes/2026-11-27_formal_a1_f1_oracle_probes/`）

本单是形式化模型加差分工具，按验收 SOP §3 的注释把五维探针换成两组：一组是模型对未见输入的泛化（同名异源、别名、成对 `.jni`/`.jn` 这些维度在这里对应“向量集之外的新形态、新别名代入、新约束组合”），一组是工具边界。

### 4.1 H 组：向量集之外的 51 格，Lean 模型 vs 编译器

`Holdout.lean` 用实施方的 `renderJennyType`、`unfold fixtureAliasEnv`、`checkNF`、`evalSlot3` 对新格求值，生成 `holdout_vectors.json`，再经真实 CLI `node tools/formal_diff.ts --vectors … --gaps <空表>` 比对。

- **矩阵 31 格**：`arena (str, i64)`、`arena [2]str`、`arena(mut) PlainE<str>`、`arena PlainS<String>`、`arena (i64, String)`、`arena(mut) DropS<i64>`、`arena [](i64, str)`、`arena(mut) []ViewS`、`arena []DropS<i64>`、`arena void`、`arena [2]i64`、`arena PlainE<i64>`，对照组 `heap ViewS`、`heap (str, i64)`、`gc(weak) ViewS`、`handle [2]str`、`borrow (i64, str)`、`handle(own) ViewS`、`heap? ViewS`、`gc (i64, str)`；实例化期 `AliasArena1<[2]str>`、`AliasArenaMut1<(i64, str)>`、`AliasArenaSlice1<(i64, str)>`、`AliasHeap<ViewS>`、`AliasArena1<Plain2>`、`AliasArena1<DropS<i64>>`、`AliasArenaMut1<String>`、`AliasWrap<(i64, str)>`、`AliasGcWeak1<ViewS>` 等。
- **谓词 20 格**：`PlainS<(String, str)>`、`[2](heap i64)`、`PlainE<str>`、`DropE<String>`、`(Fiber, i64)`、`gc (i64, String)`、`shared(rwlock) String`、`shared(weak) i64`；带约束开类型 `(T, String)`（`T: Send`）、`PlainS<T>`（`T: Sync`）、双形参 `(T, U)`（`TrivialCopy`/`SharedValue`、`UniqueMove`/`TrivialCopy`、`Send + Sync`/裸）、`[2]T`（`ArenaStorable`）、`T?`（`Boxable`、`SharedValue`）、`PlainE<T>`（`UniqueMove`）、`(T, str)`（`NonView`）、`Vec<T>`（`Send`）、`heap T`（`Boxable + ArenaStorable`）。
- **结果**：`predicate 20/20, matrix 31/31 (compiler_lags=0, formal_lags=0)`，零失配。Q1=A 的口径（源码 `E0327`、实例化 `E0305`、`arena []` 元素 `E0327`）在新形态（数组、枚举、反序元组、`void`）上也成立。

### 4.2 B 组：`formal_diff.ts` 失败关闭边界（`fc_probes.sh`，26 项全部符合）

| 编号 | 构造 | 期望 / 实测 |
| :--- | :--- | :--- |
| B01 | 原样 | 0 / 0 |
| B02–B04 | 向量文件不存在、JSON 截断、`schemaVersion: 2` | 1 / 1（FC-1） |
| B05–B06 | `matrixCases` 为空；`predicateCases` 首条复制进 `matrixCases`（跨段重复 ID） | 1 / 1（FC-2） |
| B07–B09 | 缺 1 槽；改名 1 槽但键数不变；三态值 `"maybe"` | 1 / 1（FC-3） |
| B10–B11 | `phase: "post"`；`expectedDiags: ["E327"]` | 1 / 1（FC-4） |
| B12–B13 | 类型写法解析失败；`typeParams` 语法错 | 1 / 1（FC-6） |
| B14–B15 | 悬空 `caseId`；重复豁免 | 1 / 1（FC-7） |
| B16–B18 | owner `X12`；owner `D99999`（台账无此号）；`compiler_lags` 配 `FM01` | 1 / 1（FC-8） |
| B19–B20 | `observed: ["stage4Raw"]`；缺 `observed` | 1 / 1（FC-9） |
| B21 | `reason` 全空白 | 1 / 1（FC-8） |
| B22 | 给已一致的谓词格 `pred.scalar.i64` 挂豁免 | 1 / 1（FC-9 棘轮过期，谓词侧） |
| B23 | 给已一致的矩阵格 `mat.heap.i64` 挂 `formal_lags` 假豁免 | 1 / 1（FC-9 棘轮过期） |
| B24–B25 | `--vectors` 缺值；未知参数 `--strict` | 2 / 2 |
| B26 | 从仓库根目录调用 | 0 / 0 |

## 5. 对 `df987bba` 基线同步的独立复核结论（交接单完成标准第 4 条，R4）

验收线逐条阅读了 `git show df987bba -- formal/JennyCore/Predicates.lean`，并对照现行规范：

1. **废弃 F3 `ArenaBrand`（P-35）**：忠实。`formal/` 全树已无 `arenaBrand` / `inFrozenFragment`（本单导出副本 grep 为零）；P-35 在提案总表中为“第 1 步已落地”。
2. **裁撤 Arena 冻结 `Vec`（P-07 §3.3.3 / next/04 §6.2）**：主体忠实，`arenaStorable (.vec _) = false`，`needsDrop_not_arena` 改为无例外。**基线漏了一处**：`arenaStorable .unit = true`，与 P-33 §9.2“不满足：… `void`、`never` …”冲突（本单 `F1-B1` 已修，验收线核对 P-33 §9.2 原文属实；H 组 `arena void` 两侧均为 `E0327`）。
3. **`arena []T` / `arena(mut) []T` 与 `E0327`（P-07 §3.3 / next/00 §1.7.1）**：切片部分忠实。**有偏差**：`cell` 对 `arena` / `arena(mut)` 的非切片视图内层一律给 `E0203`（`| _ => some .E0203`），对含视图字段的具体值类型与 next/04 §6.2、next/08 `E0327` 冲突；这是用户 Q1 裁定的对象，本单 `F1-B5` 已按 A 改为 `E0327`。
4. **`gc(weak)? T` 的 `E0353` 与 P-33 `NonView` / `Boxable`（S2.4-0 Q5 / P-33）**：`E0353` 源码 / 别名展开报本码、泛型代入报 `E0305`，与 next/08 第 134 行、next/00 §1.7.1 第 173 行一致；`boxable = ¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable ∧ ¬Result`，`¬Result` 有 P-33 §3.2 第 116 行（`T ! E` 列 ❌）支持，`marker.jni` 第 12 行的简述没有写 `Result`，但不矛盾。**遗漏**：实例化期其余外层 `?` 与泛型别名代入视图未统一收口到 `E0305`（P-33 Q4-A1；本单 `F1-B6` 已修）。
5. 实施方另外找到的 `F1-B2`（所有权三槽改为 `Storage5` 格）、`F1-B3`（`heap?/gc? dyn|fn` 合法）、`F1-B4`（`(T?)?` 合法，只有 `dyn P?` 报 `E0302`）验收线抽查规范条文（next/00 §1.7 / §1.7.1 第 166 行结构规则、core/02 §1）属实，并已有冻结向量与 H 组格从两侧锁住。
6. `F1-B7`（`handle`/`borrow` 族 × `dyn`/`fn`：书面 `E0304`、编译器 `E0203`）按铁律 1 保持书面口径并登记 `FM01` / `formal_lags`，处置正确（D126 ① 用户已裁定、规范待回填）。

**结论**：`df987bba` 四项同步方向正确，有三处漏同步（`F1-B1`、`F1-B5`、`F1-B6`），均已在本单修正并锁入向量；没有发现同义反复的空定理。按 Q4，本结论只写在本报告与交接单，不改 `formal/docs/`（本单 diff 未触及该目录）。

## 6. 修法性质独立判定

| 修复 / 新增 | 判定 | 规则唯一定义处 | 说明 |
| :--- | :--- | :--- | :--- |
| `F1-B1`～`F1-B6` Lean 定义修正 | **根本** | `Predicates.lean` `arenaStorable` / `storage5` / `optOuter` / `cell` | 改的是模型定义本身，既有 28 条核心定理声明不变，只调整证明脚本 |
| `Pred3` / `ParamBound` / `Storage5` / `evalSlot3` 与 5 条定理 | **根本** | `Predicates.lean` §分极性三态 | 定理右侧用闭合二值定义 `evalSlotGround`，左侧是独立的符号求值器；V7 实证有约束力 |
| `formal_diff.ts` + `gaps.json` + `E42` | **根本** | `compiler/tools/formal_diff.ts` | 只读消费 `predicates.ts` 与 `checkModule`，不复制谓词规则，无平行状态表，无模块级可变状态 |
| `matrixExpectedDiags` 里的 `dynOptCascade` | **补丁（已在设计卡公开，非本单缺陷）** | `Predicates.lean:4557` 附近 | 按形状列举 `<ctor> ((dyn P)?)` 的级联第二码，模型 `checkNF` 只给单码；见告知第 2 条 |
| 新增 `TEMP(` | 无 | — | 本单无临时措施 |

`patch_census` 合计与本单无关（未触及 `compiler/src/`）。

## 7. 台账与提案

- **本单新建 / 追加**：`docs/ledger/formal.md`（`FM01`，开放）、`docs/ledger/README.md` 索引行、`spec_gap_ledger.md` `G-45`（只追加一行）。均为只追加，格式与 FC-8 解析一致。
- **验收线追加**：`FM01` 状态轨迹末尾补记实际覆盖格数（见告知第 1 条）；`FM01`、`G-45` 仍开放，不追加“已验收”。
- 交接单没有点名要关闭的台账条目，没有落地提案，本单不做台账或提案的“已验收”收尾。
- **新登记缺陷**：无。

## 需留意事项（告知）

1. **`FM01` 卡片格数写少了**：`formal.md` 的 `FM01` 现象 / 复现 / 关闭条件写“8 格 `{handle, handle(own), borrow, borrow(mut)} × {dyn P, fn}`”，但 `gaps.json` 实际挂了 **10 格**（另含 `handle(own)? × {dyn P, fn}`，实测 `--no-formal-lags` 列出 10 条）。验收线只能追加，已在状态轨迹末尾补记；`D126` ① 回填规范时请按 10 格清零。
2. **级联双码是手写的形状表，定理不覆盖**：`matrixExpectedDiags` 的 `dynOptCascade` 按形状列出 `<ctor> ((dyn P)?)` 的第二个码（非 `arena` 加 `E0203`，`arena` 族加 `E0327`）。这 12 格的期望码组合反映的是编译器现在的级联行为，不是从规范或 `checkNF` 推出来的。以后编译器调整级联去重时，E42 会在这些格变红，这时应先核对规范，再决定改 Lean 还是改编译器。
3. **谓词侧豁免没有 `observed` 冻结**：FC-9 的 `observed` 漂移检查只作用于 `matrixCases`；以后如果给 `predicateCases` 挂豁免，编译器在豁免格内部的漂移不会被发现。目前谓词豁免为 0，没有实际影响，可以在 A2 补上。
4. **E42 不检查 Lean 与冻结向量是否同步**：E42 是纯 Node，只拿冻结 JSON 比对编译器。改了 `Predicates.lean` 却忘了重新导出，E42 发现不了；按设计这一项归 A2 的 `formal_check`。在 A2 落地前，改 Lean 的单子要手动跑 `lake exe jenny_proto --dump-f1-vectors` 再 diff。
5. **定理的前提比规范略窄**：`SatBound` 对 `trivialCopy` / `arenaStorable` / `boxableArena` 多要求 `treeOnly τ = false`（以 next/05 §5.3 `E0335` 为依据，排除 `gc(weak) (borrow i64)` 这类不良构宿主）。所以健全性定理只对良构代入成立，已在源码注释里写明。
6. **E42 耗时**：验收副本冷启动单跑 `formal_diff.ts` 墙钟 2.0 秒，变异副本经 `regress --only E42` 冷启动 3.8 秒，都超过交接单写的 `< 1.5s`（预期值）；实施方报的 1.4 秒是热缓存数字。对门禁总时长影响很小，不阻塞。
7. `G-45`（`next/00 §1.7.1` 第 175、186 行措辞）仍待后续规范同步单处理；在那之前，规范文字与 Lean / 编译器的 `E0327` 口径不一致，Q1=A 已裁定以 `E0327` 为准。

## 流程摩擦

无。
