# T-20261127-orch-prompt-friction 独立验收报告（A-fast：编排器提示词四处摩擦清障）

- **验收线：** `claude-acceptance`（手动单，轻量独立验收），2026-11-27
- **验收对象：** 分支 `T-20261127-orch-prompt-friction` @ `21fad264`（基于 `develop` @ `93516ff2`；当前 `develop` @ `13ba0c29` 只多一笔 `B-20261127-s2-4-prep-cleanup/plan.md` 收口，与本单文件零重叠）
- **交接单：** [`docs/handoff/T-20261127-orch-prompt-friction.md`](../handoff/T-20261127-orch-prompt-friction.md)；任务日志：[`docs/log/tasks/T-20261127-orch-prompt-friction.md`](../log/tasks/T-20261127-orch-prompt-friction.md)
- **结论：** **已验收**

所有数字都是在 `git archive 21fad264` 解压的导出副本上实测（真实入口与钩子另用 `git clone --shared` 的临时克隆，见 §3），测完已删除临时目录。

## 1. 门禁实测

| 项 | 命令 | 结果 |
| :-- | :-- | :-- |
| tools 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0，0 错误 |
| 编排器 v1 单测 | `node tools/tests/orchestrator_v1_test.ts` | 187/187 通过（含 `batchSeedRange` / `allocateFuzzSeed` 号段用例，经 `store.ts` 再导出） |
| 编排器 v1.1 单测 | `node tools/tests/orchestrator_v1_1_test.ts` | 163/163 通过（新增 `case22` 7 条） |
| 文档链接 | `node compiler/tools/docs_audit.ts` | 失效链接 0 个（161 个文件） |
| 全量回归 | `cd compiler && node tools/regress.ts --full --with-cli` | 41/41 项通过；`E16x` 2510 条 × 6 遍（含逐条起进程）差异 0 |
| 目录覆盖 | `cd compiler && node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| `patch_census` / `impact_scan` / 新种子 `fuzz` | — | 不适用：本单不改 `compiler/`、`library/`、规范（实施 SOP §4.1 第 4 条、验收 SOP §2.3） |

实施日志所报数字（tsc 0 错、163/163、187/187、docs_audit 0、`status` / `validate` 退出码 0）全部复现。

## 2. 改动审阅与修法性质

| # | 改动 | 核对 | 修法性质 |
| :-- | :-- | :-- | :-- |
| 1 | `acceptWorktreeNote()`：撤回变异临时副本改为“只排除 .git 与 node_modules 软链，保留 docs/”，写明 `spec_corpus` 与 E28 / E32 / E33 / E36 要读 `docs/` | 原句“只排除 docs/、.git …”已删；软链 `compiler/node_modules`、测完删目录、`--only` 加速三条说明保留 | 根本（提示词唯一出处） |
| 2 | 新增 `seedRangeNote()`，号段数字注入 `promptStep0Impl()` 4b 与 `promptImplementing()` 收尾第 4 条；`batchSeedRange` 与三个常量挪到零依赖叶模块 `seed_range.ts`，`store.ts` `export … from` 原样再导出 | 号段仍只有一处定义；`store.batchSeedRange === seed_range.batchSeedRange`（同一函数对象）；仓内 8 个既有批次 `fuzz_seeds.json` 的 `seed_range` 与新模块算出的值逐一相等；提示词里的登记表格式与 `allocateFuzzSeed()` 写出的结构（`schema_version` / `batch_id` / `seed_range` / `allocations[]{seed, task_id, phase, allocated_at}`）一致；“从起点顺序取第一个未用号”与 `allocateFuzzSeed()` 的取号规则一致；`PREPARE` 与预建空表均未改 | 根本 |
| 3 | `promptAcceptMergeConflict()`：生成物先清冲突标记再重跑 `*-sync`；`plan.md` 冲突取任务行并集、锚点块由 `plan_sync` 重写；`tools/` 类型检查命令 | `git checkout --theirs` 在 `git merge <基准>` 语境下取的正是基准版本，提示词“取基准版本”描述正确；锚点格式 `<!-- ORCH:BEGIN:… -->` 与 `plan_sync.ts` 一致 | 根本 |
| 4 | 实施 SOP §5 G2 新增 ④ 控制流壳正交核查清单（4 壳 × 4 位置 × 2 来源 = 32 格），§4 第 2 条加指针；`promptImplementing()` 只引用清单；返工轮新增铁律 5 刹车段（`NEED_HUMAN` + `REWORK_LIMIT`） | 落点在交接单允许的 §4.1 / §5 G2 二选一之内，未重排章节，日志写了理由；提示词不展开领域细则（`case22` 断言不含“嵌套丢弃位”）；刹车引用的 `implementation_sop.md` §4 第 4 条、§4.1 第 7 条、§4.2 均存在；`REWORK_LIMIT` 在 `types.ts` `GATE_TYPES` 内；刹车段只在 `rework === true` 时出现，位于返工说明之后 | 根本 |

**范围核对：** `state_machine.ts`、`gates.ts` 未改；`store.ts` 只把四个导出换成再导出，状态与门禁逻辑没动；`reworkCount`、`compiler/`、`library/`、规范、AGENTS.md 都没动。`case21` 一条既有断言只改了名称文字，条件未变。

## 3. 撤回变异（7 刀，每刀只动 `prompts.ts` 一处，跑 `orchestrator_v1_1_test.ts`）

| 刀 | 变异 | 结果 |
| :-- | :-- | :-- |
| M1 | 撤回“保留 docs/”，恢复“只排除 docs/、.git …” | 红：只 ① 失败 |
| M2 | `promptImplementing()` 第 4 条去掉 `seedRangeNote(c)` | 红：只 ②（号段两端数字）失败 |
| M3 | 号段止点错位（`hi - 1`） | 红：② 两条失败 |
| M4 | 刹车段无条件注入（去掉 `rework` 条件） | 红：只“④ 非返工轮不含铁律 5 刹车段”失败 |
| M5 | 刹车段把“返回 NEED_HUMAN”改成“继续返工” | 红：只 ④ 刹车断言失败 |
| M6 | 解冲突去掉 `plan.md` “并集” | 红：只 ③ 失败 |
| M7 | 解冲突去掉 `tools/tsconfig.json` 类型检查命令 | 红：只 ③ 失败 |

7 刀全部精准变红，且只红对应断言；新增断言锁住了四项改动。

## 4. 留出探针（工具类任务映射为环境与边界盲测）

| 编号 | 探针 | 结果 |
| :-- | :-- | :-- |
| H01 | 新入口进程单独 `import prompts.ts`，用 `module.registerHooks` 记录加载的 `tools/` 模块 | 只加载 `prompts.ts`、`accept_rules.ts`、`ledger_seq.ts`、`lib/git_exec.ts`、`lib/ledger_rules.ts`、`seed_range.ts`；**不加载** `store.ts` / `preflight.ts` / `tickets.ts`，进程正常退出（无顶层 `await` 挂起）。`seed_range.ts` 零 `import` |
| H02 | 仓内 8 个既有批次登记表的 `seed_range` 与挪模块后的 `batchSeedRange` 逐一比对 | 8/8 相等（挪模块没有改变号段） |
| H03 | 真实批次 `B-20261127-wave1-tail-mines` 的返工提示词原文 | 含 `[719674000, 719675000)`；顺序为返工说明 → 铁律 5 刹车 → 清单引用 |
| H04 | **真实入口**：临时克隆里跑 `node tools/orchestrator.ts status`、`validate B-20261127-wave1-tail-mines` | 退出码 0 / 0，未挂起；`validate 通过` |
| H05 | **真实钩子**：临时克隆设 `core.hooksPath = tools/githooks`，① 合规提交（改 `seed_range.ts` 注释，带尾标）；② `seed_range.ts` 加类型错误；③ 缺尾标 | ① 通过；② pre-commit 拦截 `TS2322`（tools 类型检查确实覆盖新模块）；③ commit-msg 拦截缺 `[<Agent 标识>]` / `Agent:` / `Task:` |
| H06 | 主工作区（`develop`）`node tools/orchestrator.ts status` 与进程表 | 4 个未结束批次（`B-20261125-s2-wave1b`、`B-20261126-p26-field-visibility`、`B-20261127-jrt-strict`、`B-20261127-wave1-tail-mines`）都是“未运行”，没有 `orchestrator.ts` 进程；现在合入不影响任何在跑批次 |

## 5. 结论

**已验收。** 四项改动都按交接单做完，修法均为根本（唯一出处修改，号段仍单点定义）；7 刀撤回变异全部精准变红；真实入口与真实钩子都已触发并通过；不改 `compiler/`，全量回归 41/41 绿。本单无台账、无提案状态需要收尾。

合入由用户执行（交接单“完成后”第 2 条）；合入后再开 A-gate（`T-20261127-orch-fuzz-baseline-replay`），A-gate 要从合入后的 `develop` 开工。

## 需留意事项（告知）

1. **刹车措辞略宽于 SOP（非阻断）：** 返工刹车写的是“本轮返工的问题与此前任一轮属同一根因类、同类问题连续两轮复发，或……修一破一”。前半句“与此前任一轮属同一根因类”不要求“连续”，比实施 SOP §4 第 4 条“同一根因类连续两轮复发”略宽，偏保守（多停不漏停），不影响合入。建议 A-gate 改 `prompts.ts` 时顺手收成“同一根因类连续两轮复发”，与 SOP 完全同句。
2. **`plan.md` 冲突口径：** 任务总表本身在 `ORCH:BEGIN:tasks` 锚点内，`plan_sync` 会整块重写，“保留双方任务行并集”实际主要作用于锚点外的说明文字。表述无害，不需要改。
3. **生效时机：** 编排器后台进程启动时加载 `tools/`，合入后要等下次 `run` / `watch` 才用新提示词。验收时（H06）没有批次在跑。
4. **号段定义处迁移：** 以后改号段规则去改 `tools/orchestrator/seed_range.ts`；`store.ts` 只是再导出。

## 流程摩擦

1. **工具类真实入口在 `git archive` 导出副本里跑不起来：** `orchestrator.ts status` / `validate` 要求当前目录在 git 仓库里，导出副本没有 `.git`，直接报“当前目录不在 git 仓库里”。本次改用 `git clone --shared -b <分支>` 的临时克隆（顺带用于钩子实测）。建议验收 SOP §3 的工具类说明补一句：需要 git 的入口和钩子实测用临时克隆，不用 `git archive`。
2. **pre-commit 的修复提示与 worktree 现实不符：** 钩子拦截 tools 类型错误时提示“`cd tools && npm run typecheck`”，但 worktree 里 `tools/` 没有自己的 `node_modules`（本单刚在解冲突提示词里写明要用 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`）。两处口径不一致，建议后续把钩子提示改成同一条命令。与实施方日志“手动单 worktree 缺 `compiler/node_modules` 软链”一条同源。
