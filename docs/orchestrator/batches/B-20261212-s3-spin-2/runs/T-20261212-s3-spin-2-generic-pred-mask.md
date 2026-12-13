# T-20261212-s3-spin-2-generic-pred-mask 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261212-s3-spin-2
- 工作分支：orch/T-20261212-s3-spin-2-generic-pred-mask；最新提交：09384101
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h16m（Agent 1h20m + 测试 55m36s）；消耗：agy 1.84M · claude 20.90M ($9.73)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-13 11:58:38 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-13 11:58:39 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-13 11:58:41 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261212-s3-spin-2-generic-pred-mask 与独立 worktree，先做第 0 步 |
| 2026-12-13 12:09:03 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 46eec2d9 并推送 |
| 2026-12-13 12:17:17 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-13 13:52:34 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 598ed818 |
| 2026-12-13 13:53:53 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261212-s3-spin-2-generic-pred-mask |
| 2026-12-13 14:15:40 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（ff102316，未推送） |

## 主控实测

- 自检分步耗时：preflight 3m58s · regress 11m47s · regress --catalog 0s；合计 15m45s
- verify：通过 @38278bfa（第 2 次，1810.3s；regress 50/50）
- 预检分步耗时：preflight 17s · regress --catalog 0s；合计 17s
- preflight：退出码 0；regress 50/50（复用 38278bfa）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 1m44s · regress --catalog 0s · 导出基准树 2s · patch_census 1s · fuzz 1m2s · fuzz --gc-fault 27s；合计 3m17s
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 38278bfa 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 101（+1） | 42 | 5 | 214 | 165（+2） | 33 | 13 |
- impact_scan：可比 9532 个，预测外 0 处
- fuzz：种子 418049001，健全性缺陷 0/0
- fuzz_gc_fault：种子 418049002，健全性缺陷 0/0

## 任务告知与需留意事项

- 新领号并登记 3 条后续台账到 docs/ledger/compiler.md：D468（decl_check 在 ArenaStorable/Send/Sync 分支内暂未下推约束精化）、D469（core/safe_scope.ts 对语句级 @safe @spin if 与普通 if 校验口径未对齐）、D470（jrt.ts nameStorage 暂缺 handle(own)/borrow 显式分支）。
- 按第 0 步核对确认项 4 实施了 §4.3 同源连带修复：compiler/src/backend/js/gen.ts dictCode 补齐 raw 载体字典发射，runtime/jrt.ts nameStorage 显式处理 raw。
- 因前端 rd_parser.ts 属车道 C 只读红线，Self is TrivialCopy 在解析期以 E0105 失败关闭，self is TrivialCopy 与具体结构体名 S is TrivialCopy 按预期报 E0344，已在 spin_if_tests.ts 中分别锁死。
- 本执行宿主实测为 Linux x86_64 且具备完整 -m32 交叉工具链（bits32_native=NATIVE_OK），E48/E49/E50 的 64 位与 32 位原生双档均已实测通过（更正第 0 步沿用 MEMORY.md §5 对 aarch64 宿主的假设）。
- 现行 C99 后端采用全单态化策略，不存在 jn_type_dict_t 静态初始化器发射点，槽 10（pred_mask，64 位偏移 76/总宽 80B、32 位偏移 52/总宽 56B）由 rt_core.h、test_rt_core.c 与 layout.ts 双档静态断言和单测锁死。
- 新登记基线既有台账 D472（🟡 Minor）：C99 后端同程序同时实例化 Vec<gc Node> 与 Vec<heap i64> 时 __jn_vec_void__* 重复定义导致 C 编译失败（失败关闭、无运行期违例），merge-base 54cb428a 1:1 复现，与 @spin if 无关，不计入本单健全性缺陷。
- `Self is TrivialCopy` 在解析期报 E0105 而不是第 0 步补充要求的 E0344：原因是 R14 文法里 Self 不是表达式，车道 C 不能改前端；R19 §2.4 已如实写明。
- 诊断文案小瑕疵：对常量形参 N 或值变量 x 报 E0344 时，文案写成“已被局部值绑定遮蔽”；sizeof<T>() 的 E0109 文案还是基线旧文案“R19 §2.6，留待 S3-Spin-2”，本单落地后已过时。可并入后续清债。
- 实施日志 §4 第 6 条写增量 patch_census 全 0，与同节第 1 条和主控实测（S+1 / W+2）矛盾；以主控为准。增量来源：build.ts 的 branch 构造，以及 gen.ts、check.ts 里新语法条件子树的遍历入口，不算补丁。
- 32 位口径更正：本机 clang -m32 / gcc -m32 可用，第 0 步补充里“本机无 32 位工具链”的前提有误；E48/E49/E50 的 32 位原生档已实测覆盖，验收线复核 31 类型掩码在 32 位与 64 位下逐格相同。
- 维护提醒：`T is` 条件子树现有 6 个各司其职的小遍历（求值、JS 生成、定型、精化、合法性、覆盖），真值位表只有一处；后续扩谓词或扩条件形态时须同步改这 6 处。
- 本单不关闭既有台账：实施方新登的 D468/D469/D470 维持开放；P-30 只落地切片 2，提案状态追加“本单部分已验收”；todo.md 里没有本单的待办行，没有改动。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4.2 要求 E50 做 jrt↔C99 的 64 位加 32 位全矩阵差分，但编排运行的 Linux aarch64 宿主没有 32 位工具链（MEMORY.md §5 有记录），c99_diff --bits32 在此宿主上会严格失败关闭。实施方只能在设计卡里自行改为间接验证。我在 step0_notes 里要求写成“未覆盖（环境限制）”，交 ACCEPTING 阶段决定补测还是豁免。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.3 第 3 条要求“发射 jn_type_dict_t 静态初始化器时填入 .pred_mask”，§4.2 又把 p03/p04 当作泛型双检探针，两处都和现行代码或探针内容对不上。说明交接单起草时没有对照基线核对，只能由第 0 步核对按铁律 1 逐条裁断后放行。
