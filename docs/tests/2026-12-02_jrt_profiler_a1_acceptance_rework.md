# T-20261201-jrt-profiler-a1 返工复核报告（`JrtProfiler` 切片 A1）

- **验收线**：claude-acceptance（返工复核，编排批次 `B-20261201-jrt-profiler-a1`）
- **验收对象**：`0d9b2b10`（验收前合并基准 `develop` `41148229` 的合并提交；相对 merge-base `41148229` 改动 21 个文件）；返工补测提交 `f20ea9ae`
- **上一轮报告**：[`2026-12-02_jrt_profiler_a1_acceptance.md`](./2026-12-02_jrt_profiler_a1_acceptance.md)（退回返工，`test_gap`：撤回变异 A2 / A5 下 `E45` 仍全绿）
- **留出探针**：[`2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts)（沿用首轮 13 格，本轮未新增格）
- **结论**：**已验收**（修法性质：根本；返工只补常驻断言，实现代码未改）

---

## 1. 门禁实测（主控事实块，在合并后提交 `0d9b2b10` 的导出副本上实测，验收线直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ `45 / 45` 通过；`E16x` 2875 条 × 6 遍差异 0（367.2 秒）；`E37` src 16 项 / runtime 0 项一致；`E43` 25 个文件 0 违规（自检 30/30）；`E45` `profiler_tests` **14 / 14** |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 67 / F 27 / T 9 / R 277 / W 125 / K 41 / G 10`（与首轮相同；返工未改编译器源码） |
| `impact_scan` | ✅ 可比文件 7229 个，预测清单外变化 0 处 |
| 新种子 `fuzz` | ✅ 种子 `339000002`：退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径） |
| `probes_script` | 无 |

**增量范围核对**：主控 diff 实测，相对上一轮验收提交 `73d37612`，本单编译器源码与 `library/` 零改动；`compiler/` 下只改了 `compiler/tests/runtime/profiler_tests.ts`（+84 / −1，验收线逐行审阅）。其余是任务日志、交接单、`regression_catalog.md` `E45` 行、编排器 `plan.md` / `runs` / `issues` 与上一轮验收产出。

**实施方数字核对（铁律 7）**：任务日志 §8 报的 `E45 14/14`、`regress 45/45`、`--catalog 309/309`，与事实块一致；§8.1 报的 A2 `actual: 2`、A5 `actual: 5`，与验收线本轮独立重做的结果完全一致（见 §3）。

---

## 2. 返工内容审阅（`profiler_tests.ts`）

| 返工清单条目 | 落实情况 | 判定 |
| :--- | :--- | :--- |
| 1. `heap Vec<i64>.clone()` 精确断言 | 新增 4d：经泛型 `clone_any<T: Clone>` 调 `x.clone()`，触发 `call()` 的 `isBox` 分支再落到内建 `valClone`；精确断言 `explicitClones === 1`、`heapBoxes === 2`、`vecInstances === 2`，外加五分量求和恒等 | ✅ 正例经 `compileChecked` 内置 `jenny check` 零诊断前置校验 |
| 2. 嵌套聚合复制精确断言 | 4b 的 `>= 1 && >= 2` 改为 `aggCopyInstances === 2`、`aggCopyFields === 4`；新增 4e：`Outer { left: Inner, right: Inner, tag }` 只构造 vs 构造后再 `val o2 = o1` 两条对照，断言绝对值（2/4 → 3/11）与精确增量（实例 +1、子槽 +7） | ✅ 用对照组求增量，把构造阶段 `rt.take` 引起的 `Inner` 复制剥离出去，锁住的正是“外层计 1 次实例、子槽计全部层级”的现行口径 |
| 3. 日志补记变红输出 | 任务日志 §8.1 已补 | ✅ |

测试只读 `TestOutcome.profile` 的公开字段，没有加新的测试专用开关，也没有改动实现；不涉及 `TEMP(`，不涉及台账。

---

## 3. 撤回变异（`/tmp` 导出副本，测完已删除）

| 编号 | 撤回 / 注入内容 | 运行 | 本轮结果 |
| :-: | :--- | :--- | :--- |
| 对照 | 不改 | `node tests/runtime/profiler_tests.ts` | 14 / 14 通过 |
| **A2** | `builtin()` 内建 `valClone` 分支的 `if (!internalClone) this.noteExplicitClone();` 改为无条件调用 | 同上 | ✅ **变红**：`heap Vec<i64>.clone() 仅计 1 次 explicitClones，不双计内建 valClone`（`actual: 2`）——首轮此刀全绿 |
| **A5** | `copy()` 去掉 `depth === 0`，嵌套聚合每层都计 `aggCopyInstances` | 同上 | ✅ **变红**：`嵌套结构体外层按值复制 1 次后总计 aggCopyInstances === 3`（`actual: 5`）——首轮此刀全绿 |
| A5b（新增） | `copy()` 的 `rec` 分支只在 `depth === 0` 时计 `aggCopyFields`（漏计子层） | 同上 | ✅ 变红：`总子槽 4 + (3 + 2 + 2) = 11`（`actual: 7`） |
| A4（回归确认） | `Vec.push` 惩罚改回 `this.tick(oldLen)` | 同上 | ✅ 仍变红 |
| A6（回归确认） | `call()` 用户方法分支去掉 `!internalClone` | 同上 | ✅ 仍变红：`heap T.clone() 仅计 1 次 explicitClones… actual: 2` |

首轮已确认变红的 A1 / A1b / A1c / A1d（`E37` / `E43` 守卫）与 A3 涉及的实现、守卫与断言本轮都没有改动，不重做。

---

## 4. 留出探针复跑

在待验树上运行 `JENNY_PROBE_BASE=/tmp/jenny_orch_export_pyUeqK node docs/design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts`：**13 / 13 通过**。其中 H11（不带 `--profile` 的 CLI 与基线逐字符一致）这次对照的是新 merge-base（`41148229`）的基线副本；H13 在全部 2875 个语料单元 × 4 驱动变体共 19028 条结果上，关态与开态差异 0（唯一的 `STACK_OVERFLOW` 单元步数浮动，首轮已经用基线副本确认与本单无关）。

---

## 5. 修法性质（沿用首轮独立判定，本轮无变化）

| 改动 | 判定 |
| :--- | :--- |
| `JrtProfiler` 旁路账本、`Vec` 几何容量模型、64 位 ABI 字节分解、L1–L4 局部性窗口 | **根本** |
| `tickBudgetOnly` 单份预算逻辑 | **根本** |
| `runOneInner` `finish` 收口 + `finally` 单次兜底结算 | **根本** |
| `E37` 纳入 `runtime/`、`E43` 纳入 `profiler.ts` | **根本** |
| 本轮返工：`E45` 补 4d / 4e 与 4b 精确断言 | **根本**（补测试锁，不是补丁） |

**台账与提案**：交接单写明“落地的提案：无”，也没有点名台账条目，所以不需要做台账或提案状态收尾。本轮也没有发现需要登记的范围外缺陷。

---

## 合并解冲突清单

验收前，基准 `develop`（`41148229`）合入本单分支，合并提交是 `0d9b2b10`，只有 1 个文件冲突：

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/design/specs/tests/regression_catalog.md` | 两边都改了 §1 表格的同几行：`develop` 的 Wave 2 出口核对（`41148229`）在 `E36`、`E37`、`E43`、`E44` 的“实测记录”列前面加了 2026-12-02 的出口实测；本单改了 `E37`、`E43` 的“说明”列（纳入 `compiler/runtime/`、`runtime/profiler.ts`）和这两行的“实测记录”列，还新增了 `E45` 行 | 逐行、逐列合并，双方内容都保留：① `E36`、`E44` 本单没改，直接用 `develop` 版本；② `E37`、`E43` 的说明列用本单版本（`develop` 没改这一列）；实测记录列按时间倒序拼接，先放本单记录，再接“此前 + `develop` Wave 2 出口记录”，最后是两边共同的历史记录，三段都不删；③ `E45` 是本单新增行，原样保留。合并后 `--catalog` 309/309 一致，四个 `*-check` 零漂移，`E37` / `E43` 守卫通过，`E45` 14/14；主控随后在合并提交上实测 `regress --full --with-cli` 45/45 |

其余基准改动（`MEMORY.md`、提案状态、台账、Wave 2 出口报告、fuzz 种子登记等，都是文档）自动合并，没有冲突；`develop` 这次没有改 `compiler/`。

---

## 需留意事项（告知）

- **新登记台账：无**；本单没有点名台账或提案，所以没有状态收尾。
- **计步预算跨测试累计（基线既有设计，首轮已告知）**：同一个 `Loaded`（一次 `jenny run --all`）共享一个 `StepLimit` 预算，一条测试超时后，后面需要计步的测试也都会超时。`profile` 会正确标 `aborted`，但切片 B（`tools/std_test.ts`）如果要求“单条超时不影响其他测试”，需要另行决定是否每条测试独立预算。
- **`STACK_OVERFLOW` 步数随宿主栈深浮动（首轮已告知）**：这类测试的 `rawJrtBudgetSteps` 不保证跨装载逐字段确定，与分析器无关。
- **`aggCopyInstances` 口径已由 `E45` 4e 锁定**：外层按值复制计 1 次实例，子槽数计全部层级。方案 v3 §3.3 只写了“聚合按值复制次数”；如果以后要改成每层都计实例，需要同步改 4e。
- **门禁覆盖面提醒（首轮已告知）**：`E37` 对 `runtime/` 的顶层容器，只有在运行期被写入或逃逸时才报。

## 流程摩擦

无
