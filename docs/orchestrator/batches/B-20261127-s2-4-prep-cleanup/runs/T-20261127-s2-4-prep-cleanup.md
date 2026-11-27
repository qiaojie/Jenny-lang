# T-20261127-s2-4-prep-cleanup 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261127-s2-4-prep-cleanup.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261127-s2-4-prep-cleanup
- 工作分支：orch/T-20261127-s2-4-prep-cleanup；最新提交：827ffb44
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h34m（Agent 1h14m + 测试 19m50s）；消耗：agy 1.17M · claude 10.90M ($6.38)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-27 11:03:39 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-27 11:03:41 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-27 11:03:44 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261127-s2-4-prep-cleanup 与独立 worktree，先做第 0 步 |
| 2026-11-27 11:22:22 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 75823871 并推送 |
| 2026-11-27 11:28:17 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-27 12:04:26 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（UNEXPECTED_IMPACT）；决策单 docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/decisions/T-20261127-s2-4-prep-cleanup_Q1.md |
| 2026-11-27 12:16:35 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING） |
| 2026-11-27 12:19:47 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 683464ba |
| 2026-11-27 12:26:00 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261127-s2-4-prep-cleanup |
| 2026-11-27 12:50:25 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261127-s2-4-prep-cleanup |
| 2026-11-27 13:26:04 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full --with-cli：41/41
- patch_census：| 合计 | 51 | 21 | 7 | 297（-1） | 111 | 38 | 9 |
- impact_scan：可比 5732 个，预测外 0 处
- fuzz：种子 228163001，健全性缺陷 0/0

## 任务告知与需留意事项

- 按第 0 步核对补充 #1/#3/#4 经 ledger_seq.ts alloc 新登记台账：D301（规范与编译器/语料口径不一致：具体非泛型 handle(own) TreeOnly / ThreadLocal<DomainBound> 零诊断 vs 泛型实例化后报 E0335/E0713，待用户裁定）、D302（多态递归深度上限 POST_INST_MAX_DEPTH=16 截断已知漏报）、D303（外部依赖仅提供 .jni 无 .jn 实现体时无法复查泛型函数体，已知缺口）。
- 第 0 步已登记的两项基线独立缺陷保持开放：D299（🔴 Major，call_sig.ts fnTypeOfBinding 无条件剥离 TypeNullable 致未窄化可空函数调用运行期 illtyped，建议高优单开清障单）与 D300（🟡 Minor，member_access.ts 元组分量闭包调用 t.p0(...) 误报 E0339）。
- D289 改造将函数类型字段分派前移至 FieldExpr 最前方（Arena 内建与 HANDLE_OBSERVERS 之前）并删除旧 4248-4253 分支，同源消除了右值结构体栈 fn 字段 mk_stack_holder(mut cnt).f(5) 的双求值缺陷，同时显式保护 handle/gc(weak) 与 arena 内建方法不被宿主同名字段劫持。
- 本单不改规范，仅更新编译器 codes.ts FIX[E0305] 文案；next/08 中 E0305 对 handle?/dyn? 的说明文字留待后续文档单（如 S2.4-0）同步回填。
- 按用户决策 Q1 选 A 已将 5 处 docs/tests/ 历史反例探针变化（h13b_shadow_generic_renamed.jn、h13a_shadow_generic_named_document.jn、a8_local.jn、h28.jn、p02_boxed_body_leak.jn，均属 D127 漏报收口）纳入 impact-predict 清单，preflight 预测比对 0 处预测外通过。
- 实施方登记的 D299（🔴 Major，基线既有：可空函数值没判空就调用，check 放行，jrt 遇到 null 报 illtyped）验收线已在基线复现，根因独立，建议高优排单；D300（元组分量闭包调用被误拒 E0339）同属基线既有。
- 已知边界已登记、本单不宣称覆盖：D301（具体类型位置与泛型实例化后对 TreeOnly/DomainBound 口径不一致，待用户裁定）、D302（多态递归超 16 层截断，只记账不出诊断）、D303（外部包只有 .jni 时复查不到泛型函数体）。
- 覆盖面提醒：decl_index.ts 方法表那一半“不以蓝图桩覆盖 .jn 实现体”的守卫目前没有语料锁住；锁它的留出探针 P3 被既有缺陷 D290（TyCoverageError 崩溃）挡住，D290 关闭时请把 P3 转成语料。
- 小毛病：显式类型实参本身是泛型实例、函数体又递归到同一违例时（探针 H12），同一违例会在类型实参位和调用点各报一条 E0305，码正确但重复。
- 规范文字滞后：编译器 FIX[E0305] 文案已覆盖“外层 ? 撞上禁止外层可空的类型”，next/08 的 E0305 说明还没同步，留给后续文档单。
- 本轮验收线没有新登台账；D127/D232/D289/D291 已追加“已验收（根本）”，总览状态改为“已验收”。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单完成标准 #3 与提示词 4b 要求从本批次 docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json 取未用种子，但该批次目录派发时未预建该文件；已核对 tools/orchestrator/store.ts 的 batchSeedRange 确定本批次号段为 [228163000, 228164000)，并规划在 IMPLEMENTING 阶段按同 schema 初始化该批次表登记首号 228163000，不改全局 fuzz_seeds.json。
