# T-20261125-s2-3-2b-arena-elide-diff · 决策单 Q1：范围变更 · 第 0 步设计卡（共用设计卡 §11 加任务日志）结构合格：单一出口、3 处差距、两类前提判定器、12 条失败关闭防线、

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-3-2-arena-jrt
- 任务：T-20261125-s2-3-2b-arena-elide-diff · 第 0 步设计卡（共用设计卡 §11 加任务日志）结构合格：单一出口、3 处差距、两类前提判定器、12 条失败关闭防线、
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261125-s2-3-2b-arena-elide-diff @ f40695e5

## 2. 完整背景与具体现象

本单是 S2.3-2 第 2 单，任务是给 jrt 的 Arena 访问加一个“后端检查消除”开关，再做开、关两种模式的差分测试。交接单“不做什么”规定不改第 1 单的运行期语义，需要改的要说明理由并停下来问。设计卡 §11.9 B 节列了两个待裁定项。B1：是否允许改 compiler/runtime/arena_rt.ts 中第 1 单预留但从未启用的 opts.elideBorrow === true 分支。B2：确认沿用第 1 单 Q1 的 A6（jrt 默认关闭消除），开关命名为 GenOptions.elideArenaChecks、run.ts 的 load(..., genOpts)、jenny run --elide-arena-checks、环境变量 JENNY_ELIDE_ARENA_CHECKS=1。

## 3. 实测证据与影响面

验收线在导出副本上核实了以下几点。（1）arena_rt.ts 中 borrow_read_obj、borrow_read_slice、borrow_mut_obj、borrow_mut_slice 四个分支（第 1042、1076、1108、1142 行）把 checkBorrowCap、has*Conflict* 入口冲突检查和 entry.borrow++/active*.push 登记都包在 if (!elideBorrow) 里；read_copy（第 1031 行）和 write_single（第 1173 行）写的是 !elideBorrow && has*Conflict*。也就是说，一旦打开消除，入口冲突检查和写检查点会跟着登记一起被跳过。（2）规范只允许省登记，不允许省检查：next/04 §4.5 第二类针对的是“借用侧表登记项与 KR”；next/03 §8.6 的 E-1 规定“写检查点的检查永不消除”，E-2 规定“借用可以不登记 KB”。（3）设计卡给出的反例：fn read_kind(p: arena Node) 的函数体是纯直线段，满足第二类全部前提；但调用方持有 val g = p.get_mut()? 时调用它，关消除返回 Err(ArenaError.Borrowed)，而按现有分支开消除会返回 Ok，两种模式结果分叉。（4）dropArenaGuard（第 1269 行）已经按 elidedBorrow 提前返回，和选项 A“只跳过登记”的做法吻合。全仓库目前没有任何地方启用 elideBorrow:true，jrt_tests 第 1813～1815 行只覆盖 elideCheck。（5）第 1 单决策单 Q1 已在 2026-11-25 18:39:08 拍板 A6 = A（默认关闭）。（6）其余结构核对通过：gen.ts 共 20 处 arenaEmit.emitAccess（grep 命中 21 行，含第 4385 行注释）；新判定器放在 backend/js/arena_elide.ts，不 import verify/；impact-predict 三项都为空，与“不改检查器”的方案一致；E41 编号在当前基线上未被占用。另有 3 条补充要求已写进 step0_notes，最重要的是析构钩子要按用户调用处理（P-35 R2 第一类第 1 条）。

## 4. 备选方案详细对比

- **（推荐）B1 选 A：只改 arena_rt.ts 中 elideBorrow:true 分支的约 12 行，保留入口冲突检查和写检查，只跳过 checkBorrowCap、登记和 KR，默认关闭路径不变；B2 确认沿用 Q1 的 A6 和四层开关命名；step0_notes 追加进交接单后直接进入编码**（选项 A）：优点：和 next/04 §4.5、next/03 E-1/E-2 逐字对齐；形参函数也能实测出第二类消除率；用 review/cx03 原文 f(p, q) 就能单独抓到“去掉别名写前提”的变异 E-M1。缺点：会改到第 1 单交付的运行期文件，虽然只是从未启用的分支，验收时要加单测证明默认路径一字未变。
- **B1 选 B：arena_rt.ts 一个字节都不改，判定器加第 5 条前提，第二类消除只对本函数新建且未逃逸的局部 BumpArena 放行；B2 同上；带 step0_notes 进入编码**（选项 B）：优点：完全不碰第 1 单代码，范围最干净。缺点：形参函数的第二类消除率归零，用 cx03 原文没法单独隔离“别名写前提”，变异 E-M1 得另造用例去抓；预留分支里“连检查一起跳过”的隐患还留在代码里，以后 C99 或 S2.6 复用时得重新处理。
- **裁定同 A，但先退回第 0 步，把 step0_notes 里的析构钩子、键碰撞、借用去向三条正式写进设计卡和失败关闭防线清单，再交验收线复核**（选项 C）：优点：析构钩子这个漏掉的 kill 点在编码前就完成事前评审。缺点：多一轮第 0 步，大约耽误一个实施周期；这三条都是收紧判定、不改结构，按 step0_notes 带进编码同样可控。
- **暂停本单，等您另行审阅后再定**（选项 D）：优点：可以对 B1 作上面以外的安排，比如先去改第 1 单。缺点：S2.3-2 第 2 单整体停滞。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-s2-3-2b-arena-elide-diff --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续
- 拍板人：human，2026-11-25 22:31:13 +09:00
