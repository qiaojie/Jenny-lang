# T-20261205-jrt-profiler-a2 · 决策单 Q1：运行异常 · JrtProfiler 切片 A2 实现与除 E38 外的全部门禁均已通过（b6d513bd），因 2 核宿主机三批次并

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261205-jrt-profiler-a2
- 任务：T-20261205-jrt-profiler-a2 · JrtProfiler 切片 A2 实现与除 E38 外的全部门禁均已通过（b6d513bd），因 2 核宿主机三批次并
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261205-jrt-profiler-a2 @ 4b2e4e93

## 2. 完整背景与具体现象

本单 JrtProfiler 切片 A2（核心实现 ae277352、收口文档 0ab1c28c、日志补记 b6d513bd）全部代码、测试（E45 22/22）、文档与台账均已完成且 preflight.ts 退出码 0（impact_scan 8132 文件 0 预测外差异）。但编排器主控预检第 1 次重试在全量 regress.ts 中仍因单项 E38（compiler/tools/check_perf_guard.ts，检查耗时守卫）失败退出码 1（其余 E1～E37、E39～E46 共 45/46 项及 --catalog 314/314 全部通过）。根本原因是当前 2 核宿主机同时运行 B-20261205-spec-clean-cutover、B-20261205-slice-c-solver 与本批次三组重型 regress.ts，load average 持续处于 5.47～7.46，而 E38 采用单机 2 核空闲口径标定的固定墙钟阈值（add500 ≤ 2s、meth400 ≤ 5s），导致未做任何改动的 develop 基线（1182a735）在同负载下也稳定报 2/3 超阈值。本单未修改 compiler/src/syntax/、sema/、verify/ 下任何检查器代码，且按规则严禁越界修改测试基建 check_perf_guard.ts；在当前 load average 7.46 下盲目重跑第 2 次预检仍会被同批并发回归拖超时，因此停下请用户决定是直接放行进入独立验收还是错峰重跑。

## 3. 实测证据与影响面

1) 主控预检（0ab1c28c）：regress.ts 45/46 通过，仅 E38 报“1 / 3 个探针超阈值（17.2s）”；E45 22/22、E37、E43、E41、E19、E23、E24、E32、E36 全绿。2) 导出副本全量回归（ae277352）：45/46 通过，仅 E38 在 load average 5.47–6.08 下报 2/3 超阈值（opt16 2.65s / add500 3.87s / meth400 10.73s）；同负载下 develop（1182a735）导出副本 1:1 复现同样 2/3 超阈值（opt16 2.42s / add500 3.72s / meth400 10.80s）。3) 复测（load average 7.46，22:01）：HEAD 0ab1c28c 跑 check_perf_guard.ts 报 2/3（opt16 2.47s / add500 3.17s / meth400 9.39s）；/usr/bin/time -p 测 meth400，HEAD 0ab1c28c 为 real 8.24s / user 4.81s / sys 0.35s，develop 1182a735 为 real 7.72s / user 5.39s / sys 0.36s（本单 user CPU 耗时反低 0.58s）；10 项短表达式 check 启动耗时 HEAD user 1.11s vs develop user 1.01s。4) 其余全部门禁实测通过：preflight.ts 全项通过（impact_scan 可比文件 8132 个 0 预测外变化，四大真值源 0 漂移，台账 7 份 407 条只追加，patch_census S=78 F=28 T=9 R=264 W=128 K=47(+2) G=11），regress --catalog 314/314 一致，导出副本 3+1 刀撤回变异全红，新种子 fuzz 289949000 健全性缺陷 0/0（基线既有检查器已拒噪声已登记 D384）。

## 4. 备选方案详细对比

- **确认 E38 为宿主机并发墙钟抖动，直接放行进入独立验收（验收期低负载复测 E38）**（选项 A）：优点：避免在 2 核高负载下重复空跑 25 分钟全量 regress 消耗重试次数，且本单未改任何检查器代码并已有 develop 1:1 对照与 CPU 耗时证据；风险：需独立验收线在宿主机负载回落后单独复测 E38 确认 3/3 绿。
- **等宿主机并发批次回归结束、负载回落后重新回到 IMPLEMENTING 跑主控预检**（选项 B）：优点：严格走通主控预检 regress.ts 46/46 全绿再进入验收，零例外；缺点：需人工等待 spec-clean-cutover 与 slice-c-solver 释放 CPU 后再触发，拉长本单耗时。
- **暂时挂起本批次，待并行负载解除或另单调整 E38 并发口径后再继续**（选项 C）：优点：不抢占另外两个并行批次的 CPU 资源，方便统一处理多批次并发下的墙钟守卫问题；缺点：本单暂停推进，需后续手动恢复。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261205-jrt-profiler-a2/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261205-jrt-profiler-a2 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：确认 E38 为三批并发墙钟抖动，验收期单载复测
- 拍板人：human，2026-12-05 23:26:43 +09:00
