# T-20261201-orch-std-2b-chat-loop-telemetry 返工复核报告

- **验收线：** `agy-acceptance`，2026-12-01
- **复核对象：** 分支 `T-20261201-orch-std-2b-chat-loop-telemetry` @ `102ebd9c`（返工实现提交 `b336b0c3`，初版实现 `cab70c23`，起点 `develop` @ `5a59e62f`）
- **对应交接单：** [`docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md`](../handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md)
- **首轮报告：** [`docs/tests/2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance.md`](./2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance.md)（`7cf8715e`）
- **结论：已验收**（首轮必改项 `R1`、`R2` 均按根本方案闭环；确定性门禁、公开单测 `77 / 77`、留出对抗探针 `12 / 12` 与撤回变异 `7 / 7` 全部实测通过，零修改既有仓库文件，零新增临时措施）

---

## 1. 首轮必改项（`R1`～`R2`）关闭核查

| 编号 | 首轮发现 | 返工改动（`b336b0c3`） | 修法性质独立判定 | 复核结论 |
| :-: | :--- | :--- | :-: | :-: |
| **`R1`** | `std_telemetry.ts` 用裸 `/=>/` 误将现行规范与 `SKILL.md` 明确示范的合法单行表达式闭包（`fn(x: i64) -> i64 => x + 1`）判为 `SHR` 废止语法幻觉，且手写 `stripCommentsAndStringsForShr` 采用嵌套块注释与 `lexer.ts:237` 首个 `*/` 闭合规则分叉（`H04`） | 删除手写 `stripCommentsAndStringsForShr` 与正则表，直接复用编译器词法单一真值源 `lex(jnCode, "<shr>")`（[`compiler/src/frontend/lexer.ts`](../../compiler/src/frontend/lexer.ts)），100% 对齐非嵌套块注释、字符串/字符转义与 `P-35` 品牌移除诊断；新增 `collectValidClosureArrowIndices` 按现行 `ClosureExpr` 文法（并显式跳过具名 `fn <ident> ... -> ReturnSpec` 头部，防止返回 `fn(...)` 类型时误放行具名函数 `=>`）标记合法闭包体 `=>`，其余所有非闭包体 `=>` 精准计入幻觉 | **根本**（消除平行词法器，回到编译器唯一词法真值源与 `ClosureExpr` 文法边界） | 已关闭 ✅ |
| **`R2`** | `runner_chat.ts` 的 `parsePackedCliOutput` 漏判 CLI JSON 信封的 `is_error: true` 标志，退出码为 `0` 时误把报错文本当作 `ok: true` 助手回复，污染 `conversations/` 并触发 `compiler_loop.ts` 走 `malformed` 空转耗尽编译自愈配额（`H09`） | `parsePackedCliOutput` 优先检测 `raw["is_error"] === true` 及显式 `error` 错误信封，经 `redactErrorText` 脱敏返回 `ok: false, replyText: ""` 并保留 `usage`/`costUsd`/`modelVersion` 供预算记账；`createCliChatSession` 仅在 `spawned.code === 0 && parsed.ok` 时更新续聊 `sessionId`，并将 CLI 错误详情统一走 `redactErrorText` 遮蔽 `Bearer` 令牌 | **根本**（在 CLI 信封解析唯一入口与会话续聊状态唯一更新点闭环拦截，零特判） | 已关闭 ✅ |

全单新增 `// TEMP(Txx)` 数量为 **`0`**。

---

## 2. 隔离副本门禁与确定性指标实测

在从 `102ebd9c` 导出的临时隔离克隆副本（对齐 `develop` @ `5a59e62f`，测完已销毁）上实测：

| 检查项 | 隔离副本实测结果 | 实施方自报 | 核对结论 |
| :--- | :--- | :--- | :-: |
| `tsc -p tools/tsconfig.json --noEmit` | **`0` 错误**（退出码 `0`） | `0` 错误 | 一致 ✅ |
| `node tools/tests/orch_std_2b_loop_test.ts` | **`77 / 77` 通过**（新增 `2.7j`～`2.7l`、`3.9`～`3.11`、`4E.5`） | `77 / 77` 通过 | 一致 ✅ |
| `node tools/tests/orch_std_1_schema_test.ts` | **`47 / 47` 通过** | `47 / 47` 通过 | 一致 ✅ |
| `node tools/tests/context_packer_test.ts` | **`64 / 64` 通过** | `64 / 64` 通过 | 一致 ✅ |
| `node tools/tests/tickets_parse_test.ts` | **`17 / 17` 通过** | `17 / 17` 通过 | 一致 ✅ |
| `node tools/tests/ledger_seq_test.ts` | **`14 / 14` 通过** | `14 / 14` 通过 | 一致 ✅ |
| `node compiler/tools/regress.ts --catalog` | **`309 / 309` 一致**（退出码 `0`） | —（补充核验） | 通过 ✅ |
| `node tools/preflight.ts --task T-20261201-orch-std-2b-chat-loop-telemetry --base develop --skip-impact --skip-census` | **全部通过**（退出码 `0`：第 1～5 项 `PASS`） | 退出码 `0` | 一致 ✅ |
| 改动范围核查（`git diff --name-status develop`） | 仅含本单新建的 4 个代码/测试文件、交接单、任务日志与首轮验收报告；既有文件零改动 | 零修改既有文件 | 无越界 ✅ |

---

## 3. 首轮 + 二轮留出对抗探针复核（`H01`～`H12`，`12 / 12` 全过）

在首轮 `H01`～`H09` 基础上追加 `H10`～`H12` 针对返工逻辑的二阶语法与信封对抗，共 12 组（15 项子断言）全部通过：

| 探针编号 | 验证焦点 | 实测结果 | 判定 |
| :-: | :--- | :--- | :-: |
| **`H01`～`H03`、`H05`～`H08`** | 同端点并发出队二次预算熔断、4 字符短密钥脱敏 + HTTP-date `429` 重试、Windows Junction 符号链接越界拦截、真实 `library/std` `STD_PKG_ID = "std"` 包内 `pkg` 调用与 CRLF 字节级还原、配对 `E0114` + 跨文件除零揭盲 + 黑盒续聊配额共享、`targetModule` 路径穿越拦截与基线 `.jn` 还原、以及主+双影子矩阵预算截断与三落盘物全脱敏 | 全部复测通过，零回退 | 通过 ✅ |
| **`H04`（复核 `R1`）** | ① 含 `SKILL.md` 单行闭包 `fn(x: i64) -> i64 => x + 1`、`fn[sublet](v: i64) -> i64 => v * 2 + sublet`、字符转义与 `sublet` 的合法 `.jn`（真实 `jenny.ts check` 零诊断、`run` 通过）；② 非嵌套块注释 `/* outer /* inner */` 后接 `let y = 1` 与 `match` 臂 `0 => y` | ① `SHR` 严格返回 `[]`；② 精准返回 `["let", "=>"]` | 通过 ✅ |
| **`H09`（复核 `R2`）** | 模拟 `claude` 返回 `{"type":"result","subtype":"error_during_execution","is_error":true,"result":"API Error: 529 Overloaded"}`（退出码 `0`）跑 `parsePackedCliOutput` 与 `runPackedModuleCodingLoop` | `parsePackedCliOutput` 返回 `ok: false`；主环首轮即停（`status === "FAILED_TRANSPORT"`，`cliCalls === 1`，`compileHealUsed === 0`） | 通过 ✅ |
| **`H10`（二轮新增）** | 复杂单行闭包返回规格与捕获内嵌闭包：`fn(s: []i64) -> ([]i64)? => s`、`fn(x: i64) -> (i64, bool) ! (E1 \| E2) => (x + 1, true)`、`fn[inner = fn(z: i64) -> i64 => z * 3](y: i64) -> i64! => inner(y)` | `SHR` 严格为 `[]`，零误伤 | 通过 ✅ |
| **`H11`（二轮新增）** | 具名函数返回函数类型且错用胖箭头 `pub fn make_adder(k: i64) -> fn(i64) -> i64 => fn[k](v: i64) -> i64 => v + k`、`impl` 方法错用 `=>`、以及跨换行 `&\nmut Option\n<i64>` / `Result\n<i64, E>` / `'static` | 具名函数与 `impl` 方法非法 `=>` 均被检出，跨行 `&mut` / `lifetime('a)` / `Option<` / `Result<` 全部命中 | 通过 ✅ |
| **`H12`（二轮新增）** | 正常 CLI 回复信封显式带 `"is_error": false, "error": null` 不误拦；无 `type`/`result` 的裸 `{"error": "upstream 401 Bearer sk-..."}` 错误信封拦截并保留 `costUsd` 与遮蔽令牌 | 前者正常返回 `ok: true`；后者返回 `ok: false`、`costUsd=0.001` 且密钥替换为 `***` | 通过 ✅ |

---

## 4. 撤回变异验证（`M1`～`M7`，`7 / 7` 击杀）

在首轮 `M1`～`M5` 基础上追加针对 `R1`、`R2` 返工分支的撤回变异 `M6`、`M7`，全部在临时副本击杀：

| 变异编号 | 撤回位置与变异内容 | 单测退出码与变红断言 | 判定 |
| :-: | :--- | :--- | :-: |
| **`M1`** | `compiler_loop.ts` `withStrippedJniInPlace` 撤回 `finally` 原版 `.jni` 还原 | `exit=1`；`4A.2` / `4B.2` / `4C.3` / `4C.4` / `4D.6` / `4E.4` / `4E.5` 染红 | 精准杀伤 ✅ |
| **`M2`** | `compiler_loop.ts` 影子矩阵外层 `finally` 撤回主 `.jn` 还原 | `exit=1`；`4D.3`、`4E.3` 染红 | 精准杀伤 ✅ |
| **`M3`** | `runner_chat.ts` `EndpointSerialQueue.enqueue` 撤回 `await prev` | `exit=1`；`1.3`、`1.4` 染红 | 精准杀伤 ✅ |
| **`M4`** | `runner_chat.ts` `validateRuntimeOpenAiEndpoint` 旁路外部域名白名单 | `exit=1`；`2.1c`、`2.1d`、`4E.2` 染红 | 精准杀伤 ✅ |
| **`M5`** | `compiler_loop.ts` `safeParseCheckFeedback` 撤回 `S2` 纯警告免自愈 | `exit=1`；`4A.3` / `4A.5` / `4A.8` / `4A.9` / `4D.6` 染红 | 精准杀伤 ✅ |
| **`M6`（锁 `R1`）** | `std_telemetry.ts` 撤回 `!validClosureArrows.has(i)` 合法闭包箭头过滤 | `exit=1`；`FAIL 3.9` | 精准杀伤 ✅ |
| **`M7`（锁 `R2`）** | `runner_chat.ts` `parsePackedCliOutput` 撤回 `is_error === true` 拦截分支 | `exit=1`；`FAIL 2.7j`、`FAIL 2.7l`、`FAIL 4E.5` | 精准杀伤 ✅ |

---

## 需留意事项（告知）

1. **下游 `Orch-Std-3` 可直接解锁起草**：`Orch-Std-1`（`0be74867`）、`Orch-Std-2a`（`a1807237`）与本单 `Orch-Std-2b` 合入后，状态机合拢、`std_test_cmd` 轻量门禁钩子与 `export-corpus` 语料导出底座已全部就绪（前置 `D324` 亦已合入 `develop`）。
2. **延续首轮三项工程提醒**：① 基线 `develop` 既有的带捕获且省略形参类型实参闭包 `TyCoverageError`（与本单无关）建议在 `develop` 补登 `Dxxx` 并于 `Orch-Std-4` 前修复；② `Orch-Std-3` 接入 `ACCEPTING -> IMPLEMENTING` 返工轮时请为 `coder_label` 附加返工轮次区分后缀以免覆盖首轮快照；③ `std_telemetry.ts` 的轻量 `skipTypeExpr` 若后续需兼容极罕见的单行闭包返回 `P-27` `[]? T`（非括号 `([]T)?`）写法，可在 `skipBalancedPair(..., "[", "]")` 后顺带跳过可选 `?`。

## 流程摩擦

- 无。
