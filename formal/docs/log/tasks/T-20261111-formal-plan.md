# T-20261111-formal-plan：制定阶段 2 存储域（`handle`/`borrow`/`arena`/`gc`）形式化伴随计划与交接包

- **Agent：** `antigravity`
- **状态：** ✅ 已完成
- **来源：** 用户直接指派（生成服务 `handle`、`borrow`、`arena`、`gc` 的形式化证明计划，并将计划与交接文档统一置于 `formal/` 下独立迭代以防冲突）
- **分支和起点：** `formal` @ `b873ea54`

## 做了什么

1. 在 [`formal/docs/plan/formal_spec_verification_plan.md`](../../plan/formal_spec_verification_plan.md) 落盘 `F1`～`F5` 分切片形式化证明伴随计划，对齐主线 `S2.2-0`、`S2.2`～`S2.7`，确立“物理隔离在 `formal/docs/`、半步先行、三项交付物”协作纪律。
2. 在 [`formal/docs/handoff/`](../../handoff/README.md) 建立交接总表与三份可执行交接文档：
   - [`T-20261111-formal-f1-f2.md`](../../handoff/T-20261111-formal-f1-f2.md)（`F1` 谓词/组合/`DropEff` + `F2` `handle`/`borrow`/`rcheck`）
   - [`T-20261111-formal-f3.md`](../../handoff/T-20261111-formal-f3.md)（`F3` `arena`/`KR`/品牌检查消除等价定理）
   - [`T-20261111-formal-f4-f5.md`](../../handoff/T-20261111-formal-f4-f5.md)（`F4` `gc` 引用计数与 `KA`/`KB` + `F5` 影子帧根枚举充要定理、环回收与 `K7` 域结束）
3. 更新 [`formal/README.md`](../../../README.md) 登记 `formal/docs/` 目录约定，并清理原临时放于顶层 `docs/plan/` 的草案文件，确保顶层 `docs/` 零改动。

## 提交

- 查询：`git log --grep='^Task: T-20261111-formal-plan'`

## 验证

- `node compiler/tools/docs_links.ts`：新增全部 7 份/处 `formal/docs/` 文档 0 断链（全仓保持既有基线 `73`）。
- `git diff --name-only b873ea54`：变更文件 100% 位于 `formal/` 目录内。

## 没做 / 交接

- 下一步可直接执行 [`formal/docs/handoff/T-20261111-formal-f1-f2.md`](../../handoff/T-20261111-formal-f1-f2.md)。
