# T-20261121-orchestrator-v1：半自动化异构 Agent 编排器 V1（单 2）——状态机、LocalRunner、plan_sync、Lark 通知与协作规范同步

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261121-orchestrator-v1.md)；设计 [编排系统设计 v2](../../design/tools/agent_orchestrator_design.md) §2.2～§2.3、§4～§6、附录 A.2 / A.3 / A.5
- **分支和起点：** `orchestrator-v1`（独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/orchestrator-v1`），起点 `develop` `8b985556`；交接单为该分支第一个提交 `3f3bd98a`
- **性质：** 纯工程编排工具与协作规范同步。没有改 `compiler/src/`、`library/`、语言规范卷、语料、生成物，也没有改任何 git 配置；**无需更新台账**（R15 台账不需要改，本单无缺陷登记、无临时措施）。修复项见下文“根本解决还是临时补丁”，没有补丁。

## 做了什么

零新增第三方依赖（Node 原生 API + 现有 python3 + git）。入口 `compiler/tools/orchestrator.ts`，子模块在 `compiler/tools/orchestrator/`：

| 模块 | 职责 |
| :-- | :-- |
| `types.ts` | `BatchSpec / TaskSpec` 与运行时校验（`auto_merge_develop` / `auto_push_develop` 必须显式 `false`，类型层与运行时双重锁死；依赖无环、ID 不重号、依赖须排在前面）；12 个任务状态（9 个流转态 + `MERGED` / `BLOCKED_HUMAN` / `ABORTED`）；`AgentReceipt` 与 `AGENT_RECEIPT_SCHEMA`、回执校验 `normalizeReceipt`；`WorkerRunner` 接口（V3 `SshRunner` 预留） |
| `store.ts` | `.orchestrator/state/<batch>.json` 写 `.tmp` 后 `renameSync` 原子落盘；排他锁（PID、时间、批次、分支）；批次清单读取与 `validate` 静态校验（含 plan.md 与 batch.json 任务双向一致、交接单存在）；**状态缓存缺失时从 git 与交接单重建**（已合入不重开）；单调 fuzz 种子分配器（本地缓存 + 工作分支 `fuzz_seeds.json` 双写，只改 `next_seed` 与 `allocations` 两处） |
| `runner_local.ts` | `LocalRunner`：开工前查锁与同任务分支（防重复开工）→ 从最新基准建 `orch/<TaskID>` 与独立 worktree；`agy -p … --mode auto --output-format json --json-schema <内联 JSON> [--model] [--conversation]`、`claude -p … --json-schema <内联 JSON> --allowedTools … --permission-mode dontAsk [--resume]`；输出信封解析（直接回执、`structured_output`、`result` 字符串或对象、session / conversation id）；超时终止子进程但**保留 worktree、日志与 sessionId**；日志脱敏；`pushWorkBranch` 分支名白名单 `/^orch\/T-\d{8}-[a-z0-9-]+$/`、显式 refspec、无 `--force` |
| `gates.ts` | 主控确定性门禁：PREFLIGHT（`preflight.ts --json` 区分退出码 0 / 1 / 2，再全量 regress + `--catalog`）；ACCEPTING 第一阶段事实（导出副本上 `regress --full`、`--catalog`、`patch_census`、`impact_scan` 与 `impact-predict` 比对、新种子 fuzz、`probes_script` 带 `GIT_DIR`）；MERGE_GATE（`orch/<TaskID>` 与最新基准预演 `--no-ff` 合并的临时副本上唯一一次 `--full --with-cli`，冲突或失败即熔断，用完即清，不碰真实 develop） |
| `plan_sync.ts` | 稳定锚点区块重写 `plan.md` §2～§6（§1 与锚点外保持原样）；外挂 `issues/`、`runs/`、`decisions/`；决策单 5 段渲染与解析 |
| `notifier_lark.ts` | 从协作规范 Agent 表 `lark-webhook` 列取地址，可选 `JENNY_LARK_SECRET` 签名；模板 A（🟠 / 🔴，5 段，由决策单渲染）与模板 B（🟢，4 行以内）；外发防线：剥离源码围栏与 unified diff，超长（> 2500 字）截断并附路径与行号；发送失败不抛出且脱敏 |
| `prompts.ts`、`redact.ts` | 各阶段提示词（事实块由主控注入）、日志与终端脱敏 |
| `state_machine.ts` | 9 态驱动、重试与熔断；纯函数 `applyDecision`（预留 V2 Lark WS 直接调用）；`decideTask / retryTask / abortTask / formatStatus` |
| `orchestrator.ts` | CLI：`validate / run / status / decide / retry / abort`（`--batch`、`--no-run`、`--cleanup`） |
| 配置与规范 | `.gitignore` 加 `.orchestrator/`；协作规范 §3 “检查”段改为说明仓库内钩子与 preflight，§6 末尾合入“编排模式”六条（设计附录 A.5） |
| 单测 | `compiler/tests/tools/orchestrator_v1_test.ts`，十组 Mock 单测，不并入 regress |

**用法：** `node compiler/tools/orchestrator.ts validate|run|status <batch-id>`；`decide|retry|abort <task-id> …`。启动前需要：批次目录 `docs/orchestrator/batches/<batch-id>/{plan.md,batch.json}` 与各任务交接单已合入基准（V1 要求先有交接单再启动）。

### 交接单没写清、本单自行定的口径（请验收线核对）

1. **严格串行按清单顺序：** 后一单要等前面所有任务都 `MERGED` 或 `ABORTED` 才启动（不只看 `depends_on`）；`depends_on` 另外要求依赖已进入基准。
2. **验收线在没有 `.git` 的导出副本里工作，产出由主控回写：** 只认 `docs/tests/` 下的文件与本单交接单；导出副本里其他路径上的改动一律忽略，记入问题清单与“预期外情况”（完成卡不再写“无预期外情况”）；与导出时提交内容相同的文件（如主控刚登记的 fuzz 种子）不算验收线产出。交接单里没有新的结论节时，由主控按回执补一节固定格式的结论（注明“由编排器按回执补写”），保证 `tickets.ts` 与编排器读到同一个状态。
3. **决策选项带动作：** `resume`（默认，回到暂停前的阶段并把用户说明注入下次实施提示词）、`hold`（只记录，保持暂停，可再决策）、`abort`（终止）。编排器自己生成的选项明确标注；Agent 回执里的选项，标签含“暂停”的视为 `hold`，其余视为 `resume`。
4. **红 / 橙卡按卡点类型分：** `REWORK_LIMIT / SOUNDNESS_REDLINE / RUNTIME_ERROR` → 🔴 熔断卡，其余 → 🟠 决策卡；预演合并冲突与门禁失败用 `RUNTIME_ERROR`（红）。
5. **主控事实不达标直接判返工，不再调用验收线：** 导出副本 `regress --full` 未全绿、`--catalog` 不一致、`impact_scan` 出现预测外变化、`probes_script` 失败，计入 `reworkCount`，交接单“退回返工”结论由主控补写；fuzz 事实里健全性缺陷 > 0 直接 🔴 熔断。fuzz 退出码非 0 且解析不出缺陷数时按“≥ 1”处理（失败关闭）。
6. **plan.md §2 的“当前状态”直接用 `tickets.ts` 的推导规则**（新导出的 `deriveTicketState`）：当前任务按“分支马上有提交、持有锁”推导，避免 plan.md 提交本身改变推导结果；编排器细分阶段写在另一列，用不含 `tickets.ts` 状态词的中文标签；§6 流水用列表而不是表格行（否则会被 `tickets.ts` 当成状态行比对）。
7. **编排器自己的提交署名：** plan 同步、fuzz 登记、第 0 步补充、补写结论，用对应线的 Agent 标识（实施线 / 验收线）作前缀与 `Agent:` 尾标，带 `Task:`，`--no-verify`（只含编排文档，门禁由 PREFLIGHT 与 preflight 自举把关）；用户 `decide / retry` 的回写提交用 `[human]`。
8. **worktree 里的 `compiler/node_modules` 是软链：** 登记进主仓 `.git/info/exclude`，并把 `.gitignore` 的 `node_modules/` 改成 `node_modules`（目录和软链都忽略），否则新的未追踪文件检查会把软链当成漏 `git add`。
9. **状态缓存、锁、日志放主控仓库根**（在 worktree 里运行 CLI 时以主仓库为准）；没有 worktree 时（如交接单缺失）决策单落 `.orchestrator/pending/`，不改用户工作区的受追踪文件。
10. **MERGE_GATE 冲突后由人处理再 retry：** retry 回到 MERGE_GATE 重新预演合并；不自动重新验收（冲突较大时由用户决定是否重验，已写进决策单选项）。
11. **回执校验略宽松：** `commit` 缺省视为 `null`、`unexpected_notes` 缺省视为空数组；`verdict` 非法、`NEED_HUMAN` 缺 `human_gate`、字段类型不对一律按非法回执熔断。
12. **实施线“声称完成”必须真有新提交：** 回执 PASS 但分支 HEAD 没动 → `RUNTIME_ERROR` 熔断（不盲信回执）。

### 根本解决还是临时补丁

- **`tickets.ts` 未合入分支判定（根本解决）：** 本单 Mock 单测里 plan.md 与 tickets.ts 对不上，查出已验收合入的 `tickets.ts` 有一处缺陷——用 `git for-each-ref --no-contains=<基准>` 找“未合入分支”，而只领先于基准、没有分叉的任务分支包含基准，被漏掉，实施中误判成待指派、待验收误判成已验收/已关闭。改成 `--no-merged=<基准>`（语义本来就是这个），并在 `preflight_hooks_tickets_test.ts` 加回归断言；对真实仓库的影响见下文 tickets 实测。
- 其余全部是新增代码，没有补丁式修复、无退役计划。

## 提交

查询：`git log --grep='^Task: T-20261121-orchestrator-v1'`。

- `cce40b56` `feat(tools)`：编排器代码、Mock 单测、`tickets.ts` 修复、`.gitignore`、协作规范同步（含 `preflight_hooks_tickets_test.ts` 的适配与回归断言）
- `3d2f2599 `fix(tools)`：返工代码（fuzz 失败关闭、tickets 只比任务总表、Lark 外发脱敏、提示词说明无 .git）与回归断言
- 本节之后的文档提交：返工日志、交接单“完成情况汇总（返工）”与返工后实测输出

## 验证

首轮提交态实测（代码提交 `cce40b56`；返工后的数字见下面“返工”一节）；耗时受并行跑多项影响，括号里是并行时的数字）：

| 项 | 命令 | 实测 |
| :-- | :-- | :-- |
| Mock 单测（工作树） | `node compiler/tests/tools/orchestrator_v1_test.ts` | **132 条断言，失败 0**（23 秒）：1 validate 11、2 全链路 14、3 断点与重建 7、4 超时 / retry / abort / 真调 fake CLI 19、5 退出码 2 与 decide 17、6 返工与熔断 15、7 预演合并 6、8 plan_sync 零偏差 9、9 Lark 15、10 推送守卫与种子 19 |
| Mock 单测（纯导出目录，验收姿态） | `git archive HEAD` 解压到没有 `.git` 的临时目录，同一命令裸跑 | **132 条断言，失败 0，退出码 0**（23 秒） |
| 工具单 1 的单测（受 `tickets.ts` 修复与 `.gitignore` 影响，同批改） | `node compiler/tests/tools/preflight_hooks_tickets_test.ts` | **96 条断言，失败 0**（128 秒，并行；独立跑 78 秒）；比此前多 1 条（回归：领先于基准的任务分支 → 实施中） |
| 类型检查 | `cd compiler && npm run typecheck` | 零错误（含 `erasableSyntaxOnly`） |
| 回归 | `cd compiler && node tools/regress.ts` | **40 / 40**（187 秒，并行；项数不变，没有往 regress 里加东西） |
| 回归目录 | `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| 文档断链 | `node tools/docs_links.ts` | 本单新增 / 修改的文档（任务日志、交接汇总、协作规范）断链 **0**；全仓既有 27 个可自动修复、2 个多候选、110 个找不到目标，数字与本单开工前一致，与本单无关 |
| 按交接单未要求 | `--full`、`--with-cli` | 没跑（门禁分档：实施方只跑全量 regress + catalog） |

### 撤回变异（在无 `.git` 的导出副本上各注入一刀，8 份并行跑，跑完删除）

| 变异 | 测试结果 |
| :-- | :-- |
| 撤回 `reworkCount >= max_auto_rework` 返工熔断（改成 `>= 99`） | 第 6 组“第 2 轮验收仍 REWORK → 立即熔断”变红（通过 131 / 失败 1） |
| 撤回 `soundness_defects > 0` 熔断（回执里的缺陷数恒当 0） | 第 6 组两条（PASS 带缺陷、REWORK 带缺陷）变红（130 / 2） |
| 撤回 Lark 卡片的代码与 diff 剥离 | 第 9 组“卡片 payload 不含源码块与 diff”变红（131 / 1） |
| 撤回 `pushWorkBranch` 分支名白名单 | 第 10 组 `assertWorkBranch` 对 develop / master / release / feat / orch/foo / --force 等 10 条拒绝断言全部变红（121 / 11） |
| preflight 退出码 2 当成普通失败（不进决策门） | 第 5 组 8 条变红（124 / 8）：不盲目重试、决策单、plan §5、🟠 卡、decide 闭环 |
| 撤回 `auto_merge_develop` 必须为 false 的校验 | 第 1 组 3 条变红（129 / 3）：非 false、缺省、CLI validate |
| 撤回日志与终端脱敏（Webhook Token、`JENNY_LARK_SECRET`） | 第 4、9 组 5 条变红（127 / 5） |
| plan_sync 不按当前任务推导状态（plan.md 与 tickets.ts 对不上） | 第 8 组零 [WARN] 断言变红（131 / 1） |
| 未注入（对照） | 132 / 132 全过 |

### 自举检查本单自身

代码提交（`cce40b56`）与文档提交（任务日志与汇总，回填本输出之前的版本，之后 amend 成下面提交列表里的最后一个文档提交）之后，在本工作树上跑：

```text
$ node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop
preflight：任务 T-20261121-orchestrator-v1；基准 develop（merge-base 8b985556）→ HEAD 5f1308bb；改动 18 个文件

[PASS] 1 四大真值源零漂移
[PASS] 2 三件套闭环核对
[PASS] 3 工作区洁净与防越界
[PASS] 4 临时措施标记登记
[PASS] 5 提交标记格式
[SKIP] 6 impact_scan 预测比对
      没有预测清单，且改动未触及 compiler/src/、library/、docs/design/specs/：跳过 impact_scan
[SKIP] 7 R15 台账状态列只追加
      台账未改动
[PASS] 8 patch_census 自动实跑
      实测输出（当前树 vs 基准树，合计）：S=51 F=22 T=6 R=271 W=103 K=36 G=9
        | 文件 | S | F | T | R | W | K | G |
        | :-- | --: | --: | --: | --: | --: | --: | --: |
        | `../runtime/jrt.ts` | 0 | 0 | 0 | 58 | 0 | 4 | 0 |
        | `backend/js/gen.ts` | 9 | 4 | 0 | 54 | 13 | 10 | 1 |
        | `core/lower.ts` | 2 | 1 | 0 | 0 | 1 | 0 | 1 |
        | `resolve/resolver.ts` | 3 | 2 | 0 | 0 | 7 | 0 | 0 |
        | `sema/type_id.ts` | 0 | 0 | 0 | 0 | 5 | 0 | 0 |
        | `verify/borrow_cfg/build.ts` | 12 | 2 | 1 | 2 | 14 | 0 | 1 |
        | `verify/borrow_cfg/types.ts` | 2 | 1 | 0 | 1 | 9 | 0 | 0 |
        | `verify/bounds_prover.ts` | 3 | 2 | 0 | 0 | 6 | 0 | 0 |
        | `verify/decl_check.ts` | 0 | 0 | 0 | 3 | 0 | 0 | 0 |
        | `verify/decl_check/bounds.ts` | 0 | 0 | 0 | 1 | 3 | 0 | 0 |
        | `verify/decl_check/call_sig.ts` | 0 | 0 | 0 | 24 | 1 | 0 | 0 |
        | `verify/decl_check/check.ts` | 0 | 0 | 0 | 42 | 2 | 0 | 5 |
        | `verify/decl_check/codes.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/compat.ts` | 0 | 0 | 0 | 9 | 1 | 0 | 0 |
        | `verify/decl_check/context.ts` | 0 | 0 | 4 | 7 | 1 | 0 | 0 |
        | `verify/decl_check/ctfe.ts` | 0 | 0 | 0 | 2 | 6 | 0 | 0 |
        | `verify/decl_check/decl_index.ts` | 0 | 0 | 0 | 4 | 0 | 0 | 0 |
        | `verify/decl_check/decl_rules.ts` | 0 | 0 | 0 | 10 | 0 | 0 | 1 |
        | `verify/decl_check/impl_pat.ts` | 0 | 0 | 0 | 1 | 2 | 0 | 0 |
        | `verify/decl_check/literals.ts` | 1 | 1 | 0 | 5 | 3 | 0 | 0 |
        | `verify/decl_check/member_access.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/operators.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0 |
        | `verify/decl_check/patterns.ts` | 0 | 0 | 0 | 3 | 3 | 0 | 0 |
        | `verify/decl_check/probe_guard.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/synth.ts` | 3 | 1 | 0 | 12 | 3 | 0 | 0 |
        | `verify/decl_check/type_utils.ts` | 1 | 1 | 0 | 4 | 6 | 0 | 0 |
        | `verify/decl_check/unprovable.ts` | 0 | 0 | 0 | 8 | 2 | 0 | 0 |
        | `verify/effect_inferencer.ts` | 1 | 1 | 0 | 1 | 4 | 0 | 0 |
        | `verify/ownership_checker.ts` | 14 | 6 | 1 | 12 | 11 | 22 | 0 |
        | **合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9 |

preflight 结果：全部通过
```

退出码 **0**。第 2 项（三件套）、第 3 项（含逐提交扫描与未追踪文件检查）、第 5 项（本分支全部非合并提交的标记格式，含验收线提交 `3f3bd98a`）都对本分支自己生效并通过；第 6 项没有预测清单、改动未触及 `compiler/src/` 等目录，按设计跳过；第 8 项 `patch_census` 合计与工具单 1 自举时完全一致（本单没有改 `compiler/src/`）。

终态提交（回填本输出之后的最后一个提交）上重跑同一命令：退出码 0，输出与上面一致，仅 HEAD 哈希不同。


### `tickets.ts` 修复后在真实仓库的实测

`node compiler/tools/tickets.ts status --active-only`：退出 0，无解析报错；共 107 张交接单（实施中 0，待验收 2，已验收待合入 0，退回返工 13，暂停 0，待指派 2，已验收/已关闭 90）。待验收的是本单自己（汇总已写、分支未合入）与历史单 `T-20261111-s2-1c-t3-pkg-identity`。**用修复前的 `tickets.ts`（`8b985556` 版本）在同一仓库同一时刻跑，七类计数与逐单状态完全相同**：当前真实仓库里没有“只领先于基准、没有分叉”的带 `Task:` 尾标的未合入分支（工具单 1 的分支已合入），所以这次修复对真实仓库的现有输出没有影响，只在编排器的新分支场景下才有区别——Mock 单测第 8 组与 `preflight_hooks_tickets_test.ts` 的新增回归断言锁住了它。

## 返工（验收线 agy-acceptance 退回，2026-11-21）

[独立验收报告](../../tests/2026-11-21_orchestrator_v1_acceptance.md)对 `c1d8e555` 退回 3 项必改（另有提示词小建议与占位符说明），在本分支同步做完。**修复性质：全部是根本解决，没有补丁，无退役计划。** 报告里 4 组撤回变异（M1～M4）与探针 H01、H04、H05 已通过；12 条自定口径验收线全部核准，本轮没有动。

| # | 验收发现 | 根因 | 修法 |
| :-- | :-- | :-- | :-- |
| 1（H02） | `fuzz.ts` 因 R5b（变异后不可达语句变多）非零退出、健全性缺陷 0 / 0 时被静默放行 | `gates.ts` 匹配到“0（内存）/ 0（类型）”后就不再看退出码，`factsVerdict` 也不检查 `fuzz.code` | 解析 R5b（`deadIntroduced`）；`factsVerdict`：`fuzz.ran && code ≠ 0 && 健全性缺陷 = 0` 一律推入返工项“新种子 fuzz 未通过（种子、退出码、R5b）”；有健全性缺陷仍走红色熔断，不重复推返工项；事实块里同时写出退出码与 R5b |
| 2（H03） | 任务经历超时 / 返工 / 决策后到 `READY_TO_MERGE`，`tickets.ts status` 报 2 条假 [WARN] | `checkPlanConsistency` 扫 plan.md 全文所有表格行，§4 问题台账索引里的历史现象文字（“阶段 IMPLEMENTING …”）被当成任务当前状态 | 只检查任务总表：ORCH:tasks 锚点区块，或 §2 小节（都没有的简易 plan.md 才退回扫全部表格行）；表头有“当前状态 / 状态”列时只看该单元格（任务标题、备注碰巧含状态词不再误报）；分隔行与无状态列的表头会清掉上一张表的列位置 |
| 3（H06） | `LarkNotifier.send` 只脱敏本地日志与报错，外发请求体原样带出 Webhook Token 与密钥明文 | 出口没有对 `payload` 脱敏 | 新增 `redactDeep`（逐个字符串脱敏，不动对象键，不会破坏 JSON 转义）；`send` 只对 `payload.card` 执行，`msg_type`、`timestamp`、`sign`（Base64 签名）不碰；调用方手里的卡片对象不被改动（脱敏只在出口） |
| 小建议 | `COMMON_RULES 里“只在本单分支上提交”会让 `claude -p` 在无 `.git` 的导出副本里反复 `git commit` 碰壁；验收线只放行 `Bash(node *)` / `Bash(git *)` | 提示词没区分导出副本 | `promptStep0Review` 与 `promptAccepting` 加说明：导出副本没有 `.git`，不要 `git add / commit / push`，写好文件后直接输出回执由编排器回写提交；做撤回变异、跑探针需要临时副本时用 `node` 脚本在临时目录里操作（报告“试跑前备忘”的建议一并采纳） |
| 占位符 | 首轮交接单汇总里留了 CODE_HEAD 占位符 | 首轮只替换了任务日志里的占位符 | 按“旧段不改写”原则不动首轮那一节，新增的“完成情况汇总（返工）”里写真实提交号：首轮代码提交 `cce40b56`，返工代码提交 `3d2f2599` |

### 新增回归断言（Mock 单测 132 → 141 条；工具单 1 的单测 96 → 98 条）

- 第 2 组 `+1`：第 0 步核对与正式验收的提示词含“没有 .git 目录，不要执行 git add / git commit / git push”与“用 node 脚本”，实施线提示词不含。
- 第 6 组 `+3`（H02）：fuzz 退出码 1 而健全性缺陷 0 / 0、R5b = 3 → 主控直接判返工（不调验收线，事实里写明退出码与 R5b），返工后换新种子 20280002 重跑通过；`factsVerdict` 三种输入（非零退出 + 无缺陷 → 返工项，退出 0 → 无，有缺陷 → 走红色熔断不重复推返工项）。
- 第 8 组 `+2`（H03）：超时 → retry → 退出码 2 决策门 → decide → 验收返工 → 通过，到 `READY_TO_MERGE`；前置断言 plan.md 问题台账里确实留着 IMPLEMENTING、“验收线退回”等历史文字；`tickets.ts status` 仍然零 [WARN]。
- 第 9 组 `+3`（H06）：外发请求体里 Webhook Token、密钥赋值与额外密钥都已脱敏（其余文字保留）；`timestamp / sign` 完好、`msg_type` 仍是 interactive；调用方的卡片对象未被改动。
- `preflight_hooks_tickets_test.ts` `+2`：分节 plan.md——§4 的历史状态词（表头没有状态列也不看）与任务总表标题里的“已验收待合入、暂停”都不引发 [WARN]；总表状态列写错时仍然报 [WARN] 点名任务、退出码仍为 0。

### 撤回变异（在无 `.git` 的导出副本上各注入一刀，并行跑，跑完删除）

首轮 8 刀在返工后的代码上重跑，加本轮 5 刀；括号里是“通过 / 失败”断言数：

| 变异 | 测试结果 |
| :-- | :-- |
| 撤回返工熔断 / 健全性熔断 / 卡片去代码与 diff / 推送分支白名单 / 退出码 2 决策门 / `auto_merge_develop` 校验 / 日志脱敏 / plan_sync 状态推导（首轮 8 刀） | 各自精准变红：140/1、139/2、140/1、130/11、132/9、138/3、135/6、140/1（Mock 单测，当时的代码提交 `3eacbea3`） |
| **N1** 撤回 fuzz 非零退出失败关闭（`if (false)`） | H02 两条变红（138/3） |
| **N3** 撤回外发请求体脱敏（卡片正文原样发出） | H06 变红（140/1） |
| **N2** 撤回 plan.md 只扫任务总表（全文扫描） | `preflight_hooks_tickets_test.ts` 分节断言变红（97/1） |
| **N2b** 撤回只看状态列（整行匹配） | 同一组两条变红（96/2） |
| **N4** 去掉验收线提示词里的无 `.git` 说明 | 第 2 组提示词断言变红（140/1） |
| 未注入（对照） | Mock 单测 141/141，工具单 1 单测 98/98 |

注入过程中的两处自查：N4 第一次注入方式不对（数组转字符串后内容还在）、N2 单独撤回时被状态列逻辑挡住（分节与状态列是两层独立防线，Mock 单测里 §4 表头有状态列，观察不到分节的作用）。据此把工具单 1 单测里的回归用例改成：§4 表头没有状态列、任务总表标题放进更长的状态词，两层各自撤回都会变红；N4 改成在使用处去掉。表里的 N2、N2b、N4 是改完之后在最终提交 `3d2f2599` 上重新注入的结果。

### 返工后的提交态实测

| 项 | 命令 | 实测 |
| :-- | :-- | :-- |
| Mock 单测（工作树） | `node compiler/tests/tools/orchestrator_v1_test.ts` | **141 条断言，失败 0**（26 秒） |
| Mock 单测（纯导出目录，验收姿态） | `git archive HEAD` 解压到没有 `.git` 的临时目录，同一命令裸跑 | **141 条断言，失败 0，退出码 0**（26 秒） |
| 工具单 1 的单测 | `node compiler/tests/tools/preflight_hooks_tickets_test.ts` | **98 条断言，失败 0**（135 秒，并行；独立跑 80 秒） |
| 类型检查 | `cd compiler && npm run typecheck` | 零错误 |
| 回归 | `cd compiler && node tools/regress.ts` | **40 / 40**（193 秒，并行；代码提交 `3eacbea3` 上跑，其后只改了单测文件） |
| 回归目录 | `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| 文档断链 | `node tools/docs_links.ts` | 本单新增 / 修改的文档断链 **0**；全仓既有 27 / 2 / 110 不变 |

### 自举检查（返工后）

返工代码提交（`3d2f2599`）与文档提交（返工日志与汇总，回填本输出之前的版本，之后 amend 成下面提交列表里的最后一个文档提交）之后，在本工作树上跑：

```text
$ node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop
preflight：任务 T-20261121-orchestrator-v1；基准 develop（merge-base 8b985556）→ HEAD efcaef93；改动 19 个文件

[PASS] 1 四大真值源零漂移
[PASS] 2 三件套闭环核对
[PASS] 3 工作区洁净与防越界
[PASS] 4 临时措施标记登记
[PASS] 5 提交标记格式
[SKIP] 6 impact_scan 预测比对
      没有预测清单，且改动未触及 compiler/src/、library/、docs/design/specs/：跳过 impact_scan
[SKIP] 7 R15 台账状态列只追加
      台账未改动
[PASS] 8 patch_census 自动实跑
      实测输出（当前树 vs 基准树，合计）：S=51 F=22 T=6 R=271 W=103 K=36 G=9
        | 文件 | S | F | T | R | W | K | G |
        | :-- | --: | --: | --: | --: | --: | --: | --: |
        | `../runtime/jrt.ts` | 0 | 0 | 0 | 58 | 0 | 4 | 0 |
        | `backend/js/gen.ts` | 9 | 4 | 0 | 54 | 13 | 10 | 1 |
        | `core/lower.ts` | 2 | 1 | 0 | 0 | 1 | 0 | 1 |
        | `resolve/resolver.ts` | 3 | 2 | 0 | 0 | 7 | 0 | 0 |
        | `sema/type_id.ts` | 0 | 0 | 0 | 0 | 5 | 0 | 0 |
        | `verify/borrow_cfg/build.ts` | 12 | 2 | 1 | 2 | 14 | 0 | 1 |
        | `verify/borrow_cfg/types.ts` | 2 | 1 | 0 | 1 | 9 | 0 | 0 |
        | `verify/bounds_prover.ts` | 3 | 2 | 0 | 0 | 6 | 0 | 0 |
        | `verify/decl_check.ts` | 0 | 0 | 0 | 3 | 0 | 0 | 0 |
        | `verify/decl_check/bounds.ts` | 0 | 0 | 0 | 1 | 3 | 0 | 0 |
        | `verify/decl_check/call_sig.ts` | 0 | 0 | 0 | 24 | 1 | 0 | 0 |
        | `verify/decl_check/check.ts` | 0 | 0 | 0 | 42 | 2 | 0 | 5 |
        | `verify/decl_check/codes.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/compat.ts` | 0 | 0 | 0 | 9 | 1 | 0 | 0 |
        | `verify/decl_check/context.ts` | 0 | 0 | 4 | 7 | 1 | 0 | 0 |
        | `verify/decl_check/ctfe.ts` | 0 | 0 | 0 | 2 | 6 | 0 | 0 |
        | `verify/decl_check/decl_index.ts` | 0 | 0 | 0 | 4 | 0 | 0 | 0 |
        | `verify/decl_check/decl_rules.ts` | 0 | 0 | 0 | 10 | 0 | 0 | 1 |
        | `verify/decl_check/impl_pat.ts` | 0 | 0 | 0 | 1 | 2 | 0 | 0 |
        | `verify/decl_check/literals.ts` | 1 | 1 | 0 | 5 | 3 | 0 | 0 |
        | `verify/decl_check/member_access.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/operators.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0 |
        | `verify/decl_check/patterns.ts` | 0 | 0 | 0 | 3 | 3 | 0 | 0 |
        | `verify/decl_check/probe_guard.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/synth.ts` | 3 | 1 | 0 | 12 | 3 | 0 | 0 |
        | `verify/decl_check/type_utils.ts` | 1 | 1 | 0 | 4 | 6 | 0 | 0 |
        | `verify/decl_check/unprovable.ts` | 0 | 0 | 0 | 8 | 2 | 0 | 0 |
        | `verify/effect_inferencer.ts` | 1 | 1 | 0 | 1 | 4 | 0 | 0 |
        | `verify/ownership_checker.ts` | 14 | 6 | 1 | 12 | 11 | 22 | 0 |
        | **合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9 |

preflight 结果：全部通过
```

退出码 **0**。第 2 项按返工规则要求“## 返工”节之后有新的“## 完成情况汇总（返工）”，已满足；第 3、5 项逐提交扫描了本分支全部提交（含验收线提交 `614e9f99`）。第 8 项 `patch_census` 合计与首轮完全一致（本单没有改 `compiler/src/`）。

终态提交（回填本输出之后的最后一个提交）上重跑同一命令：退出码 0，输出与上面一致，仅 HEAD 哈希不同。


### `tickets.ts` 返工后在真实仓库的实测

`node compiler/tools/tickets.ts --json`（本工作树）：共 107 张交接单（实施中 0，待验收 2，已验收待合入 0，退回返工 13，暂停 0，待指派 2，已验收/已关闭 90），`planWarnings` 为空；待验收的是本单自己与历史单 `T-20261111-s2-1c-t3-pkg-identity`，与首轮相同。plan.md 一致性检查改成“只看任务总表 + 状态列”之后，真实仓库里没有 plan.md，输出不变；对 plan.md 的影响由 Mock 单测第 8 组与工具单 1 单测的分节用例锁住。

## 没做 / 交接

- **没有做 `D209` 真实端到端试跑，也没有调用真实的 `agy` / `claude` 与真实 Lark：** 交接单明确不在本单做。本单对真实 CLI 的覆盖仅限 fake CLI（假 `agy` / `claude` 脚本）：参数构造、信封解析、超时终止、日志脱敏、非法输出都实跑过；**真实 CLI 的输出信封形态、`--json-schema` 与 `--permission-mode dontAsk` 的实际行为、会话续接参数是否与本机版本一致，都留给试跑验证**（解析器同时兼容直接回执、`structured_output`、`result` 字符串或对象，信封不符时会以 `RUNTIME_ERROR` 熔断，不会误放行）。
- **不做 V2（Lark WS 长连接）与 V3（`SshRunner`）本体：** 只保留纯函数 `applyDecision` 与 `WorkerRunner` 接口。
- **已知局限：** 严格串行（一单进入 `READY_TO_MERGE` 后，后续单要等它合入）；验收线拿到的是无 `.git` 的导出副本，不能自己提交，产出靠主控回写（口径 2）；`abort` 不推送分支；MERGE_GATE 冲突后需要人处理再 retry；命令类门禁共用 `accept_timeout_sec` / 默认超时，体量特别大的单要在 `override` 里放宽。
- **协作规范、`.gitignore` 已同批更新**（设计 §7 单 2 的范围）；`AGENTS.md` 铁律 10 的编排模式推送例外在 `0079e2b5` 已经有了，没有再动。
- **下一步：** 交验收线独立验收：导出副本上裸跑单测、对关键安全不变量再做撤回变异、核对 12 条自定口径；验收通过合入 `develop` 后，用一个小批次（首张试跑单 `D209`）做真实端到端试跑。
