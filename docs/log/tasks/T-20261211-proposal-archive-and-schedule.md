# T-20261211-proposal-archive-and-schedule 任务日志

- **任务 ID**：`T-20261211-proposal-archive-and-schedule`
- **执行方**：`agy-code`（用户当面派发手动单）
- **日期**：2026-12-11
- **依据**：[`docs/rules/archive_sop.md`](../../rules/archive_sop.md) §6

## 1. 拆分与归档动作

1. **新拆出 3 份干净的聚焦后续提案**（剥离已合入历史文本与过时 `<'a>` 品牌包袱）：
   - [`P-23b`](../../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)（`v0.3` `M0.3.1`：`iter fn`/`yield` 借用迭代原位展开与开放范围，协同 `P39-2`）；
   - [`P-21b`](../../design/specs/proposal/brandless_arena_cross_thread_send_proposal.md)（`v0.4` `M0.4.1`：无品牌 `BumpArena` / `arena T` 跨线程 `Send` 移交与 `owner_domain` 认领）；
   - [`P-29b`](../../design/specs/proposal/user_variadic_type_params_proposal.md)（`v1.0`：用户代码开放可变泛型参数包 `<...T>`，随 `P-30` `@spin` 回归开放）。
2. **一次写全迁入只读归档目录 `docs/design/archive/v0.2-landed-proposals/`（共 10 份 + `README.md`）**：
   - 经 `node compiler/tools/docs_links.ts --move --into-archive` 迁入 `P-01`、`P-04`、`P-12`、`P-21`（甲/乙原件）、`P-23`（`a` 原件）、`P-29`（`a` 原件）、`P-36`、`P-38`、`P-40`、`P-42` 并同步改写全仓引用（已入库归档 `v2.0/` 与 `v0.2-working-specs/` 零改动）；
   - 写全 [`docs/design/archive/v0.2-landed-proposals/README.md`](../../design/archive/v0.2-landed-proposals/README.md)。
3. **重写索引与同步排期**：
   - 重写 [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md)（清除 2026-11-10 过期旧卷号与旧批次，列出 16 份活跃提案 `v0.3`/`v0.4`/`v1.0` 排期、三梯队评审节奏与 30 份已归档提案总表）；
   - 同步更新 `docs/design/specs/README.md`、`docs/plan/todo.md`、`docs/plan/next_full_implementation_plan.md` 与 `MEMORY.md` §1。

## 2. 实测验证

- `node compiler/tools/docs_audit.ts`：退出码 0（核心文档 0 失效链接、`MEMORY.md` 与 §1 体积合规）；
- 已入库只读目录 `docs/design/archive/v2.0/` 与 `docs/design/archive/v0.2-working-specs/`：`git status` 零改动；
- `tools/preflight.ts` 第 3 项（归档只读守卫）通过 `pre-commit` / `commit-msg` 钩子校验。
