# T-20261211-s0-slice-search 独立验收报告（`std.slice.search`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线），2026-12-11
- **验收对象：** 提交 `664b4b76`（分支 `orch/T-20261211-s0-slice-search`；merge-base `dbe1ed9a`）；实现 `library/std/slice/search.jn`（编码器 `primary-claude-sonnet-high`，Static / Functional Pass@1 均 ✅，自愈 0 轮）
- **基线副本：** `/tmp/jenny_orch_export_3sSC2x`（只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。冻结蓝图合格；`SearchResult` 三个方法与 11 个查找函数全部正确，零分配、防溢出中点、二分类函数实测为对数阶；留出探针 5/5、规模探针 6 组、11 刀撤回变异全部击杀。附注只有覆盖面提醒（见“需留意事项”）。
- **主控事实复用：** FC-5 范围守卫、`jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles`（3/3）、`std_test_cmd`（accepting 6s）直接采用主控实测，未重跑。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --name-only dbe1ed9a..664b4b76 -- '*.jni' library/std/Tapestry.toml library/std/CHECKLIST.md library/std/mod.jni compiler docs/design/specs` | 空 | ✅ 0 字节改动 |
| `diff -rq <基线>/library ./library` | 只多出 `library/std/slice/search.jn` | ✅ |
| 全部改动文件 | `search.jn` + 交接单 / 任务日志 / 编排批次文件（issue、plan、runs） | ✅ 无越界 |

**蓝图契约审阅：** 13 个签名、4 条 `ensures`、表格语义与隐藏测试自洽，没有不可满足的契约或测试缺陷，不需要 `SPEC_RULING`。`binary_search_by` 的 `Less` 表示“元素小于目标”与 Rust 同向，`partition_point` 返回首个 `false` 位置，`lower_bound` / `upper_bound` 与 C++ 定义一致；重复元素时 `binary_search` 允许返回任一匹配下标，蓝图测试和留出探针都按区间判定，没有锁死具体下标。

## 2. `search.jn` 代码审查

| 函数 | 审查结论 |
| :-- | :-- |
| `SearchResult.is_found` / `index` / `clone` | ✅ 两个变体各自穷尽匹配；`clone` 保留变体与下标；没有重声明 `pub enum` |
| `position` / `position_by` / `count_eq` | ✅ `for i in 0..s.len()` 正向扫描，首个命中即返回 |
| `rposition` / `rposition_by` | ✅ `i = len; while i > 0 { i -= 1 ... }`，空切片不进循环、不出现负下标 |
| `binary_search` / `_by` / `_by_key` | ✅ 半开区间 `[lo, hi)`，`mid = lo + (hi - lo) / 2`，`Less → lo = mid + 1`、`Greater → hi = mid`、`Equal` 返回 `Found(mid)`，退出时 `NotFound(lo)` 即插入点；`_by_key` 比较方向为 `key_fn(elem).cmp(target_key)`，与蓝图一致 |
| `partition_point` | ✅ 同一半开区间，`pred` 真则右移；全真返回 `len`、全假返回 `0` |
| `lower_bound` / `upper_bound` | ✅ `lower_bound` 只在 `Less` 时右移，`upper_bound` 只在 `Greater` 时左收，`Equal` 分别归左 / 归右 |

- 没有 `(lo + hi) / 2`；没有硬编码过测；没有 `Vec` / `new` / `heap`（C5 `allocs=0`，`max_allocs=0` 硬预算 PASS）；注释全英文（R-Std-7 `mode=on` 0 命中）；只读参数 `[]T` 上只做下标读取与传给 `pred` / `cmp_elem` / `key_fn`，`UniqueMove` 元素不会被拷贝或移出（H05 零泄漏、C3 `leaks=0`）。
- 本单不涉及 `R-Std-1` 故障防线：蓝图没有 `requires`，所有函数对任意输入（含空切片）都有定义结果，`s[mid]` 的 `mid` 恒在 `[lo, hi) ⊆ [0, len)` 内。

## 3. `std_test` 正式验收（含留出与规模探针，双后端双字长）

命令：`node tools/std_test.ts library/std/slice/search --stage accepting --c99 --c99-bits32 on --c99-sanitize on --english-only on --holdout docs/tests/2026-12-11_s0_slice_search_acceptance_probes/holdout_slice_search.jni --scale-probe docs/tests/2026-12-11_s0_slice_search_acceptance_probes/scale_slice_search.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（17799 ms，commit `664b4b761`） |
| C1 静态 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 正确性 | blueprint 3/3，**holdout 5/5**（overfit_gap=0.000） |
| C3 安全 | leaks=0，violations=0，faults=0，timeouts=0 |
| C4 反向依赖 | checked=1，passed=1 |
| C5 | steps=441，**allocs=0**，perf_notes=[]，scaling 6 组（见 §5） |
| C6 C99 | 64 位 bp 3/3、ho 5/5、live=0；**32 位 bp 3/3、ho 5/5**、live=0；ASan+UBSan 启用；parity_mismatches=[] |
| R-Std-7 | PASS（mode=on，hits=0） |

## 4. 留出探针

目录：[`2026-12-11_s0_slice_search_acceptance_probes/`](./2026-12-11_s0_slice_search_acceptance_probes/)

| ID | 文件 | 覆盖 | 结果 |
| :-- | :-- | :-- | :-- |
| `H01` | `holdout_slice_search.jni` | `Found(0)` / `NotFound(0)` 的 `is_found` / `index`，`Found(i) != NotFound(i)`，`NotFound` 的 `clone` 与 `hash` | ✅ |
| `H02` | 同上 | 单元素、全等（`rposition` 取末位 4）、头尾命中、谓词恒假、闭包谓词、子切片视图上的线性查找与 `count_eq` | ✅ |
| `H03` | 同上 | 长度 0..=9 的严格递增切片：每个命中 `Found(i)`、每个缝隙（含两端外）`NotFound(i)`，三种二分全覆盖；降序 + `neg_key` 的 `binary_search_by_key`；全等切片 | ✅ |
| `H04` | 同上 | 长度 0..=10 的重复段切片（`i / 3`）× 目标 -1..=4：`lower_bound` / `upper_bound` 对照线性计数，`partition_point` 对照两者，`binary_search` 命中落在 `[lb, ub)`、未命中为 `NotFound(lb)`；全真 / 全假边界 | ✅ |
| `H05` | 同上 | `UniqueMove`（`heap` 负载）经 `position_by` / `rposition_by` / `partition_point` / `binary_search_by` / `binary_search_by_key` / `binary_search` / `lower_bound` / `upper_bound` / `position` / `rposition` / `count_eq`，负载完好、零泄漏；`String` 元素的二分与边界 | ✅ |

## 5. 规模探针（`O(log N)` 验证）

文件：`scale_slice_search.jni`。每组在目标模块外构造 `N` 元素有序切片，再固定发 16 次查询；只计目标模块内步数。`control_linear_position` 是区分度对照（找末尾元素的线性查找）。

| 组 | N=64 | 256 | 1024 | 4096 | α（R²） | 分类 |
| :-- | --: | --: | --: | --: | :-- | :-- |
| `scale_binary_search` | 408 | 536 | 664 | 792 | 0.159（0.990） | sublinear_or_const |
| `scale_binary_search_by_key` | 478 | 638 | 798 | 958 | 0.167（0.989） | sublinear_or_const |
| `scale_lower_bound` | 468 | 596 | 724 | 852 | 0.144（0.992） | sublinear_or_const |
| `scale_upper_bound` | 468 | 596 | 724 | 852 | 0.144（0.992） | sublinear_or_const |
| `scale_partition_point` | 371 | 467 | 563 | 659 | 0.138（0.993） | sublinear_or_const |
| `control_linear_position` | 1048 | 4120 | 16408 | 65560 | 0.995（1.000） | linear_or_nlogn |

二分类每把 `N` 放大 4 倍，步数只加一个常数（128 / 160 / 96，即每次查询多 2 轮迭代），是标准的对数阶；对照组严格线性，说明探针有区分度。所有点 allocs=0。

## 6. 撤回变异（`/tmp` 副本，逐刀恢复）

脚本：`run_mutations.py <worktree>`（复制到 `/tmp/jenny_search_mut_*`，排除 `.git` 与 `node_modules`，逐刀改 `search.jn` 后跑 `std_test --stage accepting --no-c99 --holdout ... --scale-probe ...`，结束删除临时目录）。

| 变异 | 内容 | blueprint | holdout | 规模探针 α | 结果 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| M1 | `rposition` 改为正向找首个 | 2/3 | 3/5 | — | ✅ 击杀 |
| M2 | `lower_bound` 误用 `upper_bound` 比较 | 2/3 | 3/5 | — | ✅ 击杀 |
| M3 | `binary_search` 初值 `hi = len - 1`（漏末元素） | 2/3 | 3/5 | — | ✅ 击杀 |
| M4 | `binary_search` 未找到返回 `lo - 1`（错误插入点） | 2/3 | 2/5 | — | ✅ 击杀 |
| M5 | `partition_point` 初值 `hi = len - 1`（破坏全真边界） | **3/3** | 3/5 | — | ✅ 击杀（**只有留出探针 H04/H05 能杀**） |
| M6 | `is_found` 对 `NotFound` 也返回 `true` | 2/3 | 4/5 | — | ✅ 击杀 |
| M7 | `clone` 把 `NotFound` 变成 `Found` | **3/3** | 4/5 | — | ✅ 击杀（**只有留出探针 H01 能杀**） |
| M8 | `binary_search` 退化为 `O(N)` 线性扫描 | **3/3** | **5/5** | `scale_binary_search` 0.159 → **0.992** | ✅ 击杀（**只有规模探针能识别**；门禁本身仍 PASS，见“需留意事项”） |
| M9 | `binary_search_by_key` 比较方向反了 | 2/3 | 3/5 | — | ✅ 击杀 |
| M10 | `upper_bound` 把 `Equal` 归左（变成 `lower_bound`） | 2/3 | 3/5 | — | ✅ 击杀 |
| M11 | `rposition_by` 跳过末元素 | 2/3 | 4/5 | — | ✅ 击杀 |

11/11 击杀（交接单要求 ≥5，并点名的 5 类全部覆盖：M1、M2、M4、M5、M6）。

## 7. 修法性质与补丁普查

本单是新建标准库实现，没有修复项；所有算法都是标准写法，属**根本实现**，没有依赖临时兼容（全文无 `assert`、无 `unsafe`）。本单没有改 `compiler/`，补丁普查无增量；主控事实块没有单列 `patch_census` 数字，本报告不补报。

## 8. 五向 AI 编码摩擦归因

编码器 `primary-claude-sonnet-high` 首轮静态与功能全过，自愈 0 轮，SHR=0，诊断转移只有 `#1:PASS`，issue 台账“暂无”，没有 `report_issue` 记录。本单**没有可归因的编码摩擦**，不新增 `ai_friction.md` 条目。

## 需留意事项（告知）

- **`O(log N)` 契约没有硬门禁：** 蓝图头只声明 `max_allocs=0`，没有 `max_scale_alpha`；规模探针按设计只记录、不拦截。变异 M8（`binary_search` 退化为线性扫描）在 blueprint、holdout、C6 全部通过、`std_test` 总体仍 PASS，只能靠验收线读规模探针的 α（0.159 → 0.992）识别。后续若要锁死复杂度，可在蓝图头加 `max_scale_alpha`（需走人工冻结流程），或把本单规模探针放进 `benchmarks/std_probes/slice_search_scale.jni` 并去掉线性对照组后配 `--max-scale-alpha`。
- **蓝图测试覆盖面：** M5（`partition_point` 全真边界）与 M7（`clone` 的 `NotFound` 变体）在蓝图测试下存活，只有本单留出探针 H01 / H04 / H05 能杀。
- **异构性提醒：** 交接单写的编码方是 `agy-code`，实际编码器是 `primary-claude-sonnet-high`（Claude 系），与本验收线同属一个模型家族，本单“异构双审”实际只做到同家族不同模型。
- 本次留出探针与规模探针直接导入 `pkg` 子模块 `std.slice.search`，依赖台账 [`D458`](../ledger/compiler.md#d458)（`std` 导入跳过 `E0504`）这一既有缺口；`D458` 修好后需改经门面 `std.slice` 导入。

## 流程摩擦

- 无。
