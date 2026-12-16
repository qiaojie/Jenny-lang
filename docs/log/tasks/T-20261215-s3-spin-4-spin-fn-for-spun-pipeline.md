# 任务日志与第 0 步设计卡：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`

- **任务 ID**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`
- **所属批次**：`B-20261215-s3-spin-4`（Wave 2B 第 4 拍编译器元编程收官线，`P-30 v2` 切片 4；与 `B-20261215-fvm-5` 物理 0 文件重叠并行）
- **主题**：`S3-Spin-4`——`@spin fn<T>` 无约束模板、`@spin for $k` 编译期循环展开、`@spin error("literal")`、`.spun/` 五步两阶段管线、附录 F.6 五项共享底座契约与 `R19` 专章收口
- **执行方**：`agy-code`（实施线）
- **独立验收方**：`claude-acceptance`
- **工作分支**：`orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`（对照基准 `develop` @ `2b829d49a`）
- **基线 `HEAD` 短哈希**：`991be5081`（第 0 步基准）；首轮验证态 `HEAD`：`b273fd965`；返工验证态 `HEAD`：`58c1b7c2d`（含对齐 `develop` 临时措施 `T25`）
- **当前阶段**：🔎 返工完成，自检通过，待独立验收
- **交接单**：[`docs/handoff/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md`](../../handoff/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md)
- **权威上位依据**：
  - [`P-30 v2`](../../design/specs/proposal/spin_metaprogramming_proposal.md)（§3.4～§3.8、§4、§6 `S3-Spin-4`、附录 E 拍板 2A/5A/6A/8A/9A、附录 F.1/F.2/F.4/F.6、附录 J/K）
  - [`R19`](../../design/specs/reference/19_comptime_and_spin.md)、[`R05`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R14`](../../design/specs/reference/14_grammar_reference.md)、[`R15`](../../design/specs/reference/15_diagnostics_registry.md)、[`R16`](../../design/specs/reference/16_attributes_registry.md)

---

## 1. 现状基线复现（`HEAD` @ `991be5081` 实测）

在 `compiler/` 下执行 `node src/jenny.ts check <探针>` 实测结果如下：

| 样本 | 基线实测输出 | 原因定位（`文件:行号`） |
| :--- | :--- | :--- |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn` | 2 错误：`E0119_MULTILINE_STRING_INDENT` + `E0105_JN_PARSE_ERROR` | 历史探针后缀为 `.jn` 但内含 Markdown 围栏；实际 `.jni` 蓝图约束由 `rd_parser.ts` 与 `sema/spin_prune.ts:125` `checkSpinIfInBlueprint` 收口 |
| `p14a_pub_spin_fn_syntax.jn` | 1 错误：`E0109_DEFERRED_FEATURE_NOT_IN_MVP`（`@spin fn`，`SpinDecl`） | `syntax/spin_meta/index.ts:242-247` 挂有 `SpinFnDecl` 的 `E0109` 门禁 |
| `p14b_spin_fn_cross_module.jn` | 2 错误：`E0109`（`@spin fn`）+ `E0317_DUPLICATE_NAME`（探针合并演示两段） | 同上；实际跨模块包形态下由 `module/package.ts` + `resolve/module_paths.ts` 按可见性与 `.jni` 配对核验 |
| `p17_spin_dsl_two_phase.jn` | 6 错误：`E0105_JN_PARSE_ERROR`（`@spin dsl` 已取消） | `syntax/spin_meta/index.ts:126-135, 206-216` 维持解析拒绝，本单保持不变 |
| `p18_spin_template_two_phase_pos.jn` | 4 错误：2×`E0105`（词法无法识别 `"$"`）+ `E0109`（`@spin fn`）+ `E0109`（`@spin for`） | `frontend/lexer.ts:249` 未识别 `MetaIdent` `$ident`；`syntax/spin_meta/index.ts:242-254` 门禁拦截 `@spin fn`/`@spin for` |
| `p18b_spin_template_spun_err_neg.jn` | 2 错误：`E0109`（`@spin fn`）+ `E0347`（`bad_double_use` 未声明） | `resolve/resolver.ts:212` 未将 `SpinFnDecl` 纳入 `valueKeys`；`decl_index.ts` 未建 `@spin fn` 签名索引 |
| `p19_spin_for_break_neg.jn` | 4 错误：2×`E0105`（词法 `"$"`）+ `E0109`（`@spin fn`）+ `E0109`（`@spin for`） | 尚未实施 `@spin for` 静态 `break`/`continue` 屏障检查 |
| `docs/tests/2026-12-11_metaprog_rereview_probes/r02_spin_error_stmt_today.jn` | 1 错误：`3:15 [E0105_JN_PARSE_ERROR] @spin 表达式后期望 if 或 for` | 尚未新增 `SpinErrorStmt` 产生式与语句解析 |

---

## 2. 范围界定（改什么 / 不改什么）

### 2.1 改什么
1. **规范与四大真值源同步（禁止手改生成物）**：
   - `R19`（`docs/design/specs/reference/19_comptime_and_spin.md`）：卷首与 §1 第 4 类转 `现行（已落地）`；新增 §4 权威正文承载 `P-30 v2` §3.4～§3.5、拍板 8A/9A、F.1 #3（只写“每轮独立块作用域、本轮末尾 LIFO 析构”语义，不把 `if true` 实现手法写入语义）、F.2 #2（`CacheKey` 纳入 `gc_policy` 与 `spin.profile`）、F.6 全部 5 项共享契约；收口 §5 仅保留仍门禁的后置项（`spin.feature`、`@spin if` 内 `sizeof`/`alignof`/`typeid`、预解析跨模块常量/函数、`@spin dsl` 等），替换 §5 末尾 `expect=E0109` 示例使 `E15` `ZERO_DEBT_VOLUMES` 五维全 `0`。
   - `R05`（`05_modules_blueprints_and_stdlib_surface.md`）：§1 / §2.1 / §3.3 补 `.jni` 声明无体 `pub @spin fn` / `pkg @spin fn` 签名、配对 `E0114` 核对 `@spin` 修饰符一致、`.jni` 禁止写 `@spin fn` 函数体 / `@spin for` / `@spin error`，以及 `.spun/` 纯编译产物边界。
   - `R14`（`14_grammar_reference.md`）+ `grammar-sync`：拆分 `SpinDecl = TopSpinIf | SpinFnDecl`，`SpinFnDecl` 尾改为 `[ Block ]` 并纳入固有 `ImplDecl`（`impl Trait` 仍禁止）；新增 `SpinErrorStmt = "@spin" , "error" , "(" , StringLit , ")" ;` 纳入 `Stmt`；`PrimaryExpr` 补 `MetaIdent`；清理 `SpinDecl`/`SpinExpr`/`SpinIfExpr`/`MetaIdent` 过时 `deferred` 注释；同步 `ebnf_sync.ts`、`production_probes.ts`、`coverage_table.ts`、`tests/grammar/run_tests.ts` 及三套生成物。
   - `R15`（`15_diagnostics_registry.md`）+ `diag-sync`：扩充 `E0114`、`E0344`、`E0355` 摘要；在对应码族下一空号（已核对均空闲）正式登记 **`E0356_SPIN_USER_ERROR`**（E，现行，`R19`）、**`E0521_SPIN_TEMPLATE_PRIVATE_REF`**（E，现行，`R19`）、**`W0309_UNINSTANTIATED_PUB_SPIN_FN`**（W，现行，`R19`，`@safe` 不可消）；同步 `registry.gen.ts` 与 `tests/diagnostics/run_tests.ts`（163 → 166 码，使用名 129 → 132）。
   - `R16`（`16_attributes_registry.md`）+ `attr-sync`：更新 `@spin` 保留名行摘要，涵盖 `@spin if` / `@spin fn` / `@spin for` / `@spin error`。
   - `P-30 v2`（`spin_metaprogramming_proposal.md`）与 `proposal/README.md`：更新状态行（并在 `P-30` F.6 #5 顺手落实附录 K Minor，将“之前报 `E0109`”修正为“此前解析期报 `E0105`”）。
2. **编译器全栈实现（零平行实现、零全局可变状态）**：
   - 词法/解析/打印/门禁：`lexer.ts`（`meta_ident` + 用户模式禁标识符内 `$` + `spunMode` 支持含 `$` 保留标识符）、`rd_parser.ts`、`syntax/spin_meta/index.ts`、`syntax/core_decl/index.ts`、`syntax/core_stmt/index.ts`、`syntax/expr_core/index.ts`、`ast_printer.ts`、`surface_ast.ts`、`core/ast.ts`、`blueprint_signature.ts`；
   - **消除平行 AST 节点**：将 `@spin fn` 统一归入 `FnDecl { isSpin?: true }`（与 `isConst?: true`、`isIter: boolean` 完全同构），移除旧 `SpinFnDecl` 平行声明结构，一次性复用 `ImplMember`、`mergePairedAst`、`blueprint_signature`、`syntax_checker`、`module_paths`、`resolver`、`decl_index`、`call_sig`、`instantiateSig` 全链路；新增 `SpinErrorStmt`、`MetaIdentExpr` 及 `NON_CHILD_KEYS` 元数据 `spunOrigin`；
   - 预检与纺纱管线：升级 `sema/spin_prune.ts`（扩展 `.jni` 禁令 `checkSpinInBlueprint`，支持普通函数内 `@spin for` 常量区间展开与 live `SpinErrorStmt` 报 `E0356`）；新增 **`sema/spin_weaver.ts`** 实现五步单向管线、F.6 五项共享契约、三重硬上限、`.spun/` 落盘生命周期与 `CacheKey`；接入 `sema/check.ts`、`check_file.ts`、`jenny_cli.ts`（三段式回指 `related` 与 `--ai-json` / `--emit-spun`）；
   - 静态验证与双后端：`resolve/module_paths.ts`、`resolve/resolver.ts`、`verify/decl_check/*`、`verify/ty_coverage.ts`、`verify/borrow_cfg/{ir,build}.ts`、`verify/ownership/move.ts`、`verify/effect_inferencer.ts`、`verify/bounds_prover.ts`、`verify/spec_purity.ts`、`verify/ffi/unsafe_boundary.ts`、`verify/gc/gc_cycle_graph.ts`、`core/safe_scope.ts`、`backend/lower/{mono,cleanup,gc_roots,gc_guards,iter_inline}.ts`、`backend/js/{gen,run,arena_elide}.ts`、`backend/c99/{context,emit_expr,emit_stmt,emit_modules,emit_call,emit_agg}.ts`、`tools/c99_diff.ts`；
   - `compiler/src/fv/` 最小失败关闭：仅在 `fv/vir_lower.ts` 与 `fv/call_graph.ts` 的穷尽 `switch` 中补 `SpinErrorStmt` 与 `MetaIdentExpr` 最小失败关闭分支（共约 7 行）。
3. **语料、专项测试与批次 fuzz**：
   - 更新原 `E0109-N18`～`N21` 至仍受门禁的构造；新增 `E0356`、`E0521`、`W0309` 目录及 `E0355`/`E0344`/`E0105`/`E0114`/`E0519`/`E0207`/`E0201`/`E0204`/`W0203` 逐分支语料；新增 `compiler/tests/sema/spin_template_tests.ts`（覆盖正反例矩阵、跨模块、`.spun/` 磁盘生命周期、三段回指 `--ai-json`、6 刀撤回变异夹具）及 `c99_diff.ts` `G8:spin_template` 64/32 位双后端差分。

### 2.2 不改什么（严格物理边界红线）
- **严禁触碰并行批 `B-20261215-fvm-5` 专用文件**：`compiler/src/fv/{types,vir,loop_cut,vcgen,smt_emit,solver_proc,index}.ts`、`compiler/tests/fv/**`、`docs/design/tools/fv_hardening_and_contract_audit_design.md`；
- **严禁触碰**：`library/**`、`formal/**`、`compiler/tools/regress.ts`、`compiler/tools/regress_schedule.ts`、`docs/design/specs/tests/regression_catalog.md`、`docs/design/archive/**`、全局 `docs/tests/fuzz_seeds.json`；
- **不抢跑后置特性**：继续维持 `@spin dsl`（`E0105`）、`spin.feature(...)`（`E0109`）、`@spin if` 内 `sizeof`/`alignof`/`typeid`（`E0109`）、预解析跨模块常量/函数（`E0109`）、`fields_of`/`variants_of`（留待 `P-16 v2.2`）、`<...T>` 用户变参包（`E0117`，留待 `P-29b v1.2`）。

---

## 3. 全链路触点扫描矩阵（对照 `compiler_architecture_guide.md §1`）

### 3.1 实际检索目录与命令（供验收线同口径复核）
1. `@spin` 相关源码：`rg -l "spin|Spin|MetaIdent|E0355" compiler/src/`
2. `SpinFnDecl` 全仓命中：`rg -n "SpinFnDecl" compiler/ tools/`
3. `Stmt` 穷尽分派全集：`rg -n 'case "YieldStmt"' compiler/src/`
4. `Expr` 穷尽分派全集：`rg -n 'case "InterpStringExpr"' compiler/src/`
5. `FnDecl` 顶层与成员遍历全集：`rg -n 'item\.kind === "FnDecl"|d\.kind === "FnDecl"|m\.kind === "FnDecl"|case "FnDecl"' compiler/src/verify/ compiler/src/backend/`
6. `E0519` 字段可见性与 `W0203` 冗余 `own` 唯一入口：`rg -n "isFieldVisible|checkFieldVisible|canSeeInModule|redundantOwn|W0203" compiler/src/`
7. 全仓 `.jn`/`.jni` 含 `@spin` 或 `$ident`（排除 `docs/design/archive/`）：
   - `rg -l "@spin" --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' .`
   - `rg -l '\$[A-Za-z_]' --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' .`

### 3.2 逐阶段触点矩阵（每个检索命中文件均标注“改 / 不改，因为…”）

| 流水线阶段 | 文件 | 处置 | 理由 / 具体改动 |
| :--- | :--- | :---: | :--- |
| **0. 规范与生成物** | `docs/design/specs/reference/{19,05,14,15,16}_*.md`、`proposal/spin_metaprogramming_proposal.md`、`proposal/README.md` | **改** | 按 §2.1 更新规范并运行 `grammar-sync`、`diag-sync`、`attr-sync` |
| | `compiler/src/grammar/{jenny_grammar.spec.ts,ebnf_sync.ts,production_probes.ts}`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts`、`compiler/src/diagnostics/registry.gen.ts`、`compiler/src/attributes/registry.gen.ts` | **改** | 生成物由 `*-sync` 生成；`ebnf_sync.ts:179-181` 清理过时 `SpinDecl`/`SpinExpr`/`SpinIfExpr` deferred 条目；`production_probes.ts` 补 `SpinFnDecl` / `SpinErrorStmt` / `MetaIdent` 探针 |
| | `compiler/src/sema/builtin_sync.ts`、`builtins*.gen.ts` | **不改** | 本单不新增内建类型/方法；`FnDecl.isSpin?`/`spunOrigin?` 为可选字段，不触碰 `builtins_ast.gen.ts` |
| **1. 前端词法/解析/AST/门禁** | `compiler/src/frontend/lexer.ts` | **改** | 新增 `TokenKind = "meta_ident"` 与 `LexOptions { spunMode?: boolean }`；用户态识别 `$ident` 为 `meta_ident` 并拒标识符内 `$`（`E0105`）；`.spun` 内部态允许标识符中含 `$` |
| | `compiler/src/frontend/surface_ast.ts`、`compiler/src/core/ast.ts` | **改** | `FnDecl` 增 `isSpin?: boolean` 与 `spunOrigin?: SpunFnOrigin`（`spunOrigin` 加入 `NON_CHILD_KEYS`），移除平行 `SpinFnDecl`；新增 `SpinErrorStmt` 与 `MetaIdentExpr` |
| | `compiler/src/core/lower.ts` | **不改** | 通用 `copyFields` 已按 `NON_CHILD_KEYS` 自动透传 `isSpin`、`spunOrigin`、`SpinErrorStmt`、`MetaIdentExpr` |
| | `compiler/src/core/const_val.ts` | **不改** | 常量值表示已完备，`@spin for` 区间端点复用现有整型 `ConstVal` |
| | `compiler/src/core/safe_scope.ts` | **改** | 跳过 `fn.isSpin === true` 模板原体（避免未展开模板误报 `W0307`），移除旧 `SpinFnDecl` 分支；`.spun` 具体实例正常收集 `@safe` |
| | `compiler/src/frontend/rd_parser.ts` | **改** | `parseFnDecl` 支持 `isSpin`（含 `.jni` 无体 / `.jn` 必有体校验）；`parseStmt` 解析 `@spin error("literal")`；`parsePrimary` 支持 `meta_ident` → `MetaIdentExpr`；`parseTokens` 透传 `spunMode` 入口 `lex` |
| | `compiler/src/syntax/spin_meta/index.ts` | **改** | `parseSpinDecl` 调 `p.parseFnDecl(..., isSpin=true)`；`@spin for` 强制首绑定 `meta_ident` 并拒双绑定（`E0105`）；移除 `SpinFnDecl` 与 `SpinExpr(for)` 的 `E0109` 门禁；`covers` 补 `SpinFnDecl` / `SpinErrorStmt` |
| | `compiler/src/syntax/core_decl/index.ts` | **改** | `parseImplDecl` 允许固有 `impl` 写 `[attrs] [vis] @spin fn`、`impl Trait` 报 `E0105`；`parseTraitDecl`/`parseMemberFn` 拦截 `trait` 内 `@spin fn` 报 `E0105` |
| | `compiler/src/syntax/core_stmt/index.ts` | **改** | `@safe`/`@trusted` 语句级附着继续拒绝 `SpinErrorStmt`（非 6 类简单语句，自动沿现有白名单拒收，核查行 55） |
| | `compiler/src/frontend/ast_printer.ts` | **改** | 打印 `FnDecl(isSpin)`、`SpinErrorStmt`、`MetaIdentExpr`、`SpinExpr(for)`（带 `$`）；移除旧 `SpinFnDecl` 分支 |
| | `compiler/src/frontend/feature_gate.ts` | **不改** | 纯数据驱动，删除 `spin_meta/index.ts` 中 2 条规则即自动放开 |
| | `compiler/src/frontend/blueprint_signature.ts` | **改** | `fnDiffs` 补 `(bf.isSpin === true) !== (mf.isSpin === true)` 比较报 `E0114`（与 `isConst`/`isIter` 同处，4 行） |
| **2. 诊断、CLI 与包调度** | `compiler/src/diagnostics/sema_diag.ts` | **改** | 新增 `RelatedSpan` 接口与 `SemaDiagnostic.related?: readonly RelatedSpan[]` |
| | `compiler/src/check_file.ts` | **改** | `CliDiagnostic` 透传 `related`；`recordSemaDiag` 消费 `CheckReport.spunFiles` 内存行表渲染 `.spun` 源码行；`prepareCheckedCoreProgram` / `runFrontendCore` 接收 `emitSpunToDisk` 与 `CheckReport.wovenFile`/`wovenCore`；`.jni` 蓝图调升级后 `checkSpinInBlueprint` |
| | `compiler/src/jenny_cli.ts` | **改** | `printDiagnostics` 渲染三段式 `related` 位置；`--ai-json` 输出 `related` 字段；新增 `--emit-spun`/`--no-emit-spun` 选项（`build` 默认写盘、`check`/`run`/`test` 默认内存且支持 `--emit-spun`）；`cmdRun` 复用检查后编织好的 AST 送入 `load`/`generateJs` 且 `--all` 排除 `isSpin`/`spunOrigin` 函数 |
| | `compiler/src/jenny.ts` | **不改** | 薄入口转发 `jenny_cli.ts` |
| | `compiler/src/module/package.ts` | **改** | 调升级后 `checkSpinInBlueprint`；`checkOrphanImpls` 跳过纯 `.spun` 内部辅助 `impl` 块；`mergePairedAst` 因 `@spin fn` 统一为 `FnDecl` 天然支持配对合并，无需平行分支 |
| **3. 语义核心与纺纱管线** | `compiler/src/sema/spin_prune.ts` | **改** | 升级 `checkSpinIfInBlueprint` → `checkSpinInBlueprint`（一并拦 `.jni` `@spin for` / `@spin error` / 带体 `@spin fn`）；保留 `@spin fn` 体内 `T`/`$` 依赖的 `@spin if`、`@spin for`、`@spin error`；在普通函数内展开常量区间 `@spin for` 并对 live `SpinErrorStmt` 报 `E0356`；更新 `assertNoUnprunedSpinIf`（跳过 `isSpin === true` 原体，断言普通函数无残留 `@spin for` / `MetaIdentExpr` / `SpinErrorStmt`） |
| | `compiler/src/sema/spin_weaver.ts`（**新增**） | **改** | 五步管线第 4 步核心模块（零模块级可变状态，过 `E37`）：① 待纺队列收集（调用点 + 函数作值点 + 固有 `impl` 方法）；② 跨模块模板体定位与自由名 `__jn_mod$<enc>.<name>` 绝对限定重写 + 跨模块冲突局部名 α 重命名；③ `SpinIterable` 展开（`lo..hi`/`lo..=hi`、`if true { ... }` 块作用域）；④ `@spin if`（`T is ConcreteType`/`T is AnyTrait`/10 谓词/`spin.*`/`const`/`$k`）与 `@spin error`（`E0356` 三段回指）；⑤ 严格单射符号编码 `__jn_spin$...` + 确定性排序 + 三重防膨胀上限（`32`/`256`/`1024`/`65536`）+ `W0203` 豁免点收集；⑥ `CacheKey` 计算与原子落盘/自动清理；⑦ `.spun` 模式二次解析与调用点/作值点重绑 |
| | `compiler/src/sema/check.ts` | **改** | 接入五步单向管线：Step 3 `decl_check` → Step 4 `weaveSpinTemplates`（迭代至不动点、重解析合并后重新定型）→ `W0309` 包/模块未实例化 `pub @spin fn` 告警 → Step 5 `ty_coverage` / `ownership` / `inferEffects`（基于含 `.spun` 实例的包视图）→ `attachSpunRelatedSpans` 统一挂载三段回指；`CheckReport` 返回 `wovenFile`/`wovenCore`/`spunFiles` |
| | `compiler/src/sema/const_eval.ts`、`const_eval_builtins.ts` | **改** | `const_eval.ts` 两个 `Expr` switch 补 `case "MetaIdentExpr":` 失败关闭；`const_eval_builtins.ts` **不改**（不涉及新内建） |
| | `compiler/src/sema/type_subst.ts` | **改** | `Expr` 与 `Stmt` 替换递归补 `MetaIdentExpr`、`SpinErrorStmt`（并跳过/透传） |
| | `compiler/src/sema/predicates.ts`、`target_config.ts`、`drop_eff.ts` | **不改** | `predicates.ts` 10 项谓词接口直接复用；`target_config.ts` `TargetConfig` 直接作为 `CacheKey` 输入；`drop_eff.ts` 只看类型 |
| **4. 名字解析与静态验证** | `compiler/src/resolve/module_paths.ts` | **改** | `ModulePaths.resolve` 识别 `.spun` 专用 `__jn_mod$<enc>` 绝对模块前缀（经 `decodeSpunModKey` 查 `byKey` / `thisFile`，零依赖调用方 `import`） |
| | `compiler/src/resolve/resolver.ts` | **改** | ① 识别 `__jn_mod$...` 根段直接走 `paths.resolve`；② 跟踪 `@spin for $k` 的 `metaVars` 栈（同层嵌套同名 `$k` 报 `E0316`，悬空 `MetaIdentExpr` 报 `E0344`）；③ `SpinErrorStmt` 节点遍历；④ `@spin fn` 内 `@spin if T is <ConcreteType|AnyTrait>` 正确解析并写 `declKey`（未声明报 `E0347`）；⑤ 移除旧 `SpinFnDecl` 联合分支 |
| | `compiler/src/verify/decl_check/{codes,context,decl_rules,decl_index,call_sig,check,synth,solver,bounds,ctfe,unprovable,type_utils}.ts` | **改** | `codes.ts` 补 `E0356`/`E0521`/`W0309` 常量与 `FIX`；`context.ts` `dc.state` 增 `fieldVisModKey?: string` 与 `inSpinFn?: boolean`，`isFieldVisible` 读取 `dc.state.fieldVisModKey ?? dc.in.curModKey`；`decl_rules.ts` 实装拍板 8A 最低检查（`T`-free 部分定型 + `@spin for` `break`/`continue` 屏障 `E0355` + `pub`/`pkg @spin fn` 定义处私有引用预检 `E0521`），对 `.spun` 实例进入 `visitFn` 切换 `fieldVisModKey = d.spunOrigin.defModKey`，`checkPackageImplOverlap` 跳过纯 `.spun` 辅助 `impl`；`call_sig.ts` / `unprovable.ts` / `check.ts` 拦截普通泛型传未具体化 `U` 给 `@spin fn` 报 `E0344` 并为 0 参/泛型 `@spin fn` 函数作值点记 `inst`；`ctfe.ts`/`check.ts`/`synth.ts`/`type_utils.ts` 补 `SpinErrorStmt` / `MetaIdentExpr` 失败关闭分支；`decl_index.ts` 与 `solver.ts`/`bounds.ts` 核对 `isSpin` 签名索引无需平行表 |
| | `compiler/src/verify/ty_coverage.ts` | **改** | 跳过 `FnDecl(isSpin === true)` 模板原体，对 `.spun` 具体 `FnDecl` 100% 校验 |
| | `compiler/src/verify/borrow_cfg/{ir,build}.ts`、`compiler/src/verify/ownership/{context,move,flow}.ts` | **改** | `BcFn` 增 `w0203ExemptSpans?: ReadonlySet<string>`；`borrow_cfg/build.ts` 跳过 `FnDecl(isSpin === true)`、补 `SpinErrorStmt`/`MetaIdentExpr` 失败关闭、`BcFn` 透传 `fn.spunOrigin?.w0203ExemptSpans`；`ownership/move.ts:redundantOwn` 命中 `w0203ExemptSpans` 时仍返回 `true`（按复制处理）但静默 `W0203`；`ownership/flow.ts` & `context.ts` 仅核对不改语义 |
| | `compiler/src/verify/effect_inferencer.ts` | **改** | `collectNodes` 跳过 `FnDecl(isSpin === true)` 并支持传入入口/依赖编织后 AST 覆盖表；`scanNode` 识别 `__jn_mod$<enc>.<name>` 调用边，确保 `.spun` 内引入 `IO` 等效果准确触发 `E0204`；`Stmt`/`Expr` 补 `SpinErrorStmt`/`MetaIdentExpr` 分支 |
| | `compiler/src/verify/{bounds_prover,spec_purity,syntax_checker}.ts`、`verify/ffi/unsafe_boundary.ts`、`verify/gc/gc_cycle_graph.ts` | **改** | 统一跳过 `FnDecl(isSpin === true)` 模板原体，并在对应 `Stmt`/`Expr` switch 补 `SpinErrorStmt`/`MetaIdentExpr` 失败关闭分支；`syntax_checker.ts` 因统一 `FnDecl` 自动支持 `.jni`/`.jn` `E0104`/`E0108`/`E0118`（仅核对 `checkMissingEnsures` 对模板原体 `mut self` 的处理） |
| **5. 共用降级与双后端** | `compiler/src/backend/lower/{mono,cleanup,gc_roots,gc_guards,iter_inline}.ts` | **改** | 统一跳过 `FnDecl(isSpin === true)`；`Stmt`/`Expr` switch 补 `SpinErrorStmt`/`MetaIdentExpr` 抛 `LowerUnsupportedError` 失败关闭；`mono.ts` 识别 `__jn_mod$<enc>.<name>` 静态路径（按 `declKey`）并为 `fn.spunOrigin !== undefined` 使用 `pkgModKey: "<spun>"` 做确定性单射符号改名 |
| | `compiler/src/backend/js/{gen,run,arena_elide}.ts` | **改** | `gen.ts` 跳过 `FnDecl(isSpin === true)`、识别 `__jn_mod$<enc>.<name>` 静态模块路径、补 `SpinErrorStmt`/`MetaIdentExpr` `unr(...)` 失败关闭；`arena_elide.ts` 补 `SpinErrorStmt`/`MetaIdentExpr` 分支；`run.ts` 仅当测试调用 `load` 时透传已编织 AST |
| | `compiler/src/backend/c99/{context,emit_expr,emit_stmt,emit_modules,emit_call,emit_agg}.ts` | **改** | `context.ts`：`isExternalFn(inst)` 首行对 `inst.decl.spunOrigin !== undefined` 恒返回 `false`（拍板 9A / F.4 #1：一律发射 C99 `static` 内部链接，不入 `.h`），移除旧 `SpinFnDecl` 分支并跳过 `isSpin === true`；`emit_modules.ts` 单文件 `cSource` 视图对同符号 `static` `.spun` 去重；`emit_expr`/`emit_stmt`/`emit_call`/`emit_agg` 补 `SpinErrorStmt`/`MetaIdentExpr` 失败关闭与 `__jn_mod$<enc>.<name>` `declKey` 解析 |
| | `compiler/src/backend/c99/{emit_const,emit_decl}.ts` | **不改** | `emit_const` 仅处理已折叠常量；`emit_decl` 经 `isExternalFn` 自动归入 `privateFwdDecls`（`static`） |
| **6. `fv/` 最小失败关闭（严守 `FVM-5` 边界）** | `compiler/src/fv/vir_lower.ts` | **改（≤ 4 行）** | 仅在两处 `Expr` switch（`:1406, :1845`）补 `case "MetaIdentExpr":`、两处 `Stmt` switch（`:1733, :2067`）补 `case "SpinErrorStmt":`，均抛 `FV_UNSUPPORTED_CONSTRUCT` |
| | `compiler/src/fv/call_graph.ts` | **改（≤ 3 行）** | 仅在 `scanExprFacts`（`:228`）补 `case "MetaIdentExpr": return;`、`scanStmtFacts`（`:273`）补 `case "SpinErrorStmt": return;` |
| | `compiler/src/fv/{types,vir,loop_cut,vcgen,smt_emit,solver_proc,index}.ts`、`compiler/tests/fv/**` | **不改** | 并行批 `B-20261215-fvm-5` 专用，物理 0 触碰 |
| **7. 工具与测试** | `compiler/tools/c99_diff.ts` | **改** | `diffSingleFileAllFns` 过滤 `zeroFns` 排除 `isSpin`/`spunOrigin` 函数；`runJrtStructuredAllFns` 复用已编织 AST；新增 `G8:spin_template` 64/32 位双后端差分套件（含跨模块多点实例化） |
| | `compiler/tests/c1_gate/run_tests.ts`、`tests/sema/spin_if_tests.ts`、`tests/parser/coverage_table.ts`、`tests/diagnostics/run_tests.ts`、`tests/grammar/run_tests.ts`、`tests/spec_corpus/E0109/E0109-N18..N21.jn` | **改** | 更新门禁测试、语法探针（`@spin for $i` / `@spin error`）、诊断快照计数（163→166，129→132）及 `E0109-N18..N21` 迁移 |
| | `compiler/tests/sema/spin_template_tests.ts`（**新增**）+ `compiler/tests/spec_corpus/{E0356,E0521,W0309,...}` | **改** | 新增全维正反例矩阵、`.spun/` 磁盘生命周期、三段回指与 6 刀撤回变异验证用例 |

**零平行状态表确认（`E37`）**：
- `sema/spin_weaver.ts` **零模块级可变状态**（所有待纺队列、实例表、深度栈、符号去重表、行映射表全部挂在单次 `weaveSpinTemplates(...)` 局部上下文对象内）；
- `state_reset.ts` 无需新增复位条目；`E37` `state_guard.ts` 保持 0 漂移。

---

## 4. 交接单 §3 四项强制架构详设

### 4.1 五步单向管线精确落点、双后端透传与 `.spun/` 落盘边界（§3 #1）

```text
[Step 1] lex(src, file) -> parseTokens -> Surface ModuleFile
         - 用户模式禁标识符内 `$`；`$`+Ident 为 meta_ident；@spin fn 统一产 FnDecl(isSpin: true)
[Step 2] checkSpinInBlueprint(.jni) / pruneSpinModule(.jn)
         - 裁第一类静态/平台 @spin if；普通函数展开常量区间 @spin for 并触发 live @spin error (E0356)
         - 保留 @spin fn 体内 T/$ 依赖 @spin if、@spin for、@spin error
[Step 3] resolveModule(core, ...) -> checkDeclRulesWithIndex(core, ...)
         - @spin fn 按签名入 DeclIndex，调用点 & 函数作值点（含固有 impl 方法）经 instantiateSig 定型
         - 拍板 8A 模板定义处最低检查：名字解析 E0347、T-free 部分定型、break 屏障 E0355、私有引用 E0521
         - 普通泛型 fn<U> 传未具体化 U 给 @spin fn 报 E0344
[Step 4] weaveSpinTemplates(core, ...) [sema/spin_weaver.ts, 位于 decl_check 后、ty_coverage/ownership 前]
         - 收集待纺队列（调用点 + 函数作值点）；跨模块模板从 dep.implFile 取已 resolve AST
         - 迭代展开至不动点（深度 <= 32，单次 @spin for <= 256，单模块实例 <= 1024，Token <= 65536）
         - 按 (template_decl_order, canonical_type_key_lex_order) 排序 -> printModule 产格式化 .spun 源码
         - 计算 CacheKey（含编译器版本、目标三元组/字长、有效 gc_policy、spin.profile、模板 AST 哈希、传递 const fn 哈希、规范类型实参键）
         - 若 emitSpunToDisk === true：缺失或 SHA-256 不符时原子写盘 .spun/<mod>.spun.jn；0 实例时清理陈旧文件
         - 以 lex(..., { spunMode: true }) 二次解析 .spun -> 合并至重绑后的干净主模块 AST -> 一次 resolve + decl_check（每个节点仅写一次 ty，E36 100% 守恒）
         - 包/模块末检查未实例化 pub @spin fn -> 发 W0309
[Step 5] assertTyCoverage(E36) -> buildBorrowCfg -> checkOwnership(精确 FlowImpl, E0201/E0207, 豁免 W0203)
         -> inferEffects(含 .spun 视图, E0204) -> bounds/gc/ffi/spec_purity
         -> attachSpunRelatedSpans(统一三段式回指)
         -> CheckReport{ wovenFile, wovenCore, spunFiles } 透传至 C99 (prepareCheckedCoreProgram) 与 jrt (cmdRun/c99_diff)
```

**`.spun/` 磁盘写入边界（零仓库污染 + 完整磁盘生命周期可测）**：
- **进程内 API 默认纯内存（`emitSpunToDisk = false`）**：`checkModule`、`checkModuleReport`、`frontendRun`、`prepareCheckedCoreProgram` 默认只在内存中构造 `.spun/<mod>.spun.jn` 文本与虚拟路径（保存在 `CheckReport.spunFiles` 供诊断行渲染），**确保 `spec_corpus`、`regress`、`E16x`、`impact_scan`、`c99_diff`、`fuzz` 永不向仓库目录写入残留 `.spun/` 文件**；
- **CLI 与显式落盘模式（`emitSpunToDisk = true`）**：
  - `jenny build` 默认开启落盘（可用 `--no-emit-spun` 关闭）；
  - `jenny check` / `jenny run` / `jenny test` 支持显式 `--emit-spun` 开启落盘（默认 `false`，防止 `E16x` 调 `jenny check <spec_corpus_file> --ai-json` 并发写盘污染语料目录）；
  - `sema/spin_weaver.ts` 导出独立可测的落盘同步逻辑，在临时目录中完整测试：首次生成、确定性字节稳定、`CacheKey` 随 `gc_policy`/`spin.profile`/模板/传递 `const fn`/实参变化失效、手改自动原子覆盖、实例归零自动删除陈旧文件。

### 4.2 附录 F.6 五项共享契约实现方案（§3 #2）

1. **F.6 #1：自由名字定义处绝对限定打印与反解析（不被调用方同名声明或缺失 `import` 破坏）**：
   - 模板在定义模块 `M_def` 经 `resolveModule` 绑定后，每个自由引用均带确定 `declKey = <targetModKey>:<name>`（含 `M_def` 自身符号及 `M_def` 导入的依赖符号如 `std.mem.take`）；
   - 当 `targetModKey !== callerModKey` 且非全局内建 prelude 时，纺纱器将其打印为 `.spun` 专用绝对限定路径 **`__jn_mod$<enc(targetModKey)>.<name>`**（`<enc>` 使用可逆单射编码，仅含 `[A-Za-z0-9_]`，不含 `$`）；
   - `ModulePaths.resolve` 与 `resolver.ts` 识别以 `__jn_mod$` 开头的首段，反解码得精确 `targetModKey` 并在 `loaded` 模块表中直接定位成员（不查调用方 `import` 表、不参与调用方短名歧义）；`effect_inferencer`、`mono.ts`、`gen.ts`、`c99` 均按 `declKey` 消费；
   - **跨模块局部名防 `E0316` 冲突**：若跨模块模板的形参名或局部变量名与调用方模块顶层声明同名，纺纱器在 `.spun` 中将该局部绑定及其引用（含 `requires`/`ensures`）一致性 α 重命名为 `<name>$s<id>`（合法 `.spun` 标识符），杜绝误报 `E0316`。
2. **§3.5 #3：跨模块模板体对实参字段按定义模块判 `E0519`**：
   - 每个 `.spun` 实例 `FnDecl` 携带元数据 `spunOrigin: SpunFnOrigin`（在 `NON_CHILD_KEYS` 中，记录 `defModKey: string`）；
   - `decl_check/context.ts` 的 `dc.state` 新增 `fieldVisModKey?: string`；`decl_rules.ts:visitFn` 进入带 `spunOrigin` 的函数体时设 `dc.state.fieldVisModKey = d.spunOrigin.defModKey`（`try/finally` 还原，自然覆盖函数体内嵌套闭包）；
   - 唯一字段可见性出口 `context.ts:isFieldVisible` 改为 `canSeeInModule(field.vis, defModKey, dc.state.fieldVisModKey ?? dc.in.curModKey)`，一次性覆盖 `R05 §1.1` 全部 7 类字段访问站点。
3. **F.6 #2：展开节点 `W0203` 豁免标记**：
   - 纺纱器在展开模板 AST 时，记录源自“模板源层含类型形参 `T` 或 `$k` 的 `own` 位置”（`OwnExpr`、`CallArg(mode:"own")`、`ValStmt`/`Pattern` `own`、`ReturnStmt` `own`）在 `.spun` 文本中的精确位置键集合 `w0203ExemptSpans: ReadonlySet<string>`，随 `spunOrigin` 挂入 `BcFn.w0203ExemptSpans`；
   - 唯一 `W0203` 发射点 `verify/ownership/move.ts:redundantOwn` 仍对 `TrivialCopy`/视图/临时值返回 `true`（维持按值复制语义），但在 `span` 命中 `ctx.fn.w0203ExemptSpans` 时静默不发 `W0203`；模板源层对具体非 `T` 标量写的冗余 `own` 仍正常告警。
4. **F.6 #3 & 拍板 9A：严格单射编码与 C99 `static` 内部链接**：
   - 编码函数 `encodeSpunSymbol(tplModKey, ownerTypeKey, tplName, canonicalTypeKeys)`：
     - 段内可逆转义 `encodeInjSeg(s)`：`[A-Za-z0-9]` 原样，`_` → `__`，其余 UTF-16 码元 → `_x<4hex>_`（绝不含 `$`）；
     - 拼接：`__jn_spin$${enc(tplModKey)}$${enc(ownerTypeKey)}$${enc(tplName)}$${arity}$${enc(t0)}$...`；
     - 严格单射可逆：`A_B`（`$1$A__B`）与 `(A, B)`（`$2$A$B`）、0 元空包（`$0`）数学上永不碰撞；若内部意外重名直接抛 ICE；
   - **固有 `impl` `@spin fn` 归属**：在 `.spun` 中以 `impl ConcreteSelf { fn __jn_spin$...(self, ...) }` 形态生成，100% 保留 `self` 接收者自动脱壳（`E0216` 例外）、`mut`/`own self` 与 `requires`/`ensures` 契约，且 `checkOrphanImpls`/`checkPackageImplOverlap` 跳过纯 `.spun` 辅助 `impl`；
   - **C99 `static` 内部链接**：`backend/lower/mono.ts` 对 `fn.spunOrigin !== undefined` 传 `pkgModKey: "<spun>"` 给 `mangleSymbol`（所有调用方模块为同一 `(模板, 类型)` 生成相同合法 C 标识符，转义 `$` 为 `u24_`），`backend/c99/context.ts:isExternalFn` 首行判定 `if (inst.decl.spunOrigin !== undefined) return false;` 强制全部 `.spun` 实例为 `static`（不入 `<mod>.h`，多 TU 零符号冲突；撤回此判定将立刻在多模块链接时暴露 `multiple definition` 符号冲突）。
5. **F.6 #4 & #5：`SpinIterable` 扩展接口与 `@spin error("literal")`**：
   - `sema/spin_weaver.ts` 定义可扩展 `SpinIterable` 抽象（`resolveSpinIterable(expr, ctx): SpinIterableSpec`），本单实现 `int_range`（`lo..hi` / `lo..=hi`，仅单绑定，双绑定解析期报 `E0105`），后续 `P-16`（`fields_of`/`variants_of`）与 `P-29b`（`pack`/`pack_types`）直接注册新 `SpinIterableSpec` 变体，零平行展开器；
   - `@spin error("literal")` 解析为 `SpinErrorStmt`（归入 `Stmt`），普通函数死分支与模板未选中分支静默裁剪；命中选中分支时中止该实例展开，发 `E0356_SPIN_USER_ERROR` 并附三段回指（主位置 `@spin error` / `.spun`，关联位置为模板源行 + 调用点与类型绑定）。

### 4.3 新增 AST 节点与 `compiler/src/fv/` 最小影响核查（§3 #3）

1. **`core/ast.ts` 与 `surface_ast.ts` 变更清单**：
   - **新增语句节点 `SpinErrorStmt`**：`{ readonly kind: "SpinErrorStmt"; readonly message: string; readonly span: SourceSpan }`（纳入 `Stmt` 联合）；
   - **新增表达式节点 `MetaIdentExpr`**：`{ readonly kind: "MetaIdentExpr"; readonly name: string; readonly span: SourceSpan }`（纳入 `Expr` 联合）；
   - **合并 `SpinFnDecl` → `FnDecl`**：在 `FnDecl` 新增可选字段 `readonly isSpin?: boolean` 与 `readonly spunOrigin?: SpunFnOrigin`（`spunOrigin` 加入 `NON_CHILD_KEYS`），移除旧 `SpinFnDecl` 平行类型；
2. **`compiler/src/fv/` 精确改动行数（零触碰 `FVM-5` 专用文件）**：
   - `compiler/src/fv/vir_lower.ts`：**仅 4 行**——`:1406` 与 `:1845` 两处 `Expr` 穷尽 `switch` 各加 1 行 `case "MetaIdentExpr":`（并入现有 `FV_UNSUPPORTED_CONSTRUCT` 分支）；`:1733` 与 `:2067` 两处 `Stmt` 穷尽 `switch` 各加 1 行 `case "SpinErrorStmt":`（并入现有 `FV_UNSUPPORTED_CONSTRUCT` 分支）；
   - `compiler/src/fv/call_graph.ts`：**仅 3 行**——`:228` `scanExprFacts` 加 `case "MetaIdentExpr": return;`、`:273` `scanStmtFacts` 加 `case "SpinErrorStmt": return;`；
   - `fv/{types,vir,loop_cut,vcgen,smt_emit,solver_proc,index}.ts` 与 `compiler/tests/fv/**`：**0 行改动**。

### 4.4 诊断码号核验、三段式 `--ai-json` 结构与历史 `E0109` 语料迁移（§3 #4）

1. **`R15 §2` 新码号核验（实查 `15_diagnostics_registry.md` 与 `registry.gen.ts`）**：
   - `E03xx` 当前最大号 `E0355_SPIN_EVAL_ERROR` → **`E0356_SPIN_USER_ERROR`** 空闲 ✅；
   - `E05xx` 当前最大号 `E0520_GC_FORBIDDEN_BY_POLICY` → **`E0521_SPIN_TEMPLATE_PRIVATE_REF`** 空闲 ✅；
   - `W03xx` 当前最大号 `W0308_GC_POTENTIAL_STRONG_CYCLE` → **`W0309_UNINSTANTIATED_PUB_SPIN_FN`** 空闲 ✅（`@safe` 不可消）。
2. **三段式诊断回指在 `--ai-json` 的字段结构（向后兼容）**：
   - 普通诊断无 `related` 字段（保持既有 `--ai-json` 输出零漂移）；
   - `.spun` 实例内诊断及 `E0356` 在 `diagnostics[]` / `pairedDiagnostics[]` 项中附加可选 `related` 数组：
     ```json
     "related": [
       { "label": "模板源位置（@spin fn <name>）", "span": { "file": "...", "startLine": 12, "startCol": 5, "endLine": 12, "endCol": 17 } },
       { "label": "实例化调用点（T = heap Boxed）", "span": { "file": "...", "startLine": 20, "startCol": 5, "endLine": 20, "endCol": 28 }, "typeBindings": { "T": "heap Boxed" } }
     ]
     ```
3. **`W0309` 判定范围（单文件 / 配对 `.jni` / 多模块包）**：
   - 对被检模块中声明的每个 `pub @spin fn`（含顶层与固有 `impl` 方法），统计其在本模块 `.jn`、配对 `.jni` `jenny_test` 以及同包其余模块中的实例化集合；集合为空时发 1 条 `W0309_UNINSTANTIATED_PUB_SPIN_FN`（仅限 `vis === "pub"`，私有与 `pkg` 模板不发；外部依赖包的 `pub @spin fn` 不在调用方报 `W0309`）。
4. **既有 `spec_corpus` `E0109` 迁移清单（4 个文件）**：
   - `compiler/tests/spec_corpus/E0109/E0109-N18.jn`（原 `pub @spin fn exported_add`）→ 迁移为 `@spin if typeid<i64>() == 0` 门禁反例；
   - `compiler/tests/spec_corpus/E0109/E0109-N19.jn`（原 `@spin fn id_tpl<T>`）→ 迁移为 `@spin if alignof<T>() == 8`（泛型内 `alignof`）门禁反例；
   - `compiler/tests/spec_corpus/E0109/E0109-N20.jn`（原 `@spin for i in 0..4`）→ 迁移为 `@spin if spin.feature("avx2")`（语句位）门禁反例；
   - `compiler/tests/spec_corpus/E0109/E0109-N21.jn`（原 `pub @spin fn tmpl<T>`）→ 迁移为 `async fn` 或顶层 `@spin if spin.feature("simd")` 门禁反例。
   - （以上 4 个文件因内容变更，在 `impact_scan` 中归入“内容已改”而非 `expected_*`。）

---

## 5. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 阶段 | 必守失败关闭规则 | 触发诊断 / 异常 |
| :--- | :--- | :--- | :--- |
| **FC-1** | 词法 `lexer.ts` | 用户模式（`spunMode = false`）严禁标识符内含 `$`（如 `__jn_spin$foo`）及孤立 `$`；仅允许 `$`+`Ident` 产出 `meta_ident` | `E0105_JN/JNI_PARSE_ERROR` |
| **FC-2** | 解析 `rd_parser.ts` / `spin_meta` / `core_decl` | `@spin for` 缺 `$` 或双绑定 `, $b`；`trait` / `impl Trait` 内写 `@spin fn`；`@spin error` 实参非双引号 `StringLit`（含 `RawStringLit`/表达式）或用于表达式位；`.jn` 缺体 `@spin fn`、`.jni` 带体 `@spin fn` | `E0105_JN/JNI_PARSE_ERROR` |
| **FC-3** | 蓝图禁令 `spin_prune.ts:checkSpinInBlueprint` | `.jni` 蓝图任何围栏出现 `@spin if`、`@spin for`、`@spin error`、`const {}` 或带体 `@spin fn`/`const fn` | `E0105_JNI_PARSE_ERROR` |
| **FC-4** | 预解析裁剪 `spin_prune.ts` + `assertNoUnprunedSpinIf` | 非 `@spin fn` 函数中不得残留未展开 `@spin for`、悬空 `MetaIdentExpr` 或未裁剪静态 `@spin if`；普通函数 live `SpinErrorStmt` 报 `E0356` | `E0356` / 内部断言异常 |
| **FC-5** | 名字解析 `resolver.ts` + `module_paths.ts` | 嵌套 `@spin for` 同名 `$k` 遮蔽报 `E0316`；`@spin for` 外悬空 `MetaIdentExpr` 报 `E0344`；`@spin fn` 定义处未声明自由名（含 `@spin if T is Unknown`）报 `E0347`；`__jn_mod$<enc>` 反解码失败或目标模块/成员缺失失败关闭报错 | `E0316` / `E0344` / `E0347` |
| **FC-6** | 定义处安全屏障与自包含 `decl_rules.ts` | `@spin for` 体内直接 `break`/`continue` 或带标签跳出外层循环报 `E0355`（内层独立运行期 `while`/`for` 无标签 `break`/`continue` 合法）；`pub @spin fn` 引非 `pub` 项、`pkg @spin fn` 引私有项报 `E0521` | `E0355` / `E0521` |
| **FC-7** | 普通泛型禁转发 `call_sig.ts` / `unprovable.ts` | 普通运行期泛型 `fn<U>`（直接调用或函数作值）以含未具体化 `U`（或常量泛型 `N`）实参调用 `@spin fn` | `E0344_NON_CONST_EXPR` |
| **FC-8** | 纺纱防膨胀上限与单射守卫 `spin_weaver.ts` | `depth > 32`、单次 `@spin for` 迭代 `> 256`、单模块 `.spun` 实例数 `> 1024`、产出 Token `> 65536` 立即中止并打印膨胀链；`@spin for` 非常量端点报 `E0344`；`.spun` 内部意外符号冲突直接抛 ICE | `E0355` / `E0344` / ICE |
| **FC-9** | 跨模块字段可见性守恒 `decl_check/context.ts` | `.spun` 实例函数内对全部 7 类结构体字段访问站点一律按模板定义模块 `spunOrigin.defModKey` 判定 `isFieldVisible`，严禁借调用方模块身份偷读调用方私有字段 | `E0519_FIELD_NOT_VISIBLE` |
| **FC-10** | `ty_coverage` 与二次定型唯一性 `ty_coverage.ts` | 跳过未展开 `FnDecl(isSpin === true)`；对全部 `.spun` 具体实例 100% 校验 `ty` 覆盖与单次写入不变式（`E36`） | `TyCoverageError` |
| **FC-11** | 所有权、视图逃逸与 `W0203` 豁免 `borrow_cfg` / `ownership` | `.spun` 实例全部参与 `checkOwnership` 产出精确 `FlowImpl`（拦截经 `@spin fn` 返回局部视图 `E0207`、二次移动 `E0201`）；仅对 `w0203ExemptSpans` 静默 `W0203` 且保持按值复制语义；未展开 `SpinErrorStmt`/`MetaIdentExpr` 进 `borrow_cfg` 失败关闭 | `E0201`/`E0207` / 内部断言 |
| **FC-12** | Effect、边界、GC、FFI、规约纯度 | `inferEffects` 纳入 `.spun` 实例与 `__jn_mod$` 调用边拦截 `E0204`；`bounds_prover` / `gc_cycle_graph` / `unsafe_boundary` / `spec_purity` 跳过模板原体、完整检查 `.spun` 实例 | `E0204` / `E0520` / `E0611` / `E0801` |
| **FC-13** | 共用降级与双后端 `lower/*`、`js/*`、`c99/*` | 全部降级与双后端跳过 `FnDecl(isSpin === true)`，遇到残留 `SpinErrorStmt`/`MetaIdentExpr`/`SpinExpr(for)` 显式抛 `LowerUnsupportedError` / `C99CodegenError` / `unr(...)`；C99 对 `spunOrigin !== undefined` 恒判 `isExternalFn === false` 发射 `static` 内部链接 | 失败关闭错误 / `static` 隔离 |
| **FC-14** | 形式化验证前端 `fv/vir_lower.ts`、`fv/call_graph.ts` | 新增 `SpinErrorStmt` / `MetaIdentExpr` 在 `vir_lower.ts` 抛 `FV_UNSUPPORTED_CONSTRUCT`，在 `call_graph.ts` 安全跳过，绝不静默穿透且零触碰 `FVM-5` 专用文件 | `FV_UNSUPPORTED_CONSTRUCT` |

---

## 6. 探针维度、撤回变异与批次 Fuzz 规划

1. **正反例矩阵维度（新增 `compiler/tests/sema/spin_template_tests.ts` + `spec_corpus` + `c99_diff.ts`）**：
   - 核心模板：`@spin fn<T>` 无约束模板、`@spin if T is i32` / `T is MyTrait` / 10 谓词 / `spin.*` / `const` / `$k`、`@spin for $i in 0..4` / `0..=3` / 嵌套循环 / 常量表达式端点、函数作值实例化（`val f: fn(A) -> B = tmpl`）、固有 `impl` `@spin fn` 方法（含 `self` / `mut self` / `own self` 与 `heap` 接收者自动脱壳）、嵌套 `@spin fn` 调 `@spin fn`、配对 `.jni` 无体签名 + `E0114` `@spin` 修饰符不一致；
   - 安全与所有权联动：经 `@spin fn` 返回局部视图报 `E0207`、`.spun` 内二次移动 `heap` 值报 `E0201` 且 `--ai-json` 与文本输出完整三段回指、`.spun` 内引入 `IO` 报 `E0204`；
   - F.6 五项共享契约：调用方缺 `import` 且含同名遮蔽函数与同名局部/模块声明时模板自由名仍准确命中定义模块目标（F.6 #1）；模板内 `own x` 代入 `i64` 不发 `W0203`（F.6 #2）；`A_B` vs `(A, B)` 单射编码零撞名 + 用户源码手写 `__jn_spin$foo` 词法拒报 `E0105`（F.6 #3）；`@spin for $a, $b in 0..4` 与漏 `$` 报 `E0105`（F.6 #4）；`@spin error("reason")` 选中分支报 `E0356` 附三段回指、死分支静默裁剪、普通函数静态 `@spin if` 选中/死分支对照（F.6 #5）；
   - 拍板 8A / §3.5 #3：`pub @spin fn` 引本模块私有函数/类型/常量报 `E0521`、`pkg @spin fn` 引私有报 `E0521` / 引 `pkg` 放行、跨模块模板读调用方私有字段报 `E0519`、模板定义处未声明自由名报 `E0347`、模板定义处 `T`-free 类型错直接报 `E0345`、包/模块内未实例化 `pub @spin fn` 报 `W0309`（补测试实例后消失）、普通泛型 `fn<U>` 调 `@spin fn<T>` 报 `E0344`；
   - 屏障与上限：`@spin for` 直接 `break`/`continue` 与带标签跳外层报 `E0355`（内嵌运行期 `while` 无标签 `break` 合法）、嵌套 `@spin for` 同名 `$k` 报 `E0316`、悬空 `$k` 报 `E0344`、递归繁殖炸弹 `bomb((x, x))` 达深度 32 报 `E0355`、`@spin for $i in 0..300` 超 256 报 `E0355`、`.jni` 写 `@spin fn` 体 / `@spin for` / `@spin error` 报 `E0105`；
   - `.spun/` 磁盘生命周期：确定性排序、手改自动原子覆盖、无实例清理陈旧文件、`CacheKey` 随 `gc_policy` / `spin.profile` / 模板 / 传递 `const fn` 变化失效；
   - `E50` 双后端差分：新增 `G8:spin_template`（`@spin fn<T>` + `@spin for` + 固有 `impl` `@spin fn` + 跨模块多点实例化同 `(模板, 类型)` 在 C99 `static` 下零符号冲突，`jrt` ↔ C99 64/32 位逐字节等价）。
2. **6 刀强制撤回变异（G4 在导出副本上实测）**：
   1. 撤回自由名字绝对限定打印（`__jn_mod$<enc>.<name>`）→ 调用方同名遮蔽/缺 `import` 用例变红；
   2. 撤回跨模块实参字段按定义模块判 `E0519`（`dc.state.fieldVisModKey`）→ 跨模块偷读私有字段用例变红；
   3. 撤回 `MAX_SPIN_INST_DEPTH = 32` 上限拦截 → 递归类型繁殖炸弹用例变红；
   4. 撤回 `@spin for` 禁 `break`/`continue` 屏障 → `p19` 同构反例变红；
   5. 撤回 `pub @spin fn` 定义处 `E0521` 私有引用预检 → 定义处 `E0521` 反例变红；
   6. 撤回 C99 `.spun` 实例 `static` 内部链接（`isExternalFn`）→ 多模块多 TU 同实例化 C 链接报 `multiple definition` 变红。
3. **本批次独立 Fuzz 种子规划（实施 SOP §5 & 协作规范 §4 #6）**：
   - 本批次表：`docs/orchestrator/batches/B-20261215-s3-spin-4/fuzz_seeds.json`（号段 `[1003334000, 1003335000)`，当前 `allocations: []`）；
   - 已与全局 `docs/tests/fuzz_seeds.json`（`historical_used_seeds` 与 `allocations`）去重，**`1003334000` 未被占用**；
   - 实施阶段将在本批次表 `allocations` 末尾追加 `{ "seed": 1003334000, "task_id": "T-20261215-s3-spin-4-spin-fn-for-spun-pipeline", "phase": "IMPLEMENTING", "allocated_at": "..." }` 并运行 `node compiler/tools/fuzz.ts --n 3000 --seed 1003334000 --show 0`，**严禁修改全局 `docs/tests/fuzz_seeds.json`**。

---

## 7. 影响面预测（`impact-predict`）

全仓扫描所有 `.jn`/`.jni`（排除 `docs/design/archive/`）后，诊断会变化的文件共 3 处：`docs/tests/2026-12-11_metaprog_rereview_probes/r02_spin_error_stmt_today.jn`（基线因 `@spin error("unsupported")` 未解析在 3:15 报 `E0105_JN_PARSE_ERROR`；落地后 `@spin error` 解析合法进入 `spin_prune`，在 2:14 因未声明 `os` 报 `E0347_UNDECLARED_NAME`，仍为拒绝态、诊断码变化），以及按用户决策 Q6=A 认可的 `compiler/tests/spec_corpus/E0104/E0104-N2/{case.jn,case.jni}`（F17 括号化消除 `canonicalImplTargetKey` 可空切片碰撞后，复用该单一真值源的 `blueprint_signature.ts#implKeyOf` 同源补齐 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`，由 `[E0104]` 变为 `[E0104, E0115]`）。`E0109-N18`～`N21` 将随本单内容迁移更新，在 `impact_scan` 中属内容变更文件而非未改文件差异。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/tests/2026-12-11_metaprog_rereview_probes/r02_spin_error_stmt_today.jn",
    "compiler/tests/spec_corpus/E0104/E0104-N2/case.jn",
    "compiler/tests/spec_corpus/E0104/E0104-N2/case.jni"
  ]
}
```

---

## 8. 确认项

### 待用户裁定项

无

### 请验收线确认项

1. **统一 `@spin fn` 为 `FnDecl { isSpin?: true }`（消除旧 `SpinFnDecl` 平行声明结构）**：
   - **依据**：`ConstFnDecl`（`isConst?: true`）与 `IterFnDecl`（`isIter: true`）均已采用 `FnDecl` 标志位单源表示（`surface_ast.ts`、`core/ast.ts`、`production_probes.ts:43,75`），避免在 `ImplMember`、`mergePairedAst`、`blueprint_signature`、`syntax_checker`、`module_paths`、`resolver`、`decl_index`、`call_sig` 等 10+ 模块维护平行 `FnDecl | SpinFnDecl` 分支（符合 `implementation_sop.md §4.1` 根治判据）；`R14` EBNF 仍拆分 `SpinFnDecl` 产生式并纳入固有 `ImplDecl`。请核对线确认此 AST 统一收口口径。
2. **嵌套 `@spin for` 同名 `$k` 遮蔽采用 `E0316_NAME_SHADOWS_OUTER_NAME`**：
   - **依据**：`P-30 v2` §3.4.3 原文写作“对齐 `E0111` 禁遮蔽铁律”，该码号系早期编号，现行 `R15 §2` 中 `E0111` 为 `E0111_FORBIDDEN_FN_STYLE_DROP`，跨层同名遮蔽现行唯一对应码为 `E0316_NAME_SHADOWS_OUTER_NAME`（同层重复为 `E0317_DUPLICATE_NAME`）。本设计卡按 `E0316_NAME_SHADOWS_OUTER_NAME` 报告嵌套 `@spin for` 同名 `$k` 遮蔽。请核对线确认用 `E0316` 还是 `E0317`。
3. **`.spun/` 落盘开关默认策略（保护 `E16x` 与语料并行检查零污染）**：
   - **依据**：交接单 §2.2 #3 与 §3 #1 要求“确保 `spec_corpus` / `regress` 进程内检查不向仓库写入残留 `.spun/` 文件，而 CLI / 专用落盘测试可完整验证磁盘生命周期”，且实测 `E16x` 经 `node src/jenny.ts check <spec_corpus_file> --ai-json` 调 CLI。本设计卡拟定：进程内 API 默认 `emitSpunToDisk = false`；CLI `jenny build` 默认 `emitSpunToDisk = true`（支持 `--no-emit-spun`）；CLI `jenny check`/`run`/`test` 默认 `false` 并提供 `--emit-spun` 显式开启落盘。请核对线确认此 CLI 开关口径。
4. **`SpinErrorStmt` 字符串参数严格要求普通双引号 `StringLit` 及普通函数内 `T is <Pred>` 分支行为**：
   - **依据**：`P-30 v2` F.6 #5 明文产生式为 `SpinErrorStmt = "@spin" , "error" , "(" , StringLit , ")" ;`（与 `import c`、`ErrorVariant`、`test` 块同口径，拒绝 `RawStringLit` 报 `E0105`）；普通运行期泛型函数（模式 I）两分支定义处全检，若在模式 I `@spin if T is Pred` 内写 `@spin error(...)` 则定义处直接触发 `E0356`（条件拒绝实例化须使用 `@spin fn<T>`）。请核对线确认。
5. **普通（非 `@spin`）函数内允许常量区间 `@spin for $k in lo..hi` 展开（已按 Q1 选 A 拍板，并订正依据）**：
   - **依据（实施期订正，按 `step0_notes #10`）**：`p19` 原探针宿主为 `@spin fn` 而非普通函数；Q1 人工决策（2026-12-15 选 A）正式拍板允许普通函数内使用常量区间 `@spin for $k in lo..hi` / `lo..=hi`，复用同一 `SpinIterable` 引擎在 `spin_prune` 做静态展开（`MAX_SPIN_UNROLL = 256`、`break` 屏障 `E0355`、非常量端点含普通泛型 `const N` 报 `E0344`）。

---

## 9. 实施记录（做了什么与根治性质）

> **首轮自评订正（按首轮验收报告 §4 实录）**：首轮实施中，① `FnDecl { isSpin }` 统一、文法/诊断登记、`E0519` 的 `fieldVisModKey`、C99 `static`、依赖/补齐遍接入纺纱确属**根本解决**；② 嵌套与调用方重绑此前以 `spanKey` + `bindTemplateCallSpanFallback` 兜底实现，属**补丁**（导致 S1/S2）；③ `spin_weaver.ts` 内另写了平行 `printSpun*` 一族打印器，属**平行实现补丁**（导致 F1/S3）；④ `usesOuterGeneric` 在 `check.ts` 与 `unprovable.ts` 局部重复。以下返工轮全部按 §15 结构方案完成根本重构与收口。

### 9.1 规范与真值源同步（根本解决）
- **`R19`（`docs/design/specs/reference/19_comptime_and_spin.md`）**：卷首与 §1 第 4 类转 `现行（已落地）`；新增 §4 权威正文（五步单向阶段模型、`@spin fn<T>`、`@spin for $k` 每轮独立块作用域语义 [遵循 F.1 #3 不把 `if true` 实现手法写入语言语义]、静态 `break`/`continue` 屏障、三重硬上限、`.spun/` 生命周期与 `CacheKey` [含 F.2 #2 `gc_policy` 与 `spin.profile`]、三段回指、跨模块自包含与 `E0519`、拍板 8A/9A、附录 F.6 全部 5 项共享契约）；收口 §5 仅留未落地后置项并替换旧 `E0109` 示例，`E15` `ZERO_DEBT_VOLUMES` 五维全 `0`。
- **`R05`（`05_modules_blueprints_and_stdlib_surface.md`）**：补 `.jni` 无体 `pub`/`pkg @spin fn` 声明、`E0114` `@spin` 修饰符一致核对、`.jni` 禁 `@spin fn` 体 / `@spin for` / `@spin error` 与 `.spun/` 纯编译产物边界。
- **`R14`（`14_grammar_reference.md`）+ `grammar-sync`**：拆分 `SpinDecl = TopSpinIf | SpinFnDecl`，`SpinFnDecl` 支持 `[ Block ]` 并纳入固有 `ImplDecl`；新增 `SpinErrorStmt = "@spin" , "error" , "(" , StringLit , ")" ;` 纳入 `Stmt`；`PrimaryExpr` 补 `MetaIdent`；清理过时 deferred 注释；同步 `ebnf_sync.ts`、`production_probes.ts`、`coverage_table.ts`、`tests/grammar/run_tests.ts`、`tests/parser/run_tests.ts`（157 产生式）与三套生成物。
- **`R15`（`15_diagnostics_registry.md`）+ `diag-sync`**：扩充 `E0114`/`E0344`/`E0355` 摘要；正式登记 `E0356_SPIN_USER_ERROR`、`E0521_SPIN_TEMPLATE_PRIVATE_REF`、`W0309_UNINSTANTIATED_PUB_SPIN_FN`（`@safe` 不可消）；同步 `registry.gen.ts` 与 `tests/diagnostics/run_tests.ts`（166 码 / 132 编译器已使用）。
- **`R16`（`16_attributes_registry.md`）+ `attr-sync`**：更新 `@spin` 保留名行摘要，涵盖 `@spin if` / `@spin for` / `@spin fn` / `@spin error`。
- **`P-30 v2`（`spin_metaprogramming_proposal.md`）与 `proposal/README.md`**：同步卷首状态行与总表状态为 `🔎 自检通过，待独立验收`；落实 `step0_notes #8` 订正 `P-30 §3.4.3` 旧码号措辞（`E0111` → `E0316`），落实附录 K 订正 F.6 #5 旧报码措辞（`E0109` → `E0105`）。

### 9.2 编译器全栈落地（逐项对照 `step0_notes #1–#10`，全部为根本解决）
1. **统一 `FnDecl { isSpin?: true; spunOrigin?: SpunFnOrigin }`（`step0_notes #1`）**：彻底移除旧平行 `SpinFnDecl`；词法 `lexer.ts` 新增 `meta_ident` 与 `LexOptions.spunMode`（用户态拒标识符内 `$` 报 `E0105`，`.spun` 态允许保留 `$`）；解析器支持自由函数与固有 `impl` 内 `@spin fn`（`trait` 与 `impl Trait` 报 `E0105`）、`@spin for $k in lo..hi` / `lo..=hi`（漏 `$` 或双绑定报 `E0105`）、`@spin error("literal")`（反引号 `RawStringLit` 报 `E0105`）；恢复 `FnDecl.span` 起点为 `spinStart ?? fnTok.span` 避免偏移现有属性标注函数 span。
2. **蓝图与静态预检（`step0_notes #8/#10` + Q1 = A）**：`sema/spin_prune.ts` 升级 `checkSpinInBlueprint` 拦截 `.jni` 蓝图内带体 `@spin fn` / `@spin for` / `@spin error`；按 Q1 = A 在普通函数展开常量区间 `@spin for`（每轮 `deepCloneSurfaceAst` 保持 AST 节点身份独立，防 C99 `GC_EXPR_DUPLICATE_EMIT`）；普通函数内 live `SpinErrorStmt`（含置于普通泛型 `T is Pred` 分支内）直接报 `E0356` 并提示条件拒绝实例化须使用 `@spin fn`，且替换为 `ErrorExpr` 防级联 `E0336`；嵌套 `@spin for` 同名 `$k` 报 `E0316`，悬空 `$k` 报 `E0344`；`break`/`continue` 跨越 `@spin for` 报 `E0355`（内层运行期循环无标签 `break`/`continue` 合法）。
3. **五步单向纺纱管线与全数据流闭环（`step0_notes #3/#4/#5/#6/#9`）**：
   - 新增 `compiler/src/sema/spin_weaver.ts`（零模块级可变状态，过 `E37`）：实现待纺队列收集（直接调用 + 函数作值 + 固有 `impl` 方法）、跨模块模板体定位、F.6 #1 自由名字 `__jn_mod$<enc>.<name>` 绝对限定打印与局部名 α 重命名、F.6 #2 `w0203ExemptSpans` 豁免、F.6 #3 严格单射符号编码 `__jn_spin$...` 与确定性排序、F.6 #4 可扩展 `SpinIterable` 接口、F.6 #5 `@spin error` 三段回指 `E0356`、三重防膨胀硬上限（深度 32、展开 256、单模块实例 1024、Token 65536，含增量工作队列熔断防指数级类型繁殖炸弹）、`CacheKey`（含 `gc_policy` 与 `spin.profile`）与原子落盘/自动清理；
   - **`step0_notes #3`（依赖模块遍与补齐遍纺纱）**：`sema/check.ts` 对入口模块、依赖模块遍（`depMods`）与导入闭包外补齐遍均先纺纱、重绑、二次定型，再送入 `checkOwnership`（精确 `FlowImpl`，拦截 `E0207`）与 `inferEffects`（拦截 `E0204`），并把编织后各模块 AST 透传至 `jrt` 与 C99；仅在实际发生纺纱时对外返回 `wovenCore` 并同步 `coreOf(i.ast)` 类型身份，确保非 `@spin` 多模块驱动与 `E36` 零漂移；
   - **`step0_notes #4`（`.jni` `jenny_test` 纺纱）**：`check_file.ts` 与 `jenny_cli.ts` 在 `jenny check` 与 `jenny test`（JS / C99）入口均对 `.jni` 内 `jenny_test` 块接入纺纱与重绑，双后端验证通过；
   - **`step0_notes #5`（跨包 `impl` 可见性）**：`resolve/module_paths.ts` 的 `resolveSpunAbsolute` 同时允许模板定义模块 `M_def` 与调用方模块可见符号（兼顾调用方自有私有类型作为 `T`）；跨包模板中不依赖 `T` 的方法调用按 `M_def` 绑定不依赖调用方 `import`，选中 `T is AnyTrait` 分支后可按调用方可见 `impl` 解析；实参字段访问由 `dc.state.fieldVisModKey = d.spunOrigin.defModKey` 严守 `M_def` 可见性防偷读（`E0519`）；
   - **`step0_notes #6`（`W0309` 整包统计）**：有清单时统计包内全部已装载模块（含入口未导入模块与配对 `.jni` 的 `jenny_test`）；任一模块因解析/编译错或门禁无法统计实例时静默抑制 `W0309` 防误报；
   - **`step0_notes #9`（`.spun/` 落盘开关与未落盘源码行回显）**：进程内 API 默认不落盘，`jenny build` 默认落盘（`--no-emit-spun` 可关），`check`/`run`/`test` 默认内存且支持 `--emit-spun`；未落盘时由 `CheckReport.spunFiles` 内存行表渲染诊断主行与 `--ai-json` 三段 `related`。
4. **双后端与形式化验证最小失败关闭（`step0_notes #7`）**：
   - `backend/lower/`、`backend/js/`、`backend/c99/` 全部跳过 `FnDecl(isSpin === true)` 模板原体并对残留 `SpinErrorStmt`/`MetaIdentExpr` 失败关闭；C99 `isExternalFn` 对 `spunOrigin !== undefined` 恒返回 `false` 发射 `static` 内部链接（不入 `.h`，多 TU 零冲突）；`c99_diff.ts` 新增 `G8:spin_template` 64/32 位双后端差分套件；
   - `compiler/src/fv/` 严守并行批 `B-20261215-fvm-5` 零重叠红线：仅改 `fv/call_graph.ts`（+3 行）与 `fv/vir_lower.ts`（+8/-2 行，补 4 处 `SpinErrorStmt`/`MetaIdentExpr` 失败关闭及 `implFn.isSpin === true` 报 `FV_UNSUPPORTED_CONSTRUCT`），其余 `fv/` 文件与 `compiler/tests/fv/` 物理 0 触碰。

---

## 10. `FnDecl` 全量遍历重扫清单（`step0_notes #2`）

按 `step0_notes #2` 要求，在 `compiler/src/` 执行全量正则检索 `rg -n '\.kind [!=]== "FnDecl"' compiler/src/`，共命中 **221 处**，按文件逐一核查结果如下（重点核验旧检索式漏掉的 `it.kind ===` 与 `m.kind !==` 全部位点）：

| 文件 | 命中数 | 处置 | 核查与改动说明 |
| :--- | :-: | :---: | :--- |
| `backend/lower/index.ts` | 4 | **改** | L426 跳过 `m.isSpin === true` 防模板方法入 `methods` 表；L343/L452/L455 仅查重或 Trait 默认法（Trait 禁 `@spin fn`） |
| `sema/user_eq.ts` | 7 | **改** | L152 保留固有 `@spin fn` 进 `implEntities` 以便调用点解析，在 `opOfProv` 对 `fn.isSpin === true` 返回 `null` 避免当成运算符实现 |
| `frontend/blueprint_signature.ts` | 12 | **改** | L327/L980/L985 跳过 `.spun` 辅助 `impl`/实例方法；`fnDiffs` 新增 `isSpin` 一致性核对报 `E0114` |
| `backend/js/run.ts` | 1 | **改** | L532 函数表登记排除 `it.isSpin === true` |
| `backend/c99/emit_stmt.ts` | 1 | **改** | L4050 局部/顶层函数遍历跳过 `it.isSpin === true` |
| `check_file.ts` | 4 | **改** | L1035/L1047/L1072/L1076 测试目标与覆盖集合过滤跳过 `isSpin === true` 与 `.spun` 辅助函数 |
| `core/safe_scope.ts`、`core/ast.ts`、`core/operator_attr.ts` | 6 | **改** | `safe_scope.ts` 跳过 `isSpin === true`；`core/ast.ts` 增 `isSpunOnlyImpl` 辅助；`operator_attr.ts` 仅查 Trait 成员（禁 `@spin fn`）不改 |
| `module/package.ts` | 10 | **改** | `mergePairedAst` 天然兼容统一 `FnDecl`；`checkOrphanImpls`（L1425）跳过纯 `.spun` 辅助 `impl` |
| `jenny_cli.ts` | 2 | **改** | L966 `cmdRun --all` 排除 `isSpin`/`spunOrigin`；L1152 `main` 检测排除 `isSpin` |
| `verify/ty_coverage.ts`、`verify/borrow_cfg/build.ts`、`verify/effect_inferencer.ts` | 11 | **改** | 全部跳过 `FnDecl(isSpin === true)` 模板原体，完整校验 `.spun` 具体实例 |
| `verify/gc/gc_cycle_graph.ts`、`verify/ffi/unsafe_boundary.ts`、`verify/spec_purity.ts`、`verify/bounds_prover.ts` | 16 | **改** | 入口 `walkFn`/`scanFnDeclConcrete` 统一跳过 `isSpin === true` 模板原体，完整分析 `.spun` 实例 |
| `verify/decl_check/{decl_rules,decl_index,context,call_sig,synth,check,member_access,bounds}.ts`、`verify/decl_check.ts` | 43 | **改** | `decl_index` 保留模板签名供调用点定型；`decl_rules` 实装拍板 8A 最低检查与 `E0521`、对 `.spun` 切换 `fieldVisModKey`；`decl_check.ts` L75 跳过纯 `.spun` 辅助 `impl` 孤儿/重叠校验 |
| `resolve/resolver.ts`、`syntax/spin_meta/index.ts`、`sema/check.ts`、`sema/spin_weaver.ts`、`sema/spin_prune.ts` | 23 | **改** | 纳入 `@spin fn` 名字解析、保留模板体内 `@spin` 构造、接入纺纱与 `W0309` 整包统计 |
| `fv/call_graph.ts` | 4 | **不改（`vir_lower.ts` 拦）** | 保持 `fv/call_graph.ts` 最小增量（仅补 `MetaIdentExpr`/`SpinErrorStmt`），由 `fv/vir_lower.ts:2463` 对 `implFn.isSpin === true` 统一报 `FV_UNSUPPORTED_CONSTRUCT`（`spin_template_tests.ts` Test 11 实测通过） |
| `backend/c99/{context,emit_call,emit_decl,emit_gc}.ts`、`backend/js/{gen,arena_elide}.ts`、`backend/lower/{mono,cleanup,gc_roots,gc_guards,iter_inline}.ts` | 57 | **改** | 全部入口遍历统一跳过 `isSpin === true`；C99 `isExternalFn` 强制 `.spun` 为 `static` 内部链接 |
| `sema/{builtin_sync,builtin_index,type_subst,type_names,const_eval}.ts`、`verify/syntax_checker.ts`、`grammar/production_probes.ts` | 20 | **不改（核查无误）** | 内建蓝图/类型替换/常量求值/语法核查/产生式探针均与统一 `FnDecl` 语义一致，无误把 `@spin fn` 当普通函数执行的路径 |

---

## 11. 提交记录

| 短哈希 | 提交说明 |
| :--- | :--- |
| `84c275189` | `[agy-code] docs(tasks): S3-Spin-4 第 0 步触点扫描与设计卡` |
| `d014ec41e` | `[agy-code] feat(spec+compiler): S3-Spin-4 @spin fn/for/error, .spun/ 两阶段管线与 R19 收口` |
| `354d4a31c` | `[agy-code] test(spin): 收紧 C99 .spun static 内部链接与头文件防火墙断言以击杀 M6 撤回变异` |
| `7f92ff806` | `[agy-code] fix(parser): 恢复 FnDecl.span 起点为 spinStart ?? fnTok.span，消除 13 处属性标注函数 span 偏移` |
| `975beb4c1` | `[agy-code] fix(tests): 同步 E8/E31 快照、E9/E50 const_fn 语料过滤及 E16 spec_corpus wovenCore 透传` |
| `7ba47a963` | `[agy-code] fix(spin): 仅在实际纺纱时返回 wovenCore，并同步为 Surface coreOf 写入类型身份以保驱动多模块一致` |
| `b273fd965` | `[human] docs(orchestrator): 决策 Q2 拍板（选 A，本轮代码验证态 HEAD）` |
| *(末次文档提交)* | 补齐任务日志实测、FnDecl 全量审计表与交接单完成情况汇总（仅中性文档，不改代码） |

---

## 12. 台账与提案更新

- **台账**：交接单未点名台账编号，实施过程未发现需新登记的遗留缺陷或临时措施，**无需更新台账**。
- **提案**：已按交接单 §4 #3 同步两处状态——`docs/design/specs/proposal/spin_metaprogramming_proposal.md` 卷首状态行与 `docs/design/specs/proposal/README.md` `P-30` 行均已更新为 `🔎 自检通过，待独立验收（P-30 v2 全部 4 切片齐备）`；并按核对线要求订正 `P-30 §3.4.3`（`E0111` → `E0316`）与 F.6 #5（`E0109` → `E0105`）措辞。

---

## 13. 提交态验证实测（全部在验证态 `HEAD` = `b273fd965` 实跑）

1. **主控自检命令 `node tools/orchestrator.ts verify`（耗时 1446.9s，已入账）**：
   - **Preflight**：`PASS`（`6 impact_scan` 预期外变化 **0**，精确匹配 `impact-predict` 1 项 `r02_spin_error_stmt_today.jn`；`8 patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，较 `develop` 七列全 **`+0`**；`9 formal_check` SKIP，`formal/` 未触碰）；
   - **实施期回归 `regress`**：**`52 / 52` PASS**（其中 `E5` 文法 17/17、`E6` 词法 36/36、`E8` 解析 39/39 [157 产生式]、`E9` 语义含 `spin_if` 32 + `spin_template` 14 + `const_fn` 8、`E11` 诊断 25/25 [166 码 / 132 已使用]、`E15` 规范审计 59 项 [D1 0 / D2 0]、`E16` `spec_corpus` 3582 例 [实跑 3560/3560、gap 18、known 4]、`E19` tsc 0 错误、`E23` 差分 0 健全性/审计缺陷、`E24` fuzz 0 健全性缺陷、`E31` typed_core 22/22、`E36` typeOf 0 冲突、`E37` 状态守卫 9/9、`E42` 形式化差分 149/149 + 258/258、`E43` 导入守卫 0 违规、`E48` C 运行时 18/18、`E49` C99 ABI 21/21、`E50` C99 双后端差分 clang `runtimeDiffPassed=87, compileOnlyDriverLimitPassed=4, exempt=0, failed=0` + GCC 通过 [含新增 `G8:spin_template:all_features` 64/32 位]、`E51` FV 24/24、`E52` FV Z3 69/69）；
   - **`regress --catalog`**：**一致**。
2. **四大真值源同步核查与文档审计**：
   - `grammar-check`（157 产生式）、`diag-check`（166 码）、`attr-check`（19 属性）、`builtin-check`（64 类型 / 714 方法）：全部退出码 `0`，零漂移；
   - `docs_audit.ts`：`AGENTS.md` 5.7 KB、`MEMORY.md` 18.9 KB、`MEMORY.md §1` 4.4 KB，**0 断链**（302 文件）。
3. **本批次独立新种子 Fuzz（登记于 `docs/orchestrator/batches/B-20261215-s3-spin-4/fuzz_seeds.json`，未改全局表）**：
   - 命令：`node compiler/tools/fuzz.ts --n 3000 --seed 1003334000 --show 0`；
   - 实测：语料种子 3106；变异体 2072（跳过 928）；参考执行累计 245,815 步；不可达语句变多 0；接受 308（干净 219，未验证 89，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 1764；审计缺陷 0。
4. **6 刀强制撤回变异自证（在 `/tmp` `git archive HEAD` 导出副本上逐刀实测）**：
   - **M1**（撤回 F.6 #1 `spin_weaver.ts` 自由名字 `__jn_mod$` 绝对限定打印）：**KILLED**（`spin_template_tests.ts` Test 4 `rc=1`）；
   - **M2**（撤回 `decl_rules.ts` `fieldVisModKey = d.spunOrigin.defModKey` 跨模块字段按定义模块判 `E0519`）：**KILLED**（`E0519-N44` `rc=1`）；
   - **M3**（撤回 `spin_weaver.ts` `MAX_SPIN_INST_DEPTH = 32` 上限拦截）：**KILLED**（`E0355-N23` `rc=1`）；
   - **M4**（撤回 `spin_prune.ts` `findIllegalBreakContinueInSpinFor` 静态屏障）：**KILLED**（`E0355-N20` `rc=1`）；
   - **M5**（撤回 `decl_rules.ts` `checkSpinTemplatePrivateRefs` 定义处 `E0521` 预检）：**KILLED**（`E0521-N1` `rc=1`）；
   - **M6**（撤回 `backend/c99/context.ts` `isExternalFn` `.spun` `static` 内部链接）：**KILLED**（`spin_template_tests.ts` Test 10 `rc=1`）。
5. **因触及 `E16X_FULL_TRIGGERS` 增跑 `spec_corpus --cross-check` 与 `.spun/` 零污染核验**：
   - 仓库 `.spun/` 零残留核验（`find . -maxdepth 4 -name '.spun' -not -path './.git/*'`）：**0 个残留目录**；
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**PASS**（`3582 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0，耗时 471.0 秒`）。

---

## 14. 没做 / 交接

- 按范围红线维持未落地后置项门禁不变：`@spin dsl`（`E0105`）、`spin.feature(...)`（`E0109`）、`@spin if` 内 `sizeof`/`alignof`/`typeid`（`E0109`）、预解析跨模块常量/函数（`E0109`）、`fields_of`/`variants_of`（留待 `P-16 v2.2`）、`<...T>` 用户变参包（`E0117`，留待 `P-29b v1.2`）；
- 本单已完成全部实施与自检，状态为 `🔎 自检通过，待独立验收`，交由独立验收线按验收 SOP 开展全量验收（含 `--full` 复核）。

---

## 15. 返工轮结构方案（重绑身份、单源打印与 S1–S4 / F1–F10 收口）

### 15.1 重绑身份重构（根治 S1 + S2 + F8，彻底移除 span/行/名字匹配）
1. **调用方重绑（根治 S2 `h03`）**：`callerRebinds` 由 `Map<string, RebindTarget>` 改为 **`Map<object, RebindTarget>`**，以 `discoverSpinSitesInRoot` 发现的 Core 节点对象身份 `site.node` 直接作键；`cloneAndRebindCore` 按 `rebinds.get(v)` 对象相等精确替换，彻底消除 `@spin for` 展开克隆节点同 span 串实例问题。
2. **模板内嵌套重绑（根治 S1 `h01`/`h02`/`h04`/`h05`/`h08`/`h10`）**：
   - 删除 `bindTemplateCallSpanFallback` 及全部按 `span`、行号、函数名匹配的路径；
   - 工作队列对每个实例 `req` 仅做**一次** AST-to-AST 展开产出具体 `specTopDecl` → 经单源 `ast_printer` 打印并回读为 `probeCore` → 同步用 lockstep 树对齐记录 `probeNode → templateSpan` 映射表与 `W0203` 豁免节点集合；
   - 在 `probeCore` 上运行 `resolveModule` + `checkDeclRulesWithIndex` + `discoverSpinSitesInRoot` 发现嵌套调用点/作值点 `ns.node`（每个 `ns.node` 均为 `probeCore` 内的唯一对象引用），直接写入该实例专属的 `instRebinds: Map<object, RebindTarget>`；
   - 工作队列收敛后，过滤掉指向失败实例（`failedSymbols`）的重绑条目（**根治 F8 `h27`**，调用点保持原模板名定型，不再泄漏 `E0347 __jn_spin$...`），使用同一套按对象身份重绑函数 `rebindNodeByIdentity(probeTopDecl, instRebinds)` 直接改写 `probeTopDecl` 并交 `ast_printer` 输出最终 `.spun` 文本。

### 15.2 单源打印器收口与精确嵌套行映射（根治 F1 + F7）
1. **彻底删除 `spin_weaver.ts` 全部平行 `printSpun*` 一族打印函数**（`printSpunType`/`printSpunExpr`/`printSpunBlock`/`printSpunPattern`/`printSpunLValue` 等），改为 AST-to-AST 展开函数 `specializeInstanceToAst(req)` 直接产出标准 Surface/Core AST（`FnDecl` 或 `ImplDecl`），在代换阶段即写入：
   - 自由名字绝对限定路径（`__jn_mod$<enc>.<name>` → `FieldExpr` / `TypeName.path`）；
   - 局部/形参/闭包捕获清单（`CaptureItem` 简写同步重命名，**根治 F6 `h31`**）与字段初始化/模式简写的一致性 α 重命名；
   - 值位与类型位 `T.xxx`（关联函数 `T.mk()`、关联常量 `T.MAX`、关联类型投影 `T.Item`，**根治 F2 `h18`/`h19`**）；
   - `@spin for` 展开为标准 `if true { ... }` 语句块（无任何私有语法）；
   - 再统一交 `frontend/ast_printer.ts` 的 `printTopDecl` 打印（天然复用 `heap? T`、`[]? T`、`[N]? T`、`?.` 等全部单源规则，无不可复用节点）。
2. **`ast_printer.ts` 补单行插值槽模式（根治 `h29`）**：仅在 `InterpStringExpr` 槽位内开启 `inline = true`，确保 `Block` / `MatchExpr` 在 `f"{...}"` 内不输出物理换行（普通代码输出零变动）。
3. **精确嵌套行映射（根治 F7 `h30`）**：放弃手算 `curLine` 偏移，在最终 `.spun` 文本 `parseTokens` 成 `spunCore` 后，将最终 `reboundTopDecl`（各节点携带模板原始 `SourceSpan`）与 `spunCore` 的 `parsedTopDecl`（各节点携带 `.spun` 真实行号）做前序 lockstep 对齐，内层语句/表达式覆盖外层块行号，一步生成零偏移的精确 `lineToTemplateSpan` 与 `w0203ExemptSpans`（同步覆盖所有依赖 `T` 的局部绑定与 `own` 节点，**根治 F5 `h24`**）。

### 15.3 S3 + S4 失败关闭与 F3 / F4 / F9 / F10 收口
- **S3（`h11`–`h13`/`h17`）**：`.spun` 词法/语法回读仅在存在**错误级诊断**（`!isWarningCode(d.code)`）时中止，且中止必写入至少一条错误级诊断；
- **S4（`h14`–`h15`）**：`discoverSpinSitesInRoot` 遍历 `CallExpr.callee` 的全部非 `IdentExpr` 形态（`FieldExpr` 遍历 `target`，其余如 `CallExpr`/`GroupExpr`/`IndexExpr` 等递归 `walk(call.callee)`）；在 `sema/check.ts` 编织后增失败关闭断言——当本模块尚无错误级诊断时，若非模板体内仍存在指向带函数体 `isSpin` 模板的调用点或作值点，直接报 `E0355`；
- **F3（`h20`–`h23`）**：`checkSpinTemplateBodyMin` 改调单源 `stmtCheck(dc, st, workEnv)` 延续完整环境（解构绑定、`guard` 窄化、`AnnotatedStmt`），被跳过语句引入的一切绑定（递归解构模式 + `AnnotatedStmt` + `GuardStmt` 窄化目标）一律加入 `depNames` 并从 `workEnv` 移除，严守“宁可少查，不可误拒”；
- **F4（`h25`–`h26`）**：`checkSpinTemplatePrivateRefs` 扩展收集本模块固有 `impl` 方法/关联函数/关联常量与私有 trait impl 可见性，覆盖 `p.pm()` 与 `Pub.ps()` 报 `E0521`；
- **F9**：`canonicalTypeArgKey` 对 `TypeConstArg` 与 `TypeArray.lenExpr` 先经 `evalConstExpr` 求值规范化为 `#<int>`，确保 `g<M>` 与 `g<3>` 同键单实例；
- **F10 & 重复收口**：合并 `check.ts` 与 `unprovable.ts` 的 `usesOuterGeneric` 至 `type_utils.ts`；订正 `R19 §5.4` `E0356` 主位置条文及全部错指的 `R19` 节号（`@spin for` → `§5.2`，`backend/c99/context.ts` `§6.4` → `§5.3`）。

---

## 16. 返工轮实施记录与提交态验证实测（验证态 `HEAD` = `6b0548fd7`）

### 16.1 返工轮改动与根治性质（2026-12-16 返工 2 订正：订正行数与首轮 F4 修法性质）
1. **S1 + S2 + F8（对象身份重绑，根本解决）**：删除 `bindTemplateCallSpanFallback` 与全部按 `span`/行号/名字匹配的路径；调用方（`callerRebinds`）与模板内嵌套调用点（`instRebinds`）统一改为 `Map<object, RebindTarget>`，共用单一 `rebindAstByNodeIdentity`；失败实例登记 `failedSymbols` 后过滤重绑条目，消除 `h27` 级联 `E0347 __jn_spin$...`。
2. **F1 + F2 + F5 + F6 + F7 + F9（AST-to-AST 单源打印，根本解决；F2 仅部分解决，多级投影已于返工 2 §17 补齐）**：彻底删除 `spin_weaver.ts` 全部平行 `printSpun*` 打印函数（2026-12-16 实测行数订正：`c34702c6` 为 2850 行，`85d98fab1` 为 3233 行，`122d25e9`/`3fa52ef84` 为 3232 行，因由文本拼接转为 AST-to-AST 结构构造，返工 2 `35c3eb45c` 为 3563 行；此前误写“瘦身至约 1230 行”已在此更正），全部实例交 `frontend/ast_printer.ts` 的 `printTopDecl` 单源打印（**0 个不可复用节点**）；在 `ast_printer.ts` 补齐两项通用基础修复——① 插值槽 `{...}` 内 `inline=true` 单行打印（`h29`），② `FieldExpr`/`OptChainExpr`/`PropagateExpr` 遇裸 `PropagateExpr` 子节点自动补括号防 `?.`/`??` 词法粘连（`h28`）。代换阶段写入 `__jn_mod$` 绝对限定、闭包捕获简写 α-重命名（`h31`）、值位/类型位 `T.xxx` 与单级多 trait `extractBounds` 消歧（`h18`/`h19`）、依赖 `T` 局部绑定与 `own` 节点豁免（`h24`）、`canonicalConstExprKey` 先求值规范化（F9 `g<M>` ≡ `g<3>`）；放弃手算 `curLine`，改用 `pairAstNodes` 前序同步对齐最终展开 AST 与回读 `.spun` AST，精确生成嵌套语句级行号回指表（`h30` 模板行 6/6 命中）。
3. **S3 + S4（失败关闭与全形态遍历，根本解决）**：`.spun` 回读仅对错误级诊断中止且必产错误级诊断；`discoverSpinSitesInRoot` 遍历 `CallExpr.callee` 全部形态（`h14`/`h15`）；`sema/check.ts` 编织后增 `findUnwovenSpinSites` 失败关闭断言，无错误级诊断时若非模板体仍指向带体 `isSpin` 模板直接报 `E0355`（注：对跨模块无体 `.jni` 声明的豁免已于返工 2 §17 按 `FC-R8` 移除）。
4. **F3 + 重复收口 + F10（根本解决）；首轮 F4（补丁，已于返工 2 §17 根本解决）**：`decl_rules.ts:checkSpinTemplateBodyMin` 改调单源 `stmtCheck` 延续完整环境并经 `collectSkippedStmtBindings` 将被跳过语句引入的全部绑定与窄化目标标为依赖（`h20`–`h23`）；首轮 `checkSpinTemplatePrivateRefs` 以裸头名 `${ownerName}.${memberName}` 建表且 `effVis` 仅比方法名，属**补丁**（引入 `h41` 漏报与 `h42` 误报，已于返工 2 按结构设计卡 v3 与用户裁定 `R5=A` 重构为基于完整 `impl` 目标规范键的两阶段精确检查，根治）；合并 `check.ts` 与 `unprovable.ts` 重复的 `usesOuterGeneric` 为 `type_utils.ts:typeUsesOuterGeneric`；订正 `R19 §5.4` `E0356` 主位置条文及 `backend/c99/context.ts`（`§6.4→§5.3`）、`decl_rules.ts`/`resolver.ts`/`spin_meta`/`spin_prune.ts`/`spin_weaver.ts`/`codes.ts` 全部错指条款号。
5. **参考执行管线同步透传 `wovenCores`（根本解决，顺手修复 E23 缺口）**：`backend/js/corpus.ts:checkerVerdict` 改调 `checkModuleReport` 返回 `wovenCores`，透传至 `ref_exec_lib.ts`、`ref_exec.ts`、`corpus_bundle_lib.ts` 与 `fuzz.ts`，使 `E23` / `E24` 对含 `@spin fn` 正例语料执行真实的 `.spun` 编织体（消除新增 `E0355-P7` 触发的 1 例 `illtyped` 假性类型缺陷）。
6. **测试、语料与双后端差分补强**：`spin_template_tests.ts` 扩至 18 项（Test 8 断言 `related` 具体行号、Test 12 改为合法 `N.as<i64>()`、新增 Test 15–18 覆盖 MA1/MA4/MA7/F9/F2）；`c99_diff.ts` `G8:spin_template` 加入 S1/S2 形态；新增 6 份单分支 `spec_corpus` 语料（`E0355-P6..P8`、`E0201-N91..N92`、`E0344-N28`）。

### 16.2 返工轮提交记录

| 短哈希 | 提交说明 |
| :--- | :--- |
| `85d98fab1` | `[agy-code] refactor(spin): 重构 AST-to-AST 单源打印与对象身份重绑，根治 S1-S4 与 F1-F10 返工项` |
| `6b0548fd7` | `[agy-code] fix(spin+tools): 用单源 extractBounds 通过 E40 并向 ref_exec/fuzz/bundle 透传 wovenCore 以通过 E23` |
| `bc380efd1` | `Merge develop (临时措施 T25: E50 G5:D487 暂闭 32 位原生双端) into orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` |
| `58c1b7c2d` | `[human] docs(orchestrator): 决策 Q3 拍板（选 retry，本轮最终验证态 HEAD）` |
| *(末次文档提交)* | 补齐对齐 `develop`（`T25`）后的最终 `verify` 实测数据与交接汇总（仅中性文档，不改代码） |

### 16.3 返工轮提交态验证实测（最新验证态 `HEAD` = `58c1b7c2d`）
1. **主控自检 `node tools/orchestrator.ts verify`（`58c1b7c2d`，耗时 1008.1s，已入账）**：
   - **Preflight**：`PASS`（`6 impact_scan` 预期外变化 **0**；`8 patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，较基准七列全 **`+0`**；`9 formal_check` SKIP）；
   - **`regress`**：**`52 / 52` PASS**（对齐 `develop` 临时措施 `T25` 后 `E50` clang + GCC 两档全绿，含 `E16` 3588 例 `run 3566/3566`、`E19` tsc 0 错误、`E23`/`E24` 健全性缺陷 0/0、`E40` 0 违规、`E49` 22/22、`E51` 30/30、`E52` 75/75）；
   - **`regress --catalog`**：**一致**。
2. **42 格独立验收留出探针（`node docs/tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_probes/run_probes.mjs`）**：**`合计 42：符合 42，不符 0`**（`h01`–`h31`、`p01`–`p11` 全绿，含 `h30` 模板行 期望 6 实得 6）。
3. **`E16X_FULL_TRIGGERS` 增跑 `spec_corpus --cross-check` 与 `.spun/` 零残留核验**：
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**PASS**（`3588 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0，耗时 490.2 秒`）；
   - 仓库 `.spun/` 残留目录：**0**。
4. **专项撤回变异自证（在 `/tmp` 导出副本上实测）**：
   - **MA1**（撤回局部名 α-重命名）：**KILLED**（`spin_template_tests.ts` `rc=1`）；
   - **MA4**（撤回 `unprovable.ts` 函数作值点 `E0344`）：**KILLED**（`spin_template_tests.ts` `rc=1` 且 `spec_corpus --only E0344` `rc=1`）；
   - **MA7**（撤回 `template_decl_order` 排序）：**KILLED**（`spin_template_tests.ts` `rc=1`）；
   - 附：`meta_spin.ts` 332 份语料正例蜕变实测由首轮 `296/332` 升至 `323/332`（再补 `new stack [n]` 与多 trait 关联类型消歧后剩余差异均属 `decreases`/普通泛型转发等合理拒收）。
5. **台账与提案**：无需更新台账；`P-30 v2` 与 `proposal/README.md` 已保持 `🔎 自检通过，待独立验收`。

---

## 17. 返工 2（结构设计卡 v3 / Q4 裁定 `R5=A`）实施记录与提交态验证实测（验证态 `HEAD` = `35c3eb45c`）

- **结构设计卡与评审文档（已随 `35c3eb45c` 同批入库）**：
  - 结构设计卡 v3：[`docs/plan/2026-12-16_s3_spin_4_rework2_structural_design.md`](../../plan/2026-12-16_s3_spin_4_rework2_structural_design.md)
  - 验收线独立设计复核（`PASS_WITH_NOTES`）：[`docs/plan/2026-12-16_s3_spin_4_rework2_design_review.md`](../../plan/2026-12-16_s3_spin_4_rework2_design_review.md)
  - 人工决策单 Q4（选 A，裁定 `R5=A`）：[`docs/orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q4.md`](../../orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q4.md)

### 17.1 五大模块改动与修法性质（全部为根本解决，0 新增平行表，0 临时补丁）
1. **模块 A（根治 S5 / S6 / F11 / R1–R4 / N1，根本解决）**：
   - 在 `compiler/src/sema/type_subst.ts` 建立单一真值源 `collectModuleAliases`、`expandTypeWithModuleAliases`、`normalizeBareConstTypeArg`、`canonicalImplTargetKey`（零 `const_eval.ts` 导入、零 `nomName`/`activeNames`、无约束后缀、支持位置 α 等价与裸常量/复合常量归约、`inherentOnly` 守卫 `FC-R1a`）、`spinTemplateIdentityKey`、`effectiveSpinTemplateVis`；
   - `compiler/src/frontend/blueprint_signature.ts#implKeyOf` 合入 `canonicalImplTargetKey`（`targetPtrBytes: undefined` 保持 `E0114` `isize ≠ i64`，保留 `D265/D266` 关联投影解析）；
   - `compiler/src/sema/spin_weaver.ts` 全线改用 `TemplateDef.implTargetKey` 索引 `bpContractsByKey`、`byKey`、`makeSpunSymbol`、`idKey` 与 `instantiatedTemplateKeys`；彻底删除 `methodByOwnerAndName`、`resolveTemplateForFn` 两条按名字/头名匹配路径与 `freeByDeclKey` 的 `unameOfKey` 二级键；`collectTemplates` 兼容跨文件配对副本（`N1`）并对同文件重复带体 `ImplDecl` 触发 `FC-R3` `E0317`；
   - `compiler/src/sema/check.ts` 无条件合并 `depWeave.diagnostics`，`W0309` 改用 `spinTemplateIdentityKey` 并展示完整目标类型（如 `Box<bool>.tag`）；`findUnwovenSpinSites` 移除 `fn.body !== null` 豁免（`FC-R8`），仅对纯 `.jni` 无配对实现体检查放行。
2. **模块 B（根治 F12 / 裁定 `R5=A` / N2，根本解决）**：
   - `compiler/src/core/ast.ts#SpunFnOrigin` 新增必填字段 `templateVis: "pub" | "pkg" | "private"`；
   - `compiler/src/verify/decl_check/decl_rules.ts#visitFn` 增加显式三态 `ownerHost`（`free` / `inherent` / `trait`，更新全部调用点），共用 `effectiveSpinTemplateVis`（根治 `h42`）；`checkSpinTemplateBodyMin` 补齐非依赖 `body.tail` 检查（`void` 尾按丢弃位经 `stmtCheck`，非 `void` 按返回类型检查）；
   - 实施两阶段精确 `E0521`：阶段 1 按 `(implTargetKey, memberName)` 建表（绝不跨 `implTargetKey` 掩盖可见性，根治 `h41`），经 `matchImplTargetPattern` 与 `unifyTypeExprBidir` 匹配接收者，裸类型头全候选不可见立报 `E0521`、公私并存延至阶段 2；阶段 2（`checkSpunInstancePrivateRefs`）在 `.spun` 展开体全量定型后扫描所有带 `inst.callee.fn` 节点（覆盖普通函数/方法、静态关联函数、`@operator` 算符与经 `calleeFn.spunOrigin.templateVis` 识别的同模块/跨模块嵌套私有 `@spin fn` `N2`）；
   - 同批修订 [`R19 §5.3`](../../design/specs/reference/19_comptime_and_spin.md) 与 [`R15 E0521`](../../design/specs/reference/15_diagnostics_registry.md)，运行 `diag-sync` / `diag-check` 零漂移。
3. **模块 C（根治 F13 / R6–R8 / FC-R4 / FC-R5，根本解决）**：
   - 特化无参 `impl`（`typeParams.length === 0`）强制清空 `implTypeArgs`（纠正 `call_sig.ts` 写入宿主实参的 `R8`）；
   - `recvDicts: true` 且 `implArgs: []` 时剥离引用/可空并展开定义模块与调用方别名、规范化裸常量实参后调 `matchImplTargetPattern` 恢复全部 `impl` 实参（失败立报 `FC-R4` `E0355`）；
   - 统一经 `substTypeParamsStatic(..., { substConstArgs: true })` 求 `concreteSelfType` 并展开定义模块别名（根治 `h39` 与 `R3` 私有别名）；`hasUnresolvedTypeParamInType` 递归检查 `TypeConstArg` 与 `TypeArray.lenExpr`，外层非普通泛型调用点残留未解析形参立报 `FC-R5` `E0355`。
4. **模块 D（根治 F14 / R9 / FC-R6，根本解决）**：
   - `compiler/src/verify/decl_check/decl_index.ts#AssocResolveResult` `ok` 分支新增可选 `traitKey?: string`（保留首跳 `traitKey`，不被内层递归覆盖），`resolveAssocChainResult` 沿命中 trait 约束链向下跳传播；
   - `spin_weaver.ts` 新增单源 `resolveTemplateAssocProjection`（供 `substTypeForEval` 与 `specializeTypeForSpun` 共用），第 1 跳按 `extractBounds`（E40 单源）或 `Self` 首跳 `traitKey`，第 2 跳起复用 `bound_alias.ts#resolveAssocProjBounds` 逐跳消歧（支持 `T.It.Item`、`Self.It.Item`、3 级投影 `T.A.B.C`），多 trait 歧义且无法唯一消歧时报 `FC-R6` `E0345`。
5. **模块 E（R10 / MB1 / MB3 / MB6 / MB8，根本解决）**：
   - 先在 `3fa52ef84` 锁定 8 种 `W0203` 形态 + `N1` 全绿基线，再将 `CallArg`、`ValStmt.value`（`patternHasOwnMode`）与 `FieldInit` 纳入 `w0203ExemptSpecNodes`，彻底删除 `w0203ExemptLocalNames` 与 `verify/ownership/move.ts` 的 `local:` 局部名分支（8/8 复测仍零 `W0203`）；
   - `spin_template_tests.ts` 扩至 **27 项**（新增 Test 19–27 覆盖 S5/S6/F11–F14/R1/R3–R10/N1/N2 及 MB1/MB3/MB6/MB8 击杀），`c99_diff.ts` `G8:spin_template` 纳入 S5/S6（含 `run_spin_s6_fault` 违约故障双端对拍），新增 10 份单分支 `spec_corpus` 语料（`E0355-P9..P11`、`E0355-N24`、`E0521-N3..N7`、`E0521-P2`）。

### 17.2 失败关闭防线逐号回填（`FC-R1a`～`FC-R8`，`35c3eb45c` 实测行号）

| 编号 | 文件与精确行号 | 守护内容 |
| :--- | :--- | :--- |
| **FC-R1a** | `compiler/src/sema/type_subst.ts:2292` | `canonicalImplTargetKey(inherentOnly=true)` 收到 `d.forType !== null` 立即抛 ICE |
| **FC-R1b** | `compiler/src/sema/spin_weaver.ts:689` | `impl` 目标含不可规范化常量表达式时 `collectTemplates` 立报 `E0355_SPIN_EVAL_ERROR` |
| **FC-R2** | `compiler/src/sema/spin_weaver.ts:2527` | `discoverSpinSitesInRoot#resolveTemplateStrict` 删除按名路径，未在 `byFnObj` 登记立报 `E0355_SPIN_EVAL_ERROR` |
| **FC-R3** | `compiler/src/sema/spin_weaver.ts:724` | 同文件内两个不同带体固有 `ImplDecl` 撞同一规范目标键与方法名立报 `E0317_DUPLICATE_NAME`（兼容跨文件配对副本 `N1`） |
| **FC-R4** | `compiler/src/sema/spin_weaver.ts:2612` | `recvDicts=true` 无法从 `recvTy` 经 `matchImplTargetPattern` 恢复全部 `impl` 实参时立报 `E0355_SPIN_EVAL_ERROR` |
| **FC-R5** | `compiler/src/sema/spin_weaver.ts:2681` | 非外层普通泛型场景下 `typeArgs`/`implTypeArgs`/`concreteSelfType` 仍残留未解析类型或常量形参时立报 `E0355_SPIN_EVAL_ERROR` |
| **FC-R6** | `compiler/src/sema/spin_weaver.ts:888` | 多级关联投影多 trait 绑定歧义且约束无法唯一消歧时立报 `E0345_TYPE_MISMATCH` |
| **FC-R7** | `compiler/src/sema/spin_weaver.ts:3085` | 不同 `idKey` 碰撞同一 `.spun` 符号名时保持强断言抛 ICE |
| **FC-R8** | `compiler/src/sema/spin_weaver.ts:2742`、`compiler/src/sema/check.ts:550` | 编织后非模板体残留任何指向 `isSpin === true`（不再以 `body !== null` 豁免跨模块 `.jni` 声明，仅纯 `.jni` 无配对实现体检查放行）的调用/作值点立报 `E0355_SPIN_EVAL_ERROR` |

### 17.3 返工 2 提交记录

| 短哈希 | 提交说明 |
| :--- | :--- |
| `35c3eb45c` | `[agy-code] fix(spin): 按结构设计卡 v3 统一 impl/模板身份键、两阶段 E0521、impl 实参恢复、多级投影与节点级 W0203（根治 S5/S6/F11-F14）`（含设计卡 v3 与评审记录、规范修订、测试与 10 份语料） |
| *(末次文档提交)* | 回填 `35c3eb45c` 提交态实测数据、订正 §16.1 行数与 F4 性质、逐号回填 `FC-R1a`～`FC-R8` 与交接汇总（仅中性文档，不改代码） |

### 17.4 返工 2 基线对比与提交态验证实测（验证态 `HEAD` = `35c3eb45c`）
1. **改前基线锁定（`3fa52ef84` / `c1cee2dda` 实测）**：
   - 67 格留出探针：`合计 67：符合 56，不符 11`（`h32`–`h42` 11/11 红）；
   - 防退步锁探针：R10 8 种 `W0203` 形态 **8/8 绿** + `N1` 配对依赖与包模式入口 **绿**（`9/9` 绿）；
   - 新增缺陷探针：`R1`、`R3`、`R4`、`R5a`、`R5c`、`N2`（同模块与跨模块）、`R6/R7`、`R8`、`R9`（3 级与 `Self.It.Item`）全部复现红灯。
2. **改后探针与专项实测（`35c3eb45c` 实测）**：
   - **67 格独立验收留出探针（`run_probes.mjs`）**：**`合计 67：符合 67，不符 0`**（`h01`–`h42`、`p01`–`p25` 全绿，双端 `jrt` + `C99` 全通过）；
   - **新增 22 格返工 2 专项探针（R1/R3–R10/N1/N2，含删 `local:` 兜底后 R10 8/8）**：**`22 / 22` PASS**；
   - **专项单测 `cd compiler && node tests/sema/spin_template_tests.ts`**：**`27 / 27` PASS**；
   - **双后端黄金差分 `cd compiler && node tools/c99_diff.ts --filter spin_template`**：**`runtimeDiffPassed=1, failed=0`**（64/32 位原生双端全过，含 S5/S6 正例与 `run_spin_s6_fault` 违约故障对拍）；
   - **四方同步 `cd compiler && node src/jenny.ts diag-check`**：**PASS**（`注册表 166 码 / 29 别名 / 29 panic 名，生成物、编译器与规范引用一致`）；
   - **`E40` / `E43` / `E0114,E0115`**：`bound_entry_guard` **0 违规**，`lower_import_guard` **0 违规（47/47）**，`spec_corpus --only=E0114,E0115` **92/92**；
   - **蜕变测试 `meta_spin.ts`（导出副本实测）**：**`327 / 332`**（`E0211-P14` 与 `E0345-P102` 均已转绿；余 5 份均为规范要求的 `decreases` 2 份 + 普通泛型转发 3 份拒绝）；
   - **专项撤回变异自证（`/tmp` 导出副本逐刀实测，含 `compiler/` + `library/` + `runtime/`）**：
     - **MB1**（撤回 `.spun` 回读仅错误级中止）：**KILLED**（`spin_template_tests.ts` Test 25 `rc=1`，命中 `W0304` 导致漏报 `E0201`）；
     - **MB3**（撤回 `findUnwovenSpinSites` 断言）：**KILLED**（`spin_template_tests.ts` Test 26 `rc=1`）；
     - **MB6-stage1**（撤回 `decl_rules.ts` 阶段 1 固有成员 `FieldExpr` `E0521`）：**KILLED**（`spec_corpus --only=E0521` `rc=1`，`E0521-N7` 击杀）；
     - **MB6-stage2**（撤回 `decl_rules.ts` 阶段 2 `checkSpunInstancePrivateRefs`）：**KILLED**（`spec_corpus --only=E0521` `rc=1`，`E0521-N4`/`N5`/`N6` 击杀）；
     - **MB8**（撤回 `failedSymbols` 过滤）：**KILLED**（`spec_corpus --only=E0355` `rc=1`，`E0355-N24` 击杀）。
3. **主控自检 `node tools/orchestrator.ts verify`（`35c3eb45`，耗时 1357.1s，已入账）**：
   - **Preflight**：`PASS`（`6 impact_scan` 预期外变化 **0**；`8 patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，较基准七列全 **`+0`**；`9 formal_check` SKIP）；
   - **`regress`**：**`52 / 52` PASS**；
   - **`regress --catalog`**：**一致**。
4. **`E16X_FULL_TRIGGERS` 增跑 `spec_corpus --cross-check` 与 `.spun/` 零污染核验（`35c3eb45c` 实测）**：
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**PASS**（`3598 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0，耗时 481.9 秒`）；
   - 仓库 `.spun/` 残留目录：**`0`**；`docs_audit.ts`：**`失效链接 0 个（305 个文件）`**。
5. **台账与提案**：无需更新台账；`P-30 v2` 与 `proposal/README.md` 维持 `🔎 自检通过，待独立验收`。

---

## 18. 返工轮 3（按 Q5=A + 修复卡 v2 + Q6=A 收口 S7/S8/F15–F17、B1–B3 与随单订正 #1–#10）

依据用户决策 **Q5 = A**（[`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q5.md`](../../orchestrator/batches/B-20261215-s3-spin-4-spin-fn-for-spun-pipeline/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q5.md)）、**Q6 = A**（[`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q6.md`](../../orchestrator/batches/B-20261215-s3-spin-4-spin-fn-for-spun-pipeline/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q6.md)）、第 3 轮返工修复卡 v2 终稿（[`2026-12-16_s3_spin_4_rework3_scope_audit_and_fix.md`](../../plan/2026-12-16_s3_spin_4_rework3_scope_audit_and_fix.md)）与快审记录（[`2026-12-16_s3_spin_4_rework3_design_review.md`](../../plan/2026-12-16_s3_spin_4_rework3_design_review.md)，两份文档已随本单入库），本轮严守 `@spin fn` 边界完成以下全部**根本解决**（零新增平行状态表、零临时补丁）：

### 18.1 逐项根因修复与口径更正
1. **S7 / F15 + B1～B3（`compiler/src/sema/spin_weaver.ts` —— 根本解决）**：
   - 在 `collectTemplates` 中以 `rawImplFiles = Set([opts.core, ...opts.templateImplFiles].filter(!.endsWith(".jni")))` 精确区分原始 `.jn` 实现体与模块蓝图视图 `bpViewFilesForMod(mk)`（同模块有 `.jni` 取 `.jni`，跨模块配对依赖取合并后的 `dep.file`），并用 3 级来源排序（`0 = 原始 .jn`、`1 = 合并 dep.file`、`2 = .jni`）保证原始 `.jn` 永远胜出 `TemplateDef.fn` / `ownerImpl`（`FC-R9`），彻底根治 `mergePairedAst` 拼接头造成的跨模块配对泛型形参互换/改名错绑（`h43`–`h46`）；
   - **B1**（统一蓝图契约收集）：首遍改扫全部 `bpViewFilesForMod(mk)`，记录 `{ contracts, bpFn, bpImpl, bpFile }` 进 `bpContractsByKey`，覆盖本地 `.jni` 与跨模块配对 `dep.file`；
   - **B2**（`.jni`-only `import` 双侧可见）：`getDefDeclRefs` 携带 `bpViewFilesForMod(mk)` 解析原始 `.jn` 体；新增 `getBpDeclRefs(bpFile)` 以 `blueprints=[]` 独立解析蓝图视图（避开 `resolver.ts:1186-1194` 静默丢弃蓝图侧 `declRefs`），并沿 `onNodeMap` 将 `bpFile` 的 `declRefs` 合并写入 `TemplateDef.defDeclRefs`；
   - **B3**（定义模块裸名与严格导入解析）：重写 `resolveBareNameDeclKeyInMod`，搜索定义模块全部文件（含配对 `.jni` / 合并 `dep.file`），删除 `endsWith(":" + name)` 模糊扫描，改按 `ImportDecl.path` 经 `scope ?? flatScope(allLoadedFiles)` 精确解析来源模块（含 `pub import` 递归防环），根治 `.jni`-only 类型 `T is LocalP` 与同名异源类型 `T is P` 串台；
   - **随单订正 #3**：`effectiveSpinTemplateVis` 改传 `bpViewFilesForMod(mk)`，并在 `collectTemplates` 自由函数与固有方法两处 `else` 分支同步执行 `prev.templateVis = maxVis(prev.templateVis, effVis)`，防止 `.jn` 省略 `pub` 时阶段 2 漏报 `E0521`；
   - **随单订正 #9**：`canonicalTypeArgKey` 的 `TypeFn` 分支追加返回错误规格 `t.ret.error` 规范化后缀（`-` / `!*` / `!target` / `!(targets)`），保证 `fn(i64) -> i64` 与 `fn(i64) -> i64 ! E` 生成两份独立 `.spun` 实例。
2. **S8 + 随单订正 #1 / #2（`compiler/src/sema/type_subst.ts` & `spin_weaver.ts` —— 根本解决）**：
   - 在 `type_subst.ts` 新增 `buildPairedFnContractRebindOptions`，按外层 `impl` 泛型形参 → 内层 `fn` 泛型形参 → 值形参（跳过 `self`）的词法遮蔽顺序用 `Map` 去重构造 `typeParams`/`typeArgs`/`paramRename`（支持并行互换与单向改名），任一层数量失配失败关闭返回 `E0355_SPIN_EVAL_ERROR`（`FC-R10`）；
   - 复用单源 `rebindTraitContractExpr` 并扩展 `onNodeMap`（传播 `bpFile` `declRefs`）与 `onCapture`（跟踪全部块/语句/模式/闭包局部绑定作用域，改名目标落入当前活跃局部绑定即报 `E0355_SPIN_EVAL_ERROR`，`FC-R11`），彻底根治 `h47` 与跨模块改名契约错绑/静默捕获。
3. **F16 + 随单订正 #4 / #5 / #6（`compiler/src/verify/decl_check/decl_rules.ts` —— 根本解决）**：
   - 在 `checkSpunInstancePrivateRefs` 中删除未消费死表 `constMemberVis`，按宿主 `declKey` 建立 `constMemberByHead`，同时收集定义模块固有 `ImplDecl` 与 `StructDecl.members` 的 `ConstDecl`（合并 `.jni`/`.jn` 最高可见性，#5）；
   - 扫描全部 `FieldExpr`（不排除 `CallExpr.callee`，#6），同时支持 `dc.in.declRefs` 模块限定链（`__jn_mod$<enc>.P.C`）与未定型类型/别名 `IdentExpr`（`P.C` / 调用方别名 `type SI = lib.P` 经 `expandTypeAlias(dc, ...)` + `expandTypeWithModuleAliases` 展开，#4），命中更窄可见性立报阶段 2 `E0521`（根治 `h49` 与 C3/C4/C5/C6）。
4. **F17 + 用户裁定 Q6=A（`compiler/src/sema/type_subst.ts` & `E0104-N2` —— 根本解决）**：
   - 在 `canonicalImplTargetKey` 的 `serType` 中对 `TypeNullable`、`TypeRef`、`TypeArray`、`TypeSlice`、`TypeDyn`、`TypeResult` 6 类复合类型统一加括号消歧，使 `[]? i64` 与 `[](i64?)` 不再碰撞（根治 `h48`）；
   - 因 `frontend/blueprint_signature.ts#implKeyOf` 已复用同一真值源 `canonicalImplTargetKey`，本修改同源消除了既有基线语料 `E0104-N2`（`.jni` 声明 `impl W<([]u8)?> { pub fn f }`，`.jn` 实现 `impl W<[](u8?)> { pub fn f }`）此前因键碰撞漏报的 `E0115`。经用户决策 **Q6 = A** 确认，保持 `canonicalImplTargetKey` 单一真值源不加特判，将 `compiler/tests/spec_corpus/E0104/E0104-N2/case.jn` 期望同步为 `E0104, E0115`，并在本日志 §7 `impact-predict` 登记 `E0104-N2/{case.jn,case.jni}`。
5. **MB3 口径如实订正**：
   - 更正 §17.4 对 MB3 的表述：`compiler/tests/sema/spin_template_tests.ts` Test 26 锁定的是对 `findUnwovenSpinSites` 辅助函数的直接单元测试（覆盖跨模块无体 `.jni` 声明与作值点）；`compiler/src/sema/check.ts` 中调用 `findUnwovenSpinSites` 的断言属编译器内部防御性不变量（在纺纱器正确工作的前提下，合法源码无法在外部绕过纺纱到达该断言），因此 `check.ts` 接线不表述为外部源码端到端击杀，改为“辅助函数单测锁定 + `check.ts` 接线人工核验”。

### 18.2 失败关闭防线实测行号回填（`FC-R9`～`FC-R11`）

| 编号 | 落地位置（文件:行号） | 失败关闭动作与断言口径 |
| :--- | :--- | :--- |
| **FC-R9** | `compiler/src/sema/spin_weaver.ts:592-602,689-697` | `rawImplFiles` + `bpViewFilesForMod(mk)` 3 级来源排序（`0=原始 .jn` < `1=合并 dep.file` < `2=.jni`），强制原始 `.jn` 胜出 `TemplateDef.fn` / `ownerImpl`，防止 `mergePairedAst` 拼接头污染模板形参绑定 |
| **FC-R10** | `compiler/src/sema/type_subst.ts:2081-2111`、`compiler/src/sema/spin_weaver.ts:718-733` | `buildPairedFnContractRebindOptions` 在外层 `impl` 泛型、`fn` 泛型或值形参数量不一致时拒绝越界按位映射，返回 `{ ok: false, code: "E0355_SPIN_EVAL_ERROR" }` 并由 `collectTemplates` 立报 `E0355` |
| **FC-R11** | `compiler/src/sema/type_subst.ts:1468,1549-1589`、`compiler/src/sema/spin_weaver.ts:744-755` | `rebindTraitContractExpr` 全词法作用域跟踪局部绑定集合，一旦改名目标名落入当前活跃局部绑定（含 `o is some(v)`、`val`/`var`/`guard`/`for`/`while`/`match`/`catch`/闭包）触发 `onCapture` 回调，`collectTemplates` 失败关闭立报 `E0355` |

### 18.3 返工 3 提交记录

| 短哈希 | 提交说明 |
| :--- | :--- |
| `17747af93` | `[agy-code] fix(sema): S3-Spin-4 返工三 S7/S8/F15-F17、B1-B3 统一蓝图视图与随单订正`（含代码、测试、`c99_diff` S7/S8、4 份单分支语料与返工三修复卡 v2 / 快审记录） |
| `e01385f14` | `[agy-code] test(corpus): 按 Q6=A 同步 E0104-N2 期望为 E0104, E0115 并登记 impact-predict` |
| *(末次文档提交)* | 回填 `e01385f14` 提交态 `verify` 52/52 与 `--cross-check` 实测数字、回填 `FC-R9`～`FC-R11` 实测行号、补充 Q5/Q6 告知项与交接汇总（仅中性文档，不改代码） |

### 18.4 返工 3 改前红灯基线与提交态验证实测（代码验证态 `HEAD` = `e01385f14`）
1. **改前红灯基线（`eb5a14a6c`，代码同 `98e10a20e` 实测）**：
   - 18 格返工三探针脚本实测：`4 / 18` 通过、`14 / 18` 红灯——`h43`～`h49` **7/7 红**、`B3`（`.jni`-only 类型与同名异源 `P` 返 `333` 非 `123`）**红**、随单订正 `#2`（`C2` 捕获误报 `E0347` 非 `E0355`）、`#3`（`C3` 误报 `E0347` 漏 `E0521`）、`#4`（`C4` 漏 `E0521`）、`#5`（`C5` 漏 `E0521`）、`#6`（`C6` 漏 `E0521`）、`#9`（`C9` 撞实例误报 `E0345`）**6/6 红**；`B1` 3 格与 `B2` 1 格为防退步绿锁。
2. **改后探针与专项实测（`17747af93` / `e01385f14` 实测）**：
   - **89 格独立验收留出探针（`run_probes.mjs`）**：**`合计 89：符合 89，不符 0`**（`h01`–`h49` 与 `p01`–`p40` 全绿，双端 `jrt` + `C99` 全通过）；
   - **18 格返工三新增探针（`h43`–`h49` + `B1`×3 + `B2` + `B3` + `#2`/`#3`/`#4`/`#5`/`#6`/`#9`）**：**`18 / 18` PASS**；
   - **专项单测 `cd compiler && node tests/sema/spin_template_tests.ts`**：**`32 / 32` PASS**（新增 Test 28–32）；
   - **双后端黄金差分 `cd compiler && node tools/c99_diff.ts --filter spin_template`**：**`runtimeDiffPassed=2, compileOnlyDriverLimitPassed=0, exempt=0, failed=0`**（含新增跨模块配对包 `G8:spin_template:paired_pkg` 覆盖 S7/S8 64/32 位原生双端对拍）；
   - **定向语料与守卫**：`spec_corpus --only=E0114,E0115` **`92 / 92`**，`spec_corpus --only=E0355,E0521` **`48 / 48`**（含新增 4 条单分支语料 `E0355-P12`/`P13`、`E0521-N8`/`N9`），`spec_corpus --only=E0104` **`5 / 5`**，`tsc --noEmit` **0 错误**，`bound_entry_guard` **0 违规**，`lower_import_guard` **0 违规（47/47）**。
3. **主控自检 `node tools/orchestrator.ts verify`（`e01385f1`，耗时 `2185.9s`，已入账）**：
   - **Preflight**：`PASS`（`6 impact_scan` 预期外变化 **0**；`8 patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，较基准七列全 **`+0`**；`9 formal_check` SKIP，`formal/` 未触碰）；
   - **`regress`**：**`52 / 52` PASS**；
   - **`regress --catalog`**：**一致**。
4. **全量交叉核验与零污染核验（`e01385f14` 实测）**：
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**PASS**（`3602 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0，耗时 562.6 秒`）；
   - 仓库 `.spun/` 残留目录：**`0`**。
5. **台账与提案**：无需更新台账（`D493` 与单外两项依 Q5 登记于下方需留意事项，不扩本单）；`P-30 v2` 与 `proposal/README.md` 维持 `🔎 自检通过，待独立验收`。

---

## 需留意事项（告知）

- **用户裁定 Q5 单外边界留待后续排期核查（本单严格不扩）**：
  1. 台账 **`D493`**（基线普通 `fn` 的配对蓝图契约按名字错绑），与 `@spin fn` 独立；
  2. `compiler/src/sema/type_subst.ts#buildTraitContractRebindOptions` 未将 Trait 方法级 `const` 泛型形参同步写入 `paramRename`；
  3. `compiler/src/frontend/blueprint_signature.ts` 自身 `ser`（约 `:214`、`:222`）对 `[]i64?` 等复合类型仍存在同类序列化歧义（`implKeyOf` 已走单一真值源 `canonicalImplTargetKey` 消除 `impl` 键碰撞，但 `ser` 在其余签名比对位置留待后续专题清理）。
- **用户裁定 Q6=A 同源补齐 `E0104-N2` `E0115`**：F17 对 `canonicalImplTargetKey` 6 类复合类型括号化消歧后，复用该单一真值源的 `blueprint_signature.ts#implKeyOf` 同源消除 `([]u8)?` 与 `[](u8?)` 键碰撞，使既有基线语料 `compiler/tests/spec_corpus/E0104/E0104-N2/{case.jn,case.jni}` 除既有 `E0104` 外补报符合 `surface/02 §1` 的 `E0115`。已按用户决策 Q6=A 更新 `E0104-N2/case.jn` 期望为 `E0104, E0115` 并在 §7 `impact-predict` 登记该 2 个路径。
- **MB3 撤回变异口径更正**：`spin_template_tests.ts` Test 26 直接单测 `findUnwovenSpinSites` 辅助函数；`check.ts` 中的未编织断言属编译器内部防御性不变量，不表述为外部源码端到端击杀。
- **用户裁定 Q4 / `R5=A` 落盘与规范同步**：`pub`/`pkg @spin fn` 模板内裸类型头静态关联成员（如 `Box.ps()`）按两阶段精确 `E0521` 落地——定义处全候选不可见立报 `E0521`，公私候选并存时延至 `.spun` 展开体全量定型后对全部带 `inst.callee.fn` 节点（含 `@operator` 与嵌套私有 `@spin fn`）复查报 `E0521`；已同批修订 `R19 §5.3` 与 `R15 E0521` 并通过 `diag-sync`/`diag-check`。
- **`decl_index.ts#constMethodBodies` 登记后续核查**：按用户决策 Q4 口径，本单不扩展 `compiler/src/verify/decl_check/decl_index.ts` 中 `constMethodBodies`（按 `owner.name` 建键），留待后续排期专题核查互不重叠固有 `impl` 同名 `const fn` 场景。
- **依赖模块内部 `E0521` 口径**：遵循现行逐文件检查语义——独立 `jenny check` 依赖模块时即触发定义处 `E0521`；入口模块通过 `.spun` 展开该依赖模板时同时受阶段 2 `checkSpunInstancePrivateRefs` 复查守护。
- **用户裁定 Q1 = A 落盘**：普通（非 `@spin`）函数内允许常量区间 `@spin for $k in lo..hi` / `lo..=hi` 展开，已写入 `R19` 权威正文与正反例覆盖；同时订正第 0 步设计卡 §8 第 5 条关于 `p19` 宿主的笔误。
- **规范/提案旧编号与报码措辞订正**：同批将 `P-30 §3.4.3` 的旧编号 `E0111` 订正为现行 `E0316`，将 `P-30` F.6 #5 附录 K 指出的“之前报 `E0109`”订正为“此前解析期报 `E0105`”；返工轮订正 `R19 §5.4` `E0356` 主位置条文及编译器内错指的 `R19` 节号（`@spin for` → `§5.2`、`backend/c99/context.ts` `§6.4` → `§5.3`）。
- **参考执行工具同步透传 `wovenCores`**：新增 `E0355-P6..P8` `@spin fn` 正例语料暴露 `corpus.ts`/`ref_exec_lib.ts`/`corpus_bundle_lib.ts`/`fuzz.ts` 此前向 `jrt` 传未编织 Surface AST，返工轮已同源补齐 `wovenCores` 透传，使 `E23` 与 `E24` 均可真正运行 `.spun` 编织体。
- **历史探针预期变化**：`docs/tests/2026-12-11_metaprog_rereview_probes/r02_spin_error_stmt_today.jn` 因 `@spin error` 正式支持而由原 `E0105` 转为合法解析后的未声明名 `E0347`（已列入 `impact-predict`，`impact_scan` 预期外变化为 `0`）。
- **并行批 `B-20261215-fvm-5` 零重叠边界**：`compiler/src/fv/` 仅改 `fv/call_graph.ts`（+3 行）与 `fv/vir_lower.ts`（+8/-2 行）最小失败关闭分支，其余 `fv/` 文件与 `compiler/tests/fv/` 物理 0 触碰。
- **`E16X_FULL_TRIGGERS` 交叉核验**：因本单触及 `check_file.ts`、`jenny_cli.ts`、`spec_corpus.ts`、`corpus_bundle_lib.ts`，已在最终验证态 `35c3eb45c` 额外实跑 `spec_corpus.ts --cross-check`（3598×5 + CLI 抽检 16 差异 0）与仓库 `.spun/` 零残留核验。

---

## 流程摩擦

无
