# 任务日志：T-20261207-orch-gc-fault-fuzz

> **任务**：承接 [`T-20261202-fuzz-gc-fault-ops`](../../handoff/T-20261202-fuzz-gc-fault-ops.md) 第二小单，在编排器 `tools/orchestrator/gates.ts`、`fuzz_replay.ts`、`types.ts`、`state_machine.ts` 接入 GC / 故障注入选开档 `fuzz.ts --gc-fault` 及 `rc_only` 策略重放透传
> **分支与提交**：`develop`（实现提交 `1e3a95e9`）
> **状态**：🔎 自检通过，待独立验收
> **修复性质**：**根本解决**（抽离唯一 `runOneFuzzPass` / `evalFuzzVerdict` / `renderFuzzSummaryLine` / `renderFuzzEvidence` 供常规档与 `--gc-fault` 选开档共用，新增单一触发真值源 `GC_FAULT_FUZZ_PATHS` 与 `shouldRunGcFaultFuzz`，并在 `fuzz_replay.ts` 忠实透传 `FC-7` 元数据；无临时补丁）

---

## 1. 交付清单与核心改动

| 文件 | 变更性质 | 核心内容 |
| :--- | :--- | :--- |
| [`tools/orchestrator/fuzz_replay.ts`](../../../tools/orchestrator/fuzz_replay.ts) | 修改 | `ReplayDefect` 新增可选 `gcPolicy`（`"cyclic" \| "rc_only" \| "forbid"`）与 `strictGcCycles`；`readManifest` 严格校验并保留该元数据（非法值失败关闭）；`judgeOne` 与 `judgeAudit` 透传至 `checkerVerdict` 与 `load`，与 `fuzz.ts` `FC-7` 口径 1:1 一致。 |
| [`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts) | 修改 | `BatchDefaults` 新增 `fuzz_gc_fault?: "auto" \| "on" \| "off"` 与 `fuzz_gc_fault_n?: number`（正整数 `1..20000`，缺省 `1000`），并在 `defaults` 与 `task.override` 两级校验。 |
| [`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts) | 修改 | 定义单一触发真值源 `GC_FAULT_FUZZ_PATHS`（`compiler/runtime/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/`、`compiler/tools/fuzz.ts`）与 `shouldRunGcFaultFuzz`；抽离统一 `runOneFuzzPass` / `evalFuzzVerdict` / `renderFuzzSummaryLine` / `renderFuzzEvidence`，在 `computeAcceptanceFacts` 按判定加跑 `fuzz.ts --gc-fault` 并独立分配种子、执行基线重放与审计分流，消除跨档 `all_baseline` 误判。 |
| [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts) | 修改 | 透传 `fuzzGcFault` / `fuzzGcFaultN` 至 `computeAcceptanceFacts`，记录 `t.measurements["fuzz_gc_fault"]`，两档独立种子统一落盘 `docs/tests/fuzz_seeds.json` 提交，并逐档处理 `all_baseline` 分流日志与硬红线。 |
| [`tools/tests/orch_gc_fault_fuzz_test.ts`](../../../tools/tests/orch_gc_fault_fuzz_test.ts) | 新建 | 新增 17 项单测与端到端测试，覆盖 schema 校验、`auto`/`on`/`off` 路径触发、`fuzz_replay` 透传 `rc_only`、`computeAcceptanceFacts` / `factsVerdict` / `renderFacts` 正常通过、硬红线拦截、`all_baseline` 放行与审计缺陷分流。 |
| [`docs/plan/todo.md`](../../plan/todo.md) | 修改 | 勾选 §3 `gates.ts` 接入 `--gc-fault` 选开档待办（注明附带可选的“任务 `MERGED` 后自动归档 `agy` 会话”未并入，按需另开）。 |

---

## 2. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 新增 `--gc-fault` 选开档与重放透传单测 | `node tools/tests/orch_gc_fault_fuzz_test.ts` | **17 / 17 通过**（先红后绿） |
| 编排器定向回归与 `buildDeltaSummary` 单测 | `node tools/tests/orch_regress_only_test.ts` | **16 / 16 通过** |
| 编排器既有 schema 单测 | `node tools/tests/orch_std_1_schema_test.ts` | **49 / 49 通过** |
| 现有待跑批次校验 | `node tools/orchestrator.ts validate B-20261207-{pre-c99-red-majors,p40-u32-hash}` | **均 PASS**（0 警告） |
| 核心文档体积与链接审计 | `node compiler/tools/docs_audit.ts` | **退出码 `0`**，失效链接 **0 个** |

> **实测环境透明度说明**：本机主工作区未安装 `compiler/node_modules`，因此本地未跑 `tsc`（所有改动均由 Node 24 原生 TS 运行实测通过，待编排/CI 环境复核 `E19` 类型检查）。
