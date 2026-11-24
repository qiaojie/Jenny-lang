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

## P4：流程摩擦

- 发现于：IMPLEMENTING，2026-11-24 12:36:00 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】fuzz.ts 的 withMain 会删去目录种子的 u.src 路径，但 fuzz.ts:869-871 仅跳过含 lib/ 或 Tapestry.toml 含 path = 的目录种子，未跳过同包多模块目录语料；变异同包 dep.jn 时 checkerVerdict 以 pkg=null 零诊断放行而 jrt 同装两文件跑出预期 UAF，造成 E24 误报。本单未改动测试基础设施 fuzz.ts，改为将新增跨模块语料 E0207-N61/N66 对齐 E0207-N30 的 path = "dep" 跨包布局，并将同包 case.dep 检验锁入 flow_summary_tests T52。

## P5：流程摩擦

- 发现于：ACCEPTING，2026-11-24 13:06:53 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】验收 SOP §5 第 4 条要求带任何健全性缺陷都不能给“已验收”，但本轮发现的 D248 是基线就有、范围外、根因不同的缺陷，导致合格的修复只能挂“不通过（待用户裁定）”；我按规则给了 NEED_HUMAN，并把“另开单后按已验收收尾”列为推荐选项。

## P6：流程摩擦

- 发现于：ACCEPTING，2026-11-24 13:06:53 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】带环境变量前缀的命令（D236_VERBOSE=1 node …）和 cd && ls && cat 被权限拒绝；我给探针脚本加了 --verbose / --only= 参数，查看文件改用 Read / Glob。

## P7：流程摩擦

- 发现于：ACCEPTING，2026-11-24 13:06:53 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】交接单结论首行只能写三个固定词，“修复合格、因范围外既有缺陷待裁定”只能写成“不通过（待用户裁定）”，字面上容易被误读为修复不合格；我照写，并在结论正文里说明了原因。

## P8：健全性红线

- 发现于：ACCEPTING，2026-11-24 13:06:54 +09:00
- 现象：D236 修复独立验收：修法根本、门禁全绿，留出探针与对照组都符合期望；但查出一处基线就有、根因不同的健全性缺陷 D24：T-20261123-d236-temp-arg-view-origin（验收对象 33945f63）修复 D236。独立验收确认这次修复本身合格：FlowContract 收口到 borrow_cfg/types.ts#flowContr

## P9：流程摩擦

- 发现于：IMPLEMENTING，2026-11-24 13:17:18 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】编排器 Q2 选 A 拍板（D236 按已验收收尾、D248 另开单）后，decide --choice A 仍将任务从 BLOCKED_HUMAN 路由回实施线返工轮而非直接进入验收收尾，多跑一轮实施与完整 regress/preflight；处理为不改已过验编译器源码，利用返工轮补齐验收报告 §5 建议的 A6 锁定语料 E0202-N91、注明 A2/A3/A5/A8 精度性质并同步台账与交接单汇总后交回验收线。

