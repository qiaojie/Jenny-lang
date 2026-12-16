# 任务日志：`T-20261216-front-r0-ledger-stdmath`

- **任务 ID**：`T-20261216-front-r0-ledger-stdmath`
- **所属批次**：`B-20261216-front-r0-r1`（前端声明统一与两阶段解析重构 `R0` 前置清障）
- **执行者**：`agy-code`
- **交接单**：[`docs/handoff/T-20261216-front-r0-ledger-stdmath.md`](../../handoff/T-20261216-front-r0-ledger-stdmath.md)
- **决策单**：[`docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r0-ledger-stdmath_Q1.md`](../../orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r0-ledger-stdmath_Q1.md)（Q1 选 A）
- **对照基准**：`develop`（`98c15314b`）
- **日期**：2026-12-16
- **当前状态**：🔎 自检通过，待独立验收

---

## 1. 目标、范围边界与影响面触点表

### 1.1 任务目标
1. 从本地暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 迁回基线缺陷台账 **`D493`–`D497`** 及其 5 个最小复现探针到 `develop`（`docs/tests/2026-12-16_baseline_d493_d497_probes/`），并逐一实测复现。
2. 遵循 `plan → log → tests`（先红后绿），修复现网标准库 [`library/std/math/mod.jn`](../../../library/std/math/mod.jn) 第 24 行 `max_i64` 错误契约（`ensures result >= a && result <= b` → `ensures result >= a && result >= b`）并在 [`library/std/math/mod.jni`](../../../library/std/math/mod.jni) 补充 `a < b`、`a > b`、`a == b` 及负数边界断言，双后端（`jrt` + `c99`）跑绿。
3. 核查 `R15`、`R04`、`R05` 现行规范，明确记录 **Q8 诊断码归属** 与 **Q3 `.jni` 函数头 `mask [...]` 优先级** 两处执行口径留档，供 `R1-2` 与 `R2a` 消费。
4. **按用户决策 Q1（选 A）扩单**：将当前 `x86_64`（`bits32_native=NATIVE_OK`）宿主上在 `develop` 基线即必红的同源用例 `compiler/tools/c99_diff.ts` `G5:D491-const-recv-method` 纳入既有临时措施 **`T25`**（暂将 `alsoBits32Native` 由 `has32` 改为 `false` 并标注 `// TEMP(T25)`，绑定开放台账 `D488` 一并退役），解除 `E50` 基线阻塞。

### 1.2 范围边界（不碰）
- 未修改 `compiler/src/**`、`docs/design/specs/**`、`runtime/**`、`formal/**`、`tools/**`、`docs/design/archive/**`。
- 未在本单修复 `D493`–`D497` 与 `D488`，未顺手清理 `library/std/` 其他模块的重复契约或类型重述（分别留给 `R1-2` / `R2c`、`B-20261216-baseline-d494-d495-d496` 及 `D488` 专单）。

### 1.3 影响面触点表

| 触点文件 / 目录 | 改动性质 | 说明 |
| :--- | :---: | :--- |
| `library/std/math/mod.jni` | 增补测试 | `jenny_test` 区新增 `max_i64(9, 3) == 9`、`max_i64(5, 5) == 5`、`max_i64(-3, -9) == -3`、`max_i64(-9, -3) == -3` 断言 |
| `library/std/math/mod.jn` | 修复 Bug | 第 24 行 `max_i64` 契约 `result <= b` 修正为 `result >= b`（与 `mod.jni:13` 一致） |
| `docs/ledger/compiler.md` | 迁回台账 + 扩覆 `T25` | 插入 `D493`–`D497` 总览行与详情卡片（复现命令改指 `docs/tests/2026-12-16_baseline_d493_d497_probes/...`；指向暂停分支不存在报告的 Markdown 链接改为反引号字面量以保证 `docs_audit` 零断链）；按 Q1 选 A 在 `## 临时措施` `T25` 行补充覆盖 `G5:D491-const-recv-method`（状态列只追加） |
| `docs/tests/2026-12-16_baseline_d493_d497_probes/` | 新增探针 | 从 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 迁入 `b01_baseline_contract_rename` ～ `b05_signature_nullable_slice` 5 个最小复现探针目录（共 11 个文件） |
| `compiler/tools/c99_diff.ts` | Q1 临时措施 | 第 3396 行 `G5:D491-const-recv-method` 的 `alsoBits32Native` 由 `has32` 暂改为 `false` 并标注 `// TEMP(T25)`，绑定 `D488` 退役 |
| `docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md` | 任务日志 | 本文件 |
| `docs/handoff/T-20261216-front-r0-ledger-stdmath.md` | 交接汇总 | 文末追加 `## 完成情况汇总` |

### 1.4 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 状态 |
| :--- | :--- | :--- | :--- | :---: | :--- | :---: |
| `library/std/math/mod.jn:24` `max_i64` 误写 `ensures result >= a && result <= b`，调用 `max_i64(9, 3)` 触发 `CONTRACT_VIOLATION` | 标准库实现侧契约方向写反（现行编译器未校验函数契约一致性而与 `.jni` 双侧合取） | 核查 `library/std/math/mod.jn` 全部 4 个函数（`abs_i64`、`min_i64`、`max_i64`、`clamp_i64`）：仅 `max_i64` 契约与 `mod.jni` 矛盾；全仓清理重复契约与开启 `E0114` 函数契约禁重述归 `R1-2`（`Q2=2B`） | 修正唯一定义处 `library/std/math/mod.jn:24` 为 `ensures result >= a && result >= b` | **根本**（直接修正错误契约唯一定义处，无特判/无临时补丁） | `library/std/math/mod.jni` `jenny_test` 增补 `a > b`、`a == b` 与负数双向共 4 条断言 | 已修，待独立验收 |
| `develop @ 98c15314b` 基线在 `x86_64` 宿主（`bits32_native=NATIVE_OK`）跑 `E50` 时 `G5:D491-const-recv-method` 必报 `jrt：整数 isize 不能隐式进入 i32` | 开放台账 `D488`（32 位 `jrt` 未按目标字长建模 `isize`/`usize`）；此前 `T25` 仅覆盖 `G5:D487` 而遗漏 `G5:D491` | 全量 `E50` 92 项实测仅 `G5:D491` 一项命中该失败（其余 91 项通过） | 按用户决策 Q1 选 A，将 `compiler/tools/c99_diff.ts:3396` 的 `alsoBits32Native` 暂改为 `false`，标 `// TEMP(T25)` 并同步更新台账 `T25` | **临时措施**（已纳入台账 `T25`，绑定 `D488` 修复单退役恢复 `has32`） | `cd compiler && node tools/c99_diff.ts --filter D491`（Clang + GCC 64 位双端 1/1 通过；32 位单态化/代码生成继续由 `E49` T23 守卫） | 已修，待独立验收 |

---

## 2. G2 先红记录

在修改 `library/std/math/mod.jn` 之前，先在 `library/std/math/mod.jni` 的 `jenny_test` 区新增 `assert(max_i64(9, 3) == 9)`、`assert(max_i64(5, 5) == 5)`、`assert(max_i64(-3, -9) == -3)`、`assert(max_i64(-9, -3) == -3)`，双后端均精准跑红：

- `node compiler/src/jenny.ts test library/std/math/mod.jni`（退出码 `1`）：
  `✗ std.math integer primitives：fault CONTRACT_VIOLATION: ensures 不成立 @library/std/math/mod.jn:27:5`
  `run：1 项，通过 0，未通过 1（fault 1）。`
- `node compiler/src/jenny.ts test library/std/math/mod.jni --backend=c99`（退出码 `1`）：
  `✗ std.math integer primitives：fault(CONTRACT_VIOLATION)`
  `test(c99)：1 项，通过 0，失败 1（64-bit，rtCache=hit）。`

另在未改动的 `develop @ 98c15314b` 导出副本（`x86_64`，`bits32_native=NATIVE_OK`）上复现 `E50` `G5:D491-const-recv-method` 基线红灯：
- `cd compiler && node tools/c99_diff.ts --filter D491`（退出码 `1`，耗时 `1.76s`）：
  `FAIL [G5:D491-const-recv-method] jrt 运行 .../g5_d491_const_recv_method.jn::main 异常状态 kind=illtyped: jrt：整数 isize 不能隐式进入 i32 @...:51:29`

---

## 3. `D493`–`D497` 迁回与基线复现实测

已从本地只读分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 提取 `D493`–`D497` 完整总览行与详情卡片至 [`docs/ledger/compiler.md`](../../ledger/compiler.md)（按编号顺序插入 `D491` 之后，未改动既有其他 `D` 条目，未重新领号），并将 5 个最小复现探针目录（共 11 个文件）完整复制至 `docs/tests/2026-12-16_baseline_d493_d497_probes/`。在当前基线上逐一实测复现结果如下（5/5 现象与台账 100% 吻合）：

| 台账号 | 探针目录 | 实测命令 | 实测结果（退出码与输出） | 是否与台账一致 |
| :--- | :--- | :--- | :--- | :---: |
| **`D493`** | `b01_baseline_contract_rename/` | `node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b01_baseline_contract_rename/b01_baseline_contract_rename.jn --fn main`（含 `--backend=c99`） | `jrt` 退出码 `0`（`✓ main：pass`）；`c99` 退出码 `0`（输出 `0`）——期望违约故障却静默通过 | ✅ 一致 |
| **`D494`** | `b02_alias_head_drops_args/` | `node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b02_alias_head_drops_args/b02_alias_head_drops_args.jn --fn main`（含 `--backend=c99`） | `jrt` 退出码 `0`（`✓ main：pass`）；`c99` 退出码 `0`（输出 `77`）——期望成员不存在报错却命中 `impl Bx<i64>` 返回 `77` | ✅ 一致 |
| **`D495`** | `b03_fn_type_impl_overlap/` | `node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn --fn main` | 退出码 `1`，报 `[E0317_DUPLICATE_NAME] impl 目标 W<fn(i64) -> i64> 与 W<fn(i64) -> i64> 在成员 tag 上重叠`——忽略错误域误报 `E0317` | ✅ 一致 |
| **`D496`** | `b04_trait_contract_const_rename/` | `node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn --fn main`（含 `--backend=c99`） | `jrt` 退出码 `1`（`✗ main：unrunnable S.f：未定义的名字 A`）；`c99` 退出码 `1`（`[UNRESOLVED_IDENT] 未解析标识符 A`）——`check` 放行但双后端不可执行 | ✅ 一致 |
| **`D497`** | `b05_signature_nullable_slice/` | `node compiler/src/jenny.ts check` / `run docs/tests/2026-12-16_baseline_d493_d497_probes/b05_signature_nullable_slice/b05_signature_nullable_slice.jn --fn main` | `check` 退出码 `0`（`check：零诊断通过`）；`jrt` 退出码 `0`（`✓ main：pass`）——期望报 `E0114` 却零诊断放行 | ✅ 一致 |

---

## 4. 核定执行口径留档（供 `R1-2` 与 `R2a` 消费）

经核查现行规范 [`R04 §5.2–5.3`](../../design/specs/reference/04_errors_and_effects.md)、[`R05 §1`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R15 §2–§3`](../../design/specs/reference/15_diagnostics_registry.md) 与编译器既有检查点（`compiler/src/frontend/rd_parser.ts`、`compiler/src/frontend/blueprint_signature.ts`、`compiler/src/verify/ffi/unsafe_boundary.ts`），核定如下两处执行口径（本单不改现行规范正文，规范正文切换留给 `R1-2` / `R2a` 同批落盘）：

### 4.1 Q8 诊断码归属（供 `R2a` 消费）
- **规则口径**：在配对模块中，对声明于 `.jni` 的对外可见类型（`pub` / `pkg` 类型），若以下两类实现仅写在 `.jn` 而未在 `.jni` 声明，**统一报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**（不新造诊断码）：
  1. 析构钩子 `fn drop(own self)`（影响所有下游调用方的 `NeedsDrop` / `DropEff` / 析构可见性）；
  2. 实现对外可见 Trait（含语言内建 Trait，如 `Display`、`Debug`、`Eq`、`Hash`、`Iterate` 等）的 `impl Trait for T`。
- **排除边界**：仅用于本模块内部的私有辅助固有方法、私有类型的 `fn drop`、以及实现 `.jn` 私有 Trait 的 `impl` 仍合法留在 `.jn`，不报 `E0115`。
- **依据与一致性**：与 `R15` 中 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`（“配对模块中 `.jn` 出现未在 `.jni` 声明的对外项”）及 `Q6=6A`（包模式无配对 `.jni` 的 `.jn` 出现 `pub`/`pkg` 导出项统一报 `E0115`）共用同一“未在蓝图声明的对外项”语义轴；避免与 `E0114`（两侧均已存在但签名/声明不一致）混淆。

### 4.2 Q3 `.jni` 函数头 `mask [...]` 优先级（供 `R1-2` 消费）
- **规则口径**：`mask [...]` 函数头子句归属 `.jn` 实现侧；**任何 `.jni` 文件的函数头出现 `mask [...]`（含 `mask [Unsafe]`、`mask [Lock]` 等任意效果列表）时，统一在 `.jni` 解析/禁令阶段直接报 `E0105_JNI_PARSE_ERROR`**，并且**不与 `verify/ffi/unsafe_boundary.ts` 的 `E0611_UNMASKED_UNSAFE_OP` 双报**。
- **保留不变**：`.jn` 实现文件函数头出现 `mask [Unsafe]` 时，继续由 `unsafe_boundary.ts#checkFnHeaderMaskUnsafe` 报 `E0611_UNMASKED_UNSAFE_OP`（符合 `R04 §5.3` L312 与 `R15` L170 现行口径）。
- **依据与实现建议**：与 `R05 §2.2` / `rd_parser.ts:1503` 对 `.jni` 中禁止 `decreases` 报 `E0105_JNI_PARSE_ERROR`、以及 `R05 §2.1` 对 `.jni` 中禁止 `@spin if` 报 `E0105_JNI_PARSE_ERROR` 完全同构；`R1-2` 在 `.jni` 解析阶段发现函数头 `mask [...]` 报错后将 AST 上的 `mask` 置空（`null`），或在 `unsafe_boundary.ts` 仅对 `.jn` 检查函数头 `mask [Unsafe]`，即可彻底消除 `.jni` 写 `mask [Unsafe]` 时同时报 `E0105` + `E0611` 的双报问题。

---

## 5. 提交记录

- `ef8dbc93c`：`[agy-code] feat(compiler): 前端重构 R0——迁回 D493-D497 台账与 5 个基线探针、修复 std.math max_i64 契约缺陷（jrt/c99 双端全过，docs_audit 0 失效链接）`
- `28c537ccc`：`[agy-code] feat(compiler): 按 Q1 选 A 将 G5:D491 纳入临时措施 T25——x86_64 宿主 E50 暂闭 32 位原生双端避开 D488（c99_diff D491 Clang+GCC 1/1、tsc 0 错）`
- 随本日志提交：`docs(tasks)` 落盘本任务日志与交接单 `## 完成情况汇总`。

---

## 6. 验证实测（提交态 `28c537ccc`）

### 6.1 专项与双后端实测
- `node compiler/src/jenny.ts test library/std/math/mod.jni`：退出码 `0`（`✓ std.math integer primitives：pass`，1 项通过，0 失败，涵盖 `a < b`、`a > b`、`a == b` 与负数边界）。
- `node compiler/src/jenny.ts test library/std/math/mod.jni --backend=c99`：退出码 `0`（`✓ std.math integer primitives`，`test(c99)：1 项，通过 1，失败 0（64-bit）`）。
- `cd compiler && node tools/c99_diff.ts --filter G2:std.math`：退出码 `0`（`runtimeDiffPassed=2, compileOnlyDriverLimitPassed=0, exempt=0, failed=0`，耗时 `9.61s`）。
- `cd compiler && node tools/c99_diff.ts --filter D491`（Clang）：退出码 `0`（`runtimeDiffPassed=1, failed=0`，耗时 `1.64s`）。
- `cd compiler && JENNY_CC=gcc node tools/c99_diff.ts --filter D491`（GCC）：退出码 `0`（`runtimeDiffPassed=1, failed=0`，耗时 `1.53s`）。
- `cd compiler && npm run typecheck`（`tsc -p .`）：退出码 `0`（0 错误）。
- `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）。

### 6.2 主控 `node tools/orchestrator.ts verify` 全量提交态门禁（提交 `28c537ccc`，耗时 `1338.8s`，已由主控入账）
- `preflight`：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）
- `[PASS] 6 impact_scan 预测比对`：未提供预测清单，按全空预测清单比对 0 预期外差异
- `[PASS] 8 patch_census 自动实跑`（当前树 vs 基准树，合计）：`S=108 F=45 T=7 R=214 W=173 K=39 G=13`（未改动 `compiler/src/`，净增 0）
- `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径，跳过
- `regress`：**`52/52`** 全绿
- `regress --catalog`：**一致**

---

## 7. 未做 / 交接

- **提交号**：实现与台账/探针 `ef8dbc93c`、Q1 扩覆 `T25` `28c537ccc`，加上随后的 `docs(tasks)` 日志/汇总提交。
- **达成的验收项**：
  1. `library/std/math/mod.jn:24` `max_i64` 契约缺陷先红后绿根治并双后端通过；
  2. `D493`–`D497` 台账与 5 个复现探针迁回 `develop` 并 5/5 实测复现；
  3. Q8 诊断码归属（`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`）与 Q3 `.jni` 函数头 `mask [...]` 优先级（`E0105_JNI_PARSE_ERROR` 不与 `E0611` 双报）核定留档；
  4. 按 Q1 选 A 将 `G5:D491-const-recv-method` 纳入临时措施 `T25` 解除 `x86_64` `E50` 基线阻塞；
  5. 主控 `verify` 提交态 `regress 52/52`、`--catalog` 一致、`docs_audit` 0 失效链接。
- **修法性质汇总**：根本解决 1 项（`std.math` `max_i64` 契约缺陷）；补丁 0 项；临时措施扩覆 1 项（既有 `T25` 扩覆 `G5:D491-const-recv-method`，绑定 `D488` 修复单退役）。补丁指标 `patch_census` 未触及 `compiler/src/`（净增 0）。
- **已知未做（按范围边界留待后续单）**：
  - `D493`–`D497` 修复（归 `R1-2` / `R2c` 与 `B-20261216-baseline-d494-d495-d496`）；
  - `library/std/` 其他模块重复契约与类型重述清理（归 `R1-2`）；
  - `D488`（32 位 `jrt` `isize`/`usize` 字长建模）修复与 `T25` 两处 `alsoBits32Native: has32` 恢复（归 `D488` 专单）。

---

## 8. 需留意事项（告知）

1. **既有临时措施 `T25` 按用户决策 Q1 选 A 扩覆 `G5:D491-const-recv-method`**：`develop @ 98c15314b` 基线在 `x86_64`（`bits32_native=NATIVE_OK`）宿主跑 `E50` 时因 `G5:D491-const-recv-method` 含 `isize.mk(isize { 6 })` 且启用 `alsoBits32Native: has32` 命中开放台账 `D488`（32 位 `jrt` 报 `illtyped`）；已按 Q1 选 A 在 `compiler/tools/c99_diff.ts:3396` 暂改为 `alsoBits32Native: false` 并标注 `// TEMP(T25)`，同步更新 `docs/ledger/compiler.md` `T25` 行，待 `D488` 修复单合入时与 `G5:D487` 一并恢复退役（64 位 `jrt ↔ C99` 黄金差分与 `E49` T23 32 位代码生成门禁继续有效）。
2. **`D493`–`D497` 迁回卡片的暂停分支报告链接处理**：原暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 卡片内指向 `docs/tests/2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework{,2}.md` 的 Markdown 相对链接在 `develop` 中不存在，迁入 `docs/ledger/compiler.md` 时已改为反引号字面量引用并注明所属暂停分支，避免 `docs_audit.ts` 失效链接。

---

## 9. 流程摩擦

无
