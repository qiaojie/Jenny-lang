# T-20261201-jrt-profiler-a1 独立验收报告（`JrtProfiler` 切片 A1）

- **验收线**：claude-acceptance（独立验收，编排批次 `B-20261201-jrt-profiler-a1`）
- **验收对象**：`73d37612`（相对 merge-base `ffd195a7` 改动 19 个文件；功能实现提交 `59a3fce7`）
- **交接单**：[`docs/handoff/T-20261201-jrt-profiler-a1.md`](../handoff/T-20261201-jrt-profiler-a1.md)
- **任务日志**：[`docs/log/tasks/T-20261201-jrt-profiler-a1.md`](../log/tasks/T-20261201-jrt-profiler-a1.md)
- **留出探针**：[`2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts)
- **结论**：**退回返工**（`test_gap`：实现核对正确、零语义入侵经全语料实测确认；但 2 刀撤回变异在常驻单测 `E45` 下仍全绿，按验收 SOP §4 第 3 条判漏测，退回补锁死断言）

---

## 1. 门禁实测（主控事实块，在导出副本上确定性实测，验收线直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ `45 / 45` 通过（42 项复用 PREFLIGHT 在 `8512d4c1` 上的实测，其后只改回归不读的路径；`E16x` 本次实跑：2875 条 × 6 遍差异 0，250.7 秒）。分项：`E37` src 16 项 / runtime 0 项一致；`E43` 扫描 25 个文件 0 违规（自检 30/30）；`E45` `profiler_tests` 12/12 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 67 / F 27 / T 9 / R 277 / W 125 / K 41 / G 10`，与实施日志 §6.3 报的“相对 develop 全 7 项零增量”合计数一致 |
| `impact_scan` | ✅ 可比文件 7229 个，预测清单外变化 0 处（`impact-predict` 三列表为空） |
| 新种子 `fuzz` | ✅ 种子 `339000001`：退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径；复用 PREFLIGHT 同提交判定） |
| `probes_script` | 无 |

**实施方数字核对（铁律 7）**：日志所报 `E45 12/12`、`E37` 自检 27 项、`E43` 30/30 与 25 文件、`impact_scan` 7229 文件 0 差异、`patch_census` 合计，均与事实块一致；实施阶段种子 `339000000` 已登记在批次 `fuzz_seeds.json`。Q5 二维评分数值（`Vec 0.9624/0.9846` 等）由 `E45` 用例 3 在提交态断言锁住，`E45` 实跑通过即证实测成立。未发现把未跑项写成实测的情况。

---

## 2. 代码审阅：零语义入侵（交接单“验收线核查要点”第 1 条）

逐行审阅 `jrt.ts`（+546）、`arena_rt.ts`、`gc_rt.ts`、`run.ts`、`jenny.ts` 相对 merge-base 的 diff：

1. **预算与步数**：`tick(cost)` = 分析器 `onAbstractStepOnly` + `tickBudgetOnly(cost)`；`tickBudgetOnly` 是唯一的 `steps += cost` 与 `StepLimit` 判定处，报错文案不变。`Vec.push` / `reserveVec` / `insertVec` 的最坏情况复制惩罚原位改调 `tickBudgetOnly(oldLen)`，扣减量与调用时机与基线完全一致（`reserveVec` 里 `needCap` 计算前移只是重排纯计算，`v.cap` 结果不变）。
2. **`nextId` / `gen` / `events` / `goldenRecorder` / `this.res`**：`newRes` 新增参数 `_internalRealloc` 未被使用（仍按原顺序 `push` 进 `this.res`）；`release` 的 `internalRealloc` 只决定是否调用 `prof.onReleaseRes`，`events.push` 与 `goldenRecorder.record` 原样在前。全部分析器分支都包在 `if (this.prof !== null)` 或可选回调 `host.onProf*?.()` 里，只读值；`splitValueBytes` / `elemSizeFromDicts` / `dictSlotTy` 均为纯读（`typeMeta`、`types` 只 `get`）。
3. **签名扩展**：`copy(v, site, depth = 0)`、`call(…, internalClone = false)`、`builtin(…, internalClone = false)`、`checkBuiltinIndex/checkBuiltinPreconditions(…, onBoundsCheck?)` 均为尾部可选参数；全仓 grep 确认 `gen.ts` 生成代码与运行时内部没有以回调方式传递 `this.copy`（不会被 `map` 塞进下标当 `depth`），`rt.call` 生成调用最多 6 个实参。
4. **`run.ts`**：`runOneInner` 的 13 个返回点全部改为 `return finish(…)`，原有拆除顺序（`closeGcDomain` / `discardScopesAndTempsTo` / `endGcDomain`）逐行未变；外层 `try/finally` 只在 `profFinalized === false`（`classifyException` 末尾 `throw e` 的未归类内部异常）时兜底结算一次；`JrtProfiler.endTest` 另有 `active` 守卫，不会二次覆盖。`runOne` 的 `minor` 合并是展开写法，`profile` 字段保留（`E45` 1b 与留出 H13 覆盖）。
5. **`jenny.ts`**：只有 `profile === true` 时才附加顶层 `costModelVersion` / `arenaStaticStats` 与终端摘要；`--profile` 登记进 `knownRunFlags`，`--profile=1` 等仍被拒（H12 实测）。

**实测佐证**：留出探针 H13 在全部 2875 个 `spec_corpus` 单元（含反例）× 每个自由函数 × 4 个驱动变体（共 19028 条结果）上，关态与开态的 `TestOutcome`（除 `profile`）、`rt.events`、`rt.minorEvents`、累计 `stepCount` 全部一致；H11 在 3 个文件 × 4 种开关组合上，与 merge-base 基线 CLI 的 stdout / stderr / 退出码逐字符一致。

> H13 唯一一处 `stepCount` 浮动是 `E0347-N3` 的 `p2`（无限递归触发 JS 宿主栈溢出 `STACK_OVERFLOW`）：在 **merge-base 基线副本**上同一进程先后装载两次也出现同样的 17911 vs 17912（第一次 `p2#0` 递归 4476 层、之后 4477 层），说明这是 V8 JIT 分层导致的栈深浮动，与分析器无关；关态步数与基线完全相同（17911）。outcome 两侧一致，探针对这类单元只比 outcome。

### 修法性质独立判定

| 改动 | 判定 | 规则唯一定义处 |
| :--- | :--- | :--- |
| `JrtProfiler` 旁路账本与 `Vec` 几何容量模型 | **根本**（新增功能，单一模块；无平行状态表：只用实例级 `WeakMap` 记模拟容量与块号，不复制运行时安全状态） | `compiler/runtime/profiler.ts` |
| `tickBudgetOnly` 拆分 | **根本**（单份预算逻辑，`tick` 复用之） | `jrt.ts` `tickBudgetOnly` |
| `runOneInner` 单次结算 | **根本**（`finish` 收口 + `finally` 兜底 + `endTest` 的 `active` 守卫） | `run.ts` `runOneInner` |
| `E37` 纳入 `runtime/`、`E43` 纳入 `profiler.ts` | **根本**（扫描规则仍在 `state_scan.ts` 单处，`state_guard.ts` 新增独立豁免表，空表） | `tools/state_scan.ts`、`state_guard.ts`、`lower_import_guard.ts` |

无新增 `TEMP(` 临时措施；本单不涉及台账条目。

---

## 3. 撤回变异（全部在 `/tmp` 导出副本执行，测完已删除）

| 编号 | 撤回 / 注入内容 | 运行 | 结果 |
| :-: | :--- | :--- | :--- |
| A1 | `runtime/jrt.ts` 顶层加 `const ACC_MUT_CACHE = new Map()` 并在 `tick()` 里 `.set()` | `node tools/state_guard.ts` | ✅ 变红（exit 1）：`runtime/jrt.ts#ACC_MUT_CACHE（container…jrt.ts:1283 写入 .set()）`；同副本 `lower_import_guard` 仍 0 违规（`E43` 未被破坏） |
| A1b | `runtime/jrt.ts` 顶层加 `let accMutCounter = 0;` | `state_guard.ts` | ✅ 变红：`runtime/jrt.ts#accMutCounter（let，行 744）` |
| A1c | `runtime/profiler.ts` 顶层 `WeakMap` 并在 `onExplicitClone` 写入 | `state_guard.ts` | ✅ 变红：`runtime/profiler.ts#ACC_SEEN（container…）` |
| A1d | `runtime/profiler.ts` 首行 `import … from "../src/backend/js/run.ts"` | `lower_import_guard.ts` | ✅ 变红：`runtime/profiler.ts 禁止导入 src/（含 import type）` |
| A3 | 去掉 `beginTest` 与 `endTest` 的 `resetAll()` | `tests/runtime/profiler_tests.ts` | ✅ 变红（跨测污染断言 `AssertionError`） |
| A4 | `Vec.push` 惩罚改回 `this.tick(oldLen)`（惩罚计入 `abstractSteps`） | `profiler_tests.ts` | ✅ 变红（线性阶断言 `actual: false`） |
| A6 | `call()` 用户方法分支去掉 `!internalClone`（`heap T.clone()` 内层用户 clone 双计） | `profiler_tests.ts` | ✅ 变红：`heap T.clone() 仅计 1 次 explicitClones… actual: 2` |
| **A2** | `builtin()` 内建 `valClone` 分支去掉 `!internalClone`（`heap Vec<T>.clone()` / `heap String.clone()` 会双计） | `profiler_tests.ts` | ❌ **仍 12/12 全绿**（只有留出 H02 变红：`explicitClones=2`） |
| **A5** | `copy()` 去掉 `depth === 0` 条件（嵌套聚合每层都计 `aggCopyInstances`） | `profiler_tests.ts` | ❌ **仍 12/12 全绿**（`E45` 4b 只断言 `aggCopyInstances >= 1`） |
| A3b（对照） | 只去掉 `endTest` 末尾的 `resetAll()` | `profiler_tests.ts` | 全绿——属冗余防线（下一条 `beginTest` 仍复位，无可观测差异），不判漏测 |

实施方自报的 M1–M4 与验收线 A1/A1b/A1c/A1d/A3/A4/A6 均精准变红；**A2、A5 两刀撤回后常驻单测仍全绿**，对应 `FC-PROF-5`“全消费点防重计”里的两个具体守卫没有常驻断言锁住（A2 只被本报告的留出探针 H02 抓到，留出探针不进回归门禁）。按验收 SOP §4 第 3 条判漏测。

---

## 4. 留出探针（`holdout_probes.ts`，13 / 13 通过）

运行：`JENNY_PROBE_BASE=<基线副本根> node docs/design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts`（实测 ~40 秒）。正例全部内置 `jenny check` 零诊断前置校验；H07 的 UAF 反例显式豁免（测运行期违例后的清栈隔离）。

| 编号 | 维度映射 | 内容 | 结果 |
| :-: | :--- | :--- | :--- |
| H01 | 本地 | 嵌套容器 `Vec<Vec<i64>>.clone()`：`explicitClones === 1`，`vecInstances === 6`（原 3 + 克隆 3） | ✅ |
| H02 | 本地 | `heap Vec<i64>.clone()`（`isBox` → 内建 `valClone`）：`explicitClones === 1`、`heapBoxes === 2`、`vecInstances === 2` | ✅（A2 下变红） |
| H03 | 本地 | 句柄 3 新建、释放 2、再建 2：`fresh 3 / reused 2`；失效弱柄 `get` 计 `handleGuardAcquires`、不计拓扑；成功借出 3 次恰记 3 次 L1/L4 | ✅ |
| H04 | 本地 | `rcheck` 围栏内提前 `return`：`fenceBorrows >= 2`、关/开态全等、紧接测试零残留 | ✅ |
| H05 | 异常中断恢复 | `StepLimit` 超时紧接正常测试：两条都 `aborted`，后一条不残留前一条的 `Vec` / 扩容计数 | ✅（见需留意事项第 2 条） |
| H06 | 同名异源 | 局部变量名取内建方法名 `push` 与改名版的 `wholeTest` 逐字段一致（与类型同名会被 E0316 静态拒绝，不可构造） | ✅ |
| H07 | 异常中断恢复 | `fail`（assert 失败）/ `violation`（UAF）后紧接测试：前者 `aborted`，后者与在全新 `Loaded` 上单独运行的报告逐字段 JSON 全等 | ✅ |
| H08 | 配对 `.jni`/`.jn`、跨文件调用 | `.jni` 声明 + `.jn` 实现里分配，与测试体内联版本 `byDomain` / 模拟扩容一致；`with_capacity(4)` 推 10 个恰 2 次扩容、搬移 12 | ✅ |
| H09 | 本地 | `Vec.insert` / `reserve`：`rawJrtBudgetSteps === ΔstepCount`；去掉两次 `reserve` 后 raw 差额与 abstract 差额之差恰为 40（两次最坏情况复制惩罚 80 − 模拟搬移 40） | ✅ |
| H10 | 本地 | 同一 `Loaded` 连跑 3 条相同测试，3 份报告逐字段相同（单次结算、互不覆盖） | ✅ |
| H11 | 真实 CLI | 不带 `--profile` 的 `jenny run`（文本 / `--json` / `--all` / `--all --json`，含失败测试与 check 失败文件）与 merge-base 基线 CLI stdout / stderr / 退出码逐字符一致 | ✅ |
| H12 | 真实 CLI | `--profile`：失败测试标 `[aborted]`、退出码不变、`--json --profile` 每条带 `profile`；`--profile=1` 被拒；check 失败文本分支带与不带一致 | ✅ |
| H13 | 全语料零语义入侵 | 2875 单元 × 4 驱动变体 = 19028 条结果，关/开态 outcome、`events`、`minorEvents`、`stepCount` 全等，开态每条都挂 `profile` | ✅（差异 0；1 个 `STACK_OVERFLOW` 单元步数浮动经基线确认与本单无关） |

---

## 5. 结论与返工清单

**结论：退回返工**（`rework_assessment`：`kind = test_gap`，非同根因，`auto_rework_ok = true`）。实现本身经审阅与全语料实测确认正确、零语义入侵，健全性缺陷 0；只需在 `compiler/tests/runtime/profiler_tests.ts`（`E45`）补两处锁死断言：

1. **锁住内建容器 `heap` 克隆不双计（撤回变异 A2）**：新增 `heap Vec<i64>.clone()`（或 `heap String.clone()`）用例，精确断言 `explicitClones === 1`、`heapBoxes === 2`、`vecInstances === 2`。验证：把 `jrt.ts` `builtin()` 内建 `valClone` 分支的 `if (!internalClone) this.noteExplicitClone();` 改成无条件调用后，`E45` 必须变红。
2. **锁住嵌套聚合复制只计外层实例（撤回变异 A5）**：把 4b 的 `aggCopyInstances >= 1 && aggCopyFields >= 2` 改为（或新增）含嵌套结构体字段的按值复制用例的精确断言（例如外层 1 次复制 → `aggCopyInstances === 1`，`aggCopyFields` 等于外层 + 内层子槽总数的精确值）。验证：去掉 `copy()` 里的 `depth === 0` 条件后，`E45` 必须变红。
3. 返工后在任务日志补记两刀撤回变异的变红输出。

---

## 需留意事项（告知）

- **新登记台账：无。** 本单不涉及台账条目，验收中未发现需登记的范围外既有缺陷。
- **计步预算跨测试累计（基线既有设计，不是本单问题）**：同一个 `Loaded`（即一次 `jenny run --all`）的 `StepLimit` 预算是整个运行共享的，一条测试超时耗尽预算后，后面需要计步的测试也都会报 `timeout`。H05 实测确认此时后续测试的 `profile` 正确标 `aborted`、不带前一条的计数；但交接单设想的“超时后紧接一条正常通过的测试”在同一 `Loaded` 内无法构造（`E45` 5b 用的是不计步的空测试）。切片 B（`tools/std_test.ts`）若要“单条超时不影响其余测试”，需另行决定每条测试是否独立预算。
- **`STACK_OVERFLOW` 步数随宿主栈深浮动**：无限递归测试的累计步数在同一进程两次装载间可差 1 层（merge-base 基线同样如此），`profile.rawJrtBudgetSteps` 对这类测试不保证跨进程/跨装载逐字段确定；`FC-PROF-6` 的确定性断言只对不触发宿主栈溢出的测试成立。
- **`aggCopyInstances` 口径**：实现按“只计顶层一次按值复制，嵌套子聚合只计子槽数”取口径（方案 v3 §3.3 第 196 行只写“聚合按值复制次数”）；本报告返工第 2 条只要求锁住现行口径，不改口径。
- **门禁覆盖面提醒**：`E37` 对 `runtime/` 的 `container` 形态沿用 `src/` 规则，只有运行期被写入或逃逸的顶层容器才报（未使用的顶层 `new Map()` 不报，A1 首刀实测如此），`let` 形态无条件报。

## 流程摩擦

无
