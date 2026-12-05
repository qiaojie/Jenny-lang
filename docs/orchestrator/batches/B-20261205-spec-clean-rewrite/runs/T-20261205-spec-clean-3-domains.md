# T-20261205-spec-clean-3-domains 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-3-domains.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-rewrite
- 工作分支：orch/T-20261205-spec-clean-3-domains；最新提交：4ec6511e
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h0m（Agent 33m25s + 测试 26m41s）；消耗：agy 508.0k · claude 7.14M ($3.47)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 11:41:58 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 15:41:20 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 15:41:21 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-3-domains 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 16:07:25 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 217dbdd0 |
| 2026-12-05 16:16:47 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-3-domains |
| 2026-12-05 16:41:49 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（a9aa7302，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m52s · regress 7m23s · regress --catalog 0s；合计 9m15s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 15m4s · regress --catalog 0s · 导出基准树 1s · impact_scan 2m19s；合计 17m26s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 22a30ba0 上的实测；E16x 本次实跑通过）
- impact_scan：可比 8131 个，预测外 0 处

## 任务告知与需留意事项

- R12 §1.2 第 8 条与 §1.3 表已同步对齐 2026-11-27 已拍板落地的 gc(weak) T C15 规范化 Eq 口径（与 R13 §5.1、R03 §1.2、R17 一致），消除源卷 next/05 L108/L118 滞后旧句。
- R13 §3.2 剥离已废止的 BumpArena 删除线后将五类有效复合根顺排为 1–5 且保持“句柄表”为第 5 类，与已合入的 R06/R07/R12 跨章编号引用完全一致。
- 全套 17 章收拢复核中 R01–R16 共 16 章零债全绿，R17 按同批决策 Q1=A 保留标记内 805 条源自未改动 library/builtin/*.jni 的旧卷引用（标记外 D1=0、D2=D3=D3f=D5=0），留第 4 单 Spec-Clean-Cutover 按 SC0-Q7=A 统一刷新。
- R12 §1.2 第 8 条和 §1.3 表已把 gc(weak) T 的 Eq 同步为已拍板的现行口径（2026-11-27 Q5、R03、R17、编译器实测都一致）；旧卷 next/05 里那两处陈旧句保持不动，随第 4 单删除旧目录一起消失。
- 门禁覆盖面提醒：当前 spec_audit 的 D1 不识别 Rxx §y / Cxx §y 写法，撤回变异证实删掉被引用的新章标题时门禁不报；第 4 单做完 D1 适配之前，跨章引用完整性要靠本单探针 xref_check.mjs 检查。
- R17 仍有 805 条 D1，全部在自动回填标记内，属于已拍板的 Q1=A 并存期边界；17 章全部零债要等第 4 单刷新 library/builtin/*.jni 之后才能达成。
- R13 §10 第 2.2 步省掉了源卷“不含 gc 的字段类型的钩子照常访问 @tls”一句，含义已被上下文覆盖、不改义，没有退回返工，建议以后改到该节时顺手补回。
- 按交接单口径没有改台账：G-55 仍为开放，留第 4 单 Spec-Clean-Cutover 关闭时引用本报告；本单没有新登记的台账条目。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】交接单 §4.1 要求对全 17 章批量跑 --check-file --zero-debt，但未豁免同批第 1 单用户已拍板 Q1=A 的 R17（其 4 对自动回填标记内留有 805 条待第 4 单刷新 .jni 的旧卷引用）；本单对 R01–R16 逐章实跑 --zero-debt 全部 0 退出，对 R17 按 Q1=A 以 --check-file --json 复核确认 D2=D3=D3f=D5=0 且标记外 D1=0。
- 【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明 preflight --base origin/develop，而本批前序单均按授权合入本地 develop（1899a697）未推送远端（origin/develop 仍停在 20575544）；本单按提示词口径使用 --base develop 运行 preflight 并全部通过。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求在交接单点名的台账条目末尾追加“已验收”，但交接单明写“本单不修改台账、G-55 留第 4 单统一关闭”，两处口径冲突；按 SOP §6.1“更具体条文优先”执行交接单口径，没有追加 G-55 状态轨迹。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 五维留出探针和 §4 撤回变异是按检查器改动写的，对纯规范誊写任务没有给出映射口径；我自行映射为集合差、示例逐块 diff、引用存在性、跨卷口径、编译器行为五类，变异对象改成新章文本。
