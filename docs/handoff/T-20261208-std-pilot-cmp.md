# T-20261208-std-pilot-cmp：Orch-Std-4 试水第 1 单——`std.cmp`（`Reverse<T>` 与比较组合原语）全链路生产与 2×2 消融评测

- **来自 / 交给：** agy-design（起草） → agy-design（DESIGNING 蓝图与隐藏验收测试） → claude-code（IMPLEMENTING 打包盲写主编码器 + 3 路影子矩阵） → claude-acceptance（ACCEPTING 异构双审、留出探针与五向摩擦归因）
- **分支和起点：** `develop`（已在 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 预注册 `"std.cmp" = { vis = "pub" }`）
- **工作位置：** 编排器独立 worktree（`orch/T-20261208-std-pilot-cmp`，属批次 `B-20261208-orch-std-4-pilot`）
- **必读：**
  - 标准库模块拆分与接口规划清单（已定案 `v3`）：[`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../plan/2026-12-01_std_modules_and_interfaces_plan.md)（§1 全局统一接口准则、§3.2 `std.cmp` 精确规格）
  - Phase 1 标准库建设执行计划（`v4`）：[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)（§2.2 统一四步验收准则、§4.1 Pilot 批次）
  - 标准库编排扩展计划（`v3`）：[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（§2 `std_factory` 阶段流转、§2.5 五向摩擦归因、§4.3 Pilot 验收口径）
  - 现行语言规范与内建真值：[`R03 §1.2`](../design/specs/reference/03_traits_and_generics.md)（`Eq`/`Ord`/`Hash`/`Default`/`Clone` 成组覆写铁律 `E0511` 与 `P-40` `u32` 哈希）、[`R08 §2–§3`](../design/specs/reference/08_ownership_and_borrowing.md)（`own` 形参移交、尾返回隐式移动与 `W0203` 冗余 `own` 禁令）、[`library/builtin/marker.jni`](../../library/builtin/marker.jni)（`Ordering` 内建枚举真值）
  - 工程与验收纪律：[`docs/rules/project_discipline.md`](../rules/project_discipline.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/ledger/ai_friction.md`](../ledger/ai_friction.md)
- **结构设计卡：** 不适用（`step0_required: false`；本单走 `workflow: "std_factory"` 标准库专属流水线 `DESIGNING → IMPLEMENTING → PREFLIGHT → ACCEPTING`）。
- **落地的提案：** 无（新建标准库纯计算模块 `library/std/cmp/mod.{jni,jn}`，不改现行规范卷、生成物或编译器源码）。

---

## 用户已定（2026-12-08 批前拍板）

1. **商业廉价模型 `2×2` 替代矩阵（替代未就绪的本地 Ollama 环境）**：Pilot 第一版统一复用已登录的 `claude` 与 `agy` CLI（零额外 API Key），对同一份脱敏 `.jni` 盲跑 **`2 模型 × 2 提示词档位`**：
   - 主编码器（产出进入分支预检与验收）：`claude` / `haiku-low` / `prefix_tier: "full_skill"`（提交标识 `claude-code`）；
   - 影子编码器 1：`claude` / `haiku-low` / `prefix_tier: "syntax_card"`；
   - 影子编码器 2：`agy` / `gemini-4-carbon-low` / `prefix_tier: "full_skill"`；
   - 影子编码器 3：`agy` / `gemini-4-carbon-low` / `prefix_tier: "syntax_card"`；
   - 设计线与验收线保持异构模型族：`agy-design`（`gemini-4-neon-high`）设计蓝图，`claude-acceptance`（`opus-high`）独立双审验收。
2. **全自动端到端闭环 + 暂不自动合入基准（`confirm_blueprint: false`、`auto_merge_develop: false`）**：`DESIGNING` 通过蓝图门禁后直接原位脱敏进入 `IMPLEMENTING` 盲写环；独立验收通过后推送 `orch/T-20261208-std-pilot-cmp` 并停在 `READY_TO_MERGE`，待人工评估试水指标与产物质量后再决定是否合入 `develop`。
3. **保留知识包消融自然梯度**：批前不修改 31 行极简语法卡 [`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)，用 `std.cmp` 对内建 `Ordering` / `Ord` / `Hash` 协议的真实调用检验 `Q1`（`REPORT_ISSUE` `CONTEXT_GAP` 诚实中止机制）与 `Q4`（`full_skill` vs `syntax_card` 消融差值）。

---

## 要做什么

### 1. `DESIGNING` 阶段（`agy-design`）：编写 `library/std/cmp/mod.jni` 契约与隐藏验收测试

1. **模块与能力域**：
   - 目标路径：`library/std/cmp/mod.jni`，声明 `module std.cmp`；
   - 纯计算零能力域（$\varepsilon = \emptyset$），满足 `--gc-policy=forbid` 零错误、**零警告**（`std_test` `C1` 硬门禁同时要求 `errors == 0` 与 `warnings == 0`）。
2. **`jenny_decl` 段精确公开接口（严格对齐接口规划清单 §3.2，不增删公开符号，不用保留字 `val`/`var` 作形参名）**：
   - **公开结构体 `Reverse<T>` 及 5 项条件特征实现**：
     - `pub struct Reverse<T> { pub value: T }`
     - `impl<T: Eq> Eq for Reverse<T>`：`pub fn eq(self, other: Reverse<T>) -> bool`（按 [`R03 §1.2`](../design/specs/reference/03_traits_and_generics.md) 成组覆写规则 2，显式实现 `Ord` 或 `Hash` **必须**同包显式配对 `impl<T: Eq> Eq for Reverse<T>`，否则触发 `E0511`）；
     - `impl<T: Ord> Ord for Reverse<T>`：`pub fn cmp(self, other: Reverse<T>) -> Ordering`（反转全序：`other.value.cmp(self.value)`）；
     - `impl<T: Eq + Hash> Hash for Reverse<T>`：`pub fn hash(self) -> u32`（按 `P-40 v1.1` 返回 **`u32`**，透传 `self.value.hash()`，保持与 `Eq` 同余）；
     - `impl<T: Default> Default for Reverse<T>`：`pub fn default() -> Reverse<T>`；
     - `impl<T: Clone> Clone for Reverse<T>`：`pub fn clone(self) -> Reverse<T>`。
   - **9 个公开比较与字典序组合自由函数**（在蓝图文档说明或注释中明确写出平局决胜与惰性短路规则，供脱敏后的盲写编码器实现）：
     - `pub fn min<T: Ord>(own v1: T, own v2: T) -> T`：返回较小值；**`v1 == v2` 时偏左返回 `v1`**；
     - `pub fn max<T: Ord>(own v1: T, own v2: T) -> T`：返回较大值；**`v1 == v2` 时偏右返回 `v2`**；
     - `pub fn clamp<T: Ord>(own v: T, own min_val: T, own max_val: T) -> T`：带前置契约 **`requires min_val <= max_val`**；`v < min_val` 返回 `min_val`，`v > max_val` 返回 `max_val`，区间内（含边界相等）返回 `v`；
     - `pub fn min_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T`：按 `compare(v1, v2)` 取较小者；返回 `Ordering.Greater` 时取 `v2`，`Less` 或 `Equal` 时**偏左返回 `v1`**；
     - `pub fn max_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T`：按 `compare(v1, v2)` 取较大者；返回 `Ordering.Greater` 时取 `v1`，`Less` 或 `Equal` 时**偏右返回 `v2`**；
     - `pub fn min_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T`：按键值取较小者；键值相等时**偏左返回 `v1`**；
     - `pub fn max_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T`：按键值取较大者；键值相等时**偏右返回 `v2`**；
     - `pub fn then_ordering(first: Ordering, second: Ordering) -> Ordering`：`first` 为 `Ordering.Equal` 时返回 `second`，否则返回 `first`；
     - `pub fn then_with(first: Ordering, f: fn() -> Ordering) -> Ordering`：**惰性短路**——仅当 `first` 为 `Ordering.Equal` 时调用 `f()`，否则不得调用 `f`、直接返回 `first`。
3. **`jenny_test` 段隐藏验收测试硬要求与语法排雷**：
   - 全面覆盖 `Reverse<T>` 的 `<` / `<=` / `>` / `>=` / `==` / `!=` / `.cmp()` / `.hash()` / `.default()` / `.clone()`（含双层反转 `Reverse<Reverse<i64>>` 与只读视图 `Reverse<str>`）；注意调用泛型关联函数时通过绑定显式标注目标类型（如 `val d: Reverse<i64> = Reverse.default()`），勿在表达式位置写 `Reverse<i64>.default()`（会触发 `E0105`）；
   - **必含 `UniqueMove` 平局决胜与零泄漏测试**：在 `jenny_test` 内定义一个含 `heap i64` 字段（属 `UniqueMove`）、仅按 `key: i64` 实现 `Eq`/`Ord` 并带 `tag: i64` 区分左右实例的测试结构体，显式以 `own` 传入 `min` / `max` / `clamp` / `min_by` / `max_by` / `min_by_key` / `max_by_key`（局部绑定显式写类型防 `E0311`），验证相等键下 `min*` 返回左侧实例、`max*` 返回右侧实例，且未返回一侧的 `heap` 载荷在 `--strict-handles` 下零泄漏释放；
   - **必含惰性短路验证**：当 `first` 为 `Ordering.Less` 或 `Ordering.Greater` 时，向 `then_with` 传入一旦执行即 `assert(false)` 的探针函数，锁死短路不求值语义；
   - **零警告铁律（严防 `W0203`）**：向 `own` 形参传字面量、临时构造表达式或 `TrivialCopy` 变量（如 `i64`、`str`、`Ordering`）时**严禁写 `own`**（仅移动具名非 `TrivialCopy` 变量时写 `own`），确保 `jenny check` 保持 `0` 警告。

### 2. `IMPLEMENTING` 与 `PREFLIGHT` 阶段（主控 `packed_loop` 自动执行）

- 主控原位剥离 `jenny_test` 后调度主编码器与 3 路影子编码器盲写 `library/std/cmp/mod.jn`（最多 3 轮 `--ai-json` 编译自愈 + 最多 1 轮零泄题黑盒揭盲续聊），并执行 `node tools/std_test.ts library/std/cmp/mod --stage preflight` 门禁。

### 3. `ACCEPTING` 阶段（`claude-acceptance` 异构双审与摩擦归因）

1. **蓝图与实现双向审查**：核查 `library/std/cmp/mod.jni` 是否存在弱断言或契约缺失，核查 `library/std/cmp/mod.jn` 是否正确实现平局决胜、惰性短路、所有权移交（尾返回直接 `return v1` 不写冗余 `own`）且无硬编码投机；
2. **独立外部留出探针**：在 `docs/tests/` 下新建外部留出探针（通过 `import std.cmp` 跨模块调用，覆盖 `UniqueMove` 包装在 `Reverse<T>` 内的移动/比较、`clamp` 在 `min_val == max_val` 单点退化区间与边界值上的表现、多字段 `then_ordering` + `then_with` 级联），运行 `node tools/std_test.ts library/std/cmp/mod --stage accept --holdout <探针路径>` 实测全绿；
3. **五向 AI 摩擦归因**：结合事实块中 `2×2` 编码矩阵的 `Pass@1`、自愈轮次、`SHR`、错误码转移与 `report_issue` 记录，在回执填写 `friction_items[]`，对确需立项的语言/诊断/Skill 摩擦按只追加规则记入 [`docs/ledger/ai_friction.md`](../ledger/ai_friction.md)。

---

## 不做什么

- **不修改** `library/std/mod.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md`（顶层门面重导出与进度表勾选留在模块组收口批统一更新，避免触碰 `STD_DESIGN_WRITE_RULES` 与 `FC-5` 范围守卫）；
- **不修改** `compiler/`、`library/builtin/`、`docs/design/specs/` 与 [`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)；
- `DESIGNING` 阶段**严禁**创建或触碰 `library/std/cmp/mod.jn`。

---

## 完成标准

1. `node compiler/src/jenny.ts check library/std/cmp/mod.jni --gc-policy=forbid --ai-json` 退出码 `0`，`errorCount == 0` 且 `warningCount == 0`；
2. `node tools/std_test.ts library/std/cmp/mod --stage preflight` 与 `node tools/std_test.ts library/std/cmp/mod --stage accept --holdout <验收留出探针>` 全部 `PASS`（`C1` 零错误零警告零 GC、`C2` 蓝图与留出探针 100% 通过、`C3` `leaks=0, violations=0, faults=0`、`C4` 反向依赖全绿、`C5` `jrt` 参考计数完整入账）；
3. `.orchestrator/std_runs/B-20261208-orch-std-4-pilot/T-20261208-std-pilot-cmp/` 完整产出主编码器与 3 路影子编码器的 `attempts.jsonl` 及代码快照；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`（0 断链）。

---

## 完成后

1. 各阶段由 `std_factory` 主控与对应 Agent 按职责落盘任务日志 `docs/log/tasks/T-20261208-std-pilot-cmp.md`、在本交接单末尾追加“完成情况汇总”与“验收结论”（提交均带已登记 `Agent:`、`Task:` 标记）。
2. 本单独立验收通过后停在 `READY_TO_MERGE`（不自动合入 `develop`），供项目负责人先行评估试水结果；确认合入 `develop` 后再由同批次下一单 `T-20261208-std-pilot-math-int` 串行续跑。

---

## 人工决策记录（Q1：编码器上报 SPEC_FRICTION，请裁定）

- **选择：** B（B：保持蓝图不变，退回 IMPLEMENTING 重试）；动作：resume（→ IMPLEMENTING）
- **说明：** 在 impl<T: Default> Default for Reverse<T> 中直接写 return Reverse  { value: T.default() } 完全合法；SKILL.md 中关于 jrt 缺少零参数泛型关联函数实例化字典的提示已过时，当前编译器与 jrt 已完整支持 T.default() 和期望类型推导的 Reverse.default()，请按 .jni 正常实现完整模块。
- **拍板人与时间：** human，2026-12-08 20:26:35 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261208-orch-std-4-pilot/decisions/T-20261208-std-pilot-cmp_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-08
- **目标模块：** `library/std/cmp/mod`（`library/std/cmp/mod.jn`）
- **实测指标：** primary-claude-haiku-low(primary): Static@1=❌, Func@1=❌, Heal=0c/0b, SHR=0；claude-haiku-card(shadow): Static@1=❌, Func@1=❌, Heal=0c/0b, SHR=0；agy-flash-full(shadow): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0；agy-flash-card(shadow): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0

---

## 验收结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-12-08
- **验收对象：** `8c7afae8`（`library/std/cmp/mod.jni` + `library/std/cmp/mod.jn`）
- **验收报告：** [`docs/tests/2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)
- **留出探针：** [`holdout_cmp.jni`](../tests/2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni)（6/6 PASS）+ [`holdout_cmp_qualified.jni`](../tests/2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp_qualified.jni)（2/2 PASS），均经 `jenny check --gc-policy=forbid` 0 错误 0 警告且 `std_test --stage accepting --holdout` 全绿（`blueprint=12/12`、`leaks=0, violations=0, faults=0`）；5 刀撤回变异（M1–M5）全数精准杀伤。
- **台账登记：** AI 编码摩擦台账新登记 [`AF2`](../ledger/ai_friction.md#af2) / [`AF3`](../ledger/ai_friction.md#af3)（均属 `SKILL_GAP`）；编译器台账新登记 3 项基线既有非健全性缺陷 [`D415`](../ledger/compiler.md#d415) / [`D416`](../ledger/compiler.md#d416) / [`D417`](../ledger/compiler.md#d417)（已在 merge-base `7c404899` 1:1 复现，不阻塞本单）。
