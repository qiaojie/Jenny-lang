# T-20261207-c99-2b-domains-modules 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261207-c99-2b-domains-modules.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261207-c99-2b-domains-modules
- 工作分支：orch/T-20261207-c99-2b-domains-modules；最新提交：45d97f35
- 当前阶段：IMPLEMENTING（编码与自检）；返工 0 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 2h2m（Agent 1h40m + 测试 22m3s）；消耗：agy 1.72M · claude 2.73M ($1.85)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-07 17:52:14 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 17:52:15 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 17:52:17 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261207-c99-2b-domains-modules 与独立 worktree，先做第 0 步 |
| 2026-12-07 18:05:24 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 56d3abc3 并推送 |
| 2026-12-07 18:15:50 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-07 20:01:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ab14925f |
| 2026-12-07 20:02:00 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |

## 主控实测

- 自检分步耗时：preflight 1m53s · regress 4m54s · regress --catalog 0s；合计 6m47s
- verify：通过 @41bf339e（第 3 次，407.5s；regress 49/49）
- 预检分步耗时：preflight 13s；合计 13s
- preflight：退出码 1
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 按第 0 步确认项 #4 纳入两项同触点连带根因修复（均为根本解决）：(1) 蓝图 test 块内 ? 传播 Result 写 *out_fail、清理帧退栈并返回 false，使 benchmarks/seed_10 全部 10 项在 64 位与 Linux ASan/UBSan 下全绿且 live_allocs==0；(2) 实现 library/std/mem 的 __jn_mem_{swap,replace,take} 三原语并与 jrt 对拍通过。
- 按第 0 步确认项 #1 在 runtime/c99/rt_{core,handle,gc}.{h,c} 补齐多用例测试驱动专用 reopen/reset 原语（未关闭调用 fatal；main 入口零引用且经 -ffunction-sections/-Wl,--gc-sections 物理裁剪零符号残留，E48 16/16 与 D05 nm 门禁锁死），并在 rt_arena.c __jn_arena_domain_teardown 补齐无残留 pending 域时的段表/空闲栈元数据归还。
- benchmarks/seed_10 中部分既有基准（如 B01_ring_buffer）声明 i64 作为数组下标，在 32 位（--target-bits=32，isize==i32）下按现行规范被前端 E0345 正常拒检；本单未改写 benchmarks/ 基准源码，D08 已对全部 10 项执行 64 位 + Linux ASan/UBSan 全量验证并对 32 位兼容基准执行 -m32 真 32 位编跑。
- E0319-P7.jn 因含 fn viaDyn(d: dyn Show)（驱动无法合成 dyn 实参），遵循既有惯例将 // exec: skip 改为 // exec: driver，使 good() 在 spec_corpus（E16 3171/3171）与 C99/jrt 双侧真实执行通过；docs/ledger/compiler.md 已更新 D79 与 D138 为“已修，待独立验收”。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §5 第 3 条要求从批次 fuzz_seeds.json 取 1 个未用种子；但导出副本的批次目录下没有这个文件（只有 batch.json、issues、plan.md、runs），无从取种。处理：认可设计卡 §2.6 由实施方新建该文件、登记新种子的做法，并写进 step0_notes。
