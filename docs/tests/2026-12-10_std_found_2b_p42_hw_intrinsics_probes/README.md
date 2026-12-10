# `T-20261210-std-found-2b-p42-hw-intrinsics` 独立验收留出探针

> 来源：[`2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md`](../2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md)（`claude-acceptance`，2026-12-10）。
> 大网格只入库生成器（按 [验收 SOP](../../rules/acceptance_sop.md) §3 大探针规范），生成物按需复现，不静态入库。

| 编号 | 文件 | 维度 / 内容 | 期望 |
| :-- | :-- | :-- | :-- |
| `H01` | `gen/gen_int.py`（生成 `h01_int_grid.jn`，约 1.6 万条断言） | 维度 1：全 10 整数 × 组 2/3/4（`widening_mul`、`carrying_add`、`borrowing_sub`、`reverse_bits`、`overflowing_*`）+ 既有位计数 / 旋转 / `swap_bytes` / `wrapping_shr` / `checked_*`，期望值由 Python 独立计算 | `jrt` 与 C99（clang + ASan/UBSan、gcc + UBSan）20/20 |
| `H01b` | `gen/gen_int32.py`（生成 `h01b_int_grid_32.jn`） | `--target-bits=32` 下 `isize`/`usize` 的同一网格 | `check --target-bits=32` 零诊断（本机无 32 位工具链、`jrt` 固定 64 位，不能执行） |
| `H02` | `gen/gen_float.py` + `gen/fref.c`（生成 `h02_float_grid.jn`，3800 组） | `f32`/`f64` `mul_add` 与 `round_ties_even` 随机 + 边界（次正规、±0、±Inf、NaN、近似抵消的双舍入鉴别），期望取自 glibc `fma`/`fmaf`/`nearbyint`/`nearbyintf` | `jrt` 与 C99（clang + UBSan、gcc）19/19 |
| `H03` | `h03_local_shadow_order.jn` | 维度 1 + 维度 4（局部绑定 / 用户方法 / 自由函数与内建方法同名的遮蔽版与改名版成对同构）+ 接收者先于实参的求值顺序 | 双后端全过 |
| `H04` | `h04_rt_arith_ref.c` | `runtime/c99/rt_core.h` §7 `RT-Arith` 对逐位循环与 `__int128` 朴素参考实现：8 位全穷举（含二元全对）、16 位一元全穷举、32/64 位 30 万轮随机 + 边界 | 硬件路径与 `-DJN_FORCE_PORTABLE_ARITH=1`、clang 与 gcc、`-Werror -Wall -Wextra` + UBSan 四组合各 36,255,264 次检查 0 失败 |
| `H05` | `h05_pkg/` | 维度 2（成员导入 `import ar.{Word, OvPair, LIM, wide, ovabs}`、别名 `type Word = u64`、`type OvPair = (Word, bool)`）+ 维度 3（模块限定 `ar.Word`、`ar.wide(...)`、`ar.LIM.overflowing_neg()`、`ar.Limb`） | 双后端全过 |
| `H06` | `h06_paired/` | 维度 5：`.jni` 蓝图 + `.jn` 实现配对、`jenny_test` 围栏、`struct invariant` 子句内调 `overflowing_add` / `reverse_bits`、闭包体、类型集并集 `<T: u8 \| i64>` | 蓝图测试 4/4（`jrt` 与 C99）；`t_invariant_bad` 两后端均 `CONTRACT_VIOLATION` |
| `H07` | `h07_reject/r01`～`r15` | 反例：类型集混符号、别名、`isize`/`usize`、浮点 / 整数互调、`carry` 非 `bool`、移位量非 `u32`、元组标注错型 | `r01`～`r11`、`r15` 按文件注释报码；`r12`（`f32→f64`）、`r13`（`usize→u64`）为对照，按 `R02 §1` 同符号无损拓宽零诊断；`r14` 64 位报 `E0345`、32 位零诊断（`usize→u32` 同宽，基线既有口径） |
| `H08` | `h08_unchecked_typeset.jn` | `--unchecked` 下类型集泛型内元组返回方法（FC-5） | `run --fn drive --unchecked` 通过；带 `check` 时按 `E0311` 拒绝（未写绑定类型） |
| `X01` | `x01_d447_const_recv_args/` | 台账 `D447`（基线既有）：常量接收者 + 带实参的内建方法 C99 失败关闭 | `e1`/`e2`/`e6` C99 报 `GC_EXPR_DUPLICATE_EMIT`，`jrt` 全过 |

## 复现命令

```bash
P=docs/tests/2026-12-10_std_found_2b_p42_hw_intrinsics_probes
W=$(mktemp -d)
gcc -O0 -ffp-contract=off -o $W/fref $P/gen/fref.c -lm
python3 $P/gen/gen_int.py > $W/h01_int_grid.jn
python3 $P/gen/gen_int32.py > $W/h01b_int_grid_32.jn
(cd $W && python3 $OLDPWD/$P/gen/gen_float.py > $W/h02_float_grid.jn)   # gen_float.py 调用当前目录的 ./fref
cd compiler
node src/jenny.ts run $W/h01_int_grid.jn --all
node src/jenny.ts run $W/h01_int_grid.jn --all --backend=c99 --sanitize=asan,ubsan
node src/jenny.ts run $W/h02_float_grid.jn --all --backend=c99 --sanitize=ubsan
node src/jenny.ts check $W/h01b_int_grid_32.jn --target-bits=32
node src/jenny.ts run ../$P/h03_local_shadow_order.jn --all --backend=c99
node src/jenny.ts run ../$P/h05_pkg/case.jn --all --backend=c99
node src/jenny.ts test ../$P/h06_paired/case.jn
node src/jenny.ts run ../$P/x01_d447_const_recv_args/case.jn --fn e1 --backend=c99
cd ..
for m in "" -DJN_FORCE_PORTABLE_ARITH=1; do
  clang -std=c11 -O1 -Wall -Wextra -Werror -Wno-unused-function -fsanitize=undefined -fno-sanitize-recover=all \
    -Iruntime/c99 $m $P/h04_rt_arith_ref.c -o $W/h04 && $W/h04
done
```
