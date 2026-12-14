# T-20261202-builtin-prep-2 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-builtin-prep-2.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-builtin-prep
- 工作分支：orch/T-20261202-builtin-prep-2；最新提交：8b005410
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h40m（Agent 1h27m + 测试 12m53s）；消耗：agy 1.37M · claude 13.79M ($6.96)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 02:02:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 04:15:25 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 04:15:25 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-builtin-prep-2 与独立 worktree，先做第 0 步 |
| 2026-12-03 04:28:58 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 a0985781 并推送 |
| 2026-12-03 04:33:12 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 05:23:57 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（UNEXPECTED_IMPACT）；决策单 docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-2_Q1.md |
| 2026-12-03 13:41:15 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-03 13:43:36 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0a85868c |
| 2026-12-03 13:47:45 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-builtin-prep-2 |
| 2026-12-03 14:13:19 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（b91ce754，未推送） |

## 主控实测

- 预检分步耗时：preflight 56s · regress 3m9s · regress --catalog 0s；合计 4m5s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · regress --full --with-cli 7m21s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 1m15s · fuzz 11s；合计 8m47s
- regress --full --with-cli：45/45
- patch_census：| 合计 | 69 | 27 | 9 | 276 | 125 | 41 | 10 |
- impact_scan：可比 7599 个，预测外 0 处
- fuzz：种子 598707004，健全性缺陷 0/0

## 任务告知与需留意事项

- 按用户决策 Q1 选 A，已将 3 处因新增 str.trim/str.byte_at 导致的纯 otherChange（docs/design/archive/v0.2-acceptance-probes/2026-11-10_s2_1b_stage_recheck_probes/extra/unk_u8.jn、library/archive/v2.0_std/str/str_view.jn、library/archive/v2.0_std/time/clock.jn；新增拒绝 0、新增接受 0）补入 impact-predict 并经 preflight 验证 0 预测外变化；benchmarks/stage4_native/B23_arena_json_tokenizer/arena_json_tokenizer.jn 实测 0 差异。
- 按 SOP §4.3 与核对补充纳入 3 项同触点连带根本修复：① ownership_checker.ts FlowImpl.retRo/destsRo 同步修复既有 S4 wrapper 漏报（E0106-N81 基线 0 诊断 -> E0106）；② jrt.ts 清理未声明死分支 parse_int/parse_float；③ gen.ts unquote 由 JSON.parse 改为对齐 lexer.ts ESCAPE_MAP + \\u{...} 的手写解码（修复 \\0/\\'/\\u{...} 字符与字符串字面量解码错误）。
- 范围外既有问题告知：compiler/src/frontend/lexer.ts:386-412 scanChar() 按 UTF-16 码元计数，导致非 BMP 裸字符字面量 '🦀' 误报 E0105（实得 2 个），而转义写法 '\\u{1F980}' 正常；因 lexer.ts 不在本单触点未扩改，exec_tests 使用 '\\u{1F980}' 实测 4 字节标量，建议后续单列词法清债。
- char.encode_utf8 端到端单测按定界以 Vec<u8>.as_slice() 与 new stack [N]u8 作可变切片载体，[N]u8 切片写回缺陷 D336 仍留第 3 单 Builtin-Prep-3 修复。
- regression_catalog.md 的 E16、E20、E23、E24 行，本单记录的仍是合入前的分支数字（如 E16 为 2949 条，E20 为 165 通过）。合并后的真实数字应约为两边之和，需在正式验收时按合并提交上的实测改写这几行。
- Q1 决策（选 A，把 3 处 otherChange 补进 impact-predict 清单）已由实施方在 0a85868c 落地，本合并步没有再改它。
- 新登记 D366（🟡 Minor，开放）：非 BMP 裸字符字面量 '🦀' 被 lexer.ts scanChar 按 UTF-16 码元计数，误报 E0105；基线 f9d426f6 同样复现，与本单根因无关，不计入 soundness_defects。
- 撤回变异 V2：去掉 checkOriginWritable 的“字符串根类型恒不可写”兜底后，测试全绿；这一层是 !ro 主防线之外的纵深兜底，没有独立锁定用例，日后被误删时现有测试发现不了。
- jrt.ts 里 StrError 的变体名已从 BUILTIN_ERRORS_ALL 派生，但 4 条 declared_message 文案仍是手抄（与 ArenaError 做法一致）；string.jni 改文案时需同步改 jrt.ts 和 jrt_tests #139。
- regression_catalog.md 里本单 E16、E20、E23、E24 条目仍是合并前的分支数字（2949/165/618/103），合并后实测为 2954/175/619/117；验收线不能写规范目录，留给后续收口或波次出口时刷新。
- exec_tests #162 中 `if x is some(v) { assert }` 的写法在 from_u32 意外返回 null 时会静默通过；验收探针 R01·char_edges 已用标记位补了一格同类断言。
- BI1 只追加了“第一层 9 项已验收”，整条仍开放；P-37 / P-36 提案状态按交接单留给第 3 单翻转，本单未改。
