# T-20261127-jrt-strict-eq-binop · 决策单 Q1：范围变更 · The B2a design card is sound for expression-level eq/binop, 

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261127-jrt-strict
- 任务：T-20261127-jrt-strict-eq-binop · The B2a design card is sound for expression-level eq/binop, 
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261127-jrt-strict-eq-binop @ c65ac44e

## 2. 完整背景与具体现象

B2a (T-20261127-jrt-strict-eq-binop) makes Runtime.eq / Runtime.binop in jrt.ts throw TypeConfusion when the two values are of different families. The implementer's step-0 design card covers expression-level comparisons and arithmetic, plus a fix so gen.ts emits integer literals typed f32/f64 as floats. But literal patterns in match / if is / guard is also compare through eq() (jrt.ts matchAt, lit case). gen.ts emits a pattern literal through literal(p.litKind, p.value), which always gives an untyped IntV, and the core/ast.ts PatternLiteral node has no ty field. Under core/01 §1.1 constraint source ⑦ ('a match pattern takes the type of the value being matched') and §1.1 rule 4 ('an integer literal can be typed as float if the value is exactly representable'), match x: f64 { 1 -> } is a legal program. Separately, the checker's checkPatternShape (verify/decl_check/patterns.ts) does nothing for PatternLiteral except the null case. It never checks a literal pattern's family or range against the value being matched, and this is not in the ledger. The handoff's stop conditions explicitly include '(b)-class checker defect with a 🔴 Major: decide whether to fix it in this task'. The handoff also says '(b)-class defects are in principle only registered; the checker is not changed in this task'.

## 3. 实测证据与影响面

Measured with a temporary patch on a scratch copy under /tmp: eq() throws on Int against a different family, binop() throws on Int × number, plus a rough version of the design card's gen.ts LiteralExpr float emission. Results: (1) match x: f64 { 1 -> }, if x is 1 (x: f64) and the tuple pattern (1, 2) against (f64, i64): check gives zero diagnostics; on the baseline jrt run --all they pass 3/3; under strict jrt all three are illtyped ('number == int'), and the gen.ts LiteralExpr fix does not help. (2) match x: i64 { true -> / "a" -> / 2.5 -> / 'c' -> } and match x: u8 { 300 -> } all pass check with zero diagnostics. On the baseline jrt, x = 1 takes the true arm (Number(1n) === Number(true) is true): wrong code. Under strict jrt it becomes illtyped ('int == boolean'). (3) E.V(1) with an f64 payload is illtyped under strict jrt without the gen.ts fix and passes with it. The design card's §0.5 count of '(b) checker defects: 0' comes from the corpus and fuzz never generating literal patterns at a float or cross-family position. Spec basis: core/01 §1.1 ⑦, §1.1 rule 4 (a float literal in an integer context is E0313; an out-of-range integer is E0313), §1.4 rule 3 (a bool literal is only compatible with bool). But the list of checked positions in §1.4 rule 1 names only 'pattern type heads' (struct / variant patterns) and does not name literal patterns.

## 4. 备选方案详细对比

- **(Recommended) Fix it in this task: the checker checks literal-pattern type and range against the matched value (wrong family → E0345, float literal in an integer position / out of range → E0313) and records the pattern literal's type; gen.ts pat() only reads that recorded type to emit floats; the implementer adds FC-11, an impact-predict with new rejections, and corpus cases**（选项 A）：Pros: one source of truth (the checker), with no second type derivation in gen and the same principle as FC-10; the checker gap and the false runtime errors are both fixed in one batch, and B2a's gates are green with no known gap. Cons: this goes against the handoff's 'do not change the checker in principle'; it touches the checker and the AST, the scope grows, and the step-0 design card has to be redone; the diagnostic codes for literal-pattern mismatches are inferred from core/01 §1.1 / §1.4, and you need to confirm E0345 / E0313 as the codes.
- **Split it out: register a 🔴 Major ledger entry and open a separate high-priority checker task (literal-pattern typing) first; B2a waits until that is merged and then reads the recorded type**（选项 B）：Pros: B2a stays within 'no checker changes', and the checker fix gets its own independent acceptance. Cons: B2a is blocked, which adds one more task and one more round of review; B2b is pushed back with it.
- **B2a still leaves the checker alone: gen.ts pat() takes the matched value's static type and works its way down through tuples, variant payloads, some and struct fields itself, emitting integer literals at float positions as floats; the checker gap is only registered as 🔴 Major and scheduled separately**（选项 C）：Pros: no checker change, and B2a carries on. Cons: gen gets a second, shadow type derivation (against FC-10's 'only read e.ty'), and the code to walk down nested patterns may exceed the §4.3 threshold of about 30 lines; the checker hole stays open meanwhile (after B2a it shows up as illtyped at runtime instead of wrong code).
- **Temporary patch: in jrt matchAt's lit case, compare an untyped IntV (w === null) against a number as a float, mark it TEMP in the ledger with a retirement plan, and register the checker gap separately**（选项 D）：Pros: the smallest change (a few lines), and you can go straight to coding. Cons: it loosens the strict check in the pattern path (the handoff says not to loosen the rules just to get green gates), it adds another temporary measure to retire, and the checker hole stays open.

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261127-jrt-strict/decisions/T-20261127-jrt-strict-eq-binop_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261127-jrt-strict/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261127-jrt-strict-eq-binop --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：（无）
- 拍板人：human，2026-11-28 01:22:19 +09:00
