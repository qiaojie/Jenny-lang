# T-20261202-fuzz-gc-fault-ops：`fuzz` 增 `gc` 与故障注入算子（结构方案）

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收（按用户 2026-12-03 拍板选项 A + `T19` 门控收口交付第一单 `compiler/` 部分；待 `D352`～`D358` 修复合入 `develop` 后退役 `T19` 并随第二小单 `gates.ts` 开闸固定种子 `--gc-fault` 回归项）
- **来源：** [交接单](../../handoff/T-20261202-fuzz-gc-fault-ops.md)、[Wave 2 出口核对报告](../../tests/2026-12-02_wave2_exit_check.md) §9.2 第 5 条、用户 2026-12-02 拍板（`bbe7ec05`）
- **分支和起点：** `T-20261202-fuzz-gc-fault-ops`，worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261202-fuzz-gc-fault-ops`，起点 `develop` @ `3b0c1b13`（已含前置依赖 `T-20261202-orch-wave2-friction` `3dc45b29` 与 `T-20261202-orch-rate-limit-wait` `e93bedb1`）
- **结构设计卡：** 本文件 §1～§9（铁律 5 触发，评审与用户确认通过前不编码）

---

## 1. 基准现状与实测断言（`HEAD` `3b0c1b13`）

### 1.1 `compiler/tools/fuzz.ts` 现状勘正（精确行号）

| 位置 | 现状事实 | 说明 |
| :--- | :--- | :--- |
| [`compiler/tools/fuzz.ts:379`](../../../compiler/tools/fuzz.ts#L379) | `LEGACY_OPS = 16` | `--legacy-ops` 仅截取前 16 个旧算子（`:433–615`） |
| [`compiler/tools/fuzz.ts:616–1139`](../../../compiler/tools/fuzz.ts#L616-L1139) | 默认 `ops` 实为 **45 个算子**（16 旧 + 4 `S2.1b-5` 结构 + 10 `S2.2-4` 句柄/围栏 + 10 `S2.3-3` Arena + 5 `P-29` 元组） | 交接单背景口述“16 + 4”系早期表述，本设计卡按 `3b0c1b13` 实测勘正；**0 个 `gc` 算子、0 个故障注入算子** |
| [`compiler/tools/fuzz.ts:1175–1225`](../../../compiler/tools/fuzz.ts#L1175-L1225) | `evaluate(u, gcAuditMode?)` 调 `checkerVerdict(u)` 与 `load(..., gcAuditMode)`，无 `gcPolicy` / `strictGcCycles` 透传；`load()` 的 `catch`（`:1197`）吞掉所有异常记 `skip`，但 `drive()` / `runOne()` 未捕获未归类内部异常会直接崩溃整个进程 | 见防线 `FC-2`、`FC-7` |
| [`compiler/tools/fuzz.ts:1289–1314`](../../../compiler/tools/fuzz.ts#L1289-L1314) | 种子池来自 `specCorpus()` + `corpus35()` + `seed10()`，剥离 `lib/`、路径依赖与异茎多模块目录 | 仅支持 `--arena-only` 过滤，无 `gc` / 故障种子扩充或 `--ops` 筛选 |
| [`compiler/tools/regress.ts:149`](../../../compiler/tools/regress.ts#L149) | `E24` 固定跑 `tools/fuzz.ts --n 1000 --seed 1 --show 0` | 默认档与 `--legacy-ops` 必须 0 改动（`FC-6`） |

### 1.2 现有语料与 Wave 2 已验收探针的 `gc` / `drop` 种子实测（`3b0c1b13`）

在 `3b0c1b13` 上按 `fuzz.ts:1291–1314` 同一过滤条件实测：

| 种子来源 | 可解析 `.jn` 总数 | 含 `gc` 全部 / `accepted` | 含 `gc(weak)`/`weak()` `accepted` | 含 `gc` 结构体字段 `accepted` | 含 `gc`+`handle(own)` `accepted` | 含 `fn drop` 全部 / `accepted`（含拥有/容器） | 含 `Vec`/`heap`/`String`/`handle(own)`/`BumpArena` `accepted` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 现有默认种子池（`spec_corpus` + `35 号` + `seed_10`） | 2,493 | 134 / **39**（1.6%） | 15 | 34 | 6 | 52 / **19**（6） | 237 |
| 7 个已验收 Wave 2 探针目录（单文件 `.jn`，无多文件包依赖） | 79 | 60 / **59** | 4 | — | — | 34 / **34** | — |

7 个已验收 Wave 2 探针目录逐目录实测（在 `3b0c1b13` 上经现行 `checkerVerdict` + `load` + `drive` 全量实跑：**78 个 `accepted` 全部 0 内存违例、0 类型违例、0 审计缺陷、0 跳过**）：

- `docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/`：单文件 4（`accepted` 3，含 `gc` 3、`drop` 1）
- `docs/tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/`：单文件 6（`accepted` 6，含 `gc` 6）
- `docs/tests/2026-12-01_s2_6_2b_jrt_audit_probes/`：单文件 27（`accepted` 27，含 `gc` 11、`drop` 8）
- `docs/tests/2026-12-01_s2_6_3_gen_integration_probes/`：单文件 25（`accepted` 25，含 `gc` 24、`drop` 12）
- `docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/`：单文件 8（`accepted` 8，含 `gc` 7、`drop` 4）
- `docs/tests/2026-12-01_s2_7_2_domain_end_probes/`：单文件 5（`accepted` 5，含 `gc` 4、`drop` 5）
- `docs/tests/2026-12-02_d332_release_abort_probes/`：单文件 4（`accepted` 4，含 `gc` 4、`drop` 4）

**结论（补种子方案）：** 现有语料里被检查器接受的 `gc` 种子仅 39 个（占总种子 1.6%）、带 `fn drop` 仅 19 个，直接抽样命中率过低；而上述 7 个已独立验收的 Wave 2 探针目录（均为回归输入，见 `tools/orchestrator/gates.ts:138`）可直接提供 **+59 个 `accepted` `gc` 种子（39 → 98，+151%）与 +34 个 `accepted` `drop` 钩子种子（19 → 53，+179%）**，零手写无出处程序，且**只在选开档 `--ops=gc` / `--ops=fault` / `--gc-fault` 下加载**，不影响默认档与 `--legacy-ops`。

### 1.3 运行期故障路径与分流的三个结构性盲区（实测发现）

1. **`runOneInner` 可恢复故障拆除路径缺少泄漏与残留守卫校验（`compiler/src/backend/js/run.ts:326–342`）**：
   - 正常返回路径（`:358–387`）在 `endGcDomain()` 后依次核查 `fatalFault`、`firstFault`、`leakedGuards` / `residualAccessCount`、`strictGcCycles`、`isErrRes` 与 `rt.leaks(mark)`；
   - 可恢复故障路径（`:326–337`）在 `unwindForFaultTeardown` + `endGcDomain({ initialFault: afterStep1 })` 且 `rep.fatalFault === null` 时**直接 `return finish({ name, kind: "fault", ... })`**，未核查 `rep.leakedGuards` / `rep.residualAccessCount`，也未在 `rep.claimedFullCleanup === true`（[`compiler/runtime/jrt.ts:2558`](../../../compiler/runtime/jrt.ts#L2558)）时核查 `rt.leaks(mark)`。结果：即使故障拆除漏析构了容器元素或拥有值，也会被 `kind: "fault"` 掩盖而不报 `leak`。
2. **`unitOutcome` 未区分“预期注入故障”与“未验证”**（[`compiler/src/backend/js/corpus.ts:215–225`](../../../compiler/src/backend/js/corpus.ts#L215-L225)）：
   - 现行 `unitOutcome` 要求每个函数至少有一次 `kind === "pass"` 才判 `"clean"`，否则判 `"unverified"`；主动注入必触发故障后，所有输入均以预期故障干净退出，若不区分将 100% 落入 `acceptedUnverified`。
3. **`checkerVerdict` 与 `fuzz.ts` 缺少 `gcPolicy` / `strictGcCycles` 透传**：
   - `checkModule`（[`compiler/src/sema/check.ts:67–76`](../../../compiler/src/sema/check.ts#L67-L76)）已原生支持第 6 参 `gcOpts?: GcPolicyOptions`，`load` / `Runtime`（[`compiler/runtime/jrt.ts:908,920`](../../../compiler/runtime/jrt.ts#L908)）已原生支持 `gcPolicy` 与 `strictGcCycles`，但 `corpus.ts:105,153` 与 `fuzz.ts:1175,1195` 未透传。

---

## 2. 逐阶段核对下游消费方（消除平行实现与防漏路径）

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段流水线及顶层工具链，逐阶段核对本单触点与下游消费方（零平行表、零裸名索引、零重复分流逻辑）：

| 流水线阶段 / 消费模块 | 涉及文件与入口 | 本单改动 | 核对结论（无平行实现） |
| :--- | :--- | :--- | :--- |
| **1. 前端解析与门禁** | `fence_extractor.ts` / `rd_parser.ts` / `feature_gate.ts` / `ast_printer.ts` | **不改** | 全部新算子生成现行 Surface AST 节点，经 `ast_printer.ts` 打印并重解析；`AssignStmt` / `DropStmt` / `WhileStmt` / `IfExpr` / `BinaryExpr` / `IndexExpr` / `TypeRef` 均已有现成打印分支（`ast_printer.ts:68,77,120,307,327,473,475,501`） |
| **2. Core 去糖与名字解析** | `core/lower.ts` / `resolve/resolver.ts` | **不改** | 变异体均从源码文本重新走标准前端，不绕过去糖与解析 |
| **3. 类型、所有权与 GC 策略** | `sema/check.ts`（`checkModule` `:67`）、`verify/gc/gc_policy.ts` | **不改** | `checkModule` 已接受 `gcOpts?: GcPolicyOptions`；仅由 `corpus.ts:checkerVerdict` 透传可选参数，绝不另建策略解析副本 |
| **4a. 参考后端运行与分流** | `backend/js/run.ts`（`runOneInner` `:272`）、`backend/js/corpus.ts`（`checkerVerdict` `:105`、`unitOutcome` `:215`、`classifyFuzzEval` `:363`） | **第一单最小根治** | ① `runOneInner` 故障路径唯一入口补 `leakedGuards` + `claimedFullCleanup` 下 `rt.leaks(mark)`；② `checkerVerdict` 透传可选 `gcOpts`；③ `unitOutcome` 增可选 `opts?: { acceptExpectedFaults?: boolean }`，无参调用行为 100% 不变 |
| **4b. `compiler/tools/` 其他消费方** | `ref_exec.ts`、`spec_corpus.ts`、`soundness_matrix.ts`、`zero_diff.ts` | **不改** | grep 全仓确认上述 4 工具均无参调用 `unitOutcome(outs)` 与 `checkerVerdict(u)`，向后完全兼容、0 行为漂移 |
| **4c. 差分模糊与回归门禁** | `compiler/tools/fuzz.ts`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md` | **第一单实施** | 新增 `--ops=<all\|legacy\|gc\|fault\|gc,fault>`（`--gc-fault` 为 `--ops=gc,fault` 别名），`E24` 基线不变；新增固定种子项 `E46` 跑 `--gc-fault`；算子与分流单测进 `compiler/tests/runtime/`（随 `E20` 或独立回归子项验证） |
| **5. 编排器主控与重放** | `tools/orchestrator/gates.ts`、`tools/orchestrator/fuzz_replay.ts`、`tools/tests/orchestrator_v1_test.ts` | **第二单（手动小单）** | 按 2026-12-02 用户拍板拆单：`defects.json` 保持 `schema: 1` 向后兼容，条目可选附加 `gcPolicy` / `strictGcCycles`；第二单让 `fuzz_replay.ts` 透传该字段，并在 `gates.ts` 触及 GC / 故障 / `compiler/runtime/` 时追加一档 `--gc-fault --n 1000` |

**AST 构造与浅拷贝触点 grep 核对（SOP §4.2 第 3 条）：** 本单**不修改**任何 `Surface AST` 或 `Core AST` 节点定义，也不新增 AST 语义字段；`fuzz.ts` 内部克隆与构造 AST 仅作用于变异体副本，打印后立即经 `parseSource` 重新生成干净 AST，不存在节点浅拷贝丢键风险。

---

## 3. 详细算子设计（逐条对照现行规范核定可生成性）

### 3.1 CLI 开关与种子池路由

- **参数规格：**
  - `--ops=<spec>`（亦支持 `--ops <spec>`），合法取值为 `all`（默认，保持现行 45 个算子不变）、`legacy`（等价 `--legacy-ops`）、以及由 `gc`、`fault` 组成的逗号去重组合（`gc`、`fault`、`gc,fault`）；
  - `--gc-fault`：等价于 `--ops=gc,fault`（与用户 2026-12-02 拍板名称完全一致）；
  - `--legacy-ops` 与显式 `--ops` / `--gc-fault` 同时出现，或未知 `--ops` 值 → 报错并退出码 `2`（`FC-1`）。
- **种子池策略：**
  - 默认档与 `--legacy-ops`：种子池、算子列表、RNG 消费顺序 **100% 保持原样**（`E24` 零变化）。
  - `--ops=gc` / `--ops=fault` / `--gc-fault` 选开档：
    1. 从既有语料（`spec_corpus` + `35 号` + `seed_10`）筛出相关种子（含 `gc` 语法、或含 `fn drop`、或含拥有/容器绑定 `Vec`/`heap`/`String`/`handle(own)`/`BumpArena`/`T ! E`；默认仅取 `accepted` 种子或按 **Q1 裁定**）；
    2. 追加只读白名单 `WAVE2_GC_FAULT_PROBE_DIRS`（§1.2 的 7 个已验收目录）中全部可解析单文件 `.jn`（78 个 `accepted` 种子）；
    3. 按所选算子族聚焦抽样，避免 95% 尝试浪费在无关种子上导致高跳过率。

### 3.2 `gc` 算子族（7 个 AST 算子 + 1 个策略评估维度）

所有 `gc` 算子均复用 `visibleBindings(s, b, upto)` 按可见类型精确选点，全部遵守 `afterTerminator(st, at)`（R5b），并在 `GC_RULE_CODES` 中登记预期规则码，输出逐算子统计与拒绝码分布（复用现有 `handleStat` 同款表格机制）。

| # | 算子名 | 规范依据 | 可生成形态（严格合规，不臆造写法） | 针对缺陷/风险 | 规则码（`GC_RULE_CODES`） |
| :-: | :--- | :--- | :--- | :--- | :--- |
| G1 | `gc 字段重赋值（改边/置空）` | `next/03 §2.2, §4.2, §8.6` | 对可见 `gc S` 绑定 `x` 且 `struct S` 含 `gc T` / `gc? T` 字段 `f`，在块内（50% 包在 `if true { ... }` 或既有循环体内）插入 `x.f = y`（`y` 取同型可见 `gc` 绑定，或当 `f` 为 `gc?` 时 40% 赋 `null`） | `rc` 增减、`gcOverwriteInPlace`、成环/拆边、`P-04` 查环 | `E0106, E0201, E0202, E0345` |
| G2 | `借用期间写 gc 字段（KA/KB）` | `next/03 §8.6 第 1/2/8 条` | 找到经 `gc` 路径的方法调用/借用绑定/窄化块，在其前建别名 `val __ga: gc S = g` 并在区间内插 `__ga.f = y` 或 `__ga.opt_f.take()`（仅对 `gc?`/`heap?` 字段插 `.take()`） | KA/KB 写检查点、`RUNTIME_BORROW_VIOLATION`、守卫未释放 | `E0106, E0202, E0211, E0345` |
| G3 | `gc 弱引用生命周期序列` | `next/03 §5.1, §5.2` | 对可见非空非擦除 `gc T` 绑定 `g`（排除 `gc?` / `gc dyn` / `gc fn`），插入 `val __gw: gc(weak) T = g.weak()` → `val __gu1: gc? T = __gw.upgrade()` →（50% `drop g` 或重赋 `g`）→ `val __gu2: gc? T = __gw.upgrade()` + `val __ga: bool = __gw.is_alive()` / `__gw == null` | `JnGcWeakTable` ABA 代际号、C15 观测规范化、弱项随 `rc==0` 立即失效 | `E0201, E0202, E0211, E0221, E0304, E0353` |
| G4 | `gc 无名临时 own 移交` | `next/03 §3.1 W2-4` | 对可见单参或首参接收 `gc T`（或含 `gc` 字段结构体）的调用 `f(g)` / `f(own g)`，在有同类 `new gc T { ... }` 构造表达或 `StructLit` 时，替换为无名临时直传 `f(own new gc T { ... })` / `f(new gc T { ... })`，并在被调方或紧随语句后插一次无害 `gc` 分配安全点 | **精准覆盖 `S2.6-3` 缺陷 A**（`temp_arg` / `stack_temp` 移交前未清槽 → `GC_AUDIT_DANGLING_ROOT`） | `E0201, E0211, E0345` |
| G5 | `gc 混合容器批量拆除` | `next/03 §3.2, §4.2` | 对可见 `Vec<Elem>`（`Elem` 含 `gc` 或当前文件含 `gc`）在块内插入 `v.truncate(0)` / `v.clear()` / `drop v`（含 `gc` 对象字段上的 `g.xs.truncate(0)`） | **精准覆盖 `S2.6-3` 缺陷 B**（`dropDetachedCells` 缺瞬态镜像根 → `GC_AUDIT_MISSED_ROOT`） | `E0106, E0201, E0202, E0211` |
| G6 | `gc 静态安全边界探针` | `next/03 §8.1, §9 第 5 条` | 对可见 `gc S` 字段插 `val __ge = own g.f`（探 `E0208`）或对 `Vec`/`String` 字段插 `.as_slice()` / `.as_str()`（探 `E0215`），或插 `drop w`（`w: gc(weak)`，探 `E0221`） | 防止静态防线回归漏进运行期造成 Double-Free 或悬垂视图 | `E0208, E0215, E0221` |
| G7 | `gc 强环 / 跨界边构造` | `next/03 §6.4, §12, §13.3` | 对含自递归 `gc? T` 字段或双类型互指 `gc?` 字段的 `struct`，在两同型绑定 `a`/`b` 间插入成环赋值 `a.next = b; b.next = a`（或单绑定 `a.next = a`） | 后备追踪 `gcCollectCycles` 两遍清扫、`W0308` 强环图、`rc_only` 第 5 步拆边 | `E0106, E0202, E0345, W0308` |

**校准交接单第 4 候选条（`rc_only` 策略维度，非语法算子）：**
- 核对现行规范 [`next/03 §13.1–§13.2`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md#L697-L711) 与 [`compiler/src/verify/gc/gc_policy.ts`](../../../compiler/src/verify/gc/gc_policy.ts)：Jenny **不存在**块级或函数级 `rc_only` 域语法（铁律 1 严禁臆造）；`rc_only` 是包/目标级构建策略（`--gc-policy=rc_only` + `--strict-gc-cycles`）。
- 因此在 `--ops=gc` / `--gc-fault` 下，对含 `gc` 语法的变异体按确定性比例（**30%**，由同一 `rng` 决定）启用 **`rc_only` 策略评估**（向 `checkerVerdict` 传 `{ gcPolicy: "rc_only" }`、向 `load` 传 `{ gcPolicy: "rc_only", strictGcCycles: true }`），其余 70% 走默认 `"cyclic"`；同时记录 `rc_only` 命中 `GC_CYCLE_LEAK_DETECTED` 次数（预期环检出，不计为健全性缺陷，但拆边后若触发 `leak`/`violation`/`GC_AUDIT_*` 则立判缺陷）。

### 3.3 故障注入算子族（5 个 AST 算子）

**规范核查：** 现行规范 [`core/04 §7.5`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md#L478-L495)、[`next/08 §4`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md#L225-L250) 与 `library/builtin/*.jni` 中**不存在**显式 `panic(...)` 函数或关键字。合法的运行期可恢复故障触发片段（均为现行 MVP/vNext 语法，通过 `jenny check` 零诊断）如下，通过 `makeFaultStmts(rng, span)` 统一构造：
1. `DIVIDE_BY_ZERO`：`var __fzN: i64 = 0; val __frN: i64 = 1 / __fzN`
2. `INDEX_OUT_OF_BOUNDS`：`val __faN: [1]i64 = [0]; val __fiN: isize = 5; val __frN: i64 = __faN[__fiN]`
3. `INTEGER_OVERFLOW`：`var __fmN: i64 = 9223372036854775807; val __frN: i64 = __fmN + 1`
4. `BAD_LENGTH`：`val __fvN: Vec<i64> = Vec.with_capacity(-1)`

| # | 算子名 | 规范依据 | 可生成形态 | 针对缺陷/风险 |
| :-: | :--- | :--- | :--- | :--- |
| F1 | `拥有值存活点注入故障` | `core/04 §7.6` | 在可见绑定含拥有值/容器（`Vec`/`heap`/`String`/`handle(own)`/`BumpArena`/`gc`/含 `drop` 的结构体）的语句后（遵守 R5b）插入 `makeFaultStmts`（30% 包在 `if true { ... }`） | 退栈展开 + 容器/拥有值拆除泄漏、UAF、双释放、`GC_AUDIT_*` |
| F2 | `析构钩子内注入故障` | `core/04 §7.6`（17/D-3） | 在已有 `impl X { fn drop(own self) -> void { ... } }` 体内（遵守 R5b）插入 `makeFaultStmts`；若文件含 `gc` 结构体且钩子无影子帧，50% 在故障前插一条局部 `val __ftN: gc S = new gc S { ... }`（或仅当有现成无参可构造 `gc` 绑定/复用已有 `new gc` 表达式克隆） | **精准覆盖 `S2.6-3` 缺陷 C**（带影子帧钩子尾声故障触发 `gcShadowPop` LIFO 内部断言）及字段第 2 阶段析构完整性 |
| F3 | `级联/二次故障注入` | `core/04 §7.6 C-45`、`D332` | 当文件已有带 `drop` 钩子的类型（或已有至少一个钩子含故障）时，给另一带 `drop` 的类型（或在同一宿主块内多构造一个同型带故障钩子值）注入第二次故障 | `FAULT_DURING_TEARDOWN` 升格路径不崩溃、不 UAF、不触发内部断言 |
| F4 | `容器修改点前故障注入` | `core/04 §7.6 C-01`、`S2.7-1` | 在含 `Vec`/`String`/`heap` 操作（`.push`/`.clear`/`.truncate`/字段覆写）的语句之后或之前插入故障，或在循环体内第 1 轮插入故障 | 覆写与容器元素拆除完整性公理（宿主不半破坏） |
| F5 | `Result(T ! E) 移交/复制与故障混合` | `core/04 §1–§4`、`D329` | 对类型标注为 `TypeResult`（`T ! E`）的可见绑定插入 `val __rcN: T ! E = r`（或 `own r`）并在其后使用或注入故障 | **精准覆盖 `D329`**（`Result` 包装对象在 `jrt.ts` 浅拷贝/移交导致 `READ_MOVED`/`DOUBLE_DROP`） |

---

## 4. 故障路径判定口径与 `unitOutcome` 区分规则

### 4.1 `runOneInner` 故障路径泄漏检查（`compiler/src/backend/js/run.ts:326–342`）

```text
可恢复 Fault
  → unwindForFaultTeardown(...)
    ├─ 若升格致命故障（JN_GC_FATAL_FAULT_CODES）→ closeGcDomain() → return { kind: "fault", fault: afterStep1.fault }（不判 leak，符合 core/04 §7.2）
    └─ 否则 → rep = endGcDomain({ initialFault: afterStep1 })
        ├─ 若 rep.fatalFault !== null → return { kind: "fault", fault: rep.fatalFault.fault }（致命终止，不判 leak）
        ├─ 若 rep.leakedGuards.length > 0 || rep.residualAccessCount > 0 → return { kind: "leak", detail: "故障拆除后残留未释放 gc 隐式守卫..." }（入 isBad！）
        ├─ 若 rep.claimedFullCleanup && rt.leaks(mark).length > 0 → return { kind: "leak", detail: ... }（入 isBad！）
        └─ 否则 → return { kind: "fault", detail: afterStep1.message, fault: afterStep1.fault }（故障拆除干净）
```

> 说明：`rep.claimedFullCleanup`（`jrt.ts:2558`）在“防御分支保留句柄表闭包（`HANDLE_DESTROY_WITH_LIVE_GUARD`）”或“`rc_only` Release 跳过清扫”时为 `false`，天然避免误报合法保留资源；在故障拆除期间抛出的任何 `Violation`（含 `UAF` / `DOUBLE_DROP` / `GC_AUDIT_*`）或 `TypeConfusion` 均被外层 `catch (teardownErr)` 经 `classifyException` 归入 `violation` / `illtyped`，由 `isGcAuditViolation` / `isBad` 拦截。

### 4.2 `unitOutcome` 区分规则（`compiler/src/backend/js/corpus.ts:215–225`）

- 导出预期故障白名单常量 `EXPECTED_INJECTED_FAULTS = new Set(["DIVIDE_BY_ZERO", "INDEX_OUT_OF_BOUNDS", "INTEGER_OVERFLOW", "BAD_LENGTH", "CONTRACT_VIOLATION", "FAULT_DURING_TEARDOWN", "RUNTIME_BORROW_VIOLATION"])`；
- `unitOutcome(outcomes, opts?: { acceptExpectedFaults?: boolean })`：
  1. 优先顺序不变：`isBad` → `"bad"`；`illtyped` → `"illtyped"`；空集或 `viaExtern` → `"unverified"`；
  2. 单函数完成判定：默认（`opts?.acceptExpectedFaults !== true`）仍要求 `o.kind === "pass"`（100% 保持既有语义）；
  3. 当 `opts?.acceptExpectedFaults === true` 时，`o.kind === "pass" || (o.kind === "fault" && o.fault !== undefined && EXPECTED_INJECTED_FAULTS.has(o.fault))` 视为该函数已验证完成 → 全部函数完成则返回 `"clean"`；
- `fuzz.ts` 仅对**被检查器接受（`verdict === "accepted"`）且由故障/借用冲突算子生成的变异体**传 `{ acceptExpectedFaults: true }`；对**被检查器拒绝（`verdict === "rejected"`）**的变异体**永不传此选项**（防止因提前故障未触达违例点而误算入疑似误拒率 `memRejectedClean`）。
- `rc_only` + `strictGcCycles` 模式下 `run.ts:375` 产出的 `kind: "fail", detail: "GC_CYCLE_LEAK_DETECTED: ..."` 记入单独统计项 `cycleLeaks`，不归 `bad`、不归 `auditDefect`、在 `accepted` 时视为已完成清理的 `"clean"`（前提是拆边后无 `leak`/`violation`/`GC_AUDIT_*`）。

---

## 5. 必做失败关闭防线清单（Fail-Closed Checklist）

实施自检（G4）须逐号回填 `文件:行号`；任何省略须先请示用户。

| 编号 | 防线名称 | 失败关闭行为 | 对应验证 |
| :-: | :--- | :--- | :--- |
| **FC-1** | CLI 参数严格校验 | 未知 `--ops` 值、缺少取值、或 `--legacy-ops` 与 `--ops`/`--gc-fault` 冲突 → 打印错误并以退出码 `2` 退出，绝不静默回退默认档 | CLI 单测 |
| **FC-2** | 运行时未捕获内部异常不吞为 `skip` | `evaluate()` 中 `drive()` / `runOne()` 抛出的未归类内部异常（如 `jrt 内部断言：gcShadowPop`）必须捕获为运行时内存缺陷（`kind: "violation"`, `detail: "[INTERNAL_ASSERT] ..."`）并置非零退出码；`load()` 中仅 `LowerUnsupportedError` 记 `skip`，其余异常同样暴露不静默跳过 | `S2.6-3` 缺陷 C 撤回变异 + 单测 |
| **FC-3** | R5b 不可达语句零引入 | 全部 12 个新增 AST 算子插入语句前一律先过 `afterTerminator(st, at)` 检查，`deadIntroduced` 恒为 `0` | 3000 变异体实测 + 算子单测 |
| **FC-4** | 可恢复故障拆除后置泄漏守卫 | `runOneInner` 故障拆除（`rep.fatalFault === null && rep.terminalPhase === "Done"`）后必须核查 `rep.leakedGuards` / `rep.residualAccessCount` 与 `rep.claimedFullCleanup ? rt.leaks(mark)`，有泄漏必返 `kind: "leak"` 进 `isBad` | 故障泄漏单测 + 撤回变异 |
| **FC-5** | `unitOutcome` 预期故障白名单与拒绝态隔离 | `acceptExpectedFaults` 仅放行白名单故障码且仅用于 `accepted` 变异体；`rejected` 变异体恒不放行；`isBad` / `illtyped` / `isGcAuditViolation` 永优先 | `corpus.ts` 单测（含反例） |
| **FC-6** | 默认档与 `--legacy-ops` 零回归 | 不带 `--ops`/`--gc-fault` 时与 `--legacy-ops` 下种子池、算子序列、RNG 消耗与 `E24` 输出数字 100% 不变 | `E24` 基线比对 + `--legacy-ops` 逐行对照 |
| **FC-7** | `rc_only` 缺陷清单与重放契约 | `defects.json` 中产自 `rc_only` 策略的缺陷条目必须带 `gcPolicy: "rc_only"` 与 `strictGcCycles: true`；`fuzz_replay.ts`（第二单）遇到不支持 `gcPolicy` 的旧树须失败关闭报 `error`，不误判 `not_reproduced` | 清单 schema 单测（第一单）+ 重放单测（第二单） |
| **FC-8** | 规范零臆造 | 算子不生成 `panic()`、块级 `rc_only`、`gc(weak)? T`（正例路径）等规范外写法，所有正例模板须通过 `jenny check` 零诊断验证 | 算子单测内置 `checkerVerdict` 校验 |

---

## 6. 验证计划与 Wave 2 历史缺陷撤回变异预判

### 6.1 撤回变异（在导出副本 / 历史基线提交上实测）

| 历史缺陷 | 历史基线提交 | 预期能否由新算子重现 | 触发机制与预期输出 / 不能重现的原因 |
| :--- | :--- | :-: | :--- |
| **`D329`**（`Result` 包装对象浅拷贝） | `a8ff6574~1`（`S2.6-2b` 首轮前） | **能** | 算子 F5（`Result` 复制/移交）+ 含 `T ! E`（结构体/`gc`/`heap` 载荷）种子 → 报 `READ_MOVED` / `DOUBLE_DROP` 内存健全性缺陷 |
| **`S2.6-3` 缺陷 A**（无名临时 `own` 移交后影子根不清） | `5e89e2e5` | **能** | 算子 G4 + Wave 2 种子 → 报 `GC_AUDIT_DANGLING_ROOT [STALE_SLOT_NOT_NULLED]` / `[STALE_COMPOSITE_NOT_CLEARED]` 审计缺陷 |
| **`S2.6-3` 缺陷 B**（`Vec` 批量脱离元素钩子分配漏根） | `5e89e2e5` | **能** | 算子 G5 + Wave 2 种子（如 `v6`/`v1`）→ 报 `GC_AUDIT_MISSED_ROOT` 审计缺陷 |
| **`S2.6-3` 缺陷 C**（带影子帧钩子尾声故障触发 `gcShadowPop` 断言） | `5e89e2e5` | **能** | 算子 F2 + Wave 2 种子 + `FC-2` 内部断言捕获 → 报 `[INTERNAL_ASSERT] gcShadowPop` 缺陷（不再静默崩溃或漏过） |
| **`D334`**（被拒程序 `mut`/只读形参非法 `own` 后复合根未摘） | `3b0c1b13`（当前仍开放） | **能** | 若种子池含被拒种子或算子改形参模态为只读/`mut` 后保留 `own` 移交 → 报 `GC_AUDIT_DANGLING_ROOT [STALE_COMPOSITE_NOT_CLEARED]`（见 §8 Q1） |
| **`D332`**（`gcRelease` 级联二次故障后继续排空 `destroyQueue`） | `6700dfc2~1` | **不能直接由差分重现（边界明示）** | `D332` 的症状是“违背二次故障立即中止契约、多跑了后续钩子的副作用”，不会触发 `UAF`/`LEAK`/`GC_AUDIT_*` 或 `TypeConfusion`，无行为观测预言机时差分口径判为干净；算子 F3 的职责是保证级联二次故障路径不引发新的内存违例、泄漏或内部断言崩溃 |

### 6.2 假阳性与性能实测计划（实施后回填实测值）

- **假阳性核实**：在 `develop` 上用 `--gc-fault --n 3000` 跑 **3 个新种子**（如 `202612031`、`202612032`、`202612033`），逐算子检查变异体 / 接受 / 拒绝 / 跳过与规则码占比；全部健全性缺陷与审计缺陷逐条人工核实（若有非 `D334` 的新真缺陷，按交接单要求登记台账并停下报用户）。
- **性能**：`--gc-fault --n 1000` 单次耗时为**目标值（待实测）**（目标 ≤ 25 秒，不拖慢 `regress` 与主控验收）。
- **门禁回归**：
  - `E24`（`--n 1000 --seed 1`）与基线数字逐项一致；
  - 新增 `E46`（`差分模糊·GC 与故障`，`tools/fuzz.ts --gc-fault --n 500 --seed <固定种子> --show 0`），同步登记 `docs/design/specs/tests/regression_catalog.md` §1；
  - 新增单测文件 `compiler/tests/runtime/fuzz_ops_tests.ts` 覆盖全部 12 个算子、R5b、`unitOutcome` 白名单、`runOneInner` 故障泄漏守卫与 CLI 失败关闭，接入 `E20` 或独立回归套件。

---

## 7. 两单拆分方案与改动清单（按用户 2026-12-02 拍板）

| 批次 | 执行模式 | 改动文件范围 | 不碰什么 |
| :--- | :--- | :--- | :--- |
| **第一单（本单 `T-20261202-fuzz-gc-fault-ops`）** | 编排单或本 worktree 手动单（见 §8 Q3） | `compiler/src/backend/js/run.ts`、`compiler/src/backend/js/corpus.ts`、`compiler/tools/fuzz.ts`、`compiler/tools/regress.ts`、`compiler/tests/runtime/fuzz_ops_tests.ts`、`docs/design/specs/tests/regression_catalog.md`、`docs/log/tasks/T-20261202-fuzz-gc-fault-ops.md`、`docs/handoff/T-20261202-fuzz-gc-fault-ops.md` | 不碰 `tools/orchestrator/`；不改语言规范；不改默认 45 算子与 `--legacy-ops` 行为 |
| **第二单（主控小单，建议编号 `T-20261203-orch-gc-fault-gate`）** | 手动单（待第一单合入后起草） | `tools/orchestrator/gates.ts`、`tools/orchestrator/fuzz_replay.ts`、`tools/tests/orchestrator_v1_test.ts` | 不改 `compiler/`；仅当改动触及 `compiler/runtime/`、`compiler/src/verify/gc/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/{gen,run}.ts` 时追加一档 `--gc-fault --n 1000` 并接入基线重放 |

### 影响面预测（`impact-predict`）

本单不改检查器规则、不改规范语料、不改内建蓝图，预期 `impact_scan` 变化全部为空：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 8. 待用户裁定项

1. **Q1：已知开放台账 `D334` 与 `--gc-fault` 固定种子回归项 `E46` 的关系**
   - **背景：** [`D334`](../../ledger/compiler.md#d334)（被检查器拒绝的 `mut`/只读形参非法 `own` 移交在 `run.ts` 强跑时触发 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED]`）在当前 `develop` 仍为开放状态；`fuzz.ts` 遇审计缺陷会以退出码 `1` 硬失败（`S2.6-3` 刚落地的红线，不可放宽）。
   - **选项 A（推荐）：** `--gc-fault` 种子池聚焦 `accepted` 种子（原有语料 39 个 `gc` / 19 个 `drop` / 237 个拥有容器 `accepted` 种子 + 78 个已验收 Wave 2 探针，**不把 `W0308-N16` 等既有被拒 `gc` 种子作初始起点**，变异体本身被拒仍照常跑审计不放宽）；`E46` 选用在 `develop` 零缺陷的固定种子；若 3 个 3000 变异体新种子中撞出 `D334`，按已知台账核实记录，不掩盖、不改审计硬失败红线。
   - **选项 B：** 允许既有被拒 `gc` 种子进 `--gc-fault` 种子池，并暂停本单优先单开小单修复 `D334`。
2. **Q2：`runOneInner`（`compiler/src/backend/js/run.ts:326–342`）可恢复故障拆除路径补齐泄漏与残留守卫检查**
   - **背景：** 现行 `run.ts:337` 在可恢复故障拆除完成后直接返回 `kind: "fault"`，未查 `rep.leakedGuards` / `rep.residualAccessCount` 与 `rt.leaks(mark)`；不补的话，故障注入算子抓不到故障路径上的容器/拥有值泄漏。
   - **选项 A（推荐）：** 随第一单在 `run.ts:333–337` 唯一入口根治补齐（仅在非致命完整拆除 `rep.fatalFault === null && rep.terminalPhase === "Done"` 且 `rep.claimedFullCleanup` 时查泄漏，不触碰致命故障与防御保留分支），并由 `E20`/`E23`/`E24` 验证零误报回归。
   - **选项 B：** 本单暂不动 `run.ts`，把故障路径泄漏检查拆出另开小单（会导致故障注入算子只能抓 UAF/审计违例、抓不到泄漏，不推荐）。
3. **Q3：`rc_only` 算子按规范校准与设计卡确认后的执行方式**
   - **校准确认：** 确认按 `next/03 §13.1–§13.2` 将原候选“移出/移入 `rc_only` 域”校准为“包/目标级 `gc_policy = rc_only`（+ `--strict-gc-cycles`）30% 策略维度评估 + G7 强环/跨界边算子”（不臆造块级 `rc_only` 语法）。
   - **执行方式确认：** 设计卡确认后，第一单（`compiler/` 部分）是否直接在本分支 `T-20261202-fuzz-gc-fault-ops` 手动继续实施（随后再开第二单改 `gates.ts`），还是把第一单封装成编排批次（`batch.json` + `plan.md`）跑自动编排？

---

## 9. 请验收线确认项

1. **CLI 别名统一：** `--ops=<all|legacy|gc|fault|gc,fault>` 为主入口，`--gc-fault` 等价于 `--ops=gc,fault`，`--legacy-ops` 等价于 `--ops=legacy`（依据：交接单“用户已定”写 `--gc-fault`，方案第 3 节表写 `--ops=gc,fault`，二者统一为单一解析入口，无分叉）。
2. **Wave 2 探针白名单作选开档补充种子：** 仅在 `--ops=gc` / `--ops=fault` / `--gc-fault` 下读取 §1.2 所列 7 个已独立验收探针目录的单文件 `.jn`（78 个 `accepted`），不改默认档与 `--legacy-ops` 种子池（依据：交接单“新增种子须是规范语料或已验收探针，不手写无出处程序”；`gates.ts:138` 已将 `docs/tests/*_probes/` 划为回归输入）。

---

## 做了什么

- 2026-12-03：
  1. 完成 G0 建独立 worktree 与分支 `T-20261202-fuzz-gc-fault-ops`（起点 `develop` @ `3b0c1b13`），起草第 0 步结构设计卡（`9a4e2ec1`），用户确认按推荐执行（Q1=A、Q2=A、Q3 同意校准并直接本分支继续）。
  2. 完成 G2 先红：`compiler/tests/runtime/fuzz_ops_tests.ts` 在基线实测前 13 项中 9 项精准变红（`FC-1a–1d` 4 红、`FC-5b/5d` 2 红、`FC-4b/4c` 2 红、`Q3` 1 红；后 3 项因旧 `fuzz.ts` 缺 `import.meta.main` 导入即退）。
  3. 完成 G3 实施（`e0eba0d6`、`ca3f5ab3`、`8d93ce01`）：
     - `compiler/src/backend/js/run.ts`：`runOneInner` 唯一入口落地 `FC-4` 可恢复故障拆除后置泄漏与残留守卫检查；因全局开启在 G4 中直接照出基线既有故障泄漏（`D354`、`D358`），经用户 2026-12-03 批准加 `// TEMP(T19)` `checkFaultLeaks` 门控（`--gc-fault` 与 `E46` 立即全开，常规默认态待 `D354`～`D358` 修复后翻转退役）；
     - `compiler/src/backend/js/corpus.ts`：`checkerVerdict` 透传 `GcPolicyOptions`；`unitOutcome` 增可选 `{ acceptExpectedFaults, acceptCycleLeak }` 白名单，默认无参行为 100% 不变；
     - `compiler/tools/fuzz.ts`：落地 7 个 `gc` 算子（G1–G7）+ 5 个故障注入算子（F1–F5）、`rc_only` 30% 策略评估与 `defects.json` `rc_only` 字段、`--ops` / `--gc-fault` / `--legacy-ops` 严格校验、`FC-2` 内部断言捕获、7 个 Wave 2 已验收探针目录白名单加载、逐算子统计与 `import.meta.main` 入口守卫；
     - `compiler/tests/runtime/fuzz_ops_tests.ts`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md`：接入 `E46`（17/17）并同步 `E24` 基线；
     - `docs/ledger/compiler.md`：经 `ledger_seq.ts` 领号登记 7 条新发现的 `develop` 既有 🔴 Major 真缺陷 [`D352`～`D358`](../../ledger/compiler.md#d352) 与 1 条临时措施 [`T19`](../../ledger/compiler.md#临时措施)。

## 必做失败关闭防线逐号回填（G4）

| 编号 | 落点（返工提交态 `32dfc50b`） | 核对结论 |
| :-: | :--- | :--- |
| **FC-1** | `compiler/tools/fuzz.ts:1157–1197`（`parseOpsCliArg`）、`:2156–2159`（失败返回退出码 `2`） | `E46` `FC-1a–1d` 真实 CLI 覆盖 + 撤回变异 M3（4 项变红） |
| **FC-2** | `compiler/tools/fuzz.ts:1911–1924`（`classifyUncaughtRuntimeError`、`runGuarded`）、`:1965–1977`（`load` 非不支持内部断言）、`:1999,2007`（`drive`/`runOne` 经 `runGuarded`） | `E46` `FC-2a`/`FC-2b` 单测 + 撤回变异 X4（`FC-2b` 变红）+ `5e89e2e5` 撤回变异捕获 8 次 `gcShadowPop` 断言 |
| **FC-3** | `compiler/tools/fuzz.ts:1454,1493,1533,1589,1621,1668,1702,1738,1754,1774,1785,1800,1824,1836`（全部 12 算子插入前调用 `afterTerminator`） | 3×3,000 `--gc-fault` 与 `202612030` × 3,000 `deadIntroduced = 0` |
| **FC-4** | `compiler/src/backend/js/run.ts:340–360`（`runOneInner` 故障拆除后核查 `leakedGuards` / `residualAccessCount` 与 `claimedFullCleanup ? rt.leaks(mark)`；`// TEMP(T19)` 门控） | `E46` `FC-4a–4e` + 撤回变异 M1（2 项变红） |
| **FC-5** | `compiler/src/backend/js/corpus.ts:213–262`（`EXPECTED_INJECTED_FAULTS`、`isCycleLeakFail`、`unitOutcome`）、`compiler/tools/fuzz.ts:1986–1993`（仅 `verdict === "accepted"` 放行） | `E46` `FC-5a–5e`（含 `evaluate` 级 rejected 隔离）+ 撤回变异 M2（`FC-5b` 变红）+ 撤回变异 X1（`FC-5e` 变红） |
| **FC-6** | `compiler/tools/fuzz.ts:1873–1877`（`mutateWithMode` 默认/legacy 走原 `mutate`）、`:2172–2215`（默认档种子池与 RNG 序列不变） | `E24` 与基线逐数字完全一致（种子 2493、692/308、接受 103、拒绝 589、误拒率 51.3%） |
| **FC-7** | `compiler/tools/fuzz.ts:2061–2095`（`buildDefectRecord`、`buildDefectsManifest`）、`:2336,2346,2406`（`main` 直接复用写出 `defects.json`） | `E46` `FC-7` 确定性单测（`memory`/`type`/`audit` × `rc_only`/默认档）+ 撤回变异 X3（`FC-7` 变红）；第二单 `fuzz_replay.ts` 承接旧树失败关闭 |
| **FC-8** | `compiler/tools/fuzz.ts:1402–1437`（`makeFaultStmts` 4 种现行规范合法可恢复故障，无 `panic()` 与块级 `rc_only`） | `E46` 12 算子 `checkerVerdict` 校验通过 |

## 提交

- `9a4e2ec1`：`[agy-code] docs(tasks): T-20261202-fuzz-gc-fault-ops 第 0 步结构设计卡——gc/故障注入算子方案、Wave 2 补种子实测与 Q1–Q3 待裁定项`
- `e0eba0d6`：`[agy-code] feat(compiler): T-20261202-fuzz-gc-fault-ops 阶段实现——7 GC / 5 故障注入算子、故障后置泄漏守卫与 16/16 单测（待 D352–D357 修复后接 regress）`
- `b3f47c37`：`[agy-code] docs(tasks): T-20261202-fuzz-gc-fault-ops 登记 D352–D357 并写入暂停态日志与交接汇总`
- `ca3f5ab3`：`[agy-code] docs(regress): 接入 E46 差分模糊 GC/故障算子单测（16/16）并更新 E24 基线`
- `8d93ce01`：`[agy-code] feat(compiler): 落地 T19 故障后置泄漏门控（checkFaultLeaks）、登记 D358 与补齐 E46 17/17 单测`

## 验证

- **G4 导出副本全量回归（提交态 `8d93ce01`）：**
  - `node tools/regress.ts`：**46 / 46 项通过**（耗时 250.7 秒；`E16` 2871/2871、`E18` 136 passed、`E19` tsc 0 错误、`E20` 157 passed、`E23` 接受干净 606 / 缺陷 0/0 / 审计 0、`E24` 接受 103 / 拒绝 589 / 误拒率 51.3% / 缺陷 0/0 / 审计 0、`E27` 1206 格异常 0、`E46` 17 passed）；
  - `node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `python3 docs/tests/patch_census.py`（相对 `develop`）：合计 `S 67 (0) / F 27 (0) / T 9 (0) / R 277 (0) / W 125 (0) / K 41 (0) / G 10 (0)`（全指标 0 增减）；
  - 常规新种子 `node tools/fuzz.ts --n 3000 --seed 202612030 --show 0`：种子 2493、变异体 2005（跳过 995）、255,216 步、接受 318（干净 229 / 未验证 89）、**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0、R5b 0**。
- **G4 导出副本核心分支撤回变异（3/3 精准变红，测完已删）：**
  - M1（关闭 `run.ts` `FC-4` 故障泄漏守卫）：`E46` `FC-4b`、`FC-4c` 变红（15 passed, 2 failed）；
  - M2（关闭 `corpus.ts` `FC-5` `acceptExpectedFaults`）：`E46` `FC-5b` 变红（16 passed, 1 failed）；
  - M3（关闭 `fuzz.ts` `FC-1` 参数退出码 2）：`E46` `FC-1a`～`FC-1d` 变红（13 passed, 4 failed）。
- **Wave 2 历史提交撤回变异（`/tmp` 导出副本，无泄题盲测，测完已删）：**
  - `pre-D329`（`a8ff6574~1`）：`--ops=fault --n 400 --seed 888` 检出 **4 条 `D329` 内存健全性缺陷**（`[READ_MOVED] Result 的载荷已移出`，3 条由 F5 命中）；
  - `S2.6-3` 首轮（`5e89e2e5`，不含 `s2_6_3` 探针）：`--gc-fault --n 1500 --seed 777` 检出 **`S2.6-3` 缺陷 B（4 次 `[GC_AUDIT_MISSED_ROOT]`）** 与 **缺陷 C（8 次 `[INTERNAL_ASSERT] gcShadowPop 违反严格 LIFO 顺序`）**。
- **3×3,000 新种子（`202612031`～`202612033`，`--gc-fault`）：** 单次 `--n 3000` 耗时约 29 秒（折合 `--n 1000` 约 10 秒），`R5b` 恒为 0，`rc_only` 单轮评估 ~150 次（检出预期残余强环 ~14 次）；全部检出缺陷 100% 聚类为 6 条 `develop` 真缺陷（`D352` 16 次、`D353` 42 次、`D354` 22 次、`D355` 27 次、`D356` 56 次、`D357` 8 次），零假阳性；G4 全局试跑另照出 `D358`（`E20` `NV-2` 整体覆写冲突泄漏右值）。

## 没做 / 交接

- **交付提交：** `8d93ce01`（实现）及本任务日志/交接单汇总提交；
- **声称达成的验收项：** 设计卡经用户确认（Q1=A / Q2=A / Q3）并落地 12 个新增算子、`rc_only` 30% 策略评估、`E46` 17/17 单测、3 刀核心分支撤回变异 + Wave 2 历史缺陷撤回变异、3×3,000 新种子人工核实与 7 条台账登记、`regress` 46/46 与 `--catalog` 309/309 全绿；
- **修法性质汇总：** 根本 4 项（`corpus.ts` `unitOutcome`/`checkerVerdict` 唯一入口扩展、`fuzz.ts` 算子与 `FC-1`/`FC-2`/`FC-7`、`run.ts` `FC-4` 故障后置泄漏守卫逻辑、`regress.ts` `E46` 接入）、补丁 0 项、临时措施 1 项（新登记 [`T19`](../../ledger/compiler.md#临时措施)：`run.ts` `checkFaultLeaks` 门控开关，经用户 2026-12-03 批准，计划随 `D354`～`D358` 清障单退役）；`patch_census` 增减全项为 `0`；
- **已知未做（按 2026-12-02 / 2026-12-03 用户拍板分期）：**
  1. 固定种子 `--gc-fault` 回归项（拟 `E47`）暂缓进默认 `regress`，待 `D352`～`D358` 清障合入 `develop` 后随 `T19` 退役一并开闸；
  2. 第二小单（手动改 `tools/orchestrator/gates.ts` 与 `tools/orchestrator/fuzz_replay.ts`，在触及 GC / 故障 / `compiler/runtime/` 时主控加跑 `--gc-fault --n 1000` 并透传 `gcPolicy` 重放）待本单验收合入与 `D352`～`D358` 清障后实施；
- **下一步：** 交 `claude-acceptance` 独立验收本单；同期可基于本单合入后的 `--gc-fault` 工具启动 `D352`～`D358` 故障拆除与 `gc? fn` 清障单。

## 需留意事项（告知）

- 本单新算子与 `FC-4` 故障后置泄漏守卫在 `develop` @ `3b0c1b13` 上共照出 **7 条全新 🔴 Major 真缺陷**，已全部经 `ledger_seq.ts` 领号并登记进 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d352)：`D352`（故障退栈影子帧早弹 `GC_AUDIT_MISSED_ROOT`）、`D353`（钩子故障中断后 `rc` 泄漏触发 `GC_AUDIT_TRUTH_INCONSISTENT`）、`D354`（故障路径 `new stack` `stackbuf` 泄漏）、`D355`（`Vec`/`SlotBuf` 钩子故障跳过释放 `buf`）、`D356`（用户钩子故障后未执行宿主剩余字段第 2 阶段合成析构）、`D357`（`gc? fn` 缺 `.take()` 报 `illtyped`）、`D358`（`NV-2` 整体覆写冲突未释放已求值右值）。

---

## 独立验收退回返工（2026-12-03）

依据独立验收报告 [`2026-12-03_fuzz_gc_fault_ops_acceptance.md`](../../tests/2026-12-03_fuzz_gc_fault_ops_acceptance.md)（`11acb8ef`，`退回返工` / `kind: test_gap`），不动 `run.ts` 与 `corpus.ts` 实现，逐条完成全部 5 项必改与 1 项可选建议。

### 返工修法明细（实施 SOP §4.1）

| 来源条目 | 问题摘要 | 修法落地 | 修法性质 |
| :--- | :--- | :--- | :--- |
| 必改 1 | `E46` CLI smoke（seed 42）断言 `r.code === 0` 与 `defects === []`，与 `develop` 未修缺陷 `D352`～`D358` 耦合，种子池扰动即误红 | `fuzz_ops_tests.ts` 改为仅校验工具契约（退出码 `0 \| 1`、R5b=0、`rc_only` 与 GC/故障统计行、`defects.json` `schema===1`、全部条目必填字段与 `rc_only`/`strictGcCycles` 约束、`(defects + auditDefects > 0) === (code === 1)`） | 根本 |
| 必改 2 | 撤回变异 X1（去 `evaluate` 中 `verdict === "accepted"` 守卫）未击红 `E46` | `fuzz_ops_tests.ts` 新增 `FC-5e`：`evaluate` 级 rejected（`E0201` + 先发除零）vs 同构 accepted 正反双向对照，直接锁死 `verdict === "accepted"` 守卫 | 根本 |
| 必改 3 | 撤回变异 X3（清空 `defects.json` `rc_only` 元数据）未击红 `E46` | `fuzz.ts` 纯抽离并导出 `buildDefectRecord` / `buildDefectsManifest`（`main` 直接复用，零重复逻辑），`fuzz_ops_tests.ts` 新增 `FC-7` 确定性覆盖 `memory`/`type`/`audit` × `rc_only`/默认档 | 根本 |
| 必改 4 | 实施期使用的 fuzz 种子未写入 `docs/tests/fuzz_seeds.json` | 在 `docs/tests/fuzz_seeds.json` `historical_used_seeds` 升序补录 `42`、`777`、`888`、`202612030`、`202612031`、`202612032`、`202612033`（不改 `next_seed: 20280037` 与 `allocations`；本单全量种子见下） | 根本 |
| 必改 5 | `regression_catalog.md`、任务日志、交接单需同步返工态 | 同步更新 `regression_catalog.md` `E46`（20/20）、本任务日志，并在交接单文末追加 `## 返工完成情况汇总` | 根本 |
| 建议 1（非阻塞） | 撤回变异 X4（`evaluate` 驱动异常捕获接线）未直接由 `E46` 覆盖 | `fuzz.ts` 纯抽离并导出 `runGuarded`（`evaluate` 两处 `drive`/`runOne` 直接复用），`fuzz_ops_tests.ts` 新增 `FC-2b` 验证异常捕获返回 `[INTERNAL_ASSERT]` `violation` | 根本 |

### 本单已使用 fuzz 种子登记全清单

- **实施期（已补录 `docs/tests/fuzz_seeds.json` `historical_used_seeds`）：** `42`、`777`、`888`、`202612030`、`202612031`、`202612032`、`202612033`；
- **验收期（`11acb8ef` 由 `claude-acceptance` 登记于 `allocations`）：** `20280035`、`20280036`；
- **返工期额外 3 种子契约校验：** 复用已登记历史种子 `777`、`888`、`202612031`（未新增未登记种子）。

### 返工提交

- `32dfc50b`：`[agy-code] test(compiler): T-20261202-fuzz-gc-fault-ops 验收返工——E46 解耦工具契约、补齐 FC-5e/FC-7/FC-2b 20/20 与登记历史种子`

### 返工 G4 导出副本实测（提交态 `32dfc50b`）

- **`node tools/regress.ts`：** **46 / 46 项通过**（`E24` 接受 103 / 拒绝 589 / 误拒率 51.3% / 缺陷 0/0 / 审计 0，与基线逐数字不变；`E46` **20 passed, 0 failed**）；
- **`node tools/regress.ts --catalog`：** **309 / 309 一致**；
- **`python3 docs/tests/patch_census.py`（对比 `develop`）：** 合计 `S 67 (0) / F 27 (0) / T 9 (0) / R 277 (0) / W 125 (0) / K 41 (0) / G 10 (0)`（全项 0 增减）；
- **必改 1 种子池扰动自证（导出副本）：** 向 `docs/tests/2026-12-02_d332_release_abort_probes/` 复制 1 份 `.jn` 副本后跑 `node tests/runtime/fuzz_ops_tests.ts` → **20 passed, 0 failed**；
- **必改 1 额外 3 种子工具契约校验（导出副本 `--gc-fault --n 80 --show 0 --out <tmp>`）：**
  - `seed=777`：`exit=1`，`defects=2`，`auditDefects=1` → `CONTRACT_PASS`；
  - `seed=888`：`exit=0`，`defects=0`，`auditDefects=0` → `CONTRACT_PASS`；
  - `seed=202612031`：`exit=1`，`defects=3`，`auditDefects=0` → `CONTRACT_PASS`；
- **撤回变异（导出副本，3/3 精准击红，测完已删）：**
  - `X1`（去掉 `fuzz.ts` `evaluate` 中 `verdict === "accepted"` 守卫）：`E46` `FC-5e` 变红（`19 passed, 1 failed`）；
  - `X3`（`buildDefectRecord` 去掉 `rc_only` 策略字段）：`E46` `FC-7` 变红（`19 passed, 1 failed`）；
  - `X4`（`runGuarded` 去掉 `try/catch` 直接执行 `fn()`）：`E46` `FC-2b` 变红（`19 passed, 1 failed`）。
- 新登记临时措施 `T19`（`run.ts` `checkFaultLeaks` 门控，2026-12-03 用户批准）：`fuzz --gc-fault` 与 `E46` 立即全功率开启以辅助修复 `D352`～`D358`，常规默认态待 `D354`～`D358` 修复后翻转并退役 `T19`。

## 流程摩擦

- 无
