# T-20261125-orch-seed-by-batch：编排器 fuzz 种子按批次号段分配

- **Agent：** `claude-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-25：`T-20261125-s2-3-2a-arena-jrt-runtime` 合入前预演冲突复盘，要求“加上 batch_id，避免撞号”
- **分支和起点：** `develop`（起点 `62b1a798`），主工作区
- **性质：** 根本解决；无需更新 R15 台账，无临时补丁

## 问题

种子分配是单调累加的，但只看三处：基准分支 `docs/tests/fuzz_seeds.json`、本单 worktree 里的同一文件、本机 `.orchestrator/state/fuzz_seeds_local.json`。`B-20261125-s2-wave1b` 在另一台机器 / 克隆上跑，它登记在自己 `orch/` 分支上的 `20280023`、`20280024` 合入前对 `B-20261125-s2-3-2-arena-jrt` 不可见，于是两批撞号；两批又都在全局登记表末尾追加并改 `next_seed`，合并时文本冲突，触发 2a 的 Q4 熔断。

## 做了什么

- `tools/orchestrator/store.ts`：
  - `batchSeedRange(batchId)`：`batch_id` 的 FNV-1a 32 位哈希对 100 万取模定段，起点 `1e8`（避开历史 / 手工种子），每段 1000 个，最大约 `1.1e9`（< 2^31，`fuzz.ts` 的 `mulberry32` 可用）；
  - `allocateFuzzSeed` 增 `batchId`：在段内从起点单调递增，跳过全部登记表的 `historical_used_seeds` / `allocations` 与本机缓存，用尽抛错；分配写进本批次登记表 `docs/orchestrator/batches/<batch-id>/fuzz_seeds.json`（`batch_id`、`seed_range`、`allocations`），不再改全局登记表；本机缓存条目带 `batch_id`；
  - 删除 `applyAllocationText`（只服务于改写全局登记表）。
- `tools/orchestrator/state_machine.ts`：验收分配种子时去重来源为全局登记表、本批次登记表的基准版本与 worktree 版本；登记提交只提交本批次登记表。
- 文档：`docs/design/tools/agent_orchestrator_design.md`（目录表、本地运行态、§6.2 计数、修改日志）、`docs/rules/acceptance_sop.md` §3 第 4 条。

## 验证（实测）

- 先红：`orchestrator_v1_test.ts` 第 10 组种子断言改写为号段语义（号段恒定 / 互异 / 范围、段内跳过已用、登记进本批次表、全局表不改、本机缓存防重试撞号、另一批次独立、用尽抛错），第 2、6 组种子断言改为号段起点；修前因缺 `batchSeedRange` 导出整套失败。
- 修后：`cd tools && npm run typecheck` 0 错误；`orchestrator_v1_test.ts` 160 / 160；`orchestrator_v1_1_test.ts` 125 / 125。
- 撤回变异（scratchpad 导出副本，测完删除）：

| 刀 | 撤回点 | 结果 |
| :-: | :-- | :-- |
| S1 | 号段不随 `batch_id` 变（固定起点） | 红 2 条 |
| S2 | 去重不读本机缓存 | 红 1 条 |
| S3 | 去掉号段用尽保护 | 红 1 条 |

## 需留意事项（告知）

- 正在运行的 `B-20261125-s2-3-2-arena-jrt` 守护进程加载的是旧代码，本批次剩余分配仍按旧方式写全局登记表；新批次（或重启守护进程后）才用号段。
- 全局 `docs/tests/fuzz_seeds.json` 的 `next_seed` 仍供手工验收分配，与编排器号段（≥ `1e8`）不重叠。

## 流程摩擦

- 无。
