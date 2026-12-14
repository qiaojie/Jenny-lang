# T-20261205-slice-c-1-solver-core：切片 C-1 —— 局部双向约束求解器底座（`solver.ts`）、单测（`E47`）与离线双树对拍工具（`solver_diff.ts`）

- **来自 / 交给：** 用户拍板（2026-12-02 确认 `C-1`～`C-4` 四单串行拆法与 `Q1`/`Q2`/`Q3` 全选 A）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 1 / 4 单，串行，`step0_required: false`）
- **分支和起点：** `orch/T-20261205-slice-c-1-solver-core`，起点 `origin/develop`
- **权威结构设计卡：** [`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) `v3`（已验收定案 `0c416d2d`，[复核报告 3](../tests/2026-12-02_slice_c_solver_design_acceptance_rework3.md)）
- **落地的提案：** 无（不改语言语义的内部架构重构铺垫单）。
- **关联台账：** 本单为底座铺垫，**不关闭任何台账**（`D41`/`D139`/`D308`/`D282`/`D331`/`D327`/`D347`/`D348`/`D349` 分别在 `C-2`/`C-3`/`C-4` 关闭）。

---

## 1. 要做什么

1. **新建局部双向约束求解器模块 `compiler/src/verify/decl_check/solver.ts`**（本单暂不接入生产检查主流程，零既有行为变化）：
   - 完整实现设计卡 §3.1–§3.2 数据结构与求解核：
     - `InferTy`、`InferVarKind`（`int`、`float`、`null`、`opt_int`、`opt_float`、`general`）、`hasNaturalType(t)` 门控谓词；
     - 封闭约束集 `Constraint`（`Equal`、`Compat`、`Join`、`PeerEq`、`Coalesce`、`Shift`、`InstCall`、`InstCtor`、`TypeSetLit`、`LiteralCheck`）；
     - Union-Find 路径压缩、对称 `unifyJoin`（含表 1 全部组合与规则 N / 规则 P）、Phase 2a 定点求解 → Phase 2b 整侧 `hasNaturalType` 门控兜底 → Phase 2c 未解失败关闭（`E0312` / `E0345` / `E0518` 且 `errored = true` 不叠报）→ Phase 2d `zonk()` 消解；
     - 严格守住设计卡 §4 防线：**`FC-1`**（`assertNoInferVar` 零 `InferVar` 泄露入 Core AST）、**`FC-3`**（`Fixed(Int) ⊔ Free(?float)` 直接 `E0313`，绝不宽化 `f64`）、**`FC-4`**（无自然型字面量必报 `E0312` 且与 `E0345` 零叠报）、**`FC-5`**（`?null`/`?opt_*` 禁绑 `generic_param`，按 `D122` 报 `E0345`）、**`FC-12`**（`SolveSession` 仅存于单次调用栈，严格零模块级可变状态，过 `E37`）。
   - 关于会话内节点映射数据结构：按设计卡 §2.2 与 §5.3 如实选型并登记（若用 `Map<Expr, InferTy>` 在日志如实注明为单语句局部对象；若用线性数组 `slots` 须出于顺序回写性能考虑，严禁以规避 `patch_census` 为理由）。
2. **新建求解器单元测试 `compiler/tests/sema/solver_tests.ts` 并顺延登记为 `E47`**：
   - 覆盖并查集路径压缩、`unifyJoin` 交换律/结合律、容器嵌套递归合流、`hasNaturalType` 门控、`r01`～`r10` 与 `s01`～`s04` 全部 14 格约束模型（含 `s03` `E0313`、`s04` 保持 2 条 `E0345`、`D349` `?opt_float` 遇 `i64?` 报 `E0313`、`D347` `generic_param` 遇 `?null` 报 `E0345` 且不叠报 `E0312`）、`TypeSetLit`、`FC-1` 断言；
   - 在 `compiler/tools/regress.ts` 顺延登记 **`E47`**（当前 `HEAD` 已用到 `E46`，见 `regress.ts:171`），并同步登记进 `docs/design/specs/tests/regression_catalog.md`（确保 `regress --catalog` 一致）。
3. **新建离线双树逐节点对拍工具 `compiler/tools/solver_diff.ts`**（设计卡 §5.1）：
   - 只读 CLI 工具：接收 `--base <ref>`（在临时 `git archive` 导出副本上运行基准树）与当前工作树，各自子进程逐单元、逐 Core 表达式节点比对规范化后的 `e.ty`、`e.coerce`、`e.inst`、`ForStmt.{iterFn,itemTy,secondTy}`、`CatchExpr.binderTy`、`PatternLiteral.ty` 与全部诊断多重集（码、位置、条数）；
   - 覆盖全集：`spec_corpus`、35 号 K0 语料、`library/`、`benchmarks/`、`SH/` 88 格、`E28`/`E29`、`E32` 转换网格与可选 `--fuzz-seed <n>`；
   - 支持白名单配置与精确退出码（白名单外任一差异返回退出码 `1`，零差异返回 `0`）；单测或自检须包含设计卡 `M1-4` 注入差异验红。

---

## 2. 不做什么

1. 本单**不接入**现行 `verify/decl_check/check.ts`、`synth.ts`、`call_sig.ts` 主流程，不修改既有编译器检查行为；
2. 不修改 `core/ast.ts` 或 `NON_CHILD_KEYS`；
3. 不修改 `docs/design/specs/`（除 `docs/design/specs/tests/regression_catalog.md` 新增 `E47` 行外）、`library/`、`formal/`；
4. 不关闭任何既有台账，不引入生产期 `JENNY_SOLVER_SHADOW` 双跑开关或 `TEMP(Txx)`。

---

## 3. 完成标准（提交态全绿）

1. `cd compiler && node tests/sema/solver_tests.ts` 退出码 `0`；
2. `cd compiler && node tools/solver_diff.ts --base <merge-base>`（与基线对拍自身）预测外差异 **0**，退出码 `0`；
3. `cd compiler && node tools/regress.ts`（含新增 `E47` 与 `E37 state_guard`）全项通过；`node tools/regress.ts --catalog` 一致；
4. 导出副本上执行设计卡 §5.4 `C-1` 全部 4 刀撤回变异 **`M1-1`～`M1-4`**，4 刀全部精准变红并记入任务日志；
5. 任务日志逐号回填适用防线（`FC-1`/`FC-3`/`FC-4`/`FC-5`/`FC-12`）的 `文件:行号` 及 `patch_census.py` 实测；
6. `node tools/preflight.ts --task T-20261205-slice-c-1-solver-core --base develop` 与 `node compiler/tools/docs_audit.ts --all` 均退出码 `0`。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `9482757a`（分支 `orch/T-20261205-slice-c-1-solver-core`，对照基准 `develop` @ `1182a735`）
- **任务日志：** [`docs/log/tasks/T-20261205-slice-c-1-solver-core.md`](../log/tasks/T-20261205-slice-c-1-solver-core.md)
- **核心交付与实测摘要：**
  1. 新建局部双向约束求解器底座 `compiler/src/verify/decl_check/solver.ts`（不接入生产检查主流程，零模块级可变状态，紧凑 `slots` 数组顺序回写，`patch_census`：`S=0 / F=0 / T=0 / R=0 / W=0 / K=0 / G=1`）；
  2. 新建单测 `compiler/tests/sema/solver_tests.ts`（**33 / 33 通过**），顺延登记为 `regress.ts` **`E47`** 并同步更新 `docs/design/specs/tests/regression_catalog.md`（`regress --catalog` 314 / 314 一致）；
  3. 新建离线双树逐节点对拍工具 `compiler/tools/solver_diff.ts`（并向 `soundness_matrix.ts` / `fuzz.ts` 增只读 `--emit-units=` 选项）：对拍 `1182a735` 全 6 集 **10,971 单元、306,516 Core 节点，预测外差异 0**（退出码 `0`），`--fuzz-seed` 冒烟 14 单元 / 210 节点预测外差异 0；
  4. 导出副本 4 刀撤回变异 **`M1-1`～`M1-4`** 全部精准变红；适用防线 `FC-1`/`FC-2`/`FC-3`/`FC-4`/`FC-5`/`FC-10`/`FC-12` 已逐号回填 `文件:行号`；
  5. 导出副本 `regress.ts` **46 / 47 通过**（仅 `E38 检查耗时守卫` 受 2 核宿主机同期多批次高负载 `load=5.55～6.45` 墙钟抖动影响，同负载下基准 `1182a735` 实测亦 2/3 超阈值，本单零改动既有检查器）、`E16x` 3,115 条 × 5 遍差异 0、`docs_audit --all` 退出码 `0`；
  6. **台账更新：** 无需更新台账（按交接单 §2 不关闭任何既有台账，不引入 `TEMP(Txx)`）。


## 验收结论

- **结论：** 退回返工
- **验收线：** `claude-acceptance`（2026-12-05）；**验收对象：** `0ec626e5`；**报告：** [`2026-12-05_slice_c_1_solver_core_acceptance.md`](../tests/2026-12-05_slice_c_1_solver_core_acceptance.md)；**留出探针：** [`solver_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts)（13 格，符合 9，不符 4）
- **门禁：** 主控 `regress --full --with-cli` 47/47、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `fuzz` `464971000` 缺陷 0/0；`M1-1`～`M1-3` 验收线复现变红，`solver_diff` 端到端注入（只改 `coerce`）变红，退出码 1
- **退回原因（本单引入，局部修复）：**
  1. **B1**：`int ⊔ int` / `int ⊔ float` / `float ⊔ float` 合并后，等价类没有记录全部数值叶子，再遇 `null` 时被链接的叶子漏掉 `NullLift`，提交成 `i64?`，结果随合流顺序变化（H01 / H02 / H09）
  2. **B2**：`unifyFreeWithOther` 的 `InferNullable` 分支用已链接到自身根的 `numVars[0]` 作种子，把根绑定为 `InferNullable(自身)`，`commitSession` 栈溢出（H12）
  3. **B3**：交换律 / 结合律单测只比较根类型，没有比较叶子注解；`applyCompat` want 侧 occurs check 漏测
- **返工清单：** 见报告 §5 第 1～5 条

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **返工实现提交：** `87803a91`（分支 `orch/T-20261205-slice-c-1-solver-core`，对照基准 `develop` @ `1182a735`）
- **任务日志：** [`docs/log/tasks/T-20261205-slice-c-1-solver-core.md`](../log/tasks/T-20261205-slice-c-1-solver-core.md)（见 §4 更新行号与 §9 返工记录）
- **返工修复与实测摘要：**
  1. **B1（根治）**：`InferVarKind` 的 `int`/`float` 统一携带 `numVars`，`unifyTwoFreeVars` 三类数值合并保留全部数值叶子并集，新增 `bindNumericClassToFixed` 逐叶子下推定型与 `NullLift`，`H01`/`H02`/`H09` 任意合流顺序逐叶子注解完全一致；
  2. **B2（根治）**：重写 `unifyFreeWithOther` 的 `InferNullable` 分支，先跑 occurs check、为等价类内全部数值叶子新建独立内层数值等价类再与 `other.inner` 合一，并将全部源叶子重挂至内层且记 `pendingNullLiftTo` 供 `commitSession` 挂 `NullLift`，`H12` 零诊断不崩溃且两数值叶子均为 `f64 + NullLift`，`H13` 零诊断外壳 `i64?`；
  3. **B3 / V6 & 项 4（根治）**：`applyCompat` want 侧 `occursIn` 提前至 `isFullyConcrete` 之前生效；删除 Phase 2b-2 死代码 `protectedNumVars`；`solver_tests.ts` 扩展至 **39 / 39 通过**（含 `commitSession` 逐叶子交换律/结合律比对、`H01`/`H02`/`H09`/`H12`/`H13` 与 want 侧循环约束）；
  4. **提交态全量验证（`87803a91` 导出副本）**：验收留出探针 `solver_probes.ts` **13 / 13 符合**；全量 `regress.ts` **47 / 47 全绿**（含 `E37` 一致、`E38` 3/3 全部在阈值内、`E47` 39/39）；`regress --catalog` **314 / 314 一致**；`solver_diff.ts` 全 6 集 **10,971 单元 / 306,516 Core 节点，预测外差异 0**；5 刀导出副本撤回变异 **`M1-1`～`M1-4` + `V6`** 全部精准变红；`patch_census` 保持仅 `G +1`；
  5. **台账更新：** 无需更新台账。

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-12-06）；**验收对象：** `4102edc4`（返工实现 `87803a91`）；**报告：** [`2026-12-05_slice_c_1_solver_core_acceptance_rework.md`](../tests/2026-12-05_slice_c_1_solver_core_acceptance_rework.md)
- **修法性质：** B1（等价类记录全部数值叶子）、B2（`InferNullable` 分支新建独立内层数值类，并加 occurs check）、V6（want 侧 occurs check）都是根本修法；删除死代码 `protectedNumVars`；`patch_census` 仍只有 `G +1`
- **实测：** 主控 `regress --full --with-cli` 47/47（`E47` 39/39）、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `fuzz` `464971001` 缺陷 0/0；留出探针 20/20 符合（复核轮新增 `H14`～`H20`）；撤回变异 R1～R4 和 `M1-1`～`M1-3` 都变红，R5 为等价变异
- **台账 / 提案 / 待办：** 交接单没有点名台账或提案，`todo.md` 没有 C-1 单独的待办行，本轮不改
- **告知：** H13 / H20 的合流口径要在 C-2 用 `solver_diff` 核对；`commitSession` 写 `pendingCoerces` 会覆盖补挂的 `NullLift`（目前没有构造出合法的触发程序），建议 C-2 接入时合并成一处写入
