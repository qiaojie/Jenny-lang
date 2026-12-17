# T-20261216-d496-trait-const-param-rebind 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261216-baseline-d494-d495-d496
- 工作分支：orch/T-20261216-d496-trait-const-param-rebind；最新提交：d31c0987
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次；基线分流 1 次
- 耗时拆解：总 3h8m（Agent 2h21m + 测试 46m53s）；消耗：agy 1.03M · claude 6.41M ($5.25)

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
| 2026-12-18 04:38:39 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（b5cf9da9，未推送） |

## 主控实测

- 自检分步耗时：preflight 5m8s · regress 11m53s · regress --catalog 0s；合计 17m1s
- verify：通过 @0773a5ab（第 1 次，1022.0s；regress 52/52）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 52/52（复用 0773a5ab）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 2m12s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 52s · fuzz 基线重放（待验侧） 1s · fuzz 基线重放（基线侧） 1s；合计 3m10s
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 7351 个，预测外 0 处
- fuzz：种子 862887021，健全性缺陷 0/1（基线重放：基线既有 1 / 本单新引入 0 / 不稳定 0 / 重放失败 0）
- regress --full --fast：52/52（全量复用 PREFLIGHT 在 0773a5ab 上的实测；E16x --full --fast 本次实跑通过）

## 任务告知与需留意事项

- 按交接单核查要求顺手补齐了 Trait 级 const 形参（字面量/模块常量/改名 impl 形参/复合表达式及 Trait+方法交叉互换）的契约重绑定，并连带消除 E0507 在常量改名弱化 requires 时的误报及 E0507/E0508 对 Trait 级常量绑定的漏报。
- 历史探针 b04_trait_contract_const_rename.jn 在仓内 Tapestry.toml 包树下因含 pub fn main() 会先命中 R1.1/R1.2 引入的 E0115（未改历史探针，常驻双端与语料回归用例均建在 compiler/tests/ 下）。
- 返工捕获规避修复在单一入口同步改正了值形参改名的基线既有捕获缺陷（验收探针 D05）。
- 原 M3（TypeConstArg 裸 IdentExpr 且无 declKey）经核查 rd_parser.ts 与 resolver.ts 在源码解析路径不可达，已删除消除死分支，Tr<(M)> 由 TypeName 裸名分支归入 paramRename 并由 D496_07(d) 与 M4 锁住。
- E50 G5:D496 因新增 o: isize? 捕获用例在 32 位 jrt 会撞上基线既有 D488，已与 G5:D487/G5:D491 同口径设 alsoBits32Native: false，32 位前端与 C99 代码生成由 E49 T26 全部 10 项覆盖。
- 新登记 D520（🟡 Minor，基线既有）：非 isize 常量泛型形参的实参不按形参类型定型，jrt 调用即报 illtyped，C99 对字面量实参的宽度敏感运算会算错；本单放行的少数 Trait 契约写法（探针 H30、H33）也受影响。
- 返工后 E50 的 G5:D496 用例关闭了 32 位双端差分，代码没有挂 TEMP(T25) 标注；临时副本改回后实测失败，与 D488 同因，已补记到临时措施 T25 并新增待办，D488 修复时须一并恢复。
- fuzz 种子 862887021 报的 1 个类型缺陷是 D364 的已知测试工具假阳性，真实命令行在待验树与基线都正确报 E0346，已在 D364 追加轨迹，没有另行登记。
- 两处小漏测没有退回：撤回“新名避让已占用名字”（N9）或“独立 && 右侧使用左侧 is 绑定”（N12）后常驻单测仍绿，实现已由探针 H13a、H04a 证实正确，补锁已记入 todo.md。
- 返工顺带改正了值形参改名的同类捕获错误（探针 D05，基线既有、同一根因）。
- 首轮登记的 D516（🔴 Major，契约引用的模块常量被同名形参劫持）与 D517～D519 仍开放，D516 建议优先排期。
- 形式化验证（fv/）共用同一个契约入口，会随本单改变；本轮只读了代码，未单独实测。
- todo.md 里“批 2”是三单合写的一行，未勾选，留批次收尾时处理。
