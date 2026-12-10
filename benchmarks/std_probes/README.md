# `benchmarks/std_probes/` —— 标准库专用渐近规模探针目录

本目录遵循 [`docs/rules/project_discipline.md`](../../docs/rules/project_discipline.md) 基准纪律与 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§3.4、§4.2、§6.1 切片 `B`），专门存放供 [`tools/std_test.ts`](../../tools/std_test.ts) 采集 `jrt` 抽象机多尺度渐近阶（`C5`）的专用规模探针文件。

## 1. 目录定位与与 `benchmarks/seed_10/` 的分工

| 目录 | 职责定位 | 消费入口 |
| :--- | :--- | :--- |
| [`benchmarks/seed_10/`](../seed_10/) | 10 个综合系统/业务微基准（`B01`～`B10`），用于衡量语言表面与编译器的五大实证指标（TCR / ECC / Pass@1 / SHR / HCS）并纳入编译器回归门禁 | `compiler/tools/regress.ts`、`benchmarks/eval/` |
| **`benchmarks/std_probes/`**（本目录） | 面向 `library/std/` 各具体子模块的**专用 `@N=` 规模探针**，用于测量 `targetInclusive` 抽象步数与分配数的经验渐近阶（$\hat{\alpha}_{\text{step}}$、$R^2_{\text{step}}$、$\hat{\beta}_{\text{alloc}}$），沉淀纵向演进轨迹 | `tools/std_test.ts`（默认按模块名自动探查，也可由 `--scale-probe` 显式指定） |

## 2. 文件与用例命名约定

完整契约以 [`tools/README.md`](../../tools/README.md) 的 `std_test.ts` 节为**单一真值源**，核心规则摘要如下：

1. **文件命名**：`<mod>_scale.jni`，由目标模块相对 `library/std/` 的路径派生（去掉后缀 `.jni`/`.jn` 及尾部 `/mod`，路径分隔符 `/` 转为 `_`）：
   - `library/std/math/mod` $\rightarrow$ `benchmarks/std_probes/math_scale.jni`
   - `library/std/slice/sort` $\rightarrow$ `benchmarks/std_probes/slice_sort_scale.jni`
   - `library/std/collections/hash_map` $\rightarrow$ `benchmarks/std_probes/collections_hash_map_scale.jni`
2. **文件结构**：
   - 在 `jenny_decl` 围栏中声明 `import std.<模块>`，确保 `jenny check` 与全仓回归门禁（`E36` / `ty_audit` / `zero_diff`）100% 零诊断通过；
   - 在 `jenny_test` 围栏中编写同组规模用例，命名严格匹配 `test "<group>@N=<正整数>"`；
   - **每组至少包含 3 个互异递增规模点**（如 `N=64`、`N=256`、`N=1024`），确保双对数 OLS 回归可算出有意义的决定系数 $R^2_{\text{step}}$。
3. **纯记录零拦截原则（`Q2` / `P2`）**：规模探针单点独立 `load()` 并使用放宽预算 `--scale-budget`（默认 `20_000_000`）；无论某规模点触发超时（`aborted_timeout: true` + `PERF_STEP_BUDGET_EXCEEDED`）、非超时失败还是命中 `PERF_SUPERLINEAR_STEPS`，均**绝不阻断 `std_test.ts` 退出码（仍返 `0`）**。

## 3. 防泄题隔离边界（`Q3` / 编排 FC-3）

- 本目录探针**仅测渐近规模曲线，严禁写入验收对抗边界答案或覆盖留出测试集（holdout）**；
- 在 `std_factory` 编码自愈阶段（`--stage coding`），`tools/std_test.ts` 的终端输出严禁混入规模探针名称与结果，本目录文件亦不打包进入编码模型上下文（`packed_loop`），编码模型全程不可见；
- 验收线编写的对抗留出探针独立于本目录，仅允许在 `--stage accepting` 通过 `--holdout <probe.jni>` 挂载执行。

## 4. 现有示范探针

- [`math_scale.jni`](./math_scale.jni)：面向 `library/std/math/mod` 的最小可运行示范规模探针（`scale_math_clamp@N=64 / 256 / 1024`），可直接运行：
  ```bash
  node compiler/src/jenny.ts check benchmarks/std_probes/math_scale.jni
  node tools/std_test.ts library/std/math/mod --stage accepting
  ```
