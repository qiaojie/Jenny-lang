# Ref-2 独立验收报告：`verify/ownership/` 7 层无环 DAG 拆层 + `borrow_cfg/build.ts` 去 7 全局变量

- **任务：** `T-20261210-ref-2-ownership-dag-and-cfg`（批次 `B-20261210-ref-ownership`）
- **交接单：** [`docs/handoff/T-20261210-ref-2-ownership-dag-and-cfg.md`](../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md) · **任务日志：** [`docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md`](../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md)
- **验收线：** claude-acceptance · **日期：** 2026-12-10
- **验收对象：** `e9dc4a4f`（实现提交 `23cb7b69`，第 0 步设计卡 `4d8245a6`；相对 merge-base `52203896` 改动 25 个文件）；验收 worktree 起点 `79e77884`（仅多一笔主控登记 fuzz 种子的文档提交）
- **基线对照副本：** `/tmp/jenny_orch_export_jix10c`（merge-base，只读）
- **留出探针：** [`2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/`](./2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/README.md)

## 结论

**已验收。** 纯结构重构，经逐函数归一化比对、透传可达性检查、5 组留出探针与基线逐字节对拍、8 刀撤回变异（另在基线副本做 4 刀等价变异对照），未发现任何行为变化或本单引入的健全性缺陷。`metrics.soundness_defects = 0`。另有门禁覆盖面提醒（基线既有、非本单引入）见“需留意事项”。

---

## 1. 主控实测事实（导出副本，直接采用，未重跑）

| 门禁 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ **50 / 50**（复用 PREFLIGHT 在 `23cb7b69` 上的实测，之后改动都不在回归输入范围；`E16x --full` 本次实跑：3222 条 × 5 遍 + CLI 抽检 16 条，差异 0，50.3s） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` 合计 | `S=98  F=41（+3）  T=5（-1）  R=214（-1）  W=161  K=31（-22）  G=13` |
| `impact_scan` | 可比文件 8935 个；**预测清单之外的变化 0 处**（预测：三类全空） |
| 新种子 `fuzz` | 种子 `843416001`：退出码 0，健全性缺陷 **0（内存）/ 0（类型）**，GC 审计缺陷 0，R5b 不可达变多 0 |
| `fuzz --gc-fault` | 未跑（未触及 GC / 故障敏感路径） |
| `formal_check` X1–X6 | 未跑（未触及 `formal/` 触发路径） |
| 关键分项 | `E9` FC-10 新守卫通过；`E16` 3200/3200；`E23` / `E24` 健全性缺陷 0/0；`E37` src 9 项（复位 6、豁免 3）；`E43` 44 文件 0 违规、自检 40/40；`E38` 5/5 |

事实块没有标出任何异常项或硬红线。

## 2. 验收线独立核查

### 2.1 改动审阅：逐函数归一化比对（`scripts/norm.py`）

把基线 `class Checker` 的 178 个方法与拆后 `verify/ownership/*.ts` 的顶层函数按规则归一（`ctx.state/fn/ledger/in.` → `this.`，`fs.` → `this.`，`f(ctx[, fs], …)` → `this.f(…)`，`evalExpr(` → `this.checkExpr(`，去掉 `readonly` 与空白差），逐函数比较：

- **141 个方法归一后逐字等价**；`constructor` / `run` 由 `createOwnershipCtx` / `runOwnership` 承接（字段初值、`externalImpls` 拷贝、`env` 三个回调逐项核对一致）；基线类外的 `deferredIn` / `isWhole` / `dedupGuardSrc` / `unionGuardSrc` / `guardSrcKey` / `builtinContainerHost` 搬到 `context.ts` 后逐字一致。
- **37 个方法有差异，逐个人工核对，全部属于以下等价改写**：
  1. 形参标注加 `readonly`、多行签名的空白差（`frozenHit`、`exclusiveHit`、`phiMoved`、`checkStmts` 等）；
  2. `get arenaEmit` 访问器改为 `arenaEmit(ctx)` 函数调用（`absorbDest`、`checkRetView`、`checkReturn*`、`checkBind` 等 10 余处）；
  3. `this.resolveCoreExprTy` 字段闭包改为 `(x) => resolveCoreExprTy(ctx, x)`，`expandSurfaceTypeAlias` 直传改为 `expandAliasOf(ctx)`；
  4. `toCoreType(t)` 改为 `toCoreType(t, ctx.in.model.typeEnv)`（`tyOf`、`effTyOf`）；
  5. `fieldType` 内部调用的同名导入改别名 `coreFieldType`；`checkPlaceWritable` 局部变量 `err` 改名 `writeErr`（避免遮蔽新的顶层 `err` 函数）；
  6. 向 `move` / `call` / `bind` 传 `(e, d, t) => checkExpr(ctx, fs, e, d, t)`：`EvalExpr` 形参 `branchDest?` / `expectedTy?` 缺省时传 `undefined`，`checkExpr` 的默认值 `"value"` / `null` 照常生效，与原 `this.checkExpr(e)` 等价；
  7. 9 处 `callReserve` 成对保存恢复改成 `withCallReserve(ctx, () => …)`（`checkAssign` 3 处、`checkCallModes` 4 处、`evalSiblings` 1 处、`checkExpr` 1 处），封装体与原代码逐字相同（先建 `{ entries: [], parent: saved }`、回调、再恢复）；回调内没有 `return` / `break` / `continue` 外逃（tsc 0 错误也排除了这种情况）；
  8. `erasing` / `contractAccum` 两个字段改为 `OriginWalk { erasing, via }` 形参（见 2.2）；`loopRollbackPoint` 删去 `contractAccum` 快照与回滚（第 0 步已核实循环回滚点处它恒为 `null`）。
- 诊断码常量、`SemaCode` 联合、`FIX` 修复建议表与基线一致（基线多导入的 `E0322` / `E0325` / `E0328` 在检查器里未使用，拆后不再导入，`SemaCode` 与 `FIX` 里的对应项保留）。

### 2.2 `erasing` / `contractAccum` 改形参的透传完整性（`scripts/reach.py`）

- 求 `originSet` / `erasedOrigin` 的可达函数集：只含 `context.ts` 26 个函数与 `origin.ts` 10 个函数（`originOf`、`originOfCore`、`loanOf`、`callApply`、`calleeKey`、`placeRoots`、`placeRootsOrTemp`、`erasedOrigin`、`originSet`、`arenaBorrowCall`），与第 0 步核对结论一致，走不到 `freeze` / `move` / `call` / `bind` / `flow`。
- 集合内每个对 `originOf` / `originOfCore` / `loanOf` / `placeRoots*` / `callApply` / `erasedOrigin` / `originSet` 的调用都透传了 `walk`（唯一例外是 `originSet` 自己新建 `{ erasing: outerWalk?.erasing ?? null, via }`，等价于原来“换新 `contractAccum`、`erasing` 保持不变”）；不存在跨行漏传。
- 语义对照：基线 `erasedOrigin` 设 `this.erasing = e` 后整条递归链可见，`contractAccum` 不变 → 拆后传 `{ erasing: e, via: walk?.via ?? null }`；基线 `originSet` 嵌套时把内层 `via` 并入外层 → 拆后 `outerWalk.via.add`；基线 `callApply` 在 `contractAccum` 非空时累积 → 拆后 `walk.via` 非空时累积。三处逐一对应。

### 2.3 `borrow_cfg/build.ts` 去全局变量

- 7 个模块级 `let` 全部改为单次调用的 `BorrowCfgBuildCtx`，45 个顶层函数逐处透传 `bctx`；`selfAlias` 的三处 `prev → 设 → finally 恢复` 成对保持；`narrowSeq` 每次 `buildBorrowCfg` 从 0 起计，与原来在函数开头清零一致。
- 构造期内部的 `toCoreType(t, bctx)` 把 `bctx` 当 `BcTypeEnv` 传入，`coreType` 经可选字段 `selfAlias` 读到构造期当前值，与原来读全局 `selfAlias` 等价；构造结束后挂到 `BcModule.typeEnv` 的只有 `typeAliases` + `declIdx`，`selfAlias` 视为 `null`，与原来 `buildBorrowCfg` 返回后全局 `selfAlias` 恒为 `null` 一致。
- `sema/check.ts` 7 处调用都是 `checkOwnership(buildBorrowCfg(...))` 紧邻成对（验收线复核），所以“按模块挂 `typeEnv`”与“读上一次构造留下的全局表”在现有调用方上等价。
- `expandSurfaceTypeAlias` 第 2 形参由 `seenAliases` 改为 `typeAliases`：全仓调用方（`core/arena_access.ts` 4 个入口、`backend/js/arena_elide.ts`、`arena_emit.ts`、`gen.ts`、`jrt_tests.ts` 6 处）都是 1 参回调调用，没有 `.map(expandAlias)` 之类会塞进第 2 实参的写法。
- `state_reset.ts` 删除 `resetBorrowCfgState` 导入与登记；`state_guard.ts` 验收线实跑：src 9 项（复位 6、豁免 3），一致，自检 27/27。

### 2.4 无环、清零与守界

| 核查 | 验收线实测 |
| :--- | :--- |
| 导入图（独立 grep） | `context` ← `origin` ← `freeze` ← `move` ← `call` ← `bind` ← `flow` ← `ownership_checker.ts`，每个文件只导入层级更低的文件；`verify/ownership/*` 不导入 `ownership_checker.ts` 或 `sema/check.ts`；严格 DAG |
| `audit.ts`（实施方脚本，验收线复跑） | 9 / 9 PASS：0 转发壳、`DUPLICATES=0`、0 值循环、0 类型循环、全仓值循环 2 处、`upward=0`、28 叶字段、`ctx.fn` 仅 `flow.ts` 写、`callReserve` 仅 `freeze.ts` 读写 |
| 并行禁区 | `git diff --name-only 52203896..HEAD` 命中 `compiler/src/sema/`、`verify/decl_check/`、`backend/`、`compiler/runtime/`、`library/`、`runtime/`、`docs/ledger/` 的文件数：**0** |
| `tools/tests/ref0_guards_test.ts` | 27 passed, 0 failed |
| `jrt_tests` Arena 一致性 | 在两份 `/tmp` 副本里临时加打印：基线 `checkedFiles=265 totalMatchedBorrowGets=18`，待验 `checkedFiles=265 totalMatchedBorrowGets=18`，146 passed，与实施方所报一致 |

### 2.5 实施方数字核对（铁律 7）

实施日志 §10 所报 `regress 50/50`、`impact_scan` 0、`patch_census`（`F+3 T-1 R-1 K-22`）、`E16x` 0 差异、`E37` 16→9 / 复位 13→6、`E43` 40/40、`ref0_guards` 27/27、`audit.ts` 9/9、Arena 265/18、fuzz `843416000` 0/0 —— 与主控事实块或验收线复跑逐项一致，未见把未跑项写成实测。`patch_census` `T-1` / `R-1` / `F+3` 的成因说明（`armOrg` 构造点不再带字面泛型、注释清理一处旧轮次号、类方法变顶层 `function` 被 `FUNC` 正则分桶）经核对属实。

## 3. 五维留出探针（与基线逐字节对拍）

判定口径：`node src/jenny.ts check --ai-json` 完整输出（码、位置、文案、退出码）在基线与待验两侧完全相同。

| 探针 | 维度 | 待验诊断（摘要） | 与基线 |
| :--- | :--- | :--- | :---: |
| `H01_local.jn` | 1 本作用域 | 8 条：`E0207`×2、`E0202`×3、`E0201`、`E0106`、`E0311` | ✅ 一致 |
| `H02_pkg/` | 2 成员导入 + 3 模块限定 | 9 条：成员导入版与 `libv.` 限定版成对报 `E0207` / `E0202`，另 `E0201`、`E0311` | ✅ 一致 |
| `H03_samename/` | 4 同名异源 | 4 条：本模块 `V=i64` / `S=i64` 不报，`libv.V` / `libv.S` / `libv.MB` 照报 `E0207` / `E0201` / `E0202`，本模块 `MB=[]u8` 冻结报 `E0202` | ✅ 一致 |
| `H04_pair/` | 5 `.jni`/`.jn` 配对 | 3 条：签名契约路径 `E0207`（带“此处使用签名契约”）、`E0201`、`Self.Item` 投影返回 `E0207` | ✅ 一致 |
| `H05_adv_erase_contract.jn` | 对抗 | 8 条：`dyn` 擦除 + 前向引用签名契约 + 循环内冻结 + 嵌套调用预约，含 3 条带“此处使用签名契约”后缀 | ✅ 一致 |

## 4. 撤回变异（`/tmp` 副本，每刀只动一处，测完已删）

| 刀 | 变异 | `spec_corpus`（E16） | 其他 | 结论 |
| :---: | :--- | :--- | :--- | :--- |
| W4 | `freeze.ts` `withCallReserve` 不再压新预约帧 | **3174 / 3200，exit 1** | — | ✅ 精准变红 |
| W7 | `origin.ts` `callApply` 不再向 `walk.via` 累积契约令牌 | 3200 / 3200 | **`tests/sema/run_tests.ts` exit 1**；探针 `H04`、`H05` 文案与基线不同 | ✅ 变红（E9 + 探针） |
| M3′ | `borrow_cfg/build.ts` 文件尾加 `let __acc_leak = 0;` | — | **`state_guard.ts`：未登记的模块级状态 `build.ts#__acc_leak`，src 10 vs 登记 9** | ✅ 精准变红（复现实施方 M3） |
| M4′ | `flow.ts` `FlowState` 加未归类字段 `accProbe` | — | **`run_tests.ts` FC-10：`actual: ['accProbe']`，exit 1** | ✅ 精准变红（新守卫能扫到 `FlowState`） |
| W1 | `originSet` 新建 walk 时 `erasing` 改恒为 `null` | 3200 / 3200 | 探针、`run_tests`、`type_tests` 全绿 | 存活，见下 |
| W2 | `originSet` 不把内层 `via` 并入外层 | 3200 / 3200 | 同上全绿 | 存活，见下 |
| W8 | `erasedOrigin` 传下去的 `via` 改为 `null` | 3200 / 3200 | 同上全绿 | 存活，见下 |
| W3 | `context.ts` `tyOf` 去掉 `ctx.in.model.typeEnv` | 3200 / 3200 | 同上全绿 | 存活，见下 |
| W5 | `expandAliasOf` 改用空别名表 | 3200 / 3200 | 同上全绿 | 存活，见下 |
| W6 | `buildBorrowCfg` 挂出的 `typeEnv.typeAliases` 改空表 | 3200 / 3200 | 同上全绿 | 存活，见下 |

**存活变异的基线对照（`scripts/basemut.py` / `basemut2.py`）：** 在基线副本做等价变异——BW1（`originSet` 内临时把 `this.erasing` 置 `null`）、BW2（删 `if (saved !== null) … saved.add`）、BW8（`erasedOrigin` 内临时把 `contractAccum` 置 `null`）、BW3（`checkOwnership` 开头调 `resetBorrowCfgState()`，等价于 W3 + W5 + W6 同时生效）——`spec_corpus` 3200/3200、5 组探针输出不变、`run_tests` 通过，**全部同样存活**。说明这几条路径在拆前就不被任何现有语料或单测观测到，属**基线既有的门禁覆盖面缺口**，不是本单引入；本单对这几处的等价性由 2.1～2.3 的逐行审阅保证。按 SOP §4 第 3 条，“撤回后仍绿”指向的是新增测试没锁住本单声称修复的逻辑——本单没有修复任何逻辑、也不声称新增这些路径的行为，所以不按漏测退回，只在“需留意事项”提醒。

## 5. 修法性质独立判定

| 项 | 判定 | 规则唯一定义处 |
| :--- | :--- | :--- |
| `verify/ownership_checker.ts` 拆为 `verify/ownership/` 7 层无环 DAG + 薄入口，`OwnershipCtx` 按读写矩阵分 `in` / `fn` / `ledger` / `state` 四组 28 叶字段，`flow` / `stmtHookMarks` 下沉 `flow.ts` 私有，`erasing` / `contractAccum` / `resolveCoreExprTy` 消除 | **根本**（纯结构重构，非补丁、非平行表；`K: 22 → 0` 有读写矩阵支撑，没有把字段原样塞进一个大对象） | `verify/ownership/context.ts` `OwnershipCtx`；控制流唯一写者 `flow.ts`；`callReserve` 唯一入口 `freeze.ts` `withCallReserve` |
| `borrow_cfg/build.ts` 7 个全局变量收敛为 `BorrowCfgBuildCtx`，构造后只读挂 `BcModule.typeEnv` | **根本** | `build.ts` `buildBorrowCfg` 内 `bctx`；`ir.ts` `BcTypeEnv` |
| 守卫迁移（FC-10、`lower_import_guard`、`jrt_tests:1984`、`ref0_guards_test`、`patch_census DYNAMIC_DIRS`） | 配套，失败关闭（FC-10 有字段数下限 `>= 27` 与 `stale=[]` 双向断言） | 各守卫文件 |

无新增 `// TEMP(Txx)`，无临时措施。

## 6. 台账、提案与待办收尾

- **台账：** 交接单未点名任何 `D` / `T` / `G` 条目，本单不关闭、不推进台账；验收中没有发现需要登记的缺陷（存活变异属覆盖面提醒，不是缺陷），**未新增台账**。
- **提案：** 交接单写明“落地的提案：无”，不改提案状态。
- **待办：** `docs/plan/todo.md` 批 B′（`B-20261210-ref-ownership`，唯一单即本单）一行勾选为 `- [x]` 并追加验收结论。

## 需留意事项（告知）

1. **门禁覆盖面提醒（基线既有，非本单引入）：** 所有权检查器里 4 类路径在拆前拆后都不被任何现有语料 / 单测观测到——① `originSet` 内对 `erasing` 的延续；② 嵌套 `originSet` 把内层契约令牌并入外层；③ `erasedOrigin` 向下传契约累积集；④ 检查器侧经 `toCoreType` / `expandSurfaceTypeAlias` 读模块类型别名与声明索引（`BcModule.typeEnv`）。撤回变异 W1/W2/W3/W5/W6/W8 与基线等价变异 BW1/BW2/BW3/BW8 都全绿。本单这几处的等价性靠逐行审阅保证；后续若要在这些路径上做行为改动（如 `FFI-2` 在 `origin.ts` 加 `FfiLoan` 溯源），建议先补能观测它们的语料或单测，否则改错也不会有门禁报警。
2. **`jrt_tests.ts` 测试口径微变：** `:2115`～`:2173`、`:2315` 直接把 `expandSurfaceTypeAlias` 当 1 参回调传入，原来隐式读到同进程前一次 `buildBorrowCfg` 留下的全局别名表，现在读只读空表。验收线实测 Arena 一致性用例两侧都是 `checkedFiles=265 / totalMatchedBorrowGets=18`，结果不变；但这几个用例今后不再间接覆盖别名展开。
3. **`expandSurfaceTypeAlias` 第 2 形参改义：** 由 `seenAliases` 改为 `typeAliases`（`seenAliases` 移到第 3 位）。现有调用方都是 1 参调用，不受影响；后续按位置传第 2 实参的新调用方要注意。
4. **`ir.ts` 有一处口径裁断改动：** `BcModule` 新增可选只读字段 `typeEnv?: BcTypeEnv`（第 0 步核对补充 #1 已放行，任务日志已注明），`BcStmt` / `BcExpr` / `BcFn` / `BcParam` 与 `borrow_cfg/types.ts` 未改。
5. **小提醒（不影响结论）：** `build.ts` 构造期 `toCoreType(t, bctx)` 是把整个 `BorrowCfgBuildCtx` 按结构当 `BcTypeEnv` 传入，`selfAlias` 经 `CoreTypeLookupCtx` 的可选字段隐式带进去；行为与原来一致，但属于隐式约定，后续改 `BcTypeEnv` / `CoreTypeLookupCtx` 时要留意。

## 流程摩擦

无。
