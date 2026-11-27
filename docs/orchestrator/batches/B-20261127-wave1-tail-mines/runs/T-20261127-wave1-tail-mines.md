# T-20261127-wave1-tail-mines 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261127-wave1-tail-mines.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261127-wave1-tail-mines
- 工作分支：orch/T-20261127-wave1-tail-mines；最新提交：510fb922
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h44m（Agent 1h25m + 测试 18m31s）；消耗：agy 1.18M · claude 11.88M ($6.84)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-27 20:39:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-27 20:39:51 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-27 20:39:51 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261127-wave1-tail-mines 与独立 worktree，先做第 0 步 |
| 2026-11-27 20:55:17 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261127-wave1-tail-mines/decisions/T-20261127-wave1-tail-mines_Q1.md |
| 2026-11-27 20:58:39 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；好的 |
| 2026-11-27 21:02:44 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 4a25416d 并推送 |
| 2026-11-27 21:05:31 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-27 21:33:23 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 d7ba7e24 |
| 2026-11-27 21:36:32 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261127-wave1-tail-mines |
| 2026-11-27 21:53:10 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-11-27 22:13:54 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 3f63932e |
| 2026-11-27 22:17:05 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261127-wave1-tail-mines |
| 2026-11-27 22:27:47 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS），终态已推送 orch/T-20261127-wave1-tail-mines |
| 2026-11-28 00:23:47 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full --with-cli：41/41
- patch_census：| 合计 | 54（+2） | 22 | 7 | 285（-2） | 112 | 38 | 9 |
- impact_scan：可比 5915 个，预测外 0 处
- fuzz：种子 719674003，健全性缺陷 0/0

## 任务告知与需留意事项

- Q1 选 A 扩单同修 ownership_checker Arena 局部守卫跨块逃逸 UAF（p1/p2/p3 及 if is 模式绑定）与第 0 步核对补充 #2 的直入构造式/元组域锁（W { f: s.get()? }; drop a / (s.get()?, 1); drop a），patch_census 因此在 ownership_checker.ts 净增 S +2（全仓 R 净减 -2）。
- D299 按 Q1 选 A 确认对未窄化可空函数值与非函数值调用统一报 E0345，本单不改规范；core/01 §1.4 第 1 条与 next/08 E0345 卡片正文留待后续常规规范维护补写“调用位置”字样。
- 按实施 SOP §4.3 连带修复语句位非函数调用（h.x(4) / a[0](4)）在基线抛 TyCoverageError 崩溃的问题（p4），收口后统一报 E0345；另通过 sig === null 守卫避免误伤 @builtin 蓝图同时含字段与同名方法（如 ArenaSlice.len / SlotBuf.cap）。
- 既有 D300（元组分量闭包调用 t.p0(...) 报 E0339）按交接单范围未碰，矩阵 2 参照行 5/5 格保持既有结论。
- D306 显式丢弃位标志下传同时关闭了基线 void 函数体/多行闭包体/循环体尾部的无分号异型 if/match/catch 误报（p5），且保持导出 check 5 参数签名不变。
- 首轮验收提到的 a06（无派生存活时守卫宿主重赋值后放行 drop a）已由新增正例语料 E0202-P29（mode: run）锁死，b09/b05/a08/a12 均已由独立反例语料 E0202-N105..N108 锁死。
- a12（s.get_opt() ?? base.as_slice()）依据 next/04 §4.2（L367/L393：get_opt() 成功时入 active_slice_reads 并持 KR，同函数派生借用存活期间禁 drop 所属 BumpArena 报 E0202）直接生效，同时通过嵌套传 allowSingleObjGet=false 保护了单对象复制位 opt ?? p.get()?（E18/E29 AL/copy/coalesce_get_drop 零误锁），无需另登规范缺口台账。
- Overwriting a guard holder while a derived copy is alive (whole variable, field, whole struct, own/drop) is now uniformly E0202. Single-element index writes are not frozen and are left to the next/04 §4.2 runtime checkpoint.
- New acceptance: reassigning a guard holder and then dropping its Arena is allowed when no derived binding is alive (E0202-P29, probes a06/c08); the baseline rejected this conservatively.
- New rejection: dropping the Arena while a guard carried through an if-arm constructor or `get_opt() ?? …` is alive is now E0202 (E0202-N107/N108). The latter matches the baseline, which already reports E0202 when `get_opt()` is bound directly.
- Gate coverage: impact_scan only scans in-repo corpus files, and none of the new acceptances or rejections above had corpus coverage before the rework, so 0 out-of-prediction changes only shows that existing corpus results did not change.
- D300 (tuple-component closure call `t.p0()` wrongly reports E0339) is outside this task's scope and remains open.
