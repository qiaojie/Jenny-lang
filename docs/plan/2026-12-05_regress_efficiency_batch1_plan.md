# 回归与编排门禁提速计划（第 1 批）

> **状态**：实施中（2026-12-05，分支 `T-20261205-regress-efficiency-batch1`）
> **来源**：2026-12-05 用户确认先做性价比最高的回归与编排门禁提速项（兼吸收 2026-12-02 已拍板的 E16x 验收降频与同日 `todo.md` 编排器错峰锁）
> **类型**：工具与门禁执行层提速（短计划，不改语言规则、不改编译器检查与运行语义、不改语料与期望码）

---

## 1. 目标与不做

### 目标（5 项核心提速 + 1 项零基线变动去重）

1. **编排器跨批次全局重型门禁互斥锁**（`tools/orchestrator/store.ts`、`state_machine.ts`）：在 `.orchestrator/locks/heavy-gate.lock` 建立跨批次原子排他锁（含僵死 PID 回收与排队心跳日志），允许各批次并行调用 LLM，进入 `PREFLIGHT` / `ACCEPTING` 重型门禁自动错峰串行，消除 2 核宿主机多批满载下的 `E38` 墙钟误报与 swap 抖动。
2. **E16x 验收降频 + CLI 壳层抽检**（`compiler/tools/spec_corpus.ts`、`compiler/tools/regress.ts`、`tools/orchestrator/gates.ts`）：新增 `--cross-check --fast`（进程内顺序 + 1 个固定随机种子 `20261114` + 确定性抽样 ~16 条代表语料跑真实 CLI `--ai-json` 壳层对比）；单次验收默认走 `--fast`，仅当改动触及敏感入口（`jenny.ts` / `check_file.ts` / `state_reset.ts` / `spec_corpus.ts` / `regress.ts` / `state_scan.ts` / `state_guard.ts`）或波次出口显式 `--with-cli` 时才跑全量 3115 条 CLI 子进程。
3. **验收复用 PREFLIGHT 同提交 `impact_scan`**（`tools/orchestrator/types.ts`、`store.ts`、`gates.ts`、`state_machine.ts`）：PREFLIGHT 第 6 项通过且 0 预测外变化时持久化 `lastPreflightImpact`；ACCEPTING 在同提交（仅隔 `docs/orchestrator/` 同步、无合并）且 `mergeBase` 未变时直接复用，不重扫 8112 文件；否则自动退回实跑（失败关闭）。
4. **`regress.ts` 多核并发调度 + `E38` 独占串行收尾**（`compiler/tools/regress.ts`）：新增 `--jobs=N`（默认 `availableParallelism()`，支持 `JENNY_REGRESS_JOBS`，`--jobs=1` 串行），按重项优先（LPT）并发执行除 `E38` 外的全部门禁项，并发池清空后独占单核串行跑 `E38`；表格仍按 `E1`～`E46` 原序输出。
5. **热点脚本内部零语义损耗提速**：
   - **E36 `ty_audit.ts --gate`**：`--gate` 模式结算完 `typeOf` 写入冲突后直接早退（跳过不用的 `generateJs` / `coreOf` / `resolveModule` / 全 AST `walk`）；`tyWriteAudit.cb` 改为惰性序列化（节点仅写 1 次不调用 `keyOf`）。
   - **E16 `spec_corpus.ts`**：正例 `execRun` 复用 `probe()` 已跑完的 `checkFile` 结果，去掉同文件连续两遍 `checkFile`。
   - **E10 `m1_gate.ts`**：删除与 `E13` 100% 重复的 20 次 `execFileSync("jenny check")` 循环（进程内配对 `seed_10` 与未配对 `E0108` 断言保留，`E10` 基线 `6 passed` 不变；端到端 CLI 仍由 `E13` 守卫）。

### 不做

- 不修改 `compiler/src/` 任何语义检查、降级或运行时逻辑。
- 不修改任何规范文件、语料或诊断期望码。
- 不在本单退役 `E7`/`E12` 或重写 `E9`/`E20` 内部单测（留第 2 批）。

---

## 2. 验收标准

1. **工具类型检查**：`npm --prefix tools run typecheck` 与 `cd compiler && npm run typecheck` 均为 0 错误。
2. **编排器单测**：`node tools/tests/orchestrator_v1_test.ts`、`node tools/tests/orchestrator_v1_1_test.ts` 全绿，并新增单测覆盖：
   - 全局重型门禁锁：活 PID 阻塞排队直至释放、僵死 PID 锁自动清理接管、异常释放；
   - E16x 降频：常规单走 `--fast`，改动触及敏感入口自动升级 `--with-cli`；
   - `impact_scan` 同提交复用 + 基准前进/合并/非 `docs/orchestrator/` 改动自动退回实跑（失败关闭）。
3. **编译器回归等价性**：
   - `ty_audit.ts --gate` 改前/改后输出的单元数、求值数、冲突数、flip 数逐字一致；
   - `spec_corpus.ts --strict` 改前/改后输出逐字一致；`--cross-check --fast` 差异 0；
   - `regress.ts`（默认并发）与 `--jobs=1` 全量 46/46 全绿，摘要一致，`--catalog` 一致；
   - 导出副本（提交态）自检与耗时对照回填任务日志。
