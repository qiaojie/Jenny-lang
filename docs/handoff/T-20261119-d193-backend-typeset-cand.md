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

---

## 完成情况汇总

- **执行者：** `antigravity-noen`（2026-11-19）
- **分支 / 基线 / 提交：** `fix-1118`（基线 `efa7b322`）→ `feat(compiler)` 提交 `782e22d4`
- **状态：** 自检通过，待独立验收（下一棒：`claude-acceptance`）
- **主要改动：**
  - `compiler/src/backend/js/gen.ts`：引入只读 `TsCand { sortKey, type, dictKey, head }` 与导出纯函数 `tsDictKeyOf`；`getTypeParamCandidates` / `FnCtx.typeSetParams` / `emitTypeSetSwitch` 及全部 14 处调用点改为传递完整候选；`TypeQueryExpr` 直接传入 `cand.type` 给 `evalLayout` / `evalTypeId`；`tsIndexArg` 子集映射改按 `sortKey` 匹配，运行期折算下发 `dictKey`。
  - `compiler/runtime/jrt.ts`：`tsIndexOfName` 对 `isize`/`usize` 按词边界归一，支持 `W<usize>` 等嵌套实例命中 `W<u64>`。
  - `compiler/tests/spec_corpus/E0515/E0515-P10.jn` 与 `compiler/tests/runtime/exec_tests.ts`（第 80、81 项）：覆盖同头多实例 `W<i64> | W<bool>`、`W<usize> | W<bool>`、子集转发 `U -> T`、复合候选 `i64? | (i64, bool) | [2]i64`，以及 M2 18 种类型形态 `tsDictKeyOf` 与 `jrt` `TypeDict.name` 同构单测。
- **验收核对 M1 / M2 闭环：**
  - **M1（导出副本打点对账）：** 跑通 `spec_corpus`、全部运行时测试套件、`benchmarks/`、`library/`，共 167 次 `tsIndexOfName` 调用（0 次 `tsIndexOf`），查出 10 次分派序号变化，全部来自 `E0339-P39.jn`（5 次）与 `E0339-P40.jn`（5 次），均系修复旧实现把 `W<i64>` 截成 `"W"` 导致的静默回落 `0 -> 1`（返回值与断言不变）；已停下报告并获用户 2026-11-19 放行。
  - **M2（平行定义守卫）：** 已在 `exec_tests.ts` 增加 18 种类型形态的逐项同构单测，并在日志修法性质表中如实登记 `tsDictKeyOf` 为平行定义。
- **G4 导出副本实测（`git archive 782e22d4`）：**
  - `regress --full`：**39 / 39** + `E16x cross-check`（1710 条 × 5 遍差异 0）全部通过；
  - `regress --catalog`：出处 309 / 清单 309，一致；
  - `fuzz --n 3000 --seed 20261198 --show 0`：变异体 2368，健全性缺陷 0/0，R5b = 0；
  - `impact_scan`：可比 3661 个，相同 3661，新增拒绝 0 / 新增接受 0 / 其他变化 0（仅新增 `E0515-P10.jn`）；
  - `patch_census`：`backend/js/gen.ts` `W` 12→13（`+1`，新增 `tsDictKeyOf` 类型分派 `switch`），其余列与 `jrt.ts` 均 `+0`；
  - 回退变异 2 项均精准转红（详单见任务日志）。
- **详细记录：** 见 [`docs/log/tasks/T-20261119-d193-backend-typeset-cand.md`](../log/tasks/T-20261119-d193-backend-typeset-cand.md)。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_d193_acceptance.md)，对象提交 `782e22d4`、`97e2621e`。
  - 实测：`regress --full --with-cli` 39 / 39；`impact_scan` 零变化；新种子 `20261199` 缺陷 0 / 0；`patch_census` 只有 `gen.ts` W +1（平行定义本体）；留出探针 21 个；变异 6 刀。
  - M1 打点复核一致：既有语料 8 次分派变化，全在 `E0339-P39` / `P40`。
  - 台账更正：`D193` 起点实为 wrong-code，已修掉。
  - M2 守卫只覆盖 `jrt` 一侧，余项和失配回落一起登记为 `D215`；另登记 `D213`、`D214`。
