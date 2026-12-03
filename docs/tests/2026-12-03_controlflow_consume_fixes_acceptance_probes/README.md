# T-20261203-controlflow-consume-fixes 验收留出探针

- 报告：[`../2026-12-03_controlflow_consume_fixes_acceptance.md`](../2026-12-03_controlflow_consume_fixes_acceptance.md)
- 复跑：在仓库根执行 `bash docs/tests/2026-12-03_controlflow_consume_fixes_acceptance_probes/run_probes.sh <新树根> <基线树根> <探针...>`（含 `fn entry` 的探针额外跑 `run --fn entry`，基线侧加 `--unchecked`）。
- 目录：`local/`（维度 1，H01～H11；复核轮新增 H12 `h12_rework_generic_ret.jn`）、`pkg/`（维度 2/3：成员导入 + `type` 别名、模块限定路径）、`pair/`（维度 5：`.jni` + `.jn` 配对与 `impl` 方法）、`shadow/`（维度 4：同名异源成对同构）。
- 每个文件头注释写明期望；`local/h02b_ret_prop_generic.jn` 是首轮退回项 R1 的锁定探针（首轮新树报 `E0211` ×2，返工后 0 诊断、run 通过）。复核报告：[`../2026-12-03_controlflow_consume_fixes_acceptance_rework.md`](../2026-12-03_controlflow_consume_fixes_acceptance_rework.md)。
