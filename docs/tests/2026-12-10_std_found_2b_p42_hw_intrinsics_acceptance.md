# `T-20261210-std-found-2b-p42-hw-intrinsics` 独立验收报告

- **验收线**：`claude-acceptance`（编排批次 `B-20261210-std-found-2`，`ACCEPTING` 阶段）
- **日期**：2026-12-10
- **验收对象**：`927430ca`（相对 merge-base `f9ea0d63` 改动 35 个文件；实施提交 `e2fdc010`）
- **落地提案**：[`P-42 v1.1`](../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)（`P42-Q1 = A`、`P42-Q2 = A`、`P42-Q3 = A`，整案落地）
- **交接单**：[`T-20261210-std-found-2b-p42-hw-intrinsics.md`](../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)；任务日志：[`docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md`](../log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md)
- **留出探针**：[`2026-12-10_std_found_2b_p42_hw_intrinsics_probes/`](./2026-12-10_std_found_2b_p42_hw_intrinsics_probes/README.md)
- **结论**：**已验收**（附 1 条新登记的基线既有台账 `D447` 与若干告知项）

---

## 1. 结论摘要

本单按已拍板 `P-42 v1.1` 一次切换了真值源 `scalars.jni`（4 组 76 处显式声明，经 `target_alias` 再展开 `isize`/`usize` 18 处，方法总数 564 → 658）、生成物、`R02 §1.3` / `R17` 正文、中立别名层、`jrt` 与 C99 双后端，并把 C99 既有位运算与受检算术从软件循环换成 `rt_core.h` 第 7 节 `RT-Arith` 的硬件内建（带 `v == 0` 防 UB 守卫和便携回退）。

验收线独立做了三类对抗：

1. **独立参考值网格**：整数用 Python 算期望（约 1.6 万条断言），浮点用 glibc `fma`/`fmaf`/`nearbyint(f)` 算期望（3800 组 `mul_add` + 3800 组 `round_ties_even`），`jrt` 与 C99（clang + ASan/UBSan、gcc + UBSan）全部逐位一致；
2. **C 运行时穷举对拍**：`RT-Arith` 全部原语对逐位循环 / `__int128` 朴素实现做 8 位全穷举、16 位一元全穷举与 32/64 位随机网格，硬件路径与便携路径 × clang 与 gcc 四组合各 3625 万次检查 0 失败、UBSan 0 报警；
3. **撤回变异 6 刀**：全部被既有门禁抓红。

本单范围内未发现健全性缺陷或功能错误。留出探针另外发现 1 个**基线既有、与本单根因独立**的 C99 失败关闭问题（常量接收者调用带实参的内建方法），已领号登记 `D447`，不计入本单。

---

## 2. 门禁实测（主控事实块，导出副本确定性实测，直接采用）

| 项目 | 结果 |
| :-- | :-- |
| `regress --full --fast` | **50/50 通过**（复用 `PREFLIGHT` 在 `e2fdc010` 上的分项；`E16x --full --fast` 本次实跑通过：3238 条 × 2 遍 + CLI 壳 16 条差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `S=98 F=41 T=5 R=214 W=161 K=32 G=13`（与实施日志 §9.3 一致） |
| `impact_scan` | 可比文件 8977 个，预测外变化 **0**（预测为空集，与设计卡 §8 一致） |
| 新种子 `fuzz` | `855662006`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0；`855662007`（`--gc-fault`）：同上全 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 `PREFLIGHT` 判定） |
| 关键分项 | `E2` 144 码；`E15` 57 条零 D1/D2；`E16` run 3216/3216；`E18` 147 passed；`E26` 57 类 / 3 错误 / 50 常量 / **658 方法**；`E42` 133/133、238/238（`formal_lags=0`）；`E48` 13/13；`E49` 16/16；`E50` runtimeDiffPassed=76、GCC 常驻档通过 |

验收线补测（验收 worktree 导出到 `/tmp` 的副本，非主控事实）：

| 项目 | 命令 | 结果 |
| :-- | :-- | :-- |
| `E48` GCC 档 | `JENNY_CC=gcc node tests/c99_rt/run_tests.ts` | **13/13 通过**（含 `portable_arith✅`、`portable_arith_ASan✅`；32 位跳过：gcc 无 `-m32`） |
| 实施方自报数字核对 | 读 `fuzz_seeds.json`、`scalars.jni`、`builtins.gen.ts` | `855662005` 已登记在批次表（`IMPLEMENTING`）；`scalars.jni` 13 个方法名声明数 2+2+4+4+4+8+8×6+4 = 76；658 − 564 − 76 = 18 处别名展开，与自报一致 |

---

## 3. 改动审阅与修法性质独立判定

| # | 触点 | 改了什么 | 验收线判定 | 规则唯一定义处 |
| :-: | :-- | :-- | :-- | :-- |
| 1 | `library/builtin/scalars.jni` + `builtin-sync` 生成物 + `R02 §1.3` + `R17` | 下沉 4 组 76 处声明；生成物由 `builtin-sync` 产出；规范正文补第四族 `overflowing_*`、无符号全宽乘与进借位、`reverse_bits`、浮点 31 原语与 `round_ties_even` / `mul_add` 边界语义 | **根本**（真值源同批切换，`E26`/`E15` 一致） | `scalars.jni` |
| 2 | `sema/builtin_target_alias.ts` | `mapTargetAliasType` 改为结构递归（可空 → 元组 → 原子），元组形态或分量数失配抛错（FC-1）；32 位移位形参 `u32` 仍按 64 位锚定判定不误换 | **根本** | `mapTargetAliasType` |
| 3 | `sema/builtin_index.ts` | `rewriteAliasTypeExpr` 按 `TypeTuple` / `TypeNullable` / `TypeName` 结构递归重写 AST，其余节点若被改写则抛错（FC-2） | **根本**（消除旧实现把元组串塞进 `TypeName` 的隐患） | 同上 |
| 4 | `backend/js/gen.ts` `exprTypeSetParam` | `--unchecked` 回退里，返回非 `Self`（含元组、`null`）的内建方法不再归为类型集形参 | **根本性质的防御收口，但无可观测差异、未锁**（见 §4 `MG` 与 §7 告知 3） | `exprTypeSetParam` |
| 5 | `compiler/runtime/jrt.ts` | `BigInt` 精确单次舍入 `ieeeFma`（f32/f64）、`floatRoundTiesToEven`、组 2–4 整数原语与 `TypeConfusion` 防线 | **根本**（`H02` 3800 组对 glibc 逐位一致） | `jrt.ts` 整数 / 浮点分派 |
| 6 | `runtime/c99/rt_core.h` §7 `RT-Arith` + `emit_decl.ts` 删重复 | 全部位计数、旋转、字节交换、位反转、宽乘、溢出与进借位原语收口到一处；删去 `emit_decl.ts` 5 个无调用者循环辅助与 6 个 `__jn_{s,u}64_*_checked`（4 处调用改走 `__jn_ovf_mul_*`） | **根本**（单一定义处；`H04` 四组合穷举对拍 0 失败） | `rt_core.h` §7 |
| 7 | `backend/c99/emit_builtin.ts` | 既有位运算 / `checked_*` / 64 位 `saturating_mul` 改调 `RT-Arith`；新增 4 组原语发射（`lowerPairTuple` 失败关闭）；`fma`/`nearbyint` | **根本** | `emitIntMethod` / `emitFloatMethod` |
| 8 | 同上，连带修复 `wrapping_shr` / `checked_shr` | `i8`/`i16` 负数算术右移补内层 `(${uT})` 强转，对齐 `emit_decl.ts:107` | **根本**（第 0 步已按 `implementation_sop.md` §4.3 确认纳入；`MD` 撤回即红） | `emit_decl.ts` `__jn_shr_*` 口径 |

- 新增 `TEMP(` 标记：**0**；并行零冲突红线文件（`verify/ownership_checker.ts`、`verify/ownership/`、`verify/borrow_cfg/build.ts`、`state_reset.ts`、`patch_census.py`、`library/std/`、`.agents/skills/`）**零触碰**（`git diff --name-only f9ea0d63 927430ca` 实测）。
- `emit_builtin.ts` 新增发射把接收者与实参直接嵌进同一 C 函数调用（如 `__jn_ovf_add_*(recv, arg, &r)`），C 实参求值顺序未定；验收线用 `H03` `h03_order` 以带副作用的 `tag(mut log, k, v)` 作接收者与实参实测，C99 与 `jrt` 记录顺序一致（1→8），实测不构成问题。

---

## 4. 撤回变异（`/tmp` 副本，每刀只动一处，测完恢复）

| 刀 | 变异内容 | 目标套件与结果 |
| :-: | :-- | :-- |
| `MA` | `jrt.ts` `floatRoundTiesToEven` 半值改为恒向上（`else mag = lo + 1`） | `E18` 🔴、`E16`（新增 8 条）🔴、`E50 --filter p42` 🔴、`H02` 🔴 |
| `MB` | `emit_builtin.ts` `overflowing_shl` 溢出位改用掩码后移位量（`s >= bits`，恒假） | `E49` 🔴、`H01`（C99）🔴；`E16` 新增与 `E50 p42` 绿（`E50 p42` 只测 `overflowing_shr`，见告知 4） |
| `MC` | `rt_core.h` 便携路径 `__jn_ovf_mul_i64` 负积边界 `>` 改 `>=` | `E48` 🔴、`H04`（便携）🔴 |
| `MD` | 撤回 `wrapping_shr` 连带修复（去掉内层 `(${uT})`） | `E49` 🔴、`E50 p42` 🔴、`H01`（C99）🔴 |
| `ME` | `jrt.ts` `borrowing_sub` 丢掉借位输入 | `E18` 🔴、`E16` 新增 🔴、`E50 p42` 🔴、`H01`（`jrt`）🔴 |
| `MF` | `rt_core.h` `__jn_carrying_add_*` / `__jn_borrowing_sub_*` 只返回第一步进借位（`c1`） | `E48` 🔴、`E49` 🔴、`H01`（C99）🔴、`H04`（硬件）🔴；`E50 p42` 绿 |
| `MG` | `gen.ts` `exprTypeSetParam` 撤回为旧 `allFixedNonSelf` | `E18`、`E16` 新增、`E49`、`E50 p42` 全绿；另写 `--unchecked` 专用探针（`H08` 与 `k2`～`k4` 变体）新旧结果相同——该改动对类型良好程序无可观测差异 |

实施方自报 5 刀（`M1`～`M5`）未重跑；验收线 6 刀（`MA`～`MF`）与其互补，覆盖舍入、移位溢出位、便携 64 位乘边界、连带修复、借位输入与进借位链。

---

## 5. 五维留出探针

| 编号 | 维度 | 构造 | 结果 |
| :-- | :-- | :-- | :-- |
| `H01` | 1 本地 | 全 10 整数 × 组 2/3/4 + 既有位运算 / `checked_*`，Python 独立期望，16,739 行断言（二元取值含 MIN/MAX/±1/0 等极值） | `jrt` 20/20；C99 clang + ASan/UBSan 20/20；C99 gcc + UBSan 20/20 |
| `H01b` | 1（32 位） | `--target-bits=32` 的 `isize`/`usize` 网格 | `check --target-bits=32` 零诊断；不能执行（见告知 5） |
| `H02` | 1 本地（浮点） | 3800 组 `mul_add` + 3800 组 `round_ties_even`，期望取自 glibc，含次正规、±0、±Inf、NaN、近似抵消 | `jrt` 19/19；C99 clang + UBSan 19/19；C99 gcc 19/19 |
| `H03` | 1 + 4 + 求值顺序 | 局部绑定名 `widening_mul` / `overflowing_add`、用户结构体同名方法、同名自由函数 `reverse_bits` / `mul_add` 的遮蔽版 vs 改名版；带副作用的接收者与实参 | 遮蔽版与改名版结论一致（均零诊断、计算值相同）；`jrt` 7/7、C99 4/4（clang ASan/UBSan、gcc） |
| `H04` | 纯 C 运行时 ①②④ | `RT-Arith` 对朴素参考实现穷举 / 随机对拍 | 硬件 / 便携 × clang / gcc 四组合各 36,255,264 次检查 0 失败，`-Werror -Wall -Wextra` + UBSan 0 报警 |
| `H05` | 2 成员导入与别名、3 模块限定 | 依赖包 `ar` 导出 `type Word = u64`、`type OvPair = (Word, bool)`、`const LIM`、泛型 `wide` / `ovabs`、`struct Limb`；主包按成员导入与 `ar.xxx` 两种写法调用 | 零诊断；`jrt` 2/2、C99 ASan/UBSan 2/2（常量接收者 + 带实参写法见 `X01`） |
| `H06` | 5 配对 | `.jni` 声明 + `.jn` 实现、`jenny_test` 围栏、`invariant` 子句内调用新方法、闭包体、类型集并集 `<T: u8 \| i64>` | 蓝图测试 `jrt` 4/4、C99 4/4；`t_invariant_bad` 两后端均 `CONTRACT_VIOLATION` |
| `H07` | 反例 | 15 个单文件 | 见下表 |
| `H08` | `--unchecked` | 类型集泛型内元组返回方法 | 通过（新旧实现相同，见 `MG`） |
| `X01` | 3 模块限定（基线对照） | `K.rotate_left(1)`、`LIM.rotate_left(1)`、`ar.LIM.wrapping_add(ar.LIM)` | C99 报 `GC_EXPR_DUPLICATE_EMIT`；**merge-base 基线 1:1 复现** → 登记 `D447` |

`H07` 反例逐条（新实现 vs merge-base 基线；基线因没有这些方法一律报 `E0339`）：

| 文件 | 构造 | 新实现 | 判断 |
| :-- | :-- | :-- | :-- |
| `r01` | `<T: u8 \| i8>` 调 `widening_mul` | `E0339` | ✅ 候选集不全有该方法 |
| `r02` | `<T: u32 \| i32>` 调 `overflowing_abs` | `E0339` | ✅ |
| `r03` / `r04` | `f32.reverse_bits()` / `i32.mul_add(...)` | `E0339` / `E0339` | ✅ |
| `r05` | `carrying_add(x, 1)`（carry 传整数） | `E0345` | ✅ |
| `r06` | `overflowing_shl(s: u64)` | `E0345` | ✅ |
| `r07` | `val (a, b): (u8, u8) = x.overflowing_add(x)` | `E0345` | ✅ |
| `r08` | `type S = i64; s.widening_mul(s)` | `E0339` | ✅ 别名展开后仍拒 |
| `r09` | `<T: Int>` 调 `carrying_add` | `E0339` | ✅ |
| `r10` / `r11` | `isize.widening_mul` / `usize.overflowing_abs`（64 位与 32 位） | `E0339` | ✅ |
| `r12` | `f64.mul_add(f32, f64)` | 零诊断 | ✅ `R02 §1` 同符号无损拓宽 `f32 → f64`（与既有 `atan2` 同口径，基线对照 `c1` 实测） |
| `r13` | `usize.widening_mul` 标注为 `(u64, u64)` | 零诊断 | ✅ `usize → u64` 无损拓宽（基线 `val a: u64 = usize_val` 同样放行） |
| `r14` | `isize.overflowing_shl(s: usize)` | 64 位 `E0345`；32 位零诊断 | ✅ 与基线 `rotate_left` / `wrapping_shl` / 普通 `u32` 形参同口径（32 位 `usize → u32` 同宽） |
| `r15` | `<T: Float>` 调 `widening_mul` | `E0339` | ✅ |

---

## 6. 实测核对与台账

- **实施方数字**：`regress` 50/50、`patch_census` 七列、`impact_scan` 0、`E26` 658 方法、`E18` 147、`E48` 13/13 均与主控事实块一致；`E48` GCC 13/13 由验收线补跑复现；实施日志把 `jrt_tests`（147）写成 “`E21`”，按 `regress.ts` 编号应为 `E18`，`builtins/run_tests`（33/33）属 `E9` 子套件——仅编号笔误，数字属实（告知 6）。
- **运行期夹具前置校验（§5 第 5 条）**：本单新增的 `E50` `G5:p42` 用例经 `c99_diff.ts` 统一的 `checkerVerdict` 前置 check；`E16` 新增 8 条走 `spec_corpus` 常规 check；无绕过检查器的新运行期反例夹具。
- **台账**：交接单未点名本单关闭的台账条目，无“已验收”追加项。新登记 1 条（领号 `node tools/ledger_seq.ts alloc D 1`）：

> **新登记 `D447`（⚪ 能力缺口，开放，基线既有、范围外，不计入本单 `soundness_defects`）**：C99 后端对“顶层 / 模块限定常量作接收者 + 带实参的内建方法”（`K.rotate_left(1)`、`LIM.rotate_left(1)`、`ar.LIM.wrapping_add(ar.LIM)`，以及本单新方法 `ar.LIM.widening_mul(ar.LIM)`）在 `emit_expr.ts` 路径头分支先发射实参、未命中静态调用后又在实例调用分支再发射一次，触发 `GC_EXPR_DUPLICATE_EMIT` 失败关闭；`check` 零诊断、`jrt` 通过；merge-base `f9ea0d63` 基线 1:1 复现。属失败关闭、非健全性，与 `P-42` 根因独立。

- **提案状态**：`P-42` 卷首最新状态行与提案总表 `P-42` 一行状态栏末尾追加“→ **已验收（报告 2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md）**”。
- **待办总表**：`docs/plan/todo.md` 没有本单单独的 `- [ ]` 待办行（只在 `library/std` 前置清障总条目里作为子项出现），不勾选。

---

## 7. 需留意事项（告知）

1. **新登记 `D447`（基线既有）**：常量接收者调用带实参的内建方法在 C99 后端失败关闭（详见 §6）。`P-42` 新方法同样受影响，绕法是先绑定局部变量再调用。建议随批 C `Ref-3`（`emit_expr.ts` 拆分）一并处理。
2. **类型规则补记（非缺陷）**：`f64.mul_add` 接受 `f32` 实参、`usize.widening_mul` 结果可标注为 `(u64, u64)`、32 位目标下 `overflowing_shl` 接受 `usize` 移位量，都是 `R02 §1` 无损拓宽的既有口径，与 `atan2`、`rotate_left` 等既有方法一致，基线同样如此。
3. **`gen.ts` `exprTypeSetParam`（FC-5）无回归锁**：撤回后所有门禁与验收线专门构造的 `--unchecked` 探针结果都不变。该分支只影响 `--unchecked`（内部入口）下的未定型程序，对类型良好的程序没有可观测差异，属防御性收口，不要求补锁；后续若改这段逻辑，不能指望门禁兜底。
4. **`E50` `G5:p42` 覆盖面**：只测 `overflowing_shr`，没测 `overflowing_shl`；`MB`（`shl` 溢出位恒假）由 `E49` T16 与验收线 `H01` 抓到，`E50` 未变红。`MF`（进借位链只看第一步）也只由 `E48`/`E49` 抓到。后续若压缩 `E49`，需要把这两类断言补进 `E50`。
5. **32 位只做了静态与代码文本覆盖**：本机（Linux aarch64）没有 32 位 C 工具链，`jrt` 固定 64 位，`--target-bits=32` 只能做 `check`（`H01b` 零诊断）和 `E49` T16 的代码文本断言；`isize`/`usize` 32 位运行期语义未经实跑。C99 32 位发射与 `u32`/`i32` 共用同一套路径（按 `intBitWidth` 取宽），`u32`/`i32` 网格已双后端通过，风险低，留待有 32 位环境的波次出口复验。
6. **实施日志门禁编号笔误**：`jrt_tests` 147 项属 `E18`（日志写成 `E21`），数字本身属实。

---

## 8. 流程摩擦

1. **验收提示词 / 编排器工作目录**：提示词要求不要在验收 worktree 以外 `cd`，但 Bash 工具在附加工作目录（只读基线 `/tmp/jenny_orch_export_qmiKrw`）和 worktree 子目录里 `cd` 后会保留当前目录，验收中有两次落在基线副本与语料子目录；未写入任何文件，后续一律改用子 shell `( cd … && … )`。

---

## 9. 结论

- **结论：已验收**（`PASS_WITH_NOTES`：本单修复全部合格，修法均为根本解决；附新登记的基线既有台账 `D447` 与上述告知项）。
- `metrics`：`regress` 50/50（`--full --fast`）、fuzz 种子 `855662006` / `855662007`、本单健全性缺陷 **0**、`impact_scan` 预测外变化 **0**。
