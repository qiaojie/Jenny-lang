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
