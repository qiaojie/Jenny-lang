# 任务日志：`T-20261210-std-found-3-std-test-gates`（`Std-Found-3`：`tools/std_test.ts` 正式版硬门禁升档）

- **任务 ID**：`T-20261210-std-found-3-std-test-gates`
- **批次**：`B-20261210-std-found-3-5`（第 1 单，与并行批 `B-20261210-ref-c99-lower` 零文件冲突并行）
- **交接单**：[`docs/handoff/T-20261210-std-found-3-std-test-gates.md`](../../handoff/T-20261210-std-found-3-std-test-gates.md)
- **工作分支**：`orch/T-20261210-std-found-3-std-test-gates`
- **基准 `HEAD`**：`0e4e955f`（工作区干净）
- **状态**：🔎 自检通过，待独立验收（返工实现提交 `c5df73ba`，`orchestrator.ts verify` 50/50 已入账）

---

## 0. 第 0 步基线实测与现状核查

以下结论均在基准 `0e4e955f` 上只读实测（未修改任何仓库文件）：

1. **既有单测基线**：`node tools/tests/std_test_test.ts` 全绿 **`26 / 26`**（耗时 19s）。
2. **宿主原生工具链实测**（Linux `aarch64`）：
   - `detectC99Toolchain()` 返回 `cc: "clang"`, `ar: "llvm-ar"`, `ccVersionLine: "Ubuntu clang version 21.1.8 (6ubuntu1)"`；
   - `probeHost32BitSupport()` 返回 `false`（本机无 32 位原生编链）；
   - `clang -std=c11 -fsanitize=address,undefined` 编译并运行最小 C 程序退出码 **`0`**。
3. **现存 `library/std/` 模块 C99 64 位实测**（`jenny test <file> --backend=c99 --strict-handles --rt-audit=alloc --gc-policy=forbid --sanitize=address,undefined`）：
   - `library/std/math/mod.jni`：1/1 通过，退出码 `0`；
   - `library/std/mem/mod.jni`：1/1 通过，退出码 `0`；
   - `library/std/cmp/mod.jni`：12/12 通过，退出码 `0`，`auditLiveAllocs = 0`；
   - `library/std/math/int.jni`：19/19 通过，退出码 `0`。
4. **双后端用例名与仓外 `--holdout` 关键发现（实测防坑）**：
   - **`BlueprintAssert` 命名格式差异**：对 `library/std/cmp/mod.jni` 对比 `jenny run --json` 与 `jenny test --backend=c99 --json`：
     - `test "..."` 块（`BlueprintTestBlock`）：双端名称 100% 相同（如 `"Reverse<T> ordering, equality, hash, default, and clone"`）；
     - 裸顶层 `assert(...)`（`BlueprintAssert`）：`jrt` 输出 `"library/std/cmp/mod.jni:128"`（`<file>:<line>`），而 `C99` 输出 `"assert#1@L128"`（`assert#<idx+1>@L<line>`，见 `compiler/src/backend/c99/emit_stmt.ts:2864`）。若按裸字符串比对将在合法模块上误报双端分叉；按行号统一归一化为 `assert@L<line>` 即可 1:1 精确对齐。
   - **仓外 `--holdout` 探针 C99 装配要求**：`compiler/src/backend/c99/emit_expr.ts:309` 要求所有发射的表达式都已完成类型检查标注 `e.ty`（未检查直接送入 `coreOf` 会抛 `[MISSING_EXPR_TYPE]`）。实测验证：对仓外无清单留出探针（如 `/tmp/.../ext_probes/a_holdout.jni` 导入 `mini_std.a`），按物理行号偏移解析各段后，复用目标包的 `prep.pkg` 调用 `checkModuleReport(segAst, segBps, stem, prep.pkg, false, { gcPolicy: "forbid" }, targetPtrBytes)` 注入类型标注，再将 `[...hoCores, ...prep.coreFiles]` 与 `entryBlueprintFiles: hoCores` 传入稳定导出 `runC99BlueprintTests`（`entryOnly: true`），成功产出 `total=2, passed=2, failed=0, exit=0, auditLiveAllocs=0` 且零修改 `compiler/src/`。
   - **既有测试夹具 C99 兼容性**：实测 `std_test_test.ts` 中 `2c`（`import std.io`）、`2i`（`--strict-handles` 拦截主柄带活 guard 析构，C99 报 `fault(HANDLE_DESTROY_WITH_LIVE_GUARD)`、`exit=1`）、`4c`（`handle(own) DNode` 链表）在 C99 64 位 + ASan/UBSan + `--strict-handles` + `--rt-audit=alloc` 下均行为一致且 `auditLiveAllocs = 0`；唯 `2h`（死循环）在 `jrt` 触发 `timeouts = 1`，C6 须对 `jrt` 已超时的套件短路跳过原生执行并显式标 `passed = false, skipped_reason = "jrt_timeout"`，既维持失败关闭又避免空转 30s 超时。

---

## 1. 全仓触点扫描与并行零冲突核对

### 1.1 检索命令与范围

为满足 `implementation_sop.md` §4.2 第 3 条（只读导出副本无 `.git` 亦可同口径复核），检索目录限定为 `tools/`、`benchmarks/`、`docs/rules/`：

```bash
rg -n "std_test|StdStepReport|StdTestCliOptions|parseStdTestCli|runStdTestPipeline|formatTerminalSummary" tools/ benchmarks/ docs/rules/
rg -l "std_test|StdStepReport|StdTestCliOptions|parseStdTestCli|runStdTestPipeline|formatTerminalSummary" tools/ benchmarks/ docs/rules/
```

共命中 **20 个文件**，另核对只读依赖的编译器导出入口（`compiler/src/backend/c99/index.ts`、`compiler/src/check_file.ts`、`compiler/src/sema/check.ts`、`compiler/src/frontend/module_scope.ts`、`compiler/src/frontend/fence_extractor.ts`、`compiler/src/core/lower.ts`、`library/std/CHECKLIST.md`）。

### 1.2 触点矩阵（全部命中文件逐一写明改 / 不改）

| 路径 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `tools/std_test.ts` | **改** | 更新文件头退出码纪律注释（从“仅 C1–C4 硬门禁”更新为包含 C6 / 显式 C5 硬预算 / R-Std-7 硬门禁），入口编排逻辑保持薄壳不变 |
| `tools/std_test/types.ts` | **改** | 扩展 `StdTestCliOptions` 与向后兼容扩展 `StdStepReport`（新增 `c5_budget`、`c6`、`english_gate` 及相关类型），保留既有全部字段与 `schema_version: 1` |
| `tools/std_test/cli.ts` | **改** | 新增 CLI 选项解析与冲突校验：`--c99` / `--no-c99`、`--c99-bits32`、`--c99-sanitize`、`--max-allocs`、`--max-steps`、`--max-scale-alpha`、`--max-step-ratio`、`--english-only` / `--check-english` |
| `tools/std_test/runner.ts` | **改** | 在单进程流水线中串联新门禁模块：蓝图头部预算/成熟度元数据解析 → `R-Std-7` 英文门禁 → C1–C4/C5 → `C5` 可声明硬预算守卫 → `C6` C99 双字长门禁，统一汇总 `gate_failures` 与 `gate_passed` |
| `tools/std_test/report.ts` | **改** | 扩展 `formatTerminalSummary` 输出 `C5` 硬预算、`C6` C99 双字长与 `R-Std-7` 英文门禁摘要；严格守住 `coding` 阶段防泄题（不泄露 holdout 与规模探针） |
| `tools/std_test/c99_gate.ts` | **新增** | `C6` 原生 C99 双字长与零泄漏硬门禁独立模块（只读复用 `compiler/src/backend/c99/index.ts` 与 `check_file.ts`，实现宿主 sanitizer 探测、64/32 位执行、仓外 holdout 检查装配、四重失败关闭校验与双端用例名归一化对拍） |
| `tools/std_test/budget.ts` | **新增** | `C5` 唯一蓝图头部 `<!-- std_test: ... -->` 元数据解析器、CLI 覆盖合并与硬预算判定器（`max_allocs` / `max_steps` / `max_scale_alpha` / `max_step_ratio` + 脱敏自愈诊断） |
| `tools/std_test/english_gate.ts` | **新增** | `R-Std-7` 全英文零 CJK 静态门禁（正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`、`CHECKLIST.md` 矩阵只读解析、`.jni` 头部 `tier=` 优先判定与精确行/列/片段报告） |
| `tools/README.md` | **改** | 同步更新第 6 节 `std_test.ts` CLI 参数表、退出码纪律、`<!-- std_test: ... -->` 蓝图元数据唯一语法、新增 `c5_budget` / `c6` / `english_gate` Schema 映射与目录总览 |
| `tools/tests/std_test_test.ts` | **改** | 保持既有 26 条单测 100% 绿灯，新增第 `[7]`（C6 C99 双字长/零泄漏/双端分叉/`bits32=on` 失败关闭）、`[8]`（C5 蓝图头/CLI 硬预算放行与拦截/无预算兼容）、`[9]`（R-Std-7 `on`/`auto`/`off` 与 `CHECKLIST` 联动）全套正反例单测 |
| `tools/std_test/ols.ts` | 不改 | `@N=` 名称解析与双对数 OLS 6 档拟合职责独立，`c5_budget` 直接消费其产出的 `ScalingGroupReport` |
| `tools/std_test/perf_tags.ts` | 不改 | 9 项 `PERF_*` 异味标签仍维持纯记录不拦截语义，与可声明 `c5_budget` 硬预算正交 |
| `tools/std_test/revdeps.ts` | 不改 | `C4` 包内反向依赖传递闭包联调逻辑独立且已完备 |
| `tools/tsconfig.json` | 不改 | 第 10 行已含 `"./std_test/**/*.ts"`，新增 3 个子模块自动纳入严格类型检查 |
| `tools/orchestrator/gates.ts` | 不改 | 已按 `node tools/std_test.ts {target_module} --stage {stage}` 与 `JENNY_STD_STAGE` 调起 `std_test.ts`；升档后 `preflight`/`accepting` 自动生效，无需改编排器代码 |
| `tools/orchestrator/state_machine.ts` | 不改 | 仅透传 `std_test_cmd` 配置，不依赖 `StdStepReport` 内部结构 |
| `tools/orchestrator/types.ts` | 不改 | 仅校验 `std_test_cmd` 字符串配置，无需修改 |
| `tools/tests/orch_std_1_schema_test.ts` | 不改 | 仅测 `batch.json` schema 解析，不受影响（回归验证零破坏） |
| `tools/tests/orchestrator_std_factory_test.ts` | 不改 | 使用自定义 mock `std_test_hook.mjs`，不受影响（回归验证零破坏） |
| `benchmarks/std_probes/README.md` | 不改 | 仅说明规模探针命名与纯记录默认行为（主契约单一真值源在 `tools/README.md`） |
| `benchmarks/std_probes/math_scale.jni` | 不改 | 既有示范探针，`std_test_test.ts` `6a` 直接验证兼容性 |
| `docs/rules/std_production_bar.md` | 不改 | 现行准出规范已完整定义 `R-Std-3` / `R-Std-6` / `R-Std-7`，本单为其落地工具实现 |
| `docs/rules/agent_collaboration.md` | 不改 | 仅举例提及 `std_test --stage`，无需修改 |

### 1.3 并行零冲突与零平行表确认

- **并行红线硬承诺**：绝对不修改 `compiler/src/`、`compiler/runtime/`、`runtime/c99/`、`library/`、`.agents/`、`docs/ledger/`（`compiler/src/backend/c99/` 与 `lower/` 由并行批 `B-20261210-ref-c99-lower` 独占；`C6` 仅只读调用稳定导出 `runC99BlueprintTests`、`probeHost32BitSupport`、`detectC99Toolchain`、`C99CodegenError`、`C99UnsupportedError` 与 `check_file.ts` 既有导出）。
- **零平行状态表确认**：
  - 模块成熟度（`Stub` / `Prototype` / `Frozen-Blueprint` / `Production`）直接从目标 `.jni` 头部注释 `<!-- std_test: tier=... -->` 与 `library/std/CHECKLIST.md` 实时只读解析，**绝不在 `tools/std_test/` 中硬编码平行模块成熟度表**；
  - `C5` 硬预算仅存在唯一解析器 `tools/std_test/budget.ts`（蓝图头部注释 + CLI 覆盖）；
  - `C6` 仅复用 `compiler/src/backend/c99/index.ts` 与 `compiler/src/check_file.ts`，不另建平行编译驱动或平行状态缓存（零模块级可变状态）。

---

## 2. 架构与接口设计（改什么 / 不改什么）

### 2.1 `C6` 原生 C99 双字长与零泄漏硬门禁（`tools/std_test/c99_gate.ts`）

#### A. CLI 选项与阶段策略
- `--c99` / `--no-c99`（互斥，同时传入报 CLI 参数错退出码 `1`）：
  - `stage === "coding"`：默认 `runC99 = false`（仅跑 `jrt` 保持秒级自愈反馈；传 `--c99` 可显式启用）；
  - `stage === "preflight" | "accepting"`：默认 `runC99 = true`（必跑 C99 64 位；仅显式 `--no-c99` 关闭）。
- `--c99-bits32 <auto|on|off>`（默认 `"auto"`）：
  - `auto`：调用 `probeHost32BitSupport()`；支持则必跑 `targetPtrBytes: 4`，不支持则记录 `bits32_status: "skipped_no_toolchain"`（不阻断 64 位通过）；
  - `on`：要求必跑 32 位；若 `probeHost32BitSupport() === false`，**失败关闭**（`bits32_status: "failed_no_toolchain"`, `c6.passed = false`, `gate_passed = false`, 退出码 `1`）；
  - `off`：记录 `bits32_status: "disabled"`，不跑 32 位。
- `--c99-sanitize <auto|on|off>`（默认 `"auto"`）：
  - 新增纯函数 `probeHostSanitizerSupport(targetPtrBytes: 4 | 8, sanitizers: readonly string[])`：通过 `detectC99Toolchain()` 在临时目录编译并执行最小 C11 程序（`-fsanitize=address,undefined`），编译与执行均退出码 `0` 才判支持，并立即清理临时目录；
  - `auto`：Linux 上探测 `["address", "undefined"]`，支持则开启并记 `sanitize_status: "enabled"`；非 Linux 或探测失败记 `sanitize_status: "skipped_unsupported"` 并以 `sanitize: []` 运行；
  - `on`：要求开启 `["address", "undefined"]`；若宿主非 Linux 或 64 位探测失败（或 32 位启用且 32 位不支持时，见确认项 3），**失败关闭**（`sanitize_status: "failed_unsupported"`, `c6.passed = false`, 退出码 `1`）；
  - `off`：`sanitize_status: "disabled"`, `sanitize: []`。
- **冲突参数防线**：若同时指定 `--no-c99`（或处于 `coding` 阶段未指定 `--c99`）且显式指定 `--c99-bits32=on` 或 `--c99-sanitize=on`，直接报 CLI 参数冲突错误退出码 `1`，绝不静默忽略显式 `on`。

#### B. 核心执行与四重硬校验
当 `opts.runC99 === true` 时：
1. 若 `staticSum.errors > 0`（C1 静态未通过）：不编 C99，记 `ran: false, passed: false, skipped_reason: "c1_static_errors"`（此时 `gate_passed` 已因 C1 为 `false`）。
2. 若目标蓝图在 `jrt` 执行中已有 `timeouts > 0`：跳过蓝图 C99 执行防死循环阻塞，记 `passed: false, skipped_reason: "jrt_timeout"`（失败关闭，不伪造通过）。
3. 正常执行（64 位必跑；32 位按 `bits32Mode` 决定）：
   - **蓝图套件**：`prepareCheckedCoreProgram(runEntryPath, { gcOpts: { gcPolicy: "forbid" }, targetPtrBytes })` → 若 `totalErrors > 0` 直接失败关闭 → 调用 `runC99BlueprintTests(input, { entryOnly: true, gcPolicy: "forbid", strictHandles: true, auditAlloc: true }, { sanitize, cacheDir }, { auditAlloc: true, timeoutMs: 30_000 })`，`finally` 中 `rmSync(dirname(suite.build.binaryPath), { recursive: true, force: true })` 杜绝临时目录泄漏；`cacheDir` 指向 `join(STD_TEST_REPO_ROOT, ".jenny-cache")`（已在 `.gitignore` 忽略，复用 `libjenny_rt.a` 缓存）。
   - **留出套件（仅 `stage === "accepting" && holdoutPath !== null`）**：
     - 若 `jrt` 留出套件已超时，同样记 `skipped_reason: "jrt_holdout_timeout"` 并判失败；
     - 独立函数 `prepareHoldoutC99Input(holdoutPath, targetPrepared, targetPtrBytes)`：
       1. 若留出文件所在包为独立清单包（`!probePkg.isManifestLess`）或其自身 `prepareCheckedCoreProgram(holdoutAbs, { gcOpts: { gcPolicy: "forbid" }, targetPtrBytes })` 零错误完成（如 `library/std/` 仓外探针 `import std.cmp`），直接使用该结果（并确保 `entryBlueprintFiles` 仅含留出文件自身段）；
       2. 否则（如仓外无清单探针导入非 `std` 临时包 `mini_std.a`），按物理文件行号偏移解析 `holdoutAbs` 各段，复用 `targetPrepared.pkg` 对每段执行 `checkModuleReport(segAst, segBps, stem, targetPrepared.pkg, false, { gcPolicy: "forbid" }, targetPtrBytes)`（任何词法/语法/fence/语义错误即失败关闭），合并 `files: [...hoCores, ...targetPrepared.coreFiles]`、`blueprintFiles: [...hoCores, ...targetPrepared.blueprintFiles]`、`entryBlueprintFiles: hoCores`。
4. **四重硬校验（任一不通过即判 `c6.passed = false`、`gate_passed = false`）**：
   - `run.exitCode === 0 && suite.failed === 0 && suite.passed === suite.total`；
   - `run.auditLiveAllocs === 0`（`null` 或 `> 0` 一律判原生内存泄漏/审计缺失失败）；
   - **双端对齐校验**：对比 `jrt` 同源用例列表（`blueprint` / `holdout`）：
     - `c99.total === jrt.total` 且 `c99.passed === jrt.passed`；
     - 经 `normalizeCaseKey(name, backend)` 归一化后的用例集合 100% 相等（`test "..."` 保留原名；`BlueprintAssert` 的 `jrt` `<file>:<line>` 与 `C99` `assert#<n>@L<line>` 统一映射为 `assert@L<line>`）；
     - 任一用例缺失、多出或单端失败均写入 `parity_mismatches` 并判失败；
   - 留出探针 `suite.total === 0` 判失败关闭。

---

### 2.2 `C5` 可声明硬预算守卫（`tools/std_test/budget.ts`）

#### A. 唯一蓝图头部元数据解析器
- **扫描边界**：仅读取目标 `.jni` 文件首个代码围栏行（`/^\s*`{3,}/`）之前的 Markdown 头部文本，避免误匹配代码块正文。
- **唯一语法**：匹配 `<!--\s*std_test\s*:([\s\S]*?)-->`（全局匹配允许头部分多行写多条注释），内部按逗号或换行拆分为 `key=value` 对（允许等号两侧空白，忽略空段）。
- **允许键白名单（失败关闭：任何未知键、重复键、缺值或非法数值均记录 `parse_errors` 并直接判 `gate_passed = false`）**：
  - `max_allocs`：非负整数（`>= 0`）；
  - `max_steps`：非负整数（`>= 0`，单测最大目标抽象步数上限，无须规模探针即可直接拦慢循环）；
  - `max_scale_alpha`：非负有限浮点数（`>= 0`，规模组双对数 OLS 幂律指数 `alpha_step` 上限）；
  - `max_step_ratio`：大于等于 `1.0` 的有限浮点数（规模组最大规模点步数与最小规模点步数之比上限，例如 `2.0` 专拦 $O(\log W)$ / $O(N)$ 退化实现）；
  - `tier`：`Stub` | `Prototype` | `Frozen-Blueprint` | `Production`（供 `R-Std-7` 英文门禁 `auto` 模式使用）。
- **CLI 覆盖参数**：
  - `--max-allocs <n>`（非负整数）
  - `--max-steps <n>`（非负整数）
  - `--max-scale-alpha <f>`（非负有限浮点数）
  - `--max-step-ratio <f>`（`>= 1.0` 有限浮点数）
  - 优先级：`CLI > 蓝图头部注释 > null（未声明）`。

#### B. 硬预算判定规则与向后兼容
- 若所有 4 项预算均为 `null` 且 `parse_errors.length === 0`：`enforced = false, passed = true`，**100% 保持既有 `Q2`/`P2` 纯记录零拦截行为**。
- 当至少 1 项预算非 `null` 时（`enforced = true`）：
  1. **`max_allocs`（全阶段生效）**：
     - 逐条检查蓝图测试 `perTestEntries`：取 `actual = entry.targetInclusive?.t1.totalSemanticAllocs ?? 0`，若 `actual > max_allocs`，记录违规（含用例名、实测分配数、预算上限）；
     - 在 `preflight`/`accepting` 阶段，若 `max_allocs === 0` 且存在 `scaling_groups`，同步校验每个通过规模点的 `total_semantic_allocs <= 0`（零分配契约在任意 `N` 下恒成立）。
  2. **`max_steps`（全阶段生效）**：
     - 逐条检查蓝图测试 `perTestEntries`：取 `actual = entry.targetInclusive?.t2.abstractSteps ?? 0`，若 `actual > max_steps`，记录违规（含用例名、实测步数、预算上限）。
  3. **`max_scale_alpha`（仅 `preflight`/`accepting` 阶段生效；`coding` 阶段遵守 `Q3` 防泄题不触碰规模探针）**：
     - 若 `scaling_groups.length === 0` → **失败关闭**（声明了 `max_scale_alpha` 却无任何规模探针可执行）；
     - 逐组检查：若 `g.aborted_timeout === true` 或 `g.alpha_step === null` → **失败关闭**（无法验证复杂度）；若 `g.alpha_step > max_scale_alpha` → 记录违规（组名、实测 `alpha_step`、`r2_step` 与上限）。
  4. **`max_step_ratio`（仅 `preflight`/`accepting` 阶段生效）**：
     - 若 `scaling_groups.length === 0` → **失败关闭**；
     - 逐组筛选通过且有有效 `abstract_steps` 的规模点并按 `n` 升序排列：若 `g.aborted_timeout === true` 或有效通过点 `< 2` → **失败关闭**；否则计算 `ratio = last.abstract_steps / Math.max(1, first.abstract_steps)`，若 `ratio > max_step_ratio` → 记录违规（组名、最小/最大点 `(N_min, steps_min) -> (N_max, steps_max)`、实测倍率与上限）。
- **脱敏自愈诊断**：任一违规（含 `parse_errors`）均写入 `c5_budget.violations` 与 `gate_failures` 并置 `gate_passed = false`（退出码 `1`）；在 `coding` 阶段终端摘要中只输出蓝图级脱敏超标条目（用例名、指标、实测值与上限），绝不出现 `holdout` 或规模探针信息。

---

### 2.3 `R-Std-7` 全英文零 CJK 静态门禁（`tools/std_test/english_gate.ts`）

- **唯一正则判据**（与 `docs/rules/std_production_bar.md` §2 逐字一致）：
  `export const CJK_AND_FULLWIDTH_RE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;`
- **CLI 开关**：
  - `--english-only <auto|on|off>`（默认 `"auto"`）；
  - 兼容无参别名 `--check-english`（等价于 `--english-only on`；若与 `--english-only off` 同时传入则报错退出 `1`）。
- **成熟度解析与 `auto` 策略（零平行表）**：
  1. 若 `.jni` 头部元数据声明了 `tier=...` → 直接采用；
  2. 否则若目标路径归属 `library/std/`（`normalizedModule === "library/std/mod"` 或以 `"library/std/"` 开头）：
     - 只读解析 `<repo>/library/std/CHECKLIST.md` 的 `## Module Status Matrix` 表格，将目标模块映射为标准模块名（`library/std/mod` → `std`、`library/std/mem/mod` → `std.mem`、`library/std/math/int` → `std.math.int`）匹配表格首列 `` `...` `` 并读取第 3 列 `Tier`；
     - 若匹配到 `Stub` / `Prototype` / `Frozen-Blueprint` / `Production` → 采用该等级；
     - 若 `library/std/` 下该模块尚未在 `CHECKLIST.md` 登记 → 判为 `"unlisted_std"`，按正式版**失败关闭拦截**（`enforced = true`）；
  3. 否则（目标位于 `library/std/` 之外的外部/临时包）→ 判为 `"external"`，`auto` 下 `enforced = false`（仅 `on` 时拦截）。
- **强制拦截判定**：
  - `mode === "on"` → `enforced = true`；
  - `mode === "off"` → `enforced = false`（跳过拦截）；
  - `mode === "auto"` → `enforced = (tier === "Frozen-Blueprint" || tier === "Production" || tier === "unlisted_std")`。
- **扫描范围与输出**：扫描目标 `.jni` 与 `.jn`（若存在），逐行检测 `CJK_AND_FULLWIDTH_RE`，精确报告文件相对路径、1-based 行号、1-based 列号与命中小片段（脱敏截断 ≤ 40 字符）；当 `enforced && total_hits > 0` 时置 `english_gate.passed = false`、`gate_passed = false`（退出码 `1`）；非强制（`Stub`/`Prototype`/`external`）命中时仅在报告中记录 `total_hits` 与 `violations` 供提示，不误杀存量原型。

---

### 2.4 `StdStepReport` Schema 向后兼容扩展（`tools/std_test/types.ts`）

保持 `schema_version: 1` 及既有顶层字段（`c1_static`、`c2_correctness`、`c3_safety`、`c4_revdeps`、`c5_profile`、`m3_static`）**零破坏**，追加 3 个必有只读顶层字段（与交接单完成标准第 3 条键名严格一致）：

- **`c5_budget`**：`{ declared_source, enforced, passed, parse_errors, effective_budget: { max_allocs, max_steps, max_scale_alpha, max_step_ratio }, violations }`
- **`c6`**：`{ ran, passed, skipped_reason, bits32_mode, bits32_status, sanitize_mode, sanitize_status, sanitizers_applied, bits64, bits32 }`
  - `bits64` / `bits32` 为 `C6TargetRunReport | null`：`{ target_bits, passed, sanitizers, blueprint, holdout, parity_mismatches }`
- **`english_gate`**：`{ mode, enforced, passed, tier, scanned_files, total_hits, violations }`

---

## 3. 必做失败关闭（Fail-Closed）防线清单

按输入入口、解析消费点、执行门禁与报告渲染系统清点以下 **12 条** 必做防线（G4 时逐号对照填入 `文件:行号`）：

| 编号 | 消费点 / 入口 | 异常 / 边界条件 | 失败关闭动作 |
| :---: | :--- | :--- | :--- |
| **FC-1** | `cli.ts` 参数解析 | `--c99-bits32` / `--c99-sanitize` / `--english-only` 取值不在 `auto\|on\|off`，或 `--max-allocs` / `--max-steps` 非非负整数，或 `--max-scale-alpha` 非非负有限数，或 `--max-step-ratio < 1` | 返回 `{ ok: false, error }`，CLI 退出码 `1` |
| **FC-2** | `cli.ts` 互斥开关检查 | 同时传 `--c99` 与 `--no-c99`；或同时传 `--check-english` 与 `--english-only off`；或在禁用 C99（`--no-c99` 或 `coding` 未传 `--c99`）时显式传 `--c99-bits32=on` / `--c99-sanitize=on` | 返回 `{ ok: false, error }`，CLI 退出码 `1`，绝不静默忽略显式 `on` |
| **FC-3** | `budget.ts` 蓝图头解析 | `<!-- std_test: ... -->` 中出现未知键名、重复键、缺 `=`、空值、负数、非整数 `max_allocs`/`max_steps`、非法 `tier` | 记录 `c5_budget.parse_errors`，置 `c5_budget.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-4** | `budget.ts` 规模硬预算缺失/不可验证 | `preflight`/`accepting` 声明了 `max_scale_alpha` 或 `max_step_ratio`，但未找到/未运行任何 `@N=` 规模探针，或规模组 `aborted_timeout === true`、或有效通过点不足（alpha `< 3` / ratio `< 2`） | 记录硬预算违规，置 `c5_budget.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-5** | `c99_gate.ts` 32 位工具链缺失 | `--c99-bits32=on` 且 `probeHost32BitSupport() === false` | 记录 `bits32_status: "failed_no_toolchain"`，置 `c6.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-6** | `c99_gate.ts` Sanitizer 不支持 | `--c99-sanitize=on` 且宿主非 Linux 或 sanitizer 编译/运行探针失败 | 记录 `sanitize_status: "failed_unsupported"`，置 `c6.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-7** | `c99_gate.ts` 32/64 位前端检查与代码生成异常 | `prepareCheckedCoreProgram`（含 32 位 `targetPtrBytes=4` 重检）`totalErrors > 0`、留出探针静态检查有错、或 `runC99BlueprintTests` 抛 `C99UnsupportedError`/`C99CodegenError`/`LowerUnsupportedError`/任意异常 | 捕获并写入 `suite.error`，置 `c6.passed = false`、`gate_passed = false`，退出码 `1`；`finally` 必清理临时二进制目录 |
| **FC-8** | `c99_gate.ts` 原生运行与零存活审计 | `run.exitCode !== 0` 或 `suite.failed > 0` 或 `run.auditLiveAllocs !== 0`（含 `null` 缺失审计行） | 判该套件失败，置 `c6.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-9** | `c99_gate.ts` 双端对拍一致性 | `c99` 与 `jrt` 同源套件（blueprint / holdout）通过数、总数或归一化用例名集合存在任一差异，或 holdout `total === 0` | 写入 `parity_mismatches`，置 `c6.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-10** | `c99_gate.ts` `jrt` 超时防卡死 | `jrt` 蓝图或留出测试出现 `timeouts > 0` | 跳过对应死循环原生执行，显式记 `c6.passed = false`、`skipped_reason`，绝不标为通过 |
| **FC-11** | `english_gate.ts` 零 CJK 与未登记 `library/std/` 防绕过 | 命中 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]` 且 `enforced === true`（含 `--english-only on`、`Frozen-Blueprint`/`Production` 及未登记在 `CHECKLIST.md` 的 `library/std/` 新文件） | 精确报告文件/行/列/片段，置 `english_gate.passed = false`、`gate_passed = false`，退出码 `1` |
| **FC-12** | `report.ts` & `runner.ts` `coding` 防泄题 | `stage === "coding"` 时即使目标存在默认规模探针或声明了规模预算 | 终端摘要绝不输出规模探针组名/结果或 `holdout` 字样，仅输出蓝图测试脱敏预算诊断 |

---

## 4. 探针维度与撤回变异自证计划

### 4.1 自动化测试新增维度（`tools/tests/std_test_test.ts`）

- **第 `[7]` 组（`C6` 原生 C99 双字长与零泄漏硬门禁）**：
  1. `7a`：合法模块在 `preflight`/`accepting` 默认跑 C99 64 位（带 `--strict-handles` + `--rt-audit=alloc` + Linux ASan/UBSan），验证 `c6.ran === true`、`c6.passed === true`、`c6.bits64.blueprint.audit_live_allocs === 0`、`c6.bits32_status` 正确记录（本机无 32 位链为 `"skipped_no_toolchain"`）；
  2. `7b`：`accepting` 挂仓外 `--holdout` 探针，验证 C99 64 位精确只跑留出探针的用例（`holdout.total === 2`，不混入蓝图用例）且与 `jrt` 1:1 零分叉；
  3. `7c`：`--c99-bits32 on` 在无 32 位宿主上必须失败关闭（退出码 `1`、`c6.bits32_status === "failed_no_toolchain"`、`gate_passed === false`）；
  4. `7d`：故意制造 C99 测试失败（断言失败或 `--strict-handles` 违例），验证 `c6.passed === false`、退出码 `1`；
  5. `7e`：单元测试直接校验双端对齐检查器 `checkBackendParity`：覆盖用例数不等、用例名不一致、单端失败拦截，以及 `BlueprintAssert`（`file:line` vs `assert#k@Lline`）正确归一化通过；
  6. `7f`：`coding` 阶段默认跳过 C99（`c6.ran === false`），传 `--c99` 时启用，传冲突参数 `--no-c99 --c99-bits32 on` 时报参数错退出 `1`。
- **第 `[8]` 组（`C5` 可声明硬预算守卫）**：
  1. `8a`：`.jni` 头部声明 `<!-- std_test: max_allocs=0 -->` 放行零分配实现、拦截意外创建 `Vec` 的实现（退出码 `1`、`c5_budget.violations` 精确含用例名/实测分配数/预算 `0`）；
  2. `8b`：CLI `--max-allocs 0` 覆盖未声明蓝图并拦截意外分配；CLI `--max-allocs 10` 覆盖蓝图 `max_allocs=0` 放行；
  3. `8c`：规模探针配合 `max_step_ratio=2.0` / `max_scale_alpha=0.35`：放行 $O(1)$ 实现，拦截 $O(N)$ / $O(N^2)$ 慢循环（退出码 `1`）；无规模探针时声明 `max_step_ratio` 在 `preflight` 失败关闭；
  4. `8d`：`.jni` 头部写未知键（如 `max_alloc=0`）或非法值 → 失败关闭退出 `1`；未声明硬预算时继续由既有 `[4]` 组（`4a`–`4e`）锁死纯记录零拦截兼容；
  5. `8e`：`coding` 阶段声明 `max_allocs=0` 违规时退出 `1` 并输出脱敏蓝图诊断，且不泄露规模探针名称。
- **第 `[9]` 组（`R-Std-7` 全英文零 CJK 静态门禁）**：
  1. `9a`：纯英文 `.jni` + `.jn` 在 `--english-only on` 下通过（退出码 `0`、`english_gate.total_hits === 0`）；
  2. `9b`：`.jn` 注释或 `.jni` 中文测试名/全角标点（如 `，`、`：`）在 `--english-only on` 及 `--check-english` 下精准拦截（退出码 `1`，报告文件、行号、列号与片段）；
  3. `9c`：`--english-only auto`：`.jni` 头部标 `tier=Frozen-Blueprint` 含中文拦截、`tier=Prototype` 含中文放行并记提示；真实 `library/std/math/mod`（`CHECKLIST.md` 为 `Prototype`）在 `auto` 下放行且记命中提示、`--english-only on` 下拦截；
  4. `9d`：真实仓库 `library/std/cmp/mod` 端到端通过 C99 64 位 + `BlueprintAssert` 12/12 双端对齐。

### 4.2 撤回变异自证计划（`/tmp` 导出副本，至少 3 刀）

1. **M1（`C6` 传导）**：撤回 `runner.ts` 中 `!c6.passed` 向 `gateFailures` 注入失败的分支 → `std_test_test.ts` 变红；
2. **M2（`C5` 硬拦截）**：撤回 `budget.ts` 中 `actual > max_allocs` 的违规判定 → `std_test_test.ts` 变红；
3. **M3（`R-Std-7` CJK 拦截）**：撤回 `english_gate.ts` 中 `CJK_AND_FULLWIDTH_RE` 命中拦截 → `std_test_test.ts` 变红；
4. **M4（`bits32=on` 失败关闭）**：撤回 `c99_gate.ts` 中 `bits32Mode === "on"` 缺工具链时的失败关闭分支 → `std_test_test.ts` 变红。

---

## 5. `impact-predict`

本单严格不修改 `compiler/src/`、`library/`、`docs/design/specs/`，预期语料诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

以下 6 项均在现行 `docs/rules/std_production_bar.md`、`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md` §3.4 与交接单中有明确依据，仅请验收线核对工程口径：

1. **`BlueprintAssert` 双端用例名归一化口径**（依据：实测 `library/std/cmp/mod.jni` 与 `compiler/src/backend/c99/emit_stmt.ts:2864`）：`test "..."` 块按原名精确比对；裸 `assert(...)` 将 `jrt` 的 `<file>:<line>` 与 C99 的 `assert#<n>@L<line>` 统一归一化为 `assert@L<line>` 后做 1:1 集合比对；仓外 `--holdout` 解析时按物理行号偏移重建 AST 以保真行号。
2. **`jrt` 死循环超时时 `C6` 防卡死失败关闭口径**（依据：交接单兼容性要求与 `std_test_test.ts` `2h`）：当 `jrt` 同源套件已出现 `timeouts > 0` 时，C6 跳过对应原生死循环执行，显式记 `c6.passed = false, skipped_reason = "jrt_timeout"`（维持失败关闭、不伪造通过，避免 `2h` 白等 30s 超时）。
3. **32 位档的 Sanitizer 叠加口径**（依据：交接单 `--c99-sanitize <auto|on|off>` 与 `c99_diff.ts` 实践）：64 位档按 `--c99-sanitize` 探测并开启 `["address", "undefined"]`；32 位档必开 `--strict-handles` + `--rt-audit=alloc`，在 `auto` 模式下仅当 32 位探针同样支持 sanitizer 时才叠加（防多架构宿主有 32 位编译链却缺 32 位 `libasan` 导致误炸），`on` 模式下任一需运行位宽不支持 sanitizer 均失败关闭。
4. **`<!-- std_test: ... -->` 蓝图头部元数据唯一键集与 `max_step_ratio` 定义**（依据：交接单第 12、28 行与 `R-Std-3`）：唯一键集定为 `max_allocs`、`max_steps`、`max_scale_alpha`、`max_step_ratio`、`tier`（未知键一律失败关闭，不设 `max_scale_ratio` 同义别名以防双口径）；`max_step_ratio` 定义为同一规模组最大通过规模点与最小通过规模点的步数比 `steps(N_max) / max(1, steps(N_min))`。
5. **`coding` 阶段防泄题与规模硬预算分阶段口径**（依据：`tools/README.md` §6 `Q3`/FC-3 与交接单第 29 行）：`coding` 阶段执行蓝图测试级硬预算（`max_allocs`、`max_steps`）并输出脱敏诊断供自愈，绝不触碰或泄露规模探针；`max_scale_alpha` / `max_step_ratio` 仅在 `preflight` / `accepting` 阶段执行，且若声明了规模预算却无规模探针可执行则失败关闭。
6. **`--english-only auto` 对未登记 `library/std/` 新模块与仓外模块的默认策略**（依据：`R-Std-7` 与交接单第 32 行）：`library/std/` 下既有模块按 `CHECKLIST.md` 成熟度判定（`Stub`/`Prototype` 放行提示，`Frozen-Blueprint`/`Production` 强制拦截），`library/std/` 下未登记新模块默认按正式版强制拦截（`tier: "unlisted_std"`）；仓外模块（如临时单测包）在 `auto` 下默认不强制拦截（`tier: "external"`），显式 `--english-only on` / `--check-english` 时强制拦截。

---

## 需留意事项（告知）

1. **宿主 32 位原生编链环境现状**：当前 Linux `aarch64` 会话机实测 `probeHost32BitSupport() === false`，因此本单在会话机上实测验证了 `auto` 模式准确报告 `bits32_status: "skipped_no_toolchain"` 并单独输出终端醒目提示、`on` 模式失败关闭退出码 `1`；真 32 位编译运行闭环待具备 32 位工具链的宿主（如 Windows Clang `i686-pc-windows-msvc`）补测或由后续跨平台复验覆盖。
2. **双端裸 `assert(...)` 命名格式现状**：`jrt`（`<file>:<line>`）与 `C99`（`assert#<n>@L<line>`）对 `BlueprintAssert` 的命名格式不同，因并行零冲突红线禁止改动 `compiler/src/`，本单在 `tools/std_test/c99_gate.ts` 内通过行号归一化 `assert@L<line>` + 多重集合计数完成精确对拍（列为临时措施，合入后待登记台账）。
3. **两项临时措施合入后待登记台账（核对补充 6）**：因本单并行零冲突红线禁止改动 `docs/ledger/`，① 仓外 `--holdout` 探针 C99 分段检查装配（`tools/std_test/c99_gate.ts:183-268`）与 ② `BlueprintAssert` 双端用例名归一化（`tools/std_test/c99_gate.ts:57-70`）两项临时适配均未在代码写 `TEMP(Txx)`，待本单合入 `develop` 且 `compiler/src/` 解禁后统一补登台账并按退役条件收敛至编译器侧。
4. **台账更新声明**：交接单未点名既有台账编号且明确禁止改动 `docs/ledger/`，本单**无需更新台账**。

---

## 流程摩擦

1. **（第 0 步已报，不重复上报）** 交接单“结构设计卡”与“要做什么”两处示例键名/开关的轻微差异已由第 0 步核对答复确认收敛为 `max_step_ratio` 与 `--english-only`（兼 `--check-english`）。
2. **（实施阶段新遇）** `tools/tests/orch_verify_and_cache_test.ts` 第 5 节“编排会话外调用 `orchestrator.ts verify`”用例未在子进程中清除父进程继承的 `JENNY_ORCH_VERIFY_URL` / `JENNY_ORCH_VERIFY_TOKEN` 环境变量；在编排器 `IMPLEMENTING` 会话内直接运行 `npm --prefix tools test` 时，该条子用例会误连当前真实编排器的 verify RPC 服务导致假红（37/38），清除上述两个环境变量后即稳定 38/38 全绿（本单未越界修改 `orch_verify_and_cache_test.ts`）。

---

## 6. 实施交付与第 0 步核对补充落实（提交 `4476e5c4`）

严格严守并行零冲突红线（`compiler/src/`、`compiler/runtime/`、`runtime/c99/`、`library/`、`.agents/`、`docs/ledger/` 均为 **0 改动**），全部改动限定在 `tools/`（10 文件，+2580/-50 行）：

- **新增模块**：
  - `tools/std_test/c99_gate.ts`：`C6` 原生 C99 双字长与零泄漏硬门禁（只读复用 `compiler/src/backend/c99/index.ts` 与 `check_file.ts`；64/32 位各自独立探测 sanitizer；`strictHandles + auditAlloc` 零活块校验；多重集合 `checkBackendParity`；仓外 holdout 物理行号解析与包上下文检查装配；`jrt` 超时短路防卡死失败关闭）。
  - `tools/std_test/budget.ts`：`C5` 唯一蓝图头部 `<!-- std_test: ... -->` 元数据解析器与硬预算判定器（白名单 `max_allocs` / `max_steps` / `max_scale_alpha` / `max_step_ratio` / `tier`；未知键失败关闭；缺 `profile` / `targetInclusive === null` 失败关闭；CLI 覆盖与放宽审计；未声明保持纯记录零拦截向后兼容）。
  - `tools/std_test/english_gate.ts`：`R-Std-7` 全英文零 CJK 静态门禁（正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`；只读解析 `library/std/CHECKLIST.md`；`library/std/` 以 `CHECKLIST.md` 为权威、头部只能一致或更严、反放宽拦截并同时记录两来源取值）。
- **更新模块**：
  - `tools/std_test/types.ts`、`tools/std_test/cli.ts`、`tools/std_test/runner.ts`、`tools/std_test/report.ts`、`tools/std_test.ts`：向后兼容扩展 `StdStepReport`（新增 `c5_budget`、`c6`、`english_gate`）、扩展全部 CLI 开关与冲突检查、接入流水线与分阶段终端摘要（`bits32_status=skipped_no_toolchain` 单独醒目提示、CLI 放宽覆盖提示、`coding` 防泄题）。
  - `tools/README.md`：同步第 6 节单一真值源（含 `R-Std-6` 升 `Production` 须在具备 32 位工具链的宿主上以 `--c99-bits32 on` 复验说明）。
  - `tools/tests/std_test_test.ts`：保持既有 26 条单测全绿，新增 `[7]`/`[8]`/`[9]` 共 13 条对抗单测（总计 39 条）。

**第 0 步核对补充（6 条）逐一落实**：
- **补充 1（C5 缺数据失败关闭）**：`budget.ts:294-332` 校验 `perTestEntries.length === bpTestsOnly.length` 且拒绝 `targetInclusive === null` 按 0 放行；单测 `8d` + 撤回变异 `M5` 验证击杀。
- **补充 2（成熟度单一权威来源）**：`english_gate.ts:96-135` 对 `library/std/` 取 `CHECKLIST.md` 与头部更严一方并记 `checklist_tier` / `header_tier` / `header_relax_ignored`；单测 `9c` 验证头部企图放宽被拦。
- **补充 3（assert 多重集合对拍）**：`c99_gate.ts:81-130` 按 `Map<string, { total, passed }>` 多重集合计数比对；单测 `7e` 覆盖同行两个 `assert`。
- **补充 4（32 位跳过不静默）**：`report.ts:378-382` 单独输出 `⚠ C6 32-bit 跳过（skipped_no_toolchain）...` 醒目行；`tools/README.md` 第 6 节注明升 `Production` 须在 32 位宿主跑 `--c99-bits32 on`。
- **补充 5（CLI 放宽预算可审计）**：`budget.ts:210-250` 与 `report.ts:281-290` 记录 `blueprint_budget` / `cli_budget` / `effective_budget` / `field_sources` / `cli_relaxed_keys` 并在终端输出放宽提示；单测 `8b` 验证。
- **补充 6（临时措施登记）**：见下方 §9 及交接单完成汇总“合入后待登记台账”。

---

## 7. 失败关闭（FC）防线逐号核对表（提交态 `4476e5c4`）

| 编号 | 落地位置（`文件:行号`） | 核对结论 |
| :---: | :--- | :---: |
| **FC-1** | `tools/std_test/cli.ts:52-77, 290-405` | ✅ 非法三态值 / 非法预算数值一律 `{ ok: false }` 退出 1 |
| **FC-2** | `tools/std_test/cli.ts:406-432` | ✅ `--c99`/`--no-c99`、`--check-english`/`--english-only off`、未开 C99 配 `bits32=on`/`sanitize=on` 全部拒绝 |
| **FC-3** | `tools/std_test/budget.ts:87-170, 260-269` | ✅ 未知键、重复键、缺 `=`、空值、非法数值与非法 `tier` 均记 `parse_errors` 并置 `passed = false` |
| **FC-4** | `tools/std_test/budget.ts:391-456` | ✅ `preflight`/`accepting` 声明规模预算却无规模探针、超时或有效点不足一律失败关闭 |
| **FC-5** | `tools/std_test/c99_gate.ts:575-586, 620-638` | ✅ `--c99-bits32=on` 缺 32 位链记 `failed_no_toolchain` 并立即失败关闭 |
| **FC-6** | `tools/std_test/c99_gate.ts:598-608, 620-638` | ✅ `--c99-sanitize=on` 宿主不支持 64/32 位 sanitizer 记 `failed_unsupported` 并失败关闭 |
| **FC-7** | `tools/std_test/c99_gate.ts:196-260, 360-385, 405-427` | ✅ 32/64 位前端检查报错、留出静态检查报错、C99 异常均捕获判失败，且 `finally` 清理临时目录 |
| **FC-8** | `tools/std_test/c99_gate.ts:323-344` | ✅ `exitCode !== 0`、`failed > 0`、`auditLiveAllocs !== 0`（含 `null`）或 Sanitizer 告警均判失败 |
| **FC-9** | `tools/std_test/c99_gate.ts:81-130, 436-465` | ✅ 多重集合对拍捕获总数/通过数/键频次/同行多 `assert` 分叉；holdout `total === 0` 失败关闭 |
| **FC-10** | `tools/std_test/c99_gate.ts:548-566` | ✅ `jrt` 超时短路跳过原生死循环并显式记 `passed: false, skipped_reason` |
| **FC-11** | `tools/std_test/english_gate.ts:96-210` | ✅ 命中 `CJK_AND_FULLWIDTH_RE` 且 `enforced`（含 `unlisted_std` 与反放宽）判失败并报行/列/片段 |
| **FC-12** | `tools/std_test/budget.ts:363`、`tools/std_test/report.ts:301-334` | ✅ `coding` 阶段绝不执行规模预算、终端摘要绝不泄露规模探针或 `holdout` |

---

## 8. 提交态实测验证记录

1. **G2 先红实测**：新增 `[7]`–`[9]` 端到端用例后、实现代码落地前运行 `node tools/tests/std_test_test.ts`：**`26 / 35`（既有 26 全绿，新增 9 项全红）**。
2. **TypeScript 严格类型检查**：`node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` → **退出码 0（0 错误）**。
3. **`tools/tests/std_test_test.ts`**：**`39 / 39` 通过，0 失败**（既有 26 项 + 新增 13 项，含真实仓库 `library/std/{math/mod,mem/mod,cmp/mod}` 双端端到端实测）。
4. **全套 `tools/tests/*_test.ts`（19 个文件）**：**19 / 19 全部通过**（含 `orchestrator_std_factory_test.ts` 14/14、`orch_std_frozen_jni_test.ts` 24/24、`orchestrator_v1_test.ts` 305/305、`orchestrator_v1_1_test.ts` 242/242、`regress_efficiency_test.ts` 33/33、`tickets_parse_test.ts` 17/17、`v0_2_friction_test.ts` 27/27 等；注：`orch_verify_and_cache_test.ts` 在清除宿主编排环境变量 `JENNY_ORCH_VERIFY_URL`/`TOKEN` 后为 **38 / 38** 通过）。
5. **真实 CLI 端到端实测（完成标准第 3 条）**：
   - `E2E-1`（纯英文零分配模块 `--stage preflight --english-only on --max-allocs 0 --report-out`）：**退出码 0**，`jrt` 1/1 + C99 64-bit 1/1（`audit_live_allocs = 0`、`sanitize = address,undefined`），JSON 报告含 `c6` / `c5_budget` / `english_gate`；
   - `E2E-2`（故意引入 `Vec` 违反 `max_allocs=0`）：**退出码 1**，`✘ C5 硬预算超标（max_allocs）：用例 "square basic" 实测分配 2 次 > 上限 0`；
   - `E2E-3`（混入中文注释违反 `R-Std-7`）：**退出码 1**，`✘ R-Std-7 英文门禁失败：检出 1 处 CJK/全角字符（首处 .../m/mod.jn:2:4 "// 中文注释违规"）`；
   - `E2E-4`（故意破坏实现触发 C99 断言失败）：**退出码 1**，`C6(64-bit) 蓝图测试失败：原生进程非零退出（exit=1）；用例未全部通过（0/1，首个失败 "square basic": fault(CONTRACT_VIOLATION)）`。
6. **撤回变异自证（`/tmp` `git archive 4476e5c4` 导出副本，5 / 5 击杀）**：
   - `M1`（撤回 `runner.ts` 中 C6 对 `gateFailures` 的失败传导）→ `exit=1`（38/39，`7c` 变红）；
   - `M2`（撤回 `budget.ts` 中 `max_allocs` 硬拦截）→ `exit=1`（37/39，`8a`/`8e` 变红）；
   - `M3`（撤回 `english_gate.ts` 中 `CJK_AND_FULLWIDTH_RE` 命中拦截）→ `exit=1`（37/39，`9a`/`9c` 变红）；
   - `M4`（撤回 `c99_gate.ts` 中 `bits32=on` 缺工具链失败关闭）→ `exit=1`（38/39，`7c` 变红）；
   - `M5`（撤回核对补充 1：`budget.ts` 中 `targetInclusive === null` 恢复 `?? 0` 放行）→ `exit=1`（38/39，`8d` 变红）。
7. **主控自检 `node tools/orchestrator.ts verify`（提交 `4476e5c4`，耗时 306.2s，已由主控入账）**：
   - `preflight`：通过（第 1 项四大真值源 + `tools` tsc 通过；第 6 项 `impact_scan` 0 预测外变化；第 8/9 项按未触及正确 SKIP）；
   - `regress`：**`50 / 50`**；
   - `regress --catalog`：**一致**。
8. **文档审计 `node compiler/tools/docs_audit.ts`**：**失效链接 0 个（272 个文件）**。

---

## 9. 修法性质与临时措施登记（实施 SOP §4.1）

- **根本实现（4 项）**：`C6` 原生双字长与零泄漏硬门禁架构、`C5` 唯一蓝图头解析与硬预算守卫、`R-Std-7` `CHECKLIST.md` 单一权威零 CJK 门禁、`StdStepReport` 向后兼容 Schema 与分阶段摘要渲染。
- **临时措施（2 项，均因并行红线暂禁改 `compiler/src/` 而在工具侧适配，合入后待登记台账）**：
  1. **仓外 `--holdout` 探针 C99 分段检查装配**（`tools/std_test/c99_gate.ts:183-268`）：退役条件——并行批 `B-20261210-ref-c99-lower` 收官、`compiler/src/` 解禁后，由 `compiler/src/check_file.ts#prepareCheckedCoreProgram` 提供官方 `pkgOverride` 入口取代；
  2. **`BlueprintAssert` 双端用例名行号归一化**（`tools/std_test/c99_gate.ts:57-70`）：退役条件——`compiler/src/` 解禁后，统一 `backend/js/gen.ts` 与 `backend/c99/emit_stmt.ts` 对 `BlueprintAssert` 的用例命名格式。
- **补丁指标**：纯 `tools/` 与文档改动，未触及 `compiler/src/`，按实施 SOP §4.1 第 4 条无需跑 `patch_census`。

---

## 10. 没做 / 交接

- **实现提交**：`4476e5c4`（`feat(tools): Std-Found-3 std_test 正式版硬门禁升档`）；
- **已知未做**：
  1. 当前 Linux `aarch64` 宿主无 32 位原生编链，真 32 位原生编译运行闭环待 Windows Clang `i686-pc-windows-msvc` 或多架构 32 位宿主复验；
  2. 上述 2 项临时适配因本单禁止修改 `docs/ledger/`，列为“合入后待登记台账”；
  3. 交接单明确不修改现有 `library/std/` 任何模块内容或 `CHECKLIST.md`。
- **结论**：**🔎 自检通过，待独立验收**。

---

## 11. 返工轮（R1–R5）修复表与实测记录（提交 `c5df73ba`）

针对独立验收报告 [`docs/tests/2026-12-10_std_found_3_std_test_gates_acceptance.md`](../../tests/2026-12-10_std_found_3_std_test_gates_acceptance.md) §6 的 5 项返工清单逐项根治并补齐测试锁：

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 | 状态 |
| :--- | :--- | :--- | :--- | :---: | :--- | :---: |
| **R1**（H03/H05 失败开放） | `parseBlueprintHeaderMeta` 仅用闭合正则扫描头部，围栏后标记与头部未闭合标记被静默忽略 | `tools/std_test/budget.ts#splitJniHeaderAndBody` 与 `parseBlueprintHeaderMeta` 唯一解析入口 | 拆出 `header` 与 `afterFence`：① 剥离已闭合合法标记后检查 `remainingHeader` 是否残留 `<!--\s*std_test\b`（缺闭合 `-->` 或漏冒号 `:` 均记 `parse_errors`）；② 检查 `afterFence` 是否含 `<!--\s*std_test\b` 并记“预算标记必须位于首个代码围栏之前”；同步 `tools/README.md` 第 6 节 | **根本**（改在唯一解析入口 `budget.ts`，零旁注表） | `8f`（H03 围栏后 + H05 未闭合） | 关闭 |
| **R2**（W2 蓝图分叉接线漏测） | `7e` 仅单测纯函数，未测 `runC6C99Gate` 接线 | `c99_gate.ts#runC99ForTargetBits` 蓝图与留出探针双路 `checkBackendParity` 接线 | 在 `std_test_test.ts` 新增 `7f`，对真实小模块与留出探针调 `runC6C99Gate` 传入伪造 `jrtTestRecords`（多用例 / 改名 / 翻转通过态 / 留出改名），断言 `passed===false`、`parity_mismatches` 非空、`failures` 含“双端分叉” | **根本**（纯测试锁） | `7f` | 关闭 |
| **R3**（W7 规模点零分配漏测） | `budget.ts` 规模点 `max_allocs===0` 分支无端到端单测覆盖 | `budget.ts#evaluateC5Budget` 规模点零分配检查 + `coding` 阶段防泄题 | 在 `std_test_test.ts` 新增 `8g`（H04 形状），验证 `preflight` 返回 1 且 `violations` 含 `scope=scale` + `metric=max_allocs`，同夹具 `coding` 返回 0 且终端不泄规模探针名 | **根本**（纯测试锁） | `8g` | 关闭 |
| **R4**（W8 多重集合计数漏测） | `7e` 原反例总数不同，可被总数检查兜住，杀不死 Set 去重变异 | `c99_gate.ts#checkBackendParity` 多重集合计数比较 | 在 `7e` 追加总数(3)、通过数(3)与去重键集合(`{assert@L10, assert@L12}`)均相等、仅各键频次分布不同的反例 | **根本**（纯测试锁） | `7e` 扩充 | 关闭 |
| **R5**（返工自证） | 需验证 W2/W7/W8 与 R1 撤回全杀 | `/tmp` 导出副本 5 刀撤回变异 | 见下方实测 | — | 5 刀全杀 | 关闭 |

### 返工提交态实测数字（提交 `c5df73ba`）

1. **返工 G2 先红**：先合入 `7e`/`7f`/`8f`/`8g` 测试、未改 `budget.ts` 前运行 `node tools/tests/std_test_test.ts` → **`41 / 42`（`8f` 复现 H03 实得退出码 0 失败）**。
2. **类型检查**：`node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` → **退出码 0（0 错误）**。
3. **`tools/tests/std_test_test.ts`**：**`42 / 42` 通过，0 失败**。
4. **验收留出探针脚本**：`bash docs/tests/2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh` → **18 / 18 项 OK（`TOTAL_MISMATCH=0`，含 H03 / H05 转绿）**。
5. **返工撤回变异自证（`/tmp` `git archive c5df73ba` 导出副本，5 / 5 全部精准击杀）**：
   - `W2`（撤回 `c99_gate.ts` 蓝图 `checkBackendParity` 接线）→ `exit=1`（41/42，`7f` 变红）；
   - `W7`（撤回 `budget.ts` `max_allocs===0` 规模点零分配校验）→ `exit=1`（41/42，`8g` 变红）；
   - `W8`（把 `checkBackendParity` 改为 Set 去重、计数固定为 1）→ `exit=1`（41/42，`7e` 变红）；
   - `R1-H03`（撤回 `budget.ts` 首个代码围栏后 `<!-- std_test` 拦截）→ `exit=1`（41/42，`8f` 变红）；
   - `R1-H05`（撤回 `budget.ts` 头部未闭合 `<!-- std_test` 拦截）→ `exit=1`（41/42，`8f` 变红）。
6. **主控自检 `node tools/orchestrator.ts verify`（提交 `c5df73ba`，耗时 291.4s，已由主控入账）**：
   - `preflight`：通过（`impact_scan` 0 预测外变化；`patch_census` / `formal_check` 按未触及正确 SKIP）；
   - `regress`：**`50 / 50`**；
   - `regress --catalog`：**一致**。
7. **台账说明**：本单严守红线未改 `docs/ledger/`，**无需更新台账**（两项临时措施按验收报告安排留待复核通过时由验收线登记 `T` 号）。
8. **返工结论**：**🔎 自检通过，待独立验收**。
