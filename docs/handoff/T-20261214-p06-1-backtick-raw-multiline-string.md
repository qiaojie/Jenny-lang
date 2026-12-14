# 任务交接单：`T-20261214-p06-1-backtick-raw-multiline-string`（`P06-1`）

- **任务 ID**：`T-20261214-p06-1-backtick-raw-multiline-string`
- **所属批次**：`B-20261214-p06-1`（Wave 2B 第 2 拍编译器前端线，`P-06 v2.2` 切片 1；与 `B-20261214-fvm-3b` 物理 0 文件重叠并行）
- **优先级**：P1（`P-06 v2.2` 首切片，零运行时/内建耦合，为 `P06-2` `f"..."` / `` f`...` `` 插值与 `StringBuf` 铺路）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **权威上位依据**：
  - [`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（`P-06 v2.2`，`P06-Q1`～`Q11` 全部已整案拍板，重点见 §3.1、§3.1.1、§4 `C-01`/`C-02`、§5、§6 切片 `P06-1`）
  - [`docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) §3.3 & §4
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 任务目标与物理边界红线

按已整案拍板的 `P-06 v2.2` §3.1.1 与 §6 切片 `P06-1`，全链路落地**反引号单/多行免转义字符串字面量（`` `...` ``）**与词法诊断码 **`E0119`（符号名 `MULTILINE_STRING_INDENT`）**，同步更新 `R14`/`R15`/`R16` 真值源与生成物，贯通词法、解析、属性参数、`const` 求值、`@spin if` 裁剪、打印器往返以及 `jrt` / C99 双后端等价运行。

### 严格文件边界红线（与并行批 `B-20261214-fvm-3b` 物理 0 重叠）
- **本单范围（只做 `P06-1`，不做 `P06-2`/`P06-3`）**：
  - **不包含** `f"..."` / `` f`...` `` 插值字面量、`StringBuf`、`FmtWrite` / `Display` / `Debug`、`FORMAT_ERROR_IN_MEMORY`、`@builtin(builtin_default)`、`@std_fmt_sink` 或 `RT-Vol.1 §2.3` 改动（均留待 `P06-2`）。
- **严禁触碰**：
  - `compiler/src/fv/**` 与 `compiler/tests/fv/**`（专归并行批 `B-20261214-fvm-3b`）；
  - `library/builtin/**` 与 `formal/**`（本单不新增内建类型/方法，零 `E42` 触发）；
  - `library/std/**`（标准库归独立批次）；
  - `docs/design/archive/`（只读铁律）。
- **严禁手改生成物**：`R14` / `R15` / `R16` 对应生成物必须由 `grammar-sync`、`diag-sync`、`attr-sync` 生成。
- **严守架构门禁**：`E37`（零模块级可变状态）、`E43`（导入方向守卫）、`E19`（TypeScript `strict` + `erasableSyntaxOnly`）。

---

## 2. 本单必须交付的核心内容

### 2.1 规范正文与真值源同步（`R14` / `R15` / `R16`）

1. **`R14`（`docs/design/specs/reference/14_grammar_reference.md`）与 `grammar-sync`**：
   - 更新 `R14 §1.6` 第 5 条：销项原“多行/原始字符串留待 P-06”挂账，正式写入反引号免转义单/多行统一字面量 `` `...` `` 规则（LL(1) 双反引号 ```` `` ```` 转义、`\r\n`/`\r` $\to$ `\n` 归一化、单行原样保留、多行首行纯空白丢弃 + 末行闭合 `` ` `` 强制独占一行作精确字节前缀 $P_{\text{base}}$ 剥离 + 纯空白正文行归一空串 + 违例报 `E0119`）；
   - 更新 `R14 附录 A`：
     - `Literal` 产生式纳入 `RawStringLit`（与 `StringLit` 并列，自然覆盖 `PrimaryExpr`、`Pattern`、`ConstArgExpr` 与 `AttrArg`）；
     - `A.8` 词法元素区新增 `RawStringLit` 产生式（并在 `compiler/src/grammar/ebnf_sync.ts` 的 `LEXICAL_PRODUCTION_NAMES` 同步登记 `RawStringLit`）；
     - 核查 `ErrorVariant` / `ImportDecl` / `BlueprintTest` 中是否只写 `StringLit`（遵循 `P-06 v2.2` §3.1.1：表达式、模式、属性实参位支持 `RawStringLit`；若 `ErrorVariant` / `BlueprintTest` 仍保留 `StringLit` 在第 0 步明示并统一检查）；
   - 运行 `cd compiler && node src/jenny.ts grammar-sync` 同步 `jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`，补齐 `production_probes.ts` / `coverage_table.ts` 对 `RawStringLit` 的覆盖。
2. **`R15`（`docs/design/specs/reference/15_diagnostics_registry.md`）与 `diag-sync`**：
   - 在 `E0118` 与 `E0120` 之间正式登记 **`E0119`**（符号名 `MULTILINE_STRING_INDENT`，级别 `E`，状态 `现行`，定义处 `R14 §1.6`）：多行反引号字符串（`` `...` ``）的闭合 `` ` `` 未独占一行，或某非空正文行的前导空白未以闭合 `` ` `` 前导空白为精确字节前缀（缩进不足或 Space/Tab 混用不一致）；
   - 运行 `cd compiler && node src/jenny.ts diag-sync` 同步 `compiler/src/diagnostics/registry.gen.ts` 与相关计数快照（如 `E11`）。
3. **`R16`（`docs/design/specs/reference/16_attributes_registry.md`）与 `attr-sync`**：
   - 核查并确认 `R16` 与 `AttrArg`（`Literal`）对属性实参位使用反引号字符串（如 `@safe(\`...\`)`、`@trusted(\`...\`)`、`@unsafe_api(\`...\`)`、`@operator(\`+\`)`）的表述与校验一致（例如 `@safe(\`\`)` 空串须照旧报 `E0112_UNKNOWN_ATTRIBUTE`）；若 `R16` 有说明需微调则同步运行 `attr-sync`。
4. **`.jni` 围栏文档说明**：
   - 核实 `compiler/src/frontend/fence_extractor.ts` 在 4+ 反引号围栏（如 ```` ````jenny_test ````）内嵌 `` `...` `` 含连续三反引号独占行时按 CommonMark 正常提取，无需改围栏闭合规则，补单测锁住该行为。

### 2.2 词法扫描、统一解码真值源、解析与打印器往返

1. **词法器 `compiler/src/frontend/lexer.ts`**：
   - 遇到 `` ` ``（`0x60`）进入 `scanRawString()`：
     - 严格关闭 `\` 反斜杠转义（`\`、`"`、`'` 均原样保留）；
     - 遇到 `` ` `` 时前瞻下一字符：若为 `` ` ``（即 ```` `` ````）消费两字符产出 1 个字面 `` ` `` 并继续；否则闭合；EOF 未闭合报 `E0105` 词法错；
     - **先解码连续双反引号还是先缩进剥离？**严格按 `P-06 v2.2` §3.1.1：先做 `\r\n`/`\r` $\to$ `\n` 换行归一化与逻辑行切分，校验并剥离首末定界行及精确字节前缀 $P_{\text{base}}$（末行闭合 `` ` `` 含非空白字符、或某非空正文行不以 $P_{\text{base}}$ 为精确前缀时，发射带明确诊断码 `E0119` 的 `LexDiagnostic`，不与 `E0105` 混淆！注意：**行内字面反引号本身是非空白字符**，且首行若含非空白字符不丢弃也不剥缩进），再还原 ```` `` ```` $\to$ `` ` ``；
     - 单行态（归一化后不含 `\n`）不做任何空白裁剪，原样保留全部字节（空串 ```` `` ```` $\to$ `""`，单反引号 ```` ```` ```` $\to$ ``"`"``，```` `a``b` ```` $\to$ ``"a`b"``，```` ```a``` ```` $\to$ ``"`a`"``）；
     - 正确维护 `line` / `col` / `span` 与 `sawNewline`（多行反引号串跨越物理行，结束位置 `endLine`/`endCol` 精准，且串内部换行不错误触发 ASI）。
   - 为 `LexDiagnostic` 补可选 `code` 字段（缺省仍走 `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR` 变体），使 `E0119` 贯穿全部词法→诊断汇总入口（`rd_parser.ts` / `check_file.ts` / `builtin_sync.ts` 等），绝不把 `E0119` 静默降级为 `E0105`！
2. **全链路字符串解码统一（杜绝平行解码漂移）**：
   - 梳理全仓所有消费 `string` token / `LiteralExpr(litKind: "string")` / `LiteralPattern(litKind: "string")` / `Attribute.args(kind: "string")` 的位置（包括 `frontend/rd_parser.ts`、`frontend/ast_printer.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts`、`backend/js/gen.ts`、`backend/c99/emit_expr.ts`、`backend/c99/emit_pat.ts`、`core/operator_attr.ts`、`core/safe_scope.ts`、`sema/builtin_index.ts`、`sema/builtin_sync.ts`）；
   - 确保所有消费者对反引号串产出**完全一致的解码后 UTF-8 字符串值**（无论是统一在词法层规范化编码还是抽单一真值源 `decodeStringLiteral`，须在第 0 步明确选型并证明 `ast_printer.ts` `E8` 往返恒等、含控制字符/换行/双引号/反斜杠/反引号/UTF-8 多字节字符时无损、且 `E0112` 属性判空/白名单识别、`const` 求值、`@spin if` 字符串比较、`match` 字符串模式匹配、`jrt` 与 C99 字符串字面量驻留与哈希 100% 逐字节等价）。
3. **语义定型与双后端等价**：
   - `` `...` `` 静态类型恒为 `literal`（按 `R02 §1.4` 兼容 `literal`、`str`、`String`，0 运行期堆分配）；
   - 在 `const` 声明、`const fn` / `const { ... }`、顶层与表达式 `@spin if`、`match` / `is` 字符串模式、属性实参（`@safe` / `@trusted` / `@unsafe_api` / `@operator` 等）以及 `jrt` 与 C99（64/32 位）运行期均逐字节一致。

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261214-p06-1-backtick-raw-multiline-string.md` 并回答以下具体问题：
1. **词法→诊断通道与 `E0119` 透传核查**：列出全仓消费 `LexResult.diagnostics` 的全部入口，说明如何将 `E0119` 精准透传为 `E0119`（符号名 `MULTILINE_STRING_INDENT`，含报错行/列指向缩进不足的正文行或未独占一行的闭合 `` ` ``）而不影响既有 `E0105`（`.jn`/`.jni` 变体名）；
2. **Token 承载形态与全仓字符串解码统一方案**：比较“词法层输出规范化 `"..."` 文本（保留或可选记录 raw）”与“共享 `decodeStringLiteral` 助手”两种方案对 `ast_printer.ts` 往返（`E8`）、`rd_parser.ts`、`const_eval.ts`、`spin_prune.ts`、`backend/js/gen.ts`、`backend/c99/emit_expr.ts`/`emit_pat.ts`（含 C 字符串转义含 `\0`/控制字符/UTF-8）及 `operator_attr.ts` 的影响，给出唯一推荐方案与全消费者核查表；
3. **多行缩进剥离边界用例推演**：逐一确认 8 个边界情形：① 空串 ```` `` ````、② 仅含一个反引号 ```` ```` ````、③ 含连续双反引号且独占行的多行串、④ 首行非空且后续行需剥缩进、⑤ 闭合 `` ` `` 在第 0 列（$K=0$）、⑥ 含空行与纯空白正文行（归一 `""`）、⑦ Space vs Tab 混用前缀不一致报 `E0119`、⑧ CRLF（`\r\n`）与独立 CR（`\r`）在多行缩进与单行保留中的精确行为；
4. **`R14` 产生式与 `ErrorVariant`/`ImportDecl`/`BlueprintTest` 边界核对**：确认 `RawStringLit` 在 `Literal` 与 `A.8` 的挂法，以及 `ebnf_sync.ts` / `production_probes.ts` / `coverage_table.ts` / `spec_audit`（`E15`）的同步清单。

---

## 4. 验收标准与门禁要求

1. **常规实施期回归与守卫（按实施 SOP §5 默认不跑 `--full`，`--full` 留给验收线）**：
   - `node compiler/tools/regress.ts` 全绿（覆盖 `E1` `grammar-check`、`E2` `diag-check`、`E3` `attr-check`、`E4`/`E5`/`E6`、`E8` 往返、`E11`、`E15` `spec_audit`、`E16` `spec_corpus`、`E19` tsc、`E37`、`E43`、`E50` 双后端差分等）；
   - `node compiler/tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **正反例矩阵与撤回变异全覆盖**：
   - **词法/解析/打印往返单测**（`compiler/tests/lexer/`、`compiler/tests/parser/`、`compiler/tests/c1_gate/`）：覆盖单行免转义（`\`、`"`、`'`、```` `` ````、```` ```` ````、```` ```a``` ````）、多行首末定界换行剥离、闭合 `` ` `` 缩进剥离、纯空白正文行归一、首行非空保留、CRLF/CR 归一化、ASI 多行续行交互、`ast_printer` 往返恒等，以及 4 反引号 `.jni` `jenny_test` 围栏含连续三反引号行提取；
   - **`spec_corpus` 正反例语料**（按一个分支一个文件原则）：新增 `E0119` 正反例（闭合 `` ` `` 紧贴正文、正文行缩进少于基准列、Space/Tab 混用报 `E0119`；合法单/多行反引号串与属性位 `@safe(\`理由\`)` 零诊断通过；空串 `@safe(\`\`)` 报 `E0112`；未闭合反引号串报 `E0105`）；
   - **跨阶段与双后端差分（`E50`）**：覆写 `const` / `const fn` / `@spin if` / `match` 模式 / `jrt` + C99（64/32 位）对单行与多行 `` `...` ``（含反斜杠、双引号、反引号、换行、中文 UTF-8、`literal` 预置哈希与 `str`/`String` 隐式兼容）逐字节一致；
   - **撤回变异自证**：至少执行 3 刀撤回变异（① 撤回末行闭合 `` ` `` 独占行检查、② 撤回 Space/Tab 精确字节前缀校验、③ 撤回双反引号 ```` `` ```` 前瞻转义），均须被新增测试立刻击杀；
   - 本批独立 fuzz 种子区间见 `docs/orchestrator/batches/B-20261214-p06-1/fuzz_seeds.json`：`[139125000, 139126000]`。
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261214-p06-1-backtick-raw-multiline-string.md` 逐项标明“根本解决 / 临时补丁”，如实填写提交态实测数字；
   - 同步 `docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md` 卷首状态行与 `docs/design/specs/proposal/README.md` 对应行（标注 `P06-1` 实施自检通过、待独立验收）；
   - 完成后在本文末追加“## 完成情况汇总”（实施方只写到“🔎 自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-14）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行】ImportDecl（import c）、ErrorVariant（= "..."）、BlueprintTest（test "..."）三处保持只接受 StringLit，遇 rawString 报 E0105。P-06 §3.1.1 第 1 条只把反引号串放在表达式、模式、属性字面量位，交接单 §2.1 #1 也允许保留；基线里反引号在这些位置本来就报 E0105，不属于扩大报错范围。三处各补 1 条 E0105 单测；R14 附录 A 这三条产生式保持 StringLit 不动。
- 【确认项 2 答复：放行】blocksSema 纳入 E0119，与 E0105、E0116 同等阻断语义。另需复核：module/package.ts 依靠 parseDiags 非空置 clean=false、backend/js/run.ts:220 把全部词法诊断计为解析错误，这两条路径对 E0119 同样阻断，补 1 条 run 模式含 E0119 文件不执行的用例。
- 【确认项 3 答复：放行】Token 承载用方案 A+（词法层输出规范化双引号串，core/string_lit.ts 作唯一编解码真值源）。同时把 lexer.ts:43 Token.value 的注释“源码原文切片”改成准确描述（反引号串是规范化编码，不是源码切片）。E8 是按 AST 等价比较（tests/parser/run_tests.ts），不会受源码形态变化影响。
- 【确认项 4 答复：放行】报告口径：闭合行不合法时只在闭合反引号处报 1 条 E0119；闭合行合法后，违例正文行逐行报。spec_corpus 的 expect 头按实际诊断条数书写，N1～N5 每个文件只放 1 处违例，保证单码精准。
- 【解码统一的行为不变性】10 处解码收归 decodeJennyStringLit 后，对词法器已接受的全部双引号串和字符字面量，输出必须与改前逐字节一致。字符路径（gen.ts:6197 用引号包裹 char 后解码、c99/context.ts:194-196 unquoteJennyChar 先转义双引号再包裹）也要保持；补 jrt 与 C99 回归：'\u{10FFFF}'、'\0'、'"'、'\''，以及含 \u{…}、\0、\' 的字符串。同时核实 D251 现状：已修则按 implementation_sop §4.3 关闭，未修则在日志如实记录。
- 【规范化编码口径】encodeJennyStringLit 优先使用 R14 §1.6 列出的 7 种转义（\\ \" \n \t \r \0）；其余 C0 控制符和 DEL 才用 \u{…}。编码与解码的双射单测要覆盖 0x01、0x1B、0x7F、多字节 UTF-8、emoji。
- 【语料落位】E0112 交互反例（@safe(``)）放进现有 compiler/tests/spec_corpus/E0112/，E0105 交互反例（未闭合 `abc、```）放进现有 E0105/，各自顺延编号，不放进 E0119/；E0119-P2 正例里的属性位、const、@spin if、match 应按“一个分支一个文件”拆成多个 P 文件。
- 【规范文档围栏】在 R14 §1.6、R15、R16 和提案里写含反引号的示例时，外层改用 4 个以上反引号的围栏，避免 spec_audit（E15）和 docs_audit 提前截断；R16 只改说明措辞时，attr-check 必须零漂移，确认 attr-sync 解析出的参数形态枚举不变。
- 【撤回变异补刀】在原有 3 刀之外补 2 刀：④ 撤回 sawNewline 的保存与恢复（return 后接多行反引号串的 ASI 单测必须变红）；⑤ 撤回 6 处 d.code ?? parseErrorCode 透传中的任意一处（至少 check_file.ts 和 spec_audit_lib.ts 两处，对应 E0119 语料或 E15 必须变红）。

---

## 人工决策记录（Q1：P06-1 全链路实现、单测、13 条语料、E50 双后端等价、cross-check、5 项撤回变异与新种子 fuzz）

- **选择：** B（授权本单顺手在 c99_abi_lower_tests.ts T04 内置那 2 个 D397 夹具源码（不碰 docs/design/archive/）并重跑 verify）；动作：resume（→ IMPLEMENTING）
- **说明：** 顺手修复
- **拍板人与时间：** human，2026-12-14 16:21:05 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261214-p06-1/decisions/T-20261214-p06-1-backtick-raw-multiline-string_Q1.md`

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方与完成日期**：`agy-code`，2026-12-14
- **实施提交**：
  - `edaf71e47`：`P06-1` 规范同步（`R14` 154 产生式 / `R15` 163 码 `E0119` / `R16` 及 `grammar-sync`/`diag-sync`/`attr-sync` 生成物）、新建中立唯一编解码真值源 `compiler/src/core/string_lit.ts`、收归全仓 10 处平行字符串/字符解码、实现 `scanRawString()`（LL(1) 双反引号转义、CRLF/CR 归一化、单行原样保留、多行闭合缩进剥离与纯空白行归一、`E0119` 精准锚点、`sawNewline` 隔离）、6 处 `LexResult.diagnostics` 透传 + `blocksSema` 纳 `E0119`、3 处非 `Literal`（`import c`/`ErrorVariant`/`test`）显式拦截 `E0105`、13 条新增 `spec_corpus` 语料、词法/解析/诊断单测、`E50` C99 双后端黄金差分用例与批次 fuzz 种子表；
  - `d40618110`：补强等长 Space/Tab 混用 `E0119` 词法单测断言；
  - `aee61657b`：修复 `tests/diagnostics/run_tests.ts` #25 入参（E19）与 `E0119-P3`/`P5` 多行串闭合缩进对齐（E16）；
  - `ab5222ee7`：按用户决策 `Q1=B` 将 `E49 T04`（`compiler/tests/lower/c99_abi_lower_tests.ts`）2 个 `D397` 探针内置为夹具源码，解除基线 `df2feb770` 归档断链（不碰 `docs/design/archive/`）。
- **提交态验证实测（`ab5222ee7`）**：
  - `node tools/orchestrator.ts verify`（耗时 `521.0s`，已由主控入账）：`preflight` 通过、`impact_scan` 预测比对 PASS（预期外 `0`，唯一新接受 `docs/tests/2026-12-11_p06_p23b_review_probes/b1.jn`）、`patch_census.py` 全 7 项指标零增长（`S=108 F=45 T=7 R=214 W=171 K=39 G=13`）、`regress` **50 / 50 通过**（含 `E1`/`E2`/`E3`/`E6`/`E8`/`E11`/`E15`/`E16` 3518 条 `run 3496/3496`/`E19` 0 错/`E37`/`E43`/`E49` 20/20/`E50` Clang 86+4/0 + GCC 通过）、`regress --catalog` **一致**；
  - `cd compiler && node tools/spec_corpus.ts --cross-check`（因改动触及 `check_file.ts`）：**3518 条 × 5 遍 + CLI 16 条差异 0**（`189.5s`）；
  - 导出副本 5 项撤回变异（闭合独占行、精确字节前缀、双反引号前瞻、`sawNewline` 隔离、`d.code` 透传）：**5 / 5 命中红灯**；
  - 批次新种子 fuzz（仅登记于 `docs/orchestrator/batches/B-20261214-p06-1/fuzz_seeds.json`）：`seed=139125000` 健全性缺陷 `0/0`（命中既有基线台账 `D384`），`seed=139125001` 退出码 **`0`**（`2048` 变异体、`292844` 步、健全性缺陷 `0/0`、审计缺陷 `0`）。
- **台账与提案同步**：
  - 同步 [`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md) 卷首与 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md) `P-06` 行状态（标 `P06-1` 自检通过、待独立验收）；
  - 顺手根治并双端回归锁定 [`D251`](../ledger/compiler.md#d251)（状态更新为 `待验收` 并在状态轨迹追加，待验收线关闭）；
  - 详尽过程、FC-1～FC-11 落位、告知项与零流程摩擦记录见 [`docs/log/tasks/T-20261214-p06-1-backtick-raw-multiline-string.md`](../log/tasks/T-20261214-p06-1-backtick-raw-multiline-string.md)。

---

## 验收结论

- **结论：** 已验收
- **验收线与日期**：`claude-acceptance`，2026-12-14；验收对象 `3903b365`
- **报告**：[`docs/tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md`](../tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md)；留出探针 [`2026-12-14_p06_1_backtick_raw_multiline_string_acceptance_probes/`](../tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance_probes/)
- **门禁（主控实测）**：`regress --full` 50/50、`--catalog` 一致、`patch_census` 零增长、`impact_scan` 预测外 0、新种子 fuzz `139125002` / `139125003` 健全性缺陷 0
- **对抗**：撤回变异 5/5 变红（纯空白行归一、非空首行保留、独立 CR 归一、`blocksSema` 纳 `E0119`、属性串解码）；五维留出探针 22 个全部符合期望（含 CRLF / CR 文件、Tab 基准、全角空格、`.jni` 蓝图 `E0119` 不降级、被导入模块 `E0119` 透传、5 反引号 `jenny_test` 围栏）
- **修法性质**：全部根本解决，无临时措施
- **台账 / 提案**：`D251` → 已验收（根本）；`P-06` 卷首与总表追加“本单部分已验收”
- **告知**：C99 32 位本机环境无法编译（缺 32 位 C 头文件），`jrt` ↔ C99 只在 64 位实测对齐，32 位待有工具链的环境确认
