# G-41 字面量自然型统一：独立验收报告（返工复核轮）

- **任务：** `T-20261126-g41-literal-natural-type`（批次 `B-20261126-wave1-tail` 第 3 单）
- **验收线：** `claude-acceptance`，2026-11-27
- **验收对象：** `77716d88`（相对 merge-base `ec2eff7e` 改动 57 个文件；验收 worktree 起点 `b633b7c3` = 待验提交 + 主控登记 fuzz 种子 `311762009`）
- **基线副本：** `/tmp/jenny_orch_export_pnNv3C`（merge-base `ec2eff7e`，只读）
- **本轮背景：** 上一轮因主控 fuzz 种子 `311762008` 报 2 处内存健全性缺陷退回；实施线定位为基线既有，用户决策 `Q2` 选 A（另登台账分单修复，本单直接进验收）。编译器代码自上一轮起**没有改动**，所以本轮是本单第一次完整的独立验收。
- **结论：** **退回返工**（无健全性缺陷；发现 1 处本单引入的顺序相关定型缺陷 F1 和 1 处漏测 F2，均为根因清晰的范围内局部问题）

## 1. 门禁实测（主控在导出副本上确定性实测，本报告直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 41 / 41 通过（E16 2445 条 run 2416/2416；E16x 2445 条 × 6 遍差异 0；E19 tsc 0 错误；E23 健全性缺陷 0 / 0；E24 健全性缺陷 0 / 0；E39 73 格不符 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S 52（+1）/ F 22（+1）/ T 7 / R 288（-10）/ W 112（+1）/ K 38 / G 9 |
| `impact_scan` | 可比文件 5727 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `311762009`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

验收线另在 `/tmp` 临时副本（未变异状态）上补测：`soundness_matrix.ts` 输出 **E28 类型矩阵 3340 组合，异常 0**，与实施方自报的 3340 格一致（主控事实块里 E28 一栏只截到“r14/Z7 parse”）。

## 2. 合并解冲突清单

本轮验收前，验收线把最新基准 `origin/develop`（`ec2eff7e`）以**唯一一笔** Merge commit `267bf30a` 合进任务分支。合并后跑了四个 `*-check`（全部一致）、compiler `tsc`（0 错误）和默认档 `regress`（41 / 41）。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/GRAMMAR_CHECKLIST.md` | 生成物；双方都改了 `next/00`（本单改 §2.1 规则二，基准改了别处），只有真值源哈希行冲突 | 生成物禁止手改：先取基准版清掉冲突标记，再按合并后的 `next/00` 重跑 `grammar-sync` 重新生成（新哈希 `a6fad5755d62`），`grammar-check` 零漂移 |
| `compiler/src/grammar/jenny_grammar.spec.ts` | 同上（生成物，哈希行） | 同上，由 `grammar-sync` 重新生成 |
| `compiler/src/syntax/index.gen.ts` | 同上（生成物，哈希行） | 同上，由 `grammar-sync` 重新生成 |
| `docs/ledger/spec_gap_ledger.md` | 双方都改了总览表末尾：本单在 `G-41` 行追加“已落地，待独立验收”；基准在 `G-42` 行追加“已验收”，并新增 `G-43`、`G-44` | 两边都保留：`G-41` 用本单版本，`G-42` 用基准版本，`G-43`、`G-44` 原样保留；没有撞号，也没有改写任何既有内容 |

## 3. 用户决策落实核对

- **Q1（选 A：按规范收口，接受 `if c { 1 } else { x }`、方法泛型等位置从 `i64` 改取已定型对侧类型）：** 已落实。留出探针 H01 `drv_c` / `drv_d`（`if` 两种臂序）、H01 `drv_a` / `drv_b`（`[1, x]` / `[x, 1]`）、H02 `drv_imp_a` / `drv_imp_b`、H05 `ovf_m`（配对方法泛型）在 `x: i32` / `u8` 时都按窄类型算，运行报 `INTEGER_OVERFLOW`，两种排列结论一致。
- **Q2（选 A：fuzz 种子 `311762008` 报出的 2 处缺陷属基线既有，另登台账分单修复）：** 验收线在待验提交与基线副本上复跑最小化程序，结果完全相同（探针 H08、H09），确认与本单无关。已用 `node tools/ledger_seq.ts alloc D 2` 领号，在 `compiler.md` 新登记 **`D304`**（`arena` 守卫值重绑定后被重复析构 `DOUBLE_DROP`）和 **`D305`**（函数值表达式被调 `a[0]()` 不查实参个数，运行期 `READ_UNINIT`）。两条不计入本单 `soundness_defects`。本轮主控新种子 `311762009` 为 0 / 0。

## 4. 实施方自报数字核对

| 自报项 | 核对 |
| :-- | :-- |
| `regress` 41 / 41、`--catalog` 一致、E16 2416/2416、E39 73 格 | 与主控事实块一致 |
| E28 3340 格（+18 格 `CMP/lit_*`）0 异常 | 验收线在临时副本实测一致 |
| `patch_census` S 52（+1）/ F 22（+1）/ T 7 / R 288（-10）/ W 112（+1）/ K 38 / G 9 | 与主控事实块逐列一致 |
| `impact_scan` 预测外 0（newAccept 10 / otherChange 38） | 主控实测预测外 0，一致 |
| 实施期 fuzz 种子 `311762007` 0 / 0 | 已登记进批次 `fuzz_seeds.json`；主控本轮新种子 `311762009` 0 / 0 |
| 台账 `D288`、`D295`、`G-41` | 只在状态轨迹末尾追加，总览短状态改为“待验收”，没有改写既有内容 |

## 5. 撤回变异（`/tmp` 临时副本，每刀单独，测完复原）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| A | `synthShell` 对无约束字面量臂不再延后，直接取自然型 `i64`（回到“先锁 i64 再合流”） | **转红**：`E0312-P9` 多报 `E0345`；`exec_tests` #99 报 `E0345`“返回值：i64 不能进入 i32 位置” |
| B | `resolveExprType` `ArrayLitExpr` 删去 Pass 1.5（无约束数组按对侧 / 期望元素定向） | **转红**：`E0312-P8` 多报 `E0345`；`E0313-N15`、`E0313-N16` 缺 `E0313` 多报 `E0345`；留出探针 H01 `peer_u8` 报 `E0345` |
| C | `operators.ts` `instantiateSig` 第 3b 步删去 `argLitOnly` 分轮（局部含约束的容器实参不再优先于纯字面量实参） | **全绿漏测**：在补齐 `docs/tests`、`docs/design` 的临时副本上 `regress` 41 / 41 全部通过；但 `eqq((2, 3), (1, x))`（`x: u8`）从零诊断变成 `E0345`，`eqq((1, x), (2, 3))` 仍零诊断，即顺序无关被破坏而没有任何门禁报警（见 F2，留出探针 H07 锁住） |
| D | `resolveExprType` `TupleExpr` 不再取对侧对应分量（`peer` 置空） | **转红**：`E0339-P47` 多报 `E0345`；`(300, 2) == (x, 3)` 从 `E0313` 变成 `E0345` |

实施方自报的 M1–M5 五刀未逐一复跑；验收线的 A、B、D 与其 M2、M3、M4 落点相近，结果吻合。

## 6. 五维留出探针

探针目录：[`2026-11-27_g41_literal_natural_type_acceptance_probes/`](./2026-11-27_g41_literal_natural_type_acceptance_probes/)，脚本 `run_probes.sh <基线副本根>`。“期望”列的 `pass` 指 `check` 零诊断且 `jrt` 运行通过、断言值正确；`fault:INTEGER_OVERFLOW` 用来证明字面量取了窄类型（若取 `i64` 则不会溢出）。基线一列多数为 `check-failed`，因为基线对这些写法报 `E0312`，这正是本单要放宽的部分。

| 维度 | 探针 | 覆盖 |
| :-- | :-- | :-- |
| 1 本作用域 | H01 / H01n | 标量、元组、数组、嵌套比较；`i64` 自然型越过 `i32` 范围不溢出；`for` 遍历源与区间；`match` 被匹配值；下标目标；`u8` 对侧定向；`[1, x]` / `[x, 1]` / `if` 两种臂序顺序无关；反例 `E0313` / `E0312` / `E0339` |
| 2 成员导入与别名 | H02 / H03n | `import lib.{mx, eqq, Cell, LIM8, Small}`；导入的泛型函数全字面量取 `i64`、混合实参两序取 `u8`；本地 `type Pr` 与导入别名 `Small` 作对侧定向；导入常量作对侧 |
| 3 模块限定路径 | H02 / H03n | `lib.mx(...)`、`lib.eqq(...)`、`lib.Cell.mk(...)` 后调方法、`lib.Small` 作对侧、`lib.LIM8` 作对侧（只 `check`：`jrt` 不支持 `a.K`，属既有 `D292` / `D294`） |
| 4 同名异源与遮蔽 | H04 | 成对同构：内层块 `val x: u8` 遮蔽 `i64` 形参与改名版；泛型形参 `T` / `U`；`match` 臂绑定遮蔽外层形参与改名版；`for` 变量遮蔽与改名版。每对结论一致 |
| 5 配对 `.jni` / `.jn` | H05 / H05n | `.jni` 声明、`.jn` 实现的泛型方法（全字面量取 `i64`、混合取 `u8`）；`invariant (self.lo, 0) < (self.hi, 1)` 对侧定向（反例越界 `E0313`）；闭包体内比较与 `if` 合流（取 `u8` 溢出）；闭包体内 `null == null` 报 `E0312` |
| 对抗：顺序无关 | H06（12 个单函数文件）、H07 | 整数字面量与浮点字面量混合；泛型实参里局部含约束的容器 |
| Q2 既有缺陷 | H08、H09 | `D304`、`D305` 复现（基线相同） |

实测结果（2026-11-27，待验提交 / 基线 `ec2eff7e`）：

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
| H06 | cmp_l | pass | check-failed | check-failed | ❌ |
| H06 | cmp_r | pass | pass | check-failed | ✅ |
| H06 | if_l | pass | pass | check-failed | ✅ |
| H06 | if_r | pass | pass | check-failed | ✅ |
| H06 | ar_l | pass | check-failed | check-failed | ❌ |
| H06 | ar_r | pass | pass | check-failed | ✅ |
| H06 | nest_l | pass | check-failed | check-failed | ❌ |
| H06 | nest_r | pass | pass | check-failed | ✅ |
| H06 | gen_l | pass | check-failed | check-failed | ❌ |
| H06 | gen_r | pass | pass | pass | ✅ |
| H06 | con_l | pass | check-failed | check-failed | ❌ |
| H06 | con_r | pass | pass | pass | ✅ |
| H07 | drv_l | pass | pass | check-failed | ✅ |
| H07 | drv_r | pass | pass | check-failed | ✅ |
| H08 | good | pass | violation:DOUBLE_DROP] | violation:DOUBLE_DROP] | ❌ |
| H09 | bad | check-failed | violation:READ_UNINIT] | violation:READ_UNINIT] | ❌ |

反例诊断码（待验 / 基线）：
- H01n_local_neg.jn 待验：E0312×6 E0313×2 E0339×1   基线：E0312×2 E0313×2 E0339×1 E0345×1 
- H03n_pkg_neg/case.jn 待验：E0313×4 E0345×2   基线：E0313×4 E0345×2 
- H05n_paired_neg/case.jn 待验：E0312×2 E0313×1   基线：E0313×1

H01–H05（五个维度）全部符合期望，没有发现漏路径。H06 的 5 个 `*_l` 和 H08、H09 的 ❌ 见 §7 与 §3。

## 7. 发现

### F1（本单引入，非健全性）：整数与浮点字面量混合且都无约束时，定型随操作数 / 实参顺序变化

- **现象（H06，每对只差顺序）：**

  | 写法 | 整数在左（`*_l`） | 浮点在左（`*_r`） | 基线 |
  | :-- | :-- | :-- | :-- |
  | 比较 `1 < 2.5` / `2.5 > 1` | `E0313`“浮点字面量 `2.5` 不能定型为 `i64`” | 零诊断，运行通过 | 两序都报 `E0312` |
  | 算术 `1 * 2.5 > 2.0` / `2.5 * 1 > 2.0` | `E0313` | 零诊断，运行通过 | 两序都报 `E0312` |
  | 嵌套 `(1 + 2) * 2.5 > 0.0` / `2.5 * (1 + 2) > 0.0` | `E0313` | 零诊断，运行通过 | 两序都报 `E0312` |
  | 泛型实参 `id2(1, 2.5)` / `id2(2.5, 1)` | `E0313` | 零诊断，运行通过 | 同样不一致（基线既有） |
  | 泛型构造字段 `P { a: 1, b: 2.5 }` / `P { a: 2.5, b: 1 }` | `E0313` | 零诊断，运行通过 | 同样不一致（基线既有） |
  | `if` 合流 `if c { 1 } else { 2.5 }` / 反序 | 零诊断 | 零诊断 | 两序都报 `E0345` |

- **违反的条文：** core/01 §1.1 第 2 条末款“求解结果不得随分支、实参、操作数的排列改变：实现按约束收集后统一求解，而非自左向右逐个锁定”；新写的“自然型兜底”款要求自然型“不抢占……其他实参、兄弟分支或兄弟元素的约束”；交接单 §2 第 1 条与撤回变异第 4 刀把“顺序无关”列为本单核心。
- **根因：** `resolveExprType` 的二元运算分支先对左操作数回退自然型（`1` → `i64`），再把它当 `hint` 交给右操作数，浮点字面量按 `hint` 被锁成 `i64`，之后 `E0313`。比较走 `check.ts` `resolveBinaryOperands`，同样是先左后右。泛型实参（`instantiateSig` 第 3b 步）和泛型构造字段（`synthRaw` 构造分支 `for (const fb of [false, true])`）的回退轮都是“按位置取第一个能合一的实参”，也是自左向右锁定。前两处是本单新写的代码，基线两序都报 `E0312`，**本单放宽后才出现“一序接受、一序拒绝”**。后两处基线已经不一致，但这两段回退循环是本单重写的，且本单声明关闭“泛型实参联合定型与顺序无关”，根因相同。
- **影响：** 不是健全性缺陷：被接受的一侧运行结果正确（H06 `*_r` 全部 `pass`），被拒的一侧是保守误拒。但同一程序换个书写顺序结论就不同，正是本单要消除的问题。
- **目标口径：** 依据 core/01 §1.1 第 4 条（“浮点字面量只能定型为浮点类型……整数字面量可定型为浮点类型”）与第 2 条（同一运算联合定型、与顺序无关），同一运算里整数字面量和浮点字面量都无约束时，唯一顺序无关且两者都能满足的解是浮点族，按自然型取 `f64`。实现里 `if` 合流（H06 `if_l` / `if_r`）和数组比较（`[1, 2.5] == [1.5, 2.5]` 定为 `[2]f64` 后按浮点数组报 `E0339`）已经这样做；本单只需把比较、算术、泛型实参、泛型构造字段对齐到同一口径。**实施方若认为规范没有定下这一口径（例如应改为两序都拒绝），应返回 `NEED_HUMAN` 请用户裁定，不要自行择一。**
- **证据：** 探针 `H06_mixed_int_float_order/*.jn`；基线对照见 §6 表。

### F2（漏测）：泛型实参自然型兜底的“局部含约束的容器优先”没有任何用例锁住

- 撤回变异 C（§5）后全部 41 项门禁仍绿，但 `eqq((2, 3), (1, x))` 改报 `E0345`，而 `eqq((1, x), (2, 3))` 仍零诊断，顺序无关被破坏。
- 留出探针 `H07_generic_partial_tuple_order.jn` 两序零诊断、运行通过，可直接改写为语料锁住。

## 8. 修法性质（独立判定）

| 项 | 判定 | 依据 |
| :-- | :-- | :-- |
| `G-41` 自然型兜底 | **根本**（但有局部缺陷 F1） | 规则唯一定义处是 `verify/decl_check/synth.ts` `resolveExprType`（纯读，顶层包在 `probeBegin` / `probeEnd` 里）；删掉 `literalNaturalType`、`resolveCmpTupleOperand` 和 11 处分散的 `?? inferLiteralTargetType(...)`；调用点统一 `synth(...) ?? resolveExprType(..., { allowFallback: true })`；`instantiateSig` 改两阶段（先约束、后自然型）。没有平行状态表，没有新增模块级状态（E37 15 / 15），没有 `TEMP`。`check.ts` `leafCompat` 对区间 `..` / `..=` 的补救分支按形状判断，但最终调的仍是唯一入口，不算平行补丁 |
| `D288` 对侧定向 | **根本** | `ArrayLitExpr` 不再无条件取 `i64`；对侧 / 期望元素经唯一入口逐层定向；越界只报 `E0313`（`E0313-N15`、`N16`，H01n、H03n、H05n） |
| `D295` 崩溃 | **根本** | `match (1, 2)`、`[(1, 2)] == [(1, 2)]`、`[] == []` 经唯一入口定型或报 `E0312`；E28 / E36 无崩溃 |
| 规范同批修订 | 与目标规则一致 | core/01 §1.1（标题、首段、第 ③ ⑩ ⑬ 条、比较 / 分支合流 / 泛型实参三款、新增“自然型兜底”款）、§1.4 第 3 条；next/00 §2.1 规则二与纯字面量区间一句；next/08 `E0312` 说明；surface/01、surface/02 措辞。规则一（`E0311`）未动 |

## 9. 结论

**退回返工。** 本单主体（唯一入口、`D288`、`D295`、规范同批修订、Q1 落实）方向与结构正确，五个维度的留出探针全部通过，健全性缺陷 0。但 F1 违反本单自己写进规范、也是交接单核心的“求解与顺序无关”，且其中比较与算术两处是本单放宽后新出现的；F2 是撤回变异漏测。两者根因清晰、在本单范围内，适合自动返工一轮。

### 必改清单

1. **F1：** 让比较（`check.ts` `resolveBinaryOperands`）、二元算术 / 位运算（`synth.ts` `resolveExprType` `BinaryExpr` 分支）、泛型实参回退（`operators.ts` `instantiateSig` 第 3b 步）、泛型构造字段回退（`synthRaw` 构造分支）在“整数字面量与浮点字面量都无约束”时与顺序无关，按 §7 F1 的目标口径（浮点族，取 `f64`）与已有的 `if` 合流、数组路径对齐；做法应是收集全部候选后统一求解，不能先锁左侧。若认为规范未定此口径，返回 `NEED_HUMAN`。
2. **F1 语料：** 把 H06 的 6 对写法改写成成对正例（`jrt` 真跑并断言值），各放进合适的语料目录；若用户另有裁定，按裁定改为成对反例。
3. **F2 语料：** 把 H07（`eqq((2, 3), (1, x))` 与 `eqq((1, x), (2, 3))`，`x: u8`）改写为成对正例，确认撤回 `argLitOnly` 分轮后转红。
4. 重跑 `regress`、`--catalog`、`preflight`，在任务日志补 F1 / F2 的修法性质与撤回变异结果。`D304` / `D305` 已由验收线登记，**不要重复登记**。

## 需留意事项（告知）

1. **新登记台账 `D304`、`D305`（🔴 Major，开放）：** 即用户决策 `Q2` 选 A 对应的两处基线既有内存健全性缺陷（`arena` 守卫值重绑定后被重复析构；函数值表达式被调时漏查实参个数）。经基线副本实测确认既有、与 `G-41` 根因无关，不计入本单 `soundness_defects`；修好之前，主控 fuzz 在某些种子池排布下仍可能撞到它们。
2. **F1 的口径补记：** 整数字面量与浮点字面量同处一个运算且都无约束时取 `f64`，这是验收线按 core/01 §1.1 第 2、4 条推出的；规范正文没有逐字写出这一例。如用户希望在规范里明写，可在返工时随 core/01 §1.1“自然型兜底”款补一句示例。
3. **门禁覆盖面提醒：** 撤回变异 C 说明全部 41 项门禁都没覆盖“泛型实参里局部含约束的容器优先于纯字面量”，返工后由 H07 改写的语料补上。
4. **已知能力缺口（与本单无关）：** 模块限定常量 `lib.LIM8` 在 `jrt` 报 `unrunnable`，属既有 `D292` / `D294`；探针 H02 已把这一写法挪进只 `check` 的函数。
5. **行为变化（Q1 选 A 已知）：** `if c { 1 } else { x }`、方法泛型 `s.mx(1, x)` 等今天按 `i64` 算的写法改按 `x` 的窄类型算，可能从正常结束变成 `INTEGER_OVERFLOW`；`impact_scan` 只比诊断，看不到这类变化。实施方报全仓 688 个双接受单元、7,097 次执行前后 0 分歧，验收线未复跑。

## 流程摩擦

1. **验收提示词“撤回变异临时副本”口径缺口：** 提示词要求复制验收 worktree 时“只排除 `docs/`、`.git` 与 `node_modules`”，但 `regress` 的 E28、E32、E33、E36 依赖 `docs/tests/`、`docs/design/` 下的脚本和用例，按字面排除后这 4 项因找不到文件而失败（与变异无关）。验收线把 `docs/tests`、`docs/design` 补拷进临时副本后重跑才得到有效结果。
