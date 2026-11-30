# T-20261201-formal-b3-gc-teardown-k7 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-12-01 03:10:19 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】acceptance_sop §3 要求在临时克隆里经真实入口验证钩子；按验收 -acc 分支克隆时，pre-commit 先按验收线可写范围拒绝了提交，看不到要验证的“派生向量禁止手改”规则。改在克隆里从 4dd11ce7 新建非 -acc 分支后重测，才拿到目标报错。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-01 03:10:19 +09:00
- 现象：验收线退回：补一条不变量锁住 next/03 §6.4 第 4 条第 2 项“指向 W 中对象只清槽、不维护计数”，例如 ∀o: alive ∧ ¬dead ⇒ rc > 0，或冻结 W 时记 rc 快照并断言清扫期间不变；并在 mutations.json 登记第 8 刀（Sweep_DetachEdge 的 isLive 去掉 dst ∉ whiteSet ∧ marked），expectInvariant 指向该不变量。验收线实测候选不变量基准 24,722 态 0 违例，该变异第 16 个状态变红。；让 Inv_DrainedSafe 真正断言探针只得 Invalid，例如加 handleOpLog ∈ {"NONE","Invalid"}，或按探针阶段分别断言；建议同时登记一刀变异（Drained 分支返回 OK）。验收线实测第 11 个状态变红。；在向量 diagnosticSemantics 与 formal/tla/README.md §4.2 写明 gcAlive 是“尚未逐对象提交”口径（等于 gcObjs − gcCommitted），不对应 DEAD 位；或把它从清扫中途和 Fatal 步的观测里去掉。之后用 node tools/formal_check.ts sync --mode tla 重新生成向量。；在任务日志 §0.7.3 映射表、README §4.4 与向量 schema 说明里，写明 Sweep_DetachEdge 与 Sweep_TeardownField 的 obj=0、edgeIdx=0、field=0 三类哨兵步分别表示什么（结束本遍、跳过非 W 对象），以及 jrt 驱动对应的原语。；同步 README §4.3 变异杀伤表、§5 K7-D6/K7-D7 的“对应模型不变量、变异与向量”一列、任务日志 §2 对照表与 §3.2；重跑 formal_check --mode tla（X6）与 preflight，只报实测数字。

