# T-20261206-std-lightweight-runner：轨 B 切片 B —— 标准库针对性轻量测试运行器（`tools/std_test.ts`）与只读静态摘要导出

- **来自 / 交给：** 用户拍板（2026-12-01 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`：`Q1`～`Q5` 与 `A1 → A2 → B` 三片拆法）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261206-std-lightweight-runner`](../orchestrator/batches/B-20261206-std-lightweight-runner/plan.md)（单任务批次，`step0_required: true`）
- **分支和起点：** `orch/T-20261206-std-lightweight-runner`，起点 `origin/develop`（前置 `A1` `9d8ca16d`、`A2` `2bdbc13f`、`D324` `2ac1bf21`、`Orch-Std-3` `ce5ec6be` 均已验收合入）
- **权威设计方案：**
  - [`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§1.2–§1.3、§2.1、§3.4–§3.5、§4、§5.1、§6.1 切片 `B`）
  - [`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（§2.4 `std_test_cmd` 占位符契约与 FC-3 防泄题红线）
  - [`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)（§2.2 Wave 1A 纯计算无宿主效果、§7 第 5 条 `@unsafe` 计数为 0）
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

## 第 0 步核对补充（claude-acceptance，2026-12-06）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【补触点·禁止复制】collectRunFiles（compiler/src/jenny_cli.ts:245）是未导出的私有函数，D324 FC-6 已把它定为 check 与 run 共用的唯一装载清单入口，runner.ts 和 revdeps.ts 不得复制这段逻辑。有两种做法：在 jenny_cli.ts 原地加 export（需要时把 RUN_NOT_PASS 一并导出，用来判定“非通过”种类，jenny_cli.ts 导入时没有副作用，可以直接 import）；或者把它迁到 check_file.ts 导出，再让 jenny_cli.ts 改为导入。两种都不改行为，符合 implementation_sop §4.3 的连带修复门槛。jenny_cli.ts 补进触点表，并在任务日志里注明它同属 E16X_FULL_TRIGGERS。
- 【外部探针装配口径·必补】验收线实测：/tmp 下一个无清单探针 import std.math 后调用 math.abs_i64，jenny check 零诊断，但 jenny run 只装载探针本身，判成 fail；在进程内 load 时把 inputs 设为“探针 + library/std/math/mod.jni + mod.jn”就能通过，ld.fileModKeys 也把目标两侧映射为 std.math。因此 --scale-probe 和 --holdout 的装配要写明三点。① inputs 取 collectRunFiles(targetJni).files 并上探针文件，按 resolve 后的路径去重。② load 用目标模块的包；如果需要另作处理，在日志里记下实测依据。③ 只统计 ld.tests 里 site 属于探针文件的用例，否则目标蓝图自带的测试会混进 holdout_total、holdout_passed 和规模点，抬高 holdout_pass_rate、掩盖 overfit_gap。
- 【补探针维度】std_test_test.ts 组 1 至少要有一个探针放在迷你包目录之外，模拟 benchmarks/std_probes/ 的布局。组 6 真实仓库 E2E 除了现有断言，还要断言 math_scale 各规模点 kind === "pass"、每个点的 targetInclusive.t2.abstractSteps > 0、scale_class 正常算出（不能因为点失败落到 unclassified）。holdout 断言 holdout_total 只等于留出文件里的用例数。建议加第 4 刀撤回变异：去掉“按探针文件过滤 ld.tests”，组 1 应变红。
- 【规模点非超时失败】规模探针的点如果是 fail、violation、unrunnable 等非 timeout 结果，要逐点记录 kind，不计入方案 §3.4 的“有效通过规模点数”，也不进 OLS。按 Q2 旁路纯记录的原则，退出码仍为 0；这条写进 tools/README 的 std_test 节。
- 【报告字段对齐方案 §5.1】这样 Orch-Std-4 归并时不用转换。c1_static 用 errors、warnings、gc_forbid_ok、disallowed_effects、safe_sites、unsafe_sites，后两项是计数，清单可以另放 *_list。c2_correctness 用 blueprint_total、blueprint_passed、holdout_ran、holdout_total、holdout_passed、overfit_gap。c3_safety 用 leaks、violations、faults、minor_events。c4_revdeps 在 checked、passed、failed、all_passed 之外，再加 checked_modules（相对路径列表）。c5_profile 和 m3_static 按交接单命名；它们与 §5.1 里 c5_jrt_reference、m3_conciseness 的对应关系写进 tools/README。
- 【效果门禁口径·按更具体条文裁断】交接单 §1.1 第 2 条明确只禁 IO、FileSystem、Net、Env、Process、Unsafe 六项。CAP_TAGS 里还有 Lock，但 effect_inferencer 目前没有任何地方会产生它。disallowedEffects 的门禁集合限定为这六项，减去 --allow-effects；Lock 只进 inferredEffects 记账，不拦截，不扩大门禁范围。
- 【答复确认项 1】同意 unsafeSites 全 AST 计数，加 inferredEffects 里的 Unsafe 能力，两道防线并存。附加要求如下。R16 没有登记 @unsafe，写出来已经会触发 E0112 错误，C1 本身就会以 errors>0 拦下；README 只能把 unsafeSites 写成工具层的纵深计数，不能写成语言特性。--allow-unsafe 只放行 unsafeSites 这一项，不能放行 E0112 等错误（errors === 0 仍然必须满足）。Unsafe 能力（import c）由 --allow-effects Unsafe 放行，和 --allow-unsafe 分开，README 写明。自测锁要单独断言 unsafe_sites>0 这个失败原因。
- 【答复确认项 2】同意顶层和 c5_profile 的字段集（与上面字段对齐条一起执行）。多测试聚合时，memoryDomain 取峰值快照，localityScore 按累加后的 L1–L4 重算，PERF_* 逐测判定；这三条口径写进 README，并注明只供参考、纯记录。
- 【答复确认项 3】同意。补两点：① package.ts:617 解析模块时跳过 jenny_test 段，所以下游只在测试段里导入目标的情况不会进 RevDeps，README 要注明这个已知边界；② std 根模块同时有 mod.jni 和 mod.jn，C4 用配对检查覆盖两侧，日志不要只写 mod.jni。验收线实测，loadPackage(library/std/math/mod.jni) 会装载全部 8 个模块，pkg.edges 里只有根模块 std 依赖 std.math。
- 【答复确认项 4】同意 fnKey 去掉 ~ 后缀归一化再匹配。补探针维度：加一个方法用例（ImplDecl 方法），核实 topFunctions 里方法的 fnKey 格式和 FnSignatureSummary.name（Type.method）对得上；某个测试没有匹配到任何目标函数时，不触发 PERF_ALLOC_IN_PURE_VIEW。
- 【答复确认项 5】同意 targetModKeys 按目标模块路径查 ld.fileModKeys。探针装配按上面第 2 条执行。默认探查 benchmarks/std_probes/<mod>_scale.jni 时，路径以仓库根为基准，建议由工具自身位置推出，而不是 process.cwd()：编排器在 preflight 的 cwd 是 worktree，在 accepting 的 cwd 是导出目录，两者都是仓库根，但不应依赖这一点。示范探针 math_scale.jni 会被 regress E36 第 2 遍、ty_audit 和 zero_diff 扫到，提交态这些项要全绿，单元数变化记进日志。
- 【答复确认项 6】同意规模点逐点独立 load。蓝图和留出测试的重建条件只用确定性规则：出现 timeout 就为后续测试重建 Loaded。删掉“已耗步数超过预算一半”这种启发式条件，避免结果随用例顺序漂移。
- 【std_test_cmd 衔接】tools/README 要写明推荐模板 node tools/std_test.ts {target_module} --stage {stage}。要说明模板由 preflight 和 accepting 共用，不能写死 --holdout，留出探针怎么注入等 Orch-Std-4 接线时定。位置参数缺省时可以回退读环境变量 JENNY_STD_TARGET_MODULE（编排器已注入），和 --stage 回退读 JENNY_STD_STAGE 对称；两者都缺时报用法错误，退出 1。

---

## 完成情况汇总

- **实施方**：`agy-code`（2026-12-06）
- **当前状态**：🔎 自检通过，待独立验收
- **分支与提交**：`orch/T-20261206-std-lightweight-runner`（第 0 步设计卡 `dd610681`、核心实现与自测 `bf2ce324`、无 `.git` 导出副本 `6c` 兼容修正 `fe753d2b`，后接本次 `docs(tasks)` 收口提交）
- **核心交付**：
  1. `compiler/src/check_file.ts` 新增只读静态摘要导出 `inspectModuleStaticSummary`（复用 `checkModuleReport` / `collectSafeScopes` / `countNodeKinds` 与 6 项 `DISALLOWED_GATE_EFFECTS`，零既有行为变动、保留 `checkFile` 锚点、零模块级可变状态）；`compiler/src/jenny_cli.ts` 原地导出 `collectRunFiles` 与 `RUN_NOT_PASS` 供运行器直接复用；
  2. 新建零第三方依赖的单进程运行器 `tools/std_test.ts` 与 `tools/std_test/{types,cli,ols,perf_tags,revdeps,report,runner}.ts` 并纳入 `tools/tsconfig.json`，完整实现 `C1`～`C4` 硬门禁 + `C5` `JrtProfiler`（`targetInclusive`）纯记录零拦截、非 `accepting` 禁挂 `--holdout` 物理隔离、外部探针装配与 `site` 精确过滤、逐点独立 `load()` 的 `@N=` 规模探针 OLS 6 档拟合、全部 9 个 `PERF_*` 标签、同包反向依赖联调与原子报告落盘；
  3. 补齐 `tools/README.md` 第 6 节（单一真值源）、`benchmarks/std_probes/README.md`、最小示范探针 `benchmarks/std_probes/math_scale.jni` 与 6 组 23 项跨平台自测 `tools/tests/std_test_test.ts`，完整落实第 0 步核对补充全部 13 项要求。
- **提交态实测（代码提交 `fe753d2b`）**：
  - 主控 `node tools/orchestrator.ts verify`：✅ 通过（`397.2s`，`preflight` 通过、`impact_scan` 0 预测外变化、`patch_census` `S=78 F=28 T=9 R=264 W=128 K=47 G=12` 净增全 0、**`regress` 47/47**、**`regress --catalog` 一致**）；
  - 导出副本 `spec_corpus.ts --cross-check`（`--full` 敏感入口补跑）：✅ `3115 × 5` 遍 + CLI 16 条抽检 **0 差异**（`86.2s`）；
  - `npm --prefix compiler run typecheck` & `npm --prefix tools run typecheck`：✅ 0 errors；
  - `E37` `16/16`（`runtime 0/0`、`self-test 27/27`）、`E43` `25` 文件 0 违规（`self-test 30/30`）、`E36 ty_audit` `7706` 单元 0 冲突；
  - `node tools/tests/std_test_test.ts`（仓库与无 `.git` 导出副本）：✅ **`23 / 23` 通过**；
  - 受影响 `std_factory` 单测：`orch_std_1_schema_test` `49/49`、`orch_std_2b_loop_test` `77/77`、`orchestrator_std_factory_test` `13/13`；
  - 导出副本 4 刀撤回变异（M1 非 `accepting` 禁 `--holdout`、M2 规模超时不阻断、M3 `C4` 反向依赖联调、M4 探针 `ld.tests` 过滤）：✅ **4 / 4 全部击杀**；
  - `node compiler/tools/docs_audit.ts --all`：✅ 退出码 `0`。
- **任务日志**：[`docs/log/tasks/T-20261206-std-lightweight-runner.md`](../log/tasks/T-20261206-std-lightweight-runner.md)
- **台账与未做**：无需更新台账；不改 `tools/orchestrator/state_machine.ts` / `std_telemetry.ts`；`docs/plan/todo.md` §4.4 切片 `B` 勾选留待独立验收线收尾。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-06；验收对象 `9b49d6f8`；报告 [`2026-12-06_std_lightweight_runner_acceptance.md`](../tests/2026-12-06_std_lightweight_runner_acceptance.md)
- **实测：** 主控事实块 `regress --full` 47/47（`E16x` 5 遍 0 差异）、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `640635000` 健全性 0/0（GC 审计 1 条为既有 `D384`）；验收线导出副本 `std_test_test` 23/23、`tools` 类型检查 0 错误；13 条留出探针（H01–H13）全部符合；未发现本单健全性缺陷。
- **退回原因（漏测，`test_gap`）：** 撤回变异 V4（规模点不再逐点独立 `load()`，改为共享同一个 `Loaded`）和 V5（C4 反向传递闭包退化为只取直接下游）下，`std_test_test.ts` 仍 23/23 全绿。两项都是交接单明文要求的行为（前序复核告知第 1 条与 §1.4 第 4 条；§1.2 第 2 条 Step 4）。实现本身经留出探针 H13、H08 核对正确。
- **返工清单：**
  1. `std_test_test.ts` 补规模点隔离锁：超预算点放在非末位（如首位），断言其余点全部 `pass`、只有该点 `aborted_timeout`、退出 0；要求 V4 变异下变红（参照探针 H13）。
  2. `std_test_test.ts` 补两跳下游锁（`c → b → a`，只有 `c` 能抓到 `a` 的改坏），断言 `checked_modules` 含 `c`、`failed_modules` 只有 `c`、退出 1；要求 V5 变异下变红（参照探针 H08）。
  3. 在导出副本上复跑 V4、V5 两刀并记入任务日志 §5.2，同时更新 `std_test_test` 通过数。
  4. （建议）V6：目标类型析构效果（`typeDropEff`）路径若可构造则补锁，不可构造在日志注明。
- **无需改实现代码；** `docs/plan/todo.md` 切片 `B` 待办留待复核轮通过后再勾选。

---

## 完成情况汇总（返工）

- **实施方**：`agy-code`（2026-12-06，对应验收报告 `2026-12-06_std_lightweight_runner_acceptance.md` `b691eaac`）
- **当前状态**：🔎 自检通过，待独立验收
- **返工提交**：`ceb0f200`（`tools/tests/std_test_test.ts` 补锁，零实现代码改动），后接本次 `docs(tasks)` 收口提交
- **返工闭环**：
  1. **V4 规模点逐点独立 `load()` 锁（`4e`）**：将超 `--scale-budget 500` 的 `scale_iso@N=32` 置于探针首位、后接 `N=4/6/8`，断言仅 `N=32` 标 `timeout` + `aborted_timeout: true`、后续三点全部 `pass`、退出码 `0`；导出副本撤回变异 **V4** 击杀（`exit=1`，`4e` 变红）；
  2. **V5 `C4` 反向传递闭包两跳锁（`2k`）**：构造 `c → b → a` 两跳下游，`a` 缺陷仅在大值处由传递下游 `c` 捕获（`b` 仍通过），断言 `checked_modules` 含 `c`、`failed_modules` 仅含 `c`、退出码 `1`；导出副本撤回变异 **V5** 击杀（`exit=1`，`2k` 变红）；
  3. **V6 目标类型析构效果 `typeDropEff` 锁（`2l`，采纳建议项）**：上游 `dep.Res` 含 `IO` 析构钩子、目标模块 `m` 声明封装结构体 `Wrapper { pub r: dep.Res }` 且函数 `noop()` 纯计算无 IO，断言 `inferred_effects`/`disallowed_effects` 含 `"IO"`、退出码 `1`（`--allow-effects IO` 放行返 `0`）；导出副本撤回变异 **V6** 击杀（`exit=1`，`2l` 变红）。
- **返工提交态实测（`ceb0f200`）**：
  - `npm --prefix tools run typecheck`：✅ 退出码 `0`（0 errors）；
  - `node tools/tests/std_test_test.ts`（仓库与无 `.git` 导出副本）：✅ **`26 / 26` 通过，0 失败**；
  - 导出副本撤回变异 V4 / V5 / V6：✅ **3 / 3 全部击杀**（累计首轮 M1～M4 + 返工 V4～V6 共 **7 / 7 击杀**）；
  - 主控 `node tools/orchestrator.ts verify`：✅ 通过（`424.0s`，`preflight` 通过、`impact_scan` 0 预测外变化、`patch_census` `S=78 F=28 T=9 R=264 W=128 K=47 G=12` 净增全 0、**`regress` 47/47**、**`regress --catalog` 一致**）；
  - `node compiler/tools/docs_audit.ts --all`：✅ 退出码 `0`。
- **任务日志**：[`docs/log/tasks/T-20261206-std-lightweight-runner.md`](../log/tasks/T-20261206-std-lightweight-runner.md)（§5.2 与 §6）
- **台账与未做**：无需更新台账；`docs/plan/todo.md` §4.4 切片 `B` 待办留待独立验收线复核通过后勾选。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-12-06；复核对象 `31fed7b9`（返工代码 `ceb0f200`）；报告 [`2026-12-06_std_lightweight_runner_acceptance_rework.md`](../tests/2026-12-06_std_lightweight_runner_acceptance_rework.md)
- **实测：** 主控事实块 `regress --full` 47/47（`E16x` 5 遍 0 差异）、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `640635001` 健全性 0/0、GC 审计 0；验收线导出副本 `std_test_test` 26/26，首轮留出探针 H01–H13 全部符合，`tools` 类型检查 0 错误。
- **返工核对：** 实现零改动，只新增测试锁 `2k`、`2l`、`4e`。撤回变异 V4、V5、V6 复跑后全部击杀（各只红对应用例）。修法性质沿用首轮判定，属根本。
- **收尾：** 未点名台账或提案；`docs/plan/todo.md` §4.4 切片 `B` 已勾选。
