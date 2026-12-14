# T-20261127-formal-a1-f1-oracle：`df987bba` 基线复核 + `F1` 分极性三态定理 + 派生向量 `f1_predicates.json` + `E42` 预言机门禁与双向豁免表（A1）

- **来自 / 交给：** agy-design（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 支持自动编排（批次 `B-20261127-formal-a1-f1-oracle`，执行机须已安装 `elan` / `leanprover/lean4:v4.35.0`），亦支持在已装 `lake` 的主机独立 worktree 手动执行后交独立验收。
- **所属设计：** [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §3.1、§3.3、§4.1、§6 切片 **`A1`**（用户 2026-11-27 拍板 **Q1–Q7**）。
- **前置条件：** 无代码前置（`A0` 只读可行性与耗时预验证已于拍板定稿单 [`T-20261127-formal-pipeline-design`](../log/tasks/T-20261127-formal-pipeline-design.md) 完成；`df987bba` 的独立核实并入本单第 0 步与正式验收必核项，遵守铁律 6，见 §2、§5）。
- **分支和起点：** 从最新 `origin/develop`（或本地最新 `develop`）创建 `orch/T-20261127-formal-a1-f1-oracle`（手动模式可用 `T-20261127-formal-a1-f1-oracle`）。
- **工作位置：** 独立 worktree，绝不触碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §2。
- **规范变更级别：** 不改现行语言规范（若第 0 步分诊发现规范条文歧义，走 `NEED_HUMAN` 请用户裁定）。
- **结构设计卡：** 需要（定义 15 槽开类型合同、`STy` 有界枚举良构域、`formal_diff.ts` 匹配与双向棘轮规则及失败关闭清单 `FC`）。
- **落地的提案：** 无。

## 1. 用户已定口径（Q1–Q7 拍板结论摘录，不再重复提问）

1. **治理定位（Q6）**：`formal/` 定位为对现行规范的**机器检查派生预言机（Derived Oracle）**，语言规范（`docs/design/specs/`）仍是唯一真值源；`E42` 作为纯 Node（零 Lean/Java 依赖）门禁并入 `compiler/tools/regress.ts`。
2. **三向分诊与双向棘轮豁免（Q7）**：
   - 豁免表固定放在 `compiler/tools/formal_diff.gaps.json`（不放 `formal/vectors/`），支持 `direction: "compiler_lags" | "formal_lags"`；
   - `compiler_lags` 须绑定 [`docs/ledger/compiler.md`](../ledger/compiler.md) 的 `Dxxx` 或明确排期切片号（如 `S2.4`）；`formal_lags` 须绑定本单新建的 `docs/ledger/formal.md`（编号前缀 `FMxx`）；规范歧义登记 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md)（`G-xx`）并停单 `NEED_HUMAN`；
   - **双向棘轮收紧**：一旦某豁免格实测两边已一致，`formal_diff.ts` 必须立即非零退出报错，要求删去过期豁免。
3. **15 槽开类型极性与分极性健全性定理（附录 A.5 `R7` 最终定稿）**：
   - `predicateCases` **仅收录良构类型**（附录 A.6 `R8`：如无约束 `Vec<T>` 报 `E0515`、`Vec<[]i64>` 报 `E0203` 均属不良构，归入 `matrixCases`，良构开类型 `Vec` 须配 `<T: NonView>`）；
   - 15 个三态槽统一返回 `"yes" | "no" | "deferred"`，按极性分为：
     - `must`（8 槽，无约束 `T` 答 `"no"`）：`arenaStorable`、`send`、`sync`、`trivialCopy`、`uniqueMove`、`sharedValue`、`nonViewStrict`、`boxableStrict`；
     - `may`（1 槽，无约束 `T` 答 `"yes"`）：`needsDrop`；
     - `exact3`（6 槽，无约束 `T` 答 `"deferred"`）：`isView`、`treeOnly`、`domainBound`、`mayContainStrongGc`、`nonView`、`boxable`。
4. **`formal/docs/` 只读边界（Q4）**：独立验收核实 `df987bba`（`T-20261127-formal-f1-sync`）的结论直接写入本单验收报告与本单交接单末尾 `## 验收结论`，**不要修改 `formal/docs/` 下的历史文件**（亦与 `accept_rules.ts` 验收可写白名单一致）。

## 2. 第 0 步（`STEP0_IMPL`）要交的东西

1. **`A0` 扩展对账与 `df987bba` 逐条自查表**：
   - 对照 [`next/00 §1.7–§1.7.1`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)、[`next/04 §6.2`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)、`P-07 §3.3`、`P-33` 与 `S2.4-0 Q5`，复核 `df987bba` 对 `Predicates.lean` 的四项同步是否忠实无误；
   - **重点分诊 `A0` 已照出的差异项**：对含视图字段的名义结构体 `struct V { s: str }`，`arena V` / `arena(mut) V` 在编译器实测报 `E0327_ARENA_TYPE_NOT_STORABLE`（走 §1.7.1 矩阵第 1 列“值类型须 `ArenaStorable`”），而 `Predicates.lean` 因 `innerKind (.struct _ .str) = .view` 判 `E0203`（`heap V` 则确报 `E0203`）。第 0 步须逐字核对 `next/00 §1.7.1` 与 `next/04 §6.2` 给出 §3.3 分诊结论（属 `Predicates.lean` 对齐修正、编译器差异登记，还是规范歧义 `NEED_HUMAN`）；
   - 给出完整“15 槽 × 闭合/开类型对账表”与拟入 `formal_diff.gaps.json` 的初始条目清单（如 `gc(weak)? T` 源码/别名展开期 `E0353` 标 `compiler_lags, owner: "S2.4"`，`shared(atomic)` 标 `D95` 等）。
2. **结构设计卡**：
   - `Predicates.lean` 中 `Pred3` / `Storage5`（及可选受约束形参 `.paramNonView` / `.paramBoxable` 若纳入枚举）、`renderJennyType`、分层有界枚举集合（列明预估 `predicateCases` 与 `matrixCases` 条数）的设计；
   - 四组待证定理精确签名：`slot3_ground_exact`、`must_slot_subst_sound`、`may_slot_subst_sound`、`exact3_slot_subst_sound`；
   - `compiler/tools/formal_diff.ts` 固定夹具头（`PlainS`/`DropS`/`PlainE`/`DropE`/`Tr`/`Err`/别名）与失败关闭清单 `FC`（未知 `sty`、解析诊断非空、过期豁免、无效 `owner` 格式、空向量集等一律失败关闭）。
3. **`impact-predict` 代码块**：预期对 `.jn`/`.jni` 诊断零变化（若按实施 SOP §4.3 纳入编译器同触点小修，须精确列出预测变化）。
4. **`## 待裁定项`**：若有规范条文歧义集中列出；无则写“无”。

## 3. 要做什么

1. **Lean 4 三态求值、分极性健全性证明与确定性 JSON 导出**：
   - 在 [`formal/JennyCore/Predicates.lean`](../../formal/JennyCore/Predicates.lean) 新增结构化三态类型 `Pred3`、`Storage5`、15 槽求值函数，以及零 `sorry` 机器证明 `slot3_ground_exact`、`must_slot_subst_sound`、`may_slot_subst_sound`、`exact3_slot_subst_sound`；
   - 新增 `renderJennyType` 与确定性有界生成列表，在 [`formal/Main.lean`](../../formal/Main.lean) 支持 `lake exe jenny_proto --dump-f1-vectors` 向 stdout 输出规范化 JSON（无参数时保持原 `F0`/`F1`/`F2` 全量探针行为）；
   - 新建入库 [`formal/tools/audit_axioms.lean`](../../formal/JennyCore.lean)（覆盖全部既有 28 条 + 本单新增导出核心定理，仅依赖 `{propext, Classical.choice, Quot.sound}`），生成并提交 `formal/vectors/f1_predicates.json`。
2. **纯 Node 预言机差分器 `compiler/tools/formal_diff.ts` + 双向豁免表 + `E42`**：
   - 实现 `compiler/tools/formal_diff.ts`：进程内直接调用 [`predicates.ts`](../../compiler/src/verify/predicates.ts)（带 `typeAliases` 的 `baseIndex` / `withTypeParams`）与内存态 [`checkModule`](../../compiler/src/sema/check.ts)（`allowVnext = true`，配合 `resetCompilerState()`）逐条核验 `predicateCases` 与 `matrixCases`；支持 `--no-formal-lags` 开关；摘要行固定打印 `predicate X/X, matrix Y/Y (compiler_lags=M, formal_lags=N)`；
   - 新建 `compiler/tools/formal_diff.gaps.json`（仅放经第 0 步核实的真实滞后项，严格校验双向棘轮：已一致的豁免项必须报错拦截）；
   - 在 [`compiler/tools/regress.ts`](../../compiler/tools/regress.ts) 追加 `E42`（`形式化预言机差分`），同步更新 [`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md) §1 基线说明。
3. **新建形式化台账 `docs/ledger/formal.md`**：
   - 按 [`docs/ledger/README.md`](../ledger/README.md) §2 表格规范新建 `docs/ledger/formal.md`（编号前缀 `FMxx`），并在 `docs/ledger/README.md` §1 模块台账清单补一行索引。

## 必读

- [`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)（全文，重点 §3.1、§3.3、§4.1、§6、§7 及附录 A.5.1/A.6）；
- [`formal/JennyCore/Predicates.lean`](../../formal/JennyCore/Predicates.lean)、[`formal/Main.lean`](../../formal/Main.lean)、[`formal/docs/log/tasks/T-20261127-formal-f1-sync.md`](../../formal/docs/log/tasks/T-20261127-formal-f1-sync.md)；
- [`compiler/src/verify/predicates.ts`](../../compiler/src/verify/predicates.ts)、[`compiler/src/verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts)、[`compiler/tests/predicates/run_tests.ts`](../../compiler/tests/predicates/run_tests.ts)、[`compiler/tools/regress.ts`](../../compiler/tools/regress.ts)；
- [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)。

## 不做什么

- 不在本单写 `tools/formal_check.ts`、不改 `tools/preflight.ts` 或 `tools/orchestrator/`（全部归 `A2`）。
- 不修改 `formal/docs/` 下的历史文档。
- 不为凑绿门禁而在无规范依据的情况下篡改 `Predicates.lean` 或把未分诊差异塞进 `formal_diff.gaps.json`。

## 完成标准（实施方 G4 + 独立验收 G5）

1. **Lean 证明与导出零漂移**：
   - `cd formal && lake build` 退出码 `0`、0 warning；
   - `cd formal && lake exe jenny_proto` 退出码 `0`，全部探针通过；
   - `cd formal && lake env lean tools/audit_axioms.lean` 退出码 `0`，全部导出定理公理仅属 `{propext, Classical.choice, Quot.sound}`（无 `sorryAx`、无 `Lean.ofReduceBool`）；
   - `cd formal && lake exe jenny_proto --dump-f1-vectors` 输出与 `formal/vectors/f1_predicates.json` 逐字节一致。
2. **真实 CLI 入口与回归门禁**（协作规范 §4 第 5 条）：
   - 经真实命令行 `cd compiler && node tools/formal_diff.ts`、`node tools/regress.ts --only E42`、全量 `node tools/regress.ts` 及 `node tools/regress.ts --catalog` 全部退出码 `0`；`E42` 实测耗时记录入日志（预期 `< 1.5s`）；
   - `cd compiler && npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261127-formal-a1-f1-oracle --base origin/develop` 退出码 `0`（若仅在本地 `develop` 手动执行则 `--base develop`）；
   - 若第 0 步经确认顺带修改了 `compiler/src/`，从本批次号段 `[347645000, 347646000)` 取未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`（0/0 健全性缺陷）并登记于本批次 `fuzz_seeds.json`；未触及 `compiler/src/` 时免跑。
3. **3 刀撤回变异（在导出副本执行，结果写进日志）**：
   - 变异 1：翻转 `compiler/src/verify/predicates.ts` 中任一谓词分支 → `E42` 精准变红；
   - 变异 2：篡改 `formal/vectors/f1_predicates.json` 中任一格期望码/三态值 → `E42` 精准变红；
   - 变异 3：在 `formal_diff.gaps.json` 加入一条两边实际已一致的假豁免项 → `E42` 因棘轮规则精准变红。
4. **独立验收线专属必核项（落实 `R4`）**：
   - 独立验收线须一并审阅 `df987bba`（`F1` 规范同步）与本单新增定理/向量生成逻辑，核实无同义反复空定理、与现行规范逐条一致，并在本单验收报告中单列“对 `df987bba` 基线同步的独立复核结论”。

## 完成后

1. 补全任务日志 `docs/log/tasks/T-20261127-formal-a1-f1-oracle.md`（含设计卡 `FC` 行号对账、3 刀变异实测、`impact-predict`、“需留意事项”与“流程摩擦”），在本交接单末尾追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`），连同代码提交到工作分支（带 `[agy-code]` 前缀与 `Agent:`、`Task:` 尾标；编排模式下不要手动 `git push`）。
2. 编排模式下输出合法 `AgentReceipt` JSON 回执；手动模式下告知用户结果并移交 `claude-acceptance` 独立验收。

---

## 人工决策记录（Q1：第 0 步设计卡结构基本合格：触点齐全，没有平行状态表，FC-1～FC-12 失败关闭清单完整，impact-predi）

- **选择：** A（定为 E0327（推荐）：源码具体 arena ViewS / arena(mut) ViewS / arena (i64, str) 报 E0327；泛型别名代入（AliasArena1<ViewS>）保持编译器现状 E0305。Predicates.lean 按 F1-B5 修正，新登记一条 G-xx，把 next/00 §1.7.1 第 175 行与第 186 行的措辞留给后续规范同步单修订，带 step0_notes 进入编码。）；动作：resume（→ IMPLEMENTING）
- **拍板人与时间：** human，2026-11-28 01:11:39 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261127-formal-a1-f1-oracle/decisions/T-20261127-formal-a1-f1-oracle_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，分支 `orch/T-20261127-formal-a1-f1-oracle`（基线 `453aec67`）
- **主要提交：**
  - `3749b5a1` — `[agy-code] docs(tasks): 登记 T-20261127-formal-a1-f1-oracle 第 0 步基线复核与设计卡`
  - `388edc48` — `[agy-code] feat(formal): 落地 F1 分极性三态定理、派生向量与 E42 预言机门禁（A1）`
  - 收口文档提交见任务日志与分支最新提交
- **交付摘要：**
  1. `formal/JennyCore/Predicates.lean`：修复 `F1-B1`～`F1-B6`（落实用户裁定 Q1=A 及 `source`/`inst` 非对称），既有 28 条核心定理声明全未改；新增 `Pred3`、`Storage5`、`ParamBound` 与 15 槽分极性三态求值，零 `sorry` 证明 `bare_param_polarity_contract`、`slot3_ground_exact`、`must_slot_subst_sound`、`may_slot_subst_sound`、`exact3_slot_subst_sound` 共 5 条公开定理；新增 `renderJennyType` 与确定性 JSON 导出 `dumpF1VectorsJson`。
  2. `formal/Main.lean`、`formal/tools/audit_axioms.lean`、`formal/vectors/f1_predicates.json`、`formal/README.md`：支持 `--dump-f1-vectors`（未知参数与渲染失败均非零退出）；全仓 185 条公开定理公理审计仅依赖 `{propext, Classical.choice, Quot.sound}`；冻结导出 120 谓词 + 198 矩阵向量且与 live 导出逐字节一致。
  3. `compiler/tools/formal_diff.ts`、`compiler/tools/formal_diff.gaps.json`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md`：纯 Node 预言机差分器接入 `E42`，实现 `FC-1`～`FC-10`、精确码集合相等、对称台账状态核验与 `observed` 冻结双向棘轮；初始豁免 30 条（`compiler_lags` 20：`S2.4` 2 / `D95` 1 / `D126` ② 17；`formal_lags` 10：`FM01` 10；`predicateCases` 0 豁免）。
  4. `docs/ledger/formal.md`、`docs/ledger/README.md`、`docs/ledger/spec_gap_ledger.md`：新建形式化台账 `formal.md` 并登记 `FM01`；经 `ledger_seq.ts` 官方取号登记 `G-45`（覆盖 `next/00 §1.7.1` L175 与 L186 两处措辞）。
- **提交态实测（`git archive 388edc48` 导出副本）：**
  - `cd formal && lake build`：退出码 `0`（21/21，0 warning）；`lake exe jenny_proto`：F0 17/17、F1 103/103、F2 29/29 全过；`lake env lean tools/audit_axioms.lean`：185/185 仅标准公理；`diff -u` 零漂移；
  - `cd compiler && npm run typecheck`：0 错误；`node tools/formal_diff.ts`：`predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=10)`；`--no-formal-lags` 退出码 `1` 列出全部 10 条 `FM01`；`regress --only E42` `✅ 1.4s`；`regress --catalog` 309/309 一致；`regress --full --with-cli` **42/42 通过 + `E16x` 2545×6 差异 0**；
  - 3 刀撤回变异（含 `observed` 漂移共 4 组子变异）全部精准触发 `formal_diff.ts` 与 `E42` 退出码 `1`。
- **详细日志：** [`docs/log/tasks/T-20261127-formal-a1-f1-oracle.md`](../log/tasks/T-20261127-formal-a1-f1-oracle.md)

---

## 验收结论

- **结论：** 已验收
- **验收线 / 时间：** `claude-acceptance`，2026-11-28；验收对象 `1146c963`（merge-base `fae5badc`）
- **报告：** [`docs/tests/2026-11-27_formal_a1_f1_oracle_acceptance.md`](../tests/2026-11-27_formal_a1_f1_oracle_acceptance.md)；留出探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-27_formal_a1_f1_oracle_probes/`
- **门禁（主控事实块）：** `regress --full --with-cli` 42/42（`E42` `predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=10)`）、`--catalog` 一致、`impact_scan` 预测外变化 0；未触及 `compiler/src`，免跑 fuzz
- **Lean 侧（验收副本实测）：** `lake build` 21/21、0 warning；`jenny_proto` F0 17/17、F1 103/103、F2 29/29；`audit_axioms.lean` 185/185 只依赖标准公理；`--dump-f1-vectors` 与冻结向量逐字节一致
- **对抗：** 撤回变异 7 刀（编译器谓词分支、Q1=A 的 `E0327` 发码点、向量篡改、已关闭台账 owner、`FM01` 关闭、删豁免、Lean `needsDrop3` 不健全化）全部精准变红；失败关闭边界探针 26 项全部符合；向量集之外 51 格（20 谓词 + 31 矩阵）Lean 模型与编译器零失配
- **对 `df987bba` 的独立复核：** 四项同步方向正确，有三处漏同步（`F1-B1` `void` 的 ArenaStorable、`F1-B5` arena 复合视图码、`F1-B6` 实例化期 `E0305` 收口），本单均已修正并锁入向量；没有同义反复的空定理（详见报告 §5）
- **修法性质：** Lean 定义修正、分极性定理、`formal_diff.ts` / `E42` 均为根本解决；`matrixExpectedDiags` 的 `dynOptCascade` 是设计卡已公开的手写形状表（12 格级联双码），列为告知
- **台账：** 无新登记缺陷；`FM01` 状态轨迹补记实际 10 格；`FM01`、`G-45` 仍开放
- **需留意（摘要）：** ① `FM01` 卡片正文写的是 8 格，实际 10 格；② 级联双码靠手写形状表、定理不覆盖；③ 谓词侧豁免没有 `observed` 冻结；④ E42 不检查 Lean 与冻结向量是否同步（归 A2）；⑤ `SatBound` 多带 `treeOnly = false` 前提；⑥ E42 冷启动 2.0～3.8 秒，超过 `< 1.5s` 预期值；⑦ `G-45` 待规范同步单
