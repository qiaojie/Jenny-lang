# T-20261123-d236-temp-arg-view-origin 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：范围变更

- 发现于：STEP0_IMPL，2026-11-24 02:13:12 +09:00
- 现象：完成 D236 第 0 步根因定位、设计卡、全仓 impact_scan（4430 文件零变化）与正交扫描；发现不同根因：第 0 步已定位 D236 的唯一根因（FlowContract 签名契约在 ownership_checker 与 flow_summary 两处平行实现，存在 Trait Self 未代换、误用调用方 viewParams、In 与 P

