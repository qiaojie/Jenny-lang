# S2.7-2 同步域结束第 2～7 步、`rc_only` 第 5 步查环与退役 `T17` 独立验收报告

- **任务：** `T-20261201-s2-7-2-domain-end`（批次 `B-20261201-s2-7-2-domain-end`）
- **验收方：** `claude-acceptance`，2026-12-02
- **验收对象：** `f9d3b3ce`（相对 merge-base `cfec213f`，20 个文件；实现提交 `e8523a4a`、`d9c46883`）
- **基线对照副本：** `/tmp/jenny_orch_export_X4O2ec`（merge-base，只读）
- **结论：** **退回返工**（1 项本单引入的故障分级回归，根因清晰、范围内局部修复；其余交付核对合格）

---

## 1. 结论摘要

本单把 `jrt` 的域结束补全为规范 `next/03 §12` 的第 2～7 步（句柄表销毁、封闭前后备追踪、`@tls`、撤根、封域、最终清扫、排空、清元数据），给 `rc_only` 调试档加了第 5 步查环诊断 `GC_CYCLE_LEAK_DETECTED` 与 `--strict-gc-cycles`，`K7` 16 条形式化向量全部回放通过，`T17` 临时措施已退役。这些部分逐项核对合格：主控事实块全绿，4 刀撤回变异全部精准变红，五维留出探针（导入、类型别名、模块限定、块内遮蔽、`.jni`/`.jn` 配对工厂）结论全部符合规范。

**退回原因（1 项）：** 本单为关闭 `D333`，改写了 `rt.exit` / `rt.tend`：一层作用域内第一次可恢复故障后，会把域级标志 `teardownFaulting` 置真并继续析构本层剩余局部，然后抛出原故障。外层作用域收到的仍是**同一个**故障对象，却因为看到 `teardownFaulting` 为真而当成“第二次故障”，升格为致命 `FAULT_DURING_TEARDOWN`。结果是：只要某个析构钩子自身作用域里还有别的局部、其中一个局部析构抛一次可恢复故障，整个用例就被误报成致命故障，后续退栈也被截断。基线报的是正确的 `DIVIDE_BY_ZERO`。这是普通程序形态（见 H08 `outer_only`：一个局部、一次除零），不是边角构造。

---

## 2. 门禁事实（主控在导出副本上实测，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 44/44（42 项复用 PREFLIGHT `a9ed90a9` 实测，`E16x` 本次实跑：2795 条 × 6 遍差异 0，210.4 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `66 / 27 / 9 / 277 / 125 / 41（+2） / 10`；与实施日志自报 `K +2`（`jrt.ts` 两处值标签收窄 `as`）一致 |
| `impact_scan` | 可比 6877 个文件，预测外变化 **0**（预测清单为空） |
| 新种子 `fuzz` | 种子 `124262001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |
| 关键分项 | `E16` run 2773/2773；`E18` 133 passed；`E20` 153 passed；`E23` 接受且干净 548、接受但未验证 221、健全性 0/0、审计 0；`E24` 健全性 0/0、审计 0；`E37` 15/15 一致；`E43` 0 违规 |

**实施方数字核对：** 日志所报 `E16` 2795/run 2773、`E18` 133、`E20` 153、`E23` 548（+4）/ 221（−4）、`K +2`、`impact_scan` 0 均与事实块一致。`fuzz` 实施期种子 `124262000` 两档的数字为实施方自测，本报告未复跑（主控已用新种子 `124262001` 实测 0 缺陷）。

---

## 3. 撤回变异（`/tmp` 临时副本，每刀只改一处，测完还原并删除）

| 编号 | 撤回内容 | 运行 | 结果（实测输出行） |
| :-: | :--- | :--- | :--- |
| A1 | `run.ts` 可恢复 `Fault` 出口跳过第 1 步退栈：`afterStep1 = e`（不调 `rt.unwindForFaultTeardown`） | `E20` `exec_tests.ts` | ❌ 退出码 1：`exec_tests.ts:1393` `+ 'FAULT_DURING_TEARDOWN' - 'HANDLE_DESTROY_WITH_LIVE_GUARD'`（残留 guard 未在第 1 步解锁，第 2.1 步严格模式结论改变） |
| A2 | `gc_rt.ts` `gcMarkFromRoots` 的 `retainedOnlyHandleRoots` 分支把 `Retained` 表项也跳过（保留闭包不作根） | `E18` `jrt_tests.ts` | ❌ 退出码 1：`AssertionError: K7-V10 step 17: gcMarked 失配`（`+ [] - [1, 2]`） |
| A3 | `jenny.ts` 不把 `--strict-gc-cycles` 透传给 `RuntimeOptions` | `E20` | ❌ 退出码 1：`rc_only + --strict-gc-cycles 遇残余强环须退出 1`（`0 !== 1`，`exec_tests.ts:8892`） |
| A4 | `jrt.ts` 第 2.1 步 `StartItem` 对 `Deferred` 表项也 `gen++` | `E18` | ❌ 退出码 1：`AssertionError: K7-V08 finalExpect.handleGenBumps`（`'2': 2` vs 期望 `1`） |

4/4 精准变红，报错位置与被撤回逻辑吻合。实施方自报的 `W1`～`W10` 10 刀未逐刀复跑；本节 4 刀与其中 `W5`/`W7`/`W9` 覆盖面不同（A1 覆盖 `Q1` 选 A 的第 1 步退栈，A3 覆盖 CLI 透传）。

---

## 4. 留出探针

探针与跑法见 [`2026-12-01_s2_7_2_domain_end_probes/`](./2026-12-01_s2_7_2_domain_end_probes/README.md)。`harness.mjs` 与 `exec_tests.ts` 的 `compileChecked` + `run` 同口径（含 `jenny check` 零诊断前置），两侧各用自己树的编译器与 `jrt`。`hooks` = 用户析构钩子运行次数。

### 4.1 故障续点与升格（交接单“续点”核查要点的三类探针）

| 编号 | 探针 | 基线 `cfec213f` | 待验 `f9d3b3ce` | 规范期望 | 判定 |
| :-: | :--- | :--- | :--- | :--- | :-: |
| H01 | `h01` `nested_hook_fault`：局部 `q: Plain`、`o: Outer`；`Outer.drop` 内有局部 `p: Plain`、`b: Bomb`，`Bomb.drop` 除零（**全程只 1 次可恢复故障**） | `fault DIVIDE_BY_ZERO`，hooks 2 | **`fault FAULT_DURING_TEARDOWN`**，hooks 3，detail“作用域故障拆除退栈期间再次触发可恢复故障（原故障 DIVIDE_BY_ZERO）” | `DIVIDE_BY_ZERO`；本层与外层退栈续做（`q` 的钩子须运行，hooks 4） | ❌ **本单回归** |
| H02 | `h01` `single_level_fault`：同一层两个局部，后析构的一个除零 | `DIVIDE_BY_ZERO`，hooks 1 | `DIVIDE_BY_ZERO`，hooks 2 | `DIVIDE_BY_ZERO`，续做剩余局部 | ✅（本单改进：剩余局部续做） |
| H03 | `h02` `h_first_fault_continue`：第 2.1 步句柄 `h1` 的 `b` 字段钩子首次故障，`h1.a` 与 `h2` 续做 | `DIVIDE_BY_ZERO`，hooks 2 | `DIVIDE_BY_ZERO`，hooks 2（cyclic / rc_only 同） | 首次故障续做，不重做不跳过 | ✅ |
| H04 | `h02` `cross_phase_double`：第 2.1 步句柄钩子首次故障 + 第 2.2（cyclic）/ 第 5 步（rc_only）环内钩子再故障 | `fail`（`T17` 残余 2 对象），hooks 0 | `fault FAULT_DURING_TEARDOWN`，hooks 3，存活 1（未提交项保留）；rc_only 另有 `GC_CYCLE_LEAK_DETECTED` 1 条且在清扫之前 | 跨阶段二次故障升格、未完成项保留 | ✅ |
| H05 | `h02` `ring3_rc`：三节点链（环被改写断开）+ 尾节点，rc_only | `pass` hooks 4 | `pass` hooks 4，`minor` 0 | 无环不误报 | ✅ |
| H06 | `h02` `q_exit_with_handle`：持句柄后 `?` 传出错误 | `fail`，hooks 1 | `fail`（“? 传出错误值”），hooks 1 | `W2-1` ①：错误返回走正常域结束 | ✅ |
| H07 | `h02` `handle_then_index_fault`：持句柄后 `INDEX_OUT_OF_BOUNDS` | `fault INDEX_OUT_OF_BOUNDS`，hooks 0 | `fault INDEX_OUT_OF_BOUNDS`，hooks 1 | `W2-1` ②：可恢复故障转故障拆除，第 1 步退栈析构句柄 | ✅（`Q1` 选 A 的预期变化） |
| H08 | `h03` `outer_only`：**只有一个局部** `o: Outer`，`Outer.drop` 同 H01 | `DIVIDE_BY_ZERO`，hooks 2 | **`FAULT_DURING_TEARDOWN`**，hooks 3 | `DIVIDE_BY_ZERO` | ❌ **本单回归（同 H01 根因）** |
| H09 | `h03` `handle_nested`：句柄主柄在作用域出口析构，其字段 `o: Outer` 同 H01 | `DIVIDE_BY_ZERO`，hooks 3 | **`FAULT_DURING_TEARDOWN`**，hooks 4 | `DIVIDE_BY_ZERO` | ❌ **本单回归（同 H01 根因）** |
| H10 | `h03` `gc_release_nested`：`gc` 对象 rc 归零析构，其字段 `o: Outer` 同 H01 | `DIVIDE_BY_ZERO`，hooks 2 | `DIVIDE_BY_ZERO`，hooks 3 | `DIVIDE_BY_ZERO` | ✅（`gcRelease` 路径不经外层 `exit` 的升格判断） |

### 4.2 五维（`T17` 退役后的残余强环结论，`pkg/` 多文件包）

| 编号 | 维度 | 写法 | cyclic | rc_only | rc_only `--strict-gc-cycles` | 基线 |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| H11 | 1 本地 + 2 成员导入 / 类型别名 | `import ringlib.{Ring, Hook}` + `type R = Ring`，自环 | pass | pass，minor 1 | fail，detail 以 `GC_CYCLE_LEAK_DETECTED` 开头 | fail（`T17`） |
| H12 | 3 模块限定 | `gc ringlib.Ring` / `ringlib.Hook`，2 节点环 | pass | pass，minor 1 | fail | fail（`T17`） |
| H13 | 4 块内同名遮蔽 | 外层 `a` 无环，内层块同名 `a` 自环 | pass | pass，minor 1 | fail | fail（`T17`） |
| H14 | 5 `.jni`/`.jn` 配对 | `ringlib.jni` 声明 `make_ring`，`.jn` 实现内建 2 节点环并返回 | pass | pass，minor 1 | fail | fail（`T17`） |
| H15 | 对照 | 环在返回前显式置 `null` | pass | pass，minor 0 | pass | pass |
| H16 | `make_ring` 作入口直接运行（返回值由驱动丢弃） | — | pass | pass，minor 1 | fail | fail（`T17`） |

`--gc-audit=stress` 下 cyclic 结论相同。`jenny run` 退出码：cyclic / rc_only 默认 0，`--strict-gc-cycles` 1。

---

## 5. 逐项核对（交接单“验收线核查要点”）

1. **协议完整：** `endGcDomain`（`jrt.ts`）按 2.1 → 2.2 → 2.3 → 3 → 4 → 5 → 6 → 7 顺序推进，与 `next/03 §12` 一致；第 2.2 步只在 `cyclic` 且本域分配过 `gc` 时执行，`rc_only` 跳过（`K7-D11` 断言守住）；第 3/4/6/7 步首尾比对用户钩子计数（`K7-D10`）。第 3 步保留防御保留句柄表的复合根，第 5 步以 `retainedOnlyHandleRoots` 从同一条 `gcMarkFromRoots` 标记保留闭包（第 0 步核对补充 #1 落实，撤回变异 A2 锁住），没有第二套标记遍历。✅
2. **续点：** 第 2.1 步（H03）、第 5 步拆边中途（`K7-V04`～`V06` 回放 + `exec_tests` A13-R3/R5）、跨阶段二次故障（H04）均符合“不重做、不跳过、正确升格”。**但第 1 步退栈的“二次故障”判定把同一个在途故障误当第二次（H01/H08/H09），见第 6 节。** ❌
3. **向量：** `jrt_tests.ts` `S2.7 形式化域结束向量回放` 读取 16 条全部回放，前置校验 4 个哨兵键，`Sweep_DetachEdge` / `Sweep_TeardownField` 按 `(obj, idx)` 零值直接路由到对应原语，没有二次推断；`gcAlive` 按“对象集减已提交”比对，`gcDead` 只在 `sweepCleanDeadObjs` 检查点与 `finalExpect.gcDead !== null` 时断言，符合 `B3` 日志第 1 条。✅
4. **`T17`：** `git grep "TEMP(T17)" compiler/` 0 命中；`gc_rt.ts` 旧 `endGcDomain` 与 `run.ts` 残余判失败段已删除；台账 `T17` 只在状态列末尾追加“已退役……待独立验收”。五维探针 H11～H16 的三档结论正确。✅
5. **影响面：** `impact_scan` 0；`E16`/`E18`/`E20`/`E23` 计数变化与日志逐项一致，`E23` +4 全部为 `W0308-N1/N12/N15/P3` 由 `T17` 失败转通过。`exec_tests.ts:1453` 改 `runInt` 与 `call()` 辅助开新域属 `Q1` 选 A 范围。✅
6. **新种子 `fuzz`：** 两档无新缺陷（主控实测）。✅

**其他审阅意见（不构成退回理由）：**

- `jenny.ts cmdRun` 新增“拒绝一切未识别的 `--` 开关”，比第 0 步设计卡写的“拒绝 `--rc-only-release*`”范围宽；`E16x` 逐条起进程 0 差异，未见误伤。记为告知项。
- `rc_only` 第 5 步在白集合非空但 Tarjan 没找到环时仍“兜底报 1 条” `GC_CYCLE_LEAK_DETECTED`。按 `next/03 §13.4`，排除保留闭包后残余对象必属环或环的下游，这条分支在合法程序中不可达；保留无妨。
- `HandleEntry.genBumps` / `destroys` 只供 `K7` 观测，不参与任何判定，不构成平行状态表。

---

## 6. 退回返工清单

**R1（本单引入，`local_fix`）：`rt.exit` / `rt.tend` 把同一个在途可恢复故障误判为二次故障，升格 `FAULT_DURING_TEARDOWN`。**

- **复现：** H01 `nested_hook_fault`、H08 `outer_only`、H09 `handle_nested`（`docs/tests/2026-12-01_s2_7_2_domain_end_probes/`）。H08 最小：`fn outer_only() -> i64 { val o: Outer = Outer { id: 2 }; return 1 }`，`Outer.drop` 体内 `val p: Plain = …; val b: Bomb = Bomb { zero: 0 }`，`Bomb.drop` 除零。基线 `fault DIVIDE_BY_ZERO`，待验 `fault FAULT_DURING_TEARDOWN`。
- **根因：** `jrt.ts` `exit`（及 `tend`）在本层第一次可恢复故障、且本层还有剩余局部时，把**域级** `this.gcDomain.teardownFaulting` 置真，续做剩余局部后重抛原故障。该故障沿 JS 调用栈回到外层作用域的 `exit` → `dropValue` 捕获点，外层看到 `teardownFaulting || firstFault !== null` 为真，就把**同一个**故障对象再升格成致命 `FAULT_DURING_TEARDOWN`。本层的“续做剩余局部”状态被写进了域级标志，外层分不清“新故障”和“在途故障”。
- **修法要求：** 只有**新发生**的可恢复故障才升格。两种可选方向，由实施线定：（a）`exit` / `tend` 本层续做只用局部状态，不写域级 `teardownFaulting`，域级故障拆除态只由 `runOneInner` → `unwindForFaultTeardown` / `endGcDomain` 建立；（b）在域级记录在途故障对象，捕获到的故障与之是同一对象时只按“本层首次故障”处理（续做本层剩余局部后重抛），不升格。不论哪种，`D333` 的真二次故障（`s272_d333_double_fault.jn`、`jrt_tests.ts` #133 第 2.1/2.3 步双故障）仍须升格，`jrt_tests.ts:6571` 单次直调 `rt.exit` 基线不变。
- **补锁：** 把 H01 / H08 / H09 三种形态加进 `E20`，断言 `fault` 名为 `DIVIDE_BY_ZERO`，且同一次退栈中剩余局部的钩子续做（H01 中外层局部 `q` 的钩子须运行）；配 1 刀撤回变异（恢复现行误升格写法必红）。
- **台账：** `D333` 状态轨迹在修复后再追加“已修（根本，待独立验收）”的返工记录；本轮不追加“已验收”。

---

## 7. 修法性质独立判定

| 改动 | 实施方自报 | 验收判定 | 依据 / 规则唯一定义处 |
| :--- | :--- | :--- | :--- |
| 域结束第 2.1～7 步状态机与三层续点 | 根本 | **根本** | `next/03 §12`；单点故障落点 `gc_rt.ts recordTeardownFault`；诊断单点发射 `jrt.ts emitTeardownDiag`；保留态由 `HandleEntry.state` 派生（`hasRetainedHandles`），无平行集合 |
| `rc_only` 第 5 步 Tarjan SCC 与 `--strict-gc-cycles` | 根本 | **根本** | `next/03 §13.4`；构图唯一复用 `detachByDesc` 只读回调并校验 rc 不变 |
| `T17` 退役 | 退役 | **退役（代码与台账均清除）** | `git grep "TEMP(T17)"` 0 命中 |
| `Q1` 选 A：每 test 独立句柄表、`?` 出口完整域结束、可恢复 `Fault` 出口第 1 步退栈 | 根本 | **根本** | `next/03 §12 W2-1`、`next/05 §2.2.1` |
| `D333`：`exit` / `tend` 二次故障升格 | 根本 | **方向正确但有缺陷（R1）** | 升格判定把在途故障当成新故障，见第 6 节 |

---

## 7a. 台账与提案

- 台账 `docs/ledger/compiler.md`：`T17` 与 `D333` 的改动都只在状态列 / 状态轨迹末尾追加，总览短状态更新符合卡片式台账规则。✅
- 本轮结论为退回返工，**不追加**“已验收”。
- 本单未点名提案，不动提案状态。
- 本轮没有发现需要新登记的范围外既有缺陷。

---

## 需留意事项（告知）

1. **退回项 R1 是本单引入的故障分级回归**（不是内存 / 类型健全性缺陷）：单次可恢复故障在嵌套析构钩子形态下被误报为致命 `FAULT_DURING_TEARDOWN`，并截断外层退栈；基线结论正确。
2. `jenny run` 现在拒绝一切未识别的 `--` 开关（比第 0 步设计卡写的只拒 `--rc-only-release*` 更宽）；`E16x` 逐条起进程 0 差异，暂未见误伤，后续新增 CLI 开关时要同步 `knownRunFlags` 或解析器的 `consumed`。
3. `Q1` 选 A 的可观察变化与第 0 步一致：可恢复故障出口现在会在第 1 步析构仍在作用域里的句柄与局部（H07：hooks 0 → 1）。
4. `D332`（`gcRelease` 归零级联二次故障）仍待用户裁定，本单未改；H10 显示 `gcRelease` 路径对 H01 形态给出正确的 `DIVIDE_BY_ZERO`。

## 流程摩擦

无
