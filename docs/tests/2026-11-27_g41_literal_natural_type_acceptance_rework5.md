# G-41 字面量自然型统一：独立验收报告（返工复核轮 5，收尾）

- **任务：** `T-20261126-g41-literal-natural-type`（批次 `B-20261126-wave1-tail` 第 3 单）
- **验收线：** `claude-acceptance`，2026-11-27
- **验收对象：** `ba85bf72`（相对 merge-base `827ffb44` 改动 144 个文件；验收 worktree 起点 `f9fc15d1` = 待验提交 + 主控登记 fuzz 种子 `311762013`）。相对上一轮待验提交 `a02ba412`，**编译器、语料、库、规范零改动**，只有决策单 Q5、编排记录与上一轮验收探针
- **基线副本：** `/tmp/jenny_orch_export_SEscI3`（merge-base `827ffb44`，只读）
- **前序报告：** [首轮](./2026-11-27_g41_literal_natural_type_acceptance_rework.md)、[复核轮 2](./2026-11-27_g41_literal_natural_type_acceptance_rework2.md)、[复核轮 3](./2026-11-27_g41_literal_natural_type_acceptance_rework3.md)、[复核轮 4](./2026-11-27_g41_literal_natural_type_acceptance_rework4.md)
- **结论：** **已验收**（带告知）。用户决策 `Q5` 选 A（“全部健全性问题已清零，R1 为 0 命中边缘误拒，登记台账后立即收口”）：R1 已登记为 **`D306`**，本单按已验收收尾，关闭 `G-41`、`D288`、`D295`

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 41 / 41 通过（E16 2510 条 run 2481/2481；E16x 2510 条 × 6 遍差异 0；E19 tsc 0 错误；E20 101 passed；E23 健全性缺陷 0 / 0；E24 健全性缺陷 0 / 0；E34 2594 单元；E36 7095 单元 0 冲突；E39 73 格不符 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S 52（+1）/ F 22（+1）/ T 7 / R 287（-10）/ W 112（+1）/ K 38 / G 9 |
| `impact_scan` | 可比文件 5817 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `311762013`，退出码 0，健全性缺陷 0（内存）/ 0（类型） |

## 2. 合并解冲突清单

本轮没有新的合并，待验提交里的基准合并就是 Merge commit `0283d1a7`（基准 `827ffb44`）。合并后跑了四个 `*-check`（全部一致）、compiler `tsc`（0 错误）、`exec_tests`（101 passed）和默认档 `regress`（41 / 41）。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/tests/runtime/exec_tests.ts` | 双方在文件末尾同一位置各新增一个测试：本单的“G-41 约束优先于自然型（Q1 补充 #2）”，基准的“D289 + D291 闭包调用代码生成” | 代码冲突，保留双方语义：两个测试都保留（本单在前、基准在后），补回本单测试的结尾 |
| `docs/ledger/compiler.md` | ① 总览表相邻两行：本单把 `D288` 改为“待验收”，基准把 `D289` 改为“已验收”；② 总览表与详情卡片末尾：基准新增 `D299`～`D303`，本单新增 `D304`、`D305` | 台账只追加：`D288` 用本单短状态、`D289` 用基准短状态；`D299`～`D305` 七条总览行与详情卡片全部保留并按编号排序；编号均为领号所得，没有撞号；卡片正文与状态轨迹均未删改 |

## 3. 用户决策落实

| 决策 | 选择 | 落实 |
| :-- | :-- | :-- |
| Q1 | A：按规范收口，`if c { 1 } else { x }`、方法泛型等改取已定型对侧类型 | 成立：H01 `drv_a`～`drv_d`、H02 `drv_imp_a` / `drv_imp_b`、H05 `ovf_m` 两种排列都按窄类型溢出 |
| Q2 | A：fuzz 种子 `311762008` 的 2 处缺陷属基线既有，另登台账 | `D304`、`D305` 已登记（首轮），本轮复跑 H08、H09 仍复现，**仍开放**，不计入本单 |
| Q3 | A：返工修 S1、S2、C1，先写结构说明 | 成立：H10、H11、H12 全部被拒 |
| Q4 | A：按固定方向修 S3（壳合流后各臂按合流类型检查） | 成立：H13 七个写法全部被拒；上一轮已核对撤回变异转红 |
| Q5 | A：R1 登记台账后本单收尾 | 已登记 **`D306`**（`compiler.md` 总览行与详情卡片，状态“开放”）；本单收尾 |

## 4. 留出探针（全量复跑）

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

- 五个维度（H01～H05）与对抗探针 H06、H07、H10～H13 全部符合期望。
- H08、H09 是既有 `D304`、`D305`（Q2 选 A），仍开放。
- H14 是 R1，已按 Q5 选 A 登记为 `D306`，留后续单修。

## 5. 修法性质汇总（逐项独立判定）

| 项 | 判定 | 规则唯一定义处 |
| :-- | :-- | :-- |
| `G-41` 无约束数值字面量取自然型 | **根本** | `verify/decl_check/synth.ts` `resolveExprTypeFlex`（`resolveExprType` 为薄包装），删去 11 处分散默认、`literalNaturalType` 与 `resolveCmpTupleOperand` |
| 整浮混合顺序无关（F1）与已定型分量不被并成 `f64`（S2） | **根本** | `verify/decl_check/compat.ts` `joinFlexFallbackTy`（来源感知合并，两层防线） |
| 泛型实参兜底分轮（F2） | **根本** | `operators.ts` `instantiateSig` 第 3b 步，语料 `E0312-P12` 锁住 |
| 壳与容器字面量臂按合流类型复核（S1、S3、C1） | **根本** | `check.ts` `checkShellRules` / `checkLitContainer`，语料 `E0345-N370`～`N383`、`E0313-N19`～`N25` 锁住 |
| `D288` 对侧定向 | **根本** | 同 `resolveExprTypeFlex` 的数组 / 元组分支 |
| `D295` 崩溃 | **根本** | 同上；`match` / `for` / 下标 / 比较全部经唯一入口定型或报 `E0312` / `E0345` |
| 规范同批修订 | 与目标规则一致 | core/01 §1.1、§1.4 第 3 条；next/00 §2.1 规则二；next/08 `E0312`；surface/01、surface/02 |

没有新增 `TEMP(Txx)` 临时措施，没有平行状态表（E37 15 / 15）。

## 6. 台账收尾（本轮验收线写入）

- `compiler.md`：`D288`、`D295` 总览状态改为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-11-27_g41_literal_natural_type_acceptance_rework5.md）**”。
- `spec_gap_ledger.md`：`G-41` 状态列末尾追加同一句。
- `compiler.md`：新增 **`D306`**（`node tools/ledger_seq.ts alloc D 1` 领号）：语句位 `if` / `match` 各臂块尾异型误报 `E0345`，🟡 Minor，开放。
- 本单没有落地的提案，不改提案状态。

## 7. 结论

**已验收。** 本单健全性缺陷 0；交接单 §2 目标规则 1～7 均成立，`G-41`、`D288`、`D295` 关闭。按用户 `Q5` 裁定，剩余保守误拒 R1 以 `D306` 留后续单修。

## 需留意事项（告知）

1. **新登记 `D306`（🟡 Minor，开放）：** `G-41` 返工 Q3 引入的保守误拒，语句位（值被丢弃）的 `if` / `match` 各臂块尾类型不同时报 `E0345`；next/00 §3.2 无此限制，基线零诊断，仓内无受影响文件（`impact_scan` 预测外 0）。修法：`checkShellRules` 的无期望位合流失败关闭排除语句位，并补正反例语料。
2. **`D304`、`D305`（🔴 Major，开放）：** Q2 选 A 的两处基线既有内存健全性缺陷，仍复现，待后续单修。
3. **行为变化（Q1 选 A 已知）：** 今天按 `i64` 算的 `if c { 1 } else { x }`、`[1, x]`、方法泛型 `s.mx(1, x)` 等改按 `x` 的窄类型算，可能从正常结束变成 `INTEGER_OVERFLOW`；`impact_scan` 只比诊断，看不到这类变化。
4. **门禁覆盖面提醒：** 主控 fuzz、E23、E24 的种子语料都不含“已定型容器与字面量容器同处一个壳、壳再作字段 / 下标目标”等写法，且 `jrt` 用 JavaScript 值表示数值与布尔，部分类型放行在运行期看不出；本单已用语料 `E0313-N19`～`N25`、`E0345-N370`～`N383`、`E0312-P5`～`P12` 与留出探针 H01～H14 锁住。

## 流程摩擦

无。
