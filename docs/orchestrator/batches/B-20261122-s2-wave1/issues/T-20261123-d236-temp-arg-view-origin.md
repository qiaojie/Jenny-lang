# T-20261123-d236-temp-arg-view-origin 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：范围变更

- 发现于：STEP0_IMPL，2026-11-24 02:13:12 +09:00
- 现象：完成 D236 第 0 步根因定位、设计卡、全仓 impact_scan（4430 文件零变化）与正交扫描；发现不同根因：第 0 步已定位 D236 的唯一根因（FlowContract 签名契约在 ownership_checker 与 flow_summary 两处平行实现，存在 Trait Self 未代换、误用调用方 viewParams、In 与 P

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-24 11:54:20 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】按提示词“批量跑探针用 Bash(node *)、不要写文件”：我想用 node --input-type=module -e 内联脚本在系统临时目录跑 3 个补充探针（R1_dyn_named_inner、R7_fnval_req_temp 等）来复核实施方的正交扫描，被权限拒绝；只读阶段又不能写脚本文件，所以只复跑了仓库里现成的 run_probes.mjs，正交扫描其余格子和“全仓 impact_scan 零变化”只能按实施方自报数字核对，没有独立实测。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-24 11:54:20 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】第 0 步核对要求评审 impact-predict 是否合理，但实施方的原型修复代码只存在于他们自己的导出副本里，没有提交到分支，验收线看不到原型 diff，只能对照设计卡文字和现有代码推断改动点。

