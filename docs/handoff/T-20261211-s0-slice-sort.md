# T-20261211-s0-slice-sort：批次 S0 样板第 3 单——`std.slice.sort`（`frozen_jni` 仅盲写 `.jn`）

- **来自 / 交给：** agy-design（起草，蓝图已冻结） → agy-code（`IMPLEMENTING` 盲写 `library/std/slice/sort.jn`） → claude-acceptance（`ACCEPTING` 独立留出探针、退化输入复杂度与 `max_allocs=0` 探针、双后端双字长与 5 刀撤回变异验收）
- **分支和起点：** `develop`（`f062e498` 已冻结 [`library/std/slice/sort.jni`](../../library/std/slice/sort.jni)）
- **工作位置：** 编排器独立 worktree（`orch/T-20261211-s0-slice-sort`，属批次 `B-20261211-s0-slice`）
- **蓝图模式：** **`frozen`**（严禁修改任何 `.jni`、`library/std/Tapestry.toml` 与 `library/std/CHECKLIST.md`，仅允许新建/更新 `library/std/slice/sort.jn`！）
- **必读：**
  - 已冻结蓝图（只读契约）：[`library/std/slice/sort.jni`](../../library/std/slice/sort.jni)（`vis = "pkg"`，`tier=Frozen-Blueprint`）
  - 正式版七条红线：[`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）
  - Jenny 编码指南：[`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) 与 [`builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)
- **结构设计卡：** 不适用（`step0_required: false`，`workflow: "std_factory"` + `blueprint_mode: "frozen"`）。
- **落地的提案：** 无（标准库批次 S0 实现单）。

---

## 要做什么

### 1. `IMPLEMENTING`（`frozen_jni` 盲写 `library/std/slice/sort.jn`）

严格按已冻结蓝图 [`library/std/slice/sort.jni`](../../library/std/slice/sort.jni) 实现全部 9 个纯排序与有序判定函数（`module std.slice.sort`）：

1. **有序检查（`max_allocs = 0`，最坏 $O(N)$）**：`is_sorted`、`is_sorted_by`、`is_sorted_by_key`；
2. **原地零分配不稳定排序（`max_allocs = 0`，最坏 $O(N \log N)$）**：`sort_unstable`、`sort_unstable_by`、`sort_unstable_by_key`；
   - **算法要求**：采用 **Introsort**（三数取中 + 3 路划分或标准 Hoare/Lomuto 划分，递归深度上限 $2 \lfloor \log_2 n \rfloor$ 触顶自动切换 **原地堆排序 Heapsort**，小段 $n \le 16$ 走插入排序），全部元素移动仅用 `s.swap(i, j)`（零堆分配、支持任意 `T` 含 `UniqueMove` 与视图），保证全等、逆序、风琴管（organ-pipe）等对抗输入最坏 $O(N \log N)$、不退化 $O(N^2)$；
3. **最坏 $O(N \log N)$ 稳定排序（零 `Clone`/`NonView` 要求）**：`sort`、`sort_by`、`sort_by_key`；
   - **算法要求**：采用 **`Vec<isize>` 下标归并排序 + 原地 `s.swap` 轮换置换**：
     1. 长度 $\le 1$ 直接返回（不分配）；
     2. 分配 `idx: Vec<isize>`（初值 `0..n`）与 `tmp: Vec<isize>`，自底向上或递归稳定归并排序 `idx`（相等元素严格按原下标偏左保留顺序）；
     3. 对排好序的置换 `idx` 做原地轮换分解（可用 `idx[cur] = -1` 标记已归位，或先算逆置换再按环做 `s.swap`），以最多 $N - 1$ 次 `s.swap` 将 `s` 原地重排到位——**全程不移动/克隆 `T` 到外部容器**，因此无 `T: NonView` / `T: Clone` 约束，对 `UniqueMove`（`heap` 结构体）和视图（`[]str`）均零泄漏且严格稳定！

**其他硬实现约束**：
- **防 32 位下标溢出**：所有中点与堆子节点下标运算在 32 位 `isize` 下安全无溢出；
- **`R-Std-7` 全英文注释**：`library/std/slice/sort.jn` 严禁出现任何中文或全角标点；
- **零警告与精确签名配对**：严格匹配 `.jni` 签名，零警告。

### 2. `ACCEPTING`（`claude-acceptance` 独立验收）

1. 核查 `.jni` / `Tapestry.toml` / `CHECKLIST.md` 为 **0 字节改动**，`sort.jn` 零 CJK、零泄漏；
2. 编写独立外部 `--holdout` 留出探针（覆盖空/单/2 元素/全等/已序/逆序/风琴管/随机伪随机序列、稳定排序大规模相等键序列的保序性、`UniqueMove` `heap` 载荷与 `[]str` 视图排序的零泄漏）以及独立 `--scale-probe` 规模探针：
   - 单独验证 `is_sorted*` 与 `sort_unstable*` 在对抗输入（全等/逆序/风琴管）下 **`--max-allocs 0`** 且幂律指数满足 $O(N \log N)$（绝不退化为 $O(N^2)$）；
   - 单独验证 `sort*` 稳定排序满足 $O(N \log N)$ 且 `C99` 64/32 位 `live_allocs == 0`；
3. 执行 $\ge 5$ 刀关键语义撤回变异（如破坏稳定排序相等元素偏左条件 `<=` 改 `<`、撤除 Introsort 深度触顶 Heapsort 兜底、破坏轮换置换最后一步、破坏 `is_sorted` 相邻相等放行、破坏 `sort_by_key` 比较方向）验证 100% 被击杀。

---

## 不做什么

- **严禁修改** `library/std/slice/sort.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 及其他任何标准库或编译器文件。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/sort`（`library/std/slice/sort.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=❌, Func@1=❌, Heal=1c/0b, SHR=0

## 验收结论

- **结论：** 已验收
- **验收方和时间：** `claude-acceptance`，2026-12-11（首轮会话超时熔断，按用户裁定 Q1 选 A 续跑收尾）
- **报告：** [`2026-12-11_s0_slice_sort_acceptance.md`](../tests/2026-12-11_s0_slice_sort_acceptance.md)（`PASS_WITH_NOTES`）
- **要点：** 冻结蓝图（`.jni`、`Tapestry.toml`、`CHECKLIST.md`）0 字节改动；`sort.jn` 9 个函数审查正确。留出 28/28 在 `jrt` 与 C99 64/32 位（ASan+UBSan）通过，`live=0`。规模探针（含针对本实现生成的三数取中杀手序列）α 为 1.12～1.31，平方对照组 1.99；`is_sorted*` / `sort_unstable*` 全部规模点零分配。11 刀撤回变异全部击杀。
- **附注：** 新登记 `D460`（前向直接调用回退签名契约，误报 `E0203`）与 `AF6`（编码器因此多 1 轮自愈）；`O(N log N)` 没有硬门禁（撤掉 Heapsort 兜底只有规模 α 能识别）；蓝图测试走不到 Heapsort 兜底；`compiler.md` 与 `develop` 上的 `D459` 合并时需手工排序。

---

## 人工决策记录（Q1：claude 调用超时（3600 秒（含宽限 30m 无操作）））

- **选择：** A（A（推荐）：用原 sessionId 续跑（retry））；动作：resume（→ ACCEPTING）
- **说明：** 上轮超时是变异 M3 死循环在 2 亿步规模预算下空转约 50 分钟（见 D459），不是验收体量问题。run_mutations.py 已改为 300s 超时记 timeout；M1–M11 结果已在 /tmp/acc_sort_gen/mut.log 和本会话上下文里（M3 超时即判被杀），不要重跑变异和 2 亿步规模探针，直接收尾：写验收报告、提交、出回执。
- **拍板人与时间：** human，2026-12-11 19:48:48 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-sort_Q1.md`

## 复核结论

- **结论：** 已验收
- **验收方和时间：** `claude-acceptance`，2026-12-11（合并基准 `ec695389` 后复核，复核对象 `839554c6`）
- **报告：** [`2026-12-11_s0_slice_sort_acceptance_rework.md`](../tests/2026-12-11_s0_slice_sort_acceptance_rework.md)（`PASS_WITH_NOTES`，含“合并解冲突清单”）
- **要点：** 合并只在 `compiler.md` 里把基准的 `D459` 与本单的 `D460` 按编号顺序并存。`sort.jn`、编译器、库、规范相对上一轮验收对象零改动，冻结蓝图 0 字节改动。合并提交上 28/28 留出复跑通过（`a` 文件含 C99 64/32 位 + ASan/UBSan，live=0）。按用户裁定 Q1 沿用上一轮的规模探针与 11/11 变异结果。
