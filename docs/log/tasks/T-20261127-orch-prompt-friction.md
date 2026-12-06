# T-20261127-orch-prompt-friction：编排器提示词与工程规则四处摩擦清障（A-fast）

- **执行方：** `claude-code`（用户 2026-11-27 指派，手动单，不走编排；[交接单](../../handoff/T-20261127-orch-prompt-friction.md)）
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261127-orch-prompt-friction`，分支 `T-20261127-orch-prompt-friction`（基于 `develop` @ `93516ff2`；开工期间 `develop` 前进到 `13ba0c29`，只改了 `B-20261127-s2-4-prep-cleanup/plan.md`，与本单文件零重叠）
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 A 子切片 A-fast
- **状态：** 🔎 自检通过，待独立验收

## 1. 改了什么

| # | 摩擦 | 改法 | 文件 | 修法性质 |
| :-- | :-- | :-- | :-- | :-- |
| 1 | 验收撤回变异临时副本“排除 docs/”，`spec_corpus`、`E28`/`E32`/`E33`/`E36` 读 `docs/design/`、`docs/tests/` 时 ENOENT（连续三单） | `acceptWorktreeNote()` 改为“只排除 .git 与 node_modules 软链，保留 docs/”，并写明原因；其余说明（软链 `compiler/node_modules`、测完删目录、`--only` 加速）保留 | `tools/orchestrator/prompts.ts` | 根本（提示词唯一出处） |
| 2 | 实施提示词只说“从本批次 `fuzz_seeds.json` 号段取号”，实施方要反查 `store.ts` 自己算 | 新增 `seedRangeNote()`：用 `batchSeedRange(batchId)` 算出 `[起, 止)` 直接写进 `promptStep0Impl()` 第 4b 条与 `promptImplementing()` 收尾第 4 条；写清登记表格式（`schema_version`、`batch_id`、`seed_range`、`allocations[]` 的 `seed`/`task_id`/`phase`/`allocated_at`）、表不存在时按格式新建、与全局 `historical_used_seeds`/`allocations` 去重。不改 `PREPARE`，不预建空表 | `prompts.ts`；新增 `tools/orchestrator/seed_range.ts`；`store.ts` 改为再导出 | 根本（号段仍只有 `batchSeedRange` 一处定义） |
| 3 | 合并解冲突提示词缺实操细节 | `promptAcceptMergeConflict()`：生成物先清冲突标记（`git checkout --theirs <生成物>` 或手工删标记段；真值源冲突先合真值源）再重跑 `*-sync`；本批次 `plan.md` 冲突取双方任务行并集，ORCH 锚点块内由 `plan_sync` 重写；冲突涉及 `tools/` 时类型检查用 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | `prompts.ts` | 根本 |
| 4 | G-41 返工“修一破一”命中铁律 5 却没停下 | SOP：`implementation_sop.md` §5 G2 增 ④“控制流壳正交核查清单”（四壳 × 四位置 × 双来源，共 32 格），§4 第 2 条加一句指向它。提示词：`promptImplementing()` 只**引用**该清单（不展开领域规则）；返工轮（`rework === true`）新增“铁律 5 刹车”段：同类连续两轮复发或修一破一 → 停止改代码、任务日志写完整真值表 / 结构方案、返回 `NEED_HUMAN`（`gate_type REWORK_LIMIT`）等用户确认；措辞引用 AGENTS.md 铁律 5 与实施 SOP §4 第 4 条，不另立口径 | `docs/rules/implementation_sop.md`、`prompts.ts` | 根本 |

**清单落点理由：** 放在 §5 G2 而不是 §4.1。§4.1 讲的是“修法性质”（根本 / 补丁 / 临时措施）的判据，与正交覆盖无关；G2 单元格里已经有“按任务类型补 ①②③ 三类约束”（成对同构探针、一个分支一个文件、jrt 正例零诊断前置），正交核查清单是同一性质的第 ④ 类覆盖约束，放这里不需要重排章节。§4 第 2 条“同类路径全集要自己查全”是返工时最该想到它的地方，所以只加了一句指针。

**号段注入与循环导入：** 先查了导入图——`prompts.ts` 若直接 import `store.ts` 会带进 `preflight.ts` → `tickets.ts`、`lib/*`、`accept_rules.ts`，其中没有任何模块回头导入 `prompts.ts` / `state_machine.ts`（`accept_rules.ts` 只在注释里提到 `prompts.ts`），`preflight.ts` 的顶层 `await` 也有 `import.meta.main` 守卫，所以**当前并不成环**。仍按交接单的稳妥做法把 `BATCH_SEED_BASE` / `BATCH_SEED_BLOCK` / `BATCH_SEED_SLOTS` / `batchSeedRange` 原样挪到零依赖叶模块 `seed_range.ts`，`store.ts` `export { … } from "./seed_range.ts"` 原样再导出（对外接口不变，测试仍从 `store.ts` 导入）。理由：提示词模块保持纯文本、不带 git / 文件系统依赖，日后 `preflight.ts` 再接编排器模块时不会悄悄成环。

## 2. 测试（先红后绿）

`tools/tests/orchestrator_v1_1_test.ts` 新增 `case22`（7 条断言），用批次 `B-20261127-wave1-tail-mines`：

| 断言 | 旧代码 | 新代码 |
| :-- | :-- | :-- |
| ① `promptAccepting()` 不含“排除 docs/”，含“保留 docs/”、“只排除 .git 与 node_modules”，点名 `spec_corpus` 与 E28/E32/E33/E36 | FAIL | 通过 |
| ② `promptStep0Impl()`、`promptImplementing()` 编码轮与返工轮都含 `[lo, hi)` 两端数字、`schema_version`/`seed_range`/`allocated_at`/`batch_id`、`historical_used_seeds` 与全局表路径 | FAIL | 通过 |
| ② 换一个批次 ID，号段数字跟着变（不是写死） | FAIL | 通过 |
| ③ `promptAcceptMergeConflict()` 含 tools 类型检查命令、“先清冲突标记”“再重跑”、`git checkout --theirs`、`plan.md` 并集与 `plan_sync` | FAIL | 通过 |
| ④ 编码与返工提示词都引用“控制流壳正交核查清单”与 `implementation_sop.md`，且不展开“嵌套丢弃位”等领域细则 | FAIL | 通过 |
| ④ 返工轮含“铁律 5 刹车”“连续两轮复发”“修一破一”“停止改代码”“真值表”“结构方案”，同一段含 `NEED_HUMAN` | FAIL | 通过 |
| ④ 编码轮、第 0 步不含“铁律 5 刹车” | 通过（旧代码本来没有，属护栏断言） | 通过 |

旧代码一列：在改 `prompts.ts` 之前先加用例实跑，6 FAIL / 157 通过。另把 `case21` 里一条既有断言的名称文字从“仅排除 docs/、.git 与 node_modules”改为“含 library/ 与 docs/，仅排除 .git 与 node_modules”（断言条件未变）。

## 3. 实测（提交态 worktree）

- `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：退出码 0，0 错误
- `node tools/tests/orchestrator_v1_1_test.ts`：163/163 通过
- `node tools/tests/orchestrator_v1_test.ts`：187/187 通过（含 `batchSeedRange` / `allocateFuzzSeed` 号段用例，经 `store.ts` 再导出）
- 真实入口：`node tools/orchestrator.ts status` 退出码 0、未挂起（列出 4 个未结束批次）；`node tools/orchestrator.ts validate B-20261127-wave1-tail-mines` 输出“validate 通过”，退出码 0
- `node compiler/tools/docs_audit.ts`：失效链接 0 个（161 个文件）
- 生成样例：批次 `B-20261127-wave1-tail-mines` 的号段为 `[719674000, 719675000)`，已出现在实施提示词原文里
- 提交时 `pre-commit` / `commit-msg` 钩子：`core.hooksPath = tools/githooks`，结果见提交记录（未加 `--no-verify`）

本单只改 `tools/` 与规则文档，不动 `compiler/`，不跑 `regress` / `patch_census` / `fuzz`（实施 SOP §4.1 第 4 条：`tools/` 工具改动不用跑补丁指标）。

## 4. 合入时机

编排器后台进程启动时加载 `tools/`，合入后正在跑的批次仍用旧提示词，下次 `run` / `watch` 重启才生效。2026-11-27 自检时 `status` 显示：`B-20261125-s2-wave1b`、`B-20261126-p26-field-visibility`、`B-20261127-jrt-strict`、`B-20261127-wave1-tail-mines` 均为“未运行”，没有批次在跑。合入前请再看一次 `status`。

## 5. 没做 / 交接

- 没改 `state_machine.ts`、`gates.ts` 与 `store.ts` 的状态和门禁逻辑，没碰 `reworkCount`；主控 fuzz 基线重放留给 A-gate（`T-20261127-orch-fuzz-baseline-replay`），A-gate 要从本单合入后的 `develop` 开工（两单都改 `prompts.ts`）。
- 没改 `compiler/`、`library/`、语言规范与 AGENTS.md 铁律原文；无需更新台账。
- 铁律 5 刹车目前只是提示词约束：实施线照做返回 `NEED_HUMAN` 时会走既有人工决策流程；编排器不会自动识别“修一破一”，这一层仍靠验收线的 `rework_assessment.same_root_cause` 兜底。

## 需留意事项（告知）

- `batchSeedRange` 及三个号段常量的定义处挪到 `tools/orchestrator/seed_range.ts`；`store.ts` 原样再导出，调用方不用改。日后改号段规则去改 `seed_range.ts`。
- `implementation_sop.md` §5 G2 由“三类约束”改为“四类约束”，新增 ④ 控制流壳正交核查清单（32 格）；验收线核对 G2 时同样适用。
- 合入只对下次重启后的 `run` / `watch` 生效（见 §4）。

## 流程摩擦

- 交接单要求的独立 worktree 里没有 `compiler/node_modules`，跑 tools 类型检查要先手工软链 `/home/ubuntu/workspace/jenny/compiler/node_modules`（已被 `.gitignore` 忽略）。交接单没写这一步；编排模式的 worktree 由编排器自动挂载，手动单需要自己做。建议手动单交接模板在“工作位置”一行顺带写上软链命令。
- 计划 §2 A-fast 第 3 条把合并解冲突的改动位置写成 `promptAccepting()`，交接单写的是 `promptAcceptMergeConflict()`。按交接单改了后者（解冲突步骤的提示词就在这里）；计划正文的函数名未改。
