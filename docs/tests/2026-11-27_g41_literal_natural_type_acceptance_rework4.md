# G-41 字面量自然型统一：独立验收报告（返工复核轮 4）

- **任务：** `T-20261126-g41-literal-natural-type`（批次 `B-20261126-wave1-tail` 第 3 单）
- **验收线：** `claude-acceptance`，2026-11-27
- **验收对象：** `a02ba412`（相对 merge-base `827ffb44` 改动 139 个文件；验收 worktree 起点 `81fd196b` = 待验提交 + 主控登记 fuzz 种子 `311762012`）。本轮相对上一轮待验提交 `0283d1a7` 的编译器改动只有 `5da4e6c5`（`check.ts` `checkShellRules`：无期望位的 `if` / `match` 合流后按合流类型检查各臂；值被使用的 `catch` 按被检式成功类型检查恢复臂），新增语料 `E0313-N19`～`N25`、`E0313-P5`、`E0345-N382`、`N383`
- **基线副本：** `/tmp/jenny_orch_export_Vkw8Io`（merge-base `827ffb44`，只读）；另导出上一轮待验提交 `0283d1a7` 做对照（`/tmp` 临时目录，测完已删）
- **前序报告：** [首轮](./2026-11-27_g41_literal_natural_type_acceptance_rework.md)、[复核轮 2](./2026-11-27_g41_literal_natural_type_acceptance_rework2.md)、[复核轮 3](./2026-11-27_g41_literal_natural_type_acceptance_rework3.md)
- **结论：** **待用户裁定**。复核轮 3 的 S3 已修好并锁住，本单**健全性缺陷为 0**。但发现 1 处本单引入的**保守误拒 R1**（非健全性）：语句位（值被丢弃）的 `if` / `match` 各臂块尾类型不同时报 `E0345`，规范没有这条限制，基线也不报。本单返工已用满 4 轮，超过默认上限 3 轮，按 SOP §5 第 4 条交用户选：登记台账后本单收尾，还是再改一小轮

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 41 / 41 通过（E16 2510 条 run 2481/2481；E16x 2510 条 × 6 遍差异 0；E19 tsc 0 错误；E20 101 passed；E23 健全性缺陷 0 / 0；E24 健全性缺陷 0 / 0；E34 2594 单元；E36 7095 单元 0 冲突；E39 73 格不符 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S 52（+1）/ F 22（+1）/ T 7 / R 287（-10）/ W 112（+1）/ K 38 / G 9 |
| `impact_scan` | 可比文件 5817 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `311762012`，退出码 0，健全性缺陷 0（内存）/ 0（类型） |

实施方自报 `regress` 41 / 41、E16 2510 条 run 2481/2481、E20 101 passed，与主控事实块一致。

## 2. 合并解冲突清单

本轮没有新的合并，待验提交里的基准合并就是上一轮的 Merge commit `0283d1a7`（基准 `827ffb44`）。合并后跑了四个 `*-check`（全部一致）、compiler `tsc`（0 错误）、`exec_tests`（101 passed）和默认档 `regress`（41 / 41）。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/tests/runtime/exec_tests.ts` | 双方在文件末尾同一位置各新增一个测试：本单的“G-41 约束优先于自然型（Q1 补充 #2）”，基准的“D289 + D291 闭包调用代码生成” | 代码冲突，保留双方语义：两个测试都保留（本单在前、基准在后），补回本单测试的结尾 |
| `docs/ledger/compiler.md` | ① 总览表相邻两行：本单把 `D288` 改为“待验收”，基准把 `D289` 改为“已验收”；② 总览表与详情卡片末尾：基准新增 `D299`～`D303`，本单新增 `D304`、`D305` | 台账只追加：`D288` 用本单短状态、`D289` 用基准短状态；`D299`～`D305` 七条总览行与详情卡片全部保留并按编号排序；编号均为领号所得，没有撞号；卡片正文与状态轨迹均未删改 |

## 3. 用户决策落实

- **Q1（选 A）、Q2（选 A）：** 仍然成立；`D304`、`D305` 仍开放（H08、H09 在待验提交与基线上结果相同），不计入本单。
- **Q3（选 A）：** S1、S2、C1 仍按期望被拒（H10、H11、H12）。
- **Q4（选 A：按固定方向再改一轮，壳合流后各臂按合流类型检查）：** 已落实，见 §4。

## 4. S3 修法核对

| 项 | 核对 |
| :-- | :-- |
| H13 七个写法 | 待验提交全部被拒（`E0313` 或 `E0345`），见 §5 |
| 撤回变异（验收线独立复跑） | 撤回 `checkShellRules` 中“无期望位 `if` / `match` 按合流类型检查各臂”这一句：`E0313-N19`～`N24`、`E0345-N382` 共 7 条语料转红（缺 `E0313` / `E0345`），H13 七个文件全部回到零诊断。与实施方 `Q4-M1a` 一致 |
| 同类写法补测 | `catch` 恢复臂 `2.5` 进 `i64`（`E0313`）、`true` 进 `i64`（`E0345`）；壳结果再作函数实参 `g((if c { t } else { (2.5, 2) }).p0)`（`E0313`）；嵌套壳 `(if c { t } else { if d { (1, true) } else { (1, 2) } }).p1`（`E0345`）；`for v in [(if c { t } else { (300, 1) })]`（`E0313`），全部按期望被拒 |
| 修法性质 | **根本**：复用已有 `checkNode` / `checkRules` 按合流类型递归检查各臂，没有另写族判断，没有平行表，没有 `TEMP` |

## 5. 留出探针（全量复跑，本轮追加 H14）

脚本：[`run_probes.sh`](./2026-11-27_g41_literal_natural_type_acceptance_probes/run_probes.sh)。实测（2026-11-27，待验提交 / 基线 `827ffb44`）：

| 探针 | 函数 | 期望 | 待验 | 基线 | 判 |
| :-- | :-- | :-- | :-- | :-- | :-: |
| H01 | good | pass | pass | check-failed | ✅ |
| H01 | drv_a | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H01 | drv_b | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H01 | drv_c | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H01 | drv_d | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H01 | drv_peer | pass | pass | check-failed | ✅ |
| H02/H03 | imp_nat | pass | pass | check-failed | ✅ |
| H02/H03 | drv_alias | pass | pass | check-failed | ✅ |
| H02/H03 | const_peer | pass | pass | check-failed | ✅ |
| H02/H03 | qual_nat | pass | pass | check-failed | ✅ |
| H02/H03 | qual_method | pass | pass | check-failed | ✅ |
| H02/H03 | drv_imp_a | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H02/H03 | drv_imp_b | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H02/H03 | drv_qual | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H02/H03 | drv_qual_m | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H04 | drv_blk_s | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H04 | drv_blk_r | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H04 | gp_s | pass | pass | check-failed | ✅ |
| H04 | gp_r | pass | pass | check-failed | ✅ |
| H04 | drv_arm_s | pass | pass | check-failed | ✅ |
| H04 | drv_arm_r | pass | pass | check-failed | ✅ |
| H04 | drv_for_s | pass | pass | check-failed | ✅ |
| H04 | drv_for_r | pass | pass | check-failed | ✅ |
| H05 | good | pass | pass | check-failed | ✅ |
| H05 | ovf_m | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H05 | ovf_clo | fault:INTEGER_OVERFLOW | fault:INTEGER_OVERFLOW | check-failed | ✅ |
| H06 | cmp_l | pass | pass | check-failed | ✅ |
| H06 | cmp_r | pass | pass | check-failed | ✅ |
| H06 | if_l | pass | pass | check-failed | ✅ |
| H06 | if_r | pass | pass | check-failed | ✅ |
| H06 | ar_l | pass | pass | check-failed | ✅ |
| H06 | ar_r | pass | pass | check-failed | ✅ |
| H06 | nest_l | pass | pass | check-failed | ✅ |
| H06 | nest_r | pass | pass | check-failed | ✅ |
| H06 | gen_l | pass | pass | check-failed | ✅ |
| H06 | gen_r | pass | pass | pass | ✅ |
| H06 | con_l | pass | pass | check-failed | ✅ |
| H06 | con_r | pass | pass | pass | ✅ |
| H07 | drv_l | pass | pass | check-failed | ✅ |
| H07 | drv_r | pass | pass | check-failed | ✅ |
| H08 | good | pass | violation:DOUBLE_DROP] | violation:DOUBLE_DROP] | ❌ |
| H09 | bad | check-failed | violation:READ_UNINIT] | violation:READ_UNINIT] | ❌ |
| H10 | s1a | check-failed | check-failed | check-failed | ✅ |
| H10 | s1b | check-failed | check-failed | check-failed | ✅ |
| H10 | s1c | check-failed | check-failed | check-failed | ✅ |
| H10 | s1d | check-failed | check-failed | check-failed | ✅ |
| H10 | s1e | check-failed | check-failed | check-failed | ✅ |
| H11 | s2a | check-failed | check-failed | check-failed | ✅ |
| H11 | s2b | check-failed | check-failed | check-failed | ✅ |
| H11 | s2c | check-failed | check-failed | check-failed | ✅ |
| H13 | drv | check-failed | check-failed | check-failed | ✅ |
| H13 | drv | check-failed | check-failed | check-failed | ✅ |
| H13 | drv | check-failed | check-failed | check-failed | ✅ |
| H14 | f | pass | check-failed | pass | ❌ |
| H14 | f | pass | check-failed | pass | ❌ |
| H14 | f | pass | check-failed | pass | ❌ |

反例诊断码（待验 / 基线）：
- H01n_local_neg.jn 待验：E0312×6 E0313×2 E0339×1   基线：E0312×2 E0313×2 E0339×1 E0345×1 
- H03n_pkg_neg/case.jn 待验：E0313×4 E0345×2   基线：E0313×4 E0345×2 
- H05n_paired_neg/case.jn 待验：E0312×2 E0313×1   基线：E0313×1 
- H10_shell_arm_family/s1a.jn 待验：E0345×1   基线：E0345×1 
- H11_tuple_i64_to_f64/s2a.jn 待验：E0345×1   基线：E0313×1 
- H12_mixed_family_array_crash/c1a.jn 待验：E0345×2   基线：E0345×2 
- H12_mixed_family_array_crash/c1b.jn 待验：E0345×2   基线：E0313×2 
- H13_shell_container_arm/s3a_tuple_float_into_i64.jn 待验：E0313×1   基线：E0313×1 E0345×1 
- H13_shell_container_arm/s3b_tuple_int_into_bool.jn 待验：E0345×1   基线：E0345×1 
- H13_shell_container_arm/s3c_array_300_into_u8.jn 待验：E0313×1   基线：E0345×1 
- H13_shell_container_arm/s3d_tuple_300_into_u8.jn 待验：E0313×1   基线：E0345×1 
- H13_shell_container_arm/s3e_match_float_into_i64.jn 待验：E0313×1   基线：E0313×1 
- H13_shell_container_arm/s3f_reversed_arms.jn 待验：E0313×1   基线：E0313×1 E0345×1 
- H13_shell_container_arm/s3g_array_float_into_i64.jn 待验：E0313×1   基线：E0313×1 E0345×1

- 五个维度（H01～H05）与 H06、H07、H10～H13 全部符合期望。
- H08、H09 为既有 `D304`、`D305`，仍开放。
- H14 是本轮发现的 R1，见 §6。

## 6. 新发现：R1（保守误拒，非健全性，本单引入）

- **现象（探针 H14）：** 语句位（值被丢弃）的 `if` / `match`，各臂块尾是返回类型不同的调用：

  | 写法 | 待验提交 | 上一轮 `0283d1a7` | 基线 `827ffb44` |
  | :-- | :-- | :-- | :-- |
  | `if c { fi() } else { fb() }`（`i64` / `bool`），独立成语句 | `E0345`“if 分支类型不兼容” | `E0345` | 零诊断 |
  | `match c { true -> { fi() } false -> { fb() } }`，独立成语句 | `E0345` | `E0345` | 零诊断 |
  | `match c { 0 -> { fi() } _ -> { fs() } }`（`i64` / `String`），独立成语句 | `E0345` | `E0345` | 零诊断 |

- **依据：** next/00 §3.2 写明“尾表达式仅在**值位置**的块中有意义”；语句位 `if` / `match` 的块尾值被丢弃，规范没有要求各臂同型。core/01 §1.1 第 2 条的“分支合流……不存在公共拓宽类型报 `E0345`”说的是 `if` / `match` 作为值使用的情形。现在实现等于新增了一条规范里没有的限制（铁律 1“规范没写的不臆造”），而且会拒绝基线接受的程序。
- **来源：** 复核轮 2 的 Q3 返工（`b13d56a8`）在 `checkShellRules` 加了“无期望位、各臂都可定型但合并失败就报 `E0345`”的失败关闭；它没有排除语句位。同一函数里 `catch` 一支已经用“非表达式语句”区分值位与丢弃位，`if` / `match` 这一支没有。
- **影响面：** 主控 `impact_scan` 全仓 5817 个可比文件预测外变化 0 处，说明仓内 `library/`、`benchmarks/` 与语料里没有这种写法；受影响的是今后的用户程序。不涉及健全性（多拒，不是多放）。
- **修法建议（如选再改一轮）：** 在 `checkShellRules` 的 Q3 失败关闭条件里排除语句位（与 `catch` 一支同口径），补 H14 三个写法为正例语料，再补一条“同一写法放在值位置仍报 `E0345`”的对照反例。

## 7. 修法性质汇总

| 项 | 判定 |
| :-- | :-- |
| `G-41` 唯一入口 `resolveExprType` / `resolveExprTypeFlex` | 根本 |
| `D288` 对侧定向 | 根本 |
| `D295` 崩溃 | 根本（C1 同类崩溃也已收口） |
| F1 / S2（`FlexMask` 来源感知合并） | 根本（两层防线） |
| S1 / S3（壳各臂按合流类型复核） | 根本 |
| R1 | 待修：Q3 失败关闭范围过宽（语句位也报） |

## 8. 结论

**待用户裁定。** `metrics.soundness_defects = 0`；本单自身的健全性问题都已修好并锁住。剩下的 R1 是本单引入的保守误拒，修起来很小，但本单返工已经 4 轮（超过默认上限 3 轮），按 SOP 由用户决定：

- **A：** 登记台账（新 `D` 号，由验收线在收尾时领号登记），本单按已验收收尾，`G-41`、`D288`、`D295` 关闭；R1 留后续单修。
- **B：** 再改一小轮，只修 R1（排除语句位 + 补正反例语料），修完复核后收尾。

## 需留意事项（告知）

1. **R1 是本单引入的保守误拒**（自 Q3 返工 `b13d56a8` 起）：语句位 `if` / `match` 各臂块尾异型被报 `E0345`；仓内无受影响文件（`impact_scan` 预测外 0）。如用户选 A，验收线收尾时领号登记台账。
2. **`D304`、`D305`（Q2 选 A）仍开放**，不计入本单。
3. **门禁覆盖面提醒：** 主控 fuzz、E23、E24 都没覆盖“壳作字段 / 下标目标”与“语句位异型壳”两类写法；本单已用 H10～H14 留出探针与 `E0313-N19`～`N25`、`E0345-N370`～`N383` 语料锁住前者，后者（R1）尚无语料。

## 流程摩擦

无。
