# T-20261211-s0-slice-ops 独立验收报告（`std.slice.ops`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 异构独立验收线），2026-12-11
- **验收对象：** 提交 `d9515abb`（分支 `orch/T-20261211-s0-slice-ops`；merge-base `6a2115d6`）；实现 `library/std/slice/ops.jn`（编码器 `primary-claude-sonnet-high-pfretry1`）
- **基线副本：** `/tmp/jenny_orch_export_j3PFN0`（只读，未改动）
- **结论：** **退回小修（`MINOR_FIX`，退回 `IMPLEMENTING`）**。冻结蓝图合格，17 个函数实现正确；唯一缺陷是 `chunks_mut` 的 `R-Std-1` 防线写成了测试区内建 `assert`，不符合规范与蓝图写明的防线方式。
- **主控事实复用：** FC-5 范围守卫、`jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles`（4/4）、`std_test_cmd`（accepting 7s）直接采用主控实测，未重跑。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff 6a2115d6 d9515abb -- '*.jni' library/std/Tapestry.toml library/std/CHECKLIST.md compiler/ tools/ docs/design/` | 只有 `library/std/slice/ops.jn` 新增 178 行，其余 0 字节 | ✅ |
| `diff -rq <基线>/library ./library` | 只多出 `library/std/slice/ops.jn` | ✅ |
| 全部改动文件 | `ops.jn` + 交接单 / 任务日志 / 编排批次文件（决策单、issue、plan、runs） | ✅ 无越界 |

**蓝图契约审阅：** 18 个签名、`requires` / `ensures` 与表格说明自洽，没有不可满足的契约或隐藏测试缺陷，不需要 `SPEC_RULING`。覆盖面提醒（不算缺陷）：蓝图测试里 `dedup_by_in_place` 用的是对称谓词 `same_mod10`，锁不住“`same(prev_kept, candidate)` 实参顺序”；本次留出探针 `H05` 已补上（见 §4 变异 M6）。

## 2. `ops.jn` 代码审查

| 函数 | 审查结论 |
| :-- | :-- |
| `first` / `last` / `contains` / `starts_with` / `ends_with` / `mismatch` | ✅ 先比长度再逐元素比较，`mismatch` 用短路 `while`；空切片和长短不一都正确 |
| `strip_prefix` / `strip_suffix` | ✅ 复用 `starts_with` / `ends_with`，零拷贝 `s.slice(...)` 视图 |
| `split_at` | ✅ `s.slice(0, mid)` + `s.slice(mid, len - mid)`，非法 `mid` 由内建切片无条件故障（擦除实测 `BAD_LENGTH` / `INDEX_OUT_OF_BOUNDS`） |
| `split_first_mut` | ✅ 空返回 `null`，否则 `split_at_mut(1)` |
| `chunks_mut` | ❌ **`assert(chunk_size > 0)`（第 93 行）**，详见 §2.1；循环体本身（`var rest` + `split_at_mut(n)` + `rest = tail`）正确 |
| `reverse` | ✅ 双指针 `swap`，空切片 `j = -1` 不进循环 |
| `rotate_left` | ✅ 三次反转；`reverse_halves` 里的 `split_at_mut(mid)` 无条件校验 `mid`，子视图在助手作用域结束时释放 |
| `rotate_right` | ✅ 先 `s.slice(0, k).len()` 校验 `k` 再算 `len - k`，委托 `rotate_left` |
| `fill` / `copy_from_slice` | ✅ 逐元素 `clone()`；`copy_from_slice` 用 `src.slice(0, dst.len())` 和 `dst.slice_mut(0, src.len())` 两个方向各挡一种不等长，擦除实测两向都是 `INDEX_OUT_OF_BOUNDS` |
| `dedup_in_place` / `dedup_by_in_place` | ✅ 只用 `swap` 压缩，和 `s[kept - 1]`（最后保留元素）比较，保留每段首元素，被挤出的重复项仍有效地留在 `s[result..]`；支持 `UniqueMove` |

没有硬编码过测、没有绕开契约、没有堆分配（C5 `allocs=0`）、注释全英文（R-Std-7 0 命中），没有句柄或内存隐患（C3 / C6 `live=0`）。

### 2.1 缺陷：`chunks_mut` 用测试区 `assert` 充当 `R-Std-1` 防线

- **规范依据：** `R05 §2.1`（`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` 第 72 行）：`assert(c)` 是**测试区内建**，“`jenny_decl` 与 `.jn` 中无此内建名”，失败算测试失败，“不属 `R04 §6` 故障，不进生产代码”。
- **蓝图与交接单要求：** `ops.jni` 表格写明“`.jn` MUST unconditionally fault if `chunk_size <= 0`”，并限定防线经“built-in non-erasable slice operations (`slice`, `slice_mut`, `split_at_mut`)”；`R-Std-1` 允许的方式是返回 `T?`、`! DomainError` 或触发内建 `INDEX_OUT_OF_BOUNDS` / `BAD_LENGTH`；交接单给的写法是 `val _: mut []T = s.slice_mut(0, -1)`。
- **为什么编译通过：** 编译器因台账 [`D269`](../ledger/compiler.md#d269)（历史驱动测试兼容债，开放）仍放行 `.jn` 裸 `assert`。`D269` 收紧后，该文件会直接报 `E0347`。
- **实测后果（剥离 `requires` 模拟契约擦除，§5 F07/F08）：** `jrt` 报“assert 失败”（测试失败，**没有故障码**），C99 报 `CONTRACT_VIOLATION`；两后端归类不一致，也都不是 `R-Std-1` 列出的内建故障。执行确实会停下，不会死循环，但防线依赖一项临时兼容。
- **修法性质判定：** 当前写法属**依赖临时兼容的补丁**，不是根本防线。根本修法已在 `/tmp` 副本实测可行：改成 `if chunk_size <= 0 { val _: mut []T = s.slice_mut(0, -1) }`，`check` 零诊断；`std_test accepting --c99 --holdout` PASS（blueprint 4/4，holdout 6/6）；擦除态 F07/F08 在 `jrt` 和 C99 上都报 `BAD_LENGTH`。

## 3. `std_test` 正式验收（含留出探针，双后端双字长）

命令：`node tools/std_test.ts library/std/slice/ops --stage accepting --c99 --c99-bits32 on --english-only on --holdout docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/holdout_slice_ops.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（10894 ms，commit `d9515abb6`） |
| C1 静态 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 正确性 | blueprint 4/4，**holdout 6/6**（overfit_gap=0.000） |
| C3 安全 | leaks=0，violations=0，faults=0，timeouts=0 |
| C4 反向依赖 | checked=1，passed=1 |
| C5 | steps=710，**allocs=0**（`max_allocs=0` 硬预算 PASS），perf_notes=[`PERF_CLONE_IN_LOOP`]（`fill` / `copy_from_slice` 契约本身要求逐元素 `clone`，属合理参考标签） |
| C6 C99 | 64 位 bp 4/4、ho 6/6、live=0；**32 位（`--c99-bits32 on`）bp 4/4、ho 6/6**、live=0；ASan+UBSan 启用；parity_mismatches=[] |
| R-Std-7 | PASS（hits=0） |

## 4. 留出探针

目录：[`2026-12-11_s0_slice_ops_acceptance_probes/`](./2026-12-11_s0_slice_ops_acceptance_probes/)

| ID | 文件 | 覆盖 | 结果 |
| :-- | :-- | :-- | :-- |
| `H01` | `holdout_slice_ops.jni` | 单元素查询、前后缀与 `s` 等长或更长、`mismatch` 末位不同与单侧为空、`String` 元素的 `first` / `last` / `contains` | ✅ |
| `H02` | 同上 | `strip_*` 剥成空、长于 `s`、中段不命中；长度 0..=7 的每个 `mid` 做 `split_at` 内容核对；单元素 `split_first_mut` 写穿 | ✅ |
| `H03` | 同上 | `chunks_mut` 块长 1 / 整除 3 / 等于长度 / 大于长度 / 非整除 4 的块长序列与写穿 | ✅ |
| `H04` | 同上 | 长度 0..=9 × 每个 `mid` 0..=n：`rotate_left` / `rotate_right` 按下标公式核对、左右旋往返恒等；奇偶长度 `reverse`，且不越出子切片 | ✅ |
| `H05` | 同上 | `dedup_in_place` 全同 / 全异 / 交错，置换性（总和与计数守恒）；`dedup_by_in_place` 非对称谓词锁定 `same(prev_kept, candidate)` 实参顺序，并区分“和最后保留元素比”与“和前一元素比”；单元素不调谓词 | ✅ |
| `H06` | 同上 | `UniqueMove`（`heap` 负载）8 元素去重保留首元素、每个 `k` 往返旋转、`split_first_mut` 后对尾段 `reverse`；`String` 的 `fill` / `copy_from_slice` 与空切片；零泄漏 | ✅ |
| `F01`～`F10` | `faults/*.jni` + `run_faults.sh` | `split_at` / `rotate_left` / `rotate_right` 的 `-1` 与 `len+1`，`chunks_mut` 的 `0` 与 `-1`，`copy_from_slice` 的源短 / 源长 | 见 §5 |
| `x_d458` | `x_d458_std_pkg_vis/` | 外部包直接导入 `std` 的 `pkg` 子模块（台账 `D458`） | 复现，零诊断 |

## 5. `R-Std-1` 故障探针（契约生效 / 契约擦除）

工具链里没有“擦除 `requires`”的运行模式（`jenny run --unchecked` 只跳过检查器，`requires` 在 `jrt` 和 C99 上照样运行期检查），因此在 `/tmp` 副本中删掉 `ops.jni` 全部 5 行 `requires` 来模拟擦除（`run_faults.sh <副本> erase`；脚本拒绝在 `/tmp` 外擦除）。判据：必须是 `FAULT_OK`（`INDEX_OUT_OF_BOUNDS` / `BAD_LENGTH`）；`PASS`、`TIMEOUT`、`FAIL_NOT_BUILTIN_FAULT` 都不满足 `R-Std-1`。

| 探针 | 契约生效（`jrt` / C99） | 契约擦除 `jrt` | 契约擦除 C99 |
| :-- | :-- | :-- | :-- |
| F01 `split_at(-1)` | `requires` 拦截 / `CONTRACT_VIOLATION` | ✅ `BAD_LENGTH` | ✅ `BAD_LENGTH` |
| F02 `split_at(6)` | 同上 | ✅ `INDEX_OUT_OF_BOUNDS` | ✅ `INDEX_OUT_OF_BOUNDS` |
| F03 / F04 `rotate_left(-1 / 6)` | 同上 | ✅ `INDEX_OUT_OF_BOUNDS` | ✅ `INDEX_OUT_OF_BOUNDS` |
| F05 `rotate_right(-1)` | 同上 | ✅ `BAD_LENGTH` | ✅ `BAD_LENGTH` |
| F06 `rotate_right(6)` | 同上 | ✅ `INDEX_OUT_OF_BOUNDS` | ✅ `INDEX_OUT_OF_BOUNDS` |
| **F07 `chunks_mut(0)`** | 同上 | ❌ **assert 失败（测试失败，无故障码）** | ❌ **`CONTRACT_VIOLATION`** |
| **F08 `chunks_mut(-1)`** | 同上 | ❌ 同 F07 | ❌ 同 F07 |
| F09 `copy_from_slice` 源短 | 同上 | ✅ `INDEX_OUT_OF_BOUNDS` | ✅ `INDEX_OUT_OF_BOUNDS` |
| F10 `copy_from_slice` 源长 | 同上 | ✅ `INDEX_OUT_OF_BOUNDS` | ✅ `INDEX_OUT_OF_BOUNDS` |

另用 `fn main` 驱动在擦除副本上复核 `chunks_mut(s, 0)`：`jenny run --fn main` 报“fail assert 失败”，C99（含 `--release`）报 `[jenny_rt FAULT] CONTRACT_VIOLATION ... assertion failed`。

## 6. 撤回变异（`/tmp` 副本，逐刀恢复）

`std_test` 列跑 `--stage accepting --no-c99 --holdout holdout_slice_ops.jni`（契约生效）；故障列在擦除副本上跑 `run_faults.sh`。

| 变异 | 内容 | blueprint | holdout | 擦除故障探针 | 结果 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| M1 | 删掉 `chunks_mut` 的 `chunk_size` 防线 | 4/4 | 6/6 | F07：`jrt` 计步超时（1,000,000），C99 真实死循环（60 s `timeout`） | ✅ 击杀（只有擦除探针能杀） |
| M2 | `rotate_right` 方向反了（`rotate_left(s, count)`） | 2/4 | 4/6 | — | ✅ 击杀 |
| M3 | `dedup_in_place` 改为保留每段末元素 | 3/4 | 5/6 | — | ✅ 击杀 |
| M4 | 撤掉 `copy_from_slice` 不等长防线 | 4/4 | 6/6 | F10 两后端 `PASS`（静默截断） | ✅ 击杀（只有擦除探针能杀） |
| M5 | `mismatch` 漏比末位（`limit - 1`） | 3/4 | 5/6 | — | ✅ 击杀 |
| M6 | `dedup_by_in_place` 谓词实参顺序对调 | **4/4** | 5/6 | — | ✅ 击杀（**只有留出探针 H05 能杀**） |
| M7 | `dedup_by_in_place` 改和前一元素比 | 3/4 | 5/6 | — | ✅ 击杀 |
| M8 | 删掉 `rotate_right` 的 `k` 前置校验 | 4/4 | 6/6 | F05 / F06 仍是 `INDEX_OUT_OF_BOUNDS` | 等价变异：`rotate_left` 的 `split_at_mut` 两向兜住，不计存活 |

非等价变异 7/7 击杀（交接单要求 ≥5）。

## 7. 修法性质与补丁普查

| 修法 | 性质 |
| :-- | :-- |
| `split_at` / `rotate_left` / `rotate_right` / `copy_from_slice` 的内建切片防线 | 根本 |
| `chunks_mut` 的 `assert(chunk_size > 0)` | **依赖临时兼容（`D269`）的补丁**，退回改为内建切片故障 |

本单没有改 `compiler/`，补丁普查无增量；主控事实块没有单列 `patch_census` 数字，本报告不补报。

## 8. 退回条目

1. `chunks_mut`：删掉 `assert(chunk_size > 0)`，改用内建、不可擦除的切片操作在 `chunk_size <= 0` 时无条件故障（例如 `if chunk_size <= 0 { val _: mut []T = s.slice_mut(0, -1) }`，触发 `BAD_LENGTH`）；`.jn` 任何位置都不得用 `assert`。
2. 其余 17 个函数保持不变。复验判据：契约擦除态 F07/F08 在 `jrt` 和 C99 上都是 `BAD_LENGTH` / `INDEX_OUT_OF_BOUNDS`；`std_test accepting` 双字长与留出探针仍全绿。

## 需留意事项（告知）

- 新登记台账 `AF5`（`SKILL_GAP` / `COMPILER_DEFECT`）：生产 `.jn` 误用测试区 `assert` 作 `R-Std-1` 防线；`SKILL.md` `R-Std-1` 条缺“标量前置条件怎样无条件触发内建故障”的写法和 `assert` 禁用提示。
- `D269` 追加状态轨迹：影响已外溢到标准库生产代码；建议收紧前先扫 `library/` 下 `.jn` 的裸 `assert`（当前只有本文件第 93 行一处）。
- 新登记台账 `D458`（编译器既有缺口，非本单引入）：`package.ts` 对 `std` 导入整体跳过 `E0504` 判定，外部包可直接导入 `std.slice.ops` 等 `pkg` 子模块。本次留出探针恰好借这条路径直接导入 `std.slice.ops`；`D458` 修好后，`std` 子模块的留出探针需改经门面（`std.slice` 的 `mod.jn` 尚未实现）或包内路径导入。
- 门禁覆盖面：工具链没有契约擦除运行模式，`R-Std-1` 防线只能靠在副本里删 `requires` 模拟验证；M1 / M4 两刀在正常门禁（blueprint + holdout + C6）下全部存活，只有擦除态探针能杀。
- 蓝图测试覆盖面：`dedup_by_in_place` 的实参顺序只有留出探针 `H05` 锁住（M6）。

## 流程摩擦

- 交接单 §2 第 2 条要求实测“`--unchecked` 下非法输入必触发故障”，但 `jenny run/test --unchecked` 只跳过检查器、不擦除 `requires`，工具链也没有其他擦除模式；改为在 `/tmp` 副本删除 `ops.jni` 的 `requires` 行模拟擦除（`run_faults.sh erase`）。
