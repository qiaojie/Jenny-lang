# 任务日志：`T-20261211-metaprog-proposals-revision`（元编程三件套 `P-30` 附录 F、`P-16 v2.1`、`P-29b v1.1` 红队评审闭环修订）

- **日期**：2026-12-11
- **Agent**：`agy-design`
- **关联交接单**：[`T-20261211-metaprog-proposals-review`](../../handoff/T-20261211-metaprog-proposals-review.md)
- **起点**：`T-20261211-metaprog-proposals-review` @ `07b38f2c3`（独立红队评审提交）
- **修订提交**：`de39d1b6e`（`docs(spec)`）
- **工作位置**：worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261211-metaprog-proposals-review`（分支 `T-20261211-metaprog-proposals-review`）

## 1. 计划

1. 按 `claude-acceptance` 在 `07b38f2c3` 中的独立红队评审报告，先补正 `P-30 v2` 附录 F 并新增 F.6 四项共享底座契约与附录 H 对账表；
2. 编写并双端实测 `P-16` §4.4 与 `P-29b` §4.1 的手写 `.spun` 等价程序（`check` + `jrt` + `c99 --rt-audit=alloc`）；
3. 修订 `P-16` 至 `v2.1`（闭环 2 Blocker / 6 Major / 8 Minor，扩 `P16-Q1`～`Q9`，追加附录 B）与 `P-29b` 至 `v1.1`（闭环 6 Major / 6 Minor，扩 `P29b-Q1`～`Q6`，追加附录 B）；
4. 同步修正 `next_full_implementation_plan.md` 与 `v0.3` 协同总计划中的 3 处残留口径、更新 `proposal/README.md` 与交接单修订汇总；
5. 运行探针复跑脚本、`docs_audit.ts` 与 `spec_audit.ts` 验真后本地提交。

## 2. 双端实测记录（`docs/tests/2026-12-11_metaprog_revision_probes/`）

- 复跑脚本：[`run_probes.sh`](../../tests/2026-12-11_metaprog_revision_probes/run_probes.sh)
- [`p16_spun_decode_equiv.jn`](../../tests/2026-12-11_metaprog_revision_probes/p16_spun_decode_equiv.jn)（双槽位 `bool` seen + 单层可空 + 内建 `T?.take()` + `guard` 构造含 `i64`/`String`/`String?`（显式 `null` 与 `some`）/`heap i64`/跳过默认字段，另测缺必填字段返 `JsonError.MissingField`）：
  - `check`：0 诊断（0 错误，0 警告）；
  - `run --fn main`（`jrt`）：`✓ main：pass`（1/1）；
  - `run --backend=c99 --rt-audit=alloc --fn main`：返回 `0`，`JENNY_AUDIT_LIVE_ALLOCS(main)=0`。
- [`p29b_spun_write_all_equiv.jn`](../../tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn)（0 参空包隐式返回 `ok` + 4 参异构展开流式拼接 `"count=42, ok=true"`）：
  - `check`：0 诊断（0 错误，0 警告）；
  - `run --fn main`（`jrt`）：`✓ main：pass`（1/1）；
  - `run --backend=c99 --rt-audit=alloc --fn main`：返回 `0`，`JENNY_AUDIT_LIVE_ALLOCS(main)=0`。
- 实测附带收获：核实 `R14` `ParamList` 与 `InitList` 均不支持尾随逗号，已同步清理 `P-16` / `P-29b` 示例与 `.spun` 代码中的尾随逗号。

## 3. 门禁实测（提交态）

- `bash docs/tests/2026-12-11_metaprog_revision_probes/run_probes.sh`：退出码 `0`，`ALL_PROBES_PASSED (2/2 x 3 checks = 6/6)`（`check` 0 诊断、`jrt` pass、`c99 --rt-audit=alloc` 返回 `0` 且 `LIVE_ALLOCS=0`）；
- `node compiler/tools/docs_audit.ts`：退出码 `0`（279 个核心文档，失效链接 `0`）；
- `node compiler/tools/spec_audit.ts`：退出码 `0`（`D1 = 0, D2 = 0`）；
- 范围核对：未修改任何现行规范卷、四大真值源、生成物、编译器源码或语料；完整保留 `claude-acceptance` 在三份提案中的评审/核对附录原文。
