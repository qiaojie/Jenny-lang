# S2.7-2 同步域结束第 2～7 步、`rc_only` 第 5 步查环与退役 `T17` 返工复核报告

- **任务：** `T-20261201-s2-7-2-domain-end`（批次 `B-20261201-s2-7-2-domain-end`），返工第 1 轮复核
- **验收方：** `claude-acceptance`，2026-12-02
- **验收对象：** `c620c667`（相对 merge-base `cfec213f` 共 31 个文件；返工修复提交 `58670f7b`，相对上轮验收对象 `f9d3b3ce` 改了 `gc_rt.ts`、`jrt.ts`、`exec_tests.ts` 与文档）
- **基线对照副本：** `/tmp/jenny_orch_export_WE7fQ4`（merge-base，只读）
- **首轮报告：** [`2026-12-01_s2_7_2_domain_end_acceptance.md`](./2026-12-01_s2_7_2_domain_end_acceptance.md)
- **结论：** **已验收**

---

## 1. 结论摘要

首轮退回的 R1 已修好。上轮的问题是：一个故障从内层析构钩子一路往外抛时，外层把**同一个**故障当成了“第二次故障”，误报成致命的 `FAULT_DURING_TEARDOWN`。返工后，运行时在域上记下“正在往外抛的那个故障对象”，只有遇到**另一个**新故障时才升格。复核结果：

- 上轮三个复现形态（H01 / H08 / H09）现在都报原故障 `DIVIDE_BY_ZERO`，外层剩余局部的析构也照常续做；
- 本轮新写的 5 个对抗探针确认真正的二次故障仍然升格（H17～H21）；
- 3 刀撤回变异中有 2 刀撤回修复、1 刀撤回升格，都被新增 `E20` 用例抓红；
- 门禁事实全绿，首轮已合格的部分（域结束 2～7 步、`K7` 16/16、`T17` 退役、五维探针）复跑结论不变。

台账 `T17`、`D333` 已追加“已验收（根本）”。

---

## 2. 门禁事实（主控实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 44/44（42 项复用 PREFLIGHT `b936b4e5`；`E16x` 本次实跑 2795 条 × 6 遍差异 0，209.9 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `66 / 27 / 9 / 277 / 125 / 41（+2） / 10`，与首轮相同，返工未新增补丁计数 |
| `impact_scan` | 可比 6877 个文件，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `124262002`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`，复用 PREFLIGHT 判定） |
| 关键分项 | `E18` 133 passed；`E20` **154** passed（+1：返工新增嵌套故障锁）；`E23` 接受且干净 548 / 健全性 0/0 / 审计 0；`E24` 0/0、审计 0 |

**实施方数字核对：** 返工日志 §2.3 报的 `E18` 133、`E20` 154、`E23` 548、`K +2`、`TEMP(T17)` 0 命中，与事实块一致；`regress` 墙钟 187.3s 是实施方自测，本报告未复测。

---

## 3. 返工修复审阅

- **改了什么：** `gc_rt.ts` `JnGcHeapDomain` 新增 `inFlightTeardownFault`（正在往外抛的那个首个可恢复故障对象）；`jrt.ts` 新增唯一判定入口 `isSecondRecoverableTeardownFault` 与唯一登记入口 `markInFlightTeardownFault`，`exit`、`tend`、`rec` 清扫分支、`unwindForFaultTeardown`、`endGcDomain` 都改走这两个入口。判定规则：本层已记首故障且新错误不是它，或域已处于故障拆除态且新错误不是在途故障对象，才升格。`gcRelease` 改为进入时保存、退出时恢复外层的 `teardownFaulting` 与在途故障（原来是退出时一律清成 `false`）。
- **修法性质：** **根本**。判定集中在一个函数，按故障对象同一性区分，不是按调用形状特判；没有新增平行表（`inFlightTeardownFault` 与 `teardownFaulting` 同生同灭，在 `createGcDomain`、`closeGcDomain`、`sweepResetFlags`、第 7 步同步复位）。
- **与 `D332` 的关系：** `gcRelease` 的改动只影响“域已在故障拆除中、级联里又冒出新故障”时在哪一层升格，没有改 `D332` 讨论的“级联内二次故障后是否继续排空”。

---

## 4. 留出探针复跑与追加（两侧各用自己树的检查器与 `jrt`）

探针与跑法见 [`2026-12-01_s2_7_2_domain_end_probes/`](./2026-12-01_s2_7_2_domain_end_probes/README.md)。`hooks` = 用户析构钩子运行次数。

### 4.1 首轮探针复跑

| 编号 | 探针 | 基线 | 首轮 `f9d3b3ce` | 复核 `c620c667` | 判定 |
| :-: | :--- | :--- | :--- | :--- | :-: |
| H01 | `nested_hook_fault` | `DIVIDE_BY_ZERO` hooks 2 | `FAULT_DURING_TEARDOWN` hooks 3 | `DIVIDE_BY_ZERO` hooks 4 | ✅ 已修 |
| H02 | `single_level_fault` | `DIVIDE_BY_ZERO` hooks 1 | `DIVIDE_BY_ZERO` hooks 2 | `DIVIDE_BY_ZERO` hooks 2 | ✅ |
| H08 | `outer_only` | `DIVIDE_BY_ZERO` hooks 2 | `FAULT_DURING_TEARDOWN` hooks 3 | `DIVIDE_BY_ZERO` hooks 3 | ✅ 已修 |
| H09 | `handle_nested` | `DIVIDE_BY_ZERO` hooks 3 | `FAULT_DURING_TEARDOWN` hooks 4 | `DIVIDE_BY_ZERO` hooks 4 | ✅ 已修 |
| H10 | `gc_release_nested` | `DIVIDE_BY_ZERO` hooks 2 | `DIVIDE_BY_ZERO` hooks 3 | `DIVIDE_BY_ZERO` hooks 3 | ✅ |
| H03～H07 | `h02_phases.jn`（cyclic / rc_only） | — | 见首轮报告 | 与首轮完全相同（H04 跨阶段二次故障仍 `FAULT_DURING_TEARDOWN`，rc_only 的 `GC_CYCLE_LEAK_DETECTED` 仍在清扫前） | ✅ |

### 4.2 复核轮追加（对抗修复本身：真二次故障必须仍然升格）

| 编号 | 探针（`h04_rework.jn` / `h05_gc_cascade.jn`） | 基线 | 复核 | 规范期望 | 判定 |
| :-: | :--- | :--- | :--- | :--- | :-: |
| H17 | `unwind_new_fault_in_nested_hook`：函数体越界（故障 1），退栈析构 `Outer` 时其钩子里的 `Bomb` 除零（故障 2） | `INDEX_OUT_OF_BOUNDS` hooks 0（基线不退栈） | `FAULT_DURING_TEARDOWN` hooks 2 | 二次故障升格 | ✅ |
| H18 | `nested_two_faults_same_layer`：一个析构钩子内同层两个 `Bomb` | `DIVIDE_BY_ZERO` hooks 2 | `FAULT_DURING_TEARDOWN` hooks 3 | 二次故障升格 | ✅ |
| H19 | `temp_single_fault`：语句临时值 `Outer { … }.id` 析构时单次故障（`tend` 路径） | `DIVIDE_BY_ZERO` hooks 2 | `DIVIDE_BY_ZERO` hooks 3 | 单次故障不升格、续做 | ✅ |
| H20 | `gc_cascade_new_fault_on_unwind`：越界后退栈释放 `gc` 对象，级联析构中新故障 | `INDEX_OUT_OF_BOUNDS`，存活 1 | `FAULT_DURING_TEARDOWN`，存活 0 | 二次故障升格 | ✅ |
| H21 | `sweep_between_faults`：钩子内同层 `Bomb`、`new gc` 触发后备收集（阈值 1）、再一个 `Bomb` | `DIVIDE_BY_ZERO` hooks 2 | `FAULT_DURING_TEARDOWN` hooks 4，存活 2（致命终止不宣称全量清理） | 两次故障之间夹一次完整收集（会复位域级标志），仍须认出第二次 | ✅ |
| H22 | `gc_direct_bomb_on_unwind`：越界后退栈释放 `gc` 对象，其字段 `Bomb` 直接除零 | `INDEX_OUT_OF_BOUNDS` | `FAULT_DURING_TEARDOWN` | 二次故障升格 | ✅ |
| H23 | `gc_direct_bomb_normal`：正常出口释放同一 `gc` 对象（单次故障） | `DIVIDE_BY_ZERO` hooks 2 | `DIVIDE_BY_ZERO` hooks 3 | 单次故障不升格 | ✅ |

H21 说明：两次故障之间的后备收集结束时会把域级 `teardownFaulting` / 在途故障清空（`cursor.faultCount` 仍为 0 时），这时靠 `exit` 本层的局部首故障记录仍能认出第二次故障，结论正确。

### 4.3 五维探针（H11～H16）

`pkg/` 多文件包（导入、类型别名、模块限定、块内遮蔽、`.jni`/`.jn` 配对工厂）在复核提交上复跑，结论与首轮完全一致：cyclic（默认档与 `--gc-audit=stress`）6/6 `pass`、退出码 0；rc_only 6/6 `pass`，5 个环用例各 `minor` 1、`broken_by_null` 零诊断、退出码 0；rc_only `--strict-gc-cycles` 5 个环用例 `fail`、`broken_by_null` `pass`、退出码 1。

---

## 5. 撤回变异（`/tmp` 临时副本，每刀只改一处，测完还原并删除）

| 编号 | 撤回内容 | 运行 | 结果 |
| :-: | :--- | :--- | :--- |
| MR1 | `isSecondRecoverableTeardownFault` 恢复首轮写法（只看布尔 `teardownFaulting` 或本层首故障） | `E20` | ❌ 退出码 1：`nested_hook_fault 故障名不符：期望 DIVIDE_BY_ZERO，实得 FAULT_DURING_TEARDOWN` |
| MR2 | `markInFlightTeardownFault` 不登记在途故障对象 | `E20` | ❌ 退出码 1：同上（`nested_hook_fault` 被误升格） |
| MR3 | `isSecondRecoverableTeardownFault` 恒返回 `false`（不再升格） | `E20` | ❌ 退出码 1：`nested_double_fault 故障名不符：期望 FAULT_DURING_TEARDOWN，实得 DIVIDE_BY_ZERO` |
| MR4 | `gcRelease` 首故障判定撤回为只看 `firstFault === null` | `E20` + `E18` + H20/H22 | ⚪ 全绿（退出码 0）；H20/H22 结论仍为 `FAULT_DURING_TEARDOWN`，只是升格发生在外层 `exit` 而不是 `gcRelease`。该改动没有可观察的故障名差异，属防御性收紧，记为告知项 |

MR1～MR3 精准变红，修复的两个方向（不误升格、仍升格真二次故障）都有测试锁住。

---

## 6. 修法性质独立判定（全单汇总）

| 改动 | 判定 | 依据 |
| :--- | :--- | :--- |
| 域结束第 2.1～7 步状态机与三层续点 | **根本** | `next/03 §12`；首轮已核 |
| `rc_only` 第 5 步 Tarjan SCC 与 `--strict-gc-cycles` | **根本** | `next/03 §13.4`；首轮已核 |
| `Q1` 选 A：每 test 独立句柄表、`?` 出口完整域结束、可恢复 `Fault` 出口第 1 步退栈 | **根本** | `next/03 §12 W2-1`、`next/05 §2.2.1` |
| `D333`：退栈二次故障升格（含返工 R1） | **根本** | 唯一判定入口 `isSecondRecoverableTeardownFault`，按在途故障对象同一性区分 |
| `T17` 退役 | **已退役** | `TEMP(T17)` 0 命中，残余判失败逻辑已删 |

本单没有新增临时措施（`TEMP(` 无新增，`patch_census` 只有 `K +2` 两处值标签收窄）。

---

## 7. 台账与提案收尾

- `docs/ledger/compiler.md`：
  - `D333` 总览状态更新为“已验收”，状态轨迹末尾追加 `→ **已验收（根本，报告 2026-12-01_s2_7_2_domain_end_acceptance_rework.md）**`；
  - `T17` 临时措施表状态列末尾追加 `→ **已验收（根本，报告 2026-12-01_s2_7_2_domain_end_acceptance_rework.md）**`（确认退役）。
- 既有台账内容核对：返工只在 `D333` 状态轨迹末尾追加了一条返工记录，没有改写既有内容。✅
- 本单未点名提案，不动提案状态。
- 本轮没有发现需要新登记的范围外缺陷。

---

## 需留意事项（告知）

1. `gcRelease` 的返工改动（进入时保存、退出时恢复外层故障拆除态，级联内遇到“非在途”的新故障时直接升格）没有单独测试锁住：撤回它后全部回归仍绿，H20/H22 的故障名也不变，只是升格发生的层次不同。属于防御性收紧，不影响结论；以后处理 `D332`（`gcRelease` 级联二次故障是否继续排空，待用户裁定）时可一并补锁。
2. 首轮告知项仍然有效：`jenny run` 现在拒绝一切未识别的 `--` 开关；`Q1` 选 A 后可恢复故障出口会在第 1 步析构仍在作用域里的句柄与局部。
3. 致命故障路径（H21）结束时 `gc` 对象可能仍有存活（本例 2 个），这是规范允许的“不宣称全量清理”，不是泄漏判定错误。

## 流程摩擦

无
