# T-20261129-std-prep-assoc-fn：无 `self` 关联函数调用的定型与实例化注解——`D290` + `D320`（`D318` 第 0 步定是否并入）

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-medium`）
- **执行模式：** 自动编排，批次 `B-20261129-std-prep-assoc-fn`，一单。属 Phase 1.0 `std` 前置清障（[`std` 第一阶段计划](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3 B-1）。可与 `T-20261129-std-prep-jrt-fixes`（批次 `B-20261129-std-prep-jrt-fixes`）、`T-20261129-s2-6-lower-design` 并行：本单主要改 `verify/decl_check`（含 `call_sig.ts`）与 `backend/js/gen.ts` 关联函数调用发射段；jrt 单改 `compiler/runtime/jrt.ts`、`gen.ts` 的 `emitAssert` / `dictCode` 段。两单都可能动 `gen.ts`、回测清单与台账，后合入的一方解冲突。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261129-std-prep-assoc-fn`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 不适用（在既有调用定型与实例化注解通道上补缺口，不新增模块、不改索引键结构）。
- **规范变更级别：** 无（编译器缺口，规范已允许这些写法；不改规范）。
- **落地的提案：** 无。

## 背景

AI 编码先导盲测里，模型给自定义泛型容器写 `val q: RingBuf<i64> = RingBuf.new()` 这种标准写法（next/01 §10 第 9 项：表达式位不写类型实参，靠期望类型推出），配对 `.jn` 里检查器内部崩溃，`jenny_test` 里能过 `check` 但 `jrt` 跑不起来。所有泛型容器的 `.new()` / `.with_capacity()` 都会撞上。非泛型的 `Lim.get()` 在配对 `.jn` 里同样崩溃（`D290`）。单文件 `.jn` 里同样的代码是好的，所以问题出在“`impl` 在 `.jni` 里声明、在 `.jn` 里实现”的配对路径上。

## 起草实测（`develop` @ `9aed548e`）

| 场景 | 写法 | 现在 |
| :-- | :-- | :-- |
| `D290` 配对 `.jn`，非泛型 | `.jni` 声明 `pub struct Lim { pub x: i64 }`、`impl Lim { pub fn get() -> i64 }`；`.jn` 实现并 `pub fn good() -> i64 { return Lim.get() }` | `check case.jn` 抛 `TyCoverageError`（`CallExpr` 无类型） |
| `D320` 配对 `.jn`，泛型 + 期望类型 | `.jni` 声明 `pub struct Boxy<T: NonView> { pub x: i64 }`、`impl<T: NonView> Boxy<T> { pub fn new() -> Boxy<T> }`；`.jn` 里 `val b: Boxy<i64> = Boxy.new()` | `check p1.jn` 抛 `TyCoverageError` |
| `D320` 配对 `.jni` 的 `jenny_test` | 同上声明，`test` 块里 `val b: Boxy<i64> = Boxy.new()` | `check` 零诊断；`run p1.jni` 报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解`（`gen.ts:4633`） |
| 对照：单文件 `.jn` | 同样的 `struct` + `impl` + `val b: Boxy<i64> = Boxy.new()` 写在一个 `.jn` 里 | `run --fn use_it` **pass** |
| `D318` 类型集形参，语句位 | `impl A { pub fn mk(v: i64) -> void {} }`、`impl B { pub fn mk(v: i32) -> void {} }`、`fn g<T: A \| B>() -> void { T.mk(1) }` | `check` 抛 `TyCoverageError`；值位置版本报 `E0348`（台账原文） |

## 要做什么

### 1. 编译器

1. **`D290` + `D320`**：查清配对模式下“`.jni` 声明、`.jn` 实现”的 `impl` 无 `self` 关联函数调用为什么拿不到定型结果和实例化注解，修到唯一的生产者处（检查器回写 `ty` 与 `inst.call`），不在 `gen.ts` 消费端补特判（[架构指南](../rules/compiler_architecture_guide.md) §5 坑 2、坑 4、坑 7）。修完后配对 `.jn`、配对 `.jni` `jenny_test`、单文件三处同一写法同一结果。
2. **`D318`（第 0 步定是否并入）**：台账已给出根因（`call_sig.ts` `typeSetAssocFuncSig` 只查 `BUILTIN_FUNCS`，没走用户 `impl` 提供者）。第 0 步核对它与 `D290` / `D320` 是否同一缺口（同一个“关联函数调用定型入口没覆盖用户 `impl`”）：
   - **同根**：并入本单，按台账修法补用户 `impl` 提供者分支，签名逐位核对、不一致报 `E0345`（next/01 §3.3 现行口径，`D298` 已回填“签名一致”），语句位不再崩溃；
   - **不同根**：本单不修，任务日志写明理由，台账 `D318` 不动。
3. 修法性质：预期根本解决，不留临时措施；如确需临时措施，按[实施 SOP](../rules/implementation_sop.md) §4.1 登记并停下问（见 `NEED_HUMAN`）。

### 2. 语料

1. 覆盖下面矩阵，正例 `check` 零诊断且 `jrt` 真跑通过；正例断言能区分对错的结果（如关联函数返回值依赖实例化的 `T`：`sizeof<T>()`、`typeid<T>()` 比较等，由实施方选），不只断言“跑通”：
   - **写法维度**：非泛型 `Lim.get()`；泛型零参 `Boxy.new()` 靠绑定期望类型；泛型带参 `Boxy.with(v)`（实参决定 `T`）；
   - **位置维度**：单文件 `.jn`；配对 `.jn` 函数体；配对 `.jni` `jenny_test`（单行断言与 `test` 块各一）；另一模块成员导入后调用；模块限定 `m.Boxy.new()`；
   - **对照**：没有期望类型、推不出 `T` 的 `val b = Boxy.new()` 按现行规范报错——第 0 步实测现在报什么码并写进日志，本单不改这一行为（若现在也崩溃，见 `NEED_HUMAN`）。
2. 一个分支一个文件（[实施 SOP](../rules/implementation_sop.md) §5 G2 第 ②、③ 条）。
3. `D318` 若并入：签名一致正例、形参类型不一致反例（`E0345`）、语句位正例各一条，含 `jrt` 运行断言。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261129-std-prep-assoc-fn.md` 交：

1. **根因定位**：配对路径上关联函数调用定型 / 实例化注解在哪一步丢失（文件、函数、行号），为什么单文件路径没事；附实测输出。
2. **`D318` 是否同根**的结论与依据（§1 第 2 条）。
3. **矩阵现状实测**：§2 第 1 条矩阵逐格列出现在的结果与预期。
4. **`impact-predict`**：预计哪些语料的诊断会变（预期只有新增接受 / 崩溃消失，不应出现新增拒绝）；`library/`、`benchmarks/` 是否受影响。
5. **确认项分两节写**：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选）。

## 必读

- 台账 [`D290`](../ledger/compiler.md#d290)、[`D320`](../ledger/compiler.md#d320)、[`D318`](../ledger/compiler.md#d318)；先导盲测[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) §6；
- next/01 §10 第 9 项（关联函数调用与期望类型）、§3.3（类型集，含 `D298` 回填的“签名一致”）；surface/02 §1（配对 `.jni` / `.jn`）；
- [编译器架构指南](../rules/compiler_architecture_guide.md) §1、§2.4、§2.6、§5；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.3、§5。

## 不做什么

- 不改规范；不改关联函数的可见性、重载或类型推导规则本身；
- 不修 `D290` / `D320` / `D318` 以外的台账条目（扫描发现的同源问题按 SOP §4.3 分流，新问题另登）；
- 不碰 jrt 单的范围（`D321`～`D323`）。

## 需要停下来问（`NEED_HUMAN`）

- 修法需要改规范，或要放宽 / 收紧现有规则（出现新增拒绝）；
- “推不出 `T`”的对照写法现在也崩溃或零诊断放行，修它会扩大范围；
- `impact_scan` 出现第 0 步预测之外的变化，或 `library/`、`benchmarks/` 有变化。

## 完成标准

1. `npm run typecheck` 0 错误。
2. 起草实测表前三行全部变为零诊断且 `jrt` 通过；§2 矩阵全部达成；`D318` 按第 0 步结论处理。
3. 撤回变异（每刀只动一处，必须变红）：撤回配对路径的定型回写（`D290` 正例变红或崩溃）；撤回实例化注解回写（`D320` `jenny_test` 正例变回 `unrunnable`）；`D318` 并入时再加一刀撤回用户 `impl` 提供者分支。
4. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E23` / `E24` 健全性缺陷 0）；`node tools/preflight.ts --task T-20261129-std-prep-assoc-fn --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。
5. `impact_scan` 符合第 0 步预测，逐条说明；`patch_census` 增减逐项说明；修法性质逐项标注。
6. 台账：`D290`、`D320`（及并入时的 `D318`）按格式标“已修复，待独立验收”；新发现另登。回测清单相关行按提交态实测更新；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261129-std-prep-assoc-fn`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261129-std-prep-assoc-fn` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【复用单一键函数，不新增 canonImplIdOf】compiler/src/frontend/surface_ast.ts:58 已有 implEntityKey(d: ImplDecl)，按位置把 impl 形参归一为 ?i，package.ts:mergePairedAst（L650/669/699）和 syntax_checker.ts:41 都用它判定“配对 .jni/.jn 是同一个 impl”。设计卡在 impl_pat.ts 新增的 serPatCanon / canonImplIdOf 自己也写明“与 implEntityKey 同口径”，等于给同一个判定造了第二份真值。buildIndex 的配对收敛应直接用 implEntityKey(e.decl) 加 modKey 作键；如果实测 implEntityKey 在 D94 可空包裹 `([]u8)?` 和 `[](u8?)` 或引用构造器上确有碰撞，就在 surface_ast.ts 原处修（依赖模块合并路径同样受益），并补一条碰撞探针，不另起一个函数。impl_pat.ts 因此可以退出改动清单。
- 【同源触点补齐：gc_cycle_graph.ts】compiler/src/verify/gc/gc_cycle_graph.ts:699 和 post_inst.ts:596 是同一种写法：idx.implEntities.find(implIdOf===note.implId) 后按名取成员；而 enqueueFn 在 L492 遇到 fn.body===null 时静默返回。只要 .jni 桩排在前面，GC 强环实例化检查就会悄悄漏掉（失败开放）。按 implementation_sop §4.3 同触点处理：两处统一调用同一个“优先取有体实现实体”的选取函数（建议放在 impl_pat.ts 或 decl_index.ts，只写一份，不在两处各写各的），并给 gc 这一处补一刀撤回变异，或给出 files 顺序在该路径上必定 .jn 在前的实测证明，写进日志。
- 【撤回变异拆成单点】设计卡 §1.8 变异 2 写的是“撤回 post_inst 优先有体实体（或撤回 canonImplIdOf 位置归一）”，变异 3 写的是“模拟撤回 noteCall”，都不是确定的单处改动。按交接单完成标准第 3 条，改成逐刀单点：① 撤回 buildIndex 跳过 .jni 无体桩登记；② 撤回 post_inst / gc 优先有体实体的选取；③ 让配对收敛键退回不做形参归一的 implIdOf（应使形参改名 T->U 正例变红）。每刀写明会变红的具体用例。
- 【请验收线确认项 1 答复】同意 D318 不同根、不并入：已核实 call_sig.ts:1429 的 typeSetAssocFuncSig 只查 BUILTIN_FUNCS.get(`${typeHeadName(cand)}.${funcName}`)，与 buildIndex 重复登记提供者无关，单文件也能复现。台账 D318 不动，任务日志写明理由即可。
- 【请验收线确认项 2 答复】同意：p3_paired_assoc_fn/case.jn 列入 expected_other_change（从 TyCoverageError 变为 E0305，正是该探针预留的回归意图）；AssocTypeBinding 维持 resolveAssocBindingResult 按绑定值去重、不在 buildIndex 按名抑制。IMPLEMENTING 阶段须在日志里实测记录 compiler/tests/spec_corpus/E0114/E0114-N35/case.jn 诊断零漂移（仍是 E0114, E0345）。
- 【跨模块重叠检查回归核对】decl_check.ts:51 的 checkPackageImplOverlap 会自己调用 buildIndex 并遍历 memberAll / opCands，本次收敛会改变它看到的提供者集合。impact_scan 之外，在日志里点名核对跨模块 E0317 既有语料零漂移，并补一条“配对模块 + 另一模块重叠 impl 仍报 E0317”的反例探针。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（2026-11-29）
- **实现提交**：`5044797a`（`feat(compiler)`，工作分支 `orch/T-20261129-std-prep-assoc-fn`）
- **任务日志**：[`docs/log/tasks/T-20261129-std-prep-assoc-fn.md`](../log/tasks/T-20261129-std-prep-assoc-fn.md)
- **核心改动（根本解决，零临时措施）**：
  1. [`compiler/src/verify/decl_check/decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts)：在 `buildIndex` 唯一提供者生产处复用既有 `surface_ast.implEntityKey`（未新增第二份键函数，`impl_pat.ts` 未改）按 `(modKey, implEntityKey)` 收敛同模块配对 `.jni` 无体桩与 `.jn` 实现体的方法提供者及 `viaDefault` 织入，并在 `opOfProv` 为省略 `@operator` 的 `.jn` 实现沿用配对 `.jni` 蓝图桩上的 `@operator`（U1）；保持 `ConstDecl` 与 `AssocTypeBinding` 原登记逻辑（保住 `D264` 与 `D258`/`E0114-N35`）；
  2. 抽取并导出单源辅助函数 `findImplEntityForMethod`，由 [`post_inst.ts`](../../compiler/src/verify/decl_check/post_inst.ts) 与 [`gc_cycle_graph.ts`](../../compiler/src/verify/gc/gc_cycle_graph.ts) 共用，在配对 `.jni` 排在 `.jn` 前时优先返回含函数体（`body !== null`）的实现实体；
  3. 未改 `backend/js/gen.ts` 消费端、未改规范；`D318` 经第 0 步确认不同根（核对线已确认），本单不并入，台账 `D318` 保持不动。
- **语料与验证（提交态 `5044797a` 导出副本实测）**：
  - 新增 14 条独立单分支规范语料（`E0345-P108`～`P116`、`E0518-P2`、`E0345-N424`/`N425`、`E0317-N28`/`N29`），`exec_tests.ts` #124（全部 10 组正例内置 `checkFile` 零错误校验 + `jenny run` 真跑断言 `sizeof<T>()`），`gc_policy_tests.ts` `GC-P11`（`.jni` 在前时 `post_inst` `E0305` 与 `gc_cycle_graph` `W0308` 双锁）；
  - 3 刀单点撤回变异全部变红（变异 1：`E0345-P109`/`P110` 崩 `TyCoverageError` 且 `P110` `jenny_test` `unrunnable`；变异 2：`GC-P11` `post_inst` 与 `gc_cycle_graph` 均漏报；变异 3：`E0345-P114` `T -> U` 改名正例崩 `TyCoverageError` 且 `jenny_test` `unrunnable`）；
  - `npm run typecheck` 0 错误；`regress.ts` **42/42** 通过（E16 2794 条 `run 2772/2772`，E20 124/124，E23 缺陷 `0/0`，E24 默认 0/0，E34 capability 0，E36 冲突 0，E37/E40/E42 全绿），`regress.ts --catalog` 309/309 一致；`gc_policy_tests.ts` 11/11 通过；
  - 批次新种子 fuzz `825644000`（`n = 3000`，已追加登记至 [`docs/orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json`](../orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json)，未动全局表）：1995 变异体、283,987 步，健全性缺陷 `0 / 0`，R5b `0`；
  - `patch_census.py`（对照 `origin/develop`）：S/F/T/W/K/G 全项 `+0`，R `-1`（281 → 280）；`E0114-N35` 与全部跨模块 `E0317` 语料零漂移；
  - 台账 `D290`、`D320` 已标“已修复，待独立验收”；`preflight.ts --task T-20261129-std-prep-assoc-fn --base origin/develop` 与 `docs_audit.ts --all` 均在终态复核通过。

## 验收结论

- **结论：** 退回返工
- **验收方**：`claude-acceptance`（2026-11-29），验收对象 `b4109c8e`；报告见 [`2026-11-28_std_prep_assoc_fn_acceptance.md`](../tests/2026-11-28_std_prep_assoc_fn_acceptance.md)
- **通过项**：`D290` + `D320` 根因定位和修法（在 `buildIndex` 生产处按 `implEntityKey` 收敛配对提供者；`findImplEntityForMethod` 两处共用）独立判定为根本解决；门禁 regress 42/42、fuzz `825644001` 缺陷 0/0、`impact_scan` 预测外 0；14 组留出探针（含同名异源、模块限定、多种位置、拆分 `impl` 块、形参改名）全部符合预期，未发现健全性缺陷。
- **退回原因（缺测试锁，`test_gap`）**：撤回变异 M-C（去掉 `opOfProv` 的 U1 `@operator` 回退）后，实施方全部语料仍然通过，`E0345-P115` 用的 `==` 被结构相等兜底掩盖，只有留出探针 `h14_u1_operator_add`（`@operator("+")`）变红（报 `E0339`）；撤回变异 M-B（去掉 FC-7 `viaDefault` 跳过）全量存活。
- **必改**：① 补一条非 `==` 算符的 U1 配对语料加 `jrt` 断言，并在日志实测撤回 U1 回退后变红；② FC-7 分支补锁死用例，或实测证明没有可观测差异后由实施线决定删除，或保留并注明；③ 更新撤回变异表并重跑门禁。

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（2026-11-29）
- **返工提交**：`3d3ebc1c`（代码与语料）及本分支末次 `docs(tasks)` 收口提交
- **必改项完成情况**：
  1. **U1 `@operator` 回退补锁**：新增单分支配对语料 [`compiler/tests/spec_corpus/E0339/E0339-P51/`](../../compiler/tests/spec_corpus/E0339/E0339-P51/)（`.jni` 写非 `==` 算符 `@operator("+")`，`.jn` 省略并实现 `self.x * 10 + o.x`，`.jn` `go()` 与 `.jni` `jenny_test` 双处断言 `2*10+3 == 23`）并纳入 `exec_tests.ts` #124；导出副本撤回 `decl_index.ts` `opOfProv` 的 `return ownOperatorOf(bpFn)` 后，`spec_corpus --strict --only E0339-P51` 0/1 变红（多 `E0339`），`jenny check E0339-P51/case.jn` 精确报 `E0339_UNKNOWN_MEMBER_OR_METHOD`。
  2. **FC-7 `viaDefault` 跳过分支清理**：逐一核查全仓消费 `memberCands`/`memberAll`/`opCands` 的 8 处读点并实测确认原 `decl_index.ts:421` 的 `!(isBp && jnImplKeys.has(pk))` 严格无可观测差异，已删除该分支与 `jnImplKeys`（并在任务日志 §4.1–§4.2 写明论证与撤回表记录），剩余全部改动分支 100% 承重且被单点撤回变异击杀。
  3. **门禁与收口（`3d3ebc1c` 导出副本实测）**：`npm run typecheck` 0 错误；`regress.ts` **42/42** 通过（E16 2795 条 `run 2773/2773`，E20 124/124，E23 接受且干净 544 / 缺陷 `0/0`，E24 默认种子 1 缺陷 `0/0`，E34 capability 0，E36 冲突 0，E37/E40/E42 全绿）；`regress.ts --catalog` **309/309** 一致；`gc_policy_tests.ts` **11/11** 通过；任务日志、回测清单与台账 `D290`/`D320` 状态轨迹已同步更新；`preflight.ts` 全项通过。

## 复核结论

- **结论：** 已验收
- **复核方**：`claude-acceptance`（2026-11-29），验收对象 `3313db48`；报告见 [`2026-11-28_std_prep_assoc_fn_acceptance_rework.md`](../tests/2026-11-28_std_prep_assoc_fn_acceptance_rework.md)
- **要点**：上一轮两项缺锁都已处理。U1 回退由 `E0339-P51` 锁住，复核时撤回该回退，用例变红（多出 `E0339`）。FC-7 分支已删除，删除后新增留出探针 `H15` 与原有 `H12` 仍通过。门禁 regress 42/42，fuzz `825644002` 缺陷 0/0，`impact_scan` 预测外 0。修法独立判定为根本解决。台账 `D290`、`D320` 已追加“已验收”；`D318` 维持开放。
