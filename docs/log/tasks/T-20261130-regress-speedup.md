# T-20261130-regress-speedup：编排器预检 / 验收的回归提速（impact_scan 基准缓存、验收复用预检 regress）

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30 问“主控预检与全量回归耗费了 8m29s，看看是什么导致这么慢”，之后要求“回归测试还需要优化一下”。按分析时推荐的第 1、2、5 项实施。第 3 项（E16x 交叉校验降频）改变验收覆盖面，第 4 项（regress 各项共用检查结果）属结构改动，都不在本单，待用户定。

## 分析结论（2026-11-30 实测，提交 `7a4e7c31`）

- `preflight` 的时间几乎全在 `impact_scan`：墙钟 146 s、CPU 259 s，两棵树各检查全部 6716 个文件。其余各项合计约 10 s。
- 全量 `regress`：CPU 481 s；无负载时墙钟约 146～208 s（引用历史任务日志）。最慢几项：E36 69 s、E9 50 s、E20 32 s、E28 / E32 / E23 各约 23 s。
- 两块合计约 770 CPU 秒，在 2 核机器上与观测到的 8m29s 吻合；没有卡住或空等。
- 验收阶段又重跑了 `regress --full --with-cli`（其中 E16x 单项 598 s）和 `impact_scan`。

## 做了什么

1. **`compiler/tools/impact_scan.ts`**：新增 `--base-cache <目录> --base-key <键>`，缓存基准树每个文件的检查结果。
   - 缓存文件名由三部分组成：调用方给的键（merge-base 提交号）、本脚本内容哈希、`--allow-vnext` 口径。脚本或口径一变，缓存自动失效。
   - 命中的文件不再检查，只补查缺的。缓存缺失、损坏或形状不对，一律当空缓存处理（失败关闭）。
   - 写入时先写临时文件再改名；目录只保留最近 12 份；`--reverse` 时不用缓存。
2. **`tools/preflight.ts`**：
   - 新增 `impactBaseCacheArgs`：缓存目录放在 git 公共目录下的 `jenny-cache/impact`，主工作区与各 worktree 共用；键为 40 位 merge-base。第 6 项 impact_scan 调用带上这组参数。
   - 提示语从“全仓约 45 秒”改为“全仓两棵树约 2～3 分钟；同一基准的缓存命中时约减半”。
3. **`tools/orchestrator/gates.ts`**：
   - 验收阶段的 impact_scan 同样带上缓存参数。
   - `runPreflightGate` 在全量 regress 全绿时返回 `regressCache`（42 项分项结果与实测 HEAD）。
   - `computeAcceptanceFacts` 新增 `preflightRegress`：用与 formal 复用相同的判据 `formalCacheUsable`（提交相同，或其后只有编排器 plan.md 同步提交、没有合并），且缓存分项全部通过时，不再跑 `regress --full --with-cli`，只补跑 `spec_corpus.ts --cross-check --with-cli`（E16x）。事实块写明复用来源与判据。
4. **`types.ts` / `store.ts` / `state_machine.ts`**：
   - 新增 `PreflightRegressSummary`、`isPreflightRegressSummary` 和 `TaskRunState.lastPreflightRegress`。
   - PREFLIGHT 后持久化；本轮没有结果时清掉旧缓存。
   - 状态文件里格式不符的缓存，读取时删掉（失败关闭，验收时全量重跑）。
5. **测试**：`tools/tests/orchestrator_v1_test.ts` 新增 6 条断言：同提交复用、只隔 plan.md 同步提交仍复用、更早提交不复用、缓存含失败分项不复用、无缓存全量重跑、合法性校验。假 runner 补上 E16x 交叉校验命令的应答。

**修法性质：** 根本解决（去掉重复计算），不改变任何门禁判定口径：
- impact_scan 的基准结果按内容寻址；
- regress 复用的判据与已在用的 formal 复用一致；E16x 照跑。

## 验证（工作树实测）

- **impact_scan 缓存**：基准 `HEAD~8` 对当前树，可比 6716 个文件，连跑三次：
  - 无缓存：117.3 s；
  - 首次建缓存：127.8 s（命中 0 / 6716，同时有验收线负载）；
  - 命中：83.6 s（命中 6716 / 6716，基准检查 0.0 s）。
  - 三次的 `--json` 结果（可比数与逐文件类别、两侧诊断）逐条一致。缓存文件约 4.2 MB。
- `npm --prefix tools run typecheck`：0；`cd compiler && npm run typecheck`：0。
- `node tools/tests/orchestrator_v1_test.ts`：247 通过 / 0 失败；`node tools/tests/orchestrator_v1_1_test.ts`：211 通过 / 0 失败。
- `JENNY_PHT_ONLY=u,0,6 node tools/tests/preflight_hooks_tickets_test.ts`：26 通过、2 失败。失败的 2 条是第 6 组的基线既有失败，与未改动的 HEAD 上实测相同（见 [`T-20261130-tickets-parse-fix`](./T-20261130-tickets-parse-fix.md)），本单没有新增失败。

## 预期收益（目标值，待下一批次实测）

- **PREFLIGHT**：impact_scan 在同一 merge-base 第二次起省掉基准一侧的检查，约 -35 s～-70 s。
- **ACCEPTING**：在“验收前对齐基准零合并”的情况下，省掉 42 项 regress（约 2.5～4 分钟，E16x 仍跑）；impact_scan 基准缓存命中时同样省掉一侧。验收前对齐若产生了合并提交，regress 仍全量重跑。

## 没做 / 交接

- 第 3 项（验收阶段 E16x 降频）、第 4 项（regress 各项共用一次检查结果）待用户定。
- `runPreflightGate` 的 `regressCache` 只经类型检查与 ACCEPTING 侧单测间接覆盖：假 runner 的 `green()` 不含分项表，流程测试里不会产生缓存，所以既有流程用例的行为不变。

## 需留意事项（告知）

缓存目录在 `.git/jenny-cache/impact`，不进版本库，最多 12 份，每份约 4 MB。

## 流程摩擦

无。
