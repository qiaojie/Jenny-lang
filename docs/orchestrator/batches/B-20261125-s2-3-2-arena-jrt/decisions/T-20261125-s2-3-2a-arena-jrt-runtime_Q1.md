# T-20261125-s2-3-2a-arena-jrt-runtime · 决策单 Q1：规范裁定 · 第 0 步设计卡覆盖面较全：7 条必备失败关闭防线、两张矩阵、反例运行级验证格、26 条 skip 的去向和 12 刀撤

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-3-2-arena-jrt
- 任务：T-20261125-s2-3-2a-arena-jrt-runtime · 第 0 步设计卡覆盖面较全：7 条必备失败关闭防线、两张矩阵、反例运行级验证格、26 条 skip 的去向和 12 刀撤
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261125-s2-3-2a-arena-jrt-runtime @ cb3b0711

## 2. 完整背景与具体现象

S2.3-2 第 1 单（Arena 的 jrt 运行期语义）的第 0 步设计卡 docs/plan/archive/s2_3_2_arena_jrt_design.md 已交。卡的 §10 列了 6 个待裁定项：A1 runtime/03 §1 是否本单同步；A2 gen 饱和与 BORROW_COUNT_OVERFLOW 用测试专用上限参数触达；A3 OUT_OF_MEMORY 用测试专用 arenaAllocCap 触发；A4 ARENA_STALE_ACCESS 在 jrt 结果里归为故障（fault）类；A5(i) W0307-P2 只含 test 块，怎么执行；A5(ii) BumpArena.new 收到负 cap 怎么处理；A6 第 2 单的消除开关默认关。实施 SOP 规定待裁定项“未决不动相关代码”。另外验收线核对出 6 条返工项（R1～R6，见回执 rework_items）。

## 3. 实测证据与影响面

① 代际退役：next/04 §3.2 写明“gen == u32::MAX 的表项永久退役（不归还 freelist）”，设计卡 §2.4 却让 gen 加到上限的表项再复用一次（R1）。② 校验谓词多了 jrt 独有的 state 判断，Free 表项又已把 ownerDomain 清成 0n，撤回变异 M1 用 b02 不会变红（R2）。③ 检查器对 get()? 借用/复制的分类在 borrow_cfg IR 上（ownership_checker.ts:361、:1335、:2045～:2061），设计卡只写“可复用”，生成器另按上下文自分派，单一真值源没有落实（R3）。④ m[i] 写检查点由 jrt 按 Loc 标记触发，绕开了 ArenaEmitter 单一出口，卡里没有声明这个例外（R4）。⑤ FC-15 留有问号（R5）。⑥ A5(i) 选 A 会让 E0106-P8～P13 这 6 条非 Arena 正例开始执行 test 块断言，未预测（R6）。⑦ A5(ii)：arena.jni 声明 new(cap: isize)，next/04 §3.4 没有规定负 cap，属规范缺口。impact-predict 三项全空，与“只把纯分类器搬到 core/、不改检查器判定”的方案一致，合理。

## 4. 备选方案详细对比

- **（推荐）A1 选 A：本单不同步 runtime/03，已登记 G-35；A2、A3、A4、A6 都按设计卡推荐选 A；A5(i) 改选 B：不改 spec_corpus.ts，为 W0307-P2 补自由函数或在 exec_tests 锁定；A5(ii) 登记规范缺口，先按失败关闭的临时措施实现、不写锁定语料，日后再定。退回实施方按 R1～R6 重写第 0 步一次，再交验收线复核。**（选项 A）：优点：代际退役、M1 变异有效性、单一真值源和单一出口这几处结构问题在编码前定下来，避免编码中返工或连环补丁。缺点：多一轮第 0 步重写，约耽误一个实施周期；MINOR_FIX 类退回只剩这 1 次机会。
- **裁定内容同选项 A，但不重写第 0 步：R1～R6 和 step0_notes 作为补充要求追加进交接单，直接进入编码，由正式验收逐条核对。**（选项 B）：优点：省一轮第 0 步，进度最快。缺点：R3（get()? 分类怎么共用）与 R4（单一出口的例外）是结构选择，在编码中临场决定，没有事前评审；选错会在第 2 单差分测试或正式验收时整块返工。
- **暂停本单，待用户另行审阅设计卡（例如想让 runtime/03 同步、或对负 cap 有明确语义）后再定。**（选项 C）：优点：可以对 A1 或 A5(ii) 作不同于推荐的决定，必要时先改规范。缺点：本批次（含依赖本单的第 2 单）整体停滞。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-s2-3-2a-arena-jrt-runtime --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-11-25 18:39:08 +09:00
