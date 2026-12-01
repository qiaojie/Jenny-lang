# T-20261201-s2-6-2a-lower-layer 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-12-01 11:41:04 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §5 第 6 条要求“patch_census 中 T 的增量与临时措施对应”，但 patch_census.py 的 T 列统计的是“以 AST 节点为键的旁注表”，跟台账临时措施编号无关，而且普查清单不含 backend/lower/，没法照字面核对；验收线改为分开核对：台账 T18 一行加 11 处 TEMP 注释，另行补测 lower 四个文件。

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-01 11:41:04 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】主控事实块里的 fuzz 和 regress 覆盖不到还没有消费方的 lower/ 产物，验收线只能自己写“lower 报告 vs gen.ts 实际发射”的差分探针；为了截获 E20 源码，在 /tmp 临时副本里给 run.ts 的 parseSource 加了记录钩子，跑完已删除，没有进入提交。

## P3：规范裁定

- 发现于：ACCEPTING，2026-12-01 11:41:05 +09:00
- 现象：S2.6-2a 独立验收：契约、迁移、守卫点位差分与无名临时计划都核对通过；但 trait 默认方法体整体没有被 low：S2.6-2a 新建的 backend/lower/ 要为“全部 FnDecl”生成 FnShadowPlan（交接单 §2.1 第 3 条、设计卡 FC-7），并产出“全部隐式守卫点位”的审计报告（next/03 §8.6 第 10 条、

## P4：验收返工

- 发现于：ACCEPTING，2026-12-01 12:35:04 +09:00
- 现象：验收线退回（验收线判定可自动返工（test_gap，非同根因）：经五维探针核对，F1～F4 的实现产物都正确；剩下的是 3 处新功能缺测试锁（变异 B5/B7/B9 存活，已用区分程序确认非等价）、1 处 handle(own) 缺锁，外加删除或注明两处占位条目的小改动，都有明确的断言目标和变异验收点，实施线照做即可。和首轮 F3（守卫能力集合断言）不是同一根因。）：R1①：E44 的 F1 格增加“闭包环境随 Self 变化”的多 impl 用例（例如默认方法里用 fn[own a] 捕获 a: Self，一个 impl 的 Self 含 gc、另一个不含），断言含 gc 的 impl 的 defaultMethodClosureEnvTypeIdx 非 0、描述为 closure_env{a}，不含 gc 的为 0；确认验收变异 B5（registerClosureEnv 对 ownerImpl 沿用第一个 impl 的缓存）变红。；R1②：E44 断言默认方法计划里的 temp_ka_guard 槽（例如默认方法里有 g.wr()、bump(mut *g)、g.rd() 时得到 3 个槽，种类与 byDefaultMethod 对应）；确认验收变异 B9（默认方法 KA 槽不取 byDefaultMethod）变红。；R1③：E44 断言 viaDefault 调用侧 self 模态：gc 接收者调用只读默认方法得到 KA, KB_Read，调用 mut self 默认方法得到 KA, KB_Reserve, KB_Write；确认验收变异 B7（撤回 buildLowerGcInput 的 viaDefault 方法表登记）变红。；R2：删除 lowerModuleRoots 往 fnPlans、registerClosureEnv 往 closureEnvTypeIdx 写入默认方法内闭包首个 impl 占位条目的两处逻辑（推荐，必要时调整 FC-7 用例改查 defaultMethodClosurePlans）；如保留，须在 LoweredGcProgram 字段注释写明它们是占位、不得用于默认方法体发射，并在 E44 断言这个行为。；R3：E44 补 handle(own) Res 作用域退出识别为 user_drop_hook 安全点的格，确认验收变异 B6 变红。

