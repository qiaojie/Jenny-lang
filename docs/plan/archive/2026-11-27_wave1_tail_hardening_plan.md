# Wave 1 尾部复盘与系统性加固方案（2026-11-27）

> **状态**：已拍板（2026-11-27，用户按修订版推荐选项确认：**`A-split` + `B-3step` + `顺序 1`**；已完成附录 A 评审吸收与 `develop @ f787f818` 实测核验，进入实施排期）
> **触发背景**：[`B-20261126-wave1-tail`](../../orchestrator/batches/B-20261126-wave1-tail/plan.md) 全批完成（`D287+D164`、`P-29` 第一步、`G-41` 均已验收合入 `develop`），其中第 3 单 `T-20261126-g41-literal-natural-type` 经历 **4 轮返工 / 5 张决策单 / 总耗时 3h40m（Agent 2h52m + 测试 47m54s）/ claude 验收消耗 $17.19（agy 实施 3.26M token）**，并在全批 3 单中反复暴露同一组运行时盲区、基线 fuzz 地雷与编排器机械摩擦。
> **承接关系**：承接 [`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](../2026-11-20_compiler_stage_retrospective_and_risk_guide.md)，聚焦 Wave 1 尾部新暴露的 4 类系统性短板，给出可立即执行的分级治本方案。

---

## 1. 复盘证据与四层根因

### 1.1 批次实测事实（`B-20261126-wave1-tail`）

> 口径说明：以下数字均取自 `docs/orchestrator/batches/B-20261126-wave1-tail/runs/*.md` 终态实测；费用列分别为 `claude` 验收侧总计 USD 与 `agy` 实施侧总计 token。

| 任务 | 返工轮数 | 总耗时（Agent + 测试） / 消耗（claude USD · agy token） | 返工 / 停单真实诱因 |
| :--- | :-: | :--- | :--- |
| `T-20261126-d287-d164-call-moved-tuple-cmp` | 0 | 56m29s（45m45s + 10m44s）/ claude $4.17 · agy 556.4k | 仅 Q1 规范口径确认；实施期踩 `fuzz_seeds.json` 号段需反查摩擦 ×2，验收期踩“排除 `docs/`” ENOENT 摩擦 ×1 |
| `T-20261126-p29-tuple-step1` | 1 | 2h32m（2h11m + 21m17s）/ claude $8.82 · agy 2.42M | P-29 本体一次过关；唯一返工来自主控 fuzz 撞出基线既有大洞 `D296`（Q3 授权扩单修，遗留 `D298`）；验收再踩“排除 `docs/`” ENOENT 与 `plan.md` 合并摩擦 |
| `T-20261126-g41-literal-natural-type` | **4** | **3h40m（2h52m + 47m54s）/ claude $17.19 · agy 3.26M** | 第 1 轮：主控 fuzz 撞出基线既有 `D304` / `D305`（Q2 拆台账放行却仍白跑一轮返工并占额度）；第 2 轮：F1 左右顺序不对称；第 3 轮：修 F1 引入 S2（已定型 `i64` 静默宽化 `f64`）+ 潜伏 S1（`(if c { 1 } else { true }) == true` 过检）+ C1（混合字面量数组崩溃）；第 4 轮：与 S1 同根的 S3（无期望 `if`/`match` 合流后未下推各臂重检，致 `i64` 装 `2.5`、`u8` 装 `300`）；Q5：第 3 轮新增规则漏排语句位导致保守误拒 R1（已登记 `D306` 后收口） |

### 1.2 四层根因定位

1. **编译器底层架构短板（主因）**：现行 `decl_check` 是单趟局部 `synth` + `check`，缺少真正的局部约束变量（`?int` / `?float`）与控制流壳（`if` / `match` / `catch` / `??`）统一“值位 vs 丢弃位”模型。在缺少该抽象的前提下扩展字面量定型，天然容易出现“补对称丢来源（F1 → S2）、补失败漏成功下推（S1 → S3）、补 `catch` 语句位漏 `if`/`match` 语句位（S3 → R1）”的连环打地鼠。`D41`（多趟求值归并记账）与此直接同源；`D298`（类型集逐候选方法签名求解，机制不同）亦同属推导引擎重构范围。
2. **审计运行时 `jrt` 动态类型盲区（门禁失明根因）**：
   - [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `eq()` 写着 `if (isInt(a) || isInt(b)) return Number(isInt(a) ? a.v : a) === Number(isInt(b) ? b.v : b);` —— 将 `Int` 与 `boolean`（`Number(1n) === Number(true)`）、`string`、`number`（浮点）静默用 JS `Number()` 强转比较，**未抛 `TypeConfusion`**；
   - [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `binop()` 将 `Int` 与 JS `number`（浮点）静默混算为浮点，违背 Jenny 禁止隐式整型↔浮点转换规则，直接掩盖了 S2 / S3；
   - [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `decl()` 及槽位写入、函数返回边界不带类型信息（`i64` 槽装入 JS 浮点 `2.5` 未报错）。
   - 结果：41 项回归与 E23/E24 差分测试对 S1/S2/S3 全部绿灯，只能靠验收线人工多轮盲测逐一剥出。
3. **实施与返工缺正交核查护栏与深层丢弃传播**：
   - 第 2 轮“修 F1 破 S2”已命中铁律 5（连环补丁），但未立即停下写结构方案并交用户确认；
   - 第 4 轮修 `S3` 时在 [`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts) `checkShellRules()` 给 `catch` 分支加了 `where !== "表达式语句"`，却漏了同函数的 `if` / `match` 分支；
   - 进一步实测验证（2026-11-27 `develop @ f787f818`）：整句 `if c { if d { fi() } else { fb() } } else {}` 的内层 `if` 同样误报 `E0345`——因为表达式语句的 `where` 字符串仅传到顶层表达式，不会向下穿过外层壳的臂体。这证明单纯补 `where !== "表达式语句"` 无法彻底修掉 `D306`。
4. **编排器与提示词 5 处高频摩擦（放大轮次与成本）**：
   - **主控 fuzz 自动路径缺基线对照**：[`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts) `computeAcceptanceFacts()` 已导出 `baseDir` 且验收提示词已有“基线既有缺陷不计入本单健全性缺陷”的口径，但 [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts) `doAccepting()` 在主控 fuzz 报健全性缺陷时直接调用 `handleRework()` 退回 `IMPLEMENTING`，未经 `baseDir` 自动重放，导致基线既有漏洞（`D296`、`D304`/`D305`）白白触发整轮实施返工并占用额度；
   - **撤回变异提示词自相矛盾**：[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) `acceptWorktreeNote()` 写死“复制 worktree 排除 `docs/`”，但 `spec_corpus`、`E28`、`E32`、`E33`、`E36` 均读取 `docs/design/` 与 `docs/tests/`，**连续 3 单每次必踩 ENOENT**；
   - **实施提示词未注入批次 fuzz 种子号段**：[`tools/orchestrator/store.ts`](../../../tools/orchestrator/store.ts) `allocateFuzzSeed()` 本就会在登记表缺失时按需新建，摩擦仅在于 `promptStep0Impl()` / `promptImplementing()` 未直接注入 `batchSeedRange(batchId)` 号段，迫使实施方反查源码自算；
   - **合并解冲突提示词缺实操细节**：`tools/` 在 worktree 中无独立 `node_modules`（需用 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`）；生成物带冲突标记直接跑 `*-sync` 会 `SyntaxError`；`plan.md` 冲突缺说明；
   - **基线 fuzz 地雷未及时清理**：`D304`（Arena 守卫重绑 `DOUBLE_DROP`）与 `D305`（`a[0]()` 跳过 `E0346` 致 `READ_UNINIT`）均为 🔴 Major 基线漏洞，会持续在 Wave 2 任意单的随机 fuzz 中引爆。

---

## 2. 分级治本方案（3 个切片，精细拆单）

### 切片 A：编排器摩擦清障（按改动性质拆为 `A-fast` + `A-gate`，恪守铁律 6 / 7 / 10）

> 评审采纳：不再把提示词修订与状态机逻辑混在一次手动小单里，也不事后回退 `reworkCount`；提示词/SOP 类走轻量手动小单，状态机与门禁逻辑单独立单走独立验收。

#### 子切片 A-fast：提示词与工程规则修订（手动小单，约 20～30 分钟，零状态机改动）

1. **修复撤回变异临时副本指令**（[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) `acceptWorktreeNote()`）：
   - 去掉“排除 `docs/`”，改为“只排除 `.git` 与 `node_modules` 软链（保留 `docs/`，供 `spec_corpus` / `E28` / `E32` / `E33` / `E36` 读取规范与测试探针）”，根治连续 3 单的 ENOENT 摩擦。
2. **实施提示词直接注入本批次 fuzz 号段**（[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) `promptStep0Impl()` / `promptImplementing()`）：
   - 直接调用 [`tools/orchestrator/store.ts`](../../../tools/orchestrator/store.ts) `batchSeedRange(batchId)` 注入 `[lo, hi)` 号段说明，不改 `PREPARE` 状态也不提前提交空的 `fuzz_seeds.json`（沿用 `allocateFuzzSeed()` 按需创建机制）。
3. **完善合并解冲突提示词**（[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) `promptAccepting()`）：
   - 生成物冲突先清除冲突标记（如 `git checkout --theirs <生成物>` 或清理标记）再重跑 `*-sync`；
   - 涉及 `tools/` 变动时的类型检查命令明确为 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`；
   - `plan.md` 冲突保留双方并集任务行即可，后续由编排器 `plan_sync` 重写。
4. **领域核查表与铁律 5 刹车正确分层**（[`docs/rules/implementation_sop.md`](../../rules/implementation_sop.md) §4.1 + [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) `promptImplementing()`）：
   - 将编译器领域细则——“控制流四壳（`if` / `match` / `catch` / `??`）× 四位置（有期望 / 无期望值位 / 顶层语句丢弃位 / 嵌套丢弃位）× 双来源（字面量 / 已定型值）”正交核查清单——写入 `docs/rules/implementation_sop.md` §4.1（或 `compiler_architecture_guide.md`），不在 `prompts.ts` 硬编码语言领域规则；
   - `prompts.ts` 仅引用该清单，并严格落实铁律 5 刹车：**返工中若同类问题连续两轮复发或出现“修一破一”，须立即停止改代码，在任务日志写出完整真值表 / 结构方案并返回 `NEED_HUMAN` 等用户确认**，不得自行继续打补丁。
- **验证标准**：`tsc -p tools/tsconfig.json --noEmit` 0 错误；现有编排器单测全绿（含注入号段与副本排除规则断言）；`node compiler/tools/docs_audit.ts` 0 断链。

#### 子切片 A-gate：主控 fuzz 缺陷基线自动重放（正式任务 ID + 任务日志 + 独立验收，约 45～60 分钟）

- **治本设计（取代原“回退 `reworkCount`”补丁）**：
  - 触点：[`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts)（`computeAcceptanceFacts()`、`extractFuzzDefects()`）与 [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)（`doAccepting()`、`handleRework()`、`decideAutoRework()`）。
  - **执行链路**：当主控 fuzz 报出健全性缺陷（`fv.soundness > 0`）时，在决定是否退回 `IMPLEMENTING` 之前，自动从缺陷输出提取最小化复现程序并在已导出的 `baseDir`（`merge-base` 只读副本）上重放 `jenny.ts check` + `run`：
    - **全部缺陷在 `baseDir` 上同样复现**（确认为基线既有地雷）：**不调用 `handleRework()`、不进 `IMPLEMENTING`、不自增 `reworkCount`**；将基线复现对照证据写入 `facts` / `unexpected_notes` 直接进入验收线（按既有口径登记台账并继续验收；若无法判定是否同因则发轻量 `NEED_HUMAN` 决策单）；
    - **至少 1 个缺陷在 `baseDir` 上不复现**（本单新引入，或混合缺陷中的新增项）：保持原红线行为，触发 `handleRework()` 退回实施并正常计入 `reworkCount`；
    - **`reworkCount` 严格保真（铁律 7）**：永不事后减回；若需观测基线分流频次，单设只增字段 `baselineTriageRounds`，与 `reworkCount` 解耦。
- **验证标准（含真实入口）**：
  - `tsc -p tools/tsconfig.json --noEmit` 0 错误；
  - 在 `orchestrator_v1_test.ts` / `orchestrator_v1_1_test.ts` 补齐先红后绿单测（纯基线复现分流不返工、纯新增缺陷触发返工、混合缺陷触发返工、`baseDir` 重放失败兜底、`reworkCount` 严格保真）；
  - 真实 CLI 入口（`node tools/orchestrator.ts status` / `validate`）通过，走独立验收合入 `develop`。

---

### 切片 B：Wave 1 尾部三雷清障 + `jrt` 动态类型哨兵分级加固（编译器与 `jrt`，全走独立验收）

> **最新基线核实（`develop @ f787f818`）**：`T-20261127-s2-4-prep-cleanup`（`827ffb44`，独立验收 `2f56a189`）**已合入 `develop`**。因此原评审担心的与 `prep-cleanup` 并行冲突已不复存在，且 `D305` 无法再并入 `prep-cleanup`，改为留在 **B1** 并直接复用/扩展 `prep-cleanup` 已合入的“被调形态 × 调用形态”矩阵（新增静态 `E0346` 诊断列）。

按风险边界与工作量拆为 **3 张清晰串行单**：

#### B1：Wave 1 尾部三雷清障单（带 `D304` 轻量第 0 步设计卡，~60～75 分钟）

1. **清障 `D304`（🔴 Major，[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `copy()`）**：
   - **须带轻量第 0 步设计卡**：`D304` 台账本身留有“派生视图只借用不析构 vs 引用计数”的设计选型，且涉及 P-35 `active_reads` / `KR` 登记的释放时机；第 0 步先定方案并核对 `arena_slice_mut` / `arena_slice_read` / `arena_str` / `arena_obj` 全族守卫的生命周期与 `active_reads` 语义，再编码补全正例语料与 `jrt` 断言，消除 `DOUBLE_DROP`。
2. **清障 `D305`（🔴 Major，[`compiler/src/verify/decl_check/call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts) `userCallee()`）**：
   - 任意被调表达式静态类型为 `TypeFn`（含 `IndexExpr`、`CallExpr`、`GroupExpr` 等）一律走 `E0346` 实参个数与类型校验；
   - 直接复用并扩展 `T-20261127-s2-4-prep-cleanup`（`827ffb44`）已合入的“被调形态 × 调用形态”正交矩阵，补齐静态 `E0346` 诊断列及 `a[0]()` / `mk()()` 少传、多传与正例语料，消除 `READ_UNINIT`。
3. **清障 `D306`（🟡 Minor，[`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts) `checkShellRules()`）**：
   - **结构修法（不再标“1 行修复”）**：鉴于 `develop @ f787f818` 已实测证实嵌套丢弃位 `if c { if d { fi() } else { fb() } } else {}` 内层同样误报 `E0345`，改为把“值被丢弃”做成沿块尾与各控制流臂（`if` / `match` / `catch` / `??`）向下传递的显式布尔标志，与丢弃位检查口径统一，不再依赖仅到顶层的 `where === "表达式语句"` 字符串比对；
   - 将 `H14_stmt_shell_discard/stmt_1..3` 转为正例语料，并补充嵌套丢弃位正例与值位置 `E0345` 对照反例。

#### B2a：`jrt` 比较/算术哨兵收紧 + E28 控制流壳矩阵（走第 0 步，~60～75 分钟；**硬前置：A-gate 已合入**）

- **第 0 步先核查**：在收紧前全仓试跑，核查 [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) 发射的合法程序是否会在任何路径混传 `Int` 与 JS `number` 或跨族比较（若存在 `gen.ts` 漏包 `rt.int()` 或漏转浮点，在设计卡列清并同批修正）。
- **核心改动**：
  1. [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `eq()`：删除 `Number(...) === Number(...)` 跨族强转，跨类型族（`Int` vs `boolean` / `number` / `string` / `char` / `rec` / `enum`）一律抛 `TypeConfusion`；
  2. [`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `binop()`：改为严格同族浮点（`typeof a === "number" && typeof b === "number"`），禁止 `Int` 与 `number` 静默混算；
  3. **E28 矩阵新增 `SH/` 段**（[`compiler/tools/soundness_matrix.ts`](../../../compiler/tools/soundness_matrix.ts)）：覆盖 `{if, match, catch, ??}` × `{有期望, 无期望值位, 顶层语句丢弃位, 嵌套丢弃位}` × `{字面量, 定型, 混合容器, 异族}`，接受格全部 `jrt` 断言精确值，拒绝格锁定 `E0313` / `E0345`。
- **强制扫雷准出条件（防止收紧后给后续批次埋“新地雷”）**：
  - 在严格 `jrt` 下全量跑通 `spec_corpus`、`library/`、`benchmarks/`，并执行多种子 fuzz 扫雷；
  - 凡新暴露的基线隐性 `Int`/`number` 或跨族缺陷，**必须在收口前全部登记台账**（按严重度当单修复或建卡）；
  - 排在 **A-gate** 之后执行，确保后续批次即便再遇长尾基线类型缺陷也会被自动基线重放拦截，不再制造假返工。

#### B2b：槽位写入与函数返回边界动态族标签（须完整第 0 步结构设计卡，排在 B2a 之后）

- **范围与必要性**：[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `decl()` 目前不带类型信息；要捕获“`i64` 槽装入 JS 浮点 `2.5`”类写入/返回越族错误，需要 [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) 在声明、赋值与返回边界发射轻量类型族标签，并对泛型擦除/单态化边界给出不误报的策略。
- **准入与独立性**：因涉及 `gen.ts` 大面积发射点，不与 B2a 混塞 75 分钟窗口；单独立单，先提交完整第 0 步结构设计卡（含泛型擦除处理与性能/语料回归实测）并通过确认后再实施。

---

### 切片 C（中长期架构立项）：`D41` 局部双向约束求解器重构

- **定位与语义基线**：严格定位为**不改语言语义的编译器内部重构**，所有规范语义以 `G-41` 落地后的 [`docs/design/specs/core/01_types.md`](../../design/specs/reference/02_type_system.md) §1.1 为准。
- **准入条件**：切片 **B2a** 的 E28 `SH/` 壳矩阵（含顶层与嵌套丢弃位）100% 全绿，作为重构全过程的不可退化回归基线。
- **排期**：记入 [`todo.md`](../todo.md) 与 [`next_full_implementation_plan.md`](../next_full_implementation_plan.md)，**排在 Wave 2（`S2.4`～`S2.7` GC）阶段性稳定后、C99 后端前单独立项**，不与 GC 主线混做。
- **核心架构目标**：
  1. 引入函数内局部推断变量（`?int` / `?float` / `?T`），将表达定型拆为清晰两阶段：① 收集并对称合一上下文/分支/比较/容器/泛型约束（固定类型永不与非同族自由变量隐式有损合并）；② 求解后残余自由 `?int`/`?float` 统一落地 `i64`/`f64`，未约束 `null`/`[]`/`?T` 报 `E0312`；
  2. 统一所有 4 种控制流壳（`if` / `match` / `catch` / `??`）的值位合流下推与丢弃位标志传播，消除多处手写补丁；
  3. 同步收口并退役：`G-41` 遗留的 `FlexMask` 手写补丁、`D41` 残余多趟归并记账（`callInst` / `ctorInst` / `assocAmbig` / `assocOverlap`），并在补齐规范口径后一并解决同属推导引擎重构范围的 `D298`（类型集逐候选方法签名求解）。
- **附记（顺手维护项，不属本切片）**：[`MEMORY.md`](../../../MEMORY.md) §3.6 仍残存“字面量……不设默认类型”的 `G-41` 前过时表述，待后续常规维护 `MEMORY.md` 时顺手刷新。

---

## 3. 拍板结论（2026-11-27 用户已确认）

> 当前实测基线：`develop @ f787f818` 已合入 `B-20261126-wave1-tail` 全部 3 单、`T-20261127-s2-4-0-gc-spec`（`af98bc8b`）及 `T-20261127-s2-4-prep-cleanup`（`827ffb44`），与 `prep-cleanup` 的冲突风险已解除。

以下三项已于 2026-11-27 按推荐选项拍板落定：

1. **切片 A（编排器清障）执行方式**：**已拍板 `A-split`**
   - 拆为两单：**A-fast**（提示词与 SOP 修订 4 项：副本保留 `docs/`、注入号段、解冲突提示、SOP 分层与铁律 5 刹车，走手动小单约 20～30m 立刻落地）+ **A-gate**（主控 fuzz `baseDir` 自动重放，立正式任务 ID、写任务日志并走独立验收，约 45～60m）。
   - （备选 `A-all-formal` 未采用。）
2. **切片 B（编译器与 `jrt` 加固）拆分方式**：**已拍板 `B-3step`**
   - 拆为三张清晰串行单：**B1**（`D304` 带轻量设计卡 + `D305` 扩展 `prep-cleanup` 矩阵 + `D306` 丢弃位标志下传）→ **B2a**（`eq()`/`binop()` 收紧 + E28 `SH/` 矩阵 + 严格 `jrt` 全仓扫雷，排在 A-gate 之后）→ **B2b**（槽位与返回动态族标签，须完整第 0 步结构设计卡）。
   - （备选 `B-2step-defer-b2b` 未采用。）
3. **与 Wave 2（`S2.4` GC）的相对顺序**：**已拍板 `顺序 1`**
   - 立刻落地 **A-fast** → 推进 **A-gate** 与 **B1**（`tools/orchestrator/` 与 `compiler/` 零文件重叠，可顺序或轻并行）→ 跑 **B2a** 完成严格 `jrt` 扫雷与 `SH/` 矩阵 → 接续 **B2b** / `S2.4` GC 实施。
   - （备选 `顺序 2` 未采用。）

---

## 附录 A：评审意见（2026-11-27，claude-code）

> **评审结论**：复盘证据准确，三切片方向正确；但 **A-1 治标、D306“1 行修复”大概率不完整、B2 工作量严重低估、与 `s2-4-prep-cleanup` 的触点重叠被低估**，建议按本附录修订后再拍板 §3。正文未改动，以下意见待计划作者采纳或驳回后再并入正文。
> 文中行号均为 2026-11-27 `develop`（`580e16bc`）上的实测行号，正文修订时建议改用“文件 + 函数名”引用，避免行号漂移。

### A.1 已核实属实的部分

- `compiler/runtime/jrt.ts` `eq()`（L3195）与 `binop()`（L3063 起）确实把 `Int` 与 JS `number` 静默混算 / 混比，描述与代码一致。
- `compiler/src/verify/decl_check/check.ts` `checkShellRules`：L1869 的 `catch` 分支有 `where !== "表达式语句"`，L1812 的 `if` / `match` 分支没有；git 历史显示前者由 `5da4e6c5`（Q4 返工轮）加入，“补 catch 漏 if/match”成立。
- `tools/orchestrator/prompts.ts` L70（`acceptWorktreeNote`）确实写“只排除 docs/、.git 与 node_modules 软链”；E32 读 `docs/tests/2026-11-06_conversion_grid_v2.py`，ENOENT 根因成立。
- `D304` / `D305` / `D306` 台账卡片、G-41 决策单 Q2 与 §1 描述一致。

### A.2 必须修改

**A.2.1 切片 A 第 1 项“回退 `reworkCount`”是症状补丁，且会失真**

- `reworkCount` 不只用于额度判定：`plan.md` / `runs/*.md` / 飞书通知里的“返工 N 次”、`store.ts` 从流水重建状态（`parseRunSummary` → `ts.reworkCount`）、`state_machine.ts` 写“复核结论 / 验收结论”的分支（`t.reworkCount > 0`）都读它。事后减回去等于改写已发生的轮次，违背铁律 7（只报实测）。
- 真正的成本是白跑的那一整轮实施，不是计数。现行 `doAccepting` 在主控 fuzz 报健全性缺陷且未达自动额度时直接 `handleRework`（`state_machine.ts` 约 L1568–L1571），没有基线对照；而 `computeAcceptanceFacts` 已导出 `baseDir`，验收提示词（`prompts.ts` L201）也已有“基线既有缺陷不计入 soundness_defects”的口径——缺口只在主控 fuzz 这条自动路径上。
- **建议改为治本**：主控 fuzz 报出缺陷后，先把缺陷程序在 `baseDir` 上自动重放；基线同样复现的不进返工，直接走“登记台账”的轻量决策单（或自动登记 + `unexpected_notes`）；只有本单新引入的缺陷才退回实施。若仍需单独计数，新增 `baselineTriageRounds` 字段并在 `decideAutoRework` 中扣除，`reworkCount` 保持真实。

**A.2.2 `D306`“1 行修复”大概率修不全，重复了本计划批评的窄补丁模式**

- 整个 `decl_check` 只有 `check.ts` L2339（表达式语句入口）传 `"表达式语句"`；壳的各臂经 `check.ts` L765 进入 `checkShellRules` 时不带 `where`。
- 因此嵌套丢弃位——如整句 `if c { if d { fi() } else { fb() } } else {}`——里层壳的 `where` 为 `undefined`，按正文改法里层仍会误报 `E0345`。**此条为读代码推断，未实测**，实施第一步应先用探针确认。
- **建议**：把“值被丢弃”做成沿块尾 / 各臂向下传递的标志（与 `commitDiscardedTy` 同一口径），不再比较 `where` 字符串；切片 B 第 4 项的 SH 矩阵增加“嵌套丢弃位”一列；`D306` 不再标“1 行修复”。

**A.2.3 与 `B-20261127-s2-4-prep-cleanup` 的触点重叠被低估**

- `prep-cleanup` 改的是 `gen.ts`（`D289` / `D291` 被调者代码生成）与 `decl_check`（实例化后复查），并不改 `jrt.ts`；正文 §3 第 3 项“仅 `jrt.ts` 需串行”的判断不准。
- `D305`（`a[0]()`、`mk()()` 跳过 `E0346`）与 `D291`（`mk(k)()` 泄漏）是**同一组被调表达式形态**的检查器侧与代码生成侧；`prep-cleanup` 交接单 §3 第 4 项已要求做“被调形态 × 调用形态”矩阵。
- **建议**：`D305` 并入 `prep-cleanup` 的 §3（矩阵加一列静态诊断），或明确 B1 排在它合入之后；B2 第 0 步可能触及 `gen.ts`，同样与 `prep-cleanup` 串行。

**A.2.4 B2 工作量严重低估，且自带“新地雷”风险**

- `jrt` 的 `decl(name, value, owned, site)`（`jrt.ts` L1424）不带类型信息；“槽位写入与函数返回边界动态族校验”需要 `gen.ts` 在每个声明 / 赋值 / 返回处发射类型标签，泛型擦除位置还要单独处理，不是 75 分钟能完成的量。
- 收紧后，基线里潜伏的 `Int` / `number` 错位会在此后**每一批**的随机 fuzz 中以“类型缺陷”爆出，恰好制造本计划要消灭的假返工。
- **建议**：
  - B2 拆成 **B2a**（`eq` / `binop` 收紧，小单）与 **B2b**（槽位与返回类型标签，须结构设计卡）；
  - 准出条件补充：严格 `jrt` 下全量跑 corpus、`library/`、`benchmarks/`，并做多种子 fuzz 扫雷，扫出项先全部登记台账；
  - B2 排在 A.2.1 的“基线自动重放”落地之后。

### A.3 建议修改

1. **切片 A 第 5 项放错层级，且弱化了铁律 5。**“四壳 × 三位置 × 双来源”是类型推导领域细则，按 AGENTS.md 应写进 `docs/rules/implementation_sop.md` §4.1 或 `compiler_architecture_guide.md`，提示词只做引用。铁律 5 要求“同类问题连续两轮复发，写结构方案，等用户确认”，正文写的是“写完真值表再动手”，少了等用户确认；应改为写表后发 `NEED_HUMAN`。
2. **A1“手动小单直接提交 develop”与铁律 6 / 10 有张力。** 第 1、3 项改状态机语义，不是“零风险”；先例 `T-20261126-orch-acceptance-self-commit` 有交接单并走了独立验收。建议拆开：提示词类（第 2、4 项）走手动小单；状态机类（第 1、3 项）立任务 ID、写任务日志并走独立验收。
3. **切片 A 第 3 项有更便宜的做法。** `allocateFuzzSeed` 在登记表不存在时本就会新建；摩擦只在实施方自算号段。直接把 `batchSeedRange(batchId)` 的号段注入实施提示词即可，无需改 `PREPARE` 状态与提交。
4. **B1 不宜整单跳过第 0 步。** `D304` 台账修法写的是“只借用不析构，**或**引用计数”，本身是设计选择，且涉及 P-35 `active_reads` / `KR` 登记的释放时机，并非“100% 明确”。建议 `D304` 至少带一张轻量设计卡；`D305` / `D306` 可跳过第 0 步。

### A.4 小问题

1. **数字与流水不符（铁律 7）。** `runs/T-20261126-g41-literal-natural-type.md` 记总耗时 3h40m、claude 消耗 $17.19；正文写 3h30m / $15.73（疑为收尾前快照）。请改用最终数并注明口径（验收消耗还是总消耗）。
2. **“`D298` 与此同源”过强。** `D298` 是类型集逐候选方法签名判定，机制不同，宜改为“同属推导引擎重构范围”。
3. **代码链接带行号**（`#L3195`、`#L1812` 等），改动后即失效，建议改用文件 + 函数名。
4. **切片 C 应写明两点**：定位为“不改语义的重构”，语义以 G-41 落地后的 core/01 §1.1 为准；准入条件为切片 B 的 SH 矩阵全绿，作为回归基准。（附带：`MEMORY.md` §3.6 仍写“字面量……不设默认类型”，G-41 后已过时，不属本计划，但宜顺手更正。）

### A.5 对 §3 拍板项的建议

| 拍板项 | 正文推荐 | 评审建议 |
| :--- | :--- | :--- |
| 1. 切片 A 执行方式 | A1 手动小单 | 不二选一：提示词类（第 2、4 项）手动小单；状态机类（第 1、3 项）立单走独立验收，第 1 项按 A.2.1 改为基线自动重放 |
| 2. 切片 B 拆分 | B-split（B1 + B2） | 改为：B1 = `D304`（带轻量设计卡）+ `D306`（改为丢弃位标志传递）；`D305` 并入 `prep-cleanup`；B2 再拆 B2a / B2b |
| 3. 与 Wave 2 的顺序 | 顺序 1（并行） | 倾向顺序 2：`D305` / `D291` 重叠、B2 碰 `gen.ts`，在 `prep-cleanup` 合入前并行的冲突面比正文估计的大 |

---

## 附录 B：评审意见采纳与实测核验记录（2026-11-27）

| 评审条目 | 处置 | 修订要点 / 实测依据 |
| :--- | :---: | :--- |
| **A.2.1** 主控 fuzz 回退 `reworkCount` 治标 | **全盘采纳** | 删除“回退 `reworkCount`”；改为在 `gates.ts` / `state_machine.ts` 中对主控 fuzz 缺陷先在 `baseDir` 自动重放，基线复现项不进 `IMPLEMENTING` 且不自增 `reworkCount`，`reworkCount` 严守铁律 7 |
| **A.2.2** `D306` 嵌套丢弃位漏修推断 | **实测证实并全盘采纳** | 在 `develop @ f787f818` 实跑 `if c { if d { fi() } else { fb() } } else {}`，内层 `if` 确报 `E0345`；B1 改为沿块尾与各臂向下传递丢弃位布尔标志，B2a `SH/` 矩阵新增“嵌套丢弃位”列，移除“1 行修复”表述 |
| **A.2.3** 与 `prep-cleanup` 触点重叠 | **采纳分析，按最新 git 现状调整落位** | 核实 `T-20261127-s2-4-prep-cleanup`（`827ffb44`）**已合入 `develop @ f787f818`**，因此 `D305` 无法再并入 `prep-cleanup`，留在 B1 并直接扩展其已合入的“被调形态 × 调用形态”矩阵（新增静态 `E0346` 列）；原并行冲突已解除 |
| **A.2.4** B2 工作量低估与新地雷风险 | **全盘采纳** | B2 拆为 **B2a**（`eq()`/`binop()` 收紧 + `SH/` 矩阵，强制全仓与多种子 fuzz 扫雷并排在 A-gate 之后）与 **B2b**（槽位/返回动态族标签，须完整第 0 步设计卡） |
| **A.3.1** 切片 A 第 5 项分层与铁律 5 | **全盘采纳** | 领域核查清单移入 `docs/rules/implementation_sop.md` §4.1，`prompts.ts` 仅引用；连环补丁刹车加强为“写表 + 返回 `NEED_HUMAN` 等用户确认” |
| **A.3.2** 切片 A 提示词与状态机拆单 | **全盘采纳** | 拆为 **A-fast**（提示词与 SOP 手动小单）+ **A-gate**（状态机逻辑正式立单走独立验收） |
| **A.3.3** `fuzz_seeds.json` 更便宜做法 | **全盘采纳** | 不改 `PREPARE` 与空表提交，改为在 `promptStep0Impl()` / `promptImplementing()` 中直接注入 `batchSeedRange(batchId)` 号段 |
| **A.3.4** B1 `D304` 补轻量设计卡 | **全盘采纳** | B1 不再整单跳过第 0 步，`D304` 增补轻量第 0 步设计卡（明确定型“借用 vs 引用计数”及 `active_reads`/`KR` 释放时机） |
| **A.4.1** 实测数字与口径 | **全盘采纳** | 全面按 `runs/*.md` 终态实测更新（G-41：`3h40m / claude $17.19 · agy 3.26M` 等）并注明口径 |
| **A.4.2** `D298` 表述过强 | **全盘采纳** | 改为“机制不同，同属推导引擎重构范围” |
| **A.4.3** 代码行号链接 | **全盘采纳** | 正文所有 `#Lxxxx` 链接统一替换为“文件 + 函数名”引用 |
| **A.4.4** 切片 C 语义基线与准入 | **全盘采纳** | 明确为不改语义的重构（以 `G-41` 后 `core/01 §1.1` 为准）、准入条件为 B2a `SH/` 矩阵全绿，并附记 `MEMORY.md` §3.6 过时表述待另行刷新 |
| **A.5** §3 拍板项调整 | **全盘采纳并同步现状** | 结合 A.2–A.4 与 `prep-cleanup` 已合入现状重写 §3 三项拍板选项 |

---

## 附录 C：交接单起草记录（2026-11-27，claude-code）

> 起草时用户追加两项裁定（2026-11-27）：**`D299` 并入 B1**（与 `D305` 同在 `call_sig.ts` 函数值调用检查入口，台账原注“高优单开”）；**B2b 交接单等 B2a 合入后再起草**（B2b 设计依赖 B2a 扫雷结果，交接单写好后不能改）。`D300`（元组分量闭包调用误报 `E0339`）不并入。

| 子切片 | 任务 ID | 执行方式 | 交接单 | 开工条件 |
| :--- | :--- | :--- | :--- | :--- |
| A-fast | `T-20261127-orch-prompt-friction` | 手动单（不走编排），轻量独立验收 | [交接单](../../handoff/T-20261127-orch-prompt-friction.md) | 现在 |
| A-gate | `T-20261127-orch-fuzz-baseline-replay` | 手动单（不走编排），独立验收；合入后重启编排器 | [交接单](../../handoff/T-20261127-orch-fuzz-baseline-replay.md) | A-fast 合入（同改 `prompts.ts`） |
| B1 | `T-20261127-wave1-tail-mines`（`D304` + `D305` + `D299` + `D306`） | 编排批次 [`B-20261127-wave1-tail-mines`](../../orchestrator/batches/B-20261127-wave1-tail-mines/plan.md)，带第 0 步 | [交接单](../../handoff/T-20261127-wave1-tail-mines.md) | 现在（与 A-gate 零文件重叠） |
| B2a | `T-20261127-jrt-strict-eq-binop` | 编排批次 [`B-20261127-jrt-strict`](../../orchestrator/batches/B-20261127-jrt-strict/plan.md)，带第 0 步 | [交接单](../../handoff/T-20261127-jrt-strict-eq-binop.md) | A-gate 合入并重启编排器 + B1 合入 |
| B2b | `T-20261128-jrt-slot-family-tags`（同批关 `D307`） | 编排批次 [`B-20261128-jrt-slot-family`](../../orchestrator/batches/B-20261128-jrt-slot-family/plan.md)，带完整第 0 步 | [交接单](../../handoff/T-20261128-jrt-slot-family-tags.md)（2026-11-28 起草） | B2a 合入（已满足） |

- 两个编排批次的 `batch.json` 与 `plan.md` 已通过 `node tools/orchestrator.ts validate`。
- 台账 `D299` / `D304` / `D305` / `D306` 总览排期改为“已排单：B1”，卡片状态轨迹已追加排单记录；`todo.md` §2 已登记本组待办。
