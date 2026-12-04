# T-20261204-wave3-final-red-majors · 决策单 Q1：规范裁定 · 完成 T-20261204-wave3-final-red-majors 第 0 步设计卡、全仓 8,050 文件 im

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261204-wave3-final-red-majors
- 任务：T-20261204-wave3-final-red-majors · 完成 T-20261204-wave3-final-red-majors 第 0 步设计卡、全仓 8,050 文件 im
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261204-wave3-final-red-majors @ 31d480ee

## 2. 完整背景与具体现象

任务 T-20261204-wave3-final-red-majors 第 0 步触点扫描发现：D374a 涉及现行规范空白，且交接单 §0 明确要求存在两种合法规范解读时必须挂起请用户拍板。现行 next/00 §3.4 仅规定 T? 上 p?.field 在左侧为 null 时求值为 null（R5c 仅禁方法链报 E0351），core/02 §2.3.1 / §3.1 / §4.1 仅覆盖显式解引用与模式借用绑定，未规定 T? 可选链访问 UniqueMove 字段（如 w: Wrap?、r: Res 为 UniqueMove）在只读实参位 peek_opt(w?.r) 以及多跳链中间段 w?.r?.n（终点 n: i64 非 UniqueMove）下的语义。当前检查器在绑定/赋值/返回位（val x: Res? = w?.r）已经由 copyPlace 报 E0211_IMPLICIT_MOVE_FORBIDDEN，但只读实参位与条件位走 checkExpr 放行，导致运行期浅复制 UniqueMove 触发 [DOUBLE_DROP]；同时多跳链 w?.r?.n 目前仅因 gen.ts OptChainExpr 漏掉 gplace 托管（D374b 泄漏）而偶然未触发双重释放，修 D374b 时必须协同确定口径。此外，经实测核正，D377（make_cb(own c)）已被检查器静态报 E0211 拒绝，不存在规范二选一，无需就此裁定。

## 3. 实测证据与影响面

基线 HEAD eb381c62 实测结果：(1) step0_new_majors_repro.jn 中 D374a（peek_opt(w?.r)）check 零诊断、run 报 violation [DOUBLE_DROP]；D374b（mk_wrap()?.n）报 2 处 [LEAK]；(2) 同构对照 val x: Res? = w?.r 已被 ownership_checker.ts copyPlace 报 E0211_IMPLICIT_MOVE_FORBIDDEN；(3) step0_repro.jn 中 D374a_mid（w?.r?.n）基线 check 零诊断、run 偶然 pass（仅因中间值未进 rt.tmp）；(4) 在导出副本上按推荐方案 A2（D376 placeRoots + D374a 最外层 UniqueMove 可选链报 E0211 并放行非 UniqueMove 终点的多跳链）执行全仓 impact_scan.ts：共扫描 8,050 个 .jn/.jni 文件（耗时 79.6 秒），相同 8,049 个，新增拒绝 1 个（仅 step0_new_majors_repro.jn 第 50 行两处 peek_opt(w?.r) 报 E0211，错误 0→2），新增接受 0 个，其他诊断变化 0 个，全仓既有语料零误拒。

## 4. 备选方案详细对比

- **（推荐）最外层结果为 UniqueMove 的 T? 可选链统一报 E0211，多跳链中终点非 UniqueMove（如 w?.r?.n）允许无拷贝链式下钻**（选项 A2）：优点：与未来 C99 后端完全同构（w ? &(w->r.n) : NULL，零特例非拥有临时 ABI，严格守恒 UniqueMove 禁按位浅拷贝公理）；全仓 8,050 文件实测 0 既有语料误拒；同时保留 w?.r?.n 这类直观标量/共享链读且无中间浅复制和泄漏。缺点：用户不能直接写 peek_opt(w?.r)，须按提示改用 if w is some(x) 或 match w 窄化借用。
- **逐段静态报 E0211——只要 T? 可选链任意一段字段类型为 UniqueMove（含 w?.r?.n 中间段）一律拒绝**（选项 A1）：优点：规则最简单、无需后端 optChainPath 链展平，同样满足 C99 同构且全仓既有语料 0 误拒。缺点：连带拒绝 w?.r?.n 这类本身不需要复制中间 UniqueMove 字段的标量链读，人体工学略逊于 A2。
- **放行只读实参位 peek_opt(w?.r) 与 w?.r?.n 的无拷贝借用（仅绑定/赋值/返回/构造值位维持 E0211）**（选项 B）：优点：peek_opt(w?.r) 维持零诊断（全仓 impact_scan 0 新增拒绝），书写更短。缺点：w 内存储的是 Res 而非 Res?，不存在可借用的 Res? 地址，未来 C99 后端须为可选链实参构造“浅拷贝 UniqueMove 进临时 Res_opt 栈槽但禁析构”的特例 ABI，打破 UniqueMove 禁浅拷贝与值析构均匀性，且在复合表达式与分支合流上易衍生新边界漏洞。
- **暂缓本单，待另行补充规范提案后再推进**（选项 HOLD）：优点：先在规范卷补齐完整条文再动编译器。缺点：会阻塞 Wave 3 最后 5 条开放 🔴 Major 清零与 S2.8-Z 升格进度。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261204-wave3-final-red-majors/decisions/T-20261204-wave3-final-red-majors_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261204-wave3-final-red-majors/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261204-wave3-final-red-majors --choice A2 --note "简短说明"

## 拍板记录

- 选择：A2（resume）
- 说明：按推荐
- 拍板人：human，2026-12-04 18:44:11 +09:00
