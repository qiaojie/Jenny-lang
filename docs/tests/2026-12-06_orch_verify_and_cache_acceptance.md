# T-20261206-orch-verify-and-cache 独立验收报告

> **任务**：编排实施期 Verify RPC（`node tools/orchestrator.ts verify`）、`impact_scan.ts` 双树缓存与 2 核分片、`formal_check` / `impact_scan` 中性合入缓存保活
> **验收对象**：分支 `T-20261206-orch-verify-and-cache` @ `09ebedce`（基线 `develop` `6120b428`；计划 `e4f819c4`、实现 `597d96ce`、日志 `09ebedce`）
> **验收线**：claude-acceptance（2026-12-06）
> **结论**：首轮**需返工**（R1：verify 期间 HEAD 变化时，回归结果会记到未经回归的提交上）→ 返工复核**已验收**（见文末“复核”节）

## 1. 验证方式与范围

按用户要求，实施线已跑过的套件**不重跑**（tsc、`orch_verify_and_cache_test` 23 条、`regress_efficiency_test` 33 条、`preflight_hooks_tickets_test` 205 条、`orchestrator_v1` 305 条、`orchestrator_v1_1` 242 条，合计 808 条，数字以实施日志为准）。本轮只做代码审读，再在导出副本 `git archive 09ebedce` 上跑针对性探针和变异，测试总耗时约 1 分钟：

| 编号 | 内容 | 结果 |
| :--- | :--- | :--- |
| P1 | 头部漂移探针：用 `runPreflightGate(skipClosure)` 模拟 verify；在 mock 的 regress 步骤里提交一处代码改动 C1b，模拟实施 Agent 在主控跑回归期间又提交 | **复现缺陷**：`regressCache.headCommit === C1b`（未经回归的提交被记为全绿） |
| P2 | 分片确定性：`--filter docs/tests/2026-11-14_s2_2_2_batch2_probes`（120 个可比文件，超过 32 的分片门槛）。依次跑 `--jobs 1`、`--jobs 2`、双树冷缓存、双树命中，以及“基准命中 + 当前 2 路分片” | 5 份 `results` 逐字节相同；双树命中 0.4 s；分片路径 2.5 s，确认真的走了 2 个子进程 |
| M1 | 变异：把分片合并改成只取第 0 片（`parts.slice(0, 1)`） | 专项单测 [2] “`--jobs 1` 与 `--jobs 2` 字节级一致”**仍为 ✅**（单测覆盖缺口，见 N2）；真实分片运行由运行时守卫“子进程漏了文件”抛错，退出码 1（失败关闭） |
| 基线 | 未变异导出副本跑专项单测，作为 M1 的对照 | 22/23：唯一失败是“会话外调用 verify”。原因是导出副本不是 git 仓库，`orchestrator.ts` 在进入 verify 分支前就因取不到 git 根退出。属于副本环境假象，与 M1 无关 |

`regress.ts` 不引用 `impact_scan`、`preflight` 或编排器代码（已 grep 核对），本单也没有改 `compiler/src/`，因此本轮不需要跑回归。`patch_census` 不适用，S/F/T/R/W/K/G 都是 0 变化。preflight 本轮没跑，留到复核时在返工后的提交上跑一次。

## 2. 阻塞项

### R1 verify 的回归结果没有钉在被测提交上（会话并发下门禁可被绕过）

- **位置**：
  - `tools/orchestrator/gates.ts:348`：`runPreflightGate` 在 regress 和 `--catalog` **跑完之后**才读 `HEAD`，写进 `regressCache.headCommit`。函数开头（`:291`）其实已经取过 `headBefore`，但只用于判断 formal 能否复用。
  - `tools/orchestrator/state_machine.ts:1374`：verify 处理器开头取了 `headSha`，结束时没有和当前 HEAD 比对，也没有再查一次工作区是否干净（脏区只在开头查过）。
  - 回归直接在活工作区 `<wt>/compiler` 跑（`gates.ts:341`），不是导出副本。
- **为什么是新问题**：老流程里 `runPreflightGate` 只在 PREFLIGHT 调用，那时没有 Agent 在跑，这个时序缺口碰不到。本单让它**在实施 Agent 会话进行中**被调用，Agent 能在回归期间提交或改文件，缺口就暴露了。
- **触发场景（现实可达）**：verify 要跑约 5～10 分钟（preflight 加 47 项回归加 `--catalog`），而 Agent 的 shell 工具多有短超时（例如 Claude Code 的 Bash 默认 2 分钟）。客户端超时被杀后，服务端照跑；Agent 再调 verify 只会拿到 409，于是很可能接着改代码、提交 C1b。回归结束时 HEAD 已是 C1b，`regressCache` 就记成“C1b 全绿”。
- **后果**：Agent 接着只提交中性文档 C2。PREFLIGHT 的 `regressReusable(C1b → C2)` 判为中性，复用缓存；ACCEPTING 的 `computeAcceptanceFacts` 同样复用分项，只补跑 E16x。**C1b 的代码改动全程没有跑过 47 项回归**，却以全绿进入验收。P1 已复现前半段，后半段是现有复用判据的正常行为。
- **同根问题**：
  - `verify_rpc.ts:32` 的 `close()` 只断开连接，**不等正在执行的处理器结束**（`state_machine.ts:1465`）。会话结束或超时后，孤儿 verify 会继续在工作区跑回归，结束后还会改写 `t.lastPreflight*` 并 `save()`，这时状态机可能已进入下一阶段，甚至开了新的返工会话。
  - 两条都属于“门禁结果和被测对象脱钩”，应一起修。
- **修法建议（根本解决）**：
  1. `runPreflightGate` 以开头的 `headBefore` 作为唯一被测提交。结束时若 `HEAD !== headBefore`，或工作区出现非排除项的脏改动，就失败关闭：不返回 `regressCache`、`impact`、`formal`，`tail` 写明“自检期间工作区或 HEAD 发生变化”。PREFLIGHT 走同一路径，零额外成本。
  2. Verify 服务端记录在途的 handler promise，`close()` 等它结束（或中止）后再返回。处理器写状态前还要确认本会话仍然有效，会话已关闭就丢弃结果。
  3. 补测试：在 mock 的 regress 步骤里提交或改文件，断言 verify 不入账、PREFLIGHT 重新实跑；再断言会话关闭后迟到的 verify 结果不写状态。

## 3. 非阻塞项

- **N1 提示词没交代 verify 的耗时与超时**（`tools/orchestrator/prompts.ts:159`）：第 4 步应写明 verify 可能跑 5～10 分钟，要用足够长的 shell 超时（≥ 15 分钟）前台等待，不要后台化，返回前不要改动工作区。这是 R1 的触发条件，即使修了 R1，也能避免反复失败关闭。
- **N2 分片单测是空转的**：`tools/tests/orch_verify_and_cache_test.ts:154` 用的过滤器 `compiler/tests/lexer` 只匹配 **1 个**可比文件，低于 32 的分片门槛；并且双侧都没缓存时各分 1 个 worker，所以 [2] 节从未走到分片路径。M1 变异证实这条断言抓不住分片合并错误。建议换成 ≥ 32 个文件的目录（例如 P2 用的 120 个文件，约 2.5 s），并加一次“基准命中、当前分片”的调用。运行时守卫“子进程漏了文件”能兜住丢片，所以不阻塞。
- **N3 实施日志未记 preflight 实测**：日志 §2 只有 tsc 和 5 个工具套件，没有本单分支上的 `preflight` 结果。返工时请补上（正好可以顺便验证双树缓存在真实 preflight 里的命中情况）。

## 4. 已核对无问题

- **`tools/lib/neutral_paths.ts`**：`isRegressNeutralPath` 从 `gates.ts` 原样搬过来，有再导出，旧调用方不变。`isImpactNeutralPath` 另外排除 `.jn`、`.jni`、`.toml`。`impactTreeKey` 过滤中性路径后对 `ls-tree` 取哈希；修订号解析失败时返回 `null`（禁用缓存）。
- **树键能代表扫描结果**：`impact_scan` 子进程动态加载**各自那棵树**的 `compiler/src/check_file.ts`，所以“非中性内容相同则结果相同”成立。`formal_check` 只读 `formal/`，而 `formal/` 不属于中性路径，放宽后的 `formalCacheUsable` 只看净 diff 是安全的；带入代码的合并提交照样失效。
- **`impactCacheUsable`**：额外排除本单任务日志，防止 `impact-predict` 改动后绕过比对。实际上 PREFLIGHT 会在 C2 上重跑 preflight（双树命中），并刷新 `lastPreflightImpact`。
- **verify 入账口径**：
  - `impact2` 和 `fail` 都不入账，并清掉旧的 regress 和 impact 缓存；
  - formal 只保留 `pass`；
  - PREFLIGHT（`doPreflight`）不传 `skipClosure`，三件套闭环照查；
  - `--skip-formal` 只在主控核实缓存有效后才透传。
- **RPC 本身**：
  - 只绑定 `127.0.0.1`；
  - 256-bit Token 用 `timingSafeEqual` 比对；
  - 方法和路径不对返回 404，Token 不对返回 403，有请求在执行时返回 409；
  - 请求体超过 64 KB 截断；
  - `requestTimeout = 0`，适配长回归。
- **分片与缓存**：
  - 分片按文件名合并，与分片方式无关；`--reverse` 时不读写缓存；
  - 基准和当前两侧共用一个目录，按 LRU 保留 24 份；
  - 旧格式的键（提交号）会自然失效。

## 5. 修法性质与补丁普查

- **本单各项修法都是根本方案**（统一中性判据和树键，verify 走主控的唯一门禁通道），没有新增临时补丁。R1 也属根本修法范畴：把门禁结果钉在被测提交上。
- `patch_census`：不适用（未改 `compiler/src/`）。

## 需留意事项（告知）

- impact 缓存键从“merge-base 提交号”改成了 `tree-<sha256 前 32 位>`。合入后第一次 preflight 会冷跑一次基准侧（约 2～3 分钟），之后正常命中。

## 流程摩擦

- 本单没有 `docs/handoff/T-20261206-orch-verify-and-cache.md` 交接单，只有短计划和任务日志。按验收 SOP，验收结论应追加到交接单末尾，所以本轮结论只写在本报告里，没有改实施方的计划和日志。复核结论也会写在本报告里。

## 复核（返工后，2026-12-06）

> **复核对象**：`a41e9301`（修复）＋ `f05078eb`（日志补记）
> **复核结论**：**已验收**

按用户要求，实施线已跑的 tsc、专项 27/27、V1.1 242/242 和 preflight 都不重跑。只在导出副本 `git archive f05078eb` 上做两件事：重放首轮探针，以及变异检查。导出副本先 `git init` 成仓库，消除首轮“会话外 verify”那条环境假象。

### 探针重放

| 编号 | 内容 | 首轮 | 复核 |
| :--- | :--- | :--- | :--- |
| P1 | regress 步骤中途提交 C1b（HEAD 漂移） | `regressCache.headCommit === C1b`（未测提交记为全绿） | `outcome: fail`，没有 `regressCache`；tail 为“HEAD 从 … 变为 …，本次结果作废且不入账” |
| P1′ | regress 步骤中途留下未提交的脏改动 | 未测 | `outcome: fail`，没有缓存；tail 列出 `M compiler/src/m.ts` |
| Pc | 处理器在途时调用 `close()` | 首轮由代码审读发现 | 事件顺序为 `start → handlerEnd(isClosed=true) → closeResolved`，`close()` 等在途处理器结束才返回；关闭后的新请求返回退出码 1（503） |

### 变异（各在独立导出副本里跑专项单测，每次约 82 s，并发执行）

| 编号 | 变异 | 结果 |
| :--- | :--- | :--- |
| 基线 | 不改 | 27/27 |
| M2 | `gates.ts` 去掉 regress 和 `--catalog` 后的漂移检查，`regressCache` 改回取结束时的 HEAD | **被杀**：P1a、P1b 两条失败 |
| M3 | `verify_rpc.ts` 的 `close()` 不等在途处理器 | **被杀**：close 收尾和 P1c 两条失败 |
| M4 | `state_machine.ts` 去掉 `req.isClosed()` 检查 | **被杀**：P1c 失败 |
| M5 | `state_machine.ts` 去掉结束时的 HEAD 与工作区双验 | 存活。这是第二道防线：`runPreflightGate` 的漂移检查（M2 锁定）已先挡住，两道检查之间只有同步代码，窗口近乎为零。按冗余防线接受，不要求补测 |

### 审读要点

- **R1 修好了，属根本修法**：
  - `runPreflightGate` 以开头的 `headBefore` 作为唯一被测提交，复用判据也改用 `headBefore`。
  - 所有出口在返回结果前都调用 `checkWorktreeDrift`，包括 preflight 非 0、exit 2、`skip_regress`、复用、实跑这几条路径；发现漂移就失败关闭，不返回 `formal`、`impact`、`regressCache`。PREFLIGHT 也走这条路径。
  - `listWorktreeDirty` 收成单一定义，git 失败时按“脏”处理（失败关闭）。
- **同根问题已修**：`close()` 先置 `closed`、拒收新请求，等在途处理器结束后再断开连接；处理器写状态前先查 `isClosed()`，会话已关闭就丢弃结果。代价是会话结束时最多要等一次 verify 跑完，这是正确的取舍。
- **会不会误判漂移**：回归和 `--catalog` 在工作区里不留未追踪文件。依据是主工作区和前几单验收 worktree 跑完 `regress --full` 后 `git status` 都是干净的。所以结束时查一次干净不会造成误判。
- **N1 已改**：提示词写明 5～10 分钟、≥ 15 分钟前台超时、不要后台化、返回前不要改动工作区，有单测 [8] 断言。
- **N2 已改**：改用 120 个文件的目录，并加了“基准命中、当前 2 路真分片”的调用（本次基线耗时从 16 s 涨到 82 s，主要是这部分）。
- **N3 已补**：任务日志 §4.2 记了 `a41e9301` 上 preflight 的实测：退出码 0，30.7 s，patch_census 七列净增都是 0。

### 剩余风险（告知，不阻塞）

- 回归仍在活工作区里跑。如果有人在回归期间改了文件、结束前又改回原样，“结束时比对 HEAD 和工作区”查不出来。这需要刻意操作，提示词也已禁止。根治办法是让 verify 在被测提交的导出副本里跑回归，可留作以后的优化。
- 实施方跑 preflight 时用了 `--skip-closure`，因为本单没有交接单，第 2 项三件套闭环天然通不过。这是首轮“流程摩擦”里那条的延续，不影响代码结论。
