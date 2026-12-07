# T-20261208-pre-c99-3-red-majors 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261208-pre-c99-3-red-majors.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261208-pre-c99-3-red-majors
- 工作分支：orch/T-20261208-pre-c99-3-red-majors；最新提交：d30dda3b
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 1h33m（Agent 1h17m + 测试 16m21s）；消耗：agy 1.52M · claude 4.01M ($2.83)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-08 02:46:30 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-08 02:46:32 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-08 02:46:34 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261208-pre-c99-3-red-majors 与独立 worktree，先做第 0 步 |
| 2026-12-08 03:04:22 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 723d294e 并推送 |
| 2026-12-08 03:09:02 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-12-08 03:14:23 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 5f6f2af0 并推送 |
| 2026-12-08 03:15:16 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-08 04:15:54 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b08bcf25 |
| 2026-12-08 04:21:03 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261208-pre-c99-3-red-majors |

## 主控实测

- 自检分步耗时：preflight 1m41s · regress 4m57s · regress --catalog 0s；合计 6m38s
- verify：通过 @033ccf36（第 3 次，397.9s；regress 49/49）
- 预检分步耗时：preflight 12s · regress 4m50s · regress --catalog 0s；合计 5m2s
- preflight：退出码 0；regress 49/49；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- library/archive/v2.0_std/core/error.jn 在 impact_scan 中总错由 123 降至 122（已在 impact-predict expected_other_change 登记）：因 decl_index.ts knownHead 补齐 NOMINAL_BUILTIN_TYPES，impl AnyError 不再与 E0513 叠报冗余 E0516。
- D396 保留 NOMINAL_BUILTIN_TYPES（如 SlotBuf，H38_user_named_slotbuf_reserved.jn）无条件报 E0513，对非保留内建宿主名允许模块内用户自定义同名类型（如 h05_arena_names_five_dims/acme/mod.jn 的 pub struct BumpArena 与 library/builtin/domains.jni 自声明），确保全仓 8557 文件零误伤。
- 同源修复两处与主任务直连的底层缺口：(a) C99 emitReturnStmt 遇到 never 尾表达式（如 if flag { return a } else { return b }）不再生成 /*void*/0 赋值编译错误；(b) backend/js/gen.ts staticPath 对数组长度常量位 [S.K]i64 补齐唯一非泛型固有 impl 常量兜底（与 evalConstExpr 同口径）。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】任务日志 §2.1 给的检索口径（grep '"ImplDecl"'，排除生成物后 23 个文件）与 §2.2 触点矩阵对不上：矩阵只覆盖约 15 个文件，其余文件缺少“不改，因为…”的逐条结论；验收线只能按同一口径自己重扫逐个比对，才发现漏掉 5 个按宿主名建键的消费点。
