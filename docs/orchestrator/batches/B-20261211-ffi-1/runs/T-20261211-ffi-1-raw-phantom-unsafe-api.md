# T-20261211-ffi-1-raw-phantom-unsafe-api 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261211-ffi-1
- 工作分支：orch/T-20261211-ffi-1-raw-phantom-unsafe-api；最新提交：7ad7044f
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 3h2m（Agent 2h11m + 测试 50m20s）；消耗：agy 3.22M · claude 30.10M ($14.47)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-11 02:12:35 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-11 02:12:37 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-11 02:12:38 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261211-ffi-1-raw-phantom-unsafe-api 与独立 worktree，先做第 0 步 |
| 2026-12-11 02:26:50 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 77aa8b86 并推送 |
| 2026-12-11 02:34:14 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md |
| 2026-12-11 02:35:06 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-11 04:05:20 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 19cb3074 |
| 2026-12-11 04:09:22 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261211-ffi-1-raw-phantom-unsafe-api |
| 2026-12-11 04:31:30 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-11 04:45:26 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c1f64499 |
| 2026-12-11 04:49:22 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-11 04:50:08 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md |
| 2026-12-11 13:07:03 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-11 13:14:44 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 f4b979cc |
| 2026-12-11 13:18:54 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261211-ffi-1-raw-phantom-unsafe-api |
| 2026-12-11 13:33:25 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（1963549e，未推送） |

## 主控实测

- 自检分步耗时：preflight 17s · regress 3m54s · regress --catalog 0s；合计 4m11s
- verify：通过 @89a4f150（第 1 次，251.3s；regress 50/50）
- 预检分步耗时：preflight 12s · regress 3m53s · regress --catalog 0s；合计 4m5s
- preflight：退出码 0；regress 50/50；catalog 一致
- formal：验收导出副本实跑（退出码 0）：--mode lean 通过（X1✅ X2✅ X3✅ X4✅ X5✅）
- 验收事实分步耗时：导出待验树 1s · regress --full --fast 4m31s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 2m7s · fuzz 15s · fuzz --gc-fault 10s · formal_check --mode lean 1m25s；合计 8m29s
- patch_census：| 合计 | 98 | 41 | 5 | 214 | 161 | 32 | 13 |
- impact_scan：可比 9052 个，预测外 0 处
- fuzz：种子 836491003，健全性缺陷 0/0
- fuzz_gc_fault：种子 836491004，健全性缺陷 0/0
- regress --full --fast：50/50

## 任务告知与需留意事项

- 用户决策 Q1(3) 裁定 E0601 在 R15 标为“已分配”（偏离交接单 §1.1 #2 原要求的“现行”），verify/ffi/ffi_safe.ts 独立检查入口由 tests/ffi/run_tests.ts T4 单测覆盖，泛型 <T: FfiSafe> 约束按现行 E0515 落地。
- P-02 v3.2 §8.4 表格将无约束泛型别名 CP<str> 笔误写作 E0203，按 P-02 §3.2 #3、R15 E0305 与核对补充 #4 统一实现为 E0305（源码直接 raw str 仍报 E0203），已记入任务日志备查。
- 连带同源根治了 sema/builtins.ts parseCoreTypeStr 与 decl_check/type_utils.ts coreToTypeExpr 漏解析内建 raw 返回型的问题（消除 E34 唯一 compat/ref 能力跳过并防 as_ptr 错型误放），以及 decl_check/check.ts 泛型空结构体构造 e.ty 缺实参问题（确保 Vec<Phantom<i64>>.push(Phantom {}) 在 C99 零平行表复用空结构体路径）。
- Phantom<T> 全局预导入后与 c99_abi_lower_tests.ts T04 原夹具 struct Phantom<T> 触发 E0317，已将该测试夹具改名为 DummyTag<T> 保持 T04 五类临时值对照不变；只读历史探针 X0/Q20 在 probe_conform_lib.ts 登记 E0611 豁免；核对补充 #9 复核 library/archive/v2.0_std/ 16 份文件经 impact_scan 确认 0 诊断变化。
- develop 这次合入只带进来文档和 library/std（新增 std.slice 四个蓝图，并修改 mem/mod.jni 与 std/mod.jni），没有改编译器；这些蓝图在合并后逐个 check 均零诊断，没有引用已删除的 ptr<T>。
- 返工轮运行 verify 实测 regress 为 48/50，仅 E20（exec_tests.ts D340 #3）与 E49（p1b_codegen_tests.ts T13）失败，属验收合并基准 develop c3fb906e/f062e498 带入的既有台账 D451（std.mem 测试块计数写死过期）；按铁律 9 本单未跨单改动这两处断言，本单范围内其余 48 项门禁、catalog、preflight、impact_scan（0 预测外变化）、patch_census（全列 +0）与 formal_check（X1-X5）全部通过。
- 按用户决策 Q2=A 顺带修复台账 D451（提交 89a4f150）：将 exec_tests.ts D340 #3 与 p1b_codegen_tests.ts P2B_E0339-P54 两处写死 std.mem 测试块数的断言改为结构化抗漂移断言，并同步将 docs/ledger/compiler.md 中 D451 更新为“已实施修复，待独立验收”。
- D451 的两处测试计数断言已由 develop 的 T-20261211-std-bugfix-1 独立修复，合并取 develop 版本，本单 89a4f150 的同处改动被替换；D451 状态轨迹已追加合并说明，是否回到 50/50 待合并后 regress --full 实测。
- 合并后台账同时有 develop 新增的 D450、D453（基线既有、开放）和本单登记的 D451、D452，编号连续无撞号。
- 新登记 D454（基线既有，⚪ 能力缺口）：type BI = Bx<i64> 之后写 BI.make() 调用泛型关联函数，误报 E0345“泛型实参推不出”；与 @unsafe_api 无关，merge-base 3059f917 基线上逐字复现。
- D451 的最终代码取自 develop：本单按 Q2=A 修的两处断言，在合并基准时与 develop std-bugfix-1 单的同目的修改冲突，取了 develop 更严格的版本，本单 89a4f150 的那两处改动没有进入最终代码；D451 已标已验收。
- D452 仍开放（基线既有）：经 handle / raw(mut) 给字段赋值报 E0348，而不是 R08 §2.5 规定的 E0339。
- P-02、P-39 只标“本单部分已验收”（本单只落地了 FFI-1 片和 P39-3）；todo.md 里没有本单专属的待办行，Wave 1 总项留给波次出口处理。
- 32 位 C99 运行仍未能实测：本机缺 32 位 C 头文件，Phantom<T> 的 32 位只验到 check 零诊断。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词的硬红线规则（regress --full 未全绿时严禁 PASS / PASS_WITH_NOTES）没有区分基线既有失败：本轮 E20 / E49 是 develop 带入的、本单返工也修不了（改那两处断言超出本单范围）。本轮因本单自身有漏网照常退回，但只要 D451 没在 develop 修好，复核轮就算本单全部修好也只能给 NEED_HUMAN。处理方式：登记 D451 并写进告知，提请 develop 侧先修。
