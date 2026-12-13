# T-20261212-fvm-1-frontend-attrs-guards-d466 · 决策单 Q2：返工上限 · FVM-1 返工复核：首轮三项返工（方法调用纯度改为读检查器的单源结果并失败关闭、子句顺序按文法收紧、R01 同步）均复

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261212-fvm-1
- 任务：T-20261212-fvm-1-frontend-attrs-guards-d466 · FVM-1 返工复核：首轮三项返工（方法调用纯度改为读检查器的单源结果并失败关闭、子句顺序按文法收紧、R01 同步）均复
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261212-fvm-1-frontend-attrs-guards-d466 @ 1dd7bc59

## 2. 完整背景与具体现象

FVM-1 给循环 invariant/decreases 和函数 decreases 新增了纯度检查 E0801（R05 §2.2、R15：规约表达式不得调用含 mut/own 形参或非空 EffectSummary 的函数，不得间接调用未知函数值）。首轮验收发现 verify/spec_purity.ts 对方法调用自己另做一套查表、查不到就放行，导致跨模块、泛型约束、dyn 上的 mut self 方法漏报（R1），退回返工。返工轮改为由 decl_check 在调用点写入 inst.callee，spec_purity 直接读取并在查不到时失败关闭，R1、R2（子句顺序）、R3（R01 §2.3）均复核通过。但用户算符路径仍保留同一个“平行查表、查不到就放行”的写法，同类问题连续第二轮出现，按铁律 5 须由用户决定后续处置。另外，trait/dyn 分派调用的效果该怎么算，规范没有写明。

## 3. 实测证据与影响面

① N1：探针 r05_user_operator_io_pkg/case.jn（包 allow_effects=IO），impl V 中 @operator("==") fn eq 调用 io.println，while 循环 invariant a == b 零诊断；单文件版 r05 只报 E0204，没有 E0801。对照探针 r03（同样做 IO 的普通方法 c.peek()）能报 E0801。根因：spec_purity.checkOpInst 用 impl#<entity.id> 或 entity.head 去比对 inst.opCall.implId，但检查器写入的是 implIdOf 生成的“trait|模式|约束后缀”格式（decl_check/operators.ts 第 392 行、impl_pat.ts 第 354 行），永远对不上，所有用户算符的被调纯度检查都在空转。② N2：探针 r01_generic_readonly_impl_io_pkg（泛型 T: Peek 的 invariant t.peek()）和 r02_dyn_readonly_impl_io_pkg（dyn Peek 的 invariant d.peek()）零诊断，而 impl Peek for C 的 peek(self) 做了 IO（包授予 IO 时按 E0506 合法）；实施方的 E0801-P3 已把 trait 约束 / dyn 只读调用定为合法。③ 其余全部通过：主控 regress --full 50/50，catalog 一致，fuzz 种子 741214002 健全性缺陷 0；impact_scan 2 处预测外 newReject 都是基准新合入的 S3-Spin-2 探针里 assert 同行无分号，属 D466 裁定 B 的预期效果；撤回变异 MR1、MR3、MR4 被拦下，MR2（去掉点分调用失败关闭兜底）没有语料拦下。④ 规约表达式在 jrt 和 C99 中都被擦除，以上漏报不会造成运行期违例，但 FVM-2 的验证健全性以 E0801 纯度为前提。

## 4. 备选方案详细对比

- **退回实施线再修一轮（推荐）：先在任务日志写 spec_purity 全部被调路径单源化的结构说明，再修 N1（算符改为读取检查器选中的提供者，查不到就失败关闭），N2 按你给的口径处理（建议：trait 所在包允许的效果集非空就报 E0801），并补 2f 兜底的锁定语料**（选项 A）：优点：E0801 承诺完整兑现，FVM-2 可以直接依赖纯度前提，修改仍局限在 spec_purity 和 decl_check 写入点，范围小。缺点：多一轮返工；N2 需要你同时给出口径，涉及 R05 §2.2 措辞和 E0801-P3 是否改为反例。
- **本单按现状收尾：R1–R3 已修好，N1（算符纯度空转）与 N2（分派调用效果口径）领号登记台账，排在 FVM-2 开工前修**（选项 B）：优点：FVM-1 的语法、属性、D466、E43 等主体交付立即可合入，不阻塞后续切片排期；漏报只影响被擦除的规约表达式，没有运行期风险。缺点：等于缩小已确认范围，E0801 带着已知漏报合入；FVM-2 之前必须先补，否则验证健全性前提不成立。
- **暂停本单，等你另行安排**（选项 C）：优点：不做任何取舍。缺点：FVM-1 及后续 FVM-2～4 整体延后，分支会继续落后 develop。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261212-fvm-1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261212-fvm-1-frontend-attrs-guards-d466 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：再修一轮
- 拍板人：human，2026-12-13 15:22:35 +09:00
