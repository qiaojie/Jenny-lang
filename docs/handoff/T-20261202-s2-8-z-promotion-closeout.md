# T-20261202-s2-8-z-promotion-closeout：`S2.8-Z` 汇合收官 —— `next/08` 状态翻转、全量复验与 `next/07`·`05`·`04` 三卷正式升格“现行”（Wave 3 出口）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，独立汇合批次 [`B-20261202-s2-8-z-closeout`](../orchestrator/batches/B-20261202-s2-8-z-closeout/plan.md)，一单，**带第 0 步（`step0_required: true`）**。
- **硬前置门禁（开跑前必须全部合入 `origin/develop`，`Q9 = B`）**：
  1. [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 四单（`S2.8-1`～`S2.8-4`）已全部合入；
  2. [`B-20261202-d342-shell-implicit-move`](../orchestrator/batches/B-20261202-d342-shell-implicit-move/plan.md)（关 `D342`）已合入；
  3. [`B-20261202-builtin-prep`](../orchestrator/batches/B-20261202-builtin-prep/plan.md) 三单（关 `D335`、`D337`、`D338` 等）已合入；
  4. （若已排入前置）[`T-20261202-fuzz-gc-fault-ops`](./T-20261202-fuzz-gc-fault-ops.md) 算子部分已合入；
  5. **`compiler.md` 中开放 🔴 Major 数量为 0**（若第 0 步检查发现仍有开放 🔴 Major，立即停单报 `NEED_HUMAN`）。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/archive/s2_8_promotion_plan.md) §3.2 `S2.8-Z`、§4.1（`Q7 = A`、`Q9 = B`），吸收 [`2026-12-02_s2_8_0_inventory_acceptance.md`](../tests/2026-12-02_s2_8_0_inventory_acceptance.md) §5 第 2 条更正（补入 `ARENA_STALE_ACCESS`），以及 [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) §6 Wave 3 出口判据。
- **分支和起点：** 编排器从全部前置合入后的最新 `origin/develop` 创建 `orch/T-20261202-s2-8-z-promotion-closeout`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** B 级（`next/08` 诊断码与故障状态列 `vnext → 现行` 翻转 + `diag-sync` + 三卷成熟度升格“现行”）。
- **落地的提案：** 无。
- **台账：** 核验 `G-05`、`G-36`、`G-46`、`G-49`～`G-52` 及 Wave 2 延期的 5 条 🔴 Major（`D335`/`D337`/`D338`/`D339`/`D342`）均已关闭，`formal_lags = 0`，在用临时措施 `Txx = 0`。

## 用户已定（2026-12-02 拍板 + 验收报告 §5 第 2 条更正）

1. **`Q7 = A`（`next/08` 状态列统一翻转 + 补入 `ARENA_STALE_ACCESS`）**：
   - 在 [`next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 将三卷（`next/07`、`next/05`、`next/04`）归属的全部独有诊断码与故障名从 `vnext` 翻转为 **`现行`**：
     - `next/05` 独有码与故障：`E0227`、`E0326`、`W0201`、`HANDLE_POOL_DESTROYING`、`HANDLE_DESTROY_WITH_LIVE_GUARD`；
     - `next/04` 独有码与故障：`E0322`、`E0323`、`E0324`、`E0325`、`E0327`、`E0328`、`E0329`、`E0331`、`W0306`、以及 **`ARENA_STALE_ACCESS`**（`next/08` 故障表原为 `vnext`，验收报告 §4.2 检出补入！）；
     - 跨卷共享且已有现行宿主实装的 4 项：**`E0335`**（`05`+`02`+`01`）、**`W0308`**（`05`+`03`）、**`RUNTIME_BORROW_VIOLATION`**（`05`+`04`+`03`）、**`BORROW_COUNT_OVERFLOW`**（`05`+`04`+`03`）统一翻为 **`现行`**，并在触发条件列保留说明“`next/03`/`next/02` 侧子分支随对应卷状态”；
     - 纯归属仍在“候选”的 `next/03` / `next/02` 独有码与故障（如 `E0208`、`E0213`、`E0215`、`E0353`、`E0520`、`E0713`、`DOMAIN_SEALED_ACCESS`、`GC_CYCLE_LEAK_DETECTED`、`REFCOUNT_OVERFLOW` 等）维持 `vnext` 至 `v0.4`；
   - 同批运行 `cd compiler && node src/jenny.ts diag-sync`，同步更新 `compiler/tests/diagnostics/run_tests.ts` 的状态断言表与 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) §1 `E2`/`E11` 基线计数。
2. **三卷成熟度升格“现行”与里程碑收口**：
   - 将 [`next/07_stack_dynamic_alloc.md`](../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md)、[`next/05_handle_and_runtime_borrow.md`](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`next/04_arena.md`](../design/archive/v0.2-working-specs/specs/next/04_arena.md) 卷首成熟度及 [`docs/design/specs/README.md`](../design/archive/v0.2-working-specs/specs/README.md) §2 对应行更新为 **`现行（v0.2 S2.8 升格）`**；
   - 更新 [`vnext_domain_maturation_plan.md`](../plan/archive/vnext_domain_maturation_plan.md) §8（结清阶段 1、2b、3 历史“独立验收未通过”旧注记，写明经 20–39 号推演、K0 公理化、`S2.1`–`S2.8` 实现与复验已闭环）、[`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) §6 Wave 3 收口段（严守铁律 6：实施方只写 `🔎 自检通过，待独立验收`，由独立验收线通过后写 `✅ 已验收`）与 [`MEMORY.md`](../../MEMORY.md) §1/§3（清理“完成前 next/04、05、07 不升现行”等过时句，正式解锁 [`T-20261202-spec-archive-v02`](./T-20261202-spec-archive-v02.md) 与 `M0.2.3` C99 后端）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **前置清零核验**：逐一核查 `S2.8-1`～`4`、`D342`、`Builtin-Prep-1`～`3` 是否均在当前 `HEAD` 祖先中；扫描 `docs/ledger/compiler.md` 确认**开放 🔴 Major = 0、在用 `Txx` = 0**，扫描 `docs/ledger/formal.md` 与 `formal_diff.gaps.json` 确认 **`formal_lags = 0`**（任一项未满足立即报 `NEED_HUMAN`）；
2. **逐码核对 `next/08` 状态翻转表**：列出本次从 `vnext` 翻为 `现行` 的精确码号与故障名全表（核对无遗漏、无误翻纯 `next/03`/`02` 独有码），并核查 `diagnostics/run_tests.ts` 受影响行；`## 待用户裁定项` 若为空写“无”。

## 1. 要做什么

1. 按第 0 步核准清单更新 `next/08_diagnostics_registry.md`，运行 `diag-sync`，更新 `compiler/tests/diagnostics/run_tests.ts` 与 `regression_catalog.md` §1 基线。
2. 更新 `next/07`、`next/05`、`next/04` 卷首成熟度与 `docs/design/specs/README.md` §2 状态栏为“现行”，同步更新 `vnext_domain_maturation_plan.md` §8、`s2_closure_execution_plan.md` §6（标 `🔎 自检通过，待独立验收`）、`s2_8_promotion_plan.md` 状态行与 `MEMORY.md` §1。
3. 执行波次出口级全量门禁实测：
   - `cd compiler && node tools/regress.ts --full --with-cli` 与 `node tools/regress.ts --catalog`；
   - `node tools/spec_audit.ts`（确认 `next/07`、`05`、`04`、`03` 四卷 `D1=D2=D3=D3f=D5=0`）；
   - `node tools/docs_audit.ts`（确认核心文档体积与链接 0 违规）；
   - 从本批次 `fuzz_seeds.json` 取新种子跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`（常规档 + `--gc-audit=stress` 档 + 若 `--gc-fault` 已合入则加跑一档），全部 0 健全性缺陷、0 审计缺陷。

## 2. 不做什么

- 不把 `next/03`、`next/02`、`next/06` 标为“现行”；
- 不在本单提前执行 `v0.2-working-specs` 备份归档或净版重排（本单验收合入后即正式解锁 [`T-20261202-spec-archive-v02`](./T-20261202-spec-archive-v02.md)）。

## 3. 完成标准

1. 四个 `*-check` 全部通过；`regress.ts --full --with-cli` 全项通过，`--catalog` 一致；`E34` `capability = 0`；`E42` `formal_lags = 0`；`spec_audit.ts` 退出码 `0`；`docs_audit.ts` 退出码 `0`。
2. 新种子 `fuzz` 常规档与 `--gc-audit=stress` 档（及 `--gc-fault` 若已上线）均 `0` 缺陷。
3. **撤回变异**：在导出副本将 `next/08` 中任一已翻转码改回 `vnext` 但不跑 `diag-sync`，确认 `E2`（`diag-check`）与 `E11`（`diagnostics/run_tests.ts`）立即变红。
4. `node tools/preflight.ts --task T-20261202-s2-8-z-promotion-closeout --base origin/develop` 退出码 `0`；补齐任务日志与完成汇总（严守铁律 6，不自写“已验收”）。

## 验收线核查要点（给 `claude-acceptance` —— 执掌正式升格印章）

1. **五条升格硬判据与 Wave 3 出口独立复核**：
   - 核实 `compiler.md` 开放 🔴 Major = 0、在用 `Txx` = 0、`formal_lags` = 0，`G-05`/`G-36`/`G-46`/`G-49`～`G-52` 均已闭环；
   - 核实 `next/08` 状态翻转无遗漏（含 `ARENA_STALE_ACCESS`）且未误翻纯 `next/03`/`02` 码；
2. **四域交叉留出探针（Stage 2 升格终验）**：
   - 编写并实跑覆盖 **`new stack`（产出 `mut []T`）× `BumpArena`（无品牌 `@safe` 直访 + `arena(mut) []T.get_mut()` `active_slice_muts`）× `handle(own)`/`borrow`/`rcheck` × `gc`（含 `rc_only` 与 `KA`/`KB`）× `P-38` 显式只读 `[]T` / 独占 `mut []T`（含 `split_at_mut` 与 `EXCLUSIVE_VIOLATION`）** 的多场景正反例留出探针集；
3. **正式签发阶段 2 升格复验报告**：验收通过时在验收报告给出 Wave 3 / `S2.8` 正式准出结论，将 `s2_closure_execution_plan.md` §6 与 `s2_8_promotion_plan.md` 状态更新为 `✅ 已验收`。

## 第 0 步核对补充（claude-acceptance，2026-12-04）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 · fuzz 取号】同意三档分别用三个连续新种子：1038332000 跑常规档，1038332001 跑 --gc-audit=stress 档，1038332002 跑 --gc-fault 档（这些参数 fuzz.ts 已支持）。号段 [1038332000, 1038333000) 已按 seed_range.ts 的 batchSeedRange 实测核对无误。新建 docs/orchestrator/batches/B-20261202-s2-8-z-closeout/fuzz_seeds.json 时沿用现有格式（schema_version=1、batch_id、seed_range、allocations[{seed, task_id, phase:"IMPLEMENTING", allocated_at}]）；取号前先读该文件（编排器可能已建）和全局 historical_used_seeds，跳过已用号；不改全局 docs/tests/fuzz_seeds.json。
- 【确认项 2 · MEMORY.md 边界】同意：只改 §1 当前状态，以及 §3.3 里 next/04/05/07 的“候选卷”成熟度措辞和已退役名 STACK_ALLOC_FAILED 的过时表述，不做归档、不动 §3.3 其他小节；以 docs_audit.ts 退出码 0 为硬门槛（总量 ≤ 40.0 KB、§1 ≤ 8.0 KB），≤ 38 KB 只是自定目标，按实测回填。
- 【确认项 3 · E11 断言补强】同意不改 registry_sync.ts 的 schema，只在 compiler/tests/diagnostics/run_tests.ts 的 landing 表补齐 14 个翻转码为“现行”，保留 E0208/E0213/E0215/E0353/E0520/E0713/E0714 等未升格码为“vnext”作对照，并新增 reg.panics 状态断言：5 个翻转故障名为“现行”，FAULT_DURING_TEARDOWN、DOMAIN_SEALED_ACCESS、GC_CYCLE_LEAK_DETECTED 为“vnext”。如果用例数因此变化，按实测同步 regression_catalog.md 的 E11 计数。FC-6 撤回变异需分别记录：刀 1（编译期码改回 vnext）预期 E2 与 E11 都变红，刀 2（ARENA_STALE_ACCESS 改回 vnext）预期只有 E11 变红，两刀都写入实测退出码和失败断言名。
- 【共享项判定列补注措辞】按交接单 Q7=A 原文统一写“next/03/next/02 侧子分支随对应卷状态”。RUNTIME_BORROW_VIOLATION 不能只写 next/03 侧：E0714（next/02 §7.2）规定 FiberLocal/ThreadLocal 槽状态冲突在运行期也报这个故障名。W0308 和 BORROW_COUNT_OVERFLOW 的定义处只涉及 next/03，可以写“next/03 侧”。E0335 的定义处是 next/05、next/02、next/01，其中 next/01 已是现行；补注写 next/03/next/02 可以接受（判定列里涉及 gc 宿主），但不要写成 next/01 仍待升格。
- 【范围护栏】本单不改 next/10、library/builtin/*.jni 的 @builtin stage，也不跑 builtin-sync 改内建生成物；next/10 里 Arena 族条目仍标 vnext 一事，写进任务日志“需留意事项（告知）”，并建议另开后续单处理。

## 完成情况汇总

- **状态**：🔎 **自检通过，待独立验收**（`agy-code`，2026-12-04；由 `claude-acceptance` 独立复验后落笔 `✅ 已验收`）
- **实现提交**：`2923fbd9`（第 0 步设计卡 `f6bc9fa9`；日志/汇总/`MEMORY.md`/批次种子表于随后的 `docs(tasks)` 提交）
- **任务日志**：[`docs/log/tasks/T-20261202-s2-8-z-promotion-closeout.md`](../log/tasks/T-20261202-s2-8-z-promotion-closeout.md)
- **核心交付**：
  1. **前置清零核验全部通过**：`S2.8-1`～`4`、`D342`、`Builtin-Prep-1`～`3`、`fuzz-gc-fault-ops`、`P-38` 及 Wave 3 清障单全部在 `HEAD` 祖先中；`compiler.md` 开放 🔴 Major = **0**、在用 `Txx` = **0**，`formal_lags` = **0**，`G-36`/`G-46`/`G-49`～`G-52` 均已验收，`G-05` 目标四卷子项已验收并由 `ZERO_DEBT_VOLUMES` 锁死五维全 `0`。
  2. **`next/08` 状态翻转与 `diag-sync`**：按 `Q7 = A` + 验收报告 §4.2 + 第 0 步核对补充，翻转 14 个编译期诊断码与 5 个运行期故障名（含 `ARENA_STALE_ACCESS`）为 `现行` 并在 4 项跨卷共享条目判定列补注未升格侧子分支说明；`diag-sync` 同步 `registry.gen.ts`（14 行 `status` 翻转）；`compiler/tests/diagnostics/run_tests.ts` 补齐 14 码 + 5 故障状态锁（`E11` 24/24 通过），同步更新 `regression_catalog.md` §1 `E2`/`E11` 基线。
  3. **三卷升格与计划/记忆同步**：将 `next/07`、`next/05`、`next/04` 卷首成熟度与 `docs/design/specs/README.md` §2 对应行升格为 **`现行（v0.2 S2.8 升格）`**；同步更新 `vnext_domain_maturation_plan.md` 卷首/§8、`s2_closure_execution_plan.md` 卷首/§6.1、`s2_8_promotion_plan.md` 卷首（严守铁律 6 标 `🔎 自检通过，待独立验收`）与 `MEMORY.md` §1/§3.3。
- **提交态实测（`2923fbd9` 导出副本）**：
  - 四个 `*-check` 全部零漂移；`regress.ts --full --with-cli` **46/46 + `E16x`（3115 × 6 遍差异 0）通过**；`--catalog` **314/314 一致**；`E34` `capability = 0`；`E42` `formal_lags = 0`；`spec_audit.ts` 退出码 `0`（目标四卷五维全 `0`）；`docs_audit.ts` 退出码 `0`（`MEMORY.md` 37.2 KB / §1 4.3 KB，失效链接 0 个）；
  - 批次号段三档新种子 fuzz（登记于 `docs/orchestrator/batches/B-20261202-s2-8-z-closeout/fuzz_seeds.json`）：`1038332000`（常规）、`1038332001`（`--gc-audit=stress`）、`1038332002`（`--gc-fault`）均 **0 健全性缺陷、0 审计缺陷、R5b 0**；
  - 撤回变异双刀实证：刀 1（`E0329 → vnext`）`E2` 退出 1 + `E11` 退出 1；刀 2（`ARENA_STALE_ACCESS → vnext`）`E2` 退出 0 + `E11` 退出 1（命中 `ARENA_STALE_ACCESS` 状态锁）。
- **未做 / 交接给验收线**：不自写“已验收”；不升格 `next/03`/`02`/`06`；不改 `next/10` 中 Arena 族 `vnext` 标注（已记告知项）；不提前执行 `v0.2-working-specs` 归档。请独立验收线执行四域交叉留出探针、复核五条硬判据并签发阶段 2 / Wave 3 正式升格报告。

## 验收结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`（`opus-high`），2026-12-04；验收对象 `16720e84`（实现 `2923fbd9`）；报告 [`2026-12-04_s2_8_z_promotion_closeout_acceptance.md`](../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance.md)，留出探针 [`2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/)。
- **正式签发**：阶段 2 Wave 3 / `S2.8` 升格复验通过，`next/07`、`next/05`、`next/04` 三卷正式升格为“现行（v0.2 S2.8 升格）”；`next/08` 14 码 + 5 故障名（含 `ARENA_STALE_ACCESS`）翻转无遗漏、无误翻。
- **实测要点**：主控 `regress --full --with-cli` 46/46（`E16x` 3115 × 6 遍差异 0）、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `1038332003` fuzz 健全性 0/0、审计 0；`formal_lags = 0`；四域交叉五维留出探针 42 项全部符合（与 merge-base 基线逐行一致）；撤回变异 M1～M4 四刀精准变红（`E0335`、`BORROW_COUNT_OVERFLOW`、误翻 `E0208`、误翻 `DOMAIN_SEALED_ACCESS`）。
- **修法性质**：状态翻转与 `diag-sync` 为根本（单一真值源）；`E11` 双向状态锁为根本测试锁；无 `TEMP(`、无临时措施。
- **范围外新登记（基线既有，不计入本单）**：🔴 [`D381`](../ledger/compiler.md#d381)（`new gc` 构造 / 局部 `gc` 标注内层为视图结构体漏报 `E0203`，运行期 `STALE_REF`，归属 `gc` 域 `next/03`，建议 `M0.2.3` C99 开工前清零）；`G-55`（`next/07 §2` 第 4 条措辞残留）。
- **留给合入后补改**：`docs/plan/archive/s2_closure_execution_plan.md` §6.1 与 `docs/plan/archive/s2_8_promotion_plan.md` 状态行改为“✅ 已验收（报告 2026-12-04_s2_8_z_promotion_closeout_acceptance.md）”、`MEMORY.md` §1 的“🔎 自检通过，待独立验收”与“全仓开放 🔴 Major 归零”按 `D381` 更正——`docs/plan/` 与 `MEMORY.md` 不在验收线可写范围，请 Wave 3 出口核对或主控收口时完成。
