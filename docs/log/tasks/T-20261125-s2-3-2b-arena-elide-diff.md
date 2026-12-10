# T-20261125-s2-3-2b-arena-elide-diff：`S2.3-2` 第 2 单——Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md`](../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)
- **分支和起点：** `orch/T-20261125-s2-3-2b-arena-elide-diff`，`77700254`（对照基准 `origin/develop` `6e0b9fd8`）
- **完整共用结构设计卡（第 2 单已增补于 §11，不另起新卡）：** [`docs/plan/archive/s2_3_2_arena_jrt_design.md`](../../plan/archive/s2_3_2_arena_jrt_design.md#11-第-2-单设计t-20261125-s2-3-2b-arena-elide-diffarena-后端检查消除开关与差分对抗)

---

## 第 0 步设计卡（触点扫描、起点复核与防线清单）

完整规范摘录、算法细节与矩阵见共用设计卡 [`docs/plan/archive/s2_3_2_arena_jrt_design.md`](../../plan/archive/s2_3_2_arena_jrt_design.md) §11；本节列出评审与实施所需的核心摘要。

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

完整对照表见设计卡 [`docs/plan/archive/s2_3_2_arena_jrt_design.md`](../../plan/archive/s2_3_2_arena_jrt_design.md) §11.8：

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

## 实施记录（`IMPLEMENTING`，2026-11-25）

### 1. 决策 Q1 与第 0 步补充 #1～#5 落地对照

1. **Q1 B1-A（`arena_rt.ts` 仅微调 `elideBorrow: true` 预留分支）**：`read_copy` 与 `write_single` 无条件保留 `hasReadConflictForObj` / `hasWriteConflictForObj`（`next/03 §8.6 E-1`）；`borrow_read_obj` / `borrow_read_slice` / `borrow_mut_obj` / `borrow_mut_slice` 在 `elideBorrow: true` 下仍执行入口冲突检查，仅跳过 `checkBorrowCap` / `entry.borrow++` / `active*.push` 与 `dropArenaGuard` 摘表。默认 `elideBorrow: false` 路径零改动。
2. **Q1 B2（沿用 A6 与四层开关）**：默认关闭消除（`elideArenaChecks: false`）；打通 `GenOptions.elideArenaChecks`、`run.ts` `load(..., genOpts)`、`jenny run --elide-arena-checks`、`JENNY_ELIDE_ARENA_CHECKS=1` 四层透传。
3. **补充 #1（用户 `fn drop` 析构钩子 = 未知用户调用）**：在 `arena_elide.ts` 新增 `mayHaveUserDropHook(ty)`（对未具化泛型、`dyn`、外部不透明类型 Fail-Closed 为 `true`），覆盖 `DropStmt`、覆写赋值旧值、内层块出口、同块 LIFO 后续 `ValStmt`/`VarStmt` 声明及语句末表达式临时值（含 `HookWriter { target: q }.flag` 子表达式临时值）；同步补进设计卡 `FC2-4`/`FC2-5`/`FC2-7`/`FC2-8`，并在 `E41` 新增 `drop_hook_*` 6 条对抗用例（5 条第 ② 类全被 `E-M2` 抓红，1 条第 ① 类被 `E-M3` 抓红）。
4. **补充 #2（站点键碰撞防线）**：`prepare` 阶段 `recordDecision` 与 `arena_emit.ts` `emitAccess` 双点检测同一 `(spanKey, op)` 映射到不同 AST 节点或不同结论时的碰撞，一律强制退回不消除并计入 `siteCollisions`；由 `jrt_tests.ts` 第 93 组单测锁定。
5. **补充 #3（局部借用绑定逃逸白名单）**：局部借用绑定（`r`/`g`/`v`/`m`）仅放行自身直接非 `arena` 字段/单点下标读写与 `.len()`；任何移动、赋值/复制、闭包捕获、函数传参、`return`、`drop`、子切片或穿透嵌套 `arena` 字段均保守禁止第 ② 类消除；由 `jrt_tests.ts` 第 94 组与 `E41` `supplement3_borrow_binding_escape_no_elide` 锁定。
6. **补充 #4（6 原语锁定 + 默认 `arenaBorrowCap`）**：`jrt_tests.ts` 第 92 组锁定全部 6 种原语在 `elideBorrow: true` 下冲突必拒（`Err(ArenaError.Borrowed)` / `Fault("RUNTIME_BORROW_VIOLATION")`）且 `dropArenaGuard(elidedBorrow: true)` 不动侧表与 `KR`、零泄漏；`E41` 全程仅在默认 `arenaBorrowCap` 下运行。
7. **补充 #5（交接单记录同步）**：已在交接单 `## 用户已定` 补录第 1 单 Q1 A6 与本单 Q1 选 A 决策记录。

### 2. 改动清单与修法性质（实施 SOP §4.1）

| 文件 | 修法性质 | 改动内容 |
| :--- | :---: | :--- |
| `compiler/src/backend/js/arena_elide.ts`（新增） | **根本解决** | 两类检查消除判定器 `ArenaElideAnalyzer`（纯 Core AST，零 `verify/`、零 `sema/` 导入，零模块级可变状态，可平移至 `S2.6` `backend/lower/`）+ 补充 #1/#2/#3 防线 + 3 个故障注入变异工厂 |
| `compiler/runtime/arena_rt.ts` | **根本解决** | 按 Q1 B1-A 微调 6 处 `elideBorrow: true` 分支：保留全部入口冲突检查与写检查点，仅跳过 `checkBorrowCap`/侧表登记/`KR`（默认 `elideBorrow: false` 零改动） |
| `compiler/src/backend/js/arena_emit.ts` | **根本解决** | 导出 `arenaSiteKey`、`ArenaElidePolicy` 增可选 `prepare?` 与 `siteCollisions?`、`ArenaEmitter` 增 `preparePolicy` 与 `emitAccess` 站点键碰撞防线 |
| `compiler/src/backend/js/gen.ts` | **根本解决** | `GenOptions` 增 `elideArenaChecks?: boolean`（默认 `false`）、`GenResult` 增 `arenaStats`，定型循环后调 `preparePolicy` |
| `compiler/src/backend/js/run.ts` | **根本解决** | `load()` 增可选第 5 参 `genOpts?: GenOptions`，`Loaded` 增 `arenaStats` |
| `compiler/src/jenny.ts` | **根本解决** | `cmdRun` 增 `--elide-arena-checks` 与 `JENNY_ELIDE_ARENA_CHECKS=1`（默认关） |
| `compiler/tools/arena_elide_diff.ts`（新增） | **根本解决** | 无损 `DiffSnapshot` 差分对抗工具（`E41`）：5 族对抗×4 形态 + 用户 drop 钩子组 + 直线段与调用方交互 + 补充 #3 逃逸对照 + 第 1 单全部可执行 Arena 正例 + 3 变异必红自验 + CLI 开关验证 |
| `compiler/tools/regress.ts` & `docs/design/specs/tests/regression_catalog.md` | **根本解决** | 注册 **`E41`** 进全量门禁，同步清单 §1（含 `E18` 91→94 与 `E41` 实测基线） |
| `compiler/tests/runtime/jrt_tests.ts` | **根本解决** | 将 `src/backend/js/arena_elide.ts` 纳入架构独立性导入守卫；新增第 92～94 组单测锁定补充 #1/#2/#3/#4 |

- **临时补丁登记**：**无**（全部为根本解决）。
- **R15 台账更新**：**无需更新台账**（过程中未发现新的编译器或规范缺陷；既有 `D261`、`G-35`～`G-37`/`T14` 不在本单范围，保持原状）。
- **提案状态同步**：已按规则仅同步卷首状态行与总表 `README.md` 状态栏（`docs/design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md` 与 `docs/design/specs/proposal/README.md`），未改动提案正文。

### 3. G2 先红实测（3 个故意写错的判定器变异）

使用 `node tools/arena_elide_diff.ts --mutant=<kind>` 对 47 条对抗用例实测，三个变异全部返回退出码 `1`（红）：

| 变异 | 命令参数 | 实测捕获分歧数 | 代表性分歧形态（OFF 真值 vs ON 变异） |
| :-: | :--- | --: | :--- |
| **E-M1** | `--mutant=ignore_alias_write` | **7 / 47** | `cx03_base_same_alias_default` / `cx03_alias_same_ptr` / `cx03_xmod_alias_write`：`err(ArenaError.Borrowed)` vs `ok(-1:i64)`；`cx03_base_safe_alias_write` / `cx03_paren_same_ptr`：`fault(RUNTIME_BORROW_VIOLATION)` vs `ok(-1:i64)`；`cx03_base_read_then_alias_set`：`err(ArenaError.Borrowed)` vs `ok(9:i64)`；`cx03_base_mut_then_safe_deref`：`fault(RUNTIME_BORROW_VIOLATION)` vs `ok(8:i64)` |
| **E-M2** | `--mutant=ignore_unknown_call` | **16 / 47** | `cx01_*`（4 形态）：`fault(ARENA_STALE_ACCESS)` vs `violation(UAF)`；`t12b_*`（6 形态）：`fault(RUNTIME_BORROW_VIOLATION)`/`err(ArenaError.Borrowed)` vs `ok(99:i64)`；`drop_hook_*`（5 条补充 #1 对抗）：`fault(RUNTIME_BORROW_VIOLATION)` vs `ok(...)`；`pos_caller_borrow_with_elided_callee_b1a`：`err(ArenaError.Borrowed)` vs `ok(14:i64)` |
| **E-M3** | `--mutant=ignore_mut_arg_and_rebind` | **13 / 47** | `t1_*`（5 形态）与 `t3_*`（7 形态）与 `drop_hook_class1_kill`：`fault(ARENA_STALE_ACCESS)`/`err(ArenaError.Invalid)` vs `violation(UAF)` |

### 4. G4 提交态全量验证（`6aab889e` 导出副本实测）

#### A. 实测消除率（`E41`，默认 `arenaBorrowCap`）

- 总用例：**69 例**（对抗与正例 47 例 + 第 1 单可执行 Arena `spec_corpus` 正例 22 例），**开/关分歧 0**，**站点碰撞 0**；
- 静态 Arena 访问点总数：**131**；
- **第 ① 类消除（代际/空值校验）**：**31 / 131（23.7%）**；
- **第 ② 类消除（侧表登记项与 `KR`）**：**11 / 131（8.4%）**；
- 关消除态（`elideArenaChecks: false`）：消除 ① `0` / ② `0`；
- CLI 端到端验证：`jenny run`（默认关）、`jenny run --elide-arena-checks`、`JENNY_ELIDE_ARENA_CHECKS=1` 全部退出码 `0`。

#### B. 2 刀导出副本撤回变异（基于 `git archive 6aab889e`，不污染工作树）

| 刀 | 撤回内容 | 实测结果 |
| :-: | :--- | :--- |
| **R-M1** | 撤回 `arena_elide.ts` 中第 ② 类前提 4（别名写检查点拦截） | `E41` 转红（`exit=1`），发现 **7 处分歧**（全部 7 条 `cx03_*` 原形/安全直访/读+写/可写+解引用/别名/括号/跨模块） |
| **R-M2** | 撤回 `arena_elide.ts` 中第 ① 类 kill 点清空（`killOnUnknownCall` / `killOnArenaHostMutation` / `finishUserCallKills`） | `E41` 转红（`exit=1`），发现 **17 处分歧**（`cx01_*` 4 条、`t1_*` 5 条、`t3_*` 7 条、`drop_hook_class1_kill` 1 条，均由 `ARENA_STALE_ACCESS`/`Invalid` 退化为 `violation(UAF)`） |

#### C. 门禁汇总（全部在 `6aab889e` 导出副本实测）

| 门禁 | 实测结果 |
| :--- | :--- |
| `node tools/regress.ts --full --with-cli`（因改动 `regress.ts`，按实施 SOP §5 跑全量含 CLI 交叉校验） | **41 / 41 项通过**（+ `E16x` 2088 条 × 6 遍差异 **0**，总耗时 250.7s）；其中 `E1`/`E2`/`E3`/`E26` 四个 `*-check` 全过，`E18` **94 passed**，`E19` **tsc 0 错误**，`E20` **90 passed**，`E37` **15/15 一致**，`E40` **46 文件 0 绕过**，`E41` **69 例分歧 0** |
| `node tools/regress.ts --catalog` | 出处 **309** 个 ID，清单 **309** 个 ID，**一致** |
| `node tools/fuzz.ts --n 3000 --seed 20290101 --show 0`（新种子） | 接受 374（干净 264，未验证 110，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 2054 |
| `python3 docs/tests/patch_census.py "$D/compiler" "$BASE/compiler"`（对 `origin/develop` `6e0b9fd8`） | **`S +0 / F +0 / T +0 / R -1（gen.ts 55 (-1)，合计 301 (-1)）/ W +0 / K +0 / G +0`**（无任何新增补丁标记） |
| `node tools/docs_audit.ts` | 失效链接 **0 个**（145 个文件） |
| `node tools/preflight.ts --task T-20261125-s2-3-2b-arena-elide-diff --base origin/develop` | 见收尾提交后实测（退出码 `0`） |

### 5. 提交记录

- `fe71dc7d`：`[agy-code] docs(plan): 增补 S2.3-2b 第 0 步设计卡与任务日志……`
- `6aab889e`：`[agy-code] feat(compiler): 实现 Arena 后端两类检查消除开关与差分对抗测试（E41）`
- 收尾文档提交（见 `git log` 末条）：同步设计卡 §11 `file:line` 回填、回测清单 §1、P-35 状态、交接单汇总与本任务日志。

### 6. 没做 / 交接给后续

- 阶段 4 C99 后端的 Arena 检查消除与差分测试（留阶段 4）；
- 抽取共用降级层 `backend/lower/`（留 `S2.6`）；
- 范围外台账 `D261`、`D267`、`D268`、`G-35`～`G-37`（`T14`）及第 1 单验收报告记录的两项偏严观察不触碰。

---

## 返工轮记录（2026-11-25，对照首轮验收报告 §7 两项必改）

首轮验收报告 [`2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md`](../../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md) 确认实现零健全性缺陷，退回补锁两项测试门禁缺口：

### 1. 返工改动（均为根本解决 / 测试补锁，无临时补丁）

| 文件 | 修法性质 | 改动内容 |
| :--- | :---: | :--- |
| `compiler/src/backend/js/arena_elide.ts` | **根本解决（测试变异）** | 新增第 4 个显式故障注入变异 `ignore_cf_merge_and_loop_clear`（`E-M4`），分别在 `WhileStmt`、`walkForStmt` 循环头与 `IfExpr` 分支汇合处跳过 `provenValid.clear()`（真实模式行为零变化） |
| `compiler/tools/arena_elide_diff.ts` | **根本解决（门禁补锁）** | ① 新增 4 条 `FC2-8` 控制流对抗用例（`fc2_8_while_loop_kill` 同 `h07`、`fc2_8_for_loop_kill` 同 `h30`、`fc2_8_if_merge_kill` 同 `h19`、`fc2_8_inner_block_arena_drop` 同 `h21`，`expectOff` 均断言 `Fault("ARENA_STALE_ACCESS")`），并将 `E-M4` 纳入 `MUTANT_CHECKS` 必抓全部 4 例；② 补齐全部 51 条内联与跨模块对抗用例类型标注、消除对无资源值的 `drop`（`E0221`）、修正跨模块入口文件名 `app.jn` 与 `e2e_p1_p2_p5_p8_p10_p11` 作用域退出；③ 新增 `verifyCheckGate` 断言除显式 `CHECK_EXEMPTIONS`（仅 1 条：`t12b_base_default_same` 受基线 `D267` 闭包 `expr?` 语句 `TyCoverageError` 阻挡）外全部 50 条对抗用例通过 `jenny check` 零错误，且例外表禁止陈旧项 |
| `docs/design/specs/tests/regression_catalog.md` | 文档同步 | 更新 `E41` 基线行至返工实测值 |

- **R15 台账更新**：**无需更新台账**（`D267`、`D268` 属基线既有问题，已由首轮验收线登记；本轮未发现新缺陷）。
- **提案状态同步**：P-35 卷首与总表 `README.md` 已于首轮写为 `自检通过，待独立验收`，保持不变。

### 2. 返工提交态实测（`b3ca01bf` 导出副本）

#### A. 验收报告 3 刀撤回变异实测（每刀仅改 `arena_elide.ts` 单点，基于 `git archive b3ca01bf`）

| 刀 | 撤回内容（对应验收报告 §4） | `E41` 实测结果 |
| :-: | :--- | :--- |
| **MB** | `WhileStmt` 循环头不清空，循环体继承前导 `provenValid` | **转红（`exit=1`）**：`fc2_8_while_loop_kill` 报 `OFF=fault(ARENA_STALE_ACCESS) vs ON=violation(UAF)`（1 处分歧） |
| **ME** | `walkForStmt` 循环头不清空，循环体继承前导 `provenValid` | **转红（`exit=1`）**：`fc2_8_for_loop_kill` 报 `OFF=fault(ARENA_STALE_ACCESS) vs ON=violation(UAF)`（1 处分歧） |
| **MD** | `IfExpr` 分支汇合不清空 `provenValid` | **转红（`exit=1`）**：`fc2_8_if_merge_kill` 与 `fc2_8_inner_block_arena_drop` 共 **2 处分歧**（均 `OFF=fault(ARENA_STALE_ACCESS) vs ON=violation(UAF)`） |

#### B. 返工门禁实测汇总

| 门禁 | 实测结果 |
| :--- | :--- |
| `E41`（`node tools/arena_elide_diff.ts`） | **73 例（对抗 51 [check 过检 50 / 例外 1] + 语料正例 22）分歧 0**，访问点 **139**，消除 ① **30（21.6%）** / ② **12（8.6%）**，站点碰撞 **0**；变异自验 **`E-M1` 抓 8 例、`E-M2` 抓 16 例、`E-M3` 抓 13 例、`E-M4` 抓 4 例**；CLI 开关通过 |
| `E-M4` 单变异 CLI（`--mutant=ignore_cf_merge_and_loop_clear`） | 退出码 **`1`（红）**，51 例捕获分歧 **4 例**（4 条 `fc2_8_*` 全命中 `ARENA_STALE_ACCESS` vs `violation(UAF)`） |
| `node tools/regress.ts`（`b3ca01bf` 导出副本） | **41 / 41 项通过**（总耗时 113.3s；`E18` 94 passed、`E19` tsc 0 错误、`E20` 90 passed、`E37` 15/15 一致、`E40` 0 绕过、`E41` 73/73 分歧 0） |
| `node tools/regress.ts --catalog` | 出处 **309** 个 ID，清单 **309** 个 ID，**一致** |
| `python3 docs/tests/patch_census.py`（`b3ca01bf` 对 `origin/develop` `6e0b9fd8`） | 合计 `51 / 21 / 6 / 301（-1）/ 106 / 38 / 9`（仅 `R -1`，其余 `+0`） |
| `node tools/docs_audit.ts` & `node tools/preflight.ts` | 见返工文档提交后实测（失效链接 `0`、`preflight` 退出码 `0`） |

### 3. 返工提交记录

- `b3ca01bf`：`[agy-code] fix(compiler): 返工补锁 E41 控制流防线 FC2-8（含 E-M4 变异）与全量用例过检守卫`
- 返工文档提交（见 `git log` 末条）：更新回测清单 §1、交接单 `## 完成情况汇总（返工）` 与本任务日志。

---

## 需留意事项（告知）

1. **已按 Q1 B1-A 微调 `arena_rt.ts` 中 `elideBorrow: true` 分支**：此前该分支在第 1 单零单测覆盖，现已拆分为“保留入口冲突检查与写检查点、仅跳过 `checkBorrowCap`/侧表登记/`KR`”，并由 `jrt_tests.ts` 第 92 组覆盖全部 6 种原语锁定；默认 `elideBorrow: false` 路径零改动。
2. **第 0 步补充 #1～#4 全部落地**：含用户 `fn drop` 析构钩子（特别覆盖同块 LIFO 声明顺序与子表达式语句末临时值析构）、`prepare`/`emitAccess` 双点站点键碰撞失败关闭、局部借用绑定逃逸白名单，以及 `E41` 仅在默认 `arenaBorrowCap` 下运行。
3. **本单改动 `compiler/tools/regress.ts` 新增 `E41`**，已按实施 SOP §5 在导出副本上跑完 `regress.ts --full --with-cli`（41/41 + E16x 2088×6 差异 0）。
4. **范围外既有台账与观察保持原状**：`D261`、`G-35`～`G-37`（`T14`）及两项检查器偏严观察（`p.get_mut()?.bump()` 报 `E0106`、`p is null` 报 `E0345`）未触碰。

---

## 流程摩擦

无
