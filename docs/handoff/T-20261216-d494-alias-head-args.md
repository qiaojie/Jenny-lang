# 任务交接单：`T-20261216-d494-alias-head-args`（`D494`：指向已实例化泛型的别名作类型头保留类型实参）

- **任务 ID**：`T-20261216-d494-alias-head-args`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（基线缺陷清债批第 1 单；**须在 `R0` 合入 `develop` 迁回台账与探针后启动**）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P1（🔴 Major 基线声音性缺陷，阻塞 `S3-Spin-4` 中 `T.C` 等类型头成员解析）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复类型头成员解析与双后端保留别名展开后类型实参）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D494`，以及相邻的 `D454`）
  - 复现探针：`docs/tests/2026-12-16_baseline_d493_d497_probes/b02_alias_head_drops_args/b02_alias_head_drops_args.jn`（由 `R0` 迁入）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与根因

当只有 `impl Bx<i64> { pub const C: i64 = 77; pub fn tg() -> i64 { ... } }` 而定义了类型别名 `type B = Bx<bool>` 时：
- 访问 `B.C`、`B.tg()` 应报成员不存在（`E0339`）；
- 实测 `decl_check` 丢掉了别名展开后的类型实参 `<bool>`，导致 `check` 零诊断，`B.C` 在 `jrt` 与 C99 静默返回错误值 `77`，`B.tg()` 在 `jrt` 通过而 C99 报 `UNKNOWN_STATIC_CALL`；
- 此外 `impl<T> Bx<T> { pub const C: ... }` 经别名 `B.C` 访问时 C99 正常，`jrt` 报“未定义的名字 `B`”。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. 新建任务日志 `docs/log/tasks/T-20261216-d494-alias-head-args.md`，梳理全仓类型头成员解析（`decl_check`、`jrt`、C99）触点表；先跑红 `b02_alias_head_drops_args` 及泛型 `impl` 别名常量用例。
2. **根本修复**：
   - 在 `compiler/src/verify/decl_check/` 类型头（关联常量 / 关联静态函数）解析处，完整保留类型别名展开后的具体类型实参（并支持嵌套别名与泛型别名实例化，顺手核查相邻 `D454` 是否同根可一并关闭）；
   - 按展开后的完整目标类型严格筛选匹配的 `impl` 块，无匹配时报 `E0339`，并将精确解析结果透传/复用于 `jrt` 与 C99（消除 `jrt` 访问 `B.C` 报“未定义的名字 `B`”和 C99 `UNKNOWN_STATIC_CALL`）。
3. **补齐双后端回归矩阵（符合 `D494` 台账关闭条件）**：
   - 唯一但不匹配的 `impl`（`impl Bx<i64>` 配 `type B = Bx<bool>` 访问 `B.C` 与 `B.tg()` → 静态报 `E0339`）；
   - 两个不相交 `impl`（`impl Bx<i64>` 与 `impl Bx<bool>` 各自提供 `C` 与 `tg()` → `B.C` / `B.tg()` 精准命中 `Bx<bool>`，`jrt` 与 C99 返回值一致）；
   - 泛型 `impl<T> Bx<T>` 的关联常量与关联静态函数经别名 `B.C` / `B.tg()` 访问（`jrt` 与 C99 一致通过）；
   - 跨模块别名（`dep.B.C`）与撤回变异自证 100% 击杀。
4. 更新 `docs/ledger/compiler.md` 中 `D494`（若顺手同根解决 `D454` 一并标注）为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`（避免与 `R1-2` 冲突）；
- 不触碰 `D493`/`D495`/`D496`/`D497`。

---

## 4. 完成标准（实施方提交态实测）

1. `cd compiler && npm run typecheck`（`E19` 0 错误）；
2. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿（含新增 `E50` 双后端差分用例）；
3. `node compiler/tools/docs_audit.ts` 退出码 `0`；
4. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
5. `node tools/preflight.ts --task T-20261216-d494-alias-head-args --base develop` 退出码 `0`；
6. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支 / 关键提交**：`agy-code` / `orch/T-20261216-d494-alias-head-args`（实现提交 `1f51213b4`、`fb1e561ad`，台账与日志提交 `49ac7f540`、`4c5266fad` 及收口文档提交）
- **修法性质**：**根本解决**（在 `decl_check/decl_index.ts` 建立类型头唯一解析与筛选入口 `resolveTypeHostOfIndex` / `resolveStaticAssocConst` / `filterStaticAssocProviders`，同步修复 `member_access` / `synth` / `call_sig` / `ctfe` / `patterns` / `sema/const_eval` / `backend/js/gen` / `backend/c99/{context,emit_agg}`，消除按裸名扁平表误回退；补丁 0 项，临时措施 0 项）
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D494` 与同根 `D454` 均已更新为 `待验收` 并追加状态轨迹
- **提交态实测（已由 `node tools/orchestrator.ts verify` 在 `fb1e561a` 入账）**：
  - `cd compiler && npm run typecheck`（`E19`）：0 错误
  - `regress` 全量常驻门禁：**52 / 52 通过**，`regress --catalog` 一致（含 `E49` T24 `d494_alias_head_args_tests` 7/7、`E50` `G5:D494-alias-head-args` 黄金差分、`E16` 3585/3585 含新增 7 条语料、`E34` 能力跳过 0）
  - `impact_scan` 预测比对：通过（0 处预测外变化；3 处预期变化均已登记于任务日志 `impact-predict`）
  - `patch_census.py`（当前树 vs `develop`）：`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`（全部无净增）
  - 批次新种子 `fuzz --n 3000 --seed 862887000 --show 0`：健全性缺陷 `0`（内存）/ `0`（类型），审计缺陷 `0`（已登记于批次 `fuzz_seeds.json`）
  - 导出副本撤回变异自证（`M1`、`M2b`、`M3`、`M4`、`M5`）：**5 / 5（100%）击杀**
  - `node compiler/tools/docs_audit.ts`：退出码 `0`
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261216-d494-alias-head-args.md`](../log/tasks/T-20261216-d494-alias-head-args.md)

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance` / 2026-12-17（第 1 轮）
- **验收对象**：`63aa6db6`，对照 merge-base `58863233`
- **报告**：[`2026-12-17_d494_alias_head_args_acceptance.md`](../tests/2026-12-17_d494_alias_head_args_acceptance.md)
- **通过的部分**：不匹配别名报 `E0339`、两个不相交 `impl` 精确命中、泛型 `impl` 与跨模块别名，类型头解析判定为根本修复；门禁全绿。
- **退回原因**：留出探针 75 格中 25 格不符，归为三个问题：
  - **F1（健全性）**：经别名头调用关联函数时不做 `own` / `mut` / 返回视图检查。泛型 `impl`、不相交 `impl`、跨模块形态在基线被拒绝，本单放行后 C99 实测 `heap-use-after-free`。
  - **F2（结果错误）**：常量求值位经别名调用 `const fn`，两个不相交 `impl` 时静默取错值。
  - **F3（回归）**：泛型别名头读具体 `impl` 的常量，C99 报 `UNKNOWN_STATIC_MEMBER`，基线双端通过。

### 返工清单

1. `compiler/src/verify/borrow_cfg/types.ts` 的 `assocFnCandidate`：在这一个入口展开宿主别名（含嵌套、泛型、跨模块），或按 `implId` 取签名；类型头已解析成功而签名取不到时失败关闭。探针 `S01`～`S17`、`H04`～`H06`、`H25` 全部符合期望，代表格补进规范语料，`D502` 推进到 `待验收`。
2. `lookupConstMethod`（`verify/decl_check/ctfe.ts`、`sema/const_eval.ts`，并核查 `sema/spin_prune.ts`）：按完整目标类型选 `impl`。探针 `K03`、`K04` 通过并补测试；`D504` 若被同一改动覆盖则一并推进，否则保持开放并写明原因。
3. `compiler/src/backend/c99/emit_agg.ts`：优先使用检查器写入的 `implId`，不再独立重选。探针 `C01`、`C03`、`H07`、`H08` 双端通过并补测试。
4. 补测试锁：`E0515` 的常量与函数拆成两个独立程序；补泛型别名头常量的可合一正例和不可合一反例，使报告中的变异 V3、V4、V6 变红；V2（配对常量去重）给出能变红的用例，或删掉。
5. 更新 `impact-predict`，重跑门禁，并在本文件末尾追加 `## 完成情况汇总（返工）`。

探针运行方式：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，目标是“不符 0”。

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支 / 返工关键提交**：`agy-code` / `orch/T-20261216-d494-alias-head-args`（返工实现提交 `6c61a4a57`、`1af276db4`、`b8e0def1a`，台账提交 `c8aa112b2` 及本次收口文档提交）
- **返工清单逐项闭环（均为根本解决，补丁 0 项、临时措施 0 项）**：
  1. **F1（健全性）+ `D502`**：在 `compiler/src/verify/borrow_cfg/types.ts#assocFnCandidate` 唯一入口展开宿主别名（含嵌套、泛型、跨模块、非名义别名）并按 `implId` 精准选定 `impl`，`ownership/context.ts#variantPayload` 同步展开枚举别名，`ownership/call.ts` 对已解析类型头仍取不到签名时失败关闭记录 `capability` 跳过；探针 `S01`～`S17`、`H04`～`H06`、`H25` 全过，补齐 `E0211-N135`/`N136`、`E0201-N90`、`E0106-N117`、`E0207-N94`、`E0202-N163` 规范语料，[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D502` 已推进至 `待验收`。
  2. **F2（结果错误）+ `D504`**：`lookupConstMethod` 增加完整宿主类型参数，在 `verify/decl_check/ctfe.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts` 三处统一维护按规范 `computeImplId` 去重（`.jn` 优先）的 `implConstMethods` 并按完整目标类型精确选 `impl`；`RtVal` 的 `struct`/`enum` 保留 `typeExpr`，同一改动自然覆盖实例 `const fn`（`D504`）；探针 `K03`～`K06` 及 `K07`/`K08` 双端全过，补入 `E0339-P70`、`d494_alias_head_args_tests` Case 8 与 `E50` 差分，`D504` 已推进至 `待验收`。
  3. **F3（回归）**：在中立层 `sema/type_subst.ts` 新增与 `implIdOf` 同口径的 `computeImplId`，`backend/c99/context.ts` 与 `emit_agg.ts` 优先复用检查器写入的 `e.inst.call.implId`（与 `implArgs`），不再独立重选；探针 `C01`、`C03`、`H07`、`H08` 双端全过，补入 `d494_alias_head_args_tests` Case 9 与 `E50` 差分。
  4. **测试锁与死代码清理**：删除 `decl_index.ts` 中因 `E0317` 不可达的配对 `.jni`/`.jn` `implConsts` 去重代码（V2）；拆分 `E0515` 常量与关联函数为两个独立语料（`E0515-N102`、`E0515-N103`）及独立测试程序；补齐泛型别名头常量不可合一反例（`E0339-N237`）与可合一正例（`E0339-P70`）；导出副本撤回变异 V3、V4、V6、F1（五类诊断码）、F2、F3 全部 100% 击杀。
  5. **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D502`、`D504` 推进至 `待验收`，`D494`、`D454` 状态轨迹追加返工记录（只追加）；`D503`、`D505` 与本单独立，保持开放。
- **返工提交态实测（已由 `node tools/orchestrator.ts verify` 在 `b8e0def1` 入账）**：
  - `node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`：**`合计 75 格，不符 0`**（`K07`/`K08` 亦为 `check=0 诊断 jrt=ok c99=ok`）
  - `regress` 全量常驻门禁：**`52 / 52` 通过**，`regress --catalog` 一致
  - `impact_scan` 预测比对：通过（0 处预测外变化，原 `impact-predict` 3 项无需扩改）
  - `patch_census.py`（当前树 vs `develop`）：`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`（全部无净增）
  - `d494_alias_head_args_tests.ts`：**9 / 9 通过**；`c99_diff.ts --filter D494`：`runtimeDiffPassed=1, failed=0`；`skip_gate.ts`（`E34`）：capability 跳过 `0` 次
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261216-d494-alias-head-args.md`](../log/tasks/T-20261216-d494-alias-head-args.md) §9

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线 / 日期**：`claude-acceptance` / 2026-12-17（第 2 轮）
- **验收对象**：`61a0718a`，对照 merge-base `58863233`
- **报告**：[`2026-12-17_d494_alias_head_args_acceptance_rework.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md)
- **已修好**：首轮 25 格不符全部通过；F2 的静态别名头形态、F3 的 C99 回归和测试锁都已闭环；门禁全绿。
- **未闭环（F4，健全性）**：`impl` 目标含常量泛型、`isize` 或 `heap` 且有多个 `impl` 时，经别名头调用仍漏掉所有权检查，C99 实测 `heap-use-after-free`。原因是检查器与所有权侧各用一套写法拼 `implId`，返工只用正则抹平了其中一种差异。
- **停单依据**：同类问题连续两轮出现（铁律 5），复核轮仍有本单健全性缺陷（验收 SOP §5 第 4 条）。
- **台账**：`D502`、`D504` 改回开放；新登记 `D506`、`D507`（🔴 Major）与 `D508`（⚪ 能力缺口），均为基线既有。
- **待用户确认**：是否按报告 §4 的修法（两侧共用 `computeImplId`）再返工一轮；确认后的返工清单见报告 §7。返工方须在文末追加 `## 完成情况汇总（返工）`。

---

## 人工决策记录（Q1：返工复核不通过，待用户裁定。首轮 25 格不符全部修好，主控门禁全绿；但验收线新增 53 格后，待验树 128 格仍有 ）

- **选择：** A（批准按原型方向再返工一轮（推荐））；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-17 15:30:37 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d494-alias-head-args_Q1.md`

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支 / 返工 2 关键提交**：`agy-code` / `orch/T-20261216-d494-alias-head-args`（返工 2 实现提交 `18d27e40e`、`e3362ca19`、`b6698a750`，台账提交 `3188ef20c` 及本次收口文档提交）
- **按决策 Q1=A 逐项闭环（均为根本解决，补丁 0 项、临时措施 0 项）**：
  1. **统一 `implId` 与一致守卫（F4 / `D502` / `D506`）**：`compiler/src/verify/borrow_cfg/build.ts` 删除 `coreImplId`，改用中立层 `sema/type_subst.ts#computeImplId`（对齐 `TypeDyn`/表达式结构键）并内置活体守卫 `implIdFor` 逐条校验 `computeImplId === implIdOf`；`compiler/src/verify/borrow_cfg/types.ts` 删除 `implIdMatches` 正则归一；`d494_alias_head_args_tests` Case 11 在 64/32 位全目标形状上锁定两者全等。
  2. **失配 `implId` 不回退并必发诊断**：`assocFnCandidate` 在已有 `implId` 却找不到对应签名时直接返回 `null` 不再退回其他候选；`compiler/src/verify/ownership/call.ts` 强制发出 `E0348_TYPE_NOT_PROVABLE` 诊断（不再仅记 `capability` 跳过）；`borrow_cfg/types.ts#builtinSig` 同步支持按精确 `implId+member` 命中降为 `opaque` 的模块限定常量/单元变体 `self` 实例方法调用。
  3. **`origin.ts` 枚举别名展开（`D507`）**：`compiler/src/verify/ownership/origin.ts` 全部三处 `model.enums.get(...)` 统一改走 `resolveBcAssocOwner`，探针 `E02` 报 `E0207`、`E04` 零诊断双端通过。
  4. **`lookupConstMethod` 失败关闭与 `I03`（`D504`）**：`ctfe.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts` 三处遇不带实参的泛型宿主且存在多个 `impl` 时一律失败关闭；`const_eval.ts#coerceToExpected` 为参数/局部绑定透传具体泛型 `typeExpr`，`I03`、`K07`、`K08` 双端均通过且无静默取错。
  5. **语料与 W3/W5/W6 变异锁**：新增 15 条规范语料覆盖 `R_*`、`T01`～`T03`、`E01`（杀 W3）、`E02`、`E04` 及 `E0202-N164`；`d494_alias_head_args_tests` 新增 Case 10（杀 W5/W6 及 `I03`/失败关闭）与 Case 11（64/32 位守卫 + 失配 `implId` 报 `E0348`）。
  6. **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D502`、`D504`、`D506`、`D507` 推进至 `待验收`，`D494`/`D454` 追加返工 2 轨迹（只追加）；`D508`（及 `D503`/`D505`）保持开放。
- **返工 2 提交态实测（已由 `node tools/orchestrator.ts verify` 在 `b6698a75` 入账）**：
  - `node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`：**`合计 128 格，不符 0`**（`T01`～`T03`、`E02`、`E04`、`I03` 及 29 格 `R_*` 全部符合期望）
  - `regress` 全量常驻门禁：**`52 / 52` 通过**，`regress --catalog` 一致
  - `impact_scan` 预测比对：通过（0 处预测外变化）
  - `patch_census.py`（当前树 vs `develop`）：`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`（全部无净增）
  - `d494_alias_head_args_tests.ts`：**11 / 11 通过**；`skip_gate.ts`（`E34`）：3720 单元 capability 跳过 `0` 次；导出副本撤回变异 W3、W5、W6、Item2a/2b、Item3（site#2/#3）、Item4 全部击杀
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261216-d494-alias-head-args.md`](../log/tasks/T-20261216-d494-alias-head-args.md) §10

## 复核结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance` / 2026-12-17（第 3 轮）
- **验收对象**：`e35c3f11`，对照 merge-base `58863233`
- **报告**：[`2026-12-17_d494_alias_head_args_acceptance_rework2.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md)
- **已通过**：上一轮的健全性缺陷 F4 已清零；探针扩到 258 格，不符 0；`D502`、`D504`、`D506`、`D507` 的实现核对正确，均判定为根本修复；门禁全绿。
- **退回原因（只缺测试锁）**：新增防线中有 3 处撤回后全量门禁不变红：`origin.ts` 的 `loanOf` 枚举别名展开、`spin_prune.ts` 与 `ctfe.ts` 的失败关闭。第一处撤回后会重新放行悬垂视图。`E0202-N164` 自称锁住 `loanOf`，实测锁的是另一处。
- **台账**：新登记 `D509`、`D510`、`D511`（🟡 Minor，基线既有），`D508` 补充形态。

### 返工清单

只补测试与文字，不需要改 `compiler/src`。

1. 把探针 `N03_reborrow_ro` 的形态补进规范语料（期望 `E0202`）；只撤回 `origin.ts` 的 `loanOf` 一处时必须变红。
2. 在 `d494_alias_head_args_tests` 补探针 `Q04_spinif_local` 的形态（期望 `E0355`）；只撤回 `spin_prune.ts` 的失败关闭时必须变红。
3. 补探针 `K20_direct`、`K21_infer_val` 的形态（期望 `E0355`）；只撤回 `ctfe.ts` 的失败关闭时必须变红。
4. `E0202-N164` 文件头改为它实际锁住的位点（`originOf` 变体调用）；任务日志追加一条更正。
5. 重跑门禁，返工方须在文末追加 `## 完成情况汇总（返工）`，并列出三刀单独撤回的实测结果。

---

## 人工决策记录（Q2：claude 调用超时（3600 秒（含宽限 30m 无操作）））

- **选择：** A（A（推荐）：用原 sessionId 续跑（retry））；动作：resume（→ ACCEPTING）
- **说明：** 继续
- **拍板人与时间：** human，2026-12-17 18:09:33 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d494-alias-head-args_Q2.md`

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支 / 返工 3 关键提交**：`agy-code` / `orch/T-20261216-d494-alias-head-args`（测试与文字提交 `4e3c37282` 及本次收口文档提交；**未改任何 `compiler/src` 源码**）
- **返工清单逐项闭环**：
  1. **锁 `loanOf`（V3）**：新增规范语料 `compiler/tests/spec_corpus/E0202/E0202-N165.jn`（`N03_reborrow_ro` 形态，期望 `E0202`）。
  2. **锁 `spin_prune.ts` 失败关闭（V7）**：在 `compiler/tests/c99/d494_alias_head_args_tests.ts` Case 10 补齐 `q04_spinif_local_v7`（`Q04_spinif_local` 形态，期望 `E0355`）。
  3. **锁 `ctfe.ts` 失败关闭（V8）**：在 `compiler/tests/c99/d494_alias_head_args_tests.ts` Case 10 补齐 `k20_direct_v8`、`k21_infer_val_v8`（期望 `E0355`），并同步补入规范语料 `E0355-N20.jn`（`K20_direct`）与 `E0355-N21.jn`（`K21_infer_val`）。
  4. **文字更正**：`compiler/tests/spec_corpus/E0202/E0202-N164.jn` 文件头已改为实际锁住的 `originOf 变体调用` 位点，任务日志 §11.1 已追加更正记录（不改既有 §10 原文）。
  5. **无需更新台账**：本轮仅补测试锁与文字，台账状态不变（`D494`/`D454`/`D502`/`D504`/`D506`/`D507` 保持 `待验收`）。
- **三刀单独撤回实测结果（基于 `git archive 4e3c37282` 导出副本）**：
  - **V3**（只撤回 `origin.ts` `loanOf` 枚举别名展开）：**变红 KILLED**（`spec_corpus --only=E0202` 退出码 `1`，`E0202-N165` 报 `❌ 失败（缺 E0202）`）
  - **V7**（只撤回 `spin_prune.ts` `lookupConstMethod` 失败关闭）：**变红 KILLED**（`d494_alias_head_args_tests.ts` 退出码 `1`，Case 10 `q04_spinif_local_v7` 报 `期望失败关闭报 E0355，实得：[]`）
  - **V8**（只撤回 `ctfe.ts` `lookupConstMethod` 失败关闭）：**变红 KILLED**（`d494_alias_head_args_tests.ts` 退出码 `1`，Case 10 `k20_direct_v8` 报 `期望失败关闭报 E0355，实得：[]`；`spec_corpus --only=E0355` 退出码 `1`，`E0355-N20` 与 `E0355-N21` 双双报 `❌ 失败（缺 E0355）`）
- **返工 3 提交态实测（已由 `node tools/orchestrator.ts verify` 在 `4e3c3728` 入账）**：
  - `regress` 全量常驻门禁：**`52 / 52` 通过**，`regress --catalog` 一致
  - `impact_scan` 预测比对：通过（0 处预测外变化）
  - `patch_census.py`（当前树 vs `develop`）：`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`（全部无净增）
  - `d494_alias_head_args_tests.ts`：**11 / 11 通过**；`spec_corpus --only=E0202,E0355`：**224 / 224 通过**
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261216-d494-alias-head-args.md`](../log/tasks/T-20261216-d494-alias-head-args.md) §11

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance` / 2026-12-17（第 4 轮）
- **验收对象**：`a3de7daf`，对照 merge-base `58863233`
- **报告**：[`2026-12-17_d494_alias_head_args_acceptance_rework3.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework3.md)
- **依据**：上一轮要求的三处测试锁都已补上，验收线独立单独撤回，三刀各自变红；编译器源码相对上一轮零改动，258 格探针不符 0 的结论仍有效；门禁全绿。
- **修法性质**：全部为根本修复，没有补丁和临时措施。
- **台账**：关闭 `D494`、`D454`、`D502`、`D504`、`D506`、`D507`；`D503`、`D505`、`D508`～`D511` 与本单根因独立，仍开放。
