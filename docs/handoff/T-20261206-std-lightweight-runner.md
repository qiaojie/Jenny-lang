# T-20261206-std-lightweight-runner：轨 B 切片 B —— 标准库针对性轻量测试运行器（`tools/std_test.ts`）与只读静态摘要导出

- **来自 / 交给：** 用户拍板（2026-12-01 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`：`Q1`～`Q5` 与 `A1 → A2 → B` 三片拆法）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261206-std-lightweight-runner`](../orchestrator/batches/B-20261206-std-lightweight-runner/plan.md)（单任务批次，`step0_required: true`）
- **分支和起点：** `orch/T-20261206-std-lightweight-runner`，起点 `origin/develop`（前置 `A1` `9d8ca16d`、`A2` `2bdbc13f`、`D324` `2ac1bf21`、`Orch-Std-3` `ce5ec6be` 均已验收合入）
- **权威设计方案：**
  - [`docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§1.2–§1.3、§2.1、§3.4–§3.5、§4、§5.1、§6.1 切片 `B`）
  - [`docs/plan/2026-11-28_orchestrator_std_extension_plan.md`](../plan/2026-11-28_orchestrator_std_extension_plan.md)（§2.4 `std_test_cmd` 占位符契约与 FC-3 防泄题红线）
  - [`docs/plan/2026-11-28_phase1_std_construction_plan.md`](../plan/2026-11-28_phase1_std_construction_plan.md)（§2.2 Wave 1A 纯计算无宿主效果、§7 第 5 条 `@unsafe` 计数为 0）
- **前序复核告知（必读衔接）：**
  1. `A1` 复核报告告知 #2：同一个 `Loaded`（一次 `load()`）共享一个 `StepLimit` 预算，一条测试超时后后续测试也会跟着超时；因此 `std_test.ts` 运行专用 `@N=` 规模探针（或独立超时隔离测试）时须**逐规模点独立 `load()`**，确保单个大尺寸点撞上 `scaleBudget` 仅标 `aborted_timeout: true`、不连带污染其他规模点，且退出码保持 `0`；
  2. `A2` 复核报告告知 #4：开启 `emitProfileHooks: true` 后宿主 JS 递归栈上限略降约 3%；调用 `load()` 后须经 `ld.fileModKeys` 获取目标模块精确 `modKey` 传入 `targetModKeys`，确保 `targetInclusive` 精确归属且彻底排除 `test` 体构造噪声。
- **结构设计卡：** 不适用（不改语言语义、AST 节点身份或检查器判定规则；但因需在 `compiler/src/check_file.ts` 新增只读静态摘要导出函数并与 `tools/std_test.ts` 对接 `std_test_cmd` 模板契约，本单保留第 0 步轻量核对接口签名与路径边界）。
- **落地的提案：** 无。
- **关联台账：** 无（纯标准库测试与观测工具建设，不关闭既有缺陷台账，不引入 `TEMP(Txx)`）。

---

## 1. 要做什么

### 1.1 编译器只读静态摘要导出（`compiler/src/check_file.ts`）

在 `compiler/src/check_file.ts` 新增只读导出函数（如 `inspectModuleStaticSummary(filePath, opts?)`），**不改动 `frontendRun` 与 CLI 任何既有行为**，为 `std_test.ts` 的 `C1` 与 `M3` 提供进程内单一真值源：
1. 复用既有 `frontendRun` / `checkModuleReport`（支持传 `gcPolicy: "forbid"`，自动包含 `D324` 配对 `.jni` + `.jn` 检查）返回 `errors`、`warnings`、诊断码列表与 `gcForbidOk`；
2. 复用 `verify/effect_inferencer.ts` 的 `inferEffects` 提取目标模块的推导效果集合 `inferredEffects`（及对照 `allowedEffects` 算出的 `disallowedEffects`，Wave 1A 纯计算模块禁止 `IO`/`FileSystem`/`Net`/`Env`/`Process`/`Unsafe`）；
3. 复用 `core/safe_scope.ts` 的 `collectSafeScopes` 与 Surface/Core 属性扫描，提取目标模块（`.jni` + 配对 `.jn`）的 `@safe` 位点清单与 `@unsafe` 位点清单（供 Wave 1A 校验 `unsafeSites === 0`）；
4. 复用 `frontend/surface_ast.ts` 的 `countNodeKinds` 统计 `.jni` 声明与 `.jn` 实现的 AST 节点计数及有效 LOC（不含空行与纯注释行，供后续 `M3` 归并消费）。
5. 严格遵守 `E37`（零模块级可变状态，入口调用 `resetCompilerState()`）与 `E43`（导入方向合法）。

### 1.2 单进程轻量级测试与观测运行器（`tools/std_test.ts` + `tools/std_test/`）

严格按方案 `v3` §2.1、§3.4–§3.5、§4 实现单进程、零第三方依赖的 `tools/std_test.ts`（并同步在 `tools/tsconfig.json` 的 `include` 中新增 `"./std_test/**/*.ts"`，确保 `npm --prefix tools run typecheck` 覆盖全部子模块）：

1. **CLI 接口与 `Orch-Std-3` `std_test_cmd` 衔接**：
   - 支持参数：
     - 目标模块路径（如 `library/std/cmp/mod` 或 `library/std/cmp/mod.jni`，自动定位配对 `.jni`/`.jn`）；
     - `--stage <coding | preflight | accepting>`（缺省可兜底读环境变量 `JENNY_STD_STAGE`，均缺失或非法值直接报用法错退出 `1`）；
     - `--holdout <probe.jni>`：**防泄题硬门禁**——仅在 `--stage accepting` 允许使用；在 `coding` 或 `preflight` 阶段传入 `--holdout` 必须**当场报错拒绝（退出码 `1`）**，从工具层物理封死编码自愈环泄题可能（方案 `Q3` / 编排 FC-3）；
     - `--scale-probe <probe.jni>`（可选，默认按约定探查 `benchmarks/std_probes/<mod>_scale.jni` 是否存在）与 `--scale-budget <n>`（默认 `20_000_000`）；
     - `--report-out <path>`（可选，原子写入单份独立 `StdStepReport` JSON——临时文件写完后 `rename`，**绝不直接追加共享 `.jsonl`**，确保影子矩阵多进程并发零写冲突）；
     - `--allow-effects <comma-list>`（默认空集，即 Wave 1A 纯计算零宿主效果；对 `std.io`/`fs`/`net`/`env`/`process` 等宿主效果模块允许显式放行）；
     - `--allow-unsafe`（默认 `false`，即 Wave 1A 要求 `@unsafe` 计数为 `0`）；
     - `--no-revdeps`（可选跳过 `C4` 反向依赖联调；`coding` 阶段默认不跑 `C4`，`preflight` / `accepting` 默认必跑 `C4`）。
2. **四步单进程流水线（`C1`～`C5`）**：
   - **Step 1（`C1` 静态契约与域洁净度，硬门禁）**：调用 `check_file.ts` 新增的只读摘要导出函数，按 `--gc-policy=forbid` 校验配对 `.jni` + `.jn`；`coding` / `preflight` 阶段要求 `errors === 0`（警告记账不阻断）、`disallowedEffects.length === 0`、`unsafeSites === 0`（除非显式 `--allow-unsafe`）；`accepting` 阶段要求 `errors === 0 && warnings === 0`；
   - **Step 2（`C2` + `C3` + `C5` 蓝图测试 + 旁路计数，硬门禁 + 纯记录）**：进程内复用 `compiler/src/backend/js/run.ts` `load()` + `runOne()`，默认 `budget = 1_000_000`、`strict: true`（`--strict-handles`）、`profile: true`、`emitProfileHooks: true`、`elideArenaChecks: true`，并经 `ld.fileModKeys` 传入目标模块精确 `targetModKeys`；校验全部蓝图测试 `pass`、`leaks === 0`、`violations === 0`、`faults === 0`、`minor === 0`（功能测试 `timeout` 算失败）；
   - **Step 3（专用 `@N=` 规模探针［旁路纯记录］ + 留出对抗探针［仅 `accepting` 硬门禁］）**：
     - **留出对抗探针（`--holdout`，仅 `accepting`）**：按 `budget = 1_000_000`、`strict: true` 硬门禁运行，计算 `holdout_pass_rate` 与 `overfit_gap = blueprint_pass_rate - holdout_pass_rate`；
     - **专用规模探针（`test "<group>@N=<规模整数>"`）**：每个规模点**独立 `load()`** 使用 `scaleBudget`（默认 `20_000_000`），仅基于 **`targetInclusive`**（彻底剔除 `test` 体构造噪声）执行 $\ge 3$ 点双对数 OLS 线性回归，算出 $\hat{\alpha}_{\text{step}}$、$R^2_{\text{step}}$、$\hat{\beta}_{\text{alloc}}$ 并按方案 §3.4 完整 6 档分类（含过渡区间 `"unclassified"`）；规模探针某点撞上 `StepLimit` 时**不阻断退出码（仍返 `0`）**，仅标 `aborted_timeout: true` 并附标签 `PERF_STEP_BUDGET_EXCEEDED`；
   - **Step 4（`C4` 包内反向依赖增量联调，`preflight` / `accepting` 必跑，硬门禁）**：
     - 复用 `compiler/src/module/package.ts` 解析 `library/std/Tapestry.toml` 与模块 `import` 图，求目标模块 $m$ 在 `std` 包内的反向传递闭包 $\text{RevDeps}(m)$；
     - 进程内对每个受影响下游模块执行 `check (--gc-policy=forbid)` + `run (--strict-handles)`，确保下游消费方零回归破坏（无下游依赖时记 `checked: 0, passed: 0, failed: 0`）。
3. **`jrt` 观测到的参考异味标签（`PERF_*` —— 纯记录零拦截，方案 §3.5）**：
   - 基于 `targetInclusive` 计算全部 9 个参考标签（`PERF_VEC_REALLOC_CHURN`、`PERF_CLONE_IN_LOOP`、`PERF_AGG_COPY_IN_LOOP`、`PERF_GUARD_IN_HOT_LOOP`、`PERF_ALLOC_IN_PURE_VIEW`、`PERF_SUPERLINEAR_STEPS`、`PERF_LOW_LOCALITY_POINTER_CHASE`、`PERF_HIGH_DOMAIN_SPACE_OVERHEAD`、`PERF_STEP_BUDGET_EXCEEDED`），在输出与报告中明确标定 `metric_source: "jrt_reference"`、`cost_model_version: 1`、`compiler_commit`（从当前仓库 `git rev-parse --short HEAD` 读取，导出副本无 `.git` 时回退 `"unknown"`）与 `jn_sha256`；
   - **核心铁律（`Q2` / `P2`）**：**任何 `PERF_*` 标签或规模探针超预算都绝不让 `std_test.ts` 返回非 0 退出码**；只有 `C1`～`C4` 功能/安全硬门禁失败、非法参数或非 `accepting` 传 `--holdout` 才返回退出码 `1`。
   - **防泄题输出纪律（`Q3` / 编排 FC-3）**：`coding` 阶段的终端摘要输出仅输出与黑盒契约相容的精简摘要（不泄露留出信息，也不混入规模探针结果）。

### 1.3 文档与基准规范落地

1. **`tools/README.md`**：在目录总览与正文新增 `std_test.ts` 完整说明节，作为命令行参数、`StdStepReport` Schema 与 `@N=` 规模探针命名约定的**单一真值源**（落实方案 §3.4 / §6.1）；
2. **`benchmarks/std_probes/README.md`**（新建）：遵循 [`docs/rules/project_discipline.md`](../rules/project_discipline.md) 基准目录规范，说明标准库专用规模探针的目录定位、`<mod>_scale.jni` 命名规范（每组 $\ge 3$ 个递增 `@N=` 规模点）、防泄题隔离边界（不含验收对抗边界答案，编码模型不可见）及与 `benchmarks/seed_10/` 的分工；同时提供一个最小真实可运行的示范规模探针（或放在测试夹具中，避免污染现有回归；若放 `benchmarks/std_probes/` 须确保 `jenny check` 与 `std_test.ts` 100% 通过）。

### 1.4 跨平台自动化合成对抗自测（`tools/tests/std_test_test.ts`）

纯 Node + 临时目录（零 `/bin/bash`、零 POSIX `tar` 依赖，Windows 与 Linux 均可原生一键运行），覆盖以下全部正反例锁：
1. **正向完整闭环**：临时构造迷你 `std` 包（含纯模块 `a`、依赖 `a` 的下游模块 `b`、`Tapestry.toml`、规模探针 `a_scale.jni` 与留出探针 `a_holdout.jni`），跑 `--stage accepting --holdout ... --scale-probe ... --report-out ...` 退出码 `0`，验证 `StdStepReport` JSON 含完整 `c1_static`、`c2_correctness`（`overfit_gap === 0`）、`c3_safety`、`c4_revdeps`（实际检出并测通下游 `b`）、`c5_profile`（`targetInclusive` 非空、`cost_model_version: 1`、`metric_source: "jrt_reference"`、`jn_sha256`）；
2. **硬门禁拦截锁（必返退出码 `1`）**：
   - `C1` 静态编译错误 / 使用 `gc`（违反 `--gc-policy=forbid`）/ 越界宿主效果（如 `IO`）/ 含 `@unsafe` / `accepting` 阶段存在警告；
   - `C2` 蓝图测试失败、留出探针失败（且 `overfit_gap > 0`）、蓝图功能测试死循环撞 `1_000_000` 步 `StepLimit`；
   - `C3` `--strict-handles` 泄漏或违例；
   - `C4` 破坏被测模块契约导致下游消费方 `b` 失败；
3. **防泄题硬隔离锁（`Q3`）**：`--stage coding` 与 `--stage preflight` 传入 `--holdout` 均当场报错拒绝（退出码 `1`）；
4. **纯记录零拦截锁（`Q2` / `P2`）**：
   - 构造触发 `PERF_VEC_REALLOC_CHURN`、`PERF_CLONE_IN_LOOP`、`PERF_SUPERLINEAR_STEPS`（$O(N^2)$ 3 点 OLS $\hat{\alpha} \ge 1.75$ 且 $R^2 \ge 0.90$）、`PERF_LOW_LOCALITY_POINTER_CHASE`（`handle`/链式指针追逐 vs 连续 `Vec`）、`PERF_HIGH_DOMAIN_SPACE_OVERHEAD` 的合法模块，验证标签精准命中且 **`std_test.ts` 退出码恒为 `0`**；
   - 构造规模探针最大规模点撞上小 `--scale-budget`（如 `500`）超时，验证该规模点标 `aborted_timeout: true`、命中 `PERF_STEP_BUDGET_EXCEEDED`、不影响同文件其余规模点，且 **`std_test.ts` 退出码恒为 `0`**；
5. **OLS 回归边界锁**：验证 $< 3$ 点、$R^2 < 0.90$、常数步数（`<= 16`）、过渡区间 `(0.35, 0.80)` 与 `(1.35, 1.75)` 均精确归类（零未定义空洞）；
6. **真实仓库 `library/std/math` / `mem` 端到端实测**：直接在真实仓库 `library/std/math`（或 `mem`）上调用真实 CLI `node tools/std_test.ts` 验证退出码 `0` 与 `StdStepReport` 正常落盘。

---

## 2. 不做什么

1. 本单**不修改** `compiler/src/verify/`（与 `Slice C` 完全零重叠）、`compiler/src/backend/`、`compiler/runtime/`、`library/std/`、`docs/design/specs/`、`formal/`；
2. 本单**不修改** `tools/orchestrator/state_machine.ts` 或 `std_telemetry.ts`（`Orch-Std-3` 已通过 `std_test_cmd` 模板钩子预留好集成口；`perf_trajectories.jsonl` 归并接线留待 `Orch-Std-4` Pilot 按需联动）；
3. 本单**不启动** `Orch-Std-4` Pilot 或编写 Wave 1A 业务标准库模块；
4. 严禁引入第三方 npm 依赖，严禁新增 `TEMP(Txx)`。

---

## 3. 完成标准（提交态全绿）

1. `node tools/tests/std_test_test.ts` 全部正反例通过（退出码 `0`）；
2. `npm --prefix tools run typecheck`（Linux/装有 `typescript` 环境）及 `npm --prefix compiler run typecheck` 退出码 `0`；
3. 受影响工具单测（`orch_std_1_schema_test`、`orchestrator_std_factory_test`、`orch_std_2b_loop_test`）全绿；
4. `cd compiler && node tools/regress.ts --full`（本单修改敏感入口 `compiler/src/check_file.ts`〔`E16X_FULL_TRIGGERS`〕，按实施 SOP §5 实施期 G4 与验收期均须跑 `--full`；含 `E37 state_guard` 与 `E43`）与 `node tools/regress.ts --catalog` 全项通过；`tools/impact_scan.ts` 预测外变化 **0**（`check_file.ts` 零既有行为变化）；
5. 导出副本上执行至少 **3 刀撤回变异**并记入任务日志：① 撤回非 `accepting` 禁挂 `--holdout` 门控（`std_test_test.ts` 变红）；② 撤回规模探针 `StepLimit` 不阻断退出码（改为返 `1`，`std_test_test.ts` 变红）；③ 撤回 `C4` 反向依赖联调（下游破损仍返 `0`，`std_test_test.ts` 变红）；
6. `node compiler/tools/docs_audit.ts --all` 与 `node tools/preflight.ts --task T-20261206-std-lightweight-runner --base develop` 均退出码 `0`。
7. **独立验收线收尾**：结论为“已验收”时，按新规则顺手勾选 [`docs/plan/todo.md`](../plan/todo.md) §4.4 中的“切片 `B`”对应待办行。
