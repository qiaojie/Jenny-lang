# T-20261205-spec-clean-4-registries-candidates 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-4-registries-candidates.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-rewrite
- 工作分支：orch/T-20261205-spec-clean-4-registries-candidates；最新提交：70af9f42
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 59m3s（Agent 34m38s + 测试 24m25s）；消耗：agy 525.9k · claude 7.24M ($3.92)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 11:41:58 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 11:42:00 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 11:42:01 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-4-registries-candidates 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 11:46:11 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md |
| 2026-12-05 11:53:17 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-05 12:16:07 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c46a074a |
| 2026-12-05 12:26:11 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-4-registries-candidates |
| 2026-12-05 12:48:34 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（7220c48a，未推送） |

## 主控实测

- 预检分步耗时：preflight 2m4s · regress 7m53s · regress --catalog 0s；合计 9m58s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 12m35s · regress --catalog 0s · 导出基准树 1s · impact_scan 1m50s；合计 14m27s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 08bc6cd4 上的实测；E16x 本次实跑通过）
- impact_scan：可比 8112 个，预测外 0 处

## 任务告知与需留意事项

- 按决策 Q1=A，R17 四对自动回填标记内当前保留未改动 `library/builtin/*.jni` 生成的 805 处旧卷 `spec` 引用（标记外 D1=0、D3=D3f=D5=0 且 `backfillNext10Doc` 字节级一致），留第 4 单 `Spec-Clean-Cutover` 按 SC0-Q7=A 统一刷新；R14 同步更新了 §1.5 说明列（3 处）与附录 A 注释（14 处）的旧卷引用为新短代号（语法逻辑零变化）。
- `ebnf_sync.ts` 使用无行首锚定的 `indexOf("### 1.2")` / `indexOf("### 1.5")` / `indexOf("## 附录 A")` 定位机读小节，R14 卷首引文已避免书写带 `#` 的字面标题前缀，后续维护需保持该约定以防抢占匹配。
- R17 四对自动回填标记内保留 805 条旧卷 spec 引用（标记外 D1=0），按用户 Q1=A 留给 Spec-Clean-Cutover 刷新 library/builtin/*.jni 后清零。
- 任务日志自报 R14「3 处 note / 14 处注释」不准：实测优先级 note 有 7 级不同（0 起下标 [1,2,3,6,8,9,11]），产生式注释有 46 条不同，都是体例卡要求的补丁标签清理与引用修正，语法与 deferredAnnotated 零变化；切流单跑 grammar-sync 时 jenny_grammar.spec.ts 应出现 7 条 note 变化（已在临时副本预演）。
- R14 ScalarType 注释写 i128/u128/f16「受 E0109 门禁」，编译器实测并不拦截（零诊断通过），对应已登记、已拍板、尚未落地的 D161，非本单引入，未重复登记。
- R14 仍有少量过时 deferred 注释（如 BaseType「栈借用 dyn / mut dyn：deferred」，实测 dyn 已放开），与 §1.2 正文不一致，建议 D162 落地时改以 R14 为对象。
- C02 把待拍板项中的 `raw T?` 改写为 `raw? T`，与 P-27 拼写口径及 P-02 用法一致，原意（可空裸指针）不变，仍属 🔬 待拍板。
- C01 §5.1 只保留并发扩展行，同步 Send/Sync 基例（旧表第 1–6、8、9、11、12 行）指向尚未落盘的 R06 §6.1，须由 Spec-Clean-2 完整承接。
- R15/R16 中指向 R01–R13 的二级节号（如 R11 §4.2、R12 §5.3）目前无法验真，要等后续三单落盘后由全仓 D1 校验兜底。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁止改动 `library/builtin/*.jni` 与 `compiler/tools/spec_audit.ts` 且 R17 标记内表格须与 `backfillNext10Doc` 字节级一致）互相冲突，实测当前蓝图回填的 805 处旧卷引用在单文件模式下必报 D1 导致退出码 1，已保持工作区干净并提请 NEED_HUMAN 裁定口径。
- 【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁改 `library/builtin/*.jni` 与 `compiler/` 且 R17 须与 `backfillNext10Doc` 字节级一致）存在口径互斥，经提请 NEED_HUMAN 由用户拍板 Q1=A 明确并存期验真口径后完成。
