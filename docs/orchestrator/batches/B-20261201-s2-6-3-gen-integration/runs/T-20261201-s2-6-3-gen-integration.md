# T-20261201-s2-6-3-gen-integration 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-s2-6-3-gen-integration.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-s2-6-3-gen-integration
- 工作分支：orch/T-20261201-s2-6-3-gen-integration；最新提交：1654a795
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 5h26m（Agent 4h32m + 测试 53m55s）；消耗：agy 4.03M · claude 28.33M ($10.93)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-01 16:37:08 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-01 16:37:10 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-01 16:37:11 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261201-s2-6-3-gen-integration 与独立 worktree，本单不需要第 0 步 |
| 2026-12-01 19:30:50 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 fb4eae79 |
| 2026-12-01 19:38:15 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-3-gen-integration |
| 2026-12-01 20:01:51 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回（含健全性缺陷 2 个，自主返工） |
| 2026-12-01 20:40:29 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 2c73eb94 |
| 2026-12-01 20:47:34 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-3-gen-integration |
| 2026-12-01 21:15:05 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/decisions/T-20261201-s2-6-3-gen-integration_Q1.md |
| 2026-12-01 21:16:10 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；结构性修复 |
| 2026-12-01 21:41:54 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 70db2107 |
| 2026-12-01 21:49:18 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-3-gen-integration |
| 2026-12-01 22:05:51 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（39ddb031，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m40s · regress 5m38s · regress --catalog 0s；合计 7m18s
- preflight：退出码 0；regress 44/44；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 8m59s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m21s · fuzz 21s；合计 10m43s
- regress --full --with-cli：44/44（42 项复用 PREFLIGHT 在 45520b4a 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 66（-3） | 27（-1） | 9（+1） | 277 | 125（-1） | 39 | 10（+1） |
- impact_scan：可比 6804 个，预测外 0 处
- fuzz：种子 696003003，健全性缺陷 0/0

## 任务告知与需留意事项

- 接入期同源根治了 4 处既有实现缺口并补齐回归锁：gc_typeinfo 栈复合视图透传与 SlotPut 仅 Full 携元素描述符（E44 #27）、jrt dropValue(hfn) 摘根/lwrite 写穿宿主直绑同步/storage(hfn)（E18 #122）、泛型宿主 typeDicts 传播（HfnV/GcObj/Box/HandleEntry，E18 #123）及畸形变异体转 TypeConfusion 与常量泛型实参跳过描述符查询。
- gen.ts 以闭世界 filesContainGcSyntax 门控仅对含 gc 语法的程序运行 lowerModuleGc，保证无 gc 程序零额外生成代码与既有 E23 计数零变动（E44 直调仍保持全部 FC-3/FC-4/FC-5 严格校验）。
- U4 全语料对比发现 1 处静态排除点位（E0215-P2.jn:11:3，复制型 Vec<i64> 遍历按 next/03 §8.4 无需循环级读守卫），E23 --gc-audit=off 与默认模式逐单元零差异；zero_diff.ts 因基准侧 fuzz 子进程工具年久失修报错未改工具，已按交接单 §5.1 由 impact_scan（6804/6804 相同）与 E23 双模式逐单元比对替代覆盖。
- 因默认 gcAuditMode 翻转为 normal，jrt_tests.ts 原 17 处无影子帧原始 API 单测已显式传 gcAuditMode: off（U11），#119 同步锁默认 normal。
- 顺手同源修齐了 lwrite 在 Box/Handle/Vec 下标覆写（xs[0] = ...）的 cell.gcElemTypeIdx 瞬态复合根解析，以及 gcOverwriteInPlace 传 host/obj.typeDicts 与 resolvePathDescIdx 穿透泛型 type_param，避免同类复合旧值析构钩子在泛型/容器覆写路径复发。
- 检查器注解新增 Inst.callParamModes，由 sigOf 各分支返回；它在返回类型里是可选字段，以后新增分支漏写时降级层会静默按非 own 处理（失败开放），建议后续改为必填或对缺注解的调用失败关闭；当前全部分支已覆盖，不阻塞。
- 上一轮登记的范围外既有缺陷 D331（泛型 struct 字面量字段写 Vec.new() 时检查器抛 TyCoverageError，基线同样崩溃）仍开放，待排期。
- 台账已收口：D330 总览状态改为已验收，D330 状态轨迹与 T18 状态列末尾均追加“已验收（根本，报告 2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md）”。
- 本单把 GC 审计默认值翻成了 normal；三轮累计的留出探针目录（…_probes/、rework/、rework2/）可以作为以后 gen.ts 与运行时改动的回归对照。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】jenny run CLI 没有运行 .jni 测试区 test 块的入口（--all 只驱动函数），配对 .jni/.jn 维度的留出探针只能另写 load + runOne 小脚本（pair.ts）来跑。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词要求长命令在前台跑完、不用后台任务，但 Bash 工具单条前台命令默认 120 秒超时；验收线第一次跑 exec_tests 撤回变异时没显式加长超时，命令被工具自动转到后台。处理方式是不另启副本、等它结束，之后显式传长超时在前台重跑。
