# T-20261211-s0-slice-search：批次 S0 样板第 2 单——`std.slice.search`（`frozen_jni` 仅盲写 `.jn`）

- **来自 / 交给：** agy-design（起草，蓝图已冻结） → agy-code（`IMPLEMENTING` 盲写 `library/std/slice/search.jn`） → claude-acceptance（`ACCEPTING` 独立留出探针、规模探针、双后端双字长与 5 刀撤回变异验收）
- **分支和起点：** `develop`（`f062e498` 已冻结 [`library/std/slice/search.jni`](../../library/std/slice/search.jni)）
- **工作位置：** 编排器独立 worktree（`orch/T-20261211-s0-slice-search`，属批次 `B-20261211-s0-slice`）
- **蓝图模式：** **`frozen`**（严禁修改任何 `.jni`、`library/std/Tapestry.toml` 与 `library/std/CHECKLIST.md`，仅允许新建/更新 `library/std/slice/search.jn`！）
- **必读：**
  - 已冻结蓝图（只读契约）：[`library/std/slice/search.jni`](../../library/std/slice/search.jni)（`vis = "pkg"`，`max_allocs=0, tier=Frozen-Blueprint`）
  - 正式版七条红线：[`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）
  - Jenny 编码指南：[`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) 与 [`builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)
- **结构设计卡：** 不适用（`step0_required: false`，`workflow: "std_factory"` + `blueprint_mode: "frozen"`）。
- **落地的提案：** 无（标准库批次 S0 实现单）。

---

## 要做什么

### 1. `IMPLEMENTING`（`frozen_jni` 盲写 `library/std/slice/search.jn`）

严格按已冻结蓝图 [`library/std/slice/search.jni`](../../library/std/slice/search.jni) 实现 `SearchResult` 方法及全部 11 个纯查找函数（`module std.slice.search`）：

1. **`SearchResult` 成员**：`impl SearchResult { is_found, index }` 与 `impl Clone for SearchResult { clone }`（不在 `.jn` 重声明 `pub enum SearchResult`）；
2. **线性查找**：`position`、`rposition`、`position_by`、`rposition_by`、`count_eq`；
3. **二分查找与分区点**：`binary_search`、`binary_search_by`、`binary_search_by_key`、`partition_point`、`lower_bound`、`upper_bound`。

**必须遵守的硬实现约束**：
- **零堆分配（`max_allocs = 0`）** 与 **防溢出中点**：所有二分查找必须使用 `val mid: isize = lo + (hi - lo) / 2`（严禁 `(lo + hi) / 2` 防止 32 位 `isize` 上溢）；
- **精确复杂度**：`binary_search*`、`partition_point`、`lower_bound`、`upper_bound` 必须严格为 $O(\log N)$（严禁退化为线性扫描）；
- **全英文注释（`R-Std-7`）**：`library/std/slice/search.jn` 中严禁出现任何中文或全角标点；
- **零警告与精确签名配对**：省略 `.jni` 中的 `ensures`，保持参数名、类型、模式与 `.jni` 100% 一致。

### 2. `ACCEPTING`（`claude-acceptance` 独立验收）

1. 核查 `.jni` / `Tapestry.toml` / `CHECKLIST.md` 为 **0 字节改动**，`search.jn` 零 CJK、零堆分配、中点无溢出；
2. 编写独立外部 `--holdout` 留出探针（覆盖空/单/全等/头尾边界、`lower_bound`/`upper_bound` 重复区间范围、`UniqueMove` 元素经 `position_by` / `partition_point` / `binary_search_by` 无拷贝访问）与 `--scale-probe` 对数规模探针（验证 `binary_search` / `lower_bound` 为 $O(\log N)$ 而非 $O(N)$），双后端 64/32 位全绿；
3. 执行 $\ge 5$ 刀关键语义撤回变异（如 `rposition` 改为正向找首个、`lower_bound` 误用 `>` 变成 `upper_bound`、`binary_search` 未找到返回错误插入点、破坏 `partition_point` 全真/全假边界、破坏 `SearchResult.is_found`）验证 100% 被击杀。

---

## 不做什么

- **严禁修改** `library/std/slice/search.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 及其他任何标准库或编译器文件。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/search`（`library/std/slice/search.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0

## 验收结论

- **结论：** 已验收
- **验收方 / 时间：** claude-acceptance，2026-12-11；验收对象 `664b4b76`；报告 [`2026-12-11_s0_slice_search_acceptance.md`](../tests/2026-12-11_s0_slice_search_acceptance.md)（回执 `PASS_WITH_NOTES`）
- **冻结蓝图：** `.jni` / `Tapestry.toml` / `CHECKLIST.md` / `mod.jni` / `compiler/` / `docs/design/specs/` 相对 merge-base `dbe1ed9a` 均 0 字节改动；蓝图契约与隐藏测试无缺陷。
- **实测：** `std_test accepting`（C99 64/32 位 + ASan/UBSan + 留出 + 规模探针）PASS：blueprint 3/3、holdout 5/5、allocs=0、leaks=0、R-Std-7 0 命中；二分类 5 组规模探针 α 0.138～0.167（对数阶），线性对照组 α 0.995。
- **撤回变异：** 11/11 击杀；其中 M5、M7 只有留出探针能杀，M8（二分退化为线性）只有规模探针能识别。
- **需留意：** `O(log N)` 契约目前没有硬门禁（蓝图未声明 `max_scale_alpha`），详见报告“需留意事项”。
