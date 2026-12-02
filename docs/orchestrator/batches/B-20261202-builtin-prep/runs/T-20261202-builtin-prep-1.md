# T-20261202-builtin-prep-1 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-builtin-prep-1.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-builtin-prep
- 工作分支：orch/T-20261202-builtin-prep-1；最新提交：9c812021
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h28m（Agent 1h23m + 测试 5m23s）；消耗：agy 1.08M · claude 3.01M ($1.91)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 02:02:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 02:02:03 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 02:02:04 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-builtin-prep-1 与独立 worktree，先做第 0 步 |
| 2026-12-03 02:16:32 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-1_Q1.md |
| 2026-12-03 02:17:31 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-12-03 02:18:54 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 fd225172 并推送 |
| 2026-12-03 02:23:26 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 03:26:21 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 dafb1077 |
| 2026-12-03 03:31:48 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-builtin-prep-1 |

## 主控实测

- 预检分步耗时：preflight 1m16s · regress 4m7s · regress --catalog 0s；合计 5m23s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 批次新种子 598707000 × 3000 次 fuzz 检出 1 例基线既有类型缺陷（种子 E0339/E0339-P54 经「删除实参」变异为 val prev: i64 = replace(mut a)，报 jrt：undefined 不能定型为 i64）：已在 git archive develop 导出副本按 checkerVerdict → load → drive 1:1 复现（DEVELOP checkerVerdict: accepted []，DEVELOP drive: illtyped），成因是 fuzz.ts withMain 剥离磁盘路径后 std.mem 未装载、gen.ts 仍将裸 replace 降级为 rt.memReplace，与本单根因独立且不在本单范围，已记入任务日志告知节供验收线按既有口径处理（不计入本单 soundness_defects）。
- 同源连带修复 compiler/src/backend/js/gen.ts:5520（this.scalarOf(this.tyOf(c.target)) ?? this.exprScalar(c.target)），保障链式/字段/下标/返回 f32 接收者透传 scalarHint = "f32"（不丢失 Math.fround 窄化与 f32.clamp 前置宿主）。
- 按交接单 §0 授权清理 compiler/runtime/gc_rt.ts 中 4 处已从前端移除的 VecDeque/HashMap/LruCache 白盒死分支，并在 jrt_tests.ts #138 锁定 ALLOWED_WHITEBOX_CONTAINERS 闭集拒绝。
- 第 0 步核对补充 #7 自别名探针实测记录：静态写法 v.extend_from_slice(v.as_slice()) 在现行借用规则下报 E0106_READONLY_PARAM_MUTATION（未新增语义）；jrt 底层直接自别名扩展在 jrt_tests.ts #138 验证长度翻倍、元素值精确且 0 泄漏。
- 业务裁定补记（Q1 = A）：f32/f64 按 P-37 v2 §3.5 落实 29 个数学方法、不新增 signum；BG4/BG5 状态已置“已修，待验收线关闭”，BG6 与 D338 已追加推进轨迹并保持开放待 Builtin-Prep-3 收口。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单编写口径与已拍板提案未核对一致：交接单 docs/handoff/T-20261202-builtin-prep-1.md 在转述 P-37 v2 时出现 3 处文本漂移（多写出未拍板的 signum 触发停单、将已有 Clone 实现的 heap i64 误举为非 Clone 反例、写了非 Jenny 语法的 (-5isize) 且未计入 64 位 usize/u64 透明等价对 M4 断言的影响），已将 signum 冲突升报待用户裁定并在请验收线确认项写明其余两处实测依据。
