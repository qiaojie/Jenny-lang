# T-20261210-std-found-3-std-test-gates：`Std-Found-3` `tools/std_test.ts` 正式版硬门禁升档（C99 双字长 `C6` + `C5` 硬预算 + `R-Std-7` 零 CJK 门禁）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-std-found-3-5` 第 1 单，与并行批 `B-20261210-ref-c99-lower` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-std-found-3-std-test-gates`）
- **必读：**
  - [`docs/plan/2026-12-08_std_foundation_remediation_plan.md`](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.4（`Std-Found-3` 规格）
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
