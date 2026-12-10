# T-20261210-std-found-3-std-test-gates：`Std-Found-3` `tools/std_test.ts` 正式版硬门禁升档（C99 双字长 `C6` + `C5` 硬预算 + `R-Std-7` 零 CJK 门禁）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-std-found-3-5` 第 1 单，与并行批 `B-20261210-ref-c99-lower` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-std-found-3-std-test-gates`）
- **必读：**
  - [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §3.4（`Std-Found-3` 规格）
  - [`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（特别是 `R-Std-3` 硬件原语与 `max_allocs = 0` 硬预算、`R-Std-6` 双后端 64/32 位与零泄漏审计、`R-Std-7` 全英文零 CJK 正则判据 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`）
  - 现有运行器与契约：[`tools/std_test.ts`](../../tools/std_test.ts)、[`tools/std_test/cli.ts`](../../tools/std_test/cli.ts)、[`tools/std_test/runner.ts`](../../tools/std_test/runner.ts)、[`tools/std_test/types.ts`](../../tools/std_test/types.ts)、[`tools/std_test/report.ts`](../../tools/std_test/report.ts)、[`tools/std_test/perf_tags.ts`](../../tools/std_test/perf_tags.ts)、[`tools/README.md`](../../tools/README.md)
  - 既有单测与编排器衔接：[`tools/tests/std_test_test.ts`](../../tools/tests/std_test_test.ts)、[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)（`std_test_cmd` 调用约定）、[`compiler/src/backend/c99/index.ts`](../../compiler/src/backend/c99/index.ts)（只读复用稳定导出 `runC99BlueprintTests` 或经子进程调用 `compiler/src/jenny.ts` CLI）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-std-found-3-std-test-gates.md` 落盘设计卡，须明确：① **`C6` 原生 C99 双字长硬门禁**接口与执行策略（`preflight` / `accepting` 必跑 64 位 C99，开启 `--strict-handles` + `--rt-audit=alloc`，支持 `--c99-bits32=auto|on|off` 与 `--c99-sanitize=auto|on|off`：当宿主具备 32 位工具链或显式 `--c99-bits32=on` 时必跑 32 位真编译运行；缺失 32 位工具链时在报告中显式记为 `bits32_status: "skipped_no_toolchain"` 且当 `--c99-bits32=on` 时失败关闭、绝不静默跳过；`coding` 阶段默认可仅跑 `jrt` 或受显式参数控制以保快速反馈，同时与既有 `std_test_test.ts` 向后兼容）；② **`C5` 可声明硬预算守卫**的 `.jni` 蓝图头部元数据注释语法（唯一规范解析器，如 `<!-- std_test: max_allocs=0, max_scale_ratio=2.0 -->` 或同构 YAML/键值注释，支持通过 CLI 覆盖，同时严格兼容未声明硬预算的存量原型模块不破坏历史用例；超标时将 `gate_passed` 置为 `false` 并在终端摘要输出清晰脱敏诊断供编码环自愈）；③ **`R-Std-7` 零 CJK 字符静态门禁**（精准使用 `std_production_bar.md` 规定正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`，支持 `--check-english` / 对 `library/std/` 正式模块在 `preflight`/`accepting` 启用，且对尚未迁完的存量 `Prototype`/`Stub` 明确兼容规则与显式开关）；④ `StdStepReport` Schema 向后兼容扩展与 `tools/README.md` 同步清单；⑤ 并行零冲突守界确认（**绝不修改 `compiler/src/`、`library/`、`runtime/`、`.agents/`、`docs/ledger/`**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（纯标准库测试工具门禁增强）。

---

## 要做什么

将 `tools/std_test.ts`（及其 `tools/std_test/` 子模块）从“单 `jrt` 功能观测器”升格为满足 `R-Std-3`、`R-Std-6`、`R-Std-7` 的正式版硬门禁引擎：

1. **新增 `C6` 原生 C99 双字长与零泄漏硬门禁（落实 `R-Std-6`）**：
   - 在 `tools/std_test/` 新增独立 C99 门禁模块（如 `c99_gate.ts`），对目标 `.jni` 蓝图测试及 `--holdout` 外部留出探针执行原生 C99 编译运行（`entryOnly: true`、开启 `strictHandles` 与 `auditAlloc`，与 `jrt` 对照通过数、用例名与零内存存活，任一失败或用例数分叉即判 `C6` 失败、`gate_passed = false`）；
   - **64 位 + 32 位 + 消毒器档位策略**：
     - `preflight` 与 `accepting` 默认必跑 **C99 64 位**（可用 `--no-c99` 仅在显式调试或旧单测兼容时关闭）；
     - 支持 `--c99-bits32 <auto|on|off>`（默认 `auto`：自动探测当前宿主是否具备 32 位 C 工具链，具备则必跑 `--target-bits=32` 原生编译运行，缺失则在报告里显式记录 `bits32_status: "skipped_no_toolchain"`；传 `on` 且无 32 位工具链时必须**失败关闭**退出码 1）；
     - 支持 `--c99-sanitize <auto|on|off>`（Linux 支持时开启 `address,undefined`；`on` 时不支持则失败关闭）。
2. **升级 `C5`（`JrtProfiler`）为可声明硬预算守卫（落实 `R-Std-3`）**：
   - 在 `tools/std_test/` 实现唯一的蓝图预算头解析器（从目标 `.jni` 头部元数据注释或显式 CLI `--max-allocs <n>` / `--max-scale-alpha <f>` / `--max-step-ratio <f>` 解析硬预算，如 `max_allocs = 0`、规模探针幂律指数或步数倍率上限）；
   - 仅当目标蓝图或 CLI 显式声明了硬预算时，将超标升级为**硬门禁失败（`gate_passed = false`、退出码 1）**并输出可回喂 `compiler_loop` 自愈的脱敏诊断（列明超标用例名、实测分配数/步数与预算上限）；未声明硬预算时严格保持既有“只记录 `perf_notes` 不阻断退出码”向后兼容行为。
3. **新增 `R-Std-7` 全英文零 CJK 静态门禁**：
   - 扫描目标模块 `.jni` 与 `.jn` 源码是否命中 `std_production_bar.md` §2 规定的 CJK 与全角标点正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`；
   - 支持 `--english-only <auto|on|off>`（`on` 时命中即判失败并精确报告文件、行号与首处片段；`auto` 下自动依据目标蓝图元数据或 `CHECKLIST.md` 标记为 `Frozen-Blueprint`/`Production` 时强制拦截，`Stub`/`Prototype` 仅记录提示不误杀存量原型）。
4. **报告 Schema、文档与自动化验证**：
   - 向后兼容扩展 `StdStepReport`（`tools/std_test/types.ts`、`report.ts`）并同步更新 [`tools/README.md`](../../tools/README.md)；
   - 在 [`tools/tests/std_test_test.ts`](../../tools/tests/std_test_test.ts) 补齐 `C6`（真 C99 64 位通过与失败拦截、`bits32=on` 缺失工具链失败关闭、双后端分叉拦截）、`C5`（`max_allocs=0` 放行零分配、拦截意外 `Vec` 分配、步数倍率拦截慢循环、无预算保持兼容）与 `R-Std-7`（英文通过、中文注释/中文测试名精准拦截）全套自动化测试；
   - 经真实 CLI `node tools/std_test.ts ...` 在临时样例模块上实跑端到端正反例验证，确保 `tools/tests/` 全部既有工具测试（含 `orchestrator_std_factory_test.ts`、`orch_std_frozen_jni_test.ts`）零破坏。

---

## 不做什么

- **并行零冲突红线**：**绝不修改 `compiler/src/`、`compiler/runtime/`、`runtime/c99/`、`library/`、`.agents/`、`docs/ledger/`**（`compiler/src/backend/c99/` 与 `lower/` 由并行批 `B-20261210-ref-c99-lower` 独占；调用 C99 请只读复用 `compiler/src/backend/c99/index.ts` 稳定导出或子进程跑 `compiler/src/jenny.ts`）；
- 不修改现有 `library/std/` 任何模块内容或 `CHECKLIST.md`（第一批正式版 `.jni` 冻结在下一阶段人工交互会话开展）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-std-found-3-std-test-gates.md` 并通过 `STEP0_REVIEW`；
2. `tools/tests/std_test_test.ts` 与全部 `tools/tests/*_test.ts`（含编排器全套单测）100% 通过；
3. 真实 CLI 端到端实测验证：① 合法纯英文零分配模块跑 `node tools/std_test.ts <tmp_mod> --stage preflight --english-only on --max-allocs 0` 在 `jrt` + C99 64 位双端全绿（退出码 0，JSON 报告含 `c6`/`c5_budget`/`english_gate` 字段）；② 故意违反 `max_allocs=0`、混入中文注释或制造 C99 契约/断言失败时退出码严格为 1 且诊断清晰；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过；
5. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 撤回 `C6` 对 C99 失败的 `gate_passed = false` 传导 → `std_test_test.ts` 变红；② 撤回 `C5` `max_allocs` 硬拦截 → `std_test_test.ts` 变红；③ 撤回 `R-Std-7` CJK 正则拦截 → `std_test_test.ts` 变红；
6. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-10）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 补充 1（C5 不许因缺数据放行）：设计卡 §2.2 B 写的 `entry.targetInclusive?.t1.totalSemanticAllocs ?? 0` 和 `t2.abstractSteps ?? 0` 会在缺数据时放行（runner 只在 `o.profile !== undefined` 时写入 perTestEntries；profiler 在目标模块键解析为空时 targetInclusive 为 null）。改为：只要硬预算生效，任一蓝图用例缺 profile 或 targetInclusive 为 null，就记一条“预算无法验证”违规并判失败；同时校验每个蓝图用例都有对应计数条目，条数不等也判失败。新增对应单测，撤回变异计划补 M5：恢复 `?? 0` 后 std_test_test.ts 须变红。
- 补充 2（成熟度只认一个权威来源）：library/std/ 下的目标以 CHECKLIST.md 的 Tier 为准；.jni 头部的 `tier=` 只能和它一致或更严，不能往宽松方向改（例如 CHECKLIST 写 Production、头部写 Prototype 时，按更严的一方强制拦截，并在 english_gate 报告里同时记下两个来源的取值）。`tier=` 头部覆盖只对 library/std/ 以外的模块生效。9c 补一条“头部想往宽松改但被拦下”的单测。
- 补充 3（assert 对拍按计数比）：把 assert 归一化成 `assert@L<line>` 后，按多重集合比较（同一个键要比出现次数），不要用普通 Set 去重，免得同一行有多个 assert 时互相掩盖；7e 补同一行两个 assert 的用例。
- 补充 4（32 位跳过不能静默）：bits32_status 为 skipped_no_toolchain 时，preflight/accepting 的终端摘要必须单独打一行醒目提示，不能只写在 JSON 里（对应计划 §3.4“绝不静默跳过”）；tools/README.md 第 6 节注明：按 R-Std-6 升 Production 时，必须在有 32 位工具链的宿主上用 `--c99-bits32 on` 跑。
- 补充 5（CLI 放宽预算要可审计）：c5_budget 对每个预算键同时记下蓝图头部声明的值、CLI 传入的值和最终生效的值，以及取值来源；CLI 比蓝图声明更宽时（例如 8b 的 `--max-allocs 10` 盖掉 `max_allocs=0`），终端摘要要打出覆盖提示。
- 补充 6（临时措施要登记）：仓外 holdout 的 C99 分段装配和 assert 名归一化，在任务日志里按实施 SOP §4.1 标成临时措施，写明退役条件（compiler/src 解禁后由编译器提供包覆盖入口和统一的 assert 用例名）。本单不得改 docs/ledger/，所以在交接单完成汇总里列为“合入后待登记台账”。
- 确认项答复：① assert 归一化口径同意，按补充 3 用多重集合比较；② jrt 已超时就跳过 C6 并判失败，同意；③ 32 位档的 sanitizer 单独探测，auto 档按探测结果开、on 档不支持就失败关闭，同意；④ 唯一键集定为 max_allocs / max_steps / max_scale_alpha / max_step_ratio / tier，未知键失败关闭、不设 max_scale_ratio 别名，同意（交接单里那几个键名本来就是“如”字举例，以“要做什么”一节和完成标准为准）；`max_step_ratio = steps(N_max) / max(1, steps(N_min))` 同意；⑤ coding 阶段只执行 max_allocs / max_steps、规模类预算只在 preflight/accepting 执行并对无探针失败关闭，同意；⑥ library/std/ 下未登记模块按正式版拦截、仓外模块在 auto 档不拦，同意（R-Std-7 本就要求 library/std/ 全部文件用英文），等级来源冲突按补充 2 处理。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施提交**：`4476e5c4`（`feat(tools): Std-Found-3 std_test 正式版硬门禁升档`；第 0 步设计卡 `4cb69746`）
- **改动范围与红线守界**：仅修改/新增 `tools/std_test.ts`、`tools/std_test/{types,cli,budget,english_gate,c99_gate,runner,report}.ts`、`tools/tests/std_test_test.ts`、`tools/README.md` 及本单日志与交接单；`compiler/src/`、`compiler/runtime/`、`runtime/c99/`、`library/`、`.agents/`、`docs/ledger/` 均为 **0 改动**。
- **完成内容（含第 0 步核对补充 1～6 全部落实）**：
  1. **`C6` 原生 C99 双字长与零泄漏硬门禁**（`tools/std_test/c99_gate.ts`）：`preflight`/`accepting` 默认必跑 C99 64 位（`--strict-handles` + `--rt-audit=alloc` 零存活 + Linux ASan/UBSan），支持 `--c99`/`--no-c99`、`--c99-bits32=auto|on|off`（缺失时 `auto` 显式记 `skipped_no_toolchain` 并单行醒目提示、`on` 失败关闭）、`--c99-sanitize=auto|on|off`（64/32 位独立探测）、多重集合 `assert@L<line>` 双端对拍与仓外 `--holdout` 原生运行；`jrt` 超时短路跳过原生死循环并显式失败关闭。
  2. **`C5` 可声明硬预算守卫**（`tools/std_test/budget.ts`）：唯一蓝图头部 `<!-- std_test: ... -->` 解析器（白名单 `max_allocs`/`max_steps`/`max_scale_alpha`/`max_step_ratio`/`tier`，未知键失败关闭）+ CLI 覆盖与放宽审计提示；缺 `profile` 或 `targetInclusive === null` 失败关闭（绝不按 0 放行）；未声明硬预算时严格保持既有纯记录零拦截向后兼容；`coding` 阶段输出脱敏蓝图级自愈诊断且不泄规模探针。
  3. **`R-Std-7` 全英文零 CJK 静态门禁**（`tools/std_test/english_gate.ts`）：精确正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`，支持 `--english-only <auto|on|off>`（兼 `--check-english`）；`library/std/` 以 `CHECKLIST.md` 为单一权威等级、头部 `tier=` 只能一致或更严（防放宽拦截并双源记账），存量 `Stub`/`Prototype` 放行提示，未登记 `library/std/` 模块默认按正式版拦截。
  4. **Schema 与文档同步**：向后兼容扩展 `StdStepReport`（新增 `c5_budget`、`c6`、`english_gate`）并同步 `tools/README.md` 第 6 节（注明 `R-Std-6` 升 `Production` 须在具备 32 位工具链的宿主上跑 `--c99-bits32 on`）。
- **提交态实测验证**：
  - `tsc -p tools/tsconfig.json --noEmit`：**0 错误**；
  - `tools/tests/std_test_test.ts`：**39 / 39 通过**（G2 先红 `26 / 35` → 实现后 `39 / 39`）；
  - 全部 `tools/tests/*_test.ts`：**19 / 19 套件通过**（含 `orchestrator_std_factory_test.ts` 14/14、`orch_std_frozen_jni_test.ts` 24/24；`orch_verify_and_cache_test.ts` 清除宿主编排环境变量后 38/38）；
  - 真实 CLI 端到端实测：合法纯英文零分配模块退出码 `0`（JSON 含 `c6`/`c5_budget`/`english_gate`、`audit_live_allocs = 0`）；违反 `max_allocs=0` / 混入中文注释 / 制造 C99 断言失败退出码均为 `1`；
  - 撤回变异自证（`/tmp` 导出副本，**5 / 5 击杀**）：`M1`（C6 失败传导）、`M2`（C5 `max_allocs` 硬拦截）、`M3`（R-Std-7 CJK 拦截）、`M4`（`bits32=on` 缺链失败关闭）、`M5`（`targetInclusive=null` 恢复 `?? 0` 放行）全部令 `std_test_test.ts` 变红；
  - `node tools/orchestrator.ts verify`（提交 `4476e5c4`）：`preflight` 通过、`regress` **`50 / 50`**、`regress --catalog` 一致、`impact_scan` 0 预测外变化；
  - `node compiler/tools/docs_audit.ts`：**0 失效链接（272 文件）**。
- **合入后待登记台账（核对补充 6）**：本单严守不改 `docs/ledger/` 红线，以下 2 项工具侧临时适配待本单合入 `develop` 且 `compiler/src/` 解禁后补登台账并按退役条件收敛至编译器：① 仓外 `--holdout` 探针 C99 分段检查装配（`tools/std_test/c99_gate.ts:183-268`，待 `prepareCheckedCoreProgram` 提供官方包覆盖入口后退役）；② `BlueprintAssert` 双端用例名行号归一化（`tools/std_test/c99_gate.ts:57-70`，待编译器统一 `jrt`/`C99` 裸 `assert` 命名后退役）。
- **详细任务日志**：[`docs/log/tasks/T-20261210-std-found-3-std-test-gates.md`](../log/tasks/T-20261210-std-found-3-std-test-gates.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance`，2026-12-10；验收对象 `a669cee2`；报告 [`2026-12-10_std_found_3_std_test_gates_acceptance.md`](../tests/2026-12-10_std_found_3_std_test_gates_acceptance.md)；留出探针 [`run_probes.sh`](../tests/2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh)
- **门禁**：`regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0（主控实测）；验收线复测 `std_test_test.ts` 39/39、`tools` tsc 0 错误、`orchestrator_std_factory_test` 14/14、`orch_std_frozen_jni_test` 24/24；红线目录 0 改动。
- **退回原因**：
  1. **失败开放（本单引入）**：`<!-- std_test: max_allocs=0 -->` 写在首个代码围栏之后（探针 H03），或头部注释缺少闭合 `-->`（H05）时，预算被静默丢弃，实现有分配也以退出码 0 放行；
  2. **漏测**：撤回蓝图 `checkBackendParity` 接线（W2）、撤回 `max_allocs=0` 规模点零分配校验（W7）、把多重集合改成 Set 去重（W8）后，`std_test_test.ts` 仍然 39/39 全绿。
- **返工清单**（详见报告 §6）：
  - R1：`budget.ts#parseBlueprintHeaderMeta` 对“围栏后出现 `<!-- std_test` 标记”和“头部标记未闭合”两种情况记 `parse_errors` 并失败关闭；补单测，同步 `tools/README.md` 第 6 节；
  - R2：用伪造 `jrtTestRecords` 调 `runC6C99Gate`，锁住双端分叉接线（必须击杀 W2）；
  - R3：补 `preflight` 规模点分配被 `max_allocs=0` 拦截的端到端用例，并验证 `coding` 阶段不执行、不泄题（必须击杀 W7）；
  - R4：`7e` 补“总数和通过数相等、各键计数分布不同”的反例（必须击杀 W8）；
  - R5：在 `/tmp` 副本重跑 W2 / W7 / W8 和 R1 的撤回自证，日志补实测数字。
- **返工方须在本文末尾追加 `## 完成情况汇总（返工）`**（`preflight` 第 2 项按该标题识别）。
- **台账**：本轮结论为退回，不追加台账；两项临时措施（仓外 holdout C99 分段装配、`BlueprintAssert` 用例名归一化）留到复核轮验收通过时，由验收线登记 `T` 号。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **返工实现提交**：`c5df73ba`（`feat(tools): Std-Found-3 返工收口 R1–R4`，仅改 `tools/std_test/budget.ts`、`tools/README.md`、`tools/tests/std_test_test.ts`，红线目录继续 0 改动）
- **返工清单 R1–R5 逐项收口**：
  1. **R1（修复 H03 / H05 失败开放）**：`tools/std_test/budget.ts#parseBlueprintHeaderMeta` 拆出 `header` 与 `afterFence`，对首个代码围栏之后出现 `<!--\s*std_test\b` 标记及头部残留未闭合（或漏冒号）`<!--\s*std_test\b` 均记 `parse_errors` 并失败关闭（退出码 `1`，诊断写明“预算标记必须位于首个代码围栏之前”）；补单测 `8f` 并同步更新 `tools/README.md` 第 6 节；
  2. **R2（锁住 W2）**：新增 `7f`，对真实模块及留出探针调用 `runC6C99Gate` 并传入伪造 `jrtTestRecords`（多用例 / 改名 / 翻转通过态 / 留出改名），断言 `report.passed === false`、`bits64.parity_mismatches` 非空、`failures` 含“双端分叉”；
  3. **R3（锁住 W7）**：新增 `8g`（H04 形状），验证 `max_allocs=0` 下蓝图零分配但 `@N=` 规模点分配时 `preflight` 返回 `1` 且 `violations` 含 `scope=scale` & `metric=max_allocs`，同一夹具 `coding` 返回 `0` 且终端不泄规模探针名；
  4. **R4（锁住 W8）**：`7e` 补总数(3)、通过数(3)与去重键集合均相等但键频次分布不同的反例（`{L10, L10, L12}` vs `{L10, L12, L12}`），彻底击杀 Set 去重变异；
  5. **R5（撤回自证与全量验证）**：
     - 返工 G2 先红：`41 / 42`（`8f` 复现 H03 失败）；
     - `tsc -p tools/tsconfig.json --noEmit`：**0 错误**；
     - `tools/tests/std_test_test.ts`：**42 / 42 通过**；
     - 验收留出探针 `run_probes.sh`：**18 / 18 OK（`TOTAL_MISMATCH=0`）**；
     - `/tmp` 导出副本 5 刀返工撤回变异 **5 / 5 击杀**：`W2`（`7f` 红）、`W7`（`8g` 红）、`W8`（`7e` 红）、`R1-H03`（`8f` 红）、`R1-H05`（`8f` 红）；
     - `node tools/orchestrator.ts verify`（提交 `c5df73ba`，291.4s）：`preflight` 通过、`regress` **`50 / 50`**、`regress --catalog` 一致、`impact_scan` 0 预测外变化。
- **台账**：两项临时措施留待复核通过时由验收线统一登记 `T` 号（本单继续严守禁改 `docs/ledger/` 红线）。
- **详细记录**：[`docs/log/tasks/T-20261210-std-found-3-std-test-gates.md`](../log/tasks/T-20261210-std-found-3-std-test-gates.md) §11。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-10；验收对象 `fb6967cd`（返工实现 `c5df73ba`）；报告 [`2026-12-10_std_found_3_std_test_gates_acceptance_rework.md`](../tests/2026-12-10_std_found_3_std_test_gates_acceptance_rework.md)
- **门禁**：`regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0（主控实测）；验收线复测 `std_test_test.ts` 42/42、`tools` tsc 0 错误；留出探针 H01–H16 全部符合期望（`TOTAL_MISMATCH=0`）。
- **返工核对**：R1（围栏后 / 未闭合 / 漏冒号的预算标记失败关闭）属根本修复；R2–R4 补锁后，撤回变异 W2、W2b、W7、W8、W9、W10 共 6 刀全部被击杀。
- **修法性质**：`C5` / `C6` / `R-Std-7` 三个门禁都是根本实现；仓外 holdout C99 分段装配、`BlueprintAssert` 用例名归一化两项是临时措施，已登记台账 **`T23`** / **`T24`**（`docs/ledger/compiler.md` 临时措施表；代码里的 `// TEMP` 标注待退役单或下一张碰 `c99_gate.ts` 的单补挂）。
- **告知**：没有 32 位工具链的宿主，真 32 位尚未闭环；`.jni` 正文里出现 `<!-- std_test` 字样一律判失败（保守口径）；`preflight` / `accepting` 现在默认跑 C99 64 位和 ASan/UBSan。
