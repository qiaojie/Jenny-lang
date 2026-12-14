# 任务日志：`T-20261207-impact-scan-perf-probes-and-key`

- **目的**：根治 `T-20261207-c99-1b-rt-gc` 在 `PREFLIGHT` 阶段触发 `impact_scan` 1800s 超时的全仓阻断（用户拍板**方案 A**：保留 `docs/tests/` 常规留出探针作为回归防线，精准治理压测大探针与 `impactTreeKey` 缓存键）。
- **修法性质**：根本解决（零临时补丁）。
- **改动清单**：
  1. `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/`：移除由 `gen_probes.mjs` 自动生成的 42 个 `N=300/900` 深链压测 `.jn`/`.jni` 静态文件（保留 `gen_probes.mjs`、`decl_only.ts`、`run_probes.sh` 与 13 个手写小探针 `m01`～`m13`），补充 `README.md` 说明按需复现步骤，并更新 `docs/orchestrator/batches/B-20261205-slice-c-solver/plan.md` 对应链接。
  2. `compiler/tools/impact_scan.ts`：`SKIP_DIRS` 增加 `perf_probes`（排除压测样本目录），并增加双树同键（`baseCacheFile === curCacheFile`）去重复用逻辑，冷缓存时仅扫描单侧并以全 `jobs` 分片落盘缓存。
  3. `tools/lib/neutral_paths.ts`：新增 `isImpactScanExcludedPath` / `isImpactTreeInputPath`，将 `impactTreeKey` 收窄到真正影响 `check_file.ts` 诊断输出的输入集合（`compiler/src/`、`compiler/{package,tsconfig}.json`、`compiler/tools/impact_scan.ts`、`library/` 及非排除 `.jn`/`.jni`/`.toml`）；`isImpactNeutralPath` / `formalCacheUsable` 口径保持不变。
  4. `docs/rules/acceptance_sop.md`：在 §3 补充“性能 / 压测类大探针规范”（只提交生成器或放进 `perf_probes/`，不静态提交大规模生成 `.jn`）。
  5. `tools/tests/orch_verify_and_cache_test.ts`：新增 `[9]` 组 3 项断言覆盖收窄缓存键、`perf_probes/` 排除与双树同键冷跑复用；顺带补齐 `tools/tests/orch_regress_only_test.ts` 既有的 `WorkerRunner.runAgent` mock 字段。
- **提交态实测**：
  - `npx --prefix compiler tsc -p tools/tsconfig.json --noEmit`：0 错误
  - `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit`：0 错误
  - `node tools/tests/orch_verify_and_cache_test.ts`：36 / 36 通过
  - `node tools/tests/orch_regress_only_test.ts`：15 / 15 通过
  - `node tools/tests/orchestrator_v1_1_test.ts`：242 / 242 通过
  - `node compiler/tools/docs_audit.ts --all`：失效链接 0 个（243 个文件）
