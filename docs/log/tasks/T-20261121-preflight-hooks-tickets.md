# T-20261121-preflight-hooks-tickets：编排地基工具（单 1）——preflight.ts、仓库内 Git 钩子与 tickets.ts

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261121-preflight-hooks-tickets.md)；设计 [编排系统设计 v2](../../design/tools/agent_orchestrator_design.md) §3
- **分支和起点：** `preflight-hooks-tickets`（独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/preflight-hooks-tickets`），起点 `develop` `4877007d`；交接单为该分支第一个提交 `7f0a1a25`
- **性质：** 纯工具单。没有改 `compiler/src/`、`library/`、规范、语料、生成物，也没有改任何 git 配置；**无需更新台账**（R15 台账不需要改，本单无缺陷登记、无临时措施）。没有补丁式修复，全部是新增工具。

## 做了什么

四件交付物，零新增第三方依赖（Node 原生 API + 现有 python3）：

| 交付物 | 位置 | 说明 |
| :-- | :-- | :-- |
| 查漏脚本 | `compiler/tools/preflight.ts` | 8 项确定性检查；规则函数同时被钩子复用，没有写两遍 |
| 仓库内钩子 | `tools/githooks/pre-commit`、`tools/githooks/commit-msg` | 都是 `100755` 的 bash 壳，转调 `preflight.ts --hook …` |
| 任务状态总览 | `compiler/tools/tickets.ts` | 七类状态表；plan.md 一致性只提示 |
| 造错单测 | `compiler/tests/tools/preflight_hooks_tickets_test.ts` | 临时迷你仓库造错，九组用例 + 基线 + 小单测，不并入 regress |

**启用钩子（需要用户自己执行，本单不改任何 git 配置）：** `git config core.hooksPath tools/githooks`。本单自己的提交就是用 `git -c core.hooksPath=tools/githooks commit` 逐条带钩子提交的（只对单条命令生效，没写配置）。

**preflight 的退出码：** 0 全过；1 第 1～5、7 项失败、第 8 项工具自身失败、参数或环境错误；2 只有第 6 项发现预测清单之外的变化。两类同时出现时返回 1（先修机械问题，修完再看 2）。

### 交接单没写清、本单自行定的口径（请验收线核对）

1. **差异基准用 merge-base。** 所有“相对 `--base` 的改动”按 `merge-base(<base>, HEAD)..HEAD` 计，`develop` 前进后分支不会把别人合入的内容算成自己的改动；导出副本也用 merge-base 作基准树。基准是祖先时与交接单字面一致。
2. **第 2 项** 要求任务日志、交接单都出现在差异里（不只是存在）；“点名台账编号”只扫交接单**任务内容部分**（第一个“完成情况汇总 / 验收结论 / 复核结论”节之前），日志里写“无需更新台账”（或“无需更新 R15 台账”）即豁免。
3. **第 3 项密钥模式：** 私钥块、`JENNY_LARK_SECRET=<8 位以上明文>`、带引号的 `app_secret / SIGN_SECRET / secret_key` 长值赋值、AWS / GitHub / Slack / Anthropic 令牌形态。Lark Webhook 不拦。自举时发现交接单正文里“`JENNY_LARK_SECRET=` 明文赋值”的说明文字被旧模式（值写成 `\S+`）误报，已收紧为“值必须是 8 位以上的实际字符”并加了回归用例。
4. **第 4 项** 只扫非 `.md` 文件的新增行；括号里不是 `T<数字>` 的一律报错（不只 `D<数字>`）。
5. **第 5 项** 的 human 提交指主题以 `[human]` 开头或带 `Agent: human`；Task 尾标必须等于 `--task`；退役旧标识会提示对应的现行标识。
6. **第 6 项** 预测按类别精确匹配：新增拒绝的文件必须写在 `expected_new_reject`，写进别的类别也算预测外；预测了但没变化的文件只打印 [提示]，不判失败。新增 `--impact-filter <子串>`（透传给 `impact_scan --filter`，可重复），只用来缩小范围加快试跑与单测，正式验收不要用。
7. **第 7 项** 除“共有行的状态列只许追加”外，**基准里有而 HEAD 里没有的 D / T 行也判失败**（“严禁删改既有历史”的字面延伸）。
8. **第 8 项** 合计 7 列全 0（含增减全 0）判失败，防止再出现 `P32-1` 那种目录参数传错的假 0；同时解析 `272（+1）` 这种带增减的单元格。
9. **commit-msg / pre-commit** 另认 `JENNY_SKIP_HOOKS=1` 应急跳过（交接单只要求 pre-commit，两个钩子一起认更一致）。pre-commit 的 `*-check` 检查的是工作树而不是暂存区，用 `git add -p` 只暂存一部分时要自己留意（已写进钩子文件头）。
10. **tickets.ts** 另加 `--base <ref>`（默认 `develop`，没有就退到 `origin/develop`、`HEAD`），用来判断“是否已合入”。状态推导规则写在文件头；对历史单有一条补充：**最后一节是汇总、实施提交已合入基准且没有未合入的任务分支 → 记为已验收/已关闭**（合入前经过验收，只是历史上验收结论写在验收报告里、没往交接单追加）。plan.md 的表格行识别“任务 ID + 状态词”（含编排器的英文状态名），格式以单 2 落地为准，这里按宽松规则写。

### 根本解决还是临时补丁

本单没有修复项，无补丁、无退役计划。

## 提交

查询：`git log --grep='^Task: T-20261121-preflight-hooks-tickets'`。

- `649a22bf` `feat(tools)`：preflight.ts、两个钩子、tickets.ts、造错单测
- `7add1736` `docs(log)`：任务日志与汇总（当时数字尚未回填）；收紧 `JENNY_LARK_SECRET` 误报并加回归用例（自举时发现）
- `bbdd1bfc` `docs(log)`：把首轮终态实测数字回填进本日志与交接汇总，只改文档
- `5f5ba243` `fix(tools)`：返工代码（尾标隔空行、未追踪文件与中间提交扫描、单测可在导出目录裸跑）与新增 17 条断言
- 本节之后的文档提交：返工日志、交接单“完成情况汇总（返工）”与返工后实测输出

## 验证

首轮（`bbdd1bfc`）提交态实测（返工后的数字见下面“返工”一节）：

| 项 | 命令 | 实测 |
| :-- | :-- | :-- |
| 造错单测 | `node compiler/tests/tools/preflight_hooks_tickets_test.ts` | **78 条断言，失败 0**（耗时 67 秒）：基线 4、真值源漂移 3、三件套 6、越界与 Webhook 12、临时措施 4、提交标记 15、impact_scan 预测与退出码 2 共 5、台账只追加 16、patch_census 3、tickets 与 plan.md 6、工具函数 4（含 preflight 与 pre-commit / commit-msg 钩子两条通路；真实 `git commit` 经钩子被拒 / 放行各一次） |
| 类型检查 | `cd compiler && npm run typecheck` | 零错误（含 `erasableSyntaxOnly`） |
| 回归 | `cd compiler && node tools/regress.ts` | **40 / 40**，总耗时 95.7 秒（项数不变，本单没有往 regress 里加东西） |
| 回归目录 | `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| 文档断链 | `node tools/docs_links.ts` | 本单新增文档（任务日志、交接汇总）断链 **0**；全仓现有 27 个可自动修复、2 个多候选、110 个找不到目标，均为既有，与本单无关 |
| 按交接单未要求 | `--full`、`--with-cli` | 没跑（门禁分档：实施方只跑全量 regress + catalog） |

补充实测：对真实仓库、改动只触及 `compiler/tools/` 的提交，第 8 项 `patch_census` 双目录实跑输出 7 列合计 `S=51 F=22 T=6 R=271 W=103 K=36 G=9`（当前树与基准树同为此值，增减全 0，与 `P32-1` 返工时实测的基线一致）；另用空预测清单对全仓 3993 个可比文件实跑过一次未加 `--impact-filter` 的 `impact_scan` 路径（约 45 秒），诊断变化均在预测清单内。

### 自举检查本单自身

终态提交前一个提交（只差本节与交接汇总里的数字）上跑：

```text
$ node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop
preflight：任务 T-20261121-preflight-hooks-tickets；基准 develop（merge-base 4877007d）→ HEAD 7add1736；改动 7 个文件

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

终态提交（本日志回填数字之后的最后一个提交）上重跑同一命令：退出码 0，输出与上面一致，仅 HEAD 哈希不同。

### `tickets.ts` 真实仓库实跑

首轮（`bbdd1bfc`）：`node compiler/tools/tickets.ts status --active-only` 退出 0，无解析报错；共 106 张交接单（实施中 0，待验收 21，已验收待合入 0，退回返工 13，暂停 0，待指派 3，已验收/已关闭 69）。该数字含验收线指出的漏扫（尾标隔空行），已在返工中修正，返工后的实测见“返工”一节。表格列为：任务 ID、执行方、关联分支、当前状态、下一步该谁，中文按 2 列宽对齐。

## 返工（验收线 agy-acceptance 退回，2026-11-21）

[独立验收报告](../../tests/2026-11-21_preflight_hooks_tickets_acceptance.md)对 `bbdd1bfc` 退回 3 项必改，另有 1 条非阻塞小意见，都在本分支同步做完。**修复性质：全部是根本解决，没有补丁，无退役计划。** 验收报告里 3 组撤回变异（M1～M3）、探针 H04～H07 已经通过，本轮没有动那部分代码。

| # | 验收发现 | 根因 | 修法 |
| :-- | :-- | :-- | :-- |
| 1 | H03：尾标与 `Co-Authored-By:` 之间隔空行时，`preflight` / `commit-msg` 误判缺尾标；`tickets.ts` 在 `develop` 上漏扫 349 个提交、43 个任务 | `parseTrailers` 只读最后一段；`tickets.ts` 的 `%(trailers:key=Task)` 同样只认最后一段 | `parseTrailers` 从文末向上连续吸收“每行都是 `Key: value`”的段落，遇到第一个非纯尾标段落停；首段（主题）不当尾标。`scanLog` 不再用 git 的 trailers，改读完整提交信息（`%B`），认任意行首的 `Task: <任务 ID>`，提交信息与文件列表仍是同一次 `git log` |
| 2a | H01：漏 `git add` 的新源文件，工作树里的检查通过，到导出副本才炸 | 开工检查用了 `--untracked-files=no` | 去掉该参数；没被 `.gitignore` 忽略的未追踪文件报错并分开提示“已追踪未提交”与“未追踪”两类，`jenny.code-workspace`、`.orchestrator/` 的豁免保留。`pre-commit` 钩子只看暂存区，不受影响（单测断言） |
| 2b | H02：中间提交引入密钥 / 禁入路径、后面提交又删掉，终态净 diff 为空，推送后历史里仍在 | 第 3 项只扫 `merge-base..HEAD` 的净 diff | 新增 `scanHistory`：对范围内每个非合并提交的触及路径与新增行再扫一遍（路径用 `--name-only`，新增行用 `-p` 逐提交切开），报错带提交短 SHA 并提示需 rebase 清掉该提交；终态扫描已报过的同一路径 / 同一文件同一类型不重复报。合并提交带入的冲突解决内容仍由终态净 diff 覆盖 |
| 3 | 单测在无 `.git` 的 `git archive` 导出目录里退出 1（`不在 git 仓库里`） | 源码树根目录靠 `repoRootOf(cwd)`，文件清单靠 `git ls-files`，案例 9 扫真实仓库 | 源码树根目录按脚本自身位置（`compiler/tests/tools/` 往上三级，校验 `compiler/src/jenny.ts` 存在）定位，找不到才退回 cwd 的 git 根；没有 `.git` 时文件清单改文件系统遍历（排除 `.git`、`node_modules`、`.orchestrator`）；案例 9 的“真实仓库扫描”在无 `.git` 时改扫临时仓库的 `develop` 基线（同样带着全部真实交接单） |
| 小意见 | 最后一节是“退回返工”结论、实施方还没追加新汇总时，第 2 项会命中返工前的旧汇总而放行 | 只取最后一个“完成情况汇总”节，不看它之后的内容 | 第 2 项现在认 `## 完成情况汇总` 与 `## 返工完成情况汇总` 开头的节为汇总；若最后一个汇总之后出现 `## 返工`、`## 验收退回`，或结论行含“退回 / 返工 / 不通过”的 `## 验收结论` / `## 复核结论` / `## 返工验收结论`，且其后没有新汇总，判失败，提示补“## 完成情况汇总（返工）”。末尾是“通过”的结论不受影响。本单交接单在追加返工汇总之前按这条规则就是失败的 |

### 新增回归断言（单测从 78 条增到 95 条）

- 工具函数小单测 `+4`：隔空行尾标三个都认、`validateCommitMessage` 放行 Claude CLI 真实格式、遇非纯尾标段落即停（正文里的 `Note: …` 一句不被当尾标）、末段是正文时不向上吸收更早的尾标段。
- 新增第 10 组 `+13`：H01（被忽略的未追踪文件不拦、漏 `git add` 的源文件拦、pre-commit 不受影响）3；H02（中间提交的密钥：终态净 diff 为空这一前置 + 拦截并点名短 SHA）2、（中间提交的 `.orchestrator/` 路径）1、（密钥留在终态只报一次）1；H03（preflight 放行、真实 `git commit -m -m -m` 经 commit-msg 放行、合入 `develop` 后 tickets 识别为已验收/已关闭）3；返工汇总（返工节之后缺汇总拦、补汇总放行、末尾“通过”结论不拦）3。

### 撤回变异（在无 `.git` 的工作树拷贝上各注入一处，5 份并行跑，跑完删除）

| 变异 | 实测 |
| :-- | :-- |
| `parseTrailers` 退回只读最后一段 | 4 条断言变红（小单测 2、H03 的 preflight 与 commit-msg 各 1） |
| 开工检查加回 `--untracked-files=no` | H01 拦截断言变红（1 条），其余全过 |
| 第 3 项不调 `scanHistory` | H02 的密钥与 `.orchestrator/` 两条拦截断言变红（2 条） |
| `scanLog` 改回 `%(trailers:key=Task)` | H03 的 tickets 识别断言变红（1 条） |
| 未注入（对照） | 95 / 95 全过 |

### 返工后的提交态实测

| 项 | 命令 | 实测 |
| :-- | :-- | :-- |
| 造错单测（git 仓内工作树） | `node compiler/tests/tools/preflight_hooks_tickets_test.ts` | **95 条断言，失败 0**（耗时 78 秒） |
| 造错单测（纯导出目录，验收姿态） | `git archive HEAD`（`5f5ba243`）解压到没有 `.git` 的临时目录，同一命令裸跑 | **95 条断言，失败 0，退出码 0**（107 秒；与下面几项并行，比独立跑慢） |
| 类型检查 | `cd compiler && npm run typecheck` | 零错误 |
| 回归 | `cd compiler && node tools/regress.ts` | **40 / 40**，总耗时 165.7 秒（与单测并行，比首轮 95.7 秒慢） |
| 回归目录 | `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| 文档断链 | `node tools/docs_links.ts` | 本单新增文档（任务日志、交接汇总）断链 **0**；全仓既有 27 个可自动修复、2 个多候选、110 个找不到目标，数字与首轮一致，与本单无关 |

### `tickets.ts` 返工后在真实仓库的实测

首轮（`bbdd1bfc`）的结果是待验收 21（含本单自己）、已验收/已关闭 69。修 `scanLog` 后补回了被漏扫的已合入任务：`node compiler/tools/tickets.ts status --active-only` 退出 0，无解析报错；共 106 张交接单（实施中 0，**待验收 2**，已验收待合入 0，**退回返工 13**，暂停 0，待指派 2，**已验收/已关闭 89**）。待验收的是本单自己（返工汇总已追加，分支未合入）与历史单 `T-20261111-s2-1c-t3-pkg-identity`（汇总在末、`develop` 上没有带 `Task:` 的实施提交）；待指派 2 张（`T-20261112-dropeff-inference`、`T-20261117-p26-field-visibility`）与首轮相比少 1 张，是同一漏扫所致。对比：首轮待验收 21、退回返工 13、待指派 3、已验收/已关闭 69，即 19 张已合入历史单由待验收翻为已验收/已关闭，1 张待指派翻为已验收/已关闭，本单自己因追加了返工汇总由退回返工翻回待验收（退回返工 14 → 13 与首轮的 13 不同，是因为首轮本单为待验收、现在验收线的退回结论已写入交接单又被返工汇总取代）。

### 自举检查（返工后）

返工代码提交（`5f5ba243`）与返工日志 / 汇总提交（回填本输出之前的版本，之后 amend 成下面提交列表里的最后一个文档提交）之后，在本工作树上跑：

```text
$ node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop
preflight：任务 T-20261121-preflight-hooks-tickets；基准 develop（merge-base 4877007d）→ HEAD d15b8aaa；改动 8 个文件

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

退出码 **0**。新规则对本分支自己也生效：第 3 项现在逐提交扫了本分支全部非合并提交（含验收线提交 `7f0a1a25`、`a5a05c16`），第 2 项按新规则要求返工节之后有“完成情况汇总（返工）”，开工检查按新规则要求没有未追踪文件，均通过。

终态提交（回填本输出之后的最后一个提交）上重跑同一命令：退出码 0，输出与上面一致，仅 HEAD 哈希不同。


## 没做 / 交接

- **没有改协作规范与 AGENTS / MEMORY**：协作规范 §3 “检查”段仍写着“提交钩子已于 2026-11-04 移除，没有自动检查”，与本单新增的钩子不符；设计 §7 把这条放在单 2（编排器 V1）同批更新，本单是纯工具单，没有动规范。建议验收线或单 2 同批改成“推荐 `git config core.hooksPath tools/githooks` 启用钩子，验收前跑 preflight”。
- **没有改 `.gitignore`**：`.orchestrator/` 加进 `.gitignore` 属于单 2（本单只做到“提交里不许出现 `.orchestrator/`”）。
- **`tickets.ts` 的已知局限：** 首轮曾记“20 张汇总在末、无合入记录的历史单显示待验收”，验收线查明其中 19 张是漏扫尾标隔空行所致，已在返工中修掉，真正没有合入记录的历史单现在只剩下“返工”一节列出的那 1 张；13 张“退回返工”的按交接单字面推导，其后续返工单是另一张交接单，表里不做关联；`## 返工完成情况汇总` 一类变体标题 tickets 不当汇总识别（本单返工汇总用标准标题 `## 完成情况汇总（返工）`）。plan.md 一致性检查目前没有真实的 plan.md 可对照，规则用单测里造的样例验证。
- `compiler/node_modules`：新工作树里没有，为跑 `npm run typecheck` 从主工作区拷了一份（已被 `.gitignore` 忽略，不入库）。
- **下一步：** 交验收线独立验收（在导出副本上跑 `preflight_hooks_tickets_test.ts`、对 `preflight.ts` 逐项造错并核对 8/8，设计 §6.2 第 1 条）；验收通过后单 2 可开工。
