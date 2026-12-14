# T-20261205-slice-c-2-literals-shells · 决策单 Q2：返工上限 · 切片 C-2 二轮复核：结构修法（移位结果直接复用左操作数类型）根治了浮点放行缺陷，本单健全性缺陷清零，前两轮 95 项

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261205-slice-c-solver
- 任务：T-20261205-slice-c-2-literals-shells · 切片 C-2 二轮复核：结构修法（移位结果直接复用左操作数类型）根治了浮点放行缺陷，本单健全性缺陷清零，前两轮 95 项
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261205-slice-c-2-literals-shells @ 008546b5

## 2. 完整背景与具体现象

切片 C-2 已是第 3 轮验收（返工总上限 3 轮）。本轮实施方按决策 Q1=A 做了结构修法：solver.ts 的 collectExprInfer 移位分支直接复用左操作数的 InferTy，runPhase2a 的 Shift 把浮点期望传给左操作数，按 R03 §1.2 第三类报 E0339，并退掉了上轮的 pendingShiftsForRoot 看穿补强。本单健全性缺陷为 0，D327/D348/D349/S-3/FlexMask 退役全部合格。上轮返工条目 3 要求“浮点移位量（如 1 << 2.5）按 R02 §1.1 第 4 条恢复 E0313”，实施方在 solveBinaryOperandsInfer 里按 literalFamily(e.right) === "float" 判断，只覆盖了直接写的浮点字面量。移位量是含浮点字面量的 if/match 壳时仍报 E0345，基线报 E0313。这个问题和条目 3 同根，首轮 d7848fb8 起就存在。

## 3. 实测证据与影响面

留出探针 docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T01–T04：1 << (if x > 0 { 2.5 } else { 1.5 })、1 << (match x { 0 -> { 2.5 } _ -> { 1.5 } })、x << (if x > 0 { 2.5 } else { 1 })、(1 << (if … { 2.5 } else { 1.5 }), 1).p1。待验树 d01a29f7 各报 1 条 E0345（“移位运算符 << 的右操作数须为整数类型，实得 f64”），merge-base 23dbe008 报 E0313（T01/T02/T04 每个浮点叶子各 1 条，共 2 条；T03 1 条），首轮 d7848fb8 与一轮复核 f50fa1a1 也都是 E0345。直接写法（T05：1 << 2.5、1 << -2.5、1 << (2.5)、1 << (o ?? 2.5)、x << 2.5）已恢复 E0313。两侧都拒绝，只是诊断码和条数不同；全仓语料与 impact_scan 的 8143 个可比文件中没有这种写法。其余：regress 47/47，E16 3114/3114，fuzz 种子 464971005 健全性缺陷 0/0；留出探针 run.sh 共 107 项，待验树 100 OK / 7 MISMATCH（T01–T04 码漂移 4 项，另有基线既有的 D388 1 项、D389 2 项，已登记台账）；撤回变异 MZ-1（E0339-N206～N214 全红）、MZ-2（E0313-N39 红）、MZ-3（E0345-P118～P121 全红）。报告：docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md。

## 4. 备选方案详细对比

- **本单按已验收收尾，码漂移登记新台账留给切片 C 后续单（推荐）**（选项 A）：优点：本单所有健全性目标和 D327/D348/D349/S-3/FlexMask 退役都已合格，剩下的只是拒绝程序时的报错码不同，不放行任何坏程序；批次可以推进到 C-3，而 C-3 会继续改写同一求解器，正好顺带修。缺点：等于缩小上轮返工条目 3 的已确认范围，这几种写法的诊断暂时和基线不一致。选此项后，验收线登记一条码漂移台账，并把 D327/D348/D349 追加为“已验收（根本）”。
- **再退回实施线改一轮（最后一轮）**（选项 B）：优点：诊断码完全对齐基线和 R02 §1.1 第 4 条。修法明确：不论右操作数长什么样，都把整数期望下推给移位量，由叶子报 E0313，去掉按 literalFamily 判断的形状补丁；再补 if/match 壳移位量语料锁，留出探针 run.sh 的 T01–T04 须符合。缺点：用掉最后一轮返工额度，批次再拖一轮；如果改动又引出新问题，就没有余量了。
- **暂停，等人工处理**（选项 C）：不改变任何内容，任务保持暂停；你可以自己看一下代码或规范口径再决定。缺点是批次停在这一单。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261205-slice-c-solver/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261205-slice-c-2-literals-shells --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐收尾
- 拍板人：human，2026-12-06 21:38:07 +09:00
