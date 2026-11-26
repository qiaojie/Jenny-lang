# T-20261126-builtin-size-index-faults 独立验收留出探针

验收报告：[`../2026-11-26_builtin_size_index_faults_acceptance.md`](../2026-11-26_builtin_size_index_faults_acceptance.md)。

运行方式（在导出副本 `compiler/` 外任意目录）：

```bash
node <副本>/compiler/src/jenny.ts run <探针>.jn --all      # 正例 p_* 用 chk(实际, 期望) 断言取值；反例 n_* 看故障名
cd h05_pair && node <副本>/compiler/src/jenny.ts run case.jn --all
```

函数名前缀：`p_` 正例（须 pass）、`n_` 反例（须报注释里写的故障）。参考实现单次分配上限 `BUILTIN_ALLOC_CAP = 4194304`。

| 编号 | 文件 | 维度 | 内容 | 待验 `d6808c9b` | 基线 `59a0b130` |
| :-: | :-- | :-- | :-- | :-- | :-- |
| H01 | `h01_bounds.jn` | 1 本地直接 | 上限恰好 / 上限 +1（`with_capacity`、`reserve` 按 `len + additional`、`new stack`、`SlotBuf.new`）；`truncate(len)` / `truncate(len+5)` 无操作、空 Vec 上 `truncate(-1)`；`insert(len)` 合法 / `insert(len+1)`、`remove(len)`；`slice(len, 0)` 合法、二级切片按子切片长度判越界、`slice(len+1, 0)`；`SlotBuf.take` 越界返回 `null`；用户 `requires` 仍报 `CONTRACT_VIOLATION` | 21/21 符合 | 正例 `p_cap_exact` / `p_reserve_exact` 断言失败、`n_cap_over` / `n_reserve_over` / `n_truncate_neg_empty` / `n_slotbuf_over` 不报、切片 4 格 `res.len` 未定义（D279）、`STACK_ALLOC_BAD_LENGTH` |
| H02 | `h02_alias_generic.jn` | 2 别名 / 泛型代入 | `type IV = Vec<i64>` 调静态 `IV.with_capacity`；泛型函数体内 `Vec.with_capacity(n)`、`[]T.slice`；`type IS = []i64`；闭包体内 `reserve(-3)` | 9/9 符合（2 个泛型函数不可直接驱动） | 别名 / 泛型正例断言失败、反例不报、切片 `res.len` 未定义 |
| H03 | `h03_receivers.jn` | 3 接收者路径 | 字段接收者 `b.v.insert`、`mut` 形参 `remove`、`heap Vec` 接收者 `truncate`、`Vec<Vec<i64>>` 元素 `reserve`、`as_slice().slice` 链、字段 `.as_slice().slice` | 9/9 符合 | `heap` 接收者 `truncate(-1)` 静默、`reserve` 报 `INDEX_OUT_OF_BOUNDS`、切片未定义 |
| H04 | `h04_shadow.jn` | 4 同名异源 | 用户类型 `Pool` 自带 `new` / `with_capacity` / `reserve` / `truncate` / `insert` / `remove` / `slice` / `at` / `alloc_slice_fill`，全部传负数，取值 -37 | 符合（不误拦） | 符合 |
| H05 | `h05_pair/` | 5 `.jni`/`.jn` 配对 + 2 成员导入 + 3 模块限定 | 配对模块 `case.buf` 的 `.jn` 实现里调内建；从 `case` 经成员导入 + 本地别名、模块限定 `buf.Bag`、导入的类型别名 `V = Vec<i64>` 调用 | 6/6 符合 | 反例都不报、切片未定义（5 格不符） |
| H06 | `h06_arena.jn` | 1 本地 + 2 别名 | `BumpArena.new(上限)` 合法、`new(上限+1)`（基线钳位不报）、别名 `BA.new(-8)`、`alloc_slice_fill(上限+1)`、空切片 `at(0)`、`arena(mut) []T.at(len)`、`arena []T.at(-1)`、`at(len-1)` 取值 4 | 9/9 符合 | `new(上限+1)` 不报；负 cap 报 `OUT_OF_MEMORY`（T14）；`alloc_slice_fill` 报 `ARENA_SLICE_BAD_LENGTH` |
| D282 | `d282_heap_vec_new.jn` | 范围外基线缺陷 | `var h: heap Vec<i64> = new heap Vec.new()`（next/01 正文示例写法）`check` 抛 `TyCoverageError` | 抛 | 抛（基线既有） |

## 返工复核轮追加（2026-11-26，验收对象 `4a6014fb`）

首轮 H01～H06 在 `4a6014fb` 上原样重跑，结果与首轮待验列一致，全部符合。下面两件是撤回变异 M7 / M8 的程序侧，要先在导出副本里改 `.jni` 并跑 `builtin-sync` 才有意义：

| 编号 | 文件 | 前置改动（导出副本） | 期望 | 实测 |
| :-: | :-- | :-- | :-- | :-- |
| R01 | `r01_vec_get_opt_requires.jn` | `vec.jni` 的 `Vec.get_opt` 加 `requires 0 <= i && i < self.len()` | `INDEX_OUT_OF_BOUNDS`（零改 `jrt.ts` 自动生效） | 首轮：静默返回 `null`；返工后：报 `INDEX_OUT_OF_BOUNDS`，`jrt_tests` R1 守卫变红 |
| R02 | `r02_array_get_opt_requires.jn` | `scalars.jni` 的 `[N]T.get_opt` 加同样的 `requires` | 同上 | 返工后：**静默返回 `null`**（表键 `[N]T.get_opt` 与运行期宿主名 `Array` 对不上，台账 `D283`）；`jrt_tests` R1 守卫因键清单不一致变红 |

## 定点复核轮追加（2026-11-26，`D283` 修复，验收对象 `667d3643`）

H01～H06 原样重跑，与上一轮逐格一致。

| 编号 | 文件 | 前置改动（导出副本） | 期望 | 实测 |
| :-: | :-- | :-- | :-- | :-- |
| R02 | `r02_array_get_opt_requires.jn` | `scalars.jni` 的 `[N]T.get_opt` 加 `requires 0 <= i && i < self.len()` | `INDEX_OUT_OF_BOUNDS` | **报 `INDEX_OUT_OF_BOUNDS`**（`Array.get_opt(i) 下标 5 不在 [0, 2)`），`D283` 已修 |
| R03 | `r03_string_slice_requires.jn` | `string.jni` 的 `String.slice` 加 `requires 0 <= start && 0 <= len && start + len <= self.len()` | 内部错误失败关闭（长度口径待 `D170`） | 抛“`jrt 内部错误：内建前置条件 String.slice 需要 self.len()，但宿主 String 尚未提供对齐的运行期长度…`” |
| D287 | `d287_drop_heap_closure_call.jn` | 无 | 范围外基线缺陷 | `check` 零诊断；`run --unchecked` 两格都报 `READ_MOVED`（基线 `59a0b130` 同样零诊断） |
