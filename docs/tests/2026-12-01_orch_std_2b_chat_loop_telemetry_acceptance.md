# T-20261201-orch-std-2b-chat-loop-telemetry 独立验收报告

- **验收线：** `agy-acceptance`，2026-12-01
- **验收对象：** 分支 `T-20261201-orch-std-2b-chat-loop-telemetry` @ `b1236bd0`（实现提交 `cab70c23`，起点 `develop` @ `5a59e62f`）
- **对应交接单：** [`docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md`](../handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md)
- **结论：退回返工**（确定性门禁、公开单测 `70 / 70` 与撤回变异 `5 / 5` 全部通过；五维留出探针 `7 / 9` 通过，`H04` 与 `H09` 检出两处本单局部缺陷，根因清晰且收敛于新建模块内部，退回原分支做 1 轮局部返工）

---

## 1. 隔离副本门禁与确定性指标实测

按 [`acceptance_sop.md`](../rules/acceptance_sop.md) §2～§3，从待验分支导出含 `.git` 的临时隔离克隆副本（对齐 `develop` @ `5a59e62f`，测完已销毁），实测结果如下：

| 检查项 | 隔离副本实测结果 | 实施方自报 | 核对结论 |
| :--- | :--- | :--- | :-: |
| `tsc -p tools/tsconfig.json --noEmit` | **`0` 错误**（退出码 `0`） | `0` 错误 | 一致 ✅ |
| `node tools/tests/orch_std_2b_loop_test.ts` | **`70 / 70` 通过**（失败 `0`，Windows 原生全绿） | `70 / 70` 通过 | 一致 ✅ |
| `node tools/tests/orch_std_1_schema_test.ts` | **`47 / 47` 通过**（失败 `0`） | `47 / 47` 通过 | 一致 ✅ |
| `node tools/tests/context_packer_test.ts` | **`64 / 64` 通过**（失败 `0`） | `64 / 64` 通过 | 一致 ✅ |
| `node tools/tests/tickets_parse_test.ts` | **`17 / 17` 通过**（失败 `0`） | `17 / 17` 通过 | 一致 ✅ |
| `node tools/tests/ledger_seq_test.ts` | **`14 / 14` 通过**（失败 `0`） | `14 / 14` 通过 | 一致 ✅ |
| `node compiler/tools/regress.ts --catalog` | **`309 / 309` 一致**（退出码 `0`） | —（补充核验） | 通过 ✅ |
| `node tools/preflight.ts --task T-20261201-orch-std-2b-chat-loop-telemetry --base develop --skip-impact --skip-census` | **全部通过**（退出码 `0`：第 1～5 项 `PASS`） | 退出码 `0` | 一致 ✅ |
| 改动范围核查（`git diff --name-status develop`） | 仅含新建 [`runner_chat.ts`](../../tools/orchestrator/runner_chat.ts)、[`std_telemetry.ts`](../../tools/orchestrator/std_telemetry.ts)、[`compiler_loop.ts`](../../tools/orchestrator/compiler_loop.ts)、[`orch_std_2b_loop_test.ts`](../../tools/tests/orch_std_2b_loop_test.ts) 及本单交接单/日志；既有文件零改动 | 零修改既有文件 | 无越界 ✅ |

---

## 2. 撤回变异验证（`M1`～`M5`，`5 / 5` 击杀）

在隔离副本上逐刀撤回本单核心防线（每次仅改一处并跑完还原），运行 `node tools/tests/orch_std_2b_loop_test.ts` 验证公开单测锁有效性：

| 变异编号 | 撤回位置与变异内容 | 单测退出码与变红断言 | 判定 |
| :-: | :--- | :--- | :-: |
| **`M1`** | `compiler_loop.ts` `withStrippedJniInPlace`：撤回 `finally` 中原版 `.jni` 字节写回与 SHA-256 校验（`FC-3`） | `exit=1`；`4A.2` / `4A.3` / `4B.2` / `4C.3` / `4C.4` / `4D.6` / `4E.4` 染红 | 精准杀伤 ✅ |
| **`M2`** | `compiler_loop.ts` 影子矩阵外层 `finally`：撤回 `restoreJnFileWithAssertion` 主编码器 `.jn` 还原（`FC-3`） | `exit=1`；`4D.3`、`4E.3` 检出影子产物残留染红 | 精准杀伤 ✅ |
| **`M3`** | `runner_chat.ts` `EndpointSerialQueue.enqueue`：撤回 `await prev` 串行互斥等待（`S5`） | `exit=1`；`1.3` 同端点重入并发度超 `1` 染红 | 精准杀伤 ✅ |
| **`M4`** | `runner_chat.ts` `validateRuntimeOpenAiEndpoint`：旁路批次级 `allowedSet` 外部域名白名单校验（`FC-6`） | `exit=1`；`2.1c`、`2.1d`、`4E.2` 染红 | 精准杀伤 ✅ |
| **`M5`** | `compiler_loop.ts` `safeParseCheckFeedback`：将 `staticPassed` 改为要求 `warningCount === 0`（撤回 `S2`） | `exit=1`；`4A.3` / `4A.5` / `4A.8` / `4A.9` / `4D.6` 染红 | 精准杀伤 ✅ |

---

## 3. 五维独立留出对抗探针（`H01`～`H09`）

围绕并发队列与预算竞态、运行期外发安全与脱敏、CLI 沙箱越界与信封协议、`SHR` 语法幻觉词法对齐、以及真实 `library/std` 原位包身份与多轮自愈闭环五个维度，在隔离副本执行 9 组未公开探针（`7 / 9` 通过，**`H04`、`H09` 失败**）：

| 探针编号 | 维度 | 对抗构造与断言内容 | 期望 | 实测 |
| :-: | :--- | :--- | :---: | :---: |
| **`H01`** | 串行队列 + 预算竞态 | `HTTP://LOCALHOST:80/v1///` 与 `http://localhost/v1` 键归一；同端点并发 3 请求，第 1 次耗费 `$0.06 >= 上限 $0.05` | 最大并发度 `1`；后 2 个已入队请求在出队二次预算检查被拦，`serverHits === 1` | 通过 ✅ |
| **`H02`** | `FC-6` 边界与短密钥脱敏 | `0.0.0.0`、`ftp://`、`#frag`、小写 `api_key_env` 拦截；4 字符短密钥 `sk9Z` 在 `403` 中脱敏且不重试；过去时 HTTP-date `Retry-After` `429` + `502` 退避恢复；`close()` 后禁发 | 非法配置全拦；`429`+`502` 恢复；`403` 仅发 1 次且短密钥脱敏为 `***` | 通过 ✅ |
| **`H03`** | CLI `FC-4` 符号链接逃逸 | 在仓外创建指向 `worktreePath` 内部目录的 Windows Junction 作为 `tempRoot` 传给 `createCliChatSession`；另测带告警前缀的 JSON 信封提取 | `realpathSync.native` 识破越界、清理临时子目录并抛 `FC-4`；带前缀信封正常解析 | 通过 ✅ |
| **`H04`** | **`SHR` 单行闭包假阳性与块注释词法分叉** | ① 按 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) §2/§3.1 示范编写含合法单行闭包 `val step = fn(x: i64) -> i64 => x + 1`、`fn[sublet](v: i64) -> i64 => v * 2 + sublet` 的 `.jn`（真实 `jenny.ts check` 零诊断、`run` 通过）；② 非嵌套块注释 `/* outer /* inner */` 后接 `let y = 1` 与 `match` 臂 `0 => y` | ① 合法 `.jn` 的 `SHR` 严格为 `[]`；② 与 `lexer.ts` 一致在首个 `*/` 闭合，检出 `"let"` 与 `"=>"` | **失败 ❌**（① 误报 `["=>"]`；② 吞掉后续代码返回 `[]`） |
| **`H05`** | 真实 `std` 原位包身份与 CRLF 还原 | 在完整克隆仓 `library/std/` 内挂载跨模块 `pkg fn` 调用 + `import std.math`，目标 `.jni` 采用 `\r\n` 换行，实跑 `runPackedModuleCodingLoop` | 保持 `STD_PKG_ID = "std"` 访问包内 `pkg` 符号通过；退出后 `\r\n` 字节与 SHA-256 零漂移 | 通过 ✅ |
| **`H06`** | 配对 `E0114` + 跨文件故障揭盲 + 共享自愈配额 | 第 1 轮形参名不一致报 `E0114` → 第 2 轮 `.jn` 第 11 行除零碰撞 `.jni` 第 11 行无辜函数 → 第 3 轮黑盒续聊缺 `own` 报 `E0211` → 第 4 轮转绿 | `PASSED`，`compileHealUsed=2, blindHealUsed=1`；黑盒提示仅含 `<模块入口>：fault` 零泄题 | 通过 ✅ |
| **`H07`** | `targetModule` 路径穿越与既有 `.jn` 恢复 | `targetModule: "../outside/evil"` 越界拦截；工作区预存基线 `.jn` 时，次轮 `report_issue` 或 `rollbackPrimaryOnFailure: true` 还原基线 `.jn` | 越界抛 `FC-4`；两种回退路径均字节级恢复初始 `.jn`（而非误删） | 通过 ✅ |
| **`H08`** | 真实 HTTP 主+双影子矩阵预算熔断与全脱敏 | 主编码器 + 2 个影子模型共用本地 HTTP 端点与密钥，上限 `$0.50`（主 `$0.30` + 影 1 `$0.30` 达标） | 影子 2 零网络请求熔断（`srvHits === 2`）；`attempts.jsonl` / `snapshots/` / `conversations/` 零密钥明文 | 通过 ✅ |
| **`H09`** | **CLI `is_error: true` 错误信封分类与防空转** | 模拟 `claude --output-format json` 返回 `{"type":"result","subtype":"error_during_execution","is_error":true,"result":"API Error: 529 Overloaded"}`（退出码 `0`）跑 `parsePackedCliOutput` 与 `runPackedModuleCodingLoop` | `parsePackedCliOutput` 返回 `ok: false`；主环首轮即停（`cliCalls === 1`，`status === "FAILED_TRANSPORT"`） | **失败 ❌**（实得 `ok: true`；主环误走 `malformed` 连调 `4` 次耗尽配额，返回 `FAILED_MALFORMED`） |

---

## 4. 修法性质独立判定

| 模块 / 组件 | 修法性质 | 依据说明 |
| :--- | :-: | :--- |
| `compiler_loop.ts`（`withStrippedJniInPlace` / `runPackedModuleCodingLoop`） | **根本** | 双层 `try ... finally` 原位字节还原与 SHA-256 硬断言，真实 `library/std` 包身份保持、`S2` 纯警告放行、`Q1` 诚实中止与 `S1` 影子矩阵隔离均一次闭环。 |
| `runner_chat.ts`（`EndpointSerialQueue` / `BatchCostTracker` / `validateRuntimeOpenAiEndpoint` / `createOpenAiChatSession`） | **根本** | 入队前与出队后双重预算门禁、`extractBatchAllowedApiHosts` 批次级单一真值源、全路径密钥脱敏与四厂商缓存归一设计严密。 |
| `runner_chat.ts`（`parsePackedCliOutput` / `createCliChatSession`） | **局部漏路径（需返工补齐）** | 漏判 CLI JSON 信封的 `is_error: true` 错误标志，将 CLI 运行期报错文本误当成模型正常代码回复送入格式自愈环（`H09`）。 |
| `std_telemetry.ts`（`detectDeprecatedSyntaxHallucination`） | **平行扫描器 + 过宽正则补丁（需返工根治）** | 未复用编译器 `lexer.ts`，手写嵌套块注释与 `lexer.ts:237` 规则分叉，且用裸 `/=>/` 误杀现行合法单行闭包 `fn(...) => expr`（`H04`）。 |

全单新增 `// TEMP(Txx)` 数量为 **`0`**。

---

## 5. 退回返工必改清单（`R1`～`R2`）

请在原分支 `T-20261201-orch-std-2b-chat-loop-telemetry` 完成以下两项根因修复与单测补锁（保持零修改既有仓库文件）：

1. **`R1`（根治 `std_telemetry.ts` `detectDeprecatedSyntaxHallucination` 对合法单行闭包 `=>` 的假阳性与块注释词法分叉，对应 `H04`）**：
   - **根因**：① 现行规范 [`next/00`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §A.6 `ClosureExpr` 及注入编码器的 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)（§2 第 55 行、§3.1 第 78 行）、[`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)（第 16 行）均明确规定单行表达式闭包使用 `=>`（如 `val f = fn(x: i64) -> i64 => x + 1`），交接单 §2.2 第 2 条亦点名检测 **`match` 臂 `=>`**，而 `SHR_RULES` 写成裸 `/=>/`，导致写出合法单行闭包的模型 100% 被误记 `SHR` 幻觉；② `stripCommentsAndStringsForShr` 手写平行扫描器将 `/* ... */` 做成嵌套深度计数，与 [`compiler/src/frontend/lexer.ts`](../../compiler/src/frontend/lexer.ts) 第 237 行“不支持嵌套（首个 `*/` 闭合）”规则矛盾。
   - **根本改法**：删除手写 `stripCommentsAndStringsForShr`，与 `context_packer.ts` 一致直接调用编译器词法真值源 `lex(jnCode, "<shr>")`（`../../compiler/src/frontend/lexer.ts`），在过滤合成 ASI 分号（`!t.asi`）后的真实 Token 流上判定：
     - `"::"`（`t.value === "::"`）、`"let"`（`t.value === "let"`）、`"&mut"`（相邻 `"&"` + `"mut"`）、`"lifetime('a)"`（`t.afterRemovedBrand === true` 或词法品牌移除诊断）、`"Option<"` / `"Result<"`（标识符 `Option`/`Result` 紧跟 `"<"`）；
     - `"=>"`：按 `ClosureExpr` 文法（`fn` + 可选配平 `[...]` + 配平 `(...)` + 可选 `-> ReturnSpec` 后紧接的 `"=>"`，不含函数名标识符以区分非法的 `pub fn f() -> T => expr`，兼容返回函数类型的闭包 `fn() -> fn(i64) -> i64 => ...`）标记合法闭包体 `"=>"` Token 下标；凡**未命中合法 `ClosureExpr` 头部**的 `"=>"` Token（如 `match` 臂 `0 => 1`、JS 箭头 `(x) => x + 1`、具名函数 `pub fn f() -> i64 => 1`）一律判定为 `"=>"` 幻觉。
   - **锁死单测**：在 `orch_std_2b_loop_test.ts` 新增：① 含单行闭包 `fn(x: i64) -> i64 => x + 1`、带捕获单行闭包 `fn[k](v: i64) -> i64 => v + k`、返回闭包的单行闭包且经真实 `jenny.ts check` 零诊断通过的正例断言 `SHR === []`；② 单行闭包体内嵌套 `match x { 0 => 1, _ -> 2 }`、具名函数 `pub fn f() -> i64 => 1`、JS 箭头 `(x: i64) => x + 1` 均命中 `"=>"`；③ 非嵌套块注释 `/* a /* b */ let y = 1` 精准命中 `"let"`。

2. **`R2`（修复 `runner_chat.ts` `parsePackedCliOutput` 与 `createCliChatSession` 对 CLI `is_error: true` 错误信封的漏判与空转，对应 `H09`）**：
   - **根因**：`claude -p ... --output-format json`（及同类 CLI 信封）在 API 过载、鉴权异常或执行错误时输出 `{"type":"result","is_error":true,"result":"API Error: ..."}` 且退出码可为 `0`。`parsePackedCliOutput` 未检查 `is_error === true`（及错误态 `error` 字段），将报错文本当作 `ok: true` 的模型回复返回，既把报错文本污染进 `conversations/<coder>.json` 的 `assistant` 消息，又让 `compiler_loop.ts` 误当 `malformed` 空转耗尽全部 `compileHealUsed` 轮次。
   - **根本改法**：
     - 在 `parsePackedCliOutput` 中检查 `raw["is_error"] === true`（以及无有效正常回复时的 `raw["error"]` 字符串/对象）：保留 `sessionId`、`usage`、`costUsd`、`modelVersion`（供 `BatchCostTracker` 照常记账），返回 `ok: false, replyText: "", error: ...`；
     - 在 `createCliChatSession` 中仅当 `spawned.code === 0 && parsed.ok` 时才记录续聊 `sessionId`，并将 CLI 错误详情统一经 `redactErrorText` 脱敏（遮蔽可能回显的 `Bearer ...` 令牌）。
   - **锁死单测**：在 `orch_std_2b_loop_test.ts` 新增 `parsePackedCliOutput` 对 `is_error: true` 信封返回 `ok: false`（保留 `costUsd`）的单测，以及 `runPackedModuleCodingLoop` 遇到 `is_error: true` 假 CLI 时首轮即以 `status === "FAILED_TRANSPORT"` 停止（`cliCalls === 1`、`compileHealUsed === 0`、`conversations/` 无伪造 `assistant` 回复）的端到端断言。

### 返工评估（`rework_assessment`）

- `kind`: `"local_fix"`
- `same_root_cause`: `false`（首轮验收发现）
- `auto_rework_ok`: `true`
- `reason`: 两处修复均严格收敛在新建模块 `std_telemetry.ts` 与 `runner_chat.ts` 内部，根因与根本改法明确，不改动任何既有仓库文件或跨切片契约，1 轮小返工即可闭环。

---

## 需留意事项（告知）

1. **基线既有编译器缺陷提醒（范围外，非本单引入）**：编写探针 `H04` 时在基线 `develop` @ `5a59e62f` 独立复现一处既有检查器崩溃——带捕获列表的闭包字面量直接作已知函数类型实参且省略形参类型时（如 `fn apply_fn(x: i64, f: fn(i64) -> i64) -> i64` 调用 `apply_fn(n, fn[k](v) => v + k)`，按 `next/00` §6.1 `1C G7` 与 `SKILL.md` §2 属合法省略位置），`decl_check` 未报错但漏写 `ClosureExpr` 及体内表达式 `ty`，触发 `ty_coverage.ts:59` `TyCoverageError`（显式写出 `fn[k](v: i64) -> i64 => v + k` 则编译运行全通）。为严守本单与主线 `S2.6-2a`/`2b` 的零文件重叠边界，不在本任务分支修改 `docs/ledger/compiler.md`，建议在 `develop` 主线补登一条 `Dxxx` 并在 `Orch-Std-4` 试水前排期修复。
2. **下游 `Orch-Std-3` 返工轮次遥测命名提醒**：当前 `std_telemetry.ts` 按 `<coder_label>` 归档 `snapshots/<label>/seq_001.jn` 与 `conversations/<label>.json`；下游 `Orch-Std-3` 接入 `ACCEPTING -> IMPLEMENTING` 返工边时，建议为返工轮编码器附加轮次后缀（如 `<label>-rework1`）或按运行轮次分目录，避免覆盖首轮快照影响 `Pass@1` 聚合。
3. **Windows 原生命令行长度边界提醒**：`full_skill` 档位首轮合并提示词约 `35 KB`，在 Linux 编排主机（`ARG_MAX = 2 MB`）经 `agy`/`claude -p` 传参完全正常，但在 Windows 原生 `CreateProcessW`（`32,767` 字符上限）下对 CLI 子进程直传 `-p` 会超长（`openai-chat` HTTP 通道与 `syntax_card` 档位不受影响）。

## 流程摩擦

- 无。
