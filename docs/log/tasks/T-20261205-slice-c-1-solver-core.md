# 任务日志：`T-20261205-slice-c-1-solver-core`（切片 C-1：局部双向约束求解器底座、单测 `E47` 与离线双树对拍工具）

- **交接单：** [`docs/handoff/T-20261205-slice-c-1-solver-core.md`](../../handoff/T-20261205-slice-c-1-solver-core.md)
- **权威结构设计卡：** [`docs/plan/slice_c_inference_engine_design.md`](../../plan/slice_c_inference_engine_design.md) `v3`（`0c416d2d`）
- **所属批次：** [`B-20261205-slice-c-solver`](../../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 1 / 4 单，串行，`step0_required: false`）
- **工作分支：** `orch/T-20261205-slice-c-1-solver-core`
- **基准提交：** `c4863fdd`（`merge-base develop HEAD` = `1182a735`）
- **当前状态：** 🔎 自检通过，待独立验收
- **关联台账：** 无需更新台账（本单为底座铺垫，不关闭任何既有台账，不引入临时措施）。
- **落地的提案：** 无。
- **G0 基线实测：**
  - `node --version`：`v26.12.1`；
  - `cd compiler && npm run typecheck`：退出码 `0`（0 错误）；
  - 工作区干净，分支 `orch/T-20261205-slice-c-1-solver-core`。

---

## 1. 实施计划与选型说明（G1）

1. **新建 `compiler/src/verify/decl_check/solver.ts`**（不接入现行 `check.ts`/`synth.ts`/`call_sig.ts` 主流程，零既有检查行为变化）：
   - 完整实现设计卡 §3.1–§3.2 数据结构与求解核：`InferTy`、`InferVarKind`（`int` / `float` / `null` / `opt_int` / `opt_float` / `general`）、`hasNaturalType` 门控谓词、10 种封闭约束（`Equal` / `Compat` / `Join` / `PeerEq` / `Coalesce` / `Shift` / `InstCall` / `InstCtor` / `TypeSetLit` / `LiteralCheck`）、Union-Find 路径压缩、对称 `unifyJoin`（表 1 全部组合 + 规则 N + 规则 P）、Phase 2a 定点求解 → Phase 2b 整侧 `hasNaturalType` 门控兜底 → Phase 2c 未解失败关闭（`E0312`/`E0345`/`E0518` 且 `errored = true` 不叠报）→ Phase 2d `zonk()` 消解与 `commitSession()` 一次性写入。
   - **会话内节点映射选型（设计卡 §2.2 / §5.3 如实登记）**：选用紧凑线性数组 `slots: ExprSlot[]` 按收集顺序记录 `(expr, ty)` 并在 `commitSession` 中顺序 `zonk` 回写，选型依据是单语句场景下的 $O(N)$ 顺序内存局部性与避免每条语句分配哈希表开销；`SolveSession` 为纯数据对象接口（零类可变侧信道字段 `K = 0`），严格零模块级可变状态（`FC-12` / `E37` 安全）。
   - **叶子错误状态追踪**：每个 `null`/数值字面量叶子分配独立 `VarId`，合流态（`?null`/`?opt_int`/`?opt_float`）以 `nullVars: readonly VarId[]` / `numVars: readonly VarId[]` 索引原始叶子 `VarNode`，直接通过 `VarNode.errored` 实现 $O(1)$ 去重防叠报。
2. **新建求解器单测 `compiler/tests/sema/solver_tests.ts` 并顺延登记为 `E47`**：
   - 在 `compiler/tools/regress.ts` 顺延登记 `E47`（接在 `E46` 之后），同步更新 `docs/design/specs/tests/regression_catalog.md` §1。
3. **新建离线双树逐节点对拍工具 `compiler/tools/solver_diff.ts`**：
   - 只读 CLI 工具，在独立子进程分别加载 `--base <ref|dir>`（`git archive` 导出副本）与 `--cur <ref|dir|WORKTREE>` 各自编译器，逐单元、逐 Core AST 节点比对规范化 `e.ty`/`e.coerce`/`e.inst`/`e.ext`、`ForStmt.{iterFn,itemTy,secondTy}`、`CatchExpr.binderTy`、`PatternLiteral.ty` 及完整诊断多重集（文件、行、列、码、条数）；
   - 覆盖 `spec_corpus`、35 号 K0 语料、`library/`、`benchmarks/`、`SH/` 88 格 + `E28`/`E29`（经 `soundness_matrix.ts --emit-units=` 生成）、`E32` 转换网格 v2（经 `2026-11-06_conversion_grid_v2.py` 生成）及可选 `--fuzz-seed <n>`（经 `fuzz.ts --emit-units=` 生成）；支持白名单配置与精确退出码（白名单外任一差异返回 `1`，零差异返回 `0`，参数/进程异常返回 `2`）。

---

## 2. G2 先红实测

在 `compiler/src/verify/decl_check/solver.ts` 创建前先编写 `compiler/tests/sema/solver_tests.ts`（覆盖并查集、表 1 交换律/结合律、容器嵌套、`hasNaturalType`、14 格约束模型 `r01`～`r10` 与 `s01`～`s04`、`D349`、`FC-5`/`D347`、`InstCall`/`InstCtor`/`D116`/`FC-10`/`Shift`、`TypeSetLit`/`D308`、`FC-1`/`FC-2`/`FC-12`），实测：
- 命令：`cd compiler && node tests/sema/solver_tests.ts`
- 结果：退出码 **`1`**（`ERR_MODULE_NOT_FOUND: compiler/src/verify/decl_check/solver.ts`，32 项待测项全红；实现后补充第 33 项 `solver_diff compareSnaps` 含 `M1-4` 白名单/差异断言，共 33 项全绿）。

---

## 3. 做了什么与提交清单

- **实现提交：** `9482757a`（`[agy-code] feat(compiler): 切片 C-1 求解器底座（solver.ts）、单测（E47）与离线双树对拍工具（solver_diff.ts）——solver_tests 33/33、solver_diff 10971单元/306516节点零差异、tsc 0错误、E37/catalog 一致`）
  - 新增 [`compiler/src/verify/decl_check/solver.ts`](../../../compiler/src/verify/decl_check/solver.ts)（局部双向约束求解器完整底座，暂不接入生产检查主流程）
  - 新增 [`compiler/tests/sema/solver_tests.ts`](../../../compiler/tests/sema/solver_tests.ts)（33 项单测，登记为 `E47`）
  - 新增 [`compiler/tools/solver_diff.ts`](../../../compiler/tools/solver_diff.ts)（离线双树逐节点对拍 CLI 工具）
  - 修改 [`compiler/tools/soundness_matrix.ts`](../../../compiler/tools/soundness_matrix.ts)（新增只读 `--emit-units=<path>` 输出矩阵单元 JSONL，零改动既有门禁）
  - 修改 [`compiler/tools/fuzz.ts`](../../../compiler/tools/fuzz.ts)（新增只读 `--emit-units=<path>` 输出确定性变异体单元 JSONL，零改动既有门禁）
  - 修改 [`compiler/tools/regress.ts`](../../../compiler/tools/regress.ts)（顺延登记 `E47`）
  - 修改 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)（§1 新增 `E47` 登记行，同步 `E1–E47` 分母说明）
- **日志与交接汇总提交：** 本次 `docs(tasks)` 提交（更新本日志与交接单 `## 完成情况汇总`）。

### 修法性质与 `patch_census.py` 实测（`9482757a` 导出副本 vs 基准 `1182a735` 导出副本）

| 变更项 | 修法性质 | 理由 |
| :--- | :---: | :--- |
| 求解器底座 `solver.ts` + 单测 `E47` + 离线对拍 `solver_diff.ts` | **根本** | 按已验收设计卡 `v3` 建立单一局部双向约束求解器真值源，零平行实现、零 `TEMP(Txx)` 临时债、零生产期双跑开关 |

实测命令：`python3 docs/tests/patch_census.py "$W/cur/compiler" "$W/base/compiler"`

| 文件 | S | F | T | R | W | K | G |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| `verify/decl_check/solver.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 1（+1） |
| **全仓合计** | 78 | 28 | 9 | 264 | 128 | 45 | 12（+1） |

- `S/F/T/R/W/K` 全部 **+0**；唯一 `G +1` 为 `solver.ts` `freshIntVar` 处依规范 `core/01 §1.1 #3` 读取 `!litExpr.grouped` 区分 `-128` 与 `-(128)`。
- 新增临时措施：0；已退役临时措施：0。

---

## 4. 失败关闭防线核对表（设计卡 §4，基于提交 `9482757a` 实测行号）

| 编号 | 适用范围 | 实现落点（`文件:行号`） | 核对结论 |
| :-: | :--- | :--- | :--- |
| **`FC-1`** | 零 `InferVar` 泄露入 Core AST | [`solver.ts:1838-1851`](../../../compiler/src/verify/decl_check/solver.ts)（`assertNoInferVar`）、`:1901-1905`（`zonk`）、`:1932-1942`（`commitSession` 写入前断言） | ✅ 命中任何内部推断构造器即抛内部错误 |
| **`FC-2`** | 单节点单次提交冲突检测 | [`solver.ts:1944-1951`](../../../compiler/src/verify/decl_check/solver.ts)（`commitSession` 比较 `prev` 与 `tyEquals(prev, item.ty)`） | ✅ 写入不同规范化类型立即中止抛内部错误 |
| **`FC-3`** | `Fixed(Int) ⊔ Free(?float)` 禁宽化 `f64` | [`solver.ts:618-623`](../../../compiler/src/verify/decl_check/solver.ts)（`bindNumericVarToFixed` 浮点遇 `INT_RANGES` 直报 `E0313`）、`:528-531`（类型集整型候选报 `E0313`） | ✅ 两序均直接报 `E0313`，绝不宽化 `f64` |
| **`FC-4`** | 无自然型字面量必报 `E0312` 且零叠报 | [`solver.ts:459-470`](../../../compiler/src/verify/decl_check/solver.ts)（`hasNaturalType`）、`:1739-1776`（Phase 2b 门控绝不默认化无自然型侧与受保护 `opt_*` 成员）、`:1797-1820`（Phase 2c 仅对未置 `errored` 的残余无自然型叶子报 `E0312`） | ✅ `r04`～`r06` 精确 `E0312 ×2`，`r07`/`r08`/`s01`/`s02`/`D347` 零叠报 `E0312` |
| **`FC-5`** | `?null`/`?opt_*` 禁绑 `generic_param`（含 `D347`） | [`solver.ts:791-798`](../../../compiler/src/verify/decl_check/solver.ts)（`unifyTwoFreeVars`）、`:1317-1330`（`stepInstCall`）、`:1473-1481`（`stepInstCtor`） | ✅ 禁止绑定/自绑定 `?T`，报 `E0345`（附 `NULL_ARG_FIX`）并置 `errored = true` |
| **`FC-10`** | 多候选关联函数单趟失败关闭 | [`solver.ts:1224-1266`](../../../compiler/src/verify/decl_check/solver.ts)（`stepInstCall` 筛选唯一 `implId`，最终结算非重叠报 `E0518`，重叠不叠报） | ✅ 不依赖 `assocAmbig` 延迟表 |
| **`FC-12`** | 零模块级可变状态 + 探阶段零副作用 | [`solver.ts:238-248`](../../../compiler/src/verify/decl_check/solver.ts)（`createSolveSession` 仅在调用栈分配）、`:1944`（经 `effect()` 唯一出口写入） | ✅ `E37 state_guard` 0 违规，`probeBegin()` 期间零 AST 写入 |

注：`FC-6`、`FC-7`、`FC-8`、`FC-9`、`FC-11` 属生产接入阶段防线（`C-2` / `C-3`）。

---

## 5. 验证实测与撤回变异（G4，提交态 `9482757a`）

### 5.1 核心命令与门禁实测

| 检查项 | 命令 | 实测结果 | 退出码 |
| :--- | :--- | :--- | :-: |
| 求解器底座单测（`E47`） | `cd compiler && node tests/sema/solver_tests.ts` | **33 / 33 通过** | `0` |
| 类型检查（`E19`） | `cd compiler && npm run typecheck` | `tsc 0 错误` | `0` |
| 模块级状态守卫（`E37`） | `cd compiler && node tools/state_guard.ts` | `src` 16/16、`runtime` 0/0 一致；自检 27/27 通过 | `0` |
| 覆盖校验（`--catalog`） | `cd compiler && node tools/regress.ts --catalog` | 出处 314 个 ID，清单 314 个 ID，一致 | `0` |
| 离线双树全集对拍 | `cd compiler && node tools/solver_diff.ts --base 1182a735` | **10,971 单元**（`spec_corpus` 3,115、`k0` 79、`library` 23、`benchmarks` 50、`matrix` 4,561 [含 `SH/` 88 格 + `E28` + `E29`]、`grid` 3,143），**306,516 Core 节点**，白名单命中 0，**预测外差异 0**（耗时 320.1s） | `0` |
| 离线双树 `--fuzz-seed` 冒烟 | `cd compiler && node tools/solver_diff.ts --base 1182a735 --sets fuzz --fuzz-seed 1 --fuzz-n 20` | 14 单元，210 Core 节点，预测外差异 **0**（耗时 4.1s） | `0` |
| `E16x` 跨序交叉校验 | `cd compiler && node tools/spec_corpus.ts --cross-check` | 3,115 条 × 5 遍差异 **0**（290.2s） | `0` |
| 导出副本全量回归（`9482757a`） | `git archive HEAD` 副本上 `cd compiler && node tools/regress.ts` | **46 / 47 项通过**（`E1`～`E37`、`E39`～`E47` 全部通过；仅 `E38 检查耗时守卫` 因本 2 核宿主机同期并行批次 CPU 争抢 `load average: 5.59～6.45` 出现墙钟抖动，详见下方基线对照） | `1`（仅 `E38` 宿主机负载抖动） |
| `E38` 同负载基线对照 | 导出副本 `1182a735` vs 当前树 `node tools/check_perf_guard.ts`（`load=5.55～5.59`） | 基准 `1182a735`：`opt16 2.61s / add500 4.34s / meth400 13.53s`（2/3 超阈值，exit 1）；当前树：`opt16 2.61s / add500 3.48s / meth400 9.93s`（2/3 超阈值，exit 1），证实抖动 100% 源于宿主机并发负载且本单零触及生产检查器 | 对照一致 |
| 文档体检 | `node compiler/tools/docs_audit.ts --all` | 核心文档失效链接 0 个，体积全在上限内 | `0` |

### 5.2 导出副本 4 刀撤回变异实测（设计卡 §5.4 `M1-1`～`M1-4`）

全部在 `git archive HEAD`（`9482757a`）临时导出副本上执行，工作区零污染：

| 撤回刀 | 单点变异内容 | 实测结果 |
| :-: | :--- | :--- |
| **`M1-1`** | `solver.ts` `bindNumericVarToFixed` 将 `Fixed(Int) ⊔ Free(?float)` 报 `E0313` 分支改为直接宽化绑定 `f64` | ✅ **精准变红**（`solver_tests.ts` 退出码 `1`：`FC-3` 断言 `actual: []` vs `expected: [E0313]`） |
| **`M1-2`** | `solver.ts` `stepInstCall` 屏蔽 `isNullishFreeVar`（取消 `FC-5` `?null`/`?opt_*` 遇 `generic_param` 拦截与置 `errored`） | ✅ **精准变红**（`solver_tests.ts` 退出码 `1`：`FC-5 / D347` 断言检出叠报 `E0312`：`actual: 1` vs `expected: 0`） |
| **`M1-3`** | `solver.ts` `hasNaturalType` 将 `opt_int` 改为返回 `true`（破坏 `?opt_int` 无自然型整侧门控） | ✅ **精准变红**（`solver_tests.ts` 退出码 `1`：`hasNaturalType` 门控断言 `actual: true` vs `expected: false`） |
| **`M1-4`** | `solver_diff.ts` `collectCoreNodes` 对当前树 `LiteralExpr` 注入 `ty = { injected: "M1-4" }` 后执行 `solver_diff.ts --base <base> --cur <cur> --sets k0` | ✅ **精准变红**（`solver_diff.ts` 退出码 `1`：79 单元中精准检出 33 单元预测外节点差异并打印精确节点路径如 `f0.items[2].body.stmts[0].value (LiteralExpr)`） |

### 5.3 `impact-predict` 预测清单（供 `preflight.ts` 第 6 项自动比对）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 6. 需留意事项（告知）

1. **宿主机并行负载导致 `E38 检查耗时守卫` 墙钟超时（非本单退化）**：本单零修改既有编译器检查器（`solver.ts` 尚未被生产检查主流程 import），但执行 G4 期间本 2 核宿主机受并行编排任务影响持续高负载（`load average: 5.55～9.07`），导致 `E38` 在导出副本 `9482757a`（`2.61s / 3.48s / 9.93s`）与基准 `1182a735`（`2.61s / 4.34s / 13.53s`）上均 2/3 超阈值；验收线在低负载窗口复跑 `regress --full` 时可核实 `E38` 恢复全绿。
2. **两处只读辅助工具选项新增**：为让 `solver_diff.ts` 与工作树矩阵/模糊生成源 100% 同源，在 `compiler/tools/soundness_matrix.ts` 与 `compiler/tools/fuzz.ts` 各自新增只读 `--emit-units=<path>` 选项，不影响任何既有 CLI 行为与门禁。

---

## 7. 流程摩擦

无。

---

## 8. 没做 / 交接

- **提交号：** `9482757a`（实现 `feat(compiler)`），随后 `docs(tasks)` 补齐日志与交接汇总；
- **达成的交接项：**
  1. 新建 `compiler/src/verify/decl_check/solver.ts`（完整实现设计卡 §3.1–§3.2 局部双向约束求解器底座，零模块级状态，零接入生产主流程）；
  2. 新建 `compiler/tests/sema/solver_tests.ts`（33 项单测全绿）并顺延登记为 `regress.ts` `E47` 与 `regression_catalog.md`；
  3. 新建 `compiler/tools/solver_diff.ts`（全 6 集 10,971 单元 / 306,516 Core 节点对拍基准 `1182a735` 预测外差异 0；`--fuzz-seed` 路径冒烟 0 差异）；
  4. 导出副本 4 刀撤回变异 `M1-1`～`M1-4` 全部精准变红；适用防线 `FC-1`/`FC-2`/`FC-3`/`FC-4`/`FC-5`/`FC-10`/`FC-12` 已逐号回填行号；
- **未做内容（按交接单 §2 留归后续切片）：** 未接入生产检查主流程（`C-2`/`C-3`）、未修改 `core/ast.ts` 或 `NON_CHILD_KEYS`、未关闭任何既有台账、未引入 `TEMP(Txx)` 或生产期双跑开关；
- **交接给独立验收（`claude-acceptance`）：** 重点核对 `solver.ts` 对称性/结合律/14 格约束语义与防线 `FC-1`/`FC-3`/`FC-4`/`FC-5`/`FC-12`、`solver_diff.ts` 逐节点与诊断多重集比对严格性，并在低负载下复验 `E38` 与 `regress --full`。
