# T-20261202-std-prep-frontend 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-std-prep-frontend.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-std-prep-frontend
- 工作分支：orch/T-20261202-std-prep-frontend；最新提交：3c0be575
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h33m（Agent 1h53m + 测试 40m11s）；消耗：agy 1.34M · claude 27.64M ($13.07)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-02 19:34:54 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-02 19:34:57 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-02 19:34:58 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-std-prep-frontend 与独立 worktree，先做第 0 步 |
| 2026-12-02 19:51:16 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 cba0f28e 并推送 |
| 2026-12-02 19:55:18 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q1.md |
| 2026-12-02 20:11:45 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；采纳四条可见性规则 |
| 2026-12-02 21:08:28 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 7c1f6a58 |
| 2026-12-02 21:16:26 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-std-prep-frontend |
| 2026-12-02 21:31:28 +09:00 | ACCEPTING | BLOCKED_HUMAN | 验收线写入越界；决策单 docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q2.md |
| 2026-12-02 22:22:11 +09:00 | BLOCKED_HUMAN | BLOCKED_HUMAN | 决策 Q2：选 A（保持暂停）；用量到上限了，恢复后继续 |
| 2026-12-02 22:59:26 +09:00 | BLOCKED_HUMAN | ACCEPTING | retry：从最近干净状态回到 ACCEPTING（保留 sessionId 与现场） |
| 2026-12-02 23:11:49 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-02 23:23:17 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 effe1237 |
| 2026-12-02 23:28:23 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-std-prep-frontend |
| 2026-12-02 23:54:05 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（cdea73ab，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m9s · regress 3m52s · regress --catalog 0s；合计 5m1s
- preflight：退出码 0；regress 44/44；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · regress --full --with-cli 14m33s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 3m50s · fuzz 41s；合计 19m6s
- regress --full --with-cli：45/45
- patch_census：| 合计 | 67 | 27 | 9 | 277 | 125 | 41 | 10 |
- impact_scan：可比 7228 个，预测外 0 处
- fuzz：种子 956296002，健全性缺陷 0/0

## 任务告知与需留意事项

- 严守不改 compiler/runtime/* 边界：compiler/runtime/gc_rt.ts 中 RuntimeGcTypeDesc 仍保留 VecDeque/HashMap/LruCache 超集，gc_typeinfo.ts 收紧为 Vec/SlotBuf 后为其严格子类型，留待后续 runtime 串行队列窗口清理。
- 同触点连带根治 2 项（满足 SOP §4.3 四门槛）：effect_inferencer.ts 补齐 mod.Type.f 与成员导入类型关联调用 modTypeAssoc，并将 Gate 1b 普通跨包调用边统一复用 dropEdgeGrant 收口台账 D346（不触碰 D344）。
- 归档只读探针 docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs 写于 D133 之前、以旧 1 参调用 inferEffects(pkg)；未改归档文件，已在 compiler/tests/sema/dropeff_tests.ts 按现行 2 参接口完整固化 r17 全部断言。
- 编写 E0339-P52/P53 时发现 jrt.ts recvNode 对字面量 str（裸 JS string）尚未分派用户 Trait 方法；因本单严禁修改 compiler/runtime/*，P52/P53 正例改用 i64 做运行级断言（反例 N196/N197 仍沿用 str 复现 r01c），该运行期细节留待 Builtin-Prep-3（D341）一并处理。
- 全仓 impact_scan（7228 可比文件）检出 6 个文件变化，全部为归档红队探针（r01c、r11b、r09c/ok_main.{jn,jni}、r09c/bad_get.jn）与 library/std/mem/mod.jn 的预期修复，已回填至任务日志 impact-predict 块并通过 preflight 第 6 项（预测外差异 0）。
- 合并后回归目录里 E23/E25/E44 行的最新数字仍是本单在合并前测的（E23 接受且干净 603、E25 23 个测试、E44 29 个测试）；合并带进来的 develop 改动只有文档和 fuzz_seeds.json，这些数字要等合并后正式验收重跑来确认。
- develop 给 D335/D337/D338/D339/D342 五条台账加了“Wave 2 出口延期”状态；其中 D339 本单已修，合并后的状态轨迹是延期在前、已修（待验收线关闭）在后，验收关闭时要一起处理。
- 决策 Q1 选 A（四条可见性规则只用于跨包，同包维持传递可见），实施提交在 surface/02 新增了 8 行；本步没核对内容，留到正式验收。
- 在验收必改清单要求的三条语料（E0339-N198、E0339-P55、E0339-P56）之外，额外补齐了 E0339-P57 锁死规则 ③ 的三层重导出链中间模块场景（撤回重导出链仅保留定义模块时单独变红）。
- 这次合入的 develop 带进了 compiler/runtime（jrt.ts、gc_rt.ts、arena_rt.ts、新增 profiler.ts）的改动，都是 JrtProfiler A1 的内容，本单自己的提交没有改 runtime；做越界核查时要按“相对 merge-base、只看本单提交”的口径判断。
- 合并后语料数从 2889 条变成 2893 条（run 2871/2871），增加的语料来自本单返工补的规则 ③/④ 语料锁和 develop 侧的变化，正式验收时以主控实测为准。
- D350（跨包同名 Trait 方法运行期分派错实现）与 D351（字面量 str 上的用户 Trait 方法运行期未定义）是上一轮登记的基线既有缺陷，仍开放，留后续单。
- D346 交接单没有点名，但它由本单连带根治，台账也写着“待验收线关闭”，本轮一并按“已验收（根本）”收尾。
- P-36 只在提案总表一行追加了已验收；卷首状态行是列表项格式，不在可写范围内，需在波次出口核对时补写。
- 提醒：规则 ③ 的重导出链遍历在菱形重导出图上会重复走路径，目前没有可见耗时，门面层级变深后可考虑记忆化。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单『规范变更级别』写明只同步 next/02 §5.1 第 8 行和 core/04 §5.2，但铁律 3 要求受影响的规范同批切换，而 next/03 第 506、717 行和 core/05 第 89 行同样列出这三个容器为白盒，两条要求互相冲突；本轮在 step0_notes 中按铁律 3 裁断为同批同步措辞。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单把 D340 #2 的私有 import 隔离写成『用户已定』，但没有给出可见性规则的规范落点，也没有安排规范条文更新；实施方因此只能自拟规则，同时把『待用户裁定项』写成『无』。验收线只能在第 0 步改判 NEED_HUMAN 补裁定。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】【流程摩擦·编排器】claude 最终输出不是合法回执（会话交回执后又继续了一轮），主控改用会话记录里最后一次 StructuredOutput 回执；该回执之后若还有提交，以工作分支实际 HEAD 为准。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮补充第 2 条要求按决策 Q2 处理验收线写入越界，但决策单 T-20261202-std-prep-frontend_Q2.md 不在验收 worktree 中，看不到上一轮越界的具体文件，只能按提示词列出的可写范围逐项自查后提交。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 2 要求测 use pkg.{Item as Alias} 导入重命名，现行文法不支持（报 E0105），只能改测不带重命名的成员导入。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求在提案卷首最新一条“> **状态**”行末尾追加已验收，但 P-36 卷首的状态行是列表项“- **状态（…）：**”，而 accept_rules.ts 只允许改以“> **状态”开头的行；改了会被判越界，所以只改了提案总表一行，卷首留给波次出口核对。
