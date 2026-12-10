# T-20261208-pre-c99-3-red-majors 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261208-pre-c99-3-red-majors.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261208-pre-c99-3-red-majors
- 工作分支：orch/T-20261208-pre-c99-3-red-majors；最新提交：ab12304d
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 1h50m（Agent 1h32m + 测试 18m24s）；消耗：agy 1.52M · claude 16.65M ($8.31)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-08 02:46:30 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-08 02:46:32 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-08 02:46:34 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261208-pre-c99-3-red-majors 与独立 worktree，先做第 0 步 |
| 2026-12-08 03:04:22 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 723d294e 并推送 |
| 2026-12-08 03:09:02 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-12-08 03:14:23 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 5f6f2af0 并推送 |
| 2026-12-08 03:15:16 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-08 04:15:54 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b08bcf25 |
| 2026-12-08 04:21:03 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261208-pre-c99-3-red-majors |
| 2026-12-08 05:13:54 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（3009daec，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m41s · regress 4m57s · regress --catalog 0s；合计 6m38s
- verify：通过 @033ccf36（第 3 次，397.9s；regress 49/49）
- 预检分步耗时：preflight 12s · regress 4m50s · regress --catalog 0s；合计 5m2s
- preflight：退出码 0；regress 49/49；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full） 1m13s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · fuzz 29s · fuzz --gc-fault 18s；合计 2m2s
- regress --full：49/49（全量复用 PREFLIGHT 在 d30dda3b 上的实测；E16x --full 本次实跑通过）
- patch_census：| 合计 | 79（+1） | 29 | 5 | 243 | 123（+1） | 47 | 12 |
- impact_scan：可比 8686 个，预测外 0 处
- fuzz：种子 503446001，健全性缺陷 0/0
- fuzz_gc_fault：种子 503446002，健全性缺陷 0/0

## 任务告知与需留意事项

- library/archive/v2.0_std/core/error.jn 在 impact_scan 中总错由 123 降至 122（已在 impact-predict expected_other_change 登记）：因 decl_index.ts knownHead 补齐 NOMINAL_BUILTIN_TYPES，impl AnyError 不再与 E0513 叠报冗余 E0516。
- D396 保留 NOMINAL_BUILTIN_TYPES（如 SlotBuf，H38_user_named_slotbuf_reserved.jn）无条件报 E0513，对非保留内建宿主名允许模块内用户自定义同名类型（如 h05_arena_names_five_dims/acme/mod.jn 的 pub struct BumpArena 与 library/builtin/domains.jni 自声明），确保全仓 8557 文件零误伤。
- 同源修复两处与主任务直连的底层缺口：(a) C99 emitReturnStmt 遇到 never 尾表达式（如 if flag { return a } else { return b }）不再生成 /*void*/0 赋值编译错误；(b) backend/js/gen.ts staticPath 对数组长度常量位 [S.K]i64 补齐唯一非泛型固有 impl 常量兜底（与 evalConstExpr 同口径）。
- 新登记 D407（⚪ 能力缺口，基线既有）：C99 用类型别名名作路径头访问关联函数或关联常量（A.mk()、A.K）时失败关闭 UNRESOLVED_IDENT，jrt 正常；建议在 C99-3 的 E50 全量差分前处理。
- 新登记 D408（🟡 Minor，基线既有）：impl Trait for 别名 中方法形参写成展开后的真实类型时误报 E0511；这也是 type T = String; impl Eq for T 在 E0513 之外多报一条 E0511 的原因。
- D396 检查器对非保留的内建宿主名，允许本包有同名用户类型遮蔽（isUserShadowedName，按声明来源判断）；NOMINAL_BUILTIN_TYPES 仍无条件报 E0513。这是兼容既有语料的口径，后续调整内建名清单时需同步考虑。
- patch_census 的 S+1、W+1 分别来自 gc_guards.ts 的不可重载算符排除行和 typeMayHaveUserEqOrOrd 的类型种类 switch，经核对不算补丁增长。
- 覆盖面提醒：E49 新增的 D16 只测单模块；跨模块和 .jni 配对下的用户算符与安全点只由本轮留出探针 H09/H12 覆盖，没有入库为回归。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】任务日志 §2.1 给的检索口径（grep '"ImplDecl"'，排除生成物后 23 个文件）与 §2.2 触点矩阵对不上：矩阵只覆盖约 15 个文件，其余文件缺少“不改，因为…”的逐条结论；验收线只能按同一口径自己重扫逐个比对，才发现漏掉 5 个按宿主名建键的消费点。
