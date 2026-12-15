# 验收报告：`T-20261215-fvm-5-vacuity-check-deny-vacuous`（`FVM-5`）

- **验收方**：`claude-acceptance`（独立验收，编排批次 `B-20261215-fvm-5`）
- **日期**：2026-12-15
- **验收对象**：`210b73f0`（实现提交 `1c7edde12`，文档收口提交 `5ddb7d6a8`；相对 merge-base `2b829d49` 改动 18 个文件）
- **对照基线**：`/tmp/jenny_orch_export_Pwtv07`（merge-base 只读导出副本）
- **结论**：**已验收**（`PASS_WITH_NOTES`：本单修复合格；新登记 1 条基线既有、与本单根因无关的能力缺口 [`D481`](../ledger/compiler.md#d481)，另有 4 条行为口径提醒，见“需留意事项”）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --only E8,E19,E37,E38,E43,E51,E52` | **7/7 通过**：`E8` 39 个自检用例全过；`E19` `tsc` 0 错；`E37` src 9 项（复位 6、豁免 3）一致；`E38` 5 个探针都在 CPU 阈值内；`E43` 159 个文件、0 违规、规则自检 47/47；`E51` 通过 30、失败 0；`E52` 通过 75、失败 0（非线性：目标 5，证毕 4、证伪 1、unknown 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`（与任务日志 §11.1 自报一致，7 项增量都是 `+0`） |
| `impact_scan` | 可比文件 6285 个，预测清单之外的变化 **0** 处（预测为空数组） |
| 新种子 fuzz | 种子 `1055767000`，退出码 0；健全性缺陷 0（内存）/ 0（类型）；GC 审计缺陷 0；R5b 不可达语句变多 0 |
| fuzz `--gc-fault` | 未跑（没有改到 GC 或故障敏感路径） |
| `formal_check` | 未跑（没有改到 `formal/` 的触发路径，复用 PREFLIGHT 同提交的判定） |

**实施方数字核对**：任务日志和交接单汇总里的 `E51` 30/30、`E52` 75/75、`E43` 159 文件 / 47 条、`E8` 39、`E37` 9、`E38` 5、`patch_census` 全 `+0`、`impact_scan` 0 处，都和主控事实块一致。非线性耗时自报 436ms，主控实测 389ms，属于正常波动。下面 §3 的 5 刀变异是我在 `/tmp` 副本上逐刀实跑 `E52` 得到的，每刀的总数都是 75 组，和自报的用例规模一致。

## 2. 审阅与修法性质判定

逐文件审阅了 `git diff 2b829d49 210b73f0 -- compiler/src/fv`：

| 改动 | 判定 | 规则的唯一定义处 |
| :--- | :--- | :--- |
| 正常返回锚点 `isFnNormalReturn`（`loop_cut.ts`） | **根本**。只有两处置 `true`：非内联的 `return`，以及非 `never` 函数的隐式尾退出。`latchBlock`、循环外 `break`/`continue` 兜底、`topoSortBlocks` 兜底一律不标；内联 `return` 改成 `goto`。 | `loop_cut.ts` 的 `cutStmts` / `cutLoopsToCfg` |
| 入口前缀切分 `computeEntryPrefixLen` 加单块断言 | **根本**（属失败关闭防线）。按 `vir_lower` 的四段发射顺序做结构匹配：Phase 2 只认 span 与形参同一引用的 `assume`，Phase 3 按顺序匹配 `fn.requires[i].expr` 对象。失配时 `entryPrefixValid=false`，上浮为 `inconclusive`。 | `loop_cut.ts` |
| 可达变量表（`vcgen.ts`） | **根本**。块起始可达、正常返回块尾可达、入口前缀后可达、TCB `assume` 前后转移，都由被动化主循环顺带记录，没有另建平行状态。 | `vcgen.ts#generatePassiveVc` |
| 两步查询、RC5、TCB 归因、循环体查询、阻断与优先级（新叶子模块 `vacuity.ts`） | **根本**。全部判定集中在一个无状态叶子模块；`resolveTopVerificationStatus` 是顶层优先级的唯一裁定点。 | `vacuity.ts` |
| `Z3IncrementalSession` 导出并新增 `querySat`；`index.ts` 改为同一会话先逐个解目标，再跑空洞查询 | **根本**。与原 `solveEmittedScript` 的逐目标循环等价：同一个会话，同样 `queryGoal`，同样在 `finally` 里关闭。 | `solver_proc.ts` |
| `-> never` 只允许作为顶层返回类型（`adt.ts` 加 `index.ts#validateNeverReturnOnly`、`smt_emit.ts` 断言） | **根本**，在用户决策 Q1=A 批准的范围内。其他位置一律报 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭；调用方调用 `-> never` 被调方时，经 `$callret` 局部变量被拦下。 | `adt.ts#lowerTypeToVir` 与 `index.ts#validateNeverReturnOnly` |

- 没有新增 `TEMP(` 标记，也没有临时措施。
- 文件边界：没有碰 `vir_lower.ts`、`call_graph.ts`、`fv/` 以外的编译器源码、规范卷和台账；设计文档只改了 §3 的 `FVM-5` 行（附录 A～D 没动）。与并行批 `S3-Spin-4` 物理 0 重叠成立。
- **健全性方向**：所有 `unsat` 结论都建立在“全部目标证毕之后、剪切模型过近似”这个前提上；Q1/Q2/RC5/循环体查询都只在 `allGoalsVerified && shouldRunVacuityCheck` 时运行。查询未决时上浮 `inconclusive`。没有发现会把“真实可达”误报成不可达的路径。

## 3. 撤回变异（在 `/tmp/acc_fvm5` 导出副本上逐刀做，跑 `E52`，做完即还原）

我选的这 5 刀与实施方自测的 M1～M5 不重叠：

| 刀 | 撤回内容 | `E52` 实测 | 结论 |
| :--- | :--- | :--- | :--- |
| V1 | `computeEntryPrefixLen` 末尾继续吞掉后面的 `assume`，把函数体首句 `@trusted` 调用注入的 `assume` 并进 `requires` 前缀（核对补充 #7 的反例） | 通过 74、失败 1（`FV_VACUOUS_NO_RETURN（非豁免）…@trusted 首句…`） | 击杀 ✅ |
| V2 | RC5 活跃发散守卫失效：不看 `reach(bodyBlock)` 是否为 `sat`，出口不可达就算发散 | 通过 74、失败 1（同上，`tcb_before_normal_loop` 被误判为豁免） | 击杀 ✅ |
| V3 | TCB 机械归因不查 `after=unsat`（`before=sat` 就挂归因） | 通过 74、失败 1（同上，`mixed_tcb_attr` 把无害的被调方也挂上了） | 击杀 ✅ |
| V4 | 常量界判定把 `var` 也当常量（非常量界循环被跳过） | 通过 74、失败 1（`FV_VACUOUS_LOOP_BODY…`） | 击杀 ✅ |
| V5 | `validateNeverReturnOnly` 不再扫描函数体语句 | 通过 74、失败 1（`RC5 发散豁免与 -> never…FC-10`） | 击杀 ✅ |

另外试过一刀更粗的 V1'：Phase 2 接受任意 `assume`。这一刀导致 5 组失败，同样被击杀。5 刀全部被击杀，还原后用 `diff -r` 确认副本的 `compiler/src` 与待验提交一致。

## 4. 五维留出探针（[`2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes/`](./2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes/README.md)）

本单是验证器报告层的改动，五维按下面的方式映射。所有探针都在提交态实测，都用 `--deny-vacuous`，部分同时跑了 `--target-bits=32`。

| 维度 | 探针 | 实测 |
| :--- | :--- | :--- |
| 1 本作用域 | H01–H10、H13–H19、H23–H25 | 值域、多条 `requires`、切片 / `mut` 前缀、`BitVec`、`full` 档都报 `FV_VACUOUS_REQUIRES`；正常函数、循环内早退、有界内联、`@trusted` 语句都是 `checked`；`panic_free` 档和没有 `ensures` 的函数是 `skipped`；常量界循环不报；`??` 形式的 `requires` 没有误变成 `inconclusive` ✅ |
| 2 成员导入 | `pkg/src/main.jn` 的 `d2_member` | 跨模块调用在**基线上同样**失败关闭为 `unsupported`，所以 TCB 归因无法跨模块实测，登记为 **D481**（不阻塞本单） |
| 3 模块限定 | `pkg/src/main.jn` 的 `d3_qualified` / `d3_harmless` | 同上，基线 1:1 复现 |
| 4 同名异源 | 本模块的 `calc`（可满足）与 `axioms.calc`（永假） | 警告按 `fnKey` 精确归属：前者 `checked`，后者 `FV_VACUOUS_REQUIRES`，没有串扰 ✅ |
| 5 `.jni` / `.jn` 配对 | `axioms.jni` 的契约配 `axioms.jn` 的实现；H11/H12/H20–H22 的 `struct invariant` 加 `pub fn` 出入口 | `.jni` 侧的永假 `requires` 被检出；只有出口不变式的函数会触发检测；入口不变式与 `requires` 互斥、`mut self` 加切片加 `old` 的前缀组合都正确 ✅ |

补充 `-> never`（Q1=A）：H26 在语句位置调用 `-> never` 被调方，调用方干净地报 `FV_UNSUPPORTED_CONSTRUCT`（基线上是被调方自身就报不支持），没有内部崩溃。

## 5. 五项强制核查

1. **实测核对**：见 §1，没有把没跑的项写成实测。
2. **修法性质**：见 §2，全部是根本修法，没有补丁或临时措施。
3. **台账只追加**：本单交接单没有点名台账条目；验收线只**新增**了 `D481`（总览行加详情卡片），没有改写既有内容。
4. **熔断红线**：本单的健全性缺陷为 0；fuzz 为 0/0；没有硬红线项。
5. **运行期夹具**：本单没有新增 `jrt` 或差分运行期夹具；`E52` 用例全部经过 `jenny verify` 内置的静态检查前置（检查失败时报 `FV_STATIC_CHECK_FAILED`）。

## 需留意事项（告知）

1. **新登记 [`D481`](../ledger/compiler.md#d481)（⚪ 能力缺口，基线既有，与本单根因无关）**：`jenny verify` 对同包跨模块调用（成员导入 `f()` 和模块限定 `mod.f()`）一律报“找不到被调函数的模块索引记录”，调用方判为 `unsupported`。这与 MVP 设计 §1.2“支持跨模块调用”的口径不符。它失败关闭，不是健全性缺陷；`std` 进入 Phase 2 验证之前需要排期修复，否则跨模块的 TCB 归因和契约复用都没法用。
2. **RC5 按字面执行，保守不豁免**：发散循环**体内**或循环**之前**有不可达的早退 `return` 时（H06、H09），因为这个返回锚点的前驱路径不经过发散循环出口，所以判为非豁免 `FV_VACUOUS_NO_RETURN`，在 `--deny-vacuous` 下退出 1。这与设计附录 C 的 RC5 原文一致，任务日志 §2.3.1 也已列出；`std` 门禁打开 `--deny-vacuous` 后，这类写法需要删掉死分支才能放行。
3. **`FV_VACUOUS_LOOP_BODY` 会在死分支里的循环上报**（H07）：设计 1D#4 把 `reach_loop_body` 定义为“循环入口可达 ∧ `I ∧ cond`”，所以循环整体不可达时也会报，提示文案会写成“invariant 可能蕴含 !cond”。这只是提示，不进阻断集，但文案可能误导，后续可以考虑先查循环头是否可达再报。
4. **RC5 查询未决时的口径**：某个循环的 RC5 子查询返回 `unknown` 或超时，会导致它不进发散集合，警告按非豁免发出（会进 `--deny-vacuous` 阻断），同时 `vacuityStatus` 记为 `inconclusive`。这属于偏严的失败关闭，与“未决不静默放行”一致，在此记录口径。
5. **任务日志里有两处措辞与代码不符**（不影响行为）：§11.1 说 `VirStmt` 的 `assume` 新增了 `tcbCallee?` 字段，代码里没有；§9 说 `trusted_stmt` 条目“仍按 `fn.tcbEntries` 保守归因”，但代码只对 `unverified_ensures` 做机械归因。`trusted_stmt` 在 VIR 里降级为 `havoc`，不会引入路径约束，所以不归因是对的。
6. 本单没有对应的 `docs/plan/todo.md` `- [ ]` 待办，交接单也没有点名提案，所以没有做提案或待办的状态收尾。

## 流程摩擦

无。

## 结论

**已验收（根本）**。组件 1D 的两步空洞检测、RC5 机械豁免、TCB 机械归因、循环体检测、`--deny-vacuous` 退出码契约，以及 Q1=A 的 `-> never` 顶层返回支持，都按 `fv_hardening_and_contract_audit_design.md v2.1` 和交接单（含第 0 步核对的 9 条补充）落地。5 刀撤回变异全部被击杀，五维探针没有发现本单缺陷，`soundness_defects = 0`。
