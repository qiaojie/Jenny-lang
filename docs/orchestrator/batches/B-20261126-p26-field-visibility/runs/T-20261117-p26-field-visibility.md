# T-20261117-p26-field-visibility 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261117-p26-field-visibility.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261126-p26-field-visibility
- 工作分支：orch/T-20261117-p26-field-visibility；最新提交：cd240dc5
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h51m（Agent 1h28m + 测试 23m26s）；消耗：agy 1.34M · claude 12.41M ($6.90)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-26 18:22:51 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-26 18:22:53 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-26 18:22:53 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261117-p26-field-visibility 与独立 worktree，先做第 0 步 |
| 2026-11-26 18:46:30 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 da125cb2 并推送 |
| 2026-11-26 18:52:31 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-26 19:32:22 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 6722e47d |
| 2026-11-26 19:38:23 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261117-p26-field-visibility |
| 2026-11-26 20:04:11 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-26 20:15:02 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261117-p26-field-visibility |
| 2026-11-26 20:28:41 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full：41/41
- patch_census：| 合计 | 51 | 21 | 6 | 301 | 107 | 38 | 9 |
- impact_scan：可比 5183 个，预测外 0 处
- fuzz：种子 941491002，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 41/41

## 任务告知与需留意事项

- 按 SOP §4.3 同批根本修复三项同源小问题：AssignStmt 中 heap 类型别名展开、blueprint_signature 漏检 .jni 私有字段被 .jn 单方面加 pub/pkg、impl 内显式 Self 读取展开 selfImpl。
- 依 FV-3 先存在后可见原则，在 StructDecl 与 ImplDecl 的 delegate 子句上补充了目标字段 E0339 存在性检查，--allow-vnext 全仓 impact_scan 实测命中 0 处。
- 在 resolve/module_paths.ts 新增 canSeeInModule 专供字段可见性，保留原 ModulePaths.canSee 顶层成员导出判定式逐字不变，避免无清单模式空串/null 边界发生语义漂移。
- 只读历史目录 docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/ 在默认与 --allow-vnext 双遍 impact_scan 下均精确产出 8 条新增拒绝与 10 条其他诊断变化（全在 impact-predict 内），library/、benchmarks/ 与其余语料均零意外变化。
- library/builtin/ 中带 @builtin 豁免 E0118 的无修饰符顶层声明全仓实测为 18 处（交接单背景原写 19 处），library/ 零新增诊断；jrt 暂不支持结构体模式与函数字段直接方法式调用，对应正例 E0519-P4/P6 已按规范标 skip/driver 且 E23 差分零类型缺陷。
- 新登记台账 D284：impl 内 other: Self 形参读字段报 E0348（换写 other: S 即通过）。merge-base 基线同样存在，属失败关闭的能力缺口，不计入本单健全性缺陷。
- 实施方连带修复的 checkFieldAccess Self 宿主可见性分支没有语料锁定，撤掉后只有留出探针 H35 变红。受 D284 影响，这种写法撤与不撤都被拒，只是报码在 E0519 和 E0348 之间变化；建议修 D284 时同批补反例。
- E0118 的 @builtin 豁免分支在用户代码里不可达（用户写 @builtin 先报 E0112），撤回变异只能由 impact_scan 在 library/builtin 上发现，属覆盖面提醒。
- .jni 契约里的字段引用只在以该 .jni 为入口时检查，以配对 .jn 或下游模块为入口时不查。这与基线对不存在字段（E0339）的口径相同，属按文件入口检查的既有设计，回归逐文件检查可覆盖。
- impact_scan 新增拒绝全部落在只读历史探针目录 docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/，library/ 和 benchmarks/ 都是 0。
- regression_catalog.md 可能与并行的 S2.3-3 冲突，后合入的一方需手工合并（派发前已知）。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 要求从本批次 docs/orchestrator/batches/B-20261126-p26-field-visibility/fuzz_seeds.json 取未用种子并规划追加，但该文件在 STEP0_IMPL 阶段尚未由编排器预创建（延迟到首次 allocateFuzzSeed 时建表）；已按 tools/orchestrator/store.ts 的 batchSeedRange 计算确定性号段 [941491000, 941492000) 并在设计卡规划实施期新建/追加登记 941491000 与 941491001，未触碰全局 fuzz_seeds.json。
- 【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D285、D286；验收线可直接运行 node tools/ledger_seq.ts alloc 领正式号
