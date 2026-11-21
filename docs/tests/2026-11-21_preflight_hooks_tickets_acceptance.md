# 编排地基工具（单 1：`T-20261121-preflight-hooks-tickets`）独立验收报告

- **验收 Agent：** `agy-acceptance`
- **日期：** 2026-11-21
- **实施 Agent：** `claude-code`
- **任务单与日志：** [`T-20261121-preflight-hooks-tickets.md`](../handoff/T-20261121-preflight-hooks-tickets.md)、[任务日志](../log/tasks/T-20261121-preflight-hooks-tickets.md)
- **设计依据：** [编排系统设计 v2](../plan/agent_orchestrator_design.md) §3.1～§3.3、§6.2 第 1 条
- **验收对象：** 分支 `preflight-hooks-tickets` 提交 `bbdd1bfc`（相对 `develop` merge-base `4877007d` 共 4 个提交：`7f0a1a25`、`649a22bf`、`7add1736`、`bbdd1bfc`，改动 7 个文件）
- **本轮结论：** **退回小返工（同分支 `preflight-hooks-tickets` 修复 3 项留出实测发现后复核）**

---

## 1. 门禁与独立复测实绩（基于 `git archive bbdd1bfc` 干净导出副本 + 工作树）

| 检查项 | 执行位置与命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| 改动范围核对 | `git diff --name-status 4877007d..bbdd1bfc` | 仅新增 `compiler/tools/{preflight,tickets}.ts`、`tools/githooks/{pre-commit,commit-msg}`（均为 `100755`）、`compiler/tests/tools/preflight_hooks_tickets_test.ts`、`docs/{handoff,log/tasks}/T-20261121-preflight-hooks-tickets.md`；零第三方依赖，未碰 `compiler/src/`、`library/`、规范卷、语料、台账或任何 git 配置 | 通过 |
| 类型检查 | 导出副本 `cd compiler && npm run typecheck` | **0 错误**（含 `erasableSyntaxOnly`） | 通过 |
| 全量回归 + 交叉校验 | 导出副本 `cd compiler && node tools/regress.ts --full` | **40 / 40 全绿** + `E16x` 跨工具交叉校验 **1773 条 × 5 遍差异 0**（总耗时 106.8s） | 通过 |
| 回归目录一致性 | 导出副本 `cd compiler && node tools/regress.ts --catalog` | 出处 **309** 个 ID，清单 **309** 个 ID，一致 | 通过 |
| 文档断链检查 | 导出副本 `cd compiler && node tools/docs_links.ts` | 本单新增文档断链 **0**（全仓既有 27 可自动修复 / 2 多候选 / 110 缺失未变） | 通过 |
| 自举 `preflight.ts` | 工作树 `node compiler/tools/preflight.ts --task T-20261121-preflight-hooks-tickets --base develop` | **退出码 `0`**；第 1～5、8 项 `PASS`，第 6、7 项 `SKIP`；`patch_census` 双目录实跑合计 `S=51 F=22 T=6 R=271 W=103 K=36 G=9`（与 `P32-1` 基线完全一致） | 通过 |
| 造错单测（git 仓内） | 带 `.git` 的干净副本 `node compiler/tests/tools/preflight_hooks_tickets_test.ts` | **78 / 78 断言全过，失败 0**（耗时 69s） | 通过 |
| 造错单测（纯导出目录） | `git archive` 导出目录（无 `.git`）直接运行同一命令 | **退出码 `1`，报错 `不在 git 仓库里`**（见 §3 必改项 3） | **未过** |

---

## 2. 撤回变异（3 组）与独立留出探针（7 组）

### 2.1 撤回变异（在导出副本上临时注入，跑完自动销毁）

| 编号 | 变异内容 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| `M1` | 撤回 `preflight.ts` 台账状态列只追加检查（`checkLedgerAppendOnly` 恒返 `[]`） | `preflight_hooks_tickets_test.ts` 精准变红（`exit=1`） | 捕获 |
| `M2` | 对调 `preflight.ts` 传给 `patch_census.py` 的当前树与基准树目录顺序 | `preflight_hooks_tickets_test.ts` 精准变红（`exit=1`，增减符号由 `+1` 反转为 `-1` 被断言捕获） | 捕获 |
| `M3` | 将预测外诊断变化的返回码由 `2` 改为 `1` | `preflight_hooks_tickets_test.ts` 精准变红（`exit=1`，`期望退出码 2，实得 1`） | 捕获 |

### 2.2 独立留出探针（`H01`～`H07`）

| 编号 | 探针场景 | 期望行为 | 实测结果 | 判定 |
| :--- | :--- | :--- | :--- | :---: |
| `H01` | 工作树新建未忽略、未 `git add` 的源文件 `compiler/src/untracked_helper.ts` 后跑 `preflight.ts` | 拦截（退出码 `1`）：防止漏 `git add` 的新文件在本地靠工作树混过检查、到 `git archive` 验收副本时炸裂 | **`preflight.ts` 返回 `0`（全部通过）**——因第 507 行传了 `--untracked-files=no`（见 §3 必改项 2a） | **漏拦** |
| `H02` | 分支中间提交 `C1` 写入 8 位以上 `JENNY_LARK_SECRET` 明文赋值（或 `.orchestrator/state/x.json`），`C2` 将其 `git rm` 后跑 `preflight.ts` | 拦截（退出码 `1`）：编排器通过 `PREFLIGHT` 后会自动 `git push origin orch/<TaskID>`，`C1` 历史对象会直接推上 GitHub | **`preflight.ts` 返回 `0`（全部通过）**——因第 3 项只扫 `mb..HEAD` 净 diff，漏扫中间提交（见 §3 必改项 2b） | **漏拦** |
| `H03` | `Agent:` / `Task:` 尾标与末尾 `Co-Authored-By:` 之间隔一个空行（Claude CLI `claude -p` 真实产出的提交格式，如 `develop` 上的 `1c9eb3fc`、`2ecbcd44`、`0079e2b5`、`4be0d926`） | `preflight.ts` / `commit-msg` 正确识别尾标并放行；`tickets.ts` 正确扫出已合入 `Task:` 提交 | **双双失效**：① `parseTrailers` 只取最后一段，将真实合规提交误判为 `["缺 Agent: 尾标", "缺 Task: 尾标"]`；② `tickets.ts` 用 `%(trailers:key=Task)` 在 `develop` 上**漏扫 349 个提交、43 个唯一任务 ID**，导致 19 张已合入历史单被误标为 `待验收`（见 §3 必改项 1） | **误杀 + 漏扫** |
| `H04` | 台账 `D205` 行单元格含转义竖线 `a \| b`，追加 ` → **已修，待独立验收**` vs 篡改中间字符 | 追加放行，篡改拦截 | `splitRow` 正确处理 `\|`：合法追加返回 `[]`，篡改返回精确列差异 | 通过 |
| `H05` | 台账删除既有 `D100` 或 `T12` 整行 | 拦截（退出码 `1`） | 精确报 `D100 行在 HEAD 里被删除（台账严禁删改既有历史）` | 通过 |
| `H06` | 提交新增 `docs/rules/agent_collaboration.md` 同款 Lark Webhook URL + 说明文字含无值 `` `JENNY_LARK_SECRET=` `` | 均放行（不误报） | `scanSecrets` 返回 `[]`，零误报 | 通过 |
| `H07` | 交接单含两节 `## 完成情况汇总` 且第二节为空，或最后为 `## 验收结论`（退回返工）后实施方又提交 `## 完成情况汇总（返工）` | 空汇总拦截；`tickets.ts` 状态随最后一节正确翻转 | 空汇总精确拦截；`tickets.ts` 在 `待验收 → 退回返工 → 待验收 → 已验收待合入` 四态翻转准确 | 通过 |

---

## 3. 返工必改清单（共 3 项，均在同一分支修复）

### 必改 1：兼容尾标段落间的空行（修复 `H03`：`preflight.ts` 误杀 Claude CLI 提交 + `tickets.ts` 漏扫 43 个历史任务）

- **根因**：
  1. [`preflight.ts`](../handoff/T-20261121-preflight-hooks-tickets.md) 中 `parseTrailers`（第 263～274 行）按 `\n\s*\n` 切段后只读 `paras[paras.length - 1]`。而 `claude` CLI（编排器 V1 验收线主力 `claude -p`）生成的提交普遍在 `Agent: ...\nTask: ...` 后空一行再附 `Co-Authored-By: Claude ...`（`develop` 实测如 `1c9eb3fc`、`2ecbcd44`、`0079e2b5` 等），导致 `parseTrailers` 只看到 `co-authored-by`，误报缺 `Agent:` / `Task:`。
  2. `tickets.ts` 第 71 行 `scanLog` 使用 `git log --format="%(trailers:key=Task,valueonly)"`，Git 原生 `trailers` 遇到该空行同样截断。实测 `develop` 全历史：`%(trailers:key=Task)` 仅命中 **466 个提交 / 112 个唯一任务**，而正文行首匹配 `/^Task:\s*(T-\d{8}-[a-z0-9-]+)/gm` 命中 **815 个提交 / 155 个唯一任务**——漏掉 349 个提交、43 个任务；任务日志 §“没做 / 交接”提到的“20 张无合入记录显示待验收的历史单”中，有 **19 张**（如 `T-20261112-p27-nullable-slice-impl`、`T-20261117-p28-explicit-deref`、`T-20261119-decl-check-split-impl`、`T-20261118-d172`～`d189` 等）其实在 `develop` 上早有带 `Task:` 的合入提交，纯粹被该空行截断误判为 `待验收`！
- **要求**：
  1. `preflight.ts` 的 `parseTrailers` 从文末向上连续吸收所有“每行都形如 `<Key>: <Value>`（`^[A-Za-z][A-Za-z0-9-]*:\s*`）”的尾标段落，遇到第一个非纯尾标段落即停（这样既兼容紧邻写法，也兼容 `Co-Authored-By` 前隔空行的写法，且不会误吸正文段落）。
  2. `tickets.ts` 的 `scanLog` 改为扫描提交说明中的行首 `Task:` 标记（或复用同一多段尾标解析逻辑，单次 `git log` 读取提交消息与 `--name-only` 文件列表），补回被漏扫的 43 个已合入任务，并在任务日志中刷新 `tickets.ts status --active-only` 的真实统计数字。
  3. 在 `preflight_hooks_tickets_test.ts` 中新增“尾标与 `Co-Authored-By:` 之间隔空行”的回归断言（覆盖 `preflight` / `commit-msg` 放行与 `tickets.ts` 合入识别）。

### 必改 2：补齐工作树未追踪文件拦截与分支中间提交防泄漏扫描（修复 `H01`、`H02`）

- **根因**：
  1. `preflight.ts` 第 507 行使用 `git status --porcelain --untracked-files=no`，漏 `git add` 的新建源码文件完全不报错，且第 1 项 `*-check` 跑在工作树 `root` 上而非 `HEAD` 快照上，存在“工作树靠未追踪文件混过、导出副本验收炸裂”的漏洞。
  2. `preflight.ts` 第 521～522、574～577 行仅扫描 `git diff mb HEAD` 的终态净差异；若分支中间提交误把密钥或 `.orchestrator/`、`jenny.code-workspace`、`docs/design/archive/` 提交进历史、后续提交再删除，净 diff 为空但 `git push origin orch/<TaskID>` 仍会把密钥/越界文件推上远端。
- **要求**：
  1. 去掉 `--untracked-files=no`（默认 `git status --porcelain` 已自动忽略 `.gitignore` 中的 `node_modules` 等目录，同时保留现有的 `jenny.code-workspace` 与 `.orchestrator/` 豁免），使未忽略的未追踪文件同样报错拦截。
  2. 第 3 项（防越界路径与密钥扫描）除终态外，对 `mb..HEAD` 内每个非合并提交的触及路径与新增行（如 `git log --no-merges -p` / `--name-only` `mb..HEAD`）一并扫描，中间提交曾引入禁入路径或疑似密钥的同样报错拦截（提示中带上提交短 SHA 以便定位需 `rebase` 清理的提交）。
  3. 在 `preflight_hooks_tickets_test.ts` 中新增 `H01`（未追踪源文件拦截）与 `H02`（中间提交引入密钥/禁入路径后删除仍拦截）两条回归断言。

### 必改 3：支持在 `git archive` 纯导出目录（无 `.git`）中直接运行 `preflight_hooks_tickets_test.ts`

- **根因**：任务日志第 131 行与编排设计 §4.2 / §6.2 均约定验收线在 `git archive` 导出的干净副本上运行 `preflight_hooks_tickets_test.ts`。但该测试脚本第 61～62 行强依赖 `repoRootOf(process.cwd())`（查 `.git`），第 90 行 `seedSnapshot` 强依赖 `git ls-files`，在纯导出目录直接报错 `不在 git 仓库里`（退出码 `1`）。
- **要求**：
  1. 当 `repoRootOf` 返回 `null` 时，允许通过脚本自身路径（`import.meta.dirname` 向上两级，校验存在 `compiler/src/jenny.ts`）定位源码树根目录，`seedSnapshot` 回退为文件系统遍历拷贝（排除 `.git`、`node_modules`、`.orchestrator`）。
  2. 用例 9 中“扫描真实仓库 `docs/handoff/`”在无 `.git` 的纯导出副本下：要么用临时 `git init` 包装导出树验证 106 张交接单零异常解析，要么支持读取外部 `GIT_DIR`（编排器验收标准传参），确保在 `git archive` 导出目录中裸跑 `node compiler/tests/tools/preflight_hooks_tickets_test.ts` **零失败退出 `0`**。

---

## 4. 实施方 10 条自定口径核对与非阻塞小意见

- **任务日志 §“自行定的口径”第 1～10 条核对结果**：
  - 第 1 条（`merge-base` 差异基准）、第 2 条（三件套均须在差异内，台账点名只扫正文任务段且认“无需更新台账”豁免）、第 3 条（`JENNY_LARK_SECRET` 8 位以上实值防文档误报）、第 4 条（非 `.md` 新增行 `TEMP(T<数字>)`）、第 5 条（`commit-msg` 统一要求已登记 Agent 与 `T-YYYYMMDD-短名` 任务 ID，契合 `agent_collaboration.md` §1～§2）、第 6 条（预测按类别精确匹配 + 调试用 `--impact-filter`）、第 7 条（台账删除既有 `D`/`T` 行同样拦截）、第 8 条（`patch_census` 7 列全 0 判败防假 0）、第 9 条（双钩子认 `JENNY_SKIP_HOOKS=1`）、第 10 条（`tickets.ts --base` 与历史合入单归类规则）：**全部认可，予以固化**。
- **非阻塞小意见（顺手可做，不强制）**：
  - `preflight.ts` 第 2 项检查交接单汇总时，若交接单最后一节是 `## 验收结论` 且结论为“退回 / 返工 / 不通过”（即返工轮尚未在文末追加新的 `## 完成情况汇总`），当前第 548 行会命中返工前的旧 `## 完成情况汇总` 而放行；顺手加一句“若最后一节是退回返工结论且其后尚无新的完成情况汇总则判缺返工汇总”，可进一步防实施方返工后忘追加新汇总。
