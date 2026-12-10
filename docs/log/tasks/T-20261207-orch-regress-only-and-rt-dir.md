# 任务日志：T-20261207-orch-regress-only-and-rt-dir

> **任务**：按用户拍板的方案 A，将 `libjenny_rt` 纯 C 运行时目录从 `compiler/runtime/c99/` 迁至顶层 `runtime/c99/`（面向未来 `v1.0` 自举解耦并天然避开 `FUZZ_DIRS`），并在编排器中实现失败关闭（fail-closed）的定向回归开关 `regress_only`，同步配入 `B-20261207-c99-1-runtime` 及 C99 规划/交接文档
> **分支与提交**：`develop`（代码与文档变更 `e97bdfdf`）
> **状态**：自检通过，待独立验收（或按工具轨直接投入首批运行验证）
> **修复性质**：**根本解决**（在编排器类型校验、门禁判定、状态机与单测层引入结构化 fail-closed `regress_only` 机制并统一运行时目录架构，非临时补丁）

---

## 1. 交付清单与核心改动摘要

| 文件 | 变更性质 | 核心内容 |
| :--- | :--- | :--- |
| [`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts) | 修改 | 新增 `BatchDefaults.regress_only?: string[]` 与 `validateRegressOnly`（校验 `/^E\d+$/`、去重、非空），并在 `defaults` 与 `task.override` 两级强制与 `skip_regress: true` 互斥。 |
| [`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts) | 修改 | 新增 `regressOnlyDecision`（复用 `isRegressNeutralPathWith` 实行 fail-closed 判定）、`regressOnlySwitchVoidText` 与 `RegressFullMode = "fast" | "full" | "only"`；`runPreflightGate` 与 `computeAcceptanceFacts` 在定向生效时运行 `node tools/regress.ts --only <ids>` 与 `--catalog`（**不污染**全量 `regressCache`），一旦改动命中 `regress_affecting_paths` 或改动集为空立即自动回退全量 `regress` 并产出作废告警。 |
| [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts) | 修改 | 在 `VERIFY`、`PREFLIGHT`、`ACCEPTING` 三处接入 `regressOnly: d.regress_only`，记录 `t.measurements["regress_only"]` 并正确清理旧键，补充清晰步骤日志。 |
| [`tools/tests/orch_regress_only_test.ts`](../../../tools/tests/orch_regress_only_test.ts) | 新建 | 新增 15 项校验与端到端单测，覆盖合法/非法 `regress_only`、去重、与 `skip_regress` 互斥、`regressOnlyDecision` 放行/回退判定，以及 `runPreflightGate` / `computeAcceptanceFacts` 的定向生效与触及 `compiler/src/` 失败关闭回退全量行为。 |
| [`docs/orchestrator/batches/B-20261207-c99-1-runtime/batch.json`](../../orchestrator/batches/B-20261207-c99-1-runtime/batch.json) | 修改 | 配置 `regress_only: ["E19", "E37", "E43", "E48"]` 与 `regress_affecting_paths: ["compiler/src/", "library/", "docs/design/specs/reference/"]`，并将任务提示与验收范围路径切至顶层 `runtime/c99/`。 |
| [`docs/orchestrator/batches/B-20261207-c99-1-runtime/plan.md`](../../orchestrator/batches/B-20261207-c99-1-runtime/plan.md) | 修改 | 同步更新目录路径为 `runtime/c99/` 及定向回归门禁口径说明。 |
| [`docs/handoff/T-20261207-c99-1a-rt-core.md`](../../handoff/T-20261207-c99-1a-rt-core.md) | 修改 | 将 C99 运行时源码路径全面更新为 `runtime/c99/`，明确定向门禁（`E19`/`E37`/`E43`/`E48`）与失败关闭条件。 |
| [`docs/handoff/T-20261207-c99-1b-rt-gc.md`](../../handoff/T-20261207-c99-1b-rt-gc.md) | 修改 | 同上，全面更新为 `runtime/c99/` 并对齐定向回归门禁口径。 |
| [`docs/handoff/T-20261207-p40-u32-hash.md`](../../handoff/T-20261207-p40-u32-hash.md) | 修改 | 同步正文中的跨文件引用路径 `runtime/c99/`。 |
| [`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) | 修改 | 将全篇 `libjenny_rt` 源码目录统一由 `compiler/runtime/c99/` 改为顶层 `runtime/c99/`（注明面向自举解耦及避开 TS `jrt` fuzz 路径）。 |

---

## 2. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 定向回归专项单测与端到端测试 | `node tools/tests/orch_regress_only_test.ts` | **15 / 15 通过**（退出码 `0`） |
| 编排器既有 schema 单测回归 | `node tools/tests/orch_std_1_schema_test.ts` | **49 / 49 通过**（退出码 `0`） |
| `B-20261207-c99-1-runtime` 批次校验 | `node tools/orchestrator.ts validate B-20261207-c99-1-runtime` | **PASS**（退出码 `0`；1 条预期非阻塞 `[WARN]` 提示 `regress_affecting_paths` 未包含 `compiler/`——有意收窄至 `compiler/src/` 以使 `compiler/tests/c99_rt/` 保持快速定向门禁） |
| `B-20261207-p40-u32-hash` 批次校验 | `node tools/orchestrator.ts validate B-20261207-p40-u32-hash` | **PASS**（退出码 `0`，0 条警告） |
| 核心文档链接与体积审计 | `node compiler/tools/docs_audit.ts` | **退出码 `0`**（失效链接 `0` 个） |

> **实测环境透明度说明**：
> 1. 本次本地工作区未安装 `compiler/node_modules`（未执行 `npm ci` 以避免改动本地依赖环境），因此未在本地直接运行 `tsc` 类型检查；`tools/orchestrator/*.ts` 与新增测试均由 Node 24 原生 TS strip-types 直接执行通过，待编排器或 CI 在安装依赖的环境内复核 `E37` 完整类型检查。
> 2. Windows 主机运行既有 `tools/tests/orch_verify_and_cache_test.ts` 时出现 3/33 失败，根因为该旧测试第 413 行调用 `bash -lc "git archive ... | tar -x -C \"C:\\...\""` 在 Windows 盘符路径下失效（与本次 `regress_only` 改动无关）；本次新建的 `orch_regress_only_test.ts` 使用跨平台纯 Node `exportArchive` 覆盖了完整 `runPreflightGate` 与 `computeAcceptanceFacts` 端到端链路并全量通过。

---

## 3. 后续行动

- 本地 `develop` 已落盘 `P-40` 首批与 `C99-1` 纯 C 运行时首批交接单、批次配置及定向门禁能力（未推送远端）。
- 待用户推送 `develop` 后，即可直接启动并行批次：
  - 车道 2（纯 C 运行时，走定向快速门禁）：`node tools/orchestrator.ts run B-20261207-c99-1-runtime`
  - 车道 1（`P-40` 32 位哈希切流，走全量门禁）：`node tools/orchestrator.ts run B-20261207-p40-u32-hash`（建议待 `Slice C-4` 合入后或按编排计划错峰启动）
