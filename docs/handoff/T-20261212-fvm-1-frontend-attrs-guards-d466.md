# 任务交接：T-20261212-fvm-1-frontend-attrs-guards-d466（`FVM-1`：`P-41` Phase 1 前端语法/属性/`E08xx` 码族/纯度擦除/`E43` 第 9 条 + 闭环 `D466`）

- **任务 ID**：`T-20261212-fvm-1-frontend-attrs-guards-d466`
- **所属批次**：`B-20261212-fvm-1`
- **任务类型**：编译器前端语法/属性/诊断真值源 + 架构守卫实施 + 缺陷根治（`D466`）
- **指派执行方**：`agy-code`（默认 `gemini-4-neon-high`）
- **独立验收方**：`claude-acceptance`（默认 `opus-high`）
- **前置已就绪**：
  - [`P-41 v2.1`](../design/specs/proposal/user_formal_verification_proposal.md)（`P41-Q1`～`Q13`）与 [`formal_verifier_mvp_design.md v2.1`](../design/tools/formal_verifier_mvp_design.md)（`MVP-Q1`～`Q10`）已于 2026-12-12 经两轮独立复核整案拍板合入 `develop`（`2c7d7315`）；
  - 既有偏差 [`D466`](../ledger/compiler.md#d466) 已于 2026-12-12 经用户拍板选 **A（严格报 `E0105`）**；
  - 本单占**车道 B**，与并发批次 `B-20261212-s3-spin-2`（车道 C：`R03`/`R19` + 泛型 `T is` + `pred_mask` 双后端）物理隔离：**本单严禁修改 `R03`、`R19`、`library/builtin/*.jni`、`compiler/src/syntax/spin_meta/`、`compiler/src/verify/ownership/`、`compiler/src/backend/lower/`、`compiler/src/backend/c99/`、`compiler/runtime/jrt.ts`、`runtime/c99/`、`library/std/` 与 `formal/`**。

---

## 1. 背景与权威依据

1. **已拍板语言提案与工程架构**：
   - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`v2.1`，§3.1–§3.2、§6–§7、§9 `P41-Q6`/`P41-Q10`/`P41-Q11`/`P41-Q12`）
   - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1`，§1.2–§1.3、§2.1、§6.3 `FVM-1`、§8 `MVP-Q1`/`MVP-Q5`）
2. **关联缺陷台账与基线探针**：
   - [`docs/ledger/compiler.md`](../ledger/compiler.md#d466)（`D466`）
   - `docs/tests/2026-12-11_p41_fv_mvp_review_probes/`（重点对应 `b2_loop_invariant_newline.jn`、`b3_verify_attr.jn`、`x1_brace_on_own_line.jn`、`x2_decreases_as_ident_line_start.jn`、`x17_same_line_two_stmts_no_semi.jn`）
3. **必读工程规则**：
   - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)
   - [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)
   - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 2. 本单必须交付的核心内容

### 2.1 文法与解析器层扩展（`R14` → `grammar-sync` + `frontend/`）

1. **零新全局保留字 + 上下文关键字 `decreases`**：
   - 保持 `R14 §1.2` 的 49 个全局保留字**不变**；复用现行保留字 `invariant`，新增上下文关键字 `decreases`（仅在 `while`/`for` 循环头的条件/迭代源之后子句位，以及 `.jn` 函数头契约区生效；`val decreases = 1`、行首 `decreases = decreases + 1`、`while a < decreases { ... }` 等普通标识符用法必须 100% 合法，见 `x2`）。
2. **循环头 `invariant` / `decreases` 与解析器层换行吸收（对齐 `PM1` / `MVP-Q1`）**：
   - `while <Cond>` 与 `for <Pat> in <Iter>` 在条件/源表达式之后、`{` 之前允许附着零条或多条 `invariant <Expr>` 子句及至多一条 `decreases <ExprList>` 子句（出现多条 `decreases` 报清晰静态/语法错误）；
   - **严格走解析器层 `skipSemis` 吸收换行，严禁扩大词法 `LINE_START_CONTINUE`**：比照 `rd_parser.ts` 现行函数头契约循环的 `skipSemis` 机制，在循环条件/源表达式之后、各子句之间、以及末条子句（或无子句循环头）与块起始 `{` 之前调用 `skipSemis`（天然支持 `B2` 多行循环契约与 `x1` `{` 另起一行）；
   - 同步在 `R14 §1.4` 补齐“函数头与循环头的头部子句之间、以及头与块起始 `{` 之间由解析器吸收换行”明文，并在 `R14 §1.4.1` 条件位结构体构造表达式抑制列表中补列 `decreases`。
3. **函数 `decreases` 子句（`.jn` 侧专属，对齐 `PM2` / `P41-Q11`）**：
   - `.jn` 函数签名契约区（`requires`/`ensures` 之后、`{` 之前）允许附着至多一条 `decreases <ExprList>`；
   - `.jni` 蓝图声明中**禁止**书写 `decreases`（报清晰静态/解析错误）；函数 `decreases` 不参与 `E0114` 蓝图契约配对比较。
4. **AST 扩展与往返打印（守 `E8`）**：
   - `surface_ast.ts` 与 `core/ast.ts`：`WhileStmt`、`ForStmt` 增加只读可选 `invariants?: readonly Expr[]`、`decreases?: readonly Expr[]`；`FnDecl` 增加 `decreases?: readonly Expr[]`；`core/lower.ts` 无损传递；
   - `frontend/ast_printer.ts` 同步往返打印上述字段，保证 `E8` 往返恒等全绿。
5. **顺收已拍板选 A 的 `D466`（同行双语句无分隔报 `E0105`）**：
   - 更新 `R14` 附录 A `Block` 产生式明文要求语句间存在分隔（显式 `;` 或 ASI 注入的换行分号）；
   - 修改 `rd_parser.ts` `parseBlock`：同一行相邻两条语句之间无显式 `;` 也无换行（ASI）时，严格报 `E0105`（覆盖探针 `x17`）；
   - 第 0 步须先行扫描全仓 `spec_corpus/`、`library/`、`docs/design/specs/` 与 `benchmarks/` 确认无存量合法写法依赖同行省 `;`，若发现个别历史写法须在第 0 步列出并处理。
6. **运行 `grammar-sync` 生成三件套**（`jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`；禁止手改生成物）。

### 2.2 属性注册、诊断码族与语义/纯度检查（`R16` / `R15` / `decl_check` / `ty_coverage`）

1. **`R16` 属性真值源同步（`attr-sync`）**：
   - 登记 **`@verify`**（状态 `现行`）：
     - Phase 1 仅允许附着 **`FnDecl`** 与 **`StructDecl`**（附着 `TraitDecl` 或其他节点报 `E0112`）；
     - 允许无参数（缺省 `"contracts"`）或单字符串字面量参数 `"panic_free" | "contracts" | "full"`（非法参数个数/类型/未知档位报 `E0112`）；
     - **配对与私有函数规则（`P41-Q11`）**：对存在 `.jni` 同键声明的函数/结构体，按声明属性参与 `.jni`/`.jn` 配对（写在 `.jni`，`.jn` 可省略沿用；两侧都写须档位完全一致，否则报配对错误）；对**仅存在于 `.jn` 的非 `pub` 私有函数/私有结构体**，允许直接标 `@verify`。
   - 登记 **`@trusted`**（状态 `现行`，实现属性）：
     - 允许附着 **`FnDecl`** 与 **`Stmt`**（`AnnotatedStmt`），强制要求 1 个非空字符串字面量理由（同 `@safe` 规则，空串/缺参/多参报 `E0112`）；
     - 属实现属性，**禁止**写于 `.jni` 蓝图（误写于 `.jni` 报 `E0112`）。
2. **`R15 §1` 新增 `E08xx` / `W08xx` 码族（`diag-sync`，闭环 `P41-Q6` / `MVP-Q5`）**：
   - 在 `R15 §1` 码族总表正式登记 **`E08xx` / `W08xx`（形式化验证专用码族）**，不挤占 `E0715+`（留给 `C01`）；
   - 本切片**不预占** `FVM-2` 之后的求解器运行时码；仅对本单前端静态检查确实需要新码的违规（如有）按 `R15` 顺排分配，常规语法/属性/类型/纯度错优先对齐既有规范码（`E0105`、`E0112`、`E0345`、`E0507` 等），第 0 步给出精确的诊断码对照表并确保无死码。
3. **静态类型、纯度检查与覆盖守卫**：
   - 循环 `invariant` 表达式必须在循环体内可见作用域定型为 `bool`（非 `bool` 报 `E0345`）；
   - 循环/函数 `decreases` 列表中每个表达式必须定型为整型（有/无符号整数；浮点/布尔/复合体报 `E0345`）；
   - **纯度约束**：`invariant` 与 `decreases` 严禁写副作用（禁止赋值、复合赋值、调用含 `mut`/`own` 形参或非空 `EffectSummary` 的函数），复用现有 `R05 §2.2` 契约纯度检查路径；
   - `sema/ty_coverage.ts` 必须完整遍历 `WhileStmt`/`ForStmt` 的 `invariants`/`decreases` 及 `FnDecl.decreases`（确保零未定型节点，`E36` 全绿）。
4. **前后端零渗透擦除**：
   - 验证并确保 `backend/js/gen.ts` 与 `backend/lower/` 完全透明忽略 `invariants`/`decreases`/`@verify`/`@trusted`（常规运行期与 `jrt`/C99 行为零变化，Debug 下函数级既有 `requires`/`ensures`/`struct invariant` 断言保持不变）。
   - 同步更新 `R01` 与 `R05` 对应章节正文，确保 `spec_audit.ts` `D1=0`/`D2=0`。

### 2.3 架构守卫（`E43` 第 9 条 / `E37`）与 `fv/` 懒加载骨架

1. **`compiler/tools/lower_import_guard.ts`（`E43`，闭环 `MC2`）**：
   - 更新文件头过时注释（反映现行 1～8 条规则）并新增**第 9 条规则**：
     - `compiler/src/fv/**` 仅允许单向只读导入 `src/core/**`、`src/sema/**`、`src/check_file.ts`、`src/frontend/span.ts` 与 Node 内置模块（**严禁直接导入 `src/verify/**`、`src/backend/**`、`src/runtime/**`、`src/jenny.ts`、`src/jenny_cli.ts`**）；
     - **严禁** `src/frontend/**`、`src/sema/**`、`src/verify/**`、`src/backend/**`、`runtime/**` 以及 **`src/check_file.ts`、`src/jenny.ts`** 反向静态或动态导入 `src/fv/**`；
     - `src/jenny_cli.ts` 仅允许以**静态字符串字面量动态 `import()`** 懒加载 `src/fv/index.ts`（严禁静态顶层 `import` `src/fv/**`）。
   - 在 `lower_import_guard.ts --self-test` 中补充第 9 条规则的正反例自测（含 `check_file.ts` 反向导入被拒、`jenny_cli.ts` 顶层静态导入被拒、`jenny_cli.ts` 静态字面量 `import()` 放行、`fv/` 导入 `verify/` 被拒）。
2. **`compiler/tools/state_guard.ts`（`E37`）**：
   - 确认 `state_guard.ts` 扫描范围覆盖 `src/fv/**`（若未覆盖则补入），严禁任何模块级可变全局状态。
3. **最小 `src/fv/` 骨架与 `jenny_cli.ts` 懒加载接入**：
   - 新建 `compiler/src/fv/index.ts` 与 `compiler/src/fv/types.ts` 最小骨架（声明 `VerifyLevel`、`VerifyOptions` 与 `runVerifyCli` 占位函数，调用时打印清晰提示并返回退出码 `2`，表明 `FVM-2` 求解核尚未落地）；
   - 在 `compiler/src/jenny_cli.ts` 新增 `verify` 子命令入口，仅在 `cmd === "verify"` 分支以 `await import("./fv/index.ts")` 懒加载，确保 `jenny check` / `run` / `build` / `test` 零加载开销（`E38` 锁耗时）。

### 2.4 明确不在本单范围（严禁扩 scope）

- ❌ VIR、循环剪切、VCGen、SMT-LIB2 发射、Z3 子进程驱动（留待 `FVM-2`～`FVM-3b`）；
- ❌ `E51` / `E52` 回归门禁拆分（留待 `FVM-4`）；
- ❌ Phase 2 语法（`spec fn`、`forall`/`exists`、`==>`、`ghost`/`proof`/`assume`、`ensures_err`、`@refines`、`@verify` on `TraitDecl`、`--runtime-checks`）；
- ❌ 修改 `bounds_prover.ts` / `uncheck` / `E0711` 放行口径（Phase 1 铁律解耦）。

---

## 3. 第 0 步（触点扫描与设计卡）必答清单

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md` 并回答以下具体问题（附源码行号与基线复现）：

1. **基线复现与 `D466` 全仓影响扫描**：
   - 复现 `B2`、`B3`、`x1`、`x2`、`x17` 当前实测结果；
   - 预先扫描 `compiler/tests/spec_corpus/`、`library/`、`docs/design/specs/` 与 `benchmarks/`，确认收紧 `parseBlock`（`D466` 选 A）是否命中任何存量文件，若有则逐条列出。
2. **解析器消歧与 `R14` 产生式设计**：
   - 给出 `WhileStmt`/`ForStmt` 头部子句（`invariant`/`decreases`）与 `FnDecl` 尾随 `decreases` 的精确 EBNF 与 `rd_parser.ts` 消歧方案，证明 `while a < decreases { ... }`、行首 `decreases = x` 与 `for i in 0..n` 换行接 `{` 全部零歧义且零扩词法 `LINE_START_CONTINUE`。
3. **属性、纯度与诊断码映射表**：
   - 列出 `@verify`（`.jni`/`.jn` 配对 + 私有函数 + 档位参数）与 `@trusted`（`FnDecl`/`Stmt` + 禁 `.jni`）的全部校验路径与精确诊断码；
   - 确认 `R15 §1` 新增 `E08xx`/`W08xx` 码族表后 `diag-sync` 与 `E2`/`E11` 的全部触点。
4. **`E43` 第 9 条与 `E37` 覆盖核查**：
   - 核查 `lower_import_guard.ts` 现有 8 条规则结构与 `state_guard.ts` 扫描目录，给出第 9 条规则精确实现与 `--self-test` 用例清单。
5. **并发防撞核查**：
   - 确认修改清单严格不触碰 `R03`、`R19`、`library/builtin/*.jni`、`syntax/spin_meta/`、`verify/ownership/`、`backend/lower/`、`backend/c99/`、`runtime/jrt.ts`、`runtime/c99/`、`library/std/` 与 `formal/`。

---

## 4. 验收标准与门禁要求

1. **全量回归与审计**：
   - `node compiler/tools/regress.ts --full` 全绿（含 `E1`/`E2`/`E3`/`E5`/`E6`/`E8`/`E11`/`E15`/`E16`/`E19`/`E36`/`E37`/`E38`/`E43`/`E50`）；
   - 因触及 `rd_parser.ts` / `decl_check` / `jenny_cli.ts` 等敏感入口，按 `implementation_sop.md` 执行 `spec_corpus --cross-check` 并如实记录实测结果；
   - `node compiler/tools/docs_audit.ts` 与 `node compiler/tools/spec_audit.ts` 退出码均为 `0`（`D1=0` / `D2=0`）。
2. **正反例与变异锁**：
   - 正式语料与测试覆盖：`B2`（多行循环 `invariant`/`decreases`）、`B3`（`@verify` 全部三档与无参）、`x1`（`{` 另起一行）、`x2`（`decreases` 作普通变量名与行首赋值）、`x17`（`D466` 同行无 `;` 双语句报 `E0105`）、`.jn` 私有函数 `@verify` 与函数 `decreases`、`.jni` 写 `decreases`/`@trusted` 拒、`@verify` 两侧档位不一致拒、`@verify` 挂 `TraitDecl` 拒、`invariant` 非 `bool` 与 `decreases` 非整型拒、纯度违例（含写操作/`mut` 调用）拒、语句级 `@trusted("理由")` 合法与空串拒、擦除后 `jrt`/`C99`（`E50`）零开销等价、`E43` 第 9 条正反例自测；
   - 执行本批次新种子 fuzz（种子区间 `docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json`：`[741214000, 741215000]`）并做撤回变异验证关键守卫非空转。
3. **台账与文档闭环**：
   - `docs/ledger/compiler.md` 中 `D466` 按规则更新状态轨迹（实施方标“已修，待独立验收”）；
   - 任务日志 `docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md` 逐项标明“根本解决 / 临时补丁”并只报实测；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

---

## 人工决策记录（Q1：完成 FVM-1 第 0 步全仓触点扫描与设计卡并提交任务日志（473ab8eb8），因全仓实扫检出 D466 块结尾 ）

- **选择：** B（推荐：块结尾 } 语句自终结免 ;，非块语句同行无 ; 严报 E0105（对齐 Rust/C/Go/JS，直接按已定稿设计卡进入实现））；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-13 12:11:51 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md`

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **执行方与分支**：`agy-code`（实施线）｜分支 `orch/T-20261212-fvm-1-frontend-attrs-guards-d466`（对照基准 `develop`）
- **任务日志**：[`docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md`](../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md)
- **关键提交**：`473ab8eb8`（第 0 步设计卡）→ `503ac9e9`（用户决策 Q1=B）→ `27e9f0b16`（FVM-1 全量实现与语料/台账/提案同步）→ `a8fcc4835`（`parseBlock` 前序语句状态判定防级联重报）→ `044631cf6`（`ParseDiagnostic.code === undefined` 判空与 `impact-predict` 同步，主控自检入账基线）
- **核心交付完成项**：
  1. **语法、AST、往返打印与 `D466` 闭环**：`R14` 保持 49 个全局保留字、增上下文关键字 `decreases` 与 `DecreasesClause`（`150 → 151` 产生式），实现循环 `invariant`/`decreases`、`.jn` 专属函数 `decreases`、解析器层换行吸收（`lexer.ts` 零修改）及 `D466`（Q1=B 块结尾自终结免 `;`、非块同行无 `;` 严报 `E0105`），同步修复 17 个历史同行漏 `;` 的 `E0345` 语料；
  2. **属性、诊断码族、定型、纯度与擦除**：`R16` 登记 `@verify`/`@trusted`，`R15` 新增 `E08xx` 码族与 `E0801_IMPURE_SPEC_EXPR`（`157 → 158` 码），同步 `R01 §3.1` 与 `R05 §1`/`§2.2`；完成 `@verify` 配对归一化（`E0114`）、循环 `invariant`（`bool`）与循环/函数 `decreases`（`INT_SET`）定型（`E0345`）、单源纯度检查 `verify/spec_purity.ts`（`E0801`），以及 `jrt`/`C99` 零改动透明擦除；
  3. **架构守卫与 `src/fv/` 懒加载占位**：`lower_import_guard.ts` 新增 `E43` 第 9 条（9a/9b/9c 及 7 组 `--self-test`）；新建 `compiler/src/fv/{types,index}.ts`（零模块级可变状态，符合 `E37`）并在 `jenny_cli.ts` 经静态字符串字面量动态 `import("./fv/index.ts")` 接入 `verify` 子命令（退出码 `2`）；
  4. **台账与提案同步**：更新 `docs/ledger/compiler.md`（`D466` 标“已修，待独立验收”）、`docs/design/specs/proposal/user_formal_verification_proposal.md` 与 `docs/design/specs/proposal/README.md`，本批次 fuzz 种子 `741214000` 登记至 `docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json`。
- **提交态实测汇总（验证基线 `044631cf6`）**：
  - `node tools/orchestrator.ts verify`：**通过（退出码 0，已入账）**——`preflight` 通过、`impact_scan` 预测外变化 **0**、`patch_census` 合计 `S=100 F=42 T=5 R=214 W=163 K=33 G=13`（增量 `+0`）、**`regress` 50/50 通过**、**`regress --catalog` 一致**；
  - `spec_corpus.ts --cross-check`：**3401 条 × 5 遍 + 16 条 CLI 抽检差异 0**（278.9s）；新增 42 条语料 `42/42` 通过；
  - `fuzz.ts --n 3000 --seed 741214000`：**健全性缺陷 0（内存 0 / 类型 0）**、不可达变多 0、审计缺陷 0；
  - `lower_import_guard.ts` 137 文件 0 违规 + 47/47 自测通过；`state_guard.ts` `src 9/9`、`runtime 0/0`；`docs_audit.ts` 0 失效链接、`spec_audit.ts` `D1=0`/`D2=0`；4 刀撤回变异 4/4 变红捕获；5 篇正例 `jrt ↔ C99` 双端运行等价；
  - 并发隔离红线文件全部零修改。

---

## 验收结论

- **结论：** 退回返工
- **验收方 / 时间**：`claude-acceptance`，2026-12-13（首轮，验收对象 `187630ae`，基线 merge-base `54cb428a`）
- **报告**：[`docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md`](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md)；留出探针 [`docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/`](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)
- **已核对通过**：`D466`（Q1=B）、循环与函数规约子句解析、`E0345` 定型、`@verify`/`@trusted` 校验与 `E0114` 配对、擦除等价（`jrt` / C99）、`E43` 第 9 条与 `src/fv/` 懒加载；6 刀撤回变异 + 4 刀导入守卫变异全部被拦下；主控事实块 `regress` 50/50、`impact_scan` 预测外 0、fuzz 0 缺陷与实施方自报一致。
- **返工项**：
  1. **R1（`E0801` 漏报，计 1 项本单健全性缺陷）**：`verify/spec_purity.ts` 方法调用解析落空时静默放行。跨模块用户类型的 `mut self` 方法（探针 `e01`/`e02` 的 `c.tick()`）、带 trait 约束的类型形参方法（`d14`）、`dyn` trait 方法（`d18`）都零诊断。改为使用检查器已解析的被调信息，或对查不到声明的方法一律失败关闭；补三类 `E0801-N` 与只读同形 `E0801-P` 语料，并做撤回变异。
  2. **R2（解析器比 EBNF 宽）**：循环 `decreases` 写在 `invariant` 前（`b06`）、函数 `decreases` 写在 `requires`/`ensures` 前（`b07`）都被接受；按附录 A 收紧为报 `E0105`，补 2 条 `E0105-N`。
  3. **R3（文档）**：`R01 §2.3` 条件位构造抑制列表补 `decreases`，与 `R14 §1.4.1` 第 2 条一致。
- **新登记台账**：`D471`（基线既有、范围外：条件位加圆括号的构造表达式仍报 `E0105`），不阻塞本单。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **执行方与分支**：`agy-code`（实施线，返工轮 1）｜分支 `orch/T-20261212-fvm-1-frontend-attrs-guards-d466`（对照基准 `develop`）
- **任务日志**：[`docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md`](../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md)（§13）
- **返工代码提交**：`e65dd0c57`（主控自检入账基线）
- **返工三项全部根本解决**：
  1. **R1（单源被调解析与失败关闭）**：在 `core/ast.ts` `Inst`（`NON_CHILD_KEYS`）新增 `callee?: ResolvedCallee`，由 `decl_check/call_sig.ts` + `check.ts`（`putCallCallee`）在全部被调分支单源落盘；`verify/spec_purity.ts` 删除全部平行查表函数（净减 84 行），仅消费 `callNode?.inst?.callee`，并对未解析的 `IdentExpr`/`FieldExpr`（非构造器）一律失败关闭报 `E0801`；新增 3 条反例（含 Tapestry 跨包依赖 `E0801-N11/`、trait 约束泛型 `E0801-N12.jn`、`dyn Trait` `E0801-N13.jn`）及 2 条同形只读正例（`E0801-P2/`、`E0801-P3.jn`）；
  2. **R2（子句顺序按 `R14` 附录 A 收紧）**：`rd_parser.ts#parseLoopClauses` 拒绝 `decreases` 后再写 `invariant`、`parseFnDecl` 拒绝 `decreases` 后再写 `requires`/`ensures`（报 `E0105`）；新增 `E0105-N47.jn` 与 `E0105-N48.jn`；
  3. **R3（文档一致）**：`docs/design/specs/reference/01_declarations_expressions_and_control_flow.md` §2.3 第 87 行补上 `decreases`。
- **提交态实测汇总（验证基线 `e65dd0c57`）**：
  - `node tools/orchestrator.ts verify`：**✅ 通过（退出码 0，耗时 958.2s，已由主控入账）**——`preflight` 通过、`impact_scan` 预测外变化 **0**、`patch_census` 合计 `S=100 F=42 T=5 R=214 W=163 K=33 G=13`（较基准增量 `+0`）、**`regress` 50/50 通过**、**`regress --catalog` 一致**；
  - 新增 7 条语料先红后绿（改前 5 条反例全红 `2/7` → 改后定向 28 条 `28/28` 全绿）；验收留出探针 `e01`/`e02`（`E0801×5`）、`d14`/`d18`（`E0801×1`）、`b06`/`b07`（`E0105×1`）全部精准命中、正例探针零误报；`E0801-P2`/`E0801-P3` `jrt ↔ C99` 双端运行等价（`5`/`7`）；
  - 导出副本 4 刀撤回变异（M-R1a/M-R1b/M-R1c/M-R2）全部 4/4 变红捕获；零临时补丁、并发隔离红线文件全部零修改。

---

## 复核结论

- **结论：** 待用户裁定
- **复核方 / 时间**：`claude-acceptance`，2026-12-13（返工轮 1 复核，验收对象 `1d12944f`，含合并 develop `feb56355`）
- **报告**：[`docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework.md`](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework.md)（含“合并解冲突清单”与 `impact_scan` 2 处预测外变化核查）
- **首轮返工项**：R1（方法调用改为读取检查器单源被调 + 失败关闭）、R2（子句顺序按附录 A 收紧）、R3（`R01 §2.3` 同步）均已复核通过。
- **新发现（与 R1 同根，第二轮复发，按铁律 5 交用户）**：
  1. **N1**：用户算符（`==` 等 `@operator`）调用的纯度检查从未生效。`spec_purity.checkOpInst` 仍在平行查表，其 `implId` 比对格式与检查器写入的格式对不上，实现里做 IO 的 `==` 放在 `invariant` 里零诊断（探针 `r05`、`r05_*_pkg`）。
  2. **N2（口径待定）**：trait 约束 / `dyn` 分派的只读方法只看 trait 签名，实现做 IO（包授予 IO 时合法）也放行（探针 `r01_*_pkg`、`r02_*_pkg`）。`R05 §2.2` 未写分派调用的效果口径。
- **待用户选择**：A 退回实施线再修（先写 `spec_purity` 全部被调路径单源化的结构说明，再修 N1，并按用户给的口径处理 N2）；B 本单收尾，N1/N2 登记台账，在 `FVM-2` 前修；C 暂停。

---

## 人工决策记录（Q2：FVM-1 返工复核：首轮三项返工（方法调用纯度改为读检查器的单源结果并失败关闭、子句顺序按文法收紧、R01 同步）均复）

- **选择：** A（退回实施线再修一轮（推荐）：先在任务日志写 spec_purity 全部被调路径单源化的结构说明，再修 N1（算符改为读取检查器选中的提供者，查不到就失败关闭），N2 按你给的口径处理（建议：trait 所在包允许的效果集非空就报 E0801），并补 2f 兜底的锁定语料）；动作：resume（→ IMPLEMENTING）
- **说明：** 再修一轮
- **拍板人与时间：** human，2026-12-13 15:22:35 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md`

---

## 完成情况汇总（返工轮 2）

- **当前状态**：🔎 自检通过，待独立验收
- **执行方与分支**：`agy-code`（实施线，返工轮 2）｜分支 `orch/T-20261212-fvm-1-frontend-attrs-guards-d466`（对照基准 `develop`）
- **任务日志**：[`docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md`](../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md)（§14，含全部被调路径单源化结构真值表与实测）
- **返工轮 2 代码提交**：`1d39e6175`（主控自检入账基线）
- **本轮四项全部根本解决（零临时补丁、零平行查表）**：
  1. **铁律 5 全路径单源化结构说明**：任务日志 §14.1 逐条列出 `CallExpr`（`IdentExpr`/`FieldExpr`/任意表达式）、`BinaryExpr`、`UnaryExpr`、`IndexExpr`、`AssignStmt`（含复合赋值与下标赋值）、`ForStmt` 迭代源与控制流/副作用表达式的 `decl_check` 写入点、`spec_purity` 消费规则与缺失失败关闭口径；
  2. **N1（用户算符纯度单源化 + 失败关闭）**：`decl_check/operators.ts#opCallOf` 与 `decl_check/check.ts` 内建算符/标量/负数字面量/切片数组下标分支统一写入 `e.inst.callee`（覆盖 `@operator`、显式 `impl Eq`/`impl Ord`、trait 约束算符、类型集算符与纯内建）；`verify/spec_purity.ts` 彻底删除 `checkOpInst` 的 `idx.opCands` 平行遍历，改为 `checkOpCallee` 单源读取 `e.inst.callee` 并在缺失时失败关闭报 `E0801`；新增 `E0801-N14/`（包模式 IO `==`）、`E0801-N15/`（包模式 IO `-`）、`E0801-N16/`（包模式 IO `[]`）、`E0801-N20.jn`（`own self` `+`）及纯算符正例 `E0801-P4/`；
  3. **N2（Q2=A：Trait 声明包 `allow_effects` 上界）**：`sema/check.ts` 向 `checkSpecPurity` 传入 `pkg`，`trait_method` 复用 `LoadedPackage.grants`（与 `E0506` 同源）：trait 声明包允许效果集非空即报 `E0801`（定位不到时失败关闭；无清单单文件与内建 trait 隐式为空集）；同步修订 `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` §2.2 与 `E0801-P3.jn` 注释；新增 `E0801-N17/`（`T: Peek`）、`E0801-N18/`（`dyn Peek`）与跨包正例 `E0801-P4/`（调用方包允许 `IO`、纯依赖包声明 `Reader` 合法）；
  4. **MR2 锁定语料**：新增 `E0801-N19.jn`（`expect: E0339, E0801`），专锁 `FieldExpr` 2f 失败关闭兜底；并向 `impact-predict` 补录合并 `develop` 带入的 2 处 `S3-Spin-2` 同行缺分号探针（`own/p5_loop_then.jn`、`own/p6_join_after_trivial_moves.jn`）。
- **提交态实测汇总（验证基线 `1d39e6175`）**：
  - `node tools/orchestrator.ts verify`：**✅ 通过（退出码 0，耗时 999.1s，已由主控入账）**——`preflight` 通过、`impact_scan` 预测外变化 **0**、`patch_census` 合计 `S=101 F=42 T=5 R=214 W=165 K=33 G=13`（增量 `+0`）、**`regress` 50/50 通过**、**`regress --catalog` 一致**；
  - 新增 8 条语料先红后绿（改前 6 条新反例全红 `2/8` → 改后全 `E0801` 含正反例 27 条 `27/27` 通过）；复核留出探针 `r01_*_pkg`/`r02_*_pkg`/`r05_*_pkg` 均精确报 `E0801×1`、`r05` 报 `E0801+E0204`、`r07`/`r09` 零诊断；`E0801-P4` `jrt ↔ C99` 双端运行均返回 `10`；
  - 导出副本 4 刀撤回变异（MR-N1a、MR-N1b、MR-N2、MR2）全部 4/4 变红捕获；并发隔离红线文件零修改。

---

## 复核结论

- **结论：** 已验收
- **复核方 / 时间**：`claude-acceptance`，2026-12-13（返工轮 2 复核，验收对象 `3438d478`，建立在合并 develop `feb56355` 的 Merge commit `1d12944f` 之上）
- **报告**：[`docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md`](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md)（含“合并解冲突清单”）
- **Q2 = A 四项都已落实，且是根本修复**：`spec_purity` 的算符路径改为只读取 `decl_check` 写入的 `inst.callee`，缺失就失败关闭（N1）；`trait_method` 按 trait 定义包允许的效果集做上界检查（N2）；2f 兜底由 `E0801-N19` 锁定。撤回变异 4 刀中 3 刀变红；算符兜底那一刀（MS2）没有被语料抓住，作为测试缺口告知。`patch_census` 零增长，本单健全性缺陷 0。
- **台账收尾**：`D466` → 已验收（根本）；新登记基线既有缺陷 `D473`（`E0506` 没有覆盖内建 trait 的实现）；fuzz 种子 `741214003` 的类型缺陷与 `D364` 同根，只追加状态轨迹，条目仍开放。`D471` 仍开放。
- **提案收尾**：`P-41` 卷首状态行和总表行追加“本单部分已验收”。
