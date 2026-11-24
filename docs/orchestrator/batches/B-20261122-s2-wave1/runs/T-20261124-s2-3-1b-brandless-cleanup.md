# T-20261124-s2-3-1b-brandless-cleanup 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261122-s2-wave1
- 工作分支：orch/T-20261124-s2-3-1b-brandless-cleanup；最新提交：dd2f734a
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 3 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h25m（Agent 1h44m + 测试 40m54s）；消耗：agy 1.82M · claude 19.51M ($9.26)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-24 18:32:09 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-24 18:32:10 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261124-s2-3-1b-brandless-cleanup 与独立 worktree，先做第 0 步 |
| 2026-11-24 18:45:32 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 4d3377b5 并推送 |
| 2026-11-24 18:48:51 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-24 19:39:17 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 fc1b0917 |
| 2026-11-24 19:44:29 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261124-s2-3-1b-brandless-cleanup |
| 2026-11-24 20:01:16 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-24 20:12:08 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 78b7294f |
| 2026-11-24 20:17:17 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261124-s2-3-1b-brandless-cleanup |
| 2026-11-24 20:22:50 +09:00 | ACCEPTING | BLOCKED_HUMAN | 健全性缺陷熔断；决策单 docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1b-brandless-cleanup_Q1.md |
| 2026-11-24 20:26:25 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；决策单中没有看到根因，先查一下 |
| 2026-11-24 20:30:29 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1b-brandless-cleanup_Q2.md |
| 2026-11-24 20:31:38 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；好的 |
| 2026-11-24 20:40:09 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c96dc6eb |
| 2026-11-24 20:46:07 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261124-s2-3-1b-brandless-cleanup |
| 2026-11-24 20:54:59 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-24 21:03:09 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261124-s2-3-1b-brandless-cleanup |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致
- regress --full：40/40
- patch_census：| 合计 | 51 | 22 | 6 | 270 | 104（-1） | 35 | 9 |
- impact_scan：可比 4474 个，预测外 0 处
- fuzz：种子 20280018，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 40/40

## 预期外情况

- 【流程摩擦·agy-code·第 0 步：写设计卡】实施 SOP §5 / 交接单完成标准：SOP 规定实施方 G4 跑全量 regress 加 --catalog 且交接单不得把实施方门禁提升到 --full，但本单交接单 L142 要求完成标准为 regress --full 全绿（本单未触及交叉校验/状态复位例外）；已在任务日志登记，留待第 0 步复核明确实施期门禁口径。
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 L67 / next/08 诊断码清单：交接单点名清理 E0301、E0304、E0329（删“或为形参补品牌”）、E0331、E0340、E0216，实查发现 E0301/E0322/E0329 在 next/08 正文原无品牌措辞（“或为形参补品牌”在 next/04），而 E0325、E0345、W0306 在 next/08 确含品牌措辞未点名；已按实查结果在设计卡触点清单补齐。
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 L117 先红用例路径：交接单要求实测 n08、n09，但对应探针目录里 n08/n09 并非独立 .jn 文件而是内联在 run_probes.mjs 中；已通过运行该脚本完成实测并记录现状。
- 【流程摩擦·agy-code·第 0 步：写设计卡】环境工具：系统未安装 rg（ripgrep 报 command not found）；已改用 git grep 与 Node 脚本完成全仓精确扫描。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】只读核对要求用 Grep 工具检索代码，但 Grep 对超长的规范表格行（next/09 第 27 行、P-35 §6 等）只显示『Omitted long matching line』，看不到上下文；我改用允许的单条 node -e 命令只读截取那一行的片段来核对，没有写任何文件。
- 【流程摩擦·agy-code·编码与自检】交接单完成标准写“regress --full 全绿”与实施 SOP §5 G4 要求实施期跑 regress 加 --catalog 冲突；第 0 步核对裁明本单未触发例外，按 SOP 执行 regress 与 --catalog，--full 留给验收线。
- 【流程摩擦·agy-code·编码与自检】交接单 L67 列出的 next/08 含品牌措辞诊断码与原文有出入（E0301/E0322/E0329 原无品牌措辞，而 E0325/E0345/W0306 确有但未点名）；已按实查结果全部清理。
- 【流程摩擦·agy-code·编码与自检】交接单 L117 提及的探针 n08/n09 不是独立 .jn 文件而是内联在 run_probes.mjs 中；已改跑 run_probes.mjs 验证前后翻转。
- 【流程摩擦·agy-code·编码与自检】环境未安装 rg（ripgrep）命令；全仓检索已改用 git grep 与 Node 脚本完成。
- 【流程摩擦·agy-code·编码与自检】git archive 导出副本不含 compiler/node_modules，直接跑 G4 会使 E19（tsc）与 E37（state_guard）因缺 typescript 失败；已将工作区 compiler/node_modules 只读软链入导出副本后重跑全量 regress 40/40 通过。
- 【流程摩擦·claude-acceptance·独立复核】Grep 工具 / 规范表格和台账行太长，只显示“Omitted long matching line” / 改用单条只读 node -e 截取片段核对。
- 【流程摩擦·claude-acceptance·独立复核】编排模式禁用 diff / 验收要逐文件比对待验副本和基线副本 / 改用单条 node -e 做逐文件、逐行集合比对（只读）。
- 【流程摩擦·claude-acceptance·独立复核】Bash 权限 / 一条带“; echo $?”的检查命令被拒 / 之后只用 node 开头的单条命令，探针和变异脚本放在报告探针目录里用 node 执行。
- 【流程摩擦·claude-acceptance·独立复核】jenny run CLI / 加 --all 时只驱动自由函数、不跑 .jni 的 jenny_test 段，帮助里没写清 / 第一次配对探针的结果读错了，已在 run_probes.mjs 里按有没有 .jni 分开跑。
- 【流程摩擦·agy-code·编码与自检】编排器生成 Q1 健全性红线决策单时未附 fuzz --show 变异体详情，导致项目负责人与实施方需重新执行 fuzz --seed 20280017 --show 5 才能看到具体变异并查明属 fuzz.ts 既有框架假阳性。
- 【流程摩擦·agy-code·编码与自检】交接单完成标准写“regress --full 全绿”与实施 SOP §5 G4 要求实施期跑 regress 加 --catalog 冲突；第 0 步核对裁明本单未触发例外，按 SOP 执行 regress 与 --catalog，--full 留给验收线（返工 2 按 Q2 拍板改动交叉校验工具 fuzz.ts 后已依 SOP 补跑 regress --full 40/40 + E16x 通过）。
- 【流程摩擦·agy-code·编码与自检】编排器生成 Q1 健全性红线决策单时未附 fuzz --show 变异体详情，导致项目负责人与实施方需重新执行 fuzz --seed 20280017 --show 5 才能查明系 fuzz.ts 既有框架假阳性（D253）。
- 主控 fuzz 种子 20280017 报出的 2 处类型缺陷已查明属 compiler/tools/fuzz.ts 未过滤同包多 .jn 目录种子的既有框架假阳性（origin/develop b51630c7 100% 复现，真实编译器均正确拒绝），已按 Q2 拍板登记 D253 并在本单修复验证。
- 【流程摩擦·claude-acceptance·独立复核】交接单范围 / 原范围不含 fuzz.ts 种子过滤，但决策 Q2 拍板让本单顺手修，交接单“本单要做”表没有更新 / 验收线以决策单 Q2 为依据复核，并把 D253 一并收尾。
- 【流程摩擦·claude-acceptance·独立复核】提示词的提案收尾格式 / 要求追加“已验收（报告 …）”，但 P-35 只落地了第 1 步前半 / 写成“已验收（第 1 步前半，报告 …）”，避免误读为整份提案已验收。
- 【流程摩擦·claude-acceptance·独立复核】提示词的台账收尾规则 / 要求给交接单点名的条目追加“已验收”，但点名的 T13 仍在用、要转交 1d 退役 / 未给 T13 追加，并在报告 §6 说明原因。
- 【流程摩擦·claude-acceptance·独立复核】命令形态限制 / 撤回 fuzz 过滤要对比两次 3000 轮 fuzz，不能用 shell 组合命令 / 写成 node 脚本，在 os.tmpdir() 复制副本后后台运行，跑完删除副本。
- 上一轮登记的基线既有缺陷 D250（显式类型实参实例化时 typeid 漏报 E0340）、D251（jrt 字符 \u{…} 转义取值错误）、D252（蓝图测试段和实现段 typeid 不一致）仍开放，本轮重跑探针结果不变。
- D253 的过滤让 fuzz 种子池从 1866 降到 1822，21 个同包多 .jn 目录退出差分模糊覆盖；让 checkerVerdict 支持内存多模块包装载的长期方案未排期。
- 本单范围由决策 Q2 扩大到交叉校验工具 compiler/tools/fuzz.ts，交接单“本单要做”表没有同步更新。
- P-35 状态行写的是“已验收（第 1 步前半）”，1d 和 S2.3-2 还没落地；T13 仍是在用的临时措施，本单没有给它追加“已验收”。
