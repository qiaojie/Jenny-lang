# T-20261202-d342-and-s2-8-handoffs：起草 `D342` 健全性小单与 `S2.8-1`～`S2.8-Z` 升格全套交接单及三批次配置

- **Agent：** agy-code
- **状态：** ✅ 6 张交接单与 3 个编排批次已起草并通过 `validate` 与死链校验
- **来源：** 用户对话直接指派（衔接 `bbe7ec05` 拍板结论）
- **分支和起点：** `develop`，`3b0c1b13`

## 做了什么

1. **实测深挖并起草 `D342` 健全性小单 [`T-20261202-d342-shell-implicit-move.md`](../../handoff/T-20261202-d342-shell-implicit-move.md) 与批次 [`B-20261202-d342-shell-implicit-move`](../../orchestrator/batches/B-20261202-d342-shell-implicit-move/plan.md)**：
   - 起草前通过实机探针查明 `D342` 在 `ownership_checker.ts` 中不止存在于 `val y = if c { r1 } else { r2 }`，还同时存在于**只读借用实参位 `peek(if c { r1 } else { r2 })`（`jrt` `[READ_MOVED]`）、`return if c { r1 } else { r2 }` 非拥有形参（`jrt` `[DOUBLE_DROP]`）、`catch` 成功边 `valueFromCond`、二元 `a ?? b` 以及发散 `o ?? return ...`** 共 5 类同构产值点位，将全部 5 类明确写入第 0 步与正反例清单，防单点打补丁返工。
2. **起草 `S2.8-1`～`S2.8-4` 四张串行交接单与准备批次 [`B-20261202-s2-8-prep`](../../orchestrator/batches/B-20261202-s2-8-prep/plan.md)**：
   - [`T-20261202-s2-8-1-audit-next07.md`](../../handoff/T-20261202-s2-8-1-audit-next07.md)：落实 `Q8=A`、`Q6=B` 及 [`S2.8-0` 验收报告](../../tests/2026-12-02_s2_8_0_inventory_acceptance.md) §5 第 1、3 条（`spec_audit.ts` `expect=`/`skip=m6` + `ZERO_DEBT_VOLUMES` 非零退出门禁、`next/07` 清零、35 号同步 `new stack` 例、独立文件 `s2_8_bypass_tests.ts` 首条 `E0310` 绕检测试与真实 CLI `E0109` 复核法）；
   - [`T-20261202-s2-8-2-next05-closeout.md`](../../handoff/T-20261202-s2-8-2-next05-closeout.md)：落实 `Q1`～`Q4=A`（关 `G-49`～`G-51`，含 `core/02 §3.5` + `next/08` `E0348` `diag-sync` + 语料）、`next/05` 拆块纳入 `ZERO_DEBT_VOLUMES` 与 `E0335` 绕检测试；
   - [`T-20261202-s2-8-3-next04-cross-sync.md`](../../handoff/T-20261202-s2-8-3-next04-cross-sync.md)：清理 `next/04` 15 处旧条文与代码块纳入 `ZERO_DEBT_VOLUMES`，并一次性完成 `core/00`、`core/05`、`next/00 §6.1`（`Q5=A`）与 `next/01 §3.3`（`G-46`）跨卷对齐（关 `G-36`、`G-52`、`G-46`）；
   - [`T-20261202-s2-8-4-next03-sync-closeout.md`](../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md)：完成 `next/03` 同步主体文书闭环、四卷 `G-05` 全面清零与 `E0208`/`E0213`/`E0215` 三条绕检测试。
3. **起草 `S2.8-Z` 正式升格收口单 [`T-20261202-s2-8-z-promotion-closeout.md`](../../handoff/T-20261202-s2-8-z-promotion-closeout.md) 与独立汇合批次 [`B-20261202-s2-8-z-closeout`](../../orchestrator/batches/B-20261202-s2-8-z-closeout/plan.md)**：
   - 单独拆批避免在 `Builtin-Prep-3` 与 `D342` 关闭全部 🔴 Major 之前提前抢跑；吸收验收报告 §5 第 2 条补入 `ARENA_STALE_ACCESS` 状态翻转。
4. **回填 [`todo.md`](../../plan/todo.md) 与 [`s2_8_promotion_plan.md`](../../plan/archive/s2_8_promotion_plan.md) 交接单及批次链接**。

## 验证

- 运行 `node tools/orchestrator.ts validate` 逐一验证 `B-20261202-d342-shell-implicit-move`、`B-20261202-s2-8-prep`、`B-20261202-s2-8-z-closeout` 三批次全部通过。
- 运行 `node tools/tickets.ts --active-only` 确认全部 6 张新交接单合法入列。
- 运行相对链接核验脚本检查本轮全部 15 份新增/修改文档：`broken = 0, nonPortable = 0`。
