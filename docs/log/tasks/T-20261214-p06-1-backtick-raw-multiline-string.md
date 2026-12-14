# 任务日志：`T-20261214-p06-1-backtick-raw-multiline-string`（`P06-1`）

- **任务 ID**：`T-20261214-p06-1-backtick-raw-multiline-string`
- **所属批次**：`B-20261214-p06-1`（Wave 2B 第 2 拍编译器前端线，`P-06 v2.2` 切片 1；与 `B-20261214-fvm-3b` 物理 0 文件重叠并行）
- **当前阶段**：实施完成（🔎 自检通过，待独立验收）
- **基线分支与提交**：工作分支 `orch/T-20261214-p06-1-backtick-raw-multiline-string`（起点 `b3ae2afd4`，对照基准 `develop @ 5986b05e1`）
- **交接单**：[`docs/handoff/T-20261214-p06-1-backtick-raw-multiline-string.md`](../../handoff/T-20261214-p06-1-backtick-raw-multiline-string.md)
- **上位权威依据**：
  - [`P-06 v2.2`](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（`P06-Q1`～`Q11` 已于 2026-12-11 整案拍板，重点 §3.1、§3.1.1、§4 `C-01`/`C-02`、§5、§6 切片 `P06-1`、附录 G）
  - [`v0.3` 协同实施总计划](../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) §3.3 & §4
  - [`docs/rules/implementation_sop.md`](../../rules/implementation_sop.md)、[`docs/rules/spec_change_sop.md`](../../rules/spec_change_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md)

---

## 1. 第 0 步全盘触点扫描与检索口径

### 1.1 检索目录与正则（供验收线同口径复核）

在 `b3ae2afd4` 上实测执行以下只读检索：

1. **全仓 `lex()` 与 `LexResult.diagnostics` / `parseErrorCode` 消费入口**：
   - 目录：`compiler/src/`、`compiler/tools/`、`compiler/tests/`
   - 命令：`rg -n '\blex\(' compiler/src/ compiler/tools/ compiler/tests/`
   - 命令：`rg -n 'parseErrorCode' compiler/src/ compiler/tools/ compiler/tests/`
   - 实测结果：全仓将 `LexResult.diagnostics` 硬编码映射为 `parseErrorCode(...)` 的入口共 **6 处**（逐文件详见 §2.2）；其余 `lex()` 调用仅计数或直接透传 `LexDiagnostic` 对象。
2. **全仓字符串字面量解码与切片触点（逐文件清理清单）**：
   - 目录：`compiler/src/`、`compiler/tools/`
   - 命令：`rg -n 'decodeString|unescape|JSON\.parse|\.slice\(1,\s*-1\)|litKind\s*===\s*"string"|case "string":' compiler/src/ compiler/tools/`
   - 实测结果：命中 **11 个**非生成、非红线编译器源码文件中的字符串解码/切片位置（另有 `compiler/src/fv/adt.ts:79` 属并行批严禁触碰红线，详见 §2.3）。
3. **同类 AST 节点构造点与 `Token` 构造点（SOP §4.2 #3）**：
   - 目录：`compiler/src/`（排除 `*.gen.ts`）
   - 命令：`rg -n 'kind:\s*"(LiteralExpr|PatternLiteral|Attribute)"' compiler/src/ -g '!*.gen.ts'`
   - 命令：`rg -n 'newlineBefore' compiler/src/ -g '!*.gen.ts'`
   - 实测结果：AST 节点命中 14 个文件，`Token.newlineBefore` 命中 3 个文件（逐文件矩阵见 §1.3）。
4. **`R14` / `R15` 产生式与诊断码计数快照**：
   - 目录：`compiler/tests/`、`compiler/src/grammar/`、`docs/design/specs/reference/`
   - 命令：`rg -n 'LEXICAL_PRODUCTION_NAMES|StringLit|E0118|E0119|E0120|153|162' compiler/src/ compiler/tests/ docs/design/specs/reference/`
   - 实测结果：`R14` 当前共 `153` 条产生式（`tests/grammar/run_tests.ts:39`、`tests/parser/run_tests.ts:57`），`R15` 当前共 `162` 码、`used.size === 128`（`tests/diagnostics/run_tests.ts:49,118,128`）；`E0119` 全仓空闲（0 占用）。
5. **全仓影响面扫描（严格对齐 `compiler/tools/impact_scan.ts:211-231` 同口径）**：
   - 目录：仓库根全部 `.jn` 与 `.jni`（排除 `.git/`、`node_modules/`、`perf_probes/`、`docs/design/archive/`），检索 `.jn` 非 `//` 注释代码及 `.jni` `jenny`/`jenny_decl`/`jenny_test` 围栏内非 `//` 注释代码中含 `` ` `` 的文件。
   - 实测结果：全仓共命中 **1 个**文件：
     - `docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn`（第 2 行：`pub fn f() -> String { return \`hello\` }`）；
     - 基线实测：`cd compiler && node src/jenny.ts check ../docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn` 报 2 条 `E0105_JN_PARSE_ERROR`（`exit=1`）；本单落地后将 0 诊断接受（计入 `impact-predict` `expected_new_accept`）。
   - 另核查全仓 `.jn`/`.jni` 是否含历史三双引号 `"""`：`rg -n '"""' --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' --glob '!perf_probes/**' .` → **0 命中**。

### 1.2 流水线逐阶段触点清单（对照 `compiler_architecture_guide.md` §1）

| 阶段 | 文件与现状行号 | 现状断言 | 本单动作 |
| :--- | :--- | :--- | :--- |
| **0. 规范与真值源** | `docs/design/specs/reference/14_grammar_reference.md:140,147,345,399` | §1.6 #5 仍挂账“留待 P-06”；附录 A 共 153 产生式，缺 `RawStringLit` | **改**：§1.6 #5 正式写入 `` `...` `` 规则与 `E0119`；`Literal` 纳入 `RawStringLit`，`A.8` 增 `RawStringLit`（总数 153→154）；运行 `grammar-sync` |
| **0. 规范与真值源** | `docs/design/specs/reference/15_diagnostics_registry.md:58-59` | `E0118` 与 `E0120` 之间无 `E0119` | **改**：登记 `E0119` / `E0119_MULTILINE_STRING_INDENT`（`E` / `现行` / `R14 §1.6`）；运行 `diag-sync` |
| **0. 规范与真值源** | `docs/design/specs/reference/16_attributes_registry.md:1-52` | 参数列统一写“一个字符串字面量”，未明注包含 `RawStringLit` | **改**：说明属性实参“字符串字面量”涵盖 `StringLit` 与 `RawStringLit`（按解码值校验）；运行 `attr-sync` 验零漂移 |
| **0. 提案与回测文档** | `docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`、`docs/design/specs/proposal/README.md`、`docs/design/specs/tests/regression_catalog.md` | 提案仍标注“待分切片落地”；回测清单缺 `E0119` | **改**（实施期）：更新 `P06-1` 状态行（仅标自检通过待独立验收）与回测清单基线 |
| **1. 围栏提取** | `compiler/src/frontend/fence_extractor.ts:63-64,134-137` | CommonMark 规则 `ticks >= openTicks` 已原生支持 4+ 反引号围栏嵌套三反引号 | **不改源码**，在 `tests/lexer/run_tests.ts` 补 4 反引号 `.jni` `jenny_test` 含连续三反引号独占行的锁定单测 |
| **1. 词法与诊断常量** | `compiler/src/frontend/forbid.ts:22,45`、`compiler/src/frontend/lexer.ts:41-59,133-225,341-362` | `LexDiagnostic` 无 `code`/`fixRecipe`；`Token` 无 `rawString`；`Scanner` 遇 `` ` `` 报 `E0105`；`spanFrom` 对跨行 token 用 `Math.max(startCol, col - 1)` 会算错 `endCol`；`advance()` 会在多行串内把 `sawNewline` 置 `true` | **改**：`forbid.ts` 增 `E0119`、`FIX_E0119` 与 `lexDiagCode/Fix` 辅助；`lexer.ts` 增 `LexDiagnostic.code/fixRecipe`、`Token.rawString?: true` 与 `scanRawString()`（含保存/恢复 `sawNewline` 与跨行精确 `makeSpan`） |
| **1. 词法诊断透传** | `compiler/src/check_file.ts:160-165`、`compiler/src/module/package.ts:596-603`、`compiler/tools/spec_audit_lib.ts:226`、`compiler/tools/k0_axiom_examples.ts:81`、`compiler/tests/sema/syntax_tests.ts:59`、`compiler/tests/sema/m1_gate.ts:72,360`、`compiler/src/sema/check.ts:47-49` | 6 处均硬编码 `parseErrorCode(...)` 吞掉 `LexDiagnostic.code`；`blocksSema` 仅列 `null` / `E0105` / `E0116` | **改**：6 处全部透传 `d.code ?? parseErrorCode(...)`（`check_file.ts`/`package.ts` 同时透传 `d.fixRecipe ?? FIX_E0105`）；`blocksSema` 增 `code.startsWith("E0119")` |
| **1. 语法解析与打印** | `compiler/src/frontend/rd_parser.ts:1588-1605,2035`、`compiler/src/syntax/core_decl/index.ts:44-51,182-190`、`compiler/src/syntax/spin_meta/index.ts:226-233`、`compiler/src/frontend/ast_printer.ts`、`compiler/src/frontend/blueprint_signature.ts` | `rd_parser` 有私有 `decodeStringValue` 与 `slice(1,-1)`；`import c`/`ErrorVariant`/`test` 未拦截 `tok.rawString`；`ast_printer` 直接输出 `e.value`/`p.value`/`x.text` | **改**：`rd_parser` 改调统一 `decodeJennyStringLit`；`import c`/`ErrorVariant`/`BlueprintTest` 三处按 `R14` 显式拒绝 `tok.rawString === true` 报 `E0105`；`ast_printer` 与 `blueprint_signature` 因词法层输出规范单行双引号串，**零额外特判自动往返恒等与配对等价** |
| **1. 文法同步与测试** | `compiler/src/grammar/ebnf_sync.ts:45-47,119-143`、`compiler/src/grammar/production_probes.ts:204-210`、`compiler/tests/parser/coverage_table.ts:137,169-171`、`compiler/tests/grammar/run_tests.ts:39`、`compiler/tests/parser/run_tests.ts:57`、`compiler/tests/diagnostics/run_tests.ts:49,118,128` | 未登记 `RawStringLit`、`CharNoBacktick`、`` "`" ``、```` "``" ````；快照锁在 153 产生式与 162 诊断码 / 128 已用全名 | **改**：同步登记并更新快照断言（153→154、162→163、128→129）；`coverage_table.ts` `Literal` 增反引号正例 |
| **2. Core IR / 中立编解码真值源** | **新增** `compiler/src/core/string_lit.ts`；改动 `compiler/src/core/operator_attr.ts:23`、`compiler/src/core/safe_scope.ts:45,55` | 全仓散落 10+ 处平行字符串解码/切片，且 `safe_scope.ts:45` 用 `text.length > 2` 判空 | **改**：新建零依赖、零状态的 `core/string_lit.ts`（`encodeJennyStringLit` / `decodeJennyStringLit`），`operator_attr.ts` 与 `safe_scope.ts` 改调 `decodeJennyStringLit` |
| **3. 中立纯语义层 (`sema/`)** | `compiler/src/sema/const_eval.ts:1302-1308`、`compiler/src/sema/spin_prune.ts:237-254`、`compiler/src/sema/builtin_index.ts:130,280`、`compiler/src/sema/builtin_sync.ts:1161,1410,1804` | `const_eval` 用 `JSON.parse` fallback `slice(1,-1)`（遇 `\0`/`\'`/`\u{...}` 漂移）；`spin_prune` 私有解码缺 `\u{...}`；`builtin_index`/`builtin_sync` 各自 `JSON.parse`/`slice` | **改**：四处全部收归调用 `core/string_lit.ts:decodeJennyStringLit`；`builtin_sync.ts:1410` 报错附带 `ld.code`（若有） |
| **4. 静态验证 (`verify/`)** | `compiler/src/verify/decl_check/operators.ts:614`；核查 `literals.ts` / `synth.ts` / `check.ts` / `solver.ts` / `patterns.ts` / `ownership/*` / `borrow_cfg/*` / `bounds_prover.ts` / `effect_inferencer.ts` | `operators.ts:614` 用 `slice(1,-1)`；其余验证模块全部仅按 `litKind === "string"` 判定为 `literal` 且不解析字面量原文 | **改**：`operators.ts:614` 改调 `decodeJennyStringLit`；其余验证模块无需修改，确认零平行表 |
| **5. 共用降级层 (`backend/lower/`)** | `mono.ts`、`cleanup.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts`、`abi.ts` | 均不解析 `LiteralExpr(string)` 原文 | **不改**（确认零平行表） |
| **6. 双后端 (`backend/js/`, `backend/c99/`)** | `compiler/src/backend/js/gen.ts:483-523`、`compiler/src/backend/c99/context.ts:137-200` | `gen.ts` 与 `c99/context.ts` 各自实现 `unquote` / `unquoteJennyString`（`c99` 残留已废除的 `"""..."""` 分支） | **改**：两处均委托 `core/string_lit.ts:decodeJennyStringLit`（移除 `c99` 历史 `"""` 死分支）；核实 `emit_expr.ts`、`emit_pat.ts`、`emit_const.ts` 与 `emitStaticStringPool` 全走字节数组，100% 无损支持 `\0`/控制字符/UTF-8 |
| **— 严禁触碰（红线）** | `compiler/src/fv/**`（含 `fv/adt.ts:79`）、`compiler/tests/fv/**`、`library/builtin/**`、`library/std/**`、`formal/**`、`docs/design/archive/**` | 属并行批 `B-20261214-fvm-3b` 或本单明确红线 | **不改**（且因方案 A+ 输出规范单行双引号串，`fv/adt.ts:79` 零改动自动兼容常规反引号串） |

### 1.3 同类 AST 节点与 `Token` 构造点全集矩阵（SOP §4.2 #3）

检索命令：`rg -n 'kind:\s*"(LiteralExpr|PatternLiteral|Attribute)"' compiler/src/ -g '!*.gen.ts'` 与 `rg -n 'newlineBefore' compiler/src/ -g '!*.gen.ts'`

> **重要结构结论**：本单**不向 `LiteralExpr`、`PatternLiteral` 或 `Attribute` 新增任何语义字段**，AST 节点结构与 `NON_CHILD_KEYS` 保持零变更；仅向词法 `Token` 增加可选标记 `rawString?: true`（仅前端解析期判定非 `Literal` 位置使用，不流入 AST）。以下逐命中文件确认：

| 命中文件 | 命中行号 | 角色 | 处置（改 / 不改，因为…） |
| :--- | :--- | :--- | :--- |
| `compiler/src/frontend/surface_ast.ts` | 208, 463, 724 | Surface AST 类型定义 | **不改**（仅可选补注 `value` 为规范化字面量），节点字段集不变 |
| `compiler/src/core/ast.ts` | 446, 711 | Core AST 类型定义 | **不改**，节点字段集不变 |
| `compiler/src/frontend/lexer.ts` | 45, 178, 179, 224, 422, 444, 457 | `Token` 定义与构造、ASI pass | **改**：`Token` 增 `rawString?: true`，`scanRawString()` 产出并保存/还原 `sawNewline` |
| `compiler/src/syntax/expr_core/index.ts` | 25, 126, 130 | `PrimaryExpr` 构造 `LiteralExpr` | **不改**，已接受 `tok.kind === "string"` 并透传 `tok.value`（自然承接 `RawStringLit`） |
| `compiler/src/syntax/core_stmt/index.ts` | 70, 77 | 读 `Token.newlineBefore` 判 `drop` 语法 | **不改**，消费 `newlineBefore` 语义不变 |
| `compiler/src/syntax/spin_meta/index.ts` | 134 | 错误恢复构造 `bool` `LiteralExpr` | **改**（同文件 `:229` `test` 描述串处拦截 `tok.rawString === true` 报 `E0105`），`:134` 不改 |
| `compiler/src/frontend/rd_parser.ts` | 273, 557, 971, 1568, 1688, 1692, 1696 | `>>` 拆 token、`ConstArgExpr`/`Attribute`/`PatternLiteral` 构造 | **改**（同文件 `:1588, :2035` 统一改调 `decodeJennyStringLit`），构造点 `:971/:1568/:1688` 已消费 `kind === "string"` 无需增字段 |
| `compiler/src/sema/spin_prune.ts` | 276, 885, 927 | 常量折叠构造 `bool` `LiteralExpr` | **改**（同文件 `:237` 改调 `decodeJennyStringLit`），`bool` 构造点不改 |
| `compiler/src/sema/drop_eff.ts` | 686 | 合成 `int` `LiteralExpr` | **不改**，仅构造整型常量长度 |
| `compiler/src/sema/type_subst.ts` | 689, 690 | 合成 `int` `LiteralExpr` | **不改**，仅构造数组整型长度 |
| `compiler/src/verify/decl_check/ctfe.ts` | 772 | 折叠 `int` `LiteralExpr` | **不改**，仅构造整型常量 |
| `compiler/src/verify/decl_check/operators.ts` | 63 | 合成 `int` `LiteralExpr` | **改**（同文件 `:614` `@operator` 改调 `decodeJennyStringLit`），`:63` 不改 |
| `compiler/src/verify/decl_check/patterns.ts` | 323 | `PatternLiteral → LiteralExpr` 投影 | **不改**，完整透传 `litKind`/`value`/`span` |
| `compiler/src/verify/decl_check/synth.ts` | 419 | 合成 `int` `LiteralExpr` | **不改**，仅构造数组整型长度 |
| `compiler/src/verify/decl_check/literals.ts` | 23, 92 | `LiteralExpr` 定型与范围校验 | **不改**，`case "string"` 恒定型 `literal` |
| `compiler/src/verify/decl_check/solver.ts` | 3376, 3380 | 合成 `int` `LiteralExpr` | **不改**，仅构造数组整型长度 |
| `compiler/src/backend/lower/index.ts` | 388 | 合成 `@builtin` `Attribute` | **不改**，无字符串实参 |
| `compiler/src/backend/js/gen.ts` | 977 | 合成 `@builtin` `Attribute` | **改**（同文件 `:483` `unquote` 委托 `decodeJennyStringLit`），`:977` 不改 |
| `compiler/src/backend/c99/context.ts` | 919 | 合成 `@builtin` `Attribute` | **改**（同文件 `:137` `unquoteJennyString` 委托 `decodeJennyStringLit`），`:919` 不改 |
| `compiler/src/backend/c99/emit_expr.ts` | 341 | `emitLiteralExpr` 消费 `LiteralExpr` | **不改**，已通过 `unquoteJennyString` + `staticStringExpr` 发射 |

**确认无新增平行状态表**：
- 全链路零新增模块级可变状态（满足 `E37`）；
- 字符串字面量编解码收归唯一中立真值源 `compiler/src/core/string_lit.ts`（净消除 10 处平行解码/切片实现，满足 `E43` 与 SOP §4.1 根本解决标准）。

---

## 2. 结构设计卡

### 2.1 改什么 vs 不改什么

#### 改什么
1. **规范与真值源同步（`R14` / `R15` / `R16`）**：
   - `R14` §1.6 第 5 条与附录 A（`Literal` 增 `RawStringLit`、`A.8` 增 `RawStringLit`，总数 153→154）+ `ebnf_sync.ts` / `production_probes.ts` / `coverage_table.ts` + `grammar-sync`；
   - `R15` §2 在 `E0118` 与 `E0120` 间正式登记现行码 `E0119` / `E0119_MULTILINE_STRING_INDENT` + `diag-sync`；
   - `R16` 说明属性字符串实参涵盖 `StringLit` 与 `RawStringLit` + `attr-sync`；
   - 更新 `tests/grammar/run_tests.ts`（153→154）、`tests/parser/run_tests.ts`（153→154）、`tests/diagnostics/run_tests.ts`（162→163、used 128→129、`E0119: "现行"`）。
2. **中立编解码唯一真值源（`compiler/src/core/string_lit.ts`）**：
   - 新建零外部依赖、零可变状态的 `core/string_lit.ts`，导出 `encodeJennyStringLit(text: string): string` 与 `decodeJennyStringLit(raw: string): string`；
   - 将全仓 10 处分散解码/切片（`rd_parser.ts`、`core/operator_attr.ts`、`core/safe_scope.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts`、`sema/builtin_index.ts`、`sema/builtin_sync.ts`、`verify/decl_check/operators.ts`、`backend/js/gen.ts`、`backend/c99/context.ts`）统一收归调用 `decodeJennyStringLit`（同时解决 `sema/const_eval.ts` 原 `JSON.parse` 对 `\0`/`\'`/`\u{...}` 的既有漂移与 `core/safe_scope.ts` 按长度 `> 2` 判空脆弱性）。
3. **词法扫描与 `E0119` 全链路透传**：
   - `frontend/forbid.ts` 增 `E0119 = "E0119_MULTILINE_STRING_INDENT"` 与 `FIX_E0119`；
   - `frontend/lexer.ts` 实现 `scanRawString()`：LL(1) 双反引号 ```` `` ```` 前瞻、`\r\n`/`\r`→`\n` 归一化、单行原样保留、多行首行纯水平空白丢弃 + 末行闭合 `` ` `` 强制独占行确立精确字节前缀 $P_{\text{base}}$ + 纯水平空白正文行归一 `""` + 违例报 `E0119`、先剥缩进再还原 ```` `` ````→`` ` ``、输出 `encodeJennyStringLit(decoded)` 规范双引号串并带 `rawString: true`、保存/恢复 `sawNewline` 防 ASI 污染、跨行精确 `endLine`/`endCol`；
   - 全仓 6 处消费 `LexResult.diagnostics` 的 `parseErrorCode` 入口（`check_file.ts`、`module/package.ts`、`tools/spec_audit_lib.ts`、`tools/k0_axiom_examples.ts`、`tests/sema/syntax_tests.ts`、`tests/sema/m1_gate.ts`）透传 `d.code ?? parseErrorCode(...)`；
   - `sema/check.ts` `blocksSema(code)` 纳入 `code.startsWith("E0119")`。
4. **解析器非 `Literal` 位置失败关闭**：
   - `syntax/core_decl/index.ts`（`import c` 与 `ErrorVariant` 文案）和 `syntax/spin_meta/index.ts`（`test "..."` 描述）三处严格按 `R14` 产生式只接受双引号 `StringLit`，遇 `tok.rawString === true` 报 `E0105`。
5. **全套测试、语料、双后端差分与文档闭环**：
   - 词法/解析/围栏/往返单测（`tests/lexer/`、`tests/parser/`、`tests/c1_gate/`）；
   - `spec_corpus` `E0119/` 正反例（一分支一文件）+ `E0112` / `E0105` 交互用例；
   - `const` / `const fn` / `@spin if` / `match` / `jrt` ↔ C99（`E50`）双后端逐字节等价用例；
   - 导出副本 3 刀撤回变异自证 + 批次独立种子 `139125000` fuzz 验证（仅登记至 `docs/orchestrator/batches/B-20261214-p06-1/fuzz_seeds.json`，绝不动全局 `docs/tests/fuzz_seeds.json`）；
   - 更新提案状态行、`proposal/README.md`、`regression_catalog.md`、本任务日志实测记录与交接汇总。

#### 不改什么
1. **不做 `P06-2`/`P06-3` 任何内容**：不实现 `f"..."` / `` f`...` `` 插值字面量、`StringBuf`、`FmtError`/`FmtWrite`/`Display`/`Debug`、`FORMAT_ERROR_IN_MEMORY`、`@builtin(builtin_default)`、`@std_fmt_sink`、`RT-Vol.1 §2.3` 或 `std.fmt`；
2. **严禁触碰物理红线目录**：不改 `compiler/src/fv/**`（含 `fv/adt.ts:79`）、`compiler/tests/fv/**`、`library/builtin/**`、`library/std/**`、`formal/**`、`docs/design/archive/**`、`docs/tests/fuzz_seeds.json`；
3. **不改 `fence_extractor.ts` 围栏闭合规则**：CommonMark `ticks >= openTicks` 已满足 4+ 反引号围栏需求，仅补单测锁定；
4. **不改语义定型规则**：反引号串的静态类型与 `"..."` 同为 `literal`（按 `R02 §1.4` 兼容 `literal`/`str`/`String`，`val` 声明仍遵循 `R01 §1.1` 须显式标注类型）。

---

### 2.2 词法 → 诊断通道与 `E0119` 透传方案（回应交接单 §3 #1）

1. **`LexDiagnostic` 扩展（`compiler/src/frontend/lexer.ts`）**：
   ```ts
   export interface LexDiagnostic {
     readonly message: string;
     readonly span: SourceSpan;
     readonly code?: string;
     readonly fixRecipe?: string;
   }
   ```
   - 既有全部词法错误（未闭合 `"..."` / `'...'` / `/*...*/`、非法字符、非法转义、非法数字分隔符、移除的 `'a` 品牌、**未闭合反引号串**）仍不传 `code`，保持与既有行为 100% 兼容，由下游按文件后缀映射到 `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR` + `FIX_E0105`；
   - 多行反引号串缩进违例在 `scanRawString()` 显式传 `code: E0119`（`E0119_MULTILINE_STRING_INDENT`）与 `fixRecipe: FIX_E0119`。
2. **全仓 6 处 `LexResult.diagnostics` 映射入口统一升级**：
   | 入口文件与行号 | 现状 | 改造方式 |
   | :--- | :--- | :--- |
   | `compiler/src/check_file.ts:160-165` | 硬编码 `code: parseErrorCode(file), fixRecipe: FIX_E0105` | `code: d.code ?? parseErrorCode(file), fixRecipe: d.fixRecipe ?? FIX_E0105` |
   | `compiler/src/module/package.ts:596-603` | 硬编码 `code: parseErrorCode(path), fixRecipe: FIX_E0105` | `code: d.code ?? parseErrorCode(path), fixRecipe: d.fixRecipe ?? FIX_E0105` |
   | `compiler/tools/spec_audit_lib.ts:226` | `actualCodes.push(parseErrorCode(d.rel))` | `actualCodes.push(ld.code ?? parseErrorCode(d.rel))` |
   | `compiler/tools/k0_axiom_examples.ts:81` | `parse.push(parseErrorCode(file))` | `parse.push(ld.code ?? parseErrorCode(file))` |
   | `compiler/tests/sema/syntax_tests.ts:59` | `prelim.push(parseErrorCode(file))` | `prelim.push(d.code ?? parseErrorCode(file))` |
   | `compiler/tests/sema/m1_gate.ts:72, 360` | `prelim/codes.push(parseErrorCode(file))` | `prelim/codes.push(d.code ?? parseErrorCode(file))` |
   - 另确认：`compiler/src/sema/builtin_sync.ts:1410` 报错前附带 `ld.code ? \`[\${ld.code}] \` : ""`；`compiler/src/backend/js/run.ts:220-225` 与 `compiler/tools/probe_conform_lib.ts:117` 已直接读取 `d` 对象自动透传。
3. **`E0119` 精准行列锚点与 `blocksSema` 协同**：
   - 末行闭合 `` ` `` 未独占一行（$L_m$ 含非水平空白）：`span` 锚定闭合 `` ` `` 所在物理行列 `(closeLine, closeCol, closeLine, closeCol)`，报 1 条 `E0119` 后停止正文行无基准校验；
   - 非空正文行 $L_i$ 未以 $P_{\text{base}}$ 为精确前缀：`span` 锚定违规物理行 `(ln.physLine, 1, ln.physLine, firstNonWsCol)`，逐行报告并区分“缩进不足”与“Space/Tab 前缀不一致”；
   - `compiler/src/sema/check.ts:48` `blocksSema(code)` 加入 `code.startsWith("E0119")`，与 `E0105` 同等阻断后续语义与运行期执行，避免缩进剥离失败后的残缺恢复串引发级联 `E0112`/`E0345` 噪声。

---

### 2.3 Token 承载形态与全仓字符串解码统一方案（回应交接单 §3 #2）

#### 两种备选方案对比

| 维度 | 方案 A+（推荐）：词法层输出规范化单行 `"..."` + 唯一真值源 `core/string_lit.ts` | 方案 B：Token 保留反引号原文 + 各消费点共享 `decodeStringLiteral` |
| :--- | :--- | :--- |
| **`ast_printer.ts` 往返恒等（`E8`）** | `printExpr`/`printPattern`/`printAttrs` 直接输出规范单行 `"..."`，再次 `lex(printModule(ast))` 与原 AST 100% 逐字段恒等；不受重新格式化缩进列变化影响 | `printModule` 改变语句缩进时，多行反引号原样重打会因闭合列与正文列脱节触发 `E0119` 或解出不同值；必须在 `ast_printer` 重写多行缩进并在 `canonicalize` 二次解码 |
| **配对 `.jni`/`.jn` 属性一致（`blueprint_signature.ts`）** | `@unsafe_api("ok")` 与 `@unsafe_api(\`ok\`)` 规范化后同为 `"ok"`，`attrDiffs` 天然零误报 `E0114` | 同语义异引号会因 `x.text` 不同误报 `E0114`，需额外修改 `blueprint_signature.ts` |
| **并行批红线 `compiler/src/fv/adt.ts`** | 规范单行 `"..."` 对常规内容是合法 JSON 字符串，`fv/adt.ts:79` **零改动即兼容**，严守物理红线 | 无法改 `fv/adt.ts`，反引号串在 `fv` 路径直接解码错误 |
| **控制字符 / `\0` / UTF-8 无损性** | `encodeJennyStringLit` 将 `\` `"` `\n` `\r` `\t` `\0` 与其余 ASCII 控制符 `\u{xx}` 精确转义，UTF-8 可打印字符原样保留；与 `decodeJennyStringLit` 构成严格双射，C99 `emitStaticStringPool` 按 `uint8_t[]` 发射 100% 逐字节无损 | 同样需要处理全部控制字符与多行缩进两套逻辑 |
| **结构简洁度（SOP §4.1）** | 消除 10 处平行解码，AST 节点不增字段，补丁指标净减 | 解码逻辑需同时维护“双引号解析 + 多行反引号缩进剥离”两套状态 |

**选型结论**：采用 **方案 A+**——词法层 `scanRawString()` 完成 CRLF/CR 归一化、缩进剥离与 ```` `` ```` 还原后，经 **`compiler/src/core/string_lit.ts:encodeJennyStringLit`** 编码为规范单行 Jenny `"..."` 存入 `Token.value`（并置 `Token.rawString = true` 供解析器在 `ImportDecl`/`ErrorVariant`/`BlueprintTest` 做精确文法拦截）；全仓所有字符串解码消费者统一改调 **`core/string_lit.ts:decodeJennyStringLit`**。

#### 全仓字符串解码消费者核查表（11 处全清点）

| # | 文件与现状行号 | 现状做法 | 统一改造 |
| :-: | :--- | :--- | :--- |
| 1 | `compiler/src/frontend/rd_parser.ts:1588-1605` | 私有 `decodeStringValue`（缺 `\u{...}`） | 改调 `decodeJennyStringLit` |
| 2 | `compiler/src/frontend/rd_parser.ts:2035` | `arg.text.slice(1, -1)`（`@builtin` kv 参数） | 改调 `decodeJennyStringLit(arg.text)` |
| 3 | `compiler/src/core/operator_attr.ts:23` | `a.args[0].text.slice(1, -1)` | 改调 `decodeJennyStringLit(a.args[0].text)` |
| 4 | `compiler/src/core/safe_scope.ts:45,55` | `text.length > 2` 判空 + `JSON.parse` fallback `slice` | `isValidSafeAttr` 改为 `decodeJennyStringLit(...) !== ""`；`extractSafeReason` 改调 `decodeJennyStringLit` |
| 5 | `compiler/src/sema/const_eval.ts:1302-1308` | `JSON.parse` fallback `slice`（`\0`/`\'`/`\u{...}` 漂移） | `decodeStrLit` 直接委托 `decodeJennyStringLit` |
| 6 | `compiler/src/sema/spin_prune.ts:237-254` | 私有 `decodeStringLiteral`（缺 `\u{...}`） | 直接改调 `decodeJennyStringLit` |
| 7 | `compiler/src/sema/builtin_index.ts:130,280` | `JSON.parse` fallback `slice` | 改调 `decodeJennyStringLit` |
| 8 | `compiler/src/sema/builtin_sync.ts:1161,1804` | `JSON.parse` fallback `slice` | 改调 `decodeJennyStringLit` |
| 9 | `compiler/src/verify/decl_check/operators.ts:614` | `attr.args[0].text.slice(1, -1)` | 改调 `decodeJennyStringLit(attr.args[0].text)` |
| 10 | `compiler/src/backend/js/gen.ts:483-523` | 私有 `unquote` | 委托 `decodeJennyStringLit` |
| 11 | `compiler/src/backend/c99/context.ts:137-191` | 私有 `unquoteJennyString`（残留废除的 `"""` 分支） | 委托 `decodeJennyStringLit`（删 `"""` 死分支） |
| — | `compiler/src/fv/adt.ts:79`（**红线禁碰**） | `JSON.parse` fallback `slice` | **不改**；因规范双引号串对常规文本为合法 JSON，自动兼容 |

---

### 2.4 多行缩进剥离 8 项边界情形推演（回应交接单 §3 #3）

算法顺序严格遵循 `P-06 v2.2 §3.1.1`：① 物理扫描阶段按 LL(1) 前瞻识别 ```` `` ````（暂保留双写形态，确保其作为非空白参与行空白判定且不被前缀剥离截断）与单闭合 `` ` ``，同步将 `\r\n` / 独立 `\r` 归一化切分为逻辑行序列 $[L_0, L_1, \dots, L_m]$ 并记录每行物理行号；② 单行态（$m = 0$）不做空白裁剪；③ 多行态（$m \ge 1$）校验 $L_m$ 仅含水平空白 `[ \t]*`（否则在闭合 `` ` `` 处报 `E0119` 并停止正文校验）以确立精确字节前缀 $P_{\text{base}} = L_m$、丢弃 $L_m$；若 $L_0$ 仅含 `[ \t]*` 则丢弃 $L_0$（否则保留 $L_0$ 且不剥缩进）；正文行 $L_1 \dots L_{m-1}$ 中仅含 `[ \t]*` 者归一为空串 `""`，其余非空行校验 `startsWith(P_base)`（违者在该行报 `E0119`）并剥离前 $|P_{\text{base}}|$ 字节；④ 对保留各行执行 `replaceAll("``", "`")` 还原双反引号并以 `\n` 连接，最后调用 `encodeJennyStringLit` 输出规范单行 `"..."`。

| 编号 | 边界情形 | 输入形态 | 精确结果 / 诊断 |
| :-: | :--- | :--- | :--- |
| ① | **空串** | ```` `` ```` | 第 1 个 `` ` `` 开串，第 2 个 `` ` `` 前瞻非 `` ` `` 立即闭合；单行态 → `""`（0 字节）；若是 3 个反引号 ```` ``` ```` 则是开串 + 双写 ```` `` ```` + EOF → 报 `E0105` 未闭合 |
| ② | **仅含单个反引号** | ```` ```` ````（4 个反引号） | 第 1 个开串 + 第 2/3 个双写 `rawText="``"` + 第 4 个闭合；单行态还原得 ``"`"``（1 字节 `0x60`） |
| ③ | **含连续双反引号且独占行的多行串** | 闭合行缩进 2 格，中间正文行写 `  ```` `（2 格 + 2 个字面反引号即 4 个源码反引号）或 `  `` ` | 正文行因含 ```` `` ```` 判为非空白，经 `startsWith("  ")` 剥离 2 格后还原为 ``"``"`` / ``"`"``；在 `.jni` 中若出现 `>= 3` 连续反引号独占行须用 4+ 反引号围栏 |
| ④ | **首行非空且后续行需剥缩进** | `` `first\n    second\n  ` `` | $L_0=\text{"first"}$ 含非空白故保留且**不剥缩进**；$L_2=\text{"  "}$ 确立 $P_{\text{base}}=\text{"  "}$ 并丢弃；$L_1$ 剥 2 格得 `"  second"` → `"first\n  second"` |
| ⑤ | **闭合 `` ` `` 在第 0 列（$K=0$）** | `` `\n  a\nb\n` `` | $L_0=""$ 丢弃，$L_3=""$ 确立 $P_{\text{base}}=""$（$K=0$）并丢弃，正文行全部保留原缩进 → `"  a\nb"` |
| ⑥ | **含空行与纯空白正文行** | `` `\n    a\n\n  \n      \n    b\n    ` `` | 空行、短于 $K=4$ 的 `"  "` 行、长于 $K=4$ 的 `"      "` 行均满足 `/^[ \t]*$/`，全部归一为空串 `""`（不报 `E0119`、不留多余空白）→ `"a\n\n\n\nb"` |
| ⑦ | **Space vs Tab 混用前缀不一致** | 闭合行 $P_{\text{base}}=\text{"\t"}$，正文行 `"    x"`（或闭合 `"  "`，正文 `"\tx"`） | `!ln.rawText.startsWith(pBase)` → 报 **`E0119_MULTILINE_STRING_INDENT`**，span 锚定违规正文行物理行号，提示 Space/Tab 前缀不一致 |
| ⑧ | **CRLF（`\r\n`）与独立 CR（`\r`）** | 多行 `\r\n` 与多行独立 `\r`；单行含字面 `\r`（两字符 `\`+`r`）vs 含真实 `0x0D` 字节 | 多行 `\r\n` 与独立 `\r` 均先归一化为 `\n`（独立 `\r` 同步推进物理行号），剥离后与 LF 逐字节相同；单行字面 `\`+`r` 原样保留 2 字节；含真实 `0x0D` 字节归一为 `\n` 后按多行态校验（若闭合 `` ` `` 未独占行报 `E0119`） |

附加核对：**空多行串**（`` `\n` `` 或 `` `  \n  ` ``）首末行均丢弃得 `""`；**尾随换行**（闭合 `` ` `` 前多留一空行）得 `"hello\n"`；**`sawNewline` 隔离**（如 `return \`\n  hi\n\``）保存进入前 `sawNewline = false` 并在 `push` 前还原，绝不在 `return` 后误插 ASI 分号。

---

### 2.5 `R14` 产生式与 `ErrorVariant`/`ImportDecl`/`BlueprintTest` 边界核对（回应交接单 §3 #4）

1. **`R14 附录 A` 挂法**：
   - `A.6`：`Literal = IntLit | FloatLit | StringLit | RawStringLit | CharLit | "true" | "false" ;`（自动覆盖 `PrimaryExpr`、`Pattern`、`ConstArgExpr`、`AttrArg` 四类语法位置）；
   - `A.8`：`RawStringLit = "`" , { CharNoBacktick | "``" } , "`" ;   (* 单/多行免转义反引号串，缩进剥离与 E0119 见 §1.6 *)`；
   - `ImportDecl`（`import c StringLit as Ident`）、`ErrorVariant`（`= StringLit`）、`BlueprintTest`（`test StringLit Block`）：遵循 `P-06 v2.2 §3.1.1` 第 1 条（表达式、模式、属性字面量位）与交接单 §2.1 #1，**保持仅写 `StringLit`**，并在解析器三处显式检查 `tok.rawString === true` 报 `E0105`，确保文法真值源与解析器 100% 严格一致、零悄悄放行。
2. **`ebnf_sync` / 探测 / 审计同步清单**：
   - `compiler/src/grammar/ebnf_sync.ts`：`LEXICAL_PRODUCTION_NAMES` 增 `"RawStringLit"`；`UNDEFINED_REF_WHITELIST` 增 `["CharNoBacktick", "A.8 词法示意"]`；`PUNCTUATION_LITERAL_WHITELIST` 增 `` "`" `` 与 ```` "``" ````；
   - `compiler/src/grammar/production_probes.ts`：`PRODUCTION_PROBES` 增 `RawStringLit: LEXICAL`；
   - `compiler/tests/parser/coverage_table.ts`：`LEXICAL_PRODUCTIONS` 增 `"RawStringLit"`；`Literal` 正例补单行与多行反引号串；
   - `compiler/tests/grammar/run_tests.ts`（`:39`）与 `compiler/tests/parser/run_tests.ts`（`:57`）：产生式总数断言 `153` → `154`；
   - `compiler/tools/spec_audit_lib.ts`（`:226`）：`expect=` 分支透传 `ld.code ?? parseErrorCode(d.rel)`，使规范正文中任何带 `expect=E0119` 的示例可被 `E15` 精确核验。

---

### 2.6 失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 阶段 | 防线条件 | 失败关闭动作（绝不静默滑过） |
| :--- | :--- | :--- | :--- |
| **FC-1** | `lexer.ts:scanRawString`（EOF 未闭合） | 扫描至 EOF 未遇单个闭合 `` ` ``（含奇数个连续反引号如 ```` ``` ````） | 报 `E0105`（`.jn`/`.jni` 变体），产出恢复空串 token 止损，绝不静默截断 |
| **FC-2** | `lexer.ts:scanRawString`（末行独占行） | 多行态 $L_m$ 含任意非水平空白字符（含双写字面反引号 ```` `` ````） | 在闭合 `` ` `` 物理行列报 **`E0119_MULTILINE_STRING_INDENT`**，停止无基准正文行校验 |
| **FC-3** | `lexer.ts:scanRawString`（精确字节前缀） | 多行态非空正文行 $L_i$（不含非空首行 $L_0$）不满足 `rawText.startsWith(P_base)`（缩进不足或 Space/Tab 混用）；非 `[ \t]` 空白字符（如 `\v`/`\f`/`\u00A0`）不视作纯空白行 | 逐行在违规行物理行号报 **`E0119_MULTILINE_STRING_INDENT`**，绝不按视觉列宽或字符长度模糊剥离 |
| **FC-4** | `lexer.ts:scanRawString` + `applyAsi` | 多行反引号串跨越物理行；`span` 跨行计算 `endCol` | 进入前保存 `sawNewline` 并在 `push` 前还原（防 `return \`\n...\n\`` 误插 ASI `;`）；跨行 `span` 精确锚定 `(sl, sc, closeLine, closeCol)`，避免 `Math.max(startCol, col - 1)` 错算 `endCol` |
| **FC-5** | 全仓 6 处 `LexResult.diagnostics` 消费口 + `sema/check.ts:blocksSema` | 词法层发射 `E0119_MULTILINE_STRING_INDENT` | 6 处全部透传 `d.code ?? parseErrorCode(...)` 与 `d.fixRecipe ?? FIX_E0105`（绝不降级为 `E0105`）；`blocksSema` 拦截 `E0119` 阻断语义与运行期级联误报 |
| **FC-6** | `syntax/core_decl/index.ts`（`ImportDecl` / `ErrorVariant`）与 `syntax/spin_meta/index.ts`（`BlueprintTest`） | 非 `Literal` 位置收到 `tok.rawString === true` | 解析期显式报 **`E0105`**（提示改用普通双引号串 `"..."`），确保与 `R14 附录 A` 100% 吻合 |
| **FC-7** | `Attribute.args` 全部消费点（`rd_parser.ts`、`core/safe_scope.ts`、`core/operator_attr.ts`、`verify/decl_check/operators.ts`、`blueprint_signature.ts`） | 属性实参使用反引号串（含空串 ```` `` ````、多行串、含转义/特殊字符串） | 全部经 `decodeJennyStringLit` 判定：空串 `@safe(\`\`)`/`@trusted(\`\`)`/`@unsafe_api(\`\`)` 均报 **`E0112`**；`@verify`/`@operator` 按解码值匹配白名单；`.jni`/`.jn` 异引号同值声明属性配对零误报 `E0114` |
| **FC-8** | `core/string_lit.ts` 编解码与 `ast_printer.ts`（`E8`） | 含 `\`、`"`、`'`、`` ` ``、`\n`、`\r`、`\t`、`\0`、控制字符、多字节 UTF-8 / emoji 的反引号串 | `decodeJennyStringLit(encodeJennyStringLit(s)) === s` 严格双射；`lex(printModule(ast))` 零诊断且 `astEquivalent` 恒等 |
| **FC-9** | `sema/const_eval.ts`、`sema/spin_prune.ts`、`sema/builtin_{index,sync}.ts` | `const`、`const fn`、`const { ... }`、`@spin if`、`match` 常量模式消费反引号串 | 全部经 `core/string_lit.ts:decodeJennyStringLit` 统一解码，零 `JSON.parse`/`slice` 平行解码漂移，且满足 `E37`/`E43` |
| **FC-10** | `backend/js/gen.ts` 与 `backend/c99/{context,emit_expr,emit_pat,emit_const,emit_decl}.ts` | 双后端代码生成与 `E50` 黄金差分 | 均经 `decodeJennyStringLit` 解码；C99 `.rodata` 走 `uint8_t bytes[]` 逐字节发射 + `P-40` `strHash32NonZeroBytes`，双后端长度、字节、相等、`hash()`、`str`/`String` 兼容逐字节一致 |
| **FC-11** | `R14`/`R15`/`R16` 真值源与生成物 | 修改文法、诊断码或属性说明 | 全由 `grammar-sync` / `diag-sync` / `attr-sync` 生成，零手改；`E1`/`E2`/`E3`/`E11`/`E15` 与 `regress --catalog` 全绿 |

---

### 2.7 探针维度与实施期验证规划

1. **词法 / 围栏 / 解析 / 打印往返单测**（`tests/lexer/run_tests.ts`、`tests/parser/run_tests.ts`、`tests/c1_gate/run_tests.ts`）：
   - 单行免转义：`\`、`"`、`'`、```` `` ````（空串）、```` ```` ````（单反引号）、```` `a``b` ````、```` ```a``` ````、中文 UTF-8、控制字符；
   - 多行缩进剥离：全部 8+ 边界情形（§2.4 ①～⑧ + 空多行串 + 尾随空行保留 `\n`）；
   - ASI 交互：`return \`\n  hi\n\``（不误插 `;`）、多行串后同行无 `;` 接下一语句报 `E0105`、多行串后换行接下一语句正常断句、多行串后同行接 `.len()` / `+ "x"` 不断句；
   - `E0119` 精准锚点验证：闭合 `` ` `` 未独占行（含闭合前仅双反引号 ```` `` ````）指向闭合行；正文缩进不足与 Space/Tab 混用分别指向违规正文物理行；多条违规行逐行定位；
   - 非 `Literal` 位置反例：`import c \`lib.so\` as x`、`error E { A = \`msg\` }`、`test \`t\` { }` 均报 `E0105`；
   - `ast_printer` 往返恒等：含换行、反斜杠、双引号、反引号、`\0`、控制字符、中文的多行/单行反引号串经 `printModule` → `lex` → `parse` → `astEquivalent` 恒等；
   - `.jni` 4 反引号围栏单测：```` ````jenny_test ```` 内嵌含 3 个连续反引号独占行的多行反引号串正确提取且零诊断。
2. **`spec_corpus` 正反例语料（一分支一文件）**：
   - `E0119/E0119-N1.jn`：多行闭合 `` ` `` 紧贴末行正文（未独占一行）→ `E0119`；
   - `E0119/E0119-N2.jn`：正文非空行缩进少于闭合 `` ` `` 基准列 → `E0119`；
   - `E0119/E0119-N3.jn`：闭合 `` ` `` 用 Tab、正文行用 Space（Space/Tab 混用前缀不一致）→ `E0119`；
   - `E0119/E0119-N4.jn`：闭合 `` ` `` 用 Space、正文行用 Tab（反向混用）→ `E0119`；
   - `E0119/E0119-N5.jn`：首行非空但后续某正文行缩进不足 → `E0119`；
   - `E0119/E0119-P1.jn`：单行免转义（`\`、`"`、`'`、```` `` ````、```` ```` ````、```` ```a``` ````）+ 多行剥缩进 + 纯空白行归一 + 首行非空 + $K=0$ 零诊断通过；
   - `E0119/E0119-P2.jn`：属性位 `@safe(\`理由\`)`、`@trusted(\`理由\`)`、`@unsafe_api(\`前置\`)`、`@operator(\`+\`)`、`@verify(\`contracts\`)` + `const`/`@spin if`/`match` 模式使用反引号串零诊断通过；
   - `E0112` 交互反例：`@safe(\`\`)` 空反引号串报 `E0112`；
   - `E0105` 交互反例：未闭合反引号串（如 ```` `abc ````、```` ``` ````）报 `E0105`。
3. **跨阶段与双后端差分（`E50` + `const_fn_tests` + `spin_if_tests`）**：
   - 覆盖 `const`、`const fn`、`const { ... }`、顶层与表达式 `@spin if`、`match`/`is` 字符串模式、属性位、`[N]String { fill: \`...\` }`，以及 `jrt` ↔ C99 对单/多行 `` `...` ``（含反斜杠、双引号、反引号、换行、中文 UTF-8、`literal`/`str`/`String` 隐式兼容、`.len()`、`byte_at`、`==`、`hash()`）逐字节等价。
4. **撤回变异自证（导出副本上执行 3 刀）**：
   - ① 撤回末行闭合 `` ` `` 独占行检查 → `E0119-N1` 及单测必红；
   - ② 撤回 Space/Tab 精确字节前缀校验（改为仅比长度）→ `E0119-N3`/`N4` 及单测必红；
   - ③ 撤回双反引号 ```` `` ```` 前瞻转义 → 词法单测与 `E0119-P1` / `E50` 必红。
5. **批次独立 Fuzz 种子规划（SOP / 编排模式 4b）**：
   - 本批号段 `[139125000, 139126000]`（`docs/orchestrator/batches/B-20261214-p06-1/fuzz_seeds.json` 当前 `allocations: []`，与全局 `docs/tests/fuzz_seeds.json` 零冲突）；
   - 实施期自跑 `node tools/fuzz.ts --n 3000 --seed 139125000 --show 0`，并仅将种子 `139125000` 追加写入本批次 `fuzz_seeds.json`（`phase: "IMPLEMENTING"`），严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

## 3. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn"
  ],
  "expected_other_change": []
}
```

- 依据：按 `compiler/tools/impact_scan.ts:211-231` 精确同口径扫描全仓非归档 `.jn`/`.jni`，仅 `docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn`（`pub fn f() -> String { return \`hello\` }`）含非注释反引号；基线实测报 2 条 `E0105_JN_PARSE_ERROR`，本单落地后将 0 诊断通过。

---

## 待用户裁定项

无

## 请验收线确认项

1. **`ImportDecl`（`import c`）、`ErrorVariant`（`= "..."`）与 `BlueprintTest`（`test "..."`）三处按 `R14` 保持仅接受双引号 `StringLit`**：
   - **依据**：`P-06 v2.2 §3.1.1` 第 1 条明确反引号串用于“表达式、模式或属性字面量起始位置”，交接单 §2.1 #1 明确要求核查该三处并在第 0 步明示并统一检查；词法 `Token` 附带 `rawString?: true`，解析器在这三处遇反引号串时失败关闭报 `E0105`，确保与 `R14 附录 A` 产生式 100% 一致、无悄悄放行。
2. **`E0119_MULTILINE_STRING_INDENT` 纳入 `blocksSema(code)`（`compiler/src/sema/check.ts:48`）**：
   - **依据**：`sema/check.ts:46` 明确词法/语法诊断不跑语义；多行缩进剥离失败后字符串内容本身未定义，阻断语义可杜绝恢复空串引发的级联 `E0112`/`E0345` 噪声并保证 `spec_corpus` `E0119-N*` 单码精准。
3. **Token 承载采用方案 A+（词法层规范化双引号串 + `core/string_lit.ts` 唯一编解码真值源）**：
   - **依据**：交接单 §2.2 #2 与 §3 #2 要求比较选型并证明 `E8` 往返恒等、属性判空、多后端逐字节一致；同时可严守不触碰并行批红线 `compiler/src/fv/adt.ts` 并净消除全仓 10 处平行解码逻辑。
4. **多行反引号串错误恢复与多行违规报告口径**：
   - **依据**：`P-06 v2.2 §3.1.1` 第 3 条；当末行闭合 `` ` `` 未独占一行时无有效 $P_{\text{base}}$，仅在闭合 `` ` `` 物理行列报 1 条 `E0119` 不做无基准正文级联报错；当末行合法确立 $P_{\text{base}}$ 后，对每条违反精确字节前缀的非空正文行逐行锚定物理行号报 `E0119`。

---

---

## 4. 实施记录与提交态实测

### 4.1 实施提交链

| 阶段 | 提交短哈希 | 内容摘要 | 修法性质 |
| :--- | :---: | :--- | :---: |
| 第 0 步设计卡 | `d62d6a7b7` | 触点扫描、设计卡、`impact-predict`（`claude-acceptance` 核对 `PASS_WITH_NOTES`：`c39159b4b` / `234b29f57`） | 设计卡 |
| 主实现 | `edaf71e47` | `R14`(154)/`R15`(163)/`R16` 同步及生成物刷新、新建 `core/string_lit.ts` 唯一编解码真值源、统一全仓 10 处平行解码、实现 `scanRawString()` 与 `E0119` 全链路透传、`blocksSema` 阻断、3 处非 `Literal` 拦截、13 条语料 + 单元/E50 测试 + 批次 fuzz 种子表（52 文件） | **根本解决**（零临时补丁） |
| 单测补强 | `d40618110` | 补强 `tests/lexer/run_tests.ts` #34 等长 Space/Tab 混用 `E0119` 断言，确保 M2 撤回变异同时击杀单测与语料 | **根本解决** |
| 测试修复 | `aee61657b` | 补齐 `tests/diagnostics/run_tests.ts` #25 `frontendRun`/`checkFiles` 显式参数（E19）并修正 `E0119-P3`/`P5` 多行串闭合列缩进（E16） | **根本解决** |
| Q1=B 授权顺手修 | `ab5222ee7` | 按用户决策 `Q1=B` 将 `compiler/tests/lower/c99_abi_lower_tests.ts` T04 的 2 个 `D397` 探针内置为夹具源码（不碰 `docs/design/archive/`），解除基线 `df2feb770` 归档断链 | **根本解决** |

### 4.2 失败关闭防线落位清单（FC-1～FC-11）

| 编号 | 落地位置（`file:line`） | 验证覆盖 |
| :--- | :--- | :--- |
| **FC-1** | `compiler/src/frontend/lexer.ts:445-451`（未闭合报普通词法错→`E0105`） | `E0105-N57.jn`、`E0105-N58.jn`、`tests/lexer/run_tests.ts` #34 |
| **FC-2** | `compiler/src/frontend/lexer.ts:465-477`（`!isHorizWs(lastLine.rawText)` 锚闭合 `` ` `` 单报 `E0119`） | `E0119-N1.jn`、`tests/lexer/run_tests.ts` #34、撤回变异 M1 |
| **FC-3** | `compiler/src/frontend/lexer.ts:489-513`（`!ln.rawText.startsWith(pBase)` 精确字节前缀逐行报 `E0119`） | `E0119-N2..N5.jn`、`tests/lexer/run_tests.ts` #34、撤回变异 M2 |
| **FC-4** | `compiler/src/frontend/lexer.ts:176-180,398,448,453,459,474,516`（`sawNewline` 保存/还原 + 跨行 `spanFrom`/`makeSpan`） | `tests/lexer/run_tests.ts` #33、撤回变异 M4 |
| **FC-5** | `compiler/src/check_file.ts`、`module/package.ts`、`tools/spec_audit_lib.ts`、`tools/k0_axiom_examples.ts`、`tests/sema/syntax_tests.ts`、`tests/sema/m1_gate.ts` + `sema/check.ts`（`blocksSema` 纳 `E0119`） | `tests/diagnostics/run_tests.ts` #25（`.jn`/`.jni`/`parseSource`/`spec_audit`）、撤回变异 M5 |
| **FC-6** | `compiler/src/syntax/core_decl/index.ts`（`import c`、`ErrorVariant`）、`compiler/src/syntax/spin_meta/index.ts`（`test` 块）拒 `tok.rawString === true` 报 `E0105` | `tests/parser/run_tests.ts`（3 项非 `Literal` `E0105` 断言） |
| **FC-7** | `compiler/src/core/safe_scope.ts`、`core/operator_attr.ts`、`verify/decl_check/operators.ts`、`frontend/rd_parser.ts` 均经 `decodeJennyStringLit` | `E0112-N35.jn`（`@safe(\`\`)`）、`E0119-P2.jn`、`tests/diagnostics/run_tests.ts` #25（配对异引号零 `E0114`） |
| **FC-8** | `compiler/src/core/string_lit.ts`（7 规范转义优先，其余 C0/DEL 用 `\u{hex}`，UTF-8/emoji 原样保留） | `tests/lexer/run_tests.ts` #30（含 `0x01`/`0x1B`/`0x7F`/UTF-8/emoji）、`tests/parser/run_tests.ts`（`E8` 往返恒等） |
| **FC-9** | `compiler/src/sema/const_eval.ts`、`sema/spin_prune.ts`、`sema/builtin_index.ts`、`sema/builtin_sync.ts` 统一调 `decodeJennyStringLit` | `E0119-P3.jn`、`E0119-P4.jn`、`E0119-P5.jn`、`tests/sema/const_fn_tests.ts`（8/8）、`tests/sema/spin_if_tests.ts`（32/32） |
| **FC-10** | `compiler/src/backend/js/gen.ts`、`compiler/src/backend/c99/context.ts` 委托 `decodeJennyStringLit`/`decodeJennyCharLit`（删 `c99` 废除 `"""` 死分支并修 `unquoteJennyChar` 对 `'\"'` 缺陷） | `compiler/tools/c99_diff.ts` `G5:p06_1_backtick_raw_multiline_string`（`E50` Clang + GCC 全绿，含 `D251` 字符/字符串转义全集） |
| **FC-11** | `R14`（154 产生式）、`R15`（163 码 / 129 已用全名）、`R16` 及 `grammar-sync`/`diag-sync`/`attr-sync` 生成物 | `E1`、`E2`、`E3`、`E5`、`E8`、`E11`、`E15` 与 `regress --catalog` 全绿 |

### 4.3 提交态验证与实测数字

1. **G2 先写用例跑红基线**：实现词法前先落齐 13 条新增 `spec_corpus` 用例（`E0119-N1..N5`、`E0119-P1..P5`、`E0112-N35`、`E0105-N57..N58`），实跑红灯基线 **11 / 13 失败**（仅 `E0105-N57`/`N58` 因基线将 `` ` `` 判非法字符原即报 `E0105`）。
2. **主控自检门禁（`node tools/orchestrator.ts verify` @ `ab5222ee7`，耗时 `521.0s`，已由主控入账）**：
   - `preflight`：通过（跳过第 2 项三件套闭环，待文档提交后由 `PREFLIGHT` 秒级核对并复用）；
   - `impact_scan` 预测比对：**PASS**（预期外变化 `0`，唯一变化文件 `docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn` 由 `E0105` 转为 0 诊断接受，与 `impact-predict` 100% 吻合）；
   - `patch_census.py`（当前树 vs `develop` 基准树）：**合计 `S=108 (+0) F=45 (+0) T=7 (+0) R=214 (+0) W=171 (+0) K=39 (+0) G=13 (+0)`**，全部 7 项指标零增长；
   - `regress`：**50 / 50 通过**（含 `E1` `grammar-check` 154 产生式、`E2` `diag-check` 163 码、`E3` `attr-check` 18 属性零漂移、`E6` 词法 35/35、`E8` 解析 38/38、`E11` 诊断 25/25、`E15` 规范审计 57 条、`E16` 规范语料 3518 条 `run 3496/3496` 覆盖 `137/137` 码、`E19` `tsc` 0 错误、`E37` 零新增模块级状态、`E43` 156 文件 0 违规、`E49` 20/20、`E50` C99 黄金差分 Clang `runtimeDiffPassed=86, compileOnlyDriverLimitPassed=4, exempt=0, failed=0` + GCC 常驻档通过）；
   - `regress --catalog`：**一致**。
3. **跨序复核（因改动触及 `E16X_FULL_TRIGGERS` 中的 `compiler/src/check_file.ts`）**：
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**`3518 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0`**（退出码 `0`，耗时 `189.5s`）。
4. **导出副本 5 项撤回变异自证（`git archive HEAD` 临时副本上实跑，未改动工作区）**：
   - **M1**（撤回 `!isHorizWs(lastLine.rawText)` 闭合行独占校验）→ `tests/lexer/run_tests.ts` #34 **红**（CAUGHT）；
   - **M2**（撤回 `startsWith(pBase)` 精确字节前缀，改为仅按长度比对）→ `tests/lexer/run_tests.ts` #34 **红** + `E0119-N3.jn` / `E0119-N4.jn` 变为 0 诊断漏放（CAUGHT）；
   - **M3**（撤回双写反引号 ```` `` ```` LL(1) 前瞻）→ `tests/lexer/run_tests.ts` #31 **红** + `E0119-P1.jn` 报 2 条误拒诊断（CAUGHT）；
   - **M4**（撤回 `scanRawString` 的 `sawNewline` 保存/还原）→ `tests/lexer/run_tests.ts` #33 `return` ASI 断言**红**（CAUGHT）；
   - **M5**（撤回 `check_file.ts` 与 `spec_audit_lib.ts` 的 `d.code` 透传）→ `tests/diagnostics/run_tests.ts` #25 **红**（CAUGHT）。
5. **批次独立种子差分模糊（登记至本批次 `docs/orchestrator/batches/B-20261214-p06-1/fuzz_seeds.json`，未碰全局 `docs/tests/fuzz_seeds.json`）**：
   - `seed=139125000`（`--n 3000`）：语料种子 `3049`，变异体 `2039`，`308234` 步，接受 `299`（干净 `213`、未验证 `86`、**健全性缺陷 `0（内存）/ 0（类型）`**），拒绝 `1739`，不可达变多 `0`；审计缺陷 `1`（逐字命中基线既有开放台账 **`D384`** `E0345-P105.jn` 去掉类型标注 `[GC_AUDIT_MISSED_ROOT]`，与本单无关）；
   - `seed=139125001`（`--n 3000`）：退出码 **`0`**；语料种子 `3049`，变异体 `2048`，`292844` 步，接受 `293`（干净 `217`、未验证 `76`、**健全性缺陷 `0（内存）/ 0（类型）`**），拒绝 `1755`，不可达变多 `0`，**审计缺陷 `0`**。
6. **台账 `D251` 核实与处理**：
   - 核实 `backend/js/gen.ts` 早期已改手动循环支持 `\u{...}`，但 `sema/const_eval.ts` 仍残留 `JSON.parse` 漂移、`backend/c99/context.ts:196` `unquoteJennyChar` 存在 `'\"'` 转义翻倍缺陷；
   - 本单将全仓 10 处字符串/字符解码收归 `compiler/src/core/string_lit.ts` 并补双端回归（`tests/lexer/run_tests.ts` #30 + `E50` `G5:p06_1_backtick_raw_multiline_string`），已将 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d251) 中 `D251` 总览短状态更新为 `待验收` 并在 `- **状态轨迹**：` 末尾追加记录，留待验收线独立复核后关闭。

### 4.4 没做 / 交接给验收线与后续切片

- 未做 `P06-2` / `P06-3` 任何内容（`f"..."` / `` f`...` ``、`StringBuf`、`FmtWrite` / `Display` / `Debug`、`FORMAT_ERROR_IN_MEMORY`、`G-62`）；
- 严守红线未触碰 `compiler/src/fv/**`、`compiler/tests/fv/**`、`library/builtin/**`、`library/std/**`、`formal/**`、`docs/design/archive/**`、全局 `docs/tests/fuzz_seeds.json`；
- 独立验收线可复核 `--full`、独立留出探针、`D251` 关闭条件以及提案 `P-06` 的 `P06-1` 验收标记。

---

## 需留意事项（告知）

1. **红线目录 `compiler/src/fv/adt.ts:79` 保持未改**：该文件归属并行批 `B-20261214-fvm-3b` 严禁触碰；本单采用方案 A+ 输出规范化双引号串后，`fv/adt.ts` 对常规反引号字符串（含换行、反斜杠、双引号、反引号、中文 UTF-8）已零改动兼容；若后续形式化验证需精确支持含内嵌 `\0` 或 `\u{...}` 转义的字符串字面量，可在后续单将 `fv/adt.ts:79` 切至 `core/string_lit.ts:decodeJennyStringLit`（`E43` 规则 9a 已放行 `fv/` 导入 `src/core/**`）。
2. **顺手根治并双端锁定台账 `D251`**：统一全仓 10 处平行字符串/字符解码至 `compiler/src/core/string_lit.ts`，同步消除 `sema/const_eval.ts` 的 `JSON.parse` 漂移与 `backend/c99/context.ts` `unquoteJennyChar` 的 `'\"'` 缺陷；已更新 `docs/ledger/compiler.md` `D251` 为 `待验收` 并在 `E50` 与词法单测补双端回归。
3. **按用户决策 `Q1=B` 顺手修复基线 `develop` 既有的 `E49 T04` 归档断链**：`develop`（`5986b05e1`）历史归档提交 `df2feb770` 迁走 `docs/tests/2026-12-07_c99_0_abi_lower_acceptance_probes/` 时漏改 `compiler/tests/lower/c99_abi_lower_tests.ts:875`（`join(...)` 拼接路径）；按 `Q1=B` 授权已将 2 个 `D397` 探针内置为夹具源码（不碰只读归档目录），解除 `E49` 阻塞（合并回 `develop` 后亦可同时解除并行批 `B-20261214-fvm-3b` 的同一阻塞）。
4. **批次新种子 fuzz 双号记录**：`seed=139125000` 命中基线既有开放台账 `D384`（`E0345-P105.jn` `[GC_AUDIT_MISSED_ROOT]`，健全性缺陷 `0/0`），顺延取同批次 `seed=139125001` 退出码 `0`（健全性缺陷 `0/0`、审计缺陷 `0`），两号均已登记至本批次 `docs/orchestrator/batches/B-20261214-p06-1/fuzz_seeds.json`。
5. **影响面预判唯一存量变化文件**：`docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn` 由 `E0105` 转为 0 诊断接受，已通过 `impact_scan` 预测比对（预期外变化 `0`）。

## 流程摩擦

无
