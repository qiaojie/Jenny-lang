# T-20261206-retire-with-cli：退役 `--with-cli`（语料交叉校验的逐条起进程那一遍）

- **来自 / 交给：** claude-acceptance（按用户 2026-12-06 指示起草）→ agy-code（实施）→ claude-acceptance（独立验收）
- **分支和起点：** 新建分支 `T-20261206-retire-with-cli`，从本文档所在的 `develop` 提交拉出（`T-20261205-regress-efficiency-batch1` 已合入，`b8fd966d`）
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261206-retire-with-cli`（记得补链 `compiler/node_modules`）
- **必读：**
  - `compiler/tools/spec_corpus.ts` 文件头与 `crossCheck`（约 L536–L600）、`probeCliAll`、`pickCliSampleIndices`
  - `compiler/tools/regress.ts` 参数解析与 E16x 附跑段
  - `tools/orchestrator/gates.ts` `E16X_FULL_CLI_TRIGGERS` / `needsFullCliCrossCheck` / `RegressFullMode` / `regressModeLabel`、`computeAcceptanceFacts` 的 E16x 选档段
  - 上一单[返工复核报告](../tests/2026-12-06_regress_efficiency_batch1_acceptance_rework.md) §7（F1～F3）
- **结构设计卡：** 不适用（删一个分支并改档位映射，不新增结构）
- **落地的提案：** 无

## 用户已定（2026-12-06）

1. **彻底退役 `--with-cli`**：交叉校验里“全量 3115 条逐条起进程”那一遍删掉。理由（用户原话大意）：这一遍从没查出过差异，当初加它只是为了对比进程内各遍；状态隔离现在由 `resetCompilerState()` 加 E37 守着，进程内多遍已经能查出残留状态。
   - 验收线查证：git 历史与验收报告中没有一次差异是由逐条起进程那一遍单独查出的。
2. **保留 `--full` 与 `--fast` 两档：**
   - 常规单的独立验收跑 `regress --full --fast`（进程内 2 遍 + CLI 抽检）；
   - 触及敏感入口的单子、波次出口与里程碑复验，跑 `regress --full`（进程内 5 遍 + CLI 抽检）；
   - 敏感入口名单保留，只是升档目标从 `--with-cli` 改成 `--full`。
3. **保留 16 条 CLI 壳抽检**（`pickCliSampleIndices`，守 `jenny.ts` 参数解析与 `--ai-json` 外壳，并和进程内结果逐条对齐）。

## 要做什么

### A. `spec_corpus.ts`

1. 删除 `--with-cli` 模式和“逐条起进程”那一遍：
   - `crossCheck` 的 `mode` 只剩 `"full" | "fast"`；
   - `--dump` 输出里不再有 `cli` 字段；
   - 文件头和用法说明同步。
2. **`--full` 也跑那 16 条 CLI 壳抽检**（现在只有 `--fast` 跑）。否则敏感入口单从 `--fast` 升到 `--full` 后，反而少了 CLI 覆盖。汇总行两档统一写成“N 条 × K 遍 + CLI 壳抽检 16 条差异 0”。
3. 命令行再传 `--with-cli` 时**报用法错误、退出码 2**，提示“`--with-cli` 已于 2026-12-06 退役，用 `--full`”。不要静默忽略：旧脚本和旧交接单要能被拦下来。`--jobs` / `JENNY_XCHECK_JOBS` 仍用于抽检的并发，保留。

### B. `regress.ts`

1. 删除 `--with-cli`：参数解析、互斥校验、用法说明、文件头、E16x 行的标签都改；传入时同样报退出码 2，并给出退役提示。
2. **顺手修 F1：** 现在的入口守卫在软链接绝对路径下会静默以退出码 0 结束。推荐把 `scheduleRegressIds` / `SERIAL_TAIL_IDS` 移到独立模块（例如 `compiler/tools/regress_schedule.ts`），`regress.ts` 恢复无条件执行 `main()`，单测改为从新模块导入。不要再留路径比较式的守卫。

### C. 编排器（`tools/orchestrator/`）

1. `gates.ts`：
   - `E16X_FULL_CLI_TRIGGERS` 改名为 `E16X_FULL_TRIGGERS`，名单不变；`needsFullCliCrossCheck` 改名为 `needsFullCrossCheck`；
   - 命中名单时跑 `--full`，否则跑 `--full --fast`；
   - `RegressFullMode` 只剩 `"fast" | "full"`；
   - `regressModeLabel` 在缺省或遇到旧值 `"with-cli"` 时显示 `regress --full`（旧状态兼容）；
   - 删掉文件头和注释里的旧口径。
2. `state_machine.ts`：`measurements` 写入前照旧删除 3 个旧键；`sendDoneCard` 继续兼容读旧键 `regress --full --with-cli`（读旧批次状态用），新数据不再写这个键。改掉文件头注释。
3. `store.ts` `FULL_GATE_RE` 的警告文案改成现行口径；`notifier_lark.ts:229`、`types.ts:13` / `:113`、`prompts.ts` 里的旧口径一并改（`prompts.ts:159` 的实施期例外清单改为引用 SOP §5 / `E16X_FULL_TRIGGERS` 的完整 7 个入口，即 F3）。
4. **F2（建议一并做）：** `store.ts` `reclaimStaleHeavyGateLock` 的“归还”分支用 `renameSync`，会覆盖他人的新锁。改用 `linkSync(reclaimed, lock)`，遇到 EEXIST 就放弃；或者去掉归还分支，改成 rename 前再读一次锁文件，token 不符就不动。要做的话补一条测试锁。

### D. 测试

- `regress_efficiency_test.ts`：
  - 改名后的触发判据，名单 7 个入口逐一断言；
  - `spec_corpus --cross-check --with-cli`、`regress --full --with-cli` 都退出 2 且提示已退役；
  - `--full` 汇总行含“CLI 壳抽检 16 条”；
  - 调度函数改从新模块导入。
- `orchestrator_v1_test.ts`：
  - Mock runner 里匹配 `--with-cli` 的分支改成匹配 `--full`（注意 `--full --fast` 与 `--full` 要能区分）；
  - `case6`、`case13`、`case16` 等处的期望文案和注释改成现行档位；
  - `case16(b)` 改为断言敏感入口升 `--full`，事实块、`factsVerdict`、`measurements` 写的都是 `regress --full`。

### E. 文档同步（只改现行规则与设计；历史日志、验收报告、台账、归档不改）

- `acceptance_sop.md`：§2 编排提示、§2.2 分档表（敏感入口与波次出口行改为 `--full`）、`skip_regress` 说明、§7 第 1 条；
- `implementation_sop.md`：§5“`--full` 归验收线”一段、§6 第 6 条；
- `agent_collaboration.md`：L129 交接单模板说明、L208；
- `agent_orchestrator_design.md`：§1.2 第 3 条、架构图 `GATE` 节点、§4.1 `skip_regress` 注释、§4.2 `ACCEPTING` 行，并加一行修改记录；
- `regression_catalog.md` E16x 段：改为两档口径，注明 2026-12-06 退役 `--with-cli` 及理由；
- `tools/README.md`，以及 `docs/plan/todo.md` 中本单相关条目。

## 不做什么

- 不改 `compiler/src/`，不改任何门禁项的判据，不动 E1～E47 的内容。
- 不改进程内 5 遍 / 2 遍的组成，也不改 CLI 抽检的选样规则。
- 不改历史文档里“`regress --full --with-cli` 39/39”之类的实测记录。

## 完成标准

1. `npx --prefix compiler tsc -p tools/tsconfig.json` 与 `npm --prefix compiler run typecheck` 都是 0 错误。
2. `node tools/tests/regress_efficiency_test.ts`、`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts` 全绿。
3. `cd compiler && node tools/regress.ts` 全量全绿，`--catalog` 一致。本单改了 `regress.ts` / `spec_corpus.ts`，属于敏感入口，另跑一次 `node tools/regress.ts --full`（5 遍 + CLI 抽检差异 0），并记录 E16x 耗时，与退役前同机的 `--with-cli`（788 秒）对照。
4. 实测 `node tools/regress.ts --full --with-cli` 与 `node tools/spec_corpus.ts --cross-check --with-cli` 都退出 2，并打印退役提示。
5. 用软链接绝对路径调用 `regress.ts --only E3`，能正常输出并退出 0（F1）。
6. `rg -- "--with-cli" tools/orchestrator compiler/tools docs/rules docs/design/tools tools/README.md` 只剩退役提示、旧键兼容和修改记录。
7. `node tools/preflight.ts --task T-20261206-retire-with-cli --base develop` 退出码 0。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261206-retire-with-cli.md`，每项修复标明是根本解决还是临时补丁；在本文末写 `## 完成情况汇总`。提交带 `Agent:`、`Task:` 标记。
2. 告诉用户结果，交 claude-acceptance 独立验收。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** `agy-code`，2026-12-06
- **分支与提交：** `T-20261206-retire-with-cli`（worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261206-retire-with-cli`），实现提交 **`8f68b9bc`**（任务日志与本汇总随后续 `docs(tasks)` 提交）
- **详细记录：** [`docs/log/tasks/T-20261206-retire-with-cli.md`](../log/tasks/T-20261206-retire-with-cli.md)

### 逐项交付（全部为根本解决，零临时补丁）

- **A. `spec_corpus.ts`**：删除 `--with-cli` 模式与全量逐条起进程一遍；`crossCheck` 收敛为 `"full" | "fast"`，两档均跑 16 条 CLI 壳抽检，汇总行统一为 `N 条 × K 遍（…）+ CLI 壳抽检 16 条差异 0`；`--dump` 移除 `cli` 字段；传入 `--with-cli` 报退役提示退出 2。
- **B. `regress.ts` + F1**：删除 `--with-cli`（传入报退役提示退出 2）；将 `SERIAL_TAIL_IDS` / `scheduleRegressIds` 抽至独立叶子模块 `compiler/tools/regress_schedule.ts`，`regress.ts` 移除路径比较守卫恢复无条件 `await main()`，软链接绝对路径调用 `regress.ts --only E3` 实测正常输出并退出 0。
- **C. 编排器 + F2 / F3**：`gates.ts` 更名 `E16X_FULL_TRIGGERS` / `needsFullCrossCheck`，敏感入口升 `--full`，`RegressFullMode` 收敛为 `"fast" | "full"`，`regressModeLabel` 兼容旧值 `"with-cli"` 映射为 `regress --full`；`state_machine.ts` 保留读旧键兼容、不再写旧键；`store.ts` F2 归还分支改用 `linkSync`（`restoreReclaimedLock`）并在 rename 前二次校验 token；F3 对齐 `prompts.ts`（完整 7 个入口）与其余旧注释。
- **D. 单测与实测**：双类型检查 0 错误；`regress_efficiency_test.ts` **26 / 26**、`orchestrator_v1_test.ts` **305 / 305**、`orchestrator_v1_1_test.ts` **242 / 242**；`regress.ts --catalog` **314 / 314 一致**；`regress.ts` **47 / 47**（364.9s）；`regress.ts --full` **47 / 47 + `E16x --full` 3115 × 5 遍 + CLI 16 条抽检差异 0**（`E16x` **70.2s** vs 退役前同机 `--with-cli` 788s，下降 91.1%；整轮 420.9s）；双 CLI 传 `--with-cli` 均退出 2。
- **E. 文档同步**：同步 `acceptance_sop.md`、`implementation_sop.md`、`agent_collaboration.md`、`agent_orchestrator_design.md`、`regression_catalog.md`、`tools/README.md` 与 `docs/plan/todo.md`，`--with-cli` 全局检索仅剩退役提示、旧键兼容与历史修改记录。
- **`preflight.ts`**：随本汇总提交后核验退出码 0。

## 验收结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-12-06；报告 [`docs/tests/2026-12-06_retire_with_cli_acceptance.md`](../tests/2026-12-06_retire_with_cli_acceptance.md)
- **核对结果：**
  - A～E 与 F1～F3 全部落实；
  - 4 刀撤回变异（MA～MD）精准变红；
  - `regress --full` 47/47，E16x 74.5 秒（退役前 `--with-cli` 788 秒），`--catalog` 314/314，preflight 退出码 0；
  - 修法判定为根本。F2 还剩一个可忽略的理论窗口，记为告知。
