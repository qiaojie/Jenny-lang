# T-20261202-d332-release-abort 独立验收报告（`D332` 收口：`gcRelease` 归零级联二次故障立即升格中止）

- **验收线：** `claude-acceptance`（2026-12-02）
- **验收对象：** `62ae95c1`（相对 merge-base `9ec7f5e6`，13 个文件）；验收 worktree 起点 `583da3bf`（其后只有批次 fuzz 种子登记）
- **交接单：** [`T-20261202-d332-release-abort`](../handoff/T-20261202-d332-release-abort.md)；任务日志：[`docs/log/tasks/T-20261202-d332-release-abort.md`](../log/tasks/T-20261202-d332-release-abort.md)
- **留出探针：** [`2026-12-02_d332_release_abort_probes/`](./2026-12-02_d332_release_abort_probes/README.md)
- **结论：** **退回返工**（实现正确、无健全性缺陷；`gcRelease` 本层二次故障分支没有任何测试锁住，`E20` #155 在基线上同样通过、不区分新旧行为——按验收 SOP §4 第 3 条判漏测）

---

## 1. 门禁实测（主控事实块，导出副本，验收线未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 44/44（42 项复用 PREFLIGHT `54dbe763`，`E16x` 本次实跑 2795 条 × 6 遍差异 0）；`E18` 135 passed、`E20` 155 passed、`E19` tsc 0、`E37` 15/15 一致、`E43` 0 违规 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `66 / 27 / 9 / 277 / 125 / 41 / 10`（与实施日志所报一致） |
| `impact_scan` | 可比 6886 个文件，预测清单外变化 0 处（预测为空清单，本单未动检查器） |
| 新种子 `fuzz` | 种子 `377809001`：退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

**实施方数字核对：** `E18` 133 → 135、`E20` 154 → 155、`patch_census` 7 项与事实块一致。实施方自报的 `fuzz` 种子 `377809000` 两档结果验收线未复跑（按编排口径不重跑），以主控新种子 `377809001` 为准。

## 2. 改动审阅与修法性质（独立判定）

| 修复项 | 独立判定 | 依据 |
| :--- | :-: | :--- |
| `gcRelease` 二次可恢复故障立即升格中止、自身致命故障照报原名即停（`gc_rt.ts` `gcRelease` catch） | **根本** | 判定只走 `gc_rt.ts` `isSecondRecoverableTeardownFault` 唯一入口；旧 `escalatedTeardownFault` / `!prevTeardownFaulting` 判定式已清零（`grep` 复核 0 命中） |
| `dropValue("rec")` 合并 `sweepState` 分叉 | **根本** | 清扫期与 `gcRelease` 级联共用同一套“致命即停 / 二次升格即停 / 首次登记在途”判断；`let escalated` 已清零 |
| `commitTeardownFatal` 抽出、只在首次转入 `Fatal` 发诊断 | **根本** | 5 处致命落点（`gcRelease` 两处、`recordTeardownFault` 两处、`runDomainSweepToReset`、`syncCursorFromSweepStep`、`unwindForFaultTeardown`）都改走同一函数；探针 H08 / H09 与 `E18` #135 实测 fault 级 `diag_event` 恰好 1 条 |
| `prevInFinalizer` 保存 / 恢复 | **根本** | 改在 `gcRelease` 唯一入口 / 出口 |
| `endGcDomain` `Fatal` 终态 `residual` 纳入 `rc = 0` 未 `DEAD` 对象 | **根本** | 复用 `liveObjs` 派生，无平行残余集合；非 `Fatal` 终态过滤式逐字不变 |
| `next/03 §4.2` 第 3、4 步与说明句澄清 | **根本（规范同批）** | 只改 `next/03 §4.2`；`git diff` 复核没有改其他规范卷 |

**无第三套判定：** `grep '"FAULT_DURING_TEARDOWN"'` 复核：`gcRelease`、`dropValue("rec")`、`exit` / `tend` / `unwindForFaultTeardown` 的升格都经 `isSecondRecoverableTeardownFault`；清扫原语（`sweepDetachEdge` / `sweepTeardownField`）与 `recordTeardownFault` 仍按已验收的 `faultCount` 判首次 / 二次（第 0 步核对补充已确认）。没有新写的判定式。

**台账：** `D332` 总览行状态与详情卡片“状态轨迹”只追加（`git diff` 复核：总览行只改状态栏，卡片只新增一条子项）。

## 3. 留出探针（基线 = merge-base 副本，待验 = `62ae95c1`；均为 `gcAuditMode=stress`，检查器零诊断前置）

| 编号 | 维度 / 路径 | 构造 | 待验侧 | 基线 | 判定 |
| :-: | :--- | :--- | :--- | :--- | :-: |
| H01 | 本地 · `gcRelease` 级联 | `Top{sib, mid: Mid{leaf, b💣}, b💣}` 内联构造（子对象 `rc = 1`），作用域出口 | `FAULT_DURING_TEARDOWN`，钩子 2 次（`leaf` / `sib` 未跑），fault 诊断 1 条，`Fatal`，`claimedFullCleanup=false`，带原故障名 | 同故障名，钩子 4 次（继续排空），无诊断 | ✅ |
| H02 | 本地 · 仅首故障 | 同结构，只有 `Top.b` 故障 | `DIVIDE_BY_ZERO`，钩子 4 次（全排空） | 同 | ✅ 首故障口径不变 |
| H03 | 本地 · 显式置空 | `t = null` 触发级联 | 钩子 2 次，后续语句与外层局部钩子不运行 | 钩子 4 次 | ✅ |
| H04 | 本地 · 出队对象内嵌非 `gc` 结构体两次故障 | `Holder{q, inner: Pair3{p, b1💣, b2💣}}` | 钩子 3 次（`Pair3.p`、`Holder.q`、`sib` 不跑） | 钩子 6 次 | ✅ |
| H05 | 本地 · 级联深处单次故障 | 只有 `Mid.b` 故障 | `DIVIDE_BY_ZERO`、钩子 4 次、不误升格 | 同 | ✅ 在途续抛不误升格 |
| H06 | 三路径 ① 运行中途后备追踪 | 双 `Bomb` 不可达环 + 阈值 1 | `FAULT_DURING_TEARDOWN`，带原故障名，`claimedFullCleanup=false`，游标保持 `Idle`、无诊断 | 同 | ✅（游标差异即实施日志“需留意事项”第 3 条已写明的口径差异，`gcCollectCycles` 按交接单 §3 不改） |
| H07 | 三路径 ② 域结束清扫 | 双 `Bomb` 环存活到域结束 | `FAULT_DURING_TEARDOWN`，`Fatal`，诊断 1 条，`claimedFullCleanup=false` | 同 | ✅ |
| H08 | 清扫期钩子释放临时 `gc` 的级联新故障 | 环节点字段钩子里新建带 `Bomb` 的 `gc` 临时对象 | `FAULT_DURING_TEARDOWN`，诊断 1 条，报错不再双层包裹 | 同故障名，报错双层包裹 | ✅ |
| H09 | 第 1 步退栈时 `gc` 局部级联二次故障 | 越界下标首故障 + `Top{sib, b2💣, b1}` | 钩子 2 次，诊断 1 条，带原故障名 | 钩子 3 次（`sib` 被排空） | ✅ |
| H10 | 成员导入 + 类型别名 | `import bomblib.{Top, Mid, …}` + `type T = Top` | 钩子 2 次、诊断 1 条 | 钩子 4 次 | ✅ |
| H11 | 模块限定路径 | `new gc bomblib.Top {…}` | 同 H10 | 钩子 4 次 | ✅ |
| H12 / H12b | 块内同名遮蔽 / 改名对照 | 内层 `val t` 遮蔽外层 `t` | 两版结论一致：钩子 2 次、诊断 1 条 | 两版都 4 次 | ✅ 成对同构 |
| H13 / H14 | `.jni` / `.jn` 配对工厂 | `bomblib.make_chain(z1, z2)` | 二次故障：钩子 2 次；仅首故障：`DIVIDE_BY_ZERO` 钩子 4 次 | 二次 4 次 / 首故障 4 次 | ✅ |
| H15 | `gc` 枚举载荷（变体内含带钩子结构体） | `e: gc EB.Boom(Bomb💣)` | 钩子 2 次、诊断 1 条 | 钩子 3 次 | ✅ |
| **H16** | **带 `drop` 钩子的 `gc` 枚举载荷** | `enum EH` 自带 `drop` 钩子故障 | `FAULT_DURING_TEARDOWN`（`析构队列故障拆除期间再次触发故障（原故障 DIVIDE_BY_ZERO）`，**由 `gcRelease` 本层分支升格**），钩子 2 次，诊断 1 条，`Fatal`，`claimedFullCleanup=false` | 钩子 3 次（继续排空） | ✅ 实现正确；见 §4 M1 / M7 |

`rc_only` + `off` / `normal` 审计档抽查 H01、H02、H16：结论与上表一致。三路径（H01 / H06 / H07）故障名一致、都不宣称完整清理。所有探针安全点审计异常 0。

## 4. 撤回变异（`/tmp` 导出副本，每刀只动一处，测完已删除）

| 编号 | 撤回内容 | `E18`（`jrt_tests.ts`） | 其他 | 判定 |
| :-: | :--- | :--- | :--- | :-: |
| **M1** | `gcRelease` 本层二次故障分支改为不升格、按首故障续排（`if (false && isSecondRecoverableTeardownFault(...))`） | **135 passed（全绿）** | `E20` **155 passed（全绿）**；只有留出探针 H16 变红：报 `DIVIDE_BY_ZERO`、继续排空（钩子 3 次）、`phase=Done`、`claimedFullCleanup=true`——即 `D332` 原缺陷完整复现且宣称完整清理 | ❌ **漏测** |
| M2 | `dropValue("rec")` 二次故障分支不升格 | 红：`D332：b 剩余字段 leaf 强边未释放，rc 仍为 1` | — | ✅ |
| M3 | `commitTeardownFatal` 每次都发诊断 | 红：`(a)：第 1 步退栈 gcRelease 中止时 fault 级 diag_event 须恰好 1 条，实得 2` | — | ✅ |
| M4 | `endGcDomain` `residual` 撤回为 `rc > 0` | 红：`D332：滞留 destroyQueue 的 sib 须计入 residual` | — | ✅ |
| M5 | `gcRelease` 自身致命分支撤回 | 红：`actual: 'Done', expected: 'Fatal'` | — | ✅ |
| V3b | `finally` 强清 `teardownFaulting` / `inFlightTeardownFault`（`MR4`） | 红：`V3b：无故障 gcRelease 退出须恢复外层拆除态 …` | — | ✅ |
| V4 | 致命中止不复位 `destroying` | 红：`actual: true, expected: false` | — | ✅ |
| **M7** | `gcRelease` 本层二次故障分支不调 `commitTeardownFatal`（只抛） | **135 passed（全绿）** | H16 变红：fault 诊断 0 条、游标停在 `Idle` | ❌ **漏测** |
| M7b | `gcRelease` 自身致命分支不调 `commitTeardownFatal` | 红：`FC-S271-1：托管堆域 #1 处于归零析构队列非静止态，禁止启动后备追踪` | — | ✅ |
| M6 | 致命中止时仍把 `cur` 推入 `pendingFree` | 135 passed | — | 不计（`Fatal` 终态 `closeGcDomain` 清空 `pendingFree`，对外不可观察，视为等价变异） |

**漏测根因：** 现有用例（`E18` 第 4 组、#134、`E20` #155）里出队对象的载荷都是结构体，钩子故障在最内层 `dropValue("rec")` 就已升格为 `FAULT_DURING_TEARDOWN`，传到 `gcRelease` 时走的是“自身致命”分支；`gcRelease` 本层的二次故障分支（本单的核心改动，即 `D332` 的原位置）从未被执行。H16 证明该分支对真实程序可达（带 `drop` 钩子的枚举作为 `gc` 载荷），撤回后会原样复现 `D332`，现有测试却全绿。实施日志的 V1 实际撤回了整段 catch（含自身致命分支），所以变红；它不等于交接单 §5 第 4 条 V1 说的“二次故障分支”这一刀。交接单要求的“级联内新二次故障在 `gcRelease` 这一层就升格”用例（#134 第 4 组）也是在 `dropValue("rec")` 层升格的，同样没有到达 `gcRelease` 本层。

**`E20` #155 不区分新旧行为：** 该用例的 `.jn` 程序先用局部变量持有 `leaf` / `sib` / `mid`，再写进父对象字段，`gc` 引用被复制、子对象 `rc = 2`；父对象归零时子对象不入 `destroyQueue`，二次故障发生在作用域退栈释放局部 `mid` 时（`D333` 路径）。在 merge-base 基线上跑同一程序：`first_fault_drains` 钩子 4 次、`second_fault_aborts` 钩子 2 次、故障名 `FAULT_DURING_TEARDOWN`——与新代码完全相同，断言照样通过。用例注释写的“弹出 mid 析构 … 不再析构队列中的 sib”与实际执行路径不符。

## 5. 结论与返工清单

**结论：退回返工**（`kind: test_gap`；实现已核对正确，本单健全性缺陷 0）。

返工清单（实施线照做即可）：

1. **补 `gcRelease` 本层二次故障分支的测试锁**：在 `E18`（或 `E20`，`.jn` 要过检查器零诊断前置）新增用例，让出队对象的钩子故障**不经** `dropValue("rec")`、直接到达 `gcRelease` 的 catch（已验证可行的构造：带 `drop` 钩子的枚举作为 `gc` 载荷，见探针 `h04_enum_hook.jn`）。断言：故障名 `FAULT_DURING_TEARDOWN` 且报错带“原故障 <原名>”；队列中其余对象钩子未运行、未置 `DEAD`；`cur` 不在 `pendingFree`；`teardownCursor.phase === "Fatal"`、`claimedFullCleanup === false`；fault 级 `diag_event` 恰好 1 条。在导出副本上实测 **M1**（该分支改为按首故障续排）与 **M7**（该分支不调 `commitTeardownFatal`）两刀都必须变红，输出行写进任务日志。
2. **改正 `E20` #155**：改用内联 `new gc` 构造，让子对象 `rc = 1`、真正经 `destroyQueue` 排空（参考探针 `h01_cascade.jn` H01 / H02）；改正注释。在任务日志写明该用例在 merge-base 基线上会失败（二次故障情形基线钩子 4 次、新代码 2 次）。
3. **改正任务日志 §2.3 的 V1 描述**：写清当时实际撤回的是整段 catch（含自身致命分支），并补记第 1 条新增的 M1 / M7 实测。

## 需留意事项（告知）

- 本单实现经 16 条留出探针（五维 + 三路径）核对全部符合用户裁定，退回原因只有测试锁缺口，没有行为缺陷。
- 运行中途后备追踪（`gcCollectCycles`）中止时不写 `teardownCursor`、不记诊断（H06：游标 `Idle`、诊断 0 条），`gcRelease` 中止时写 `Fatal` 并记 1 条诊断；两者故障名一致、都不宣称完整清理。这一差异实施日志已写明，按交接单 §3 本单不改 `gcCollectCycles`。
- 撤回变异 M6（致命中止时仍把 `cur` 推入 `pendingFree`）在 `E18` 存活，但 `Fatal` 终态下 `closeGcDomain` 会清空 `pendingFree`，对外不可观察，按等价变异处理，不要求补锁。
- 本轮没有发现范围外的基线既有缺陷，没有新登记台账。

## 流程摩擦

无
