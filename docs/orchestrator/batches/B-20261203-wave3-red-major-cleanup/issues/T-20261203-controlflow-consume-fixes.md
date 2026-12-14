# T-20261203-controlflow-consume-fixes 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-04 02:18:47 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“检索方法”一节给出的复核命令都是 git grep，但只读核对用的导出副本没有 .git，没法照原命令复核，改用 grep/rg 做等价检索；这次核对没有受影响。

## P2：规范裁定

- 发现于：STEP0_REVIEW，2026-12-04 02:18:47 +09:00
- 现象：第 0 步设计卡触点核对：D359 的解包消费检查、D360、D361 报 E0207、D363 连带修复在结构和规范依：D362：`val d: dyn Show = r catch _ { r2 }`（r 的类型是 `Res ! MyErr`，r2 是 Res）在基线上 check 零诊断，运行时报 [UAF]。原因是 gen.ts 先把 r 复制进语句临

## P3：验收返工

- 发现于：ACCEPTING，2026-12-04 03:22:03 +09:00
- 现象：验收线退回：R1（D359 泛型漏路径）：泛型函数里拥有绑定的 return o?（own o: T? 形参、T? 或 T ! E 拥有局部），以及返回臂尾 return if c { o? } else { null }，新报 E0211，而 return o 与具体类型的 return o? 都不报。根因：checkReturnConsume 与返回臂尾检查在返回类型 isViewTy 为真时直接 checkExpr，落进本单新加的 unwrap→copyPlace。修法：对“unwrap 内层为整绑定路径”按 return o 同一套逻辑处理——拥有的 unique/shared 绑定 markMoved，非拥有绑定报 E0211，并保留 noteExitEdge（D133 失败边）；不要在 case "unwrap" 里按语法形状另开特判。；补测：在 spec_corpus 补泛型正例（own o: T? 的 return o? 与 return if c { o? } else { null }，以及 T ! E 拥有局部的 return r?），再补泛型只读形参 fn f<T>(o: T?) -> T? { return o? } 仍报 E0211 的反例。锁定探针 docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/local/h02b_ret_prop_generic.jn 返工后应为 0 诊断、run 0 违例。

