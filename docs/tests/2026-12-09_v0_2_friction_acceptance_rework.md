# T-20261209-v0-2-friction 返工复核报告（`v0.2` 出口流程摩擦收口）

- **验收人：** `agy-acceptance`（手动模式独立验收，返工复核轮 1）
- **日期：** 2026-12-09
- **验收对象：** 分支 `T-20261209-v0-2-friction` @ `8f4b5101`（返工修复提交 `4441e1fa`、返工交接汇总 `6bb0b183`/`8f4b5101`；相对首轮退回提交 `7398d152` 仅改 6 个文档/工具/测试文件，未改 `compiler/`、`library/`、`runtime/` 与现行规范卷正文；基线 `develop` `e3a6c6dc`）
- **首轮报告：** [`2026-12-09_v0_2_friction_acceptance.md`](./2026-12-09_v0_2_friction_acceptance.md)（退回返工，必改清单 1～3）
- **交接单：** [`docs/handoff/T-20261209-v0-2-friction.md`](../handoff/T-20261209-v0-2-friction.md)
- **任务日志：** [`docs/log/tasks/T-20261209-v0-2-friction.md`](../log/tasks/T-20261209-v0-2-friction.md)
- **复测方式：** 全程在 `git archive 8f4b5101` / `git archive e3a6c6dc` 干净导出副本及 `git clone --shared` 临时克隆上执行，测完已清理临时目录。

---

## 结论

**已验收。**

首轮退回的 3 项必改清单均已根本修复并通过独立复核与撤回变异验证，首轮已通过项无回退。分支已具备由用户合入 `develop` 的条件。

---

## 1. 必改清单逐项复核

| 编号 | 首轮退回问题 | 返工修法与实测核验 | 修法性质 | 判定 |
| :-: | :--- | :--- | :---: | :-: |
| **1** | `docs/tests/patch_census.py` `RTAG` 含全角破折号 `—` 误排除 `check.ts:3060`（`——R5-B8/Q2`）与 `compat.ts:95`（`——R5-M3`） | `RTAG` 改为 `(?<![-–~～\w])(?!R0[1-9]\b)R[0-9]+(-[A-Z][0-9]+)?\b(?!\s*§)`；导出副本逐行核对旧/新正则在 `FILES + decl_check_split_files` 中的全部差额：**243 → 211（净差 32 行，0 新增）**，`check.ts` 恢复 26、`compat.ts` 恢复 9，32/32 行全部为 `R0 §n` / `R02` / `R03` / `R05` 规范卷引用，零误排除；`v0_2_friction_test.ts` [5] 已补 `——R5-B8/Q2` 照计断言（R=3） | 根本 | **通过** |
| **2** | `docs/design/specs/proposal/README.md` 主表 `P-36`/`P-38`/`P-40` 重复追加“已验收” | 核对 `git diff develop..8f4b5101 -- docs/design/specs/proposal/README.md`：主表 3 行完全恢复为 `develop` 基线单条已验收，净改动仅保留第 123 行第二张表 `P-36` 的 Phase 1.1 已验收补记；`P-36` 与 `P-40` 卷首 `- **状态` 补记完好保留 | 一次性更正 | **通过** |
| **3** | `tools/lib/handoff_check.ts` 围栏截断为 3 字符，四反引号围栏内嵌三反引号时反相吞掉后续正文 | 改为记录 `{ ch, len }` 完整开围栏，反引号开围栏信息串含反引号时不误判为围栏（CommonMark 规则），闭合行要求同字符、长度 `>= fence.len` 且尾随仅空白；`v0_2_friction_test.ts` [1] 补 2 条回归断言（四反引号内嵌三反引号 + 波浪线围栏尾随文本/异字符/更长闭合）；首轮失败探针 **H01b 复测通过**（同时覆盖 ` ```foo``` ` 行内三反引号不误开围栏） | 根本 | **通过** |

---

## 2. 导出副本门禁与复测实测

确认 `git diff f3559375..8f4b5101 -- compiler/ library/ runtime/` 为空（与首轮导出副本实测 `regress --full --fast` 50/50 + `E16x` 差异 0、`--catalog` 314/314 相比零改动）。返工提交态 `8f4b5101` 实测如下：

| 检查项 | 命令与对象 | 实测结果 |
| :--- | :--- | :--- |
| `compiler/` 等受影响路径增量 | `git diff f3559375..8f4b5101 -- compiler/ library/ runtime/` | **0 改动**（首轮 `regress --full --fast` 50/50 + `E16x` ✅、`--catalog` 314/314 继续有效） |
| `tools` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | **0 错误**（退出码 0） |
| 本单专项单测 | `node tools/tests/v0_2_friction_test.ts`（导出副本） | **27 / 27 通过**（含返工新增 2 条围栏断言及 `——R5-B8` 断言） |
| 关联编排单测 | `node tools/tests/orchestrator_v1_1_test.ts`（导出副本） | **242 / 242 通过**（7.6s） |
| 提交前查漏 | `node tools/preflight.ts --task T-20261209-v0-2-friction --base develop`（临时克隆） | **退出码 0**（75.3s；8 项 PASS、第 7/9 项 SKIP；`impact_scan` 8849 文件 0 变化；`patch_census` 合计 `S=79 F=29 T=5 R=211 W=122 K=47 G=12`） |
| 文档与体积审计 | `node compiler/tools/docs_audit.ts`（导出副本） | **失效链接 0 个（257 文件）**；`AGENTS.md` 5.7 KB、`MEMORY.md` 18.9 KB |
| 真实 CLI 复扫 | `node tools/handoff_check.ts` 扫 2026-12-02 起 60 张交接单（导出副本） | 命中 25 张共 71 条（`base 28 / diag 7 / path 36`），围栏修正后无新增历史误报 |

---

## 3. 返工新增撤回变异验证（2 刀，`/tmp` 副本执行）

| 刀号 | 撤回目标 | 运行套件 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **WM5** | `docs/tests/patch_census.py` `RTAG` 重新加回全角破折号 `—`（U+2014） | `node tools/tests/v0_2_friction_test.ts` | **精准变红**（26 passed, 1 failed：`R 列只计真正的验收轮次标记（3 行，含全角破折号后的 R5-B8）…`） |
| **WM6** | `tools/lib/handoff_check.ts` 闭合围栏长度条件改回 `>= 3` | `node tools/tests/v0_2_friction_test.ts` | **精准变红**（25 passed, 2 failed：两条围栏长度回归断言均红） |

---

## 4. 整单修法性质最终汇总

- **根本解决（12 项）：** F1–F3（`handoff_check` 含返工围栏修正）、F9（`seed_range` 预警）、F11–F13（验收钩子与收尾提示词）、F15（`compiler` 同族预警）、F28（`patch_census` `RTAG` 含返工破折号修正）、F29（`JENNY_EXEC_ONLY`）、F30（`std_factory_test` `GIT_CONFIG_*` 隔离）、F31（`npm test` 汇总）；无补丁，无新增临时措施 `TEMP(Txx)`。
- **规则/SOP 补缺（18 项）：** F4–F8、F10、F16–F27（含用户 2026-12-09 三项裁定）。
- **一次性回填/更正（2 项）：** F14（`P-36`/`P-40` 卷首 `- **状态` 与第二张表 `P-36` 回填）、F32（`MEMORY.md` §5 工具链现状）。
- **台账/提案/待办收尾：** 本单无关闭或推进的台账条目（`D436` 仅作不在本单引用），`docs/plan/todo.md` 无对应待办行，提案回填已在本单内复核无误。

---

## 需留意事项（告知）

- 实施方任务日志与返工汇总将 `patch_census` 差额表述为“32 个标记、28 行”；验收线在导出副本按 `FILES + decl_check_split_files` 逐行复核，实测为 **32 行（每行 1 处，共 32 个标记：`jrt.ts` 24、`gen.ts` 4、`ctfe.ts` 1、`decl_rules.ts` 2、`type_utils.ts` 1）**，合计 R 列 `243 → 211` 且 32 行全为规范卷引用，纯属实施方手算行数小出入（漏数 `decl_check/` 4 行），不影响口径正确性，在此记实。
- `tools/lib/handoff_check.ts` 闭合围栏正则为 `[ \t]*$`（未含 `\r?`），本仓库统一 LF 换行无影响；若未来在 Windows CRLF 文本上调用可顺手放宽为 `\s*$`。

## 流程摩擦

无。
