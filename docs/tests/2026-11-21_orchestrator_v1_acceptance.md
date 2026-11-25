# 半自动化异构 Agent 编排器 V1（单 2：`T-20261121-orchestrator-v1`）独立验收报告

- **验收 Agent：** `agy-acceptance`
- **日期：** 2026-11-21
- **实施 Agent：** `claude-code`
- **任务单与日志：** [`T-20261121-orchestrator-v1.md`](../handoff/T-20261121-orchestrator-v1.md)、[任务日志](../log/tasks/T-20261121-orchestrator-v1.md)
- **设计依据：** [编排系统设计 v2](../design/tools/agent_orchestrator_design.md) §2.2～§2.3、§4～§6、附录 A.2 / A.3 / A.5；[验收 SOP](../rules/acceptance_sop.md)
- **验收对象：** 分支 `orchestrator-v1` 首轮 `c1d8e555` → 返工终态 `f9d51f28`（相对 `develop` merge-base `8b985556` 共 6 个提交，改动 19 个文件）
- **终态结论：** **已验收（首轮 `c1d8e555` 退回小返工；返工 `f9d51f28` 全部必改项与建议闭环通过，准予合回 `develop`）**

---

## 1. 门禁与独立复测实绩（基于 `git archive c1d8e555` 干净导出副本 + 工作树）

| 检查项 | 执行位置与命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| 改动范围与零依赖核对 | `git diff --name-status 8b985556..c1d8e555` | 新增 `compiler/tools/orchestrator.ts` 与 `compiler/tools/orchestrator/*.ts`（9 个子模块）、`compiler/tests/tools/orchestrator_v1_test.ts`，同步 `.gitignore`、`docs/rules/agent_collaboration.md`，顺带修复 `tickets.ts`（`--no-merged`）与 `preflight.ts` 导出；`compiler/package.json` 零改动，未碰 `compiler/src/`、`library/`、规范卷、语料或台账 | 通过 |
| 类型检查 | 导出副本 `cd compiler && npm run typecheck` | **0 错误**（严格通过 `erasableSyntaxOnly`） | 通过 |
| 全量回归 + 交叉校验 | 导出副本 `cd compiler && node tools/regress.ts --full` | **40 / 40 全绿** + `E16x` 跨工具交叉校验 **1773 条 × 5 遍差异 0**（总耗时 116.9s） | 通过 |
| 回归目录一致性 | 导出副本 `cd compiler && node tools/regress.ts --catalog` | 出处 **309** 个 ID，清单 **309** 个 ID，一致 | 通过 |
| 文档断链检查 | 导出副本 `cd compiler && node tools/docs_links.ts` | 本单新增/修改文档断链 **0**（全仓既有 110 缺失未变） | 通过 |
| 自举 `preflight.ts` | 工作树 `node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop` | **退出码 `0`**；第 1～5、8 项 `PASS`，第 6、7 项 `SKIP`；`patch_census` 双目录实跑合计 `S=51 F=22 T=6 R=271 W=103 K=36 G=9` | 通过 |
| 编排器单测（纯导出目录） | 无 `.git` 导出目录裸跑 `node compiler/tests/tools/orchestrator_v1_test.ts` | **132 / 132 断言全过，失败 0，退出码 `0`**（耗时 17s） | 通过 |
| 地基单测（纯导出目录） | 无 `.git` 导出目录裸跑 `node compiler/tests/tools/preflight_hooks_tickets_test.ts` | **96 / 96 断言全过，失败 0，退出码 `0`**（含新增 `--no-merged` 回归断言） | 通过 |

---

## 2. 独立撤回变异（4 组）与五维留出探针（6 组）

### 2.1 独立撤回变异（在无 `.git` 导出副本上临时注入，跑完自动销毁）

| 编号 | 变异内容 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| `M1` | 撤回 `state_machine.ts` 返工上限熔断（`t.reworkCount >= d.max_auto_rework` → `false`） | `orchestrator_v1_test.ts` 精准变红（`exit=1`，131 过 1 败：第 2 轮 `REWORK` 熔断断言失败） | 捕获 |
| `M2` | 撤回 `state_machine.ts` 验收健全性缺陷熔断（`if (sd > 0)` → `if (false)`） | `orchestrator_v1_test.ts` 精准变红（`exit=1`，130 过 2 败：`PASS`/`REWORK` 附健全性缺陷两条断言失败） | 捕获 |
| `M3` | 撤回 `notifier_lark.ts` 外发源码与 diff 剥离（`stripCodeAndDiff` 原样返回） | `orchestrator_v1_test.ts` 精准变红（`exit=1`，131 过 1 败：模板 A 卡片防代码外泄断言失败） | 捕获 |
| `M4` | 撤回 `runner_local.ts` 工作分支推送白名单（`assertWorkBranch` 放行全部名字） | `orchestrator_v1_test.ts` 精准变红（`exit=1`，121 过 11 败：`develop`/`master`/`feat/x`/`--force` 拒绝断言全部失败） | 捕获 |

### 2.2 五维环境与边界留出探针（`H01`～`H06`）

| 编号 | 探针场景 | 期望行为 | 实测结果 | 判定 |
| :--- | :--- | :--- | :--- | :---: |
| `H01` | 不 mock `preflight.ts` 与 `impact_scan.ts`：在含真实仓库快照与 `tools/githooks` 的环境跑通 `PREPARE → STEP0_IMPL → STEP0_REVIEW(PASS_WITH_NOTES) → IMPLEMENTING → 真 preflight.ts → 真 impact_scan(3993 文件) → ACCEPTING → MERGE_GATE` | 编排器生成的 `syncPlan` 提交、`PASS_WITH_NOTES` 补充提交与实施提交全部通过真 `preflight.ts`，到达 `READY_TO_MERGE` | `finalState = READY_TO_MERGE`，真 `preflight` 退出码 `0`，全仓 3993 个可比文件 `impact_scan` 预测外 0 处 | 通过 |
| `H02` | `computeAcceptanceFacts` 中 `fuzz.ts` 因 `R5b` 违例退出码为 `1`（输出 `变异后不可达语句变多的变异体 3（R5b，须为 0）` 且 `健全性缺陷 0（内存）/ 0（类型）`） | 失败关闭：`fuzz.ts` 退出码非 `0` 绝不能静默放行（应判不达标返工或熔断） | **`factsVerdict` 返回 `{ reworkItems: [], soundness: 0 }`**——`gates.ts` 匹配到 `0（内存）/ 0（类型）` 后完全忽略了 `f.code === 1`（见 §3 必改项 1） | **漏拦** |
| `H03` | 任务先经历 1 次 `IMPLEMENTING` 超时（`retry` 恢复）与 1 次验收 `REWORK`（问题说明含 `IMPLEMENTING` / `退回返工`），最终复核通过进入 `READY_TO_MERGE`，运行 `tickets.ts status` | `plan.md` 与权威来源一致，**零 `[WARN]`** | **报出 2 条假阳性 `[WARN]`**：`tickets.ts` 的 `checkPlanConsistency` 通扫 `plan.md` 全部表格行，把 §4 问题台账索引行里的历史现象文字 `"阶段 IMPLEMENTING..."` 当成任务当前状态，与 `已验收待合入` 冲突报警（见 §3 必改项 2） | **误报** |
| `H04` | 与最新 `develop`（`8b985556`）预演合并及状态缓存删除后重建核查 | 零冲突；已合入单不重开 | 符合预期 | 通过 |
| `H05` | CLI `stdout` 在最终 JSON 信封前夹杂带花括号的调试日志行（如 `[debug] {"boot":true,"step":1}\n{"session_id":...}`） | `parseAgentOutput` 从末行逆向提取真实信封与 `sessionId` | 准确解析 `verdict = "PASS"` 与 `sessionId = "s-ok"`，`errors = []` | 通过 |
| `H06` | 决策单或异常堆栈正文中若残留 `hook/<token>` 或 `JENNY_LARK_SECRET` 明文，经 `LarkNotifier.send` POST 外发 | 发往外部 Lark 服务器的请求体 `init.body` 同样脱敏，不把明文凭证发往外网 | **`init.body` 原样发出明文 Token 与密钥**（`hasHookToken: true, hasSecret: true`）——`LarkNotifier.send` 只脱敏了本地日志与报错文本，未脱敏外发 `payload`（见 §3 必改项 3） | **漏脱敏** |

---

## 3. 返工必改清单（共 3 项，均在同一分支 `orchestrator-v1` 修复）

### 必改 1：`gates.ts` 对 `fuzz.ts` 非零退出码失败关闭（修复 `H02`）

- **根因**：`compiler/tools/fuzz.ts` 第 1035 行的退出条件为 `defects.length > 0 || typeDefects.length > 0 || stat.deadIntroduced > 0`（`R5b` 不可达语句增加）。当 `deadIntroduced > 0` 而内存/类型健全性缺陷为 `0 / 0` 时，`gates.ts` 第 172～176 行匹配到 `健全性缺陷 0（内存）/ 0（类型）` 后未记录 `R5b` 或非零退出失败，`factsVerdict`（第 191～198 行）也未检查 `f.fuzz.ran && f.fuzz.code !== 0`，导致退出码 `1` 的失败 `fuzz` 被静默放行。
- **要求**：
  1. `gates.ts` 解析 `fuzz.ts` 输出中的 `R5b`（`变异后不可达语句变多的变异体 (\d+)`），并在 `factsVerdict` 中保证：只要 `f.fuzz.ran && f.fuzz.code !== 0`（若 `soundness === 0`），必须向 `reworkItems` 推入明确失败项（如 `新种子 fuzz 未通过（退出码 ...，R5b=...）`），严禁将非零退出当成通过。
  2. 在 `orchestrator_v1_test.ts` 新增 `H02` 回归断言（`fuzz` 返回 `code = 1` 且 `0（内存）/ 0（类型）` 时不放行）。

### 必改 2：收敛 `tickets.ts` 的 `plan.md` 一致性扫描范围，消除 §4 / §5 历史记录假阳性 `[WARN]`（修复 `H03`）

- **根因**：`compiler/tools/tickets.ts` 第 246～259 行 `checkPlanConsistency` 对 `plan.md` 全文所有 `|` 开头的表格行逐行做子串匹配（`PLAN_WORDS.find`）。一旦任务经历过超时、预检重试、返工或人工决策，`plan_sync.ts` 写入 `plan.md` §4（问题台账索引）和 §5（决策清单索引）的历史描述列自然会出现 `IMPLEMENTING`、`PREFLIGHT`、`退回返工`、`暂停` 等词，任务后续推进到 `READY_TO_MERGE` / `MERGED` 时就会永久报假 `[WARN]`，破坏交接单“全程零 `[WARN]`”的不变量。
- **要求**：
  1. 在 `tickets.ts` `checkPlanConsistency` 中：当 `plan.md` 存在 `<!-- ORCH:BEGIN:tasks -->` 锚点或 `## 2.`（任务总表）小节时，**只检查任务总表区块内的数行**（无分节的简易 `plan.md` 才回退扫全文表格），且跳过表头与分隔行；在行内优先按单元格匹配状态列（避免任务标题或备注文字碰巧含状态词误触发）。
  2. 在 `orchestrator_v1_test.ts` 第 8 组（或新增回归组）补入“经历超时 + 返工 + 决策后到达 `READY_TO_MERGE` 时 `tickets.ts status` 仍为零 `[WARN]`”的锁死断言。

### 必改 3：外发 Lark 请求体脱敏 + 提示词无 `.git` 说明（修复 `H06` 及顺手清理）

- **根因**：`notifier_lark.ts` 第 180～191 行 `LarkNotifier.send` 只对本地 `log()` 与错误返回值调了 `redact(..., extra)`，未对发往外部 Lark 服务的 `payload`（或 `renderDecisionCard` / `renderDoneCard` 输出文本）执行 `redact`，若异常堆栈或回执证据中混入 Webhook URL 或密钥明文会直接外发。
- **要求**：
  1. 在 `LarkNotifier.send` 序列化 `payload` 的卡片正文部分（`payload.card`，注意不要误伤顶层 `payload.sign` Base64 签名字段！）或卡片渲染入口统一执行 `redact(..., extra)`，并在 `orchestrator_v1_test.ts` 第 9 组补 `H06` 断言（验证 `fetchImpl` 收到的 `init.body` 不含原始 Webhook Token 与密钥明文，且 `sign` 字段保持完好）。
  2. 顺手在 `prompts.ts` 的 `promptStep0Review` 与 `promptAccepting` 中加一句明确提示：*“当前导出副本没有 `.git` 目录，不要执行 `git add` / `git commit`，写好文件后直接输出 JSON 回执，由编排器自动回写工作分支并提交”*（避免 `COMMON_RULES` 里“只在本单分支上提交”误导真实 `claude -p` 在无 `.git` 目录反复调 `git commit` 碰壁）。
  3. 返工汇总中写明真实提交短哈希（首轮交接单汇总第 130 行留了占位符 `@@CODE_HEAD@@`，按“旧段不改写”原则在新增的 `## 完成情况汇总（返工）` 里写清 `cce40b56` 与返工提交号即可）。

---

## 4. 修复项性质与 12 条自定口径核对

- **`tickets.ts` 未合入分支 `--no-contains` → `--no-merged` 修复性质判定**：**根本解决**（与实施方自报一致）。未合入分支在 Git 定义上就是 `--no-merged=<baseRef>`，旧写法漏掉了未分叉、纯领先于基准的新建分支，改在唯一入口 `gatherGit` 并有单测锁死。
- **任务日志 §“自行定的口径”第 1～12 条核对结果**：
  - 第 1 条（严格串行按清单序 + `depends_on` 合入检查）、第 2 条（导出副本回写白名单 `docs/tests/` + 交接单，越界忽略记入 `unexpected`，缺结论由主控补写）、第 3 条（选项动作 `resume / hold / abort`）、第 4 条（红橙卡按卡点类型划分）、第 5 条（主控事实不达标直接判返工省去无效验收调用、健全性 `> 0` 直接熔断）、第 6 条（`plan.md` §2 复用 `deriveTicketState`）、第 7 条（编排器文档提交署名规则，已通过 `H01` 真 `preflight.ts` 验证）、第 8 条（worktree `node_modules` 软链与 `.gitignore` 规则）、第 9 条（主仓根统一存 `.orchestrator/` 与 `pending/` 兜底）、第 10 条（`MERGE_GATE` 冲突人工解后 `retry`）、第 11 条（`normalizeReceipt` 缺省容错与严判边界）、第 12 条（`requireNewCommit` 防空回执）：**12 条全部合理，予以核准固化**。
- **试跑前备忘（供后续 `D209` 真实试跑留意，非本单缺陷）**：设计 §4.3 给 `claude -p` 配的 `--allowedTools` 白名单里 `Bash` 仅放行 `Bash(node *)` 与 `Bash(git *)`（配 `--permission-mode dontAsk`），验收线跑撤回变异与临时探针时需通过 `node` 脚本操作临时目录（而不能直接调 `mkdir`/`cp`/`python3` shell 命令）；可在 `promptAccepting` 顺手提半句“需要建临时副本做撤回变异或跑探针时直接用 `node` 执行”，让 `D209` 试跑一次顺畅跑通。


---

## 5. 返工复核（对象：`f9d51f28`，2026-11-22）

### 5.1 必改项与小建议逐条核验

| 项 | 实施修法核查（性质判定） | 独立实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| 必改 1（`H02`：`fuzz.ts` 非零退出失败关闭） | `gates.ts` 解析 `deadIntroduced`（`R5b`），`factsVerdict` 在 `f.fuzz.ran && f.fuzz.code !== 0 && soundness === 0` 时推入明确返工项，不调验收线直接判返工（**根本解决**） | 复跑 `H02` 探针返回 `reworkItems` 含种子、退出码 `1` 与 `R5b = 3`；有健全性缺陷仍走 `SOUNDNESS_REDLINE` 红色熔断 | 通过 |
| 必改 2（`H03`：`tickets.ts` 收敛只扫任务总表与状态列） | `tickets.ts` 新增 `taskTableRange`（优先 `ORCH:tasks` 锚点区块，其次 `## 2.` 小节）与 `cellsOf` 状态列定位，跳过表头/分隔行及 §4/§5/§6 历史描述（**根本解决**） | 经历超时 + `retry` + 退出码 `2` 决策 + 验收返工到达 `READY_TO_MERGE` 的全链路测试与分节 `plan.md` 用例均**零 `[WARN]`**；总表状态列真失配时仍准确报 `[WARN]` | 通过 |
| 必改 3（`H06`：Lark 外发请求体脱敏 + 提示词无 `.git` 说明） | `redact.ts` 新增 `redactDeep`，`LarkNotifier.send` 对外发 `payload.card` 逐字符串脱敏且不碰 `msg_type / timestamp / sign`；`prompts.ts` 在第 0 步核对与正式验收提示词补入 `NO_GIT_NOTE`（**根本解决**） | 复跑 `H06` 探针：发往外网 `init.body` 中 Webhook Token 与密钥明文全部替换为 `***`，`sign` Base64 签名完好；提示词断言通过 | 通过 |

### 5.2 返工终态双姿态单测、撤回变异（`M5`～`M8`）与预演合并门禁

- **无 `.git` 纯导出目录双套单测裸跑（`git archive f9d51f28`）**：
  - `node compiler/tests/tools/orchestrator_v1_test.ts`：**141 / 141 断言通过，失败 0，退出码 `0`**（耗时 18s）；
  - `node compiler/tests/tools/preflight_hooks_tickets_test.ts`：**98 / 98 断言通过，失败 0，退出码 `0`**（耗时 78s）；
  - 工作树自举 `node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop`：**退出码 `0`**，8 项全过（`patch_census` 合计 `S=51 F=22 T=6 R=271 W=103 K=36 G=9`）。
- **返工撤回变异（`M5`～`M8`，在无 `.git` 导出副本逐刀注入验证，跑完销毁）**：
  - `M5`（撤回 `gates.ts` 中 `f.fuzz.ran && f.fuzz.code !== 0` 失败关闭）：`exit=1`（`H02` 3 条断言变红）；
  - `M6`（撤回 `notifier_lark.ts` 外发 `redactDeep`）：`exit=1`（`H06` 外发脱敏断言变红，140 过 1 败）；
  - `M7`（撤回 `tickets.ts` `taskTableRange` 分节限制）：`exit=1`（`preflight_hooks_tickets_test.ts` 分节防误报断言变红，97 过 1 败）；
  - `M8`（撤回 `tickets.ts` `statusCol` 状态列收敛）：`exit=1`（标题含状态词防误报等 2 条断言变红，96 过 2 败）。
- **与最新 `develop`（`8b985556`）预演 `--no-ff` 合并门禁（按 [验收 SOP](../rules/acceptance_sop.md) §2.2 `MERGE_GATE` 标准）**：
  - 预演合并：**零冲突**；
  - `npm run typecheck`：**0 错误**；
  - `node tools/docs_links.ts`：本单新增/修改文档断链 **0**（全仓既有 110 缺失未变）；
  - `node tools/regress.ts --catalog`：**309 / 309** 一致；
  - `node tools/regress.ts --full --with-cli`：**40 / 40 全绿** + `E16x` 语料跨工具交叉校验 **1773 条 × 6 遍（含逐条起进程）差异 0**（总耗时 203.8s）。

### 5.3 最终结论

**已验收**。半自动化异构 Agent 编排器 V1（单 2：`T-20261121-orchestrator-v1`）全部模块、协作规范同步与双姿态自动化单测均满足交接单与[编排系统设计 v2](../design/tools/agent_orchestrator_design.md) 要求，可合入 `develop`。合入后按先前约定先执行一次编排与流程工具向顶层 `tools/` 目录的归位迁移（单 2b），再用 `D209` 启动首轮真实端到端试跑。
