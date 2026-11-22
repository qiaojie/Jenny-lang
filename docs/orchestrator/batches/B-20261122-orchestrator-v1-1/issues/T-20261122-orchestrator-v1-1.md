# T-20261122-orchestrator-v1-1 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收线越界改动

- 发现于：ACCEPTING，2026-11-22T03:10:20.970Z
- 现象：验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/000c23d7、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/01cadcb3、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/028dda3f、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/0299aded、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/02d3ac10

## P2：验收返工

- 发现于：ACCEPTING，2026-11-22T03:10:20.995Z
- 现象：验收线退回：plan_sync.ts：渲染进锚点区块的 Agent 自由文本（human_note、unexpected_notes）要中和 `<!--` / `-->`，或让 upsertAnchor 不被正文里的锚点串带偏；补单测“人话含 END:human_log 与 BEGIN:human_summary 锚点串，连续同步多轮 plan.md 长度稳定”。；notifier_lark.ts 的 sanitizeLarkMd：覆盖嵌套泛型（W<W<T>>、Vec<Option<T>>、A<B<C<D>>>），整段含嵌套作为一个行内代码跨度包裹；补单测，并让探针 H01、H02 变绿。；daemon.ts 的 runWatchdog：heartbeat_at 解析为 NaN 时不得判健康，应作为 stale_heartbeat 或 bad_record 报警（退出 2、按 key 去重）；补单测。；orchestrator_v1_1_test.ts：补断言“prepareWorkspace 返回 reused:true（断点续跑）时开工卡发送数为 0”，使撤回变异 M6 精准变红。；建议同轮顺手改（非阻塞）：默认后台拉起前校验批次存在，decide 同理校验任务确在 BLOCKED_HUMAN 且选项存在，失败直接返回 1，不留 stopped 运行态记录。

## P3：验收线越界改动

- 发现于：ACCEPTING，2026-11-22T03:22:59.492Z
- 现象：验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/00a96d66、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/00cbb2e6、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/01204e04、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/01283b8d、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/0156bc4e

