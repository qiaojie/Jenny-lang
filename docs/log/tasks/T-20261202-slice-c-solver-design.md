# 任务日志：T-20261202-slice-c-solver-design（切片 C 结构设计卡——`D41` 局部双向约束求解器重构）

- **任务 ID：** `T-20261202-slice-c-solver-design`（编排批次 `B-20261202-slice-c-solver-design`，纯文档，`skip_regress: true`）
- **执行方：** `agy-code`
- **工作分支：** `orch/T-20261202-slice-c-solver-design`（基准 `HEAD`：`b0381a12`，对照 `origin/develop`：`699aaf6a`）
- **交接单：** [`T-20261202-slice-c-solver-design.md`](../../handoff/T-20261202-slice-c-solver-design.md)
- **结构设计卡：** [`slice_c_inference_engine_design.md`](../../plan/slice_c_inference_engine_design.md)（双向链接）
- **状态：** 🔎 自检通过，待独立验收（设计评审）

---

## 1. 做了什么

按交接单与[实施 SOP](../../rules/implementation_sop.md) §4.2 完成纯文档结构设计卡 [`docs/plan/slice_c_inference_engine_design.md`](../../plan/slice_c_inference_engine_design.md)，不写实现代码、不改规范/真值源/语料、不起草实施单：

1. **A. 现状盘点（全部基于 `HEAD = b0381a12` 实测并附精确 `文件:行号`）**：
   - 盘点 `verify/decl_check.ts`（149 行）+ `verify/decl_check/` 19 模块（合计 15,444 行）的双向推导入口、`literals.ts` / `commitValueTy` / 四壳 5 处割裂分派（对照架构指南坑 5、坑 7）；
   - 盘点 `FlexMask` 族补丁 132 处（5 文件）与 `D41` 四张多趟归并记账表（`callInst` / `ctorInst` / `assocAmbig` / `assocOverlap` 共 38 处，另 `noteCall`/`noteCtor` 24 处）；
   - 定位到仓库内现存 `r15-s4-accepted` 标签（`9a19db58` → `3acaaf60`，`compiler/` 树同 `8b6fb48b`），实测 `patch_census.py` 六项 + G 列全仓与 `decl_check*` 子表对照基线；
   - 盘点 Core AST 全部 10 类检查器注解字段（`ty`、`coerce`、`inst.{call,ctor,binop,callParamModes}`、`ext`、`ForStmt.{iterFn,itemTy,secondTy}`、`CatchExpr.binderTy`、`PatternLiteral.ty`）的生产者与全部下游消费者；
   - 对 12 条开放/候选台账逐条在 `HEAD = b0381a12` 上写探针实测并归类：同根关闭 6 条（已纳入 `D41`/`D139`/`D308` + 同根自然消失 `D282`/`D331`/`D327`）、已关闭/实测已修 2 条（`D295`/`D250`）、不同根 4 条（`D318`/`D313`/`D293`/`D249`）；
   - 实测 `SH/`（88 格）、`E27`、`E28`、`E29`、`E16` `spec_corpus`、`E36` `ty_audit`、`impact_scan` 目标文件数、`E38` 检查耗时与 `D139` 栈深极限。
2. **SOP §4.2 必备四项**：写明基准 `HEAD` 与精确行号、按架构指南 §1 逐阶段核对下游无平行表/裸名表、附全仓 AST 构造与浅拷贝 grep 触点清单、给出编号必做失败关闭防线 `FC-1`～`FC-12`。
3. **B. 局部双向约束求解器设计**：定义语句/顶层表达式级 `SolveSession`、4 类推断变量（`?int`/`?float`/`?null`/`?T`）、7 类约束、对称无损合一格（附 `core/01 §1.1` 与 `next/01` 逐条语义保持论证）、四壳统一 `ShellContext`（附 `SH/` 关键格手推验算）、单趟实例化与 `D41` 四表退役、`D308` 字面量 `e.ty = T` 方案、诊断不变清单、`D139` 显式堆工作栈方案（目标值 ≥ 2,000 项，待实测）与性能实测方法。
4. **C. 迁移与验证策略**：论证并采用只读离线双树逐节点对拍 `tools/solver_diff.ts` + `tools/impact_scan.ts`（零生产期双跑 `Txx`），明确每单零语义差异门禁、补丁指标分层目标（`decl_check*` `T = 0`、`W ≤ 24`；全仓 `T ≤ 5`、`F ≤ 25`，均为目标值待实测）与逐单撤回变异刀计划。
5. **D. 拆单、撞车与窗口分析**：提出 4 单串行方案（`C-1` → `C-2` → `C-3` → `C-4`），结合 `tickets.ts` 与刚合入的 `docs/plan/s2_8_promotion_plan.md` 实测数据梳理撞车清单与两种实施窗口（推荐方案 1：与零前端改动的 `S2.8` 并行推进）。
6. **E. 确认项两节**：`## 待用户裁定项` 为“无”；`## 请验收线确认项` 列明 4 项工程口径依据。

**台账更新说明：** 无需更新台账（本单为纯设计卡，未修改编译器代码，不关闭台账条目；实测发现的 `D250` 已修待关账与 `D295` 已验收待归档记入下方告知项）。

---

## 2. 提交

- 设计卡提交：`c0a63db8`（`docs(plan)`，`docs/plan/slice_c_inference_engine_design.md`，570 行）
- 日志与交接汇总提交：本提交（`docs(tasks)`）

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

- **未做（按交接单范围）**：未编写任何编译器/运行时/测试实现代码，未改规范与真值源，未起草切片 C 各实施单（待设计评审通过并经用户确认拆单与实施窗口后另行起草）。
- **交接给 `claude-acceptance`（`opus-high`）**：请对照 `HEAD = b0381a12` 抽查设计卡中的 `文件:行号` 断言、复跑 `patch_census` 与 A.6 基线、核对语义保持论证与 A.5 分类依据，并回复 `## 请验收线确认项` 的 4 项工程口径；评审报告写至 `docs/tests/<日期>_slice_c_solver_design_review.md`。

---

## 需留意事项（告知）

1. **`r15-s4-accepted` 标签实测存在**：交接单起草时注记“`git tag` 为空”，但在本 worktree 中 `r15-s4-accepted` 标签实际存在（tag 对象 `9a19db58`，指向 `3acaaf60`，`compiler/` 代码同 `8b6fb48b`），设计卡 A.3 已直接基于该标签实测 `patch_census`。
2. **`SH/` 控制流矩阵实测为 88 格（非交接单所写 80 格）**：`soundness_matrix.ts:5438` 注释仍写“80 格”，但 B2b 已在 `:5549-5557` 追加 8 个浮点族接受格，当前 `HEAD` 实测共 88 格全部通过。
3. **两项候选台账已关闭或实测已修**：`D295` 已在 `compiler.md` 中标注“已验收（根本，随 `G-41`）”，仅待归档至 `compiler_archive.md`；`D250` 在 `HEAD` 上跑原探针 `h12_typeid_view_neg.jn`（4 条 `E0340`）与 `h13b_shadow_generic_renamed.jn`（1 条 `E0340`）已完全满足关闭条件（疑由 `post_inst.ts` 顺手根治），建议后续核实补语料并关闭台账。
4. **A.5 建议随切片 C 一并关闭 3 条同根 `TyCoverageError` 条目**：除用户已纳入的 `D41`、`D139`、`D308` 外，`D282`、`D331`、`D327` 实测为与双向约束求解器直接同根的内部崩溃，重构落地后自然消除，设计卡将其纳入 `C-2`/`C-3` 关闭清单并提醒不要另开小单重复修。
5. **最新 `S2.8-0` 盘点已合入 `develop`（`3f6f3f9c`）**：其拆单方案在 `Q1`–`Q4` 取推荐方案时零编译器前端改动，因此设计卡 D.3 推荐方案 1（切片 C 与 `S2.8` 并行推进，尽快在 `C99-0` 前收口）。

---

## 流程摩擦

无。
