# T-20261210-ref-2-ownership-dag-and-cfg 任务日志与第 0 步结构设计卡

- **任务 ID：** `T-20261210-ref-2-ownership-dag-and-cfg`（`Ref-2`：`verify/ownership_checker.ts` 按读写矩阵拆无环 DAG 并消除 `borrow_cfg/build.ts` 7 个全局变量）
- **批次与分支：** 批次 [`B-20261210-ref-ownership`](../../orchestrator/batches/B-20261210-ref-ownership/plan.md) · 分支 `orch/T-20261210-ref-2-ownership-dag-and-cfg`（对照基准 `develop`）
- **交接单：** [`docs/handoff/T-20261210-ref-2-ownership-dag-and-cfg.md`](../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md)
- **上位计划：** [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.6、附录 A.3-5
- **合规依据：** [`implementation_sop.md`](../../rules/implementation_sop.md) §4.1、§4.2、§5 G4、[`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1、§2.4、§5 坑 9、[`decl_check_split_design.md`](../../plan/archive/decl_check_split_design.md)
- **状态：** 🔎 自检通过，待独立验收（实现提交 `23cb7b69`）

---

## 1. 基准实测与现状断言（SOP §4.2 第 1 项）

### 1.1 环境、基线哈希与门禁基线

运行环境实测：`Linux 7.0.0-44-generic aarch64` · `node v26.12.1` · `tsc Version 5.9.2`。

在仓库根与 `compiler/` 执行以下命令取得基线实测（`HEAD = b8815f45`，工作区干净）：

```bash
git rev-parse --short HEAD && git status --short \
  && wc -l -c compiler/src/verify/ownership_checker.ts compiler/src/verify/borrow_cfg/build.ts \
  && python3 docs/tests/patch_census.py compiler | grep -E '文件|:--|ownership|borrow_cfg|合计' \
  && (cd compiler && node tools/state_guard.ts && node tools/lower_import_guard.ts && node tools/check_perf_guard.ts)
```

实测结果：

| 指标 | 基线（`b8815f45`）实测 |
| :--- | :--- |
| `verify/ownership_checker.ts` 规模 | **5,761 行 / 288,406 字节**（`class Checker` 含 33 个字段、1 个构造器、178 个方法、1 个 `get arenaEmit` 访问器；其中 `private` 非 `readonly` 字段 **`K = 22`**） |
| `verify/borrow_cfg/build.ts` 规模 | **1,735 行 / 76,443 字节**（45 个顶层函数，7 个模块级 `let` 全局变量） |
| `patch_census.py` 基线 | `verify/ownership_checker.ts`: `S=28, F=5, T=1, R=21, W=14, K=22, G=0`<br>`verify/borrow_cfg/build.ts`: `S=12, F=2, T=2, R=3, W=15, K=0, G=1`<br>全表合计：`S=98, F=38, T=6, R=215, W=161, K=53, G=13` |
| `compiler/src/` 运行期 TS AST 值循环 | **2 处**：`backend/c99/emit_{domains,expr,stmt}.ts`、`verify/decl_check/{call_sig,synth}.ts`（`ownership_checker.ts` 与 `borrow_cfg/build.ts` 均无值循环） |
| `E37`（`tools/state_guard.ts`） | `src` 扫描 **16 项**（登记 16 项：复位 **13**、豁免 **3**），`runtime` 0 项，自检 27/27 通过；其中 `verify/borrow_cfg/build.ts` 占 7 项复位（`opaquePaths`, `chainRefs`, `enumNames`, `selfAlias`, `typeAliases`, `declIdx`, `narrowSeq`） |
| `E43`（`tools/lower_import_guard.ts`） | 扫描 44 个文件，**0 违规**（白名单 2/2），规则自检 39/39 通过 |
| `E38`（`tools/check_perf_guard.ts`） | 5/5 通过：`opt16` CPU 0.59s、`add500` 0.71s、`meth400` 0.74s、`lit_u8_ovf450` 0.73s、`err_field300` 0.72s |

---

## 2. 触点全量扫描、流水线核对与并行零冲突守界（SOP §4.2 第 2～3 项）

### 2.1 全仓检索命令与逐文件触点矩阵

使用可在无 `.git` 导出副本复现的 `grep -rn` 命令在 `compiler/src`、`compiler/tests`、`compiler/tools`、仓库根 `tools/` 与 `docs/tests/` 全量检索：

```bash
grep -rn "ownership_checker" compiler/src compiler/tests compiler/tools tools/ docs/tests/
grep -rn "borrow_cfg/build" compiler/src compiler/tests compiler/tools tools/
grep -rn "resetBorrowCfgState" compiler/src compiler/tests compiler/tools tools/
grep -rn -E '\b(buildBcExpr|toCoreType|expandSurfaceTypeAlias)\b' compiler/src compiler/tests compiler/tools tools/
```

全部命中文件逐一核定如下（未遗漏任何命中文件）：

| 命中文件 | 命中内容与行号 | 改 / 不改 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/verify/ownership_checker.ts` | 5,761L 主文件；导入 `expandSurfaceTypeAlias`/`toCoreType` (`:48`) | **改** | 瘦身为薄编排入口（定义 `checkOwnership` 与 `OwnershipReport`，重导出 5 个公开 `type`：`SemaCode`, `DropStep`, `DropFact`, `FnDropFacts`, `FlowImpl`），主体拆入 `verify/ownership/*.ts`（7 文件） |
| `compiler/src/verify/ownership/*.ts`（新建 7 文件） | 拟新建 `context.ts` / `origin.ts` / `freeze.ts` / `move.ts` / `call.ts` / `bind.ts` / `flow.ts` | **新建** | 严格无环 7 层 DAG |
| `compiler/src/verify/borrow_cfg/build.ts` | 7 个模块级 `let`（`:288,:290,:291,:299,:300,:301,:593`）、`resetBorrowCfgState` (`:304`)、`buildBcExpr` (`:634`)、`toCoreType` (`:674`)、`expandSurfaceTypeAlias` (`:679`)、`buildBorrowCfg` (`:1473`) | **改** | 7 全局变量收敛为显式 `BorrowCfgBuildCtx`；删除 `resetBorrowCfgState`；`buildBcExpr` 转内部；`toCoreType`/`expandSurfaceTypeAlias` 接可选 `BcTypeEnv`/`ReadonlyMap` 参数并默认只读空表 |
| `compiler/src/verify/borrow_cfg/ir.ts` | `BcModule` 定义（`:253-274`） | **微改（仅只读元数据）** | 仅在 `BcModule` 新增可选只读字段 `readonly typeEnv?: BcTypeEnv`（纯数据接口，含 `typeAliases` 与 `declIdx`，系交接单“禁触 `sema/check.ts`、清零 `build.ts` 全局状态、不改 `ir.ts` 语义结构”三项约束交汇下的工程裁断，经第 0 步核对补充 #1 放行），**绝不修改**任何 IR 语义节点（`BcStmt`/`BcExpr`/`BcFn`/`BcParam`）或 `borrow_cfg/types.ts` |
| `compiler/src/state_reset.ts` | 导入 `resetBorrowCfgState` (`:18`)、登记项 (`:48-54`) | **改** | 删除导入与 `verify/borrow_cfg/build.ts` 登记项，`STATE_REGISTRY` 净减 7 个全局变量（16 → 9 项，复位 13 → 6、豁免 3 不变） |
| `docs/tests/patch_census.py` | `DYNAMIC_DIRS` (`:26-32`) | **改** | 新增 `"verify/ownership"`，使 `patch_census.py` 自动扫描 `verify/ownership/*.ts` |
| `compiler/tools/lower_import_guard.ts` | `BACKEND_JS_FORBIDDEN_VERIFY_RE` (`:93`) 与报错文案 (`:356`) | **改** | 正则将 `ownership_checker` 扩为 `ownership(?:_checker)?`，覆盖新目录 `verify/ownership/` 并补 1 条自检用例 |
| `compiler/tests/sema/run_tests.ts` | `FC-10` 守卫测试（`:1246-1262`）硬编码正则切取 `ownership_checker.ts` 内的 `class Checker {` | **改** | 拆类后原正则会切出空串静默假绿；改为扫描 `verify/ownership/context.ts`（`OwnershipFnCtx` / `OwnershipState` / `OwnershipLedger`）与 `verify/ownership/flow.ts`（`FlowState`）并断言 `fields.size > 0`（失败关闭） |
| `compiler/tests/sema/type_tests.ts` | `toCoreType(s.init.src?.ty ?? null)` (`:30,:97`) | **改** | 第 97 行透传 `model.typeEnv`：`toCoreType(s.init.src?.ty ?? null, model.typeEnv)`，不再依赖已消除的模块全局变量 |
| `compiler/tests/runtime/jrt_tests.ts` | 导入 `checkOwnership`/`buildBorrowCfg`/`expandSurfaceTypeAlias` (`:1553-1556`)；独立性断言 `!imp.includes("verify/ownership_checker")` (`:1984`)；`expandSurfaceTypeAlias` 1 参回调 (`:2115,:2122,:2127,:2167,:2173,:2315`) | **微改（1 行）** | `:1984` 改为 `!imp.includes("verify/ownership")` 覆盖新目录；其余调用处因 `expandSurfaceTypeAlias` 保持 1 参默认兼容与 `checkOwnership` 签名不变，零改动 |
| `docs/rules/compiler_architecture_guide.md` | §1 图 (`:34`)、§2.4 表 (`:129-130`)、§3 速查表 (`:205`)、§5 坑 9 (`:252`) | **改** | 刷新 `verify/ownership/` 7 模块架构与 `borrow_cfg/build.ts` 零全局状态说明（注：§3 L206 已有 `W0302` 非规范 `shared` 说明，无需重复补行） |
| `tools/tests/ref0_guards_test.ts` | 第 `[2]` 段（`:136-152`）仅检查 `ownership_checker.ts` 不定义/不转出/不被导入 `SemaDiagnostic` | **改** | 按第 0 步核对补充 #3 扩展覆盖 `verify/ownership/*.ts`（路径正则匹配 `ownership(?:_checker\|/[^"']*)?\.ts`），并在 G4 实跑全过 |
| `docs/tests/**`（79 个历史验收报告与一次性变异探针脚本，如 `mutations.mjs`、`r_mutate.py`） | 历史存档引用 `ownership_checker.ts` 路径 | **不改** | 历史存证与只读记录，不在常驻 `regress` 内，不改写 |
| `compiler/src/sema/check.ts` | `import { buildBorrowCfg }` (`:14`)、`import { checkOwnership, type FlowImpl, type FnDropFacts }` (`:18`) | **不改** | 并行零冲突禁区；保持 `buildBorrowCfg` 与 `checkOwnership` 导出签名 100% 不变 |
| `compiler/src/verify/flow_summary.ts` | `import type { FlowImpl } from "./ownership_checker.ts"` (`:15`) | **不改** | `ownership_checker.ts` 保持 `export type { FlowImpl }` |
| `compiler/src/verify/effect_inferencer.ts` | `import type { DropStep, FnDropFacts } from "./ownership_checker.ts"` (`:21`) | **不改** | `ownership_checker.ts` 保持 `export type { DropStep, FnDropFacts }` |
| `compiler/src/sema/{type_names,bound_alias,predicates,drop_eff}.ts`、`compiler/src/core/{arena_access,drop_hook,operator_attr}.ts`、`compiler/src/verify/{ty_coverage,syntax_checker,decl_check/decl_index,arena/arena_provenance,borrow_cfg/types}.ts`、`compiler/src/backend/js/gen.ts`、`compiler/tools/ty_audit.ts`、`compiler/tests/{sema/flow_summary_tests,sema/m2_gate,lower/c99_abi_lower_tests,builtins/run_tests,spec_corpus/E0515/E0515-N57.jn}` | 仅注释引用或保持兼容的 `buildBorrowCfg` / `checkOwnership` 调用 | **不改** | 导出签名不变且非本单触点 |

### 2.2 全流水线平行状态表与裸名表核对（对照架构图纸 §1）

| 流水线阶段 | 与 `borrow_cfg` / `ownership` 的数据契约 | 本单是否改契约 | 平行状态表 / 裸名表核查 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁（`check_file.ts`） | 无直接依赖 | 否 | 无 |
| 2. Core 去糖与名字解析（`core/lower.ts`, `resolve/resolver.ts`） | 向 `buildBorrowCfg` 传入 `CoreModuleFile`、`opaque`、`declRefs` | 否 | 无新增路径解析或裸名表 |
| 3. 中立纯语义层（`sema/*`） | 被只读消费（`predicates`/`drop_eff`/`bound_alias`/`type_names`） | 否（禁触） | 无新增平行实现 |
| 4a. 声明与定型（`verify/decl_check/`） | `decl_check` 写 `node.ty`/`coerce`/`inst`；`sharedDeclIdx` 传入 `buildBorrowCfg` | 否（禁触） | 仍唯一复用 `sharedDeclIdx` / `buildIndex`，不新建第二张索引表 |
| 4b. 借用 CFG 构造（`verify/borrow_cfg/build.ts`） | 7 全局变量收敛为单次调用内显式 `BorrowCfgBuildCtx`，只读 `typeEnv` 挂于 `BcModule.typeEnv` | 仅去全局，IR 语义不变 | 消除 7 项模块级全局状态，无新增平行表 |
| 4c. 所有权检查（`verify/ownership_checker.ts` + `verify/ownership/*`） | 消费 `BcModule` 与 `externalImpls`，返回 `OwnershipReport` | 否 | 消除 5 个多余字段，其余 28 字段按读写矩阵收窄，无平行状态表 |
| 4d. 边界/Effect（`bounds_prover.ts`, `effect_inferencer.ts`, `flow_summary.ts`） | 仅类型引用 `FlowImpl`/`DropStep`/`FnDropFacts` 并消费 `OwnershipReport` | 否 | 无 |
| 5–6. 降级层与双后端（`backend/lower/`, `backend/js/`, `backend/c99/`, `compiler/runtime/`） | `E43` 硬隔离禁止导入 `verify/ownership*` 与 `verify/borrow_cfg*` | 否（禁触） | 扩展 `lower_import_guard.ts` 覆盖 `verify/ownership/` |

### 2.3 并行零冲突硬边界确认

与并行批次 `B-20261210-std-found-2`（`Std-Found-2a` / `Std-Found-2b`）严格隔离，本单**绝不修改**：
- `compiler/src/sema/**`
- `compiler/src/verify/decl_check/**`
- `compiler/src/backend/**`
- `compiler/runtime/**`
- `library/**`
- `runtime/**`
- `docs/ledger/**`

---

## 3. `ownership_checker.ts` 33 字段实测读写矩阵（拆前 vs 拆后，反数字游戏证明）

### 3.1 可复现 TS AST 符号级审计方法

使用项目自带 `typescript`（`ts.createProgram` + `TypeChecker`）扫描 `compiler/src/verify/ownership_checker.ts` 中 `class Checker` 的全部 **33 个成员字段**（其中 **22 个 `private` 非 `readonly` 字段**即 `patch_census.py` 的 `K = 22`，另有 11 个 `readonly` / 公开字段）与全部 **178 个方法 + `constructor` + `get arenaEmit`**，按符号精确分辨 `W`（重赋值）、`M`（容器/属性原地变异）、`R`（读取），并额外核查经局部变量别名引发的间接容器写（如 `checkBind:1785` `const frame = this.stack[...]; frame.push(...)`）及 `Binding` 槽字段变异。

### 3.2 完整 33 字段拆前 vs 拆后读写矩阵

> **拆前状态（`b8815f45`）：** 全部 33 个字段均挂在 5,761 行的单一 `class Checker` 上，全部 179 个方法共享无隔离的 `this.*` 读写权限（单石耦合面 = **179 方法 / 5,761 行**）。
> **拆后状态：** 按真实最小权限切分为 4 类归属——① **彻底消除 5 项**（转纯函数形参 / `flow.ts` 私有 `FlowState` / 纯辅助函数）；② **不可变只读输入 `ctx.in`（3 项）**；③ **仅 `flow.ts` 单写函数帧上下文 `ctx.fn`（8 项）**；④ **账本 `ctx.ledger`（7 项）**；⑤ **收窄活跃状态 `ctx.state`（10 项，其中 5 项仅 `flow.ts` 单写、1 项仅 `freeze.ts` 单写）**。`OwnershipCtx` 叶字段总数 = **28**（净减 5 项，且零业务回调字段）。

| # | 字段名 | 行号 | `K`? | 拆前实测访问方法集（`W/M` · `R`） | 拆后归属 | 拆后写/变模块（`W/M`） | 拆后读模块（`R`） | 权限收窄说明 |
| :-: | :--- | --: | :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `erasing` | `:832` | `[K]` | `W=[erasedOrigin]` `R=[erasedOrigin,originOfCore]` | **彻底消除（`origin.ts` 递归形参 `erasing?: BcExpr \| null`）** | **0（无可变状态）** | `origin`（纯形参） | 递归防重入守卫改为 `originOf`/`originOfCore` 显式只读参数，零可变字段 |
| 2 | `contractAccum` | `:453` | `[K]` | `W=[originSet]` `M=[callApply,loopRollbackPoint]` `R=[callApply,loopRollbackPoint,originSet]` | **彻底消除（`origin.ts` 局部形参 `via?: Set<string> \| null`）** | **0（无共享状态）** | `origin`（局部集） | 经调用图核实 `originSet` 永不调用 `checkLoop`/`checkExpr`，循环回滚点处恒为 `null`；改为 `originSet` 局部 `new Set()` 向下透传 |
| 3 | `flow` | `:398` | `[K]` | `W(8)=[checkBranch,checkClosureBody,checkCoalesce,checkExpr,checkFn,checkLoop,checkStmtBody,jumpLoop]` `R(9)` 全在 `flow` | **彻底消除出 `OwnershipCtx`（`flow.ts` 私有 `FlowState.flow`）** | `flow`（**1 模块私有**） | `flow`（**1 模块私有**） | 其余 6 模块完全不可见 |
| 4 | `stmtHookMarks` | `:425` | `[K]` | `M=[checkStmt,loopRollbackPoint]` `R=[loopRollbackPoint]` | **彻底消除出 `OwnershipCtx`（`flow.ts` 私有 `FlowState.stmtHookMarks`）** | `flow`（**1 模块私有**） | `flow`（**1 模块私有**） | 其余 6 模块完全不可见 |
| 5 | `resolveCoreExprTy` | `:492` | — | `R=[arenaBorrowCall,checkBind,originOfCore]` | **彻底消除（`context.ts` 纯函数 `resolveCoreExprTy(ctx, x)`）** | **0** | `origin, bind` | 消除字段闭包，直接调用 `expandSurfaceTypeAlias(x.ty ?? null, ctx.in.model.typeEnv?.typeAliases)` |
| 6 | `model` | `:402` | — | `W=[constructor]` `R(29)` | `ctx.in.model`（`readonly`） | **0（构造期一次）** | 全部 7 模块只读 | 不可变模块输入 |
| 7 | `dropEffEnv` | `:422` | — | `W=[constructor]` `R=[containsUserDrop]` | `ctx.in.dropEffEnv`（`readonly`） | **0（构造期一次）** | `freeze`（1 模块） | 不可变 `DropEff` 环境 |
| 8 | `env` | `:403` | — | `R(7)` | `ctx.in.env`（`readonly TypeEnv`） | **0（构造期一次）** | `context, origin, call` | `builtinSig` 接口适配器（构造期一次绑定，无运行期写入） |
| 9 | `curFn` | `:409` | `[K]` | `W=[checkExpr,checkFn]` `R(5)` | `ctx.fn.curFn` | **`flow`（1 模块）** | `context, move, flow` | 仅 `checkFn`/闭包入出口写，其余 6 模块只读 |
| 10 | `curRet` | `:412` | `[K]` | `W=[checkExpr,checkFn]` `R(5)` | `ctx.fn.curRet` | **`flow`（1 模块）** | `origin, move, flow` | 仅 `flow` 单写 |
| 11 | `curTypeParams` | `:413` | `[K]` | `W=[checkExpr,checkFn]` `R(8)` | `ctx.fn.curTypeParams` | **`flow`（1 模块）** | `context, origin, flow` | 仅 `flow` 单写 |
| 12 | `viewParams` | `:415` | `[K]` | `W=[checkFn]` `R(2)` | `ctx.fn.viewParams` | **`flow`（1 模块）** | `context, origin` | 仅 `flow` 单写 |
| 13 | `legalRet` | `:417` | `[K]` | `W=[checkExpr,checkFn]` `R(2)` | `ctx.fn.legalRet` | **`flow`（1 模块）** | `origin, flow` | 仅 `flow` 单写 |
| 14 | `inDrop` | `:400` | `[K]` | `W=[checkFn]` `R(3)` | `ctx.fn.inDrop` | **`flow`（1 模块）** | `context, move, bind` | 仅 `flow` 单写 |
| 15 | `selfType` | `:401` | `[K]` | `W=[checkFn]` `R=[ownPlace]` | `ctx.fn.selfType` | **`flow`（1 模块）** | `move`（1 模块） | 仅 `flow` 单写、`move` 单读 |
| 16 | `movedOutLocalArenas` | `:520` | `[K]` | `W=[checkFn]` `R(6)` | `ctx.fn.movedOutLocalArenas` | **`flow`（1 模块）** | `move, call, bind, flow` | 仅 `flow` 单写 |
| 17 | `diagnostics` | `:394` | — | `M=[err,loopRollbackPoint]` `R=[checkAssign,loopRollbackPoint]` | `ctx.ledger.diagnostics` | `context`（追加）, `flow`（回滚） | `bind`（长度）, `flow` | 输出账本 |
| 18 | `unknownSites` | `:396` | — | `W=[checkBind,loopRollbackPoint]` `R=[loopRollbackPoint]` | `ctx.ledger.unknownSites` | `bind`（计数）, `flow`（回滚） | `flow` | 输出账本 |
| 19 | `impls` | `:434` | — | `M=[checkFn,constructor]` `R=[callApply,calleeKey]` | `ctx.ledger.impls` | `context`（初装）, `flow`（`checkFn` 末尾） | `origin`（1 模块） | 跨函数流摘要产出表 |
| 20 | `dropLog` | `:442` | — | `M=[checkFn,loopRollbackPoint,noteDrop]` `R=[checkFn,loopRollbackPoint]` | `ctx.ledger.dropLog` | `context`（`noteDrop`）, `flow`（清空/回滚） | `flow`（1 模块） | 函数级析构事实日志 |
| 21 | `tmps` | `:444` | — | `M(7)` `R(12)` | `ctx.ledger.tmps` | `context`（`noteTemp`/`settleTemps`）, `flow`（重置/回滚/分支） | `context, flow` | 语句级临时值追踪账本 |
| 22 | `dropFacts` | `:446` | — | `M=[checkFn]` `R=[]` | `ctx.ledger.dropFacts` | **`flow`（1 模块）** | 外部报告消费 | 仅 `checkFn` 末尾追加 |
| 23 | `gcViewReported` | `:475` | — | `M=[errGcView]` `R=[errGcView]` | `ctx.ledger.gcViewReported` | **`context`（1 模块私有）** | **`context`（1 模块私有）** | 仅 `errGcView` 读写，单模块封装 |
| 24 | `loops` | `:399` | `[K]` | `W=[checkClosureBody,checkFn]` `M=[checkLoop]` `R=[checkClosureBody,jumpLoop,noteForOwnExits]` | `ctx.state.loops` | **`flow`（1 模块）** | `context`（`noteForOwnExits`）, `flow` | 仅 `flow` 写栈，下游只读 |
| 25 | `fences` | `:448` | `[K]` | `M=[checkStmtBody]` `R=[guardSources]` | `ctx.state.fences` | **`flow`（1 模块）** | `origin`（1 模块） | `flow` 压/弹围栏、`origin` 单读 |
| 26 | `frameScopeSeqs` | `:432` | `[K]` | `W=[checkFn,loopRollbackPoint]` `M=[checkClosureBody,checkLoop]` `R=[loopRollbackPoint,originOfCore]` | `ctx.state.frameScopeSeqs` | **`flow`（1 模块）** | `origin, flow` | 仅 `flow` 维护水位、`origin` 读栈顶 |
| 27 | `closureBoundary` | `:440` | `[K]` | `W=[checkExpr]` `M=[checkExpr,loopRollbackPoint]` `R(6)` | `ctx.state.closureBoundary` | **`flow`（1 模块）** | `context, origin, flow` | 仅 `flow` 进出闭包岛写/回滚 |
| 28 | `armOrg` | `:419` | `[K]` | `W=[loopRollbackPoint]` `M=[checkBlock,checkBranch]` `R(6)` | `ctx.state.armOrg` | **`flow`（1 模块）** | `origin, flow` | 仅 `flow` 记录臂尾/回滚、`origin` 查表 |
| 29 | `curImpl` | `:416` | `[K]` | `W=[checkExpr,checkFn]` `M=[recordFlowImplEdge,recordReborrowDest,recordReborrowRet]` `R(7)` | `ctx.state.curImpl` | `flow`（生命期）, `origin`（加边） | `origin, flow` | 仅 `flow` + `origin` 2 模块 |
| 30 | `seqCounter` | `:420` | `[K]` | `W=[checkBind,checkExpr,checkFn,loopRollbackPoint]` `R(6)` | `ctx.state.seqCounter` | `bind`（新绑定）, `flow`（递增/回滚） | `flow` | 2 模块写、1 模块读 |
| 31 | `stmtHooks` | `:424` | `[K]` | `M=[checkLoop,checkStmt,loopRollbackPoint,noteStmtHook]` `R(4)` | `ctx.state.stmtHooks` | `freeze`（`noteStmtHook` 压入）, `flow`（弹出/回滚） | `freeze, flow` | 2 模块协同 |
| 32 | `callReserve` | `:3640` | `[K]` | `W=[checkAssign,checkCallModes,checkExpr,evalSiblings]` `R(8)` | `ctx.state.callReserve` | **`freeze`（1 模块经 `withCallReserve` 封装）** | **`freeze`（1 模块）** | 原 4 模块散落配对改写收敛为 `freeze.ts:withCallReserve(ctx, fn)` 唯一入口（`bind`/`call`/`flow` 仅调用封装函数，不再直接写字段） |
| 33 | `stack` | `:397` | `[K]` | `W(6)=[flow]` `M=[checkBlock,checkCallModes,checkClosureBody]` + 间接 `frame.push` (`checkBind:1785`)；`R(21)` | `ctx.state.stack` | 帧结构：`flow`（克隆/切栈/推弹）、`bind`（向栈顶帧追加绑定）、`call`（临时接收者帧推弹） | `context, origin, freeze, move, call, bind, flow` | 词法绑定主栈；**透明说明**：`Binding` 槽内字段（`state`/`origin`/`loan`/`loanGen`/`activeGens`/`guardSrcs`/`arenaDomain*`）仍按语义由 `context`（`markMoved`）、`origin`（`absorbDest`）、`call`（`applyCallAbsorb`）、`bind`（`checkAssign`）、`move`（`ownPlace`/`returnWholeBinding`）、`flow`（`phiMoved`/`noteBackEdges`）原地更新 |

**量化收窄汇总（对照附录 A.3-5）：**
- 22 个 `[K]` 可变字段中：**4 项彻底消除出 `OwnershipCtx`**（`erasing`、`contractAccum` 归零状态，`flow`、`stmtHookMarks` 下沉为 `flow.ts` 私有 `FlowState`）；**13 项收敛为 `flow.ts` 单写者**（`ctx.fn` 8 项 + `loops`/`fences`/`frameScopeSeqs`/`closureBoundary`/`armOrg` 5 项）；**1 项收敛为 `freeze.ts` 单写者**（`callReserve` 经 `withCallReserve`）；仅 **4 项**（`curImpl`、`seqCounter`、`stmtHooks`、`stack`）存在 2～3 模块窄写面。
- 11 个非 `[K]` 字段中：**1 项消除**（`resolveCoreExprTy` 转纯函数），3 项为只读输入 `ctx.in`，7 项归账本 `ctx.ledger`（其中 `gcViewReported` 单模块封装于 `context.ts`，`dropFacts` 单模块写入于 `flow.ts`）。

---

## 4. `verify/ownership/` 7 模块严格无环 DAG 设计与扩展 Seam

### 4.1 原方法级 Tarjan SCC 实测与破环证明

在 `b8815f45` 上对 `class Checker` 全部 178 个方法运行 Tarjan 强连通分量算法，实测原单石存在 **2 个非平凡方法级 SCC**：
1. **SCC-1（8 方法）**：`callApply, erasedOrigin, loanOf, originOf, originOfCore, originSet, placeRoots, placeRootsOrTemp`——`callApply` 本质是调用表达式的纯 `Origin`/`Loan` 传播器（仅调用 `context` + `origin` 内部函数，零 `freeze`/`move`/`call`/`bind`/`flow` 依赖）。将其与 `calleeKey` 一起归入 **Layer 2 `origin.ts`** 后，SCC-1 **完全内聚在单个模块内**，对外无环。
2. **SCC-2（26 方法）**：涵盖 `move` / `call` / `bind` / `flow` 之间的递归 AST 下降。实测跨职责反向边仅有两类：
   - `checkAssign` 调用 `call.ts` 的 `checkReceiver` / `checkArg`（`placeCall` 与 `@operator("[]=")`/`@operator("+=")`），而 `call.ts` 调用 `move.ts` 的 `ownPlace` / `consumeInit`；`checkBind`/`checkAssign` 仅被 `flow.ts`（`checkStmtBody`）调用。→ 将 `borrowTy` / `checkBind` / `checkAssign` 拆为 **Layer 6 `bind.ts`**（位于 `move.ts`→`call.ts` 之上、`flow.ts` 之下），彻底消除 `move ↔ call` 互依赖。
   - `move.ts`（8 函数）、`call.ts`（3 函数）、`bind.ts`（2 函数）共 **13 条向上边（36 处调用点）全部指向唯一入口 `flow.ts:checkExpr`**。→ 通过 `context.ts` 定义纯函数类型 `export type EvalExpr = (e: BcExpr) => void`，由 `flow.ts` 将 `evalExpr` 作为**显式形参**向下传入 `bind.ts` / `call.ts` / `move.ts`（**零回调字段写入 `OwnershipCtx`**），13 条向上边全部归零！

### 4.2 严格无环 8 文件 DAG 拓扑图

```mermaid
flowchart TD
  ENTRY["Layer 8 · verify/ownership_checker.ts (~40L)<br/>checkOwnership / OwnershipReport + 5 公开 type 重导出"]
  FLOW["Layer 7 · verify/ownership/flow.ts (~1,030L)<br/>checkFn / checkBranch / checkLoop / checkStmt / checkExpr<br/>私有 FlowState(flow, stmtHookMarks) · 注入 evalExpr"]
  BIND["Layer 6 · verify/ownership/bind.ts (~440L)<br/>borrowTy / checkBind / checkAssign"]
  CALL["Layer 5 · verify/ownership/call.ts (~500L)<br/>checkCall / checkCallModes / applyCallAbsorb / checkArg / checkReceiver"]
  MOVE["Layer 4 · verify/ownership/move.ts (~700L)<br/>ownPlace / copyPlace / placeWriteError / consumeInit / checkReturn*<br/>★ 预留 P39-2 yield own 扩展 Seam"]
  FREEZE["Layer 3 · verify/ownership/freeze.ts (~530L)<br/>frozenPlace / exclusivePlace / stmtHooks / reserveConflict / withCallReserve"]
  ORIGIN["Layer 2 · verify/ownership/origin.ts (~1,380L)<br/>originOfCore / erasedOrigin / loanOf / callApply / checkRetView / absorbDest / Arena&Guard<br/>★ 预留 FFI-2 FfiLoan / ffiLoanRet 扩展 Seam"]
  CTX["Layer 1 · verify/ownership/context.ts (~1,160L)<br/>SemaCode / FIX / OwnershipCtx(in, fn, ledger, state) / Binding / Drop 账本 / 基础查询"]

  ENTRY --> CTX
  ENTRY --> FLOW
  FLOW --> BIND
  FLOW --> CALL
  FLOW --> MOVE
  FLOW --> FREEZE
  FLOW --> ORIGIN
  FLOW --> CTX
  BIND --> CALL
  BIND --> MOVE
  BIND --> FREEZE
  BIND --> ORIGIN
  BIND --> CTX
  CALL --> MOVE
  CALL --> FREEZE
  CALL --> ORIGIN
  CALL --> CTX
  MOVE --> FREEZE
  MOVE --> ORIGIN
  MOVE --> CTX
  FREEZE --> ORIGIN
  FREEZE --> CTX
  ORIGIN --> CTX
```

**全图验证结论（已通过 TS AST 边检查脚本实测）：**
- 8 个文件严格满足 `rank(target) < rank(source)`：**0 值循环、0 类型循环**；
- `compiler/src/` 全仓运行期值循环维持 **2 处**不增。

### 4.3 全部符号逐模块归属与扩展 Seam 清单

| 层级与文件 | 预计行数（目标值，待实测） | 归属方法与顶层符号（178 方法 + 构造器 + 访问器 + 全部顶层声明，100% 覆盖） | 预留扩展 Seam / 职责要点 |
| :--- | --: | :--- | :--- |
| **Layer 1**<br>`verify/ownership/context.ts` | ~1,160 | **顶层类型与常量**：`SemaCode`, `FIX`, `EMPTY_PARAMS`, `E0106..W0202`, `LoopExits`, `ReserveEntry`, `CallReserve`, `BranchDest`, `Binding`, `DropStep`, `DropSrc`, `DropFact`, `FnDropFacts`, `TmpEntry`, `FlowImpl`, `Place`, `GuardSrc`, `guardSrcKey`, `dedupGuardSrc`, `unionGuardSrc`, `GUARD_OTHER`, `builtinContainerHost`, `isWhole`, `EvalExpr`, `OwnershipIn`, `OwnershipFnCtx`, `OwnershipLedger`, `OwnershipState`, `OwnershipCtx`, `createOwnershipCtx`, `resolveCoreExprTy`, `arenaEmit`<br>**66 个原方法**：`err`, `errGcView`, `gcCrossesEdge`, `gcInvolves`, `warnGuard`, `loanTok`, `parseLoanTok`, `bindingLoanSelf`, `isExclusiveBinding`, `bindingMatchesLoan`, `isMutSliceExclusiveBuiltin`, `viewScope`, `concreteViewScope`, `isViewTy`, `isDynTy`, `isMutDynTy`, `toDyn`, `heapUnbox`, `isPlaceExpr`, `classify`, `fieldType`, `placeType`, `lookup`, `lookupDepth`, `bindLabel`, `captureGuard`, `isBuiltinAsSliceCall`, `isSingleSliceIndex`, `hasSingleSliceIndexInChain`, `rootPath`, `hasProjection`, `peelOwn`, `paramBinding`, `cloneOf`, `needsDrop`, `dropFrame`, `dropAll`, `markMoved`, `bindingMayDrop`, `noteDrop`, `noteBindingDrop`, `noteExitTemps`, `noteForOwnExits`, `noteExitEdge`, `notePlaceFailEdges`, `noteErasure`, `noteTemp`, `claimTemp`, `settleTemps`, `noteBuiltinDrops`, `reachTy`, `bindingAt`, `tyOf`, `isRangeIndex`, `indexOpCall`, `isNeverCall`, `tokInfo`, `tokRootForm`, `pureViewTy`, `lookupTokenBinding`, `lookupParam`, `plainPath`, `effTyOf`, `variantPayload`, `ownMoves` | `FlowImpl` 与 `OwnershipCtx` 唯一定义处；所有顶层常量表显式 `Readonly*` / `as const`（满足 `E37`） |
| **Layer 2**<br>`verify/ownership/origin.ts` | ~1,380 | **36 个原方法**：`erasedOrigin`, `originSet`, `originOf`, `originOfCore`, `loanSet`, `loanOf`, `exprHoldsExclusiveLoan`, `placeRoots`, `placeRootsOrTemp`, `hostLockTokens`, `calleeKey`, `callApply`, `checkRetView`, `recordReborrowRet`, `recordReborrowDest`, `recordFlowImplEdge`, `absorbDest`, `absorbAssign`, `paramOutlivesSource`, `borrowsParamStorage`, `originIsViewHandoff`, `arenaBorrowCall`, `r4LocalsOf`, `arenaDomainOfExpr`, `arenaDomainLocksOfExpr`, `isFromArenaTrivialObj`, `guardSources`, `mayCarryGuard`, `noteAwaitWithGuards`, `tailGuards`, `guardFlowOut`, `noteFenceReturn`, `noteFenceStore`, `fenceLocalOwner`, `ownedPrefix`, `noteAssignGuard` | **★ `FFI-2` 扩展 Seam**：`FfiLoan` / `ffiLoanRet` / `Temp_ffi` 的溯源（`originOfCore`/`erasedOrigin`）、跨调用传播（`callApply`）、返回逃逸（`checkRetView`）与 `mut` 吸收（`absorbDest`）全部集中于本文件 |
| **Layer 3**<br>`verify/ownership/freeze.ts` | ~530 | **24 个原方法 + 新增 `withCallReserve`**：`arenaDomainLockHit`, `frozenHit`, `frozenPlace`, `noteStmtHook`, `nonViewBorrowOf`, `stmtHookBlocks`, `tokenHitsBinding`, `provenNonViewTy`, `openGeneric`, `provenNonViewExpr`, `rejectSameRootValue`, `containsUserDrop`, `checkFrozen`, `exclusiveHit`, `exclusivePlace`, `guardLockHit`, `tokKey`, `buildReserveEntry`, `entriesOverlap`, `ownHitsMutReserve`, `reserveOriginRoots`, `ownHitsReserve`, `reserveConflict`, `reserveAdd` + `withCallReserve` | 唯一访问 `ctx.state.callReserve` 的模块；集中冻结锁 `E0202` 与实参预约冲突 |
| **Layer 4**<br>`verify/ownership/move.ts` | ~700 | **19 个原方法**：`redundantOwn`, `consumeInit`, `checkStoredHeapFnDeref`, `consumeInitBody`, `copyTempSliceIndex`, `evalProducedValue`, `checkReturnArmTail`, `checkReturn`, `checkReturnConsume`, `returnWholeBinding`, `noteMoved`, `partialMoved`, `copyPlace`, `tornTypeName`, `ownPlace`, `alreadyMoved`, `isReadGuardTy`, `placeWriteError`, `checkPlaceWritable` | **★ `P39-2` 扩展 Seam**：`yield own` 消费移交、位置可写性与部分移交检验集中于本文件（8 个涉及子表达式求值的函数显式接收 `evalExpr: EvalExpr`） |
| **Layer 5**<br>`verify/ownership/call.ts` | ~500 | **13 个原方法**：`effective`, `checkArg`, `evalSiblings`, `zipArgs`, `guardAccess`, `noteGuardOwnArg`, `noteUnknownSigOwnArgs`, `checkReceiver`, `callSig`, `checkCall`, `pipeMut`, `checkCallModes`, `applyCallAbsorb` | 调用实参、接收者与 `mut` 吸收编排（3 个函数显式接收 `evalExpr: EvalExpr`） |
| **Layer 6**<br>`verify/ownership/bind.ts` | ~440 | **3 个原方法**：`borrowTy`, `checkBind`, `checkAssign` | 绑定初始化与赋值语句完整语义（`checkBind` / `checkAssign` 显式接收 `evalExpr: EvalExpr`） |
| **Layer 7**<br>`verify/ownership/flow.ts` | ~1,030 | **私有类型与常量**：`Flow`, `LOOP_GUARD_PASS_CAP`, `FlowState`<br>**顶层辅助**：`deferredIn`<br>**18 个原方法**：`runOwnership` (原 `run`), `checkFn`, `checkStmts`, `checkBlock`, `jumpLoop`, `phiMoved`, `checkBranch`, `blockExit`, `checkLoop`, `loopRollbackPoint`, `mergeGuardDelta`, `saturateFenceSrc`, `noteBackEdges`, `checkClosureBody`, `checkStmt`, `checkStmtBody`, `checkCoalesce`, `checkExpr` | 控制流主干、循环不动点回滚点、`ctx.fn` 唯一写者、`FlowState` 私有宿主；向 `bind`/`call`/`move` 注入 `(e) => checkExpr(ctx, fs, e)` |
| **Layer 8**<br>`verify/ownership_checker.ts` | ~40 | **稳定对外入口**：`export interface OwnershipReport`、`export function checkOwnership(model, externalImpls?)`、以及 5 个既有纯类型重导出 `export type { SemaCode, DropStep, DropFact, FnDropFacts, FlowImpl } from "./ownership/context.ts"` | **0 运行期转发壳**（无任何 `export { fn } from`）；保持 `sema/check.ts`、`effect_inferencer.ts`、`flow_summary.ts` 与全部单测零破坏 |

---

## 5. `verify/borrow_cfg/build.ts` 消除 7 个全局变量改造清单

### 5.1 7 个全局变量实测访问矩阵

在 `b8815f45` 上通过 TS AST `TypeChecker` 实测全部 7 个模块级 `let` 与全部 45 个顶层函数：

| 全局变量 | 行号 | 类型 | 拆前写/变函数 | 拆前读函数 | 改造后归属 |
| :--- | --: | :--- | :--- | :--- | :--- |
| `opaquePaths` | `:288` | `ReadonlySet<object>` | `buildBorrowCfg`, `resetBorrowCfgState` | `isOpaquePath` | `bctx.opaquePaths`（`readonly`） |
| `chainRefs` | `:290` | `ReadonlyMap<object, DeclRef>` | `buildBorrowCfg`, `resetBorrowCfgState` | `buildBcExprNode`, `desugarStmt`, `opaquePath` | `bctx.chainRefs`（`readonly`） |
| `enumNames` | `:291` | `Set<string>` | `buildBorrowCfg`, `resetBorrowCfgState` | `buildBcExprNode` | `bctx.enumNames` |
| `selfAlias` | `:299` | `SelfAliasInfo \| null` | `buildBorrowCfg`, `pushFn`, `registerSig`, `resetBorrowCfgState` | `buildBorrowCfg`, `coreType`, `pushFn`, `registerSig` | `bctx.selfAlias`（沿用原 `try ... finally` 成对保存恢复；`buildBorrowCfg` 结束时恒为 `null`） |
| `typeAliases` | `:300` | `Map<string, TypeAliasDecl>` | `buildBorrowCfg`, `resetBorrowCfgState` | `buildBorrowCfg`, `coreType`, `expandSurfaceTypeAlias`, `implOwner`, `implTarget` | `bctx.typeAliases` + 构造完成后挂入 `BcModule.typeEnv.typeAliases`（只读视图） |
| `declIdx` | `:301` | `DeclIndex \| null` | `buildBorrowCfg`, `resetBorrowCfgState` | `buildBcExprNode`, `buildBorrowCfg`, `coreType` | `bctx.declIdx` + 构造完成后挂入 `BcModule.typeEnv.declIdx` |
| `narrowSeq` | `:593` | `number` | `buildBorrowCfg`, `narrowBind`, `resetBorrowCfgState` | — | `bctx.narrowSeq`（每次 `buildBorrowCfg` 构造全新 `bctx` 从 `0` 起计） |

### 5.2 函数签名字面改造清单（45 个顶层函数全覆盖）

- **删除（1 个）**：`resetBorrowCfgState` (`:304-312`)；同步从 `compiler/src/state_reset.ts` 移除导入（`:18`）与 `STATE_REGISTRY` 条目（`:48-54`）。
- **新增局部显式上下文与只读导出环境**：
  - `interface BorrowCfgBuildCtx`（`build.ts` 内部）：含全部 7 个字段；
  - `export interface BcTypeEnv`（`verify/borrow_cfg/ir.ts`，纯只读类型）：`{ readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>; readonly declIdx: DeclIndex | null }`，挂为 `BcModule` 可选只读属性 `readonly typeEnv?: BcTypeEnv`；
  - `const EMPTY_TYPE_ALIASES: ReadonlyMap<string, TypeAliasDecl> = new Map();`（显式 `ReadonlyMap` 标注，满足 `E37` `declaredReadonly` 规则，不触发状态扫描）。
- **内部需要透传 `bctx: BorrowCfgBuildCtx` 的函数（26 个，含原 `buildBcExpr` 转内部）**：
  `coreType`（改为接受 `typeEnv: BcTypeEnv` + `selfAlias: SelfAliasInfo | null`）, `initExprs`, `isOpaquePath`, `opaquePath`, `ctorTypeArgs`, `fieldExprs`, `armStmts`, `patternBinds`, `bindStmt`, `patternBindStmts`, `collectCond`, `narrowBind`, `buildBindStmts`, `isBindStmts`, `buildBcExpr`（经全仓 grep 确认外部 0 调用方，移除多余 `export` 并收 `bctx`）, `andBranch`, `buildCondBcExpr`, `buildBcExprNode`, `desugarBlock`, `desugarStmt`, `structInfo`, `variantInfos`, `implTarget`, `implOwner`, `registerSig`, `pushFn`。
- **保持纯函数不变（15 个）**：
  `constExprKey`, `coreImplId`, `substSurfaceType`, `typeNameOf`, `seq`, `exprStmt`, `ownHostStmt`, `narrowPlace`, `narrowHosts`, `implBucket`, `serCore`, `pushBucket`, `expandedBoundsList`, `paramSrcTy`, `testBlockAsFn`。
- **3 个对外导出函数与全部调用方核对**：
  1. `export function buildBorrowCfg(...)`: 签名与返回语义完全不变；内部 `const bctx: BorrowCfgBuildCtx = { ... }`，返回对象附 `typeEnv: { typeAliases: bctx.typeAliases, declIdx: bctx.declIdx }`。所有现有调用方（`sema/check.ts`, `tests/sema/{type_tests,flow_summary_tests,m2_gate}.ts`, `tests/runtime/jrt_tests.ts`, `tests/lower/c99_abi_lower_tests.ts`）零改动。
  2. `export function toCoreType(t: TypeExpr | null, typeEnv?: BcTypeEnv): CoreType | null`: 调用 `coreType(t, typeEnv ?? EMPTY_TYPE_ENV, null)`。
     - `verify/ownership/context.ts`（原 `tyOf` `:1772`、`effTyOf` `:4915`）显式传 `ctx.in.model.typeEnv`；
     - `compiler/tests/sema/type_tests.ts:97` 显式传 `model.typeEnv`；
     - 无参调用退回只读空表，零全局依赖。
  3. `export function expandSurfaceTypeAlias(t: TypeExpr | null, typeAliases: ReadonlyMap<string, TypeAliasDecl> = EMPTY_TYPE_ALIASES, seenAliases: Set<string> = new Set()): TypeExpr | null`:
     - `verify/ownership/context.ts`（`resolveCoreExprTy`）与 `origin.ts` / `bind.ts`（原 `:1912`, `:3069` 传入 `classifyArenaGetRole`）统一传入闭包 `(ty) => expandSurfaceTypeAlias(ty, ctx.in.model.typeEnv?.typeAliases)`；
     - `compiler/tests/runtime/jrt_tests.ts`（6 处 1 参回调传递 `:2115,:2122,:2127,:2167,:2173,:2315`；更正第 0 步原述：同进程前序用例 `:2078` 曾调用 `buildBorrowCfg(dCore)`，故原来会隐式读到 `dCore` 的全局残留；改为只读空表默认参数后经实测与基线完全等价：`checkedFiles = 265`、`totalMatchedBorrowGets = 18`，BASE === CUR）。

---

## 6. `patch_census.py` 拆后分布模拟（基线 `b8815f45` 实测）

在 `docs/tests/patch_census.py` `DYNAMIC_DIRS` 新增 `"verify/ownership"` 后，按现行正则在 `b8815f45` 上逐行模拟各目标文件分布：

| 文件 | 预计行数 | S | T | R | W | K | G | 说明 |
| :--- | --: | --: | --: | --: | --: | --: | --: | :--- |
| `verify/ownership/context.ts` | ~1,162 | 0 | 1 | 3 | 0 | 0 | 0 | `T=1` 来自 `armOrg: new Map<BcExpr, ...>()` |
| `verify/ownership/origin.ts` | ~1,381 | 12 | 0 | 8 | 7 | 0 | 0 | `originOfCore`/`loanOf`/`guardSources` 等 |
| `verify/ownership/freeze.ts` | ~527 | 3 | 0 | 0 | 3 | 0 | 0 | — |
| `verify/ownership/move.ts` | ~704 | 8 | 0 | 0 | 0 | 0 | 0 | — |
| `verify/ownership/call.ts` | ~502 | 0 | 0 | 0 | 0 | 0 | 0 | — |
| `verify/ownership/bind.ts` | ~438 | 0 | 0 | 4 | 0 | 0 | 0 | — |
| `verify/ownership/flow.ts` | ~1,032 | 5 | 0 | 6 | 4 | 0 | 0 | — |
| `verify/ownership_checker.ts` | ~40 | 0 | 0 | 0 | 0 | 0 | 0 | 薄入口 |
| **合计（目标值，待实测）** | **~5,786** | **28** | **1** | **21** | **14** | **0** | **0** | **`S/T/R/W/G` 与原单文件 `28/1/21/14/0` 严格守恒；`K: 22 → 0`（由 §3.2 读写矩阵背书非数字游戏）** |

*(注：`F` 列受 `patch_census.py` 单行函数头正则匹配影响，拆出为顶层 `export function` 后 `F` 维持 `5` 或微调，届时按提交态实测如实记录。)*

---

## 7. 必做失败关闭防线清单（FC-1 ～ FC-10，SOP §4.2 第 4 项）

实施阶段 G4 时须逐号回填实测结果与 `文件:行号`，任何一条不通过立即停下修复：

1. **FC-1 零运行期转发壳与顶层符号全局唯一：** `verify/ownership_checker.ts` 与 `verify/ownership/*.ts` 中严禁出现任何运行期转发（`export { fn } from` / `export * from`；仅允许 `ownership_checker.ts` 保留 5 个既有纯 `export type` 公开契约），且 8 个文件的顶层函数/常量/类型名全局唯一（`DUPLICATES=0`）。
   - **检验**：`grep -rn -E 'export\s+(\*|\{)[^;]*from' compiler/src/verify/ownership_checker.ts compiler/src/verify/ownership/` 仅命中 `ownership_checker.ts` 的 `export type { ... }`；TS AST 顶层名唯一性脚本输出 `DUPLICATES=0`。
2. **FC-2 严格无环 DAG（0 值循环、0 类型循环）：** `verify/ownership/*.ts` 与 `verify/ownership_checker.ts` 之间不存在任何正向/反向环依赖，全仓 `compiler/src/` 值循环保持 2 处不增。
   - **检验**：TS AST 导入图脚本同时检查值导入与全部导入（含 `import type`），断言 `verify/ownership*` 强连通分量数 = 0，全仓值循环 = 2。
3. **FC-3 读写矩阵硬收窄与 `OwnershipCtx` 防杂物袋防线：** `erasing`、`contractAccum`、`resolveCoreExprTy`、`flow`、`stmtHookMarks` 5 项绝不出现在 `OwnershipCtx`；`OwnershipCtx` 顶层仅含 `in` / `fn` / `ledger` / `state` 4 组、叶字段总数 **≤ 28**；`ctx.fn` 8 项与 `loops`/`fences`/`frameScopeSeqs`/`closureBoundary`/`armOrg` 5 项仅在 `flow.ts` 写入；`ctx.state.callReserve` 仅在 `freeze.ts` 读写（其他模块一律经 `withCallReserve`）；`evalExpr` 仅作函数形参传递、绝不存进 `OwnershipCtx`。
   - **检验**：在提交态重跑 §3.1 同一 TS AST 读写矩阵脚本，逐字段对照 §3.2 核验零越界写入。
4. **FC-4 `FC-10` 循环不动点回滚覆盖守卫防静默失效：** 更新 `compiler/tests/sema/run_tests.ts:1246` `FC-10` 用例，扫描 `verify/ownership/context.ts`（`OwnershipFnCtx` / `OwnershipLedger` / `OwnershipState`）与 `verify/ownership/flow.ts`（`FlowState`）的全部可变字段，**并强制 `assert.ok(fields.size >= 25)`** 防止正则/路径漂移时扫空串静默假绿；同步核对 `loopRollbackPoint`（`flow.ts`）对 `diagnostics`、`unknownSites`、`skipMark`、`armOrg`、`seqCounter`、`stmtHooks`、`stmtHookMarks`、`frameScopeSeqs`、`closureBoundary.reported`、`dropLog`、`tmps` 全部 11 项成对回滚（原 `contractAccum` 已消除为局部集）。
   - **检验**：`node tests/sema/run_tests.ts` 通过 + 撤回变异第 4 刀（新增未归类字段 → `FC-10` 必红）。
5. **FC-5 零新增模块级可变状态 & `borrow_cfg/build.ts` 7 全局变量清零（`E37`）：** `verify/ownership/*.ts`、`verify/ownership_checker.ts` 与 `verify/borrow_cfg/build.ts` 合计模块级可变状态为 **0**（所有新建只读空表/常量表均显式标 `ReadonlyMap` / `ReadonlySet` / `Readonly` / `as const`）；`state_reset.ts` 移除 `resetBorrowCfgState` 及对应登记项。
   - **检验**：`node tools/state_guard.ts` 输出 `src 扫描 9 项（登记 9 项：复位 6、豁免 3），runtime 扫描 0 项，一致`。
6. **FC-6 `BcTypeEnv` 显式透传防别名/关联投影静默退化：** 核对 `verify/ownership/` 全部 `toCoreType` 与 `expandSurfaceTypeAlias` 调用点以及 `compiler/tests/sema/type_tests.ts:97`，确认均显式传入 `model.typeEnv` / `model.typeEnv?.typeAliases`，不滑入只读空默认表。
   - **检验**：`grep -rn -E '\b(toCoreType|expandSurfaceTypeAlias)\b' compiler/src/verify/ownership compiler/tests/sema/type_tests.ts` 逐处确认第 2 参数非空。
7. **FC-7 全量 AST 消费点与栈状态成对恢复零漏支：** 系统清点 `verify/borrow_cfg/ir.ts` 全部 **9 种 `BcStmt`**（`bind`/`assign`/`return`/`raise`/`break`/`continue`/`expr`/`block`/`fence`）与全部 **20 种 `BcExpr`**（`ident`/`self`/`literal`/`own`/`deref`/`unscopedOwn`/`call`/`field`/`index`/`unwrap`/`closure`/`seq`/`struct`/`alloc`/`stackalloc`/`branch`/`loop`/`coalesce`/`arrlit`/`opaque`）在 `flow.ts`、`origin.ts`、`move.ts`、`call.ts`、`bind.ts`、`freeze.ts` 中的每一处 `switch` 分支搬迁完整，零遗漏、零求值顺序改动；4 种控制流壳（`branch`/`loop`/`coalesce`/`closure`）的栈克隆/回滚/合并与 `withCallReserve`、`fences`、`frameScopeSeqs`、`closureBoundary` 成对保存恢复全部保持原样。
   - **检验**：对比 `switch (*.kind)` 数量守恒（`W = 14`）、`impact_scan` 四类全 0、`E16x` 5 遍全 0 差异。
8. **FC-8 零行为变化与性能无退化硬门槛：** 导出基准 `develop` 与当前提交副本：
   - `node tools/impact_scan.ts` 四类差异（新增拒绝、新增接受、其他诊断变化、异常变化）全 **`0`**；
   - `spec_corpus --cross-check`（`E16x`，进程内 5 遍：顺序/倒序/3 种子 + CLI 16 条抽检，因改动 `state_reset.ts` 命中敏感入口 `E16X_FULL_TRIGGERS`）差异 **`0`**；
   - `node tools/skip_gate.ts --census` 四类计数与基线一致；
   - `node tools/check_perf_guard.ts` 5/5 在阈值内，无对象浅拷贝热路径退化。
9. **FC-9 监控与 `E43` 导入方向守卫全覆盖新目录：** `patch_census.py` `DYNAMIC_DIRS` 已包含 `"verify/ownership"` 且 `S/T/R/W/G` 合计增量均为 `0`；`tools/lower_import_guard.ts` 与 `tests/runtime/jrt_tests.ts:1984` 覆盖 `verify/ownership/` 并通过全部自检。
10. **FC-10 并行零冲突硬边界：** `git diff --name-only develop...HEAD` 断言 **0 个文件**落在 `compiler/src/sema/`、`compiler/src/verify/decl_check/`、`compiler/src/backend/`、`compiler/runtime/`、`library/`、`runtime/`、`docs/ledger/`。

---

## 8. 探针维度、撤回变异与新种子 Fuzz 规划

1. **导出副本回归与零差异验证**：
   - 因本单修改 `compiler/src/state_reset.ts`（命中 `E16X_FULL_TRIGGERS`），实施期 G4 须在导出副本执行全量 `regress --full`（50/50 含 5 遍 `E16x`）+ `regress --catalog` + `impact_scan`（四类全 `0`）+ `docs_audit` + `preflight`（经 `node tools/orchestrator.ts verify` 主控入账）。
2. **撤回变异自证（`/tmp` 导出副本，4 刀）**：
   - **刀 1（`origin.ts`）**：临时短路 `checkRetView` 中局部视图逃逸 `E0207` 报错 → `E16` 精准变红；
   - **刀 2（`move.ts`）**：临时短路 `ownPlace` 中重复移交 `E0201` / 不可移交 `E0211` 报错 → `E16` 精准变红；
   - **刀 3（`borrow_cfg/build.ts`）**：临时重新引入一个未登记模块级 `let dummy = 0;` → `E37`（`state_guard.ts`）立刻变红；
   - **刀 4（`ownership/context.ts`）**：临时在 `OwnershipState` 新增一个未归入 `FC-10` 清单的可变字段 → `tests/sema/run_tests.ts` `FC-10` 用例立刻变红（验证迁移后的守卫真实有效）。
3. **新种子 `fuzz` 规划（编排批次专属号段）**：
   - 本批次 `docs/orchestrator/batches/B-20261210-ref-ownership/fuzz_seeds.json` 号段为 `[843416000, 843417000)`，当前 `allocations: []`；经核对全局 `docs/tests/fuzz_seeds.json` 亦无碰撞。
   - 实施阶段拟顺序分配 **`843416000`**（`phase: "IMPLEMENTING"`）追加至本批次 `fuzz_seeds.json`，实跑 `node tools/fuzz.ts --n 3000 --seed 843416000 --show 0`，预期健全性缺陷 `0 / 0`、审计缺陷 `0`（目标值，待实测）；**严禁修改全局 `docs/tests/fuzz_seeds.json`**。

---

## 9. 影响面预测（`impact-predict`）

本单为纯结构重构，严格要求零行为变化，全仓语料预期变化全为空：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`verify/borrow_cfg/ir.ts` 仅新增可选只读元数据字段 `BcModule.typeEnv?: BcTypeEnv`**：
   - **依据**：交接单“不做什么”要求“不修改 `verify/borrow_cfg/ir.ts` 或 `verify/borrow_cfg/types.ts` 的语义结构（仅在 `build.ts` 内部消除全局状态）”，同时严格禁止触碰 `compiler/src/sema/`（含 `sema/check.ts`）；而交接单第 2 条要求删除 `resetBorrowCfgState` 并使 `E37` 核验 `borrow_cfg/build.ts` 为 **0 模块级可变状态**（故不能在 `build.ts` 留 `WeakMap`）。`ownership_checker` 在 `buildBorrowCfg` 返回后调用 `toCoreType`（依赖 `typeAliases` + `declIdx`）与 `expandSurfaceTypeAlias`（依赖 `typeAliases`），原代码隐式读取 `build.ts` 残留全局变量。因此在 `BcModule` 挂只读元数据 `readonly typeEnv?: BcTypeEnv`（不改动 `BcStmt`/`BcExpr`/`BcFn`/`BcParam` 任何 IR 语义结构，不改 `sema/check.ts` 签名，且 `toCoreType`/`expandSurfaceTypeAlias` 保持无参默认只读空表兼容独立单测）是唯一零全局状态的显式传参路径。请确认此工程口径。
2. **`verify/ownership/` 采用 7 个子模块 + 1 个薄入口（`context` → `origin` → `freeze` → `move` → `call` → `bind` → `flow` → `ownership_checker.ts`）**：
   - **依据**：交接单推荐“6～7 个子模块 + 薄入口 `ownership_checker.ts`”。经 `b8815f45` TS AST 调用图与 Tarjan SCC 实测，`checkAssign` 调用 `call.ts` 的 `checkReceiver`/`checkArg`，而 `call.ts` 调用 `move.ts` 的 `ownPlace`/`consumeInit`；同时 `callApply` 与 `originOfCore`/`loanOf` 构成 8 方法互递归 SCC。将 `callApply`/`calleeKey` 归入 `origin.ts`、将 `borrowTy`/`checkBind`/`checkAssign` 拆为 Layer 6 `bind.ts`、并由 `flow.ts` 通过显式形参 `evalExpr: EvalExpr` 注入 `checkExpr`，可实现 **8 文件 0 值循环、0 类型循环** 的严格 DAG，且 `OwnershipCtx` 零业务回调字段。请确认此 7 子模块拓扑。
3. **同步更新 3 处紧耦合既有测试/守卫文件（不触碰并行禁止目录）**：
   - **依据**：① `compiler/tests/sema/run_tests.ts:1246`（`FC-10` 守卫硬编码正则切 `ownership_checker.ts` 的 `class Checker {`，拆类后将静默扫空串假绿 → 迁至扫描 `context.ts` + `flow.ts` 并加 `fields.size >= 25` 非空断言）；② `compiler/tools/lower_import_guard.ts:93,356` 与 `compiler/tests/runtime/jrt_tests.ts:1984`（扩展导入禁止守卫覆盖新目录 `verify/ownership/`）；③ `compiler/tests/sema/type_tests.ts:97`（`toCoreType(..., model.typeEnv)` 显式透传 `typeEnv`）。均不在禁止修改目录内，且与并行批 `B-20261210-std-found-2` 零冲突。请确认纳入本单。
4. **`docs/rules/compiler_architecture_guide.md` §3 `W0302` 核实**：
   - **依据**：交接单第 3 条括号提示可顺带补齐 §3 速查表 `W0302_NONCANONICAL_SHARED`，实测 `docs/rules/compiler_architecture_guide.md:206` 已包含 `W0302–W0308` 与 `非规范 shared 写法 W0302`。实施阶段无需重复补行，仅刷新 §1、§2.4、§3、§5 中 `verify/ownership/` 与 `borrow_cfg/build.ts` 描述。请确认。

---

## 需留意事项（告知）

1. **既有 `FC-10` 守卫存在静默失效风险**：`compiler/tests/sema/run_tests.ts:1246` 按字面切取 `ownership_checker.ts` 内的 `class Checker {`，拆分移除 `class Checker` 后若不随单更新会扫空串静默假绿；已规划随本单迁至扫描 `verify/ownership/context.ts` + `flow.ts` 并加非空断言与撤回变异锁。
2. **`borrow_cfg/build.ts` 导出函数隐式依赖全局残留**：`toCoreType` / `expandSurfaceTypeAlias` 原在 `buildBorrowCfg` 返回后隐式读取模块级 `typeAliases`/`declIdx`；已规划通过 `BcModule.typeEnv?: BcTypeEnv` 只读元数据显式透传（不改 `ir.ts` 语义结构与 `sema/check.ts`），并为独立单测保留只读空表默认参数。
3. **导入方向守卫同步覆盖新目录**：`compiler/tools/lower_import_guard.ts:93` 与 `compiler/tests/runtime/jrt_tests.ts:1984` 原仅列 `ownership_checker`，已规划随本单扩展覆盖 `verify/ownership/`。
4. **架构图纸 §3 `W0302` 已存在**：`docs/rules/compiler_architecture_guide.md:206` 已含 `W0302` 说明，实施阶段无需重复补行，仅同步 `verify/ownership/` 与 `borrow_cfg/build.ts` 说明。

---

## 流程摩擦

无。

---

## 10. 实施记录与提交态自检实测（G4，实现提交 `23cb7b69`）

### 10.1 交付文件与实测规模（`23cb7b69`）

| 文件 | 实测行数 | 角色说明 |
| :--- | --: | :--- |
| `compiler/src/verify/ownership/context.ts` | 1,245 | L1：`OwnershipCtx`（非 `flow` 模块只读 `fn: Readonly<OwnershipFnCtx>`）/ `OwnershipFlowCtx`、四分组 28 叶字段、诊断码表、`Binding` 帧栈、Drop 账本与基础查询 |
| `compiler/src/verify/ownership/origin.ts` | 1,434 | L2：`Origin`/`Loan` 溯源、`erasedOrigin`、`OriginWalk`（彻底消除 `erasing` / `contractAccum`）、`callApply`/`calleeKey`（与 `originOfCore`/`loanOf` 构成 8 方法互递归 SCC，按无环要求归入本层而非 `call.ts`，同步记入 `compiler_architecture_guide.md`）、`checkRetView`、`absorbDest`、Arena/Guard 溯源（预留 `FFI-2` Seam） |
| `compiler/src/verify/ownership/freeze.ts` | 575 | L3：视图冻结锁 `E0202`、独占切片锁、语句析构锁、预约冲突与唯一 `ctx.state.callReserve` 封装 `withCallReserve` |
| `compiler/src/verify/ownership/move.ts` | 738 | L4：`ownPlace`、`copyPlace`、`placeWriteError`、`consumeInit`、`checkReturn*`（预留 `P39-2` Seam） |
| `compiler/src/verify/ownership/call.ts` | 526 | L5：`checkArg`、`evalSiblings`、`zipArgs`、`checkReceiver`、`checkCall`、`checkCallModes`（`:509` `stack.pop()` 保持在 `withCallReserve` 回调内于恢复 `callReserve` 前执行）、`applyCallAbsorb` |
| `compiler/src/verify/ownership/bind.ts` | 453 | L6：`borrowTy`、`checkBind`、`checkAssign` |
| `compiler/src/verify/ownership/flow.ts` | 1,054 | L7：`runOwnership`、`checkFn`、`checkBranch`、`checkLoop`、`loopRollbackPoint`、`checkStmt`、`checkExpr`、私有 `FlowState`（`flow`/`stmtHookMarks`）、唯一写 `ctx.fn` |
| `compiler/src/verify/ownership_checker.ts` | 40 | L8：薄编排入口 `checkOwnership` + `OwnershipReport` + 5 个既有纯 `export type` 重导出（0 运行期转发壳） |
| `compiler/src/verify/borrow_cfg/build.ts` | 1,737 | 7 个模块级 `let` 全局变量收敛为显式 `BorrowCfgBuildCtx`，删除 `resetBorrowCfgState`，`buildBcExpr` 转内部，`toCoreType`/`expandSurfaceTypeAlias` 显式接 `BcTypeEnv`/`ReadonlyMap` 并默认只读空表 |
| `compiler/src/verify/borrow_cfg/ir.ts` | 283 | 仅增 `BcTypeEnv` 接口与 `BcModule.typeEnv?: BcTypeEnv` 可选只读元数据（+10/-1 行，0 IR 语义结构改动；交接单约束交汇裁断，经第 0 步核对补充 #1 放行） |
| `compiler/src/state_reset.ts` | 56 | 移除 `resetBorrowCfgState` 与 `verify/borrow_cfg/build.ts` 7 全局变量登记（16 → 9 项） |
| `compiler/tools/lower_import_guard.ts` | 934 | `BACKEND_JS_FORBIDDEN_VERIFY_RE` 扩展覆盖 `verify/ownership/` 并新增自检用例（40/40） |
| `compiler/tests/sema/run_tests.ts` | 1,286 | `FC-10` 守卫迁移扫描 `context.ts`（`OwnershipFnCtx`/`OwnershipLedger`/`OwnershipState`）+ `flow.ts`（`FlowState`），下限 `fields.size >= 27` 且校验 `unclassified=[]` & `stale=[]` |
| `compiler/tests/sema/type_tests.ts` | 632 | `:97` `toCoreType(..., model.typeEnv)` 显式透传 `typeEnv` |
| `compiler/tests/runtime/jrt_tests.ts` | 8,781 | `:1984` 独立性断言扩为 `!imp.includes("verify/ownership")` |
| `tools/tests/ref0_guards_test.ts` | 218 | `[2]` 段 `SemaDiagnostic` 守卫扩展覆盖 `verify/ownership/*.ts`（27/27 通过） |
| `docs/tests/patch_census.py` | 101 | `DYNAMIC_DIRS` 新增 `"verify/ownership"` |
| `docs/tests/2026-12-10_ref2_ownership_audit/audit.ts` | 269 | 可复现 FC-1 / FC-2 / FC-3 TS AST 审计脚本 |
| `docs/rules/compiler_architecture_guide.md` | 252 | 刷新 §1、§2.4、§3、§5 反映 7 层无环 DAG（含 `callApply` 归 `origin.ts` 理由）与 `borrow_cfg/build.ts` 零全局状态 |
| `docs/orchestrator/batches/B-20261210-ref-ownership/fuzz_seeds.json` | 16 | 追加登记本单新种子 `843416000`（`phase: "IMPLEMENTING"`） |

### 10.2 拆后提交态 TS AST 实测读写矩阵与 `evalExpr` 透传清单（`audit.ts` 实测）

运行 `node docs/tests/2026-12-10_ref2_ownership_audit/audit.ts`（全部 9 项硬断言 `PASS`，退出码 0）：

| 分组.字段 | 拆后实测 W/M 模块 | 拆后实测 R 模块 | 与 §3.2 设计对照 |
| :--- | :--- | :--- | :--- |
| `in.model` | — | bind, call, context, flow, freeze, move, origin | ✅ 只读输入 |
| `in.dropEffEnv` | — | freeze | ✅ 只读输入 |
| `in.env` | — | call, context, origin | ✅ 只读输入 |
| `fn.curFn` | flow | context, flow, move | ✅ `flow` 单写（类型级锁定） |
| `fn.curRet` | flow | flow, move, origin | ✅ `flow` 单写（类型级锁定） |
| `fn.curTypeParams` | flow | context, flow, origin | ✅ `flow` 单写（类型级锁定） |
| `fn.viewParams` | flow | context, origin | ✅ `flow` 单写（类型级锁定） |
| `fn.legalRet` | flow | flow, origin | ✅ `flow` 单写（类型级锁定） |
| `fn.inDrop` | flow | bind, context, move | ✅ `flow` 单写（类型级锁定） |
| `fn.selfType` | flow | move | ✅ `flow` 单写（类型级锁定） |
| `fn.movedOutLocalArenas` | flow | bind, call, flow, move | ✅ `flow` 单写（类型级锁定） |
| `ledger.diagnostics` | context, flow | bind, entry, flow | ✅ 输出账本 |
| `ledger.unknownSites` | bind, flow | entry, flow | ✅ 输出账本 |
| `ledger.impls` | flow | entry, origin | ✅ 输出账本 |
| `ledger.dropLog` | context, flow | flow | ✅ 输出账本 |
| `ledger.tmps` | context, flow | context, flow | ✅ 输出账本 |
| `ledger.dropFacts` | flow | entry | ✅ `flow` 单写 |
| `ledger.gcViewReported` | context | context | ✅ `context` 单模块封装 |
| `state.stack` | call, flow（另 `bind.checkBind` 经局部 `frame.push` 向栈顶追加绑定） | bind, context, flow, freeze, origin | ✅ 帧结构写面收窄至 3 模块 |
| `state.loops` | flow | context, flow | ✅ `flow` 单写 |
| `state.curImpl` | flow, origin | flow, origin | ✅ 2 模块 |
| `state.armOrg` | flow | flow, origin | ✅ `flow` 单写 |
| `state.seqCounter` | bind, flow | flow | ✅ 2 模块 |
| `state.stmtHooks` | flow, freeze | flow, freeze | ✅ 2 模块 |
| `state.frameScopeSeqs` | flow | flow, origin | ✅ `flow` 单写 |
| `state.closureBoundary` | flow | context, flow, origin | ✅ `flow` 单写 |
| `state.fences` | flow | origin | ✅ `flow` 单写 |
| `state.callReserve` | freeze | freeze | ✅ `freeze` 单模块封装（`withCallReserve`） |
| `flowState.flow` | flow | flow | ✅ `flow` 私有（不在 `OwnershipCtx`） |
| `flowState.stmtHookMarks` | flow | flow | ✅ `flow` 私有（不在 `OwnershipCtx`） |

**实测 `evalExpr` 显式形参透传函数全集（17 个，零存入 `OwnershipCtx`）**：
- `move.ts`（9）：`checkReturn`, `checkReturnArmTail`, `checkReturnConsume`, `consumeInit`（间接）, `consumeInitBody`, `copyPlace`, `copyTempSliceIndex`, `evalProducedValue`, `ownPlace`；
- `call.ts`（6）：`checkArg`, `checkCall`（间接）, `checkCallModes`, `checkReceiver`（间接）, `evalSiblings`（间接）, `zipArgs`；
- `bind.ts`（2）：`checkAssign`, `checkBind`。

### 10.3 提交态全量门禁与专检实测（`23cb7b69`）

| 门禁 / 专检 | 实测结果 |
| :--- | :--- |
| **`node tools/orchestrator.ts verify`** | ✅ **通过**（提交 `23cb7b69`，耗时 311.0s，已由主控入账）：`preflight` 通过、`impact_scan` 四类差异全 **`0`**、`regress` **`50 / 50`**、`regress --catalog` 一致、`patch_census` 相对基线 `S=98 F=41(+3) T=5(-1) R=214(-1) W=161 K=31(-22) G=13` |
| **`E16x` 5 遍交叉校验（`spec_corpus.ts --cross-check`）** | ✅ **3,222 条 × 5 遍（顺序 / 倒序 / 3 固定种子）+ CLI 壳抽检 16 条，差异 0**（50.7s） |
| **`E37` 全局状态守卫（`state_guard.ts`）** | ✅ `src` 扫描 **9 项**（登记 9 项：复位 **6**、豁免 **3**；原 16 → 9，净减 `borrow_cfg/build.ts` 全部 7 个全局变量），`runtime` 0 项，自检 27/27 通过 |
| **`E43` 导入方向守卫（`lower_import_guard.ts`）** | ✅ 扫描 44 文件 **0 违规**（白名单 2/2），规则自检 **40 / 40** 通过 |
| **`E38` 检查耗时守卫（`check_perf_guard.ts`）** | ✅ 5/5 通过：`opt16` 0.57s、`add500` 0.71s、`meth400` 0.73s、`lit_u8_ovf450` 0.72s、`err_field300` 0.72s（与基线持平略优） |
| **`skip_gate.ts --census`（BASE vs CUR 导出副本）** | ✅ 完全一致：`reported 180/14`、`gated 37/0`、`external 132/79`、`capability 126/0` |
| **`jrt_tests.ts` Arena R3 一致性（BASE vs CUR 导出副本）** | ✅ 完全一致：BASE `checkedFiles=265, totalMatchedBorrowGets=18` === CUR `checkedFiles=265, totalMatchedBorrowGets=18` |
| **`tools/tests/ref0_guards_test.ts`** | ✅ **27 passed, 0 failed**（含扩展后的 `verify/ownership/*.ts` `SemaDiagnostic` 校验） |
| **`audit.ts`（FC-1 / FC-2 / FC-3）** | ✅ **9 / 9 全部通过**（0 运行期转发壳、`DUPLICATES=0`、0 值循环、0 类型循环、全仓值循环维持 2 处、28 叶字段、`ctx.fn` 单写、`callReserve` 单模块） |
| **新种子 `fuzz`（批次表种子 `843416000`）** | ✅ `node tools/fuzz.ts --n 3000 --seed 843416000 --show 0`：2,058 变异体（跳过 942），参考执行 389,295 步，接受 307 / 拒绝 1,751，**健全性缺陷 `0`（内存）/ `0`（类型）**、**审计缺陷 `0`**、不可达变多 `0` |
| **`docs_audit.ts`** | ✅ 失效链接 0 个 |

*注：`patch_census` 合计 `T: 6 → 5 (-1)` 系 `armOrg` 类型标注迁至 `OwnershipState` 接口而构造点变为 `new Map()`（不再触发字面 `new Map<BcExpr` 正则）；`R: 215 → 214 (-1)` 系注释清理 1 处旧轮次号；`F: 38 → 41 (+3)` 系原类多行方法变为顶层 `export function` 被 `FUNC` 正则精确分桶（与 `decl_check` 拆分先例一致）；`S/W/G` 全为 `+0`，`K` 净减 `22` 且由 §10.2 读写矩阵背书非数字游戏。*

### 10.4 撤回变异自证（`/tmp` 导出副本，4 刀全红）

| 刀号 | 变异位置与手法 | 门禁实测响应 | 结论 |
| :---: | :--- | :--- | :---: |
| **M1** | `verify/ownership/origin.ts` `checkRetView` 屏蔽 `err(ctx, E0207, ...)` | `spec_corpus --only E0207`：`93 / 125`（32 条 `E0207` 失败），`EXIT=1` | ✅ 精准变红 |
| **M2** | `verify/ownership/move.ts` `ownPlace` 屏蔽 `err(ctx, E0201, ...)` | `spec_corpus --only E0201`：`77 / 94`（17 条 `E0201` 失败），`EXIT=1` | ✅ 精准变红 |
| **M3** | `verify/borrow_cfg/build.ts` 文件尾新增未登记模块级 `let __mut_leak = 0;` | `state_guard.ts`（`E37`）：`❌ 未登记的模块级状态：verify/borrow_cfg/build.ts#__mut_leak`，`src 扫描 10 vs 登记 9`，`EXIT=1` | ✅ 精准变红 |
| **M4** | `verify/ownership/context.ts` `OwnershipState` 新增未归类字段 `mutProbeUnclassified: number;` | `tests/sema/run_tests.ts` `FC-10`：`ERR_ASSERTION actual: ['mutProbeUnclassified'], expected: []`，`EXIT=1` | ✅ 精准变红 |

### 10.5 必做防线清单（FC-1 ～ FC-10）逐号回填

| 防线 | 核验位置与实测结论 | 状态 |
| :---: | :--- | :---: |
| **FC-1** | `audit.ts` 实测 `verify/ownership*` 0 运行期转发壳、`DUPLICATES=0`；`ownership_checker.ts:17` 仅保留 5 个既有纯 `export type` | ✅ |
| **FC-2** | `audit.ts` 实测 `verify/ownership*` 0 值循环、0 类型循环、`upward=0`；全仓值循环维持 2 处 | ✅ |
| **FC-3** | `audit.ts` 实测 `OwnershipCtx` 28 叶字段（`erasing`/`contractAccum`/`resolveCoreExprTy`/`flow`/`stmtHookMarks` 均消除或私有）、`ctx.fn` 8 字段仅 `flow.ts` 单写（类型级 `Readonly<OwnershipFnCtx>` 锁死）、`callReserve` 仅 `freeze.ts:17-24` 读写、`evalExpr` 17 处仅作形参透传 | ✅ |
| **FC-4** | `compiler/tests/sema/run_tests.ts:1246-1285` 扫描 27 字段（`>= 27`、`unclassified=[]`、`stale=[]`），M4 撤回变异精准变红；`flow.ts:401-435` `loopRollbackPoint` 成对回滚 10 字段 + `skipRollback` | ✅ |
| **FC-5** | `state_guard.ts` 实测 `src` 9/9（复位 6、豁免 3），`borrow_cfg/build.ts` 与 `verify/ownership*` 均 0 模块级可变状态；M3 撤回变异精准变红 | ✅ |
| **FC-6** | `context.ts`（`tyOf`/`effTyOf`/`resolveCoreExprTy`/`expandAliasOf`）与 `tests/sema/type_tests.ts:97` 全部显式传入 `model.typeEnv` / `typeAliases`；`jrt_tests.ts` Arena R3 一致性 `265 / 18` 与基线一致 | ✅ |
| **FC-7** | 9 种 `BcStmt` 与 20 种 `BcExpr` 全量搬迁，`switch (*.kind)` `W = 14` 守恒；9 处 `withCallReserve` 与 `call.ts:509` `pushedTempRecvLock` 弹栈顺序原样保持 | ✅ |
| **FC-8** | `impact_scan` 四类全 `0`、`E16x` 5 遍 0 差异、`skip_gate --census` 完全一致、`E38` 5/5 在阈值内 | ✅ |
| **FC-9** | `patch_census.py:32` 已加 `"verify/ownership"`；`lower_import_guard.ts:93,356,652`（40/40）、`jrt_tests.ts:1984`、`tools/tests/ref0_guards_test.ts:136-162`（27/27）同步覆盖 | ✅ |
| **FC-10** | `git diff --name-only develop...23cb7b69` 实测 **0 个文件**命中 `compiler/src/sema/`、`verify/decl_check/`、`backend/`、`compiler/runtime/`、`library/`、`runtime/`、`docs/ledger/` | ✅ |

### 10.6 修法性质、台账与交接

- **修法性质汇总**：纯结构重构 **根本解决 2 项**（`verify/ownership/` 7 层无环 DAG 拆解与读写矩阵收窄 + `verify/borrow_cfg/build.ts` 7 全局变量收敛为 `BorrowCfgBuildCtx`）；补丁 0 项；临时措施 0 项（无新登记、无待退役）。
- **台账与提案**：无需更新台账（本单为纯结构重构，交接单未点名任何 `D/T/G` 台账编号，且 `docs/ledger/` 属并行禁区）；无落地提案。
- **没做 / 交接**：交接单全部 7 项完成标准与第 0 步核对补充全部 10 条均已落实，无遗留项；提交态自检全部通过，交 `claude-acceptance` 独立验收。

