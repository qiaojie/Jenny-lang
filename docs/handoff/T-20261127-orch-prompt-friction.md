# T-20261127-orch-prompt-friction：编排器提示词与工程规则四处摩擦清障（A-fast）

- **来自 / 交给：** claude-code（起草，用户 2026-11-27 拍板 `A-split`）→ 实施方待用户指派（建议 `claude-code`）→ `claude-acceptance`（轻量独立验收）
- **执行模式：** 手动单，**不走编排**。本单改的是编排器自己的提示词，用编排器跑自己风险太大。
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 A 的子切片 **A-fast**。
- **分支和起点：** 从最新 `develop` 建 `T-20261127-orch-prompt-friction`。
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261127-orch-prompt-friction`，不碰主工作区。
- **合入时机：** 编排器后台进程启动时加载 `tools/`。合入后正在跑的批次仍用旧提示词，要等下次 `run` / `watch` 重启才生效；在任务日志写明合入时各批次所处阶段。
- **与 A-gate 的关系：** 姊妹单 [`T-20261127-orch-fuzz-baseline-replay`](./T-20261127-orch-fuzz-baseline-replay.md)（A-gate）也会动 `prompts.ts`，**本单先合入，A-gate 从合入后的 `develop` 开工**。
- **结构设计卡：** 不适用（只改提示词文字、一处号段注入与 SOP 文字，不改状态机与门禁逻辑）。
- **落地的提案：** 无。

## 背景

`B-20261126-wave1-tail` 三单里，以下摩擦每单都踩（计划 §1.2 第 4 条；问题详情见批次 [`issues/`](../orchestrator/batches/B-20261126-wave1-tail/issues/) 的 P01、P03、P04、P11、P14、P15、P18）：

1. 验收提示词要求撤回变异的临时副本“排除 `docs/`”，但 `spec_corpus` 与 `E28` / `E32` / `E33` / `E36` 要读 `docs/design/`、`docs/tests/`，连续三单 ENOENT；
2. 实施提示词只说“从本批次 `fuzz_seeds.json` 号段取号”，没给号段，实施方只能反查 `store.ts` 自己算；
3. 合并解冲突提示词缺实操细节（`tools/` 的类型检查命令、生成物带冲突标记直接跑 `*-sync` 会 `SyntaxError`、`plan.md` 冲突怎么处理）；
4. G-41 返工中“修一破一”已命中铁律 5，却没有停下写结构方案交用户确认。

## 要做什么

1. **撤回变异临时副本保留 `docs/`**（[`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts) `acceptWorktreeNote()`）：把“复制整个验收 worktree，只排除 docs/、.git 与 node_modules 软链”改为“只排除 `.git` 与 `node_modules` 软链（保留 `docs/`：`spec_corpus`、`E28`、`E32`、`E33`、`E36` 要读规范与测试探针）”。其余说明（再软链 `compiler/node_modules`、测完删临时目录、`--only` 加速）保留。
2. **实施提示词直接给出本批次 fuzz 号段**（`promptStep0Impl()` 第 4b 条、`promptImplementing()` 收尾第 4 条）：
   - 用 [`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts) `batchSeedRange(batchId)` 算出 `[起, 止)`，写进提示词原文；
   - 同时写清登记表格式（`schema_version`、`batch_id`、`seed_range`、`allocations[]` 的 `seed` / `task_id` / `phase` / `allocated_at`），表不存在时按此格式新建；取号前与全局 `docs/tests/fuzz_seeds.json` 的 `historical_used_seeds`、`allocations` 去重；
   - **不改** `PREPARE` 状态，不预建空表（`allocateFuzzSeed()` 已能按需新建）；
   - `prompts.ts` 现在只依赖 `types.ts` 与 `accept_rules.ts`，引入 `store.ts` 会带进 `preflight.ts`、`tickets.ts`。**先查有没有循环导入**（先例：`T-20261126-orch-acceptance-self-commit` 单测全绿，真实入口却因循环导入撞顶层 `await` 死锁）。有风险就把 `batchSeedRange` 及其常量挪到无依赖的叶模块，`store.ts` 改为从那里导入并原样导出，保持对外接口不变。
3. **合并解冲突提示词补实操细节**（`promptAcceptMergeConflict()`）：
   - 生成物冲突：先清掉冲突标记（如 `git checkout --theirs <生成物>` 或手工删标记），再重跑对应 `*-sync`，不要带着标记直接跑；
   - 冲突涉及 `tools/` 时，类型检查用 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`（worktree 里 `tools/` 没有自己的 `node_modules`）；
   - 批次 `plan.md` 冲突：保留双方任务行的并集即可，锚点块之后由编排器 `plan_sync` 重写，不必逐字调和。
4. **领域核查清单与铁律 5 刹车分层落位**：
   - 在 [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) 写入“控制流壳正交核查清单”：涉及控制流壳或类型推导的改动，逐格核对 **四壳**（`if` / `match` / `catch` / `??`）× **四位置**（有期望 / 无期望值位 / 顶层语句丢弃位 / 嵌套丢弃位）× **双来源**（字面量 / 已定型值）。位置放 §4.1，或 §5 G2 正交扫描处，以更贴切者为准，在任务日志写一句理由；
   - `promptImplementing()` 只**引用**该清单，不在提示词里写语言领域规则；
   - 在 `promptImplementing()` 返工分支（`o.rework === true`）写明铁律 5 刹车：**同类问题连续两轮复发，或上一轮修复引入新缺陷（修一破一）时，立即停止改代码，在任务日志写出完整真值表 / 结构方案，返回 `NEED_HUMAN` 等用户确认**，不得继续打补丁。与 AGENTS.md 铁律 5、实施 SOP §4 的现行措辞对齐，不另立新口径。

## 不做什么

- 不改 `state_machine.ts`、`gates.ts`、`store.ts` 的状态与门禁逻辑（`batchSeedRange` 挪到叶模块、对外接口不变的不算）；不碰 `reworkCount`。主控 fuzz 基线重放是 A-gate 的范围。
- 不改 `compiler/`、`library/`、语言规范。
- 不改 AGENTS.md 铁律原文。

## 需要停下来问

- 号段注入无论怎么挪模块都会引入循环导入；
- SOP 清单的落点与现行 §4.1 / §5 的结构冲突，需要重排章节。

## 完成标准

1. `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 0 错误。
2. 先红后绿补单测（放进 `tools/tests/orchestrator_v1_1_test.ts` 或 `orchestrator_v1_test.ts`），至少断言：
   - `promptAccepting()` 生成的文本不再含“排除 docs/”，含“保留 docs/”；
   - `promptStep0Impl()` / `promptImplementing()` 生成的文本含该批次 `batchSeedRange` 的两个端点数字；
   - `promptAcceptMergeConflict()` 生成的文本含 `tools/tsconfig.json` 类型检查命令与“先清冲突标记再重跑 `*-sync`”；
   - 返工轮 `promptImplementing({ rework: true })` 含铁律 5 刹车与 `NEED_HUMAN`，非返工轮不含刹车段。
   
   `node tools/tests/orchestrator_v1_test.ts`、`node tools/tests/orchestrator_v1_1_test.ts` 全绿。
3. **真实入口**（协作规范 §4 起草自查第 5 条）：`node tools/orchestrator.ts status` 与 `node tools/orchestrator.ts validate B-20261127-wave1-tail-mines` 正常退出、不挂起；提交时 `pre-commit` / `commit-msg` 钩子真实触发并通过。
4. `node compiler/tools/docs_audit.ts` 失效链接 0。
5. 任务日志 `docs/log/tasks/T-20261127-orch-prompt-friction.md`，含“## 需留意事项（告知）”与“## 流程摩擦”；本文末追加“## 完成情况汇总”（`🔎 自检通过，待独立验收`）。

## 完成后

1. 提交到 `T-20261127-orch-prompt-friction` 分支（主题带 `[<Agent 标识>]`，结尾带 `Agent:`、`Task: T-20261127-orch-prompt-friction`、`Co-Authored-By`），不推送。
2. 告诉用户结果；交 `claude-acceptance` 轻量独立验收（核对提示词 diff、单测与真实入口），通过后由用户合入 `develop`，再开 A-gate。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收（`claude-code`，2026-11-27）
- **分支：** `T-20261127-orch-prompt-friction`（基于 `develop` @ `93516ff2`，未推送）；任务日志 [`docs/log/tasks/T-20261127-orch-prompt-friction.md`](../log/tasks/T-20261127-orch-prompt-friction.md)
- **四项全部做完：**
  1. `acceptWorktreeNote()`：撤回变异临时副本只排除 `.git` 与 `node_modules` 软链，保留 `docs/`，并写明 `spec_corpus`、E28/E32/E33/E36 要读规范与探针；
  2. `promptStep0Impl()` 4b 与 `promptImplementing()` 收尾第 4 条直接写出本批次 `[起, 止)` 号段、登记表格式与去重口径。`batchSeedRange` 及常量挪到零依赖叶模块 `tools/orchestrator/seed_range.ts`，`store.ts` 原样再导出，对外接口不变（查过导入图：直接导入 `store.ts` 当前并不成环，挪出是为了让提示词模块保持无依赖）；
  3. `promptAcceptMergeConflict()`：生成物先清冲突标记再重跑 `*-sync`、`plan.md` 冲突取任务行并集由 `plan_sync` 重写、`tools/` 类型检查命令；
  4. `implementation_sop.md` §5 G2 新增 ④ 控制流壳正交核查清单（四壳 × 四位置 × 双来源），§4 第 2 条加指针（落点理由见任务日志 §1）；`promptImplementing()` 只引用清单，返工轮新增铁律 5 刹车段（返回 `NEED_HUMAN`，`gate_type REWORK_LIMIT`），编码轮没有。
- **实测：** tools `tsc --noEmit` 0 错；`orchestrator_v1_1_test` 163/163（新增 case22 7 条，旧代码上 6 条 FAIL）；`orchestrator_v1_test` 187/187；`orchestrator.ts status`、`validate B-20261127-wave1-tail-mines` 退出码 0；`docs_audit` 失效链接 0。
- **合入时机：** 自检时所有未结束批次都显示“未运行”；合入后要等下次 `run` / `watch` 重启才生效。A-gate 从本单合入后的 `develop` 开工。
- **没做：** 状态机、门禁、`reworkCount` 未动（A-gate 范围）；不动 `compiler/`、规范、AGENTS.md。

## 验收结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-11-27；对象 `21fad264`
- **报告：** [`docs/tests/2026-11-27_orch_prompt_friction_acceptance.md`](../tests/2026-11-27_orch_prompt_friction_acceptance.md)
- **实测（导出副本）：** tools `tsc --noEmit` 0 错；`orchestrator_v1_test` 187/187、`orchestrator_v1_1_test` 163/163；`docs_audit` 失效链接 0；`regress --full --with-cli` 41/41、`--catalog` 309/309 一致。
- **撤回变异：** 7 刀（保留 docs/、号段注入、号段端点、刹车条件、刹车 NEED_HUMAN、plan.md 并集、tools tsc 命令）全部精准变红。
- **真实入口与钩子：** 临时克隆里 `orchestrator.ts status` / `validate B-20261127-wave1-tail-mines` 退出码 0；pre-commit 拦下 `seed_range.ts` 类型错误，commit-msg 拦下缺尾标，合规提交放行。
- **修法性质：** 四项均为根本（提示词唯一出处；号段仍只有 `seed_range.ts` 一处定义，`store.ts` 再导出，8 个既有批次号段逐一不变；`prompts.ts` 的导入闭包不含 `store` / `preflight` / `tickets`）。
- **告知（非阻断）：** 返工刹车“与此前任一轮属同一根因类”比 SOP“连续两轮复发”略宽，建议 A-gate 顺手对齐；验收时 4 个未结束批次都未运行，现在合入不影响在跑批次。
- **下一步：** 用户合入 `develop` 后开 A-gate（`T-20261127-orch-fuzz-baseline-replay`）。
