# T-20261209-v0-2-friction 独立验收报告（`v0.2` 出口流程摩擦收口）

- **验收人：** `agy-acceptance`（手动模式独立验收，异构复核 `claude-code` 实现）
- **日期：** 2026-12-09
- **验收对象：** 分支 `T-20261209-v0-2-friction` @ `f3559375`（主体提交 `1b0fd071`、夹具补正与任务日志 `229259fe`、交接汇总与追记 `fe632569`/`3cb39f06`/`f3559375`；基线 `develop` `e3a6c6dc`，共改动 26 个文件，未改 `compiler/src/`、`library/`、`runtime/` 与规范卷正文）
- **交接单：** [`docs/handoff/T-20261209-v0-2-friction.md`](../handoff/T-20261209-v0-2-friction.md)
- **任务日志：** [`docs/log/tasks/T-20261209-v0-2-friction.md`](../log/tasks/T-20261209-v0-2-friction.md)
- **复测方式：** 全程在 `git archive f3559375` / `git archive e3a6c6dc` 干净导出副本及 `git clone --shared` 临时克隆上执行，测完已清理临时目录。

---

## 结论

**退回返工（1 轮局部小修）。**

本单整体架构清晰、门禁全绿、用户 2026-12-09 三项裁定与主要工具能力均已落地；但独立逐行审查与边界盲测检出 **3 项本单引入的确定缺陷**，须由实施方修复并复测后复核：

1. **`docs/tests/patch_census.py` `RTAG` 误排除 2 条真实验收轮次标记（触发交接单「需要停下来问」第 1 条且日志差额核对结论不实）**：新正则把全角破折号 `—`（U+2014）放入负向后瞻 `(?<![-–—~～\w])`，导致 `compiler/src/verify/decl_check/check.ts:3060`（`——R5-B8/Q2`）与 `compiler/src/verify/decl_check/compat.ts:95`（`——R5-M3`）两条真实验收轮次标记被误排除。实测 34 行差额中仅 32 行为规范卷引用，2 行为真实轮次标记。
2. **`docs/design/specs/proposal/README.md` 提案总表主表 3 行重复追加“已验收”**：`develop` 基线主表中的 `P-36`、`P-38`、`P-40` 行尾原本已有验收线写入的 `→ **已验收（报告 …）**`，本单再次追加后，`P-40` 变成完全相同的两遍叠加（`→ **已验收（报告 2026-12-07_p40_u32_hash_acceptance.md）** → **已验收（报告 2026-12-07_p40_u32_hash_acceptance.md）**`），`P-36` / `P-38` 亦叠写同一报告名。
3. **`tools/lib/handoff_check.ts` 围栏代码块长度未按 CommonMark 匹配，四反引号围栏内嵌三反引号时反相吞掉后续全部正文**：第 238–239 行将开围栏截断为前 3 个字符（`fm[1]!.slice(0, 3)`），导致四反引号围栏（```` ````markdown ````）内的三反引号（```` ``` ````）提前关围栏，而真正的闭合四反引号反而重新打开围栏，使之后所有正文行的路径与诊断名检查静默失效（H01b 实测复现）。

---

## 1. 导出副本门禁与确定性事实实测

全部在 `f3559375` 导出副本或临时克隆上独立实测：

| 检查项 | 命令与对象 | 实测结果 |
| :--- | :--- | :--- |
| 全量回归（常规验收档） | `cd compiler && node tools/regress.ts --full --fast`（导出副本） | **50 / 50 通过 + `E16x` ✅**（331.3s，并发 2；`E16` 3216 条 `run 3194/3194`、`E16x` 2 遍 + CLI 16 条差异 0、`E19` tsc 0 错、`E23` 健全性 0/0 审计 0、`E24` 健全性 0/0 审计 0、`E42` `formal_lags=0`、`E48` 11/11、`E49` 13/13、`E50` 通过） |
| 回测清单覆盖 | `cd compiler && node tools/regress.ts --catalog`（导出副本） | **314 / 314 ID 一致** |
| 提交前查漏 | `node tools/preflight.ts --task T-20261209-v0-2-friction --base develop`（临时克隆） | **退出码 0**（74.5s；8 项 PASS、第 7 项台账与第 9 项 `formal/` SKIP） |
| 全仓诊断影响面 | `preflight` 第 6 项 `impact_scan`（`e3a6c6dc` vs `f3559375`） | **可比文件 8849 个，0 变化** |
| `tools` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | **0 错误**（退出码 0） |
| `tools` 全量单测 | `cd tools && npm test`（临时克隆） | **17 / 17 文件通过**（末尾输出 `== 汇总：通过 17 个文件`；`v0_2_friction_test.ts` **25 / 25**） |
| 文档与体积审计 | `node compiler/tools/docs_audit.ts`（导出副本） | **失效链接 0 个（257 文件）**；`AGENTS.md` 5.7 KB（≤ 8.0 KB）、`MEMORY.md` 18.9 KB（≤ 40.0 KB） |
| `patch_census` 双目录 | 新脚本 vs 旧脚本对 `f3559375/compiler` 与 `e3a6c6dc/compiler` | 新脚本合计 `S=79 F=29 T=5 R=209 W=122 K=47 G=12`（较基线净变化 0）；与旧脚本 `R=243` 差额 **34 行**（**逐行核对发现 2 行误排除**，见下节 H04） |
| 新种子 `fuzz` | — | 不适用（本单未改动 `compiler/src/` 检查器或 `jrt`） |

**实施日志数字核对（铁律 7）：**
- `regress` 50/50、`--catalog` 314/314、`tsc` 0 错、`tools npm test` 17/17、`v0_2_friction_test` 25/25、`docs_audit` 失效链接 0、`preflight` 退出码 0 均完全可复现；
- `handoff_check` 扫 2026-12-02 起 60 张交接单：实测 25 张共 **71 条**（`base 28 / diag 7 / path 36`），较任务日志报的 69 条（`base 27 / diag 6 / path 36`）多出 2 条，系后续交接单「完成情况汇总」第 112 行自述举例引入的 `E0348_INVALID_LVALUE` 与 `--base origin/develop`，可解释；
- `patch_census` 日志称“差额 34 行逐行列出，均为 `R0 §n` / `R02` / `R03 §` 章节引用”**与实测不符**：实际包含 2 条被误排除的真实轮次标记（`check.ts:3060`、`compat.ts:95`）。

---

## 2. 边界盲测与真实入口验证（留出探针 H01–H05）

本单不改编译器语言前端/检查器，按[验收 SOP](../rules/acceptance_sop.md) §3 映射为纯工具/脚本的环境与边界盲测及真实 CLI / Git 钩子实测（语言检查器五维 1–5 本身不适用，因无 `compiler/src/` 改动）：

| 编号 | 盲测内容与入口 | 实测结果 | 判定 |
| :-: | :--- | :--- | :-: |
| **H01** | 真实 CLI `node tools/handoff_check.ts` 批量扫描 2026-12-02 起全部 60 张交接单（含 `--json`）、未知参数 `--unknown`、不存在文件 | 60 份扫描退出 1，命中 25 份共 71 条（`base 28 / diag 7 / path 36`）；未知参数与缺失文件均退出 2 | 通过 |
| **H01b** | `checkHandoffText` 围栏与语法边界：`~~~` 围栏、四反引号围栏内嵌三反引号、`--base=origin/develop`、退役诊断名 | `~~~` 围栏与 `--base=` 正常；**但四反引号围栏内的三反引号提前关闭围栏，随后真正的 ` ```` ` 被当成新开围栏，导致第 10–13 行正文（`tools/real_missing.ts`、`E0202_ARENA_INVALIDATION` 等）全部静默漏报** | **不通过（缺陷 3）** |
| **H02** | 真实 CLI `node tools/orchestrator.ts validate` 跑近期 5 个批次 + `validateBatchWarnings` 边界（任务级 `override` 致 `compiler` 工作流同模型族、交接单发现 >5 条截断、`fuzz_seeds.json` 非法 JSON） | 近期 5 批次均退出 0、无新增误报；边界探针中 `override` 同族（`同一模型族（gemini）`）、7 条发现截断为 5 条 + 汇总行、非法 JSON 预警均命中 | 通过 |
| **H03** | 真实 Git `pre-commit` 钩子端到端实测（临时克隆切 `orch/T-20261209-v0-2-friction-acc` 分支、配置 `core.hooksPath=tools/githooks`）：① 修改 `u32_hash_contract_proposal.md` 的 `- **状态` 卷首行提交；② 修改 `- **级别**` 正文行提交 | ① 真实 `git commit` **放行（退出 0）**；② 真实 `git commit` **拒绝（退出 1，打印验收可写范围清单）** | 通过 |
| **H04** | `patch_census.py` `RTAG` 34 行差额全量逐行核对（对比 `develop` 旧正则 vs 本单新正则） | 34 行差额中 32 行为 `R0 §n` / `R02` / `R03` / `R05` 规范卷引用；**2 行为真实验收轮次标记被中文破折号 `—` 误排除**：`src/verify/decl_check/check.ts:3060`（`——R5-B8/Q2`）与 `src/verify/decl_check/compat.ts:95`（`——R5-M3`） | **不通过（缺陷 1）** |
| **H05** | ① 注入 `GIT_CONFIG_COUNT=1 / core.hooksPath=/nonexistent` 对照跑基线 vs 本单 `orchestrator_std_factory_test.ts`；② `exec_tests.ts` `JENNY_EXEC_ONLY` 匹配与零匹配；③ `tools/package.json` `npm test` 模拟失败文件打印汇总与退出码 | ① 基线 13 通过 1 失败，本单 **14 / 14 通过**；② `JENNY_EXEC_ONLY=D148` 跑 3 条跳 198 条，不匹配子串 0 条退出 1；③ 模拟 1 过 1 败打印 `== 汇总：通过 1 个文件` / `== 失败 tools/tests/b_fail_test.ts` 且退出码 1 | 通过 |

---

## 3. 撤回变异验证（4 刀独立实测，均在 `/tmp` 副本执行）

| 刀号 | 撤回目标 | 运行套件 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **WM1** | `tools/orchestrator/accept_rules.ts` 撤回 `- ` 状态行放行（还原 `/^> \*\*状态/`） | `node tools/tests/v0_2_friction_test.ts` | **精准变红**（24 passed, 1 failed：`卷首“- **状态”列表格式的状态行追加已验收：放行`） |
| **WM2** | `tools/orchestrator/store.ts` 禁用 `compiler` 工作流同模型族预警分支 | `node tools/tests/v0_2_friction_test.ts` | **精准变红**（24 passed, 1 failed：`compiler 工作流实施线与验收线同模型族：预警（不阻塞）`） |
| **WM3** | `tools/lib/handoff_check.ts` 禁用 `HANDOFF_CREATE_HINT` 新建豁免 | `node tools/tests/v0_2_friction_test.ts` | **精准变红**（24 passed, 1 failed：`同一行写“新建”的路径不报；占位符路径不报；本单任务 ID 路径不报`） |
| **WM4** | `docs/tests/patch_census.py` 回退 `RTAG` 为旧正则 | `node tools/tests/v0_2_friction_test.ts` | **精准变红**（24 passed, 1 failed：`R 列只计真正的验收轮次标记（2 行），不计 R01–R17 / R03 § / R08 § 卷号`） |

---

## 4. 修法性质独立判定

- **工具与提示词（F1–F3、F9、F11–F13、F15、F28–F31，12 项）**：均为**根本解决**（统一规则定义于 `tools/lib/handoff_check.ts`、`tools/orchestrator/accept_rules.ts`、`tools/orchestrator/store.ts`、`tools/orchestrator/prompts.ts`、`docs/tests/patch_census.py`、`compiler/tests/runtime/exec_tests.ts`、`tools/tests/orchestrator_std_factory_test.ts`、`tools/package.json`），无旁路补丁，无新增 `TEMP(Txx)`。其中 F1（围栏匹配）与 F28（`—` 负向后瞻）存在局部边界 bug，待本轮返工修正。
- **规则与 SOP 补缺（F4–F8、F10、F16–F27，18 项）**：均为**文档/规则补缺**，与用户 2026-12-09 三项裁定一致，跨文件口径对齐。
- **提案状态与环境回填（F14、F32，2 项）**：一次性回填/更正。`P-36` / `P-40` 卷首状态行及总表第二张表 `P-36` 行回填准确，`MEMORY.md` §5 实测工具链信息准确；`proposal/README.md` 主表三行重复追加属实施失误，待本轮返工清理。

---

## 5. 必改清单（返工要求）

请实施方在当前分支 `T-20261209-v0-2-friction` 原地修复以下 3 项，并在交接单文末追加 `## 完成情况汇总（返工）`（注意标题须含“完成情况汇总”，供 `preflight` 第 2 项识别）：

1. **修正 `docs/tests/patch_census.py` `RTAG` 正则并补测试与日志实测**：
   - 从负向后瞻 `(?<![-–—~～\w])` 移除全角破折号 `—`（U+2014），仅保留区间符号 `(?<![-–~～\w])`，使 `check.ts:3060`（`——R5-B8/Q2`）与 `compat.ts:95`（`——R5-M3`）恢复计入 R 列；
   - 在 `tools/tests/v0_2_friction_test.ts` [5] 补充含中文破折号引出轮次标记（如 `// 说明——R5-B8`）仍照计的断言；
   - 复跑双目录 `patch_census.py` 并核实差额 32 行全为规范卷引用（R 列 `243 → 211`），同步更正任务日志里的数字。
2. **清理 `docs/design/specs/proposal/README.md` 主表重复追加的“已验收”**：
   - `P-40` 主表行去掉重复的第二遍 `→ **已验收（报告 2026-12-07_p40_u32_hash_acceptance.md）**`；
   - `P-36`、`P-38` 主表行原本已带 `→ **已验收（报告 …）**`，去掉同报告名的重复叠写（如需注明 Phase 1.1 / 全案两步，可在不重复报告名的前提下合并表述，或保留原主表行仅保留第二张表与卷首状态行回填）。
3. **修复 `tools/lib/handoff_check.ts` 围栏代码块长度匹配并补单测**：
   - 按 CommonMark 规则记录完整开围栏长度与字符（如 ```` ```` ```` 长度 4），闭合行须为同字符、长度 `>=` 开围栏且行尾仅有空白（不含 info string），禁止四反引号围栏被内部三反引号提前关闭而反相吞掉后续正文；
   - 在 `tools/tests/v0_2_friction_test.ts` [1] 补充四反引号围栏内嵌三反引号 + 围栏后紧跟非法路径与诊断名的回归断言。

返工完成后请复跑 `tsc -p tools/tsconfig.json --noEmit`、`tools/tests/v0_2_friction_test.ts`、`node compiler/tools/docs_audit.ts` 与 `node tools/preflight.ts --task T-20261209-v0-2-friction --base develop`（未改编译器与语料，复核时验收线按需做定点复测）。

---

## 需留意事项（告知）

- `handoff_check` 现有设计中，`HANDOFF_CREATE_HINT` 是整行豁免（同一行同时出现“新建”词与另一个写错的旧路径时，旧路径也会被豁免），且 `./tools/...` 带 `./` 前缀的路径目前不匹配 `HANDOFF_PATH_ROOTS`。这两项属压误报的可接受取舍，不列为本轮返工必改项，留待后续按真实误报/漏报率决定是否细化。
- `tools/tests/orchestrator_std_factory_test.ts` 在基线注入 `GIT_CONFIG_*` 失败时（13 通过 1 失败），其进程退出码仍为 0（基线既有测试脚本未在 `failed > 0` 时 `process.exit(1)`，非本单引入，留供后续顺手补齐）。
- 本单未涉及台账条目关闭或推进，未修改 `docs/ledger/`（`D436` 仅作“不在本单”引用）。

## 流程摩擦

无。
