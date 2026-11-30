# T-20261201-orch-std-2a-context-packer 独立验收报告

- **验收线：** `agy-acceptance`，2026-12-01
- **验收对象：** 分支 `T-20261201-orch-std-2a-context-packer` @ `9f1d01ae`（实现提交 `6c28f1b0`，分支起点 `68f452cc`，对齐最新 `develop` @ `93f1f0b8`）
- **对应交接单：** [`docs/handoff/T-20261201-orch-std-2a-context-packer.md`](../handoff/T-20261201-orch-std-2a-context-packer.md)
- **结论：退回返工**（确定性门禁与撤回变异 `4 / 4` 通过，五维留出探针 `8 / 10` 通过；真实编译器 `jenny.ts run --json` 对抗探针 `H08`、`H09` 实测检出 `formatBlindTestFailureSummary` 两处本单局部缺陷，根因清晰，做 1 轮局部返工）

---

## 1. 隔离副本门禁与确定性指标实测

按 [`acceptance_sop.md`](../rules/acceptance_sop.md) §2～§3，使用 `git clone --shared -b T-20261201-orch-std-2a-context-packer` 导出含 `.git` 的临时隔离副本（同步最新 `develop` @ `93f1f0b8`，测完已销毁），实测如下：

| 检查项 | 隔离副本实测结果 | 实施方自报 | 核对结论 |
| :--- | :--- | :--- | :-: |
| `tsc -p tools/tsconfig.json --noEmit` | **`0` 错误**（退出码 `0`） | `0` 错误 | 一致 ✅ |
| `node tools/tests/context_packer_test.ts` | **`59 / 59` 通过**（失败 `0`） | `59 / 59` 通过 | 一致 ✅ |
| `node tools/tests/tickets_parse_test.ts` | **`17 / 17` 通过**（失败 `0`） | `17 / 17` 通过 | 一致 ✅ |
| `node tools/tests/ledger_seq_test.ts` | **`14 / 14` 通过**（失败 `0`） | `14 / 14` 通过 | 一致 ✅ |
| `node compiler/tools/regress.ts --catalog` | **`309 / 309` 一致**（退出码 `0`） | —（补充核验） | 通过 ✅ |
| `node tools/preflight.ts --task T-20261201-orch-std-2a-context-packer --base develop --skip-impact --skip-census` | **全部通过**（退出码 `0`：第 1 项四大真值源 + `tools` 类型检查 `PASS`，第 2～5 项 `PASS`） | 待提交后复核 | 通过 ✅ |
| 与最新 `develop`（`93f1f0b8` `Orch-Std-1`）试合并 + 联合单测 | **零冲突**，`tsc`、`orch_std_1_schema_test`（`47/47`）、`context_packer_test`（`59/59`）全绿 | —（补充核验） | 通过 ✅ |
| 改动范围核查 | 仅新建 `tools/orchestrator/context_packer.ts`、`tools/tests/context_packer_test.ts` 及本单交接单/日志，`compiler/`、`library/` 零改动 | 零修改既有源码 | 无越界 ✅ |

---

## 2. 撤回变异验证（`M1`～`M4`）

在临时副本逐刀撤回本单核心防线（每次仅改一处），运行 `node tools/tests/context_packer_test.ts` 验证公开单测锁有效性：

| 变异编号 | 撤回位置与变异内容 | 单测退出码与变红断言 | 判定 |
| :-: | :--- | :--- | :-: |
| **`M1`** | `stripJennyTestPreserveLines`：保留起止围栏行，仅清空内部行（`k = i + 1 .. close - 1`） | `exit=1`；组 1、组 3 `FC-2` 检出残留 `jenny_test` 段熔断 | 精准杀伤 ✅ |
| **`M2`** | `parseBlueprintAstSegments`：撤回 `isBlueprintFence` 过滤，混入 `jenny_test` 段内 `import` | `exit=1`；`FAIL 3.7` / `3.8` / `3.9`（未引用的测试侧依赖混入包） | 精准杀伤 ✅ |
| **`M3`** | `mergeAiJsonDiagnostics`：将 `shouldHeal` 改为 `errorCount + warningCount > 0`（撤回 `S2`） | `exit=1`；`FAIL 5.4 0 错误 + 有警告时 shouldHeal 严格为 false（S2）` | 精准杀伤 ✅ |
| **`M4`** | `formatBlindTestFailureSummary`：在黑盒摘要行末拼入原始 `detail` | `exit=1`；组 6 `FC-3` 防泄题熔断拦截 | 精准杀伤 ✅ |

---

## 3. 五维独立留出对抗探针（`H01`～`H10`）

针对围栏边界与真实编译器行号对齐、多包 `Tapestry.toml` 图裁剪、模型双出口畸形回复、真实 `jenny.ts check --ai-json` 子进程闭环、以及真实 `jenny.ts run --strict-handles --json` 子进程黑盒摘要五个维度，独立运行 10 组盲测探针（`8 / 10` 通过，**`H08`、`H09` 失败**）：

| 探针编号 | 维度 | 对抗构造与断言内容 | 期望 | 实测 |
| :-: | :--- | :--- | :---: | :---: |
| **`H01`** | `FC-1` 蓝图门禁 | 传 `.jn` 后缀、仅含 `jenny_decl fragment` + `jenny_test fragment`、以及向下兼容单块 ```` ```jenny ```` + ```` ```jenny_test ```` | 前二者拒绝，后者通过 | 通过 ✅ |
| **`H02`** | `R1`/`FC-2` 真实行号对齐 | 带缩进五反引号 `````` `````jenny_test ``````（内嵌三/四反引号）+ CRLF 输入，其后第 2 段 `jenny_decl` 第 18 行置入 `Option<i64>`（`E0107`）；子进程实跑 `jenny.ts check --ai-json` 对比原版与脱敏版 `pairedDiagnostics`；另测未闭合 `ebnf` 围栏 | 双侧 `E0107` 均精准锚定 `L18:C27`；未闭合非测试围栏抛错 | 通过 ✅ |
| **`H03`** | 多包依赖可达裁剪 | 含 `pub import`、`[dependencies]` 本地路径包 `@acme/ext_dep`、`[modules]` 带引号点分键 `"sub.util"`、`import c`、重复导入与**自导入环 `import app.main_mod`** | 去重排除自身，仅按字典序返回 3 个上游脱敏 `.jni`，零 `.jn`/测试泄露 | 通过 ✅ |
| **`H04`** | 真实 `std` 全子模块打包 | 遍历真实仓库 `library/std/{io,fs,net,env,process,math,mem}` 全部 7 个模块打包并验 `prefixSha256` 与 `FC-2`；另测缺失 `SKILL.md` 失败关闭 | 7 模块全过且同档位 SHA-256 唯一恒定；缺参考文件抛错 | 通过 ✅ |
| **`H05`** | `Q1` 双出口回复对抗 | 前导说明文字含行内 `` ```jenny_test``` `` 后接 ```` ```jn ```` 块；无标签围栏装 `report_issue` JSON；JSON 数组 `[1,2,3]`、数字 `detail`、`jenny` + `python` 双块 | 前二者分别识别为 `code` 与 `report_issue`（绝不误当代码），后三者全判 `malformed` | 通过 ✅ |
| **`H06`** | 真实 `check --ai-json` 闭环 | 子进程实跑 `jenny.ts check`：① `.jn`/`.jni` 形参类型不配对（`E0114`）；② 仅含标量冗余 `own` 警告（`W0203`，退出码 `0`） | ① `shouldHeal=true`；② `errorCount=0, warningCount=1, shouldHeal=false, healPrompt=""` | 通过 ✅ |
| **`H07`** | 真实 `run --json` 管道与嵌套 | 子进程实跑 `jenny.ts run`：管道断言 `"PIPE_SECRET_9999" \|> pipe_target(_) => 42`、`for`+`if` 深层嵌套断言失败、以及语法损坏 `check: "failed"` | 分别归属 `pipe_target` / `loop_target` 且零泄密；`failed` 返回前置未过提示 | 通过 ✅ |
| **`H08`** | **跨文件故障行号碰撞** | 子进程实跑 `jenny.ts run`：`.jni` 的 `test "combo"` 第 11 行调 `safe_fn(10)`、第 12 行调 `buggy_div(0)`；而 `.jn` 实现中 `buggy_div` 恰在 **`.jn` 第 11 行** 触发除零故障（`@.../mod.jn:11:10`） | 点位在 `.jn` 而非目标 `.jni`，块内涉及 2 个函数无唯一归属，应回退 `<模块入口>`（绝不能冤枉 `safe_fn`） | **失败 ❌**（实得 `断言 #1（被测函数 safe_fn）：fault`） |
| **`H09`** | **合法中文描述与分行标识符** | ① 蓝图含常规中文块名 `test "验收测试" { ... }` 且 **100% 全通过**；② `test "被测函数"` 内含独立占一行的 6+ 字符函数名 `helper_fn` 且断言失败 | 正常生成全通过文案与 `断言 #2（被测函数 helper_fn）：fail`，零误报 | **失败 ❌**（当场抛未捕获异常 `FC-3 防泄题熔断`） |
| **`H10`** | 最新 `develop` 合入联测 | 临时克隆合并 `develop`（`93f1f0b8`）后重跑 `tsc` + `orch_std_1_schema_test` + `context_packer_test` | 全部退出码 `0` | 通过 ✅ |

---

## 4. 修法性质独立判定

| 模块 / 函数 | 修法性质 | 依据说明 |
| :--- | :-: | :--- |
| `validateBlueprintFile` / `stripJennyTestPreserveLines` / `collectReachableDepDeclarations` / `buildModuleContextPack` / `parseCoderReply` / `mergeAiJsonDiagnostics` | **根本** | 复用编译器 `fence_extractor.ts`、`lexer.ts`、`rd_parser.ts` 同源规则，入口与出口自检闭环。 |
| `formatBlindTestFailureSummary`（`extractFailLineFromDetail` + `assertBlindSummaryNoLeak`） | **局部缺陷 + 子串特判补丁（需返工根治）** | ① `extractFailLineFromDetail` 未核对 `@<file>:<line>:<col>` 的文件身份，跨文件行号混用；② `assertBlindSummaryNoLeak` 直接对含固定中文模板的整段 `summaryText` 做朴素子串包含检查，并靠 `isAllowedSummaryToken` 的 `name.includes(token)` 打局部豁免补丁，导致合法中文测试描述与分行函数名触发假阳性崩溃。 |

全单新增 `// TEMP(Txx)` 数量为 **`0`**。

---

## 5. 退回返工必改清单（`R1`～`R2`）

请在原分支 `T-20261201-orch-std-2a-context-packer` 完成以下两项根因修复与单测补锁（不触碰任何既有文件）：

1. **`R1`（修复跨文件 `@<site>` 行号错映射张冠李戴问题，对应 `H08`）**：
   - **根因**：`jrt` 抛出的 `Fault` / `Violation` 点位 `@<file>:<line>:<col>` 指向实际执行故障的文件——当故障发生在 `<mod>.jn` 实现体内或上游依赖 `<dep>.jni`/`.jn` 内时，行号属于彼文件而非目标 `.jni`；`extractFailLineFromDetail` 未校验 `<file>` 身份便将该行号代入目标 `.jni` 的 `findInnermostStmtAtLine(matched.ast.body, failLine)`，一旦行号落在 `test` 块行区间内就会把故障栽赃给目标 `.jni` 同行号上的无辜函数（如 `safe_fn`）。
   - **根本改法**：修改 `extractFailLineFromDetail(detail, effectivePath)`，解析 `@<siteFile>:<line>(?::\d+)?`（注意兼容 Windows 盘符路径 `C:\...` 与正反斜杠）后，**必须校验 `<siteFile>` 与目标蓝图 `effectivePath` 指向同一 `.jni` 文件**（如均以 `.jni` 结尾且规范化路径相等，或一方为相对路径时后缀路径匹配；凡 `.jn` 文件或其他模块 `.jni` 一律返回 `null`）。返回 `null` 时自动落入块级被调目标汇总（块内仅调单一目标函数则归属该函数，涉及多个目标函数则按交接单 §2.3.3 安全回退 `"<模块入口>"`）。
   - **锁死单测**：在 `context_packer_test.ts` 新增用例，构造 `.jn` 第 `L` 行故障而 `.jni` `test` 块第 `L` 行调用另一函数 `safe_fn`、第 `L+1` 行调用 `buggy_fn` 的碰撞夹具（及上游 `std/other.jni:L` 点位夹具），断言绝不误归属给 `safe_fn`（多函数块归 `<模块入口>`，单函数块归 `buggy_fn`）。

2. **`R2`（根治 `assertBlindSummaryNoLeak` 中文模板与分行标识符假阳性自爆，对应 `H09`）**：
   - **根因**：`summaryText` 含固定中文骨架文案（`"黑盒验收测试全部通过..."`、`"黑盒验收测试未通过..."`、`"断言 #k（被测函数 ...）"`、`"前置静态检查未通过..."`），而 `assertBlindSummaryNoLeak` 直接用整段 `summaryText.includes(lit)` / `summaryText.includes(line)` 扫描 `testLiterals`（长度 `>= 4` 的 `test` 描述与字面量）和 `testSourceLines`（长度 `>= 6` 的非注释行，且未排除合法声明函数名）。只要 `.jni` 写了 `test "验收测试"`、`"全部通过"`、`"被测函数"`、`"测试未通过"` 等常见中文描述，哪怕测试 **100% 全通过** 也会触发 `FC-3 防泄题熔断` 崩溃；若 `jenny_test` 分行调用使某行恰好为 6+ 字符函数名 `helper_fn`，同样被 `testSourceLines` 误判泄题。
   - **根本改法**：去掉对整段固定中文模板做盲目子串比对及 `name.includes(token)` 补丁，改为**结构化白名单骨架校验 + 插槽/残余文本防泄题双锁**：
     1. 校验 `summaryText` 每一行严格匹配允许的固定输出句式正则，且每条失败项 `f.targetFn` 严格属于 `allowedTargetNames` 或 `"<模块入口>"`、`f.kind` 严格属于 `VALID_OUTCOME_KINDS`；
     2. 全局仍硬拦 `.jni`/`.jn` 路径片段与 `:\d+` 行列坐标；在剥除固定中文模板骨架与合法被测符号槽位后的**残余文本**上扫描 `forbiddenPaths`、`testSourceLines`、`testLiterals`（确保一旦如变异 `M4` 那样在行内混入 `detail`、字面量或断言源码，立即被结构锁与残余扫描双重击杀，同时对合法中文 `test` 描述与分行函数名 100% 零误报）。
   - **锁死单测**：在 `context_packer_test.ts` 新增 `test "验收测试"` / `test "全部通过"` / `test "被测函数"` 全通过与失败场景、以及 `jenny_test` 内独立占行的 `helper_fn` 场景，并验证撤回变异 `M4` 依然被 `FC-3` 精准击杀。

### 返工评估（`rework_assessment`）

- `kind`: `"local_fix"`
- `same_root_cause`: `false`（首轮验收发现）
- `auto_rework_ok`: `true`
- `reason`: 两处问题均收敛在新建纯函数 `formatBlindTestFailureSummary` 内部約 40 行，根因与根本改法明确，不涉跨模块接口或规范变更，1 轮小返工即可闭环。

---

## 需留意事项（告知）

1. **真实编译器子进程契约已核实一致**：验收副本经真实子进程调用 `node compiler/src/jenny.ts check --ai-json`（`E0114`、`E0107`、`W0203`）与 `node compiler/src/jenny.ts run --strict-handles --json`（`DIVIDE_BY_ZERO`、管道断言、嵌套控制流、`check: "failed"`），确认其余 6 个导出函数及 JSON 字段结构与现行编译器完全吻合。
2. **与最新 `develop`（`93f1f0b8`）零冲突**：返工时可直接 `git merge --ff-only` 或 `rebase` 对齐最新 `develop`（或原分支直接追加提交），与已合入的 `Orch-Std-1` 100% 零文件重叠。

## 流程摩擦

- 实施方单测对 `mergeAiJsonDiagnostics` 与 `formatBlindTestFailureSummary` 全部采用手写 `JSON.stringify` 模拟桩，未在单测中至少串跑一次真实 `jenny.ts` 输出，导致真实 `jrt` 跨文件 `@<dir>/mod.jn:line:col` 点位行为在自测阶段漏网；建议返工时在 `context_packer_test.ts` 保留纯内存快测的同时，可对上述真实输出形状用精确夹具锁死。
