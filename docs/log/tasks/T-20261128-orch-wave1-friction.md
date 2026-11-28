# T-20261128-orch-wave1-friction：Wave 1 出口流程摩擦收口与编排器 / SOP 小修

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261128-orch-wave1-friction.md)（手动单，不走编排）
- **分支和起点：** `T-20261128-orch-wave1-friction`，起点 `793ab1fd`（`develop`）
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261128-orch-wave1-friction`（`compiler/node_modules` 软链到主工作区，已被忽略，不入库）

## 开工基线（`793ab1fd`，实测）

- `tsc -p tools/tsconfig.json --noEmit`：退出码 0。
- `orchestrator_v1_test.ts` 212 / 212；`orchestrator_v1_1_test.ts` 163 / 163；`preflight_hooks_tickets_test.ts` 121 / 121。
- `node tools/orchestrator.ts status`：只有 `B-20261127-formal-b1-gc-rc-guard`（未运行），无在跑批次。
- `patch_census.py compiler`：S 54 / F 22 / T 7 / **R 283** / W 113 / K 38 / G 9。

## 短计划（实施 SOP §3“短计划”）

**目标与不做：** 按交接单“要做什么”1～5；不改 `compiler/`、`library/`、规范卷、`AGENTS.md`、`accept_rules.ts` 白名单、`gates.ts` 分项与改动文件逻辑。

**改动：**

| 项 | 文件 |
| :-- | :-- |
| 1 SOP 四处 | `docs/rules/agent_collaboration.md` §4、`implementation_sop.md` §4.2、`acceptance_sop.md` §3 / §5 / §6.1 |
| 2 提示词 | `tools/orchestrator/prompts.ts` |
| 3 开跑前确认拦截 | `store.ts`（`findUnconfirmedPreRunMarkers`、`validateBatchDir`）、`state_machine.ts`（`doPending`、`applyDecision`）、`types.ts` |
| 4 决策单同步 | `types.ts`、`state_machine.ts`（`applyDecision`、`retryTask`、`doPrepare`、`decidedNotesForAccept`） |
| 5 搭车 | `tools/preflight.ts`、`docs/tests/patch_census.py`、`tools/tests/orchestrator_v1_test.ts`；设计文档修订记录一条 |

**实现口径（交接单没写细节处，请验收线核对）：**

1. 注释标记 `<!-- NEED_USER_CONFIRM -->`：围栏代码块**和行内代码**里的示例都忽略（本单交接单自身就在行内代码里引用了它），其余位置出现即命中（含跟在正文行尾的写法，偏失败关闭）。未成对的围栏按普通文本处理。
2. 节标题按交接单列的四种精确匹配，另允许尾随“（…）”或“：…”；节内 `-` / `*` / `+` / 数字列表的 `[ ]` 都算未勾选。
3. `doPending` 的检查放在“plan.md 已完成”跳过之后、二级分支预检之前。该拦截拍板续跑时**重新检查**标记，且不置 `prestartApproved`（否则确认标记会顺带跳过分支预检）。
4. `retry` 与自动作结会清掉旧的 `choiceLabel`，避免 hold 时记下的标签残留到别的选择上。

**验收：** 交接单“完成标准”1～5。

## 修复表（实施 SOP §4.1）

| 发现（出口报告 §6.2 / 交接单） | 根因类 | 修法 | 性质与理由 | 用例 |
| :-- | :-- | :-- | :-- | :-- |
| 1 交接单起草错误没有更正通道 | 规则缺口 | 协作规范 §4 开工前勘误 + 验收 SOP §6.1 裁断次序 | 根本：规则唯一定义处补齐 | 文档项 |
| 2 开跑前确认不被机械检查 | 缺门禁 | 单一纯函数，`validate` 与 `doPending` 两处调用 | 根本：判定唯一定义在 `findUnconfirmedPreRunMarkers` | case23 |
| 3 后半 设计卡两类口径不分节 | 规则与提示词缺口 | SOP 分节 + 提示词对齐 | 根本 | case21、case25 |
| 4 后半、7 镜像、A-fast #1 | 规则缺口 | 验收 SOP 补口径 | 根本 | 文档项 |
| 5c 验收 worktree 缺决策原文 | `PENDING` / `PREPARE` 决策单只写 `pending/`，建 worktree 后不同步 | `doPrepare` 同步并提交；提示只引用实际存在的文件 | 根本：改在建 worktree 的唯一入口 | case24 |
| 8 `R` 列把设计卡条款号列表算作轮次标记 | 排除规则只认紧邻前缀 | 先整段剔除“设计卡 + 条款号列表”再匹配 | 根本：单一正则定义 | case26 |
| A-fast 告知 #1 铁律 5 刹车口径比铁律宽 | 提示词与铁律不同句 | 刹车句改为铁律原句 | 根本：唯一一处常量 | case25 |
| A-fast #2 修复提示在 worktree 里不好用 | 提示命令写法 | 两处改为直接调 `tsc` | 根本 | preflight 用例、真实钩子 |
| A-gate 11(e) 断言过宽 | 测试断言可被计数行假满足 | 断言逐条归类与计数 | 根本 | case11(e)、撤回变异 |

**结论：** 上表 9 行全部关闭；根本 9 / 补丁 0 / 临时措施 0。本单不改 `compiler/src/`，补丁指标只做对照（见“验证”）。无需更新台账。

## 做了什么

1. **规则（`docs/rules/`）：** 协作规范 §4 增“开工前勘误”“开跑前待用户确认标记”两条与起草自查第 7 项；实施 SOP §4.2 增“确认项分两节写”；验收 SOP §3 增临时克隆口径、§5 改为五项（增“运行期对抗夹具前置校验”与“特例优先于通则”）、§6.1 增两节处理 / 交接单错漏裁断 / 特例优先三条，并把“编排模式只读说明”里的旧节名改为“## 待用户裁定项”。
2. **提示词（`prompts.ts`）：** 第 0 步写卡 / 核对改两节分法并写明交接单错漏裁断次序；`REWORK_BRAKE` 改为“同一根因类连续两轮复发，或上一轮修复引入了新缺陷（修一破一）”。
3. **开跑前拦截：** `store.ts` 新增 `findUnconfirmedPreRunMarkers`，`validateBatchDir` 与 `doPending` 调用；`BlockInfo.keepPrestartChecks`。
4. **决策单同步：** `DecisionLogEntry.choiceLabel`；`doPrepare` 的 `adoptPendingDecisions`；`decidedNotesForAccept(t, wt)`。
5. **搭车：** `preflight.ts` 两处修复提示改用常量 `TOOLS_TSC_FIX`；`patch_census.py` 增 `DESIGN_REF`；A-gate 11(e) 断言改为“逐条归类 + 计数行数值”；编排设计文档正文四处与修改日志一行。

**对齐基准：** 实施期间 A2（`T-20261127-formal-a2-pipeline-gates`）合入 `develop`（`d98d45b2`），同时 `develop` 经 `pull -r` 把开工基点链 `b212b4e6` → `793ab1fd` 重写为 `4eac0e5d` → `45d42c21`。按交接单“若 A2 先合入，先对齐基准”，起初把 `develop` 合并进本分支（`4b1eca23`，唯一冲突在编排设计文档修改日志，两行都保留）；随后 `preflight` 第 5 项指出旧基点提交 `b212b4e6` 落在 `merge-base..HEAD` 里（直接合入会把重写前的重复提交带进 `develop`），于是把本单提交改为在 `45d42c21` 上线性重放（本地未推送分支，旧提交只留在 reflog）。重放后第二个提交的 tree 与 `4b1eca23` 完全相同（`789d0d63`）。合并后相对 `develop` 的增删行与合并前相对开工基点的增删行逐行一致（`tools`、`docs/rules`、`docs/design`、`patch_census.py`，各 486 行）。

## 提交

| 提交 | 内容 |
| :-- | :-- |
| `fb69fdcd` | `feat(orchestrator)`：实现、单测、`patch_census.py`、编排设计文档 |
| `3e46d388` | `docs(rules)`：三份 SOP（tree `789d0d63`，下称“代码终态”） |
| （本提交） | `docs(tasks)`：任务日志与完成情况汇总 |

查询：`git log --grep='^Task: T-20261128-orch-wave1-friction'`。

## 验证

### G2 先红（实现前，起点 `793ab1fd` 的实现 + 新用例）

- `orchestrator_v1_1_test.ts`：172 过 / **30 红**（新增 case23～26 与改写的 case21 两条）。
- `preflight_hooks_tickets_test.ts`：120 过 / **3 红**（2 条新增修复提示断言；另 1 条是新用例引用了尚不存在的 `choiceLabel`，导致临时仓库里的类型检查失败）。
- A-gate 11(e) 是断言收紧，实现本来正确，不产生红格；用下面的撤回变异确认。

### 提交态实测（代码终态 `3e46d388`，含 A2；实测时的提交是同 tree 的 `4b1eca23`）

| 项 | 结果 |
| :-- | :-- |
| `tsc -p tools/tsconfig.json --noEmit`（导出副本） | 退出码 0 |
| `orchestrator_v1_test.ts`（导出副本） | 238 / 238 |
| `orchestrator_v1_1_test.ts`（导出副本） | 202 / 202 |
| `preflight_hooks_tickets_test.ts`（导出副本） | 159 / 159 |
| `regress.ts`（导出副本，不带 `--full`） | 42 / 42 |
| `regress.ts --catalog` | 309 / 309 一致 |
| 临时克隆 `orchestrator.ts status` | 退出码 0 |
| 临时克隆 `orchestrator.ts validate B-20261127-formal-b1-gc-rc-guard` | 退出码 0，通过（0 误报） |
| 临时克隆 `core.hooksPath=tools/githooks`，真实 `git commit` 带 `tools/` 类型错误 | 退出码 1 拒绝，提示 `修复：node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`，无 `npm run typecheck` |
| 同上，改好后再提交 | 退出码 0 |

- 对齐基准前（旧提交 `dfb72f37`）也实测过同一组（`v1` 212 / 212、`v1_1` 202 / 202、`preflight` 123 / 123、`regress` 42 / 42、`--catalog` 一致、CLI 与钩子同结果）。
- 历史兼容：case23 扫仓内全部批次 `batch.json` 指向的现存交接单，0 误报（含本单交接单自身）。
- 未跑 `formal_check_test.ts`（本单没改 `tools/formal_check.ts`）；`--full` / `--with-cli` 未跑（交接单不要求）；改动不触及检查器 / `jrt`，未跑 `fuzz` 与 `impact_scan`。

### `patch_census.py` 对照（`compiler/`）

| 脚本 / 树 | S | F | T | R | W | K | G |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| 旧脚本 / `develop` | 54 | 22 | 7 | 283 | 113 | 38 | 9 |
| 新脚本 / `develop` | 54 | 22 | 7 | 283 | 113 | 38 | 9 |
| 新脚本 / `3e46d388` | 54 | 22 | 7 | 283 | 113 | 38 | 9 |

旧、新脚本在 `develop` 上整表逐行一致：现有代码里没有命中新排除形式的行，本次修改只影响以后写的注释。

### 撤回变异（代码终态 tree `789d0d63` 的导出副本，每刀只改一处，只跑相关用例组）

| 刀 | 变异 | 结果 |
| :-- | :-- | :-- |
| 11(e) 新断言 | `gates.ts` 把“不稳定”归类改成 `new` | **红** 1 条（A-gate (e)） |
| 11(e) 旧断言对照 | 同上，断言换回 `includes("不稳定")` | 全绿（25 / 25）：旧断言确实抓不到 |
| M1 | `doPending` 不拦截 | 红 12 |
| M2 | `doPrepare` 不同步决策单 | 红 5 |
| M3 | 忽略 `keepPrestartChecks` | 红 1 |
| M4 | `validateBatchDir` 不报标记 | 红 2 |
| M5 | `patch_census` 不剔除条款号列表 | 红 1 |
| M6 | 决策单不存在也给“详见” | 红 1 |
| M7 | 不忽略行内代码 | 红 2 |
| M8 | 不忽略围栏代码块 | 红 3 |

### 仓库门禁

### 收口复跑（`2c71c4b7`）

- `node tools/preflight.ts --task T-20261128-orch-wave1-friction --base develop`：退出码 0（第 1～5 项 PASS，第 6～9 项按触点 SKIP）；4 条 `[WARN]` 是历史批次 `plan.md` 状态与权威来源不一致，与本单无关。
- `node compiler/tools/docs_audit.ts`：失效链接 0 个（166 个文件）。
- `2c71c4b7` 相对代码终态 tree 只多本任务日志与交接单汇总两个文件。

## 没做 / 交接

- 没推送、没合入。下一步交 `claude-acceptance` 独立验收；验收通过后由用户合入 `develop`，并在 `docs/plan/todo.md` 勾选两项。
- 交接单范围内没有缩减项。

## 需留意事项（告知）

1. **合入时机：** 2026-11-28 自检时主工作区 `.orchestrator/runtime/` 8 条记录没有 `running`，无编排器进程；开工时 `status` 只列 `B-20261127-formal-b1-gc-rc-guard`（未运行）。合入前请再确认一次。
2. **请验收线确认的实现口径**（交接单没写细节）：
   - `NEED_USER_CONFIRM` 在围栏代码块与**行内代码**里都忽略，其余位置出现即命中（含正文行尾写法）；未闭合围栏按普通文本；
   - 确认节标题按四种写法精确匹配，另放行尾随“（…）”“：…”；节内 `*` / `+` / 数字列表的空框也算未勾选。写成别的标题（如“## 待用户确认项”）不拦截；
   - 新增 `BlockInfo.keepPrestartChecks`：本拦截拍板续跑时重新检查标记，且不置 `prestartApproved`，免得确认标记顺带跳过二级分支预检；
   - `retry` 清掉 `choiceLabel`。
3. **拦截范围：** 只在 `PENDING` 阶段查基准上的交接单；已过 `PENDING` 的任务不再检查。`validate` 查批次内全部任务（含已完成的），当前 0 命中。拦截后的默认动作里没有“强行开工”选项。
4. **旧设计卡节名：** 核对提示词现在认“## 待用户裁定项”，仍写旧名“## 待裁定项”的在途设计卡会被按缺节退回补写（`MINOR_FIX`）。自检时无在跑批次。
5. **`PENDING` 阶段拍板的交接单记录：** 决策单原文现在会进任务分支，但交接单里的“## 人工决策记录”段仍只在有 worktree 时追加（既有行为，本单没改）。
6. **`patch_census` 仍计入的写法：** 条款号列表在“；”“：”处结束，`compiler/` 现有的“设计卡 §2.7.2；R4 …”这类注释照旧计入 `R`（交接单列的分隔符不含分号）。
7. **没改的旧命令提法：** `tools/README.md`、`tools/tsconfig.json` 注释与编排设计 §6.2 仍写 `cd tools && npm run typecheck`；交接单只要求改两处修复提示。
8. **临时克隆跑 `status`：** 新克隆缺状态缓存与分支，会把 `B-20261122-d209-trial` 显示为排队中；对齐前的开工基点 `793ab1fd` 上结果相同，与本单无关。验收线按新口径用临时克隆时会看到。

## 流程摩擦

1. 协作规范 §4“文档不删除、不改写”与本单要求“用户拍板后移除标记或勾选 `[x]`”冲突；本单把这两类标记的改动写成明确例外。
2. 交接单把注释标记称为“独立注释标记”，没说引用示例怎么处理；本单交接单自身在行内代码里引用了该标记，按字面匹配会拦住自己，实现里忽略行内代码。
3. 交接单建议的 11(e) 断言片段 `→ **不稳定**` 与实际标签“不稳定（待验侧不复现）”对不上，按完整标签断言。
4. 实施期间 `develop` 经 `pull -r` 重写了开工基点并合入同改 `tools/` 的 A2：需中途对齐基准、全套门禁重跑一遍；用合并方式对齐时旧基点提交会留在范围内被 `preflight` 第 5 项拦下，只能改为线性重放。
