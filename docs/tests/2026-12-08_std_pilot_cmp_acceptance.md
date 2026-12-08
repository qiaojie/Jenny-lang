# `T-20261208-std-pilot-cmp` 独立验收报告（`std.cmp` 全链路生产与 2×2 消融评测）

- **任务 ID**：`T-20261208-std-pilot-cmp`（批次 `B-20261208-orch-std-4-pilot` · `std_factory` 试水第 1 单）
- **目标模块**：`library/std/cmp/mod`（[`library/std/cmp/mod.jni`](../../library/std/cmp/mod.jni) + [`library/std/cmp/mod.jn`](../../library/std/cmp/mod.jn)）
- **验收对象提交**：`8c7afae8`（相对 merge-base `7c404899`，涉及 8 个文件，实现提交 `f42b2ade`，蓝图提交 `c77cd680`）
- **验收线**：`agy-acceptance`（独立 worktree `orch/T-20261208-std-pilot-cmp-acc`，基线只读对照副本 `/tmp/jenny_orch_export_cB8U1n`）
- **验收日期**：2026-12-08
- **结论**：**已验收（`PASS_WITH_NOTES`）**——蓝图契约与 `.jn` 实现质量合格，12/12 蓝图测试与 8/8 外部留出探针全绿且零泄漏/零违例，5 刀撤回变异全数精准杀伤；新登记 AI 编码摩擦台账 [`AF2`](../ledger/ai_friction.md#af2)/[`AF3`](../ledger/ai_friction.md#af3) 及 3 条基线既有编译器缺陷 [`D415`](../ledger/compiler.md#d415)–[`D417`](../ledger/compiler.md#d417)（均非本单引入且失败关闭）。

---

## 1. 门禁与实测总览

> `std_factory` 按用户 Q2 裁定走轻量 `std_test` 门禁（不捆绑全量编译器 `regress`）。下表汇总主控实测事实块与验收线复测/外部留出探针实测结果：

| 检查项 | 实测结果 | 来源 / 说明 |
| :--- | :--- | :--- |
| FC-5 范围守卫 | **通过（零越界）** | 主控实测（`8c7afae8`，8 文件全在 `library/std/cmp/` 与任务文档/编排记录内） |
| 配对 `jenny check --gc-policy=forbid` | **通过（error=0, warning=0）** | 主控实测 + 验收线 `std_test` 复核确认 |
| 揭盲 `jenny run --strict-handles --json` | **12/12 通过** | 主控实测 + 验收线复核确认（`leaks=0, violations=0, faults=0`） |
| 编码与 UTF-8 无 BOM 核验 | **通过** | `mod.jni`（19,167 B, 无 BOM, LF 结尾）、`mod.jn`（2,063 B, 无 BOM, 无尾随 LF） |
| `std_test --stage accepting`（无留出） | **PASS（584ms）** | `C1` `errors=0, warnings=0, gc_forbid=true, effects=[], unsafe=0`；`C2` `12/12`；`C3` 全 0；`C4` `0/0`；`C5` `steps=484, allocs=58, space=0.333` |
| `std_test --stage accepting --holdout holdout_cmp.jni` | **PASS（702ms）** | `blueprint=12/12`，`holdout=6/6`（`overfit_gap=0.000`），`leaks=0, violations=0, faults=0` |
| `std_test --stage accepting --holdout holdout_cmp_qualified.jni` | **PASS（650ms）** | `blueprint=12/12`，`holdout=2/2`（`overfit_gap=0.000`），`leaks=0, violations=0, faults=0` |
| 外部留出探针静态前置校验（`jenny check --gc-policy=forbid --ai-json`） | **0 错误 0 警告** | 两份留出 `.jni` 均零诊断通过（符合 `acceptance_sop.md` §5 第 5 条） |
| `clamp` `requires min_val <= max_val` 违例运行期核验（`/tmp` 副本） | **精准触发 `CONTRACT_VIOLATION`** | `clamp(5, 10, 0)` 在 `library/std/cmp/mod.jni:58:3` 触发 `CONTRACT_VIOLATION` |
| `node compiler/tools/docs_audit.ts` | **退出码 0（0 断链）** | 验收产出落盘后实跑确认 |

---

## 2. 异构双向代码审查（`.jni` 蓝图 + `.jn` 实现）

### 2.1 `library/std/cmp/mod.jni` 蓝图与隐藏测试审查

1. **接口对齐与签名契约**：
   - 严格对齐 [接口规划清单 §3.2](../plan/2026-12-01_std_modules_and_interfaces_plan.md#32-stdcmpcmpmodjnijn) 与交接单要求，公开符号恰好 10 项（`Reverse<T>` + 5 项条件 trait `impl` + 9 个自由函数），无多余或遗漏符号，未用保留字 `val`/`var` 作形参名；
   - `Reverse<T>` 不附加 `NonView` / `Boxable` 冗余约束，天然兼容 `Reverse<str>`、`Reverse<[]i64>`、`Reverse<String>`、`Reverse<TaggedBox>`；
   - `impl<T: Eq> Eq for Reverse<T>` 与 `Ord`/`Hash` 同包配对，满足 `R03 §1.2` `E0511` 成组覆写铁律；`Hash.hash(self) -> u32` 对齐 `P-40 v1.1`；
   - **契约密度与 `E0108`**：本模块无 `mut self` 修改字段方法（不触发 `E0108`）；`clamp` 附前置契约 `requires min_val <= max_val`（实测入口织入生效）；`then_ordering` 附完备纯值后置契约；`then_with` 附短路后置契约 `ensures first == Ordering.Equal || result == first`（未在 `ensures` 重调 `f()`，避免破坏惰性求值）；`min`/`max`/`clamp`/`*_by`/`*_by_key` 因形参为 `own T`（支持 `UniqueMove`），不在 `ensures` 引用已移交形参，设计合理；
   - **纯计算与 `--gc-policy=forbid`**：零宿主能力（$\varepsilon = \emptyset$），零 GC 引用，0 警告（无 `W0203` 冗余 `own`）。
2. **`jenny_test` 隐藏测试质量评估**：
   - 7 条单行断言 + 5 个多行 `test` 块（共 12 项），覆盖 `Reverse<i64>`（含 `i64.MIN`/`i64.MAX`）、`Reverse<Reverse<i64>>`、`Reverse<str>`、`Reverse<String>`、`Reverse<TaggedBox>`、`UniqueMove` 全 7 个所有权移交函数的平局决胜与零泄漏、`then_ordering` 3×3 真值表、`then_with` `assert(false)` 探针与计数闭包短路锁定；
   - **轻微覆盖缺口（已由本次外部留出探针补齐验证）**：蓝图测试中 `TaggedBox` 未实现 `Hash`/`Default`/`Clone`（因此未测 `Reverse<UniqueMove>` 的 `.hash()`/`.default()`/`.clone()`），且未锁死 `min_by_key`/`max_by_key` 对 `key_fn` 的精确调用次数（见 §4 变异 `M5`）。

### 2.2 `library/std/cmp/mod.jn` 实现审查（修法/实现性质：**根本、干净无投机**）

- 全文 101 行，直接按规范语义实现，无任何硬编码测试输入、无绕过契约、无多余分配、无句柄/内存隐患：
  - `Reverse<T>` 五项 `impl` 分别委托 `self.value == other.value`、`other.value.cmp(self.value)`（无相减溢出风险）、`self.value.hash()`、`Reverse { value: T.default() }`、`Reverse { value: self.value.clone() }`；
  - `min` / `min_by` / `min_by_key` 统一仅在 `Ordering.Greater` 时返回 `v2`，`Less`/`Equal` 返回 `v1`（偏左决胜）；`max` / `max_by` / `max_by_key` 统一仅在 `Ordering.Greater` 时返回 `v1`，`Less`/`Equal` 返回 `v2`（偏右决胜）；
  - `min_by_key` / `max_by_key` 先以 `val k1: K = key_fn(v1); val k2: K = key_fn(v2)` 各求一次键再比较，避免重复求键；
  - `clamp` 依次判 `v.cmp(min_val) == Ordering.Less` → `min_val`、`v.cmp(max_val) == Ordering.Greater` → `max_val`、否则返回 `v`，严格满足 `v == min_val` / `v == max_val` 及单点退化区间 `min_val == max_val` 保留 `v` 身份；
  - `then_ordering` / `then_with` 先判 `first == Ordering.Equal`，非 `Equal` 直接返回 `first`，严格短路不求值 `f()`；
  - 所有尾返回均直接 `return v1`/`v2`/`v`（无冗余 `own`，0 `W0203`），未返回实参按作用域退出自动析构。

---

## 3. 独立外部留出探针（`H01`–`H08`）

留出探针位于 [`docs/tests/2026-12-08_std_pilot_cmp_acceptance_probes/`](./2026-12-08_std_pilot_cmp_acceptance_probes/)（均经 `jenny check --gc-policy=forbid --ai-json` 0 错误 0 警告前置校验，并经 `node tools/std_test.ts library/std/cmp/mod --stage accepting --holdout <探针>` 实测全绿）：

| 探针编号 | 文件 | 覆盖维度与测试内容 | 实测结果 |
| :--- | :--- | :--- | :---: |
| **`H01`** | [`holdout_cmp.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni) | 跨模块成员导入 `import std.cmp.{...}` 与泛型类型别名 `pub type Rev<T> = Reverse<T>` 互操作、`Reverse.default()` | ✅ PASS |
| **`H02`** | [`holdout_cmp.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni) | `UniqueMove` 类型 `UniqueEntry`（含 `heap i64`）包装进 `Reverse<T>` 完整实测 `Eq`/`Ord`/`Hash`/`Default`/`Clone` 五项协议，及 `min`/`max`/`clamp` 平局决胜与零泄漏 | ✅ PASS |
| **`H03`** | [`holdout_cmp.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni) | `min_by`/`max_by` 捕获栈闭包精确调用 1 次；`min_by_key`/`max_by_key` 捕获栈闭包精确调用 2 次且键类型 `K` 为含 `heap i64` 的 `UniqueMove` 类型 `UniqueKey` 零泄漏 | ✅ PASS |
| **`H04`** | [`holdout_cmp.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni) | `Reverse<T>` 复合类型覆盖：`bool`、`char`、`Ordering`、元组 `(i64, str)`、定长数组 `[3]i64`、只读切片 `[]i64`、三层嵌套 `Reverse<Reverse<Reverse<i64>>>` | ✅ PASS |
| **`H05`** | [`holdout_cmp.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni) | `clamp` 在单点退化区间 `min_val == max_val` 下对 `UniqueEntry` 三向边界（`v < p` 返回 `min_val`、`v == p` 返回 `v`、`v > p` 返回 `max_val`）及 `i64.MIN`/`i64.MAX` 退化区间 | ✅ PASS |
| **`H06`** | [`holdout_cmp.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni) | 四字段记录 `then_ordering` + 嵌套 `then_with` + `Reverse<i64>` 降序级联，锁死第 1/2/4 级分别决胜时的逐级短路计数 | ✅ PASS |
| **`H07`** | [`holdout_cmp_qualified.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp_qualified.jni) | 仅 `import std.cmp` 经短模块限定路径 `cmp.*` 覆盖全部 10 项公开符号（含 `cmp.Reverse.default()` 与高阶比较函数） | ✅ PASS |
| **`H08`** | [`holdout_cmp_qualified.jni`](./2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp_qualified.jni) | 局部绑定 `val min`/`max`/`clamp` 遮蔽成对同构探针（限定调用 `cmp.min(min, max)` 与改名无冲突版严格等价） | ✅ PASS |

> **跨模块探针顺带检出的 3 条基线既有编译器/`jrt` 缺陷**（全部已在 merge-base `7c404899` 只读基线副本 `/tmp/jenny_orch_export_cB8U1n` 用自建模块 1:1 复现，非 `std.cmp` 引入，均为失败关闭、非健全性，已分别登记 [`D415`](../ledger/compiler.md#d415)、[`D416`](../ledger/compiler.md#d416)、[`D417`](../ledger/compiler.md#d417)）：
> 1. `D415`：多段模块路径调用跨模块泛型自由函数（`std.cmp.min(10, 20)` / `foo.bar.id(42)`）检查零诊断，`jrt` 报 `unrunnable: 泛型函数 <name> 缺检查器实例化注解`（短路径 `cmp.min` / 成员导入 `min` 正常）；
> 2. `D416`：`.jni` 的 `jenny_decl` 写 `import std.cmp` 且 `jenny_test` 含辅助 `struct` 时，模块限定路径 `cmp.Reverse` / `cmp.min` 在 `jrt` 报 `unrunnable`（拆出 `holdout_cmp_qualified.jni` 或改用成员导入均正常）；
> 3. `D417`：经泛型类型别名作路径头调用关联函数（`Rev.default()` / `MyWrap.default()`）检查器保守报 `E0348_TYPE_NOT_PROVABLE`（直接写 `Reverse.default()` 正常）。

---

## 4. 撤回变异验证（在 `/tmp` 隔离副本执行，测完即删）

在 `/tmp` 副本中逐刀变异 `library/std/cmp/mod.jn` 并运行 `node tools/std_test.ts library/std/cmp/mod --stage accepting --holdout docs/tests/2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni`：

| 刀号 | 变异内容 | 蓝图测试结果 | 外部留出探针结果 | 判定 |
| :---: | :--- | :--- | :--- | :---: |
| **M1** | 反转 `Reverse.cmp` 为 `self.value.cmp(other.value)` | `10/12`（`Reverse<T>` `:148` 与 `UniqueMove` `:436` 失败） | `2/6`（`H01`/`H02`/`H04`/`H06` 均失败） | ✅ 精准杀伤 |
| **M2** | 反转 `min` 平局决胜（`!= Ordering.Less` 改为偏右返回 `v2`） | `11/12`（`UniqueMove` `:316` 失败） | `5/6`（`H02` `:125` 失败） | ✅ 精准杀伤 |
| **M3** | 反转 `clamp` 左边界相等语义（`v == min_val` 改为返回 `min_val`） | `11/12`（`UniqueMove` `:357` 失败） | `5/6`（`H05` `:260` 失败） | ✅ 精准杀伤 |
| **M4** | 破坏 `then_with` 惰性短路（入口急切先调 `val r: Ordering = f()`） | `11/12`（`then_with` `:124` 失败） | `5/6`（`H06` `:293` 失败） | ✅ 精准杀伤 |
| **M5** | 破坏 `min_by_key` 单次求键保证（额外多调一次 `key_fn(v1)`） | `12/12`（**逃逸蓝图测试**） | `5/6`（`H03` `:182` 精准拦截） | ✅ 留出探针增量锁死 |

---

## 5. `2×2` AI 编码消融实测与五向摩擦归因

| 编码器 | 角色 / 模型 / 前缀档位 | Static@1 | Func@1 | Final | 自愈（编/盲） | 费用 | 诊断转移与归因 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `primary-claude-haiku-low` | primary / `claude` `haiku-low` / `full_skill` | ❌ | ❌ | ✅ | `0c / 0b` | `$0.0193` | `#1:REPORT_ISSUE(SPEC_FRICTION) -> Q1=B -> #1:PASS`；**实归因 `SKILL_GAP`（[`AF2`](../ledger/ai_friction.md#af2)）** |
| `claude-haiku-card` | shadow / `claude` `haiku-low` / `syntax_card` | ❌ | ❌ | ❌ | `0c / 0b` | `$0.0044` | `#1:REPORT_ISSUE(CONTEXT_GAP)`；**实归因 `SKILL_GAP`（[`AF3`](../ledger/ai_friction.md#af3)）** |
| `agy-flash-full` | shadow / `agy` `gemini-4-hydrogen-medium` / `full_skill` | ✅ | ✅ | ✅ | `0c / 0b` | `$0.0000` | `#1:PASS`（无摩擦） |
| `agy-flash-card` | shadow / `agy` `gemini-4-hydrogen-medium` / `syntax_card` | ✅ | ✅ | ✅ | `0c / 0b` | `$0.0000` | `#1:PASS`（无摩擦） |

### 关键消融洞察与归因结论

1. **[`AF2`](../ledger/ai_friction.md#af2)（`SKILL_GAP`，纠偏模型自报 `SPEC_FRICTION`）**：`primary-claude-haiku-low` 首轮诚实中止并非语言或编译器缺陷，而是 `.agents/skills/jenny-coding/SKILL.md` §3.4 L140 残留已过时提示（称 `jrt` 缺少用户泛型零参数关联函数实例化字典）且 `builtins_and_stdlib.md` 缺 `T.default()` / 期望类型 `Reverse.default()` 正例所致。经用户 Q1=B 裁定澄清后，该模型 1 轮 0 自愈即产出完全合格的 `.jn` 实现。这印证了 `Q1` `REPORT_ISSUE` 机制能精准暴露过时文档隐患。
2. **[`AF3`](../ledger/ai_friction.md#af3)（`SKILL_GAP`，验证 `Q1`/`Q4` 消融梯度）**：`claude-haiku-card` 因 31 行 `jenny_syntax_card.md` 未列出 `Ordering`、五大协议 Trait 签名与泛型 `impl` 写法而主动诚实中止（零幻觉代码产出）；相比之下 `agy-flash-card` 直接遵循脱敏 `.jni` 散文示例一次写对。两个模型族在 `Q1` 诚实阈值与上下文推断容忍度上呈现明显差异，符合 Pilot 观测目标。
3. **其余三向摩擦（`DIAG_RECIPE_WEAK` / `COMPILER_DEFECT` / `MODEL_FLOOR`）**：本次编码环均未发生编译自愈或揭盲失败，这三类摩擦条目为 `0`。

---

## 6. 需留意事项（告知）

1. **新登记 AI 摩擦台账 [`AF2`](../ledger/ai_friction.md#af2) / [`AF3`](../ledger/ai_friction.md#af3)**：建议在 Pilot 批次评估结束后清理 `SKILL.md` §3.4 L140 过时提示并补充 `T.default()` 示例（`AF2`），并结合第 2 单 `std.math.int` 的 2×2 消融结果决定是否修订 `jenny_syntax_card.md`（`AF3`）。
2. **新登记 3 项基线既有编译器/`jrt` 缺陷 [`D415`](../ledger/compiler.md#d415) / [`D416`](../ledger/compiler.md#d416) / [`D417`](../ledger/compiler.md#d417)**：均在 merge-base `7c404899` 基线副本 1:1 复现、失败关闭且非健全性，不影响 `std.cmp` 本单准出；其中 `D415` 会影响外部用户以全路径 `std.<mod>.<generic_fn>(...)` 调用标准库泛型函数，建议在 Wave 1A 大规模联调前安排清理单修复。
3. **收口范围与后续人工评估**：`library/std/cmp/mod.jn` 末尾无尾随 LF（不影响任何检查与运行）；按交接单「不做什么」与 `batch.json`（`auto_merge_develop: false`），`library/std/mod.jni` 与 `library/std/CHECKLIST.md` 留待模块组收口批统一更新，本单验收通过后停在 `READY_TO_MERGE` 供负责人执行 `export-corpus` 评估后再决定合入 `develop` 并推进第 2 单 `T-20261208-std-pilot-math-int`。

---

## 7. 流程摩擦

1. **交接单 `std_test` 阶段参数拼写与 CLI 实现不一致**：[`docs/handoff/T-20261208-std-pilot-cmp.md`](../handoff/T-20261208-std-pilot-cmp.md) §3 第 2 条与「完成标准」第 2 条要求运行 `--stage accept`，而 `tools/std_test/cli.ts`（L34）合法取值实为 `coding | preflight | accepting`（传 `accept` 直接报错退出）；验收线已改用 `--stage accepting` 完成实测。
2. **交接单/批次说明与 `batch.json` 验收角色/模型配置漂移**：交接单与 `plan.md` 附 1 均载明验收线由异构 `claude-acceptance`（`opus-high`）担任且影子模型为 `gemini-4-carbon-low`，但 `batch.json` 实际配置验收线为 `agy-acceptance`（与设计线 `agy-design` 同为 `gemini-4-neon-high`）且影子模型为 `gemini-4-hydrogen-medium`，导致设计与验收落入同一模型族；本轮仍严格按独立双审、8 项跨模块外部探针与 5 刀撤回变异完成验收。
