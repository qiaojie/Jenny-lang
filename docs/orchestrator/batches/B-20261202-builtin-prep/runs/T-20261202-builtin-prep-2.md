# T-20261202-builtin-prep-2 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-builtin-prep-2.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-builtin-prep
- 工作分支：orch/T-20261202-builtin-prep-2；最新提交：eaa11a84
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h14m（Agent 1h10m + 测试 4m5s）；消耗：agy 1.37M · claude 2.70M ($1.89)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 02:02:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 04:15:25 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 04:15:25 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-builtin-prep-2 与独立 worktree，先做第 0 步 |
| 2026-12-03 04:28:58 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 a0985781 并推送 |
| 2026-12-03 04:33:12 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 05:23:57 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（UNEXPECTED_IMPACT）；决策单 docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-2_Q1.md |
| 2026-12-03 13:41:15 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-03 13:43:36 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0a85868c |
| 2026-12-03 13:47:45 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-builtin-prep-2 |

## 主控实测

- 预检分步耗时：preflight 56s · regress 3m9s · regress --catalog 0s；合计 4m5s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 按用户决策 Q1 选 A，已将 3 处因新增 str.trim/str.byte_at 导致的纯 otherChange（docs/tests/2026-11-10_s2_1b_stage_recheck_probes/extra/unk_u8.jn、library/archive/v2.0_std/str/str_view.jn、library/archive/v2.0_std/time/clock.jn；新增拒绝 0、新增接受 0）补入 impact-predict 并经 preflight 验证 0 预测外变化；benchmarks/stage4_native/B23_arena_json_tokenizer/arena_json_tokenizer.jn 实测 0 差异。
- 按 SOP §4.3 与核对补充纳入 3 项同触点连带根本修复：① ownership_checker.ts FlowImpl.retRo/destsRo 同步修复既有 S4 wrapper 漏报（E0106-N81 基线 0 诊断 -> E0106）；② jrt.ts 清理未声明死分支 parse_int/parse_float；③ gen.ts unquote 由 JSON.parse 改为对齐 lexer.ts ESCAPE_MAP + \\u{...} 的手写解码（修复 \\0/\\'/\\u{...} 字符与字符串字面量解码错误）。
- 范围外既有问题告知：compiler/src/frontend/lexer.ts:386-412 scanChar() 按 UTF-16 码元计数，导致非 BMP 裸字符字面量 '🦀' 误报 E0105（实得 2 个），而转义写法 '\\u{1F980}' 正常；因 lexer.ts 不在本单触点未扩改，exec_tests 使用 '\\u{1F980}' 实测 4 字节标量，建议后续单列词法清债。
- char.encode_utf8 端到端单测按定界以 Vec<u8>.as_slice() 与 new stack [N]u8 作可变切片载体，[N]u8 切片写回缺陷 D336 仍留第 3 单 Builtin-Prep-3 修复。
