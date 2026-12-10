# T-20261201-orch-std-2a-context-packer：`Orch-Std-2a` 一次性上下文打包器、连围栏保行号脱敏与黑盒摘要格式化器

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `6c28f1b0`（初版）、`7b7efcf0`（返工 1：`R1` + `R2` 根治）（分支 `T-20261201-orch-std-2a-context-packer`，独立 worktree `F:/projects/.worktrees/jenny/T-20261201-orch-std-2a-context-packer`，起点 `develop @ 68f452cc`）
- **所属计划：** [`2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（v3 定稿）§1.2、§2.3.1、§2.3.2、§4.2 `Orch-Std-2a`、§5 `FC-1`～`FC-3`
- **交接单：** [`T-20261201-orch-std-2a-context-packer.md`](../../handoff/T-20261201-orch-std-2a-context-packer.md)

## 短计划（G0 / G1）

- **目标**：新建零第三方依赖、兼容 `tools/tsconfig.json`（`strict`、`erasableSyntaxOnly`、`verbatimModuleSyntax`）的纯内存 / 只读文件系统模块 `tools/orchestrator/context_packer.ts` 与配套单元测试 `tools/tests/context_packer_test.ts`，导出 7 项固定契约：
  1. `validateBlueprintFile`（`FC-1` 防空壳蓝图）
  2. `stripJennyTestPreserveLines`（`R1` + `FC-2` 连围栏置空保行号）
  3. `collectReachableDepDeclarations`（按目标 `.jni` 声明段 `import` 裁剪上游 `.jni` 脱敏声明）
  4. `buildModuleContextPack`（`Q1` 双出口协议 + `Q4` 双档位静态前缀与 `prefixSha256` + 返回前二次 `FC-2` 反向扫描）
  5. `parseCoderReply`（`code` / `report_issue` / `malformed` 三态精确解析）
  6. `mergeAiJsonDiagnostics`（`S2` 仅 `errorCount > 0` 触发自愈 + `S9` 合并 `fenceDiagnostics`、`segments[].diagnostics` 与 `pairedDiagnostics`）
  7. `formatBlindTestFailureSummary`（`Q3` 固定黑盒格式 + `FC-3` 出口防泄题强制自检）
- **不做**：不修改任何既有仓库文件（零修改 `types.ts`、`state_machine.ts`、`compiler/`、`library/`）；不发起网络请求或子进程调用；无需更新台账。
- **G0 基线实测**：
  - `develop @ 68f452cc`，独立 worktree 干净；
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 退出码 `0`；
  - 实测 `node compiler/src/jenny.ts check library/std/math/mod.jn --ai-json` 与 `node compiler/src/jenny.ts run library/std/math/mod.jni --strict-handles --json`，确认真实输出结构与交接单及计划预期一致（未触发 `NEED_HUMAN`）。

## 过程记录（G2 / G3）

- **G2 先红**：先编写占位桩与完整 6 大场景单测 `tools/tests/context_packer_test.ts`，实测 `tsc` 0 错误、测试 0 通过 / 6 组失败（全部跑红）。
- **G3 实现**：完成 `tools/orchestrator/context_packer.ts`（1509 行）并扩充对抗单测至 59 项断言（901 行）：
  1. `stripJennyTestPreserveLines` 严格复用与 `compiler/src/frontend/fence_extractor.ts` 同源的围栏起止匹配规则（闭合反引号数 `>=` 开启数、忽略非 `jenny_test` 围栏内部反引号、覆盖大小写 `JENNY_TEST` 与 `fragment`），未闭合围栏直接抛错，出口用 `extractSegments` 硬校验总行数不变、`diagnostics.length === 0`、`jenny_test` 段数为 `0`、全部 `jenny_decl` 段 `lineOffset` / `fenceLine` / `code` 1:1 严格一致；
  2. `collectReachableDepDeclarations` 与 `buildModuleContextPack` 兼容 `<stem>.jni` 与 `<dir>/mod.jni` 布局（如 `"library/std/math"` 与 `"library/std/math/mod"`），仅解析声明段 `import`（忽略 `jenny_test` 内 `import`），支持同包、`[modules]` 显式路径、`[dependencies]` 本地路径包与 `std`，排除目标自身与无关兄弟模块，绝不读 `.jn`；返回前对每份依赖、目标文本与整段 `userPrompt` 执行二次 `FC-2` 反向扫描；
  3. `formatBlindTestFailureSummary` 在自对抗测试中发现并根治了两处边界问题：① `extractFailLineFromDetail` 正则原贪婪吞掉 `@path:line:col` 中的行号只留列号，改为优先显式匹配 `@<path>:<line>:<col>` 并在 `findInnermostStmtAtLine` 中递归穿透 `IfExpr` / `MatchExpr` / `CatchExpr` 与 `block.tail`；② `assertBlindSummaryNoLeak` 对白名单声明符号与种类词免误报，避免 `test "RingBuffer.push"` 或 `test "fail"` 误触发泄题自检。
- **修法性质**：根本解决（纯函数新模块，单一规则定义与失败关闭出口自检；不适用 `patch_census`）。

## 验证（G4 提交态自检）

- **类型检查**：`node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` → 退出码 `0`（0 错误）。
- **本单单测**：`node tools/tests/context_packer_test.ts` → **59 通过，0 失败**（退出码 `0`）。
- **四个真值源 `*-check`**：`grammar-check`、`diag-check`、`attr-check`、`builtin-check` → 全部退出码 `0`（零漂移）。
- **撤回变异实验（系统临时副本上执行，工作区零污染）**：3 刀全部击杀（3/3 KILLED）：
  1. `M1_R1_keep_fence_lines`（仅清空 `jenny_test` 内部保留围栏行）→ `exit=1`（组 1、组 3 熔断失败）；
  2. `M2_S2_warn_triggers_heal`（将 `shouldHeal` 改为 `errorCount + warningCount > 0`）→ `exit=1`（5.4 失败）；
  3. `M3_FC3_leak_detail_in_line`（在黑盒摘要行附加原始 `detail`）→ `exit=1`（组 6 熔断失败）。
- **既有 `tools/tests/*_test.ts`（Windows 原生 PowerShell 实测）**：
  - `tickets_parse_test.ts`：17 通过 / 0 失败（退出码 `0`）；
  - `ledger_seq_test.ts`：14 通过 / 0 失败（退出码 `0`）；
  - `orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`（183/211）、`preflight_hooks_tickets_test.ts`、`formal_check_test.ts` 在 Windows 主机因基线既有 POSIX/Linux 工具依赖（`/bin/bash` 路径、`git archive | tar`、POSIX `PATH` 冒号分隔与假 `lake` shell 脚本）存在既有环境失败；本单零修改任何既有文件，请在 Linux 验收环境复跑全套。
- **Preflight 门禁**：待本日志与交接单汇总提交后运行 `node tools/preflight.ts --task T-20261201-orch-std-2a-context-packer --base develop --skip-impact --skip-census` 并核对退出码 `0`（结果见下文提交后复核记录）。

## 没做 / 交接

- **实现提交**：`6c28f1b0`（仅新建 `tools/orchestrator/context_packer.ts` 与 `tools/tests/context_packer_test.ts`，零修改任何既有文件）。
- **未做（按单边界划归下游）**：`runner_chat.ts`、`compiler_loop.ts`、`std_telemetry.ts` 与子进程调用均归 `Orch-Std-2b`，在 `Orch-Std-1` 与本单均合入 `develop` 后起草。
- **G5 移交**：报请 `claude-acceptance` 独立验收（含在 Linux 环境复跑全量 `tools/tests/*_test.ts`）。

## 需留意事项（告知）

1. 交接单 §2.4 第 2 条提及真实文件 `library/std/math.jni` 与 `library/std/mem.jni`，仓库实际布局为 `library/std/math/mod.jni` 与 `library/std/mem/mod.jni`。`resolveTargetJniPath` 已同时兼容 `<dir>`（自动映射 `<dir>/mod.jni`）与 `<stem>`（映射 `<stem>.jni`）两种传参格式，单测直接验证了真实 `library/std/math/mod.jni` 与 `library/std/mem/mod.jni`。
2. 4 套既有测试（`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts`、`formal_check_test.ts`）含既有 Linux/POSIX 路径与工具依赖，在 Windows 原生 PowerShell 上存在环境失败；本单零修改任何既有代码，Linux 验收环境复跑即可确认零回归。

## 流程摩擦

- Windows 主机上 4 套既有编排/预检/形式化测试依赖 POSIX shell、`tar` 与冒号分隔 `PATH`，导致无法在 Windows 原生终端一键跑通全部既有 `tools/tests/*_test.ts`；建议后续另开小单评估是否需要跨平台兼容或在文档中注明仅 Linux 验收环境执行。
- 首轮自测对 `formatBlindTestFailureSummary` 仅采用手写 JSON 桩，未在自测中直接串联真实 `jenny.ts run --json` 子进程，遗漏了 `.jn` 运行期故障行号与 `.jni` 同行碰撞（`H08`）；返工轮已补齐真实子进程复验与单测夹具。

---

## 返工第 1 轮（针对独立验收 `69852adf` 发现 `R1` / `R2`）

- **来源：** [`docs/tests/2026-12-01_orch_std_2a_context_packer_acceptance.md`](../../tests/2026-12-01_orch_std_2a_context_packer_acceptance.md) §5 必改清单 `R1`～`R2`。
- **返工实现提交：** `7b7efcf0`（仅改本单新建的 `tools/orchestrator/context_packer.ts` 与 `tools/tests/context_packer_test.ts`，零修改任何既有文件）。

### 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增单测 | 结论 |
| :--- | :--- | :--- | :--- | :-: | :--- | :-: |
| **`R1`（`H08`）** | 跨文件 `@<site>` 坐标未校验文件身份导致行号张冠李戴 | `extractFailLineFromDetail`（`@<file>:<line>[:<col>]`：同干 `.jn`、其他模块 `.jni`/`.jn`、Windows 盘符与正反斜杠相对/绝对路径）与 `extractLineFromOutcomeName`（单行断言 `<file>:<line>`） | 新增单一文件身份校验函数 `isSameJniSiteFile(siteFile, targetJniPath, hasKnownTargetPath)`：仅当点位文件为 `.jni` 且与目标蓝图指向同一路径（正斜杠+小写归一化相等，或相对/绝对路径按段边界后缀匹配）时才采纳行号；`.jn` 或其他 `.jni` 一律返回 `null`，落入块级被调目标汇总（单函数归该函数，多函数安全回退 `<模块入口>`） | **根本**（唯一路径匹配定义处，无特判） | `6.11`（`.jn` 同行碰撞多函数块）、`6.12`（其他模块 `other/mod.jni` Windows 路径碰撞）、`6.13`（`.jn` 故障落入单函数块） | 已关闭（待复验） |
| **`R2`（`H09`）** | 盲目对含固定中文模板与合法函数槽位的整段 `summaryText` 做子串包含检查 + `name.includes(token)` 豁免补丁 | `assertBlindSummaryNoLeak` 对 4 类 `summaryText` 形态（前置未过 / 含失败项 / 不可执行 / 全通过）的校验 | 删除 `isAllowedSummaryToken` 补丁；改为**结构化白名单骨架校验 + 残余文本防泄题双锁**：① 全局硬拦 `.jni`/`.jn` 路径与 `:\d+` 坐标；② 逐行核验固定句式正则，并验证每条失败行的 `<fn>` ∈ `allowedTargetNames ∪ {"<模块入口>"}`、`<kind>` ∈ `VALID_OUTCOME_KINDS \ {"pass"}`；③ 对剥除固定骨架与认证槽位后的残余文本扫描 `testSourceLines` / `testLiterals` 并拒绝任何非空残余 | **根本**（结构化骨架与白名单槽位天然隔离模板与泄题，消除子串豁免补丁） | `6.14`（`test "验收测试"`/`"全部通过"`/`"被测函数"` 全通过）、`6.15`（中文测试名 + 独立占行 6+ 字符 `helper_fn` 失败） | 已关闭（待复验） |

### 返工 G2 先红与 G4 实测

- **G2 先红**：先追加 `6.11`～`6.15` 单测，实测 `60 通过 / 3 失败`（`6.11` 与 `6.12` 复现误归 `safe_fn`，`6.14` 复现误抛 `FC-3 防泄题熔断`）。
- **G4 实测**：
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：`0` 错误（退出码 `0`）；
  - `node tools/tests/context_packer_test.ts`：**`64 / 64` 通过**（失败 `0`，退出码 `0`）；
  - `node tools/tests/tickets_parse_test.ts`：`17 / 17` 通过（退出码 `0`）；`node tools/tests/ledger_seq_test.ts`：`14 / 14` 通过（退出码 `0`）；
  - **真实 `jenny.ts run --strict-handles --json` 子进程端到端复验**：
    - `REAL_H08`（`.jn` L9 除零与 `.jni` L9 `safe_fn` 行号碰撞）：实得 `断言 #1（被测函数 <模块入口>）：fault`；
    - `REAL_H09_FAIL`（`test "验收测试"` 通过 + `test "被测函数"` 含独立占行 `helper_fn` 失败）：实得 `断言 #2（被测函数 helper_fn）：fail`；
    - `REAL_H09_PASS`（中文测试名全通过）：实得 `黑盒验收测试全部通过（2/2）。`；
  - **临时副本 5 刀撤回变异（`M1`～`M5`）**：**5 / 5 全部击杀（KILLED）**：
    - `M1_R1_keep_fence_lines` → `exit=1`（组 1、3 熔断）
    - `M2_dep_include_test_imports` → `exit=1`（`3.7`/`3.8`/`3.9` 失败）
    - `M3_S2_warn_triggers_heal` → `exit=1`（`5.4` 失败）
    - `M4_FC3_leak_detail` → `exit=1`（组 6 `FC-3` 熔断）
    - `M5_R1_skip_site_file_check` → `exit=1`（`6.11`/`6.12` 失败）
  - **修法性质汇总**：本轮返工共 2 项发现，均为**根本解决**（0 补丁、0 临时措施、`// TEMP` 仍为 0）。
