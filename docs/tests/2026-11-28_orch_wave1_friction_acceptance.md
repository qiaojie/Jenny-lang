# T-20261128-orch-wave1-friction 独立验收报告（Wave 1 出口流程摩擦收口与编排器 / SOP 小修）

- **验收线：** `claude-acceptance`（手动单），2026-11-28
- **验收对象：** 分支 `T-20261128-orch-wave1-friction` @ `eaad0c72`（代码终态 `3e46d388`，其后两笔只改任务日志与交接单汇总）；`merge-base` = 当前 `develop` @ `45d42c21`，无需对齐
- **交接单：** [`docs/handoff/T-20261128-orch-wave1-friction.md`](../handoff/T-20261128-orch-wave1-friction.md)；任务日志：[`docs/log/tasks/T-20261128-orch-wave1-friction.md`](../log/tasks/T-20261128-orch-wave1-friction.md)
- **结论：** **已验收**（3 条告知，无必改项）

---

## 1. 门禁实测（全部为验收线在 `eaad0c72` 上的实测）

导出副本 = `git archive eaad0c72` 解压 + 补链 `compiler/node_modules`；需要 `.git` 的项目用 `git clone --shared -b T-20261128-orch-wave1-friction` 临时克隆（按本单新增的验收 SOP §3 口径）。

| 项 | 位置 | 结果 | 与实施日志 |
| :-- | :-- | :-- | :-- |
| `tsc -p tools/tsconfig.json --noEmit` | 导出副本 | 退出码 0 | 一致 |
| `orchestrator_v1_test.ts` | 导出副本 | 238 / 238 | 一致 |
| `orchestrator_v1_1_test.ts` | 导出副本 | 202 / 202 | 一致 |
| `preflight_hooks_tickets_test.ts` | 导出副本 | 159 / 159 | 一致 |
| `regress.ts`（不带 `--full`，交接单完成标准 4 口径） | 导出副本 | 42 / 42（E42 `formal_lags=10`，与基线同） | 一致 |
| `regress.ts --catalog` | 导出副本 | 309 / 309 一致 | 一致 |
| `patch_census.py`（新脚本 / 旧脚本，`eaad0c72` 对 `45d42c21` 两个解压目录） | 导出副本 | 合计均为 S 54 / F 22 / T 7 / **R 283** / W 113 / K 38 / G 9；本单不改 `compiler/`，增量 0 | 一致 |
| `preflight.ts --task T-20261128-orch-wave1-friction --base develop` | 临时克隆 | 退出码 0（1～5 PASS，6～9 按触点 SKIP；4 条历史批次 `plan.md` 状态 WARN 与本单无关） | 一致 |
| `docs_audit.ts` | 临时克隆 | 失效链接 0 个（166 个文件） | 一致 |
| 真实 CLI `orchestrator.ts status` | 临时克隆 | 退出码 0；`B-20261122-d209-trial` 显示排队（新克隆无状态缓存，实施日志告知 8 已说明） | 一致 |
| 真实 CLI `orchestrator.ts validate B-20261127-formal-b1-gc-rc-guard` | 临时克隆 | 退出码 0，通过 | 一致 |
| 真实 CLI `validate` 反向：在该批次交接单末尾追加 `## 开跑前待用户确认` + `- [ ] …` | 临时克隆 | 退出码 1，点名交接单路径、行号与命中项；改为 `- [x]` 后退出码 0 | 验收线新增 |
| 真实钩子：`core.hooksPath=tools/githooks`，暂存 `tools/` 类型错误后真实 `git commit` | 临时克隆 | 退出码 1，提示 `修复：node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`，输出不含 `npm run typecheck`；改好后提交退出码 0 | 一致 |

未跑：`--full` / `--with-cli`（交接单不要求；本单不触及 `state_reset.ts` 等触发文件）、`impact_scan` 与 `fuzz`（不触及检查器 / `jrt` / `library/` / 规范）、`formal_check`（不触及 `formal/`）。

**合入时机核对：** 主工作区 `.orchestrator/runtime/` 8 条记录无 `running`，`pgrep` 无 `orchestrator.ts` 进程。

## 2. 改动审阅与修法性质（逐项独立判定）

| 交接单项 | 改动 | 判定 | 规则唯一定义处 |
| :-- | :-- | :-- | :-- |
| 1.1 交接单勘误通道 | 协作规范 §4 “开工前勘误”“开跑前待用户确认标记”、起草自查第 7 项；验收 SOP §6.1 裁断次序 | **根本**（规则缺口在唯一定义处补齐） | `agent_collaboration.md` §4、`acceptance_sop.md` §6.1 |
| 1.2 设计卡两节 | 实施 SOP §4.2 “确认项分两节写”；验收 SOP §6.1 同口径；编排模式只读说明旧节名同步改名 | **根本** | `implementation_sop.md` §4.2 |
| 1.3 验收 SOP 三口径 | §5 第 4 条与 §6.1 “特例优先于通则”；§5 新增第 5 项运行期夹具前置校验（与实施 SOP G2 ③ 对称）；§3 临时克隆口径 | **根本** | `acceptance_sop.md` §3 / §5 / §6.1 |
| 2.1 第 0 步提示词 | `promptStep0Impl` 3b、`promptStep0Review` 两节分法 + 交接单错漏裁断；保留“严禁借 step0_notes 新增语义”原句 | **根本**（提示词与 SOP 同口径，SOP 为准） | `prompts.ts` |
| 2.2 `REWORK_BRAKE` | 与铁律 5 原句对齐，删去“与此前任一轮属同一根因类” | **根本**（唯一常量） | `prompts.ts` `REWORK_BRAKE` |
| 3 开跑前确认拦截 | `store.ts` 纯函数 `findUnconfirmedPreRunMarkers`，`validateBatchDir` 与 `doPending` 共用；`doPending` 读**基准**上的交接单；`BlockInfo.keepPrestartChecks` 使该拦截拍板续跑时重新检查、不置 `prestartApproved` | **根本**（单点判定，两处调用；无新增平行状态表。`keepPrestartChecks` 是挂起记录上的续跑语义字段，防止确认类拍板顺带跳过二级分支预检，属失败关闭补强而非特判） | `store.ts` `findUnconfirmedPreRunMarkers` |
| 4 决策原文同步 | `DecisionLogEntry.choiceLabel`（`applyDecision` 写入，`retry` / 自动收口清除）；`doPrepare` 的 `adoptPendingDecisions` 把 `.orchestrator/pending/` 决策单补进 worktree 并随 `PREPARE →` 那次状态提交；`decidedNotesForAccept(t, wt)` 内联标签、只在文件存在时给“详见” | **根本**（改在建 worktree 的唯一入口，根因与交接单定位一致） | `state_machine.ts` `doPrepare` / `decidedNotesForAccept` |
| 5.1 修复提示 | 两处改用常量 `TOOLS_TSC_FIX` | **根本**（单一常量） | `preflight.ts` `TOOLS_TSC_FIX` |
| 5.2 `patch_census` R 列 | `DESIGN_REF` 先把“设计卡 + 条款号列表”整段替换再匹配 `ROUND`；原 `RTAG` 的两个“设计卡”负向后顾被它取代 | **根本**（单一正则定义） | `patch_census.py` `DESIGN_REF` |
| 5.3 A-gate 11(e) | 断言改为“defect_1 归类为 `不稳定（待验侧不复现）`”+“计数行 `不稳定 1`” | **根本**（断言不再能被计数行“不稳定 0”假满足） | `orchestrator_v1_test.ts` case11 |

**修法性质汇总：** 根本 10 / 补丁 0 / 临时措施 0；与实施方自报（9 行修复表全根本）一致。无新增 `TEMP(`，台账未改动，`patch_census` 增量 0。

**“不做什么”核对：** `compiler/`、`library/`、规范卷、`AGENTS.md`、`accept_rules.ts`、`gates.ts` 均零改动；设计文档只改 `agent_orchestrator_design.md` 正文四处与修改日志一行（交接单允许的“简短同步”）。

**请验收线确认的实现口径（任务日志“需留意事项”第 2 条）——验收线逐条答复：**

1. 行内代码里的 `<!-- NEED_USER_CONFIRM -->` 也忽略：**同意**。本单交接单与协作规范都在行内代码里引用该标记，不忽略会自拦；协作规范已同步写明“围栏代码块与行内代码里的示例不计”。未闭合围栏按正文处理属失败关闭方向。
2. 标题允许尾随“（…）”“：…”，节内 `*` / `+` / 数字列表空框也算：**同意**。只扩大拦截面、不放宽，且协作规范已写明标题尾注规则；近似标题（如“## 待用户确认项”）不拦截与交接单列举的四种写法一致。
3. `keepPrestartChecks`：**同意**，见上表第 3 行。
4. `retry` 清 `choiceLabel`：**同意**，避免 hold 时的标签残留到“retry”记录上（case24 已锁）。

## 3. 撤回变异（验收线自选 6 刀，与实施方 M1–M8 刀口不重复；每刀只动一处，跑 `orchestrator_v1_1_test.ts`）

| 刀 | 变异 | 结果 |
| :-- | :-- | :-- |
| MA | `findUnconfirmedPreRunMarkers` 删去“遇同级或更高级标题结束本节” | **红** 2（`## 节内 ### 子节仍属本节…`、`### 节到同级或更高级标题为止`） |
| MB | 节标题正则删去“开跑前待用户确认”分支 | **红** 18（含 `validateBatchDir` 与真实 CLI `validate` 两条） |
| MC | `doPrepare` 照常复制决策单，但不把路径传给 `transition` 提交 | **红** 1（`决策单随 PREPARE 迁出那次状态提交入库`） |
| MD | `decidedNotesForAccept` 不输出 `choiceLabel` | **红** 2 |
| ME | 未勾选项正则只认 `-` 列表 | **红** 1（`* 与数字列表也命中`） |
| MF | `REWORK_BRAKE` 换回旧句“本轮返工的问题与此前任一轮属同一根因类、同类问题连续两轮复发…” | **红** 1 |

实施方报告的 M1–M8 与 11(e) 新旧断言对照未逐刀复跑（以上 6 刀已独立覆盖同一批新增逻辑的不同分支）；11(e) 新断言的锁定力由 case11 代码审阅确认（正则锁定逐条归类标签 + 计数行数值）。

## 4. 留出探针（工具类任务映射为环境与边界盲测）

脚本入库：[`2026-11-28_orch_wave1_friction_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_orch_wave1_friction_probes/)。

**`probe_markers.ts`（H01–H30，直接调用 `findUnconfirmedPreRunMarkers`）：29 格全部符合期望，1 格记录。**

| 格 | 构造 | 期望 / 实测 |
| :-- | :-- | :-- |
| H01 / H07 / H27 | 独立行、无空格 `<!--NEED_USER_CONFIRM-->`、正文行尾注释 | 命中 / 命中 |
| H02 / H03 / H17 / H29 | 反引号围栏、波浪号围栏、四反引号包三反引号、波浪号围栏内含反引号行 | 不命中 / 不命中 |
| H04 / H05 / H06 | 单 / 双反引号行内代码；行内代码 + 同行真标记 | 不命中、不命中、命中 / 一致 |
| H08 / H09 | 开跑前节 `- [ ]`；`- [x]` 与 `- [X]` | 命中、不命中 / 一致 |
| H10 / H11 / H12 / H13 | 节被同级标题结束；`###` 节被 `##` 结束；`####` / `###` 子标题仍在节内 | 0、0、1、1 / 一致 |
| H14 / H23 / H24 / H25 | `## 用户已定` 下空框；`####` 级；“待用户确认项”近似标题；节外空框 | 均不命中 / 一致 |
| H15 / H16 | 围栏内的节标题与空框；节内围栏示例 | 均不命中 / 一致 |
| H18 / H19 | CRLF；未闭合围栏后的标记（失败关闭） | 命中 / 命中 |
| H20 / H21 / H22 / H28 | 缩进 / 数字 / `*` / `+` 列表（4 项）；标题尾注“（…）”“：…”；空框与注释同一行 | 4、1、1、1（不重复报） / 一致 |
| H26 | 空文本 | 0 / 0 |
| H30（记录） | 节内引用块 `> - [ ] a` | 实测 0（不拦截；交接单未要求，见告知 2） |
| 普查 | 导出副本全部 `docs/handoff/*.md` | 命中 0 |
| 普查 | 全部批次 `batch.json` 指向的 32 份交接单 | 命中 0（交接单“历史兼容性 0 误报”要求成立） |

**`probe_census.py`（27 例，直接调用新脚本的 `DESIGN_REF` / `ROUND`）：全部符合期望。** 不计：`设计卡 §5.1、R3`、`设计卡 R1～R5`、`设计卡（R1、R2）`、`设计卡 §4.1 R1/R2`、`设计卡§5.1、R3`（无空格）、`/* 设计卡 R1、R2 */`、`设计卡 R1, R3`、`设计卡 3.2、R4`、`设计卡 R1-R5`、`设计卡 FC3、R2`、`P20-R1`；计入：`// R3:`、`// R15-B4`、`// 复验`、`// 验收 B2`、`// 验收修复`、`/* R7 */`、`设计卡 R2；R4`（分号截断）、`设计卡 R2 修复 R4`、`设计卡 R2、复验`、`设计卡（R1）R3:`（闭括号后无列表标点）、`设计卡 R1，R2 两轮后 R3:`、`设计卡 R1 R3`（空格不是列表分隔）、行尾 `// R4 遗留`、`设计卡 R1、R2；验收修复`。

**真实入口：** 见 §1 表中 `validate` 正反向与真实钩子两行。

## 5. 结论

- **结论：已验收。** 交接单“要做什么”1～5 全部落实，“完成标准”1～5 经验收线实测复现（数字与实施日志逐项一致）；“需要停下来问”三条均未触发（历史交接单 0 命中；新增导入只有 `state_machine.ts → store.ts` 既有方向，未引入循环；case24 的 `doPrepare` 同步与 `plan_sync` 提交共存无冲突）。
- 修法性质：根本 10 / 补丁 0 / 临时措施 0；`patch_census` 增量 0。
- 后续：由用户合入 `develop`，并按交接单在 `docs/plan/todo.md` 勾选 Wave 1 流程摩擦与 A-gate 11(e) 两项。

## 需留意事项（告知）

1. **旧命令提法残留（范围外，未改属交接单口径）：** `tools/tsconfig.json` 第 4 行注释、`tools/README.md` 第 319 行、`agent_orchestrator_design.md` 第 408 行仍写 `cd tools && npm run typecheck`；交接单只要求改两处修复提示。建议下次工具单顺手统一，不单独开单。
2. **拦截面边界：** 节内写在引用块里的空框（`> - [ ] …`）不拦截（H30）；节标题只认四种写法（加尾注）。协作规范已写明标记的规范写法，按规范写即被拦截，暂不需要扩面。
3. **旧节名“## 待裁定项”：** 提示词改认“## 待用户裁定项”后，仍按旧名写的设计卡会被第 0 步核对按缺节退回（`MINOR_FIX`）。现存写旧名的交接单 `T-20261128-jrt-slot-family-tags` 已验收收尾，当前无在途单受影响；以后起草交接单请用新节名。

## 流程摩擦

1. 按本单新增的验收 SOP §3 用 `git clone --shared -b <分支>` 临时克隆跑 `preflight --base develop` 时，克隆里没有本地 `develop` 分支，需先 `git branch -f develop origin/develop`（另需补链 `compiler/node_modules` 并写进 `.git/info/exclude`）；§3 新口径没写这两步。
