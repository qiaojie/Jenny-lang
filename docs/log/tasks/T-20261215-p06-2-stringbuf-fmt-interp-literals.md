# 任务日志与第 0 步结构设计卡：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（`P06-2`）

- **任务 ID**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（批次 `B-20261215-p06-2`）
- **阶段**：第 0 步（触点扫描与设计卡；不写实现代码）
- **基准 `HEAD`**：`5c939519a`（分支 `orch/T-20261215-p06-2-stringbuf-fmt-interp-literals`，对照 `develop`）
- **权威上位依据**：
  - [`P-06 v2.2`](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（2026-12-11 `P06-Q1`～`Q11` 整案拍板）
  - [`RT-Vol.1 §2.1–§2.3`](../../design/specs/runtime/01_allocator_and_string_rt.md) 与规范缺口 [`G-62`](../../ledger/spec_gap_ledger.md#g-62)
  - [`交接单`](../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **本轮结论**：**`NEED_HUMAN`**（扫描发现 2 项硬停单阻塞：① 新增 `Core.Expr` 节点 `InterpStringExpr` 会触发 `compiler/src/fv/vir_lower.ts:362` 穷尽 `switch` 编译失败 `TS2366`，与交接单“严禁触碰 `compiler/src/fv/**`”红线硬冲突；② 交接单正文与已拍板 `P-06 v2.2` 在浮点格式、`FmtError` 变体、`Display` 方法名、`StringBuf` 布局/API/收缩回退、`Debug` 摘要、`error` 输出等 8 处存在实质矛盾，详见 §6）

---

## 1. 全链路触点扫描与全仓 `Expr` 消费点矩阵

### 1.1 实际检索口径（供验收线同口径复核）

- **全仓 `Expr` 节点消费点检索**：
  - 命令：`rg -l "LiteralExpr" compiler/src/ | sort`（共命中 **43 个文件**）
  - 交叉复核：`rg -n 'case "ArrayLitExpr"|case "TupleExpr"' compiler/src/ compiler/tools/`、`rg -n "NON_CHILD_KEYS" compiler/src/resolve/ compiler/src/verify/ compiler/src/frontend/`
- **内建宿主、错误与故障码联动检索**：
  - 命令：`rg -n "FfiBoundaryFault|FFI_BOUNDARY_FAULT|ExclusiveViolation|EXCLUSIVE_VIOLATION" compiler/ runtime/ library/ docs/design/specs/reference/15_diagnostics_registry.md`
  - 命令：`rg -n "BumpArena|StrError|FaultCode" compiler/src/sema/ compiler/src/verify/ compiler/src/backend/lower/`
- **形式化验证器与 `E42` 检索**：
  - 命令：`rg -n 'case "ConstBlockExpr"|case "ErrorExpr"|case "SpinExpr"' compiler/src/fv/`
  - 实测基线：`node compiler/tools/formal_diff.ts` 输出 `predicate 149/149, matrix 258/258 (compiler_lags=11, formal_lags=0)`。
- **Fuzz 种子去重检索**：
  - 命令：`rg -n "783879" docs/tests/fuzz_seeds.json docs/orchestrator/batches/B-20261215-p06-2/fuzz_seeds.json`
  - 实测：`docs/orchestrator/batches/B-20261215-p06-2/fuzz_seeds.json` 号段 `[783879000, 783880000]`，`allocations` 为空，与全局 `docs/tests/fuzz_seeds.json` 零重叠。实施期拟顺次申请 `783879000`（标准 fuzz）与 `783879001`（`--gc-fault`，若适用），仅追加写入批次表，严禁改动全局 `docs/tests/fuzz_seeds.json`。

### 1.2 架构铁律核查（零平行状态表 / 零模块级可变状态 / 零值循环）

- **零平行状态表**：
  - `@builtin(builtin_default)` 统一走 `library/builtin/*.jni` → `builtin_sync.ts` → `builtins.gen.ts` + `BASE_BUILTIN_INDEX` 单一真值源；
  - `@std_fmt_sink` 统一登记于 `R16` → `attr-sync` → `attributes/registry.gen.ts`，在 `decl_check` 经声明身份（`FnDecl.attrs`）单点识别并由 `CallExpr.inst.callee` 透传给后端，不建模块级或全局函数名旁注表；
  - `Debug` 自动合成与 `Display`/`FmtWrite` 约束查询统一汇入 `bounds.ts#satisfiesTrait`（单一定义处），C99 端复用 `emit_decl.ts` 既有的 `ensureEqFn`/`ensureHashFn` 按需缓存模式（挂载在 `C99CodegenCtx` 实例字段，零模块级状态，零值循环）。
- **零新增模块级可变状态（`E37`）**：所有缓存与状态挂在 `Scanner`、`DeclCheckCtx`、`OwnershipCtx`、`MonoCtx`、`C99CodegenCtx`、`JsGen`、`Jrt` 实例上。
- **`E43` 边界**：`backend/lower/`、`backend/c99/`、`compiler/runtime/` 不新增任何 `verify/` 导入；`backend/c99/` 保持 0 值循环 DAG。

### 1.3 全仓 `LiteralExpr` 43 个命中文件逐文件触点矩阵（按 SOP §4.2 第 3 条）

| # | 文件 | 处置 | 理由 / 触点说明 |
| :-: | :--- | :-: | :--- |
| 1 | `compiler/src/core/ast.ts` | **改** | 新增 `InterpStringExpr`（`kind: "InterpStringExpr"`, `raw: boolean`, `parts: readonly string[]`, `slots: readonly Expr[]`, `span`）进 `Expr` 联合类型；复核 `NON_CHILD_KEYS`（不新增需跳过的非子树键或若加语义字段同步登记） |
| 2 | `compiler/src/frontend/surface_ast.ts` | **改** | 同步新增 Surface `InterpStringExpr`（供 `core/lower.ts` 逐字段递归降级为 Core `InterpStringExpr`） |
| 3 | `compiler/src/frontend/rd_parser.ts` | **改** | 解析 `InterpStringExpr`（仅在 `PrimaryExpr` 入口消费，天然禁止进入 `Pattern`/`ImportDecl`/`AttrArg`/`ErrorVariant`/`BlueprintTest`/`ConstArgExpr`）；校验 `@builtin(builtin_default)` 封闭 Schema 与 `@std_fmt_sink("write" \| "writeln")` 语法参数（非法参数/非 `FnDecl` 报 `E0112`） |
| 4 | `compiler/src/syntax/expr_core/index.ts` | **改** | 在 `PrimaryExpr` 注册表入口接入 `InterpStringExpr` 记号消费，交 `rd_parser.ts` 解析 |
| 5 | `compiler/src/frontend/ast_printer.ts` | **改** | 新增 `case "InterpStringExpr"` 往返打印：静态文本段中的 `{`/`}` 还原为 `{{`/`}}`（反引号态另还原 `` ` `` 为 ```` `` ```` 并按安全单行或原样格式打印），满足 `E8` AST 往返恒等 |
| 6 | `compiler/src/grammar/production_probes.ts` | **改** | 新增 `InterpStringExpr` 产生式探针，配合 `R14` 同步通过 `E1`/`E5` |
| 7 | `compiler/src/sema/builtins_ast.gen.ts` | **改（生成物）** | 由 `node src/jenny.ts builtin-sync` 自动重生成（严禁手改） |
| 8 | `compiler/src/sema/const_eval.ts` | **改** | 在 `evalConstIntExpr` / `evalConstValue` 对 `InterpStringExpr` 显式失败关闭（非编译期常量，拒绝进入 `const` 初值 / `const fn` / `[N]T`） |
| 9 | `compiler/src/sema/spin_prune.ts` | **改** | 将 `"InterpStringExpr"` 加入 `EXPR_KINDS`（`:1630`）；`evalSpinValue` 对 `InterpStringExpr` 显式失败关闭报 `E0355`；裁剪遍历时递归保留其 `slots` |
| 10 | `compiler/src/sema/predicates.ts` | **改** | 登记 `StringBuf` 封闭谓词（`UniqueMove ∧ NeedsDrop ∧ ¬IsView ∧ ¬TreeOnly ∧ ¬DomainBound ∧ ¬MayContainStrongGc ∧ ¬ArenaStorable ∧ Send ∧ Sync ∧ ¬FfiSafe`）与 `FmtError` 归入 `BUILTIN_ERRORS`（`TrivialCopy ∧ Send ∧ Sync`） |
| 11 | `compiler/src/sema/drop_eff.ts` | **改** | 将 `StringBuf` 加入需运行期资源释放的内建类型集（释放 `8 + cap` 堆块），`FmtError` 加入平凡错误集 |
| 12 | `compiler/src/sema/type_id.ts` | **改** | 登记 `StringBuf`（`3P` / 对齐 `P`）与 `FmtError`（16B / 对齐 8B，同其他 `BUILTIN_ERRORS`）的 `typeid` 与 `evalLayout` 物理尺寸 |
| 13 | `compiler/src/sema/type_subst.ts` | **不改** | 仅对 `TypeConstArg` 内的 `LiteralExpr` 做常量代换；`InterpStringExpr` 在语法层禁入 `ConstArgExpr`，且 `TypeSubst` 走 `TypeExpr` 而非普通值表达式 |
| 14 | `compiler/src/sema/user_eq.ts` | **不改** | 仅渲染 `TypeConstArg` 内的字面量键（`:263`）；`InterpStringExpr` 不得入 `TypeConstArg` |
| 15 | `compiler/src/frontend/type_terms.ts` | **不改** | 仅渲染 `TypeConstArg`（`:85`）；`InterpStringExpr` 禁入 `TypeConstArg` |
| 16 | `compiler/src/syntax/spin_meta/index.ts` | **不改** | 仅在 `@spin` 语法错误恢复时构造虚拟 `LiteralExpr(false)`（`:134`），与 `InterpStringExpr` 无关 |
| 17 | `compiler/src/verify/decl_check/context.ts` | **改** | 视需要增补 `explicitDebug` 索引查询或 `FmtError`/`StringBuf` 辅助访问（零平行表，复用 `DeclIndex`） |
| 18 | `compiler/src/verify/decl_check/ctfe.ts` | **不改** | `ctfe.ts` 调用 `sema/const_eval.ts`；在 `const_eval.ts` 失败关闭即可拒绝 `InterpStringExpr` 作常量 |
| 19 | `compiler/src/verify/decl_check/decl_rules.ts` | **改** | ① `checkTraitImpl`：支持 `@builtin(builtin_default)` 成员豁免强制覆写、拦截用户类型固有方法与所实现 Trait 任一 `@builtin(builtin_default)` 成员同名（不论签名）报 `E0317`；② 拦截 `error` 类型手写 `impl Display` / `impl Debug` 报 `E0218`；③ 校验 `@std_fmt_sink` 仅允许 `file.pkgId === STD_PKG_ID`（否则报 `E0112`） |
| 20 | `compiler/src/verify/decl_check/impl_pat.ts` | **不改** | 仅匹配 `TypeExpr` 内的常量泛型数组长度 `LiteralExpr`，不消费值位置 `InterpStringExpr` |
| 21 | `compiler/src/verify/decl_check/literals.ts` | **不改** | `InterpStringExpr`（即使 0 槽）在语法/语义上与 `LiteralExpr` 区分处理（禁入模式/属性/`const`），仅 0 槽退化为 `literal` 定型在 `solver.ts`/`check.ts` 复用 `literalCompatCo(dc, want, "string")` |
| 22 | `compiler/src/verify/decl_check/operators.ts` | **不改** | 仅识别算符方法与泛型实例化，无 `InterpStringExpr` 特判 |
| 23 | `compiler/src/verify/decl_check/patterns.ts` | **改** | 核查 `isNominal`（`:746`）对 `InterpStringExpr` 明确返回 `false`，确保无类型标注的 `val s = f"..."` 稳定报 `E0311`（`P06-Q9 = A`） |
| 24 | `compiler/src/verify/decl_check/solver.ts` | **改** | 接入 `InterpStringExpr` 局部双向推导：0 槽定型 `literal`；$m \ge 1$ 槽剥去期望类型外层 `! E`/`?` 后若为 `str` 则定型为 `str`，其余定型为 `String`；为各槽递归建子求解并校验 `T_k: Display` |
| 25 | `compiler/src/verify/decl_check/synth.ts` | **改** | `synthRaw` 对 `InterpStringExpr` 返回 `null`（交 `solver`/`check` 按期望类型定型，同 `LiteralExpr`）或在无期望上下文回落 `literal`（0 槽）/ `String`（$m \ge 1$ 槽），保证与 `E36`（单次 `commitTy`）零冲突 |
| 26 | `compiler/src/verify/decl_check/check.ts` | **改** | `checkRulesAt` 新增 `case "InterpStringExpr"`：逐槽递归 `check(dc, slot, null, env)`、校验 `satisfiesTrait(dc, slotTy, "Display")`（不满足报 `E0515`，且若 `satisfiesTrait(..., "Debug")` 则附加含 `{fmt.debug(expr)}` 的 `fixRecipe`）、按期望类型提交 `literal` / `Temp_stmt str` / `String` 并校验 `compatCo`；在二元 `==`/`!=` 下推另一侧 `str` 期望至 `InterpStringExpr` |
| 27 | `compiler/src/verify/decl_check/type_utils.ts` | **改** | `BUILTIN_HOSTS` 等基表由 `builtins.gen.ts` 驱动；核对 `StringBuf`/`FmtError`/`FmtWrite`/`Display`/`Debug` 归类无漏项 |
| 28 | `compiler/src/verify/decl_check/unprovable.ts` | **改** | `probeRef` 等若遍历子表达式须覆及 `InterpStringExpr.slots`；确认不会对合法 `InterpStringExpr` 误报 `E0348` |
| 29 | `compiler/src/verify/borrow_cfg/build.ts` | **改** | `buildBcExprNode` 新增 `case "InterpStringExpr"`，生成 `{ kind: "interp", slots: e.slots.map(...), isTempStr, span }`（`isTempStr` 读取前端 `e.ty` 是否为 `str` 视图），同步在 `borrow_cfg/ir.ts` & `borrow_cfg/types.ts` 登记 `StringBuf`（`"unique"`, 非视图）与 `FmtError` |
| 30 | `compiler/src/verify/bounds_prover.ts` | **不改** | 已通过 `NON_CHILD_KEYS` 通用反射递归全部子节点（`:295,:443,:802`），自动扫描 `InterpStringExpr.slots` 中的下标表达式；`LiteralExpr` 仅用于线性仿射项提取 |
| 31 | `compiler/src/verify/ffi/unsafe_boundary.ts` | **改** | `walkExpr`（`:545`）新增 `case "InterpStringExpr"` 递归扫描 `e.slots`，防止 `f"{unsafe_fn()}"` 绕过 `mask [Unsafe]` 检查（`E0611`） |
| 32 | `compiler/src/verify/spec_purity.ts` | **改** | 在 `checkSpecExpr` 新增 `case "InterpStringExpr"`：显式拒收插值串进入 `requires`/`ensures`/`invariant`（报 `E0801_IMPURE_SPEC_EXPR`），失败关闭 |
| 33 | `compiler/src/backend/lower/cleanup.ts` | **改** | 新增 `case "InterpStringExpr"`：递归规划各槽子表达式临时析构，以及 `Temp_stmt str` 底层匿名 `StringBuf` 在语句出口的 LIFO 释放 |
| 34 | `compiler/src/backend/lower/gc_guards.ts` | **改** | 新增 `case "InterpStringExpr"`：递归分析各槽的 `KA`/`KB` GC 守卫（防槽内经 `gc` 路径借用漏插守卫） |
| 35 | `compiler/src/backend/lower/gc_roots.ts` | **改** | `exprMayHitSafepoint`（`:512`）与 `walkExprRoots`（`:951`）新增 `case "InterpStringExpr"`：递归收集槽内根，且 $m \ge 1$ 槽保守视为可触发安全点（因用户 `Display.fmt_display` 可能分配 `gc` 或触发回调） |
| 36 | `compiler/src/backend/lower/gc_typeinfo.ts` | **不改** | 仅处理 `LiteralExpr` 数组长度；`StringBuf` 不含强 GC 引用（`MayContainStrongGc = false`） |
| 37 | `compiler/src/backend/lower/iter_inline.ts` | **改** | 新增 `case "InterpStringExpr"`：递归克隆/替换 `e.slots` 中的局部绑定与接收者，支持在 `iter fn` 内使用 `f"..."` |
| 38 | `compiler/src/backend/lower/mono.ts` | **改** | ① `scanExpr` 新增 `case "InterpStringExpr"`：扫描槽子表达式、收集各槽 `Display` 实例（含 `fmt_display` 单态化及 `StringBuf` 擦除为 `mut dyn FmtWrite` 虚表）、识别 `@std_fmt_sink` 调用并收集目标 `out` 的 `FmtWrite` 虚表/方法；② `recordVTable` 扩展支持 `@builtin(builtin_default)`（`write_char`/`to_string`）及内建/自动合成 `Display`/`Debug`/`FmtWrite` 虚表槽；③ 收集 `FmtError` 进入错误注册表 |
| 39 | `compiler/src/backend/c99/emit_expr.ts` | **改** | 新增 `case "InterpStringExpr"`：0 槽发射静态 `literal`；$m \ge 1$ 槽按先左到右 `eval_ro_or_temp` 求值全部槽 → 写入临时 `StringBuf`（检查 `FORMAT_ERROR_IN_MEMORY`）→ `String` 走 `into_string`、`Temp_stmt str` 走 `as_str` 并在语句出口释放 |
| 40 | `compiler/src/backend/js/arena_elide.ts` | **改** | 新增 `case "InterpStringExpr"`：递归扫描 `e.slots`（两处 `switch`，`:1526` & `:2327`），防槽内 Arena 访问漏记导致过激消检 |
| 41 | `compiler/src/backend/js/gen.ts` | **改** | 新增 `case "InterpStringExpr"`、`@std_fmt_sink` 流式块生成、`StringBuf` / `Display` / `Debug` / `FmtWrite` / `@builtin(builtin_default)` / `dyn` 虚表与 `f32` `scalarHint` 透传 |
| 42 | `compiler/src/backend/js/run.ts` | **不改** | 仅在蓝图测试参数合成中匹配简单 `LiteralExpr`；不直接消费函数体表达式 |
| 43 | **`compiler/src/fv/vir_lower.ts` & `compiler/src/fv/call_graph.ts`** | **待用户裁定（§6 阻塞项 A）** | **`vir_lower.ts:362-1264`（`lowerExpr`）为无 `default:` 的穷尽 `switch (e.kind): VirExpr`**，新增 `InterpStringExpr` 后不加 `case "InterpStringExpr":` 会导致 `tsc`（`E19`）直接报 `TS2366` 编不过；`vir_lower.ts:1680` 与 `call_graph.ts:238` 亦需失败关闭/扫描 `slots`。与交接单“严禁触碰 `compiler/src/fv/**`”红线硬冲突，必须由用户拍板！ |

### 1.4 其他非 `LiteralExpr` 命中但必须改动的触点清单

| 类别 | 触点文件 | 变更内容 |
| :--- | :--- | :--- |
| **规范与运行期专卷** | `R01`、`R02`、`R03`、`R04`、`R05`、`R14`、`R15`、`R16`、`R17`（生成）、`RT-Vol.1 §2.3`、`docs/ledger/spec_gap_ledger.md`（`G-62` → `待验收`）、`P-06` 提案卷首与 `proposal/README.md` | 同批回填规范正文并保持 `E15` 五维全 0；运行 `grammar-sync`、`diag-sync`、`attr-sync`、`builtin-sync` |
| **内建蓝图真值源** | `library/builtin/{marker,string,scalars,vec,slots,domains,arena}.jni` | 新增 `FmtError`、`FmtWrite`、`Display`、`Debug`、`FaultCode.FormatErrorInMemory`、`StringBuf` 及内建类型 `Display`/`Debug` 声明；严禁删除既有 373 键子集 |
| **真值源同步器** | `compiler/src/sema/builtin_sync.ts`、`compiler/src/sema/builtin_index.ts`、`compiler/src/sema/builtins.ts`、`compiler/src/attributes/registry_sync.ts` | 解析并导出 `@builtin(builtin_default)` 元数据（`hasBuiltinDefault`），登记 `@std_fmt_sink` |
| **词法器与编解码** | `compiler/src/frontend/lexer.ts`、`compiler/src/core/string_lit.ts` | 新增 `f"` / `` f` `` 嵌套插值词法栈、四步多行管线、槽内换行/注释拦截 `E0105` |
| **类型/特征/所有权/效果** | `compiler/src/verify/decl_check/{bounds,decl_index,call_sig,member_access,compat,codes}.ts`、`compiler/src/verify/ownership/{origin,call,flow,context}.ts`、`compiler/src/verify/effect_inferencer.ts` | 余归纳 `visiting` `Debug` 判定、`checkErasureLeaf` 支持内建/合成 `Display`/`Debug`/`FmtWrite` 擦除、`@builtin(builtin_default)` 调用解析、ownership `interp` 节点 `Temp_stmt` + `eval_ro_or_temp` + `reserveConflict` `E0106`、`effect_inferencer` 记入插值槽 `Display.fmt_display` 调用边与 `boundCalls` |
| **C99 后端与纯 C 运行时** | `runtime/c99/rt_core.{h,c}`、`runtime/c99/tests/test_rt_core.c`、`compiler/src/backend/lower/layout.ts`、`compiler/src/backend/c99/{context,emit_decl,emit_builtin,emit_call,emit_coerce}.ts` | `JN_FAULT_FORMAT_ERROR_IN_MEMORY`（19 项）、`jn_strbuf_t`（`3P`）与 `into_string` 强制 `__jn_try_realloc` 收缩 + 精确分配回退、纯 C11 Ryu-f32 binary32 最短往返、`ensureDisplayFn`/`ensureDebugFn`、vtable 默认方法/合成方法 thunk、`@std_fmt_sink` 流式块发射 |
| **JS 参考运行时与单测/语料** | `compiler/runtime/jrt.ts`、`compiler/runtime/gc_rt.ts`、`compiler/tests/{lexer,parser,diagnostics,builtins,runtime,c99,lower,spec_corpus}/**`、`compiler/tools/c99_diff.ts` | `jrt` `StringBuf` + 视图冻结 + Ryu-f32 + `Debug`/`Display`/`FORMAT_ERROR_IN_MEMORY`、各套件正反例与 `spec_corpus` 一分支一文件语料 |

---

## 2. 核心设计方案（逐项回答交接单 §3 四大问题）

> **口径前提**：下述方案以**已整案拍板的 `P-06 v2.2` 正文与附录 G**为唯一规范基准（与交接单表述冲突的 8 处集中列于 §6 阻塞项 B 请用户拍板确认）。

### 2.1 词法插值栈与多行 `` f`...` `` 四步流水线 + `ast_printer` 往返（答 §3 #1）

1. **零新增保留字触发（`lexer.ts#scanIdentOrKeyword`）**：
   - 扫出标识符 `raw` 后，当且仅当 `raw === "f"` 且 `this.peek() === '"'` 或 `` this.peek() === "`" ``（零空白间隔）时，转入 `scanInterpString(isRaw: boolean)`；其余一切情况（含 `f "a"`、`f("a")`）按原 `ident` 产出。
   - 进入前保存 `leadingNewline = this.sawNewline`，出口恢复到首 token，防多行内部换行污染外层 ASI（沿用 `P06-1` FC-4）。
2. **Token 流设计（简洁无歧义，天然支持任意嵌套插值）**：
   - 新增 3 种结构化插值记号（或在 `TokenKind` 增 `interp_start` / `interp_mid` / `interp_end`，携带已解码静态文本切片与 `rawString?: true` 标记）：
     - 0 槽形态：`f"abc"` / `` f`abc` `` 产出单个 `interp_single`（`raw: boolean`, `text: string`），解析为 `InterpStringExpr { parts: [text], slots: [] }`（**不产出普通 `string` token**，从而在语法层彻底杜绝 0 槽 `f"abc"` 误进模式 / 属性 / `const` / `import` 位，违者统一报 `E0105`！）；
     - $m \ge 1$ 槽形态：产出 `interp_start(T_0)` → `<slot_0 完整标准 Token 序列>` → `interp_mid(T_1)` → … → `<slot_{m-1} 完整标准 Token 序列>` → `interp_end(T_m)`。
3. **嵌套插值栈与单行槽硬拦截（状态机）**：
   - 维护实例级显式帧栈 `interpStack: InterpFrame[]`（零模块级状态），每帧记录 `{ isRaw, startLine, startCol, braceDepth, chunks: (RawTextChunk | SlotTokenSlice)[] }`；
   - **扫描静态文本段时**：
     - 双写 `{{` / `}}` 最长匹配整体记入当前文本段（如 `{{{x}}}` 切为文本 `"{"` + 槽 `x` + 文本 `"}"`）；
     - 遇到落单 `}`：立即报 `E0105`（孤立闭合花括号），继续错误恢复；
     - 遇到单 `{`：进入插值槽子扫描（`braceDepth = 1`），复用主词法循环扫描标准 Jenny 记号，同时附加**槽内硬约束**：
       - **遇物理换行 `\n` / `\r`**：立即报 `E0105`（插值槽内禁止跨物理换行）；
       - **遇 `//` 或 `/*`**：立即报 `E0105`（插值槽内禁止注释）；
       - 槽内嵌套 `{`（结构体构造 `Point { x: 1 }`、块表达式）使 `braceDepth += 1`，`}` 使 `braceDepth -= 1`；
       - 槽内嵌套普通 `"..."` / `` `...` `` 或内层 `f"..."` / `` f`...` `` 递归压入新词法帧（互不干扰外层 `braceDepth`；注意内层反引号串亦受外层单行槽物理换行约束，若内层含换行同样被槽内禁换行规则拦截报 `E0105`）；
       - 当 `braceDepth === 0` 消费闭合 `}` 时，若槽内有效 Token 数为 0（`f"{}"` 或 `f"{   }"`），立即报 `E0105`（空插值槽）。
   - **四步确定性多行 `` f`...` `` 管线**（严格对齐 `P-06 v2.2 §3.1.2 #2`）：
     1. **词法切分**：完成上述 `[rawText_0, slotTokens_0, rawText_1, ..., rawText_m]` 切分（静态文本段保持未反转义状态，保留 ```` `` ````、`{{`、`}}`）；
     2. **换行归一化**：对所有 `rawText_i` 将 `\r\n` 与独立 `\r` 归一为 `\n`（记录各逻辑行物理行号供 `E0119` 精确定位）；
     3. **首末行定界与 $P_{\text{base}}$ 精确前缀剥离（仅多行 `` f`...` ``，即任意 `rawText_i` 含 `\n`）**：
        - 按静态文本段内的 `\n` 切分为逻辑行序列；**每个插值槽在行空白判定中视作非空白原子占位符**；
        - 末行（闭合 `` ` `` 所在逻辑行）若含任何非水平空白字符或插值槽，立即在闭合 `` ` `` 处报 1 条 **`E0119`**；
        - 否则取 $P_{\text{base}}$ 为末行水平空白前缀并丢弃末行；首行仅含水平空白且无槽则丢弃，否则保留且不剥缩进；
        - 其余各保留正文行：若既无槽又仅含水平空白则归一为空行 `""`；否则校验行首文本段以 $P_{\text{base}}$ 为精确字节前缀（违者报 **`E0119`**，区分为缩进不足 vs Space/Tab 混用）并剥离前 $|P_{\text{base}}|$ 字节；
     4. **文本反转义**：对每个 `rawText_i` 解码（`f"..."` 解码 `core/string_lit.ts#decodeJennyEscapes` + `{{`/`}}` → `{`/`}`；`` f`...` `` 解码 ```` `` ```` → `` ` `` + `{{`/`}}` → `{`/`}`），随后按序向主 `tokens` 流发射 `interp_start` / 槽内 tokens / `interp_mid` / `interp_end`（注意槽内 tokens 不应触发外层 ASI 分号注入！）。
4. **`ast_printer.ts` 往返还原**：
   - 打印 `InterpStringExpr` 统一规范化为单行 `f"..."` 形态（经 `encodeJennyStringLit` 转义控制字符与 `\"`/`\\` 后，再将字面 `{` / `}` 替换为 `{{` / `}}`，中间插入 `{<printExpr(slot)>}`）。
   - 验证：重新 lex+parse 后得到的 `parts` 与 `slots` AST 与原始完全恒等，满足 `E8` 往返恒等，且不受多行缩进上下文影响。

### 2.2 `InterpStringExpr` 双向求解、临时视图、`@std_fmt_sink` 与 32 格正交核查（答 §3 #2）

1. **接入 `solver.ts` / `synth.ts` / `check.ts`（`P06-Q6 = A`、`P06-Q9 = A`）**：
   - 唯一纯辅助函数 `interpTargetType(dc, e, hint)`:
     - `e.slots.length === 0` → `nameTy("literal", e.span)`；
     - `e.slots.length >= 1` → 展开 `hint` 类型别名并剥离外层 `TypeResult` (`! E`) 与 `TypeNullable` (`?`) 得到 `h2`：若 `h2` 为内建 `str`，返回 `nameTy("str", e.span)`（并由外层 `compatCo` 自动附加 `NullLift` / `ResultLift` 转换链）；其余全部返回 `nameTy("String", e.span)`。
   - 在 `solver.ts`（`:2763` 旁）与 `check.ts#checkRulesAt`（`:1573` 旁）共用此单一判定：
     - 每个槽表达式 `slot_k` 以无期望类型做 `check(dc, slot_k, null, env)` 并获取 `slotTy`；
     - 校验 `satisfiesTrait(dc, slotTy, "Display", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets)`：不满足时在 `slot_k.span` 报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；若同时满足 `satisfiesTrait(dc, slotTy, "Debug", ...)`，附加 `P-06 v2.2 §3.1.2 #3` 规定的 `fixRecipe`（提示改写为 `{fmt.debug(expr)}` 或实现 `impl Display`）；
     - `patterns.ts#isNominal` 对 `InterpStringExpr` 返回 `false`，保证 `val s = f"x={x}"` 报 **`E0311`**；
     - 二元比较 `==` / `!=`：当一侧为 `InterpStringExpr`、另一侧已定型为 `str` 时，将 `str` 作为期望类型下推给 `InterpStringExpr`（令 `f"a={x}" == s` 零拷贝成立；`f"a={x}" == "a1"` 时 `InterpStringExpr` 定型为 `String`、`"a1"` 为 `literal <: String` 同样合法）。
2. **32 格控制流壳正交核查清单（SOP §5 G2 ④）**：
   - 覆盖 **4 壳**（`if` / `match` / `catch` / `??`）× **4 位置**（有期望 `str`/`String` / 无期望值位 / 顶层语句丢弃位 / 嵌套丢弃位）× **2 来源**（0 槽 `f"a"` vs 含槽 `f"a={x}"`）：
     - 期望下推沿用现有 `shellArmEnv` 叶子下推机制（不给壳本身挂转换）：
       - 期望 `str` / `str?` / `str ! E`：`if c { f"a={x}" } else { f"b={y}" }` 两臂叶子均定型 `Temp_stmt str`，在语句内消费（如 `takes_str(...)`）合法，赋给局部 `val s: str = ...` 或 `return ...` 报 `E0207`；
       - 期望 `String`：两臂均定型 `String`，拥有值可绑定/返回；
       - `??` 左侧 `opt_str ?? f"def={x}"`：右侧继承左侧剥 `?` 后的 `str` 定型为 `Temp_stmt str`（跨语句逃逸同样报 `E0207`）；`opt_string ?? f"def={x}"` 右侧定型为 `String`；
       - 无期望 / 丢弃位：0 槽定型 `literal`、含槽定型 `String`（若未消费仅作语句值，按现有未使用值规则处理）。
3. **`Temp_stmt` 视图生命周期与 `E0207` / `E0106`（`borrow_cfg` + `ownership/`）**：
   - `borrow_cfg/build.ts` 将 `InterpStringExpr` 降级为 `{ kind: "interp", slots: readonly BcExpr[], isTempStr: boolean, span }`（`isTempStr` 由前端 `e.ty` 唯一决定）。
   - `ownership/origin.ts#originOf`：
     - `slots.length === 0` → `out.add("static")`；
     - `isTempStr === true` → `out.add("temp")`（复用现有 `Temp_stmt` 令牌：`val s: str = f"..."`、`return f"..."`、`outer_s = f"..."`、入结构体/数组均由 `bind.ts:237` 与 `origin.ts:432,488` 自动精准拦截报 **`E0207`**；同语句实参 `takes_str(f"...")` 与同语句比较放行）；
     - `isTempStr === false` → 非视图 `String`，`Origin = ∅`。
   - `ownership/flow.ts` & `ownership/call.ts`（`eval_ro_or_temp` + `@std_fmt_sink` 降级前 `E0106` 统一判定）：
     - 对 `interp` 节点左到右遍历各槽 `s_k`：
       - 若 `s_k` 为具名位置 / 位置表达式：只读借用（检查未移交 `E0201`、未处于独占锁 `E0106`、与外层 `callReserve` 无写冲突 `E0106`），**绝不调用 `ownPlace`（零隐式 move `UniqueMove`）**；
       - 若 `s_k` 为右值表达式：正常求值，若结果是视图则检查 `Origin(s_k)` 与外层 `callReserve` 冲突（如 `fmt.write(mut sb, f"{sb.as_str()}")`、`fmt.write(mut sb, f"{fmt.debug(sb)}")` 立即命中外层 `mut sb` 预约报 **`E0106`**！），若结果是标量（如 `sb.len()`）则接收者瞬时借用完毕即释放，零冲突放行；
     - 因该检查发生在所有权验证阶段（早于后端 `@std_fmt_sink` 展开），故**无论是否命中下沉（含导入别名、普通函数），别名合法性 100% 同判**！
4. **`@std_fmt_sink("write" | "writeln")` 识别与流式展开**：
   - **声明身份识别**：`decl_check/call_sig.ts` 在 `CallExpr.inst.callee` 上已记录解析后的 `FnDecl`；在 `backend/lower/mono.ts`、`backend/c99/emit_call.ts`、`backend/js/gen.ts` 共用同一纯辅助函数（放于中立层 `core/` 或 `sema/`）：当且仅当 `callee.kind === "fn"`、`callee.fn` 所属模块 `pkgId === STD_PKG_ID`、带 `@std_fmt_sink("write" | "writeln")`、且 `args.length === 2`、且 `args[1].value.kind === "InterpStringExpr"`（直接书写，非 `?` 等外层包裹）时命中下沉。
   - **语义等价展开（`void ! FmtError` 块值，绝不偷发 `?`）**：
     1. 按左到右顺序预求值全部槽 `__slot_0 .. __slot_{m-1}`（具名位置取地址/只读借用引用，右值存入语句临时槽并登记块出口 LIFO 析构）；
     2. 擦除/重借 `args[0]` 为 `__w: mut dyn FmtWrite`；
     3. 顺序执行 `write_str(s_i)`（空段跳过）与 `__slot_k.fmt_display(__w)`（`"writeln"` 末段追加 `"\n"`），任一步返回 `err(fe)` 时立即跳转至块出口，按 LIFO 析构临时槽并产出该 `err(fe)` 作为表达式块值；全部成功产出 `ok(void)`。
5. **`effect_inferencer.ts` 接入**：
   - 遍历 `InterpStringExpr` 时，对每个槽 `e_k`（类型 `T_k`）：若 `T_k` 为类型形参/关联投影，记入 `node.boundCalls.push({ tpName, method: "fmt_display", span })`；若 `T_k` 为具体用户类型，将对应 `impl Display for T_k` 的 `fmt_display` 记入直接调用边；若 `T_k` 为 `dyn Display`，并入 trait 声明包能力上界。

### 2.3 `@builtin(builtin_default)`、`dyn FmtWrite` 适配器与余归纳 `pub`-only `Debug`（答 §3 #3）

1. **`@builtin(builtin_default)` 单源贯通**：
   - `R16` 扩展 `@builtin` 封闭 Schema 允许 `FnDecl`（仅限 Trait 成员、且仅限 `ownerPkg === "<builtin>"`）标注 `@builtin(builtin_default)`；
   - `rd_parser.ts` `BUILTIN_FN_KINDS` 纳入 `"builtin_default"`；
   - `builtin_sync.ts` & `builtin_index.ts` 在导出 `BUILTIN_TRAIT_DEFAULT_METHODS`（如 `FmtWrite.write_char`、`Display.to_string`）时标注 `hasBuiltinDefault: true`；
   - `decl_rules.ts#checkTraitImpl`（`:367`）：当 `mem` 带 `@builtin(builtin_default)` 时视为有默认体（用户 `impl` 可省略不写）；
   - **`E0317` 防遮蔽检查（闭环 `R-2` / `P06-Q2 = A`）**：对任意用户名义类型 `S`，若 `S` 显式 `impl Tr for S` 且 `Tr` 含 `@builtin(builtin_default)` 成员 `m`（如 `Display.to_string`、`FmtWrite.write_char`），检查 `S` 的全部固有方法（无论参数/返回签名异同）是否同名 `m`——一旦命中即报 **`E0317_DUPLICATE_NAME`**；内建类型（含 `[]T`/`mut []T`/`Vec<T>` 未 `impl Display` 保留固有 `to_string`，以及内建标量/`String`/`str`/`literal`/`StringBuf` 固有快路径 `to_string`）按内建声明豁免且 `E50` 校验逐字节一致；
   - **方法查找与调用分发**：`call_sig.ts` / `member_access.ts` 在具体类型或泛型 `<T: Display>` / `<W: FmtWrite>` 或 `dyn Display` / `mut dyn FmtWrite` 上解析 `to_string()` / `write_char(c)` 时，若具体 `impl` 未覆写则解析到内建默认体（`Display.to_string` 构造 `StringBuf` → `fmt_display` → `FORMAT_ERROR_IN_MEMORY` 检查 → `into_string`；`FmtWrite.write_char` 在 4B 栈数组 UTF-8 编码 → 调 `self.write_str` 原样透传 `FmtError`）。
2. **`error` 自动 `Display`/`Debug` 与禁覆写 `E0218`（`P06-Q3 = A`）**：
   - `decl_rules.ts`（`:661`）：当 `d.forType` 解析为 `ErrorDecl`（或 `AnyError`）且 `d.target` 为 `Display` 或 `Debug` 时，直接报 **`E0218_ERROR_PARENT_CHAIN_VIOLATION`**；
   - `bounds.ts#satisfiesTrait`：对所有 `ErrorDecl` 与 `AnyError` 无条件返回 `true`（针对 `Display` 与 `Debug`）。
3. **余归纳 `pub`-only `Debug` 自动合成（`P06-Q1 = A`、`P06-Q10 = A`）**：
   - **`bounds.ts#satisfiesTrait`（单一定义处）**：
     - 升级递归守卫为**显式余归纳集合 `visiting: ReadonlySet<string>`**（键为规范化实例化类型键 `keyOf(t)`）：进入名义类型 `S<Args>` 或 `E<Args>` 时，若 `visiting.has(k)` 直接返回 `true`（共归纳最大不动点，支持任意深度的自引用 `struct Node { pub val: i64, pub next: heap Node? }` 与互递归环，无硬编码深度误判）；
     - 显式覆写优先（`IT-8`）：`decl_index.ts` 记录 `explicitDebug: Set<string>`（任何包内对 `S` 写了 `impl Debug for S<...>` 的类型头）；命中 `explicitDebug` 时停止自动合成，仅走 `traitImplFor`；
     - `struct S<Args>`：过滤 `F_pub = [f | f.vis === "pub"]`（预留未来 `@meta("debug_skip")` 钩子），仅对 `F_pub` 中字段的实例化类型递归判 `satisfiesTrait(..., "Debug", nextVisiting)`；非 `pub` 字段完全跳过；
     - `enum E<Args>`：若 `enDecl.vis === "pub"`，要求全部变体载荷递归满足 `Debug`；若为非 `pub`（私有或 `pkg`），**无条件返回 `true`**（运行期隐藏载荷输出 `<Enum>.<Variant>(..)`）；
     - 复合与域类型严格按 `P-06 v2.2 §3.3.3` 全矩阵：`heap T` 递归判 `T: Debug`；`[N]T`/`[]T`/`mut []T`/`Vec<T>`/`InlineBuf<T, N>`/`T?` 递归判 `T: Debug`；`T ! E` 判 `T: Debug ∧ E: Debug`；元组判各分量 `Debug`；`SlotBuf<T>`、`gc`/`handle`/`arena`/`borrow`/`raw`/`shared`/`fn`/`dyn` 无条件满足 `Debug`（不解引用、无地址摘要）。
4. **`dyn FmtWrite` / `dyn Display` / `dyn Debug` 适配器与 C99 0 值循环代码生成**：
   - `bounds.ts#checkErasureLeaf`（`:248`）：对 `Display` / `Debug` / `FmtWrite`（以及内建 Trait）在 `traitImplFor` 为空时补充检查 `satisfiesTrait(dc, eraseTy, traitName0, ...)`，使内建类型（如 `StringBuf` → `mut dyn FmtWrite`、`i64`/`str`/`String` → `dyn Display`）、`error` 及自动合成 `Debug` 结构体均可合法擦除为栈 `dyn` / `mut dyn`（含 `IsView` 接收者，保持 `heap dyn` 禁视图 `E0203` 不变）；
   - `backend/lower/mono.ts#recordVTable`：识别方法体来源为 4 类——① 用户 `impl` 方法、② Trait 源码默认体、③ `@builtin(builtin_default)`（`write_char`/`to_string`）、④ 内建/自动合成体（`StringBuf.write_str`、`Display.fmt_display`、`Debug.fmt_debug`）；
   - **C99 0 值循环架构（`backend/c99/`）**：
     - 在 L2 `emit_decl.ts`（与既有 `ensureEqFn`/`ensureHashFn`/`ensureOrdFn` 同层，仅依赖 `context.ts` 与 `lower/`，**绝不反向 import `emit_call`/`emit_expr`/`emit_stmt`**）新增 `ensureDisplayFn(ctx, ty)` 与 `ensureDebugFn(ctx, ty)`：
       - 先向 `ctx.emittedDisplayFns`/`ctx.emittedDebugFns` 占位注册并提前发射 `static jn_error_t __jn_debug_<key>(const T* self, jn_dyn_t out);` 前向声明，天然支持自引用/互递归 `struct`/`enum`；
       - 用户手写 `impl Display`/`impl Debug` 直接调用已单态化的 C 函数；自动合成 `Debug` 与内建 `Display`/`Debug` 直接经 `out.vtable` 的 `write_str` / `write_char` 虚表槽流式写入；
     - `emitVtables`（同在 L2 `emit_decl.ts:1967`）直接为 `Display`/`Debug`/`FmtWrite` 虚表槽生成薄 thunk 调用 `ensureDisplayFn`/`ensureDebugFn`/默认体，保持 `backend/c99/` 100% 0 值循环 DAG！

### 2.4 `StringBuf` 32/64 位布局、收缩冻结闭环、Ryu-f32 与 `E42` 核查（答 §3 #4）

1. **`StringBuf` 32/64 位物理布局（严格对齐 `P-06 v2.2 §3.2.1`）**：
   - C99 `runtime/c99/rt_core.h` 定义：
     ```c
     typedef struct jn_strbuf {
         uint8_t*   data;          // P bytes; cap==0 时指向静态空串，cap>0 时为 raw_block + 8
         uintptr_t  len_and_flags; // P bytes; [ is_ascii : 1 (bit W-1) | 0 : 1 | byte_len : W-2 ]
         jn_isize_t cap;           // P bytes; 载荷容量（堆块总分配 8 + cap 字节，align = 8）
     } jn_strbuf_t;
     _Static_assert(sizeof(jn_strbuf_t) == 3 * sizeof(void*), "jn_strbuf_t must be 3P bytes");
     ```
   - 64 位为 24B / 对齐 8B，32 位为 12B / 对齐 4B；复用 `rt_core.h:163-165` 的 `JN_STR_IS_ASCII_MASK` (`1 << (JN_PTR_BITS - 1)`) 与 `JN_STR_LEN_MASK`（与 `String`/`str`/`literal` 位编码 100% 同构，零移位写死 64 位）。
2. **`into_string(own self) -> String` 收缩冻结与 `JENNY_RT_AUDIT_ALLOC=1` 100% 无漏洞方案（关 `G-62`）**：
   - `len == 0`：若 `cap > 0` 则 `__jn_free(data - 8, 8u + (size_t)cap, 8u)`，返回 `__jn_str_empty()`（静态 `0b00` 空串）；
   - `len > 0 && cap == len`：$O(1)$ 原地零拷贝写头 `{ rc = 1u, hash_cache = 0u }`，返回 `{ ptr: data, meta: (is_ascii << (W-1)) | JN_STR_IS_RC_MASK | len }`；
   - `len > 0 && cap > len`：
     1. 强制调用 `void* shrunk = __jn_try_realloc(hdr, 8u + (size_t)cap, 8u + len, 8u)`；
     2. **若 `shrunk != NULL`**：`rt_core.c` 内 `__jn_try_realloc` 已同步把审计表登记尺寸从 `8 + cap` 更新为 `8 + len`，写入 `{ rc = 1u, hash_cache = 0u }` 并返回新 `String`；
     3. **若 `shrunk == NULL`（极罕见收缩失败回退）**：**绝不能直接返回原 `8 + cap` 块**（否则后续 `__jn_str_release` 按 `8 + len` 释放必在 `rt_core.c:526` `audit_record_free` 触发 `free layout mismatch` 并 `abort()`，且违反 C23 `free_sized`！）。按 `P-06 v2.2 §3.2.1 #4` 执行精确回退：`void* exact = __jn_alloc(8u + len, 8u)`（失败报致命 `OUT_OF_MEMORY`）→ `memcpy((uint8_t*)exact + 8, data, len)` → `__jn_free(hdr, 8u + (size_t)cap, 8u)` → 写头返回 `String`。
     - 不变式：**一切 RC `String` 活块在审计表中登记尺寸恒等于 `8 + byte_len`**，与 `__jn_str_release` 100% 精确闭合！
   - `StringBuf` 析构（`drop`）：若 `cap > 0` 按精确 `8 + cap` 释放，并清零防双释。
   - `with_capacity(cap)` / `reserve(additional)`：负值或算术溢出（含 `8 + new_cap > JN_STR_LEN_MASK`）恒抛可恢复 `BAD_LENGTH`（`G-37`，不写 `requires`）；`truncate(new_len)` 负值抛 `BAD_LENGTH`，非 UTF-8 码点边界返 `err(StrError.InvalidUtf8Boundary)`，原缓冲完好无损。
3. **IEEE-754 `f32` binary32 最短往返纯 C11 / TypeScript 算法选型**：
   - **选型：零外部依赖的纯整数 Ryu-f32（Ulf Adams `f2s` 算法，~110 行 C11 + 同构 ~90 行 TS）**：
     - 输入为 `uint32_t` IEEE-754 binary32 位模式（经 `memcpy` 读取，严格遵守 C11 strict aliasing）；
     - 特殊值严格遵循 `P-06 v2.2 §3.3.2`（与现行 `emit_decl.ts:299-349` 及 JS `String(v)` 逐字节对齐：`NaN` → `"NaN"`、`+0.0`/`-0.0` → `"0"`、`+Inf` → `"Infinity"`、`-Inf` → `"-Infinity"`）；
     - 有限非零值经 64 位整数查表缩放（46+31 项 `uint64_t` 幂表，约 616 字节静态常量）算出严格最短且按 round-to-even 往返唯一的 `(mantissa, exp10)`，再走与 `f64` 完全相同的定点/科学记法阈值（$k \le n \le 21$ 纯整数、$0 < n \le 21$ 小数、$-6 < n \le 0$ `0.00...`、其余 `e[+-]`）；
     - **优势**：零第三方大库依赖、零 libc `strtof`/`snprintf` 平台/区域设置分歧、`jrt` 与 C99（Linux Clang/GCC、Windows 32/64 位）100% 逐字节等价，且 `0.1f32` 精确产出 `"0.1"`。
4. **`FORMAT_ERROR_IN_MEMORY` 与 `FaultCode` 1:1 联动**：
   - `R15 §4` 新增可恢复故障 `FORMAT_ERROR_IN_MEMORY`（共 19 个非退役故障名）→ `marker.jni` `FaultCode` 新增 `FormatErrorInMemory`（`builtin_sync.ts:2098` 强制 1:1 对账）→ `rt_core.h` 新增 `JN_FAULT_FORMAT_ERROR_IN_MEMORY = 18`（`JN_FAULT_COUNT = 19`）→ `rt_core.c`、`jrt.ts`、`gc_rt.ts` 与相关单测同步。
5. **`E42`（`formal_check.ts` / `formal_diff.ts`）影响核查**：
   - 基线实测：`predicate 149/149, matrix 258/258 (compiler_lags=11, formal_lags=0)`。
   - 核查 `formal/vectors/f1_predicates.json` 不含尚未新增的 `StringBuf`/`FmtError` 测试向量，且本单不改动既有 149 个谓词与 258 个引用组合矩阵规则，因此预期 **`E42` 零差异、`formal_lags == 0`**（若实测出现向量差异则按 `spec_change_sop.md §3 第 5 步` 处理）。

### 2.5 不改什么（严格边界）

- 不创建或修改 `library/std/**`（`std.fmt` 蓝图/实现与 `InlineTextBuf<N>` 留待 `P06-3` / S2b）；
- 不修改 `compiler/tools/regress.ts`、`compiler/tools/regress_schedule.ts`、`docs/design/specs/tests/regression_catalog.md`、`.agents/skills/jenny-coding/**`、`docs/ledger/compiler.md`、`docs/design/archive/**`、`docs/tests/fuzz_seeds.json`；
- 不修改 `compiler/tests/fv/**`；关于 `compiler/src/fv/vir_lower.ts` 与 `call_graph.ts` 的 6 行穷尽编译冲突见 §6 阻塞项 A，未经用户拍板绝不擅动。

---

## 3. 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 消费点 / 阶段 | 失败关闭防线 |
| :-: | :--- | :--- |
| **FC-1** | `lexer.ts` 插值槽内换行与注释 | 插值槽 `{ ... }` 内遇 `\n` / `\r` 或 `//` / `/*` 立即报 `E0105`，绝不吞噬闭合 `}` 或跨行续扫 |
| **FC-2** | `lexer.ts` 空槽 / 孤立花括号 / 未闭合 | `f"{}"`、`f"{ }"`、孤立单 `}`、未闭合 `{`、EOF 未闭合统一报 `E0105` |
| **FC-3** | `lexer.ts` 多行 `` f`...` `` 缩进与闭合行 | 闭合 `` ` `` 未独占一行（含闭合行出现插值槽或非水平空白）仅在闭合 `` ` `` 处报 1 条 `E0119`；正文行（含槽占位）前导空白非 $P_{\text{base}}$ 精确字节前缀报 `E0119` |
| **FC-4** | `rd_parser.ts` / `const_eval.ts` / `spin_prune.ts` / `spec_purity.ts` | `InterpStringExpr`（**含 0 槽**）仅作 `PrimaryExpr`，禁入模式 / `import` / 属性实参 / `ErrorVariant` / `BlueprintTest` / `ConstArgExpr`（`E0105`），禁入 `const` 初值（常量求值拒收）、`@spin if`（`E0355`）与 `requires`/`ensures`/`invariant`（`E0801`） |
| **FC-5** | `rd_parser.ts` + `decl_rules.ts` 内部属性门禁 | `@builtin(builtin_default)` 仅限 `ownerPkg === "<builtin>"` 的 Trait 方法位，用户使用报 `E0112`；`@std_fmt_sink` 仅限 `pkgId === STD_PKG_ID` 的 `FnDecl` 且参数严格为 `"write" \| "writeln"`，违者一律报 `E0112` |
| **FC-6** | `decl_check/patterns.ts` + `check.ts` | 无标注 `val s = f"..."`（含 0 槽与多槽）按 `R01 §1.1` 报 `E0311`；插值槽不满足 `Display` 报 `E0515`（若满足 `Debug` 必附含 `fmt.debug` 的 `fixRecipe`） |
| **FC-7** | `decl_check/decl_rules.ts` 禁覆写与防遮蔽 | `error` / `AnyError` 手写 `impl Display` 或 `impl Debug` 报 `E0218`；用户类型固有方法与所实现 Trait 的任一 `@builtin(builtin_default)` 成员同名（不论签名）报 `E0317` |
| **FC-8** | `decl_check/bounds.ts` 余归纳 `Debug` | 用规范类型键集合 `visiting` 终止自引用/互递归环，绝不因栈溢出崩溃；`explicitDebug` 命中时立即停止自动合成；`pub enum` 逐载荷校验，非 `pub` `enum` 跳过载荷并在运行期遮蔽为 `"(..)"` |
| **FC-9** | `verify/ownership/{origin,bind,call,flow}.ts` | `Temp_stmt str` 跨语句逃逸（局部绑定 / `return` / 赋值外层 / 装入结构体或容器）一律报 `E0207`；具名 `UniqueMove` 槽只读借用绝不隐式 move；`@std_fmt_sink` 调用中槽的 `PlaceRoot` 或 `Origin` 与 `mut out` 相交在降级前统一报 `E0106` |
| **FC-10** | `verify/ffi/unsafe_boundary.ts` & `verify/effect_inferencer.ts` | 递归扫描 `InterpStringExpr.slots`，拦截槽内未加 `mask [Unsafe]` 的不安全调用（`E0611`），并将各槽 `Display.fmt_display` 效果与 `boundCalls` 完整并入调用函数 |
| **FC-11** | `backend/lower/{cleanup,gc_roots,gc_guards,iter_inline,mono}.ts` & `backend/js/arena_elide.ts` | 所有下游 AST 遍历器显式覆及 `case "InterpStringExpr"`，无静默跳过槽子表达式；$m \ge 1$ 槽保守视作安全点 |
| **FC-12** | `runtime/c99/rt_core.c` `StringBuf` 尺寸闭环 | `with_capacity`/`reserve` 负值与溢出恒抛可恢复 `BAD_LENGTH`；`truncate` 负值抛 `BAD_LENGTH`、非 UTF-8 边界返 `err(StrError.InvalidUtf8Boundary)`；`into_string` 在 `cap > len > 0` 时强制 `__jn_try_realloc` 收缩，失败时精确分配拷贝并释放旧块，`JENNY_RT_AUDIT_ALLOC=1` 0 尺寸失配 |
| **FC-13** | `jrt` 与 C99 `FORMAT_ERROR_IN_MEMORY` | `Display.to_string` 与内存态 `f"..."` 遇被调 `fmt_display` 返回 `err(fe)` 绝不吞错，双后端一致触发可恢复 `FORMAT_ERROR_IN_MEMORY` 并完整拆栈清理临时 `StringBuf` 与槽临时量（零泄漏） |
| **FC-14** | `jrt` 与 C99 `@std_fmt_sink` 块值 | 下沉展开恒产出 `void ! FmtError` 值，绝不向包含函数偷发 `?`；短路返回 `err(fe)` 前按 LIFO 完整析构全部预求值临时槽 |
| **FC-15** | `jrt` 与 C99 `f32` binary32 最短往返 | `f32` 绝不先拓宽为 `f64` 格式化；双后端走同构 Ryu-f32 算法，与现行 `f64` 规范形规则逐字节一致 |
| **FC-16** | `compiler/src/fv/{vir_lower,call_graph}.ts`（待 §6 拍板） | 若获批微改：`vir_lower.ts` 显式抛 `FV_UNSUPPORTED_CONSTRUCT`（`tsc` 穷尽闭合），`call_graph.ts` 递归扫描 `e.slots` 防漏调用边 |

---

## 4. 探针、正反例与撤回变异维度规划

1. **词法 / 解析 / 往返（`tests/lexer/`、`tests/parser/`）**：`f"..."` / `` f`...` `` 0 槽、多槽、嵌套花括号/结构体/嵌套插值、`{{`/`}}`、`{{{x}}}`、多行缩进剥离与 `E0119`、槽内换行/注释/空槽/孤立 `}` 报 `E0105`、禁位（模式/属性/`const`/`import`）报 `E0105`、`ast_printer` 往返恒等。
2. **语义 / 所有权 / `spec_corpus`（严格一分支一文件）**：
   - `E0207`：`val s: str = f"x={x}"`、`return f"x={x}"`、`if c { f"a={x}" } else { f"b={y}" }` 逃逸、`opt ?? f"d={x}"` 逃逸；
   - `E0311`：`val s = f"x={x}"`；
   - `E0515`：未实现 `Display` 类型入插值槽（校验满足 `Debug` 时 `fixRecipe` 含 `fmt.debug`）；
   - `E0218`：`error` 手写 `impl Display` 与 `impl Debug`（两个独立文件）；
   - `E0317`：用户 `impl Display` 含固有 `to_string`（同签名与不同签名）、`impl FmtWrite` 含固有 `write_char`（各自独立文件）；
   - `E0112`：非 `std` 包写 `@std_fmt_sink`、`@std_fmt_sink` 非法参数、用户写 `@builtin(builtin_default)`；
   - `E0202`：`StringBuf.as_str()`/`as_bytes()` 存活期调 `push_str`/`clear`/`into_string`；
   - `E0106`：模拟 `STD_PKG_ID` 包夹具中 `write(mut sb, f"{sb}")` / `write(mut sb, f"{sb.as_str()}")`（成对同构：下沉调用 vs 非下沉别名/普通函数均报 `E0106`，`write(mut sb, f"len={sb.len()}")` 均通过）；
   - **32 格控制流壳矩阵**（`if`/`match`/`catch`/`??` × 4 位置 × 0 槽/含槽）+ `UniqueMove` 具名变量 `f"{u}"` 零隐式 move 后继续使用。
3. **双后端 64/32 位对齐（`E48`/`E49`/`E50` + `jrt_tests`）**：
   - `StringBuf.with_capacity(1024)` 写短串 → `into_string()` 释放，在 `JENNY_RT_AUDIT_ALLOC=1` 下验证 0 尺寸失配、0 泄漏；`len == 0` 释放返静态空串；`with_capacity(-1)`/`reserve(-1)` 抛 `BAD_LENGTH`；`truncate` 非边界返 `err(StrError.InvalidUtf8Boundary)`；
   - `0.1f32` → `"0.1"`、`0.3f32` → `"0.3"`、`1.0` / `-0.0` / `NaN` / `Infinity` / `-Infinity` 双后端逐字节一致；
   - `pub`-only `Debug`：全 `pub`、含私有不可打印字段（尾随 `, ..`）、全私有（`{ .. }`）、空结构体（`{}`）、自引用递归 `struct Node`、`pub enum` vs 私有 `enum`（`"(..)"`）、显式 `impl Debug` 覆写优先、全部不透明域摘要；
   - `FORMAT_ERROR_IN_MEMORY`：流式 `FmtWrite` 正常传播 `err(...)`；`to_string()` 与内存 `f"{bad}"` 触发可恢复 `FORMAT_ERROR_IN_MEMORY` 且 `catch` 恢复零泄漏。
4. **5 刀撤回变异（导出副本）**：
   - M1：撤回 `StringBuf.into_string` `cap > len` 收缩 → `E48` `JENNY_RT_AUDIT_ALLOC=1` 立即 `abort` 变红；
   - M2：撤回 `@std_fmt_sink` 降级前 `E0106` 别名检查 → 别名反例变红；
   - M3：撤回 `Temp_stmt str` 的 `out.add("temp")` → `E0207` 逃逸反例变红；
   - M4：撤回余归纳 `Debug` 的隐藏字段 `, ..` 或非 `pub` `enum` 载荷遮蔽 → `Debug` 双后端断言变红；
   - M5：撤回 `f32` Ryu-f32 退化为 `f64` 拓宽 → `0.1f32 == "0.1"` 在 `jrt` 与 C99 立即变红。

---

## 5. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s01_view_arg_then_slot_mut.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s02_slot_own_and_ro_view.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s04_block_assign_in_arg.jn"
  ],
  "expected_new_accept": [
    "docs/tests/2026-12-11_p06_p23b_review_probes/b2.jn",
    "docs/tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance_probes/neg/n07_fstring_not_yet.jn"
  ],
  "expected_other_change": [
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s03_pair_base_vs_interp.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/neg/lex_n9.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r01_slot_variants.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r02_field_sibling_pair.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r03_slot_block_assign.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r04_const_c3.jn",
    "docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r04_const_c5.jn"
  ]
}
```

> 说明：本单除上述 3 份历史探针外，不收紧也不放宽既有语料（保持 `[]T`/`mut []T`/`Vec<T>` 固有 `to_string` 兼容、`f64` 规范形不变、既有 373 键内建全保留）：
> - `docs/tests/2026-12-11_metaprog_revision_probes/p29b_spun_write_all_equiv.jn`（预期新增拒绝 `E0317`）：P-06 落地前的历史探针（文件内显式注释 `P-06 has not landed builtin Display for primitives yet`），在顶层手动定义了 `pub error FmtError`、`pub trait FmtWrite`、`pub trait Display`；本单落地内建同名协议后按 `R01`/`R17` 禁止遮蔽报 `E0317_DUPLICATE_NAME`；
> - `docs/tests/2026-12-11_p06_p23b_review_probes/b2.jn`（预期新增接受 `0` 错）：P-06 评审期历史探针 `pub fn demo(x: i64) -> String { return f"hi {x}" }`，原基线因尚未支持 `f"..."` 报 `E0105`，本单落地后合法通过；
> - `docs/tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance_probes/neg/n07_fstring_not_yet.jn`（预期新增接受 `0` 错）：P06-1 验收留出反例 `pub fn f() -> literal { return f`x` }`（文件内显式注释 `P06-2 的 f`...` 本单不落地`），本单落地 0 槽 `` f`x` ``（静态类型 `literal`）后合法通过。

---

## 6. 待用户裁定项

本单第 0 步扫描发现 **2 项硬停单阻塞**，必须由项目负责人拍板后方可进入实现阶段：

### 阻塞项 A（`SCOPE_CHANGE`）：`compiler/src/fv/**` 红线与 `tsc`（`E19`）穷尽检查硬冲突

- **事实依据**：
  - 交接单 §1 明确规定“严禁触碰 `compiler/src/fv/**`（专归同拍并行批 `B-20261215-fvm-4`）”。
  - 代码实测：`compiler/src/fv/vir_lower.ts:362-1264` 的 `lowerExpr(e: Expr, ...): VirExpr` 是对 `core/ast.ts#Expr` 的**无 `default:` 穷尽 `switch (e.kind)`**；此外 `vir_lower.ts:1600-1687`（`collectTrustedWrites`）与 `compiler/src/fv/call_graph.ts:122-240`（`scanExprFacts`）也直接按 `Expr.kind` 分派。
  - `InterpStringExpr` 无法在纯语法层 `core/lower.ts` 消除（依赖类型推导、`Display` 约束、`Temp_stmt` 视图与 `@std_fmt_sink` 名字解析），且若借壳 `LiteralExpr` 会令 `fv/call_graph.ts` 静默漏掉插值槽内函数调用、构成 `fv` 健全性漏洞。
  - 因此只要在 `core/ast.ts#Expr` 新增 `InterpStringExpr` 而不改 `compiler/src/fv/vir_lower.ts`，`tsc`（`E19`）必然报 `TS2366` 编译失败。
- **方案建议**：
  - **选项 A1（推荐）**：授权本单对 `compiler/src/fv/vir_lower.ts`（`:1257` 与 `:1680` 追加 2 行 `case "InterpStringExpr":` 失败关闭）及 `compiler/src/fv/call_graph.ts`（`:238` 追加 4 行扫描 `e.slots`）做极小、零逻辑耦合的 6 行补齐（与 `B-20261215-fvm-4` 合并冲突极小且纯机械可解）。
  - **选项 A2**：死守 0 文件重叠红线——暂停 `B-20261215-p06-2`（`HOLD`），等 `B-20261215-fvm-4` 合入 `develop` 后再继续本单。

### 阻塞项 B（`SPEC_RULING`）：交接单正文与已整案拍板权威提案 `P-06 v2.2` 存在 8 处实质矛盾

交接单卷首以 [`P-06 v2.2`](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（2026-12-11 用户整案拍板 `P06-Q1`～`Q11`）为权威上位依据，但交接单正文与 `P-06 v2.2` 在以下 **8 处**互相矛盾（其中第 1、6 项按交接单写法甚至会直接击穿现行 `E50` 基线或 `rt_core.c` 分配审计）：

| # | 议题 | 交接单表述 | 已拍板 `P-06 v2.2` 规范原文（+ 代码基线实测） |
| :-: | :--- | :--- | :--- |
| 1 | **浮点 `Display`/`to_string` 规范形** | §2.3/§4：`1.0 -> "1.0"`、`-0.0 -> "-0.0"`、`"inf"`/`"-inf"`/`"NaN"` | `§3.3.2`（`m-4` 闭环）与现行 `emit_decl.ts:299-349` / `jrt.ts:11000`：**`1.0 -> "1"`**（$k \le n \le 21$ 纯整数记法）、**`+0.0`/`-0.0 -> "0"`**、**`"Infinity"`/`"-Infinity"`/`"NaN"`**（改变现行 `f64` 输出会破坏既有 `E50` 基线） |
| 2 | **`FmtError` 变体** | §2.1/§2.3/§4：`pub error FmtError { Failed }` | `§3.3.1`（`:325-331`）：`CapacityExceeded` / `SinkFailed` + `impl Clone for FmtError` |
| 3 | **`Display` 方法名** | §2.1/§2.2/§2.3/§4：`Display.fmt` | `§3.3.1`（`:322, 339-343`）：**`Display.fmt_display`**（依 `R03 §1.5 IT-4(d)` 与 `Debug.fmt_debug` 错名） |
| 4 | **`StringBuf` 布局与 API 清单** | §2.1/§3：`is_ascii` 置 `cap` 最高位；列 `is_ascii`、`push_ascii_byte`，漏 `from_str`/`byte_at`/`is_char_boundary`/`shrink_to_fit`/`to_string` 及 `Default`/`Clone`/`Eq`/`Ord`/`Hash` | `§3.2.1–§3.2.2`（`:213-307`）：`is_ascii` 置 **`len_and_flags: usize` 最高位**（与 `String`/`str` 同构），`cap: isize`；完整 18 方法 + 8 Trait（无 `is_ascii`/`push_ascii_byte`） |
| 5 | **`StringBuf.truncate` `is_ascii` 更新** | §2.3：非 ASCII 截断后重扫或精确更新 | `§3.2.1 #2`（`:229`）：`new_len == 0` 重置为 `1`，其余单向保守保留原位（绝不重扫，符合 `R02 §3`） |
| 6 | **`into_string` 收缩失败回退** | §2.1：收缩失败回退使用原 `8 + cap` 块、不触发 `OUT_OF_MEMORY` | `§3.2.1 #4`（`:236`，`P06-Q11 = A`）：收缩返回 `NULL` 时**精确分配 `8 + byte_len`、拷贝并按 `8 + cap` 释放旧块**（分配失败报致命 `OUT_OF_MEMORY`）。实测 `rt_core.c:526` `audit_record_free` 遇 `8 + len != 8 + cap` 必 `abort()`，交接单回退与审计红线自相矛盾 |
| 7 | **`Debug` 不透明摘要与 `heap T`** | §2.1：`"<gc>"`/`"<handle>"`/...、`"heap(<inner>)"` | `§3.3.3`（`:395-404`，`P06-Q10 = A`）：`heap T` 透明输出 `<inner>`；域摘要为 `"gc(..)"`/`"null"`/`"gc(weak)"`、`"handle(own)"`/`"null"`/`"handle(weak)"`/`"handle(null)"`、`"arena(..)"`/`"arena(null)"`、`"borrow(..)"`、`"raw(..)"`/`"raw(null)"`、`"shared(..)"`、`"fn(..)"`、`"dyn(..)"` |
| 8 | **`error` `Display`/`Debug` 输出** | §2.1：`Display` 输出 `self.message()`，`Debug` 输出 `self.format()` | `§3.3.2–§3.3.3`（`:377, 394`，`P06-Q3 = A`）：`Display` 流式输出 **`self.format()`**（完整 `parent` 链），`Debug` 输出 **`<ErrorName>.<Variant>("<chain>")`** |

- **方案建议**：
  - **选项 B1（强烈推荐）**：严格遵循**已拍板规范 `P-06 v2.2`（铁律 1：语言规则只以规范为准）**，以 `P-06 v2.2` 正文与附录 G 为全部 8 处的唯一真值，并在实施时同步勘误交接单口径。
  - **选项 B2**：推翻 `P-06 v2.2` 部分已拍板条目改按交接单口径执行（将需另开规范修订并修改既有 `f64` 基线与 `RT-Vol.1` 审计契约，不推荐）。

---

## 7. 请验收线确认项

1. **`FaultCode.FormatErrorInMemory` 1:1 联动**：依据 `library/builtin/marker.jni:22`、`compiler/src/sema/builtin_sync.ts:2098`（强制 `FaultCode` 枚举与 `R15 §4` `PANIC_LEVELS` 1:1 对账）与 `runtime/c99/rt_core.h:19`，新增 `FORMAT_ERROR_IN_MEMORY` 后同步在 `FaultCode` 与 `jn_fault_code_t` 增补第 19 项 `FormatErrorInMemory` / `JN_FAULT_FORMAT_ERROR_IN_MEMORY` 并刷新对应快照测试。
2. **`@std_fmt_sink` 包身份校验落点与夹具口径**：依据 `compiler/src/module/package.ts:866`（`file.pkgId` 在解析之后才打标）及交接单 §1 红线（本单不改 `library/std/**`），`@std_fmt_sink` 的语法/位置/参数检查放 `rd_parser.ts`、`pkgId === STD_PKG_ID` 归属检查放 `decl_rules.ts`，正例与 `E0106` 别名测试复用 `compiler/tests/sema/dropeff_tests.ts:278` 同款内存模拟 `STD_PKG_ID` 模块夹具验证。
3. **`ast_printer.ts` 往返规范化形态**：参照 `P06-1` 将 `RawStringLit` 规范化为单行双引号的先例，`ast_printer.ts` 将 `InterpStringExpr` 统一打印为单行 `f"..."`（文本段 `{`/`}` 双写还原为 `{{`/`}}`），保证 `E8` 往返恒等且独立于缩进上下文。

---

## 8. 需留意事项（告知）

- 实施期（获批解阻后）拟从批次号段 `[783879000, 783880000)` 申请新种子 `783879000`（及 `--gc-fault` 用 `783879001`）并仅追加至 `docs/orchestrator/batches/B-20261215-p06-2/fuzz_seeds.json`，不碰全局 `docs/tests/fuzz_seeds.json`。
- 本单未触碰 `compiler/tools/regress.ts` 与 `docs/design/specs/tests/regression_catalog.md`；已核查 `regress.ts --catalog` 仅核对 `35_k0_axiom_examples.md` 等公理用例 ID，不阻塞本单新增内建/语料/双后端单测。

---

## 9. 流程摩擦

1. **交接单红线与代码结构耦合冲突**：交接单 §1 将 `compiler/src/fv/**` 列为并行批 `B-20261215-fvm-4` 独占禁改区以期实现物理 0 重叠，但 `compiler/src/fv/vir_lower.ts:362` 存在对 `Core.Expr` 的无 `default:` 穷尽 `switch`，导致新增 AST 表达式节点在 `tsc`（`E19`）下必然编译失败；已按协作规范在第 0 步登记为 `NEED_HUMAN`（§6 阻塞项 A）交用户裁定。
2. **交接单摘要与上位已拍板提案 `P-06 v2.2` 存在 8 处漂移**：交接单 §2–§4 在浮点格式、`FmtError` 变体、`Display` 方法名、`StringBuf` 布局/API/收缩回退、`Debug` 摘要及 `error` 输出等 8 处与所引权威上位提案 `P-06 v2.2` 不一致；已按 `AGENTS.md` 铁律 1 在第 0 步逐项举证并登记为 `NEED_HUMAN`（§6 阻塞项 B）交用户一次拍板，避免实施期返工。

---

## 10. 实施期记录（🔎 自检通过，待独立验收）

### 10.1 上位裁定与提交清单

- **用户决策 Q1（2026-12-15，决策单 `docs/orchestrator/batches/B-20261215-p06-2/decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md`）**：选 **A**——以已拍板 `P-06 v2.2` 为全部 8 处唯一口径，并放行 `compiler/src/fv/{vir_lower,call_graph}.ts` 6 行最小失败关闭补齐后开跑实现。
- **提交链（分支 `orch/T-20261215-p06-2-stringbuf-fmt-interp-literals`，基线 `develop`）**：
  1. `4de5ad0c4`：`[agy-code] docs(tasks): 补齐 P06-2 第 0 步触点扫描、设计卡与待裁定项`
  2. `1a3bff528`：人工决策 Q1（选 A）
  3. `3dc250d92`：`[agy-code] feat(spec+compiler): 落地 P06-2 StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f\`...\` 插值双后端`
  4. `6841b6d18`：`[agy-code] fix(decl_check): 修复泛型形参擦除 dyn 的 E0512 漏报并补全 3 份历史探针 impact-predict`
  5. `901c9ef32`：`[agy-code] fix(jrt+c99+decl_check): 修复回归门禁 E16/E18/E23/E34/E49 的 5 处问题`（`node tools/orchestrator.ts verify` 主控自检入账提交）

### 10.2 实施内容与性质定性（全部根本解决，0 项临时补丁）

| 模块 | 改动要点 | 性质 |
| :--- | :--- | :-: |
| 规范卷与四单一真值源 | 同批切换 `R01`–`R05`、`R14`–`R17`、`RT-Vol.1 §2.3`（关 `G-62`）与 `library/builtin/{arena,domains,marker,scalars,slots,string,vec}.jni`；由四 `*-sync` 重生成诊断/属性/内建/文法全部产物并经四 `*-check` 零漂移 | 根本解决 |
| 词法/解析/AST/打印 | `f"..."` / `` f`...` `` 全词法解析（含 `{{`/`}}`、多行闭合缩进剥离与 `E0119`、槽内换行/注释/空槽/孤立 `}` 报 `E0105`、Pratt `led` 循环遇 `interp_*` 止步）、`InterpStringExpr` 仅入 `PrimaryExpr`、`ast_printer` 单行 `f"..."` 往返恒等 | 根本解决 |
| 语义/类型/所有权/效果/授权 `fv/` 补齐 | `StringBuf` 入 `BUILTIN_HOSTS` / `SPECIAL_NAMES` / `PURE_PRIMITIVE_TYPES`、`wrapBuiltinRet` 支持 `void ! Err`、`@builtin(builtin_default)` & `@std_fmt_sink` 门禁（`E0112`）、`error`/`AnyError` 禁手写 `impl Display`/`Debug`（`E0218`）、防固有方法遮蔽（`E0317`）、余归纳 `pub`-only `Debug`、`Temp_stmt str`（`E0207`）、`@std_fmt_sink` 降级前 `E0106` 双层别名拦截（`freeze.ts` + `flow.ts`，含 `ToDyn` 视图适配器与 `withoutTopCallReserve`）、`checkErasureLeaf` `!isBareTypeParam` 守卫、`E0515` `fmt.debug` `fixRecipe`、`fv/{vir_lower,call_graph}.ts` 6 行最小失败关闭补齐 | 根本解决 |
| C99 运行时与双后端（`jrt` + C99） | `rt_core.{h,c}` 落地 `JN_FAULT_FORMAT_ERROR_IN_MEMORY = 18`、无外部依赖精确 512-bit 整数 binary32 最短往返 `__jn_str_to_string_f32`、`jn_strbuf_t`（`3P`）+ `into_string` 强制收缩冻结（关 `G-62`）；`jrt` 同步落地 `StringBufV`、`formatF32Shortest`、`FmtDebugDesc` 全矩阵与 `FORMAT_ERROR_IN_MEMORY`；双后端统一实现两阶段插值/`@std_fmt_sink` 求值（先左到右求值槽，再流式写 `out`）及控制流壳（`if`/`match`/`catch`/`??`）臂产出视图时保留 `Temp_stmt` 至外层语句末释放 | 根本解决 |

### 10.3 失败关闭（FC-1～FC-16）逐项落点核对

| 编号 | 落点位置 | 核对结果 |
| :-: | :--- | :-: |
| FC-1 | `compiler/src/frontend/lexer.ts`（插值槽内换行 / 注释即时 `E0105`） | ✅ |
| FC-2 | `compiler/src/frontend/lexer.ts` + `rd_parser.ts`（空槽 / 孤立 `}` / 未闭合报 `E0105`） | ✅ |
| FC-3 | `compiler/src/frontend/lexer.ts`（多行 `` f`...` `` 闭合缩进剥离与 `E0119`） | ✅ |
| FC-4 | `rd_parser.ts` / `const_eval.ts` / `spin_prune.ts` / `spec_purity.ts`（禁入模式/属性/`const`/`@spin`/契约） | ✅ |
| FC-5 | `rd_parser.ts` + `decl_check/decl_rules.ts`（`@builtin(builtin_default)` 与 `@std_fmt_sink` 报 `E0112`） | ✅ |
| FC-6 | `decl_check/patterns.ts` + `decl_check/check.ts`（无标注 `E0311`、缺 `Display` 报 `E0515` + `fmt.debug` 建议） | ✅ |
| FC-7 | `decl_check/decl_rules.ts`（`error`/`AnyError` 报 `E0218`、固有方法遮蔽 `builtin_default` 报 `E0317`） | ✅ |
| FC-8 | `decl_check/bounds.ts`（`visiting` 余归纳 `pub`-only `Debug`、非 `pub` `enum` 遮蔽） | ✅ |
| FC-9 | `verify/ownership/{origin,freeze,flow}.ts`（`Temp_stmt` `E0207`、`UniqueMove` 零移交、`@std_fmt_sink` `E0106`） | ✅ |
| FC-10 | `verify/ffi/unsafe_boundary.ts` + `verify/effect_inferencer.ts`（递归扫描 `slots` 与 `Display.fmt_display` 效果） | ✅ |
| FC-11 | `backend/lower/{cleanup,gc_roots,gc_guards,iter_inline,mono}.ts` + `backend/js/arena_elide.ts`（全覆 `InterpStringExpr`） | ✅ |
| FC-12 | `runtime/c99/rt_core.c`（`StringBuf` `BAD_LENGTH`、`InvalidUtf8Boundary`、`into_string` 强制收缩冻结） | ✅ |
| FC-13 | `runtime/jrt.ts` + `backend/c99/{emit_expr,emit_decl}.ts`（`FORMAT_ERROR_IN_MEMORY` 可恢复拆栈零泄漏） | ✅ |
| FC-14 | `backend/js/gen.ts` + `backend/c99/emit_call.ts`（`@std_fmt_sink` 恒产 `void ! FmtError` 值、短路前 LIFO 清理） | ✅ |
| FC-15 | `runtime/c99/rt_core.c` `__jn_str_to_string_f32` + `runtime/jrt.ts` `formatF32Shortest`（独立 binary32 最短往返） | ✅ |
| FC-16 | `compiler/src/fv/{vir_lower,call_graph}.ts`（按 Q1=A 补齐 6 行最小失败关闭） | ✅ |

### 10.4 提交态实测结果（提交 `901c9ef32`）

- **主控自检命令 `node tools/orchestrator.ts verify`（提交 `901c9ef32`，耗时 `718.5s`，退出码 `0`，已由主控入账）**：
  - `preflight`：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT` 复核）；
  - `impact_scan`（第 6 项）：**0 处预测外变化**（3 份历史探针变化与 `impact-predict` 100% 匹配）；
  - `patch_census`（第 8 项，当前树 vs `develop`）：`S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13`（增量 `S:+0 F:+0 T:+0 R:+0 W:+2 K:+0 G:+0`，0 条裸 `R<N>` 注释）；
  - `regress`：**50 / 50 全部通过**（含 E1–E50：四 `*-check`、E6 词法 36/36、E8 解析 39/39、E11 诊断 25/25、E16 `spec_corpus` 3519/3519 全绿、E18 `jrt_tests` 149/149、E19 `tsc` 0 错、E23 差分 0 健全性缺陷、E26 内建 64 类 / 4 错误 / 50 常量 / 714 方法一致、E34 能力缺口 0 新发现、E42 `formal_diff` 149/149 + 258/258、E48 `c99_rt` 13/13 全绿含 `64bit_ASan_UBSan`/`JENNY_RT_AUDIT_ALLOC=1`、E49 `c99_abi_lower_tests` 21/21 含新增 T21 `p06_2_fmt_interp_tests` 6/6 双端 `auditLiveAllocs === 0`、E50 双后端黄金差分 `runtimeDiffPassed=86, failed=0` + GCC 常驻档通过）；
  - `regress --catalog`：**一致**。
- **`docs_audit.ts`**：300 篇文档 **0 断链**。
- **本批次独立模糊种子（`docs/orchestrator/batches/B-20261215-p06-2/fuzz_seeds.json`，`phase: "IMPLEMENTING"`）**：
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 783879000 --show 0`：2015 变异体，接受 314（干净 222，未验证 92），**0 健全性缺陷（内存/类型）**，**0 审计缺陷**，**0 不可达新增**。
- **5 刀撤回变异自证（导出副本 `git archive HEAD`，退出码均非 0 立即击杀）**：
  - M1（撤回 `rt_core.c` `StringBuf.into_string` `cap > len` 收缩）→ `test_rt_core` 立即 `abort` 击杀；
  - M2（撤回 `ownership/{freeze,flow}.ts` `@std_fmt_sink` 降级前 `E0106` 别名拦截）→ `p06_2_fmt_interp_tests` T6 立即击杀；
  - M3（撤回 `ownership/origin.ts` `InterpStringExpr` `"temp"` 来源）→ `E0207-N92.jn` 立即击杀；
  - M4（撤回 `backend/js/gen.ts` `pub`-only `Debug` 私有字段遮蔽）→ `p06_2_fmt_interp_tests` T4 立即击杀；
  - M5（撤回 `runtime/jrt.ts` `f32` binary32 独立最短往返）→ `p06_2_fmt_interp_tests` T2 立即击杀。

### 10.5 需留意事项（告知）

1. **台账与提案状态已同步**：`docs/ledger/spec_gap_ledger.md` 中 `G-62` 已更新为 `待验收`；`P-06` 提案卷首及 `docs/design/specs/proposal/README.md` 已同步标注 `P06-2` 自检通过、待独立验收。
2. **Q1=A 放行项**：已按用户决策 Q1=A 严格以 `P-06 v2.2` 为全部 8 处口径（`Display.fmt_display`、`FmtError.{CapacityExceeded, SinkFailed}`、`1.0 -> "1"` / `-0.0 -> "0"` / `"Infinity"` 等），并在 `compiler/src/fv/{vir_lower,call_graph}.ts` 做了 6 行最小失败关闭补齐；`tests/c99/core_tests.ts` C12 中既有 `f32(1.1).to_string().len() == 17` 断言同步更新为 `== "1.1"`（对齐 binary32 最短往返）。
3. **3 份历史探针在 `impact-predict` 中已登记**：`p29b_spun_write_all_equiv.jn`（预落地占位定义 `FmtError`/`FmtWrite`/`Display` 新增 `E0317`）、`b2.jn`（`f"hi {x}"` 新增接受）与 `n07_fstring_not_yet.jn`（P06-1 预留 0 槽 `` f`x` `` 新增接受），均为 P06-2 落地后的预期变化。
4. **控制流壳视图临时生命周期顺手根治**：在 `jrt.ts` / `js/gen.ts` 与 `c99/emit_expr.ts` 补齐了 `if`/`match`/`catch`/`??` 臂产出视图时的 `Temp_stmt` 保留至外层语句末释放（与 `C99` 既有 `emit_common.ts` `promoteEscapingArenaViewGuards` 对齐），连带根治了 `if c { "a" } else { String.from_str("b").as_str() }` 在 `jrt` 中的同源 UAF。

### 10.6 流程摩擦（实施期）

无新增流程摩擦（第 0 步已上报的 2 项摩擦不再重复上报）。

### 10.7 没做 / 交接

- `P06-3`（`library/std/fmt/mod.{jni,jn}` 冻结与 `.agents/skills/jenny-coding/` 知识包同步）归后续切片，本单严守红线未触碰 `library/std/**`、`compiler/tests/fv/**`、`compiler/tools/regress*.ts`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/compiler.md` 与全局 `docs/tests/fuzz_seeds.json`。
- 待独立验收核对全部实测结果与留出探针后，再行将 `G-62` 与 `P06-2` 标为已验收。

---

## 11. 返工轮记录（🔎 自检通过，待独立验收）

### 11.1 返工项逐条闭环与性质定性（全部根本解决，0 项临时补丁）

| 返工项 | 改动落点与根治方案 | 性质 |
| :-: | :--- | :-: |
| **R1（健全性）** | 彻底删除 `verify/ownership/freeze.ts#withoutTopCallReserve`，`verify/ownership/flow.ts` `case "interp"` 完整保持外层调用预约栈检查槽内表达式（`verify/ownership/bind.ts#checkAssign` 同步核查 `ctx.state.callReserve` 封堵槽内块直接赋值）；仅在 `core/types.ts#FnSig` 增加 `stdFmtSink`（由 `borrow_cfg/build.ts` 调 `core/ast.ts#stdFmtSinkKindOf` 统一透传并继承配对 `.jni` 蓝图属性），`verify/ownership/call.ts` 对 `@std_fmt_sink` 且第 2 实参为插值串的调用按既有两阶段语义将第 0 实参预订为 `"reservedMut"`，仅放行 `sb.len()` 等瞬时只读且结果非视图的嵌套调用，所有槽内 `mut`/`own`/写操作均与无插值同形写法 100% 同判。 | 根本解决 |
| **R2（规范一致）** | `syntax/core_decl/index.ts#parseConstDecl` 新增递归检查 `findInterpStringSpan`，凡 `const` 常量初值（顶层 / `pub const` / `struct` / `impl` 成员）含插值串一律在解析期报 `E0105`（零级联 `E0344`），与 `P-06 v2.2 §3.1.2`、`R01 §2.3`、`R14 §1.6` 严格一致。 | 根本解决 |
| **R3（双后端单源）** | 将 `core/ast.ts#stdFmtSinkKindOf(fn, blueprint?, pkgId?)` 升级为全链路唯一真值源（强制校验 `pkgId === STD_PKG_ID` 且兼读 `.jn` 与配对 `.jni` 蓝图属性）；删除 `backend/js/gen.ts` 私有副本改调单源；`backend/c99/context.ts` 同步收录带 `@std_fmt_sink` 的 `.jni` 自由函数至 `blueprintContracts`，`backend/c99/emit_call.ts` 透传配对蓝图。 | 根本解决 |

### 11.2 返工提交与新增测试

- **代码与测试提交**：`4be704c20`（`[agy-code] fix(ownership+parser+backend): 根治 P06-2 验收返工三项（插值槽预约健全性 / const 初值 E0105 / @std_fmt_sink 单源）`）
- **新增 6 条单分支独立文件 `spec_corpus` 反例**：
  - `compiler/tests/spec_corpus/E0106/E0106-N108.jn`：`mut []i64` 视图实参 + 槽内 `mut` 重分配（`E0106`）
  - `compiler/tests/spec_corpus/E0106/E0106-N109.jn`：`[]i64` 只读视图实参 + 槽内 `mut`（`E0106`）
  - `compiler/tests/spec_corpus/E0106/E0106-N110.jn`：`mut` 实参 + 槽内 `mut`（`E0106`）
  - `compiler/tests/spec_corpus/E0201/E0201-N89.jn`：`mut` 实参 + 槽内 `own` 移交（`E0201`）
  - `compiler/tests/spec_corpus/E0105/E0105-N60.jn`：`const C: literal = f"abc"`（`E0105`）
  - `compiler/tests/spec_corpus/E0105/E0105-N61.jn`：`pub const C: String = f"a{1}"`（`E0105`）
- **扩展 `compiler/tests/c99/p06_2_fmt_interp_tests.ts` T6**：
  - 新增配对 `.jni`（仅蓝图声明 `@std_fmt_sink("write")`/`@std_fmt_sink("writeln")`）+ `.jn` 实现模拟 `std.fmt` 双后端单测，覆盖模块限定 `fmt.write`/`fmt.writeln`、成员导入 `import std.fmt.{write}`、`sb.len()` 合法放行，以及 `FailDisp` 在 `jrt` 与 C99 双端均走流式降级返回 `err(FmtError.SinkFailed)`（而非触发 `FORMAT_ERROR_IN_MEMORY`，且 C99 `auditLiveAllocs === 0`）；
  - 新增 `@std_fmt_sink` 槽内 `mut` 宿主（`E0106`）与槽内 `own` 宿主（`E0201`）反例验证。

### 11.3 提交态实测结果（提交 `4be704c20`）

- **主控自检命令 `node tools/orchestrator.ts verify`（提交 `4be704c20`，耗时 `483.5s`，退出码 `0`，已由主控入账）**：
  - `preflight`：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT` 复核）；
  - `impact_scan`（第 6 项）：**0 处预测外变化**（`impact-predict` 已补列入 `sound/s01`、`sound/s02`、`sound/s03` 与 `neg/lex_n9.jn`）；
  - `patch_census`（第 8 项，当前树 vs `develop`）：`S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13`（增量 `S:+0 F:+0 T:+0 R:+0 W:+2 K:+0 G:+0`，0 条裸 `R<N>` 注释）；
  - `regress`：**52 / 52 全部通过**；
  - `regress --catalog`：**一致**。
- **验收留出探针实测核对**：
  - `sound/s01_view_arg_then_slot_mut.jn`：1 错误 `[E0106_READONLY_PARAM_MUTATION]`；
  - `sound/s02_slot_own_and_ro_view.jn`：2 错误（`t_own` 报 `E0201_USE_AFTER_OWN`，`t_roview` 报 `E0106_READONLY_PARAM_MUTATION`）；
  - `sound/s03_pair_base_vs_interp.jn`：6/6 全部报 `E0106_READONLY_PARAM_MUTATION`（`t_read`/`t_sb`/`t_bump` 与 `base_*` 100% 同判）；
  - `neg/lex_n9.jn`：1 错误 `[E0105_JN_PARSE_ERROR]`（零级联 `E0344`）。
- **四单一真值源与文档审计**：`grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全绿；`docs_audit.ts` 0 断链。

### 11.4 需留意事项（告知）

1. **`mut 实参 + 槽内 own 移交` 的诊断码归属**：按现行 `verify/ownership/freeze.ts#reserveConflict`（台账 `D102`），调用内对已借用宿主执行 `own` 移交统一报 `E0201_USE_AFTER_OWN`（与无插值同形写法 `h(mut sb, eat(own sb).to_string().as_str())` 一致），故在 `E0106/` 目录新增 3 条 `E0106` 反例（`E0106-N108/N109/N110`）的同时，将槽内 `own` 移交反例按真实码落入 `E0201/E0201-N89.jn`，并在 `T6` 同步覆盖 `@std_fmt_sink` 槽内 `mut`（`E0106`）与 `own`（`E0201`）。
2. **`G-62` 台账与 `P-06` 提案状态**：`spec_gap_ledger.md` 中 `G-62` 保持 `待验收` 并已追加返工自检轨迹；`P-06` 提案卷首及 `proposal/README.md` 保持 `P06-2` 自检通过、待独立验收。

### 11.5 流程摩擦（返工轮）

无。

### 11.6 没做 / 交接

- 未触碰任何禁止修改范围（`library/std/**`、`compiler/tests/fv/**`、`compiler/tools/regress*.ts`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/compiler.md`、全局 `docs/tests/fuzz_seeds.json`）；工作区干净待独立验收复验。

---

## 12. 返工 2 轮记录（🔎 自检通过，待独立验收）

### 12.1 返工 2 清单（RW-1～RW-4）闭环与顺手修复 `D480` 定性

| 编号 | 实施内容 | 性质 |
| :-: | :--- | :-: |
| **RW-1** | 锁死 `call.ts#isStdFmtSinkInterp` 两阶段放行：`compiler/tests/c99/p06_2_fmt_interp_tests.ts` T6 `run_paired_sink` 新增 `fn count(s: StringBuf) -> isize` 与双后端（`jrt` + C99 `auditLiveAllocs === 0`）正例 `fmt.write(mut sb, f",n={count(sb)}")`，同步新增普通非 sink 对照反例 `h(mut sb, f"n={count(sb)}")`（落入 T6 与独立语料 `E0106-N111.jn`，均报 `E0106`）。 | 补锁测试 |
| **RW-2** | 锁死 `verify/ownership/bind.ts#checkAssign` 外层调用预约冲突检查（顺手修复台账 **`D480`**）：在 `compiler/tests/spec_corpus/E0106/` 按一个分支一个文件新增 5 条反例——`E0106-N112.jn`（普通实参 `if` 块内变量赋值）、`E0106-N113.jn`（字段赋值）、`E0106-N114.jn`（整体重绑）、`E0106-N115.jn`（`match` 臂块内赋值）与 `E0106-N116.jn`（插值槽内单行块赋值）。 | 补锁测试 |
| **RW-3** | 在本日志 §5 `impact-predict` 补列复核轮新探针：`expected_new_reject` 补 `sound/s04_block_assign_in_arg.jn`；`expected_other_change` 补 `rework/r01_slot_variants.jn`、`rework/r02_field_sibling_pair.jn`、`rework/r03_slot_block_assign.jn`、`rework/r04_const_c3.jn`、`rework/r04_const_c5.jn`，经 `impact_scan` 实跑确认 0 处预测外变化。 | 预测对齐 |
| **RW-4** | **顺手修复 `D480` 说明**：上轮返工提交 `4be704c20` 在 `verify/ownership/bind.ts#checkAssign` 中为左值位置补齐外层 `ctx.state.callReserve` 冲突检查（`reserveConflict(ctx, lvExpr, "mut", st.span)` → 报 `E0106`），从所有权预约检查唯一入口**根本解决**了基线既有的“调用实参内块式表达式对已预约位置赋值导致悬垂视图写入（C99 ASan heap-use-after-free / `jrt` `EXCLUSIVE_VIOLATION`）”健全性缺陷（`D480`，0 项临时补丁）；本轮已由 `E0106-N112`～`N116` 5 条语料锁死，并在 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d480) `D480` 总览行标为 `待验收`、详情卡状态轨迹追加 `→ **已修，待独立验收**`。 | 根本解决 + 台账同步 |

### 12.2 提交与导出副本撤回变异自证

- **测试与预测提交**：`204e27d59`（`[agy-code] test(ownership+c99): 补齐 @std_fmt_sink 两阶段放行与 D480 块内赋值 7 条锁死用例并更新 impact-predict`）
- **导出副本（`git archive HEAD`）撤回变异实测**：
  - **V2（关掉 `call.ts` 两处 `isStdFmtSinkInterp`）**：`node tests/c99/p06_2_fmt_interp_tests.ts` 退出码 `1`（**立即击杀**）；
  - **V4（撤回 `bind.ts#checkAssign` 外层 `callReserve` 冲突检查）**：`node tools/spec_corpus.ts --only E0106-N112,E0106-N113,E0106-N114,E0106-N115,E0106-N116 --strict` 退出码 `1`（**立即击杀**）。

### 12.3 提交态实测结果（提交 `204e27d59`）

- **主控自检命令 `node tools/orchestrator.ts verify`（提交 `204e27d59`，耗时 `484.2s`，退出码 `0`，已由主控入账）**：
  - `preflight`：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT` 复核）；
  - `impact_scan`（第 6 项）：**0 处预测外变化**；
  - `patch_census`（第 8 项，当前树 vs `develop`）：`S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13`（增量 `S:+0 F:+0 T:+0 R:+0 W:+2 K:+0 G:+0`）；
  - `regress`：**52 / 52 全部通过**；
  - `regress --catalog`：**一致**。
- **`docs_audit.ts`**：**0 断链**。

### 12.4 需留意事项（告知）

1. **按 RW-4 更新 `docs/ledger/compiler.md` `D480`**：本轮按独立验收清单 RW-4 明确要求，将 `D480` 总览状态更新为 `待验收` 并在详情卡状态轨迹追加 `→ **已修，待独立验收**`（仅改 `D480` 条目，未动任何其他台账条目）。
2. **`V2` 与 `V4` 两刀先前存活的撤回变异均已在导出副本实测击杀**（退出码均为 `1`）。

### 12.5 流程摩擦（返工 2 轮）

无。
