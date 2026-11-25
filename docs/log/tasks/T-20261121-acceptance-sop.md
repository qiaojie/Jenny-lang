# T-20261121-acceptance-sop：正式验收 SOP 与 fuzz 种子登记表（编排前置 1b）

- **Agent：** `agy-acceptance`
- **日期：** 2026-11-21
- **来源：** 用户直接安排（对应 [编排系统设计 v2](../../design/tools/agent_orchestrator_design.md) §7 任务 `1b` 与附录 A.3 第 2 条）
- **分支：** `develop`（起点 `1510d8c7`）
- **性质：** 工程规范与测试真值源建档（纯文档/JSON，无需更新 R15 台账，无修复补丁）

## 做了什么

1. 新建正式验收规范 [`docs/rules/acceptance_sop.md`](../../rules/acceptance_sop.md)，将分散在历次验收报告与编排设计附录 A.3 第 2 条中的六项核心准则固化成文：
   - 异构只读边界与 `git archive` 导出副本复测（含 `GIT_DIR` 防原位改写追踪文件）；
   - 事实层（主控确定性脚本跑 `preflight`、`patch_census`、`impact_scan`、新种子 `fuzz`、`probes_script`）与判断层分工，以及三级门禁分档（实施 `regress`、验收 `--full`、合入预演 `--full --with-cli`）；
   - 五维盲测留出探针（本地直接声明、成员导入与别名、模块限定路径、同名异源/局部遮蔽成对同构、`.jni`/`.jn` 跨文件与多上下文入口）；
   - 2～4 刀撤回变异验证；
   - 铁律 7 实测核对、修法性质独立判定、R15 台账状态只追加、健全性零容忍与最多 1 轮小返工熔断；
   - `STEP0_REVIEW` 四态（含 `PASS_WITH_NOTES`）与正式验收报告 / 交接单结论落盘格式。
2. 新建 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json)：全仓扫描收集已用过的 189 个历史种子写入 `historical_used_seeds`，单调分配起点设为 `next_seed: 20280001`（分配时自动跳过 `historical_used_seeds`）。
3. 在 [`AGENTS.md`](../../../AGENTS.md) §2 与 [`docs/rules/README.md`](../../rules/README.md) §1、§3 补入路由索引（`AGENTS.md` 保持远低于 8 KB 上限）。

## 验证

- `node compiler/tools/docs_links.ts`：本单新增/修改文档断链 **0**；
- `AGENTS.md` 字节数检查：< 8 KB；
- `docs/tests/fuzz_seeds.json`：`JSON.parse` 合法，`next_seed = 20280001` 不在 `historical_used_seeds`（189 项）内。
