# T-20261216-d496-trait-const-param-rebind 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261216-baseline-d494-d495-d496
- 工作分支：orch/T-20261216-d496-trait-const-param-rebind；最新提交：eb2544b7
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h27m（Agent 1h43m + 测试 43m43s）；消耗：agy 1.03M · claude 3.44M ($3.35)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-17 11:34:13 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-18 01:29:03 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-18 01:29:04 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261216-d496-trait-const-param-rebind 与独立 worktree，本单不需要第 0 步 |
| 2026-12-18 02:11:31 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 66823e66 |
| 2026-12-18 02:11:55 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d496-trait-const-param-rebind |
| 2026-12-18 03:09:26 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-18 03:56:35 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 906df186 |
| 2026-12-18 03:57:00 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d496-trait-const-param-rebind |

## 主控实测

- 自检分步耗时：preflight 5m8s · regress 11m53s · regress --catalog 0s；合计 17m1s
- verify：通过 @0773a5ab（第 1 次，1022.0s；regress 52/52）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 52/52（复用 0773a5ab）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 2m14s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 52s；合计 3m9s
- regress --full --fast：52/52（全量复用 PREFLIGHT 在 82a74135 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 7351 个，预测外 0 处
- fuzz：种子 862887019，健全性缺陷 0/0

## 任务告知与需留意事项

- 按交接单核查要求顺手补齐了 Trait 级 const 形参（字面量/模块常量/改名 impl 形参/复合表达式及 Trait+方法交叉互换）的契约重绑定，并连带消除 E0507 在常量改名弱化 requires 时的误报及 E0507/E0508 对 Trait 级常量绑定的漏报。
- 历史探针 b04_trait_contract_const_rename.jn 在仓内 Tapestry.toml 包树下因含 pub fn main() 会先命中 R1.1/R1.2 引入的 E0115（未改历史探针，常驻双端与语料回归用例均建在 compiler/tests/ 下）。
- 返工捕获规避修复在单一入口同步改正了值形参改名的基线既有捕获缺陷（验收探针 D05）。
- 原 M3（TypeConstArg 裸 IdentExpr 且无 declKey）经核查 rd_parser.ts 与 resolver.ts 在源码解析路径不可达，已删除消除死分支，Tr<(M)> 由 TypeName 裸名分支归入 paramRename 并由 D496_07(d) 与 M4 锁住。
- E50 G5:D496 因新增 o: isize? 捕获用例在 32 位 jrt 会撞上基线既有 D488，已与 G5:D487/G5:D491 同口径设 alsoBits32Native: false，32 位前端与 C99 代码生成由 E49 T26 全部 10 项覆盖。
