# 验收报告：T-20261205-jrt-profiler-a2（`JrtProfiler` 切片 A2）

- **验收线**：`claude-acceptance`（独立验收，编排批次 `B-20261205-jrt-profiler-a2`）
- **验收对象**：`7fbd102a`（相对 merge-base `1182a735`，16 个文件；核心实现提交 `ae277352`）
- **交接单**：[`docs/handoff/T-20261205-jrt-profiler-a2.md`](../handoff/T-20261205-jrt-profiler-a2.md)
- **留出探针目录**：[`2026-12-05_jrt_profiler_a2_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/)
- **实测日期**：2026-12-06（宿主机 2 核，验收期间 `load average` 2.3–3.4，有其他批次并行）
- **结论**：**退回返工**（实现本身经全语料与五维探针核对正确；3 处交接单点名的行为没被 `E45` 锁住，撤回后 `E45` 仍 22/22 全绿，按 [验收 SOP](../rules/acceptance_sop.md) §4 第 3 条判漏测，退回补锁死断言）

---

## 1. 门禁事实（主控在导出副本上实测，照录）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 45/46（仅 `E38` 检查耗时守卫 1/3 超阈值，其余 45 项全绿；`E45` 22/22） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S78 F28 T9 R264 W128 K47(+2) G11`（`K +2` = `gen.ts` 实例字段 `profTmpN`、`curModKey`，非模块级状态） |
| `impact_scan` | 可比 8132 个文件，预测外变化 0 |
| 新种子 fuzz | 种子 `289949001`，健全性缺陷 0/0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未触发（未改 `formal/`） |

### 1.1 `E38` 硬红线核实（按用户决策 Q1“验收期低负载复测”）

- **本单没有改到 `jenny check` 走的代码**：`diff -ru` 对照基线，`compiler/src` 只改了 `gen.ts`、`arena_emit.ts`、`run.ts`、`jenny.ts` 四个文件，`jenny.ts` 的改动只在 `run --profile` 分支；前端、检查器、`core/`、`sema/`、`verify/` 零改动。`E38` 起子进程跑 `jenny check`，测的正是这条没改的路径。
- **交替复测 `check_perf_guard.ts`（待验 / 基线各 6 次，负载 2.3–3.4）**：

| 轮次 | 待验 `meth400` | 基线 `meth400` |
| :-: | :-: | :-: |
| 1 | 5.30 s ❌ | 4.41 s |
| 2 | 4.34 s | 4.46 s |
| 3 | 4.82 s | 4.88 s |
| 4 | 5.38 s ❌ | 4.73 s |
| 5 | 4.54 s | 4.30 s |
| 6 | 4.29 s | 4.65 s |

  `opt16`、`add500` 两侧 12 次全部在阈值内。`/usr/bin/time` 直接测 `meth400` 3 轮，`user` 时间待验 5.24 / 5.08 / 4.61 s，基线 4.63 / 5.01 / 5.00 s，区间重叠。
- **启动开销**：空程序 `jenny check` 5 轮，待验 `user` 0.93–0.99 s，基线 0.92–0.95 s。`profiler.ts` 变大后模块装载约多 0.03 s，相对 0.1–0.7 s 的阈值余量和负载抖动可以忽略。
- **判断**：本单没有拖慢检查器。`E38` 失败来自 2 核宿主机并行负载下 `meth400` 的墙钟余量本来就薄（基线在同样负载下也跑到 4.88 s），与用户 Q1 裁定的结论一致。不过验收期间宿主机一直没降到单载，所以**没能拿到一次“单载 46/46”的实测**。返工轮请在负载低时再跑一次 `E38`（见返工清单第 5 条）。

---

## 2. 修法性质独立判定

| 改动 | 判定 | 依据 / 规则唯一定义处 |
| :--- | :--- | :--- |
| `gen.ts` `emitProfileHooks` 帧钩子（`emitFn` / `closure`） | **根本** | 在既有唯一的帧入口 `rt.enter(true)` 后发 `profEnter`；正常尾的 `profExit` 放在 `unwindTo` / `stackRestore` 之后、`return` 之前（第 0 步补充第 6 条），幂等 |
| `gen.ts` 11 个循环分支的 `profLoopEnter` / `Iter` / `Exit` | **根本** | 成对放在各分支实际的标签块前后，不放在 `loopCtx()` 里；带标签跨层退出由 `onLoopExit` 连带弹出和 `onScopeExiting` 兜底 |
| `arena_emit.ts` `profArenaElided` 唯一记账点 | **根本** | 用 `siteCollisions` 回退后的最终 `elideCheck` / `elideBorrow` 计算，条件与 `arena_rt.ts` `arenaAccess` 第 1 步取反后完全一致 |
| `jrt.ts` `exit()` 两次自动弹帧 | **根本** | 作用域出口只有 `Runtime.exit()` 这一个汇合点，`return`、`?`、`raise` 都经 `unwindTo` 走到这里 |
| `profiler.ts` `CounterBucket` / `targetInclusive` / `createdByTarget` / 热点榜 | **根本** | `whole` 和 `target` 共用一套计数桶，没有两份平行的计数代码；步数统一从 `addAbstractSteps` 累加 |
| `run.ts` / `jenny.ts` 接线 | **根本** | `fileModKeys` 由 `modKeyIn` 这一个真值源生成；目标模块键按精确集合匹配 |

没有新增 `TEMP(Txx)`，`runtime/` 没有模块级可变状态（`E37` 实测 `runtime` 0 项）。`patch_census` 的 `K +2` 是生成器实例字段，不是补丁。

---

## 3. 留出探针（`H01`～`H07`，实施前未公开）

| 编号 | 维度 / 对象 | 构造 | 期望 | 实测（待验 `7fbd102a`） |
| :-: | :--- | :--- | :--- | :--- |
| `H01` | 全语料开/关态语义零入侵 | [`corpus_parity.ts`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/corpus_parity.ts)：规范语料 + 35 号 + seed_10 中检查器接受或拒绝的 3043 个单元，开态跑 5550 次，比对 `TestOutcome`（去掉 profile）、`events`、`minorEvents`、`stepCount` | 全等 | **3042/3043 全等**；唯一差异 `E0347-N3`，见下方说明 |
| `H02` | 全语料帧栈平衡 | 同上，在每次结果为 pass 的 `endTest` 结算前读 `fnStack` / `loopStack` | 两个栈都已空 | **残余帧单元 0** |
| `H03` | 全语料 Arena 守恒 | 同上，源码含 arena 的 159 个单元，`elide` 开/关两侧都 pass 的 180 对 | `rtChecks(on) + elidedHits(on) == rtChecks(off)` | **守恒破缺 0**（语料里累计命中 4 次；`12b` 是专门构造的高命中用例） |
| `H04` | 关态逐字节零差异 | [`offstate_bytes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/offstate_bytes.ts)：同一语料分别用基线树和待验树的 `generateJs` 生成，默认选项和 `elideArenaChecks: true` 各一次 | 逐字节相同 | **6408/6408 一致** |
| `H05` | 维度 1 本地 / 2 成员导入 / 3 模块限定 / 4 同名异源 | [`fixtures/h05_multimod_pkg`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/fixtures/h05_multimod_pkg/)：同一个包里 `case` 和 `case.a` 两个模块，用 `import case.a.{helper}` 导入成员，写 `a.work(...)` 限定调用；`case.work` 与 `case.a.work` 同名；另有 `continue :outer` 和普通 `break` 的成对写法、递归 | 测试体直接调 `helper` / `a.work` 时 target 为 0；经目标函数间接调用时计入 target；两个同名 `work` 在 `topFunctions` 里分成两条，target 只计 `case.work`；`continue :outer` 与 `break` 两版内层循环的 steps / trips 相同；递归 `inclusiveSteps` 不重复累加 | **全部符合**（直接调用时 target steps=0；间接调用 35/35；同名的两条各 35，target 只有 35；两版内层循环都是 steps 16 / trips 4；`rec` calls=7、incl=14） |
| `H06` | 维度 5 配对 `.jni` + `.jn` | [`fixtures/h06_paired`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/fixtures/h06_paired/)：`.jn` 里实现 `impl` 方法、`@operator("+")`、用户 `drop`、方法里的循环中 `raise` 再在调用方 `catch`；测试体闭包分两种：直接调用、作为回调传给目标函数；外层预分配 `Vec` 传给目标函数 `push` | `@operator` 只计 1 次调用；闭包直接调用时 target 为 0，回调时计入；`raise` 跨循环后循环外的步数不计入 `inLoop`；外层 `Vec` 不计入 target 空间；从 `.jn` 或 `.jni` 进入，target 结果相同 | **全部符合**（`Pt.add` calls=1；直接调用 target 0、回调 18；`t_try_in_loop` 的 whole inLoop=18，正好等于该循环的 steps；`t_outer_vec` 的 target space 为 n/a；两种入口输出相同） |
| `H07` | 循环内早退时外层局部的 drop 归属 | [`fixtures/h07_ret_in_loop_drop`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/fixtures/h07_ret_in_loop_drop/)：函数先声明带用户 `drop` 的局部（drop 体内有循环），再在 `while` 里 `return` | 外层局部的 drop 不算进被 `return` 打断的那个循环 | **符合**：`m3.jn:15:3` steps=9，whole inLoop=20（=9 + drop 自身循环的 11）。这个探针也是撤回变异 `V3` 的判据 |

**`H01` 唯一差异 `E0347-N3`**：被检查器拒绝的单元里，`p2(a)` 无条件递归到宿主 JS 栈溢出（`STACK_OVERFLOW`）。两侧结论完全相同（fault、`STACK_OVERFLOW: 调用栈溢出`、事件流一致），只有 `stepCount` 不同：关态 3788，开态 3676（另一次跑出 3677）。原因是 `run.ts:340` 捕获的是宿主 `RangeError`，栈溢出时的深度由每个 JS 帧的大小决定；开钩子后每帧多一个 `const __pf`，能递归的深度少了约 3%。这个深度不属于抽象机语义，同一棵树上多跑几次也会有 ±1 的抖动，所以不算本单的语义入侵，记入“需留意事项”。

---

## 4. 撤回变异（`/tmp` 副本，每刀只改一处，跑 `E45`）

| 刀 | 撤回内容 | `E45` 结果 | 判定 |
| :-: | :--- | :--- | :--- |
| `V1` | `arena_emit.ts` 互补条件中删掉 `req.op !== "read_copy"` | 22/22 绿；`H03` 全语料守恒也是 0 破缺 | **等价变异，不算漏测**：策略层 `arena_elide.ts:294` 已把 `read_copy` / `write_single` 的 `elideBorrow` 恒置为 false，前面一项条件已经把这两种操作排除了；这两项排除是与 `arena_rt.ts` 对称的防御写法 |
| `V2` | `popTopFnFrame` 每次退出同名帧都累加 `inclusiveSteps`（撤回递归去重） | ❌ `12a`：“直接递归 fact 不双计 inclusiveSteps” | 锁住 |
| `V3` | `Runtime.exit()` 删掉入口的 `onScopeExiting`（只留 `finally` 里的 `onScopeExited`） | **22/22 全绿** | **漏测**：用 `H07` 实测，`m3.jn:15:3` 循环的 steps 从 9 变成 22，whole / target 的 inLoop 从 20 变成 22（外层局部 `Spy.drop` 被算进了被 `return` 打断的循环）。`10b` 声称锁住“同块外局部 drop 不误入 inLoop*”，但它的断言用的是 `inLoopSemanticAllocs`，而 drop 钩子不分配，所以断言是空转的 |
| `V4` | `gen.ts` 测试发射循环删掉 `this.curModKey = "<test>"` | **22/22 全绿** | **漏测**：用 `H06` 的 `t_closure_direct` 实测，target 从 steps 0 / calls 0 变成 steps 17 / calls 1（测试体里直接调用的闭包被当成目标模块代码）。这正是第 0 步确认项 1 明确要求的行为 |
| `V5` | `closure` 的 `profEnter` 把 `isClosure` 写成 false | ❌ `10b`：“两层嵌套闭包应计 closureCalls === 2” | 锁住 |
| `V6` | `topLoops` 排序删掉 `trips` 次键 | **22/22 全绿** | **漏测**：交接单 §1 第 2 条明文规定排序为“steps 降序 → trips 降序 → site 升序”，`12a` 没有构造 steps 相同而 trips 不同的情形 |
| `V7` | `topFunctions` 排序删掉 `inclusiveSteps` 次键 | **22/22 全绿** | **漏测**：同上，交接单规定“selfSteps → inclusiveSteps → fnKey → site”，`12a` 没有构造 selfSteps 相同而 inclusiveSteps 不同的情形 |
| `V8` | `topFunctions` 的 `fnKey` 次键改成降序 | ❌ `12a`：“topFunctions 排序违反规则” | 锁住 |

实施方自报的 3+1 刀（撤回 `profLoopExit`、撤回 `exit()` 自动弹帧、撤回 `createdByTarget` 过滤）与本表不重叠，这次没有重放。这里的 `V3` 只撤回入口这一次弹栈，比实施方的 #2（两次都撤回）更细，所以能暴露出它漏掉的断言空转。

---

## 5. 其余强制核查

1. **实测核对**：实施方报的 `E45` 22/22、`E37` / `E43` 结果、`--catalog` 一致、`patch_census` `K+2`，都与主控事实块一致。fuzz 种子 `289949000` 的数字由实施方报出（含 `D384`），主控用新种子 `289949001` 跑出 0/0、审计缺陷 0，不冲突。
2. **台账只追加**：`docs/ledger/compiler.md` 只新增了 `D384` 的总览行和详情卡片（基线既有的 🟡 Minor，状态“开放”），没有改动或删除已有内容。交接单没有点名台账条目或提案，本轮是退回，不追加“已验收”。
3. **运行期夹具前置校验**：`E45` 新增的正例走 `compileChecked`（内置 `frontendRun` 零诊断）；反例走 `compileUnchecked`，豁免理由按参数写明。符合 §5 第 5 条。
4. **范围**：没有改 `verify/`、`library/`、`formal/`，规范只改了 `regression_catalog.md` 的 `E45` 一行，符合交接单 §2。

---

## 6. 返工清单（必改）

1. **补锁 `Runtime.exit()` 入口的 `onScopeExiting`（撤回 `V3` 必须变红）**：在 `E45` 里加一个用例：函数先声明带用户 `drop` 的局部，drop 体要有可计的步数（例如 drop 里放一个小循环或几步算术），然后在 `while` 循环里 `return`（建议 `?` 和 `raise` 早退各再加一个）。断言要能区分对错，可参照 `H07` 的实测值：断言被打断的那个循环在 `topLoops` 里的 `steps`，以及 whole 和 target 的 `inLoopAbstractSteps` 的精确值。**不要**再用 `inLoopSemanticAllocs`，drop 不分配，这个断言是空转的。
2. **补锁测试体 `curModKey = "<test>"`（撤回 `V4` 必须变红）**：在非空 `targetModKeys` 下，测试体里定义并**直接调用**的闭包，断言 `targetInclusive` 的 `abstractSteps === 0` 且 `totalCalls === 0`；同一个闭包作为回调传给目标模块函数时，断言计入 target（可参照 `H06` 的 `t_closure_direct` / `t_closure_cb`）。
3. **补锁热点榜次级排序键（撤回 `V6`、`V7` 必须变红）**：构造 `selfSteps` 相同、`inclusiveSteps` 不同的两个函数，以及 `steps` 相同、`trips` 不同的两个循环，断言 `topFunctions` / `topLoops` 的精确顺序。
4. 在任务日志里补记以上 3 项的撤回变异实测（变红的断言原文）。
5. 返工提交后重跑 `E45` 和全量 `regress`；`E38` 请在宿主机负载较低时跑一次并记录 `load average`（本轮验收期间负载没降到单载，见 §1.1）。

以上都只是补测试，不改实现。

---

## 需留意事项（告知）

1. **`STACK_OVERFLOW` 的递归深度受宿主影响，`--profile` 会让它略浅**：开钩子后每个 JS 帧多一个局部变量，宿主栈溢出前能递归的深度少约 3%（`E0347-N3` 实测 `stepCount` 3788 → 3676）。抽象机结论相同，但如果某个深递归程序本来就贴着宿主栈上限，可能出现不加 `--profile` 能过、加了 `--profile` 报 `STACK_OVERFLOW` 的情况。切片 B 用 `C5` 做性能轨迹时要知道这一点。
2. **`E38` 的 `meth400` 在并行负载下余量很薄**：在 2 核、负载 2.3–3.4 时，基线也跑到 4.88 s（阈值 5 s），待验 6 次里有 2 次超阈值。本单没有改检查器路径，但多批次并行时 `E38` 会反复误报。
3. **`topFunctions.fnKey` 对同名自由函数显示生成器的改名**：同一个包里两个模块都有 `work` 时，`fnKey` 分别显示为 `work~case` 和 `work~case·a`（来自 `gen.ts` 的 `dn`）。两条热点能正确分开，归属也对，只是 CLI 摘要里的名字不是源码里的写法。供切片 B 消费热点榜时参考，不影响本单判定。
4. **实施期登记的 `D384`**（🟡 Minor，基线既有，`fuzz.ts` 绕过检查器强跑时出现 GC 审计误报）仍开放，与本单无关。这次主控的新种子 `289949001` 没有复现。

## 流程摩擦

1. 用户决策 Q1 要求“验收期低负载复测 `E38`”，但验收会话运行时宿主机上还有其他批次的验收 / 回归在跑，负载一直在 2.3–3.4，验收线没有手段让宿主机降到单载。最后只能交替跑 6 轮并对照基线、补 `user` CPU 时间来判断，没能拿到“单载 46/46”的实测。
