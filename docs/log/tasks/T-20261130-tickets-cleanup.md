# T-20261130-tickets-cleanup：清理 `tickets.ts` 里过期未关的交接单

- **Agent：** claude-code
- **状态：** ✅ 已完成
- **来源：** 用户 2026-11-30 直接交代（“tickets 里有一些过期的单还没关掉，核对一下状态，该关了关了，需要处理的列出来”）

## 做了什么

- 清理前 `node tools/tickets.ts status --active-only`：待验收 1、退回返工 13、暂停 3、待指派 5，另有 4 条 `plan.md` 告警。
- 逐张核对交接单末节与后续单、台账、验收报告，18 张可关，在文末追加 `## 复核结论（关闭记录，2026-11-30，claude-code）`，写明是关闭记录而非新验收，并给出依据链接。这 18 张分三类：
  - **返工已由后续单承接并验收**（9 张）：`T-20261103-r7-b2`、`T-20261110-s2-1b-4`、`T-20261110-s2-1b-4-d48`、`T-20261111-s2-1c-t3b-pkg-identity-impl`、`T-20261111-s2-1c-t4-names-types`、`T-20261111-s2-1c-t6-spec-gaps`、`T-20261112-s2-2-1-gate-typing`、`T-20261112-s2-2-2-checker-rules`、`T-20261114-s2-2-2-batch2-rework`。
  - **实际已通过，只是工具识别不了**（4 张）：`T-20261106-r15-s0`（结论节没有 `- **结论：**` 行）；`T-20261118-p31-1`、`T-20261119-d217-assoc-const-arg`、`T-20261119-typeset-const-minors`（标题是“## 返工验收结论”，工具不认）。
  - **被取代或遗留项已另单关闭**（5 张）：`T-20261111-s2-1c-t3-pkg-identity`（拆为 t3a / t3b）、`T-20261122-generic-instantiation-check`（改走 P-33）、`T-20261122-d209`（由 `-v11` 执行）、`T-20261115-own-callsite-d114-d115`（`D115`、`D118` 已关）、`T-20261116-d124-fill-trivial-copy`（`D136` 已关）。
- 5 处 `plan.md` 任务行的状态按交接单与 git 对齐：`B-20261122-d209-trial`、`B-20261125-s2-3-2-arena-jrt`、`B-20261126-s2-3-3-arena-closeout`、`B-20261126-wave1-tail` ×2。

## 验证

- 清理后 `tickets.ts --active-only`：只剩待指派 4（`T-20261112-dropeff-inference`、`T-20261129-d324-check-scope`、`T-20261129-s2-6-lower-design`、`T-20261130-formal-b2-gc-cycle-audit`），`plan.md` 告警 0。
- 4 个批次 `orchestrator validate` 通过；`docs_audit` 失效链接 0。

## 没做 / 交接

- `tickets.ts` 的识别缺口没有修：不认“## 返工验收结论”这类标题；结论节缺 `- **结论：**` 行时按正文字样判；不认 `⏹` / “已取代”；“下一步该谁”取“来自 / 交给”的第一个名字（起草方），而不是执行方。这些已列给用户，待定是否开工具单。

## 需留意事项（告知）

无。

## 流程摩擦

无。
