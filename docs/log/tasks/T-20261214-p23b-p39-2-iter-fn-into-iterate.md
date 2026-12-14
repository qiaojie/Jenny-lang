# 任务日志：`T-20261214-p23b-p39-2-iter-fn-into-iterate`（`P-23b v1.2` + `P39-2`）

- **任务 ID**：`T-20261214-p23b-p39-2-iter-fn-into-iterate`
- **所属批次**：`B-20261214-p23b-p39-2`（Wave 2B 首拍，与 `B-20261214-fvm-3a` 零文件重叠并行）
- **当前阶段**：实施完成（🔎 自检通过，待独立验收）
- **基线分支与验证提交**：`orch/T-20261214-p23b-p39-2-iter-fn-into-iterate`（第 0 步基线 `f927c5866`，首轮 `9c25a7971`，返工轮 1 `5d66cdb5c`，返工轮 2 `bbd232c49`，返工轮 3 验证提交 `636ac3b67`，对照基准 `develop`）
- **交接单**：[`docs/handoff/T-20261214-p23b-p39-2-iter-fn-into-iterate.md`](../../handoff/T-20261214-p23b-p39-2-iter-fn-into-iterate.md)
- **上位权威依据**：
  - [`P-23b v1.2`](../../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)（`P23b-Q1`～`Q8` 全部整案拍板，附录 E.3 两处措辞带入第 0 步）
  - [`P-39 v1.2`](../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) §3.2（`P39-2` `into_iterate(own self)`，`P39-Q5` 已拍板）
  - [`M0.3.1` 落地计划](../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md) §3.2 `P39-2`

---

## 1. 第 0 步全盘触点扫描与检索口径

### 1.1 检索目录与正则（供验收线同口径复核）

在 `f927c5866` 上实测执行以下只读检索：

1. **编译器 `iter`/`yield`/`for`/`E0349` 触点**：
   - 目录：`compiler/src/`（排除 `*.gen.ts`）
   - 命令：`rg -n -g '!*.gen.ts' "YieldStmt|ForStmt|isIter|E0349|iterCallInfo|into_iterate|iterate|enumerate" compiler/src/`
   - 结果：命中 46 个非生成源码文件（详表见 §1.2）。
2. **同类 AST 节点构造与浅拷贝点（`FnDecl`/`ForStmt`/`YieldStmt`，SOP §4.2 #3）**：
   - 目录：`compiler/src/`（排除 `*.gen.ts`）
   - 命令：`rg -n 'kind:\s*"(FnDecl|ForStmt|YieldStmt)"' compiler/src/ -g '!*.gen.ts'`
   - 结果：命中 12 个文件（详表见 §1.3，逐文件标注改/不改及理由）。
3. **新增诊断码空闲核实**：
   - 目录：`docs/design/specs/reference/15_diagnostics_registry.md`、`compiler/src/`
   - 命令：`rg -n "E0119|E0120|E0229|E0354" docs/design/specs/reference/15_diagnostics_registry.md compiler/src/`
   - 结果：`E0120`、`E0229`、`E0354` 均为 **0 命中**（仅 `R15` 第 137 行 `E0355` 注释提及“因 `P-23b` 已规划 `E0354` 故顺取空号 `E0355`”）。
4. **全仓影响面扫描（供 `impact-predict`）**：
   - 目录：仓库根（排除 `docs/design/archive/**`、`perf_probes/**`、`**/node_modules/**`，对齐 `compiler/tools/impact_scan.ts:214-231`）
   - 命令：`rg -l --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' --glob '!perf_probes/**' --glob '!**/node_modules/**' '(\biter\s+fn\b|\byield\b)' . | sort`
   - 命令：`rg -l --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' --glob '!perf_probes/**' --glob '!**/node_modules/**' 'for\s+own\b' . | xargs rg -l 'InlineBuf'`
   - 现状实测（`cd compiler && node src/jenny.ts check <file>`）：
     - `docs/tests/2026-12-11_p06_p23b_review_probes/q5_iterfn.jn`：2 × `E0109`（放开后将变为 0 错误）；
     - `docs/tests/2026-12-11_p06_p23b_rereview_probes/t2_trait_iter.jn`：1 × `E0109`（文法收窄后将变为 `E0105`）；
     - `docs/tests/2026-12-11_p06_p23b_rereview_probes/t3_iter_err.jn`：2 × `E0109`（文法收窄后将变为 `E0105`）；
     - `docs/tests/2026-12-11_p06_p23b_rereview_probes/t9_spin_iter.jn`：3 × `E0105`、0 × `E0109`（现行已报 `E0105`，无变化，印证附录 E.3 #2）；
     - `docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h10_stmt_safe_yield.jn`：1 × `E0112` + 2 × `E0109`（放开后去 2 × `E0109`，保留 `E0112`）；
     - `compiler/tests/parser/corpus/full_constructs.jn`：含 `delegate` `E0109` + 2 × `iter`/`yield` `E0109` + `E0347`（放开后去 2 × `E0109`）；
     - `library/archive/v2.0_std/` 下 10 个文件（`collections/{hash_map,lru_cache,vec_deque,vec}.{jn,jni}` 与 `io/path_buf.{jn,jni}`）：因 `impact_scan.ts:216` 仅排除 `docs/design/archive/` 不排除 `library/archive/`，实测各含 2～6 条 `iter fn`/`yield` `E0109`（放开后去 `E0109`，保留既有 `E0110`/`E0105`）；
     - `compiler/tests/spec_corpus/E0345/E0345-N452.jn`：P39-1 反例“InlineBuf 不提供消费遍历 `for own x in own b`（归 P39-2）”，本单将更新该语料（改测未实现 `into_iterate` 的自定义结构体），修改后 `impact_scan` 不比较内容不同的文件。

### 1.2 流水线逐阶段触点清单（对照 `compiler_architecture_guide.md` §1）

| 阶段 | 文件与现状行号 | 现状断言 | 本单动作 |
| :--- | :--- | :--- | :--- |
| **0. 规范与真值源** | `docs/design/specs/reference/01_*.md`（§6.2 L379-414）、`08_*.md`（§4.4-4.5 L364-407）、`09_*.md`（§4 L196-245）、`13_*.md`（§8.5 L465-485） | 仍将用户 `iter fn`/`yield` 记为 `E0109`；`R01 §6.2.2` #1 禁 `iter fn` 作消费源、`§6.2.3` 禁 `yield own`；`R08 §4.5` 限 `Vec`/`[N]T` 单绑定 | **改**：按 `P-23b v1.2 §4.2` 与 `P-39 §3.2` 同步全文，移除 `R01 §6.2.1` 示例 `skip=m6`（或改为合法完整示例） |
| **0. 提案校订** | `docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md:269` | 第 269 行（交接单误记 267 行）为 `yield own (own entry.key, own entry.val)` | **改**：校订为 `yield (own entry.key, own entry.val)`（对齐 `W0203`） |
| **0. 四大真值源** | `R14`（L157-206、274）、`R15`（L58、83、132、136）、`library/builtin/{vec,scalars,slots}.jni` | `R14` `FnHeader` 含 `"iter"`、`TraitMethodDecl` 共用 `FnHeader`、`YieldStmt` 标 deferred；`R15` 缺 `E0120`/`E0229`/`E0354`、`E0349` 仅提借用；三内建蓝图缺 `into_iterate` | **改**：收窄 `R14` + `grammar-sync`；登记三新码与改写 `E0349` + `diag-sync`；三内建蓝图增 `pub iter fn into_iterate(own self) -> T` + `builtin-sync` |
| **1. 前端/文法/门禁** | `grammar/ebnf_sync.ts:151,170`、`grammar/production_probes.ts:43,133`、`syntax/async_syntax/index.ts:11-62`、`syntax/core_decl/index.ts:352-363,523-534`、`frontend/rd_parser.ts:1400-1531`、`frontend/blueprint_signature.ts:442` | `WHOLE_DEFERRED_PRODUCTIONS` 含 `YieldStmt`；`async_syntax` 拦截所有 `YieldStmt` 与 `FnDecl.isIter`；`core_decl` 未拦 `trait`/`impl Trait` 中的 `iter fn`；`rd_parser` 未拦 `iter fn` 带 `! E`；`blueprint_signature.ts` 核对 `isConst` 但未核对 `isIter` | **改**：解除 `.jn` `iter fn`/`yield` `E0109`，新增 `P23b-Q6` 模态门禁（`mut self` 及非接收者 `mut`/`own` 形参报 `E0109`）；`parseMemberFn(inTrait)` / `parseImplDecl(forType !== null)` / `parseFnDecl(isIter && ret.error !== null)` 均 `noteParseError` 确定性报 `E0105`；`blueprint_signature.ts` 补 `bf.isIter !== mf.isIter` 报 `E0114` |
| **2. Core AST / Resolver** | `core/ast.ts:107,818-863,1017-1033`、`resolve/resolver.ts:900-917`、`sema/type_subst.ts:1691,1726`、`sema/spin_prune.ts:1336,1402` | `ForStmt.iterFn` 仅有 `{ binary: boolean }`，且已在 `NON_CHILD_KEYS`（L107）；`resolver.ts` `walkStmt` 对 `YieldStmt` 走 `default` 通用反射或补显式 `case "YieldStmt"` | **改**：扩展 `ForStmt.iterFn` 为可序列化单源身份结构（不存 AST 对象引用，兼容 `solver_diff.ts:187` 与 `ty_coverage.ts:65`）；`resolver.ts` 显式补 `case "YieldStmt": walkExpr(stack, s.value); return;` |
| **3. 中立纯语义层** | `sema/check.ts:208-226,295-310`、`sema/const_eval.ts:2394`、`sema/builtins.ts`、`sema/builtin_index.ts`、`sema/builtin_sync.ts` | `check.ts` 已对 `dep.implFile` 跑拓扑序 `checkOwnership` 汇入 `externalImpls` 并向 `checkDeclRulesWithIndex` 传入 `constFnImplFiles` | **改**：复用/扩展 `depImplFiles` 参数把依赖 `.jn` 传给 `decl_check` 构建跨模块 $G_{\text{iter}}$；`const_eval.ts` 遇用户 `iter fn` 显式拒绝（`const fn` 已在 `ctfe.ts:463,583` 拒绝 `iter`/`yield`） |
| **4. 静态验证 (`decl_check`)** | `verify/decl_check/codes.ts:133,170`、`call_sig.ts:1240-1344`、`check.ts:1721-1766,3140-3385`、`decl_rules.ts:447`、`decl_index.ts`、`member_access.ts:45,351`、`synth.ts:1159`、`ctfe.ts:463,583` | `iterCallInfo` 仅查 `BUILTIN_METHODS` 且限 `FieldExpr` 无实参；`ForStmt` 消费遍历硬编码 `Vec`/`[N]T` 且拒全部 `iter fn` 调用；无 `YieldStmt` 类型检查、无 `E0120`/`E0229`/`E0354` 检查、无 `iter fn` 带值 `return expr` 报 `E0345` | **改**：见 §2.2 完整设计；所有判定归口单一入口 `iterCallInfo` + `checkIterFnDecl` + `checkIterCallGraph`（零平行表） |
| **4. 借用与所有权 (`borrow_cfg`/`ownership`)** | `verify/borrow_cfg/ir.ts`、`build.ts:1188-1315`、`verify/ownership/{context,origin,freeze,move,call,bind,flow}.ts` | `build.ts:1188` 将 `YieldStmt` 退化为 `ExprStmt`；`ForStmt` `host` 仅支持无参方法剥壳；`origin.ts` `hostLockTokens` 未锁 `iter fn` 借用实参且无 `gc` 整对象锁；无 `YieldOrigin` / `iter_local` 令牌；`move.ts` 已预留 `P39-2 yield own` Seam | **改**：见 §2.3 完整设计（`BcStmt` 增 `yield` 节点、`BcFn` 增 `isIter`/`isConsumingIter`/`isBinaryBorrowIter`、`BcExpr` `loop` 携带 `iterArgs` + `iterFlowKey` + `isUserIter`） |
| **4. 效果 / 边界 / 覆盖 / FFI** | `verify/effect_inferencer.ts:1279-1286`、`verify/bounds_prover.ts:346,769,834`、`verify/ffi/unsafe_boundary.ts:581,599`、`verify/spec_purity.ts:80,97,431,613`、`verify/ty_coverage.ts:65` | `effect_inferencer.ts` `ForStmt` 未记录隐式 `iterate`/`into_iterate` 边；`spec_purity.ts` 契约表达式内写 `yield` 须报 `E0120`；`ty_coverage.ts` 已豁免 `ForStmt.iterFn` 的 `iter` 节点 | **改**：`effect_inferencer.ts` 为隐式 `for` 协议调用挂接 `iterate`/`into_iterate` 调用边（含 `DropEff` 自动汇入）；确认 `unsafe_boundary.ts`/`bounds_prover.ts`/`spec_purity.ts` 无遗漏 |
| **5. 共用降级层 (`backend/lower/`)** | **新增** `backend/lower/iter_inline.ts`；改动 `index.ts`、`mono.ts:2201-2213`、`cleanup.ts:511-536,629-632`、`gc_guards.ts:1864-1930`、`gc_roots.ts:575-579,1375-1447` | `cleanup.ts:629` 对 `YieldStmt` 抛 `CLEANUP_UNSUPPORTED_STMT`；`gc_guards.ts:1890` 仅对 `isPossiblyUnique` 元素登记 `for_unique_iter`；`mono.ts` 未扫描 `ForStmt` 引用的 `iter fn` 与跨模块可达私有符号 | **改**：新增零循环、零状态、合规 `E43` 的 `iter_inline.ts`；扩展 `mono.ts`（`iter fn` 扫描 + `iterPromotedPrivateFns` 收集）、`gc_guards.ts`（用户借用 `iter fn` `gc` 路径整段 `KB` 读守卫）、`gc_roots.ts`、`cleanup.ts` |
| **6. 参考 JS 后端与 `jrt`** | `backend/js/gen.ts:2564-2580,3694-4088`、`backend/js/arena_elide.ts:842,878`、`compiler/runtime/jrt.ts:7630-7646` | `gen.ts` `forStmt`/`forOwn` 仅支持内建容器；`jrt.ts` `drainAt` 仅支持 `[N]T` 和 `Vec`，缺 `InlineBuf` | **改**：`gen.ts` 接入用户 `iter fn`（单 `yield` 原位直联 + 多 `yield` 局部函数外提与控制码转译 + `gc` 路径整段 `KB` 读守卫）；`jrt.ts` `drainAt` 补 `InlineBuf` 分支 |
| **6. C99 原生后端** | `backend/c99/context.ts:822,852,1167-1188`、`emit_decl.ts:2087-2101`、`emit_modules.ts`、`emit_stmt.ts:346,1104-1456,1669-1767`、`emit_gc.ts`、`emit_pat.ts`、`emit_common.ts` | `context.ts:822,852` 与 `emit_stmt.ts:346,1133` 抛 `C99UnsupportedError`；`emitForStmt` 缺 `InlineBuf` 消费迭代与残余槽位清理；`emit_modules.ts` 缺 `<mod>.iter.internal.h` 内部展开头 | **改**：全栈实现用户 `iter fn` 单/多 `yield` 展开、嵌套控制码转译、跨模块私有符号按需提升至 `__jn_int_<pkg>_<mod>_<sym>` + `<mod>.iter.internal.h`、`InlineBuf`/`Vec`/`[N]T` 消费遍历 `__fr` 清理槽 |
| **— 严禁触碰（红线）** | `compiler/src/fv/vir_lower.ts`（命中 `ForStmt`/`YieldStmt`/`isIter`） | 归属并行批 `B-20261214-fvm-3a` | **不改**（物理边界红线） |

### 1.3 同类 AST 节点构造与浅拷贝点全集矩阵（SOP §4.2 #3）

检索命令：`rg -n 'kind:\s*"(FnDecl|ForStmt|YieldStmt)"' compiler/src/ -g '!*.gen.ts'`

| 命中文件 | 命中行号 | 角色 | 处置（改 / 不改，因为…） |
| :--- | :--- | :--- | :--- |
| `compiler/src/frontend/surface_ast.ts` | 568, 600, 775 | Surface AST 类型定义 | **改**：更新 `YieldStmt` / `FnDecl.isIter` 注释（去除 deferred 标记） |
| `compiler/src/core/ast.ts` | 819, 861, 1018 | Core AST 类型定义 | **改**：扩展 `ForStmt.iterFn` 单源元数据字段（已在 `NON_CHILD_KEYS`）；更新注释 |
| `compiler/src/syntax/control_flow/index.ts` | 117 | `ForStmt` 构造点 | **不改**，因为 `ForStmt` 文法已支持 `[own] TuplePattern` 与 `[own] Expr`，且 `iterFn` 为检查器写入注解 |
| `compiler/src/syntax/async_syntax/index.ts` | 30 | `YieldStmt` 构造点 | **改**（同文件改 `gate` 与 `tier`），`YieldStmt` 节点构造字段 `{ kind, value, span }` 本身无需新增字段 |
| `compiler/src/frontend/rd_parser.ts` | 1514 | `FnDecl` 构造点 | **改**：在 `parseFnDecl` 增加 `isIter && ret.error !== null` 报 `E0105`；`FnDecl` 字段集合不变 |
| `compiler/src/frontend/ast_printer.ts` | 623 | AST 往返打印 | **不改**，`printFnDecl` 已完整输出 `iter fn`、`YieldStmt`（:526）已输出 `yield <expr>` |
| `compiler/src/sema/predicates.ts` | 86 | 结构化方法表接口类型 | **不改**，仅类型约束读取 `params` |
| `compiler/src/verify/decl_check/check.ts` | 2654 | `ForStmt` 收窄消费 | **改**：全面扩展 `ForStmt` 消费/借用用户 `iter fn` 检查并写单一 `ForStmt.iterFn` 注解 |
| `compiler/src/verify/borrow_cfg/build.ts` | 1790 | 蓝图测试块合成 `FnDecl` 壳 | **不改**，测试块恒非 `iter fn`（`isIter: false`），同文件在 `buildFn`/`desugarStmt` 适配真实 `iter fn`/`YieldStmt`/`ForStmt` |
| `compiler/src/backend/js/gen.ts` | 2938, 3694, 4028 | 测试块合成 `FnDecl` 与 `ForStmt` 生成 | **改**：`forStmt`/`forOwn` 接入用户 `iter fn` 展开与 `InlineBuf` 消费；`:2938` 合成测试块维持 `isIter: false` |
| `compiler/src/backend/c99/context.ts` | 1009 | 蓝图测试种子合成 `FnDecl` | **改**（同文件移除 `:822, :852` `C99UnsupportedError` 门禁与新增内部头缓冲），`:1009` 合成种子维持 `isIter: false` |

**确认无平行状态表**：
- 全链路 `for` 迭代目标身份由 `decl_check` 一次性写入 `ForStmt.iterFn`（可序列化纯元数据，含 `declKey`/`ownerKey`/`methodName`/`implId`/`consuming`/`binary`/`implicit`），`borrow_cfg`、`effect_inferencer`、`backend/lower`、`backend/js`、`backend/c99` 全部单一消费，不新建任何第二套按裸名查找的 `iter` 旁注表。
- `YieldOrigin(iter_fn)` 直接复用现行 `FlowImpl.ret`（新增规范化令牌 `"iter_local"` 代表 `LocalFrame(iter_fn)`），复用既有跨模块 `externalImpls` 通道，不另建平行视图摘要表。

---

## 2. 结构设计卡

### 2.1 改什么 vs 不改什么

#### 改什么
1. **规范正文与四大真值源**：
   - 同步 `R01 §6.2`（含 `MAX_ITER_INLINE_DEPTH = 16`、假设-保证双边契约、受限块禁 `yield`、多 `yield` 外提语义、改写 `§6.2.2` #1 与 `§6.2.3`）、`R08 §4.4–§4.5`、`R09 §4`、`R13 §8.5`；校订 `P-39` L269 为 `yield (own entry.key, own entry.val)`；
   - `R14` + `grammar-sync`：新增 `IterFnDecl` / `IterReturnSpec`（不含 `! ErrorSpec`），`FnHeader` 仅保留 `[ "async" ]`（使 `TraitMethodDecl` 自动禁 `iter`），`ImplDecl` 拆为固有/trait 两备选支（仅固有 `impl` 允许 `ConstFnDecl | IterFnDecl`），撤销 `YieldStmt` 的 deferred 标注；`@spin iter fn` 在现行 `SpinDecl` 下已报 `E0105`，无需改文法；
   - `R15` + `diag-sync`：新增现行码 `E0120_YIELD_OUTSIDE_ITER_FN`、`E0229_YIELD_IN_RESTRICTED_BLOCK`、`E0354_ITER_FN_RECURSION_OR_DEPTH`，改写 `E0349_ITER_CALL_NOT_VALUE` 判定文案；
   - `library/builtin/{vec,scalars,slots}.jni` + `builtin-sync`：为 `Vec<T>`、`Array<T, const N: isize>`（`[N]T`）、`InlineBuf<T, const N: isize>` 登记 `pub iter fn into_iterate(own self) -> T`。
2. **前端解析与配对检查**：
   - `syntax/async_syntax/index.ts`：放开 `.jn` `iter fn`/`yield` 门禁，改为仅对 `iter fn` 的 `mut self` 与非接收者 `mut`/`own` 形参报 `E0109`（`P23b-Q6 = A`）；
   - `syntax/core_decl/index.ts` + `frontend/rd_parser.ts`：`trait` / `impl Trait` 内写 `iter fn`、`iter fn ... -> T ! E` 解析期确定性报 `E0105`；
   - `frontend/blueprint_signature.ts`：配对 `.jni`/`.jn` 增加 `bf.isIter !== mf.isIter` 检查报 `E0114`；`.jni` 蓝图中 `iter fn` 只能写签名不能带函数体（`E0105` / 配对校验）。
3. **静态语义检查（`decl_check` + `ownership` + `effect_inferencer`）**：
   - 自由 `iter fn`、固有 `impl`（含泛型 `impl<T>`）`iter fn` 解析与 `E0349` 非 `for` 位拦截；
   - `E0120`（普通 `fn`/嵌套闭包/契约表达式写 `yield`）、`E0229`（词法嵌套于 `mask`/`uncheck`/`rcheck` 内写 `yield`）、`E0345`（`iter fn` 带值 `return expr`；借用二元 `iter fn` 体内写非二元组 `yield` 或调用点单绑定；`for own` 目标无 `into_iterate(own self)`）、`E0354`（跨模块有向调用图 $G_{\text{iter}}$ 判环及静态嵌套深度 `> 16`）；
   - 借用二元 `-> (A, B)`（代入/别名展开前语法顶层二元组）与消费一元统一分流（`P23b-Q8 = A`，支持 `for own (k, v) in own c`、`for own pat in own c.drain(...)`）；
   - `verify/ownership/`：假设-保证双边 `yield` 契约（每条 `yield` CFG 正常恢复边 + 提前退出逆序析构边）、借用禁 `yield own`（`E0211`）、消费 `iter fn` 具名 `UniqueMove`/`SharedValue`/泛型 `T` 必写 `yield own`（漏写 `E0211`）而具名 `TrivialCopy` 与所有右值临时量直接 `yield expr`（多写外层 `own` 报 `W0203`）、`YieldOrigin` 并集与 `iter_local` 逃逸（`E0203`/`E0202`/`E0207`）、调用侧冻结全部借用实参 + `gc` 路径视图 `E0215` 与非视图同绑定整对象静态冻结 `E0202`；
   - `effect_inferencer.ts`：为隐式 `for` 协议调用补挂 `iterate`/`into_iterate` 效果边（含 `DropEff`）。
4. **共用降级层与双后端（`backend/lower/` + `backend/js/` + `jrt` + `backend/c99/`）**：
   - 新增 `backend/lower/iter_inline.ts`（基于 `SymbolId` 的卫生展开计划、单/多 `yield` 分流、无冲突控制码与嵌套转译规则）；
   - `backend/lower/gc_guards.ts`：用户借用 `iter fn` 的接收者及任意借用实参经 `gc` 路径时，无论元素是否 `TrivialCopy` 均在整段 `for` 寿命登记 `["KA", "KB_Read"]` 读守卫；
   - `backend/lower/mono.ts`：扫描 `ForStmt` 展开的用户 `iter fn` 体，静态收集跨模块 `pub iter fn` 可达的本模块私有项至 `iterPromotedPrivateFns`（含传递可达私有自由函数、私有辅助闭包体、私有 `static`）；
   - `backend/js/gen.ts` + `compiler/runtime/jrt.ts`：实现单/多 `yield` 展开、`gc` 整段 `KB` 读守卫、`InlineBuf` `drainAt`；
   - `backend/c99/`：实现单/多 `yield` 展开（多 `yield` 外提 `static` 函数 + 栈 `env*` + 嵌套控制码逐层转译）、跨模块私有项按需提升为 `__jn_int_<pkg>_<mod>_<sym>` + `<mod>.iter.internal.h`（不污染公开 `.h` 防火墙）、`InlineBuf`/`Vec`/`[N]T` `for own` 统一挂 `__fr` 自定义清理槽（覆盖 `break`/`return`/`?`/故障零双释零泄漏，含 `InlineBuf<gc U, N>` 活前缀根精确扫描）。
5. **语料、单测与回归验证**：
   - 更新 `compiler/tests/c1_gate/run_tests.ts`、`compiler/tests/lower/c99_abi_lower_tests.ts`（`YieldStmt` 不再抛 `CLEANUP_UNSUPPORTED_STMT`）、`compiler/tests/spec_corpus/E0345/E0345-N452.jn`（改测无 `into_iterate` 用户结构体）；
   - 新增 `P1`～`P4`、`N1`～`N7`、`E0120`/`E0229`/`E0354`/`E0349`/`E0105`/`E0109` 全量 `spec_corpus` 正反例（一分支一文件）、`E50` 双后端黄金差分（含跨模块私有自由函数、嵌套多 `yield` 带标签跳出、`InlineBuf` `for own` 中途退出、ASan/UBSan/LSan 零报警）与 `E46` 多 `yield`/`into_iterate` 故障注入用例；
   - 在本批次 `docs/orchestrator/batches/B-20261214-p23b-p39-2/fuzz_seeds.json` 号段 `[372486000, 372487000)` 顺序取未用种子（首号 `372486000`，去重核对全局 `docs/tests/fuzz_seeds.json`）运行 3000 轮 fuzz（常规 + `--gc-fault`）。

#### 不改什么
- **绝不触碰** `compiler/src/fv/**` 与 `compiler/tests/fv/**`（并行批 `B-20261214-fvm-3a` 物理红线）；
- **绝不触碰** `library/std/**`（标准库 S2a/S2b 独立批次落地）；
- **绝不触碰** `docs/design/archive/**`（只读铁律）；
- **绝不触碰** `formal/**`（已核实 `E42` 零受影响，见 §2.5）；
- **绝不触碰** 全局 `docs/tests/fuzz_seeds.json`；
- **绝不放开** `iter fn (mut self, ...)`、非接收者 `mut`/`own` 形参、`trait` / `impl Trait` `iter fn`、`iter fn ... -> T ! E`、`<iter-call> |> ...` 惰性管道（全部按 `P23b-Q4`/`Q6` 保留 `E0109`/`E0105`）；
- **不新增**未授权的 `.jnast` 离线二进制序列化器（现行多模块包直接经 `prepareCheckedCoreProgram` 携带已验证 Core AST，预留零耦合接口供后续 `.jnast` 接入）。

---

### 2.2 前端与静态检查设计细节（`decl_check` + `ownership`）

#### A. `R14` 文法收窄与 `grammar-sync`（闭环 `P-23b` 附录 E.3）
- `TopLevelDecl` 增加 `IterFnDecl`；
- `FnHeader` 移除 `"iter"`（仅留 `[ "async" ]`），从而 `TraitMethodDecl = FnHeader , [ Block ]` 在文法层天然禁止 `iter fn`；
- 新增：
  ```ebnf
  IterFnDecl      = [ AttributeList ] , [ Visibility ] , "iter" , "fn" , [ Ident ] , [ TypeParams ] ,
                    "(" , [ ParamList ] , ")" , [ "->" , IterReturnSpec ] ,
                    [ MaskClause ] , { ContractClause } , [ DecreasesClause ] , [ Block ] ;
  IterReturnSpec  = TypeExpr ;   (* iter fn 不允许携带 ! ErrorSpec；按元素报告错误请令产出类型为 T ! E *)
  ```
- `ImplDecl` 写为两备选支（不分裂产生式名，保持 `ImplDecl` 覆盖表稳定）：
  ```ebnf
  ImplDecl        = "impl" , [ TypeParams ] , TypePath , "{" ,
                    { DelegateClause | FnDecl | ConstFnDecl | IterFnDecl | AssocTypeBinding | ConstDecl } , "}"
                  | "impl" , [ TypeParams ] , TypePath , "for" , TypeExpr , "{" ,
                    { DelegateClause | FnDecl | AssocTypeBinding | ConstDecl } , "}" ;
  ```
- `YieldStmt = "yield" , Expr ;` 移除 deferred 标注（从 `ebnf_sync.ts` `WHOLE_DEFERRED_PRODUCTIONS` 移除，`FnHeader` 从 `PARTIAL_DEFERRED_PRODUCTIONS` 更新注释为仅 `"async"` deferred）；
- 解析器 `syntax/core_decl/index.ts` 与 `rd_parser.ts` 在 `inTrait`、`forType !== null` 与 `isIter && ret.error !== null` 三处均调用 `noteParseError` 确定性报 `E0105`。

#### B. `iterCallInfo` 统一扩展与 `ForStmt` 协议分流（`verify/decl_check/`）
1. **统一 `iterCallInfo(dc, e, env)`**（覆盖内建方法、用户固有 `iter fn` 方法、用户自由 `iter fn` 函数、含跨模块限定调用 `m.split_byte(s, b)` 与显式泛型调用 `f<T>(...)`）：
   - 先查内建方法表 `BUILTIN_METHODS`（保持既有逻辑，新增 `Vec`/`[N]T`/`InlineBuf` 的 `into_iterate` 标 `consuming = true`）；
   - 再查用户固有 `impl` 方法（经 `pickProvider` / `inherentProviderFor`，支持泛型 `impl<T>` + 不相交特化，仅 `m.isIter === true` 命中）；
   - 再查用户自由函数（`IdentExpr` 本地/成员导入 或 `FieldExpr` 模块限定 `modFnOf`，仅 `fn.isIter === true` 命中）；
   - 返回统一结果：`{ kind: "builtin" | "user_free" | "user_method", payloadTy, binary, consuming, hostKey?, declKey?, ownerKey?, methodName?, implId?, fnDecl?, implDecl?, typeArgs, implTypeArgs, builtinSig? }`。
   - **一元/二元判定规则（`P23b-Q8 = A`）**：
     - 若 `consuming === true`（`own self`）：`binary = false`（恒按一元载荷处理，含 `-> (K, V)`）；
     - 若 `consuming === false`（无 `self` 或只读 `self`）：检查**未做别名展开与泛型代入前的声明返回类型 AST** `decl.ret?.type` 是否为语法顶层二元组（`kind === "TypeTuple" && items.length === 2`）→ 是则 `binary = true`，否则 `binary = false`（三元组与指向二元组的类型别名均 `binary = false`）。
2. **`ForStmt` 消费与借用协议统一**：
   - **显式 `iter fn` 调用**（`!iter.grouped && iterInfo !== null`）：
     - 若 `iterInfo.consuming === true`（如 `for own x in own c.into_iterate()`、`for own (k, v) in own map.drain_entries()`）：要求 `s.itemMode === "own" && s.iterMode === "own" && s.second === null`（缺任一 `own` 或写双绑定报 `E0211`）；
     - 若 `iterInfo.consuming === false`：禁止任何 `own` 标注（违者报 `E0211`）；`iterInfo.binary` 须与 `s.second !== null` 严格匹配（不匹配报 `E0345`）；
     - 校验调用实参个数（`E0346`）、类型兼容（`E0345`）、泛型约束（`E0515`）并提交接收者与各实参的 `ty`（供 `ty_coverage` 与下游后端直接消费）。
   - **隐式协议遍历**（`iterInfo === null` 且非区间字面量）：
     - **消费式 `for own pat in own c`**：先检查 `s.itemMode === "own" && s.iterMode === "own" && s.second === null`（违者 `E0211`）；剥至多一层 `heap`（`R08 §2.5`）得到目标类型 `U`；若 `U` 为借用视图（`[]T`/`mut []T`/`str`/`literal`）报 `E0211`；否则查找 `U` 上的 `iter fn into_iterate(own self) -> Elem`（内建表覆盖 `Vec`/`[N]T`/`InlineBuf`，用户固有 `impl` 经 `inherentProviderFor` 查找且强制校验 `m.isIter && m.params.length === 1 && m.params[0].isSelf && m.params[0].mode === "own"`）；未找到则报 `E0345`（文案明确提示“未提供消费式迭代方法 `iter fn into_iterate(own self)`”）；命中后写入 `ForStmt.iterFn`（`implicit: true, consuming: true, binary: false`）！
     - **借用式 `for pat in c`**：优先内建容器/区间/字符串，否则查用户固有 `impl` 的 `iter fn iterate(self) -> Elem`（校验 `m.isIter && m.params.length === 1 && m.params[0].isSelf && m.params[0].mode === null`）；若该 `iterate` 语法返回二元组 `-> (A, B)`，同样强制双绑定 `for k, v in c`（单绑定报 `E0345`）；命中后写入 `ForStmt.iterFn`（`implicit: true, consuming: false`）！
3. **`iter fn` 函数体声明期检查（`check.ts` + `decl_rules.ts`）**：
   - `dc.state.ctx` 增加 `inIterFn: { consuming: boolean; binaryBorrow: boolean; retTy: TypeExpr | null } | null` 与 `restrictedDepth: number`（进入 `MaskStmt` / `UncheckStmt` / `RcheckStmt` 时 `+1`，退出 `finally` `-1`；进入 `ClosureExpr` 时保存并置 `inIterFn = null`、`restrictedDepth = 0`）；
   - `YieldStmt`：
     - `inIterFn === null` → 报 **`E0120_YIELD_OUTSIDE_ITER_FN`**（含普通 `fn`、嵌套闭包体；契约表达式在 `spec_purity.ts` / `check.ts` 契约入口同样 `inIterFn = null` 报 `E0120`）；
     - `restrictedDepth > 0` → 报 **`E0229_YIELD_IN_RESTRICTED_BLOCK`**；
     - `inIterFn.binaryBorrow === true`：要求 `s.value.kind === "TupleExpr" && s.value.items.length === 2`（否则报 `E0345`），分别按 `(A, B)` 检查并提交 `ty`；
     - 其他情况：`check(dc, s.value, inIterFn.retTy, env, "yield 值")`；
   - `ReturnStmt`：在 `inIterFn !== null` 且 `s.value !== null` 时报 **`E0345_TYPE_MISMATCH`**（`iter fn` 只允许无值 `return` 提前终止序列）；
   - 静态调用图 $G_{\text{iter}}$（`decl_rules.ts` 模块结算时运行，覆盖当前模块及 `depImplFiles` 全部 `iter fn`）：
     - 边 $u \to v$ 覆盖 `ForStmt` 直接调用、协议隐式 `iterate`/`into_iterate`；
     - 三色 DFS 检环（自递归与互递归）与最长简单路径深度统计：存在有向环或最大嵌套深度 `> 16`（`MAX_ITER_INLINE_DEPTH = 16`）在对应调用边/声明处报 **`E0354_ITER_FN_RECURSION_OR_DEPTH`**。

#### C. 所有权双边契约、`YieldOrigin` 与共享域 `KB` 静态边界（`verify/borrow_cfg/` + `verify/ownership/`）
1. **`BcStmt` 增 `{ kind: "yield"; value: BcExpr; binary: boolean; span: SourceSpan }`**，`BcFn` 增 `isIter`、`isConsumingIter`、`isBinaryBorrowIter`；`BcExpr("loop")` 增加 `isUserIter?: boolean`、`iterArgs?: readonly BcExpr[]`、`iterFlowKey?: string | null`、`iterConsuming?: boolean`。
2. **定义侧契约（`verify/ownership/flow.ts` + `move.ts`）**：
   - 借用 `iter fn`：`yield` 禁止操作数带 `own`（二元时两分量均禁 `own`，违者报 `E0211`）；对位置操作数仅按只读借用读取（不要求 `own`、不移交）；
   - 消费 `iter fn (own self)`（落在 `move.ts` 预留的 `P39-2` Seam）：
     - 外层有 `own`：先判 `redundantOwn`（具名具体 `TrivialCopy` / 视图 / 任意右值临时量 → 报 `W0203` 并按去 `own` 求值），否则 `ownPlace` 移交；
     - 外层无 `own`：若为具名位置（`rootPath !== null` 或 `hasSingleSliceIndexInChain`）且 `classify(ctx, ty)` 为 `"unique"` 或 `"shared"`（覆盖 `UniqueMove` / `SharedValue` / 未定泛型 `T`）→ 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**；具体 `TrivialCopy` / 视图 / 右值临时量按 `evalProducedValue` 正常放行（使 `yield (own entry.key, own entry.val)` 0 诊断零 `W0203`！）；
   - **CFG 分叉（提前退出边）**：每条 `yield` 执行完毕后，同步记一次提前退出析构边（`noteExitEdge(ctx, st.span)`，涵盖所有活跃局部及消费迭代的 `self` 残余槽位，确保 `DropEff` 完整），并恢复正常顺序边（已移出的局部保持 `Moved`，后续回边或二次使用自动由既有状态机报 `E0201`）；
   - **`YieldOrigin(iter_fn)` 汇总**：当 `iter fn` 产出视图（含二元分量含视图）时，求 `originSet(ctx, elemExpr, false)`，将其中的形参/静态令牌经 `recordFlowImplEdge(ctx, "ret", t)` 写入 `curImpl.ret`，将其中的 `iter fn` 局部令牌（`local:...` / `temp` / `arena_local:...` / `arena_tok:...`）归一为 **`"iter_local"`** 写入 `curImpl.ret`（**不在定义处误拒**，允许调用方在 `for` 体内只读使用！）。
3. **调用侧契约（`verify/ownership/bind.ts` + `origin.ts` + `flow.ts`）**：
   - **借用 `for` 冻结**：对用户借用 `iter fn`，`hostLockTokens` 锁定接收者及全部只读借用实参；若任一接收者或借用实参经 `gc` 共享边到达（`gcCrossesEdge`），额外把该 `gc` 根绑定的**整对象令牌**（空字段路径 `[]`）加入 `lockSrc`，使 `for x in g.ring { g.total += x }`（`N7`）在编译期即静态报 `E0202`（同时不改变内建 `R13 §8.3` 容器遍历行为！）；
   - **`YieldOrigin` 映射与 `E0215` 分工**：按 `iterFlowKey` 查 `FlowImpl`（跨模块来自 `externalImpls`，无体回退 `FlowContract`），将 `YieldOrigin` 逐令牌映射至 `for` 循环绑定：
     - `in:p` → `Origin(arg_p)`；
     - `place:p` → `PlaceRoot(arg_p)`，若 `arg_p` 穿过 `gc` 边直接静态报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**（`P-23b §3.2.2 #1`、`R13 §8.1`）；
     - `"iter_local"` → 映射为本 `for` 体内局部令牌 `local:__iter_frame@<loopBodySeq>`，从而在 `for` 体内读取合法，存外层变量/结构体报 **`E0203`**、块尾流出报 **`E0202`**、`return` 逃逸报 **`E0207`**（100% 复用 `R09 §3.1–§3.3` 无特判）。

---

### 2.3 多 `yield` 外提局部函数与嵌套控制码转译设计（回应交接单 §3 #2）

#### A. 共用中立降级模块 `backend/lower/iter_inline.ts`
- **依赖边界（严守 `E43` 与 `Ref-3` 0 值循环）**：仅导入 `core/ast.ts`、`frontend/span.ts`、`sema/{type_names,type_subst,builtins.gen}.ts`、`backend/lower/errors.ts`；零 `verify/`、零 `backend/js/`、零 `backend/c99/`、零模块级可变状态（`E37` 安全）。
- **核心数据结构与纯函数**：
  - `MAX_ITER_INLINE_DEPTH = 16`；
  - 控制码常量与编码函数：
    ```ts
    export const YIELD_CTRL_NEXT = 0;
    export const YIELD_CTRL_BREAK = 1;
    export const YIELD_CTRL_RETURN = 2;
    export const yieldCtrlOuterBreak = (k: number): number => 3 + 2 * k; // k >= 0
    export const yieldCtrlOuterCont  = (k: number): number => 4 + 2 * k; // k >= 0
    ```
  - `planIterExpansion(forStmt, targetFn, siteId, depth)`：
    - 深度超 `MAX_ITER_INLINE_DEPTH` 抛 `LowerUnsupportedError("ITER_DEPTH_EXCEEDED")`（失败关闭）；
    - 静态计数 `targetFn.body` 中 `YieldStmt` 个数 $m$（不进入嵌套 `ClosureExpr`），分派 `"empty"`（$m = 0$）、`"inline_single"`（$m = 1$）、`"hoist_multi"`（$m \ge 2$）；
    - 构造基于唯一 `SymbolId` 的卫生重命名表（`iter fn` 形参、`self` → `__it<id>_self`、局部变量、局部标签 → `__it<id>_lbl_<name>`），零源码标识符拼接、零变量捕获；
    - 对 `"hoist_multi"` 扫描 `forStmt.body` 提取被自由引用的外层局部集 `capturedVars`、`needsRetSlot`（含 `return`/`raise`/`?`）、外层标签跳转距离集合 `outerTargets`（$k \ge 0$）。

#### B. C99 单 `yield`（$m = 1$）与多 `yield`（$m \ge 2$）布局和清理链
1. **单 `yield`（$m = 1$）**：
   - 在调用方函数体内原位展开 `iter fn` 块（外层先建 `Scope_iter_root`：求值接收者/实参、登记 `gc` 路径 `KB` 读守卫、`own self` 消费入 `__it<id>_self` 帧槽）；
   - 切换 `ctx.activeFn` 的 `iterInlineStack`（携带 `defModKey`、`typeEnv`、`selfType`、`hygienicRenames`、`iterReturnLabel = __iter_brk_<id>`）；
   - 抵达唯一 `YieldStmt` 时，临时压回调用方词法环境，开 `Scope_yield_bind` 绑定循环变量并直接内联 `forStmt.body`，`continue` 跳 `__yield_cont_<id>` 仅拆 `Scope_body → Scope_yield_bind` 后继续执行 `iter fn` 后续语句；`break` / `break :outer` / `return` / `raise` / `?` 复用 `emitScopeExitDrops` 按精确深度 LIFO 拆至目标边界（含 `__it<id>_self` 与 `gc` `KB` 守卫）；`iter fn` 体内 `return` 拆至 `iterRootDepth` 后跳 `__iter_brk_<id>`。
2. **多 `yield`（$m \ge 2$）`env` 结构体布局与 `ret_slot` 共享**：
   ```c
   typedef struct __jn_yenv_<id>_t {
     /* 1. 调用方被 body 引用的局部指针（凡位于调用方 __fr 清理帧内的拥有型局部同步传 alive 指针，
           保证外提体内 own / drop / 覆写精确同步调用方 __fr.<field>_alive，零双释！） */
     <C_Type_i>* v_<name_i>;
     bool*       v_<name_i>_alive;      /* 非清理帧局部省略 */
     /* 2. 顶层函数共享返回槽指针（仅 body 或其嵌套外提体含 return/raise/? 且外层非 void 时生成；
           嵌套外提体直接透传外层 __yenv->ret_slot，零拷贝、单份落点） */
     <TopRetC>*  ret_slot;
     /* 3. MODE == 3 影子帧写穿指针（当 body 改写/移走调用方直接 gc 局部时透传 &__fr.__gc_sf） */
     jn_gc_shadow_frame_t* caller_gc_sf;
   } __jn_yenv_<id>_t;

   static int32_t __jn_ybody_<id>(__jn_yenv_<id>_t* __yenv, <YieldItemParams...>);
   ```
   - **异常拆除链衔接（`frameCleanupFn`）**：
     - 外提 `static` 局部函数 `__jn_ybody_<id>` 拥有**独立的 `ActiveFnState`、`__fr`、`frameCleanupFn`、`__jn_cleanup_push/pop` 与（MODE==3）独立 `__gc_sf`**；
     - 调用方中展开的 `iter fn` 全部局部槽、消费态 `__it<id>_self` 与 `gc` `KB` 读守卫全部登记在**调用方的 `__fr` 与 `frameCleanupFn`** 中；
     - 当 `body` 内触发可恢复故障时，`__jn_cleanup_unwind` 先执行 `__jn_ybody_<id>` 的 `frameCleanupFn`（逆序析构 `Scope_body → Scope_yield_bind`），再沿 C 栈帧回退执行调用方的 `frameCleanupFn`（按精确 `alive` 标志逆序析构当前活跃的 `Scope_iter_inner → ... → Scope_iter_root`、释放 `KB` 守卫、析构 `__it<id>_self` 剩余槽位）。全程零跨块 `goto` 回跳，100% 符合 ISO C11 §6.2.4p6 与 §6.8.6.1。
   - **每个 `yield` 站点发射代码**：
     ```c
     int32_t __yc = __jn_ybody_<id>(&__yenv_<id>, <yield_args>);
     if (__yc != 0) {
       __yctrl_<id> = __yc;
       /* 按本 yield 站点精确当前词法深度 LIFO 析构 iter fn 活跃局部（不触及未进入分支局部） */
       emitScopeExitDrops(ctx, iterRootDepth);
       goto __yexit_<id>; /* 严格向前跳出嵌套块 */
     }
     ```
   - **嵌套多 `yield` 逐层转译伪代码（`__yexit_<id>:` 出口分派，`P-23b §3.3` R-2）**：
     ```c
     __yexit_<id>: ;
     emitTempDropsSince(ctx, iterMark); /* 释放 iterRoot 级临时、__it<id>_self 与 gc KB 守卫 */
     if (当前函数本身是外层外提函数 __jn_ybody_outer) {
       if (__yctrl == 2) {           /* CTRL_RETURN：值已写入共享顶层 ret_slot */
         emitScopeExitDrops(ctx, 0); /*__JN_CLEANUP_POP__*/ return 2;
       } else if (__yctrl == 3) {    /* CTRL_OUTER_BREAK(0) 命中紧邻外层 for → 转译为 CTRL_BREAK */
         emitScopeExitDrops(ctx, 0); /*__JN_CLEANUP_POP__*/ return 1;
       } else if (__yctrl == 4) {    /* CTRL_OUTER_CONT(0) 命中紧邻外层 for → 转译为 CTRL_NEXT */
         emitScopeExitDrops(ctx, 0); /*__JN_CLEANUP_POP__*/ return 0;
       } else if (__yctrl >= 5) {    /* k >= 1：外层深度减 1（3+2k -> 3+2(k-1), 4+2k -> 4+2(k-1)） */
         int32_t __fwd = __yctrl - 2;
         emitScopeExitDrops(ctx, 0); /*__JN_CLEANUP_POP__*/ return __fwd;
       }
     } else { /* 顶层普通函数 */
       if (__yctrl == 2) {
         /* 校验 ensures、拆调用方帧并 return __ret_slot */
       } else if (__yctrl >= 3) {
         switch (__yctrl) {
           case 3 + 2*k: emitScopeExitDrops(ctx, outerLoop[k].scopeDepth); goto outerLoop[k].breakLabel;
           case 4 + 2*k: emitScopeExitDrops(ctx, outerLoop[k].scopeDepth); goto outerLoop[k].continueLabel;
         }
       }
     }
     ```
   - **JS/`jrt` 同构实现**：`m = 1` 原位展开；`m >= 2` 发射词法嵌套函数 `const $yb = (...) => { rt.enter(); ... }`，复用完全一致的控制码 `0 / 1 / 2 / 3+2k / 4+2k` 与嵌套 `- 2` 转译规则，外层共享 `$retSlot` 词法变量。
   - **为何严守 `Ref-3` 0 值循环与 `E43`**：
     - `backend/lower/iter_inline.ts` 位于 `lower/` 叶层，只向下依赖 `core/`、`sema/` 白名单与 `lower/errors.ts`；
     - `backend/c99/` 全部展开逻辑留在 L11 `emit_stmt.ts`，向下复用 L10 `emit_expr.ts` / L5 `emit_common.ts` / L4 `emit_pat.ts` / L3 `emit_gc.ts` / L1 `context.ts`，不增任何回边或新层级，保持 0 值循环、0 类型循环。

---

### 2.4 跨模块 C99 私有符号按需提升与 Core IR 载体设计（回应交接单 §3 #3）

1. **已验证 Core IR 跨模块传递（实测核实 `check_file.ts:714-725`）**：
   - `prepareCheckedCoreProgram` 遍历 `reachableModules(pkg)`，已对每个依赖模块运行 `runFrontendCore(m.implPath ?? m.path, ...)` 并将全部 `.jn`（含 `pub iter fn` 函数体）与 `.jni` 的 Core AST 一并装入 `prepared.coreFiles`，透传给 `C99CodegenInput.files`（`jenny_cli.ts:1084`）与 JS `generateJs`（`backend/js/run.ts`）；
   - `sema/check.ts:208-225` 已按拓扑序对所有 `dep.implFile` 执行 `decl_check` + `checkOwnership`，并把依赖模块 `pub iter fn` 的 `FlowImpl`（`YieldOrigin`）汇入 `externalImpls`。因此**无需改动 `check_file.ts` 敏感入口**，多文件包 `pub iter fn` 的 Core IR、类型标注与 `YieldOrigin` 已完整就绪；未来跨包离线分发接入 `.jnast` 时直接提供等价 `CoreModuleFile` 即可无缝承接。
2. **C99 多 TU 私有符号按需提升与 `<mod>.iter.internal.h` 链接闭环（`P23b-Q3 = A`）**：
   - **静态可达性收集（`backend/lower/mono.ts`）**：
     - 当 `scanStmt` 遇到调用其他模块（`defModKey !== callerModKey`）`pub iter fn` 的 `ForStmt` 时，以 `defModKey` 上下文扫描该 `iter fn` 体，记录该 `defModKey` 内被其**直接或间接引用**的全部本模块私有项：
       1. 私有自由函数（`ownerTypeKey === null && !isExternalFn`）；
       2. 私有自由/辅助 `static` 绑定（若有）；
       3. 模块私有闭包体（由展开点发射在调用方 TU 的闭包天然可见；若私有辅助函数内部含闭包仍留在定义模块 TU 内，保持 `static`）。
     - 在 `MonoProgram` 新增：
       - `iterPromotedPrivateFns: ReadonlyMap<string, string>`（`instKey → __jn_int_<pkg>_<mod>_<sym>`，由 `mangle` + 模块 slug 保证全局唯一、零碰撞）；
       - `iterCrossModDeps: ReadonlyMap<string, ReadonlySet<string>>`（`callerModKey → Set<defModKey>`，精准决定哪些 `.c` TU 需要 `#include "<def_slug>.iter.internal.h"`）。
   - **分流发射与头文件防火墙隔离（`backend/c99/context.ts`、`emit_decl.ts`、`emit_modules.ts`）**：
     - `UnitCodeBuffer` 新增独立字段 `internalIterFwdDecls: string[]`；
     - `emitMonoFnFwdDecls` 与 `emitMonoFnDef`：跳过 `fn.decl.isIter === true`（`iter fn` 永不发为独立 C 函数）；若 `!ctx.isExternalFn(fn)` 且命中 `mono.iterPromotedPrivateFns`，则以提升名 `__jn_int_<pkg>_<mod>_<sym>` 发射**非 `static`** 定义到 `<def_slug>.c`，并将其 `extern` 原型仅写入 `ubuf.internalIterFwdDecls`（**严禁**写入 `ubuf.publicFwdDecls` / `<def_slug>.h` / `.jni`）；
     - `assembleMultiModuleOutputs`（`emit_modules.ts`）：对 `internalIterFwdDecls.length > 0` 的定义模块，额外产出 `headers` 条目 **`${info.slug}.iter.internal.h`**（`driver.ts:312-314` 已遍历 `codegen.headers` 全部落盘，无需改 `driver.ts` 链接流程）；在 `info.sourceName`（定义 TU）、依赖它的调用方 `<caller_slug>.c` 以及 `jn_entry.c` 中 `#include "${def.slug}.iter.internal.h"`，公开防火墙头 `<def_slug>.h` 保持 100% 洁净；
     - 单文件聚合视图 `cSource` 在第 3 节前向声明区一并拼接 `internalIterFwdDecls`。

---

### 2.5 `gc` 路径 `KB` 读守卫、`InlineBuf` 消费迭代与 `E42` 核查（回应交接单 §3 #4）

1. **`gc` 路径 `KB` 读守卫复用方案**：
   - **共用分析（`backend/lower/gc_guards.ts:1864-1910`）**：对借用用户 `iter fn`（`s.iterFn?.kind === "user_free" || s.iterFn?.kind === "user_method"` 且 `!s.iterFn.consuming`），对接收者及每个只读借用实参逐一调用现行 `peelGcForIter(ctx, argExpr)`；只要任一路径穿过非可空强 `gc` 边，即**无条件**（无论产出元素是否为 `TrivialCopy`）登记 `for_unique_iter`（或扩展标注 `wholeLoopKbRead: true`）守卫点位，能力集 `["KA", "KB_Read"]`；
   - **JS/`jrt` 复用**：在用户 `iter fn` 展开的外层 `Scope_iter_root`（`rt.enter()`）入口对每个命中 `gc` 对象发射 `rt.decl("<gc iter guard>", rt.gcEnterGuard(gcObj, "Read", st), true, st)`，退出该层 `rt.exit(st)` 自动逆序释放（覆盖正常结束、`break`/`continue :outer`/`return`/`?`/故障）；
   - **C99 复用**：在用户 `iter fn` 展开的 `Scope_iter_root` 入口复用现行 `emitGcGuardEnterSlot(ctx, rp, "JN_GC_GUARD_READ", site, true, s)`，自动登记进调用方 `__fr` 清理帧，于正常退出、早退及可恢复故障 `frameCleanupFn` 按 LIFO 精确释放。
2. **`InlineBuf<T, const N>` `into_iterate(own self)` 残余槽位精确析构与 GC 活前缀根**：
   - **`jrt.ts`**：`drainAt`（`:7630`）新增 `d0.k === "inlinebuf"` 分支，检查 `ib.buf.res.live` 与 `c.state === "alive"` 后置 `c.state = "moved"; c.gen++` 并返回 `c.value`；已核实 `jrt.ts:2645-2653`（GC 追踪）与 `jrt.ts:6403-6416`（`InlineBuf` 析构）均跳过 `c.state !== "alive"` 的槽位，中途退出天然零双释、零漏根；
   - **C99（`backend/c99/emit_stmt.ts`）**：`for own x in own b`（`InlineBuf<T, N>` 与 `heap InlineBuf<T, N>`，以及同步加固 `Vec<T>`/`[N]T`）在 `__fr` 分配自定义消费残骸清理槽（记录 `{ data_ptr, cur_idx, len, heap_shell_ptr }` + 专用 `cleanupFn`），每轮移出第 `idx` 槽时先推进 `cur_idx = idx + 1`（对含强 `gc` 元素的 `InlineBuf<gc U, N>` 在 `MODE == 3` 下挂游标感知复合根，只扫描 `[cur_idx, len)` 活前缀，绝不碰已产出 `[0, cur_idx)` 与未初始化 `[len, N)`）；无论正常结束、`break`/`break :outer`/`return`/`?` 还是可恢复故障，`emitScopeExitDrops` / `frameCleanupFn` 均逆序仅析构 `[cur_idx, len)` 剩余活槽位一次（含释放 `heap` 外壳）。
3. **`E42` 形式化预言机核查结论**：
   - 核查 `tools/preflight.ts:522-580` 与 `compiler/tools/formal_diff.ts:46-626`：
     - `tools/formal_check.ts` 仅在修改 `formal/` 下触发路径时运行；修改 `library/builtin/{vec,scalars,slots}.jni` **不触发** `formal_check.ts`；
     - `E42`（`formal_diff.ts --no-formal-lags`）比对 `formal/vectors/f1_predicates.json` 的类型谓词与良构矩阵；向 `Vec<T>`、`[N]T`、`InlineBuf<T, const N>` 追加方法声明 `pub iter fn into_iterate(own self) -> T` **不改变任何类型的存储/所有权/视图/GC/FFI 谓词**，故 `E42` 保持全绿且 `formal_lags = 0`，无需修改 `formal/`。

---

### 2.6 失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 阶段 | 防线条件 | 失败关闭动作（绝不静默滑过） |
| :--- | :--- | :--- | :--- |
| **FC-1** | `TraitDecl` / `ImplDecl(forType !== null)` 解析（`syntax/core_decl`） | `trait` 或 `impl Trait` 内出现 `iter fn` | 解析期 `noteParseError` 报 **`E0105`** |
| **FC-2** | `FnDecl(isIter)` 返回规格解析（`rd_parser.ts`） | `iter fn ... -> T ! E` 出现 `! ErrorSpec` | 解析期 `noteParseError` 报 **`E0105`** |
| **FC-3** | `FnDecl(isIter)` 特性门禁（`syntax/async_syntax`） | 出现 `mut self` 或任意非接收者 `mut`/`own` 形参 | 门禁报 **`E0109`**（`P23b-Q6 = A`） |
| **FC-4** | 配对 `.jni`/`.jn`（`frontend/blueprint_signature.ts` + `rd_parser.ts`） | 两侧 `isIter` 不一致；或 `.jni` 中 `iter fn` 带函数体 | 报 **`E0114`** / **`E0105`** |
| **FC-5** | 所有表达式位消费 `iter fn` 调用（`ValStmt`/`VarStmt`/`AssignStmt`/`ReturnStmt`/`RaiseStmt`/`YieldStmt`/`CallExpr` 实参及链式宿主/`IfExpr`/`MatchExpr`/`CatchExpr`/`BinaryExpr`/`UnaryExpr`/`ConstructExpr`/`ArrayLitExpr`/`TupleExpr`/`ExprStmt`/括号包裹 `for x in (c.it())`） | `iter fn` 调用出现在直接 `for ... in <iter-call>` / `for own ... in own <iter-call>` 与未加括号 `\|>` 左端之外的任意位置 | 统一由 `check.ts` 报 **`E0349`**；未加括号 `\|>` 左端报 **`E0109`**（`P23b-Q4 = A`）；不级联 `E0348`/`E0345`/`E0339` |
| **FC-6** | `YieldStmt` 语境消费（`fn` / 嵌套 `ClosureExpr` / 契约 `requires`/`ensures`/`invariant`/`decreases`） | `inIterFn === null` 时出现 `yield` | 报 **`E0120_YIELD_OUTSIDE_ITER_FN`** |
| **FC-7** | `YieldStmt` 受限块消费（`MaskStmt` / `UncheckStmt` / `RcheckStmt` 直接或经 `if`/`match`/`while`/`for` 间接嵌套） | `restrictedDepth > 0` 时出现 `yield` | 报 **`E0229_YIELD_IN_RESTRICTED_BLOCK`** |
| **FC-8** | `ReturnStmt` 在 `iter fn` 体内 | `inIterFn !== null && s.value !== null` | 报 **`E0345_TYPE_MISMATCH`** |
| **FC-9** | `ForStmt` 消费/借用与绑定模式全组合（单绑定/双绑定/元组模式 `PatternTuple` × `own` 四组合 × 借用一元/借用二元/消费 `iter fn`/容器隐式协议） | 借用 `iter fn` 带 `own`、消费 `iter fn` 缺任一 `own` 或写双绑定、借用二元单绑定、一元双绑定、消费源无 `into_iterate(own self)`、借用视图作消费源、消费模式可反驳 | 分别报 **`E0211`** / **`E0345`** / **`E0320`**，绝不按方法名启发式放行 |
| **FC-10** | 跨模块 `iter fn` 调用图 $G_{\text{iter}}$（`decl_rules.ts`） | 存在自递归/互递归环，或非递归静态嵌套展开深度 `> 16` | 报 **`E0354_ITER_FN_RECURSION_OR_DEPTH`** |
| **FC-11** | `YieldStmt` 所有权消费（`verify/ownership/move.ts`） | 借用 `iter fn` 写 `yield own`（含二元任一分量）；消费 `iter fn` 对具名 `UniqueMove`/`SharedValue`/泛型 `T` 漏写 `own`；对具名 `TrivialCopy`/视图/任意右值临时量多写外层 `own` | 分别报 **`E0211`** / **`E0211`** / **`W0203`** |
| **FC-12** | `YieldOrigin` 视图逃逸与 `gc` 视图拦截（`verify/ownership/origin.ts` + `bind.ts`） | 经 `gc` 路径调用 `YieldOrigin` 含 `In(p)`/`Place(p)` 的视图 `iter fn`；`iter_local` 局部视图逃出 `for` 块（存外层/结构、块尾流出、`return`） | 分别报 **`E0215`** / **`E0203`** / **`E0202`** / **`E0207`** |
| **FC-13** | 经 `gc` 路径借用用户 `iter fn` 冻结与运行期 `KB`（`verify/ownership` + `lower/gc_guards.ts` + `gen.ts` + `c99/emit_stmt.ts`） | 同绑定写 `g.other_field`；别名写 `g2.ring` 或 `g2.other_field` | 同绑定静态报 **`E0202`**/`E0106`；别名在 `jrt` 与 C99 运行期由 `KB` 报 **`RUNTIME_BORROW_VIOLATION`** |
| **FC-14** | `effect_inferencer.ts` `ForStmt` 消费 | 隐式 `for x in c` / `for own x in own c` 调用含外部效果或 `DropEff` 的用户 `iter fn` | 必须写入调用图边并参与 `E0204` 边界授予校验，缺目标时按既有 `skip`/`reported` 口径不静默漏报 |
| **FC-15** | `backend/lower/iter_inline.ts` 展开与降级守卫 | 未解析到 `iter fn` 声明、展开深度超 `16`、未识别语句/表达式种类或嵌套控制码越界 | 显式抛 `LowerUnsupportedError` / `C99CodegenError` 失败关闭，绝不生成残缺 C/JS 代码或 C11 跨块 `goto` 回跳 |
| **FC-16** | C99 多 `yield` 帧清理与控制码转译（`c99/emit_stmt.ts`） | 外提 `body` 内修改/移交调用方 `__fr` 局部、嵌套多 `yield` 带标签 `break :outer`/`continue :outer`、中途可恢复故障 | `env` 透传 `bool* alive` 与顶层 `ret_slot*`；嵌套控制码精确执行 `3→1 / 4→0 / ≥5→-2`；未预期控制码触发不可达断言/致命故障；`frameCleanupFn` 覆盖全部活跃槽 |
| **FC-17** | C99 多 TU 头文件防火墙与私有符号提升（`mono.ts` + `emit_decl.ts` + `emit_modules.ts`） | `pub iter fn` 跨模块引用本模块私有自由函数/`static` | 仅提升可达私有项至 `__jn_int_<pkg>_<mod>_<sym>` 并写入 `<mod>.iter.internal.h`；公开 `<mod>.h` 零私有原型泄露 |
| **FC-18** | `InlineBuf<T, N>` `into_iterate` 残余活前缀析构与 GC 根（`jrt.ts` + `c99/emit_stmt.ts`） | 中途 `break`/`return`/`?`/可恢复故障，及 `InlineBuf<gc U, N>` 在循环中途触发 GC 周期 | 仅析构且仅扫描 `[cur_idx, len)` 活前缀，绝不双释 `[0, cur_idx)` 或误触未初始化 `[len, N)` |

---

### 2.7 探针与验证矩阵维度（供实施期 G2 先红与验收对照）

1. **前端与诊断矩阵（一分支一文件）**：
   - `E0105`：`trait` 中 `iter fn`、`impl Trait` 中 `iter fn`、`iter fn ... -> T ! E`、`@spin iter fn`；
   - `E0109`：`iter fn (mut self)`、非接收者 `mut` 形参、非接收者 `own` 形参、`<iter-call> |> ...` 管道；
   - `E0114`：`.jni`/`.jn` 一侧 `iter fn` 一侧普通 `fn`；
   - `E0120`：普通 `fn` 中 `yield`、嵌套闭包中 `yield`、契约表达式中 `yield`；
   - `E0229`：`mask [Unsafe]` / `uncheck(a)` / `rcheck(h)` 直接与间接嵌套 `yield`（`N6`）；
   - `E0354`：直接自递归、互递归 `a <-> b`、非递归深度 `16`（正例边界）vs `17`（反例）（`N2`）；
   - `E0349`：用户自由/方法 `iter fn` 赋变量、作实参、链式调用、括号包裹 `for x in (c.it())`、`if` 分支（`N3`）；
   - `E0211` / `W0203` / `E0345`：借用 `yield own`（`N4`）、`iter fn` 带值 `return 42`（`N4`）、消费具名 `UniqueMove`/`SharedValue`/泛型 `T` 漏 `own`、消费右值临时量/具体 `TrivialCopy` 多写 `own` 报 `W0203`、消费二元 `for own (k, v) in own map` 零警告（`P4`）、借用二元单绑定 `E0345`、无 `into_iterate` 类型 `for own` 报 `E0345`。
2. **所有权 / 视图 / `gc` / 效果矩阵**：
   - `P1`（私有字段 + 跨模块调私有自由函数）、`P2`（`split_byte` `YieldOrigin = In(s)` 返回子切片 vs 局部 `String` 报 `E0207`）、`LocalFrame(iter_fn)` 逃逸分别触发 `E0203` / `E0202` / `E0207`；
   - `N1`（迭代体修改冻结宿主报 `E0202`/`E0106`）、`N5`（经 `gc` 路径别名写触发 `RUNTIME_BORROW_VIOLATION`）、`N7`（同绑定 `g.total += x` 静态 `E0202`、别名 `g2.total += x` 运行期 `RUNTIME_BORROW_VIOLATION`、经 `gc` 调视图 `iter fn` 静态 `E0215`）；
   - 效果推导：纯模块调用含 `IO` 或含 `FileSystem` `DropEff` 的用户 `iter fn`（直接调用与隐式 `for x in c` / `for own x in own c`）均触发 `E0204`。
3. **双后端 `E50` 黄金差分 + `E46` 故障注入 + 撤回变异**：
   - `P1`～`P4`、空 `iter fn`（$m = 0$）、单 `yield`（$m = 1$）、多 `yield`（$m \ge 2$，含 6 类控制流：`continue`/`break`/`break :outer`/`continue :outer`/`return`/`raise`/`?`/可恢复故障）、嵌套多 `yield`（2～3 层外提函数内 `break :outer`/`continue :outer`/`return`）、卫生性冲突（`iter fn` 与 `body` 同名局部 `i` / 同名标签 `:L`）、`InlineBuf<heap Node, 4>` 与 `InlineBuf<gc Node, 4>` `for own` 中途 `break`/`return`/故障（64 位 + ASan/UBSan/LSan 零泄漏零报警；32 位按宿主能力说明）；
   - 撤回变异 4 刀（导出副本自证必杀）：① 撤回 `gc` 路径 `KB` 守卫、② 撤回 `E0229` 受限块检查、③ 撤回 `E0354` 递归环/深度检测、④ 撤回多 `yield` 嵌套控制码 `- 2` / `3→1` 转译。

---

## 3. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-12-11_p06_p23b_review_probes/q5_iterfn.jn"
  ],
  "expected_other_change": [
    "compiler/tests/parser/corpus/full_constructs.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h10_stmt_safe_yield.jn",
    "docs/tests/2026-12-11_p06_p23b_rereview_probes/t2_trait_iter.jn",
    "docs/tests/2026-12-11_p06_p23b_rereview_probes/t3_iter_err.jn",
    "docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/neg/n10_into_iterate.jn",
    "library/archive/v2.0_std/collections/hash_map.jn",
    "library/archive/v2.0_std/collections/hash_map.jni",
    "library/archive/v2.0_std/collections/lru_cache.jn",
    "library/archive/v2.0_std/collections/lru_cache.jni",
    "library/archive/v2.0_std/io/path_buf.jn",
    "library/archive/v2.0_std/io/path_buf.jni"
  ]
}
```

**说明**：
- `compiler/tests/spec_corpus/E0345/E0345-N452.jn`（P39-1 占位反例，注释明写“归 P39-2”）与 `library/builtin/{vec,scalars,slots}.jni` 将在本单实施期被修改，故 `impact_scan` 按内容不同跳过比较，不列入上表。
- `docs/tests/2026-12-11_p06_p23b_rereview_probes/t9_spin_iter.jn` 基线实测已报 3 × `E0105`、0 × `E0109`，无变化，不列入上表。

---

## 4. 待用户裁定项

无。（`P-23b v1.2` `P23b-Q1`～`Q8` 与 `P-39 v1.2` `P39-Q5` 均已整案拍板；附录 E.3 两处措辞校正已按拍板授权纳入本设计卡。）

---

## 5. 请验收线确认项

1. **`R14` `ImplDecl` 两备选支写法与 `IterFnDecl`/`IterReturnSpec`（依据：`P-23b v1.2` §3.1 #1、§4.2 `R14`、附录 E.3 #1）**：
   - 将 `ImplDecl` 写为固有/trait 两备选支（仅固有分支允许 `ConstFnDecl | IterFnDecl`），不分裂 `ImplDecl` 产生式名；同步拆出 `IterFnDecl` 与无 `! ErrorSpec` 的 `IterReturnSpec`，从 `FnHeader` 移除 `"iter"` 使 `TraitMethodDecl` 自动禁 `iter fn`。请核对线确认该 `R14` 收窄方案与 `grammar-sync` 口径一致。
2. **`compiler/tests/spec_corpus/E0345/E0345-N452.jn` 迁移处置（依据：`E0345-N452.jn:2` 注释“归 P39-2”与交接单 §2.1 #4）**：
   - `P39-2` 放开 `InlineBuf` 的 `for own x in own b` 后，`E0345-N452.jn` 若不修改将导致 `E16` 失败。计划在实施期将 `E0345-N452.jn` 更新为测试“未实现 `into_iterate(own self)` 的自定义结构体 `for own` 报 `E0345`”（保留 `E0345` 反例覆盖面），并新增 `InlineBuf` `for own` 正例与 `E50` 差分用例。请核对线确认。
3. **C99 `for own` 消费迭代残余槽位统一进 `__fr` 清理槽（依据：`P-23b §3.3` 表 #6、交接单 §2.3 #2）**：
   - 现行 `emitForStmt` 对 `Vec`/`[N]T` 的 `ownVecCleanup`/`ownArrayCleanup` 仅放在 `brkLbl:` 之后，未挂 `__fr` 清理帧；本单实现 `InlineBuf` 消费迭代时同步将 `InlineBuf`（并顺带将同入口的 `Vec`/`[N]T`）残余槽位清理统一纳入 `__fr` 自定义清理槽，确保中途 `return`/`?`/可恢复故障（`E46`）同样零泄漏、零双释。请核对线确认该同触点加固口径。
4. **实施期门禁与本批次 `fuzz_seeds.json` 格式衔接（依据：实施 SOP §5、编排提示词 4b、`tools/orchestrator/store.ts:973`）**：
   - 本单经实测无需修改 `check_file.ts` 等 `E16X_FULL_TRIGGERS` 敏感入口，实施期按编排模式使用 `node tools/orchestrator.ts verify` 完成回归与预检（`--full` 留归验收线按 SOP §5 口径）；
   - 本批次 `fuzz_seeds.json` 现为 `{"batch_id": ..., "seed_range": [372486000, 372487000], "used": []}`，实施期取首号 `372486000` 并按 `store.ts` 与提示词 4b 要求规范化为 `{"schema_version": 1, "batch_id": ..., "seed_range": [372486000, 372487000], "allocations": [...]}`。请核对线确认。

---

## 6. 需留意事项（告知）

1. **交接单行号笔误核实**：交接单 §2.1 #1 称需校订 `docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md` 第 267 行示例，实读该行实际位于第 **269 行**（`yield own (own entry.key, own entry.val)`），实施期将精确修改第 269 行。
2. **Linux 宿主 32 位补测边界**：远程 Linux `aarch64` 会话机无 32 位 C 工具链（`MEMORY.md §5`），实施期 C99 原生执行覆盖 64 位 + ASan/UBSan/LSan + `E46` 故障注入，以及 `targetPtrBytes: 4` 的 32 位代码生成/布局单测（真 32 位原生运行需后续在 Windows 宿主补测，与既有 `E48`/`E50` 口径一致）。
3. **遗留归档目录受 `impact_scan` 覆盖（按第 0 步核对补充 #9 校准）**：`library/archive/v2.0_std/` 下 6 个历史文件（`hash_map.{jn,jni}`、`lru_cache.{jn,jni}`、`path_buf.{jn,jni}`）受 `iter fn` / `yield` 开放影响列入 `impact-predict.expected_other_change`；`vec.{jn,jni}` 与 `vec_deque.{jn,jni}` 基线实测为 `0` 个 `E0109`（变化数为 0），已从 `impact-predict` 剔除，并补入因 `P39-2` 开放 `InlineBuf.into_iterate` 从 `E0339` 转为 `E0211` 的探针 `docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/neg/n10_into_iterate.jn`。

---

## 7. 流程摩擦

1. **批次 `fuzz_seeds.json` 预建格式与编排器/提示词口径不一致**：编排提示词 4b 与 `tools/orchestrator/store.ts:973` 规定批次登记表字段为 `schema_version: 1` 与 `allocations: [{seed, task_id, phase, allocated_at}]`，但预建的 `docs/orchestrator/batches/B-20261214-p23b-p39-2/fuzz_seeds.json` 实际为 `{"batch_id": ..., "seed_range": [...], "used": []}`（缺 `schema_version` 且键名为 `used`）；第 0 步不改该文件，已在 §5 #4 规划实施期按 `store.ts` 格式落盘。
2. **交接单 §4 #1 门禁口径与实施 SOP §5 冲突**：实施 SOP §5 明确规定“交接单不得把普通单的实施方门禁提升到 `--full`（`E16X_FULL_TRIGGERS` 敏感入口例外除外）”，但本单交接单 §4 #1 笼统写了 `node compiler/tools/regress.ts --full`；经核实本单不触及敏感入口，实施期将按 SOP §5 与编排提示词走 `orchestrator.ts verify`（`--full` 归验收线）。

---

## 8. 实施期执行记录（`IMPLEMENTING`）

### 8.1 交付摘要与提交清单

全部实现按第 0 步设计卡与第 0 步核对 9 条补充一次性打通，未引入任何平行状态表，未触碰任何红线目录（`compiler/src/fv/**`、`compiler/tests/fv/**`、`library/std/**`、`docs/design/archive/**`、`formal/**`、全局 `docs/tests/fuzz_seeds.json`）：

| 提交 | 说明 | 性质 |
| :--- | :--- | :--- |
| `da8a22142` | 落地 `P-23b v1.2` + `P39-2` 全栈（`R01`/`R04`/`R05`/`R08`/`R09`/`R13`/`R14`/`R15`/`R17`、三大真值源 `*-sync`、前端/静态检查/所有权与 `YieldOrigin`/`gc` `KB` 守卫、`lower/iter_inline.ts`、`jrt` 与 C99 单/多 `yield` 原位展开与跨模块 `<mod>.iter.internal.h` 防火墙、40 份 `spec_corpus` 一分支一文件语料、8 用例双后端 `p23b_p39_2_iter_fn_tests.ts` 接入 `E49` `T20`、台账 `D476` 登记与根治） | 根本解决（0 临时补丁） |
| `d13175174` | 强化 `T20_2` 至 4 层嵌套多 `yield`（`:root`/`:grand`/`:mid`/内层）控制码平移断言（`continue :mid` `4→0`、`continue :grand` `6→4→0`、`break :grand` `5→3→1`），击杀 `M4a`/`M4b` 撤回变异 | 测试加固 |
| `dab5c33c1` | 校准 `impact-predict`（补入 `n10_into_iterate.jn` 并剔除 4 个零变化归档项） | 文档校准 |
| `9c25a7971` | `borrow_cfg/ir.ts` + `borrow_cfg/build.ts` + `ownership/bind.ts`：为 `for` 解构/元组模式绑定传递 `itemTy` 并经 `selType(model, itemTy, sel.slice(1))` 投影子分量类型，根除 `for own (k, v) in own b` 在 `E34` 的 8 次 `capability` 跳过 | 根本解决 |

### 8.2 根治 / 临时补丁定性台账

本单**零临时补丁**，所有主干与顺带同源问题均为根本解决：

| 项 | 性质 | 根因与做法 | 对应台账 |
| :--- | :--- | :--- | :--- |
| `P-23b v1.2` + `P39-2` 主体全栈实现 | **根本解决** | 经真值源 `*-sync`、`decl_check`、`ownership`、`lower/iter_inline.ts`、`jrt` 与 C99 `emit_stmt`/`emit_modules` 按既有分层架构单源实现 | 无（正常特性交付） |
| C99 `for own`（`Vec`/`[N]T`/`InlineBuf`）提前 `return`/`?`/故障时未析构剩余元素（`D476`） | **根本解决** | 基线仅在 `brkLbl:` 后线性清理未挂 `__fr`；通过 `ensureOwnDrainHelper` 将三容器消费残余清理统一纳入 `__fr` 游标感知自定义清理槽，并对含 `gc` 元素的 `InlineBuf<gc U, N>` 在 `MODE == 3` 下挂 `[cur_idx, len)` 活前缀复合根 | **[`D476`](../../ledger/compiler.md)**（已 via `ledger_seq.ts alloc` 领号并入账） |
| C99 `consumeValOwnership` 消费 `sourceLocalAliveFlag` 时漏解绑 `tempCompRootAliveFlag` 致 `GC_AUDIT_DANGLING_ROOT` | **根本解决** | `backend/c99/emit_common.ts:292-304` 仅在 `tempAliveFlag !== null` 分支解绑复合根；补齐 `sourceLocalAliveFlag !== null` 分支解绑与槽位清零，由 `T20_5` `--gc-audit=stress` 锁定 | 同源小修复（`T20_5` 锁定） |
| `for` 解构/元组模式绑定在用户 `into_iterate` 上未按元素类型投影子分量致 `E34` 能力缺口 | **根本解决** | `bindStmt` 未向 `BcStmt(bind)` 透传 `itemTy`，`borrowTy` 回退 `selType(Bag, [elem, tupleIndex])` 得 `null`；改为透传 `itemTy` 并以 `sel.slice(1)` 投影 | 同源小修复（`E34` 0 跳过锁定） |

### 8.3 第 0 步核对 9 条补充与 FC-1～FC-18 落点复核

- **第 0 步核对 9 条补充逐条落地**：
  1. `ty_coverage.ts` 仅对 `iterFn.implicit !== true` 豁免类型覆盖检查；`js/gen.ts`、`c99/emit_stmt.ts`、`lower/gc_guards.ts`、`borrow_cfg/build.ts` 全部显式区分 `implicit`；
  2. `tests/c99/core_tests.ts` 与 `tests/c99/p1b_codegen_tests.ts` 原 `DOMAIN_DEFERRED_TO_V0_3` 用例已切换为正例 + `mut self` 延迟反向探针；`parser/run_tests.ts`、`coverage_table.ts` 全绿；
  3. `FC-4` 仅保留 `.jni`/`.jn` `iter` 修饰符不一致报 `E0114`，未臆造 `.jni` `iter fn` 带体 `E0105`；
  4. `R04 §5`（`mask`/`uncheck`/`rcheck` 禁 `yield`）与 `R05 §1`（`iter` 修饰符一致 `E0114`）已同批同步；
  5. `R14` `ImplDecl` 两备选支 + `IterFnDecl`/`IterReturnSpec` + `production_probes.ts` 全绿（`E1`/`E5`/`E8`）；
  6. `E0345-N452.jn` 改写为未实现 `into_iterate(own self)` 结构体反例，新增 `E0345-P37.jn`（`InlineBuf` `for own`）与 `E0211-P31.jn`（用户类型 `for own (k, v)`）；
  7. 先红实证确认基线 C99 `Vec`/`[N]T` `for own` 提前返回泄漏并登记 `D476`，统一 `__fr` 清理槽根治并通过 `E46` 故障注入与 ASan/LSan 零泄漏验证；
  8. 走 `orchestrator.ts verify`（未触及 `E16X_FULL_TRIGGERS`），规范化本批次 `docs/orchestrator/batches/B-20261214-p23b-p39-2/fuzz_seeds.json` 登记 `372486000` 与 `372486001`；
  9. 新增泛型调用方 `sum_generic<T: Int>` 遍历泛型 `RingBuf<T>` 双后端实测（`T20_7`），校准 `impact-predict` 与日志措辞，核实 `E0211-N10` 与 `E0345-N43` 未受影响（`E16` 3483/3483 通过）。
- **失败关闭防线 FC-1～FC-18 全项在位**：
  - `FC-1`/`FC-2`（`syntax/core_decl/index.ts`、`rd_parser.ts`）、`FC-3`（`syntax/async_syntax/index.ts`）、`FC-4`（`frontend/blueprint_signature.ts`）、`FC-5`～`FC-10`（`verify/decl_check/{check,decl_rules}.ts`）、`FC-11`/`FC-12`（`verify/ownership/{move,bind,origin,flow}.ts`）、`FC-13`（`lower/gc_guards.ts`、`js/gen.ts`、`c99/emit_stmt.ts`）、`FC-14`（`verify/effect_inferencer.ts`）、`FC-15`/`FC-16`（`lower/iter_inline.ts`、`c99/emit_stmt.ts`）、`FC-17`（`lower/mono.ts`、`c99/{context,emit_decl,emit_modules}.ts`）、`FC-18`（`runtime/jrt.ts`、`c99/emit_stmt.ts`）均已落地并由对应单测/语料锁定。

### 8.4 提交态全量实测结果

#### 1) 主控自检 `node tools/orchestrator.ts verify`（提交 `9c25a797`，耗时 `468.4s`）
- **状态**：✅ **`verify` 通过（已由主控入账）**
- **`preflight`**：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT` 核对）
- **`impact_scan`（基准 `develop`）**：`[PASS]`——可比对文件 `9992` 个，完全一致 `9980` 个，新增拒绝 `0` 个，新增接受 `1` 个（`q5_iterfn.jn`），其他变化 `11` 个，**预测外变化 `0` 个**
- **`patch_census`（当前树 vs `develop`）**：`[PASS]`——`S=108(+6) F=45(+2) T=7(+2) R=214(+0) W=171(+5) K=37(+4) G=13(+0)`（零新增裸 `R<N>`）
- **`formal_check`（第 9 项）**：`[SKIP]`（未触及 `formal/` 触发路径）；回归内 `E42` 形式化预言机通过（`formal_lags = 0`）
- **`regress.ts`**：**`50 / 50` 全绿**（含 `E1`/`E5`/`E8`、`E16` 3483/3483 通过、`E19` tsc 0 错、`E23`/`E24` 0 健全性缺陷、`E34` 3594 单元 0 capability 跳过、`E37`、`E42`、`E43`、`E46`、`E49` 20/20 含 `T20` 8/8、`E50` 85/85 + GCC）
- **`regress.ts --catalog`**：**一致**
- **`docs_audit.ts`**：退出码 `0`（295 份文档 0 断链；`AGENTS.md` 5.7 KB、`MEMORY.md` 18.7 KB / §1 4.1 KB）

#### 2) 独立新种子 Fuzz（已登记至本批次 `docs/orchestrator/batches/B-20261214-p23b-p39-2/fuzz_seeds.json`）
- **普通 3000 轮（种子 `372486000`）**：`node tools/fuzz.ts --n 3000 --seed 372486000 --show 0` → 3044 种子、2044 活跃变异（241005 步），接受 315（232 干净、83 未验证），**`soundness_defects = 0`（内存 0 / 类型 0），`audit_defects = 0`，`R5b = 0`**；
- **GC 故障注入 1000 轮（种子 `372486001`）**：`node tools/fuzz.ts --gc-fault --n 1000 --seed 372486001 --show 0` → 498 种子、534 活跃变异（409493 步），接受 450（392 干净、58 未验证），**`soundness_defects = 0`（内存 0 / 类型 0），`audit_defects = 0`，`R5b = 0`**。

#### 3) 4 项撤回变异自证（在 `git archive` 导出副本 `/tmp/jenny_mut_p23b` 上实测，已清理）

| 编号 | 撤回目标 | 击杀用例 | 结果 |
| :--- | :--- | :--- | :--- |
| **M1** | 撤回 `gc` 路径整段 `for` `KB_Read` 守卫（`lower/gc_guards.ts` + `c99/emit_stmt.ts`） | `T20_5_gc_P4_N6_and_gc_for_own_drain` | **已击杀**（rc=1） |
| **M2** | 撤回 `E0229` 受限块 `yield` 检查（`decl_check/check.ts`） | `E0229-N1`/`N2`/`N3`（0/3） | **已击杀**（rc=1） |
| **M3** | 撤回 `E0354` 递归环/深度检测（`decl_check/decl_rules.ts`） | `E0354-N1`/`N2`/`N3`（0/3） | **已击杀**（rc=1） |
| **M4a / M4b** | 分别撤回 JS（`js/gen.ts` `hoistCtrlVar - 2`）与 C99（`c99/emit_stmt.ts` `hoistedCtrlVar - shift`）嵌套多 `yield` 控制码平移 | `T20_2` 4 层嵌套多 `yield`（JS 实得 `964672` vs `2935272`；C99 实得 `2895372` vs `2935272`） | **双后端均已击杀**（rc=1） |

### 8.5 返工轮 1 执行记录（`F1` / `F2` / `F3`，提交 `5d66cdb5c`）

全部 3 项返工条目均属独立局部根因，零架构变更、零临时补丁、未触发铁律 5 刹车：

| 返工项 | 性质 | 根因与修复落点 | 回归测试锁定 |
| :--- | :--- | :--- | :--- |
| **F1**（JS 单 `yield` 直联嵌套委托） | **根本解决** | `compiler/src/backend/js/gen.ts` `m = 1` 直联 `onYield` 发射调用方循环体前未将 `iterExpandStack` 截断回 `callerIterStackLen`，且错误置 `callerIterActive.inIterBody = false`，导致调用方体内外层 `yield` 误报 `yield 不在 iter fn 展开上下文内`；改为发射调用方循环体期间 `splice(callerIterStackLen)` 并在 `finally` 还原，不再清零外层 `inIterBody` | `T20_9_single_yield_delegation_chains`（单 `yield` 委托链 `wrap→mid→leaf`、隐式协议 `for x in s` 条件 `yield`、多 `yield` 包单 `yield`）+ 留出探针 `h13`/`h17`/`h18` |
| **F2**（`all_fns` / `--all` 排除 `iter fn`） | **根本解决** | `iter fn` 调用不是值（`R01 §6.2.2 #1`），不发射独立函数定义；在 `compiler/src/backend/c99/context.ts`（`all_fns` 种子）、`compiler/src/backend/c99/emit_stmt.ts`（`emitAllFnsEntry`）、`compiler/src/jenny_cli.ts`（`jenny run --all`）及 `compiler/tools/c99_diff.ts`（参数化包装器与 0 参入口枚举）4 处补齐 `!it.isIter` 过滤 | `T20_10_all_fns_excludes_free_iter_fn`（C99 `all_fns` + `jrt` `jenny run --all` 双端）+ 留出探针 `h08` + `c99_diff.ts --full` 0 失败 |
| **F3**（`tyCoverageGaps` 直接断言） | **根本解决** | 原 `T20_8` 仅检查 `fs.iter.ty !== undefined`，未在 `tyCoverageGaps` 层人为清空隐式 `for` 源节点 `ty`；在 `compiler/tests/c99/p23b_p39_2_iter_fn_tests.ts`（`T20_8`）与 `compiler/tests/core/typed_core_tests.ts`（第 21 项）同时补齐：清空隐式 `for x in s` / `for own y in own b` 的 `iter.ty` 后 `tyCoverageGaps` 必报出该节点，显式 `for z in gen()` 的 `CallExpr` 保持豁免 | `T20_8` + `typed_core_tests.ts` #21（撤回 `ty_coverage.ts:65` `implicit !== true` 立即双红） |

#### 返工提交态实测数字（提交 `5d66cdb5c`）
- **52 条验收留出探针**：`node docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/run_probes.ts . docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes` → **合计 通过 52 失败 0**（含 `h08`/`h13`/`h17`/`h18` 全绿）；
- **局部单测**：`p23b_p39_2_iter_fn_tests.ts` **10 / 10 通过**；`typed_core_tests.ts` **22 / 22 通过**；`npx tsc --noEmit` 0 错；
- **`c99_diff.ts --full`**：**`runtimeDiffPassed=705，compileOnlyDriverLimitPassed=101，exempt=8，failed=0`**（`G5 spec_corpus runtimeDiffPassed=641, compileOnlyDriverLimitPassed=100, exempt=8, fail=0`，耗时 `120.82s`）；
- **`spec_corpus.ts --cross-check`**（因返工 F2 触及 `jenny_cli.ts` 敏感入口补跑）：**`3505 条 × 5 遍 + CLI 壳抽检 16 条差异 0`**（耗时 `124.7s`）；
- **主控自检 `node tools/orchestrator.ts verify`（提交 `5d66cdb5`，耗时 `468.0s`，已入账）**：
  - `preflight`：通过；`impact_scan`（vs `develop`）：`[PASS]`（0 预测外变化）；
  - `patch_census`：`[PASS]`（`S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`）；
  - `regress.ts`：**`50 / 50` 全绿**；`regress.ts --catalog`：**一致**。

### 8.6 返工轮 2 执行记录（`F4`，提交 `bbd232c49`）

独立局部根因（与返工轮 1 `F1`/`F2`/`F3` 无同源重复，零架构变更、零临时补丁、未触发铁律 5 刹车）：

| 返工项 | 性质 | 根因与修复落点 | 回归测试与撤回变异锁定 |
| :--- | :--- | :--- | :--- |
| **F4**（C99 跨模块嵌套委托外提 TU 归属） | **根本解决** | 原 `ActiveFnState.modKey` 兼任“词法名字解析模块”与“物理 C 输出 TU”两职：跨模块展开 `pub iter fn` 时 `callerFn.modKey` 临时切至定义模块，`emit_stmt.ts` 按 `activeUnitKey` 把 env typedef 与前向声明写入调用方 TU，但 `finalizeFunctionDef` 按 `yBodyState.modKey = callerModKey` 把 `__jn_ybody_` 定义写入定义模块 TU，导致多 TU `C_COMPILE_FAILED`。现拆分为 `modKey`（名字解析）与不可变 `outputUnitKey`（物理输出 TU，`context.ts` + `emit_stmt.ts` 全部 4 处 `ActiveFnState` 构造点与 `finalizeFunctionDef`），确保外提的 typedef、前向声明、清理帧与定义恒落入调用方物理 TU | `T20_11_cross_module_nested_delegate_hoist_tu`（双端 = 16，并断言 `lib.h` 零泄漏私有符号、`lib.c` 不含 `__jn_ybody_`）+ 留出探针 `m08_cross_module_delegate`；导出副本撤回变异（`finalizeFunctionDef` 回退 `fnState.modKey`）被 `T20_11` 立即击杀（`MUTATION_F4_RC=1`，10/11） |

#### 返工轮 2 提交态实测数字（提交 `bbd232c49`）
- **56 条验收留出探针**：`node docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/run_probes.ts . docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes` → **合计 通过 56 失败 0**（含 `m08_cross_module_delegate 双端 = 30（ASan/UBSan/LSan，零活块）` 及 `h19`/`h20`/`h21` 全绿）；
- **局部单测与撤回变异**：`p23b_p39_2_iter_fn_tests.ts` **11 / 11 通过**；`npx tsc --noEmit` 0 错；导出副本 `/tmp/jenny_mut_f4` F4 撤回变异被 `T20_11` 击杀（`rc=1`，已清理）；
- **`c99_diff.ts --full`**：**`runtimeDiffPassed=705，compileOnlyDriverLimitPassed=101，exempt=8，failed=0`**（耗时 `120.03s`）；
- **主控自检 `node tools/orchestrator.ts verify`（提交 `bbd232c4`，耗时 `469.8s`，已入账）**：
  - `preflight`：通过；`impact_scan`（vs `develop`）：`[PASS]`（0 预测外变化）；
  - `patch_census`：`[PASS]`（`S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`）；
  - `regress.ts`：**`50 / 50` 全绿**；`regress.ts --catalog`：**一致**。

### 8.7 返工轮 3 执行记录（用户决策 Q1 = A：`F5` 函数/展开边界收拢，提交 `636ac3b67`）

按用户决策单 [`T-20261214-p23b-p39-2-iter-fn-into-iterate_Q1.md`](../../orchestrator/batches/B-20261214-p23b-p39-2-iter-fn-into-iterate/decisions/T-20261214-p23b-p39-2-iter-fn-into-iterate_Q1.md)（选择 `A`）实施**边界收拢**（非单点打补丁），零临时补丁：

| 项 | 性质 | 根因与边界收拢方案 | 回归矩阵与撤回变异锁定 |
| :--- | :--- | :--- | :--- |
| **F5 边界收拢**（`js/gen.ts` 全部函数与展开边界统一隔离） | **根本解决** | 原 `iterExpandStack` / `hoistedYBodyStack` / `iterInlineDepth` 作为独立类字段散落于函数状态之外，导致 `closure()` 进入闭包体时未清空它们（闭包内 `return`/`raise`/`?` 被外层 `iter fn` 或 `$ybody` 劫持，见 `h22`/`h23`/`m09`）；同时排查发现 `emitUserIterForStmt` 进入 `iter fn` 体时也未清空 `hoistedYBodyStack`（若外层在 `$ybody` 中调用内层带 `while break/continue` 的 `iter fn`，内层循环 `lpIdx <= activeHoist.baseLoopIdx` 会被误判为退出外层 `$ybody`）。现将全部 6 项执行边界状态（`scopes`/`loops`/`fn`/`iterExpandStack`/`hoistedYBodyStack`/`iterInlineDepth`）并入统一快照 `pushFreshFnBoundary()` / `popFnBoundary()`，统一覆盖全部 7 处独立函数边界（`emitFn`/`closure`/`emitAssert`/`emitImplConst`/`emitConst`/`AssocTypeBinding`/`emitStructInvHelper`），并在 `emitUserIterForStmt` 3 处展开边界（`$ybody`、进入 `iter fn` 体隔离 `hoistedYBodyStack = []`、`m = 1` 直联切换回调用方恢复 `hoistedYBodyStack` 并截断 `iterExpandStack`）执行完整保存与还原 | `T20_12_boundary_consolidation_matrix` 覆盖 `{closure, nested iter, hoisted body, direct-inline body} × {return, raise/?, break, continue} × {jrt, C99}` 全矩阵（双端 = `2177`，ASan/UBSan/LSan 零活块）；导出副本 3 刀撤回变异（`M5a` 撤回 `iterExpandStack=[]` 报 `SyntaxError`、`M5b` 撤回 `hoistedYBodyStack=[]` 报 UAF、`M5c` 撤回进入 `iter fn` 体隔离 `hoistedYBodyStack=[]` 报 `2002 !== 2177`）均被 `T20_12` 击杀 |

#### 返工轮 3 提交态实测数字（提交 `636ac3b67`）
- **61 条验收留出探针**：`node docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/run_probes.ts . docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes` → **合计 通过 61 失败 0**（含 `h22`=6、`h23`=25、`h24`=10、`m09`=576、`m10`=1070，ASan/UBSan/LSan 零活块）；
- **局部单测与 3 刀撤回变异**：`p23b_p39_2_iter_fn_tests.ts` **12 / 12 通过**；`npx tsc --noEmit` 0 错；导出副本 `/tmp/jenny_mut_f5` `M5a`/`M5b`/`M5c` 均被 `T20_12` 击杀（`rc=1`，已清理）；
- **`c99_diff.ts --full`**：**`runtimeDiffPassed=705，compileOnlyDriverLimitPassed=101，exempt=8，failed=0`**（耗时 `196.99s`）；
- **主控自检 `node tools/orchestrator.ts verify`（提交 `636ac3b6`，耗时 `566.6s`，已入账）**：
  - `preflight`：通过；`impact_scan`（vs `develop`）：`[PASS]`（0 预测外变化）；
  - `patch_census`：`[PASS]`（`S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=39(+6) G=13`）；
  - `regress.ts`：**`50 / 50` 全绿**；`regress.ts --catalog`：**一致**。

---

## 需留意事项（告知）

1. **新登记并根治基线缺陷 `D476`**：经先红探针实证，基线 C99 `for own`（`Vec`/`[N]T`）在循环体提前 `return`/`?`/可恢复故障时未析构剩余元素；已通过 `ledger_seq.ts` 领号登记 [`D476`](../../ledger/compiler.md) 并在本单通过 `__fr` 游标感知清理槽与 `InlineBuf` 一起根本修复（ASan/LSan + `E46` 零泄漏）。
2. **顺手同源根治 `consumeValOwnership` 临时复合根悬垂**：`T20_5` 在 `--gc-audit=stress` 下暴露出 `emit_common.ts` 消费 `sourceLocalAliveFlag` 时漏解绑 `tempCompRootAliveFlag` 导致 `GC_AUDIT_DANGLING_ROOT`，已在同触点根本修复并由 `T20_5` 锁定。
3. **32 位目标原生运行覆盖面提醒**：Linux `aarch64` 宿主无 `-m32` 工具链，C99 原生执行 + ASan/UBSan/LSan + `E46` 覆盖 64 位，32 位覆盖 `targetPtrBytes: 4` 的代码生成与物理布局单测（与既有 `E48`/`E50` 口径一致）。
4. **`P39-1` 旧反例探针诊断码变化**：`docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/neg/n10_into_iterate.jn` 因本单按 `P39-2` 开放 `InlineBuf.into_iterate(own self)`，诊断码从基线 `E0339` 合理转为 `E0211`（未写 `own` 消费），已列入 `impact-predict` 并通过 `impact_scan` 核验。
5. **提案示例校订**：按交接单要求同步校订了 `docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md` 第 269 行（原交接单笔误写为 267 行）的消费二元 `yield` 示例，去除多余外层 `own` 以对齐 `W0203`。

## 流程摩擦

无。（第 0 步已上报的批次 `fuzz_seeds.json` 格式差异与交接单 `--full` 口径差异不再重复上报。）
