# T-20261211-s0-slice-mod：批次 S0 样板第 4 单——`std.slice` 公开门面与扩展 Trait（`frozen_jni` 仅盲写 `.jn`）

- **来自 / 交给：** agy-design（起草，蓝图已冻结） → agy-code（`IMPLEMENTING` 盲写 `library/std/slice/mod.jn`） → claude-acceptance（`ACCEPTING` 端到端门面与扩展 Trait 独立留出探针、双后端双字长与 5 刀撤回变异验收）
- **分支和起点：** `develop`（须在 `T-20261211-s0-slice-ops`、`T-20261211-s0-slice-search`、`T-20261211-s0-slice-sort` 全部合入之后执行；建议同时在 `B-20261211-std-bugfix-1` 关闭 `D429` 之后执行，以便留出探针同时覆及 `[N]T.as_slice()` 点调用）
- **工作位置：** 编排器独立 worktree（`orch/T-20261211-s0-slice-mod`，属批次 `B-20261211-s0-slice`）
- **蓝图模式：** **`frozen`**（严禁修改任何 `.jni`、`library/std/Tapestry.toml` 与 `library/std/CHECKLIST.md`，仅允许新建/更新 `library/std/slice/mod.jn`！）
- **必读：**
  - 已冻结蓝图（只读契约）：[`library/std/slice/mod.jni`](../../library/std/slice/mod.jni)（`vis = "pub"` 门面 + 8 组扩展 Trait）
  - 正式版七条红线：[`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）
  - Jenny 编码指南：[`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) 与 [`builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)
- **结构设计卡：** 不适用（`step0_required: false`，`workflow: "std_factory"` + `blueprint_mode: "frozen"`）。
- **落地的提案：** 无（标准库批次 S0 门面实现单）。

---

## 要做什么

### 1. `IMPLEMENTING`（`frozen_jni` 盲写 `library/std/slice/mod.jn`）

严格按已冻结蓝图 [`library/std/slice/mod.jni`](../../library/std/slice/mod.jni) 实现全部 8 组扩展 Trait 的 `impl` 转发体（`module std.slice`）：

1. **只读切片族（`impl` on `[]T`）**：
   - `impl<T> SliceExt<T> for []T`（8 方法）
   - `impl<T: Clone> SliceCloneExt<T> for []T`（2 方法）
   - `impl<T: Eq> SliceEqExt<T> for []T`（9 方法）
   - `impl<T: Ord> SliceOrdExt<T> for []T`（4 方法）
2. **独占可变切片族（`impl` on `mut []T`）**：
   - `impl<T> MutSliceExt<T> for mut []T`（10 方法）
   - `impl<T: Clone> MutSliceCloneExt<T> for mut []T`（2 方法）
   - `impl<T: Eq> MutSliceEqExt<T> for mut []T`（1 方法）
   - `impl<T: Ord> MutSliceOrdExt<T> for mut []T`（2 方法）

**必须遵守的硬实现约束**：
- **纯零开销薄转发**：所有 38 个 Trait 方法直接转发给已通过 `pub import` 引入的 `std.slice.{ops,search,sort}` 对应自由函数，严禁复制算法实现；
- **不在 `.jn` 重声明 Trait 或 `pub import`**：`.jni` 中已声明全部 8 个 `pub trait` 与 `pub import`，`.jn` 仅编写 `module std.slice` 与 8 个 `impl` 块（如需要调用子模块同名函数，可直接调用已重导出自由函数或模块限定路径）；
- **零堆分配转发与 `R-Std-7` 全英文注释**：`library/std/slice/mod.jn` 严禁出现任何中文或全角标点，零警告。

### 2. `ACCEPTING`（`claude-acceptance` 独立验收）

1. 核查 `.jni` / `Tapestry.toml` / `CHECKLIST.md` 为 **0 字节改动**，`mod.jn` 零 CJK、零算法重复；
2. 编写独立外部 `--holdout` 留出探针（以**外部独立包或无清单单文件 `import std.slice`** 形态验收）：
   - 验证 `import std.slice` 后，38 个自由函数、`SearchResult`、只读点调用 `[]T.*`、可写点调用 `mut []T.*` 以及 `mut []T` 只读回退到 `[]T.*` 全部跨包可见并双后端 64/32 位全绿；
   - 验证 `import std.slice.ops` / `import std.slice.search` / `import std.slice.sort` 在外部包中被 `vis = "pkg"` 硬拦截报 **`E0504_UNEXPORTED_MODULE`**（`R-Std-5` 封装隔离验真）；
   - 验证非 `Clone`/非 `Ord` 的 `UniqueMove` 结构体切片仍可调用 `SliceExt`/`MutSliceExt` 的无约束方法（如 `split_at`、`reverse`、`sort_unstable_by`、`sort_by`）；
   - 若 `D429` 已合入，额外验证 `[N]T.as_slice().contains(...)` 与 `[N]T.as_mut_slice().sort_unstable()` 在 `jrt` + `C99` 双端全绿；
3. 执行 $\ge 5$ 刀关键语义撤回变异（如破坏 `strip_prefix`/`strip_suffix` 转发错位、`rotate_left` 误转 `rotate_right`、`lower_bound` 误转 `upper_bound`、`sort` 误转 `sort_unstable`、破坏 `chunks_mut` 转发）验证 100% 被击杀。

---

## 不做什么

- **严禁修改** `library/std/slice/mod.jni`、`library/std/mod.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 及其他任何标准库或编译器文件（本批验收全部通过后，再由人工统一将 `pub import std.slice` 挂入 `library/std/mod.jni` 并将 `CHECKLIST.md` 升格为 `Production`）。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/mod`（`library/std/slice/mod.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0

---

## 人工决策记录（Q1：编码器上报 SPEC_FRICTION，请裁定）

- **选择：** B（B：保持冻结蓝图不变，退回 IMPLEMENTING 重试）；动作：resume（→ IMPLEMENTING）
- **说明：** 阻塞项是预检第 2 项台账点名口径问题（D461），与 mod.jn 无关；已在任务日志补“## 台账闭环”声明（提交 7ae280fc），预检第 2 项现已通过。mod.jn 保持原样、不要改动，直接按现有实现提交进入预检。
- **拍板人与时间：** human，2026-12-11 20:12:56 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-mod_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/mod`（`library/std/slice/mod.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0；primary-claude-sonnet-high-pfretry1(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0
