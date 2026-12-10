# T-20261201-orch-std-2a-context-packer：`Orch-Std-2a` 一次性上下文打包器、连围栏保行号脱敏与黑盒摘要格式化器

- **来自 / 交给：** agy-code（起草）→ agy-code → claude-acceptance（独立验收）
- **执行模式：** **手动单，不走编排**（属于 `tools/orchestrator/` 自身扩展切片，独立 worktree 执行，完成后移交 `claude-acceptance` 独立验收）。
- **所属计划：** [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（`v3` 定稿）§1.2、§2.3.1、§2.3.2、§4.2 `Orch-Std-2a`、§5 `FC-1`～`FC-3`。
- **结构设计卡：** 不适用（纯函数新模块，不改既有文件，不触发[实施 SOP](../rules/implementation_sop.md) §4.2）。
- **分支和起点：** 从最新 `develop` 创建独立分支 `T-20261201-orch-std-2a-context-packer`。
- **工作位置：** 独立 worktree（如 `<worktrees>/jenny/T-20261201-orch-std-2a-context-packer`），严禁触碰主工作区。
- **并行边界：** 本单**只新建** `tools/orchestrator/context_packer.ts` 与 `tools/tests/context_packer_test.ts`，不修改任何既有文件——与 [`T-20261201-orch-std-1-schema-ledger`](./T-20261201-orch-std-1-schema-ledger.md)、主线 `S2.6-1` 及 `B3` **100% 零文件重叠，现在可与 `Orch-Std-1` 同时并行开工**。后续 `Orch-Std-2b` 在 `Orch-Std-1` 与本单均合入后起草。
- **落地的提案：** 无。

## 用户已定（Q1 / Q3 / Q4 拍板结论，直接执行）

1. **连围栏置空保行号（`R1` + `FC-2`）**：剥离 `.jni` 中的 `jenny_test` 时，将起始围栏行、内部所有行及闭合围栏行**一并替换为空字符串 `""`（保留原有的 `\n` 换行符总数不变）**，使编译器 [`extractSegments()`](../../compiler/src/frontend/fence_extractor.ts) 对脱敏后文本返回的 `jenny_test` 段数严格为 **`0`**，同时所有 `jenny_decl` 段行号与原版 **1:1 严格一致**。
2. **双出口诚实上报协议（`Q1`）**：静态系统提示词明确禁止模型读取、搜索或访问任何外部文件与仓库路径，并提供双出口：① 正常完稿输出单个 ```` ```jenny ```` 完整 `.jn` 代码块；② 若遇到打包上下文缺失、契约矛盾或规范摩擦，不强求硬凑完稿，直接输出单个 ```` ```json report_issue ```` 代码块（`kind: "CONTEXT_GAP" | "CONTRACT_CONFLICT" | "SPEC_FRICTION"`、`missing_or_conflict`、`detail`）。
3. **揭盲黑盒失败摘要格式（`Q3` + `FC-3`）**：首期固定格式为 **`断言 #<序号>（被测函数 <fn_name>）：<fail | fault | violation | leak | timeout>`**，严格抹去 `.jni` 文件路径、行号、列号、具体测试输入实参与期望值。
4. **前缀双档位（`Q4`）**：支持 `"full_skill"`（注入完整 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) + `references/memory_domains.md` + `references/builtins_and_stdlib.md`）与 `"syntax_card"`（仅注入 [`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)）两档，并计算静态前缀的 SHA-256（`prefixSha256`）。

## 1. 必读

- [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.3.1、§2.3.2、§5 `FC-1`～`FC-3`。
- [`compiler/src/frontend/fence_extractor.ts`](../../compiler/src/frontend/fence_extractor.ts)（围栏开启/闭合反引号长度配对规则与 `extractSegments`）。
- [`compiler/src/check_file.ts`](../../compiler/src/check_file.ts)（`--ai-json` 输出结构：`segments[].diagnostics` 与 `pairedDiagnostics`）与 [`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)（`check --ai-json`、`run --json` 输出形状）。
- [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts) 与 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml)（模块名与源文件路径映射）。

## 2. 要做什么

新建零第三方依赖、兼容 `tools/tsconfig.json`（`erasableSyntaxOnly`、`verbatimModuleSyntax`）的模块 `tools/orchestrator/context_packer.ts`，导出以下固定契约供后续 `Orch-Std-2b` 直接消费：

### 2.1 蓝图校验与连围栏保行号脱敏（`FC-1`、`FC-2`）

1. **`validateBlueprintFile(jniText: string, filePath: string): { ok: true; declSegments: number; testSegments: number } | { ok: false; reason: string }`**
   - 调用 `extractSegments(jniText, filePath)`：存在围栏诊断（如未闭合围栏）、非空 `jenny_decl`/`jenny` 段数 `< 1`、或非空 `jenny_test` 段数 `< 1` 时一律失败关闭（`FC-1`）。
2. **`stripJennyTestPreserveLines(jniText: string, filePath?: string): { stripped: string; removedSegments: number; lineCount: number }`**
   - 归一化 CRLF 为 `\n` 后按与 `fence_extractor.ts` 完全一致的开启/闭合反引号计数规则（闭合反引号数 `>=` 开启反引号数；忽略非 `jenny_test` 代码块内部的反引号）扫描全文：
     - 凡命中 `jenny_test` 围栏块，将其开启行、内部所有行、闭合行全部置为 `""`；
     - 若遇到未闭合 `jenny_test` 围栏，直接抛错（绝不静默截断或漏剥离！）；
   - **出口硬校验（`FC-2`）**：断言 `stripped.split("\n").length === normalizedLines.length`，且 `extractSegments(stripped, filePath ?? "target.jni")` 的 `diagnostics.length === 0`、`segments.filter(s => s.fenceKind === "jenny_test").length === 0`，同时每个保留 `jenny_decl` 段的 `lineOffset` 与剥离前逐段严格相等。

### 2.2 上游可达声明提取与三层 ContextPack 组装

1. **`collectReachableDepDeclarations(repoRoot: string, targetModule: string): readonly DepDeclarationEntry[]`**
   - 给定 `targetModule`（如 `"library/std/mem"` 或子模块茎），解析目标 `.jni` 声明段中的 `import` 语句（可复用编译器轻量词法/解析器 `parseTokens` 提取 `ModuleFile.imports`）；
   - 对照 `Tapestry.toml` / 包目录定位直接引用的同包或 `std` 上游 `.jni`（排除目标自身，不含任何 `.jn` 实现、不含未引用的兄弟模块），对每个上游 `.jni` 执行 `stripJennyTestPreserveLines` 后按模块路径字典序稳定返回。
2. **`buildModuleContextPack(opts: { repoRoot: string; targetModule: string; prefixTier?: "full_skill" | "syntax_card" }): ModuleContextPack`**
   - 构建静态 `systemPrompt`（含 Q1 禁止外部文件访问指令、双出口代码块协议 + 对应档位的 Skill/语法卡全文）与动态 `userPrompt`（按序拼接可达依赖脱敏 `.jni` 与目标模块脱敏 `.jni`），计算 `prefixSha256`（对 `systemPrompt` 求 SHA-256 hex）；
   - **返回前二次 `FC-2` 反向扫描**：对 `userPrompt` 中嵌入的目标与依赖 `.jni` 内容复验 `jenny_test` 段为 `0`，否则抛错熔断。

### 2.3 模型回复解析、`--ai-json` 双段诊断合并与揭盲黑盒摘要（`Q1`、`S2`、`S9`、`Q3`、`FC-3`）

1. **`parseCoderReply(rawText: string): ParsedCoderReply`**
   - 精确区分三类输出：
     - `{ kind: "code", jnCode: string }`：含唯一 ```` ```jenny ````（或无语言标签但仅单个代码块且非 `report_issue`）实现块；
     - `{ kind: "report_issue", issueKind: "CONTEXT_GAP" | "CONTRACT_CONFLICT" | "SPEC_FRICTION", missingOrConflict: string, detail: string }`：提取 ```` ```json report_issue ````（兼容 ```` ```report_issue ```` 或含上述三字段的单个 `json` 围栏块），校验枚举值合法且字段非空；
     - `{ kind: "malformed", reason: string }`：空回复、同时包含代码与 `report_issue`、包含多个 `jenny` 块或字段缺失。
2. **`mergeAiJsonDiagnostics(aiJsonStdout: string, jnSource?: string): MergedCheckFeedback`**
   - 解析 `jenny check <mod>.jn --ai-json` 的 JSON 输出，合并 `segments[].diagnostics`（当前 `.jn` 段）与顶层 `pairedDiagnostics`（配对 `.jni` 一致性诊断如 `E0107`/`E0108`/`E05xx`）；
   - 分别统计 `errorCount`、`warningCount`、`errorCodes`、`warningCodes`；生成 `shouldHeal = errorCount > 0`（纯警告 `errorCount === 0 && warningCount > 0` 时 `shouldHeal === false`，对应 `S2`）以及带行号源码上下文切片与 `fixRecipe` 的紧凑修复提示文本 `healPrompt`。
3. **`formatBlindTestFailureSummary(runJsonStdout: string, originalJniText: string, jniPath?: string): BlindTestSummary`**
   - 解析 `jenny run <mod>.jni --strict-handles --json` 输出的 `outcomes`；对非 `"pass"` 项，通过解析 `originalJniText` 的 `jenny_test` 段 AST（结合声明段导出的顶层函数/类型名集合，提取该测试项或单行断言中调用的目标被测函数名；无法唯一归属时回退为 `"<模块入口>"`），生成固定黑盒行：`断言 #<1-based 序号>（被测函数 <fn_name>）：<kind>`；
   - **内建防泄题自检（`FC-3`）**：校验生成的摘要中不包含 `.jni` 路径、`:行:列` 坐标或 `jenny_test` 原始断言表达式文本。

### 2.4 单元测试（`tools/tests/context_packer_test.ts`）

覆盖至少以下场景：
1. `stripJennyTestPreserveLines`：多段交错 `jenny_decl` / `jenny_test`、四反引号外层围栏内含三反引号、CRLF 输入、未闭合 `jenny_test` 围栏抛错；验证剥离前后总行数相等、`extractSegments` 返回 `0` 个 `jenny_test` 段、全部 `jenny_decl` 段 `lineOffset` 1:1 不变；
2. `validateBlueprintFile`：空 `jenny_decl` 或无 `jenny_test` 均拒绝，真实 `library/std/math.jni` 与 `library/std/mem.jni` 通过；
3. `buildModuleContextPack`：在真实仓库 `library/std/` 模块（及带 `import` 的临时包夹具）上验证 `"full_skill"` vs `"syntax_card"` 前缀切换、同档位跨模块 `prefixSha256` 逐字节恒定、无关兄弟模块未被打入；
4. `parseCoderReply`：`code`、`report_issue` 三种 `issueKind`、多代码块冲突/字段缺失 `malformed` 全分支；
5. `mergeAiJsonDiagnostics`：仅 `.jn` 报错、仅 `pairedDiagnostics` 报错、双侧同报、以及“0 错误 + 有警告时 `shouldHeal === false`”；
6. `formatBlindTestFailureSummary`：构造含私密字面量（如 `"SECRET_MAGIC_4291"`、边界常数 `-9223372036854775808`、文件路径 `library/std/foo.jni:88:5`）的隐藏测试失败输出，强制断言生成的摘要含被测函数名与失败种类，且**零命中**上述任何私密字面量、路径与行列号。

## 3. 不做什么

- 不修改任何既有仓库文件（零修改 `types.ts`、`state_machine.ts`、`compiler/`、`library/`）。
- 不发起网络请求或子进程调用（本单全部为纯内存/纯文件系统只读函数，子进程自愈环归 `Orch-Std-2b`）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 发现 `jenny check --ai-json` 或 `jenny run --json` 的真实输出字段与上述解析预期不符且需要改动 `compiler/src/` 才能拿到配对诊断或测试结果。

## 5. 完成标准

1. **类型检查与单测全绿**：
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` `0` 错误；
   - `node tools/tests/context_packer_test.ts` 全部通过，且既有 `tools/tests/*_test.ts` 全绿。
2. **仓库门禁**：
   - `git diff --name-status develop` 仅含新增的 `tools/orchestrator/context_packer.ts`、`tools/tests/context_packer_test.ts`、本交接单与本单任务日志；
   - 四个真值源 `*-check` 零漂移；
   - `node tools/preflight.ts --task T-20261201-orch-std-2a-context-packer --base develop --skip-impact --skip-census` 退出码 `0`。
3. **闭环**：补全 `docs/log/tasks/T-20261201-orch-std-2a-context-packer.md`（含 `## 需留意事项（告知）` 与 `## 流程摩擦`），在本交接单末尾追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`），提交至分支 `T-20261201-orch-std-2a-context-packer`（不推送），报请 `claude-acceptance` 独立验收。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行方：** agy-code
- **分支 / 工作树：** `T-20261201-orch-std-2a-context-packer`（独立 worktree `F:/projects/.worktrees/jenny/T-20261201-orch-std-2a-context-packer`）
- **实现提交：** `6c28f1b0`
- **交付物（零修改任何既有源码文件）：**
  - 新建 [`tools/orchestrator/context_packer.ts`](../../tools/orchestrator/context_packer.ts)：导出 `validateBlueprintFile`、`stripJennyTestPreserveLines`、`collectReachableDepDeclarations`、`buildModuleContextPack`、`parseCoderReply`、`mergeAiJsonDiagnostics`、`formatBlindTestFailureSummary` 全部 7 项契约与类型定义，零第三方依赖，内建 `FC-1`、`FC-2`、`FC-3` 失败关闭防线；
  - 新建 [`tools/tests/context_packer_test.ts`](../../tools/tests/context_packer_test.ts)：覆盖 §2.4 全部 6 大场景及对抗边界共 59 项断言；
  - 补全任务日志 [`docs/log/tasks/T-20261201-orch-std-2a-context-packer.md`](../log/tasks/T-20261201-orch-std-2a-context-packer.md)。
- **实测结果：**
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：0 错误（退出码 `0`）；
  - `node tools/tests/context_packer_test.ts`：59 通过 / 0 失败（退出码 `0`）；
  - 四个真值源 `*-check`（`grammar-check`、`diag-check`、`attr-check`、`builtin-check`）：全部退出码 `0`，零漂移；
  - 临时副本 3 刀撤回变异（`R1/FC-2` 留围栏行、`S2` 警告触发自愈、`FC-3` 摘要混入 `detail`）：3/3 击杀；
  - 既有 `tools/tests/*_test.ts` 在 Windows 主机：`tickets_parse_test.ts`（17/17）与 `ledger_seq_test.ts`（14/14）全绿；其余 4 套含既有 POSIX/Linux 依赖，请 `claude-acceptance` 在 Linux 验收环境复跑确认零回归。
- **下一步：** 移交 `claude-acceptance` 独立验收（未推送分支，主工作区未触碰）。

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** agy-acceptance，2026-12-01
- **依据：** 隔离克隆副本实测 `tsc` `0` 错误、`context_packer_test.ts` `59/59`、`preflight.ts` 退出码 `0`、撤回变异 `M1`～`M4` `4/4` 击杀，五维留出探针 `H01`～`H07`、`H10` 通过；但真实编译器 `jenny.ts run --json` 对抗探针检出 `formatBlindTestFailureSummary` 两处缺陷：① `R1`（`H08`）：`extractFailLineFromDetail` 未校验 `@<file>:<line>:<col>` 是否属于目标 `.jni`，当 `.jn` 实现第 `L` 行发生运行期故障（如除零）且与 `.jni` `test` 块第 `L` 行碰撞时，误将 `.jni` 同行无辜函数 `safe_fn` 当成故障被测函数上报；② `R2`（`H09`）：`assertBlindSummaryNoLeak` 直接拿含固定中文模板的整段 `summaryText` 扫 `testLiterals` / `testSourceLines`，导致常规中文测试名（如 `test "验收测试"`、`test "被测函数"`）连全绿通过也误抛 `FC-3 防泄题熔断` 异常，分行书写的被测函数名同样误触熔断。请按验收报告 [`docs/tests/2026-12-01_orch_std_2a_context_packer_acceptance.md`](../tests/2026-12-01_orch_std_2a_context_packer_acceptance.md) §5 必改清单 `R1`～`R2` 在同分支完成 1 轮局部返工。

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行方：** agy-code
- **返工实现提交：** `7b7efcf0`（同分支 `T-20261201-orch-std-2a-context-packer`，仅修改本单新建的 `tools/orchestrator/context_packer.ts` 与 `tools/tests/context_packer_test.ts`，零修改任何既有文件）
- **根因修复（对应验收报告 §5 `R1`～`R2`）：**
  1. **`R1`（`H08`，根本解决）**：抽取单一路径身份校验函数 `isSameJniSiteFile(siteFile, targetJniPath, hasKnownTargetPath)` 供 `extractFailLineFromDetail` 与 `extractLineFromOutcomeName` 共用，仅当 `@<file>:<line>[:<col>]` 为 `.jni` 且与目标蓝图指向同一文件时才按行定位，`.jn` 与其他模块 `.jni` 一律返回 `null` 落入块级被调目标汇总（多函数块安全回退 `<模块入口>`，单函数块归属该函数）。
  2. **`R2`（`H09`，根本解决）**：移除 `isAllowedSummaryToken` 豁免补丁，升级 `assertBlindSummaryNoLeak` 为**结构化白名单骨架校验 + 残余文本防泄题双锁**——全局硬拦 `.jni`/`.jn` 路径与 `:\d+` 坐标，逐行验证固定输出句式与槽位白名单，仅对剥离固定模板与认证槽位后的残余文本扫 `testSourceLines`/`testLiterals` 并拒绝任何非空残余。
- **返工实测结果：**
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：`0` 错误（退出码 `0`）；
  - `node tools/tests/context_packer_test.ts`：**`64 / 64` 通过**（新增 `6.11`～`6.15` 覆盖 `R1`/`R2`，先红复现后转绿）；
  - 真实 `node compiler/src/jenny.ts run --strict-handles --json` 子进程复验：`REAL_H08`（回退 `<模块入口>`）、`REAL_H09_FAIL`（归属 `helper_fn`）、`REAL_H09_PASS`（`2/2` 全绿零误报）全部通过；
  - 临时副本 5 刀撤回变异（`M1`～`M5`，含 `M4` 混入 `detail` 与 `M5` 跳过跨文件校验）：**`5 / 5` 击杀**；
  - `tickets_parse_test.ts`（`17/17`）、`ledger_seq_test.ts`（`14/14`）通过。
- **下一步：** 移交独立验收复核（分支未推送，主工作区未触碰）。

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-12-01
- **依据：** 隔离克隆副本实测 `tsc` `0` 错误、`context_packer_test.ts` `64/64`、`regress.ts --catalog` `309/309`、`preflight.ts` 退出码 `0`；首轮必改项 `R1`（`isSameJniSiteFile` 跨文件点位身份核验）与 `R2`（`assertBlindSummaryNoLeak` 结构化句式骨架与残余文本防泄题双锁，移除 `isAllowedSummaryToken` 补丁）均按根本方案闭环；首轮 + 二轮共 13 组独立留出探针 `H01`～`H13`（含真实 `jenny.ts check/run` 子进程、后缀路径欺骗、多 `@` 点位与模板重合中文块名）`13/13` 全过，6 刀撤回变异 `M1`～`M6` `6/6` 精准击杀。详见复核报告 [`docs/tests/2026-12-01_orch_std_2a_context_packer_acceptance_rework.md`](../tests/2026-12-01_orch_std_2a_context_packer_acceptance_rework.md)。
