# T-20261125-assoc-proj-category 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-25 18:28:41 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md §“用户已定”第 35 行注明规范口径开跑前请用户确认且第 78 行要求未确认时发 NEED_HUMAN，但编排器在确认结果未补记进交接单的情况下已启动 STEP0_IMPL；本轮完成全部第 0 步设计卡与隔离原型实测并提交日志后，合并所有待裁定项一次性发出 NEED_HUMAN。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-11-25 18:28:41 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md 第 65 行（要求 E0203-N30～N44 结论不变）及 docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md（预期 d254.jn 零错误）与“单级/多级投影统一入口”及 core/03 §3.3 视图逃逸健全性存在实质冲突；本轮未擅自改写语料或加特判，已附完整实测证据交由 NEED_HUMAN 裁定。

## P3：规范裁定

- 发现于：STEP0_IMPL，2026-11-25 18:28:41 +09:00
- 现象：完成 T-20261125-assoc-proj-category 第 0 步设计卡、正交与 5 维模块实测及 4627：任务 T-20261125-assoc-proj-category 已完成第 0 步全量触点清查、设计卡、42+5 组正交与 5 维模块实测以及隔离原型全仓影响面预扫（4627 文件）。发停原因有三项需项目负责人一次性拍板：（1）交接单 §

## P4：流程摩擦

- 发现于：ACCEPTING，2026-11-25 19:17:56 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】交接单“用户已定”第 2 条要求验收线把规范口径的确认结果补记在该节，但编排模式只允许验收线追加交接单末尾的结论；已改为在验收报告 §2 和交接单 `## 验收结论` 里补记 Q1 确认结果，原节不动。

## P5：流程摩擦

- 发现于：ACCEPTING，2026-11-25 19:17:56 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】主控确定性门禁全绿、impact_scan 预测外变化为 0，却没能发现本单引入的视图容器健全性回归（全仓没有对应样本），只能靠留出探针发现；已在返工条目里要求补语料，作为门禁覆盖面的提醒上报。

## P6：验收返工

- 发现于：ACCEPTING，2026-11-25 19:17:56 +09:00
- 现象：验收线退回（含健全性缺陷 2 个，自主返工）：R1（健全性回归）：修 borrow_cfg/types.ts#abstractNameMayBeView 的集合作用域分支，只把根是当前函数类型形参的抽象投影交给 decl_check（可让 checkViewContainer 拿到函数的 allTypeParams 来区分）；具体根投影 <assoc:C.Item> 先归一再判，归一不了就失败关闭为可能是视图。把探针 H21、H23b（docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/）落成 E0203 反例语料（mode: run）。；R2（健全性漏报，D256 范围）：borrow_cfg 的 storageClass 对泛型类型具体实例化后 subst 产生的具体投影 <assoc:C.Item> 按 impl 关联类型绑定归一（next/01 §1.1 第 3 条），归一不了时失败关闭为 unique。把 H19（enum E<C>、C.Item=String、二次 own）和 H22 的结构体变体落成 E0201 反例，再补 C.Item=i64 时可复制的近邻正例（jrt 实跑）。在日志里说明 E0345-N320 是否接受叠报 E0211；如果要给 BcModule 增加绑定表，说明它不属于改公共类型表示或摘要格式。；R3（误拒）：decl_check/check.ts 结构体字面量约束检查只对裸形参字段（fDecl.type.path.length === 1）用 path[0] 查约束，投影字段 T.Item 不按 T 的约束检查；H11（泛型）、H11b（具体实例）落成正例语料并 jrt 实跑。；R4（漏测）：给 bound_alias.ts#resolveAssocProjBounds 的歧义失败关闭（hits.length !== 1）补反例语料（H24 / H24b 形态：同模块两个 trait 都声明 Item，struct H<T: A + B> { p: heap T.Item } 报 E0515），并复跑撤回变异确认变红。；返工后对 R1、R2 的新分支各补一刀撤回变异，任务日志的修法性质表补上这两条路径。

## P7：流程摩擦

- 发现于：ACCEPTING，2026-11-25 20:00:37 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】交接单“需要停下来问”第 2 条要求保守误拒时停下来问，验收 SOP §5 第 4 条又只允许 1 轮自动返工，但 SOP 只为健全性缺陷规定了第 2 轮熔断去向，“第 2 轮出现非健全性的本单误拒”该怎么处理没有写；我按交接单给 NEED_HUMAN，gate_type 选 REWORK_LIMIT。

## P8：返工上限

- 发现于：ACCEPTING，2026-11-25 20:00:37 +09:00
- 现象：返工复核：首轮 R1～R4 全部根本修好，健全性缺陷清零；但新查出一处本单引入的保守误拒（泛型类型字段投影丢了所属 tr：本单修 D256（Major，健全性）、D255、D254：关联类型投影 T.Item 在各个判定入口统一按泛型形参的规则处理。首轮验收退回了 R1～R4（视图容器回归、具体实例化存储类漏报、结构体字面量误报、歧义分支漏测），本轮返工全部根

