# T-20261118-decl-check-split-design：`decl_check.ts` 拆分结构设计卡

- **Agent：** antigravity
- **状态：** 🔎 自检通过，待独立评审
- **来源：** [`docs/handoff/T-20261118-decl-check-split-design.md`](../../handoff/T-20261118-decl-check-split-design.md)
- **分支和起点：** `decl-split`，`7a426fc5`（`compiler/` 基准同 `e97a8c34`）

## 做了什么

1. **基准核验与 AST 符号级全量清查（[`docs/plan/archive/decl_check_split_design.md`](../../plan/archive/decl_check_split_design.md) §1、§2）：**
   - 核实 `git diff --stat e97a8c34 HEAD -- compiler` 为空；`decl_check.ts` 共 10,154 行 / 583,585 字节，`checkDeclRules` 占 `:1586`–`:9800`（8,215 行），含 255 个内部 `const`/`function`/`let`（`37 constVal + 148 constFn + 8 letVar + 62 fnDecl`，`letFn = 0`）与 20 段直接执行块。
   - 用 `typescript` `TypeChecker` 编写可独立复现脚本对文件顶层状态对象（3 项）、`checkDeclRules` 形参（6 项）、非函数 `const`（37 项）、`let`（8 项）共 **54 项**做读写与原地变异全量审计，逐项落实去向：29 项共享绑定收进 `DeclCheckCtx` 四分组（`in` 13 / `ledger` 9 / `state` 6 / `cache` 2，共 30 个叶字段，上限 ≤32），13 项提升为带 `Readonly*` 标注的模块顶层常量，9 项收敛为单函数形参或局部变量。
2. **强连通分量（SCC）分析与模块拓扑分层（设计卡 §3）：**
   - 对 210 个内部函数跑 Tarjan SCC 实测确认：`synth` 到 `check` 之间无反向调用边（单向 `check → synth`），`instantiateSig` / `memberCallSig` / `opCallOf` 亦不调 `synth` / `check`。
   - 按职责划分为 `verify/decl_check/` 下 16 个子模块 + 薄入口 `verify/decl_check.ts`（100% 覆盖全部顶层与内部项，未分配项 = 0）；15 个模块严格 DAG 单向依赖，仅 `call_sig.ts ↔ synth.ts`（`sigOf ↔ synth`）保留唯一一对 ESM 函数提升互递归。
3. **下游触点、5 段零差异计划与防线清单（设计卡 §4～§8）：**
   - 清点 68 个 `export` 符号外部引用点，确立零 re-export 改写表；逐行模拟 `patch_census.py` 拆分后分布（合计 `5 / 3～4 / 4 / 140 / 34 / 0 / 6` 守恒）；制定 5 段渐进拆分计划、重复定义/转发层自动判据、FC-1～FC-9 防线清单及待裁定项 `R1`～`R4`；记录 2 项顺带发现（不改代码）。

## 提交

- `85018f35`：`[antigravity] docs(plan): decl_check.ts 按职责拆分结构设计卡草案 v1——54 项闭包状态 AST 清查与 DeclCheckCtx 四分组、16 子模块+薄入口拓扑分层（仅 call_sig↔synth 一对互递归，synth→check 实测无反向边）、5 段零差异计划与 FC-1～FC-9 防线；待评审与裁定 R1～R4`
- 本次提交：`docs(tasks)` 补全本任务日志与交接文档完成情况汇总（查询：`git log --grep='^Task: T-20261118-decl-check-split-design'`）。

## 验证

- `git diff --stat e97a8c34 HEAD -- compiler`：输出为空（未改任何代码、规范、语料、工具）。
- 设计卡内全部脚本与命令输出逐块校验：§1 AST 统计块、§2.1 `closure_audit.ts`（`tsc --strict --noEmit` 0 错误，55 行输出逐字节一致）、§4.1 两段 `git grep` 输出、§6 顶层符号唯一性检查脚本（`DUPLICATES=0`）全部实跑核对一字不差。
- 基线门禁实测记录：`patch_census.py compiler` 中 `verify/decl_check.ts` 为 `5 / 3 / 4 / 140 / 34 / 0 / 6`（总计 `51 / 21 / 6 / 267 / 103 / 36 / 9`）；`node tools/check_perf_guard.ts` 3/3 通过（`opt16 0.40s`、`add500 0.65s`、`meth400 1.38s`）。

## 没做 / 交接

- **没做：** 按交接单要求只写设计卡，未改动 `compiler/`、规范、语料或 `docs/tests/patch_census.py`。
- **顺带发现（供验收线决定是否登记台账）：** ① `decl_check.ts:9421`–`:9431` 的 `StructDecl` 不变式检查切换了 `ctx` 但未同步切换 `activeCandidateSets`（设计卡 §8.1 第 1 条）；② `compiler/tools/state_scan.ts:153,:229` 在原生 Windows Node 下存在正反斜杠路径比较不匹配（设计卡 §8.1 第 2 条）。
- **下一步：** 交 `claude-acceptance` 对照 `HEAD` 独立评审 [`docs/plan/archive/decl_check_split_design.md`](../../plan/archive/decl_check_split_design.md)，并请用户裁定 §8.2 的 `R1`～`R4` 后再派发编码任务。
