# T-20261211-s0-slice-ops 返工复核报告（`std.slice.ops`，`-rework1`）

- **复核方：** `claude-acceptance`，2026-12-11
- **复核对象：** 提交 `90ed4a0e`（实现提交 `179a2c19`，编码器 `primary-claude-sonnet-high-rework1`）；merge-base `7a218c86`；基线副本 `/tmp/jenny_orch_export_EQA5L0`（只读，未改动）
- **上一轮：** [`2026-12-11_s0_slice_ops_acceptance.md`](./2026-12-11_s0_slice_ops_acceptance.md)（`MINOR_FIX`：`chunks_mut` 用测试区 `assert` 充当 `R-Std-1` 防线）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。退回条目已根本修复，其余 17 个函数逐字未动，全部门禁、留出探针与契约擦除故障探针都通过。
- **主控事实复用：** FC-5、`jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles`（4/4）、`std_test_cmd`（accepting 7s）直接采用主控实测，未重跑。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff 7a218c86 HEAD -- library/ compiler/ docs/design/ '*.jni'` | `library/` 只有 `library/std/slice/ops.jn`；`.jni` 改动只有验收线上一轮放进 `docs/tests/` 的留出探针；`compiler/`、`docs/design/` 0 改动 | ✅ |
| `diff -rq <基线>/library ./library` | 只多出 `library/std/slice/ops.jn` | ✅ |
| `diff -rq <基线>/compiler/src ./compiler/src` | 无差异 | ✅ |

蓝图契约维持上一轮结论：无缺陷，不需要 `SPEC_RULING`。

## 2. 返工增量审查

`git diff d9515abb HEAD -- library/` 只改了 `chunks_mut` 的开头：删掉 `assert(chunk_size > 0)`，改成 `chunk_size <= 0` 时对 `s` 做一次长度为 `-1` 的内建只读切片并取 `.len()`，注释全英文。

| 核对点 | 结论 |
| :-- | :-- |
| 是否符合 `R-Std-1` 与蓝图“经内建切片操作无条件故障” | ✅ 内建 `slice` 负长度触发 `BAD_LENGTH`，不依赖 `requires`，也不再依赖 `D269` 兼容期 |
| `.jn` 中是否还有 `assert` | ✅ 全文 0 处（编码器在 `report_issue` 里请求复查，已确认） |
| 其余 17 个函数 | ✅ 与上一轮 `d9515abb` 逐字一致（diff 只涉及 `chunks_mut`） |
| 死值绑定会不会被优化掉 | ✅ C99 `--release`（`-O2`）实测仍报 `BAD_LENGTH`（§4） |
| 修法性质 | **根本**（上一轮判为“依赖临时兼容的补丁”的唯一一处已消除） |

## 3. `std_test` 正式验收（双后端双字长 + 留出探针）

命令：`node tools/std_test.ts library/std/slice/ops --stage accepting --c99 --c99-bits32 on --english-only on --holdout docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/holdout_slice_ops.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（10777 ms，commit `90ed4a0e9`） |
| C1 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 | blueprint 4/4，**holdout 6/6**（overfit_gap=0.000） |
| C3 | leaks=0，violations=0，faults=0，timeouts=0 |
| C4 | checked=1，passed=1 |
| C5 | steps=710，**allocs=0**（`max_allocs=0` PASS），perf_notes=[`PERF_CLONE_IN_LOOP`]（契约要求的逐元素 `clone`） |
| C6 | 64 位 bp 4/4、ho 6/6、live=0；**32 位 bp 4/4、ho 6/6、live=0**；ASan+UBSan 启用 |
| R-Std-7 | PASS（hits=0） |

## 4. `R-Std-1` 故障探针

工具同上一轮：[`run_faults.sh`](./2026-12-11_s0_slice_ops_acceptance_probes/run_faults.sh)，F01～F10。

| 场景 | 结果 |
| :-- | :-- |
| 契约生效（验收 worktree） | 20/20 被 `requires` 拦截（`CONTRACT_VIOLATION`），属预期 |
| 契约擦除（`/tmp` 副本删 `ops.jni` 全部 5 行 `requires`） | **20/20 `FAULT_OK`**；F07 `chunks_mut(0)` / F08 `chunks_mut(-1)` 在 `jrt` 与 C99 上均为 `BAD_LENGTH`（上一轮是 `jrt` 测试失败 / C99 `CONTRACT_VIOLATION`）；其余 16 项与上一轮相同 |
| 擦除副本 `fn main` 驱动 `chunks_mut(s, 0)` | `jrt`：`fault BAD_LENGTH`（`ops.jn:95:27`）；C99：`BAD_LENGTH`；C99 `--release`：`BAD_LENGTH` |

## 5. 撤回变异（针对新防线；擦除副本）

| 变异 | 内容 | F07 `chunks_mut(0)` | F08 `chunks_mut(-1)` | 结果 |
| :-- | :-- | :-- | :-- | :-- |
| M1′ | 删掉新防线 | `jrt` 计步超时，C99 死循环（60 s `timeout`） | `INDEX_OUT_OF_BOUNDS` | ✅ 击杀 |
| M9 | 判据改为 `chunk_size < 0`（漏掉 0） | `jrt` 计步超时，C99 死循环 | `BAD_LENGTH` | ✅ 击杀 |

其余函数代码与上一轮逐字一致，上一轮 M2～M7（7/7 非等价击杀）结论继续有效，本轮没有重跑。

## 需留意事项（告知）

- `AF5` 追加状态轨迹：本单实现已改正；`SKILL.md` 补写法和编译器侧 `D269` 收紧仍开放待排期。
- `D458` 仍开放：本单留出探针借 `std` 对 `E0504` 的豁免直接导入 `std.slice.ops`；`D458` 修好后需改经门面（`std.slice` 的 `mod.jn` 尚未实现）或包内路径导入。
- 门禁覆盖面同上一轮：工具链没有契约擦除运行模式，`chunks_mut` / `copy_from_slice` 防线只有擦除态探针能锁住；正式门禁对这两处变异仍然放行。
- 交接单要求的 `--c99-bits32 on` 已在本机（Linux）实跑通过（含 ASan+UBSan）；`docs/plan/todo.md` 第 33 行批次 S0 待办另有“本机 Windows Clang 真 32 位验真”，不在本单交接范围内，留给批次 S0 收口时统一做。
- `docs/plan/todo.md` 第 33 行是整个批次 S0（`std.mem` + `std.slice` 四个子模块）的待办，本单只是其中 1 单，所以没有勾选。

## 流程摩擦

- 无（`-rework1` 返工轮缺当前 `.jn` 上下文的问题，已由编码器上报并经用户决策 Q2 修复 `compiler_loop`，属前序阶段已报，不重复上报）。
