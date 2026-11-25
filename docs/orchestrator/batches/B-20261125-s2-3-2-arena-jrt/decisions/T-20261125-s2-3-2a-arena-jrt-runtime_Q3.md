# T-20261125-s2-3-2a-arena-jrt-runtime · 决策单 Q3：返工上限 · 验收第 3 轮仍不通过，自动返工上限 1 轮

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-3-2-arena-jrt
- 任务：T-20261125-s2-3-2a-arena-jrt-runtime · 验收第 3 轮仍不通过，自动返工上限 1 轮
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261125-s2-3-2a-arena-jrt-runtime @ 227dc747

## 2. 完整背景与具体现象

已自动返工 2 轮，本轮验收仍要求返工：验收线退回。按设计第 2 轮不通过强制红色熔断，不再自动重试。

## 3. 实测证据与影响面

Lock the copy-position boundary: add cells to exec_tests or the corpus where, under @safe, a write to the same object succeeds after `val v: T = *p` and after `return *p` (callee) followed by p.set(..)? (caller), with the return value asserted. Also cover default-track `S { f: p.get()? }` and `o ?? p.get()?` (see holdouts h09a-h09d). Then change "read_copy" to "borrow_read_obj" in the gen.ts UnaryExpr("*") branch on a temporary copy, confirm the new cells turn red, and record it in the task log's withdrawal-mutation table.
Lock release of the call-level Arena guard on call return: add cells that make a read-only call then a writing call in the same statement (`p.score() + p.bump()`, `rd(*p) + inc(mut p.kind)`; see holdouts h10a and h10b) and assert the return values. On a temporary copy, make jrt.ts dropTempCell a no-op and confirm the cells turn red. Also correct the exec_tests.ts P3 comment claiming same-statement coverage, which the test does not actually have.
Restore the P-35 status cell in docs/design/specs/proposal/README.md to its original text, including '→ **已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）**', and only append this unit's status at the end without rewriting the old text.

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-s2-3-2a-arena-jrt-runtime --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按验收三项补锁
- 拍板人：human，2026-11-25 20:55:49 +09:00
