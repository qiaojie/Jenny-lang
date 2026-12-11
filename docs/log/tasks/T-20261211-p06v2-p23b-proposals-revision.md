# 任务日志：`T-20261211-p06v2-p23b-proposals-revision`（`P-06 v2.1` 与 `P-23b v1.1` 红队评审闭环修订）

- **日期**：2026-12-11
- **Agent**：`agy-design`
- **关联交接单**：[`T-20261211-p06v2-p23b-proposals-review`](../../handoff/T-20261211-p06v2-p23b-proposals-review.md)
- **起点**：`T-20261211-p06v2-p23b-proposals-review` @ `ce01a7194`（独立红队评审提交）
- **修订提交**：`a2a474623`（`docs(spec)`）
- **工作位置**：worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261211-p06v2-p23b-proposals-review`（分支 `T-20261211-p06v2-p23b-proposals-review`）

## 1. 计划

1. 核对 `claude-acceptance` 在 `ce01a7194` 中给出的两份独立红队评审报告（`P-06` 2 Blocker / 8 Major / 9 Minor；`P-23b` 2 Blocker / 5 Major / 6 Minor），并对 `R01`/`R02`/`R08`/`R15`/`R16`/`RT-Vol.1`/`P-39`、`runtime/c99/` 与 `compiler/src/backend/c99/emit_decl.ts` 及 `compiler/runtime/jrt.ts` 做源码级只读复核；
2. 修订 `P-06` 至 `v2.1` 并追加附录 C 修订对账表（完整保留附录 A 与附录 B 原文）；
3. 修订 `P-23b` 至 `v1.1` 并追加附录 B 修订对账表（完整保留附录 A 原文）；
4. 同步 `docs/design/specs/proposal/README.md` 状态列、交接单修订汇总与本任务日志；
5. 运行 `docs_audit.ts` 与 `spec_audit.ts` 验真 0 断链、0 规范漂移，核对 `git diff` 未触碰任何现行规范卷、真值源、生成物、编译器源码或语料。

## 2. 源码级关键核对结论

- **`runtime/c99/rt_core.h:135-136`**：`__jn_realloc` / `__jn_try_realloc` 已现行存在，`P-06` B-2 强制收缩方案可直接基于现有原语落地；
- **`compiler/src/backend/c99/emit_decl.ts:293-343` 与 `compiler/runtime/jrt.ts:10605`**：现行 `f64.to_string()` 输出 `"NaN"` / `"Infinity"` / `"-Infinity"` / `"0"`（`1.0 → "1"`，定点阈值 $-6 < n \le 21$），`P-06 v2` 原文写的 `"inf"` / `"-0.0"` 与现行基线存在分叉，`v2.1` 已对齐现行双后端逐字节规范形并补写 `f32` binary32 专用最短往返要求；
- **`R16 §2`**：`@builtin` 仅限 `ownerPkg === "<builtin>"`，故 `std.fmt.write`/`writeln` 的下沉标记另立仅 `std` 可用的 `@std_fmt_sink` 声明属性，避免跨包归属冲突；
- **`R15` 与全仓 16 份活跃提案**：确认 `E0119`（`P-06`）、`FORMAT_ERROR_IN_MEMORY`（`P-06` 运行期故障）与 `E0120`、`E0229`、`E0354`（`P-23b`）全仓 100% 空闲、零撞号。

## 3. 修订清单

- **`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`（`v2 → v2.1`）**：逐项闭环 B-1、B-2、M-1～M-8、m-1～m-9，扩充待裁定表至 `P06-Q1`～`Q11`，追加附录 C 对账表；
- **`docs/design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md`（`v1 → v1.1`）**：逐项闭环 A-B1、A-B2、A-M1～A-M5、a-1～a-6，扩充待裁定表至 `P23b-Q1`～`Q8`，追加附录 B 对账表；
- **`docs/design/specs/proposal/README.md`**：更新 `P-06` 与 `P-23b` 状态与摘要；
- **`docs/handoff/T-20261211-p06v2-p23b-proposals-review.md`**：文末追加“修订闭环汇总”。

## 4. 门禁实测（提交态）

- `node compiler/tools/docs_audit.ts`：退出码 `0`，核心文档 279 个，失效链接 `0`；
- `node compiler/tools/spec_audit.ts`：退出码 `0`，`D1 = 0`，`D2 = 0`；
- 变更范围核对：仅修改两份提案（保留独立红队评审附录原文）、`docs/design/specs/proposal/README.md`、交接单 `T-20261211-p06v2-p23b-proposals-review.md` 与本修订日志；未修改任何现行规范卷（`R01`–`R17`、`RT-Vol.1`）、四大真值源、生成物、编译器源码或语料。
