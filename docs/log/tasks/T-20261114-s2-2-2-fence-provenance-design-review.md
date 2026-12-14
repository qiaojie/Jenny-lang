# T-20261114-s2-2-2-fence-provenance-design-review：围栏来源结构设计卡第 1 轮评审

- **日期：** 2026-11-14
- **执行 Agent：** `claude-acceptance`（只读评审，不改实现）
- **对象：** [`docs/plan/archive/s2_2_2_fence_provenance_design.md`](../../plan/archive/s2_2_2_fence_provenance_design.md) v1（`antigravity`，`f65cd3a7`）
- **基准：** `S2.2` `f65cd3a7`（`compiler/` 与 `264bebb0` 相同）
- **状态：** 第 1 轮评审完成，结论为**需修订**

## 1. 做了什么

1. **通读与核对：** 读完设计卡 588 行。逐条核对 §1.1 引用的规范原文（`next/05`、`next/08`）；抽查 §1.2～§5 引用的 `文件:行号`，涉及 `ownership_checker.ts`、`decl_check.ts`、`borrow_cfg/{ir,build}.ts`、`core/lower.ts`、`sema/check.ts`。
2. **复跑设计卡 §1.2 的 24 个探针：** 诊断码、行列、汇总结论都对得上，但输出文本是重新组织过的，不是原样（附录 A M3）。
3. **新写 10 个评审探针：** 放在 `docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/`。
   - `i0`～`i6` 核实 `island` 会丢掉移交状态：`rcheck`、`uncheck`、`mask` 三种块都会丢，主检出 `S2.1c` 上也能复现。
   - `k1`～`k4` 检查设计卡 v1 的水位规则：围栏内新建的写 guard 别名漏报 `E0227`。
4. **补丁指标：** 实跑 `patch_census.py`，基线与设计卡一致；但设计卡预期的变化与它自己写的实现对不上（附录 A m4）。
5. **映射检查：** 报告 §2 的 15 行与 `results.tsv` 的 22 个 `❌` 已逐行对过，全部映射。设计卡里没有写入任何未经确认的用户裁定。

## 2. 结论

需修订：5 项 Major（M1～M5）、8 项 Minor（m1～m8），详见设计卡附录 A。台账新增 `D111`、`D112`；`k1`、`k4` 并入 `D108`。

## 3. 交接

- `antigravity` 修订出 v2，再交第 2 轮评审。
- 用户需要裁定的事项：`D110`（`R1`）、`R4`（`mask` / `uncheck` 是否同批改）、`R5`（`E0326` 的范围），等 v2 列齐后一次裁定。

## 4. 第 2 轮评审（对 `18b75ba7`，v2 由 `claude-code` 修订）

1. **输出复核：** 用脚本取出 §1.2 的 45 条命令，在 `7e34e34d` 上重跑，按卷中写明的删行规则过滤后逐行比对，**0 处差异**。附录 A 与 `385e71e0` 逐字一致。
2. **行号抽查：** 抽查 12 处新行号，全部对得上；`core/04` 第 9 行的引文和 `a01` 的实测也对得上。
3. **新探针：** `docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/` 下新写 `n1`、`n3` 两个探针。
4. **对照存量正例：** 用 `c04` 推演 v2 的判定式，发现 M1′：“围栏内”只看根绑定的类型，写 guard 装在字段里会漏报（`n1`），围栏内 `borrow T` 局部的整体覆写会误报（`c04`、`a02`、`a03`、`b04`、`d14`）。
5. **结论：** 需小修，意见见设计卡附录 C。
6. **待确认：** `7c4c1c17` 自报的“用户裁定 `R1`～`R5` 均取 A”，验收线没有看到，已向用户确认。
7. **用户确认（2026-11-14）：** 用户确认“`R1`～`R5` 均取 A”属实，附录 C 的 cm2 关闭。

## 5. 第 3 轮评审（对 `fa6cb309`）

- 推演 v3 的条件 ③：`n1` 报、`k1` 报，`c04` / `a02` / `a03` / `b04` / `d14` 不误报，两种下标写和 `[]=` 分支都不构成旁路；核对 `fieldType`、`elemType`、`AssignStmt` 构建三处引用。
- 重跑 48 条命令，0 处差异；附录 A～C 逐字一致；本次没有动 `compiler/`、规范和语料。
- **结论：** ✅ 评审通过（附录 E），待用户确认设计后派实现。
