# G-41 字面量自然型统一：独立验收报告（返工复核轮 2）

- **任务：** `T-20261126-g41-literal-natural-type`（批次 `B-20261126-wave1-tail` 第 3 单）
- **验收线：** `claude-acceptance`，2026-11-27
- **验收对象：** `4cca4d69`（相对 merge-base `ec2eff7e` 改动 96 个文件；验收 worktree 起点 `1aae239a` = 待验提交 + 主控登记 fuzz 种子 `311762010`）。本轮相对上一轮待验提交 `77716d88` 的编译器改动是 `02d8fdfa`：`check.ts`、`compat.ts`、`operators.ts`、`synth.ts`，新增语料 `E0312-P10`、`P11`、`P12` 与 `E0339-N191`
- **基线副本：** `/tmp/jenny_orch_export_ZdPQJA`（merge-base `ec2eff7e`，只读）；另导出上一轮待验提交 `77716d88` 做对照（`/tmp` 临时目录，测完已删）
- **上一轮报告：** [`2026-11-27_g41_literal_natural_type_acceptance_rework.md`](./2026-11-27_g41_literal_natural_type_acceptance_rework.md)
- **结论：** **不通过（待用户裁定）**：上一轮的 F1、F2 已修好，但复核轮发现本单还有 **2 处类型健全性缺陷**（S1 首轮已在、首轮验收漏查；S2 由本轮 F1 修法新引入）和 1 处检查器崩溃（C1，首轮已在）。按 SOP §5 第 4 条“复核轮仍有本单健全性缺陷必须红色熔断”和铁律 5“修一处破一处要停”，交用户裁定

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 41 / 41 通过（E16 2449 条 run 2420/2420；E16x 2449 条 × 6 遍差异 0；E19 tsc 0 错误；E23 健全性缺陷 0 / 0；E24 健全性缺陷 0 / 0；E34 2533 单元；E36 7034 单元 0 冲突；E39 73 格不符 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S 52（+1）/ F 22（+1）/ T 7 / R 288（-10）/ W 112（+1）/ K 38 / G 9 |
| `impact_scan` | 可比文件 5727 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `311762010`，退出码 0，健全性缺陷 0（内存）/ 0（类型） |

**门禁全绿但看不到本轮缺陷：** S1、S2 是检查器把类型不符的程序放行，`jrt` 的数值与布尔都用 JavaScript 值表示（`1 == true` 为真，`i64` 与 `f64` 同为 number），运行期不报类型混淆，所以 E23、E24 与 fuzz 都抓不到。

## 2. 合并解冲突清单

本轮没有新的合并。上一轮验收前的合并（Merge commit `267bf30a`，基准 `ec2eff7e`）冲突取舍见[上一轮报告 §2](./2026-11-27_g41_literal_natural_type_acceptance_rework.md)：三个文法生成物按合并后的 `next/00` 重跑 `grammar-sync`；`spec_gap_ledger.md` 保留本单 `G-41` 与基准 `G-42`～`G-44`。

## 3. 用户决策落实

- **Q1（选 A）：** 仍然成立（H01 `drv_a`～`drv_d`、H02 `drv_imp_a` / `drv_imp_b`、H05 `ovf_m` 两种排列都按窄类型溢出）。
- **Q2（选 A）：** `D304`、`D305` 已于上一轮登记，本轮复跑探针 H08、H09，在待验提交与基线上结果相同，**仍开放**，不计入本单。

## 4. 上一轮必改项核对

| 项 | 核对 |
| :-- | :-- |
| F1（整浮混合顺序相关） | **已修**：留出探针 H06 共 12 个单函数文件全部零诊断、运行通过，`*_l` 与 `*_r` 结论一致；成对语料 `E0312-P10`、`E0312-P11` |
| F2（`argLitOnly` 分轮漏测） | **已补**：`E0312-P12`；验收线撤回分轮后 `E0312-P12` 转红（多 `E0345`），与实施方 `F2-M1` 一致 |
| 撤回变异复核 | 验收线另撤回 `compat.ts` `joinLitFallbackTy` 的 `i64 + f64 → f64` 规则：`E0312-P10`、`E0312-P11` 转红，`E0339-N191` 抛 `TyCoverageError`，与实施方 `F1-M1` 一致 |
| 实施方自报数字 | E16 2449 / 2420、E28 3340 格、E34 2533、E36 7034 单元 622,577 次求值、E39 73，与主控事实块一致 |

## 5. 新发现（本单引入）

### S1（类型健全性，首轮即有，首轮验收漏查）：比较操作数里的 `if` 壳，不同族字面量臂不校验

- **现象（探针 H10，每个文件单独一个函数）：**

  | 写法 | 待验提交 | 上一轮 `77716d88` | 基线 `ec2eff7e` |
  | :-- | :-- | :-- | :-- |
  | `(if c { 1 } else { true }) == true` | 零诊断 | 零诊断 | `E0345` |
  | `(if c { true } else { 1 }) == true` | 零诊断 | 零诊断 | `E0345` |
  | `b == (if c { 1 } else { true })`（`b: bool`） | 零诊断 | 零诊断 | `E0345` |
  | `(if c { 1 } else { "s" }) == "s"` | 零诊断 | 零诊断 | `E0345` |
  | `(if c { 2 } else { false }) != false` | 零诊断 | 未测 | `E0345` |

  同一个 `if` 放在别处仍报 `E0345`：`val v: bool = if c { 1 } else { true }`、`g(if c { 1 } else { true })`、`return if c { 1 } else { true }`（返回 `i64`）、`(if c { 1 } else { true }) == 1`。
- **后果：** 检查器把整数值当作 `bool` / `str` 参与比较。`jrt` 用 JavaScript 宽松相等执行：`a3(true)` 得 `1 == true` 为真（断言 `!a3(true)` 失败），`(if c { 2 } else { false }) != false` 得真。真实后端里这类比较没有定义好的语义。违反 core/01 §1.1 第 2 条“分支合流取各已定型分支的最小公共无损拓宽类型……不存在公共拓宽类型报 `E0345`”与 §1.4 第 3 条“`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点”。
- **初判根因：** 比较操作数经 `check.ts` `resolveBinaryOperands` 把对侧类型作为 `hint` 交给 `if` 壳，`resolveExprType` 的壳分支（Pass 1）按 `hint` 定出 `bool` 后，把无约束字面量臂延后；回填时字面量臂按 `bool` 解不出类型，但这一步没有按 `literalFamily` 做族兼容判定报 `E0345`（`synthShell` 有这段判定，这条路径没有）。

### S2（类型健全性，本轮 F1 修法引入）：元组容器的兜底合并把已定型 `i64` 分量并成 `f64`

- **现象（探针 H11）：**

  | 写法（`x: i64`） | 待验提交 | 上一轮 `77716d88` | 基线 |
  | :-- | :-- | :-- | :-- |
  | `fn s2a(x: i64) -> f64 { return [(x, 1), (2.5, 2)][0].p0 }` | 零诊断 | `E0348` | `E0313` |
  | `fn s2b(c: bool, x: i64) -> f64 { return (if c { (x, 1) } else { (2.5, 2) }).p0 }` | 零诊断 | `E0348` | `E0313` |
  | `[(x, 1), (2.5, 2)][0].p0 > 1.0` | 零诊断 | `E0348` | `E0313` / `E0312` |

  对照：标量写法 `[x, 2.5][0]`、`if c { x } else { 2.5 }` 与 `return x`（`i64` 进 `f64`）都报 `E0345`；泛型实参 `id2((x, 1), (2.5, 2))` 报 `E0345`。
- **后果：** `i64` 变量的值没有显式 `.as<f64>()` 就进了 `f64` 位置。`t9(9007199254740993)` 在 `jrt` 里静默得到 `9007199254740992.0`，丢精度不报错。违反 core/01 §1 转换铁律（`i64` → `f64` 不是无损拓宽，必须显式）。
- **根因：** 本轮新增的 `compat.ts` `joinLitFallbackTy` 只看合并双方的**类型名**：只要一侧是 `i64`、另一侧是 `f64` 就并成 `f64`，分不出这个 `i64` 是无约束整数字面量的自然型，还是已定型变量的真实类型。`resolveExprType` 的元组在兜底时整体返回 `(i64, i64)`（`x` 的真实类型与 `1` 的自然型混在一起），再经数组 Pass 2 / 壳 Pass 2 用 `joinLitFallbackTy` 与 `(f64, i64)` 合并，`x` 被一起并成 `f64`。函数注释写的是“无约束整数字面量自然型 `i64` 与无约束浮点字面量自然型 `f64` 混合时”，但实现没有这条来源信息。

### C1（检查器崩溃，首轮即有，首轮验收漏查）：不同族字面量混在数组字面量里比较

- **现象（探针 H12）：** `[1, true] == [1, true]`、`[(1, 2.5), (true, 1)] == [(1, 2.5), (true, 1)]`，`check` 抛内部错误“覆盖不变式不成立——decl_check 未报错，但 2 个值位置的表达式没有类型”（`TyCoverageError`）。上一轮 `77716d88` 同样崩溃；基线分别报 `E0345`、`E0313`。
- **性质：** 失败关闭（不放行），不是健全性缺陷，但本单关闭的 `D295` 正是“无约束字面量比较时 `check` 崩溃”这一类，并新增了同类崩溃。根因与 S1 相近：数组兜底合并（`joinLitFallbackTy` 返回 null）后整体返回 null，比较两侧没有任何一处报诊断或提交类型。

## 6. 五维留出探针（全量复跑）

脚本：[`run_probes.sh`](./2026-11-27_g41_literal_natural_type_acceptance_probes/run_probes.sh)（本轮把 H10～H12 追加进上一轮同一目录）。实测（2026-11-27，待验提交 / 基线 `ec2eff7e`）：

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
| H10 | s1a | check-failed | pass | check-failed | ❌ |
| H10 | s1b | check-failed | pass | check-failed | ❌ |
| H10 | s1c | check-failed | pass | check-failed | ❌ |
| H10 | s1d | check-failed | pass | check-failed | ❌ |
| H10 | s1e | check-failed | pass | check-failed | ❌ |
| H11 | s2a | check-failed | pass | check-failed | ❌ |
| H11 | s2b | check-failed | pass | check-failed | ❌ |
| H11 | s2c | check-failed | pass | check-failed | ❌ |

反例诊断码（待验 / 基线）：
- H01n_local_neg.jn 待验：E0312×6 E0313×2 E0339×1   基线：E0312×2 E0313×2 E0339×1 E0345×1 
- H03n_pkg_neg/case.jn 待验：E0313×4 E0345×2   基线：E0313×4 E0345×2 
- H05n_paired_neg/case.jn 待验：E0312×2 E0313×1   基线：E0313×1 
- H10_shell_arm_family/s1a.jn 待验：  基线：E0345×1 
- H11_tuple_i64_to_f64/s2a.jn 待验：  基线：E0313×1 
- H12_mixed_family_array_crash/c1a.jn 待验：内部错误×2   基线：E0345×2 
- H12_mixed_family_array_crash/c1b.jn 待验：内部错误×2   基线：E0313×2

- H01～H05（五个维度）与 H06、H07 全部符合期望。
- H08、H09 为既有 `D304`、`D305`，仍开放。
- H10、H11 的“待验”一栏为 `pass`，意思是检查器放行、运行没报错，正是缺陷所在；期望是 `check` 报 `E0345`。
- H12 两个文件在待验提交上报内部错误。

## 7. 修法性质

| 项 | 判定 | 依据 |
| :-- | :-- | :-- |
| 上一轮 F1（顺序无关） | 方向对，但修法有缺陷 | 收集候选后统一合并、不再先锁左侧，解决了顺序依赖；但合并函数 `joinLitFallbackTy` 按类型名判断，不知道类型来自字面量自然型还是已定型值，带出 S2。这是“修一处破一处”（铁律 5） |
| 上一轮 F2 | 根本（测试锁） | `E0312-P12` 锁住，撤回即红 |
| `G-41` 唯一入口 / `D288` / `D295` 主体 | 结构仍判为根本 | 但 S1（壳回填缺族校验）、C1（异族数组兜底返回 null 后无人报错）说明唯一入口在“兜底失败”这条分支上的失败关闭没做全 |

## 8. 结论与建议

**不通过（待用户裁定）。** `metrics.soundness_defects = 2`（S1、S2，均为本单引入；C1 为崩溃，失败关闭，不计入）。这是复核轮，且 S2 是上一轮修法新带出的问题，按 SOP 与铁律 5 不能自动再返工，交用户决定下一步。

建议的修复方向（供实施线参考，最终以用户裁定为准）：

1. **S2：** 让字面量兜底合并带上“来源”。一种做法是：只有对应分量在源码里是无约束字面量（`literalOnly`）时，才允许 `i64 + f64 → f64` 的特殊合并；已定型分量只走 `joinCompatTy`（常规无损拓宽）。按表达式结构递归，而不是只看类型。
2. **S1：** `resolveExprType` 壳分支回填延后的字面量臂时，按 `literalFamily` 与合流类型做族兼容判定，不兼容就让整个壳定型失败，由比较路径报 `E0345`（与 `synthShell` 现有判定同口径）。
3. **C1：** 兜底合并失败（返回 null）时，比较路径须报诊断（`E0345` 或 `E0312`），不能两侧都不提交类型。
4. 把 H10～H12 改写为成对反例语料（期望 `E0345` / `E0313`，无内部错误），并补“已定型 `i64` 分量 + 浮点字面量分量”的元组 / 数组 / `if` 反例。
5. 动手前先在任务日志写一页结构说明：兜底合并的输入、来源判定、失败时由谁报错；交验收线核对后再编码。

## 需留意事项（告知）

1. **门禁覆盖面提醒：** `jrt` 的数值与布尔都用 JavaScript 值表示，检查器把类型不符的程序放行时（如整数当 `bool` 比较、`i64` 静默当 `f64`），E23 / E24 / fuzz 都看不出来；这一类只能靠留出探针与反例语料锁。
2. **`D304`、`D305`（Q2 选 A，上一轮登记）仍开放**，本轮复跑结果不变，不计入本单。
3. **首轮验收漏查：** S1、C1 在上一轮待验提交 `77716d88` 上已存在，上一轮验收的对抗探针集中在整浮混合顺序与泛型实参，没有覆盖“不同族字面量混在壳 / 数组里”这一维；本轮已补进 H10、H12。

## 流程摩擦

无。
