# T-20261205-jrt-profiler-a2 · 决策单 Q3：运行异常 · 已补记用户 Q2 拍板（cd6adfe4）；因返工轮 c45ff462/afbef839 已实测低负载 46/46、4 

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261205-jrt-profiler-a2
- 任务：T-20261205-jrt-profiler-a2 · 已补记用户 Q2 拍板（cd6adfe4）；因返工轮 c45ff462/afbef839 已实测低负载 46/46、4 
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261205-jrt-profiler-a2 @ a10481f6

## 2. 完整背景与具体现象

返工轮全部 5 项清单已完成并提交（E45 补锁 3 处至 25/25 提交 c45ff462、返工日志与交接汇总 afbef839、Q2 补记 cd6adfe4），且已在低负载（load average 1.43）下拿到 c45ff462 的 E38 3/3 全绿与全量 regress 46/46 实测、以及 afbef839 的 preflight.ts 退出码 0（impact_scan 8132 文件 0 预测外变化）。用户刚在 Q2 拍板明确“先不用管 E38 了，等任务结束之后另行修复这个测试”，但由于 Q2 是“无新提交”自动熔断单、只提供了回到 IMPLEMENTING 的 resume 选项而未提供直通 ACCEPTING 的选项；当前宿主机仍有其他进程运行 spec_corpus.ts --cross-check --with-cli（已跑 16m42s，load average 5.48），若此刻返回 PASS 会再次进入主控预检重跑 ~12 分钟 regress.ts 并大概率再撞 E38。因此补交 Q2 日志提交（cd6adfe4）并给出直通 ACCEPTING 的选单，供用户一键跳过高负载主控预检直接进入独立验收复核。

## 3. 实测证据与影响面

1) c45ff462 返工测试锁：E45 25/25 通过（新增 10d onScopeExiting 三早退路径精确步数锁、11b 测试体 curModKey="<test>" 闭包直调与回调锁、12c topFunctions.inclusiveSteps↓ 与 topLoops.trips↓ 次键锁，并移除 10b 空转断言）；导出副本 V3/V4/V6/V7 四刀撤回变异全红（断言原文均已写入任务日志 §8.2）。2) 低负载实测（导出副本 c45ff462）：load average 1.43 时单跑 E38 3/3 全绿（opt16 0.84s / add500 1.26s / meth400 3.73s），全量 regress.ts 46/46 通过（513.3s），regress.ts --catalog 314/314 一致。3) 完整 preflight.ts（afbef839）：退出码 0，impact_scan 8132 文件 0 预测外变化，四大真值源 0 漂移，台账只追加通过。4) 当前宿主机负载（01:31）：load average 5.48, 4.94, 4.51，后台 PID 459024 正在运行 spec_corpus.ts --cross-check --with-cli（已运行 16m42s，处于 E0347），继续跑主控预检 E38 仍有高概率超时。

## 4. 备选方案详细对比

- **按 Q2 拍板跳过高负载下 E38 主控预检，直接进入独立验收复核（推荐）**（选项 A）：优点：立刻落实 Q2“先不用管 E38”的拍板，直接由独立验收复核 4 刀撤回变异与 25/25 回归锁，无需在 load average 5.48 下再空跑 12 分钟预检；前提：低负载 46/46 与 preflight 全项通过均已在日志 §8 留有实测记录。
- **等待 spec_corpus --with-cli 结束、宿主机恢复低负载后回到 IMPLEMENTING 走完整主控预检**（选项 B）：优点：由主控预检再次实跑 46/46 后自动流转到 ACCEPTING；缺点：需等待当前并发任务结束，且多耗一次 ~12 分钟全量 regress。
- **暂停本批次，待宿主机空闲后再恢复**（选项 C）：优点：不占用当前宿主机 CPU；缺点：需人工后续手动恢复。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261205-jrt-profiler-a2/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261205-jrt-profiler-a2 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：直接进入独立验收复核
- 拍板人：human，2026-12-06 01:33:58 +09:00
