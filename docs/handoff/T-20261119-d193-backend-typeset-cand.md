# T-20261119-d193-backend-typeset-cand：后端类型集候选改为完整类型（D193）

- **来自 / 交给：** claude-acceptance → claude-code（用户 2026-11-19 定：先写小单交接单，再排实施顺序）
- **分支和起点：** 分支 `fix-1118`，接在上一单最后一个提交之后串行做，起点写进日志。不另拉分支，不直接提交在 `develop` 上，不改写已有提交。
- **依据：** 台账 `D193`（`docs/tests/2026-11-06_r15_deferred_issues.md`）；[实施 SOP](../rules/implementation_sop.md) §4、§4.1、§5。
- **结构提醒：** `decl_check` 已拆成 `verify/decl_check/` 下 18 个模块，入口只有 131 行，先看[架构图纸](../rules/compiler_architecture_guide.md) §2.4 定位。共享状态只经 `DeclCheckCtx`（`dc`）读写，不许新增模块级可变状态（E37）。
- **停点：** 按本单的“要做什么”**逐条读完再开工**，中间的停点要求必须遵守（上一单漏读过一次停点要求）。

## 现象

`fn sz<T: W<i64> | W<bool>>() -> usize { return sizeof<T>() }`：检查器接受，`jrt` 报 unrunnable“类型集候选无静态布局”。

原因：`gen.ts` 的 `getTypeParamCandidates` 返回头名 `string[]`，按名重建的类型不带实参，所以后端把 `W<i64>` 与 `W<bool>` 当成同一个候选。检查器一侧已随 `D189` 改按完整类型判，这是同根的后端那一半。

目前失败关闭，不可执行，不是 wrong-code；方法分派不受影响。

## 要做什么

1. **第 0 步：先写一页设计说明，写在任务日志里，然后停下，由验收线核对。** 说明要包括：
   - 候选表示改成什么，以及候选的键怎么定：用检查器已有的完整类型键，不另造一套；
   - `getTypeParamCandidates`、`typeSetParams`、`emitTypeSetSwitch` 的十余处调用点与 `JnTypeDict` 候选序，逐一列出改法；
   - `jrt` 一侧按候选分派的地方是否要改，以及 `evalLayout` / `evalTypeId` 按完整类型求值的入口；
   - 风险：候选序变化会不会影响已有程序的字典下标，怎么证明不变。
2. **核对通过后实施：**
   - `sz<W<i64>>()` 与 `sz<W<bool>>()` 都能跑，断言各自的布局值；
   - `alignof`、`typeid` 各一例；
   - 既有类型集语料与基准程序的 `jrt` 结果不变。

## 通用完成标准

- 每项先红后绿：先写语料或探针跑红，红格数写进日志；正例要断言能区分对错的值。
- `regress` 全绿（含 E39），`--catalog` 一致；E23、E24 健全性缺陷 0 / 0；另跑一个新 fuzz 种子，结果为 0 / 0；改了规范的跑全部四项 `*-check`。
- `impact_scan`（全仓）：新增拒绝、新增接受逐条对上台账；`library/`、`benchmarks/`、既有语料有变化先停下报告。
- 每项至少一刀撤回变异，要变红。
- 修法性质逐项写明（根本 / 补丁 / 临时），`patch_census` 逐列说明增减。
- 本单改后端，另跑 `regress --full`。

## 完成后

写任务日志 `docs/log/tasks/T-20261119-d193-backend-typeset-cand.md`，在本文末写“完成情况汇总”；台账 `D193` 改为“已修，待独立验收”。提交带 `Agent:`、`Task:` 标记，不推送。状态只写到“自检通过，待独立验收”。
