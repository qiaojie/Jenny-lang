# T-20261207-c99-2b-domains-modules 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：额度上限

- 发现于：STEP0_REVIEW，2026-12-07 18:07:54 +09:00
- 现象：claude 撞上额度上限（You've hit your 5-hour limit · resets 6:10pm (Asia/Tokyo)），自动等待至 2026-12-07 18:15:00 +09:00（第 1 次）

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-07 18:15:49 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §5 第 3 条要求从批次 fuzz_seeds.json 取 1 个未用种子；但导出副本的批次目录下没有这个文件（只有 batch.json、issues、plan.md、runs），无从取种。处理：认可设计卡 §2.6 由实施方新建该文件、登记新种子的做法，并写进 step0_notes。

## P3：预检失败

- 发现于：PREFLIGHT，2026-12-07 20:02:00 +09:00
- 现象：[PASS] 1 四大真值源零漂移 · 3.2s / [PASS] 2 三件套闭环核对 · 0.0s / [PASS] 3 工作区洁净与防越界 · 0.1s / [PASS] 4 临时措施标记登记 · 0.1s / [PASS] 5 提交标记格式 · 0.0s / [PASS] 6 impact_scan 预测比对 · 3.8s

## P4：验收返工

- 发现于：ACCEPTING，2026-12-07 20:28:18 +09:00
- 现象：验收线退回：R1（本单交付未完成）：C99 后端打通跨模块 enum。现在依赖模块里构造自己的变体（emit_expr.ts 约 :2099 的记录变体分支；元组变体、单元变体同样失败），以及入口模块里写 m1.E.V {..} / m1.E.W(9)，结果类型都落到入口模块的 jn_en_8_main_E_*，与 jn_en_8_path_m1_E_* 不兼容，报 C_COMPILE_FAILED。改为按前端 declKey 携带的类型身份生成布局和类型名，与结构体的做法一致，不另建名字解析表。补回归：在依赖模块和入口模块分别构造记录、元组、单元变体，两侧都写 match，C99 与 jrt 对拍。验收样例为留出探针 H04_xmod_enum_c99/ 与 H03_xmod_record_pat/。；R2（补测试锁）：给 D01 补函数级 new stack 水位回拨的锁。参照 H08/s1.jn：调用方在循环里调用含 new stack 的函数 10 万次，再加一条早退或 ? 出口的用例。补完后确认：把函数入口 fsm 槽的回拨换成空操作，用例变红（报 OUT_OF_MEMORY）。；R3（补测试锁）：给 D04 补复合根在函数中途回收时仍存活的锁。参照 H08/g1.jn：栈上结构体持有 gc 指针，drop 掉直接引用，再分配超过 64 次触发后备回收，然后读该结构体的字段。尽量覆盖形参、临时值、闭包环境、handle(own) 或 Vec 持有方。补完后确认：撤回 __jn_gc_comp_link 登记，用例变红（报 gc UAF）。；R4（补测试锁）：D10 里 struct R 与 enum E { R } 撞名的那段，先补 check 零诊断前置校验（验收 SOP §5 第 5 条），再走 parseSource/load 执行。；收尾：更新任务日志和交接单的完成情况汇总，写明以上修复的实测数字和撤回变异结果。

## P5：验收返工

- 发现于：ACCEPTING，2026-12-07 21:16:45 +09:00
- 现象：验收线退回（验收线判定可自动返工（local_fix，非同根因）：根因已定位到具体消费点：后端没有使用已有的 nullifyPoints，作用域退出时也没清影子槽，这与首轮的 enum 身份缺失、测试缺锁都不是同一根因；修法在本单范围内，不涉及规范空白或范围变化，返工条目明确到实施线照做即可。）：RR1：C99 后端在 emit_gc.ts / emit_stmt.ts 中消费 lowerModuleGc() 产出的 FnShadowPlan.nullifyPoints（原因分 own_move / overwrite / explicit_drop）和 ownConsumedArgExprs，在下一个分配安全点之前把对应影子槽置 NULL。词法作用域退出时（内层块结束，每轮循环结束，含 continue 和 break），gc 局部析构之后要同步清掉它的影子槽，次序按 RT-Vol.4 §5“先 drop 再摘除”，不要在后端另做存活分析。把留出探针 docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW01_shadow_dead_slot/ 里的 s_block、s_move、s_loop、r06、r07 纳入 D04 的 --gc-audit=stress 用例，并验证撤回置 NULL 后这些用例报 GC_AUDIT_DANGLING_ROOT 变红。；RR2：emit_expr.ts 有三处兜底：记录变体构造、元组变体构造、无载荷变体，在结果类型缺 declKey 时取表达式头部的 declKey。把这三处改为失败关闭断言：用户枚举的结果类型缺 declKey 时抛 C99CodegenError。这样只保留检查器 variantOwnerTypeName 一个身份来源；改完后要验证，单独撤回 variantOwnerTypeName 写 declKey 时 D07 会变红。；收尾：在任务日志与交接单完成情况汇总里补记 RR1/RR2 的实测数字与撤回变异结果。

## P6：健全性红线

- 发现于：ACCEPTING，2026-12-07 21:58:22 +09:00
- 现象：第 2 轮返工复核（a2b19937）结论：待用户裁定。
  
  上一轮的两项返工 RR1 和 RR2 都已落实：
  - RW0：C99-2b 第 2 轮返工复核。上一轮的 RR1、RR2 已落实，但复核轮仍发现两项本单范围内的健全性缺陷，硬熔断规则不允许放行。其中 RR3 与 RR1 同属一类，已连续两轮复发。

## P7：运行异常

- 发现于：DESIGNING，2026-12-08 00:00:37 +09:00
- 现象：agy 回执无法解析：阶段 DESIGNING 里 agy 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。

## P8：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-08 00:25:20 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】验收 SOP §6.1 要求设计卡有“## 待用户裁定项”一节，但没说同一任务日志里追加的第二份设计卡（§12）要不要再起一个二级标题；实施方只在 §12.8 用列表写了“无”。我把它与 §7 前已有的“## 待用户裁定项：无”合并视为满足要求，照常放行。

## P9：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-08 00:25:20 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】Q1 决策单记下的去向是“DESIGNING（设计 .jni 蓝图）”，而按提示词口径，普通编译器单重写设计卡应走 STEP0_IMPL，DESIGNING 只用于 std_factory 蓝图流水线。阶段标签与本单性质不符，但实际仍按第 0 步核对流转，没有受影响，记在这里备查。

## P10：健全性红线

- 发现于：ACCEPTING，2026-12-08 01:38:20 +09:00
- 现象：第 3 轮返工复核（ec6cf34b）结论：待用户裁定，已触发硬熔断。
  
  Q1=A 要求的两项都已根治：
  - RR3：逐：C99-2b 第 3 轮返工复核（验收对象 ec6cf34b）。Q1=A 要求的结构方案已落实：RR3（tempRootByExpr 未消费）与 D402（可空模式 own 转交后二次释放）都已根治，穷尽守卫的撤回变异能变红。但对抗探针又查

