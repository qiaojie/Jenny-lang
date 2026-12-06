# T-20261206-regress-efficiency-batch2：回归效率优化第 2 批（去单测子进程冷启 + 全仓共享检查束）

- **任务 ID**：`T-20261206-regress-efficiency-batch2`
- **日期**：2026-12-06
- **执行者**：`agy-code`
- **分支 / 起点**：`T-20261206-regress-efficiency-batch2`（基于 `develop` `8ddf1be3`）
- **计划 / 交接**：[`docs/plan/2026-12-06_regress_efficiency_batch2_plan.md`](../../plan/2026-12-06_regress_efficiency_batch2_plan.md)、[`docs/handoff/T-20261206-regress-efficiency-batch2.md`](../../handoff/T-20261206-regress-efficiency-batch2.md)
- **提交**：计划交接 `1922fc45`；实现与测试 `1dde649c`；任务日志与交接汇总（随后提交）
- **台账变更**：无需更新台账（本次为回归测试框架与 CLI 模块结构重构，不涉及编译器语义缺陷或临时措施）

## 1. 修法性质登记（实施 SOP §4.1）

| 序号 | 改动项 | 修法性质 | 依据与退役条件 |
| :-: | :--- | :---: | :--- |
| 1 | 抽离无副作用 `compiler/src/jenny_cli.ts`（`runJennySync` / `runJennyCli`），`compiler/src/jenny.ts` 保持 3 行无条件 CLI 入口；新增 `compiler/tests/cli_inproc.ts` 进程内捕获封装并迁移 `E9`/`E20`/`E35` 重复子进程（每套保留真实 CLI 子进程冒烟） | **根本解决** | 从源头消除单元测试中 ~250 次重复 Node 冷启，不引入任何路径守卫（无 F1 风险）或新增模块级可变状态（`E37` 保持 `src 16 / runtime 0`）；同时将 `compiler/src/jenny_cli.ts` 纳入 `E16X_FULL_TRIGGERS` |
| 2 | 抽离无副作用 `compiler/tools/spec_audit_lib.ts`（`runSpecAudit` 退出码返回不调 `process.exit`），`spec_audit.ts` 保持薄入口；迁移 `E12` `spec_audit_tests.ts` 26 次夹具调用至进程内（保留 6 次真实子进程：5 次临时仓库零债违例 + 1 次真实仓库冒烟） | **根本解决** | 消除重复冷启并保持 `spec_audit` 独立运行与违例副本测试不变 |
| 3 | `E13`（`regress.ts` `seed()`）按 `Math.min(jobs, 2)` 并发执行全部 20 次真实 `jenny check` 子进程并保原序汇报失败文件 | **根本解决** | 不减少任何真实 CLI 子进程覆盖，同时利用多核 |
| 4 | 抽离单一真值判定模块 `ref_exec_lib.ts` / `skip_gate_lib.ts` / `probe_conform_lib.ts` / `ty_audit_lib.ts`，新增只读共享检查束 `compiler/tools/corpus_bundle.ts`；`regress.ts` 在命中 ≥2 个 `{E23,E31,E32,E33,E34,E36}` 项时默认启用，支持 `--no-bundle` 强制独立运行对照；`typed_core_tests.ts` 支持 `--skip-corpus-d33`；将 `compiler/tools/corpus_bundle.ts` 纳入 `E16X_FULL_TRIGGERS` | **根本解决** | 独立工具与共享束共用同一真值模块，零逻辑分叉；三只读钩子（`tyWriteAudit.cb`、`probeInvariantCheck.on`、`skipEvents`）严格仅在 `checkerVerdict` 期间开启、进入 `jrt` 前在 `finally` 复位；`2026-11-08_r15_s5a_holdout.cases` 按 `stripModule` 与原始版双口径执行；不修改验收只读脚本 `docs/tests/2026-11-06_conversion_grid_v2_run.ts` |

## 2. G2 先写测试跑红记录

在 `tools/tests/regress_efficiency_test.ts` 新增 `[4]` 节（`4a`–`4e` `runJennyInProcess` 与真实子进程逐字节对拍、`4f` 共享检查束与 `--no-bundle` 6/6 项摘要逐字符对拍）后，实现前运行 `node tools/tests/regress_efficiency_test.ts` 确认跑红：

```text
Command exited with code 1.
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../compiler/tests/cli_inproc.ts' imported from .../tools/tests/regress_efficiency_test.ts
```

## 3. impact_scan 预测清单

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

## 4. 实测验证结果（提交态 `1dde649c`）

### 4.1 静态类型与专项对拍测试

- `npx --prefix compiler tsc -p tools/tsconfig.json`：退出码 0（0 错误）
- `npm --prefix compiler run typecheck`：退出码 0（0 错误）
- `node tools/tests/regress_efficiency_test.ts`：**32 / 32 通过**（含 `4a`–`4e` `runJennyInProcess` 与真实 `node src/jenny.ts` 退出码 / stdout / stderr 逐字节一致；`4f` `regress.ts --only E23,E31,E32,E33,E34,E36` 与 `--no-bundle` 6/6 项判定及摘要逐字符一致；`2b` `E16X_FULL_TRIGGERS` 9 项全覆盖）
- `node tools/tests/orchestrator_v1_test.ts`：全部通过（退出码 0）
- `node tools/tests/orchestrator_v1_1_test.ts`：242 / 242 通过（退出码 0）
- `cd compiler && node tools/regress.ts --catalog`：314 / 314 一致（退出码 0）

### 4.2 导出副本撤回变异验证（4 刀，均在 `/tmp` 独立副本执行并已清理）

| 变异 | 注入位置与内容 | 运行命令 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **Mut 1** | `synth.ts` 注入 `tyWriteAudit.cb` 假冲突类型 `__MUT_CONFLICT__` | `regress.ts --only E34,E36`（启用共享束） | **精准变红（退出 1）**：`E36 ❌`（检出冲突 187501 个），`E34 ✅` |
| **Mut 2** | `synth.ts` 注入 `skip("mut_test", "capability", ...)` | `regress.ts --only E31,E34`（启用共享束） | **精准变红（退出 1）**：`E34 ❌`（新发现 15789），`E31 ✅` |
| **Mut 3** | `synth.ts` 撤掉 `effect(() => ...)` `probing()` 保护 | `regress.ts --only E31,E34`（启用共享束） | **精准变红（退出 1）**：`E31 ❌`（`probeGuard` 抛错拦截） |
| **Mut 4** | `jenny_cli.ts` `cmdFrontend` 错误分支改返回 `0` | `node tests/sema/gc_policy_tests.ts`（进程内 + 真实 CLI） | **精准变红（退出 1）**：`GC-P1/P2/P5/P9` 与真实子进程冒烟均 `FAIL` |

### 4.3 全量回归门禁与提速实测对照（2 核机，默认并发 2，空闲态）

| 门禁 | 基线（`develop` `8ddf1be3`） | 本次实测（`1dde649c`） | 提速幅度 | 结果 |
| :--- | --: | --: | --: | :--- |
| `cd compiler && node tools/regress.ts`（47 项） | `364.9s` | **`245.8s`** | **-119.1s（-32.6%）** | **47 / 47 ✅** |
| `cd compiler && node tools/regress.ts --full`（47 项 + `E16x --full`） | `420.9s` | **`336.1s`** | **-84.8s（-20.1%）** | **47 / 47 + `E16x --full`（3115×5 + CLI 壳 16 条差异 0）✅** |

单项耗时变化对照（`node tools/regress.ts`）：

- `E9`（语义）：`60.0s` → **`21.2s`**（-64.7%）
- `E20`（参考执行）：`53.7s` → **`24.6s`**（-54.2%）
- `E12`（表面基线）：`14.5s` → **`11.6s`**（-20.0%）
- `E35`（语法自检）：`8.0s` → **`2.5s`**（-68.8%）
- `E13`（seed_10）：`11.4s` → **`10.0s`**（保留全部 20 次真实 CLI 子进程）
- 共享全语料检查束（`E23`+`E31`+`E32`+`E33`+`E34`+`E36`）：单进程合并耗时 **`136.2s`**（原 6 项独立总 CPU 约 310s，2 核墙钟净省约 87s），6/6 摘要与 `--no-bundle` 逐字符一致
- `E37`（模块级状态登记守卫）：`src 16 / runtime 0`，一致（0 新增模块级状态）
- `E38`（检查耗时守卫）：`5.0s`（空闲独占收尾，3 个探针全部在 CPU 阈值内）

## 5. 需留意事项（告知）

1. **后续继续提速空间（非本单范围）**：本次完成后全量 47 项已压至 245.8s（4 分 6 秒），当前最重的剩余单项集中在 `corpus_bundle` 自身 136.2s（其中 `E23`+`E32`+`E33` 的 `jrt` 执行占主要部分，且 `E16` 38.9s、`E28` 44.7s、`E19` tsc 34.4s、`E24` fuzz 29.3s 各自单进程在 2 核上排满另一核）；若未来升级为 4 核机器，或把 `corpus_bundle` 拆分为 2 个并行的半束，全量墙钟还可继续线性压缩。
2. **`E31` 单跑 vs 共享束行为**：独立运行 `node tests/core/typed_core_tests.ts` 保持全部 21 项（含 D33）；仅当 `regress.ts` 启用共享检查束时才传 `--skip-corpus-d33` 并把快速 20 项结果与束内 D33 结果合并为 `21 passed`。

## 6. 流程摩擦

- 无阻塞性摩擦。执行 Mut 2 时首跑因 `skip(rule, category, site)` 参数顺序写反导致未触发 `E34`，核对 `skip_audit.ts` 签名更正后重跑立即精准拦截（15789 条新发现）。
