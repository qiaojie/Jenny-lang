# Ref-3 独立验收报告：`backend/c99/emit_expr.ts` 拆 4 模块 + `emit_common` / `C99EmitOps` 打破 C99 三角值循环

- **任务：** `T-20261210-ref-3-c99-emit-expr-split`（批次 `B-20261210-ref-c99-lower`）
- **交接单：** [`docs/handoff/T-20261210-ref-3-c99-emit-expr-split.md`](../handoff/T-20261210-ref-3-c99-emit-expr-split.md) · **任务日志：** [`docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md`](../log/tasks/T-20261210-ref-3-c99-emit-expr-split.md)
- **验收线：** claude-acceptance · **日期：** 2026-12-10
- **验收对象：** `506b72a2`（实现提交 `3b0c6fe2`，第 0 步设计卡 `c98625d6`；相对 merge-base `805c14ea` 改动 17 个文件）；验收 worktree 起点 `adb61a69`（只多一笔主控登记 fuzz 种子的文档提交）
- **基线对照副本：** `/tmp/jenny_orch_export_BlSQ8V`（merge-base，只读）
- **留出探针：** [`2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/`](./2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/README.md)

## 结论

**已验收。** 纯结构重构，没有发现任何行为变化，也没有本单引入的健全性缺陷（`metrics.soundness_defects = 0`）。依据：

1. 基线 3 个文件的 145 个顶层声明全部保留，拆后逐个比对，只有“加 / 去 `export`”和“直接调用改成走 `ctx.emitOps` 回调”两种差异；
2. 全仓 7,945 个 `.jn` 文件 × 5 种生成配置（共 39,725 次生成）与基线比较，生成的 C 代码或报错（错误码 + 消息）全部一致；
3. 7 组留出探针在基线和待验上的 check / jrt / C99 结果逐字节一致；
4. 5 刀撤回变异都能让门禁或审计脚本变红。

另有两条门禁覆盖面提醒（不阻塞本单）和一处日志行数笔误，见“需留意事项”。

---

## 1. 主控实测事实（导出副本，直接采用，未重跑）

| 门禁 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ **50 / 50**（复用 PREFLIGHT 在 `3b0c6fe2` 上的实测，之后的改动都不在回归输入范围；`E16x --full --fast` 本次实跑：3238 条 × 2 遍 + CLI 抽检 16 条，差异 0，41.2 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` 合计 | `S=98  F=41  T=5  R=214  W=161  K=32  G=13`（与实施日志所报一致，7 项全 `+0`） |
| `impact_scan` | 可比文件 9011 个；**预测清单之外的变化 0 处**（预测三类全空） |
| 新种子 `fuzz` | 种子 `246930001`：退出码 0，健全性缺陷 **0（内存）/ 0（类型）**，GC 审计缺陷 0，R5b 不可达变多 0 |
| `fuzz --gc-fault` | 未跑（没有触及 GC / 故障敏感路径） |
| `formal_check` X1–X6 | 未跑（没有触及 `formal/` 触发路径） |
| 关键分项 | `E19` tsc 0 错误；`E23` / `E24` 健全性缺陷 0/0；`E37` src 9 项（复位 6、豁免 3）；`E43` 48 个文件 0 违规、自检 40/40；`E49` 16/16；`E50` clang `runtimeDiffPassed=76`、`compileOnlyDriverLimitPassed=4`、`failed=0`，GCC 常驻档通过 |

事实块没有标出任何异常项或硬红线。

## 2. 验收线独立核查

### 2.1 逐函数比对（`scripts/fn_compare.ts`）

用 TS AST 取基线 `emit_expr.ts`、`emit_stmt.ts`、`emit_domains.ts` 的全部顶层声明，和拆后 7 个发射文件（`emit_common` / `emit_domains` / `emit_coerce` / `emit_call` / `emit_agg` / `emit_expr` / `emit_stmt`）里的同名声明逐个比较：

| 项 | 实测 |
| :--- | --: |
| 基线声明数 / 拆后声明数 | 145 / 146 |
| 拆后重名 | 0 |
| 逐字节相同 | 104 |
| 只差 `export` 修饰或 `ctx.emitOps.<名>(` ↔ `<名>(`（不压缩空白） | 41 |
| 只有空白差异 | 0 |
| 其他差异 | **0** |
| 遗漏 | 0 |
| 新增 | 1（`createC99EmitOps`，6 个字段逐一绑定同名函数，核对无误） |

结论：搬家过程中**没有改动任何函数体**。第 0 步核对补充里要求的签名纠正也已落实：`C99EmitOps.emitExpr` 7 个参数、`emitExprWithArenaParent` 5 个参数并返回 `{ val, arenaRole, arenaInPlace }`，`context.ts` 只用 `import type` 从 `core/arena_access.ts` 引入类型。

### 2.2 导入解析核对（`scripts/import_resolve.ts`）

拆后每个导入名解析到的定义模块与基线比较：443 个一致；6 处差异都是 `EmittedVal`——基线经 `emit_expr.ts:165` 的 `export type { EmittedVal }` 转发壳拿到，现在直接从 `context.ts` 导入，是同一个类型（第 0 步确认项 3 已同意删这个转发壳）；新增 1 处是 `emit_stmt.ts` 导入 `C99EmitOps` 类型。不存在搬家后同名符号改从别的模块导入的情况。

`C99CodegenCtx` 的其他构造点：`index.ts:66` `dumpLowerSummary` 只调 `renderLowerDump`（`context.ts` 内部，L1，不碰回调）；`tests/c99/p1a_lower_tests.ts`、`p0_safety_tests.ts` 只调 `lowerLayout` / `ensureOrdFn` / `ensureEqFn`（L1 / L2，不碰回调）。不传回调表也不会走到 `EMIT_OPS_UNBOUND`。

### 2.3 全仓 C99 生成对拍（`scripts/emit_hash.ts`）

用基线编译器和待验编译器各自对仓库里全部 **7,945** 个 `.jn` 文件（`compiler/tests/spec_corpus` 3,677 个、`docs/tests` 全部探针、`benchmarks/seed_10`、`library/` 等，不含 `perf_probes/`）各跑 5 种配置，共 **39,725** 次生成：

- 第一遍 38,971 行一致，754 行不同。查明原因是生成的 C 代码里 `#line` 和模块键带着标准库的绝对路径（基线副本在 `/tmp/...`，待验在 worktree）。
- 哈希前把 `<编译器仓库根>/library/` 换成 `<LIB>/` 后重跑这 244 个文件：非 `library/` 的 1,170 行全部一致。
- `library/` 下的 74 个文件对两个编译器的路径归属不同（一边算 std，一边不算），改用各自仓库里的 `library/` 副本（两份 `diff -rq` 相同）作为输入重跑 370 行，全部一致。

最终结果：**39,725 / 39,725 一致**。其中生成成功 12,629 次（产物哈希相同），生成期报错 2,843 次（错误码与消息哈希都相同），检查不通过 24,253 次。这个覆盖面大于实施方报告的 22 组 `B01`～`B10` / `synth_all4` 加 3 组 CLI 目录比对，结论相同。

另在待验树上实跑了 `compiler/tests/c99/` 下 7 个独立套件（不在 `regress` 里）：`core_tests` 13/13、`domains_modules_tests` 21/21、`p0_safety_tests` 9/9、`p1a_lower_tests` 63/63、`p1b_codegen_tests` 47/47、`std_found_2a_tests` 17/17、`std_found_2b_tests` 6/6，全部通过。

### 2.4 结构审计复跑

`node docs/tests/2026-12-10_ref3_c99_audit/audit.ts` 在验收 worktree 实跑 **14 / 14 通过**：7 个发射文件 0 个 `export ... from`、146 个声明 0 重名；全仓值循环 SCC 恰为 1（`verify/decl_check/{call_sig,synth}.ts`）；`backend/c99/` 的值导入图和全导入图都是 0 SCC，16 个文件 `upward = 0`；`C99EmitOps` 恰 6 个只读回调；`emitExprRaw` 29 种 `Expr`、`applyCoercions` 8 种 `Coercion`、`emitStmt` 17 种 `Stmt` 分支完整。`wc -l` 实测：`emit_coerce.ts` 566、`emit_call.ts` 1,500、`emit_agg.ts` 1,113、`emit_expr.ts` 1,483、`emit_common.ts` 757，都不超过 1,600 行。`backend/c99/` 里剩下的 `export ... from` 只有基线就有的 `context.ts:200` `cConstPtr`（D436 契约）和 `index.ts` 的对外导出。

`docs/rules/compiler_architecture_guide.md` §2.7 表里的行号锚点（`emitBlock :171`、`emitStmt :240`、`emitAllMonoFnDefs :1731`、`emitEntryPoint :2080`、`emitExpr :197`、`emitCheckedBinaryOp :804`、`emitFieldExpr :128`、`emitIndexExpr :547`、`emitConstructExpr :766`、`emitUserOperatorCall :218`、`emitClosureExpr :290`、`emitCallExpr :619`、`emitResultConvertExpr :53`、`coerceValToExpected :116`、`applyCoercions :219`、`C99EmitOps :502`）逐个抽查都对；全仓 `TEMP(T` 实测 0 处，与 §5 坑 9 新写法一致。

并行禁区（`tools/`、`.agents/`、`library/`、`runtime/c99/`、`backend/lower/`、`backend/js/`、`verify/`、`sema/`、`docs/ledger/`）实测 0 个文件被改动。

## 3. 撤回变异（`/tmp/ref3_mut` 副本，每刀只动一处，测完恢复并确认副本 `E50` 回到 76/4/0）

| 刀 | 变异 | 实测 | 结论 |
| :---: | :--- | :--- | :---: |
| **V1** | `emit_common.ts` 加回 `import { emitExpr } from "./emit_expr.ts"`，把唯一一处 `ctx.emitOps.emitExpr(` 改回直接调用（重新造出 L5 → L10 的反向值循环） | `audit.ts`：FC-2a / 2b / 2c / 2d 全部 FAIL（检出 6 文件 SCC，`upward=emit_common.ts(L5) -> emit_expr.ts(L10)`），退出码 1；生成产物抽样（400 个文件 × 5 配置 = 2000 行，458 行生成成功）与未变异时**完全相同** | ✅ 变红（只有审计脚本能抓到，见需留意 1） |
| **V2** | `createC99EmitOps` 把 `emitExpr` 绑定成只转发前 3 个参数的包装（丢掉 `allowReemitExternal` / `discardResult` / `arenaChainForceTemp` / `suppressToDyn`），模拟回调签名退化 | `E50`：clang `failed=6`（`B06`～`B09` 等报 `GC_EXPR_DUPLICATE_EMIT`），GCC 常驻档失败；抽样 2000 行里 32 行产物变化 | ✅ 变红 |
| **V3** | `emit_call.ts:416` 去掉 `ctx.emitOps.emitClosureBodyDef(ctx, record)`（闭包体不再发射） | `E50`：clang `failed=2`（链接失败），GCC 常驻档失败 | ✅ 变红 |
| **V4** | `index.ts` `generateC99Program` 不再注入 `createC99EmitOps()` | `E50`：clang `runtimeDiffPassed=10`、`failed=70`，逐项报 `EMIT_OPS_UNBOUND` 失败关闭 | ✅ 失败关闭 |
| **V5** | `emit_coerce.ts` `applyCoercions` 的 `NullLift` 分支撤去 `consumeValOwnership`（直接用原值装箱） | `E50`：多项 FAIL（`G2:std.math.int`、`G2:std.mem`、`G3:A13-R_8_scenarios` 报 `C_COMPILE_FAILED`，`G4` GC 黄金流 `01` / `04` 退出码与 jrt 不符）；抽样 2000 行里 22 行产物变化 | ✅ 变红 |

V2～V5 都在 `regress` 的 `E50` 门禁内变红。V1 说明“`backend/c99/` 0 值循环”这条结构不变量现在只有本单入库的 `docs/tests/.../audit.ts` 守着，`regress` 50 项都抓不到（不影响行为，所以 `E50` 和产物对拍都不变）。实施方报告的 6 刀（M1～M4）里 M1 / M2a / M2b 用的是不在 `regress` 里的 `tests/c99/core_tests.ts`，验收线补的 V2 / V3 / V5 证明 `E50` 本身也能抓到同类破坏。

## 4. 五维留出探针

本单是 C99 代码生成的纯结构重构，按 SOP §3 “C99 代码生成”一行，五维照常构造，每个探针用 `jenny run --backend=c99` 与 jrt 对拍，并与基线逐字节比较（`scripts/run_probes.sh`）。

| 编号 | 维度 | 覆盖 | check | jrt | C99 | 基线 vs 待验 |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| H01 | 1 本作用域 | 4 个拆出模块的主要路径 | 零诊断 | pass（`assert(acc == 1803)`） | `1803`，退出码 0 | check / jrt / C99 全一致 |
| H02 | 2 成员导入 + 5 配对 | `import pk.m1.{..}`，`m1` 为 `.jni` / `.jn` 配对 | 零诊断 | pass（1691） | `1691` | 全一致 |
| H03 | 3 模块限定 | `m1.Rect {..}`、`m1.Num.make`、`m1.Op.Lit`、`dyn m1.Shape`、`m1.ParseError` | 零诊断 | pass（1691） | `1691` | 全一致 |
| H04 | 4 同名异源 | 本模块 `Num` / `Rect` / `eval` / `maybe` 与 `m1` 同名 | 零诊断 | pass（259） | `259` | 全一致 |
| H04b | 4 成对遮蔽版 | 与 H04 只差闭包形参名 `maybe` | 只多 `E0316` | 拒绝执行 | 拒绝执行 | 全一致 |
| H05 | 对抗 | `invariant`、表达式分支里 `continue` / `break` / `return`、`catch` 早退、闭包套闭包、方法 / 下标 / 字段链 | 零诊断 | pass（10042） | `10042` | 全一致 |
| H06 | 反例 | `invariant` 被打破 | 零诊断 | `CONTRACT_VIOLATION` | `CONTRACT_VIOLATION`，退出码 1 | 全一致 |

另外这 7 个入口 × 5 种配置共 35 次生成的产物哈希与基线全部一致（30 次生成成功，5 次是 H04b 检查不通过）。

## 5. 五项强制核查

1. **实测核对**：实施日志里的行数（566 / 1,500 / 1,113 / 1,483 / 757 / 1,665 / 2,963 / 174 / 18,244）、`audit.ts` 14/14、`E43` 48 个文件、`E49` 16/16、`patch_census` 合计、`impact_scan` 0、`regress` 50/50，都与验收线实跑或主控事实块一致。**一处笔误**：日志 §9.1 把 `docs/tests/2026-12-10_ref3_c99_audit/audit.ts` 写成 288 行，`3b0c6fe2` 实测是 347 行（不影响任何门禁）。实施方自己的 fuzz 种子 `246930000` 按提示词未重跑；主控在新种子 `246930001` 上实跑 0/0。
2. **修法性质**：**根本解决（纯结构）**。`emit_expr.ts` 按职责拆成 4 个文件，加上 `emit_common.ts` 共用底层，函数体一个字没改；三角值循环用“共用辅助下沉到 `emit_common.ts`”加“`context.ts` 里只读的 6 项回调表 `C99EmitOps`”打破。回调表在 `generateC99Program` 里一次性注入，存成 `private readonly`，只放不可变函数引用，不是平行状态表；没注入就抛 `EMIT_OPS_UNBOUND` 失败关闭（V4 实测）。没有新增 `TEMP`，没有按语法形状特判。
3. **台账只追加**：本单没有改动 `docs/ledger/`（并行禁区），交接单也没有点名要关闭或推进的台账条目，所以验收线不做台账收尾。
4. **健全性底线**：`E23` / `E24` / 新种子 fuzz 健全性缺陷都是 0；留出探针和全仓对拍都没有发现差异。本单引入的健全性缺陷 0 个，范围外新发现缺陷 0 个。
5. **运行期夹具前置校验**：本单没有新增 jrt / 差分 / 矩阵运行期夹具，不适用。验收线探针都先跑 `jenny check`（H04b 是刻意的反例）。

## 6. 收尾项

- **台账：** 无（交接单未点名台账条目）。
- **提案：** 无（交接单写明“落地的提案：无”）。
- **待办总表：** `docs/plan/todo.md` 里只有批 C 整批（`Ref-3` + `Ref-4b`）一行 `- [ ]`，没有只对应本单的待办行；`Ref-4b` 还没做，所以不勾选，留到批次收官。

## 需留意事项（告知）

1. **门禁覆盖面提醒——“C99 后端 0 值循环”只有审计脚本守着**：撤回变异 V1 实测，在 `emit_common.ts` 加回到 `emit_expr.ts` 的反向值导入后，生成产物完全不变，`regress` 50 项都抓不到，只有本单入库的 `docs/tests/2026-12-10_ref3_c99_audit/audit.ts`（不在 `regress` 里）会变红。建议在后续可以改 `tools/` / `compiler/tools/` 的单里，把 `audit.ts` FC-2 的“目录级 0 SCC + 层序”检查并入常驻门禁（比如扩展 `E43` `lower_import_guard`）。本批并行禁区不让碰 `tools/`，本单不改。
2. **门禁覆盖面提醒——`compiler/tests/c99/` 7 个套件不在 `regress` 里**（基线就是这样）：`core_tests` 等 176 个用例在本单提交态实跑全部通过，但 `regress` 不跑它们。实施方的撤回变异 M1 / M2a / M2b 是靠这些套件变红的；验收线另做的 V2 / V3 / V5 证明 `E50` 也能抓到同类破坏，所以不影响本单结论。
3. **日志数字笔误**：任务日志 §9.1 写 `audit.ts` 288 行，实测 347 行。只是文档数字，不影响门禁，验收线不改实施方日志，在这里记录。
4. **全仓 C99 对拍要注意路径**：生成的 C 代码 `#line` 带标准库绝对路径，跨仓库比较前要先换掉路径；`library/` 下的入口要用各自仓库的副本。方法见探针 `README.md`，后续 `Ref-4b` 等纯结构单可以直接复用 `scripts/emit_hash.ts`。

## 流程摩擦

无。
