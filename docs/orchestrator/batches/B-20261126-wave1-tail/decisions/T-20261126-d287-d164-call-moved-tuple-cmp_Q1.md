# T-20261126-d287-d164-call-moved-tuple-cmp · 决策单 Q1：规范裁定 · 完成 G0 基线核验与 D287/D164 根因定位及正交扫描，发现 D164 交接单对无约束整数字面量元组比较的预期与

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-wave1-tail
- 任务：T-20261126-d287-d164-call-moved-tuple-cmp · 完成 G0 基线核验与 D287/D164 根因定位及正交扫描，发现 D164 交接单对无约束整数字面量元组比较的预期与
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-d287-d164-call-moved-tuple-cmp @ ccdba15c

## 2. 完整背景与具体现象

实施 D164（字面量元组作比较操作数）时，发现本单交接单与现行规范 core/01 §1.1 在“两侧均为未约束整数字面量元组”的比较语义上直接冲突，无法自行择一：现行规范 core/01 §1.1（第 33、40 行）与 next/00 §2.1 规则二明确规定，表达式中的整数/浮点字面量不设默认类型（不默认 i64/f64），比较运算符外层期望类型为 bool、不向操作数传播数值类型，两侧均为未定型字面量（如 1 < 2、1 == 2）必须报 E0312_LITERAL_TYPE_UNDETERMINED；而交接单 §4 与完成标准第 2 条要求复现件 d01_eq.jn（(1, 2) == (1, 2) 与 (1, true) != (1, false)）、d08_cmp_literal.jn（(1, 2) == (1, 2)）、d09_cmp_literal_lt.jn（(1, 2) < (1, 3)）的同构正例零诊断通过并 jrt 跑通——这三个用例两侧均含无任何类型约束的裸整数字面量，要让它们零诊断通过就必须在元组字面量内把无约束整数默认定型为 i64，与 core/01 §1.1 矛盾。此外，D287 已完成根因定位与 21 格正交扫描，规范无歧义，只需待 D164 口径拍板后一并编码落地。

## 3. 实测证据与影响面

1. 规范与基线对照（034afdb4，G0 基线 regress 41/41 通过）：core/01 §1.1 第 33、40 行与 next/00 §2.1 规则二要求无约束整数/浮点字面量报 E0312、不默认 i64/f64；spec_corpus/E0312/E0312-N1.jn 实测 1 > 2 报 E0312，基线实测 1 == 2 与 1 < 2 均报 E0312。
2. D164 基线实测与根因定位（均已复现）：
   (a) 无约束整数字面量元组：(1, 2) == (1, 2) 抛 TyCoverageError（2 个 TupleExpr 无 ty）；(1.0, 2.0) == (1.0, 2.0) 暴露内部哨兵报 E0313（“浮点字面量 1.0 不能定型为 <opaque>”）；(1, 2) < (1, 3) 报 E0345（“`<` 的操作数须为数值类型，实得 `(i64, i64)`”）。根因之一是 decl_check/check.ts TupleExpr 分支（第 1632 行）把 expected 为 null 时的元素期望 null 误转成 OPAQUE，吞掉了本应报出的 E0312；根因之二是 decl_check/check.ts checkBinaryCompat 里的 badLitOperand（第 469–481 行）早于 D144 编写，仅豁免 ==/!= 而把 </<=/>/>= 硬判为仅数值可用。
   (b) 自定型字面量元组与单侧带类型比较（按现行规范本应合法）：(true, false) == (true, false) 与 ("a", "b") == ("a", "b") 同样抛 TyCoverageError（因 decl_check/synth.ts synthRaw 对全部 LiteralExpr 含 bool/char/string 均返回 null，导致 TupleExpr synth 返回 null）；a < (1, 2)（a: (i64, i64)）、(false, true) < (true, false)、("a", true) < ("b", false)、a < ((1, true), "x") 以及标量/数组 false < true、"a" < "b"、'a' < 'b'、[false, true] < [true, false] 均被 badLitOperand 误报 E0345；a == (1, 2) 与 (1, 2) == a（a: (u8, u16)）因 checkBinaryCompat 第 513–525 行 litFits 只处理标量字面量而误报 E0345；(x, 2) == (1, y)（x: i64, y: i64）因 BinaryExpr 未做元组逐分量跨侧联合定型而误报 E0348。
   (c) 历史不一致旁证：数组字面量 [1, 2] == [1, 2] 在基线零诊断通过，因 decl_check/synth.ts ArrayLitExpr（第 669 行）调了 inferLiteralTargetType 将裸整数默认成 i64，但同时也导致 a == [1, 2]（a: [2]u8）误报 E0345。
3. D287 定位结论（无规范歧义）：verify/ownership_checker.ts checkCallModes（第 4136、4143 行）在 callee.kind === "ident" 时跳过了 checkExpr(call.callee)，导致 drop/own 移交后的局部或形参 heap fn 调用漏报 E0201（21 格扫描中 11 格漏报）；同函数还缺少被调表达式的同调用读预约，实测 cb(consume(own cb))、h.f(eat(own h))、a[0](eat(own a)) 均 check 零诊断而在 jrt 触发 violation [STALE_REF]，均属 core/02 §2.1 同根因，可在拍板后一并修复。

## 4. 备选方案详细对比

- **(推荐) 严格按现行规范 core/01 §1.1：无约束整/浮点字面量元组比较报 E0312，其余带类型/自定型/跨侧可定型元组比较零诊断放行**（选项 A）：优点：100% 遵守现行 core/01 §1.1（与 1 == 2 / 1 < 2 报 E0312 保持完全一致，不引入隐式默认 i64 规则分裂），且彻底修掉 (true, false) == (true, false) 崩溃、(1.0, 2.0) 暴露 <opaque>、a < (1, 2) 与 (false, true) < (true, false) 误报 E0345、a == (1, 2)（u8/u16）误报 E0345、(x, 2) == (1, y) 误报 E0348 等全部真缺陷；同步把数组字面量 [1, 2] 隐式默认 i64 的历史遗留另登台账。代价：交接单完成标准第 2 条需同步调整口径——原 d01/d08/d09 中无约束整数字面量元组改为 E0312 反例，同构正例改用单侧带类型、自定型分量或 i64 { 1 } 写法。
- **放宽字面量元组比较按自然型默认 i64/f64，使 d01/d08/d09 原样零诊断通过**（选项 B）：优点：直接满足原交接单完成标准第 2 条（d01/d08/d09 原样零诊断且 jrt 跑通），与现行 ArrayLitExpr 的历史实现表现一致。缺点：直接违背现行 core/01 §1.1 与 next/00 §2.1 规则二“字面量不设默认类型、比较两侧无约束报 E0312”的语言铁律，造成 1 < 2 报 E0312 而 (1, 2) < (1, 3) 默认 i64 通过的语义割裂，后续需另走提案修订规范（且 (1.0, 2.0) == (1.0, 2.0) 默认 f64 后仍因元组不含浮点标量例外而报 E0339）。
- **暂停本单，先拆单让 D287（Major 健全性阻塞）独立合入，D164 另案统一裁定容器字面量默认类型口径**（选项 C）：优点：可立即隔离 D164 的规范口径争议，优先合入 D287 内存健全性修复并尽早解锁 P-29 第一步。缺点：需人工拆改批次计划与交接单，增加一次排单与验收回合。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-wave1-tail/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-d287-d164-call-moved-tuple-cmp --choice A --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：放宽字面量元组比较按自然型默认 i64/f64
- 拍板人：human，2026-11-26 21:04:05 +09:00
