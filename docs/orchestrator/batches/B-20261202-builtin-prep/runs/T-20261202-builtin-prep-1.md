# T-20261202-builtin-prep-1 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-builtin-prep-1.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-builtin-prep
- 工作分支：orch/T-20261202-builtin-prep-1；最新提交：03c7ffd4
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h11m（Agent 1h44m + 测试 27m29s）；消耗：agy 1.08M · claude 16.10M ($7.69)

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
| 2026-12-03 04:15:20 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（7d058698，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m16s · regress 4m7s · regress --catalog 0s；合计 5m23s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · regress --full --with-cli 11m8s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m15s · fuzz 22s；合计 12m47s
- regress --full --with-cli：45/45
- patch_census：| 合计 | 69 | 27 | 9 | 276 | 125 | 41 | 10 |
- impact_scan：可比 7475 个，预测外 0 处
- fuzz：种子 598707002，健全性缺陷 0/0

## 任务告知与需留意事项

- 批次新种子 598707000 × 3000 次 fuzz 检出 1 例基线既有类型缺陷（种子 E0339/E0339-P54 经「删除实参」变异为 val prev: i64 = replace(mut a)，报 jrt：undefined 不能定型为 i64）：已在 git archive develop 导出副本按 checkerVerdict → load → drive 1:1 复现（DEVELOP checkerVerdict: accepted []，DEVELOP drive: illtyped），成因是 fuzz.ts withMain 剥离磁盘路径后 std.mem 未装载、gen.ts 仍将裸 replace 降级为 rt.memReplace，与本单根因独立且不在本单范围，已记入任务日志告知节供验收线按既有口径处理（不计入本单 soundness_defects）。
- 同源连带修复 compiler/src/backend/js/gen.ts:5520（this.scalarOf(this.tyOf(c.target)) ?? this.exprScalar(c.target)），保障链式/字段/下标/返回 f32 接收者透传 scalarHint = "f32"（不丢失 Math.fround 窄化与 f32.clamp 前置宿主）。
- 按交接单 §0 授权清理 compiler/runtime/gc_rt.ts 中 4 处已从前端移除的 VecDeque/HashMap/LruCache 白盒死分支，并在 jrt_tests.ts #138 锁定 ALLOWED_WHITEBOX_CONTAINERS 闭集拒绝。
- 第 0 步核对补充 #7 自别名探针实测记录：静态写法 v.extend_from_slice(v.as_slice()) 在现行借用规则下报 E0106_READONLY_PARAM_MUTATION（未新增语义）；jrt 底层直接自别名扩展在 jrt_tests.ts #138 验证长度翻倍、元素值精确且 0 泄漏。
- 业务裁定补记（Q1 = A）：f32/f64 按 P-37 v2 §3.5 落实 29 个数学方法、不新增 signum；BG4/BG5 状态已置“已修，待验收线关闭”，BG6 与 D338 已追加推进轨迹并保持开放待 Builtin-Prep-3 收口。
- 回归目录 E23（ref_exec）和 E24（fuzz）这次同时保留了本单和 S2.8-1 各自在合并前测的数字，本单那条已标为“合入 develop 前的任务分支实测”；合并后的数字要等主控实测后，在正式验收里回填。
- 回归目录 E20 补了一条合并后实测：exec_tests 163 通过（本单 #158～#160 在前，S2.8-1 挂在末尾的 s2_8_bypass_tests 3 组为 #161～#163）。
- E16（spec_corpus 2901 条）、E14（K0 75 条）、E15（spec_audit 222 条）分别取自单边改动，两单合并后的实际计数还没有复测。
- 新登记 D364（基线既有、范围外，不计入本单健全性缺陷）：fuzz 包装丢了包上下文，`std.mem` 导入被当作未装载外部导入放行，删实参变异 `replace(mut a)` 被误报为类型缺陷；真实 `jenny check` 在基线和待验侧都报 E0346，与 D253、D270 同族。
- regression_catalog.md 的 E23、E24 目前并列着两单各自合并前的数字。合并后主控实测为：E23 干净 608、拒绝且违例 283；E24 接受 120、拒绝 577。规范目录不在验收线可写范围内，需在后续任务或波次出口回填。
- BG6 后半与 D338 前半已追加“已验收”，两条仍开放：分别等 Builtin-Prep-3 的 arena slice_range 和可变下标校验收口。P-37 全案状态按交接单留到第 3 单翻转，本单未改提案状态。
- 自别名写法 `v.extend_from_slice(v.as_slice())` 在现行借用规则下被静态拒绝（E0106），属保守拒绝；如果以后希望放行，需要单独提出。
- checkBuiltinSigBounds 在找不到方法层类型形参时，按约束表的键顺序取类型实参。现有带约束的内建签名都只有单个 T，结果正确；以后出现多个带约束的类型形参时需要复核。
- 位计数方法的返回类型从 i64 改为 isize：64 位下两者互相兼容，impact_scan 0 变化；32 位目标落地时需要关注。
- D364 仍开放：fuzz 包装丢了包上下文，导致 std.mem 删实参变异被误报为类型缺陷；属基线既有、范围外，本轮主控种子未命中。
- BG6 后半与 D338 前半已追加复核记录，两条仍开放，等 Builtin-Prep-3 收口；P-37 全案状态按交接单留到第 3 单翻转。
- 回归目录 E23、E24 仍并列着各单合并前的数字，需在后续任务或波次出口更新为最新实测：E23 接受且干净 616，E24 接受 89。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单编写口径与已拍板提案未核对一致：交接单 docs/handoff/T-20261202-builtin-prep-1.md 在转述 P-37 v2 时出现 3 处文本漂移（多写出未拍板的 signum 触发停单、将已有 Clone 实现的 heap i64 误举为非 Clone 反例、写了非 Jenny 语法的 (-5isize) 且未计入 64 位 usize/u64 透明等价对 M4 断言的影响），已将 signum 冲突升报待用户裁定并在请验收线确认项写明其余两处实测依据。
