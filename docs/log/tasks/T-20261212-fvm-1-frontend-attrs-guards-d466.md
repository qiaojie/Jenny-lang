# 任务日志：T-20261212-fvm-1-frontend-attrs-guards-d466（第 0 步触点扫描与设计卡）

- **任务 ID**：`T-20261212-fvm-1-frontend-attrs-guards-d466`（`FVM-1`）
- **所属批次**：`B-20261212-fvm-1`
- **工作分支**：`orch/T-20261212-fvm-1-frontend-attrs-guards-d466`
- **基准 `HEAD`**：`1564c1362`（对照基准：`develop`）
- **执行方**：`agy-code`（第 0 步）
- **交接单**：[`docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md`](../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)
- **权威依据**：
  - [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md)（`P41-Q1`～`Q13` 整案拍板，重点 §3.1–§3.2、§6–§7、§9 `P41-Q6`/`Q10`/`Q11`/`Q12`）
  - [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md)（`MVP-Q1`～`Q10` 整案拍板，重点 §1.2–§1.3、§2.1、§6.3 `FVM-1`、§8 `MVP-Q1`/`MVP-Q5`）
  - [`D466`](../../ledger/compiler.md#d466)（2026-12-12 用户拍板选 A，第 0 步实扫发现块结尾 `}` 语句同行省 `;` 高频存量，列为待用户裁定项 #1）

---

## 1. 基线实测复现（`develop` @ `1564c1362`）

对交接单指定 5 个基线探针运行 `node compiler/src/jenny.ts check <probe>`，实测结果如下：

| 探针（位于 `docs/tests/2026-12-11_p41_fv_mvp_review_probes/`） | 退出码 | 实测诊断数与首条诊断 | 落地后预期 |
| :--- | :-: | :--- | :--- |
| `b2_loop_invariant_newline.jn` | `1` | 5 条 `E0105_JN_PARSE_ERROR`（首条 `4:16` 期望 `{` 得 ASI `;`，次条 `5:9` 期望表达式得 `invariant`） | 退出码 `0`，零诊断通过 |
| `b3_verify_attr.jn` | `1` | 1 条 `E0112_UNKNOWN_ATTRIBUTE`（`1:1` `@verify` 未登记） | 退出码 `0`，零诊断通过 |
| `x1_brace_on_own_line.jn` | `1` | 4 条 `E0105_JN_PARSE_ERROR`（首条 `4:16` `while i < n` 后换行接 `{` 期望 `{` 得 ASI `;`） | 退出码 `0`，零诊断通过 |
| `x2_decreases_as_ident_line_start.jn` | `0` | 0 诊断（`var decreases: i64 = 1` + 行首 `decreases = decreases + x`） | 保持退出码 `0`，零诊断 |
| `x17_same_line_two_stmts_no_semi.jn` | `0` | 0 诊断（第 5 行 `val x: i64 = 2 decreases = decreases + x` 未报 `E0105`） | 退出码 `1`，报 `E0105_JN_PARSE_ERROR` |

---

## 2. `D466` 全仓实扫（检索口径与实测清单）

### 2.1 检索目录与扫描口径

- **扫描范围**：
  1. 全仓 `.jn` / `.jni`（与 `compiler/tools/impact_scan.ts` 同口径：根目录递归扫描，排除 `.git/`、`node_modules/`、`perf_probes/`、`docs/design/archive/`），共实扫 **9,533** 个文件（其中 `compiler/tests/spec_corpus/`、`library/`、`benchmarks/`、`compiler/tests/` 合计 **4,482** 个文件）；
  2. `docs/design/specs/**/*.md` 内全部 ```` ```jenny ```` / ```` ```jenny_decl ```` / ```` ```jenny_test ```` 代码块，共实扫 **146** 个代码块；
  3. `compiler/tools/**/*.ts` 与 `compiler/tests/**/*.ts` 中内联 Jenny 源码片段，检索命令：
     - `rg -n '(if|while|for|guard|mask|uncheck|rcheck) [^\n;{}]+\{[^}\n]*\}\s+(return|val|var|if|while|for|break|continue|drop|raise|[a-z_][a-z0-9_]*\s*[=(\.])' compiler/tools/ compiler/tests/ -g '*.ts'`
     - `rg -n '(val|var) [^;\n]+\s{2,}(return|[a-z_][a-z0-9_]*\s*[=+-])' compiler/tools/ compiler/tests/ -g '*.ts'`
- **判定探针**：在 `Parser.prototype.parseBlock` 解析每条语句后检查下一 token `nxt`（先经反例 `x17_same_line_two_stmts_no_semi.jn` 实测确认准确命中第 5 行第 20 列 `decreases`）。

### 2.2 实测发现 1：词法器未注入 ASI 的两类合法换行（`parseBlock` 必须识别为换行分隔）

实测扫描 `nxt.kind !== "semi" && nxt.value !== "}" && nxt.kind !== "eof"` 时，跨行语句（`nxt.span.startLine > stmt.span.endLine`）命中 **37 处**，全部属于两类**合法换行书写、但词法器按规则未注入 ASI `semi`** 的情形：
1. **括号内多行闭包体（`lexer.ts:449` `depth > 0` 抑制 ASI）**：命中 `library/std/slice/ops.jni:109-114`（`chunks_mut(..., fn[...](c) { ... })`）、`library/std/cmp/mod.jni:391-413`、`E0114-P25/case.jn:20-21`、`E0202-N13.jn:15-16`、`E0224-N1.jn:13-14` 等；
2. **换行后首 token 为 `mask`（`lexer.ts:103` `LINE_START_CONTINUE` 含 `"mask"`）**：命中 17 个 `spec_corpus` 文件（`E0201-N48/P19`、`E0203-P5`、`E0204-N1/P1/P2`、`E0340-N18`、`E0345-N198`、`E0348-N23`、`E0505-N1/N2/P1`、`E0610-P1`、`E0611-N11/N17/P1/P2`）与 `compiler/tests/parser/corpus/full_constructs.jn:80-81`。

**结论**：词法器已为每个原始 token 精确记录 `newlineBefore: boolean` 与行号 `span.startLine`（`lexer.ts:178`）。因此 `parseBlock` 判定相邻语句间存在合法分隔的充要条件为：
`nxt.kind === "semi" || nxt.value === "}" || nxt.kind === "eof" || nxt.newlineBefore || nxt.span.startLine > stmt.span.endLine`。
仅当两条语句处于**同一行且中间无 `;`** 时才构成无分隔违例，完全符合 `R14 §1.4` 原文且对上述 37 处合法换行零误伤。

### 2.3 实测发现 2：全仓同行无 `;` 命中分布（触发待用户裁定项 #1）

按“前一条语句是否以块 `}` 结尾（`GuardStmt`/`ForStmt`/`WhileStmt`/`MaskStmt`/`UncheckStmt`/`RcheckStmt` 或 `ExprStmt` 顶层为 `IfExpr`/`MatchExpr`/`SpinExpr`）”分两类统计：

| 区域 | 非块语句同行无 `;`（如 `val y: i64 = c  return y`） | 块结尾 `}` 后同行无 `;`（如 `if v.b { return 7 } return 0` / `for i in 0..3 { ... } return s`） | 合计 |
| :--- | ---: | ---: | ---: |
| `library/`（`std/` + `builtin/`） | **0** | **0** | **0** |
| `benchmarks/` | **0** | **0** | **0** |
| `docs/design/specs/`（146 块） | **0** | **0** | **0** |
| `compiler/tests/spec_corpus/` | **17 个文件**（`E0345-N269/N270/N271/N275/N276/N277/N278/N279/N280/N281/N282/N284/N286/N289/N290/N291/P78`） | **11 个文件**（9 个 `simd/mod.jn`：`E0204-N10/P9`、`E0207-N30/P15`、`E0339-P9`、`E0345-N95/N96/P38/P40`；2 个 `for`：`E0345-N41`、`E0345-N45`） | **28 个文件** |
| `compiler/tools/` 与 `compiler/tests/**/*.ts` 内联 | **0 处** | **53 处**（`compiler/tools/soundness_matrix.ts` **52 处** + `compiler/tests/sema/pkg_identity_tests.ts:69` **1 处**） | **53 处** |
| `docs/tests/*_probes/`（历史留出探针，不改写，计入 `impact_scan`） | **36 个文件**（12 个基线零错含 `x17`；24 个基线已有错） | **104 个文件**（59 个基线零错；45 个基线已有错） | **140 个文件** |

> **关键观察**：在 `soundness_matrix.ts` 的 52 处命中中，作者在同一行普通语句间均显式写了 `;`（如 `var s: i64 = 0; for i in 0..=2 { s = s + i.as<i64>() } return s`），仅在块结尾 `}` 后自然省略了 `;`；连同 `spec_corpus`（11 文件）、`pkg_identity_tests.ts`（1 处）及历史验收探针（104 文件），“块结尾 `}` 后同行省 `;`”共命中 **115 个 `.jn` 文件 + 53 处 TS 内联代码**，而非块语句同行省 `;` 则全是明确笔误（17 个 `E0345` 语料 + 36 个历史探针含 `x17`）。故在 §8 列为**待用户裁定项 #1**（推荐方案 B：块结尾 `}` 自终结免 `;`，非块语句同行无 `;` 严报 `E0105`）。

---

## 3. 设计卡：改什么 / 不改什么

### 3.1 文法真值源与前端解析（`R14` → `grammar-sync` + `frontend/` + `syntax/` + `core/`）

1. **零新全局保留字 + 上下文关键字 `decreases`**：
   - `R14 §1.2` 49 个全局保留字**不变**；在“上下文关键字”段落补列 `decreases`（仅在 `while` / `for` 循环头完整条件/迭代源之后的子句位与 `.jn` 函数头契约区生效；其余所有位置为普通标识符）。
   - `compiler/src/grammar/ebnf_sync.ts`：`CONTEXTUAL_LITERAL_WHITELIST` 增加 `"decreases"`；`PUNCTUATION_LITERAL_WHITELIST` 增加 `";"`（供 `Block` 产生式引用）。
2. **`R14` 产生式与换行吸收明文（`PM1` / `MVP-Q1` / `PM2` / `P41-Q11`）**：
   - **`R14 §1.4`**：补齐明文“函数头（`mask` / `requires` / `ensures` / `decreases`）与循环头（`invariant` / `decreases`）的头部子句之间、以及头与块起始 `{` 之间由解析器层吸收换行，不进入词法续行集 `LINE_START_CONTINUE`”。
   - **`R14 §1.4.1` 第 2 条**：条件位构造表达式抑制列表中补列 `decreases`（`requires` / `ensures` / `invariant` / `decreases`）。
   - **`R14 附录 A` 精确 EBNF（新增 1 条产生式 `DecreasesClause`，总产生式 `150 → 151`）**：
     ```ebnf
     FnHeader        = [ Visibility ] , [ "async" | "iter" ] , "fn" , [ Ident ] , [ TypeParams ] ,
                       "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] ,
                       [ MaskClause ] , { ContractClause } , [ DecreasesClause ] ;
     DecreasesClause = "decreases" , Expr , { "," , Expr } ;   (* 仅允许写于 .jn 函数实现与 while/for 循环头；至多一条，不参与 E0114 配对；decreases 为上下文关键字 *)
     ForStmt         = [ Label ] , "for" , ( ForBinding , [ "," , ForBinding ] | [ "own" ] , TuplePattern ) ,
                       "in" , [ "own" ] , Expr , { InvariantClause } , [ DecreasesClause ] , Block ;
     WhileStmt       = [ Label ] , "while" , Expr , { InvariantClause } , [ DecreasesClause ] , Block ;
     ```
   - **`Block` 产生式（依待用户裁定项 #1 选定最终写法）**：
     - 若选推荐方案 B（块结尾 `}` 语句自终结免 `;`）：明确 `Block` 语句间由 `";"` / `"\n"` 分隔，块结尾语句（`GuardStmt` / `ForStmt` / `WhileStmt` / `MaskStmt` / `UncheckStmt` / `RcheckStmt` / 顶层 `IfExpr` / `MatchExpr` / `SpinExpr`）自身以 `}` 终结、同行可省 `;`；
     - 若选方案 A（全语句严禁同行省 `;`）：`Block = "{" , { Stmt , ( ";" | "\n" ) } , [ Stmt | Expr ] , [ ";" | "\n" ] , "}" ;`。
3. **解析器消歧实现（零扩 `LINE_START_CONTINUE`，零歧义证明）**：
   - **词法层 `lexer.ts` 不修改**（`LINE_START_CONTINUE` 保持现行 6 词不变）。
   - **`rd_parser.ts` 新增共享辅助 `parseDecreasesClause(): Expr[]` 与 `parseLoopClauses(): { invariants?: Expr[]; decreases?: Expr[] }`**（供 `syntax/control_flow/index.ts` 与 `parseFnDecl` 复用）：
     - `parseLoopClauses()` 在 `while <Cond>` / `for ... in <Iter>` 调用完 `p.parseCondExpr()` 之后执行：
       1. 循环：`p.skipSemis()`；若 `p.at("invariant")` → 消费 `invariant`，以 `p.parseCondExpr()` 解析表达式推入 `invariants`；
       2. 若 `p.peek().kind === "ident" && p.peek().value === "decreases"` → 消费 `decreases`，以 `p.parseCondExpr()` + `,` 列表解析表达式（若已存在 `decreases`，仍消费完整列表恢复并报 `E0105`“同一循环至多只能有一条 `decreases` 子句”）；
       3. 其余退出循环，随后 `p.skipSemis()` 再进入 `p.parseBlock()`。
     - **零歧义证明**：
       - `while a < decreases { ... }`：`decreases` 位于 `<` 右操作数位，被 `parseCondExpr()` 作为 `IdentExpr` 完整吸收，退出 `parseCondExpr()` 后下一个 token 为 `{`，不触发子句识别；
       - `for x in decreases { ... }`：`decreases` 位于迭代源位，被 `parseCondExpr()` 吸收，随后遇 `{`；
       - `for x in decreases decreases n - x { ... }`：首 `decreases` 被 `parseCondExpr()` 吸收为 `IdentExpr`，次 `decreases` 位于完整表达式后的子句位被识别为 `DecreasesClause`；
       - `val decreases = 1` / 行首 `decreases = decreases + x`：位于块内语句起始位而非循环头/函数头子句位，且 `decreases` 不在 `LINE_START_CONTINUE`，按普通标识符解析（`x2` 100% 合法）；
       - `while i < n\n{\n...}`（`x1`）与 `for i in 0..n\n{\n...}`：`parseLoopClauses()` 出口的 `p.skipSemis()` 吸收换行 ASI `;`，直接进入 `p.parseBlock()`；
       - `while x is S { a }\n invariant a > 0\n{ ... }`：在 `rd_parser.ts:1578` 字段模式消歧与 `condEndsWithBlock()`（`:685`）中，仅在跳过 ASI `semi` 后前瞻遇到 `{` 或（在循环条件位中）`invariant` / `decreases` 且最终接 `{` 时采纳字段模式，避免把 `{ a }` 误吞为循环体。
     - **`parseFnDecl`（`rd_parser.ts:1300-1346`）**：
       - 在契约循环之后（及交错位置）识别 `decreases`（`peek().kind === "ident" && peek().value === "decreases"`）：
         - 若同一函数出现多条 `decreases`：报 `E0105`（消费表达式列表恢复）；
         - 若 `this.file.endsWith(".jni")`（蓝图文件）：报 `E0105_JNI_PARSE_ERROR`（“函数 `decreases` 子句属于停机证明实现细节，只能写在 `.jn` 实现侧，不能写在 `.jni` 蓝图声明中”）；
         - 若函数无函数体（`body === null` 且非 `.jni`，如 `trait` 抽象方法）或 `isConst`：报 `E0105`（`decreases` 仅允许附着于有函数体的 `.jn` 函数实现）；
       - 将结果挂到 `FnDecl.decreases`（未写时不设键，保证 `builtins_ast.gen.ts` 零变化）。
4. **AST 扩展、往返打印与真值源生成**：
   - `frontend/surface_ast.ts` & `core/ast.ts`：
     - `WhileStmt`、`ForStmt` 增加可选只读字段 `readonly invariants?: readonly Expr[];`、`readonly decreases?: readonly Expr[];`；
     - `FnDecl` 增加可选只读字段 `readonly decreases?: readonly Expr[];`；
   - `core/lower.ts`：`copyFields` 已递归遍历非 `NON_CHILD_KEYS` 的全部数组/对象字段，**自动无损传递 `invariants` / `decreases`**（不加特判）；
   - `frontend/ast_printer.ts`：`printStmt` 的 `ForStmt`/`WhileStmt` 分支与 `printFnDecl` 同步打印 `invariant ...` / `decreases ...`（表达式均经 `printCond` 保护），守 `E8` 往返恒等；
   - `syntax/fn_contract/index.ts`：`covers` 追加 `"DecreasesClause"`；
   - `grammar/production_probes.ts`：补充 `DecreasesClause` 探测谓词（命中 `FnDecl.decreases` / `WhileStmt.decreases` / `ForStmt.decreases`），并更新 `tests/parser/coverage_table.ts`、`tests/grammar/run_tests.ts`（150 → 151）、`tests/parser/run_tests.ts` 计数；
   - 运行 `node src/jenny.ts grammar-sync` 重新生成三件套（`jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`）。

### 3.2 属性登记、配对比较与 `R15` 诊断码族（`R16` / `R15` / `rd_parser` / `blueprint_signature`）

1. **`R16 §2` 属性真值源同步（`attr-sync`）**：
   - 新增 **`@verify`**：状态 `现行`｜类别 `声明`｜附着位置 `FnDecl、StructDecl`｜参数 `可选一个字符串字面量（"panic_free" / "contracts" / "full"，缺省 "contracts"；非法档位或多余参数报 E0112）`｜定义处 `R05 §2.2、R01 §3.1`。
   - 新增 **`@trusted`**：状态 `现行`｜类别 `实现`｜附着位置 `FnDecl、Stmt`｜参数 `一个字符串字面量（必填且非空，TCB 审计理由；空标注或空串报 E0112）`｜定义处 `R05 §2.2`。
   - 运行 `node src/jenny.ts attr-sync` 生成 `compiler/src/attributes/registry.gen.ts`。
2. **属性校验与配对逻辑**：
   - `rd_parser.ts:checkAttributes`（`:1420-1473`）：
     - 复用已有 `spec.positions` 拦截 `@verify` 挂 `TraitDecl`/其他节点（`E0112`）及 `@trusted` 挂非 `FnDecl`/`Stmt`（`E0112`）；
     - 复用已有 `spec.category === "实现" && this.file.endsWith(".jni")` 拦截 `@trusted` 写于 `.jni`（`E0112`）；
     - 复用已有 `spec.arg === "opt_string"` 与 `spec.arg === "string"` 拦截参数个数/类型不符（`E0112`）；
     - 增补 `@verify` 档位白名单校验：当 `a.args.length === 1` 时 `decodeStringValue` 必须属于 `{"panic_free", "contracts", "full"}`，否则报 `E0112`；同一声明出现重复 `@verify` 时报 `E0112`；
     - 在非空字符串白名单（`:1459`）中加入 `"trusted"`（`@trusted("")` 报 `E0112`）；
     - `syntax/core_stmt/index.ts` 的 `AnnotatedStmt` 6 类简单语句白名单与 `parseBlock` 禁块尾表达式附着属性天然同时覆盖 `@trusted("理由")`（附着在 `if`/`while`/`for`/块尾表达式上均报 `E0112`）。
   - `frontend/blueprint_signature.ts`（`:394-429`）：
     - `DECL_ATTR_NAMES` 从 `ATTRIBUTES` 动态生成，自动纳入 `"verify"`、排除 `"trusted"`；
     - `attrText(a)` 对 `a.name === "verify"` 做档位归一化：无参 `@verify` / `@verify()` 规范化为 `@verify("contracts")`，使 `.jni` `@verify` 与 `.jn` `@verify("contracts")` 视为一致，而 `.jni` `@verify("full")` 与 `.jn` `@verify` 精确报 `E0114`（档位不一致）；
     - `.jni` 未声明 `@verify` 而 `.jn` 同键函数/结构体单方面加 `@verify`：现有 `attrDiffs` 自动报 `E0114`；
     - 仅存在于 `.jn` 的非 `pub` 私有函数/结构体（无 `.jni` 同键声明）：不进入 `fnDiffs`/`typeBodyDiffs` 且不触发 `E0115`，天然允许直接标 `@verify`（对齐 `P41-Q11`）；
     - `FnDecl.decreases` 不参与 `fnDiffs` 比较（对齐 `P41-Q11`）。
3. **`R15` 诊断码族与精确对照表（`diag-sync`，零死码）**：
   - 在 `R15 §1` 码族表正式新增：`| \`E08xx\` | 形式化验证（规约纯度、可证子集、目标证伪与求解器诊断；提示类警告归 \`W08xx\`） |`（置于 `E07xx` 与 `E09xx` 之间，不挤占 `E0715+`）；
   - 本单**不预占**任何 `FVM-2` 之后的求解器运行时码；经全仓实查，现行编译器尚无 `R05 §2.2` 契约纯度检查实现，现行 `R15` 157 码中亦无“规约表达式不纯”既有诊断码（`E0507` 为 Trait 前置加严），故依 `P41-Q6` 拍板与交接单 §2.2 第 2 条，在 `R15 §2` 顺排登记唯一 1 个新码 **`E0801_IMPURE_SPEC_EXPR`**（级别 `E`、状态 `现行`、定义处 `R01 §3.1、R05 §2.2`），并同步更新 `compiler/tests/diagnostics/run_tests.ts`（`E11` 计数快照 `157 → 158`、`used.size 123 → 124`）。

| 违例场景 | 诊断码 | 发射位置 | 既有 / 新增 |
| :--- | :--- | :--- | :--- |
| 同行双语句无 `;`（`D466` / `x17`） | `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR` | `frontend/rd_parser.ts#parseBlock` | 既有 |
| 循环/函数多条 `decreases`、空 `decreases`、`.jni` 或无体函数写 `decreases` | `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR` | `frontend/rd_parser.ts` / `syntax/control_flow/index.ts` | 既有 |
| `@verify` 挂 `TraitDecl`/非法位置、非法参数/未知档位、重复 `@verify` | `E0112_UNKNOWN_ATTRIBUTE` | `frontend/rd_parser.ts#checkAttributes` | 既有 |
| `@trusted` 写于 `.jni`、缺参/空串/多参、挂非法声明或非简单语句/块尾表达式 | `E0112_UNKNOWN_ATTRIBUTE` | `frontend/rd_parser.ts#checkAttributes` / `syntax/core_stmt/index.ts` | 既有 |
| 配对 `.jni`/`.jn` 两侧 `@verify` 档位不一致，或 `.jni` 未声明 `.jn` 单方面新增 | `E0114_BLUEPRINT_SIGNATURE_MISMATCH` | `frontend/blueprint_signature.ts#attrDiffs` | 既有 |
| 循环 `invariant` 非 `bool` | `E0345_TYPE_MISMATCH` | `verify/decl_check/check.ts#stmtCheck` | 既有 |
| 循环 / 函数 `decreases` 任一项非整型（`i8..i64`/`u8..u64`/`isize`/`usize`） | `E0345_TYPE_MISMATCH` | `verify/decl_check/check.ts` / `decl_rules.ts` | 既有 |
| `invariant` / `decreases` 含副作用（写操作、控制流跳转、堆/域分配、`mut`/`own` 实参、调用含 `mut`/`own` 形参或非空 `EffectSummary` 的函数）或误用 `result`/`old(...)` | **`E0801_IMPURE_SPEC_EXPR`** | 新增单源模块 `verify/spec_purity.ts`（由 `sema/check.ts` 统一调用） | **新增（1 码，无死码）** |

### 3.3 静态定型、纯度检查与覆盖不变式（`resolver` / `decl_check` / `spec_purity` / `ty_coverage`）

1. **名字解析（`resolve/resolver.ts`）**：
   - `ForStmt`（`:848-863`）：在 `inner` 绑定迭代变量（`itemPattern`/`item`/`second`）之后、`walkBlock(inner, s.body)` 之前，依次 `walkExpr(inner, e)` 遍历 `s.invariants` 与 `s.decreases`；
   - `WhileStmt`（`:864-870`）：在 `inner` 绑定 `isPatterns(s.cond)` 之后、`walkBlock(inner, s.body)` 之前，依次 `walkExpr(inner, e)` 遍历 `s.invariants` 与 `s.decreases`；
   - `walkFn`（`:929-947`）：在 `fn.contracts` 之后、`fn.body` 之前，依次 `walkExpr(inner, e)` 遍历 `fn.decreases`。
2. **静态定型（`verify/decl_check/check.ts` & `decl_rules.ts`）**：
   - 循环 `invariant`：在 `stmtCheck` 的 `ForStmt`（绑定 `inner` 后）与 `WhileStmt`（构建 `bodyEnv` 后）中，对每条 `e` 调用 `check(dc, e, BOOL, loopEnv, "循环 invariant")`（非 `bool` 报 `E0345`）；
   - 循环/函数 `decreases`：新增公共辅助 `checkDecreasesExprs(dc, exprs, env, where)`，对每项 `e` 执行 `check(dc, e, null, env, where)` 并取 `ty = expandTypeAlias(dc, synth(dc, e, env))`，用现行 `satisfiesCandidateSet(dc, ty, INT_SET, dc.state.ctx.typeParamSets)` 校验必须为整型（有/无符号整数，覆盖 `i8..i64`/`u8..u64`/`isize`/`usize` 及满足 `Int` 约束的泛型形参；浮点/布尔/复合体/切片等一律报 `E0345`）；
   - `ty_coverage.ts`（`E36`）：其反射遍历跳过 `NON_CHILD_KEYS` 自动进入 `WhileStmt.invariants`/`decreases`、`ForStmt.invariants`/`decreases` 与 `FnDecl.decreases`，无需手改即可强锁零未定型节点。
3. **单源纯度检查模块 `compiler/src/verify/spec_purity.ts`**（零平行状态表，纯函数，`E37`/`E43` 合规）：
   - 在 `sema/check.ts` 汇总 `declRes` 与 `effects`（无清单单文件模式 `pkg === null` 且模块存在循环 `invariant` 或 `decreases` 时，按需调用既有 `inferSingle(core)` 获取函数级 `EffectSummary`）之后统一运行一次，仅遍历当前模块 `WhileStmt.invariants`/`decreases`、`ForStmt.invariants`/`decreases` 与 `FnDecl.decreases`；
   - 失败关闭拦截全部副作用与非法规约构造（均报 `E0801_IMPURE_SPEC_EXPR`，落点精确至违规子节点 `span`）：
     1. 表达式块内任何写/控制流语句：`AssignStmt`（含复合赋值 `+=` 等）、`DropStmt`、`RaiseStmt`、`ReturnStmt`、`BreakStmt`、`ContinueStmt`、`YieldStmt`、`MaskStmt`、`UncheckStmt`、`RcheckStmt`、`WhileStmt`、`ForStmt`、`VarStmt`；
     2. 显式所有权/可变性转移或分配：`OwnExpr`、`NewExpr`（`new heap`/`new gc`/`new handle`/`new arena`/`new stack`）、`CallArg` 带 `mode === "mut" || mode === "own"`；
     3. 被调函数含写或副作用：解析被调者（覆盖 6 类调用路径——自由函数、实例方法、类型关联函数、用户 `@operator`、内建方法、函数值/闭包调用）：
        - 签名含 `mut self` / `own self` 或任一形参 `mode === "mut" || mode === "own"`；
        - 被调内建方法在 `BUILTIN_METHODS` 中标 `mut self` / `own self` 或 `mut` 形参（如 `Vec.push`/`swap`）；
        - 被调者为已知函数且其推导 `EffectSummary`（`effects.sets.get(fn)`）含任意能力标签（`CAP_TAGS`：`Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe`/`Lock`）或域分配标签（`AllocGC`/`AllocHandle`/`AccessDomainLocal`），或直接调用 `import c` / `std.{io,fs,net,env,proc}` 成员；
        - 对未知函数值（`fn(...)` 间接调用，静态无法确认无副作用）失败关闭报 `E0801`；
     4. 非法规约锚点：`ResultExpr`（`result`）与 `OldExpr`（`old(...)`）出现在循环 `invariant`/`decreases` 或函数 `decreases` 中一律报 `E0801`（`result`/`old` 仅属于函数 `ensures`）。

### 3.4 前后端擦除与规范正文同步

- **前后端擦除**：已逐文件核查（见 §4 触点矩阵），`backend/js/gen.ts`、`backend/lower/**`、`backend/c99/**`、`verify/borrow_cfg/build.ts`、`verify/ownership/**` 均只读 `WhileStmt.{cond,body}`、`ForStmt.{iter,body,...}`、`FnDecl.{contracts,body,...}`，并透传 `AnnotatedStmt.stmt`、忽略 `@verify`/`@trusted`；`core/safe_scope.ts` 仅收集 `attr.name === "safe"`，不会对 `@trusted` 误报 `W0307`。故**零需改动后端代码即实现 100% 透明擦除**。
- **规范正文同步**：
  - `docs/design/specs/reference/01_declarations_expressions_and_control_flow.md` §3.1：补入 `while` / `for` 循环头 `invariant` 与 `decreases` 子句语法与静态类型/纯度规则（引用 `E0345`、`E0801`、`R14`）；
  - `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` §1、§2.2：补入 `@verify`（声明属性配对 + `.jn` 私有函数/结构体允许直接标注）、`@trusted`（实现属性，禁写 `.jni`）、函数 `decreases`（`.jn` 专属，不进 `E0114` 配对）与 `invariant`/`decreases` 纯度及擦除说明；
  - `docs/ledger/compiler.md`：`D466` 状态轨迹在实现期更新为“已修，待独立验收”。

### 3.5 架构守卫（`E43` 第 9 条 / `E37`）与 `src/fv/` 懒加载骨架

1. **`compiler/tools/lower_import_guard.ts`（`E43`）**：
   - 更新文件头注释，同步反映现行 1～8 条规则并新增**第 9 条规则（`src/fv/**` 边界与反向隔离）**：
     - **9a（`src/fv/**` 出向白名单）**：仅允许导入 `node:*`、`src/fv/**`、`src/core/**`、`src/sema/**`、`src/check_file.ts`、`src/frontend/span.ts`；**严禁**导入 `src/verify/**`、`src/backend/**`、`runtime/**`、`src/jenny.ts`、`src/jenny_cli.ts` 及其他未列模块（含 `import type` / `export ... from` / 动态 `import()` / `import().T`）；
     - **9b（反向隔离禁令）**：`src/frontend/**`、`src/sema/**`、`src/verify/**`、`src/backend/**`、`runtime/**`、`src/check_file.ts`、`src/jenny.ts` **严禁**以任何方式（静态值/类型导入、re-export、动态 `import()`、`import().T`）导入 `src/fv/**`；
     - **9c（`src/jenny_cli.ts` 懒加载专规）**：对 `src/fv/**` 的导入**仅允许**以静态字符串字面量动态 `import("./fv/index.ts")`（`kind === "dynamic_import" && target === "src/fv/index.ts"`），**严禁**静态顶层 `import` / `import type` / `export` 或非字面量动态 `import()` 引入 `src/fv/**`；其余普通导入照常放行；
     - **注意防误伤**：`src/frontend/**`、`src/sema/**`、`src/verify/**`、`src/check_file.ts`、`src/jenny.ts`、`src/jenny_cli.ts` 中，`src/grammar/` 不在 9b 集合内（已实测 `rg 'import\(' compiler/src/` 确认仅 `grammar/ebnf_sync.ts` 与 `grammar/checklist_evidence.ts` 含非字面量动态 `import()`，9b/9c 覆盖的全部文件当前均为 0 动态 `import()`，零误伤）；对非 1～8 既管目录的 9b/9c 文件，仅应用 9b/9c 约束，不额外施加 1～8 条限制。
   - `--self-test` 补充第 9 条规则 7 组正反例：
     1. `fv/` 导入 `verify/ownership_checker.ts`（含 `import type`）→ 拦；
     2. `fv/` 导入 `backend/lower/index.ts`、`runtime/jrt.ts`、`jenny.ts`、`jenny_cli.ts` → 拦；
     3. `fv/` 合法导入 `core/ast.ts`、`sema/check.ts`、`check_file.ts`、`frontend/span.ts`、`node:fs`、`./types.ts` → 放行；
     4. `check_file.ts` 与 `jenny.ts` 静态或动态导入 `fv/index.ts` → 拦；
     5. `frontend/`、`sema/`、`verify/`、`backend/`、`runtime/` 反向导入 `fv/types.ts` → 拦；
     6. `jenny_cli.ts` 顶层静态 `import`（含 `import type`）`./fv/index.ts` 或导入非入口 `./fv/types.ts` → 拦；
     7. `jenny_cli.ts` 静态字符串字面量 `await import("./fv/index.ts")` → 放行。
2. **`compiler/tools/state_guard.ts`（`E37`）**：
   - 已核查 `state_guard.ts:231` 与 `state_scan.ts:44,65-73`：`scanState(srcDir)` 递归遍历整个 `compiler/src/` 下全部 `.ts` 文件，**已天然覆盖 `compiler/src/fv/**`**，无需修改 `state_guard.ts`；新建的 `src/fv/{types,index}.ts` 严格零模块级可变状态。
3. **最小 `src/fv/` 骨架与 `jenny_cli.ts` 懒加载接入**：
   - 新建 `compiler/src/fv/types.ts`：声明 `VerifyLevel = "panic_free" | "contracts" | "full"`、`VerifyOptions`（含 `target`、`level?`、`all?`、`fn?`、`targetBits?`、`timeoutMs?`、`rlimit?`、`z3Bin?`、`tcbReport?`、`json?`）；
   - 新建 `compiler/src/fv/index.ts`：导出 `runVerifyCli(args: readonly string[]): Promise<number>`（打印清晰提示“形式化验证求解核尚未落地（排期 FVM-2）”并返回退出码 `2`；`--json` 时输出合法 JSON 状态对象；不导入 `verify/`/`backend/`/`runtime/`/`jenny*`）；
   - `compiler/src/jenny_cli.ts`：`USAGE` 补 `verify` 用法说明；`runJennyCli` 在 `cmd === "verify"` 分支以 `const { runVerifyCli } = await import("./fv/index.ts"); return runVerifyCli(argv.slice(1));` 懒加载，保证 `runJennySync` 及 `check`/`run`/`build`/`test` 零加载开销（`E38` 锁耗时）。

### 3.6 明确不改什么（含并发车道防撞核查）

- **严禁触碰的并发隔离目录/文件（零修改）**：
  - `docs/design/specs/reference/03_traits_and_generics.md`（`R03`）
  - `docs/design/specs/reference/19_comptime_and_spin.md`（`R19`）
  - `library/builtin/*.jni`（及 `sema/builtins.gen.ts` / `sema/builtins_ast.gen.ts` / `R17`）
  - `compiler/src/syntax/spin_meta/`
  - `compiler/src/verify/ownership/`
  - `compiler/src/backend/lower/`
  - `compiler/src/backend/c99/`
  - `compiler/runtime/jrt.ts`（及全部 `compiler/runtime/`）
  - `runtime/c99/`
  - `library/std/`
  - `formal/`
- **明确不在本单范围**：
  - 不实现 VIR / Loop Cut / VCGen / SMT-LIB2 / Z3 驱动（留待 `FVM-2`～`FVM-3b`）；
  - 不拆分 `E51`/`E52` 回归门禁（留待 `FVM-4`）；
  - 不实现 Phase 2 语法（`spec fn`、`forall`/`exists`、`==>`、`ghost`/`proof`/`assume`、`ensures_err`、`@refines`、`@verify` on `TraitDecl`、`--runtime-checks`）；
  - 不修改 `verify/bounds_prover.ts`、`uncheck` 或 `E0711` 放行口径；
  - 不修改 `compiler/src/frontend/lexer.ts` 的 `LINE_START_CONTINUE`；
  - 不修改全局 `docs/tests/fuzz_seeds.json`（只追加本批次 `docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json`）。

---

## 4. 全链路 AST 消费点与浅拷贝触点矩阵（零平行状态表确认）

检索命令（`rg`）：
- `rg -n 'kind:\s*"(WhileStmt|ForStmt|FnDecl)"' compiler/src/`
- `rg -l '\b(WhileStmt|ForStmt)\b' compiler/src/ | sort`
- `rg -l '\bFnDecl\b' compiler/src/ | sort`
- `rg -l '\bAnnotatedStmt\b' compiler/src/ | sort`

核对结论：**本单不新增任何平行状态表或按裸名索引的第二张表**；全部新字段均为 AST 可选只读子节点（`invariants?: readonly Expr[]`、`decreases?: readonly Expr[]`），沿现有单源流水线流动。

### 4.1 `WhileStmt` / `ForStmt` 全部命中文件（24 文件逐项核查）

| 文件 | 改 / 不改 | 原因 |
| :--- | :-: | :--- |
| `compiler/src/frontend/surface_ast.ts` | **改** | `WhileStmt`/`ForStmt` 增 `invariants?: readonly Expr[]`、`decreases?: readonly Expr[]` |
| `compiler/src/core/ast.ts` | **改** | Core `WhileStmt`/`ForStmt` 同步增同构只读字段 |
| `compiler/src/syntax/control_flow/index.ts` | **改** | `parseWhile`/`parseFor` 调用 `p.parseLoopClauses()` 并写入新字段（唯一构造点） |
| `compiler/src/frontend/ast_printer.ts` | **改** | `printStmt` 往返打印 `invariants`/`decreases`（守 `E8`） |
| `compiler/src/grammar/jenny_grammar.spec.ts` | **改（生成）** | `grammar-sync` 自动生成 |
| `compiler/src/grammar/production_probes.ts` | **改** | 补 `DecreasesClause` 探测谓词 |
| `compiler/src/resolve/resolver.ts` | **改** | `ForStmt`/`WhileStmt` 在循环体作用域 `walkExpr` 遍历 `invariants`/`decreases` |
| `compiler/src/verify/decl_check/check.ts` | **改** | `ForStmt`/`WhileStmt` 对 `invariants` 判 `bool`、对 `decreases` 判 `INT_SET` |
| `compiler/src/sema/spin_prune.ts` | **改** | `pruneStmt`（`:1055-1074`）同步修剪 `invariants`/`decreases` 内可能出现的 `@spin if`，守零残留断言（见 §9 确认项 #4） |
| `compiler/src/sema/type_subst.ts` | **改** | `rwStmt`（`:1616-1637`）浅拷贝 `ForStmt`/`WhileStmt` 时同步代换 `invariants`/`decreases`（防复制丢键） |
| `compiler/src/frontend/surface_terms.ts` | 不改 | 仅统计存储/引用构造器语义项；若需覆写可透传，无需改现有基线 |
| `compiler/src/verify/ty_coverage.ts` | 不改 | 反射递归遍历非 `NON_CHILD_KEYS` 字段，自动校验 `invariants`/`decreases` 零缺 `ty` |
| `compiler/src/verify/borrow_cfg/build.ts` | 不改 | 循环规约在运行期擦除且经 `spec_purity.ts` 禁写/`own`/`mut`，不进所有权借用 CFG |
| `compiler/src/verify/bounds_prover.ts` | 不改 | Phase 1 铁律解耦，不改 `uncheck`/`E0711` |
| `compiler/src/verify/decl_check/solver.ts` | 不改 | 仅处理 `ForStmt` 区间端点，与 `invariants`/`decreases` 正交 |
| `compiler/src/verify/decl_check/synth.ts` | 不改 | 仅做 `while true` / `break` 发散性分析，不受循环规约影响 |
| `compiler/src/verify/effect_inferencer.ts` | 不改 | `invariants`/`decreases` 运行期擦除，不产生运行期效果（副作用由 `spec_purity.ts` 静态拦截） |
| `compiler/src/verify/ffi/unsafe_boundary.ts` | 不改 | 规约内 `@unsafe_api` 调用含 `Unsafe` 效果，由 `spec_purity.ts` 统一报 `E0801` |
| `compiler/src/backend/lower/{mono,cleanup,gc_roots,gc_guards}.ts` | 不改 | 透明擦除（且位于并发禁改清单） |
| `compiler/src/backend/js/{gen,arena_elide}.ts` | 不改 | 透明擦除，仅生成 `cond`/`iter`/`body` |
| `compiler/src/backend/c99/{emit_pat,emit_stmt}.ts` | 不改 | 透明擦除（且位于并发禁改清单） |

### 4.2 `FnDecl` 关键触点核查（构造点、浅拷贝点与消费点）

- **唯一源码构造点**：`compiler/src/frontend/rd_parser.ts:1331`（**改**：挂接 `decreases`）；合成构造点 `borrow_cfg/build.ts:1769`、`backend/js/gen.ts:2917`、`backend/c99/context.ts:1009`（均为测试块合成 `FnDecl`，无 `decreases`，可选字段天然兼容，**不改**）。
- **需改动消费/浅拷贝点**：
  - `frontend/surface_ast.ts`、`core/ast.ts`（增 `decreases?: readonly Expr[]`）；
  - `frontend/ast_printer.ts`（`printFnDecl` 打印 `decreases`）；
  - `frontend/blueprint_signature.ts`（`attrText` 对 `@verify` 档位归一化；`decreases` 不参与 `E0114`）；
  - `resolve/resolver.ts`（`walkFn` 遍历 `fn.decreases`）；
  - `verify/decl_check/decl_rules.ts`（`visitFn` 对 `d.decreases` 判整型 `INT_SET`）；
  - `sema/spin_prune.ts`（`pruneFnLike` 同步修剪 `decl.decreases`）；
  - `sema/type_subst.ts`（若有 `FnDecl` 浅拷贝，不丢 `decreases`；核查已用 `...` 透传或只代换体，同步覆盖 `decreases`）；
- **确认不改的消费点**：`core/lower.ts`（`copyFields` 自动递降）、`core/safe_scope.ts`（只认 `safe`）、`verify/ty_coverage.ts`（自动反射遍历）、`verify/syntax_checker.ts`（只读 `contracts`/`body`/`vis`）、`verify/ownership/`、`backend/lower/**`、`backend/js/**`、`backend/c99/**`、`sema/builtins_ast.gen.ts`（均零需改动）。

### 4.3 `AnnotatedStmt` 全部消费点核查（`@trusted` 挂 `Stmt` 透明擦除验证）

已实测 grep 全仓 `case "AnnotatedStmt"` 全部 12 处消费点：`resolve/resolver.ts:835`、`verify/decl_check/check.ts:2572`、`verify/borrow_cfg/build.ts:1042`、`sema/spin_prune.ts:1100`、`sema/type_subst.ts:1654`、`frontend/surface_terms.ts:148`、`frontend/ast_printer.ts:487`、`backend/lower/{mono:2152,cleanup:466,gc_roots:560/1206,gc_guards:1781}`、`backend/js/{gen:3263,arena_elide:807/1836}`、`backend/c99/emit_stmt.ts:246`，全部**无条件透传 `s.stmt`**；`core/safe_scope.ts:105` 仅筛选 `isValidSafeAttr(ann.attr)`，对 `@trusted` 静默忽略且不报 `W0307`。故语句级 `@trusted("理由")` 零后端改动即天然擦除等价！

---

## 5. 编号必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线内容（按 AST 消费点与守卫边界系统清点） | 违例时的确定性诊断 / 断言 |
| :-: | :--- | :--- |
| **FC-1** | `parseBlock` 对同一行无 `;` 相邻语句（按待裁定项 #1 最终口径）绝不静默拼接 | `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR` |
| **FC-2** | `parseBlock` 正确放行词法未注 ASI 的合法跨行语句（括号内多行闭包与换行接 `mask`） | 零误报 `E0105` |
| **FC-3** | `WhileStmt` / `ForStmt` 头部出现多条 `decreases` 或空 `decreases` 表达式列表 | `E0105_JN_PARSE_ERROR` |
| **FC-4** | `.jni` 蓝图声明、无函数体 `trait` 抽象方法或 `const fn` 出现 `decreases` 子句，或同函数多条 `decreases` | `E0105_JNI_PARSE_ERROR` / `E0105_JN_PARSE_ERROR` |
| **FC-5** | `decreases` 作普通变量/参数/字段名（含 `while a < decreases { ... }`、行首 `decreases = ...`）且 `LINE_START_CONTINUE` 零扩展 | 零误报，100% 合法 |
| **FC-6** | `@verify` 挂非 `FnDecl`/`StructDecl`（如 `TraitDecl`/`EnumDecl`/`Stmt`）、带非法参数类型/个数、带未知档位串（非 `"panic_free"`/`"contracts"`/`"full"`）、或同声明重复标注 | `E0112_UNKNOWN_ATTRIBUTE` |
| **FC-7** | `@trusted` 写于 `.jni` 蓝图、无参/空串/多参、挂非 `FnDecl`/`Stmt`、或挂控制流/嵌套属性/块尾表达式 | `E0112_UNKNOWN_ATTRIBUTE` |
| **FC-8** | 配对 `.jni`/`.jn` 两侧 `@verify` 档位不一致（含 `@verify` 缺省 `"contracts"` vs `@verify("full")`），或 `.jni` 未标而 `.jn` 同键声明单方面新增 `@verify` | `E0114_BLUEPRINT_SIGNATURE_MISMATCH` |
| **FC-9** | 循环 `invariant` 表达式在循环体内作用域定型结果非 `bool` | `E0345_TYPE_MISMATCH` |
| **FC-10** | 循环或函数 `decreases` 列表任一项定型结果非整型（`INT_SET`） | `E0345_TYPE_MISMATCH` |
| **FC-11** | `invariant` / `decreases` 中出现任何写操作、控制流跳转、堆/域分配、`mut`/`own` 实参、调用含 `mut`/`own` 形参或非空 `EffectSummary` 函数、间接函数值调用、或误用 `result`/`old(...)` | `E0801_IMPURE_SPEC_EXPR` |
| **FC-12** | 所有 `WhileStmt`/`ForStmt` 的 `invariants`/`decreases` 及 `FnDecl.decreases` 子表达式在无静态错误时 100% 挂载非 `OPAQUE` `ty` | `ty_coverage.ts` `TyCoverageError`（`E36`） |
| **FC-13** | `E43` 第 9 条拦截 `fv/` 越界导入（`verify/`/`backend/`/`runtime/`/`jenny*`）、全部常规通道（含 `check_file.ts`/`jenny.ts`）反向导入 `fv/`，以及 `jenny_cli.ts` 非字面量/顶层静态导入 `fv/` | `lower_import_guard.ts` 退出码 `1` |
| **FC-14** | `E37` 覆盖 `src/fv/**` 零模块级可变状态；`jenny verify` 占位入口返回退出码 `2` 且 `jenny check` 零导入 `src/fv/` | `state_guard.ts` 退出码 `0`、`E38` 零退化 |

---

## 6. 探针、验收矩阵与 Fuzz 种子号段规划

### 6.1 计划新增正反例语料与单测维度

1. **语法与解析（`E1`/`E5`/`E8` + `spec_corpus`）**：
   - `B2` 多行 `while`/`for` `invariant` + `decreases`（含多分量字典序 `decreases a, b`）及 `ast_printer` 往返恒等；
   - `x1` `while`/`for` 后 `{` 另起一行；`while x is S { a }` 换行接 `invariant` 与 `{`；
   - `x2` `decreases` 作变量名、行首赋值、`while a < decreases { ... }`、`for x in decreases { ... }`；
   - `x17` 同行双语句无 `;` 报 `E0105`；单行带显式 `;` 合法；括号内多行闭包与换行接 `mask` 合法；
   - 循环/函数多条 `decreases`、空 `decreases`、`.jni` 写 `decreases` 均报 `E0105`。
2. **属性与配对（`E3` + `spec_corpus`）**：
   - `B3` `@verify` 无参、`"panic_free"`、`"contracts"`、`"full"` 挂 `FnDecl`/`StructDecl` 合法；
   - `@verify` 挂 `TraitDecl`、非法档位 `@verify("fast")`、空串 `@verify("")`、非法类型 `@verify(1)`、多参、重复标注均报 `E0112`；
   - `.jni`/`.jn` 配对：`@verify` 写 `.jni`、`.jn` 省略合法；`.jni` `@verify` + `.jn` `@verify("contracts")` 一致合法；两侧档位不同或 `.jn` 单方面新增报 `E0114`；仅在 `.jn` 的私有函数/私有结构体标 `@verify` 合法；
   - `@trusted("理由")` 挂 `.jn` `FnDecl` 与 6 类简单 `Stmt` 合法；写于 `.jni`、无参、空串 `""`、挂控制流语句/块尾表达式均报 `E0112`；验证语句级 `@trusted` 不触发 `W0307`。
3. **定型、纯度、擦除与架构守卫（`E2`/`E11`/`E15`/`E16`/`E36`/`E37`/`E38`/`E43`/`E50`）**：
   - `invariant` 非 `bool` 报 `E0345`、`decreases` 浮点/布尔/结构体报 `E0345`；`for i in 0..n` 的 `invariant`/`decreases` 引用迭代变量 `i` 合法；
   - 纯度反例（每子分支独立单文件语料，防撤回变异漏测）：`if c { x = 1; true } else { true }` 赋值、`mut` 实参/方法调用、`own` 实参、调用含 `IO`/`Unsafe` 效果函数、`new heap`、误用 `result`/`old(...)` 均报 `E0801_IMPURE_SPEC_EXPR`；
   - `E50`（`jrt ↔ C99` 双后端黄金差分）：含 `@verify`、`@trusted`、循环 `invariant`/`decreases` 与函数 `decreases` 的程序在 `jrt` 与 C99 下运行结果与黄金事件流 100% 等价；
   - `lower_import_guard.ts --self-test` 覆盖第 9 条 7 组正反例；`jenny verify` CLI 占位测试返回退出码 `2`。
4. **撤回变异锁（实现期 G4 在导出副本执行 3～4 刀）**：撤回 `parseBlock` `D466` 检查、撤回 `checkAttributes` `@verify` 档位白名单、撤回 `spec_purity.ts` 副作用拦截、撤回 `E43` 第 9 条 `check_file.ts` 反向拦截，分别确认对应门禁变红。

### 6.2 Fuzz 种子号段规划

- 本批次种子表：`docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json`（号段 `[741214000, 741215000)`，当前 `allocations: []`）；
- 已核对全局 `docs/tests/fuzz_seeds.json` 的 `historical_used_seeds` 与 `allocations`，均无 `741214000`；
- 规划在 `IMPLEMENTING` 阶段顺序取号 **`741214000`** 运行 `node compiler/tools/fuzz.ts --n 3000 --seed 741214000 --show 0`，并仅追加至 `docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json`（绝不修改全局 `docs/tests/fuzz_seeds.json`）。

---

## 7. `impact-predict`

> 下方预判按**推荐方案 B（块结尾 `}` 语句自终结免 `;`，非块语句同行无 `;` 报 `E0105`）**给出精确预测（17 个非块语句笔误 `spec_corpus` 文件在实现期补 `;` 改写，因内容变化不进入 `impact_scan` 可比集；`docs/tests/` 历史探针保持只读不改，故出现在 `expected_new_reject` / `expected_other_change` 中）。
> 若用户对 §8 待裁定项 #1 改选**方案 A（含块结尾 `}` 在内的全语句同行无 `;` 均报 `E0105`）**，则另须在 `expected_new_reject` 追加 59 个块结尾历史探针、在 `expected_other_change` 追加 45 个块结尾历史探针，并同步改写 11 个块语句 `spec_corpus`、52 处 `soundness_matrix.ts` 与 1 处 `pkg_identity_tests.ts`。

```json impact-predict
{
  "expected_new_accept": [
    "docs/tests/2026-12-11_p41_fv_mvp_review_probes/b3_verify_attr.jn"
  ],
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/adv2/h10_same_stmt.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_4_0_gc_spec_probes/H06_vnext_weak_ops.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/r02_trait_generic_own_temp.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/s01_typeparam_assoc.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/s03_default_method_self_call.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/s05_typeset_method.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/s06_chain_in_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r09_null_int_cmp_nullablepeer.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r10_null_coal_int.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/a8_coal_ctx_variants.jn",
    "docs/tests/2026-12-11_p41_fv_mvp_review_probes/x17_same_line_two_stmts_no_semi.jn",
    "docs/tests/2026-12-13_s3_spin_2_generic_pred_mask_probes/own/p5_loop_then.jn",
    "docs/tests/2026-12-13_s3_spin_2_generic_pred_mask_probes/own/p6_join_after_trivial_moves.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a4_arr_field.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a4_mix.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r04_null_int_cmp_nullpeer.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r05_arr_null_int_cmp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r06_nested_arr_null_int_cmp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r07_arr_null_cmp_intpeer.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r08_null_int_cmp_intpeer.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/a3_null_shell_cmp_null.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/d349_null_float_into_nullable_int.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/s01_null_int_join.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/s02_null_null_int_join.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/s04_null_fixed_join_count.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/local/h03_neg_consume.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/a03_gfv_closure_body.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c01_null_cmp_reversed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c02_null_cmp_both_calls.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c03_null_cmp_nullable_ret.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c04_null_cmp_method.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c06_null_cmp_known_name.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c08_null_cmp_eqq_nested.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c16_f123_in_generic_caller.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/d02_typeset_neg_unsigned.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r07_nonnull_arg_into_nullable_param.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r08_nonnull_arg_dict_run.jn",
    "docs/tests/2026-12-11_p06_p23b_review_probes/b2.jn",
    "docs/tests/2026-12-11_p41_fv_mvp_review_probes/b2_loop_invariant_newline.jn",
    "docs/tests/2026-12-11_p41_fv_mvp_review_probes/x1_brace_on_own_line.jn"
  ]
}
```

---

## 8. 待用户裁定项

1. **`D466` 选 A 的边界细化：以 `}` 结尾的块语句（`if`/`for`/`while`/`match`/`guard`/`mask`/`uncheck`/`rcheck`）在同一行后接下一条语句时，是否豁免显式 `;`？**
   - **实测背景**：第 0 步全仓实扫 9,533 个 `.jn`/`.jni`、146 个规范代码块及全部 TS 门禁代码发现：`library/`、`benchmarks/`、`docs/design/specs/` 为 0 命中；但“块结尾 `}` 后同行省 `;`”（如 `if v.b { return 7 } return 0`、`var s: i64 = 0; for i in 0..=2 { s = s + i.as<i64>() } return s`）在仓库门禁与历史探针中属高频自然写法——命中 **`soundness_matrix.ts` 52 处**（作者在普通语句间均写了 `;`，唯独在 `}` 后省略）、`pkg_identity_tests.ts` 1 处、`spec_corpus` 11 个文件及 `docs/tests/*_probes/` **104 个历史探针**（59 零错 + 45 有错）。相对地，非块语句同行省 `;` 仅命中 `spec_corpus` 17 个明显笔误文件（`E0345-N269`～`P78`）、TS 门禁 0 处及历史探针 36 个（含 `x17`）。
   - **选项 B（推荐）——块结尾 `}` 语句自终结免 `;`，非块语句同行无 `;` 严报 `E0105`**：
     - 规则：`GuardStmt`/`ForStmt`/`WhileStmt`/`MaskStmt`/`UncheckStmt`/`RcheckStmt` 与顶层 `IfExpr`/`MatchExpr`/`SpinExpr` 以 `}` 自终结，同行后接下一语句允许省略 `;`（对齐 Rust / C / Go / Swift / JS）；其余非块语句同行无 `;` 严格报 `E0105`（100% 封堵 `x17` 等普通语句漏分号/续行吞行隐患）；
     - 影响：仅修 17 个笔误 `spec_corpus` 文件，`soundness_matrix.ts` 52 处、`pkg_identity_tests.ts` 1 处、11 个块语句 `spec_corpus` 与 104 个历史探针零改动零误拒。
   - **选项 A——全语句一律严禁同行省 `;`（零例外）**：
     - 规则：任何两条同行相邻语句（含 `}` 后）无 `;` 均报 `E0105`；
     - 影响：须同步补 `;` 修改 28 个 `spec_corpus` 文件、52 处 `soundness_matrix.ts` 与 1 处 `pkg_identity_tests.ts`，且 `docs/tests/*_probes/` 在 `impact_scan` 中新增拒绝 71 个、其他诊断变化 69 个（需增补 `impact-predict` 后再进入实现）。

---

## 9. 请验收线确认项

1. **纯度违例新码 `E0801_IMPURE_SPEC_EXPR` 与覆盖边界**：
   - 依据：`P-41` `P41-Q6` 拍板“全部 FV 诊断（含语法/纯度静态错误）统一划入全新码族 `E08xx`”及交接单 §2.2 第 2 条“仅对本单前端静态检查确实需要新码的违规（如有）按 `R15` 顺排分配”。实查确认现行编译器尚无 `R05 §2.2` 契约纯度检查实现，现行 `R15` 157 码亦无对应既有码，故顺排登记 `E0801_IMPURE_SPEC_EXPR`（状态 `现行`），仅检查本单新增的循环 `invariant` 与循环/函数 `decreases`（不回溯收紧存量 `requires`/`ensures`/`struct invariant`，避免预测外拒绝）。
2. **`parseBlock` 对词法未注 ASI 的合法换行放行口径**：
   - 依据：`R14 §1.4` 原文“语句以换行符 `\n` 自然终结；同一行书写多条语句时才使用 `;` 分隔”。实测括号内多行闭包体（`depth > 0`，`library/std/slice/ops.jni` 等）与换行接 `mask [Caps]`（`LINE_START_CONTINUE` 含 `"mask"`）在换行处不产生 `semi` token，故 `parseBlock` 按 `semi || nxt.newlineBefore || nxt.span.startLine > stmt.span.endLine` 判定换行分隔。
3. **`@verify` 配对档位归一化**：
   - 依据：交接单 §2.2 第 1 条（无参缺省 `"contracts"`；两侧都写须档位一致）。`blueprint_signature.ts#attrText` 将 `@verify` / `@verify()` 规范化为 `@verify("contracts")`，使 `.jni` `@verify` 与 `.jn` `@verify("contracts")` 视为一致，`.jni` `@verify("full")` 与 `.jn` `@verify` 精确报 `E0114`。
4. **`compiler/src/sema/spin_prune.ts` 同步修剪 `invariants`/`decreases`**：
   - 依据：`sema/check.ts:124` 的 `assertNoUnprunedSpinIf(core)` 零残留防线；`sema/spin_prune.ts` 不在交接单并发禁改名单中，改动仅限 `ForStmt`/`WhileStmt`/`FnDecl` 3 处各约 3 行（与车道 C `SpinIfExpr` `T is <Pred>` 不重叠）。

---

## 10. 需留意事项（告知）

- **全仓实测发现现行编译器并无既有 `R05 §2.2` 契约纯度检查路径**：本单在 `compiler/src/verify/spec_purity.ts` 新建单源纯度检查模块并顺排登记 `E0801_IMPURE_SPEC_EXPR`，首期覆盖本单新增的循环 `invariant` 与循环/函数 `decreases`；既有函数 `requires`/`ensures` 与 `struct invariant` 的纯度检查不在本单回溯扩面，以守住零预测外拒绝。
- **`D466` 依用户决策 Q1=B 闭环**：块结尾 `}` 语句（`guard`/`for`/`while`/`mask`/`uncheck`/`rcheck` 及顶层 `if`/`match`/`@spin if`）同行自终结免 `;`，非块语句同行无 `;` 严报 `E0105`；同步修复 17 个历史同行漏 `;` 的 `E0345` 语料（`E0345-N269`～`P78`），`soundness_matrix.ts`（52 处）、`pkg_identity_tests.ts`（1 处）及 11 个块结尾语料与 104 个历史块结尾探针零改动零误拒。
- **审查探针 `b2_loop_invariant_newline.jn` 与 `x1_brace_on_own_line.jn` 实测语义**：两份历史探针在基线报 5 / 4 条 `E0105` 解析错；落地后解析错清零，但因探针第 9 / 8 行写了未导入的 `print(i)` 报 1 条 `E0347_UNDECLARED_NAME`，故在 `impact_scan` 中归为 `expected_other_change`（`b3_verify_attr.jn` 为 `expected_new_accept` 零诊断通过，`x17` 为 `expected_new_reject` 报 `E0105`）。
- **本批次 Fuzz 种子已登记**：已在 `docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json` 追加登记种子 `741214000`（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`。
- **台账与提案状态已同步**：`docs/ledger/compiler.md` 中 `D466` 状态轨迹已追加“已修，待独立验收”；`docs/design/specs/proposal/user_formal_verification_proposal.md` 与 `docs/design/specs/proposal/README.md` 已同步登记 `FVM-1` 自检通过、待独立验收。

---

## 11. 流程摩擦

无。

---

## 12. 实施阶段记录（`IMPLEMENTING`，`agy-code`）

### 12.1 做了什么（按设计卡落地）

1. **规范与四大真值源同步**：
   - [`R14`](../../design/specs/reference/14_grammar_reference.md)：保留字维持 49 个不变；§1.2 增上下文关键字 `decreases`；§1.4 补写 `D466`（Q1=B 块结尾自终结与非块同行分号）及解析器层头部子句/块起始 `{` 换行吸收；§1.4.1 补 `decreases` 条件位构造抑制与 `while x is T { ... }` 消歧；附录 A 新增 `DecreasesClause`、扩展 `FnHeader`/`ForStmt`/`WhileStmt`/`Block`/`AnnotatedStmt`（产生式 `150 → 151`）；同步 `ebnf_sync.ts`、`syntax/fn_contract/index.ts`、`production_probes.ts`、`coverage_table.ts` 并运行 `grammar-sync` 生成三件套；
   - [`R15`](../../design/specs/reference/15_diagnostics_registry.md)：§1 新增 `E08xx`/`W08xx` 码族；§2 顺排登记 `E0801_IMPURE_SPEC_EXPR`（`现行`，`157 → 158` 码，`used.size 123 → 124`），不预占 `FVM-2` 求解器码；运行 `diag-sync`；
   - [`R16`](../../design/specs/reference/16_attributes_registry.md)：§2 登记 `@verify`（`现行`/`声明`/`FnDecl、StructDecl`/`opt_string`）与 `@trusted`（`现行`/`实现`/`FnDecl、Stmt`/`string`）；运行 `attr-sync`；
   - [`R01 §3.1`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md) 与 [`R05 §1` / `§2.2`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)：补齐循环 `invariant`/`decreases`、`@verify`/`@trusted` 配对与函数 `decreases` 静态定型、纯度及透明擦除正文。
2. **前端 AST / 解析 / 往返打印 / 配对 / `D466`**：
   - `frontend/surface_ast.ts` & `core/ast.ts`：`WhileStmt`/`ForStmt` 增 `invariants?: readonly Expr[]`、`decreases?: readonly Expr[]`；`FnDecl` 增 `decreases?: readonly Expr[]`；
   - `frontend/rd_parser.ts` & `syntax/control_flow/index.ts`：新增 `parseDecreasesClause()` / `parseLoopClauses()` / `isBlockEndedStmt()`；`parseBlock` 按 `prevStmt` 状态执行 Q1=B 同行分号检查（避免非法残余记号级联重报）；`parseFnDecl` 支持 `.jn` 专属 `decreases` 并拒绝 `.jni`/无体/`const fn`/多条 `decreases`；`condEndsWithBlock` 与 `is TypePath { ... }` 兼容跨行 `invariant`/`decreases`/`{`；`checkAttributes` 补 `@verify` 档位白名单、禁重标与 `@trusted` 非空校验；
   - `frontend/ast_printer.ts`：`ForStmt`/`WhileStmt`/`FnDecl` 支持往返打印（守 `E8`）；
   - `frontend/blueprint_signature.ts`：`attrText` 将 `@verify` / `@verify()` 归一化为 `@verify("contracts")` 参与 `E0114` 比较；
   - 修复 17 个历史同行漏 `;` 的 `E0345` 语料（`E0345-N269/N270/N271/N275/N276/N277/N278/N279/N280/N281/N282/N284/N286/N289/N290/N291/P78`）。
3. **名字解析、静态定型、单源纯度校验与擦除**：
   - `resolve/resolver.ts`：`ForStmt`/`WhileStmt`/`walkFn` 遍历 `invariants`/`decreases`；
   - `verify/decl_check/{check,decl_rules}.ts`：循环 `invariant` 校验 `bool`（`E0345`）；共享 `checkDecreasesExprs` 校验循环/函数 `decreases` 各项满足 `INT_SET`（`E0345`）；`ty_coverage.ts`（`E36`）自动覆检零缺 `ty`；
   - 新增单源纯度模块 `compiler/src/verify/spec_purity.ts` 接入 `sema/check.ts`（覆盖写/控制流语句、`new`/`own`/`mut`、6 类调用路径、`EffectSummary`、`BUILTIN_METHODS`/`BUILTIN_FUNCS`、未知函数值间接调用与 `result`/`old(...)` 误用，均报 `E0801_IMPURE_SPEC_EXPR`）；
   - `sema/spin_prune.ts` 与 `sema/type_subst.ts` 同步覆盖 `invariants`/`decreases` 浅拷贝/修剪，守 `assertNoUnprunedSpinIf`；前后端零修改即实现 `jrt`/`C99` 透明擦除。
4. **`E43` 第 9 条架构守卫与 `src/fv/` 懒加载占位骨架**：
   - `compiler/tools/lower_import_guard.ts`：新增第 9 条（9a `src/fv/**` 出向白名单、9b 常规通道含 `check_file.ts`/`jenny.ts` 反向隔离、9c `jenny_cli.ts` 静态字符串字面量动态 `import("./fv/index.ts")` 专规）及 7 组 `--self-test` 正反例（总计 47/47）；
   - 新建 `compiler/src/fv/types.ts`、`compiler/src/fv/index.ts`（零模块级可变状态，占位 `runVerifyCli` 返回退出码 `2` 并支持 `--json`），在 `compiler/src/jenny_cli.ts` 经 `await import("./fv/index.ts")` 懒加载接入 `verify` 子命令。

### 12.2 提交清单（分支 `orch/T-20261212-fvm-1-frontend-attrs-guards-d466`）

| 提交哈希 | 内容摘要 |
| :--- | :--- |
| `473ab8eb8` | 第 0 步全仓触点扫描、设计卡与 `impact-predict` |
| `503ac9e9` | 记录用户决策 Q1（选 B） |
| `27e9f0b16` | FVM-1 全量实现（规范、生成物、前端解析、纯度校验、`E43` 第 9 条、`src/fv/` 骨架、42 条新语料与 2 条 parser 单测、17 个 `E0345` 分号修复、台账/提案/fuzz 种子登记） |
| `a8fcc4835` | `parseBlock` 同行缺分号检查改按前序语句状态 `prevStmt` 判定，消除非法残余记号级联重报 `E0105` |
| `044631cf6` | 补齐 `ParseDiagnostic.code === undefined` 判空并同步 `impact-predict`（验证入账基准提交） |

### 12.3 失败关闭防线落点核对表（FC-1～FC-14）

| 编号 | 落点（`file:line`） | 修法性质 | 对应测试 / 守卫 |
| :-: | :--- | :-: | :--- |
| **FC-1** | `compiler/src/frontend/rd_parser.ts:552-601` | 根本解决 | `E0105-N40`、`x17` |
| **FC-2** | `compiler/src/frontend/rd_parser.ts:557-563` | 根本解决 | `E0105-P6`、`library/std/`、`spec_corpus` |
| **FC-3** | `compiler/src/frontend/rd_parser.ts:1303-1347` | 根本解决 | `E0105-N41`、`E0105-N42` |
| **FC-4** | `compiler/src/frontend/rd_parser.ts:1388-1450` | 根本解决 | `E0105-N43`、`E0105-N44`、`E0105-N45`、`E0105-N46` |
| **FC-5** | `compiler/src/frontend/rd_parser.ts:1303-1347`（`lexer.ts` 零改） | 根本解决 | `E0105-P5`、`x2` |
| **FC-6** | `compiler/src/frontend/rd_parser.ts:1544-1595` | 根本解决 | `E0112-N25`～`N29`、`E0112-P4`、`b3` |
| **FC-7** | `compiler/src/frontend/rd_parser.ts:624-640,1560-1603` | 根本解决 | `E0112-N30`～`N34`、`E0112-P4` |
| **FC-8** | `compiler/src/frontend/blueprint_signature.ts:394-429` | 根本解决 | `E0114-N48`～`N50`、`E0114-P28`、`E0114-P29` |
| **FC-9** | `compiler/src/verify/decl_check/check.ts:3146-3159` | 根本解决 | `E0345-N456`、`E0345-P129`（合并 develop `feb56355` 撞号后顺延为 `N460`、`P130`） |
| **FC-10** | `compiler/src/verify/decl_check/check.ts:3124-3145`、`decl_rules.ts:444` | 根本解决 | `E0345-N457`～`N459`、`E0345-P129`（合并 develop `feb56355` 撞号后 `N457` 顺延为 `N461`、`P129` 顺延为 `P130`） |
| **FC-11** | `compiler/src/verify/spec_purity.ts:190-764`、`sema/check.ts:427-433` | 根本解决 | `E0801-N1`～`N10`、`E0801-P1` |
| **FC-12** | `compiler/src/verify/decl_check/check.ts:3124-3159`（`ty_coverage.ts` 自动覆检） | 根本解决 | `E36`（`regress` 50/50） |
| **FC-13** | `compiler/tools/lower_import_guard.ts:242-343,890-980` | 根本解决 | `lower_import_guard.ts` 137 文件 0 违规 + 47/47 自测 |
| **FC-14** | `compiler/src/fv/{types,index}.ts`、`compiler/src/jenny_cli.ts:1453-1456` | 根本解决 | `state_guard.ts`（9/9）、`parser/run_tests.ts` #35（退出码 `2`） |

> 本单全部改动均为**根本解决**，零临时补丁（`TEMP` 登记 0 条）。

### 12.4 提交态实测验证记录（对照提交 `044631cf6` / `27e9f0b16`）

| 门禁 / 实验 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| **G2 先红后绿（42 条新语料）** | `cd compiler && node tools/spec_corpus.ts --only=...` | 改前跑红 `15/42`（27 条红灯）；改后 **`42/42` 全部通过**（`E0105` ×10、`E0112` ×11、`E0114` ×5、`E0345` ×5、`E0801` ×11） |
| **主控统一自检（入账 `044631cf`）** | `node tools/orchestrator.ts verify` | **✅ 通过（退出码 0，耗时 1953.7s）**：`preflight` 通过（第 6 项 `impact_scan` 预测外变化 **0**；第 8 项 `patch_census` 合计 `S=100 F=42 T=5 R=214 W=163 K=33 G=13`，较基准 `+0`；第 9 项 `formal/` 未触及跳过）；**`regress` 50/50 通过**；**`regress --catalog` 一致** |
| **`E16x` 跨序交叉校验**（触及 `jenny_cli.ts`） | `cd compiler && node tools/spec_corpus.ts --cross-check` | **通过**：`3401` 条 × 5 遍（顺序/倒序/随机 `#20261114`/`#20260901`/`#7`）+ CLI 壳抽检 16 条差异 **0**（耗时 278.9s） |
| **TypeScript 类型检查** | `cd compiler && npm run typecheck` | **通过**（0 错误） |
| **四大真值源与语法/诊断/解析单测** | `grammar-check`、`diag-check`、`attr-check`、`tests/{grammar,parser,diagnostics}/run_tests.ts` | 全部 **通过**：grammar `17/17`（151 产生式）、parser `35/35`（含 FVM-1 往返与 `verify` 退出码 `2`）、diagnostics `24/24`（158 码 / `used.size=124`）、attr `18` 属性一致 |
| **架构与状态守卫（`E43` / `E37`）** | `node tools/lower_import_guard.ts` & `node tools/state_guard.ts` | `lower_import_guard` 扫描 **137 文件、0 违规、47/47 自测通过**；`state_guard` `src 9/9`、`runtime 0/0`、27/27 自测通过 |
| **文档与规范审计** | `node tools/docs_audit.ts` & `node tools/spec_audit.ts` | `docs_audit` 失效链接 **0**（290 文件）；`spec_audit` **`D1=0` / `D2=0`** |
| **5 组基线评审探针复测** | `node compiler/src/jenny.ts check docs/tests/2026-12-11_p41_fv_mvp_review_probes/<p>` | `b2` 0 解析错（仅探针 `print(i)` 报 `E0347`）；`b3` 退出码 `0` 零诊断；`x1` 0 解析错（仅探针 `print(i)` 报 `E0347`）；`x2` 退出码 `0` 零诊断；`x17` 退出码 `1` 精确报 `E0105@5:20` |
| **双后端透明擦除对拍（`jrt` ↔ `C99`）** | `jenny run --backend=js/c99 --fn good` × 5 篇正例 | `E0105-P4`（`31`）、`E0105-P5`（`16`）、`E0112-P4`（`21`）、`E0345-P129`（`13`；合并后顺延为 `P130`）、`E0801-P1`（`14`）双端全部通过且返回值 100% 一致 |
| **本批次新种子 Fuzz** | `cd compiler && node tools/fuzz.ts --n 3000 --seed 741214000 --show 0` | 2035 变异体 / 469,481 步；**健全性缺陷 `0`（内存 `0` / 类型 `0`）**；不可达语句变多 `0`；审计缺陷 `0`；已登记至 `docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json` |
| **导出副本撤回变异（4 刀）** | 在 `git archive HEAD` 临时副本上逐刀撤回后清理 | M1 撤回 `D466` 检查 → `E0105-N40` 红（退出码 `1`）；M2 撤回 `@verify` 档位白名单 → `E0112-N26/N27` 红（`1`）；M3 撤回 `spec_purity.ts` 副作用拦截 → `E0801-N1..N10` 10/10 红（`1`）；M4 撤回 `E43` 第 9b 条 → `lower_import_guard --self-test` 2/47 红（`1`） |

### 12.5 没做 / 交接给后续切片

- 严格遵守并发隔离红线，零修改 `R03`、`R19`、`library/builtin/`、`spin_meta/`、`verify/ownership/`、`backend/lower/`、`backend/c99/`、`compiler/runtime/`、`runtime/c99/`、`library/std/`、`formal/` 与全局 `docs/tests/fuzz_seeds.json`；
- VIR / Loop Cut / VCGen / SMT-LIB2 / Z3 求解核留待 `FVM-2`～`FVM-3b`；`E51`/`E52` 回归门禁拆分留待 `FVM-4`；Phase 2 语法（`spec fn`、`forall`/`exists`、`==>`、`ghost`/`proof`/`assume`、`ensures_err`、`@refines`、`@verify` on `TraitDecl`、`--runtime-checks`）归 `v0.4`。

---

## 13. 返工轮 1 记录（`REWORK`，`agy-code`）

### 13.1 返工修复项与修法性质

| 返工项 | 根因与根本解决改动 | 涉及文件 | 修法性质 |
| :-: | :--- | :--- | :-: |
| **R1** | `verify/spec_purity.ts` 原以 `target.ty` 与 `idx.methods`/`idx.memberAll` 平行查表且未命中时静默放行，导致跨模块/跨包同名冲突类型方法（`e01`/`e02`）、trait 约束类型形参方法（`d14`）与 `dyn Trait` 方法（`d18`）漏报 `E0801`。改为在 `core/ast.ts` 的 `Inst`（已在 `NON_CHILD_KEYS`）新增 `callee?: ResolvedCallee`，由 `decl_check/call_sig.ts#sigOf`（及 `typeSetMethodSig` / `typeSetAssocFuncSig`）在全部被调分支写入 `SigResult.callee`，在 `decl_check/check.ts:1731` 经 `putCallCallee` 单源落盘；`verify/spec_purity.ts` 删除全部平行查表函数（净减 84 行），仅单源消费 `callNode?.inst?.callee`，并对 `IdentExpr` 与 `FieldExpr` 未解析到明确声明（非构造器）的分支一律失败关闭报 `E0801`。 | `compiler/src/core/ast.ts`、`compiler/src/verify/decl_check/{context,call_sig,check}.ts`、`compiler/src/verify/spec_purity.ts` | **根本解决** |
| **R2** | `rd_parser.ts#parseLoopClauses` 与 `parseFnDecl` 原循环允许 `decreases` 先于 `invariant` / `requires` / `ensures`，宽于 `R14` 附录 A（`{ InvariantClause } [ DecreasesClause ]`、`{ ContractClause } [ DecreasesClause ]`）。收紧为出现 `decreases` 后再遇 `invariant` 或 `requires`/`ensures` 消费残余并精确报 `E0105`。 | `compiler/src/frontend/rd_parser.ts` | **根本解决** |
| **R3** | `R01 §2.3` 第 87 行条件位构造抑制规约子句列表遗漏 `decreases`，与 `R14 §1.4.1` 第 2 条对齐补齐。 | `docs/design/specs/reference/01_declarations_expressions_and_control_flow.md` | **根本解决** |

> 本轮返工全部为**根本解决**，零临时补丁（`TEMP` 登记 0 条），零新增平行状态表，并发隔离红线文件全部零修改。

### 13.2 本轮提交清单

| 提交哈希 | 内容摘要 |
| :--- | :--- |
| `e65dd0c57` | 返工修复 R1（`Inst.callee` 单源被调解析 + `spec_purity.ts` 失败关闭）、R2（`parseLoopClauses`/`parseFnDecl` 子句顺序收紧报 `E0105`）、R3（`R01 §2.3` 补 `decreases`）及 7 条 `spec_corpus` 正反例（`E0801-N11/N12/N13`、`E0801-P2/P3`、`E0105-N47/N48`，含 Tapestry 跨包依赖） |

### 13.3 返工提交态实测验证记录（对照提交 `e65dd0c57`）

| 门禁 / 实验 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| **G2 先红后绿（7 条新增语料）** | `cd compiler && node tools/spec_corpus.ts --only=E0801-N11,E0801-N12,E0801-N13,E0801-P2,E0801-P3,E0105-N47,E0105-N48 --verbose` | 改前跑红 `2/7`（5 条反例 `E0801-N11/N12/N13`、`E0105-N47/N48` 全部红灯缺诊断）；改后定向 `E0801` + `E0105` 28 条语料 **`28/28` 全部通过** |
| **验收留出探针全量复测** | `bash docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/run_probes.sh .` | 全部 6 组退回探针精确修复：`e01` `E0801×5`、`e02` `E0801×5`（均捕获 `c.tick()`）、`d14` `E0801×1`、`d18` `E0801×1`、`b06` `E0105×1`、`b07` `E0105×1`；正例探针 `d07`/`b08`/`f01`/`f04`/`f05`/`g02`/`h01` 全部 `∅` 零误报 |
| **双后端对拍（新增正例）** | `jenny run --backend=js/c99 --fn good` × `E0801-P2/case.jn`、`E0801-P3.jn` | `E0801-P2`（`js=5` / `c99=5`）、`E0801-P3`（`js=7` / `c99=7`）双端全部通过且返回值一致 |
| **导出副本撤回变异（4 刀）** | 在 `git archive HEAD` 临时副本上逐刀撤回后清理 | **M-R1a** 撤回 `trait_method` 分支 → `E0801-N12/N13` `0/2` 红（exit 1）；**M-R1b** 撤回 `memberCallSig` `callee`（保留失败关闭）→ `E0801-P2` `0/1` 红（多 `E0801`，exit 1）；**M-R1c** 同撤 `memberCallSig` `callee` 与失败关闭 → `E0801-N11` `0/1` 红（exit 1）；**M-R2** 撤回 `parseLoopClauses`/`parseFnDecl` 顺序检查 → `E0105-N47/N48` `0/2` 红（exit 1） |
| **TypeScript / 单测 / 守卫 / 审计** | `npm run typecheck`、`tests/{parser,grammar,diagnostics}/run_tests.ts`、`lower_import_guard.ts`、`state_guard.ts`、`spec_audit.ts`、`docs_audit.ts` | 全部 **通过（退出码 0）**：typecheck 0 错、parser `35/35`、grammar `17/17`、diagnostics `24/24`、`docs_audit` 失效链接 0 |
| **主控统一自检（入账 `e65dd0c5`）** | `node tools/orchestrator.ts verify` | **✅ 通过（退出码 0，耗时 958.2s，已由主控入账）**：`preflight` 通过（第 6 项 `impact_scan` 预测外变化 **0**；第 8 项 `patch_census` 合计 `S=100 F=42 T=5 R=214 W=163 K=33 G=13`，较基准 `+0`；第 9 项 `formal/` 未触及跳过）；**`regress` 50/50 通过**；**`regress --catalog` 一致** |

---

## 14. 返工轮 2 结构方案与记录（铁律 5：`spec_purity` 全部被调路径单源化 + N1 / N2 / MR2）

> 本节响应用户决策 Q2（选 A：再修一轮）与铁律 5 要求，先完成 `spec_purity` 全部被调/求值路径单源化的完整真值表与结构方案，再写红用例与落地实现。
> 同步补记：`impact-predict` 的 `expected_new_reject` 已补录合并 `develop`（`1d12944f`）新带入的 2 个 `S3-Spin-2` 探针（`own/p5_loop_then.jn`、`own/p6_join_after_trivial_moves.jn`，同行多条 `assert` 缺 `;`，属 `D466` Q1=B 预期拒收，复核报告 §3 已核认）。

### 14.1 `spec_purity` 全部被调路径单源化结构真值表

核心不变量：**`verify/spec_purity.ts` 绝不对任何调用或算符自行重做方法/提供者/算符查找（零平行查表）**；`decl_check` 在唯一解析入口（`call_sig.ts#sigOf` 与 `operators.ts#opCallOf` / `check.ts` 内建标量与切片/数组分支）统一把结果写入 Core AST 的 `e.inst.callee: ResolvedCallee`（`Inst` 已在 `NON_CHILD_KEYS`）。`spec_purity.ts` 仅消费 `e.inst.callee`、`e.inst.callParamModes`、`declRefs`、`EffectReport` 与 `LoadedPackage.grants`；任何可调用/可重载节点在消费处缺少单源结果时一律**失败关闭报 `E0801_IMPURE_SPEC_EXPR`**。

| # | AST 节点与语法路径 | `decl_check` 唯一解析入口 | 写入 `e.inst` 的单源结果 | `spec_purity.ts` 消费规则 | 缺失 / 查不到时的失败关闭行为 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `CallExpr`（`IdentExpr` 被调：自由函数 / 成员导入 / 内建函数 / 变体构造 / 局部 `fn` 值） | `call_sig.ts#sigOf` → `check.ts` `putCallCallee` + `putCallParamModes` | `e.inst.callee`（`fn` / `builtin` / `ctor` / `indirect`）+ `e.inst.callParamModes` | 纯构造器白名单（`some`/`ok`/`err`、`idx.variants`）放行；拦 `std.{io,fs,net,env,proc}`；消费 `e.inst.callee` 交 `checkResolvedCallee` 核查形参模态（`mut`/`own`）、`@unsafe_api`、`EffectSummary` 及内建 `impure`/`recvMode` | `e.inst.callee === undefined`（非构造器）→ `IdentExpr` 末尾兜底失败关闭报 `E0801` |
| 2 | `CallExpr`（`FieldExpr` 被调：模块限定函数 / C FFI / 关联函数 / 实例方法 / 泛型 trait 方法 / `dyn` 方法 / 类型集方法 / 结构体 `fn` 字段） | `call_sig.ts#sigOf`（含 `memberCallSig`、`typeSetMethodSig`、`typeSetAssocFuncSig`）→ `check.ts` `putCallCallee` + `putCallParamModes` | `e.inst.callee`（`fn` / `fns` / `trait_method` / `builtin` / `ctor` / `indirect`）+ `e.inst.callParamModes` | 拦 `import c` 与 `std.{io,fs,net,env,proc}`、放行变体构造、递归检查非静态前缀接收者 `target`；消费 `e.inst.callee` 交 `checkResolvedCallee`；其中 `trait_method` 除检查方法签名与默认体效果外，按 **N2 口径**检查 trait 声明包 `allow_effects` 上限（非空即报 `E0801`） | `e.inst.callee === undefined`（非变体构造）→ `FieldExpr` 2f 兜底失败关闭报 `E0801`（由 `E0801-N19` 锁定） |
| 3 | `CallExpr`（其余任意表达式被调，如 `a[0](x)`、`mk()(x)`、闭包立即调用） | `call_sig.ts#sigOf`（`resolveCalleeFnValue`） | `e.inst.callee = { kind: "indirect" }`（或未写） | 递归检查 `callee` 表达式后，一律视为间接调用未知函数值 | 无条件失败关闭报 `E0801` |
| 4 | `BinaryExpr`（算术/位/移位/比较 `+ - * / % & | ^ << >> == != < <= > >=`；不含纯控制流/区间 `&& || .. ..=`） | `operators.ts#opCallOf`（`check.ts:1110`、`synth.ts:673`）+ `check.ts` 标量/空值/`arena`/`gc` 内建路径 | `e.inst.callee`：用户 `@operator` 写 `{ kind: "fn", fn: sig.fn }`；显式 `impl Eq`/`impl Ord`（无 `@operator` 标）写 `{ kind: "fn", fn: eqOrCmpFn }`；trait 约束算符写 `{ kind: "trait_method", fn: bound, traitKey, isDyn: false }`；类型集 `tpOk` 聚合全部候选写 `builtin` 或 `fns`（任一不可解析不写）；确认纯内建/标量/自动结构 `Eq` 写 `{ kind: "builtin", recvMode: null, label: e.op }`；`declBad`/`missing`/`opaque` 不写（保留 `e.inst.opCall` 给 `effect_inferencer` 读 `tyMapping`） | 递归检查 `left`/`right`；对上述全部非 `&&`/`||`/`..`/`..=` 的二元运算符，单源读取 `e.inst.callee` 交 `checkResolvedCallee`（彻底删除 `idx.opCands` 平行遍历与 `implId` 字符串比对） | `e.inst.callee === undefined` → `checkOpCallee` 失败关闭报 `E0801` |
| 5 | `UnaryExpr`（`-` / `~`；`!` 与 `*` 不可重载且无副作用） | `operators.ts#unaryOp` → `opCallOf`（`check.ts:1617`、`synth.ts:649`）+ `check.ts` `postUnary` 字面量标量定型 | `-`/`~` 写入 `e.inst.callee`（`fn` / `trait_method` / `fns` / `builtin`）；`declBad`/`missing`/未定型不写 | 递归检查 `operand`；若 `e.op === "-" || e.op === "~"`，单源读取 `e.inst.callee` 交 `checkResolvedCallee` | `e.inst.callee === undefined` → `checkOpCallee` 失败关闭报 `E0801` |
| 6 | `IndexExpr`（`target[index]`） | `operators.ts#opCallOf(..., "[]", 2, ...)`（`check.ts:2110`、`synth.ts:812`）+ `check.ts` 切片/数组/`arena`/`borrow` 内建下标路径 | 写入 `e.inst.callee`（用户 `@operator("[]")` 写 `fn`，trait 约束写 `trait_method`，类型集写 `builtin`/`fns`，内建容器/切片/数组/arena 写 `builtin`）；`declBad`/`missing`/未定型不写 | 递归检查 `target` 与 `index`；单源读取 `e.inst.callee` 交 `checkResolvedCallee` | `e.inst.callee === undefined` → `checkOpCallee` 失败关闭报 `E0801` |
| 7 | `AssignStmt`（含普通 `=`、复合赋值 `op=`、下标赋值 `a[i] = v`） | `spec_purity.ts#checkStmtInSpec` 直接拦截（不依赖 `opCallOf`） | N/A | 规约表达式块内禁止一切赋值语句 | 无条件失败关闭报 `E0801` |
| 8 | `ForStmt` 迭代源 / `WhileStmt` / 其余控制流与声明语句（`Var`/`Drop`/`Return`/`Raise`/`Break`/`Continue`/`Yield`/`Guard`/`Mask`/`Uncheck`/`Rcheck`） | `spec_purity.ts#checkStmtInSpec` 直接拦截 | N/A | 规约表达式块内禁止循环（含 `ForStmt` 迭代源调用）、围栏、变量声明、析构与控制流跳转 | 无条件失败关闭报 `E0801` |
| 9 | 其余有副作用表达式（`NewExpr`、`OwnExpr`、`DivergeExpr`、`AwaitExpr`、`PropagateExpr`、`ResultExpr`、`OldExpr`、`ClosureExpr` 含 `mut`/`own` 捕获、模式含 `own`） | `spec_purity.ts#checkExpr` 按 AST 节点直接拦截 | N/A | AST 结构级直接拒收 | 无条件失败关闭报 `E0801` |

### 14.2 N2 口径设计（Trait 约束 / `dyn` 分派方法效果上界）

- **依据**：`R05 §3.4`（导出 `pub trait` 的库包以其 `[package] allow_effects` 作为抽象 Trait 方法的效果上限）与 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT`，以及用户决策 Q2（选 A 采纳“trait 所在包允许的效果集非空即报 `E0801`”）。
- **判定逻辑**（接入 `checkResolvedCallee` 的 `case "trait_method"`，与 `effect_inferencer.ts` `E0506` 共用 `LoadedPackage.grants` 真值源）：
  1. 先执行 `checkFnDeclPure(rc.fn, ...)`（拦 `mut self` / `own self` / `mut`/`own` 形参 / `@unsafe_api` / 非空默认体效果）；
  2. 再核查 `rc.traitKey` 声明包的 `allow_effects` 上限：
     - 内建 trait（`BUILTIN_TRAITS.has(rc.traitKey)`）：属主包 `<builtin>` 授予集恒空 → 允许；
     - 无清单单文件模式（`pkg === null`）：隐式 `allow_effects = []`（`R05 §3.1`），查到 `idx.traits.has(rc.traitKey)` → 允许，查不到 → 失败关闭报 `E0801`；
     - 包模式（`pkg !== null`）：按 `tr = idx.traits.get(rc.traitKey)` 的声明文件路径在 `pkg.modules` 定位 `traitMod`，取 `tGrant = pkg.grants.get(packageOf(traitMod))`；找不到 `tr` 或 `traitMod` 一律**失败关闭报 `E0801`**；若 `tGrant.size > 0`，静态无法保证实现无副作用，报 **`E0801`**；若 `tGrant.size === 0`（例如纯依赖包声明的 `pub trait`，即使调用方根包允许 `IO`），受 `E0506` 保证所有合法实现均无能力副作用 → 允许。
- **规范与既有语料同步**：
  - 修订 [`R05 §2.2`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) 第 87 行，明确写明“对经 Trait 约束泛型（`T: Tr`）或 `dyn Tr` 静态/动态分派调用的只读方法，若 `Tr` 声明包的 `allow_effects` 允许效果集非空，静态无法保证实现无副作用，一律报 `E0801_IMPURE_SPEC_EXPR`（无清单单文件模式与内建 Trait 隐式为空集）”；
  - `E0801-P3.jn` 为无清单单文件模式（隐式 `allow_effects = []`），继续保留为纯只读正例并补注明 `R05 §2.2` 口径；另增 `E0801-N17/`、`E0801-N18/`（包 `allow_effects = ["IO"]` 下泛型/dyn 分派报 `E0801`）与 `E0801-P4/`（调用方包 `allow_effects = ["IO"]` 但调用纯依赖包 `allow_effects = []` 声明的 trait + 纯用户算符 `==`/`-`/`[]` 合法）。

### 14.3 返工轮 2 提交与提交态实测验证记录（对照提交 `1d39e6175`）

- **代码与语料提交**：`1d39e6175`（`[agy-code] fix(spec+compiler): 返工轮 2 单源化算符纯度、trait 包效果上界与 2f 兜底语料`；全项为**根本解决**，零临时补丁、零平行查表、并发隔离红线文件零修改）。

| 门禁 / 实验 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| **G2 先红后绿（8 条新增 `E0801` 语料）** | `cd compiler && node tools/spec_corpus.ts --only=E0801,E0105-P4,E0105-P5,E0345-P130 --verbose` | 改前 `2/8`（6 条新 N1/N2 反例 `N14/N15/N16/N17/N18/N20` 全红缺 `E0801`）；改后含全部 `E0801` 共 27 条 **`27/27` 全部通过** |
| **复核轮留出探针全量复测** | `jenny check` × `r01_pkg`/`r02_pkg`/`r03`/`r04`/`r05`/`r05_pkg`/`r06`/`r07`/`r08`/`r09` | `r01_*_pkg` `E0801×1`、`r02_*_pkg` `E0801×1`、`r05_*_pkg` `E0801×1`、`r05` `E0801+E0204`、`r03`/`r04`/`r06` 均精准命中 `E0801`、`r08` `E0105×2`、`r07`/`r09` 零诊断 |
| **双后端对拍（`E0801-P4`）** | `jenny run --backend=js/c99 --fn good tests/spec_corpus/E0801/E0801-P4/case.jn` | `js=10`、`c99=10`，双端全部通过且返回值等价 |
| **导出副本撤回变异（4 刀）** | 在 `git archive HEAD` 临时副本上逐刀撤回后清理 | **MR-N1a** 删 `opCallOf` 用户算符 `callee` 写入 → `E0801-P4` `0/1` 红（失败关闭多报 `E0801`，exit 1）；**MR-N1b** 禁用 `checkOpCallee` → `E0801-N14/N15/N16/N20` `0/4` 红（exit 1）；**MR-N2** 禁用 `tGrant.size > 0` 判定 → `E0801-N17/N18` `0/2` 红（exit 1）；**MR2** 删 `FieldExpr` 2f 失败关闭 → `E0801-N19` `0/1` 红（仅剩 `E0339` 缺 `E0801`，exit 1） |
| **TypeScript / 守卫 / 审计** | `npm run typecheck`、`lower_import_guard.ts`、`state_guard.ts`、`spec_audit.ts`、`docs_audit.ts` | 全部 **通过（退出码 0）**：typecheck 0 错、`lower_import_guard` 137 文件 0 违规（47/47 自测）、`state_guard` 9/9（27/27 自测）、`spec_audit` `D1=0`/`D2=0`、`docs_audit` 失效链接 0 |
| **主控统一自检（入账 `1d39e617`）** | `node tools/orchestrator.ts verify` | **✅ 通过（退出码 0，耗时 999.1s，已由主控入账）**：`preflight` 通过（第 6 项 `impact_scan` 预测外变化 **0**；第 8 项 `patch_census` 合计 `S=101 F=42 T=5 R=214 W=165 K=33 G=13`，较合并基准 `+0`；第 9 项 `formal/` 未触及跳过）；**`regress` 50/50 通过**；**`regress --catalog` 一致** |
