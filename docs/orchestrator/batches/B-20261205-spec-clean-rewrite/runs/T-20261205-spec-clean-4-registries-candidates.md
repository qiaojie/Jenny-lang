# T-20261205-spec-clean-4-registries-candidates 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-4-registries-candidates.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-rewrite
- 工作分支：orch/T-20261205-spec-clean-4-registries-candidates；最新提交：08bc6cd4
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 36m49s（Agent 26m51s + 测试 9m58s）；消耗：agy 525.9k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 11:41:58 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 11:42:00 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 11:42:01 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-4-registries-candidates 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 11:46:11 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md |
| 2026-12-05 11:53:17 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-05 12:16:07 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c46a074a |
| 2026-12-05 12:26:11 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-4-registries-candidates |

## 主控实测

- 预检分步耗时：preflight 2m4s · regress 7m53s · regress --catalog 0s；合计 9m58s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 按决策 Q1=A，R17 四对自动回填标记内当前保留未改动 `library/builtin/*.jni` 生成的 805 处旧卷 `spec` 引用（标记外 D1=0、D3=D3f=D5=0 且 `backfillNext10Doc` 字节级一致），留第 4 单 `Spec-Clean-Cutover` 按 SC0-Q7=A 统一刷新；R14 同步更新了 §1.5 说明列（3 处）与附录 A 注释（14 处）的旧卷引用为新短代号（语法逻辑零变化）。
- `ebnf_sync.ts` 使用无行首锚定的 `indexOf("### 1.2")` / `indexOf("### 1.5")` / `indexOf("## 附录 A")` 定位机读小节，R14 卷首引文已避免书写带 `#` 的字面标题前缀，后续维护需保持该约定以防抢占匹配。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁止改动 `library/builtin/*.jni` 与 `compiler/tools/spec_audit.ts` 且 R17 标记内表格须与 `backfillNext10Doc` 字节级一致）互相冲突，实测当前蓝图回填的 805 处旧卷引用在单文件模式下必报 D1 导致退出码 1，已保持工作区干净并提请 NEED_HUMAN 裁定口径。
- 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁改 `library/builtin/*.jni` 与 `compiler/` 且 R17 须与 `backfillNext10Doc` 字节级一致）存在口径互斥，经提请 NEED_HUMAN 由用户拍板 Q1=A 明确并存期验真口径后完成。
