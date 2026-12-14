# T-20261209-ref-4a-d393-solver-linear 任务日志与第 0 步设计卡

- **任务**：`Ref-4a`：根治 `solver.ts` 左深二元链 $O(N^3)$ 性能退化并补齐 `E38` 守卫（关闭 [`D393`](../../ledger/compiler.md#d393)）
- **批次 / 分支**：`B-20261209-ref-wave0` 第 5 单 / `orch/T-20261209-ref-4a-d393-solver-linear`
- **基线 `HEAD`**：`38353c8b`（对照基准 `develop`）
- **状态**：🔎 自检通过，待独立验收（实现提交 `96a5a6e3`，返工补锁提交 `4b1f3fd8`，`orchestrator.ts verify` 全量通过）
- **交接单**：[`docs/handoff/T-20261209-ref-4a-d393-solver-linear.md`](../../handoff/T-20261209-ref-4a-d393-solver-linear.md)
- **上位计划**：[`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.5 与附录 A.2-2（明确不含 `D420` / `D302`）
- **台账与复现来源**：[`D393`](../../ledger/compiler.md#d393)、[`2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md`](../../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md)

---

## 1. 现状盘点与实测基线（`HEAD = 38353c8b`）

### 1.1 同机实测基线数据（2026-12-10，Linux `aarch64` 2 核）

使用 [`decl_only.ts`](../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/decl_only.ts) 在 `/tmp` 临时探针上实测（仅测 `lex + parse + coreOf + checkDeclRules`，不含下游所有权检查）：

| 探针形态 | `N = 50` | `N = 100` | `N = 200` | `N = 300` | `N = 900` | 诊断结论 | 实测增长阶 |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| `lit_ok`（`1 + … + 1 -> i64`） | 51ms | 145ms | 1,047ms | 3,475ms | — | `0 诊断` | $\Theta(N^3)$（`200/100=7.22×`，`300/200=3.32× ≈ 1.5^3`） |
| `d03_u8_ovf`（`1 + … + 300 -> u8`） | 23ms | 148ms | 1,052ms | 3,523ms | — | `E0313×1` | $\Theta(N^3)$（`200/100=7.11×`，`300/200=3.35×`） |
| `d02_flt_i32`（`1 + … + 1.5 -> i32`） | 30ms | 143ms | 1,057ms | 3,535ms | — | `E0313×1` | $\Theta(N^3)$（`200/100=7.39×`，`300/200=3.34×`） |
| `d17_fld_err`（`n.next.v + … -> i64`） | 107ms | 602ms | 4,801ms | 16,526ms | — | `E0345×N` | $\Theta(N^3)$（`200/100=7.98×`，`300/200=3.44×`） |
| `lit_shift`（`1 << 1 << … << 1 -> u8`） | — | 71ms | — | 1,477ms | 39,251ms | `0 诊断` | $\Theta(N^3)$（`900/300=26.6× ≈ 3^3`） |
| `vec_err`（`v + … + v`，`v: Vec<i64>`） | — | 35ms | — | 138ms | 1,177ms | `E0339×1` | $\Theta(N^2)$（`900/300=8.53× ≈ 3^2`，`OPAQUE` 不进 `synthMemo`） |
| `d04_and`（`p != null && p > 0 && …`） | — | 27ms | — | 19ms | 49ms | `0 诊断` | 线性级 |
| `d06_or`（`p != null \|\| p > 0 \|\| …`） | — | 13ms | — | 19ms | 43ms | `E0339×N` | 线性级 |
| `d07_shift`（`a << 1 << … << 64`） | — | 6ms | — | 14ms | 16ms | `E0313×1` | 线性级 |

`E38`（`cd compiler && node tools/check_perf_guard.ts`）基线实测（`38353c8b`）：
- `opt16`：CPU **0.56s**（user 0.54s + sys 0.03s，阈值 5.0s；墙钟 0.44s）
- `add500`：CPU **0.71s**（user 0.67s + sys 0.04s，阈值 6.0s；墙钟 0.51s）
- `meth400`：CPU **0.72s**（user 0.69s + sys 0.03s，阈值 12.0s；墙钟 0.53s）

### 1.2 超线性根因全量拆解（9 处叠加放大）

对深度 $N$ 的左深二元链 $B_N = ((((r_0 \oplus_1 r_1) \oplus_2 r_2) \dots) \oplus_N r_N)$，现状存在以下 9 处叠加放大因子：

| # | 位置（`文件:行号`） | 现状行为 | 单层 / 整体复杂度 |
| :-: | :--- | :--- | :--- |
| 1 | `synth.ts:308-310` | `synthOneNode` 仅当 `t !== null && !tyHasOpaque(t)` 时写入 `dc.state.synthMemo`；纯字面量链、未窄化字段链（`d17`）返回 `null`，不支持算符链（`vec_err`）返回 `OPAQUE`，均不入缓存，每次调用 `synth` 重新沿左脊走 $O(k)$ | 单次 `collectIter` 调 $k$ 次 `synthLeaf` $\to O(k^2)$，逐层 $N$ 次 $\to \mathbf{O(N^3)}$ |
| 2 | `solver.ts:830-888` | `unifyTwoFreeVars` 每次合并 `?int`/`?float`/`?null`/`?opt_*` 执行 `dedupVarIds([...numVarsOf(rA), ...numVarsOf(rB)])` 与 `[...kA.nullLeaves, ...kB.nullLeaves]`，单会话内合并 $k$ 个叶子为 $O(k^2)$ | 单会话 $O(k^2)$，逐层 $N$ 次 $\to \mathbf{O(N^3)}$ |
| 3 | `solver.ts:3050,3054,3149-3150` | `checkBinaryExprRules` 对每层 $B_k$ 调用 `solveBinaryOperandsInfer`，每次新开 `SolveSession` 并对整棵左子树 $B_{k-1}$ 重新执行 `solveInferExpr(allowFallback:false)`、`collectExprInfer`（及冲突时再跑 2 次 `solveInferExpr`） | 每层 $O(k)$，逐层 $N$ 次 $\to \mathbf{O(N^2)}$（叠加 #1/#2 为 $O(N^3)$） |
| 4 | `solver.ts:2513-2517` | `collectIter` 处理 `<<`/`>>` 尾迭代直降 `e.left` 而不缓存沿途节点，纯字面量移位链 `lit_shift` 每层重走 $B_{k-1}$ | 逐层 $N$ 次 $\to \mathbf{O(N^2)}$（叠加 #1 为 $O(N^3)$） |
| 5 | `check.ts:698-703,727` | `checkBinaryCompat` 的 `badLitOperand(e.left)` 对每层 $B_k$ 调 `literalOnly(B_{k-1})` 与 `resolveExprType(B_{k-1}, { allowFallback: true })`；`ltBase` 在 `lt === null` 时再调 `resolveExprType` | 每层 $O(k) \to \mathbf{O(N^2)}$ |
| 6 | `check.ts:733` + `unprovable.ts:299-300,174,187` | `d17` 中 `ltF === null` 触发 `assertProvableOperand(B_{k-1})` $\to$ `resolveExprType` + `reportUnprovable` $\to$ `probeRef(B_{k-1})` + `literalOnly(B_{k-1})` + `literalValued(B_{k-1})` 全子树重扫 | 每层 5 次 $O(k) \to \mathbf{O(N^2)}$ |
| 7 | `check.ts:756-770,1382` | `checkBinaryCompat` 中 `literalOnly && scalarLiteralOnly && litFits(e.left, rtF)` 及 `checkBinaryExprRules` 中 `scalarLiteralOnly(e.left)` 逐层重扫整棵左子树 | 每层 $O(k) \to \mathbf{O(N^2)}$ |
| 8 | `context.ts:672-673` | `errReportedAt` 每次构造 `[...dc.ledger.out, ...dc.in.priorDiags]` 拷贝全量诊断数组再线性扫描；在 `d17`/`d06` 产生 $O(N)$ 诊断并由 `pendingUnprovable` 逐条结算时退化为二次 | $N$ 次查询 × $O(D)$ 拷贝扫描 $\to \mathbf{O(N \cdot D)}$ |
| 9 | `context.ts:275-277` | `diag()` 去重线性扫描 `dc.ledger.out`，产生 $N$ 条同文件诊断时退化为 $O(N^2)$ | $N$ 次发射 $\to \mathbf{O(N^2)}$ |

---

## 2. 流水线逐阶段核对与全仓触点矩阵（SOP §4.2 第 2、3 项）

### 2.1 按 `compiler_architecture_guide.md §1` 逐阶段核对

| 阶段 | 核对结论 |
| :--- | :--- |
| 1. 前端解析与门禁（`frontend/`、`syntax/`） | **无变化**。不改 AST 结构、`NON_CHILD_KEYS`、文法或特性门禁。 |
| 2. Core 去糖与名字解析（`core/`、`resolve/`、`module/`） | **无变化**。不改 `BinaryExpr` 字段或 `DeclKey` / `declRefs`。 |
| 3. 中立纯语义层（`sema/`） | **无变化**。不新增任何跨层依赖，`E43` 0 违规。 |
| 4. 静态验证层（`verify/`） | **本单唯一源码落点**：仅修改 `verify/decl_check/` 下的 `context.ts`、`synth.ts`、`solver.ts`、`literals.ts`、`unprovable.ts`、`check.ts`。不新增任何模块级可变状态（`E37` 0 新增）、不新增按裸名索引或平行状态表（所有缓存均严格挂载于单语句 `inSettleExtent` 生命周期的 `dc.state.extentMemo` 或 `dc.cache` 幂等诊断索引，退出即销毁）；`ownership_checker`、`borrow_cfg`、`bounds_prover`、`effect_inferencer`、`arena/`、`gc/` 消费的 `e.ty`/`e.coerce`/`e.inst`/`e.ext` 100% 不变。 |
| 5. 共用降级层（`backend/lower/`） | **无变化**。只消费前端落盘标注，与优化前完全等价。 |
| 6. 双后端与运行时（`backend/js/`、`compiler/runtime/`、`backend/c99/`、`runtime/c99/`） | **无变化**。 |
| 7. 四大真值源与生成物 | **无变化**（`grammar`/`diag`/`attr`/`builtin` 均不改）。 |
| 8. 门禁工具与台账文档 | 改 `compiler/tools/check_perf_guard.ts`（`E38` 新增 2 条深链守卫）、同步 `docs/design/specs/tests/regression_catalog.md`（`E38` 条目说明）、更新 `docs/ledger/compiler.md`（`D393` 状态轨迹追加）。 |

### 2.2 检索命令与全量触点矩阵（命中文件逐一写明“改 / 不改，因为…”）

#### 检索 1：目标符号触点
- **检索目录与命令**：
  ```bash
  grep -rlnE "\b(solveBinaryOperandsInfer|solveInferExpr|collectExprInfer|collectIter|synthSettled|synthMemo|probeSpineMemo|inSettleExtent|errReportedAt|literalOnly|scalarLiteralOnly|literalValued|probeRef)\b" compiler/src/ compiler/tests/ compiler/tools/ | sort
  ```
- **命中 13 个文件逐一判定**：

| 命中文件 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/verify/decl_check/context.ts` | **改** | 在 `DeclCheckState` 新增单字段 `extentMemo: ExtentMemo \| null`（`DeclCheckCtx` 叶字段 26 → 27 ≤ 32）；在 `DeclCheckCache` 新增诊断 span 索引以将 `errReportedAt` 优化至 $O(\log D)$、`diag` 去重优化至 $O(1)$ |
| `compiler/src/verify/decl_check/synth.ts` | **改** | `inSettleExtent` 成对创建/销毁 `extentMemo`；`synthOneNode` 扩展 `synthMemo` 缓存 `null`/`OPAQUE`（限于 `!isProbe && diagBefore === out.length && shellOf(e) === null`）；新增 probe 会话级 `probeSpineMemo` 辅助并在 `finally` 复位 |
| `compiler/src/verify/decl_check/solver.ts` | **改** | ① `unifyTwoFreeVars` 用不可变 $O(1)$ 拼接树 `LeafList<VarId>` + 显式栈 `flattenVarIds` 替换 $O(N^2)$ `dedupVarIds`；② `collectIter` 新增 `allowSummary`（仅探阶段入口开启）+ `BinInferSummary` 自底向上 $O(1)$ 压缩与 `extentMemo.binInfer` 缓存（含算术/位运算与移位 `<<`/`>>`）；③ `withProbe` 复用单会话 `probeSpineMemo` |
| `compiler/src/verify/decl_check/literals.ts` | **改** | 新增 `litFlagsOf(dc, root)` 与 `litFitsWithMask` 接入 `extentMemo.litFlags`，让 `literalOnly` / `scalarLiteralOnly` / `literalValued` / `litFits` 在 `inSettleExtent` 内按节点摊还 $O(1)$（保持 `dc?` 可选向后兼容） |
| `compiler/src/verify/decl_check/unprovable.ts` | **改** | `probeRef` 对非壳 `BinaryExpr` 接入 `extentMemo.probeRef` 自底向上缓存（含 `lastGatedOwner` 还原）；`reportUnprovable` 传 `dc` 给 `literalOnly`/`literalValued` |
| `compiler/src/verify/decl_check/check.ts` | **改** | ① `checkNewExprRules` 在 `opnd.ty` 由未定/占位转为具体时清空 `synthMemo` 与 `extentMemo.binInfer`/`probeRef`；② `checkBinaryCompat` 复用 `litFlags` 加速 `literalOnly`/`scalarLiteralOnly`/`litFits`；③ `checkBinaryExprRules` 仅在 `operand === null` 时才算 `leftNonLitErr`（短路省去冗余全表扫） |
| `compiler/tests/sema/solver_tests.ts` | **改** | 新增 `E47` 单元测试覆盖：① 线性合并 `LeafList` 顺序与去重等价；② `BinInferSummary` 在溢出、浮点混整数、`TypeSetParam`、负字面量、壳嵌套、移位链、字段错链下的精确等价与无重复提交；③ 深链（`N = 900`）纯字面量 / 带错链 / 移位链 / `OPAQUE` 链性能与零爆栈校验 |
| `compiler/src/verify/decl_check/bounds.ts` | **不改** | 仅调用 `errReportedAt`，自动受益于 `context.ts` 索引，无需改调用点 |
| `compiler/src/verify/decl_check/ctfe.ts` | **不改** | 仅调用 `errReportedAt`，自动受益，无需改调用点 |
| `compiler/src/verify/decl_check/decl_rules.ts` | **不改** | 仅调用 `errReportedAt` / `resolveExprType`，接口不变，无需改动 |
| `compiler/src/verify/decl_check/patterns.ts` | **不改** | 仅调用 `literalOnly`（兼容可选 `dc?`）与 `errReportedAt`，不处于二元链热路径 |
| `compiler/tests/spec_corpus/E0347/E0347-N31.jn` | **不改** | 语料注释偶含关键词，本单严禁修改任何既有语料 |
| `compiler/tools/decl_split_manifest.ts` | **不改** | 历史拆分清单工具，非运行时与非 `regress` 路径 |

#### 检索 2：全仓 `BinaryExpr` 构造/消费触点
- **检索目录与命令**：
  ```bash
  grep -rln "BinaryExpr" compiler/src/ | sort
  ```
- **命中 32 个文件逐一判定**：
  - **改（4 个）**：`verify/decl_check/{check.ts,literals.ts,solver.ts,synth.ts}`（已列于检索 1）。
  - **不改（28 个）**：
    - `core/ast.ts`、`frontend/{ast_printer.ts,surface_ast.ts}`、`grammar/production_probes.ts`、`syntax/{feature.ts,errors_propagation/index.ts}`：本单不改 `BinaryExpr` AST 定义与解析；
    - `resolve/resolver.ts`、`sema/{builtins_ast.gen.ts,const_eval.ts,type_subst.ts}`：不改名字解析、内建生成物与常量求值；
    - `verify/decl_check/{call_sig.ts,ctfe.ts,decl_rules.ts,post_inst.ts,type_utils.ts}`：只读 `BinaryExpr` 结构或已落盘 `e.ty`/`e.inst`，接口与不变量不变；
    - `verify/{borrow_cfg/build.ts,bounds_prover.ts,effect_inferencer.ts,gc/gc_cycle_graph.ts,ownership_checker.ts}`：只消费前端落盘的 `e.ty`/`e.coerce`/`e.inst`，本单保证输出 100% 相同；
    - `backend/lower/{cleanup.ts,gc_guards.ts,gc_roots.ts,mono.ts}`、`backend/js/{arena_elide.ts,gen.ts}`、`backend/c99/{emit_expr.ts,emit_stmt.ts}`：只消费前端落盘的 `e.ty`/`e.coerce`/`e.inst`，不改任何降级或代码生成逻辑。

#### 检索 3：门禁与台账配套文件
- **改**：
  - `compiler/tools/check_perf_guard.ts`：新增 2 条动态生成深链探针并支持 `expectCodes` 校验；
  - `docs/design/specs/tests/regression_catalog.md`：同步更新 `E38` 行说明（3 探针 → 5 探针与错误探针期望码口径）；
  - `docs/ledger/compiler.md`：为 `D393` 状态轨迹追加 `→ **已修，待独立验收**`；
  - `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`：实施期追加本单新种子 `847416013`（已核对全局 `docs/tests/fuzz_seeds.json` 与本批次表均未占用）。

---

## 3. 核心算法设计与等价性证明

### 3.1 六项结构改造（改什么）

#### P1：`solver.ts` `unifyTwoFreeVars` $O(1)$ 等价类成员合并（消除单会话 $\Theta(N^2)$）
- 将 `InferVarKind` 中 `numVars` / `nullVars` 的合并从每次拷贝 `dedupVarIds([...A, ...B])` 改为不可变拼接树：
  ```ts
  type VarIdList =
    | { readonly kind: "empty" }
    | { readonly kind: "one"; readonly id: VarId }
    | { readonly kind: "cat"; readonly left: VarIdList; readonly right: VarIdList };
  ```
- 合并 `catVarIds(a, b)` 恒为 **$O(1)$**，零数组拷贝，不可变无别名污染；`nullLeaves` 在全文件仅读取首元素 `[0]`，改为单字段 `firstNullLeaf: Expr`（合并取左先，保持 $O(1)$）。
- 仅在等价类最终绑定或报错收口（`bindNumericClassToFixed`、`bindNullOrOptToFixed`、`unifyFreeWithOther`、`generic_param` 报错、Phase 2c `E0312`）时调用显式栈迭代的 `flattenVarIds(list)`（先压 `right` 再压 `left` + `Set` 去重），保证 **JS 栈深 $O(1)$**、**元素顺序与去重结果与原 `dedupVarIds([...A, ...B])` 逐元素一致**，整会话总展平代价为 **$O(N)$**。

#### P2：`synth.ts` 失败/占位显式记忆化 + 探阶段单会话记忆
- `synthOneNode`（`synth.ts:308`）修改写入条件：当 `!isProbe && dc.state.synthMemo !== null && dc.ledger.out.length === diagBefore && SYNTH_MEMO_KINDS.has(e.kind) && shellOf(e) === null` 时，**无条件写入 `{ env, envSize: env.size, ty: t }`（含 `t === null` 与 `tyHasOpaque(t)`）**。
- **唯一可能改变 `synthRaw` 返回值的反例护栏（`NewExpr`）**：全仓 `grep "\.ty\b" compiler/src/verify/decl_check/synth.ts` 实证 `synthRaw` 仅在 `NewExpr`（`synth.ts:849`）读取子节点的 `.ty`（`e.operand.ty`）。因此：
  - `NewExpr` 继续排除在 `SYNTH_MEMO_KINDS` 之外；
  - `checkNewExprRules`（`check.ts:909-911`）在 `checkRules(dc, e.operand, innerWant, env)` 前后检查 `opnd.ty` 是否从 `undefined`/含 `OPAQUE` 变为具体非占位类型；若是，立即清空 `dc.state.synthMemo` 与 `dc.state.extentMemo?.binInfer` / `probeRef`。
- **探阶段单会话记忆**：在 `solver.ts` 的 `withProbe(dc, fn)` 入口，若 `dc.state.probeSpineMemo === null` 则临时分配 `new Map()` 并在 `finally` 复位为 `null`；探阶段结果只写入 `probeSpineMemo`、绝不写入 `synthMemo`，退出 `withProbe` 即刻丢弃，严格守住 `probeGuard` 与非探阶段 `e.ty`/`e.inst`/`diag` 副作用。

#### P3：`solver.ts` 探阶段 `BinInferSummary` 自底向上 $O(1)$ 压缩缓存（根治逐层重复收集）
- 在 `CollectOpts` 新增 `readonly allowSummary?: boolean`（默认 `false`）：
  - **仅**在全会话运行于 `withProbe` 内的三个只读查询入口开启 `allowSummary: true`：`solveInferExpr`、`solveBinaryOperandsInfer`、`solveRangeEndpointsInfer`；
  - 在需要保留每个叶子精确 `span` 发射真实 `E0313`/`E0345` 诊断的非探阶段会话入口（`solveArrayLitInfer`、`solveShellValueJoin`、`collectProbeInfers` 及直接调 `collectIter` 的单测）保持 **`allowSummary: false`**（结合 P1 + P2 它们本就只收集一次，已是严格 $O(N)$）。
- **摘要结构 `BinInferSummary`（8 种封闭形态 + `uncacheable` 退路）**：
  - `null_res`（`retVal === null`）
  - `errored`（`isSlotErrored === true`）
  - `concrete(ty: TypeExpr)`（完全具体 `!isInferWrapper(r)`）
  - `free_int(cls: IntClassSummary)`：记录等价类内最多 4 个**真实原 AST 叶子规格** `{ minVal, minSpec, maxVal, maxSpec, inexactF32Spec, inexactF64Spec }`（保留 `negLit` 以区分 `-128` 与 `-(128)`）
  - `free_float(repFloatExpr, inexactF32Spec, inexactF64Spec)`：最多 3 个真实叶子（保留 `int ⊔ float` 中不可被 `f32`/`f64` 精确表示的整数叶以守住 `<T: f32 | f64>`）
  - `free_null(firstNullLeaf)`
  - `free_opt_int(firstNullLeaf, cls)`
  - `free_opt_float(firstNullLeaf, repFloatExpr, inexactF32Spec, inexactF64Spec)`
  - `uncacheable`（存在未消解的延迟约束如待定 `Coalesce` 或复合 `InferTuple`/`InferArray`/`InferNullable`/`InferNominal` 时失败关闭退回常规收集）
- **自底向上即时规约与 $O(1)$ 压缩**：
  - 在 `collectIter`（`allowSummary === true`）进入非壳算术/位运算/移位 `BinaryExpr`（`+ - * / % & | ^ << >>`）时，先查 `dc.state.extentMemo.binInfer`：
    - 缓存命中（`env === entry.env && env.size === entry.envSize`，且若 `entry.hintDep === false` 则直接命中，否则需匹配 `hasOuterWant`、`constrainedOnly` 与 `hint` 引用或 `tyNoteKey`）：在当前 `SolveSession s` 内物化为至多 1～4 个 `VarId`（$O(1)$），直接 `mode = "return"`，不再下降子树；
    - 缓存未命中：在帧上记录 `constraintStart = s.constraints.length` 与 `hintDep` 标志；弹出 `binary_right`（或 `binary_shift`）时：
      1. 若 `s.constraints.length > constraintStart`，对 `[constraintStart, s.constraints.length)` 跑局部定点 `runPhase2aRange(s, constraintStart)`；
      2. 对 `binary_right` 当场执行 `unifyJoin(s, l, r, ctx)`（顺序与原 `runPhase2a` Round 0 严格一致：自底向上后序执行）；
      3. 若 `[constraintStart, s.constraints.length)` 全部约束已 `done`（无待定 `Coalesce`/`PeerEq`），从 `retVal` 提取 `BinInferSummary` 并写入 `binInfer` 缓存，同时用物化后的紧凑节点（$\le 4$ 个 `VarId`）替换 `retVal` 向上回传——保证每层 `unifyJoin` 的输入规模恒为 $O(1)$，单次自底向上遍历整条长度 $N$ 链总耗时严格 **$O(N)$**，且一趟填满沿途全部 $B_1 \dots B_N$ 的缓存！
      4. 若存在未完成约束或复合结构 `InferTy`，写 `uncacheable` 并保持原始 `InferTy` 与约束不动（失败关闭，100% 退回原逻辑）。

#### P4：`literals.ts` 位掩码缓存与 `unprovable.ts` `probeRef` 二元链缓存
- 在 `extentMemo.litFlags: Map<object, number>` 缓存节点 9 位位掩码：
  - Bit 0：`literalOnly`；Bit 1：`scalarLiteralOnly`；Bit 2：`literalValued`；
  - Bits 3–8：子树内出现的字面量族集合 `{int, float, string, char, bool, null}`。
- 显式后序栈计算并回填沿途全部节点；`checkBinaryCompat` 中 `litFits(root, other)` 复用 Bits 3–8（仅遍历至多 6 个置位族调用 `literalCompat(dc, other, fam)`），与原逐叶遍历 100% 等价且摊还 **$O(1)$**。
- 在 `extentMemo.probeRef: Map<object, ProbeRefMemoEntry>` 为非壳 `BinaryExpr` 按 `(env, envSize)` 自底向上缓存 `{ verdict, gatedOwner }`（命中 `"gated"` 时同步还原 `dc.state.lastGatedOwner`），消除 `d17` 中 `reportUnprovable -> probeRef` 的 $O(N^2)$ 重扫。

#### P5：`context.ts` 诊断区间索引与 `diag()` span 桶去重
- 在 `dc.cache` 新增幂等索引（不触碰 `dc.ledger`，零 `probeGuard` 干扰）：
  1. `errSpanIdx`：按 `file` 维护非警告级诊断（合并 `dc.in.priorDiags` 与 `dc.ledger.out`）的按起点 `(startLine, startCol)` 升序数组及 `suffixMinEnd`（终点 `(endLine, endCol)` 后缀最小值）。
     - 增量同步：`dc.ledger.out` 仅追加且 `code`/`span` 永不修改；若新增项 `start >= last.start && end >= suffixMinEnd[last]`（左到右非重叠场景如 `d17`/`d06` 恒成立），$O(1)$ 追加无需重排；否则标脏并在下次查询时重排并重算后缀最小值。
     - 查询 `errReportedAt(dc, outer)`：二分找首个 `start >= outer.start` 的下标 $i$，判 `i < m && suffixMinEnd[i] <= outer.end` —— 数学上严格等价于 $\exists d, \text{start}(d) \ge \text{start}(\text{outer}) \land \text{end}(d) \le \text{end}(\text{outer})$，复杂度 **$O(\log D)$**，彻底消除 `[...dc.ledger.out, ...dc.in.priorDiags]` 数组拷贝。
  2. `diagSpanBuckets`：按 `file:startLine:startCol:endLine:endCol` 存 `dc.ledger.out` 下标列表，`diag()` 去重仅比对同精确 span 的下标并实时读取 `dc.ledger.out[idx]!.message`（对 `check.ts:533/1811` 追加 `arenaShadowHint` 完全免疫），复杂度 **$O(1)$**。
- `check.ts:1386`：`leftNonLitErr` 移入 `operand ?? (...)` 右侧短路计算，仅在 `operand === null` 时扫描。

#### P6：`E38`（`compiler/tools/check_perf_guard.ts`）新增两条常驻性能锁
- 为 `Probe` 增加可选字段 `readonly expectCodes?: readonly string[]`（默认缺省 = 要求退出码 0 零诊断，既有 3 条探针语义完全不变）：
  - 当 `expectCodes` 非空时：要求退出码非 0、输出中无 `RangeError` / 内部错误，且每个期望诊断码均出现在 `stdout + stderr` 中（失败关闭：防误放行或栈溢出蒙混）；同时仍照常通过 preload 读取 `process.resourceUsage()` 校验进程自身 CPU 时间。
- 新增 2 条代码动态生成探针（不入库静态大 `.jn` 文件，严守验收 SOP §3）：
  1. **`lit_u8_ovf450`**：`fn f() -> u8 { return ${Array(450).fill("1").join(" + ")} + 300 }\n${MAIN}`，`expectCodes: ["E0313"]`，**目标 CPU 阈值 `5.0s`**（基线估算 $\approx 3.52 \times (450/300)^3 \approx 12\text{s}+$ CPU，撤回必超阈值变红；优化后目标值（待实测）< 1.0s CPU，且 451 项远低于下游 `ownership_checker` 946 项栈上限）。
  2. **`err_field300`**：`struct N { next: N?, v: i64 }\nfn f(n: N) -> i64 { return ${Array(300).fill("n.next.v").join(" + ")} }\n${MAIN}`，`expectCodes: ["E0345"]`，**目标 CPU 阈值 `6.0s`**（基线实测 `decl_only` 已达 16.5s、含 CLI ~17s+ CPU，撤回必超阈值变红；优化后目标值（待实测）< 1.2s CPU）。
- 实施期在有缓存 / 无编译缓存冷启两种口径下实测标定阈值并做撤回变异确认 2/2 必红，同时更新 `docs/design/specs/tests/regression_catalog.md` `E38` 说明行。

### 3.2 复杂度上界分析

| 探针 / 链形态 | 优化前 | 优化后（目标上界） | 关键消解支柱 |
| :--- | :---: | :---: | :--- |
| 纯字面量合法链 `1 + … + 1` | $\Theta(N^3)$ | **$O(N)$** | P1 + P2 + P3 + P4 |
| 纯字面量溢出链 `d03`（`… + 300 -> u8`） | $\Theta(N^3)$ | **$O(N)$** | P1 + P2 + P3 + P4 |
| 纯字面量浮混整链 `d02`（`… + 1.5 -> i32`） | $\Theta(N^3)$ | **$O(N)$** | P1 + P2 + P3 + P4 |
| 带错字段链 `d17`（`n.next.v + …`） | $\Theta(N^3)$ | **$O(N \log N)$**（实际近线性） | P2 + P3 + P4 + P5 |
| 纯字面量移位链 `lit_shift`（`1 << 1 << …`） | $\Theta(N^3)$ | **$O(N)$** | P2 + P3 + P4 |
| 禁算符占位链 `vec_err`（`v + … + v`） | $\Theta(N^2)$ | **$O(N)$** | P2 |
| 带壳嵌套链 `(if c { 1 } else { 2 }) + 1 + …` | $\Theta(N^3)$ | **$O(N)$** | P1 + P2 + P3（按 `(hasOuterWant, hint)` 命中）+ P4 |
| 混合链 `1 + … + a` / `a + … + 1` | $\Theta(N^3)$ / $O(N)$ | **$O(N)$** | P1 + P2 + P3 + P4 |

### 3.3 100% 行为等价性证明（诊断码 / 位置 / `e.ty` / `e.coerce` / `e.inst`）

1. **所有真实诊断发射与 AST 写入仍在原唯一路径执行**：
   - `solveBinaryOperandsInfer` 与 `solveInferExpr` 本就在 `withProbe` 内运行，不发射任何诊断、不写任何 `e.ty`/`e.coerce`/`e.inst`；它们只向 `checkBinaryExprRules` 与 `checkBinaryCompat` 返回 `TypeExpr | null`。
   - 全部叶子范围校验 `E0313`（`litRangeCheck` / `negLitRangeCheck`）、类型不兼容 `E0345`、缺算符 `E0339`、未窄化 `E0345`、隐式转换 `e.coerce`、算符注解 `e.inst.binop` 与节点 `e.ty` 仍由 `checkBinaryExprRules` / `checkRulesAt` / `leafCompat` 按原自顶向下栈顺序逐节点执行，因此**诊断码、诊断位置、消息、条数与 `e.ty`/`e.coerce`/`e.inst` 100% 保持原样**。
2. **`BinInferSummary` 在探阶段（`allowSummary === true`）的观测等价性**：
   - 逐分支核查 `bindNumericVarToFixed`（`solver.ts:613-717`）与 `checkTypeSetLit`（`solver.ts:532-606`）：在探阶段（`diag` 为空操作）下，对任意目标类型 `fixedS`（标量整型、浮点、可空、`Result`、类型集约束形参 `T: A | B`、`dyn`、名义类型）：
     - `?int` 等价类绑定返回 `true` 当且仅当：① 对所有整型候选 $lo \le \min_i v_i \land \max_i v_i \le hi$；② 对 `f32`/`f64` 候选全员满足 `exactInFloat(v_i, sn)`；③ 对非数值候选满足 `literalCompatCo(dc, ce, "int") !== null`。最多 4 个代表叶 `{minSpec, maxSpec, inexactF32Spec, inexactF64Spec}` 充要刻画全部 3 条判据，与保留全部 $k$ 个叶子布尔结果严格恒等。
     - `?float` 等价类在 `bindNumericVarToFixed` / `checkTypeSetLit` 中对浮点叶不读取具体浮点数值（仅判 `ik.tag === "float"`），对合并进来的整数字面量叶仅检验 `exactInFloat(v, "f32"/"f64")`，故 `{repFloatExpr, inexactF32Spec, inexactF64Spec}` 严格充要。
     - `?null` / `?opt_int` / `?opt_float` 的可空性、`hasNaturalType === false` 门控与绑定结果仅取决于是否存在 `null` 成员及内层数值等价类的充要代表叶。
     - `negLit`（`-128` vs `-(128)`）：代表叶直接保存原 `IntLitSpec { litExpr, negLit? }`，与 `freshIntVar` 行为逐字节一致。
   - **控制流壳嵌套与 `hint` 敏感性**：当子表达式含 `shellOf !== null`、非数值 `LiteralExpr`、`TupleExpr`、`ArrayLitExpr` 或区间 `..`/`..=` 时标记 `hintDep = true`，缓存按 `(env, envSize, hasOuterWant, constrainedOnly, hint)` 严格区分键；且仅当 `constraintStart..constraints.length` 全部约束已 `done` 时才产出摘要，存在待定 `Coalesce` 等延迟约束时记 `uncacheable` 原样退回常规 `collectIter`。
3. **非探阶段诊断会话（`solveArrayLitInfer`、`solveShellValueJoin`）零损失**：
   - 保持 `allowSummary: false`，保留全部原始叶子 `VarId` 与精确 `span`；P1 的 `VarIdList` 显式栈展平严格保持原左到右顺序与去重，保证多叶子 `E0313`/`E0345` 诊断位置、顺序、条数 100% 一致。
4. **`synthMemo` 缓存 `null`/`OPAQUE` 的等价性**：
   - 仅在 `!isProbe && dc.ledger.out.length === diagBefore && SYNTH_MEMO_KINDS.has(e.kind) && shellOf(e) === null` 时写入；首次非探调用已完整执行 `effect()`（写 `e.ty`/`e.inst` 并通知 `tyWriteAudit`）；唯一读取子节点 `.ty` 的 `NewExpr` 已设精准失效护栏；不同作用域切换 `env` 时由 `hit.env === env && hit.envSize === env.size` 隔离。

### 3.4 明确不做什么

- **不触碰 [`D420`](../../ledger/compiler.md#d420) / [`D302`](../../ledger/compiler.md#d302)**（多态递归结构体/实例化上限属新增拒绝的语言规则变更，已由计划附录 A.2-2 明确排除出本单）；
- 不修改任何现有诊断码、诊断消息、修复建议或语料期望值（`impact_scan` 四类差异必须全为 `0`）；
- 不修改 `ownership_checker.ts` / `borrow_cfg/` 的递归上限（下游 CLI 深度上限不属 `D393` 范围）；
- 不新增任何模块级可变状态（`E37` 0 新增），不新增 `patch_census` `S/F/T/R/W/K/G`（预计 7 项全 `+0`；`DeclCheckCtx` 叶字段 `26 → 27 ≤ 32`）。

### 3.5 新种子 `fuzz` 规划

- 按本批次号段 `[847416000, 847417000)`，[`docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`](../../orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json) 已用至 `847416012`，全局 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json) 无冲突。
- 实施阶段拟领用 **`847416013`** 追加进本批次 `fuzz_seeds.json`（`phase: "IMPLEMENTING"`），运行 `node tools/fuzz.ts --n 3000 --seed 847416013 --show 0`，严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

## 4. 必做失败关闭防线清单（按 AST 消费点系统清点，SOP §4.2 第 4 项）

| 编号 | AST 消费点 / 边界 | 失败关闭防线要求 | 违反时的结果 / 门禁锁 |
| :-: | :--- | :--- | :--- |
| **`FC-R4A-1`** | `BinaryExpr`（`+ - * / % & \| ^ << >>`）在 `collectIter` 中汇总 | 仅当 `allowSummary === true && probing() && dc.state.extentMemo !== null` 且 `[constraintStart, s.constraints.length)` 全部约束 `done` 且结果属于 8 种标量/空/具体/错态时才缓存摘要；任何未定延迟约束（如待定 `Coalesce`）或复合 `InferTuple`/`InferArray`/`InferNullable`/`InferNominal` 一律标 `uncacheable` 退回常规收集，绝不静默丢约束 | 防漏报 `E0312`/`E0313`/`E0345`；由 `E47` 与 `E16` 锁死 |
| **`FC-R4A-2`** | `ArrayLitExpr` / `IfExpr` / `MatchExpr` 经 `solveArrayLitInfer` / `solveShellValueJoin` 消费嵌套二元链 | 两个非探诊断入口显式保持 `allowSummary: false`，禁止使用压缩摘要，确保数组/分支臂内多处溢出或浮混整叶子保留各自精确 `span` | 防少报或错位 `E0313`/`E0345`；`E47` 补多叶子诊断位置测试 |
| **`FC-R4A-3`** | `IfExpr` / `MatchExpr` / `CatchExpr` / `BinaryExpr("??")` 壳作为二元链操作数 | 壳节点在 `collectIter` 强制标记 `hintDep = true`，`binInfer` 缓存键严格区分 `(env, envSize, hasOuterWant, constrainedOnly, hint)`；`BinaryExpr("??")` 排除于 `synthMemo` 缓存之外 | 防无外层 `want` 与有外层 `want` 的 `if` 规则 `N.2` 串味；`E16` + `E47` 锁死 |
| **`FC-R4A-4`** | `LiteralExpr`（`int`/`float`）与负号 `UnaryExpr("-")`（`-128` vs `-(128)`）在 `IntClassSummary` 中压缩 | 代表叶完整保留 `IntLitSpec { litExpr, negLit? }` 与 `inexactF32Spec`/`inexactF64Spec`；对任何 `intLitValue(raw) === null` 的异常字面量退回 `uncacheable` | 防 `i8` 边界 `-128`/`-(128)` 与 `<T: u8 \| u16>` / `<T: f32 \| f64>` 误放行；`E47` 锁死 |
| **`FC-R4A-5`** | `NewExpr` 子表达式在 `checkNewExprRules` 中获得具体 `opnd.ty` | `checkNewExprRules` 检测到 `opnd.ty` 由未定/占位转为具体时，立即清空 `synthMemo` 与 `extentMemo.binInfer`/`probeRef`，防旧 `null`/`OPAQUE` 缓存遮蔽新定型 | 防 `new heap Vec.new()` 等后续 `synth` 读到陈旧占位；`E16` + `E36` 锁死 |
| **`FC-R4A-6`** | 探阶段（`withProbe` / `probeType`）与非探阶段隔离 | 探阶段只写 `probeSpineMemo`（退出 `withProbe` 经 `finally` 立即销毁），严禁写入 `synthMemo`；`synthMemo` 与 `extentMemo` 在 `inSettleExtent` 退出 `finally` 全量置 `null` | `probeSelfCheck` / `probeGuard` 0 违例、`E36` 写入冲突 = 0、`E37` 0 新增模块状态 |
| **`FC-R4A-7`** | `UnaryExpr` / `CastExpr` / `BinaryExpr` / `TupleExpr` / `ArrayLitExpr` / `IfExpr` / `MatchExpr` 经 `litFlags` 消费 | `litFlagsOf` 严格按 AST 节点种类显式穷举（与原 `literalOnly`/`scalarLiteralOnly`/`literalValued`/`litFits` 逐分支等价），未识别节点默认返回 `0`（非字面量，失败关闭） | 防非字面量误走字面量早退漏报 `E0345`/`E0348` |
| **`FC-R4A-8`** | `FieldExpr` / `CallExpr` / `IndexExpr` / `BinaryExpr` 经 `probeRef` 归因 | `probeRefMemo` 仅缓存非壳 `BinaryExpr` 且同步保存/还原 `lastGatedOwner`；含作用域切换节点（`ClosureExpr` 等）不跨 `env` 命中 | 防 `gated` 归因丢主或误滑入 `external` 放行（`E34` 锁死） |
| **`FC-R4A-9`** | `Stmt` / `Expr` 诊断抑制（`errReportedAt` / `diag` 去重） | `errReportedAt` 索引合并 `dc.in.priorDiags` 与 `dc.ledger.out`、忽略 `W*` 警告，按 `(line, col)` 精确比较（不打包易溢出的整型）；`diag()` 桶去重实时读 `dc.ledger.out[idx]!.message` | 防误抑制真实错误或漏去重导致诊断条数变化；`impact_scan` 全 0 锁死 |
| **`FC-R4A-10`** | `E38`（`check_perf_guard.ts`）错误深链守卫 | 带 `expectCodes` 的探针必须同时满足：① 进程退出码非 0；② 输出不含 `RangeError`/内部错误；③ 每个期望诊断码均出现；④ 进程 CPU 时间 $\le$ 阈值。任一不满足即判红 | 防优化破坏报错或爆栈被误判通过；撤回变异 2/2 必红 |

---

## 5. 探针维度、性能对拍与撤回变异计划

1. **五维等价探针（进 `E47` `solver_tests.ts` 及本地对照验证）**：
   - 维度 1（本作用域直写）：纯字面量合法链 `1 + … + 1`、`d03`（`u8` 溢出 `E0313`）、`d02`（浮混整 `E0313`）、`-128` vs `-(128)` 边界、`lit_shift`（`1 << 1 << …`）、`vec_err`（`OPAQUE` 链）、`d17`（未窄化字段错链）、`[a, 1 + 1.5 + 2.5]` 多叶诊断保留、混合 `1 + … + a`；
   - 维度 2（成员导入与类型别名）：`type Byte = u8` 别名期望下的深链溢出与浮点混入；
   - 维度 3（模块限定路径）：`std.math` 调用混入左深字面量链；
   - 维度 4（局部窄化与遮蔽同构）：`if n.next != null { n.next.v + … }` vs 未窄化 `n.next.v + …`（`d16`/`d17` 成对对照）；
   - 维度 5（泛型 `TypeSetParam` + 控制流壳嵌套 + `NewExpr`）：`fn f<T: u8 | u16>() -> T { return 1 + … + 300 }`、`fn f<T: f32 | f64>() -> T { return 16777217 + 1.0 + … }`、`(if c { 1 } else { 2 }) + 1 + … + 300`、`(if c { null } else { 1 }) + …`、`(null ?? 1) + …`、`new heap Vec.new()`。
2. **同机前后耗时对拍（导出副本 vs 本单）**：
   - 复测 `lit_ok`、`d02`、`d03`、`d17`、`lit_shift`、`vec_err` 在 `N = 50 / 100 / 200 / 300 / 900` 下的 `decl_only` 耗时，核对优化前后诊断码、行号、列号与 `e.ty` 100% 一致，确认 `N = 900` 均降至线性亚秒级且零爆栈。
3. **撤回变异计划（`/tmp` 导出副本，至少 2 刀）**：
   - **M1**：关闭 `BinInferSummary` 缓存 + 恢复 `synthMemo` 拒缓存 `null`/`OPAQUE` → `E38` 新增 2 条深链守卫（`lit_u8_ovf450`、`err_field300`）必超 CPU 阈值变红；
   - **M2**：撤回 `probeSpineMemo` 退出清理或让探阶段直写 `synthMemo`（或撤回 `E36` 重复提交保护 / `allowSummary` 对 `solveArrayLitInfer` 的隔离）→ 对应 `E47` / `E36` / `probeSelfCheck` 精准变红。

---

## 6. 影响面预测（`impact-predict`）

本单为纯算法复杂度优化，严禁改变任何诊断码、诊断位置、诊断条数或类型推导结论：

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

1. **`E38` 新增 2 条探针的规格与 `regression_catalog.md` 同步**（依据：交接单“要做什么”第 2 条与 `D393` 关闭条件）：
   - 拟在 `compiler/tools/check_perf_guard.ts` 为 `Probe` 增加 `expectCodes?: readonly string[]`，动态生成 `lit_u8_ovf450`（`N=450`，期望 `E0313`，目标 CPU 阈值 `5.0s`；选 `N=450` 而非 `300` 是因同机基线 `N=300` 仅 ~4.0s CPU，选 `N=450` 使基线 ~12s+ CPU，相对保守阈值具备 >2× 稳定阻断力且远低于下游 946 项栈上限）与 `err_field300`（`N=300`，期望 `E0345`，目标 CPU 阈值 `6.0s`，基线 ~17s+ CPU），并同步更新 `docs/design/specs/tests/regression_catalog.md` `E38` 一行的探针数量与错误探针校验说明。请核对线确认该规格与目录同步无异议。
2. **探阶段压缩边界 `allowSummary` 的划分**（依据：交接单“纯算法复杂度优化、诊断码/位置/e.ty 100% 等价”）：
   - `BinInferSummary` 仅在全会话处于 `withProbe` 的只读入口（`solveInferExpr`、`solveBinaryOperandsInfer`、`solveRangeEndpointsInfer`）开启 `allowSummary: true`，而在向 `dc.ledger.out` 发射真实多叶诊断的 `solveArrayLitInfer`、`solveShellValueJoin` 保持 `allowSummary: false`（后者靠 P1 `VarIdList` + P2 `synthMemo` 已达严格 $O(N)$ 且完整保留每片叶子的 `span`）。请核对线确认此边界划分无遗漏。

---

## 需留意事项（告知）

1. **同根超线性路径一并根治**：除 `d02`/`d03`/`d17`/纯字面量加法链外，纯字面量移位链 `lit_shift`（`1 << 1 << …`，基线 `N=900` 39,251ms）与禁算符占位链 `vec_err`（`v + … + v`，基线 `N=900` 1,177ms）均属同一根因，已由 P2/P3 一并压至 18ms / 20ms，不扩范围、零语义变化。
2. **`E38` 报错探针用 `--ai-json` 临时文件防管道截断**：`err_field300` 产生 300 条带源码下划线渲染的文本诊断（>2MB），在 `jenny.ts` 调 `process.exit(1)` 时管道 stderr 会提前截断；`check_perf_guard.ts` 改为对带 `expectCodes` 探针传 `--ai-json` 并将子进程 stdout 重定向至临时常规文件再做精确诊断多重集比对（`lit_u8_ovf450` 精确 `E0313_LITERAL_OUT_OF_RANGE×1`、`err_field300` 精确 `E0345_TYPE_MISMATCH×300`），100% 稳定无截断。
3. **`DeclCheckCtx` 叶字段计数更正（响应核对补充 #5）**：两项诊断索引已合并为单字段 `dc.cache.diagIdx: DiagIndexCache`，`DeclCheckCtx` 叶字段为 `in(13) + ledger(4) + state(8) + cache(3) = 28 <= 32`（原设计卡误写为 `27`）。
4. **`patch_census` 唯一 +1 说明**：`verify/decl_check/literals.ts` `S` 列 `1 → 2（+1）` 为新增显式后序栈位掩码器 `litFlagsOf` 消除字面量深链二次重扫所致；其余 `F/T/R/W/K/G` 全 `+0`。
5. **新种子与台账同步**：已从本批次 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json` 领用并登记 `847416013`（`phase: "IMPLEMENTING"`，未触碰全局 `docs/tests/fuzz_seeds.json`）；[`docs/ledger/compiler.md`](../../ledger/compiler.md#d393) `D393` 状态轨迹已追加 `已修，待独立验收`；[`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) 已同步更新 `E38`（3→5 探针）与 `E47`（46→51 项）。

---

## 流程摩擦

无。

---

## 7. 实施阶段记录（2026-12-09，`agy-code`）

### 7.1 改动汇总与修法性质（全部为根本解决，零临时补丁）

| 支柱 | 改动文件 | 改动内容 | 修法性质 |
| :-: | :--- | :--- | :-: |
| **P1** | [`compiler/src/verify/decl_check/solver.ts`](../../../compiler/src/verify/decl_check/solver.ts) | `VarIdList` 不可变 $O(1)$ 拼接树 + 显式栈 `flattenVarIds` 替代 `dedupVarIds([...A, ...B])`；`firstNullLeaf` 替代 `nullLeaves` 数组拷贝 | 根本解决 |
| **P2** | [`compiler/src/verify/decl_check/context.ts`](../../../compiler/src/verify/decl_check/context.ts)、[`synth.ts`](../../../compiler/src/verify/decl_check/synth.ts)、[`solver.ts`](../../../compiler/src/verify/decl_check/solver.ts)、[`check.ts`](../../../compiler/src/verify/decl_check/check.ts) | `inSettleExtent` 生命周期内创建/销毁 `dc.state.extentMemo`；`synthOneNode` 对 `!isProbe && diagBefore === out.length && SYNTH_MEMO_KINDS && shellOf === null` 缓存 `null`/`OPAQUE`；`withProbe` 维护会话级 `probeSpineMemo` 并在 `finally` 复位；`checkNewExprRules` 落盘 `FC-R4A-5` 缓存失效护栏 | 根本解决 |
| **P3** | [`compiler/src/verify/decl_check/context.ts`](../../../compiler/src/verify/decl_check/context.ts)、[`solver.ts`](../../../compiler/src/verify/decl_check/solver.ts) | `SolveSession.summaryUsed` 与 4 处 `FC-R4A-1` 逃逸断言；`runPhase2aRange`；`extentMemo.binInfer` 自底向上 `BinInferSummary` 压缩与 $O(1)$ 物化；仅 `solveInferExpr` / `solveBinaryOperandsInfer` / `solveRangeEndpointsInfer` 开启 `allowSummary: true`，`solveArrayLitInfer` / `solveShellValueJoin` / `collectProbeInfers` / 直接调用 `collectIter` 保持 `false` | 根本解决 |
| **P4** | [`compiler/src/verify/decl_check/literals.ts`](../../../compiler/src/verify/decl_check/literals.ts)、[`check.ts`](../../../compiler/src/verify/decl_check/check.ts)、[`unprovable.ts`](../../../compiler/src/verify/decl_check/unprovable.ts) | 显式后序栈 9 位字面量位掩码 `litFlagsOf` 接入 `extentMemo.litFlags`，提供 `litFitsScalar` 与带可选 `dc?` 的 `literalOnly` / `scalarLiteralOnly` / `literalValued` | 根本解决 |
| **P5** | [`compiler/src/verify/decl_check/unprovable.ts`](../../../compiler/src/verify/decl_check/unprovable.ts) | `probeRef` 对非壳 `BinaryExpr` 链自底向上计算并缓存至 `extentMemo.probeRef`（含 `lastGatedOwner` 还原） | 根本解决 |
| **P6** | [`compiler/src/verify/decl_check/context.ts`](../../../compiler/src/verify/decl_check/context.ts)、[`check.ts`](../../../compiler/src/verify/decl_check/check.ts) | `dc.cache.diagIdx` 单字段合并按文件起点升序+终点后缀最小值 $O(\log D)$ 索引（`errReportedAt`）与精确 span 桶 $O(1)$ 去重（`diag()`）；`leftNonLitErr` 短路至 `operand === null` 后执行 | 根本解决 |
| **E38** | [`compiler/tools/check_perf_guard.ts`](../../../compiler/tools/check_perf_guard.ts) | `Probe` 新增 `expectCodes`（精确诊断多重集 + `--ai-json` 临时文件防截断 + 异常拦截）；动态生成 `lit_u8_ovf450`（5.0s，`E0313_LITERAL_OUT_OF_RANGE×1`）与 `err_field300`（6.0s，`E0345_TYPE_MISMATCH×300`） | 根本解决 |
| **E47** | [`compiler/tests/sema/solver_tests.ts`](../../../compiler/tests/sema/solver_tests.ts) | 新增 Tests 47–51（P1 `VarIdList`、FC-R4A-1 断言、FC-R4A-2/4、FC-R4A-5 `NewExpr` 护栏、五维 `N=900` 深链等价与零爆栈，无耗时阈值硬编码） | 根本解决 |
| **配套** | [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)、[`docs/ledger/compiler.md`](../../ledger/compiler.md)、[`docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`](../../orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json) | 同步 `E38` / `E47` 基线、`D393` 状态轨迹追加 `已修，待独立验收`、本批次登记 `847416013` | 配套同步 |

### 7.2 响应第 0 步核对补充（7 项逐条闭环）

1. **E38 新探针规格**：采用精确诊断多重集校验（`lit_u8_ovf450` 仅允许 `E0313_LITERAL_OUT_OF_RANGE×1`，`err_field300` 仅允许 `E0345_TYPE_MISMATCH×300`；原 3 条仍要求退出码 0 零诊断）；`lit_u8_ovf450` 取 `N=450` 因基线 `N=300` 仅约 4.0s CPU，取 `N=450` 使基线达 `12.04s` CPU（对 5.0s 保守阈值有 >2.4× 阻断力且远低于下游 946 项递归上限）。有缓存 / 无缓存冷启双口径实测见 §8.2。
2. **`allowSummary` 边界与 `FC-R4A-1` 断言**：仅 `solveInferExpr` / `solveBinaryOperandsInfer` / `solveRangeEndpointsInfer` 传 `allowSummary: true`；`solveArrayLitInfer` / `solveShellValueJoin` / `collectProbeInfers` / 直接调用 `collectIter` 默认 `false`；4 处断言（`solver.ts:1885, 2075, 2554, 3351`）硬阻断任何 `allowSummary` / `summaryUsed` 逃逸出 `withProbe` 或进入 `solveSession` / `commitSession` / `collectProbeInfers`。
3. **P2 传递读点全量检索证据**：
   - 检索命令：`grep -rnE "\.(ty|inst|coerce|ext)\b" compiler/src/verify/decl_check/ compiler/src/verify/arena/arena_typing.ts compiler/src/verify/gc/gc_typing.ts | grep -vE "^\S+:[0-9]+:\s*//" | grep -vE "\.ty\s*=|\.inst\s*=|\.coerce\s*=|\.ext\s*="`
   - 逐文件核查 `synthRaw` 全部传递调用图（`synth.ts`, `call_sig.ts`, `operators.ts`, `compat.ts`, `member_access.ts`, `bounds.ts`, `ctfe.ts`, `literals.ts`, `solver.ts`, `type_utils.ts`, `decl_index.ts`, `arena_typing.ts`, `gc_typing.ts`）：
     - `synth.ts:849`（`NewExpr` 读 `e.operand.ty`）：**唯一读取任意 AST 表达式已落盘 `.ty` 的路径** → 已由 `FC-R4A-5`（`check.ts:903-908`）保护并有单测 #50 与撤回变异 M3 锁死。
     - `call_sig.ts` / `operators.ts` / `member_access.ts` / `bounds.ts` / `ctfe.ts` / `arena_typing.ts` / `gc_typing.ts`：命中全部为 `BuiltinParam.ty`、`UnaryOpRes.ty`、`recv.ty`、`ConstVal.ty`、`VarState.ty`、`TypeField.ty`、`InstSig` 结构字段或非 `synthRaw` 调用的 `post_inst`/`check`/`decl_rules`/`unprovable`，无任何读取任意子 `Expr` `.ty/.inst/.coerce/.ext` 的路径。
4. **`e.ty`/`e.coerce`/`e.inst` 逐节点对拍**：已跑 `solver_diff.ts` 全 7 集 + 26 条自定义探针（C-4 `m01`–`m13`、`d02`/`d03`/`d17`、设计卡 §5 五维探针），差异全 `0`（详表见 §8.3）。
5. **`DeclCheckCtx` 叶字段数**：两诊断索引合并为单字段 `cache.diagIdx`，实测 `in(13) + ledger(4) + state(8) + cache(3) = 28 <= 32`（`context.ts:36-184`）。
6. **`E47` 单测口径**：Tests 47–51 均无任何墙钟/CPU 阈值断言，性能守卫全部收口于 `E38`，同步更新 `regression_catalog.md` `E47` 行。
7. **撤回变异补刀**：补全 `FC-R4A-5` 单测 #50 与撤回变异 M3（见 §8.5），共 3 刀 3 / 3 精准变红。

### 7.3 `FC-R4A-1` ~ `FC-R4A-10` 逐号落盘核对表

| 编号 | 落盘位置（`文件:行号`） | 核对结论 |
| :-: | :--- | :--- |
| **`FC-R4A-1`** | `solver.ts:274, 1885-1887, 2075-2077, 2553-2556, 2594-2605, 2871-2879, 3351-3353` | 4 处逃逸断言 + 仅全约束 `done` 且属 8 态才缓存，余标 `uncacheable` |
| **`FC-R4A-2`** | `solver.ts:3698, 3772`（`solveArrayLitInfer` / `solveShellValueJoin` 默认 `allowSummary: false`） | 非探多叶诊断保留全部叶子 `span`，E47 #49 锁定 |
| **`FC-R4A-3`** | `solver.ts:2405-2459`（按 `env, envSize, hasOuterWant, constrainedOnly, hint` 区分）；`synth.ts:310-313`（`shellOf(e) === null`） | 控制流壳与 `??` 严格隔离，防规则 `N.2` 串味 |
| **`FC-R4A-4`** | `solver.ts:2233-2395`（`IntLitSpec { litExpr, negLit? }` + `inexactF32Spec`/`inexactF64Spec`；`intLitValue === null` 退回 `uncacheable`） | `-128`/`-(128)` 与类型集边界 100% 等价，E47 #49 锁定 |
| **`FC-R4A-5`** | `check.ts:903-908`（`checkNewExprRules` 在 `opnd.ty` 由未定/占位转为具体时清空 `synthMemo` 与 `extentMemo.binInfer`/`probeRef`） | E47 #50 + 撤回变异 M3 锁定 |
| **`FC-R4A-6`** | `synth.ts:198-211`（`inSettleExtent` `finally` 置空 `extentMemo`）；`solver.ts:2220-2231`（`withProbe` `finally` 置空 `probeSpineMemo`） | `E36` 0 冲突、`E37` 0 新增模块状态 |
| **`FC-R4A-7`** | `literals.ts:245-361`（显式后序栈 9 位掩码 `litFlagsOf`，未识别节点返回 `0`） | `check.ts:756` / `unprovable.ts` 复用，无漏报 |
| **`FC-R4A-8`** | `unprovable.ts:59-103`（`probeRef` 仅缓存非壳 `BinaryExpr` 并还原 `lastGatedOwner`） | `E34` 全通过，`solver_diff` 0 差异 |
| **`FC-R4A-9`** | `context.ts:348-395, 811-890`（`diagIdx` 合并 `priorDiags`+`out`、忽略 `W*`、精确 `(line, col)` 比较、桶去重实时读 `message`） | `impact_scan` 四类差异全 0 |
| **`FC-R4A-10`** | `compiler/tools/check_perf_guard.ts`（`expectCodes` 强制非零退出 + 无 `RangeError` + `--ai-json` 精确多重集 + CPU 阈值） | `E38` 5/5 通过，撤回变异 M1 精准变红 |

---

## 8. 验证与实测数据汇总（提交态 `96a5a6e3`）

### 8.1 同机前后 `decl_only.ts` 耗时对拍（优化前 `38353c8b` vs 优化后 `96a5a6e3`）

| 探针形态 | `N = 50`（前→后） | `N = 100`（前→后） | `N = 200`（前→后） | `N = 300`（前→后） | `N = 900`（前→后） | 诊断结论（前后一致） |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `lit_ok`（`1 + … + 1 -> i64`） | `51ms → 18ms` | `145ms → 7ms` | `1,047ms → 9ms` | `3,475ms → 19ms` | `— → 25ms` | `0 诊断` |
| `d03_u8_ovf`（`1 + … + 300 -> u8`） | `23ms → 6ms` | `148ms → 6ms` | `1,052ms → 16ms` | `3,523ms → 8ms` | `191,000ms(C-4) → 18ms` | `E0313×1` |
| `d02_flt_i32`（`1 + … + 1.5 -> i32`） | `30ms → 5ms` | `143ms → 5ms` | `1,057ms → 7ms` | `3,535ms → 7ms` | `227,000ms(C-4) → 22ms` | `E0313×1` |
| `d17_fld_err`（`n.next.v + … -> i64`） | `107ms → 9ms` | `602ms → 8ms` | `4,801ms → 12ms` | `16,526ms → 15ms` | `951,000ms(C-4) → 36ms` | `E0345×N` |
| `lit_shift`（`1 << 1 << … -> u8`） | `— → 5ms` | `71ms → 6ms` | `— → 7ms` | `1,477ms → 7ms` | `39,251ms → 18ms` | `0 诊断` |
| `vec_err`（`v + … + v -> i64`） | `— → 5ms` | `15ms → 8ms` | `— → 6ms` | `138ms → 11ms` | `1,177ms → 20ms` | `E0339×1` |

全部 6 类左深链在 `N = 900` 下均压至 **18–36ms**（加速比最高 > **26,000×**），零爆栈。

### 8.2 `E38` 先红与有缓存 / 无缓存冷启双口径实测

| 探针 | 阈值 | 优化前先红（基线） | 优化后（带缓存 CPU / 墙钟） | 优化后（`NODE_DISABLE_COMPILE_CACHE=1` 无缓存 CPU） | 诊断校验 |
| :--- | :-: | :---: | :---: | :---: | :--- |
| `opt16` | `5.0s` | `0.57s` ok | `0.57s` / `0.42s` ok | `0.57s` ok | 退出码 0 零诊断 |
| `add500` | `6.0s` | `0.72s` ok | `0.71s` / `0.52s` ok | `0.72s` ok | 退出码 0 零诊断 |
| `meth400` | `12.0s` | `0.73s` ok | `0.73s` / `0.52s` ok | `0.74s` ok | 退出码 0 零诊断 |
| `lit_u8_ovf450` | `5.0s` | **FAIL `12.04s`** | **`0.72s`** / `0.51s` ok | **`0.72s`** ok | 精确 `E0313_LITERAL_OUT_OF_RANGE×1` |
| `err_field300` | `6.0s` | **FAIL `18.64s`** | **`0.74s`** / `0.52s` ok | **`0.72s`** ok | 精确 `E0345_TYPE_MISMATCH×300` |

### 8.3 `solver_diff.ts` 全集与自定义深链探针逐节点对拍（基准 `develop`）

- `node tools/solver_diff.ts --base develop --sets spec_corpus,k0,library,benchmarks,matrix,grid --fuzz-seed 847416013`：
  - `spec_corpus` 3222 单元（40225 节点）、`k0` 79（398）、`library` 27（553）、`benchmarks` 51（390）、`matrix` 4561（127565）、`grid` 3143（139259）→ **11083 单元，308390 Core 节点，白名单命中 0，预测外差异 0**（67.2s）。
- `node tools/solver_diff.ts --base develop --sets fuzz --fuzz-seed 847416013`：
  - `fuzz` **2030 单元，34983 Core 节点，白名单命中 0，预测外差异 0**（12.7s）。
- 7 大集合合计：**13113 单元，343373 Core 节点，白名单外差异 0**。
- 自定义 26 文件逐节点对拍（`/tmp` 对比 `develop` 导出副本，覆盖 C-4 `m01`–`m13`、`d02`/`d03`/`d17`/`lit_ok`/`lit_shift`/`vec_err` 及设计卡 §5 五维壳/类型集/泛型/`NewExpr`/混写探针）：**26 文件，4531 个带类型/语义字段 Core 节点，诊断与节点差异文件数 0**。

### 8.4 新种子 `fuzz` 与 `patch_census`

- `node tools/fuzz.ts --n 3000 --seed 847416013 --show 0`：
  - 语料种子 2808，变异体 2030（跳过 970），参考执行 168490 步；不可达语句变多 0（R5b）；
  - 接受 320（干净 249，未验证 71，**健全性缺陷 `0`（内存）/ `0`（类型）**）；拒绝 1710（违例 251，illtyped 499，内存规则拒绝且无违例 182，未验证 131，非内存规则 647）；**审计缺陷 `0`**。
- `python3 docs/tests/patch_census.py`（提交 `96a5a6e3` vs `develop` 导出副本，及 `orchestrator.ts verify` 第 8 项实测）：
  - 合计：**`S=98(+1) F=38(0) T=6(0) R=215(0) W=161(0) K=53(0) G=13(0)`**（仅 `literals.ts` `S +1` 来自显式栈 `litFlagsOf`）。

### 8.5 撤回变异自证（5 刀，含返工补刀 A7 / A9，`/tmp` 导出副本，测完已删除）

| 刀号 | 变异方式 | 运行套件 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **M1** | 撤回 `BinInferSummary`（`allowSummary = false`）+ `probeSpineMemo` + `synthMemo` 缓存 `null`/`OPAQUE` | `node tools/check_perf_guard.ts`（`E38`） | **精准变红**（exit 1，`2/5` FAIL：`lit_u8_ovf450` CPU `10.81s > 5.0s`、`err_field300` CPU `19.13s > 6.0s`） |
| **M2** | 撤回 `solver.ts` 4 处 `FC-R4A-1` `allowSummary`/`summaryUsed` 逃逸断言 | `node tests/sema/solver_tests.ts`（`E47`） | **精准变红**（exit 1，Test 48 FAIL：`Missing expected exception: 非探阶段启用 allowSummary 必须触发 FC-R4A-1 内部错误`） |
| **M3** | 撤回 `check.ts` `checkNewExprRules` 中 `FC-R4A-5` 缓存失效护栏 | `node tests/sema/solver_tests.ts`（`E47`） | **精准变红**（exit 1，Test 50 FAIL：`FC-R4A-5 失效护栏生效后应返回具体 heap Vec<i64>，实得 heap Vec<<opaque>>`） |
| **A7（返工）** | 将 `unprovable.ts:91` `bin_right` 帧 `if (lastVerdict !== null)` 改为 `if (true)`（左子树为空时不再下探右操作数） | `node tests/sema/solver_tests.ts`（`E47`） | **精准变红**（exit 1，Test 52 FAIL：`左子树为空而右侧为外部名时不得报 E0348，实得 E0348_TYPE_NOT_PROVABLE ×2`） |
| **A9（返工）** | 删掉 `unprovable.ts:64`（顶层 `hit`）与 `unprovable.ts:80`（子树 `cached`）两处 `dc.state.lastGatedOwner` 还原（另分别单删 `:64` 与 `:80` 独立复测） | `node tests/sema/solver_tests.ts`（`E47`） | **精准变红**（exit 1，Test 53 FAIL：双删/单删 `:64` 时子例 1 `1:59` 归属切片由 `[S3.4]` 污染为 `[S4.1]`；单删 `:80` 时子例 2 下标整体 `1:69` 由 `[S3.4]` 污染为 `[S4.1]`） |

### 8.6 主控自检 `node tools/orchestrator.ts verify` 全量实测（提交 `96a5a6e3`）

- 结论：**`✅ verify 通过（提交 96a5a6e3，耗时 330.9s，已由主控入账）`**
- `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）
- `impact_scan` 预测比对：**PASS**（四类差异全 `0`）
- `patch_census` 自动实跑：**PASS**（`S=98(+1) F=38 T=6 R=215 W=161 K=53 G=13`）
- `formal_check`：SKIP（未触及 `formal/`）
- `regress`：**50 / 50**（含 `E38` 5/5、`E47` 51/51、`E36` 0 冲突、`E37` 0 新增模块状态）
- `regress --catalog`：**一致**
- `npm run typecheck`：0 错误

### 8.7 没做 / 交接

- 按计划排除项未触碰 [`D420`](../../ledger/compiler.md#d420) / [`D302`](../../ledger/compiler.md#d302)，未触碰 `ownership_checker.ts` 递归深度，未修改任何诊断文案或语料期望。
- 实现提交：`96a5a6e3`；返工补锁提交：`4b1f3fd8`；文档收口提交紧随其后。状态：**🔎 自检通过，待独立验收**。

---

## 9. 返工轮记录（2026-12-10，`agy-code`，补齐 `E47` `FC-R4A-8` 单测锁）

### 9.1 返工改动（只补测试与目录，不改实现、不改语料期望）

1. **[`compiler/tests/sema/solver_tests.ts`](../../../compiler/tests/sema/solver_tests.ts)**（`E47` 51 → 53 项，提交 `4b1f3fd8`）：
   - **#52（锁 A7）**：构造 `import nowhere` + `struct S { v: i64 }` + `H08_probe_ref.jn` 的 `r6`（`fn r6(s: S) -> bool { return 1 + 2 + nowhere.k }`）与 `r7`（`fn r7() -> i64 { return 1 + 2 + nowhere.k + 3 }`），断言诊断不含 `E0348_TYPE_NOT_PROVABLE`，且 `r6` 返回表达式 `e.ty` 为 `bool`、`ext === "package"`。
   - **#53（锁 A9）**：两条端到端同语句用例，均经与 `develop` 基线双树比对确认 `skipEvents()` 100% 一致：
     - 子例 1（锁 `unprovable.ts:64` 顶层 `hit` 还原）：`fn g(tl: ThreadLocal<i64>, rw: raw i64) -> i64 { return ((tl.v + tl.v) + tl.v) + (*rw + *rw) }`，中途 `(*rw + *rw)` 将 `lastGatedOwner` 覆写为 `S4.1` 后，内层 `(tl.v + tl.v)` 命中顶层缓存须还原为 `[S3.4]`；
     - 子例 2（锁 `unprovable.ts:80` 子树 `cached` 还原）：`fn f(a: []i64, tl: ThreadLocal<i64>, rw: raw i64) -> i64 { return a[(tl.v + tl.v) + (*rw + *rw)] }`，内层先缓存 `(tl.v + tl.v)` 为 `S3.4` 并由 `(*rw + *rw)` 覆写为 `S4.1`，随后下标外层和式进 `reportUnprovable` 命中左子树缓存须还原为 `[S3.4]`。
2. **[`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)**：同步 `E47` 行（51 → 53 项，补 #52/#53 覆盖面）。

### 9.2 返工提交态实测（提交 `4b1f3fd8`）

- `npm run typecheck`：0 错误；`node tests/sema/solver_tests.ts`：**53 / 53 通过**。
- 撤回变异（`/tmp` 导出副本）：A7、A9（双删）、A9-64（单删 `:64`）、A9-80（单删 `:80`）**4 / 4 精准变红**（详表见 §8.5）。
- **`node tools/orchestrator.ts verify`**：**`✅ verify 通过（提交 4b1f3fd8，耗时 270.9s，已由主控入账）`**
  - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）
  - `impact_scan` 预测比对：**PASS**（四类差异全 `0`）
  - `patch_census` 自动实跑：**PASS**（`S=98(+1) F=38 T=6 R=215 W=161 K=53 G=13`）
  - `formal_check`：SKIP（未触及 `formal/`）
  - `regress`：**50 / 50**（`E47` 53/53、`E38` 5/5）
  - `regress --catalog`：**一致**


