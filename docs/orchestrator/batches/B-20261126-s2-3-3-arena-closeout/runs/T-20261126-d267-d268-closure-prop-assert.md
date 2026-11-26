# T-20261126-d267-d268-closure-prop-assert 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261126-s2-3-3-arena-closeout
- 工作分支：orch/T-20261126-d267-d268-closure-prop-assert；最新提交：07d9a55c
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h17m（Agent 55m17s + 测试 21m56s）；消耗：agy 1.24M · claude 7.82M ($4.21)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-26 02:09:05 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-26 02:09:08 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-26 02:09:08 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261126-d267-d268-closure-prop-assert 与独立 worktree，本单不需要第 0 步 |
| 2026-11-26 02:17:39 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md |
| 2026-11-26 02:18:50 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；好的 |
| 2026-11-26 02:35:23 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 9c9c4464 |
| 2026-11-26 02:38:13 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-d267-d268-closure-prop-assert |
| 2026-11-26 02:41:21 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断） |
| 2026-11-26 02:44:40 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md |
| 2026-11-26 11:47:53 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；好的 |
| 2026-11-26 11:53:45 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 203bff8d |
| 2026-11-26 11:56:33 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-d267-d268-closure-prop-assert |
| 2026-11-26 12:07:04 +09:00 | ACCEPTING | BLOCKED_HUMAN | 复核轮健全性缺陷熔断；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md |
| 2026-11-26 12:17:23 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q3：选 A，续跑（→ IMPLEMENTING）；继续 |
| 2026-11-26 12:28:46 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 78be3108 |
| 2026-11-26 12:31:34 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-d267-d268-closure-prop-assert |
| 2026-11-26 12:37:10 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-26 12:41:29 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261126-d267-d268-closure-prop-assert |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full：41/41
- patch_census：| 合计 | 51 | 21 | 6 | 301 | 106 | 38 | 9 |
- impact_scan：可比 4876 个，预测外 0 处
- fuzz：种子 775151002，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 41/41

## 任务告知与需留意事项

- 按用户决策 Q1 选 A 新登记台账 D269：.jn 中未声明用户 assert 时暂保留裸 assert(c) 的驱动测试兼容（覆盖现有 272 个 .jn 测试文件与 5 套 TS 测试/工具），待后续测试迁移时按 surface/02 §2 收紧。
- 顺手根治两处同源小问题：resolve/stamp_package.ts 的 stampInputs 补齐同物理文件 .jni 围栏配对以支持测试区遮蔽写键；decl_check/call_sig.ts 与 check.ts 同步切到唯一中立判定 isBuiltinAssertCall，消除了局部非函数 val assert 或未装载外部导入误套内建签名的边缘漏洞。
- D267 正交扫描顺带闭合了 -> void 块体闭包块尾丢弃 *p 漏报 W0305 的同源缺陷，已新增 W0305-N3 锁定。
- 按用户决策 Q2 选 A 新登记并随本返工修复台账 D270：fuzz.ts 过滤条件补全为按模块茎去重 > 1（筛除 9 个含异茎纯 .jni 兄弟模块的同包目录种子，保留全部同茎 .jni+.jn 配对种子），种子池从 1969 调整为 1960；内存多模块包装载长期扩展未排期。
- R1 根本修复（22813fef）：resolve/stamp_package.ts stampInputs 改为单向配对，验收探针 a5e / a5c 均已 check 0 错、run case.jni 1/1 pass，a5 / a5f 公开遮蔽保持生效，撤回变异 M5 在 exec_tests.ts 用例 #94 转红。
- R2 测试锁（22813fef）：新增 E0345-P94.jn 覆盖 import extpkg.m.{assert} 的 assert(1) 与 assert(1, 2)，撤回变异 M6 在 spec_corpus --strict --code E0345 转红。
- 按复核验收报告告知 #4，顺手将 docs/ledger/compiler.md 卷首连号上限由 D270 更新为 D271（对齐验收线新增的 D271 条目）；D271 为基线既有，不在本单范围内，保持开放。
- D271 is still open (on the baseline, outside this task): `check` / `run` with a `.jn` entry point skip checking the paired `.jni` test region, so type errors there reach jrt.
- D269 is still open: bare `assert(c)` in `.jn` files is still accepted as the builtin, which temporarily conflicts with surface/02 §2 ('this name does not exist in `.jn`'); it will be tightened when tests are migrated.
- D270 removes 9 directory seeds with stem-different, `.jni`-only sibling modules from the fuzz seed pool; in-memory multi-module package loading is not scheduled.
- Behavior note: a member-imported `assert` in a `jenny_decl` region now yields to the user function in the test region (probe d4; the baseline wrongly ran the builtin), as the new surface/02 §2 rule requires.
- Reverting check.ts:1179 by itself is an equivalent mutation (the builtin signature comes only from the single predicate in call_sig.ts); this is documented and is not a missing lock.

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 第 2 条要求仅在测试区识别内建 assert，与同单完成标准 #4（regress 全绿）及 #5（impact_scan 新增拒绝 0）直接冲突——实测仓库现有 267 个 spec_corpus .jn、5 个 sema/fixtures .jn 及 5 套 TS 测试/工具在普通 .jn 函数内调用裸 assert(c)；因不能悄悄缩小方案，按编排规则以 NEED_HUMAN 停单请用户裁定。
- 【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 第 2 条要求仅在测试区识别内建 assert，与同单完成标准 #4（regress 全绿）及 #5（impact_scan 新增拒绝 0）冲突（仓库现有 272 个 .jn 测试文件与 5 套 TS 测试/工具在普通 .jn 函数内调用裸 assert）；经 NEED_HUMAN 呈报后按用户决策 Q1 选 A 落地并登记 D269。
- 【流程摩擦·claude-acceptance·独立复核】Ledger write-back whitelist (append overview row / detail card / status-trail item only) does not allow editing the ledger header's 'currently D up to Dxxx' number; after registering D271 that line could not be synced, so it was recorded as a notice item for the merger to update.
