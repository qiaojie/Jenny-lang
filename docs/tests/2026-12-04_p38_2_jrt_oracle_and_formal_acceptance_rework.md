# 返工复核报告：`T-20261204-p38-2-jrt-oracle-and-formal`（`P-38` 第 2 步收官 `P38-2`）

- **验收线：** `claude-acceptance`（返工复核，第 1 轮返工后）
- **日期：** 2026-12-04
- **验收对象提交：** `55b1eb00`（返工代码提交 `56bfbb4e`、日志提交 `7e7a5525`；相对 merge-base `9fc3d58f` 改动 115 个文件；相对上轮验收提交 `e64da1ea` 增量 38 个文件）
- **基线对照副本：** `/tmp/jenny_orch_export_jeWbdp`（merge-base，只读）
- **首轮报告：** [`2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md`](./2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md)
- **留出探针：** [`2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/)；本轮新增的格子放在同目录 `rework/` 下，并接入 `run.sh` 默认目标
- **结论：** **已验收**

## 一句话结论

首轮退回的 12 个误报全部清零；本轮另写的 15 个同类合法变体全部 `pass`、值正确；8 个“返回值或绑定携带重借”的绕检反例仍全部报 `EXCLUSIVE_VIOLATION`，说明提前释放没有放过真违例。上轮的漏测（只读降级标签禁写分支）已补上直接单测，撤回即变红。门禁全绿，本单健全性缺陷 0。

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 46/46（42 项复用 PREFLIGHT `d9382b7a`，`E16x` 本次实跑：3105 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `78 / 27 / 9 / 264 / 128 / 45（+3） / 11` |
| `impact_scan` | 可比文件 7968 个，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `180747013`，退出码 0，健全性缺陷 0 / 0，审计缺陷 0，R5b 0 |
| `formal_check` | 复用 PREFLIGHT `d9382b7a`：X1–X5 全部 ✅ |
| `E18` / `E20` / `E42` / `E46` | 143 passed / 191 passed / `predicate 133/133, matrix 238/238 (formal_lags=0)` / 21 passed |
| `E23` | 健全性缺陷 0/0；拒绝且违例 362→361、非内存规则拒绝 1094→1095 |

**核对实施方数字：** 返工日志 §5 写的 `jrt_tests` 143、`exec_tests` 191、`regress` 46/46、`--catalog` 314/314、`E24` 0/0、`E46` 21/21 与事实块一致。`E23` 少了 1 条“拒绝且违例”、多了 1 条“非内存规则拒绝”，日志 §5 第 6 条解释为：一个被非内存规则拒绝的语料单元，首轮因临时视图寿命过长误报 `EXCLUSIVE_VIOLATION`，这次不再误报，回到正常归类。这个解释与本单修复方向一致，健全性缺陷仍是 0/0。

---

## 2. 首轮返工清单逐项核对

| 返工项 | 核对结果 |
| :--- | :--- |
| ① 临时值上的标签寿命对齐检查器的借用区间 | ✅ 首轮 `fp/F01`–`F10`、`ok/K02`、`ok/K04` 本轮全部 `pass`，值正确（`run.sh` 实测） |
| ② 锁死回归 | ✅ `exec_tests.ts` 新增 3 组测试（F01–F10 + K02；K04 及 `match` / `if is` / `guard` / `.len()` / 操作数与赋值变体；B02 与返回重借保活绕检）；撤回变异 W1、W3 均由这些测试抓到（见 §4） |
| ③ 为 `jrt.ts:1934` 补直接单测 | ✅ `jrt_tests.ts` #143 经 `indexSet` 与 `lwrite` 两条路径断言 `经只读降级标签` 故障；撤回变异 W2 变红 |
| ④ 跑探针与回归 | ✅ 首轮探针 51/51 OK；全量回归见 §1 |

---

## 3. 本轮新增留出探针（`rework/`）

### 3.1 合法变体（期望：check 零诊断，`run` 结果 `pass`；本单与基线各跑一遍）

全部写成“同一表达式或条件里先把独占视图作为临时值借出，再访问宿主”，覆盖首轮清单没有点名的语法位置：

| 编号 | 写法 | 本单 | 基线 |
| :--- | :--- | :--- | :--- |
| R01 | 元组字面量 `(first(v.as_mut_slice()), v[0])` | ✅ | ✅ |
| R02 | 结构体构造 `P { a: first(v.as_mut_slice()), b: v[0] }` | ✅ | ✅ |
| R03 | 数组字面量 `[first(v.as_mut_slice()), v[0]]` | ✅ | ✅ |
| R04 | `if first(v.as_mut_slice()) > 0 && v.len() > 0 { v.push(1) }` | ✅ | ✅ |
| R05 | `opt_first(v.as_mut_slice()) ?? v[0]` | ✅ | ✅ |
| R06 | if 表达式 `if first(v.as_mut_slice()) > 0 { v[0] } else { 0 }` | ✅ | ✅ |
| R07 | `for i in 0..first(v.as_mut_slice()) { v.push(i) }` | ✅ | ✅ |
| R08 | 一元 `-first(v.as_mut_slice()) + v[0]` | ✅ | ✅ |
| R09 | 接收者 `v.as_mut_slice().len() + v.len()` | ✅ | ✅ |
| R10 | 只读形参降级 `rlen(v.as_mut_slice()) + v.len()` | ✅ | ✅ |
| R11 | `match first(v.as_mut_slice()) { 5 -> { v.push(1) } … }` | ✅ | ✅ |
| R12 | 闭包值调用 `cb(v.as_mut_slice()) + v[0]` | ✅ | ✅ |
| R13 | `if first(v.as_mut_slice()) == v[0] { return v[0] }` | ✅ | ✅ |
| R14 | `if opt_first(v.as_mut_slice()) is some(k) { v.push(k) }`，以及 `if … is` 作值表达式再读 `v[1]` | ✅ | ✅ |
| R15 | 嵌套实参 `rlen(v.as_mut_slice().slice_mut(0, 1)) * 100 + first(v.as_mut_slice()) * 10 + v[0]` | ✅ | ✅ |

每个探针都用 `assert` 断言了能区分对错的计算值（例如 R14 断言 112，R15 断言 155）。

### 3.2 绕检反例（`--unchecked`，期望 `EXCLUSIVE_VIOLATION`）：提前释放不得放过携带重借的值

`rework/byp/C01_carried_reborrow.jn` 共 8 个函数，本单 **8/8 报 `EXCLUSIVE_VIOLATION`**（检查器对同一文件报 3 个 `E0106`、4 个 `E0202`）：

- `keep(v.as_mut_slice())` 的返回值存活期间宿主 `push`；
- `val r: []i64 = v.as_mut_slice()` 存活期间宿主 `push`；
- `v.as_mut_slice().split_at_mut(1)` 解构出的两半存活期间宿主 `push`；
- `v.as_mut_slice().slice_mut(0, 1)` 存活期间读宿主；
- `keepd(mut c)` 返回的 `mut dyn` 存活期间读宿主；
- 同一表达式里 `keep(m)[0] + first(keep(m)) + v[0]`；
- 元组 `(keep(v.as_mut_slice()), v[0])`；
- `keep(m)` 存活期间在 `if first(m) > 0` 条件里重借父 `m`。

### 3.3 汇总

`run.sh` 默认目标（首轮 `ok/` `fp/` `byp/` 加本轮 `rework/`）在本单树上 **89/89 OK**，退出码 0；`rework/ok` 在基线副本上 30/30 OK。

---

## 4. 撤回变异（`/tmp/p38rm` 导出副本，每刀只改一处，测完已删除）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| W1 | `jrt.ts` `releaseTempExclFrom` 直接返回（关闭按水位释放临时标签） | 变红：`exec_tests` `F01_once_e_plus_e_bump 应 pass，实得 fault: EXCLUSIVE_VIOLATION`；探针 F01、F09、F07 全部回到误报 |
| W2 | `jrt.ts:1934` 只读降级标签禁写分支改为恒假（上轮 V1 漏测点） | 变红：`jrt_tests` `Missing expected exception: V1：经只读降级标签 indexSet 必须命中 jrt.ts:1934`；`exec_tests` `b_ro_view_write 应报 fault，实得 pass` |
| W3 | `jrt.ts` `evalOperand` 恒返回原位置（不在左操作数处即时取值） | 变红：`jrt_tests` 断言失败；`exec_tests` `F06_keep_m_idx_plus_m_idx 应 pass，实得 fault`；探针 F07 回到误报 |
| W4 | `gen.ts:4069` 删除 `if` 条件求值后的 `emitReleaseExclFrom` | 仍全绿：`jrt_tests` 143、`exec_tests` 191、F01/F09/F07 均 `pass`。我另写了 3 种条件（`v.as_mut_slice().len() > 0`、临时结构体字段 `mk(v.as_mut_slice()).b`、`if` 表达式 `v.as_mut_slice()[0] > 0`），撤回后也都 `pass`——条件里的调用、方法、下标和二元运算各自已在自己的边界释放，这一处是兜底层，找不到只靠它的写法，所以不判漏测 |

---

## 5. 修法性质独立判定

| 项 | 判定 | 说明 |
| :--- | :--- | :--- |
| 临时标签寿命对齐（`rt.tmark()` 水位 + `releaseTempExclFrom` / `releaseTempExclCells` + `evalOperand`） | **根本** | 唯一机制在 `jrt.ts`：按运行期 `temps` 水位，在借用区间终点只释放 `ExclTagNode`，不析构拥有型载体（容器仍归语句末 `tend`）。返回值或模式绑定携带的子标签靠既有 `releaseExclTag` 重挂父节点保活（§3.2 的 8 个绕检反例证实）。`gen.ts` 的接入点是逐类表达式发射位置（调用包装、二元/一元运算、下标、类型转换、`dynOf`、`gv`、条件、`match`、赋值），按表达式种类接入，不是按探针形状特判；本轮 15 种未点名的语法位置零误报，旁证没有漏接 |
| `copy()` 处理 `exclOwned` 的 `Loc`（派生独立子标签） | 根本 | 维持标签“单一持有者”不变量 |
| `jrt_tests` #143、`exec_tests` 新增 3 组 | 锁测有效 | W1–W3 撤回即变红 |

实施方自评“全部根本解决，零临时补丁”，与我的判定一致；没有新增 `TEMP(` 标注。

---

## 6. 台账、提案与规划收尾

- **`FM2`**（`docs/ledger/formal.md`，交接单点名）：总览状态改为“已验收”，状态轨迹末尾追加“→ **已验收（根本，报告 `2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md`）**”。
- **`D378`、`G-54`**：本单第 0 步新登记的开放项（诊断文案、规范内部不一致），不属于本单关闭范围，保持开放。
- **`P-38`**：提案卷首最新状态行与 `proposal/README.md` 该行状态栏末尾追加“→ **已验收（报告 `2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md`）**”。
- **`docs/plan/todo.md` §4.2 `Phase 1.1-G4a` 复选框**：交接单要求验收通过时勾选，但 `docs/plan/` 不在验收线可写范围内，本轮没有改，留给合入后或波次出口处理（见“流程摩擦”）。

---

## 需留意事项（告知）

1. **已登记的基线缺陷 `D373` 再次命中（不计入本单）**：本轮写探针时，`while opt_first(v.as_slice()) is some(k) { … }`（甚至不含切片的 `while g(n) is some(k) { n = k + 1 }`）检查器零诊断，但 `jrt` 报 `[UAF] 位置 <临时> 的存储已释放`。本单与基线副本都复现，和 `docs/ledger/compiler.md` 已开放的 `D373`（`while` 条件模式匹配提前 `tend` 临时宿主）是同一缺陷，与本单根因无关。只在这里引用，没有重复登记；探针 R14 因此改用 `if … is`。
2. **`if` 条件处的释放是兜底层**：撤回变异 W4 删掉后，所有测试和探针仍然通过；条件内部的调用、运算、下标已各自释放。以后若有人以“冗余”为由删掉它，不会有测试变红，需要知道这一点。
3. **`todo.md` `Phase 1.1-G4a` 复选框未勾**：验收线没有 `docs/plan/` 写权限，需要合入后或在波次出口补勾。
4. **门禁覆盖面**：`E23`、`E24` 和 `fuzz` 在首轮都没有抓到这类误报；本轮的锁测来自 `exec_tests` 的定点用例和本报告的探针目录，差分生成器本身仍不产出这类组合。

## 流程摩擦

1. 交接单“验收线核查要点”要求验收通过时勾选 `docs/plan/todo.md` §4.2 `Phase 1.1-G4a`，但编排模式下验收线的可写范围不含 `docs/plan/`（pre-commit 钩子会拒收）。本轮没有改，在报告与回执里注明，留给合入后或波次出口处理。
