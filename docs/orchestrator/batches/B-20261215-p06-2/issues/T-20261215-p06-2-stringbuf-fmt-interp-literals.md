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

## P4：验收返工

- 发现于：ACCEPTING，2026-12-15 16:43:08 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：R1（健全性，必修）：修正 verify/ownership/flow.ts case "interp" 与 freeze.ts#withoutTopCallReserve 的配合。槽内的 mut 借用、own 移交和写操作仍须与外层调用已有预约做冲突检查并报 E0106（与同形无插值写法同判），只对瞬时只读、结果非视图的借用（如 sb.len()）保留 @std_fmt_sink 两阶段例外。探针 docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s01、s02（t_own、t_roview）须被拒绝，s03 的 t_bump 须与 base_bump 同判。现有正例（T6、E0311-P4、E0207-P41/P42、E0515-P51）保持通过。在 spec_corpus E0106 目录按一个分支一个文件补至少 3 个反例（视图实参 + 槽内 mut 重分配、mut 实参 + 槽内 own 移交、只读视图实参 + 槽内 mut），@std_fmt_sink 模拟夹具补一例槽内 mut 宿主。impact-predict 把 sound/s01、s02 列入 expected_new_reject，s03 列入 expected_other_change。；R2（规范一致）：const 初值写插值串（const C: literal = f"abc"、pub const C: String = f"a{1}"）改报 E0105，与 P-06 v2.2 §3.1.2 和 R01 §2.3 / R14 §1.6 一致，并在 E0105 目录补语料；如坚持 E0344，须先走规范修订请用户裁定。impact-predict 把探针 neg/lex_n9.jn 列入 expected_other_change。；R3（双后端单一真值源）：把 @std_fmt_sink 识别收敛为 core/ast.ts 的单一辅助函数，供 backend/js/gen.ts 与 backend/c99/emit_call.ts 共用；该函数同时判 pkgId === STD_PKG_ID 并能读到配对 .jni 蓝图属性。补一例 .jni 声明属性 + .jn 实现的模拟 std.fmt 夹具双后端单测。；返工完成后在交接单文末追加 ## 完成情况汇总（返工）。

## P5：验收返工

- 发现于：ACCEPTING，2026-12-15 17:21:26 +09:00
- 现象：验收线退回（验收线判定可自动返工（test_gap，非同根因）：首轮的问题是 flow.ts 剥掉了外层调用预约，造成健全性缺陷，这个根因已根本修复。本轮只缺两条已落地逻辑的测试锁：sink 两阶段放行，以及 checkAssign 的预约检查。返工清单已写明用例形态和变红要求，实施线照做即可，不需要改代码或改规范。）：RW-1：锁住 @std_fmt_sink 两阶段放行。在 T6 或 spec_corpus 加正例 fmt.write(mut sb, f"n={count(sb)}")，期望零诊断，最好在双后端执行；再加普通函数对照 h(mut sb, f"n={count(sb)}")，期望 E0106。撤回 call.ts 的 isStdFmtSinkInterp 后，这组用例必须变红。；RW-2：锁住 bind.ts#checkAssign 的外层调用预约检查（D480）。在 spec_corpus/E0106 按一个分支一个文件，补普通调用实参块内赋值反例：变量、字段、整体重绑、match 臂各一，再加一例插值槽内单行块赋值。形态参照探针 sound/s04_block_assign_in_arg.jn 和 rework/r03_slot_block_assign.jn。撤回该检查后，这些用例必须变红。；RW-3：在日志 impact-predict 补列本轮新探针，以 impact_scan 实跑为准。expected_new_reject：sound/s04_block_assign_in_arg.jn。expected_other_change：rework/r01_slot_variants.jn、rework/r02_field_sibling_pair.jn、rework/r03_slot_block_assign.jn、rework/r04_const_c3.jn、rework/r04_const_c5.jn。；RW-4：在日志写明 checkAssign 改动顺手修复了 D480，写清修法性质和锁死用例；在 D480 状态轨迹追加“→ **已修，待独立验收**”。

