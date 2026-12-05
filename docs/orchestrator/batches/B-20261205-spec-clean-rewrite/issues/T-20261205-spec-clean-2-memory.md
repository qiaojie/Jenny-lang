# T-20261205-spec-clean-2-memory 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 13:17:46 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.3 要求对 preflight.ts 传 --base origin/develop，但编排模式仅合入本地 develop 而不推送远端，origin/develop 停留在第 1 单合入前，实操中改按提示词口径使用 --base develop 完成本单净差异预检。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-05 13:52:02 +09:00
- 现象：验收线退回：R06 §6.2 全局共享 static 行照 next/02 §5.2 原义誊写：同步基线只允许 ThreadLocal<T>，并发下另允许 shared(mode) T、FiberLocal<T>；删去“与编译期常量静态”，括注恢复为“普通标量常量请改用 const”；R06 §1/§4.1、R07 §9 的“常量”措辞本轮不动（留待 G-56 裁定）。；替换 R09 §5.2.7 空洞反例：改用不经窄化的路径冻结写法（如字段 ptr: heap String；val sv: str = holder.ptr.as_str() 后写 holder.ptr = new heap String.from_str("x") 再用 sv），自验删去 sv 后零诊断。；任务日志“需留意事项（告知）”逐条披露 R08 §5 改写的源示例（p_opt ?? 改 .take() ??、s_opt ?? "" 改 enum 的 own 模式、vs.get(i) 改 vs[0]、窄化区 p_opt = null 改赋新节点、模式去 val）与 R07 第 15 行增补的诊断码，引用 G-56/G-57，更正“未发现新的跨卷实质语义矛盾”的表述。；（建议）R06 §6.1 泛型约束段“E0704（或对应泛型约束错 E0515）”改为单一结论，或回到源卷不点码写法（实测 T: Send 实例化违例报 E0515）。

