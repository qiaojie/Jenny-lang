# T-20261206-std-lightweight-runner 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-12-06 19:21:26 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §3 第 3 条要求受影响工具单测全绿。但 orchestrator_std_factory_test 的 2.1 依赖真实 git 钩子，在无 .git 的导出副本、基线副本和 -acc 验收 worktree 里都因钩子没有生效而失败，验收线复现不了实施方的 13/13。处理：只能对照基线确认两侧同样失败，判为环境因素，不退回。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-06 19:21:29 +09:00
- 现象：验收线退回：tools/tests/std_test_test.ts 补规模点逐点独立 load() 锁：把超出 --scale-budget 的规模点放在非末位（如首位），断言其余点 kind === "pass"、只有该点 aborted_timeout: true、退出码 0；要求把 runner.ts 里每点的 freshLd = load(...) 改为复用 probeCatalog 后该用例变红（参照 docs/design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/h13_scale_isolation.ts）。；tools/tests/std_test_test.ts 补 C4 反向传递闭包锁：构造 c → b → a 两跳下游，让 a 的改坏只被 c 的测试抓到（b 的测试仍通过），断言 c4_revdeps.checked_modules 含 c、failed_modules 只有 c、退出码 1；要求去掉 revdeps.ts computeIntraPackageRevDeps 里的 queue.push(dependent) 后该用例变红（参照 holdout_probes.ts 的 H08）。；在导出副本上复跑上述两刀撤回变异（V4、V5），结果记入任务日志 §5.2，并更新 std_test_test 通过数。；（建议，不阻断）V6：目标类型析构效果（typeDropEff）路径若能用合法程序构造就补一条断言，不能构造就在日志注明。

