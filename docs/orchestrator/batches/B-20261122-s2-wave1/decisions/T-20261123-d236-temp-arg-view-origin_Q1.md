# T-20261123-d236-temp-arg-view-origin · 决策单 Q1：范围变更 · 完成 D236 第 0 步根因定位、设计卡、全仓 impact_scan（4430 文件零变化）与正交扫描；发现不同根因

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-s2-wave1
- 任务：T-20261123-d236-temp-arg-view-origin · 完成 D236 第 0 步根因定位、设计卡、全仓 impact_scan（4430 文件零变化）与正交扫描；发现不同根因
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261123-d236-temp-arg-view-origin @ a7da57f0

## 2. 完整背景与具体现象

第 0 步已定位 D236 的唯一根因（FlowContract 签名契约在 ownership_checker 与 flow_summary 两处平行实现，存在 Trait Self 未代换、误用调用方 viewParams、In 与 Place 误写 else if 互斥三处联动缺陷），且已在导出副本原型上实测确认：单一根本修法（收口为 borrow_cfg/types.ts#flowContractEdges 并透传 substEnv）可一次性关闭全部 9 个复测漏报探针与 33 个正交漏报格，全仓 4430 个文件 impact_scan 零变化、零误拒。但在第 0 步正交扫描第 5 行（未覆盖的 trait 默认方法）时，额外发现一处与 D236 不同根因的健全性漏洞并已按交接单要求新登记台账 D247：在 TraitDecl 默认方法体内经 self 调用其他 trait 方法并写入 mut 去向时，未按 core/03 §3.3a 报 E0203，且在应用 D236 完整修复后依然零诊断放行、运行期触发真实 UAF。按交接单第 0 步第 2 项与“需要停下来问”第 4 条，不同根因漏洞须先登台账并交用户裁定排期、本单不顺手修。

## 3. 实测证据与影响面

1. D236 同根因实测：起点 9b95216e 复跑 15 探针与基线 7739792a 15/15 一致；导出副本原型修复后 9/9 漏报全部按 core/03 §3.1/§3.4/§3.6/§3.7 报码（generic_temp 按 §3.3/§3.6/§3.7 报 E0207 与 E0202），6/6 对照组不变；53 格正交矩阵中 33 个同根因漏报格（含 dyn / heap dyn / 泛型约束 / mut 去向 / Req 复合结构经函数值、闭包、前向引用、纯 .jni、默认方法调用 / 跨模块）全部转红报码，全部正例保持零诊断；全仓 4430 个 .jn/.jni 文件 impact_scan 结果为相同 4430、新增拒绝 0、新增接受 0、其他变化 0；typecheck 0 错，sema/run_tests 与 m2_gate 全过，patch_census 七列全为 +0。
2. D247 不同根因实测（docs/ledger/compiler.md 已登记，任务日志 §2.4 / §3 R5_default_body_bad_mut）：TraitDecl 默认方法体内写 dst.s = self.get()，对应 impl 返回自有 String 缓冲视图，调用方内层块调 ob.leak(mut dst) 后出块读 dst.s.len()；在起点 9b95216e 与 D236 原型修复版上均实测 jenny check 退出码 0（零诊断），jenny run --unchecked --fn f 退出码 1 并报 [UAF] 字符串缓冲已释放。原因独立于 FlowContract：decl_check 在 TraitDecl 默认方法体内保留 self 的类型为 Self，而 borrow_cfg/build.ts:1418 未把 Self 纳入默认方法体的 typeParams 与 typeParamBounds，导致 borrow_cfg/types.ts#builtinSig 对 self.get() 返回 null（根本未进入 FlowContract），同时 ownership_checker.ts#checkFn 的 legalRet/self.origin 缺失 in:self/place:self，且 calleeKey 对 viaDefault 静态调用查找的键与 Tr.m 的 FlowImpl 键不一致。

## 4. 备选方案详细对比

- **按当前设计卡推进 D236 编码实施，D247 保持台账登记并另开独立修复单排期（推荐）**（选项 A）：优点：严格遵守本单边界与单一根因原则，D236 方案已通过全仓 4430 文件零误拒验证，可立即进入 STEP0_REVIEW 与编码；D247 单独成单便于同时收口 TraitDecl 默认方法体 Self 解析与 core/03 §3.6 默认方法单份 FlowImpl 复用。缺点：D247 需排在后续小单中关闭，合入前该 UAF 路径仍开放。
- **扩大本单范围，将 D247 一并纳入本单修复（补写 D247 设计卡后再进第 0 步核对）**（选项 B）：优点：一次合入同时关闭 D236 与 D247 两处健全性 UAF。缺点：超出原交接单范围，需额外触及 TraitDecl 默认方法体 Self 绑定、checkFn 与 viaDefault 的 FlowImpl 键查找，增加影响面与复核复杂度，需重跑第 0 步设计卡补充与全仓 impact_scan。
- **暂停本单，先单独调整 Wave 1 排期（例如优先处理 D247 或合并规划）**（选项 C）：优点：可由负责人统筹排期优先级。缺点：延迟已就绪的 D236 修复落地。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-d236-temp-arg-view-origin_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-s2-wave1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261123-d236-temp-arg-view-origin --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续
- 拍板人：human，2026-11-24 11:47:58 +09:00
