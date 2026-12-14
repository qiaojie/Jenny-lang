# T-20261125-d258-paired-assoc-binding 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-25 22:11:04 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-d258-paired-assoc-binding.md §“用户已定”第 38 行要求规范口径开跑前由用户确认并由验收线补记在该节，且 §“需要停下来问”第 77 行要求未确认时发 NEED_HUMAN，但编排器在确认结果未落盘交接单前已启动 STEP0_IMPL（且 docs/rules/agent_collaboration.md §4 禁止验收线回改交接单前文）；本轮完整提交第 0 步设计卡、正交实测与全仓预扫后，合并待确认项一次性发 NEED_HUMAN 交由决策单记录。

## P2：规范裁定

- 发现于：STEP0_IMPL，2026-11-25 22:11:04 +09:00
- 现象：完成 T-20261125-d258-paired-assoc-binding 第 0 步设计卡、ImplDecl 成分：任务 T-20261125-d258-paired-assoc-binding 已完成第 0 步根因定位、ImplDecl 成分清扫、正交扫描、设计卡与 4777 文件全仓隔离原型预扫并提交至 93dec2bc。本次停下请负责人一次性拍板两

## P3：验收返工

- 发现于：ACCEPTING，2026-11-25 23:11:11 +09:00
- 现象：验收线退回：compiler/src/frontend/blueprint_signature.ts 的 ser() 具体投影分支：宿主规范化后等于当前 impl 的 env.selfType，且尾段首名在 env.selfAssoc 中时，按与 Self.Name 相同的入口展开（共用一处逻辑，不复制；带同样的 seen 环路保护），让探针 L01（.jni -> Holder.Item vs .jn -> str）、L02（.jni -> Self.Item vs .jn -> Holder.Item）、L14（同 L02 但为 pub 方法）零诊断。；补配对目录正例语料锁住 L01/L02/L14 三种写法（无 pub 与 pub，返回位和形参位至少各一处），用 jrt 真执行断言；补一刀撤回变异，证明新语料能变红。；E0114-N33（自由函数 Holder.Item vs Holder）结论必须保持 E0114；D265（自由函数 / 其他 impl 宿主的具体投影归一）不在本轮范围，不要顺手做。；复跑 regress --full、--catalog、impact_scan（预测清单应仍只有 e07_trait_impl_method_sig 的 case.jni/case.jn），用 docs/design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs 复跑留出探针（期望 L01/L02/L14 转为符合，其余结论不变），并更新任务日志 §8。

