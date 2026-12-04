# T-20261204-p38-1-mut-slice-core 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-04 09:43:07 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】提案 §7.1 要求 P38-1 期间“按 SOP 暂登 FMxx（formal_lags）”，但 formal_diff.gaps.json 是双向棘轮：没有实际向量差异的豁免条目会被 E42 直接判红，两者无法同时照做；核对时裁定为只在 docs/ledger/formal.md 登记 FMxx，不加 gaps 条目。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-04 12:24:30 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：删去 compiler/src/backend/js/gen.ts isViewExprType 中 predIndex 缺失时的手写回退判定（TypeSlice/TypeDyn/TypeFn/str/TypeNullable/TypeTuple.some），让非 gc 程序也只用检查器同一谓词 isViewType(...) === "yes" && needsDropType(...) === "no"：不论程序是否含 gc 语法都取得 PredIndex，或改读检查器写在 Core 节点上的结果；不得按语法形状特判。；把验收探针 d371/H61（元组 (Vec<i64>, []i64) 经 own 形参）、H63（元组本地 val t2 = own t）、H65（可空元组经 own 形参）固化为非 gc 程序的运行期回归（exec_tests.ts 或 mode: run 语料，断言 0 违例与计算值），并补一条非 gc 纯视图结构体 own 的正例（参照 H60/H62）。；任务日志补一刀撤回变异：恢复按形状判定（或让非 gc 路径对含视图分量的元组恒判为视图）后，上一条回归须报 DOUBLE_DROP 变红，逐刀记输出行。；复核 for own（gen.ts 约 3541 行）与 own 形参实参路径同样只经该谓词，在任务日志记下证据。

