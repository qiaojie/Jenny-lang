# G-41 字面量自然型统一：独立验收报告（返工复核轮 3）

- **任务：** `T-20261126-g41-literal-natural-type`（批次 `B-20261126-wave1-tail` 第 3 单）
- **验收线：** `claude-acceptance`，2026-11-27
- **验收对象：** `0283d1a7`（本单分支合并最新基准 `827ffb44` 后的 Merge commit，相对 merge-base `827ffb44` 改动 120 个文件；验收 worktree 起点 `ed7b41e8` = 待验提交 + 主控登记 fuzz 种子 `311762011`）。本轮相对上一轮待验提交 `4cca4d69` 的编译器改动是 `b13d56a8`（来源感知兜底格 `FlexMask`，收口壳与容器的失败关闭），新增语料 `E0345-N370`～`N381`
- **基线副本：** `/tmp/jenny_orch_export_ud0Tyn`（merge-base `827ffb44`，只读）；另导出上一轮待验提交 `4cca4d69` 做对照（`/tmp` 临时目录，测完已删）
- **前序报告：** [首轮](./2026-11-27_g41_literal_natural_type_acceptance_rework.md)、[复核轮 2](./2026-11-27_g41_literal_natural_type_acceptance_rework2.md)
- **结论：** **不通过（待用户裁定）**。复核轮 2 的 S1、S2、C1 都已修好，但新发现同一类问题的另一条路径 **S3（类型健全性）**：`if` / `match` 一臂是已定型容器、另一臂是字面量容器，整个壳作字段访问或下标的目标时，字面量臂的分量不按合流类型校验。`jrt` 已能实测到 `illtyped`（整数被当作 `bool`）。复核轮仍有本单健全性缺陷，且与 S1 同属“壳里延后定型的字面量臂没有按合流类型复核”，按 SOP §5 第 4 条与铁律 5 交用户裁定

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 41 / 41 通过（E16 2500 条 run 2471/2471；E16x 2500 条 × 6 遍差异 0；E19 tsc 0 错误；E20 101 passed；E23 健全性缺陷 0 / 0；E24 健全性缺陷 0 / 0；E34 2584 单元；E36 7085 单元 0 冲突；E39 73 格不符 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S 52（+1）/ F 22（+1）/ T 7 / R 287（-10）/ W 112（+1）/ K 38 / G 9 |
| `impact_scan` | 可比文件 5817 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `311762011`，退出码 0，健全性缺陷 0（内存）/ 0（类型） |

实施方自报 `regress` 41 / 41、E16 2461 条 run 2432/2432，是在合并基准**之前**的提交上测的；主控在合并后的提交上测得 2500 / 2471，差额来自基准新增语料，两者不矛盾。

## 2. 合并解冲突清单

本轮验收前，验收线把最新基准 `origin/develop`（`827ffb44`）以**唯一一笔** Merge commit `0283d1a7` 合进任务分支。合并后跑了四个 `*-check`（全部一致）、compiler `tsc`（0 错误）、`exec_tests`（101 passed）和默认档 `regress`（41 / 41）。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/tests/runtime/exec_tests.ts` | 双方在文件末尾同一位置各新增一个测试：本单的“G-41 约束优先于自然型（Q1 补充 #2）”，基准的“D289 + D291 闭包调用代码生成” | 代码冲突，保留双方语义：两个测试都保留（本单在前、基准在后），补回本单测试的结尾；合并后 `exec_tests` 101 passed |
| `docs/ledger/compiler.md` | ① 总览表相邻两行：本单把 `D288` 改为“待验收”，基准把 `D289` 改为“已验收”；② 总览表与详情卡片末尾：基准新增 `D299`～`D303`，本单新增 `D304`、`D305` | 台账只追加：`D288` 用本单短状态、`D289` 用基准短状态；`D299`～`D305` 七条总览行与详情卡片全部保留并按编号排序；编号均为领号所得，没有撞号；核对两侧对既有内容只改了总览短状态，卡片正文与状态轨迹均未删改 |

## 3. 用户决策落实

- **Q1（选 A）：** 仍然成立（H01 `drv_a`～`drv_d`、H02 `drv_imp_a` / `drv_imp_b`、H05 `ovf_m` 按窄类型溢出）。
- **Q2（选 A）：** `D304`、`D305` 仍开放。H08、H09 在待验提交与新基准上结果相同，不计入本单。
- **Q3（选 A：退回实施线修 S1、S2、C1，先写结构说明）：** 实施方在任务日志 §6.1 写了一页结构说明（`resolveExprTypeFlex` 一次遍历同时产出类型与来源掩码 `FlexMask`；`joinFlexFallbackTy` 只允许整数字面量适配任意数值、浮点字面量只适配浮点，已定型分量只走常规无损拓宽；壳与容器的失败由 `checkShellRules` / `checkLitContainer` 报 `E0345`）。S1、S2、C1 的探针 H10、H11、H12 在待验提交上全部按期望被拒（见 §5）。

## 4. 本轮修法核对

| 项 | 核对 |
| :-- | :-- |
| S2（已定型 `i64` 分量被并成 `f64`） | **已修**：H11 三个文件均报 `E0345`。验收线撤回 `joinFlexFallbackTy` 中“浮点字面量只适配浮点”这一层（改成也接受已定型整数并成 `f64`）后，H11 仍报 `E0345`，`E0345` / `E0312` / `E0313` 语料 500 条全绿，与实施方所说“两层防线，撤一层仍拦住”（`Q3-M3`）一致 |
| S1（比较操作数里的壳，不同族字面量臂） | **已修**：H10 五个文件均报 `E0345`；另测 `match` 壳、元组 / 数组里包壳、`&&`、`!`、泛型实参里的壳，均报 `E0345` |
| C1（异族字面量数组比较崩溃） | **已修**：H12 两个文件均报 `E0345`，无内部错误 |
| 上一轮 F1、F2 | 仍成立（H06 十二对、H07 两序全部通过） |
| 其余实施方撤回变异 `Q3-M1`～`Q3-M6` | 验收线只复跑了上面一刀，其余未逐一复跑 |

## 5. 留出探针（全量复跑，本轮追加 H13）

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
| H13 | drv | check-failed | pass | check-failed | ❌ |
| H13 | drv | check-failed | illtyped | check-failed | ❌ |
| H13 | drv | check-failed | fault:INTEGER_OVERFLOW | check-failed | ❌ |

反例诊断码（待验 / 基线）：
- H01n_local_neg.jn 待验：E0312×6 E0313×2 E0339×1   基线：E0312×2 E0313×2 E0339×1 E0345×1 
- H03n_pkg_neg/case.jn 待验：E0313×4 E0345×2   基线：E0313×4 E0345×2 
- H05n_paired_neg/case.jn 待验：E0312×2 E0313×1   基线：E0313×1 
- H10_shell_arm_family/s1a.jn 待验：E0345×1   基线：E0345×1 
- H11_tuple_i64_to_f64/s2a.jn 待验：E0345×1   基线：E0313×1 
- H12_mixed_family_array_crash/c1a.jn 待验：E0345×2   基线：E0345×2 
- H12_mixed_family_array_crash/c1b.jn 待验：E0345×2   基线：E0313×2 
- H13_shell_container_arm/s3a_tuple_float_into_i64.jn 待验：  基线：E0313×1 E0345×1 
- H13_shell_container_arm/s3b_tuple_int_into_bool.jn 待验：  基线：E0345×1 
- H13_shell_container_arm/s3c_array_300_into_u8.jn 待验：  基线：E0345×1 
- H13_shell_container_arm/s3d_tuple_300_into_u8.jn 待验：  基线：E0345×1 
- H13_shell_container_arm/s3e_match_float_into_i64.jn 待验：  基线：E0313×1 
- H13_shell_container_arm/s3f_reversed_arms.jn 待验：  基线：E0313×1 E0345×1 
- H13_shell_container_arm/s3g_array_float_into_i64.jn 待验：  基线：E0313×1 E0345×1

- 五个维度（H01～H05）与 H06、H07、H10、H11、H12 全部符合期望。
- H08、H09 为既有 `D304`、`D305`，仍开放。
- H13 是本轮新缺陷 S3，见 §6。三个运行行的“待验”一栏：`pass` 表示一个 `i64` 变量在运行时严格落在 2 和 3 之间；`illtyped` 是 `jrt` 报类型混淆；`INTEGER_OVERFLOW` 是本该编译期 `E0313` 的越界字面量到运行期才出故障。H13 其余 4 个文件只看诊断码，应非空，实测为空。

## 6. 新发现：S3（类型健全性，本单引入，至少自上一轮 `4cca4d69` 起已存在）

- **现象（探针 H13，每个文件单独一个函数）：** `if` / `match` 一臂是已定型的元组 / 数组，另一臂是字面量元组 / 数组，整个壳作 `.p0` / `.p1` / `[0]` 的目标：

  | 写法 | 待验提交 | 上一轮 `4cca4d69` | 基线 `827ffb44` |
  | :-- | :-- | :-- | :-- |
  | `(if c { t } else { (2.5, 2) }).p0`，`t: (i64, i64)`，返回 `i64` | 零诊断 | 零诊断 | `E0313` + `E0345` |
  | `(if c { t } else { (1, 2) }).p1`，`t: (i64, bool)`，返回 `bool` | 零诊断 | 未测 | `E0345` |
  | `(if c { a } else { [300, 2] })[0]`，`a: [2]u8` | 零诊断 | 未测 | `E0345` |
  | `(if c { t } else { (300, 2) }).p0 == 1`，`t: (u8, u8)` | 零诊断 | 未测 | `E0345` |
  | `match` 版、两臂对调版、数组 `[2.5, 2]` 版 | 零诊断 | `[2.5, 2]` 版零诊断 | `E0313` |

  同一个壳只要有期望类型就会报错：`val u: (i64, i64) = if c { t } else { (2.5, 2) }`、`return if c { t } else { (2.5, 2) }`（返回 `(i64, i64)`）、`(if c { t } else { (2.5, 2) }) == t` 都报 `E0313`；数组字面量 `[t, (2.5, 2)]` 也报 `E0313`。
- **后果（`jrt` 实测）：** `s3b` 的 `drv` 报 **`illtyped`**“int 不能定型为 bool”，即检查器放行了一个把整数当 `bool` 返回的程序；`s3a` 的 `drv` 断言 `r > 2 && r < 3`（`r: i64`）**通过**，即 `i64` 变量里装着 `2.5`；`s3c` 的 `drv` 运行期 `INTEGER_OVERFLOW`“300 超出 u8”，本该是编译期 `E0313`。违反 core/01 §1.1 第 2 条（分支合流）、第 ③ 条（对侧定向，越界报 `E0313`）、§1.4 第 3 条（字面量兼容）与第 4 条（浮点字面量只能定型为浮点）。
- **为什么门禁看不到：** 主控 fuzz 与 E23 / E24 的种子语料里没有“已定型容器与字面量容器同处一个壳、壳再作字段 / 下标目标”的写法；`s3b` 一类一旦被执行，`jrt` 能报 `illtyped`。
- **初判根因：** 壳作字段访问 / 下标目标时没有期望类型。合流类型由已定型臂给出（如 `(i64, bool)`），字面量臂被延后；之后回填只做了“整臂族兼容”判断（S1 的修法），没有把字面量容器臂按合流类型逐分量复核（范围、族、浮点进整数），也没有把合流类型作为期望类型交给 `checkRules` 去检查这一臂。这与 S1 的根因相同（壳里延后定型的字面量臂没有按合流类型做完整复核），S1 只修了标量臂和比较操作数路径，容器臂与字段 / 下标目标路径漏了。
- **建议修法：** 壳定出合流类型后，不论壳处在什么位置（有无期望类型），每一臂都要按这个合流类型做完整的 `checkRules`（等同于“以合流类型为期望类型检查各臂”），由已有的 `E0313` / `E0345` 逻辑递归处理元组与数组分量；不要在回填处另写一套族判断。补 H13 七个写法为成对反例语料，另补“同一写法加类型标注后被接受 / 拒绝”的对照正例。

## 7. 修法性质

| 项 | 判定 | 依据 |
| :-- | :-- | :-- |
| S2 修法（`FlexMask` 来源感知合并） | **根本** | 类型与来源在 `resolveExprTypeFlex` 一次遍历里同步产出，`resolveExprType` 退化为薄包装；没有平行状态表、没有新增 AST 字段、没有 `TEMP`；撤一层仍有第二层拦住 |
| S1 / C1 修法（`checkShellRules` / `checkLitContainer` 失败关闭） | **不完整** | 标量臂与比较操作数路径已收口，但“壳作字段 / 下标目标、容器字面量臂”这条路径仍放行（S3），属同一根因未修全 |
| `G-41` 唯一入口 / `D288` / `D295` 主体 | 结构仍判为根本 | 五个维度留出探针全部通过；问题集中在壳臂复核这一环 |

## 8. 结论

**不通过（待用户裁定）。** `metrics.soundness_defects = 1`（S3，本单引入，`jrt` 实测 `illtyped`）。这是第 3 个复核轮，S3 与上一轮的 S1 同根因（壳里延后定型的字面量臂没有按合流类型完整复核），属铁律 5“同类问题连续复发”；按 SOP 不能自动再返工，交用户决定。

## 需留意事项（告知）

1. **门禁覆盖面提醒：** 主控 fuzz、E23、E24 都没覆盖“已定型容器与字面量容器同处一个壳、壳再作字段 / 下标目标”；这类缺陷目前只有留出探针 H13 能抓到，修好后须改写为成对语料锁住。
2. **`D304`、`D305`（Q2 选 A）仍开放**，本轮复跑结果不变，不计入本单。
3. **复核轮 2 的探针漏查：** 上一轮 H10 只覆盖了标量字面量臂，没有覆盖容器字面量臂与字段 / 下标目标位置；S3 在上一轮待验提交 `4cca4d69` 上已经存在（`(2.5, 2)` 进 `(i64, i64)` 与 `[2.5, 2]` 进 `[2]i64` 两个写法实测零诊断）。

## 流程摩擦

无。
