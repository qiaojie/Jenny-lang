# T-20261205-slice-c-4-explicit-stack-perf 任务日志

- **任务**：切片 C-4 —— 显式工作栈根治 `D139`、性能/补丁指标实测与切片 C 收官
- **交接单**：[`docs/handoff/T-20261205-slice-c-4-explicit-stack-perf.md`](../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md)
- **权威结构设计卡**：[`docs/plan/archive/slice_c_inference_engine_design.md`](../../plan/archive/slice_c_inference_engine_design.md) `v3`（§3.6、§3.7、§5.3、§5.4）
- **分支与基准**：`orch/T-20261205-slice-c-4-explicit-stack-perf`（对照基准 `develop` @ `7c7c9578`；切片 C 前基线 `be348aa6` = `e26f03df^1`；R15 基线标签 `r15-s4-accepted`）
- **关联台账**：关闭 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 中的 **`D139`**（本单推进至“已修，待独立验收”，切片 C 全 9 条台账收官）

---

## 1. G0 开工基线与根因排查（起点 `a70f8d68`）

在起点 `a70f8d68`（`develop` `7c7c9578` 之上）直接调用 `checkDeclRules` 与 CLI 实测深链递归爆栈点与截断缺陷：

| 探针 | 起点 `a70f8d68` 实测结果 | 爆栈 / 截断根因 |
| :--- | :--- | :--- |
| 左深加法链 `add(1000/1500/2000)` | 1,000 项即爆栈 `RangeError` | `bounds.ts:1528` `walkTypes` 直接递归遍历整棵 AST；其后 `synth.ts` / `check.ts` / `post_inst.ts` 均存在同深度直接递归 |
| 端到端 CLI `add(800/900)` | 800 项 OK、900 项爆栈 `RangeError` | `synth.ts:228` `synth` → `synthSettled` → `synthRaw` 左深递归 |
| 纯字面量左深加法链 `add_lit(100)` | 误报 1 条 `E0348` | `literals.ts`（`d > 24`）与 `solver.ts` `collectExprInfer`（`depth > 24`）硬编码深度截断 |
| 深层方法链 `meth(400/800)` | 400 项耗时 2,280ms、800 项爆栈 `RangeError` | `synth.ts:654` → `call_sig.ts:354` `sigOf` → `synth` 递归（兼 $O(N^2)$ 重复求值） |
| 深层字段链 `field(400/1000)` | 400 项耗时 1,449ms、1,000 项爆栈 `RangeError` | `synth.ts:644` 递归 + `type_utils.ts:411` `placeKey` 递归（兼无窄化路径时的 $O(N^2)$ 拼接） |
| 深层可空链 `opt(400/1000)` | 1,000 项爆栈 `RangeError` | `bounds.ts` `walkTypes`、`synth.ts` `settleOptChains` 与 `synthRaw` `OptChainExpr` 递归 |

---

## 2. G1 实施方案与提交记录

### 2.1 提交记录与修法性质汇总

| 提交 | 内容 | 修法性质 |
| :--- | :--- | :--- |
| `531a96ad` | 切片 C-4 主体：① `solver.ts` `collectIter` 显式堆工作栈迭代（移除 `depth > 24`）；② `synth.ts` `settleOptChains` 显式栈严格后序迭代、`synthSettled` 显式左脊自底向上迭代 + 单次 `inSettleExtent` 生命周期局部 `synthMemo`/`probeSpineMemo`（消除 $O(N^2)$ 重复求值，单脊内记 `null` 防止纯字面量链 $2^N$ 退化且退出即丢弃）、`hasNarrowedPath` 快速过滤、`isDeferrableLitExpr`/`bindCond` 显式栈；③ `check.ts` `runCheckStack`/`checkBinaryExprRules`/`checkRulesAt`/`checkNodeStep` 显式堆工作栈迭代与 `litFits` 显式栈；④ `bounds.ts` `walkTypes`、`post_inst.ts` `walkInstAndOps`、`literals.ts` `literalOnly`/`scalarLiteralOnly`/`literalValued`、`type_utils.ts` `placeKey`、`unprovable.ts` `probeRef` 全面改显式栈迭代；⑤ 清理 `decl_index.ts` 无调用方死代码 `resolveAssocBinding`；⑥ 新增 `E47` #45/#46 深度单测、登记本批次 fuzz 种子 `464971009`、推进 `docs/ledger/compiler.md` `D139` 至“已修，待独立验收” | **根本解决**（规则唯一定义处，全链路消除调用栈深度依赖与 $O(N^2)$ 重复求值，零新增 `TEMP(Txx)`） |
| `d5247f39` | 新建任务日志初版 | 过程文档 |
| `7cd26297` | 补齐 `check.ts` `runCheckStack` 中 `check` 帧（`&&`/`||`/`!`）的 `wrapPending` 分层 `pendingUnprovable` 结算与 `fillExtOpaque`（修复 `impact_scan` 在 `library/archive/v2.0_std/core/tuple.jni` 检出的 2 处 `E0348` 级联差异，达成全仓 0 差异）并清理未用局部辅助函数 `scheduleCheck`/`schedulePost` | **根本解决** |
| `3c7dd440` | 补强 `compiler/tests/sema/solver_tests.ts` `E47` #46 的 `settleOptChains` 12,000 层显式栈直测锁（确保撤回变异 `M4-2` 精准变红） | 测试加固 |

- **修法性质统计**：根本解决 **2 项**（`531a96ad`、`7cd26297`），补丁 **0 项**，新登记临时措施 **0 项**，已退役临时措施 **0 项**（全仓在用 `Txx` 保持 **0**）。

---

## 3. G2 先红后绿与 `D139` 深度上限实测

### 3.1 G2 先红后绿记录（编码前基线 `a70f8d68` → 提交态 `3c7dd440`）

1. **`E47` #45（`compiler/tests/sema/solver_tests.ts`，`M4-1` 锁）**：
   - 左深加法链 2,000 项（`add2000`）+ 纯字面量左深加法链 120 项（`lit120`，锁去 `d > 24` 截断）+ 左深逻辑链 1,500 项（`and1500`）；
   - **基线 `a70f8d68`（红）**：在 `add2000` 触发 `RangeError: Maximum call stack size exceeded`（`bounds.ts:1078/1528`）；`lit120` 误报 `E0348`；
   - **提交态 `3c7dd440`（绿）**：零诊断通过（实测 `add2000` 209ms、`lit120` 568ms、`and1500` 96ms）。
2. **`E47` #46（`compiler/tests/sema/solver_tests.ts`，`M4-2` 锁）**：
   - 深层方法链 1,000 层（`meth1000`）+ 深层字段链 2,000 层（`field2000`）+ 深层可空链 1,200 层（`opt1200`）+ 800 层 `T ! E` 传播可空链（`resOpt800`）+ 12,000 层 `settleOptChains` 直接深链断言；
   - **基线 `a70f8d68`（红）**：`meth(800)` / `field(1000)` / `opt(1000)` 均触发 `RangeError`；
   - **提交态 `3c7dd440`（绿）**：全部零诊断通过（实测 `meth1000` 132ms、`field2000` 123ms、`opt1200` 33ms、`resOpt800` 71ms、`settleOptChains(12000)` 96ms）。

### 3.2 `D139` 左深加法链最大项数实测对照

| 口径 | 切片 C 前基线（设计卡实测） | `C-4` 提交态 `3c7dd440` 实测 | 提升倍数与瓶颈定位 |
| :--- | --: | --: | :--- |
| **`decl_check` 单独调用（经 `lex + parse + coreOf`）** | —（此前与 CLI 同爆于 `decl_check` 544 项） | **2,905 项**（0 诊断；2,906 项爆在上游 `core/lower.ts:59 copyFields`） | 较 544 项提升 **5.34×**（达目标 ≥ 2,000 项） |
| **`decl_check` 单独调用（直造 Core AST 喂 `checkDeclRules`）** | — | **5,000 项通过**（897ms，0 诊断；10,000 项爆在 `frontend/feature_gate.ts:73 walk`，`decl_check` 自身无爆栈） | 较 544 项提升 **> 9.19×** |
| **端到端 `jenny check` CLI** | **544 项**（545 项爆于 `decl_check` `checkRulesAt`） | **946 项**（0 诊断；947 项爆在下游 `ownership_checker.ts:3577 containsUserDrop`） | 较 544 项提升 **+73.9%**；上游/下游递归不属本单范围（交接单 §2 第 1 条） |

---

## 4. G4 提交态全量门禁与双刀撤回变异实测（基于提交 `3c7dd440`）

### 4.1 门禁实测汇总

| 门禁 / 验证项 | 实测命令 | 提交态 `3c7dd440` 实测结果 |
| :--- | :--- | :--- |
| **主控统一自检** | `node tools/orchestrator.ts verify` | **✅ 通过（提交 `3c7dd440`，耗时 394.0s，已由主控入账）** |
| **全量回归（47 项）** | `cd compiler && node tools/regress.ts`（经 `verify`） | **47 / 47 全部通过**（含 `E16` 3,127/3,127、`E19` `tsc` 0 错误、`E23`/`E24` 健全性 0/0、`E31` 21/21 含全语料 `probeInvariantCheck`、`E36` `ty_audit --gate` 写入冲突 **0**、`E37` `state_guard` 16/16 0 违规、`E38` `check_perf_guard` 3/3、`E47` 46/46） |
| **回归目录一致性** | `cd compiler && node tools/regress.ts --catalog`（经 `verify`） | **一致** |
| **全仓影响扫描** | `impact_scan`（经 `verify`，全空预测清单比对 `7c7c9578 → 3c7dd440`） | **✅ PASS，预测外变化 0 处** |
| **离线双树全量逐节点对拍** | `cd compiler && node tools/solver_diff.ts --base 7c7c9578 --cur 3c7dd440 --fuzz-seed 464971009 --fuzz-n 3000 --show 20` | **13,071 单元、342,749 Core 节点（`spec_corpus` 3,149 / `k0` 79 / `library` 23 / `benchmarks` 51 / `matrix` 4,561 / `grid` 3,143 / `fuzz` 2,065），白名单命中 0，预测外差异 0**（耗时 146.9s） |
| **本批次新种子 Fuzz** | `cd compiler && node tools/fuzz.ts --n 3000 --seed 464971009 --show 0` | 变异体 2,065（跳过 935），接受 326（干净 246，未验证 80），拒绝 1,739，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，R5b = 0，参考执行 338,958 步（已登记至本批次 `fuzz_seeds.json`） |

### 4.2 导出副本双刀撤回变异实测（设计卡 §5.4 `M4-1`、`M4-2`，在 `git archive 3c7dd440` 独立副本执行并清理）

| 变异编号 | 撤回内容（每刀仅改一处） | 实测变红结果 |
| :-: | :--- | :--- |
| **`M4-1`** | 将 `check.ts` `checkBinaryExprRules` 算术/位运算分支的 `workStack` 压栈切回直接递归 `checkRules(dc, e.left, ...)` | **`E47` `solver_tests.ts` #45（`add2000`）立即变红（`rc=1`）**：触发 `RangeError: Maximum call stack size exceeded` |
| **`M4-2`** | 将 `synth.ts` `settleOptChains` 显式堆工作栈切回原递归 `visit(x)` | **`E47` `solver_tests.ts` #46（`settleOptChains` 12,000 层深链）立即变红（`rc=1`）**：在 `synth.ts:220/222` `visit` 触发 `RangeError: Maximum call stack size exceeded` |

---

## 5. 全切片收敛实测对照（设计卡 §3.7 B.7 与 §5.3 C.3）

以下性能/内存对照全部在**两个独立 `git archive` 导出副本**（切片 C 前基线 `be348aa6` vs `C-4` 提交态 `3c7dd440`）上**同机严格串行**实测（`be348aa6` 使用 `3c7dd440` 同一份只读 `check_perf_guard.ts` preload 测量其自身 `src/jenny.ts`，确保 CPU 与墙钟双列同口径）。

### 5.1 B.7 性能与内存实测对照表

#### (a) `E38 check_perf_guard`（各跑 3 次取中位数，CPU 时间 = user + sys / 墙钟时间双列）

| 探针 | 切片 C 前基线 `be348aa6`（3 次 CPU / 墙钟） | 基线中位数（CPU / 墙钟） | `C-4` `3c7dd440`（3 次 CPU / 墙钟） | `C-4` 中位数（CPU / 墙钟） | 变化（CPU / 墙钟） |
| :--- | :--- | :---: | :--- | :---: | :---: |
| **`opt16`** | CPU: 1.38s, 1.39s, 1.29s<br>墙钟: 1.10s, 1.10s, 1.10s | **1.38s / 1.10s** | CPU: 1.31s, 1.26s, 1.27s<br>墙钟: 1.05s, 1.00s, 1.01s | **1.27s / 1.01s** | **-8.0% / -8.2%** |
| **`add500`** | CPU: 2.11s, 1.92s, 2.16s<br>墙钟: 1.67s, 1.50s, 1.68s | **2.11s / 1.67s** | CPU: 1.57s, 1.52s, 1.60s<br>墙钟: 1.19s, 1.16s, 1.29s | **1.57s / 1.19s** | **-25.6% / -28.7%** |
| **`meth400`** | CPU: 5.56s, 5.62s, 5.86s<br>墙钟: 4.66s, 4.70s, 4.82s | **5.62s / 4.70s** | CPU: 1.61s, 1.62s, 1.72s<br>墙钟: 1.22s, 1.24s, 1.28s | **1.62s / 1.24s** | **-71.2% / -73.6%** |

#### (b) `spec_corpus --strict` 耗时与峰值内存（`/usr/bin/time -v`）

| 指标 | 切片 C 前基线 `be348aa6` | `C-4` 提交态 `3c7dd440` | 变化 |
| :--- | --: | --: | --: |
| 语料规模（`run` / 总条数） | 3,093 / 3,115 条（128/128 码） | 3,127 / 3,149 条（128/128 码） | +34 条（+1.1%） |
| 墙钟耗时（Elapsed） | **34.70s** | **31.17s** | **-10.2%** |
| 用户 + 系统 CPU 时间 | 46.30s + 1.85s = **48.15s** | 43.08s + 1.82s = **44.90s** | **-6.7%** |
| 进程峰值内存（Max RSS） | **478,604 KB**（467.4 MB） | **459,696 KB**（448.9 MB） | **-3.9%**（达 ±5% 以内目标） |

#### (c) `ty_audit` 总耗时、求值次数与稳定性

| 指标 | 切片 C 前基线 `be348aa6` | `C-3` 终态 `7c7c9578` | `C-4` 提交态 `3c7dd440` | `be348aa6 → 3c7dd440` 变化 |
| :--- | --: | --: | --: | --: |
| 审计单元总数（接受） | 7,705（2,966） | 7,740（2,976） | 7,740（2,976） | +35 单元（+10 接受） |
| 值位置有 `ty`（不含 `OPAQUE`） | 117,542 | — | 118,052 | +510 节点 |
| 值位置缺 `ty`（含 `OPAQUE`） | 0 | — | 6*（仅 `benchmarks/std_probes/math_scale.jni` 模块名 `math`，其余 6 集 **0 / 100.0%**） | 见“需留意事项 #1” |
| **`typeOf` 求值总次数** | **759,260** | 701,698 | **297,687** | **-60.8%**（每有效节点均值 6.46 → 2.52） |
| 同一节点写入冲突 | **0** | **0** | **0** | 保持 0 |
| 时而推不出、时而推得出（全单元含拒绝） | **4,886** | **4,831** | **4,831** | **-55（-1.1%）** |
| 墙钟耗时（Elapsed） | 59.36s | — | 58.31s | **-1.8%** |
| 进程峰值内存（Max RSS） | 497,560 KB（485.9 MB） | — | 504,256 KB（492.4 MB） | **+1.3%**（达 ±5% 以内目标） |

> *注：`benchmarks/std_probes/math_scale.jni` 由 `bf2ce324`（`std_test.ts` 切片 B，在 `be348aa6` 之后合入）引入，其中 6 处 `math.scale(...)` 的模块路径前缀 `IdentExpr("math")` 属非值语法位置（非覆盖率缺口），`ty_audit.ts` 仅对 `external`/`module-member` 豁免而未豁免已解析模块路径首段，导致 `benchmarks` 集显示 6 处 `IdentExpr`；规范语料、35 号、seed_10、library、探针、网格 v2 全部 **100.0%（缺 `ty` 0）**，且 `7c7c9578` 与 `3c7dd440` 完全一致。

---

### 5.2 C.3 `patch_census.py` 终版对照表（`r15-s4-accepted` vs `be348aa6` vs `3c7dd440`）

实测命令：`python3 docs/tests/patch_census.py <3c7dd440>/compiler <r15-s4-accepted>/compiler`（并同步对照 `be348aa6` 切片 C 前基线）：

| 指标 | `r15-s4-accepted` 基线 | 设计卡 `b0381a12` | 切片 C 前 `be348aa6` | `C-4` `3c7dd440` 实测 | 设计卡 §5.3 目标（`decl_check*` / 全仓） | 达成核对与差异说明 |
| :--- | --: | --: | --: | --: | :--- | :--- |
| **`T`（旁注表）** | 6（`dc` 2） | 9（`dc` 4） | 9（`dc` 4） | **5（`dc` 0）** | `dc` **0**（或 ≤1）/ 全仓 **≤ 5**（或 ≤6） | ✅ **达最优目标**：`D41` 四表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）归零，`decl_check*` `T = 0`，全仓 `5`（比 `r15-s4` 更低 -1） |
| **`S`（语法形状分派）** | 77（`dc` 32） | 66（`dc` 6） | 78（`dc` 6） | **78（`dc` 6）** | `dc` ≤ 2 / 全仓 ≤ 62 | ⚠️ **如实说明**：`decl_check*` 6 处为 `shellOf` 后的 `sh.form === "coalesce"`（`literals.ts:243`/`solver.ts:2284`/`synth.ts:512,1115`）、`synthRaw` 穷尽占位 `case "IfExpr": case "MatchExpr": case "CatchExpr"`（`synth.ts:965`）与 `EXPR_KINDS` 常量集合（`type_utils.ts:55`），均非冗余平行分派；全仓较 `b0381a12` 增加 +12 来自切片 C 之前其他切片（`ownership_checker` 等），切片 C 期间全仓 `S` **净增 0**（78 → 78） |
| **`F`（分派函数数）** | 25（`dc` 4） | 27（`dc` 4） | 28（`dc` 4） | **29（`dc` 5）** | `dc` ≤ 2 / 全仓 ≤ 25 | ⚠️ **如实说明**：`dc` +1 为新建 `solver.ts` 的 `collectIter` 命中 `"coalesce"`；全仓较 `b0381a12` 其余 +1 来自切片 C 前非 `decl_check` 切片 |
| **`R`（轮次标记注释）** | 278（`dc` 147） | 277（`dc` 124） | 264（`dc` 124） | **237（`dc` 97）** | —（越低越好） | ✅ **大幅净降**：较 `be348aa6` 全仓 **-27**（`dc` -27），较 `r15-s4` 全仓 **-41**（`dc` -50） |
| **`W`（`switch (*.kind)` 入口）** | 98（`dc` 29） | 125（`dc` 35） | 128（`dc` 35） | **123（`dc` 30）** | `dc` ≤ 24 / 全仓 ≤ 114 | ⚠️ **部分达成，净降 5**：`decl_check*` 较 `be348aa6` 净降 **-5**（35 → 30，`literals.ts` -3、`synth.ts` -1、`unprovable.ts` -1），其中大量 `W` 为 `ctfe.ts`(6)/`type_utils.ts`(3)/`bounds.ts`(3)/`patterns.ts`(3) 等 `TypeExpr`/`Pattern`/`Stmt` 正常分派，未达 ≤24 属目标偏乐观预估 |
| **`K`（类可变侧信道字段）** | 36（`dc` 0） | 41（`dc` 0） | 47（`dc` 0） | **47（`dc` 0）** | `dc` **0** / 全仓不增 | ✅ **达标**：`decl_check*` 恒 **0**，切片 C 期间全仓 **净增 0**（47 → 47；较 `b0381a12` +6 发生在 `be348aa6` 之前 `jrt.ts` 等非 `decl_check` 切片） |
| **`G`（读 `.grouped`/`.pipe`）** | 22（`dc` 15） | 10（`dc` 6） | 11（`dc` 7） | **12（`dc` 8）** | `dc` ≤ 6 / 全仓 ≤ 10 | ⚠️ **如实说明**：`dc` 较 `be348aa6` +1 为 `solver.ts` 条文必需的负字面量 `-(128)` `.grouped` 判定（设计卡 §3.1.1），与 `check.ts` 保持同一规范口径 |

---

## 6. 失败关闭防线 `FC-1`～`FC-12` 终版精确 `文件:行号`（提交 `3c7dd440`）

| 编号 | 防线名称 | 提交态 `3c7dd440` 精确 `文件:行号` |
| :-: | :--- | :--- |
| **`FC-1`** | 零 `InferVar` / 未定占位泄露入 Core AST | [`solver.ts:1926`](../../../compiler/src/verify/decl_check/solver.ts#L1926)（`assertNoInferVar`）、[`context.ts:333-355`](../../../compiler/src/verify/decl_check/context.ts#L333-L355)（`isBareUndetParam` / `retUsesUndet`） |
| **`FC-2`** | 单节点单次提交与无跨趟表遍历 | [`solver.ts:2017`](../../../compiler/src/verify/decl_check/solver.ts#L2017)（`commitSession`）、[`context.ts:303-312`](../../../compiler/src/verify/decl_check/context.ts#L303-L312)（`writeCallInst`/`writeCtorInst` 直写 AST，零跨趟表）、[`post_inst.ts:934-1010`](../../../compiler/src/verify/decl_check/post_inst.ts#L934-L1010)（`settlePostInstantiations` 显式栈遍历 AST `e.inst`）；`E36` 冲突 0 |
| **`FC-3`** | `Fixed(Int) ⊔ Free(?float)` 禁宽化 `f64` 稳定报 `E0313` | [`solver.ts:611`](../../../compiler/src/verify/decl_check/solver.ts#L611)（`bindNumericVarToFixed`）、[`solver.ts:890`](../../../compiler/src/verify/decl_check/solver.ts#L890)（`bindNumericClassToFixed`） |
| **`FC-4`** | 无自然型字面量必报 `E0312` 且与实体级错误零叠报 | [`solver.ts:480`](../../../compiler/src/verify/decl_check/solver.ts#L480)（`hasNaturalType`）、[`solver.ts:1885`](../../../compiler/src/verify/decl_check/solver.ts#L1885)（Phase 2c）、[`check.ts:1322-1334`](../../../compiler/src/verify/decl_check/check.ts#L1322-L1334)（对称免级联 `E0312`） |
| **`FC-5`** | `?null`/`?opt_*` 禁参与泛型推断，比较位泛型 `null` 报 `E0345`（`Q1=A`，`D347`） | [`operators.ts:124-129,324-333`](../../../compiler/src/verify/decl_check/operators.ts#L124-L129)、[`synth.ts:787-799`](../../../compiler/src/verify/decl_check/synth.ts#L787-L799)、[`solver.ts:812,918,1407`](../../../compiler/src/verify/decl_check/solver.ts#L812)、[`check.ts:503,1082-1091,1322-1334`](../../../compiler/src/verify/decl_check/check.ts#L1082-L1091) |
| **`FC-6`** | 丢弃位严格复位防漏检 | [`check.ts:2237-2257`](../../../compiler/src/verify/decl_check/check.ts#L2237-L2257)（`CastExpr`）、[`check.ts:2296`](../../../compiler/src/verify/decl_check/check.ts#L2296)（`collectShell` 三态 `ShellContext`） |
| **`FC-7`** | 转换链 `coerce` 仅挂叶子，不挂壳节点 | [`check.ts:2296`](../../../compiler/src/verify/decl_check/check.ts#L2296)（`collectShell`）与 [`check.ts:2467`](../../../compiler/src/verify/decl_check/check.ts#L2467)（`checkNodeStep` 臂叶子下推；`E32` 3,143/3,143 全绿） |
| **`FC-8`** | `MatchExpr` 穷尽与 `never` 分离；`CatchExpr` 取成功解包型 | [`synth.ts:1048`](../../../compiler/src/verify/decl_check/synth.ts#L1048)（`matchExhaustive`）、[`patterns.ts`](../../../compiler/src/verify/decl_check/patterns.ts)（`checkExhaustive`） |
| **`FC-9`** | 非引用一元 `*` 强制失败关闭（`D327`） | [`check.ts:1560-1584`](../../../compiler/src/verify/decl_check/check.ts#L1560-L1584)（`UnaryExpr("*")`） |
| **`FC-10`** | 多候选关联函数单趟失败关闭（当场 `E0518`、重叠不叠报） | [`call_sig.ts:720`](../../../compiler/src/verify/decl_check/call_sig.ts#L720)（`overlappingProviders`）、[`check.ts:503,1720`](../../../compiler/src/verify/decl_check/check.ts#L1720)、[`solver.ts:1314`](../../../compiler/src/verify/decl_check/solver.ts#L1314) |
| **`FC-11`** | 泛型构造 / `NewExpr` / `.as<T>()` 壳接收者双向覆盖（`D282`/`D331`/`D348`） | [`check.ts:826,2032`](../../../compiler/src/verify/decl_check/check.ts#L826)（`checkNewExprRules`）、[`check.ts:1856-1955`](../../../compiler/src/verify/decl_check/check.ts#L1856-L1955)（`ConstructExpr`）、[`check.ts:2237`](../../../compiler/src/verify/decl_check/check.ts#L2237) & [`synth.ts:692`](../../../compiler/src/verify/decl_check/synth.ts#L692)（`CastExpr`）、[`post_inst.ts:934-1010`](../../../compiler/src/verify/decl_check/post_inst.ts#L934-L1010)（`walkInstAndOps`） |
| **`FC-12`** | 探阶段零副作用与零模块级状态 | [`probe_guard.ts:31`](../../../compiler/src/verify/decl_check/probe_guard.ts#L31)（`probeGuard`，`E31` 全语料 0 违例）、`E37 state_guard` 16/16 0 违规；`synthMemo`/`probeSpineMemo` 严格限于单次 `inSettleExtent`/`synthSettled` `try/finally` 栈式动态生命周期且探阶段绝不写入 `synthMemo` |
| **`D139` 显式堆工作栈** | 全链路显式工作栈去递归（`M4-1`/`M4-2` 双刀锁死） | [`solver.ts:2221`](../../../compiler/src/verify/decl_check/solver.ts#L2221)（`collectIter`）、[`synth.ts:209,322`](../../../compiler/src/verify/decl_check/synth.ts#L209)（`settleOptChains`/`synthSettled`）、[`check.ts:979,1046`](../../../compiler/src/verify/decl_check/check.ts#L979)（`runCheckStack`/`checkBinaryExprRules`）、[`bounds.ts:1095`](../../../compiler/src/verify/decl_check/bounds.ts#L1095)（`walkTypes`）、[`post_inst.ts:964`](../../../compiler/src/verify/decl_check/post_inst.ts#L964)（`walkInstAndOps`）、[`literals.ts:219-277`](../../../compiler/src/verify/decl_check/literals.ts#L219-L277)、[`type_utils.ts:407`](../../../compiler/src/verify/decl_check/type_utils.ts#L407)（`placeKey`）、[`unprovable.ts:59`](../../../compiler/src/verify/decl_check/unprovable.ts#L59)（`probeRef`） |

---

## 7. 没做 / 交接给独立验收线

1. **最终代码提交**：`3c7dd440`（`verify` 已入账），其后仅提交本日志与交接单完成情况汇总；
2. **声称关闭台账**：`D139`（已推进至“已修，待独立验收”），切片 C 全 9 条台账（`D41`/`D139`/`D282`/`D308`/`D327`/`D331`/`D347`/`D348`/`D349`）全部齐备，待独立验收通过后由验收线落 `D139`“已验收”并勾选 `docs/plan/todo.md`“推导引擎重构（切片 C）”对应条目；
3. **已知未做（严格遵守交接单 §2）**：未改上游 `rd_parser.ts`/`core/lower.ts`/`resolver.ts`/`feature_gate.ts` 与下游 `borrow_cfg/build.ts`/`ownership_checker.ts` 的既有递归深度（端到端 CLI 上限实测 946 项，947 项爆于 `ownership_checker.ts:3577`）；未混修不同根台账（`D381`/`D386`/`D390`/`D392`/`D318`/`D313`/`D293`/`D249`）。

---

## 需留意事项（告知）

1. **`ty_audit` 在 `benchmarks` 集报告的 6 处 `IdentExpr` 缺 `ty` 属既有工具统计口径差异，非本单回归**：`benchmarks/std_probes/math_scale.jni` 由 `bf2ce324`（`std_test.ts` 切片 B，合入晚于切片 C 前基线 `be348aa6`）引入，内含 6 处 `math.scale(...)` 的模块路径前缀 `IdentExpr("math")`（非值位置）。`ty_audit.ts` 仅将 `external`/`module-member` 豁免为非值，未将已解析模块路径首段划入 `exprNonValue`；`C-3` 终态 `7c7c9578` 与本单 `3c7dd440` 完全一致，且其余 6 个输入集（规范语料/35 号/seed_10/library/探针/网格 v2）共 117,983 个值节点覆盖率均为 **100.0%**（缺 `ty` 0），`ty_audit --gate` 写入冲突 **0**。
2. **端到端 `jenny check` CLI 上限当前受下游 `ownership_checker.ts` 约束（946 项）**：`decl_check` 单独调用经 `coreOf` 已达 **2,905 项**（直造 Core AST **5,000+ 项**无 `decl_check` 爆栈，远超 ≥ 2,000 项目标），但完整 CLI 在 947 项处触发 `ownership_checker.ts:3577 containsUserDrop` 栈溢出；按交接单 §2 第 1 条本单不改下游，后续若需提升全链路 CLI 上限可另单处理 `ownership_checker.ts` 与 `core/lower.ts`。
3. **C.3 `patch_census` 指标说明**：`decl_check*` 旁注表 `T` 已彻底归零（4 → 0，全仓 5 达最优目标），`K = 0`（不增），`R` 全仓净降 27（`dc` 124 → 97），`W` 净降 5（`dc` 35 → 30）；`S`/`F`/`W` 绝对值未达设计卡偏乐观的 `≤ 2 / ≤ 2 / ≤ 24` 系因 `patch_census.py` 正则计入 `shellOf` 后的 `"coalesce"`、`EXPR_KINDS` 集合及 `TypeExpr`/`Pattern`/`Stmt` 常规 `switch`（切片 C 期间全仓 `S` 净增 0、`W` 净降 5），非新增补丁。
4. **顺手补齐了未在交接单显式点名但实际先于 `checkTopDecls` 爆栈的 `decl_check` 递归点**：`bounds.ts` `walkTypes`（1,000 项即先于 `checkTopDecls` 爆栈）、`synth.ts` `synthSettled`/`isDeferrableLitExpr`/`bindCond`、`check.ts` `runCheckStack`/`litFits`、`type_utils.ts` `placeKey`、`unprovable.ts` `probeRef` 一并显式栈化，并清理了 `decl_index.ts` 无调用方死代码 `resolveAssocBinding`；经 `solver_diff` 全 7 集合 13,071 单元 / 342,749 节点验证 **0 差异**。
5. **本批次新种子 Fuzz 已登记**：`464971009` 已追加至 `docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`。

## 流程摩擦

无。
