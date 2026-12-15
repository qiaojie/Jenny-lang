# T-20261215-p06-2-stringbuf-fmt-interp-literals 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-15 14:10:01 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §1 红线 / 要求物理 0 重叠严禁触碰 compiler/src/fv/** / 实测 compiler/src/fv/vir_lower.ts:362 对 Core.Expr 有无 default 的穷尽 switch，新增 InterpStringExpr 节点必然导致 tsc(E19) 编译失败 / 已按协作规范在第 0 步停单报 NEED_HUMAN 请用户裁定放行 6 行补齐或暂停等待并行批合入

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-12-15 14:10:01 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2–§4 编写口径 / 要求以 P-06 v2.2 为权威上位依据但正文摘要多处偏离 / 实核发现在浮点格式、FmtError 变体、Display 方法名、StringBuf 布局与 API、truncate、into_string 回退、Debug 摘要及 error 输出共 8 处与已拍板 P-06 v2.2 矛盾 / 已按 AGENTS.md 铁律 1 逐项举证并在第 0 步停单报 NEED_HUMAN 请用户统一确认口径

## P3：规范裁定

- 发现于：STEP0_IMPL，2026-12-15 14:10:01 +09:00
- 现象：完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/*：P06-2 第 0 步全链路触点扫描已完成并落盘设计卡（提交 4de5ad0c4），但在动工前查出两处硬冲突必须请负责人一次拍板：（1）物理边界冲突：交接单 §1 将 compiler/src/fv/** 列为同拍并行批 B-2026121

