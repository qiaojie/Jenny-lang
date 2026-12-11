# T-20261211-s0-slice-sort 独立验收报告（`std.slice.sort`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线），2026-12-11
- **验收对象：** 提交 `3e036d18`（分支 `orch/T-20261211-s0-slice-sort`；merge-base `b1739069`）；实现 `library/std/slice/sort.jn`（编码器 `primary-claude-sonnet-high`，Static / Functional Pass@1 均 ❌，编译自愈 1 轮，揭盲自愈 0 轮）
- **基线副本：** 首轮 `/tmp/jenny_orch_export_hDNgF2`，续跑轮 `/tmp/jenny_orch_export_Akr5Sy`（均只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。冻结蓝图合格；9 个函数实现全部正确：Introsort（三数取中 + Hoare 划分 + 深度 `2·(⌊log₂n⌋+1)` 触顶转 Heapsort + `≤16` 插入排序）只用 `s.swap`、零分配；稳定排序走 `Vec<isize>` 下标自底向上归并 + 原地轮换置换，`T` 不拷贝、不移出。28 条留出用例在 `jrt` 与 C99 64/32 位（ASan+UBSan）全部通过、`live=0`；规模探针证实所有排序都是 `O(N log N)`，包括专门针对本实现生成的“三数取中杀手”输入；11 刀撤回变异全部击杀。附注是覆盖面与工具提醒，另新登记编译器误报 `D460` 和摩擦 `AF6`（见“需留意事项”）。
- **主控事实复用：** FC-5 范围守卫、`jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles`（3/3）、`std_test_cmd`（accepting 7s）直接采用主控实测，未重跑。
- **续跑说明：** 首轮会话在变异 M3 上超时（规模探针在 2 亿步单点预算下空转，见既有台账 `D459`），用户裁定 Q1 选 A 续跑，并要求不重跑变异和 2 亿步规模探针。本报告的变异与规模数据都来自首轮实测记录（`/tmp/acc_sort_gen/mut.log` 与会话记录）。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --stat b1739069 3e036d18 -- '*.jni' library/std/Tapestry.toml library/std/CHECKLIST.md CHECKLIST.md` | 空 | ✅ 0 字节改动（含 `sort.jni`、`mod.jni` 和仓内所有 `.jni`） |
| `diff -rq <基线>/library ./library` | 只多出 `library/std/slice/sort.jn` | ✅ |
| `diff -rq <基线>/compiler/src ./compiler/src`、`diff -rq <基线>/docs/design/specs ./docs/design/specs` | 均一致 | ✅ |
| 全部改动文件（6 个） | `sort.jn` + 交接单 / 任务日志 / 编排批次文件（issues、plan、runs） | ✅ 无越界 |

**蓝图契约审阅：** 9 个签名、复杂度表与 3 条隐藏测试互相一致，没有不可满足的条款，不需要 `SPEC_RULING`。对 `is_sorted_by` 的“没有相邻对返回 `Greater` 即为真”、`sort_by` 的“`Equal` 保持原下标顺序”、`sort*` 的“`T` 不需要 `Clone` / `NonView`”都能实现，本实现也做到了。蓝图头没有 `max_allocs` / `max_scale_alpha` 元数据，所以零分配和 `O(N log N)` 只能靠验收线的探针检查，门禁本身不拦截（见“需留意事项”）。

## 2. `sort.jn` 代码审查

| 部分 | 审查结论 |
| :-- | :-- |
| `is_sorted` / `_by` / `_by_key` | ✅ `i` 从 1 到 `len-1`，只在 `Greater` 时返回假，相等相邻放行；空切片和单元素不进循环 |
| `sort_unstable_by` | ✅ `n < 2` 直接返回；深度预算 `2·(isize.BITS − leading_zeros(n)) = 2·(⌊log₂n⌋+1)`，略高于交接单的 `2⌊log₂n⌋`，仍是对数级 |
| `introsort_range` | ✅ 只递归较小一侧，较大一侧循环处理，栈深 `O(log N)`；预算用完转 `heapsort_range` |
| `move_median_to_front` | ✅ 逐项推演：三种大小关系下 `s[lo]` 都是首 / 中 / 尾三者的中位数 |
| `partition_range` | ✅ 两侧扫描都受 `i <= j` 约束且遇相等就停，全等输入被对半切开；退出时 `s[j] <= pivot`（`j` 落在 `[lo, i)` 的已划分区或等于主元位），`swap(lo, j)` 后不变式成立；比较器不一致时也不会越界（H06 实测） |
| `heapsort_range` / `sift_down` | ✅ 建堆从 `count/2 − 1` 下沉；`root < count/2` 保证 `2·root+1 < count`，子节点下标不越界，32 位也不溢出 |
| `insertion_sort_range` | ✅ `j > lo` 守卫，只用 `swap` |
| `sort_by` 下标归并 | ✅ `mid` / `hi` 用 `width < n − lo` 形式取上限，不溢出；`merge_runs` 只在 `Greater` 时取右段，左段赢平局，所以稳定；每轮把 `scratch` 拷回 `order` |
| 轮换置换 | ✅ 推演：位置 `i` 拿到原 `order[i]` 处的元素，每个环最小下标作起点，已归位处 `order[p] = p` 被跳过；总交换次数 `n − 环数 ≤ n − 1`；`T` 只经 `s.swap` 移动 |
| 资源 | ✅ 只有 `sort_by` 分配 `order` / `scratch` 两个 `Vec<isize>`，作用域结束时释放；闭包 `fn[key_fn]` 不分配（`sort_unstable_by_key` 规模点 allocs=0） |

- 没有硬编码过测，没有 `unsafe`、`assert`、`heap`；注释全英文（R-Std-7 `mode=on` 0 命中）。
- 本单不涉及 `R-Std-1` 故障防线：蓝图没有 `requires`，任何输入（含空切片和不一致的比较器）都有定义结果。

## 3. `std_test` 正式验收（双后端双字长）

`std_test` 一次运行里所有留出用例共用一份 1,000,000 步的 `jrt` 预算（只有超时后才重新装载），所以留出探针拆成 8 个文件、跑 8 次。命令（`<x>` 依次为 `a a2 a3 b b2 b3 d c`；只有第 1 次带规模探针）：

`node tools/std_test.ts library/std/slice/sort --stage accepting --c99 --c99-bits32 on --c99-sanitize on --english-only on --holdout docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_<x>.jni [--scale-budget 200000000 --scale-probe docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/scale_slice_sort.jni]`

| 文件 | 总体 | 耗时 | `jrt` 留出 | C99 64 位留出（live） | C99 32 位留出（live） |
| :-- | :-- | --: | :-- | :-- | :-- |
| `a`（+规模） | PASS | 70902 ms | 4/4 | 4/4（0） | 4/4（0） |
| `a2` | PASS | 12260 ms | 3/3 | 3/3（0） | 3/3（0） |
| `a3` | PASS | 12317 ms | 3/3 | 3/3（0） | 3/3（0） |
| `b` | PASS | 10064 ms | 3/3 | 3/3（0） | 3/3（0） |
| `b2` | PASS | 10038 ms | 4/4 | 4/4（0） | 4/4（0） |
| `b3` | PASS | 10337 ms | 4/4 | 4/4（0） | 4/4（0） |
| `d` | PASS | 10137 ms | 3/3 | 3/3（0） | 3/3（0） |
| `c` | PASS | 12533 ms | 4/4 | 4/4（0） | 4/4（0） |

8 次运行的公共项一致：C1 errors=0、warnings=0、gc_forbid=true、effects=[]、unsafe=0；蓝图 3/3（`jrt`、C99 64 位、C99 32 位）；C3 leaks=0、violations=0、faults=0、timeouts=0；C4 checked=1、passed=1；C6 ASan+UBSan 启用、parity_mismatches=0；R-Std-7 hits=0。合计**留出 28/28**。

- 运行在 `/tmp` 临时副本里进行（没有 `.git`），报告里 `commit=unknown`；副本的 `library/` 与待验提交 `3e036d18` 一致。
- `a` 文件在补 M8 的用例后（§6）重新跑过，上表是重跑结果；其余 7 个文件之后只重新生成过 Markdown 说明头，测试代码没变。
- 全部 10 个探针 `.jni` 都单独过了 `jenny check --gc-policy=forbid`（零诊断）。

### 3.1 `--max-allocs 0` 零分配专项

命令：`std_test ... --stage accepting --no-c99 --max-allocs 0 --scale-budget 200000000 --scale-probe .../scale_slice_sort_zero_alloc.jni`（只含 `is_sorted*` / `sort_unstable*` 规模组与对照组）。

- 7 组 × 4 个规模点 allocs 全部为 0，没有规模点违规。
- 门禁报 FAIL 的唯一原因是蓝图自带的稳定排序用例 `stable sort, sort_by, and sort_by_key ...` 计入 15 次分配：其中 7 次是测试自己 `make_box` 的 `heap`，8 次是 4 次稳定排序各分配 `order` / `scratch` 两个 `Vec`。稳定排序本来就允许 `O(N)` 的 `isize` 额外空间，符合契约。CLI `--max-allocs` 只能整文件生效，没法只约束一部分函数，所以这个 FAIL 在意料之中。
- 蓝图前两条测试（`is_sorted*`、`sort_unstable*`）的 target 分配都是 0。

## 4. 留出探针

目录：[`2026-12-11_s0_slice_sort_acceptance_probes/`](./2026-12-11_s0_slice_sort_acceptance_probes/)。`gen_probes.py` 生成全部探针；`killer.py` 是 McIlroy antiqsort 对抗器，**逐次比较复刻 `sort.jn` 的快排路径**，生成该实现专属的三数取中杀手序列。Python 复刻实测：N=4096 时纯快排要比较 4,200,375 次（平方级），带 Heapsort 兜底只要 188,444 次。所有判定都用探针里自己写的检查函数，不调用被测模块。

| ID | 文件 | 覆盖 | 结果 |
| :-- | :-- | :-- | :-- |
| `H01` | `a` | `is_sorted*` 相邻对边界：2 元素、相等相邻、只有首对 / 只有末对逆序（三个函数都覆盖）、恒 `Equal` / `Less` / `Greater` 比较器、空切片和单元素不调用比较器、`str` 视图、`by_key` 分组 | ✅ |
| `H02a`、`H02-5-0`～`7` | `a` / `a2` / `a3` | 穷举长度 0～5、取值 `0..n` 的全部 3414 个序列，经 `sort_unstable` 与 `sort`，检查有序与多重集合不变 | ✅ |
| `H03-*` | `b` / `b2` / `b3` | 伪随机长度 0～26、31、47、63、80（取值模 8 与模 64）经 `sort_unstable` / `_by`（降序）/ `_by_key`（取负）与 `sort` | ✅ |
| `H03f` | `b3` | 长度 100 的全等、降序、风琴管、锯齿、V 形经三个不稳定入口 | ✅ |
| `H03g`～`H03i` | `d` | N=256 杀手序列经 `sort_unstable`、取负后经 `sort_unstable_by_key`，以及 `sort` | ✅ |
| `H04a`、`H04b` | `c` | 150 条 `UniqueMove`（`heap` 负载）记录、7 种键：`sort` → `sort_by` 降序 → `sort_by_key`，每步检查同键 `seq` 递增且负载跟着元素走；210 条分组倒序输入；恒 `Equal` 比较器和常量键时结果不变；2 元素同键 / 逆序、3 元素边界 | ✅ |
| `H05` | `c` | 200 条 `UniqueMove` 经三个不稳定入口后负载完整、`seq` 是排列；`Vec<String>` 的 `sort_unstable` 与 `sort`；`[]str` 按长度稳定排序；`slice_mut` 窗口内排序，窗口外不动 | ✅ |
| `H06` | `c` | 不一致比较器（恒 `Less`、恒 `Greater`、不满足传递性）经 `sort_unstable_by` / `sort_by`：没有故障，结果仍是原多重集合的排列 | ✅ |

## 5. 规模探针（`O(N log N)` 验证）

文件：`scale_slice_sort.jni`（N = 64 / 256 / 1024 / 4096；对照组 N = 64 / 128 / 256 / 512）。只计被测模块内的抽象步数；`--scale-budget 200000000`。

| 组 | N=64 | 256 | 1024 | 4096 | α（R²） | allocs/点 |
| :-- | --: | --: | --: | --: | :-- | :-: |
| `scale_unstable_equal` | 935 | 6059 | 33467 | 170747 | 1.250（0.999） | 0 |
| `scale_unstable_desc` | 790 | 4218 | 20990 | 100354 | 1.164（1.000） | 0 |
| `scale_unstable_pipe`（风琴管） | 2144 | 13515 | 82200 | 509139 | 1.314（1.000） | 0 |
| `scale_unstable_killer` | 3112 | 19902 | 105615 | 516063 | 1.226（0.999） | 0 |
| `scale_unstable_by_key_killer` | 5142 | 33974 | 181951 | 892951 | 1.237（0.998） | 0 |
| `scale_is_sorted` | 456 | 1800 | 7176 | 28680 | 0.996（1.000） | 0 |
| `scale_stable_desc` | 4482 | 21678 | 101946 | 469062 | 1.118（1.000） | 2 |
| `scale_stable_by_key_random` | 5234 | 25918 | 124114 | 576746 | 1.131（1.000） | 2 |
| `scale_stable_killer` | 4770 | 23534 | 111610 | 516102 | 1.126（1.000） | 2 |
| `control_quadratic_prefix`（对照，N=64～512） | 6308 | 24900 | 98948 | 394500 | **1.989**（1.000） | 0 |

- N 每放大 4 倍，排序组步数涨 4.8～6.5 倍（`N log N` 的理论倍率是 5.3 → 5.0 → 4.8），且倍率不随 N 增大，不是平方阶（平方阶是 16 倍）。对照组 α≈1.99，说明探针能区分。
- 风琴管 α 最高（1.31），各段倍率 6.3 / 6.1 / 6.2 保持平稳。变异 M2 撤掉 Heapsort 兜底后风琴管 α 是 1.289，几乎不变，说明风琴管不靠兜底，只是三数取中在这种形状上切分偏斜、常数较大。
- 稳定排序每次调用固定 2 次分配（`order` + `scratch`），不随 N 增长。
- 默认 `--scale-budget`（2000 万步）下，稳定组 N=4096 的点会因规模点之间累计计步而 `timeout`，所以改用 2 亿步。

## 6. 撤回变异（`/tmp` 副本，逐刀恢复）

脚本：`run_mutations.py <worktree>`。复制到 `/tmp/jenny_sort_mut_*`（排除 `.git` 与 `node_modules`），每刀改 `sort.jn` 后跑 8 次 `std_test --no-c99`（第 1 次带规模探针），结束后删除临时目录。单次 `std_test` 的 300 s 超时保护由用户授权的交互会话 `claude-code` 加入（原脚本的 3000 s 超时未捕获，导致首轮卡死，见 §8）。

| 变异 | 内容 | 蓝图 | 留出 | 规模探针 | 结果 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| M1 | 归并平局时取右段（破坏稳定性） | 2/3 | 25/28（H04a、H04b、H05） | — | ✅ 击杀 |
| M2 | 深度预算永不触顶（撤掉 Heapsort 兜底） | **3/3** | **28/28** | `scale_unstable_killer` α 1.226 → **1.924**，`_by_key_killer` 1.237 → **1.957** | ✅ 击杀（**只有规模探针能识别**；门禁仍 PASS） |
| M3 | 轮换置换删去收尾 `order[cur] = cur` | 2/3（稳定排序用例超过 100 万步预算，`jenny test` 在 `/tmp` 副本实测） | — | 每个稳定组规模点空转到 2 亿步，单次 `std_test` 300 s 未结束 | ✅ 击杀（死循环） |
| M4 | `is_sorted` 拒绝相等相邻 | 1/3 | 27/28（H01） | — | ✅ 击杀 |
| M5 | `sort_by_key` 比较方向反了 | 2/3 | 25/28（H04a、H04b、H05） | `scale_stable_by_key_random` 4 点全 fail | ✅ 击杀 |
| M6 | 插入排序漏掉每段末元素 | 2/3 | 7/28 | `scale_unstable_pipe` 4 点全 fail | ✅ 击杀 |
| M7 | `sift_down` 跟随较小的子节点（Heapsort 失效） | **3/3** | 26/28（H03g、H03h） | 两个杀手组各 4 点 fail，风琴管 2 点 fail | ✅ 击杀（**蓝图测试走不到 Heapsort**） |
| M8 | `is_sorted_by_key` 不检查最后一对 | **3/3** | 首轮 28/28 **存活** → 补 H01“只有末对逆序”用例后 27/28（H01） | — | ✅ 击杀（补探针后） |
| M9 | `sort_unstable_by_key` 比较方向反了 | 2/3 | 15/28 | `scale_unstable_by_key_killer` 4 点全 fail | ✅ 击杀 |
| M10 | 稳定排序长度 2 时直接返回 | **3/3** | 25/28（H02a、H03-0-8、H04b） | — | ✅ 击杀（**只有留出探针能杀**） |
| M11 | `is_sorted_by` 跳过首对 | **3/3** | 27/28（H01） | — | ✅ 击杀（**只有留出探针能杀**） |

11/11 击杀（交接单要求 ≥5；点名的 5 类分别对应 M1、M2、M3、M4、M5）。M8 首轮存活暴露了探针缺口，已在 H01 补“只有末对逆序”的 `is_sorted_by_key` / `is_sorted_by` 用例并复跑确认击杀。

## 7. 修法性质与补丁普查

本单是新写的标准库实现，没有修复项；Introsort、下标归并、轮换置换都是标准算法，属**根本实现**，没有临时兼容写法（无 `assert`、无 `unsafe`、无 `TEMP` 标注）。本单不改 `compiler/`，补丁普查没有增量；主控事实块没有单列 `patch_census` 数字，本报告不补报。

## 8. 五向 AI 编码摩擦归因

- 编码器首稿 `seq_001` 把置换步骤写成私有助手 `apply_permutation<T>(s: mut []T, order: mut []isize)`，定义在 `sort_by` **之后**，调用处 `apply_permutation(s, order.as_mut_slice())` 报 `E0203_VIEW_STRUCT_ESCAPE`“写入 mut 去向 s 的视图含非法令牌 local:order@3；…此处使用签名契约”。第 2 轮编码器把置换内联进 `sort_by` 后通过（`CompileHeal = 1`）。
- 验收线复现并定位：这是**编译器误报**。`R09 §4.1` 规定直接调用具名函数选用被调方的 `FlowImpl`（`apply_permutation` 只做 `s.swap`，没有 `order → s` 的视图流），但检查器按源码顺序登记 `FlowImpl`，前向引用时查不到，回退到签名契约 `FlowContract`。同样的函数挪到调用者之前就零诊断；泛型和非泛型（`mut []str`）都能复现；基线 `compiler/src` 与本单一致，属既有缺陷。最小复现：[`x_d460_forward_ref_e0203/probe.jn`](./2026-12-11_s0_slice_sort_acceptance_probes/x_d460_forward_ref_e0203/probe.jn)。
- 归因 **`COMPILER_DEFECT`**（新登记 [`D460`](../ledger/compiler.md#d460)），兼 **`DIAG_RECIPE_WEAK`**：诊断给的修法（改拥有值 / 在调用点先取视图）对这个场景不对路，编码器只能靠内联绕开，还总结出一条错误经验（“局部视图不能和 `mut []T` 一起跨函数传递”）。登记 [`AF6`](../ledger/ai_friction.md#af6)。
- SHR=0，`report_issue` 为空，揭盲 0 轮自愈，最终实现正确，没有 `MODEL_FLOOR` 类摩擦。

## 需留意事项（告知）

- **新登记 `D460`（🟡 Minor）：** 同模块前向直接调用回退签名契约，误报 `E0203`，结果依赖函数定义顺序，与 `R09 §4.1` 不符；只误拒、不漏报。同时登记 `AF6`（本单编码器因此多 1 轮自愈）。
- **台账合并冲突提醒：** `develop` 上 `ec695389` 已在 `compiler.md` 的 `D458` 之后插入 `D459`（`std_test` 规模探针对不终止目标逐点跑满预算），本分支在同一位置插入 `D460`，合入时总览表和详情卡片两处大概率要手工按编号顺序合并。
- **`O(N log N)` 和零分配契约没有硬门禁：** 蓝图头没有 `max_allocs` / `max_scale_alpha`。M2（撤掉 Heapsort 兜底）在蓝图、留出、C6 全部通过，`std_test` 总体仍 PASS，只能靠验收线读规模探针 α（1.23 → 1.92）识别。后续可把 `scale_slice_sort_zero_alloc.jni` 的杀手组放进 `benchmarks/std_probes/` 并配 `--max-scale-alpha`（需去掉平方对照组），或走人工冻结流程给蓝图头加元数据。
- **蓝图测试覆盖面：** M2、M7、M8、M10、M11 在蓝图测试下都存活。特别是蓝图里的“对抗输入”（全等、逆序、风琴管，N=128）根本走不到 Heapsort 兜底，只有本单的杀手序列（H03g / H03h 与规模杀手组）能覆盖。
- **留出探针不经静态检查：** `std_test` 的 `--holdout` 直接装进 `jrt` 运行，不先跑 `jenny check`。本单探针初稿里一处独占视图借用期读宿主的写法，单独 `check` 会报 `E0106`，在 `std_test` 里却变成运行期 `EXCLUSIVE_VIOLATION`。已改写探针，并对全部 10 个探针 `.jni` 单独跑 `check` 确认零诊断；后续验收线写留出探针要自己补这一步。
- **异构性提醒：** 交接单写的编码方是 `agy-code`，实际编码器是 `primary-claude-sonnet-high`（Claude 系），与本验收线同一模型家族，本单“异构双审”只做到同家族不同模型。
- 留出与规模探针直接导入 `pkg` 子模块 `std.slice.sort`，依赖既有缺口 `D458`（`std` 导入跳过 `E0504`）；`D458` 修好后要改经门面 `std.slice` 导入。

## 流程摩擦

- `std_test` 一次运行里所有留出用例共用一份 1,000,000 步的 `jrt` 预算（只在超时后重新装载），一个完整的留出文件会出现与用例位置相关、不稳定的超时；只能把留出探针拆成 8 个文件、分 8 次运行。
- `std_test` 规模探针的默认单点预算（2000 万步）在规模点之间同样累计，稳定组 N=4096 会超时，只能改用 `--scale-budget 200000000`。这个大预算遇上 M3 死循环变异时，逐点空转约 50 分钟（既有台账 `D459`），导致验收会话 3600 s 超时熔断，用户裁定 Q1 选 A 续跑；续跑时按裁定不再重跑变异与 2 亿步规模探针。
- 交接单要求用 `--max-allocs 0` 单独验证 `is_sorted*` / `sort_unstable*`，但 CLI 预算对整个文件生效，蓝图自带的稳定排序用例必然超标；只能另做一个零分配规模文件，并把这个 FAIL 解释为预期。
- 首轮变异运行中，用户授权的交互会话 `claude-code` 直接修改了本验收工作树里的 `run_mutations.py`（加 300 s 超时保护）。改动合理，已采纳，但同一工作树出现了两个会话并发写。
