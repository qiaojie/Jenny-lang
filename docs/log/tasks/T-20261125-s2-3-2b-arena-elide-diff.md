# T-20261125-s2-3-2b-arena-elide-diff：`S2.3-2` 第 2 单——Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试

- **Agent：** `agy-code`
- **状态：** 第 0 步设计完成，待独立核对（`claude-acceptance`）
- **来源：** [`docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md`](../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)
- **分支和起点：** `orch/T-20261125-s2-3-2b-arena-elide-diff`，`77700254`（对照基准 `origin/develop` `6e0b9fd8`）
- **完整共用结构设计卡（第 2 单已增补于 §11，不另起新卡）：** [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md#11-第-2-单设计t-20261125-s2-3-2b-arena-elide-diffarena-后端检查消除开关与差分对抗)

---

## 第 0 步设计卡（触点扫描、起点复核与防线清单）

完整规范摘录、算法细节与矩阵见共用设计卡 [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md) §11；本节列出评审与实施所需的核心摘要。

### 1. 起点复核实测（`HEAD` @ `77700254`）

- **第 1 单 Arena 套件全绿复跑**：
  - `cd compiler && node tests/runtime/jrt_tests.ts`：**91 passed**
  - `cd compiler && node tests/runtime/exec_tests.ts`：**90 passed**（含第 84～90 组全部 Arena 端到端用例与 V6/V7 补锁）
  - `cd compiler && node tools/spec_corpus.ts --only=E0322,E0323,E0324,E0325,E0327,E0328,E0329,E0331,E0515,W0306,W0307`：**166 / 166 通过**（gap 0，known 0）
- **触点文件基线行数**：`arena_emit.ts` 148 行、`gen.ts` 4,669 行、`run.ts` 559 行、`jenny.ts` 376 行、`arena_rt.ts` 1,316 行、`core/arena_access.ts` 230 行。
- **检索目录与正则（供验收线同口径复核）**：
  - `grep -nE "ArenaElidePolicy|NO_ELIDE_POLICY|emitAccess|arenaEmit|elideCheck|elideBorrow|elidedBorrow|generateJs|load\(|cmdRun" compiler/src/backend/js/arena_emit.ts compiler/src/backend/js/gen.ts compiler/src/backend/js/run.ts compiler/src/jenny.ts compiler/runtime/arena_rt.ts`
  - `grep -rln "BumpArena\|arena " compiler/tests/spec_corpus/ | grep -E -- "-P[0-9]+" | sort`（外加 `E0323-P1`、`E0325-P1/P2`，共识别全部第 1 单可执行 Arena 正例）
- **第 1 单单一出口复核结论**：`gen.ts` 全部 **20 处**静态 `arena` 访问均收口在 `ArenaEmitter.emitAccess`，`arena_rt.ts` 已具备 `elideCheck: true` 跳过校验触发 FC-4 `UAF` 的可观测机制；核查出 **3 处具体差距**并给出处置：
  1. **生命周期钩子与统计透传缺失**（纯增量扩展）：`ArenaElidePolicy` 缺可选 `prepare?(files, expandAlias)`（须在 `gen.ts:461` `checkDeclRules` 定型完成后调用），`GenResult`/`Loaded` 缺 `arenaStats` 透传，`run.ts` `load()` 与 `jenny.ts` `cmdRun` 缺消除开关透传；
  2. **6 处 `emitAccess` 的 `astNode` 身份碰撞**：`tryEmitArenaDirectAssign`（`gen.ts:4593/:4636/:4657`）传右值 `value` 作 `astNode`、`lvaluePath`（`:2228/:2239/:2251`）多段共用 `LValue` → 判定器按复合键 `${spanKey(req.span)}#${req.op}` 索引，彻底免疫 `astNode` 碰撞且零 AST 旁注表（`patch_census` `T +0`）；
  3. **`arena_rt.ts` `elideBorrow === true` 预留分支一并跳过入口冲突检查与写检查点**（`arena_rt.ts:1031,1042,1076,1108,1142,1173`，第 1 单 0 处单测启用过）：会导致调用方持 `mut` 借用调用纯读形参函数 `fn read_kind(p: arena Node)` 时开/关语义分叉，且违背 `next/03 §8.6 E-1`“写检查点的检查永不消除” → 列入 **## 待裁定项 B1**。

### 2. 改什么

1. **新增 `compiler/src/backend/js/arena_elide.ts`**（不 import `verify/`、零模块级可变状态、未来可直接平移至 `S2.6` `backend/lower/`）：
   - 实现 `ArenaElideAnalyzer implements ArenaElidePolicy`，按 `next/04 §4.5`、`§9.2` 与 `P-35 R2` 在函数/方法/测试块/闭包体各自独立的过程内基本块直线段上判定：
     - **第 ① 类（`elideDomainCheck`）**：仅追踪带词法作用域 ID 的裸 `arena` 胖指针绑定；仅由分配点或失败必中止/早退的访问（`safe_direct` 或直接 `?` 传播且不在 `CatchExpr` 内的 `default_err`）生成支配证明；遇非白名单调用（含用户 `@operator`）、`.await`、任意 `mayContainBumpArena` 位置的 `drop`/覆写/`own`/`mut` 借出、或分支汇合/循环头尾/含域局部块出口即清空，胖指针自身重绑必移除该绑定；
     - **第 ② 类（`elideBorrowEntry`）**：仅对局部借用绑定（`val r = p.get()?`、`val/var g = p.get_mut()?`、`val v = s.get()?` / `*s`、`val/var m = s.get_mut()?`）、`for x in s` 与 `PlaceCall` 扫描其完整存活区间；须同时满足无用户调用、无 `.await`、无 kill 点、且无任何可能别名的 Arena/`[]T` 写检查点（对 `borrow_mut_*` 另禁其他 `arena` 胖指针冲突查询）；`write_single`/`read_copy`/`read_field`、调用级借用、闭包 `mut` 捕获、模式绑定及设计卡 R4 动态 `m[i]` 例外恒不消除；
   - 提供 3 个显式变异策略工厂（`E-M1` 忽略别名写检查点、`E-M2` 忽略未知用户调用 kill 点、`E-M3` 忽略 `mut` 实参/闭包重绑/局部重绑与 `drop` kill 点）。
2. **增量接入开关与统计透传**：
   - `compiler/src/backend/js/arena_emit.ts`：`ArenaElidePolicy` 增可选 `prepare?(files, expandAlias)`，`ArenaEmitter` 增 `preparePolicy`；
   - `compiler/src/backend/js/gen.ts`：`GenOptions` 增 `elideArenaChecks?: boolean`（默认 `false`），`GenResult` 增 `arenaStats`，定型循环后调 `preparePolicy`；
   - `compiler/src/backend/js/run.ts`：`load()` 增可选第 5 参 `genOpts?: GenOptions`，`Loaded` 增 `arenaStats`；
   - `compiler/src/jenny.ts`：`cmdRun` 增 `--elide-arena-checks` 与 `JENNY_ELIDE_ARENA_CHECKS=1`（默认关）；
   - `compiler/runtime/arena_rt.ts`（按 **待裁定项 B1** 拍板执行）：若选 A（推荐），仅微调 `elideBorrow: true` 分支保留入口冲突检查与写检查点（对 `elideBorrow: false` 语义零改动）。
3. **新增差分对抗测试与回归接入**：
   - 新增 `compiler/tools/arena_elide_diff.ts`：按无损元组 `(outcomeKind, returnValue, errorVariant, faultCode, violationKind, minorCount)` 比对 `elideArenaChecks = false` vs `true`，覆盖 5 组对抗（`cx01`、`cx03`、`T12b`、`T1` `D244 replace`、`T3` `fn[mut a]`）× 3 类同构变体（类型别名展开、括号包裹、跨模块）、直线段正例与调用方借用反例、第 1 单全部可执行 Arena 正例（`spec_corpus` + `exec_tests`），并自动验证 3 个变异策略 `E-M1`/`E-M2`/`E-M3` 各自必被差分抓到；按实测输出消除率（当前为目标值，待实测）；
   - 注册为 `compiler/tools/regress.ts` **`E41`**，同步更新 `docs/design/specs/tests/regression_catalog.md` §1；
   - `compiler/tests/runtime/jrt_tests.ts` 将 `src/backend/js/arena_elide.ts` 加入独立性导入守卫名单。

### 3. 不改什么

- 不做阶段 4 C99 后端的消除与差分测试；不抽 `backend/lower/`（属 `S2.6`）。
- 不改语言规范、四大真值源、静态检查器（`verify/`）、编排器与钩子脚本。
- 不改第 1 单默认模式（`elideArenaChecks = false`）的任何运行期语义；`arena_rt.ts` 是否微调 `elideBorrow: true` 预留分支严格等用户拍板 B1 后执行。
- 不修复范围外既有台账项（`D261`、`G-35`、`G-36`、`G-37` / `T14`）及第 1 单报告提及的两项检查器偏严观察（`p.get_mut()?.bump()` 报 `E0106`、`p is null` 报 `E0345`）。
- 零平行状态表，零模块级可变状态（E37 零新增）。

### 4. 失败关闭（FC）防线清单（按 AST 消费点与运行期不变量清点，共 12 条）

完整对照表见设计卡 [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md) §11.8：

| 编号 | AST 消费点 / 不变量 | 失败关闭动作 |
| :- | :--- | :--- |
| **FC2-1** | 站点键查表 / 未知 `ArenaOpKind` | `(spanKey, op)` 未命中或未知 `op` 一律返回 `false`（不消除） |
| **FC2-2** | 写检查点与非登记原语（`next/03 E-1`） | `write_single`/`read_copy`/`read_field` 恒 `elideBorrowEntry = false`；B1 选 A 时 `arena_rt.ts` 同步禁止跳过写检查点与入口冲突检查 |
| **FC2-3** | R4 动态例外 `m[i]`（`[]T` 下标写/mut） | 任何经 `[]T` 的写/`mut` 均视为可能别名写检查点阻断外围消除；`Loc.arenaSliceElem` 动态检查永不消除 |
| **FC2-4** | `mayContainBumpArena(ty)` 判定 | `null`/未解析/外部不透明/泛型形参 `T`/`Self`/别名环/`TypeDyn`/`TypeFn`/`TypeUnion`/未知 `TypeExpr` 均默认 `true` |
| **FC2-5** | `CallExpr` 与用户 `@operator` 运算 | 非封闭纯内建白名单的调用及带 `e.inst?.call` 的重载运算一律清空 `provenValid` 并阻断第 ② 类 |
| **FC2-6** | `AwaitExpr` | 遇 `.await` 一律清空 `provenValid` 并阻断第 ② 类 |
| **FC2-7** | `DropStmt`/`AssignStmt`/`OwnExpr`/`CallArg(mut/own)`/`ClosureExpr(mut)` | 目标 `mayContainBumpArena` 时清空全局 `provenValid` 并阻断第 ② 类；胖指针自身重绑必移除该绑定 |
| **FC2-8** | `IfExpr`/`MatchExpr`/`CatchExpr`/`WhileStmt`/`ForStmt`/`Block`/`ClosureExpr` | 分支汇合与循环头尾清空 `provenValid`；含域局部块出口清空 `provenValid`；闭包体以 `∅` 独立起算 |
| **FC2-9** | 支配证明生成点（`PropagateExpr`/`CatchExpr`/`get_opt`） | 未带 `?` 的 `get/get_mut/set`、`catch` 捕获体、`get_opt()` 严禁加入 `provenValid` |
| **FC2-10** | 模式解构与绑定（`ValStmt`/`VarStmt`/`IsTestExpr`/`MatchExpr`/`GuardStmt`） | 非简单绑定或模式载荷守卫保守 `elideBorrowEntry = false` |
| **FC2-11** | `AssignStmt` 与 `PlaceCall` 求值序 | `=` 先右后左、`op=` 先左后右严格保序；`PlaceCall` 存活期子表达式含调用/kill/arena 访问即阻断消除 |
| **FC2-12** | 未知 AST 节点 / 导入边界 / E37 状态 | 未知节点保守 kill + 不可消除；`arena_elide.ts` 进 `jrt_tests.ts` 零 `verify/` 导入守卫；E37 零模块级可变状态 |

### 5. 探针维度

1. **5 组核心对抗 × 4 形态（基础 + 类型别名展开 + 括号包裹 + 跨模块依赖包）**：`cx01`（T12）、`cx03`（N19）、`T12b`、`T1`（`D244` 泛型 `replace<T>`）、`T3`（`fn[mut a]` 闭包重绑 + 无闭包局部重绑/`drop`）；
2. **3 个故意写错的变异策略必红验证**：`E-M1`（`cx03` 变红）、`E-M2`（`cx01` / `T12b` 变红）、`E-M3`（`T1` / `T3` 变红）；
3. **2 刀导出副本撤回变异**：撤掉真实 `arena_elide.ts` 的别名写检查点前提（`cx03` 转红）、撤掉 kill 点判定（`cx01`/`T1`/`T3` 转红）；
4. **直线段消除正例与调用方借用反例**（验证消除率非零且调用方持 `mut` 借用调直线函数时开/关完全一致）+ **第 1 单全部可执行 Arena 正例**（`spec_corpus` 全量 + `exec_tests` 第 84～90 组）。

---

## 待裁定项

1. **B1（核心，需拍板）：是否允许微调 `compiler/runtime/arena_rt.ts` 中第 1 单尚未启用过的 `opts.elideBorrow === true` 分支（`:1031`、`:1042`、`:1076`、`:1108`、`:1142`、`:1173`，约 12 行，对默认 `elideBorrow === false` 零改动）？**
   - **背景**：当前 `if (!elideBorrow)` 把入口冲突检查 `has*Conflict*` 和侧表登记 `entry.borrow++ / active*.push` 绑在一起，且 `write_single`（写检查点）与 `read_copy` 也受 `!elideBorrow` 门控。按 `next/04 §4.5` L424（借用侧表登记项与 `KR` 消除）与 `next/03 §8.6 E-1`（写检查点永不消除），若不拆开，形参函数 `fn read_kind(p: arena Node) { val r = p.get()?; return r.kind }` 在调用方持 `mut` 借用时开消除会跳过入口冲突检查造成语义分叉。
   - **选项 A（推荐）**：微调 `arena_rt.ts` 上述 6 处 `elideBorrow === true` 分支，保留入口 `has*Conflict*` 与 `write_single` 写检查点，仅跳过 `checkBorrowCap` / `entry.borrow++` / `active*.push` 与 `dropArenaGuard` 摘表；默认 `elideBorrow === false` 行为零变化。形参函数可获得真实第 ② 类消除率，`review/cx03` 原文 `f(p, q)` 直接抓出仅撤前提 4 的变异 `E-M1`。
   - **选项 B**：完全不改 `arena_rt.ts`（0 字节改动）；第 ② 类消除仅放行本函数新建未逃逸局部 `BumpArena`（或已被同绑定活跃读借用支配的读借用）。形参函数第 ② 类消除率归 0，`cx03` 原文 `f(p, q)` 无法单独隔离前提 4。
2. **B2（确认沿用 Q1 A6 与开关命名）**：
   - 第 2 单交接单“要做什么 #4”要求将默认开关状态列入待裁定；该项已于 2026-11-25 18:39:08 在第 1 单决策单 [`T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md`](../../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md) 拍板 **A6 = A（`jrt` 默认关闭消除）**。
   - **推荐（确认沿用 Q1 A6）**：默认关闭消除（`elideArenaChecks: false`）；提供 `GenOptions.elideArenaChecks`、`run.ts` `load(..., genOpts)`、`jenny run --elide-arena-checks` 与环境变量 `JENNY_ELIDE_ARENA_CHECKS=1` 四层透传开关。

---

## `impact-predict`

本单只新增后端优化判定器、开关透传与开/关差分测试，不修改静态检查器（`verify/`）、文法、诊断、属性、内建或既有语料的检查结论，预期全仓可比语料零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 需留意事项（告知）

1. **第 1 单预留接口复核发现的 `arena_rt.ts` `elideBorrow: true` 边界（已入待裁定 B1）**：`arena_rt.ts` 第 1 单预留的 `if (!elideBorrow)` 尚未在任何单测启用过，其将入口冲突检查与侧表登记绑在一起，且包住了 `write_single` 写检查点；已以具体反例 `read_kind(p)` 写入设计卡 §11.1 与待裁定项 B1 请拍板。
2. **第 1 单 Q1 A6 结论衔接**：第 2 单交接单起草早于第 1 单决策单 Q1，故“默认关闭消除”在交接单 `## 用户已定` 中未记录，但已于 2026-11-25 18:39:08 经 Q1 拍板选 A，本卡 B2 顺带确认并补齐开关具体命名。
3. **范围外既有台账与观察不触碰**：`D261`、`G-35`、`G-36`、`G-37`（`T14`）及第 1 单验收报告记录的两项检查器偏严观察（`p.get_mut()?.bump()` 报 `E0106`、`p is null` 报 `E0345`）均与本单根因独立，不在本单修改范围。

---

## 流程摩擦

无
