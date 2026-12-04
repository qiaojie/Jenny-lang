# 验收报告：T-20261202-spec-archive-v02（归档只读守卫精准化、冻结 v0.2 规范底稿、归档 20 份提案、历史链接改指归档）

- **验收方**：`claude-acceptance`（独立验收，手动单）
- **日期**：2026-12-05
- **验收对象**：分支 `T-20261202-spec-archive-v02`，待验提交 `378a0dec`（相对起点 `develop` `3f0f8bbc` 共 4 笔：`2f519d1f` 工具与守卫、`995b213a` `docs(archive)`、`9b4ac467` 日志与汇总、`378a0dec` preflight 实测补记；改动 394 个文件）
- **交接单**：[`docs/handoff/T-20261202-spec-archive-v02.md`](../handoff/T-20261202-spec-archive-v02.md)；任务日志：[`docs/log/tasks/T-20261202-spec-archive-v02.md`](../log/tasks/T-20261202-spec-archive-v02.md)
- **用户裁定（2026-12-05，验收中提请）**：① preflight 第 7 项 FAIL 按**本单一次性例外**放行，守卫不动，另立小工具单在 `Spec-Clean-Cutover` 前让第 7 项忽略“只改链接路径”的差异；② 归档底稿 `specs/` 内部 262 处指向归档外的失效相对链接**接受原样**（与 `v2.0/` 体例一致）。
- **结论**：**已验收**（`PASS_WITH_NOTES`）。守卫规则、底稿快照、提案归档和改链都按交接单与用户拍板的 `SC-Q1`～`SC-Q3` 落地，全部门禁复测通过；第 7 项按用户裁定作一次性例外。另有 4 条需留意事项（见 §8），都不阻塞合入。

## 1. 门禁实测（导出副本 / 临时克隆，提交 `378a0dec`）

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| 全量回归 | `node tools/regress.ts --full --with-cli`（导出副本） | **46 / 46 通过** + `E16x` ✅（3115 条 × 6 遍差异 0），总耗时 1320.9 秒；`E24` 健全性缺陷 0 / 0、审计缺陷 0 |
| 覆盖校验 | `node tools/regress.ts --catalog` | 出处 314 个 ID，清单 314 个 ID，一致 |
| 四个真值源检查 | `node src/jenny.ts {grammar,diag,attr,builtin}-check` | 均退出码 0（144 码 / 11 属性 / 57 类 564 方法） |
| `spec_audit` | `node tools/spec_audit.ts` | 退出码 0；输出与基准 `3f0f8bbc` 逐字相同 |
| `docs_audit --all` | 本单与基准导出副本各跑一次 | 均退出码 0；核心文档失效链接 0 |
| 归档外新增失效链接 | 验收线自写全仓扫描（文件 + 解析后目标），本单 vs 基准 | **0 处新增**；另有 12 处基准即失效的链接随提案迁入归档（迁入后逐条对照，全部是基准既有，无新增） |
| preflight | `node tools/preflight.ts --task T-20261202-spec-archive-v02 --base develop`（临时克隆） | 退出码 1：第 1～6、8 项 PASS（第 6 项 `impact_scan` 167.0 秒，预测外变化 0），第 9 项 SKIP（未触及 `formal/`），**第 7 项 FAIL**（11 条，见 §5，按用户裁定例外） |
| `patch_census` | `python3 docs/tests/patch_census.py <本单>/compiler <基准>/compiler` | 合计 `S=78 F=28 T=9 R=264 W=128 K=45 G=11`，与基准相同（本单 `compiler/src/`、`library/`、语料零改动），增减全 0 |
| `tools` 单测 | 逐文件跑 `tools/tests/*_test.ts`（临时克隆） | 9 / 10 文件通过：`preflight_hooks_tickets` 196 / 0、`orchestrator_v1` 299 / 0、`orchestrator_v1_1` 236 / 0、`formal_check` 126 / 0、`context_packer` 64 / 0、`orch_std_2b_loop` 77 / 0、`orchestrator_std_factory` 13 / 0、`ledger_seq` 14 / 0、`tickets_parse` 17 / 0；**`orch_std_1_schema` 45 过 / 2 败**，基准 `3f0f8bbc` 上同样 45 / 2（见 §8 第 1 条） |
| 新种子 fuzz | — | **未跑**：本单不改检查器与 `jrt`（`compiler/src/` 零改动），按验收 SOP §2.3 第 4 条不要求；`regress` 内置 `E24` 差分模糊已过 |
| 形式化门禁 | — | 未触发（改动不涉及 `formal/` 触发路径；`formal/docs/` 只改链接） |

**实施方自报数字核对**：日志所报 `regress` 46 / 46、四个 `*-check` 与 `spec_audit` 退出码 0、preflight 第 7 项 11 条、`orch_std_1_schema` 基准既有 2 败、改链 **1358 处 / 214 个文件**（验收线按“旧目标解析到 `docs/design/specs/{README.md,core,surface,next}`、新目标是归档同名路径、锚点不变”逐条分类复数：修改文件 197 个 870 处 + 迁入提案 17 个 488 处，合计 1358 / 214）、底稿 blob 一致、`v2.0/` 零改动，全部复现一致。日志写 `formal_check` 有 3 项 SKIP，本机复跑 126 / 0 无 SKIP，属环境差异，不影响结论。

## 2. 交接单验收要点逐项核对

| 要点 | 实测 | 结论 |
| :--- | :--- | :--- |
| `git diff 3f0f8bbc..378a0dec -- docs/design/archive/v2.0/` 严格为空 | 空 | ✅ |
| 本单提交后改 `v0.2-working-specs/` 任一文件被 `pre-commit` 与 `preflight` 硬拦截 | 真提交探针 H01、H03～H05、H14、H15、H18 全部被 `pre-commit` 拒；`preflight` 第 3 项由单测第 14 组经 CLI 锁定，撤回变异 M1 / M4 精准变红 | ✅ |
| 历史目录改指 `archive/v0.2-working-specs/specs/`，锚点原样 | 1358 处逐条核对：目标同名、`#锚点` 零改动；`node tools/spec_archive_relink.ts` 在提交态重跑“将改写 0 处” | ✅ |
| 活入口仍指向现行 `docs/design/specs/` | `AGENTS.md`、`MEMORY.md`、`ROADMAP.md`、`docs/rules/**`、现行卷、`runtime/`、`regression_catalog.md`、`35_k0_axiom_examples.md`、`defect_ledger.md`、`formal/{README.md,tla/README.md}`：指向规范卷的链接**零改写**；它们的改动只有指向 20 份已归档提案的链接（交接单要求随迁移改写）和 `AGENTS.md` 铁律 11、归档 SOP §6 两处正文 | ✅ |
| 底稿快照 | `specs/` 下总索引 + 20 份分卷（`core` 6、`surface` 3、`next` 11）与 `3f0f8bbc` 逐文件 blob 哈希全部相同 | ✅ |
| 20 份提案迁入 | 20 份全部在 `proposals/`；与原文相比只改链接目标、`docs_links --move` 顺带改写的纯文本路径，以及 `P-03`、`P-05`、`P-31`、`P-37` 卷首各加 1 行归档状态 | ✅ |
| `P-03` / `P-05` 尾项剥离 | `try_reserve` 一族记入总计划 §5 `v0.3` 行；`WCStr` / `WCString` 记入 `P-02` 卷首“承接范围补记” | ✅ |
| 提案总索引 | 活跃 18 份 + §5“已归档提案（20 份）” | ✅ |
| 不改编译器、内建蓝图、语料 | `compiler/src/`、`library/`、`compiler/tests/`、`benchmarks/` diff 为空 | ✅ |

## 3. 修法性质独立判定

| 改动 | 实施方说法 | 验收判定 | 依据 |
| :--- | :--- | :-: | :--- |
| 归档只读守卫 `archiveViolations`（`tools/preflight.ts`），`pre-commit`、`commit-msg`、preflight 第 3 项共用 | 单一入口 | **根本** | 规则唯一定义处是 `archiveViolations`，三个入口只是取数据方式不同（暂存区 / 终态净 diff + 逐提交）；规则文本在 [归档 SOP](../rules/archive_sop.md) §6。编排器收单仍用 `findForbiddenPaths` 一律禁归档目录，是有意保留的更严口径，两处 `!f.startsWith(DESIGN_ARCHIVE_DIR)` 过滤只是把归档目录交给新守卫，不是平行规则 |
| `commit-msg` 归档检查放在 `JENNY_HUMAN_COMMIT` 旁路之前 | 人工提交同样适用 | **根本** | 符合 `SC-Q1 = A`“永久严禁”；撤回变异 M3 精准变红 |
| `docs_links.ts --move --into-archive` | 新功能 | **根本** | 只认 HEAD 里不存在的子目录，已入库归档文件零修改；边界探针 L01～L07 全部按预期 |
| `tools/spec_archive_relink.ts` | 一次性确定性改链脚本 | **一次性迁移工具（非补丁）** | 内含 1 项硬编码 `SUPERSEDED_HANDOFFS`，只服务本次迁移，不进门禁；重跑幂等（0 处） |
| preflight 第 7 项按用户裁定一次性例外 | 待裁定 | **临时处置（已登记后续）** | 守卫代码未改；后续工具单已记入 [`todo.md`](../plan/todo.md)，须在 `Spec-Clean-Cutover` 前完成 |

未见新增 `TEMP(...)` 标记（preflight 第 4 项 PASS）。

## 4. 留出探针（环境与边界盲测，真实入口）

在 `git clone --shared -b T-20261202-spec-archive-v02` 临时克隆里设 `core.hooksPath=tools/githooks`，每条探针从 `378a0dec` 起做一次真实 `git commit`；测完已删除。

### 4.1 钩子（H01～H18，18 / 18 符合预期）

| 编号 | 场景 | 期望 | 实测 |
| :--- | :--- | :-: | :--- |
| H01 | `docs(archive)` 主题改 `v0.2-working-specs/specs/core/01_types.md` | 拒 | `pre-commit` 拒（永久只读） |
| H02 | 普通提交改 `v2.0/README.md` | 拒 | `pre-commit` 拒 |
| H03 | `docs(archive)` 删归档提案 | 拒 | `pre-commit` 拒 |
| H04 | `docs(archive)` 把归档 README `git mv` 到归档外 | 拒 | `pre-commit` 拒 |
| H05 | `docs(archive)` 向已入库的 `v0.2-working-specs/` 追加文件 | 拒 | `pre-commit` 拒（子目录已入库） |
| H06 | `docs(archive)` 向新子目录 `v0.3-x/` 新增 | 放行 | 放行 |
| H07 | 普通主题向新子目录新增 | 拒 | `commit-msg` 拒 |
| H08 | `JENNY_HUMAN_COMMIT=1` + 普通主题向新子目录新增 | 拒 | `commit-msg` 拒 |
| H09 | `docs(archive)` 文件直接放 `archive/` 根 | 拒 | `pre-commit` 拒 |
| H10 | `docs(archive)` 新子目录名 `v0.2`（已入库子目录名的前缀） | 放行 | 放行（`ls-tree` 按路径分量匹配，不误判为已入库） |
| H11 | `docs(archive)` 新子目录名 `v2`（`v2.0` 的前缀） | 放行 | 放行 |
| H12 | 主题 `docs(archive):探针`（冒号后无空格） | 拒 | `commit-msg` 拒 |
| H13 | 主题普通、正文含 `docs(archive):` | 拒 | `commit-msg` 拒 |
| H14 | 只改文件模式（`chmod +x` 归档 README） | 拒 | `pre-commit` 拒 |
| H15 | 归档内改名：`v0.2-working-specs/README.md` → 新子目录 | 拒 | `pre-commit` 拒（源文件按删除计） |
| H16 | 先 `docs(archive)` 建新子目录，再 `--amend` 往里追加 | 拒 | `pre-commit` 拒（与 SOP“撤销重做、不叠加”一致） |
| H17 | 普通提交改归档外文件（不误伤） | 放行 | 放行 |
| H18 | 把归档文件换成软链接（类型变化） | 拒 | `pre-commit` 拒 |

### 4.2 `docs_links.ts` 与改链脚本（L01～L08）

| 编号 | 场景 | 期望 | 实测 |
| :--- | :--- | :-: | :--- |
| L01 | `--into-archive` 迁入已入库的 `v0.2-working-specs/` | 退出码 2，工作树不动 | 符合 |
| L02 | `--into-archive` 迁入 `v2.0/` | 同上 | 符合 |
| L03 | 不带 `--into-archive` 迁入归档新子目录 | 同上 | 符合 |
| L04 | 源文件在归档内 | 同上 | 符合 |
| L05 | 目标直接在 `archive/` 根 | 同上 | 符合 |
| L06 | 迁入前缀同名新子目录 `archive/v0.2/` | 退出码 0，已入库归档文件零修改 | 符合（改动 41 个路径，归档已入库文件 0 个） |
| L07 | 参数顺序颠倒（`--into-archive` 放第 3 位） | 退出码 2 | 符合 |
| L08 | 提交态重跑 `node tools/spec_archive_relink.ts` | 0 处 | “将改写 0 处链接，0 个文件” |

## 5. preflight 第 7 项（用户裁定：本单一次性例外）

11 条：`builtin_gaps.md` `BG1`～`BG6`，`compiler.md` `D61`、`D77`、`D170`，`compiler_archive.md` `D125`、`D221`。验收线把本单与基准的全部台账文件各自做“链接目标归一”（`](…)` 一律替换为同一占位）后逐字比对，**全部相同**：状态列只改了指向已归档提案（`P-26`、`P-32`、`P-33`、`P-37`）的链接路径，文字与锚点零改动。冲突来源是交接单“全仓指向这 20 份提案的链接自动修复到归档路径”与第 7 项“状态列只追加”两条要求相撞，不是实施方越界。按用户 2026-12-05 裁定作本单一次性例外，守卫不改；后续工具单已记入 `todo.md`。

## 6. 撤回变异（临时克隆内改 `tools/preflight.ts`，跑 `JENNY_PHT_ONLY=14`，每刀测完还原）

| 刀 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| M1 | 去掉“非新增一律拒”（已入库文件可改、删、移出） | 退出码 1，10 条断言变红（preflight 改 / 删 / 移出 × 2 主题、分支内入库后又改、钩子改 / 删 / 移出） |
| M2 | 去掉主题检查（普通提交也能向新子目录新增） | 退出码 1，4 条变红（preflight 新增 / 迁入、钩子普通提交、钩子人工提交） |
| M3 | 把 `JENNY_HUMAN_COMMIT` 旁路挪回归档检查之前 | 退出码 1，1 条变红（钩子：人工提交普通主题新增 → 仍拒） |
| M4 | 去掉 preflight 逐提交扫描 | 退出码 1，3 条变红（preflight 普通提交新增 / 迁入、分支内入库后又改） |

四刀全部精准变红，变红用例与被撤回逻辑一一对应，没有漏测。

## 7. 与交接单的出入（实施方列 6 项）

| # | 出入 | 验收意见 |
| :-: | :--- | :--- |
| 1 | `npm --prefix tools test` 没有全绿 | 认可：失败的 `orch_std_1_schema` 2 条在基准上同样失败，与本单无关（§8 第 1 条） |
| 2 | 快照、迁入、改链合成一笔 `docs(archive)` | 认可：守卫只放行尚不存在的子目录，分笔会被自己拦下；已写进归档 SOP §6 |
| 3 | 底稿分卷 20 份，交接单写 18 | 认可：交接单笔误，按实际卷数复制 |
| 4 | 快照内部 262 处相对链接失效 | 验收线复数 262 处一致；用户裁定接受原样 |
| 5 | `try_reserve` 记在总计划 §5 `v0.3` 行 | 认可：基准总计划已没有“阶段 4 清单”节 |
| 6 | `T-20261123-s2-3-1b-arena-brand-rules.md` 按已闭环处理 | 认可：该单已被无品牌清理单取代 |

## 需留意事项（告知）

1. **基线既有 `tools` 单测失败（不阻塞，待领号登记）**：`tools/tests/orch_std_1_schema_test.ts` 在本单与基准 `3f0f8bbc` 上都是 45 过 / 2 败。用例假设 `docs/ledger/ai_friction.md` 里没有 AF 条目，2026-12-02 登记 `AF1` 后用例过时。根因与本单无关。手动单没有主控代领号，验收线未经 `ledger_seq` 推送领号，已记入 `todo.md` 待领号登记。
2. **“已闭环交接单”口径偏宽**：`spec_archive_relink.ts` 把有“完成情况汇总”节的交接单都当作已闭环，其中有几张仍是“自检通过，待独立验收 / 复审”（如 `T-20261128-ai-coding-skill-v1`、`T-20261122-p04-v4-revision`、`T-20261111-s2-1c-t7/t8`），它们的规范链接也改指了归档底稿。目前底稿与现行卷逐字相同，不影响阅读；这些单再开工时，必读链接应改回现行规范。
3. **`docs_links --move` 会改写纯文本路径**：迁入提案时，历史日志里的纯文本路径也被改写，包括 `git show HEAD:docs/design/specs/proposal/…` 这类命令记录（如 `T-20261123-p35-v2-revision.md`、`T-20261124-p35-v3-revision.md`）。改写后的命令对当时的提交不能照抄复现。这是 `docs_links --move` 原有行为，非本单引入；以后迁移若要保留历史命令原文，需给工具加选项。
4. **未列入改链范围的位置待 `Spec-Clean-Cutover` 前裁定**：实施方汇总列出约 320 处仍指向现行规范卷的链接（`docs/design/specs/tests/independent/` 202 处、`00_syntax_dry_run.md` / `tests/archive/` / `axiom_r1/` 22 处、`docs/design/memory/` 39 处、`docs/ledger/` 17 处等）。现在都有效，删除旧目录时会失效，已记入 `todo.md` 第 4 单备注。其中 `docs/ledger/` 的 17 处改链又会撞上第 7 项，须等后续工具单先落地。

## 流程摩擦

1. **交接单要求与 preflight 第 7 项冲突**：“随迁移改写全仓链接”与“台账状态列只追加”无法同时满足，只能靠用户裁定例外。`Spec-Clean-Cutover` 要改台账里的规范链接，会再撞一次。建议按用户裁定先做小工具单，让第 7 项对“只改链接路径”的差异放行。
2. **手动单没有领号通道**：验收发现的基线既有问题要登记台账，但手动单没有主控代领号，验收线自己领号需要推送 `origin/meta/ledger-seq`，与“推送须用户要求”冲突。本次先记入 `todo.md`。建议在 SOP 写明手动单的领号方式。
3. **`npm --prefix tools test` 输出过长**：全套约 15 分钟、输出超过 100 KB；在会截断输出的环境里，汇总行会丢在中段。建议脚本末尾打印逐文件“通过 / 失败”汇总表。
