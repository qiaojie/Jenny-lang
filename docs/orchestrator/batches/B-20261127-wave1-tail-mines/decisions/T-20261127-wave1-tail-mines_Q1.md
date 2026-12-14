# T-20261127-wave1-tail-mines · 决策单 Q1：范围变更 · 完成第 0 步结构设计卡、三张基线扫描矩阵（75+50+80 格）与 impact-predict（提交 d639605

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261127-wave1-tail-mines
- 任务：T-20261127-wave1-tail-mines · 完成第 0 步结构设计卡、三张基线扫描矩阵（75+50+80 格）与 impact-predict（提交 d639605
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261127-wave1-tail-mines @ 3a0b174c

## 2. 完整背景与具体现象

本单 T-20261127-wave1-tail-mines（B1）第 0 步已完成触点扫描、结构设计卡、三张基线正交矩阵实测与 impact-predict（提交 d6396055，任务日志 docs/log/tasks/T-20261127-wave1-tail-mines.md），实测同时命中交接单“需要停下来问（NEED_HUMAN）”前两条，合并一次呈报拍板：

1. D304（交接单条件 #1：检查器保证不了派生视图不比守卫长寿）：交接单要求在第 0 步定型候选 (a)（派生视图只借用不析构）与候选 (b)（守卫引用计数）前，必须对照 P-35 的 active_reads / active_muts / KR 登记并确认 ownership_checker 已保证派生视图不会比原守卫活得久，否则停下报 NEED_HUMAN。现行规范 next/04 §4.1（L342）规定 get()/get_mut() 产出的局部借用绑定是自己的来源根 Origin = {b}，next/04 §4.2（L388）规定读者计数由借用点隐式守卫在每个运行析构的出口恰好释放一次。但实测证实 compiler/src/verify/ownership_checker.ts 的 originOf（L2129-2141）给 s.get()?/s.get_mut()? 写入了指向外层胖指针 s 的 arena_tok 令牌而非局部守卫绑定 m 的 local 令牌，tokInfo（L2319-2360）对 arena_tok 返回 null，导致 blockExit（L1039-1055，E0202）与 absorbDest（L1818-1823，E0203）全部跳过校验，且 arenaDomainLock（L1458）随内层块弹出后不传给外层目标。由此，单纯在 jrt.ts 做候选 (a) 会在跨块逃逸场景留下 [UAF] 与只读侧表冲突漏检；而单纯做候选 (b) 引用计数不仅偏离 P-35 词法析构释放时机，对子切片 m[0..2] 产出裸 View 逃逸仍无法避免 [UAF]。

2. D299（交接单 §3 第 3 项与条件 #2：调用位置报码规范核对）：已逐字核对现行规范——core/01 §1.4 第 2 条（L79）写明“T? 不兼容非空 T，须先窄化”，core/02 §2.4（L134）写明 heap? T 访问前须先窄化，core/02 §2.3.1（L114）与 next/04 §4.2（L368）对未窄化 T? 使用均报 E0345，且既有语料 E0345-N5.jn 与编译器 check.ts:401/:1312 对不可调用值（含 TypeNullable）已统一发射 E0345；但 core/01 §1.4 第 1 条“检查位置”列表与 next/08 E0345 卡片正文未显式点名“函数值调用位置”，按交接单要求请一并确认本单沿用 E0345 且不改规范。

注：D306 丢弃位方案采用显式布尔参数 discarded 向下传递并删除 where !== "表达式语句" 比对，保持导出函数 check(dc, e, want, env, where) 5 参数签名完全不变，不触发条件 #3。

## 3. 实测证据与影响面

全部实测基于 origin/develop（cafdf7d6）/ 当前分支 HEAD（d6396055），探针已提交至 docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_step0/：
1. D304 检查器逃逸实测 3/3 漏检并触发 [UAF]：
   - p1_d304_assign_escape_uaf.jn（外层 var out 承接内层块 val m = s.get_mut()? 后 drop a 再读 out[0]）：jenny check 零诊断通过，jenny run 报 violation [UAF] Arena 视图所属底层块 #1 已释放（对照普通局部数组 val arr = [10, 20] 同写法报 E0203）；
   - p2_d304_block_tail_escape_uaf.jn（if 块尾流出内层 val m = s.get_mut()? 后 drop a 再读 out[0]）：jenny check 零诊断通过，jenny run 报 violation [UAF] Arena 切片视图所属底层块 #1 已释放（对照普通局部数组同写法报 E0202）；
   - p3_d304_subslice_escape_uaf.jn（内层块 out = m[0..2] 子切片逃逸后 drop a 再读 out[0]）：jenny check 零诊断通过，jenny run 报 violation [UAF] Arena 切片视图所属底层块 #1 已释放（因 m[0..2] 产出裸 View 不持 ArenaGuardV，即使候选 b 引用计数亦无法拦住）。
2. D304 基线矩阵 1（75 格，一格一文件）：全部 75 格 check 零诊断，jrt 实测 30 格触发 DOUBLE_DROP（arena_slice_mut 12 格、arena_slice_read 12 格、arena_str 6 格），arena_obj 30 格因 jrt.ts:5047 place() 解出 v.at 复制平凡值而 PASS。
3. D305 + D299 基线矩阵 2（50 格）：D305 漏报 8 格（index/call_res/mod_qual/method_ret × 少传/多传均零诊断）；D299 漏报 9 格（9 种被调形态可空未窄化均零诊断）；元组参照行 t.p0() 5/5 格命中既有 D300（E0339）；另照出同触点崩溃 p4_stmt_nonfn_callee_crash.jn（语句位 h.x(4) / a[0](4) 抛 TyCoverageError），满足 SOP §4.3 四门槛可随唯一入口自然收口为 E0345。
4. D306 基线矩阵 3（80 格 + p5）：顶层/嵌套/块中间语句位 if（6 格）、match（6 格）、嵌套 catch（2 格）及 void 函数体尾 if/catch（p5 4 处）均误报 E0345；值位 16/16 异型格均正确报 E0345。
5. 影响面与文档审计：全仓检索 library/、benchmarks/ 零未窄化可空函数调用；impact-predict 仅含 H09（新拒 E0346）与 H14 stmt_1..3（新接受）；docs_audit.ts 实测失效链接 0 个（161 个文件）。

## 4. 备选方案详细对比

- **（推荐）扩单同修 ownership_checker Arena 局部守卫来源根 + jrt 候选 (a)，并确认 D299 统一报 E0345（不改规范）**（选项 A）：优点：按 next/04 §4.1 既有规范让局部 Arena 借用绑定作为自身局部来源根（p1/p3 报 E0203、p2 报 E0202），彻底关闭 3 类跨块逃逸 UAF 与只读侧表绕过；jrt.ts Runtime.copy 按候选 (a) 产出非拥有视图/值，100% 忠实 P-35 词法析构释放 KR 与侧表，一次根治 D304 且不留新 🔴 Major 债务；D299 沿用现有 E0345 与 E0345-N5 / check.ts 一致。缺点：范围比原 B1 交接单扩大，新增修改 compiler/src/verify/ownership_checker.ts（预计 30–50 行 + 正反例语料），并需复核 E0202/E0203/E0325/E0328 既有语料影响面。
- **保持 B1 范围不变：jrt 仅按候选 (a) 清障 D304，将 ownership_checker 逃逸 UAF 另登 🔴 Major 台账高优单开；确认 D299 报 E0345**（选项 B）：优点：严格守住 B1 原定文件边界不碰 ownership_checker.ts，快速清零 D304 在作用域内 30 格 DOUBLE_DROP 并保持 P-35 词法释放时机，立即解锁 B2a。缺点：在后续 ownership_checker 修复单落地前，p1/p2/p3 跨块逃逸与只读侧表冲突绕过仍以 🔴 Major 开放项存在于 develop，随机 fuzz 仍有低概率撞上跨块赋值 UAF。
- **保持 B1 范围不变：jrt 按候选 (b) 给 ArenaGuardV 加引用计数，另登 ownership_checker 逃逸台账；确认 D299 报 E0345**（选项 C）：优点：不碰 ownership_checker.ts，且对 p1（out = m）可通过延长守卫寿命规避 UAF。缺点：偏离 P-35 / next/04 §4.2 词法守卫单次释放语义（KR 与 active_slice_reads 被推迟到最后一个副本死亡），仍无法解决 p3（m[0..2] 裸 View）的 UAF，且实现侵入 ArenaGuardV 与 dropGuard，后续修完 ownership_checker 后仍要拆回。
- **暂停本单，先补写 D299 调用位置规范条款并单开 ownership_checker 逃逸修复单后再恢复**（选项 D）：优点：规范文字与所有权检查前提完全齐备后再落地 B1。缺点：阻塞 B1 与依赖它的 B2a（jrt 严格 eq/binop 与 E28 SH/ 矩阵）推进节奏。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261127-wave1-tail-mines/decisions/T-20261127-wave1-tail-mines_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261127-wave1-tail-mines/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261127-wave1-tail-mines --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：好的
- 拍板人：human，2026-11-27 20:58:39 +09:00
