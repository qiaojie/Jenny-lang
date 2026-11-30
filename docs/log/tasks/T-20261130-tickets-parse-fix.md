# T-20261130-tickets-parse-fix：`tickets.ts` 交接单解析的四处识别缺口

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30 直接交代（“好的，修复一下”），接 [`T-20261130-tickets-cleanup`](./T-20261130-tickets-cleanup.md) 的“没做 / 交接”。

## 做了什么

改 [`tools/tickets.ts`](../../../tools/tickets.ts)，先写纯函数单测 [`tools/tests/tickets_parse_test.ts`](../../../tools/tests/tickets_parse_test.ts)，确认它变红，再实现：

1. **小节标题**：原来只认以“完成情况汇总 / 验收结论 / 复核结论”开头的标题。现在新增常量 `SECTION_HEAD_RE`：关键词可以带一个修饰前缀（返工 / 最终 / 二次 / 再次 / 第 N 轮·批·次），并新增“验收退回”作为结论节。“## 补充：验收结论的写法”这类说明节仍然不认。
2. **结论节缺 `- **结论：**` 行**：原来取正文前 200 字。现在新增 `verdictFallback`：标题含“退回”就用标题；否则取正文第一个加粗短语；再否则用去掉中文引号内容后的正文。
3. **汇总里的“已取代”**：`⏹` / 已取代 / 被替代 / 作废 / 不再执行 → 已验收/已关闭。这条在“⏸ 暂停”之前判，所以“⏸ 已取代”不再判成暂停。
4. **执行方**（`executorOf` 改为导出）：原来取“来自 / 交给”的最后一段，三段写法下取到的是验收方。现在跳过第 1 段（派单 / 起草方）：括注以“实施 / 执行”开头的段优先；其次取第一个括注不含“验收 / 复核 / 评审”、且不是末段的段（三段以上时）。

**修法性质：** 根本解决（单一解析入口，无补丁分支）。

## 验证（工作树实测）

- `node tools/tests/tickets_parse_test.ts`：17 通过、0 失败（实现前首跑失败）。
- `npm --prefix tools run typecheck`：退出码 0。
- `node tools/tests/preflight_hooks_tickets_test.ts`：全量 157 通过、2 失败。失败的 2 条都在第 6 组（impact_scan 预测外退出码 2）。在不含本次改动的 HEAD 临时 worktree 上单跑 `JENNY_PHT_ONLY=6`，同样 3 通过 / 2 失败，是基线既有问题，与本单无关。`JENNY_PHT_ONLY=u,9`（tickets 组）：29 通过、0 失败。
- 全仓 170 张交接单修改前后对比：
  - 状态变化：由本次改动引起的只有 `T-20261104-r8-dict-fix` 一张。它末尾的“## 验收退回（第七次）”被识别后，原来按合入提交推断的“已关闭”变成了“退回返工”。核实后，R15 已另派各段交接单完成并验收，因此在该单文末补了关闭记录，最终仍为已关闭。另外，提交前复跑时 `T-20261129-d324-check-scope` 从待指派变为实施中，依据是编排器排他锁 `.orchestrator/locks/T-20261129-d324-check-scope.lock` 与分支 `orch/T-20261129-d324-check-scope`，即这期间该批次已经开跑，与本次改动无关。
  - 执行方变化 52 张：原来误取验收方 `claude-acceptance`，现在多数改为 `agy-code` / `agy-design`；交接单里写的是“实施方待用户指派”的，照原文显示。
  - `--active-only` 仍是待指派 4、`plan.md` 告警 0。

## 没做 / 交接

- 已知边界：`T-20261104-r8-dict-fix` 的“来自 / 交给”是“claude-acceptance → devin-impl（R8～R10）→ grok-impl（R11 起）”。按“三段以上不取末段”规则显示为 `devin-impl`，而实际最后一任是 `grok-impl`。这种按时间换人的写法很少见，没有为它加特判。
- `preflight_hooks_tickets_test` 第 6 组的 2 条基线失败没有修，已报告给用户。

## 需留意事项（告知）

无。

## 流程摩擦

`preflight_hooks_tickets_test` 全量要跑约 7 分钟，可以用 `JENNY_PHT_ONLY` 只跑相关的组。
