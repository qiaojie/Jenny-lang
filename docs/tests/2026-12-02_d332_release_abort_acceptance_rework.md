# T-20261202-d332-release-abort 返工复核报告（`D332` 收口，第 1 轮返工）

- **验收线：** `claude-acceptance`（2026-12-02）
- **验收对象：** `6d9c585c`（相对 merge-base `c6a3dc0a`，26 个文件；其中本单返工提交 `2f9fbd1e` / `4f7205c9` / `98def62c`，其余为对齐基准的合并）
- **首轮报告：** [`2026-12-02_d332_release_abort_acceptance.md`](./2026-12-02_d332_release_abort_acceptance.md)（退回原因：`gcRelease` 本层二次故障分支漏测、`E20` #155 不区分新旧行为）
- **留出探针：** 沿用首轮 [`2026-12-02_d332_release_abort_probes/`](./2026-12-02_d332_release_abort_probes/README.md)，本轮没有新增格
- **结论：** **已验收**（修法根本；主控 fuzz 报的 1 条审计缺陷经基线对照属已登记的 `D334`，与本单无关）

---

## 1. 门禁实测（主控事实块，验收线未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 44/44；`E18` 136 passed、`E20` 155 passed、`E16x` 2795 条 × 6 遍差异 0 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | `66 / 27 / 9 / 277 / 125 / 41 / 10`（与首轮相同；本轮运行时零改动） |
| `impact_scan` | 可比 6931 个文件，预测外变化 0 |
| 新种子 `fuzz` | 种子 `377809002`：退出码 1；健全性缺陷 0 / 0；R5b 0；**审计缺陷 1**（核查见 §2） |
| `formal_check` | 未跑（未触及 `formal/`） |

**实施方数字核对：** 日志报 `E18` 136、`E20` 155、`--catalog` 一致，与事实块一致；M1 / M7 输出行与验收线复测（§3）逐字一致。

## 2. fuzz 审计缺陷核查（异常项裁断）

- **定位：** 在 `/tmp` 待验副本用同种子加 `--out` 跑出缺陷程序：种子单元 `W0308/W0308-N16`，变异「实参模态 → own」——只读形参 `fn wire(c: gc Ctrl)` 里写 `make_cb(own c)`。审计报 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED] 复合根 #4(stack_local:<驱动持有 c>) 宿主槽 <驱动持有 c> 已移交（moved），但 trace_fn 仍返回 1 条残留强边 @case.jn:8:12`。
- **检查器结论：** 该变异体被检查器拒绝（`E0211_IMPLICIT_MOVE_FORBIDDEN`：own 实参不能传给非 own 形参），只在 fuzz 绕过检查器强跑参考执行时出现；健全性缺陷 0 / 0。
- **基线对照：** 在 merge-base `c6a3dc0a` 副本（不含本单运行时改动，`gc_rt.ts` 无 `commitTeardownFatal`）的拷贝上用同种子跑，差分统计逐项相同、审计缺陷同为 1，缺陷程序与待验侧**逐字相同**。
- **归因：** 与台账 [`D334`](../ledger/compiler.md#d334) 同一机制（驱动为非 `own` 形参建的 `<驱动持有 x>` 复合根，在绕过检查器的 `own` 移交后未摘除），只是这次是只读形参而非 `mut` 形参；与本单改的 `gcRelease` 拆除路径无关。**不计入本单，不新登记**，在 `D334` 状态轨迹追加本次新复现证据。

## 3. 返工项核对与撤回变异复测（`/tmp` 副本，测完已删）

| 返工项 | 核对结果 |
| :--- | :--- |
| 1. 新增锁直达 `gcRelease` 本层二次故障分支 | ✅ `E18` #136 两组：带 `drop` 钩子的 `gc` 枚举载荷（`off` / `stress`）与外层已在故障拆除态下释放该枚举。断言齐全：故障名、消息含“析构队列故障拆除期间再次触发故障”和原故障名、`sib` 钩子未跑 / 未 `DEAD` / `rc=0` / 弱项失效 / 留在 `destroyQueue`、`cur` 不在 `pendingFree`、域标志复位、`Fatal`、`claimedFullCleanup=false`、fault 级 `diag_event` 恰好 1 条且关域后不重复、关域跳过静止安全点审计、`residual` 含 `sib` |
| 2. 改正 `E20` #155 | ✅ 改为内联 `new gc` 构造，并加 `enum_hook_second_aborts`；注释与执行路径一致。验收线把新版 `exec_tests.ts` 放到基线副本拷贝里跑：**变红**——`D332(normal) 二次故障须立即中止 … actual: 4, expected: 2`，确认现在能区分新旧行为 |
| 3. 改正日志 V1 描述、补记 M1 / M7 | ✅ 任务日志 §2.3 与 §5 已改 |

| 变异 | `E18` | `E20` | 判定 |
| :-: | :--- | :--- | :-: |
| **M1**（`gcRelease` 本层二次故障分支改为按首故障续排） | 红：`actual: 'ENUM_SECOND_FAULT', expected: 'FAULT_DURING_TEARDOWN'` | 红：`actual: 'DIVIDE_BY_ZERO', expected: 'FAULT_DURING_TEARDOWN'` | ✅ |
| **M7**（该分支去掉 `commitTeardownFatal`） | 红：`M7：gcRelease 本层升格必须经 commitTeardownFatal 写入 Fatal 终态`（`actual: 'Idle'`） | 未跑完（见“流程摩擦”第 2 条；`E18` 已精准抓红） | ✅ |

首轮其余变异（M2～M5、V3b、V4、M7b）针对的运行时代码本轮没有改动，结论沿用首轮（均变红）。复原后 `E18` 136 passed。

**留出探针复跑（待验树）：** H01 / H02 / H04 / H05 / H16 与 `pkg/` 五维 H10～H14 的结果与首轮逐项相同（二次故障即停、钩子 2 / 3 次、fault 诊断 1 条、`Fatal`、`claimedFullCleanup=false`；仅首故障全排空、报原名）。

## 4. 修法性质（独立判定）

本轮只改测试与文档，运行时零改动；首轮 6 项修复的判定不变，均为**根本**（单一判定入口在 `gc_rt.ts` `isSecondRecoverableTeardownFault`，统一致命落点 `commitTeardownFatal`）。新增 `TEMP(` 0 处。

## 5. 台账与收尾

- `D332`：状态轨迹追加“→ **已验收（根本，报告 2026-12-02_d332_release_abort_acceptance_rework.md）**”，总览行“状态”改为“已验收”。实施方两轮对 `D332` 的改动都只追加，复核无误。
- `D334`：仍开放；状态轨迹追加本轮新复现证据（种子 `377809002`、单元 `W0308-N16`、基线逐字复现）。
- 本单无落地提案，不动提案状态。

## 需留意事项（告知）

- 主控 fuzz 种子 `377809002` 的 1 条审计缺陷属已登记的 `D334`（检查器已拒的变异体绕过检查器强跑时，驱动持有槽复合根未摘除），基线逐字复现，与本单根因独立；本轮补记说明该问题对只读形参同样成立，不限于 `mut` 形参。
- 运行中途后备追踪（`gcCollectCycles`）中止时游标保持 `Idle`、不记诊断，`gcRelease` 中止时写 `Fatal` 并记 1 条诊断；两者故障名一致、都不宣称完整清理（首轮已告知，交接单 §3 不改 `gcCollectCycles`）。
- 撤回变异 M6（致命中止时仍把 `cur` 推入 `pendingFree`）仍按等价变异处理：`Fatal` 终态关域会清空 `pendingFree`，对外不可观察。

## 流程摩擦

1. 编排器的 fuzz 基线重放脚本（`tools/orchestrator/fuzz_replay.ts`）只重放内存 / 类型缺陷，不处理 `defects.json` 里的 `auditDefects`；所以事实块只写“审计缺陷 1、退出码 1”，没有缺陷程序和基线证据。验收线只好在 `/tmp` 两侧副本各用同种子加 `--out` 重跑 fuzz 才拿到程序并完成基线对照。
2. 验收提示词要求“不用后台任务、长命令前台跑完”，但 Bash 工具默认 120 秒超时后会自动把命令转到后台。验收线一条变异复测命令（M7 下跑 `E20`）因此被转后台，随即手动停掉，该项改由 `E18` 结果裁断；之后的长命令都显式加大了超时。
