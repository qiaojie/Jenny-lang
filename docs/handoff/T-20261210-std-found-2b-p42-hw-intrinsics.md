# T-20261210-std-found-2b-p42-hw-intrinsics：`Std-Found-2b` 落地已拍板 `P-42 v1.1`（C99 硬件内建真化 + `scalars.jni` 4 组硬件算术原语）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-std-found-2` 第 2 单，紧接 `T-20261210-std-found-2a-generics-invariant` 合入后开跑；与并行批 `B-20261210-ref-ownership` 零文件冲突）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-std-found-2b-p42-hw-intrinsics`）
- **必读：**
  - **已拍板提案**：[`docs/design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md`](../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)（`P-42 v1.1` ✅ 2026-12-10 用户按推荐全选 A：`P42-Q1 = A` 返回 `(low, high)`、`P42-Q2 = A` 全宽乘/进借位仅无符号、`P42-Q3 = A` `reverse_bits` 覆盖含 `i8`/`u8` 全部 10 整数）
  - [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §3.3（`Std-Found-2b` 规格）
  - 单一真值源与现行规范：[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)、[`docs/design/specs/reference/02_type_system.md`](../design/specs/reference/02_type_system.md) §1.3、[`docs/design/specs/reference/17_builtins_registry.md`](../design/specs/reference/17_builtins_registry.md)
  - 关键触点：[`compiler/src/sema/builtin_target_alias.ts`](../../compiler/src/sema/builtin_target_alias.ts)、[`compiler/src/sema/builtin_index.ts`](../../compiler/src/sema/builtin_index.ts)、[`compiler/src/backend/c99/emit_builtin.ts`](../../compiler/src/backend/c99/emit_builtin.ts)（L1439–L1541）、[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)、[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)、[`runtime/c99/rt_core.h`](../../runtime/c99/rt_core.h)
  - [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md` 落盘设计卡，写明：① `scalars.jni` 新增 4 组共 76 处方法的精确声明清单与 `builtin-sync` 产出；② `builtin_target_alias.ts` / `builtin_index.ts` / `verify/decl_check/` / `gen.ts` / `mono.ts` / `emit_builtin.ts` 对元组返回 `(Self, Self)` 与 `(Self, bool)` 的四端联动设计（含 32/64 位 `isize`/`usize` 锚定）；③ `jrt.ts` 基于 `BigInt` 精确单次舍入 IEEE 754 `fma(f32/f64)` 与 `round_ties_even`（含 `NaN`/`±Inf`/`±0.0`/次正规数边界）算法证明；④ C99 `emit_builtin.ts` + `runtime/c99/` `__builtin_*` 硬件指令真化方案（含 `v == 0` 防 `clz`/`ctz` UB 守卫、32 位无 `__uint128_t` 时的 `__jn_u64_widening_mul` 四乘拼装、Clang/GCC 兼容回退）；⑤ 并行零冲突守界确认（**绝不修改 `verify/ownership_checker.ts`、`verify/ownership/`、`verify/borrow_cfg/build.ts`、`state_reset.ts`、`patch_census.py`**）、FC 防线与 `impact-predict` 代码块，经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** [`P-42 v1.1`](../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)（已拍板整案同批落地）。

---

## 要做什么

按已拍板 `P-42 v1.1`（`P42-Q1=A`、`P42-Q2=A`、`P42-Q3=A`）与 [`spec_change_sop.md`](../rules/spec_change_sop.md) 原子同批切换真值源、生成物、规范正文、检查器与双后端：

1. **升级 C99 后端既有位运算与受检算术为真硬件编译器内建（`emit_builtin.ts` + `runtime/c99/`）**：
   - 将 [`compiler/src/backend/c99/emit_builtin.ts`](../../compiler/src/backend/c99/emit_builtin.ts) L1439–L1541 中现有 `while`/`for` 软件移位循环与多分支溢出判断升级为 `#if defined(__GNUC__) || defined(__clang__)` 真硬件内建 + 标准 C99 无 UB 回退（内联辅助函数可置于 `runtime/c99/rt_core.h` 或同层头文件）：
     - `leading_zeros` / `leading_ones` → `__builtin_clz` / `__builtin_clzll`（**硬约束：`v == 0` 必须短路返回 `bits`，严禁对 0 调 `__builtin_clz*` 触发 UB**；8/16 位无符号扩至 32 位后减去 `32 - bits`）；
     - `trailing_zeros` / `trailing_ones` → `__builtin_ctz` / `__builtin_ctzll`（同样 `v == 0` 短路返回 `bits`）；
     - `count_ones` / `count_zeros` → `__builtin_popcount` / `__builtin_popcountll`；
     - `swap_bytes`（16/32/64 位） → `__builtin_bswap16` / `__builtin_bswap32` / `__builtin_bswap64`；
     - `rotate_left` / `rotate_right` → 无分支标准掩码式或 Clang `__builtin_rotate*`（无移位宽度 UB）；
     - `checked_add` / `checked_sub` / `checked_mul` → `__builtin_add_overflow` / `__builtin_sub_overflow` / `__builtin_mul_overflow`（Clang/GCC 双编译通过且 UBSan 0 报警）。
2. **`library/builtin/scalars.jni` 下沉 4 组共 76 处硬件算术原语并执行 `builtin-sync`**：
   - **组 1（`f32`, `f64`）**：`mul_add(self, a: Self, b: Self) -> Self`、`round_ties_even(self) -> Self`；
   - **组 2（仅无符号 `u8`/`u16`/`u32`/`u64` + 经 `target_alias` 覆盖 `usize`）**：`widening_mul(self, rhs: Self) -> (Self, Self)`（`(low, high)`）、`carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)`、`borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)`；
   - **组 3（全部 8 定宽整数 `i8..i64`/`u8..u64` + 经 `target_alias` 覆盖 `isize`/`usize`）**：`reverse_bits(self) -> Self`；
   - **组 4（全部 8 定宽整数 + `isize`/`usize`）**：`overflowing_add`/`sub`/`mul(self, rhs: Self) -> (Self, bool)`、`overflowing_neg(self) -> (Self, bool)`、`overflowing_shl`/`shr(self, rhs: u32) -> (Self, bool)`，以及仅 `SignedInt` 的 `overflowing_abs(self) -> (Self, bool)`；
   - 运行 `cd compiler && node src/jenny.ts builtin-sync` 同步刷新 `builtins.gen.ts`、`builtins_ast.gen.ts` 与 [`R17`](../design/specs/reference/17_builtins_registry.md)（严禁手改生成物）；同步更新 [`R02 §1.3`](../design/specs/reference/02_type_system.md) 正文及 `P-42` 提案状态行（写到“已实施，待独立验收”）。
3. **打通 `target_alias` 与类型集泛型元组返回 `(Self, Self)` / `(Self, bool)` 四端闭环**：
   - **`sema/builtin_target_alias.ts` & `sema/builtin_index.ts`**：扩展 `mapTargetAliasType` 与预解析 AST 映射递归处理元组类型 `(T0, T1)`，使 `usize.widening_mul` 映射为 `(usize, usize)`、`isize`/`usize` 的 `overflowing_*` / `carrying_add` / `borrowing_sub` 映射为 `(isize, bool)` / `(usize, bool)`，并补 32/64 位对称性单测；
   - **`verify/decl_check/`**：在 `<T: UnsignedInt>` / `<T: Int>` / `<T: SignedInt>` / `<T: Float>` 类型集泛型内调用新增 4 组方法时，候选签名比对递归将返回元组分量中的候选类型还原为 `T`，不误报 `E0345`；同时保持对有符号调 `widening_mul` 或无符号调 `overflowing_abs` 报 `E0339`；
   - **`backend/js/gen.ts` & `compiler/runtime/jrt.ts`**：动态字典传递下正确构造 `(T, T)` / `(T, bool)` 元组槽位；`jrt.ts` 用 `BigInt` 精确单次舍入实现 `f32`/`f64` `mul_add`（确保与 C99 `<math.h>` `fma`/`fmaf` **0 ULP 差异**，处理 `NaN`/`±Inf`/`±0.0`/次正规数）、`round_ties_even`（保留 `-0.0`）以及全套无符号/有符号全宽、进借位、位反转与溢出标志运算；
   - **`backend/lower/mono.ts` & `backend/c99/emit_builtin.ts` & `runtime/c99/`**：单态化二元组返回正确发射 `{ .p0 = ..., .p1 = ... }`；C99 发射 `fma`/`fmaf`、`nearbyint`/`nearbyintf`（或 `rint`）、Clang `__builtin_bitreverse*` + 常数时间分治位掩码回退、`__uint128_t`（64 位）与 32×32→64 四乘拼装（32 位）的 `widening_mul`、`carrying_add`/`borrowing_sub`、`__builtin_*_overflow` 的 `overflowing_*`（含 `shl`/`shr` 按位宽掩码并返回 `rhs >= bits` 溢出位、`iN.MIN.overflowing_neg()` / `overflowing_abs()` 返回 `(MIN, true)` 且无 C 有符号溢出 UB）。
4. **测试与双后端差分锁**：
   - 按 `P-42` §4 正反例表 `C-01`～`C-08` 补齐 `E9`（`target_alias` 32/64 位元组对称）、`E16` 语料、`E48`/`E49`/`E50`（含 FMA 双舍入鉴别探针 `(1+ε)*(1-ε)-1 != 0.0`、全 10 整数 + 2 浮点极值网格、Clang + GCC + UBSan/ASan 0 报警、`v == 0` 的 `clz`/`ctz` 边界）。

---

## 不做什么

- **并行零冲突红线**：**绝不触碰 `compiler/src/verify/ownership_checker.ts`（及其拆分后的 `ownership` 子目录）、`compiler/src/verify/borrow_cfg/build.ts`、`compiler/src/state_reset.ts`、`docs/tests/patch_census.py`**；
- 不新增 `P-42` 排除清单中的复合方法（`div_euclid`/`midpoint`/`ilog2`/`next_power_of_two`/`gcd`/`checked_pow` 留在 `std.math`）；
- 不提前修改 `library/std/` 业务代码或 `.agents/skills/jenny-coding/`（`Std-Found-5` 另单刷新）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md` 并通过 `STEP0_REVIEW`；
2. 四大真值源检查全绿（`grammar-check` / `diag-check` / `attr-check` / `builtin-check`），`E15`（`R02`/`R17` 零债）与 `E42`（`formal_check`）全绿；
3. `P-42` §4 `C-01`～`C-08` 全量正反例在 `check`、`jrt`、C99（Clang + GCC + ASan/UBSan）四端 0 ULP / 0 差异通过；`--emit-c` 产物确认既有位运算与 `checked_*` 不再生成 64 步移位循环且 `v == 0` 在 UBSan 下零报警；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过，`impact_scan` **0 预测外变化**；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 4 刀）：① 将 `jrt.ts` `mul_add` 退化为双次舍入 `a * b + c` → FMA 精度锁与 `E50` 差分立刻变红；② 撤回 `builtin_target_alias.ts` 元组递归映射 → `E9` 与 `usize.widening_mul` 变红；③ 撤回 `emit_builtin.ts` `v == 0` 防 UB 守卫或破坏 `widening_mul` 高位 → UBSan / `E50` 变红；④ 删去 `overflowing_abs` 的 `SignedInt` 限制 → 反例 `C-07` 变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施提交**：`e2fdc010`（`[agy-code] feat(spec+compiler+rt): 落地 P-42 v1.1 硬件内建真化与 4 组 76 处标量算术原语`），详录见 [`docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md`](../log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md) §9。
- **核心落地摘要**（均属根本解决，无临时补丁）：
  1. `runtime/c99/rt_core.h` 新增唯一定义源 `7. RT-Arith (P-42)`（含 `v == 0` 短路防 UB、嵌套 `#if defined(__has_builtin)`、`JN_FORCE_PORTABLE_ARITH` 零循环/4 乘 u64 宽乘回退），删除 `compiler/src/backend/c99/emit_decl.ts` 重复/死代码辅助；`emit_builtin.ts` 全部升级为硬件内建并连带根治 `i8`/`i16` 负数 `wrapping_shr`/`checked_shr` 整提升缺陷（SOP §4.3）。
  2. `library/builtin/scalars.jni` 下沉 4 组 76 处硬件算术原语（经 `target_alias` 扩展 18 处 `isize`/`usize`），完成 `builtin-sync`（`57 类 / 3 错误 / 50 常量 / 658 方法`）并同步更新 `R02 §1.3`、`R17`、`P-42` 提案状态行与 `proposal/README.md`。
  3. 打通 `builtin_target_alias.ts` / `builtin_index.ts` 元组返回递归映射、`jrt.ts` `BigInt` 单舍入 IEEE 754 `fma`/`round_ties_even` 与多字/溢出原语、`gen.ts` `exprTypeSetParam` 收口（`declareMatches` 经双模式探针实测无需修改）。
- **提交态实测**：
  - `node tools/orchestrator.ts verify`：**通过**（提交 `e2fdc010`，耗时 315.8s，已由主控入账）：`regress` **50/50**、`--catalog` **一致**、`preflight` 通过、`impact_scan` **0 预测外变化**、`patch_census` `S=98 F=41 T=5 R=214 W=161 K=32 G=13`。
  - `E48` 双工具链：Clang **13/13**、GCC **13/13**（均覆盖默认硬件路径与 `-DJN_FORCE_PORTABLE_ARITH=1` 便携回退路径 `-Werror -Wall -Wextra` + ASan/UBSan）。
  - `E49` T16（`std_found_2b_tests.ts`）：**6/6**（含 `jn_common.c` 全量 `--emit-c` 零循环扫描、32/64 位 `isize`/`usize` 布局与代码生成、Clang `-O2` 防 `-ffp-contract` 对照探针）；`E50` `G5:p42_hw_intrinsics_and_scalar_arith`：Clang `--sanitize` **1/1**、GCC **1/1**；`E9` **33/33**、`E21` **147/147**、`E16` 新增 **8/8**。
  - 新种子 `fuzz`（批次登记种子 `855662005`，`n=3000`）：健全性缺陷 **0（内存）/ 0（类型）**、审计缺陷 **0**。
  - `/tmp` 导出副本撤回变异：**5/5 刀全部命中**（`M1` 删 `clz64/ctz64` 零守卫→`E48` 失败、`M2-c99/M2-jrt` 退化 `mul_add`→`E21/E50` 失败、`M3` 互换 `widening_mul` 高低位→`E50` 失败、`M4` 撤回 `target_alias` 元组递归→`E9` 失败、`M5-c07` 放宽 `overflowing_abs` 限有符号→`E16/E9` 失败）。
- **台账**：无需更新台账；并行零冲突红线文件均零触碰。

---

## 验收结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-10；验收对象 `927430ca`（实施提交 `e2fdc010`）
- **报告**：[`2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md`](../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md)；留出探针 [`2026-12-10_std_found_2b_p42_hw_intrinsics_probes/`](../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_probes/README.md)
- **门禁（主控事实）**：`regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `855662006` / `855662007`（`--gc-fault`）健全性缺陷 0 / 0、审计缺陷 0；验收线补跑 `E48` GCC 档 13/13。
- **对抗结果**：整数网格（Python 独立期望，约 1.6 万条断言）与浮点网格（glibc `fma`/`nearbyint` 期望，7600 条）在 `jrt` 与 C99（clang + ASan/UBSan、gcc）全部一致；`RT-Arith` 对朴素参考实现穷举对拍四组合各 3625 万次 0 失败；撤回变异 6 刀全部被既有门禁抓红；五维探针 `H01`～`H08` 全部符合预期。
- **修法性质**：8 项改动均为根本解决（含 `wrapping_shr` / `checked_shr` 窄负右移连带修复），无新增 `TEMP`，并行红线文件零触碰。
- **台账 / 提案**：交接单未点名关闭条目；新登记基线既有 `D447`（C99 常量接收者 + 带实参内建方法失败关闭，非健全性，范围外）；`P-42` 提案卷首与总表状态已追加“已验收”。
- **告知**：`gen.ts` `exprTypeSetParam`（FC-5）为无可观测差异的防御收口、无回归锁；`E50` `G5:p42` 未覆盖 `overflowing_shl` 与进借位链第二步（由 `E48`/`E49` 兜底）；32 位 `isize`/`usize` 运行期语义因本机无 32 位工具链未实跑。
