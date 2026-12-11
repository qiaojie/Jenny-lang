# T-20261211-std-bugfix-1-slice-str-contract-cli 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261211-std-bugfix-1
- 工作分支：orch/T-20261211-std-bugfix-1-slice-str-contract-cli；最新提交：72f1cac5
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h58m（Agent 1h21m + 测试 36m52s）；消耗：agy 1.41M · claude 17.15M ($7.74)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-11 03:09:42 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-11 03:09:44 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-11 03:09:45 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261211-std-bugfix-1-slice-str-contract-cli 与独立 worktree，先做第 0 步 |
| 2026-12-11 03:26:13 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 e63cc8d5 并推送 |
| 2026-12-11 03:28:41 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-11 04:47:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 9e37c0f5 |
| 2026-12-11 04:48:04 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261211-std-bugfix-1-slice-str-contract-cli |
| 2026-12-11 05:08:25 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（818586bc，未推送） |

## 主控实测

- 自检分步耗时：preflight 2m17s · regress 8m54s · regress --catalog 0s；合计 11m12s
- verify：通过 @a84abc62（第 3 次，671.8s；regress 50/50）
- 预检分步耗时：preflight 13s · regress --catalog 0s；合计 13s
- preflight：退出码 0；regress 50/50（复用 a84abc62）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full） 2m4s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 30s · fuzz --gc-fault 21s；合计 2m57s
- regress --full：50/50（全量复用 PREFLIGHT 在 a84abc62 上的实测；E16x --full 本次实跑通过）
- patch_census：| 合计 | 98 | 41 | 5 | 214 | 161 | 32 | 13 |
- impact_scan：可比 9057 个，预测外 0 处
- fuzz：种子 331177001，健全性缺陷 0/0
- fuzz_gc_fault：种子 331177002，健全性缺陷 0/0

## 任务告知与需留意事项

- 新登记台账 D450：arena []T / arena(mut) []T 视图缺失元素字典涉及 arena_rt.ts 与 ArenaPtrV 结构，按 SOP §4.3 另案登记不扩本单范围。
- D429 顺手连带根治三处同源极小触点：new stack allocStack、str/String.as_bytes() 与标量 to_le_bytes/to_be_bytes 均已透传元素字典。
- D443 采用第 0 步核对方案 (a)：JS 后端 gen.ts、单态化 lower/mono.ts 与 C99 后端全部对齐 sema/type_subst.ts 唯一中立入口 blueprintContractKey / lookupFnBlueprintDecl（退役 lookupMethodBlueprintDecl）。
- 顺手同步基线提交 f062e498b 扩充 library/std/mem/mod.jni 测试数（1→3 项）导致的两处既有硬编码断言漂移（p1b_codegen_tests.ts:869 与 exec_tests.ts:9504），恢复 E20/E49 全绿。
- 本单触及敏感入口 jenny_cli.ts（E16X_FULL_TRIGGERS），实施期已实跑 spec_corpus --cross-check（3238×5 遍 + CLI 16 条差异 0），建议验收线同步复核 regress --full。
- 新登记台账 D453：所有权检查器按裸函数名取调用签名，本模块的只读函数 take(dest) 和导入模块的 take(mut dest) 同名时，非限定调用会被误报 E0106。merge-base 基线上 1:1 复现，和本单 D443 根因独立，不计入本单健全性缺陷。
- 实施日志没有申报的正向变更：backend/c99/context.ts 改为也登记不带契约的 pub 蓝图方法，修好了 D418 遗留的问题——C99 对“.jni 里标 pub、.jn 里省略 pub”的方法不织入结构体 invariant（基线 C99 违例时静默返回）。撤掉这处改动后回归仍全绿，目前只有留出探针 h05_inv_pub 能锁住，已在 todo.md 加一条补回归锁的后续项。
- 第 0 步补充要求测“同一 []T 上两个 trait 的同名方法”，但这种写法在语言里会被 E0317（P-24 不相交）拒绝，写不出合法程序。实施方 D443_2 改用三个不同的切片目标，替代合理。
- library/std/slice 目前只有 .jni 蓝图：import std.slice 后调用 split_at 等方法，check 零诊断，jrt 报 illtyped，C99 报 BUILTIN_METHOD_UNSUPPORTED。基线也一样，属于 S0 待实现范围，和 D429 无关，没有登记台账。
- C99 的 all_fns 种子过滤撤回后，会被发射侧过滤兜住；declOwner 的 <main> 回退在所有已知路径上都走不到。两处都是保守冗余，不影响结论。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单验收标准第 1 条要求跑 node compiler/tools/regress.ts --full --with-cli，但 regress.ts 已于 2026-12-06 退役 --with-cli 并直接报错退出；设计卡已按现行 regress.ts --full 规划并在任务日志“流程摩擦”单列。
- 【流程摩擦·agy-code·第 0 步：写设计卡】本批次 docs/orchestrator/batches/B-20261211-std-bugfix-1/fuzz_seeds.json 初始结构为 {batch_id, seed_range, entries: []}，与提示词 4b 及 tools/orchestrator/store.ts 要求的 {schema_version: 1, allocations: [...]} 不一致；当前表为空，实施阶段写回种子 331177000 时将按 store.ts 规范格式落盘。
