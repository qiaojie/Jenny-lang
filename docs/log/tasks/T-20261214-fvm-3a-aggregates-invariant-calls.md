# 任务日志：T-20261214-fvm-3a-aggregates-invariant-calls（第 0 步触点扫描与设计卡）

- **任务 ID**：`T-20261214-fvm-3a-aggregates-invariant-calls`（`FVM-3a`）
- **所属批次**：`B-20261214-fvm-3a`（与 `B-20261214-p23b-p39-2` 物理 0 文件重叠并行）
- **工作分支**：`orch/T-20261214-fvm-3a-aggregates-invariant-calls`
- **基准 `HEAD`**：`057711e3e`（对照基准：`develop` @ `8cf01e03f`，已确认 `develop` 为 `HEAD` 祖先）
- **执行方**：`agy-code`（实施线，第 0 步）
- **交接单**：[`docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md`](../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)
- **权威上位依据**：
  - [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md)（§1.2–§1.3、§3.2、§3.5、§4.1–§4.2、§5.1、§6.2–§6.3 `FVM-3a`、§7 `S3`/`S6`/`S8`、§8 `MVP-Q1`～`Q10` 整案拍板）
  - [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md)（§3.1、§3.1.1、§4.2、§9 整案拍板）
  - [`R01`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md)、[`R02`](../../design/specs/reference/02_type_system.md)（§1.3 #9 `char` 标量值域与方法）、[`R05 §1.1 & §2.2`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)（配对可见性继承、`struct invariant` 边界）
  - 前序验收报告：[`2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md`](../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md)
  - 历史实测探针：[`x13_struct_invariant_private_method.jn`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x13_struct_invariant_private_method.jn)、[`x16_pub_field_breaks_invariant.jn`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x16_pub_field_breaks_invariant.jn)

---

## 1. 第 0 步触点扫描与实测盘点

### 1.1 基线环境、测试与门禁实测

- **Z3 环境实测**：`which z3` → `/home/ubuntu/.local/bin/z3`；`z3 --version` → `Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（满足 `>= 4.12.0`）。
- **Z3 5.4.1 `declare-datatype` + `BitVec` 实测**：在临时 `.smt2` 探针中运行 `(set-logic ALL)` + `(declare-datatype Opt_i64 ((mk_none) (mk_some (val_i64 (_ BitVec 64)))))` + 嵌套 `(declare-datatype Pair_bv ...)` + `((_ is mk_some) (f_b p))` + `(push 1)`/`(check-sat)`/`(pop 1)`，实测立即返回 `unsat`，确认 Z3 5.4.1 原生支持 `declare-datatype`、`(_ is ctor)` 判别子与 `BitVec` 字段组合。
- **既有 `fv` 双层套件实测**：`cd compiler && node tests/fv/run_tests.ts` 退出码 `0`：
  - 纯 Node 单元套件：**8 / 8 通过**；
  - 真实 Z3 健全性套件：**31 / 31 通过**（非线性乘除 5 目标：证毕 4、证伪 1、unknown 0，耗时 988ms；总耗时 27s）。
- **基线关键守卫实测**：`cd compiler && node tools/regress.ts --only E19,E37,E43` 退出码 `0`（总耗时 23.5s）：
  - `E19`：`tsc` **0 错误**（14.2s）；
  - `E37`：`src` 扫描 9 项 / 登记 9 项（复位 6、豁免 3），`runtime` 0/0，一致（8.0s）；
  - `E43`：扫描 **147 个文件**，**0 处违规**（白名单 2 项命中 2 处），规则自检 **47/47**（1.2s）。

### 1.2 全仓触点检索清单（逐文件结论，可供验收线同口径复核）

检索目录与命令：
1. `rg -n "src/fv|\./fv" compiler/src/ compiler/tools/ compiler/tests/`
2. `ls -la compiler/src/fv/ compiler/tests/fv/ && wc -l compiler/src/fv/*.ts`
3. 核查 `compiler/tests/parser/run_tests.ts:546-564`（`E8` 对 `jenny verify` 的 CLI 断言）与 `docs/orchestrator/batches/B-20261214-fvm-3a/fuzz_seeds.json`。

| 命中文件 / 目录 | 现状规模 / 行号 | 处置 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/fv/types.ts` | 157 行 | **改** | 保留全部 `FVM-2` 字段 100% 向后兼容；补全 `TcbEntry.calleeFnKey?`、`InlineRecord`、`TcbSummary` 与 `VerificationReport.tcb` |
| `compiler/src/fv/vir.ts` | 223 行 | **改** | 扩展 `VirExpr`（`char_lit`/`adt_ctor`/`adt_field`/`adt_is`）、`VirStmt`（`inline_scope`）、`VirFn`（`adtDefs`/`inlineRecords`） |
| `compiler/src/fv/adt.ts` | 新增 | **增** | 拆出纯值 ADT 降级（`struct`/`enum`/`T?`/元组/泛型实例化/别名展开/环检测）、`char` 字面量解码与 Unicode 标量值域约束、`.jni`/`.jn` 结构体合并与 `x16` 全私有字段守卫、递归类型范围与 `struct invariant` 谓词合成 |
| `compiler/src/fv/call_graph.ts` | 新增 | **增** | 拆出模块函数与固有/具体 `impl` 方法单源索引（按 `DeclKey` + `FnDecl` 引用配对 `.jni`/`.jn` 可见性/属性/契约/`Self` 类型）、调用图抽取、Tarjan SCC 互递归检测、被调优先拓扑序、私有助手有界内联资格判定 |
| `compiler/src/fv/tcb.ts` | 新增 | **增** | 拆出三档跨档组合 TCB 记账辅助（`trusted_fn`/`trusted_stmt`/`unverified_ensures`/`assumes_termination`）、`TcbSummary` 聚合与 `--tcb-report` 审计表文本渲染 |
| `compiler/src/fv/vir_ctx.ts` | 新增 | **增** | 轻量上下文与无环回调接口 `LowerOps`（类比 `backend/c99/context.ts` `C99EmitOps`），彻底消除 `vir_pat`/`vir_call` 与 `vir_lower` 间的值/类型循环依赖 |
| `compiler/src/fv/vir_pat.ts` | 新增 | **增** | 拆出 8 类 `Pattern` 匹配条件与解构绑定、`IsTestExpr` 与 `&&` 链式绑定传播、`GuardStmt`（含 `is`）、`MatchExpr`（含守卫与穷尽分支）、`ValStmt` 解构、`??` 空合并（`DivergeExpr` 失败关闭） |
| `compiler/src/fv/vir_call.ts` | 新增 | **增** | 拆出模块化函数/方法调用摘要（含具名/默认实参、`mut`/`mut self`/嵌套字段写回、`old(...)` 快照、跨档 AST 契约重译、同模块 `pub` 调用点 `struct_invariant` 检验、TCB 记账）、自递归 `decreases`、私有助手有界内联（`MAX_INLINE_DEPTH = 4`）、封闭 `char` 标量内建建模 |
| `compiler/src/fv/vir_lower.ts` | 2,106 行（77 KB） | **改（大幅瘦身重构）** | 仅保留表达式/语句主分派、聚合体构造与嵌套字段纯函数式写回、`struct invariant` 入口假设/构造点/全出口校验、语句级 `@trusted` 写集（含字段根与调用失败关闭）及多函数降级编排；**完整保留 `D474` 返回点形参遮蔽失败关闭防线** |
| `compiler/src/fv/loop_cut.ts` | 747 行 | **改** | 适配 `inline_scope` 返回路由栈与 `Modifies(body)` 递归（`mut` 实参调用已降为 `havoc`/根变量 `assign`，自动纳入 `Modifies` 彻底闭环 `S3`） |
| `compiler/src/fv/vcgen.ts` | 384 行 | **改** | `substExpr` 覆盖新增 `VirExpr` 变体（`char_lit`/`adt_ctor`/`adt_field`/`adt_is`），保留 `enforceRange` 标志透传给 `smt_emit` |
| `compiler/src/fv/smt_emit.ts` | 352 行 | **改** | `Int`/`BitVec` 双档拓扑有序发射 `declare-datatype`、构造器/选择子/判别子 `(_ is ...)`、`char` Unicode 标量值域及嵌套 ADT 字段递归范围断言（`S6`）、`char` 比较与转型 |
| `compiler/src/fv/solver_proc.ts` | 423 行 | **不改** | Z3 探测、增量 `push`/`pop`、`rlimit`、看门狗重发前导已完备，本单无需改动 |
| `compiler/src/fv/counterexample.ts` | 247 行 | **改** | S-expr 解码器扩展支持 `char`（`'A'` / `U+XXXX`）、`T?`（`null`/`some(...)`）、元组、结构体与枚举变体可读渲染 |
| `compiler/src/fv/index.ts` | 683 行 | **改** | 改按调用图被调优先拓扑序逐函数降级与 Z3 求解，实时维护 `calleeOutcomes` 供调用方精确记 TCB；接入 `tcb.ts` 输出 `--tcb-report` 与 `VerificationReport.tcb` |
| `compiler/tests/fv/unit_tests.ts` | 442 行 | **改** | 更新 `FVM-2` 失败关闭列表中现已支持的项（`char`/`struct`/`enum`/`T?`/元组/跨调用/`match`/`@verify struct`），新增 `FVM-3a` ADT 双档 SMT 快照、`char` 公式、SCC 互递归、内联超深、`--tcb-report` 单测 |
| `compiler/tests/fv/z3_soundness_tests.ts` | 1,200 行 | **改** | 保留全部 `FVM-2` 31 项正反例与锁，新增 `FVM-3a` 正例与 `S3`/`S6`/`S8`(`x13`/`x16`)/跨档 TCB/互递归/内联深度全套 Z3 健全性锁 |
| `compiler/src/jenny_cli.ts` | `:109, :1474` | **不改** | 已按 `E43` 规则 9c 懒加载 `./fv/index.ts` 并透传全部 `verify` 参数（含 `--tcb-report`），交接单严禁触碰 |
| `compiler/tools/lower_import_guard.ts` | `:24-30, :288-326` | **不改** | 规则 9a/9b/9c 已完整覆盖 `src/fv/**` 任意新增文件，交接单严禁触碰 |
| `compiler/tests/parser/run_tests.ts` | `:546-564` | **不改** | 仅断言缺失目标返回退出码 `1`、`schemaVersion: 1`、`FV_TARGET_NOT_FOUND`，与 `FVM-3a` 100% 兼容 |
| `compiler/src/{syntax,verify,sema,backend}/**`、`compiler/tools/regress.ts`、`docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**` | — | **不改** | 严格遵守交接单 §1 文件边界红线（与 `B-20261214-p23b-p39-2` 物理 0 重叠） |

### 1.3 `CoreModuleFile` 聚合体与 `invariant` AST 形态实测核查（回答交接单 §3 #2）

在临时目录构造 5 组实测探针（配对 `.jni`/`.jn` 含 `@verify pub struct` + `InvariantClause`/`InvariantBlock` + 固有 `impl`；聚合体/枚举/泛型结构体/元组/`T?`/`match`/`is`/`??`/`char`/嵌套字段写；关联函数/具体 Trait `impl`/自定义 `impl Eq`/类型别名），调用 `compiler/src/check_file.ts#prepareCheckedCoreProgram`（`targetPtrBytes = 8`）实测结果如下：

1. **配对 `.jni`/`.jn` 中 `StructDecl` 与 `ImplDecl` 并不原地合并，必须由 `fv/` 按 `DeclKey` 合并**：
   - `coreFiles` 同时包含 `paired.jn`（`coreFiles[0]`）与 `paired.jni`（`coreFiles[1]`，`entryBlueprintFiles[0]`）；
   - **`StructDecl`**：`.jni` 侧 `StructDecl` 持有 `@verify` 属性、权威字段 `vis`、字段 `default` 与全部 `InvariantClause`/`InvariantBlock`（实测 `paired.jn` 侧重述的 `StructDecl` `attrs: []` 且不含 `InvariantClause`/`InvariantBlock`！）；
   - **`struct invariant` 表达式形态**：实测字段必须通过 `self.lo`（`FieldExpr(SelfExpr, "lo")`）访问（裸写 `lo` 前端报 `E0347`）；`InvariantClause` 含单个 `expr: Expr`，`InvariantBlock` 含 `exprs: readonly Expr[]`（每个表达式已带 `ty = TypeName("bool")`）；
   - **`ImplDecl` 与可见性继承**：实测 `.jn` 省略 `pub` 时，`jnImpl` 方法与 `jnHelper` 的 `FnDecl.vis === null`，而 `.jni` 侧对应项为 `vis: "pub"`、带 `@verify` 与 `contracts`；**因此判定函数/方法是否为 `pub`、私有或取契约时，必须合并为 `effectiveVis = bpFn?.vis ?? implFn.vis`**，绝不能只看 `.jn` 侧 `implFn.vis`！
   - **`CallExpr.inst.callee.fn` 指向**：实测同模块配对调用中 `inst.callee.fn` 指向 `.jn` 侧 `FnDecl`（`body !== null`），无实现体的外部声明指向 `.jni` 侧 `FnDecl`；因此函数索引表必须同时将 `implFn` 与 `bpFn` 对象引用映射到同一份规范 `ModuleFnEntry`。
   - **`impl` 块中的 `Self` 类型**：实测 `fn new_c(m: i64) -> Self` 的 `ret.type` 为 `TypeName { path: ["Self"], declKey: undefined }`（未预先替换为 `Counter`），因此类型降级必须携带 `currentSelfTy` 展开 `Self`。
2. **枚举 / 构造 / 可空 / 元组 / `char` 精确 Core AST 形态**：
   - 结构体记录构造 `Outer { inn: ... }`：`ConstructExpr`，`head = RecordHead(TypeName(declKey="<main>:Outer", declSegs=1))`，省略的带默认值字段不在 `init.items` 中，须从合并后的 `FieldDecl.default` 补全；
   - 枚举单元变体 `Shape.Unit`：`FieldExpr(target = IdentExpr("Shape", declKey="<main>:Shape"), name = "Unit", ty = Shape)`；
   - 枚举元组变体 `Shape.Pair(1, 2)`：`CallExpr(callee = FieldExpr(IdentExpr("Shape"), "Pair"), inst.callee = { kind: "ctor" }, ty = Shape)`；
   - 枚举记录变体 `Shape.Rect { w: 3, h: 4 }`：`ConstructExpr`，`head = RecordHead(TypeName(path=["Shape","Rect"], declKey="<main>:Shape", declSegs=1))`；
   - 可空字面量与提升：`val o1: i64? = null` 为 `NullExpr(ty = TypeName("null"), coerce = [{ kind: "NullLift", to: TypeNullable(i64) }])`；`val o2: i64? = 42` 为 `LiteralExpr(ty = i64, coerce = [{ kind: "NullLift", to: TypeNullable(i64) }])`；
   - 空合并 `o ?? 0`：`BinaryExpr(op: "??")`；`o ?? return 0` 右侧为 `DivergeExpr(form: "return")`；
   - 模式匹配：`MatchExpr` 含 `arms`（`PatternVariant` / `PatternSome` / `PatternLiteral(null | int | bool | char)` / `PatternTuple` / `PatternBinding` / `PatternWildcard`，`guard: Expr | null`）；`IsTestExpr` 可独立出现或作为 `&&` 左侧（`if o is some(n) && n > 0`）或 `GuardStmt.cond`；
   - 嵌套字段写 `out.inn.a = 10` / `out.inn.b += 2` / `self.lo += d`：`AssignStmt`，`target = LValue { base: "out" | "self", path: [field("inn"), field("a")] }`；
   - 关联函数 vs 方法调用：`P.mk(5)` 的 `inst.call = { recvTy: null, implId: "|P" }`；`p.get()` 的 `inst.call = { recvTy: TypeName(P), implId: "|P" }`；具体 `impl Metric for P` 的 `p2.score()` 的 `inst.callee = { kind: "fn", fn: score }`、`inst.call = { recvTy: TypeName(P), implId: "Metric|P" }`；
   - **高危 Soundness 实测发现——自定义 `impl Eq`**：
     - 编译器自动派生结构相等（`Inner == Inner`、`Shape == Shape`、`t == (1, true)`、`o == null`、`c == c2`）：`BinaryExpr("==")` 上 `inst.opCall === undefined` 且 `inst.callee` 为 `undefined` 或 `{ kind: "builtin", label: "==" }`；
     - **用户自定义 `impl Eq for CustomEq`**：实测 `a == b` 的 `BinaryExpr("==")` 上 **`inst.opCall` 为 `undefined`，而 `inst.callee` 为 `{ kind: "fn", fn: FnDecl("eq") }`**！因此判别“内置结构相等 vs 用户算符重载”**必须同时拦截 `inst.opCall !== undefined` 与 `inst.callee !== undefined && inst.callee.kind !== "builtin"`**，绝不可只看 `inst.opCall` 导致把自定义 `Eq` 误编码为结构相等！
   - **类型别名未预展开**：实测 `type AliasEq = CustomEq` 的参数节点 `Param.type` 仍为 `TypeName("AliasEq", declKey: "<main>:AliasEq")`，必须复用中立层 `sema/type_subst.ts#expandAliasWithMap` 展开后再降级。
   - **`char` 常量/内建/转型/转义**：`char.MIN`/`MAX`/`REPLACEMENT_CHAR`/`BITS` 为 `FieldExpr(IdentExpr("char"), name)`；`char.from_u32`/`len_utf8`/`is_ascii*` 为 `CallExpr` + `inst.callee = { kind: "builtin", label: "char.*" }`；`c.as<u32>()` 与 `c.as<i64>()` 均为 `CastExpr(checked=false)`；词法转义（`compiler/src/frontend/lexer.ts:321-339`）支持 `\\` `\"` `\'` `\n` `\t` `\r` `\0` `\u{1..6 hex}`。

---

## 2. 模块 DAG 拆分方案与无平行状态表核查（回答交接单 §3 #1）

严格遵守 `E43` 第 9 条（`src/fv/**` 仅允许导入 `node:*`、`src/fv/**`、`src/core/**`、`src/sema/**`、`src/check_file.ts`、`src/frontend/span.ts`）与 `E37`（**0 个模块级可变变量**），将原 77 KB 的 `vir_lower.ts` 按职责拆解为 14 个严格无环 DAG（0 值循环、0 类型循环）模块：

| 层 | 模块 | 核心职责 | 精确出向导入（均在 E43 9a 白名单内） | 模块级可变状态 |
| :-: | :--- | :--- | :--- | :-: |
| L0 | `fv/types.ts` | 公共选项、`GoalKind`、`TcbEntry`（增可选 `calleeFnKey?`）、`InlineRecord`、`TcbSummary`、`VerificationReport`（保留全部 FVM-2 字段并增 `tcb`） | `../frontend/span.ts` | **0** |
| L1 | `fv/vir.ts` | `VirType`、`VirAdtDef`、`VirExpr`（增 `char_lit`/`adt_ctor`/`adt_field`/`adt_is`）、`VirStmt`（增 `inline_scope`）、`VirFn`（增 `adtDefs`/`inlineRecords`）、`VirCfg` | `../frontend/span.ts`、`./types.ts` | **0** |
| L2 | `fv/adt.ts` | 纯值 ADT 类型降级与别名/泛型展开（复用 `sema/type_subst.ts`）、递归/含禁止字段类型环与边界拦截、`char` 字面量解码与 Unicode 标量值域约束、`.jni`/`.jn` 结构体合并与 `x16` 全字段私有守卫、结构体字段更新/构造器命名与递归 `struct invariant` 收集器 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/type_names.ts`、`../sema/type_subst.ts`、`./types.ts`、`./vir.ts` | **0** |
| L3 | `fv/call_graph.ts` | 模块函数/固有 `impl`/具体 Trait `impl` 索引（`.jni`/`.jn` 配对与可见性/契约合并）、静态调用图抽取、Tarjan SCC 互递归检测（`\|SCC\| >= 2` 失败关闭）、被调优先拓扑序排序、私有助手有界内联资格判定（`MAX_INLINE_DEPTH = 4`） | `../core/ast.ts`、`../frontend/span.ts`、`../sema/type_names.ts`、`./types.ts`、`./adt.ts` | **0** |
| L4 | `fv/tcb.ts` | 三档跨档组合 TCB 记账（`trusted_fn`/`trusted_stmt`/`unverified_ensures`/`assumes_termination`）、`TcbSummary` 聚合、`--tcb-report` 审计表与有界内联展开清单格式化 | `./types.ts` | **0** |
| L5 | `fv/vir_ctx.ts` | `FvLowerError`、`FnLowerCtx`、`LowerOps` 回调接口、作用域/临时量/目标构建、`D474` 遮蔽形参快照与签名形参代入辅助 | `../core/ast.ts`、`../frontend/span.ts`、`../sema/const_eval.ts`、`./types.ts`、`./vir.ts`、`./adt.ts`、`./call_graph.ts` | **0** |
| L6 | `fv/vir_pat.ts` | 8 类 `Pattern` 条件与绑定、`ValStmt` 解构、`IsTestExpr` + `&&` 左到右绑定传播、`GuardStmt`（含 `is`）、`MatchExpr`（含守卫与穷尽分支）、`??` 空合并（`DivergeExpr` 失败关闭） | `../core/ast.ts`、`../frontend/span.ts`、`../sema/type_names.ts`、`./vir.ts`、`./adt.ts`、`./vir_ctx.ts` | **0** |
| L6 | `fv/vir_call.ts` | 枚举元组构造器、封闭 `char` 标量内建、模块化调用摘要（`requires`/同模块 `pub` 调用点 `struct_invariant`/`mut`+`mut self`+嵌套字段 `havoc` 与写回/`old(...)` 快照/跨档 AST 契约重译/TCB 记账）、自递归 `decreases`、私有助手有界内联（深度上限 4，`inline_scope`） | `../core/ast.ts`、`../frontend/span.ts`、`../sema/type_names.ts`、`./types.ts`、`./vir.ts`、`./adt.ts`、`./call_graph.ts`、`./tcb.ts`、`./vir_ctx.ts` | **0** |
| L7 | `fv/vir_lower.ts` | 表达式/语句主分派、`ConstructExpr`（含默认值与构造点 `struct_invariant`）、嵌套字段纯函数式写回、`pub fn` 入口假设与全 `S` 型出口 `struct_invariant`（私有函数绝不自动假设）、语句级 `@trusted` 写集、单函数与全程序降级入口（向后兼容 `lowerProgramToVir` 并提供 `analyzeProgramForVerify` + `lowerPlannedTarget`） | `../core/ast.ts`、`../frontend/span.ts`、`../sema/const_eval.ts`、`../sema/const_eval_builtins.ts`、`../sema/type_names.ts`、`./types.ts`、`./vir.ts`、`./adt.ts`、`./call_graph.ts`、`./vir_ctx.ts`、`./vir_pat.ts`、`./vir_call.ts` | **0** |
| L8 | `fv/loop_cut.ts` | 四步循环剪切、`for` 去糖、`Modifies(body)`（含 `inline_scope` 与调用 `havoc`/字段根 `assign` 自动闭环 `S3`）、`inlineRetStack` 路由内联助手内 `return` | `../frontend/span.ts`、`./types.ts`、`./vir.ts` | **0** |
| L9 | `fv/vcgen.ts` | 线性被动化 SSA（`substExpr` 覆盖新增 `VirExpr` 节点），维护 `enforceRange` 与 `visibleVars` | `../frontend/span.ts`、`./types.ts`、`./vir.ts` | **0** |
| L10 | `fv/smt_emit.ts` | `Int`/`BitVec` 双档拓扑有序 `declare-datatype`、`char` Unicode 标量值域与嵌套 ADT 递归值域断言（`S6`）、`adt_ctor`/`adt_field`/`adt_is`/`char_lit` 发射 | `./types.ts`、`./vir.ts`、`./vcgen.ts` | **0** |
| L11 | `fv/solver_proc.ts` | 保持不变 | 原有导入 | **0** |
| L12 | `fv/counterexample.ts` | S-expr 解码器扩展支持 `char`、`T?`、元组、结构体、枚举变体友好渲染 | `./types.ts`、`./vir.ts`、`./vcgen.ts` | **0** |
| L13 | `fv/index.ts` | 按调用图被调优先拓扑序逐函数降级+Z3 求解、实时沉淀 `calleeOutcomes`、组装 `tcb` 汇总与 `--tcb-report` 文本/`--json` 输出 | `node:fs`、`node:path`、`../check_file.ts`、`./types.ts`、`./tcb.ts`、`./vir_lower.ts`、`./loop_cut.ts`、`./vcgen.ts`、`./smt_emit.ts`、`./solver_proc.ts`、`./counterexample.ts` | **0** |

**平行状态表核查结论**：全程无平行类型推导表、无按裸名建键的第二张符号表（全部索引键为 `DeclKey` / `FnDecl` 引用，元组下标复用 `core/ast.ts#parseTupleFieldIndex`，类型别名与泛型代换复用 `sema/type_subst.ts#expandAliasWithMap`/`substTypeParamsStatic`，常量求值复用 `sema/const_eval.ts`），且 **0 个模块级可变变量**。

---

## 3. 核心机制详细设计（回答交接单 §3 #3 & #4）

### 3.1 聚合体 ADT 与 `char` 标量域（`Int` / `BitVec` 双档一致）

1. **ADT 确定性规范键与拓扑 `declare-datatype`**：
   - 每个具体聚合体类型按其规范标识建唯一 `VirAdtDef`：
     - `struct`：`S$<sanitizedDeclKey>[__<arg0>_...]`，单一构造器 `mk_<id>` 与字段选择子 `fld_<id>_<fieldName>`（空结构体 0 字段为 nullary 构造器）；
     - `enum`：`E$<sanitizedDeclKey>[__<arg0>_...]`，每变体构造器 `ctor_<id>_<variant>`，元组载荷选择子 `sel_<id>_<variant>_<idx>`，记录载荷选择子 `sel_<id>_<variant>_<fieldName>`；
     - `T?`：`Opt$<sanitizedInner>`，两构造器 `none_<id>` 与 `some_<id>`（选择子 `val_<id>`）；
     - 元组 `(T0, ...)`：`Tup$<sanitizedT0>_...`，单一构造器 `tup_<id>` 与选择子 `p0_<id>`, `p1_<id>`, ...。
   - `smt_emit.ts` 对 `vc.fn.adtDefs` 按依赖拓扑序（字段依赖在前、宿主在后）发射 `(declare-datatype <id> (...))`，其中每个整型字段在 `int` 档取 `Int`、在 `bitvec` 档取 `(_ BitVec W)`，每个 `char` 字段在 `int` 档取 `Int`、在 `bitvec` 档取 `(_ BitVec 32)`，**绝不混用 `Int` 与 `BitVec`**。
2. **`char` Unicode 标量值域与递归 Havoc 重注入（闭环 `S6`）**：
   - 统一递归函数 `emitTypeRangeConstraint(smtExpr, virType, mode)`：
     - `int`（仅 `int` 档）：`(and (<= MIN e) (<= e MAX))`；
     - `char`（**`int` 与 `bitvec` 双档均注入**）：
       - `int` 档：`(or (and (<= 0 e) (<= e 55295)) (and (<= 57344 e) (<= e 1114111)))`；
       - `bitvec` 档：`(or (bvule e (_ bv55295 32)) (and (bvule (_ bv57344 32) e) (bvule e (_ bv1114111 32))))`；
     - `struct` / `tuple`：对全部有范围约束的字段选择子做合取；
     - `option`：`(=> ((_ is some_<id>) e) <innerConstraint>)`；
     - `enum`：对全部含载荷变体做 `(=> ((_ is ctor_v) e) (and <payloadConstraints...>))` 合取。
   - 对所有 `enforceRange === true` 的 SSA 变量（函数入参、循环 `havoc`、调用返回值与 `mut` 实参 `havoc`、语句级 `@trusted` `havoc`）自动发射 `(assert <constraint>)`，从而任何从 `struct`/`enum`/`T?`/元组解构读出的 `char` 与嵌套整数字段均天然携带精确范围与合法 Unicode 标量域（代理项 `0xD800..0xDFFF` 不可达，且不漏边界溢出）。
   - `char` 标量操作支持：字面量、`char.MIN`/`MAX`/`REPLACEMENT_CHAR`/`BITS`、比较（`==`/`!=`/`<`/`<=`/`>`/`>=`）、`.as<IntType>()` 转型，以及封闭纯标量内建方法 `char.from_u32`、`len_utf8`、`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`（严格按 `R02 §1.3` #9，空白集 `{0x09,0x0A,0x0C,0x0D,0x20}` 不含 `0x0B`）。
3. **嵌套字段写回与纯函数式重建**：
   - `s.a.b = v` 或 `s.a.b += v`（含 `self.lo += d`）按字段路径自底向上通过 `adt_ctor` 保留兄弟字段选择子、仅替换目标字段，最终落成对根局部变量的 `assign s := newS`；
   - 写后立即可见、不误改其他字段，且 `loop_cut.ts#collectModifies` 自动收集根变量 `s` 入写入集。

### 3.2 `struct invariant` 精确假设与检验边界（闭环 `MB2` / `S8` / `x13` / `x16`）

1. **`x16` 全字段私有硬检查**：
   - 对任何标注 `@verify` 的 `StructDecl`，以及任何带 `invariant` 且在验证中被构造/引用/传递/返回的 `StructDecl`，核查合并后（`.jni` 优先）的全部 `FieldDecl`：只要存在任意 `vis !== null`（即 `pub` 或 `pkg`）字段，立即失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（退出码 `1`）。
2. **统一递归不变式展开 `collectStructInvariants(valExpr, virType)`**：
   - `struct`：展开 `S` 自身全部 `invariant` 子句（绑定 `self -> valExpr`，泛型结构体同步代换类型实参）+ 递归展开各字段上的不变式；
   - `tuple`：递归展开各分量；
   - `option`：`some` 分支蕴含内层不变式（`adt_is(some, v) ==> inv(val(v))`）；
   - `enum`：各载荷变体分支蕴含载荷不变式。
3. **四类精确边界站点**：
   - **入口假设（封堵 `x13`）**：仅当函数/方法有效可见性 `effectiveVis === "pub"`（且当前验证档位为 `"contracts"` 或 `"full"`）时，对其全部输入参数（`self`/`mut self`/`own self` 与普通参数，含嵌套含 `S` 的值类型）自动注入 `assume(inv)`；**私有函数与私有方法（`effectiveVis !== "pub"`）绝不自动注入 `assume(S.invariant)`**！
   - **构造位点**：任意验证函数内每处 `S { ... }` 构造，在 `"contracts"`/`"full"` 档发射 `Goal(kind: "struct_invariant", assumeAfter: true)`；
   - **`pub fn` 全出口**：在每个 `return` 与 `void` 自然落尾处，对全部 `S` 型（含嵌套 `S` 的元组/`T?`/枚举/外层结构体）输出——包含 `mut self`、非接收者 `mut s: S`、返回值 `-> S`、`own self -> S`——发射 `Goal(kind: "struct_invariant", assumeAfter: false)`；
   - **模块内 `pub` 调用点**：任意验证函数在同模块内调用 `effectiveVis === "pub"` 的函数/方法时，调用前对传入的全部含 `S` 实参（含 `self`）发射 `Goal(kind: "struct_invariant", assumeAfter: true)`，彻底封堵“中途写坏不变式再调同模块 `pub fn` 蹭其入口假设”的漏洞。

### 3.3 多函数调用顺序、`old(...)` 快照、`BitVec` 契约重译、有界内联与 TCB（回答交接单 §3 #3）

1. **调用图 SCC 检测与被调优先拓扑序**：
   - `call_graph.ts` 对入口模块全部函数/固有 `impl` 方法/具体 Trait `impl` 方法构建有向调用图（节点按规范 `fnKey` 建键，覆盖 `CallExpr.inst.callee.kind === "fn"`），运行 **Tarjan SCC**：
     - 任意 `|SCC| >= 2`（互递归）：该 SCC 内全部目标函数在验证计划阶段即标记为 `unsupported`（`FV_UNSUPPORTED_CONSTRUCT`：“Phase 1 暂不支持互递归调用环 ...”）；
     - `|SCC| == 1` 且含自环：标记 `isSelfRecursive = true`，走自递归 `requires` +（`full` 档）`decreases` 路径；
     - 对缩点后的无环 DAG 做**被调优先拓扑排序**（callees 在 callers 之前）。
   - `index.ts` 按此拓扑序逐函数执行 `lower → loop_cut → vcgen → smt_emit → Z3 solve`，并实时将每个函数的真实求解结果 `{ status, level }` 写入 `calleeOutcomes: Map<string, CalleeOutcome>`，确保验证调用方 `f` 时，同模块非自递归被调方 `g` 的真实证毕状态已 100% 确定！
2. **私有助手有界内联（`MVP-Q8` / `MM10`）**：
   - 触发条件（全部满足）：① 同模块；② 私有（`effectiveVis === null`）；③ 非递归（非自递归、非互递归 SCC 且不在当前 `inlineStack` 中）；④ 有函数体且未标 `@trusted`；⑤ 未声明 `requires` 与 `ensures`（`contracts.length === 0`）。
   - 最大内联深度 `MAX_INLINE_DEPTH = 4`（`depth = inlineStack.length + 1`；第 1～4 层允许展开，第 5 层 `depth > 4` 或命中递归环立即失败关闭报 `FV_UNSUPPORTED_CONSTRUCT` 并提示“请补写 requires/ensures 契约或标 `@verify`”）。
   - 内联执行机制：在 `vir_call.ts` 中绑定实参（`mut` 实参用新鲜临时变量承载），将被调方体包入 `VirStmt { kind: "inline_scope", retVar, body }`（内联体内的 `return` 经 `loop_cut.ts` 的 `inlineRetStack` 精准赋值 `retVar` 并跳转至 `inline_exit`，绝不误触发调用方出口 `ensures`！），随后将 `mut` 形参终值写回调用方实参位置（根变量或嵌套字段功能更新）；同步写入 `InlineRecord { callerFnKey, calleeFnKey, callSite, depth, chain }`。
3. **模块化调用摘要、`old(...)` 快照与 `BitVec` 跨档契约重译（`MVP-Q2`）**：
   - 适用于所有非内联、非自递归的静态解析函数/方法调用（`pub`/`pkg` 函数或方法、带契约私有函数、`@trusted` 函数、已装载外部模块函数）：
     1. 按源码从左到右求值全部实参（支持具名实参重排与缺省默认实参补齐），记录每个 `mut` 实参（含 `mut self` 及嵌套字段路径如 `out.inn`）的根变量与字段路径，并在调用前固化快照 `$pre_p`；
     2. 若为同模块 `pub` 被调方，先发射实参 `struct_invariant` 目标；
     3. **跨档契约重译机制**：`ModuleFnEntry` 始终以**原始 Core AST** 保留被调方的 `rawRequires` / `rawEnsures` 及其所属模块常量/类型上下文（含 `calleeSelfTy`）。在调用方 `FnLowerCtx` 中按调用方当前上下文实时降级 `rawRequires`（发射 `callee_requires`）与 `rawEnsures`（发射 `assume`）：
        - 因为 `VirExpr` 本身与编码档位解耦，`smt_emit.ts` 按调用方最终的 `vir.usesBitwise` 统一发射 `Int` 或 `BitVec`；
        - 若调用方已为 `BitVec` 档，被调方 `Int` 档契约 AST 自动在调用方以 `BitVec` 发射；若被调方契约自身含位运算，降级过程自动将调用方 `ctx.usesBitwise` 置 `true`，整函数升入 `BitVec` 档，**彻底杜绝 `Int`/`BitVec` 混编**！
     4. **`old(expr)` 快照规则**：降级 `callee.ensures` 时，`postSubst` 将 `mut` 形参绑定到 `havoc` 后的新符号变量、只读/`own` 形参绑定到调用前实参值，`oldSubst` 将全部形参绑定到调用前快照 `$pre_p`；`OldExpr` 切换至 `oldSubst` 降级内部表达式，天然支持 `old(x)`、`old(self)`、`old(self.lo)` 与任意多层 `old(s.a.b)`！
     5. **`havoc` 与 `S3` 写入集闭环**：对返回值与全部 `mut` 实参（含 `mut self`）执行 `havoc`（`enforceRange = true`，重注入嵌套整型与 `char` 标量域）；对于裸变量直接发射 `havoc x`，对于嵌套字段路径如 `out.inn.inc(1)` 发射 `havoc $post; assign out := updateField(out, ["inn"], $post)`——两者均被 `loop_cut.ts#collectModifies` 100% 捕获入外层循环 `Modifies(body)`，彻底闭环 `S3` `mut` 辅助函数变体！
     6. **跨档组合 TCB 记账（`MM4` / `P41-Q10`）**：
        - 查询 `outcome = calleeOutcomes.get(callee.fnKey)`；
        - `ensuresVerified = outcome?.status === "verified" && (outcome.level === "contracts" || outcome.level === "full")`；
        - `termVerified = outcome?.status === "verified" && outcome.level === "full"`；
        - 当注入 `assume(callee.ensures)`（或对 `pub` 被调方含不变式的输出注入 `assume(S.invariant)`）且 `!ensuresVerified` 时，强制记录 `TcbEntry { kind: "unverified_ensures", fnKey: ctx.fnKey, calleeFnKey: callee.fnKey, span: e.span, reason }`；
        - 当调用方处于 `"full"` 档且 `!termVerified` 时，强制记录 `TcbEntry { kind: "assumes_termination", fnKey: ctx.fnKey, calleeFnKey: callee.fnKey, span: e.span, reason }`。

### 3.4 `--tcb-report` 与 `--json` Schema 兼容性（回答交接单 §3 #4）

- **100% 向后兼容 `FVM-2`**：保留 `VerificationReport` 全部既有顶层字段（`schemaVersion: 1`, `target`, `targetBits`, `z3Version`, `z3Path`, `status`, `exitCode`, `verifiedCount`, `falsifiedCount`, `unknownCount`, `unsupportedCount`, `trustedCount`, `elapsedMs`, `functions`, `tcb_assumptions`, `errors`）与既有 `TcbEntry` 字段（`kind`, `fnKey`, `span`, `reason`，仅新增可选 `calleeFnKey?: string`）。
- **新增结构化字段**：
  - `VerificationReport.tcb: TcbSummary`：含 `total`、`trustedFnCount`、`trustedStmtCount`、`unverifiedEnsuresCount`、`assumesTerminationCount`、`entries: readonly TcbEntry[]`（与 `tcb_assumptions` 同源）、`inlinedHelpers: readonly InlineRecord[]`；
  - `FunctionVerifyReport.inlinedHelpers?: readonly InlineRecord[]`（可选，向后兼容）。
- **`--tcb-report` 文本审计表**：启用 `--tcb-report` 时，始终渲染完整审计节（含 0 项时的显式零信任声明），分列四类 TCB 计数与明细（调用方、被调方、源码位置、理由）以及有界内联展开清单（调用方、被调方、深度、调用链、调用点）。

---

## 4. 改什么 / 不改什么

### 4.1 改什么

1. 按 §2 的 14 模块无环 DAG 演进 `compiler/src/fv/**`，完整交付交接单 §2.1～§2.3 全部能力（聚合体 ADT、`char` 标量域与递归 Havoc 重注入、`struct invariant` 精确边界与 `x13`/`x16` 守卫、模块化调用摘要、`S3` `mut` 调用入 `Modifies`、私有助手有界内联 `MAX_INLINE_DEPTH = 4`、Tarjan SCC 互递归检测、三档跨档组合 TCB 与 `--tcb-report`）。
2. 保留 `FVM-2` 全部既有防线（含 `D474` 返回点遮蔽形参失败关闭防线、语句级 `@trusted` 副作用拦截、`jn_tdiv`/`jn_trem`、`for` `continue` 先步进、`BitVec` 整函数切档）。
3. 扩充 `compiler/tests/fv/unit_tests.ts` 与 `compiler/tests/fv/z3_soundness_tests.ts` 覆盖交接单 §4 #2 全部正反例与变异锁。

### 4.2 不改什么

- ❌ 严禁修改 `compiler/src/syntax/**`、`compiler/src/verify/**`、`compiler/src/sema/**`、`compiler/src/backend/**`、`compiler/src/jenny_cli.ts`、`compiler/src/check_file.ts`、`compiler/src/state_reset.ts`、`compiler/tools/regress.ts`、`docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**`。
- ❌ 不提前放宽 `D474` 返回点形参遮蔽失败关闭防线（等 `jrt`/C99 同步落地后再放宽）。
- ❌ 不实现 `[]T` / `mut []T` / `[N]T` / 视图别名描述符 / `Elem_T` 透明泛型 / 封闭 `R17` 切片与 `P-42` 内建表（留待 `FVM-3b`）。
- ❌ 不接入 `regress.ts` `E51`/`E52`（留待 `FVM-4`）。

---

## 5. 必做失败关闭（FC）防线清单（按 AST 消费点系统全覆盖）

任何未纳入 `FVM-3a` 子集的节点或边界条件一律报 `FV_UNSUPPORTED_CONSTRUCT`（退出码 `1`；求解器/环境类报退出码 `2`），严禁静默跳过或 `assume(true)`：

| 编号 | AST 消费点 / 边界类别 | `FVM-3a` 精确处置与失败关闭防线 |
| :-: | :--- | :--- |
| **`FC-1`** | **`TypeExpr` 全量 10 种** | 展开 `TypeAliasDecl` 与 `Self` 后：① `TypeName` 仅放行定宽/平台整数、`bool`、`char`、`void` 与可实例化的纯值 `StructDecl`/`EnumDecl`（无递归环、无未绑定泛型形参、所有字段/载荷递归合规）；内建非纯值类型（`f32`/`f64`/`i128`/`u128`/`str`/`String`/`literal`/`Vec`/`SlotBuf`/`InlineBuf`/`BumpArena`/`Phantom`/`never` 等）一律 `FV_UNSUPPORTED_CONSTRUCT`；② `TypeNullable`（`T?`）与 `TypeTuple`（`(T0, ...)`）递归检查内层/元素；③ `TypeRef`/`TypeConstArg`/`TypeArray`/`TypeSlice`/`TypeDyn`/`TypeFn`/`TypeResult` 一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-2`** | **`StructDecl` 与 `x16` 字段可见性防线** | 合并 `.jni`/`.jn` 字段可见性与 `invariant`：① 任何 `@verify struct` 或带 `invariant` 且参与验证的 `struct`，只要存在任意 `vis !== null`（`pub` 或 `pkg`）字段一律 `FV_UNSUPPORTED_CONSTRUCT`；② 含 `DelegateClause` 的 `struct` 一律 `FV_UNSUPPORTED_CONSTRUCT`；③ 递归/互递归 ADT 环一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-3`** | **`Expr` 标量/字面量/标识符（`LiteralExpr`/`IdentExpr`/`SelfExpr`/`NullExpr`/`ResultExpr`/`OldExpr`）** | `LiteralExpr` 仅放行 `int`/`bool`/`char`（非法/代理项 `char` 失败关闭），`float`/`string` 报 `FV_UNSUPPORTED_CONSTRUCT`；`IdentExpr` 拒 `static`、未知外部项及签名契约中非形参/被 `D474` 遮蔽形参；`SelfExpr` 仅在 `impl` 方法及 `struct invariant` 内合法；`NullExpr` 仅在可空上下文合法；`ResultExpr`/`OldExpr` 仅在 `ensures` 内合法 |
| **`FC-4`** | **`Expr` 算符与转型（`UnaryExpr`/`BinaryExpr`/`CastExpr`/`OwnExpr`）** | `UnaryExpr` 拒 `*`；`BinaryExpr` 须**同时拦截 `inst.opCall !== undefined` 与 `inst.callee !== undefined && inst.callee.kind !== "builtin"`**（封堵自定义 `impl Eq`/`Ord`/算符重载误当结构相等！），放行标量算术/位/移位/比较/短路 `&&`/`\|\|`、`char` 比较、自动派生聚合体 `==`/`!=`、`??`（右侧含 `DivergeExpr` 必报 `FV_UNSUPPORTED_CONSTRUCT`，`MVP-Q7`），拒孤立 `..`/`..=`；`CastExpr` 拒 `checked === true`（`try_as`），`.as<U>()` 仅放行整数↔整数与 `char`→整数；`OwnExpr` 仅对纯值支持类型透传数学值（其余失败关闭） |
| **`FC-5`** | **`Expr` 聚合体构造/访问/模式（`ConstructExpr`/`FieldExpr`/`TupleExpr`/`MatchExpr`/`IsTestExpr`/`IfExpr`）** | `ConstructExpr` 仅放行 `RecordHead`（纯值 `struct` 含默认值补齐、纯值 `enum` 记录变体），拒 `ScalarHead`/`ArrayHead` 及缺失无默认字段；`FieldExpr` 仅放行整型/`char` 内建常量、纯值 `struct` 字段、元组 `.pN`（复用 `parseTupleFieldIndex`）、`enum` 单元变体，其余失败关闭；`TupleExpr` 递归降级各元素；`MatchExpr` 逐臂降级含守卫与穷尽分支，不注入盲目 `assume(false)`；`IsTestExpr` 支持独立布尔测试与 `if`/`guard`/`&&` 链式绑定传播 |
| **`FC-6`** | **`Expr` 其余 12 种未支持表达式** | `DivergeExpr`、`IndexExpr`、`OptChainExpr`（`?.` 留待后续或 `FVM-3b`）、`PropagateExpr`、`AwaitExpr`、`TypeQueryExpr`、`CatchExpr`、`ClosureExpr`、`NewExpr`、`ArrayLitExpr`、`SpinExpr`、`ConstBlockExpr`、`ErrorExpr` 一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-7`** | **`CallExpr` 全分派与 SCC / 内联 / TCB 防线** | `inst.callee` 穷尽分派：① `ctor` 仅放行纯值枚举元组变体；② `builtin` 仅放行封闭 6 项 `char` 标量方法（其余内建一律 `FV_UNSUPPORTED_CONSTRUCT`）；③ `trait_method`/`fns`/`indirect`/缺失 `callee` 一律 `FV_UNSUPPORTED_CONSTRUCT`；④ `fn`：互递归 SCC（`\|SCC\| >= 2`）一律 `FV_UNSUPPORTED_CONSTRUCT`；带 `typeArgs` 或泛型/变参/`async`/`iter`/`T ! E` 被调方一律 `FV_UNSUPPORTED_CONSTRUCT`；私有助手内联深度 `> 4` 或命中递归环一律 `FV_UNSUPPORTED_CONSTRUCT`；规约表达式 `inSpecExpr` 中除封闭 `char` 标量内建外禁止函数调用；所有未以 `>= contracts` 证毕的被调 `ensures`/`pub` 输出不变式必记 `unverified_ensures`，`full` 档未以 `full` 证毕的被调方必记 `assumes_termination` |
| **`FC-8`** | **`Pattern` 全量 8 种** | 放行 `PatternWildcard`、`PatternBinding`、`PatternLiteral`（`int`/`bool`/`char`/`null`，拒 `float`/`string`）、`PatternSome`、`PatternTuple`、`PatternVariant`（纯值 `struct` 记录与 `enum` 单元/元组/记录变体）；`PatternOk`/`PatternErr` 一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-9`** | **`LValueSeg` 全量 4 种与 `AssignStmt`** | 仅放行纯 `field` 链（含 `self.f` 与多层 `s.a.b`）及无路径局部标量/聚合体赋值；`index`/`PlaceCall`/`deref` 一律 `FV_UNSUPPORTED_CONSTRUCT`；存在 `inst.opCall` 一律 `FV_UNSUPPORTED_CONSTRUCT`；复合赋值仅放行标量整型字段/变量 |
| **`FC-10`** | **`Stmt` 全量 17 种与 `@trusted` 写集** | 保留 `FVM-2` 对 `BreakStmt`/`ContinueStmt` 带标签失败关闭、`ForStmt` 仅放行单绑定整型区间、`RaiseStmt`/`YieldStmt`/`MaskStmt`/`UncheckStmt`/`RcheckStmt`/`DropStmt` 一律 `FV_UNSUPPORTED_CONSTRUCT`；语句级 `@trusted` `collectTrustedWrites` 扩展支持纯 `field` 左值（收集其根变量入 `havoc` 写集），仍对任意 `CallExpr`/重载/未支持表达式严格失败关闭（保留缺陷 B 全部防线） |
| **`FC-11`** | **`Coercion` 全量 8 种** | 放行 `NumWiden`、`LitWiden`、`NullLift`（`null -> T?` 与 `T -> T?`）；`ResultLift`/`ToDyn`/`ToHeapDyn`/`HeapUnbox`/`RcheckGuard` 一律 `FV_UNSUPPORTED_CONSTRUCT` |
| **`FC-12`** | **`struct invariant` 健全性边界（`x13` & `x16`）** | 私有函数/私有方法入口**绝不**自动 `assume(S.invariant)`；`pub fn` 入口仅在 `contracts`/`full` 档假设；构造点、`pub fn` 全部含 `S` 输出（`mut self`、非接收者 `mut s: S`、`-> S`、`own self -> S`、含 `S` 元组/`T?`/枚举/外层结构体）与模块内 `pub` 调用点必发 `struct_invariant` |
| **`FC-13`** | **`D474` 遮蔽防线 & `S6` 递归范围 & 求解器边界** | 完整保留 `emitReturnEnsures` 中被内层遮蔽形参的 `FV_UNSUPPORTED_CONSTRUCT` 防线；`smt_emit` 对所有 `enforceRange` SSA 变量递归发射整型与 `char` 标量域约束（`Int`/`BitVec` 双档一致）；前置静检错返回退出码 `1`，Z3 缺失/版本 `< 4.12.0`/超时/`unknown` 返回退出码 `2` |

---

## 6. 探针维度与双层测试矩阵设计（`compiler/tests/fv/`）

### 6.1 层 1：纯 Node 单元与 SMT-LIB2 快照（`unit_tests.ts`，无 Z3 恒跑）

1. **ADT `declare-datatype` 黄金快照（`Int` 与 `BitVec` 双档）**：验证嵌套 `struct`/`enum`/`T?`/元组拓扑排序声明、BitVec 档下字段全部为 `(_ BitVec W)` 且 `char` 为 `(_ BitVec 32)`（零 `Int` 混用）；
2. **`char` Unicode 标量值域公式快照**：验证 `Int` 档与 `BitVec` 档代理项排除公式及结构体嵌套 `char` 字段范围递归生成；
3. **Tarjan SCC 互递归与有界内联深度超限单测**：2 节点与 3 节点互递归 SCC 必报 `FV_UNSUPPORTED_CONSTRUCT`；深度 4 放行并产出 4 条 `InlineRecord`，深度 5 必报 `FV_UNSUPPORTED_CONSTRUCT`；
4. **`FVM-3a` 失败关闭矩阵**：`pub`/`pkg` 字段 `@verify struct`（含 `.jni` 声明 `pub`、`.jn` 省略场景）、含 `Vec`/`String`/`heap`/`[]T` 字段的 `struct`、自定义 `impl Eq`、`??` 右侧含 `return`/`break`、`trait_method`、闭包、浮点、数组、切片、`T ! E` 等均报 `FV_UNSUPPORTED_CONSTRUCT`；
5. **`--tcb-report` 文本与 `--json` `VerificationReport.tcb` 断言**：覆盖零 TCB、4 类 TCB 与有界内联记录的文本格式与向后兼容 JSON Schema；
6. **`counterexample.ts` ADT / `char` 反例还原单测**：解析并格式化 `char`、`some`/`none`、元组、`struct`、`enum` 的 Z3 S-expr 模型。

### 6.2 层 2：真实 Z3 健全性套件（`z3_soundness_tests.ts`）

1. **正例证毕**：
   - 配对 `.jni`/`.jn` 带 `invariant` 的纯值全私有 `struct`（`BoundedCounter` / `SpanRange`：构造、`pub fn` 读改、`mut self`、`own self -> Self`、非接收者 `mut s: S`、返回值与含 `S` 的元组/`T?` 维护不变式）；
   - 泛型实例化纯值 `struct`（如 `Box<i64>`）与 `type` 别名展开；
   - `enum`（无载荷/元组/记录变体）+ `match` 穷尽分支与守卫；
   - `T?` + `if x is some(v) && v > 0` + `guard x is some(v) else { return ... }` + `??` 短路保护除零；
   - 元组构造/解构 `val (a, b) = p`/`.p0`/`.p1`、结构体解构 `val S { x, y } = s`、嵌套字段写 `s.a.b = v`、结构相等 `==`/`!=`；
   - `char` 标量边界操作（`char.from_u32`、`len_utf8`、`is_ascii*`、`c.as<u32>()`、`char` 比较与 `BitVec` 档混合）；
   - 同模块 `pub` 函数/方法模块化调用摘要（含 `old(self.lo)` 与调用方 `BitVec` 档重译被调方 `Int` 档契约）；
   - 私有非递归无契约助手有界内联（深度 1、深度 4、含早退 `return` 与 `mut` 形参写回）；
   - 三档 `panic_free` / `contracts` / `full` 组合调用与 `--tcb-report` 输出。
2. **强制变异负例 `sat` / 拒绝锁**：
   - **`S3` `mut` 辅助函数变体**：循环体内调用 `mut` 辅助函数（及 `mut self` 方法与嵌套字段 `mut s.inn`）修改变量，外层 `invariant` 假定其不变 → 必出 `sat` 反例；
   - **`S8` `struct invariant` 守卫（`x13` & `x16`）**：
     - ① `x13`：`pub fn` 临时写坏不变式后调用私有方法，私有方法不得凭自动假设证成 `result >= 0`（必证伪）；
     - ② `x16`：含 `pub` 字段（及 `.jni` 含 `pub` 字段）的 `@verify struct` 与带 `invariant` 参与验证的 `struct` 必报 `FV_UNSUPPORTED_CONSTRUCT`（退出码 `1`）；
     - ③ 模块内 `pub fn` 临时打破不变式时调另一同模块 `pub fn` 必在调用点证伪 `struct_invariant`；
     - ④ 构造位点与 `pub fn` 出口（`mut self`、非接收者 `mut s: S`、返回值 `-> S`、含 `S` 元组/`T?`）破坏不变式必出 `sat` 反例；
   - **`S6` `char` 标量域**：代理项区间 `0xD800..0xDFFF` 不可达（断言 `!(0xD800 <= c.as<u32>() && c.as<u32>() <= 0xDFFF)` 证毕），循环 Havoc 后与结构体字段读出后 `char` 仍保合法标量域；错误断言 `c.as<u32>() <= 0xFFFF` 必出 `sat` 反例（如 `c > 0xFFFF`）；
   - **跨档 TCB 与互递归与超深内联**：`full` 调 `contracts`/`panic_free`/`@trusted`/未验函数精确产出 `unverified_ensures` 与 `assumes_termination`；互递归 SCC 必报 `FV_UNSUPPORTED_CONSTRUCT`；深度 5 私有助手内联必报 `FV_UNSUPPORTED_CONSTRUCT`；自定义 `impl Eq` 必报 `FV_UNSUPPORTED_CONSTRUCT`；
   - **保留全部 `FVM-2` 既有锁**（含 `D474` 遮蔽失败关闭、`@trusted` 副作用拦截、`S1`–`S8`/`S10`）。
3. **G4 导出副本撤回变异自证清单**（至少 5 刀，须 5/5 立即击杀）：
   - 变异 M1：撤回 `x13`（让私有方法入口自动 `assume(S.invariant)`）→ `x13` 负例锁必红；
   - 变异 M2：撤回 `x16`（跳过 `pub` 字段检查）→ `x16` 负例锁必红；
   - 变异 M3：撤回 `S3`（调用 `mut` 实参不发射 `havoc`/根赋值进 `Modifies`）→ `S3` `mut` 助手锁必红；
   - 变异 M4：撤回 Tarjan SCC 互递归拦截 → 互递归负例锁必红；
   - 变异 M5：撤回模块内 `pub` 调用点 `struct_invariant` 发射 → 模块内 `pub` 调 `pub` 负例锁必红。

---

## 7. 影响面预测（`impact-predict`）

本单主体位于 `compiler/src/fv/**` 与 `compiler/tests/fv/**`；按用户 Q1 决策 A 下沉用户 `Eq` 单一真值源至新建中立模块 `compiler/src/sema/user_eq.ts` 并由 `compiler/src/verify/decl_check/decl_index.ts` 等价复用（保持 `malformed` / `inherentCover` / `U1` / `P-38 Q6` 全量口径 100% 一致），预期全仓 `.jn`/`.jni` 在 `jenny check` 下诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 8. 待用户裁定项

无。

---

## 9. 请验收线确认项

以下 4 项在现行规范与已拍板设计文档中均有明确依据，呈请验收线核对工程口径：

1. **`x16` 全字段私有检查同时拒绝 `pub` 与 `pkg` 字段**：依据 [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md) §3.5 #3 item 4（“Phase 1 `@verify struct` 要求全部字段私有”）与 [`R05 §1.1`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md#11-结构体字段可见性fv-1fv-6)（`pkg` 字段允许同包其他模块直接写入字段而绕过本模块 `pub fn`），任何 `vis !== null`（`pub` 或 `pkg`）字段在 `@verify struct` 或携带 `invariant` 且参与验证的 `struct` 上均失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（含 `.jni` 声明 `pub`/`pkg` 而 `.jn` 省略修饰符的配对情形）。
2. **`@verify struct S` 的自动目标收集范围**：依据 [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md) §3.1（“`StructDecl` 标注时要求对其构造点、全部 `pub` 方法出口与模块内 `pub` 调用点静态证毕 `invariant`”），当目标模块含 `@verify(L) struct S` 时，先执行 `x16` 全字段私有检查（不合规直接报顶层 `FV_UNSUPPORTED_CONSTRUCT`），随后自动纳入本模块内所有针对 `S` 的固有 `impl S` 下的 `pub` 方法与 `pub` 关联函数（按 `L` 验证，除非方法自身另标 `@verify` 或由 `--level` 覆盖）；私有方法与顶层自由函数仍按各自 `@verify` / `--all` / 有界内联规则处理。
3. **`"panic_free"` 档下不自动注入 `assume(S.invariant)`**：依据 [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md) §3.1.1 与 [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md) §3.5 #1（`"panic_free"` 档不验证 `struct_invariant`），为严守跨档组合健全性（绝不无 TCB 地假设未证不变式），仅在 `"contracts"` / `"full"` 档对 `pub fn` 入口注入 `assume(S.invariant)` 并在构造点/出口/模块内 `pub` 调用点发射 `struct_invariant` 目标；`"panic_free"` 档既不发 `struct_invariant` 目标也不自动假设 `S.invariant`。
4. **`FVM-3a` 对泛型 Trait 方法、`dyn Trait` 与自定义 `impl Eq` 的边界处置**：依据 [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md) §1.2 & §6.3（`Elem_T` 透明泛型留待 `FVM-3b`，`dyn Trait` 留待 Phase 2）及 §1.3 实测（自定义 `impl Eq` 在 `BinaryExpr` 上写入 `inst.callee = { kind: "fn" }` 而非 `inst.opCall`），`FVM-3a` 对 `trait_method`、`fns`、间接调用及自定义二元算符重载（`inst.opCall !== undefined` 或 `BinaryExpr` 上 `inst.callee.kind !== "builtin"`）一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`；对具体 `impl Trait for ConcreteStruct` 上静态解析为 `{ kind: "fn" }` 的显式方法调用按普通模块化摘要正常处理。

---

## 10. 需留意事项（告知）

- **规范灰区：trait 实现方法与 `pkg` 函数不算 `struct invariant` 边界（建议入台账）**：按第 0 步确认项 4 答复，本单对 `drop(own self)` 析构钩子（经中立层 `core/drop_hook.ts#isDropHook` 判定）及未显式标 `pub` 的 `impl Trait for S` 方法与 `pkg` 函数统一按私有不变式语义处理（入口不自动假设 `S.invariant`，出口/调用点不发 `struct_invariant`），与 `structInvariantWeavePolicy` 显式 `pub` 判据对齐；鉴于 `pkg` 函数与 `impl Trait for S` 是否应作为跨模块不变式边界在规范中存在灰区，建议由项目负责人/验收线评估是否入台账跟踪。
- **`D474` 失败关闭防线继续保留**：虽然 `D474` 已于 2026-12-14 拍板按签名层形参解析契约，但 `jrt`/C99 尚未同步修改；按交接单 §1 要求，本单完整保留返回点遮蔽形参时的 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭防线，不提前放宽。
- **新登记既有台账 `D477`（`trait` 默认体 `@operator("==")` + 固有同名 `fn eq` 遮蔽三方分歧）**：`decl_index.ts:640` 按 `R03 §1.5 IT-4` 过滤默认体，而 `jrt` 与 C99 运行期均调用了默认体返回 `true`；已向 `docs/ledger/compiler.md` 领号登记 `D477`（待用户裁定，不在本单修复），本单 `fv` 侧保守不做 `inherentCover` 过滤以保证验证健全性。
- **新登记结构债台账 `D478`（`sema/const_eval.ts` 第三份 `explicitEqTypes` 收敛）与 `E43` 守卫后续项**：`sema/const_eval.ts:593, 747-763` 仍独立维护第三份 `explicitEqTypes`，因 `const_eval.ts` 受 `NEUTRAL_SEMA_GUARDED_FILES` 约束且本单按确认项 1 不修改 `compiler/tools/lower_import_guard.ts`，已登记 `D478` 并建议后续单将 `src/sema/user_eq.ts` 纳入 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`（同时锁死其反向隔离并完成 `const_eval.ts` 收敛）。
- 台账闭环：本单不关闭/改写交接单提及的 `D474`（按交接单要求继续保留 `D474` 失败关闭防线）；Q1 第 0 步核对中按 `implementation_sop.md §4.3` 向 `docs/ledger/compiler.md` 新登记 2 条既有台账 `D477`、`D478`（经 `ledger_seq.ts alloc D 2` 领号）。

---

## 11. 流程摩擦

- `tools/preflight.ts`（第 2 项三件套闭环核对）/ 提示词仅要求在任务日志写“无需更新台账” / 交接单对 `D474` 仅声明“保留失败关闭防线、不提前放宽”却被 `extractNamedLedgerIds` 误判为需更新台账，且 `hasStructuredLedgerExemption` 拒绝了带自定义加粗前缀 `- **台账与提案更新说明**：无需更新台账（...）` 的行格式 / 改为独立结构化行 `- 台账闭环：无需更新台账：...` 后重跑 preflight 通过。

---

## 12. 实施与自检实测记录（IMPLEMENTING，2026-12-13）

### 12.1 交付范围与代码提交

- **代码与测试提交**：`86fc68fdc`（`[agy-code] feat(compiler): FVM-3a 聚合体 ADT/char 标量域/struct invariant 边界/调用摘要/有界内联与 --tcb-report——单元 12/12 与 Z3 健全性 40/40 全过`）
- **严格零越界核对**：仅修改/新增 `compiler/src/fv/**`（14 个改动/新增模块，含 6 个新建无环 DAG 子模块：`adt.ts` 1124 行、`call_graph.ts` 787 行、`tcb.ts` 84 行、`vir_ctx.ts` 383 行、`vir_pat.ts` 829 行、`vir_call.ts` 927 行；8 个演进模块：`types.ts` 197 行、`vir.ts` 303 行、`vir_lower.ts` 2149 行、`loop_cut.ts` 779 行、`vcgen.ts` 408 行、`smt_emit.ts` 466 行、`counterexample.ts` 312 行、`index.ts` 770 行）与 `compiler/tests/fv/**`（`unit_tests.ts` 681 行、`z3_soundness_tests.ts` 1875 行）；`compiler/src/{syntax,verify,sema,backend}/**`、`jenny_cli.ts`、`check_file.ts`、`state_reset.ts`、`regress.ts`、`docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**` 零修改。

### 12.2 根因解决 / 临时补丁定性清单

本单全部 8 项核心交付均为**根本解决**（**0 项临时补丁**，无退役项）：

| 编号 | 交付项 | 定性 | 说明 |
| :-: | :--- | :-: | :--- |
| 1 | 纯值聚合体 ADT（`struct`/`enum`/`T?`/元组）拓扑 `declare-datatype` 与 `Int`/`BitVec` 双档无混用 | 根本解决 | `adt.ts` 单一类型实例化/拓扑排序 + `smt_emit.ts` 按函数模式统一发射字段 Sort |
| 2 | `char` Unicode 标量值域（`0x0000..=0xD7FF ∪ 0xE000..=0x10FFFF`）与 S6 递归范围重注入 | 根本解决 | `smt_emit.ts#emitTypeRangeConstraint` 对全部 `enforceRange` 变量（含嵌套 ADT 字段）递归注入整型与 `char` 双档值域 |
| 3 | 模式匹配（`match` 守卫、`is` 绑定传递、`guard is`、`val` 解构）与 `??` 短路 | 根本解决 | `vir_pat.ts` 统一分解为纯布尔测试与选择器提取，支持 `&&` 链式绑定传播与短路保护 |
| 4 | `struct invariant` 精确四边界与 `x13`/`x16` 守卫 | 根本解决 | `adt.ts` 合并 `.jni`/`.jn` 并拦截 `pub`/`pkg` 字段（`x16`）；`vir_lower.ts` 仅 `pub fn` 入口假设（私有绝不假设 `x13`），覆盖构造点、`pub` 全输出出口与模块内 `pub` 调用点 |
| 5 | 模块化调用摘要、跨档重译、`S3` `mut` 写回与 Tarjan SCC 互递归拦截 | 根本解决 | `call_graph.ts` 复用 `sema/type_subst.ts#resolveEffectiveFnContracts` + Tarjan 逆拓扑序；`vir_call.ts` 实时按调用方编码重译契约并将 `mut`/嵌套字段写回转为 `havoc` / 根 `assign` 自动进入 `loop_cut.ts` `Modifies` |
| 6 | 私有非递归无契约助手有界内联（`MAX_INLINE_DEPTH = 4`）与 `inline_scope` 早退 | 根本解决 | `vir_call.ts` 维护调用栈与深度计数，显式 `@verify` 排除内联（使超深提示真实可用），`loop_cut.ts` 支持 `inline_scope`/`inline_return` 干净控制流归并 |
| 7 | 三档跨档组合 TCB 账本（含 `panic_free` 补充 3）与 `--tcb-report` | 根本解决 | `tcb.ts` + `index.ts` 聚合 4 类 TCB 与有界内联记录，向后兼容 `VerificationReport` JSON Schema |
| 8 | 聚合体与 `char` 反例模型解码 | 根本解决 | `counterexample.ts` 基于 `VirAdtDef` 构造器映射递归还原 `struct`/`enum`/`T?`/元组与 `char` 码点 |

### 12.3 第 0 步核对补充逐项落实记录

| 补充项 | 落实方式与实测证据 |
| :--- | :--- |
| **补充 1（有效契约单一真值源）** | `call_graph.ts:38-42,576-583` 直接复用 `sema/type_subst.ts#blueprintContractKey` / `lookupFnBlueprintDecl` / `resolveEffectiveFnContracts` / `resolveImplTargetType`（合并 `.jni`/`.jn` 及 Trait 继承契约）；`impl Trait for T`（`implDecl.forType !== null`）在 `call_graph.ts:600` 强制 `inlineEligible = false` 走模块化摘要；Z3 锁 `trait_req_lock.jn` 验证 Trait 声明 `requires x > 0`、`impl` 省略时调用方传 `0` 必证伪 `callee_requires`。 |
| **补充 2（内联超限提示“或标 @verify”真实可用）** | 采用推荐方案：在 `call_graph.ts:605` 将显式标 `@verify` 的私有助手排除出有界内联（改走独立验证 + 模块化摘要）；单测 `unit_tests.ts:548-571` 实证在深度 5 调用链中对中间助手 `h3` 标 `@verify` 后可正常破链通过。 |
| **补充 3（`panic_free` 调用同模块 `pub` 组合健全性）** | `call_graph.ts:740-746` 尊重函数显式 `@verify("panic_free")` 不静默升档（若低于 `@verify struct` 要求档位，在 `structs` 中标 `partial` 并列出该函数）；`vir_call.ts:771-775,829-847` 在 `panic_free` 调用方未检调用点 `struct_invariant` 时，对同模块 `pub` 被调方 `ensures`/输出不变式强制记入 `TcbEntry(kind: "unverified_ensures")`；Z3 锁 `pf_inv_tcb.jn` 同时验证 `unverifiedEnsuresCount >= 1` 与 `Pos.status === "partial"`。 |
| **确认项 1（`x16` 同拦 `pub`/`pkg`）** | `adt.ts:373-388` 对 `vis !== null`（`pub` 与 `pkg`）统一报 `FV_UNSUPPORTED_CONSTRUCT`（含 `.jni` 标修饰符、`.jn` 省略情形）；单元与 Z3 `x16` 锁全过。 |
| **确认项 2（`@verify struct S` 全覆盖与 `partial` 报告）** | `call_graph.ts:684-750` 纳入本模块全部固有 `impl S` `pub` 方法/关联函数、构造 `S` 函数、`pub` 输出含 `S` 函数及以含 `S` 实参调用模块内 `pub fn` 的函数；`index.ts:621-647` 汇总 `VerificationReport.structs`，遗漏或低档位时标 `partial`；Z3 锁 `s8_unannotated_ctor.jn` 验证未标 `@verify` 的 `pub` 自由构造器破坏不变式必证伪。 |
| **确认项 4（`drop` 与未标 `pub` 的 `impl Trait for S`）** | `call_graph.ts:571-574` 复用 `core/drop_hook.ts#isDropHook` 与 `hostOfImpl`，将 `drop(own self)` 析构钩子及未标 `pub` 的 `impl Trait for S` 方法均设为 `isPubInvariantBoundary = false`（按私有不变式语义处理）；规范灰区已登记于 §10。 |

### 12.4 设计卡失败关闭防线（`FC-1`～`FC-13`）落点清单

| 编号 | 代码落点（`file:line`） |
| :-: | :--- |
| `FC-1` | `compiler/src/fv/adt.ts:614-878`（`lowerTypeToVir` 穷尽 `TypeExpr` 10 种，仅放行纯值标量/`char`/非递归纯值 `struct`/`enum`/`T?`/元组） |
| `FC-2` | `compiler/src/fv/adt.ts:231-388,690-810`（合并 `.jni`/`.jn` 结构体、`x16` `findNonPrivateStructField` 拦截 `pub`/`pkg`、`hasDelegateMember` 与递归 ADT 环检测） |
| `FC-3` | `compiler/src/fv/vir_lower.ts:353-520`（`LiteralExpr` 仅放行 `int`/`bool`/`char`、`IdentExpr` 拒 `static`/遮蔽、`SelfExpr`/`NullExpr`/`ResultExpr`/`OldExpr` 上下文守卫） |
| `FC-4` | `compiler/src/fv/vir_lower.ts:710-950`（`UnaryExpr`/`BinaryExpr` 在 `:730-735` 同时拦截 `inst.opCall` 与非 `builtin` `inst.callee`、`CastExpr` 拒 `checked`/`try_as`、`OwnExpr` 仅纯值透传） |
| `FC-5` | `compiler/src/fv/vir_lower.ts:525-705` + `compiler/src/fv/vir_pat.ts:83-760`（`ConstructExpr` 仅 `RecordHead` + 默认值补齐 + 构造点不变式、`FieldExpr` 复用 `parseTupleFieldIndex`、`MatchExpr`/`IsTestExpr`/`IfExpr`/`??`） |
| `FC-6` | `compiler/src/fv/vir_lower.ts:950-1005`（其余 12 种未支持 `Expr` 穷尽报 `FV_UNSUPPORTED_CONSTRUCT`） |
| `FC-7` | `compiler/src/fv/vir_call.ts:871-927` + `compiler/src/fv/call_graph.ts:307-363,588-609`（`CallExpr` 穷尽分派、封闭 6 项 `char` 内建表 `:203-330`、Tarjan SCC 互递归拦截、有界内联 `MAX_INLINE_DEPTH = 4`、跨档 TCB） |
| `FC-8` | `compiler/src/fv/vir_pat.ts:83-330`（`buildPatternPlan` 放行 6 种纯值模式，`PatternOk`/`PatternErr` 与非法字面量模式报 `FV_UNSUPPORTED_CONSTRUCT`） |
| `FC-9` | `compiler/src/fv/vir_lower.ts:1340-1498`（`AssignStmt` 仅放行纯 `field` 链/局部标量与聚合体赋值，拦截 `index`/`PlaceCall`/`deref` 与 `inst.opCall`） |
| `FC-10` | `compiler/src/fv/vir_lower.ts:1122-1308,1340-1690`（`Stmt` 17 种穷尽处理；`collectTrustedWrites` 扩展纯 `field` 链并保留缺陷 B 任意调用/重载拦截） |
| `FC-11` | `compiler/src/fv/vir_ctx.ts:301-351`（`applyCoercions` 仅放行 `NumWiden`/`LitWiden`/`NullLift`，拒其余 5 种） |
| `FC-12` | `compiler/src/fv/vir_lower.ts:1694-1744,1946-1960` + `compiler/src/fv/vir_call.ts:575-592`（仅 `pub fn` 入口假设、私有方法绝不假设 `x13`、构造点/`pub` 全输出出口/模块内 `pub` 调用点必发 `struct_invariant`） |
| `FC-13` | `compiler/src/fv/vir_lower.ts:398-408` + `compiler/src/fv/vir_ctx.ts:363-372`（保留 `D474` 返回点遮蔽形参防线）+ `compiler/src/fv/smt_emit.ts:90-146`（S6 递归整型/`char` 值域） |

### 12.5 实测验证结果（提交态 `86fc68fdc`）

1. **G2 先写用例跑红**：实现前运行 `cd compiler && node tests/fv/run_tests.ts --unit-only`，实测 `通过 8，失败 3`（新增 FVM-3a 单元锁全红），确认用例有效后再实现。
2. **静态守卫与类型检查**：
   - `cd compiler && npm run typecheck`（`tsc -p .`）：**0 错误**；
   - `node compiler/tools/lower_import_guard.ts`（`E43`）：扫描 **153 个文件，0 处导入方向违规**，规则自检 **47/47** 通过；
   - `node compiler/tools/state_guard.ts`（`E37`）：`src` 扫描 **9 项**（与登记完全一致，0 新增模块级可变状态），规则自检 **27/27** 通过。
3. **FVM-2/3a 双层测试套件（`cd compiler && node tests/fv/run_tests.ts`）**：
   - **纯 Node 单元与 SMT-LIB2 快照套件**：**12/12 通过，0 失败**；
   - **真实 Z3 健全性套件**（求解器版本：`Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`）：**40/40 通过，0 失败**（含全部 31 项 `FVM-2` 既有锁与 9 组 `FVM-3a` 综合正反例/健全性锁；非线性乘除：目标 5，证毕 4、证伪 1、unknown 0，耗时 1029ms）。
4. **G4 导出副本撤回变异自证（基于 `git archive HEAD` 独立临时副本，零污染工作区，5/5 立即击杀）**：

| 变异编号 | 撤回目标 | 退出码 | 耗时 | 击杀用例 |
| :-: | :--- | :-: | :-: | :--- |
| **M1** | 撤回 `x13`（允许私有方法入口假设 `struct invariant`） | `1` | `37276ms` | `FVM-3a 负例锁 S8 (x13)：私有方法入口绝不自动假设 struct invariant` |
| **M2** | 撤回 `x16`（跳过 `pub`/`pkg` 字段检查） | `1` | `37093ms` | 单元 `FC-1/FC-2/...` 失败关闭矩阵 + Z3 `FVM-3a 负例锁 S8 (x16)` 双重击杀 |
| **M3** | 撤回 `S3`（跳过调用 `mut` 实参 `havoc` 入 `Modifies`） | `1` | `36881ms` | `FVM-3a 负例锁 S3：循环内经 mut 自由助手与 mut self 方法修改外层变量` |
| **M4** | 撤回 Tarjan SCC 互递归检测 | `1` | `37182ms` | 单元 `FVM-3a call_graph` + Z3 `FVM-3a 负例锁 S6 + ... + 跨档 TCB/互递归/超深内联` 双重击杀 |
| **M5** | 撤回模块内 `pub` 调用点 `struct_invariant` 检验 | `1` | `36305ms` | `FVM-3a 负例锁 S8 (模块内 pub 调用点 + 构造点 + pub 全出口 + 未标 @verify 构造器覆盖)` |

5. **主控统一自检（`node tools/orchestrator.ts verify`，提交 `86fc68fd`，耗时 646.4s，已由主控入账）**：
   - `preflight`：通过（已跳过第 2 项三件套闭环，留待 PREFLIGHT 核对）；
   - `[PASS] 6 impact_scan`：与 `impact-predict` 完全一致，0 预期外语料变化；
   - `[PASS] 8 patch_census`：合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`（与基准 `develop` 零增量）；
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径；
   - `regress`：**50/50** 通过；
   - `regress --catalog`：**一致**。

### 12.6 未做与交接说明

- 本单范围外能力按规划留待后续切片：`[]T` / `mut []T` / `[N]T`、视图别名描述符、`Elem_T` 透明泛型与 `R17`/`P-42` 内建表（留待 `FVM-3b`）；回归门禁接入 `E51`/`E52` 与示例工程（留待 `FVM-4`）；`D474` 遮蔽放宽（等 `jrt`/C99 同步更新后再处理）。
- 当前状态：**🔎 自检通过，待独立验收**。

---

## 13. 返工记录（REWORK #1，2026-12-13）

- **返工代码提交**：`8d815df71`（`[agy-code] feat(compiler): FVM-3a 返工——递归拦截聚合体分量自定义 Eq（impl Eq / @operator("==")）与补齐构造点专属负例锁；单元 12/12、Z3 42/42 全过`）
- **改动文件**：`compiler/src/fv/adt.ts`、`compiler/src/fv/vir_lower.ts`、`compiler/tests/fv/unit_tests.ts`、`compiler/tests/fv/z3_soundness_tests.ts`（严格零越界，零新增模块级可变状态）。

### 13.1 返工修复项与定性清单（全部根本解决，0 项临时补丁）

| 编号 | 返工条目 | 定性 | 落实方式与落点 |
| :-: | :--- | :-: | :--- |
| 1 | 聚合体 `==`/`!=` 递归分量自定义 `Eq`（`impl Eq` / `@operator("==")`）失败关闭（规范 `R03 §1.2` 第 2 条） | **根本解决** | `adt.ts:207,366-390,1152-1290`（`ProgramTypeIndex.eqImplDecls` + `typeExprContainsUserEq` + `virTypeContainsUserEq`）与 `vir_lower.ts:806-826`：复用 `sema/type_subst.ts#pickMatchingImplDecl`、`sema/const_eval.ts#ConstIntIndex.explicitEqTypes` 与 `core/operator_attr.ts#operatorOf`/`traitMemberOf`（不另建按类型名查的表），递归展开类型别名与泛型实例化，逐一检查结构体字段、枚举全部变体载荷、元组分量与 `T?` 内层，任一分量含用户 `Eq` 即报 `FV_UNSUPPORTED_CONSTRUCT`（`opt == null` 纯判空标签仍保留独立通道）。 |
| 2 | 验收探针 H01/H01b 四种外层形态健全性锁 + 自动合成 `Eq` 正例 | **根本解决** | `unit_tests.ts:112-117` 与 `z3_soundness_tests.ts:1861-2029`：覆写全部 4 种外层形态（结构体 `Outer{i: Inner}`、元组 `(Inner, i64)`、可空 `Inner?`、枚举载荷 `E.A(Inner)`，`Inner` 有 `impl Eq` 恒返回 `true`），额外覆盖泛型 `Box<Inner>` 与 `@operator("==")` 分量，均断言退出码 `1`、`status === "unsupported"`（非 `verified`）且含 `FV_UNSUPPORTED_CONSTRUCT`；同组保留 4 种外层均为自动合成 `Eq` 的聚合体相等正例证毕。 |
| 3 | 构造点专属负例锁（私有函数构造非法 `S` 后仅读字段） | **根本解决** | `z3_soundness_tests.ts:2031-2051`：`@verify("contracts")` 私有函数 `priv_bad_ctor` 构造 `Pair { lo: 10, hi: 0 }` 后只读 `s.lo`（不经 `pub` 出口也不传 `pub fn`），断言退出码 `1`、`status === "falsified"`、存在 `kind === "struct_invariant"` 的证伪目标且位置精确落在第 8 行构造表达式。 |

### 13.2 返工实测验证结果（提交态 `8d815df71`）

1. **G2 先写用例跑红**：修改代码前运行 `cd compiler && node tests/fv/z3_soundness_tests.ts`，实测 `通过 41，失败 1`（`H01/H01b` 健全性锁精准报红：`Outer{i: Inner} ==` 误判 `verified` 退出码 `0`；构造点专属负例锁通过）。
2. **静态守卫与类型检查**：
   - `cd compiler && npm run typecheck`（`tsc -p .`）：**0 错误**；
   - `node compiler/tools/lower_import_guard.ts`（`E43`）：扫描 **153 个文件，0 处导入方向违规**，规则自检 **47/47** 通过；
   - `node compiler/tools/state_guard.ts`（`E37`）：`src` 扫描 **9 项**（与登记完全一致），规则自检 **27/27** 通过。
3. **FVM-2/3a 双层测试套件（`cd compiler && node tests/fv/run_tests.ts`）**：
   - **纯 Node 单元与 SMT-LIB2 快照套件**：**12/12 通过，0 失败**；
   - **真实 Z3 健全性套件**（`Z3 version 5.4.1 - 64 bit`）：**42/42 通过，0 失败**（非线性乘除：目标 5，证毕 4、证伪 1、unknown 0，耗时 1036ms）。
4. **`/tmp` 导出副本撤回变异自证（基于 `git archive HEAD`，2/2 立即击杀）**：

| 变异编号 | 撤回目标 | 退出码 | 耗时 | 击杀用例 |
| :-: | :--- | :-: | :-: | :--- |
| **M6** | 撤回 `vir_lower.ts` 构造位点 `struct_invariant` 发射条件（`!ctx.inSpecExpr && ctx.level !== "panic_free" && ...` → `false`） | `1` | `42640ms` | `FVM-3a 构造点专属负例锁：私有函数构造非法 S 后仅读字段（不经 pub 出口也不传 pub fn）必在构造表达式证伪 struct_invariant`（专属击杀） |
| **M7** | 撤回 `vir_lower.ts` 聚合体分量递归自定义 `Eq` 拦截（`if (leftHasUserEq \|\| rightHasUserEq)` → `if (false)`） | `1` | `45048ms` | 单元 `FC-1/FC-2/...` 失败关闭矩阵 + Z3 `FVM-3a 健全性锁 H01/H01b` 双重击杀 |

5. **主控统一自检（`node tools/orchestrator.ts verify`，提交 `8d815df7`，耗时 689.4s，已由主控入账）**：
   - `preflight`：通过（已跳过第 2 项三件套闭环，留待 PREFLIGHT 核对）；
   - `[PASS] 6 impact_scan`：与 `impact-predict` 完全一致，0 预期外语料变化；
   - `[PASS] 8 patch_census`：合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`（与基准 `develop` 零增量）；
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径；
   - `regress`：**50/50** 通过；
   - `regress --catalog`：**一致**。
6. **当前状态**：**🔎 自检通过，待独立验收**。

---

## 14. Q1 拍板 A 结构设计卡（第 0 步修订版：单一提供者枚举源 `sema/user_eq.ts` 下沉，2026-12-14）

依据用户 Q1 决策 A（决策单 [`T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md`](../../orchestrator/batches/B-20261214-fvm-3a/decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md)）及核对线第 0 步修订要求（R1–R5、确认项 1–2 答复）：将 `decl_index.ts` 中逐实体的提供者列表与算符解析（① impl 写出成员、③ trait 默认体织入、可选 `inherentCover` 过滤、`bpStubFns` U1 继承与 `opOfProv`）**整体下沉为唯一函数 `sema/user_eq.ts#enumerateImplProviders`**，`decl_index.ts` 用这一份同时登记 `explicitEq` / `memberCands` / `memberAll` / `opCands`，`fv` 用同一函数产出保守类型头级用户 `Eq` 集合并彻底删除自建的 `eqImplDecls` 扫描。

### 14.1 触点全量扫描、唯一真值源与零平行表核对

- **实际检索目录与正则**：
  - `compiler/src/` 检索 `explicitEq|opOfProv|viaDefault|pickProvider|traitImplMatch`：清点编译器全部提供者枚举与用户 `Eq` 消费点；
  - `compiler/src/fv/` 检索 `"=="|"!="`：清点 `fv/` 全目录所有相等比较消费点；
  - `compiler/src/check_file.ts` 核查 `prepareCheckedCoreProgram`（`:666-742`）：确认向 `fv` 传递的文件集合覆盖入口 `.jn`、入口 `.jni` 与全部可达被导入模块的 `.jn`/`.jni`。
- **编译器侧权威触点清单（R2 整体下沉，绝不留两份枚举）**：
  1. `compiler/src/verify/decl_check/decl_index.ts`：
     - 删除 `:584-666` 内联的 `jnImplFns` / `bpStubFns` / `opOfProv` / `provs` 枚举循环与 `:389` / `:646` 两处零散 `idx.explicitEq.add(owner)`；
     - 改为单次调用 `sema/user_eq.ts#enumerateImplProviders({ entities: idx.implEntities, traits: idx.traits, getPairKey: pairKeyOf, isJniEntity: isJniEnt, inherentCover })`（其中 `inherentCover` 通过回调注入检查器现用的 `impl_pat.ts#matchPat`），用返回的单份提供者列表**同时**写入 `idx.explicitEq`（经 `collectUserEqHeadsFromProviders`）、`idx.memberCands`、`idx.memberAll`、`idx.opCands`；
     - `explicitEqFor(idx, ty)`（`:909-911`）保留检查器现用 `matchPat` 匹配器（`traitImplMatch(idx, "Eq", ty, null) !== null || pickProvider(idx, { kind: "op", op: "==", arity: 2 }, ty) !== null`，其中 `pickProvider` 读的 `opCands` 已由唯一函数 `enumerateImplProviders` 写入！），保证检查器语义逐位不变；
     - `:459-469` `constPrivateExplicitEq`（跨模块依赖 `.jn` 私有显式 `Eq`）在 `constFnImplFiles.length > 0` 时同样复用 `sema/user_eq.ts#buildConservativeUserEqHeads`。
  2. 下游只读消费点（`decl_rules.ts:634`、`bounds.ts:668,679,699,711`、`ctfe.ts:319-328`）继续经 `idx.explicitEq` / `explicitEqFor` 消费，**无需改动**。
- **`fv/` 侧清理清单（彻底删除平行扫描）**：
  - `compiler/src/fv/adt.ts`：删除 `ProgramTypeIndex.eqImplDecls`（`:213`）、`buildProgramTypeIndex` 内 `eqImplDecls` 扫描（`:366-391`）、`typeExprContainsUserEq`（`:1180-1267`）、`virTypeContainsUserEq`（`:1270-1315`），移除无用导入 `core/operator_attr.ts` 与 `pickMatchingImplDecl`；改存 `readonly userEqHeads: ConservativeUserEqHeads`（调用 `sema/user_eq.ts#buildConservativeUserEqHeads` 构建）。
  - `compiler/src/fv/vir_lower.ts`：`BinaryExpr` `==`/`!=` 分支（`:795-826`）调用 `sema/user_eq.ts#typeTreeContainsUserEqHead`；非字面量 `NullExpr` 的聚合体操作数若缺 `.ty` 直接报 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭。
- **`sema/const_eval.ts` 第三份判定处置（R4）**：
  - 核实 `compiler/tools/lower_import_guard.ts:82,450-457`：`src/sema/const_eval.ts` 属于 `NEUTRAL_SEMA_GUARDED_FILES`，仅允许导入 `LOWER_ALLOWED_SEMA_FILES` 内文件；因确认项 1 明确本轮不改 `compiler/tools/lower_import_guard.ts`，`const_eval.ts` 暂不可导入新建的 `src/sema/user_eq.ts`。
  - 据此按 `implementation_sop.md §4.3` 已领号登记结构债台账 **`D478`**（`docs/ledger/compiler.md`），列入本单“不改什么”与 §10 需留意事项，待后续将 `src/sema/user_eq.ts` 纳入 `LOWER_ALLOWED_SEMA_FILES` / `NEUTRAL_SEMA_GUARDED_FILES` 后统一收敛。
- **与并行批 `B-20261214-p23b-p39-2` 文件重叠评估**：
  - `compiler/src/sema/user_eq.ts`：新文件（0 重叠）；
  - `compiler/src/verify/decl_check/decl_index.ts`：仅局部替换提供者枚举与 `explicitEq` 写入段落，与并行批 `iter fn`/`yield` 触点正交；
  - `compiler/src/fv/**`、`compiler/tests/fv/**`、`docs/ledger/compiler.md`（仅末尾追加 `D477`/`D478`）：0 重叠。
- **架构门禁合规（确认项 1）**：
  - `E37`：`compiler/src/sema/user_eq.ts` 零模块级可变状态；
  - `E43`：`user_eq.ts` 仅导入 `core/{ast,operator_attr}.ts` 与 `sema/{type_names,type_subst}.ts`（均在 `LOWER_ALLOWED_SEMA_FILES` 内，零反向导入 `verify/`/`backend/`/`runtime/`/`fv/`/`sema/check.ts`）；本轮不改 `compiler/tools/lower_import_guard.ts`，已在 §10 登记后续将其纳入 `NEUTRAL_SEMA_GUARDED_FILES`。

### 14.2 用户 `Eq` 判定全量真值表（R1 修订：双视图同源枚举，清晰区分检查器现状与 `fv` 保守健全视图）

> **双视图差别与理由（R1 / `D477`）**：实测表明，对“trait 默认体 `@operator("==")` + 无 `@operator("==")` 的固有同名 `fn eq` 遮蔽”（行 7），静态检查器 `decl_index.ts:640` 按 `R03 §1.5 IT-4` 过滤默认体，而 `jrt` 与 C99 运行期均实际调用了 trait 默认体返回 `true`（已登记台账 `D477` 交用户裁定）。因此 `sema/user_eq.ts` 由**同一提供者枚举器 `enumerateImplProviders`** 导出两套视图：① **检查器逐位一致视图**（注入 `inherentCover` 回调，逐位保持 `decl_index.ts` 现有 `explicitEq` / `opCands` / `memberCands` 行为，零破坏既有语料）；② **`fv` 保守健全视图**（**不传 `inherentCover` 过滤**，且按类型头级判定，确保 `fv` 绝不误证运行期调用用户 `==` 的程序）。

| 序号 | 写法形态 | 规范依据 | 检查器视图（有 `inherentCover`） | `fv` 保守视图（无 `inherentCover`，头级） | `fv` 行为 |
| :-: | :--- | :--- | :-: | :-: | :--- |
| 1 | 显式 `impl Eq for S` / 泛型 `impl<T> Eq for Box<T>` | `R03 §1.2` #1 | `explicitEq` 含 `S`/`Box`；`explicitEqFor=true` | `explicitEqHeads` 含 `S`/`Box` | `FV_UNSUPPORTED_CONSTRUCT` |
| 2 | 按实例 `impl Eq for W<i64>` | `R03 §1.2` #1 / `IT-8` | `explicitEq` 含 `W`（`W<u8>` 禁自动派生）；`explicitEqFor(W<i64>)=true` | `explicitEqHeads` 含 `W`（按头判，依 `IT-8` 对合法程序零误杀） | `W<i64>` / `HW{w:W<i64>}` / `(W<i64>,i64)` 失败关闭 |
| 3 | 固有 `impl A { @operator("==") fn eq(...) }`（含 `.jni` 写 `@operator("==")` / `.jn` 省略 U1） | `R03 §1.2` #2 / `D192` / `U1` | `explicitEq` 含 `A`；入 `opCands` | `explicitEqHeads` 含 `A` | `A` / `HA{a:A}` 失败关闭 |
| 4 | Trait `impl Tr for A { fn eq(...) }`（`@operator("==")` 在 `impl` 或 `Tr` 成员） | `R03 §1.2` #2 / `D192` | `explicitEq` 含 `A`；入 `opCands` | `explicitEqHeads` 含 `A` | `A` 及外层聚合体失败关闭 |
| 5 | **Trait 默认体织入**：`trait AlwaysEq { @operator("==") fn eq(...) { true } }` + `impl AlwaysEq for B {}` | `R03 §1.2` #2 / `IT-4` | `explicitEq` 含 `B`；`viaDefault` 入 `opCands` | `explicitEqHeads` 含 `B` | `B` / `HB{b:B}` / `(B,i64)` / `B?` / `E.A(B)` / `Box<B>` **全部失败关闭（修复 R02 `o2`、R03 `tup`/`opt`）** |
| 6 | **泛型 Trait 默认体织入**：`impl<T> AlwaysEq for G<T> {}` | `R03 §1.2` #2 / `IT-4` | `explicitEq` 含 `G`；`viaDefault` 入 `opCands` | `explicitEqHeads` 含 `G` | `G<i64>` 及外层聚合体失败关闭 |
| 7 | **Trait 默认体 `@operator("==")` + 无 `@operator` 固有 `fn eq` 遮蔽（R1 / `D477`）** | `D477`（`IT-4` vs `jrt`/C99 分歧） | `inherentCover` 命中，保持现状不织入（`explicitEq` 不含 `C`） | **不过滤默认体 → `explicitEqHeads` 含 `C`** | `C == C` / `(C,i64)` / `C?` / `HC{c:C}` **全部失败关闭（退出码 1，`unsupported`）** |
| 8 | 被导入模块仅在 `.jn` 中写 `impl Eq` 或 `@operator("==")` 的类型 `Imp`（R5） | `R03 §1.2` #2 | `constPrivateExplicitEq` / `decl_index` 含 `Imp` | `fv` 传入含导入模块 `.jn` 的全集 → `explicitEqHeads` 含 `Imp` | `(Imp,i64)` / `Outer{i:Imp}` 失败关闭 |
| 9 | 可空标签判空 `o == null` / `null == o`（`o: B?`，AST 含字面量 `NullExpr`） | `R02 §6` | 不经 `Eq` | 不调用 | 纯 `adt_is noneCtor` 放行 |
| 10 | 纯自动合成 `Eq` 聚合体（`struct`/`enum`/`tuple`/`T?` 全部分量均无用户 `Eq`） | `R03 §1.2` #2 | `explicitEq` 不含 | `false` | 正常 SMT 结构相等 `=` 并证毕 |

### 14.3 单一真值源接口设计（`compiler/src/sema/user_eq.ts`，R2 & R3）

1. **唯一提供者枚举器（`decl_index.ts` 与 `fv` 共用，R2）**：
   ```ts
   export interface ImplProviderEntityBase {
     readonly decl: ImplDecl;
     readonly trait: string | null;
     readonly forType: TypeExpr;
     readonly malformed: string | null;
   }

   export interface EnumeratedImplProvider<TEnt extends ImplProviderEntityBase> {
     readonly entity: TEnt;
     readonly fn: FnDecl;
     readonly viaDefault: boolean;
     /** 经 core/operator_attr.ts 与配对 .jni U1 蓝图桩回退算出的唯一算符串 */
     readonly op: string | null;
   }

   export interface EnumerateImplProvidersInput<TEnt extends ImplProviderEntityBase> {
     readonly entities: readonly TEnt[];
     readonly traits: ReadonlyMap<string, TraitDecl>;
     readonly getPairKey: (ent: TEnt) => string;
     readonly isJniEntity: (ent: TEnt) => boolean;
     /** R3 回调注入：decl_index 传入使用 matchPat 的 inherentCover（保检查器逐位不变）；fv 省略此回调（R1 保守健全） */
     readonly inherentCover?: (ent: TEnt, memberName: string) => FnDecl | null;
   }

   export function enumerateImplProviders<TEnt extends ImplProviderEntityBase>(
     input: EnumerateImplProvidersInput<TEnt>,
   ): readonly { readonly entity: TEnt; readonly providers: readonly EnumeratedImplProvider<TEnt>[] }[];
   ```
2. **类型头级用户 `Eq` 汇总器（两方共用）**：
   - `implOwnerHead(forType: TypeExpr, fallbackTarget: TypeName): string`：与 `decl_index.ts:362-369` 完全一致的宿主头归属（`TypeName -> nomName`、`TypeSlice -> "mut []T"/"[]T"`、`TypeArray -> "[N]T"`）。
   - `collectUserEqHeadsFromProviders(rows)`: 遍历 `enumerateImplProviders` 的唯一结果，对 `entity.trait === "Eq"` 或 `p.op === "==" && p.fn.params.length === 2` 收集 `explicitEqHeads: ReadonlySet<string>`（并同步标记 `hasNonNominalUserEq: boolean` 兜底非名义目标）。
3. **`fv` 专用便捷构建与递归检查（R1 / R3 / R5）**：
   - **`buildConservativeUserEqHeads(input)`**：
     - 输入文件集合（R5）：**去重合并 `blueprintFiles` + `coreFiles`**（由 `check_file.ts#prepareCheckedCoreProgram:704-725` 产出，完整包含入口 `.jn`、入口配对 `.jni`，以及**全部可达被导入模块的 `.jni` 与 `.jn` 实现文件** `depRes.extra.jnFileAsts` + `depRes.extra.jniFileAsts`，与检查器 `files + constFnImplFiles` 同口径！）。
     - 合并全文件 `TraitDecl`（保留 `.jni`/`.jn` 两侧默认体 `body` 与 `@operator` 属性），用 `resolveImplTargetType` 构造轻量 `ImplProviderEntityBase[]`，调用**同一个 `enumerateImplProviders`（不传 `inherentCover`）** → `collectUserEqHeadsFromProviders`。
   - **`typeTreeContainsUserEqHead(heads, rawTy, lookup, selfType)`**：
     - 展开 `Self` 与 `typeAliases`；若 `heads.hasNonNominalUserEq` 为真且类型非标量直接返回 `true`；
     - 按类型头级判定（R3）：对 `TypeName` 查 `heads.explicitEqHeads.has(nomName(expanded))`；随后递归遍历 `TypeNullable`、`TypeTuple`、`StructDecl` 全字段（含泛型实参 `substTypeParamsStatic`）、`EnumDecl` 全变体 `tuplePayload` + `recordPayload`（含泛型实参），以完整序列化键防环（绝不误跳过嵌套泛型 `Box<Box<B>>`）。

### 14.4 改什么 / 不改什么

- **改什么**：
  1. 新增 `compiler/src/sema/user_eq.ts`（唯一提供者枚举器 `enumerateImplProviders` + `collectUserEqHeadsFromProviders` + `buildConservativeUserEqHeads` + `typeTreeContainsUserEqHead`）；
  2. 修改 `compiler/src/verify/decl_check/decl_index.ts`（删除内联的 `jnImplFns`/`bpStubFns`/`opOfProv`/`provs` 枚举与零散 `explicitEq.add`，统一改调 `enumerateImplProviders` 同步写入 `idx.explicitEq` / `memberCands` / `memberAll` / `opCands`；`constPrivateExplicitEq` 复用 `buildConservativeUserEqHeads`；`explicitEqFor` 与 `inherentCover` 保持 `impl_pat.ts#matchPat` 逐位不变）；
  3. 修改 `compiler/src/fv/adt.ts` 与 `compiler/src/fv/vir_lower.ts`（彻底删除 `eqImplDecls` / `typeExprContainsUserEq` / `virTypeContainsUserEq`；传全量 `[...blueprintFiles, ...coreFiles]` 调 `buildConservativeUserEqHeads`；`BinaryExpr` `==`/`!=` 调 `typeTreeContainsUserEqHead` 并在聚合体缺 `.ty` 时失败关闭）；
  4. 修改 `compiler/tests/fv/unit_tests.ts` 与 `compiler/tests/fv/z3_soundness_tests.ts`（补齐 `sema/user_eq` 单测、R02 `o2`、R03 `tup`/`opt`、R1 四种包裹形态的 `C`、R5 跨模块仅 `.jn` 写 `impl Eq` / `@operator("==")` 的聚合体锁）；
  5. 已在 `docs/ledger/compiler.md` 领号登记 `D477`（`IT-4` vs `jrt`/C99 三方分歧）与 `D478`（`sema/const_eval.ts` 第三份 `explicitEqTypes` 收敛）。
- **不改什么**：
  - 不修改 `compiler/tools/lower_import_guard.ts`（确认项 1）；
  - 不修改 `compiler/src/sema/const_eval.ts`（已登记 `D478`，因受 `NEUTRAL_SEMA_GUARDED_FILES` 限制暂不可导入 `user_eq.ts`）；
  - 不修复 `D477` 中 `decl_index.ts` 与 `jrt`/C99 间的固有遮蔽三方分歧（已登记 `D477` 交用户裁定）；
  - 不修改 `compiler/src/verify/decl_check/{bounds,decl_rules,operators,ctfe,impl_pat}.ts`、`compiler/src/sema/type_subst.ts`、`compiler/src/{syntax,backend}/**`、`docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**`。

### 14.5 失败关闭防线（`FC-Q1-1`～`FC-Q1-6`）

| 编号 | 消费点 / 边界 | 精确防线与零回归证明 |
| :-: | :--- | :--- |
| `FC-Q1-1` | `vir_lower.ts` `BinaryExpr` `==`/`!=`（函数体与规约表达式） | 非字面量 `NullExpr` 且非标量整型/`bool`/`char` 时，对左右操作数 `.ty` 调 `typeTreeContainsUserEqHead`；任一侧缺 `.ty` 或命中用户 `Eq` 均报 `FV_UNSUPPORTED_CONSTRUCT` |
| `FC-Q1-2` | `TypeExpr` 聚合体递归（`typeTreeContainsUserEqHead`） | 展开 `Self` 与别名；头级查 `explicitEqHeads.has(nomName(t))`；递归全字段、全变体 `tuplePayload` + `recordPayload`、全元组项、`T?` 内层及泛型实参代换；完整序列化键防环 |
| `FC-Q1-3` | 唯一提供者枚举器（`enumerateImplProviders`） | 单一实现覆盖 ① impl 写出成员、③ trait 默认体织入、`U1` `.jni` 桩 `@operator` 继承、`core/operator_attr.ts` 读取；`fv` 省略 `inherentCover` 保守封堵 `D477` |
| `FC-Q1-4` | 可空判空与可空比较分流 | `o == null` / `null == o`（`NullExpr`）继续走 `R02 §6` 纯标签检查；`val a: B? = null; a == b`（非 `NullExpr`）走 `typeTreeContainsUserEqHead` 失败关闭 |
| `FC-Q1-5` | `decl_index.ts` 等价替换零变化证明 | ① **构造性等价**：`decl_index.ts` 通过回调注入原 `pairKeyOf` 与原 `inherentCover`（`impl_pat.ts#matchPat`），`explicitEqFor` 仍经原 `traitImplMatch` + `pickProvider`（`matchPat`）读由同一 `enumerateImplProviders` 写入的 `opCands`，所有边界（`malformed`、`U1`、`IT-4`、`IT-8`、`P-38 Q6`）逐位同构；② **实测证明**：实施期跑 `impact_scan`（全仓 ~9,996 文件 0 预期外变化）、`regress --full`（50/50 含 `E16`/`E19`/`E37`/`E43`）与 `unit_tests.ts` 对比 `enumerateImplProviders` 有/无 `inherentCover` 双视图输出 |
| `FC-Q1-6` | 跨模块 `.jn` 全文件覆盖（R5）与架构守卫 | `fv` 传入去重后的 `[...blueprintFiles, ...coreFiles]`（含 `prepareCheckedCoreProgram` 加载的全部被导入模块 `.jn`）；`user_eq.ts` 零模块级可变状态（`E37`），仅导入 `core/` 与 `sema/{type_names,type_subst}.ts`（`E43`） |

### 14.6 影响面预测（§14 专属 `impact-predict`，R4）

本次改动虽触及 `compiler/src/verify/decl_check/decl_index.ts`，但通过回调注入保持检查器匹配器（`matchPat`）与 `inherentCover` 语义逐位不变（证明见 `FC-Q1-5`），预期全仓 `.jn`/`.jni` 在 `jenny check` 下诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

### 14.7 探针维度与撤回变异计划

1. **纯 Node 单元锁（`unit_tests.ts`）**：
   - 直接测试 `sema/user_eq.ts#enumerateImplProviders`（有/无 `inherentCover` 双视图对拍）：覆盖 `impl Eq`、固有 `@operator("==")`、trait 显式 impl、trait 默认体织入、泛型 trait 默认体织入、固有 `fn eq` 遮蔽默认体（检查器视图不织入 vs `fv` 保守视图含 `C`）、按实例 `W<i64>` 头级入集、配对 `.jni`/`.jn` U1 继承；
   - `fv` 失败关闭矩阵新增 trait 默认体织入（`B`）与固有遮蔽默认体（`C`）的聚合体用例。
2. **真实 Z3 健全性锁（`z3_soundness_tests.ts`）**：
   - **R02 `o2` / R03 `tup` / R03 `opt` 锁**：`trait AlwaysEq { @operator("==") fn eq(...) { true } }` + `impl AlwaysEq for B {}` 放进 `HB{b: B}`、`(B, i64)`、`B?`、枚举 `E.A(B)`、泛型 `Box<B>`，全部断言退出码 `1`、`status === "unsupported"` 且含 `FV_UNSUPPORTED_CONSTRUCT`；
   - **R1 四形态锁**：上述 `AlwaysEq` + `impl AlwaysEq for C {}` + `impl C { fn eq(...) -> bool { false } }` 的顶层 `C == C`、元组 `(C, i64)`、可空 `C?`、结构体 `HC{c: C}` 四种包裹形态，全部断言退出码 `1`、`status === "unsupported"`；
   - **R5 跨模块 `.jn` 锁**：多文件包中导入模块 `dep_eq.jni` + `dep_eq.jn`（`impl Eq for Imp` / `@operator("==")` **仅写在 `dep_eq.jn`**），入口模块将 `Imp` 包进 `(Imp, i64)` 与 `Outer{i: Imp}` 做 `==`，断言退出码 `1`、`status === "unsupported"`；
   - **保留正例**：全自动合成 `Eq` 的 4 种外层聚合体相等正例仍证毕。
3. **`/tmp` 导出副本撤回变异**：
   - 撤回 `sema/user_eq.ts#enumerateImplProviders` 中的 trait 默认体织入分支 → 单元与 Z3 的 R02/R03 锁必立刻变红击杀；
   - 撤回 `fv` 保守视图省略 `inherentCover`（改为传入过滤）→ R1 `C` 的四形态 Z3 锁必立刻变红击杀。

### 14.8 待用户裁定项

无（Q1 已由用户拍板选 A；既有三方分歧已登记 `D477` 另案裁定）。

### 14.9 请验收线确认项

无（前序 2 项确认项均已由核对线答复并全量落实）。

---

## 15. Q1 决策 A 返工实施与自检实测记录（REWORK #2，2026-12-14）

- **返工代码提交**：
  - `9314e14f4`（新建中立单源 `compiler/src/sema/user_eq.ts`，改造 `decl_index.ts` 与 `fv/{adt,vir_lower}.ts`，补齐单元与 Z3 锁）；
  - `6c0ff93f7`（`sema/user_eq.ts` `fvPairKey` 改调 `sema/bound_alias.ts#canonImplBoundsSuffix` 合规通过 `E40` 约束展开唯一入口守卫）。
- **改动文件边界**：仅新增 `compiler/src/sema/user_eq.ts`，修改 `compiler/src/verify/decl_check/decl_index.ts`、`compiler/src/fv/{adt,vir_lower}.ts`、`compiler/tests/fv/{unit_tests,z3_soundness_tests}.ts`；`compiler/tools/**`、`sema/const_eval.ts`、`docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**` 零修改。

### 15.1 修复项与定性清单（全部根本解决，0 项临时补丁）

| 编号 | 实施项 | 定性 | 落实落点与说明 |
| :-: | :--- | :-: | :--- |
| 1 | 下沉唯一提供者枚举器 `sema/user_eq.ts` | **根本解决** | `compiler/src/sema/user_eq.ts`（零模块级可变状态，仅依赖 `core/{ast,operator_attr}.ts` 与 `sema/{bound_alias,type_names,type_subst}.ts`）：实现唯一函数 `enumerateImplProviders`、汇总器 `collectUserEqHeadsFromProviders`、`fv` 保守构建器 `buildConservativeUserEqHeads` 与递归分量检查 `typeTreeContainsUserEqHead`。 |
| 2 | `decl_index.ts` 等价替换共用唯一枚举器（R2 / R3 / 补充 A / 补充 C） | **根本解决** | `compiler/src/verify/decl_check/decl_index.ts`（净减 50 行）：删除内联 `jnImplFns`/`bpStubFns`/`opOfProv`/`provs` 枚举与零散 `explicitEq.add`，统一改调 `enumerateImplProviders`（回调注入原 `pairKeyOf` 与原 `matchPat` `inherentCover`）同时写入 `idx.explicitEq` / `memberCands` / `memberAll` / `opCands`；保留两处 `malformed` 既有顺序语义（补充 C）；按补充 A 保持 `constPrivateExplicitEq`（`:459-469`）逐位不动并挂入 `D478`。 |
| 3 | `fv` 彻底删除自建扫描并接入保守头级视图（R1 / R5 / 补充 B） | **根本解决** | `compiler/src/fv/adt.ts`（净减 162 行）删除 `eqImplDecls` / `typeExprContainsUserEq` / `virTypeContainsUserEq`，传去重并集 `[...blueprintFiles, ...coreFiles]`（含全部可达被导入模块 `.jn`）调 `buildConservativeUserEqHeads`（刻意省略 `inherentCover` 封堵 `D477`）；`compiler/src/fv/vir_lower.ts` 调 `typeHasConservativeUserEq` 并在聚合体操作数缺 `.ty` 时失败关闭。 |
| 4 | 全量双层锁补齐（R02/R03、R1 四形态、R5 跨模块 `.jn`、补充 B U1） | **根本解决** | `unit_tests.ts` 新增双视图分流对拍 + 被导入模块 `.jni` 写 `@operator("==")` / `.jn` 省略（U1）单元锁，并在 FC 矩阵追加默认体织入（`B`）与固有遮蔽（`C`）；`z3_soundness_tests.ts` 新增 R02 `o2` / R03 `tup`/`opt`/枚举/泛型锁、R1 `C` 四包裹形态锁、R5 跨模块 `.jn`-only `impl Eq` 锁，保留全部既有 42 项锁。 |

### 15.2 第 0 步核对补充（补充 A–D）落实口径

- **补充 A（`constPrivateExplicitEq` 逐位不变）**：采用推荐方案，未改动 `decl_index.ts:459-469`，并在 `docs/ledger/compiler.md` `D478` 状态轨迹末尾追加注记，后续与 `sema/const_eval.ts#explicitEqTypes` 一并收敛。
- **补充 B（`fv` 侧 `fvPairKey` 口径与保守性论证）**：`fvPairKey(ent)` 定义为 `` `${ent.modKey}|${ent.trait ?? ""}|${blueprintImplTargetKey(ent.forType, ent.decl.typeParams) ?? serializeTypeExprKey(ent.forType)}|${tpNames}${canonImplBoundsSuffix(ent.decl)}` ``（复用 `sema/type_subst.ts#blueprintImplTargetKey` 与 `sema/bound_alias.ts#canonImplBoundsSuffix`，满足 `E40` 与 `E43`）。不同 impl（不同宿主类型实参、不同 trait、不同约束）键绝不碰撞；若极少数情形下配对 `.jni`/`.jn` 未命中同一键，`.jni` 桩不会被 `jnImplFns` 跳过，其自身 `@operator("==")` 仍直接入集，故 `fvPairKey` 只会偏向保守、绝不漏判；单元锁 #13 已实测验证被导入模块 `.jni` 写 `@operator("==")` / `.jn` 省略（U1）命中 `fv` 保守集合并报 `FV_UNSUPPORTED_CONSTRUCT`。
- **补充 C（检查器新旧 `decl_index` 逐位等价实测对拍）**：在 `/tmp` 导出副本上对比 `bc3a85b74`（改动前）与 `9314e14f4`（改动后）对 `compiler/tests/spec_corpus/`、`compiler/tests/`、`library/` 与本单留出探针目录全部 **4,563 份** `.jn`/`.jni` 文件（含同目录配对 `.jni`/`.jn` 联合加载；其中 **1,274 份含 `impl`**、**44 份含 `explicitEq`**、**27 份含 `viaDefault` 默认体织入提供者**）的 `buildIndex` 产物，逐一比对 `idx.explicitEq` 及 `idx.opCands` / `idx.memberCands` / `idx.memberAll` 的全部键与有序提供者序列（含 `entity.id`、`fn.name`、`viaDefault` 标记）：**差异数 = 0**。
- **补充 D（撤回变异与既有锁）**：3 刀新增撤回变异在 `/tmp` 导出副本上 **3/3 立即击杀**（见 §15.3 #4），全部既有 FVM-2/3a 锁与前轮 H01/H01b/V4/V7 完整保留。

### 15.3 实测验证结果（提交态 `6c0ff93f7`）

1. **G2 先写用例跑红**：修改源码前运行 `cd compiler && node tests/fv/z3_soundness_tests.ts`，实测 `通过 43，失败 2`（R02/R03 锁 `r02_o2.jn` 与 R1 四形态锁 `r1_tup.jn` 精准报红，均误判 `verified` 退出码 `0`）。
2. **静态守卫与类型检查**：
   - `E19`（`tsc -p .`）：**0 错误**；
   - `E37`（`state_guard.ts`）：`src` 扫描 **9 项**（完全一致，0 新增模块级可变状态）；
   - `E40`（`bound_entry_guard.ts`）：扫描 **104 个文件，0 处未登记绕过**；
   - `E43`（`lower_import_guard.ts`）：扫描 **154 个文件，0 处导入方向违规**，规则自检 **47/47** 通过。
3. **FVM-2/3a 双层测试套件（`cd compiler && node tests/fv/run_tests.ts`）**：
   - **纯 Node 单元与 SMT-LIB2 快照套件**：**13/13 通过，0 失败**；
   - **真实 Z3 健全性套件**（`Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`）：**45/45 通过，0 失败**（非线性乘除：目标 5，证毕 4、证伪 1、unknown 0，耗时 1058ms）。
4. **`/tmp` 导出副本撤回变异自证（基于 `git archive`，3/3 立即击杀）**：

| 变异编号 | 撤回目标 | 退出码 | 耗时 | 击杀用例 |
| :-: | :--- | :-: | :-: | :--- |
| **M8** | 撤回 `sema/user_eq.ts#enumerateImplProviders` 中 trait 默认体织入分支 | `1` | `43192ms` | 单元 FC 矩阵 + 单元 #13 `sema/user_eq` + Z3 `R02/R03` 锁 + Z3 `R1` 锁四重击杀 |
| **M9** | 撤回 `sema/user_eq.ts#buildConservativeUserEqHeads` 省略 `inherentCover`（改为固有同名过滤） | `1` | `52853ms` | 单元 FC 矩阵 + 单元 #13 `sema/user_eq` + Z3 `R1` 四形态锁三重击杀 |
| **M10** | 撤回 `fv/adt.ts` 传入被导入模块 `.jn`（仅传入口模块文件给 `buildConservativeUserEqHeads`） | `1` | `45975ms` | 单元 #13（跨模块 U1）+ Z3 `R5` 跨模块 `.jn`-only 锁双重击杀 |

5. **主控统一自检（`node tools/orchestrator.ts verify`，提交 `6c0ff93f`，耗时 468.3s，已由主控入账）**：
   - `preflight`：通过（已跳过第 2 项三件套闭环，留待 PREFLIGHT 核对）；
   - `[PASS] 6 impact_scan`：与 `impact-predict` 完全一致，0 预期外语料变化；
   - `[PASS] 8 patch_census`：合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`（与基准 `develop` 零增量）；
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径；
   - `regress`：**50/50** 通过；
   - `regress --catalog`：**一致**。
6. **当前状态**：**🔎 自检通过，待独立验收**。
