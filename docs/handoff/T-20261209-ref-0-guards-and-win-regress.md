# T-20261209-ref-0-guards-and-win-regress：`Ref-0` 补丁普查补盲、`SemaDiagnostic` 归位、Windows 回归脚本兼容与架构图纸抽检

- **来自 / 交给：** agy-design → agy-code（实施）→ claude-acceptance（独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-ref-wave0` 第 1 单，前置 `v0.2` 出口条件已全部满足 `33eed879`，重构计划 `v2` 已拍板定案）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-ref-0-guards-and-win-regress`）
- **必读：**
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §1、§4.1（`Ref-0` 规格）与附录 A（A.1 / A.2-3 / A.3-8）
  - [`docs/tests/patch_census.py`](../tests/patch_census.py)
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** 不适用（`step0_required: false`，触点彼此独立且边界清晰）。
- **落地的提案：** 无。

---

## 要做什么

本单为纯基础设施与轻量结构加固，**严禁改变任何语言语义、类型推导、借用检查或代码生成行为**：

1. **补齐 [`docs/tests/patch_census.py`](../tests/patch_census.py) 26,344 行源码监控盲区**：
   - 仿照现有 `decl_check_split_files()` 按目录动态扫描机制，把以下目录/文件的全部非生成 `.ts` 纳入默认普查范围（排除 `*.gen.ts`）：
     - `compiler/src/backend/c99/*.ts`
     - `compiler/src/backend/lower/*.ts`（覆盖既有 4 文件 + 新增 `abi.ts` / `cleanup.ts` / `layout.ts` / `mono.ts` 及未来子文件，避免重复计数）
     - `compiler/src/verify/gc/*.ts`
     - `compiler/src/verify/arena/*.ts`
   - 保持现有 CLI 接口（单目录 / 双目录差分对照）、Markdown 表格 7 列口径（`S / F / T / R / W / K / G`）与 `tools/preflight.ts` 第 8 项调用完全兼容；在导出副本上以真实命令行实跑单目录与双目录对照。
2. **`SemaDiagnostic` 纯类型定义归位**：
   - 新建 `compiler/src/diagnostics/sema_diag.ts`（零 `verify/` 依赖），将 `SemaDiagnostic` 接口定义从 `compiler/src/verify/ownership_checker.ts:138` 迁入该文件；
   - 更新 `compiler/src/verify/ownership_checker.ts` 以及全部导入 `SemaDiagnostic` 的模块（`sema/check.ts`、`verify/decl_check.ts`、`verify/decl_check/context.ts`、`verify/flow_summary.ts`、`verify/gc/gc_cycle_graph.ts`、`verify/gc/gc_policy.ts`、`verify/safe_attr.ts`、`verify/syntax_checker.ts`、`verify/type_wellformed.ts` 及对应测试/工具引用）改为直接从 `diagnostics/sema_diag.ts` 导入（`sema/check.ts` 对外重导出 `export type { SemaDiagnostic }` 可保持兼容，`ownership_checker.ts` 不留 `SemaDiagnostic` 转发壳）；
   - 确认 `compiler/tools/lower_import_guard.ts`（`E43`）与 `tsc --noEmit` 零违规、零错误。
3. **修平 Windows 本地 `regress.ts` 5 处脚本跨平台路径/后缀兼容断口**（保持 Linux 行为 100% 等价）：
   - `E12`（`compiler/tests/surface/spec_audit_tests.ts:234-235`）：Windows 下 `symlinkSync` 创建目录符号链接传 `"junction"`（非 Windows 维持默认）；
   - `E31`（`compiler/tests/core/typed_core_tests.ts`）：收集/比对相对路径与语料 ID 统一将 `\\` 归一为 `/`；
   - `E37`（`compiler/tools/state_scan.ts`）：`ts.createProgram` 文件路径与 `srcDir` 前缀裁剪统一归一 `/`（兼容 Windows 大小写/盘符与反斜杠）；
   - `E38`（`compiler/tools/check_perf_guard.ts`）：修复 Windows 路径传参/子进程或字符串转义导致的反斜杠问题；
   - `E49`（`compiler/tests/c99/{core_tests,domains_modules_tests,p0_safety_tests,p1a_lower_tests,p1b_codegen_tests}.ts`）：构造输出可执行文件路径时在 `process.platform === "win32"` 附加 `.exe` 后缀；`domains_modules_tests.ts` 的 `listBinarySymbols` 在 `nm` 缺失时兼容回退 `llvm-nm`（同 `c99_diff.ts` 口径）。
4. **顺手抽检核对 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)**（回应评审附录 A.3-8）：
   - 结合本单 `SemaDiagnostic` 迁出与 `patch_census.py` 扩展，快速核对 `compiler_architecture_guide.md` 中引用的文件路径与规则描述有无实质错漏；若有笔误一并顺手更正并在任务日志写明核对记录。

---

## 不做什么

- **不修改 `runtime/c99/`**（Wasm `rt_stack.c` 适配已按评审 A.2-3 移出本单）；
- **不改任何诊断码、文法、属性、内建表、语义检查或代码生成逻辑**；
- **不做台账/计划大归档**（`docs(archive)` 另走独立纯归档提交）。

---

## 完成标准

1. `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit` 与 `npx tsc -p tools/tsconfig.json --noEmit`（若存在）均 0 错误；
2. 真实 CLI 实跑 `python3 docs/tests/patch_census.py compiler` 与双目录对照，输出包含 `backend/c99/*`、`backend/lower/*`、`verify/gc/*`、`verify/arena/*`，无重复行、无报错；
3. `cd compiler && node tools/lower_import_guard.ts --self-test` 0 违规，`node tools/regress.ts --catalog` 0 漏登/多登，`node tools/docs_audit.ts` 0 失效链接；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` 通过，且 **`impact_scan` 四类差异全为 `0`**（本单只改基础设施，出现任何预测外诊断变化须停单排查）；
5. 撤回变异自证（在 `/tmp` 临时副本完成并清理，至少 2 刀）：① 在 `backend/c99/emit_expr.ts` 注入一条 `switch (x.kind)` 验证 `patch_census.py` 双目录对照 `W +1`；② 核验 `git grep "from.*ownership_checker" compiler/src/` 不再出现仅导入 `SemaDiagnostic` 的行；
6. 补全任务日志 `docs/log/tasks/T-20261209-ref-0-guards-and-win-regress.md`（写明提交态实测数字、修法性质、`impact-predict` 空变化预测、架构图纸抽检结果及 Linux 实测口径说明——Windows 50/50 由用户本机补验），并在本交接单末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent**：`agy-code`
- **提交**：`c9b04226`（`feat(compiler)` 主体实现与自测锁）、`4fa14a88`（`docs(rules)` 架构图纸抽检修订）、及本汇总与任务日志所在 `docs(tasks)` 提交
- **完成内容**：
  1. 扩展 [`docs/tests/patch_census.py`](../tests/patch_census.py) 为 `DYNAMIC_DIRS` 动态扫描，补齐 `backend/c99/*.ts`、`backend/lower/*.ts`、`verify/gc/*.ts`、`verify/arena/*.ts`（排除 `*.gen.ts`、去重防复计），默认普查覆盖 60 个文件（原 35 个）；
  2. 新建 [`compiler/src/diagnostics/sema_diag.ts`](../../compiler/src/diagnostics/sema_diag.ts) 承接 `SemaDiagnostic` 纯类型定义（零 `verify/` 依赖），更新 `ownership_checker.ts`（不留转发壳）及全部 9 处 `compiler/src/` 与 `compiler/tools/` 导入，`sema/check.ts` 保持类型重导出兼容；
  3. 修平 Windows 本地 `regress.ts` 5 处脚本兼容断口（`E12` `"junction"`、`E31` `corpus.ts` 与 `typed_core_tests.ts` 路径 `/` 归一、`E37` `state_scan.ts` `canonScanPath`/`relPosixPath` 跨平台盘符/斜杠归一、`E38` `check_perf_guard.ts` `--import` 改用 `pathToFileURL(preloadPath).href`、`E49` 5 份 `tests/c99/*.ts` 补 `win32` `.exe` 及 `domains_modules_tests.ts` `llvm-nm` 回退）；
  4. 抽检并修订 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) 7 处实质错漏与漂移（更正 `arena_elide.ts` 不随 `Ref-4b` 平移、删除过时“Arena 品牌”措辞、同步 `Ref-1d`、`sema_diag.ts`、告警码范围、`E43` 受管 `sema/` 口径与 `driver.ts` 行号）；
  5. 新增 [`tools/tests/ref0_guards_test.ts`](../../tools/tests/ref0_guards_test.ts)（先红 5/22 败 17 项 → 实现后 27/27 全绿）。
- **提交态实测**：
  - `node tools/orchestrator.ts verify`（@ `4fa14a88`，291.3s，已入账）：`preflight` 通过、`impact_scan` 四类差异全 `0`、`patch_census` 60 文件 `S=97 F=38 T=6 R=215 W=163 K=53 G=13`（7 列差分全 `0`）、`regress` **50 / 50**、`regress --catalog` 一致；
  - 导出副本 `spec_corpus.ts --cross-check`：**3216 条 × 5 遍 + CLI 壳 16 条差异 0**（50.8s）；
  - `tsc -p compiler/tsconfig.json --noEmit` 0 错、`tsc -p tools/tsconfig.json --noEmit` 0 错、`lower_import_guard.ts` 43 文件 0 违规（自检 37/37）、`docs_audit.ts` 264 文件 0 断链、`state_guard.ts` 16/16 一致（自检 27/27）、`ref0_guards_test` 27/27、`v0_2_friction_test` 27/27、`preflight_hooks_tickets_test` 209/209；
  - 导出副本撤回变异 3 刀全红（`emit_expr.ts` 注入 `switch (x.kind)` 报 `W +1`；`ownership_checker.ts` 补转发壳与 `state_scan.ts` 回退大小写归一均使 `ref0_guards_test` 失败）；`git grep "from.*ownership_checker" compiler/src/` 0 行导入 `SemaDiagnostic`；
  - Windows 本地 `regress.ts` 50/50 为**目标值（待实测）**，待合入后于用户 Windows 本机补测。
- **台账与详情**：无需更新台账；完整记录见任务日志 [`docs/log/tasks/T-20261209-ref-0-guards-and-win-regress.md`](../log/tasks/T-20261209-ref-0-guards-and-win-regress.md)。

---

## 验收结论

- **结论：** 已验收
- **验收 Agent：** `claude-acceptance`（2026-12-10）
- **报告：** [`2026-12-09_ref_0_guards_and_win_regress_acceptance.md`](../tests/2026-12-09_ref_0_guards_and_win_regress_acceptance.md)
- **依据：**
  - 主控实测：`regress --full` 50/50（`E16x` 3216 条 × 5 遍加 CLI 壳 16 条，差异 0），`--catalog` 一致；`impact_scan` 预测外变化 0；新种子 fuzz `847416000` / `847416001`（`--gc-fault`）健全性缺陷和审计缺陷都是 0；
  - 验收线复测：两份 tsc 都是 0 错误；`ref0_guards_test` 27/27；`E43` 0 违规；`state_guard` 一致；`docs_audit` 0 断链；`patch_census` 单目录 60 个文件、0 重复，双目录 7 列差分都是 0；`E37` 的 `scanState()` 输出与基线逐字节一致；
  - 撤回变异 11 刀：10 刀转红或被精准检出（包括 `emit_expr.ts` 注入后报 `W +1`），1 刀是等价变异（去掉 `dict.fromkeys` 后，`census()` 的 dict 仍会自动去重）；
  - 架构图纸 7 处更正，逐条对照 `registry.gen.ts` 和源码核实属实。
- **修法性质：** 4 项根本修复，图纸是一次性更正；没有补丁或临时措施。
- **台账与提案：** 交接单没有点名，本单不需要收尾。
- **告知：** Windows 本机 50/50 仍是目标值（待实测），合入后需要用户在本机补测；`E12`、`E31`、`E38`、`E49` 的自测锁只检查源码文本，没有在 Windows 上实际执行；`patch_census` 单目录绝对基线已上调到 60 个文件的口径。
