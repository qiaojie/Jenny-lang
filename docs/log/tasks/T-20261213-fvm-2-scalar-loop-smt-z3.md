# 任务日志：T-20261213-fvm-2-scalar-loop-smt-z3（第 0 步触点扫描与设计卡）

- **任务 ID**：`T-20261213-fvm-2-scalar-loop-smt-z3`（`FVM-2`）
- **所属批次**：`B-20261213-fvm-2`
- **工作分支**：`orch/T-20261213-fvm-2-scalar-loop-smt-z3`
- **基准 `HEAD`**：`e10cd25d5`（对照基准：`develop` @ `453b9ec0a`）
- **执行方**：`agy-code`（第 0 步）
- **交接单**：[`docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md`](../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)
- **权威依据**：
  - [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md)（§1.3、§3.1–§3.4、§4.1–§4.2、§5.1–§5.3、§6.1–§6.3 `FVM-2`、§7 `S1`–`S8`/`S10`、§8 `MVP-Q1`～`Q9`、附录 D `MC1`/`MC3`/`MC4`）
  - [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md)（§3.1.1、§4.1–§4.4、§9 `P41-Q4`/`Q5`/`Q7`/`Q10`/`Q11`）
  - 现行参考探针：[`docs/tests/2026-12-11_p41_fv_mvp_review_probes/`](../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md)

---

## 1. 第 0 步必答清单实测结果

### 1.1 Z3 宿主机环境与增量栈 `:rlimit` 行为实测

- **二进制与版本实测**：
  - `which z3` → `/home/ubuntu/.local/bin/z3`
  - `JENNY_SMT_BIN` → `/home/ubuntu/.local/bin/z3`
  - `z3 --version` → `Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（满足 `>= 4.12.0`）。
- **增量栈 `(push 1)` / `(set-option :rlimit ...)` / `(pop 1)` 实测**：
  1. **基本增量与模型获取（`TEST 1`）**：`(set-logic ALL)` + `(set-option :random-seed 0)` + `(set-option :timeout 5000)` + `(set-option :rlimit 100000)`，顶层 `(assert (>= x 0))`：
     - 第 1 栈 `(assert (< x 0))` → `unsat`，`(:rlimit 52)`；
     - 第 2 栈 `(assert (= x 42))` → `sat` + `(define-fun x () Int 42)`，`(:rlimit 122)`。
  2. **单次预算 vs 进程累计实测（`TEST 4` / `TEST 6` / `TEST 7`）**：
     - `TEST 6`：设置 `(set-option :rlimit 120)`，在增量栈连续跑 3 次各耗 ~90 步的 `check-sat`，全部返回 `sat`，`(get-info :rlimit)` 依次输出 `89`、`176`、`270`；
     - `TEST 7`：设置 `(set-option :rlimit 70)`，第 1 栈放非线性约束 `(= (* a b) (+ c 1))` 超限返回 `unknown` + `(:reason-unknown "canceled")`（累计 `108`）；`(pop 1)` 后第 2 栈放简单约束 `(= a 3)`（本步增量 `169 - 108 = 61 <= 70`），**立即恢复返回 `sat`**！
     - **实测结论**：在 Z3 5.4.1 中，`(set-option :rlimit N)` 是**单次 `check-sat` 的独立增量步数上限**，每次 `check-sat` 独立重计，前一次超限 `canceled` 在 `(pop 1)` 后**不会污染**同一会话的后续查询；而 `(get-info :rlimit)` 返回会话累计步数，单目标实际消耗可由 `after - before` 精确算得。
  3. **`jn_tdiv` / `jn_trem` 与 `BitVec` 语义实测（`TEST 8`）**：
     - `(jn_tdiv (- 3) 2) == -1` → 反例查询 `unsat`（证毕）；
     - `(jn_tdiv (- 3) 2) == -2` → 反例查询 `sat`（精准证伪）；
     - `(jn_trem (- 3) 2) == -1` → 反例查询 `unsat`（证毕）；
     - `(bvsdiv (_ bv253 8) (_ bv2 8)) == (_ bv255 8)` → 反例查询 `unsat`（证毕）。

### 1.2 `for` 区间端点求值语义 `jrt` 实测与代码对账

在临时目录构造 `.jni` + `.jn` 探针，运行 `node src/jenny.ts test <tmp>/for_bounds_eval.jn`，实测 **5 / 5 全部通过**：

| 用例 | 形态 | 实测返回值（`jenny_test` 断言） | 锁定语义 |
| :--- | :--- | :---: | :--- |
| `test_half_open` | `for i in get_lo(mut lc)..get_hi(mut hc)`（1..4） | `1106`（`lc=1, hc=1, sum=6`） | 半开区间两端点各求值一次 |
| `test_inclusive` | `for i in get_lo(mut lc)..=get_hi(mut hc)`（1..=4） | `1110`（`lc=1, hc=1, sum=10`） | 闭区间两端点各求值一次 |
| `test_mut_bound_var` | 循环体内修改 `lo = -100; hi = 100` | `3` | 循环体内修改端点变量不影响迭代上界 |
| `test_empty_range` | `for i in 5..2` 与 `for j in 5..=2` | `0` | `lo > hi` 时半开与闭区间均执行 0 次 |
| `test_eval_order` | `for i in rec_lo(mut log)..rec_hi(mut log)` | `1203`（`log=12, sum=3`） | 入口先求左端点 `lo`、再求右端点 `hi` |

同步核对参考后端 [`compiler/src/backend/js/gen.ts:3689-3752`](../../../compiler/src/backend/js/gen.ts#L3689-L3752)（`forStmt`）：
- `lo = this.gv(itInner.left, rangeTy)`、`hi = this.tmp(this.coerce(hiRaw, rangeTy))` 均在进入 `for (;;)` 之前固化；
- 迭代变量类型 `rangeTy = s.itemType ?? s.itemTy ?? nonLitEndTy ?? lTy ?? rTy`；
- 闭区间 `..=` 步进为 `if (i >= hi) break; i = i + 1;`（先测上界再步进，与 `x6` `(i64.MAX - 2)..=i64.MAX` 零溢出 100% 一致）；
- `continue` 执行 `step` 后再回到循环头（与 `x12` / `S10` 100% 一致）。

### 1.3 `prepareCheckedCoreProgram` 接口核查（`compiler/src/check_file.ts:652-742`）

实测对配对的 `.jn` + `.jni` 调用 `prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 | 4 })`（分别以 `.jn` 与 `.jni` 作入口）：

1. **文件组织与 `.jni`/`.jn` 配对**：
   - 无论入口传 `.jn` 还是 `.jni`，`coreFiles[0]` 恒为入口 `.jn` 实现文件（`blueprintFiles.includes(f) === false`，`FnDecl.body !== null`），`coreFiles[1]` 恒为配对 `.jni` 蓝图文件（`entryBlueprintFiles` 与 `blueprintFiles` 均包含它，`FnDecl.body === null`）。
   - **关键点**：存在 `.jni` 同键声明的 `pub fn`，其 `@verify` 属性与 `requires` / `ensures` 契约子句挂在 `.jni` 侧 `FnDecl` 上（且前端 `decl_check` 已在 `.jni` 侧全部契约表达式子树上写齐 `ty` 标注），而函数体 `body`、`decreases` 与 `@trusted` 挂在 `.jn` 侧 `FnDecl` 上；仅存在于 `.jn` 的私有函数则全部挂在 `.jn` 侧 `FnDecl` 上。`vir_lower.ts` 必须按 `(moduleKey, fnName)` 合并两侧信息（`@verify` 以声明侧优先，双方皆有时由前置 `decl_check` 已校验一致；`requires`/`ensures` 合并取声明侧，私有函数取 `.jn` 侧；`decreases`/`@trusted`/`body` 取 `.jn` 侧）。
2. **`WhileStmt` / `ForStmt` / `FnDecl` / `AnnotatedStmt` 精确字段**：
   - `WhileStmt`（`core/ast.ts:841-848`）：`label`, `cond`, `invariants?: readonly Expr[]`, `decreases?: readonly Expr[]`, `body`；实测 `inv0.ty = TypeName("bool")`，`dec0.ty = TypeName("i64")`。
   - `ForStmt`（`core/ast.ts:815-840`）：`label`, `item`, `itemPattern`, `itemType`, `itemTy`, `second`, `itemMode`, `iterMode`, `iter`（范围形式为 `BinaryExpr` `op: ".." | "..="`，其 `left.ty`/`right.ty` 已定型）, `invariants`, `decreases`, `body`。
   - `FnDecl`（`core/ast.ts:1012-1028`）：`attrs`, `vis`, `isConst`, `isIter`, `isAsync`, `name`, `typeParams`, `params`, `variadic`, `ret`, `mask`, `contracts`（`RequiresClause` / `EnsuresClause`）, `decreases`, `body`。
   - `AnnotatedStmt`（`core/ast.ts:772-776`）：`attr: Attribute`（`name: "trusted"`, `args: [{ kind: "string", text: "\"...\"" }]`）+ `stmt: Stmt`。
3. **32/64 位单源重跑类型检查实测**：
   - 64 位（`targetPtrBytes: 8`）：`isize` 表达式节点上的 `e.ty` 由前端规范化为 `i64`（`isize.MAX` 的 `ty` 为 `i64`），`val y: isize = x`（`x: i64`）通过；
   - 32 位（`targetPtrBytes: 4`）：`isize` 表达式节点上的 `e.ty` 规范化为 `i32`（`isize.MAX` 的 `ty` 为 `i32`），`val y: isize = x`（`x: i64`）直接触发前端 `E0345_TYPE_MISMATCH`（`totalErrors > 0`），验证器立即中止返回退出码 `1`。
   - 声明位 `Param.type` / `ReturnSpec.type` / `ValStmt.typeAnn` / `VarStmt.typeAnn` 保留源码 `TypeName("isize")` / `TypeName("usize")`，降级时统一按 `targetPtrBytes` 映射为 `int(signed, 32|64, isPlatform: true)`。
4. **表达式元数据与内建/常量**：
   - 隐式拓宽：`e.coerce` 含 `{ kind: "NumWiden" | "LitWiden", to: Ty }`，二元运算宽标注在 `e.inst?.binop`；
   - 标量内建常量：`i64.MAX` / `isize.MIN` / `u8.BITS` 等为 `FieldExpr(target = IdentExpr("i64", ty=undefined), name = "MAX", ty = i64)`，可直接复用中立层 `sema/const_eval.ts#evalBuiltinIntConst`；
   - 模块级 `const`：`IdentExpr` 带 `declKey`，可复用 `sema/const_eval.ts#buildConstIntIndex` + `makeEvalConstInt` 求值；
   - 全局 `static`：`IdentExpr` 的 `declKey` 命中 `StaticDecl`，直接失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`；
   - 自递归调用：`CallExpr.inst?.callee` 为 `{ kind: "fn", fn: FnDecl }` 且目标与当前 `FnDecl` 同键；
   - 复合赋值 `x += 1`：`AssignStmt.op = "+="`，内建算符 `inst.callee = { kind: "builtin", label: "+" }`（用户重载则挂 `inst.opCall`，`FVM-2` 失败关闭）。
5. **`jenny_cli.ts` 衔接确认**：
   - `compiler/src/jenny_cli.ts:1473-1476` 已实现 `if (cmd === "verify") { const { runVerifyCli } = await import("./fv/index.ts"); return runVerifyCli(argv.slice(1)); }`；
   - `jenny_cli.ts` 对 `check`/`run`/`build`/`test` 已在 `S3-Spin-1` 支持 `--target-bits=32|64`；`verify` 的 `--target-bits=32|64` 由 `compiler/src/fv/index.ts#parseVerifyArgs` 直接解析并透传给 `prepareCheckedCoreProgram(..., { targetPtrBytes })`，**零需改动 `jenny_cli.ts` 或 `check_file.ts`**。

### 1.4 基线门禁与隐藏触点扫描实测

- 检索命令：
  - `rg -n "FVM-1|runVerifyCli|parseVerifyArgs|fv/index|VerifyCliPlaceholderResult|plannedPhase" compiler/tests/ compiler/tools/`
  - `rg -n "E08|W08|FV_" compiler/src/diagnostics/ docs/design/specs/reference/15_diagnostics_registry.md`
  - `cd compiler && node tools/regress.ts --only E8,E19,E37,E43`
- 基线实测：`E8`（35/35，3.5s）、`E19`（tsc 0 错，29.2s）、`E37`（src 9/9 一致，runtime 0/0，15.1s）、`E43`（扫描 137 文件，0 违规，47/47 自检，2.2s）全部通过。
- **⚠️ 触点扫描重大发现（进入 §7 待用户裁定项 #1）**：
  - [`compiler/tests/parser/run_tests.ts:546-564`](../../../compiler/tests/parser/run_tests.ts#L546-L564)（由 `regress.ts:176` 的 `E8` 常驻运行）硬编码断言了 `FVM-1` 占位行为：执行 `node src/jenny.ts verify --json demo.jn` 并断言 `status === 2`、`report.status === "unimplemented"`、`report.phase === "FVM-1"`、`report.plannedPhase === "FVM-2"`、`report.target === "demo.jn"`。
  - 一旦 `FVM-2` 落地真实 `runVerifyCli`，该用例必红导致 `regress.ts` `E8` 失败；但本单交接单明文限制改动仅限 `compiler/src/fv/**` 与 `compiler/tests/fv/**`（且并发批次 `B-20261213-s3-spin-3` 同跑）。必须停单请用户裁定是否批准同步更新该 19 行占位测试。

---

## 2. 模块 DAG 与 `E43` / `E37` 合规设计

### 2.1 `compiler/src/fv/` 单向无环依赖与精确导入表

严格遵守 `lower_import_guard.ts` 第 9 条规则（`9a` 白名单仅限 `node:*`、`src/fv/**`、`src/core/**`、`src/sema/**`、`src/check_file.ts`、`src/frontend/span.ts`；严禁导入 `verify/`、`backend/`、`runtime/`、`jenny.ts`、`jenny_cli.ts`）与 `state_guard.ts`（`E37` 零模块级可变状态，仅允许模块级 `readonly` 常量集合/表）：

| 模块（按拓扑序） | 职责 | 精确出向导入 | 模块级可变状态 |
| :--- | :--- | :--- | :---: |
| `fv/types.ts` | `VerifyLevel`、`VerifyOptions`、`VerificationReport`、`FunctionVerifyReport`、`GoalReport`、`TcbEntry`、`CounterexampleModel`、`FvErrorCode` 等公共不可变接口 | `../frontend/span.ts`（`import type`） | **0** |
| `fv/vir.ts` | `IntWidth`、`RootId`、`VirRootStorage`、`VirViewDesc`、`VirType`、`GoalKind`、`VirExpr`、`VirStmt`、`VirGoal`、`VirFn`、`VirParam`、`VirCfg`（含不可变构造辅助） | `../frontend/span.ts`（`import type`）、`./types.ts`（`import type`） | **0** |
| `fv/vir_lower.ts` | Core AST → VIR 标量与控制流降级；`.jni`/`.jn` 函数属性与契约合并；隐式故障目标展开；`mut` 形参纯函数化与 `old(...)` 快照；自递归 `requires`/`decreases`；语句级 `@trusted` 写集保留；`Tier V-Core-MVP` 失败关闭 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/const_eval.ts`、`../sema/type_subst.ts`、`./types.ts`、`./vir.ts` | **0** |
| `fv/loop_cut.ts` | `for lo..hi` / `lo..=hi` 确定性去糖（单次端点求值、`..=` 完成标志、`for continue` 先步进再检收尾）；短路 `&&`/`||` 降无环 CFG；递归写入集 `Modifies(body)`（含嵌套循环与语句级 `@trusted`）；四步循环剪切 | `../frontend/span.ts`、`./types.ts`、`./vir.ts` | **0** |
| `fv/vcgen.ts` | 无环 CFG → Barnett-Leino 线性被动化 SSA（$O(\|CFG\|)$）；SSA 变量名 → 源码变量/行号/入口标记反向映射表；断言后假设规则；按源码行号升序生成逐 `VirGoal` 验证条件 | `../frontend/span.ts`、`./types.ts`、`./vir.ts` | **0** |
| `fv/smt_emit.ts` | Passive-SSA → SMT-LIB2 发射器：默认 `Int` 编码（`(set-logic ALL)` + `jn_tdiv`/`jn_trem` + 模截断 `.as<U>()`）；含位运算整函数自动切换 `BitVec` 编码（`bvsdiv`/`bvsrem`/`bvudiv`/`bvurem` + 扩展位溢出判定 + 移位量对齐） | `./types.ts`、`./vir.ts`、`./vcgen.ts` | **0** |
| `fv/solver_proc.ts` | Z3 探测（`--z3-bin` → `JENNY_SMT_BIN` → `<repo>/.jenny-cache/tools/z3(.exe)` → `PATH` `z3`）、`z3 --version` `>= 4.12.0` 校验、`z3 -in -smt2` 增量 `(push 1)`/`(pop 1)` 会话、`random-seed 0`/`timeout`/`rlimit`、Node 墙钟看门狗超时 `kill()` + 重启重发前导 | `node:child_process`、`node:fs`、`node:path`、`./types.ts`、`./smt_emit.ts` | **0** |
| `fv/counterexample.ts` | 零第三方依赖轻量 S-expr 解析器、`(get-model)` 解码、`Int` 与 `BitVec`（含负数补码与 `(- n)`）常量还原、借助 `vcgen` 反向表生成可读反例与结构化 `CounterexampleModel` | `./types.ts`、`./vir.ts`、`./vcgen.ts` | **0** |
| `fv/index.ts` | `verifyProgram(opts)`、`verifyFile(...)`、`parseVerifyArgs(...)`、`runVerifyCli(...)`、目录递归发现 `.jn`/`.jni`、调用 `prepareCheckedCoreProgram`（按 `targetBits` 传 `targetPtrBytes: 4 \| 8`）、退出码与文本/`--json`/`--tcb-report` 格式化 | `node:fs`、`node:path`、`../check_file.ts`、`../core/ast.ts`、`./types.ts`、`./vir.ts`、`./vir_lower.ts`、`./loop_cut.ts`、`./vcgen.ts`、`./smt_emit.ts`、`./solver_proc.ts`、`./counterexample.ts` | **0** |

- **平行状态表核查**：`compiler/src/fv/` 全程只读消费 `prepareCheckedCoreProgram` 产出的 Core AST、`ty`/`coerce`/`inst`/`declKey` 标注以及 `sema/const_eval.ts` 常量求值单源入口，**零平行类型推导器、零平行名解析表、零全局缓存表**。

---

## 3. 设计卡：改什么 / 不改什么

### 3.1 改什么

1. **完善 `compiler/src/fv/types.ts`**（重写自 FVM-1 最小骨架）：
   - 定义稳定机器可读 `VerificationReport` JSON Schema（`schemaVersion: 1`, `target`, `targetBits: 32 | 64`, `z3Version: string | null`, `z3Path: string | null`, `status: "verified" | "falsified" | "inconclusive" | "unsupported" | "static_error" | "solver_error"`, `verifiedCount`, `falsifiedCount`, `unknownCount`, `unsupportedCount`, `functions: FunctionVerifyReport[]`, `tcb_assumptions: TcbEntry[]`, `errors: FvDiagnostic[]`）；
   - 定义 `FunctionVerifyReport`（函数名、模块键、档位、`encoding: "int" | "bitvec"`、状态、目标列表 `GoalReport[]`、求解耗时 `elapsedMs`）、`GoalReport`（`id`, `kind`, `span`, `label`, `status: "verified" | "falsified" | "unknown" | "timeout"`, `rlimitUsed?`, `elapsedMs`, `counterexample?`）、`TcbEntry`（`kind: "trusted_fn" | "trusted_stmt" | "unverified_ensures" | "assumes_termination"`, `fnKey`, `span`, `reason`）、`CounterexampleModel`（`inputs`, `stateAtGoal`, `rawBindings`）。
2. **新增 `compiler/src/fv/vir.ts`**：
   - 严格对齐 `formal_verifier_mvp_design.md` §3.2 + `MC1` + `MC3`：`IntWidth`、`RootId`、`VirRootStorage`、`VirViewDesc`、`VirType`、`GoalKind`（`slice_bad_length` 仅 `count >= 0`，`slice_index_bounds` 含 `start + count <= v.len`）、`VirExpr`（含整型/布尔常量、变量、算术/比较/逻辑/位运算/移位、向零截断除余、整数截断转型 `cast`、条件 `ite`、`old` 引用）、`VirStmt`（结构化 `assign`/`assert`/`assume`/`havoc`/`if`/`while`/`for_range`/`break`/`continue`/`return`/`block`/`trusted_havoc`）与扁平无环 `VirCfg`（基本块 `VirBlock` + 终结符 `branch`/`goto`/`halt`）。
3. **新增 `compiler/src/fv/vir_lower.ts`**：
   - 从 `CheckedCoreProgram` 提取目标模块的配对 `.jn` + `.jni` 函数（支持 `--all`、`--fn <name>`、显式 `@verify` 筛选，支持 `--level` 覆盖默认档位）；
   - 函数级 `@trusted("理由")`：直接跳过函数体并写入 `TcbEntry(trusted_fn)`；
   - 语句级 `@trusted("理由")`：不发射语句内部任何隐式/显式验证目标，但递归计算该语句的写入集 $W$（若写入集含未支持写形态同样失败关闭）并发射 `trusted_havoc(W)`（赋予新符号值并重注入整型范围约束），同时写入 `TcbEntry(trusted_stmt)`；
   - 隐式故障目标全覆盖（§3.4）：`+`/`-`/`*` 溢出、一元 `-` `a != MIN`、`/`/`%` 除零与有符号 `!(a == MIN && b == -1)`、`<<`/`>>` `shift_bounds`（`0 <= b && b < BITS(T)`，`<<` 无值溢出目标）、`.as<U>()` 零溢出目标精确截断；
   - 局部 `val`/`var`、`if`/`else`（含值表达式 `if` 降临时绑定）、`guard`、`while`/`for lo..hi`/`for lo..=hi`/无标签 `break`/`continue`/`return`、`&&`/`||` 短路表达式、表达式内复合赋值与顺序求值（左到右）；
   - `mut` 标量形参纯函数化（入口记录 `old$p`，出口检查 `ensures`）；
   - 自递归调用：检查 `callee_requires`；在 `full` 档检查 `decreases_nonneg` 与 `decreases_strict`（字典序 `<`）；对返回值与 `mut` 实参 `havoc` 并按 §8 #3 注入归纳假设；
   - 全部未支持构造严格失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（完整清点见 §4）。
4. **新增 `compiler/src/fv/loop_cut.ts`**：
   - `for` 确定性去糖：`lo_v := lo; hi_v := hi` 单次求值；半开 `lo..hi` 前置隐含不变式与 `hi_v - i` 默认停机度量；闭区间 `lo..=hi` 用完成标志 `done: bool`，步进块 `if i == hi_v { done = true } else { i = i + 1 }` 零伪溢出（对齐 `x6`），默认停机度量 `ite(done, 0, hi_v - i + 1)`（`BitVec` 档用 `(ite done 0 1, hi_v - i)`）；**`for` 内 `continue` 强制先跳步进块再进迭代收尾检验块**（彻底封堵 `S10` / `x12`）；
   - 短路 `&&`/`||` 降级为无环 CFG 分支，确保右侧目标携带左侧路径条件；
   - 精确写入集 `Modifies(body)`：递归收集赋值、复合赋值、语句级 `@trusted` 写入与全部嵌套内层循环写入集并集；
   - 四步剪切（Base → Havoc + 重注入全部标量整型范围 + `assume(I)` → 仅检查一次 `cond` 目标 → `assume(cond)` 进循环体 + `decreases` 快照 `d0` + `while continue` 走收尾检验块 + `break` 绕过 `!cond` 汇入 `L_exit` + `return` 检 `ensures` 后 `assume(false)` → Exit 边 `assume(!cond)` 汇入 `L_exit`）。
5. **新增 `compiler/src/fv/vcgen.ts`**：
   - 无环 CFG 按拓扑序转 Barnett-Leino 被动化 SSA（严格 $O(|CFG|)$，每个基本块有可达布尔 `reach_B`，合并点用条件选择 `ite` / 路径等式而非指数级复制）；
   - 维护 `ssaMap: ReadonlyMap<string, SsaVarOrigin>`（记录源码变量名、入口标记、行号、类型）；
   - 实现“断言 = 检查 + 之后假设”规则（仅对故障终止目标与已发射的 `invariant`/`decreases` 检验之后追加假设，使后续语句可利用前置检查结论）；
   - 按源码行号与列号确定性升序产出 `VcGoalQuery[]`。
6. **新增 `compiler/src/fv/smt_emit.ts`**：
   - 自动检测函数体与契约中是否含位运算（`&`/`|`/`^`/`~`/`<<`/`>>`），决定整函数采用 `Int` 编码或 `BitVec` 编码（`MVP-Q2 = A`）；
   - `Int` 编码：`(set-logic ALL)`、`jn_tdiv` / `jn_trem` 无量词向零截断、常量模 $2^W$ 截断 `.as<U>()`、显式 `[MIN(T), MAX(T)]` 值域约束；
   - `BitVec` 编码：`(_ BitVec W)`、1 位 / $W$ 位扩展溢出检测、`bvsdiv`/`bvsrem`/`bvudiv`/`bvurem`、移位量按位宽零扩展/截断、窄化 `extract` 与宽化 `sign_extend`/`zero_extend`。
7. **新增 `compiler/src/fv/solver_proc.ts`**：
   - 四级探测 Z3 + `z3 --version` `>= 4.12.0` 校验（缺失/过低返回退出码 `2` 并给安装指引）；
   - 长驻 `z3 -in -smt2` 子进程增量栈查询，固定 `(set-option :random-seed 0)` + `(set-option :timeout <perGoalMs>)` + `(set-option :rlimit <rlimit>)`，按逐目标 `(push 1)` / `(assert (and reach_g (not g)))` / `(check-sat)` /（`sat` 时 `(get-model)`）/ `(pop 1)` 执行；
   - Node 侧墙钟看门狗（`perGoalMs + 2000` ms）：超时立即 `kill("SIGKILL")`，重启干净 Z3 进程并**重发公共前导声明与路径约束**后继续查询该函数剩余目标。
8. **新增 `compiler/src/fv/counterexample.ts`**：
   - 纯手写零依赖 S-expr 解析器（支持符号、数字、十六进制 `#x...`、二进制 `#b...`、字符串、注释与嵌套括号）；
   - 解析 Z3 `(model ...)` / `((define-fun ...))`，按 `VirType` 将 `BitVec` 补码与 `Int` 负数 `(- k)` 还原为精确十进制 `bigint` / `bool`，经 `ssaMap` 渲染可读输入与失败点状态。
9. **完善 `compiler/src/fv/index.ts`**：
   - 完整实现 `parseVerifyArgs`（支持 `--level=`/`--level`、`--all`、`--fn`/`--fn=`、`--target-bits=`/`--target-bits`、`--timeout-ms=`、`--rlimit=`、`--z3-bin=`、`--tcb-report`、`--json`，非法参数失败关闭返回退出码 `1`）；
   - 实现 `verifyProgram` 与 `runVerifyCli`：前置调用 `prepareCheckedCoreProgram`（若 `totalErrors > 0` 立即输出静态诊断并返回退出码 `1`），严格遵守退出码 `0` / `1` / `2`。
10. **新建 `compiler/tests/fv/` 双层测试套件**：
    - `compiler/tests/fv/unit_tests.ts`（纯 Node 单元与 SMT-LIB2 黄金快照，无 Z3 亦可恒跑）；
    - `compiler/tests/fv/z3_soundness_tests.ts`（真实 Z3 健全性正反例 + 变异锁 + 两变量乘除实测，无 Z3 显式打印 `SKIPPED(no z3)` 绝不冒充 PASS）；
    - `compiler/tests/fv/run_tests.ts`（统一入口，支持 `--unit-only` / `--z3-only`）。
11. **（待用户裁定项 #1 拍板后）`compiler/tests/parser/run_tests.ts:546-564`**：将 FVM-1 占位测试更新为 FVM-2 真实 CLI 懒加载冒烟测试，避免 `E8` 必红。

### 3.2 不改什么

- ❌ 不修改 `docs/design/specs/reference/`（不改 `R14`/`R15`/`R16`/`R17` 与四大生成物）；
- ❌ 不修改 `compiler/src/frontend/`、`compiler/src/sema/`、`compiler/src/verify/`、`compiler/src/backend/`、`compiler/src/jenny_cli.ts`、`compiler/src/check_file.ts`、`compiler/src/jenny.ts`、`compiler/src/state_reset.ts`、`compiler/runtime/`、`runtime/c99/`、`library/`、`formal/`；
- ❌ 不修改 `compiler/tools/regress.ts`（`E51`/`E52` 接入留待 `FVM-4`）；
- ❌ 不实现 `struct`/`enum`/`T?`/元组/`char`/`struct invariant`/跨函数调用摘要/私有助手有界内联（留待 `FVM-3a`）；
- ❌ 不实现 `[]T`/`mut []T`/`[N]T`/视图别名描述符/`Elem_T`/封闭 `R17` 内建建模表（留待 `FVM-3b`）；
- ❌ 不修改 `uncheck` / `E0711` 现行语义（`MVP-Q3`）。

---

## 4. 必做失败关闭（FC）防线清单（按 AST 消费点系统全覆盖）

`vir_lower.ts`、`loop_cut.ts`、`smt_emit.ts`、`solver_proc.ts` 与 `index.ts` 对全部 AST 消费点与运行边界执行 exhaustive 分派，任何未纳入 `FVM-2` 子集的节点一律返回 `FV_UNSUPPORTED_CONSTRUCT`（退出码 `1`），绝不静默跳过或 `assume(true)`：

### 4.1 `TypeExpr` 全量 10 种消费点（`core/ast.ts:160-170`）

| `TypeExpr.kind` | `FVM-2` 处置 | 防线编号 |
| :--- | :--- | :-: |
| `TypeName` | 仅放行 `i8`/`i16`/`i32`/`i64`/`isize`/`u8`/`u16`/`u32`/`u64`/`usize`/`bool`/`void`（且 `declKey === undefined`、`segArgs` 全空）；`f32`/`f64`/`char`/`i128`/`u128`/`f16`/`str`/`String`/`never`/任何用户 `struct`/`enum`/泛型形参/关联投影一律 **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-1` |
| `TypeNullable` / `TypeRef` / `TypeConstArg` / `TypeArray` / `TypeSlice` / `TypeDyn` / `TypeTuple` / `TypeFn` / `TypeResult` | 全部 **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-1` |

### 4.2 `Expr` 全量 30 种消费点（`core/ast.ts:412-442`）

| `Expr.kind` | `FVM-2` 处置 | 防线编号 |
| :--- | :--- | :-: |
| `LiteralExpr` | 仅放行 `litKind === "int" \| "bool"`（经 `intLitValue` 解析，失败关闭）；`"float"`/`"string"`/`"char"` 一律 **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-2` |
| `IdentExpr` | ① 局部绑定/形参 → 读当前 SSA 变量；② `declKey` 指向 `ConstDecl` → 经 `sema/const_eval.ts` 折成常量（求值失败则 `FV_UNSUPPORTED_CONSTRUCT`）；③ `declKey` 指向 `StaticDecl` 或任何其他外部/未识别名 → **`FV_UNSUPPORTED_CONSTRUCT`**（封堵 `S8`） | `FC-3` |
| `ResultExpr` | 仅在 `ensures` 上下文合法；其余位置失败关闭 | `FC-4` |
| `OldExpr` | 仅在 `ensures` 上下文且内层为参数/纯标量表达式时按入口快照求值；其余失败关闭 | `FC-4` |
| `UnaryExpr` | 仅放行 `!`（`bool`）、`-`（有符号整数，发射 `arith_overflow: a != MIN(T)`，封堵 `S2`）、`~`（整数，触发 `BitVec` 档）；`*` 解引用 → **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-5` |
| `BinaryExpr` | 放行 `+`/`-`/`*`（`arith_overflow`）、`/`/`%`（`div_by_zero` + 有符号 `!(a == MIN && b == -1)`，向零截断，封堵 `S1`/`S2`）、`<<`/`>>`（`shift_bounds`，触发 `BitVec` 档，`<<` 无值溢出）、`&`/`\|`/`^`（触发 `BitVec` 档）、`==`/`!=`/`<`/`<=`/`>`/`>=`、`&&`/`\|\|`（短路降 CFG）；`??` 与孤立 `..`/`..=` 表达式（非 `ForStmt.iter`）或挂 `inst.opCall` 用户重载算符 → **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-5` |
| `CastExpr` | 仅放行 `checked === false`（`.as<U>()`）且源/目标均为支持整型（零溢出目标、模 $2^{\text{bits}(U)}$ 截断，对齐 `x9`）；`try_as` 或非整型转型 → **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-6` |
| `FieldExpr` | 仅放行标量内建常量 `<IntType>.MIN` / `.MAX` / `.BITS`（经 `evalBuiltinIntConst(..., ptrBytes)` 精确求值）；其余字段访问 → **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-3` |
| `CallExpr` | 仅放行**直接自递归调用**（`inst.callee.kind === "fn"` 且目标 `FnDecl` 身份与当前函数一致，且无 `typeArgs`/非标量实参）：检查 `callee_requires` 与（`full` 档）`decreases_nonneg` + `decreases_strict`；所有其他函数/方法/内建/间接调用 → **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-7` |
| `IfExpr` | 支持语句位与值位（分支尾表达式赋入临时变量，要求 `else` 或 `void`；分支内有 `IsTestExpr` 条件 → `FV_UNSUPPORTED_CONSTRUCT`） | `FC-8` |
| `SelfExpr` / `NullExpr` / `OwnExpr` / `IsTestExpr` / `DivergeExpr` / `IndexExpr` / `OptChainExpr` / `PropagateExpr` / `AwaitExpr` / `TypeQueryExpr` / `CatchExpr` / `MatchExpr` / `ClosureExpr` / `ConstructExpr` / `NewExpr` / `ArrayLitExpr` / `TupleExpr` / `SpinExpr` / `ConstBlockExpr` / `ErrorExpr` | 全部 **`FV_UNSUPPORTED_CONSTRUCT`**（涵盖 `raw`、`new`、`??` 内 `DivergeExpr`、闭包、`match`、数组/元组、索引等） | `FC-2` |

### 4.3 `Stmt` 全量 17 种、`Pattern` 全量 8 种、`LValueSeg` 全量 4 种、`Coercion` 全量 8 种、`TopDecl` 边界

| 分类 | `FVM-2` 处置 | 防线编号 |
| :--- | :--- | :-: |
| `ValStmt` / `VarStmt` | `ValStmt.pattern` 仅放行 `PatternBinding(mode !== "own")` 与 `PatternWildcard`（其余 6 种 `Pattern`：`PatternLiteral`/`PatternVariant`/`PatternSome`/`PatternOk`/`PatternErr`/`PatternTuple` 一律 `FV_UNSUPPORTED_CONSTRUCT`）；绑定类型必须通过 `FC-1` | `FC-9` |
| `AssignStmt` | `target.path` 必须为空（任何 `LValueSeg`：`field`/`index`/`PlaceCall`/`deref` 一律 `FV_UNSUPPORTED_CONSTRUCT`）；`inst?.opCall` 存在一律 `FV_UNSUPPORTED_CONSTRUCT`；支持 `=` 与标量内建复合赋值 `+=`/`-=`/`*=`/`/=`/`%=`/`&=`/`\|=`/`^=`/`<<=`/`>>=`（发射对应溢出/除零/移位目标） | `FC-10` |
| `GuardStmt` | 放行标量布尔 `cond` + `elseBlock`（`cond` 含 `IsTestExpr` 则 `FV_UNSUPPORTED_CONSTRUCT`） | `FC-8` |
| `WhileStmt` | `label !== null` 暂不直接禁，但任何带标签 `break :lbl`/`continue :lbl` 必报 `FV_UNSUPPORTED_CONSTRUCT`（`MVP-Q7`/`x8`）；`full` 档缺 `decreases` 报 `FV_UNSUPPORTED_CONSTRUCT`（或验证失败明确缺停机度量，见 §5）；四步剪切 + `Modifies(body)` 含嵌套循环并集 | `FC-11` |
| `ForStmt` | 仅放行单绑定整型区间 `iter = BinaryExpr(".." \| "..=")`（`item !== null`, `itemPattern === null`, `second === null`, `itemMode === null`, `iterMode === null`, `iterFn === undefined`）；其余容器/元组/双绑定/`own` 遍历一律 `FV_UNSUPPORTED_CONSTRUCT`；`continue` 强制先步进再检收尾（`S10`） | `FC-12` |
| `BreakStmt` / `ContinueStmt` | `label !== null` 一律 **`FV_UNSUPPORTED_CONSTRUCT`**（封堵 `x8`）；无标签按 `while`/`for` 精确路由 | `FC-11` |
| `ReturnStmt` | 检查 `ensures`（`contracts`/`full` 档）后 `assume(false)` | `FC-4` |
| `AnnotatedStmt` | 仅放行 `@trusted("非空理由")`：跳过内部目标检查，递归求写集并 `havoc` + 重注入范围 + 记入 `tcb_assumptions`（写集含未支持左值或嵌套未知副作用仍失败关闭）；其他语句属性一律 `FV_UNSUPPORTED_CONSTRUCT` | `FC-13` |
| `ExprStmt` | 正常降级其表达式（含隐式目标与 `IfExpr` 控制流） | `FC-2` |
| `RaiseStmt` / `YieldStmt` / `MaskStmt` / `UncheckStmt` / `RcheckStmt` / `DropStmt` | `UncheckStmt`（若体为空或标量）——按 `MVP-Q3` Phase 1 不改 `E0711`，`FVM-2` 无切片下标故遇 `UncheckStmt` 可报 `FV_UNSUPPORTED_CONSTRUCT`（留待 `FVM-3b` 接 `uncheck_bounds` 标签）；其余 `RaiseStmt`/`YieldStmt`/`MaskStmt`/`RcheckStmt`/`DropStmt` 一律 **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-14` |
| `Coercion`（8 种） | 仅放行 `NumWiden`、`LitWiden`（对源表达式值做精确无损拓宽）；`NullLift`/`ResultLift`/`ToDyn`/`ToHeapDyn`/`HeapUnbox`/`RcheckGuard` 一律 **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-6` |
| `FnDecl` 签名 | `typeParams.length > 0`、`variadic !== null`、`isAsync`、`isIter`、`ret?.error !== null`、含 `self` 或 `own` 形参、`mask !== null` 或 `StructDecl` 标注 `@verify`（留待 `FVM-3a`）一律 **`FV_UNSUPPORTED_CONSTRUCT`** | `FC-15` |
| 求解器与环境边界 | 前置 `prepareCheckedCoreProgram.totalErrors > 0` → 退出码 `1`；Z3 缺失或 `< 4.12.0` → 退出码 `2`；Z3 返回 `unknown`/超 `:rlimit`/超时/非正常退出 → 退出码 `2`（绝不判 `unsat`）；墙钟超时 `kill()` 重启后重发公共前导继续余下目标 | `FC-16` |

---

## 5. 探针与双层测试矩阵设计（`compiler/tests/fv/`）

### 5.1 层 1：纯 Node 单元测试与 SMT-LIB2 黄金快照（`unit_tests.ts`，无 Z3 恒跑）

1. **VIR 降级与失败关闭矩阵**：覆盖全部 `FC-1`～`FC-15` 未支持构造（浮点、`char`、`struct`、`enum`、`T?`、元组、切片、数组、带标签 `break`/`continue`、`static`、`raw`、跨函数调用、泛型函数、错误返回 `T ! E`、`@verify struct`）100% 返回 `FV_UNSUPPORTED_CONSTRUCT` 与退出码 `1`；
2. **循环剪切与写入集**：嵌套循环写入集并集、`for lo..=hi` 完成标志不发射步进溢出目标、`for continue` CFG 边指向步进块再进收尾块、短路 `&&`/`||` 路径条件传递；
3. **线性被动化 SSA**：连续 20 层 `if/else` 断言公式节点数呈线性增长（非 $2^{20}$ 爆炸），SSA 反向映射表完整保留入参与行号；
4. **SMT-LIB2 黄金快照**：`Int` 档头部 `(set-logic ALL)` + `jn_tdiv`/`jn_trem` 定义、窄化 `.as<U>()` 模截断公式；含位运算函数自动切 `BitVec` 档（`(_ BitVec W)`、`bvsdiv`/`bvshl`/`bvashr`/`sign_extend`）；
5. **S-expr 反例解析器**：解析 Z3 `Int` 正负数（含 `(- 100)`）、`BitVec` `#x...`/`#b...` 有符号/无符号补码、`Bool`、嵌套括号与注释；
6. **Z3 缺失 / 版本过低 / 模拟超时脚本测试**：用伪造 stub 脚本验证退出码 `2`、安装提示、墙钟看门狗 `kill()` 重启重发公共前导继续查询后续目标。

### 5.2 层 2：真实 Z3 健全性套件（`z3_soundness_tests.ts`，无 Z3 显式打印 `SKIPPED(no z3)`）

1. **正例证毕**：
   - 纯标量安全算术与饱和运算（`i8`..`i64`/`u8`..`u64`/`isize`/`usize`）；
   - 循环累加（`while` + `for lo..hi`）；
   - 无切片标量版二分区间缩放（`lo`/`hi` + `mid = lo + (hi - lo) / 2` + `invariant 0 <= lo && lo <= hi && hi <= n` + `decreases hi - lo`）；
   - 自递归 `requires` + `decreases` 停机（含单量与二元组字典序 `decreases`）；
   - `x6`：`for i in (i64.MAX - 2)..=i64.MAX` 零伪溢出证毕；
   - `BitVec` 档位运算（含 `x7` `1i8 << 7 == -128`、算术右移 `-8 >> 1 == -4`、异符号移位量）；
   - `x9`：窄化 `.as<U>()`（`-1.as<u8>().as<i64>() == 255`、`300.as<u8>().as<i64>() == 44`、`128.as<i8>().as<i64>() == -128`）；
   - 三档 `panic_free` / `contracts` / `full` 差分行为（同一函数违背 `ensures` 时 `panic_free` 通过而 `contracts` 证伪；无 `decreases` 循环在 `contracts` 通过而 `full` 失败）；
   - 配对 `.jni` + `.jn` 协同验证与 `--tcb-report` / `--json` 输出结构校验。
2. **两变量乘除实测**：纳入线性/非线性两变量乘法（`a * b` 有界证毕 + 无界溢出反例）与变量除数（`a / b`），在日志如实记录 Z3 耗时与 `unknown` 率。
3. **100% 变异负例 `sat` / 拒绝锁**：
   - `N3`：`bad_abs` 输出反例 `x = 100`；
   - 标量版 `N1`：`(lo + hi) / 2` 溢出反例；
   - 标量版 `N2`：`lo = mid` 死循环 `decreases_strict` 反例；
   - `S1`：`(-3) / 2 == -2` 必证伪、`(-3) / 2 == -1` 必证毕；
   - `S2`：`-x`（无 `x > i64.MIN`）反例 `x = i64.MIN`；`a / b` 与 `a % b`（仅 `b != 0`）反例 `a = i64.MIN, b = -1`；
   - `S3`：循环体赋值 + 嵌套内层循环改外层变量但外层 `invariant` 假定其不变，必证伪；
   - `S4`：`while` `if c { continue }` 漏递增必报 `decreases_strict` 反例；
   - `S5`：`while i < 10 { if i == 5 { break }; i += 1 }` 后断言 `i >= 10` 必出反例 `i = 5`；
   - `S6`：Havoc 后标量范围重注入验证（不产生越界假反例、不遗漏溢出）；
   - `S7`：`val x: isize = 2000000000; x + x` 在 64 位证毕、在 `--target-bits=32` 必出溢出反例；且 `val y: isize = some_i64` 在 `--target-bits=32` 前置静态报 `E0345` 退出码 `1`；
   - `S8`：`@verify` 内写 `raw`/`static` 拒绝（退出码 `1`）；语句级 `@trusted("...")` 写入变量后断言旧值必证伪并写入 `tcb_assumptions`；
   - `S10`：`for i in 0..10 invariant i != 5 { if i == 4 { continue } ... }` 必在 `i == 4` 步进至 `5` 处证伪 `loop_inv_inductive`；
   - 移位越界（`k = 64` / `k = -1` 必证伪）；带标签 `break :outer`/`continue :outer`（`x8`）与浮点必报 `FV_UNSUPPORTED_CONSTRUCT`。
4. **G4 导出副本撤回变异验证清单**（实施阶段必跑）：
   - 变异 1：撤回 `jn_tdiv` 改为欧几里得 `div` → `S1` 立即变红；
   - 变异 2：撤回 `for continue` 先步进改为直跳收尾块 → `S10` 立即变红；
   - 变异 3：撤回语句级 `@trusted` 写集 `havoc` → `S8` 立即变红；
   - 变异 4：撤回嵌套内层循环写入集并入外层 `Modifies` → `S3` 立即变红。

---

## 6. 影响面预测（`impact-predict`）

本单不触碰现行前端/语义/所有权/后端检查规则，预期全仓 `.jn`/`.jni` 在 `jenny check` 下的诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 7. 待用户裁定项

1. **范围冲突（`SCOPE_CHANGE`）：`compiler/tests/parser/run_tests.ts:546-564` 遗留 FVM-1 占位测试与本单严格文件边界矛盾**
   - **现状与实测证据**：
     - `compiler/tools/regress.ts:176` 的常驻门禁 `E8` 运行 `compiler/tests/parser/run_tests.ts`（当前基线 35/35 通过）。
     - 其中 `compiler/tests/parser/run_tests.ts:546-564`（FVM-1 落地）执行 `node src/jenny.ts verify --json demo.jn`（`demo.jn` 为不存在路径），硬断言 `status === 2`、`report.status === "unimplemented"`、`report.phase === "FVM-1"`、`report.plannedPhase === "FVM-2"`、`report.target === "demo.jn"`。
     - 本单交接单 §2.1 #6 要求将 `compiler/src/fv/index.ts#runVerifyCli` 替换为真实形式化验证 CLI（输出 `VerificationReport` JSON Schema，缺失目标/静态错误返回退出码 `1`，求解器缺失/超时/`unknown` 返回退出码 `2`），同时 §4 #1 要求 `node compiler/tools/regress.ts --full` 全绿；但 §0（第 13 行）与 §2.2（第 74 行）明确禁止修改 `compiler/src/fv/**` 与 `compiler/tests/fv/**` 之外的任何文件（用于与并发批次 `B-20261213-s3-spin-3` 保持物理 0 重叠）。
     - 若不修改 `compiler/tests/parser/run_tests.ts:546-564`，真实 `runVerifyCli` 上线后 `E8` 必红，无法过全量 `regress`。
   - **待拍板选项**：
     - **选项 A（推荐）**：授权本单在实施阶段**额外修改 `compiler/tests/parser/run_tests.ts:546-564`**（仅替换该 19 行占位用例为 FVM-2 真实 `jenny verify --json` 懒加载冒烟断言，不触碰该文件其余部分），其余严格限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`。
     - **选项 B**：维持本单严格 0 修改 `compiler/tests/parser/run_tests.ts`，暂挂本单（`HOLD`），待并发批次 `B-20261213-s3-spin-3` 合入或先单开小单解除 `E8` 占位绑定后再继续。
     - **选项 C（不推荐）**：不改 `compiler/tests/parser/run_tests.ts`，在 `fv/index.ts` 为不存在路径或特定参数保留临时兼容补丁（需登记 `TEMP` 台账并由 `FVM-4` 退役，破坏 CLI 失败关闭一致性）。

---

## 8. 请验收线确认项

以下三项在现行规范与交接单已有明确依据，仅请验收线确认工程口径：

1. **`FV_*` 报告码不修改 `R15`**：因本单禁改 `docs/design/specs/reference/` 与 `compiler/src/diagnostics/`，`FV_UNSUPPORTED_CONSTRUCT`、`FV_GOAL_FALSIFIED`、`FV_SOLVER_MISSING`、`FV_SOLVER_VERSION_TOO_OLD`、`FV_SOLVER_TIMEOUT`、`FV_SOLVER_UNKNOWN`、`FV_STATIC_CHECK_FAILED` 在 `FVM-2` 中定义为 `compiler/src/fv/types.ts` 内的验证器报告/CLI 结构化码字符串，不新增修改 `R15` `E08xx` 登记表。
2. **目录输入与默认字长（对齐 `formal_verifier_mvp_design.md` §6.2 / `MVP-Q9`）**：未传 `--target-bits` 时默认 64 位；传 `--target-bits=32|64` 按指定位宽经 `prepareCheckedCoreProgram(..., { targetPtrBytes })` 重跑前置类型检查与验证；当 `<target>` 为目录时，按字典序递归收集 `.jn` 文件（以及无配对 `.jn` 的独立 `.jni`）逐模块验证并聚合到单一 `VerificationReport`。
3. **自递归调用归纳假设与档位组合（对齐 `P-41` §3.1.1 跨档铁律）**：在 `FVM-2` 标量自递归调用点，恒检查 `callee_requires`；`full` 档检查 `decreases_nonneg` 与 `decreases_strict`；返回值及 `mut` 实参 `havoc` 后，仅在 `contracts`/`full` 档（即同次验证正在证自身 `ensures`）注入自身 `ensures` 归纳假设，`panic_free` 档不注入 `ensures` 假设（避免未证假设漏入）。

---

## 9. 需留意事项（告知）

- 宿主机已预装 `Z3 5.4.1`（`/home/ubuntu/.local/bin/z3`，且 `JENNY_SMT_BIN` 已指向该路径），满足 `>= 4.12.0` 要求；实测 Z3 5.4.1 中 `(set-option :rlimit N)` 为单次 `check-sat` 增量预算，`(pop 1)` 后自动重置不跨目标污染。
- `S3-Spin-1` 已在 `compiler/src/jenny_cli.ts`（`check`/`run`/`build`/`test`）与 `compiler/src/check_file.ts#prepareCheckedCoreProgram` 落地 `--target-bits=32|64` 单源支持，且 `jenny_cli.ts:1473-1476` 已将 `verify` 全部参数原样透传给 `fv/index.ts#runVerifyCli`，因此本单零需改动 `jenny_cli.ts` 或 `check_file.ts`。
- 依用户决策 Q1 选 A（[`T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md`](../../orchestrator/batches/B-20261213-fvm-2/decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md)），本单同步更新了 `compiler/tests/parser/run_tests.ts:546-564` 的 `FVM-1` 占位断言为 `FVM-2` 真实 CLI 懒加载冒烟断言（仅改该 19 行）；与并发批次 `B-20261213-s3-spin-3` 保持其余文件零重叠。
- 本单未改动任何编译器台账（`compiler.md` / `spec_gap_ledger.md`）或提案正文（交接单范围限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`），**无需更新台账**；`E51`/`E52` 常驻门禁接入与 `jenny-coding` Skill 刷新按路线留待 `FVM-4`。

## 10. 流程摩擦

- （第 0 步已报、本轮已由用户 Q1 拍板解决）交接单范围限制与 `E8` 存量占位测试冲突：用户决策 Q1 选 A 批准更新 `compiler/tests/parser/run_tests.ts:546-564` 后已根本闭环。

---

## 11. 实施与提交态自检实测（IMPLEMENTING，🔎 自检通过，待独立验收）

### 11.1 做了什么与修法性质

| 交付项 | 落点文件 | 行数 | 修法性质 | 说明 |
| :--- | :--- | --: | :-: | :--- |
| 公共 Schema 与错误码 | `compiler/src/fv/types.ts` | 157 | **根本** | 完整 `VerificationReport` / `FunctionVerifyReport` / `GoalReport` / `TcbEntry` / `CounterexampleModel` 不可变接口，含 `z3Version` / `targetBits` / `unknownCount` / `tcb_assumptions[]` |
| VIR 不可变表示 | `compiler/src/fv/vir.ts` | 223 | **根本** | 对齐设计文档 §3.2 + `MC1` + `MC3`（含 `RootId`/`VirRootStorage`/`VirViewDesc` 预留与 `slice_bad_length`/`slice_index_bounds` 分账） |
| 标量与控制流降级 + 失败关闭 | `compiler/src/fv/vir_lower.ts` | 1,994 | **根本** | `.jni`/`.jn` 契约合并、32/64 位整数映射、隐式算术/除零/移位目标、`.as<U>()` 零溢出、短路降分支、自递归 `requires`/`decreases`、语句级 `@trusted` 写集保留、全 AST 消费点 exhaustive 失败关闭 |
| 四步循环剪切与 `for` 去糖 | `compiler/src/fv/loop_cut.ts` | 747 | **根本** | 单次端点求值、`lo..=hi` 完成标志零伪溢出、`for continue` 先跳 `loop_step` 再进 `loop_latch`、递归写入集含嵌套循环并集、无环 CFG Kahn 拓扑排序 |
| 线性被动化 SSA / VCGen | `compiler/src/fv/vcgen.ts` | 384 | **根本** | Barnett-Leino $O(\|CFG\|)$ 被动化、按 `curReach` 守卫赋值与 `assume`（零背景污染）、Havoc 值域强制重注入、SSA 反向表与目标处可见变量快照 |
| 双档 SMT-LIB2 编码器 | `compiler/src/fv/smt_emit.ts` | 352 | **根本** | 默认 `Int` 档 `(set-logic ALL)` + 无量词向零截断 `jn_tdiv`/`jn_trem` + 常量模截断 `.as<U>()`；含位运算整函数切 `BitVec` 档（130 位有符号数学溢出/度量扩展 + `bvsdiv`/`bvshl`/`bvashr`） |
| Z3 驱动与看门狗 | `compiler/src/fv/solver_proc.ts` | 423 | **根本** | 四级探测 + `>= 4.12.0` 校验、增量 `(push 1)`/`(pop 1)`、`:random-seed 0`/`:timeout`/`:rlimit`、墙钟看门狗超时 `SIGKILL` 后重启重发公共前导（按 `this.proc !== proc` 隔离旧进程延迟 exit 事件） |
| S-expr 模型解码与反例还原 | `compiler/src/fv/counterexample.ts` | 247 | **根本** | 零第三方依赖 S-expr 解析器、兼容 `(model ...)` 与 Z3 5.4.1 直接列表、还原 `Int` 负数与 `BitVec` 补码、映射源码入参与失败点状态 |
| `jenny verify` CLI 与入口 | `compiler/src/fv/index.ts` | 683 | **根本** | 完整 CLI 选项解析、单文件/目录输入、`prepareCheckedCoreProgram(..., { targetPtrBytes })` 双字长前置检查、退出码 `0/1/2` 与文本/`--json`/`--tcb-report` 输出 |
| 双层验证测试套件 | `compiler/tests/fv/{unit_tests,z3_soundness_tests,run_tests}.ts` | 1,402 | **根本** | 纯 Node 单元与 SMT-LIB2 快照 8 组 + 真实 Z3 健全性正反例与变异锁 26 组（无 Z3 显式打印 `SKIPPED(no z3)`） |
| `E8` 占位测试同步（Q1 授权） | `compiler/tests/parser/run_tests.ts:546-564` | 19 | **根本** | 将 FVM-1 占位断言升级为 FVM-2 真实 `jenny verify --json` 懒加载冒烟断言 |

- **修法性质汇总**：根本 **11 项** / 补丁 **0 项** / 临时措施 **0 项**（`TEMP = 0`）。
- **实现提交**：
  - `98aed6739`：`feat(compiler)` — 落地 9 个 `compiler/src/fv/*.ts` 核心模块、3 个 `compiler/tests/fv/*.ts` 测试套件与 Q1 授权的 `compiler/tests/parser/run_tests.ts:546-564`；
  - `1a73bbea6`：`feat(compiler)` — 加固 `S3` 嵌套内层循环外层出口 Havoc 负例锁（撤回变异 M4 暴露外层 `invariant` 掩盖了出口路径）。

### 11.2 必做失败关闭防线（`FC-1`～`FC-16`）落地对照表

| 编号 | 落地 `文件:行号` |
| :-: | :--- |
| `FC-1` | `compiler/src/fv/vir_lower.ts:172-212`（`lowerVirType` 穷尽 10 种 `TypeExpr`） |
| `FC-2` | `compiler/src/fv/vir_lower.ts:460-844`（`lowerExprRaw` 穷尽 30 种 `Expr`） |
| `FC-3` | `compiler/src/fv/vir_lower.ts:482-565`（`IdentExpr` 拒 `staticKeys` / `FieldExpr` 仅放行 `evalBuiltinIntConst`） |
| `FC-4` | `compiler/src/fv/vir_lower.ts:518-550`、`1331-1340`、`1577-1594`（`ResultExpr`/`OldExpr`/`ReturnStmt` 与 `ensures`） |
| `FC-5` | `compiler/src/fv/vir_lower.ts:575-780`（一元 `-` 溢出、`+`/`-`/`*` 溢出、`/`/`%` 除零与 `MIN/-1`、`<<`/`>>` `shift_bounds` 与零值溢出） |
| `FC-6` | `compiler/src/fv/vir_lower.ts:370-399`、`782-796`（`applyCoercions` 穷尽 8 种 `Coercion`；`.as<U>()` 模截断；`.try_as` 拒） |
| `FC-7` | `compiler/src/fv/vir_lower.ts:872-1009`（`lowerSelfRecursiveCall` 仅放行直接自递归，其余全部 `FV_UNSUPPORTED_CONSTRUCT`） |
| `FC-8` | `compiler/src/fv/vir_lower.ts:798-811`、`1068-1102`、`1287-1300`（`IfExpr` 值/语句位与 `GuardStmt`） |
| `FC-9` | `compiler/src/fv/vir_lower.ts:1224-1255`（`ValStmt`/`VarStmt` 仅放行 `PatternBinding`/`PatternWildcard`） |
| `FC-10` | `compiler/src/fv/vir_lower.ts:1257-1285`、`1381-1463`（`AssignStmt` 仅放行空 `path` 局部标量与内建复合赋值，拒 `opCall`） |
| `FC-11` | `compiler/src/fv/vir_lower.ts:1310-1329`、`1465-1499`；`compiler/src/fv/loop_cut.ts:104-154`、`227-370`（无标签 `break`/`continue`、嵌套写集并集、四步剪切） |
| `FC-12` | `compiler/src/fv/vir_lower.ts:1501-1575`；`compiler/src/fv/loop_cut.ts:376-490`（`for lo..hi`/`lo..=hi` 单次求值、完成标志、`continue` 先跳 `loop_step`） |
| `FC-13` | `compiler/src/fv/vir_lower.ts:1105-1200`、`1342-1363`（语句级 `@trusted` 写集收集 + `havoc` + `tcbEntries`） |
| `FC-14` | `compiler/src/fv/vir_lower.ts:1372-1379`（`RaiseStmt`/`YieldStmt`/`MaskStmt`/`UncheckStmt`/`RcheckStmt`/`DropStmt` 全拒） |
| `FC-15` | `compiler/src/fv/vir_lower.ts:1632-1680`、`1910-1955`（泛型/变参/async/iter/mask/`T ! E`/`self`/`own`/`@verify struct` 全拒） |
| `FC-16` | `compiler/src/fv/solver_proc.ts:88-167`、`210-360`；`compiler/src/fv/index.ts:335-580`（前置错退出码 `1`、Z3 缺失/低版本/超时/`unknown` 退出码 `2`、看门狗重启重发前导） |

### 11.3 G2 先红与提交态实测记录（提交 `1a73bbea6`）

1. **G2 先写用例跑红实测**：在实现前的 FVM-1 占位基线上运行 `cd compiler && node tests/fv/z3_soundness_tests.ts`，实测 **0 通过 / 25 失败（25 / 25 全红）**。
2. **FVM-2 双层测试套件实测（`cd compiler && node tests/fv/run_tests.ts`）**：
   - 纯 Node 单元与 SMT-LIB2 快照套件（`tests/fv/unit_tests.ts`）：**8 / 8 通过**（0 失败）；
   - 真实 Z3 健全性套件（`tests/fv/z3_soundness_tests.ts`，`Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`）：**26 / 26 通过**（0 失败），总耗时 ~45s；
   - **两变量非线性乘除实测**：目标 `5` 个，证毕 `4`、证伪 `1`、`unknown = 0`（**`unknown` 率 `0%`**），总耗时 `2,291 ms`。
3. **导出副本 4 刀撤回变异验证（在 `git archive HEAD` 临时副本上执行，零污染工作区）**：
   - **M1（撤回 `smt_emit.ts` `jn_tdiv` 改为欧几里得 `div`）**：✅ **击杀**（退出码 `1`，`S1` 立即变红）；
   - **M2（撤回 `loop_cut.ts` `for continue` 先步进改为直跳 `latchBlock`）**：✅ **击杀**（退出码 `1`，`S10` 立即变红）；
   - **M3（撤回 `vir_lower.ts` 语句级 `@trusted` 写入集 `havoc`）**：✅ **击杀**（退出码 `1`，`S8` 立即变红）；
   - **M4（撤回 `loop_cut.ts` 嵌套 `while` 写入集并入外层）**：首轮实测发现原 `S3` 仅测外层 `invariant`（内层自身 havoc 掩盖了外层漏算），遂在 `1a73bbea6` 补齐外层出口 `s3_nested_exit` 负例，复测 ✅ **击杀**（退出码 `1`，`S3` 立即变红）。
4. **主控自检实测（`node tools/orchestrator.ts verify`，钉定提交 `1a73bbea`，耗时 `1234.9s`）**：
   - `preflight`：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
   - `impact_scan`（第 6 项）：通过，预期外变化 **0**（与 §6 `impact-predict` 全空一致）；
   - `patch_census`（第 8 项）：当前树 vs 基准树合计 `S=101 F=42 T=5 R=214 W=165 K=33 G=13`（净增 **0**）；
   - `formal`（第 9 项）：未触及 `formal/`，跳过；
   - **`regress`**：**50 / 50 通过**（含 `E8` 35/35、`E19` tsc 0 错、`E37` src 9/9 / runtime 0/0、`E38` 零退化、`E43` 144 文件 0 违规 / 47/47 自检）；
   - **`regress --catalog`**：一致（314 / 314）。
5. **文档审计（`cd compiler && node tools/docs_audit.ts`）**：退出码 `0`（0 失效链接）。

### 11.4 没做 / 交接

- **当前状态**：🔎 **自检通过，待独立验收**（最终实现提交 `1a73bbea6`）。
- **明确未做（按路线留待后续切片）**：
  - `struct`/`enum`/`T?`/元组/`char`/`struct invariant`/跨函数调用摘要与私有助手有界内联（留待 `FVM-3a`）；
  - `[]T`/`mut []T`/`[N]T` 视图别名描述符、`Elem_T` 透明泛型与封闭 `R17` 内建建模表（留待 `FVM-3b`）；
  - `compiler/tools/regress.ts` 接入常驻门禁 `E51`/`E52` 与刷新 `jenny-coding` Skill（留待 `FVM-4`）；
  - 本单无需更新台账（`docs/ledger/` 零变更）。

---

## 12. 返工轮修复与提交态自检实测（REWORK #1，🔎 自检通过，待独立验收）

### 12.1 返工修复表（对照 [`2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md`](../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md) §7）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 | 结论 |
| :--- | :--- | :--- | :--- | :-: | :--- | :-: |
| **缺陷 A**：`ensures` 形参名被返回点内层同名局部变量遮蔽劫持（`s03`/`s08`/`s10`） | 签名级契约作用域误走当前块 `lookupLocal` | `emitReturnEnsures`、`lowerSingleFn` 第 4 步原型检查、`OldExpr` 及所有带 `substMap` 的 `IdentExpr` 解析入口（含 `.jni` 配对契约） | 在 `vir_lower.ts` 新增唯一入口 `buildSignatureParamSubst(ctx)` 供全部 `ensures` 降级锚定函数签名形参；`IdentExpr` 在 `ctx.substMap !== null && e.declKey === undefined` 时禁止穿透 `lookupLocal`；并在 `D474` 口径裁定前，若返回点内层绑定遮蔽了 `ensures` 引用的形参，于单一入口报 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭 | **根本**（唯一解析入口收口，零按形状特判） | `z3_soundness_tests.ts`「缺陷 A 反例锁」（只读遮蔽、`mut` 遮蔽、异型 `bool` 遮蔽、配对 `.jni` 遮蔽 4 子用例） | **关闭** |
| **缺陷 B**：语句级 `@trusted` 漏检赋值/`val`/`var`/复合赋值右侧及子表达式调用写入（`w04`/`w06`） | `collectTrustedWrites` 仅在 `ExprStmt` 检表达式副作用，漏其余语句与块尾 | `ValStmt.value`、`VarStmt.value`、`AssignStmt.value`（`=` 与全复合赋值 `+=` 等）与 `opCall`、`ExprStmt.expr`、`IfExpr.cond/then/else`、`WhileStmt.cond`、`ForStmt.iter`、`Block.tail` 全 30 种 `Expr` | 在 `vir_lower.ts` 将 `collectTrustedWrites` 全部表达式位收敛至唯一 exhaustive 入口 `checkTrustedExpr`（全 30 种 `Expr` 分派，仅放行纯标量无副作用表达式，所有 `CallExpr`/重载/未知表达式一律 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭） | **根本**（唯一表达式副作用闸门，全 30 种 `Expr` 穷尽） | `z3_soundness_tests.ts`「缺陷 B 反例锁」（`z = g(mut x)`、`var w = g(mut x)`、`z += g(mut x)` 与纯标量赋值正例 4 子用例） | **关闭** |
| **测试锁 MB / MF / MG** | 现有测试套件缺少 3 项关键变异杀伤用例 | `smt_emit.ts` BitVec 无符号比较、`vir_lower.ts` `void` 落尾 `ensures`、`loop_cut.ts` 半开 `for` 隐含不变式上界 | 在 `z3_soundness_tests.ts` 补齐 3 组独立自包含变异锁（不引用 `docs/tests/`）并在导出副本实跑三刀撤回变异验证 100% 击杀 | **根本** | `z3_soundness_tests.ts`「变异锁 MB / MF / MG」3 组 | **关闭** |
| **可选项 #4（`w02`）**：`@trusted val y = ...` 后续读取 `y` 报 `FV_UNSUPPORTED_CONSTRUCT` | 完备性缺口（不破坏健全性） | 语句级 `@trusted` 声明新局部绑定后在后续语句引用 | 本轮保持失败关闭不变，明确留待 `FVM-3a` 随通用语句级 `@trusted` 摘要一并补齐 | 不阻塞（留待 `FVM-3a`） | 已有 `w02` 失败关闭覆盖 | **按计划延期** |

- **返工实现提交**：`e0469666f`（`compiler/src/fv/vir_lower.ts` + `compiler/tests/fv/z3_soundness_tests.ts`）；修法性质汇总：根本 **3 项** / 补丁 **0 项** / 临时措施 **0 项**；**无需更新台账**（`D474` 属基线 `jrt` 既有缺陷，待用户裁定）。

### 12.2 返工轮 G2 先红与提交态实测记录（提交 `e0469666f`）

1. **G2 先红复现**：在返工修复前把 5 组新用例加入 `tests/fv/z3_soundness_tests.ts` 运行，实测 **通过 29，失败 2**（缺陷 A、缺陷 B 精准跑红，MB/MF/MG 在正确实现上通过）。
2. **双层验证套件实测（`cd compiler && node tests/fv/run_tests.ts`）**：
   - 纯 Node 单元与 SMT-LIB2 快照套件（`tests/fv/unit_tests.ts`）：**8 / 8 通过**（0 失败）；
   - 真实 Z3 健全性套件（`tests/fv/z3_soundness_tests.ts`，`Z3 version 5.4.1 - 64 bit`）：**31 / 31 通过**（0 失败），合计 **39 / 39 通过**；
   - 两变量非线性乘除实测：目标 `5` 个，证毕 `4`、证伪 `1`、`unknown = 0`（`0%`），耗时 `5,652 ms`（并发负载下） / 独立单跑 `2,268–2,481 ms`。
3. **独立验收 92 条留出探针全量复测（`bash docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/run_probes.sh`）**：
   - 实测 **通过 92，失败 0（92 / 92 全绿）**（`s03`/`s07`/`s08`/`s10`/`w04`/`w06` 全数符合期望，无任何回归）。
4. **导出副本 MB / MF / MG 三刀撤回变异实测（`git archive HEAD` 临时副本，零污染工作区）**：
   - **MB（`smt_emit.ts` BitVec 无符号 `<` 改为有符号 `bvslt`）**：✅ **击杀**（退出码 `1`，30 通过 / 1 失败，`变异锁 MB` 精准变红）；
   - **MF（`vir_lower.ts` 删掉 `void` 函数自然落尾 `ensures` 检查）**：✅ **击杀**（退出码 `1`，30 通过 / 1 失败，`变异锁 MF` 精准变红）；
   - **MG（`loop_cut.ts` 半开 `for` 隐含不变式 `i <= hi` 收紧为 `i < hi`）**：✅ **击杀**（退出码 `1`，30 通过 / 1 失败，`变异锁 MG` 精准变红）。
5. **主控自检实测（`node tools/orchestrator.ts verify`，钉定提交 `e0469666`，耗时 `1022.5s`）**：
   - `preflight`：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
   - `impact_scan`（第 6 项）：通过，预期外变化 **0**；
   - `patch_census`（第 8 项）：合计 `S=101 F=42 T=5 R=214 W=165 K=33 G=13`（净增 **0**）；
   - `formal`（第 9 项）：未触及 `formal/`，跳过；
   - **`regress`**：**50 / 50 通过**（`E8` 35/35、`E19` tsc 0 错、`E37` src 9/9 / runtime 0/0、`E43` 144 文件 0 违规 / 47/47 自检）；
   - **`regress --catalog`**：一致。
6. **完整提交态预检（含第 2 项三件套闭环）与文档审计**：
   - 将交接单 `## 完成情况汇总（返工）` 调整至 `## 验收结论` 之后（提交 `c5aa91404`），重跑 `node tools/preflight.ts --task T-20261213-fvm-2-scalar-loop-smt-z3 --base develop`（耗时 `14.0s`）：第 1～8 项全通过（`impact_scan` 9763 个可比文件 0 预期外变化、`patch_census` 净增 0）、第 9 项跳过，退出码 `0`；
   - `cd compiler && node tools/docs_audit.ts`：退出码 `0`（0 失效链接，293 个文件）。

- **当前状态**：🔎 **自检通过，待独立验收**（最终实现提交 `e0469666f`）。


