# T-20261123-d236-temp-arg-view-origin · 决策单 Q2：健全性红线 · D236 修复独立验收：修法根本、门禁全绿，留出探针与对照组都符合期望；但查出一处基线就有、根因不同的健全性缺陷 D24

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-s2-wave1
- 任务：T-20261123-d236-temp-arg-view-origin · D236 修复独立验收：修法根本、门禁全绿，留出探针与对照组都符合期望；但查出一处基线就有、根因不同的健全性缺陷 D24
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261123-d236-temp-arg-view-origin @ a6ec7784

## 2. 完整背景与具体现象

T-20261123-d236-temp-arg-view-origin（验收对象 33945f63）修复 D236。独立验收确认这次修复本身合格：FlowContract 收口到 borrow_cfg/types.ts#flowContractEdges 这一处唯一定义，Trait 的 Self 改用哨兵编码并按调用点代换，mapTok("in") 对已知非视图实参返回空并带失败关闭前提，修法属根本解决。门禁 regress --full 40/40、--catalog 一致、impact_scan 预测外变化 0、新种子 20280014 fuzz 0/0；D236 复测探针 15/15；五维留出探针里本单声称修复的形态全部符合期望，近邻正例零误拒。但留出探针另外查出一处既有健全性缺陷 D248：返回类型是关联类型投影（T.Item / Self.Item）时，视图来源丢失。core/03 §3.6 明写契约边涉及的类型“含 Self、类型形参、关联类型”。按验收 SOP §5 第 4 条，首轮新发现的重大既有健全性缺陷要由用户定夺，不能直接给“已验收”。

## 3. 实测证据与影响面

探针 docs/design/archive/v0.2-acceptance-probes/2026-11-24_d236_acceptance_probes/run_probes.mjs：H21（trait Gt { type Item; fn get(self) -> Self.Item }；fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }；val v: str = via_gt(Holder { s: buf.as_str() }) 后改写 buf 再读 v），在 33945f63 与基线 ab00da31 上都是 check 退出码 0、run --unchecked --fn f 报 UAF；H26（改成内层块具名局部 h，与临时值无关）结果相同；对照 H27（同一 trait 静态解析调用）正确报 E0202。根因：ownership_checker.ts checkRetView（第 1811 行）在返回类型不是视图时直接返回、不记录 FlowImpl.ret，而 borrow_cfg/types.ts isView（第 372 行）把投影名判成非视图。撤回变异 A1（去掉本单新加的 retMayBeView 守卫）后 H21 仍然漏报，证实不是本单引入。已登记台账 D248（开放，Major，健全性）；另登记 D249（Minor 误报：泛型 trait 形参与调用方形参同名时报 E0345，同构对 H15a/H15b、H16a/H16b）。报告：docs/tests/2026-11-24_d236_temp_arg_view_origin_acceptance.md。

## 4. 备选方案详细对比

- **D236 按“已验收（根本）”收尾，D248 和 D247 一样留在台账，另开独立修复单排期（推荐）**（选项 A）：优点：D236 已经修好且实测零误拒、零影响面变化，可以立刻合入，关掉一批运行期 UAF；D248 改的是 isView / checkRetView 这类共享谓词，影响面大，单独成单更容易做全仓影响评估。缺点：合入后 D248 这条 UAF 路径暂时还开着，要靠后续单关闭；验收线需要在复核轮补写 D236 的“已验收”状态。
- **扩大本单范围，退回实施线把 D248 一并修掉（让关联类型投影按类型形参同样的口径保守判视，并补正反例语料）**（选项 B）：优点：一次合入关掉两处健全性漏洞。缺点：超出交接单“根因不同另行处理”的约定；要改的是共享谓词 isView 或 checkRetView，必须重做第 0 步影响预测和全仓 impact_scan，可能带来新的误拒，延迟已经就绪的 D236 合入。
- **暂停本单，把 D247（默认方法体 Self）、D248（关联类型投影）与 D236 放在一起，重新规划一张 trait 相关视图来源的专项单**（选项 C）：优点：三处缺陷都出在 trait 签名和视图来源的接合部，统一设计能避免连环补丁。缺点：D236 的修复要等专项单一起合入，现有 UAF 修复延后落地。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-d236-temp-arg-view-origin_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-s2-wave1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261123-d236-temp-arg-view-origin --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：好的
- 拍板人：human，2026-11-24 13:07:57 +09:00
