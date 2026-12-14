# 任务日志：T-20261202-slice-c-solver-design（切片 C 结构设计卡——`D41` 局部双向约束求解器重构）

- **任务 ID：** `T-20261202-slice-c-solver-design`（编排批次 `B-20261202-slice-c-solver-design`，纯文档，`skip_regress: true`）
- **执行方：** `agy-code`
- **工作分支：** `orch/T-20261202-slice-c-solver-design`（基准 `HEAD`：`b0381a12`，对照 `origin/develop`：`699aaf6a`）
- **交接单：** [`T-20261202-slice-c-solver-design.md`](../../handoff/T-20261202-slice-c-solver-design.md)
- **结构设计卡：** [`slice_c_inference_engine_design.md`](../../plan/archive/slice_c_inference_engine_design.md)（双向链接）
- **状态：** 🔎 自检通过，待独立验收（设计评审）

---

## 1. 做了什么

按交接单与[实施 SOP](../../rules/implementation_sop.md) §4.2 完成纯文档结构设计卡 [`docs/plan/archive/slice_c_inference_engine_design.md`](../../plan/archive/slice_c_inference_engine_design.md)，不写实现代码、不改规范/真值源/语料、不起草实施单：

1. **A. 现状盘点（全部基于 `HEAD = b0381a12` 实测并附精确 `文件:行号`）**：
   - 盘点 `verify/decl_check.ts`（149 行）+ `verify/decl_check/` 19 模块（合计 15,444 行）的双向推导入口、`literals.ts` / `commitValueTy` / 四壳 5 处割裂分派（对照架构指南坑 5、坑 7）；
   - 盘点 `FlexMask` 族补丁 132 处（5 文件）与 `D41` 四张多趟归并记账表（`callInst` / `ctorInst` / `assocAmbig` / `assocOverlap` 共 38 处，另 `noteCall`/`noteCtor` 实测 21 处，首版误记 24 已于返工第 1 轮勘误）；
   - 定位到仓库内现存 `r15-s4-accepted` 标签（`9a19db58` → `3acaaf60`，`compiler/` 树同 `8b6fb48b`），实测 `patch_census.py` 六项 + G 列全仓与 `decl_check*` 子表对照基线；
   - 盘点 Core AST 全部 10 类检查器注解字段（`ty`、`coerce`、`inst.{call,ctor,binop,callParamModes}`、`ext`、`ForStmt.{iterFn,itemTy,secondTy}`、`CatchExpr.binderTy`、`PatternLiteral.ty`）的生产者与全部下游消费者；
   - 对 12 条开放/候选台账逐条在 `HEAD = b0381a12` 上写探针实测并归类：同根关闭 6 条（已纳入 `D41`/`D139`/`D308` + 同根自然消失 `D282`/`D331`/`D327`）、已关闭/实测已修 2 条（`D295`/`D250`）、不同根 4 条（`D318`/`D313`/`D293`/`D249`）；
   - 实测 `SH/`（88 格）、`E27`、`E28`、`E29`、`E16` `spec_corpus`、`E36` `ty_audit`、`impact_scan` 目标文件数、`E38` 检查耗时与 `D139` 栈深极限。
2. **SOP §4.2 必备四项**：写明基准 `HEAD` 与精确行号、按架构指南 §1 逐阶段核对下游无平行表/裸名表、附全仓 AST 构造与浅拷贝 grep 触点清单、给出编号必做失败关闭防线 `FC-1`～`FC-12`。
3. **B. 局部双向约束求解器设计**：定义语句/顶层表达式级 `SolveSession`、4 类推断变量（`?int`/`?float`/`?null`/`?T`）、7 类约束、对称无损合一格（附 `core/01 §1.1` 与 `next/01` 逐条语义保持论证）、四壳统一 `ShellContext`（附 `SH/` 关键格手推验算）、单趟实例化与 `D41` 四表退役、`D308` 字面量 `e.ty = T` 方案、诊断不变清单、`D139` 显式堆工作栈方案（目标值 ≥ 2,000 项，待实测）与性能实测方法。
4. **C. 迁移与验证策略**：论证并采用只读离线双树逐节点对拍 `tools/solver_diff.ts` + `tools/impact_scan.ts`（零生产期双跑 `Txx`），明确每单零语义差异门禁、补丁指标分层目标（`decl_check*` `T = 0`、`W ≤ 24`；全仓 `T ≤ 5`、`F ≤ 25`，均为目标值待实测）与逐单撤回变异刀计划。
5. **D. 拆单、撞车与窗口分析**：提出 4 单串行方案（`C-1` → `C-2` → `C-3` → `C-4`），结合 `tickets.ts` 与刚合入的 `docs/plan/archive/s2_8_promotion_plan.md` 实测数据梳理撞车清单与两种实施窗口（推荐方案 1：与零前端改动的 `S2.8` 并行推进）。
6. **E. 确认项两节**：`## 待用户裁定项` 为“无”；`## 请验收线确认项` 列明 4 项工程口径依据。

**台账更新说明：** 无需更新台账（本单为纯设计卡，未修改编译器代码，不关闭台账条目；实测发现的 `D250` 已修待关账与 `D295` 已验收待归档记入下方告知项）。

---

## 2. 提交

- 首轮设计卡提交：`c0a63db8`（`docs(plan)`，`docs/plan/archive/slice_c_inference_engine_design.md` v1，570 行）
- 首轮日志与交接汇总提交：`420a8876`（`docs(tasks)`）
- 返工第 1 轮设计卡 v2 提交：`061d7ce9`（`docs(plan)`，`docs/plan/archive/slice_c_inference_engine_design.md` v2）
- 返工第 1 轮日志与交接汇总提交：`07979496`（`docs(tasks)`）
- 返工第 2 轮设计卡 v3 提交：`9c78a3af`（`docs(plan)`，`docs/plan/archive/slice_c_inference_engine_design.md` v3，落地 `Q2` 选 A 与复核报告全部修订项）
- 返工第 2 轮日志与交接汇总提交：本提交（`docs(tasks)`）

---

## 3. 验证（全部为 `HEAD = b0381a12` 实测）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 补丁指标基线（对 `r15-s4-accepted`） | `D=$(mktemp -d) && git archive r15-s4-accepted \| tar -x -C "$D" && python3 docs/tests/patch_census.py compiler "$D/compiler" && rm -rf "$D"` | 全仓：`S 66(-11) / F 27(+2) / T 9(+3) / R 277(-1) / W 125(+27) / K 41(+5) / G 10(-12)`；`decl_check*` 子表：`S 6 / F 4 / T 4 / R 124 / W 35 / K 0 / G 6` |
| `SH/` 与 E27/E28/E29 矩阵 | `cd compiler && node tools/soundness_matrix.ts` | E27 1,206 格异常 0；E28 3,601 格（含 `SH/` 88 格）异常 0；E29 960 格异常 0 |
| E16 `spec_corpus` | `cd compiler && node tools/spec_corpus.ts --strict` | 128/128 码覆盖；2,795 条：`run` 2,773/2,773 通过、`gap` 18、`known` 4 |
| E36 `ty_audit` | `cd compiler && node tools/ty_audit.ts --gate && node tools/ty_audit.ts` | 7,380 单元（接受 2,840）：值位置有 `ty` 114,176、缺 `ty` 0（100.0%）、写入冲突 0、`typeOf` 求值 647,867 次、时而推不出时而推得出 4,537 |
| E38 检查耗时守卫 | `cd compiler && node tools/check_perf_guard.ts` | `opt16` 0.75s（≤3s）、`add500` 1.14s（≤2s）、`meth400` 2.94s（≤5s），3/3 通过 |
| `D139` 左深加法栈深极限 | CLI 子进程二分 `fn f(a: i64) -> i64 { return a + ... + a }` | 最大 **544 项**（545 项 `RangeError: Maximum call stack size exceeded`） |
| `impact_scan` 扫描范围统计 | 遍历非 `docs/design/archive/` / `node_modules/` / `.git/` 的 `.jn`/`.jni` | 6,938 个文件 |
| 12 条 A.5 台账逐条实测 | 临时目录最小复现 + `node compiler/src/jenny.ts check`（另 `frontendRun` 查 `D308` AST） | `D282`/`D331`/`D327` 均复现 `TyCoverageError`；`D308` 3 处 `LiteralExpr("1").ty = i64`；`D295` 已通过；`D250` 原探针 `h12` 报 4 条/`h13b` 报 1 条 `E0340`；`D318`/`D313`/`D293`/`D249` 均稳定复现 |
| 文档断链检查 | `cd compiler && node tools/docs_audit.ts` | 核心文档失效链接 **0 个（200 个文件）**；本交接单已闭环（退出码 1 系基线既有 `MEMORY.md` 40.7 KB 体积超限，本单未改动 `MEMORY.md`） |
| 预检 | `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop` | 提交态复跑验证（见本单最终预检输出） |

---

## 4. 没做 / 交接

- **未做（按交接单范围）**：未编写任何编译器/运行时/测试实现代码，未改规范、真值源与台账，未起草切片 C 各实施单（待设计卡 v3 通过独立复核并经用户确认拆单与实施窗口后另行起草）。
- **交接给 `claude-acceptance`（`opus-high`）**：请对照 `HEAD = b0381a12`、复核报告 [`2026-12-02_slice_c_solver_design_acceptance_rework.md`](../../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md) 与决策单 [`Q2`](../../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md) 复核设计卡 v3 的全部 3 项复核点。

---

## 5. 返工第 1 轮（落地 `Q1` 选 A 裁定与首轮评审全部修订）

首轮评审由 `claude-acceptance` 提交 `3f5c29e5`（报告 [`2026-12-02_slice_c_solver_design_acceptance.md`](../../tests/2026-12-02_slice_c_solver_design_acceptance.md)、6 个留出探针、登记 `D347` 与 `D348`）并挂起 `Q1`；用户于 `64c7ddfc` 拍板 **`Q1` 选 A**（两处都按规范和一致性改正并记入 `C-2`/`C-3` 预期差异白名单，退回实施线修卡）。

### 5.1 逐项修订与源码根因复核（均基于 `HEAD = b0381a12` 实测）

| 返工项 | 源码/探针实测复核 | 设计卡 v2 修订位置（`061d7ce9`） |
| :--- | :--- | :--- |
| **1. `Q1` 选 A：S-3（壳内元组+浮点合流）** | 复跑 `s03_tuple_lit_float_join.jn`：`HEAD` 报 `E0345`（`joinFlexFallbackTy` 路径），而 `SH/if/noexp/mix_cont_bad_f` 报 `E0313` | 卷首定位铁律、§3.1.3–3.1.4、§3.5 B.5、§5.1 `C-2` 白名单、§5.4 `M2-4`、§6.1 `C-2`：统一报 `E0313` |
| **2. `Q1` 选 A：S-5 / `D347`（比较位泛型 `null` 实参）** | 复跑 `d347_generic_null_cmp.jn`（`f1`～`f3`）：`HEAD` 零诊断误收；根因定位为 `check.ts:455` 首趟 `synth(id(null))` 返回占位 `TypeName("T")`（`prio=1, instUndet=[true]`），`check.ts:1300` 再将该 `"T"` 作 `expected` 喂回 `call_sig.ts:246-258` 触发 `prio=2` 自绑定（`context.ts:325-326`）覆写 `instUndet=[false]`，与 `D41` 100% 同根 | 卷首、§0、§1.5 A.5、§3.1.3–3.1.4、§3.5 B.5、§4 `FC-5`、§5.1 `C-3` 白名单、§5.4 `M3-5`、§6.1 `C-3`、§6.2：按 `D122` 报 `E0345`（不叠报 `E0312`），`D347` 随 `C-3` 关闭 |
| **3. §3.1.3 `Free(?null)` 合一行与 `errored` 防叠报** | 复跑 `s01_null_int_join.jn`（`HEAD` 报 `E0345 ×1`，`3:46`）与 `s02_null_null_cmp_int.jn`（`HEAD` 报 `E0345 ×2`，`3:46` 与 `3:60`） | §2.1 `InferVar` 新增 `errored: boolean`；§3.1.3 & §3.2 修正 `Free(?null) ⊔ Free(?int/?float)` 延后至 Phase 2b 按实测报 `E0345` 并置 `errored = true`；`Free(?null) ⊔ Free(?T generic_param)` 报 `E0345` 并置 `errored = true`，Phase 2c 仅对未置 `errored` 的残余 `?null` 报 `E0312`（§4 `FC-4`/`FC-5` 同步） |
| **4. B.5 诊断条数口径（S-4 `s04`）** | 复跑 `s04_null_fixed_join_count.jn`：`HEAD` 报 `E0345 ×2`——`3:47` 来自 `synth.ts:751`（`synthShell` 侧向报错），`3:54` 来自 `checkShellRules` 下推 `i64` 至 `null` 叶子 | §3.5 B.5 & §5.1 `C-2` 白名单明确：单/多独立叶子条数不变（`s01` ×1、`s02` ×2）；`synthShell` 侧向重复级联（`s04` 2→1）收敛为叶子主报 1 条，每例须在 `C-2` 日志逐条核实且绝不改变接受/拒绝集合 |
| **5. `noteCall`/`noteCtor` 实测计数勘误** | `git grep -n '\bnote\(Call\|Ctor\)\b' compiler/src/verify/decl_check/` 实测共 **21 处**（`context.ts` 2、`call_sig.ts` 8、`check.ts` 8、`operators.ts` 3） | §1.2 A.2.2 修正 `24 处` → `21 处`（并同步勘误本日志 §1） |
| **6. §2.2 与 §5.3 如实说明 `slots` 与 `patch_census` 计数** | 核对 `docs/tests/patch_census.py:26` 与 SOP §4.1 | §2.2 & §5.3 删除“规避 `patch_census` 正则”动机表述，如实给出两套口径：① `Map<Expr, InferTy>` 计入 `decl_check*` `T ≤ 1`（全仓 `T ≤ 6`，不高于 S4 基线 6，配 SOP §4.1 单语句局部说明）；② 线性 `slots` 数组仅出于性能与内存局部性（`decl_check*` `T = 0`，全仓 `T ≤ 5`） |
| **7. A.5 补入 `D347` / `D348` 与 `D318` 语句位预警** | 复跑 `d348_shell_cast_recv.jn`（第 1 轮日志误写为 `d348_cast_shell_receiver.jn`，已于第 2 轮勘误）：`HEAD` 抛 `TyCoverageError`，根因位于 `synth.ts:856-861`（`CastExpr` 遇非字面量壳接收者早退 `null`）与 `check.ts:1780-1790`（`checkRulesAt` 缺 `CastExpr` 分支），与 `D282`/`D331`/`D327` 同根 | §0、§1.5 A.5（12 条 → 14 条；纳入关闭 6 条 → **8 条**）、§4 `FC-11`、§5.1 `C-2`/`C-3` 白名单、§5.4 `M2-5`、§6.1 `C-2`/`C-3`、§6.2：`D348` 随 `C-2` 关闭、`D347` 随 `C-3` 关闭，并在 `C-3` 白名单预先注记 `D318` 语句位预警 |

### 5.2 返工验证记录（提交态实测）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 留出探针全量复跑 | `bash docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/run_probes.sh` | 6/6 探针在 `HEAD = b0381a12` 复现结果与首轮评审报告完全一致（`s01` `E0345 ×1`、`s02` `E0345 ×2`、`s03` `E0345 ×1`、`s04` `E0345 ×2`、`d347` 0 诊断、`d348` `TyCoverageError`） |
| 文档断链检查 | `cd compiler && node tools/docs_audit.ts` | 核心文档失效链接 **0 个（200 个文件）**（退出码 1 系基线既有 `MEMORY.md` 40.7 KB 体积超限，本单未改动 `MEMORY.md`） |
| 预检 | `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop` | 提交态复跑退出码 `0`（见最终预检校验） |

**返工轮台账更新说明：** 无需更新台账（本单为纯文档设计卡返工；`D347` 与 `D348` 已由首轮独立验收 `3f5c29e5` 登记在 `docs/ledger/compiler.md`，本单不修改编译器代码，不关闭任何台账条目）。

---

## 6. 返工第 2 轮（落地 `Q2` 选 A 裁定与复核报告全部修订）

返工第 1 轮复核由 `claude-acceptance` 提交 `fe95f45c`（报告 [`2026-12-02_slice_c_solver_design_acceptance_rework.md`](../../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md)、新增 `rework/r01`～`r10` 对照探针、在 `D347`/`D348` 状态轨迹补记排期）并触发熔断 `Q2`；用户于 `5c7927d9` 拍板 **`Q2` 选 A**（按复核报告修好 `?null` 与数值字面量合流规则并手推 `r01`～`r10`/`s01`～`s04`；删掉 S-4 保持现行 2 条 `E0345`，不扩大范围）。

### 6.1 逐项修订与 `HEAD = b0381a12` 实测对照

| 返工项 | `HEAD = b0381a12` 源码与探针实测核对 | 设计卡 v3 修订位置（`9c78a3af`） |
| :--- | :--- | :--- |
| **1. 重写 `?null ⊔ ?int/?float` 规则 + 14 探针逐格手推** | 复跑 `rework/run.sh`（10/10 与复核报告完全一致：`r01`～`r03`/`r09`/`r10` 接受，`r04`～`r06` 各 `E0312 ×2`，`r07`/`r08` 各 `E0345 ×1`），并补跑 54 个边界探针（覆盖 `??` 有/无期望、`if`/`match`/数组/元组交错 `null`、浮点/整数混合、泛型实参、无期望 `if`/`match` 遇 `Fixed(i64)`）与精读 `synth.ts:418-488, 630-665, 682-756`、`check.ts:447-485, 1903-1911` | §3.1.1 新增无自然型的 `Free(?opt_int)` / `Free(?opt_float)` 与递归谓词 `hasNaturalType`；§3.1.2 显式单列 `PeerEq` / `Coalesce`；§3.1.3 重写合一表与规则 N/P（兄弟字面量自然型不约束 `null`、Phase 2b 仅对 `hasNaturalType === true` 整侧兜底、外部约束决定接受/`E0345`/`E0312`），新增**表 2 完整手推 `r01`～`r10` 与 `s01`～`s04` 共 14 格**；同步更新 §0、§3.1.4、§3.2 时序、§3.5、§4 `FC-4`/`FC-5`、§5.4 `M1-3`、§6.1 `C-1` |
| **2. 删掉未经批准的 S-4 条数收敛，保持 `s04` 现行 2 条 `E0345`** | 实测 `s04`（`E0345 ×2`）及对照变体 `(if c { null } else { x }) == o`（`E0345 ×1`）、`(match c { true -> { null } false -> { x } }) == o`（接受）：精准对应 `synth.ts:751` 仅在无外层 `want` 的 `if` 壳报壳级 `E0345` 且不拦截后续外层下推 | 卷首定位铁律、§3.1.3 规则 N.2、§3.5 B.5、§5.1 `C-2` 白名单（4 项 → 3 项）：彻底删除 S-4，明确 `s04` 保持现行 2 条 `E0345`，不扩大范围 |
| **3. 修正三处小误** | 核对 `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn` 与 `docs/ledger/compiler.md` `D318` 原文 | §5.1 `C-2` 白名单第 3 项探针名改为 `d348_shell_cast_recv.jn`；§5.1 `C-3` 白名单第 4 项、§3.5 与本日志告知项中 `D318` 描述改为“类型集形参上的用户 `impl` 关联函数 `T.mk(...)`”；卷首定位铁律与封闭清单同步收口 |

### 6.2 返工第 2 轮验证记录（提交态实测）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 复核留出探针全量复跑 | `bash docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/run.sh` | 10/10 探针在 `HEAD = b0381a12` 实测结果与设计卡 §3.1.3 表 2 逐格一致（`r01`～`r03`/`r09`/`r10` 接受；`r04`～`r06` 各 `E0312 ×2`；`r07`/`r08` 各 `E0345 ×1`） |
| 扩展边界探针验证 | `cd compiler && node --input-type=module` 调 `frontendRun(fp, true, false)` | 覆盖 54 个相关边界用例（含 `??` 有/无期望、`[null, 1] == [2, null]`、`(null, 1) == (2, null)`、`(if c { null } else { 1.5 }) == 1`、`s04` 变体等），全部与设计卡 v3 规则 N/P 吻合 |
| 文档断链检查 | `cd compiler && node tools/docs_audit.ts` | 核心文档失效链接 **0 个（200 个文件）**（退出码 1 系基线既有 `MEMORY.md` 40.7 KB 体积超限，本单未改动 `MEMORY.md`） |
| 预检 | `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop` | 提交态复跑退出码 `0`（见最终预检校验） |

**返工第 2 轮台账更新说明：** 无需更新台账（纯文档设计卡返工；`D347`/`D348` 状态轨迹已由验收线 `fe95f45c` 补记，本单未改台账）。

---

## 需留意事项（告知）

1. **`r15-s4-accepted` 标签实测存在**：交接单起草时注记“`git tag` 为空”，但在本 worktree 中 `r15-s4-accepted` 标签实际存在（tag 对象 `9a19db58`，指向 `3acaaf60`，`compiler/` 代码同 `8b6fb48b`），设计卡 A.3 已直接基于该标签实测 `patch_census`。
2. **`SH/` 控制流矩阵实测为 88 格（非交接单所写 80 格）**：`soundness_matrix.ts:5438` 注释仍写“80 格”，但 B2b 已在 `:5549-5557` 追加 8 个浮点族接受格，当前 `HEAD` 实测共 88 格全部通过。
3. **两项候选台账已关闭或实测已修**：`D295` 已在 `compiler.md` 中标注“已验收（根本，随 `G-41`）”，仅待归档至 `compiler_archive.md`；`D250` 在 `HEAD` 上跑原探针 `h12_typeid_view_neg.jn`（4 条 `E0340`）与 `h13b_shadow_generic_renamed.jn`（1 条 `E0340`）已完全满足关闭条件（疑由 `post_inst.ts` 顺手根治），建议后续核实补语料并关闭台账。
4. **`Q1` 选 A 与 `D347`/`D348` 纳入后，切片 C 预计共关闭 8 条台账**：`C-2` 关 `D327`/`D348`（并落地 S-3 统一报 `E0313`）、`C-3` 关 `D41`/`D308`/`D282`/`D331`/`D347`（落地 S-5 比较位泛型 `null` 报 `E0345`）、`C-4` 关 `D139`；这 5 条衍生同根缺陷（`D282`/`D331`/`D327`/`D347`/`D348`）严禁另开小单重复修。
5. **`D318` 语句位预警已预写进 `C-3` 白名单**：不同根的 `D318`（类型集形参上的用户 `impl` 关联函数 `T.mk(...)`）在语句位若命中 `solver_diff` / `impact_scan`，可能由 `TyCoverageError` 内部崩溃变为失败关闭 `E0348`；`C-3` 实施时须单独核对（不关闭 `D318`）。
6. **`Q2` 选 A 明确保持 `s04` 现行 2 条 `E0345`，不扩大范围**：已从 `C-2` 白名单彻底删除 S-4 收敛，`C-1` 求解器单元测试须直接覆盖 `rework/r01`～`r10` 与 `s01`～`s04` 全部 14 格约束模型。
7. **最新 `S2.8-0` 盘点已合入 `develop`（`3f6f3f9c`）**：其拆单方案在 `Q1`–`Q4` 取推荐方案时零编译器前端改动，因此设计卡 D.3 推荐方案 1（切片 C 与 `S2.8` 并行推进，尽快在 `C99-0` 前收口）。

---

## 流程摩擦

无。
