# T-20261125-orch-friction-fixes：流程摩擦优化 1～7

- **Agent：** `claude-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-25 要求梳理 develop 上 6 个批次 113 条流程摩擦，选出仍未解决的 1～7 先做（8 交接单起草清单、9 环境与小工具另议）
- **分支和起点：** `develop`（起点 `d762e24b`），主工作区
- **性质：** 根本解决；无需更新 R15 台账，无临时补丁

## 做了什么

| # | 摩擦（出处） | 改动 |
| :-: | :-- | :-- |
| 1 | 健全性红线决策单只有缺陷计数，用户与实施方要手工重跑 `fuzz --show`（1b 两次；2a 合入前预演一次） | `gates.ts`：主控 fuzz 改 `--show 3`；新增 `extractFuzzDefects`，有缺陷时把缺陷行与最小化程序写进 `facts.fuzz.defects`，`renderFacts` 输出到事实块（首轮返工条目与熔断决策单证据都引用事实块） |
| 2 | 第 0 步核对只读、`jenny check` 只读文件，没法写探针实测；看不到实施方原型 diff（d236、1a、1d、d247） | `prompts.ts`：核对线可在 `/tmp` 自建临时目录写临时探针、用导出副本编译器抽样复核（导出副本仍只读）；写卡线须把原型探针提交到 `docs/tests/<日期>_<任务短名>_step0/` 并在设计卡写原型改动摘要 |
| 3 | 设计卡待裁定项、交接单“开跑前请用户确认”未确认就进入编码（2a P3、wave1b） | 写卡：设计卡必须有“## 待裁定项”；核对：非空或确认结果未记录一律 `NEED_HUMAN` 汇总，缺该节按 `MINOR_FIX` 退回 |
| 4 | 事实块没有 `jrt_tests` / `exec_tests` / `builtins` 分项，验收线自己重跑（2a） | `gates.ts`：`parseRegressSuites` 解析 `regress --full` 逐项行，`facts.regressFull.suites` 进事实块 |
| 5 | 撤回变异副本只复制 `compiler/`，`spec_corpus` 误报 2 条（2a） | 验收提示词：复制整个导出副本，只排除 `docs/` 与 `node_modules` |
| 6 | 多分支合写一个语料文件，撤回单分支门禁仍绿（1a） | 实施 SOP §5 G2 写明“一个分支一个文件”及原因；实施提示词由“尽量”改为硬性 |
| 7 | `patch_census.py` 把设计卡条款号 R1～R5 计为轮次补丁标记，2a R 列 +13 逐条解释 | R 列正则排除“设计卡 R3”“设计卡R3”与 `P20-R1` 这类带前缀引用；实施 SOP §4.1 与实施提示词要求引用设计卡条款写“设计卡 R3” |

文档同步：`docs/design/tools/agent_orchestrator_design.md`（修改日志、§6.2 计数）、`docs/rules/acceptance_sop.md` §6.1、`docs/rules/implementation_sop.md` §4.1 / §5。

## 验证（实测）

- 先红：`orchestrator_v1_1_test.ts` 新增第 21 组 6 条（`extractFuzzDefects`、`parseRegressSuites`、`renderFacts`、三处提示词），修前因缺导出整套失败；`orchestrator_v1_test.ts` 第 6 组新增 1 条（fuzz 带 `--show`、返工提示词与熔断证据含最小化程序），修前红。
- 修后：`cd tools && npm run typecheck` 0 错误；`orchestrator_v1_test.ts` 161 / 161；`orchestrator_v1_1_test.ts` 131 / 131（第 0 步核对既有断言随措辞由“不要写任何文件”改为“不要在导出副本里写任何文件”+“/tmp 临时探针”）。
- `patch_census.py` 夹具（scratchpad）：同一文件含“设计卡 R3”“设计卡R4”“P20-R1”“R7-B2”“R8”“复验”6 处，新版 R = 3（只计后 3 处），旧版 R = 5。

## 需留意事项（告知）

- 主控 fuzz 带 `--show 3` 只在有缺陷时多做最小化，无缺陷时耗时不变。
- 正在运行的守护进程加载的是旧代码，重启后生效。

## 流程摩擦

- 无。
