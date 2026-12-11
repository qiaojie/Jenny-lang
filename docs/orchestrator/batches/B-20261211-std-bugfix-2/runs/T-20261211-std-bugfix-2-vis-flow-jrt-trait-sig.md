# T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261211-std-bugfix-2
- 工作分支：orch/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig；最新提交：af6cad28
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h8m（Agent 1h20m + 测试 48m1s）；消耗：agy 1.26M · claude 17.22M ($8.58)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-12 00:14:10 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-12 00:14:42 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-12 00:14:43 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig 与独立 worktree，先做第 0 步 |
| 2026-12-12 00:31:23 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 0c733c44 并推送 |
| 2026-12-12 00:36:13 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-12 01:44:14 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 52192a67 |
| 2026-12-12 01:55:53 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig |
| 2026-12-12 02:22:59 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（cc1b9675，未推送） |

## 主控实测

- 自检分步耗时：preflight 3m43s · regress 11m37s · regress --catalog 0s；合计 15m20s
- verify：通过 @8ba890e6（第 2 次，920.4s；regress 50/50）
- 预检分步耗时：preflight 13s · regress 11m18s · regress --catalog 0s；合计 11m32s
- preflight：退出码 0；regress 50/50；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 1m38s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 41s · fuzz --gc-fault 21s；合计 2m43s
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 71232836 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 100（+2） | 42（+1） | 5 | 214 | 163（+2） | 32 | 13 |
- impact_scan：可比 9297 个，预测外 0 处
- fuzz：种子 998320001，健全性缺陷 0/0
- fuzz_gc_fault：种子 998320002，健全性缺陷 0/0

## 任务告知与需留意事项

- 新登记台账 D465（按第 0 步核对补充 #1 领号登记）：空块盖章 impl Trait for Type {} 的 Trait 契约织入口径待裁定，且 C99 虚表构建在空块 impl 下未查固有方法。
- 顺手连带小修 verify/decl_check/decl_rules.ts 中 E0507/E0508 比较按位置重绑定形参名（满足 SOP §4.3 四项门槛，新增 E0507-P8/N2 与 E0508-N2 锁死）。
- D464 落地后 library/std/slice/mod.jni 扩展 Trait 契约首次在 jrt 与 C99 运行期真实执行（如 rotate_left 违例现于 slice/mod.jni 报 CONTRACT_VIOLATION），且双后端蓝图测试全绿零泄漏；实施中同步根治了抽象 Self 过期 ext:"package" 剥离与跨模块 Trait 契约私有助手 C99 跨 TU 外部链接两项同源问题。
- D458 同步补齐 [modules] 短键匹配（仅限 mod/pkg 门面）、整模块 pub import 成员可见性与成员判定防假叠报，impact_scan 30 条预期新拒与 3 条预期新接受全部命中预测（0 条预测外变化）。
- delegate 合成方法契约口径维持现状未改动；另 E23 实测发现 run.ts 切片驱动 sampleValue 未给合成切片附带元素字典（非本单范围，已将新增 E0504-P4/P5 改为零参自建切片正例）。
- 新登记 D467（基线既有、不计入本单）：decl_check 的 memCallKind 按裸名把局部闭包绑定 take/swap/replace 当作 std.mem 原语，误报 E0348/E0345/E0346；本单已消除同场景所有权层的 E0106。
- D465（空块盖章 impl 的 Trait 契约口径与 C99 虚表缺口）由实施方登记，仍开放待用户裁定，本单不关闭。
- 泛型 Trait 覆盖面受既有 D223 限制：impl Conv<i64> for S 与 impl<U> Conv<U> for W<U> 均误报 E0511，D464 泛型 Trait 维度只覆盖 impl<T> Conv<T> for W<T> 同名写法。
- E0108 不把继承的 Trait ensures 算作 impl 自有 ensures（基线相同，规范未明说），且入口 check 不报依赖模块诊断，建议与 D465 裁定一并考虑。
- patch_census S+2/F+1/W+2 全部来自 D460 新增的调用图完整遍历，与 checkFn 并行；新增 BcExpr 种类时须同步，漏改只会退回签名契约（误报方向），不会漏报。
- c99/context.ts 与 lower/mono.ts 仍保留按裸名登记的 Trait 别名，本单把不同模块同名 Trait 的契约也合并进该别名；当前查找走 declKey，探针证实不串契约，后续清理裸名别名时宜一并删除。
- ensures 违例位置口径沿用基线：jrt 报返回语句位置，C99 报 ensures 子句位置。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §5 规定实施方仅在触及 E16X_FULL_TRIGGERS（10 个固定文件）或新增模块级可变状态时跑 regress --full 且禁止交接单将普通单实施门禁提升到 --full，但本单交接单 §4 第 1 条要求对常规编译器模块改动执行 regress.ts --full 与 spec_corpus --cross-check；已在设计卡“请验收线确认项”第 3 条提出口径确认，不阻塞第 0 步交付。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 第 1 条要求实施阶段因触及 package.ts、ownership、gen.ts、c99 而跑 regress --full 和 spec_corpus --cross-check，但 implementation_sop.md §5 明确写了“交接单不得把普通单的实施方门禁提升到 --full”，这几个文件也都不在 E16X_FULL_TRIGGERS 里，docs/rules 也没有任何条款提到 spec_corpus --cross-check。按更具体的 SOP 条文裁断：实施阶段只跑标准门禁，--full 归验收线，答复写在 step0_notes 第 3 条。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单写的 fuzz 号段是闭区间 [998320000, 998321000]，设计卡写成半开区间，batch fuzz_seeds.json 里只有 seed_range 数组，没写开闭口径。step0_notes 第 12 条规定以 fuzz_seeds.json 为准，首号取 998320000。
