# T-20261202-d342-shell-implicit-move · 决策单 Q1：范围变更 · 完成 D342 第 0 步全 BcExpr 触点审计、结构设计卡、导出副本原型 7,382 文件预扫（0 新增拒绝）及 

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-d342-shell-implicit-move
- 任务：T-20261202-d342-shell-implicit-move · 完成 D342 第 0 步全 BcExpr 触点审计、结构设计卡、导出副本原型 7,382 文件预扫（0 新增拒绝）及 
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261202-d342-shell-implicit-move @ ac819d0a

## 2. 完整背景与具体现象

交接单 T-20261202-d342-shell-implicit-move.md 中两条明确要求在基线 bb865254 下实测互斥：① §“用户已定”第 2 条要求对齐 core/02 §3.1 第 4 条，让 return 位置的控制流壳各臂尾表达式“（及 catch 成功边）”均免写 own 并由检查器按拥有绑定置 Moved；② §3“不做什么”明确禁止修改 compiler/src/backend/js/gen.ts 与 compiler/runtime/jrt.ts。然而 gen.ts:4210-4232 生成 CatchExpr 时，对成功边 e.inner 恒发射 rt.use 复制（从不调 rt.retBinding 移交），仅对 catch 臂尾 e.body 经 armTail/retValue 调 rt.retBinding 移交。因此若不改 gen.ts 而按第 2 条在 ownership_checker.ts 放行 return r catch _ { r2 }，检查器零诊断通过但运行期函数出口析构 r 后返回值悬垂，必现 [UAF] 内存违例。

## 3. 实测证据与影响面

1）基线 bb865254 实测 docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_d342_repro.jn：jenny check 0 诊断，jenny run 11/11 违例，其中 5_ret_catch_owned_uaf_gen_conflict（return r catch _ { r2 }，r 与 r2 均为本地拥有 Res ! MyErr / Res）触发 violation [UAF] 堆块已释放；2）导出副本方案 A 原型（仅改 ownership_checker.ts，要求 catch 成功边在所有位置均显式 own、catch 臂尾在 return 位仍免写 own）实测：tsc 0 错误，proto_pos_run.jn（含 return (own r) catch _ { r2 }）9/9 运行通过且 0 违例，proto_neg_e0211.jn 16 组负例精确报 24 条错误（23 条 E0211_IMPLICIT_MOVE_FORBIDDEN + 1 条 E0201_USE_AFTER_OWN），spec_corpus E0204 94/94、E0211 104/104、ownership_tests.ts 15/15 全过，全仓 7,382 个文件 impact_scan 新增拒绝 0、新增接受 0、仅 2 个既有负例探针（r07_two_traits_host_tc_ok.jn 与 f1_local.jn）补报漏检的 E0211。

## 4. 备选方案详细对比

- **（推荐）不改 gen.ts，catch 成功边即使在 return 内也要求显式 own（catch 臂尾仍免写 own）**（选项 A）：优点：严守“不改 gen.ts/jrt.ts”边界，与其他批次零文件冲突；语义上 catch 成功边与 ?? / coalesce 左侧同属解包消费（拆 T ! E 拿 T 或 err），统一显式 own 逻辑自洽；原型已全量验证 7,382 文件 0 新增拒绝且 0 运行违例。缺点：相对交接单 §“用户已定”第 2 条括号内的“（及 catch 成功边）”略有收紧，用户在 return 中对具名 UniqueMove Result 需写 return (own r) catch _ { r2 }。
- **扩单允许改 gen.ts，使 return 位置的 CatchExpr.inner 对拥有绑定走 rt.retBinding 移交，保留免写 own**（选项 B）：优点：与交接单 §“用户已定”第 2 条字面完全一致，允许 return r catch _ { r2 } 省略 own。缺点：扩大本单范围至 compiler/src/backend/js/gen.ts，需补充 gen.ts 侧第 0 步设计核对与撤回变异，并需协调与其他修改 gen.ts 批次的合入次序。
- **暂缓本单，待与新检出的 D359～D362 统一排期后再推进**（选项 C）：优点：可整体统筹控制流壳与解包表达式（含 PropagateExpr o? 及 gen.ts 丢弃块尾）的所有权与代码生成口径。缺点：延迟关闭 Wave 3 出口硬门槛 D342。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/decisions/T-20261202-d342-shell-implicit-move_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-d342-shell-implicit-move --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-03 02:19:37 +09:00
