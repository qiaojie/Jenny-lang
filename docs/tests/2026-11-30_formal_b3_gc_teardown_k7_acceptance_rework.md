# T-20261201-formal-b3-gc-teardown-k7 返工复核报告（B3：`GcTeardownK7.tla`）

- **验收线：** claude-acceptance，2026-12-01（返工复核，第 1 轮返工）
- **验收对象：** `544f2f8b`（返工实现提交 `b0b9021c`，日志提交 `06cd8c9b`、`fb23cc11`；merge-base `edd5ebba`）
- **上轮报告：** [`2026-11-30_formal_b3_gc_teardown_k7_acceptance.md`](./2026-11-30_formal_b3_gc_teardown_k7_acceptance.md)（退回返工，5 条返工项）
- **结论：** **已验收**（附告知项）

## 1. 门禁事实（主控实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 43/43 通过（42 项复用 PREFLIGHT `a4477bc5` 的结果，E16x 本次实跑，2795 条 × 6 遍，差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（未改 `compiler/`） |
| `impact_scan` | 可比文件 6777 个，预测外变化 0 处 |
| 新种子 `fuzz` | 未跑（未改 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check --mode tla`（X6） | 复用 PREFLIGHT 同提交 `a4477bc5` 的结果：✅ |

## 2. 实施方数字复核

在 `/tmp` 下复制 `formal/tla/`，用 JVM 后端（`-workers 1 -Xmx1g`）独立重跑：

| 实施方报数 | 验收线实测 | 结论 |
| :--- | :--- | :-: |
| 基准（含 `PROPERTY`）：生成 36,012 / 去重 21,450 / 深度 57，0 违例 | 生成 36,012 / 去重 21,450 / 深度 57，`No error has been found` | ✅ |
| `K7-M8` 击中 `Inv_WhiteRcUntouched`，15 步（16 态） | 击中 `Inv_WhiteRcUntouched`，反例 16 个状态 | ✅ |
| `K7-M9` 击中 `Inv_DrainedSafe`，10 步（11 态） | 击中 `Inv_DrainedSafe`，反例 11 个状态 | ✅ |
| 向量 16 条 / 683,477 字节，`gc_rc_guard_traces.json` 不变 | `wc -c` 683,477；B1 向量、`GcRcGuard*.tla`、`export_traces.ts`、`tools/`、`compiler/`、`library/` 相对 merge-base 零改动 | ✅ |
| 导出脚本严格 `tsc` 0 错误 | 退出码 0 | ✅ |

状态数从 24,722 降到 21,450，是因为返工第 5 项收紧了临时 guard 的生命期（见 §3 第 5 行）。验收线把这条约束撤掉，状态数回到 24,722，与上轮一致。

## 3. 返工项逐条核对

| # | 上轮返工项 | 返工落点 | 核对 |
| :-: | :--- | :--- | :-: |
| 1 | 锁住 next/03 §6.4 第 4 条第 2 项“指向 W 中对象只清槽、不维护计数” | 新变量 `whiteRcSnap` 在冻结 W 时记录 `rc` 快照，`Sweep_ResetFlags` 时清零；新不变量 `Inv_WhiteRcUntouched` 有两条子句：① 未提交对象 `rc > 0`；② W 中未提交对象的 `rc` 等于快照。变异锚点 `DETACH_ONLY_DEC_LIVE`，登记为 `K7-M8` | ✅ 变异变红；另做 NM6 证明子句 ② 不空转（见 §4） |
| 2 | `Inv_DrainedSafe` 要真正断言“只得 `Invalid`” | 加了 `handleOpLog ∈ {"NONE", "Invalid"}`；变异锚点 `DRAINED_PROBE_RESULT`，登记为 `K7-M9` | ✅ 变异变红；NM4（2.1 步查已处理项返回 `OK`）也变红 |
| 3 | 定义 `gcAlive` 口径 | 向量 `diagnosticSemantics.gcAliveScope` 与 README §4.2 写明 `gcAlive = gcObjs − gcCommitted`，即尚未逐对象提交，不对应 DEAD 位 | ✅ 第 0 步要避免的 DEAD 时机二选一不会再被逼出来 |
| 4 | 补哨兵步映射 | 向量新增顶层 `sentinelStepSemantics`，README §4.4 与日志 §0.7.3 加了 4 类哨兵（结束拆边遍、跳过非 W 对象拆边、结束 teardown 遍、跳过非 W 对象 teardown）及对应 jrt 原语 | ✅ |
| 5 | 同步文档，顺手收紧临时 guard | README §4.3 杀伤表、§5 `K7-D6` / `K7-D7`，日志 §2、§3.2 都已更新。`S2_1_CommitItem` 新增 `h = 1 ⇒ hSlot[3].borrow = 0`，`h1` 钩子里取的临时 guard 必须在 `h1` 提交前归还，对应 next/05 §5.3 | ✅ K7-V14 的轨迹随之变成先 `GuardRelease(3)` 再 `CommitItem(1)`，向量里只有这一条的步骤变了 |

**向量差异：** 与上轮 `4dd11ce7` 相比，16 条里只有 K7-V14 的步骤顺序变了（理由见上表第 5 行）。顶层新增 `gcAliveScope` 与 `sentinelStepSemantics`，其余 15 条逐字段不变。

**留档：** 上轮验收报告逐字未改。交接单只在末尾追加了“完成情况汇总（返工）”，前文未动。

## 4. 撤回变异（复核轮独立构造）

| 编号 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| NM2 | 2.1 步 `h2` 释放 `gc` 边时 `rc -= 2` | ✅ 8 个状态，`Inv_NoDoubleRelease` |
| NM4 | 2.1 步探针查已处理项时返回 `OK` | ✅ 7 个状态，`Inv_DrainedSafe` |
| NM6 | 指向 W 中对象时，只在目标 `rc > 1` 才减（不会减到 0，子句 ① 抓不到） | ✅ 23 个状态，`Inv_WhiteRcUntouched`，由子句 ② 快照比对击中 |
| NM3 | 撤掉 `S2_1_CommitItem` 新加的临时 guard 约束 | 0 违例，回到 24,722 态。这是合法性收紧，不是安全不变量，存活属预期（见告知 1） |

## 5. 修法性质

| 返工项 | 判定 | 依据 |
| :--- | :--- | :--- |
| `Inv_WhiteRcUntouched` 加 `whiteRcSnap` | **根本** | 直接表达 next/03 §6.4 第 4 条（W 内不维护计数、计数归零即缺陷），快照只用于断言、不影响转移 |
| `Inv_DrainedSafe` 强化 | **根本** | 直接表达 next/05 §2.2.1 第 5、6 条 |
| `DETACH_ONLY_DEC_LIVE`、`DRAINED_PROBE_RESULT` 锚点 | **根本** | 与已有 8 个锚点同一套声明式变异机制，各出现 1 次 |
| `gcAliveScope`、`sentinelStepSemantics` | **根本**（文档契约） | 由导出脚本生成，没有手改向量 |
| 临时 guard 生命期约束 | **根本** | 对应 next/05 §5.3 的树形局部规则 |

没有新增 `TEMP(`。不涉及台账与提案（交接单没有点名台账条目，落地提案为“无”）。

## 需留意事项（告知）

1. **guard 生命期约束未入不变量：** 临时 guard 生命期是在动作守卫里收紧的，没有对应的安全不变量，NM3 撤回后仍是 0 违例。它只决定“合法拓扑会不会走到防御保留”，不影响任何安全性质。
2. **导出脚本写死拓扑（上轮告知 2，仍开放）：** `computeLiveEdgeReleaseCounts` 仍只看 `g3.e2 → g1`，改小世界拓扑时须同步修改。
3. **S2.7 回放要自补的探针（上轮告知 3、4，仍开放）：** A13-R9“拆边一半不可观察”只在模型里锁，第 4 步封闭后与第 6 步期间的 `get` 探针也没有覆盖，S2.7 回放需要自己补。
4. 本单未改台账、提案与 `compiler/`，未发现基线既有缺陷，没有新登记条目。

## 流程摩擦

无（上轮已报的钩子实测换分支一事不重复上报）。
