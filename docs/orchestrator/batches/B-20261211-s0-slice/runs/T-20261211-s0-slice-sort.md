# T-20261211-s0-slice-sort 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261211-s0-slice-sort.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261211-s0-slice
- 工作分支：orch/T-20261211-s0-slice-sort；最新提交：13c95155
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h47m（Agent 1h46m + 测试 52s）；消耗：claude 11.64M ($10.13)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-11 14:00:03 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-11 16:51:51 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-11 16:51:52 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261211-s0-slice-sort 与独立 worktree，已核验基准冻结蓝图 library/std/slice/sort.jni（b1739069），直通 IMPLEMENTING（跳过 DESIGNING / BLUEPRINT_REVIEW） |
| 2026-12-11 16:53:48 +09:00 | IMPLEMENTING | PREFLIGHT | 打包编码闭环通过（primary-claude-sonnet-high），进入 std_factory 轻量预检 |
| 2026-12-11 16:54:18 +09:00 | PREFLIGHT | ACCEPTING | std_factory 轻量预检全绿：preflight=0，FC-5=ok，check(err=0,warn=0)，run=3/3，std_test_cmd=0(8s) |
| 2026-12-11 19:35:00 +09:00 | ACCEPTING | BLOCKED_HUMAN | claude 超时，现场保留；决策单 docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-sort_Q1.md |
| 2026-12-11 19:48:48 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q1：选 A，续跑（→ ACCEPTING）；上轮超时是变异 M3 死循环在 2 亿步规模预算下空转约 50 分钟（见 D459），不是验收体量问题。run_mutations.py 已改为 300s 超时记 timeout；M1–M11 结果已在 /tmp/acc_sort_gen/mut.log 和本会话上下文里（M3 超时即判被杀），不要重跑变异和 2 亿步规模探针，直接收尾：写验收报告、提交、出回执。 |
| 2026-12-11 19:54:19 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（a8989815，未推送） |

## 主控实测

- AI 编码器指标（Pass@1 / 自愈）：primary-claude-sonnet-high(primary): Static@1=❌, Func@1=❌, Heal=1c/0b, SHR=0
- blueprint_commit：b1739069e8268123edbe27118fcf508d10d175d0
- std_preflight：preflight=0，FC-5=ok，check(err=0,warn=0)，run=3/3，std_test_cmd=0(8s)
- 预检分步耗时：std preflight 9s · std jenny check 2s · std jenny run 3s · std_test_cmd(preflight) 8s；合计 22s
- 验收事实分步耗时：std accept check 2s · std accept run 3s · std_test_cmd(accepting) 8s；合计 12s
- std_accept_check：通过（error=0, warning=0）
- std_accept_run：黑盒验收测试全部通过（3/3）。

## 任务告知与需留意事项

- 新登记 D460（🟡 Minor）：同模块直接调用定义在调用者之后的函数时，检查器回退签名契约并误报 E0203，结果依赖定义顺序，与 R09 §4.1 不符；只误拒、不漏报。
- 新登记 AF6（COMPILER_DEFECT / DIAG_RECIPE_WEAK）：编码器因 D460 多 1 轮编译自愈，诊断给的修法不对路，编码器只能内联绕开，还学到一条错误经验。
- develop 上 ec695389 已在 compiler.md 的 D458 之后插入 D459，本分支在同一位置插入 D460，合入时总览表和详情卡片两处大概率要手工按编号顺序合并。
- O(N log N) 与零分配契约没有硬门禁（蓝图头没有 max_scale_alpha / max_allocs）：撤掉 Heapsort 兜底的变异 M2 在门禁下仍 PASS，只能靠规模探针 α（1.23 → 1.92）识别。
- 蓝图测试覆盖面不足：M2、M7、M8、M10、M11 都能通过蓝图测试；蓝图的对抗输入（全等、逆序、风琴管，N=128）根本走不到 Heapsort 兜底。
- std_test 的 --holdout 探针不经 jenny check 直接进 jrt，静态应报 E0106 的写法会变成运行期 EXCLUSIVE_VIOLATION；本单探针已逐个单独过 check（零诊断），后续验收线写留出探针要自己补这一步。
- 实际编码器是 primary-claude-sonnet-high（Claude 系），与验收线同一模型家族，异构双审只做到同家族不同模型。
- 留出与规模探针直接导入 pkg 子模块 std.slice.sort，依赖既有缺口 D458；D458 修好后要改经门面 std.slice 导入。
- 合并解冲突清单：docs/ledger/compiler.md 一处总览行冲突、一处详情卡片冲突，均为基准的 D459 与本单的 D460 插在同一位置；按编号顺序两条都保留，没有撞号，也没有重新领号。
- 合并解冲突仅涉及 docs/ledger/compiler.md：基准的 D459 与本单的 D460 按编号顺序并存，内容未改。
- 按用户裁定 Q1，本轮未重跑撤回变异与 2 亿步规模探针，沿用上一轮实测（两个基准之间编译器、工具、库都没有改动）。
- 上一轮附注仍然有效：O(N log N) 与零分配没有硬门禁；蓝图测试走不到 Heapsort 兜底；留出探针不经静态检查；D460 / AF6 待排期。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】std_test 一次运行里所有 --holdout 用例共用一份 100 万步的 jrt 预算（只在超时后重新装载），一个完整的留出文件会出现与用例位置相关、不稳定的超时；只能把留出探针拆成 8 个文件、分 8 次运行。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】std_test 规模探针的默认单点预算（2000 万步）在规模点之间同样累计，稳定组 N=4096 会超时，只能改用 --scale-budget 2 亿；这个预算遇上 M3 死循环变异时空转约 50 分钟（D459），验收会话 3600 秒超时熔断，按用户裁定 Q1-A 续跑，且不再重跑变异与规模探针。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单要求用 --max-allocs 0 单独验证 is_sorted* / sort_unstable*，但 CLI 预算对整个文件生效，蓝图自带的稳定排序用例必然超标；只能另做一个零分配规模文件，并把这个 FAIL 记为预期。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】首轮变异运行中，用户授权的交互会话 claude-code 直接修改了本验收工作树里的 run_mutations.py（加 300 秒超时保护）。改动已采纳，但同一工作树出现了两个会话并发写。
