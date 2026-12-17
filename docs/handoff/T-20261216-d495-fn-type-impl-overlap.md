# 任务交接单：`T-20261216-d495-fn-type-impl-overlap`（`D495`：`impl` 目标重叠判定计入函数类型形参模态与错误域）

- **任务 ID**：`T-20261216-d495-fn-type-impl-overlap`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（第 2 单，依赖 `T-20261216-d494-alias-head-args`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P2（🟡 Minor 基线误拒缺陷）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复 `decl_check` 的 `TypeFn` 目标合一与打印）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D495`）
  - 复现探针：`docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn`（由 `R0` 迁入）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

`impl W<fn(i64) -> i64>` 与 `impl W<fn(mut i64) -> i64>`，或与 `impl W<fn(i64) -> i64 ! E1>` 是互不重叠的目标类型，各自提供同名方法应当合法；但 `compiler/src/verify/decl_check/` 在做 `impl` 目标合一（unification）与诊断打印时忽略了函数类型 `TypeFn` 的 `paramModes` 与返回错误域 `ret.error`，导致误报 `E0317`（且诊断文案里两个目标被打印成同一串 `W<fn(i64) -> i64>`）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. 新建任务日志 `docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md`，先跑红 `b03_fn_type_impl_overlap` 复现 `E0317`。
2. 在 `compiler/src/verify/decl_check/` 中：
   - 补齐 `TypeFn` 目标合一时对 `paramModes`（默认只读 / `mut` / `own`）与 `ret.error`（无错误域 / `!` 任意错误 / 单错误 / 规范排序的联合错误域，按声明身份比较）的精确比较；
   - 补齐对应类型诊断打印，使 `mut`/`own` 模态与 `! E` 错误域清晰呈现；
   - 同步核查调用点 `impl` 选择与 `jrt`/C99 分派（确保上述不同目标类型的同名方法在双后端都能准确分派到各自 `impl` 而不撞车）。
3. 按 `D495` 关闭条件补齐三组双后端正例 + 真实重叠反例（如 `fn(i64)->i64 ! (E1 | E2)` 与 `fn(i64)->i64 ! (E2 | E1)` 仍须报 `E0317`），完成撤回变异 100% 击杀自证。
4. 更新 `docs/ledger/compiler.md` 中 `D495` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`；
- 不触碰 `D493`/`D494`/`D496`/`D497`。

---

## 4. 完成标准（实施方提交态实测）

1. `cd compiler && npm run typecheck`（`E19` 0 错误）；
2. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
3. `node compiler/tools/docs_audit.ts` 退出码 `0`；
4. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
5. `node tools/preflight.ts --task T-20261216-d495-fn-type-impl-overlap --base develop` 退出码 `0`；
6. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-17）
- **核心提交**：`8783fe45b`（实现与测试）、`19201bfdf`（日志初稿/台账/fuzz 种子登记）、`9a956ea95`（`impact-predict` 与撤回变异记录，主控 `verify` 入账点）
- **任务日志**：[`docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md`](../log/tasks/T-20261216-d495-fn-type-impl-overlap.md)
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d495) 中 `D495` 已推进为 `待验收` 并追加状态轨迹
- **完成内容（修法性质：根本）**：
  1. 在中性层 `compiler/src/sema/type_subst.ts` 建立 `canonicalErrorSpecKey`、`fnParamModesEqual`、`formatFnErrorSuffix` 单一真值，同步覆盖 `structuralTypeEqForMatch`、`matchImplTargetPattern`、`normPatternKey`、`computeImplId`；
  2. 补齐 `decl_check/impl_pat.ts`（`ImplPat("fn")` / `patOfType` / `serPat` / `matchPat` / `unifyPat`）、`decl_check/ctfe.ts#showType`（完整呈现 `mut`/`own` 模态与 `! E` / `! (E1 | E2)` / `! AnyError` 错误域）、`decl_check/compat.ts#errorSpecSame`、`context.ts#tyNoteKey`、`decl_index.ts#assocBoundKey`、`frontend/surface_ast.ts#implEntityKey`（配对 `.jni`/`.jn` 合并与提供者收敛）、`sema/type_id.ts`（联合错误去重）与 `backend/lower/layout.ts#fallbackTypeKey`；
  3. 补齐双后端精确分派：`jrt` 侧建立单一入口 `fnDictHead` 贯通 `gen.ts`（`dictCode` / `tsDictKeyOf` / `rpatCode`）、`runtime/jrt.ts`（`RPat("fn")` / `matchRPat`）与 `run.ts`（`sampleDict`）；C99 侧 `lower/mono.ts` 与 `c99/context.ts`+`emit_call.ts` 复用 `computeImplId` / `e.inst.call.implId` 精准分派泛型特化静态关联函数；
  4. 新增 `E0317-P11..P13`、`E0317-N52..N56`、`compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts`（接入 E49 `T25`）与 `c99_diff.ts` `G5:D495-fn-type-impl-overlap`。
- **提交态实测（`verify` @ `9a956ea9`）**：
  - `node tools/orchestrator.ts verify`：通过（`preflight` 通过，`impact_scan` 0 处预测外变化，`regress` **52 / 52**，`regress --catalog` 一致）；
  - `cd compiler && npm run typecheck`：0 错误；`docs_audit.ts`：退出码 0；
  - `patch_census`（当前树 vs `develop`）：`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`；
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 862887009 --show 0`：健全性缺陷 **0（内存）/ 0（类型）**，审计缺陷 0（种子已登记本批次 `fuzz_seeds.json`）；
  - 导出副本撤回变异自证：**5 / 5（100% 击杀）**。
- **未触碰边界**：未改动 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 及 `D493`/`D494`/`D496`/`D497`。

---

## 验收结论

- **结论：** 退回返工
- **验收方 / 报告**：`claude-acceptance`（2026-12-17），[`2026-12-17_d495_fn_type_impl_overlap_acceptance.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md)
- **已做对的**：`D495` 点名的误报已消除，双后端分派正确；门禁 52/52，fuzz 两个新种子健全性缺陷 0。
- **退回原因**：留出探针 46 格计分，8 格不符，这 8 格在基线上全部通过。
- **返工清单**（细节见报告 §2、§7）：
  1. **F1（健全性）**：`fn(mut []i64)`（可变切片类型）与 `fn(mut ([]i64))`（`mut` 模态）得到同一个身份键，导致漏报 `E0211` 和双后端调错 `impl`。把 `computeImplId`、`normPatternKey`、`serPat`、`implEntityKey`、`assocBoundKey`、`tyNoteKey` 六处改成无歧义编码，并补常驻语料与 `T6` 断言。探针 `H02`、`H03`、`H17`、`N09`、`N10`、`N12`。
  2. **F2（误拒）**：`.jni` 与 `.jn` 用限定名、成员导入或别名写同一错误类型时报 `E0104`。错误域须按声明身份比较。探针 `P01`、`P10`。需要整体改配对流程才能做到时报 `NEED_HUMAN`，不写特判。
  3. **F3（漏测）**：补常驻用例锁住 `implEntityKey` 的模态与错误域、`type_id.ts` 的联合去重，可取探针 `P08`、`P09`、`H19`、`H20`。
  4. **F4（诊断打印）**：`showType` 对 F1 的两个目标输出不同文字，并加文案断言。
- **返工后**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler` 计分格须全部符合；在文末追加 `## 完成情况汇总（返工）`。
- **新登记台账**：`D512`、`D513`，都是基线既有问题，不属本单返工范围。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-17）
- **核心提交**：`ce37968fd`（F1–F4 修复 + 7 条常驻语料 + `d495` 单测扩至 9 项）、`b272c592d`（`D495` 台账轨迹 + 本批次 fuzz 种子 `862887012`，主控 `verify` 入账点）
- **任务日志**：[`docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md`](../log/tasks/T-20261216-d495-fn-type-impl-overlap.md)
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d495) 中 `D495` 已追加返工轨迹（未改动 `D512`/`D513`）
- **返工修复内容（修法性质：全部根本解决，补丁 0 / 临时措施 0）**：
  1. **F1（健全性）**：在 `compiler/src/sema/type_subst.ts` 抽公用 `formatFnParamKey`（`mut:`/`own:` 冒号分隔），统一替换 `type_subst.ts`（`computeImplId`/`normPatternKey`）、`impl_pat.ts`（`serPat`）、`surface_ast.ts`（`implEntityKey`）、`decl_index.ts`（`assocBoundKey`）、`context.ts`（`tyNoteKey`）与 `lower/layout.ts`（`fallbackTypeKey`），彻底消除 `fn(mut []i64)` 与 `fn(mut ([]i64))` 及 `mut dyn` 键撞车；
  2. **F2（误拒）**：在 `compiler/src/sema/type_subst.ts` 新增 `canonicalImplPairKey` / `collectPairTypeAliases` / `collectPairLocalDeclKeys`，按 `declKey` + 别名展开 + impl 形参位置归一比较 `.jni`/`.jn` 配对实体键，由 `syntax_checker.ts` 与 `decl_index.ts#pairKeyOf` 唯一共用；`check_file.ts` / `sema/check.ts` / `backend/js/corpus.ts` 传入已贴 `declKey` 的文件 AST 与包模块表；未改动 `blueprint_signature.ts`；
  3. **F3（漏测）**：新增 `E0317-P14`、`E0317-P15`、`E0104-N3`、`E0104-N4`、`E0104-P4`、`E0211-N143`、`E0201-N93` 7 条常驻语料，将 `compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` 扩至 9 项（同步更新 E49 `T25` 标题）；
  4. **F4（诊断打印）**：`compiler/src/verify/decl_check/ctfe.ts#showType` 补齐 `TypeDyn` 分支并对 `mut` 模态下切片与 `dyn` 形参套括号输出，在 `d495` T5 补充 `N01`/`N02` 与 `mut dyn`/`mut (dyn)` 文案断言。
- **提交态实测（@ `b272c592`）**：
  - 验收留出探针 `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler`：**合计 50 格，不符 0**（计分 **46 / 46 全部 PASS**；基线 `K04`/`D513` 亦实测 `check=0 jrt=ok c99=ok`）；
  - `node tools/orchestrator.ts verify`：通过（耗时 1272.4s，已由主控入账；`preflight` 通过、`impact_scan` 0 处预测外变化、`regress` **52 / 52**、`regress --catalog` 一致）；
  - `patch_census`（当前树 vs `develop`）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**；
  - `cd compiler && node tools/spec_corpus.ts --cross-check`（因触及 `check_file.ts` 补跑）：**3650 条 × 5 遍 + CLI 16 条差异 0**（299.6 s）；
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 862887012 --show 0`：健全性缺陷 **0（内存）/ 0（类型）**，审计缺陷 0（已登记本批次 `fuzz_seeds.json`）；
  - 导出副本撤回变异自证（F1/F2/V1/V2/V7/F4）：**9 / 9（100% 击杀）**。
- **未触碰边界**：未改动 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 及 `D493`/`D494`/`D496`/`D497`。

---

## 复核结论

- **结论：** 待用户裁定
- **验收方 / 报告**：`claude-acceptance`（2026-12-17），[`2026-12-17_d495_fn_type_impl_overlap_acceptance_rework.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework.md)
- **首轮退回项**：F1～F4 全部修好，首轮 46 格计分探针全部符合；门禁 52/52，两个新 fuzz 种子健全性缺陷 0。
- **待裁定**：复核新增 23 格探针，5 格不符，同属 `D514`——`.jni` 契约查键（`type_subst.ts#blueprintImplTargetKey`）不认函数类型，同名方法的 `requires` 串到别的 `impl`，违约调用静默通过。根因在基线就有（`Q15`、`Q18`），但本单新放行的程序（`Q01`、`Q02`、`Q17`）以前报 `E0317`，现在会踩中它。
- **选项**：
  - **A（建议）**：并入本单再返工一轮。补齐该函数的函数类型分支，逐一排查其余类型键，并补常驻用例锁住 `W5`、`W6`。五格与其余探针须全部符合。
  - **B**：本单直接收尾，`D514` 留后续单。代价是 `develop` 上会存在“零诊断但契约不生效”的新写法。
  - **C**：暂停本单。

---

## 人工决策记录（Q1：首轮退回的 F1～F4 全部修好、首轮 46 格计分探针全部符合、门禁 52/52；复核新增 23 格有 5 格不符，同）

- **选择：** A（并入本单再返工一轮，修掉 D514（建议））；动作：resume（→ IMPLEMENTING）
- **说明：** 再修一轮
- **拍板人与时间：** human，2026-12-17 22:44:14 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md`

---

## 完成情况汇总（返工 2）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-17）
- **决策依据**：用户决策 Q1 选 A（并入本单根治 `D514`、逐一排查其余类型键并补常驻用例锁住 `W5`/`W6`）
- **核心提交**：`a6c3a97bc`（`D514` 修复 + 全量类型键排查修齐 + `d495` 单测扩至 11 项）、`570f68dc9`（`D514` 推进为 `待验收` / `D495` 追加轨迹 / 本批次 fuzz 种子 `862887015`，主控 `verify` 入账点）
- **任务日志**：[`docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md`](../log/tasks/T-20261216-d495-fn-type-impl-overlap.md)（详见 §10 排查矩阵与实测）
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d514) 中 `D514` 已推进为 `待验收` 并追加状态轨迹，`D495` 已追加返工 2 轨迹（未改动 `D512`/`D513`）
- **返工 2 修复内容（修法性质：全部根本解决，补丁 0 / 临时措施 0）**：
  1. **根治 `D514`**：`compiler/src/sema/type_subst.ts#blueprintImplTargetKey` 改为全 10 种 `TypeExpr` 穷尽分支，补齐 `TypeFn`（复用 `formatFnParamKey` + `canonicalErrorSpecKey`）、`TypeDyn`、`TypeResult`、`TypeConstArg` 与 `?(${inn})` 前缀可空，并透传 `typeAliases` 展开嵌套别名（同步更新 `blueprintContractKey` 与 `sema/user_eq.ts`）；
  2. **全量类型键排查与同源修齐**：逐一核查全仓类型键函数，同源补齐 `type_subst.ts#normPatternKey`、`sema/user_eq.ts#serializeTypeExprKey`、`sema/bound_alias.ts`（`defaultTypeExprKey`/`serImplBoundType`）、`sema/type_id.ts`（`layoutInstKey` + `canonicalTypeKey` `TypeResult` 联合错误去重）、`sema/predicates.ts#predInstKey`、`verify/decl_check/context.ts#tyNoteKey`、`verify/decl_check/decl_index.ts#assocBoundKey`、`backend/lower/layout.ts#fallbackTypeKey`；
  3. **常驻测试锁（`D514` + `W5`/`W6`）**：`compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` 扩至 11 项（T6 增 `blueprintImplTargetKey` 11 目标不撞车锁；T10 锁 `Q01` 合法三路与 `Q02`/`Q15`/`Q17`/`Q18` 双端 `CONTRACT_VIOLATION`；T11 锁 `W5` `Q22` 与 `W6` `Q23`），同步更新 E49 `T25` 标题。
- **提交态实测（@ `570f68dc`）**：
  - 全量 73 格验收留出探针 `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler`：**合计 73 格，不符 0**（计分 **69 / 69 全部 PASS**，`Q01`–`Q23` 与首轮 46 格全部符合）；
  - `node tools/orchestrator.ts verify`：通过（耗时 1339.9s，已由主控入账；`preflight` 通过、`impact_scan` 0 处预测外变化、`regress` **52 / 52**、`regress --catalog` 一致）；
  - `patch_census`（当前树 vs `develop`）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**；
  - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3650 条 × 5 遍 + CLI 16 条差异 0**（391.0 s）；
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 862887015 --show 0`：健全性缺陷 **0（内存）/ 0（类型）**，审计缺陷 0（已登记本批次 `fuzz_seeds.json`）；
  - 导出副本撤回变异自证（`D514` 三刀 + `W5` + `W6`）：**5 / 5（100% 击杀）**。
- **未触碰边界**：未改动 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 及 `D493`/`D494`/`D496`/`D497`。

---

## 复核结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`，2026-12-18（返工 2 复核，对象 `bc18f4f1`）
- **报告**：[`2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md)
- **要点**：`D514` 已根本修好，上一轮不符的 5 格全部符合；探针共 141 格，计分 128 格全部符合，其余 13 格是已登记的既有问题；`W5`、`W6` 已有常驻用例；`regress --full` 52/52。
- **台账**：`D495`、`D514` 关闭；`D513` 关闭条件实测已满足，条目仍开放，留台账整理时关闭；`D512` 仍开放；新登记 `D515`（基线既有，根因独立，不阻塞本单）。
- **遗留**：契约键的可空写法没有常驻用例，补锁已记入 `docs/plan/todo.md`。

---

## 人工决策记录（Q2：claude 回执无法解析）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ ACCEPTING）
- **说明：** 误杀SIGTERM恢复验收
- **拍板人与时间：** human，2026-12-18 00:49:41 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q2.md`
