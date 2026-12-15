# T-20261215-s1-1-cmp-mod 独立验收报告（`std.cmp`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线，异构独立验收），2026-12-15
- **验收对象：** 提交 `c55d033c`（分支 `orch/T-20261215-s1-1-cmp-mod`；merge-base `13204718`）；实现 `library/std/cmp/mod.jn`（编码器 `primary-agy-gemini-4-neon-high-pfretry1`，Static / Functional Pass@1 均 ✅，自愈 0 轮）
- **基线副本：** `/tmp/jenny_orch_export_xH3QzK`（只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。冻结蓝图合格，没有不可满足的契约；`Reverse<T>` 的 5 个 trait 实现和 9 个公开函数全部正确，零分配、零泄漏、平手偏向与键求值次数都符合蓝图；`then_ordering` 确实能在编译期求值，结果和运行期一致。留出探针 H01～H05 双后端 5/5、编译期探针 H06 / H06n 符合预期，15 刀撤回变异全部击杀。附注是两条新登记的工具缺陷（`D482`、`D483`）和 32 位原生 C99 没法在本机跑。
- **主控事实复用：** FC-5 范围守卫（零越界）、配对 `jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles --json`（4/4）、`std_test_cmd`（accepting 3s）直接采用主控实测，未重跑。
- **用户决策 Q1（选 B）落实情况：** 冻结蓝图已在 `origin/std/s1-1-cmp-math` 的 `13204718` 修好（夹具改为在 `test` 块内直接构造），本单 merge-base 即该提交；重试编码器带着同一份实现重跑后 C5 `allocs=0` 通过。验收线另外复现了上报的根因，确认是 `std_test` 工具缺陷而不是实现问题（见 §8、`D482`）。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --name-only 13204718 c55d033c` 中匹配 `\.jni$`、`CHECKLIST`、`Tapestry` 的文件 | 空 | ✅ `library/std/cmp/mod.jni`、`library/std/mod.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 与仓内其他 `.jni` 均 0 字节改动 |
| 全部改动文件（7 个） | `library/std/cmp/mod.jn`（新建，101 行）+ 交接单 / 任务日志 / 编排批次文件（decisions、issues、plan、runs） | ✅ 没有改 `compiler/`、`tools/`、`docs/design/specs/` |

**蓝图契约审阅：** 冻结蓝图里 `Reverse<T>` 结构体、5 个 `impl`、9 个函数签名、`clamp` 的 `requires`、`then_ordering` / `then_with` 的 `ensures`、复杂度表和 4 个隐藏测试是自洽的，没有不可满足的契约或测试缺陷，不需要 `SPEC_RULING`。

- `then_ordering` 的 `ensures` 与表格一致；`then_with` 的 `ensures first == Equal || result == first` 是弱化版后置条件，惰性由隐藏测试 `panic_if_called` 锁住。
- `clamp` 的 `requires min_val <= max_val` 擦除后（`--unchecked`）实现仍然只是比较加移动，不存在越界，满足 `R-Std-1`。
- 交接单正文和冻结蓝图有两处文字出入，以蓝图为准，实现也按蓝图写：交接单写 `impl<T: Hash> Hash`，蓝图是 `impl<T: Eq + Hash>`；交接单用形参名 `a` / `b` / `value` / `lo` / `hi`，蓝图是 `v1` / `v2` / `v` / `min_val` / `max_val`。这两处不影响验收，只作记录。

## 2. `mod.jn` 代码审查

| 项 | 审查结论 |
| :-- | :-- |
| `Reverse` 的 `Eq` / `Ord` / `Hash` / `Default` / `Clone` | ✅ `eq` 委托 `self.value.eq(other.value)`；`cmp` 写成 `other.value.cmp(self.value)`，方向正确；`hash` 直接转发，与 `Eq` 相容；`default` 用 `T.default()`；`clone` 逐字段克隆 |
| `min` / `max` | ✅ 只在 `v1.cmp(v2) == Greater` 时取另一侧：`min` 平手返回 `v1`，`max` 平手返回 `v2`；没被返回的 `own` 实参在函数退出时析构（C3 / H02 零泄漏） |
| `clamp` | ✅ 先判 `v < min_val` 返回 `min_val`，再判 `v > max_val` 返回 `max_val`，否则返回 `v`；`v == min_val` 或 `v == max_val` 时返回 `v`，与蓝图“else `v`”一致；最多 2 次比较 |
| `min_by` / `max_by` | ✅ `compare(v1, v2)` 恰好调 1 次，实参顺序与蓝图“iff `compare(v1, v2) == Greater`”一致 |
| `min_by_key` / `max_by_key` | ✅ `key_fn(v1).cmp(key_fn(v2))`，每个实参恰好求值 1 次，先 `v1` 后 `v2`；`K = String` 的临时键无泄漏（H04） |
| `then_ordering` | ✅ `pub const fn`，函数体只用 `match`，没有调用非 `const` 的 `.eq()` / `.cmp()`，符合 `R19 §3.1` 第 2 条 |
| `then_with` | ✅ 只在 `Equal` 臂调用 `f()`，其余两臂直接返回，严格惰性 |

- 全文无 `assert`、无 `unsafe`、无 `new` / `heap` / `Vec`（C5 `allocs=0`）；没有注释，R-Std-7 `mode=on` 0 命中；没有针对测试数据的硬编码。
- 修法性质：本单是新建实现，全部是标准写法，属**根本实现**，没有临时兼容。

## 3. `std_test` 正式验收（含留出探针）

命令：`node tools/std_test.ts library/std/cmp/mod --stage accepting --c99 --c99-bits32 auto --c99-sanitize on --english-only on --holdout docs/tests/2026-12-15_s1_1_cmp_mod_acceptance_probes/holdout_cmp_mod.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（3569 ms，commit `c55d033ca`） |
| C1 静态 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 正确性 | blueprint 4/4，**holdout 5/5**（overfit_gap=0.000） |
| C3 安全 | leaks=0，violations=0，faults=0，minor=0，timeouts=0 |
| C4 反向依赖 | checked=1，passed=1 |
| C5 | steps=99，**allocs=0**（`max_allocs=0` 硬预算 PASS），perf_notes=[] |
| C6 C99 | 64 位 bp 4/4、ho 5/5、live=0，ASan + UBSan 启用；**32 位 skipped_no_toolchain**（宿主 linux/arm64，没有 32 位原生 C 工具链） |
| R-Std-7 | PASS（mode=on，hits=0） |

- `--c99-bits32 on` 实测失败关闭：“已指定 --c99-bits32 on，但当前宿主（linux/arm64）不具备 32 位原生 C 工具链”；`jenny run --backend=c99 --target-bits=32` 同样因缺 `bits/wordsize.h` 编不过运行时。所以 32 位只在 jrt 参考后端上验证（见下）。
- 32 位 jrt 补充：`jenny run holdout_cmp_mod.jni --strict-handles --gc-policy=forbid --target-bits=32` 5/5 通过（64 位同样 5/5）；`jenny check library/std/cmp/mod.jn --gc-policy=forbid --target-bits=32` 零诊断。

## 4. 留出探针

目录：[`2026-12-15_s1_1_cmp_mod_acceptance_probes/`](./2026-12-15_s1_1_cmp_mod_acceptance_probes/)

| ID | 文件 | 覆盖 | 结果 |
| :-- | :-- | :-- | :-- |
| `H01` | `holdout_cmp_mod.jni` | 7 个 `i64` 取值（含 `i64.MIN` / `i64.MAX`）两两、三三组合：`Reverse` 比较恰为原序取反、反对称、`<` / `<=` 传递、`Eq` 与 `Hash` 相容且 `hash` 等于内层值的 `hash`；`Reverse<String>` / `Reverse<bool>` 的 `Default` 与 `Clone`；嵌套 `Reverse<Reverse<i64>>` 回到原序 | ✅ |
| `H02` | 同上 | `min` / `max` / `clamp` 极值；`UniqueMove`（`heap` 负载）实参在严格大小和平手时究竟返回哪个对象（看 `tag` 与负载）；`lo == hi` 时 `v < lo`、`v > hi` 两侧；`v == lo < hi`、`lo < v == hi` 返回 `v`；`String` 实参；零泄漏 | ✅ |
| `H03` | 同上 | `min_by` / `max_by` 用计数闭包确认 `compare` 恰调 1 次、第一个实参是 `v1`；比较器返回 `Less` / `Equal` / `Greater` 三种时的取舍 | ✅ |
| `H04` | 同上 | `min_by_key` / `max_by_key` 对 `UniqueMove` 实参恰求值 2 次、先 `v1` 后 `v2`（记录顺序 `12`）；`K = String`（需析构的键）平手偏向与零泄漏；`x * x` 键的严格与平手情形 | ✅ |
| `H05` | 同上 | `then_ordering` 3×3 全表对照参考实现；`then_with` 用捕获闭包计数：`Less` / `Greater` 时 0 次、`Equal` 时恰 1 次；`then_with` 组合出的二元组字典序比较 | ✅ |
| `H06` | `ctfe_then_ordering.jn` | 跨模块 `pub const fn then_ordering` 在三种编译期位置求值：顶层 `const`（4 个）、定长数组长度 `[N_LEN]i64`、内联 `const { ... }`（2 个）；本地 `const fn table()` 在编译期遍历 3×3 全表，结果与运行期 `runtime_table()` 一致且等于期望编码 87807。不一致时越界故障 | ✅ jrt 64 / 32 位 pass；C99 64 位返回 0 |
| `H06n` | `ctfe_then_with_not_const.jn` | `then_with` 是普通 `pub fn`，放进 `const { ... }` 必须被拒 | ✅ `E0355_SPIN_EVAL_ERROR`“`const { ... }` 禁止调用非 `const` 函数 `then_with`（R19 §3.2）” |

- H06 的区分度已自证：把期望编码改成 87806 后 jrt 报 `INDEX_OUT_OF_BOUNDS: 下标 5`、C99 报 `[jenny_rt FAULT] INDEX_OUT_OF_BOUNDS`。撤回变异 M7 进一步说明编译期求值读的是 `.jn` 的真实函数体（§5）。
- 探针里刻意不直接读 `Reverse` 的 `value` 字段，改用与新构造值做 `Eq` 比较：`std_test` 留出静态检查会对这种字段读取误报 `E0348`（`D483`）。初稿（含字段读取）用 `jenny run --strict-handles` 跑 64 / 32 位都是 5/5，说明实现本身没问题。

## 5. 撤回变异（`/tmp` 副本，逐刀恢复）

脚本：`run_mutations.py <worktree>`（复制到 `/tmp/jenny_cmp_mut_*`，排除 `.git` 与 `node_modules`，逐刀改 `mod.jn` 后跑 `std_test --stage accepting --no-c99 --holdout holdout_cmp_mod.jni`，再跑 H06；结束删除临时目录）。全部 15 刀用时 55 s。

| 变异 | 内容 | C1 | blueprint | holdout | H06 | 结果 |
| :-- | :-- | :-: | :-: | :-: | :-: | :-- |
| M1 | `min` 平手返回 `v2` | 0 | 3/4 | 4/5（H02） | pass | ✅ 击杀 |
| M2 | `max` 平手返回 `v1` | 0 | 3/4 | 4/5（H02） | pass | ✅ 击杀 |
| M3 | `Reverse.cmp` 漏掉取反 | 0 | 3/4 | 4/5（H01） | pass | ✅ 击杀 |
| M4 | `min_by_key` 求值 4 次键（结果不变） | 0 | 3/4 | 4/5（H04） | pass | ✅ 击杀 |
| M5 | `max_by_key` 求值 4 次键（结果不变） | 0 | 3/4 | 4/5（H04） | pass | ✅ 击杀 |
| M6 | `then_with` 提前调用 `f`（破坏短路） | 0 | 3/4 | 4/5（H05） | pass | ✅ 击杀 |
| M7 | `then_ordering` 在 `Equal` 时忽略 `second` | 0 | 3/4（`ensures` 违例） | 4/5（H05） | **check 失败**：4 × `E0355`（编译期 `ensures` 违例）+ 1 × `E0345`（`[N_LEN]` 长度变成 2） | ✅ 击杀 |
| M8 | `then_ordering` 去掉 `const` | 1（`E0114_BLUEPRINT_SIGNATURE_MISMATCH`） | — | — | check 失败 | ✅ 击杀 |
| M9 | `clamp` 在 `v == min_val` 时返回 `min_val` | 0 | 3/4 | 4/5（H02） | pass | ✅ 击杀 |
| M10 | `clamp` 在 `v == max_val` 时返回 `max_val` | 0 | 3/4 | 4/5（H02） | pass | ✅ 击杀 |
| M11 | `min_by` 改调 `compare(v2, v1) == Less`（反对称比较器下结果不变） | 0 | **4/4** | 4/5（H03） | pass | ✅ 击杀（**只有留出探针能杀**） |
| M12 | `max_by` 平手返回 `v1` | 0 | 3/4 | 4/5（H03） | pass | ✅ 击杀 |
| M13 | `Reverse.hash` 结果异或 1 | 0 | 3/4 | 4/5（H01） | pass | ✅ 击杀 |
| M14 | `min_by_key` 先求 `key(v2)` 再求 `key(v1)` | 0 | **4/4** | 4/5（H04） | pass | ✅ 击杀（**只有留出探针能杀**） |
| M15 | `then_with` 在 `Equal` 时不调 `f`、直接返回 `Equal` | 0 | 3/4 | 4/5（H05） | pass | ✅ 击杀 |

15/15 击杀。交接单点名的 5 类全覆盖：平手偏向（M1、M2、M12）、`Reverse.cmp` 漏取反（M3）、键重复求值（M4、M5）、`then_with` 提前求值（M6）、`then_ordering` 去 `const` 或逻辑反转（M8、M7）。

## 6. 补丁普查与健全性

本单没有改 `compiler/` 或 `tools/`，补丁普查无增量；主控事实块没有单列 `patch_census` / `impact_scan` / `fuzz` 数字，本报告不补报。留出探针没有发现内存或类型健全性缺陷，`soundness_defects = 0`。

## 7. 新登记台账

| 编号 | 摘要 | 与本单关系 |
| :-- | :-- | :-- |
| [`D482`](../ledger/compiler.md#d482) | `std_test` C5 把蓝图 `jenny_test` 围栏里的顶层辅助函数当成目标模块代码，夹具的堆分配被计入 `max_allocs` | 就是编码器上报 `CONTRACT_CONFLICT` 的根因；蓝图侧已在 `13204718` 绕开，工具根因未修 |
| [`D483`](../ledger/compiler.md#d483) | `std_test --holdout` 静态检查对导入 `std` 泛型结构体的字段读取误报 `E0348`（解构误报 `E0320`），同一文件 `jenny check` / `run` 正常 | 基线 `13204718` 同样复现，与本单实现无关；本单探针已绕开 |
| [`AF7`](../ledger/ai_friction.md#af7) | 蓝图测试区辅助函数的分配被算进目标模块，编码器只能停单上报 | 本单五向归因（`COMPILER_DEFECT`，随 `D482` 关闭） |

`D482` 复现：在临时副本把 `mod.jni` 换回 `13204718^` 版（夹具由测试区顶层函数 `make_box` 构造），实现 `mod.jn` 不动，`std_test --stage accepting --no-c99` 得到 C5 `allocs=21`，两条 `max_allocs` 超标（13 次、8 次），数字和编码器上报一字不差；换回现行蓝图即 `allocs=0`。

## 8. 五向 AI 编码摩擦归因

| 编码器 | Static@1 | Func@1 | 自愈 | 诊断转移 | 归因 |
| :-- | :-: | :-: | :-: | :-- | :-- |
| `primary-agy-gemini-4-neon-high` | ✅ | ✅ | 0 / 0 | `#1:PASS` | 实现一次写对；预检 C5 因 `D482` 误判超标被打回 |
| `primary-agy-gemini-4-neon-high-pfretry1` | ✅ | ✅ | 0 / 0 | `#1:REPORT_ISSUE(CONTRACT_CONFLICT) -> #1:PASS` | 上报内容属实（验收线已复现）；没有去改实现硬凑预算，处理得当。归因 `COMPILER_DEFECT`（`D482`，`std_test` 工具侧），登记 `AF7` |

编码器是 Gemini 系，验收线是 Claude 系，本单异构双审成立。没有 `SKILL_GAP`、`DIAG_RECIPE_WEAK`、`SPEC_FRICTION` 或 `MODEL_FLOOR` 类摩擦。

## 需留意事项（告知）

- **新登记台账 `D482`、`D483`、`AF7`**（均 🟡 Minor，开放，见 §7）。`D482` 修好前，人工写蓝图时不要在 `jenny_test` 顶层辅助函数里做堆分配（夹具直接写进 `test` 块），否则零分配实现会被 C5 误判超标；`D483` 修好前，留出探针读导入 `std` 结构体的字段会被误拒。
- **32 位原生 C99 没跑：** 验收宿主是 linux/arm64，没有 32 位原生 C 工具链，C6 32 位为 `skipped_no_toolchain`，`--c99-bits32 on` 失败关闭。32 位只在 jrt 上验证（留出 5/5、H06 pass、`check --target-bits=32` 零诊断）。按 `R-Std-6`，`std.cmp` 升 `Production` 前要在有 32 位工具链的宿主上用 `--c99-bits32 on` 复验。
- **蓝图测试覆盖面：** M11（`min_by` 调 `compare(v2, v1)`）和 M14（`min_by_key` 先求 `v2` 的键）在蓝图测试下存活，只有本单留出探针 H03 / H04 能杀。M14 锁的是“先 `v1` 后 `v2`”的求值顺序，依据是蓝图表格“exactly once per argument (`v1`, `v2`)”和交接单“先 `ka = key_fn(a)` 再 `kb = key_fn(b)`”，蓝图正文没有单独写成硬要求；以后如果要放宽求值顺序，需要同步调整 H04。
- **留出探针的 C5 不计预算：** `std_test` C5 只对蓝图用例套 `max_allocs`（`source=blueprint`），留出探针的分配不进预算判定。本单零分配由蓝图用例与代码审查共同确认。
- **交接单与冻结蓝图的文字出入**（`Hash` 约束、形参名，见 §1）以蓝图为准，实现与蓝图一致，不影响验收。
- `docs/plan/todo.md` 里只有整个批次 S1 的总待办（第 49 行），没有本单单独的待办行，所以本次没有勾选。

## 流程摩擦

- `std_test --holdout` 的留出静态检查对导入 `std` 结构体的字段读取误报 `E0348`（`D483`），而同一文件 `jenny check` / `jenny run` 正常。验收线只好写脚本复刻 `checkHoldoutStatic` 拿到行号，再把探针里的字段读取改成 `Eq` 比较绕过去。
- `jenny run --fn` 在 jrt 后端不显示也不校验函数返回值（返回非 0 仍记 `pass`，只有 C99 会打印返回值）。H06 只好改成“不一致就越界故障”的哨兵写法，才能在两个后端都判出对错。
